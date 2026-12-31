// THE.BOARD 4codds bridge agent. Drives a real Brave (so Cloudflare sees a real browser) over the DevTools protocol:
// opens 4codds.com, injects the in-page relay on every navigation, and keeps the tab alive. No extension, nothing to paste.
// It runs by itself: `node bridge.mjs --install` makes it a login item that macOS restarts if it stops. The Brave window
// sits off screen; a watchdog reloads 4codds when prices stop arriving, relaunches Brave if it closes, and only brings
// the window back (with a notification) when 4codds needs a person: a browser check or a sign-in.
// Config: tools/bridge/config.json { "ingestUrl": "..." or ["...", "..."] (every board to feed), "ingestToken": "...", "bravePath": "...", "port": 9222 }.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
if (process.argv.includes('--install') || process.argv.includes('--uninstall')) { await (await import('./install.mjs')).run(process.argv.includes('--uninstall')); process.exit(0); }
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

// Off screen unless cfg.show, and never throttled for being hidden: a background tab's timers would slow the relay.
const ARGS = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--restore-last-session=false',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...(cfg.show ? [] : ['--window-position=-3000,40', '--window-size=1280,860']), START_URL];
let brave = null;
function launch() {
  console.log(new Date().toLocaleTimeString(), 'launching Brave', cfg.show ? '' : '(off screen)');
  brave = spawn(BRAVE, ARGS, { stdio: 'ignore', detached: false });
  brave.on('exit', (c) => { console.log(new Date().toLocaleTimeString(), 'Brave closed (', c, '); starting it again in 10 s.'); brave = null; setTimeout(launch, 10_000); });
}
launch();
// A notice in the corner of the screen (macOS), at most once every 30 minutes for the same thing.
const told = {};
function notify(key, text) { if (Date.now() - (told[key] || 0) < 30 * 60e3) return; told[key] = Date.now(); console.log('NOTICE:', text); if (process.platform === 'darwin') execFile('osascript', ['-e', `display notification ${JSON.stringify(text)} with title "THE.BOARD bridge"`], () => {}); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url) { const r = await fetch(url); return r.json(); }

let id = 0; const pending = new Map(); const pages = new Map(); let live = null;
function rpc(ws, method, params = {}, sessionId) { return new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }); }

async function connect() {
  let ver = null; for (let i = 0; i < 60; i++) { try { ver = await getJSON(`http://localhost:${PORT}/json/version`); break; } catch { await sleep(500); } }
  if (!ver) throw new Error('Could not reach Brave DevTools on port ' + PORT);
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('debugger socket error')); });
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === 'Target.attachedToTarget') attachPage(ws, m.params.sessionId, m.params.targetInfo); };
  live = ws; pages.clear();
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
    pages.set(sessionId, { targetId: info.targetId, since: Date.now() });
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
// Every minute: is 4codds still sending prices into the page, and is every board taking them?
const STALE = (cfg.staleMinutes || 4) * 60e3;
async function watch() {
  const ws = live; if (!ws || ws.readyState !== 1) return;
  if (!pages.size) { try { await rpc(ws, 'Target.createTarget', { url: START_URL }); } catch {} return; }
  for (const [sid, p] of pages) {
    let v; try { v = (await rpc(ws, 'Runtime.evaluate', { expression: 'JSON.stringify({t:document.title,u:location.href,last:window.__TB_LAST__||0,sent:window.__TB_SENT__||{}})', returnByValue: true }, sid))?.result?.value; } catch { pages.delete(sid); continue; }
    const s = JSON.parse(v || '{}'), age = Date.now() - (s.last || p.since), blocked = /just a moment|attention required|checking your browser/i.test(s.t || ''), signin = /log ?in|sign ?in/i.test(s.u || '') || /log ?in|sign ?in/i.test(s.t || '');
    if (blocked || signin) {
      notify('person', blocked ? '4codds wants a browser check. The Brave window is on screen: pass it once and it goes back to work.' : '4codds signed you out. Sign in once in the Brave window that just opened.');
      try { const w = await rpc(ws, 'Browser.getWindowForTarget', { targetId: p.targetId }); await rpc(ws, 'Browser.setWindowBounds', { windowId: w.windowId, bounds: { left: 80, top: 60, windowState: 'normal' } }); } catch {}
      continue;
    }
    if (age > STALE) { console.log(new Date().toLocaleTimeString(), `no prices for ${Math.round(age / 60e3)} min; reloading 4codds`); p.since = Date.now(); try { await rpc(ws, 'Page.reload', { ignoreCache: true }, sid); } catch {} continue; }
    for (const [url, r] of Object.entries(s.sent)) if (r && r.ok === false) notify(`refused:${url}`, `The board at ${url} is not taking prices (${r.why}). Check the ingest token in config.json.`);
    if (!cfg.show) { try { const w = await rpc(ws, 'Browser.getWindowForTarget', { targetId: p.targetId }); if (w.bounds.left > -1000 && !told.person) await rpc(ws, 'Browser.setWindowBounds', { windowId: w.windowId, bounds: { left: -3000, top: 40 } }); } catch {} }
    told.person = 0;
  }
}
setInterval(() => { watch().catch(() => {}); }, 60_000).unref?.();
setInterval(() => console.log(new Date().toLocaleTimeString(), 'bridge alive', pages.size ? `(${pages.size} 4codds tab${pages.size > 1 ? 's' : ''})` : '(no 4codds tab)'), 5 * 60_000).unref?.();
main();
