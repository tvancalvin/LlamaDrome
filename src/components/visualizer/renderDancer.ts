import type { VisualizerFrame } from '../../types';
import type { VisualizerDynamics, VisualizerRenderer } from '../../lib/visualizer';
import {
  advanceDancerPlayback,
  createDancerPlaybackState,
  dancerFrameIndexAt,
  type DancerClip,
} from '../../lib/dancer';
import { clamp } from '../../lib/format';
import { plotMargins, syncCanvas } from './canvas2d';

const TRAIL_COUNT = 8;
const TRAIL_STEP_SECONDS = 0.07;
/* Show the new clip partly on the switch frame, then fade it in quickly. */
const CLIP_SWITCH_FADE_SECONDS = 0.24;
const CLIP_SWITCH_FADE_LEAD_SECONDS = 0.08;
/* Low bass pushes the silhouette in; detected beats add a strong, short kick. */
const BASS_ZOOM = 0.06;
const BEAT_ZOOM = 0.18;
/* Clip changes use alternating zoom jump cuts: a fast push into the cut, then a fast settle. */
const CUT_ZOOM_IN = 0.3;
const CUT_ZOOM_OUT = 0.34;
const CUT_PUSH_SECONDS = 0.2;
const CUT_ZOOM_SECONDS = 0.26;
/* While the outgoing clip waits for a late beat, the zoom keeps drifting into the cut. */
const CUT_HOLD_DRIFT = 0.06;
const CUT_HOLD_DRIFT_SECONDS = 0.55;
/* The backdrop follows the dancer zoom at lower strength so the layers shift with parallax. */
const BACKDROP_PARALLAX = 0.45;
/* Lowest background zoom: an outgoing cut with full hold drift (music zoom is off during a cut). */
const BACKDROP_MIN_ZOOM = 1 - (CUT_ZOOM_OUT + CUT_HOLD_DRIFT) * BACKDROP_PARALLAX;
/* Extra backdrop area on each side, at least enough to fill the canvas at the lowest zoom. */
const BACKDROP_BLEED = Math.max(0.2, (1 / BACKDROP_MIN_ZOOM - 1) / 2);
type CutZoomDirection = 'in' | 'out';

type Rgb = readonly [number, number, number];

/* Neon colors work with the dark CRT base and the multi-color WebGL modes. */
const TRAIL_COLORS: readonly Rgb[] = [
  [255, 62, 165], // #ff3ea5
  [255, 136, 61], // #ff883d
  [255, 227, 74], // #ffe34a
  [93, 255, 114], // #5dff72
  [51, 232, 255], // #33e8ff
  [108, 125, 255], // #6c7dff
  [189, 111, 255], // #bd6fff
  [255, 79, 216], // #ff4fd8
];

const ACCENT_COOL: Rgb = [51, 232, 255];
const ACCENT_WARM: Rgb = [255, 62, 165];
const SILHOUETTE_COLOR = '#f6f2d7';

interface StageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface BackdropBleed {
  x: number;
  y: number;
}

function getBackdropBleed(width: number, height: number): BackdropBleed {
  return { x: width * BACKDROP_BLEED, y: height * BACKDROP_BLEED };
}

type GradientStop = readonly [offset: number, color: string];

function addStops(gradient: CanvasGradient, stops: readonly GradientStop[]): CanvasGradient {
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function mixRgb(a: Rgb, b: Rgb, amount: number): Rgb {
  const t = clamp(amount, 0, 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgba([r, g, b]: Rgb, alpha: number): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

/* Extend a horizontal gradient into the backdrop bleed with transparent edges. */
function spanGradient(
  ctx: CanvasRenderingContext2D,
  width: number,
  bleedX: number,
  stops: readonly GradientStop[],
): CanvasGradient {
  const left = -bleedX;
  const span = width + bleedX * 2;
  const gradient = ctx.createLinearGradient(left, 0, left + span, 0);
  if (bleedX > 0) gradient.addColorStop(0, stops[0][1]);
  for (const [offset, color] of stops) {
    gradient.addColorStop(clamp((offset * width + bleedX) / span, 0, 1), color);
  }
  if (bleedX > 0) gradient.addColorStop(1, stops[stops.length - 1][1]);
  return gradient;
}

function getStageRect(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
): StageRect {
  const plot = plotMargins(width, height);
  const scale = Math.max(0.01, Math.min(plot.plotW / viewWidth, plot.plotH / viewHeight));
  const stageWidth = viewWidth * scale;
  const stageHeight = viewHeight * scale;
  return {
    x: plot.side + (plot.plotW - stageWidth) / 2,
    y: plot.top + (plot.plotH - stageHeight) / 2,
    width: stageWidth,
    height: stageHeight,
  };
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stage: StageRect,
  bleedX: number,
  bleedY: number,
) {
  const left = -bleedX;
  const top = -bleedY;
  const fullWidth = width + bleedX * 2;
  const fullHeight = height + bleedY * 2;
  ctx.fillStyle = '#020406';
  ctx.fillRect(left, top, fullWidth, fullHeight);

  const centerX = width / 2;
  const glowY = stage.y + stage.height * 0.42;
  ctx.fillStyle = addStops(
    ctx.createRadialGradient(centerX, glowY, 0, centerX, glowY, Math.max(width, height) * 0.66),
    [
      [0, 'rgba(24, 94, 112, 0.5)'],
      [0.35, 'rgba(42, 37, 122, 0.34)'],
      [0.68, 'rgba(23, 14, 54, 0.24)'],
      [1, 'rgba(0, 0, 0, 0)'],
    ],
  );
  ctx.fillRect(left, top, fullWidth, fullHeight);

  ctx.fillStyle = addStops(ctx.createLinearGradient(0, 0, width * 0.28, 0), [
    [0, 'rgba(255, 62, 165, 0.13)'],
    [1, 'rgba(255, 62, 165, 0)'],
  ]);
  ctx.fillRect(left, top, width * 0.28 - left, fullHeight);

  ctx.fillStyle = addStops(ctx.createLinearGradient(width, 0, width * 0.72, 0), [
    [0, 'rgba(51, 232, 255, 0.12)'],
    [1, 'rgba(51, 232, 255, 0)'],
  ]);
  ctx.fillRect(width * 0.72, top, width + bleedX - width * 0.72, fullHeight);

  const floorTop = stage.y + stage.height * 0.73;
  const floorBottom = Math.min(height, stage.y + stage.height * 1.04);

  /* A soft pool of light under the dancer's feet. */
  ctx.save();
  ctx.translate(centerX, floorTop + (floorBottom - floorTop) * 0.62);
  ctx.scale(1, 0.2);
  ctx.fillStyle = addStops(ctx.createRadialGradient(0, 0, 0, 0, 0, stage.width * 0.5), [
    [0, 'rgba(57, 255, 150, 0.22)'],
    [0.55, 'rgba(51, 232, 255, 0.08)'],
    [1, 'rgba(0, 0, 0, 0)'],
  ]);
  ctx.beginPath();
  ctx.arc(0, 0, stage.width * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* Perspective floor grid, kept low-contrast so the trails stay in front. */
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, floorTop, fullWidth, Math.max(0, floorBottom - floorTop));
  ctx.clip();
  ctx.lineWidth = 1;
  const spacing = width / 12;
  for (let line = -12; line <= 12; line += 1) {
    ctx.strokeStyle =
      line % 2 === 0 ? 'rgba(57, 255, 150, 0.08)' : 'rgba(51, 232, 255, 0.055)';
    ctx.beginPath();
    ctx.moveTo(centerX, floorTop);
    ctx.lineTo(centerX + line * spacing, floorBottom);
    ctx.stroke();
  }
  for (let row = 1; row <= 7; row += 1) {
    const progress = Math.pow(row / 7, 1.7);
    const y = floorTop + (floorBottom - floorTop) * progress + 0.5;
    ctx.strokeStyle = `rgba(80, 220, 255, ${0.04 + progress * 0.08})`;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(width + bleedX, y);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = spanGradient(ctx, width, bleedX, [
    [0, 'rgba(57, 255, 150, 0)'],
    [0.2, 'rgba(51, 232, 255, 0.24)'],
    [0.5, 'rgba(255, 227, 74, 0.34)'],
    [0.8, 'rgba(255, 62, 165, 0.24)'],
    [1, 'rgba(255, 62, 165, 0)'],
  ]);
  ctx.lineWidth = Math.max(1, width * 0.0018);
  ctx.beginPath();
  ctx.moveTo(left, floorTop + 0.5);
  ctx.lineTo(width + bleedX, floorTop + 0.5);
  ctx.stroke();
  ctx.restore();

  /* Subtle CRT glass vignette on top of the wash. */
  ctx.fillStyle = addStops(
    ctx.createRadialGradient(
      centerX,
      height * 0.48,
      Math.min(width, height) * 0.25,
      centerX,
      height * 0.48,
      Math.max(width, height) * 0.72,
    ),
    [
      [0, 'rgba(0, 0, 0, 0)'],
      [1, 'rgba(0, 0, 0, 0.42)'],
    ],
  );
  ctx.fillRect(left, top, fullWidth, fullHeight);
}

/* Music-driven glow and horizon flash. Silence leaves the backdrop unchanged. */
function drawMusicAccent(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stage: StageRect,
  color: Rgb,
  strength: number,
  beat: number,
  bleedX: number,
  bleedY: number,
) {
  const pulse = strength * (0.6 + 0.4 * beat);
  if (pulse <= 0.01) return;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const left = -bleedX;
  const top = -bleedY;
  const centerX = width / 2;
  const centerY = stage.y + stage.height * 0.46;
  const radius = Math.max(width, height) * 0.64;
  ctx.fillStyle = addStops(
    ctx.createRadialGradient(centerX, centerY, stage.height * 0.06, centerX, centerY, radius),
    [
      [0, rgba(color, 0.16 * pulse + 0.05 * beat)],
      [0.5, rgba(color, 0.07 * pulse)],
      [1, rgba(color, 0)],
    ],
  );
  ctx.fillRect(left, top, width + bleedX * 2, height + bleedY * 2);

  const floorTop = stage.y + stage.height * 0.73 + 0.5;
  ctx.strokeStyle = spanGradient(ctx, width, bleedX, [
    [0, rgba(color, 0)],
    [0.25, rgba(color, 0.3 * pulse)],
    [0.5, rgba(color, 0.55 * pulse)],
    [0.75, rgba(color, 0.3 * pulse)],
    [1, rgba(color, 0)],
  ]);
  ctx.lineWidth = 1 + 1.3 * beat;
  ctx.beginPath();
  ctx.moveTo(left, floorTop);
  ctx.lineTo(width + bleedX, floorTop);
  ctx.stroke();
  ctx.restore();
}

function cutZoomAmount(direction: CutZoomDirection): number {
  return direction === 'in' ? CUT_ZOOM_IN : -CUT_ZOOM_OUT;
}

/* The outgoing clip accelerates into the cut. A late beat lets the zoom drift further into the cut. */
function outgoingCutStrength(clip: DancerClip, clipTime: number): number {
  const progress = clamp(1 - (clip.cycleSeconds - clipTime) / CUT_PUSH_SECONDS, 0, 1);
  return progress * progress;
}

function cutHoldDrift(holdSeconds: number, direction: CutZoomDirection): number {
  const hold = clamp(holdSeconds / CUT_HOLD_DRIFT_SECONDS, 0, 1);
  const eased = hold * hold * (3 - 2 * hold);
  return (direction === 'in' ? CUT_HOLD_DRIFT : -CUT_HOLD_DRIFT) * eased;
}

/* The new clip starts at the matching zoom and settles quickly back to the music zoom. */
function incomingCutStrength(clipTime: number): number {
  const progress = clamp(clipTime / CUT_ZOOM_SECONDS, 0, 1);
  const remaining = 1 - progress;
  return remaining * remaining * remaining;
}

function applyClipTransform(
  ctx: CanvasRenderingContext2D,
  clip: DancerClip,
  stage: StageRect,
  zoom: number,
) {
  const [viewX, viewY, viewWidth, viewHeight] = clip.viewBox;
  const [a, b, c, d, e, f] = clip.pathTransform;
  const pivotX = stage.x + stage.width / 2;
  const pivotY = stage.y + stage.height / 2;
  ctx.translate(pivotX, pivotY);
  ctx.scale(zoom, zoom);
  ctx.translate(-pivotX, -pivotY);
  ctx.translate(stage.x, stage.y);
  ctx.scale(stage.width / viewWidth, stage.height / viewHeight);
  ctx.translate(-viewX, -viewY);
  /* potrace paths are y-up; pathTransform flips them into the view box. */
  ctx.transform(a, b, c, d, e, f);
}

export function createDancerRenderer(
  canvas: HTMLCanvasElement,
  clips: readonly DancerClip[],
): VisualizerRenderer | null {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || clips.length === 0) return null;

  /* The backdrop and all clip paths share the first clip's source frame. */
  const stageViewWidth = clips[0].viewBox[2];
  const stageViewHeight = clips[0].viewBox[3];
  const pathCache = new Map<DancerClip, Array<Path2D | null>>();
  const playback = createDancerPlaybackState();
  let backdrop: HTMLCanvasElement | null = null;
  let backdropKey = '';
  let cutCount = 0;
  let cutDirection: CutZoomDirection = 'in';
  let cutActive = false;
  let activeCutAmount = 0;
  let lastOutgoingCut: { direction: CutZoomDirection; amount: number; atHold: boolean } | null = null;

  const pathsFor = (clip: DancerClip): Array<Path2D | null> => {
    let cached = pathCache.get(clip);
    if (!cached) {
      cached = clip.frames.map((pathText) => {
        try {
          return new Path2D(pathText);
        } catch {
          return null;
        }
      });
      pathCache.set(clip, cached);
    }
    return cached;
  };

  const rebuildBackdrop = (width: number, height: number, dpr: number, stage: StageRect) => {
    const bleed = getBackdropBleed(width, height);
    const bleedX = bleed.x;
    const bleedY = bleed.y;
    const layerWidth = width + bleedX * 2;
    const layerHeight = height + bleedY * 2;
    const layer = document.createElement('canvas');
    layer.width = Math.max(1, Math.round(layerWidth * dpr));
    layer.height = Math.max(1, Math.round(layerHeight * dpr));
    const layerCtx = layer.getContext('2d');
    if (!layerCtx) {
      backdrop = null;
      return;
    }
    const scaleX = layer.width / layerWidth;
    const scaleY = layer.height / layerHeight;
    layerCtx.setTransform(scaleX, 0, 0, scaleY, bleedX * scaleX, bleedY * scaleY);
    drawBackdrop(layerCtx, width, height, stage, bleedX, bleedY);
    backdrop = layer;
    backdropKey = `${width}x${height}@${dpr}`;
  };

  const drawPath = (
    ctxToUse: CanvasRenderingContext2D,
    clip: DancerClip,
    frameIndex: number,
    stage: StageRect,
    zoom: number,
    color: string,
    alpha: number,
  ) => {
    const path = pathsFor(clip)[frameIndex];
    if (!path) return;
    ctxToUse.save();
    applyClipTransform(ctxToUse, clip, stage, zoom);
    ctxToUse.globalAlpha = alpha;
    ctxToUse.fillStyle = color;
    ctxToUse.fill(path, 'nonzero');
    ctxToUse.restore();
  };

  const draw = (frame: VisualizerFrame, dynamics: VisualizerDynamics, time: number) => {
    const { width, height, dpr } = syncCanvas(canvas, ctx);
    const stage = getStageRect(width, height, stageViewWidth, stageViewHeight);
    if (!backdrop || backdropKey !== `${width}x${height}@${dpr}`) {
      rebuildBackdrop(width, height, dpr, stage);
    }

    const bass = clamp(dynamics.bass, 0, 1);
    const mid = clamp(dynamics.mid, 0, 1);
    const treble = clamp(dynamics.treble, 0, 1);
    const energy = clamp(dynamics.energy, 0, 1);
    const beat = clamp(dynamics.beat, 0, 1);
    const coolWeight = treble + mid * 0.35;
    const totalWeight = bass + coolWeight;
    const warmAmount = totalWeight > 1e-4 ? bass / totalWeight : 0.5;
    const accentColor = mixRgb(ACCENT_COOL, ACCENT_WARM, warmAmount);
    const accentStrength = clamp(energy * 1.15 + beat * 0.35, 0, 1);

    const current = advanceDancerPlayback(
      playback,
      clips,
      time,
      frame.active,
      dynamics.beatCount,
    );
    if (!current) return;
    if (!frame.active) {
      cutActive = false;
      lastOutgoingCut = null;
    } else if (current.musicSwitch) {
      cutDirection = cutCount % 2 === 0 ? 'in' : 'out';
      cutCount += 1;
      cutActive = true;
      if (
        lastOutgoingCut &&
        lastOutgoingCut.direction === cutDirection &&
        lastOutgoingCut.atHold
      ) {
        activeCutAmount = lastOutgoingCut.amount;
      } else {
        activeCutAmount = cutZoomAmount(cutDirection);
      }
      lastOutgoingCut = null;
    }
    if (cutActive && current.clipTime >= CUT_ZOOM_SECONDS) {
      cutActive = false;
    }
    let cutStrength = 0;
    let cutAmount = 0;
    if (cutActive) {
      cutStrength = incomingCutStrength(current.clipTime);
      cutAmount = activeCutAmount;
    } else {
      lastOutgoingCut = null;
      if (frame.active && clips.length > 1) {
        cutStrength = outgoingCutStrength(current.clip, current.clipTime);
        if (cutStrength > 0) {
          const nextDirection: CutZoomDirection = cutCount % 2 === 0 ? 'in' : 'out';
          cutAmount = cutZoomAmount(nextDirection) + cutHoldDrift(current.holdSeconds, nextDirection);
          lastOutgoingCut = {
            direction: nextDirection,
            amount: cutAmount,
            atHold: current.holdSeconds > 0,
          };
        }
      }
    }
    const fade = clamp(
      (current.clipTime + CLIP_SWITCH_FADE_LEAD_SECONDS) / CLIP_SWITCH_FADE_SECONDS,
      0,
      1,
    );
    const musicZoom = bass * BASS_ZOOM + beat * BEAT_ZOOM;
    const zoom = 1 + cutAmount * cutStrength + musicZoom * (1 - cutStrength);
    const backgroundZoom = 1 + (zoom - 1) * BACKDROP_PARALLAX;
    const trailAccentMix = clamp(accentStrength * 0.2 + beat * 0.14, 0, 0.3);
    const trailAlphaBoost = 1 + 0.22 * beat;

    const pivotX = stage.x + stage.width / 2;
    const pivotY = stage.y + stage.height / 2;
    const bleed = getBackdropBleed(width, height);
    const bleedX = bleed.x;
    const bleedY = bleed.y;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#020406';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.translate(pivotX, pivotY);
    ctx.scale(backgroundZoom, backgroundZoom);
    ctx.translate(-pivotX, -pivotY);
    if (backdrop) {
      ctx.drawImage(backdrop, -bleedX, -bleedY, width + bleedX * 2, height + bleedY * 2);
    } else {
      ctx.fillStyle = '#020406';
      ctx.fillRect(-bleedX, -bleedY, width + bleedX * 2, height + bleedY * 2);
    }
    drawMusicAccent(ctx, width, height, stage, accentColor, accentStrength, beat, bleedX, bleedY);
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    /* Oldest to newest, additive so overlapping trails glow like a light pen.
     * Trails stay inside the current clip so a clip change starts clean. */
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let step = TRAIL_COUNT; step >= 1; step -= 1) {
      const trailTime = current.clipTime - step * TRAIL_STEP_SECONDS;
      if (trailTime < 0) continue;
      const recency = 1 - (step - 1) / TRAIL_COUNT;
      const alpha = (0.05 + 0.46 * Math.pow(recency, 1.65)) * fade * trailAlphaBoost;
      const base = TRAIL_COLORS[(step - 1) % TRAIL_COLORS.length];
      const color = rgba(mixRgb(base, accentColor, trailAccentMix), 1);
      const frameIndex = dancerFrameIndexAt(current.clip, trailTime);
      drawPath(ctx, current.clip, frameIndex, stage, zoom, color, alpha);
    }
    ctx.restore();

    drawPath(ctx, current.clip, current.frameIndex, stage, zoom, SILHOUETTE_COLOR, fade);
  };

  return {
    draw,
    dispose: () => {
      pathCache.clear();
      backdrop = null;
      backdropKey = '';
    },
  };
}
