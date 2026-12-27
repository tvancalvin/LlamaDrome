import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import type { Artist, MusicSource } from '../../types';
import { errorMessage, formatCount } from '../../lib/format';
import { ArtistCard, EmptyState, ErrorState, ViewHeader, artistCoverSrc } from './shared';

interface ArtistsViewProps {
  api: MusicSource;
  onOpenArtist: (artist: Artist) => void;
  onOpenSettings: () => void;
}

function ArtistGridSkeleton() {
  return (
    <div className="artist-grid" aria-hidden="true">
      {Array.from({ length: 10 }).map((_, i) => (
        <div className="artist-skeleton" key={i}>
          <div className="skeleton skeleton-artist" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      ))}
    </div>
  );
}

export function ArtistsView({ api, onOpenArtist, onOpenSettings }: ArtistsViewProps) {
  const [artists, setArtists] = useState<Artist[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getArtists()
      .then((list) => {
        if (cancelled) return;
        setArtists(list);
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
    <div className="view artists-view">
      <ViewHeader
        eyebrow="LIBRARY // ARTISTS"
        title="Artists"
        subtitle={status === 'ready' ? formatCount(artists.length, 'artist') : 'Everyone in your collection'}
      />

      {status === 'loading' && <ArtistGridSkeleton />}
      {status === 'error' && (
        <ErrorState message={error ?? 'The artists could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      )}
      {status === 'ready' && artists.length === 0 && (
        <EmptyState
          icon={<Users size={28} />}
          title="No artists found"
          text="Navidrome has not indexed any artists for this account yet."
          action={
            <button type="button" className="btn" onClick={retry}>
              <RefreshCw size={15} /> REFRESH
            </button>
          }
        />
      )}
      {status === 'ready' && artists.length > 0 && (
        <div className="artist-grid">
          {artists.map((artist) => (
            <ArtistCard
              key={artist.id}
              artist={artist}
              coverSrc={artistCoverSrc(api, artist, 360)}
              onOpen={onOpenArtist}
            />
          ))}
        </div>
      )}
    </div>
  );
}
