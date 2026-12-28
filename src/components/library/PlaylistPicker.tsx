import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ListMusic, Plus, RefreshCw } from 'lucide-react';
import type { MusicSource, Playlist, Song } from '../../types';
import { errorMessage, formatCount } from '../../lib/format';
import { LibraryDialog } from './PlaylistDialogs';

interface PlaylistPickerProps {
  api: MusicSource;
  songs: Song[];
  onClose: () => void;
  onChanged: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

export function PlaylistPicker({ api, songs, onClose, onChanged, onToast }: PlaylistPickerProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getPlaylists()
      .then((list) => {
        if (cancelled) return;
        setPlaylists([...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })));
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

  const songIds = songs.map((song) => song.id);
  const count = songs.length;
  const songLabel = count === 1 ? `“${songs[0].title}”` : formatCount(count, 'track');

  const addToPlaylist = async (playlist: Playlist) => {
    if (busyId) return;
    setBusyId(playlist.id);
    setError(null);
    try {
      await api.updatePlaylist(playlist.id, { addSongIds: songIds });
      onToast(`Added ${songLabel} to “${playlist.name}”.`, 'success');
      onChanged();
      onClose();
    } catch (addError) {
      setError(errorMessage(addError));
      setBusyId(null);
    }
  };

  const createAndAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (busyId) return;
    const name = newName.trim();
    if (!name) {
      setCreateError('Enter a playlist name.');
      return;
    }
    setBusyId('new');
    setCreateError(null);
    setError(null);
    try {
      await api.createPlaylist(name, songIds);
      onToast(`Created “${name}” and added ${songLabel}.`, 'success');
      onChanged();
      onClose();
    } catch (createFailure) {
      setCreateError(errorMessage(createFailure));
      setBusyId(null);
    }
  };

  return (
    <LibraryDialog title="ADD TO PLAYLIST" onClose={onClose}>
      <div className="library-modal-heading">
        <h2>Add {songLabel}</h2>
        <p>Pick a Navidrome playlist, or make a new one. The playlist window on the Player is your queue and is not changed.</p>
      </div>

      {status === 'loading' && (
        <div className="playlist-picker-status" role="status">
          LOADING PLAYLISTS…
        </div>
      )}

      {status === 'error' && (
        <div className="playlist-picker-error" role="alert">
          <span>{error ?? 'Your playlists could not be loaded.'}</span>
          <button type="button" className="text-btn" onClick={() => setNonce((value) => value + 1)}>
            <RefreshCw size={13} aria-hidden="true" /> TRY AGAIN
          </button>
        </div>
      )}

      {status === 'ready' && playlists.length > 0 && (
        <div className="playlist-picker-list" role="list" aria-label="Your playlists">
          {playlists.map((playlist) => {
            const busy = busyId === playlist.id;
            return (
              <button
                key={playlist.id}
                type="button"
                role="listitem"
                className="playlist-picker-row"
                onClick={() => void addToPlaylist(playlist)}
                disabled={Boolean(busyId) || Boolean(playlist.readonly)}
                title={playlist.readonly ? 'This playlist is read only' : `Add to ${playlist.name}`}
              >
                <span className="playlist-picker-icon" aria-hidden="true">
                  <ListMusic size={16} />
                </span>
                <span className="playlist-picker-copy">
                  <strong>{playlist.name}</strong>
                  <span>
                    {formatCount(playlist.songCount, 'track')}
                    {playlist.readonly ? ' · READ ONLY' : ''}
                  </span>
                </span>
                <span className="playlist-picker-action">{busy ? 'ADDING…' : 'ADD'}</span>
              </button>
            );
          })}
        </div>
      )}

      {status === 'ready' && playlists.length === 0 && (
        <div className="inline-empty">No playlists yet. Create one below.</div>
      )}

      {error && status === 'ready' && (
        <div className="library-modal-error" role="alert">
          {error}
        </div>
      )}

      {!creating ? (
        <button type="button" className="btn" onClick={() => setCreating(true)} disabled={Boolean(busyId)}>
          <Plus size={15} aria-hidden="true" /> NEW PLAYLIST
        </button>
      ) : (
        <form className="playlist-picker-new" onSubmit={(event) => void createAndAdd(event)}>
          <div className="retro-field">
            <label className="retro-label" htmlFor="playlist-picker-new-name">
              NEW PLAYLIST NAME
            </label>
            <input
              id="playlist-picker-new-name"
              className="retro-input"
              type="text"
              value={newName}
              onChange={(event) => {
                setNewName(event.target.value);
                if (createError) setCreateError(null);
              }}
              maxLength={120}
              placeholder="Road trip"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              disabled={Boolean(busyId)}
            />
          </div>
          {createError && (
            <div className="library-modal-error" role="alert">
              {createError}
            </div>
          )}
          <div className="playlist-picker-new-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setCreating(false);
                setCreateError(null);
              }}
              disabled={Boolean(busyId)}
            >
              CANCEL
            </button>
            <button type="submit" className="btn primary" disabled={Boolean(busyId) || !newName.trim()}>
              {busyId === 'new' ? 'CREATING…' : 'CREATE AND ADD'}
            </button>
          </div>
        </form>
      )}
    </LibraryDialog>
  );
}
