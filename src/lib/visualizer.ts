import type { VisualizerFrame } from '../types';
import { SPECTRUM_BAR_COUNT } from './spectrum';
import { clamp } from './format';

/** Band and waveform sizes shared by the Player feed and the visualizer window. */
export const VIS_BAND_COUNT = SPECTRUM_BAR_COUNT;
export const VIS_WAVE_POINTS = 128;

export type VisualizerMode = 'spectrum' | 'oscilloscope' | 'vu' | 'plasma' | 'tunnel' | 'milk' | 'dancer';
export type VisualizerKind = '2d' | 'webgl';

export interface VisualizerModeInfo {
  id: VisualizerMode;
  /** Short label for the mode buttons. */
  label: string;
  /** Full name for the mode badge and accessibility labels. */
  name: string;
  kind: VisualizerKind;
}

export const VISUALIZER_MODES: VisualizerModeInfo[] = [
  { id: 'spectrum', label: 'SPECTRUM', name: 'Spectrum Analyzer', kind: '2d' },
  { id: 'oscilloscope', label: 'SCOPE', name: 'Oscilloscope', kind: '2d' },
  { id: 'vu', label: 'VU', name: 'Analog VU Meter', kind: '2d' },
  { id: 'plasma', label: 'PLASMA', name: 'Plasma Flow', kind: 'webgl' },
  { id: 'tunnel', label: 'TUNNEL', name: 'Hypnotic Tunnel', kind: 'webgl' },
  { id: 'milk', label: 'MILK', name: 'Milk Warp', kind: 'webgl' },
  { id: 'dancer', label: 'TRANCER', name: 'Trancer', kind: '2d' },
];

export const VISUALIZER_MODE_STORAGE_KEY = 'winamp.visualizer.mode.v1';

/* Map a number key (1-9) to a visualizer mode, or null for other keys. */
export function visualizerModeForKeyCode(code: string): VisualizerMode | null {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  if (!match) return null;
  return VISUALIZER_MODES[Number(match[1]) - 1]?.id ?? null;
}

export function storeVisualizerMode(mode: VisualizerMode): void {
  try {
    window.localStorage.setItem(VISUALIZER_MODE_STORAGE_KEY, mode);
  } catch {
    /* saved mode is optional */
  }
}

export const EMPTY_VISUALIZER_FRAME: VisualizerFrame = {
  bands: new Array<number>(VIS_BAND_COUNT).fill(0),
  wave: new Array<number>(VIS_WAVE_POINTS).fill(0),
  left: 0,
  right: 0,
  leftRms: 0,
  rightRms: 0,
  active: false,
};

export interface VisualizerDynamics {
  bass: number;
  mid: number;
  treble: number;
  energy: number;
  /** 1 at a detected beat, then fades to 0. */
  beat: number;
  /** Increases by one at each detected beat. */
  beatCount: number;
}

export interface VisualizerRenderer {
  draw(frame: VisualizerFrame, dynamics: VisualizerDynamics, time: number, dt: number): void;
  dispose(): void;
}

/*
 * Beats come from rising energy in the low and middle bands, where kicks and
 * snares sit. The top bands are left out so hi-hats do not drive every pulse.
 * Onset strength is scaled to a 30 fps frame step. A candidate must also fall
 * back on the next frame, so slow pad swells that climb over several frames do
 * not count. Low-band support and a short gap reject speech-like bursts.
 */
const ONSET_BAND_COUNT = 16;
const ONSET_LOW_BAND_COUNT = 4;
const ONSET_NOMINAL_FRAME_MS = 1000 / 30;
const ONSET_MIN_FRAME_MS = 8;
const ONSET_MAX_FRAME_MS = 100;
const ONSET_FLOOR = 0.02;
const ONSET_LOW_FLOOR = 0.02;
const ONSET_AVERAGE_MULTIPLIER = 1.2;
const ONSET_AVERAGE_RATE = 0.08;
const ONSET_MARGIN = 0.012;
const ONSET_RISE_RATIO = 1.15;
const ONSET_FALL_RATIO = 1;
const ONSET_PEAK_MARGIN = 0.001;
const ONSET_MIN_ENERGY = 0.08;
const BEAT_MIN_GAP_MS = 200;

/*
 * Turn 30 fps band frames into smooth 60 fps envelopes and detect beats.
 * A beat is a rise above the recent average, so loud and dense music still
 * pulses on each kick or snare. All modes react to the same audio state.
 */
export class VisualizerDynamicsState implements VisualizerDynamics {
  bass = 0;
  mid = 0;
  treble = 0;
  energy = 0;
  beat = 0;
  beatCount = 0;
  private active = false;

  private targetBass = 0;
  private targetMid = 0;
  private targetTreble = 0;
  private targetEnergy = 0;
  private previousBands: number[] | null = null;
  private previousFrameAt: number | null = null;
  private previousFlux = 0;
  private pendingOnset: { flux: number; previousFlux: number } | null = null;
  private onsetAverage = 0;
  private lastBeatAt = -1000;

  push(frame: VisualizerFrame, now: number) {
    this.active = Boolean(frame.active);
    const bands = frame.bands.length ? frame.bands : EMPTY_VISUALIZER_FRAME.bands;
    const band = (index: number): number => {
      const value = bands[index];
      return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
    };
    const mean = (start: number, end: number): number => {
      let sum = 0;
      let count = 0;
      for (let i = start; i <= end; i += 1) {
        sum += band(i);
        count += 1;
      }
      return count ? sum / count : 0;
    };

    this.targetBass = this.active ? mean(0, 3) : 0;
    this.targetMid = this.active ? mean(6, 12) : 0;
    this.targetTreble = this.active ? mean(16, 23) : 0;
    this.targetEnergy = this.active ? mean(0, 23) : 0;

    if (!this.active) {
      this.previousBands = null;
      this.previousFrameAt = null;
      this.previousFlux = 0;
      this.pendingOnset = null;
      this.onsetAverage = 0;
      return;
    }

    const previous = this.previousBands;
    const previousAt = this.previousFrameAt;
    if (previous && previousAt !== null) {
      const elapsedMs = now - previousAt;
      if (elapsedMs > ONSET_MAX_FRAME_MS) {
        this.previousFlux = 0;
        this.pendingOnset = null;
        this.onsetAverage = 0;
      } else {
        const frameMs = Math.max(ONSET_MIN_FRAME_MS, elapsedMs);
        const scale = ONSET_NOMINAL_FRAME_MS / frameMs;
        let rise = 0;
        let lowRise = 0;
        for (let i = 0; i < ONSET_BAND_COUNT; i += 1) {
          const change = band(i) - previous[i];
          if (change > 0) {
            rise += change;
            if (i < ONSET_LOW_BAND_COUNT) lowRise += change;
          }
        }
        const flux = (rise / ONSET_BAND_COUNT) * scale;
        const lowFlux = (lowRise / ONSET_LOW_BAND_COUNT) * scale;

        const pending = this.pendingOnset;
        this.pendingOnset = null;
        if (
          pending &&
          pending.flux > flux * ONSET_FALL_RATIO + ONSET_PEAK_MARGIN &&
          pending.flux > pending.previousFlux * ONSET_RISE_RATIO + ONSET_PEAK_MARGIN
        ) {
          this.beat = 1;
          this.beatCount += 1;
          this.lastBeatAt = now;
        }

        const threshold = Math.max(
          ONSET_FLOOR,
          this.onsetAverage * ONSET_AVERAGE_MULTIPLIER + ONSET_MARGIN,
        );
        if (
          flux > threshold &&
          lowFlux > ONSET_LOW_FLOOR &&
          this.targetEnergy > ONSET_MIN_ENERGY &&
          now - this.lastBeatAt > BEAT_MIN_GAP_MS
        ) {
          this.pendingOnset = { flux, previousFlux: this.previousFlux };
        }
        this.previousFlux = flux;
        this.onsetAverage += (flux - this.onsetAverage) * ONSET_AVERAGE_RATE;
      }
    }

    if (!previous) this.previousBands = new Array<number>(ONSET_BAND_COUNT);
    const nextBands = this.previousBands as number[];
    for (let i = 0; i < ONSET_BAND_COUNT; i += 1) nextBands[i] = band(i);
    this.previousFrameAt = now;
  }

  tick(dt: number) {
    const smooth = (current: number, target: number, attack: number, release: number): number => {
      const rate = target > current ? attack : release;
      return current + (target - current) * (1 - Math.exp(-rate * dt));
    };
    this.bass = smooth(this.bass, this.targetBass, 18, 6);
    this.mid = smooth(this.mid, this.targetMid, 18, 6.5);
    this.treble = smooth(this.treble, this.targetTreble, 20, 7.5);
    this.energy = smooth(this.energy, this.targetEnergy, 14, 5);
    this.beat = Math.max(0, this.beat - dt * 2.6);
  }
}

export function createVisualizerDynamics(): VisualizerDynamicsState {
  return new VisualizerDynamicsState();
}
