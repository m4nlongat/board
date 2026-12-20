// Re-checks the de-vig method on this site's own data. Every few seconds it notes the latest pregame Pinnacle moneyline
// (both sides) of each tracked game; when the game is final it records who won. /api/calibration scores every de-vig
// method on those settled games with the same code as tools/devig-study.mjs, so the method is re-examined as results
// arrive instead of being trusted forever. Ledger file: DATA_DIR/devig_ledger.json.
import { json } from './http.js';
import { evaluate, verdict } from './devig-eval.js';
import { DEFAULT_METHOD } from './devig.js';

const TICK_MS = 30_000, KEEP_MS = 400 * 86400e3;
const quotes = (L) => L?.integrity || L?.quote_meta || null;

export function createCalibration({ engines, store }) {
  const led = store.get('devig_ledger', { v: 1, games: {} });
  led.games ||= {};
  function tick() {
    const now = Date.now();
    for (const [sport, eng] of Object.entries(engines)) {
      if (typeof eng.scan !== 'function') continue;
      let games = []; try { games = eng.scan() || []; } catch { continue; }
      for (const g of games) {
        const key = `${sport}-${g.id}`, rec = led.games[key];
        if (g.state === 'pre') {
          const ref = ['pin', 'circa'].map((k) => [k, quotes(g.books?.[k])?.ml]).find(([, m]) => Number.isFinite(m?.home?.american_odds) && Number.isFinite(m?.away?.american_odds));
          if (!ref) continue;
          const [book, m] = ref, hm = m.home.american_odds, am = m.away.american_odds;
          if (Math.abs(hm) < 100 || Math.abs(am) < 100) continue;
          if (!rec || rec.hm !== hm || rec.am !== am) { led.games[key] = { sport, id: String(g.id), start: g.start || null, home: g.home, away: g.away, book, hm, am, seenAt: now }; store.save('devig_ledger'); }
        } else if (g.state === 'post' && rec && rec.homeWin == null && g.final && Number.isFinite(g.final.home) && Number.isFinite(g.final.away)) {
          if (g.final.home === g.final.away) rec.tie = true; else rec.homeWin = g.final.home > g.final.away ? 1 : 0;
          rec.settledAt = now; store.save('devig_ledger');
        }
      }
    }
    for (const [k, r] of Object.entries(led.games)) if (now - (r.seenAt || 0) > KEEP_MS) delete led.games[k];
  }
  const timer = setInterval(tick, TICK_MS); timer.unref?.(); setTimeout(tick, 4000).unref?.();

  function report() {
    const all = Object.values(led.games), settled = all.filter((r) => r.homeWin != null);
    const res = evaluate(settled.map((r) => ({ hm: r.hm, am: r.am, homeWin: r.homeWin })));
    const bySport = Object.fromEntries([...new Set(all.map((r) => r.sport))].map((s) => [s, { recorded: all.filter((r) => r.sport === s).length, settled: settled.filter((r) => r.sport === s).length }]));
    return { method: DEFAULT_METHOD, recorded: all.length, settled: settled.length, bySport, result: res, verdict: verdict(res, { current: DEFAULT_METHOD }), note: 'Pinnacle moneylines (Circa if no Pinnacle) recorded before kickoff, scored against final results.' };
  }
  async function handle(req, res, ctx) {
    if (ctx.url.pathname !== '/api/calibration') return false;
    return json(req, res, 200, report()), true;
  }
  return { handle, report, tick, close: () => clearInterval(timer) };
}
