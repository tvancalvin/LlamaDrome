import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface VisualizerProps {
  analyserRef: RefObject<AnalyserNode | null>;
  active: boolean;
  className?: string;
}

const BAR_COUNT = 24;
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
    let data: Uint8Array<ArrayBuffer> | null = null;

    const resize = () => {
      const nextWidth = Math.max(1, Math.floor(canvas.clientWidth));
      const nextHeight = Math.max(1, Math.floor(canvas.clientHeight));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      if (nextWidth === width && nextHeight === height && canvas.width === nextWidth * dpr) return;
      width = nextWidth;
      height = nextHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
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
      if (analyser && activeRef.current) {
        if (!data || data.length !== analyser.frequencyBinCount) {
          data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
        analyser.getByteFrequencyData(data);
      }
      const maxBin = data ? Math.min(data.length - 1, 48) : 0;

      const gap = 2;
      const barWidth = Math.max(2, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      const usableHeight = height - 2;
      const segmentCount = Math.max(3, Math.floor(usableHeight / (SEGMENT_HEIGHT + SEGMENT_GAP)));
      const bottom = height - 1;
      const isActive = activeRef.current;

      for (let i = 0; i < BAR_COUNT; i += 1) {
        let target = 0;
        if (data && isActive) {
          const lo = Math.min(maxBin, Math.floor(Math.pow(maxBin, i / BAR_COUNT)));
          const hi = Math.min(maxBin + 1, Math.max(lo + 1, Math.floor(Math.pow(maxBin, (i + 1) / BAR_COUNT))));
          let sum = 0;
          let count = 0;
          for (let bin = lo; bin < hi; bin += 1) {
            sum += data[bin] ?? 0;
            count += 1;
          }
          const average = count > 0 ? sum / count : 0;
          target = Math.max(0.035, Math.min(1, Math.pow(average / 255, 1.25) * 1.75));
          // Give the low end a little more body, as a classic WinAmp analyzer does.
          if (i < 4) target = Math.min(1, target * 1.12);
        }

        const current = levels[i];
        levels[i] += (target - current) * (target > current ? 0.5 : 0.1);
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
