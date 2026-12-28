import { useEffect } from 'react';
import type { WindowRole } from './types';
import { UnsupportedScreen } from './components/StatusScreens';
import { PlayerApp } from './apps/PlayerApp';
import { LibraryApp } from './apps/LibraryApp';
import { PlaylistApp } from './apps/PlaylistApp';
import { EqualizerApp } from './apps/EqualizerApp';
import { VisualizerApp } from './apps/VisualizerApp';

const ROLE_TITLES: Record<WindowRole, string> = {
  player: 'LlamaDrome - Player',
  library: 'LlamaDrome - Library',
  playlist: 'LlamaDrome - Playlist',
  equalizer: 'LlamaDrome - Equalizer',
  visualizer: 'LlamaDrome - Visualizer',
};

function currentRole(): WindowRole {
  const view = new URLSearchParams(window.location.search).get('view');
  if (view === 'library' || view === 'playlist' || view === 'equalizer' || view === 'visualizer') return view;
  return 'player';
}

export default function App() {
  const role = currentRole();
  useEffect(() => {
    document.title = ROLE_TITLES[role];
  }, [role]);
  const bridge = window.winamp;
  if (!bridge) return <UnsupportedScreen />;
  switch (role) {
    case 'library':
      return <LibraryApp bridge={bridge} />;
    case 'playlist':
      return <PlaylistApp bridge={bridge} />;
    case 'equalizer':
      return <EqualizerApp bridge={bridge} />;
    case 'visualizer':
      return <VisualizerApp bridge={bridge} />;
    default:
      return <PlayerApp bridge={bridge} />;
  }
}
