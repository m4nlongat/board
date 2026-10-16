// Admin Center payloads (Devices / Activity / Security / exports), shaped like the original /owner-*/api/board.
import { clientIp } from './http.js';

const DAY = 86400e3, WEEK = 7 * DAY;
const PAGE_TEXT = { '/': 'Loaded an app page', '/api/manual': 'Loaded their own numbers', '/api/week': 'Opened a week of lines', '/api/day': 'Opened a slate', '/api/bets': 'Opened their tickets', '/api/me': 'Checked their seat', '/api/game': 'Opened a game', '/api/stream': 'Feed connected', '/api/keys': 'Opened key numbers', '/api/group': 'Opened the per-sport admin view', '/api/health': 'Checked the feeds' };

export function createAdmin({ store, activity, owner, ownerPath }) {
  const { devices, events, describe } = activity;

  const ipInfo = (ip) => ({ ip, source: 'x-forwarded-for', kind: /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|::1|fc|fd)/.test(ip) ? 'private' : 'public', observedAt: Date.now() });
  const textFor = (ev) => ev.text || (ev.k === 'req' ? (Object.entries(PAGE_TEXT).find(([k]) => ev.p === k || ev.p.endsWith(k))?.[1] || (/^\/(nfl|ncaaf|mlb|nhl)\/?$/.test(ev.p) ? 'Loaded an app page' : 'Request')) : ev.k === 'view' ? `Viewed ${ev.r || 'a page'}` : ev.k === 'click' ? 'Tapped something' : ev.k === 'visit' ? 'Walked in (boards are open, no link needed)' : ev.k === 'enter' ? 'Entered the board' : ev.k === 'auth' ? 'Signed in with the admin code' : 'Activity');

  function deviceRow(d, now, ownerIds) {
    const ua = describe(d.ua || '');
    const evs = events.filter((e) => e.dev === d.id);
    const last = evs[evs.length - 1] || null;
    const lastView = [...evs].reverse().find((e) => e.k === 'view' || (e.k === 'req' && /^\/(nfl|ncaaf|mlb|nhl)\/?$/.test(e.p))) || null;
    const today = now - (now % DAY);
    const sports = Object.entries(d.sports || {}).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const role = d.role === 'owner' ? 'owner' : 'guest';
    return {
      id: d.id, role, likelyYou: role !== 'owner' && ownerIds.ips.has(d.ipLast) && ownerIds.uas.has(d.ua), ownerAt: d.ownerAt || null, roleSet: d.roleSet || null, roleSeen: role,
      label: d.label || '', name: d.name || '', who: d.name || d.label || '', person: d.person || null, ipVersion: d.ipLast?.includes(':') ? 6 : 4, network: '',
      ua: d.ua || '', os: ua.os, osVer: ua.osVer, device: ua.device, model: '', browser: ua.browser, bVer: ua.bVer, inApp: ua.inApp ? 'in-app browser' : '', bot: ua.bot,
      ctx: d.ctx || null, ipLast: d.ipLast || '', ipInfo: ipInfo(d.ipLast || ''), ipCount: (d.ips || []).length,
      first: d.first, last: d.last, live: now - d.last < 90e3, streaming: d.streaming || 0, feedOnly: false, blocked: !!d.blocked, signoutPending: !!d.signoutPending,
      sessions: d.sessions || 0, sessionsToday: evs.filter((e) => e.t >= today && e.k === 'visit').length || (d.last >= today ? 1 : 0), timeOn: Math.max(0, (d.last || 0) - (d.first || 0)),
      views: d.views || 0, pageViews: d.views || 0, clicks: d.clicks || 0, tapsToday: evs.filter((e) => e.t >= today && (e.k === 'click' || e.k === 'tap')).length, events: evs.length,
      lastView: lastView ? { id: lastView.id, t: lastView.t, receivedAt: lastView.t, sp: lastView.sp || '', route: lastView.r || '', page: lastView.r ? `${cap(lastView.r)} ${String(lastView.sp || '').toUpperCase()}`.trim() : 'App page loaded', visitId: null, sessionId: `s_${d.id.slice(0, 8)}`, source: 'server', legacy: false } : null,
      lastInteractionAt: [...evs].reverse().find((e) => e.k === 'click' || e.k === 'act')?.t || null, sports,
      lastDo: last ? { t: last.t, text: textFor(last), sp: last.sp || '' } : { t: d.first, text: 'Walked in (boards are open, no link needed)', sp: '' },
      bets: betsFor(d.id),
    };
  }
  function betsFor(devId) {
    const all = Object.values(store.get('bets', {})).flat().filter((b) => b && b.dev === devId);
    const sum = (f) => all.reduce((n, b) => n + (Number(b[f]) || 0), 0);
    return { n: all.length, open: all.filter((b) => b.status === 'open').length, won: all.filter((b) => b.status === 'won').length, lost: all.filter((b) => b.status === 'lost').length, net: sum('net'), staked: sum('stake') };
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const decorate = (ev) => ({ ...ev, receivedAt: ev.t, text: textFor(ev), lvl: ev.lvl ?? (ev.k === 'req' && !/^\/api\//.test(ev.p.replace(/^\/(nfl|ncaaf|mlb|nhl)/, '')) ? 1 : 2), drole: devices[ev.dev]?.role || ev.role });

  function board(req) {
    const now = Date.now();
    const ownerDevs = Object.values(devices).filter((d) => d.role === 'owner');
    const ownerIds = { ips: new Set(ownerDevs.map((d) => d.ipLast)), uas: new Set(ownerDevs.map((d) => d.ua)) };
    const rows = Object.values(devices).sort((a, b) => b.last - a.last).map((d) => deviceRow(d, now, ownerIds));
    // People: group guest devices by (ip, ua) so one visitor on one browser counts once.
    const groups = new Map();
    for (const r of rows) { if (r.role === 'owner' || r.likelyYou) continue; const key = r.name ? 'n:' + r.name.toLowerCase() : 'd:' + r.ipLast + '|' + r.ua; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
    let unnamed = 0;
    const people = [...groups.values()].map((ds) => { const named = !!ds[0].name; const first = Math.min(...ds.map((d) => d.first)), last = Math.max(...ds.map((d) => d.last)); return { key: 'p' + ds[0].id.slice(0, 8), label: named ? ds[0].name : `Unnamed visitor ${++unnamed}`, named, first, last, role: 'guest', devices: ds.map((d) => d.id) }; }).sort((a, b) => b.last - a.last);
    // Number unnamed visitors oldest-first like the original (visitor 1 is the first ever seen).
    const byFirst = people.filter((p) => !p.named).sort((a, b) => a.first - b.first); byFirst.forEach((p, i) => { p.label = `Unnamed visitor ${i + 1}`; });
    const feed = events.slice(-250).reverse().map(decorate);
    const act = events.filter((e) => e.k !== 'req' || !/\/api\/(stream|telemetry|health)/.test(e.p)).slice(-500).reverse().map(decorate);
    const counts = { people: people.length, named: people.filter((p) => p.named).length, unnamed: people.filter((p) => !p.named).length, newWeek: people.filter((p) => now - p.first < WEEK).length, newToday: people.filter((p) => now - p.first < DAY).length, activeWeek: people.filter((p) => now - p.last < WEEK).length, yourProfiles: rows.filter((r) => r.role === 'owner').length, likelyYou: rows.filter((r) => r.likelyYou).length, profiles: rows.length };
    const ip = clientIp(req);
    return { now, owner: '', devices: rows, feed, activity: act, activityLimit: 500, counts, people, connection: { ip, source: req.headers['x-forwarded-for'] ? 'x-forwarded-for' : 'socket', kind: ipInfo(ip).kind } };
  }
  function device(id, req) {
    const d = devices[id]; if (!d) return { error: 'Not found' };
    const now = Date.now(); const ownerDevs = Object.values(devices).filter((x) => x.role === 'owner');
    const row = deviceRow(d, now, { ips: new Set(ownerDevs.map((x) => x.ipLast)), uas: new Set(ownerDevs.map((x) => x.ua)) });
    return { now, device: row, events: events.filter((e) => e.dev === id).slice(-500).reverse().map(decorate), ips: d.ips || [], uas: d.uas || [] };
  }
  // Security tab, shaped for admin-inline.js renderSec(): stats, alerts (signals), door (access log), blocked, ips.
  function security(req) {
    const now = Date.now(); const today = now - (now % DAY);
    const ownerDevs = Object.values(devices).filter((d) => d.role === 'owner');
    const ownerIds = { ips: new Set(ownerDevs.map((d) => d.ipLast)), uas: new Set(ownerDevs.map((d) => d.ua)) };
    const dv = Object.fromEntries(Object.values(devices).map((d) => [d.id, deviceRow(d, now, ownerIds)]));
    const recent = events.filter((e) => now - e.t < WEEK);
    const auth = recent.filter((e) => e.k === 'auth');
    const wrong = auth.filter((e) => /Wrong/.test(e.text || ''));
    const fails = events.filter((e) => now - e.t < DAY && e.k === 'req' && Number(e.s) >= 400);
    const alerts = [];
    const push = (sev, kind, text, ev, dev) => alerts.push({ sev, kind, text, dev: dev || ev?.dev || '', ip: ev?.ip || devices[dev]?.ipLast || '', t: ev?.t || now });
    // Wrong owner codes: 1-2 is a typo, 3+ from one IP is someone guessing.
    const wrongByIp = {}; for (const e of wrong) (wrongByIp[e.ip] ||= []).push(e);
    for (const [ip, evs] of Object.entries(wrongByIp)) push(evs.length >= 3 ? 'high' : 'med', 'Rejected owner code', `${evs.length} wrong code${evs.length === 1 ? '' : 's'} from ${ip} in the last 7 days`, evs[evs.length - 1]);
    // Owner sign-ins from an IP or browser the owner has not used before.
    const signins = auth.filter((e) => /Signed in/.test(e.text || ''));
    const knownIps = new Set(ownerDevs.flatMap((d) => d.ips || []));
    for (const e of signins) { const d = devices[e.dev]; if (d && (d.ips || []).indexOf(e.ip) > 0 && knownIps.size > 1) push('med', 'Owner sign-in from a new network', `Owner signed in from ${e.ip}`, e); }
    // Guest devices hitting owner URLs, or probing for files, or 404-scanning.
    const probes = {}; for (const e of fails) { const appApi = /^\/(nfl|ncaaf|mlb|nhl)\/api\/|^\/api\//.test(e.p); if (/\.php|\.env|wp-|\.git|\.\.|\/owner-[a-f0-9]{8,}\/?$/i.test(e.p) || (e.s === 404 && !appApi)) (probes[e.dev] ||= []).push(e); }
    for (const [dev, evs] of Object.entries(probes)) { if (evs.length >= 8 || evs.some((e) => /\.php|\.env|wp-|\.git|\.\./i.test(e.p))) push(evs.length >= 25 ? 'high' : 'med', 'Scanning for files', `${evs.length} failed requests, e.g. ${evs[0].p}`, evs[0], dev); }
    // Rate-limited (429) and blocked-profile activity.
    const limited = fails.filter((e) => e.s === 429); if (limited.length) push('med', 'Rate limited', `${limited.length} requests answered 429 in 24 h`, limited[limited.length - 1]);
    for (const d of Object.values(devices)) if (d.blocked && now - d.last < DAY) push('low', 'Blocked profile still visiting', `${d.label || d.name || d.id.slice(0, 8)} made requests after being blocked`, null, d.id);
    // Bots and in-app browsers that reached the owner area.
    for (const e of recent.filter((e) => /^\/owner-/.test(e.p) && e.role !== 'owner')) push('low', 'Owner URL opened by a guest', `${e.m} ${e.p} → ${e.s ?? '?'}`, e);
    alerts.sort((a, b) => ({ high: 0, med: 1, low: 2 }[a.sev] - { high: 0, med: 1, low: 2 }[b.sev]) || b.t - a.t);
    const door = [...auth, ...recent.filter((e) => e.k === 'enter' || e.k === 'handoff')].sort((a, b) => b.t - a.t).slice(0, 200).map((e) => ({ t: e.t, text: e.text || textFor(e), dev: e.dev, ip: e.ip }));
    const blocked = Object.values(devices).filter((d) => d.blocked).map((d) => ({ id: d.id, at: d.blockedAt || d.last }));
    const ipMap = {};
    for (const d of Object.values(devices)) for (const ip of d.ips || []) { const x = (ipMap[ip] ||= { ip, devs: new Set(), last: 0 }); x.devs.add(d.id); x.last = Math.max(x.last, d.last || 0); }
    const ips = Object.values(ipMap).sort((a, b) => b.last - a.last).slice(0, 100).map((x) => ({ ip: x.ip, devs: [...x.devs].slice(0, 12), shared: x.devs.size > 2, last: x.last, lookup: ipInfo(x.ip).kind === 'private' ? null : `https://ipinfo.io/${encodeURIComponent(x.ip)}` }));
    const stats = { high: alerts.filter((a) => a.sev === 'high').length, signinsToday: events.filter((e) => e.t >= today && (e.k === 'enter' || (e.k === 'auth' && /Signed in/.test(e.text || '')) || (e.k === 'req' && /^\/(nfl|ncaaf|mlb|nhl)\/?$/.test(e.p)))).length, wrongToday: wrong.filter((e) => e.t >= today).length, newDevicesWeek: Object.values(devices).filter((d) => now - d.first < WEEK).length, failsDay: fails.length, blocked: blocked.length };
    return { now, stats, alerts: alerts.slice(0, 100), door, blocked, ips, devices: dv, ownerPath: ownerPath ? `/owner-${ownerPath}` : null, connection: ipInfo(clientIp(req)) };
  }
  function exportRecords(fmt, dev) {
    const evs = dev ? events.filter((e) => e.dev === dev) : events;
    if (fmt === 'json') return { exported: new Date().toISOString(), devices: dev ? { [dev]: devices[dev] } : devices, events: evs };
    const cols = ['time_iso', 'device', 'who', 'role', 'sport', 'kind', 'what', 'ip', 'os', 'browser', 'method', 'path', 'status', 'ms', 'label', 'route', 'user_agent'];
    const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [cols.join(',')];
    for (const e of evs) { const d = devices[e.dev] || {}; const ua = describe(d.ua || ''); lines.push([new Date(e.t).toISOString(), e.dev, d.name || '', e.role, e.sp || '', e.k, textFor(e), e.ip, `${ua.os} ${ua.osVer}`.trim(), `${ua.browser} ${ua.bVer}`.trim(), e.m || '', e.p || '', e.s ?? '', e.ms ?? '', d.label || '', e.r || '', d.ua || ''].map(esc).join(',')); }
    return lines.join('\n') + '\n';
  }
  return { board, device, security, export: exportRecords };
}
