// Owner sign-in and the Admin Center (Devices / Activity / Security / Proof / Research).
import crypto from 'node:crypto';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { html, json, text, redirect, readBody, parseCookies, cookie, isSecure, clientIp, serveFile } from './http.js';

const SESSION_HOURS = 24 * 7;
const COOKIE = 'tb_owner';

export function createOwner({ root, store, ownerPath, adminCode, sessionSecret, frontend, activity }) {
  const FE = path.join(root, 'original', 'frontend');
  const base = ownerPath ? `/owner-${ownerPath}` : null;
  const secret = sessionSecret || crypto.createHash('sha256').update('owner:' + adminCode + ':' + ownerPath).digest('hex');
  const sign = (s) => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  const attempts = new Map();

  function issue() { const exp = String(Date.now() + SESSION_HOURS * 3600e3); return `${exp}.${sign(exp)}`; }
  function verify(tok) {
    if (!tok || typeof tok !== 'string') return false; const i = tok.indexOf('.'); if (i < 0) return false;
    const exp = tok.slice(0, i), sig = tok.slice(i + 1), good = sign(exp);
    return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good)) && Number(exp) > Date.now();
  }
  const isOwner = (req) => verify(parseCookies(req.headers.cookie)[COOKIE]);
  function allowed(ip) { const now = Date.now(); const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60e3); attempts.set(ip, a); return a.length < 10; }

  async function page(req, res, file, extra = (s) => s) {
    return serveFile(req, res, path.join(FE, 'admin', file), { maxAge: 0, headers: { 'Cache-Control': 'no-store' }, transform: (s) => extra(frontend.rewriteOwner(s)) });
  }

  async function handle(req, res, ctx) {
    const { pathname, searchParams: q } = ctx.url;
    if (!pathname.startsWith('/owner-')) return false;
    if (!base || !(pathname === base || pathname.startsWith(base + '/'))) return json(req, res, 404, { error: 'Not found' }), true;
    const rest = pathname.slice(base.length);
    const noStore = { 'Cache-Control': 'no-store' };

    if (rest === '/login') {
      if (req.method === 'POST') {
        const ip = clientIp(req);
        const form = await readBody(req);
        const code = String(form.code || '').trim();
        // "Code or link": accept the owner link pasted whole.
        const supplied = code.includes('/owner-') ? code : code;
        if (!adminCode) return loginPage(req, res, 'Sign-in is not configured on this server.', 503);
        if (!allowed(ip)) return loginPage(req, res, 'Too many attempts. Try again in 15 minutes.', 429);
        const ok = supplied.length === adminCode.length && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(adminCode));
        if (!ok) { (attempts.get(ip) || attempts.set(ip, []).get(ip)).push(Date.now()); activity?.log(req, { k: 'auth', text: 'Wrong owner code' }); return loginPage(req, res, 'That code did not match.', 401); }
        activity?.log(req, { k: 'auth', text: 'Signed in with the admin code', role: 'owner' });
        return redirect(res, base, 303, { 'Set-Cookie': cookie(COOKIE, issue(), { maxAge: SESSION_HOURS * 3600, secure: isSecure(req) }) }), true;
      }
      return loginPage(req, res, '', 200);
    }
    if (rest === '/logout') return redirect(res, '/', 303, { 'Set-Cookie': cookie(COOKIE, '', { secure: isSecure(req) }) }), true;
    if (!isOwner(req)) return redirect(res, base + '/login', 302), true;

    if (rest === '') return page(req, res, 'admin-part-main.html');
    if (rest === '/proof') return page(req, res, 'proof.html');
    if (rest === '/research') { const sport = ['nfl', 'ncaaf', 'mlb', 'nhl'].includes(q.get('sport')) ? q.get('sport') : 'nhl'; return page(req, res, `research-${sport}.html`); }
    if (rest === '/api/proof') return json(req, res, 200, ctx.proof ? ctx.proof() : { at: Date.now(), sports: {} }), true;
    if (rest === '/api/board') return json(req, res, 200, ctx.admin.board(req)), true;
    if (rest.startsWith('/api/device/')) return json(req, res, 200, ctx.admin.device(decodeURIComponent(rest.slice('/api/device/'.length)), req)), true;
    if (rest === '/api/security') return json(req, res, 200, ctx.admin.security(req)), true;
    if (rest === '/api/export') {
      const fmt = q.get('fmt') === 'csv' ? 'csv' : 'json'; const dev = q.get('dev') || null;
      const out = ctx.admin.export(fmt, dev);
      const name = `the-board-export-${new Date().toISOString().slice(0, 10)}.${fmt}`;
      return (fmt === 'csv' ? text : json)(req, res, 200, out, { 'Content-Disposition': `attachment; filename="${name}"`, ...noStore }), true;
    }
    return json(req, res, 404, { error: 'Not found' }), true;
  }

  async function loginPage(req, res, error, status) {
    const src = await fsp.readFile(path.join(FE, 'root', 'owner-login.html'), 'utf8');
    const out = frontend.rewriteOwner(src).replace('<div class="e"></div>', `<div class="e">${escapeHtml(error)}</div>`);
    return html(req, res, status, out, { 'Cache-Control': 'no-store' }), true;
  }
  return { handle, isOwner, base, COOKIE };
}
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
