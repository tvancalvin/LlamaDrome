import { useEffect, useRef } from 'react';
import type { ElectronBridge } from '../types';
import type { PlayerControls } from './usePlayer';

/* Let the classic keyboard shortcuts work from the library, playlist and equalizer windows too. */
export function useForwardedShortcuts(bridge: ElectronBridge, player: PlayerControls, enabled: boolean) {
  const playerRef = useRef(player);
  playerRef.current = player;

  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.repeat) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      if (event.code === 'Space') {
        if (target?.closest('button, a, [role="button"], [role="option"], [role="tab"], [role="slider"]')) return;
        event.preventDefault();
        bridge.sendPlayerCommand({ type: 'playPauseOrMix' });
        return;
      }
      if (event.code.startsWith('Arrow') && target?.closest('[role="slider"]')) return;

      switch (event.code) {
        case 'KeyZ':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'previous' });
          break;
        case 'KeyX':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'playPauseOrMix' });
          break;
        case 'KeyC':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'pauseIfPlaying' });
          break;
        case 'KeyV':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'stop' });
          break;
        case 'KeyB':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'nextOrMix' });
          break;
        case 'ArrowLeft':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'seekBy', delta: -5 });
          break;
        case 'ArrowRight':
          event.preventDefault();
          bridge.sendPlayerCommand({ type: 'seekBy', delta: 5 });
          break;
        case 'ArrowUp': {
          event.preventDefault();
          const next = Math.min(1, Math.max(0, playerRef.current.volume + 0.05));
          playerRef.current.setVolume(next);
          break;
        }
        case 'ArrowDown': {
          event.preventDefault();
          const next = Math.min(1, Math.max(0, playerRef.current.volume - 0.05));
          playerRef.current.setVolume(next);
          break;
        }
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bridge, enabled]);
}
