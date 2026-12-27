'use strict';

const DEFAULT_NAVIDROME_PORT = 4533;

function hasUrlScheme(value) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(String(value || '').trim());
}

function stripNavidromeSuffixes(pathname) {
  let current = String(pathname || '').replace(/\/+$/, '');
  let previous = '';
  while (current !== previous) {
    previous = current;
    current = current.replace(/\/(?:app|rest)(?:\/.*)?$/i, '');
  }
  return current;
}

function normalizeServerUrl(raw, scheme = 'http') {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Enter your Navidrome server address.');
  }
  let value = raw.trim();
  if (!hasUrlScheme(value)) value = `${scheme}://${value}`;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('That server address is not valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('The server address must start with http:// or https://.');
  }
  if (!parsed.hostname) throw new Error('That server address is not valid.');
  parsed.hash = '';
  parsed.search = '';
  /* Accept addresses copied from the web player (/app/) or the API (/rest/...). */
  parsed.pathname = stripNavidromeSuffixes(parsed.pathname) || '/';
  return parsed.toString().replace(/\/$/, '');
}

function parseHostInfo(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(hasUrlScheme(value) ? value : `http://${value}`);
    return { hostname: parsed.hostname.toLowerCase(), port: parsed.port };
  } catch {
    return null;
  }
}

function hasExplicitPort(raw) {
  const info = parseHostInfo(raw);
  return Boolean(info && info.port);
}

/* Private, local, and Tailscale addresses usually use HTTP; public names use HTTPS first. */
function isPrivateHost(raw) {
  const info = parseHostInfo(raw);
  if (!info) return true;
  let host = info.hostname;
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.ts.net') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }
  if (host === '::1') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  const second = host.match(/^172\.(\d+)\./);
  if (second) {
    const n = Number(second[1]);
    if (n >= 16 && n <= 31) return true;
  }
  const cgnat = host.match(/^100\.(\d+)\./);
  if (cgnat) {
    const n = Number(cgnat[1]);
    if (n >= 64 && n <= 127) return true;
  }
  if (/^(?:fc|fd)[0-9a-f]{2}:/i.test(host) || /^fe80:/i.test(host)) return true;
  return false;
}

function preferredSchemes(raw) {
  return isPrivateHost(raw) ? ['http', 'https'] : ['https', 'http'];
}

function makeUrl(base, { port, pathname } = {}) {
  const url = new URL(base);
  if (port !== undefined) url.port = port ? String(port) : '';
  if (pathname !== undefined) url.pathname = pathname || '/';
  return url.toString().replace(/\/$/, '');
}

/*
 * Candidate base URLs in the order the app should try them:
 * the address as given, /navidrome when no path is given, and port 4533 when
 * no port is given.
 */
function buildCandidateUrls(raw, scheme = 'http') {
  const base = normalizeServerUrl(raw, scheme);
  const parsed = new URL(base);
  const path = parsed.pathname.replace(/\/+$/, '');
  const explicitPort = hasExplicitPort(raw);
  const results = [];
  const add = (value) => {
    if (!value) return;
    const key = value.toLowerCase();
    if (!results.some((item) => item.toLowerCase() === key)) results.push(value);
  };

  add(makeUrl(base, { pathname: path || '/' }));
  if (!path) add(makeUrl(base, { pathname: '/navidrome' }));

  if (!explicitPort) {
    if (path) {
      add(makeUrl(base, { port: DEFAULT_NAVIDROME_PORT, pathname: path }));
    } else {
      add(makeUrl(base, { port: DEFAULT_NAVIDROME_PORT, pathname: '/' }));
      add(makeUrl(base, { port: DEFAULT_NAVIDROME_PORT, pathname: '/navidrome' }));
    }
  }
  return results;
}

/* Turn a redirect to a web player address such as /navidrome/app/ into /navidrome. */
function baseUrlFromUiAddress(address) {
  if (!address) return null;
  try {
    const parsed = new URL(address);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!/\/app(?:\/|$)/i.test(pathname)) return null;
    parsed.pathname = stripNavidromeSuffixes(pathname) || '/';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

module.exports = {
  DEFAULT_NAVIDROME_PORT,
  hasUrlScheme,
  stripNavidromeSuffixes,
  normalizeServerUrl,
  isPrivateHost,
  preferredSchemes,
  buildCandidateUrls,
  baseUrlFromUiAddress,
};
