// The shared shell: one bar on every page, one tab lit, and the effects switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createUi } from '../lib/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ui = createUi({ root });

test('the bar carries four pages, keeps the rest under More, and lights exactly one place', () => {
  for (const page of ['board', 'odds', 'edges', 'mybooks', 'props', 'bets', 'performance', 'news']) {
    const h = ui.nav(page), tabs = h.slice(h.indexOf('<nav'), h.indexOf('<details')), menu = h.slice(h.indexOf('<details'), h.indexOf('</details>'));
    assert.deepEqual([...tabs.matchAll(/data-t="(\w+)"/g)].map((m) => m[1]), ['live', 'odds', 'edges', 'props', 'bets']);
    assert.deepEqual([...menu.matchAll(/data-t="(\w+)"/g)].map((m) => m[1]), ['news', 'performance', 'board', 'mybooks']);
    for (const href of ['/board', '/edges', '/mybooks', '/props', '/nfl/', '/performance', '/news']) assert.ok(h.includes(`href="${href}"`), `${page} links ${href}`);
    assert.equal(h.match(/aria-current="page"/g).length, 1); assert.equal(h.match(/class="tbn-m"/g).length, 1);
    if (['live', 'odds', 'edges', 'props', 'bets'].includes(page)) assert.match(h, new RegExp(`data-t="${page}" aria-current="page"><i class="tbn-m"`));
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

test('the bar is an app on a phone: an icon and a label for every place, the page title, and the home-screen meta', () => {
  for (const page of ['odds', 'edges', 'props', 'bets', 'news', 'performance', 'board', 'mybooks']) {
    const h = ui.nav(page);
    assert.equal(h.match(/class="tbn-i"/g).length, 10, `${page}: six tabs and four menu entries each carry an icon`);
    assert.equal(h.match(/<span class="tbn-t"/g).length, 1);
  }
  assert.match(ui.nav('edges'), /<span class="tbn-t" aria-hidden="true">Edges<\/span>/);
  assert.match(ui.nav('mybooks'), /<span class="tbn-t" aria-hidden="true">My Books<\/span>/);
  const head = ui.head();
  for (const m of ['mobile-web-app-capable', 'apple-mobile-web-app-capable']) assert.ok(head.includes(`name="${m}"`), m);
  assert.equal(head.match(/name="theme-color"/g).length, 2);
});

test('the phone shell: tab bar fixed to the bottom with the safe area, sheets above it, desktop bar untouched', () => {
  const css = fs.readFileSync(path.join(root, 'web/ui/ui.css'), 'utf8');
  const phone = css.slice(css.indexOf('on a phone it is an app'), css.indexOf('/* ---------- headings'));
  assert.match(phone, /#tbn nav\{position:fixed;left:0;right:0;bottom:0/);
  assert.match(phone, /env\(safe-area-inset-bottom/);
  assert.match(phone, /\.tbn-more div\{position:fixed/);
  assert.match(phone, /\.detail\.open,html\.ui \.panel\{z-index:55\}/);
  assert.match(css, /\n#tbn \.tbn-i,#tbn \.tbn-t\{display:none\}/);   // a desktop bar stays words only
  assert.ok(phone.includes('@media (max-width:760px)'));
});

test('type: nothing on the odds page, the live line or props is set under 10px', () => {
  for (const f of ['web/board/board.css', 'web/ui/live.css', 'web/props/props.css']) {
    const css = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of css.matchAll(/font(?:-size)?:[^;}]*?(\d*\.?\d+)px/g)) assert.ok(+m[1] >= 10, `${f}: ${m[0]}`);
  }
});

test('type: negative numbers on the odds page use a true minus sign, in text only', () => {
  const js = fs.readFileSync(path.join(root, 'web/board/board.js'), 'utf8');
  const src = ['mn', 'mnH', 'sg', 'am', 'ln'].map((n) => js.match(new RegExp(`\\n  const ${n} = [^\\n]+`))[0]).join('');
  const { mn, mnH, am, ln } = new Function(`${src}\nreturn { mn, mnH, am, ln };`)();
  assert.equal(am(-115), '\u2212115'); assert.equal(am(104), '+104'); assert.equal(am(null), '');
  assert.equal(ln(-7.5), '\u22127.5'); assert.equal(ln(0), 'PK'); assert.equal(ln(3), '+3');
  assert.equal(mn('Detroit Lions -7.5 at -110, from -.5'), 'Detroit Lions \u22127.5 at \u2212110, from \u2212.5');
  assert.equal(mn('49ers-Rams 20-17, 2025-12-28, 4-3 run'), '49ers-Rams 20-17, 2025-12-28, 4-3 run');   // scores, dates and names keep their hyphens
  assert.equal(mnH('<a data-open="g-1|s" data-v="-7.5|-110"><b>-7.5</b> -110</a>'), '<a data-open="g-1|s" data-v="-7.5|-110"><b>\u22127.5</b> \u2212110</a>');
  assert.ok(!/> 0 \? '\+' : ''\}/.test(js), 'every signed number goes through sg');
});

test('the game drawer opens above its own backdrop on a phone', () => {
  const css = fs.readFileSync(new URL('../web/ui/ui.css', import.meta.url), 'utf8');
  const z = (sel) => Number(css.match(new RegExp(`html\\.ui \\${sel}\\{z-index:(\\d+)`))[1]);
  assert.ok(z('.drawer') > z('.scrim'));
});

test('polish: the kept record on Performance does not borrow the .live label, so the page fits a phone', () => {
  const js = fs.readFileSync(new URL('../web/performance/performance.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../web/performance/performance.css', import.meta.url), 'utf8');
  assert.ok(!/class="[^"]*\blive\b/.test(js) && !/id="live"/.test(js), 'board.css gives .live an inline-flex, uppercase, red label look');
  assert.match(js, /<section class="card sec kept" id="kept">/);
  // On a phone its rows are a label and a number with the note under them, not a table that scrolls sideways.
  assert.match(css, /@media \(max-width:640px\)\{[\s\S]*\.pf \.kept \.rt tr\{display:grid/);
});

test('polish: one live pill never runs past a phone\'s edge, and Props has no empty block above its tabs', () => {
  const live = fs.readFileSync(new URL('../web/ui/live.css', import.meta.url), 'utf8');
  assert.match(live, /@media \(max-width:640px\)\{[^\n]*#lvr \.lv\{max-width:calc\(100vw - 84px\)\}/);
  assert.match(live, /#lvr \.lv-x\{flex:0 1 auto;min-width:0;/);   // the situation text is what gives way
  const props = fs.readFileSync(new URL('../web/props/props.css', import.meta.url), 'utf8');
  assert.match(props, /\.pp \.hero h1,\.pp \.hero>div:first-child\{display:none\}/);
});

test('polish: with nothing tracked the Bets header does not offer Quick pick a second time', () => {
  const css = fs.readFileSync(new URL('../web/bets/bets.css', import.meta.url), 'utf8');
  assert.match(css, /\.bt\.none \.t-add\{display:none\}/);
  assert.match(css, /@media \(max-width:760px\)\{\.bt\.none \.t-top\{margin:0\}\.bt\.none h1\{position:absolute/);
  assert.doesNotMatch(css, /\.b-none\{[^}]*margin:12vh/);   // the card above it already sets the empty state apart
});

test('polish: on a phone the game drawer puts both buttons on the date line, so Full analysis never covers a team name', () => {
  const css = fs.readFileSync(new URL('../web/board/board.css', import.meta.url), 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width:760px){'));
  assert.match(phone, /\.dhead\{display:grid;grid-template-columns:minmax\(0,1fr\) auto auto/);
  assert.match(phone, /\.dmatch\{display:contents\}/);
  assert.match(phone, /\.dhead h2\{grid-column:1\/-1;grid-row:2/);
});

test('the only endless animations are the ones that report something is live or working', () => {
  const root = new URL('../web/', import.meta.url).pathname;
  const found = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.css'))
    .flatMap((f) => [...fs.readFileSync(path.join(root, f), 'utf8').matchAll(/animation:\s*([\w-]+)[^;}]*\binfinite/g)].map((m) => m[1])).sort();
  assert.deepEqual([...new Set(found)], ['ad-run', 'blink', 'ping', 'pulse', 'reel', 'sk', 'ux-ping']);
});

test('the bars are named for a page change and at no other time, so their glass can blur', () => {
  const css = fs.readFileSync(new URL('../web/ui/ui.css', import.meta.url), 'utf8');
  for (const rule of css.match(/[^{}\n]*\{[^{}]*view-transition-name:t[^{}]*\}/g)) assert.match(rule, /ux-nav/);
  const lib = fs.readFileSync(new URL('../lib/ui.js', import.meta.url), 'utf8');
  assert.match(lib, /pageswap/); assert.match(lib, /pagereveal/);
});
