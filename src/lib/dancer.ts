/*
 * Bundled Dancer clips and the playback that sequences them.
 * Vite imports every processed clip JSON file at build time, so the packaged
 * app does not fetch clip data from disk at runtime. This module is loaded
 * only when Trancer mode is selected.
 */

interface RawDancerClip {
  fps?: number;
  frameCount?: number;
  viewBox?: number[];
  pathTransform?: number[];
  pingPong?: boolean;
  frames?: string[];
}

export interface DancerClip {
  id: string;
  fps: number;
  frameCount: number;
  /** Length of one full play (ping-pong clips include the return trip). */
  cycleSeconds: number;
  viewBox: readonly [number, number, number, number];
  /** Potrace path coordinates are y-up; this maps them into the view box. */
  pathTransform: readonly [number, number, number, number, number, number];
  pingPong: boolean;
  frames: readonly string[];
}

export interface DancerFrameSample {
  clipIndex: number;
  clip: DancerClip;
  frameIndex: number;
  /** Time into the current clip. Idle playback lets this run on so the clip loops. */
  clipTime: number;
  /** True when this sample starts a different clip than the previous sample. */
  switched: boolean;
  /** True when the clip changed during active music playback. */
  musicSwitch: boolean;
  /** Time the active clip has waited at its loop end for the next beat. */
  holdSeconds: number;
}

/* With no music, Trancer shows only this clip and loops it forward and back. */
export const DANCER_IDLE_CLIP_ID = 'Silhouette_woman_dancing_205d6b8e';

const clipModules = import.meta.glob('../generated/dancer/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, RawDancerClip>;

/* Start with the clip that has the cleanest loop. Other clips follow by name. */
const PREFERRED_ORDER = ['Woman_dancing_silhouette_05f5a12b'];

function numberTuple(value: unknown, length: number): number[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  const numbers = value.map((entry) => Number(entry));
  return numbers.every((entry) => Number.isFinite(entry)) ? numbers : null;
}

function skipClip(id: string, reason: string): null {
  console.warn(`Dancer clip "${id}" skipped: ${reason}`);
  return null;
}

function makeClip(id: string, raw: RawDancerClip | null | undefined): DancerClip | null {
  if (!raw || !Array.isArray(raw.frames) || raw.frames.length === 0) {
    return skipClip(id, 'missing frames');
  }
  if (!raw.frames.every((frame): frame is string => typeof frame === 'string' && frame.length > 0)) {
    return skipClip(id, 'every frame must be a non-empty path string');
  }
  if (typeof raw.frameCount === 'number' && raw.frameCount !== raw.frames.length) {
    return skipClip(id, `frameCount ${raw.frameCount} does not match ${raw.frames.length} paths`);
  }

  const fps = Number(raw.fps);
  const viewBox = numberTuple(raw.viewBox, 4);
  const pathTransform = numberTuple(raw.pathTransform, 6);
  if (!Number.isFinite(fps) || fps <= 0) return skipClip(id, 'invalid fps');
  if (!viewBox || !pathTransform) return skipClip(id, 'invalid viewBox or pathTransform');
  if (viewBox[2] <= 0 || viewBox[3] <= 0) return skipClip(id, 'invalid view box size');

  const frames = raw.frames;
  const pingPong = Boolean(raw.pingPong) && frames.length > 1;
  const cycleSeconds = pingPong
    ? ((frames.length - 1) * 2) / fps
    : frames.length / fps;
  if (!(cycleSeconds > 0)) return skipClip(id, 'invalid cycle length');

  return {
    id,
    fps,
    frameCount: frames.length,
    cycleSeconds,
    viewBox: viewBox as [number, number, number, number],
    pathTransform: pathTransform as [number, number, number, number, number, number],
    pingPong,
    frames,
  };
}

function priority(id: string): number {
  const index = PREFERRED_ORDER.indexOf(id);
  return index === -1 ? PREFERRED_ORDER.length : index;
}

export const DANCER_CLIPS: readonly DancerClip[] = Object.entries(clipModules)
  .map(([modulePath, raw]) => {
    const file = modulePath.split('/').pop() ?? modulePath;
    const id = file.replace(/\.json$/i, '');
    return makeClip(id, raw);
  })
  .filter((clip): clip is DancerClip => clip !== null)
  .sort((a, b) => {
    const difference = priority(a.id) - priority(b.id);
    return difference !== 0 ? difference : a.id.localeCompare(b.id);
  });

/* A clip can change a little early if a beat lands just before its loop end. */
const BEAT_LEAD_SECONDS = 0.15;
/* After a recent beat, wait at the loop end for the next beat, but not longer than this. */
const BEAT_HOLD_SECONDS = 0.9;
/* With no beat for this long, active audio switches at the loop end without a pause. */
const RECENT_BEAT_SECONDS = 1.2;

/*
 * Quantize to the clip's own frame step first, then fold for ping-pong. This
 * keeps frame 99 visible for a full frame interval even when drawing at 60 fps.
 */
export function dancerFrameIndexAt(clip: DancerClip, clipTime: number): number {
  const last = clip.frameCount - 1;
  if (last <= 0) return 0;
  const step = Math.floor(Math.max(0, clipTime) * clip.fps + 1e-6);
  if (clip.pingPong) {
    const span = last * 2;
    const phase = step % span;
    return phase <= last ? phase : span - phase;
  }
  return step % clip.frameCount;
}

export interface DancerPlaybackState {
  clipIndex: number;
  clipStart: number | null;
  /** Shared beat counter value at the last draw. */
  lastBeatCount: number | null;
  /** Render time of the most recent detected beat, or null if none was seen. */
  lastBeatAt: number | null;
  /** Last playback mode: music loop, idle loop, or none yet. */
  mode: 'active' | 'idle' | null;
}

export function createDancerPlaybackState(): DancerPlaybackState {
  return { clipIndex: 0, clipStart: null, lastBeatCount: null, lastBeatAt: null, mode: null };
}

/*
 * With no music, loop the idle clip forward and back. With music, play each
 * clip for one full loop. When a beat lands near the loop end, change clips on
 * that beat. Active audio with no recent beat changes at the loop end without a
 * pause. When music starts after an idle loop, start again from the first clip.
 */
export function advanceDancerPlayback(
  state: DancerPlaybackState,
  clips: readonly DancerClip[],
  time: number,
  audioActive: boolean,
  beatCount: number,
): DancerFrameSample | null {
  if (clips.length === 0) return null;
  if (state.clipStart === null || state.clipIndex < 0 || state.clipIndex >= clips.length) {
    state.clipIndex = 0;
    state.clipStart = time;
  }
  let switched = false;
  let musicSwitch = false;

  const count = Number.isFinite(beatCount) ? Math.max(0, Math.floor(beatCount)) : 0;
  if (state.lastBeatCount === null) state.lastBeatCount = count;
  const beatOnset = count > state.lastBeatCount;
  state.lastBeatCount = count;
  if (beatOnset) state.lastBeatAt = time;

  if (!audioActive) {
    const idleIndex = Math.max(
      0,
      clips.findIndex((clip) => clip.id === DANCER_IDLE_CLIP_ID),
    );
    if (state.mode !== 'idle' || state.clipIndex !== idleIndex) {
      switched = state.clipIndex !== idleIndex;
      state.clipIndex = idleIndex;
      state.clipStart = time;
    }
    state.mode = 'idle';
    const idleClip = clips[state.clipIndex];
    const idleTime = Math.max(0, time - (state.clipStart ?? time));
    return {
      clipIndex: state.clipIndex,
      clip: idleClip,
      frameIndex: dancerFrameIndexAt(idleClip, idleTime),
      clipTime: idleTime,
      switched,
      musicSwitch: false,
      holdSeconds: 0,
    };
  }

  if (state.mode === 'idle') {
    switched = state.clipIndex !== 0;
    state.clipIndex = 0;
    state.clipStart = time;
  }
  state.mode = 'active';

  let clip = clips[state.clipIndex];
  let clipTime = Math.max(0, time - (state.clipStart ?? time));
  let holdSeconds = 0;
  const atEnd = clipTime >= clip.cycleSeconds;
  const hasRecentBeat =
    state.lastBeatAt !== null && time - state.lastBeatAt <= RECENT_BEAT_SECONDS;
  const beatSwitch =
    beatOnset && clipTime >= clip.cycleSeconds - BEAT_LEAD_SECONDS;
  const beatlessEnd = atEnd && !hasRecentBeat;
  const holdExpired =
    atEnd && hasRecentBeat && clipTime - clip.cycleSeconds >= BEAT_HOLD_SECONDS;

  if (beatSwitch || beatlessEnd || holdExpired) {
    const nextIndex = (state.clipIndex + 1) % clips.length;
    switched = nextIndex !== state.clipIndex;
    musicSwitch = switched;
    state.clipIndex = nextIndex;
    state.clipStart = time;
    clip = clips[state.clipIndex];
    clipTime = 0;
  } else if (atEnd) {
    /* Hold the standing frame until the next beat arrives. */
    holdSeconds = Math.max(0, clipTime - clip.cycleSeconds);
    clipTime = clip.cycleSeconds;
  }

  return {
    clipIndex: state.clipIndex,
    clip,
    frameIndex: dancerFrameIndexAt(clip, clipTime),
    clipTime,
    switched,
    musicSwitch,
    holdSeconds,
  };
}
