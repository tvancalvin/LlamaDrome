import { useCallback, useEffect, useRef, useState } from 'react';
import { Disc3, Play, RefreshCw, Shuffle } from 'lucide-react';
import type { Album, HomeData, MusicSource } from '../../types';
import { errorMessage, formatCount, getGreeting } from '../../lib/format';
import { CoverImage } from '../CoverImage';
import { AlbumCard, ErrorState, SectionHeader, albumCoverSrc } from './shared';

interface HomeViewProps {
  api: MusicSource;
  username: string;
  onOpenAlbum: (album: Album) => void;
  onPlayAlbum: (album: Album, shuffle?: boolean) => void;
  onOpenGenre: (genre: string) => void;
  onOpenAlbums: () => void;
  onShuffleMix: () => void;
  onOpenSettings: () => void;
}

function HomeSkeleton() {
  return (
    <div className="home-skeleton" aria-hidden="true">
      <div className="skeleton skeleton-hero" />
      <div className="skeleton-heading" />
      <div className="skeleton-rail">
        {Array.from({ length: 5 }).map((_, i) => (
          <div className="skeleton-card" key={i}>
            <div className="skeleton skeleton-cover" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line short" />
          </div>
        ))}
      </div>
      <div className="skeleton-heading" />
      <div className="skeleton-rail">
        {Array.from({ length: 5 }).map((_, i) => (
          <div className="skeleton-card" key={i}>
            <div className="skeleton skeleton-cover" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line short" />
          </div>
        ))}
      </div>
    </div>
  );
}

interface AlbumRailProps {
  title: string;
  meta?: string;
  albums: Album[];
  api: MusicSource;
  onOpenAlbum: (album: Album) => void;
  onPlayAlbum: (album: Album, shuffle?: boolean) => void;
  actionLabel?: string;
  onAction?: () => void;
}

function AlbumRail({ title, meta, albums, api, onOpenAlbum, onPlayAlbum, actionLabel, onAction }: AlbumRailProps) {
  if (!albums.length) return null;
  return (
    <section className="home-section">
      <SectionHeader title={title} meta={meta} actionLabel={actionLabel} onAction={onAction} />
      <div className="card-rail">
        {albums.map((album, i) => (
          <AlbumCard
            key={`${album.id}-${i}`}
            album={album}
            coverSrc={albumCoverSrc(api, album, 360)}
            onOpen={onOpenAlbum}
            onPlay={(item) => onPlayAlbum(item)}
          />
        ))}
      </div>
    </section>
  );
}

export function HomeView({
  api,
  username,
  onOpenAlbum,
  onPlayAlbum,
  onOpenGenre,
  onOpenAlbums,
  onShuffleMix,
  onOpenSettings,
}: HomeViewProps) {
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getHome()
      .then((result) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setData(result);
      })
      .catch((loadError) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled && requestIdRef.current === requestId) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, refreshNonce]);

  const retry = useCallback(() => setRefreshNonce((value) => value + 1), []);

  if (loading && !data) return <HomeSkeleton />;
  if (error && !data) {
    return <ErrorState message={error} onRetry={retry} onOpenSettings={onOpenSettings} />;
  }
  if (!data) return null;

  const hasAnyMusic =
    data.newest.length > 0 || data.recent.length > 0 || data.frequent.length > 0 || data.random.length > 0;

  if (!hasAnyMusic) {
    return (
      <div className="view home-view">
        <div className="state-block empty-state">
          <div className="state-icon">
            <Disc3 size={28} />
          </div>
          <h3>Your library is empty</h3>
          <p>Add music to Navidrome and run a library scan. Then refresh this page.</p>
          <div className="state-actions">
            <button type="button" className="btn primary" onClick={retry}>
              <RefreshCw size={15} /> REFRESH
            </button>
            <button type="button" className="btn" onClick={onOpenSettings}>
              SERVER SETTINGS
            </button>
          </div>
        </div>
      </div>
    );
  }

  const randomPool = data.random.length ? data.random : data.newest;
  const playRandom = () => {
    if (!randomPool.length) return;
    const pick = randomPool[Math.floor(Math.random() * randomPool.length)];
    onPlayAlbum(pick);
  };
  const heroStack = data.newest.slice(0, 3);
  const visibleGenres = data.genres.slice(0, 9);
  const stats = data.stats;
  const statItems = [
    { label: 'TRACKS', value: formatCount(stats.songs, 'track') },
    { label: 'ALBUMS', value: formatCount(stats.albums, 'album') },
    { label: 'ARTISTS', value: formatCount(stats.artists, 'artist') },
  ];

  return (
    <div className="view home-view">
      <section className="home-hero">
        <div className="hero-grid-lines" aria-hidden="true" />
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="led is-on" aria-hidden="true" />
            {getGreeting().toUpperCase()}
            {username ? `, ${username.toUpperCase()}` : ''}
          </div>
          <h1>
            Your library is
            <br />
            <span>plugged in.</span>
          </h1>
          <p className="hero-text">
            {statItems.map((item) => item.value).join(' · ')} ready to play from your Navidrome server.
          </p>
          <div className="hero-actions">
            <button type="button" className="btn primary hero-btn" onClick={playRandom}>
              <Play size={16} fill="currentColor" aria-hidden="true" /> PLAY RANDOM ALBUM
            </button>
            <button type="button" className="btn hero-btn" onClick={onShuffleMix}>
              <Shuffle size={16} aria-hidden="true" /> SHUFFLE A MIX
            </button>
          </div>
          <div className="hero-stats">
            {statItems.map((item) => (
              <div className="hero-stat" key={item.label}>
                <span className="hero-stat-label">{item.label}</span>
                <span className="hero-stat-value">{item.value}</span>
              </div>
            ))}
          </div>
        </div>

        {heroStack.length > 0 && (
          <div className="hero-stack" aria-hidden="true">
            {heroStack.map((album, i) => (
              <div className={`hero-stack-card card-${i}`} key={`${album.id}-${i}`}>
                <CoverImage
                  src={albumCoverSrc(api, album, 500)}
                  alt={album.name}
                  seed={album.id || album.name}
                  loading="eager"
                />
              </div>
            ))}
            <div className="hero-stack-glow" />
          </div>
        )}
      </section>

      {visibleGenres.length > 0 && (
        <div className="genre-strip" aria-label="Genres">
          <span className="genre-strip-label">BROWSE BY FEEL</span>
          <div className="genre-chips">
            {visibleGenres.map((genre) => (
              <button
                type="button"
                className="genre-chip"
                key={genre.value}
                onClick={() => onOpenGenre(genre.value)}
              >
                {genre.value}
                <span>{genre.songCount}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <AlbumRail
        title="Recently added"
        meta={data.newest.length ? `${data.newest.length} fresh in your library` : undefined}
        albums={data.newest}
        api={api}
        onOpenAlbum={onOpenAlbum}
        onPlayAlbum={onPlayAlbum}
        actionLabel="ALL ALBUMS"
        onAction={onOpenAlbums}
      />

      <AlbumRail
        title="Jump back in"
        meta={data.recent.length ? 'Recently played on your server' : undefined}
        albums={data.recent}
        api={api}
        onOpenAlbum={onOpenAlbum}
        onPlayAlbum={onPlayAlbum}
      />

      <AlbumRail
        title="Most played"
        meta={data.frequent.length ? 'Your heavy rotation' : undefined}
        albums={data.frequent}
        api={api}
        onOpenAlbum={onOpenAlbum}
        onPlayAlbum={onPlayAlbum}
      />

      <AlbumRail
        title="Lost in rotation"
        meta="A few records picked at random"
        albums={data.random}
        api={api}
        onOpenAlbum={onOpenAlbum}
        onPlayAlbum={onPlayAlbum}
      />

      <AlbumRail
        title="Favorites"
        meta={data.starred.length ? 'Starred albums from Navidrome' : undefined}
        albums={data.starred}
        api={api}
        onOpenAlbum={onOpenAlbum}
        onPlayAlbum={onPlayAlbum}
      />
    </div>
  );
}
