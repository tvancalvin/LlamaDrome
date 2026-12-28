import type { VisualizerFrame } from '../../types';
import type { VisualizerDynamics, VisualizerRenderer } from '../../lib/visualizer';
import { VIS_WAVE_POINTS } from '../../lib/visualizer';
import { clamp } from '../../lib/format';

export type Renderer2DMode = 'spectrum' | 'oscilloscope' | 'peak';

const UI_FONT = '"Pixelify Sans", "Trebuchet MS", sans-serif';
const MONO_FONT = '"VT323", "Courier New", monospace';
const SEGMENTS = 36;

function syncCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { width, height };
}

/* Leave room for the now-playing badge at the top and the mode bar at the bottom. */
function plotMargins(width: number, height: number) {
  const side = Math.max(16, Math.min(34, width * 0.035));
  const top = Math.max(56, Math.min(92, height * 0.105));
  const bottom = Math.max(62, Math.min(92, height * 0.12));
  const plotW = Math.max(1, width - side * 2);
  const plotH = Math.max(1, height - top - bottom);
  return { side, top, bottom, plotW, plotH };
}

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

function peakColor(fraction: number): string {
  if (fraction > 0.95) return '#ff453a';
  if (fraction > 0.87) return '#ff9d34';
  if (fraction > 0.70) return '#f2ee3a';
  return '#39ff3e';
}

function peakDimColor(fraction: number): string {
  if (fraction > 0.95) return 'rgba(126, 38, 32, 0.28)';
  if (fraction > 0.87) return 'rgba(126, 78, 30, 0.24)';
  if (fraction > 0.70) return 'rgba(118, 114, 34, 0.22)';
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

function createPeakMeterRenderer(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): VisualizerRenderer {
  const palette = buildPalette(peakColor, peakDimColor);
  let leftLevel = 0;
  let rightLevel = 0;
  let leftPeak = 0;
  let rightPeak = 0;
  let clipHold = 0;

  const dbText = (level: number): string => (level <= 0.004 ? '-INF' : ((level - 1) * 42).toFixed(1));
  const readoutColor = (level: number): string =>
    level >= 0.95
      ? '#ff5a45'
      : level >= 0.87
        ? '#ff9d34'
        : level >= 0.7
          ? '#f2ee3a'
          : level > 0.004
            ? '#6bff6b'
            : 'rgba(57, 255, 62, 0.42)';

  const draw = (frame: VisualizerFrame, _dynamics: VisualizerDynamics, _time: number, dt: number) => {
    const { width, height } = syncCanvas(canvas, ctx);
    ctx.fillStyle = '#020605';
    ctx.fillRect(0, 0, width, height);

    const plot = plotMargins(width, height);
    const centerX = width / 2;
    const bg = ctx.createRadialGradient(
      centerX,
      plot.top + plot.plotH * 0.45,
      0,
      centerX,
      plot.top + plot.plotH * 0.45,
      Math.max(width, height) * 0.62,
    );
    bg.addColorStop(0, 'rgba(15, 34, 21, 0.36)');
    bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const targetLeft = frame.active && Number.isFinite(frame.left) ? clamp(frame.left, 0, 1) : 0;
    const targetRight = frame.active && Number.isFinite(frame.right) ? clamp(frame.right, 0, 1) : 0;
    const attack = 1 - Math.exp(-dt * 16);
    const drop = 1 - Math.exp(-dt * 4.2);
    leftLevel += (targetLeft - leftLevel) * (targetLeft > leftLevel ? attack : drop);
    rightLevel += (targetRight - rightLevel) * (targetRight > rightLevel ? attack : drop);
    if (leftLevel < 0.002) leftLevel = 0;
    if (rightLevel < 0.002) rightLevel = 0;
    leftPeak = leftLevel > leftPeak ? leftLevel : Math.max(leftLevel, leftPeak - dt * 0.2);
    rightPeak = rightLevel > rightPeak ? rightLevel : Math.max(rightLevel, rightPeak - dt * 0.2);
    if (frame.active && Math.max(targetLeft, targetRight) >= 0.975) clipHold = 1.3;
    else clipHold = Math.max(0, clipHold - dt);

    const colW = clamp(width * 0.075, 34, 86);
    const gap = Math.round(colW * 0.55);
    const meterTop = plot.top + 52;
    const meterBottom = plot.top + plot.plotH - 26;
    const colH = Math.max(40, meterBottom - meterTop);
    const leftX = centerX - gap / 2 - colW;
    const rightX = centerX + gap / 2;

    const clipOn = clipHold > 0;
    ctx.save();
    ctx.font = `700 10px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = clipOn ? '#ff5a45' : 'rgba(122, 43, 37, 0.68)';
    ctx.shadowColor = clipOn ? 'rgba(255, 80, 60, 0.9)' : 'transparent';
    ctx.shadowBlur = clipOn ? 10 : 0;
    ctx.fillText('CLIP', centerX, plot.top + 8);
    ctx.restore();

    const readoutSize = clamp(width * 0.026, 22, 34);
    ctx.save();
    ctx.font = `${readoutSize}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = readoutColor(leftLevel);
    ctx.shadowColor = leftLevel > 0.004 ? 'rgba(57, 255, 62, 0.45)' : 'transparent';
    ctx.shadowBlur = leftLevel > 0.004 ? 6 : 0;
    ctx.fillText(dbText(leftLevel), leftX + colW / 2, plot.top + 30);
    ctx.fillStyle = readoutColor(rightLevel);
    ctx.shadowColor = rightLevel > 0.004 ? 'rgba(57, 255, 62, 0.45)' : 'transparent';
    ctx.fillText(dbText(rightLevel), rightX + colW / 2, plot.top + 30);
    ctx.shadowBlur = 0;
    ctx.font = `${clamp(width * 0.012, 11, 16)}px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(57, 255, 62, 0.5)';
    ctx.fillText('dB', centerX, plot.top + 31);
    ctx.restore();

    /* dB scale on both outer sides. */
    ctx.save();
    ctx.font = `${clamp(width * 0.013, 12, 18)}px ${MONO_FONT}`;
    ctx.textBaseline = 'middle';
    for (const db of [0, -6, -12, -18, -24, -30, -36, -42]) {
      const fraction = (db + 42) / 42;
      const y = meterBottom - fraction * colH;
      ctx.fillStyle = 'rgba(57, 255, 62, 0.34)';
      ctx.fillRect(leftX - 7, y, 4, 1);
      ctx.fillRect(rightX + colW + 3, y, 4, 1);
      ctx.fillStyle = 'rgba(57, 255, 62, 0.58)';
      ctx.textAlign = 'right';
      ctx.fillText(String(db), leftX - 12, y);
      ctx.textAlign = 'left';
      ctx.fillText(String(db), rightX + colW + 12, y);
    }
    ctx.restore();

    for (const x of [leftX, rightX]) {
      ctx.fillStyle = '#010403';
      ctx.fillRect(x - 3, meterTop - 3, colW + 6, colH + 6);
      ctx.fillStyle = '#070d0a';
      ctx.fillRect(x - 1, meterTop - 1, colW + 2, colH + 2);
    }

    const segGap = clamp(Math.round(colH / 90), 2, 4);
    const segH = (colH - segGap * (SEGMENTS - 1)) / SEGMENTS;

    const drawColumn = (x: number, level: number, peak: number) => {
      const lit = level > 0.004 ? Math.max(1, Math.min(SEGMENTS, Math.round(level * SEGMENTS))) : 0;
      for (let s = 0; s < SEGMENTS; s += 1) {
        const y = meterBottom - (s + 1) * segH - s * segGap;
        ctx.fillStyle = s < lit ? palette.lit[s] : palette.dim[s];
        ctx.fillRect(x, y, colW, segH);
      }
      if (peak > 0.02) {
        const peakCell = clamp(Math.floor(peak * SEGMENTS), 0, SEGMENTS - 1);
        const peakY = meterBottom - (peakCell + 1) * segH - peakCell * segGap;
        const capH = Math.max(2, Math.min(segH, 4));
        ctx.fillStyle = '#fffbe0';
        ctx.fillRect(x, peakY + Math.max(0, (segH - capH) / 2), colW, capH);
      }
    };

    drawColumn(leftX, leftLevel, leftPeak);
    drawColumn(rightX, rightLevel, rightPeak);

    ctx.save();
    ctx.font = `700 ${clamp(width * 0.014, 11, 17)}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d4d8ef';
    ctx.fillText('L', leftX + colW / 2, meterBottom + 16);
    ctx.fillText('R', rightX + colW / 2, meterBottom + 16);
    ctx.restore();
  };

  return { draw, dispose: () => undefined };
}

export function create2DRenderer(canvas: HTMLCanvasElement, mode: Renderer2DMode): VisualizerRenderer | null {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  if (mode === 'spectrum') return createSpectrumRenderer(canvas, ctx);
  if (mode === 'oscilloscope') return createOscilloscopeRenderer(canvas, ctx);
  return createPeakMeterRenderer(canvas, ctx);
}
