import { useEffect, useRef } from 'react';
import type { ElectronBridge } from '../types';
import type { PlayerController } from './usePlayer';
import { clamp } from '../lib/format';
import {
  SPECTRUM_FFT_SIZE,
  bandLevelFromFrequencyDb,
  buildSpectrumBands,
  type SpectrumBand,
} from '../lib/spectrum';
import { VIS_BAND_COUNT, VIS_WAVE_POINTS } from '../lib/visualizer';

const FRAME_INTERVAL_MS = 1000 / 30;
const PEAK_FLOOR_DB = 42;

/* Peak sample amplitude mapped from -42 dB to 0 dB. */
function levelFromPeak(data: ArrayLike<number>): number {
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) {
    const value = Math.abs(data[i]);
    if (value > peak) peak = value;
  }
  const db = 20 * Math.log10(Math.max(peak, 1e-5));
  return clamp((db + PEAK_FLOOR_DB) / PEAK_FLOOR_DB, 0, 1);
}

/*
 * In the Player window, sample the audio analysers and send compact frames to
 * the visualizer window through the main process. Runs only while the
 * visualizer window is meant to be open.
 */
export function useVisualizerFeed(player: PlayerController, bridge: ElectronBridge, enabled: boolean) {
  const playerRef = useRef(player);
  playerRef.current = player;

  useEffect(() => {
    if (!enabled) return undefined;

    let raf = 0;
    let lastSent = 0;
    let bandKey = '';
    let bands: SpectrumBand[] = [];
    let frequencyData: Float32Array<ArrayBuffer> | null = null;
    let waveData: Float32Array<ArrayBuffer> | null = null;
    let leftData: Float32Array<ArrayBuffer> | null = null;
    let rightData: Float32Array<ArrayBuffer> | null = null;

    const sendFrame = (now: number) => {
      raf = window.requestAnimationFrame(sendFrame);
      if (now - lastSent < FRAME_INTERVAL_MS) return;
      lastSent = now;

      const current = playerRef.current;
      const analyser = current.analyserRef.current;
      const stereo = current.stereoRef.current;
      const active = current.isPlaying && !current.buffering;

      const bandValues = new Array<number>(VIS_BAND_COUNT).fill(0);
      const wave = new Array<number>(VIS_WAVE_POINTS).fill(0);
      let left = 0;
      let right = 0;

      if (analyser && active) {
        const fftSize = analyser.fftSize || SPECTRUM_FFT_SIZE;
        const sampleRate = analyser.context.sampleRate;
        const key = `${sampleRate}:${fftSize}`;
        if (key !== bandKey) {
          bands = buildSpectrumBands(sampleRate, fftSize, VIS_BAND_COUNT);
          bandKey = key;
        }

        const binCount = analyser.frequencyBinCount;
        if (!frequencyData || frequencyData.length !== binCount) {
          frequencyData = new Float32Array(
            new ArrayBuffer(binCount * Float32Array.BYTES_PER_ELEMENT),
          );
        }
        analyser.getFloatFrequencyData(frequencyData);
        for (let i = 0; i < VIS_BAND_COUNT; i += 1) {
          const band = bands[i];
          if (band) bandValues[i] = bandLevelFromFrequencyDb(frequencyData, band);
        }

        if (!waveData || waveData.length !== fftSize) {
          waveData = new Float32Array(new ArrayBuffer(fftSize * Float32Array.BYTES_PER_ELEMENT));
        }
        analyser.getFloatTimeDomainData(waveData);
        const chunk = Math.max(1, Math.floor(fftSize / VIS_WAVE_POINTS));
        for (let i = 0; i < VIS_WAVE_POINTS; i += 1) {
          const start = i * chunk;
          const end = Math.min(fftSize, start + chunk);
          let sum = 0;
          for (let j = start; j < end; j += 1) sum += waveData[j];
          wave[i] = clamp(sum / Math.max(1, end - start), -1, 1);
        }

        if (stereo) {
          if (!leftData || leftData.length !== stereo.left.fftSize) {
            leftData = new Float32Array(
              new ArrayBuffer(stereo.left.fftSize * Float32Array.BYTES_PER_ELEMENT),
            );
          }
          if (!rightData || rightData.length !== stereo.right.fftSize) {
            rightData = new Float32Array(
              new ArrayBuffer(stereo.right.fftSize * Float32Array.BYTES_PER_ELEMENT),
            );
          }
          stereo.left.getFloatTimeDomainData(leftData);
          stereo.right.getFloatTimeDomainData(rightData);
          left = levelFromPeak(leftData);
          right = levelFromPeak(rightData);
        }
      }

      bridge.publishVisualizerFrame({ bands: bandValues, wave, left, right, active });
    };

    raf = window.requestAnimationFrame(sendFrame);
    return () => window.cancelAnimationFrame(raf);
  }, [bridge, enabled]);
}
