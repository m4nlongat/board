// Request router: identity + activity logging, then the front end, owner area, site-wide APIs and the sport APIs.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, html, notFound, serveFile, clientIp } from './http.js';
import { Store } from './store.js';
import { createFrontend } from './frontend.js';
import { createUi } from './ui.js';
import { createOwner } from './owner.js';
import { createActivity } from './activity.js';
import { createAdmin } from './admin.js';
import { identify } from './identity.js';
import { createSports } from './sports/index.js';
import { createOpportunities } from './opportunities.js';
import { createProof } from './proof.js';
import { createEdges } from './edges.js';
import { createCalibration } from './calibration.js';
import { createMyBooks } from './mybooks.js';
import { createProps } from './props.js';
import { quoteOf } from './betprice.js';
import { createForm } from './form.js';
import { createTracked } from './tracked.js';
import { createSlipRead } from './slipread.js';
import { createPerformance } from './performance.js';
import { createPosted } from './posted.js';
import { createReceipts } from './receipts.js';
import { createLive } from './live.js';
import { createGamecast } from './gamecast.js';
import { createWire } from './wire.js';
import { createFourcodds } from './fourcodds.js';
import { createIngest } from './ingest.js';
import { createPinnodds } from './pinnodds.js';
import { createRundown } from './rundown.js';
import { createUnabated } from './unabated.js';
import { createSgo } from './sgo.js';
import { mergeFeeds } from './merge.js';
import { createOddsBoard } from './oddsboard.js';

export async function createApp({ root }) {
  const env = process.env;
  const ownerPath = env.OWNER_PATH && /^[a-f0-9]{16,64}$/i.test(env.OWNER_PATH) ? env.OWNER_PATH : '';
  if (!ownerPath && env.OWNER_PATH) console.warn('OWNER_PATH must be 16-64 hex characters; owner area disabled.');
  const store = new Store(path.resolve(root, env.DATA_DIR || 'data'));
  const activity = createActivity({ store });
  const ui = createUi({ root });
  const frontend = createFrontend({ root, ownerPath, ui });
  const owner = createOwner({ root, store, ownerPath, adminCode: env.ADMIN_CODE || '', sessionSecret: env.SESSION_SECRET || '', frontend, activity });
  const admin = createAdmin({ store, activity, owner, ownerPath });
  const fourcodds = createFourcodds();
  const pinnodds = createPinnodds({ apiKey: env.PINNY_API || '', log: (m) => console.log(m) });
  pinnodds.start();
  const rundown = createRundown({ onUpdate: (s) => sports?.applyLive?.(s), apiKey: env.RUNDOWN_API_KEY || '', pollMs: Number(env.RUNDOWN_POLL_MS) || undefined, log: (m) => console.log(m) });
  rundown.start();
  const unabated = createUnabated({ onUpdate: (s) => sports?.applyLive?.(s), apiKey: env.UNABATED_API_KEY || '', pollMs: Number(env.UNABATED_POLL_MS) || (env.RAILWAY_DEPLOYMENT_ID ? undefined : 120_000), log: (m) => console.log(m) });
  unabated.start();
  const sgo = createSgo({ onUpdate: (s) => sports?.applyLive?.(s), apiKey: env.SPORTSGAMEODDS_API_KEY || '', pollMs: Number(env.SGO_POLL_MS) || undefined, share: Number(env.SGO_SHARE) || (env.RAILWAY_DEPLOYMENT_ID ? 0.8 : 0.1), log: (m) => console.log(m) });
  sgo.start();
  // Combined external odds, same interface the engines expect (linesFor(sport, home, away, homeShort, awayShort, start)).
  const extOdds = {
    linesFor: (sport, h, a, hs, as, start) => mergeFeeds(
      [fourcodds, pinnodds, sgo, unabated, rundown].filter((f) => f.enabled !== false).map((f) => ({ feed: f, res: f.linesFor(sport, h, a, hs, as, start) }))),
    health: fourcodds.health, freshAt: fourcodds.freshAt,
  };
  // Per-source speed report for the feed panel: how long a request takes (latency), how old the newest quote is (data age),
  // and any delay the provider itself declares. Fetch speed and price freshness are reported separately on purpose.
  function sourcesHealth() {
    const now = Date.now(), sum = (o) => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const poll = (id, name, role, h, enabled) => {
      const lastOk = Math.max(0, ...Object.values(h.lastOk || {})), pollMs = h.pollMs || 30_000;
      if (enabled && h.holdUntil > now) return { id, name, role, state: 'idle', paused: true, latencyMs: h.latencyMs ?? null, dataAgeMs: h.newestAt ? Math.max(0, now - h.newestAt) : null, delaySec: h.delaySec ?? null, pollSec: Math.round(pollMs / 1000), events: sum(h.events), error: null, note: `Provider rate limit: paused until ${new Date(h.holdUntil).toISOString().slice(11, 16)} UTC` };
      if (enabled && h.rate?.paused) return { id, name, role, state: 'idle', paused: true, latencyMs: h.latencyMs ?? null, dataAgeMs: h.newestAt ? Math.max(0, now - h.newestAt) : null, delaySec: null, pollSec: null, events: sum(h.events), error: null, note: `Paused: ${h.rate.paused}` };
      const state = !enabled ? 'off' : !lastOk ? (h.lastErr ? 'error' : 'starting') : now - lastOk > pollMs * 3 + 60_000 ? 'error' : 'polling';
      return { id, name, role, state, latencyMs: h.latencyMs ?? null, dataAgeMs: h.newestAt ? Math.max(0, now - h.newestAt) : null, delaySec: h.delaySec ?? null, pollSec: Math.round(pollMs / 1000), events: sum(h.events), error: state === 'error' ? h.lastErr : null };
    };
    const fcAt = Math.max(0, ...['nfl', 'ncaaf', 'mlb', 'nhl'].map((k) => fourcodds.freshAt(k)));
    const fcGames = sum(Object.fromEntries(Object.entries(fourcodds.health().sports).map(([k, v]) => [k, v.games])));
    return [
      { ...poll('sgo', 'SportsGameOdds', 'Primary · fastest', sgo.health(), sgo.enabled) },
      { id: 'fourcodds', name: '4codds bridge', role: 'Fallback · every book (push)', state: !fcAt ? 'idle' : now - fcAt < 60_000 ? 'live' : 'idle', latencyMs: null, dataAgeMs: fcAt ? now - fcAt : null, delaySec: null, pollSec: null, events: fcGames, error: null },
      poll('pinnodds', 'PinnOdds', 'Pinnacle sharp line', pinnodds.health(), pinnodds.enabled),
      poll('unabated', 'Unabated', 'Fallback', unabated.health(), unabated.enabled),
      poll('rundown', 'TheRundown', 'Fallback (delayed)', rundown.health(), rundown.enabled),
    ];
  }
  const sports = await createSports({ root, store, activity, owner, fourcodds: extOdds });
  const ingest = createIngest({ fourcodds, token: env.INGEST_TOKEN || '', onApply: (sport) => sports.applyLive?.(sport) });
  const opps = await createOpportunities({ engines: sports.engines, activity });
  const calibration = createCalibration({ engines: sports.engines, store });
  const proof = createProof({ engines: sports.engines });
  const board = await createOddsBoard({ root, ui, ownerPath, store, engines: sports.engines, sourcesHealth: () => sourcesHealth(), links: (...a) => (sgo.enabled ? sgo.linksFor(...a) : null) });
  const bookNames = Object.fromEntries(JSON.parse(await fsp.readFile(path.join(root, 'lib/catalog/football-books.json'), 'utf8')).map((b) => [b.key, b.name]));
  const mybooks = createMyBooks({ ui, ownerPath, engines: sports.engines, root, bookNames });
  const props = createProps({ ui, ownerPath, sgo, engines: sports.engines, root, bookNames, log: (m) => console.log(m) }); props.start();
  const form = createForm({ game: (sport, id) => props.one(sport, id) });
  // The short names and marks a tracked bet is drawn with, read off the boards while its game is on them.
  const marks = (sport, l) => {
    const games = board.snapshot(sport)?.games || []; let g = l.mkt === 'prop' ? null : games.find((x) => String(x.id) === String(l.gid));
    if (!g) { const [away, home] = String(l.matchup).split(' @ '); g = home && games.find((x) => x.home === home && x.away === away); }
    return g ? { ha: g.homeAbbr, aa: g.awayAbbr, hl: g.homeLogo, al: g.awayLogo } : null;
  };
  const quote = (sport, l, book) => quoteOf(sport, l, book, { snapshot: (s) => board.snapshot(s), propsOne: (s, id) => props.one(s, id), curve: (s, stat) => props.curve(s, stat) });
  const tracked = createTracked({ store, form, ui, root, ownerPath, marks, quote }); tracked.start();
  const slipread = createSlipRead({ board, props, mybooks, engines: sports.engines, bookNames });
  const posted = createPosted({ engines: sports.engines, store });
  const receipts = createReceipts({ engines: sports.engines, opps, store });
  const live = createLive({ engines: sports.engines });
  const gamecast = createGamecast({ ui, root, ownerPath, live, board });
  const wire = createWire({ store, engines: sports.engines, ui, root, ownerPath });
  const performance = createPerformance({ ui, ownerPath, engines: sports.engines, root, posted, receipts });
  const edges = createEdges({ ui, opps, engines: sports.engines, ownerPath, bookNames, root, store });
  const adminScript = await fsp.readFile(path.join(root, 'original/frontend/admin/admin-inline.js'), 'utf8');
  const adminStyle = await fsp.readFile(path.join(root, 'original/frontend/admin/admin-inline.css'), 'utf8');
  const FE = frontend.FE;
  const startedAt = Date.now();

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const ident = identify(req, res);
    const isOwner = owner.isOwner(req);
    req.deviceId = ident.id; req.role = isOwner ? 'owner' : 'guest';
    const ctx = { url, owner: isOwner, deviceId: ident.id, admin, adminScript, adminStyle, store, activity, proof };
    const p = url.pathname;
    const isApi = /\/api\//.test(p) || p === '/health';
    if (!isApi || ident.fresh) activity.touch(req, { deviceId: ident.id, role: req.role });

    if (p === '/health') return json(req, res, 200, sports.health({ sources: sourcesHealth(), uptimeMs: Date.now() - startedAt, clients: sports.clientCount() + opps.clientCount(), opportunities: opps.health(), fourcodds: fourcodds.health(), pinnodds: pinnodds.health(), rundown: rundown.health(), unabated: unabated.health(), sgo: sgo.health(), props: props.health(), form: form.health(), ingest: ingest.stats }));
    if (p === '/api/account/me') return json(req, res, 200, accountMe(req, isOwner));
    if (p === '/api/account/preferences') { if (req.method !== 'GET') return json(req, res, 200, { ok: true }); return json(req, res, 404, { error: 'Not found.' }); }
    if (p === '/api/notifications') return json(req, res, 200, notificationsState());
    if (p.startsWith('/api/ingest/')) return ingest.handle(req, res, ctx);
    if (p === '/api/opportunities' || p.startsWith('/api/opportunities/')) return opps.handle(req, res, ctx);
    if ((p === '/edges' || p.startsWith('/edges/') || p.startsWith('/api/edges/')) && await edges.handle(req, res, ctx)) return;
    if ((p === '/mybooks' || p.startsWith('/mybooks/') || p.startsWith('/api/mybooks/')) && await mybooks.handle(req, res, ctx)) return;
    if ((p === '/props' || p.startsWith('/props/') || p.startsWith('/api/props/')) && await props.handle(req, res, ctx)) return;
    if ((p === '/bets' || p.startsWith('/bets/') || p === '/api/mybets') && await tracked.handle(req, res, ctx)) return;
    if (p === '/api/slip/read' && await slipread.handle(req, res, ctx)) return;
    if (p.startsWith('/api/form/') && await form.handle(req, res, ctx)) return;
    if ((p === '/live' || p.startsWith('/live/') || p === '/api/games' || p.startsWith('/api/games/')) && await gamecast.handle(req, res, ctx)) return;
    if (p.startsWith('/api/live') && await live.handle(req, res, ctx)) return;
    if ((p === '/news' || p.startsWith('/news/') || p.startsWith('/api/wire')) && await wire.handle(req, res, ctx)) return;
    if ((p === '/performance' || p.startsWith('/performance/') || p.startsWith('/api/performance/')) && await performance.handle(req, res, ctx)) return;
    if (p === '/api/calibration' && await calibration.handle(req, res, ctx)) return;
    if ((p === '/board' || p.startsWith('/board/') || p.startsWith('/api/board/')) && await board.handle(req, res, ctx)) return;
    if (p.startsWith('/ui/') && ui.handle(req, res, ctx)) return;

    // Invite links: /j/<token> lets a phone in and lands on the board.
    let jm;
    if ((jm = p.match(/^\/j\/([a-f0-9]{12,40})$/))) {
      const inv = Object.values(store.docs.size ? {} : {}); // invites live per sport; search all
      let hit = null; for (const sp of ['nfl', 'ncaaf', 'mlb', 'nhl']) { const list = store.get(`${sp}_invites`, []); const f = list.find((x) => x.token === jm[1]); if (f) { hit = { inv: f, sport: sp }; f.uses = (f.uses || 0) + 1; f.last = Date.now(); store.save(`${sp}_invites`); break; } }
      const d = activity.devices[ident.id]; if (d && hit) { d.via = hit.inv.label || 'invite'; d.invited = true; store.save('devices'); activity.log(req, { k: 'enter', text: `Came in with ${hit.inv.label ? hit.inv.label + "'s" : 'an invite'} link` }); }
      return redirect(res, hit ? `/${hit.sport}/` : '/nfl/');
    }
    if (p === '/api/share' && req.method === 'POST') return shareCreate(req, res);
    let sm;
    if ((sm = p.match(/^\/s\/([A-Za-z0-9_-]{22})$/))) return sharePage(req, res, sm[1]);
    if ((sm = p.match(/^\/s\/([A-Za-z0-9_-]{22})\.png$/))) return shareImage(req, res, sm[1]);
    if (await owner.handle(req, res, ctx)) return;
    // The MLB app once lived at the site root: its bets/me/health/manual calls still arrive unprefixed.
    let rm;
    if ((rm = p.match(/^\/api\/(bets(?:\.csv|\/[A-Za-z0-9_-]+)?|me(?:\/(?:name|link|join|claim))?|health|manual)$/)) && sports.engines.mlb) return sports.engines.mlb.handle(req, res, { ...ctx, rest: '/' + rm[1] });
    if (await sports.handle(req, res, ctx)) return;
    if (await frontend.handle(req, res, ctx)) return;
    if (p.startsWith('/api/') || /\/api\//.test(p)) return notFound(req, res);
    return html(req, res, 404, '<!doctype html><meta charset="utf-8"><title>Not found</title><p style="font:16px system-ui;padding:40px">Not found. <a href="/">Back to the board</a></p>');
  }

  // Share cards: the client posts a rendered PNG; we keep it and serve a small page with the image as its preview.
  const shares = store.get('shares', {});
  async function shareCreate(req, res) {
    let body; try { body = await (await import('./http.js')).readBody(req, 6e6); } catch { return json(req, res, 400, { error: 'Share too large.' }); }
    const img = String(body.image || ''); const b64 = img.replace(/^data:image\/png;base64,/, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(b64) || b64.length < 100 || b64.length > 5e6) return json(req, res, 400, { error: 'Invalid image.' });
    const id = (await import('node:crypto')).randomBytes(16).toString('base64url').slice(0, 22);
    const dir = path.join(store.dir, 'shares'); await fsp.mkdir(dir, { recursive: true }); await fsp.writeFile(path.join(dir, id + '.png'), Buffer.from(b64, 'base64'));
    shares[id] = { sport: ['nfl', 'ncaaf', 'mlb', 'nhl'].includes(body.sport) ? body.sport : 'nfl', title: String(body.title || 'THE.BOARD').slice(0, 120), text: String(body.text || '').slice(0, 600), created: Date.now(), dev: req.deviceId }; store.save('shares');
    const base = env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`;
    return json(req, res, 200, { url: `${base}/s/${id}` });
  }
  async function sharePage(req, res, id) {
    const sh = shares[id]; if (!sh) return html(req, res, 404, '<!doctype html><meta charset="utf-8"><title>Not found</title><p style="font:16px system-ui;padding:40px">This share link has expired. <a href="/">Back to the board</a></p>');
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const base = env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`;
    return html(req, res, 200, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(sh.title)} · THE.BOARD</title><meta property="og:title" content="${esc(sh.title)}"><meta property="og:description" content="${esc(sh.text.split('\n')[0] || 'THE.BOARD')}"><meta property="og:image" content="${base}/s/${id}.png"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/icon.svg"><style>body{margin:0;background:#060A13;color:#F2F5FB;font-family:Geist,ui-sans-serif,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px;box-sizing:border-box}img{max-width:min(540px,100%);border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.5)}p{color:#9BA6BD;font-size:14px;text-align:center}a{color:inherit}</style></head><body><div><img src="/s/${id}.png" alt="${esc(sh.title)}"><p>${esc(sh.text).replace(/\n/g, '<br>')}</p><p><a href="/${sh.sport}/">Open THE.BOARD ›</a></p></div></body></html>`);
  }
  async function shareImage(req, res, id) { if (!shares[id]) return notFound(req, res); return serveFile(req, res, path.join(store.dir, 'shares', id + '.png'), { maxAge: 86400 }); }

  function accountMe(req, isOwner) {
    const csrf = csrfFor(req);
    if (isOwner) return { account: { id: 'owner', username: 'board-owner', name: 'Board owner', owner: true, createdAt: startedAt, preferences: store.get('prefs', { region: 'NV', books: [], sports: ['nfl', 'ncaaf', 'mlb', 'nhl'], focusMode: false, booksSet: false }), entitlement: { tier: 'pro', active: true, status: 'owner', expiresAt: null, checkoutEnabled: false } }, csrf, ownerAccess: true, passkeysAvailable: false, billing: { enabled: false, message: 'Pro checkout is not available yet.' }, importSports: [] };
    return { account: null, csrf, ownerAccess: false, passkeysAvailable: false, billing: { enabled: false, message: 'Pro checkout is not available yet.' }, importSports: [] };
  }
  function csrfFor(req) { return Buffer.from(`${req.deviceId}.${Math.floor(Date.now() / 3600e3)}`).toString('base64url'); }
  function notificationsState() { return { enabled: false, rules: { sports: ['nfl', 'ncaaf', 'mlb', 'nhl'], books: [], minEV: 3, cooldown: 900 }, subscriptions: [], publicKey: '', supportedBooks: [], supportedSports: ['nfl', 'ncaaf', 'mlb', 'nhl'] }; }

  async function handler(req, res) {
    const t0 = Date.now();
    res.on('finish', () => { if (req.deviceId && !/\.(js|css|png|svg|webmanifest|woff2?)$/.test(req.url.split('?')[0]) && !/api\/stream/.test(req.url)) activity.log(req, { status: res.statusCode, ms: Date.now() - t0 }); });
    try { await route(req, res); }
    catch (err) { console.error(`${req.method} ${req.url}`, err); if (!res.headersSent) json(req, res, err.status || 500, { error: err.status ? err.message : 'Server error' }); else res.end(); }
  }
  async function shutdown() { calibration.close(); posted.close(); receipts.close(); live.close(); wire.close(); opps.close(); board.close(); pinnodds.close(); rundown.close(); unabated.close(); props.close(); sgo.close(); sports.close?.(); await store.flushAll(); }
  return { handler, shutdown };
}
