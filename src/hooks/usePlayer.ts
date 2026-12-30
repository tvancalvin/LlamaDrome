import { useCallback, useEffect, useRef, useState } from 'react';
import type { EqPresetName, MusicSource, ReplayGainMode, RepeatMode, Song } from '../types';
import { clamp, shuffleCopy } from '../lib/format';
import { SPECTRUM_FFT_SIZE } from '../lib/spectrum';
import {
  AUTODJ_COUNT,
  buildAutoDjSeeds,
  loadRecentSongs,
  pickAutoDjSongs,
  rememberPlayedSong,
  seedWeight,
} from '../lib/autoDj';

export type { EqPresetName, ReplayGainMode, RepeatMode } from '../types';

export const EQ_FREQUENCIES = [70, 180, 320, 600, 1000, 3000, 6000, 12000, 14000, 16000] as const;
export const EQ_LABELS = ['70', '180', '320', '600', '1K', '3K', '6K', '12K', '14K', '16K'] as const;
export const EQ_GAIN_LIMIT = 12;

export const EQ_PRESETS: Record<EqPresetName, { preamp: number; gains: number[] }> = {
  Flat: { preamp: 0, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  Acoustic: { preamp: -2.5, gains: [3, 3, 2, 1, 0, 1, 2, 3, 2, 1] },
  'Bass Boost': { preamp: -4, gains: [6, 6, 5, 3, 1, 0, 0, 0, 0, 0] },
  Classical: { preamp: -1, gains: [1, 1, 0, 0, 0, 0, -1, -2, -2, -3] },
  Club: { preamp: -3.5, gains: [5, 4, 3, 1, 0, 0, 2, 3, 4, 4] },
  Dance: { preamp: -4, gains: [7, 6, 4, 1, -1, -1, 1, 4, 5, 6] },
  Electronic: { preamp: -2.5, gains: [4, 3, 1, 0, -2, 1, 2, 4, 5, 5] },
  'Hip-Hop': { preamp: -4, gains: [7, 6, 4, 1, 0, 1, 2, 3, 3, 2] },
  Jazz: { preamp: -2, gains: [3, 2, 1, 0, 1, 2, 3, 3, 2, 1] },
  Metal: { preamp: -3.5, gains: [5, 4, 2, 0, -2, 1, 3, 5, 5, 4] },
  Podcast: { preamp: -2, gains: [-4, -4, -2, 1, 4, 5, 4, 2, 0, -1] },
  Pop: { preamp: -1.5, gains: [-1, 1, 3, 4, 2, 0, -1, -1, 0, 1] },
  Reggae: { preamp: -2.5, gains: [2, 2, 1, -1, 0, 3, 4, 3, 2, 1] },
  Rock: { preamp: -2.5, gains: [4, 3, 2, 0, -1, 1, 3, 4, 5, 5] },
  Treble: { preamp: -2, gains: [-1, -1, 0, 0, 0, 1, 3, 4, 5, 5] },
  Vocal: { preamp: -3, gains: [-2, -2, -1, 1, 4, 4, 3, 1, 0, -1] },
};

export const EQ_PRESET_NAMES = Object.keys(EQ_PRESETS) as EqPresetName[];
export const CROSSFADE_OPTIONS = [0, 2, 4, 6, 8] as const;

interface PlayerSettings {
  volume: number;
  muted: boolean;
  balance: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoDj: boolean;
  crossfadeSeconds: number;
  eqEnabled: boolean;
  eqOpen: boolean;
  eqGains: number[];
  preamp: number;
  preset: EqPresetName | 'Custom';
  replayGainMode: ReplayGainMode;
  playlistOpen: boolean;
  libraryOpen: boolean;
  visualizerOpen: boolean;
}

const SETTINGS_KEY = 'winamp.player.settings.v1';
const QUEUE_KEY = 'winamp.player.queue.v1';
const QUEUE_SAVE_INTERVAL_MS = 2000;

interface SavedQueue {
  version: 1;
  sessionKey: string;
  queue: Song[];
  index: number;
  currentTime: number;
}

function storedString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function sanitizeStoredSong(value: unknown): Song | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const id = storedString(raw.id);
  if (!id) return null;
  const number = (key: string) => {
    const v = raw[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  };
  return {
    id,
    title: storedString(raw.title) ?? 'Untitled',
    artist: storedString(raw.artist) ?? 'Unknown Artist',
    album: storedString(raw.album) ?? 'Unknown Album',
    albumId: storedString(raw.albumId),
    artistId: storedString(raw.artistId),
    coverArt: storedString(raw.coverArt),
    duration: number('duration') ?? 0,
    track: number('track'),
    discNumber: number('discNumber'),
    year: number('year'),
    genre: storedString(raw.genre),
    starred: Boolean(raw.starred),
    bitRate: number('bitRate'),
    suffix: storedString(raw.suffix),
    playCount: number('playCount'),
    trackGain: number('trackGain'),
    albumGain: number('albumGain'),
    trackPeak: number('trackPeak'),
    albumPeak: number('albumPeak'),
    radioStationId: storedString(raw.radioStationId),
  };
}

function loadSavedQueue(sessionKey: string): SavedQueue | null {
  if (!sessionKey) return null;
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedQueue>;
    if (!parsed || parsed.version !== 1 || parsed.sessionKey !== sessionKey || !Array.isArray(parsed.queue)) {
      return null;
    }
    const queue = parsed.queue
      .map(sanitizeStoredSong)
      .filter((song): song is Song => song !== null);
    if (!queue.length) return null;
    const rawIndex = parsed.index;
    const index =
      typeof rawIndex === 'number' && Number.isInteger(rawIndex)
        ? rawIndex < 0
          ? -1
          : Math.min(rawIndex, queue.length - 1)
        : 0;
    const rawTime = parsed.currentTime;
    const currentTime =
      typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime > 0 ? rawTime : 0;
    return { version: 1, sessionKey, queue, index, currentTime };
  } catch {
    return null;
  }
}

function removeSavedQueue() {
  try {
    window.localStorage.removeItem(QUEUE_KEY);
  } catch {
    /* saved queue is optional */
  }
}

const DEFAULT_SETTINGS: PlayerSettings = {
  volume: 0.8,
  muted: false,
  balance: 0,
  shuffle: false,
  repeat: 'off',
  autoDj: false,
  crossfadeSeconds: 0,
  eqEnabled: true,
  eqOpen: true,
  eqGains: EQ_PRESETS.Flat.gains.slice(),
  preamp: 0,
  preset: 'Flat',
  replayGainMode: 'off',
  playlistOpen: true,
  libraryOpen: true,
  visualizerOpen: false,
};

function loadSettings(): PlayerSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, eqGains: DEFAULT_SETTINGS.eqGains.slice() };
    const stored = JSON.parse(raw) as Partial<PlayerSettings>;
    const gains = Array.isArray(stored.eqGains) && stored.eqGains.length === EQ_FREQUENCIES.length
      ? stored.eqGains.map((value) => clamp(Number(value) || 0, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT))
      : EQ_PRESETS.Flat.gains.slice();
    const repeat: RepeatMode = stored.repeat === 'all' || stored.repeat === 'one' ? stored.repeat : 'off';
    const preset: EqPresetName | 'Custom' =
      stored.preset === 'Custom' || (typeof stored.preset === 'string' && stored.preset in EQ_PRESETS)
        ? (stored.preset as EqPresetName | 'Custom')
        : 'Flat';
    const replayGainMode: ReplayGainMode =
      stored.replayGainMode === 'track' || stored.replayGainMode === 'album' ? stored.replayGainMode : 'off';
    const fade = typeof stored.crossfadeSeconds === 'number' && Number.isFinite(stored.crossfadeSeconds)
      ? stored.crossfadeSeconds
      : 0;
    const crossfadeSeconds = (CROSSFADE_OPTIONS as readonly number[]).includes(fade)
      ? fade
      : CROSSFADE_OPTIONS.reduce((best, option) => (Math.abs(option - fade) < Math.abs(best - fade) ? option : best), 0);
    return {
      volume: clamp(typeof stored.volume === 'number' && Number.isFinite(stored.volume) ? stored.volume : DEFAULT_SETTINGS.volume, 0, 1),
      muted: Boolean(stored.muted),
      balance: clamp(typeof stored.balance === 'number' && Number.isFinite(stored.balance) ? stored.balance : 0, -1, 1),
      shuffle: Boolean(stored.shuffle),
      repeat,
      autoDj: Boolean(stored.autoDj),
      crossfadeSeconds,
      eqEnabled: stored.eqEnabled !== false,
      eqOpen: stored.eqOpen !== false,
      eqGains: gains,
      preamp: clamp(typeof stored.preamp === 'number' && Number.isFinite(stored.preamp) ? stored.preamp : 0, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT),
      preset,
      replayGainMode,
      playlistOpen: stored.playlistOpen !== false,
      libraryOpen: stored.libraryOpen !== false,
      visualizerOpen: Boolean(stored.visualizerOpen),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, eqGains: DEFAULT_SETTINGS.eqGains.slice() };
  }
}

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/* Gain factor for ReplayGain. A boost is capped by the peak value so loud parts do not clip. */
export function replayGainLinear(song: Song | null | undefined, mode: ReplayGainMode): number {
  if (!song || mode === 'off' || song.radioStationId) return 1;
  const gainDb = mode === 'album' ? song.albumGain : song.trackGain;
  if (typeof gainDb !== 'number' || !Number.isFinite(gainDb)) return 1;
  const peak = mode === 'album' ? song.albumPeak : song.trackPeak;
  let linear = dbToGain(gainDb);
  if (linear > 1 && typeof peak === 'number' && Number.isFinite(peak) && peak > 0) {
    linear = Math.min(linear, 1 / peak);
  }
  return Math.max(linear, 0);
}

interface StereoAnalysers {
  left: AnalyserNode;
  right: AnalyserNode;
}

interface AudioGraph {
  ctx: AudioContext;
  sources: [MediaElementAudioSourceNode, MediaElementAudioSourceNode];
  deckGains: [GainNode, GainNode];
  replayGains: [GainNode, GainNode];
  preamp: GainNode;
  filters: BiquadFilterNode[];
  volume: GainNode;
  panner: StereoPannerNode;
  analyser: AnalyserNode;
  stereo: StereoAnalysers;
}

type DeckIndex = 0 | 1;

interface PendingPreload {
  forIndex: number;
  version: number;
  nextIndex: number;
  deck: DeckIndex;
}

interface ActiveTransition {
  from: DeckIndex;
  to: DeckIndex;
}

export function usePlayer(source: MusicSource, sessionKey: string) {
  const [settings, setSettings] = useState<PlayerSettings>(() => loadSettings());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const secondaryAudioRef = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const stereoRef = useRef<StereoAnalysers | null>(null);
  const graphRef = useRef<AudioGraph | null>(null);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const [queue, setQueueState] = useState<Song[]>([]);
  const queueRef = useRef<Song[]>([]);
  const [index, setIndexState] = useState(-1);
  const indexRef = useRef(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const scrobbledRef = useRef(false);
  const playedRef = useRef<Set<number>>(new Set());
  const historyRef = useRef<number[]>([]);
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;
  const activeSessionRef = useRef<string | null>(null);
  const persistenceReadyRef = useRef(false);
  const currentTimeRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null);
  const lastQueueSaveRef = useRef(0);

  const activeDeckRef = useRef<DeckIndex>(0);
  /* The song last loaded on each deck, so crossfades keep separate ReplayGain values. */
  const deckSongsRef = useRef<[Song | null, Song | null]>([null, null]);
  const fadeTimerRef = useRef<number | null>(null);
  const transitionRef = useRef<ActiveTransition | null>(null);
  const pendingPreloadRef = useRef<PendingPreload | null>(null);
  const queueVersionRef = useRef(0);
  const autoDjBusyRef = useRef(false);
  const autoDjAttemptRef = useRef('');
  const maybePrepareRef = useRef<() => void>(() => undefined);
  const playNextRef = useRef<(auto?: boolean) => void>(() => undefined);

  const currentSong = index >= 0 && index < queue.length ? queue[index] : null;

  const getDeck = useCallback((deck: DeckIndex): HTMLAudioElement | null => {
    return deck === 0 ? audioRef.current : secondaryAudioRef.current;
  }, []);

  const getActiveAudio = useCallback((): HTMLAudioElement | null => {
    const deck = activeDeckRef.current;
    return (deck === 0 ? audioRef.current : secondaryAudioRef.current) ?? audioRef.current;
  }, []);

  const setDeckGain = useCallback(
    (deck: DeckIndex, value: number, rampSeconds = 0, fromValue?: number) => {
      const graph = graphRef.current;
      const gain = graph?.deckGains[deck];
      if (graph && gain) {
        const now = graph.ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(typeof fromValue === 'number' ? fromValue : value, now);
        if (rampSeconds > 0) gain.gain.linearRampToValueAtTime(value, now + rampSeconds);
        else gain.gain.setValueAtTime(value, now);
        return;
      }
      const audio = getDeck(deck);
      if (!audio) return;
      const s = settingsRef.current;
      audio.muted = false;
      audio.volume = clamp((s.muted ? 0 : s.volume) * value, 0, 1);
    },
    [getDeck],
  );

  const applyGraph = useCallback(() => {
    const graph = graphRef.current;
    const s = settingsRef.current;
    if (graph) {
      const now = graph.ctx.currentTime;
      graph.preamp.gain.setTargetAtTime(s.eqEnabled ? dbToGain(s.preamp) : 1, now, 0.02);
      graph.filters.forEach((filter, i) => {
        filter.gain.setTargetAtTime(s.eqEnabled ? s.eqGains[i] ?? 0 : 0, now, 0.02);
      });
      graph.volume.gain.setTargetAtTime(s.muted ? 0 : s.volume, now, 0.02);
      graph.panner.pan.setTargetAtTime(s.balance, now, 0.02);
      for (const deck of [0, 1] as DeckIndex[]) {
        graph.replayGains[deck].gain.setTargetAtTime(
          replayGainLinear(deckSongsRef.current[deck], s.replayGainMode),
          now,
          0.02,
        );
        const audio = getDeck(deck);
        if (!audio) continue;
        audio.volume = 1;
        audio.muted = false;
      }
    } else {
      for (const deck of [0, 1] as DeckIndex[]) {
        const audio = getDeck(deck);
        if (!audio) continue;
        const active = deck === activeDeckRef.current;
        audio.muted = false;
        audio.volume = active ? clamp(s.muted ? 0 : s.volume, 0, 1) : 0;
      }
    }
  }, [getDeck]);

  const ensureGraph = useCallback((): AudioGraph | null => {
    const audio = audioRef.current;
    const second = secondaryAudioRef.current;
    if (!audio || !second) return null;
    if (graphRef.current) {
      const ctx = graphRef.current.ctx;
      stereoRef.current = graphRef.current.stereo;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      return graphRef.current;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const mediaSource = ctx.createMediaElementSource(audio);
      const mediaSourceB = ctx.createMediaElementSource(second);
      const replayGains = [ctx.createGain(), ctx.createGain()] as [GainNode, GainNode];
      const preamp = ctx.createGain();
      const filters = EQ_FREQUENCIES.map((frequency, i) => {
        const filter = ctx.createBiquadFilter();
        filter.type = i === 0 ? 'lowshelf' : i === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = frequency;
        filter.Q.value = 1.1;
        filter.gain.value = 0;
        return filter;
      });
      const volume = ctx.createGain();
      const panner = ctx.createStereoPanner();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = SPECTRUM_FFT_SIZE;
      analyser.smoothingTimeConstant = 0.55;

      /* Split the post-panner signal only to measure left and right levels. */
      const splitter = ctx.createChannelSplitter(2);
      const leftAnalyser = ctx.createAnalyser();
      const rightAnalyser = ctx.createAnalyser();
      leftAnalyser.fftSize = 1024;
      rightAnalyser.fftSize = 1024;
      const monitorSink = ctx.createGain();
      monitorSink.gain.value = 0;

      const deckGains = [ctx.createGain(), ctx.createGain()] as [GainNode, GainNode];
      deckGains[0].gain.value = activeDeckRef.current === 0 ? 1 : 0;
      deckGains[1].gain.value = activeDeckRef.current === 1 ? 1 : 0;
      mediaSource.connect(deckGains[0]);
      mediaSourceB.connect(deckGains[1]);
      deckGains[0].connect(replayGains[0]);
      deckGains[1].connect(replayGains[1]);
      replayGains[0].connect(preamp);
      replayGains[1].connect(preamp);

      let cursor: AudioNode = preamp;
      for (const filter of filters) {
        cursor.connect(filter);
        cursor = filter;
      }
      cursor.connect(volume);
      volume.connect(panner);
      panner.connect(analyser);
      analyser.connect(ctx.destination);
      panner.connect(splitter);
      splitter.connect(leftAnalyser, 0);
      splitter.connect(rightAnalyser, 1);
      leftAnalyser.connect(monitorSink);
      rightAnalyser.connect(monitorSink);
      monitorSink.connect(ctx.destination);

      const stereo: StereoAnalysers = { left: leftAnalyser, right: rightAnalyser };
      graphRef.current = {
        ctx,
        sources: [mediaSource, mediaSourceB],
        deckGains,
        replayGains,
        preamp,
        filters,
        volume,
        panner,
        analyser,
        stereo,
      };
      analyserRef.current = analyser;
      stereoRef.current = stereo;
      applyGraph();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      return graphRef.current;
    } catch (graphError) {
      console.warn('Audio effects are not available:', graphError);
      return null;
    }
  }, [applyGraph]);

  useEffect(() => {
    applyGraph();
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* saved settings are optional */
    }
  }, [settings, applyGraph]);

  const persistQueue = useCallback((timeOverride?: number) => {
    if (!persistenceReadyRef.current) return;
    const sessionKeyNow = sessionKeyRef.current;
    if (!sessionKeyNow) return;
    const q = queueRef.current;
    if (!q.length) {
      removeSavedQueue();
      return;
    }
    let time: number;
    if (typeof timeOverride === 'number') {
      time = timeOverride;
    } else if (pendingSeekRef.current !== null) {
      time = pendingSeekRef.current;
    } else {
      const song = q[indexRef.current];
      time = song?.radioStationId ? 0 : currentTimeRef.current;
      const audio = getActiveAudio();
      if (!song?.radioStationId && audio && audio.getAttribute('src') && audio.readyState >= 1 && Number.isFinite(audio.currentTime)) {
        time = audio.currentTime;
      }
    }
    const payload: SavedQueue = {
      version: 1,
      sessionKey: sessionKeyNow,
      queue: q,
      index: indexRef.current,
      currentTime: Math.max(0, time || 0),
    };
    try {
      window.localStorage.setItem(QUEUE_KEY, JSON.stringify(payload));
      lastQueueSaveRef.current = Date.now();
    } catch {
      /* saved queue is optional */
    }
  }, [getActiveAudio]);

  const clearFadeTimer = useCallback(() => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  const settleTransition = useCallback(() => {
    clearFadeTimer();
    const transition = transitionRef.current;
    if (!transition) return;
    transitionRef.current = null;
    const oldAudio = getDeck(transition.from);
    if (oldAudio) {
      oldAudio.pause();
      oldAudio.removeAttribute('src');
      oldAudio.load();
    }
    setDeckGain(transition.from, 0);
    setDeckGain(transition.to, 1);
  }, [clearFadeTimer, getDeck, setDeckGain]);

  const cancelPreload = useCallback(() => {
    const pending = pendingPreloadRef.current;
    if (!pending) return;
    pendingPreloadRef.current = null;
    const standby = getDeck(pending.deck);
    if (standby) {
      standby.pause();
      standby.removeAttribute('src');
      standby.load();
    }
    setDeckGain(pending.deck, 0);
  }, [getDeck, setDeckGain]);

  const resetQueueState = useCallback(() => {
    clearFadeTimer();
    transitionRef.current = null;
    pendingPreloadRef.current = null;
    autoDjBusyRef.current = false;
    autoDjAttemptRef.current = '';
    queueVersionRef.current += 1;
    for (const deck of [0, 1] as DeckIndex[]) {
      const audio = getDeck(deck);
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
    }
    activeDeckRef.current = 0;
    deckSongsRef.current = [null, null];
    setDeckGain(0, 1);
    setDeckGain(1, 0);
    queueRef.current = [];
    setQueueState([]);
    indexRef.current = -1;
    setIndexState(-1);
    currentTimeRef.current = 0;
    pendingSeekRef.current = null;
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setBuffering(false);
    setError(null);
    playedRef.current.clear();
    historyRef.current = [];
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = null;
      } catch {
        /* ignore */
      }
    }
  }, [clearFadeTimer, getDeck, setDeckGain]);

  const updateMediaSession = useCallback((song: Song) => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const artwork = sourceRef.current.getCoverUrl(song.coverArt ?? song.albumId, 512);
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album,
        artwork: artwork ? [{ src: artwork, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
    } catch {
      /* media session metadata is optional */
    }
  }, []);

  const restoreSavedQueue = useCallback((saved: SavedQueue) => {
    clearFadeTimer();
    transitionRef.current = null;
    cancelPreload();
    activeDeckRef.current = 0;
    setDeckGain(0, 1);
    setDeckGain(1, 0);
    queueRef.current = saved.queue;
    setQueueState(saved.queue);
    queueVersionRef.current += 1;
    indexRef.current = saved.index;
    setIndexState(saved.index);
    const savedSong =
      saved.index >= 0 && saved.index < saved.queue.length ? saved.queue[saved.index] : null;
    deckSongsRef.current = [savedSong, null];
    applyGraph();
    currentTimeRef.current = saved.currentTime;
    setCurrentTime(saved.currentTime);
    setIsPlaying(false);
    setBuffering(false);
    setError(null);
    scrobbledRef.current = false;
    /* Mark the restored track so shuffle does not pick it again and Previous keeps its place. */
    playedRef.current = new Set(savedSong ? [saved.index] : []);
    historyRef.current = [];
    pendingSeekRef.current = null;
    const song = savedSong;
    setDuration(song && song.duration > 0 ? song.duration : 0);
    if (!song) return;
    if (!song.radioStationId && saved.currentTime > 0) pendingSeekRef.current = saved.currentTime;
    const audio = audioRef.current;
    if (audio) {
      audio.src = sourceRef.current.getStreamUrl(song);
      audio.load();
    }
    updateMediaSession(song);
  }, [applyGraph, cancelPreload, clearFadeTimer, setDeckGain, updateMediaSession]);

  const chooseNextIndex = useCallback((): number | null => {
    const q = queueRef.current;
    const cur = indexRef.current;
    if (cur < 0 || cur >= q.length) return null;
    const { shuffle, repeat } = settingsRef.current;
    if (repeat === 'one') return null;
    if (shuffle) {
      const all = q.map((_, i) => i);
      let pool: number[];
      if (repeat === 'off') {
        pool = all.filter((i) => !playedRef.current.has(i) && i !== cur);
      } else {
        pool = all.filter((i) => i !== cur);
        if (!pool.length) pool = all;
      }
      if (!pool.length) return null;
      return pool[Math.floor(Math.random() * pool.length)];
    }
    let next = cur + 1;
    if (next >= q.length) {
      if (repeat === 'all') next = 0;
      else return null;
    }
    return next;
  }, []);

  /* Pick songs with the Auto DJ rules: similar seeds, recent filter, and artist spacing. */
  const fetchAutoDjMix = useCallback(async (song: Song, excludedIds: Set<string>, count: number): Promise<Song[]> => {
    const recent = loadRecentSongs();
    const recentIds = new Set(recent.map((item) => item.id));
    const seeds = buildAutoDjSeeds(song, recent);
    const pools = await Promise.all(
      seeds.map(async (seed, index) => {
        try {
          return { weight: seedWeight(index), songs: await sourceRef.current.getSimilarSongs(seed.id, 30) };
        } catch {
          return { weight: seedWeight(index), songs: [] as Song[] };
        }
      }),
    );
    const base = { current: song, recent, excludedIds, recentIds, pools };
    /* Prefer songs that pass the spacing rules before relaxing them. */
    let picked = pickAutoDjSongs({ ...base, count, allowRelax: false });
    let library: Song[] = [];
    if (picked.length < count) {
      try {
        library = await sourceRef.current
          .getRandomSongs(200)
          .catch(() => sourceRef.current.getSongs(0, 150));
        picked = pickAutoDjSongs({ ...base, library, count });
      } catch {
        /* library fallback is optional */
      }
    }
    /* If every song was played recently, relax the recent filter. */
    if (!picked.length && [...recentIds].some((id) => !excludedIds.has(id))) {
      picked = pickAutoDjSongs({
        ...base,
        library,
        count,
        recent: [],
        recentIds: new Set(),
        artistSpacing: 0,
      });
    }
    return picked.slice(0, count);
  }, []);

  const fetchAutoDjSongs = useCallback(
    (song: Song) =>
      fetchAutoDjMix(song, new Set(queueRef.current.map((item) => item.id)), AUTODJ_COUNT),
    [fetchAutoDjMix],
  );

  const prepareStandby = useCallback(
    (nextIndex: number, forIndex: number, version: number) => {
      const existing = pendingPreloadRef.current;
      if (
        existing &&
        existing.forIndex === forIndex &&
        existing.version === version &&
        existing.nextIndex === nextIndex
      ) {
        return;
      }
      if (existing) cancelPreload();
      const song = queueRef.current[nextIndex];
      if (!song) return;
      const standbyDeck: DeckIndex = activeDeckRef.current === 0 ? 1 : 0;
      const standby = getDeck(standbyDeck);
      if (!standby) return;
      standby.pause();
      setDeckGain(standbyDeck, 0);
      standby.src = sourceRef.current.getStreamUrl(song);
      standby.load();
      deckSongsRef.current[standbyDeck] = song;
      applyGraph();
      pendingPreloadRef.current = { forIndex, version, nextIndex, deck: standbyDeck };
    },
    [applyGraph, cancelPreload, getDeck, setDeckGain],
  );

  const playIndexRef = useRef<(nextIndex: number) => void>(() => undefined);

  const startPreparedTransition = useCallback(
    (useFade: boolean): boolean => {
      const pending = pendingPreloadRef.current;
      const q = queueRef.current;
      const cur = indexRef.current;
      if (!pending || pending.forIndex !== cur || pending.version !== queueVersionRef.current) return false;
      const nextIndex = pending.nextIndex;
      const nextSong = q[nextIndex];
      if (!nextSong) {
        cancelPreload();
        return false;
      }
      const fromDeck = activeDeckRef.current;
      const toDeck = pending.deck;
      if (toDeck === fromDeck) return false;
      const fromAudio = getDeck(fromDeck);
      const toAudio = getDeck(toDeck);
      if (!fromAudio || !toAudio || toAudio.readyState < 2) return false;

      pendingPreloadRef.current = null;
      if (cur >= 0) historyRef.current.push(cur);
      playedRef.current.add(nextIndex);
      activeDeckRef.current = toDeck;
      indexRef.current = nextIndex;
      setIndexState(nextIndex);
      setError(null);
      setBuffering(true);
      currentTimeRef.current = 0;
      pendingSeekRef.current = null;
      setCurrentTime(0);
      setDuration(nextSong.duration > 0 ? nextSong.duration : 0);
      scrobbledRef.current = false;
      persistQueue(0);
      if (!nextSong.radioStationId) {
        rememberPlayedSong(nextSong);
        sourceRef.current.scrobble(nextSong, false);
      }
      updateMediaSession(nextSong);

      const handlePlayError = (playError: unknown) => {
        const name =
          playError && typeof playError === 'object' && 'name' in playError
            ? String((playError as { name?: string }).name)
            : '';
        if (name === 'AbortError') return;
        clearFadeTimer();
        transitionRef.current = null;
        setDeckGain(fromDeck, 0);
        setDeckGain(toDeck, 1);
        setBuffering(false);
        setIsPlaying(false);
        if (name === 'NotAllowedError') setError('Playback was blocked. Press Play to start the music.');
      };

      const fadeSeconds = useFade ? clamp(settingsRef.current.crossfadeSeconds, 0, 30) : 0;
      if (fadeSeconds > 0 && graphRef.current && !nextSong.radioStationId) {
        setDeckGain(toDeck, 0);
        setDeckGain(fromDeck, 1);
        transitionRef.current = { from: fromDeck, to: toDeck };
        try {
          const playPromise = toAudio.play();
          if (playPromise) playPromise.catch(handlePlayError);
        } catch (playError) {
          handlePlayError(playError);
          return true;
        }
        setDeckGain(toDeck, 1, fadeSeconds, 0);
        setDeckGain(fromDeck, 0, fadeSeconds, 1);
        fadeTimerRef.current = window.setTimeout(() => {
          fadeTimerRef.current = null;
          settleTransition();
        }, fadeSeconds * 1000 + 30);
        return true;
      }

      fromAudio.pause();
      fromAudio.removeAttribute('src');
      fromAudio.load();
      setDeckGain(fromDeck, 0);
      setDeckGain(toDeck, 1);
      try {
        const playPromise = toAudio.play();
        if (playPromise) playPromise.catch(handlePlayError);
      } catch (playError) {
        handlePlayError(playError);
      }
      return true;
    },
    [cancelPreload, clearFadeTimer, getDeck, persistQueue, setDeckGain, settleTransition, updateMediaSession],
  );

  const finishAutoDjLookup = useCallback(
    (
      cur: number,
      version: number,
      sessionAtStart: string,
      active: HTMLAudioElement | null,
    ): 'current' | 'retry' | 'stale' => {
      const sameSession = sessionKeyRef.current === sessionAtStart;
      const stale = indexRef.current !== cur || queueVersionRef.current !== version;
      if (!stale && sameSession) return 'current';
      if (sameSession && stale && active && active.ended) {
        autoDjAttemptRef.current = '';
        playNextRef.current(true);
        return 'retry';
      }
      return 'stale';
    },
    [],
  );

  const maybePrepareTransition = useCallback(() => {
    const audio = getActiveAudio();
    if (!audio) return;
    const q = queueRef.current;
    const cur = indexRef.current;
    const song = q[cur];
    if (!song || transitionRef.current) return;
    if (audio.paused || audio.ended) return;
    const s = settingsRef.current;
    if (s.repeat === 'one' || song.radioStationId) return;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : song.duration;
    if (!(dur > 0) || !Number.isFinite(dur)) return;
    const remaining = dur - (audio.currentTime || 0);
    const fade = s.crossfadeSeconds > 0 ? s.crossfadeSeconds : 0;
    const version = queueVersionRef.current;
    const next = chooseNextIndex();
    const autoDjAtEnd = next === null && s.autoDj && s.repeat === 'off' && !song.radioStationId;
    /* Similar-song lookups can be slow, so ask well before the last track ends. */
    const lead = autoDjAtEnd ? 25 : Math.max(fade + 3, 6);
    if (remaining > lead) return;
    if (next === null) {
      if (!s.autoDj || s.repeat !== 'off' || autoDjBusyRef.current) return;
      const attemptKey = `${sessionKeyRef.current}|${cur}|${version}|${q.length}`;
      if (autoDjAttemptRef.current === attemptKey) return;
      autoDjAttemptRef.current = attemptKey;
      autoDjBusyRef.current = true;
      const sessionAtStart = sessionKeyRef.current;
      void fetchAutoDjSongs(song)
        .then((fresh) => {
          autoDjBusyRef.current = false;
          const active = getActiveAudio();
          if (finishAutoDjLookup(cur, version, sessionAtStart, active) !== 'current') return;
          if (!settingsRef.current.autoDj || settingsRef.current.repeat !== 'off') return;
          if (!active) return;
          if (!fresh.length) {
            if (active.ended) setBuffering(false);
            return;
          }
          if (active.ended) {
            const nextQueue = [...queueRef.current, ...fresh];
            queueRef.current = nextQueue;
            setQueueState(nextQueue);
            queueVersionRef.current += 1;
            historyRef.current.push(cur);
            playIndexRef.current(nextQueue.length - fresh.length);
            return;
          }
          if (active.paused) return;
          const startIndex = queueRef.current.length;
          const nextQueue = [...queueRef.current, ...fresh];
          queueRef.current = nextQueue;
          setQueueState(nextQueue);
          queueVersionRef.current += 1;
          persistQueue();
          prepareStandby(startIndex, cur, queueVersionRef.current);
        })
        .catch(() => {
          autoDjBusyRef.current = false;
          const active = getActiveAudio();
          if (active && active.ended) setBuffering(false);
        });
      return;
    }
    prepareStandby(next, cur, version);
    const pending = pendingPreloadRef.current;
    if (!pending || pending.forIndex !== cur || pending.nextIndex !== next || pending.version !== version) return;
    const standby = getDeck(pending.deck);
    if (!standby || standby.readyState < 2) return;
    if (fade > 0) {
      if (remaining <= fade + 0.15) startPreparedTransition(true);
    } else if (remaining <= 0.35) {
      startPreparedTransition(false);
    }
  }, [chooseNextIndex, fetchAutoDjSongs, finishAutoDjLookup, getActiveAudio, getDeck, persistQueue, prepareStandby, startPreparedTransition]);

  const playIndex = useCallback(
    (nextIndex: number, autoPlay = true) => {
      const q = queueRef.current;
      const song = q[nextIndex];
      const audio = audioRef.current;
      const second = secondaryAudioRef.current;
      if (!audio || !song) return;

      clearFadeTimer();
      transitionRef.current = null;
      pendingPreloadRef.current = null;
      autoDjAttemptRef.current = '';
      queueVersionRef.current += 1;
      activeDeckRef.current = 0;
      deckSongsRef.current = [song, null];
      for (const deckAudio of [audio, second]) {
        if (!deckAudio) continue;
        deckAudio.pause();
        deckAudio.removeAttribute('src');
        deckAudio.load();
      }
      setDeckGain(0, 1);
      setDeckGain(1, 0);

      indexRef.current = nextIndex;
      setIndexState(nextIndex);
      setError(null);
      setBuffering(autoPlay);
      currentTimeRef.current = 0;
      pendingSeekRef.current = null;
      setCurrentTime(0);
      setDuration(song.duration > 0 ? song.duration : 0);
      scrobbledRef.current = false;
      playedRef.current.add(nextIndex);
      persistQueue(0);

      ensureGraph();
      audio.src = source.getStreamUrl(song);
      audio.load();
      applyGraph();
      setDeckGain(0, 1);
      setDeckGain(1, 0);

      if (!autoPlay) {
        /* Load the track without starting it, for example after a pause while the queue is edited. */
        updateMediaSession(song);
        return;
      }

      try {
        const playPromise = audio.play();
        if (playPromise) {
          playPromise.catch((playError: unknown) => {
            const name =
              playError && typeof playError === 'object' && 'name' in playError
                ? String((playError as { name?: string }).name)
                : '';
            if (name === 'AbortError') return;
            setBuffering(false);
            setIsPlaying(false);
            if (name === 'NotAllowedError') {
              setError('Playback was blocked. Press Play to start the music.');
            }
          });
        }
      } catch {
        setBuffering(false);
        setError('Could not start playback.');
      }

      if (!song.radioStationId) {
        rememberPlayedSong(song);
        source.scrobble(song, false);
      }
      updateMediaSession(song);
    },
    [applyGraph, clearFadeTimer, ensureGraph, persistQueue, setDeckGain, source, updateMediaSession],
  );
  playIndexRef.current = (nextIndex: number) => playIndex(nextIndex);

  const playSongs = useCallback(
    (songs: Song[], startIndex = 0) => {
      if (!songs.length) return;
      const safeIndex = clamp(Math.floor(startIndex), 0, songs.length - 1);
      queueRef.current = songs;
      setQueueState(songs);
      queueVersionRef.current += 1;
      playedRef.current = new Set();
      historyRef.current = [];
      playIndex(safeIndex);
    },
    [playIndex],
  );

  /* Replace the queue with a fresh Auto DJ mix, seeded by the current or last played track. */
  const playFreshMix = useCallback(async (): Promise<number> => {
    const q = queueRef.current;
    const cur = indexRef.current >= 0 && indexRef.current < q.length ? q[indexRef.current] : null;
    const recent = loadRecentSongs();
    const baseSong = cur && !cur.radioStationId ? cur : recent.find((song) => !song.radioStationId) ?? null;
    const excludedIds = new Set(q.map((item) => item.id));
    let picked: Song[] = [];
    if (baseSong) picked = await fetchAutoDjMix(baseSong, excludedIds, AUTODJ_COUNT);
    if (!picked.length) {
      const library = await sourceRef.current
        .getRandomSongs(200)
        .catch(() => sourceRef.current.getSongs(0, 150));
      const fresh = library.filter((song) => !song.radioStationId && !excludedIds.has(song.id));
      const pool = fresh.length ? fresh : library.filter((song) => !song.radioStationId);
      picked = shuffleCopy(pool).slice(0, AUTODJ_COUNT);
    }
    if (!picked.length) return 0;
    playSongs(picked, 0);
    return picked.length;
  }, [fetchAutoDjMix, playSongs]);

  const playAt = useCallback(
    (targetIndex: number) => {
      const q = queueRef.current;
      if (!q[targetIndex]) return;
      const cur = indexRef.current;
      if (cur >= 0 && cur !== targetIndex) historyRef.current.push(cur);
      playIndex(targetIndex);
    },
    [playIndex],
  );

  const addToQueue = useCallback(
    (songs: Song[]): number => {
      if (!songs.length) return 0;
      const next = [...queueRef.current, ...songs];
      queueRef.current = next;
      setQueueState(next);
      queueVersionRef.current += 1;
      autoDjAttemptRef.current = '';
      persistQueue();
      return songs.length;
    },
    [persistQueue],
  );

  const randomizeQueue = useCallback(() => {
    const q = queueRef.current;
    if (q.length < 2) return;
    const cur = indexRef.current;
    const original = q.map((_, i) => i);
    let order = shuffleCopy(original);
    for (let tries = 0; tries < 8 && order.every((value, i) => value === original[i]); tries += 1) {
      order = shuffleCopy(original);
    }
    if (order.every((value, i) => value === original[i])) {
      [order[0], order[1]] = [order[1], order[0]];
    }
    const nextQueue = order.map((i) => q[i]);
    const inverse = new Array<number>(q.length);
    order.forEach((oldIndex, newIndex) => {
      inverse[oldIndex] = newIndex;
    });
    const nextIndex = cur >= 0 && cur < q.length ? inverse[cur] : cur;
    const remap = (oldIndex: number) => inverse[oldIndex] ?? -1;

    cancelPreload();
    queueVersionRef.current += 1;
    autoDjAttemptRef.current = '';
    queueRef.current = nextQueue;
    setQueueState(nextQueue);
    playedRef.current = new Set([...playedRef.current].map(remap).filter((i) => i >= 0));
    if (nextIndex >= 0) playedRef.current.add(nextIndex);
    historyRef.current = historyRef.current.map(remap).filter((i) => i >= 0);
    if (nextIndex !== indexRef.current) {
      indexRef.current = nextIndex;
      setIndexState(nextIndex);
    }
    persistQueue();
    maybePrepareRef.current();
  }, [cancelPreload, persistQueue]);

  const clearQueue = useCallback(() => {
    resetQueueState();
    removeSavedQueue();
  }, [resetQueueState]);

  const removeIndices = useCallback(
    (removeSet: Set<number>) => {
      const q = queueRef.current;
      const cur = indexRef.current;
      if (!q.length || removeSet.size === 0) return;

      const nextQueue = q.filter((_, i) => !removeSet.has(i));
      if (!nextQueue.length) {
        clearQueue();
        return;
      }

      const currentRemoved = cur >= 0 && removeSet.has(cur);
      let nextIndex = cur;
      if (cur >= 0 && !currentRemoved) {
        let shift = 0;
        for (const i of removeSet) if (i < cur) shift += 1;
        nextIndex = cur - shift;
      } else if (currentRemoved) {
        let nextOld = -1;
        for (let i = cur + 1; i < q.length; i += 1) {
          if (!removeSet.has(i)) {
            nextOld = i;
            break;
          }
        }
        if (nextOld === -1) {
          for (let i = cur - 1; i >= 0; i -= 1) {
            if (!removeSet.has(i)) {
              nextOld = i;
              break;
            }
          }
        }
        if (nextOld !== -1) {
          let shift = 0;
          for (const i of removeSet) if (i < nextOld) shift += 1;
          nextIndex = nextOld - shift;
        }
      }

      /* Map old positions to their new positions, the same way randomizeQueue does. */
      const remap = new Map<number, number>();
      let newPosition = 0;
      for (let i = 0; i < q.length; i += 1) {
        if (!removeSet.has(i)) {
          remap.set(i, newPosition);
          newPosition += 1;
        }
      }
      const remapIndex = (oldIndex: number): number | undefined => remap.get(oldIndex);

      const activeAudio = getActiveAudio();
      const wasPlaying = Boolean(activeAudio && !activeAudio.paused && !activeAudio.ended);

      queueRef.current = nextQueue;
      setQueueState(nextQueue);
      queueVersionRef.current += 1;
      autoDjAttemptRef.current = '';
      playedRef.current = new Set(
        [...playedRef.current]
          .map(remapIndex)
          .filter((value): value is number => value !== undefined),
      );
      historyRef.current = historyRef.current
        .map(remapIndex)
        .filter((value): value is number => value !== undefined);
      if (cur < 0) {
        persistQueue();
        return;
      }

      if (!currentRemoved) {
        if (nextIndex !== cur) {
          indexRef.current = nextIndex;
          setIndexState(nextIndex);
        }
        persistQueue();
      } else if (nextIndex >= 0 && nextIndex < nextQueue.length) {
        playIndex(nextIndex, wasPlaying);
      } else {
        persistQueue();
      }
    },
    [clearQueue, getActiveAudio, persistQueue, playIndex],
  );

  const togglePlay = useCallback((): boolean => {
    if (indexRef.current < 0) {
      if (queueRef.current.length > 0) {
        playedRef.current = new Set();
        historyRef.current = [];
        playIndex(0);
        return true;
      }
      return false;
    }
    settleTransition();
    const audio = getActiveAudio();
    if (!audio) return false;
    if (audio.paused) {
      ensureGraph();
      autoDjAttemptRef.current = '';
      if (indexRef.current >= 0) playedRef.current.add(indexRef.current);
      /* A restored track or one loaded while paused still needs its play and now-playing update. */
      const current = queueRef.current[indexRef.current];
      if (current && !current.radioStationId) {
        rememberPlayedSong(current);
        source.scrobble(current, false);
      }
      if (audio.ended) {
        try {
          audio.currentTime = 0;
        } catch {
          /* ignore */
        }
        setCurrentTime(0);
      }
      try {
        const playPromise = audio.play();
        if (playPromise) {
          playPromise.catch((playError: unknown) => {
            const name =
              playError && typeof playError === 'object' && 'name' in playError
                ? String((playError as { name?: string }).name)
                : '';
            if (name === 'NotAllowedError') setError('Playback was blocked. Press Play again.');
          });
        }
      } catch {
        setError('Could not start playback.');
      }
    } else {
      audio.pause();
    }
    return true;
  }, [ensureGraph, getActiveAudio, playIndex, settleTransition, source]);

  const pausePlayback = useCallback(() => {
    settleTransition();
    const audio = getActiveAudio();
    if (audio && !audio.paused) audio.pause();
  }, [getActiveAudio, settleTransition]);

  const stop = useCallback(() => {
    settleTransition();
    cancelPreload();
    autoDjAttemptRef.current = '';
    queueVersionRef.current += 1;
    const audio = getActiveAudio();
    if (!audio) return;
    audio.pause();
    pendingSeekRef.current = null;
    currentTimeRef.current = 0;
    try {
      audio.currentTime = 0;
    } catch {
      /* the stream may not have loaded yet */
    }
    setCurrentTime(0);
    setIsPlaying(false);
    setBuffering(false);
    setError(null);
    persistQueue(0);
  }, [cancelPreload, getActiveAudio, persistQueue, settleTransition]);

  const seek = useCallback(
    (seconds: number) => {
      if (indexRef.current < 0) return;
      const song = queueRef.current[indexRef.current];
      if (!song || song.radioStationId) return;
      settleTransition();
      const audio = getActiveAudio();
      if (!audio) return;
      const knownDuration =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : song.duration ?? 0;
      const target = clamp(seconds, 0, Math.max(0, knownDuration));
      currentTimeRef.current = target;
      setCurrentTime(target);
      pendingSeekRef.current = null;
      try {
        audio.currentTime = target;
      } catch {
        pendingSeekRef.current = target;
      }
      persistQueue(target);
    },
    [getActiveAudio, persistQueue, settleTransition],
  );

  const playNext = useCallback(
    (auto = false) => {
      const q = queueRef.current;
      const cur = indexRef.current;
      if (!q.length) return;
      settleTransition();
      const audio = getActiveAudio();

      const { shuffle, repeat } = settingsRef.current;

      if (auto && repeat === 'one' && cur >= 0) {
        if (!audio) return;
        cancelPreload();
        pendingSeekRef.current = null;
        currentTimeRef.current = 0;
        try {
          audio.currentTime = 0;
        } catch {
          /* ignore */
        }
        setCurrentTime(0);
        persistQueue(0);
        scrobbledRef.current = false;
        const playPromise = audio.play();
        if (playPromise) playPromise.catch(() => undefined);
        return;
      }

      const tryAutoDjAtEnd = (): boolean => {
        const song = q[cur];
        if (!song || song.radioStationId) return false;
        const s = settingsRef.current;
        if (!s.autoDj || s.repeat !== 'off') return false;
        if (autoDjBusyRef.current) {
          setBuffering(true);
          return true;
        }
        /* A manual Next at the last track stops the current song while the mix loads. */
        if (!auto) {
          cancelPreload();
          audio?.pause();
        }
        autoDjBusyRef.current = true;
        const version = queueVersionRef.current;
        const sessionAtStart = sessionKeyRef.current;
        setBuffering(true);
        void fetchAutoDjSongs(song)
          .then((fresh) => {
            autoDjBusyRef.current = false;
            const activeNow = getActiveAudio();
            const lookup = finishAutoDjLookup(cur, version, sessionAtStart, activeNow);
            if (lookup !== 'current') {
              if (lookup === 'stale') setBuffering(false);
              return;
            }
            if (!settingsRef.current.autoDj || settingsRef.current.repeat !== 'off') {
              setBuffering(false);
              return;
            }
            if (activeNow && !activeNow.paused && !activeNow.ended) return;
            if (!fresh.length) {
              setBuffering(false);
              return;
            }
            const startIndex = queueRef.current.length;
            const nextQueue = [...queueRef.current, ...fresh];
            queueRef.current = nextQueue;
            setQueueState(nextQueue);
            queueVersionRef.current += 1;
            historyRef.current.push(cur);
            playIndex(startIndex);
          })
          .catch(() => {
            autoDjBusyRef.current = false;
            setBuffering(false);
          });
        return true;
      };

      if (shuffle) {
        const all = q.map((_, i) => i);
        let pool: number[];
        if (repeat === 'off') {
          pool = all.filter((i) => !playedRef.current.has(i));
          if (!pool.length) {
            if (tryAutoDjAtEnd()) return;
            if (auto) {
              audio?.pause();
              setIsPlaying(false);
              setBuffering(false);
              return;
            }
            pool = all.filter((i) => i !== cur);
          }
        } else {
          pool = all.filter((i) => i !== cur);
          if (!pool.length) pool = all;
        }
        if (!pool.length) return;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (cur >= 0) historyRef.current.push(cur);
        playIndex(pick);
        return;
      }

      let next = cur + 1;
      if (next >= q.length) {
        if (repeat === 'all') next = 0;
        else {
          if (tryAutoDjAtEnd()) return;
          audio?.pause();
          setIsPlaying(false);
          setBuffering(false);
          return;
        }
      }
      if (cur >= 0) historyRef.current.push(cur);
      playIndex(next);
    },
    [cancelPreload, fetchAutoDjSongs, finishAutoDjLookup, getActiveAudio, persistQueue, playIndex, settleTransition],
  );

  const previous = useCallback(() => {
    const q = queueRef.current;
    const cur = indexRef.current;
    if (!q.length) return;
    settleTransition();
    const audio = getActiveAudio();
    const { shuffle, repeat } = settingsRef.current;

    if (audio && cur >= 0 && audio.currentTime > 3) {
      pendingSeekRef.current = null;
      currentTimeRef.current = 0;
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      setCurrentTime(0);
      persistQueue(0);
      return;
    }

    if (shuffle) {
      const last = historyRef.current.pop();
      if (last !== undefined && q[last]) {
        playIndex(last);
        return;
      }
      if (cur >= 0) {
        playIndex(cur);
        return;
      }
    }

    let prev = cur - 1;
    if (prev < 0) {
      if (repeat === 'all') prev = q.length - 1;
      else {
        if (audio && cur >= 0) {
          pendingSeekRef.current = null;
          currentTimeRef.current = 0;
          try {
            audio.currentTime = 0;
          } catch {
            /* ignore */
          }
          setCurrentTime(0);
          persistQueue(0);
        }
        return;
      }
    }
    playIndex(prev);
  }, [getActiveAudio, persistQueue, playIndex, settleTransition]);

  const setVolume = useCallback((value: number) => {
    setSettings((s) => ({ ...s, volume: clamp(value, 0, 1), muted: false }));
  }, []);

  const setBalance = useCallback((value: number) => {
    setSettings((s) => ({ ...s, balance: clamp(value, -1, 1) }));
  }, []);

  const toggleMute = useCallback(() => {
    setSettings((s) => ({ ...s, muted: !s.muted }));
  }, []);

  const toggleShuffle = useCallback(() => {
    const cur = indexRef.current;
    playedRef.current = new Set(cur >= 0 ? [cur] : []);
    historyRef.current = [];
    autoDjAttemptRef.current = '';
    cancelPreload();
    setSettings((s) => ({ ...s, shuffle: !s.shuffle }));
  }, [cancelPreload]);

  const setShuffle = useCallback(
    (value: boolean) => {
      const cur = indexRef.current;
      playedRef.current = new Set(cur >= 0 ? [cur] : []);
      historyRef.current = [];
      autoDjAttemptRef.current = '';
      cancelPreload();
      setSettings((s) => (s.shuffle === value ? s : { ...s, shuffle: value }));
    },
    [cancelPreload],
  );

  const cycleRepeat = useCallback(() => {
    const cur = indexRef.current;
    playedRef.current = new Set(cur >= 0 ? [cur] : []);
    historyRef.current = [];
    autoDjAttemptRef.current = '';
    cancelPreload();
    setSettings((s) => ({
      ...s,
      repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off',
    }));
  }, [cancelPreload]);

  const setRepeat = useCallback(
    (value: RepeatMode) => {
      const cur = indexRef.current;
      playedRef.current = new Set(cur >= 0 ? [cur] : []);
      historyRef.current = [];
      autoDjAttemptRef.current = '';
      cancelPreload();
      setSettings((s) => (s.repeat === value ? s : { ...s, repeat: value }));
    },
    [cancelPreload],
  );

  const toggleAutoDj = useCallback(() => {
    autoDjAttemptRef.current = '';
    setSettings((s) => ({ ...s, autoDj: !s.autoDj }));
  }, []);

  const cycleCrossfade = useCallback(() => {
    const current = settingsRef.current.crossfadeSeconds;
    const at = (CROSSFADE_OPTIONS as readonly number[]).indexOf(current);
    const next = CROSSFADE_OPTIONS[(at + 1) % CROSSFADE_OPTIONS.length];
    if (next === 0) settleTransition();
    setSettings((s) => ({ ...s, crossfadeSeconds: next }));
  }, [settleTransition]);

  const setEqEnabled = useCallback((value: boolean) => {
    setSettings((s) => ({ ...s, eqEnabled: value }));
  }, []);

  const toggleEq = useCallback(() => {
    setSettings((s) => ({ ...s, eqEnabled: !s.eqEnabled }));
  }, []);

  const setEqOpen = useCallback((value: boolean) => {
    setSettings((s) => ({ ...s, eqOpen: value }));
  }, []);

  const setPlaylistOpen = useCallback((value: boolean) => {
    setSettings((s) => ({ ...s, playlistOpen: value }));
  }, []);

  const setLibraryOpen = useCallback((value: boolean) => {
    setSettings((s) => ({ ...s, libraryOpen: value }));
  }, []);

  const setVisualizerOpen = useCallback((value: boolean) => {
    setSettings((s) => ({ ...s, visualizerOpen: value }));
  }, []);

  const setEqGain = useCallback((bandIndex: number, value: number) => {
    setSettings((s) => {
      const eqGains = s.eqGains.slice();
      eqGains[bandIndex] = clamp(value, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT);
      return { ...s, eqGains, preset: 'Custom' };
    });
  }, []);

  const setPreamp = useCallback((value: number) => {
    setSettings((s) => ({ ...s, preamp: clamp(value, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT), preset: 'Custom' }));
  }, []);

  const applyPreset = useCallback((name: EqPresetName) => {
    const next = EQ_PRESETS[name];
    if (!next) return;
    setSettings((s) => ({
      ...s,
      eqGains: next.gains.slice(),
      preamp: next.preamp,
      preset: name,
    }));
  }, []);

  const resetEq = useCallback(() => {
    applyPreset('Flat');
  }, [applyPreset]);

  const setReplayGainMode = useCallback((mode: ReplayGainMode) => {
    setSettings((s) => (s.replayGainMode === mode ? s : { ...s, replayGainMode: mode }));
  }, []);

  /* The refs let audio events and media keys call the latest callbacks. */
  const togglePlayRef = useRef(togglePlay);
  const previousRef = useRef(previous);
  const pausePlaybackRef = useRef(pausePlayback);
  const startPreparedRef = useRef(startPreparedTransition);
  playNextRef.current = playNext;
  togglePlayRef.current = togglePlay;
  previousRef.current = previous;
  pausePlaybackRef.current = pausePlayback;
  maybePrepareRef.current = maybePrepareTransition;
  startPreparedRef.current = startPreparedTransition;

  useEffect(() => {
    const cleanups: Array<() => void> = [];

    for (const deck of [0, 1] as DeckIndex[]) {
      const audio = getDeck(deck);
      if (!audio) continue;

      const onTimeUpdate = () => {
        if (deck !== activeDeckRef.current) return;
        if (pendingSeekRef.current !== null) return;
        const time = audio.currentTime || 0;
        currentTimeRef.current = time;
        setCurrentTime(time);
        if (indexRef.current >= 0 && Date.now() - lastQueueSaveRef.current >= QUEUE_SAVE_INTERVAL_MS) {
          persistQueue();
        }
        const song = queueRef.current[indexRef.current];
        if (song && !song.radioStationId) {
          const knownDuration =
            Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : song.duration ?? 0;
          if (!scrobbledRef.current && knownDuration > 0) {
            const threshold = Math.min(knownDuration * 0.5, 240);
            if (time >= threshold) {
              scrobbledRef.current = true;
              sourceRef.current.scrobble(song, true);
            }
          }
        }
        maybePrepareRef.current();
      };
      const onDuration = () => {
        if (deck !== activeDeckRef.current) return;
        const song = queueRef.current[indexRef.current];
        if (song?.radioStationId) return;
        const value = audio.duration;
        if (!(Number.isFinite(value) && value > 0)) return;
        setDuration(value);
        const pending = pendingSeekRef.current;
        if (pending !== null) {
          const target = clamp(pending, 0, Math.max(0, value - 0.25));
          pendingSeekRef.current = null;
          currentTimeRef.current = target;
          setCurrentTime(target);
          try {
            audio.currentTime = target;
          } catch {
            pendingSeekRef.current = target;
          }
        }
      };
      const onPlay = () => {
        if (deck !== activeDeckRef.current) return;
        setIsPlaying(true);
        setError(null);
      };
      const onPause = () => {
        if (deck !== activeDeckRef.current) return;
        setIsPlaying(false);
        setBuffering(false);
        if (pendingSeekRef.current === null) {
          currentTimeRef.current = audio.currentTime || 0;
          persistQueue();
        }
      };
      const onPlaying = () => {
        if (deck !== activeDeckRef.current) return;
        setIsPlaying(true);
        setBuffering(false);
        setError(null);
      };
      const onWaiting = () => {
        if (deck !== activeDeckRef.current) return;
        if (!audio.paused) setBuffering(true);
      };
      const onCanPlay = () => {
        if (deck !== activeDeckRef.current) return;
        setBuffering(false);
      };
      const onEnded = () => {
        if (deck !== activeDeckRef.current) return;
        setIsPlaying(false);
        setBuffering(false);
        if (!startPreparedRef.current(false)) playNextRef.current(true);
      };
      const onError = () => {
        if (deck !== activeDeckRef.current) return;
        if (!audio.getAttribute('src')) return;
        setBuffering(false);
        setIsPlaying(false);
        const song = queueRef.current[indexRef.current];
        if (song?.radioStationId) {
          setError('This radio station could not be played. Check its stream address and your network connection.');
          return;
        }
        const code = audio.error?.code;
        if (code === 4) {
          setError('This track could not be played. Its audio format may not be supported.');
        } else {
          setError('The stream could not be loaded. Check your server connection and try again.');
        }
      };

      audio.addEventListener('timeupdate', onTimeUpdate);
      audio.addEventListener('loadedmetadata', onDuration);
      audio.addEventListener('durationchange', onDuration);
      audio.addEventListener('play', onPlay);
      audio.addEventListener('pause', onPause);
      audio.addEventListener('playing', onPlaying);
      audio.addEventListener('waiting', onWaiting);
      audio.addEventListener('canplay', onCanPlay);
      audio.addEventListener('ended', onEnded);
      audio.addEventListener('error', onError);
      cleanups.push(() => {
        audio.removeEventListener('timeupdate', onTimeUpdate);
        audio.removeEventListener('loadedmetadata', onDuration);
        audio.removeEventListener('durationchange', onDuration);
        audio.removeEventListener('play', onPlay);
        audio.removeEventListener('pause', onPause);
        audio.removeEventListener('playing', onPlaying);
        audio.removeEventListener('waiting', onWaiting);
        audio.removeEventListener('canplay', onCanPlay);
        audio.removeEventListener('ended', onEnded);
        audio.removeEventListener('error', onError);
      });
    }

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [getDeck, persistQueue]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        /* some actions are not supported on every platform */
      }
    };
    setHandler('play', () => {
      togglePlayRef.current();
    });
    setHandler('pause', () => {
      pausePlaybackRef.current();
    });
    setHandler('previoustrack', () => {
      previousRef.current();
    });
    setHandler('nexttrack', () => {
      playNextRef.current(false);
    });
    return () => {
      setHandler('play', null);
      setHandler('pause', null);
      setHandler('previoustrack', null);
      setHandler('nexttrack', null);
    };
  }, []);

  /* Keep the queue and current position for the active login on this computer. */
  useEffect(() => {
    const previous = activeSessionRef.current;
    activeSessionRef.current = sessionKey;
    if (previous === sessionKey) return;
    persistenceReadyRef.current = false;
    if (previous === null && !sessionKey) return;
    const hadSession = Boolean(previous);
    resetQueueState();
    if (hadSession) removeSavedQueue();
    if (sessionKey) {
      const saved = loadSavedQueue(sessionKey);
      if (saved) restoreSavedQueue(saved);
    }
    persistenceReadyRef.current = true;
  }, [sessionKey, resetQueueState, restoreSavedQueue]);

  useEffect(() => {
    const flushQueue = () => persistQueue();
    window.addEventListener('beforeunload', flushQueue);
    window.addEventListener('pagehide', flushQueue);
    return () => {
      window.removeEventListener('beforeunload', flushQueue);
      window.removeEventListener('pagehide', flushQueue);
    };
  }, [persistQueue]);

  return {
    audioRef,
    secondaryAudioRef,
    analyserRef,
    stereoRef,
    queue,
    index,
    currentSong,
    isPlaying,
    buffering,
    currentTime,
    duration,
    error,
    volume: settings.volume,
    muted: settings.muted,
    balance: settings.balance,
    shuffle: settings.shuffle,
    repeat: settings.repeat,
    autoDj: settings.autoDj,
    crossfadeSeconds: settings.crossfadeSeconds,
    eqEnabled: settings.eqEnabled,
    eqOpen: settings.eqOpen,
    eqGains: settings.eqGains,
    preamp: settings.preamp,
    preset: settings.preset,
    replayGainMode: settings.replayGainMode,
    playlistOpen: settings.playlistOpen,
    libraryOpen: settings.libraryOpen,
    visualizerOpen: settings.visualizerOpen,
    playSongs,
    playFreshMix,
    playAt,
    addToQueue,
    randomizeQueue,
    removeIndices,
    clearQueue,
    togglePlay,
    stop,
    playNext,
    previous,
    seek,
    setVolume,
    setBalance,
    toggleMute,
    toggleShuffle,
    setShuffle,
    cycleRepeat,
    setRepeat,
    toggleAutoDj,
    cycleCrossfade,
    setEqEnabled,
    toggleEq,
    setEqOpen,
    setEqGain,
    setPreamp,
    applyPreset,
    resetEq,
    setReplayGainMode,
    setPlaylistOpen,
    setLibraryOpen,
    setVisualizerOpen,
  };
}

export type PlayerController = ReturnType<typeof usePlayer>;
export type PlayerControls = Omit<
  PlayerController,
  'audioRef' | 'secondaryAudioRef' | 'analyserRef' | 'stereoRef' | 'playFreshMix'
>;
