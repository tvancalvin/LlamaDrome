export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function formatTime(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '0:00';
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Format a duration for album headers: "42 min" or "1 hr 08 min". */
export function formatLongDuration(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
  const totalMinutes = Math.round(value / 60);
  if (totalMinutes < 1) return 'under 1 min';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
  return `${totalMinutes} min`;
}

export function formatCount(value: number | undefined | null, singular: string, plural?: string): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return `${formatNumber(n)} ${n === 1 ? singular : plural ?? `${singular}s`}`;
}

const numberFormatter = new Intl.NumberFormat('en-US');

export function formatNumber(value: number): string {
  return numberFormatter.format(Number.isFinite(value) ? value : 0);
}

export function pad2(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

export function getGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

const FALLBACK_GRADIENTS: Array<[string, string, string]> = [
  ['#0f6b73', '#0a2a3d', '#7ef7a7'],
  ['#7a2c6b', '#2a113d', '#ffb45e'],
  ['#285a9e', '#0c1b3f', '#6aecff'],
  ['#7a4316', '#2c1709', '#ffd86b'],
  ['#2f6b3c', '#0c2a24', '#d7ff6a'],
  ['#5f3b8c', '#1d1038', '#ff8ad8'],
  ['#8a2c3c', '#320d19', '#ffcf8a'],
  ['#1c566b', '#081d2a', '#ffd166'],
];

export interface FallbackPalette {
  from: string;
  to: string;
  accent: string;
}

export function fallbackPalette(seed: string): FallbackPalette {
  const [from, to, accent] = FALLBACK_GRADIENTS[hashString(seed || 'winamp') % FALLBACK_GRADIENTS.length];
  return { from, to, accent };
}

export function shuffleCopy<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'Something went wrong. Try again.';
}

/** Turn a Navidrome address into a short label such as "host/navidrome". */
export function serverLabelFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}
