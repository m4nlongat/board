// Small HTTP helpers shared by every route: responses, bodies, cookies, static files with gzip + caching.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

export const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.map': 'application/json; charset=utf-8', '.mp4': 'video/mp4',
};
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' };
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|manifest\+json|xml)|image\/svg)/;

export function wantsGzip(req) { return /\bgzip\b/.test(req.headers['accept-encoding'] || ''); }

export function send(req, res, status, body, type, headers = {}) {
  const h = { 'Content-Type': type, ...SECURITY, ...headers };
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  if (req && buf.length > 1024 && COMPRESSIBLE.test(type) && wantsGzip(req) && !h['Content-Encoding']) {
    buf = zlib.gzipSync(buf, { level: 6 }); h['Content-Encoding'] = 'gzip'; h.Vary = h.Vary ? h.Vary + ', Accept-Encoding' : 'Accept-Encoding';
  }
  h['Content-Length'] = buf.length;
  res.writeHead(status, h);
  res.end(req?.method === 'HEAD' ? undefined : buf);
}
export const json = (req, res, status, obj, headers = {}) => send(req, res, status, JSON.stringify(obj), MIME['.json'], { 'Cache-Control': 'no-store', ...headers });
export const html = (req, res, status, body, headers = {}) => send(req, res, status, body, MIME['.html'], { 'Cache-Control': 'no-cache', ...headers });
export const text = (req, res, status, body, headers = {}) => send(req, res, status, body, MIME['.txt'], headers);
export function redirect(res, to, status = 302, headers = {}) { res.writeHead(status, { Location: to, ...SECURITY, ...headers }); res.end(); }
export const notFound = (req, res) => json(req, res, 404, { error: 'Not found' });

export async function readBody(req, limit = 2e6) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 }); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString('utf8');
  const ct = String(req.headers['content-type'] || '');
  if (!raw) return {};
  if (ct.includes('application/json') || /^[\[{]/.test(raw.trim())) { try { return JSON.parse(raw); } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); } }
  if (ct.includes('application/x-www-form-urlencoded')) { const o = {}; for (const [k, v] of new URLSearchParams(raw)) o[k] = v; return o; }
  return { _raw: raw };
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) { const i = part.indexOf('='); if (i < 0) continue; try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {} }
  return out;
}
export function cookie(name, value, { maxAge = 0, path = '/', httpOnly = true, sameSite = 'Lax', secure = false } = {}) {
  let c = `${name}=${encodeURIComponent(value)}; Path=${path}; SameSite=${sameSite}`;
  if (maxAge) c += `; Max-Age=${maxAge}; Expires=${new Date(Date.now() + maxAge * 1000).toUTCString()}`; else if (value === '') c += '; Max-Age=0';
  if (httpOnly) c += '; HttpOnly'; if (secure) c += '; Secure';
  return c;
}
export const isSecure = (req) => /https/.test(String(req.headers['x-forwarded-proto'] || '')) || !!req.socket?.encrypted;
export function clientIp(req) {
  for (const h of ['x-real-ip', 'x-forwarded-for', 'cf-connecting-ip']) { const v = req.headers[h]; if (v) return String(v).split(',')[0].trim(); }
  return (req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || 'unknown';
}
export function appendHeader(res, name, value) { const prev = res.getHeader(name); if (!prev) res.setHeader(name, value); else res.setHeader(name, [].concat(prev, value)); }

// Static files: in-memory cache of (gzipped) content keyed by path + mtime, strong ETags, immutable caching for hashed assets.
const cache = new Map();
export async function serveFile(req, res, file, { immutable = false, maxAge = 300, headers = {}, transform = null, variant = '' } = {}) {
  let st; try { st = await fsp.stat(file); } catch { return false; }
  if (!st.isFile()) return false;
  const ext = path.extname(file).toLowerCase(); const type = MIME[ext] || 'application/octet-stream';
  const key = file + ':' + st.mtimeMs + ':' + st.size + (transform ? ':t:' + variant : '');
  let entry = cache.get(key);
  if (!entry) {
    let body = await fsp.readFile(file); if (transform) body = Buffer.from(transform(body.toString('utf8')), 'utf8');
    const etag = '"' + crypto.createHash('sha1').update(body).digest('base64url').slice(0, 20) + '"';
    const gz = COMPRESSIBLE.test(type) && body.length > 1024 ? zlib.gzipSync(body, { level: 7 }) : null;
    entry = { body, gz, etag, type }; if (cache.size > 400) cache.delete(cache.keys().next().value); cache.set(key, entry);
  }
  const h = { 'Content-Type': entry.type, ETag: entry.etag, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : `public, max-age=${maxAge}`, ...SECURITY, ...headers };
  if (req.headers['if-none-match'] === entry.etag) { res.writeHead(304, h); res.end(); return true; }
  let buf = entry.body; if (entry.gz && wantsGzip(req)) { buf = entry.gz; h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = buf.length; res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : buf); return true;
}
export function safeJoin(rootDir, rel) { const p = path.normalize(path.join(rootDir, rel)); return p.startsWith(rootDir) ? p : null; }
export const fileExists = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
