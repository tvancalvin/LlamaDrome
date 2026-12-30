import {
  EQ_FREQUENCIES,
  EQ_GAIN_LIMIT,
  EQ_LABELS,
  EQ_PRESET_NAMES,
  type EqPresetName,
  type PlayerControls,
  type ReplayGainMode,
} from '../hooks/usePlayer';
import { cn } from '../lib/format';
import { RetroSlider } from './controls';

function formatDb(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0 dB';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

/** Short label above each slider: +4, -2.5, 0. */
function formatDbShort(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0';
  return `${rounded > 0 ? '+' : ''}${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}`;
}

export function EqualizerPanel({ player }: { player: PlayerControls }) {
  const { eqEnabled, eqGains, preamp, preset, replayGainMode } = player;

  return (
    <section className={cn('eq-panel', !eqEnabled && 'eq-bypassed')} aria-label="Graphic equalizer">
      <div className="eq-body">
        <div className="eq-top">
          <button
            type="button"
            className={cn('eq-power', eqEnabled && 'is-on')}
            onClick={player.toggleEq}
            aria-pressed={eqEnabled}
            title={eqEnabled ? 'Turn equalizer off (bypass)' : 'Turn equalizer on'}
          >
            <span className={cn('led', eqEnabled && 'is-on')} aria-hidden="true" />
            {eqEnabled ? 'ON' : 'OFF'}
          </button>

          <label className="eq-preset">
            <span>PRESET</span>
            <select
              value={preset}
              onChange={(event) => {
                const value = event.target.value;
                if (value !== 'Custom') player.applyPreset(value as EqPresetName);
              }}
              aria-label="Equalizer preset"
            >
              {preset === 'Custom' && (
                <option value="Custom" disabled>
                  Custom
                </option>
              )}
              {EQ_PRESET_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="eq-preset eq-leveling">
            <span>LEVEL</span>
            <select
              value={replayGainMode}
              onChange={(event) => player.setReplayGainMode(event.target.value as ReplayGainMode)}
              aria-label="ReplayGain volume leveling"
              title="ReplayGain volume leveling: Off, Track gain, or Album gain"
            >
              <option value="off">Off</option>
              <option value="track">Track</option>
              <option value="album">Album</option>
            </select>
          </label>

          <button
            type="button"
            className="retro-chip-btn"
            onClick={player.resetEq}
            title="Reset all bands to flat"
          >
            RESET
          </button>
        </div>

        <div className="eq-bank-wrap">
          <div className="eq-scale" aria-hidden="true">
            <span>+12 dB</span>
            <span>0 dB</span>
            <span>-12 dB</span>
          </div>

          <div className="eq-bank">
            <div className="eq-band preamp-band">
              <span className="eq-band-value" title={`Overall EQ gain (preamp): ${formatDb(preamp)}`}>
                {formatDbShort(preamp)}
              </span>
              <RetroSlider
                orientation="vertical"
                className="eq-slider"
                value={preamp}
                min={-EQ_GAIN_LIMIT}
                max={EQ_GAIN_LIMIT}
                step={0.5}
                keyStep={0.5}
                onChange={player.setPreamp}
                ariaLabel="EQ gain"
                ariaValueText={formatDb(preamp)}
                fillTone="amber"
              />
              <span className="eq-band-label">GAIN</span>
            </div>

            <span className="eq-divider" aria-hidden="true" />

            {EQ_FREQUENCIES.map((frequency, i) => {
              const value = eqGains[i] ?? 0;
              return (
                <div className="eq-band" key={frequency}>
                  <span className="eq-band-value" title={formatDb(value)}>{formatDbShort(value)}</span>
                  <RetroSlider
                    orientation="vertical"
                    className="eq-slider"
                    value={value}
                    min={-EQ_GAIN_LIMIT}
                    max={EQ_GAIN_LIMIT}
                    step={0.5}
                    keyStep={0.5}
                    onChange={(next) => player.setEqGain(i, next)}
                    ariaLabel={`${EQ_LABELS[i]} hertz band`}
                    ariaValueText={formatDb(value)}
                  />
                  <span className="eq-band-label">{EQ_LABELS[i]}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
