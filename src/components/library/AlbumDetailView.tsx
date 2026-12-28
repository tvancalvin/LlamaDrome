import { useCallback, useEffect, useState } from 'react';
import { Play, Plus, Shuffle, Star } from 'lucide-react';
import type { AlbumDetail, MusicSource, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, errorMessage, formatCount, formatLongDuration, shuffleCopy } from '../../lib/format';
import { CoverImage } from '../CoverImage';
import { BackButton, ErrorState, LoadingState, TrackTable } from './shared';

interface AlbumDetailViewProps {
  api: MusicSource;
  albumId: string;
  player: PlayerControls;
  onBack: () => void;
  onOpenArtist: (artistId: string) => void;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
  onAddToPlaylist?: (song: Song) => void;
}

export function AlbumDetailView({
  api,
  albumId,
  player,
  onBack,
  onOpenArtist,
  onOpenSettings,
  onToast,
  onAddToPlaylist,
}: AlbumDetailViewProps) {
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [starBusy, setStarBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getAlbum(albumId)
      .then((detail) => {
        if (cancelled) return;
        setAlbum(detail);
        setStatus('ready');
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(errorMessage(loadError));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [api, albumId, nonce]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  const playAll = () => {
    if (!album || !album.songs.length) return;
    player.playSongs(album.songs, 0);
  };

  const shuffleAll = () => {
    if (!album || !album.songs.length) return;
    player.playSongs(shuffleCopy(album.songs), 0);
    onToast(`Shuffling ${album.name}.`);
  };

  const addAll = () => {
    if (!album) return;
    const count = player.addToQueue(album.songs);
    if (count > 0) onToast(`Added ${formatCount(count, 'track')} to the playlist.`);
  };

  const toggleAlbumStar = async () => {
    if (!album || starBusy) return;
    const nextStarred = !album.starred;
    setStarBusy(true);
    setAlbum((prev) => (prev ? { ...prev, starred: nextStarred } : prev));
    try {
      await api.setStar('album', album.id, nextStarred);
      onToast(nextStarred ? `Added ${album.name} to favorites.` : `Removed ${album.name} from favorites.`);
    } catch (starError) {
      setAlbum((prev) => (prev ? { ...prev, starred: !nextStarred } : prev));
      onToast(errorMessage(starError), 'error');
    } finally {
      setStarBusy(false);
    }
  };

  const toggleSongStar = async (song: Song, index: number) => {
    if (!album) return;
    const nextStarred = !song.starred;
    setAlbum((prev) =>
      prev
        ? {
            ...prev,
            songs: prev.songs.map((item, i) => (i === index ? { ...item, starred: nextStarred } : item)),
          }
        : prev,
    );
    try {
      await api.setStar('song', song.id, nextStarred);
    } catch (starError) {
      setAlbum((prev) =>
        prev
          ? {
              ...prev,
              songs: prev.songs.map((item, i) => (i === index ? { ...item, starred: !nextStarred } : item)),
            }
          : prev,
      );
      onToast(errorMessage(starError), 'error');
    }
  };

  const addSong = (song: Song) => {
    player.addToQueue([song]);
    onToast(`Added “${song.title}” to the playlist.`);
  };

  if (status === 'loading' && !album) {
    return (
      <div className="view">
        <BackButton onClick={onBack} />
        <LoadingState />
      </div>
    );
  }

  if (status === 'error' && !album) {
    return (
      <div className="view">
        <BackButton onClick={onBack} />
        <ErrorState message={error ?? 'This album could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      </div>
    );
  }

  if (!album) return null;

  const coverSrc = api.getCoverUrl(album.coverArt || album.id, 600);
  const totalDuration = album.duration || album.songs.reduce((sum, song) => sum + song.duration, 0);
  const metaParts = [
    album.year ? String(album.year) : null,
    formatCount(album.songs.length, 'track'),
    totalDuration > 0 ? formatLongDuration(totalDuration) : null,
    album.genre ? album.genre : null,
  ].filter(Boolean);

  return (
    <div className="view detail-view">
      <BackButton onClick={onBack} />

      <section className="detail-hero album-hero">
        <div className="detail-cover album-detail-cover">
          <CoverImage src={coverSrc} alt={album.name} seed={album.id || album.name} loading="eager" />
        </div>

        <div className="detail-info">
          <div className="eyebrow">ALBUM{album.genre ? ` // ${album.genre.toUpperCase()}` : ''}</div>
          <h1 className="detail-title">{album.name}</h1>
          {album.artistId ? (
            <button type="button" className="detail-artist-link" onClick={() => onOpenArtist(album.artistId!)}>
              {album.artist}
              <span aria-hidden="true"> →</span>
            </button>
          ) : (
            <p className="detail-artist-static">{album.artist}</p>
          )}
          <p className="detail-meta">{metaParts.join(' · ')}</p>

          <div className="detail-actions">
            <button type="button" className="btn primary" onClick={playAll} disabled={album.songs.length === 0}>
              <Play size={15} fill="currentColor" aria-hidden="true" /> PLAY ALBUM
            </button>
            <button type="button" className="btn" onClick={shuffleAll} disabled={album.songs.length === 0}>
              <Shuffle size={15} aria-hidden="true" /> SHUFFLE
            </button>
            <button type="button" className="btn" onClick={addAll} disabled={album.songs.length === 0}>
              <Plus size={16} aria-hidden="true" /> ADD TO PLAYLIST
            </button>
            <button
              type="button"
              className={cn('btn icon-only star-toggle', album.starred && 'is-on')}
              onClick={() => void toggleAlbumStar()}
              aria-pressed={album.starred}
              aria-label={album.starred ? 'Remove album from favorites' : 'Add album to favorites'}
              title={album.starred ? 'Remove from favorites' : 'Add to favorites'}
              disabled={starBusy}
            >
              <Star size={17} fill={album.starred ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="detail-section">
        {album.songs.length === 0 ? (
          <div className="inline-empty">This album has no playable tracks in Navidrome.</div>
        ) : (
          <TrackTable
            songs={album.songs}
            currentSongId={player.currentSong?.id}
            isPlaying={player.isPlaying}
            onPlay={(index) => player.playSongs(album.songs, index)}
            onToggleStar={(song, index) => void toggleSongStar(song, index)}
            onAdd={addSong}
            onAddToPlaylist={onAddToPlaylist}
            trackNumbers
          />
        )}
      </section>
    </div>
  );
}
