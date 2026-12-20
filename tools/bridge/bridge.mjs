// THE.BOARD 4codds bridge agent. Drives a real Brave (so Cloudflare sees a real browser) over the DevTools protocol:
// opens 4codds.com, injects the in-page relay on every navigation, and keeps the tab alive. No extension, nothing to paste.
// Config: tools/bridge/config.json { "ingestUrl": "..." or ["...", "..."] (every board to feed), "ingestToken": "...", "bravePath": "...", "port": 9222 }.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(here, 'config.json'), 'utf8'));
const BRAVE = cfg.bravePath || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const PORT = cfg.port || 9222;
const PROFILE = cfg.profileDir || path.join(os.homedir(), '.the-board-bridge', 'brave-profile');
const START_URL = 'https://4codds.com/football/nfl';
// ingestUrl: one URL, or a list of URLs and/or { url, token } entries (a board with its own INGEST_TOKEN).
const TARGETS = [].concat(cfg.ingestUrl || []).filter(Boolean).map((x) => (typeof x === 'string' ? { url: x, token: cfg.ingestToken } : { url: x.url, token: x.token || cfg.ingestToken })).filter((t) => t.url && t.token);
const inpage = fs.readFileSync(path.join(here, 'inpage.template.js'), 'utf8')
  .replace('__INGEST_TARGETS__', JSON.stringify(TARGETS));

if (!fs.existsSync(BRAVE)) { console.error('Brave not found at', BRAVE, '\nSet "bravePath" in tools/bridge/config.json.'); process.exit(1); }
fs.mkdirSync(PROFILE, { recursive: true });

console.log('Launching Brave (a window will open). On first run, pass any Cloudflare check and sign in to 4codds once.');
const brave = spawn(BRAVE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--restore-last-session=false', START_URL], { stdio: 'ignore', detached: false });
brave.on('exit', (c) => { console.log('Brave closed (', c, '). Bridge stopping.'); process.exit(0); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url) { const r = await fetch(url); return r.json(); }

let id = 0; const pending = new Map();
function rpc(ws, method, params = {}, sessionId) { return new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }); }

async function connect() {
  let ver = null; for (let i = 0; i < 60; i++) { try { ver = await getJSON(`http://localhost:${PORT}/json/version`); break; } catch { await sleep(500); } }
  if (!ver) throw new Error('Could not reach Brave DevTools on port ' + PORT);
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('debugger socket error')); });
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === 'Target.attachedToTarget') attachPage(ws, m.params.sessionId, m.params.targetInfo); };
  await rpc(ws, 'Target.setDiscoverTargets', { discover: true });
  await rpc(ws, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  console.log('Bridge connected. Relaying 4codds ->', TARGETS.map((t) => t.url).join(', '), '\nKeep this window and the Brave window open. Minimise them; the board updates live.');
  return ws;
}
async function attachPage(ws, sessionId, info) {
  if (info.type !== 'page' || !/4codds\.com/.test(info.url || '')) return;
  try {
    await rpc(ws, 'Page.enable', {}, sessionId);
    await rpc(ws, 'Runtime.enable', {}, sessionId);
    await rpc(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: inpage }, sessionId);
    await rpc(ws, 'Runtime.evaluate', { expression: inpage }, sessionId);
    console.log(new Date().toLocaleTimeString(), 'injected relay into', info.url);
  } catch (e) { /* navigations re-attach */ }
}
async function main() {
  let fails = 0;
  for (;;) {
    try { const ws = await connect(); fails = 0; await new Promise((res) => { ws.onclose = () => { console.log('debugger disconnected; reconnecting…'); res(); }; }); }
    catch (e) { fails++; console.error('bridge:', e.message, fails >= 5 ? '(is the Brave window still open?)' : ''); }
    await sleep(Math.min(2000 * (fails + 1), 15000));
  }
}
setInterval(() => console.log(new Date().toLocaleTimeString(), 'bridge alive'), 60_000).unref?.();
main();
