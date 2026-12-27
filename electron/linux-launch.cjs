'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const X11_BACKEND_FLAG = '--ozone-platform=x11';
const RELAUNCH_ENV = 'LLAMADROME_X11_RELAUNCHED';

/*
 * Chromium picks its display backend before the app's main script loads.
 * Adding --ozone-platform=x11 through app.commandLine leaves the browser and
 * its child processes on different backends, which crashes the GPU process
 * and leaves blank windows. These helpers decide when to start the app again
 * with the switch on the command line. Launch tools that need to keep control
 * of the entry process (for example automated tests) should pass
 * --ozone-platform=x11 explicitly.
 */

function isWaylandSessionWithDisplay(env = process.env) {
  return Boolean(
    env.DISPLAY &&
      (env.XDG_SESSION_TYPE === 'wayland' || env.WAYLAND_DISPLAY),
  );
}

function hasExplicitDisplayBackend(argv = process.argv) {
  return argv.some((arg) => arg.startsWith('--ozone-platform'));
}

function hasUsableLocalX11Display(env = process.env) {
  const display = String(env.DISPLAY || '');
  const local = /^(?:unix)?:(\d+)(?:\.\d+)?$/.exec(display);
  if (!local) return Boolean(display);
  return fs.existsSync(`/tmp/.X11-unix/X${local[1]}`);
}

function resolveRelaunchCommand(env = process.env, execPath = process.execPath, argv = process.argv) {
  const appImage = env.APPIMAGE;
  const appDir = env.APPDIR;
  const fromAppImage = Boolean(
    appImage &&
      appDir &&
      execPath.startsWith(`${appDir}${path.sep}`),
  );
  return {
    execPath: fromAppImage ? appImage : execPath,
    args: [...argv.slice(1), X11_BACKEND_FLAG],
  };
}

function shouldRelaunchForX11(env = process.env, argv = process.argv, platform = process.platform) {
  if (platform !== 'linux') return false;
  if (env.ELECTRON_RUN_AS_NODE === '1') return false;
  if (env[RELAUNCH_ENV] === '1') return false;
  if (hasExplicitDisplayBackend(argv)) return false;
  if (!isWaylandSessionWithDisplay(env)) return false;
  return hasUsableLocalX11Display(env);
}

function relaunchForX11({
  env = process.env,
  argv = process.argv,
  execPath = process.execPath,
  platform = process.platform,
  spawnImpl = spawn,
} = {}) {
  if (!shouldRelaunchForX11(env, argv, platform)) return false;

  const { execPath: target, args } = resolveRelaunchCommand(env, execPath, argv);
  try {
    const child = spawnImpl(target, args, {
      detached: true,
      stdio: 'inherit',
      env: { ...env, [RELAUNCH_ENV]: '1' },
    });
    child.once('error', (error) => {
      console.error('Could not start the X11 instance:', error);
    });
    if (!child.pid) return false;
    child.unref();
    console.log('Restarting LlamaDrome with the X11 display backend.');
    return true;
  } catch (error) {
    console.error('Could not start the X11 instance:', error);
    return false;
  }
}

module.exports = {
  X11_BACKEND_FLAG,
  RELAUNCH_ENV,
  isWaylandSessionWithDisplay,
  hasExplicitDisplayBackend,
  hasUsableLocalX11Display,
  resolveRelaunchCommand,
  shouldRelaunchForX11,
  relaunchForX11,
};
