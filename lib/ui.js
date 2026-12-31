// The shell every page shares: fonts, palette, top bar and effects (web/ui). Pages call dress(html, page) or, for the
// captured classic boards, use head() and nav() directly.
import path from 'node:path';
import fsSync from 'node:fs';
import crypto from 'node:crypto';
import { serveFile } from './http.js';

// Runs before the first paint so no page flashes the wrong colours. tb.theme is the choice; the classic boards' own keys mirror it.
// Runs in the head, before the first frame: that is the only moment a page can name its bars for the change it arrives by.
const NAV_JS = "(function(){var R=document.documentElement;function f(e){var v=e.viewTransition;if(!v){R.classList.remove('ux-nav');return}R.classList.add('ux-nav');function off(){R.classList.remove('ux-nav')}v.finished.then(off,off)}addEventListener('pageswap',f);addEventListener('pagereveal',f)})();";
const THEME_JS = '(function(){var K=["tb.theme","ps.theme","hl.theme","bbl.theme"];function rd(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}function get(){for(var i=0;i<K.length;i++){var v=rd(K[i]);if(v==="auto"||v==="dark"||v==="light")return v}return"auto"}function apply(t){if(t==="auto")delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=t}function set(t){try{K.forEach(function(k){localStorage.setItem(k,JSON.stringify(t))})}catch(e){}apply(t)}window.tbTheme={get:get,set:set,apply:apply};apply(get());var fx=rd("ui.fx"),slow=0;try{slow=sessionStorage.getItem("ui.fx.slow")}catch(e){}if(fx==="off"||(slow&&fx!=="on"))document.documentElement.classList.add("ux-still")})();';
// Four pages in the bar; the rest sit in the More menu.
const TABS = [['live', 'Live', '/live'], ['odds', 'Odds', '/board'], ['edges', 'Edges', '/edges'], ['props', 'Props', '/props'], ['bets', 'Bets', '/bets']];
const MORE = [['news', 'News', '/news'], ['performance', 'Performance', '/performance'], ['board', 'Classic board', '/nfl/'], ['mybooks', 'My Books', '/mybooks']];
const FILES = /^\/ui\/((?:(?:ui|live|slip)\.(?:css|js))|fonts\/[a-z-]+\.woff2|ocr\/[a-z-]+(?:\.[a-z]+)*\.(?:js|gz))$/;

// Badge letters where the first two of the name would not do, and a colour for books the catalog has none for.
const BADGE = { circa: ['CI'], pin: ['PI'], '4c': ['4C'], stn: ['ST'], boom: ['BO'], czr: ['CZ'], mgm: ['MG'], sp: ['SP'], wg: ['WG'], wynn: ['WY'], dk: ['DK'], fd: ['FD'], bet365: ['365'], betonline: ['BO'], hardrock: ['HR'], betr: ['br'], bovada: ['BV'], '1xbet': ['1X'],
  ps3838: ['PS', '#E8590C'], betrivers: ['BR', '#1C4FA0'], fanatics: ['FA', '#C4122F'], ballybet: ['BB', '#D6202B'], betparx: ['PX', '#7A1FA2'], fliff: ['FL', '#6C4DF6'], espnbet: ['EB', '#D5001C'], thescore: ['SC', '#2B5CE6'], unibet: ['UN', '#147B45'], kalshi: ['KA', '#09C285'], polymarket: ['PM', '#2D5BFF'], prophetx: ['PX', '#4338CA'], betus: ['US', '#0B63CE'], mybookie: ['MB', '#E07A1F'], bookmaker: ['BM', '#A61E1E'], lowvig: ['LV', '#2F6F9F'], bet105: ['105', '#1E7F6E'], williamhill: ['WH', '#1D3F72'], pointsbet: ['PB', '#E0342B'], betway: ['BW', '#3B3F46'], tipico: ['TI', '#B3151B'], stake: ['SK', '#1F4F6B'] };

export function createUi({ root }) {
  const dir = path.join(root, 'web/ui');
  // What a book badge needs on any page: its name, the letters and colour of the badge, and its site when the catalog has one.
  const BOOKS = JSON.stringify(Object.fromEntries(JSON.parse(fsSync.readFileSync(path.join(root, 'lib/catalog/football-books.json'), 'utf8')).map((b) => [b.key, { n: b.name, ...(BADGE[b.key] ? { i: BADGE[b.key][0] } : {}), ...(b.color || BADGE[b.key]?.[1] ? { c: b.color || BADGE[b.key][1] } : {}), ...(/^https:/.test(b.site || '') ? { u: b.site } : {}) }]))).replace(/</g, '\\u003c');
  const ver = (f) => { try { return Math.round(fsSync.statSync(path.join(dir, f)).mtimeMs).toString(36); } catch { return '0'; } };
  const version = () => ver('ui.css') + ver('ui.js') + ver('live.css') + ver('live.js') + ver('slip.css') + ver('slip.js');   // part of the cache key for pages rendered through serveFile
  const head = () => `${ICON_HEAD}<script>${THEME_JS}</script><script>${NAV_JS}</script><link rel="preload" href="/ui/fonts/geist.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/ui/fonts/archivo-wide.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/ui/ui.css?v=${ver('ui.css')}"><script src="/ui/ui.js?v=${ver('ui.js')}" defer></script><link rel="stylesheet" href="/ui/live.css?v=${ver('live.css')}"><script src="/ui/live.js?v=${ver('live.js')}" defer></script><link rel="stylesheet" href="/ui/slip.css?v=${ver('slip.css')}"><script>window.TB_BOOKS=${BOOKS}</script><script src="/ui/slip.js?v=${ver('slip.js')}" defer></script>`;
  // One app icon on every page, and one name. The icon URLs carry a hash of the files, so a browser, a home screen or an
  // installed app holding the old mark at the old URL has to fetch the new one; the bare URLs are revalidated every time.
  const icons = path.join(dir, 'icons');
  const ICON_FILES = { '/icon.svg': 'icon.svg', '/favicon.ico': 'icon.svg', '/icons/icon.svg': 'icon.svg', '/icons/icon-192.png': 'icon-192.png', '/icons/icon-512.png': 'icon-512.png', '/icons/icon-maskable-512.png': 'icon-maskable-512.png', '/icons/apple-touch-icon.png': 'apple-touch-icon.png' };
  const iconV = (() => { const h = crypto.createHash('sha1'); for (const f of ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) { try { h.update(fsSync.readFileSync(path.join(icons, f))); } catch {} } return h.digest('hex').slice(0, 10); })();
  const iconUrl = (u) => `${u}?v=${iconV}`;
  const ICON_HEAD = `<link rel="icon" href="${iconUrl('/icon.svg')}" type="image/svg+xml"><link rel="icon" href="${iconUrl('/icons/icon-192.png')}" sizes="192x192" type="image/png"><link rel="apple-touch-icon" href="${iconUrl('/icons/apple-touch-icon.png')}"><link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="THE.BOARD"><meta name="application-name" content="THE.BOARD"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="theme-color" content="#0A0B0F" media="(prefers-color-scheme: dark)"><meta name="theme-color" content="#F4F5F7" media="(prefers-color-scheme: light)">`;
  // Pages that bring their own icon, manifest or home-screen name lose them, so head() is the only set.
  const stripIcons = (s) => s.replace(/<link\b[^>]*\brel=["']?(?:shortcut icon|icon|apple-touch-icon|manifest)["']?[^>]*>/gi, '').replace(/<meta\b[^>]*\bname=["']?(?:apple-mobile-web-app-title|application-name|mobile-web-app-capable|apple-mobile-web-app-capable|theme-color)["']?[^>]*>/gi, '');
  const ICON_SET = [{ src: iconUrl('/icon.svg'), sizes: 'any', type: 'image/svg+xml', purpose: 'any' }, { src: iconUrl('/icons/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: iconUrl('/icons/icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: iconUrl('/icons/icon-maskable-512.png'), sizes: '512x512', type: 'image/png', purpose: 'maskable' }];
  // The site's manifest, and the old per-sport ones: an app installed from /nfl/ keeps its own address and scope (that is
  // how the phone knows it is the same app) but takes the new name and icon the next time it checks.
  function manifest(sport) {
    const base = JSON.parse(fsSync.readFileSync(path.join(icons, 'manifest.webmanifest'), 'utf8'));
    let m = { id: base.start_url, ...base, icons: ICON_SET };
    if (sport) { let o = {}; try { o = JSON.parse(fsSync.readFileSync(path.join(root, 'original/frontend', sport, 'manifest.webmanifest'), 'utf8')); } catch { return null; } m = { ...o, name: base.name, short_name: base.short_name, background_color: base.background_color, theme_color: base.theme_color, icons: ICON_SET }; }
    return JSON.stringify(m);
  }
  function serveIcon(req, res, url) {
    const p = url.pathname, sm = p.match(/^\/(nfl|ncaaf|mlb|nhl)(\/.*)$/), rest = sm ? sm[2] : p;
    if (rest === '/manifest.webmanifest') {
      const body = manifest(sm ? sm[1] : null); if (!body) return false;
      res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(req.method === 'HEAD' ? undefined : body); return true;
    }
    const f = ICON_FILES[rest]; if (!f || (sm && rest === '/favicon.ico')) return false;
    serveFile(req, res, path.join(icons, f), url.searchParams.get('v') === iconV ? { immutable: true } : { maxAge: 0, headers: { 'Cache-Control': 'no-cache' } }); return true;
  }
  // Line icons for the phone's tab bar and sheet (24px grid, drawn with the text colour). Hidden on a desktop bar, which is words only.
  const ICONS = {
    live: '<rect x="3.2" y="6" width="17.6" height="12" rx="6"/><path d="M12 6v12"/><circle cx="12" cy="12" r="2.3"/>',
    odds: '<rect x="3.5" y="5" width="17" height="14" rx="3.2"/><path d="M3.5 10.2h17M10.2 10.2V19"/>',
    edges: '<path d="M4 16.5l5-5.2 4 3.9 7-8.2"/><path d="M15.2 7h4.8v4.8"/>',
    props: '<circle cx="12" cy="8.2" r="3.6"/><path d="M5 20c.9-3.7 3.7-5.6 7-5.6s6.1 1.9 7 5.6"/>',
    more: '<circle cx="5.8" cy="12" r="1.35" fill="currentColor"/><circle cx="12" cy="12" r="1.35" fill="currentColor"/><circle cx="18.2" cy="12" r="1.35" fill="currentColor"/>',
    bets: '<path d="M6 4h12v16.2l-2.4-1.6-2.4 1.6-2.4-1.6-2.4 1.6L6 18.6z"/><path d="M9.3 9h5.4M9.3 12.8h3.6"/>',
    news: '<path d="M5.5 4.5h10.5a2 2 0 012 2v13H7.5a2 2 0 01-2-2z"/><path d="M9 9h6M9 12.5h6M9 16h3.5"/>',
    performance: '<path d="M5.5 19v-7M12 19V5M18.5 19v-9.5"/>',
    board: '<rect x="4" y="4.5" width="16" height="15" rx="3"/><path d="M4 9.5h16M9.5 9.5v10"/>',
    mybooks: '<path d="M5.5 5.8A2 2 0 017.5 4H18v14H7.5a2 2 0 00-2 2z"/><path d="M5.5 18V5.8M9.2 8.2h5.6"/>',
  };
  const ic = (k) => `<svg class="tbn-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
  function nav(page, { sport = '', admin = '' } = {}) {
    const tabs = TABS.map(([k, label, href]) => `<a href="${href}" data-t="${k}"${k === page ? ' aria-current="page"><i class="tbn-m" aria-hidden="true"></i>' : '>'}${ic(k)}<span>${label}</span></a>`).join('');
    // A page that lives in the menu lights More, and is marked current inside it.
    const inMore = MORE.some(([k]) => k === page);
    const more = `<details class="tbn-more"${inMore ? ' data-on' : ''}><summary>${inMore ? '<i class="tbn-m" aria-hidden="true"></i>' : ''}${ic('more')}<span>More</span></summary><div>${MORE.map(([k, label, href]) => `<a href="${href}" data-t="${k}"${k === page ? ' aria-current="page"' : ''}>${ic(k)}<span>${label}</span></a>`).join('')}</div></details>`;
    const title = [...TABS, ...MORE].find(([k]) => k === page)?.[1] || '';
    return `<div id="tbn" role="banner" data-page="${page}"${sport ? ` data-sport="${sport}"` : ''}><a class="tbn-b" href="/board" aria-label="THE.BOARD home"><svg viewBox="0 0 64 64" aria-hidden="true"><rect x=".75" y=".75" width="62.5" height="62.5" rx="14.5" fill="#0D1019" stroke="rgb(255 255 255/.16)" stroke-width="1.5"/><path d="M24.5 13H39.5L56 56H8Z" fill="#F5B301" fill-opacity=".24"/><rect x="21" y="9.5" width="22" height="4.5" rx="2.25" fill="#FFC72E"/><g fill="#F5F5F7"><rect x="14.5" y="22.5" width="20" height="7" rx="2.2"/><rect x="14.5" y="32.5" width="20" height="7" rx="2.2"/><rect x="14.5" y="42.5" width="20" height="7" rx="2.2" opacity=".5"/><rect x="38" y="22.5" width="11.5" height="7" rx="2.2" opacity=".5"/><rect x="38" y="42.5" width="11.5" height="7" rx="2.2" opacity=".5"/></g><rect x="38" y="32.5" width="11.5" height="7" rx="2.2" fill="#30D17B"/></svg><span>THE<b>.</b>BOARD</span></a><span class="tbn-t" aria-hidden="true">${title}</span><nav aria-label="Pages">${tabs}${more}</nav><div class="tbn-r">${admin ? `<a href="${admin}" aria-label="Admin Center">Admin</a>` : ''}<button type="button" id="uiFx" aria-label="Motion" aria-pressed="true"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.2l1.5 4.3 4.3 1.5-4.3 1.5L8 12.8 6.5 8.5 2.2 7l4.3-1.5z"/><path d="M12.9 10.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></svg></button><button type="button" id="uiTheme" aria-label="Theme"></button></div></div>`;
  }
  // A page of ours: mark it for the shared palette, and fill its two placeholders.
  const dress = (html, page, opts) => stripIcons(html).replace(/<html lang="en">/, '<html lang="en" class="ui">').replace('<!--ui:head-->', head).replace('<!--ui:nav-->', () => nav(page, opts));
  function handle(req, res, { url }) {
    const m = url.pathname.match(FILES); if (!m) return false;
    serveFile(req, res, path.join(dir, m[1]), m[1].endsWith('woff2') || url.searchParams.has('v') ? { immutable: true } : { maxAge: m[1].startsWith('ocr/') ? 2592000 : 300 }); return true;
  }
  return { head, nav, dress, handle, version, serveIcon, stripIcons, iconV };
}
