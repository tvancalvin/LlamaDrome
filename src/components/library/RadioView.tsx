import { useCallback, useEffect, useState } from 'react';
import { Play, Radio } from 'lucide-react';
import type { MusicSource, RadioStation } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { cn, errorMessage, formatCount } from '../../lib/format';
import { radioStationToSong } from '../../lib/radio';
import { EmptyState, ErrorState, LoadingState, ViewHeader } from './shared';

interface RadioViewProps {
  api: MusicSource;
  player: PlayerControls;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'info' | 'error' | 'success') => void;
}

export function RadioView({ api, player, onOpenSettings, onToast }: RadioViewProps) {
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    api
      .getRadioStations()
      .then((list) => {
        if (cancelled) return;
        setStations(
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
  }, [api, nonce]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  const playStation = useCallback(
    (station: RadioStation) => {
      player.playSongs([radioStationToSong(station)], 0);
      onToast(`Tuning in to “${station.name}”.`, 'success');
    },
    [onToast, player],
  );

  const activeStationId = player.currentSong?.radioStationId;

  return (
    <div className="view radio-view">
      <ViewHeader
        eyebrow="LIBRARY // RADIO"
        title="Internet Radio"
        subtitle={
          status === 'ready'
            ? `${formatCount(stations.length, 'station')} on Navidrome`
            : 'Radio stations saved on your Navidrome server'
        }
      />

      {status === 'loading' && <LoadingState />}

      {status === 'error' && (
        <ErrorState
          message={error ?? 'Your radio stations could not be loaded.'}
          onRetry={retry}
          onOpenSettings={onOpenSettings}
        />
      )}

      {status === 'ready' && stations.length === 0 && (
        <EmptyState
          icon={<Radio size={28} />}
          title="No radio stations yet"
          text="Add Internet Radio stations in Navidrome, then come back here to play them."
        />
      )}

      {status === 'ready' && stations.length > 0 && (
        <div className="radio-list">
          {stations.map((station) => {
            const isCurrent = activeStationId === station.id;
            const isOnAir = isCurrent && player.isPlaying && !player.buffering;
            return (
              <div key={station.id} className={cn('radio-card', isCurrent && 'is-current')}>
                <span className="radio-card-icon" aria-hidden="true">
                  <Radio size={20} />
                </span>
                <span className="radio-card-copy">
                  <strong className="radio-card-name" title={station.name}>
                    {station.name}
                  </strong>
                  <span className="radio-card-meta">
                    {isCurrent ? (player.buffering ? 'BUFFERING' : isOnAir ? 'ON AIR' : 'READY') : 'INTERNET RADIO'}
                  </span>
                </span>
                <button
                  type="button"
                  className={cn('btn', isCurrent && 'primary')}
                  onClick={() => playStation(station)}
                  aria-label={`Play radio station ${station.name}`}
                >
                  <Play size={14} aria-hidden="true" /> {isOnAir ? 'ON AIR' : 'PLAY'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
