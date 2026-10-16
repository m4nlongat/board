// Client activity beacons (activity.js in the front end): folded into the Admin Center's device records.
import { readBody } from './http.js';

const KIND_MAP = { visit_open: 'visit', page_view: 'view', app_action: 'act', client_error: 'err', click: 'click' };

export async function recordTelemetry(req, res, { activity, sport }) {
  let body = {}; try { body = await readBody(req, 200_000); } catch { /* ignore malformed beacons */ }
  const events = Array.isArray(body?.events) ? body.events.slice(0, 40) : [];
  const dev = activity.devices[req.deviceId];
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    const k = KIND_MAP[e.kind] || 'act';
    const extra = {};
    if (e.route) extra.r = String(e.route).slice(0, 24);
    if (e.data?.label) extra.label = String(e.data.label).slice(0, 40);
    if (e.data?.action) extra.action = String(e.data.action).slice(0, 24);
    if (e.kind === 'visit_open' && dev && e.data?.ctx && typeof e.data.ctx === 'object') { const c = e.data.ctx; dev.ctx = Object.fromEntries(Object.entries(c).filter(([key, v]) => ['vw', 'vh', 'sw', 'sh', 'dpr', 'tzo', 'touch', 'tz', 'locale', 'langs', 'standalone', 'visible', 'rtt', 'down', 'net', 'saver'].includes(key) && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length < 64)))); }
    const text = e.kind === 'visit_open' ? 'Opened the board' : e.kind === 'page_view' ? `Viewed ${extra.r || 'a page'}` : e.kind === 'click' ? `Tapped ${extra.label || 'something'}` : e.kind === 'app_action' ? ({ APP_FOREGROUND: 'Came back to the board', APP_BACKGROUND: 'Switched away', PAGE_EXIT: 'Closed the page', ONLINE: 'Back online', OFFLINE: 'Went offline' })[extra.action] || 'App event' : e.kind === 'client_error' ? 'Hit a client error' : 'Activity';
    activity.log(req, { k, text, sport, extra });
  }
  res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end();
  return true;
}
