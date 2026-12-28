import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, ListMusic, Plus } from 'lucide-react';
import type { MusicSource, Playlist } from '../../types';
import { errorMessage, formatCount, formatLongDuration } from '../../lib/format';
import { EmptyState, ErrorState, LoadingState, ViewHeader } from './shared';
import { PlaylistNameDialog } from './PlaylistDialogs';

interface PlaylistsViewProps {
  api: MusicSource;
  username: string;
  refreshKey: number;
  onOpenPlaylist: (playlist: Playlist) => void;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

export function PlaylistsView({
  api,
  username,
  refreshKey,
  onOpenPlaylist,
  onOpenSettings,
  onToast,
}: PlaylistsViewProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getPlaylists()
      .then((list) => {
        if (cancelled) return;
        setPlaylists(
          [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
        );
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
  }, [api, nonce, refreshKey]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  return (
    <div className="view playlists-view">
      <ViewHeader
        eyebrow="LIBRARY // PLAYLISTS"
        title="Playlists"
        subtitle={
          status === 'ready'
            ? `${formatCount(playlists.length, 'playlist')} on Navidrome`
            : 'Saved playlists from your Navidrome server'
        }
      >
        <button type="button" className="btn primary" onClick={() => setCreating(true)}>
          <Plus size={15} aria-hidden="true" /> NEW PLAYLIST
        </button>
      </ViewHeader>

      {status === 'loading' && <LoadingState />}

      {status === 'error' && (
        <ErrorState
          message={error ?? 'Your playlists could not be loaded.'}
          onRetry={retry}
          onOpenSettings={onOpenSettings}
        />
      )}

      {status === 'ready' && playlists.length === 0 && (
        <EmptyState
          icon={<ListMusic size={28} />}
          title="No playlists yet"
          text="Create a playlist here, or use the add-to-playlist button on any track. Playlists are saved on Navidrome."
          action={
            <button type="button" className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={15} aria-hidden="true" /> NEW PLAYLIST
            </button>
          }
        />
      )}

      {status === 'ready' && playlists.length > 0 && (
        <div className="playlists-grid">
          {playlists.map((playlist) => {
            const meta = [
              formatCount(playlist.songCount, 'track'),
              playlist.duration > 0 ? formatLongDuration(playlist.duration) : null,
              playlist.owner && playlist.owner !== username ? `by ${playlist.owner}` : null,
              playlist.readonly ? 'read only' : null,
            ].filter(Boolean);
            return (
              <button
                key={playlist.id}
                type="button"
                className="playlist-card"
                onClick={() => onOpenPlaylist(playlist)}
                aria-label={`Open playlist ${playlist.name}`}
              >
                <span className="playlist-card-art" aria-hidden="true">
                  <ListMusic size={23} />
                </span>
                <span className="playlist-card-copy">
                  <strong className="playlist-card-name" title={playlist.name}>
                    {playlist.name}
                  </strong>
                  <span className="playlist-card-meta">{meta.join(' · ')}</span>
                </span>
                <ChevronRight className="playlist-card-arrow" size={18} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      {creating && (
        <PlaylistNameDialog
          title="NEW PLAYLIST"
          heading="Create a playlist"
          description="Give it a name. You can add tracks after it is created."
          submitLabel="CREATE"
          onClose={() => setCreating(false)}
          onSubmit={async (name) => {
            const created = await api.createPlaylist(name);
            setCreating(false);
            onToast(`Created “${name}”.`, 'success');
            if (created.id) {
              onOpenPlaylist(created);
            } else {
              setNonce((value) => value + 1);
            }
          }}
        />
      )}
    </div>
  );
}
