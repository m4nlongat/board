// Serves the captured front end exactly as the original did: per-sport shells + hashed bundles, root pages, shared scripts.
import path from 'node:path';
import { serveFile, safeJoin, fileExists, redirect, html } from './http.js';
import { PATCH_V, PATCH_CSS, DEEPLINK_JS, patchedBundle, patchBundle, themeJs } from './bundlepatch.js';

export const SPORTS = ['nfl', 'ncaaf', 'mlb', 'nhl'];
const OLD_OWNER = '1363869ffc4dc16149c51bda5946ac94';

export function createFrontend({ root, ownerPath, ui }) {
  const FE = path.join(root, 'original', 'frontend');
  const ICONS = path.join(root, 'web', 'ui', 'icons');
  const rewriteOwner = (s) => (ownerPath ? s.split(OLD_OWNER).join(ownerPath) : s);

  // The shared header gets the owner-only Admin link injected server-side when the viewer is the owner.
  function shell(sport, { owner }) {
    return (src) => {
      let s = src;
      // The shared top bar (lib/ui.js) links every page; the board's own bar becomes the row under it, with sports and sections.
      s = s.replace('<a class="xedge" href="/edges">Edges</a>', owner && ownerPath ? `<a class="xadm" href="/owner-${ownerPath}" aria-label="Admin Center">Admin</a>` : '');
      s = s.replace(/<body[^>]*>/i, (b) => `${b}${ui.nav('board', { sport })}`);
      // Patched bundles get a new URL so a cached copy of the original is not reused; see bundlepatch.js.
      s = s.replace(/(<script src="_b\/)([0-9a-f]+\.js)(")/, (m, a, f, z) => (patchedBundle(`${sport}/_b/${f}`) ? `${a}${f}?p=${PATCH_V}${z}` : m));
      s = s.replace('</head>', () => `${PATCH_CSS}${ui.head()}</head>`);
      if (sport === 'nhl' || sport === 'mlb') s = s.replace(/<head>/i, (h) => `${h}${DEEPLINK_JS}`);
      s = s.replace(/<head>/i, (h) => `${h}${themeJs(sport)}`);
      return s;
    };
  }

  async function handle(req, res, ctx) {
    const { pathname } = ctx.url;
    if (pathname === '/') return redirect(res, '/nfl/'), true;

    // Sport apps: /nfl/, /nfl/_b/<hash>.js, /nfl/icons/*, /nfl/manifest.webmanifest, /nfl/sw.js
    const m = pathname.match(/^\/(nfl|ncaaf|mlb|nhl)(\/.*)?$/);
    if (m) {
      const sport = m[1], rest = m[2] || '';
      if (rest === '') return redirect(res, `/${sport}/`, 301), true;
      if (rest === '/') {
        const file = path.join(FE, sport, 'index.html');
        return serveFile(req, res, file, { maxAge: 0, headers: { 'Cache-Control': 'no-cache' }, transform: shell(sport, ctx), variant: (ctx.owner ? 'owner' : 'guest') + ui.version() });
      }
      if (rest.startsWith('/api/')) return false; // handled by the sport API
      const file = safeJoin(path.join(FE, sport), rest);
      const rel = `${sport}${rest}`;
      // The app icon is one mark for every sport (web/ui/icons); the captured per-sport icons stay untouched underneath.
      if (rest.startsWith('/icons/')) { const own = safeJoin(ICONS, rest.slice('/icons/'.length)); if (own && fileExists(own)) return serveFile(req, res, own, { maxAge: 3600 }); }
      if (file && fileExists(file) && patchedBundle(rel)) return serveFile(req, res, file, { immutable: true, transform: (src) => patchBundle(rel, src), variant: `p${PATCH_V}` });
      if (file && fileExists(file)) return serveFile(req, res, file, { immutable: rest.startsWith('/_b/'), maxAge: rest.startsWith('/icons/') ? 86400 : 600 });
      return false;
    }

    // Shared scripts and root assets
    if (pathname.startsWith('/_board/')) {
      const file = safeJoin(path.join(FE, 'root', '_board'), pathname.slice('/_board/'.length));
      if (file && fileExists(file)) return serveFile(req, res, file, { maxAge: 600 });
      return false;
    }
    const rootFiles = { '/icon.svg': 'icon.svg', '/favicon.ico': 'icon.svg', '/manifest.webmanifest': 'manifest.webmanifest', '/icons/icon-192.png': 'icon-192.png', '/icons/icon-512.png': 'icon-512.png', '/icons/apple-touch-icon.png': 'apple-touch-icon.png' };
    if (pathname in rootFiles) return serveFile(req, res, path.join(ICONS, rootFiles[pathname]), { maxAge: 3600 });
    if (pathname === '/sw.js') return serveFile(req, res, path.join(FE, 'root', 'sw.js'), { maxAge: 0 });
    // Two captured pages of the original, wearing the shared bar, type and palette.
    const wear = (page) => (src) => { let s = rewriteOwner(src).replace(/<header[\s\S]*?<\/header>/, '').replace('</head>', '<!--ui:head--></head>').replace('<body>', page === 'account' ? '<body class="acct"><!--ui:nav-->' : '<body><!--ui:nav-->');
      const L = page === 'account' ? '<p class="links2"><a class="button secondary" href="/opportunities">Opportunities</a><a class="button secondary" href="/nfl/#bets">My bets</a></p></div><p id="notice"' : null;
      if (L) s = s.replace('</div><p id="notice"', L); else s = s.replace('<a href="#op-alerts">Set your alerts ↗</a>', '<a href="#op-alerts">Set your alerts</a> · <a href="/account">Account</a>').replace(/<strong id="op-(total|best)"/g, '$& data-roll');
      return ui.dress(s, page); };
    if (pathname === '/account') return serveFile(req, res, path.join(FE, 'root', 'account.html'), { maxAge: 0, transform: wear('account'), variant: ui.version() });
    if (pathname === '/opportunities') return serveFile(req, res, path.join(FE, 'root', 'opportunities.html'), { maxAge: 0, transform: wear('opportunities'), variant: ui.version() });
    return false;
  }
  return { handle, FE, rewriteOwner };
}
