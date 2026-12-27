// Closing spread and final margin of past games, favorite's side. NFL: nflverse games.csv. NCAAF: ESPN closing lines
// (data/ncaaf-vas/odds.json) joined to final scores (schedule_*.csv). Both are files the VAS loaders already keep in the
// data directory; `withOdds` also returns the devigged two-way closing spread price for NFL (used only by the study).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fair } from './devig.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [h, ...b] = rows; return b.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
export async function loadSamples(sport, { dir = path.join(root, 'data'), withOdds = false } = {}) {
  const samples = [];
  if (sport === 'nfl') {
    for (const g of parseCsv(fs.readFileSync(path.join(dir, 'nfl-vas/games.csv'), 'utf8'))) {
      if (g.spread_line === '' || g.result === '') continue;
      const spread = Number(g.spread_line), result = Number(g.result);       // home line: positive = home favored by that much
      const s = Math.abs(spread), d = spread >= 0 ? result : -result;
      let anchor = null;
      if (withOdds && g.home_spread_odds && g.away_spread_odds && s > 0) {
        const homeFav = spread > 0, fo = Number(homeFav ? g.home_spread_odds : g.away_spread_odds), uo = Number(homeFav ? g.away_spread_odds : g.home_spread_odds);
        const f = Math.abs(fo) >= 100 && Math.abs(uo) >= 100 ? fair([fo, uo], 'shin') : null; if (f) anchor = f.p[0];
      }
      samples.push({ s, d, season: Number(g.season), anchor });
    }
  } else if (sport === 'ncaaf') {
    const odds = JSON.parse(fs.readFileSync(path.join(dir, 'ncaaf-vas/odds.json'), 'utf8'));
    for (const f of fs.readdirSync(path.join(dir, 'ncaaf-vas')).filter((x) => /^schedule_\d+\.csv$/.test(x))) {
      for (const g of parseCsv(fs.readFileSync(path.join(dir, 'ncaaf-vas', f), 'utf8'))) {
        const o = odds[g.game_id]; if (!o || o.close == null || g.home_score === '' || g.away_score === '') continue;
        const spread = Number(o.close), result = Number(g.home_score) - Number(g.away_score);
        samples.push({ s: Math.abs(spread), d: spread >= 0 ? result : -result, season: Number(g.season), anchor: null });
      }
    }
  }
  return { samples, anchors: samples.filter((x) => x.anchor != null).length };
}

// Closing total and final combined score of the same games, for the totals ladder.
export async function loadTotals(sport, { dir = path.join(root, 'data') } = {}) {
  const samples = [];
  if (sport === 'nfl') {
    for (const g of parseCsv(fs.readFileSync(path.join(dir, 'nfl-vas/games.csv'), 'utf8'))) {
      const s = Number(g.total_line), d = Number(g.total);
      if (g.total_line === '' || g.total === '' || !(s > 20) || !Number.isFinite(d)) continue;
      samples.push({ s, d, season: Number(g.season) });
    }
  } else if (sport === 'ncaaf') {
    const odds = JSON.parse(fs.readFileSync(path.join(dir, 'ncaaf-vas/odds.json'), 'utf8'));
    for (const f of fs.readdirSync(path.join(dir, 'ncaaf-vas')).filter((x) => /^schedule_\d+\.csv$/.test(x))) {
      for (const g of parseCsv(fs.readFileSync(path.join(dir, 'ncaaf-vas', f), 'utf8'))) {
        const o = odds[g.game_id]; if (!o || !(Number(o.closeTotal) > 20) || g.home_score === '' || g.away_score === '') continue;   // ESPN writes 0 when it has no total
        samples.push({ s: Number(o.closeTotal), d: Number(g.home_score) + Number(g.away_score), season: Number(g.season) });
      }
    }
  }
  return { samples };
}

// The committed snapshot (tools/build-margins.mjs): what the server uses at runtime.
export function loadSnapshot(sport, kind = 'margins') {
  const j = JSON.parse(fs.readFileSync(path.join(root, `lib/catalog/${kind}-${sport}.json`), 'utf8'));
  return { meta: { sport, built: j.built, n: j.n, seasons: j.seasons }, samples: j.s.map((s, i) => ({ s, d: j.d[i] })) };
}
