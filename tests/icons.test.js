// One app icon everywhere: the captured sport shells lose their own icon, manifest and home-screen name, the icon URLs
// carry a hash of the files, and the old per-sport manifests point installed apps at the new icon.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createUi } from '../lib/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ui = createUi({ root });
const tags = (s) => s.match(/<link\b[^>]*\brel=["']?(?:icon|apple-touch-icon|manifest)["']?[^>]*>|<meta\b[^>]*name=["']?apple-mobile-web-app-title[^>]*>/gi) || [];
function fakeRes() { const r = { head: null, body: null, writeHead(s, h) { r.status = s; r.head = h; }, end(b) { r.body = b; } }; return r; }

test('the classic shells keep none of their own icon tags', () => {
  for (const sport of ['nfl', 'ncaaf', 'mlb', 'nhl']) {
    const src = fs.readFileSync(path.join(root, 'original/frontend', sport, 'index.html'), 'utf8');
    assert.equal(tags(ui.stripIcons(src)).length, 0, sport);
  }
});

test('head() has one icon set with hashed URLs and one name', () => {
  const t = tags(ui.head());
  assert.equal(t.filter((x) => /rel="apple-touch-icon"/.test(x)).length, 1);
  assert.equal(t.filter((x) => /rel="manifest"/.test(x)).length, 1);
  for (const x of t.filter((x) => /icon/.test(x))) assert.match(x, new RegExp(`\\?v=${ui.iconV}"`));
  assert.match(ui.head(), /apple-mobile-web-app-title" content="THE.BOARD"/);
});

test('a dressed page that brought its own icon ends up with one set', () => {
  const page = '<html lang="en"><head><link rel="icon" href="/icon.svg"><link rel="manifest" href="/manifest.webmanifest"><!--ui:head--></head><body><!--ui:nav--></body></html>';
  assert.equal(tags(ui.dress(page, 'news')).filter((x) => /rel="manifest"/.test(x)).length, 1);
  assert.equal(tags(ui.dress(page, 'news')).filter((x) => /rel="icon"/.test(x) && !/\?v=/.test(x)).length, 0);
});

test('old per-sport manifests keep their address and scope but take the new name and icons', () => {
  const res = fakeRes();
  assert.equal(ui.serveIcon({ method: 'GET', headers: {} }, res, new URL('http://x/nfl/manifest.webmanifest')), true);
  const m = JSON.parse(res.body);
  assert.equal(m.start_url, '/nfl/'); assert.equal(m.scope, '/nfl/'); assert.equal(m.name, 'THE.BOARD');
  assert.ok(m.icons.every((i) => i.src.endsWith(`?v=${ui.iconV}`)));
  assert.equal(res.head['Cache-Control'], 'no-cache');
  const site = fakeRes(); ui.serveIcon({ method: 'GET', headers: {} }, site, new URL('http://x/manifest.webmanifest'));
  assert.equal(JSON.parse(site.body).id, '/board');
});
