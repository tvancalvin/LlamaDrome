import type { ElectronBridge } from '../types';
import { useRemotePlayer } from '../hooks/useRemotePlayer';
import { useForwardedShortcuts } from '../hooks/useForwardedShortcuts';
import { EqualizerWindow } from '../components/EqualizerWindow';

export function EqualizerApp({ bridge }: { bridge: ElectronBridge }) {
  const player = useRemotePlayer(bridge);
  useForwardedShortcuts(bridge, player, true);

  return (
    <div className="solo-window">
      <EqualizerWindow player={player} />
    </div>
  );
}
