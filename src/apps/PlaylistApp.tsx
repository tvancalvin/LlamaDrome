import { X } from 'lucide-react';
import type { ElectronBridge } from '../types';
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

  return (
    <div className="solo-window">
      <section className="window playlist-window" aria-label="Playlist">
        <TitleBar
          icon={<LlamaLogo size={18} />}
          title="LLAMADROME PLAYLIST"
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
