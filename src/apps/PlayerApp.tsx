import { useCallback, useEffect, useRef, useState } from 'react';
import type { ElectronBridge, PlayerCommand, PublicAuth, ServerInfo } from '../types';
import { DEFAULT_SERVER_URL, DEFAULT_USERNAME } from '../lib/config';
import { cn, errorMessage, shuffleCopy } from '../lib/format';
import { storeVisualizerMode, visualizerModeForKeyCode } from '../lib/visualizer';
import { useAuthSession } from '../hooks/useAuthSession';
import { usePlayer } from '../hooks/usePlayer';
import { usePlayerHost } from '../hooks/usePlayerHost';
import { useVisualizerFeed } from '../hooks/useVisualizerFeed';
import { useToast } from '../hooks/useToast';
import { TopBar } from '../components/TopBar';
import { ConnectModal, ConnectScreen } from '../components/Connect';
import { PlayerWindow } from '../components/PlayerWindow';
import { BootSplash } from '../components/StatusScreens';
import { ToastBanner } from '../components/ToastBanner';

export function PlayerApp({ bridge }: { bridge: ElectronBridge }) {
  const { auth, setAuth, serverInfo, setServerInfo, booting, client } = useAuthSession(bridge);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { toast, showToast } = useToast();
  const fallbackBusyRef = useRef(false);

  const sessionKey = auth ? auth.sessionId || `${auth.url}|${auth.username}` : '';
  const player = usePlayer(client, sessionKey);
  usePlayerHost(player, bridge, Boolean(auth));
  useVisualizerFeed(player, bridge, Boolean(auth) && player.visualizerOpen);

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
    setAuth(null);
    setServerInfo(null);
    setSettingsOpen(false);
    showToast('Disconnected. Saved login cleared.');
  }, [setAuth, setServerInfo, showToast]);

  const loadRandomMix = useCallback(
    async (announce = false) => {
      if (fallbackBusyRef.current) return;
      fallbackBusyRef.current = true;
      try {
        const songs = await client.getSongs(0, 150);
        if (!songs.length) {
          showToast('No tracks found in your library yet.', 'error');
          return;
        }
        const mix = shuffleCopy(songs);
        player.playSongs(mix, 0);
        if (announce) showToast(`Ejected the old queue. Loaded a fresh mix of ${mix.length} tracks.`);
      } catch (mixError) {
        showToast(errorMessage(mixError), 'error');
      } finally {
        fallbackBusyRef.current = false;
      }
    },
    [client, player, showToast],
  );

  const handlePlayPause = useCallback(() => {
    if (player.togglePlay()) return;
    void loadRandomMix();
  }, [loadRandomMix, player]);

  const handleNext = useCallback(() => {
    if (player.queue.length === 0) {
      void loadRandomMix();
      return;
    }
    player.playNext(false);
  }, [loadRandomMix, player]);

  const handleEject = useCallback(() => {
    if (fallbackBusyRef.current) return;
    fallbackBusyRef.current = true;
    void player
      .playFreshMix()
      .then((count) => {
        if (count > 0) showToast(`Ejected the old queue. Loaded a fresh mix of ${count} tracks.`);
        else showToast('No tracks found in your library yet.', 'error');
      })
      .catch((mixError) => {
        showToast(errorMessage(mixError), 'error');
      })
      .finally(() => {
        fallbackBusyRef.current = false;
      });
  }, [player, showToast]);

  /* Commands from the auxiliary windows. */
  const playerRef = useRef(player);
  playerRef.current = player;
  const authRef = useRef(auth);
  authRef.current = auth;
  const playPauseRef = useRef(handlePlayPause);
  playPauseRef.current = handlePlayPause;
  const nextRef = useRef(handleNext);
  nextRef.current = handleNext;
  const ejectRef = useRef(handleEject);
  ejectRef.current = handleEject;

  useEffect(() => {
    return bridge.onPlayerCommand((command: PlayerCommand) => {
      if (!authRef.current) return;
      const p = playerRef.current;
      switch (command.type) {
        case 'playSongs':
          p.playSongs(command.songs, command.startIndex ?? 0);
          break;
        case 'playAt':
          p.playAt(command.index);
          break;
        case 'addToQueue':
          p.addToQueue(command.songs);
          break;
        case 'randomizeQueue':
          p.randomizeQueue();
          break;
        case 'removeIndices':
          p.removeIndices(new Set(command.indices));
          break;
        case 'clearQueue':
          p.clearQueue();
          break;
        case 'togglePlay':
          p.togglePlay();
          break;
        case 'playPauseOrMix':
          playPauseRef.current();
          break;
        case 'pauseIfPlaying':
          if (p.isPlaying) p.togglePlay();
          break;
        case 'stop':
          p.stop();
          break;
        case 'playNext':
          p.playNext(Boolean(command.auto));
          break;
        case 'nextOrMix':
          nextRef.current();
          break;
        case 'ejectMix':
          ejectRef.current();
          break;
        case 'previous':
          p.previous();
          break;
        case 'seek':
          p.seek(command.seconds);
          break;
        case 'seekBy':
          p.seek(p.currentTime + command.delta);
          break;
        case 'setVolume':
          p.setVolume(command.value);
          break;
        case 'setBalance':
          p.setBalance(command.value);
          break;
        case 'toggleMute':
          p.toggleMute();
          break;
        case 'toggleShuffle':
          p.toggleShuffle();
          break;
        case 'setShuffle':
          p.setShuffle(command.value);
          break;
        case 'cycleRepeat':
          p.cycleRepeat();
          break;
        case 'setRepeat':
          p.setRepeat(command.value);
          break;
        case 'toggleAutoDj':
          p.toggleAutoDj();
          break;
        case 'cycleCrossfade':
          p.cycleCrossfade();
          break;
        case 'setEqEnabled':
          p.setEqEnabled(command.value);
          break;
        case 'toggleEq':
          p.toggleEq();
          break;
        case 'setEqOpen':
          p.setEqOpen(command.value);
          break;
        case 'setEqGain':
          p.setEqGain(command.bandIndex, command.value);
          break;
        case 'setPreamp':
          p.setPreamp(command.value);
          break;
        case 'applyPreset':
          p.applyPreset(command.name);
          break;
        case 'resetEq':
          p.resetEq();
          break;
        case 'setReplayGainMode':
          p.setReplayGainMode(command.value);
          break;
        case 'setPlaylistOpen':
          p.setPlaylistOpen(command.value);
          break;
        case 'setLibraryOpen':
          p.setLibraryOpen(command.value);
          break;
        case 'setVisualizerOpen':
          p.setVisualizerOpen(command.value);
          break;
        default:
          break;
      }
    });
  }, [bridge]);

  /* Classic WinAmp keyboard shortcuts. */
  useEffect(() => {
    if (!auth) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (settingsOpen) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.repeat) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      if (event.code === 'Space') {
        if (target?.closest('button, a, [role="button"], [role="option"], [role="tab"], [role="slider"]')) return;
        event.preventDefault();
        handlePlayPause();
        return;
      }
      if (event.code.startsWith('Arrow') && target?.closest('[role="slider"]')) return;

      const visualizerMode = visualizerModeForKeyCode(event.code);
      if (visualizerMode) {
        event.preventDefault();
        storeVisualizerMode(visualizerMode);
        return;
      }

      switch (event.code) {
        case 'KeyZ':
          event.preventDefault();
          player.previous();
          break;
        case 'KeyX':
          event.preventDefault();
          handlePlayPause();
          break;
        case 'KeyC':
          event.preventDefault();
          if (player.isPlaying) player.togglePlay();
          break;
        case 'KeyV':
          event.preventDefault();
          player.stop();
          break;
        case 'KeyB':
          event.preventDefault();
          handleNext();
          break;
        case 'ArrowLeft':
          if (player.currentSong) {
            event.preventDefault();
            player.seek(player.currentTime - 5);
          }
          break;
        case 'ArrowRight':
          if (player.currentSong) {
            event.preventDefault();
            player.seek(player.currentTime + 5);
          }
          break;
        case 'ArrowUp':
          event.preventDefault();
          player.setVolume(player.volume + 0.05);
          break;
        case 'ArrowDown':
          event.preventDefault();
          player.setVolume(player.volume - 0.05);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [auth, handleNext, handlePlayPause, player, settingsOpen]);

  return (
    <div className={cn('app-frame', auth ? 'player-compact-app' : 'connect-app')}>
      <audio ref={player.audioRef} crossOrigin="anonymous" preload="metadata" className="audio-engine" />
      <audio ref={player.secondaryAudioRef} crossOrigin="anonymous" preload="auto" className="audio-engine" />

      {!auth ? (
        <>
          <TopBar auth={null} serverInfo={null} onOpenSettings={() => undefined} />
          {booting ? (
            <BootSplash />
          ) : (
            <ConnectScreen
              initialUrl={DEFAULT_SERVER_URL}
              initialUsername={DEFAULT_USERNAME}
              onConnected={handleConnected}
            />
          )}
        </>
      ) : (
        <div className="solo-window">
          <PlayerWindow
            player={player}
            onOpenSettings={() => setSettingsOpen(true)}
            onPlayPause={handlePlayPause}
            onNext={handleNext}
            onEject={handleEject}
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
