import { useCallback, useEffect, useState } from 'react';
import { Heart, Star } from 'lucide-react';
import type { Album, Artist, MusicSource, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { errorMessage } from '../../lib/format';
import { AlbumCard, ArtistCard, EmptyState, ErrorState, LoadingState, TrackTable, ViewHeader, albumCoverSrc, artistCoverSrc } from './shared';

type FavoritesTab = 'songs' | 'albums' | 'artists';

interface FavoritesData {
  albums: Album[];
  artists: Artist[];
  songs: Song[];
}

interface FavoritesViewProps {
  api: MusicSource;
  player: PlayerControls;
  onOpenAlbum: (album: Album) => void;
  onOpenArtist: (artist: Artist) => void;
  onPlayAlbum: (album: Album) => void;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
  onAddToPlaylist?: (song: Song) => void;
}

export function FavoritesView({
  api,
  player,
  onOpenAlbum,
  onOpenArtist,
  onPlayAlbum,
  onOpenSettings,
  onToast,
  onAddToPlaylist,
}: FavoritesViewProps) {
  const [data, setData] = useState<FavoritesData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [tab, setTab] = useState<FavoritesTab>('songs');

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getStarred()
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setStatus('ready');
        setTab((current) => {
          if (current === 'songs' && result.songs.length > 0) return 'songs';
          if (current === 'albums' && result.albums.length > 0) return 'albums';
          if (current === 'artists' && result.artists.length > 0) return 'artists';
          if (result.songs.length > 0) return 'songs';
          if (result.albums.length > 0) return 'albums';
          if (result.artists.length > 0) return 'artists';
          return current;
        });
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(errorMessage(loadError));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [api, nonce]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  const toggleSongStar = async (song: Song) => {
    try {
      await api.setStar('song', song.id, false);
      setData((prev) => (prev ? { ...prev, songs: prev.songs.filter((item) => item.id !== song.id) } : prev));
      onToast(`Removed “${song.title}” from favorites.`);
    } catch (starError) {
      onToast(errorMessage(starError), 'error');
    }
  };

  const removeAlbumFavorite = async (album: Album) => {
    try {
      await api.setStar('album', album.id, false);
      setData((prev) => (prev ? { ...prev, albums: prev.albums.filter((item) => item.id !== album.id) } : prev));
      onToast(`Removed ${album.name} from favorites.`);
    } catch (starError) {
      onToast(errorMessage(starError), 'error');
    }
  };

  const removeArtistFavorite = async (artist: Artist) => {
    try {
      await api.setStar('artist', artist.id, false);
      setData((prev) => (prev ? { ...prev, artists: prev.artists.filter((item) => item.id !== artist.id) } : prev));
      onToast(`Removed ${artist.name} from favorites.`);
    } catch (starError) {
      onToast(errorMessage(starError), 'error');
    }
  };

  const addSong = (song: Song) => {
    player.addToQueue([song]);
    onToast(`Added “${song.title}” to the playlist.`);
  };

  const tabs: Array<{ key: FavoritesTab; label: string; count: number }> = data
    ? [
        { key: 'songs', label: 'TRACKS', count: data.songs.length },
        { key: 'albums', label: 'ALBUMS', count: data.albums.length },
        { key: 'artists', label: 'ARTISTS', count: data.artists.length },
      ]
    : [];

  return (
    <div className="view favorites-view">
      <ViewHeader
        eyebrow="LIBRARY // FAVORITES"
        title="Favorites"
        subtitle="The artists, albums, and tracks you starred in Navidrome."
      />

      {status === 'loading' && !data && <LoadingState />}

      {status === 'error' && !data && (
        <ErrorState message={error ?? 'Your favorites could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      )}

      {data && (
        <>
          {data.songs.length + data.albums.length + data.artists.length === 0 ? (
            <EmptyState
              icon={<Heart size={28} />}
              title="Nothing starred yet"
              text="Star albums or tracks in Navidrome, or use the star buttons in this app. Your favorites will show up here."
            />
          ) : (
            <>
              <div className="sub-tabs" role="tablist" aria-label="Favorites">
                {tabs.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.key}
                    className={`sub-tab${tab === item.key ? ' is-active' : ''}`}
                    onClick={() => setTab(item.key)}
                  >
                    {item.label}
                    <span>{item.count}</span>
                  </button>
                ))}
              </div>

              {tab === 'songs' &&
                (data.songs.length === 0 ? (
                  <div className="inline-empty">No favorite tracks yet.</div>
                ) : (
                  <TrackTable
                    songs={data.songs}
                    currentSongId={player.currentSong?.id}
                    isPlaying={player.isPlaying}
                    onPlay={(index) => player.playSongs(data.songs, index)}
                    onToggleStar={(song) => void toggleSongStar(song)}
                    onAdd={addSong}
                    onAddToPlaylist={onAddToPlaylist}
                    showArtist
                    showAlbum
                  />
                ))}

              {tab === 'albums' &&
                (data.albums.length === 0 ? (
                  <div className="inline-empty">No favorite albums yet.</div>
                ) : (
                  <div className="album-grid">
                    {data.albums.map((album) => (
                      <div className="fav-card-wrap" key={album.id}>
                        <AlbumCard
                          album={album}
                          coverSrc={albumCoverSrc(api, album, 400)}
                          onOpen={onOpenAlbum}
                          onPlay={onPlayAlbum}
                        />
                        <button
                          type="button"
                          className="fav-unstar-btn"
                          onClick={() => void removeAlbumFavorite(album)}
                          aria-label={`Remove album ${album.name} from favorites`}
                          title="Remove from favorites"
                        >
                          <Star size={14} fill="currentColor" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ))}

              {tab === 'artists' &&
                (data.artists.length === 0 ? (
                  <div className="inline-empty">No favorite artists yet.</div>
                ) : (
                  <div className="artist-grid">
                    {data.artists.map((artist) => (
                      <div className="fav-card-wrap" key={artist.id}>
                        <ArtistCard
                          artist={artist}
                          coverSrc={artistCoverSrc(api, artist, 360)}
                          onOpen={onOpenArtist}
                        />
                        <button
                          type="button"
                          className="fav-unstar-btn"
                          onClick={() => void removeArtistFavorite(artist)}
                          aria-label={`Remove artist ${artist.name} from favorites`}
                          title="Remove from favorites"
                        >
                          <Star size={14} fill="currentColor" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
