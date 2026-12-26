import { useEffect, useMemo, useRef, useState } from 'react';
import { findAnimation } from '../config/animationLookup';
import {
  createVoiceActivityMachine,
  stepVoiceActivity,
} from '../config/voiceActivity';

const POLL_INTERVAL_MS = 100;

/**
 * Drives talking / standing-idle / sitting animation switching from the live
 * audio RMS ref without causing 60 Hz React re-renders.
 *
 * @param {{
 *   settings: import('../config/voiceActivity').VoiceActivitySettings,
 *   lipSyncEnabled: boolean,
 *   levelRef: { current: number },
 *   animationCatalog: import('../config/animationLookup').AnimationEntry[],
 *   fallbackAnimationId: string,
 *   overlayActive: boolean,
 * }} params
 */
export function useVoiceActivityAnimation({
  settings,
  lipSyncEnabled,
  levelRef,
  animationCatalog,
  fallbackAnimationId,
  overlayActive,
}) {
  const [voiceState, setVoiceState] = useState(
    /** @type {import('../config/voiceActivity').VoiceActivityMode} */ ('idle'),
  );
  const machineRef = useRef(null);
  const prevOverlayActiveRef = useRef(overlayActive);

  // Keep volatile values in refs so the 10 Hz poll never restarts mid-speech.
  const latestRef = useRef({ settings, lipSyncEnabled });
  latestRef.current = { settings, lipSyncEnabled };

  // When a one-shot overlay (e.g. BlowAKiss) finishes, refresh the quiet clock
  // so the avatar returns to standing idle (or talking if audio is active)
  // rather than snapping straight into sitting.
  useEffect(() => {
    const wasActive = prevOverlayActiveRef.current;
    prevOverlayActiveRef.current = overlayActive;
    if (wasActive && !overlayActive && machineRef.current) {
      const now = performance.now();
      const prev = machineRef.current;
      const nextMode = prev.mode === 'sitting' ? 'idle' : prev.mode;
      machineRef.current = {
        mode: nextMode,
        lastVoiceAt: now,
        voiceStartAt: prev.voiceStartAt,
      };
      setVoiceState(nextMode);
    }
  }, [overlayActive]);

  useEffect(() => {
    if (!settings.enabled) {
      machineRef.current = null;
      setVoiceState('idle');
      return undefined;
    }

    const now = performance.now();
    machineRef.current = createVoiceActivityMachine(now);
    setVoiceState('idle');

    const timer = window.setInterval(() => {
      const current = machineRef.current;
      if (!current) return;
      const { settings: liveSettings, lipSyncEnabled: active } = latestRef.current;
      const next = stepVoiceActivity(current, {
        now: performance.now(),
        active,
        level: levelRef.current,
        threshold: liveSettings.threshold,
        idleDelayMs: liveSettings.idleDelaySec * 1000,
        sitDelayMs: liveSettings.sitDelaySec * 1000,
      });
      machineRef.current = next;
      if (next.mode !== current.mode) {
        setVoiceState(next.mode);
      }
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [levelRef, settings.enabled]);

  const effectiveAnimationId = useMemo(() => {
    if (!settings.enabled) return fallbackAnimationId;

    const preferredRef =
      voiceState === 'talking'
        ? settings.talkingAnimationId
        : voiceState === 'sitting'
          ? settings.sittingAnimationId
          : settings.idleAnimationId;

    const matched = preferredRef ? findAnimation(animationCatalog, preferredRef) : null;
    if (matched) return matched.id;

    // If sitting clip isn't set/found, fall back to idle before the manual selection.
    if (voiceState === 'sitting' && settings.idleAnimationId) {
      const idleMatch = findAnimation(animationCatalog, settings.idleAnimationId);
      if (idleMatch) return idleMatch.id;
    }

    return fallbackAnimationId;
  }, [
    animationCatalog,
    fallbackAnimationId,
    settings.enabled,
    settings.idleAnimationId,
    settings.sittingAnimationId,
    settings.talkingAnimationId,
    voiceState,
  ]);

  return { voiceState, effectiveAnimationId };
}
