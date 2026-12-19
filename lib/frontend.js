// Serves the captured front end exactly as the original did: per-sport shells + hashed bundles, root pages, shared scripts.
import path from 'node:path';
import { serveFile, safeJoin, fileExists, redirect, html } from './http.js';

export const SPORTS = ['nfl', 'ncaaf', 'mlb', 'nhl'];
const OLD_OWNER = '1363869ffc4dc16149c51bda5946ac94';

export function createFrontend({ root, ownerPath }) {
  const FE = path.join(root, 'original', 'frontend');
  const rewriteOwner = (s) => (ownerPath ? s.split(OLD_OWNER).join(ownerPath) : s);

  // The shared header gets the owner-only Admin link injected server-side when the viewer is the owner.
  function shell(sport, { owner }) {
    return (src) => {
      let s = src;
      // Link the odds board (best price, fair line, edge per book) from every sport's top bar.
      s = s.replace('<a class="xedge" href="/edges">Edges</a>', `<a class="xedge" href="/board#${sport}">Odds</a><a class="xedge" href="/edges">Edges</a>`);
      if (owner && ownerPath) s = s.replace('<a class="xedge" href="/edges">Edges</a>', `<a class="xedge" href="/edges">Edges</a><a class="xadm" href="/owner-${ownerPath}" aria-label="Admin Center">Admin</a>`);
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
        return serveFile(req, res, file, { maxAge: 0, headers: { 'Cache-Control': 'no-cache' }, transform: shell(sport, ctx), variant: ctx.owner ? 'owner' : 'guest' });
      }
      if (rest.startsWith('/api/')) return false; // handled by the sport API
      const file = safeJoin(path.join(FE, sport), rest);
      if (file && fileExists(file)) return serveFile(req, res, file, { immutable: rest.startsWith('/_b/'), maxAge: rest.startsWith('/icons/') ? 86400 : 600 });
      return false;
    }

    // Shared scripts and root assets
    if (pathname.startsWith('/_board/')) {
      const file = safeJoin(path.join(FE, 'root', '_board'), pathname.slice('/_board/'.length));
      if (file && fileExists(file)) return serveFile(req, res, file, { maxAge: 600 });
      return false;
    }
    const rootFiles = { '/icon.svg': 'icon.svg', '/manifest.webmanifest': 'manifest.webmanifest', '/sw.js': 'sw.js', '/favicon.ico': null };
    if (pathname in rootFiles) {
      if (!rootFiles[pathname]) return serveFile(req, res, path.join(FE, 'root', 'icon.svg'), { maxAge: 86400 });
      return serveFile(req, res, path.join(FE, 'root', rootFiles[pathname]), { maxAge: pathname === '/sw.js' ? 0 : 3600 });
    }
    // Server-rendered pages (static captures until their renderers land)
    if (pathname === '/account') return serveFile(req, res, path.join(FE, 'root', 'account.html'), { maxAge: 0, transform: rewriteOwner });
    if (pathname === '/opportunities') return serveFile(req, res, path.join(FE, 'root', 'opportunities.html'), { maxAge: 0, transform: rewriteOwner });
    return false;
  }
  return { handle, FE, rewriteOwner };
}
