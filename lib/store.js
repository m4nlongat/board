// Durable state: JSON documents per collection in DATA_DIR, loaded at boot, written atomically with a short debounce.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export class Store {
  constructor(dir) { this.dir = dir; this.docs = new Map(); this.timers = new Map(); fs.mkdirSync(dir, { recursive: true }); }
  file(name) { return path.join(this.dir, name.replace(/[^a-z0-9_-]/gi, '_') + '.json'); }
  // Returns the live object for a collection; mutate it and call save(name).
  get(name, initial = {}) {
    if (!this.docs.has(name)) {
      let v = initial;
      try { v = JSON.parse(fs.readFileSync(this.file(name), 'utf8')); } catch (err) { if (err.code !== 'ENOENT') console.error(`store: could not read ${name}:`, err.message); }
      this.docs.set(name, v);
    }
    return this.docs.get(name);
  }
  set(name, value) { this.docs.set(name, value); this.save(name); return value; }
  save(name, delayMs = 400) {
    if (this.timers.has(name)) return;
    this.timers.set(name, setTimeout(() => { this.timers.delete(name); this.flush(name).catch((e) => console.error(`store: write ${name} failed:`, e.message)); }, delayMs));
  }
  async flush(name) {
    const v = this.docs.get(name); if (v === undefined) return;
    const f = this.file(name); const tmp = f + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(v)); await fsp.rename(tmp, f);
  }
  async flushAll() { for (const [name, t] of this.timers) { clearTimeout(t); this.timers.delete(name); } await Promise.all([...this.docs.keys()].map((n) => this.flush(n))); }
}
