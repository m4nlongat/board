// Serve-time patches to the captured board bundles. The files under original/frontend/*/_b/ stay exactly as captured;
// these exact-string edits are applied when a bundle is served, and the shell asks for the bundle with ?p=<PATCH_V>
// so a browser holding the old (immutable) copy fetches the patched one. A patch whose target is missing is skipped
// and logged once, so an updated bundle degrades to the original behaviour instead of breaking.

export const PATCH_V = '4';

// Move one whole line (`cut`, matched at its start) to just after another line (`after`, matched at its start).
function moveLine(src, cut, after, addClass) {
  const lines = src.split('\n');
  const i = lines.findIndex((l) => l.startsWith(cut)), j = lines.findIndex((l) => l.startsWith(after));
  if (i < 0 || j < 0 || lines.filter((l) => l.startsWith(cut)).length !== 1 || lines.filter((l) => l.startsWith(after)).length !== 1) return null;
  let line = lines[i];
  if (addClass) line = line.replace('<td>', `<td class="${addClass}">`);
  lines.splice(i, 1);
  lines.splice(lines.findIndex((l) => l.startsWith(after)) + 1, 0, line);
  return lines.join('\n');
}
function once(src, a, b) { return src.split(a).length === 2 ? src.replace(a, b) : null; }

// Tickets/money bars from the game's Action Network splits (home and over side). NHL has no splits column, so it gets one
// after Best; every phone card gets a Tickets row and a Money row.
const SPL_FN = `function tbxSpl(g,m,s1,s2,ph){var x=g.splits&&g.splits[m];if(!x||(x.tix==null&&x.money==null))return ph?'':'<span class="px na">—</span>';
var a=function(v,s){return v==null?null:(s==='home'||s==='over'?v:100-v)};var nm=function(s){return s==='over'?'Over':s==='under'?'Under':(g[s]&&g[s].name)||s};
var ab=function(s){return s==='over'?'O':s==='under'?'U':(g[s]&&(g[s].abbr||g[s].name))||s};
var bar=function(v,lab){if(v==null)return '';var o=100-v,t=lab+': '+esc(nm(s1))+' '+v+'% / '+esc(nm(s2))+' '+o+'%';
return ph?'<div class="tbx-phr" title="'+t+'"><span>'+lab+'</span><div class="tbx-bar"><i style="width:'+Math.max(v,30)+'%">'+esc(ab(s1))+' '+v+'%</i><i>'+o+'% '+esc(ab(s2))+'</i></div></div>'
:'<div class="tbx-bar" title="'+t+'"><i style="width:'+Math.max(v,22)+'%">'+v+'%</i><i>'+o+'%</i></div>'};
return '<div class="'+(ph?'tbx-ph':'tbx-splc')+'">'+bar(a(x.tix,s1),'Tickets')+bar(a(x.money,s1),'Money')+'</div>'}
`;
// Tickets and money (Action Network's public betting splits) sit right after Move instead of after 30+ book columns.
const footballSplits = (src) => {
  let s = once(src, '<th>Tickets · money</th></tr></thead>', '</tr></thead>'); if (s == null) return null;
  s = once(s, '<th>Move</th>${books.map((b) => `<th data-bk=', '<th>Move</th><th class="tbx-spl">Tickets · money</th>${books.map((b) => `<th data-bk='); if (s == null) return null;
  s = moveLine(s, '      <td><div class="spl">', '      <td><div class="meta mvc">', 'tbx-spl'); if (s == null) return null;
  // Phone cards: the wide table is hidden, so each game card gets its own Tickets and Money bars above the footer.
  s = once(s, '${row(g.home, \'home\', s2)}<button type="button" class="br-f"', '${row(g.home, \'home\', s2)}${tbxSpl(g, mkt, s1, s2, true)}<button type="button" class="br-f"'); if (s == null) return null;
  return SPL_FN + s;
};
const mlbSplits = (src) => {
  let s = once(src, '<th>Tickets · money</th><th>Wind</th></tr>`;', '<th>Wind</th></tr>`;'); if (s == null) return null;
  s = once(s, '<th>Move</th>${books.map((k) => `<th data-bk=', '<th>Move</th><th class="tbx-spl">Tickets · money</th>${books.map((k) => `<th data-bk='); if (s == null) return null;
  s = moveLine(s, '      <td>${oddsSplitCell(g, O, mkt)}</td>', '      <td><div class="odds-bt-mv">', 'tbx-spl'); if (s == null) return null;
  // Phone cards: Tickets and Money bars above the footer (the splits live on the odds record, keyed ml/rl/t).
  s = once(s, '${side(\'away\', s1)}${side(\'home\', s2)}${foot}</div>', '${side(\'away\', s1)}${side(\'home\', s2)}${tbxSpl({ splits: O?.splits, away: oddsTeam(g, \'away\'), home: oddsTeam(g, \'home\') }, mkt, s1, s2, true)}${foot}</div>'); if (s == null) return null;
  return SPL_FN + s;
};

const nhlSplits = (src) => {
  let s = once(src, `<th>Best</th>'+books.map(b=>'<th data-bk=`, `<th>Best</th><th class="tbx-spl">Tickets · money</th>'+books.map(b=>'<th data-bk=`); if (s == null) return null;
  s = once(s, `+vsHTML(g,s1,s2,b1,b2)+'</td>'
   +books.map(`, `+vsHTML(g,s1,s2,b1,b2)+'</td>'
   +'<td class="tbx-spl">'+tbxSpl(g,m,s1,s2)+'</td>'
   +books.map(`); if (s == null) return null;
  s = once(s, `+vsHTML(g,'away','home',bestOf(g,'ml','away'),bestOf(g,'ml','home'))+'<div class="nb-f">'`, `+vsHTML(g,'away','home',bestOf(g,'ml','away'),bestOf(g,'ml','home'))+tbxSpl(g,m,s1,s2,true)+'<div class="nb-f">'`); if (s == null) return null;
  return SPL_FN + s;
};

const PATCHES = {
  'nhl/_b/7f7d4fb8e9f4.js': [['splits column after Best', nhlSplits]],
  'nfl/_b/2d18c9b0639e.js': [['splits column after Move', footballSplits]],
  'ncaaf/_b/db81a14c3a8b.js': [['splits column after Move', footballSplits]],
  'mlb/_b/5060568ea5fa.js': [['splits column after Move', mlbSplits]],
};
export const patchedBundle = (rel) => Object.hasOwn(PATCHES, rel);
const warned = new Set();
export function patchBundle(rel, src) {
  let s = src;
  for (const [name, fn] of PATCHES[rel] || []) {
    const out = fn(s);
    if (out == null) { if (!warned.has(rel + name)) { warned.add(rel + name); console.warn(`[bundlepatch] ${rel}: "${name}" target not found; served unpatched`); } continue; }
    s = out;
  }
  return s;
}

// Focus mode hides the board's last column (it used to be tickets); keep hiding tickets and show the last book again.
export const PATCH_CSS = `<style id="tbx-patch">
.board-focus .bt .tbx-spl,.board-focus .odds-bt .tbx-spl{display:none}
.board-focus .bt th:last-child:not(.tbx-spl),.board-focus .bt td:last-child:not(.tbx-spl){display:table-cell}
.board-focus .odds-bt th:nth-last-child(2):not(.tbx-spl),.board-focus .odds-bt td:nth-last-child(2):not(.tbx-spl){display:table-cell}
.bt th.tbx-spl,.odds-bt th.tbx-spl{min-width:120px}
th.tbx-spl{min-width:120px}
.tbx-splc{display:flex;flex-direction:column;gap:4px;min-width:112px}
.tbx-bar{display:flex;height:16px;border-radius:5px;overflow:hidden;background:var(--fill,rgba(127,127,127,.15));font:600 10px/16px inherit}
.tbx-bar i{display:flex;align-items:center;padding:0 6px;font-style:normal;white-space:nowrap}
.tbx-bar i:first-child{background:var(--ink,#eee);color:var(--surface,#111)}
.tbx-bar+.tbx-bar i:first-child{background:color-mix(in srgb,var(--ink,#eee) 55%,transparent)}
.tbx-bar i:last-child{margin-left:auto}
.tbx-ph{display:grid;gap:5px;padding:8px 14px 2px}
.tbx-phr+.tbx-phr .tbx-bar i:first-child{background:color-mix(in srgb,var(--ink,#eee) 55%,transparent)}
.tbx-phr{display:grid;grid-template-columns:58px 1fr;align-items:center;gap:8px;font-size:11px}
.tbx-phr>span{color:var(--muted,#888);font-weight:600;text-transform:uppercase;letter-spacing:.04em;font-size:10px}
.tbx-ph .tbx-bar{height:20px;font-size:11px;line-height:20px}
/* Phones: the sport tabs, Odds, menu and Edges share one row; tighten them so no tab hides behind Odds. */
@media(max-width:560px){#xsport{gap:6px!important}#xsport .xseg{flex:1 1 auto!important;min-width:0!important;overflow-x:auto;scrollbar-width:none}
#xsport .xseg::-webkit-scrollbar{display:none}#xsport .xseg a{padding-left:8px!important;padding-right:8px!important}
#xsport .xedge{padding:0 9px!important;min-height:36px!important}#xsport .xedge:before{display:none!important}}
@media(max-width:420px){#xsport .brand{display:none!important}#xsport .xseg a{padding-left:6px!important;padding-right:6px!important}}
</style>`;

// NHL and MLB have no #game/<id> route; the odds board links there, so open the game once the board's openGame exists.
export const DEEPLINK_JS = `<script>(function(){var m=/^#game\\/([^/?#]+)/.exec(location.hash);if(!m)return;var id=decodeURIComponent(m[1]),n=0;
function go(){if(typeof openGame==='function'&&document.readyState==='complete'){setTimeout(function(){try{openGame(id)}catch(e){}},400);return}if(++n<150)setTimeout(go,100)}go();})();</script>`;

// One theme across the odds board and the classic boards. The odds board saves tb.theme; each classic board keeps
// its own key (nfl ps.theme, ncaaf hl.theme, mlb bbl.theme). Before a classic bundle reads its key, copy tb.theme
// into it; when its theme button is clicked, copy the result back. NHL has no button, so it just applies tb.theme.
const THEME_KEYS = { nfl: 'ps.theme', ncaaf: 'hl.theme', mlb: 'bbl.theme' };
export const themeJs = (sport) => `<script>(function(){var K=${JSON.stringify(THEME_KEYS[sport] || '')},A=['tb.theme','ps.theme','hl.theme','bbl.theme'];
function rd(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}
var t=rd('tb.theme');if(t==='auto'||t==='dark'||t==='light'){if(K){try{localStorage.setItem(K,JSON.stringify(t))}catch(e){}}else if(t==='auto')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=t;}
else if(K&&rd(K)==null){try{localStorage.setItem(K,'"auto"')}catch(e){}}   // no choice made yet: follow the system like every other page, where NFL and NCAAF would fall back to dark
if(K)document.addEventListener('click',function(e){if(!e.target.closest||!e.target.closest('#themeBtn'))return;setTimeout(function(){var v=rd(K);if(v!=='auto'&&v!=='dark'&&v!=='light')return;try{A.forEach(function(k){localStorage.setItem(k,JSON.stringify(v))})}catch(e){}},0)});})();</script>`;
