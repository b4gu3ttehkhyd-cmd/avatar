import { useCallback, useEffect, useRef } from 'react';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import {
  VRMAnimationLoaderPlugin,
  createVRMAnimationClip,
} from '@pixiv/three-vrm-animation';
import * as THREE from 'three';
import {
  configureAnimationAction,
  crossFadeAnimationActions,
} from '../lib/vrmAnimationAction';
import { loadLibraryBlobUrl, parseLibraryUrl } from '../lib/userLibrary';

const DEFAULT_FADE = 0.65;
// The cache keys on url, and a custom animations folder may rescan — keep bounded.
const CACHE_LIMIT = 24;

const vrmaLoader = new GLTFLoader();
vrmaLoader.register((parser) => new VRMAnimationLoaderPlugin(parser));

/**
 * @param {import('@pixiv/three-vrm').VRM | null} vrm
 */
export function useVrmAnimation(vrm) {
  const mixer = useRef(null);
  const currentAction = useRef(null);
  const cache = useRef(new Map());
  const clipCache = useRef(new Map());
  const requestGeneration = useRef(0);
  const fadeTimer = useRef(null);

  useEffect(() => {
    if (!vrm) return undefined;

    const animationMixer = new THREE.AnimationMixer(vrm.scene);
    mixer.current = animationMixer;
    const boundClips = clipCache.current;

    return () => {
      if (fadeTimer.current) clearTimeout(fadeTimer.current);
      animationMixer.stopAllAction();
      animationMixer.uncacheRoot(vrm.scene);
      boundClips.clear();
      mixer.current = null;
      currentAction.current = null;
    };
  }, [vrm]);

  const loadAnimation = useCallback(async (url) => {
    const cached = cache.current.get(url);
    if (cached) return cached;

    const libraryId = parseLibraryUrl(url);
    let tempBlobUrl = null;
    let loadUrl = url;
    if (libraryId) {
      tempBlobUrl = await loadLibraryBlobUrl(libraryId, 'model/gltf-binary');
      if (!tempBlobUrl) throw new Error(`Could not read library animation ${libraryId}`);
      loadUrl = tempBlobUrl;
    }

    let gltf;
    try {
      gltf = await vrmaLoader.loadAsync(loadUrl);
    } finally {
      if (tempBlobUrl) URL.revokeObjectURL(tempBlobUrl);
    }

    const animation = gltf.userData.vrmAnimations?.[0];
    if (!animation) throw new Error(`No VRM animation found in ${url}`);

    // Map iterates in insertion order, so the first key is the oldest.
    while (cache.current.size >= CACHE_LIMIT) {
      const oldest = cache.current.keys().next().value;
      if (oldest === undefined) break;
      cache.current.delete(oldest);
      const oldClip = clipCache.current.get(oldest);
      if (oldClip) {
        mixer.current?.uncacheClip(oldClip);
        clipCache.current.delete(oldest);
      }
    }
    cache.current.set(url, animation);
    return animation;
  }, []);

  const stop = useCallback((fadeSeconds = DEFAULT_FADE, onSettled) => {
    if (fadeTimer.current) {
      clearTimeout(fadeTimer.current);
      fadeTimer.current = null;
    }

    const action = currentAction.current;
    if (!action) {
      onSettled?.();
      return;
    }

    action.fadeOut(fadeSeconds);
    currentAction.current = null;

    if (onSettled) {
      fadeTimer.current = setTimeout(onSettled, fadeSeconds * 1000 + 20);
    }
  }, []);

  const play = useCallback(
    async (url, playback = 'loop', onComplete, sequenceGeneration) => {
      if (!vrm || !mixer.current || !url) {
        stop(undefined, onComplete);
        return;
      }

      const generation = sequenceGeneration ?? ++requestGeneration.current;

      try {
        const animation = await loadAnimation(url);
        if (generation !== requestGeneration.current || !mixer.current) return;

        let clip = clipCache.current.get(url);
        if (!clip) {
          clip = createVRMAnimationClip(animation, vrm);
          clipCache.current.set(url, clip);
        }

        const action = mixer.current.clipAction(clip);
        action.reset();
        configureAnimationAction(action, playback);

        if (playback === 'once' && onComplete) {
          const handleFinished = ({ action: finishedAction }) => {
            if (finishedAction !== action) return;
            // Detach first: a superseded generation used to return early and
            // leave its closure on the mixer for the life of the VRM, which a
            // hotkey interrupting a gesture can now do on every key press.
            mixer.current?.removeEventListener('finished', handleFinished);
            if (generation !== requestGeneration.current) return;
            onComplete();
          };
          mixer.current.addEventListener('finished', handleFinished);
        }

        crossFadeAnimationActions(currentAction.current, action, DEFAULT_FADE);
        currentAction.current = action;
      } catch (error) {
        console.warn('[avatar] VRMA load failed', error);
        if (generation === requestGeneration.current) {
          onComplete?.();
        }
      }
    },
    [loadAnimation, stop, vrm],
  );

  const cancel = useCallback(() => {
    requestGeneration.current += 1;
    if (fadeTimer.current) {
      clearTimeout(fadeTimer.current);
      fadeTimer.current = null;
    }
    currentAction.current?.stop();
    currentAction.current = null;
  }, []);

  const playSequence = useCallback(
    (introIds, loopIds, resolveUrl) => {
      if (!vrm || !mixer.current) return cancel;

      const generation = ++requestGeneration.current;
      const introUrls = introIds.map(resolveUrl).filter(Boolean);
      const loopUrls = loopIds.map(resolveUrl).filter(Boolean);
      if (introUrls.length === 0 && loopUrls.length === 0) return cancel;

      const playStep = (urls, index, onFinished) => {
        if (generation !== requestGeneration.current) return;
        if (index >= urls.length) {
          onFinished?.();
          return;
        }

        void play(
          urls[index],
          'once',
          () => {
            if (generation !== requestGeneration.current) return;
            playStep(urls, index + 1, onFinished);
          },
          generation,
        );
      };

      const runLoop = () => {
        if (generation !== requestGeneration.current || loopUrls.length === 0) return;
        playStep(loopUrls, 0, runLoop);
      };

      playStep(introUrls, 0, runLoop);
      return cancel;
    },
    [cancel, play, vrm],
  );

  const returnToRest = useCallback(() => {
    stop(DEFAULT_FADE);
  }, [stop]);

  const update = useCallback((delta) => {
    mixer.current?.update(delta);
  }, []);

  return {
    play,
    playSequence,
    cancel,
    stop,
    returnToRest,
    update,
    isPlaying: () => Boolean(currentAction.current),
  };
}
