import { useCallback, useEffect, useState } from 'react';
import { Music, RefreshCw } from 'lucide-react';
import type { MusicSource, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { errorMessage, formatCount } from '../../lib/format';
import { EmptyState, ErrorState, LoadingState, TrackTable, ViewHeader } from './shared';

const PAGE_SIZE = 100;

interface SongsViewProps {
  api: MusicSource;
  player: PlayerControls;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
  onAddToPlaylist?: (song: Song) => void;
}

export function SongsView({ api, player, onOpenSettings, onToast, onAddToPlaylist }: SongsViewProps) {
  const [songs, setSongs] = useState<Song[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setSongs([]);
    setError(null);
    setMoreError(null);
    setHasMore(false);
    api
      .getSongs(0, PAGE_SIZE)
      .then((list) => {
        if (cancelled) return;
        setSongs(list);
        setHasMore(list.length === PAGE_SIZE);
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
  }, [api, nonce]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const list = await api.getSongs(songs.length, PAGE_SIZE);
      setSongs((prev) => [...prev, ...list]);
      setHasMore(list.length === PAGE_SIZE);
    } catch (loadError) {
      setMoreError(errorMessage(loadError));
    } finally {
      setLoadingMore(false);
    }
  }, [api, hasMore, loadingMore, songs.length]);

  const toggleStar = async (song: Song, index: number) => {
    const nextStarred = !song.starred;
    setSongs((prev) => prev.map((item, i) => (i === index ? { ...item, starred: nextStarred } : item)));
    try {
      await api.setStar('song', song.id, nextStarred);
    } catch (starError) {
      setSongs((prev) => prev.map((item, i) => (i === index ? { ...item, starred: !nextStarred } : item)));
      onToast(errorMessage(starError), 'error');
    }
  };

  const addSong = (song: Song) => {
    player.addToQueue([song]);
    onToast(`Added “${song.title}” to the playlist.`);
  };

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  return (
    <div className="view songs-view">
      <ViewHeader
        eyebrow="LIBRARY // TRACKS"
        title="All tracks"
        subtitle={
          status === 'ready'
            ? `${formatCount(songs.length, 'track')} loaded${hasMore ? ' · more available' : ' from your server'}`
            : 'Every track in your Navidrome library'
        }
      />

      {status === 'loading' && <LoadingState />}

      {status === 'error' && (
        <ErrorState message={error ?? 'The tracks could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      )}

      {status === 'ready' && songs.length === 0 && (
        <EmptyState
          icon={<Music size={28} />}
          title="No tracks found"
          text="Navidrome did not return any tracks for this account yet."
          action={
            <button type="button" className="btn" onClick={retry}>
              <RefreshCw size={15} /> REFRESH
            </button>
          }
        />
      )}

      {status === 'ready' && songs.length > 0 && (
        <>
          <TrackTable
            songs={songs}
            currentSongId={player.currentSong?.id}
            isPlaying={player.isPlaying}
            onPlay={(index) => player.playSongs(songs, index)}
            onToggleStar={(song, index) => void toggleStar(song, index)}
            onAdd={addSong}
            onAddToPlaylist={onAddToPlaylist}
            showArtist
            showAlbum
          />

          {moreError && (
            <div className="load-more-error" role="alert">
              <span>{moreError}</span>
              <button type="button" className="text-btn" onClick={() => void loadMore()}>
                TRY AGAIN
              </button>
            </div>
          )}

          {hasMore && (
            <div className="load-more-row">
              <button type="button" className="btn" onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? 'LOADING…' : 'LOAD MORE TRACKS'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
