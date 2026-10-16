// NFL VAS loader: nflverse schedule (games.csv), play-by-play per season (aggregated per game-team at load time,
// garbage time excluded), and ESPN's opening lines for the stage-2 fit. Everything is cached under <dir>.
// Mirrors docs/research-nfl.md "Loader": past seasons are fetched once; the current season refreshes every 12 h.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { Readable } from 'node:stream';

const GAMES_URL = 'https://github.com/nflverse/nfldata/raw/master/data/games.csv';
const PBP_URL = (s) => `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${s}.csv.gz`;
const ESPN_ODDS = (id) => `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${id}/competitions/${id}/odds?limit=100`;
const WP_LO = 0.05, WP_HI = 0.95;           // garbage time excluded, as in prep.py
const CURRENT_TTL = 12 * 3600e3, RETRY_MS = 3600e3;

// games.csv keeps STL/SD/OAK; pbp uses LA/LAC/LV for every season.
const FRANCHISE = { STL: 'LA', SD: 'LAC', OAK: 'LV' };
const team = (t) => FRANCHISE[t] || t;

export function parseCsvLine(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
export const num = (v) => (v === '' || v === 'NA' || v == null ? null : Number(v));

export function createLoader({ dir, log = () => {}, now = () => Date.now() }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (n) => path.join(dir, n);
  const status = { sources: {}, lastRefresh: null, lastError: null };

  async function download(url, dest, { ttl = Infinity } = {}) {
    try { const st = await fsp.stat(dest); if (now() - st.mtimeMs < ttl) return false; } catch {}
    const meta = status.sources[path.basename(dest)] ||= {};
    if (meta.lastFailAt && now() - meta.lastFailAt < RETRY_MS) throw new Error('recent failure, retry later');
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(180_000) });
    if (!r.ok) { meta.lastFailAt = now(); throw new Error(`${url} -> ${r.status}`); }
    const buf = Buffer.from(await r.arrayBuffer());
    await fsp.writeFile(dest + '.tmp', buf); await fsp.rename(dest + '.tmp', dest);
    Object.assign(meta, { url, fetchedAt: new Date(now()).toISOString(), bytes: buf.length, lastFailAt: null });
    return true;
  }

  /* ---------- schedule ---------- */
  // Row: { id, season, type, week, date, time, home, away, hs, as, result (home-away), total, neutral, roof, div, hrest, arest,
  //        spreadClose (home-favoured positive, nflverse consensus), totalClose, hqb, aqb, espn, final }
  async function games({ refresh = true } = {}) {
    const dest = file('games.csv');
    if (refresh) await download(GAMES_URL, dest, { ttl: CURRENT_TTL }).catch((e) => { status.lastError = e.message; log('games.csv', e.message); });
    const text = await fsp.readFile(dest, 'utf8');
    const lines = text.split('\n'); const head = parseCsvLine(lines[0]); const ix = Object.fromEntries(head.map((h, i) => [h, i]));
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i]) continue; const c = parseCsvLine(lines[i]); const g = (k) => c[ix[k]];
      const hs = num(g('home_score')), as = num(g('away_score'));
      rows.push({ id: g('game_id'), season: Number(g('season')), type: g('game_type'), week: Number(g('week')), date: g('gameday'), time: g('gametime'), weekday: g('weekday'),
        home: team(g('home_team')), away: team(g('away_team')), hs, as, result: hs != null && as != null ? hs - as : null, total: hs != null && as != null ? hs + as : null, final: hs != null && as != null,
        neutral: g('location') === 'Neutral', roof: g('roof') || '', div: g('div_game') === '1', hrest: num(g('home_rest')), arest: num(g('away_rest')),
        spreadClose: num(g('spread_line')), totalClose: num(g('total_line')), hqb: g('home_qb_id') || null, aqb: g('away_qb_id') || null, hqbName: g('home_qb_name') || '', aqbName: g('away_qb_name') || '', espn: g('espn') || null, stadium: g('stadium') || '' });
    }
    status.sources['games.csv'] = { ...(status.sources['games.csv'] || {}), rows: rows.length };
    return rows;
  }

  /* ---------- play-by-play, aggregated per game-team ---------- */
  // Aggregate: { gid, team, opp, home, db (dropbacks), pepa (pass EPA sum), ru (rushes), repa, plays, succ, st (ST plays), stepa,
  //              qbs: { [passerId]: { name, db, epa } }, ptsFor, ptsAgainst }
  async function pbpSeason(season, { current = false } = {}) {
    const raw = file(`pbp_${season}.csv.gz`), cache = file(`agg_${season}.json`);
    let fresh = false;
    try { fresh = await download(PBP_URL(season), raw, { ttl: current ? CURRENT_TTL : Infinity }); } catch (e) { status.lastError = e.message; log(`pbp ${season}`, e.message); }
    if (!fresh) { try { const j = JSON.parse(await fsp.readFile(cache, 'utf8')); if (j.version === 2) return j.rows; } catch {} }
    if (!fs.existsSync(raw)) return [];
    const t0 = now(); const agg = new Map(); let rows = 0;
    const rl = readline.createInterface({ input: fs.createReadStream(raw).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    let ix = null;
    for await (const line of rl) {
      if (!ix) { ix = Object.fromEntries(parseCsvLine(line).map((h, i) => [h, i])); continue; }
      if (!line) continue; const c = parseCsvLine(line); const g = (k) => c[ix[k]];
      if (g('season_type') !== 'REG' && g('season_type') !== 'POST') continue;
      const pos = g('posteam'), def = g('defteam'); if (!pos || !def) continue;
      const wp = num(g('vegas_wp')) ?? num(g('wp')); if (wp != null && (wp < WP_LO || wp > WP_HI)) continue;
      const epa = num(g('epa')); if (epa == null) continue;
      const gid = g('game_id'); const key = gid + '|' + pos;
      let a = agg.get(key); if (!a) { a = { gid, team: pos, opp: def, home: g('home_team') === pos, db: 0, pepa: 0, ru: 0, repa: 0, plays: 0, succ: 0, st: 0, stepa: 0, qbs: {} }; agg.set(key, a); }
      const isPass = g('pass') === '1', isRush = g('rush') === '1', isSt = g('special') === '1' || g('special_teams_play') === '1';
      if (isSt) { a.st++; a.stepa += epa; rows++; continue; }
      if (!isPass && !isRush) continue;
      a.plays++; a.succ += num(g('success')) || 0; rows++;
      if (isPass || g('qb_dropback') === '1') { a.db++; a.pepa += epa; const pid = g('passer_player_id'); if (pid) { const q = (a.qbs[pid] ||= { name: g('passer_player_name') || '', db: 0, epa: 0 }); q.db++; q.epa += epa; } }
      else { a.ru++; a.repa += epa; }
    }
    const out = [...agg.values()];
    await fsp.writeFile(cache, JSON.stringify({ version: 2, season, builtAt: new Date(now()).toISOString(), rows: out }));
    status.sources[`pbp_${season}.csv.gz`] = { ...(status.sources[`pbp_${season}.csv.gz`] || {}), plays: rows, teamGames: out.length, parseMs: now() - t0 };
    return out;
  }

  /* ---------- ESPN openers (ESPN BET 2023-25, DraftKings 2026) for the stage-2 fit ---------- */
  async function opens(gameRows, { max = 400, concurrency = 6 } = {}) {
    const dest = file('opens.json'); let store = {};
    try { store = JSON.parse(await fsp.readFile(dest, 'utf8')); } catch {}
    const todo = gameRows.filter((g) => g.espn && g.final && !(g.id in store)).slice(0, max);
    let i = 0; const worker = async () => { while (i < todo.length) { const g = todo[i++]; try { store[g.id] = await espnOpen(g.espn); } catch (e) { store[g.id] = null; } } };
    await Promise.all(Array.from({ length: concurrency }, worker));
    if (todo.length) await fsp.writeFile(dest, JSON.stringify(store));
    return store;
  }
  async function espnOpen(eventId) {
    const r = await fetch(ESPN_ODDS(eventId), { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error('espn ' + r.status);
    const d = await r.json(); const am = (x) => { const v = Number(String(x?.american ?? x?.alternateDisplayValue ?? '').replace('EVEN', '100')); return Number.isFinite(v) ? v : null; };
    for (const it of d.items || []) {
      if (/live/i.test(it.provider?.name || '')) continue;
      const ho = it.homeTeamOdds?.open, oo = it.open;
      const homeLine = am(ho?.pointSpread);                       // ESPN: the home side's number (negative = home favoured)
      const total = Number(oo?.total?.alternateDisplayValue ?? oo?.total?.american ?? NaN);
      const totalOk = Number.isFinite(total) && total > 20 && total < 80 ? total : null;
      const spreadOk = homeLine != null && Math.abs(homeLine) < 30 ? -homeLine : null;   // nflverse convention: home-favoured positive
      if (spreadOk != null || totalOk != null) return { provider: it.provider?.name || '', spread: spreadOk, total: totalOk, spreadOdds: [am(ho?.spread), am(it.awayTeamOdds?.open?.spread)], totalOdds: [am(oo?.over), am(oo?.under)], closeSpread: num(it.spread), closeTotal: num(it.overUnder) };
    }
    return null;
  }

  return { games, pbpSeason, opens, status, dir };
}
