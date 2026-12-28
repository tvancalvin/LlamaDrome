import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ListMusic, Pencil, Play, Plus, RefreshCw, Search, Shuffle, Trash2 } from 'lucide-react';
import type { MusicSource, PlaylistDetail, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, errorMessage, formatCount, formatLongDuration, formatTime, shuffleCopy } from '../../lib/format';
import {
  BackButton,
  EmptyState,
  ErrorState,
  LoadingState,
  TrackTable,
} from './shared';
import { LibraryDialog, PlaylistNameDialog } from './PlaylistDialogs';

interface PlaylistDetailViewProps {
  api: MusicSource;
  playlistId: string;
  refreshKey: number;
  player: PlayerControls;
  onBack: () => void;
  onDeleted: () => void;
  onOpenSettings: () => void;
  onAddToPlaylist: (song: Song) => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

export function PlaylistDetailView({
  api,
  playlistId,
  refreshKey,
  player,
  onBack,
  onDeleted,
  onOpenSettings,
  onAddToPlaylist,
  onToast,
}: PlaylistDetailViewProps) {
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [addingTracks, setAddingTracks] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const deleteTimerRef = useRef<number | null>(null);
  const removeBusyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getPlaylist(playlistId)
      .then((detail) => {
        if (cancelled) return;
        setPlaylist(detail);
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
  }, [api, playlistId, nonce, refreshKey]);

  useEffect(() => {
    return () => {
      if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
    };
  }, []);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  const reloadPlaylist = useCallback(async () => {
    try {
      const detail = await api.getPlaylist(playlistId);
      setPlaylist(detail);
    } catch (loadError) {
      onToast(errorMessage(loadError), 'error');
    }
  }, [api, playlistId, onToast]);

  const playAll = (shuffle = false) => {
    if (!playlist || playlist.songs.length === 0) return;
    const songs = shuffle ? shuffleCopy(playlist.songs) : playlist.songs;
    player.playSongs(songs, 0);
    onToast(
      `${shuffle ? 'Shuffling' : 'Playing'} “${playlist.name}” — ${formatCount(playlist.songs.length, 'track')}.`,
      'success',
    );
  };

  const removeTrack = async (song: Song, index: number) => {
    if (!playlist || playlist.readonly || removeBusyRef.current) return;
    removeBusyRef.current = true;
    setRemoveBusy(true);
    try {
      await api.updatePlaylist(playlist.id, { removeIndices: [index] });
      setPlaylist((prev) =>
        prev
          ? {
              ...prev,
              songs: prev.songs.filter((_, i) => i !== index),
              songCount: Math.max(0, prev.songCount - 1),
              duration: Math.max(0, prev.duration - song.duration),
            }
          : prev,
      );
      onToast(`Removed “${song.title}” from “${playlist.name}”.`);
    } catch (removeError) {
      onToast(errorMessage(removeError), 'error');
    } finally {
      removeBusyRef.current = false;
      setRemoveBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!playlist || deleting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = window.setTimeout(() => setConfirmDelete(false), 3200);
      return;
    }
    if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
    setConfirmDelete(false);
    setDeleting(true);
    try {
      await api.deletePlaylist(playlist.id);
      onToast(`Deleted “${playlist.name}”.`, 'success');
      onDeleted();
    } catch (deleteError) {
      onToast(errorMessage(deleteError), 'error');
      setDeleting(false);
    }
  };

  const existingIds = useMemo(
    () => new Set((playlist?.songs ?? []).map((song) => song.id)),
    [playlist],
  );

  if (status === 'loading' && !playlist) {
    return (
      <div className="view">
        <BackButton onClick={onBack} label="PLAYLISTS" />
        <LoadingState label="LOADING PLAYLIST…" />
      </div>
    );
  }

  if (status === 'error' && !playlist) {
    return (
      <div className="view">
        <BackButton onClick={onBack} label="PLAYLISTS" />
        <ErrorState
          message={error ?? 'This playlist could not be loaded.'}
          onRetry={retry}
          onOpenSettings={onOpenSettings}
        />
      </div>
    );
  }

  if (!playlist) return null;

  const editable = !playlist.readonly;
  const totalDuration =
    playlist.songs.reduce((sum, song) => sum + (song.duration || 0), 0) || playlist.duration;
  const coverSrc = api.getCoverUrl(playlist.coverArt, 400);

  return (
    <div className="view detail-view playlist-detail-view">
      <BackButton onClick={onBack} label="PLAYLISTS" />

      <section className="detail-hero playlist-hero">
        <div className="detail-cover playlist-detail-cover">
          {coverSrc ? (
            <img className="playlist-cover-image" src={coverSrc} alt="" />
          ) : (
            <span className="playlist-cover-art" aria-hidden="true">
              <ListMusic size={68} />
            </span>
          )}
        </div>

        <div className="detail-info">
          <div className="eyebrow">
            PLAYLIST // NAVIDROME · {playlist.public ? 'PUBLIC' : 'PRIVATE'}
            {playlist.readonly ? ' · READ ONLY' : ''}
          </div>
          <h1 className="detail-title">{playlist.name}</h1>
          {playlist.owner && <p className="detail-artist-static">By {playlist.owner}</p>}
          <p className="detail-meta">
            {formatCount(playlist.songs.length, 'track')}
            {totalDuration > 0 ? ` · ${formatLongDuration(totalDuration)}` : ''}
            {playlist.comment ? ` · ${playlist.comment}` : ''}
          </p>

          <div className="detail-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => playAll(false)}
              disabled={playlist.songs.length === 0}
            >
              <Play size={15} fill="currentColor" aria-hidden="true" /> PLAY PLAYLIST
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => playAll(true)}
              disabled={playlist.songs.length === 0}
            >
              <Shuffle size={15} aria-hidden="true" /> SHUFFLE
            </button>
            {editable && (
              <>
                <button type="button" className="btn" onClick={() => setAddingTracks(true)}>
                  <Plus size={15} aria-hidden="true" /> ADD TRACKS
                </button>
                <button type="button" className="btn" onClick={() => setRenaming(true)}>
                  <Pencil size={14} aria-hidden="true" /> RENAME
                </button>
                <button
                  type="button"
                  className={cn('btn', confirmDelete && 'danger')}
                  onClick={() => void handleDelete()}
                  disabled={deleting}
                >
                  <Trash2 size={14} aria-hidden="true" />{' '}
                  {deleting ? 'DELETING…' : confirmDelete ? 'CONFIRM DELETE' : 'DELETE'}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {!editable && (
        <p className="playlist-readonly-note">
          This playlist is read only for your account. You can play it, but not change its tracks or details.
        </p>
      )}

      <section className="detail-section">
        {playlist.songs.length === 0 ? (
          <EmptyState
            icon={<ListMusic size={28} />}
            title="This playlist is empty"
            text={
              editable
                ? 'Add tracks from your Navidrome library to fill it up.'
                : 'Its owner has not added any tracks yet.'
            }
            action={
              editable ? (
                <button type="button" className="btn primary" onClick={() => setAddingTracks(true)}>
                  <Plus size={15} aria-hidden="true" /> ADD TRACKS
                </button>
              ) : undefined
            }
          />
        ) : (
          <TrackTable
            songs={playlist.songs}
            currentSongId={player.currentSong?.id}
            isPlaying={player.isPlaying}
            onPlay={(index) => player.playSongs(playlist.songs, index)}
            onAddToPlaylist={onAddToPlaylist}
            onRemove={editable ? (song, index) => void removeTrack(song, index) : undefined}
            showArtist
            showAlbum
          />
        )}
        {removeBusy && (
          <div className="playlist-save-note" role="status">
            SAVING PLAYLIST CHANGES…
          </div>
        )}
      </section>

      {renaming && (
        <PlaylistNameDialog
          title="RENAME PLAYLIST"
          heading="Rename playlist"
          initialName={playlist.name}
          submitLabel="SAVE NAME"
          onClose={() => setRenaming(false)}
          onSubmit={async (name) => {
            await api.updatePlaylist(playlist.id, { name });
            setPlaylist((prev) => (prev ? { ...prev, name } : prev));
            setRenaming(false);
            onToast(`Renamed playlist to “${name}”.`, 'success');
          }}
        />
      )}

      {addingTracks && (
        <AddTracksDialog
          api={api}
          playlistId={playlist.id}
          playlistName={playlist.name}
          existingIds={existingIds}
          onAdded={reloadPlaylist}
          onClose={() => setAddingTracks(false)}
          onToast={onToast}
        />
      )}
    </div>
  );
}

interface AddTracksDialogProps {
  api: MusicSource;
  playlistId: string;
  playlistName: string;
  existingIds: Set<string>;
  onAdded: () => Promise<void>;
  onClose: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

function AddTracksDialog({
  api,
  playlistId,
  playlistName,
  existingIds,
  onAdded,
  onClose,
  onToast,
}: AddTracksDialogProps) {
  const [query, setQuery] = useState('');
  const [songs, setSongs] = useState<Song[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    const trimmed = query.trim();
    const timer = window.setTimeout(
      () => {
        const request = trimmed
          ? api.search(trimmed).then((result) => result.songs)
          : api.getSongs(0, 100);
        request
          .then((list) => {
            if (cancelled) return;
            setSongs(list);
            setStatus('ready');
          })
          .catch((loadError) => {
            if (cancelled) return;
            setError(errorMessage(loadError));
            setStatus('error');
          });
      },
      trimmed ? 280 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, query, nonce]);

  const toggle = (song: Song) => {
    if (existingIds.has(song.id)) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(song.id)) next.delete(song.id);
      else next.add(song.id);
      return next;
    });
  };

  const toAdd = [...selected].filter((id) => !existingIds.has(id));
  const addSelected = async () => {
    if (busy || toAdd.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await api.updatePlaylist(playlistId, { addSongIds: toAdd });
      await onAdded();
      onToast(`Added ${formatCount(toAdd.length, 'track')} to “${playlistName}”.`, 'success');
      onClose();
    } catch (addError) {
      setError(errorMessage(addError));
      setBusy(false);
    }
  };

  return (
    <LibraryDialog title="ADD TRACKS" onClose={busy ? () => undefined : onClose}>
      <div className="library-modal-heading">
        <h2>Add tracks to “{playlistName}”</h2>
        <p>Search your library or pick from the tracks below. Selected tracks are added to the end of this playlist.</p>
      </div>

      <div className="playlist-add-search">
        <Search size={15} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search tracks, artists, albums…"
          aria-label="Search tracks to add"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
          autoFocus
          disabled={busy}
        />
      </div>

      {status === 'loading' && (
        <div className="playlist-picker-status" role="status">
          LOADING TRACKS…
        </div>
      )}

      {status === 'error' && (
        <div className="playlist-picker-error" role="alert">
          <span>{error ?? 'Tracks could not be loaded.'}</span>
          <button type="button" className="text-btn" onClick={() => setNonce((value) => value + 1)}>
            <RefreshCw size={13} aria-hidden="true" /> TRY AGAIN
          </button>
        </div>
      )}

      {status === 'ready' && songs.length === 0 && (
        <div className="inline-empty">No tracks match that search.</div>
      )}

      {status === 'ready' && songs.length > 0 && (
        <div className="playlist-add-list" role="list" aria-label="Tracks to add" aria-multiselectable="true">
          {songs.map((song) => {
            const already = existingIds.has(song.id);
            const isSelected = selected.has(song.id);
            return (
              <button
                key={song.id}
                type="button"
                role="listitem"
                aria-pressed={isSelected}
                className={cn('playlist-add-row', isSelected && 'is-selected', already && 'is-already')}
                onClick={() => toggle(song)}
                disabled={already || busy}
                title={already ? 'Already in this playlist' : isSelected ? 'Remove from selection' : 'Select track'}
              >
                <span className="playlist-add-check" aria-hidden="true">
                  {(already || isSelected) && <Check size={13} strokeWidth={3} />}
                </span>
                <span className="playlist-add-copy">
                  <strong>{song.title}</strong>
                  <span>
                    {song.artist}
                    {song.album ? ` — ${song.album}` : ''}
                  </span>
                </span>
                <span className="playlist-add-meta">
                  {already ? 'IN PLAYLIST' : formatTime(song.duration)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {error && status === 'ready' && (
        <div className="library-modal-error" role="alert">
          {error}
        </div>
      )}

      <div className="library-modal-actions">
        <span className="playlist-add-count">
          {toAdd.length > 0 ? `${formatCount(toAdd.length, 'track')} selected` : 'Select tracks to add'}
        </span>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          CANCEL
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => void addSelected()}
          disabled={busy || toAdd.length === 0}
        >
          {busy ? 'ADDING…' : `ADD${toAdd.length > 0 ? ` ${toAdd.length}` : ''}`}
        </button>
      </div>
    </LibraryDialog>
  );
}
