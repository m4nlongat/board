// Outbound HTTP for data sources: JSON/text fetch with timeout, UA, retry once, and a tiny TTL cache.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 TheBoard/2.0';
const cache = new Map();

export async function fetchText(url, { timeoutMs = 10_000, headers = {}, retries = 1, accept = '*/*' } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      // ESPN answers 403 to site.api.espn.com from cloud hosts; the same API on site.web.api.espn.com does not.
      let r = await fetch(url.replace('//site.api.espn.com/', '//site.web.api.espn.com/'), { signal: ctl.signal, headers: { 'User-Agent': UA, Accept: accept, ...headers } });
      if (r.status === 403 && url.includes('//site.api.espn.com/')) r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': UA, Accept: accept, ...headers } });
      if (!r.ok) { const e = new Error(`HTTP ${r.status} ${url}`); e.status = r.status; if (r.status >= 500 || r.status === 429) throw e; return { ok: false, status: r.status, text: await r.text().catch(() => ''), error: e }; }
      return { ok: true, status: r.status, text: await r.text(), headers: r.headers };
    } catch (err) { lastErr = err; if (attempt < retries) await new Promise((res) => setTimeout(res, 400 * (attempt + 1))); }
    finally { clearTimeout(t); }
  }
  return { ok: false, status: lastErr?.status || 0, text: '', error: lastErr };
}

export async function fetchJson(url, opts = {}) {
  const r = await fetchText(url, { accept: 'application/json', ...opts });
  if (!r.ok) return { ok: false, status: r.status, error: r.error || new Error(`HTTP ${r.status}`), json: null };
  try { return { ok: true, status: r.status, json: JSON.parse(r.text) }; } catch (err) { return { ok: false, status: r.status, error: err, json: null }; }
}

// cached(key, ttlMs, loader) — returns the cached value when fresh; otherwise runs loader (deduplicated) and keeps the previous value on failure.
export async function cached(key, ttlMs, loader) {
  const now = Date.now(); const hit = cache.get(key);
  if (hit && now - hit.t < ttlMs) return hit.v;
  if (hit?.pending) return hit.pending;
  const pending = (async () => {
    try { const v = await loader(); cache.set(key, { t: Date.now(), v }); return v; }
    catch (err) { if (hit) { cache.set(key, { ...hit, t: Date.now() - ttlMs + 30_000, pending: null }); return hit.v; } throw err; }
  })();
  cache.set(key, { ...(hit || { t: 0, v: undefined }), pending });
  try { return await pending; } finally { const h = cache.get(key); if (h) h.pending = null; }
}
export const cacheStats = () => ({ entries: cache.size });
export const invalidate = (prefix) => { for (const k of [...cache.keys()]) if (k === prefix || k.startsWith(prefix)) cache.delete(k); };

export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i]])));
}
