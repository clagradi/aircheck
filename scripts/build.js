import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, 'dist');
await mkdir(out, { recursive: true });
for (const name of ['app.js', 'flip.js', 'flip.css', 'tape.js', 'mara.mp3', 'style.css', 'icon.svg']) {
  await cp(path.join(root, 'public', name), path.join(out, name));
}
await mkdir(path.join(out, 'shared'), { recursive: true });
for (const name of ['game.js', 'rehearsal.js', 'side-b.js', 'spare.js']) {
  await cp(path.join(root, 'shared', name), path.join(out, 'shared', name));
}
const source = await readFile(path.join(root, 'public/index.html'), 'utf8');
if (!source.includes('data-rehearsal="server"')) throw new Error('Missing explicit rehearsal mode.');
await writeFile(path.join(out, 'index.html'), source
  .replace('data-rehearsal="server"', 'data-rehearsal="browser"')
  .replace('Local rehearsal. Scripted dialogue. No phone call.', 'Browser simulation. Scripted dialogue. No phone call.')
  .replace('Connecting to the local archive…', 'Opening a fresh browser archive…'));
await cp(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));
await writeFile(path.join(out, '.nojekyll'), '');
console.log('Static rehearsal built in dist/. Serve this directory under /aircheck/ or another subdirectory.');
