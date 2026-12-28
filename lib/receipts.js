// Closing-line receipts. Every edge the Edges page shows is written down the first time it appears, with the time, the
// price and the sharp book's no-margin chance at that moment. Until the game starts the sharp book's latest number is
// kept; at the start the note is frozen and graded: did the market move toward the bet, and what was the price worth
// against the closing number. When the game ends the result is added. Nothing is rebuilt after the fact.
//
// Two lanes are recorded side by side, graded by the same yardstick (Pinnacle's closing number, else Circa's, with the
// margin removed by Shin):
//   site  - what the Edges page showed (Pinnacle, else Circa, as the reference).
//   trial - what the median of the sharp books would have shown. It won on this season's history (docs/clv.md) but the
//           history has no timestamps, so it runs here, on trial, until the time-stamped record settles it.
// Ledger: DATA_DIR/edge_receipts.json (store doc `edge_receipts`).
import fs from 'node:fs';
import { fair, evPct, decimal, DEFAULT_METHOD } from './devig.js';
import { MARKETS, MIN_EV, MAX_EV, quotesOf, usable } from './opportunities.js';
import { comparable } from './bookrules.js';

const TICK_MS = 30_000, KEEP_MS = 400 * 86400e3;
export const REF = ['pin', 'circa'];
export const SHARP = ['pin', 'circa', 'novig', 'prophetx', 'betonline', 'bookmaker'];
const NOT_PICKS = new Set([...SHARP, 'ps3838', 'cons', 'open', 'mine', 'model']);
export const BANDS = [[1, 2], [2, 3], [3, 5], [5, 15]];
const LIVE_MIN = 100;   // priced receipts a band needs before its live figure replaces the history figure
const fin = Number.isFinite, r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null), r4 = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null);
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const Z = 1.645;   // 90% ranges, as on the rest of the Performance page

// A book's two-way price for one market, as [line of the asked side, chance of the asked side] after removing the margin.
function readPair(L, mkt, side) {
  const Q0 = quotesOf(L); if (!Q0) return null;
  for (const [raw, m, sides] of MARKETS) {
    if (m !== mkt) continue; const Q = Q0[raw]; if (!Q || !sides.every((s) => usable(Q[s]))) continue;
    const si = sides.indexOf(side); if (si < 0) continue;
    const f = fair(sides.map((s) => Q[s].american_odds), DEFAULT_METHOD); if (!f) continue;
    return { line: mkt === 'ml' ? null : Number(Q[side].line_value), p: f.p[si] };
  }
  return null;
}
// The yardstick: Pinnacle, else Circa, at whatever number it has for this side.
export function refRead(books, mkt, side) {
  for (const b of REF) { const r = readPair(books?.[b], mkt, side); if (r && (mkt === 'ml' || fin(r.line))) return { book: b, ...r }; }
  return null;
}
// The trial reference: the median no-margin chance among the sharp books that price this exact number.
export function medianRead(books, mkt, side, line, skip = null) {
  const ps = [];
  for (const b of SHARP) { if (b === skip) continue; const r = readPair(books?.[b], mkt, side); if (r && (mkt === 'ml' || r.line === line)) ps.push(r.p); }
  if (!ps.length) return null; ps.sort((a, b) => a - b);
  const m = ps.length >> 1; return { p: ps.length % 2 ? ps[m] : (ps[m - 1] + ps[m]) / 2, n: ps.length };
}
// The trial lane's picks in one pregame game: every book's price that beats the sharp median by MIN_EV, best per number.
export function trialPicks(sport, g) {
  const best = new Map();
  for (const [book, L] of Object.entries(g.books || {})) {
    if (NOT_PICKS.has(book) || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(book)) continue;
    const Q0 = quotesOf(L); if (!Q0) continue;
    for (const [raw, mkt, sides] of MARKETS) {
      const Q = Q0[raw]; if (!Q || !comparable(sport, book, mkt)) continue;
      for (const side of sides) {
        const q = Q[side]; if (!usable(q)) continue;
        const line = mkt === 'ml' ? null : Number(q.line_value); if (mkt !== 'ml' && !fin(line)) continue;
        const m = medianRead(g.books, mkt, side, line); if (!m) continue;
        const ev = evPct(m.p, q.american_odds); if (!(ev >= MIN_EV && ev <= MAX_EV)) continue;
        const k = `${mkt}|${side}|${line ?? ''}`, cur = best.get(k);
        if (!cur || ev > cur.evPct) best.set(k, { book, market: mkt, side, line, odds: q.american_odds, evPct: r2(ev), probability: r4(m.p), sharpBooks: m.n });
      }
    }
  }
  return [...best.values()];
}
export const keyOf = (lane, sport, gameId, mkt, side, line) => `${lane}|${sport}|${gameId}|${mkt}|${side}|${line ?? ''}`;

// One receipt graded against the closing number. Pure.
export function gradeOne(r) {
  if (!r.frozenAt || !r.close) return null;
  const c = r.close, same = r.market === 'ml' || c.line === r.line;
  const kept = same ? evPct(c.p, r.odds) : null;
  // Moved toward the bet: the sharp book made this side dearer between the first sighting and the start. Same number:
  // a higher chance. A new number: a smaller spread for this side, a higher total for an over, a lower one for an under.
  let toward = null; const o = r.ref0;
  if (o && (r.market === 'ml' || o.line === c.line)) toward = c.p === o.p ? null : c.p > o.p;
  else if (o && fin(c.line) && fin(o.line)) toward = r.market === 's' ? c.line < o.line : r.side === 'over' ? c.line > o.line : c.line < o.line;
  return { kept, toward };
}
// The result of the bet at its own number. Pure.
export function settle(r, home, away) {
  if (!fin(home) || !fin(away)) return null;
  if (r.market === 'ml') return home === away ? 'P' : (home > away) === (r.side === 'home') ? 'W' : 'L';
  const x = r.market === 's' ? (r.side === 'home' ? home - away : away - home) + r.line : r.side === 'over' ? home + away - r.line : r.line - home - away;
  return x > 0 ? 'W' : x < 0 ? 'L' : 'P';
}
function wilson(k, n) {
  if (!n) return [null, null]; const p = k / n, d = 1 + (Z * Z) / n, c = p + (Z * Z) / (2 * n), s = Z * Math.sqrt((p * (1 - p)) / n + (Z * Z) / (4 * n * n));
  return [r4((c - s) / d), r4((c + s) / d)];
}
// Summary of a set of receipts. Pure, so tests can feed it made-up receipts.
export function summarize(recs) {
  const G = recs.map((r) => ({ r, g: gradeOne(r) })).filter((x) => x.g), K = G.filter((x) => fin(x.g.kept)).map((x) => x.g.kept), T = G.filter((x) => x.g.toward != null);
  const tw = T.filter((x) => x.g.toward).length, m = K.length ? mean(K) : null, sd = K.length > 1 ? Math.sqrt(mean(K.map((x) => (x - m) ** 2)) * K.length / (K.length - 1)) : null;
  const S = recs.filter((r) => r.result), w = S.filter((r) => r.result === 'W'), l = S.filter((r) => r.result === 'L');
  const ret = w.length + l.length ? (100 * (w.reduce((s, r) => s + decimal(r.odds) - 1, 0) - l.length)) / (w.length + l.length) : null;
  return {
    recorded: recs.length, graded: G.length, waiting: recs.length - G.length, priced: K.length,
    kept: r2(m), keptRange: sd != null ? [r2(m - (Z * sd) / Math.sqrt(K.length)), r2(m + (Z * sd) / Math.sqrt(K.length))] : null,
    shown: G.length ? r2(mean(G.map((x) => x.r.evPct))) : null,
    toward: tw, known: T.length, towardShare: T.length ? r4(tw / T.length) : null, towardRange: wilson(tw, T.length),
    won: w.length, lost: l.length, push: S.length - w.length - l.length, ret: r2(ret),
  };
}
const bandOf = (ev) => BANDS.find(([lo, hi]) => ev >= lo && ev < hi) || null;

export function report(recs, sport, history) {
  const mine = sport ? recs.filter((r) => r.sport === sport) : recs, lane = (k) => mine.filter((r) => r.lane === k);
  const site = summarize(lane('site')), trial = summarize(lane('trial'));
  const bands = BANDS.map(([lo, hi]) => ({ lo, hi, ...summarize(lane('site').filter((r) => r.evPct >= lo && r.evPct < hi)) }));
  const since = mine.length ? Math.min(...mine.map((r) => r.at)) : null;
  // The trial is settled when both lanes have enough priced receipts and the gap's range leaves out zero.
  let verdict = 'waiting';
  if (site.priced >= 200 && trial.priced >= 200 && site.keptRange && trial.keptRange) {
    const se = (s) => (s.keptRange[1] - s.kept) / Z, gap = trial.kept - site.kept, e = Z * Math.sqrt(se(site) ** 2 + se(trial) ** 2);
    verdict = gap - e > 0 ? 'trial-ahead' : gap + e < 0 ? 'site-ahead' : 'level';
  }
  return { since, site, trial, bands, verdict, history: history || null };
}

// History figures (tools/clv-study.mjs, committed as lib/clvstudy.json): the held-out half of this season.
export function loadHistory(file = new URL('./clvstudy.json', import.meta.url)) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8')), t = j.today, c = j.chosen;
    const pick = (s) => (s ? { picks: s.picks, shown: r2(s.edge), kept: r2(s.clv), keptRange: s.clvRange?.map(r2), toward: s.toward, known: s.known } : null);
    return {
      builtAt: j.builtAt, leagues: j.leagues,
      site: { all: pick(t.all), byLeague: Object.fromEntries(Object.entries(t.byLeague || {}).map(([k, v]) => [k, { ...pick(v), from: v.from, to: v.to }])), bands: (t.bands || []).map((b) => ({ lo: b.lo, hi: b.hi, ...pick(b) })) },
      trial: { all: pick(c.all), byLeague: Object.fromEntries(Object.entries(c.byLeague || {}).map(([k, v]) => [k, pick(v)])) },
    };
  } catch { return null; }
}

export function createReceipts({ engines, opps, store, now = () => Date.now(), timer = true, history = loadHistory() }) {
  const led = store.get('edge_receipts', { v: 1, recs: {} }); led.recs ||= {};
  function add(lane, sport, g, row, t) {
    const k = keyOf(lane, sport, g.id, row.market, row.side, row.line); if (led.recs[k]) return false;
    const ref0 = refRead(g.books, row.market, row.side);
    led.recs[k] = { lane, sport, gameId: String(g.id), start: g.start || null, home: g.home, away: g.away, market: row.market, side: row.side, line: row.line ?? null, label: row.label || null, book: row.book, odds: row.odds, evPct: row.evPct, probability: row.probability ?? null, at: t, ref0: ref0 && { book: ref0.book, line: ref0.line, p: r4(ref0.p) }, close: null };
    return true;
  }
  function tick() {
    const t = now(); let dirty = false; const byId = {};
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.scan !== 'function') continue;
      let games = []; try { games = eng.scan() || []; } catch { continue; }
      byId[sport] = new Map(games.filter(Boolean).map((g) => [String(g.id), g]));
      for (const g of games) {
        if (!g || g.state !== 'pre' || !(Date.parse(g.start) > t)) continue;
        for (const p of trialPicks(sport, g)) dirty = add('trial', sport, g, p, t) || dirty;
      }
    }
    for (const r of opps?.rows?.() || []) {
      if (r.live || !byId[r.sport]) continue; const g = byId[r.sport].get(String(r.gameId));
      if (g && g.state === 'pre' && Date.parse(g.start) > t) dirty = add('site', r.sport, g, r, t) || dirty;
    }
    for (const r of Object.values(led.recs)) {
      const g = byId[r.sport]?.get(r.gameId), start = Date.parse(r.start);
      if (!r.frozenAt) {
        if (g && g.state === 'pre' && !(t >= start)) { const c = refRead(g.books, r.market, r.side); if (c) { r.close = { book: c.book, line: c.line, p: r4(c.p), at: t }; dirty = true; } }
        else if (g || t > start + 6 * 3600e3) { r.frozenAt = t; dirty = true; }
      }
      if (r.frozenAt && !r.result && g?.state === 'post' && g.final) { const x = settle(r, g.final.home, g.final.away); if (x) { r.result = x; r.settledAt = t; dirty = true; } }
      if (t - r.at > KEEP_MS) { delete led.recs[keyOf(r.lane, r.sport, r.gameId, r.market, r.side, r.line)]; dirty = true; }
    }
    if (dirty) store.save('edge_receipts');
  }
  const all = () => Object.values(led.recs);
  // What edges like this one kept at the close: the live record once a band has enough, else this season's history.
  function keptFor(row) {
    if (row.live) return null; const b = bandOf(row.evPct); if (!b) return null;
    const live = summarize(all().filter((r) => r.lane === 'site' && r.evPct >= b[0] && r.evPct < b[1]));
    if (live.priced >= LIVE_MIN) return { band: b, kept: live.kept, range: live.keptRange, n: live.priced, from: 'live' };
    const h = history?.site?.bands?.find((x) => x.lo === b[0] || (b[0] >= x.lo && b[1] <= x.hi));
    return h ? { band: [h.lo, h.hi], kept: h.kept, range: h.keptRange, n: h.picks, from: 'history' } : null;
  }
  opps?.setKept?.(keptFor);
  let iv = null; if (timer) { iv = setInterval(tick, TICK_MS); iv.unref?.(); setTimeout(tick, 8000).unref?.(); }
  return { tick, keptFor, report: (sport) => report(all(), sport, history), close: () => clearInterval(iv) };
}
