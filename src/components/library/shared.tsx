import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ListPlus,
  Play,
  Plus,
  RotateCcw,
  Server,
  Star,
  X,
} from 'lucide-react';
import type { Album, Artist, MusicSource, Song } from '../../types';
import { cn, formatCount, formatTime, pad2 } from '../../lib/format';
import { CoverImage } from '../CoverImage';

export function albumCoverSrc(api: MusicSource, album: Album, size = 400): string | undefined {
  return api.getCoverUrl(album.coverArt || album.id, size);
}

export function artistCoverSrc(api: MusicSource, artist: Artist, size = 360): string | undefined {
  return api.getCoverUrl(artist.coverArt, size);
}

/* ------------------------------------------------------------------ */
/* Status blocks                                                       */
/* ------------------------------------------------------------------ */

export function LoadingState({ label = 'LOADING FROM NAVIDROME…' }: { label?: string }) {
  return (
    <div className="state-block loading-state" role="status" aria-live="polite">
      <div className="loading-bars" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
      <span className="state-eyebrow">{label}</span>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  onOpenSettings,
}: {
  message: string;
  onRetry?: () => void;
  onOpenSettings?: () => void;
}) {
  return (
    <div className="state-block error-state" role="alert">
      <div className="state-icon error-icon">
        <AlertTriangle size={26} />
      </div>
      <h3>Could not load the library</h3>
      <p>{message}</p>
      <div className="state-actions">
        {onRetry && (
          <button type="button" className="btn primary" onClick={onRetry}>
            <RotateCcw size={15} /> TRY AGAIN
          </button>
        )}
        {onOpenSettings && (
          <button type="button" className="btn" onClick={onOpenSettings}>
            <Server size={15} /> SERVER SETTINGS
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon?: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="state-block empty-state">
      {icon && <div className="state-icon">{icon}</div>}
      <h3>{title}</h3>
      <p>{text}</p>
      {action && <div className="state-actions">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Headers                                                             */
/* ------------------------------------------------------------------ */

export function ViewHeader({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="view-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="view-title">{title}</h1>
        {subtitle && <p className="view-subtitle">{subtitle}</p>}
      </div>
      {children && <div className="view-header-actions">{children}</div>}
    </div>
  );
}

export function SectionHeader({
  title,
  meta,
  actionLabel,
  onAction,
}: {
  title: string;
  meta?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="section-header">
      <div className="section-header-title">
        <h2>{title}</h2>
        {meta && <span>{meta}</span>}
      </div>
      {actionLabel && onAction && (
        <button type="button" className="text-btn" onClick={onAction}>
          {actionLabel} <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}

export function BackButton({ onClick, label = 'BACK' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="back-btn" onClick={onClick}>
      <ArrowLeft size={15} aria-hidden="true" /> {label}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

export function AlbumCard({
  album,
  coverSrc,
  onOpen,
  onPlay,
  subtitle,
}: {
  album: Album;
  coverSrc?: string;
  onOpen: (album: Album) => void;
  onPlay: (album: Album) => void;
  subtitle?: string;
}) {
  return (
    <article className="album-card">
      <div className="album-cover-wrap">
        <button
          type="button"
          className="album-cover-btn"
          onClick={() => onOpen(album)}
          aria-label={`Open album ${album.name} by ${album.artist}`}
        >
          <CoverImage src={coverSrc} alt={album.name} seed={album.id || album.name} />
        </button>
        <button
          type="button"
          className="cover-play-btn"
          onClick={() => onPlay(album)}
          aria-label={`Play album ${album.name}`}
          title={`Play ${album.name}`}
        >
          <Play size={17} fill="currentColor" aria-hidden="true" />
        </button>
        {album.starred && (
          <span className="cover-fav-badge" title="In your favorites" aria-label="In your favorites">
            <Star size={12} fill="currentColor" aria-hidden="true" />
          </span>
        )}
      </div>
      <button type="button" className="album-meta" onClick={() => onOpen(album)}>
        <span className="album-name" title={album.name}>
          {album.name}
        </span>
        <span className="album-artist" title={album.artist}>
          {subtitle ?? album.artist}
          {album.year ? <span className="album-year"> · {album.year}</span> : null}
        </span>
      </button>
    </article>
  );
}

export function ArtistCard({
  artist,
  coverSrc,
  onOpen,
}: {
  artist: Artist;
  coverSrc?: string;
  onOpen: (artist: Artist) => void;
}) {
  return (
    <button
      type="button"
      className="artist-card"
      onClick={() => onOpen(artist)}
      aria-label={`Open artist ${artist.name}`}
    >
      <div className="artist-cover-wrap">
        <CoverImage src={coverSrc} alt={artist.name} seed={artist.id || artist.name} />
      </div>
      <span className="artist-name">{artist.name}</span>
      <span className="artist-meta">{formatCount(artist.albumCount, 'album')}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Track table                                                         */
/* ------------------------------------------------------------------ */

interface TrackTableProps {
  songs: Song[];
  currentSongId?: string;
  isPlaying?: boolean;
  onPlay: (index: number) => void;
  onToggleStar?: (song: Song, index: number) => void;
  onAdd?: (song: Song) => void;
  onAddToPlaylist?: (song: Song, index: number) => void;
  onRemove?: (song: Song, index: number) => void;
  showArtist?: boolean;
  showAlbum?: boolean;
  trackNumbers?: boolean;
  startNumber?: number;
}

export function TrackTable({
  songs,
  currentSongId,
  isPlaying = false,
  onPlay,
  onToggleStar,
  onAdd,
  onAddToPlaylist,
  onRemove,
  showArtist = false,
  showAlbum = false,
  trackNumbers = false,
  startNumber = 0,
}: TrackTableProps) {
  const actionCount = [onToggleStar, onAdd, onAddToPlaylist, onRemove].filter(Boolean).length;
  const hasActions = actionCount > 0;
  const columns = [
    '38px',
    'minmax(0, 1.7fr)',
    showArtist ? 'minmax(0, 1fr)' : null,
    showAlbum ? 'minmax(0, 1.2fr)' : null,
    '56px',
    hasActions ? `${actionCount * 29 + 4}px` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const style = { '--track-cols': columns } as CSSProperties;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPlay(index);
    }
  };

  const stop = (event: MouseEvent) => event.stopPropagation();

  return (
    <div className="track-table" style={style}>
      <div className="track-head" aria-hidden="true">
        <span className="col-num">#</span>
        <span>TITLE</span>
        {showArtist && <span className="col-artist">ARTIST</span>}
        {showAlbum && <span className="col-album">ALBUM</span>}
        <span className="col-duration">TIME</span>
        {hasActions && <span className="col-actions" />}
      </div>

      <div className="track-body">
        {songs.map((song, index) => {
          const isCurrent = Boolean(currentSongId && song.id === currentSongId);
          const displayNumber = trackNumbers ? song.track ?? index + 1 : startNumber + index + 1;
          return (
            <div
              key={`${song.id}-${index}`}
              className={cn('track-row', isCurrent && 'is-current', isCurrent && isPlaying && 'is-playing')}
              role="button"
              tabIndex={0}
              aria-label={`Play ${song.title} by ${song.artist}`}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={() => onPlay(index)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              <div className="track-num col-num">
                <span className="num-text">{trackNumbers ? pad2(displayNumber) : pad2(displayNumber)}</span>
                {isCurrent ? (
                  <span className={cn('eq-bars', isPlaying && 'is-animated')} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <Play className="num-play" size={13} fill="currentColor" aria-hidden="true" />
                )}
              </div>

              <div className="track-main">
                <span className="track-title">{song.title}</span>
                {song.starred && !onToggleStar && <Star size={11} fill="currentColor" className="track-inline-star" aria-label="Starred" />}
              </div>

              {showArtist && <div className="track-artist col-artist">{song.artist}</div>}
              {showAlbum && <div className="track-album col-album">{song.album}</div>}
              <div className="track-duration col-duration">{formatTime(song.duration)}</div>

              {hasActions && (
                <div className="track-actions col-actions">
                  {onToggleStar && (
                    <button
                      type="button"
                      className={cn('track-action-btn star-btn', song.starred && 'is-on')}
                      onClick={(event) => {
                        stop(event);
                        onToggleStar(song, index);
                      }}
                      aria-label={song.starred ? `Remove ${song.title} from favorites` : `Add ${song.title} to favorites`}
                      aria-pressed={song.starred}
                      title={song.starred ? 'Remove from favorites' : 'Add to favorites'}
                    >
                      <Star size={14} fill={song.starred ? 'currentColor' : 'none'} aria-hidden="true" />
                    </button>
                  )}
                  {onAdd && (
                    <button
                      type="button"
                      className="track-action-btn add-btn"
                      onClick={(event) => {
                        stop(event);
                        onAdd(song);
                      }}
                      aria-label={`Add ${song.title} to playlist`}
                      title="Add to playlist"
                    >
                      <Plus size={16} aria-hidden="true" />
                    </button>
                  )}
                  {onAddToPlaylist && (
                    <button
                      type="button"
                      className="track-action-btn playlist-btn"
                      onClick={(event) => {
                        stop(event);
                        onAddToPlaylist(song, index);
                      }}
                      aria-label={`Add ${song.title} to a Navidrome playlist`}
                      title="Add to Navidrome playlist"
                    >
                      <ListPlus size={15} aria-hidden="true" />
                    </button>
                  )}
                  {onRemove && (
                    <button
                      type="button"
                      className="track-action-btn remove-btn"
                      onClick={(event) => {
                        stop(event);
                        onRemove(song, index);
                      }}
                      aria-label={`Remove ${song.title} from this playlist`}
                      title="Remove from playlist"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
