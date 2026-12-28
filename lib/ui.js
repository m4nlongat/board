// The shell every page shares: fonts, palette, top bar and effects (web/ui). Pages call dress(html, page) or, for the
// captured classic boards, use head() and nav() directly.
import path from 'node:path';
import fsSync from 'node:fs';
import { serveFile } from './http.js';

// Runs before the first paint so no page flashes the wrong colours. tb.theme is the choice; the classic boards' own keys mirror it.
const THEME_JS = '(function(){var K=["tb.theme","ps.theme","hl.theme","bbl.theme"];function rd(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}function get(){for(var i=0;i<K.length;i++){var v=rd(K[i]);if(v==="auto"||v==="dark"||v==="light")return v}return"auto"}function apply(t){if(t==="auto")delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=t}function set(t){try{K.forEach(function(k){localStorage.setItem(k,JSON.stringify(t))})}catch(e){}apply(t)}window.tbTheme={get:get,set:set,apply:apply};apply(get());var fx=rd("ui.fx"),slow=0;try{slow=sessionStorage.getItem("ui.fx.slow")}catch(e){}if(fx==="off"||(slow&&fx!=="on"))document.documentElement.classList.add("ux-still")})();';
// Three pages in the bar; the rest sit in the More menu.
const TABS = [['odds', 'Odds', '/board'], ['edges', 'Edges', '/edges'], ['props', 'Props', '/props']];
const MORE = [['news', 'News', '/news'], ['performance', 'Performance', '/performance'], ['board', 'Classic board', '/nfl/'], ['mybooks', 'My Books', '/mybooks']];
const FILES = /^\/ui\/((?:(?:ui|live)\.(?:css|js))|fonts\/[a-z-]+\.woff2)$/;

export function createUi({ root }) {
  const dir = path.join(root, 'web/ui');
  const ver = (f) => { try { return Math.round(fsSync.statSync(path.join(dir, f)).mtimeMs).toString(36); } catch { return '0'; } };
  const version = () => ver('ui.css') + ver('ui.js') + ver('live.css') + ver('live.js');   // part of the cache key for pages rendered through serveFile
  const head = () => `<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><script>${THEME_JS}</script><link rel="preload" href="/ui/fonts/geist.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/ui/fonts/archivo-wide.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/ui/ui.css?v=${ver('ui.css')}"><script src="/ui/ui.js?v=${ver('ui.js')}" defer></script><link rel="stylesheet" href="/ui/live.css?v=${ver('live.css')}"><script src="/ui/live.js?v=${ver('live.js')}" defer></script>`;
  function nav(page, { sport = '', admin = '' } = {}) {
    const tabs = TABS.map(([k, label, href]) => `<a href="${href}" data-t="${k}"${k === page ? ' aria-current="page"><i class="tbn-m" aria-hidden="true"></i>' : '>'}${label}</a>`).join('');
    // A page that lives in the menu lights More, and is marked current inside it.
    const inMore = MORE.some(([k]) => k === page);
    const more = `<details class="tbn-more"${inMore ? ' data-on' : ''}><summary>${inMore ? '<i class="tbn-m" aria-hidden="true"></i>' : ''}More</summary><div>${MORE.map(([k, label, href]) => `<a href="${href}" data-t="${k}"${k === page ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</div></details>`;
    return `<div id="tbn" role="banner" data-page="${page}"${sport ? ` data-sport="${sport}"` : ''}><a class="tbn-b" href="/board" aria-label="THE.BOARD home"><svg viewBox="0 0 64 64" aria-hidden="true"><rect x=".75" y=".75" width="62.5" height="62.5" rx="14.5" fill="#0D1019" stroke="rgb(255 255 255/.16)" stroke-width="1.5"/><path d="M24.5 13H39.5L56 56H8Z" fill="#F5B301" fill-opacity=".24"/><rect x="21" y="9.5" width="22" height="4.5" rx="2.25" fill="#FFC72E"/><g fill="#F5F5F7"><rect x="14.5" y="22.5" width="20" height="7" rx="2.2"/><rect x="14.5" y="32.5" width="20" height="7" rx="2.2"/><rect x="14.5" y="42.5" width="20" height="7" rx="2.2" opacity=".5"/><rect x="38" y="22.5" width="11.5" height="7" rx="2.2" opacity=".5"/><rect x="38" y="42.5" width="11.5" height="7" rx="2.2" opacity=".5"/></g><rect x="38" y="32.5" width="11.5" height="7" rx="2.2" fill="#FF453A"/></svg><span>THE<b>.</b>BOARD</span></a><nav aria-label="Pages">${tabs}${more}</nav><div class="tbn-r">${admin ? `<a href="${admin}" aria-label="Admin Center">Admin</a>` : ''}<button type="button" id="uiFx" aria-label="Light effects" aria-pressed="true"><svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.2l1.5 4.3 4.3 1.5-4.3 1.5L8 12.8 6.5 8.5 2.2 7l4.3-1.5z"/><path d="M12.9 10.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></svg></button><button type="button" id="uiTheme" aria-label="Theme"></button></div></div>`;
  }
  // A page of ours: mark it for the shared palette, and fill its two placeholders.
  const dress = (html, page, opts) => html.replace(/<html lang="en">/, '<html lang="en" class="ui">').replace('<!--ui:head-->', head).replace('<!--ui:nav-->', () => nav(page, opts));
  function handle(req, res, { url }) {
    const m = url.pathname.match(FILES); if (!m) return false;
    serveFile(req, res, path.join(dir, m[1]), m[1].endsWith('woff2') || url.searchParams.has('v') ? { immutable: true } : { maxAge: 300 }); return true;
  }
  return { head, nav, dress, handle, version };
}
