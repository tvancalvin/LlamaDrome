import type { VisualizerFrame } from '../../types';
import type { VisualizerDynamics, VisualizerRenderer } from '../../lib/visualizer';
import { VIS_WAVE_POINTS } from '../../lib/visualizer';
import { clamp } from '../../lib/format';
import { plotMargins, syncCanvas } from './canvas2d';
import { createVuMeterRenderer } from './renderVu';

export type Renderer2DMode = 'spectrum' | 'oscilloscope' | 'vu';

const SEGMENTS = 36;

function spectrumColor(fraction: number): string {
  if (fraction > 0.9) return '#ff453a';
  if (fraction > 0.78) return '#ffad36';
  if (fraction > 0.58) return '#f2ee3a';
  return '#39ff3e';
}

function spectrumDimColor(fraction: number): string {
  if (fraction > 0.9) return 'rgba(126, 38, 32, 0.26)';
  if (fraction > 0.78) return 'rgba(126, 85, 30, 0.24)';
  if (fraction > 0.58) return 'rgba(118, 114, 34, 0.22)';
  return 'rgba(32, 108, 42, 0.24)';
}

function buildPalette(litColor: (fraction: number) => string, dimColor: (fraction: number) => string) {
  const lit: string[] = [];
  const dim: string[] = [];
  for (let i = 0; i < SEGMENTS; i += 1) {
    const fraction = (i + 0.5) / SEGMENTS;
    lit.push(litColor(fraction));
    dim.push(dimColor(fraction));
  }
  return { lit, dim };
}

function createSpectrumRenderer(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): VisualizerRenderer {
  const palette = buildPalette(spectrumColor, spectrumDimColor);
  let levels: number[] = [];
  let peaks: number[] = [];
  let barCount = 0;

  const draw = (frame: VisualizerFrame, _dynamics: VisualizerDynamics, _time: number, dt: number) => {
    const { width, height } = syncCanvas(canvas, ctx);
    ctx.fillStyle = '#010402';
    ctx.fillRect(0, 0, width, height);

    const plot = plotMargins(width, height);
    const left = plot.side;
    const top = plot.top;
    const bottom = top + plot.plotH;

    const bg = ctx.createLinearGradient(0, top, 0, bottom);
    bg.addColorStop(0, 'rgba(12, 34, 19, 0.30)');
    bg.addColorStop(1, 'rgba(2, 8, 4, 0.12)');
    ctx.fillStyle = bg;
    ctx.fillRect(left, top, plot.plotW, plot.plotH);
    ctx.fillStyle = 'rgba(57, 255, 62, 0.24)';
    ctx.fillRect(left, bottom + 2, plot.plotW, 1);

    const bars = width >= 1120 ? 48 : width >= 760 ? 36 : 24;
    if (levels.length !== bars) {
      levels = new Array<number>(bars).fill(0);
      peaks = new Array<number>(bars).fill(0);
      barCount = bars;
    }

    const bandCount = frame.bands.length || 1;
    const targetFor = (index: number): number => {
      if (!frame.active) return 0;
      const position = ((index + 0.5) / barCount) * bandCount - 0.5;
      const clamped = clamp(position, 0, bandCount - 1);
      const low = Math.floor(clamped);
      const high = Math.min(bandCount - 1, low + 1);
      const mix = clamped - low;
      const a = Number.isFinite(frame.bands[low]) ? frame.bands[low] : 0;
      const b = Number.isFinite(frame.bands[high]) ? frame.bands[high] : 0;
      return clamp((a + (b - a) * mix) * 1.12, 0, 1);
    };

    const gap = clamp(Math.round(plot.plotH * 0.006), 2, 6);
    const segH = Math.max(2, (plot.plotH - gap * (SEGMENTS - 1)) / SEGMENTS);
    const barGap = Math.max(2, Math.round((plot.plotW / barCount) * 0.28));
    const barW = Math.max(2, (plot.plotW - barGap * (barCount - 1)) / barCount);
    const attack = 1 - Math.exp(-dt * 18);
    const release = 1 - Math.exp(-dt * 5.5);
    const capH = clamp(segH * 0.55, 2, 5);

    for (let i = 0; i < barCount; i += 1) {
      const target = targetFor(i);
      levels[i] += (target - levels[i]) * (target > levels[i] ? attack : release);
      if (levels[i] < 0.002) levels[i] = 0;
      if (peaks[i] < levels[i]) peaks[i] = levels[i];
      else peaks[i] = Math.max(levels[i], peaks[i] - dt * 0.36);

      const x = left + i * (barW + barGap);
      const lit = Math.max(0, Math.min(SEGMENTS, Math.round(levels[i] * SEGMENTS)));
      for (let s = 0; s < SEGMENTS; s += 1) {
        const y = bottom - (s + 1) * segH - s * gap;
        ctx.fillStyle = s < lit ? palette.lit[s] : palette.dim[s];
        ctx.fillRect(x, y, barW, segH);
      }
      if (peaks[i] > 0.02) {
        const peakCell = clamp(Math.floor(peaks[i] * SEGMENTS), 0, SEGMENTS - 1);
        const peakY = bottom - (peakCell + 1) * segH - peakCell * gap;
        ctx.fillStyle = '#fffbe0';
        ctx.fillRect(x, peakY, barW, capH);
      }
    }
  };

  return { draw, dispose: () => undefined };
}

function createOscilloscopeRenderer(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): VisualizerRenderer {
  const smoothed = new Array<number>(VIS_WAVE_POINTS).fill(0);
  let peakLevel = 0.08;

  const draw = (frame: VisualizerFrame, _dynamics: VisualizerDynamics, _time: number, dt: number) => {
    const { width, height } = syncCanvas(canvas, ctx);
    ctx.fillStyle = '#010403';
    ctx.fillRect(0, 0, width, height);

    const plot = plotMargins(width, height);
    const left = plot.side;
    const top = plot.top;
    const plotW = plot.plotW;
    const plotH = plot.plotH;
    const centerY = top + plotH / 2;
    const centerX = width / 2;

    const glow = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, Math.max(width, height) * 0.64);
    glow.addColorStop(0, 'rgba(22, 88, 35, 0.34)');
    glow.addColorStop(0.55, 'rgba(7, 32, 13, 0.22)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(57, 255, 90, 0.10)';
    const cols = 10;
    const rows = 8;
    ctx.beginPath();
    for (let i = 1; i < cols; i += 1) {
      const x = Math.round(left + (i / cols) * plotW) + 0.5;
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + plotH);
    }
    for (let j = 1; j < rows; j += 1) {
      const y = Math.round(top + (j / rows) * plotH) + 0.5;
      ctx.moveTo(left, y);
      ctx.lineTo(left + plotW, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(57, 255, 90, 0.20)';
    ctx.beginPath();
    ctx.moveTo(left, Math.round(centerY) + 0.5);
    ctx.lineTo(left + plotW, Math.round(centerY) + 0.5);
    ctx.moveTo(Math.round(centerX) + 0.5, top);
    ctx.lineTo(Math.round(centerX) + 0.5, top + plotH);
    ctx.stroke();
    ctx.restore();

    const n = VIS_WAVE_POINTS;
    const wave = frame.wave;
    const attack = 1 - Math.exp(-dt * 26);
    const release = 1 - Math.exp(-dt * 14);
    let rawPeak = 0;
    for (let i = 0; i < n; i += 1) {
      let raw = 0;
      if (frame.active && wave.length) {
        const index = Math.min(wave.length - 1, Math.floor((i / n) * wave.length));
        raw = Number.isFinite(wave[index]) ? clamp(wave[index], -1, 1) : 0;
        rawPeak = Math.max(rawPeak, Math.abs(raw));
      }
      const up = Math.abs(raw) > Math.abs(smoothed[i]);
      smoothed[i] += (raw - smoothed[i]) * (up ? attack : release);
      if (Math.abs(smoothed[i]) < 0.0004) smoothed[i] = 0;
    }

    /* Classic scopes auto-scale: quick attack on louder peaks, slow release. */
    const peakTarget = Math.max(0.035, rawPeak);
    const peakRate = peakTarget > peakLevel ? 20 : 1.4;
    peakLevel += (peakTarget - peakLevel) * (1 - Math.exp(-dt * peakRate));
    const autoGain = 0.86 / Math.max(0.035, peakLevel);

    const amplitude = plotH * 0.44;
    const points: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < n; i += 1) {
      const value = clamp(smoothed[i] * autoGain, -0.97, 0.97);
      points.push({
        x: left + (i / (n - 1)) * plotW,
        y: centerY - value * amplitude,
      });
    }

    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < n - 1; i += 1) {
        const next = points[i + 1];
        ctx.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + next.x) / 2, (points[i].y + next.y) / 2);
      }
      const last = points[n - 1];
      ctx.lineTo(last.x, last.y);
    };

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    const layers = [
      { width: Math.max(9, Math.min(22, width * 0.014)), color: 'rgba(40, 255, 70, 0.07)' },
      { width: Math.max(5, Math.min(11, width * 0.007)), color: 'rgba(57, 255, 72, 0.16)' },
      { width: Math.max(2.2, Math.min(4, width * 0.0026)), color: '#3cff4a' },
      { width: Math.max(1, Math.min(1.8, width * 0.0011)), color: '#d9ffd6' },
    ];
    for (const layer of layers) {
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = layer.width;
      trace();
      ctx.stroke();
    }
    ctx.restore();
  };

  return { draw, dispose: () => undefined };
}

export function create2DRenderer(canvas: HTMLCanvasElement, mode: Renderer2DMode): VisualizerRenderer | null {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  if (mode === 'spectrum') return createSpectrumRenderer(canvas, ctx);
  if (mode === 'oscilloscope') return createOscilloscopeRenderer(canvas, ctx);
  return createVuMeterRenderer(canvas, ctx);
}
