// /edges — the public page: every price that clears the sharp reference right now (from the Opportunities engine),
// where each board stands, and the published proof behind each model. Server-rendered shell, live over SSE.
import { html } from './http.js';
import { PUBLISHED } from './proof.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ptTime = (ms) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(ms)) + ' PT';
const pct = (v, d = 2) => (v == null ? '—' : (v > 0 ? '+' : '') + Number(v).toFixed(d) + '%');
const SPORT_NAME = { nfl: 'NFL', ncaaf: 'NCAAF', mlb: 'MLB', nhl: 'NHL' };
const BOARD_NAME = { nfl: 'Pick Six', ncaaf: 'Hook & Ladder', mlb: 'Bing Bong Live', nhl: 'NHL board' };

export function createEdges({ opps, engines, ownerPath, bookNames = {} }) {
  function boards() {
    const out = [];
    for (const k of ['nfl', 'ncaaf', 'mlb', 'nhl']) {
      const e = engines[k]; let games = [];
      try { games = e?.scan?.() || []; } catch { games = []; }
      const pre = games.filter((g) => g.state === 'pre'), live = games.filter((g) => g.state === 'in');
      const books = new Set(); let hasPin = false;
      for (const g of games) for (const b of Object.keys(g.books || {})) { if (b !== 'cons' && b !== 'open') books.add(b); if (b === 'pin' || b === 'circa') hasPin = true; }
      out.push({ sport: k, name: SPORT_NAME[k], board: BOARD_NAME[k], games: games.length, pre: pre.length, live: live.length, books: books.size, reference: hasPin, up: !!e });
    }
    return out;
  }
  const names = bookNames;
  function modelReads() {
    const out = [];
    for (const k of ['nfl', 'ncaaf', 'nhl']) {
      let games = []; try { games = engines[k]?.scan?.() || []; } catch { games = []; }
      for (const g of games) {
        if (k === 'nhl') {
          const v = g.vas; const r = v?.read; if (g.state !== 'pre' || !r || r.status !== 'OK' || !r.move || !['DIAMOND', 'GOLD'].includes(r.tier)) continue;
          const team = r.side === 'home' ? g.home : g.away; let best = null;
          for (const [book, L] of Object.entries(g.books || {})) { if (book === 'cons' || book === 'open') continue; const q = L.integrity?.ml?.[r.side]; if (!q || !Number.isFinite(q.american_odds)) continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book, bookName: names[book] || book }; }
          const when = g.start ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(g.start)) + ' PT' : '';
          out.push({ sport: 'NHL', sportKey: 'nhl', kind: 'ml', home: g.home, away: g.away, when, tier: r.tier, move: r.move.logit, open: Math.round(r.move.openHomeProb * 1000) / 10, expected: Math.round(r.move.expectedHomeProb * 1000) / 10, current: r.move.currentHomeProb != null ? Math.round(r.move.currentHomeProb * 1000) / 10 : null, play: `${team} ML`, best, note: r.tier === 'DIAMOND' ? 'Read: predicted move of at least 0.08 logit, the rule that beat the close in the research holdout; this is a refit, scored live from here on.' : 'Lean: predicted move between 0.05 and 0.08 logit.' });
          continue;
        }
        const m = g.model; if (!m || m.status !== 'OK' || g.state !== 'pre') continue;
        if (k === 'ncaaf') {
          if (!m.move || !['STRONG', 'READ'].includes(m.tier)) continue;
          const side = m.move.side; const team = side === 'home' ? g.home : g.away; const cur = m.move.currentSpread ?? m.move.openSpread; const line = side === 'home' ? -cur : cur;
          let best = null; for (const [book, L] of Object.entries(g.books || {})) { if (book === 'cons' || book === 'open') continue; const q = (L.integrity || L.quote_meta)?.s?.[side]; if (!q || Number(q.line_value) !== Number(line) || !Number.isFinite(q.american_odds)) continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book, bookName: names[book] || book }; }
          const when = g.start ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(g.start)) + ' PT' : '';
          out.push({ sport: SPORT_NAME[k], sportKey: k, kind: 'spread', home: g.home, away: g.away, when, tier: m.tier, move: m.move.margin, open: m.move.openSpread, expected: m.move.expected, current: cur, play: `${team} ${line > 0 ? '+' : ''}${line}`, best, note: 'Unproven variant A: open-safe read of the spread move; the proven variant needs several books\' openers and is being recorded for the future.' });
          continue;
        }
        if (!m.total || !['PROVEN', 'LEAN'].includes(m.total.tier)) continue;
        const side = m.total.move > 0 ? 'over' : 'under'; const current = m.total.currentTotal ?? g.mkt?.t ?? m.total.openTotal; let best = null;
        for (const [book, L] of Object.entries(g.books || {})) { if (book === 'cons' || book === 'open') continue; const q = (L.integrity || L.quote_meta)?.t?.[side]; if (!q || Number(q.line_value) !== Number(current) || !Number.isFinite(q.american_odds)) continue; if (!best || q.american_odds > best.odds) best = { odds: q.american_odds, book, bookName: names[book] || book }; }
        const when = g.start ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(g.start)) + ' PT' : '';
        out.push({ sport: SPORT_NAME[k], sportKey: k, home: g.home, away: g.away, when, tier: m.total.tier, move: m.total.move, open: m.total.openTotal, expected: m.total.expected, current, best, note: m.total.tier === 'PROVEN' ? 'Provisional: the rule beat the closing total in the research holdout; this is a refit, scored live from here on.' : 'Lean: below the proven threshold.' });
      }
    }
    return out.sort((a, b) => Math.abs(b.move) - Math.abs(a.move));
  }
  // Unproven NCAAF spread reads are held back from the page; the count stays visible so nothing is hidden silently.
  const isHeld = (r) => r.sportKey === 'ncaaf' && r.kind === 'spread';
  function render({ owner }) {
    const snap = opps.snapshot(); const now = Date.now();
    const rows = snap.rows.filter((r) => r.expiresAt > now);
    const B = boards();
    const seed = JSON.stringify({ rows, heldBack: snap.heldBack, serverAt: snap.serverAt, revision: snap.revision }).replace(/</g, '\\u003c');
    const proofCards = Object.entries(PUBLISHED).map(([k, s]) => {
      const [name, row] = Object.entries(s.proven)[0];
      const proven = row.p < 0.05 && row.clv_ev_pct > 0 && !/UNPROVEN/.test(name);
      const provisional = /LEAN|provisional|timing caveat/i.test(name) || k === 'nfl';
      const mark = proven && !provisional ? '<span class="mk pv">Beat the close out-of-sample</span>' : proven ? '<span class="mk pv">Beat the close out-of-sample</span><span class="mk pr">Timing caveat</span>' : '<span class="mk pr">Provisional</span>';
      const seasons = Object.entries(row.by_season || {}).map(([y, v]) => `${esc(y)} ${pct(v)}`).join(' · ');
      return `<article class="evc" id="ev-${k}"><div class="evh"><span class="sp">${SPORT_NAME[k]}</span>${mark}</div><h3>${esc(name)}</h3><div class="kv"><div><span>Holdout bets</span><strong>${row.bets}</strong></div><div><span>CLV EV vs close</span><strong class="${row.clv_ev_pct > 0 ? 'g' : ''}">${pct(row.clv_ev_pct)}</strong></div><div><span>p-value</span><strong>${row.p < 0.001 ? '<0.001' : row.p.toFixed(3)}</strong></div><div><span>Beat the close</span><strong>${Math.round(row.beat_close * 100)}%</strong></div></div>${seasons ? `<p class="by">By season: ${seasons}</p>` : ''}<p class="note">${esc(s.version.split(' — ')[0])}. Live model not installed on this server yet; the holdout numbers are from the research write-up.</p><a class="go" href="/${k}/">${esc(BOARD_NAME[k])} ›</a></article>`;
    }).join('');
    const boardTiles = B.map((b) => `<div class="st" data-sport="${b.sport}"><div class="sth"><b>${b.name}</b><span class="cnt" data-count="${b.sport}">${rows.filter((r) => r.sport === b.sport).length}</span></div><p>${b.up ? `${b.games} game${b.games === 1 ? '' : 's'} tracked · ${b.live ? `<em class="lv">${b.live} live</em> · ` : ''}${b.books} book${b.books === 1 ? '' : 's'}` : 'Engine offline'}</p><p class="ref">${b.reference ? 'Pinnacle reference on the board' : 'No sharp reference priced yet'}</p></div>`).join('');
    const allReads = modelReads(); const reads = allReads.filter((r) => !isHeld(r)); const held = allReads.length - reads.length;
    const readCards = reads.map((r) => `<article class="card read"><div class="top"><div class="chips"><span class="chip sp">${esc(r.sport)}</span><span class="chip">Model read · ${r.kind === 'spread' ? 'spread' : r.kind === 'ml' ? 'moneyline' : 'total'}</span>${r.tier === 'PROVEN' || r.tier === 'DIAMOND' ? '<span class="chip pv">Provisional</span>' : r.tier === 'STRONG' ? '<span class="chip">Strong read · unproven</span>' : r.tier === 'READ' ? '<span class="chip">Read · unproven</span>' : '<span class="chip">Lean</span>'}</div><span class="ev-badge mv">${r.move > 0 ? '▲' : '▼'} ${Math.abs(r.move).toFixed(1)}</span></div><p class="mu">${esc(r.away)} at ${esc(r.home)} · ${esc(r.when)}</p><p class="play">${r.kind === 'spread' || r.kind === 'ml' ? esc(r.play) : (r.move > 0 ? 'Over' : 'Under') + ' ' + r.current}</p><p class="mu">${r.kind === 'ml' ? `The model expects the home side's no-vig chance to move from ${r.open}% toward about ${r.expected}%${r.current != null ? ' (now ' + r.current + '%)' : ''}.` : r.kind === 'spread' ? `The model expects the line to move toward the ${r.move > 0 ? 'home' : 'away'} side, from ${r.open > 0 ? 'home −' + r.open : 'away −' + (-r.open)} toward about ${r.expected > 0 ? 'home −' + r.expected.toFixed(1) : 'away −' + (-r.expected).toFixed(1)}.` : `The model expects the total to ${r.move > 0 ? 'rise' : 'fall'} from ${r.open} toward about ${r.expected.toFixed(1)}.`} It has ${r.current === r.open ? 'not moved yet' : 'moved ' + (r.current - r.open > 0 ? '+' : '') + (r.current - r.open).toFixed(1) + ' so far'}.</p>${r.best ? `<div class="price"><span class="px">${r.best.odds > 0 ? '+' : ''}${r.best.odds}</span><span class="bk">${esc(r.best.bookName)}</span><span class="vs">best price at ${r.current}</span></div>` : ''}<div class="bot"><span>${esc(r.note)}</span><a class="btn" href="/${r.sportKey}/">Open board ›</a></div></article>`).join('');
    const books = new Set(rows.map((r) => r.book)).size;
    const best = rows.length ? Math.max(...rows.map((r) => r.evPct)) : null;
    const adminLink = owner && ownerPath ? `<a class="xadm" href="/owner-${ownerPath}" aria-label="Admin Center">Admin</a>` : '';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Edges · THE.BOARD</title><meta name="description" content="Every price across THE.BOARD that clears the sharp reference right now, and the proof behind each model."><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#080E19">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..800&family=Geist+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<div id="xsport"><a class="brand" href="/" aria-label="THE.BOARD home"><svg class="xm" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="var(--ink)"/><path d="M21 21 L33 32 L21 43" fill="none" stroke="var(--accent)" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="34" y="38.5" width="15" height="5" rx="2.5" fill="var(--surface)"/></svg><span class="wm">THE<b>.</b>BOARD</span></a><nav class="xseg" aria-label="Sport"><a href="/nfl/">NFL</a><a href="/ncaaf/">NCAAF</a><a href="/mlb/">MLB</a><a href="/nhl/">NHL</a></nav><a class="xedge" href="/edges" aria-current="page">Edges</a><a class="xedge" href="/mybooks">My Books</a>${adminLink}</div>
<main class="ed" id="ed">
<section class="hero"><div class="hero-glow" aria-hidden="true"></div>
<div class="hero-copy"><p class="eyebrow"><span class="dot" id="livedot"></span><span>EDGES · LIVE</span><span class="sep">·</span><span id="updated">UPDATED ${esc(ptTime(now))}</span><span class="conn" id="conn">connecting</span></p>
<h1>The best prices<br>right <em>now</em><b>.</b></h1>
<p class="lede">These are bets where a sportsbook pays more than the sharpest book in the world says they are worth. We take Pinnacle's price, remove its fee, and compare. When Circa has the same number, the bet has to beat Circa too. The dollar figure is what the bet earns on average per $100, over many bets of the same kind. One bet can still lose. Prices move; the number at the book is the one that counts.</p>
<div class="legend"><span class="tag s">Strong</span><span>$5 or more per $100</span><span class="tag g">Good</span><span>$2 to $5</span><span class="tag m">Small</span><span>under $2</span></div></div>
<div class="stats" aria-live="polite"><div class="tile"><span>Prices worth a look</span><strong id="s-total" class="num">${rows.length}</strong><small id="s-total-sub">${rows.length ? 'across ' + books + ' book' + (books === 1 ? '' : 's') : 'nothing clears the bar yet'}</small></div><div class="tile"><span>Best value</span><strong id="s-best" class="num ${best ? 'g' : ''}">${best ? '+$' + best.toFixed(2) : '—'}</strong><small>per $100, vs the fair price</small></div><div class="tile"><span>Typical price age</span><strong id="s-age" class="num">—</strong><small>since last checked at the book</small></div></div></section>

<section class="sec" id="s-top"><div class="sec-h"><h2>The best three</h2><span class="sub" id="top-sub">Biggest gap first</span></div>
<nav class="flt" id="flt" aria-label="Filter by sport"><button class="fl on" data-f="all" type="button">All <i data-fc="all">${rows.length}</i></button>${B.map((b) => `<button class="fl" data-f="${b.sport}" type="button">${b.name} <i data-fc="${b.sport}">${rows.filter((r) => r.sport === b.sport).length}</i></button>`).join('')}<button class="fl mine" id="mine" type="button" aria-pressed="false">My books <i id="mine-n"></i></button><a class="edit" id="mine-edit" href="/mybooks" hidden>Change books</a></nav>
<div class="grid3" id="top">${rows.length ? '' : '<div class="empty" id="empty"><strong>Nothing clears the bar right now.</strong><p>Books agree with Pinnacle within their fee on every board being tracked. Cards appear here the moment a price breaks away; this page stays connected.</p></div>'}</div></section>
<section class="sec" id="s-rest" hidden><div class="sec-h"><h2>Everything else</h2><span class="sub" id="held">Sorted by value</span></div>
<div class="grid" id="list"></div></section>

${reads.length ? `<section class="sec"><div class="sec-h"><h2>Where the models expect lines to move</h2><span class="sub">${reads.length} read${reads.length === 1 ? '' : 's'} · information, not picks${held ? ' · ' + held + ' unproven NCAAF read' + (held === 1 ? '' : 's') + ' held back' : ''}</span></div><div class="grid">${readCards}</div></section>` : ''}
<section class="sec"><div class="sec-h"><h2>By board</h2><span class="sub">what each engine is watching</span></div><div class="status">${boardTiles}</div></section>

<section class="sec"><div class="sec-h"><h2>Evidence</h2><span class="sub">the rule behind each model and how it tested</span></div><div class="ev">${proofCards}</div>
<p class="foot">Green marks a rule that beat the closing line on seasons it never trained on. The live models themselves are being reinstalled on this server; until then the boards show market reads and the baseline NHL lean, and this page shows price gaps, not model picks. No stakes, no alerts: this page never tells you what to bet.</p></section>
</main>
<script type="application/json" id="seed">${seed}</script>
<script>${JS}</script>
</body></html>`;
  }
  async function handle(req, res, ctx) {
    if (ctx.url.pathname !== '/edges') return false;
    return html(req, res, 200, render({ owner: ctx.owner }), { 'Cache-Control': 'no-store' }), true;
  }
  return { handle, render };
}

const CSS = `
:root{color-scheme:light;--bg:#F0F3F8;--surface:#FFFFFF;--surface-2:#F5F7FB;--ink:#101B2F;--ink-2:#4F5C73;--ink-3:#606D83;--line:rgba(24,43,73,.12);--fill:rgba(24,43,73,.05);--accent:#EE3A2E;--accent-2:#FF7A45;--win:#12753F;--win-fill:rgba(18,117,63,.1);--live:#B8860B;--live-fill:rgba(184,134,11,.12);--font:"Geist",ui-sans-serif,system-ui,sans-serif;--mono:"Geist Mono",ui-monospace,monospace;--shadow:0 1px 2px rgba(16,27,47,.06),0 12px 32px -16px rgba(16,27,47,.25)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--bg:#080E19;--surface:#111B2B;--surface-2:#172337;--ink:#F2F5FA;--ink-2:#B1BDD0;--ink-3:#92A1BA;--line:rgba(169,191,225,.16);--fill:rgba(169,191,225,.07);--accent:#FF453A;--accent-2:#FF8A5B;--win:#30D158;--win-fill:rgba(48,209,88,.13);--live:#FFD60A;--live-fill:rgba(255,214,10,.14);--shadow:0 1px 2px rgba(0,0,0,.4),0 18px 40px -18px rgba(0,0,0,.7)}}
:root[data-theme="dark"]{color-scheme:dark;--bg:#080E19;--surface:#111B2B;--surface-2:#172337;--ink:#F2F5FA;--ink-2:#B1BDD0;--ink-3:#92A1BA;--line:rgba(169,191,225,.16);--fill:rgba(169,191,225,.07);--accent:#FF453A;--accent-2:#FF8A5B;--win:#30D158;--win-fill:rgba(48,209,88,.13);--live:#FFD60A;--live-fill:rgba(255,214,10,.14);--shadow:0 1px 2px rgba(0,0,0,.4),0 18px 40px -18px rgba(0,0,0,.7)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;overflow-x:hidden}body{margin:0;overflow-x:hidden;background:var(--bg);color:var(--ink);font-family:var(--font);font-size:15px;line-height:1.45;-webkit-font-smoothing:antialiased;letter-spacing:-.005em;font-variant-numeric:tabular-nums}
a{color:inherit}:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:8px}
#xsport{display:flex;align-items:center;gap:24px;height:62px;padding:0 max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left));background:#142030;color:#F3F6FC;position:sticky;top:0;z-index:5}
#xsport .brand{display:inline-flex;align-items:center;gap:11px;flex:none;text-decoration:none;color:inherit}#xsport .xm{width:28px;height:28px;border-radius:8px;display:block}
#xsport .wm{font-family:var(--mono);font-size:13px;font-weight:700;letter-spacing:.05em;white-space:nowrap}#xsport .wm b{color:var(--accent)}
#xsport .xseg{display:flex;gap:3px;padding:3px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.10);border-radius:11px;min-width:0;overflow:auto}
#xsport .xseg a{display:flex;align-items:center;min-height:44px;padding:0 20px;border-radius:7px;font-size:13px;font-weight:650;color:#BFCDDD;text-decoration:none;white-space:nowrap}
#xsport .xseg a:hover{color:#F3F6FC;background:rgba(255,255,255,.06)}#xsport .xedge,#xsport .xadm{display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:0 13px;border-radius:9px;font-size:13px;font-weight:650;color:#142030;background:#F3F6FC;text-decoration:none;flex:none;margin-left:auto}
#xsport .xedge+.xedge{margin-left:0}#xsport .xedge:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--accent)}#xsport .xadm{margin-left:0;background:rgba(255,255,255,.12);color:#F3F6FC}
.ed{max-width:1180px;margin:0 auto;padding:28px 20px 72px}
.hero{position:relative;display:grid;grid-template-columns:minmax(0,1.3fr) minmax(340px,1fr);gap:28px;align-items:end;padding:18px 0 14px;overflow:visible}
.hero-glow{position:absolute;inset:-80px 0 auto 0;height:360px;pointer-events:none;background:radial-gradient(60% 70% at 15% 30%,color-mix(in srgb,var(--accent) 22%,transparent),transparent 70%),radial-gradient(40% 60% at 85% 20%,color-mix(in srgb,var(--win) 16%,transparent),transparent 70%);filter:blur(10px);opacity:.9}
.hero-copy{position:relative}
.eyebrow{font-family:var(--mono);font-size:12px;font-weight:500;letter-spacing:.08em;color:var(--ink-3);margin:0 0 14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.eyebrow .sep{opacity:.5}
.dot{width:9px;height:9px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 50%,transparent)}.dot.on{background:var(--win);box-shadow:0 0 0 0 color-mix(in srgb,var(--win) 50%,transparent)}
.conn{margin-left:4px;padding:2px 8px;border-radius:999px;background:var(--fill);font-size:11px;letter-spacing:.06em;text-transform:uppercase}
h1{margin:0 0 14px;font-size:clamp(40px,6vw,64px);line-height:.95;letter-spacing:-.045em;font-weight:760}h1 em{font-style:normal;background:linear-gradient(100deg,var(--accent),var(--accent-2));-webkit-background-clip:text;background-clip:text;color:transparent}h1 b{color:var(--accent)}
.lede{margin:0;max-width:640px;font-size:16px;line-height:1.5;color:var(--ink-2)}
.legend{display:flex;gap:8px 10px;flex-wrap:wrap;margin:18px 0 0;font-size:13px;color:var(--ink-3);align-items:center}
.mk{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:650;letter-spacing:.01em;white-space:nowrap}.mk:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.mk.pv{color:var(--win);background:var(--win-fill)}.mk.pr{color:var(--ink-2);background:var(--fill)}.mk.lv{color:var(--live);background:var(--live-fill)}
.stats{position:relative;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.tile{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:16px 16px 14px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:4px;min-width:0}
.tile span{font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--ink-3)}.tile small{font-size:12px;color:var(--ink-3)}
.num{font-family:var(--mono);font-size:clamp(24px,2.6vw,32px);line-height:1;font-weight:700;letter-spacing:-.02em;transition:transform .25s ease,color .25s ease}.num.g{color:var(--win)}.num .u{font-size:.5em;margin-left:2px;color:var(--ink-3)}
.num.bump{animation:bump .5s cubic-bezier(.2,.9,.3,1.4)}
.sec{margin-top:28px}.sec-h{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 14px}.sec-h h2{margin:0;font-size:22px;letter-spacing:-.02em;font-weight:700}.sub{font-size:13px;color:var(--ink-3)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.card{position:relative;background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:16px 16px 14px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:10px;overflow:hidden;transform-origin:50% 40%}
.card.in{animation:rise .45s cubic-bezier(.2,.8,.2,1) both}.card.flash:after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 2px var(--win);animation:fade 1.2s ease forwards;pointer-events:none}.card.out{animation:drop .3s ease forwards}
.card .top{display:flex;align-items:center;justify-content:space-between;gap:8px}.chips{display:flex;gap:6px;flex-wrap:wrap}
.chip{font-family:var(--mono);font-size:11px;font-weight:700;letter-spacing:.06em;padding:4px 8px;border-radius:7px;background:var(--fill);color:var(--ink-2)}.chip.sp{background:var(--ink);color:var(--surface)}.chip.pv{background:var(--win-fill);color:var(--win)}.ev-badge.mv{color:var(--accent-2)}.card.read{border-color:color-mix(in srgb,var(--accent) 35%,var(--line))}.chip.lv{background:var(--live-fill);color:var(--live)}
.ev-badge{font-family:var(--mono);font-size:22px;font-weight:700;color:var(--win);letter-spacing:-.02em;white-space:nowrap}.ev-badge small{font-size:11px;font-weight:600;color:var(--ink-3);margin-left:3px;letter-spacing:.04em}
.card .mu{margin:0;font-size:13px;color:var(--ink-3)}.card .play{margin:0;font-size:24px;font-weight:720;letter-spacing:-.03em;line-height:1.1}
.price{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.price .px{font-family:var(--mono);font-size:30px;font-weight:700;letter-spacing:-.03em;line-height:1}.price .bk{font-size:14px;font-weight:650}.price .vs{font-size:12px;color:var(--ink-3)}
.bar{height:4px;border-radius:999px;background:var(--fill);overflow:hidden}.bar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,var(--win),var(--accent-2));transform-origin:left;transition:transform 1s linear}
.card .bot{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;color:var(--ink-3)}
.btn{display:inline-flex;flex:none;white-space:nowrap;align-items:center;gap:6px;min-height:36px;padding:0 12px;border-radius:10px;font-size:13px;font-weight:650;text-decoration:none;background:var(--ink);color:var(--surface);transition:transform .15s ease,opacity .15s}.btn:hover{transform:translateY(-1px)}.btn[aria-disabled="true"]{background:var(--fill);color:var(--ink-3);pointer-events:none}
.empty{grid-column:1/-1;background:var(--surface);border:1px dashed var(--line);border-radius:18px;padding:28px;text-align:center}.empty strong{display:block;font-size:18px;letter-spacing:-.02em;margin-bottom:6px}.empty p{margin:0 auto;max-width:560px;color:var(--ink-2)}
.status{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}
.st{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:14px 16px;box-shadow:var(--shadow)}.sth{display:flex;align-items:center;justify-content:space-between}.st b{font-size:15px}.cnt{font-family:var(--mono);font-weight:700;font-size:20px;min-width:34px;text-align:center;padding:2px 8px;border-radius:9px;background:var(--fill);color:var(--ink-2)}.cnt.hot{background:var(--win-fill);color:var(--win)}
.st p{margin:6px 0 0;font-size:13px;color:var(--ink-2)}.st .ref{color:var(--ink-3);font-size:12px}.lv{color:var(--live);font-style:normal;font-weight:650}
.ev{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.evc{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:18px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:10px}.evh{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.sp{font-family:var(--mono);font-weight:700;font-size:12px;letter-spacing:.08em}
.evc h3{margin:0;font-size:17px;letter-spacing:-.02em;line-height:1.25}
.kv{display:grid;grid-template-columns:repeat(2,1fr);gap:8px 12px}.kv span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-3)}.kv strong{font-family:var(--mono);font-size:20px;font-weight:700;letter-spacing:-.02em}.kv strong.g{color:var(--win)}
.by,.note{margin:0;font-size:13px;color:var(--ink-2)}.note{color:var(--ink-3)}.go{margin-top:auto;font-size:13px;font-weight:650;text-decoration:none;color:var(--accent)}
.foot{margin:22px 0 0;font-size:13px;color:var(--ink-3);max-width:820px}
.tag{font-size:11px;font-weight:750;letter-spacing:.05em;text-transform:uppercase;padding:4px 9px;border-radius:999px;white-space:nowrap}.tag.s{background:var(--win);color:var(--surface)}.tag.g{background:var(--win-fill);color:var(--win)}.tag.m{background:var(--fill);color:var(--ink-2)}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:14px}
.card.big{padding:20px 20px 16px;gap:12px;border-radius:22px}.card.big .play{font-size:clamp(26px,3vw,34px)}.card.big .price .px{font-size:44px}.card.big .price .bk{font-size:16px}
.worth{margin:0;font-size:15px;color:var(--ink-2)}.worth b{font-family:var(--mono);font-size:22px;color:var(--win);letter-spacing:-.02em}
.late{margin:0;font-size:13px;line-height:1.5;font-weight:650;color:var(--live)}.why{margin:0;font-size:13px;color:var(--ink-3);line-height:1.5}
.flt{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}.fl{font:inherit;font-size:13px;font-weight:650;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--surface);color:var(--ink-2);cursor:pointer}.fl i{font-style:normal;font-family:var(--mono);margin-left:4px;color:var(--ink-3)}.fl.on{background:var(--ink);color:var(--surface);border-color:var(--ink)}.fl.on i{color:inherit;opacity:.7}.fl.mine{margin-left:auto}.flt .edit{align-self:center;font-size:13px;font-weight:650;color:var(--ink-2)}
[hidden]{display:none!important}
@keyframes rise{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}@keyframes drop{to{opacity:0;transform:scale(.96)}}@keyframes fade{to{opacity:0}}@keyframes bump{30%{transform:scale(1.12)}}@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--win) 55%,transparent)}100%{box-shadow:0 0 0 12px transparent}}
.dot.on{animation:pulse 1.6s ease-out infinite}
@media (max-width:860px){.fl.mine{margin-left:0}.hero{grid-template-columns:1fr;gap:20px;padding-top:22px}.stats{grid-template-columns:repeat(3,1fr)}}
@media (max-width:560px){#xsport{gap:8px}#xsport .wm{display:none}#xsport .xseg{gap:0;padding:2px}#xsport .xseg a{padding:0 8px;font-size:12px}#xsport .xedge{padding:0 8px;font-size:12px}#xsport .xedge:before{display:none}.stats{grid-template-columns:1fr 1fr}.stats .tile:last-child{display:none}h1{font-size:clamp(38px,12vw,56px)}}
@media (prefers-reduced-motion:reduce){.card.in,.card.out,.num.bump,.dot.on{animation:none}.bar i{transition:none}}
`;

const JS = `
(function(){
  var seed=null;try{seed=JSON.parse(document.getElementById('seed').textContent)}catch(e){seed={rows:[],serverAt:Date.now()}}
  var rows=new Map(),clock={at:seed.serverAt||Date.now(),local:performance.now()},revision=-1,timer=null,es=null,connEl=document.getElementById('conn'),dot=document.getElementById('livedot');
  var now=function(){return clock.at+performance.now()-clock.local};
  var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
  var price=function(x){return (x>0?'+':'')+x};
  var ptTime=function(ms){try{return new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit',second:'2-digit'}).format(new Date(ms))+' PT'}catch(e){return new Date(ms).toLocaleTimeString()}};
  var NAMES={nfl:'NFL',ncaaf:'NCAAF',mlb:'MLB',nhl:'NHL'},MK={ml:'Moneyline',s:'Spread',t:'Total'};
  function valid(r){return r&&typeof r.id==='string'&&typeof r.version==='string'&&NAMES[r.sport]&&typeof r.book==='string'&&MK[r.market]&&isFinite(r.expiresAt)&&isFinite(r.evPct)&&isFinite(r.odds)&&r.eligible===true}
  function fairAm(p){if(!(p>0&&p<1))return null;var v=p>=.5?-100*p/(1-p):100*(1-p)/p;v=Math.round(v);return v===-100?100:v}
  function money(v){return '+$'+v.toFixed(2)}
  function tier(d){return d>=5?['s','Strong value']:d>=2?['g','Good value']:['m','Small value']}
  var SHARP={pin:'Pinnacle',circa:'Circa'};
  function sharp(r){var f=r.references||[],a=f[0]||{},b=f[1],n=SHARP[a.book]||a.book,win=Math.round(r.probability*1000)/10;
    return esc(n)+' has '+price(a.odds)+(r.market==='ml'?'':' at this number')+', a '+win+'% chance once its fee is removed.'+(b?' '+esc(SHARP[b.book]||b.book)+' agrees at '+price(b.odds)+' ('+money(b.evPct)+').':'')}
  function card(r,big){
    var href='/api/opportunities/go?id='+encodeURIComponent(r.id)+'&v='+encodeURIComponent(r.version)+'&state=nv';
    var t=tier(r.evPct),fair=fairAm(r.probability),seen=isFinite(r.observedAt)&&r.observedAt?r.observedAt:r.deliveredAt,kind=isFinite(r.observedAt)&&r.observedAt?'seen':'received';
    return '<div class="top"><div class="chips"><span class="tag '+t[0]+'">'+t[1]+'</span><span class="chip sp">'+esc(NAMES[r.sport])+'</span><span class="chip">'+esc(MK[r.market])+'</span>'+(r.live?'<span class="chip lv">LIVE</span>':'')+'</div>'+(big?'':'<span class="ev-badge" title="+'+r.evPct.toFixed(2)+'% expected value">'+money(r.evPct)+'<small>per $100</small></span>')+'</div>'
      +'<p class="mu">'+esc(r.away)+' at '+esc(r.home)+'</p><p class="play">'+esc(r.label)+'</p>'
      +'<div class="price"><span class="px">'+price(r.odds)+'</span><span class="bk">at '+esc(r.bookName||r.book)+'</span></div>'
      +(big?'<p class="worth"><b title="+'+r.evPct.toFixed(2)+'% expected value">'+money(r.evPct)+'</b> per $100 bet, on average</p>':'')
      +'<p class="why">'+(fair!=null?'Fair price is '+price(fair)+'. ':'')+sharp(r)+'</p>'
      +(r.refMovedAt?'<p class="late">'+esc(SHARP[(r.references[0]||{}).book]||'The reference')+' moved toward this side at '+ptTime(r.refMovedAt)+'. '+esc(r.bookName||r.book)+' has not changed its price since.</p>':'')
      +(r.beforeCommission?'<p class="mu">'+'Exchange price, before any commission your account pays on wins.</p>':'')
      +(isFinite(r.evLow)&&isFinite(r.evHigh)&&r.evHigh-r.evLow>=1?'<p class="mu">'+money(r.evLow)+' to '+money(r.evHigh)+' depending on how the fee is removed. Above zero every way.</p>':'')
      +(r.twoWay?'<p class="mu">Both sides show a gap ('+esc(r.twoWay.label)+' at '+esc(r.twoWay.bookName||r.twoWay.book)+' '+price(r.twoWay.odds)+'). Books disagree with each other; neither side is a lean on its own.</p>':'')
      +'<div class="bot"><span data-seen="'+seen+'" data-kind="'+kind+'"></span>'+(r.handoff?'<a class="btn" href="'+esc(href)+'" rel="noopener">Open '+esc(r.bookName||r.book)+' ↗</a>':'<span class="btn" aria-disabled="true">On the '+esc(NAMES[r.sport])+' board</span>')+'</div>';
  }
  // My books: the list starred on Odds, My Books and the sport boards. Unset means Nevada, as on My Books.
  var NV=['circa','stn','boom','wynn','sp','wg','czr','mgm','hardrock'],mineOn=false,mine={},held=0;
  function load(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}
  function readMine(){var v=load('tb_myBooks');v=Array.isArray(v)?v.filter(function(k){return typeof k==='string'}):[];mineOn=!!(load('tb_bookView')||{}).mineOnly;mine={};(v.length?v:NV).forEach(function(k){mine[k]=1});
    var b=document.getElementById('mine');b.classList.toggle('on',mineOn);b.setAttribute('aria-pressed',String(mineOn));document.getElementById('mine-edit').hidden=!mineOn}
  function current(){var t=now(),out=[];rows.forEach(function(r){if(r.expiresAt>t)out.push(r)});return out}
  function visible(){var out=current().filter(function(r){return !mineOn||mine[r.book]}),seen={};out.sort(function(a,b){return b.evPct-a.evPct||a.id.localeCompare(b.id)});
    var keep=[];out.forEach(function(r){if(seen[r.id])return;keep.push(r);if(r.twoWay&&r.twoWay.id)seen[r.twoWay.id]=1});return keep}
  var filter='all';
  function paint(changed){
    document.getElementById('mine-n').textContent=current().filter(function(r){return mine[r.book]}).length;
    var top=document.getElementById('top'),list=document.getElementById('list'),rest=document.getElementById('s-rest'),all=visible(),ids={},bump=false;
    var cnt={all:all.length};all.forEach(function(r){cnt[r.sport]=(cnt[r.sport]||0)+1});
    Array.prototype.slice.call(document.querySelectorAll('[data-fc]')).forEach(function(el){el.textContent=cnt[el.getAttribute('data-fc')]||0});
    var vis=filter==='all'?all:all.filter(function(r){return r.sport===filter});
    vis.forEach(function(r,i){ids[r.id]=1;var big=i<3,el=document.getElementById('c-'+r.id),host=big?top:list;
      if(!el){el=document.createElement('article');el.id='c-'+r.id;el.setAttribute('data-id',r.id);el.className='card in'+(big?' big':'');el.setAttribute('data-big',big?'1':'0');el.setAttribute('data-v',r.version);el.innerHTML=card(r,big);bump=true}
      else if(el.getAttribute('data-v')!==r.version||el.getAttribute('data-big')!==(big?'1':'0')){var fresh=el.getAttribute('data-v')!==r.version;el.className='card'+(big?' big':'');el.setAttribute('data-big',big?'1':'0');el.setAttribute('data-v',r.version);el.innerHTML=card(r,big);if(fresh){void el.offsetWidth;el.classList.add('flash');bump=true}}
      else{var l=el.querySelector('[data-seen]');if(l){l.setAttribute('data-seen',isFinite(r.observedAt)&&r.observedAt?r.observedAt:r.deliveredAt);l.setAttribute('data-kind',isFinite(r.observedAt)&&r.observedAt?'seen':'received')}}
      host.appendChild(el)});
    Array.prototype.slice.call(document.querySelectorAll('#top .card,#list .card')).forEach(function(el){if(!ids[el.getAttribute('data-id')]){el.classList.add('out');setTimeout(function(){if(el.parentNode&&el.classList.contains('out'))el.parentNode.removeChild(el)},300)}});
    var empty=document.getElementById('empty');
    if(!vis.length&&!empty){empty=document.createElement('div');empty.className='empty';empty.id='empty';empty.innerHTML=all.length?'<strong>Nothing for this sport right now.</strong><p>Pick another sport above, or All.</p>':mineOn?'<strong>Nothing at your books right now.</strong><p>Your books are priced within the fee. Turn off My books to see the others.</p>':'<strong>Nothing clears the bar right now.</strong><p>Books agree with Pinnacle within their fee on every board being tracked. Cards appear here the moment a price breaks away; this page stays connected.</p>';top.appendChild(empty)}
    else if(vis.length&&empty)empty.parentNode.removeChild(empty);
    rest.hidden=vis.length<=3;document.getElementById('top-sub').textContent=vis.length?(vis.length<=3?'Biggest gap first · '+vis.length+' price'+(vis.length===1?'':'s'):'Biggest gap first')+(held?' · '+held+' held back: Pinnacle and Circa disagree':''):'';
    var books={};all.forEach(function(r){books[r.book]=1});var nb=Object.keys(books).length;
    setNum('s-total',String(all.length),bump);document.getElementById('s-total-sub').textContent=all.length?'across '+nb+' book'+(nb===1?'':'s'):'nothing clears the bar yet';
    var best=all.length?Math.max.apply(null,all.map(function(r){return r.evPct})):null;var be=document.getElementById('s-best');setNum('s-best',best!=null?money(best):'—',bump);be.classList.toggle('g',best!=null);
    var per={};all.forEach(function(r){per[r.sport]=(per[r.sport]||0)+1});Array.prototype.slice.call(document.querySelectorAll('[data-count]')).forEach(function(el){var n=per[el.getAttribute('data-count')]||0;el.textContent=n;el.classList.toggle('hot',n>0)});
    document.getElementById('held').textContent=vis.length>3?'Sorted by value · '+(vis.length-3)+' more':'Sorted by value';
    tickBars();
  }
  document.getElementById('flt').addEventListener('click',function(e){var b=e.target.closest('.fl[data-f]');if(!b)return;filter=b.getAttribute('data-f');Array.prototype.slice.call(document.querySelectorAll('.fl[data-f]')).forEach(function(x){x.classList.toggle('on',x===b)});paint(false)});
  document.getElementById('mine').addEventListener('click',function(){var v=load('tb_bookView')||{};v.mineOnly=!mineOn;try{localStorage.setItem('tb_bookView',JSON.stringify(v))}catch(e){}readMine();mineOn=v.mineOnly;paint(false)});
  addEventListener('storage',function(e){if(e.key==='tb_myBooks'||e.key==='tb_bookView'){readMine();paint(false)}});
  function setNum(id,text,bump){var el=document.getElementById(id);if(el.textContent!==text){el.textContent=text;if(bump){el.classList.remove('bump');void el.offsetWidth;el.classList.add('bump')}}}
  function ageText(ms){var s=Math.max(0,Math.round(ms/1000));if(s<60)return s+'s';var m=Math.round(s/60);if(m<60)return m+' min';return Math.floor(m/60)+'h '+(m%60)+'m'}
  function tickBars(){var t=now();Array.prototype.slice.call(document.querySelectorAll('[data-seen]')).forEach(function(l){l.textContent=(l.getAttribute('data-kind')==='seen'?'Confirmed ':'Received here ')+ageText(t-Number(l.getAttribute('data-seen')))+' ago'});
    var ages=visible().map(function(r){return t-(isFinite(r.observedAt)&&r.observedAt?r.observedAt:r.deliveredAt)}).sort(function(a,b){return a-b});var ag=document.getElementById('s-age');if(ag)ag.textContent=ages.length?ageText(ages[Math.floor(ages.length/2)]):'—'}
  function receive(snap){
    if(!snap||!Array.isArray(snap.rows))return;
    if(isFinite(snap.serverAt)){clock={at:Math.max(now(),snap.serverAt),local:performance.now()}}
    if(isFinite(snap.heldBack))held=snap.heldBack;
    if(snap.type!=='delta')rows=new Map();
    if(Array.isArray(snap.removed))snap.removed.forEach(function(id){rows.delete(id)});
    snap.rows.filter(valid).forEach(function(r){rows.set(r.id,r)});
    document.getElementById('updated').textContent='UPDATED '+ptTime(now());
    paint(true);
    if(snap.ack){try{fetch('/api/opportunities/ack',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ack:snap.ack,renderMs:0}),keepalive:true})}catch(e){}}
  }
  function connect(){
    if(es)es.close();if(document.hidden)return;
    var c=es=new EventSource('/api/opportunities/stream');
    c.onopen=function(){if(es!==c)return;connEl.textContent='live';dot.classList.add('on')};
    c.onerror=function(){if(es!==c)return;connEl.textContent='reconnecting';dot.classList.remove('on')};
    c.addEventListener('opportunities',function(ev){if(es!==c)return;try{var s=JSON.parse(ev.data);if(isFinite(s.revision)&&s.revision<revision)return;revision=isFinite(s.revision)?s.revision:revision;receive(s)}catch(e){}});
  }
  readMine();held=seed.heldBack||0;(seed.rows||[]).filter(valid).forEach(function(r){rows.set(r.id,r)});paint(false);
  document.addEventListener('visibilitychange',connect);connect();
  setInterval(function(){tickBars();var t=now();var expired=false;rows.forEach(function(r){if(r.expiresAt<=t)expired=true});if(expired)paint(false)},1000);
})();
`;
