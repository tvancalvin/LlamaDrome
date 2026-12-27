import { X } from 'lucide-react';
import type { ElectronBridge } from '../types';
import { formatCount } from '../lib/format';
import { useRemotePlayer } from '../hooks/useRemotePlayer';
import { useForwardedShortcuts } from '../hooks/useForwardedShortcuts';
import { useToast } from '../hooks/useToast';
import { LlamaLogo, TitleBar } from '../components/controls';
import { PlaylistView } from '../components/library/PlaylistView';
import { ToastBanner } from '../components/ToastBanner';

export function PlaylistApp({ bridge }: { bridge: ElectronBridge }) {
  const player = useRemotePlayer(bridge);
  const { toast, showToast } = useToast();

  useForwardedShortcuts(bridge, player, true);

  const countLabel = player.queue.length > 0 ? formatCount(player.queue.length, 'track') : 'Empty';

  return (
    <div className="solo-window">
      <section className="window playlist-window" aria-label="Playlist">
        <TitleBar
          icon={<LlamaLogo size={18} />}
          title="LLAMADROME PLAYLIST"
          subtitle={
            <span className="titlebar-status tone-playing">
              <span className="led is-on" aria-hidden="true" />
              {countLabel.toUpperCase()}
            </span>
          }
          actions={
            <button
              type="button"
              className="win-close-btn"
              onClick={() => bridge.windowControl('close')}
              aria-label="Close playlist"
              title="Close playlist"
            >
              <X size={14} />
            </button>
          }
        />
        <div className="playlist-solo-body">
          <PlaylistView
            player={player}
            onBrowseLibrary={() => {
              player.setLibraryOpen(true);
              bridge.focusWindow('library');
            }}
            onToast={showToast}
          />
        </div>
      </section>
      <ToastBanner toast={toast} />
    </div>
  );
}
