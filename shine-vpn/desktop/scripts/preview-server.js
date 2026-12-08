'use strict';

/**
 * Static preview server for the renderer.
 *
 * Serves src/renderer exactly as Electron does, but injects the mock bridge
 * (`window.shine`) so the UI can be opened in an ordinary browser and
 * inspected before the desktop shell exists.
 *
 *   node scripts/preview-server.js   ->  http://localhost:4173
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'src', 'renderer');
const PORT = process.env.PORT ? Number(process.env.PORT) : 4173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const countries = require('../../shared/countries.json').countries;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';

  // The mock bridge lives outside the renderer so it never ships.
  if (pathname === '/__mock.js') {
    const body = fs.readFileSync(path.join(__dirname, 'preview-mock.js'), 'utf8');
    res.writeHead(200, { 'content-type': MIME['.js'] });
    res.end(`window.__COUNTRIES__ = ${JSON.stringify(countries)};\n${body}`);
    return;
  }

  const file = path.join(ROOT, pathname);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
    return;
  }

  let body = fs.readFileSync(file);

  if (pathname === '/index.html') {
    // Inject the mock immediately before the app script.
    body = body
      .toString('utf8')
      .replace(
        '<script src="app.js"></script>',
        '<script src="/__mock.js"></script>\n  <script src="app.js"></script>'
      );
  }

  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(body);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Shine VPN preview: http://localhost:${PORT}`);
});
