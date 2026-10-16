// Every browser gets a stable device id cookie; the owner is recognised by the owner session cookie.
import crypto from 'node:crypto';
import { parseCookies, cookie, isSecure, appendHeader } from './http.js';

export const DEVICE_COOKIE = 'tb_device';
const YEAR = 365 * 24 * 3600;

export function identify(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  let id = cookies[DEVICE_COOKIE];
  let fresh = false;
  if (!id || !/^[a-f0-9]{24}$/.test(id)) { id = crypto.randomBytes(12).toString('hex'); fresh = true; }
  if (fresh) appendHeader(res, 'Set-Cookie', cookie(DEVICE_COOKIE, id, { maxAge: YEAR, secure: isSecure(req) }));
  return { id, fresh, cookies };
}
