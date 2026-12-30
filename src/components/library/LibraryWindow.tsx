import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  Home,
  ListMusic,
  Music,
  Radio,
  Search,
  Server,
  Sparkles,
  Tags,
  Users,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type {
  Album,
  Artist,
  MusicSource,
  Playlist,
  PublicAuth,
  SearchResults,
  ServerInfo,
  Song,
} from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, errorMessage, formatCount, serverLabelFromUrl, shuffleCopy } from '../../lib/format';
import { LlamaLogo, TitleBar } from '../controls';
import { HomeView } from './HomeView';
import { AlbumsView, GenreAlbumsView } from './AlbumsView';
import { ArtistsView } from './ArtistsView';
import { ArtistDetailView } from './ArtistDetailView';
import { AlbumDetailView } from './AlbumDetailView';
import { SongsView } from './SongsView';
import { FavoritesView } from './FavoritesView';
import { GenresView } from './GenresView';
import { RadioView } from './RadioView';
import { PlaylistsView } from './PlaylistsView';
import { PlaylistDetailView } from './PlaylistDetailView';
import { PlaylistPicker } from './PlaylistPicker';
import { SmartViewsView } from './SmartViewsView';
import { SearchView } from './SearchView';

type ToastTone = 'info' | 'error' | 'success';
type ToastFn = (message: string, tone?: ToastTone) => void;

type RootKind = 'home' | 'albums' | 'artists' | 'songs' | 'favorites' | 'playlists' | 'smart' | 'genres' | 'radio';

type LibraryView =
  | { kind: RootKind }
  | { kind: 'album'; id: string }
  | { kind: 'artist'; id: string }
  | { kind: 'genre'; name: string }
  | { kind: 'playlist'; id: string };

const NAV_ITEMS: Array<{ kind: RootKind; label: string; icon: ReactNode }> = [
  { kind: 'home', label: 'Home', icon: <Home size={17} /> },
  { kind: 'albums', label: 'Albums', icon: <Disc3 size={17} /> },
  { kind: 'artists', label: 'Artists', icon: <Users size={17} /> },
  { kind: 'songs', label: 'Tracks', icon: <Music size={17} /> },
  { kind: 'favorites', label: 'Favorites', icon: <Heart size={17} /> },
  { kind: 'playlists', label: 'Playlists', icon: <ListMusic size={17} /> },
  { kind: 'smart', label: 'Smart Views', icon: <Sparkles size={17} /> },
  { kind: 'radio', label: 'Radio', icon: <Radio size={17} /> },
  { kind: 'genres', label: 'Genres', icon: <Tags size={17} /> },
];

function viewKey(view: LibraryView): string {
  if (view.kind === 'album' || view.kind === 'artist' || view.kind === 'playlist') {
    return `${view.kind}:${view.id}`;
  }
  if (view.kind === 'genre') return `genre:${view.name}`;
  return view.kind;
}

interface LibraryWindowProps {
  api: MusicSource;
  auth: PublicAuth;
  serverInfo: ServerInfo | null;
  player: PlayerControls;
  onOpenSettings: () => void;
  onToast: ToastFn;
  albumRequest?: { id: string; nonce: number } | null;
}

export function LibraryWindow({
  api,
  auth,
  serverInfo,
  player,
  onOpenSettings,
  onToast,
  albumRequest,
}: LibraryWindowProps) {
  const [viewStack, setViewStack] = useState<LibraryView[]>([{ kind: 'home' }]);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNonce, setSearchNonce] = useState(0);
  const [playlistsNonce, setPlaylistsNonce] = useState(0);
  const [playlistPickerSongs, setPlaylistPickerSongs] = useState<Song[] | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const view = viewStack[viewStack.length - 1];
  const trimmedQuery = query.trim();
  const serverLabel = serverLabelFromUrl(auth.url);
  const activeKey = viewKey(view);

  /* Debounced search across artists, albums and tracks. */
  useEffect(() => {
    if (!trimmedQuery) {
      setSearchResults(null);
      setSearchLoading(false);
      setSearchError(null);
      return undefined;
    }
    let cancelled = false;
    setSearchLoading(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      api
        .search(trimmedQuery)
        .then((result) => {
          if (cancelled) return;
          setSearchResults(result);
          setSearchLoading(false);
        })
        .catch((loadError) => {
          if (cancelled) return;
          setSearchResults(null);
          setSearchError(errorMessage(loadError));
          setSearchLoading(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, trimmedQuery, searchNonce]);

  /* Scroll the content pane to the top when the page or search changes. */
  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeKey, trimmedQuery, searchNonce]);

  const clearSearch = useCallback(() => {
    setQuery('');
    setSearchResults(null);
    setSearchError(null);
  }, []);

  const openRoot = useCallback(
    (kind: RootKind) => {
      clearSearch();
      setViewStack([{ kind }]);
    },
    [clearSearch],
  );

  const pushView = useCallback(
    (next: LibraryView) => {
      clearSearch();
      setViewStack((stack) => [...stack, next]);
    },
    [clearSearch],
  );

  const goBack = useCallback(() => {
    setViewStack((stack) => (stack.length > 1 ? stack.slice(0, -1) : [{ kind: 'home' }]));
  }, []);

  /* Open an album asked for by another window, such as the Visualizer song pane. */
  useEffect(() => {
    if (!albumRequest?.id) return;
    clearSearch();
    setViewStack((stack) => {
      const top = stack[stack.length - 1];
      if (top.kind === 'album' && top.id === albumRequest.id) return stack;
      return [...stack, { kind: 'album', id: albumRequest.id }];
    });
  }, [albumRequest, clearSearch]);

  const openAlbum = useCallback(
    (album: Album) => {
      pushView({ kind: 'album', id: album.id });
    },
    [pushView],
  );

  const openArtist = useCallback(
    (artist: Artist) => {
      pushView({ kind: 'artist', id: artist.id });
    },
    [pushView],
  );

  const openArtistById = useCallback(
    (artistId: string) => {
      pushView({ kind: 'artist', id: artistId });
    },
    [pushView],
  );

  const openGenre = useCallback(
    (genre: string) => {
      pushView({ kind: 'genre', name: genre });
    },
    [pushView],
  );

  const openPlaylist = useCallback(
    (playlist: Playlist) => {
      pushView({ kind: 'playlist', id: playlist.id });
    },
    [pushView],
  );

  const openPlaylistPicker = useCallback((song: Song) => {
    setPlaylistPickerSongs([song]);
  }, []);

  const playAlbum = useCallback(
    async (album: Album, shuffle = false) => {
      try {
        const full = await api.getAlbum(album.id);
        if (!full.songs.length) {
          onToast(`“${full.name}” has no playable tracks.`, 'error');
          return;
        }
        player.playSongs(shuffle ? shuffleCopy(full.songs) : full.songs, 0);
        onToast(
          shuffle
            ? `Shuffling “${full.name}” — ${formatCount(full.songs.length, 'track')}.`
            : `Playing “${full.name}” — ${formatCount(full.songs.length, 'track')}.`,
          'success',
        );
      } catch (playError) {
        onToast(errorMessage(playError), 'error');
      }
    },
    [api, onToast, player],
  );

  const shuffleMix = useCallback(async () => {
    try {
      const list = await api.getSongs(0, 150);
      if (!list.length) {
        onToast('There are no tracks to shuffle yet.', 'error');
        return;
      }
      const mix = shuffleCopy(list);
      player.playSongs(mix, 0);
      onToast(`Shuffled ${formatCount(mix.length, 'track')} into the playlist.`, 'success');
    } catch (mixError) {
      onToast(errorMessage(mixError), 'error');
    }
  }, [api, onToast, player]);

  const addSong = useCallback(
    (song: Song) => {
      player.addToQueue([song]);
      onToast(`Added “${song.title}” to the playlist.`);
    },
    [onToast, player],
  );

  const toggleSearchStar = useCallback(
    async (song: Song) => {
      const nextStarred = !song.starred;
      setSearchResults((prev) =>
        prev
          ? { ...prev, songs: prev.songs.map((item) => (item.id === song.id ? { ...item, starred: nextStarred } : item)) }
          : prev,
      );
      try {
        await api.setStar('song', song.id, nextStarred);
      } catch (starError) {
        setSearchResults((prev) =>
          prev
            ? { ...prev, songs: prev.songs.map((item) => (item.id === song.id ? { ...item, starred: !nextStarred } : item)) }
            : prev,
        );
        onToast(errorMessage(starError), 'error');
      }
    },
    [api, onToast],
  );

  const searchSubtitle = useMemo(() => {
    if (!trimmedQuery) return null;
    if (searchLoading) return null;
    return `Search results for “${trimmedQuery}”`;
  }, [searchLoading, trimmedQuery]);

  const renderRoot = () => {
    switch (view.kind) {
      case 'home':
        return (
          <HomeView
            api={api}
            username={auth.username}
            onOpenAlbum={openAlbum}
            onPlayAlbum={(album, shuffle) => void playAlbum(album, shuffle)}
            onOpenGenre={openGenre}
            onOpenAlbums={() => openRoot('albums')}
            onShuffleMix={() => void shuffleMix()}
            onOpenSettings={onOpenSettings}
          />
        );
      case 'albums':
        return (
          <AlbumsView
            api={api}
            onOpenAlbum={openAlbum}
            onPlayAlbum={(album) => void playAlbum(album)}
            onOpenSettings={onOpenSettings}
          />
        );
      case 'artists':
        return <ArtistsView api={api} onOpenArtist={openArtist} onOpenSettings={onOpenSettings} />;
      case 'songs':
        return (
          <SongsView
            api={api}
            player={player}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
            onAddToPlaylist={openPlaylistPicker}
          />
        );
      case 'favorites':
        return (
          <FavoritesView
            api={api}
            player={player}
            onOpenAlbum={openAlbum}
            onOpenArtist={openArtist}
            onPlayAlbum={(album) => void playAlbum(album)}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
            onAddToPlaylist={openPlaylistPicker}
          />
        );
      case 'playlists':
        return (
          <PlaylistsView
            api={api}
            username={auth.username}
            refreshKey={playlistsNonce}
            onOpenPlaylist={openPlaylist}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
          />
        );
      case 'smart':
        return (
          <SmartViewsView
            api={api}
            player={player}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
            onAddToPlaylist={openPlaylistPicker}
          />
        );
      case 'genres':
        return <GenresView api={api} onOpenGenre={openGenre} onOpenSettings={onOpenSettings} />;
      case 'radio':
        return <RadioView api={api} player={player} onOpenSettings={onOpenSettings} onToast={onToast} />;
      default:
        return null;
    }
  };

  const renderView = () => {
    if (trimmedQuery) {
      return (
        <SearchView
          api={api}
          query={trimmedQuery}
          results={searchResults}
          loading={searchLoading}
          error={searchError}
          onRetry={() => setSearchNonce((value) => value + 1)}
          player={player}
          onOpenAlbum={openAlbum}
          onOpenArtist={openArtist}
          onPlayAlbum={(album) => void playAlbum(album)}
          onToggleStar={(song) => void toggleSearchStar(song)}
          onAdd={addSong}
          onAddToPlaylist={openPlaylistPicker}
          onOpenSettings={onOpenSettings}
        />
      );
    }

    switch (view.kind) {
      case 'album':
        return (
          <AlbumDetailView
            api={api}
            albumId={view.id}
            player={player}
            onBack={goBack}
            onOpenArtist={openArtistById}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
            onAddToPlaylist={openPlaylistPicker}
          />
        );
      case 'artist':
        return (
          <ArtistDetailView
            api={api}
            artistId={view.id}
            player={player}
            onBack={goBack}
            onOpenAlbum={openAlbum}
            onPlayAlbum={(album) => void playAlbum(album)}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
          />
        );
      case 'genre':
        return (
          <GenreAlbumsView
            api={api}
            genre={view.name}
            onBack={goBack}
            onOpenAlbum={openAlbum}
            onPlayAlbum={(album) => void playAlbum(album)}
            onOpenSettings={onOpenSettings}
          />
        );
      case 'playlist':
        return (
          <PlaylistDetailView
            api={api}
            playlistId={view.id}
            refreshKey={playlistsNonce}
            player={player}
            onBack={goBack}
            onDeleted={() => setViewStack([{ kind: 'playlists' }])}
            onOpenSettings={onOpenSettings}
            onAddToPlaylist={openPlaylistPicker}
            onToast={onToast}
          />
        );
      default:
        return renderRoot();
    }
  };

  return (
    <section className="window library-window" aria-label="Library">
      <TitleBar
        icon={<LlamaLogo size={18} />}
        title="LLAMADROME LIBRARY"
      />

      <div className="library-tabs">
        <div className="library-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search artists, albums, tracks…"
            aria-label="Search your library"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => {
                clearSearch();
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="library-body">
        <aside className="library-sidebar" aria-label="Library sections">
          <nav className="library-nav">
            {NAV_ITEMS.map((item) => {
              const active =
                !trimmedQuery &&
                (view.kind === item.kind || (item.kind === 'playlists' && view.kind === 'playlist'));
              return (
                <button
                  key={item.kind}
                  type="button"
                  className={cn('nav-item', active && 'is-active')}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => openRoot(item.kind)}
                >
                  <span className="nav-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="server-card">
            <div className="server-card-head">
              <span className="led is-on" aria-hidden="true" />
              <span>{(serverInfo?.type ?? 'NAVIDROME').toUpperCase()}</span>
              {serverInfo?.serverVersion && <span>v{serverInfo.serverVersion.split(' ')[0]}</span>}
            </div>
            <div className="server-card-url" title={auth.url}>
              {serverLabel}
            </div>
            <div className="server-card-user">
              Signed in as <strong>{auth.username}</strong>
            </div>
            <button type="button" className="btn small full-width" onClick={onOpenSettings}>
              <Server size={14} aria-hidden="true" /> SERVER SETTINGS
            </button>
          </div>
        </aside>

        <div
          ref={contentRef}
          className="library-content"
          aria-label={searchSubtitle ?? undefined}
        >
          {renderView()}
        </div>
      </div>

      {playlistPickerSongs && (
        <PlaylistPicker
          api={api}
          songs={playlistPickerSongs}
          onClose={() => setPlaylistPickerSongs(null)}
          onChanged={() => setPlaylistsNonce((value) => value + 1)}
          onToast={onToast}
        />
      )}
    </section>
  );
}
