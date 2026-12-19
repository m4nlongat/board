// Prints a bookmarklet that starts the 4codds relay in the tab you are signed in on: no Brave launcher, no extension.
// Usage: node tools/bridge/bookmarklet.mjs <ingestUrl> <token> [<ingestUrl> <token> ...]
// Make a bookmark whose URL is the printed line, open 4codds.com signed in, click the bookmark. It runs until the tab
// closes or reloads (click it again after a reload). A pill in the bottom-right corner shows whether each board accepts it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (!args.length || args.length % 2) { console.error('Usage: node tools/bridge/bookmarklet.mjs <ingestUrl> <token> [<ingestUrl> <token> ...]'); process.exit(1); }
const targets = []; for (let i = 0; i < args.length; i += 2) targets.push({ url: args[i], token: args[i + 1] });
const here = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(here, 'inpage.template.js'), 'utf8').replace('__INGEST_TARGETS__', JSON.stringify(targets));
// Compact: drop comment lines and trailing // comments (none sit inside strings or regexes here), squeeze whitespace,
// and percent-encode only what a URL can't carry (%, #, quotes stay readable), so it pastes into a bookmark cleanly.
const compact = code.split('\n').map((l) => l.replace(/\s+\/\/ [^'"`]*$/, '')).filter((l) => !/^\s*\/\//.test(l)).map((l) => l.trim()).join(' ');
process.stdout.write('javascript:' + compact.replace(/%/g, '%25').replace(/#/g, '%23') + '\n');
