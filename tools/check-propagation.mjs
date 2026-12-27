// Follows a price change from SportsGameOdds to every page of every sport. A TEST: it starts its own copy of the server on port 8099
// with a throwaway data folder and a stand-in SportsGameOdds, and compares what each page shows with what the stand-in sent. Real
// schedules come from the running app (BASE, default localhost:8080); MLB uses the real 2027 opening day when today has no games.
// Never use it against a deployed server. Run: node tools/check-propagation.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const LEAGUE = { NFL: 'nfl', NCAAF: 'ncaaf', NHL: 'nhl', MLB: 'mlb' }, MLB_DAY = '2027-03-25', BOOKS = { williamhill: 'williamhill', draftkings: 'dk', brandnewbook: 'brandnewbook' };
const dec = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / -o), am = (d) => Math.round(d >= 2 ? (d - 1) * 100 : -100 / (d - 1));
// Steps 3 to 5 beat the no-fee price by enough to list on Edges.
const price = (base, step) => am(dec(base) * (1 + 0.012 * step));

if (process.env.CHECK_DIR) {   // inside the test server: answer SportsGameOdds, leave every other host alone
  const real = globalThis.fetch, dir = process.env.CHECK_DIR, seed = JSON.parse(fs.readFileSync(`${dir}/seed.json`)), today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  globalThis.fetch = async (url, o) => {
    const u = new URL(url.url || url);
    if (u.hostname === 'statsapi.mlb.com' && seed.mlbDay && u.searchParams.get('date') === today) { u.searchParams.set('date', seed.mlbDay); return real(u, o); }
    if (u.hostname !== 'api.sportsgameodds.com') return real(url, o);
    if (u.pathname.endsWith('/usage')) return Response.json({ data: { tier: 'test', rateLimits: { 'per-minute': { 'max-requests': 300 } } } });
    const step = Number(fs.readFileSync(`${dir}/step`, 'utf8')), sport = LEAGUE[u.searchParams.get('leagueID')], at = new Date().toISOString();
    return Response.json({ data: (seed.games[sport] || []).map((g) => {
      const by = (b, extra) => ({ byBookmaker: { ...Object.fromEntries(Object.keys(BOOKS).map((k) => [k, { odds: String(price(b, step)), lastUpdatedAt: at, ...extra }])), ...(sport === 'mlb' ? { pinnacle: { odds: String(b), lastUpdatedAt: at, ...extra } } : {}) } }), b = g.base;
      return { status: { startsAt: g.start }, teams: { home: { names: { long: g.home, short: g.homeAbbr } }, away: { names: { long: g.away, short: g.awayAbbr } } }, odds: {
        ...(b.ml && { 'points-home-game-ml-home': by(b.ml[0]), 'points-away-game-ml-away': by(b.ml[1]) }), ...(b.s && { 'points-home-game-sp-home': by(b.s[0], { spread: String(b.s[2]) }), 'points-away-game-sp-away': by(b.s[1], { spread: String(-b.s[2]) }) }), ...(b.t && { 'points-all-game-ou-over': by(b.t[0], { overUnder: String(b.t[2]) }), 'points-all-game-ou-under': by(b.t[1], { overUnder: String(b.t[2]) }) }) } };
    }) });
  };
} else {
  if (process.env.RAILWAY_DEPLOYMENT_ID) throw new Error('This is a local test; it does not run on a deployed server.');
  const SRC = process.env.BASE || 'http://localhost:8080', T = 'http://localhost:8099', get = async (u) => (await fetch(u)).json(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'propagation-')), seed = { games: {} };
  for (const s of ['nfl', 'ncaaf', 'nhl', 'mlb']) seed.games[s] = (await get(`${SRC}/api/board/${s}`)).games.filter((g) => g.state === 'pre').map((g) => {
    const p = (m, a, b) => { const q = g.markets[m]?.quotes?.pin; return q?.[a]?.odds != null && q?.[b]?.odds != null ? [q[a].odds, q[b].odds, q[a].line] : null; };
    return { id: String(g.id), home: g.home, away: g.away, homeAbbr: g.homeAbbr, awayAbbr: g.awayAbbr, start: g.start, base: { ml: p('ml', 'home', 'away'), s: p('s', 'home', 'away'), t: p('t', 'over', 'under') } }; }).filter((g) => g.base.ml || g.base.s || g.base.t);
  if (!seed.games.mlb.length) { seed.mlbDay = MLB_DAY; const j = await get(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${MLB_DAY}&hydrate=team`);
    seed.games.mlb = j.dates.flatMap((d) => d.games).map((g) => ({ id: String(g.gamePk), home: g.teams.home.team.name, away: g.teams.away.team.name, homeAbbr: g.teams.home.team.abbreviation, awayAbbr: g.teams.away.team.abbreviation, start: g.gameDate, base: { ml: [-118, 106], s: [150, -170, -1.5], t: [-108, -108, 8.5] } })); }
  fs.writeFileSync(`${dir}/seed.json`, JSON.stringify(seed)); fs.writeFileSync(`${dir}/step`, '3');
  const srv = spawn(process.execPath, ['--import', fileURLToPath(import.meta.url), 'server.js'], { cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), env: { ...process.env, CHECK_DIR: dir, PORT: '8099', DATA_DIR: `${dir}/data`, SPORTSGAMEODDS_API_KEY: 'test', SGO_SHARE: '1', RUNDOWN_API_KEY: '', UNABATED_API_KEY: '' }, stdio: ['ignore', fs.openSync(`${dir}/log`, 'w'), fs.openSync(`${dir}/log`, 'a')] });
  const live = {}, cols = {}, ctl = new AbortController(); let dropped = 0;
  const put = (s, id, books) => { const m = (live[s] ||= {}); if (m[id]?.williamhill && !books.williamhill) dropped++; m[id] = books; };
  const listen = async (s) => { const rd = (await fetch(`${T}/${s}/api/stream`, { signal: ctl.signal })).body.getReader(), d = new TextDecoder(); let b = ''; for (;;) { const { value, done } = await rd.read(); if (done) return; b += d.decode(value, { stream: true }); let i;
    while ((i = b.indexOf('\n\n')) >= 0) { const e = b.slice(0, i); b = b.slice(i + 2); const ev = e.match(/event: (\w+)/)?.[1]; if (!['snapshot', 'game', 'odds'].includes(ev)) continue; const j = JSON.parse(e.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join(''));
      if (ev === 'snapshot') { cols[s] = new Set((j.books || j.odds?.books || []).filter((x) => !x.idle).map((x) => x.key)); for (const g of j.week?.games || []) put(s, String(g.id), g.books); for (const o of Object.values(j.odds?.games || {})) put(s, String(o.pk), o.books); }
      else if (ev === 'game' && s !== 'mlb') put(s, String(j.id), j.books); else if (ev === 'odds') put(s, String(j.pk), j.books); } } };
  let failed = 0;
  const report = async (step) => { const edges = (await get(`${T}/api/opportunities`)).rows;
    for (const s of Object.keys(seed.games)) { const n = { odds: [0, 0], classic: [0, 0], edges: [0, 0], mybooks: [0, 0] }, miss = [], ours = new Set(Object.values(BOOKS));
      const tally = (page, want, got, what) => { n[page][1]++; if (Number(got) === want) n[page][0]++; else miss.push(`${page} ${what} want ${want} got ${got}`); };
      const want = (g, m, side) => price(g.base[m][side === 'home' || side === 'over' ? 0 : 1], step), board = (await get(`${T}/api/board/${s}`)).games, mine = s === 'nfl' || s === 'ncaaf' ? (await get(`${T}/api/mybooks/${s}`)).games : [];
      for (const g of seed.games[s]) { const bg = board.find((x) => String(x.id) === g.id);
        for (const m of ['ml', 's', 't']) if (g.base[m]) for (const side of m === 't' ? ['over', 'under'] : ['home', 'away']) for (const k of ours) { const tag = `${g.homeAbbr} ${m} ${side} ${k}`, L = live[s]?.[g.id]?.[k], I = (L?.integrity || L?.quote_meta)?.[m === 's' && s === 'mlb' ? 'rl' : m];
          tally('odds', want(g, m, side), bg?.markets?.[m]?.quotes?.[k]?.[side]?.odds, tag); tally('classic', want(g, m, side), I?.[side]?.american_odds, tag); }
        for (const r of edges.filter((r) => r.sport === s && String(r.gameId) === g.id && ours.has(r.book))) { const side = ['home', 'away', 'over', 'under'].find((x) => r.side === x || r.id.split(/[-:|]/).includes(x)), m = r.market === 'rl' ? 's' : r.market; if (g.base[m] && side) tally('edges', want(g, m, side), r.odds, `${g.homeAbbr} ${m} ${side} ${r.book}`); }
        const walk = (o) => { if (!o || typeof o !== 'object') return; if (ours.has(o.book) && o.team && o.odds != null && g.base.s) tally('mybooks', want(g, 's', o.team), o.odds, `${g.homeAbbr} s ${o.team} ${o.book}`); for (const v of Object.values(o)) walk(v); }; walk(mine.find((x) => String(x.id) === g.id)); }
      failed += miss.length; const empty = seed.games[s].length ? Object.keys(n).filter((k) => !n[k][1] && !(k === 'mybooks' && (s === 'nhl' || s === 'mlb'))) : []; failed += empty.length; if (empty.length) miss.push(`nothing to compare on ${empty}`);   // My Books covers football only
      const noCol = [...ours].filter((k) => !cols[s]?.has(k)); if (noCol.length) failed++;
      console.log(`change ${step} ${s.padEnd(5)} ${String(seed.games[s].length).padStart(2)} games  ${Object.entries(n).map(([k, [a, b]]) => `${k} ${a}/${b}`).join('  ')}${noCol.length ? `  NO COLUMN: ${noCol}` : ''}${miss.length ? `  MISS: ${miss.slice(0, 3).join('; ')}` : ''}`); } };
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${T}/health`); break; } catch { await wait(1000); } }
    await wait(70_000); for (const s of Object.keys(seed.games)) listen(s).catch(() => {}); await wait(12_000);
    for (const step of [3, 4, 5]) { fs.writeFileSync(`${dir}/step`, String(step)); await wait(25_000); await report(step); }
    if (dropped) { failed++; console.log(`a book vanished from a classic board ${dropped} times`); }
  } finally { ctl.abort(); srv.kill(); if (!process.env.KEEP) fs.rmSync(dir, { recursive: true, force: true }); else console.log(dir); }
  console.log(failed ? `FAILED: ${failed}` : 'every page of every sport matched the feed'); process.exit(failed ? 1 : 0);
}
