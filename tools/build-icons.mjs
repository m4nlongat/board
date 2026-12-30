// The home-screen PNGs, drawn from web/ui/icons/icon.svg so there is one mark to edit: node tools/build-icons.mjs
// (CHROME=/path/to/chrome if none is found). "any" icons keep the rounded tile on a clear ground. The Apple and Android
// maskable ones are painted to the edges, because the phone cuts its own shape out of them.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = new URL('../web/ui/icons/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', dir), 'utf8');
const bleed = svg.replace('rx="116" ', '');
const OUT = [['icon-192.png', 192, svg], ['icon-512.png', 512, svg], ['icon-maskable-512.png', 512, bleed], ['apple-touch-icon.png', 180, bleed]];

const port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME || '/root/.cache/ms-playwright/chrome', ['--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'icons-'))}`, 'about:blank'], { stdio: 'ignore' });
try {
  let page;
  for (let i = 0; i < 60 && !page; i++) { await new Promise((r) => setTimeout(r, 150)); try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ } }
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const waiting = {};
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting[m.id]?.(m.result); };
  const send = (method, params = {}) => new Promise((r) => { waiting[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  for (const [name, size, art] of OUT) {
    await send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    const html = `<body style="margin:0"><img width="${size}" height="${size}" src="data:image/svg+xml;base64,${Buffer.from(art).toString('base64')}">`;
    await send('Page.navigate', { url: `data:text/html;base64,${Buffer.from(html).toString('base64')}` });
    await new Promise((r) => setTimeout(r, 500));
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
    writeFileSync(new URL(name, dir), Buffer.from(data, 'base64'));
    console.log(name, size);
  }
} finally { chrome.kill('SIGKILL'); }
process.exit(0);
