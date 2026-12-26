import { findAnimation, getSelectableAnimations } from '../../config/animationLookup';
import { VOICE_ACTIVITY_BOUNDS } from '../../config/voiceActivity';
import { PanelSelect, SliderRow } from '../ui/PanelPrimitives';

/**
 * Settings → Voice activity: configures built-in talking / standing idle /
 * sitting animation switching driven by system audio output level.
 *
 * @param {{
 *   settings: import('../../config/voiceActivity').VoiceActivitySettings,
 *   voiceState: import('../../config/voiceActivity').VoiceActivityMode,
 *   animationCatalog: import('../../config/animationLookup').AnimationEntry[],
 *   onChange: (next: import('../../config/voiceActivity').VoiceActivitySettings) => void,
 * }} props
 */
export function VoiceActivityPanel({ settings, voiceState, animationCatalog, onChange }) {
  const selectable = getSelectableAnimations(animationCatalog);
  const options = [
    { value: '', label: 'None (keep manual)' },
    ...selectable.map((entry) => ({
      value: entry.id,
      label: entry.label,
    })),
  ];

  function resolveValue(ref) {
    if (!ref) return '';
    return findAnimation(selectable, ref)?.id ?? '';
  }

  function toStoredRef(selectedId) {
    if (!selectedId) return null;
    const entry = selectable.find((item) => item.id === selectedId);
    // Prefer filename for custom library clips so config survives folder moves.
    return entry?.fileName ?? entry?.id ?? selectedId;
  }

  function update(patch) {
    onChange({ ...settings, ...patch });
  }

  return (
    <div className="voice-activity-panel">
      <div className="desktop-toggle-row">
        <span className="settings-section-title">Auto switch on audio</span>
        <input
          type="checkbox"
          className="panel-checkbox"
          checked={settings.enabled}
          onChange={() => update({ enabled: !settings.enabled })}
        />
      </div>

      <p className="panel-note panel-note--compact">
        {settings.enabled
          ? `Active state: ${voiceState}. Switches to talking while audio plays, standing idle after silence, then sitting.`
          : 'Off. Manual animation selection stays active.'}
      </p>

      {settings.enabled && (
        <>
          <label className="field-label" htmlFor="va-talking-select">
            Talking animation
          </label>
          <PanelSelect
            id="va-talking-select"
            value={resolveValue(settings.talkingAnimationId)}
            onChange={(value) => update({ talkingAnimationId: toStoredRef(value) })}
            options={options}
          />

          <label className="field-label" htmlFor="va-idle-select">
            Standing idle animation
          </label>
          <PanelSelect
            id="va-idle-select"
            value={resolveValue(settings.idleAnimationId)}
            onChange={(value) => update({ idleAnimationId: toStoredRef(value) })}
            options={options}
          />

          <label className="field-label" htmlFor="va-sitting-select">
            Sitting animation
          </label>
          <PanelSelect
            id="va-sitting-select"
            value={resolveValue(settings.sittingAnimationId)}
            onChange={(value) => update({ sittingAnimationId: toStoredRef(value) })}
            options={options}
          />

          <SliderRow
            stacked
            id="va-idle-delay"
            label="Idle delay (s)"
            min={VOICE_ACTIVITY_BOUNDS.idleDelaySec.min}
            max={VOICE_ACTIVITY_BOUNDS.idleDelaySec.max}
            step={VOICE_ACTIVITY_BOUNDS.idleDelaySec.step}
            value={settings.idleDelaySec}
            onChange={(value) => update({ idleDelaySec: value })}
            onDoubleClick={() =>
              update({ idleDelaySec: VOICE_ACTIVITY_BOUNDS.idleDelaySec.fallback })
            }
          />

          <SliderRow
            stacked
            id="va-sit-delay"
            label="Sit delay (s)"
            min={VOICE_ACTIVITY_BOUNDS.sitDelaySec.min}
            max={VOICE_ACTIVITY_BOUNDS.sitDelaySec.max}
            step={VOICE_ACTIVITY_BOUNDS.sitDelaySec.step}
            value={settings.sitDelaySec}
            onChange={(value) => update({ sitDelaySec: value })}
            onDoubleClick={() =>
              update({ sitDelaySec: VOICE_ACTIVITY_BOUNDS.sitDelaySec.fallback })
            }
          />

          <SliderRow
            stacked
            id="va-threshold"
            label="Audio threshold"
            min={VOICE_ACTIVITY_BOUNDS.threshold.min}
            max={VOICE_ACTIVITY_BOUNDS.threshold.max}
            step={VOICE_ACTIVITY_BOUNDS.threshold.step}
            value={settings.threshold}
            onChange={(value) => update({ threshold: value })}
            onDoubleClick={() =>
              update({ threshold: VOICE_ACTIVITY_BOUNDS.threshold.fallback })
            }
          />
        </>
      )}
    </div>
  );
}
