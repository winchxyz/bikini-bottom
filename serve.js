// Tiny static server for the scene, plus a POST /shot endpoint the page uses to
// hand rendered frames back to disk (handy for reviewing the look without
// screen-capturing the browser).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5178);
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/shot')) {
    const name = new URL(req.url, 'http://x').searchParams.get('name') || 'latest';
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const m = /^data:image\/(png|jpeg);base64,/.exec(body);
      if (!m) { res.writeHead(400).end('not a data url'); return; }
      const ext = m[1] === 'png' ? '.png' : '.jpg';
      const file = path.join(SHOTS, name.replace(/[^\w.-]/g, '') + ext);
      fs.writeFileSync(file, Buffer.from(body.slice(m[0].length), 'base64'));
      res.writeHead(200, { 'access-control-allow-origin': '*' }).end(file);
      process.stdout.write(`shot → ${file}\n`);
    });
    return;
  }

  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    'cache-control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`bikini bottom on http://127.0.0.1:${PORT}\n`);
});
