import { useCallback, useEffect, useRef, useState } from 'react';
import type { ElectronBridge, PublicAuth, ServerInfo } from '../types';
import { useAuthSession } from '../hooks/useAuthSession';
import { useRemotePlayer } from '../hooks/useRemotePlayer';
import { useForwardedShortcuts } from '../hooks/useForwardedShortcuts';
import { useToast } from '../hooks/useToast';
import { TopBar } from '../components/TopBar';
import { ConnectModal } from '../components/Connect';
import { LibraryWindow } from '../components/library/LibraryWindow';
import { BootSplash } from '../components/StatusScreens';
import { ToastBanner } from '../components/ToastBanner';

export function LibraryApp({ bridge }: { bridge: ElectronBridge }) {
  const { auth, setAuth, serverInfo, setServerInfo, booting, client } = useAuthSession(bridge);
  const player = useRemotePlayer(bridge);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [albumRequest, setAlbumRequest] = useState<{ id: string; nonce: number } | null>(null);
  const albumNonceRef = useRef(0);
  const { toast, showToast } = useToast();

  /* Another window can ask the Library to show an album, even while this window loads. */
  useEffect(() => {
    const requestAlbum = (albumId: string | null) => {
      if (!albumId) return;
      albumNonceRef.current += 1;
      setAlbumRequest({ id: albumId, nonce: albumNonceRef.current });
    };
    requestAlbum(bridge.takePendingAlbum());
    return bridge.onOpenAlbum((albumId) => requestAlbum(albumId));
  }, [bridge]);

  useForwardedShortcuts(bridge, player, Boolean(auth) && !settingsOpen);

  const sessionKey = auth ? auth.sessionId || `${auth.url}|${auth.username}` : '';

  const handleConnected = useCallback(
    ({ auth: nextAuth, info }: { auth: PublicAuth; info: ServerInfo }) => {
      setAuth(nextAuth);
      setServerInfo(info);
      setSettingsOpen(false);
      const version = info.serverVersion ? ` ${info.serverVersion.split(' ')[0]}` : '';
      showToast(`Connected to ${info.type || 'Navidrome'}${version}.`, 'success');
    },
    [setAuth, setServerInfo, showToast],
  );

  const handleDisconnected = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  return (
    <div className="app-frame library-app">
      <TopBar auth={auth} serverInfo={serverInfo} onOpenSettings={() => setSettingsOpen(true)} />
      {booting || !auth ? (
        <BootSplash />
      ) : (
        <div className="library-solo-wrap">
          <LibraryWindow
            key={sessionKey}
            api={client}
            auth={auth}
            serverInfo={serverInfo}
            player={player}
            onOpenSettings={() => setSettingsOpen(true)}
            onToast={showToast}
            albumRequest={albumRequest}
          />
        </div>
      )}

      {auth && settingsOpen && (
        <ConnectModal
          open={settingsOpen}
          auth={auth}
          serverInfo={serverInfo}
          onClose={() => setSettingsOpen(false)}
          onConnected={handleConnected}
          onDisconnected={handleDisconnected}
        />
      )}

      <ToastBanner toast={toast} />
    </div>
  );
}
