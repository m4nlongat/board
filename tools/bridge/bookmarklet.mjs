// Prints a bookmarklet that starts the 4codds relay in the tab you are signed in on: no Brave launcher, no extension.
// Usage: node tools/bridge/bookmarklet.mjs <ingestUrl> <token> [<ingestUrl> <token> ...]
// Make a bookmark whose URL is the printed line, open 4codds.com signed in, click the bookmark. It runs until the tab
// closes or reloads (click it again after a reload). A pill in the bottom-right corner shows whether each board accepts it.
import { buildBookmarklet } from '../../lib/bookmarklet.js';

const args = process.argv.slice(2);
if (!args.length || args.length % 2) { console.error('Usage: node tools/bridge/bookmarklet.mjs <ingestUrl> <token> [<ingestUrl> <token> ...]'); process.exit(1); }
const targets = []; for (let i = 0; i < args.length; i += 2) targets.push({ url: args[i], token: args[i + 1] });
process.stdout.write(buildBookmarklet(targets) + '\n');
