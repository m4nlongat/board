// Own NHL expected-goals engine. MoneyPuck answers every server with a Cloudflare challenge (403), so this rebuilds the
// two things the NHL model took from it, using only the league's public API (api-web.nhle.com):
//   1. team game logs  { gid, season, date, team, opp, home, gf, ga, xgf, xga, sf, sa, toi, xg5 }   (what teamLogs() read)
//   2. goalie seasons  { [playerId]: { name, team, gp, sog, gsax, gsax100 } }                        (what moneypuckGoalies() read)
// Shots come from each game's play-by-play (coordinates, shot type, strength, goalie in net). A logistic model is fitted
// on every cached shot (goal vs. no goal), then summed per team-game and per goalie. Games are cached on disk, newest first.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const API = 'https://api-web.nhle.com/v1';
const TEAMS = ['ANA', 'ARI', 'BOS', 'BUF', 'CGY', 'CAR', 'CHI', 'COL', 'CBJ', 'DAL', 'DET', 'EDM', 'FLA', 'LAK', 'MIN', 'MTL', 'NSH', 'NJD', 'NYI', 'NYR', 'OTT', 'PHI', 'PIT', 'SJS', 'SEA', 'STL', 'TBL', 'TOR', 'UTA', 'VAN', 'VGK', 'WSH', 'WPG'];
const FRANCHISE = { ARI: 'UTA' };            // Arizona became Utah: keep one team history for the model
const TYPES = ['slap', 'snap', 'backhand', 'tip-in', 'deflected', 'wrap-around'];   // wrist is the baseline
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clock = (s) => { const m = /^(\d+):(\d+)$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };

async function getJson(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 TheBoard/2.0', Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`${url} -> ${r.status}`);
      return await r.json();
    } catch (e) { err = e; await sleep(500 * (i + 1)); }
  }
  throw err;
}

/* ---------- play-by-play -> a compact record of one game ---------- */
export function slimGame(j) {
  const hid = j.homeTeam?.id, aid = j.awayTeam?.id; if (!hid || !aid) return null;
  const goalies = {}; for (const r of j.rosterSpots || []) if (r.positionCode === 'G') goalies[r.playerId] = { name: `${r.firstName?.default || ''} ${r.lastName?.default || ''}`.trim(), team: r.teamId === hid ? j.homeTeam.abbrev : j.awayTeam.abbrev };
  const plays = [...(j.plays || [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const shots = []; let toi = 0, prev = null, lastShot = { h: null, a: null };
  for (const p of plays) {
    const pd = p.periodDescriptor || {}; if (pd.periodType === 'SO') continue;
    const t = (Number(pd.number || 1) - 1) * 1200 + clock(p.timeInPeriod); if (t > toi) toi = t;
    const d = p.details || {}, type = p.typeDescKey;
    const isShot = type === 'goal' || type === 'shot-on-goal' || type === 'missed-shot';
    if (isShot && d.xCoord != null && d.yCoord != null && d.eventOwnerTeamId != null && /^\d{4}$/.test(String(p.situationCode))) {
      const home = d.eventOwnerTeamId === hid, side = home ? 'h' : 'a';
      const attackSign = home ? (p.homeTeamDefendingSide === 'right' ? -1 : 1) : (p.homeTeamDefendingSide === 'right' ? 1 : -1);
      const dx = attackSign * 89 - d.xCoord, dist = Math.hypot(dx, d.yCoord), angle = Math.atan2(Math.abs(d.yCoord), dx) * 180 / Math.PI;
      const sc = String(p.situationCode);   // away goalie, away skaters, home skaters, home goalie
      const own = Number(home ? sc[2] : sc[1]), opp = Number(home ? sc[1] : sc[2]), oppGoalie = Number(home ? sc[0] : sc[3]);
      const reb = lastShot[side] != null && t - lastShot[side] <= 3 && t >= lastShot[side] ? 1 : 0;
      const rush = prev && prev.zone && prev.zone !== 'O' && t - prev.t <= 4 && d.zoneCode === 'O' ? 1 : 0;
      shots.push({ t, s: side, r: type === 'goal' ? 'G' : type === 'shot-on-goal' ? 'S' : 'M', d: Math.round(dist * 10) / 10, a: Math.round(angle * 10) / 10, ty: d.shotType || 'wrist', own, opp, en: oppGoalie ? 0 : 1, reb, rush, sh: d.shootingPlayerId || d.scoringPlayerId || null, g: d.goalieInNetId || null });
      if (type !== 'goal') lastShot[side] = t; else lastShot[side] = null;
    }
    if (d.zoneCode) prev = { t, zone: d.zoneCode };
  }
  const iso = String(j.gameDate || '').replace(/-/g, '');
  return { id: j.id, season: Number(String(j.season).slice(0, 4)), date: iso, home: FRANCHISE[j.homeTeam.abbrev] || j.homeTeam.abbrev, away: FRANCHISE[j.awayTeam.abbrev] || j.awayTeam.abbrev, toi: Math.max(3600, toi), goalies, shots };
}

/* ---------- logistic regression (Newton / IRLS with an L2 pull) ---------- */
const NF = 12 + TYPES.length;
export function features(s) {
  const d = s.d / 50, a = s.a / 90, f = new Array(NF).fill(0);
  f[0] = 1; f[1] = d; f[2] = d * d; f[3] = a; f[4] = a * a; f[5] = d * a; f[6] = Math.log(s.d + 3);
  f[7] = s.reb; f[8] = s.rush; f[9] = s.own > s.opp ? 1 : 0; f[10] = s.own < s.opp ? 1 : 0; f[11] = s.own === s.opp && s.own < 5 ? 1 : 0;
  const k = TYPES.indexOf(s.ty); if (k >= 0) f[12 + k] = 1;
  return f;
}
function solve(A, b) {                         // Gaussian elimination with partial pivoting, in place
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    const p = A[i][i] || 1e-12;
    for (let r = i + 1; r < n; r++) { const q = A[r][i] / p; if (!q) continue; for (let c = i; c < n; c++) A[r][c] -= q * A[i][c]; b[r] -= q * b[i]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let v = b[i]; for (let c = i + 1; c < n; c++) v -= A[i][c] * x[c]; x[i] = v / (A[i][i] || 1e-12); }
  return x;
}
export function fitLogistic(X, y, { l2 = 1, iters = 12 } = {}) {
  const n = X.length, w = new Array(NF).fill(0);
  if (!n) return w;
  w[0] = Math.log((y.reduce((a, b) => a + b, 0) + 1) / (n - y.reduce((a, b) => a + b, 0) + 1));
  for (let it = 0; it < iters; it++) {
    const H = Array.from({ length: NF }, () => new Array(NF).fill(0)), g = new Array(NF).fill(0);
    for (let i = 0; i < n; i++) {
      const x = X[i]; let z = 0; for (let k = 0; k < NF; k++) z += w[k] * x[k];
      const p = 1 / (1 + Math.exp(-z)), r = p * (1 - p) + 1e-9, e = p - y[i];
      for (let k = 0; k < NF; k++) { const xk = x[k]; if (!xk) continue; g[k] += e * xk; for (let c = k; c < NF; c++) H[k][c] += r * xk * x[c]; }
    }
    for (let k = 0; k < NF; k++) { for (let c = 0; c < k; c++) H[k][c] = H[c][k]; if (k) { H[k][k] += l2; g[k] += l2 * w[k]; } }
    const step = solve(H, g); let big = 0;
    for (let k = 0; k < NF; k++) { w[k] -= step[k]; big = Math.max(big, Math.abs(step[k])); }
    if (big < 1e-5) break;
  }
  return w;
}
export const predict = (w, f) => { let z = 0; for (let k = 0; k < NF; k++) z += w[k] * f[k]; return 1 / (1 + Math.exp(-z)); };

/* ---------- the engine ---------- */
export function createXg({ dir, log = () => {}, now = () => Date.now(), concurrency = 6 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const games = new Map();                     // id -> slim game
  const status = { have: 0, total: 0, syncing: false, lastError: null, lastSyncAt: null, fit: null };
  let model = null, modelAt = 0, modelN = 0, loaded = false, syncing = null;
  const file = (id) => path.join(dir, `g_${id}.json`);

  async function loadDisk() {
    if (loaded) return; loaded = true;
    for (const f of await fsp.readdir(dir).catch(() => [])) {
      if (!/^g_\d+\.json$/.test(f)) continue;
      try { const g = JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8')); games.set(g.id, g); } catch {}
    }
    status.have = games.size;
  }
  const seasonOf = (d = new Date(now())) => (d.getUTCMonth() >= 8 ? d.getUTCFullYear() : d.getUTCFullYear() - 1);

  async function listFinished(season) {         // finished regular-season games of one season, newest first
    const seen = new Map();
    for (let i = 0; i < TEAMS.length; i += 6) {
      await Promise.all(TEAMS.slice(i, i + 6).map(async (t) => {
        try {
          const j = await getJson(`${API}/club-schedule-season/${t}/${season}${season + 1}`);
          for (const g of j?.games || []) if (g.gameType === 2 && ['OFF', 'FINAL'].includes(g.gameState)) seen.set(g.id, g.gameDate);
        } catch (e) { status.lastError = e.message; }
      }));
    }
    return [...seen.entries()].sort((a, b) => String(b[1]).localeCompare(String(a[1]))).map(([id]) => id);
  }

  // Fetch whatever finished games from minSeason on are not cached yet, newest first. Safe to call repeatedly.
  function sync({ minSeason = seasonOf() - 2 } = {}) {
    if (syncing) return syncing;
    syncing = (async () => {
      await loadDisk(); status.syncing = true;
      try {
        const queue = [];
        for (let s = seasonOf(); s >= minSeason; s--) for (const id of await listFinished(s)) if (!games.has(id)) queue.push(id);
        status.total = games.size + queue.length;
        let next = 0;
        const worker = async () => {
          while (next < queue.length) {
            const id = queue[next++];
            try {
              const j = await getJson(`${API}/gamecenter/${id}/play-by-play`); const g = j && slimGame(j);
              if (g && g.shots.length) { games.set(id, g); status.have = games.size; await fsp.writeFile(file(id), JSON.stringify(g)); }
            } catch (e) { status.lastError = e.message; }
            await sleep(60);
          }
        };
        await Promise.all(Array.from({ length: concurrency }, worker));
        status.lastSyncAt = new Date(now()).toISOString();
        log(`nhl-xg: ${games.size} games cached`);
      } finally { status.syncing = false; syncing = null; }
    })();
    return syncing;
  }

  function fit() {
    if (model && games.size - modelN < Math.max(40, modelN * 0.05)) return model;
    const XA = [], yA = [], XG = [], yG = [];
    for (const g of games.values()) for (const s of g.shots) {
      if (s.en) continue;
      const f = features(s); XA.push(f); yA.push(s.r === 'G' ? 1 : 0);
      if (s.r !== 'M') { XG.push(f); yG.push(s.r === 'G' ? 1 : 0); }
    }
    const wAtt = fitLogistic(XA, yA), wOn = fitLogistic(XG, yG);
    // empty-net goals are close to a coin flip once the net is open; learn the rate from the data
    let enG = 0, enN = 0; for (const g of games.values()) for (const s of g.shots) if (s.en && s.r !== 'M') { enN++; if (s.r === 'G') enG++; }
    const enRate = enN ? Math.min(0.9, Math.max(0.3, enG / enN)) : 0.6;
    // sanity: log loss against the base rate, so a broken fit is visible in /health
    let ll = 0, ll0 = 0; const base = yA.reduce((a, b) => a + b, 0) / (yA.length || 1);
    for (let i = 0; i < XA.length; i++) { const p = Math.min(1 - 1e-6, Math.max(1e-6, predict(wAtt, XA[i]))); ll -= yA[i] ? Math.log(p) : Math.log(1 - p); ll0 -= yA[i] ? Math.log(base) : Math.log(1 - base); }
    model = { wAtt, wOn, enRate }; modelN = games.size; modelAt = now();
    status.fit = { games: games.size, attempts: XA.length, goalRate: Math.round(base * 1e4) / 1e4, logLoss: Math.round((ll / (XA.length || 1)) * 1e4) / 1e4, baseLogLoss: Math.round((ll0 / (XA.length || 1)) * 1e4) / 1e4, at: new Date(modelAt).toISOString() };
    return model;
  }
  const xgAttempt = (m, s) => (s.en ? m.enRate * (s.r === 'M' ? 0.35 : 1) : predict(m.wAtt, features(s)));

  // Team game logs in the shape the MoneyPuck CSV loader produced.
  function teamLogs({ minSeason = 2021 } = {}) {
    const m = fit(), out = [];
    for (const g of games.values()) {
      if (g.season < minSeason) continue;
      const side = { h: { gf: 0, sf: 0, xg: 0, xg5: 0 }, a: { gf: 0, sf: 0, xg: 0, xg5: 0 } };
      for (const s of g.shots) {
        const x = xgAttempt(m, s), o = side[s.s]; o.xg += x; if (s.r !== 'M') o.sf++; if (s.r === 'G') o.gf++;
        if (s.own === 5 && s.opp === 5 && !s.en) o.xg5 += x;
      }
      const share = (a, b) => (a + b > 0 ? a / (a + b) : 0.5);
      for (const [k, team, opp, home] of [['h', g.home, g.away, true], ['a', g.away, g.home, false]]) {
        const me = side[k], them = side[k === 'h' ? 'a' : 'h'];
        out.push({ gid: String(g.id), season: g.season, date: g.date, team, opp, home, gf: me.gf, ga: them.gf, xgf: round(me.xg, 3), xga: round(them.xg, 3), sf: me.sf, sa: them.sf, toi: g.toi, xg5: round(share(me.xg5, them.xg5), 4) });
      }
    }
    return out;
  }

  // Goalie season totals: expected goals on shots on goal faced vs goals allowed, per 100 shots (what MoneyPuck calls GSAx).
  const goalieMemo = new Map();
  function goalies(season) {
    const key = `${season}:${games.size}`, hit = goalieMemo.get(key); if (hit) return hit;
    for (const k of goalieMemo.keys()) if (k.startsWith(`${season}:`)) goalieMemo.delete(k);
    const m = fit(), by = {}, gp = {};
    for (const g of games.values()) {
      if (g.season !== Number(season)) continue;
      for (const s of g.shots) {
        if (s.r === 'M' || s.en || !s.g) continue;
        const o = (by[s.g] ||= { name: g.goalies[s.g]?.name || '', team: g.goalies[s.g]?.team || '', sog: 0, xg: 0, ga: 0 });
        o.sog++; o.xg += predict(m.wOn, features(s)); if (s.r === 'G') o.ga++;
        (gp[s.g] ||= new Set()).add(g.id);
      }
    }
    const out = {};
    for (const [id, o] of Object.entries(by)) out[id] = { name: o.name, team: o.team, gp: gp[id].size, sog: o.sog, gsax: round(o.xg - o.ga, 2), gsax100: o.sog > 0 ? round(((o.xg - o.ga) / o.sog) * 100, 2) : null };
    goalieMemo.set(key, out);
    return out;
  }
  const round = (v, d) => { const p = 10 ** d; return Math.round(v * p) / p; };
  return { sync, teamLogs, goalies, fit, status, games, loadDisk };
}
