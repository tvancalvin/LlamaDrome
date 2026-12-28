import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { ListMusic, Pause, Play, Plus, Shuffle, SkipBack, SkipForward, Square, Trash2, X } from 'lucide-react';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, formatCount, formatTime, pad2 } from '../../lib/format';

interface PlaylistViewProps {
  player: PlayerControls;
  onBrowseLibrary: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

export function PlaylistView({ player, onBrowseLibrary, onToast }: PlaylistViewProps) {
  const { queue, index, isPlaying, currentTime } = player;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const anchorRef = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelected(new Set());
    anchorRef.current = null;
    setConfirmClear(false);
  }, [queue]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  const handleRowClick = (rowIndex: number, event: MouseEvent<HTMLDivElement>) => {
    if (event.shiftKey && anchorRef.current !== null) {
      const start = Math.min(anchorRef.current, rowIndex);
      const end = Math.max(anchorRef.current, rowIndex);
      const next = event.metaKey || event.ctrlKey ? new Set(selected) : new Set<number>();
      for (let i = start; i <= end; i += 1) next.add(i);
      setSelected(next);
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      const next = new Set(selected);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      setSelected(next);
      anchorRef.current = rowIndex;
      return;
    }
    setSelected(new Set([rowIndex]));
    anchorRef.current = rowIndex;
  };

  const removeSelected = () => {
    if (selected.size === 0) return;
    const count = selected.size;
    const toRemove = new Set(selected);
    setSelected(new Set());
    anchorRef.current = null;
    player.removeIndices(toRemove);
    onToast(`Removed ${formatCount(count, 'track')} from the playlist.`);
  };

  const handleRandomize = () => {
    if (queue.length < 2) return;
    player.randomizeQueue();
    onToast(`Randomized ${formatCount(queue.length, 'track')} in the play queue.`);
  };

  const handleClear = () => {
    if (!queue.length) return;
    if (!confirmClear) {
      setConfirmClear(true);
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => setConfirmClear(false), 3200);
      return;
    }
    if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
    setConfirmClear(false);
    player.clearQueue();
    onToast('Playlist cleared.');
  };

  const totalDuration = queue.reduce((sum, song) => sum + (song.duration || 0), 0);
  const totalLabel = formatTime(totalDuration);

  if (queue.length === 0) {
    return (
      <div className="playlist-view is-empty">
        <div className="playlist-empty">
          <div className="playlist-empty-art" aria-hidden="true">
            <ListMusic size={38} />
          </div>
          <div className="playlist-empty-copy">
            <div className="eyebrow">LLAMADROME PLAYLIST</div>
            <h2>Nothing queued yet.</h2>
            <p>Open the library, then press play on a track or album. Your queue will show up here, ready to edit.</p>
            <button type="button" className="btn primary" onClick={onBrowseLibrary}>
              <Plus size={16} aria-hidden="true" /> BROWSE THE LIBRARY
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="playlist-view">
      <div className="playlist-scroll">
        <div className="pl-rows" role="listbox" aria-label="Playlist" aria-multiselectable="true">
          {queue.map((song, rowIndex) => {
            const isCurrent = rowIndex === index;
            const isSelected = selected.has(rowIndex);
            return (
              <div
                key={`${song.id}-${rowIndex}`}
                className={cn('pl-row', isCurrent && 'is-current', isSelected && 'is-selected', isCurrent && isPlaying && 'is-playing')}
                role="option"
                aria-selected={isSelected}
                tabIndex={0}
                onClick={(event) => handleRowClick(rowIndex, event)}
                onDoubleClick={() => player.playAt(rowIndex)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    player.playAt(rowIndex);
                  } else if (event.key === ' ') {
                    event.preventDefault();
                    setSelected(new Set([rowIndex]));
                    anchorRef.current = rowIndex;
                  }
                }}
              >
                <button
                  type="button"
                  className="pl-play-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    player.playAt(rowIndex);
                  }}
                  aria-label={`Play ${song.title} by ${song.artist}`}
                  title={isCurrent && isPlaying ? 'Playing' : 'Play track'}
                >
                  <span className="pl-num">{pad2(rowIndex + 1)}</span>
                  {isCurrent ? (
                    <span className={cn('eq-bars', isPlaying && 'is-animated')} aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    <Play className="pl-play-glyph" size={12} fill="currentColor" aria-hidden="true" />
                  )}
                </button>

                <span className="pl-title" title={`${song.artist} - ${song.title}`}>
                  {song.artist} - {song.title}
                </span>
                <span className="pl-duration">{formatTime(song.duration)}</span>
                <button
                  type="button"
                  className="pl-remove-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    player.removeIndices(new Set([rowIndex]));
                    onToast(`Removed “${song.title}” from the playlist.`);
                  }}
                  aria-label={`Remove ${song.title} from playlist`}
                  title="Remove from playlist"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <footer className="playlist-footer">
        <div className="pl-actions">
          <button type="button" className="btn small pl-btn" onClick={onBrowseLibrary} title="Add music from the library">
            <Plus size={13} aria-hidden="true" /> ADD
          </button>
          <button
            type="button"
            className="btn small pl-btn"
            onClick={handleRandomize}
            disabled={queue.length < 2}
            title={
              queue.length < 2
                ? 'Add at least two tracks to randomize'
                : 'Randomize the track order. The current track keeps playing and moves with its row.'
            }
          >
            <Shuffle size={13} aria-hidden="true" /> RANDOMIZE
          </button>
          <button
            type="button"
            className="btn small pl-btn"
            onClick={removeSelected}
            disabled={selected.size === 0}
            title={selected.size === 0 ? 'Select tracks to remove' : `Remove ${selected.size} selected`}
          >
            <Trash2 size={13} aria-hidden="true" /> REM{selected.size > 0 ? ` (${selected.size})` : ''}
          </button>
          <button
            type="button"
            className={cn('btn small pl-btn', confirmClear && 'danger')}
            onClick={handleClear}
            title="Clear the whole playlist"
          >
            <X size={13} aria-hidden="true" /> {confirmClear ? 'CONFIRM' : 'CLEAR'}
          </button>
        </div>

        <div className="pl-bottom-center">
          <div
            className="pl-lcd-display"
            aria-label={`Playlist time ${formatTime(currentTime)} of ${totalLabel}`}
          >
            <span>{formatTime(currentTime)}</span>
            <span className="pl-lcd-slash">/</span>
            <span>{totalLabel}</span>
          </div>
          <div className="pl-mini-transport" role="group" aria-label="Playback controls">
            <button type="button" onClick={() => player.previous()} title="Previous track" aria-label="Previous track">
              <SkipBack size={11} fill="currentColor" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => player.togglePlay()}
              title={isPlaying ? 'Pause' : 'Play'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause size={11} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={11} fill="currentColor" aria-hidden="true" />
              )}
            </button>
            <button type="button" onClick={() => player.stop()} title="Stop" aria-label="Stop">
              <Square size={9} fill="currentColor" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => player.playNext(false)} title="Next track" aria-label="Next track">
              <SkipForward size={11} fill="currentColor" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="pl-stats">
          <strong>{formatCount(queue.length, 'track')}</strong>
          <span>{selected.size > 0 ? `${selected.size} SELECTED` : 'CLICK TO SELECT'}</span>
        </div>
      </footer>
    </div>
  );
}
