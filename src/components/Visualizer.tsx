import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import {
  SPECTRUM_BAR_COUNT,
  SPECTRUM_FFT_SIZE,
  bandLevelFromFrequencyDb,
  buildSpectrumBands,
  type SpectrumBand,
} from '../lib/spectrum';

interface VisualizerProps {
  analyserRef: RefObject<AnalyserNode | null>;
  active: boolean;
  className?: string;
}

const BAR_COUNT = SPECTRUM_BAR_COUNT;
const SEGMENT_HEIGHT = 3;
const SEGMENT_GAP = 2;

function segmentColor(fraction: number): string {
  if (fraction > 0.82) return '#ffb13d';
  if (fraction > 0.62) return '#e4ff4f';
  return '#63ff78';
}

export function Visualizer({ analyserRef, active, className }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelsRef = useRef<number[]>(new Array(BAR_COUNT).fill(0));
  const peaksRef = useRef<number[]>(new Array(BAR_COUNT).fill(0));
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let frame = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let barWidth = 2;
    let segmentCount = 3;
    let bottom = 0;
    let data: Float32Array<ArrayBuffer> | null = null;
    let bands: SpectrumBand[] = [];
    let bandKey = '';

    const resize = () => {
      const nextWidth = Math.max(1, Math.floor(canvas.clientWidth));
      const nextHeight = Math.max(1, Math.floor(canvas.clientHeight));
      const nextDpr = Math.min(2, window.devicePixelRatio || 1);
      const nextPixelWidth = Math.max(1, Math.floor(nextWidth * nextDpr));
      const nextPixelHeight = Math.max(1, Math.floor(nextHeight * nextDpr));
      if (
        nextWidth === width &&
        nextHeight === height &&
        nextDpr === dpr &&
        canvas.width === nextPixelWidth &&
        canvas.height === nextPixelHeight
      ) {
        return;
      }
      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      canvas.width = nextPixelWidth;
      canvas.height = nextPixelHeight;
      barWidth = Math.max(2, (width - 2 * (BAR_COUNT - 1)) / BAR_COUNT);
      segmentCount = Math.max(3, Math.floor((height - 2) / (SEGMENT_HEIGHT + SEGMENT_GAP)));
      bottom = height - 1;
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    resize();

    const draw = () => {
      frame = window.requestAnimationFrame(draw);
      resize();
      if (width <= 0 || height <= 0) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const analyser = analyserRef.current;
      const levels = levelsRef.current;
      const peaks = peaksRef.current;
      const isActive = activeRef.current;

      if (analyser && isActive) {
        const fftSize = analyser.fftSize || SPECTRUM_FFT_SIZE;
        const sampleRate = analyser.context.sampleRate;
        const nextKey = `${sampleRate}:${fftSize}`;
        if (nextKey !== bandKey) {
          bands = buildSpectrumBands(sampleRate, fftSize, BAR_COUNT);
          bandKey = nextKey;
        }
        if (!data || data.length !== analyser.frequencyBinCount) {
          data = new Float32Array(
            new ArrayBuffer(analyser.frequencyBinCount * Float32Array.BYTES_PER_ELEMENT),
          );
        }
        analyser.getFloatFrequencyData(data);
      }

      const gap = 2;

      for (let i = 0; i < BAR_COUNT; i += 1) {
        let target = 0;
        if (data && isActive && bands[i]) {
          target = bandLevelFromFrequencyDb(data, bands[i]);
        }

        const current = levels[i];
        levels[i] += (target - current) * (target > current ? 0.55 : 0.09);
        if (peaks[i] < levels[i]) peaks[i] = levels[i];
        else peaks[i] = Math.max(levels[i], peaks[i] - (isActive ? 0.012 : 0.03));

        const x = i * (barWidth + gap);
        const litSegments = Math.round(levels[i] * segmentCount);
        const peakSegment = Math.min(segmentCount - 1, Math.round(peaks[i] * segmentCount) - 1);

        for (let s = 0; s < segmentCount; s += 1) {
          const y = bottom - (s + 1) * SEGMENT_HEIGHT - s * SEGMENT_GAP;
          const isLit = s < litSegments;
          const isPeak = s === peakSegment && peaks[i] > 0.08;
          if (isPeak) {
            ctx.fillStyle = peaks[i] > 0.8 ? '#fff2a6' : '#fff8c4';
          } else if (isLit) {
            ctx.fillStyle = segmentColor((s + 0.5) / segmentCount);
          } else {
            ctx.fillStyle = 'rgba(96, 255, 118, 0.075)';
          }
          ctx.fillRect(x, y, barWidth, SEGMENT_HEIGHT);
        }
      }
    };

    frame = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
    };
  }, [analyserRef]);

  return (
    <div className={className ? `visualizer ${className}` : 'visualizer'}>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
