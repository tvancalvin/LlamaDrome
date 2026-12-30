import { useCallback, useEffect, useState } from 'react';
import type { ElectronBridge, PlayerCommand, PlayerSnapshot, Song } from '../types';
import { clamp } from '../lib/format';
import { EQ_GAIN_LIMIT, EQ_PRESETS, type EqPresetName, type PlayerControls } from './usePlayer';

const EMPTY_SNAPSHOT: PlayerSnapshot = {
  queue: [],
  index: -1,
  isPlaying: false,
  buffering: false,
  currentTime: 0,
  duration: 0,
  error: null,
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

/* Keep the same queue array when only playback metadata changed, so selections in the playlist window stay put. */
function sameQueue(a: Song[], b: Song[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id) return false;
  }
  return true;
}

/*
 * A player controller for the library, playlist, and visualizer windows.
 * It mirrors state from the player window and sends actions back to it.
 */
export function useRemotePlayer(bridge: ElectronBridge): PlayerControls {
  const [snapshot, setSnapshot] = useState<PlayerSnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    bridge
      .getPlayerState()
      .then((result) => {
        if (!cancelled && result && result.state) {
          setSnapshot((previous) => previous ?? result.state);
        }
      })
      .catch(() => undefined);
    const off = bridge.onPlayerState((message) => {
      if (!message) return;
      if (message.kind === 'full') {
        setSnapshot((previous) => {
          if (!previous || !sameQueue(previous.queue, message.state.queue)) return message.state;
          return previous.queue === message.state.queue ? message.state : { ...message.state, queue: previous.queue };
        });
      } else if (message.kind === 'time') {
        setSnapshot((previous) =>
          previous
            ? { ...previous, currentTime: message.currentTime, duration: message.duration }
            : previous,
        );
      }
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [bridge]);

  const send = useCallback(
    (command: PlayerCommand) => {
      bridge.sendPlayerCommand(command);
    },
    [bridge],
  );

  const update = useCallback((updater: (previous: PlayerSnapshot) => PlayerSnapshot) => {
    setSnapshot((previous) => updater(previous ?? EMPTY_SNAPSHOT));
  }, []);

  const playSongs = useCallback(
    (songs: Song[], startIndex = 0) => {
      send({ type: 'playSongs', songs, startIndex });
    },
    [send],
  );

  const playAt = useCallback(
    (index: number) => {
      send({ type: 'playAt', index });
    },
    [send],
  );

  const addToQueue = useCallback(
    (songs: Song[]): number => {
      if (!songs.length) return 0;
      send({ type: 'addToQueue', songs });
      return songs.length;
    },
    [send],
  );

  const randomizeQueue = useCallback(() => {
    send({ type: 'randomizeQueue' });
  }, [send]);

  const removeIndices = useCallback(
    (removeSet: Set<number>) => {
      if (!removeSet.size) return;
      send({ type: 'removeIndices', indices: [...removeSet] });
    },
    [send],
  );

  const clearQueue = useCallback(() => {
    send({ type: 'clearQueue' });
  }, [send]);

  const togglePlay = useCallback((): boolean => {
    send({ type: 'togglePlay' });
    return true;
  }, [send]);

  const stop = useCallback(() => {
    send({ type: 'stop' });
  }, [send]);

  const playNext = useCallback(
    (auto = false) => {
      send({ type: 'playNext', auto });
    },
    [send],
  );

  const previous = useCallback(() => {
    send({ type: 'previous' });
  }, [send]);

  const seek = useCallback(
    (seconds: number) => {
      send({ type: 'seek', seconds });
    },
    [send],
  );

  const setVolume = useCallback(
    (value: number) => {
      update((previous) => ({ ...previous, volume: clamp(value, 0, 1), muted: false }));
      send({ type: 'setVolume', value });
    },
    [send, update],
  );

  const setBalance = useCallback(
    (value: number) => {
      send({ type: 'setBalance', value });
    },
    [send],
  );

  const toggleMute = useCallback(() => {
    send({ type: 'toggleMute' });
  }, [send]);

  const toggleShuffle = useCallback(() => {
    send({ type: 'toggleShuffle' });
  }, [send]);

  const setShuffle = useCallback(
    (value: boolean) => {
      send({ type: 'setShuffle', value });
    },
    [send],
  );

  const cycleRepeat = useCallback(() => {
    send({ type: 'cycleRepeat' });
  }, [send]);

  const setRepeat = useCallback(
    (value: PlayerSnapshot['repeat']) => {
      send({ type: 'setRepeat', value });
    },
    [send],
  );

  const toggleAutoDj = useCallback(() => {
    send({ type: 'toggleAutoDj' });
  }, [send]);

  const cycleCrossfade = useCallback(() => {
    send({ type: 'cycleCrossfade' });
  }, [send]);

  const setEqEnabled = useCallback(
    (value: boolean) => {
      update((previous) => ({ ...previous, eqEnabled: value }));
      send({ type: 'setEqEnabled', value });
    },
    [send, update],
  );

  const toggleEq = useCallback(() => {
    update((previous) => ({ ...previous, eqEnabled: !previous.eqEnabled }));
    send({ type: 'toggleEq' });
  }, [send, update]);

  const setEqOpen = useCallback(
    (value: boolean) => {
      update((previous) => ({ ...previous, eqOpen: value }));
      send({ type: 'setEqOpen', value });
    },
    [send, update],
  );

  const setEqGain = useCallback(
    (bandIndex: number, value: number) => {
      const next = clamp(value, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT);
      update((previous) => {
        const eqGains = previous.eqGains.slice();
        eqGains[bandIndex] = next;
        return { ...previous, eqGains, preset: 'Custom' };
      });
      send({ type: 'setEqGain', bandIndex, value: next });
    },
    [send, update],
  );

  const setPreamp = useCallback(
    (value: number) => {
      const next = clamp(value, -EQ_GAIN_LIMIT, EQ_GAIN_LIMIT);
      update((previous) => ({ ...previous, preamp: next, preset: 'Custom' }));
      send({ type: 'setPreamp', value: next });
    },
    [send, update],
  );

  const applyPreset = useCallback(
    (name: EqPresetName) => {
      const preset = EQ_PRESETS[name];
      if (!preset) return;
      update((previous) => ({
        ...previous,
        eqGains: preset.gains.slice(),
        preamp: preset.preamp,
        preset: name,
      }));
      send({ type: 'applyPreset', name });
    },
    [send, update],
  );

  const resetEq = useCallback(() => {
    update((previous) => ({
      ...previous,
      eqGains: EQ_PRESETS.Flat.gains.slice(),
      preamp: EQ_PRESETS.Flat.preamp,
      preset: 'Flat',
    }));
    send({ type: 'resetEq' });
  }, [send, update]);

  const setReplayGainMode = useCallback(
    (mode: PlayerSnapshot['replayGainMode']) => {
      update((previous) => ({ ...previous, replayGainMode: mode }));
      send({ type: 'setReplayGainMode', value: mode });
    },
    [send, update],
  );

  const setPlaylistOpen = useCallback(
    (value: boolean) => {
      update((previous) => ({ ...previous, playlistOpen: value }));
      send({ type: 'setPlaylistOpen', value });
    },
    [send, update],
  );

  const setLibraryOpen = useCallback(
    (value: boolean) => {
      update((previous) => ({ ...previous, libraryOpen: value }));
      send({ type: 'setLibraryOpen', value });
    },
    [send, update],
  );

  const setVisualizerOpen = useCallback(
    (value: boolean) => {
      update((previous) => ({ ...previous, visualizerOpen: value }));
      send({ type: 'setVisualizerOpen', value });
    },
    [send, update],
  );

  const state = snapshot ?? EMPTY_SNAPSHOT;
  const currentSong =
    state.index >= 0 && state.index < state.queue.length ? state.queue[state.index] : null;

  return {
    queue: state.queue,
    index: state.index,
    currentSong,
    isPlaying: state.isPlaying,
    buffering: state.buffering,
    currentTime: state.currentTime,
    duration: state.duration,
    error: state.error,
    volume: state.volume,
    muted: state.muted,
    balance: state.balance,
    shuffle: state.shuffle,
    repeat: state.repeat,
    autoDj: state.autoDj,
    crossfadeSeconds: state.crossfadeSeconds,
    eqEnabled: state.eqEnabled,
    eqOpen: state.eqOpen,
    eqGains: state.eqGains,
    preamp: state.preamp,
    preset: state.preset,
    replayGainMode: state.replayGainMode,
    playlistOpen: state.playlistOpen,
    libraryOpen: state.libraryOpen,
    visualizerOpen: state.visualizerOpen,
    playSongs,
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
