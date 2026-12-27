import { X } from 'lucide-react';
import {
  EQ_FREQUENCIES,
  EQ_GAIN_LIMIT,
  EQ_LABELS,
  EQ_PRESET_NAMES,
  type EqPresetName,
  type PlayerControls,
} from '../hooks/usePlayer';
import { cn } from '../lib/format';
import { LlamaLogo, RetroSlider, TitleBar } from './controls';

interface EqualizerWindowProps {
  player: PlayerControls;
}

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

export function EqualizerWindow({ player }: EqualizerWindowProps) {
  const { eqEnabled, eqGains, preamp, preset } = player;

  return (
    <section className={cn('window eq-window', !eqEnabled && 'eq-bypassed')} aria-label="Graphic equalizer">
      <TitleBar
        icon={<LlamaLogo size={18} />}
        title="LLAMADROME EQUALIZER"
        subtitle={<span className={cn('titlebar-status', eqEnabled ? 'tone-playing' : 'tone-idle')}>
          <span className={cn('led', eqEnabled && 'is-on')} aria-hidden="true" />
          {eqEnabled ? 'ACTIVE' : 'BYPASSED'}
        </span>}
        actions={
          <button
            type="button"
            className="win-close-btn"
            onClick={() => window.winamp?.windowControl('close')}
            aria-label="Close equalizer"
            title="Close equalizer"
          >
            <X size={14} />
          </button>
        }
      />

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
            <span>+12</span>
            <span>0</span>
            <span>-12</span>
          </div>

          <div className="eq-bank">
            <div className="eq-band preamp-band">
              <span className="eq-band-value" title={formatDb(preamp)}>{formatDbShort(preamp)}</span>
              <RetroSlider
                orientation="vertical"
                className="eq-slider"
                value={preamp}
                min={-EQ_GAIN_LIMIT}
                max={EQ_GAIN_LIMIT}
                step={0.5}
                keyStep={0.5}
                onChange={player.setPreamp}
                ariaLabel="Preamp"
                ariaValueText={formatDb(preamp)}
                fillTone="amber"
              />
              <span className="eq-band-label">PRE</span>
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

        <div className="eq-footer">
          <span>PREAMP</span>
          <span className="eq-footer-dots" aria-hidden="true" />
          <span>{eqEnabled ? `${preset === 'Custom' ? 'CUSTOM CURVE' : preset.toUpperCase()} APPLIED` : 'BYPASSED · FLAT SIGNAL'}</span>
        </div>
      </div>
    </section>
  );
}
