// Downloads settled games' player lines (who played for which team, and every counted stat) from SportsGameOdds, for the
// curve and correlation fits in tools/props-study.mjs. One line per game in data/odds-history/<LEAGUE>.box.jsonl.
//   railway-env node tools/fetch-box-scores.mjs NFL 2025-09-01 2026-12-27
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [league, from, to] = process.argv.slice(2);
const KEY = process.env.SPORTSGAMEODDS_API_KEY;
if (!league || !from || !to || !KEY) { console.error('usage: railway-env node tools/fetch-box-scores.mjs LEAGUE FROM TO'); process.exit(1); }
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'odds-history'); mkdirSync(dir, { recursive: true });
const file = join(dir, `${league}.box.jsonl`);
const have = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => l.slice(7, l.indexOf('"', 7))) : []);
const GAP = Number(process.env.GAP_MS) || 8000;   // about 8 calls a minute: the live site shares this key
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cursor = null, n = 0;
do {
  const q = new URLSearchParams({ leagueID: league, startsAfter: `${from}T00:00:00Z`, startsBefore: `${to}T23:59:59Z`, finalized: 'true', limit: '50', oddIDs: 'points-home-game-ml-home' });
  if (cursor) q.set('cursor', cursor);
  const t0 = Date.now(); let r, j;
  try { r = await fetch(`https://api.sportsgameodds.com/v2/events/?${q}`, { headers: { 'x-api-key': KEY } }); j = await r.json(); } catch (e) { console.log('retry', e.message); await sleep(15_000); continue; }
  if (r.status === 404) break;
  if (!r.ok) { console.log('status', r.status); await sleep(60_000); continue; }
  for (const e of j.data || []) {
    n++; if (have.has(e.eventID)) continue;
    const g = e.results?.game || {}, side = {};
    for (const [pid, p] of Object.entries(e.players || {})) side[pid] = p.teamID === e.teams.home.teamID ? 1 : p.teamID === e.teams.away.teamID ? 0 : -1;
    const box = {}; for (const [pid, s] of Object.entries(g)) if (pid !== 'home' && pid !== 'away' && s.played !== 0) box[pid] = s;
    if (!Object.keys(box).length) continue;
    appendFileSync(file, `${JSON.stringify({ id: e.eventID, start: e.status?.startsAt, score: [g.away?.points ?? null, g.home?.points ?? null], side, box })}\n`); have.add(e.eventID);
  }
  cursor = j.nextCursor || null; if (n % 100 === 0) console.log(league, n, j.data?.at(-1)?.status?.startsAt, `${Date.now() - t0}ms`);
  await sleep(Math.max(0, GAP - (Date.now() - t0)));
} while (cursor);
console.log(league, 'box done', n);
