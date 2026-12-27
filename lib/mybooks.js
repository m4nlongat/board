// /mybooks — a spread ladder for the books the viewer can actually bet at. For every game it prices each number any book
// offers (and the numbers around them) against one distribution of the favorite's margin (lib/margin.js), so a book's -7
// can be compared with another's -6.5: win, push and lose chances, EV, and the break-even price where the bet stops being
// worth taking. Two bases: the market (the sharp book's fair price at its own number) and my model (its projected margin).
// Serves GET /mybooks (page) and GET /api/mybooks/:sport.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, html, notFound } from './http.js';
import { gameMarkets, modelOf, modelBook, modelWhy } from './oddsboard.js';
import { fair as devig } from './devig.js';
import { createMarginModel, tiltTo, tiltMean, meanOf, mirror, bet, evOf, breakEven, fairAmerican } from './margin.js';
import { loadSnapshot } from './marginsamples.js';

const SPORTS = ['nfl', 'ncaaf'];            // puck lines and run lines are fixed numbers: there is no ladder to walk
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const SPAN = 4;                              // numbers shown either side of the market's
const PSEUDO = new Set(['cons', 'open', '4c']);

export function createMyBooks({ ui, ownerPath = '', engines, root, bookNames = {} }) {
  const models = {};
  for (const s of SPORTS) { try { const snap = loadSnapshot(s); models[s] = { ...createMarginModel(snap.samples), meta: snap.meta, cache: new Map() }; } catch (err) { console.error(`mybooks ${s}: no margin history:`, err.message); } }
  // The model's backtest (tools/model-proof.mjs): how much of its disagreement with the closing line has been real. The model
  // basis moves the market's distribution toward the projection by exactly that share, so a model with no proven edge
  // reproduces the market instead of inventing one.
  const proofs = {};
  for (const s of SPORTS) { try { proofs[s] = JSON.parse(fs.readFileSync(path.join(root, `lib/catalog/model-proof-${s}.json`), 'utf8')); } catch { proofs[s] = null; } }
  const pmfAt = (sport, s) => { const M = models[sport], k = Math.round(s * 2) / 2; if (!M.cache.has(k)) M.cache.set(k, M.pmf(k)); return M.cache.get(k); };

  // One game's ladder. `g` is the engine's scan() row; returns null when there is no spread market to anchor.
  function ladder(sport, g) {
    const M = models[sport]; if (!M) return null;
    const mk = gameMarkets(g.books).s; if (!mk || mk.line == null || !mk.quotes) return null;
    const homeFav = mk.line <= 0, favTeam = homeFav ? 'home' : 'away', dogTeam = homeFav ? 'away' : 'home';
    const S = Math.abs(mk.line);
    // Anchor: the sharp book's two-way price at the market number, margin removed (Shin), or the board's fair when there is none.
    let pFav = null, ref = null;
    const sharp = mk.fairFrom && mk.quotes[mk.fairFrom];
    if (sharp?.home && sharp?.away && sharp.home.line === mk.line) {
      const f = devig(homeFav ? [sharp.home.odds, sharp.away.odds] : [sharp.away.odds, sharp.home.odds], 'shin');
      if (f) { pFav = f.p[0]; ref = { book: mk.fairFrom, home: sharp.home.odds, away: sharp.away.odds }; }
    }
    if (pFav == null && mk.fair) { const a = mk.fair[favTeam], b = mk.fair[dogTeam]; const f = devig([a, b], 'shin'); if (f) { pFav = f.p[0]; ref = { book: mk.fairFrom, home: mk.fair.home, away: mk.fair.away, derived: true }; } }
    if (pFav == null) return null;
    const base = pmfAt(sport, S);
    const marketP = tiltTo(base.p, S, pFav);
    const bases = { market: { p: marketP.p, fairFav: pFav, theta: r4(marketP.theta), clamped: marketP.clamped, effGames: Math.round(base.eff) } };
    // My model: the market's distribution, its mean moved toward the model's projection by the backtested weight (0 to 1).
    const mdl = modelOf(sport, g), proof = proofs[sport];
    let model = null;
    if (mdl && Number.isFinite(mdl.margin)) {
      const dMean = homeFav ? mdl.margin : -mdl.margin;                 // favorite's projected margin (can be negative: model prefers the dog)
      const weight = proof ? proof.weight : 0;
      const mp = marketP.p, t = tiltMean(mp, meanOf(mp) + weight * (dMean - S));
      bases.model = { p: t.p, projected: r2(dMean), theta: r4(t.theta), clamped: t.clamped, effGames: Math.round(base.eff) };
      const c = bet(t.p, 'fav', S), raw = (() => { const shape = pmfAt(sport, Math.max(0.5, Math.abs(dMean))); const rt = tiltMean(dMean >= 0 ? shape.p : mirror(shape.p), dMean); const rc = bet(rt.p, 'fav', S); return rc.win / (rc.win + rc.lose); })();
      model = { favCover: r4(c.win / (c.win + c.lose)), rawFavCover: r4(raw), weight: r4(weight), projectedHomeMargin: r2(mdl.margin), version: mdl.version || null, gapToMarket: r2(Math.abs(dMean - S)) };
    }
    const price = (p, side, L, odds) => { const c = bet(p, side, L); return { w: r4(c.win), p: r4(c.push), l: r4(c.lose), ev: odds == null ? null : r2(evOf(c, odds)), be: breakEven(c, 0) }; };
    const lineKey = (team, line) => `${team}:${line}`;
    const quotes = [], seen = new Set();
    for (const [book, Q] of Object.entries(mk.quotes)) {
      if (PSEUDO.has(book)) continue;
      for (const team of ['home', 'away']) {
        const q = Q[team]; if (!q || q.line == null || q.suspect) continue;
        const side = team === favTeam ? 'fav' : 'dog', L = side === 'fav' ? -q.line : q.line;
        const row = { book, team, line: q.line, odds: q.odds, fresh: q.fresh || null, age: q.age ?? null, market: price(bases.market.p, side, L, q.odds), model: bases.model ? price(bases.model.p, side, L, q.odds) : null };
        quotes.push(row); seen.add(lineKey(team, q.line));
      }
    }
    // The numbers to show: every number a book quotes, the market's own, and half a point steps either side so the
    // break-even is visible where nobody is posting a price.
    const lines = { home: new Set(), away: new Set() };
    for (const team of ['home', 'away']) {
      const own = team === 'home' ? mk.line : -mk.line;
      for (let x = -SPAN; x <= SPAN; x += 0.5) lines[team].add(own + x);
      for (const q of quotes) if (q.team === team) lines[team].add(q.line);
    }
    const grid = [];
    for (const team of ['home', 'away']) for (const line of [...lines[team]].sort((a, b) => a - b)) {
      const side = team === favTeam ? 'fav' : 'dog', L = side === 'fav' ? -line : line;
      grid.push({ team, line, market: price(bases.market.p, side, L, null), model: bases.model ? price(bases.model.p, side, L, null) : null });
    }
    return {
      id: String(g.id), start: g.start || null, home: g.home, away: g.away, homeAbbr: g.homeAbbr || null, awayAbbr: g.awayAbbr || null,
      fav: favTeam, spread: S, ref, fairFav: r4(pFav), fairFavOdds: fairAmerican(pFav), model,
      // My model as a book: its own spread for each team and its price there with no margin (raw, not the weighted basis).
      mine: modelBook(mdl, 's', ['home', 'away']), modelWhy: mdl ? null : modelWhy(sport, g), thetas: { market: bases.market.theta, model: bases.model?.theta ?? null },
      clamped: !!bases.market.clamped, grid, quotes,
    };
  }

  function snapshot(sport) {
    let games = []; try { games = engines[sport]?.scan?.() || []; } catch (err) { console.error(`mybooks ${sport}:`, err.message); }
    const out = [];
    for (const g of games) { if (g.state !== 'pre') continue; try { const l = ladder(sport, g); if (l) out.push(l); } catch (err) { console.error(`mybooks ${sport} ${g.id}:`, err.message); } }
    out.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const books = [...new Set(out.flatMap((g) => g.quotes.map((q) => q.book)))];
    const M = models[sport];
    return { sport, at: Date.now(), proof: proofs[sport], history: M ? { n: M.meta.n, seasons: M.meta.seasons } : null, books, names: Object.fromEntries(books.map((b) => [b, bookNames[b] || b])), games: out };
  }

  const pageFile = path.join(root, 'web/mybooks/index.html');
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/mybooks' || p === '/mybooks/') {
      const files = ['index.html', 'mybooks.js', 'mybooks.css'].map((f) => path.join(root, 'web/mybooks', f));
      const [page, ...st] = await Promise.all([fsp.readFile(files[0], 'utf8'), ...files.slice(1).map((f) => fsp.stat(f))]);
      const v = st.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      return html(req, res, 200, ui.dress(page, 'mybooks', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/mybooks\/mybooks\.(?:js|css))"/g, `$1?v=${v}"`), { 'cache-control': 'no-cache' }), true;
    }
    if ((m = p.match(/^\/mybooks\/(mybooks\.(?:js|css))$/))) {
      const body = await fsp.readFile(path.join(root, 'web/mybooks', m[1]), 'utf8');
      res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', 'cache-control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : body); return true;
    }
    if ((m = p.match(/^\/api\/mybooks\/([a-z]+)$/))) {
      if (!SPORTS.includes(m[1]) || !engines[m[1]]) return notFound(req, res), true;
      Promise.resolve().then(() => engines[m[1]].poke?.()).catch(() => {});
      return json(req, res, 200, snapshot(m[1])), true;
    }
    return false;
  }
  return { handle, ladder, snapshot, models };
}
