import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Flame,
  History,
  Play,
  RefreshCw,
  Save,
  Shuffle,
  Sparkles,
  Star,
  Timer,
  Trash2,
} from 'lucide-react';
import type { MusicSource, Song } from '../../types';
import type { PlayerControls } from '../../hooks/usePlayer';
import { errorMessage, formatCount, formatLongDuration, shuffleCopy } from '../../lib/format';
import {
  getSmartRule,
  loadSavedSmartPlaylists,
  saveSavedSmartPlaylists,
  SMART_RULES,
  smartRuleCounts,
  smartRuleSongs,
  type SavedSmartPlaylist,
  type SmartRuleId,
} from '../../lib/smartViews';
import { BackButton, EmptyState, ErrorState, LoadingState, SectionHeader, TrackTable, ViewHeader } from './shared';
import { PlaylistNameDialog } from './PlaylistDialogs';

type ToastTone = 'info' | 'error' | 'success';
type ToastFn = (message: string, tone?: ToastTone) => void;
type LoadStatus = 'loading' | 'ready' | 'error';

function RuleIcon({ rule, size = 20 }: { rule: SmartRuleId; size?: number }) {
  switch (rule) {
    case 'neverPlayed':
      return <Sparkles size={size} aria-hidden="true" />;
    case 'recentlyPlayed':
      return <History size={size} aria-hidden="true" />;
    case 'topRated':
      return <Star size={size} aria-hidden="true" />;
    case 'mostPlayed':
      return <Flame size={size} aria-hidden="true" />;
    case 'longSongs':
      return <Timer size={size} aria-hidden="true" />;
    case 'addedThisMonth':
      return <CalendarDays size={size} aria-hidden="true" />;
    default:
      return <Sparkles size={size} aria-hidden="true" />;
  }
}

interface SmartViewsViewProps {
  api: MusicSource;
  player: PlayerControls;
  onOpenSettings: () => void;
  onToast: ToastFn;
  onAddToPlaylist: (song: Song) => void;
}

interface SelectedSmartView {
  rule: SmartRuleId;
  name: string;
  savedId?: string;
}

export function SmartViewsView({
  api,
  player,
  onOpenSettings,
  onToast,
  onAddToPlaylist,
}: SmartViewsViewProps) {
  const [songs, setSongs] = useState<Song[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [saved, setSaved] = useState<SavedSmartPlaylist[]>(() => loadSavedSmartPlaylists());
  const [selected, setSelected] = useState<SelectedSmartView | null>(null);
  const [savingOpen, setSavingOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    const load = async () => {
      try {
        const pageSize = 500;
        const all: Song[] = [];
        const seen = new Set<string>();
        let offset = 0;
        let pages = 0;
        while (pages < 250) {
          const page = await api.getSongs(offset, pageSize);
          if (cancelled) return;
          if (!page.length) break;
          let added = 0;
          for (const song of page) {
            if (seen.has(song.id)) continue;
            seen.add(song.id);
            all.push(song);
            added += 1;
          }
          offset += page.length;
          pages += 1;
          if (added === 0) break;
        }
        if (cancelled) return;
        setSongs(all);
        setStatus('ready');
      } catch (loadError) {
        if (cancelled) return;
        setSongs([]);
        setError(errorMessage(loadError));
        setStatus('error');
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [api, nonce]);

  const counts = useMemo(() => smartRuleCounts(songs), [songs]);

  const persistSaved = useCallback((next: SavedSmartPlaylist[]) => {
    setSaved(next);
    saveSavedSmartPlaylists(next);
  }, []);

  const countLabel = (rule: SmartRuleId) => {
    if (status === 'ready') return formatCount(counts[rule], 'track');
    if (status === 'loading') return 'LOADING…';
    return '—';
  };

  const removeSaved = (id: string) => {
    const target = saved.find((item) => item.id === id);
    persistSaved(saved.filter((item) => item.id !== id));
    if (target) onToast(`Deleted smart playlist “${target.name}”.`);
  };

  const removeSelectedSaved = () => {
    if (!selected?.savedId) return;
    const target = saved.find((item) => item.id === selected.savedId);
    persistSaved(saved.filter((item) => item.id !== selected.savedId));
    setSelected(null);
    if (target) onToast(`Deleted smart playlist “${target.name}”.`);
  };

  if (selected) {
    return (
      <>
        <SmartViewDetail
          rule={selected.rule}
          name={selected.name}
          savedId={selected.savedId}
          songs={songs}
          status={status}
          error={error}
          counts={counts}
          onRetry={() => setNonce((value) => value + 1)}
          onOpenSettings={onOpenSettings}
          onBack={() => setSelected(null)}
          player={player}
          onToast={onToast}
          onAddToPlaylist={onAddToPlaylist}
          onSave={() => setSavingOpen(true)}
          onDeleteSaved={removeSelectedSaved}
        />
        {savingOpen && (
          <PlaylistNameDialog
            title="NEW SMART PLAYLIST"
            heading="Save smart playlist"
            description="Give this automatic view a name. It stays saved on this computer and follows the rule as your library changes."
            nameLabel="SMART PLAYLIST NAME"
            placeholder="Late night favorites"
            initialName={selected.name}
            submitLabel="SAVE"
            onClose={() => setSavingOpen(false)}
            onSubmit={async (name) => {
              const entry: SavedSmartPlaylist = {
                id: `smart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
                name,
                rule: selected.rule,
                createdAt: Date.now(),
              };
              persistSaved([...saved, entry]);
              setSelected({ rule: selected.rule, name, savedId: entry.id });
              setSavingOpen(false);
              onToast(`Saved smart playlist “${name}”.`, 'success');
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="view smart-views-view">
      <ViewHeader
        eyebrow="LIBRARY // AUTOMATIC"
        title="Smart Views"
        subtitle="Rule-based views built from your Navidrome listening data."
      >
        <button
          type="button"
          className="btn small"
          onClick={() => setNonce((value) => value + 1)}
          disabled={status === 'loading'}
        >
          <RefreshCw size={14} aria-hidden="true" /> REFRESH
        </button>
      </ViewHeader>

      {status === 'error' ? (
        <ErrorState
          message={error ?? 'Smart views could not be loaded.'}
          onRetry={() => setNonce((value) => value + 1)}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <>
          <section className="smart-section">
            <SectionHeader title="Built-in views" meta={`${SMART_RULES.length}`} />
            <div className="smart-grid">
              {SMART_RULES.map((rule) => (
                <button
                  key={rule.id}
                  type="button"
                  className="smart-card"
                  onClick={() => setSelected({ rule: rule.id, name: rule.name })}
                >
                  <span className="smart-card-icon">
                    <RuleIcon rule={rule.id} size={22} />
                  </span>
                  <span className="smart-card-copy">
                    <span className="smart-card-name">{rule.name}</span>
                    <span className="smart-card-desc">{rule.description}</span>
                  </span>
                  <span className="smart-card-count">{countLabel(rule.id)}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="smart-section">
            <SectionHeader title="Saved smart playlists" meta={saved.length > 0 ? `${saved.length}` : undefined} />
            {saved.length === 0 ? (
              <div className="inline-empty smart-empty-note">
                No saved smart playlists yet. Open a built-in view and choose SAVE AS SMART PLAYLIST.
              </div>
            ) : (
              <div className="smart-grid">
                {saved.map((item) => {
                  const ruleInfo = getSmartRule(item.rule);
                  return (
                    <div key={item.id} className="smart-card-wrap">
                      <button
                        type="button"
                        className="smart-card smart-card-saved"
                        onClick={() => setSelected({ rule: item.rule, name: item.name, savedId: item.id })}
                      >
                        <span className="smart-card-icon">
                          <RuleIcon rule={item.rule} size={22} />
                        </span>
                        <span className="smart-card-copy">
                          <span className="smart-card-name">{item.name}</span>
                          <span className="smart-card-desc">Rule: {ruleInfo.name}</span>
                        </span>
                        <span className="smart-card-count">{countLabel(item.rule)}</span>
                      </button>
                      <button
                        type="button"
                        className="smart-card-delete"
                        onClick={() => removeSaved(item.id)}
                        aria-label={`Delete smart playlist ${item.name}`}
                        title="Delete smart playlist"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

interface SmartViewDetailProps {
  rule: SmartRuleId;
  name: string;
  savedId?: string;
  songs: Song[];
  status: LoadStatus;
  error: string | null;
  counts: Record<SmartRuleId, number>;
  onRetry: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
  player: PlayerControls;
  onToast: ToastFn;
  onAddToPlaylist: (song: Song) => void;
  onSave: () => void;
  onDeleteSaved: () => void;
}

function SmartViewDetail({
  rule,
  name,
  savedId,
  songs,
  status,
  error,
  counts,
  onRetry,
  onOpenSettings,
  onBack,
  player,
  onToast,
  onAddToPlaylist,
  onSave,
  onDeleteSaved,
}: SmartViewDetailProps) {
  const ruleInfo = getSmartRule(rule);
  const matches = useMemo(() => smartRuleSongs(songs, rule), [songs, rule]);
  const totalDuration = matches.reduce((sum, song) => sum + (song.duration || 0), 0);

  const playMatches = (shuffle: boolean) => {
    if (!matches.length) return;
    const list = shuffle ? shuffleCopy(matches) : matches;
    player.playSongs(list, 0);
    onToast(
      `${shuffle ? 'Shuffling' : 'Playing'} “${name}” — ${formatCount(matches.length, 'track')}.`,
      'success',
    );
  };

  const addSong = (song: Song) => {
    player.addToQueue([song]);
    onToast(`Added “${song.title}” to the playlist.`);
  };

  return (
    <div className="view detail-view smart-detail-view">
      <BackButton onClick={onBack} label="SMART VIEWS" />

      <section className="detail-hero smart-hero">
        <div className="detail-cover smart-detail-cover">
          <span className="smart-cover-art" aria-hidden="true">
            <RuleIcon rule={rule} size={68} />
          </span>
        </div>

        <div className="detail-info">
          <div className="eyebrow">
            SMART {savedId ? 'PLAYLIST' : 'VIEW'} // {ruleInfo.name.toUpperCase()}
          </div>
          <h1 className="detail-title">{name}</h1>
          <p className="detail-meta">
            {status === 'ready'
              ? `${formatCount(counts[rule], 'track')}${
                  totalDuration > 0 ? ` · ${formatLongDuration(totalDuration)}` : ''
                } · `
              : ''}
            {ruleInfo.description}
          </p>

          <div className="detail-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => playMatches(false)}
              disabled={status !== 'ready' || matches.length === 0}
            >
              <Play size={15} fill="currentColor" aria-hidden="true" /> PLAY VIEW
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => playMatches(true)}
              disabled={status !== 'ready' || matches.length === 0}
            >
              <Shuffle size={15} aria-hidden="true" /> SHUFFLE
            </button>
            {savedId ? (
              <button type="button" className="btn danger" onClick={onDeleteSaved}>
                <Trash2 size={14} aria-hidden="true" /> DELETE SMART PLAYLIST
              </button>
            ) : (
              <button type="button" className="btn" onClick={onSave} disabled={status !== 'ready'}>
                <Save size={14} aria-hidden="true" /> SAVE AS SMART PLAYLIST
              </button>
            )}
          </div>
        </div>
      </section>

      {status === 'loading' && <LoadingState label="BUILDING SMART VIEW…" />}
      {status === 'error' && (
        <ErrorState
          message={error ?? 'Smart views could not be loaded.'}
          onRetry={onRetry}
          onOpenSettings={onOpenSettings}
        />
      )}
      {status === 'ready' && matches.length === 0 && (
        <EmptyState
          icon={<RuleIcon rule={rule} size={28} />}
          title="No tracks match this view yet"
          text={ruleInfo.emptyText}
        />
      )}
      {status === 'ready' && matches.length > 0 && (
        <section className="detail-section">
          <TrackTable
            songs={matches}
            currentSongId={player.currentSong?.id}
            isPlaying={player.isPlaying}
            onPlay={(index) => player.playSongs(matches, index)}
            onAdd={addSong}
            onAddToPlaylist={onAddToPlaylist}
            showArtist
            showAlbum
          />
        </section>
      )}
    </div>
  );
}
