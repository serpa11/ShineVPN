'use strict';

/**
 * Downloads a small SVG flag for every country in shared/countries.json.
 *
 * Windows has no font that renders emoji flag sequences (Segoe UI Emoji
 * deliberately ships letter pairs instead), so the desktop app uses real SVGs.
 * Mobile platforms render emoji flags natively and do not run this script.
 *
 * Any country we cannot fetch falls back to a two-letter badge in the UI.
 *
 *   node scripts/fetch-flags.js
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const OUT = path.join(__dirname, '..', 'src', 'renderer', 'flags');
const countries = require('../../shared/countries.json').countries;

function get(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'ShineVPN/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolve(get(res.headers.location));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error('HTTP ' + res.statusCode));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
  });
}

async function one(code) {
  const sources = [
    `https://flagcdn.com/${code.toLowerCase()}.svg`,
    `https://flagpedia.net/data/flags/svg/${code.toLowerCase()}.svg`,
  ];
  for (const url of sources) {
    try {
      const buf = await get(url);
      const text = buf.toString('utf8');
      if (!/^<svg[\s>]/i.test(text.trim())) continue;
      fs.writeFileSync(path.join(OUT, code.toLowerCase() + '.svg'), text);
      return true;
    } catch (_) {
      /* try the next source */
    }
  }
  return false;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const codes = [...new Set(countries.map((c) => c.code))];
  let ok = 0;
  const missing = [];

  // Modest concurrency: flagcdn is fine with it, and246 serial requests are slow.
  const queue = codes.slice();
  const workers = Array.from({ length: 12 }, async () => {
    for (;;) {
      const code = queue.shift();
      if (!code) return;
      if (await one(code)) ok++;
      else missing.push(code);
    }
  });
  await Promise.all(workers);

  console.log(`flags: ${ok}/${codes.length} downloaded`);
  if (missing.length) console.log('missing (will fall back to a code badge): ' + missing.join(', '));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
