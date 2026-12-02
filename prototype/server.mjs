// Local static preview only. PDF files are opened in browser memory, never uploaded.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const types = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.ttf': 'font/ttf', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (path === '/favicon.ico') { res.writeHead(204).end(); return; }
  if (path === '/') { res.writeHead(302, { Location: '/prototype/index.html' }).end(); return; }
  const file = resolve(root, '.' + (path === '/' ? '/prototype/index.html' : path));
  if (!file.startsWith(root + sep) || path.includes('/.') || !(file.startsWith(root + '/prototype/') || file.startsWith(root + '/node_modules/mupdf/dist/'))) { res.writeHead(403).end(); return; }
  try {
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch { res.writeHead(404).end('Not found'); }
});
server.listen(Number(process.env.PDF_PROTOTYPE_PORT || 4173), '127.0.0.1', () => console.log(`PDF prototype: http://127.0.0.1:${server.address().port}`));
