import { useCallback, useEffect, useState } from 'react';
import { Disc3, RefreshCw } from 'lucide-react';
import type { Album, AlbumSort, MusicSource } from '../../types';
import { errorMessage, formatCount } from '../../lib/format';
import {
  AlbumCard,
  BackButton,
  EmptyState,
  ErrorState,
  LoadingState,
  ViewHeader,
  albumCoverSrc,
} from './shared';

const PAGE_SIZE = 100;

const SORTS: Array<{ value: AlbumSort; label: string }> = [
  { value: 'newest', label: 'RECENTLY ADDED' },
  { value: 'alphabeticalByName', label: 'A–Z' },
  { value: 'alphabeticalByArtist', label: 'BY ARTIST' },
  { value: 'frequent', label: 'MOST PLAYED' },
  { value: 'random', label: 'SHUFFLED' },
];

function AlbumGridSkeleton() {
  return (
    <div className="album-grid" aria-hidden="true">
      {Array.from({ length: 10 }).map((_, i) => (
        <div className="skeleton-card" key={i}>
          <div className="skeleton skeleton-cover" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      ))}
    </div>
  );
}

interface AlbumsViewProps {
  api: MusicSource;
  onOpenAlbum: (album: Album) => void;
  onPlayAlbum: (album: Album) => void;
  onOpenSettings: () => void;
}

export function AlbumsView({ api, onOpenAlbum, onPlayAlbum, onOpenSettings }: AlbumsViewProps) {
  const [sort, setSort] = useState<AlbumSort>('newest');
  const [albums, setAlbums] = useState<Album[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setAlbums([]);
    setError(null);
    setMoreError(null);
    setHasMore(false);
    api
      .getAlbums(sort, 0, PAGE_SIZE)
      .then((list) => {
        if (cancelled) return;
        setAlbums(list);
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
  }, [api, sort, refreshNonce]);

  const retry = useCallback(() => setRefreshNonce((value) => value + 1), []);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const list = await api.getAlbums(sort, albums.length, PAGE_SIZE);
      setAlbums((prev) => [...prev, ...list]);
      setHasMore(list.length === PAGE_SIZE);
    } catch (loadError) {
      setMoreError(errorMessage(loadError));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="view albums-view">
      <ViewHeader
        eyebrow="LIBRARY // ALBUMS"
        title="Albums"
        subtitle={
          status === 'ready'
            ? `${formatCount(albums.length, 'album')}${hasMore ? ' loaded' : ' in your collection'}`
            : 'Browse your collection'
        }
      />

      <div className="toolbar-row">
        <div className="sort-chips" role="group" aria-label="Sort albums">
          {SORTS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`sort-chip${sort === option.value ? ' is-active' : ''}`}
              aria-pressed={sort === option.value}
              onClick={() => setSort(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {status === 'loading' && <AlbumGridSkeleton />}

      {status === 'error' && (
        <ErrorState message={error ?? 'The albums could not be loaded.'} onRetry={retry} onOpenSettings={onOpenSettings} />
      )}

      {status === 'ready' && albums.length === 0 && (
        <EmptyState
          icon={<Disc3 size={28} />}
          title="No albums found"
          text="Navidrome did not return any albums for this account yet."
          action={
            <button type="button" className="btn" onClick={retry}>
              <RefreshCw size={15} /> REFRESH
            </button>
          }
        />
      )}

      {status === 'ready' && albums.length > 0 && (
        <>
          <div className="album-grid">
            {albums.map((album) => (
              <AlbumCard
                key={album.id}
                album={album}
                coverSrc={albumCoverSrc(api, album, 400)}
                onOpen={onOpenAlbum}
                onPlay={onPlayAlbum}
              />
            ))}
          </div>

          {moreError && (
            <div className="load-more-error" role="alert">
              <span>{moreError}</span>
              <button type="button" className="text-btn" onClick={loadMore}>
                TRY AGAIN
              </button>
            </div>
          )}

          {hasMore && (
            <div className="load-more-row">
              <button type="button" className="btn" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'LOADING…' : 'LOAD MORE ALBUMS'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface GenreAlbumsViewProps {
  api: MusicSource;
  genre: string;
  onBack: () => void;
  onOpenAlbum: (album: Album) => void;
  onPlayAlbum: (album: Album) => void;
  onOpenSettings: () => void;
}

export function GenreAlbumsView({
  api,
  genre,
  onBack,
  onOpenAlbum,
  onPlayAlbum,
  onOpenSettings,
}: GenreAlbumsViewProps) {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setAlbums([]);
    setError(null);
    setHasMore(false);
    api
      .getAlbumsByGenre(genre, 0, PAGE_SIZE)
      .then((list) => {
        if (cancelled) return;
        setAlbums(list);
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
  }, [api, genre, refreshNonce]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const list = await api.getAlbumsByGenre(genre, albums.length, PAGE_SIZE);
      setAlbums((prev) => [...prev, ...list]);
      setHasMore(list.length === PAGE_SIZE);
    } catch {
      setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="view albums-view">
      <BackButton onClick={onBack} label="BACK" />
      <ViewHeader
        eyebrow="GENRE"
        title={genre}
        subtitle={status === 'ready' ? formatCount(albums.length, 'album') : 'Albums in this genre'}
      />

      {status === 'loading' && <LoadingState />}
      {status === 'error' && (
        <ErrorState
          message={error ?? 'The albums could not be loaded.'}
          onRetry={() => setRefreshNonce((value) => value + 1)}
          onOpenSettings={onOpenSettings}
        />
      )}
      {status === 'ready' && albums.length === 0 && (
        <EmptyState icon={<Disc3 size={28} />} title="No albums here" text="Navidrome has no albums tagged with this genre." />
      )}
      {status === 'ready' && albums.length > 0 && (
        <>
          <div className="album-grid">
            {albums.map((album) => (
              <AlbumCard
                key={album.id}
                album={album}
                coverSrc={albumCoverSrc(api, album, 400)}
                onOpen={onOpenAlbum}
                onPlay={onPlayAlbum}
              />
            ))}
          </div>
          {hasMore && (
            <div className="load-more-row">
              <button type="button" className="btn" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'LOADING…' : 'LOAD MORE ALBUMS'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
