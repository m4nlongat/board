// Builds the 4codds relay as a one-line javascript: URL from tools/bridge/inpage.template.js, for the CLI and the copy page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const template = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../tools/bridge/inpage.template.js'), 'utf8');

export function buildBookmarklet(targets) {
  const code = template.replace('__INGEST_TARGETS__', JSON.stringify(targets));
  // Drop comment lines and trailing // comments (none sit inside strings or regexes here), squeeze whitespace, and
  // percent-encode only what a URL can't carry (% and #), so it pastes into a bookmark cleanly.
  const compact = code.split('\n').map((l) => l.replace(/\s+\/\/ [^'"`]*$/, '')).filter((l) => !/^\s*\/\//.test(l)).map((l) => l.trim()).join(' ');
  return 'javascript:' + compact.replace(/%/g, '%25').replace(/#/g, '%23');
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// A phone-sized page with the bookmarklet in a box and one Copy button.
export function bookmarkletPage(bookmarklet) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Bridge bookmark</title>
<style>body{margin:0;padding:20px;background:#0B0D12;color:#F2F5FA;font:16px/1.5 system-ui,sans-serif;max-width:560px;margin-inline:auto}h1{font-size:22px;margin:0 0 6px}p,ol{color:#aab2c0}li{margin:4px 0}
textarea{width:100%;height:120px;background:#12151C;color:#8b93a3;border:1px solid #2a2f3a;border-radius:10px;padding:10px;font:12px/1.3 ui-monospace,monospace;box-sizing:border-box}
button{width:100%;margin:12px 0;padding:16px;font:700 17px system-ui;background:#F5B301;color:#111;border:0;border-radius:12px}button.ok{background:#30D17B}</style></head><body>
<h1>Bridge bookmark</h1><p>Copy it, then paste it as the address of a bookmark.</p>
<button id="c">Copy the bookmark</button>
<textarea id="t" readonly>${esc(bookmarklet)}</textarea>
<ol><li>Bookmark any page, then edit the bookmark.</li><li>Name it Bridge. Paste the copied text as its address.</li><li>Open 4codds signed in, then run the bookmark.</li></ol>
<p>It holds your ingest token. Keep it private.</p>
<script>const t=document.getElementById('t'),b=document.getElementById('c');b.onclick=async()=>{t.select();t.setSelectionRange(0,1e9);let ok=false;try{await navigator.clipboard.writeText(t.value);ok=true}catch{try{ok=document.execCommand('copy')}catch{}}b.textContent=ok?'Copied. Now paste it into the bookmark':'Press and hold the box, then Copy';b.className=ok?'ok':''};</script></body></html>`;
}
