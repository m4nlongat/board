// Builds the 4codds relay as a one-line javascript: URL from tools/bridge/inpage.template.js, for the CLI and the copy page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const template = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../tools/bridge/inpage.template.js'), 'utf8');

// The relay as one line of plain JavaScript (comments and indentation dropped).
export function buildRelay(targets) {
  const code = template.replace('__INGEST_TARGETS__', JSON.stringify(targets));
  // Drop comment lines and trailing // comments (none sit inside strings or regexes here) and squeeze whitespace.
  return code.split('\n').map((l) => l.replace(/\s+\/\/ [^'"`]*$/, '')).filter((l) => !/^\s*\/\//.test(l)).map((l) => l.trim()).join(' ');
}

// A bookmark URL has to carry % and # as escapes; nothing else needs one.
const asUrl = (code) => 'javascript:' + code.replace(/%/g, '%25').replace(/#/g, '%23');

// The whole relay inside the bookmark, about 7,400 characters. Works anywhere a bookmark can hold that much.
export function buildBookmarklet(targets) { return asUrl(buildRelay(targets)); }

// The short bookmark: it adds a script tag that loads the relay from the board (see /api/ingest/bridge.js), about 250
// characters. The page's own security policy can refuse a script from another site; the long bookmark has no such limit.
export function buildLoader(origin, token) {
  const src = `${origin}/api/ingest/bridge.js?token=${encodeURIComponent(token)}`;
  return asUrl(`(function(){var s=document.createElement('script');s.src=${JSON.stringify(src)}+'&t='+Date.now();s.onerror=function(){alert('Bridge did not load: this page blocked it, or the token is wrong. Try the long bookmark.')};(document.head||document.documentElement).appendChild(s)})()`);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// A phone-sized page with the bookmarklet in a box and one Copy button.
export function bookmarkletPage(loader, bookmarklet) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Bridge bookmark</title>
<style>body{margin:0;padding:20px;background:#0B0D12;color:#F2F5FA;font:16px/1.5 system-ui,sans-serif;max-width:560px;margin-inline:auto}h1{font-size:22px;margin:0 0 6px}h2{font-size:17px;margin:26px 0 4px}p,ol{color:#aab2c0}li{margin:4px 0}
textarea{width:100%;height:120px;background:#12151C;color:#8b93a3;border:1px solid #2a2f3a;border-radius:10px;padding:10px;font:12px/1.3 ui-monospace,monospace;box-sizing:border-box}
button{width:100%;margin:12px 0;padding:16px;font:700 17px system-ui;background:#F5B301;color:#111;border:0;border-radius:12px}button.ok{background:#30D17B}</style></head><body>
<h1>Bridge bookmark</h1><p>Copy it, then paste it as the address of a bookmark.</p>
<button id="c" data-for="t">Copy the short bookmark</button>
<textarea id="t" readonly style="height:84px">${esc(loader)}</textarea>
<ol><li>Bookmark any page, then edit the bookmark.</li><li>Name it Bridge. Paste the copied text as its address.</li><li>Open 4codds signed in, then run the bookmark.</li></ol>
<p>It holds your ingest token. Keep it private.</p>
<h2>If it says the page blocked it</h2><p>Some pages refuse a script from another site. The long bookmark carries everything inside it, so nothing is loaded.</p>
<button id="c2" data-for="t2">Copy the long bookmark</button>
<textarea id="t2" readonly>${esc(bookmarklet)}</textarea>
<script>for(const b of document.querySelectorAll('button')){const t=document.getElementById(b.dataset.for),w=b.textContent;b.onclick=async()=>{t.select();t.setSelectionRange(0,1e9);let ok=false;try{await navigator.clipboard.writeText(t.value);ok=true}catch{try{ok=document.execCommand('copy')}catch{}}b.textContent=ok?'Copied. Now paste it into the bookmark':'Press and hold the box, then Copy';b.className=ok?'ok':'';setTimeout(()=>{b.textContent=w;b.className=''},4000)}}</script></body></html>`;
}
