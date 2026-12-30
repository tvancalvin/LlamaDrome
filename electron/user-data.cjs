'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const LEGACY_APP_NAME = 'Winamp Navidrome';
const MIGRATION_MARKER = '.migrated-from-winamp';
const PRIVATE_FILES = ['auth.json', 'window-state.json'];
const SKIP_NAMES = /(^|[\\/])(SingletonLock|SingletonSocket|SingletonCookie|lockfile|\.migrated-from-winamp)$/;

/* Return the PID of a running old app instance, or null when it is closed. */
function legacyInstancePid(legacyData) {
  try {
    const target = fs.readlinkSync(path.join(legacyData, 'SingletonLock'));
    const pid = Number(String(target).split('-').pop());
    if (!Number.isInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

function copyFileIfMissing(source, target) {
  if (!fs.existsSync(source) || fs.existsSync(target)) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

/*
 * Copy saved login, window positions and settings from the old app name.
 * A live Chromium profile is never copied. If the old app is still open, only
 * the app's own small files move now; the rest waits for a later start.
 */
function migrateLegacyAppData() {
  try {
    const currentData = app.getPath('userData');
    const legacyData = path.join(app.getPath('appData'), LEGACY_APP_NAME);
    if (!fs.existsSync(legacyData)) return false;

    const markerPath = path.join(currentData, MIGRATION_MARKER);
    if (fs.existsSync(markerPath)) return false;

    fs.mkdirSync(currentData, { recursive: true });

    if (legacyInstancePid(legacyData) !== null) {
      for (const name of PRIVATE_FILES) {
        copyFileIfMissing(path.join(legacyData, name), path.join(currentData, name));
      }
      return true;
    }

    fs.cpSync(legacyData, currentData, {
      recursive: true,
      force: false,
      errorOnExist: false,
      filter: (source) => !SKIP_NAMES.test(source),
    });
    fs.writeFileSync(markerPath, new Date().toISOString());
    return true;
  } catch (error) {
    console.error('Could not copy data from the old app name:', error);
    return false;
  }
}

module.exports = {
  LEGACY_APP_NAME,
  MIGRATION_MARKER,
  migrateLegacyAppData,
};
