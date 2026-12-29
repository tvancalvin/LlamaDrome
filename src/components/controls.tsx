import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { clamp, cn } from '../lib/format';

/* ------------------------------------------------------------------ */
/* Seven-segment LCD time display                                      */
/* ------------------------------------------------------------------ */

const SEGMENT_LINES: Record<string, [number, number, number, number]> = {
  a: [4, 3, 18, 3],
  b: [20, 5, 20, 18],
  c: [20, 24, 20, 37],
  d: [4, 39, 18, 39],
  e: [2, 24, 2, 37],
  f: [2, 5, 2, 18],
  g: [4, 21, 18, 21],
};

const DIGIT_SEGMENTS: Record<string, string[]> = {
  '0': ['a', 'b', 'c', 'd', 'e', 'f'],
  '1': ['b', 'c'],
  '2': ['a', 'b', 'g', 'e', 'd'],
  '3': ['a', 'b', 'g', 'c', 'd'],
  '4': ['f', 'g', 'b', 'c'],
  '5': ['a', 'f', 'g', 'c', 'd'],
  '6': ['a', 'f', 'g', 'e', 'c', 'd'],
  '7': ['a', 'b', 'c'],
  '8': ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  '9': ['a', 'b', 'c', 'd', 'f', 'g'],
};

const SEGMENT_KEYS = Object.keys(SEGMENT_LINES);
const DIGIT_WIDTH = 22;

function displayTimeParts(seconds: number): { minutes: number; seconds: number; minuteDigits: string; secondDigits: string } {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const capped = Math.min(total, 99 * 60 + 59);
  const minutes = Math.floor(capped / 60);
  const secs = capped % 60;
  return {
    minutes,
    seconds: secs,
    minuteDigits: String(minutes),
    secondDigits: String(secs).padStart(2, '0'),
  };
}

interface SegmentDisplayProps {
  seconds: number;
  colonBlink?: boolean;
  dim?: boolean;
  className?: string;
}

export function SegmentDisplay({ seconds, colonBlink = false, dim = false, className }: SegmentDisplayProps) {
  const { minutes, seconds: secs, minuteDigits, secondDigits } = displayTimeParts(seconds);
  const digits = `${minuteDigits}${secondDigits}`;
  const fourDigits = minuteDigits.length > 1;
  /* Classic WinAmp time: 0:51 with one minute digit, 12:34 with two. */
  const positions = fourDigits ? [1, 1 + DIGIT_WIDTH + 4, 63, 87] : [15, 51, 75];
  const colonX = fourDigits ? 55 : 43;
  const label = `${minutes} minutes ${secs} seconds`;
  return (
    <svg
      className={cn('segment-display', dim && 'is-dim', className)}
      viewBox="0 0 112 42"
      role="img"
      aria-label={`Elapsed time ${label}`}
    >
      {digits.split('').map((digit, digitIndex) => {
        const active = DIGIT_SEGMENTS[digit] ?? [];
        return (
          <g key={digitIndex} transform={`translate(${positions[digitIndex]} 0) skewX(-7)`}>
            {SEGMENT_KEYS.map((key) => {
              const [x1, y1, x2, y2] = SEGMENT_LINES[key];
              return (
                <line
                  key={key}
                  className="seg-ghost"
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                />
              );
            })}
            <g className="seg-active">
              {active.map((key) => {
                const [x1, y1, x2, y2] = SEGMENT_LINES[key];
                return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} />;
              })}
            </g>
          </g>
        );
      })}
      <g transform={`translate(${colonX} 0) skewX(-7)`} className={cn('seg-colon', colonBlink && 'is-blinking')}>
        <circle cx={0} cy={11} r={2.5} />
        <circle cx={0} cy={29} r={2.5} />
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Golden electric llama logo                                          */
/* ------------------------------------------------------------------ */

interface LlamaLogoProps {
  size?: number;
  className?: string;
}

export function LlamaLogo({ size = 58, className }: LlamaLogoProps) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      className={cn('llama-logo', className)}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${id}-gold`} cx="36%" cy="30%" r="78%">
          <stop offset="0" stopColor="#fff8b0" />
          <stop offset="0.35" stopColor="#ffcd3c" />
          <stop offset="0.74" stopColor="#f08a16" />
          <stop offset="1" stopColor="#b64a08" />
        </radialGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="52" r="43" fill="#020a08" opacity="0.55" />
      <circle cx="50" cy="48" r="42" fill={`url(#${id}-gold)`} stroke="#261502" strokeWidth="5" />
      <path
        d="M19 38 A34 34 0 0 1 59 14"
        fill="none"
        stroke={`url(#${id}-shine)`}
        strokeWidth="7"
        strokeLinecap="round"
      />
      {/* Llama head and long neck, cut with sharp electric angles. */}
      <path
        d="M36 11 L32.5 29 L42 27 L47 26 L51 8 L56 27 L63 29.5 L73 34.5 L79 40 L79.5 45 L76 50 L67 51 L60.5 51.5 L58 60 L55 70 L53.5 84 L33 84 L34.5 68 L32.5 47 L33 33 Z"
        fill="#11150e"
        stroke="#11150e"
        strokeWidth="3.4"
        strokeLinejoin="round"
      />
      <g fill="#f6b52a">
        <path d="M37 16 L35.4 25.3 L39.4 24 Z" />
        <path d="M51.7 12.8 L50.7 23.3 L54.2 24.8 Z" />
        <ellipse cx="62" cy="35.5" rx="2.7" ry="1.8" transform="rotate(-12 62 35.5)" />
      </g>
      <path d="M66.5 47 Q71.5 45.8 76.5 46.2" fill="none" stroke="#f6b52a" strokeWidth="1.5" strokeLinecap="round" />
      {/* Electric bolt in the fleece, like the classic WinAmp mark. */}
      <path d="M45 53 L39 65.5 L44.5 65.5 L40 80 L51 63.5 L45.5 63.5 L49.5 53 Z" fill="#ffd24f" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Custom drag slider (mouse, touch, pen and keyboard)                 */
/* ------------------------------------------------------------------ */

interface RetroSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  keyStep?: number;
  onChange: (value: number) => void;
  orientation?: 'horizontal' | 'vertical';
  ariaLabel: string;
  ariaValueText?: string;
  className?: string;
  disabled?: boolean;
  fillTone?: 'green' | 'amber';
}

export function RetroSlider({
  value,
  min,
  max,
  step = 0.01,
  keyStep,
  onChange,
  orientation = 'horizontal',
  ariaLabel,
  ariaValueText,
  className,
  disabled = false,
  fillTone = 'green',
}: RetroSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const range = Math.max(1e-9, max - min);
  const pct = clamp((value - min) / range, 0, 1);

  const quantize = (raw: number) => {
    const stepped = Math.round((raw - min) / step) * step + min;
    return Number(clamp(stepped, min, max).toFixed(4));
  };

  const updateFromPointer = (clientX: number, clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio =
      orientation === 'vertical'
        ? 1 - (clientY - rect.top) / Math.max(1, rect.height)
        : (clientX - rect.left) / Math.max(1, rect.width);
    onChange(quantize(min + clamp(ratio, 0, 1) * range));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    updateFromPointer(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    event.preventDefault();
    updateFromPointer(event.clientX, event.clientY);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* pointer capture may already be released */
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const delta = keyStep ?? step;
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = value + delta;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = value - delta;
    else if (event.key === 'Home') next = min;
    else if (event.key === 'End') next = max;
    else if (event.key === 'PageUp') next = value + delta * 5;
    else if (event.key === 'PageDown') next = value - delta * 5;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(quantize(next));
  };

  const vertical = orientation === 'vertical';
  return (
    <div
      className={cn(
        'retro-slider',
        orientation,
        dragging && 'is-dragging',
        disabled && 'is-disabled',
        `tone-${fillTone}`,
        className,
      )}
    >
      <div
        ref={trackRef}
        className="slider-track"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-orientation={orientation}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuetext={ariaValueText}
        aria-disabled={disabled || undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={handleKeyDown}
      >
        <span
          className="slider-fill"
          style={vertical ? { height: `${pct * 100}%` } : { width: `${pct * 100}%` }}
        />
        <span
          className="slider-thumb"
          style={vertical ? { bottom: `${pct * 100}%` } : { left: `${pct * 100}%` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small bevel helpers                                                 */
/* ------------------------------------------------------------------ */

export function TitleBar({
  icon,
  title,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="win-titlebar">
      <div className="win-titlebar-side win-titlebar-left">
        {icon && <span className="win-titlebar-icon">{icon}</span>}
        <span className="win-titlebar-rule" aria-hidden="true" />
      </div>
      <span className="win-titlebar-title">{title}</span>
      <div className="win-titlebar-side win-titlebar-right">
        <span className="win-titlebar-rule" aria-hidden="true" />
        {actions && <div className="win-titlebar-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function WindowLockButton({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={cn('win-title-btn', locked && 'is-on')}
      onClick={onToggle}
      aria-pressed={locked}
      title={locked ? 'Unlock the Player and Equalizer' : 'Lock the Player and Equalizer so they move together'}
      aria-label={locked ? 'Unlock player and equalizer' : 'Lock player and equalizer'}
    >
      {locked ? <Lock size={10} /> : <LockOpen size={10} />}
    </button>
  );
}
