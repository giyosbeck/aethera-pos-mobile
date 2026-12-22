/* global __dirname */
const { existsSync } = require('node:fs');
const { join } = require('node:path');

// app.json is the app's config. This file adds two things on top of it, each only when asked for:
//   - Firebase (push on Android), when google-services.json lies next to it — a missing file named in the config would
//     break `expo prebuild` in every checkout without it;
//   - the Google Play variant, when AETHERA_STORE=play (scripts/build-play-aab.sh).
// Without either the config is app.json unchanged: the sideload APK, `eas update` and every other script see exactly
// what they saw before this file existed.
//
// Play forbids an app updating itself outside Play, so the Play build:
//   - has no REQUEST_INSTALL_PACKAGES (removed from the merged manifest, libraries included), nor SYSTEM_ALERT_WINDOW;
//   - gets versionCode PLAY_VERSION_CODE_FROM + the sideload versionCode. The JS self-update stays off on any
//     installed versionCode at or above it (src/data/apk-release.ts), and the sideload feed (always below it) can never
//     be "newer" — even for an OTA built from code older than that gate (same runtime, same channel).
const PLAY_VERSION_CODE_FROM = 1000;
const FIREBASE = 'google-services.json';
const INSTALL_PACKAGES = 'android.permission.REQUEST_INSTALL_PACKAGES';
// Added by the prebuild template, never used (no overlays): one less permission for the Play review to question.
const OVERLAY = 'android.permission.SYSTEM_ALERT_WINDOW';

const withFirebase = (config) =>
  existsSync(join(__dirname, FIREBASE)) ? { ...config, android: { ...config.android, googleServicesFile: `./${FIREBASE}` } } : config;

module.exports = ({ config: base }) => {
  const config = withFirebase(base);
  const store = process.env.AETHERA_STORE;
  if (!store) return config;
  if (store !== 'play') throw new Error(`app.config.js: unknown AETHERA_STORE "${store}" (only "play")`);
  const { android } = config;
  if (android.versionCode >= PLAY_VERSION_CODE_FROM) {
    throw new Error('app.config.js: the sideload versionCode reached the Play range — move PLAY_VERSION_CODE_FROM');
  }
  return {
    ...config,
    android: {
      ...android,
      versionCode: PLAY_VERSION_CODE_FROM + android.versionCode,
      permissions: android.permissions.filter((permission) => permission !== INSTALL_PACKAGES),
      blockedPermissions: [...(android.blockedPermissions ?? []), INSTALL_PACKAGES, OVERLAY],
    },
  };
};
