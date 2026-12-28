// MLB engine ("Bing Bong Live"): the day feed (games, every ball in play with Statcast, fastest pitches/swings,
// live at-bats), the odds board, game sheets, players, leaders, tickets — streamed the way the front end expects.
import { withConfirmed } from '../bookrules.js';
import { booksByData } from '../bookorder.js';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { json, text, redirect, readBody } from '../http.js';
import { SseHub } from '../sse.js';
import { createBets } from '../bets.js';
import { recordTelemetry } from '../telemetry.js';
import { invalidate } from '../fetch.js';
import * as src from './mlb-sources.js';

const FEED_MS = 2000, FRESH_FOR = 300_000, MAX_AGE = 600_000, LIVE_MAX_AGE = 50_000;
const HITS = new Set(['single', 'double', 'triple', 'home_run']);
const etDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const shift = (ymd, n) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : null; };
const scale = (o) => (o < 0 ? -o : 200 - o);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export async function create({ sport, store, activity, fourcodds }) {
  const BOOKS = JSON.parse(await fsp.readFile(new URL('../catalog/mlb-books.json', import.meta.url), 'utf8'));
  const KEYS_FALLBACK = JSON.parse(await fsp.readFile(new URL('../catalog/mlb-keys-2025.json', import.meta.url), 'utf8'));
  const hub = new SseHub();
  const hist = store.get('mlb_hist', {});         // pk -> { date, b:{book:{ml,rl,t}}, open, close, spark:{ml,t}, moves, f5open, seen:{playId: {at, live}}, events:{playId: Event} }
  const manual = store.get('mlb_manual', {});     // logId -> { pk: { book: Line } }
  const names = store.get('names', {}); const aliases = store.get('aliases', {}); const invites = store.get('mlb_invites', []);
  const linkCodes = new Map();
  const days = new Map();                          // date -> { payload, builtAt, json: {games, events, atbats, odds, extras} }
  const sources = {};                              // host -> status
  let refreshState = { in_progress: false, requested_at: null, completed_at: null, next_allowed_at: 0, cooldown_ms: 15000, result: null };
  const bets = createBets({ store, sport, onChange: (log) => pushBets(log) });
  const logOf = (ctx) => aliases[ctx.deviceId] || ctx.deviceId;
  const mark = (host, ok, err) => { const s = (sources[host] ||= { lastOk: 0, lastErr: null, fails: 0, pausedFor: 0, n: 0 }); s.n++; if (ok) { s.lastOk = Date.now(); s.lastErr = null; s.fails = 0; } else { s.lastErr = String(err?.message || err || 'error').slice(0, 120); s.fails++; } };
  const guard = (host, p) => p.then((v) => { mark(host, true); return v; }).catch((e) => { mark(host, false, e); return null; });

  /* ---------- lines & quotes (MLB shape) ---------- */
  function quote({ pk, book, mkt, side, odds, line, observedAt, receivedAt, source, isLive, providerId }) {
    if (odds == null || !Number.isFinite(odds) || Math.abs(odds) < 100) return null;
    const obs = observedAt ? new Date(observedAt).toISOString() : null; const rec = new Date(receivedAt).toISOString();
    const maxAge = isLive ? LIVE_MAX_AGE : MAX_AGE; const age = obs ? Date.now() - Date.parse(obs) : null;
    const freshness = !obs ? 'UNVERIFIED' : age > maxAge ? 'STALE' : age > FRESH_FOR ? 'AGING' : 'FRESH';
    const q = { source_observed_at: obs, market_status: 'active', is_live: !!isLive, line_value: mkt === 'ml' ? null : line, american_odds: odds, received_at: rec, src: source, source, freshness, reason_code: !obs ? 'MISSING_SOURCE_TIMESTAMP' : freshness === 'STALE' ? 'SOURCE_QUOTE_STALE' : null, age_ms: age, fresh_for_ms: FRESH_FOR, max_age_ms: maxAge, actionable: freshness === 'FRESH' || freshness === 'AGING', pair_id: `${source}:${book}:${pk}:${mkt}:${line ?? 'ml'}`, provider_event_id: providerId != null ? String(providerId) : undefined, timestamp_kind: obs ? 'SOURCE_CLOCK' : 'FEED_DELIVERY' };
    if (!obs) q.provider_received_at = rec;
    return q;
  }
  function line({ pk, book, ml, rl, t, source, observedAt, receivedAt, isLive = false, providerId }) {
    const Q = (mkt, side, odds, lv) => quote({ pk, book, mkt, side, odds, line: lv, observedAt, receivedAt, source, isLive, providerId });
    const qm = {};
    if (ml && ml[0] != null && ml[1] != null) { const h = Q('ml', 'home', ml[0], null), a = Q('ml', 'away', ml[1], null); if (h && a) qm.ml = { home: h, away: a }; }
    if (rl && rl.line != null && rl.odds?.[0] != null && rl.odds?.[1] != null) { const h = Q('rl', 'home', rl.odds[0], rl.line), a = Q('rl', 'away', rl.odds[1], -rl.line); if (h && a) qm.rl = { home: h, away: a }; }
    if (t && t.line != null && t.odds?.[0] != null && t.odds?.[1] != null) { const o = Q('t', 'over', t.odds[0], t.line), u = Q('t', 'under', t.odds[1], t.line); if (o && u) qm.t = { over: o, under: u }; }
    const any = Object.values(qm).flatMap((x) => Object.values(x))[0];
    return { ml: [ml?.[0] ?? null, ml?.[1] ?? null], rl: rl && rl.line != null ? { line: rl.line, odds: [rl.odds?.[0] ?? null, rl.odds?.[1] ?? null] } : null, t: t && t.line != null ? { line: t.line, odds: [t.odds?.[0] ?? null, t.odds?.[1] ?? null] } : null, market_sources: { ml: source, rl: source, t: source }, seen: Date.parse(receivedAt), src: source, source, is_live: !!isLive, received_at: new Date(receivedAt).toISOString(), source_observed_at: any?.source_observed_at ?? null, freshness: any?.freshness || 'UNVERIFIED', reason_code: any?.reason_code ?? null, actionable: !!any?.actionable, fresh_for_ms: FRESH_FOR, max_age_ms: isLive ? LIVE_MAX_AGE : MAX_AGE, quote_meta: qm };
  }
  const H = (pk, date) => { const h = (hist[pk] ||= { date, b: {}, open: null, close: null, spark: { ml: [], t: [] }, moves: [], f5open: null, seen: {}, events: {} }); if (date) h.date = date; return h; };
  function trackOdds(pk, books, f5, isLive) {
    const h = H(pk); const now = Date.now(); let dirty = false;
    for (const [book, L] of Object.entries(books)) {
      if (book === 'open') continue; const hb = (h.b[book] ||= { ml: [], rl: [], t: [] });
      const push = (arr, pt) => { const last = arr[arr.length - 1]; if (!last || last.slice(1).some((v, i) => v !== pt[i + 1])) { arr.push(pt); if (arr.length > 500) arr.shift(); dirty = true; } };
      if (L.ml[0] != null && L.ml[1] != null) push(hb.ml, [now, L.ml[0], L.ml[1]]); if (L.rl) push(hb.rl, [now, L.rl.line, L.rl.odds[0], L.rl.odds[1]]); if (L.t) push(hb.t, [now, L.t.line, L.t.odds[0], L.t.odds[1]]);
    }
    const cons = books.cons;
    if (cons) {
      if (!h.open) { h.open = { ml: cons.ml, rl: cons.rl, t: cons.t, seen: now, src: 'an' }; dirty = true; }
      const lm = h.spark.ml[h.spark.ml.length - 1], lt = h.spark.t[h.spark.t.length - 1];
      if (cons.ml[0] != null && (!lm || lm[1] !== cons.ml[0])) { h.spark.ml.push([now, cons.ml[0]]); if (h.spark.ml.length > 300) h.spark.ml.shift(); dirty = true; if (lm && Math.abs(scale(cons.ml[0]) - scale(lm[1])) >= 20) addMove(h, pk, 'ml', lm[1], cons.ml[0], scale(cons.ml[0]) > scale(lm[1]) ? 'away' : 'home'); }
      if (cons.t && (!lt || lt[1] !== cons.t.line)) { h.spark.t.push([now, cons.t.line]); if (h.spark.t.length > 300) h.spark.t.shift(); dirty = true; if (lt && Math.abs(cons.t.line - lt[1]) >= 0.5) addMove(h, pk, 't', lt[1], cons.t.line, cons.t.line > lt[1] ? 'over' : 'under'); }
    }
    if (f5?.pin && !h.f5open) { h.f5open = { ml: f5.pin.ml, rl: f5.pin.rl, t: f5.pin.t, seen: now, src: 'pin' }; dirty = true; }
    if (dirty) store.save('mlb_hist');
    return h;
  }
  const pendingMoves = [];
  function addMove(h, pk, mkt, from, to, dir) { const m = { id: `${pk}-move-${mkt}-${Date.now()}`, pk: Number(pk), kind: mkt === 'ml' && Math.sign(from) !== Math.sign(to) ? 'flip' : 'move', mkt, from, to, dir, t: Date.now(), books: ['cons'] }; h.moves.push(m); if (h.moves.length > 40) h.moves.shift(); pendingMoves.push(m); }

  /* ---------- the day ---------- */
  async function buildDay(date) {
    const today = date === etDate(); const prev = days.get(date);
    const anyLive = !!prev && prev.payload.games.some((g) => g.state === 'Live');
    const [sched, an, pin, inj] = await Promise.all([
      guard('statsapi.mlb.com', src.schedule(date, anyLive ? 3e3 : 45e3)), guard('api.actionnetwork.com', src.anDay(date, anyLive ? 8e3 : 30e3)), guard('guest.api.arcadia.pinnacle.com', src.pinnacle()), guard('site.api.espn.com', src.injuries()),
    ]);
    if (!sched) return prev ? { payload: prev.payload, changed: false } : null;
    const games = [], events = [], pitches = [], swings = [], atbats = {}, oddsGames = {}; let feedAt = 0;
    for (const sg of sched.games) {
      const pk = sg.gamePk; const state = sg.status?.abstractGameState || 'Preview'; const isLive = state === 'Live', isFinal = state === 'Final';
      const ls = sg.linescore || {}; const tm = (side) => { const t = sg.teams?.[side] || {}; const team = t.team || {}; return { id: team.id, abbr: team.abbreviation, name: team.teamName || team.name, full: team.name, score: ls.teams?.[side]?.runs ?? (isFinal || isLive ? t.score ?? null : null), hits: ls.teams?.[side]?.hits ?? null, record: t.leagueRecord ? `${t.leagueRecord.wins}-${t.leagueRecord.losses}` : '' }; };
      const home = tm('home'), away = tm('away');
      const venueInfo = await guard('statsapi.mlb.com', src.venue(sg.venue?.id));
      const game = { pk, start: sg.gameDate, state, detail: sg.status?.detailedState || '', away, home, inning: ls.currentInning ?? null, half: ls.inningState === 'Middle' || ls.inningState === 'End' ? ls.inningState : ls.inningHalf ?? null, outs: ls.outs ?? null, venue: { id: sg.venue?.id, name: sg.venue?.name || '', field: sg.venue?.fieldInfo || venueInfo?.field || null }, feedAt: 0, wp: null, logN: 0, wpN: 0 };
      const h = H(pk, date);
      // Plays, Statcast, win probability, video for started games
      let feed = null, wpRows = [], sav = null, clips = [];
      if (!(state === 'Preview')) {
        [feed, wpRows, sav, clips] = await Promise.all([guard('statsapi.mlb.com', src.liveFeed(pk, isLive ? FEED_MS : 10 * 60e3)), guard('statsapi.mlb.com', src.winProbability(pk, isLive ? 4e3 : 3600e3)).then((x) => x || []), guard('baseballsavant.mlb.com', src.savant(pk, isLive ? 15e3 : 3600e3)), guard('statsapi.mlb.com', src.content(pk, isLive ? 60e3 : 10 * 60e3)).then((x) => x || [])]);
        if (feed) {
          const ld = feed.json.liveData || {}; const plays = ld.plays?.allPlays || []; game.feedAt = feed.fetchedAt; feedAt = Math.max(feedAt, isLive ? feed.fetchedAt : 0);
          game.logN = plays.filter((p) => p.about?.isComplete).length; game.wpN = wpRows.length; game.wp = wpRows.length ? num(wpRows[wpRows.length - 1].homeTeamWinProbability) : null;
          const lsf = ld.linescore || {}; if (isLive) { game.inning = lsf.currentInning ?? game.inning; game.half = lsf.inningState === 'Middle' || lsf.inningState === 'End' ? lsf.inningState : lsf.inningHalf; game.outs = lsf.outs ?? game.outs; game.home.score = lsf.teams?.home?.runs ?? game.home.score; game.away.score = lsf.teams?.away?.runs ?? game.away.score; game.home.hits = lsf.teams?.home?.hits ?? null; game.away.hits = lsf.teams?.away?.hits ?? null; }
          const box = ld.boxscore?.teams || {}; const seasonHR = (side, id) => box[side]?.players?.['ID' + id]?.seasonStats?.batting?.homeRuns ?? null;
          for (const p of plays) {
            if (!p.about?.isComplete) continue;
            const inPlay = [...(p.playEvents || [])].reverse().find((e) => e.isPitch && e.details?.isInPlay) || null;
            const hd = inPlay?.hitData || (p.playEvents || []).map((e) => e.hitData).filter(Boolean).pop() || null;
            const et = p.result?.eventType || ''; const isHit = HITS.has(et), isHR = et === 'home_run';
            if (!hd && !isHit) continue;
            const playId = inPlay?.playId || `${pk}-${p.about.atBatIndex}`; const sv = sav?.byPlay?.[playId] || null;
            const batSide = p.about.halfInning === 'bottom' ? 'home' : 'away'; const team = batSide === 'home' ? home : away, opp = batSide === 'home' ? away : home;
            const seen = h.seen[playId] || (h.seen[playId] = { at: Date.now(), live: isLive }); if (!h.seen[playId].at) h.seen[playId] = seen;
            const wpRow = wpRows.find((w) => w.about?.atBatIndex === p.about.atBatIndex) || wpRows[p.about.atBatIndex] || null; const wpAfter = num(wpRow?.homeTeamWinProbability); const wpAdded = num(wpRow?.homeTeamWinProbabilityAdded);
            const bId = p.matchup?.batter?.id; const endT = Date.parse(p.about.endTime || 0);
            const clip = isHR ? clips.filter((c) => c.isHomer && c.mp4 && (!c.players.length || c.players.includes(String(bId)))).map((c) => ({ c, d: Math.abs(Date.parse(c.date || 0) - endT) })).filter((x) => x.d < 12 * 3600e3).sort((a, b) => a.d - b.d)[0]?.c : null;
            const ev = { id: playId, pk, ab: p.about.atBatIndex, t: p.about.endTime, contact: inPlay?.startTime || p.about.endTime, inning: p.about.inning, half: p.about.halfInning, kind: et, label: p.result?.event || '', desc: p.result?.description || '', rbi: p.result?.rbi || 0, score: { away: p.result?.awayScore ?? null, home: p.result?.homeScore ?? null }, batter: { id: bId, name: p.matchup?.batter?.fullName || sv?.batter_name || '', side: p.matchup?.batSide?.code || sv?.stand || null }, pitcher: { id: p.matchup?.pitcher?.id, name: p.matchup?.pitcher?.fullName || '' }, team: { id: team.id, abbr: team.abbr }, opp: { id: opp.id, abbr: opp.abbr }, ev: num(hd?.launchSpeed ?? sv?.hit_speed), la: num(hd?.launchAngle ?? sv?.hit_angle), dist: num(hd?.totalDistance ?? sv?.hit_distance), traj: hd?.trajectory || null, hard: hd?.hardness || null, cx: num(hd?.coordinates?.coordX ?? sv?.hc_x), cy: num(hd?.coordinates?.coordY ?? sv?.hc_y), isHit, isHR, seasonHR: isHR ? seasonHR(batSide, bId) : null, grandSlam: isHR && (p.result?.rbi || 0) === 4, inside: isHR && /inside-the-park/i.test(p.result?.description || ''), walkoff: isHR && batSide === 'home' && p.about.inning >= 9 && (p.result?.homeScore ?? 0) > (p.result?.awayScore ?? 0) && plays[plays.length - 1] === p && isFinal, seenAt: seen.at, live: !!seen.live, wp: wpAfter != null ? { after: wpAfter, added: wpAdded != null ? (batSide === 'home' ? wpAdded : -wpAdded) : null } : undefined, barrel: sv ? sv.is_barrel === 1 : null, pitchMph: num(sv?.start_speed ?? inPlay?.pitchData?.startSpeed), pitchName: sv?.pitch_name || inPlay?.details?.type?.description || null, xba: sv?.xba != null && sv.xba !== '' ? Number(sv.xba) : null, bat: num(sv?.batSpeed), parks: sv?.contextMetrics?.homeRunBallparks ?? null, ...(clip ? { video: { mp4: clip.mp4, thumb: clip.thumb, title: clip.title, dur: clip.dur } } : {}) };
            events.push(ev); if (isHR) h.events[playId] = { ...ev, date }; 
          }
          for (const p of plays) for (const e of p.playEvents || []) if (e.isPitch && e.pitchData?.startSpeed) pitches.push({ id: e.playId || `${pk}-${p.about.atBatIndex}-${e.index}`, pk, inning: p.about.inning, half: p.about.halfInning, mph: Math.round(e.pitchData.startSpeed * 10) / 10, type: e.details?.type?.description || '', pitcher: { id: p.matchup?.pitcher?.id, name: p.matchup?.pitcher?.fullName || '' }, batter: { id: p.matchup?.batter?.id, name: p.matchup?.batter?.fullName || '' }, team: (p.about.halfInning === 'top' ? home : away).abbr, result: e.details?.description || '' });
          for (const r of sav?.pitches || []) { const bs = num(r.batSpeed ?? r.bat_speed); if (bs != null && bs > 0) swings.push({ id: r.play_id, pk, inning: r.inning, half: r.half_inning, mph: bs, batter: { id: r.batter, name: r.batter_name }, team: r.team_batting, result: r.events || r.description || r.call_name || '', ev: num(r.hit_speed) }); }
          if (isLive) { const ab = atBat(ld, home, away); if (ab) atbats[pk] = ab; }
          store.save('mlb_hist');
        }
      }
      games.push(game);
      // Odds
      const anG = an ? src.matchAn(an.games, home.full, away.full, home.abbr, away.abbr) : null; const pinG = pin ? src.matchPin(pin.games, home.full, away.full) : null;
      const books = {}, live = {};
      if (anG) for (const [k, L] of Object.entries(anG.books)) { const verified = k !== 'cons' && k !== 'open' && L.status === 'active'; const ln = line({ pk, book: k, ml: L.ml, rl: L.rl, t: L.t, source: 'an', observedAt: verified ? an.fetchedAt : null, receivedAt: an.fetchedAt, isLive: false, providerId: anG.id }); if (isLive && L.live) live[k] = line({ pk, book: k, ml: L.ml, rl: L.rl, t: L.t, source: 'an', observedAt: verified ? an.fetchedAt : null, receivedAt: an.fetchedAt, isLive: true, providerId: anG.id }); else books[k] = ln; }
      const pf = pinG?.markets?.full; if (pf && !isLive) books.pin = line({ pk, book: 'pin', ml: pf.ml, rl: pf.rl, t: pf.t, source: 'pin', observedAt: pin.fetchedAt, receivedAt: pin.fetchedAt, providerId: pinG.id });
      const f5 = {}; const p5 = pinG?.markets?.f5; if (p5 && !isLive) f5.pin = line({ pk, book: 'pin', ml: p5.ml, rl: p5.rl, t: p5.t, source: 'pin', observedAt: pin.fetchedAt, receivedAt: pin.fetchedAt, providerId: pinG.id });
      const hh = trackOdds(pk, books, f5, isLive);
      if (hh.open) books.open = { ...line({ pk, book: 'open', ml: hh.open.ml, rl: hh.open.rl, t: hh.open.t, source: 'an', receivedAt: hh.open.seen }), seen: hh.open.seen }; if (hh.f5open) f5.open = { ...line({ pk, book: 'open', ml: hh.f5open.ml, rl: hh.f5open.rl, t: hh.f5open.t, source: 'pin', receivedAt: hh.f5open.seen }), seen: hh.f5open.seen };
      if (state !== 'Preview' && !hh.close && (hh.lastCons || books.cons)) { const c = hh.lastCons || books.cons; hh.close = { ...c, quote_meta: c.quote_meta, seen: Date.now(), evidence_status: 'OBSERVED_PREGAME', book: 'cons', at: Date.now(), actionable: false }; store.save('mlb_hist'); }
      if (state === 'Preview' && books.cons) { hh.lastCons = books.cons; }
      const ttP = pf?.tt; const tt = ttP && (ttP.home || ttP.away) ? { away: ttP.away || { pts: null, over: null, under: null }, home: ttP.home || { pts: null, over: null, under: null } } : undefined;
      const wx = state === 'Preview' ? await src.weatherAt(venueInfo, sg.gameDate, sg.venue?.fieldInfo?.roofType || venueInfo?.field?.roofType).catch(() => null) : null;
      oddsGames[pk] = { pk, books, open: hh.open, close: state !== 'Preview' ? hh.close : null, moves: hh.moves.slice(-10), spark: { ml: hh.spark.ml.slice(-80), t: hh.spark.t.slice(-80) }, splits: anG?.books?.cons?.splits || { ml: null, rl: null, t: null }, wx, f5, ...(tt ? { tt } : {}), at: Date.now(), live, live_max_age_ms: LIVE_MAX_AGE, tickets: anG?.tickets ?? null };
    }
    pitches.sort((a, b) => b.mph - a.mph); swings.sort((a, b) => b.mph - a.mph);
    games.sort((a, b) => a.start.localeCompare(b.start) || a.pk - b.pk); events.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    const priced = Object.values(oddsGames).filter((o) => Object.keys(o.books).some((k) => k !== 'open')).length;
    const stat = (host) => { const s = sources[host] || {}; return { state: s.lastErr ? 'error' : s.lastOk ? 'idle' : 'waiting', date, requested_date: date, checked_at: s.lastOk || null, received_at: s.lastOk ? new Date(s.lastOk).toISOString() : null, last_success_at: s.lastOk || null, source_observed_at: null, source_clock_quotes: 0, observed_quotes: 0, last_error: s.lastErr || null, last_error_at: s.lastErr ? Date.now() : null, next_refresh_at: Date.now() + 30e3, matched_games: priced, provider_games: an?.games?.length ?? 0 }; };
    const streamOff = { at: null, received_at: null, source_observed_at: null, date, games: 0, matched: 0, state: 'off', provider: 'none', enabled: false, connection: 'polling', connected: false, streamHealthy: false, websocketAccess: 'not_included', books: [] };
    const odds = { games: oddsGames, books: booksByData(BOOKS, Object.values(oddsGames).map((o) => o.books)), moves: Object.values(oddsGames).flatMap((o) => o.moves).sort((a, b) => b.t - a.t).slice(0, 60), sources: { an: stat('api.actionnetwork.com'), an1: { ...stat('api.actionnetwork.com'), state: 'off', observed_quotes: 0 }, pin: stat('guest.api.arcadia.pinnacle.com'), espn: stat('site.api.espn.com'), vsin: { ...stat('data.vsin.com'), state: 'off', last_error: 'VSiN feed not configured' }, owls: streamOff, sharp: streamOff }, coverage: coverageFor(oddsGames, games), refresh: refreshState };
    if (today) { const tom = shift(date, 1); const ts = await guard('statsapi.mlb.com', src.schedule(tom, 10 * 60e3)); const ta = await guard('api.actionnetwork.com', src.anDay(tom, 10 * 60e3)); odds.next = { date: tom, games: ts?.games?.length || 0, priced: ta?.games?.filter((g) => Object.keys(g.books).length).length || 0 }; }
    const payload = { date, today, now: Date.now(), feedMs: FEED_MS, games, events, pitches: pitches.slice(0, 15), swings: swings.slice(0, 15), pending: [], atbats, odds, bets: [], feedAt };
    const snap = { games: new Map(games.map((g) => [g.pk, JSON.stringify({ ...g, feedAt: 0 })])), events: new Map(events.map((e) => [e.id, JSON.stringify(e)])), atbats: new Map(Object.entries(atbats).map(([k, v]) => [k, JSON.stringify(v)])), odds: new Map(Object.entries(oddsGames).map(([k, v]) => [k, JSON.stringify({ ...v, at: 0 })])), extras: JSON.stringify([payload.pitches, payload.swings]) };
    days.set(date, { payload, builtAt: Date.now(), snap });
    if (games.some((g) => g.state === 'Final')) bets.autoSettle(new Map(games.map((g) => [String(g.pk), g])), settleLeg);
    return { payload, changed: !prev || prev.snap !== snap, prev };
  }
  function coverageFor(oddsGames, games) {
    const active = games.filter((g) => g.state !== 'Final').length; let books = new Set(), fresh = 0, unver = 0, stale = 0; const missing = [];
    for (const o of Object.values(oddsGames)) for (const [k, L] of Object.entries(o.books)) { if (k === 'open') continue; books.add(k); for (const m of ['ml', 'rl', 't']) { const q = L.quote_meta?.[m]; if (!q) { if (k !== 'cons') missing.push({ pk: o.pk, book: k, market: m, reason: 'NO_COMPLETE_QUOTE' }); continue; } for (const s of Object.values(q)) { if (s.freshness === 'FRESH' || s.freshness === 'AGING') fresh++; else if (s.freshness === 'STALE') stale++; else unver++; } } }
    return { active_games: active, games_with_prices: Object.values(oddsGames).filter((o) => Object.keys(o.books).some((k) => k !== 'open')).length, books_with_prices: books.size, markets: {}, missing: missing.slice(0, 200), fresh_selections: fresh, aging_selections: 0, stale_selections: stale, unverified_selections: unver, suspended_selections: 0, conflicted_selections: 0, by_book: {} };
  }
  function atBat(ld, home, away) {
    const cp = ld.plays?.currentPlay; if (!cp) return null; const ls = ld.linescore || {}; const box = ld.boxscore?.teams || {};
    const half = cp.about?.halfInning || (ls.isTopInning ? 'top' : 'bottom'); const batSide = half === 'top' ? 'away' : 'home';
    const bp = box[batSide]?.players?.['ID' + cp.matchup?.batter?.id]; const pp = box[batSide === 'home' ? 'away' : 'home']?.players?.['ID' + cp.matchup?.pitcher?.id];
    const sum = bp?.stats?.batting?.summary || ''; const today = sum ? sum.split('|')[0].trim().replace(/^(\d+)-(\d+)/, '$1-for-$2') : '';
    const pitchesList = (cp.playEvents || []).filter((e) => e.isPitch).map((e, i) => ({ n: i + 1, type: e.details?.type?.description || '', mph: e.pitchData?.startSpeed ?? null, call: (e.details?.description || '').replace(' (Blocked)', ''), count: `${e.count?.balls ?? 0}-${e.count?.strikes ?? 0}`, px: e.pitchData?.coordinates?.pX ?? null, pz: e.pitchData?.coordinates?.pZ ?? null, top: e.pitchData?.strikeZoneTop ?? 3.4, bot: e.pitchData?.strikeZoneBottom ?? 1.6, k: e.details?.isInPlay ? 'X' : e.details?.isStrike ? 'S' : 'B' }));
    const bases = { first: !!ls.offense?.first, second: !!ls.offense?.second, third: !!ls.offense?.third };
    return { ab: cp.about?.atBatIndex ?? 0, inning: cp.about?.inning ?? ls.currentInning, half, outs: ls.outs ?? cp.count?.outs ?? 0, balls: cp.count?.balls ?? ls.balls ?? 0, strikes: cp.count?.strikes ?? ls.strikes ?? 0, bases, score: { away: ls.teams?.away?.runs ?? 0, home: ls.teams?.home?.runs ?? 0 }, team: { abbr: (batSide === 'home' ? home : away).abbr }, opp: { abbr: (batSide === 'home' ? away : home).abbr }, batter: { id: cp.matchup?.batter?.id, name: cp.matchup?.batter?.fullName || '', today, season: { avg: bp?.seasonStats?.batting?.avg ?? null, hr: bp?.seasonStats?.batting?.homeRuns ?? null, ops: bp?.seasonStats?.batting?.ops ?? null } }, pitcher: { id: cp.matchup?.pitcher?.id, name: cp.matchup?.pitcher?.fullName || '', pitches: pp?.stats?.pitching?.numberOfPitches ?? pp?.stats?.pitching?.pitchesThrown ?? null, season: { era: pp?.seasonStats?.pitching?.era ?? null } }, pitches: pitchesList, ...(cp.about?.isComplete && cp.result?.event ? { result: { event: cp.result.event, desc: cp.result.description || '' } } : {}), onDeck: ls.offense?.onDeck ? { id: ls.offense.onDeck.id, name: ls.offense.onDeck.fullName } : undefined, inHole: ls.offense?.inHole ? { id: ls.offense.inHole.id, name: ls.offense.inHole.fullName } : undefined };
  }
  function settleLeg(leg, g) {
    if (g.state !== 'Final' || g.home.score == null || g.away.score == null) return null;
    const h = g.home.score, a = g.away.score, margin = h - a, total = h + a, fin = { a, h }; const res = (ok, push) => ({ state: push ? 'push' : ok ? 'won' : 'lost', final: fin });
    const m = String(leg.mkt).replace(/^f5/, ''); if (String(leg.mkt).startsWith('f5')) return null; // first-five grading needs inning splits; left open
    if (m === 'ml') return res(leg.side === 'home' ? margin > 0 : margin < 0, margin === 0);
    if (m === 'rl' || m === 's') { const adj = (leg.side === 'home' ? margin : -margin) + Number(leg.line ?? 0); return res(adj > 0, adj === 0); }
    if (m === 't') { const ln = Number(leg.line); if (!Number.isFinite(ln)) return null; return res(leg.side === 'over' ? total > ln : total < ln, total === ln); }
    return null;
  }

  /* ---------- streaming ---------- */
  const meFor = (ctx) => ({ role: ctx.owner ? 'owner' : 'guest', name: names[logOf(ctx)] || '', named: !!names[logOf(ctx)], owner: '', shared: true });
  // 4codds bridge: overlay Nevada/sharp books onto an MLB game's odds (run line maps to 4codds 'sp').
  function mergeFC(g, odds) {
    const o = odds.games[g.pk]; if (!o) return false;
    const fc = fourcodds && fourcodds.linesFor('mlb', g.home.full || g.home.name, g.away.full || g.away.name, g.home.abbr, g.away.abbr, g.start);
    if (!fc) return false; let any = false;
    for (const [bk, L] of Object.entries(fc.books || {})) {
      if (!L || (L.ml == null && L.s == null && L.t == null)) continue;
      o.books[bk] = withConfirmed(line({ pk: g.pk, book: bk, ml: L.ml || [null, null], rl: L.s != null ? { line: L.s, odds: L.so || [null, null] } : null, t: L.t != null ? { line: L.t, odds: L.to || [null, null] } : null, source: L.src || '4codds', observedAt: L.at || Date.now(), receivedAt: L.seenAt || L.at || Date.now() }), L);
      any = true;
    }
    return any;
  }
  function overlayFC(payload) { if (fourcodds) for (const g of payload.games) if (g.state !== 'Final') mergeFC(g, payload.odds); payload.odds.books = booksByData(BOOKS, Object.values(payload.odds.games).map((o) => o.books)); return payload; }
  function applyLive() { if (!fourcodds || !hub.size) return; const d = days.get(etDate()); if (!d) return; for (const g of d.payload.games) { if (g.state === 'Final') continue; const o = d.payload.odds.games[g.pk]; if (!o) continue; const before = JSON.stringify(o.books); if (mergeFC(g, d.payload.odds) && JSON.stringify(o.books) !== before) hub.broadcast('odds', o); } }
  const withClient = (payload, ctx) => ({ me: meFor(ctx), ...overlayFC(payload), now: Date.now(), bets: bets.mine(logOf(ctx)) });
  function pushBets(log) { for (const c of hub.clients) if (!log || c.logId === log) hub.sendTo(c, 'bets', bets.mine(c.logId)); }
  let lastStatusAt = 0;
  async function refresh() {
    const today = etDate(); const r = await buildDay(today).catch((e) => { console.error('mlb build:', e.message); return null; }); if (!r || !hub.size) return;
    const { payload, prev } = r; const cur = days.get(today).snap; overlayFC(payload);   // a rebuilt day must not drop the feed books until the next feed poll
    if (!prev) { for (const c of hub.clients) hub.sendTo(c, 'snapshot', withClient(payload, c.ctx)); return; }
    if (prev.payload.date !== payload.date) { for (const c of hub.clients) hub.sendTo(c, 'snapshot', withClient(payload, c.ctx)); return; }
    for (const [pk, j] of cur.games) if (prev.snap.games.get(pk) !== j) hub.broadcast('game', payload.games.find((g) => g.pk === pk));
    for (const [id, j] of cur.events) if (prev.snap.events.get(id) !== j) hub.broadcast('event', payload.events.find((e) => e.id === id));
    for (const [id] of prev.snap.events) if (!cur.events.has(id)) hub.broadcast('remove', { id });
    for (const [pk, j] of cur.atbats) if (prev.snap.atbats.get(pk) !== j) hub.broadcast('atbat', { pk: Number(pk), ab: payload.atbats[pk] });
    for (const [pk] of prev.snap.atbats) if (!cur.atbats.has(pk)) hub.broadcast('atbat', { pk: Number(pk), ab: null });
    if (cur.extras !== prev.snap.extras) hub.broadcast('extras', { pitches: payload.pitches, swings: payload.swings });
    for (const [pk, j] of cur.odds) if (prev.snap.odds.get(pk) !== j) hub.broadcast('odds', payload.odds.games[pk]);
    while (pendingMoves.length) hub.broadcast('move', pendingMoves.shift());
    if (Date.now() - lastStatusAt > 10e3) { lastStatusAt = Date.now(); hub.broadcast('odds_status', { date: today, now: Date.now(), sources: payload.odds.sources, coverage: payload.odds.coverage, refresh: refreshState, next: payload.odds.next ?? null }); }
  }
  let timer = null;
  async function loop() {
    try { const d = days.get(etDate()); const live = !!d && d.payload.games.some((g) => g.state === 'Live'); if (hub.size || !d) await refresh(); const d2 = days.get(etDate()); const live2 = !!d2 && d2.payload.games.some((g) => g.state === 'Live'); timer = setTimeout(loop, live || live2 ? FEED_MS : hub.size ? 30e3 : 120e3); }
    catch (err) { console.error('mlb loop:', err.message); timer = setTimeout(loop, 30e3); }
  }
  const tickTimer = setInterval(() => { if (!hub.size) return; const d = days.get(etDate()); hub.broadcast('tick', { now: Date.now(), live: d ? d.payload.games.filter((g) => g.state === 'Live').length : 0, feedAt: d?.payload.feedAt || 0 }); }, FEED_MS); tickTimer.unref?.();
  loop();

  /* ---------- routes ---------- */
  const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && Number.isFinite(Date.parse(s + 'T12:00:00Z')) ? s : null;
  async function day(date) { const hit = days.get(date); const live = hit?.payload.games.some((g) => g.state === 'Live'); const ttl = date === etDate() ? (live ? FEED_MS : 30e3) : 10 * 60e3; if (hit && Date.now() - hit.builtAt < ttl) return hit.payload; const r = await buildDay(date); return r?.payload || null; }
  async function handle(req, res, ctx) {
    const { rest, deviceId } = ctx; const q = ctx.url.searchParams; ctx.logId = logOf(ctx); const log = ctx.logId;
    if (rest === '/stream') { const client = hub.add(req, res); client.deviceId = deviceId; client.logId = log; client.ctx = ctx; day(etDate()).then((p) => hub.sendTo(client, 'snapshot', withClient(p, ctx))).catch(() => {}); return true; }
    if (rest === '/day') { const date = validDate(q.get('date')); if (!date) return json(req, res, 400, { error: 'Use ?date=YYYY-MM-DD' }), true; const p = await day(date); if (!p) return json(req, res, 503, { error: 'MLB schedule unavailable right now.' }), true; return json(req, res, 200, withClient(p, ctx)), true; }
    let m;
    if (rest === '/odds') {
      const date = validDate(q.get('date')); if (!date) return json(req, res, 400, { error: 'Use ?date=YYYY-MM-DD' }), true;
      if (q.get('refresh') === '1') { if (refreshState.next_allowed_at > Date.now()) return json(req, res, 429, { error: `Refresh in ${Math.ceil((refreshState.next_allowed_at - Date.now()) / 1000)}s` }), true; refreshState = { ...refreshState, in_progress: true, requested_at: Date.now() }; invalidate(`mlb:an:${date}`); invalidate('mlb:pin'); days.delete(date); const p = await day(date); refreshState = { in_progress: false, requested_at: refreshState.requested_at, completed_at: Date.now(), next_allowed_at: Date.now() + 15000, cooldown_ms: 15000, result: p ? 'ok' : 'error' }; if (!p) return json(req, res, 503, { error: 'Refresh failed.' }), true; return json(req, res, 200, { date, now: Date.now(), ...p.odds, refresh: refreshState }), true; }
      const p = await day(date); if (!p) return json(req, res, 503, { error: 'Odds unavailable.' }), true; return json(req, res, 200, { date, now: Date.now(), ...p.odds }), true;
    }
    if ((m = rest.match(/^\/odds\/(\d+)$/))) {
      const pk = Number(m[1]); const h = hist[pk]; const date = h?.date || etDate(); const p = await day(date); const o = p?.odds.games[pk] || null; const g = p?.games.find((x) => x.pk === pk);
      const inj = await src.injuries().catch(() => null);
      const ref = h && Object.keys(h.b).length ? { open: h.open ? { cons: { ...(h.open.ml?.[0] != null && h.open.ml?.[1] != null ? { ml: { line: null, prices: [h.open.ml[0], h.open.ml[1]], observed_at: [new Date(h.open.seen).toISOString(), new Date(h.open.seen).toISOString()] } } : {}), ...(h.open.rl ? { s: { line: h.open.rl.line, prices: h.open.rl.odds } } : {}), ...(h.open.t ? { t: { line: h.open.t.line, prices: h.open.t.odds } } : {}) } } : {}, close: h.close ? { cons: { ...(h.close.ml?.[0] != null && h.close.ml?.[1] != null ? { ml: { line: null, prices: [h.close.ml[0], h.close.ml[1]] } } : {}), ...(h.close.rl ? { s: { line: h.close.rl.line, prices: h.close.rl.odds } } : {}), ...(h.close.t ? { t: { line: h.close.t.line, prices: h.close.t.odds } } : {}) } } : {}, history: Object.fromEntries(Object.entries(h.b).map(([k, b]) => [k, { ml: b.ml.map((r) => [r[0], null, r[1]]), s: b.rl.map((r) => [r[0], r[1]]), t: b.t.map((r) => [r[0], r[1]]) }])) } : null;
      return json(req, res, 200, { odds: o, hist: h ? { b: h.b, open: h.open, close: h.close, moves: h.moves } : { b: {} }, reference: ref, injuryReport: inj && g ? { at: inj.at, source: 'espn_league_injuries', away: src.injuriesFor ? [] : (inj.byName[src.norm(g.away.full)] || []), home: inj.byName[src.norm(g.home.full)] || [] } : null }), true;
    }
    if ((m = rest.match(/^\/game\/(\d+)$/))) {
      const pk = Number(m[1]); const feed = await guard('statsapi.mlb.com', src.liveFeed(pk, 4e3)); if (!feed) return json(req, res, 404, { error: 'Game not found.' }), true;
      const date = feed.json.gameData?.datetime?.officialDate || etDate(); const p = await day(date); let g = p?.games.find((x) => x.pk === pk);
      const ld = feed.json.liveData || {}; const plays = ld.plays?.allPlays || []; const wpRows = await guard('statsapi.mlb.com', src.winProbability(pk, 4e3)) || [];
      if (!g) { const gd = feed.json.gameData || {}; const tm = (s) => ({ id: gd.teams?.[s]?.id, abbr: gd.teams?.[s]?.abbreviation, name: gd.teams?.[s]?.teamName, full: gd.teams?.[s]?.name, score: ld.linescore?.teams?.[s]?.runs ?? null, hits: ld.linescore?.teams?.[s]?.hits ?? null, record: '' }); g = { pk, start: gd.datetime?.dateTime, state: gd.status?.abstractGameState, detail: gd.status?.detailedState, away: tm('away'), home: tm('home'), inning: ld.linescore?.currentInning ?? null, half: ld.linescore?.inningHalf ?? null, outs: ld.linescore?.outs ?? null, venue: { id: gd.venue?.id, name: gd.venue?.name, field: gd.venue?.fieldInfo || null }, feedAt: feed.fetchedAt, wp: null, logN: plays.length, wpN: wpRows.length }; }
      const evIds = new Set((p?.events || []).filter((e) => e.pk === pk).map((e) => e.id));
      const log = plays.filter((x) => x.about?.isComplete).map((x) => { const inPlay = [...(x.playEvents || [])].reverse().find((e) => e.isPitch && e.details?.isInPlay); const id = inPlay?.playId || null; return { ab: x.about.atBatIndex, inning: x.about.inning, half: x.about.halfInning, batter: { id: x.matchup?.batter?.id, name: x.matchup?.batter?.fullName || '' }, pitcher: { id: x.matchup?.pitcher?.id, name: x.matchup?.pitcher?.fullName || '' }, kind: x.result?.eventType || '', event: x.result?.event || '', desc: x.result?.description || '', rbi: x.result?.rbi || 0, score: { away: x.result?.awayScore ?? null, home: x.result?.homeScore ?? null }, id: id && evIds.has(id) ? id : id }; });
      const wp = wpRows.map((w) => ({ ab: w.about?.atBatIndex ?? 0, home: num(w.homeTeamWinProbability), added: num(w.homeTeamWinProbabilityAdded), li: num(w.leverageIndex) }));
      const ab = g.state === 'Live' ? atBat(ld, g.home, g.away) : null;
      return json(req, res, 200, { now: Date.now(), game: { ...g, logN: log.length, wpN: wp.length }, ab, log, wp }), true;
    }
    if (rest === '/players/today') {
      const ids = String(q.get('ids') || '').split(',').map((x) => x.trim()).filter((x) => /^\d+$/.test(x)).slice(0, 40); const p = await day(etDate()); const season = etDate().slice(0, 4); const out = [];
      for (const id of ids) { const per = await guard('statsapi.mlb.com', src.person(id, season)); if (!per) continue; const teamId = per.currentTeam?.id; const g = p?.games.find((x) => x.home.id === teamId || x.away.id === teamId) || null; const pos = per.primaryPosition?.abbreviation || ''; const st = (per.stats || []).find((s) => s.type?.displayName === 'season' && s.group?.displayName === 'hitting')?.splits?.[0]?.stat; const pst = (per.stats || []).find((s) => s.type?.displayName === 'season' && s.group?.displayName === 'pitching')?.splits?.[0]?.stat;
        let line = null, pas = []; if (g && g.state !== 'Preview') { const feed = await guard('statsapi.mlb.com', src.liveFeed(g.pk, g.state === 'Live' ? 4e3 : 10 * 60e3)); const side = g.home.id === teamId ? 'home' : 'away'; const bp = feed?.json.liveData?.boxscore?.teams?.[side]?.players?.['ID' + id]; const sum = bp?.stats?.batting?.summary; if (sum) line = sum.replace(/^(\d+)-(\d+)/, '$1-for-$2').replace(/\s*\|\s*/g, ' · '); pas = (feed?.json.liveData?.plays?.allPlays || []).filter((x) => x.matchup?.batter?.id === Number(id) && x.about?.isComplete).map((x) => ({ inning: x.about.inning, half: x.about.halfInning, kind: x.result?.eventType || '', event: x.result?.event || '', id: [...(x.playEvents || [])].reverse().find((e) => e.isPitch && e.details?.isInPlay)?.playId || null })); }
        out.push({ id: Number(id), name: per.fullName, teamId, abbr: (await src.teams().catch(() => [])).find((t) => t.id === teamId)?.abbr || '', pos, season: { avg: st?.avg ?? null, hr: st?.homeRuns ?? null, ops: st?.ops ?? null, g: st?.gamesPlayed ?? null }, pitching: pos === 'P' && pst ? { era: pst.era, k: pst.strikeOuts } : null, game: g, status: null, pas, line }); }
      return json(req, res, 200, { now: Date.now(), players: out }), true;
    }
    if ((m = rest.match(/^\/player\/(\d+)$/))) {
      const season = /^\d{4}$/.test(q.get('season') || '') ? q.get('season') : etDate().slice(0, 4); const per = await guard('statsapi.mlb.com', src.person(m[1], season)); if (!per) return json(req, res, 404, { error: 'Player not found.' }), true;
      const pick = (type, group) => (per.stats || []).find((s) => s.type?.displayName === type && s.group?.displayName === group); const st = pick('season', 'hitting')?.splits?.[0]?.stat || {}; const pst = pick('season', 'pitching')?.splits?.[0]?.stat; const gl = pick('gameLog', 'hitting')?.splits || []; const T = await src.teams().catch(() => []); const team = T.find((t) => t.id === per.currentTeam?.id);
      return json(req, res, 200, { id: per.id, name: per.fullName, pos: per.primaryPosition?.abbreviation || '', number: per.primaryNumber || '', bats: per.batSide?.code || null, age: per.currentAge ?? null, team: team ? { id: team.id, abbr: team.abbr, name: team.full } : null, season: { g: st.gamesPlayed ?? 0, hr: st.homeRuns ?? 0, h: st.hits ?? 0, avg: st.avg ?? '.000', ops: st.ops ?? '.000', rbi: st.rbi ?? 0, sb: st.stolenBases ?? 0, d: st.doubles ?? 0, t: st.triples ?? 0, ab: st.atBats ?? 0 }, log: gl.map((s) => ({ date: s.date, hr: s.stat?.homeRuns ?? 0, h: s.stat?.hits ?? 0, opp: s.opponent?.abbreviation || T.find((t) => t.id === s.opponent?.id)?.abbr || '' })), pitching: pst ? { era: pst.era, k: pst.strikeOuts, ip: pst.inningsPitched, w: pst.wins, l: pst.losses, sv: pst.saves, gs: pst.gamesStarted, whip: pst.whip } : null }), true;
    }
    if ((m = rest.match(/^\/player\/(\d+)\/hr-video$/))) {
      const id = Number(m[1]); const season = q.get('season') || etDate().slice(0, 4); let best = null;
      for (const h of Object.values(hist)) for (const e of Object.values(h.events || {})) if (e.batter?.id === id && e.isHR && e.video && String(e.date || '').startsWith(season) && (!best || Date.parse(e.t) > Date.parse(best.t))) best = e;
      return json(req, res, 200, { video: best ? { ...best.video, date: best.date, pk: best.pk, playId: best.id, opp: best.opp?.abbr || '' } : null }), true;
    }
    if (rest === '/leaders') { const season = /^\d{4}$/.test(q.get('season') || '') ? q.get('season') : etDate().slice(0, 4); const l = await guard('statsapi.mlb.com', src.leaders(season)); return json(req, res, l ? 200 : 503, l || { error: 'Leaders unavailable.' }), true; }
    if (rest === '/teams') { const t = await guard('statsapi.mlb.com', src.teams()); return json(req, res, 200, (t || []).map(({ id, abbr, name }) => ({ id, abbr, name }))), true; }
    if (rest === '/matchup') { const b = q.get('b'), p = q.get('p'); if (!/^\d+$/.test(b || '') || !/^\d+$/.test(p || '')) return json(req, res, 400, { error: 'Need b and p.' }), true; const s = await guard('statsapi.mlb.com', src.vsPlayer(b, p)); return json(req, res, 200, s ? { pa: s.plateAppearances ?? 0, ab: s.atBats ?? 0, h: s.hits ?? 0, hr: s.homeRuns ?? 0, avg: s.avg ?? '.000', ops: s.ops ?? '.000', k: s.strikeOuts ?? 0, bb: s.baseOnBalls ?? 0 } : { pa: 0, ab: 0, h: 0, hr: 0, avg: '.000', ops: '.000', k: 0, bb: 0 }), true; }
    if (rest === '/vas') return json(req, res, 200, { reads: [], ready: true }), true;
    if (rest === '/keys') { const k = await guard('statsapi.mlb.com', src.keyNumbers(Number(etDate().slice(0, 4)) - 1)); return json(req, res, 200, k || KEYS_FALLBACK, { 'Cache-Control': 'public, max-age=3600' }), true; }
    if (rest === '/manual') {
      const mine = (manual[log] ||= {});
      if (req.method === 'GET') { const pk = q.get('pk'); return json(req, res, 200, pk ? (mine[pk] ? { [pk]: mine[pk] } : {}) : mine), true; }
      if (req.method === 'POST') { let b; try { b = await readBody(req); } catch { return json(req, res, 400, { error: "That didn't save." }), true; } const pk = String(Number(b.pk) || ''); const book = String(b.book || '').slice(0, 24); if (!pk || !book) return json(req, res, 400, { error: 'Pick a game and a book.' }), true; const n = (x) => { const v = Number(String(x ?? '').replace(/[−–]/g, '-').trim()); return x === '' || x == null || !Number.isFinite(v) ? null : v; }; const over = n(b.over); const L = { ml: [n(b.mlHome), n(b.mlAway)], t: n(b.total) != null ? { line: n(b.total), odds: [over ?? -110, n(b.under) ?? (over != null ? -(200 + over) : -110)] } : null, rl: null, seen: Date.now(), src: 'manual' }; (mine[pk] ||= {})[book] = L; store.save('mlb_manual'); return json(req, res, 200, L), true; }
      if (req.method === 'DELETE') { const pk = q.get('pk'), book = q.get('book'); if (mine[pk]) { delete mine[pk][book]; if (!Object.keys(mine[pk]).length) delete mine[pk]; store.save('mlb_manual'); } return json(req, res, 200, { ok: true }), true; }
    }
    if (rest === '/lan') return json(req, res, 200, { urls: [process.env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`], public: true, port: Number(process.env.PORT || 8787) }), true;
    if (rest === '/health') return json(req, res, 200, health()), true;
    if (rest === '/me') return json(req, res, 200, { role: ctx.owner ? 'owner' : 'guest', name: names[log] || '', bets: bets.mine(log).length, claimable: 0 }), true;
    if (rest === '/me/name' && req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const name = String(b.name || '').trim().slice(0, 24); if (!name) return json(req, res, 400, { error: 'Type a name the board can call you.' }), true; names[log] = name; store.save('names'); const d = activity.devices[deviceId]; if (d) { d.name = name; store.save('devices'); } return json(req, res, 200, { name }), true; }
    if (rest === '/me/link' && req.method === 'POST') { const code = crypto.randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, 'X').slice(0, 8).toUpperCase(); const exp = Date.now() + 10 * 60e3; linkCodes.set(code, { log, exp }); return json(req, res, 200, { code, exp }), true; }
    if (rest === '/me/join' && req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const code = String(b.code || '').replace(/[\s-]+/g, '').toUpperCase(); const lc = linkCodes.get(code); if (!lc || lc.exp < Date.now()) return json(req, res, 400, { error: 'That code is not valid any more.' }), true; linkCodes.delete(code); const moved = bets.mine(log).length; if (lc.log !== log) { aliases[deviceId] = lc.log; store.save('aliases'); } return json(req, res, 200, { moved }), true; }
    if (rest === '/me/claim' && req.method === 'POST') return json(req, res, 200, { claimed: 0 }), true;
    if (rest.startsWith('/bets')) return bets.handle(req, res, ctx);
    if (rest === '/telemetry') return recordTelemetry(req, res, { activity, sport });
    if (rest === '/bet-links') { if (req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const state = String(b.state || 'nv').toLowerCase().slice(0, 2); const links = {}; for (const ref of Array.isArray(b.refs) ? b.refs.slice(0, 40) : []) if (ref && typeof ref === 'object') links[[state, ref.provider, ref.book, ref.id || ref.url].join('|')] = ref.url ? { url: ref.url, type: 'event', state } : null; return json(req, res, 200, { links }), true; } return json(req, res, 400, { error: 'Invalid link request' }), true; }
    if (rest === '/betmgm/go') return redirect(res, 'https://sports.nv.betmgm.com/en/sports/baseball-23', 302), true;
    if (rest.startsWith('/group') || rest.startsWith('/invites')) return groupRoutes(req, res, ctx, rest);
    return json(req, res, 404, { error: 'Not found' }), true;
  }
  async function groupRoutes(req, res, ctx, rest) {
    if (!ctx.owner) return text(req, res, 404, 'Not found'), true;
    const people = () => { const byLog = new Map(); for (const b of bets.withOwner()) { const p = byLog.get(b.uid) || { uid: b.uid, name: names[b.uid] || '', via: activity.devices[b.uid]?.via || '', first: b.created, last: activity.devices[b.uid]?.last || b.created, open: [], won: 0, lost: 0, net: 0, risk: 0 }; if (b.status === 'open') { p.open.push({ stake: b.stake }); p.risk += b.stake; } if (b.status === 'won') p.won++; if (b.status === 'lost') p.lost++; p.net += b.net || 0; byLog.set(b.uid, p); } return [...byLog.values()]; };
    let m;
    if (rest === '/group') return json(req, res, 200, { people: people() }), true;
    if ((m = rest.match(/^\/group\/([a-f0-9]+)$/))) return json(req, res, 200, { name: names[m[1]] || '', bets: bets.withOwner().filter((b) => b.uid === m[1]).sort((a, b) => b.created - a.created) }), true;
    if (rest === '/invites') { const base = process.env.PUBLIC_URL || `${/https/.test(req.headers['x-forwarded-proto'] || '') ? 'https' : 'http'}://${req.headers.host}`; if (req.method === 'GET') return json(req, res, 200, { base, links: invites }), true; if (req.method === 'POST') { const b = await readBody(req).catch(() => ({})); const inv = { id: crypto.randomBytes(6).toString('hex'), token: crypto.randomBytes(12).toString('hex'), label: String(b.label || '').slice(0, 40), uses: 0, last: null, created: Date.now() }; invites.push(inv); store.save('mlb_invites'); return json(req, res, 200, inv), true; } }
    if ((m = rest.match(/^\/invites\/([a-f0-9]+)$/)) && req.method === 'DELETE') { const i = invites.findIndex((x) => x.id === m[1]); if (i >= 0) invites.splice(i, 1); store.save('mlb_invites'); return json(req, res, 200, { ok: true }), true; }
    return json(req, res, 404, { error: 'Not found' }), true;
  }
  function health() {
    const d = days.get(etDate()); const now = Date.now();
    const hosts = Object.fromEntries(Object.entries(sources).map(([h, s]) => [h, { lastOk: s.lastOk || null, lastErr: s.lastErr, fails: s.fails, pausedFor: 0 }]));
    for (const h of ['api.actionnetwork.com', 'data.vsin.com', 'guest.api.arcadia.pinnacle.com', 'site.api.espn.com']) hosts[h] ||= { lastOk: null, lastErr: h === 'data.vsin.com' ? 'not configured' : null, fails: 0, pausedFor: 0 };
    return { ok: !sources['statsapi.mlb.com']?.lastErr, date: etDate(), clients: hub.size, feedMs: FEED_MS, games: (d?.payload.games || []).map((g) => ({ pk: g.pk, state: g.state, feedAge: g.feedAt ? now - g.feedAt : null })), odds: { hosts, date: etDate(), sources: d?.payload.odds.sources || {}, coverage: d?.payload.odds.coverage || {}, refresh: refreshState, next: d?.payload.odds.next ?? null }, vas: { model: null, status: 'OFF', reads: 0 }, feed: { provider: 'an+pin', books: Object.values(src.AN_BOOKS).filter((v, i, a) => a.indexOf(v) === i).concat(['pin']), lastReceivedAt: d?.builtAt || null } };
  }
  const scan = () => { const d = days.get(etDate()); if (!d) return []; overlayFC(d.payload); return d.payload.games.map((g) => { const o = d.payload.odds.games[g.pk]; return { id: String(g.pk), start: g.start, state: g.state === 'Live' ? 'in' : g.state === 'Final' ? 'post' : 'pre', home: g.home?.name || g.home?.abbr || 'Home', away: g.away?.name || g.away?.abbr || 'Away', books: o?.books || {}, live: o?.live || null, splits: o?.splits || null, final: g.state === 'Final' ? { home: Number(g.home?.score), away: Number(g.away?.score) } : null }; }); };
  const poke = () => refresh();
  // The live strip: the same small shape every sport gives (see football.js).
  const liveRows = () => (days.get(etDate())?.payload.games || []).map((g) => { const side = (t) => ({ abbr: t?.abbr || '', name: t?.name || t?.abbr || '', score: t?.score ?? null, color: null }), on = g.state === 'Live';
    const half = g.half === 'Top' ? 'Top' : g.half === 'Bottom' ? 'Bot' : g.half === 'Middle' ? 'Mid' : g.half || '';
    return { id: String(g.pk), start: g.start, state: on ? 'in' : g.state === 'Final' ? 'post' : 'pre', clock: on ? `${half} ${g.inning ?? ''}`.trim() : null, note: g.state === 'Final' ? (g.detail || 'Final') : null, home: side(g.home), away: side(g.away),
      poss: on ? (g.half === 'Top' ? 'away' : g.half === 'Bottom' ? 'home' : null) : null, sit: on && g.outs != null ? `${g.outs} out` : null, hot: false, last: null }; });
  return { handle, health, scan, poke, live: liveRows, applyLive, clientCount: () => hub.size, close: () => { clearTimeout(timer); clearInterval(tickTimer); hub.close(); } };
}
