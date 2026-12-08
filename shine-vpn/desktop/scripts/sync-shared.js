'use strict';

/**
 * Copies the canonical country list from ../shared into src/shared so the
 * packaged app only ships files that live inside this folder (electron-builder
 * will not follow `../` out of the app directory).
 *
 * Run automatically by `prestart` / `prebuild`.
 */

const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', '..', 'shared', 'countries.json');
const to = path.join(__dirname, '..', 'src', 'shared', 'countries.json');

fs.mkdirSync(path.dirname(to), { recursive: true });
fs.copyFileSync(from, to);
console.log(`synced shared/countries.json -> src/shared/countries.json`);
