import zlib from 'node:zlib';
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

// A screenshot taken at the wrong size once shipped as the app icon: the art in one corner, the rest black.
function png(file) {
  const b = fs.readFileSync(new URL(`../web/ui/icons/${file}`, import.meta.url)), w = b.readUInt32BE(16), h = b.readUInt32BE(20), bpp = b[25] === 6 ? 4 : 3, idat = [];
  for (let i = 8; i < b.length; i += 12 + b.readUInt32BE(i)) if (b.toString('ascii', i + 4, i + 8) === 'IDAT') idat.push(b.subarray(i + 8, i + 8 + b.readUInt32BE(i)));
  const raw = zlib.inflateSync(Buffer.concat(idat)), line = w * bpp, out = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? out[y * line + x - bpp] : 0, u = y ? out[(y - 1) * line + x] : 0, c = y && x >= bpp ? out[(y - 1) * line + x - bpp] : 0;
      const p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c);
      out[y * line + x] = raw[y * (line + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pu && pa <= pc ? a : pu <= pc ? u : c][f];
    }
  }
  // fx, fy are places on the 512 drawing
  return { w, h, at: (fx, fy) => { const i = Math.floor((fy / 512) * h) * line + Math.floor((fx / 512) * w) * bpp; return [out[i], out[i + 1], out[i + 2], bpp === 4 ? out[i + 3] : 255]; } };
}
test('every PNG icon is the whole mark at its size', () => {
  const near = (got, want) => got.slice(0, 3).every((v, i) => Math.abs(v - want[i]) < 12);
  for (const [file, size, rounded] of [['icon-192.png', 192, true], ['icon-512.png', 512, true], ['icon-maskable-512.png', 512, false], ['apple-touch-icon.png', 180, false]]) {
    const p = png(file);
    assert.deepEqual([p.w, p.h], [size, size], file);
    assert.ok(near(p.at(256, 99), [255, 199, 46]), `${file}: lamp`);
    assert.ok(near(p.at(342, 282), [48, 209, 123]), `${file}: lit price`);
    assert.equal(p.at(2, 2)[3], rounded ? 0 : 255, `${file}: corner`);
    assert.equal(p.at(256, 505)[3], 255, `${file}: reaches the bottom`);
  }
});
