import { useEffect, useRef } from 'react';
import type { ElectronBridge, PlayerSnapshot } from '../types';
import type { PlayerController } from './usePlayer';

/* Send player state from the main player window to the other app windows. */
export function usePlayerHost(player: PlayerController, bridge: ElectronBridge, enabled: boolean) {
  const fullSentRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      fullSentRef.current = false;
      return;
    }
    const snapshot: PlayerSnapshot = {
      queue: player.queue,
      index: player.index,
      isPlaying: player.isPlaying,
      buffering: player.buffering,
      currentTime: player.currentTime,
      duration: player.duration,
      error: player.error,
      volume: player.volume,
      muted: player.muted,
      balance: player.balance,
      shuffle: player.shuffle,
      repeat: player.repeat,
      eqEnabled: player.eqEnabled,
      eqOpen: player.eqOpen,
      eqGains: player.eqGains,
      preamp: player.preamp,
      preset: player.preset,
      replayGainMode: player.replayGainMode,
      playlistOpen: player.playlistOpen,
      libraryOpen: player.libraryOpen,
      visualizerOpen: player.visualizerOpen,
      autoDj: player.autoDj,
      crossfadeSeconds: player.crossfadeSeconds,
    };
    fullSentRef.current = true;
    bridge.publishPlayerState({ kind: 'full', state: snapshot });
  }, [
    enabled,
    bridge,
    player.queue,
    player.index,
    player.isPlaying,
    player.buffering,
    player.error,
    player.volume,
    player.muted,
    player.balance,
    player.shuffle,
    player.repeat,
    player.eqEnabled,
    player.eqOpen,
    player.eqGains,
    player.preamp,
    player.preset,
    player.replayGainMode,
    player.playlistOpen,
    player.libraryOpen,
    player.visualizerOpen,
    player.autoDj,
    player.crossfadeSeconds,
  ]);

  useEffect(() => {
    if (!enabled || !fullSentRef.current) return;
    bridge.publishPlayerState({
      kind: 'time',
      currentTime: player.currentTime,
      duration: player.duration,
    });
  }, [enabled, bridge, player.currentTime, player.duration]);
}
