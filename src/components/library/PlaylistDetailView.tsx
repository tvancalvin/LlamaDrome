import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import {
  ArrowUpDown,
  Check,
  GripVertical,
  ListMusic,
  ListPlus,
  Minus,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { MusicSource, PlaylistDetail, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, errorMessage, formatCount, formatLongDuration, formatTime, pad2, shuffleCopy } from '../../lib/format';
import {
  BackButton,
  EmptyState,
  ErrorState,
  LoadingState,
  TrackTable,
} from './shared';
import { LibraryDialog, PlaylistNameDialog } from './PlaylistDialogs';

type PlaylistSortMode =
  | 'custom'
  | 'title'
  | 'artist'
  | 'album'
  | 'durationAsc'
  | 'durationDesc'
  | 'yearDesc'
  | 'yearAsc';

const PLAYLIST_SORT_OPTIONS: Array<{ value: PlaylistSortMode; label: string }> = [
  { value: 'custom', label: 'CUSTOM ORDER' },
  { value: 'title', label: 'TITLE A–Z' },
  { value: 'artist', label: 'ARTIST A–Z' },
  { value: 'album', label: 'ALBUM A–Z' },
  { value: 'durationAsc', label: 'SHORTEST FIRST' },
  { value: 'durationDesc', label: 'LONGEST FIRST' },
  { value: 'yearDesc', label: 'NEWEST YEAR' },
  { value: 'yearAsc', label: 'OLDEST YEAR' },
];

function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

function comparePlaylistSongs(a: Song, b: Song, mode: PlaylistSortMode): number {
  switch (mode) {
    case 'title':
      return compareText(a.title, b.title) || compareText(a.artist, b.artist);
    case 'artist':
      return compareText(a.artist, b.artist) || compareText(a.album, b.album) || compareText(a.title, b.title);
    case 'album':
      return compareText(a.album, b.album) || compareText(a.artist, b.artist) || compareText(a.title, b.title);
    case 'durationAsc':
      return (a.duration || 0) - (b.duration || 0) || compareText(a.title, b.title);
    case 'durationDesc':
      return (b.duration || 0) - (a.duration || 0) || compareText(a.title, b.title);
    case 'yearDesc':
      return (b.year ?? 0) - (a.year ?? 0) || compareText(a.title, b.title);
    case 'yearAsc':
      return (a.year ?? 0) - (b.year ?? 0) || compareText(a.title, b.title);
    default:
      return 0;
  }
}

function sumDuration(songs: Song[]): number {
  return songs.reduce((sum, song) => sum + (song.duration || 0), 0);
}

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
  const [reordering, setReordering] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [sortMode, setSortMode] = useState<PlaylistSortMode>('custom');
  const deleteTimerRef = useRef<number | null>(null);
  const removeBusyRef = useRef(false);
  const reorderBusyRef = useRef(false);
  const lastSelectedRef = useRef<number | null>(null);
  const sortId = useId();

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
        setSelectedIndices(new Set());
        setSortMode('custom');
        lastSelectedRef.current = null;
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
      setSelectedIndices(new Set());
      setSortMode('custom');
      lastSelectedRef.current = null;
    } catch (loadError) {
      onToast(errorMessage(loadError), 'error');
    }
  }, [api, playlistId, onToast]);

  const clearSelection = useCallback(() => {
    setSelectedIndices(new Set());
    lastSelectedRef.current = null;
  }, []);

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
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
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
              duration: Math.max(0, sumDuration(prev.songs.filter((_, i) => i !== index))),
            }
          : prev,
      );
      setSelectedIndices(new Set());
      lastSelectedRef.current = null;
      onToast(`Removed “${song.title}” from “${playlist.name}”.`);
    } catch (removeError) {
      onToast(errorMessage(removeError), 'error');
    } finally {
      removeBusyRef.current = false;
      setRemoveBusy(false);
    }
  };

  const removeSelected = async () => {
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
    if (selectedIndices.size === 0) return;
    const indices = [...selectedIndices]
      .filter((index) => index >= 0 && index < playlist.songs.length)
      .sort((a, b) => b - a);
    if (indices.length === 0) return;
    const removedSet = new Set(indices);
    const remaining = playlist.songs.filter((_, index) => !removedSet.has(index));
    removeBusyRef.current = true;
    setRemoveBusy(true);
    try {
      await api.updatePlaylist(playlist.id, { removeIndices: indices });
      setPlaylist((prev) =>
        prev
          ? {
              ...prev,
              songs: remaining,
              songCount: remaining.length,
              duration: sumDuration(remaining),
            }
          : prev,
      );
      clearSelection();
      onToast(`Removed ${formatCount(indices.length, 'track')} from “${playlist.name}”.`, 'success');
    } catch (removeError) {
      onToast(errorMessage(removeError), 'error');
    } finally {
      removeBusyRef.current = false;
      setRemoveBusy(false);
    }
  };

  const persistOrder = async (
    newSongs: Song[],
    successMessage: string,
    nextSortMode: PlaylistSortMode = 'custom',
  ) => {
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
    const previousSongs = playlist.songs;
    const previousSort = sortMode;
    const sameOrder =
      previousSongs.length === newSongs.length &&
      previousSongs.every((song, index) => song.id === newSongs[index]?.id);
    if (sameOrder) {
      setSortMode(nextSortMode);
      return;
    }
    reorderBusyRef.current = true;
    setReordering(true);
    setSortMode(nextSortMode);
    clearSelection();
    setPlaylist((prev) =>
      prev
        ? { ...prev, songs: newSongs, songCount: newSongs.length, duration: sumDuration(newSongs) }
        : prev,
    );
    try {
      await api.updatePlaylist(playlist.id, {
        removeIndices: previousSongs.map((_, index) => index),
        addSongIds: newSongs.map((song) => song.id),
      });
      onToast(successMessage);
    } catch (orderError) {
      setPlaylist((prev) =>
        prev
          ? {
              ...prev,
              songs: previousSongs,
              songCount: previousSongs.length,
              duration: sumDuration(previousSongs),
            }
          : prev,
      );
      setSortMode(previousSort);
      onToast(errorMessage(orderError), 'error');
    } finally {
      reorderBusyRef.current = false;
      setReordering(false);
    }
  };

  const handleSortChange = (rawMode: string) => {
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
    const mode = rawMode as PlaylistSortMode;
    if (mode === 'custom') {
      setSortMode('custom');
      return;
    }
    const option = PLAYLIST_SORT_OPTIONS.find((item) => item.value === mode);
    if (!option) return;
    const sorted = [...playlist.songs].sort((a, b) => comparePlaylistSongs(a, b, mode));
    void persistOrder(sorted, `Sorted “${playlist.name}” · ${option.label}.`, mode);
  };

  const moveTracks = (dragIndices: number[], targetIndex: number, position: 'before' | 'after') => {
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
    const count = playlist.songs.length;
    const selected = [...new Set(dragIndices)]
      .filter((index) => index >= 0 && index < count)
      .sort((a, b) => a - b);
    if (selected.length === 0 || targetIndex < 0 || targetIndex >= count) return;
    if (selected.includes(targetIndex)) return;
    const selectedSet = new Set(selected);
    const moving = selected.map((index) => playlist.songs[index]);
    const remaining = playlist.songs.filter((_, index) => !selectedSet.has(index));
    let insertAt = 0;
    for (let index = 0; index < count; index += 1) {
      if (selectedSet.has(index)) continue;
      if (index < targetIndex) insertAt += 1;
      else if (index === targetIndex) {
        if (position === 'after') insertAt += 1;
        break;
      }
    }
    const next = [...remaining.slice(0, insertAt), ...moving, ...remaining.slice(insertAt)];
    const track = playlist.songs[targetIndex];
    const message =
      selected.length === 1
        ? `Moved “${moving[0].title}” ${position === 'before' ? 'above' : 'below'} “${track.title}”.`
        : `Moved ${formatCount(selected.length, 'track')} in “${playlist.name}”.`;
    void persistOrder(next, message, 'custom');
  };

  const toggleSelect = (index: number, shiftKey: boolean) => {
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedRef.current !== null) {
        const start = Math.min(lastSelectedRef.current, index);
        const end = Math.max(lastSelectedRef.current, index);
        const shouldSelect = !next.has(index);
        for (let item = start; item <= end; item += 1) {
          if (shouldSelect) next.add(item);
          else next.delete(item);
        }
      } else {
        if (next.has(index)) next.delete(index);
        else next.add(index);
        lastSelectedRef.current = index;
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (!playlist || playlist.readonly || removeBusyRef.current || reorderBusyRef.current) return;
    if (playlist.songs.length > 0 && selectedIndices.size === playlist.songs.length) {
      clearSelection();
    } else {
      setSelectedIndices(new Set(playlist.songs.map((_, index) => index)));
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
  const editingBusy = removeBusy || reordering;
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

      {editable && playlist.songs.length > 0 && (
        <div className="playlist-edit-toolbar">
          <div className="playlist-sort-control">
            <label className="playlist-edit-label" htmlFor={sortId}>
              <ArrowUpDown size={13} aria-hidden="true" /> SORT
            </label>
            <select
              id={sortId}
              className="playlist-sort-select"
              value={sortMode}
              onChange={(event) => handleSortChange(event.target.value)}
              disabled={editingBusy}
            >
              {PLAYLIST_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <p className="playlist-edit-hint">
            Drag rows to reorder. Alt+↑/↓ moves a focused row. Select rows for bulk actions.
          </p>
        </div>
      )}

      {editable && selectedIndices.size > 0 && (
        <div className="playlist-selection-bar" role="status">
          <span className="playlist-selection-count">
            <Check size={14} aria-hidden="true" /> {formatCount(selectedIndices.size, 'track')} selected
          </span>
          <button type="button" className="text-btn" onClick={clearSelection} disabled={editingBusy}>
            CLEAR
          </button>
          <button
            type="button"
            className="btn danger small"
            onClick={() => void removeSelected()}
            disabled={editingBusy}
          >
            <Trash2 size={13} aria-hidden="true" /> REMOVE SELECTED
          </button>
        </div>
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
        ) : editable ? (
          <PlaylistTrackTable
            songs={playlist.songs}
            currentSongId={player.currentSong?.id}
            isPlaying={player.isPlaying}
            busy={editingBusy}
            selectedIndices={selectedIndices}
            onPlay={(index) => player.playSongs(playlist.songs, index)}
            onAddToPlaylist={onAddToPlaylist}
            onRemove={(song, index) => void removeTrack(song, index)}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            onMoveTracks={moveTracks}
          />
        ) : (
          <TrackTable
            songs={playlist.songs}
            currentSongId={player.currentSong?.id}
            isPlaying={player.isPlaying}
            onPlay={(index) => player.playSongs(playlist.songs, index)}
            onAddToPlaylist={onAddToPlaylist}
            showArtist
            showAlbum
          />
        )}
        {editingBusy && (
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

interface PlaylistTrackTableProps {
  songs: Song[];
  currentSongId?: string;
  isPlaying: boolean;
  busy: boolean;
  selectedIndices: Set<number>;
  onPlay: (index: number) => void;
  onAddToPlaylist: (song: Song, index: number) => void;
  onRemove: (song: Song, index: number) => void;
  onToggleSelect: (index: number, shiftKey: boolean) => void;
  onToggleSelectAll: () => void;
  onMoveTracks: (dragIndices: number[], targetIndex: number, position: 'before' | 'after') => void;
}

function PlaylistTrackTable({
  songs,
  currentSongId,
  isPlaying,
  busy,
  selectedIndices,
  onPlay,
  onAddToPlaylist,
  onRemove,
  onToggleSelect,
  onToggleSelectAll,
  onMoveTracks,
}: PlaylistTrackTableProps) {
  const [dragIndices, setDragIndices] = useState<number[] | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; position: 'before' | 'after' } | null>(null);
  const allSelected = songs.length > 0 && selectedIndices.size === songs.length;
  const someSelected = selectedIndices.size > 0 && !allSelected;

  const clearDrag = () => {
    setDragIndices(null);
    setDropTarget(null);
  };

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPlay(index);
      return;
    }
    if (!busy && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const delta = event.key === 'ArrowUp' ? -1 : 1;
      const target = index + delta;
      if (target < 0 || target >= songs.length) return;
      onMoveTracks([index], target, delta < 0 ? 'before' : 'after');
    }
  };

  const handleDragStart = (event: ReactDragEvent<HTMLDivElement>, index: number) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    const indices = selectedIndices.has(index)
      ? [...selectedIndices].sort((a, b) => a - b)
      : [index];
    setDragIndices(indices);
    setDropTarget(null);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', indices.join(','));
    } catch {
      /* ignore */
    }
  };

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>, index: number) => {
    if (busy || !dragIndices) return;
    if (dragIndices.includes(index)) {
      if (dropTarget) setDropTarget(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropTarget((prev) =>
      prev && prev.index === index && prev.position === position ? prev : { index, position },
    );
  };

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>, index: number) => {
    if (busy || !dragIndices) return;
    event.preventDefault();
    const position =
      dropTarget && dropTarget.index === index
        ? dropTarget.position
        : event.clientY >= event.currentTarget.getBoundingClientRect().bottom
          ? 'after'
          : 'before';
    const indices = dragIndices;
    clearDrag();
    if (indices.includes(index)) return;
    onMoveTracks(indices, index, position);
  };

  const stop = (event: ReactMouseEvent) => event.stopPropagation();

  return (
    <div className="track-table pt-table">
      <div className="track-head pt-head">
        <button
          type="button"
          className={cn('pt-check', allSelected && 'is-checked', someSelected && 'is-mixed')}
          onClick={onToggleSelectAll}
          disabled={busy}
          aria-label={allSelected ? 'Deselect all tracks' : 'Select all tracks'}
          aria-pressed={allSelected}
          title={allSelected ? 'Deselect all' : 'Select all'}
        >
          {allSelected ? (
            <Check size={13} strokeWidth={3} aria-hidden="true" />
          ) : someSelected ? (
            <Minus size={13} strokeWidth={3} aria-hidden="true" />
          ) : null}
        </button>
        <span className="pt-grip-head" />
        <span>#</span>
        <span>TITLE</span>
        <span className="pt-artist">ARTIST</span>
        <span className="pt-album">ALBUM</span>
        <span className="pt-time">TIME</span>
        <span />
      </div>

      <div className="track-body">
        {songs.map((song, index) => {
          const isCurrent = Boolean(currentSongId && song.id === currentSongId);
          const selected = selectedIndices.has(index);
          const dragging = Boolean(dragIndices?.includes(index));
          const dropClass =
            dropTarget?.index === index
              ? dropTarget.position === 'before'
                ? 'drop-before'
                : 'drop-after'
              : null;
          return (
            <div
              key={`${song.id}-${index}`}
              className={cn(
                'track-row pt-row',
                isCurrent && 'is-current',
                isCurrent && isPlaying && 'is-playing',
                selected && 'is-selected',
                dragging && 'is-dragging',
                dropClass,
              )}
              role="button"
              tabIndex={0}
              aria-label={`Play ${song.title} by ${song.artist}`}
              aria-current={isCurrent ? 'true' : undefined}
              draggable={!busy}
              onClick={() => onPlay(index)}
              onKeyDown={(event) => handleRowKeyDown(event, index)}
              onDragStart={(event) => handleDragStart(event, index)}
              onDragOver={(event) => handleDragOver(event, index)}
              onDragLeave={(event) => {
                if (dragIndices && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDropTarget((prev) => (prev && prev.index === index ? null : prev));
                }
              }}
              onDrop={(event) => handleDrop(event, index)}
              onDragEnd={clearDrag}
            >
              <button
                type="button"
                className={cn('pt-check', selected && 'is-checked')}
                onClick={(event) => {
                  stop(event);
                  onToggleSelect(index, event.shiftKey);
                }}
                disabled={busy}
                aria-label={selected ? `Deselect ${song.title}` : `Select ${song.title}`}
                aria-pressed={selected}
                title={selected ? 'Deselect track' : 'Select track'}
              >
                {selected && <Check size={13} strokeWidth={3} aria-hidden="true" />}
              </button>
              <span
                className="pt-drag"
                title="Drag to reorder. Alt+Up or Alt+Down moves a focused row."
                aria-hidden="true"
              >
                <GripVertical size={14} />
              </span>
              <div className="track-num pt-num">
                {isCurrent ? (
                  <span className={cn('eq-bars', isPlaying && 'is-animated')} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <>
                    <span className="num-text">{pad2(index + 1)}</span>
                    <Play className="num-play" size={13} fill="currentColor" aria-hidden="true" />
                  </>
                )}
              </div>
              <div className="track-main">
                <span className="track-title">{song.title}</span>
                {song.starred && (
                  <Star size={11} fill="currentColor" className="track-inline-star" aria-label="Starred" />
                )}
              </div>
              <div className="track-artist pt-artist">{song.artist}</div>
              <div className="track-album pt-album">{song.album}</div>
              <div className="track-duration pt-time">{formatTime(song.duration)}</div>
              <div className="track-actions pt-actions">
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
                <button
                  type="button"
                  className="track-action-btn remove-btn"
                  onClick={(event) => {
                    stop(event);
                    onRemove(song, index);
                  }}
                  disabled={busy}
                  aria-label={`Remove ${song.title} from this playlist`}
                  title="Remove from playlist"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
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
