// Downloads settled games with every book's opening and closing price and the real result, from SportsGameOdds, for
// tools/props-study.mjs. One line per game in data/odds-history/<LEAGUE>.jsonl; run again to add new games only.
//   railway-env node tools/fetch-odds-history.mjs NFL 2026-08-01 2026-12-27
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [league, from, to] = process.argv.slice(2);
const KEY = process.env.SPORTSGAMEODDS_API_KEY;
if (!league || !from || !to || !KEY) { console.error('usage: railway-env node tools/fetch-odds-history.mjs LEAGUE FROM TO'); process.exit(1); }
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'odds-history'); mkdirSync(dir, { recursive: true });
const file = join(dir, `${league}.jsonl`);
const have = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => l.slice(7, l.indexOf('"', 7))) : []);
const GAP = Number(process.env.GAP_MS) || 8000;   // about 8 calls a minute: the live site shares this key
const num = (x) => (x == null || x === '' ? null : Number(x));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pack(e) {
  const odds = {};
  for (const [id, o] of Object.entries(e.odds || {})) {
    if (o.score == null) continue;
    const b = {};
    for (const [bk, q] of Object.entries(o.byBookmaker || {})) {
      if (q.closeOdds == null && q.openOdds == null) continue;
      b[bk] = [num(q.openOdds), num(q.openSpread ?? q.openOverUnder), num(q.closeOdds), num(q.closeSpread ?? q.closeOverUnder)];
    }
    if (Object.keys(b).length) odds[id] = [num(o.score), b];
  }
  return { id: e.eventID, start: e.status?.startsAt, away: e.teams?.away?.names?.short, home: e.teams?.home?.names?.short,
    played: Object.entries(e.results?.game || {}).filter(([id, r]) => id !== 'home' && id !== 'away' && r.played !== 0).map(([id]) => id), odds };   // a prop on a player who sat out is void, not lost
}

let cursor = null, n = 0, added = 0;
do {
  const q = new URLSearchParams({ leagueID: league, startsAfter: `${from}T00:00:00Z`, startsBefore: `${to}T23:59:59Z`, finalized: 'true', includeOpenCloseOdds: 'true', limit: '10' });
  if (cursor) q.set('cursor', cursor);
  const t0 = Date.now(); let r = null, j = null;
  try { r = await fetch(`https://api.sportsgameodds.com/v2/events/?${q}`, { headers: { 'x-api-key': KEY } }); j = await r.json(); } catch (e) { console.log('retry', e.message); await sleep(15_000); continue; }
  if (r.status === 404) break;
  if (!r.ok) { console.log('status', r.status); await sleep(60_000); continue; }
  for (const e of j.data || []) { n++; if (have.has(e.eventID)) continue; const p = pack(e); if (Object.keys(p.odds).length) { appendFileSync(file, `${JSON.stringify(p)}\n`); have.add(e.eventID); added++; } }
  cursor = j.nextCursor || null;
  if (n % 50 === 0) console.log(league, n, 'read', added, 'added', j.data?.at(-1)?.status?.startsAt);
  await sleep(Math.max(0, GAP - (Date.now() - t0)));
} while (cursor);
console.log(league, 'done', n, added);
