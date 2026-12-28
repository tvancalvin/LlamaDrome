import type { VisualizerFrame } from '../../types';
import type { VisualizerDynamics, VisualizerRenderer } from '../../lib/visualizer';
import { clamp } from '../../lib/format';
import { plotMargins, syncCanvas } from './canvas2d';

const VU_SANS_FONT = '"DejaVu Sans", "Liberation Sans", Arial, sans-serif';
const VU_SERIF_FONT = '"DejaVu Serif", Georgia, "Liberation Serif", serif';
const VU_FLOOR_DB = 42;

/*
 * The meter face uses a compressed scale at the left and a wider red zone at
 * the right, like a real VU meter. Each mark stores its position across the arc.
 */
const VU_MARKS: ReadonlyArray<{ value: number; fraction: number }> = [
  { value: -20, fraction: 0 },
  { value: -10, fraction: 0.2 },
  { value: -7, fraction: 0.3 },
  { value: -5, fraction: 0.385 },
  { value: -3, fraction: 0.475 },
  { value: -2, fraction: 0.535 },
  { value: -1, fraction: 0.605 },
  { value: 0, fraction: 0.68 },
  { value: 1, fraction: 0.79 },
  { value: 2, fraction: 0.9 },
  { value: 3, fraction: 1 },
];
const VU_MINOR_TICKS = [-18, -16, -14, -12, -8.5, -6, -4, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5];

/* 0 VU sits at -20 dBFS RMS, a common digital calibration, so real music moves well across the face. */
const VU_ZERO_REFERENCE_DB = -20;
/* The lamp lights near full scale, even at the default 80% player volume. */
const VU_PEAK_LAMP_LEVEL = 0.925;
const VU_PEAK_HOLD_SECONDS = 1.15;
const CACHE_SETTLE_SECONDS = 0.1;

type GradientStop = readonly [offset: number, color: string];

function linear(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly GradientStop[],
): CanvasGradient {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function radial(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
  stops: readonly GradientStop[],
): CanvasGradient {
  const gradient = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function fillLinear(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly GradientStop[],
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = linear(ctx, x0, y0, x1, y1, stops);
  ctx.fillRect(x, y, w, h);
}

function vuToFraction(value: number): number {
  if (!Number.isFinite(value) || value <= VU_MARKS[0].value) return 0;
  for (let i = 1; i < VU_MARKS.length; i += 1) {
    const previous = VU_MARKS[i - 1];
    const current = VU_MARKS[i];
    if (value <= current.value) {
      const mix = (value - previous.value) / (current.value - previous.value);
      return previous.fraction + (current.fraction - previous.fraction) * mix;
    }
  }
  return 1;
}

interface VuMeterGeometry {
  caseX: number;
  caseY: number;
  caseW: number;
  caseH: number;
  faceX: number;
  faceY: number;
  faceW: number;
  faceH: number;
  pivotX: number;
  pivotY: number;
  radius: number;
  ledX: number;
  ledY: number;
  ledR: number;
  label: string;
}

interface VuLayout {
  meters: [VuMeterGeometry, VuMeterGeometry];
  pad: number;
  caseRadius: number;
  faceRadius: number;
  sweep: number;
  halfSweep: number;
}

interface VuNeedleState {
  position: number;
  velocity: number;
}

function buildVuLayout(width: number, height: number): VuLayout {
  const plot = plotMargins(width, height);
  const gap = clamp(plot.plotW * 0.028, 12, 34);
  const aspect = 1.52;
  const padRatio = 0.055;
  const faceH = Math.max(
    64,
    Math.min(plot.plotH * 0.84, (plot.plotW - gap) / (2 * (aspect + padRatio * 2))),
  );
  const faceW = faceH * aspect;
  const pad = clamp(faceH * padRatio, 6, 14);
  const caseW = faceW + pad * 2;
  const caseH = faceH + pad * 2;
  const startX = (width - (caseW * 2 + gap)) / 2;
  const startY = plot.top + (plot.plotH - caseH) / 2;
  const halfSweep = (52 * Math.PI) / 180;
  const makeMeter = (index: number, label: string): VuMeterGeometry => {
    const caseX = startX + index * (caseW + gap);
    const faceX = caseX + pad;
    const faceY = startY + pad;
    return {
      caseX,
      caseY: startY,
      caseW,
      caseH,
      faceX,
      faceY,
      faceW,
      faceH,
      pivotX: faceX + faceW / 2,
      pivotY: faceY + faceH * 0.825,
      radius: faceH * 0.635,
      ledX: faceX + faceW - clamp(faceW * 0.085, 24, 48),
      /* On small meters the lamp moves to the free lower corner so its label still fits. */
      ledY:
        faceH < 150
          ? faceY + faceH * 0.91
          : faceY + clamp(faceH * 0.105, 16, 36),
      ledR: clamp(faceH * 0.018, 2.8, 5.6),
      label,
    };
  };
  return {
    meters: [makeMeter(0, 'LEFT'), makeMeter(1, 'RIGHT')],
    pad,
    caseRadius: clamp(faceH * 0.03, 5, 12),
    faceRadius: clamp(faceH * 0.02, 3, 8),
    sweep: halfSweep * 2,
    halfSweep,
  };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  spacing: number,
) {
  const chars = Array.from(text);
  const widths = chars.map((char) => ctx.measureText(char).width);
  const total = widths.reduce((sum, value) => sum + value, 0) + spacing * Math.max(0, chars.length - 1);
  const previousAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  let x = centerX - total / 2;
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], x, y);
    x += widths[i] + spacing;
  }
  ctx.textAlign = previousAlign;
}

function drawVuPaperTexture(ctx: CanvasRenderingContext2D, faceX: number, faceY: number, faceW: number, faceH: number) {
  let seed = 0x9e3779b9;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.save();
  for (let i = 0; i < 70; i += 1) {
    const x = faceX + random() * faceW;
    const y = faceY + random() * faceH;
    const radius = 0.3 + random() * 1.3;
    ctx.fillStyle = random() > 0.5 ? 'rgba(82, 52, 22, 0.035)' : 'rgba(255, 250, 232, 0.05)';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 14; i += 1) {
    const y = faceY + random() * faceH;
    ctx.strokeStyle = 'rgba(92, 62, 28, 0.028)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(faceX, y);
    ctx.lineTo(faceX + faceW, y + (random() - 0.5) * 4);
    ctx.stroke();
  }
  ctx.restore();
}

function drawVuScrew(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = radial(
    ctx,
    x - radius * 0.35,
    y - radius * 0.35,
    0,
    x,
    y,
    radius,
    [
      [0, '#d9b872'],
      [0.55, '#8c6a36'],
      [1, '#3a2913'],
    ],
  );
  ctx.fill();
  ctx.strokeStyle = 'rgba(12, 8, 4, 0.8)';
  ctx.lineWidth = Math.max(1, radius * 0.28);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(22, 15, 8, 0.75)';
  ctx.lineWidth = Math.max(1, radius * 0.34);
  ctx.beginPath();
  ctx.moveTo(x - radius * 0.58, y + radius * 0.28);
  ctx.lineTo(x + radius * 0.58, y - radius * 0.28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x - radius * 0.32, y - radius * 0.36, radius * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 244, 214, 0.35)';
  ctx.fill();
}

function drawVuScale(ctx: CanvasRenderingContext2D, meter: VuMeterGeometry, layout: VuLayout) {
  const { faceY, faceH, pivotX, pivotY, radius } = meter;
  const startAngle = -Math.PI / 2 - layout.halfSweep;
  const endAngle = -Math.PI / 2 + layout.halfSweep;
  const zeroFraction = vuToFraction(0);

  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(pivotX, pivotY, radius, startAngle, endAngle);
  ctx.strokeStyle = 'rgba(45, 32, 18, 0.92)';
  ctx.lineWidth = clamp(faceH * 0.006, 1.2, 2.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(pivotX, pivotY, radius, startAngle + layout.sweep * zeroFraction, endAngle);
  ctx.strokeStyle = '#aa2d1f';
  ctx.lineWidth = clamp(faceH * 0.01, 2, 4.4);
  ctx.stroke();

  const tick = (fraction: number, inner: number, outer: number) => {
    const angle = startAngle + fraction * layout.sweep;
    ctx.beginPath();
    ctx.moveTo(
      pivotX + Math.cos(angle) * (radius - inner),
      pivotY + Math.sin(angle) * (radius - inner),
    );
    ctx.lineTo(
      pivotX + Math.cos(angle) * (radius + outer),
      pivotY + Math.sin(angle) * (radius + outer),
    );
    ctx.stroke();
  };

  ctx.lineCap = 'round';
  const minorWidth = clamp(faceH * 0.0052, 1, 1.9);
  for (const value of VU_MINOR_TICKS) {
    ctx.strokeStyle = value > 0 ? 'rgba(166, 44, 31, 0.78)' : 'rgba(45, 32, 18, 0.7)';
    ctx.lineWidth = minorWidth;
    tick(vuToFraction(value), faceH * 0.028, faceH * 0.024);
  }

  const majorWidth = clamp(faceH * 0.0095, 1.5, 3.4);
  for (const mark of VU_MARKS) {
    ctx.strokeStyle = mark.value > 0 ? '#a62c1f' : 'rgba(43, 31, 18, 0.95)';
    ctx.lineWidth = majorWidth;
    tick(mark.fraction, faceH * 0.04, faceH * 0.036);
  }

  const labelSize = clamp(faceH * 0.05, 9, 22);
  ctx.font = `700 ${labelSize}px ${VU_SANS_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labelRadius = radius + clamp(faceH * 0.108, 18, 48);
  for (const mark of VU_MARKS) {
    const angle = startAngle + mark.fraction * layout.sweep;
    ctx.fillStyle = mark.value > 0 ? '#a22b1e' : 'rgba(42, 30, 17, 0.95)';
    const text = mark.value > 0 ? `+${mark.value}` : String(mark.value);
    ctx.fillText(
      text,
      pivotX + Math.cos(angle) * labelRadius,
      pivotY + Math.sin(angle) * labelRadius,
    );
  }

  const vuSize = clamp(faceH * 0.145, 16, 64);
  ctx.font = `700 ${vuSize}px ${VU_SERIF_FONT}`;
  ctx.fillStyle = 'rgba(43, 31, 18, 0.86)';
  ctx.fillText('VU', pivotX, faceY + faceH * 0.645);
  const channelSize = clamp(faceH * 0.04, 8, 16);
  ctx.font = `700 ${channelSize}px ${VU_SANS_FONT}`;
  ctx.fillStyle = 'rgba(43, 31, 18, 0.78)';
  drawTrackedText(ctx, meter.label, pivotX, faceY + faceH * 0.93, Math.max(1, channelSize * 0.18));

  const lampLabelSize = clamp(faceH * 0.027, 6.5, 11);
  ctx.font = `700 ${lampLabelSize}px ${VU_SANS_FONT}`;
  ctx.fillStyle = 'rgba(43, 31, 18, 0.64)';
  ctx.textAlign = 'right';
  ctx.fillText('PEAK', meter.ledX - meter.ledR - lampLabelSize * 0.55, meter.ledY);
  ctx.textAlign = 'center';
  ctx.beginPath();
  ctx.arc(meter.ledX, meter.ledY, meter.ledR + Math.max(1.4, meter.ledR * 0.38), 0, Math.PI * 2);
  ctx.fillStyle = '#2d2114';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 240, 205, 0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawVuMeterStatic(ctx: CanvasRenderingContext2D, meter: VuMeterGeometry, layout: VuLayout) {
  const { caseX, caseY, caseW, caseH, faceX, faceY, faceW, faceH } = meter;
  const shade = '56, 33, 11';

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = faceH * 0.085;
  ctx.shadowOffsetY = faceH * 0.03;
  roundRectPath(ctx, caseX, caseY, caseW, caseH, layout.caseRadius);
  ctx.fillStyle = '#0b0907';
  ctx.fill();
  ctx.restore();

  roundRectPath(ctx, caseX, caseY, caseW, caseH, layout.caseRadius);
  ctx.fillStyle = linear(ctx, caseX, caseY, caseX + caseW, caseY + caseH, [
    [0, '#4b3a2a'],
    [0.12, '#2b2119'],
    [0.5, '#18130f'],
    [0.88, '#0d0a08'],
    [1, '#261e16'],
  ]);
  ctx.fill();
  ctx.strokeStyle = 'rgba(4, 3, 2, 0.92)';
  ctx.lineWidth = Math.max(1, faceH * 0.007);
  ctx.stroke();

  roundRectPath(ctx, caseX + 1, caseY + 1, caseW - 2, caseH - 2, Math.max(1, layout.caseRadius - 1));
  ctx.strokeStyle = linear(ctx, 0, caseY, 0, caseY + caseH, [
    [0, 'rgba(255, 225, 180, 0.24)'],
    [0.1, 'rgba(255, 225, 180, 0.04)'],
    [0.88, 'rgba(0, 0, 0, 0)'],
    [1, 'rgba(0, 0, 0, 0.45)'],
  ]);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = faceH * 0.028;
  ctx.shadowOffsetY = faceH * 0.01;
  roundRectPath(ctx, faceX, faceY, faceW, faceH, layout.faceRadius);
  ctx.fillStyle = '#efdcb0';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, faceX, faceY, faceW, faceH, layout.faceRadius);
  ctx.clip();

  fillLinear(ctx, faceX, faceY, faceX + faceW * 0.22, faceY + faceH, [
    [0, '#f9eed2'],
    [0.42, '#f2e1b8'],
    [0.8, '#e3ca94'],
    [1, '#c7a368'],
  ], faceX, faceY, faceW, faceH);

  ctx.fillStyle = radial(
    ctx,
    faceX + faceW * 0.47,
    faceY + faceH * 0.4,
    0,
    faceX + faceW * 0.47,
    faceY + faceH * 0.4,
    faceW * 0.62,
    [
      [0, 'rgba(255, 253, 236, 0.55)'],
      [0.55, 'rgba(255, 238, 193, 0.18)'],
      [1, 'rgba(104, 66, 24, 0.22)'],
    ],
  );
  ctx.fillRect(faceX, faceY, faceW, faceH);

  drawVuPaperTexture(ctx, faceX, faceY, faceW, faceH);

  /* Edge shading gives the paper a recessed, backlit look. */
  fillLinear(ctx, 0, faceY, 0, faceY + faceH * 0.15, [
    [0, `rgba(${shade}, 0.34)`],
    [1, `rgba(${shade}, 0)`],
  ], faceX, faceY, faceW, faceH * 0.15);
  fillLinear(ctx, 0, faceY + faceH * 0.86, 0, faceY + faceH, [
    [0, `rgba(${shade}, 0)`],
    [1, `rgba(${shade}, 0.3)`],
  ], faceX, faceY + faceH * 0.86, faceW, faceH * 0.14);
  fillLinear(ctx, faceX, 0, faceX + faceW * 0.07, 0, [
    [0, `rgba(${shade}, 0.25)`],
    [1, `rgba(${shade}, 0)`],
  ], faceX, faceY, faceW * 0.07, faceH);
  fillLinear(ctx, faceX + faceW * 0.93, 0, faceX + faceW, 0, [
    [0, `rgba(${shade}, 0)`],
    [1, `rgba(${shade}, 0.25)`],
  ], faceX + faceW * 0.93, faceY, faceW * 0.07, faceH);

  drawVuScale(ctx, meter, layout);
  ctx.restore();

  roundRectPath(ctx, faceX, faceY, faceW, faceH, layout.faceRadius);
  ctx.strokeStyle = 'rgba(42, 27, 11, 0.8)';
  ctx.lineWidth = clamp(faceH * 0.011, 1.4, 3.6);
  ctx.stroke();
  roundRectPath(ctx, faceX + 1.5, faceY + 1.5, faceW - 3, faceH - 3, Math.max(1, layout.faceRadius - 1));
  ctx.strokeStyle = 'rgba(255, 246, 216, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const screwR = clamp(layout.pad * 0.34, 2, 4.8);
  const screwInset = layout.pad * 0.5;
  drawVuScrew(ctx, caseX + screwInset, caseY + screwInset, screwR);
  drawVuScrew(ctx, caseX + caseW - screwInset, caseY + screwInset, screwR);
  drawVuScrew(ctx, caseX + screwInset, caseY + caseH - screwInset, screwR);
  drawVuScrew(ctx, caseX + caseW - screwInset, caseY + caseH - screwInset, screwR);
}

function drawVuBackdrop(ctx: CanvasRenderingContext2D, width: number, height: number, layout: VuLayout) {
  ctx.fillStyle = '#070605';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = radial(
    ctx,
    width / 2,
    height * 0.47,
    0,
    width / 2,
    height * 0.47,
    Math.max(width, height) * 0.7,
    [
      [0, 'rgba(92, 60, 27, 0.24)'],
      [0.55, 'rgba(29, 19, 10, 0.12)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ],
  );
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 220, 170, 0.018)';
  ctx.lineWidth = 1;
  for (let y = 3; y < height; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();

  for (const meter of layout.meters) {
    const centerX = meter.faceX + meter.faceW / 2;
    const centerY = meter.faceY + meter.faceH * 0.45;
    ctx.fillStyle = radial(ctx, centerX, centerY, meter.faceW * 0.1, centerX, centerY, meter.caseW * 0.72, [
      [0, 'rgba(255, 184, 90, 0.16)'],
      [0.6, 'rgba(150, 92, 36, 0.07)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ]);
    ctx.fillRect(
      meter.caseX - meter.caseW * 0.25,
      meter.caseY - meter.caseH * 0.3,
      meter.caseW * 1.5,
      meter.caseH * 1.6,
    );
    drawVuMeterStatic(ctx, meter, layout);
  }
}

function drawVuGlass(ctx: CanvasRenderingContext2D, layout: VuLayout) {
  for (const meter of layout.meters) {
    const { faceX, faceY, faceW, faceH } = meter;
    ctx.save();
    roundRectPath(ctx, faceX, faceY, faceW, faceH, layout.faceRadius);
    ctx.clip();

    fillLinear(ctx, faceX, faceY, faceX + faceW * 0.78, faceY + faceH, [
      [0, 'rgba(255, 255, 255, 0.22)'],
      [0.15, 'rgba(255, 255, 255, 0.065)'],
      [0.29, 'rgba(255, 255, 255, 0)'],
      [0.72, 'rgba(255, 255, 255, 0)'],
      [0.88, 'rgba(255, 255, 255, 0.035)'],
      [1, 'rgba(255, 255, 255, 0.085)'],
    ], faceX, faceY, faceW, faceH);

    fillLinear(ctx, 0, faceY, 0, faceY + faceH * 0.33, [
      [0, 'rgba(255, 255, 255, 0.14)'],
      [1, 'rgba(255, 255, 255, 0)'],
    ], faceX, faceY, faceW, faceH * 0.33);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.beginPath();
    ctx.moveTo(faceX + faceW * 0.18, faceY);
    ctx.lineTo(faceX + faceW * 0.34, faceY);
    ctx.lineTo(faceX + faceW * 0.12, faceY + faceH);
    ctx.lineTo(faceX - faceW * 0.04, faceY + faceH);
    ctx.closePath();
    ctx.fill();

    fillLinear(ctx, 0, faceY, 0, faceY + faceH, [
      [0, 'rgba(30, 18, 8, 0.2)'],
      [0.05, 'rgba(30, 18, 8, 0)'],
      [0.95, 'rgba(30, 18, 8, 0)'],
      [1, 'rgba(30, 18, 8, 0.24)'],
    ], faceX, faceY, faceW, faceH);

    ctx.restore();
  }
}

function drawVuNeedle(
  ctx: CanvasRenderingContext2D,
  meter: VuMeterGeometry,
  fraction: number,
  faceH: number,
  sweep: number,
) {
  const length = meter.radius + faceH * 0.022;
  const tail = meter.radius * 0.105;
  const hubHalf = Math.max(1.6, faceH * 0.0095);
  const tipHalf = Math.max(0.55, faceH * 0.003);
  const angle = (clamp(fraction, -0.025, 1.03) - 0.5) * sweep;
  const needlePath = () => {
    ctx.beginPath();
    ctx.moveTo(-hubHalf, tail);
    ctx.lineTo(hubHalf, tail);
    ctx.lineTo(tipHalf, -length);
    ctx.lineTo(-tipHalf, -length);
    ctx.closePath();
  };

  ctx.save();
  ctx.translate(meter.pivotX, meter.pivotY);
  ctx.rotate(angle);

  ctx.save();
  ctx.translate(faceH * 0.013, faceH * 0.02);
  ctx.fillStyle = 'rgba(45, 26, 8, 0.18)';
  needlePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = linear(ctx, -hubHalf, 0, hubHalf, 0, [
    [0, '#3b2d1e'],
    [0.42, '#17110b'],
    [1, '#090604'],
  ]);
  needlePath();
  ctx.fill();

  const tipStart = -length * 0.88;
  const tipHalfBase = tipHalf + (hubHalf - tipHalf) * 0.12;
  ctx.fillStyle = '#ae2f20';
  ctx.beginPath();
  ctx.moveTo(-tipHalfBase, tipStart);
  ctx.lineTo(tipHalfBase, tipStart);
  ctx.lineTo(tipHalf, -length);
  ctx.lineTo(-tipHalf, -length);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 235, 195, 0.12)';
  ctx.lineWidth = Math.max(0.6, faceH * 0.0022);
  ctx.beginPath();
  ctx.moveTo(-hubHalf * 0.15, tail * 0.25);
  ctx.lineTo(0, -length * 0.87);
  ctx.stroke();

  ctx.restore();
}

function drawVuPivot(ctx: CanvasRenderingContext2D, meter: VuMeterGeometry, faceH: number) {
  const hubRadius = clamp(faceH * 0.044, 7, 15);
  ctx.save();
  ctx.beginPath();
  ctx.arc(meter.pivotX, meter.pivotY, hubRadius, 0, Math.PI * 2);
  ctx.fillStyle = radial(
    ctx,
    meter.pivotX - hubRadius * 0.35,
    meter.pivotY - hubRadius * 0.4,
    hubRadius * 0.05,
    meter.pivotX,
    meter.pivotY,
    hubRadius,
    [
      [0, '#725d41'],
      [0.45, '#302417'],
      [1, '#0b0805'],
    ],
  );
  ctx.fill();
  ctx.strokeStyle = 'rgba(18, 12, 6, 0.9)';
  ctx.lineWidth = Math.max(1, faceH * 0.004);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(meter.pivotX, meter.pivotY, hubRadius * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = '#b89158';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(meter.pivotX - hubRadius * 0.08, meter.pivotY - hubRadius * 0.1, hubRadius * 0.13, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 240, 205, 0.55)';
  ctx.fill();
  ctx.restore();
}

function drawVuLamp(ctx: CanvasRenderingContext2D, meter: VuMeterGeometry, hold: number) {
  const on = hold > 0;
  ctx.save();
  if (on) {
    ctx.shadowColor = 'rgba(255, 72, 48, 0.95)';
    ctx.shadowBlur = meter.ledR * 2.8;
  }
  ctx.beginPath();
  ctx.arc(meter.ledX, meter.ledY, meter.ledR, 0, Math.PI * 2);
  ctx.fillStyle = radial(
    ctx,
    meter.ledX - meter.ledR * 0.35,
    meter.ledY - meter.ledR * 0.35,
    0,
    meter.ledX,
    meter.ledY,
    meter.ledR,
    on
      ? [
          [0, '#fff0d8'],
          [0.35, '#ff6a4d'],
          [1, '#a41810'],
        ]
      : [
          [0, '#7b3a30'],
          [1, '#3a1713'],
        ],
  );
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(meter.ledX - meter.ledR * 0.3, meter.ledY - meter.ledR * 0.3, meter.ledR * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = on ? 'rgba(255, 255, 245, 0.65)' : 'rgba(255, 255, 245, 0.14)';
  ctx.fill();
}

function stepVuNeedle(state: VuNeedleState, target: number, dt: number) {
  const steps = 2;
  const step = Math.min(0.05, Math.max(0.001, dt)) / steps;
  for (let i = 0; i < steps; i += 1) {
    const acceleration = (target - state.position) * 160 - state.velocity * 20;
    state.velocity += acceleration * step;
    state.position += state.velocity * step;
  }
  if (state.position < -0.018) {
    state.position = -0.018;
    state.velocity *= -0.18;
  } else if (state.position > 1.035) {
    state.position = 1.035;
    state.velocity *= -0.22;
  }
}

export function createVuMeterRenderer(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): VisualizerRenderer {
  const leftNeedle: VuNeedleState = { position: 0, velocity: 0 };
  const rightNeedle: VuNeedleState = { position: 0, velocity: 0 };
  let leftPeakHold = 0;
  let rightPeakHold = 0;
  let layout: VuLayout | null = null;
  let backdrop: HTMLCanvasElement | null = null;
  let glass: HTMLCanvasElement | null = null;

  /* Sizes of the cached layers. While the window is resized, the old layers stretch
   * to the new canvas so the app does not redraw two full offscreen canvases every frame. */
  let cacheKey = '';
  let cacheWidth = 1;
  let cacheHeight = 1;
  let pendingKey = '';
  let pendingSince = 0;

  const rebuild = (width: number, height: number, dpr: number) => {
    const nextLayout = buildVuLayout(width, height);
    layout = nextLayout;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    const makeLayer = (paint: (layerCtx: CanvasRenderingContext2D) => void): HTMLCanvasElement | null => {
      const layer = document.createElement('canvas');
      layer.width = pixelWidth;
      layer.height = pixelHeight;
      const layerCtx = layer.getContext('2d');
      if (!layerCtx) return null;
      layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint(layerCtx);
      return layer;
    };
    backdrop = makeLayer((layerCtx) => drawVuBackdrop(layerCtx, width, height, nextLayout));
    glass = makeLayer((layerCtx) => drawVuGlass(layerCtx, nextLayout));
    cacheKey = `${width}x${height}@${dpr}`;
    cacheWidth = width;
    cacheHeight = height;
    pendingKey = '';
  };

  const draw = (frame: VisualizerFrame, _dynamics: VisualizerDynamics, time: number, dt: number) => {
    const { width, height, dpr } = syncCanvas(canvas, ctx);
    const nextKey = `${width}x${height}@${dpr}`;
    if (!layout) {
      rebuild(width, height, dpr);
    } else if (cacheKey !== nextKey) {
      if (pendingKey !== nextKey) {
        pendingKey = nextKey;
        pendingSince = time;
      } else if (time - pendingSince >= CACHE_SETTLE_SECONDS) {
        rebuild(width, height, dpr);
      }
    } else if (pendingKey) {
      pendingKey = '';
    }
    if (!layout) return;
    const currentLayout = layout;
    const stretched = cacheKey !== nextKey;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));

    const active = Boolean(frame.active);
    const leftPeak = active && Number.isFinite(frame.left) ? clamp(frame.left, 0, 1) : 0;
    const rightPeak = active && Number.isFinite(frame.right) ? clamp(frame.right, 0, 1) : 0;
    const leftLevel =
      active && Number.isFinite(frame.leftRms) ? clamp(frame.leftRms, 0, 1) : leftPeak;
    const rightLevel =
      active && Number.isFinite(frame.rightRms) ? clamp(frame.rightRms, 0, 1) : rightPeak;

    const targetFor = (level: number): number => {
      if (!active || level <= 0) return 0;
      const db = level * VU_FLOOR_DB - VU_FLOOR_DB;
      return vuToFraction(db - VU_ZERO_REFERENCE_DB);
    };
    stepVuNeedle(leftNeedle, targetFor(leftLevel), dt);
    stepVuNeedle(rightNeedle, targetFor(rightLevel), dt);

    leftPeakHold = leftPeak >= VU_PEAK_LAMP_LEVEL ? VU_PEAK_HOLD_SECONDS : Math.max(0, leftPeakHold - dt);
    rightPeakHold = rightPeak >= VU_PEAK_LAMP_LEVEL ? VU_PEAK_HOLD_SECONDS : Math.max(0, rightPeakHold - dt);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (backdrop) {
      if (stretched) ctx.drawImage(backdrop, 0, 0, pixelWidth, pixelHeight);
      else ctx.drawImage(backdrop, 0, 0);
    }
    ctx.restore();

    const scaleX = stretched ? pixelWidth / cacheWidth : dpr;
    const scaleY = stretched ? pixelHeight / cacheHeight : dpr;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    const leftMeter = currentLayout.meters[0];
    const rightMeter = currentLayout.meters[1];
    drawVuNeedle(ctx, leftMeter, leftNeedle.position, leftMeter.faceH, currentLayout.sweep);
    drawVuPivot(ctx, leftMeter, leftMeter.faceH);
    drawVuLamp(ctx, leftMeter, leftPeakHold);
    drawVuNeedle(ctx, rightMeter, rightNeedle.position, rightMeter.faceH, currentLayout.sweep);
    drawVuPivot(ctx, rightMeter, rightMeter.faceH);
    drawVuLamp(ctx, rightMeter, rightPeakHold);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (glass) {
      if (stretched) ctx.drawImage(glass, 0, 0, pixelWidth, pixelHeight);
      else ctx.drawImage(glass, 0, 0);
    }
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  return {
    draw,
    dispose: () => {
      backdrop = null;
      glass = null;
      layout = null;
    },
  };
}
