// The odds board: every game of a sport with every book's price side by side, the fair (no-vig) price, the best price
// per side and each price's edge against fair. Serves /board (the page), /api/board/:sport (snapshot) and
// /api/board/:sport/stream (SSE `board` events whenever a price changes, plus a heartbeat every 15 s).
// Built only from what the sport engines already hold (engine.scan()), so it shows exactly the prices the rest of the
// site uses, with their real source and freshness.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, serveFile, notFound } from './http.js';
import { SseHub } from './sse.js';
import { fair as devig } from './devig.js';
import { PUBLISHED } from './proof.js';
import { totalChance, puckChance, ownTotal } from './nhlgoals.js';

const SPORTS = ['nfl', 'ncaaf', 'nhl', 'mlb'];
const LABEL = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
const MARKETS = [['ml', ['ml'], ['home', 'away']], ['s', ['s', 'rl'], ['home', 'away']], ['t', ['t'], ['over', 'under']]];
const SHARP = ['pin', 'circa'];
const SKIP = new Set(['cons', 'open']);
const PUSH_MS = 2000, BEAT_MS = 15_000;
// Past this edge a price is almost always stale, suspended or a different market: shown, flagged, never ranked best.
const SUSPECT_EV = 15;

export const implied = (a) => (a == null || !Number.isFinite(a) || Math.abs(a) < 100 ? null : a > 0 ? 100 / (a + 100) : -a / (-a + 100));
export const decimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
const toAmerican = (p) => (!(p > 0 && p < 1) ? null : p > 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
const median = (v) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const quotesOf = (L) => L?.integrity || L?.quote_meta || null;
const usable = (q) => !!q && Number.isFinite(q.american_odds) && Math.abs(q.american_odds) >= 100 && q.freshness !== 'STALE' && q.freshness !== 'SUSPENDED';

// One game -> { ml|s|t: { line, fair:{side:american}, fairFrom, hold, best:{side:{book,odds,line}}, quotes:{book:{side:{odds,line,ev,fresh,src,age}}} } }
export function gameMarkets(books, now = Date.now()) {
  const out = {};
  for (const [mkt, keys, sides] of MARKETS) {
    const per = {};     // book -> { side: quote }
    for (const [bk, L] of Object.entries(books || {})) {
      if (SKIP.has(bk)) continue; const Q = quotesOf(L); if (!Q) continue;
      const M = keys.map((k) => Q[k]).find(Boolean); if (!M) continue;
      const row = {};
      for (const sd of sides) { const q = M[sd]; if (!usable(q)) continue; row[sd] = q; }
      if (Object.keys(row).length) per[bk] = row;
    }
    if (!Object.keys(per).length) continue;
    // The market's number: the sharp book's, else the most common one (spread on the home side, total on the over).
    const lineOf = (row) => (mkt === 'ml' ? null : Number((row[sides[0]] || {}).line_value ?? (mkt === 's' && row[sides[1]] ? -row[sides[1]].line_value : row[sides[1]]?.line_value)));
    let line = null, fairFrom = null;
    if (mkt !== 'ml') {
      const sharp = SHARP.find((b) => per[b] && sides.every((s) => per[b][s]));
      if (sharp) line = lineOf(per[sharp]);
      else { const n = {}; for (const row of Object.values(per)) { const l = lineOf(row); if (Number.isFinite(l)) n[l] = (n[l] || 0) + 1; } const top = Object.entries(n).sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))[0]; line = top ? Number(top[0]) : null; }
    }
    const atLine = (bk) => mkt === 'ml' || lineOf(per[bk]) === line;
    const twoWay = (bk) => sides.every((s) => per[bk][s]);
    const novig = (bk) => { const f = devig(sides.map((s) => per[bk][s].american_odds)); return f ? f.p : null; };
    // Fair: Pinnacle (or Circa) no-vig at the number; otherwise the median no-vig across every two-way book at it.
    let fair = null;
    const sharp = SHARP.find((b) => per[b] && twoWay(b) && atLine(b));
    if (sharp) { fair = novig(sharp); fairFrom = sharp; }
    else { const ps = Object.keys(per).filter((b) => twoWay(b) && atLine(b)).map(novig).filter(Boolean); if (ps.length >= 2) { const h = median(ps.map((p) => p[0])); fair = [h, 1 - h]; fairFrom = `median of ${ps.length}`; } }
    const quotes = {}, best = {}, holds = [];
    for (const [bk, row] of Object.entries(per)) {
      quotes[bk] = {};
      for (const sd of sides) {
        const q = row[sd]; if (!q) continue;
        const ln = mkt === 'ml' ? null : Number(q.line_value);
        const obs = Date.parse(q.source_observed_at || '') || null;
        const i = sides.indexOf(sd);
        const ev = fair && (mkt === 'ml' || ln === (sd === 'away' ? -line : line)) ? r2((fair[i] * decimal(q.american_odds) - 1) * 100) : null;
        const suspect = ev != null && ev > SUSPECT_EV;
        quotes[bk][sd] = { odds: q.american_odds, line: ln, ev, fresh: q.freshness || null, src: q.source || null, age: obs ? Math.max(0, now - obs) : null, ...(suspect ? { suspect: true } : {}) };
        // Best price: at the market number, the highest payout; off-number and suspect quotes are shown but not ranked.
        if (!suspect && atLine(bk) && (!best[sd] || decimal(q.american_odds) > decimal(best[sd].odds))) best[sd] = { book: bk, odds: q.american_odds, line: ln, ev };
      }
      if (twoWay(bk) && atLine(bk)) holds.push(implied(row[sides[0]].american_odds) + implied(row[sides[1]].american_odds) - 1);
    }
    const bestHold = sides.every((s) => best[s]) ? r2((implied(best[sides[0]].odds) + implied(best[sides[1]].odds) - 1) * 100) : null;
    out[mkt] = { sides, line, fairFrom, fair: fair ? Object.fromEntries(sides.map((s, i) => [s, toAmerican(fair[i])])) : null, best, bestHold, arb: arbOf(sides, best, (bk, sd) => per[bk]?.[sd]), hold: holds.length ? r2(median(holds) * 100) : null, quotes };
  }
  return out;
}

// Arbitrage: the best prices on both sides at the same number pay more than they cost together (hold below zero).
// Returns the guaranteed return and the stake split, and whether both prices are confirmed current (FRESH).
export function arbOf(sides, best, quoteOf = () => null) {
  if (!sides.every((s) => best[s])) return null;
  const inv = sides.map((s) => 1 / decimal(best[s].odds)), tot = inv[0] + inv[1];
  if (!(tot < 1)) return null;
  return { pct: r2((1 / tot - 1) * 100), stakes: Object.fromEntries(sides.map((s, i) => [s, r2((inv[i] / tot) * 100)])), books: Object.fromEntries(sides.map((s) => [s, best[s].book])), confirmed: sides.every((s) => (quoteOf(best[s].book, s)?.freshness || 'FRESH') === 'FRESH') };
}

// Line movement: the first market this server saw for a game (persisted, so it survives restarts) against now.
// line = how far the number moved (home spread / total), prob = how far the fair chance of the first side moved, in points.
// A link straight to the book's bet slip on a price, only where the link was made for that same number.
export function addLinks(sport, rows, links) {
  if (!links) return;
  for (const g of rows) {
    if (g.state === 'post') continue; const L = links(sport, g.home, g.away, g.homeAbbr, g.awayAbbr, g.start); if (!L) continue;
    for (const [mkt, m] of Object.entries(g.markets)) {
      if (!['ml', 's', 't'].includes(mkt)) continue;
      for (const [bk, Q] of Object.entries(m.quotes || {})) {
        const k = L[bk]?.[mkt]; if (!k) continue;
        m.sides.forEach((sd, i) => { const q = Q[sd], u = k[i]; if (!q || !u) return; const at = mkt === 'ml' ? true : mkt === 's' ? k[2] != null && q.line === (sd === 'away' ? -k[2] : k[2]) : k[2] != null && q.line === k[2]; if (at) q.link = u; });
      }
    }
  }
}
export function applyOpens(sport, rows, opens, now = Date.now()) {
  let dirty = false;
  for (const g of rows) {
    const k = `${sport}:${g.id}`; const e = opens[k] ||= (dirty = true, { at: now, start: g.start });
    for (const [mkt, m] of Object.entries(g.markets)) {
      if (!m.fair || g.state === 'in') { if (e[mkt]) m.open = e[mkt]; continue; }   // live prices never become the opener
      if (!e[mkt]) { e[mkt] = { at: now, line: m.line, fair: m.fair }; dirty = true; }
      m.open = e[mkt];
    }
    for (const m of Object.values(g.markets)) {
      if (!m.open || !m.fair) continue;
      const s0 = m.sides[0], p = (a) => implied(a) / (implied(m.fair[m.sides[0]]) + implied(m.fair[m.sides[1]]));
      const pOpen = implied(m.open.fair[s0]) / (implied(m.open.fair[m.sides[0]]) + implied(m.open.fair[m.sides[1]]));
      m.move = { line: m.line != null && m.open.line != null ? r2(m.line - m.open.line) : null, prob: r2((p(m.fair[s0]) - pOpen) * 100) };
    }
  }
  for (const [k, e] of Object.entries(opens)) if (k.startsWith(`${sport}:`) && e.start && Date.parse(e.start) < now - 3 * 86400e3) { delete opens[k]; dirty = true; }
  return dirty;
}

// ---------- model projections ----------
// The sport engines publish a projected home margin and total (football) or a home win chance (NHL). From that the
// board prices every side at any number: a normal margin/total around the projection, with a whole number's push
// taken out (continuity correction), so a book's price on a different number is still compared fairly.
const TOTAL_SD = { nfl: 13.5, ncaaf: 16.57 };
function erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
const cdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
export function modelOf(sport, g) {
  const m = g?.model, v = g?.vas;
  if (m?.status === 'OK') {
    const margin = m.fairMargin ?? m.margin, total = m.fairTotal ?? (typeof m.total === 'number' ? m.total : null);
    if (!Number.isFinite(margin)) return null;
    return { margin, total: Number.isFinite(total) ? total : null, sdM: m.sd || 14, sdT: TOTAL_SD[sport] || 14, pHome: m.winHome ?? cdf(margin / (m.sd || 14)), version: m.model || null };
  }
  // NHL: a win chance, plus (once the history is built) an expected total and each side's chance to win by two.
  if (v?.status === 'OK' && Number.isFinite(v.pHome)) return { pHome: v.pHome, goals: v.goals || null, version: v.model || null };
  return null;
}
// Win / push / lose chances for one side at a number. Spread lines are that side's own number (away +3.5); totals are the total.
export function sideChance(mdl, mkt, side, line) {
  if (mkt === 'ml') { if (mdl.pHome == null) return null; const w = side === 'home' ? mdl.pHome : 1 - mdl.pHome; return { win: w, push: 0, lose: 1 - w }; }
  if (mdl.goals) return mkt === 's' ? puckChance(mdl.goals, side, line) : line == null ? null : totalChance(mdl.goals.total, side, line);   // hockey: small counts, not a bell curve
  let mu, sd, x;   // the side wins when X > x
  if (mkt === 's') { if (mdl.margin == null || line == null) return null; sd = mdl.sdM; mu = side === 'home' ? mdl.margin : -mdl.margin; x = -line; }
  else { if (mdl.total == null || line == null) return null; sd = mdl.sdT; mu = side === 'over' ? mdl.total : -mdl.total; x = side === 'over' ? line : -line; }
  if (Number.isInteger(x)) { const lose = cdf((x - 0.5 - mu) / sd), win = 1 - cdf((x + 0.5 - mu) / sd); return { win, push: 1 - win - lose, lose }; }
  const lose = cdf((x - mu) / sd); return { win: 1 - lose, push: 0, lose };
}
// My model's own number for a market: the home spread or the total, to the nearest half point. Hockey hangs one puck
// line, so there it is the 1.5 with my model's favourite laying it.
export function ownNumber(mdl, mkt) {
  if (mkt === 'ml' || !mdl) return null;
  if (mdl.goals) return mkt === 's' ? (mdl.goals.home2 == null || mdl.pHome == null ? null : mdl.pHome >= 0.5 ? -1.5 : 1.5) : ownTotal(mdl.goals.total);
  const v = mkt === 's' ? -mdl.margin : mdl.total; return Number.isFinite(v) ? Math.round(v * 2) / 2 : null;
}
// My model as a book: its own number (nearest half point) and the price with no margin it would hang there. Nobody can
// bet it, so it is never part of best price, arbitrage, fair or hold; it is a column to compare the real books against.
export function modelBook(mdl, mkt, sides) {
  if (!mdl) return null;
  const own = ownNumber(mdl, mkt);
  if (mkt !== 'ml' && own == null) return null;
  const out = {};
  for (const sd of sides) {
    const line = mkt === 'ml' ? null : mkt === 's' && sd === 'away' ? -own || 0 : own, c = sideChance(mdl, mkt, sd, line), odds = c ? toAmerican(c.win / (c.win + c.lose)) : null;
    if (odds == null) return null;
    out[sd] = { line, odds, p: r2((c.win / (c.win + c.lose)) * 100) };
  }
  return out;
}
// One real bet, priced by my model: the price it would need at that bet's own number, the expected return of the price
// on offer if my model is right, my model's own number for the side, and whether my model is too far from the sharp
// chance to mean anything (see applyModel). `marketP` is the sharp book's chance of the same bet.
export function modelQuote(mdl, mkt, side, line, odds, marketP = null) {
  if (!mdl) return null;
  const c = sideChance(mdl, mkt, side, mkt === 'ml' ? null : line); if (!c || !(c.win + c.lose > 0)) return null;
  const p = c.win / (c.win + c.lose), sides = mkt === 't' ? ['over', 'under'] : ['home', 'away'], own = modelBook(mdl, mkt, sides)?.[side] || null;
  return { p: Math.round(p * 1e4) / 1e4, fair: toAmerican(p), ev: modelEv(c, odds), own: own ? { line: own.line, odds: own.odds } : null, far: marketP != null && Math.abs(p - marketP) > 0.15 };
}
// Why a game has no number from my model, in the engine's own words where it gave some.
export function modelWhy(sport, g) {
  if (sport === 'mlb') return 'My model does not cover MLB.';
  const s = sport === 'nhl' ? g?.vas : g?.model;
  if (!s) return 'My model has not read this game yet.';
  if (s.status === 'LOADING') return 'My model is still loading its history after a restart. Numbers appear within a couple of minutes.';
  if (s.status === 'WAIT') return s.note ? s.note.replace('the model', 'my model') : 'My model is waiting on both teams\u2019 previous games.';
  if (s.status === 'OFF') return s.note === 'Game not in the model schedule.' ? 'This game is not on my model\u2019s schedule.' : s.note || 'My model is off for this game.';
  return s.note || 'My model has no number for this game.';
}
// Expected return per 1 staked, in percent, of an American price given the model's chances.
const modelEv = (c, odds) => (c ? r2((c.win * (decimal(odds) - 1) - c.lose) * 100) : null);
// What is known about how well my model's reads have done on one market. `tested` is true only where the research
// write-up has a rule that cleared its pre-set bar AND this server runs that rule (see ruleOf). NCAAF runs variant A,
// which did not clear it, and MLB has no model here, so neither counts as tested.
const RECORD_ROWS = {
  'nhl.ml': ['nhl', 'predicted move ≥ 0.08', 'a predicted move of 0.08 or more'],
  'nfl.t': ['nfl', 'total, predicted move ≥ 1.0 (PROVEN by pre-set criteria)', 'a predicted move of 1.0 point or more'],
};
const UNPROVEN_ROWS = { 'nfl.s': ['nfl', 'spread, predicted move ≥ 1.0 (UNPROVEN)'], 'ncaaf.s': ['ncaaf', 'A open-safe, read ≥ 1.0 (UNPROVEN)'] };
// NHL puck line and total: checked against results on a season the fit never saw (tools/nhl-goals-study.mjs, 617 games
// of 2026-27), never against closing prices, so neither counts as tested.
const NHL_GOALS = {
  'nhl.t': 'Not tested against closing prices. On 617 games it was not fitted on, my total missed by 1.86 goals a game, against 1.87 for saying the same number every game: a weak read.',
  'nhl.s': 'Not tested against closing prices. On 584 games it was not fitted on, it gave the favourite 36.7% to win by two or more and that happened 38.2% of the time.',
};
export function recordOf(sport, mkt) {
  const key = `${sport}.${mkt}`, hit = RECORD_ROWS[key];
  if (hit) {
    const r = PUBLISHED[hit[0]]?.proven?.[hit[1]];
    if (r) return { tested: true, text: `On games it never trained on, ${r.bets} reads with ${hit[2]}, bet at the opener, returned ${r.clv_ev_pct > 0 ? '+' : ''}${r.clv_ev_pct}% against the closing price and beat it ${Math.round(r.beat_close * 100)}% of the time. The version running here is a refit of that model.` };
  }
  const un = UNPROVEN_ROWS[key], r = un && PUBLISHED[un[0]]?.proven?.[un[1]];
  if (r) return { tested: false, text: `Unproven here: ${r.bets} spread reads returned ${r.clv_ev_pct > 0 ? '+' : ''}${r.clv_ev_pct}% against the closing price, so it has not shown an edge.` };
  if (NHL_GOALS[key]) return { tested: false, text: NHL_GOALS[key] };
  return { tested: false, text: 'No tested record for this market yet.' };
}
// The one thing the research tested is a predicted MOVE of the opening number (NHL moneyline 0.08 logit or more, NFL total
// 1.0 point or more), bet at the opener. A price beating my model's fair odds is a different claim with no tested record,
// so only this rule can make a read strong. `met`: the rule fired on this game. `atOpen`: the market has not already gone
// that way, so the number is still no worse than the opener the rule was tested at. `realOpen`: the "opener" is only the
// first number this server recorded, and a restart without saved data can record it hours before the game. The rule was
// tested on numbers posted right after both teams' previous games, so a late first sighting does not count as one.
const OPEN_LEAD_MS = { nfl: 72 * 3600e3, nhl: 12 * 3600e3 };
const leadOf = (sport, g, anchoredAt) => { const at = Date.parse(anchoredAt || ''), start = Date.parse(g.start || ''); const lead = start - at; return Number.isFinite(lead) ? { leadHours: Math.round(lead / 3600e3), realOpen: lead >= OPEN_LEAD_MS[sport] } : { leadHours: null, realOpen: false }; };
export function ruleOf(sport, mkt, g) {
  if (sport === 'nhl' && mkt === 'ml') {
    const r = g?.vas?.read, m = r?.move; if (r?.status !== 'OK' || !m || !r.side) return { met: false };
    const own = (p) => (p == null ? null : r2((r.side === 'home' ? p : 1 - p) * 100)), open = own(m.openHomeProb), now = own(m.currentHomeProb);
    return { met: r.tier === 'DIAMOND', side: r.side, open, expected: own(m.expectedHomeProb), now, unit: '%', ...leadOf(sport, g, m.anchoredAt), atOpen: now != null && open != null && now <= open };
  }
  if (sport === 'nfl' && mkt === 't') {
    const t = g?.model?.status === 'OK' ? g.model.total : null; if (!t || !Number.isFinite(t.move)) return { met: false };
    const up = t.move > 0, now = t.currentTotal ?? null;
    return { met: t.tier === 'PROVEN', side: up ? 'over' : 'under', open: t.openTotal, expected: r2(t.expected), now, unit: '', ...leadOf(sport, g, t.anchoredAt), atOpen: now != null && (up ? now <= t.openTotal : now >= t.openTotal) };
  }
  return null;     // no tested rule runs on this market
}
export function applyModel(markets, mdl, sport = null, g = null) {
  if (!mdl) return;
  for (const [mkt, m] of Object.entries(markets)) {
    const at = (sd) => (mkt === 's' ? (sd === 'away' ? -m.line : m.line) : mkt === 't' ? m.line : null);
    const ch = Object.fromEntries(m.sides.map((sd) => [sd, sideChance(mdl, mkt, sd, at(sd))]));
    if (!m.sides.every((sd) => ch[sd])) continue;
    const fair = Object.fromEntries(m.sides.map((sd) => [sd, toAmerican(ch[sd].win / (ch[sd].win + ch[sd].lose))]));
    const line = ownNumber(mdl, mkt);   // the model's own number (home spread, total)
    for (const Q of Object.values(m.quotes)) for (const sd of m.sides) { const q = Q[sd]; if (q) q.mev = modelEv(sideChance(mdl, mkt, sd, mkt === 'ml' ? null : q.line), q.odds); }
    // A model far from a sharp market is more likely missing news (injury, opt-outs, a bowl roster) than right, so it
    // shows its number but never calls a price "value": more than 15 points of win chance apart at the market number.
    const mp = (sd) => ch[sd].win / (ch[sd].win + ch[sd].lose), fp = m.fair ? implied(m.fair[m.sides[0]]) : null;
    const far = fp != null && Math.abs(mp(m.sides[0]) - fp) > 0.15;
    const best = {};
    if (!far) for (const [bk, Q] of Object.entries(m.quotes)) for (const sd of m.sides) { const q = Q[sd]; if (q?.mev != null && !q.suspect && q.mev <= SUSPECT_EV && (!best[sd] || q.mev > best[sd].mev)) best[sd] = { book: bk, odds: q.odds, line: q.line, mev: q.mev }; }
    // How far my number is from the market's, per side: points for spreads and totals, points of win chance for the
    // moneyline. Positive means my model rates that side higher than the market does.
    // Hockey's puck line is the same 1.5 everywhere, so its gap is in points of win chance too; its total is in goals.
    const pct = mkt === 'ml' || (mkt === 's' && mdl.goals), tot = mdl.goals ? mdl.goals.total : mdl.total;
    const first = pct ? (fp != null ? (mp(m.sides[0]) - fp) * 100 : null) : mkt === 's' ? m.line + mdl.margin : tot - m.line;
    const gap = first == null || !Number.isFinite(first) ? null : { unit: pct ? '%' : mdl.goals ? 'goals' : 'pts', [m.sides[0]]: Math.round(first * 10) / 10 || 0, [m.sides[1]]: Math.round(-first * 10) / 10 || 0 };
    m.model = { record: sport ? recordOf(sport, mkt) : null, rule: g ? ruleOf(sport, mkt, g) : null, fair, line, post: modelBook(mdl, mkt, m.sides), gap, p: Object.fromEntries(m.sides.map((sd) => [sd, r2(ch[sd].win * 100)])), best, far };
  }
}

// Action Network's public betting splits, per market and side: { s: { home: { tix, money }, away: {...} }, t: { over, under }, ml }.
// The feed gives the home (or over) side; the other side is the rest. MLB's run line is the board's spread.
export function splitsOf(sp) {
  if (!sp) return null;
  const out = {};
  for (const [mk, src] of [['ml', sp.ml], ['s', sp.s ?? sp.rl], ['t', sp.t]]) {
    const tix = Number.isFinite(src?.tix) ? src.tix : null, money = Number.isFinite(src?.money) ? src.money : null;
    if (tix == null && money == null) continue;
    const other = (x) => (x == null ? null : 100 - x);
    const [a, b] = mk === 't' ? ['over', 'under'] : ['home', 'away'];
    out[mk] = { [a]: { tix, money }, [b]: { tix: other(tix), money: other(money) } };
  }
  return Object.keys(out).length ? out : null;
}

export function buildBoard(sport, games, now = Date.now()) {
  const counts = {};
  const rows = (games || []).filter((g) => g && g.state !== 'post').map((g) => {
    const liveBooks = g.state === 'in' && g.live && Object.keys(g.live).length ? g.live : null;
    const markets = gameMarkets(liveBooks || g.books, now);
    // A pregame projection: it does not know the score, so once a game is live it keeps its last pregame number on show
    // (frozen) and is no longer measured against the live prices.
    // Hockey's in-game prices arrive in the same slot as its pregame ones, so the game's state decides, not the slot.
    const inPlay = g.state === 'in', mdl0 = modelOf(sport, g), mdl = inPlay ? null : mdl0;
    applyModel(markets, mdl, sport, g);
    const post = mdl0 ? Object.fromEntries(MARKETS.map(([mk, , sides]) => [mk, modelBook(mdl0, mk, sides)]).filter(([, v]) => v)) : null;
    for (const m of Object.values(markets)) for (const bk of Object.keys(m.quotes)) counts[bk] = (counts[bk] || 0) + 1;
    const edge = Math.max(-Infinity, ...Object.values(markets).flatMap((m) => Object.values(m.best).map((b) => b.ev ?? -Infinity)));
    return { id: String(g.id), start: g.start || null, state: g.state || 'pre', live: !!liveBooks, home: g.home, away: g.away, homeAbbr: g.homeAbbr || null, awayAbbr: g.awayAbbr || null, homeLogo: g.homeLogo || null, awayLogo: g.awayLogo || null, homeLoc: g.homeLoc || null, awayLoc: g.awayLoc || null, markets, topEdge: Number.isFinite(edge) ? edge : null, splits: splitsOf(g.splits), model: mdl0 ? { margin: r2(mdl0.margin), total: r2(mdl0.goals ? mdl0.goals.total : mdl0.total), pHome: r2(mdl0.pHome * 100), version: mdl0.version, post, frozen: inPlay } : null, modelWhy: mdl0 ? null : modelWhy(sport, g) };
  }).sort((a, b) => (a.state === 'in' ? 0 : 1) - (b.state === 'in' ? 0 : 1) || String(a.start).localeCompare(String(b.start)));
  const books = Object.keys(counts).sort((a, b) => (SHARP.indexOf(b) >= 0) - (SHARP.indexOf(a) >= 0) || SHARP.indexOf(a) - SHARP.indexOf(b) || counts[b] - counts[a] || a.localeCompare(b));
  return { sport, label: LABEL[sport] || sport.toUpperCase(), at: now, books, games: rows };
}

export async function createOddsBoard({ root, ui, ownerPath = '', engines, sourcesHealth, store = null, links = null }) {
  const opens = store ? store.get('board_opens', {}) : {};
  const names = {}, colors = {}, poked = {};
  for (const f of ['football', 'mlb', 'nhl']) {
    try { for (const b of JSON.parse(await fsp.readFile(path.join(root, `lib/catalog/${f}-books.json`), 'utf8'))) { names[b.key] ||= b.short && b.short.length > 3 ? b.short : b.name || b.short; if (b.color) colors[b.key] ||= b.color; } } catch {}
  }
  Object.assign(names, { espnbet: names.espnbet || 'ESPN BET', kalshi: names.kalshi || 'Kalshi', polymarket: names.polymarket || 'Polymarket' });
  const dir = path.join(root, 'web/board');
  const hubs = Object.fromEntries(SPORTS.map((s) => [s, new SseHub()]));
  const last = {};
  const snap = (sport) => {
    let games = []; try { games = engines[sport]?.scan?.() || []; } catch (err) { console.error(`board ${sport}:`, err.message); }
    const b = buildBoard(sport, games);
    try { addLinks(sport, b.games, links); } catch (err) { console.error(`board links ${sport}:`, err.message); }
    if (applyOpens(sport, b.games, opens) && store) store.save('board_opens', 5000);
    return { ...b, names: Object.fromEntries(b.books.map((k) => [k, names[k] || k])), colors: Object.fromEntries(b.books.filter((k) => colors[k]).map((k) => [k, colors[k]])), sources: sourcesHealth().map(({ id, name, state, paused, dataAgeMs, delaySec, events, error, note }) => ({ id, name, state: paused ? 'paused' : state, dataAgeMs, delaySec, events, error, note })) };
  };
  const sig = (b) => JSON.stringify(b.games.map((g) => [g.id, g.state, g.markets, g.splits]), (k, v) => (k === 'age' ? undefined : v));
  const timer = setInterval(() => {
    for (const s of SPORTS) {
      const hub = hubs[s]; if (!hub.size) continue;
      const b = snap(s); const k = sig(b);
      if (k !== last[s]?.k || Date.now() - last[s].at > BEAT_MS) { last[s] = { k, at: Date.now() }; hub.broadcast('board', b); }
    }
  }, PUSH_MS); timer.unref?.();
  async function handle(req, res, ctx = {}) {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/board' || p === '/board/') {
      // Version the script and stylesheet by their modification time, so a deploy never pairs new HTML with cached old JS.
      const [html, ...st] = await Promise.all([fsp.readFile(path.join(dir, 'index.html'), 'utf8'), ...['board.js', 'board.css'].map((f) => fsp.stat(path.join(dir, f)))]);
      const v = st.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : ui.dress(html, 'odds', { admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/board\/board\.(?:js|css))"/g, `$1?v=${v}"`));
      return true;
    }
    let m;
    if ((m = p.match(/^\/board\/(board\.(?:js|css))$/))) return serveFile(req, res, path.join(dir, m[1]), { maxAge: 3600 }), true;
    if ((m = p.match(/^\/api\/board\/([a-z]+)(\/stream)?$/))) {
      if (!SPORTS.includes(m[1]) || !engines[m[1]]) return notFound(req, res), true;
      if (Date.now() - (poked[m[1]] || 0) > 30_000) { poked[m[1]] = Date.now(); Promise.resolve().then(() => engines[m[1]].poke?.()).catch(() => {}); }   // keep the engine polling while someone watches
      if (m[2]) { const c = hubs[m[1]].add(req, res); hubs[m[1]].sendTo(c, 'board', snap(m[1])); return true; }
      return json(req, res, 200, snap(m[1])), true;
    }
    return false;
  }
  return { handle, snapshot: snap, close: () => clearInterval(timer), clientCount: () => SPORTS.reduce((n, s) => n + hubs[s].size, 0) };
}
