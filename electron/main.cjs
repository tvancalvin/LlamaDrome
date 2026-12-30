'use strict';

const { relaunchForX11 } = require('./linux-launch.cjs');

/* On Wayland, XWayland lets the player windows keep their saved positions. */
if (relaunchForX11()) process.exit(0);

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  safeStorage,
  screen,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const {
  baseUrlFromUiAddress,
  buildCandidateUrls,
  hasUrlScheme,
  normalizeServerUrl,
  preferredSchemes,
} = require('./server-url.cjs');

const { migrateLegacyAppData } = require('./user-data.cjs');

const APP_NAME = 'LlamaDrome';
const API_VERSION = '1.16.1';
const CLIENT_NAME = 'LlamaDrome';
const ALLOWED_ENDPOINTS = new Set([
  'ping',
  'getAlbumList2',
  'getAlbum',
  'getArtist',
  'getArtists',
  'getGenres',
  'getStarred2',
  'search3',
  'getRandomSongs',
  'getPlaylists',
  'getPlaylist',
  'createPlaylist',
  'updatePlaylist',
  'deletePlaylist',
  'star',
  'unstar',
  'scrobble',
  'getSimilarSongs2',
  'getInternetRadioStations',
]);
const AUX_ROLES = ['library', 'playlist', 'visualizer'];
/* The Player and its Equalizer panel share one fixed-width window. */
const PLAYER_COMPACT_WIDTH = 392;
const PLAYER_COMPACT_HEIGHT = 258;
const EQUALIZER_PANEL_HEIGHT = 198;
const PLAYER_RESIZE_DURATION = 180;
const CONNECT_MIN_WIDTH = 940;
const CONNECT_MIN_HEIGHT = 600;
const LIBRARY_MIN_WIDTH = 820;
const LIBRARY_MIN_HEIGHT = 430;
const PLAYLIST_MIN_WIDTH = 560;
const PLAYLIST_MIN_HEIGHT = 250;
const DEFAULT_PLAYLIST_WIDTH = 760;
const VISUALIZER_MIN_WIDTH = 480;
const VISUALIZER_MIN_HEIGHT = 320;
const VISUALIZER_DEFAULT_WIDTH = 780;
const VISUALIZER_DEFAULT_HEIGHT = 480;
const AUX_CLOSE_COMMANDS = {
  library: { type: 'setLibraryOpen', value: false },
  playlist: { type: 'setPlaylistOpen', value: false },
  visualizer: { type: 'setVisualizerOpen', value: false },
};
const PLAYER_COMMAND_TYPES = new Set([
  'playSongs',
  'playAt',
  'addToQueue',
  'randomizeQueue',
  'removeIndices',
  'clearQueue',
  'togglePlay',
  'playPauseOrMix',
  'pauseIfPlaying',
  'stop',
  'playNext',
  'nextOrMix',
  'ejectMix',
  'previous',
  'seek',
  'seekBy',
  'setVolume',
  'setBalance',
  'toggleMute',
  'toggleShuffle',
  'setShuffle',
  'cycleRepeat',
  'setRepeat',
  'toggleAutoDj',
  'cycleCrossfade',
  'setEqEnabled',
  'toggleEq',
  'setEqOpen',
  'setEqGain',
  'setPreamp',
  'applyPreset',
  'resetEq',
  'setReplayGainMode',
  'setPlaylistOpen',
  'setLibraryOpen',
  'setVisualizerOpen',
]);

let mainWindow = null;
let mediaServer = null;
let mediaBase = '';
let currentAuth = null;
let currentServerInfo = null;
let savedOnDisk = false;
let desktopMode = false;
let quitting = false;
let lastPlayerState = null;
let auxWindows = { library: null, playlist: null, visualizer: null };
let windowStates = {};
let equalizerPanelOpen = true;
let playerResizeTimer = null;
let playerResizeToken = 0;
let playerMoveIgnoreUntil = 0;
let playerStateWaiters = [];
/*
 * On X11, a frameless window can map slightly larger and shifted from the
 * requested bounds. Keep the Player window's requested position and size
 * calibration so saved positions do not drift and resizes hit the target size.
 */
const playerFrame = {
  requested: null,
  target: null,
  actual: null,
  offset: null,
  widthDelta: 0,
  heightDelta: 0,
  calibrated: false,
  fitting: false,
  fitToken: 0,
  resizing: false,
};
let windowSaveTimer = null;
let pendingFocusRole = null;
let pendingLibraryAlbum = null;
let tray = null;
let hiddenToTray = false;
let exitOnPlayerClose = true;
let mprisPlayer = null;
let mprisCurrentTrackId = '';

app.setName(APP_NAME);

/* Group the Windows taskbar button and notifications under the installer app ID. */
if (process.platform === 'win32') app.setAppUserModelId('net.tvsn.llamadrome');

/* Bring saved login, window positions and settings over from the old app name. */
migrateLegacyAppData();

/* ------------------------------------------------------------------ */
/* Server URLs and Subsonic requests                                   */
/* ------------------------------------------------------------------ */

function buildSubsonicUrl(auth, endpoint, params = {}, json = true) {
  const url = new URL(`${auth.url}/rest/${endpoint}`);
  const query = url.searchParams;
  query.set('u', auth.username);
  query.set('t', auth.token);
  query.set('s', auth.salt);
  query.set('v', API_VERSION);
  query.set('c', CLIENT_NAME);
  if (json) query.set('f', 'json');
  for (const [key, rawValue] of Object.entries(params || {})) {
    if (rawValue === undefined || rawValue === null) continue;
    if (Array.isArray(rawValue)) {
      for (const item of rawValue) query.append(key, String(item));
    } else {
      query.append(key, String(rawValue));
    }
  }
  return url.toString();
}

function serverHost(auth) {
  try {
    const parsed = new URL(auth.url);
    const suffix = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return `${parsed.host}${suffix}`;
  } catch {
    return auth.url;
  }
}

function friendlyApiError(code, message) {
  switch (code) {
    case 40:
      return 'Wrong username or password. Check the details and try again.';
    case 44:
      return 'The API key was rejected. Check the key and try again.';
    case 50:
      return 'This user is not allowed to use this feature on the server.';
    case 70:
      return 'That item is not in the library, or this user cannot access it.';
    default:
      return message || `Navidrome reported an error (code ${code ?? 'unknown'}).`;
  }
}

/* Long playlist requests go as a form POST so proxies do not reject the URL. */
const MAX_GET_URL_LENGTH = 2000;

function subsonicFormBody(params = {}) {
  const body = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(params || {})) {
    if (rawValue === undefined || rawValue === null) continue;
    if (Array.isArray(rawValue)) {
      for (const item of rawValue) body.append(key, String(item));
    } else {
      body.append(key, String(rawValue));
    }
  }
  return body.toString();
}

async function subsonicRequest(auth, endpoint, params = {}, options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000;
  const url = buildSubsonicUrl(auth, endpoint, params, true);
  const usePost = url.length > MAX_GET_URL_LENGTH;
  const requestUrl = usePost ? buildSubsonicUrl(auth, endpoint, {}, true) : url;
  const headers = { Accept: 'application/json' };
  const init = { headers, signal: AbortSignal.timeout(timeoutMs) };
  if (usePost) {
    init.method = 'POST';
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    init.body = subsonicFormBody(params);
  }
  let response;
  try {
    response = await fetch(requestUrl, init);
  } catch (error) {
    const name = error && error.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      return {
        ok: false,
        error: {
          kind: 'network',
          message: 'The server took too long to answer. Check that it is running and reachable, then try again.',
        },
      };
    }
    const causeCode = error && error.cause && error.cause.code ? String(error.cause.code) : '';
    let message;
    if (['ERR_SSL_WRONG_VERSION_NUMBER', 'ERR_SSL_UNEXPECTED_RECORD', 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION', 'EPROTO'].includes(causeCode)) {
      message = `${serverHost(auth)} did not answer with HTTPS. Change the server address to start with http://.`;
    } else if (['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED'].includes(causeCode)) {
      message = `The HTTPS certificate for ${serverHost(auth)} is not trusted. Check the server address, or use http:// for a local server.`;
    } else {
      message = `Could not reach ${serverHost(auth)}${causeCode ? ` (${causeCode})` : ''}. Check the address and your network connection.`;
    }
    return { ok: false, error: { kind: 'network', message } };
  }

  const redirectBase = baseUrlFromUiAddress(response.url);
  /* The base address after any redirect, so later requests skip the redirect. */
  let finalBase;
  try {
    finalBase = normalizeServerUrl(response.url);
  } catch {
    finalBase = undefined;
  }

  if (!response.ok) {
    let message;
    if (response.status === 404) {
      message = 'The server answered 404. Check the server address, including any base path such as /navidrome.';
    } else if (response.status === 401 || response.status === 403) {
      message = 'The server refused the request. Check the username, password, and server permissions.';
    } else if (response.status === 429) {
      message = 'The server is handling too many requests. Wait a minute and try again.';
    } else {
      message = `The server answered with HTTP ${response.status}. Try again shortly.`;
    }
    return {
      ok: false,
      error: { kind: 'server', message, httpStatus: response.status },
      discoveryUrl: redirectBase || undefined,
    };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return {
      ok: false,
      error: {
        kind: 'server',
        message: 'This address did not return a Navidrome API response. Check the server address, including any base path.',
      },
      discoveryUrl: redirectBase || undefined,
    };
  }

  const body = payload && payload['subsonic-response'];
  if (!body) {
    return {
      ok: false,
      error: {
        kind: 'server',
        message: 'This address did not return a Navidrome API response. Check the server address, including any base path.',
      },
      discoveryUrl: redirectBase || undefined,
    };
  }
  if (body.status !== 'ok') {
    const code = body.error && body.error.code;
    const message = friendlyApiError(code, body.error && body.error.message);
    return {
      ok: false,
      error: {
        kind: code === 40 || code === 43 || code === 44 ? 'auth' : 'api',
        code,
        message,
      },
      finalBase,
    };
  }
  return { ok: true, data: body, finalBase };
}

/* Pick the most useful failure to show when no Navidrome server was found. */
function pickConnectError(current, candidate) {
  const rank = (result) => {
    const error = result && result.error;
    if (!error) return 0;
    const message = error.message || '';
    if (message.includes('did not answer with HTTPS') || message.includes('certificate')) return 3;
    if (error.kind !== 'network') return 2;
    return 1;
  };
  if (!candidate) return current;
  if (!current) return candidate;
  return rank(candidate) >= rank(current) ? candidate : current;
}

function isNavidromeAnswer(result) {
  return Boolean(result && (result.ok || (result.error && typeof result.error.code === 'number')));
}

function originOf(address) {
  try {
    return new URL(address).origin;
  } catch {
    return address;
  }
}

/*
 * Find the working server address, then log in. Address probing uses a
 * throwaway login so the real token is only sent to the chosen Navidrome URL.
 */
async function resolveServerConnection(rawUrl, username, salt, token, timeoutMs = 15000) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) throw new Error('Enter your Navidrome server address.');
  const explicitScheme = hasUrlScheme(trimmed);
  if (explicitScheme && !/^https?:\/\//i.test(trimmed)) {
    normalizeServerUrl(trimmed);
  }
  const schemes = explicitScheme ? [null] : preferredSchemes(trimmed);
  const probeAuth = {
    username: 'llamadrome-discovery',
    salt: 'llamadrome-discovery',
    token: '00000000000000000000000000000000',
  };
  const tried = new Set();
  const failedOrigins = new Set();
  const deadline = Date.now() + 16000;
  let bestFailure = null;
  let foundUrl = null;

  for (const scheme of schemes) {
    let queue;
    try {
      queue = buildCandidateUrls(trimmed, scheme || 'http');
    } catch (error) {
      if (explicitScheme) throw error;
      continue;
    }

    while (queue.length > 0) {
      if (Date.now() >= deadline) break;
      const candidate = queue.shift();
      const key = candidate.toLowerCase();
      if (tried.has(key) || failedOrigins.has(originOf(candidate))) continue;
      tried.add(key);
      const probeTimeout = Math.max(800, Math.min(5000, deadline - Date.now()));
      const result = await subsonicRequest({ url: candidate, ...probeAuth }, 'ping', {}, { timeoutMs: probeTimeout });
      if (isNavidromeAnswer(result)) {
        /* Save the address after any redirect, so POST saves reach the server directly. */
        foundUrl = result.finalBase || candidate;
        break;
      }
      if (result.error && result.error.kind === 'network') {
        failedOrigins.add(originOf(candidate));
      }
      if (result.discoveryUrl) {
        const discoveredKey = result.discoveryUrl.toLowerCase();
        if (!tried.has(discoveredKey) && !queue.some((item) => item.toLowerCase() === discoveredKey)) {
          queue.unshift(result.discoveryUrl);
        }
      }
      bestFailure = pickConnectError(bestFailure, result);
    }
    if (foundUrl) break;
    if (Date.now() >= deadline) break;
  }

  if (!foundUrl) {
    return {
      ok: false,
      auth: null,
      result: bestFailure || {
        ok: false,
        error: { kind: 'network', message: 'Could not reach the server. Check the address and your network connection.' },
      },
    };
  }

  const auth = { url: foundUrl, username, salt, token, sessionId: `${foundUrl}|${username}` };
  const result = await subsonicRequest(auth, 'ping', {}, { timeoutMs });
  return { ok: result.ok, auth, result };
}

function serverInfoFromPing(data) {
  return {
    type: typeof data.type === 'string' ? data.type : 'Navidrome',
    serverVersion: typeof data.serverVersion === 'string' ? data.serverVersion : '',
    apiVersion: typeof data.version === 'string' ? data.version : '',
    openSubsonic: Boolean(data.openSubsonic),
  };
}

/* ------------------------------------------------------------------ */
/* Saved login                                                         */
/* ------------------------------------------------------------------ */

function authFilePath() {
  return path.join(app.getPath('userData'), 'auth.json');
}

function isValidAuth(value) {
  return Boolean(
    value &&
      typeof value.url === 'string' &&
      typeof value.username === 'string' &&
      typeof value.salt === 'string' &&
      typeof value.token === 'string',
  );
}

/* A login saved before sessionId existed uses the old URL|username key. */
function sessionIdFor(auth) {
  return typeof auth.sessionId === 'string' && auth.sessionId
    ? auth.sessionId
    : `${auth.url}|${auth.username}`;
}

function saveAuthToDisk(auth) {
  const raw = JSON.stringify(auth);
  const file = { version: 1 };
  try {
    if (safeStorage.isEncryptionAvailable()) {
      file.mode = 'safeStorage';
      file.data = safeStorage.encryptString(raw).toString('base64');
    } else {
      file.mode = 'base64';
      file.data = Buffer.from(raw, 'utf8').toString('base64');
    }
    const target = authFilePath();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(file), { mode: 0o600 });
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      /* best effort on filesystems without chmod */
    }
    savedOnDisk = true;
  } catch (error) {
    console.error('Could not save login:', error);
    savedOnDisk = false;
  }
}

function loadAuthFromDisk() {
  try {
    const target = authFilePath();
    if (!fs.existsSync(target)) return null;
    const file = JSON.parse(fs.readFileSync(target, 'utf8'));
    let raw;
    if (file.mode === 'safeStorage') {
      raw = safeStorage.decryptString(Buffer.from(file.data, 'base64'));
    } else {
      raw = Buffer.from(file.data, 'base64').toString('utf8');
    }
    const auth = JSON.parse(raw);
    if (!isValidAuth(auth)) return null;
    savedOnDisk = true;
    return {
      url: auth.url,
      username: auth.username,
      salt: auth.salt,
      token: auth.token,
      sessionId: sessionIdFor(auth),
    };
  } catch (error) {
    console.error('Could not load saved login:', error && error.message);
    return null;
  }
}

function clearSavedAuth() {
  try {
    fs.rmSync(authFilePath(), { force: true });
  } catch {
    /* ignore */
  }
  savedOnDisk = false;
}

function publicAuth(auth) {
  if (!auth) return null;
  return { url: auth.url, username: auth.username, remember: savedOnDisk, sessionId: sessionIdFor(auth) };
}

/* ------------------------------------------------------------------ */
/* Local media bridge (audio stream + cover art)                       */
/* ------------------------------------------------------------------ */

function sendText(res, status, text) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

/* Only this app's own pages may read media from the loopback bridge. */
function allowedMediaOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return '';
  if (origin === 'null') return 'null';
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    try {
      if (new URL(devUrl).origin === origin) return origin;
    } catch {
      /* ignore a bad dev server URL */
    }
  }
  return null;
}

let radioStationsCache = { key: '', at: 0, stations: new Map() };

async function findRadioStation(stationId) {
  const key = `${currentAuth.url}|${currentAuth.username}`;
  if (radioStationsCache.key !== key || Date.now() - radioStationsCache.at > 30000) {
    const result = await subsonicRequest(currentAuth, 'getInternetRadioStations', {}, { timeoutMs: 15000 });
    if (!result.ok) {
      const error = new Error(result.error && result.error.message ? result.error.message : 'Could not load radio stations.');
      error.kind = 'api';
      throw error;
    }
    const raw = result.data.internetRadioStations && result.data.internetRadioStations.internetRadioStation;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const stations = new Map();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' ? item.id : String(item.id ?? '');
      const streamUrl = typeof item.streamUrl === 'string' ? item.streamUrl.trim() : '';
      if (!id || !streamUrl) continue;
      stations.set(id, {
        id,
        name: typeof item.name === 'string' && item.name ? item.name : 'Radio station',
        streamUrl,
      });
    }
    radioStationsCache = { key, at: Date.now(), stations };
  }
  return radioStationsCache.stations.get(stationId) || null;
}

async function proxyRadioStream(req, res, stationId) {
  let station;
  try {
    station = await findRadioStation(stationId);
  } catch (error) {
    sendText(res, 502, error && error.message ? error.message : 'Could not load radio stations from Navidrome.');
    return;
  }
  if (!station) {
    sendText(res, 404, 'That radio station is not on your Navidrome server.');
    return;
  }
  let streamUrl;
  try {
    streamUrl = new URL(station.streamUrl);
  } catch {
    sendText(res, 502, 'This radio station has an invalid stream address.');
    return;
  }
  if (streamUrl.protocol !== 'http:' && streamUrl.protocol !== 'https:') {
    sendText(res, 502, 'This radio station has an unsupported stream address.');
    return;
  }

  const controller = new AbortController();
  let nodeStream = null;
  res.once('close', () => {
    if (nodeStream) nodeStream.destroy();
    if (!res.writableEnded) controller.abort();
  });
  try {
    const upstream = await fetch(streamUrl.toString(), {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: { Accept: '*/*' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!upstream.ok) {
      sendText(res, 502, `The radio station answered with HTTP ${upstream.status}.`);
      return;
    }
    const headers = {
      'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg',
      'Cache-Control': 'no-store',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD' || !upstream.body) {
      res.end();
      return;
    }
    nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.destroy();
    });
    nodeStream.pipe(res);
  } catch (error) {
    if (controller.signal.aborted) {
      if (!res.headersSent) res.destroy();
      return;
    }
    if (!res.headersSent) {
      sendText(res, 502, 'Could not reach this radio station. Check your network connection and try again.');
    } else if (!res.writableEnded) {
      res.destroy();
    }
  }
}

async function handleMediaRequest(req, res) {
  const allowedOrigin = allowedMediaOrigin(req);
  if (allowedOrigin === null) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Forbidden');
    return;
  }
  res.setHeader('Vary', 'Origin');
  if (allowedOrigin) res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Range',
    });
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method not allowed');
    return;
  }
  if (!currentAuth) {
    sendText(res, 503, 'Not connected to Navidrome');
    return;
  }

  let parsed;
  try {
    parsed = new URL(req.url, mediaBase);
  } catch {
    sendText(res, 400, 'Bad request');
    return;
  }
  const id = parsed.searchParams.get('id');
  if (!id) {
    sendText(res, 400, 'Missing media id');
    return;
  }
  if (parsed.pathname === '/radio') {
    await proxyRadioStream(req, res, id);
    return;
  }

  let endpoint;
  const params = { id };
  if (parsed.pathname === '/stream') {
    endpoint = 'stream';
  } else if (parsed.pathname === '/cover') {
    endpoint = 'getCoverArt';
    const size = Number(parsed.searchParams.get('size'));
    if (Number.isFinite(size) && size > 0) {
      params.size = Math.max(32, Math.min(1400, Math.round(size)));
    }
  } else {
    sendText(res, 404, 'Not found');
    return;
  }

  const target = buildSubsonicUrl(currentAuth, endpoint, params, false);
  const controller = new AbortController();
  let nodeStream = null;
  res.once('close', () => {
    if (nodeStream) nodeStream.destroy();
    if (!res.writableEnded) controller.abort();
  });

  const upstreamHeaders = {};
  if (req.headers.range) upstreamHeaders.Range = req.headers.range;

  try {
    const upstream = await fetch(target, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });

    const headers = {
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': parsed.pathname === '/cover' ? 'private, max-age=3600' : 'no-store',
    };
    for (const name of ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const value = upstream.headers.get(name);
      if (value) headers[name] = value;
    }
    if (upstream.status === 429) {
      const retryAfter = upstream.headers.get('retry-after');
      if (retryAfter) headers['Retry-After'] = retryAfter;
    }
    res.writeHead(upstream.status, headers);

    if (req.method === 'HEAD' || !upstream.body) {
      res.end();
      return;
    }
    nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.destroy();
    });
    nodeStream.pipe(res);
  } catch (error) {
    if (controller.signal.aborted) {
      if (!res.headersSent) res.destroy();
      return;
    }
    if (!res.headersSent) {
      sendText(res, 502, 'Could not fetch this media from Navidrome.');
    } else if (!res.writableEnded) {
      res.destroy();
    }
  }
}

function startMediaServer() {
  return new Promise((resolve, reject) => {
    mediaServer = http.createServer((req, res) => {
      handleMediaRequest(req, res).catch(() => {
        if (!res.headersSent) sendText(res, 500, 'Media bridge error');
        else if (!res.writableEnded) res.destroy();
      });
    });
    mediaServer.once('error', reject);
    mediaServer.listen(0, '127.0.0.1', () => {
      const address = mediaServer.address();
      mediaBase = `http://127.0.0.1:${address.port}`;
      resolve(mediaBase);
    });
  });
}

/* ------------------------------------------------------------------ */
/* IPC handlers                                                        */
/* ------------------------------------------------------------------ */

function sanitizeParams(input) {
  const output = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return output;
  for (const [key, value] of Object.entries(input).slice(0, 40)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string') output[key] = value.slice(0, 1000);
    else if (typeof value === 'number' && Number.isFinite(value)) output[key] = value;
    else if (typeof value === 'boolean') output[key] = value;
    /* Large playlists send one id or index per song, so keep this limit high. */
    else if (Array.isArray(value)) output[key] = value.slice(0, 10000).map((item) => String(item).slice(0, 200));
  }
  return output;
}

/* Show the Library window on an album, opening the window when it is closed. */
function openAlbumInLibrary(albumId) {
  if (typeof albumId !== 'string' || !albumId) return;
  const win = auxWindows.library;
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    win.webContents.send('winamp:open-album', albumId);
    return;
  }
  /* The Library window is closed or still loading. The renderer takes this album on mount. */
  pendingLibraryAlbum = albumId;
  pendingFocusRole = 'library';
  if (lastPlayerState && lastPlayerState.libraryOpen !== false) {
    applyAuxVisibility();
  } else {
    forwardPlayerCommand({ type: 'setLibraryOpen', value: true });
  }
}

function registerIpc() {
  ipcMain.on('winamp:config', (event) => {
    event.returnValue = {
      mediaBase,
      platform: process.platform,
      auth: publicAuth(currentAuth),
      info: currentServerInfo,
    };
  });

  ipcMain.on('winamp:player-state', (event, message) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
    if (!message || typeof message !== 'object') return;
    if (message.kind === 'full' && message.state && typeof message.state === 'object') {
      lastPlayerState = message.state;
    } else if (message.kind === 'time' && lastPlayerState) {
      lastPlayerState = {
        ...lastPlayerState,
        currentTime: Number(message.currentTime) || 0,
        duration: Number(message.duration) || 0,
      };
    } else {
      return;
    }
    for (const role of AUX_ROLES) {
      const win = auxWindows[role];
      if (win && !win.isDestroyed()) win.webContents.send('winamp:player-state', message);
    }
    if (message.kind === 'full') {
      handleEqualizerOpenChange(message.state.eqOpen !== false);
      notifyPlayerStateReady();
      applyAuxVisibility();
      refreshTrayMenu();
      updateMprisFromState(lastPlayerState);
    }
  });

  ipcMain.on('winamp:player-command', (_event, command) => {
    if (!command || typeof command !== 'object' || !PLAYER_COMMAND_TYPES.has(command.type)) return;
    forwardPlayerCommand(command);
  });

  ipcMain.on('winamp:visualizer-frame', (event, frame) => {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
    const win = auxWindows.visualizer;
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (!frame || typeof frame !== 'object' || !Array.isArray(frame.bands) || !Array.isArray(frame.wave)) return;
    win.webContents.send('winamp:visualizer-frame', frame);
  });

  ipcMain.handle('winamp:get-player-state', async () => ({ state: lastPlayerState }));

  ipcMain.on('winamp:open-album', (_event, albumId) => {
    openAlbumInLibrary(albumId);
  });

  ipcMain.on('winamp:take-pending-album', (event) => {
    event.returnValue = pendingLibraryAlbum;
    pendingLibraryAlbum = null;
  });

  ipcMain.on('winamp:focus-window', (_event, role) => {
    if (!AUX_ROLES.includes(role)) return;
    const win = auxWindows[role];
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      if (win.webContents.isLoading()) {
        pendingFocusRole = role;
      } else {
        win.show();
        win.focus();
        if (pendingFocusRole === role) pendingFocusRole = null;
      }
    } else {
      pendingFocusRole = role;
    }
  });

  ipcMain.on('winamp:window-control', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') win.close();
  });

  ipcMain.handle('nd:restore', async () => {
    return { ok: true, auth: publicAuth(currentAuth), info: currentServerInfo };
  });

  ipcMain.handle('nd:connect', async (_event, input) => {
    try {
      const payload = input && typeof input === 'object' ? input : {};
      const username = typeof payload.username === 'string' ? payload.username.trim() : '';
      const password = typeof payload.password === 'string' ? payload.password : '';
      const remember = Boolean(payload.remember);
      if (!username) return { ok: false, error: { kind: 'input', message: 'Enter your Navidrome username.' } };
      if (!password) return { ok: false, error: { kind: 'input', message: 'Enter your Navidrome password.' } };

      const salt = crypto.randomBytes(12).toString('hex');
      const token = crypto.createHash('md5').update(password + salt, 'utf8').digest('hex');
      const resolved = await resolveServerConnection(payload.url, username, salt, token, 15000);
      if (!resolved.ok || !resolved.auth) return resolved.result;
      const auth = resolved.auth;
      const result = resolved.result;

      currentAuth = auth;
      currentServerInfo = serverInfoFromPing(result.data);
      if (remember) saveAuthToDisk(auth);
      else clearSavedAuth();
      if (!desktopMode) enterDesktopMode();
      broadcastAuth();
      return {
        ok: true,
        auth: publicAuth(auth),
        info: currentServerInfo,
      };
    } catch (error) {
      return {
        ok: false,
        error: { kind: 'input', message: error instanceof Error ? error.message : 'Could not connect.' },
      };
    }
  });

  ipcMain.handle('nd:disconnect', async () => {
    currentAuth = null;
    currentServerInfo = null;
    clearSavedAuth();
    broadcastAuth();
    enterConnectMode();
    refreshTrayMenu();
    return { ok: true };
  });

  ipcMain.handle('nd:api', async (_event, endpoint, rawParams) => {
    if (typeof endpoint !== 'string' || !ALLOWED_ENDPOINTS.has(endpoint)) {
      return { ok: false, error: { kind: 'input', message: 'Unsupported library request.' } };
    }
    if (!currentAuth) {
      return { ok: false, error: { kind: 'auth', message: 'Connect to your Navidrome server first.' } };
    }
    const result = await subsonicRequest(currentAuth, endpoint, sanitizeParams(rawParams));
    if (endpoint === 'ping' && result.ok) currentServerInfo = serverInfoFromPing(result.data);
    if (result.ok && result.finalBase && result.finalBase !== currentAuth.url) {
      /* Keep the redirected base URL so later requests skip the redirect. */
      /* Keep the old sessionId so the renderer does not treat this as a new login. */
      currentAuth = { ...currentAuth, url: result.finalBase, sessionId: sessionIdFor(currentAuth) };
      if (savedOnDisk) saveAuthToDisk(currentAuth);
      broadcastAuth();
    }
    delete result.finalBase;
    return result;
  });
}

/* ------------------------------------------------------------------ */
/* Window management                                                   */
/* ------------------------------------------------------------------ */

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowStates() {
  try {
    const parsed = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistWindowStates() {
  if (windowSaveTimer) {
    clearTimeout(windowSaveTimer);
    windowSaveTimer = null;
  }
  try {
    const states = { ...windowStates, equalizerOpen: equalizerPanelOpen, exitOnPlayerClose };
    delete states.locked;
    delete states.equalizer;
    for (const role of AUX_ROLES) {
      const win = auxWindows[role];
      if (!win || win.isDestroyed()) continue;
      const bounds = windowBoundsForState(role, win);
      if (bounds) states[role] = bounds;
    }
    if (mainWindow && !mainWindow.isDestroyed() && desktopMode) {
      const bounds = windowBoundsForState('player', mainWindow);
      if (bounds) states.player = bounds;
    }
    windowStates = states;
    fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
    fs.writeFileSync(windowStatePath(), JSON.stringify(states));
  } catch (error) {
    console.error('Could not save window positions:', error);
  }
}

function scheduleSaveWindowStates() {
  if (windowSaveTimer) clearTimeout(windowSaveTimer);
  windowSaveTimer = setTimeout(() => {
    windowSaveTimer = null;
    persistWindowStates();
  }, 350);
}

const visualizerRequestedBounds = new WeakMap();
const visualizerBoundsOffsets = new WeakMap();

/*
 * On X11, a new frameless window maps slightly larger and shifted from the
 * requested bounds. Store the requested (logical) bounds for the visualizer so
 * each start reproduces the same on-screen size and position.
 */
function windowBoundsForState(role, win) {
  if (role === 'player') {
    const size = playerTargetSize();
    const actual = win.getNormalBounds();
    const requested = playerFrame.target ?? playerFrame.requested;
    return {
      x: Math.round(requested ? requested.x : actual.x),
      y: Math.round(requested ? requested.y : actual.y),
      width: size.width,
      height: size.height,
    };
  }
  const actual = win.getNormalBounds();
  if (role !== 'visualizer') return actual;
  const offset = visualizerBoundsOffsets.get(win);
  if (!offset) return null;
  return {
    x: Math.round(actual.x - offset.x),
    y: Math.round(actual.y - offset.y),
    width: Math.max(1, Math.round(actual.width - offset.width)),
    height: Math.max(1, Math.round(actual.height - offset.height)),
  };
}

function rememberWindowBounds(role, win) {
  if (!win || win.isDestroyed()) return;
  if (role === 'player' && !desktopMode) return;
  const bounds = windowBoundsForState(role, win);
  if (!bounds) return;
  windowStates[role] = bounds;
  scheduleSaveWindowStates();
}

/* Single Player window with a hideable Equalizer panel. */

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function playerTargetSize(open = equalizerPanelOpen) {
  return {
    width: PLAYER_COMPACT_WIDTH,
    height: PLAYER_COMPACT_HEIGHT + (open ? EQUALIZER_PANEL_HEIGHT : 0),
  };
}

function stopPlayerResize() {
  if (playerResizeTimer) {
    clearInterval(playerResizeTimer);
    playerResizeTimer = null;
  }
  playerResizeToken += 1;
  playerFrame.resizing = false;
}

function resetPlayerFrame() {
  stopPlayerResize();
  playerFrame.requested = null;
  playerFrame.target = null;
  playerFrame.actual = null;
  playerFrame.offset = null;
  playerFrame.widthDelta = 0;
  playerFrame.heightDelta = 0;
  playerFrame.calibrated = false;
  playerFrame.fitting = false;
  playerFrame.fitToken += 1;
  playerMoveIgnoreUntil = 0;
}

function waitForInitialPlayerState(timeoutMs = 900) {
  if (lastPlayerState) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const wake = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      playerStateWaiters = playerStateWaiters.filter((item) => item !== wake);
      resolve(Boolean(lastPlayerState));
    };
    const timer = setTimeout(wake, timeoutMs);
    playerStateWaiters.push(wake);
  });
}

function notifyPlayerStateReady() {
  for (const wake of [...playerStateWaiters]) wake();
}

function clampPlayerPosition(x, y, height) {
  const width = PLAYER_COMPACT_WIDTH;
  const display = screen.getDisplayMatching({ x, y, width, height });
  const area = display.workArea;
  const maxX = area.x + Math.max(0, area.width - width);
  const maxY = area.y + Math.max(0, area.height - height);
  return {
    x: Math.round(Math.min(Math.max(x, area.x), maxX)),
    y: Math.round(Math.min(Math.max(y, area.y), maxY)),
    width,
    height,
  };
}

/*
 * On X11, a frameless window can map one pixel larger than requested.
 * Calibrate the request size so the on-screen window has the exact target
 * size. Keep the request position offset so saved positions do not drift.
 */
async function fitPlayerWindow() {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !desktopMode || !win.isVisible()) return;
  stopPlayerResize();
  const token = ++playerFrame.fitToken;
  playerFrame.fitting = true;
  const size = playerTargetSize();
  const logical = resolveRoleBounds('player');
  let request = { x: Math.round(logical.x), y: Math.round(logical.y), width: size.width, height: size.height };
  let actual = win.getBounds();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (token !== playerFrame.fitToken || win.isDestroyed() || !win.isVisible()) return;
    playerMoveIgnoreUntil = Date.now() + 250;
    win.setBounds(request);
    await wait(100);
    if (token !== playerFrame.fitToken || win.isDestroyed() || !win.isVisible()) return;
    actual = win.getBounds();
    const errorWidth = actual.width - size.width;
    const errorHeight = actual.height - size.height;
    if (errorWidth === 0 && errorHeight === 0) break;
    if (attempt === 5) break;
    request = { ...request, width: request.width - errorWidth, height: request.height - errorHeight };
  }
  if (token !== playerFrame.fitToken || win.isDestroyed() || !win.isVisible()) return;
  playerFrame.requested = { ...request };
  playerFrame.actual = actual;
  playerFrame.offset = { x: request.x - actual.x, y: request.y - actual.y };
  playerFrame.widthDelta = request.width - size.width;
  playerFrame.heightDelta = request.height - size.height;
  playerFrame.calibrated = true;
  playerFrame.fitting = false;
  playerFrame.target = null;
  playerMoveIgnoreUntil = Date.now() + 250;
  rememberWindowBounds('player', win);
  const current = playerTargetSize();
  if (size.height !== current.height) animatePlayerWindowTo(current.height);
}

async function prepareDesktopPlayerWindow() {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !desktopMode || hiddenToTray) return;
  await waitForInitialPlayerState();
  if (!win || win.isDestroyed() || !desktopMode || hiddenToTray || win.isVisible()) return;
  /* Size the window from the renderer's saved Equalizer state before the first show. */
  const bounds = resolveRoleBounds('player');
  playerFrame.requested = { x: Math.round(bounds.x), y: Math.round(bounds.y), width: bounds.width, height: bounds.height };
  playerMoveIgnoreUntil = Date.now() + 250;
  win.setBounds(bounds);
  win.show();
  void fitPlayerWindow();
}

function animatePlayerWindowTo(targetHeight) {
  const win = mainWindow;
  if (!win || win.isDestroyed() || !desktopMode || !playerFrame.calibrated) return;
  stopPlayerResize();
  const current = playerFrame.requested ?? win.getBounds();
  const logical = clampPlayerPosition(current.x, current.y, targetHeight);
  const endRequest = {
    x: logical.x,
    y: logical.y,
    width: PLAYER_COMPACT_WIDTH + playerFrame.widthDelta,
    height: targetHeight + playerFrame.heightDelta,
  };
  const startActual = win.getBounds();
  const startRequest = playerFrame.requested
    ? { ...playerFrame.requested }
    : {
        x: startActual.x,
        y: startActual.y,
        width: endRequest.width,
        height: startActual.height + playerFrame.heightDelta,
      };
  if (!win.isVisible() || win.isMinimized()) {
    playerMoveIgnoreUntil = Date.now() + 250;
    playerFrame.requested = endRequest;
    playerFrame.target = null;
    win.setBounds(endRequest);
    playerFrame.actual = win.getBounds();
    playerFrame.offset = { x: endRequest.x - playerFrame.actual.x, y: endRequest.y - playerFrame.actual.y };
    rememberWindowBounds('player', win);
    return;
  }
  const token = ++playerResizeToken;
  playerFrame.resizing = true;
  playerFrame.target = { ...endRequest };
  const started = Date.now();
  const startX = startRequest.x;
  const startY = startRequest.y;
  const startHeightRequest = startRequest.height;
  const tick = () => {
    if (token !== playerResizeToken || win.isDestroyed()) return;
    const progress = Math.min(1, (Date.now() - started) / PLAYER_RESIZE_DURATION);
    const eased = 1 - Math.pow(1 - progress, 3);
    const request = {
      x: Math.round(startX + (endRequest.x - startX) * eased),
      y: Math.round(startY + (endRequest.y - startY) * eased),
      width: endRequest.width,
      height: Math.round(startHeightRequest + (endRequest.height - startHeightRequest) * eased),
    };
    playerFrame.requested = request;
    playerMoveIgnoreUntil = Date.now() + 150;
    win.setBounds(request);
    if (progress >= 1) {
      if (playerResizeTimer) {
        clearInterval(playerResizeTimer);
        playerResizeTimer = null;
      }
      void settlePlayerResize(token, endRequest, targetHeight);
    }
  };
  playerResizeTimer = setInterval(tick, 15);
  tick();
}

async function settlePlayerResize(token, endRequest, targetHeight) {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  playerMoveIgnoreUntil = Date.now() + 200;
  win.setBounds(endRequest);
  playerFrame.requested = { ...endRequest };
  await wait(90);
  if (token !== playerResizeToken || win.isDestroyed() || !desktopMode) return;
  let actual = win.getBounds();
  let finalRequest = { ...endRequest };
  const errorHeight = actual.height - targetHeight;
  if (errorHeight !== 0 && Math.abs(errorHeight) <= 2) {
    playerFrame.heightDelta -= errorHeight;
    finalRequest = { ...endRequest, height: targetHeight + playerFrame.heightDelta };
    playerFrame.requested = finalRequest;
    playerMoveIgnoreUntil = Date.now() + 220;
    win.setBounds(finalRequest);
    await wait(90);
    if (token !== playerResizeToken || win.isDestroyed() || !desktopMode) return;
    actual = win.getBounds();
  }
  playerFrame.requested = { ...finalRequest };
  playerFrame.target = null;
  playerFrame.actual = actual;
  playerFrame.offset = { x: finalRequest.x - actual.x, y: finalRequest.y - actual.y };
  playerFrame.resizing = false;
  rememberWindowBounds('player', win);
}

function handlePlayerWindowMove(win) {
  if (!desktopMode || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return;
  const actual = win.getBounds();
  const previous = playerFrame.actual;
  if (!playerFrame.calibrated || !playerFrame.requested || !playerFrame.offset) {
    playerFrame.actual = actual;
    return;
  }
  if (playerFrame.fitting || playerFrame.resizing || Date.now() < playerMoveIgnoreUntil) {
    playerFrame.actual = actual;
    return;
  }
  if (!previous) {
    playerFrame.actual = actual;
    return;
  }
  if (Math.abs(actual.width - previous.width) > 2 || Math.abs(actual.height - previous.height) > 2) {
    playerFrame.actual = actual;
    return;
  }
  const dx = actual.x - previous.x;
  const dy = actual.y - previous.y;
  playerFrame.actual = actual;
  if (dx === 0 && dy === 0) return;
  /* Recompute the request from the real position so rounding errors cannot add up during a long drag. */
  playerFrame.requested = {
    ...playerFrame.requested,
    x: Math.round(actual.x + playerFrame.offset.x),
    y: Math.round(actual.y + playerFrame.offset.y),
  };
}

function handleEqualizerOpenChange(value) {
  const open = value !== false;
  const changed = open !== equalizerPanelOpen;
  equalizerPanelOpen = open;
  if (!changed) return;
  windowStates.equalizerOpen = open;
  scheduleSaveWindowStates();
  if (!desktopMode || !mainWindow || mainWindow.isDestroyed() || !playerFrame.calibrated || playerFrame.fitting) return;
  animatePlayerWindowTo(playerTargetSize().height);
}

function clampSavedBounds(saved, fallback, minWidth, minHeight) {
  if (!saved || !['x', 'y', 'width', 'height'].every((key) => Number.isFinite(saved[key]))) {
    return fallback;
  }
  const display = screen.getDisplayMatching({
    x: saved.x,
    y: saved.y,
    width: Math.max(1, saved.width),
    height: Math.max(1, saved.height),
  });
  const area = display.workArea;
  const width = Math.round(Math.min(Math.max(minWidth, saved.width), Math.max(minWidth, area.width)));
  const height = Math.round(Math.min(Math.max(minHeight, saved.height), Math.max(minHeight, area.height)));
  const maxX = area.x + Math.max(0, area.width - width);
  const maxY = area.y + Math.max(0, area.height - height);
  return {
    x: Math.round(Math.min(Math.max(saved.x, area.x), maxX)),
    y: Math.round(Math.min(Math.max(saved.y, area.y), maxY)),
    width,
    height,
  };
}

function primaryWorkArea() {
  return screen.getPrimaryDisplay().workArea;
}

function connectWindowBounds() {
  const area = primaryWorkArea();
  const width = Math.min(1180, Math.max(600, area.width - 40));
  const height = Math.min(820, Math.max(520, area.height - 40));
  return {
    x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
    y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function defaultLayout(area) {
  const margin = 20;
  const gap = 12;
  const leftX = area.x + margin;
  const top = area.y + margin;
  const player = {
    x: leftX,
    y: top,
    width: PLAYER_COMPACT_WIDTH,
    height: playerTargetSize().height,
  };
  const rightX = leftX + PLAYER_COMPACT_WIDTH + gap;
  const availableWidth = area.x + area.width - margin - rightX;
  const rightWidth = Math.max(LIBRARY_MIN_WIDTH, Math.min(1060, availableWidth));
  const availableHeight = area.height - margin * 2;
  const playlistHeight = Math.max(240, Math.min(360, Math.round(availableHeight * 0.34)));
  const libraryHeight = Math.max(360, availableHeight - gap - playlistHeight);
  const library = {
    x: rightX,
    y: top,
    width: Math.max(320, Math.min(rightWidth, availableWidth)),
    height: libraryHeight,
  };
  const playlist = {
    x: rightX,
    y: library.y + library.height + gap,
    width: Math.min(DEFAULT_PLAYLIST_WIDTH, library.width),
    height: playlistHeight,
  };
  const visualizerWidth = Math.min(VISUALIZER_DEFAULT_WIDTH, Math.max(VISUALIZER_MIN_WIDTH, area.width - margin * 2));
  const visualizerHeight = Math.min(VISUALIZER_DEFAULT_HEIGHT, Math.max(VISUALIZER_MIN_HEIGHT, area.height - margin * 2));
  const visualizer = {
    x: Math.round(area.x + Math.max(0, (area.width - visualizerWidth) / 2)),
    y: Math.round(area.y + Math.max(0, (area.height - visualizerHeight) / 2)),
    width: Math.round(visualizerWidth),
    height: Math.round(visualizerHeight),
  };
  return { player, library, playlist, visualizer };
}

function resolveRoleBounds(role) {
  const fallback = defaultLayout(primaryWorkArea())[role];
  const saved = windowStates[role];
  /* The Player keeps its saved position and always uses its fixed width and current height. */
  if (role === 'player') {
    const size = playerTargetSize();
    const fixed = saved ? { ...saved, width: size.width, height: size.height } : null;
    return clampSavedBounds(fixed, fallback, size.width, size.height);
  }
  if (role === 'library') return clampSavedBounds(saved, fallback, LIBRARY_MIN_WIDTH, LIBRARY_MIN_HEIGHT);
  if (role === 'visualizer') return clampSavedBounds(saved, fallback, VISUALIZER_MIN_WIDTH, VISUALIZER_MIN_HEIGHT);
  return clampSavedBounds(saved, fallback, PLAYLIST_MIN_WIDTH, PLAYLIST_MIN_HEIGHT);
}

function webPreferences() {
  return {
    preload: path.join(__dirname, 'preload.cjs'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    spellcheck: false,
  };
}

function rendererUrl(role) {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (!devUrl) return null;
  const url = new URL(devUrl);
  url.searchParams.set('view', role);
  return url.toString();
}

/*
 * Frameless windows have no menu bar. On Windows, handle the Edit shortcut
 * keys here so copy, paste, cut, select all, undo, and redo work in the
 * login fields and other text inputs.
 */
function attachEditShortcuts(win) {
  if (process.platform !== 'win32') return;
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control || input.alt || input.meta) return;
    const key = String(input.key || '').toLowerCase();
    const contents = win.webContents;
    if (key === 'a') contents.selectAll();
    else if (key === 'c') contents.copy();
    else if (key === 'v') contents.paste();
    else if (key === 'x') contents.cut();
    else if (key === 'z' && input.shift) contents.redo();
    else if (key === 'z') contents.undo();
    else if (key === 'y') contents.redo();
    else return;
    event.preventDefault();
  });
}

function attachWindowSecurity(win) {
  attachEditShortcuts(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const allowed = devUrl ? url.startsWith(devUrl) : url.startsWith('file://');
    if (!allowed) event.preventDefault();
  });
}

function loadRoleWindow(win, role) {
  const devUrl = rendererUrl(role);
  if (devUrl) {
    win.loadURL(devUrl);
    if (process.env.LLAMADROME_DEVTOOLS === '1') {
      win.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { view: role } });
  }
}

function sendMaximized(win, value) {
  if (win && !win.isDestroyed()) win.webContents.send('winamp:maximized', value);
}

function attachWindowTracking(role, win) {
  win.on('move', () => {
    if (role === 'player') handlePlayerWindowMove(win);
    rememberWindowBounds(role, win);
  });
  win.on('resize', () => rememberWindowBounds(role, win));
  win.on('maximize', () => sendMaximized(win, true));
  win.on('unmaximize', () => sendMaximized(win, false));
}

function roleFlag(role) {
  if (!lastPlayerState) return false;
  if (role === 'library') return lastPlayerState.libraryOpen !== false;
  if (role === 'playlist') return lastPlayerState.playlistOpen !== false;
  if (role === 'visualizer') return lastPlayerState.visualizerOpen === true;
  return false;
}

function forwardPlayerCommand(command) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('winamp:player-command', command);
  }
}

/* ------------------------------------------------------------------ */
/* System tray and MPRIS desktop controls                              */
/* ------------------------------------------------------------------ */

function showAllWindows() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) {
      desktopMode = Boolean(currentAuth);
      hiddenToTray = false;
      createPlayerWindow();
    }
    return;
  }
  hiddenToTray = false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (desktopMode && (!playerFrame.calibrated || playerFrame.fitting)) void fitPlayerWindow();
  if (desktopMode && currentAuth) applyAuxVisibility();
}

function hideAllToTray() {
  hiddenToTray = true;
  for (const role of AUX_ROLES) {
    const win = auxWindows[role];
    if (win && !win.isDestroyed()) win.hide();
  }
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
}

function shouldHidePlayerInTray() {
  return Boolean(tray && desktopMode && currentAuth && !exitOnPlayerClose);
}

function setExitOnPlayerClose(value) {
  exitOnPlayerClose = Boolean(value);
  persistWindowStates();
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) return;
  try {
    const queue = lastPlayerState && Array.isArray(lastPlayerState.queue) ? lastPlayerState.queue : [];
    const index = lastPlayerState && Number.isInteger(lastPlayerState.index) ? lastPlayerState.index : -1;
    const song = index >= 0 && index < queue.length ? queue[index] : null;
    const playing = Boolean(song && lastPlayerState.isPlaying);
    const template = [];
    if (song) {
      const label = `${playing ? 'Now Playing' : 'Paused'}: ${song.title} - ${song.artist}`;
      template.push({ label: label.slice(0, 64), enabled: false }, { type: 'separator' });
    }
    template.push({ label: 'Show LlamaDrome', click: () => showAllWindows() });
    if (currentAuth) {
      template.push(
        { type: 'separator' },
        { label: playing ? 'Pause' : 'Play', click: () => forwardPlayerCommand({ type: 'playPauseOrMix' }) },
        { label: 'Next Track', click: () => forwardPlayerCommand({ type: 'nextOrMix' }) },
        { label: 'Previous Track', click: () => forwardPlayerCommand({ type: 'previous' }) },
        { type: 'separator' },
        {
          label: 'Exit on Player Close',
          type: 'checkbox',
          checked: exitOnPlayerClose,
          click: () => setExitOnPlayerClose(!exitOnPlayerClose),
        },
      );
    }
    template.push(
      { type: 'separator' },
      {
        label: 'Quit LlamaDrome',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    );
    tray.setContextMenu(Menu.buildFromTemplate(template));
  } catch (error) {
    console.error('Could not update tray menu:', error);
  }
}

function setupTray() {
  if ((process.platform !== 'linux' && process.platform !== 'win32') || tray) return;
  try {
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    const icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) return;
    tray = new Tray(icon.resize({ width: 24, height: 24 }));
    tray.setToolTip(APP_NAME);
    tray.on('click', () => showAllWindows());
    tray.on('double-click', () => showAllWindows());
    refreshTrayMenu();
  } catch (error) {
    console.error('Could not create tray icon:', error);
    tray = null;
  }
}

function mprisTrackPath(songId) {
  if (!mprisPlayer) return '';
  const hex = Array.from(Buffer.from(String(songId || ''), 'utf8'))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return mprisPlayer.objectPath(`track/t${hex.slice(0, 120) || 'unknown'}`);
}

function updateMprisFromState(state) {
  if (!mprisPlayer) return;
  try {
    const queue = state && Array.isArray(state.queue) ? state.queue : [];
    const index = state && Number.isInteger(state.index) ? state.index : -1;
    const song = index >= 0 && index < queue.length ? queue[index] : null;
    if (state) {
      const volume = Number(state.volume);
      mprisPlayer.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, state.muted ? 0 : volume)) : 0;
      mprisPlayer.shuffle = Boolean(state.shuffle);
      mprisPlayer.loopStatus = state.repeat === 'one' ? 'Track' : state.repeat === 'all' ? 'Playlist' : 'None';
    }
    if (!song) {
      mprisCurrentTrackId = '';
      mprisPlayer.metadata = {};
      mprisPlayer.playbackStatus = 'Stopped';
      mprisPlayer.canGoNext = false;
      mprisPlayer.canGoPrevious = false;
      mprisPlayer.canSeek = false;
      return;
    }
    mprisCurrentTrackId = mprisTrackPath(song.id);
    const metadata = {
      'mpris:trackid': mprisCurrentTrackId,
      'xesam:title': song.title || 'Untitled',
      'xesam:artist': [song.artist || 'Unknown Artist'],
      'xesam:album': song.album || 'Unknown Album',
    };
    if (Number(song.duration) > 0) metadata['mpris:length'] = Math.round(Number(song.duration) * 1e6);
    const coverId = song.coverArt || song.albumId;
    if (mediaBase && coverId) {
      metadata['mpris:artUrl'] = `${mediaBase}/cover?id=${encodeURIComponent(coverId)}&size=512`;
    }
    mprisPlayer.metadata = metadata;
    mprisPlayer.playbackStatus = state.isPlaying ? 'Playing' : 'Paused';
    mprisPlayer.canGoNext = true;
    mprisPlayer.canGoPrevious = true;
    mprisPlayer.canSeek = !song.radioStationId;
  } catch (error) {
    console.error('Could not update MPRIS state:', error);
  }
}

function setupMpris() {
  if (process.platform !== 'linux') return;
  try {
    const mprisModule = require('mpris-service');
    const Player = typeof mprisModule === 'function' ? mprisModule : mprisModule.default;
    if (typeof Player !== 'function') return;
    const player = Player({
      name: 'llamadrome',
      identity: APP_NAME,
      desktopEntry: 'llamadrome',
      supportedUriSchemes: [],
      supportedMimeTypes: ['audio/flac', 'audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/webm'],
      supportedInterfaces: ['player'],
    });
    mprisPlayer = player;
    player.getPosition = () => {
      const time = Number(lastPlayerState && lastPlayerState.currentTime);
      return Math.max(0, Math.floor((Number.isFinite(time) ? time : 0) * 1000000));
    };
    player.on('raise', () => showAllWindows());
    player.on('quit', () => {
      quitting = true;
      app.quit();
    });
    player.on('playpause', () => {
      if (currentAuth) forwardPlayerCommand({ type: 'playPauseOrMix' });
    });
    player.on('play', () => {
      if (!currentAuth) return;
      const queue = lastPlayerState && Array.isArray(lastPlayerState.queue) ? lastPlayerState.queue : [];
      const index = lastPlayerState && Number.isInteger(lastPlayerState.index) ? lastPlayerState.index : -1;
      const hasTrack = index >= 0 && index < queue.length;
      if (!hasTrack) forwardPlayerCommand({ type: 'playPauseOrMix' });
      else if (!lastPlayerState.isPlaying) forwardPlayerCommand({ type: 'togglePlay' });
    });
    player.on('pause', () => {
      if (currentAuth) forwardPlayerCommand({ type: 'pauseIfPlaying' });
    });
    player.on('stop', () => {
      if (currentAuth) forwardPlayerCommand({ type: 'stop' });
    });
    player.on('next', () => {
      if (currentAuth) forwardPlayerCommand({ type: 'nextOrMix' });
    });
    player.on('previous', () => {
      if (currentAuth) forwardPlayerCommand({ type: 'previous' });
    });
    player.on('seek', (offset) => {
      if (!currentAuth || !lastPlayerState) return;
      const currentUs = Math.max(0, Math.floor((Number(lastPlayerState.currentTime) || 0) * 1000000));
      const durationUs = Math.max(0, Math.floor((Number(lastPlayerState.duration) || 0) * 1000000));
      const rawNext = currentUs + Math.round(Number(offset) || 0);
      const nextUs = durationUs > 0 ? Math.min(durationUs, Math.max(0, rawNext)) : Math.max(0, rawNext);
      forwardPlayerCommand({ type: 'seek', seconds: nextUs / 1000000 });
      try {
        player.seeked(nextUs);
      } catch {
        /* ignore */
      }
    });
    player.on('position', (event) => {
      if (!currentAuth || !lastPlayerState || !event || event.trackId !== mprisCurrentTrackId) return;
      const positionUs = Math.max(0, Math.round(Number(event.position) || 0));
      const durationUs = Math.max(0, Math.floor((Number(lastPlayerState.duration) || 0) * 1000000));
      const nextUs = durationUs > 0 ? Math.min(durationUs, positionUs) : positionUs;
      forwardPlayerCommand({ type: 'seek', seconds: nextUs / 1000000 });
      try {
        player.seeked(nextUs);
      } catch {
        /* ignore */
      }
    });
    player.on('volume', (volume) => {
      if (!currentAuth) return;
      const value = Math.min(1, Math.max(0, Number(volume) || 0));
      forwardPlayerCommand({ type: 'setVolume', value });
      player.volume = value;
    });
    player.on('shuffle', (value) => {
      if (!currentAuth) return;
      const next = Boolean(value);
      if (lastPlayerState && Boolean(lastPlayerState.shuffle) !== next) {
        forwardPlayerCommand({ type: 'setShuffle', value: next });
      }
      player.shuffle = next;
    });
    player.on('loopStatus', (value) => {
      if (!currentAuth) return;
      if (value !== 'None' && value !== 'Track' && value !== 'Playlist') return;
      const next = value === 'Track' ? 'one' : value === 'Playlist' ? 'all' : 'off';
      if (lastPlayerState && lastPlayerState.repeat !== next) {
        forwardPlayerCommand({ type: 'setRepeat', value: next });
      }
      player.loopStatus = value;
    });
    player.on('error', (error) => {
      console.error('MPRIS error:', error);
    });
  } catch (error) {
    console.error('Could not start MPRIS service:', error);
    mprisPlayer = null;
  }
}

function broadcastAuth() {
  const payload = { auth: publicAuth(currentAuth), info: currentServerInfo };
  for (const win of [mainWindow, auxWindows.library, auxWindows.playlist, auxWindows.visualizer]) {
    if (win && !win.isDestroyed()) win.webContents.send('winamp:auth-changed', payload);
  }
}

function createAuxWindow(role) {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const bounds = resolveRoleBounds(role);
  const titles = { library: 'Library', playlist: 'Playlist', visualizer: 'Visualizer' };
  const minWidth = role === 'library' ? LIBRARY_MIN_WIDTH : role === 'playlist' ? PLAYLIST_MIN_WIDTH : VISUALIZER_MIN_WIDTH;
  const minHeight = role === 'library' ? LIBRARY_MIN_HEIGHT : role === 'playlist' ? PLAYLIST_MIN_HEIGHT : VISUALIZER_MIN_HEIGHT;
  const backgroundColor = role === 'library' ? '#171728' : role === 'visualizer' ? '#040407' : '#050508';
  const win = new BrowserWindow({
    ...bounds,
    minWidth,
    minHeight,
    show: false,
    frame: false,
    resizable: true,
    maximizable: role === 'library',
    fullscreenable: false,
    backgroundColor,
    title: `${APP_NAME} - ${titles[role]}`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: webPreferences(),
  });

  auxWindows[role] = win;
  if (role === 'visualizer') visualizerRequestedBounds.set(win, { ...bounds });
  attachWindowSecurity(win);
  attachWindowTracking(role, win);
  win.once('ready-to-show', () => {
    if (win.isDestroyed() || auxWindows[role] !== win) return;
    if (desktopMode && currentAuth && roleFlag(role) && !hiddenToTray) {
      if (pendingFocusRole === role) {
        pendingFocusRole = null;
        win.show();
        win.focus();
      } else {
        win.showInactive();
      }
      if (role === 'visualizer') {
        setTimeout(() => {
          if (win.isDestroyed() || visualizerBoundsOffsets.has(win)) return;
          const requested = visualizerRequestedBounds.get(win);
          if (!requested) return;
          const actual = win.getBounds();
          visualizerBoundsOffsets.set(win, {
            x: actual.x - requested.x,
            y: actual.y - requested.y,
            width: actual.width - requested.width,
            height: actual.height - requested.height,
          });
          rememberWindowBounds(role, win);
        }, 300);
      }
    }
  });
  win.on('closed', () => {
    if (auxWindows[role] === win) auxWindows[role] = null;
  });
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    if (!win.isDestroyed()) win.hide();
    const command = AUX_CLOSE_COMMANDS[role];
    if (command) forwardPlayerCommand(command);
  });
  loadRoleWindow(win, role);
  return win;
}

function applyAuxVisibility() {
  if (hiddenToTray) return;
  if (!desktopMode || !currentAuth || !lastPlayerState) {
    for (const role of AUX_ROLES) {
      const win = auxWindows[role];
      if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    }
    return;
  }
  for (const role of AUX_ROLES) {
    const shouldOpen = roleFlag(role);
    let win = auxWindows[role];
    if (shouldOpen) {
      if (!win || win.isDestroyed()) win = createAuxWindow(role);
      if (!win.webContents.isLoading() && !win.isVisible()) {
        if (pendingFocusRole === role) {
          pendingFocusRole = null;
          win.show();
          win.focus();
        } else {
          win.showInactive();
        }
      }
    } else {
      if (pendingFocusRole === role) pendingFocusRole = null;
      if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    }
  }
}

function destroyAuxWindows() {
  for (const role of AUX_ROLES) {
    const win = auxWindows[role];
    auxWindows[role] = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
  pendingFocusRole = null;
}

function enterDesktopMode() {
  desktopMode = true;
  hiddenToTray = false;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  resetPlayerFrame();
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  const bounds = resolveRoleBounds('player');
  playerFrame.requested = { x: Math.round(bounds.x), y: Math.round(bounds.y), width: bounds.width, height: bounds.height };
  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(PLAYER_COMPACT_WIDTH, PLAYER_COMPACT_HEIGHT);
  mainWindow.setBounds(bounds);
  mainWindow.setResizable(false);
  mainWindow.setMaximizable(false);
  mainWindow.setBackgroundColor('#343457');
  mainWindow.show();
  void fitPlayerWindow();
  applyAuxVisibility();
  refreshTrayMenu();
}

function enterConnectMode() {
  desktopMode = false;
  hiddenToTray = false;
  lastPlayerState = null;
  resetPlayerFrame();
  destroyAuxWindows();
  updateMprisFromState(null);
  refreshTrayMenu();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setResizable(true);
  mainWindow.setMaximizable(true);
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setMinimumSize(CONNECT_MIN_WIDTH, CONNECT_MIN_HEIGHT);
  mainWindow.setBounds(connectWindowBounds());
  mainWindow.setBackgroundColor('#171728');
  mainWindow.show();
  mainWindow.focus();
}

function createPlayerWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  desktopMode = Boolean(currentAuth);
  const bounds = desktopMode ? resolveRoleBounds('player') : connectWindowBounds();
  if (desktopMode) {
    resetPlayerFrame();
    playerFrame.requested = { x: Math.round(bounds.x), y: Math.round(bounds.y), width: bounds.width, height: bounds.height };
  }
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: desktopMode ? PLAYER_COMPACT_WIDTH : CONNECT_MIN_WIDTH,
    minHeight: desktopMode ? PLAYER_COMPACT_HEIGHT : CONNECT_MIN_HEIGHT,
    show: false,
    frame: false,
    resizable: !desktopMode,
    maximizable: !desktopMode,
    fullscreenable: false,
    backgroundColor: desktopMode ? '#343457' : '#171728',
    title: `${APP_NAME} - Player`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    /* Keep the visualizer feed moving when the Player is covered or minimized. */
    webPreferences: { ...webPreferences(), backgroundThrottling: false },
  });

  attachWindowSecurity(mainWindow);
  attachWindowTracking('player', mainWindow);
  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || hiddenToTray) return;
    if (desktopMode) void prepareDesktopPlayerWindow();
    else mainWindow.show();
  });
  mainWindow.on('close', (event) => {
    if (quitting) return;
    if (shouldHidePlayerInTray()) {
      event.preventDefault();
      hideAllToTray();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    resetPlayerFrame();
    if (!quitting) app.quit();
  });
  loadRoleWindow(mainWindow, 'player');
}

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAllWindows();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    currentAuth = loadAuthFromDisk();
    windowStates = loadWindowStates();
    equalizerPanelOpen = windowStates.equalizerOpen !== false;
    exitOnPlayerClose = windowStates.exitOnPlayerClose !== false;
    try {
      await startMediaServer();
    } catch (error) {
      console.error('Could not start media bridge:', error);
    }
    registerIpc();
    setupTray();
    setupMpris();
    createPlayerWindow();

    app.on('activate', () => {
      showAllWindows();
    });
  });

  app.on('before-quit', () => {
    quitting = true;
    stopPlayerResize();
    persistWindowStates();
    if (tray) {
      try {
        tray.destroy();
      } catch {
        /* ignore */
      }
      tray = null;
    }
    mprisPlayer = null;
    destroyAuxWindows();
    if (mediaServer) mediaServer.close();
  });

  app.on('window-all-closed', () => {
    if (process.platform === 'darwin') return;
    if (shouldHidePlayerInTray() && !quitting) return;
    app.quit();
  });
}
