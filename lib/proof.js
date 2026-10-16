// Proof page data (/owner-<path>/api/proof). The holdout numbers are the ones each research write-up published
// (docs/research-*.md, original/frontend/root/edges.html). The live record is empty: the VAS models are not installed
// on this server, so no signal is being scored against the close yet. Shape follows admin/proof.html `load()`.
export const PUBLISHED = {
  nhl: {
    label: 'NHL',
    version: 'NHL VAS · predicted open→close move ≥ 0.08 — holdout proof from the research write-up (2026-09-23); live model not installed on this server',
    proven: { 'predicted move ≥ 0.08': { bets: 182, clv_ev_pct: 1.63, p: 0.011, beat_close: 0.775, by_season: { '2024-25': 3.19, '2025-26': 0.90 } } },
  },
  nfl: {
    label: 'NFL',
    version: 'NFL VAS · totals, predicted move ≥ 1.0 — holdout proof from the research write-up; live model not installed on this server',
    proven: {
      'total, predicted move ≥ 1.0 (PROVEN by pre-set criteria)': { bets: 238, clv_ev_pct: 1.96, p: 0.036, beat_close: 0.774, by_season: { 2016: 3.9, 2023: 1.2, 2024: 0.4, 2025: 2.9 } },
      'total, predicted move ≥ 0.75 (LEAN)': { bets: 378, clv_ev_pct: 1.16, p: 0.28, beat_close: 0.747, by_season: { 2016: 3.8, 2023: 0.2, 2024: 0.2, 2025: 0.4 } },
      'total, predicted move ≥ 1.5 (under 100 bets)': { bets: 94, clv_ev_pct: 3.57, p: 0.012, beat_close: 0.833, by_season: { 2016: 6.8, 2023: 1.0, 2024: 4.4, 2025: -0.4 } },
      'spread, predicted move ≥ 1.0 (UNPROVEN)': { bets: 164, clv_ev_pct: -2.1, p: 1, beat_close: 0.60, by_season: {} },
    },
    external: {
      source: "Owner's AusSportsBetting openers 2017-22 (Pinnacle to Feb 2018, bet365 after), scored against the nflverse consensus close; nothing refit.",
      caveats: ['These openers are untimed, so the open-timing caveat stands.'],
      rows: {
        'total ≥ 1.0, strict stage 2 (fit on 2014-16 only)': { bets: 416, clv_ev_pct: 3.47, p: 0.0005, beat_close: 0.81, by_season: { 2017: 6.3, 2018: 0.8, 2019: 2.5, 2020: 3.1, 2021: 1.1, 2022: 6.4 } },
        'total ≥ 1.0, shipped coefficients': { bets: 263, clv_ev_pct: 4.16, p: 0.0005, beat_close: 0.83, by_season: {} },
        'total ≥ 1.0, 2019+2021 holdout chosen beforehand': { bets: 122, clv_ev_pct: 1.74, p: 0.27, beat_close: 0.80, by_season: {} },
        'spread ≥ 1.0': { bets: 337, clv_ev_pct: -0.37, p: 1, beat_close: 0.67, by_season: {} },
      },
    },
  },
  ncaaf: {
    label: 'NCAAF',
    version: 'NCAAF VAS · variant B (off-consensus opener), read ≥ 1.5 pts — holdout proof from the research write-up; live model not installed on this server',
    proven: {
      'B cross-book opener, read ≥ 1.5 (PROVEN, timing caveat)': { bets: 178, clv_ev_pct: 4.93, p: 0.0007, beat_close: 0.702, by_season: { 2023: 4.47, 2024: 8.10, 2025: 3.84 } },
      'B cross-book opener, read ≥ 1.0': { bets: 424, clv_ev_pct: 1.88, p: 0.20, beat_close: 0.663, by_season: { 2023: 0.66, 2024: 2.83, 2025: 2.68 } },
      'A open-safe, read ≥ 1.0 (UNPROVEN)': { bets: 134, clv_ev_pct: 1.24, p: 1, beat_close: 0.575, by_season: { 2023: -1.42, 2024: -1.55, 2025: 5.15 } },
      'C late starting QB, read ≥ 1.5 (late news)': { bets: 54, clv_ev_pct: 6.55, p: 0.0029, beat_close: 0.778, by_season: { 2023: 9.68, 2024: 2.16, 2025: 7.63 } },
    },
  },
  mlb: {
    label: 'MLB',
    version: 'MLB VAS · model vs opener gap ≥ 0.30 logit — holdout proof from the research write-up (2026-09-23); live model not installed on this server',
    proven: {
      'ML gap ≥ 0.30 (DIAMOND, PROVEN)': { bets: 482, clv_ev_pct: 1.45, p: 0.0037, beat_close: 0.822, by_season: { 2024: 1.20, '2025 pre-July': 1.98, 2026: 1.50 } },
      'ML gap ≥ 0.20': { bets: 1390, clv_ev_pct: -0.66, p: 1, beat_close: 0.73, by_season: { 2024: -0.27, '2025 pre-July': -1.03, 2026: -0.92 } },
      'ML predicted move ≥ 0.08': { bets: 1253, clv_ev_pct: -0.12, p: 1, beat_close: 0.78, by_season: { 2024: 0.77, '2025 pre-July': 0.47, 2026: -1.12 } },
      'TOT gap ≥ 0.80 (best totals candidate, UNPROVEN)': { bets: 642, clv_ev_pct: -0.42, p: 1, beat_close: 0.68, by_season: { 2024: 0.24, '2025 pre-July': 0.53, 2026: -1.15 } },
    },
  },
};

export function createProof({ engines }) {
  return function proof() {
    const sports = {};
    for (const [k, s] of Object.entries(PUBLISHED)) {
      const live = engines[k]?.proofRecord?.() || null;  // an engine may later supply { tiers, signals, pending } once it scores signals
      let version = s.version, builtAt = null; const proven = { ...s.proven };
      const vas = engines[k]?.health?.()?.vas;
      if (vas?.status === 'ON') {
        version = `${vas.model} — refit of the research model on nflverse + ESPN openers, running on this server (stage 1 n=${vas.history?.stats?.stage1?.n ?? '?'}, stage 2 n=${vas.history?.stats?.stage2?.n ?? '?'})`; builtAt = vas.builtAt ? Date.parse(vas.builtAt) : null;
        for (const c of vas.refitCheck || []) if (c?.bets) proven[`REFIT CHECK ${c.season} · total move ≥ 1.0 (this server's fit, not the original)`] = { bets: c.bets, clv_ev_pct: c.clvEvPct, p: 1, beat_close: c.beatClose, by_season: { [c.season]: c.clvEvPct } };
      }
      sports[k] = { label: s.label, model: { version, builtAt, proven, external: s.external || null }, record: live, season: null };
    }
    return { at: Date.now(), sports };
  };
}
