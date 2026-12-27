import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Tags } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Genre, MusicSource } from '../../types';
import { errorMessage, fallbackPalette, formatCount } from '../../lib/format';
import { EmptyState, ErrorState, LoadingState, ViewHeader } from './shared';

interface GenresViewProps {
  api: MusicSource;
  onOpenGenre: (genre: string) => void;
  onOpenSettings: () => void;
}

export function GenresView({ api, onOpenGenre, onOpenSettings }: GenresViewProps) {
  const [genres, setGenres] = useState<Genre[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getGenres()
      .then((list) => {
        if (cancelled) return;
        setGenres([...list].sort((a, b) => b.songCount - a.songCount || a.value.localeCompare(b.value)));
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

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  return (
    <div className="view genres-view">
      <ViewHeader
        eyebrow="LIBRARY // GENRES"
        title="Genres"
        subtitle={status === 'ready' ? `${formatCount(genres.length, 'genre')} in your collection` : 'Pick a mood and dig in'}
      />

      {status === 'loading' && <LoadingState />}
      {status === 'error' && (
        <ErrorState message={error ?? 'The genres could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      )}
      {status === 'ready' && genres.length === 0 && (
        <EmptyState
          icon={<Tags size={28} />}
          title="No genres found"
          text="Navidrome has not tagged any genres in your library yet."
          action={
            <button type="button" className="btn" onClick={retry}>
              <RefreshCw size={15} /> REFRESH
            </button>
          }
        />
      )}
      {status === 'ready' && genres.length > 0 && (
        <div className="genre-grid">
          {genres.map((genre) => {
            const palette = fallbackPalette(genre.value);
            const style = {
              '--genre-from': palette.from,
              '--genre-to': palette.to,
              '--genre-accent': palette.accent,
            } as CSSProperties;
            return (
              <button
                type="button"
                key={genre.value}
                className="genre-tile"
                style={style}
                onClick={() => onOpenGenre(genre.value)}
                aria-label={`Open ${genre.value} albums`}
              >
                <span className="genre-tile-letter" aria-hidden="true">
                  {genre.value.slice(0, 1).toUpperCase()}
                </span>
                <span className="genre-tile-name">{genre.value}</span>
                <span className="genre-tile-meta">
                  {formatCount(genre.songCount, 'track')} · {formatCount(genre.albumCount, 'album')}
                </span>
                <span className="genre-tile-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
