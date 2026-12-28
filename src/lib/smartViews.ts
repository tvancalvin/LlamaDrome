import type { Song } from '../types';

export type SmartRuleId =
  | 'neverPlayed'
  | 'recentlyPlayed'
  | 'topRated'
  | 'mostPlayed'
  | 'longSongs'
  | 'addedThisMonth';

export interface SmartRule {
  id: SmartRuleId;
  name: string;
  description: string;
  emptyText: string;
}

export interface SavedSmartPlaylist {
  id: string;
  name: string;
  rule: SmartRuleId;
  createdAt: number;
}

const LONG_SONG_SECONDS = 7 * 60;
const STORAGE_KEY = 'llamadrome.smartPlaylists.v1';

export const SMART_RULES: SmartRule[] = [
  {
    id: 'neverPlayed',
    name: 'Never played',
    description: 'Tracks with zero plays in your library.',
    emptyText: 'You have played every track in your library at least once.',
  },
  {
    id: 'recentlyPlayed',
    name: 'Recently played',
    description: 'Tracks you played most recently, newest first.',
    emptyText: 'Nothing has been played yet. Play a track and it will show up here.',
  },
  {
    id: 'topRated',
    name: 'Top rated',
    description: 'Your highest rated tracks, sorted by star rating.',
    emptyText: 'No rated tracks yet. Rate tracks in Navidrome and they will show up here.',
  },
  {
    id: 'mostPlayed',
    name: 'Most played',
    description: 'Tracks with the highest play count.',
    emptyText: 'No play counts yet. Play a track and it will show up here.',
  },
  {
    id: 'longSongs',
    name: 'Long songs',
    description: 'Tracks that are 7 minutes or longer.',
    emptyText: 'No tracks in your library are 7 minutes or longer.',
  },
  {
    id: 'addedThisMonth',
    name: 'Added this month',
    description: 'Tracks added to your library in the current month.',
    emptyText: 'No tracks were added to your library this month.',
  },
];

const RULE_IDS = new Set<SmartRuleId>(SMART_RULES.map((rule) => rule.id));

export function isSmartRuleId(value: unknown): value is SmartRuleId {
  return typeof value === 'string' && RULE_IDS.has(value as SmartRuleId);
}

export function getSmartRule(rule: SmartRuleId): SmartRule {
  return SMART_RULES.find((item) => item.id === rule) ?? SMART_RULES[0];
}

function dateValue(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function byTitle(a: Song, b: Song): number {
  return (
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) ||
    a.artist.localeCompare(b.artist, undefined, { sensitivity: 'base' })
  );
}

export function smartRuleSongs(songs: Song[], rule: SmartRuleId, now = new Date()): Song[] {
  switch (rule) {
    case 'neverPlayed':
      return songs
        .filter((song) => (song.playCount ?? 0) <= 0)
        .sort((a, b) => dateValue(b.created) - dateValue(a.created) || byTitle(a, b));
    case 'recentlyPlayed':
      return songs
        .filter((song) => Boolean(song.lastPlayed) && dateValue(song.lastPlayed) > 0)
        .sort((a, b) => dateValue(b.lastPlayed) - dateValue(a.lastPlayed) || byTitle(a, b));
    case 'topRated':
      return songs
        .filter((song) => (song.userRating ?? 0) > 0)
        .sort(
          (a, b) =>
            (b.userRating ?? 0) - (a.userRating ?? 0) ||
            (b.playCount ?? 0) - (a.playCount ?? 0) ||
            byTitle(a, b),
        );
    case 'mostPlayed':
      return songs
        .filter((song) => (song.playCount ?? 0) > 0)
        .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0) || byTitle(a, b));
    case 'longSongs':
      return songs
        .filter((song) => (song.duration ?? 0) >= LONG_SONG_SECONDS)
        .sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0) || byTitle(a, b));
    case 'addedThisMonth': {
      const year = now.getFullYear();
      const month = now.getMonth();
      return songs
        .filter((song) => {
          const time = dateValue(song.created);
          if (!time) return false;
          const date = new Date(time);
          return date.getFullYear() === year && date.getMonth() === month;
        })
        .sort((a, b) => dateValue(b.created) - dateValue(a.created) || byTitle(a, b));
    }
    default:
      return [];
  }
}

export function smartRuleCounts(songs: Song[], now = new Date()): Record<SmartRuleId, number> {
  const counts = {} as Record<SmartRuleId, number>;
  for (const rule of SMART_RULES) counts[rule.id] = smartRuleSongs(songs, rule.id, now).length;
  return counts;
}

export function loadSavedSmartPlaylists(): SavedSmartPlaylist[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: SavedSmartPlaylist[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const name = typeof record.name === 'string' ? record.name.trim() : '';
      if (!name || !isSmartRuleId(record.rule)) continue;
      items.push({
        id:
          typeof record.id === 'string' && record.id
            ? record.id
            : `smart-${Math.random().toString(36).slice(2, 10)}`,
        name: name.slice(0, 120),
        rule: record.rule,
        createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : Date.now(),
      });
    }
    return items;
  } catch {
    return [];
  }
}

export function saveSavedSmartPlaylists(items: SavedSmartPlaylist[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* Keep the in-memory list if local storage is unavailable. */
  }
}
