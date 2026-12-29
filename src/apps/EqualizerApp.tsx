import type { ElectronBridge } from '../types';
import { useRemotePlayer } from '../hooks/useRemotePlayer';
import { useForwardedShortcuts } from '../hooks/useForwardedShortcuts';
import { useWindowLock } from '../hooks/useWindowLock';
import { EqualizerWindow } from '../components/EqualizerWindow';

export function EqualizerApp({ bridge }: { bridge: ElectronBridge }) {
  const player = useRemotePlayer(bridge);
  const { locked: windowLocked, toggle: toggleWindowLock, seamBelow: windowSeamBelow } = useWindowLock(bridge);
  useForwardedShortcuts(bridge, player, true);

  return (
    <div className="solo-window">
      <EqualizerWindow
        player={player}
        windowLocked={windowLocked}
        windowSeamBelow={windowSeamBelow}
        onToggleWindowLock={toggleWindowLock}
      />
    </div>
  );
}
