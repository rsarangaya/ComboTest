// Serves the web export: node godot/serve.mjs  →  http://localhost:8126
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./build/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wasm': 'application/wasm', '.pck': 'application/octet-stream', '.png': 'image/png' };
createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]).split(/[\/]/).filter(x => x && x !== '..').join('/');
  const file = join(root, path || 'index.html');
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(+process.env.PORT || 8126, '127.0.0.1', function () { console.log('http://localhost:' + this.address().port); });
