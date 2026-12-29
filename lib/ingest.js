// Ingest endpoint for the 4codds browser bridge. Token-authenticated, CORS-enabled for the userscript, size-limited.
// The bridge POSTs normalised odds; we store them in the in-memory 4codds store and immediately poke the sport engine
// so the new prices reach board viewers over SSE within a tick (subsecond path: bridge ws -> here -> SSE).
import { json, readBody } from './http.js';
import { buildBookmarklet, buildLoader, buildRelay, bookmarkletPage } from './bookmarklet.js';

export function createIngest({ fourcodds, token, onApply }) {
  const stats = { posts: 0, lastAt: null, bySport: {} };
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname;
    if (p !== '/api/ingest/4codds' && p !== '/api/ingest/health' && p !== '/api/ingest/bookmark' && p !== '/api/ingest/bridge.js') return false;
    // CORS so a userscript on 4codds.com can POST here.
    const origin = req.headers.origin || '*';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type,x-ingest-token', 'Access-Control-Allow-Methods': 'POST,GET,OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return true; }
    if (p === '/api/ingest/health') { if (!ctx.owner) return json(req, res, 403, { error: 'owner only' }, cors), true; return json(req, res, 200, { ...stats, store: fourcodds.health() }, cors), true; }
    if (p === '/api/ingest/bridge.js') {
      // The relay itself, for the short bookmark to load into 4codds. Holds the ingest token, so it answers only to it.
      const given = ctx.url.searchParams.get('token') || '';
      if (!token || given.length !== token.length || !timingEqual(given, token)) { res.writeHead(401, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); res.end('bad token'); return true; }
      const host = req.headers['x-forwarded-host'] || req.headers.host, proto = req.headers['x-forwarded-proto'] || 'https';
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'x-content-type-options': 'nosniff' });
      res.end(buildRelay([{ url: `${proto}://${host}/api/ingest/4codds`, token }])); return true;
    }
    if (p === '/api/ingest/bookmark') {
      // The copy page for a phone: only with the ingest token in the link, never cached.
      const given = ctx.url.searchParams.get('token') || '';
      if (!token || given.length !== token.length || !timingEqual(given, token)) return json(req, res, 401, { error: 'bad token' }), true;
      const host = req.headers['x-forwarded-host'] || req.headers.host, proto = req.headers['x-forwarded-proto'] || 'https';
      const html = bookmarkletPage(buildLoader(`${proto}://${host}`, token), buildBookmarklet([{ url: `${proto}://${host}/api/ingest/4codds`, token }]));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end(html); return true;
    }
    if (req.method !== 'POST') return json(req, res, 405, { error: 'POST only' }, cors), true;
    if (!token) return json(req, res, 503, { error: 'ingest not configured' }, cors), true;
    const supplied = req.headers['x-ingest-token'] || '';
    if (supplied.length !== token.length || !timingEqual(supplied, token)) return json(req, res, 401, { error: 'bad token' }, cors), true;
    let body; try { body = await readBody(req, 4e6); } catch { return json(req, res, 413, { error: 'too large' }, cors), true; }
    const sport = String(body.sport || '').toLowerCase();
    const r = fourcodds.apply(sport, body);
    if (!r.ok) return json(req, res, 400, { error: r.error || 'bad payload' }, cors), true;
    stats.posts++; stats.lastAt = Date.now(); stats.bySport[sport] = { at: stats.lastAt, games: r.games };
    try { onApply?.(sport); } catch (err) { console.error('ingest onApply:', err.message); }
    return json(req, res, 200, { ok: true, sport, games: r.games }, cors), true;
  }
  return { handle, stats };
}
function timingEqual(a, b) { let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
