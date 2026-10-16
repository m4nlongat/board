// Server-sent events hub: one channel per sport, keepalives, and the `retry:` hint the original stream sent.
export class SseHub {
  constructor({ keepaliveMs = 25_000 } = {}) { this.clients = new Set(); this.timer = setInterval(() => this.keepalive(), keepaliveMs); this.timer.unref?.(); }
  add(req, res, { onOpen } = {}) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    const client = { res, openedAt: Date.now() }; this.clients.add(client);
    req.on('close', () => this.clients.delete(client));
    onOpen?.(client);
    return client;
  }
  sendTo(client, event, data) { try { client.res.write(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`); } catch { this.clients.delete(client); } }
  broadcast(event, data) { const payload = `event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`; for (const c of this.clients) { try { c.res.write(payload); } catch { this.clients.delete(c); } } }
  keepalive() { for (const c of this.clients) { try { c.res.write(': keepalive\n\n'); } catch { this.clients.delete(c); } } }
  get size() { return this.clients.size; }
  close() { clearInterval(this.timer); for (const c of this.clients) { try { c.res.end(); } catch {} } this.clients.clear(); }
}
