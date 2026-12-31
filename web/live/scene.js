// The game drawn in three dimensions on one canvas: a rink, a football field or a ballpark, with every play so far left on
// it. The picture depends only on (which play, how far through it), so scrubbing back and forward costs one draw.
// Start and end points are the source's. The arc between them is drawn, not measured.
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - (1 - t) ** 3, inout = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const rgb = (h) => [0, 2, 4].map((i) => parseInt(String(h || '888888').slice(i, i + 2), 16) || 0), css = (c, a = 1) => `rgba(${c.map(Math.round).join()},${a})`;
const lum = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Two team colours that read on the dark stage and differ from each other.
export function pair(home, away) {
  // Brighten by scaling first, so navy becomes blue and not grey, and only then toward white.
  const lift = (c) => { const k = 255 / Math.max(...c); let v = c.map((x) => x * Math.min(k, Math.max(1, 0.45 / lum(c)))); for (let i = 0; i < 12 && lum(v) < 0.42; i++) v = v.map((x) => mix(x, 255, 0.12)); return v; };
  const opts = (t) => [t.color, t.alt].filter(Boolean).map(rgb).filter((c) => lum(c) > 0.05).map(lift).concat([[235, 238, 245]]);
  let best = null; opts(home).forEach((h, i) => opts(away).forEach((a, j) => { const score = Math.min(far(h, a), 190) - (i + j) * 26; if (!best || score > best.s) best = { s: score, h, a }; }));
  return { h: best.h, a: best.a };
}

// How long each play is on stage, in ms at normal speed.
const MS = { goal: 2600, shot: 640, miss: 460, block: 420, hit: 240, give: 200, take: 200, pen: 700, end: 500, note: 120, rush: 620, pass: 900, inc: 640, sack: 760, int: 1500, fum: 1200, kick: 900, punt: 1100, fg: 1500, hr: 2800, hit_: 1300, out: 950, k: 520, bb: 360 };
export const lengthOf = (sport, p) => (p.td ? 2400 : sport === 'mlb' && p.k === 'hit' ? MS.hit_ : MS[p.k] || 300);

const RINK = { w: 100, h: 42.5, r: 28 }, NET = 89, YARD = 3, PLATE = [125, 203], FT = 2.43;
const ball = (p) => [(p.x - PLATE[0]) * FT, (PLATE[1] - p.y) * FT];

export function createScene(canvas) {
  const g = canvas.getContext('2d'); let W = 0, H = 0, D = 1, game = null, col = null, cam = null, floor = null, who = null;
  function size() { const r = canvas.getBoundingClientRect(); D = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; const w = Math.round(W * D), h = Math.round(H * D); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } floor = null; }

  /* ---------- camera ---------- */
  // x runs along the play, y across it (away from the viewer), z up. eye looks at at.
  function lens(c) {
    const f = [c.at[0] - c.eye[0], c.at[1] - c.eye[1], c.at[2] - c.eye[2]], n = Math.hypot(...f), z = f.map((v) => v / n), rl = Math.hypot(z[0], z[1]), x = [z[1] / rl, -z[0] / rl, 0], y = [x[1] * z[2], -(x[0] * z[2]), x[0] * z[1] - x[1] * z[0]];
    const s = c.zoom * W;
    return (px, py, pz = 0) => { const a = px - c.eye[0], b = py - c.eye[1], d = pz - c.eye[2], k = Math.max(4, a * z[0] + b * z[1] + d * z[2]); return [W / 2 + ((a * x[0] + b * x[1]) / k) * s, H * c.sink - ((a * y[0] + b * y[1] + d * y[2]) / k) * s, s / k]; };
  }
  const tall = () => W / H < 1.35;
  // On a tall screen the rink and the field stand up and home attacks away from you; on a wide one you sit at the side.
  function want(p, t) {
    const T = tall();
    if (game.sport === 'nhl') {
      const big = p?.k === 'goal' ? Math.sin(Math.min(1, t * 1.6) * Math.PI / 2) : 0, dir = p?.x != null && /goal|shot|miss|block/.test(p.k) ? Math.sign(p.k === 'block' ? -p.x || 1 : p.x || 1) * (p.k === 'block' ? -1 : 1) : 0;
      if (T) return { eye: [-210 + dir * 8 + big * (dir > 0 ? 96 : 14), 0, 150 - big * 34], at: [dir * 8 + big * dir * 34, 0, 0], zoom: 1.4, sink: 0.42 };
      return { eye: [dir * 6 + dir * big * 30, mix(-136, -98, big), mix(128, 70, big)], at: [dir * 5 + dir * big * 34, -4, 0], zoom: mix(0.8, 0.86, big), sink: 0.5 };
    }
    if (game.sport === 'mlb') { const deep = p?.x != null ? clamp(ball(p)[1] / 380, 0.25, 1) : 0.6, side = p?.x != null ? ball(p)[0] * 0.12 : 0; return { eye: [side * -0.6, T ? -190 : -200, T ? 400 : 290], at: [side * 0.6, (T ? 150 : 165) + deep * 20, 0], zoom: T ? 1.06 : 0.78, sink: T ? 0.47 : 0.5 }; }
    const c = p?.x1 != null ? mix(p.x0, clamp(p.x1, 0, 100), ease(t)) : cam?.fx ?? 50;
    if (T) { const x = clamp(c, 24, 72) * YARD; return { eye: [x - 150, 0, 175], at: [x, 0, 0], zoom: 0.98, sink: 0.54, fx: c }; }
    const x = clamp(c, 32, 68) * YARD; return { eye: [x, -170, 150], at: [x, -4, 0], zoom: 0.84, sink: 0.46, fx: c };
  }
  function aim(p, t, snap) {
    const w = want(p, t); if (!cam || snap) { cam = w; return false; }
    let moved = 0; const k = 0.09, go = (a, b) => { const d = b - a; moved = Math.max(moved, Math.abs(d)); return a + d * k; };
    cam = { eye: cam.eye.map((v, i) => go(v, w.eye[i])), at: cam.at.map((v, i) => go(v, w.at[i])), zoom: cam.zoom + (w.zoom - cam.zoom) * k, sink: w.sink, fx: w.fx }; return moved > 0.4;
  }

  /* ---------- the surfaces ---------- */
  let P = null;
  const path = (pts, close) => { g.beginPath(); pts.forEach((q, i) => { const s = P(...q); i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]); }); if (close) g.closePath(); };
  const line = (pts, c, w = 1) => { path(pts); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
  const ring = (x, y, r, a0 = 0, a1 = TAU, z = 0, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const a = mix(a0, a1, i / n); return [x + Math.cos(a) * r, y + Math.sin(a) * r, z]; });
  const oval = (z = 0) => { const { w, h, r } = RINK, o = []; for (const [cx, cy, a] of [[w - r, h - Math.min(r, h), 0], [-(w - r), h - Math.min(r, h), 1], [-(w - r), -(h - Math.min(r, h)), 2], [w - r, -(h - Math.min(r, h)), 3]]) for (let i = 0; i <= 14; i++) { const q = (a + i / 14) * Math.PI / 2; o.push([cx + Math.cos(q) * r, cy + Math.sin(q) * r, z]); } return o; };
  function rink() {
    path(oval(), true); const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, '#152033'); f.addColorStop(1, '#22324a'); g.fillStyle = f; g.fill(); g.save(); g.clip();
    for (const [s, c] of [[1, col.a], [-1, col.h]]) { path([[s * 25, -43, 0], [s * 100, -43, 0], [s * 100, 43, 0], [s * 25, 43, 0]], true); g.fillStyle = css(c, 0.07); g.fill(); }
    line([[0, -43, 0], [0, 43, 0]], 'rgba(255,90,90,.6)', 2); for (const s of [-1, 1]) { line([[s * 25, -43, 0], [s * 25, 43, 0]], 'rgba(92,157,255,.7)', 3); line([[s * NET, -43, 0], [s * NET, 43, 0]], 'rgba(255,90,90,.55)', 1.2); for (const y of [-22, 22]) line(ring(s * 69, y, 15), 'rgba(255,90,90,.3)', 1.2); path(ring(s * NET, 0, 6, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2, 0, 16), true); g.fillStyle = 'rgba(92,157,255,.3)'; g.fill(); }
    line(ring(0, 0, 15), 'rgba(92,157,255,.45)', 1.2); g.restore();
    const lo = oval(), hi = oval(3.4); for (let i = 0; i < lo.length; i++) { const j = (i + 1) % lo.length; path([lo[i], lo[j], hi[j], hi[i]], true); g.fillStyle = 'rgba(214,226,246,.10)'; g.fill(); } path(hi, true); g.strokeStyle = 'rgba(226,234,248,.5)'; g.lineWidth = 1.2; g.stroke();
  }
  function net(s, c, glow) { const f = [[s * NET, -3, 0], [s * NET, -3, 4], [s * NET, 3, 4], [s * NET, 3, 0]], b = [[s * (NET + 3.4), -3, 0], [s * (NET + 3.4), 3, 0]]; for (const q of [[f[0], f[1], b[0]], [f[3], f[2], b[1]], [f[1], f[2], b[1], b[0]]]) { path(q, true); g.fillStyle = css(c, 0.12 + glow * 0.5); g.fill(); g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 0.7; g.stroke(); } line(f, glow ? '#fff' : '#ff6b62', 2 + glow * 2); }
  function field() {
    const Y = 27 * YARD, q = (a, b, c) => { path([[a * YARD, -Y, 0], [b * YARD, -Y, 0], [b * YARD, Y, 0], [a * YARD, Y, 0]], true); g.fillStyle = c; g.fill(); };
    for (let i = 0; i < 10; i++) q(i * 10, i * 10 + 10, i % 2 ? '#14301f' : '#173724'); q(-10, 0, css(col.h.map((v) => v * 0.55), 1)); q(100, 110, css(col.a.map((v) => v * 0.55), 1));
    for (let i = 0; i <= 20; i++) line([[i * 5 * YARD, -Y, 0], [i * 5 * YARD, Y, 0]], `rgba(255,255,255,${i % 20 ? (i % 2 ? 0.14 : 0.32) : 0.8})`, i % 20 ? 1 : 2);
    path([[-30, -Y, 0], [330, -Y, 0], [330, Y, 0], [-30, Y, 0]], true); g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1.5; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 10; i < 100; i += 10) { const s = P(i * YARD, -Y + 12, 0); g.font = `700 ${clamp(s[2] * 9, 8, 22)}px Geist,system-ui,sans-serif`; g.fillStyle = 'rgba(255,255,255,.42)'; g.fillText(i > 50 ? 100 - i : i, s[0], s[1]); }
    for (const [x, T] of [[-5, game.home], [105, game.away]]) { const s = P(x * YARD, 0, 0); g.font = `800 ${clamp(s[2] * 16, 10, 34)}px "Archivo Wide",Geist,system-ui,sans-serif`; g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText(T.abbr, s[0], s[1]); }
    for (const x of [-10, 110]) { line([[x * YARD, 0, 0], [x * YARD, 0, 10]], '#f5c84b', 2); line([[x * YARD, -9, 34], [x * YARD, -9, 10], [x * YARD, 9, 10], [x * YARD, 9, 34]], '#f5c84b', 2); }
  }
  // Left field to right field, drawn to typical fences (330 down the lines, 400 to center).
  const fence = (a) => 330 + 70 * Math.sin((a - Math.PI / 4) * 2) ** 1.3;
  const wall = (z) => Array.from({ length: 41 }, (_, i) => { const a = Math.PI / 4 + (i / 40) * Math.PI / 2, r = fence(a); return [Math.cos(a) * r, Math.sin(a) * r, z]; });
  function park(p) {
    path([[0, 0, 0], ...wall(0)], true); const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, '#12301f'); f.addColorStop(1, '#1d4a30'); g.fillStyle = f; g.fill(); g.save(); g.clip(); path(ring(0, 60, 95), true); g.fillStyle = '#4a3423'; g.fill(); path([[0, 8, 0], [58, 63, 0], [0, 118, 0], [-58, 63, 0]], true); g.fillStyle = '#1d4a30'; g.fill(); g.restore();
    const b = [[63.6, 63.6], [0, 127.3], [-63.6, 63.6]]; line([[0, 0, 0], [233, 233, 0]], 'rgba(255,255,255,.55)', 1.4); line([[0, 0, 0], [-233, 233, 0]], 'rgba(255,255,255,.55)', 1.4); line([[0, 0, 0], ...b.map((q) => [...q, 0]), [0, 0, 0]], 'rgba(255,255,255,.22)', 1);
    b.forEach(([x, y], i) => { path([[x, y - 5, 0], [x + 5, y, 0], [x, y + 5, 0], [x - 5, y, 0]], true); g.fillStyle = p?.on?.[i] ? '#F5B301' : 'rgba(255,255,255,.75)'; g.fill(); }); path(ring(0, 60, 9), true); g.fillStyle = '#6b4c33'; g.fill();
    const lo = wall(0), hi = wall(10); for (let i = 0; i < 40; i++) { path([lo[i], lo[i + 1], hi[i + 1], hi[i]], true); g.fillStyle = 'rgba(148,178,214,.2)'; g.fill(); } line(hi, 'rgba(245,200,75,.7)', 1.4);
  }

  /* ---------- plays ---------- */
  const dot = (x, y, z, r, c, a = 1) => { const s = P(x, y, z); g.beginPath(); g.arc(s[0], s[1], Math.max(1, r * s[2]), 0, TAU); g.fillStyle = css(c, a); g.fill(); return s; };
  const wave = (x, y, r, c, a, w = 2) => { if (a > 0.01) line(ring(x, y, Math.max(0.1, r)), css(c, a), w); };
  // A flight from A to B with a peak height, drawn up to t: a shadow on the ground, a tail, a bright head.
  function flight(A, B, peak, t, c, { w = 3, shade = true, head = 1, fade = 1 } = {}) {
    const at = (u) => [mix(A[0], B[0], u), mix(A[1], B[1], u), mix(A[2] || 0, B[2] || 0, u) + 4 * peak * u * (1 - u)], n = 26;
    if (shade && peak > 3) line([[A[0], A[1], 0], (() => { const e = at(t); return [e[0], e[1], 0]; })()], `rgba(0,0,0,${0.35 * fade})`, w);
    g.lineCap = 'round'; for (let i = 0; i < n; i++) { const u0 = (i / n) * t, u1 = ((i + 1) / n) * t; line([at(u0), at(u1)], css(c, fade * (0.12 + 0.88 * (i / n) ** 1.4)), w * (0.5 + 0.5 * i / n)); }
    if (head && t < 1) { const e = at(t), s = P(...e); g.save(); g.shadowColor = css(c); g.shadowBlur = 18; g.beginPath(); g.arc(s[0], s[1], 4.2 * head, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.restore(); }
    return at(t);
  }
  const burst = (x, y, z, t, c, n = 22, r = 26) => { for (let i = 0; i < n; i++) { const a = i * 2.39996, v = 0.45 + ((i * 7) % 11) / 20; dot(x + Math.cos(a) * r * v * ease(t), y + Math.sin(a) * r * v * ease(t), Math.max(0, z + 34 * v * t - 38 * t * t), 0.5, i % 3 ? c : [255, 214, 90], 1 - t); } };
  const shown = (p) => !who || p.who?.includes(who);

  function hockeyMark(p, a) { if (p.x == null) return; const c = col[p.t] || [200, 200, 200]; if (p.k === 'goal') { line([[p.x, p.y, 0], [(p.t === 'h' ? 1 : -1) * NET, 0, 1]], css(c, 0.5 * a), 1.6); wave(p.x, p.y, 3, [255, 255, 255], a, 1.6); dot(p.x, p.y, 0.2, 2, c, a); } else if (p.k === 'shot') dot(p.x, p.y, 0, 1.15, c, 0.8 * a); else if (p.k === 'miss') wave(p.x, p.y, 1.1, c, 0.6 * a, 1.2); else if (who && p.k !== 'end') dot(p.x, p.y, 0, 0.8, c, 0.6 * a); }
  function hockeyPlay(p, t) {
    if (p.x == null) return; const c = col[p.t] || [220, 220, 220], s = p.t === 'h' ? 1 : -1;
    if (p.k === 'goal') { const u = clamp(t / 0.3, 0, 1); wave(p.x, p.y, 2 + 7 * ease(clamp(t * 3, 0, 1)), c, 1 - clamp(t * 1.6, 0, 1)); flight([p.x, p.y, 0.5], [s * (NET + 1.6), ((p.y * 7) % 4) / 2, 2], Math.abs(s * NET - p.x) > 20 ? 1.6 : 0.6, u, c, { w: 5 }); if (t > 0.3) { const q = (t - 0.3) / 0.7; for (let i = 0; i < 3; i++) wave(s * NET, 0, 60 * ease(clamp(q * 1.5 - i * 0.18, 0, 1)), i % 2 ? [255, 255, 255] : c, 0.8 * (1 - clamp(q * 1.5 - i * 0.18, 0, 1)), 3); burst(s * (NET - 2), 0, 3, q, c); } return; }
    if (p.k === 'shot') { const u = clamp(t / 0.6, 0, 1); flight([p.x, p.y, 0.4], [s * (NET - 2), clamp(p.y / 12, -2.4, 2.4), 1.2], 0.8, u, c, { w: 3.4, fade: 1 - clamp((t - 0.7) / 0.3, 0, 1) }); if (t > 0.6) wave(s * (NET - 2), clamp(p.y / 12, -2.4, 2.4), 6 * ((t - 0.6) / 0.4), [255, 255, 255], 1 - (t - 0.6) / 0.4); return; }
    if (p.k === 'miss') return void flight([p.x, p.y, 0.4], [s * 99, p.y > 0 ? 7 : -7, 2], 1, clamp(t / 0.7, 0, 1), c, { w: 2, fade: 0.7 * (1 - clamp((t - 0.6) / 0.4, 0, 1)) });
    wave(p.x, p.y, (p.k === 'pen' ? 12 : p.k === 'hit' ? 7 : 5) * ease(t), p.k === 'pen' ? [245, 179, 1] : c, 1 - t, p.k === 'hit' ? 3 : 1.8);
  }
  // The source says left, middle or right and no more, so a play sits in one of three lanes.
  const lane = (p) => (p.t === 'h' ? -1 : 1) * (p.side || 0) * 34 + (((p.x0 * 7) % 9) - 4) * 1.2, KICKS = /kick|punt|fg/;
  function footballMark(p, a, now) { if (p.x1 == null || KICKS.test(p.k) && !p.sc) return; if (now) { const c = col[p.t], y = lane(p); if (p.k === 'inc') return; flight([p.x0 * YARD, y, 0.2], [p.x1 * YARD, y, 0.2], p.k === 'pass' ? 9 : 0, 1, c, { w: p.k === 'pass' ? 2 : 3.4, shade: false, head: 0, fade: 0.55 * a }); dot(p.x1 * YARD, y, 0.2, 1.3, c, a); } else if (who || p.sc) { if (p.sc && !who) dot(p.x0 * YARD, lane(p), 0, 1.8, col[p.t], 0.7 * a); else flight([p.x0 * YARD, lane(p), 0.2], [p.x1 * YARD, lane(p), 0.2], p.k === 'pass' ? 9 : 0, 1, col[p.t], { w: 2, shade: false, head: 0, fade: 0.6 * a }); } }
  function chains(p) { if (p.x0 == null || KICKS.test(p.k)) return; const Y = 27 * YARD, d = p.t === 'h' ? 1 : -1; line([[p.x0 * YARD, -Y, 0], [p.x0 * YARD, Y, 0]], 'rgba(92,157,255,.9)', 2.4); const f = p.x0 + d * (p.need || 0); if (p.need && f > 0 && f < 100) line([[f * YARD, -Y, 0], [f * YARD, Y, 0]], 'rgba(245,200,75,.9)', 2.4); }
  function footballPlay(p, t) {
    if (p.x1 == null) return; const c = col[p.t] || [220, 220, 220], y = lane(p), A = [p.x0 * YARD, y * 0.35, 1], len = Math.abs(p.x1 - p.x0), run = p.td ? 0.45 : 0.75, u = clamp(t / run, 0, 1);
    if (KICKS.test(p.k)) flight([p.x0 * YARD, 0, 0], [p.x1 * YARD, p.k === 'fg' && !p.good ? 16 : p.k === 'fg' ? 0 : y, p.k === 'fg' ? 16 : 0], clamp(len * 0.7, 14, 46), u, c, { w: 3 });
    else if (p.k === 'inc') flight(A, [p.x0 * YARD + (p.t === 'h' ? 1 : -1) * (p.deep ? 75 : 27), y * 1.1, 0], p.deep ? 26 : 11, u, c, { w: 2, fade: 0.6 * (1 - clamp((t - 0.7) / 0.3, 0, 1)) });
    else if (/pass|int/.test(p.k)) flight(A, [p.x1 * YARD, y, 1], clamp(len * 0.45, 5, 30), inout(u), c, { w: 3.6 });
    else flight(A, [p.x1 * YARD, y, 1], 0, ease(u), p.k === 'sack' ? [255, 107, 98] : c, { w: 5 });
    if (/int|fum|sack/.test(p.k) && t > 0.6) wave(p.x1 * YARD, y, 24 * ease((t - 0.6) / 0.4), [255, 107, 98], 1 - (t - 0.6) / 0.4, 3);
    if ((p.td || (p.k === 'fg' && p.good)) && t > run) { const q = (t - run) / (1 - run); for (let i = 0; i < 3; i++) wave(clamp(p.x1, -5, 105) * YARD, p.k === 'fg' ? 0 : y, 90 * ease(clamp(q * 1.4 - i * 0.2, 0, 1)), i % 2 ? [255, 255, 255] : c, 0.8 * (1 - clamp(q * 1.4 - i * 0.2, 0, 1)), 3); burst(clamp(p.x1, -5, 105) * YARD, p.k === 'fg' ? 0 : y, 4, q, c, 34, 60); }
  }
  const PEAK = { F: 95, P: 120, L: 20, G: 0 };
  function ballMark(p, a) { if (p.x == null) return; const [x, y] = ball(p), c = col[p.t]; if (p.k === 'hr') { flight([0, 0, 3], [x, y, 0], 100, 1, c, { w: 1.6, shade: false, head: 0, fade: 0.5 * a }); wave(x, y, 9, [255, 214, 90], a, 1.6); dot(x, y, 0, 5, c, a); } else if (p.k === 'hit') dot(x, y, 0, 4, c, 0.9 * a); else wave(x, y, 3.2, c, 0.5 * a, 1.2); }
  function ballPlay(p, t) {
    const c = col[p.t] || [220, 220, 220];
    if (p.x == null) { const u = clamp(t / 0.6, 0, 1); flight([0, 60, 6], [0, 0, 3], 2, u, [255, 255, 255], { w: 2.4 }); if (t > 0.6) wave(0, 0, 22 * ((t - 0.6) / 0.4), p.k === 'k' ? [255, 107, 98] : c, 1 - (t - 0.6) / 0.4, 3); return; }
    const [x, y] = ball(p), hr = p.k === 'hr', cut = hr ? 0.5 : 0.8; flight([0, 0, 3], [x, y, 0], hr ? 105 : PEAK[p.tr] ?? 30, clamp(t / cut, 0, 1), c, { w: hr ? 5 : 3.4 });
    if (t > cut) { const q = (t - cut) / (1 - cut); for (let i = 0; i < (hr ? 3 : 1); i++) wave(x, y, (hr ? 110 : 22) * ease(clamp(q * 1.4 - i * 0.2, 0, 1)), c, 1 - clamp(q * 1.4 - i * 0.2, 0, 1), 3); if (hr) burst(x, y, 12, q, c, 34, 70); }
  }

  /* ---------- one frame ---------- */
  function draw(i, t, snap) {
    if (!game || !W) return false; const p = game.plays[i] || null, moving = aim(p, t, snap); P = lens(cam);
    g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); g.lineJoin = 'round';
    const s = game.sport, old = (k) => (who ? 1 : mix(0.55, 1, clamp(1 - (i - k) / 40, 0, 1)));
    if (s === 'nhl') { const lit = p?.k === 'goal' && t > 0.3 ? 1 - (t - 0.3) / 0.7 : 0, e = p?.t === 'h' ? 1 : -1; rink(); for (let k = 0; k < i; k++) if (shown(game.plays[k])) hockeyMark(game.plays[k], old(k)); net(1, col.a, e === 1 ? lit : 0); net(-1, col.h, e === -1 ? lit : 0); if (p && t < 1) hockeyPlay(p, t); else if (p && shown(p)) hockeyMark(p, 1); }
    else if (s === 'mlb') { park(p); for (let k = 0; k < i; k++) if (shown(game.plays[k])) ballMark(game.plays[k], old(k)); if (p && t < 1) ballPlay(p, t); else if (p && shown(p)) ballMark(p, 1); }
    else { field(); if (p) chains(p); for (let k = 0; k < i; k++) { const q = game.plays[k]; if (shown(q)) footballMark(q, old(k), !who && q.d === p?.d); } if (p && t < 1) footballPlay(p, t); else if (p && shown(p)) footballMark(p, 1, true); }
    return moving;
  }
  return { size, draw, colors: () => col, set(v) { const fresh = !game || game.id !== v.id; game = v; if (fresh) { col = pair(v.home, v.away); cam = null; who = null; } }, only(id) { who = id; } };
}
