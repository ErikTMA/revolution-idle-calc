// Local development server: serves the static page and the save decoder on one port.
// usage: SAVE_KEY=... node server/dev-server.js [port]
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { server: decoder } = require('./save-decoder.js');
const root = path.join(__dirname, '..');
const api = decoder();
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) return api.emit('request', req, res);
  const file = req.url === '/' ? 'index.html' : req.url.slice(1).split('?')[0];
  if (!['index.html', 'sim.js'].includes(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(file)] });
  fs.createReadStream(path.join(root, file)).pipe(res);
}).listen(Number(process.argv[2] || 8080), () => console.log('dev server on', process.argv[2] || 8080));
