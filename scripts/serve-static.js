import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist');
const types = { '.mp3': 'audio/mpeg', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' };
createServer(async (req, res) => {
  const raw = req.url.split('?')[0];
  if (!raw.startsWith('/aircheck/') || raw.includes('%') || raw.includes('..') || raw.includes('\\')) {
    res.writeHead(404).end();
    return;
  }
  const relative = raw.slice('/aircheck/'.length) || 'index.html';
  if (!['index.html', 'app.js', 'flip.js', 'flip.css', 'tape.js', 'mara.mp3', 'style.css', 'icon.svg', 'shared/game.js', 'shared/rehearsal.js', 'shared/side-b.js', 'shared/spare.js', 'LICENSE'].includes(relative)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const bytes = await readFile(path.join(root, relative));
    res.writeHead(200, { 'Content-Type': types[path.extname(relative)] || 'text/plain', 'Cache-Control': 'no-store' }).end(bytes);
  } catch { res.writeHead(404).end(); }
}).listen(4457, '127.0.0.1', () => console.log('Static rehearsal at http://127.0.0.1:4457/aircheck/'));
