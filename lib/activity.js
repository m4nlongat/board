// Access & activity record behind the Admin Center: devices (browser profiles), sessions and an event log.
import { clientIp } from './http.js';

const EVENT_CAP = 20_000;
const SESSION_GAP_MS = 30 * 60e3;

export function createActivity({ store }) {
  const devices = store.get('devices', {});   // id -> device record
  const events = store.get('events', []);     // ring buffer of request/interaction events
  const sportOf = (p) => (p.match(/^\/(nfl|ncaaf|mlb|nhl)\b/) || [])[1] || '';

  function describe(ua = '') {
    const os = /iPhone/.test(ua) ? 'iOS' : /iPad/.test(ua) ? 'iPadOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Unknown';
    const osVer = (ua.match(/(?:iPhone OS|CPU OS|Mac OS X|Android|Windows NT) ([\d_.]+)/) || [])[1]?.replace(/_/g, '.') || '';
    const b = ua.match(/(Edg|OPR|Brave|Chrome|CriOS|Firefox|FxiOS|Safari|Instagram|FBAN|FBAV)\/?([\d.]*)/g) || [];
    let browser = 'Unknown', bVer = '';
    if (/Instagram/.test(ua)) browser = 'Instagram'; else if (/FBAN|FBAV/.test(ua)) browser = 'Facebook'; else if (/Edg\//.test(ua)) [browser, bVer] = ['Edge', (ua.match(/Edg\/([\d.]+)/) || [])[1]]; else if (/OPR\//.test(ua)) [browser, bVer] = ['Opera', (ua.match(/OPR\/([\d.]+)/) || [])[1]]; else if (/CriOS\//.test(ua)) [browser, bVer] = ['Chrome', (ua.match(/CriOS\/([\d.]+)/) || [])[1]]; else if (/Chrome\//.test(ua)) [browser, bVer] = ['Chrome', (ua.match(/Chrome\/([\d.]+)/) || [])[1]]; else if (/FxiOS|Firefox\//.test(ua)) [browser, bVer] = ['Firefox', (ua.match(/(?:FxiOS|Firefox)\/([\d.]+)/) || [])[1]]; else if (/Safari\//.test(ua)) [browser, bVer] = ['Safari', (ua.match(/Version\/([\d.]+)/) || [])[1]];
    const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Unknown device';
    const inApp = /Instagram|FBAN|FBAV|Twitter|Line\//.test(ua);
    const bot = /bot|crawl|spider|slurp|facebookexternalhit|preview|curl|wget|python-requests/i.test(ua);
    return { os, osVer, browser, bVer: (bVer || '').split('.').slice(0, 2).join('.'), device, inApp, bot, ua };
  }

  function touch(req, { deviceId, role }) {
    const now = Date.now(); const ip = clientIp(req); const ua = String(req.headers['user-agent'] || '');
    let d = devices[deviceId];
    if (!d) { d = devices[deviceId] = { id: deviceId, first: now, last: now, role: role || 'guest', roleSet: null, label: '', ua, uas: [ua], ips: [ip], ipLast: ip, sports: {}, links: [], sessions: 0, lastSessionAt: 0, views: 0, clicks: 0, ctx: null, name: '', person: null }; }
    if (now - (d.lastSessionAt || 0) > SESSION_GAP_MS) { d.sessions = (d.sessions || 0) + 1; d.sessionStart = now; }
    d.lastSessionAt = now; d.last = now; d.ipLast = ip;
    if (!d.ips.includes(ip)) { d.ips.push(ip); if (d.ips.length > 20) d.ips.shift(); }
    if (ua && !d.uas.includes(ua)) { d.uas.push(ua); d.ua = ua; if (d.uas.length > 10) d.uas.shift(); }
    if (role === 'owner') { d.role = 'owner'; d.ownerAt = d.ownerAt || now; }
    store.save('devices');
    return d;
  }

  function log(req, { k = 'req', text = '', role, deviceId, status, ms, lvl, sport, extra } = {}) {
    const p = req.url.split('?')[0];
    const ev = { t: Date.now(), dev: deviceId || req.deviceId || '', role: role || req.role || 'guest', ip: clientIp(req), sp: sport ?? sportOf(p), k, m: req.method, p, s: status ?? null, ms: ms ?? null, id: Math.random().toString(16).slice(2, 12), ...(text ? { text } : {}), ...(lvl ? { lvl } : {}), ...(extra || {}) };
    events.push(ev); if (events.length > EVENT_CAP) events.splice(0, events.length - EVENT_CAP);
    const d = devices[ev.dev]; if (d) { if (k === 'req' && /^\/(nfl|ncaaf|mlb|nhl)\/?$/.test(p)) d.views = (d.views || 0) + 1; if (k === 'tap') d.clicks = (d.clicks || 0) + 1; if (ev.sp) d.sports[ev.sp] = (d.sports[ev.sp] || 0) + 1; }
    store.save('events');
    return ev;
  }

  return { devices, events, touch, log, describe };
}
