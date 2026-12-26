import { getLibraryApi } from './desktopMode';

const customEnvGlow = {
  strong: 'rgba(190, 175, 230, 0.52)',
  soft: 'rgba(150, 130, 200, 0.24)',
  highlight: 'rgba(255, 255, 255, 0.12)',
};

export const LIBRARY_URL_PREFIX = 'library:';

/**
 * @param {string} mime
 * @param {ArrayBuffer} buffer
 */
function toBlobUrl(mime, buffer) {
  return URL.createObjectURL(new Blob([buffer], { type: mime }));
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
export function parseLibraryUrl(value) {
  if (typeof value !== 'string' || !value.startsWith(LIBRARY_URL_PREFIX)) return null;
  const id = value.slice(LIBRARY_URL_PREFIX.length);
  return id.length > 0 ? id : null;
}

/**
 * Read a single library file on demand and mint a short-lived blob URL.
 * Callers must revoke the returned URL as soon as parsing finishes so raw file
 * bytes do not stay pinned in renderer memory.
 *
 * @param {string} id
 * @param {string} [mime]
 * @returns {Promise<string | null>}
 */
export async function loadLibraryBlobUrl(id, mime = 'model/gltf-binary') {
  const api = getLibraryApi();
  if (!api) return null;
  const buffer = await api.readFile(id);
  return toBlobUrl(mime, buffer);
}

/**
 * @param {string} fileName
 */
export function imageMime(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/gif';
}

/**
 * Scan `.vrm` entries from a user folder without reading file bytes into RAM.
 * Only the active avatar (or a thumbnail render) reads its bytes on demand.
 * @param {string} dirPath
 * @returns {Promise<{ avatars: object[], error: string | null }>}
 */
export async function loadLibraryAvatars(dirPath) {
  const api = getLibraryApi();
  if (!api) return { avatars: [], error: 'Library API unavailable.' };

  try {
    const exists = await api.pathExists(dirPath);
    if (!exists) {
      return { avatars: [], error: 'Avatar folder not found. Reset Directories or pick a new folder.' };
    }
    const scanned = await api.scanAvatars(dirPath);
    const avatars = scanned.map((entry, index) => ({
      id: entry.id,
      label: entry.label,
      index,
      skins: [
        {
          id: 'default',
          label: 'Default',
          file: entry.fileName,
          path: `${LIBRARY_URL_PREFIX}${entry.id}`,
        },
      ],
    }));
    return { avatars, error: null };
  } catch (error) {
    return {
      avatars: [],
      error: error instanceof Error ? error.message : 'Failed to load avatar folder.',
    };
  }
}

/**
 * Scan `.vrma` entries from a user folder into AnimationEntry-shaped objects
 * without eagerly pinning every file as a blob URL in renderer memory.
 * @param {string} dirPath
 * @returns {Promise<{ animations: object[], error: string | null, notice?: string }>}
 */
export async function loadLibraryAnimations(dirPath) {
  const api = getLibraryApi();
  if (!api) return { animations: [], error: 'Library API unavailable.' };

  try {
    const exists = await api.pathExists(dirPath);
    if (!exists) {
      return {
        animations: [],
        error: 'Animation folder not found. Reset Directories or pick a new folder.',
      };
    }
    const scanned = await api.scanAnimations(dirPath);
    const animations = scanned.map((entry) => ({
      id: entry.id,
      label: entry.label,
      fileName: entry.fileName,
      library: true,
      source: 'vrma',
      playback: 'loop',
      vrmaUrl: `${LIBRARY_URL_PREFIX}${entry.id}`,
      group: 'Custom',
      selectable: true,
    }));
    return { animations, error: null };
  } catch (error) {
    return {
      animations: [],
      error: error instanceof Error ? error.message : 'Failed to load animation folder.',
    };
  }
}

/**
 * Load image entries from a user folder into EnvironmentEntry-shaped objects.
 *
 * This reads no image data. It used to pull every file in the folder fully into
 * renderer memory as a blob url the moment the folder was configured — before
 * the Custom expander had even been opened — and blob urls pin their bytes,
 * so Chromium could not discard and refetch them the way it can an ordinary
 * image. A folder of large gifs therefore held hundreds of MB resident for the
 * session. Entries now start with `src: null`; the picker draws a cached poster
 * (lib/environmentThumbnails.js) and only the environment actually selected
 * gets its bytes read, via loadEnvironmentSource.
 *
 * @param {string} dirPath
 * @returns {Promise<{ environments: object[], error: string | null }>}
 */
export async function loadLibraryEnvironments(dirPath) {
  const api = getLibraryApi();
  if (!api) return { environments: [], error: 'Library API unavailable.' };

  try {
    const exists = await api.pathExists(dirPath);
    if (!exists) {
      return {
        environments: [],
        error: 'Environment folder not found. Reset Directories or pick a new folder.',
      };
    }
    const scanned = await api.scanEnvironments(dirPath);
    const environments = scanned.map((entry) => ({
      id: entry.id,
      label: entry.label,
      // Kept so the poster and the on-demand source can both work out the mime
      // type without going back to the scan.
      fileName: entry.fileName,
      src: null,
      glow: customEnvGlow,
      custom: true,
      // Distinguishes these from bundled custom/ media, which carries a url from
      // the start. `src` cannot do that job: it fills in once this entry is the
      // one on stage, and the picker must not start showing the full image then.
      library: true,
    }));
    return { environments, error: null };
  } catch (error) {
    return {
      environments: [],
      error: error instanceof Error ? error.message : 'Failed to load environment folder.',
    };
  }
}

/**
 * Read one environment image and mint a blob url for it. Only ever called for
 * the environment currently on the stage: the picker uses posters instead, so
 * at most one full-size image is resident at a time.
 *
 * @param {{ id: string, fileName: string }} entry
 * @returns {Promise<string | null>}
 */
export async function loadEnvironmentSource(entry) {
  const api = getLibraryApi();
  if (!api) return null;

  try {
    const buffer = await api.readFile(entry.id);
    return toBlobUrl(imageMime(entry.fileName), buffer);
  } catch {
    // The file went away between the scan and here; the stage keeps its glow
    // and simply shows no image.
    return null;
  }
}

/**
 * @param {object[]} avatars
 */
export function revokeAvatarBlobUrls(avatars) {
  for (const entry of avatars ?? []) {
    for (const skin of entry.skins ?? []) {
      if (typeof skin.path === 'string' && skin.path.startsWith('blob:')) {
        URL.revokeObjectURL(skin.path);
      }
    }
  }
}

/**
 * @param {object[]} animations
 */
export function revokeAnimationBlobUrls(animations) {
  for (const entry of animations ?? []) {
    if (typeof entry.vrmaUrl === 'string' && entry.vrmaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(entry.vrmaUrl);
    }
  }
}

/**
 * @param {object[]} environments
 */
export function revokeEnvironmentBlobUrls(environments) {
  for (const entry of environments ?? []) {
    if (typeof entry.src === 'string' && entry.src.startsWith('blob:')) {
      URL.revokeObjectURL(entry.src);
    }
  }
}
