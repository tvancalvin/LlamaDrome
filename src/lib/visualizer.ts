import type { VisualizerFrame } from '../types';
import { SPECTRUM_BAR_COUNT } from './spectrum';
import { clamp } from './format';

/** Band and waveform sizes shared by the Player feed and the visualizer window. */
export const VIS_BAND_COUNT = SPECTRUM_BAR_COUNT;
export const VIS_WAVE_POINTS = 128;

export type VisualizerMode = 'spectrum' | 'oscilloscope' | 'vu' | 'plasma' | 'tunnel' | 'milk';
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
];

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
}

export interface VisualizerRenderer {
  draw(frame: VisualizerFrame, dynamics: VisualizerDynamics, time: number, dt: number): void;
  dispose(): void;
}

/*
 * Turn 30 fps band frames into smooth 60 fps envelopes and detect bass beats.
 * The renderers read these values, so all modes react to the same audio state.
 */
export class VisualizerDynamicsState implements VisualizerDynamics {
  bass = 0;
  mid = 0;
  treble = 0;
  energy = 0;
  beat = 0;
  private active = false;

  private targetBass = 0;
  private targetMid = 0;
  private targetTreble = 0;
  private targetEnergy = 0;
  private bassSlow = 0;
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

    const bassRaw = this.active ? mean(0, 3) : 0;
    this.targetBass = bassRaw;
    this.targetMid = this.active ? mean(6, 12) : 0;
    this.targetTreble = this.active ? mean(16, 23) : 0;
    this.targetEnergy = this.active ? mean(0, 23) : 0;

    if (
      this.active &&
      bassRaw > 0.3 &&
      bassRaw > this.bassSlow * 1.2 + 0.015 &&
      now - this.lastBeatAt > 200
    ) {
      this.beat = 1;
      this.lastBeatAt = now;
    }
    this.bassSlow += (bassRaw - this.bassSlow) * 0.055;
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
