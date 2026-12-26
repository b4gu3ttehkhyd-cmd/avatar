/**
 * Voice-activity animation state machine configuration and pure transition logic.
 * Free of React/DOM imports so it can be loaded directly under Node tests.
 */

/** @typedef {'idle' | 'talking' | 'sitting'} VoiceActivityMode */

/**
 * @typedef {Object} VoiceActivitySettings
 * @property {boolean} enabled
 * @property {string | null} talkingAnimationId
 * @property {string | null} idleAnimationId
 * @property {string | null} sittingAnimationId
 * @property {number} idleDelaySec
 * @property {number} sitDelaySec
 * @property {number} threshold
 */

export const VOICE_ACTIVITY_BOUNDS = Object.freeze({
  idleDelaySec: { min: 0.5, max: 15, step: 0.5, fallback: 2.5 },
  sitDelaySec: { min: 5, max: 300, step: 1, fallback: 20 },
  threshold: { min: 0.002, max: 0.2, step: 0.002, fallback: 0.015 },
});

export const VOICE_ATTACK_MS = 100;

/** @returns {VoiceActivitySettings} */
export function createDefaultVoiceActivity() {
  return {
    enabled: true,
    talkingAnimationId: 'Talking2.vrma',
    idleAnimationId: 'StandingIdle.vrma',
    sittingAnimationId: 'Sitting.vrma',
    idleDelaySec: VOICE_ACTIVITY_BOUNDS.idleDelaySec.fallback,
    sitDelaySec: VOICE_ACTIVITY_BOUNDS.sitDelaySec.fallback,
    threshold: VOICE_ACTIVITY_BOUNDS.threshold.fallback,
  };
}

/**
 * @param {unknown} value
 * @param {{ min: number, max: number, fallback: number }} bounds
 */
function clampNumber(value, bounds) {
  const num = Number(value);
  if (!Number.isFinite(num)) return bounds.fallback;
  return Math.min(bounds.max, Math.max(bounds.min, num));
}

/**
 * @param {unknown} value
 * @param {string | null} fallback
 */
function normalizeAnimRef(value, fallback) {
  if (value === null || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  return fallback;
}

/**
 * @param {unknown} raw
 * @returns {VoiceActivitySettings}
 */
export function normalizeVoiceActivity(raw) {
  const defaults = createDefaultVoiceActivity();
  if (!raw || typeof raw !== 'object') return defaults;

  const data = /** @type {Record<string, unknown>} */ (raw);
  return {
    enabled: data.enabled !== false,
    talkingAnimationId:
      'talkingAnimationId' in data
        ? normalizeAnimRef(data.talkingAnimationId, null)
        : defaults.talkingAnimationId,
    idleAnimationId:
      'idleAnimationId' in data
        ? normalizeAnimRef(data.idleAnimationId, null)
        : defaults.idleAnimationId,
    sittingAnimationId:
      'sittingAnimationId' in data
        ? normalizeAnimRef(data.sittingAnimationId, null)
        : defaults.sittingAnimationId,
    idleDelaySec: clampNumber(data.idleDelaySec, VOICE_ACTIVITY_BOUNDS.idleDelaySec),
    sitDelaySec: clampNumber(data.sitDelaySec, VOICE_ACTIVITY_BOUNDS.sitDelaySec),
    threshold: clampNumber(data.threshold, VOICE_ACTIVITY_BOUNDS.threshold),
  };
}

/**
 * @typedef {{
 *   mode: VoiceActivityMode,
 *   lastVoiceAt: number,
 *   voiceStartAt: number | null,
 * }} VoiceActivityMachineState
 */

/**
 * @param {number} now
 * @returns {VoiceActivityMachineState}
 */
export function createVoiceActivityMachine(now) {
  return {
    mode: 'idle',
    lastVoiceAt: now,
    voiceStartAt: null,
  };
}

/**
 * Pure state-machine step for voice-activity animation switching.
 *
 * @param {VoiceActivityMachineState} state
 * @param {{
 *   now: number,
 *   active: boolean,
 *   level: number,
 *   threshold: number,
 *   idleDelayMs: number,
 *   sitDelayMs: number,
 *   attackMs?: number,
 * }} input
 * @returns {VoiceActivityMachineState}
 */
export function stepVoiceActivity(state, input) {
  const {
    now,
    active,
    level,
    threshold,
    idleDelayMs,
    sitDelayMs,
    attackMs = VOICE_ATTACK_MS,
  } = input;

  // Audio capture turned off or errored: never stay stuck in talking.
  if (!active) {
    if (state.mode === 'talking') {
      return { mode: 'idle', lastVoiceAt: now, voiceStartAt: null };
    }
    return state.voiceStartAt === null ? state : { ...state, voiceStartAt: null };
  }

  const above = level > threshold;
  if (above) {
    if (state.mode === 'talking') {
      return { mode: 'talking', lastVoiceAt: now, voiceStartAt: state.voiceStartAt };
    }
    const voiceStartAt = state.voiceStartAt ?? now;
    if (now - voiceStartAt >= attackMs) {
      return { mode: 'talking', lastVoiceAt: now, voiceStartAt };
    }
    return { mode: state.mode, lastVoiceAt: now, voiceStartAt };
  }

  // Below threshold: clear attack window and evaluate quiet timers.
  const quietMs = Math.max(0, now - state.lastVoiceAt);
  const effectiveSitMs = Math.max(sitDelayMs, idleDelayMs);

  if (state.mode === 'talking') {
    if (quietMs >= idleDelayMs) {
      return { mode: 'idle', lastVoiceAt: state.lastVoiceAt, voiceStartAt: null };
    }
    return state.voiceStartAt === null ? state : { ...state, voiceStartAt: null };
  }

  if (state.mode === 'idle' && quietMs >= effectiveSitMs) {
    return { mode: 'sitting', lastVoiceAt: state.lastVoiceAt, voiceStartAt: null };
  }

  return state.voiceStartAt === null ? state : { ...state, voiceStartAt: null };
}
