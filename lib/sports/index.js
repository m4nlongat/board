// Sport APIs mount here. Until each sport's engine lands, unknown sport API routes answer 404 like the original did.
import { json } from '../http.js';

export async function createSports({ root, store, activity, owner, fourcodds }) {
  const engines = {};
  for (const sport of ['nfl', 'ncaaf', 'mlb', 'nhl']) {
    try { const mod = await import(`./${sport}.js`); engines[sport] = await mod.create({ sport, root, store, activity, owner, fourcodds }); }
    catch (err) { if (err.code !== 'ERR_MODULE_NOT_FOUND') console.error(`sport ${sport} failed to start:`, err); }
  }
  async function handle(req, res, ctx) {
    const m = ctx.url.pathname.match(/^\/(nfl|ncaaf|mlb|nhl)\/api(\/.*)?$/);
    if (!m) return false;
    const eng = engines[m[1]];
    if (!eng) return json(req, res, 404, { error: 'Not found' }), true;
    return eng.handle(req, res, { ...ctx, rest: m[2] || '/' });
  }
  // Site-wide /health in the shape feeds.js reads: feeds.sharp / feeds.owls with connection, streamHealthy, books per sport.
  const health = (extra) => {
    const per = Object.fromEntries(Object.entries(engines).map(([k, e]) => [k, e.health?.() || { ok: true }]));
    const books = Object.fromEntries(Object.entries(per).map(([k, h]) => [k, h.feed?.books || h.sharp?.books || []]));
    const lastReceivedAt = Math.max(0, ...Object.values(per).map((h) => h.feed?.lastReceivedAt || h.weeks?.[0]?.at || 0));
    const sharp = { provider: 'polling', enabled: true, connection: 'polling', connected: Object.values(per).every((h) => h.ok !== false), streamHealthy: false, snapshotComplete: true, websocketAccess: 'not_included', books, lastReceivedAt: lastReceivedAt || null, lastFrameAt: null, transportLatencyMs: null, latencyKind: 'PROVIDER_DELIVERY' };
    const owls = { enabled: false, connection: 'polling', connected: false, streamHealthy: false, lastReceivedAt: null, transportLatencyMs: null, books: Object.fromEntries(Object.keys(per).map((k) => [k, []])) };
    return { ok: true, app: 'the-board', ...extra, oddsFeed: owls, feeds: { sharp, owls }, sports: per };
  };
  // The 4codds bridge posts one sport at a time; nfl+ncaaf both live under football.
  const applyLive = (sport) => { for (const [k, e] of Object.entries(engines)) if ((k === sport || ((sport === 'nfl' || sport === 'ncaaf') && (k === 'nfl' || k === 'ncaaf'))) && e.applyLive) { try { e.applyLive(); } catch (err) { console.error(`applyLive ${k}:`, err.message); } } };
  const clientCount = () => Object.values(engines).reduce((n, e) => n + (e.clientCount?.() || 0), 0);
  const close = () => Object.values(engines).forEach((e) => e.close?.());
  return { handle, health, clientCount, close, engines, applyLive };
}
