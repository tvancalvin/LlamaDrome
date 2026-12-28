import type { ElectronBridge } from '../types';
import { useRemotePlayer } from '../hooks/useRemotePlayer';
import { useForwardedShortcuts } from '../hooks/useForwardedShortcuts';
import { VisualizerWindow } from '../components/VisualizerWindow';

export function VisualizerApp({ bridge }: { bridge: ElectronBridge }) {
  const player = useRemotePlayer(bridge);
  useForwardedShortcuts(bridge, player, true);

  return <VisualizerWindow bridge={bridge} player={player} />;
}
