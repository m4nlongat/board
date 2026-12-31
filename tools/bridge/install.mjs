// Makes the bridge a macOS login item that runs by itself: `node bridge.mjs --install` (and `--uninstall` to remove it).
// launchd starts it at login and starts it again if it ever stops; its log goes to ~/.the-board-bridge/bridge.log.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const LABEL = 'com.theboard.bridge';
export function plist({ node, script, dir, log }) {
  const x = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${x(node)}</string><string>${x(script)}</string></array>
  <key>WorkingDirectory</key><string>${x(dir)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>20</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${x(log)}</string>
  <key>StandardErrorPath</key><string>${x(log)}</string>
</dict></plist>
`;
}
export async function run(remove) {
  if (process.platform !== 'darwin') { console.log('The login item is for macOS. Elsewhere, start `node bridge.mjs` from your system\'s startup apps.'); return; }
  const dir = path.dirname(fileURLToPath(import.meta.url)), file = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`), uid = process.getuid();
  try { execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL}`], { stdio: 'ignore' }); } catch { /* was not running */ }
  if (remove) { fs.rmSync(file, { force: true }); console.log('Removed. The bridge no longer starts by itself.'); return; }
  if (!fs.existsSync(path.join(dir, 'config.json'))) { console.log('Copy config.example.json to config.json and fill in your board first.'); return; }
  const log = path.join(os.homedir(), '.the-board-bridge', 'bridge.log'); fs.mkdirSync(path.dirname(log), { recursive: true }); fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, plist({ node: process.execPath, script: path.join(dir, 'bridge.mjs'), dir, log }));
  execFileSync('launchctl', ['bootstrap', `gui/${uid}`, file]);
  console.log(`Installed. The bridge runs now and every time you log in, with no windows to keep open.\nLog: ${log}\nTo remove it: node bridge.mjs --uninstall`);
}
