import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBookmarklet, buildLoader, buildRelay, bookmarkletPage } from '../lib/bookmarklet.js';
import { createIngest } from '../lib/ingest.js';

const TOKEN = '0123456789abcdef'.repeat(3), ORIGIN = 'https://board.example.app';

test('the short bookmark is a few hundred characters; the long one carries the whole relay', () => {
  const loader = buildLoader(ORIGIN, TOKEN), long = buildBookmarklet([{ url: `${ORIGIN}/api/ingest/4codds`, token: TOKEN }]);
  assert.ok(loader.startsWith('javascript:') && loader.length < 400, `loader is ${loader.length} characters`);
  assert.ok(long.length > 5000);
  assert.ok(!/[%#]/.test(loader), 'nothing in the loader needs escaping');
});

test('running the short bookmark adds one script tag that points at the board with the token', () => {
  const added = [], el = {}, doc = { createElement: () => el, head: { appendChild: (e) => added.push(e) } };
  new Function('document', 'alert', decodeURIComponent(buildLoader(ORIGIN, TOKEN).slice('javascript:'.length)))(doc, () => {});
  assert.equal(added.length, 1);
  assert.ok(added[0].src.startsWith(`${ORIGIN}/api/ingest/bridge.js?token=${TOKEN}&t=`), added[0].src);
  assert.equal(typeof added[0].onerror, 'function');
});

test('the board serves the relay only to the token, uncached, as JavaScript that parses', async () => {
  const ingest = createIngest({ fourcodds: { health: () => ({}) }, token: TOKEN, onApply() {} });
  const call = async (query) => {
    const out = { head: null, body: '' };
    const res = { writeHead: (c, h) => { out.head = { c, h }; }, end: (b) => { out.body = String(b ?? ''); } };
    const url = new URL(`${ORIGIN}/api/ingest/bridge.js${query}`);
    await ingest.handle({ method: 'GET', headers: { host: 'board.example.app', 'x-forwarded-proto': 'https' } }, res, { url });
    return out;
  };
  for (const q of ['', '?token=nope', `?token=${TOKEN.slice(1)}`]) { const r = await call(q); assert.equal(r.head.c, 401, q); assert.ok(!r.body.includes(TOKEN)); }
  const ok = await call(`?token=${TOKEN}`);
  assert.equal(ok.head.c, 200);
  assert.match(ok.head.h['content-type'], /javascript/);
  assert.equal(ok.head.h['cache-control'], 'no-store');
  assert.equal(ok.body, buildRelay([{ url: `${ORIGIN}/api/ingest/4codds`, token: TOKEN }]));
  assert.doesNotThrow(() => new Function(ok.body));
});

test('the copy page leads with the short bookmark and keeps the long one as the fallback', () => {
  const html = bookmarkletPage('javascript:SHORT', 'javascript:LONGLONG');
  assert.ok(html.indexOf('SHORT') < html.indexOf('LONGLONG'));
  assert.match(html, /Copy the short bookmark/); assert.match(html, /Copy the long bookmark/);
});
