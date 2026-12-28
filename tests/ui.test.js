// The shared shell: one bar on every page, one tab lit, and the effects switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createUi } from '../lib/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ui = createUi({ root });

test('the bar carries three pages, keeps the rest under More, and lights exactly one place', () => {
  for (const page of ['board', 'odds', 'edges', 'mybooks', 'props', 'performance', 'news']) {
    const h = ui.nav(page), tabs = h.slice(h.indexOf('<nav'), h.indexOf('<details')), menu = h.slice(h.indexOf('<details'), h.indexOf('</details>'));
    assert.deepEqual([...tabs.matchAll(/data-t="(\w+)"/g)].map((m) => m[1]), ['odds', 'edges', 'props']);
    assert.deepEqual([...menu.matchAll(/data-t="(\w+)"/g)].map((m) => m[1]), ['news', 'performance', 'board', 'mybooks']);
    for (const href of ['/board', '/edges', '/mybooks', '/props', '/nfl/', '/performance', '/news']) assert.ok(h.includes(`href="${href}"`), `${page} links ${href}`);
    assert.equal(h.match(/aria-current="page"/g).length, 1); assert.equal(h.match(/class="tbn-m"/g).length, 1);
    if (['odds', 'edges', 'props'].includes(page)) assert.match(h, new RegExp(`data-t="${page}" aria-current="page"><i class="tbn-m"`));
    else { assert.match(menu, new RegExp(`data-t="${page}" aria-current="page"`)); assert.match(menu, /<details class="tbn-more" data-on><summary><i class="tbn-m"/); }
  }
  assert.equal(ui.nav('account').match(/aria-current/g), null);   // a page outside the five lights none
});

test('the admin link shows only when one is passed', () => {
  assert.ok(!ui.nav('odds').includes('Admin'));
  assert.ok(ui.nav('odds', { admin: '/owner-x' }).includes('href="/owner-x"'));
});

test('a dressed page gets the palette class, the head and the bar', () => {
  const out = ui.dress('<html lang="en"><head><!--ui:head--></head><body><!--ui:nav--></body></html>', 'props');
  assert.match(out, /<html lang="en" class="ui">/);
  assert.match(out, /\/ui\/ui\.css\?v=/); assert.match(out, /\/ui\/ui\.js\?v=/); assert.match(out, /id="tbn"/);
  assert.ok(!out.includes('<!--ui:'));
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(out), 'fonts are served from this site');
});

test('effects can be switched off, and the choice is applied before first paint', () => {
  assert.match(ui.nav('odds'), /id="uiFx"/);
  assert.match(ui.head(), /ui\.fx.*ux-still/);
  const css = fs.readFileSync(path.join(root, 'web/ui/ui.css'), 'utf8'), js = fs.readFileSync(path.join(root, 'web/ui/ui.js'), 'utf8');
  assert.match(css, /prefers-reduced-motion:reduce/); assert.match(css, /html\.ux-still/);
  assert.match(js, /still = \(\) => calm\.matches \|\| root\.classList\.contains\('ux-still'\)/);
  // a device that draws them slowly turns them off itself, and the next page starts calm unless the user switched them on
  assert.match(js, /n \* 1000 \/ \(t - t0\) >= 20/); assert.match(js, /sessionStorage\.setItem\('ui\.fx\.slow'/);
  assert.match(ui.head(), /ui\.fx\.slow.*fx!=="on".*ux-still/);
  assert.ok(!/setInterval|Math\.random/.test(js), 'nothing fires on a timer or at random: effects answer real changes and the pointer');
});

test('every font file the stylesheet names exists', () => {
  const css = fs.readFileSync(path.join(root, 'web/ui/ui.css'), 'utf8');
  const files = [...css.matchAll(/url\(\/ui\/fonts\/([a-z-]+\.woff2)\)/g)].map((m) => m[1]);
  assert.ok(files.length >= 3);
  for (const f of files) assert.ok(fs.existsSync(path.join(root, 'web/ui/fonts', f)), f);
});

test('the odds page is slim: one header row, a 26px line a team, the move tape under the board', () => {
  const html = fs.readFileSync(path.join(root, 'web/board/index.html'), 'utf8'), css = fs.readFileSync(path.join(root, 'web/board/board.css'), 'utf8'), js = fs.readFileSync(path.join(root, 'web/board/board.js'), 'utf8');
  const head = html.slice(html.indexOf('<header class="hero">'), html.indexOf('</header>'));
  for (const id of ['sports', 's-games', 's-books', 's-prices', 's-hold', 'status', 'feeds']) assert.ok(head.includes(`id="${id}"`), id);
  assert.ok(html.indexOf('id="tape"') > html.indexOf('id="grid"'));
  assert.match(css, /:root\{[^}]*--rh:26px/);
  assert.match(css, /\nheader\.hero\{display:flex/);
  assert.match(js, /class="spot-l"><span class="spot-t">/);
});

test('the slim header is the odds page\'s alone: the other pages keep their own', () => {
  const css = fs.readFileSync(path.join(root, 'web/board/board.css'), 'utf8');
  assert.match(css, /\n\.hero\{display:grid;gap:14px;padding:22px var\(--pad\) 4px\}/);
  for (const page of ['props', 'mybooks', 'news', 'performance']) assert.ok(fs.readFileSync(path.join(root, `web/${page}/index.html`), 'utf8').includes('<section class="hero">'), page);
});
