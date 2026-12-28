import { useCallback, useEffect, useRef, useState } from 'react';
import type { EqPresetName, MusicSource, RepeatMode, Song } from '../types';
import { clamp } from '../lib/format';
import { SPECTRUM_FFT_SIZE } from '../lib/spectrum';

export type { EqPresetName, RepeatMode } from '../types';

export const EQ_FREQUENCIES = [70, 180, 320, 600, 1000, 3000, 6000, 12000, 14000, 16000] as const;
export const EQ_LABELS = ['70', '180', '320', '600', '1K', '3K', '6K', '12K', '14K', '16K'] as const;
export const EQ_GAIN_LIMIT = 12;

export const EQ_PRESETS: Record<EqPresetName, { preamp: number; gains: number[] }> = {
  Flat: { preamp: 0, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  Rock: { preamp: -2.5, gains: [4, 3, 2, 0, -1, 1, 3, 4, 5, 5] },
  Pop: { preamp: -1.5, gains: [-1, 1, 3, 4, 2, 0, -1, -1, 0, 1] },
  'Bass Boost': { preamp: -4, gains: [6, 6, 5, 3, 1, 0, 0, 0, 0, 0] },
  Treble: { preamp: -2, gains: [-1, -1, 0, 0, 0, 1, 3, 4, 5, 5] },
  Vocal: { preamp: -3, gains: [-2, -2, -1, 1, 4, 4, 3, 1, 0, -1] },
  Electronic: { preamp: -2.5, gains: [4, 3, 1, 0, -2, 1, 2, 4, 5, 5] },
};

export const EQ_PRESET_NAMES = Object.keys(EQ_PRESETS) as EqPresetName[];

interface PlayerSettings {
  volume: number;
  muted: boolean;
  balance: number;
  shuffle: boolean;
  repeat: RepeatMode;
  eqEnabled: boolean;
  eqOpen: boolean;
  eqGains: number[];
  preamp: number;
  preset: EqPresetName | 'Custom';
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
  eqEnabled: true,
  eqOpen: true,
  eqGains: EQ_PRESETS.Flat.gains.slice(),
  preamp: 0,
  preset: 'Flat',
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
    return {
      volume: clamp(typeof stored.volume === 'number' && Number.isFinite(stored.volume) ? stored.volume : DEFAULT_SETTINGS.volume, 0, 1),
      muted: Boolean(stored.muted),
      balance: clamp(typeof stored.balance === 'number' && Number.isFinite(stored.balance) ? stored.balance : 0, -1, 1),
      shuffle: Boolean(stored.shuffle),
      repeat,
      eqEnabled: stored.eqEnabled !== false,
      eqOpen: stored.eqOpen !== false,
      eqGains: gains,
      preamp: clamp(typeof stored.preamp === 'number' && Number.isFinite(stored.preamp) ? stored.preamp : 0, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT),
      preset,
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

interface StereoAnalysers {
  left: AnalyserNode;
  right: AnalyserNode;
}

interface AudioGraph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  preamp: GainNode;
  filters: BiquadFilterNode[];
  volume: GainNode;
  panner: StereoPannerNode;
  analyser: AnalyserNode;
  stereo: StereoAnalysers;
}

export function usePlayer(source: MusicSource, sessionKey: string) {
  const [settings, setSettings] = useState<PlayerSettings>(() => loadSettings());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const audioRef = useRef<HTMLAudioElement | null>(null);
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

  const currentSong = index >= 0 && index < queue.length ? queue[index] : null;

  const applyGraph = useCallback(() => {
    const graph = graphRef.current;
    const audio = audioRef.current;
    const s = settingsRef.current;
    if (graph) {
      const now = graph.ctx.currentTime;
      graph.preamp.gain.setTargetAtTime(s.eqEnabled ? dbToGain(s.preamp) : 1, now, 0.02);
      graph.filters.forEach((filter, i) => {
        filter.gain.setTargetAtTime(s.eqEnabled ? s.eqGains[i] ?? 0 : 0, now, 0.02);
      });
      graph.volume.gain.setTargetAtTime(s.muted ? 0 : s.volume, now, 0.02);
      graph.panner.pan.setTargetAtTime(s.balance, now, 0.02);
      if (audio) {
        audio.volume = 1;
        audio.muted = false;
      }
    } else if (audio) {
      audio.volume = clamp(s.volume, 0, 1);
      audio.muted = s.muted;
    }
  }, []);

  const ensureGraph = useCallback((): AudioGraph | null => {
    const audio = audioRef.current;
    if (!audio) return null;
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

      mediaSource.connect(preamp);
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
      graphRef.current = { ctx, source: mediaSource, preamp, filters, volume, panner, analyser, stereo };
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
      time = currentTimeRef.current;
      const audio = audioRef.current;
      if (audio && audio.getAttribute('src') && audio.readyState >= 1 && Number.isFinite(audio.currentTime)) {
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
  }, []);

  const resetQueueState = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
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
  }, []);

  const restoreSavedQueue = useCallback((saved: SavedQueue) => {
    queueRef.current = saved.queue;
    setQueueState(saved.queue);
    indexRef.current = saved.index;
    setIndexState(saved.index);
    currentTimeRef.current = saved.currentTime;
    setCurrentTime(saved.currentTime);
    setIsPlaying(false);
    setBuffering(false);
    setError(null);
    scrobbledRef.current = false;
    playedRef.current = new Set();
    historyRef.current = [];
    pendingSeekRef.current = null;
    const song = saved.index >= 0 ? saved.queue[saved.index] : null;
    setDuration(song && song.duration > 0 ? song.duration : 0);
    if (!song) return;
    pendingSeekRef.current = saved.currentTime > 0 ? saved.currentTime : null;
    const audio = audioRef.current;
    if (audio) {
      audio.src = sourceRef.current.getStreamUrl(song);
      audio.load();
    }
    if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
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
    }
  }, []);

  const playIndex = useCallback(
    (nextIndex: number) => {
      const audio = audioRef.current;
      const q = queueRef.current;
      const song = q[nextIndex];
      if (!audio || !song) return;

      indexRef.current = nextIndex;
      setIndexState(nextIndex);
      setError(null);
      setBuffering(true);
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

      source.scrobble(song, false);

      if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
        const artwork = source.getCoverUrl(song.coverArt ?? song.albumId, 512);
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
      }
    },
    [applyGraph, ensureGraph, persistQueue, source],
  );

  const playSongs = useCallback(
    (songs: Song[], startIndex = 0) => {
      if (!songs.length) return;
      const safeIndex = clamp(Math.floor(startIndex), 0, songs.length - 1);
      queueRef.current = songs;
      setQueueState(songs);
      playedRef.current = new Set();
      historyRef.current = [];
      playIndex(safeIndex);
    },
    [playIndex],
  );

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
      persistQueue();
      return songs.length;
    },
    [persistQueue],
  );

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

      queueRef.current = nextQueue;
      setQueueState(nextQueue);
      playedRef.current.clear();
      historyRef.current = [];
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
        playIndex(nextIndex);
      } else {
        persistQueue();
      }
    },
    [clearQueue, persistQueue, playIndex],
  );

  const togglePlay = useCallback((): boolean => {
    const audio = audioRef.current;
    if (!audio) return false;
    if (indexRef.current < 0) {
      if (queueRef.current.length > 0) {
        playedRef.current = new Set();
        historyRef.current = [];
        playIndex(0);
        return true;
      }
      return false;
    }
    if (audio.paused) {
      ensureGraph();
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
  }, [ensureGraph, playIndex]);

  const stop = useCallback(() => {
    const audio = audioRef.current;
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
  }, [persistQueue]);

  const seek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || indexRef.current < 0) return;
      const song = queueRef.current[indexRef.current];
      const knownDuration =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : song?.duration ?? 0;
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
    [persistQueue],
  );

  const playNext = useCallback(
    (auto = false) => {
      const q = queueRef.current;
      const cur = indexRef.current;
      const audio = audioRef.current;
      if (!q.length) return;

      const { shuffle, repeat } = settingsRef.current;

      if (auto && repeat === 'one' && cur >= 0) {
        if (!audio) return;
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

      if (shuffle) {
        const all = q.map((_, i) => i);
        let pool: number[];
        if (repeat === 'off') {
          pool = all.filter((i) => !playedRef.current.has(i));
          if (!pool.length) {
            if (auto) {
              audio?.pause();
              setIsPlaying(false);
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
          audio?.pause();
          setIsPlaying(false);
          setBuffering(false);
          return;
        }
      }
      if (cur >= 0) historyRef.current.push(cur);
      playIndex(next);
    },
    [persistQueue, playIndex],
  );

  const previous = useCallback(() => {
    const q = queueRef.current;
    const cur = indexRef.current;
    const audio = audioRef.current;
    if (!q.length) return;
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
  }, [persistQueue, playIndex]);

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
    setSettings((s) => ({ ...s, shuffle: !s.shuffle }));
  }, []);

  const cycleRepeat = useCallback(() => {
    const cur = indexRef.current;
    playedRef.current = new Set(cur >= 0 ? [cur] : []);
    historyRef.current = [];
    setSettings((s) => ({
      ...s,
      repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off',
    }));
  }, []);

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

  /* The refs let audio events and media keys call the latest callbacks. */
  const playNextRef = useRef(playNext);
  const togglePlayRef = useRef(togglePlay);
  const previousRef = useRef(previous);
  playNextRef.current = playNext;
  togglePlayRef.current = togglePlay;
  previousRef.current = previous;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => {
      if (pendingSeekRef.current !== null) return;
      const time = audio.currentTime || 0;
      currentTimeRef.current = time;
      setCurrentTime(time);
      if (indexRef.current >= 0 && Date.now() - lastQueueSaveRef.current >= QUEUE_SAVE_INTERVAL_MS) {
        persistQueue();
      }
      const song = queueRef.current[indexRef.current];
      const knownDuration =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : song?.duration ?? 0;
      if (!scrobbledRef.current && knownDuration > 0 && song) {
        const threshold = Math.min(knownDuration * 0.5, 240);
        if (time >= threshold) {
          scrobbledRef.current = true;
          sourceRef.current.scrobble(song, true);
        }
      }
    };
    const onDuration = () => {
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
      setIsPlaying(true);
      setError(null);
    };
    const onPause = () => {
      setIsPlaying(false);
      setBuffering(false);
      if (pendingSeekRef.current === null) {
        currentTimeRef.current = audio.currentTime || 0;
        persistQueue();
      }
    };
    const onPlaying = () => {
      setIsPlaying(true);
      setBuffering(false);
      setError(null);
    };
    const onWaiting = () => {
      if (!audio.paused) setBuffering(true);
    };
    const onCanPlay = () => setBuffering(false);
    const onEnded = () => {
      setIsPlaying(false);
      setBuffering(false);
      playNextRef.current(true);
    };
    const onError = () => {
      if (!audio.getAttribute('src')) return;
      setBuffering(false);
      setIsPlaying(false);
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
    return () => {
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
    };
  }, [persistQueue]);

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
      audioRef.current?.pause();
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
    eqEnabled: settings.eqEnabled,
    eqOpen: settings.eqOpen,
    eqGains: settings.eqGains,
    preamp: settings.preamp,
    preset: settings.preset,
    playlistOpen: settings.playlistOpen,
    libraryOpen: settings.libraryOpen,
    visualizerOpen: settings.visualizerOpen,
    playSongs,
    playAt,
    addToQueue,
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
    cycleRepeat,
    setEqEnabled,
    toggleEq,
    setEqOpen,
    setEqGain,
    setPreamp,
    applyPreset,
    resetEq,
    setPlaylistOpen,
    setLibraryOpen,
    setVisualizerOpen,
  };
}

export type PlayerController = ReturnType<typeof usePlayer>;
export type PlayerControls = Omit<PlayerController, 'audioRef' | 'analyserRef' | 'stereoRef'>;
