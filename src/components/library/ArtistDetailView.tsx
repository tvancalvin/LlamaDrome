import { useCallback, useEffect, useState } from 'react';
import { Disc3, Play, Plus, Shuffle, Star } from 'lucide-react';
import type { Album, ArtistDetail, MusicSource, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, errorMessage, formatCount, formatLongDuration, shuffleCopy } from '../../lib/format';
import { CoverImage } from '../CoverImage';
import {
  AlbumCard,
  BackButton,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  albumCoverSrc,
} from './shared';

interface ArtistDetailViewProps {
  api: MusicSource;
  artistId: string;
  player: PlayerControls;
  onBack: () => void;
  onOpenAlbum: (album: Album) => void;
  onPlayAlbum: (album: Album) => void;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

export function ArtistDetailView({
  api,
  artistId,
  player,
  onBack,
  onOpenAlbum,
  onPlayAlbum,
  onOpenSettings,
  onToast,
}: ArtistDetailViewProps) {
  const [artist, setArtist] = useState<ArtistDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [busyAction, setBusyAction] = useState<'play' | 'shuffle' | 'add' | null>(null);
  const [starBusy, setStarBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getArtist(artistId)
      .then((detail) => {
        if (cancelled) return;
        setArtist(detail);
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
  }, [api, artistId, nonce]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  /* Fetch albums four at a time so a large discography does not flood the server. */
  const collectSongs = async (detail: ArtistDetail): Promise<{ songs: Song[]; failed: number }> => {
    const buckets: Song[][] = detail.albums.map(() => []);
    let next = 0;
    let failed = 0;
    const worker = async () => {
      while (next < detail.albums.length) {
        const slot = next;
        next += 1;
        try {
          const full = await api.getAlbum(detail.albums[slot].id);
          buckets[slot] = full.songs;
        } catch {
          failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, detail.albums.length) }, () => worker()));
    return { songs: buckets.flat(), failed };
  };

  const runAction = async (kind: 'play' | 'shuffle' | 'add') => {
    if (!artist || busyAction) return;
    setBusyAction(kind);
    try {
      const { songs, failed } = await collectSongs(artist);
      if (!songs.length) {
        onToast(
          failed > 0
            ? `No playable tracks: ${formatCount(failed, 'album')} could not be loaded.`
            : 'No playable tracks were found for this artist.',
          'error',
        );
        return;
      }
      const warning = failed > 0 ? ` ${formatCount(failed, 'album')} could not be loaded.` : '';
      const tone = failed > 0 ? 'error' : 'info';
      if (kind === 'add') {
        const count = player.addToQueue(songs);
        onToast(`Added ${formatCount(count, 'track')} to the playlist.${warning}`, tone);
      } else {
        const list = kind === 'shuffle' ? shuffleCopy(songs) : songs;
        player.playSongs(list, 0);
        onToast(`${kind === 'shuffle' ? `Shuffling ${artist.name}.` : `Playing ${artist.name}.`}${warning}`, tone);
      }
    } catch (actionError) {
      onToast(errorMessage(actionError), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const toggleArtistStar = async () => {
    if (!artist || starBusy) return;
    const nextStarred = !artist.starred;
    setStarBusy(true);
    setArtist((prev) => (prev ? { ...prev, starred: nextStarred } : prev));
    try {
      await api.setStar('artist', artist.id, nextStarred);
      onToast(nextStarred ? `Added ${artist.name} to favorites.` : `Removed ${artist.name} from favorites.`);
    } catch (starError) {
      setArtist((prev) => (prev ? { ...prev, starred: !nextStarred } : prev));
      onToast(errorMessage(starError), 'error');
    } finally {
      setStarBusy(false);
    }
  };

  if (status === 'loading' && !artist) {
    return (
      <div className="view">
        <BackButton onClick={onBack} />
        <LoadingState />
      </div>
    );
  }

  if (status === 'error' && !artist) {
    return (
      <div className="view">
        <BackButton onClick={onBack} />
        <ErrorState message={error ?? 'This artist could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      </div>
    );
  }

  if (!artist) return null;

  const totalDuration = artist.albums.reduce((sum, album) => sum + album.duration, 0);

  return (
    <div className="view detail-view">
      <BackButton onClick={onBack} />

      <section className="detail-hero artist-hero">
        <div className="detail-cover artist-detail-cover">
          <CoverImage
            src={api.getCoverUrl(artist.coverArt, 500)}
            alt={artist.name}
            seed={artist.id || artist.name}
            loading="eager"
          />
        </div>

        <div className="detail-info">
          <div className="eyebrow">ARTIST</div>
          <h1 className="detail-title">{artist.name}</h1>
          <p className="detail-meta">
            {formatCount(artist.albumCount || artist.albums.length, 'album')}
            {artist.albums.length > 0 ? ` · ${artist.albums.length} in this view` : ''}
            {totalDuration > 0 ? ` · ${formatLongDuration(totalDuration)}` : ''}
          </p>

          <div className="detail-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => void runAction('play')}
              disabled={busyAction !== null || artist.albums.length === 0}
            >
              <Play size={15} fill="currentColor" aria-hidden="true" />
              {busyAction === 'play' ? 'LOADING…' : 'PLAY ALL'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void runAction('shuffle')}
              disabled={busyAction !== null || artist.albums.length === 0}
            >
              <Shuffle size={15} aria-hidden="true" />
              {busyAction === 'shuffle' ? 'LOADING…' : 'SHUFFLE'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void runAction('add')}
              disabled={busyAction !== null || artist.albums.length === 0}
            >
              <Plus size={16} aria-hidden="true" />
              {busyAction === 'add' ? 'ADDING…' : 'ADD TO PLAYLIST'}
            </button>
            <button
              type="button"
              className={cn('btn icon-only star-toggle', artist.starred && 'is-on')}
              onClick={() => void toggleArtistStar()}
              aria-pressed={artist.starred}
              aria-label={artist.starred ? 'Remove artist from favorites' : 'Add artist to favorites'}
              title={artist.starred ? 'Remove from favorites' : 'Add to favorites'}
              disabled={starBusy}
            >
              <Star size={17} fill={artist.starred ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <section className="detail-section">
        <SectionHeader
          title="Discography"
          meta={artist.albums.length ? formatCount(artist.albums.length, 'album') : undefined}
        />
        {artist.albums.length === 0 ? (
          <EmptyState
            icon={<Disc3 size={28} />}
            title="No albums listed"
            text="Navidrome did not return any albums for this artist."
          />
        ) : (
          <div className="album-grid">
            {artist.albums.map((album) => (
              <AlbumCard
                key={album.id}
                album={album}
                coverSrc={albumCoverSrc(api, album, 400)}
                onOpen={onOpenAlbum}
                onPlay={onPlayAlbum}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
