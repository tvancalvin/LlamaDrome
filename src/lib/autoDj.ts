/* Auto DJ: recent-played memory and candidate scoring. */
import type { Song } from '../types';

export const RECENT_STORAGE_KEY = 'winamp.player.recent.v1';
export const RECENT_LIMIT = 100;
export const AUTODJ_COUNT = 10;
export const AUTODJ_SEED_COUNT = 5;
export const AUTODJ_ARTIST_SPACING = 3;

let recentCache: Song[] | null = null;

function isStoredSong(value: unknown): value is Song {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Record<string, unknown>;
  return typeof raw.id === 'string' && raw.id.length > 0;
}

function readRecent(): Song[] {
  if (recentCache) return recentCache;
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    recentCache = Array.isArray(parsed) ? parsed.filter(isStoredSong).slice(0, RECENT_LIMIT) : [];
  } catch {
    recentCache = [];
  }
  return recentCache;
}

export function loadRecentSongs(): Song[] {
  return readRecent().slice();
}

/* Remember a track that started playing. The newest track is first. */
export function rememberPlayedSong(song: Song): void {
  if (!song.id || song.radioStationId) return;
  const next = [song, ...readRecent().filter((item) => item.id !== song.id)].slice(0, RECENT_LIMIT);
  recentCache = next;
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* recent history is optional */
  }
}

function artistKey(song: Song): string {
  return (song.artistId || song.artist || '').trim().toLowerCase();
}

function albumKey(song: Song): string {
  return (song.albumId || song.album || '').trim().toLowerCase();
}

function genreTokens(song: Song): Set<string> {
  const tokens = new Set<string>();
  for (const part of (song.genre ?? '').split(/[,;/|]/)) {
    const token = part.trim().toLowerCase();
    if (token) tokens.add(token);
  }
  return tokens;
}

/* Seeds are the current track plus the most recent older tracks. */
export function buildAutoDjSeeds(current: Song, recent: Song[]): Song[] {
  const seeds: Song[] = [current];
  for (const item of recent) {
    if (seeds.length >= AUTODJ_SEED_COUNT) break;
    if (!item.id || item.radioStationId || item.id === current.id) continue;
    if (seeds.some((seed) => seed.id === item.id)) continue;
    seeds.push(item);
  }
  return seeds;
}

/* The current track counts most, older seeds fade with distance. */
export function seedWeight(index: number): number {
  return Math.max(1, 4 - index * 0.75);
}

export interface AutoDjPool {
  weight: number;
  songs: Song[];
}

export interface PickAutoDjInput {
  current: Song;
  recent: Song[];
  excludedIds: Set<string>;
  recentIds: Set<string>;
  pools: AutoDjPool[];
  library?: Song[];
  count?: number;
  artistSpacing?: number;
  /* When false, return only songs that pass the spacing rules. */
  allowRelax?: boolean;
  rng?: () => number;
}

export function pickAutoDjSongs(input: PickAutoDjInput): Song[] {
  const count = input.count ?? AUTODJ_COUNT;
  const spacing = Math.max(0, input.artistSpacing ?? AUTODJ_ARTIST_SPACING);
  const rng = input.rng ?? Math.random;

  const seedSongs = [input.current, ...input.recent.filter((item) => item.id !== input.current.id)].slice(
    0,
    AUTODJ_SEED_COUNT,
  );
  const seedArtists = new Set(seedSongs.map(artistKey).filter(Boolean));
  const seedAlbums = new Set(seedSongs.map(albumKey).filter(Boolean));
  const currentGenres = genreTokens(input.current);

  const entries = new Map<string, { song: Song; score: number }>();
  const add = (song: Song, base: number) => {
    if (!song.id || song.radioStationId) return;
    if (input.excludedIds.has(song.id) || input.recentIds.has(song.id)) return;
    const existing = entries.get(song.id);
    if (existing) {
      existing.score += base;
      return;
    }
    entries.set(song.id, { song, score: base });
  };
  for (const pool of input.pools) {
    for (const song of pool.songs) add(song, pool.weight);
  }
  for (const song of input.library ?? []) add(song, -2);

  for (const entry of entries.values()) {
    const song = entry.song;
    const artist = artistKey(song);
    const album = albumKey(song);
    let bonus = rng() * 1.5;
    if (artist && seedArtists.has(artist)) bonus += 0.6;
    if (album && seedAlbums.has(album)) bonus += 1.5;
    for (const token of genreTokens(song)) {
      if (currentGenres.has(token)) {
        bonus += 1;
        break;
      }
    }
    if (song.starred) bonus += 0.8;
    if (!song.playCount && !song.lastPlayed) bonus += 0.7;
    entry.score += bonus;
  }

  const pushArtist = (list: string[], artist: string) => {
    if (!artist || spacing <= 0) return;
    list.push(artist);
    while (list.length > spacing) list.shift();
  };

  /* The most recent tracks block their artists for the next few slots. */
  const blockedArtists: string[] = [];
  for (const seed of seedSongs.slice(0, spacing).reverse()) {
    pushArtist(blockedArtists, artistKey(seed));
  }
  let lastAlbum = albumKey(seedSongs[0]);

  const remaining = new Map(entries);
  const picked: Song[] = [];
  const take = (allowBlockedArtist: boolean, preventSameAlbum: boolean): boolean => {
    let bestId: string | null = null;
    let bestScore = -Infinity;
    for (const [id, entry] of remaining) {
      const artist = artistKey(entry.song);
      if (!allowBlockedArtist && artist && blockedArtists.includes(artist)) continue;
      if (preventSameAlbum && lastAlbum && albumKey(entry.song) === lastAlbum) continue;
      if (entry.score > bestScore) {
        bestScore = entry.score;
        bestId = id;
      }
    }
    if (bestId === null) return false;
    const entry = remaining.get(bestId);
    if (!entry) return false;
    remaining.delete(bestId);
    picked.push(entry.song);
    pushArtist(blockedArtists, artistKey(entry.song));
    lastAlbum = albumKey(entry.song);
    return true;
  };

  while (picked.length < count) {
    if (take(false, true)) continue;
    if (input.allowRelax === false) break;
    if (take(true, true)) continue;
    if (take(true, false)) continue;
    break;
  }

  return picked;
}
