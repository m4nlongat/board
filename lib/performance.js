// How my model did against games that have finished, one page per sport (/performance/<sport>).
// Every number graded here is one the model could have posted before the game: team ratings are built game by game from
// earlier games only, and each season is scored with weights fitted on the seasons before it. Nothing is simulated.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { json, html, notFound, send, redirect, MIME } from './http.js';
import { ridge, normCdf } from './sports/nfl-vas.js';
import { logit, sigmoid } from './sports/nhl-vas.js';
import { totalChance } from './nhlgoals.js';
import { fetchJson } from './fetch.js';

const Z = 1.645, NEED = 0.5238;   // 90% ranges; the win rate a standard -110 price needs
export const SPORTS = { nfl: 'NFL', ncaaf: 'NCAAF', nhl: 'NHL', mlb: 'MLB' };
const FB = {
  nfl: { lambda: 6, sd: 13.658, close: 'spreadClose', closeT: 'totalClose', minTrain: 500, per: 'week' },
  ncaaf: { lambda: 8, sd: 15.8, close: 'close', closeT: 'closeTotal', minTrain: 400, per: 'week' },
};
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + f(x), 0), mean = (a, f) => (a.length ? sum(a, f) / a.length : null);
const pct = (x, d = 1) => (x == null ? '-' : `${(100 * x).toFixed(d)}%`), n0 = (n) => Number(n).toLocaleString('en-US');
const half = (x) => Math.round(x * 2) / 2, sg = (x, d = 1) => `${x > 0 ? '+' : x < 0 ? '-' : ''}${Math.abs(x).toFixed(d)}`;
export function wilson(w, n) { if (!n) return null; const p = w / n, d = 1 + Z * Z / n, c = p + Z * Z / (2 * n), h = Z * Math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n)); return [(c - h) / d, (c + h) / d]; }
const meanCI = (a) => { const n = a.length; if (n < 2) return null; const m = mean(a), se = Math.sqrt(sum(a, (x) => (x - m) ** 2) / (n - 1) / n); return [m - Z * se, m + Z * se]; };
const day = (d) => { const s = String(d || '').replace(/-/g, ''); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ''; };

/* ---------- football ---------- */
// Walk forward: season S is predicted by a fit on the seasons before S. Rows carry features that saw only earlier games.
export function footballPreds(rows, cfg) {
  const ok = rows.filter((r) => r.final && r.ready && r.result != null && r.total != null && r.f), out = [];
  for (const S of [...new Set(ok.map((r) => r.season))].sort((a, b) => a - b)) {
    const tr = ok.filter((r) => r.season < S); if (tr.length < cfg.minTrain) continue;
    const fm = ridge(tr.map((r) => r.f.margin), tr.map((r) => r.result), cfg.lambda), ft = ridge(tr.map((r) => r.f.total), tr.map((r) => r.total), cfg.lambda);
    for (const r of ok) if (r.season === S) out.push({ id: r.id, season: S, k: r.week, date: day(r.date), home: r.home, away: r.away, m: fm.predict(r.f.margin), t: ft.predict(r.f.total), c: r[cfg.close] ?? null, ct: r[cfg.closeT] ?? null, y: r.result, yt: r.total });
  }
  return out;
}
// One market where my model and the closing line each post a number: which side of the close did my model take, and did it win?
// g = my number minus the close, d = the result minus the close.
export function lineMarket(pairs, { key, label, unit, bands, what }) {
  let w = 0, l = 0, p = 0; const zone = bands.map(([lo, hi]) => ({ label: hi === Infinity ? `${lo}+ ${unit}` : `${lo} to ${hi} ${unit}`, lo, hi, w: 0, l: 0 }));
  let sxx = 0, sxd = 0; const used = pairs.filter((q) => q.c != null);
  for (const { g, d } of used.map((q) => ({ g: q.m - q.c, d: q.y - q.c }))) {
    sxx += g * g; sxd += g * d; if (!g) continue; if (!d) { p++; continue; }
    const win = (g > 0) === (d > 0), z = zone.find((b) => Math.abs(g) >= b.lo && Math.abs(g) < b.hi); if (win) { w++; if (z) z.w++; } else { l++; if (z) z.l++; }
  }
  const n = w + l, rate = n ? w / n : null, range = wilson(w, n);
  const b = sxx ? sxd / sxx : null, se = sxx && used.length > 2 ? Math.sqrt(sum(used, (q) => ((q.y - q.c) - b * (q.m - q.c)) ** 2) / (used.length - 1) / sxx) : null;
  const tone = !n || n < 30 ? 'thin' : range[0] > NEED ? 'good' : range[1] < 0.5 ? 'bad' : 'flat';
  const verdict = !n ? `No finished game has a closing ${what} on record yet.` : n < 30 ? `Only ${n} graded games. Too few to say anything.`
    : tone === 'good' ? `Held up. Even the low end of the range, ${pct(range[0])}, is above the ${pct(NEED)} a standard price needs.`
      : tone === 'bad' ? `Worse than a coin flip. The whole range, ${pct(range[0])} to ${pct(range[1])}, sits under 50%.`
        : `No edge shown. The honest range is ${pct(range[0])} to ${pct(range[1])}, which includes the ${pct(NEED)} a standard price needs.`;
  return {
    key, label, tone, verdict, big: pct(rate), bigNote: `${w}-${l}${p ? `-${p}` : ''} taking my side of the closing ${what}`, need: NEED, range,
    facts: [['Average miss, my model', `${mean(used, (q) => Math.abs(q.m - q.y))?.toFixed(2) ?? '-'} ${unit}`], ['Average miss, closing line', `${mean(used, (q) => Math.abs(q.c - q.y))?.toFixed(2) ?? '-'} ${unit}`], ['Games graded', n0(n + p)]],
    dial: b == null || se == null ? null : { b, lo: b - Z * se, hi: b + Z * se, n: used.length },
    zone: zone.map((zb) => { const m = zb.w + zb.l, r = wilson(zb.w, m); return { label: zb.label, n: m, value: m ? zb.w / m : null, lo: r?.[0] ?? null, hi: r?.[1] ?? null, text: m ? `${zb.w}-${zb.l}` : 'none' }; }),
    zoneKind: 'rate', zoneNeed: NEED,
  };
}
const favText = (m, home, away) => { const h = half(m); return h === 0 ? 'Pick' : `${h > 0 ? home : away} -${Math.abs(h)}`; };
const mark = (g, d) => (!g ? '' : !d ? 'P' : (g > 0) === (d > 0) ? 'W' : 'L');
export function footballView(P, cfg, wide = false) {
  if (!P.length) return null;
  const picks = P.filter((q) => q.y !== 0 && q.m !== 0), pw = picks.filter((q) => (q.m > 0) === (q.y > 0)).length;
  const mk = P.filter((q) => q.c != null && q.c !== 0 && q.y !== 0), mw = mk.filter((q) => (q.c > 0) === (q.y > 0)).length;
  const range = wilson(pw, picks.length), calib = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]].map(([lo, hi]) => {
    const B = picks.map((q) => ({ p: normCdf(Math.abs(q.m) / cfg.sd), hit: (q.m > 0) === (q.y > 0) })).filter((x) => x.p >= lo && x.p < hi);
    return { label: `${Math.round(lo * 100)}s`, n: B.length, said: mean(B, (x) => x.p), happened: B.length ? B.filter((x) => x.hit).length / B.length : null };
  });
  const winner = {
    key: 'winner', label: 'Picking the winner', tone: 'plain', big: pct(picks.length ? pw / picks.length : null), bigNote: `${pw} of ${picks.length} winners picked`, range,
    verdict: mk.length ? `The closing line's favourite won ${mw} of ${mk.length} (${pct(mw / mk.length)}). Picking winners is the easy part; the closing line is the bar.` : 'No closing lines on record to compare with.',
    facts: [['My model', `${pw}-${picks.length - pw}`], ['Closing favourite', mk.length ? `${mw}-${mk.length - mw}` : '-'], ['Games graded', n0(picks.length)]], calib,
  };
  const spread = lineMarket(P, { key: 'spread', label: 'Against the closing spread', unit: 'points', what: 'spread', bands: [[0, 1.5], [1.5, 3], [3, 5], [5, Infinity]] });
  const total = lineMarket(P.map((q) => ({ m: q.t, c: q.ct, y: q.yt })), { key: 'total', label: 'Against the closing total', unit: 'points', what: 'total', bands: [[0, 1.5], [1.5, 3], [3, 5], [5, Infinity]] });
  const by = new Map(); for (const q of P) { if (q.c == null) continue; const g = q.m - q.c, d = q.y - q.c; if (!g || !d) continue; const k = wide ? `${q.season}` : `${q.season}|${q.k}`, o = by.get(k) || { k: wide ? `${q.season}` : `${q.k}`, season: q.season, w: 0, l: 0 }; if ((g > 0) === (d > 0)) o.w++; else o.l++; by.set(k, o); }
  const recent = [...P].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map((q) => {
    const hs = (q.yt + q.y) / 2, as = (q.yt - q.y) / 2;
    return { date: q.date, game: `${q.away} at ${q.home}`, score: `${as}-${hs}`, mine: `${favText(q.m, q.home, q.away)} · ${half(q.t)}`, close: q.c == null ? '-' : `${favText(q.c, q.home, q.away)}${q.ct == null ? '' : ` · ${q.ct}`}`,
      marks: [['Winner', q.y === 0 || q.m === 0 ? '' : (q.m > 0) === (q.y > 0) ? 'W' : 'L'], ['Spread', q.c == null ? '' : mark(q.m - q.c, q.y - q.c)], ['Total', q.ct == null ? '' : mark(q.t - q.ct, q.yt - q.ct)]] };
  });
  return {
    games: P.length, from: P.reduce((a, q) => (q.date < a ? q.date : a), P[0].date), to: P.reduce((a, q) => (q.date > a ? q.date : a), P[0].date), markets: [winner, spread, total],
    trend: { label: `My side of the closing spread, ${wide ? 'season by season' : 'week by week'}`, rows: [...by.values()] }, recent,
    headline: `My model picked ${pw} of ${picks.length} winners (${pct(picks.length ? pw / picks.length : null)}). Taking its side of the closing spread went ${spread.bigNote.split(' ')[0]} (${spread.big}); a standard price needs ${pct(NEED)}.`,
  };
}

/* ---------- hockey ---------- */
// The win chance the site posts is a fixed formula on each team's season goal difference (plus a goalie term). History does
// not say who was confirmed in goal before each game, so the goalie term is left out here: this grades the team part only.
// `so` says who won each shootout (key date|home|away -> true when the home side won); the game logs record those games as ties.
export const soKey = (r) => `${day(r.date)}|${r.home}|${r.away}`;
export function hockeyPreds(rows, so = new Map()) {
  const st = new Map(), out = [], S = (k) => { if (!st.has(k)) st.set(k, { gp: 0, gf: 0, ga: 0 }); return st.get(k); };
  const gd = (s) => (s.gp ? ((s.gf - s.ga) / s.gp) * (s.gp / (s.gp + 10)) : 0);
  for (const r of rows) {
    if (!r.final || r.dif == null || r.tot == null) continue;
    const h = S(`${r.season}|${r.home}`), a = S(`${r.season}|${r.away}`), tie = r.dif === 0 ? 1 : 0, hg = (r.tot - tie + r.dif) / 2, ag = (r.tot - tie - r.dif) / 2;
    const won = tie ? so.get(soKey(r)) ?? null : r.dif > 0;
    out.push({ id: r.gid, season: r.season, k: day(r.date).slice(0, 7), date: day(r.date), home: r.home, away: r.away, p: sigmoid(0.17 + 0.45 * (Math.round((gd(h) - gd(a)) * 1e4) / 1e4)), c: r.close > 0 && r.close < 1 ? r.close : null, dif: r.dif, tot: r.tot, hg, ag, won, mu: r.ready ? r.mu ?? null : null });
    h.gp++; h.gf += hg + (tie && won === true ? 1 : 0); h.ga += ag + (tie && won === false ? 1 : 0); a.gp++; a.gf += ag + (tie && won === false ? 1 : 0); a.ga += hg + (tie && won === true ? 1 : 0);   // the standings give a shootout winner one goal
  }
  return out;
}
export function hockeyView(P, goals, wide = false) {
  if (!P.length) return null;
  const D = P.filter((q) => q.won != null), so = P.length - D.length, hit = (q) => (q.p > 0.5) === q.won, pw = D.filter(hit).length;
  const mk = D.filter((q) => q.c != null && q.c !== 0.5), mw = mk.filter((q) => (q.c > 0.5) === q.won).length;
  const calib = [[0.5, 0.55], [0.55, 0.6], [0.6, 0.65], [0.65, 0.7], [0.7, 1.01]].map(([lo, hi]) => {
    const B = D.map((q) => ({ p: Math.max(q.p, 1 - q.p), hit: hit(q) })).filter((x) => x.p >= lo && x.p < hi);
    return { label: `${Math.round(lo * 100)}-${hi > 1 ? 100 : Math.round(hi * 100)}%`, n: B.length, said: mean(B, (x) => x.p), happened: B.length ? B.filter((x) => x.hit).length / B.length : null };
  });
  const winner = {
    key: 'winner', label: 'Picking the winner', tone: 'plain', big: pct(D.length ? pw / D.length : null), bigNote: `${pw} of ${D.length} winners picked`, range: wilson(pw, D.length),
    verdict: mk.length ? `The closing favourite won ${mw} of ${mk.length} (${pct(mw / mk.length)}) of the games with a closing price on record.` : 'No closing prices on record to compare with.',
    facts: [['My model', `${pw}-${D.length - pw}`], ['Closing favourite', mk.length ? `${mw}-${mk.length - mw}` : '-'], [so ? 'Shootouts still loading' : 'Games graded', so ? n0(so) : n0(D.length)]], calib,
  };
  // Moneyline against the close: one unit on my side at the closing no-margin price. The market being right means zero.
  const bands = [[0, 3], [3, 6], [6, 10], [10, Infinity]].map(([lo, hi]) => ({ label: hi === Infinity ? `${lo}%+ apart` : `${lo} to ${hi}% apart`, lo, hi, r: [] }));
  const rets = []; let w = 0, sH = 0, sG = 0, b = 0; const C = D.filter((q) => q.c != null);
  for (const q of C) { if (q.p === q.c) continue; const home = q.p > q.c, pr = home ? q.c : 1 - q.c, win = home === q.won, ret = win ? 1 / pr - 1 : -1; rets.push(ret); if (win) w++; bands.find((z) => Math.abs(q.p - q.c) * 100 >= z.lo && Math.abs(q.p - q.c) * 100 < z.hi)?.r.push(ret); }
  for (let i = 0; i < 12 && C.length > 30; i++) { sG = 0; sH = 0; for (const q of C) { const d = logit(q.p) - logit(q.c), s = sigmoid(logit(q.c) + b * d); sG += ((q.won ? 1 : 0) - s) * d; sH += s * (1 - s) * d * d; } if (!sH) break; b += sG / sH; }
  const ci = meanCI(rets), ret = mean(rets), tone = rets.length < 30 ? 'thin' : ci[0] > 0 ? 'good' : ci[1] < 0 ? 'bad' : 'flat';
  const price = {
    key: 'ml', label: 'Against the closing moneyline', tone, big: ret == null ? '-' : `${sg(100 * ret)}%`, bigNote: `return per bet on my side at the closing no-margin price, ${n0(rets.length)} games`, range: ci,
    verdict: !rets.length ? 'No finished game has a closing price on record yet.' : tone === 'thin' ? `Only ${rets.length} graded games. Too few to say anything.` : tone === 'good' ? `Held up. The whole range, ${sg(100 * ci[0])}% to ${sg(100 * ci[1])}%, is above zero.` : tone === 'bad' ? `Lost to the market. The whole range, ${sg(100 * ci[0])}% to ${sg(100 * ci[1])}%, is below zero.` : `No edge shown. The honest range is ${sg(100 * ci[0])}% to ${sg(100 * ci[1])}%, which includes zero. A real bet also pays the book's margin.`,
    facts: [['My side won', rets.length ? `${w}-${rets.length - w}` : '-'], ['Games with a closing price', n0(C.length)], ['Goalie adjustment', 'not graded']],
    dial: C.length > 30 && sH ? { b, lo: b - Z / Math.sqrt(sH), hi: b + Z / Math.sqrt(sH), n: C.length } : null,
    zone: bands.map((z) => { const r = meanCI(z.r); return { label: z.label, n: z.r.length, value: mean(z.r), lo: r?.[0] ?? null, hi: r?.[1] ?? null, text: z.r.length ? `${n0(z.r.length)} games` : 'none' }; }), zoneKind: 'return', zoneNeed: 0,
  };
  const markets = so ? [winner, { key: 'ml', label: 'Against the closing moneyline', tone: 'plain', big: '-', bigNote: 'waiting for shootout results', verdict: `${n0(so)} shootout results are still loading. Leaving those games out would tilt this number against underdogs, so it is held back until they are in.`, facts: [] }] : [winner, price];
  if (goals) {
    const T = P.filter((q) => q.mu != null).map((q) => ({ ...q, t: goals.a + goals.b * q.mu }));
    if (T.length >= 30) {
      const line = (L) => ({ said: mean(T, (q) => totalChance(q.t, 'over', L).win), happened: T.filter((q) => q.tot > L).length / T.length });
      const a = line(5.5), c6 = line(6.5), mine = mean(T, (q) => Math.abs(q.t - q.tot)), flat = mean(T, (q) => Math.abs(goals.mean - q.tot));
      markets.push({ key: 'total', label: 'Total goals', tone: 'plain', big: mine.toFixed(2), bigNote: `goals off per game on average, ${n0(T.length)} games`,
        verdict: `Saying the league average every game misses by ${flat.toFixed(2)}. My total is ${Math.abs(flat - mine) < 0.02 ? 'no better than that' : mine < flat ? `${(flat - mine).toFixed(2)} goals closer, a small gain` : 'worse than that'}. History has no closing totals, so it is not graded against the market.`,
        facts: [['Over 5.5: said, happened', `${pct(a.said)}, ${pct(a.happened)}`], ['Over 6.5: said, happened', `${pct(c6.said)}, ${pct(c6.happened)}`], ['Games graded', n0(T.length)]] });
      if (goals.byTwo) {
        const F = T.map((q) => { const home = q.p >= 0.5; return { said: (home ? goals.byTwo.home : goals.byTwo.away).predict([logit(q.p)]), hit: home ? q.dif >= 2 : q.dif <= -2 }; });
        const said = mean(F, (x) => x.said), hap = F.filter((x) => x.hit).length / F.length, r = wilson(F.filter((x) => x.hit).length, F.length);
        markets.push({ key: 'puck', label: 'Puck line, favourite -1.5', tone: said >= r[0] && said <= r[1] ? 'plain' : 'bad', big: pct(hap), bigNote: `of my favourites won by two or more, ${n0(F.length)} games`, range: r,
          verdict: `My model said ${pct(said)}. ${said >= r[0] && said <= r[1] ? 'That is inside the range the results allow, so the chance it posts is honest.' : 'That is outside the range the results allow, so the chance it posts is off.'} History has no closing puck lines, so it is not graded against the market.`,
          facts: [['Said', pct(said)], ['Happened', pct(hap)], ['Games graded', n0(F.length)]] });
      }
    }
  }
  const by = new Map(); for (const q of D) { const k = wide ? `${q.season}` : q.k, o = by.get(k) || { k: wide ? k : k.slice(5), season: q.season, w: 0, l: 0 }; if (hit(q)) o.w++; else o.l++; by.set(k, o); }
  const recent = [...P].sort((a, b2) => b2.date.localeCompare(a.date)).slice(0, 12).map((q) => ({ date: q.date, game: `${q.away} at ${q.home}`, score: q.dif === 0 ? `${q.ag + (q.won === false ? 1 : 0)}-${q.hg + (q.won === true ? 1 : 0)} SO` : `${q.ag}-${q.hg}`, mine: `${q.p >= 0.5 ? q.home : q.away} ${pct(Math.max(q.p, 1 - q.p), 0)}`, close: q.c == null ? '-' : `${q.c >= 0.5 ? q.home : q.away} ${pct(Math.max(q.c, 1 - q.c), 0)}`, marks: [['Winner', q.won == null ? '' : hit(q) ? 'W' : 'L']] }));
  return {
    games: P.length, from: P.reduce((a, q) => (q.date < a ? q.date : a), P[0].date), to: P.reduce((a, q) => (q.date > a ? q.date : a), P[0].date), markets,
    trend: { label: `Winners picked, ${wide ? 'season by season' : 'month by month'}`, rows: [...by.values()] }, recent,
    headline: `My model picked ${pw} of ${D.length} winners (${pct(D.length ? pw / D.length : null)}).${rets.length && !so ? ` One unit on its side of every closing price returned ${sg(100 * ret)}% a bet before the book's margin.` : ''}`,
  };
}

/* ---------- player props ---------- */
// The props record is fitted and tested by tools/props-study.mjs on settled props with every book's closing price, and saved
// in lib/propcurves.json. Everything in it is judged on the later 40% of games by curves fitted on the first 60%.
const statName = (s) => s.replace(/@.*/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/\+/g, ' + ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
export function propsRecord(K) {
  if (!K?.stats) return null;
  const stats = Object.entries(K.stats).filter(([, s]) => s.n).map(([k, s]) => ({ stat: statName(k), n: s.n, inside: s.pit?.[1] ?? null, lean: s.lean ? { side: s.lean.side, gap: s.lean.gap, ci: s.lean.ci, holds: !!s.lean.holds, paid: s.lean.paid, paidCi: s.lean.paidCi } : null })).sort((a, b) => b.n - a.n);
  const held = stats.filter((s) => s.lean?.holds), settled = sum(stats, (s) => s.n), g = (K.gaps || []).filter((x) => x.n);
  const big = g.filter((x) => /^(5-10|10\+)$/.test(x.band)), bn = sum(big, (x) => x.n), promised = bn ? sum(big, (x) => x.promised * x.n) / bn : null, paid = bn ? sum(big, (x) => x.paid * x.n) / bn : null;
  return {
    games: K.games, from: K.from, to: K.to, settled, stats, calibration: (K.calibration || []).filter((c) => c.n >= 30), gaps: g, vsBooks: K.vsBooks || null,
    headline: `${n0(settled)} settled props from ${n0(K.games)} games. ${held.length ? `${held.length} of ${stats.length} stat types leaned one way hard enough to pass every check: ${held.map((s) => `${s.stat.toLowerCase()} (${s.lean.side})`).join(', ')}.` : `None of the ${stats.length} stat types leaned one way hard enough to pass every check.`}`,
    warning: promised != null ? `Prices that looked 5% or more better than my fair price promised ${sg(100 * promised)}% and paid ${sg(100 * paid)}%. A big gap on a prop is usually news the books have and the curve does not.` : null,
  };
}

/* ---------- the report and its routes ---------- */
const HOW = {
  nfl: ['Team ratings are rebuilt game by game, so each game is rated on earlier games only.', 'Each season is scored with weights fitted on the seasons before it.', 'Closing lines are the nflverse consensus close.', 'The ratings use the quarterback who actually started. Before kickoff the site uses the expected starter, so a late change makes the live number a little worse than this record.'],
  ncaaf: ['Team ratings are rebuilt game by game, so each game is rated on earlier games only.', 'Each season is scored with weights fitted on the seasons before it.', 'Closing lines are the middle closing number across the books on record. Games between two top-division teams only.'],
  nhl: ['The win chance is the formula the site posts, from each team\'s goal difference this season before the game.', 'The goalie adjustment is left out: history does not say who was confirmed in goal before each game.', 'Shootout winners come from the league\'s own schedule, because the game logs record those games as ties.', 'The closing price is the no-margin closing moneyline. Totals and puck lines use weights fitted on earlier seasons and are graded on this season only.'],
};
export function createPerformance({ ui, ownerPath = '', engines, root, dataDir = process.env.DATA_DIR || path.join(root, 'data'), log = () => {} }) {
  // Who won each shootout, from the league schedule (one call per week of games, kept on disk).
  const soFile = path.join(dataDir, 'nhl-shootouts.json'), so = new Map(); let soBusy = false, soTried = 0;
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(soFile, 'utf8')))) so.set(k, v == null ? null : !!v); } catch { /* first run */ }
  async function loadShootouts(rows) {
    const need = rows.filter((r) => r.final && r.dif === 0 && !so.has(soKey(r))); if (!need.length || soBusy || Date.now() - soTried < 10 * 60e3) return;
    soBusy = true; soTried = Date.now(); let got = 0; const al = (a) => (a === 'ARI' ? 'UTA' : a);   // the game logs file the Coyotes' games under Utah
    try {
      for (const r of need) {
        if (so.has(soKey(r))) continue;
        const res = await fetchJson(`https://api-web.nhle.com/v1/schedule/${day(r.date)}`, { timeoutMs: 15_000 }); if (!res.ok) throw res.error;
        for (const d of res.json?.gameWeek || []) for (const g of d.games || []) if (g.gameOutcome?.lastPeriodType === 'SO' && g.homeTeam?.score !== g.awayTeam?.score) { so.set(`${d.date}|${al(g.homeTeam.abbrev)}|${al(g.awayTeam.abbrev)}`, g.homeTeam.score > g.awayTeam.score); got++; }
        if (!so.has(soKey(r))) so.set(soKey(r), null);
        await new Promise((ok) => setTimeout(ok, 120));   // the schedule does not list it as a shootout: stop asking
      }
    } catch (e) { log(`performance: shootout results: ${e?.message || e}`); }
    soBusy = false; soTried = got ? 0 : soTried;
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(soFile, JSON.stringify(Object.fromEntries(so))); } catch (e) { log(`performance: ${e.message}`); }
  }
  let K = {}; try { K = JSON.parse(fs.readFileSync(path.join(root, 'lib/propcurves.json'), 'utf8')); } catch { /* no props record */ }
  const cache = new Map();
  function report(sport) {
    const label = SPORTS[sport], props = propsRecord(K[label]), base = { sport, label, props, at: Date.now() };
    if (sport === 'mlb') return { ...base, status: 'NONE', why: 'My model does not cover baseball yet, so there are no game numbers to grade. The player props record is below.' };
    const L = engines[sport]?.history?.();
    if (!L?.rows?.length) return { ...base, status: 'LOADING', why: 'My model\'s history is still loading. It takes a minute or two after a restart.' };
    if (sport === 'nhl') loadShootouts(L.rows);
    const key = `${L.built}|${L.rows.length}|${sport === 'nhl' ? so.size : 0}`, hit = cache.get(sport); if (hit?.key === key) return { ...hit.body, props, at: Date.now() };
    let P, view, cur, goalsNote = null;
    if (FB[sport]) { P = footballPreds(L.rows, FB[sport]); view = (X, own) => footballView(X, FB[sport], !own); }
    else { P = hockeyPreds(L.rows, so); view = (X, own) => hockeyView(X, own && L.goals && L.fitThrough != null && L.fitThrough < cur ? L.goals : null, !own); }
    if (!P.length) return { ...base, status: 'LOADING', why: 'No finished games are on record yet.' };
    cur = Math.max(...P.map((q) => q.season)); const first = Math.min(...P.map((q) => q.season));
    const body = { ...base, status: 'OK', season: cur, seasons: [first, cur], builtAt: L.built, how: HOW[sport], views: { season: view(P.filter((q) => q.season === cur), true), all: first === cur ? null : view(P, false) }, goalsNote };
    cache.set(sport, { key, body }); return body;
  }
  const files = { 'performance.js': 'web/performance/performance.js', 'performance.css': 'web/performance/performance.css' };
  async function handle(req, res, ctx) {
    const p = ctx.url.pathname; let m;
    if (p === '/performance' || p === '/performance/') return redirect(res, '/performance/nfl'), true;
    if ((m = p.match(/^\/performance\/(nfl|ncaaf|nhl|mlb)\/?$/))) {
      const [page, ...ss] = await Promise.all([fsp.readFile(path.join(root, 'web/performance/index.html'), 'utf8'), ...Object.values(files).map((f) => fsp.stat(path.join(root, f)))]);
      const v = ss.map((x) => Math.round(x.mtimeMs).toString(36)).join('');
      return html(req, res, 200, ui.dress(page, 'performance', { sport: m[1], admin: ctx.owner && ownerPath ? `/owner-${ownerPath}` : '' }).replace(/(\/performance\/performance\.(?:js|css))"/g, `$1?v=${v}"`).replaceAll('__SPORT__', m[1]).replaceAll('__LABEL__', SPORTS[m[1]])), true;
    }
    if ((m = p.match(/^\/performance\/(performance\.js|performance\.css)$/))) { send(req, res, 200, await fsp.readFile(path.join(root, files[m[1]]), 'utf8'), m[1].endsWith('.js') ? MIME['.js'] : MIME['.css'], { 'Cache-Control': 'no-cache' }); return true; }
    if ((m = p.match(/^\/api\/performance\/([a-z]+)$/))) return SPORTS[m[1]] ? json(req, res, 200, report(m[1])) : notFound(req, res), true;
    return false;
  }
  return { handle, report };
}
