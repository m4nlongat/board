import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
for (const f of ['.env.local', '.env']) loadEnv(path.join(root, f));

const { createApp } = await import('./lib/app.js');
const app = await createApp({ root });
const port = Number(process.env.PORT || 8787);
const server = http.createServer(app.handler);
server.keepAliveTimeout = 65_000;
server.listen(port, () => {
  console.log(`THE.BOARD listening on http://localhost:${port}`);
  if (process.env.OWNER_PATH) console.log(`Admin Center: http://localhost:${port}/owner-${process.env.OWNER_PATH}`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await app.shutdown(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000); });

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
