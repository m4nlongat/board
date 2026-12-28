// The live record. Every half minute it notes the last number my model showed for each game that has not started,
// next to the market number at that moment. When the game starts the note is frozen; when it ends the result is added.
// Nothing here is rebuilt after the fact: it grades what the site really showed. Ledger file: DATA_DIR/posted_ledger.json.
const TICK_MS = 30_000, KEEP_MS = 500 * 86400e3, RESAVE_MS = 600_000;
const fin = Number.isFinite, r4 = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null), r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1), ll = (p, y) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p)));
const FOOTBALL = { nfl: 1, ncaaf: 1 };

// What the site is showing for one game right now, or null when my model has no number for it.
export function reading(sport, g) {
  if (sport === 'nhl') {
    const v = g.vas; if (!v || !(v.pHome > 0 && v.pHome < 1)) return null;
    return { model: v.model || null, p: r4(v.pHome), mp: r4(v.market?.prob), tot: r2(v.goals?.total) };
  }
  if (!FOOTBALL[sport]) return null;
  const m = g.model; if (!m || m.status !== 'OK') return null;
  const margin = fin(m.fairMargin) ? m.fairMargin : m.margin, total = fin(m.fairTotal) ? m.fairTotal : m.total;
  if (!fin(margin)) return null;
  return { model: m.model || null, m: r2(margin), t: r2(total), ms: fin(g.mkt?.s) ? -g.mkt.s : null, mt: fin(g.mkt?.t) ? g.mkt.t : null };   // ms: market's expected home margin
}

function sides(recs, mine, mkt, res) {   // my side of the market number, graded on the result
  let w = 0, l = 0, push = 0; const mm = [], cm = [];
  for (const r of recs) {
    const a = r[mine], c = r[mkt], y = res(r); if (!fin(a) || !fin(c) || !fin(y)) continue;
    mm.push(Math.abs(a - y)); cm.push(Math.abs(c - y));
    if (a === c) continue; if (y === c) { push++; continue; }
    if ((a > c) === (y > c)) w++; else l++;
  }
  return { n: mm.length, w, l, push, miss: mm.length ? mean(mm) : null, mktMiss: cm.length ? mean(cm) : null };
}

// Grades the settled records of one sport. Pure, so tests can feed it made-up records.
export function grade(sport, recs) {
  const all = recs.filter((r) => r.sport === sport), done = all.filter((r) => r.settledAt), lines = [];
  if (sport === 'nhl') {
    const W = done.filter((r) => r.homeWin != null && fin(r.p));
    if (W.length) {
      const hit = W.filter((r) => (r.p > 0.5) === !!r.homeWin).length, M = W.filter((r) => fin(r.mp));
      lines.push({ key: 'winner', label: 'Winners', value: `${hit} of ${W.length}`, note: M.length ? `Miss score ${mean(M.map((r) => ll(r.p, r.homeWin))).toFixed(3)} for my model, ${mean(M.map((r) => ll(r.mp, r.homeWin))).toFixed(3)} for the market price at the time (${M.length} games, lower is better).` : 'No market price was on the board for these games.' });
    }
    const T = done.filter((r) => fin(r.tot) && fin(r.goals));
    if (T.length) lines.push({ key: 'total', label: 'Total goals', value: `off by ${mean(T.map((r) => Math.abs(r.tot - r.goals))).toFixed(2)}`, note: `Average miss in goals over ${T.length} games. A shootout counts as one goal, as books settle it.` });
  } else {
    const y = (r) => (fin(r.hs) && fin(r.as) ? r.hs - r.as : null), yt = (r) => (fin(r.hs) && fin(r.as) ? r.hs + r.as : null);
    for (const [key, label, a, c, f] of [['spread', 'Spread', 'm', 'ms', y], ['total', 'Total', 't', 'mt', yt]]) {
      const s = sides(done, a, c, f); if (!s.n) continue;
      lines.push({ key, label, value: `${s.w}-${s.l}${s.push ? `-${s.push}` : ''}`, note: `My side of the market number at kickoff. Average miss ${s.miss.toFixed(2)} points for my model, ${s.mktMiss.toFixed(2)} for the market (${s.n} games).` });
    }
  }
  const since = all.length ? Math.min(...all.map((r) => r.firstAt || r.at || Infinity)) : null;
  return { since: fin(since) ? since : null, recorded: all.length, settled: done.length, waiting: all.length - done.length, lines };
}

export function createPosted({ engines, store, now = () => Date.now(), timer = true }) {
  const led = store.get('posted_ledger', { v: 1, games: {} }); led.games ||= {};
  function tick() {
    const t = now(); let dirty = false;
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.scan !== 'function') continue;
      let games = []; try { games = eng.scan() || []; } catch { continue; }
      for (const g of games) {
        const key = `${sport}-${g.id}`, rec = led.games[key], start = Date.parse(g.start);
        if (g.state === 'pre') {
          if (fin(start) && t > start) continue;   // past the start time: the note is frozen even if the feed is late
          const R = reading(sport, g); if (!R) continue;
          const same = rec && Object.keys(R).every((k) => rec[k] === R[k]);
          if (same && t - rec.at < RESAVE_MS) continue;
          led.games[key] = { sport, id: String(g.id), start: g.start || null, home: g.home, away: g.away, firstAt: rec?.firstAt || t, ...R, at: t }; dirty = true;
        } else if (g.state === 'post' && rec && !rec.settledAt && g.final && fin(g.final.home) && fin(g.final.away)) {
          rec.hs = g.final.home; rec.as = g.final.away; rec.settledAt = t; dirty = true;
          if (sport === 'nhl') { rec.goals = rec.hs + rec.as; rec.homeWin = rec.hs === rec.as ? null : rec.hs > rec.as ? 1 : 0; }
        }
      }
      // Hockey games that end after midnight Eastern drop off the day's board before they finish: settle those from history.
      if (sport === 'nhl') {
        const open = Object.values(led.games).filter((r) => r.sport === 'nhl' && !r.settledAt && t - Date.parse(r.start) > 5 * 3600e3);
        if (open.length) { const rows = eng.history?.()?.rows || []; for (const r of open) { const h = rows.find((x) => String(x.gid) === r.id && x.final); if (!h || !fin(h.tot)) continue; r.goals = h.tot; r.homeWin = h.y == null ? null : h.y; r.settledAt = t; r.via = 'history'; dirty = true; } }
      }
    }
    for (const [k, r] of Object.entries(led.games)) if (t - (r.at || 0) > KEEP_MS) { delete led.games[k]; dirty = true; }
    if (dirty) store.save('posted_ledger');
  }
  let iv = null; if (timer) { iv = setInterval(tick, TICK_MS); iv.unref?.(); setTimeout(tick, 6000).unref?.(); }
  return { tick, report: (sport) => grade(sport, Object.values(led.games)), close: () => clearInterval(iv) };
}
