'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const config =
  ipcRenderer.sendSync('winamp:config') || { mediaBase: '', platform: '', auth: null, info: null, locked: false };

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('winamp', {
  platform: config.platform,
  mediaBase: config.mediaBase,
  initialAuth: config.auth ?? null,
  initialInfo: config.info ?? null,
  windowLocked: Boolean(config.locked),
  windowSeamBelow: config.seamBelow !== false,
  connect: (input) => ipcRenderer.invoke('nd:connect', input),
  restore: () => ipcRenderer.invoke('nd:restore'),
  disconnect: () => ipcRenderer.invoke('nd:disconnect'),
  api: (endpoint, params) => ipcRenderer.invoke('nd:api', endpoint, params),
  windowControl: (action) => ipcRenderer.send('winamp:window-control', action),
  getWindowLocked: () => ipcRenderer.invoke('winamp:get-window-lock'),
  setWindowLocked: (locked) => ipcRenderer.invoke('winamp:set-window-lock', Boolean(locked)),
  onWindowLockChange: (callback) => subscribe('winamp:window-lock', (locked) => callback(Boolean(locked))),
  onWindowLockSeamChange: (callback) => subscribe('winamp:window-lock-seam', (below) => callback(below !== false)),
  onMaximizeChange: (callback) => subscribe('winamp:maximized', (maximized) => callback(Boolean(maximized))),
  onAuthChanged: (callback) =>
    subscribe('winamp:auth-changed', (payload) =>
      callback({
        auth: payload && payload.auth ? payload.auth : null,
        info: payload && payload.info ? payload.info : null,
      }),
    ),
  focusWindow: (role) => ipcRenderer.send('winamp:focus-window', role),
  publishPlayerState: (message) => ipcRenderer.send('winamp:player-state', message),
  getPlayerState: () => ipcRenderer.invoke('winamp:get-player-state'),
  onPlayerState: (callback) => subscribe('winamp:player-state', callback),
  sendPlayerCommand: (command) => ipcRenderer.send('winamp:player-command', command),
  onPlayerCommand: (callback) => subscribe('winamp:player-command', callback),
  publishVisualizerFrame: (frame) => ipcRenderer.send('winamp:visualizer-frame', frame),
  onVisualizerFrame: (callback) => subscribe('winamp:visualizer-frame', callback),
});
