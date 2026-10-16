/* /_board/handoff.js */
/* Direct book links are warmed outside the odds pipeline. Opening a link creates a draft, never a wager. */
var BoardHandoff = (() => {
 'use strict';
 const cache=new Map(),quotes=new Map(),identities=new Map(),queue=new Map(),watched=new Set();let timer=null,busy=false,serial=0;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const states='al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy'.split(' ');
 const read=key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}};
 const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
 let state=states.includes(read('board.betting-state'))?read('board.betting-state'):'nv';
 const mobile=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
 const clock=()=>typeof serverNow==='function'?serverNow():Date.now();
 const keyOf=ref=>[state,ref.provider,ref.book,ref.id||ref.url].join('|');
 function eligible(q) {
  if(!q?.bet_link||q.bet_link.book==='cons'||q.market_status!=='active'||q.conflicted||q.conflict||q.source_conflict||q.timestamp_conflict||q.missing_from_source||typeof q.is_live!=='boolean'||!Number.isFinite(q.american_odds)||Math.abs(q.american_odds)<100)return false;
  if(['SUSPENDED','STALE','CONFLICTED'].includes(q.freshness))return false;
  const t=Date.parse(q.source_observed_at),age=clock()-t;
  if(Number.isFinite(t))return age>=0&&age<=(q.max_age_ms||(q.is_live?30000:600000))&&['FRESH','AGING'].includes(q.freshness);
  const delivered=Date.parse(q.provider_received_at),delay=clock()-delivered;
  return (q.source||q.src)==='sharp'&&q.source_observed_at==null&&delay>=0&&delay<=(q.is_live?30000:120000)&&q.reason_code==='MISSING_SOURCE_TIMESTAMP';
 }
 function result(ref){const item=cache.get(keyOf(ref));return item&&item.until>Date.now()?item.value:undefined;}
 function fallback(ref){return '/'+location.pathname.split('/')[1]+'/api/bet-links?state='+state+'&ref='+encodeURIComponent(JSON.stringify(ref))+(mobile()?'&app=1':'');}
 function destination(ref){const v=result(ref);return (mobile()?v?.appUrl:null)||v?.url||fallback(ref);}
 function caption(value){return value?.reason==='REGION_SELECTION_UNAVAILABLE'?'Open '+value.state.toUpperCase()+' sportsbook · find selection':value?.type==='outcome'?'Open single bet':value?.type==='event'?'Open game at sportsbook':value?.type==='homepage'?'Open sportsbook':'Open sportsbook · check selection';}
 function enqueue(ref){if(result(ref)!==undefined)return;queue.set(keyOf(ref),ref);if(!timer)timer=setTimeout(flush,40);}
 async function flush(){timer=null;if(busy||document.hidden||!queue.size)return;busy=true;const refs=[...queue.values()].slice(0,24),region=state;for(const ref of refs)queue.delete(keyOf(ref));
  try{const response=await fetch('/'+location.pathname.split('/')[1]+'/api/bet-links',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({state:region,refs}),signal:AbortSignal.timeout(4500)});
   if(response.ok){const data=await response.json();for(const [key,value]of Object.entries(data.links||{})){cache.delete(key);cache.set(key,{value,until:Date.now()+(value?55000:15000)});}while(cache.size>1500)cache.delete(cache.keys().next().value);
    for(const el of document.querySelectorAll('[data-bet-handoff]')){const item=quotes.get(el.dataset.betHandoff);if(!item)continue;const v=result(item.q.bet_link);el.href=destination(item.q.bet_link);el.title=item.context.label+' · '+caption(v);el.setAttribute('aria-label',el.title);el.dataset.linkType=v?.type||'lookup';}
   }
  }catch{/* The same-origin redirect still validates state before any outbound navigation. */}finally{busy=false;if(queue.size&&!document.hidden)timer=setTimeout(flush,80);}
 }
 let observer=null;
 function watch(){if(!observer&&typeof IntersectionObserver==='function')observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const item=quotes.get(entry.target.dataset.betHandoff);if(item)enqueue(item.q.bet_link);}},{rootMargin:'80px'});
  for(const el of watched)if(!el.isConnected){observer?.unobserve(el);watched.delete(el);}
  for(const el of document.querySelectorAll('[data-bet-handoff]'))if(!watched.has(el)){watched.add(el);if(observer)observer.observe(el);else{const item=quotes.get(el.dataset.betHandoff);if(item)enqueue(item.q.bet_link);}}
 }
 let watchTimer=null;
 function cell(q,context,html){if(!eligible(q)||context.book!==q.bet_link.book)return html;
  const identity=[context.sport,context.gid,context.market,context.side,context.book,q.line_value,q.american_odds,q.is_live].join('|'),id=identities.get(identity)||String(++serial),ref=q.bet_link;identities.set(identity,id);quotes.set(id,{q,context,identity});while(quotes.size>12000){const old=quotes.keys().next().value;identities.delete(quotes.get(old).identity);quotes.delete(old);}
  if(!watchTimer)watchTimer=setTimeout(()=>{watchTimer=null;watch();},100);
  const value=result(ref),extra=' aria-label="'+esc(context.label+' · '+caption(value))+'" data-bet-handoff="'+id+'" data-link-type="'+(value?.type||'lookup')+'" href="'+esc(destination(ref))+'" target="'+'_blank'+'" rel="noopener noreferrer" title="'+esc(context.label+' · '+caption(value))+'"';
  return html.replace(/^<(button|span|a)\b/, '<a').replace(/\s(?:type|href|target|rel|title|aria-label)="[^"]*"/g,'').replace(/>$/, '>').replace(/<\/(button|span|a)>$/, '</a>').replace(/^<a\b/, '<a'+extra);
 }
 function message(text){if(typeof toastText==='function')toastText(text);else if(typeof betsToast==='function')betsToast(text);}
 function current(item){const c=item.context;try{
  if(c.sport==='nhl')return window.NHLBoard?.quote(c);
  if(c.sport==='mlb'){const g=S.games.get(Number(c.gid)),O=oddsGame(c.gid);if(!g||!O||!S.isToday)return null;const live=g.state==='Live';if(live!==item.q.is_live||!live&&!oddsIsPre(g))return null;return(live?O.live:c.market.startsWith('f5')?O.f5:O.books)?.[c.book]?.quote_meta?.[c.market.replace(/^f5/,'')]?.[c.side];}
  const g=gameById(c.gid);if(!g||isFinal(g)||isLive(g)!==item.q.is_live)return null;const L=(c.market.startsWith('h1')?g.h1:isLive(g)?g.live:g.books)?.[c.book];return quoteEvidence(L,c.market,c.side);
 }catch{return null;}}
 function draftPanel(){let el=document.getElementById('handoff-draft');const draft=read('board.ticket-draft');if(!draft||Date.now()-draft.created>86400000){el?.remove();return;}
  if(!el){el=document.createElement('aside');el.id='handoff-draft';el.className='handoff-draft';el.setAttribute('aria-label','Pending ticket');document.body.appendChild(el);}
  el.innerHTML='<div><small>TICKET DRAFT · NOT PLACED</small><strong>'+esc(draft.label)+'</strong></div><button type="button" data-handoff-review>Review ticket</button><button type="button" class="handoff-dismiss" aria-label="Dismiss ticket draft" data-handoff-dismiss>×</button>';
 }
 function review(){const d=read('board.ticket-draft');if(!d)return;const sport=location.pathname.split('/')[1];if(sport!==d.sport){location.href='/'+d.sport+'/#bets';return;}
  if(d.sport==='nhl'&&window.NHLBoard){window.NHLBoard.ticket(d);return;}
  if(d.sport==='mlb'&&typeof betsOpenSlip==='function'){betsOpenSlip({});BETS.slip.pick=false;BETS.slip.legs=[{pk:Number(d.gid),mkt:d.market,side:d.side,book:d.book,line:d.line,odds:d.odds}];BETS.slip.book=d.book;betsPaintSlip();}
  else if(typeof openSlip==='function'){openSlip({});const sl=S.sheet?.slip;if(sl){sl.pick=false;sl.legs=[{...legFrom(gameById(d.gid),d.market,d.side,d.book),line:d.line,odds:d.odds,entry_snapshot_id:null}];sl.book=d.book;sl.odds=d.odds;sl.placed=null;paintSlip();}}
  message('Check the actual ticket price, stake and wager time before saving.');
 }
 function mountSettings(panel){if(!panel||panel.querySelector('.handoff-settings'))return;const el=document.createElement('div');el.className='handoff-settings';el.innerHTML='<label>Sportsbook region<select aria-label="Sportsbook state">'+states.map(x=>'<option value="'+x+'"'+(x===state?' selected':'')+'>'+x.toUpperCase()+'</option>').join('')+'</select></label><p>Selection links prefill where supported. BetMGM and Caesars use app-compatible links where available. Your phone decides whether to open the installed app or a browser.</p>';panel.appendChild(el);
 el.querySelector('select').addEventListener('change',e=>setState(e.target.value));}
 function setState(value){const next=String(value||'').toLowerCase();if(!states.includes(next))return false;if(next===state)return true;state=next;save('board.betting-state',state);queue.clear();for(const select of document.querySelectorAll('.handoff-settings select'))select.value=state;for(const a of document.querySelectorAll('[data-bet-handoff]')){const item=quotes.get(a.dataset.betHandoff);if(item){const v=result(item.q.bet_link);a.href=destination(item.q.bet_link);a.title=item.context.label+' · '+caption(v);a.setAttribute('aria-label',a.title);a.dataset.linkType=v?.type||'lookup';enqueue(item.q.bet_link);}}if(typeof CustomEvent==='function')document.dispatchEvent(new CustomEvent('board:betting-state',{detail:{state}}));return true;}
 document.addEventListener('click',e=>{const a=e.target.closest?.('[data-bet-handoff]');if(a){const item=quotes.get(a.dataset.betHandoff),q=item&&current(item);if(!q||!eligible(q)||q.american_odds!==item.q.american_odds||q.line_value!==item.q.line_value){e.preventDefault();e.stopImmediatePropagation();message('This price changed or is unavailable. Select its current price.');return;}
  const value=result(q.bet_link);
  if(value===null){e.preventDefault();e.stopImmediatePropagation();message('This sportsbook has no link for this selection right now.');return;}
  a.href=destination(q.bet_link);a.target='_blank';save('board.ticket-draft',{...item.context,line:q.line_value,odds:q.american_odds,created:Date.now()});draftPanel();e.stopImmediatePropagation();return;}
  if(e.target.closest?.('[data-handoff-review]')){e.preventDefault();e.stopImmediatePropagation();review();}
  if(e.target.closest?.('[data-handoff-dismiss]')){save('board.ticket-draft',null);draftPanel();}
 },true);
 document.addEventListener('pointerover',e=>{const a=e.target.closest?.('[data-bet-handoff]'),item=a&&quotes.get(a.dataset.betHandoff);if(item)enqueue(item.q.bet_link);},{passive:true});
 document.addEventListener('focusin',e=>{const a=e.target.closest?.('[data-bet-handoff]'),item=a&&quotes.get(a.dataset.betHandoff);if(item)enqueue(item.q.bet_link);});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){draftPanel();if(queue.size&&!busy)flush();}});
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',draftPanel,{once:true});else draftPanel();
 return {cell,eligible,mountSettings,getState:()=>state,setState};
})();
function betHandoffCell(q,book,gid,market,side,label,html){return BoardHandoff.cell(q,{sport:location.pathname.split('/')[1],book,gid:String(gid),market,side,label},html);}

;
/* /_board/portfolio.js */
/* THE.BOARD — private, read-only cross-sport tickets. No browser storage or identity merging. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BoardPortfolio = api;
})(typeof globalThis === 'object' ? globalThis : this, function (root) {
  'use strict';

  const SPORTS = Object.freeze(['nfl', 'ncaaf', 'mlb', 'nhl']);
  const SETTLED = new Set(['won', 'lost', 'push', 'void']);
  const DEFAULT_TTL = 5000;
  const DEFAULT_TIMEOUT = 8000;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const text = (value) => (typeof value === 'string' ? value : '');
  function sportName(sport) {
    if (!SPORTS.includes(sport)) throw new TypeError('Unknown portfolio sport.');
    return sport;
  }
  function idOf(value) {
    return typeof value === 'string' && value.trim() ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
  }
  // Avoid converting timezone-less historical data into a fictional UTC wager time.
  function utc(value) {
    if (typeof value === 'string' && !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const ms = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(ms) && Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : null;
  }
  function baseFor(sport, value) {
    const base = value == null ? '/' + sport : value;
    if (typeof base !== 'string' || (base !== '' && !/^\/(?:[A-Za-z0-9_-]+\/?)*$/.test(base))) {
      throw new TypeError('Portfolio base paths must be same-origin paths.');
    }
    return base.replace(/\/$/, '');
  }
  function sourceHref(sport, basePath) {
    const base = baseFor(sport, basePath);
    return base + (sport === 'mlb' ? '/?portfolio=mine#following' : '/#bets');
  }
  function gameGetter(games) {
    if (typeof games === 'function') return games;
    if (games && typeof games.get === 'function') return (id) => games.get(id) || games.get(Number(id)) || null;
    if (Array.isArray(games)) {
      const map = new Map(games.map((game) => [idOf(game?.id ?? game?.pk), game]));
      return (id) => map.get(id) || null;
    }
    if (games && typeof games === 'object') return (id) => own(games, id) ? games[id] : null;
    return () => null;
  }
  function legPhase(leg, game, now) {
    if (SETTLED.has(leg.state)) return 'settled';
    if (leg.state != null && leg.state !== 'open') return 'unknown';
    if (game) {
      if (/postpon|cancel|suspend/i.test(game.detail || '')) return 'unknown';
      if (game.state === 'in' || game.state === 'Live') return 'live';
      if (game.state === 'pre' || game.state === 'Preview') return 'upcoming';
      if (game.state) return 'unknown'; // A final game does not grade an open ticket.
    }
    const start = utc(game?.start ?? leg.start);
    return start && Date.parse(start) > now ? 'upcoming' : 'unknown';
  }


  // Score context comes only from the current sport's game evidence, never from a saved ticket.
  function liveContext(sport, game) {
    if (!game) return null;
    const parts = [];
    const home = number(game.home?.score), away = number(game.away?.score);
    if (home != null || away != null) parts.push(`${text(game.away?.abbr) || 'Away'} ${away ?? '—'} · ${text(game.home?.abbr) || 'Home'} ${home ?? '—'}`);
    if (/delay|warmup/i.test(game.detail || '')) parts.push(/delay/i.test(game.detail) ? 'Delayed' : 'Warming up');
    else if (sport === 'mlb') {
      const inning = number(game.inning), outs = number(game.outs), half = text(game.half).toLowerCase();
      const halfLabel = /^(top|bottom|middle|mid|end)$/.test(half) ? ({ top: 'Top', bottom: 'Bottom', middle: 'Mid', mid: 'Mid', end: 'End' })[half] : '';
      if (inning != null && Number.isInteger(inning) && inning > 0) {
        const label = outs === 3 && halfLabel ? (halfLabel === 'Top' || halfLabel === 'Mid' ? 'Mid' : 'End') : halfLabel;
        parts.push(`${label ? label + ' ' : 'Inning '}${inning}`);
      }
      if (outs != null && Number.isInteger(outs) && outs >= 0 && outs < 3 && halfLabel !== 'Mid' && halfLabel !== 'End') parts.push(`${outs} ${outs === 1 ? 'out' : 'outs'}`);
    } else if (sport === 'nhl') {
      const period=number(game.period);parts.push(game.intermission?'Intermission':game.periodType==='SO'?'SO':game.periodType==='OT'?'OT':period?'P'+period:'');if(text(game.clock))parts.push(game.clock);
    } else if (game.half === true) parts.push('Halftime');
    else {
      const period = number(game.period), clock = text(game.clock);
      const quarter = period != null && Number.isInteger(period) && period > 0 ? period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `${period - 4}OT` : '';
      if (quarter || clock) parts.push([quarter, clock].filter(Boolean).join(' '));
    }
    return parts.length ? parts.join(' · ') : null;
  }

  function normalizeTicket(sport, input, options = {}) {
    sportName(sport);
    if (!input || typeof input !== 'object' || Array.isArray(input) || !idOf(input.id) || !Array.isArray(input.legs) || !input.legs.length || input.legs.some((leg) => !leg || typeof leg !== 'object' || Array.isArray(leg))) {
      throw new TypeError('The ticket response has an invalid record.');
    }
    const raw = copy(input);
    const nativeId = idOf(raw.id);
    const status = raw.status === 'open' || SETTLED.has(raw.status) ? raw.status : 'unknown';
    const now = number(options.now) ?? Date.now();
    const getGame = gameGetter(options.gameOf || options.games);
    const legs = raw.legs.map((leg, index) => {
      const eventId = idOf(sport === 'mlb' ? leg.pk : leg.gid);
      const game = eventId == null ? null : getGame(eventId, leg);
      const phase = legPhase(leg, game, now);
      return { ...copy(leg), index, eventId, phase, liveText: status === 'open' && phase === 'live' ? liveContext(sport, game) : null, integrity: leg.integrity == null ? null : copy(leg.integrity) };
    });
    const remaining = legs.filter((leg) => leg.phase !== 'settled');
    const phase = SETTLED.has(status) ? 'settled' : status !== 'open' ? 'unknown'
      : remaining.some((leg) => leg.phase === 'live') ? 'live'
        : remaining.length && remaining.every((leg) => leg.phase === 'upcoming') ? 'upcoming' : 'unknown';
    return {
      id: sport + ':' + nativeId, key: sport + ':' + nativeId, nativeId, sport,
      sourceHref: sourceHref(sport, options.basePath), status, phase,
      placedAt: utc(raw.placed), createdAt: utc(raw.created), settledAt: utc(raw.settled),
      stake: number(raw.stake), odds: number(raw.odds), profit: number(raw.net),
      book: text(raw.book), note: text(raw.note), legs, raw,
    };
  }

  function validateRecords(value, sport) {
    if (!Array.isArray(value)) throw new TypeError('The ticket response is not a list.');
    const seen = new Map();
    for (const record of value) {
      const ticket = normalizeTicket(sport, record);
      const signature = JSON.stringify(ticket.raw);
      if (seen.has(ticket.nativeId) && seen.get(ticket.nativeId).signature !== signature) throw new TypeError('The ticket response contains conflicting IDs.');
      if (!seen.has(ticket.nativeId)) seen.set(ticket.nativeId, { signature, raw: ticket.raw });
    }
    return [...seen.values()].map((row) => row.raw);
  }
  function bounded(value, fallback, max) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(value, max) : fallback;
  }
  function createLoader(defaults = {}) {
    const clock = typeof defaults.now === 'function' ? defaults.now : Date.now;
    const cache = new Map();
    const inflight = new Map();
    const fetchIds = new WeakMap();
    let nextFetchId = 0;
    function invalidate(sport) {
      if (sport != null) sportName(sport);
      for (const [key, item] of cache) if (sport == null || item.sport === sport) cache.delete(key);
      for (const [key, item] of inflight) if (sport == null || item.sport === sport) {
        item.invalidated = true;
        item.controller?.abort();
        item.cancel?.();
        inflight.delete(key);
      }
    }
    async function read(sport, basePath, fetchImpl, ttl, timeout) {
      if (typeof fetchImpl !== 'function') throw new Error('Fetching tickets is unavailable.');
      if (!fetchIds.has(fetchImpl)) fetchIds.set(fetchImpl, ++nextFetchId);
      const key = fetchIds.get(fetchImpl) + ':' + sport + ':' + basePath;
      const saved = cache.get(key);
      if (saved && clock() - saved.updatedAt >= 0 && clock() - saved.updatedAt < ttl) return { ...saved, cached: true };
      if (saved) cache.delete(key);
      if (inflight.has(key)) return inflight.get(key).promise;
      const controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
      const item = { sport, controller, invalidated: false, promise: null, cancel: null };
      item.promise = (async () => {
        let timer;
        try {
          const response = await Promise.race([
            Promise.resolve().then(() => fetchImpl.call(root, basePath + '/api/bets', {
              method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
              headers: { accept: 'application/json' }, ...(controller ? { signal: controller.signal } : {}),
            })).then(async (response) => {
              if (!response || !response.ok) {
                const status = response?.status;
                throw new Error(status === 401 || status === 403 ? 'Open this sport to sign in.' : 'Tickets are unavailable' + (status ? ' (HTTP ' + status + ')' : '') + '.');
              }
              const type = response.headers?.get?.('content-type');
              if (type && !/\bapplication\/json\b/i.test(type)) throw new Error('The ticket response was not JSON.');
              const records = validateRecords(await response.json(), sport);
              return { sport, records, updatedAt: clock(), cached: false };
            }),
            new Promise((resolve, reject) => {
              item.cancel = () => reject(new Error('Ticket loading was invalidated.'));
              timer = root.setTimeout(() => { controller?.abort(); reject(new Error('Ticket loading timed out.')); }, timeout);
            }),
          ]);
          if (item.invalidated) throw new Error('Ticket loading was invalidated.');
          cache.set(key, response);
          return response;
        } finally {
          root.clearTimeout(timer);
          if (inflight.get(key) === item) inflight.delete(key);
        }
      })();
      inflight.set(key, item);
      return item.promise;
    }
    async function load(options = {}) {
      const currentSport = options.sport == null ? null : sportName(options.sport);
      const sports = [...new Set(options.sports == null ? SPORTS : options.sports)];
      sports.forEach(sportName);
      const ttl = bounded(options.ttlMs, bounded(defaults.ttlMs, DEFAULT_TTL, 30000), 30000);
      const timeout = Math.max(1, bounded(options.timeoutMs, bounded(defaults.timeoutMs, DEFAULT_TIMEOUT, 30000), 30000));
      const fetchImpl = options.fetchImpl || defaults.fetchImpl || root.fetch;
      const snapshots = await Promise.all(sports.map(async (sport) => {
        try {
          const basePath = baseFor(sport, options.basePaths?.[sport]);
          const current = sport === currentSport && own(options, 'currentBets');
          const supplied = current || (options.betsBySport && own(options.betsBySport, sport));
          const result = supplied ? { records: validateRecords(current ? options.currentBets : options.betsBySport[sport], sport), updatedAt: clock(), cached: false }
            : await read(sport, basePath, fetchImpl, ttl, timeout);
          const games = sport === currentSport ? options.gameOf || options.currentGames || options.gamesBySport?.[sport] : options.gamesBySport?.[sport];
          const tickets = result.records.map((record) => normalizeTicket(sport, record, { games, now: clock(), basePath }));
          return { tickets, source: { sport, status: 'ok', updatedAt: result.updatedAt, cached: result.cached } };
        } catch (error) {
          return { tickets: [], source: { sport, status: 'error', error: error instanceof TypeError ? error.message : /^(Open this sport|Tickets are unavailable|Ticket loading|The ticket response|Fetching tickets)/.test(error?.message || '') ? error.message : 'Unable to load tickets.', updatedAt: null, cached: false } };
        }
      }));
      const tickets = snapshots.flatMap((entry) => entry.tickets);
      tickets.sort((a, b) => (Date.parse(b.placedAt) || 0) - (Date.parse(a.placedAt) || 0) || a.id.localeCompare(b.id));
      return { tickets, sources: snapshots.map((entry) => entry.source), updatedAt: clock() };
    }
    return Object.freeze({ load, invalidate });
  }
  // The caller opens only the other sports while the portfolio is visible and owns the
  // returned stop function. Each sport keeps its existing path-scoped HttpOnly identity.
  function subscribe(options = {}) {
    const sports = [...new Set(options.sports || [])];
    if (sports.length > 3) throw new TypeError('Subscribe to at most three peer sports.');
    const destinations = sports.map((sport) => ({ sport: sportName(sport), basePath: baseFor(sport, options.basePaths?.[sport]) }));
    const EventSourceImpl = options.EventSourceImpl || root.EventSource;
    if (destinations.length && typeof EventSourceImpl !== 'function') throw new TypeError('Live ticket streams are unavailable.');
    let stopped = false;
    const connections = [];
    const notify = (sport, status, error) => options.onStatus?.(sport, { status, ...(error ? { error } : {}), updatedAt: Date.now() });
    for (const { sport, basePath } of destinations) {
      let games = new Map();
      let awaitingSnapshot = true;
      let stream;
      const gameId = (game) => idOf(sport === 'mlb' ? game?.pk : game?.id);
      const sendGames = () => options.onGames?.(sport, new Map([...games].map(([id, game]) => [id, copy(game)])));
      const clearGames = () => { games = new Map(); sendGames(); };
      notify(sport, 'connecting');
      try { stream = new EventSourceImpl(basePath + '/api/stream', { withCredentials: true }); }
      catch { notify(sport, 'error', 'Unable to open the live ticket stream.'); continue; }
      connections.push({ sport, stream });
      const listen = (type, handler) => stream.addEventListener(type, (event) => {
        if (stopped) return;
        let data;
        try { data = JSON.parse(event.data); handler(data); }
        catch {
          awaitingSnapshot = true;
          clearGames();
          stream.close();
          notify(sport, 'error', 'The live ticket stream returned an invalid update.');
        }
      });
      listen('snapshot', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid snapshot');
        const records = validateRecords(data.bets, sport);
        const rows = sport === 'mlb' ? data.games : data.week == null ? [] : data.week.games;
        if (!Array.isArray(rows) || rows.some((game) => !gameId(game))) throw new TypeError('Invalid game state');
        games = new Map(rows.map((game) => [gameId(game), copy(game)]));
        awaitingSnapshot = false;
        loader.invalidate(sport);
        sendGames();
        options.onBets?.(sport, copy(records));
        notify(sport, 'connected');
      });
      listen('bets', (data) => {
        if (awaitingSnapshot) return;
        const records = validateRecords(data, sport);
        loader.invalidate(sport);
        options.onBets?.(sport, copy(records));
      });
      listen('game', (game) => {
        if (awaitingSnapshot) return;
        const id = gameId(game);
        if (!id) throw new TypeError('Invalid game state');
        games.set(id, copy(game));
        sendGames();
      });
      stream.onopen = () => { if (!stopped) notify(sport, awaitingSnapshot ? 'connecting' : 'connected'); };
      stream.onerror = () => {
        if (stopped) return;
        awaitingSnapshot = true;
        clearGames();
        notify(sport, 'reconnecting', 'Live ticket updates are reconnecting.');
      };
    }
    return function stop() {
      if (stopped) return;
      stopped = true;
      for (const { sport, stream } of connections) {
        stream.close();
        notify(sport, 'closed');
      }
    };
  }
  const loader = createLoader();
  return Object.freeze({ SPORTS, load: loader.load, invalidate: loader.invalidate, createLoader, normalizeTicket, subscribe });
});

;
/* /_board/portfolio-view.js */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BoardPortfolioView = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const states = new WeakMap();
  const names = { nfl: 'NFL', ncaaf: 'College', mlb: 'MLB', nhl: 'NHL' };
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (x, signed = false) => Number.isFinite(x) ? (signed && x > 0 ? '+' : '') + new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(x) : '—';
  const odds = (x) => Number.isFinite(x) ? (x > 0 ? '+' : '') + x : '—';
  const when = (x) => { const d = new Date(x ?? NaN); return Number.isFinite(d.getTime()) ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Time unavailable'; };
  const toWin = (t) => Number.isFinite(t.stake) && Number.isFinite(t.odds) && Math.abs(t.odds) >= 100 ? t.stake * (t.odds > 0 ? t.odds / 100 : 100 / -t.odds) : null;
  const isSettled = (t) => ['won', 'lost', 'push', 'void'].includes(t.status);
  const label = (t) => t.legs.length > 1 ? `${t.legs.length}-leg parlay` : t.legs[0]?.label || 'Recorded ticket';
  function select(tickets, filter = {}) {
    const q = String(filter.query || '').trim().toLowerCase();
    return tickets.filter((t) => (!filter.sport || filter.sport === 'all' || t.sport === filter.sport) &&
      (!filter.status || filter.status === 'all' || (filter.status === 'open' ? t.status === 'open' : filter.status === 'settled' ? isSettled(t) : t.status === 'open' && t.phase === filter.status)) &&
      (!q || [t.book, t.note, names[t.sport], ...t.legs.flatMap((l) => [l.label, l.matchup])].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => {
        const rank = (t) => t.status !== 'open' ? 3 : t.phase === 'live' ? 0 : t.phase === 'upcoming' ? 1 : 2;
        return rank(a) - rank(b) || (Date.parse(b.placedAt) || 0) - (Date.parse(a.placedAt) || 0) || a.key.localeCompare(b.key);
      });
  }
  function summarize(tickets) {
    const open = tickets.filter((t) => t.status === 'open');
    const settled = tickets.filter((t) => isSettled(t) && t.status !== 'void');
    const knownNet = settled.filter((t) => Number.isFinite(t.profit));
    return { open: open.length, live: open.filter((t) => t.phase === 'live').length,
      risk: open.reduce((n, t) => n + (Number.isFinite(t.stake) ? t.stake : 0), 0), missingStake: open.filter((t) => !Number.isFinite(t.stake)).length,
      net: knownNet.reduce((n, t) => n + t.profit, 0), knownNet: knownNet.length, missingNet: settled.length - knownNet.length,
      won: settled.filter((t) => t.status === 'won').length, lost: settled.filter((t) => t.status === 'lost').length };
  }
  const marketLabels = { s: 'Spread', t: 'Total', ml: 'Moneyline', rl: 'Run line', h1s: 'First-half spread', h1t: 'First-half total', tt: 'Team total', f5ml: 'First-five moneyline', f5rl: 'First-five run line', f5t: 'First-five total', parlay: 'Parlay', unknown: 'Unmapped market' };
  const marketOf = (leg) => Object.prototype.hasOwnProperty.call(marketLabels, leg?.mkt || leg?.integrity?.entry?.market_type) ? leg.mkt || leg.integrity.entry.market_type : 'unknown';
  const average = (values) => ({ count: values.length, average: values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null });
  function scorecardData(tickets) {
    const settled = tickets.filter((t) => isSettled(t) && t.status !== 'void');
    const matched = settled.filter((t) => Number.isFinite(t.profit) && Number.isFinite(t.stake) && t.stake > 0);
    const risk = matched.reduce((sum, t) => sum + t.stake, 0), matchedNet = matched.reduce((sum, t) => sum + t.profit, 0);
    const timeline = new Map(); let dated = 0;
    for (const t of settled) {
      const time = typeof t.settledAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(t.settledAt) ? Date.parse(t.settledAt) : NaN;
      if (Number.isFinite(time) && Number.isFinite(t.profit)) { timeline.set(time, (timeline.get(time) || 0) + t.profit); dated++; }
    }
    let balance = 0, peak = 0, drawdown = 0;
    for (const [, net] of [...timeline].sort((a, b) => a[0] - b[0])) { balance += net; peak = Math.max(peak, balance); drawdown = Math.max(drawdown, peak - balance); }
    const groups = new Map(), fair = [], ev = [], points = []; let legs = 0, verified = 0;
    const group = (sport, market) => {
      const key = `${sport}:${market}`;
      if (!groups.has(key)) groups.set(key, { key, sport, market, label: `${names[sport] || sport} · ${marketLabels[market]}`, settled: 0, net: 0, knownNet: 0, roiStake: 0, roiNet: 0, roiSample: 0, legs: 0, verified: 0, lines: [], fair: [], ev: [] });
      return groups.get(key);
    };
    for (const t of tickets) {
      if (!['open', 'won', 'lost', 'push'].includes(t.status)) continue;
      if (isSettled(t)) {
        // A parlay is one wager; never duplicate its profit or stake across its legs.
        const row = group(t.sport, t.legs.length > 1 ? 'parlay' : marketOf(t.legs[0])); row.settled++;
        if (Number.isFinite(t.profit)) { row.net += t.profit; row.knownNet++; }
        if (Number.isFinite(t.profit) && Number.isFinite(t.stake) && t.stake > 0) { row.roiNet += t.profit; row.roiStake += t.stake; row.roiSample++; }
      }
      for (const l of t.legs) {
        if (l.state === 'void') continue;
        const row = group(t.sport, marketOf(l)); row.legs++; legs++;
        const i = l.integrity;
        if ((i?.eligibility_status || i?.status) !== 'VERIFIED_CLV') continue;
        row.verified++; verified++;
        if (Number.isFinite(i.line_clv_points) && !['ml', 'f5ml', 'unknown'].includes(row.market)) row.lines.push(i.line_clv_points);
        if (i.price_clv_status === 'COMPARABLE') {
          if (Number.isFinite(i.clv_fair_probability_pp)) { row.fair.push(i.clv_fair_probability_pp); fair.push(i.clv_fair_probability_pp);
            points.push({ t: Date.parse(t.placedAt) || Date.parse(t.createdAt) || 0, pp: i.clv_fair_probability_pp, label: l.label || l.matchup || '', book: t.book || '' }); }
          if (Number.isFinite(i.clv_ev_pct)) { row.ev.push(i.clv_ev_pct); ev.push(i.clv_ev_pct); }
        }
      }
    }
    return { settled: settled.length,
      roi: { value: risk > 0 ? 100 * matchedNet / risk : null, sample: matched.length, excluded: settled.length - matched.length, stake: risk, net: matchedNet },
      drawdown: { value: dated ? drawdown : null, sample: dated, excluded: settled.length - dated },
      clv: { legs, verified, excluded: legs - verified, fair: average(fair), ev: average(ev), points: points.sort((a, b) => a.t - b.t) },
      groups: [...groups.values()].sort((a, b) => a.label.localeCompare(b.label)).map((r) => ({ key: r.key, label: r.label, sport: r.sport, market: r.market, settled: r.settled, net: r.knownNet ? r.net : null, knownNet: r.knownNet,
        roi: r.roiStake > 0 ? 100 * r.roiNet / r.roiStake : null, roiSample: r.roiSample, roiStake: r.roiStake, roiNet: r.roiNet, legs: r.legs, verified: r.verified, line: average(r.lines), fair: average(r.fair), ev: average(r.ev), unit: r.sport === 'mlb' ? 'runs' : r.sport === 'nhl' ? 'goals' : 'pts' })) };
  }
  // Closing-line value per verified leg, oldest first: a bar up when the bet beat the no-vig close, down when it did
  // not, with the running average as a line. Diverging pair (blue beat / orange worse), shape (up/down) and the
  // table above carry the same numbers, so it never depends on colour alone.
  function clvChart(points) {
    if (!points || points.length < 2) return '';
    const W = 720, H = 220, L = 44, R = 12, T = 12, B = 22, n = points.length;
    const vals = points.map((p) => p.pp); let run = 0; const avg = points.map((p, i) => (run += p.pp) / (i + 1));
    const top = Math.max(1, ...vals, ...avg), bot = Math.min(-1, ...vals, ...avg), span = top - bot;
    const y = (v) => T + (top - v) / span * (H - T - B), bw = Math.max(2, Math.min(18, (W - L - R) / n - 2));
    const x = (i) => L + (i + 0.5) * (W - L - R) / n;
    const step = span > 20 ? 10 : span > 8 ? 5 : span > 4 ? 2 : 1, ticks = [];
    for (let v = Math.ceil(bot / step) * step; v <= top; v += step) ticks.push(v);
    const esc2 = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const grid = ticks.map((v) => `<line class="pv-clv-grid${v === 0 ? ' zero' : ''}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="pv-clv-tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>`).join('');
    const bars = points.map((p, i) => { const y0 = y(0), y1 = y(p.pp), h = Math.max(1, Math.abs(y1 - y0));
      return `<rect class="pv-clv-bar ${p.pp >= 0 ? 'up' : 'down'}" x="${x(i) - bw / 2}" y="${Math.min(y0, y1)}" width="${bw}" height="${h}" rx="${Math.min(2, bw / 2)}"><title>${esc2(p.label)}${p.book ? ' · ' + esc2(p.book) : ''}: ${p.pp > 0 ? '+' : ''}${Math.round(p.pp * 100) / 100} pp vs the close${p.t ? ' · ' + esc2(new Date(p.t).toLocaleDateString()) : ''}</title></rect>`; }).join('');
    const line = avg.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    return `<figure class="pv-clv"><figcaption><b>Closing-line value, bet by bet</b><span>Up: your price beat the no-vig close. Line: running average (${avg[n - 1] > 0 ? '+' : ''}${Math.round(avg[n - 1] * 100) / 100} pp over ${n} legs).</span></figcaption>` +
      `<div class="pv-clv-legend"><span><i class="up"></i>Beat the close</span><span><i class="down"></i>Worse than the close</span><span><i class="avg"></i>Running average</span></div>` +
      `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Closing-line value per verified bet, oldest first, with the running average">${grid}${bars}<path class="pv-clv-avg" d="${line}"/></svg></figure>`;
  }

  function renderScorecard(model) {
    if (!model) return '';
    const metric = (value, unit = '%') => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${Math.round(value * 100) / 100}${unit}` : '—';
    const { roi, drawdown, clv } = model;
    return `<section class="portfolio-trend portfolio-scorecard" aria-label="Logged results scorecard"><div class="portfolio-insight-heading"><h2>Logged results</h2><span>Saved wagers · loaded logs</span></div>
      <div class="portfolio-values"><div><small>Settled ROI</small><strong>${metric(roi.value)}</strong><small>${roi.sample} tickets · ${money(roi.stake)} matched stake${roi.excluded ? ` · ${roi.excluded} excluded` : ''}</small></div><div><small>Maximum drawdown</small><strong>${money(drawdown.value)}</strong><small>${drawdown.sample} dated results${drawdown.excluded ? ` · ${drawdown.excluded} excluded` : ''}</small></div><div><small>Verified CLV coverage</small><strong>${clv.verified} / ${clv.legs}</strong><small>Logged legs with verified entry and close</small></div></div>
      <div class="portfolio-values"><div><small>Average no-vig CLV</small><strong>${metric(clv.fair.average, ' pp')}</strong><small>${clv.fair.count} comparable verified legs</small></div><div><small>Average closing-fair EV</small><strong>${metric(clv.ev.average)}</strong><small>${clv.ev.count} comparable verified legs</small></div></div>
      ${clvChart(clv.points)}
      <p class="portfolio-insight-note">ROI uses the same settled tickets for known net and positive recorded stake. Drawdown uses dated known profits in settlement order; equal timestamps are combined. Excluded records can change the full result. These are logged wager results, not a model track record.</p>
      ${model.groups.length ? `<div class="portfolio-insight-table"><table><caption>By sport and market. Parlays retain their own ticket results; CLV samples count individual legs.</caption><thead><tr><th scope="col">Sport · market</th><th scope="col">Known net</th><th scope="col">ROI</th><th scope="col">Verified CLV legs</th><th scope="col">Average line CLV</th></tr></thead><tbody>${model.groups.map((r) => `<tr><th scope="row">${esc(r.label)}</th><td>${money(r.net, true)}<small> ${r.knownNet}/${r.settled} results</small></td><td>${metric(r.roi)}<small> n=${r.roiSample}</small></td><td>${r.verified}/${r.legs}</td><td>${metric(r.line.average, ' ' + r.unit)}<small> n=${r.line.count}</small></td></tr>`).join('')}</tbody></table></div>` : '<p class="portfolio-insight-note">Log tickets to build a results scorecard. Unavailable CLV stays out of the averages.</p>'}</section>`;
  }

  function insightBook(value) {
    const label = String(value || '').trim(), alias = label.toLowerCase().replace(/[^a-z0-9]/g, '');
    const labels = { mgm: 'BetMGM', betmgm: 'BetMGM', dk: 'DraftKings', draftkings: 'DraftKings', fd: 'FanDuel', fanduel: 'FanDuel',
      circa: 'Circa', circasports: 'Circa', pin: 'Pinnacle', pinnacle: 'Pinnacle', stn: 'Station', station: 'Station', stationcasinos: 'Station',
      boom: "Boomer's", boomers: "Boomer's", czr: 'Caesars', caesars: 'Caesars', sp: 'South Point', southpoint: 'South Point',
      wg: 'Westgate', westgate: 'Westgate', westgatesuperbook: 'Westgate', wynn: 'Wynn' };
    const known = Object.prototype.hasOwnProperty.call(labels, alias) ? labels[alias] : null;
    return { key: known || label.toLowerCase() || 'unknown', label: known || label || 'Book not recorded' };
  }
  // Insights use recorded settlement times only. Entries without dates stay in the balance,
  // but cannot invent a point on the timeline. The caller supplies the private loaded scope.
  function insightData(tickets, grouping = 'sport') {
    const days = new Map(), exposure = new Map();
    let missingNet = 0, missingDate = 0, settled = 0, dated = 0, open = 0, missingStake = 0, risk = 0;
    for (const t of tickets) {
      if (isSettled(t) && t.status !== 'void') {
        settled++;
        if (!Number.isFinite(t.profit)) missingNet++;
        else {
          const time = typeof t.settledAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(t.settledAt) ? Date.parse(t.settledAt) : NaN;
          if (!Number.isFinite(time)) missingDate++;
          else {
            const day = new Date(time).toISOString().slice(0, 10);
            const row = days.get(day) || { day, net: 0, count: 0 };
            row.net += t.profit; row.count++; dated++; days.set(day, row);
          }
        }
      }
      if (t.status !== 'open') continue;
      open++;
      const book = insightBook(t.book), key = grouping === 'book' ? book.key : t.sport;
      const row = exposure.get(key) || { key, label: grouping === 'book' ? book.label : names[key] || key, stake: 0, count: 0, missing: 0 };
      row.count++;
      if (Number.isFinite(t.stake) && t.stake >= 0) { row.stake += t.stake; risk += t.stake; }
      else { row.missing++; missingStake++; }
      exposure.set(key, row);
    }
    let cumulative = 0;
    const points = [...days.values()].sort((a, b) => a.day.localeCompare(b.day)).map((row) => ({ ...row, cumulative: cumulative += row.net }));
    return { points, net: cumulative, settled, dated, missingNet, missingDate, open, risk, missingStake, scorecard: scorecardData(tickets),
      exposure: [...exposure.values()].sort((a, b) => b.stake - a.stake || a.label.localeCompare(b.label)) };
  }
  function chooseInsightDay(points, selectedDay, action) {
    if (!points.length) return '';
    const found = points.findIndex((p) => p.day === selectedDay);
    const index = found < 0 ? points.length - 1 : found;
    const next = action === 'previous' ? Math.max(0, index - 1) : action === 'next' ? Math.min(points.length - 1, index + 1) : index;
    return points[next].day;
  }
  const insightDay = (day) => new Date(day + 'T00:00:00Z').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  function chartGeometry(points) {
    const values = [0, ...points.map((p) => p.cumulative)];
    const low = Math.min(...values), high = Math.max(...values);
    const span = high - low || 1;
    const first = Date.parse(points[0]?.day), last = Date.parse(points.at(-1)?.day);
    const x = (p) => points.length === 1 ? 350 : 76 + (Date.parse(p.day) - first) / (last - first) * 544;
    const y = (value) => high === low ? 82 : 16 + (high - value) / span * 132;
    return { low, high, x, y, path: points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(2)},${y(p.cumulative).toFixed(2)}`).join(' ') };
  }
  function insightReadout(point) {
    return `<div><span>Through ${esc(insightDay(point.day))}</span><strong>${money(point.cumulative, true)}</strong></div><p>${money(point.net, true)} that day <span>· ${point.count} ${point.count === 1 ? 'ticket' : 'tickets'} settled</span></p>`;
  }
  const insightPreferences = { expanded: null };
  function renderInsights(model, state = {}) {
    const { points } = model;
    const selectedDay = chooseInsightDay(points, state.day);
    const index = points.findIndex((p) => p.day === selectedDay), point = points[index];
    const missing = [model.missingNet ? `${model.missingNet} settled ${model.missingNet === 1 ? 'ticket has' : 'tickets have'} no recorded net result.` : '',
      model.missingDate ? `${model.missingDate} ${model.missingDate === 1 ? 'result has' : 'results have'} no settlement time.` : ''].filter(Boolean).join(' ');
    const geometry = chartGeometry(points), compactMoney = (n) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(n);
    const graph = point ? `<div class="portfolio-insight-readout" data-pf-readout aria-live="polite" aria-atomic="true">${insightReadout(point)}</div>
      <svg class="portfolio-insight-chart" data-pf-plot viewBox="0 0 640 168" role="img" aria-label="Cumulative recorded net by settlement day. Use the date slider or previous and next buttons to explore.">
        ${[...new Set([geometry.high, 0, geometry.low])].map((n) => `<line x1="76" x2="620" y1="${geometry.y(n)}" y2="${geometry.y(n)}" class="portfolio-chart-grid${n === 0 ? ' is-zero' : ''}"/><text x="0" y="${geometry.y(n) + 4}" class="portfolio-chart-label">${esc(compactMoney(n))}</text>`).join('')}
        ${points.length > 1 ? `<path d="${geometry.path}" class="portfolio-chart-line"/>` : ''}<circle data-pf-marker cx="${geometry.x(point)}" cy="${geometry.y(point.cumulative)}" r="5" class="portfolio-chart-marker"/>
      </svg><div class="portfolio-chart-dates"><span>${esc(insightDay(points[0].day))}</span><span>${points.length > 1 ? esc(insightDay(points.at(-1).day)) : 'One recorded day'}</span></div>
      <div class="portfolio-chart-controls"><button type="button" data-pf-day-step="previous" data-pf-insight-control="previous" aria-label="Previous settlement day" ${index <= 0 ? 'disabled' : ''}>←</button><label><span class="sr-only">Settlement day</span><input type="range" min="0" max="${points.length - 1}" step="1" value="${index}" data-pf-day data-pf-insight-control="day" aria-label="Settlement day" aria-valuetext="${esc(insightDay(point.day))}: ${esc(money(point.cumulative, true))} cumulative net" ${points.length < 2 ? 'disabled' : ''}></label><button type="button" data-pf-day-step="next" data-pf-insight-control="next" aria-label="Next settlement day" ${index >= points.length - 1 ? 'disabled' : ''}>→</button></div>`
      : `<div class="portfolio-insight-empty"><strong>${model.settled ? 'A result needs a date to tell its story.' : 'Your first result starts the line.'}</strong><p>${model.settled ? 'The timeline appears when a settled ticket has both a recorded net result and settlement time.' : 'Settle a saved ticket to start your performance history.'}</p></div>`;
    const rows = model.exposure.map((row) => `<div class="portfolio-exposure-row"><div><span>${esc(row.label)}</span><strong>${row.missing === row.count ? '—' : money(row.stake)}</strong></div><div class="portfolio-exposure-track" aria-hidden="true"><span style="width:${model.risk ? Math.max(0, Math.min(100, row.stake / model.risk * 100)) : 0}%"></span></div><small>${row.count} ${row.count === 1 ? 'open ticket' : 'open tickets'}${row.missing ? ` · ${row.missing} stake unavailable` : ''}</small></div>`).join('');
    return `${renderScorecard(model.scorecard)}<div class="portfolio-insight-grid"><section class="portfolio-trend" aria-label="Settled performance"><div class="portfolio-insight-heading"><h2>Settled net</h2><span>Recorded history</span></div>${graph}<p class="portfolio-insight-note">Settlement days use UTC. ${model.dated ? `${model.dated} dated ${model.dated === 1 ? 'result' : 'results'} shown.` : ''}${missing ? ' ' + esc(missing) + ' These are excluded from the line.' : ''}</p></section>
      <section class="portfolio-exposure" aria-label="Open stake exposure"><div class="portfolio-insight-heading"><h2>Where you’re exposed</h2></div><div class="portfolio-exposure-switch" role="group" aria-label="Group open stake">${[['sport','By sport'],['book','By book']].map(([key, title]) => `<button type="button" data-pf-exposure="${key}" data-pf-insight-control="${key}" aria-pressed="${(state.group || 'sport') === key}">${title}</button>`).join('')}</div>${rows || '<div class="portfolio-insight-empty"><strong>No open tickets</strong><p>Open stakes will appear here as you log bets.</p></div>'}<p class="portfolio-insight-note">${model.open ? `${model.missingStake === model.open ? 'Open stake unavailable' : money(model.risk) + ' in known open stakes'}.${model.missingStake ? ` ${model.missingStake} ${model.missingStake === 1 ? 'stake is' : 'stakes are'} unavailable.` : ''}` : 'Open stakes are grouped from your saved tickets.'}</p></section></div>
      ${points.length ? `<details class="portfolio-insight-data"><summary data-pf-insight-control="table">View settlement data <span>${points.length} ${points.length === 1 ? 'day' : 'days'}</span></summary><div class="portfolio-insight-table"><table><caption>${points.length > 30 ? 'Most recent 30 settlement days; the chart includes all recorded days.' : 'Recorded net by settlement day (UTC).'}</caption><thead><tr><th scope="col">Day</th><th scope="col">Tickets</th><th scope="col">Net</th><th scope="col">Cumulative</th></tr></thead><tbody>${points.slice(-30).reverse().map((p) => `<tr><th scope="row">${esc(insightDay(p.day))}</th><td>${p.count}</td><td>${money(p.net, true)}</td><td>${money(p.cumulative, true)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
  }
  function updateInsightSelection(s, day) {
    const body = s.root.querySelector('.portfolio-insight-body'), points = s.insightModel?.points || [];
    if (!body || !points.length) return;
    s.insightDay = chooseInsightDay(points, day);
    const index = points.findIndex((p) => p.day === s.insightDay), point = points[index], geometry = chartGeometry(points);
    const readout = body.querySelector('[data-pf-readout]');
    if (readout) readout.innerHTML = insightReadout(point);
    const marker = body.querySelector('[data-pf-marker]');
    marker?.setAttribute('cx', String(geometry.x(point))); marker?.setAttribute('cy', String(geometry.y(point.cumulative)));
    const range = body.querySelector('[data-pf-day]');
    if (range) { range.value = String(index); range.setAttribute('aria-valuetext', `${insightDay(point.day)}: ${money(point.cumulative, true)} cumulative net`); }
    const previous = body.querySelector('[data-pf-day-step="previous"]'), next = body.querySelector('[data-pf-day-step="next"]');
    if (previous) previous.disabled = index <= 0;
    if (next) next.disabled = index >= points.length - 1;
    body.dataset.modelKey = JSON.stringify([s.insightModel, s.insightDay, s.insightGroup || 'sport']);
  }
  function updateInsights(s, tickets) {
    const body = s.root.querySelector('.portfolio-insight-body'); if (!body) return;
    const model = insightData(tickets, s.insightGroup || 'sport'); s.insightModel = model;
    s.insightDay = chooseInsightDay(model.points, s.insightDay);
    const brief = s.root.querySelector('[data-pf-insight-brief]');
    if (brief) brief.textContent = `Loaded logs · ${s.filter.sport === 'all' ? 'All sports' : names[s.filter.sport]} · ${model.open} open · ${model.dated} dated results`;
    const modelKey = JSON.stringify([model, s.insightDay, s.insightGroup || 'sport']);
    if (body.dataset.modelKey === modelKey) return;
    body.dataset.modelKey = modelKey;
    const html = renderInsights(model, { day: s.insightDay, group: s.insightGroup });
    if (body.dataset.renderKey === html) return;
    const focused = body.contains(document.activeElement) ? document.activeElement?.dataset?.pfInsightControl : null;
    const tableOpen = Boolean(body.querySelector('.portfolio-insight-data')?.open);
    body.innerHTML = html; body.dataset.renderKey = html;
    const table = body.querySelector('.portfolio-insight-data'); if (table) table.open = tableOpen;
    if (focused) [...body.querySelectorAll('[data-pf-insight-control]')].find((control) => control.dataset.pfInsightControl === focused)?.focus({ preventScroll: true });
  }
  function evidence(leg) {
    const i = leg.integrity;
    if (!i) return '<p class="portfolio-meta">Verified CLV evidence is unavailable for this entry.</p>';
    const row = (title, quote) => `<div class="portfolio-evidence"><span>${esc(title)}</span><strong>${quote ? `${esc(quote.line_value ?? '—')} / ${esc(odds(quote.american_odds))}` : 'Unavailable'}</strong><small>${quote ? esc([quote.sportsbook || quote.source, when(quote.source_observed_at || quote.entry_created_at)].filter(Boolean).join(' · ')) : ''}</small></div>`;
    const val = (v, suffix) => Number.isFinite(v) ? `${v > 0 ? '+' : ''}${Math.round(v * 100) / 100}${suffix}` : 'Unavailable';
    return `<p class="portfolio-meta">${esc(i.eligibility_status || i.status || 'UNAVAILABLE')}${i.reason_code ? ' · ' + esc(i.reason_code.replace(/_/g, ' ').toLowerCase()) : ''}</p>
      ${row('Entry snapshot', i.entry)}${row('Close', i.close?.snapshot || i.close)}
      <div class="portfolio-values"><div class="portfolio-value"><small>Line CLV</small><strong>${val(i.line_clv_points, ' pts')}</strong></div><div class="portfolio-value"><small>No-vig CLV</small><strong>${val(i.clv_fair_probability_pp, ' pp')}</strong></div><div class="portfolio-value"><small>Closing-fair EV</small><strong>${val(i.clv_ev_pct, '%')}</strong></div></div>
      <p class="portfolio-meta">${esc(i.close?.kickoff_basis || i.kickoff_basis || 'Closing basis unavailable')}</p>`;
  }
  function renderTicket(t, options = {}) {
    const open = t.status === 'open';
    const tag = open ? t.phase === 'live' ? 'Live' : t.phase === 'upcoming' ? 'Upcoming' : 'Open · awaiting update' : t.status.charAt(0).toUpperCase() + t.status.slice(1);
    const verified = t.legs.filter((l) => (l.integrity?.eligibility_status || l.integrity?.status) === 'VERIFIED_CLV').length;
    const missingEntry = t.legs.some((l) => !l.integrity?.entry || (l.integrity?.eligibility_status || l.integrity?.status) === 'MISSING_ENTRY_SNAPSHOT');
    const liveText = open ? [...new Set(t.legs.filter((l) => l.phase === 'live' && l.liveText).map((l) => l.liveText))].join(' / ') : '';
    const signal = options.signalText?.(t) || liveText || (verified ? `${verified} ${verified === 1 ? 'leg has' : 'legs have'} verified CLV` : missingEntry ? 'Recorded price · entry evidence unavailable' : open ? 'Entry saved · closing evidence pending' : 'CLV unavailable without verified entry and close');
    const detail = options.detailHTML?.(t) || t.legs.map((l) => `<div class="portfolio-leg"><strong>${esc(l.label || 'Selection')} ${esc(odds(l.odds))}</strong><p class="portfolio-meta">${esc(l.matchup || '')}</p>${evidence(l)}</div>`).join('');
    return `<article class="portfolio-ticket" data-ticket="${esc(t.key)}" data-status="${esc(t.status)}" data-phase="${esc(t.phase)}">
      <div class="portfolio-ticket-top"><div><span class="portfolio-badge">${esc(names[t.sport] || t.sport)}</span> <span class="portfolio-badge ${t.phase === 'live' && open ? 'is-live' : t.status === 'won' ? 'is-win' : 'is-muted'}">${esc(tag)}</span></div><span class="portfolio-meta">${esc(t.book || 'Book not recorded')}</span></div>
      <div class="portfolio-pick"><strong>${esc(label(t))}</strong><span class="portfolio-odds">${esc(odds(t.odds))}</span></div>
      <p class="portfolio-matchup">${esc(t.legs.length > 1 ? t.legs.map((l) => l.label).join(' · ') : t.legs[0]?.matchup || '')}</p>
      <div class="portfolio-values"><div class="portfolio-value"><small>Stake</small><strong>${money(t.stake)}</strong></div><div class="portfolio-value"><small>${open ? 'To win' : 'Net result'}</small><strong>${money(open ? toWin(t) : t.profit, !open)}</strong></div><div class="portfolio-value"><small>Placed</small><span>${esc(when(t.placedAt))}</span></div></div>
      <p class="portfolio-signal">${esc(signal)}</p>
      ${options.shareHTML ? `<div class="portfolio-actions">${options.shareHTML(t) || ''}</div>` : ''}
      <details class="portfolio-details" data-details="${esc(t.key)}"><summary>Ticket details</summary><div class="portfolio-detail-body">${detail}${t.note ? `<p class="portfolio-meta">Note: ${esc(t.note)}</p>` : ''}${options.sport !== t.sport ? `<a class="portfolio-manage" href="${esc(t.sourceHref)}">Open ${esc(names[t.sport])} ticket log to manage</a>` : ''}</div></details>
    </article>`;
  }
  function visible(s) { return !s.disposed && s.root.isConnected && s.root.getClientRects().length > 0 && !document.hidden; }
  function updateList(s) {
    const data = s.data || { tickets: [], sources: [] };
    const scoped = select(data.tickets, { sport: s.filter.sport });
    const stats = summarize(scoped);
    updateInsights(s, scoped);
    const summaryHTML = `<div class="portfolio-stat"><span class="portfolio-stat-label">At risk</span><strong class="portfolio-stat-value">${stats.open && stats.missingStake === stats.open ? '—' : money(stats.risk)}</strong><small class="portfolio-stat-detail">${stats.missingStake ? `${stats.missingStake} stake missing` : 'Open tickets'}</small></div><div class="portfolio-stat"><span class="portfolio-stat-label">Open</span><strong class="portfolio-stat-value">${stats.open}<small>${stats.live ? ` · ${stats.live} live` : ''}</small></strong><small class="portfolio-stat-detail">${stats.won} won · ${stats.lost} lost</small></div><div class="portfolio-stat"><span class="portfolio-stat-label">Settled net</span><strong class="portfolio-stat-value">${stats.missingNet && !stats.knownNet ? '—' : money(stats.net, true)}</strong><small class="portfolio-stat-detail">${stats.missingNet ? `Known net · ${stats.missingNet} result unavailable` : 'All recorded stakes'}</small></div>`;
    if (s.summary.innerHTML !== summaryHTML) s.summary.innerHTML = summaryHTML;
    s.root.querySelectorAll('[data-pf-status]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pfStatus === s.filter.status)));
    const failed = data.sources.filter((x) => x.status === 'error').map((x) => names[x.sport]);
    const reconnecting = Object.entries(s.peerStatus || {}).filter(([,v]) => ['reconnecting','error'].includes(v)).map(([k])=>names[k]);
    const note = s.refreshError || (reconnecting.length ? `${reconnecting.join(', ')} live updates reconnecting. Live status may be unavailable.` : failed.length ? `${failed.join(', ')} unavailable. Showing only successfully loaded logs. Retry to reconnect.` : s.loading && !s.loaded ? 'Connecting your sports…' : `Private to this device · ${data.sources.filter((x) => x.status === 'ok').length} sports connected`);
    if (s.notice.textContent !== note) s.notice.textContent = note;
    const refreshButton = s.root.querySelector('[data-pf-refresh]');
    if (refreshButton) {
      refreshButton.disabled = Boolean(s.loading);
      refreshButton.setAttribute('aria-busy', String(Boolean(s.loading)));
      refreshButton.textContent = s.loading ? 'Refreshing…' : 'Refresh';
    }
    const tickets = select(data.tickets, s.filter);
    const limit = s.limit || 40;
    const html = tickets.length ? tickets.slice(0, limit).map((t) => renderTicket(t, s.options)).join('') + (tickets.length > limit ? `<button class="portfolio-manage" type="button" data-pf-more>Show ${Math.min(40, tickets.length - limit)} more tickets</button>` : '') : `<div class="portfolio-empty"><strong>${s.loaded ? s.filter.query || s.filter.status !== 'all' && data.tickets.length ? 'No tickets match' : 'Your tickets belong here' : 'Loading your tickets…'}</strong><p>${s.loaded ? data.tickets.length ? 'Try another sport or status, or clear your search.' : 'Log your first bet. Your pick, price and result will stay together.' : 'Opening your private logs across sports.'}</p></div>`;
    if (s.list.dataset.renderKey === html) return;
    const expanded = new Set([...s.list.querySelectorAll('details[open]')].map((d) => d.dataset.details));
    const active = document.activeElement;
    const focused = s.list.contains(active) ? { key: active.closest('[data-ticket]')?.dataset.ticket, html: active.outerHTML } : null;
    s.list.innerHTML = html;
    s.list.dataset.renderKey = html;
    s.list.querySelectorAll('details[data-details]').forEach((d) => { d.open = expanded.has(d.dataset.details); });
    if (focused?.key) {
      const ticket = [...s.list.querySelectorAll('[data-ticket]')].find((e) => e.dataset.ticket === focused.key);
      const control = ticket && [...ticket.querySelectorAll('button,a,summary')].find((e) => e.outerHTML === focused.html);
      (control || ticket?.querySelector('summary'))?.focus({ preventScroll: true });
    }
  }
  async function refresh(s, force = false) {
    if (!visible(s)) return;
    if (s.loading) { s.queued = true; return; }
    s.loading = true; s.refreshError = '';
    if (force) BoardPortfolio.invalidate();
    updateList(s);
    try {
      s.data = await BoardPortfolio.load({ sport: s.options.sport, currentBets: s.options.currentBets, gameOf: s.options.gameOf,
        currentGames: s.options.currentGames, gamesBySport: s.peerGames, betsBySport: s.peerBets, sports: s.options.sports, basePaths: s.options.basePaths });
      // A peer may disconnect while another HTTP request is pending. Rebuild every phase
      // from the current game cache so an old response cannot restore a stale Live badge.
      s.data.tickets = s.data.tickets.map((t) => BoardPortfolio.normalizeTicket(t.sport, t.raw, {
        gameOf: t.sport === s.options.sport ? s.options.gameOf : undefined,
        games: t.sport === s.options.sport ? s.options.currentGames : s.peerGames[t.sport],
        basePath: s.options.basePaths?.[t.sport]
      }));
      // Re-project the newest local/SSE lists after HTTP peers finish to avoid stale refresh races.
      for (const [sport, records] of Object.entries({ ...s.peerBets, [s.options.sport]: s.options.currentBets })) {
        if (!Array.isArray(records)) continue;
        s.data.tickets = s.data.tickets.filter((t) => t.sport !== sport).concat(records.map((b) => BoardPortfolio.normalizeTicket(sport, b, { gameOf: sport === s.options.sport ? s.options.gameOf : undefined, games: sport === s.options.sport ? s.options.currentGames : s.peerGames[sport], basePath: s.options.basePaths?.[sport] })).filter(Boolean));
      }
      s.loaded = true;
    } catch { s.refreshError = 'Tickets could not refresh. Your saved bets are unchanged. Use Refresh to retry.'; } finally { s.loading = false; if (s.root.isConnected) updateList(s); if (s.queued) { s.queued = false; refresh(s); } }
  }
  function mount(root, options) {
    if (!root || typeof BoardPortfolio === 'undefined') return false;
    let s = states.get(root);
    if (s && !root.contains(s.summary)) { s.disposed = true; clearInterval(s.timer); s.stop?.(); document.removeEventListener?.('visibilitychange', s.visibilityHandler); states.delete(root); s = null; }
    if (!s) {
      root.classList.add('portfolio'); root.parentElement.classList.add('portfolio-mode');
      root.innerHTML = `<div class="portfolio-head"><div><p class="portfolio-eyebrow">Your action, in one place</p><h1>My bets</h1></div><div class="portfolio-actions"><select class="portfolio-entry-sport" aria-label="Sport for new bet">${Object.entries(names).map(([k,n]) => `<option value="${k}" ${k === options.sport ? 'selected' : ''}>${n}</option>`).join('')}</select><button type="button" class="btn" data-pf-new>＋ Log a bet</button></div></div>
        <div class="portfolio-summary"></div><details class="portfolio-insights"><summary><span><strong>Portfolio insights</strong><small data-pf-insight-brief>Across your loaded sports</small></span><span class="portfolio-insight-toggle" aria-hidden="true"></span></summary><div class="portfolio-insight-body"></div></details><div class="portfolio-toolbar"><div class="portfolio-tabs" role="group" aria-label="Ticket status">${[['open','Open'],['live','Live'],['upcoming','Upcoming'],['settled','Settled'],['all','All']].map(([k,l])=>`<button type="button" data-pf-status="${k}" aria-pressed="${k==='open'}">${l}</button>`).join('')}</div><label class="portfolio-sport"><span class="sr-only">Sport</span><select aria-label="Filter tickets by sport"><option value="all">All sports</option><option value="nfl">NFL</option><option value="ncaaf">College</option><option value="mlb">MLB</option><option value="nhl">NHL</option></select></label><label class="portfolio-search"><span class="sr-only">Search tickets</span><input type="search" aria-label="Search tickets" placeholder="Team, pick or book" autocomplete="off"></label></div>
        <div class="portfolio-tools"><p class="portfolio-notice" role="status"></p><button type="button" class="portfolio-manage" data-pf-refresh>Refresh</button><button type="button" class="portfolio-manage" data-pf-results>${names[options.sport]} results</button><details class="portfolio-export"><summary>Export CSV</summary>${Object.entries(names).map(([k,n]) => `<a class="portfolio-manage" href="/${k}/api/bets.csv" download>${n} CSV</a>`).join('')}</details></div><div class="portfolio-list"></div><div class="portfolio-analysis" hidden></div><section class="portfolio-support" aria-label="Support THE.BOARD"><div class="portfolio-support-copy"><p class="portfolio-eyebrow">BUILT FOR YOUR NEXT MOVE</p><h2>Support THE.BOARD<span>.</span></h2><p>I’m Christopher. I built these models by hand. Your support helps cover live data and the work behind every improvement.</p><small>Scan on desktop. Tap on your phone.</small></div><div class="portfolio-support-codes"><a class="portfolio-support-pay" href="https://venmo.com/u/cmanlongat" target="_blank" rel="noopener noreferrer"><img src="data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0nMS4wJyBlbmNvZGluZz0nVVRGLTgnPz4KPHN2ZyBzdHlsZT0iYmFja2dyb3VuZDp3aGl0ZSIgd2lkdGg9IjIyLjJtbSIgaGVpZ2h0PSIyMi4ybW0iIHZlcnNpb249IjEuMSIgdmlld0JveD0iMCAwIDIyLjIgMjIuMiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cGF0aCBkPSJNMi40LDIuNEgzVjNIMi40ek0zLDIuNEgzLjZWM0gzek0zLjYsMi40SDQuMlYzSDMuNnpNNC4yLDIuNEg0LjhWM0g0LjJ6TTQuOCwyLjRINS40VjNINC44ek01LjQsMi40SDZWM0g1LjR6TTYsMi40SDYuNlYzSDZ6TTksMi40SDkuNlYzSDl6TTkuNiwyLjRIMTAuMlYzSDkuNnpNMTAuMiwyLjRIMTAuOFYzSDEwLjJ6TTEwLjgsMi40SDExLjRWM0gxMC44ek0xMS40LDIuNEgxMlYzSDExLjR6TTEzLjIsMi40SDEzLjhWM0gxMy4yek0xMy44LDIuNEgxNC40VjNIMTMuOHpNMTQuNCwyLjRIMTVWM0gxNC40ek0xNS42LDIuNEgxNi4yVjNIMTUuNnpNMTYuMiwyLjRIMTYuOFYzSDE2LjJ6TTE2LjgsMi40SDE3LjRWM0gxNi44ek0xNy40LDIuNEgxOFYzSDE3LjR6TTE4LDIuNEgxOC42VjNIMTh6TTE4LjYsMi40SDE5LjJWM0gxOC42ek0xOS4yLDIuNEgxOS44VjNIMTkuMnpNMi40LDNIM1YzLjZIMi40ek02LDNINi42VjMuNkg2ek03LjgsM0g4LjRWMy42SDcuOHpNOC40LDNIOVYzLjZIOC40ek05LDNIOS42VjMuNkg5ek0xMC4yLDNIMTAuOFYzLjZIMTAuMnpNMTAuOCwzSDExLjRWMy42SDEwLjh6TTExLjQsM0gxMlYzLjZIMTEuNHpNMTIsM0gxMi42VjMuNkgxMnpNMTMuMiwzSDEzLjhWMy42SDEzLjJ6TTE0LjQsM0gxNVYzLjZIMTQuNHpNMTUuNiwzSDE2LjJWMy42SDE1LjZ6TTE5LjIsM0gxOS44VjMuNkgxOS4yek0yLjQsMy42SDNWNC4ySDIuNHpNMy42LDMuNkg0LjJWNC4ySDMuNnpNNC4yLDMuNkg0LjhWNC4ySDQuMnpNNC44LDMuNkg1LjRWNC4ySDQuOHpNNiwzLjZINi42VjQuMkg2ek03LjIsMy42SDcuOFY0LjJINy4yek04LjQsMy42SDlWNC4ySDguNHpNOSwzLjZIOS42VjQuMkg5ek05LjYsMy42SDEwLjJWNC4ySDkuNnpNMTAuMiwzLjZIMTAuOFY0LjJIMTAuMnpNMTEuNCwzLjZIMTJWNC4ySDExLjR6TTE0LjQsMy42SDE1VjQuMkgxNC40ek0xNS42LDMuNkgxNi4yVjQuMkgxNS42ek0xNi44LDMuNkgxNy40VjQuMkgxNi44ek0xNy40LDMuNkgxOFY0LjJIMTcuNHpNMTgsMy42SDE4LjZWNC4ySDE4ek0xOS4yLDMuNkgxOS44VjQuMkgxOS4yek0yLjQsNC4ySDNWNC44SDIuNHpNMy42LDQuMkg0LjJWNC44SDMuNnpNNC4yLDQuMkg0LjhWNC44SDQuMnpNNC44LDQuMkg1LjRWNC44SDQuOHpNNiw0LjJINi42VjQuOEg2ek03LjIsNC4ySDcuOFY0LjhINy4yek03LjgsNC4ySDguNFY0LjhINy44ek05LjYsNC4ySDEwLjJWNC44SDkuNnpNMTAuOCw0LjJIMTEuNFY0LjhIMTAuOHpNMTEuNCw0LjJIMTJWNC44SDExLjR6TTEyLjYsNC4ySDEzLjJWNC44SDEyLjZ6TTEzLjgsNC4ySDE0LjRWNC44SDEzLjh6TTE1LjYsNC4ySDE2LjJWNC44SDE1LjZ6TTE2LjgsNC4ySDE3LjRWNC44SDE2Ljh6TTE3LjQsNC4ySDE4VjQuOEgxNy40ek0xOCw0LjJIMTguNlY0LjhIMTh6TTE5LjIsNC4ySDE5LjhWNC44SDE5LjJ6TTIuNCw0LjhIM1Y1LjRIMi40ek0zLjYsNC44SDQuMlY1LjRIMy42ek00LjIsNC44SDQuOFY1LjRINC4yek00LjgsNC44SDUuNFY1LjRINC44ek02LDQuOEg2LjZWNS40SDZ6TTcuMiw0LjhINy44VjUuNEg3LjJ6TTcuOCw0LjhIOC40VjUuNEg3Ljh6TTExLjQsNC44SDEyVjUuNEgxMS40ek0xMiw0LjhIMTIuNlY1LjRIMTJ6TTEyLjYsNC44SDEzLjJWNS40SDEyLjZ6TTEzLjIsNC44SDEzLjhWNS40SDEzLjJ6TTEzLjgsNC44SDE0LjRWNS40SDEzLjh6TTE0LjQsNC44SDE1VjUuNEgxNC40ek0xNS42LDQuOEgxNi4yVjUuNEgxNS42ek0xNi44LDQuOEgxNy40VjUuNEgxNi44ek0xNy40LDQuOEgxOFY1LjRIMTcuNHpNMTgsNC44SDE4LjZWNS40SDE4ek0xOS4yLDQuOEgxOS44VjUuNEgxOS4yek0yLjQsNS40SDNWNkgyLjR6TTYsNS40SDYuNlY2SDZ6TTcuMiw1LjRINy44VjZINy4yek05LDUuNEg5LjZWNkg5ek05LjYsNS40SDEwLjJWNkg5LjZ6TTEyLjYsNS40SDEzLjJWNkgxMi42ek0xNC40LDUuNEgxNVY2SDE0LjR6TTE1LjYsNS40SDE2LjJWNkgxNS42ek0xOS4yLDUuNEgxOS44VjZIMTkuMnpNMi40LDZIM1Y2LjZIMi40ek0zLDZIMy42VjYuNkgzek0zLjYsNkg0LjJWNi42SDMuNnpNNC4yLDZINC44VjYuNkg0LjJ6TTQuOCw2SDUuNFY2LjZINC44ek01LjQsNkg2VjYuNkg1LjR6TTYsNkg2LjZWNi42SDZ6TTcuMiw2SDcuOFY2LjZINy4yek04LjQsNkg5VjYuNkg4LjR6TTkuNiw2SDEwLjJWNi42SDkuNnpNMTAuOCw2SDExLjRWNi42SDEwLjh6TTEyLDZIMTIuNlY2LjZIMTJ6TTEzLjIsNkgxMy44VjYuNkgxMy4yek0xNC40LDZIMTVWNi42SDE0LjR6TTE1LjYsNkgxNi4yVjYuNkgxNS42ek0xNi4yLDZIMTYuOFY2LjZIMTYuMnpNMTYuOCw2SDE3LjRWNi42SDE2Ljh6TTE3LjQsNkgxOFY2LjZIMTcuNHpNMTgsNkgxOC42VjYuNkgxOHpNMTguNiw2SDE5LjJWNi42SDE4LjZ6TTE5LjIsNkgxOS44VjYuNkgxOS4yek03LjIsNi42SDcuOFY3LjJINy4yek03LjgsNi42SDguNFY3LjJINy44ek05LDYuNkg5LjZWNy4ySDl6TTkuNiw2LjZIMTAuMlY3LjJIOS42ek0xMC44LDYuNkgxMS40VjcuMkgxMC44ek0xMiw2LjZIMTIuNlY3LjJIMTJ6TTEzLjIsNi42SDEzLjhWNy4ySDEzLjJ6TTEzLjgsNi42SDE0LjRWNy4ySDEzLjh6TTIuNCw3LjJIM1Y3LjhIMi40ek0zLjYsNy4ySDQuMlY3LjhIMy42ek00LjIsNy4ySDQuOFY3LjhINC4yek00LjgsNy4ySDUuNFY3LjhINC44ek01LjQsNy4ySDZWNy44SDUuNHpNNiw3LjJINi42VjcuOEg2ek03LjgsNy4ySDguNFY3LjhINy44ek05LjYsNy4ySDEwLjJWNy44SDkuNnpNMTIsNy4ySDEyLjZWNy44SDEyek0xMi42LDcuMkgxMy4yVjcuOEgxMi42ek0xNS42LDcuMkgxNi4yVjcuOEgxNS42ek0xNi4yLDcuMkgxNi44VjcuOEgxNi4yek0xNi44LDcuMkgxNy40VjcuOEgxNi44ek0xNy40LDcuMkgxOFY3LjhIMTcuNHpNMTgsNy4ySDE4LjZWNy44SDE4ek00LjIsNy44SDQuOFY4LjRINC4yek02LjYsNy44SDcuMlY4LjRINi42ek03LjIsNy44SDcuOFY4LjRINy4yek03LjgsNy44SDguNFY4LjRINy44ek04LjQsNy44SDlWOC40SDguNHpNOSw3LjhIOS42VjguNEg5ek0xMC4yLDcuOEgxMC44VjguNEgxMC4yek0xMC44LDcuOEgxMS40VjguNEgxMC44ek0xMS40LDcuOEgxMlY4LjRIMTEuNHpNMTIuNiw3LjhIMTMuMlY4LjRIMTIuNnpNMTMuMiw3LjhIMTMuOFY4LjRIMTMuMnpNMTMuOCw3LjhIMTQuNFY4LjRIMTMuOHpNMTQuNCw3LjhIMTVWOC40SDE0LjR6TTE1LDcuOEgxNS42VjguNEgxNXpNMTUuNiw3LjhIMTYuMlY4LjRIMTUuNnpNMTYuMiw3LjhIMTYuOFY4LjRIMTYuMnpNMTYuOCw3LjhIMTcuNFY4LjRIMTYuOHpNMTkuMiw3LjhIMTkuOFY4LjRIMTkuMnpNMyw4LjRIMy42VjlIM3pNMy42LDguNEg0LjJWOUgzLjZ6TTQuMiw4LjRINC44VjlINC4yek02LDguNEg2LjZWOUg2ek02LjYsOC40SDcuMlY5SDYuNnpNOSw4LjRIOS42VjlIOXpNMTAuMiw4LjRIMTAuOFY5SDEwLjJ6TTEwLjgsOC40SDExLjRWOUgxMC44ek0xMS40LDguNEgxMlY5SDExLjR6TTEyLDguNEgxMi42VjlIMTJ6TTE0LjQsOC40SDE1VjlIMTQuNHpNMTUuNiw4LjRIMTYuMlY5SDE1LjZ6TTE2LjIsOC40SDE2LjhWOUgxNi4yek0xNi44LDguNEgxNy40VjlIMTYuOHpNNC44LDlINS40VjkuNkg0Ljh6TTcuMiw5SDcuOFY5LjZINy4yek0xMC4yLDlIMTAuOFY5LjZIMTAuMnpNMTEuNCw5SDEyVjkuNkgxMS40ek0xMy4yLDlIMTMuOFY5LjZIMTMuMnpNMTMuOCw5SDE0LjRWOS42SDEzLjh6TTE0LjQsOUgxNVY5LjZIMTQuNHpNMTUuNiw5SDE2LjJWOS42SDE1LjZ6TTE2LjIsOUgxNi44VjkuNkgxNi4yek0xNy40LDlIMThWOS42SDE3LjR6TTE4LjYsOUgxOS4yVjkuNkgxOC42ek0yLjQsOS42SDNWMTAuMkgyLjR6TTQuMiw5LjZINC44VjEwLjJINC4yek00LjgsOS42SDUuNFYxMC4ySDQuOHpNNiw5LjZINi42VjEwLjJINnpNNy4yLDkuNkg3LjhWMTAuMkg3LjJ6TTcuOCw5LjZIOC40VjEwLjJINy44ek04LjQsOS42SDlWMTAuMkg4LjR6TTksOS42SDkuNlYxMC4ySDl6TTEwLjgsOS42SDExLjRWMTAuMkgxMC44ek0xMS40LDkuNkgxMlYxMC4ySDExLjR6TTEyLjYsOS42SDEzLjJWMTAuMkgxMi42ek0xMy44LDkuNkgxNC40VjEwLjJIMTMuOHpNMTUsOS42SDE1LjZWMTAuMkgxNXpNMTcuNCw5LjZIMThWMTAuMkgxNy40ek0xOCw5LjZIMTguNlYxMC4ySDE4ek0yLjQsMTAuMkgzVjEwLjhIMi40ek0zLDEwLjJIMy42VjEwLjhIM3pNMy42LDEwLjJINC4yVjEwLjhIMy42ek00LjIsMTAuMkg0LjhWMTAuOEg0LjJ6TTQuOCwxMC4ySDUuNFYxMC44SDQuOHpNNS40LDEwLjJINlYxMC44SDUuNHpNNi42LDEwLjJINy4yVjEwLjhINi42ek03LjIsMTAuMkg3LjhWMTAuOEg3LjJ6TTkuNiwxMC4ySDEwLjJWMTAuOEg5LjZ6TTExLjQsMTAuMkgxMlYxMC44SDExLjR6TTEyLDEwLjJIMTIuNlYxMC44SDEyek0xMi42LDEwLjJIMTMuMlYxMC44SDEyLjZ6TTEzLjIsMTAuMkgxMy44VjEwLjhIMTMuMnpNMTMuOCwxMC4ySDE0LjRWMTAuOEgxMy44ek0xNSwxMC4ySDE1LjZWMTAuOEgxNXpNMTUuNiwxMC4ySDE2LjJWMTAuOEgxNS42ek0xNi4yLDEwLjJIMTYuOFYxMC44SDE2LjJ6TTE2LjgsMTAuMkgxNy40VjEwLjhIMTYuOHpNMTkuMiwxMC4ySDE5LjhWMTAuOEgxOS4yek02LDEwLjhINi42VjExLjRINnpNNy4yLDEwLjhINy44VjExLjRINy4yek05LDEwLjhIOS42VjExLjRIOXpNMTIuNiwxMC44SDEzLjJWMTEuNEgxMi42ek0xNC40LDEwLjhIMTVWMTEuNEgxNC40ek0xNS42LDEwLjhIMTYuMlYxMS40SDE1LjZ6TTE3LjQsMTAuOEgxOFYxMS40SDE3LjR6TTE4LDEwLjhIMTguNlYxMS40SDE4ek0zLDExLjRIMy42VjEySDN6TTMuNiwxMS40SDQuMlYxMkgzLjZ6TTQuMiwxMS40SDQuOFYxMkg0LjJ6TTUuNCwxMS40SDZWMTJINS40ek03LjIsMTEuNEg3LjhWMTJINy4yek03LjgsMTEuNEg4LjRWMTJINy44ek05LjYsMTEuNEgxMC4yVjEySDkuNnpNMTAuOCwxMS40SDExLjRWMTJIMTAuOHpNMTIsMTEuNEgxMi42VjEySDEyek0xNC40LDExLjRIMTVWMTJIMTQuNHpNMTUsMTEuNEgxNS42VjEySDE1ek0xNS42LDExLjRIMTYuMlYxMkgxNS42ek0xNi4yLDExLjRIMTYuOFYxMkgxNi4yek0xOC42LDExLjRIMTkuMlYxMkgxOC42ek0zLDEySDMuNlYxMi42SDN6TTMuNiwxMkg0LjJWMTIuNkgzLjZ6TTQuMiwxMkg0LjhWMTIuNkg0LjJ6TTYsMTJINi42VjEyLjZINnpNOS42LDEySDEwLjJWMTIuNkg5LjZ6TTEyLDEySDEyLjZWMTIuNkgxMnpNMTIuNiwxMkgxMy4yVjEyLjZIMTIuNnpNMTQuNCwxMkgxNVYxMi42SDE0LjR6TTE3LjQsMTJIMThWMTIuNkgxNy40ek0xOCwxMkgxOC42VjEyLjZIMTh6TTIuNCwxMi42SDNWMTMuMkgyLjR6TTcuOCwxMi42SDguNFYxMy4ySDcuOHpNOS42LDEyLjZIMTAuMlYxMy4ySDkuNnpNMTAuMiwxMi42SDEwLjhWMTMuMkgxMC4yek0xMC44LDEyLjZIMTEuNFYxMy4ySDEwLjh6TTExLjQsMTIuNkgxMlYxMy4ySDExLjR6TTEyLjYsMTIuNkgxMy4yVjEzLjJIMTIuNnpNMTMuMiwxMi42SDEzLjhWMTMuMkgxMy4yek0xMy44LDEyLjZIMTQuNFYxMy4ySDEzLjh6TTE0LjQsMTIuNkgxNVYxMy4ySDE0LjR6TTE1LDEyLjZIMTUuNlYxMy4ySDE1ek0xNS42LDEyLjZIMTYuMlYxMy4ySDE1LjZ6TTE2LjIsMTIuNkgxNi44VjEzLjJIMTYuMnpNMTYuOCwxMi42SDE3LjRWMTMuMkgxNi44ek0xOCwxMi42SDE4LjZWMTMuMkgxOHpNMTkuMiwxMi42SDE5LjhWMTMuMkgxOS4yek0yLjQsMTMuMkgzVjEzLjhIMi40ek0zLjYsMTMuMkg0LjJWMTMuOEgzLjZ6TTQuOCwxMy4ySDUuNFYxMy44SDQuOHpNNS40LDEzLjJINlYxMy44SDUuNHpNNiwxMy4ySDYuNlYxMy44SDZ6TTcuOCwxMy4ySDguNFYxMy44SDcuOHpNOC40LDEzLjJIOVYxMy44SDguNHpNOSwxMy4ySDkuNlYxMy44SDl6TTkuNiwxMy4ySDEwLjJWMTMuOEg5LjZ6TTEwLjIsMTMuMkgxMC44VjEzLjhIMTAuMnpNMTAuOCwxMy4ySDExLjRWMTMuOEgxMC44ek0xMS40LDEzLjJIMTJWMTMuOEgxMS40ek0xMiwxMy4ySDEyLjZWMTMuOEgxMnpNMTIuNiwxMy4ySDEzLjJWMTMuOEgxMi42ek0xNC40LDEzLjJIMTVWMTMuOEgxNC40ek0xNSwxMy4ySDE1LjZWMTMuOEgxNXpNMTYuMiwxMy4ySDE2LjhWMTMuOEgxNi4yek0xNi44LDEzLjJIMTcuNFYxMy44SDE2Ljh6TTE4LDEzLjJIMTguNlYxMy44SDE4ek0yLjQsMTMuOEgzVjE0LjRIMi40ek0zLjYsMTMuOEg0LjJWMTQuNEgzLjZ6TTUuNCwxMy44SDZWMTQuNEg1LjR6TTYuNiwxMy44SDcuMlYxNC40SDYuNnpNMTAuMiwxMy44SDEwLjhWMTQuNEgxMC4yek0xMS40LDEzLjhIMTJWMTQuNEgxMS40ek0xMy4yLDEzLjhIMTMuOFYxNC40SDEzLjJ6TTEzLjgsMTMuOEgxNC40VjE0LjRIMTMuOHpNMTQuNCwxMy44SDE1VjE0LjRIMTQuNHpNMTUuNiwxMy44SDE2LjJWMTQuNEgxNS42ek0xNi4yLDEzLjhIMTYuOFYxNC40SDE2LjJ6TTE2LjgsMTMuOEgxNy40VjE0LjRIMTYuOHpNMTguNiwxMy44SDE5LjJWMTQuNEgxOC42ek0yLjQsMTQuNEgzVjE1SDIuNHpNNC4yLDE0LjRINC44VjE1SDQuMnpNNS40LDE0LjRINlYxNUg1LjR6TTYsMTQuNEg2LjZWMTVINnpNNy4yLDE0LjRINy44VjE1SDcuMnpNOC40LDE0LjRIOVYxNUg4LjR6TTksMTQuNEg5LjZWMTVIOXpNMTAuOCwxNC40SDExLjRWMTVIMTAuOHpNMTEuNCwxNC40SDEyVjE1SDExLjR6TTEyLjYsMTQuNEgxMy4yVjE1SDEyLjZ6TTEzLjgsMTQuNEgxNC40VjE1SDEzLjh6TTE0LjQsMTQuNEgxNVYxNUgxNC40ek0xNSwxNC40SDE1LjZWMTVIMTV6TTE1LjYsMTQuNEgxNi4yVjE1SDE1LjZ6TTE2LjIsMTQuNEgxNi44VjE1SDE2LjJ6TTE2LjgsMTQuNEgxNy40VjE1SDE2Ljh6TTE4LDE0LjRIMTguNlYxNUgxOHpNMTguNiwxNC40SDE5LjJWMTVIMTguNnpNMTkuMiwxNC40SDE5LjhWMTVIMTkuMnpNNy4yLDE1SDcuOFYxNS42SDcuMnpNNy44LDE1SDguNFYxNS42SDcuOHpNOSwxNUg5LjZWMTUuNkg5ek0xMS40LDE1SDEyVjE1LjZIMTEuNHpNMTIsMTVIMTIuNlYxNS42SDEyek0xMy4yLDE1SDEzLjhWMTUuNkgxMy4yek0xNC40LDE1SDE1VjE1LjZIMTQuNHpNMTYuOCwxNUgxNy40VjE1LjZIMTYuOHpNMTcuNCwxNUgxOFYxNS42SDE3LjR6TTE4LDE1SDE4LjZWMTUuNkgxOHpNMTguNiwxNUgxOS4yVjE1LjZIMTguNnpNMTkuMiwxNUgxOS44VjE1LjZIMTkuMnpNMi40LDE1LjZIM1YxNi4ySDIuNHpNMywxNS42SDMuNlYxNi4ySDN6TTMuNiwxNS42SDQuMlYxNi4ySDMuNnpNNC4yLDE1LjZINC44VjE2LjJINC4yek00LjgsMTUuNkg1LjRWMTYuMkg0Ljh6TTUuNCwxNS42SDZWMTYuMkg1LjR6TTYsMTUuNkg2LjZWMTYuMkg2ek05LDE1LjZIOS42VjE2LjJIOXpNOS42LDE1LjZIMTAuMlYxNi4ySDkuNnpNMTIuNiwxNS42SDEzLjJWMTYuMkgxMi42ek0xMy44LDE1LjZIMTQuNFYxNi4ySDEzLjh6TTE0LjQsMTUuNkgxNVYxNi4ySDE0LjR6TTE1LjYsMTUuNkgxNi4yVjE2LjJIMTUuNnpNMTYuOCwxNS42SDE3LjRWMTYuMkgxNi44ek0xNy40LDE1LjZIMThWMTYuMkgxNy40ek0xOCwxNS42SDE4LjZWMTYuMkgxOHpNMi40LDE2LjJIM1YxNi44SDIuNHpNNiwxNi4ySDYuNlYxNi44SDZ6TTcuMiwxNi4ySDcuOFYxNi44SDcuMnpNOSwxNi4ySDkuNlYxNi44SDl6TTkuNiwxNi4ySDEwLjJWMTYuOEg5LjZ6TTEwLjgsMTYuMkgxMS40VjE2LjhIMTAuOHpNMTIsMTYuMkgxMi42VjE2LjhIMTJ6TTE0LjQsMTYuMkgxNVYxNi44SDE0LjR6TTE2LjgsMTYuMkgxNy40VjE2LjhIMTYuOHpNMTguNiwxNi4ySDE5LjJWMTYuOEgxOC42ek0xOS4yLDE2LjJIMTkuOFYxNi44SDE5LjJ6TTIuNCwxNi44SDNWMTcuNEgyLjR6TTMuNiwxNi44SDQuMlYxNy40SDMuNnpNNC4yLDE2LjhINC44VjE3LjRINC4yek00LjgsMTYuOEg1LjRWMTcuNEg0Ljh6TTYsMTYuOEg2LjZWMTcuNEg2ek03LjIsMTYuOEg3LjhWMTcuNEg3LjJ6TTcuOCwxNi44SDguNFYxNy40SDcuOHpNOC40LDE2LjhIOVYxNy40SDguNHpNMTIuNiwxNi44SDEzLjJWMTcuNEgxMi42ek0xNC40LDE2LjhIMTVWMTcuNEgxNC40ek0xNSwxNi44SDE1LjZWMTcuNEgxNXpNMTUuNiwxNi44SDE2LjJWMTcuNEgxNS42ek0xNi4yLDE2LjhIMTYuOFYxNy40SDE2LjJ6TTE2LjgsMTYuOEgxNy40VjE3LjRIMTYuOHpNMTgsMTYuOEgxOC42VjE3LjRIMTh6TTE5LjIsMTYuOEgxOS44VjE3LjRIMTkuMnpNMi40LDE3LjRIM1YxOEgyLjR6TTMuNiwxNy40SDQuMlYxOEgzLjZ6TTQuMiwxNy40SDQuOFYxOEg0LjJ6TTQuOCwxNy40SDUuNFYxOEg0Ljh6TTYsMTcuNEg2LjZWMThINnpNNy4yLDE3LjRINy44VjE4SDcuMnpNOC40LDE3LjRIOVYxOEg4LjR6TTksMTcuNEg5LjZWMThIOXpNMTAuOCwxNy40SDExLjRWMThIMTAuOHpNMTEuNCwxNy40SDEyVjE4SDExLjR6TTEzLjIsMTcuNEgxMy44VjE4SDEzLjJ6TTEzLjgsMTcuNEgxNC40VjE4SDEzLjh6TTE3LjQsMTcuNEgxOFYxOEgxNy40ek0xOCwxNy40SDE4LjZWMThIMTh6TTIuNCwxOEgzVjE4LjZIMi40ek0zLjYsMThINC4yVjE4LjZIMy42ek00LjIsMThINC44VjE4LjZINC4yek00LjgsMThINS40VjE4LjZINC44ek02LDE4SDYuNlYxOC42SDZ6TTcuMiwxOEg3LjhWMTguNkg3LjJ6TTcuOCwxOEg4LjRWMTguNkg3Ljh6TTEwLjgsMThIMTEuNFYxOC42SDEwLjh6TTExLjQsMThIMTJWMTguNkgxMS40ek0xMy4yLDE4SDEzLjhWMTguNkgxMy4yek0xMy44LDE4SDE0LjRWMTguNkgxMy44ek0xNC40LDE4SDE1VjE4LjZIMTQuNHpNMTUsMThIMTUuNlYxOC42SDE1ek0xNS42LDE4SDE2LjJWMTguNkgxNS42ek0xNi4yLDE4SDE2LjhWMTguNkgxNi4yek0xNi44LDE4SDE3LjRWMTguNkgxNi44ek0xNy40LDE4SDE4VjE4LjZIMTcuNHpNMTgsMThIMTguNlYxOC42SDE4ek0xOC42LDE4SDE5LjJWMTguNkgxOC42ek0yLjQsMTguNkgzVjE5LjJIMi40ek02LDE4LjZINi42VjE5LjJINnpNNy44LDE4LjZIOC40VjE5LjJINy44ek04LjQsMTguNkg5VjE5LjJIOC40ek05LDE4LjZIOS42VjE5LjJIOXpNMTEuNCwxOC42SDEyVjE5LjJIMTEuNHpNMTIsMTguNkgxMi42VjE5LjJIMTJ6TTE0LjQsMTguNkgxNVYxOS4ySDE0LjR6TTE1LjYsMTguNkgxNi4yVjE5LjJIMTUuNnpNMTcuNCwxOC42SDE4VjE5LjJIMTcuNHpNMTguNiwxOC42SDE5LjJWMTkuMkgxOC42ek0yLjQsMTkuMkgzVjE5LjhIMi40ek0zLDE5LjJIMy42VjE5LjhIM3pNMy42LDE5LjJINC4yVjE5LjhIMy42ek00LjIsMTkuMkg0LjhWMTkuOEg0LjJ6TTQuOCwxOS4ySDUuNFYxOS44SDQuOHpNNS40LDE5LjJINlYxOS44SDUuNHpNNiwxOS4ySDYuNlYxOS44SDZ6TTcuMiwxOS4ySDcuOFYxOS44SDcuMnpNOS42LDE5LjJIMTAuMlYxOS44SDkuNnpNMTEuNCwxOS4ySDEyVjE5LjhIMTEuNHpNMTIsMTkuMkgxMi42VjE5LjhIMTJ6TTEyLjYsMTkuMkgxMy4yVjE5LjhIMTIuNnpNMTMuOCwxOS4ySDE0LjRWMTkuOEgxMy44ek0xNS42LDE5LjJIMTYuMlYxOS44SDE1LjZ6TTE2LjIsMTkuMkgxNi44VjE5LjhIMTYuMnpNMTYuOCwxOS4ySDE3LjRWMTkuOEgxNi44ek0xNy40LDE5LjJIMThWMTkuOEgxNy40ek0xOCwxOS4ySDE4LjZWMTkuOEgxOHoiIGlkPSJxci1wYXRoIiBmaWxsPSIjMDAwMDAwIiBmaWxsLW9wYWNpdHk9IjEiIGZpbGwtcnVsZT0ibm9uemVybyIgc3Ryb2tlPSJub25lIiAvPjwvc3ZnPg==" alt="Scan to tip @cmanlongat on Venmo" width="148" height="148" loading="lazy"><strong>Venmo ↗</strong><span>@cmanlongat</span></a><a class="portfolio-support-pay" href="https://cash.app/$christophermanlongat" target="_blank" rel="noopener noreferrer"><img src="data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0nMS4wJyBlbmNvZGluZz0nVVRGLTgnPz4KPHN2ZyBzdHlsZT0iYmFja2dyb3VuZDp3aGl0ZSIgd2lkdGg9IjIyLjJtbSIgaGVpZ2h0PSIyMi4ybW0iIHZlcnNpb249IjEuMSIgdmlld0JveD0iMCAwIDIyLjIgMjIuMiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cGF0aCBkPSJNMi40LDIuNEgzVjNIMi40ek0zLDIuNEgzLjZWM0gzek0zLjYsMi40SDQuMlYzSDMuNnpNNC4yLDIuNEg0LjhWM0g0LjJ6TTQuOCwyLjRINS40VjNINC44ek01LjQsMi40SDZWM0g1LjR6TTYsMi40SDYuNlYzSDZ6TTguNCwyLjRIOVYzSDguNHpNOSwyLjRIOS42VjNIOXpNOS42LDIuNEgxMC4yVjNIOS42ek0xMC44LDIuNEgxMS40VjNIMTAuOHpNMTEuNCwyLjRIMTJWM0gxMS40ek0xMy44LDIuNEgxNC40VjNIMTMuOHpNMTUuNiwyLjRIMTYuMlYzSDE1LjZ6TTE2LjIsMi40SDE2LjhWM0gxNi4yek0xNi44LDIuNEgxNy40VjNIMTYuOHpNMTcuNCwyLjRIMThWM0gxNy40ek0xOCwyLjRIMTguNlYzSDE4ek0xOC42LDIuNEgxOS4yVjNIMTguNnpNMTkuMiwyLjRIMTkuOFYzSDE5LjJ6TTIuNCwzSDNWMy42SDIuNHpNNiwzSDYuNlYzLjZINnpNNy4yLDNINy44VjMuNkg3LjJ6TTcuOCwzSDguNFYzLjZINy44ek05LjYsM0gxMC4yVjMuNkg5LjZ6TTEwLjIsM0gxMC44VjMuNkgxMC4yek0xMS40LDNIMTJWMy42SDExLjR6TTEyLDNIMTIuNlYzLjZIMTJ6TTEzLjgsM0gxNC40VjMuNkgxMy44ek0xNC40LDNIMTVWMy42SDE0LjR6TTE1LjYsM0gxNi4yVjMuNkgxNS42ek0xOS4yLDNIMTkuOFYzLjZIMTkuMnpNMi40LDMuNkgzVjQuMkgyLjR6TTMuNiwzLjZINC4yVjQuMkgzLjZ6TTQuMiwzLjZINC44VjQuMkg0LjJ6TTQuOCwzLjZINS40VjQuMkg0Ljh6TTYsMy42SDYuNlY0LjJINnpNNy44LDMuNkg4LjRWNC4ySDcuOHpNMTEuNCwzLjZIMTJWNC4ySDExLjR6TTE0LjQsMy42SDE1VjQuMkgxNC40ek0xNS42LDMuNkgxNi4yVjQuMkgxNS42ek0xNi44LDMuNkgxNy40VjQuMkgxNi44ek0xNy40LDMuNkgxOFY0LjJIMTcuNHpNMTgsMy42SDE4LjZWNC4ySDE4ek0xOS4yLDMuNkgxOS44VjQuMkgxOS4yek0yLjQsNC4ySDNWNC44SDIuNHpNMy42LDQuMkg0LjJWNC44SDMuNnpNNC4yLDQuMkg0LjhWNC44SDQuMnpNNC44LDQuMkg1LjRWNC44SDQuOHpNNiw0LjJINi42VjQuOEg2ek05LjYsNC4ySDEwLjJWNC44SDkuNnpNMTAuOCw0LjJIMTEuNFY0LjhIMTAuOHpNMTEuNCw0LjJIMTJWNC44SDExLjR6TTEzLjIsNC4ySDEzLjhWNC44SDEzLjJ6TTE1LjYsNC4ySDE2LjJWNC44SDE1LjZ6TTE2LjgsNC4ySDE3LjRWNC44SDE2Ljh6TTE3LjQsNC4ySDE4VjQuOEgxNy40ek0xOCw0LjJIMTguNlY0LjhIMTh6TTE5LjIsNC4ySDE5LjhWNC44SDE5LjJ6TTIuNCw0LjhIM1Y1LjRIMi40ek0zLjYsNC44SDQuMlY1LjRIMy42ek00LjIsNC44SDQuOFY1LjRINC4yek00LjgsNC44SDUuNFY1LjRINC44ek02LDQuOEg2LjZWNS40SDZ6TTcuMiw0LjhINy44VjUuNEg3LjJ6TTcuOCw0LjhIOC40VjUuNEg3Ljh6TTExLjQsNC44SDEyVjUuNEgxMS40ek0xMy44LDQuOEgxNC40VjUuNEgxMy44ek0xNS42LDQuOEgxNi4yVjUuNEgxNS42ek0xNi44LDQuOEgxNy40VjUuNEgxNi44ek0xNy40LDQuOEgxOFY1LjRIMTcuNHpNMTgsNC44SDE4LjZWNS40SDE4ek0xOS4yLDQuOEgxOS44VjUuNEgxOS4yek0yLjQsNS40SDNWNkgyLjR6TTYsNS40SDYuNlY2SDZ6TTguNCw1LjRIOVY2SDguNHpNMTAuMiw1LjRIMTAuOFY2SDEwLjJ6TTEwLjgsNS40SDExLjRWNkgxMC44ek0xMS40LDUuNEgxMlY2SDExLjR6TTEyLjYsNS40SDEzLjJWNkgxMi42ek0xMy4yLDUuNEgxMy44VjZIMTMuMnpNMTMuOCw1LjRIMTQuNFY2SDEzLjh6TTE1LjYsNS40SDE2LjJWNkgxNS42ek0xOS4yLDUuNEgxOS44VjZIMTkuMnpNMi40LDZIM1Y2LjZIMi40ek0zLDZIMy42VjYuNkgzek0zLjYsNkg0LjJWNi42SDMuNnpNNC4yLDZINC44VjYuNkg0LjJ6TTQuOCw2SDUuNFY2LjZINC44ek01LjQsNkg2VjYuNkg1LjR6TTYsNkg2LjZWNi42SDZ6TTcuMiw2SDcuOFY2LjZINy4yek04LjQsNkg5VjYuNkg4LjR6TTkuNiw2SDEwLjJWNi42SDkuNnpNMTAuOCw2SDExLjRWNi42SDEwLjh6TTEyLDZIMTIuNlY2LjZIMTJ6TTEzLjIsNkgxMy44VjYuNkgxMy4yek0xNC40LDZIMTVWNi42SDE0LjR6TTE1LjYsNkgxNi4yVjYuNkgxNS42ek0xNi4yLDZIMTYuOFY2LjZIMTYuMnpNMTYuOCw2SDE3LjRWNi42SDE2Ljh6TTE3LjQsNkgxOFY2LjZIMTcuNHpNMTgsNkgxOC42VjYuNkgxOHpNMTguNiw2SDE5LjJWNi42SDE4LjZ6TTE5LjIsNkgxOS44VjYuNkgxOS4yek03LjgsNi42SDguNFY3LjJINy44ek04LjQsNi42SDlWNy4ySDguNHpNOSw2LjZIOS42VjcuMkg5ek0xMC4yLDYuNkgxMC44VjcuMkgxMC4yek0xMiw2LjZIMTIuNlY3LjJIMTJ6TTEyLjYsNi42SDEzLjJWNy4ySDEyLjZ6TTIuNCw3LjJIM1Y3LjhIMi40ek0zLjYsNy4ySDQuMlY3LjhIMy42ek00LjgsNy4ySDUuNFY3LjhINC44ek02LDcuMkg2LjZWNy44SDZ6TTcuOCw3LjJIOC40VjcuOEg3Ljh6TTEwLjgsNy4ySDExLjRWNy44SDEwLjh6TTExLjQsNy4ySDEyVjcuOEgxMS40ek0xMiw3LjJIMTIuNlY3LjhIMTJ6TTEyLjYsNy4ySDEzLjJWNy44SDEyLjZ6TTE2LjgsNy4ySDE3LjRWNy44SDE2Ljh6TTE4LjYsNy4ySDE5LjJWNy44SDE4LjZ6TTIuNCw3LjhIM1Y4LjRIMi40ek0zLDcuOEgzLjZWOC40SDN6TTMuNiw3LjhINC4yVjguNEgzLjZ6TTQuOCw3LjhINS40VjguNEg0Ljh6TTYuNiw3LjhINy4yVjguNEg2LjZ6TTkuNiw3LjhIMTAuMlY4LjRIOS42ek0xMiw3LjhIMTIuNlY4LjRIMTJ6TTE0LjQsNy44SDE1VjguNEgxNC40ek0xNSw3LjhIMTUuNlY4LjRIMTV6TTE1LjYsNy44SDE2LjJWOC40SDE1LjZ6TTE2LjIsNy44SDE2LjhWOC40SDE2LjJ6TTE3LjQsNy44SDE4VjguNEgxNy40ek0xOS4yLDcuOEgxOS44VjguNEgxOS4yek0yLjQsOC40SDNWOUgyLjR6TTMsOC40SDMuNlY5SDN6TTMuNiw4LjRINC4yVjlIMy42ek01LjQsOC40SDZWOUg1LjR6TTYsOC40SDYuNlY5SDZ6TTYuNiw4LjRINy4yVjlINi42ek03LjIsOC40SDcuOFY5SDcuMnpNOC40LDguNEg5VjlIOC40ek05LDguNEg5LjZWOUg5ek05LjYsOC40SDEwLjJWOUg5LjZ6TTEwLjIsOC40SDEwLjhWOUgxMC4yek0xMi42LDguNEgxMy4yVjlIMTIuNnpNMTQuNCw4LjRIMTVWOUgxNC40ek0xNSw4LjRIMTUuNlY5SDE1ek0xNi44LDguNEgxNy40VjlIMTYuOHpNMTgsOC40SDE4LjZWOUgxOHpNMTguNiw4LjRIMTkuMlY5SDE4LjZ6TTE5LjIsOC40SDE5LjhWOUgxOS4yek0yLjQsOUgzVjkuNkgyLjR6TTMuNiw5SDQuMlY5LjZIMy42ek00LjgsOUg1LjRWOS42SDQuOHpNNi42LDlINy4yVjkuNkg2LjZ6TTcuOCw5SDguNFY5LjZINy44ek05LDlIOS42VjkuNkg5ek05LjYsOUgxMC4yVjkuNkg5LjZ6TTEyLDlIMTIuNlY5LjZIMTJ6TTEyLjYsOUgxMy4yVjkuNkgxMi42ek0xMy4yLDlIMTMuOFY5LjZIMTMuMnpNMTMuOCw5SDE0LjRWOS42SDEzLjh6TTE1LDlIMTUuNlY5LjZIMTV6TTE1LjYsOUgxNi4yVjkuNkgxNS42ek0xNi4yLDlIMTYuOFY5LjZIMTYuMnpNMTYuOCw5SDE3LjRWOS42SDE2Ljh6TTE4LjYsOUgxOS4yVjkuNkgxOC42ek01LjQsOS42SDZWMTAuMkg1LjR6TTYsOS42SDYuNlYxMC4ySDZ6TTYuNiw5LjZINy4yVjEwLjJINi42ek03LjIsOS42SDcuOFYxMC4ySDcuMnpNNy44LDkuNkg4LjRWMTAuMkg3Ljh6TTguNCw5LjZIOVYxMC4ySDguNHpNOS42LDkuNkgxMC4yVjEwLjJIOS42ek0xMS40LDkuNkgxMlYxMC4ySDExLjR6TTEyLDkuNkgxMi42VjEwLjJIMTJ6TTEyLjYsOS42SDEzLjJWMTAuMkgxMi42ek0xMy44LDkuNkgxNC40VjEwLjJIMTMuOHpNMTQuNCw5LjZIMTVWMTAuMkgxNC40ek0xNSw5LjZIMTUuNlYxMC4ySDE1ek0xNS42LDkuNkgxNi4yVjEwLjJIMTUuNnpNMTcuNCw5LjZIMThWMTAuMkgxNy40ek0xOC42LDkuNkgxOS4yVjEwLjJIMTguNnpNMTkuMiw5LjZIMTkuOFYxMC4ySDE5LjJ6TTIuNCwxMC4ySDNWMTAuOEgyLjR6TTQuMiwxMC4ySDQuOFYxMC44SDQuMnpNNS40LDEwLjJINlYxMC44SDUuNHpNNy4yLDEwLjJINy44VjEwLjhINy4yek03LjgsMTAuMkg4LjRWMTAuOEg3Ljh6TTEwLjIsMTAuMkgxMC44VjEwLjhIMTAuMnpNMTIsMTAuMkgxMi42VjEwLjhIMTJ6TTEyLjYsMTAuMkgxMy4yVjEwLjhIMTIuNnpNMTMuMiwxMC4ySDEzLjhWMTAuOEgxMy4yek0xNC40LDEwLjJIMTVWMTAuOEgxNC40ek0xNSwxMC4ySDE1LjZWMTAuOEgxNXpNMTUuNiwxMC4ySDE2LjJWMTAuOEgxNS42ek0xNy40LDEwLjJIMThWMTAuOEgxNy40ek0xOS4yLDEwLjJIMTkuOFYxMC44SDE5LjJ6TTMuNiwxMC44SDQuMlYxMS40SDMuNnpNNC4yLDEwLjhINC44VjExLjRINC4yek00LjgsMTAuOEg1LjRWMTEuNEg0Ljh6TTYsMTAuOEg2LjZWMTEuNEg2ek03LjIsMTAuOEg3LjhWMTEuNEg3LjJ6TTcuOCwxMC44SDguNFYxMS40SDcuOHpNMTAuOCwxMC44SDExLjRWMTEuNEgxMC44ek0xMiwxMC44SDEyLjZWMTEuNEgxMnpNMTMuMiwxMC44SDEzLjhWMTEuNEgxMy4yek0xNS42LDEwLjhIMTYuMlYxMS40SDE1LjZ6TTE2LjIsMTAuOEgxNi44VjExLjRIMTYuMnpNMTcuNCwxMC44SDE4VjExLjRIMTcuNHpNMTguNiwxMC44SDE5LjJWMTEuNEgxOC42ek0xOS4yLDEwLjhIMTkuOFYxMS40SDE5LjJ6TTMsMTEuNEgzLjZWMTJIM3pNNC44LDExLjRINS40VjEySDQuOHpNNS40LDExLjRINlYxMkg1LjR6TTcuMiwxMS40SDcuOFYxMkg3LjJ6TTguNCwxMS40SDlWMTJIOC40ek05LDExLjRIOS42VjEySDl6TTEwLjIsMTEuNEgxMC44VjEySDEwLjJ6TTEwLjgsMTEuNEgxMS40VjEySDEwLjh6TTExLjQsMTEuNEgxMlYxMkgxMS40ek0xMiwxMS40SDEyLjZWMTJIMTJ6TTEyLjYsMTEuNEgxMy4yVjEySDEyLjZ6TTE2LjIsMTEuNEgxNi44VjEySDE2LjJ6TTE3LjQsMTEuNEgxOFYxMkgxNy40ek0xOC42LDExLjRIMTkuMlYxMkgxOC42ek0yLjQsMTJIM1YxMi42SDIuNHpNNC44LDEySDUuNFYxMi42SDQuOHpNNS40LDEySDZWMTIuNkg1LjR6TTYsMTJINi42VjEyLjZINnpNNi42LDEySDcuMlYxMi42SDYuNnpNNy4yLDEySDcuOFYxMi42SDcuMnpNOC40LDEySDlWMTIuNkg4LjR6TTksMTJIOS42VjEyLjZIOXpNMTAuOCwxMkgxMS40VjEyLjZIMTAuOHpNMTEuNCwxMkgxMlYxMi42SDExLjR6TTEyLDEySDEyLjZWMTIuNkgxMnpNMTIuNiwxMkgxMy4yVjEyLjZIMTIuNnpNMTQuNCwxMkgxNVYxMi42SDE0LjR6TTE1LDEySDE1LjZWMTIuNkgxNXpNMTUuNiwxMkgxNi4yVjEyLjZIMTUuNnpNMTYuMiwxMkgxNi44VjEyLjZIMTYuMnpNMTcuNCwxMkgxOFYxMi42SDE3LjR6TTE4LjYsMTJIMTkuMlYxMi42SDE4LjZ6TTE5LjIsMTJIMTkuOFYxMi42SDE5LjJ6TTMsMTIuNkgzLjZWMTMuMkgzek0zLjYsMTIuNkg0LjJWMTMuMkgzLjZ6TTQuMiwxMi42SDQuOFYxMy4ySDQuMnpNNC44LDEyLjZINS40VjEzLjJINC44ek01LjQsMTIuNkg2VjEzLjJINS40ek02LjYsMTIuNkg3LjJWMTMuMkg2LjZ6TTksMTIuNkg5LjZWMTMuMkg5ek05LjYsMTIuNkgxMC4yVjEzLjJIOS42ek0xMC44LDEyLjZIMTEuNFYxMy4ySDEwLjh6TTEyLDEyLjZIMTIuNlYxMy4ySDEyek0xNC40LDEyLjZIMTVWMTMuMkgxNC40ek0xNS42LDEyLjZIMTYuMlYxMy4ySDE1LjZ6TTE3LjQsMTIuNkgxOFYxMy4ySDE3LjR6TTE4LDEyLjZIMTguNlYxMy4ySDE4ek0xOS4yLDEyLjZIMTkuOFYxMy4ySDE5LjJ6TTIuNCwxMy4ySDNWMTMuOEgyLjR6TTMuNiwxMy4ySDQuMlYxMy44SDMuNnpNNS40LDEzLjJINlYxMy44SDUuNHpNNiwxMy4ySDYuNlYxMy44SDZ6TTYuNiwxMy4ySDcuMlYxMy44SDYuNnpNOC40LDEzLjJIOVYxMy44SDguNHpNMTAuMiwxMy4ySDEwLjhWMTMuOEgxMC4yek0xMiwxMy4ySDEyLjZWMTMuOEgxMnpNMTMuMiwxMy4ySDEzLjhWMTMuOEgxMy4yek0xNC40LDEzLjJIMTVWMTMuOEgxNC40ek0xNS42LDEzLjJIMTYuMlYxMy44SDE1LjZ6TTE2LjIsMTMuMkgxNi44VjEzLjhIMTYuMnpNMTYuOCwxMy4ySDE3LjRWMTMuOEgxNi44ek0xOC42LDEzLjJIMTkuMlYxMy44SDE4LjZ6TTE5LjIsMTMuMkgxOS44VjEzLjhIMTkuMnpNMywxMy44SDMuNlYxNC40SDN6TTMuNiwxMy44SDQuMlYxNC40SDMuNnpNNC4yLDEzLjhINC44VjE0LjRINC4yek00LjgsMTMuOEg1LjRWMTQuNEg0Ljh6TTcuMiwxMy44SDcuOFYxNC40SDcuMnpNOSwxMy44SDkuNlYxNC40SDl6TTEyLDEzLjhIMTIuNlYxNC40SDEyek0xMi42LDEzLjhIMTMuMlYxNC40SDEyLjZ6TTEzLjgsMTMuOEgxNC40VjE0LjRIMTMuOHpNMTQuNCwxMy44SDE1VjE0LjRIMTQuNHpNMTUsMTMuOEgxNS42VjE0LjRIMTV6TTE2LjIsMTMuOEgxNi44VjE0LjRIMTYuMnpNMTcuNCwxMy44SDE4VjE0LjRIMTcuNHpNMTguNiwxMy44SDE5LjJWMTQuNEgxOC42ek0yLjQsMTQuNEgzVjE1SDIuNHpNNC44LDE0LjRINS40VjE1SDQuOHpNNS40LDE0LjRINlYxNUg1LjR6TTYsMTQuNEg2LjZWMTVINnpNNi42LDE0LjRINy4yVjE1SDYuNnpNOSwxNC40SDkuNlYxNUg5ek05LjYsMTQuNEgxMC4yVjE1SDkuNnpNMTEuNCwxNC40SDEyVjE1SDExLjR6TTEyLDE0LjRIMTIuNlYxNUgxMnpNMTIuNiwxNC40SDEzLjJWMTVIMTIuNnpNMTQuNCwxNC40SDE1VjE1SDE0LjR6TTE1LDE0LjRIMTUuNlYxNUgxNXpNMTUuNiwxNC40SDE2LjJWMTVIMTUuNnpNMTYuMiwxNC40SDE2LjhWMTVIMTYuMnpNMTYuOCwxNC40SDE3LjRWMTVIMTYuOHpNNy4yLDE1SDcuOFYxNS42SDcuMnpNOSwxNUg5LjZWMTUuNkg5ek0xMC4yLDE1SDEwLjhWMTUuNkgxMC4yek0xMiwxNUgxMi42VjE1LjZIMTJ6TTEyLjYsMTVIMTMuMlYxNS42SDEyLjZ6TTEzLjgsMTVIMTQuNFYxNS42SDEzLjh6TTE0LjQsMTVIMTVWMTUuNkgxNC40ek0xNi44LDE1SDE3LjRWMTUuNkgxNi44ek0xOCwxNUgxOC42VjE1LjZIMTh6TTE4LjYsMTVIMTkuMlYxNS42SDE4LjZ6TTE5LjIsMTVIMTkuOFYxNS42SDE5LjJ6TTIuNCwxNS42SDNWMTYuMkgyLjR6TTMsMTUuNkgzLjZWMTYuMkgzek0zLjYsMTUuNkg0LjJWMTYuMkgzLjZ6TTQuMiwxNS42SDQuOFYxNi4ySDQuMnpNNC44LDE1LjZINS40VjE2LjJINC44ek01LjQsMTUuNkg2VjE2LjJINS40ek02LDE1LjZINi42VjE2LjJINnpNNy44LDE1LjZIOC40VjE2LjJINy44ek05LDE1LjZIOS42VjE2LjJIOXpNOS42LDE1LjZIMTAuMlYxNi4ySDkuNnpNMTAuOCwxNS42SDExLjRWMTYuMkgxMC44ek0xMy44LDE1LjZIMTQuNFYxNi4ySDEzLjh6TTE0LjQsMTUuNkgxNVYxNi4ySDE0LjR6TTE1LjYsMTUuNkgxNi4yVjE2LjJIMTUuNnpNMTYuOCwxNS42SDE3LjRWMTYuMkgxNi44ek0xNy40LDE1LjZIMThWMTYuMkgxNy40ek0xOC42LDE1LjZIMTkuMlYxNi4ySDE4LjZ6TTE5LjIsMTUuNkgxOS44VjE2LjJIMTkuMnpNMi40LDE2LjJIM1YxNi44SDIuNHpNNiwxNi4ySDYuNlYxNi44SDZ6TTguNCwxNi4ySDlWMTYuOEg4LjR6TTksMTYuMkg5LjZWMTYuOEg5ek0xMC4yLDE2LjJIMTAuOFYxNi44SDEwLjJ6TTEwLjgsMTYuMkgxMS40VjE2LjhIMTAuOHpNMTEuNCwxNi4ySDEyVjE2LjhIMTEuNHpNMTIuNiwxNi4ySDEzLjJWMTYuOEgxMi42ek0xMy4yLDE2LjJIMTMuOFYxNi44SDEzLjJ6TTEzLjgsMTYuMkgxNC40VjE2LjhIMTMuOHpNMTQuNCwxNi4ySDE1VjE2LjhIMTQuNHpNMTYuOCwxNi4ySDE3LjRWMTYuOEgxNi44ek0xNy40LDE2LjJIMThWMTYuOEgxNy40ek0xOC42LDE2LjJIMTkuMlYxNi44SDE4LjZ6TTE5LjIsMTYuMkgxOS44VjE2LjhIMTkuMnpNMi40LDE2LjhIM1YxNy40SDIuNHpNMy42LDE2LjhINC4yVjE3LjRIMy42ek00LjIsMTYuOEg0LjhWMTcuNEg0LjJ6TTQuOCwxNi44SDUuNFYxNy40SDQuOHpNNiwxNi44SDYuNlYxNy40SDZ6TTcuMiwxNi44SDcuOFYxNy40SDcuMnpNNy44LDE2LjhIOC40VjE3LjRINy44ek05LDE2LjhIOS42VjE3LjRIOXpNMTAuOCwxNi44SDExLjRWMTcuNEgxMC44ek0xMiwxNi44SDEyLjZWMTcuNEgxMnpNMTIuNiwxNi44SDEzLjJWMTcuNEgxMi42ek0xNC40LDE2LjhIMTVWMTcuNEgxNC40ek0xNSwxNi44SDE1LjZWMTcuNEgxNXpNMTUuNiwxNi44SDE2LjJWMTcuNEgxNS42ek0xNi4yLDE2LjhIMTYuOFYxNy40SDE2LjJ6TTE2LjgsMTYuOEgxNy40VjE3LjRIMTYuOHpNMTguNiwxNi44SDE5LjJWMTcuNEgxOC42ek0xOS4yLDE2LjhIMTkuOFYxNy40SDE5LjJ6TTIuNCwxNy40SDNWMThIMi40ek0zLjYsMTcuNEg0LjJWMThIMy42ek00LjIsMTcuNEg0LjhWMThINC4yek00LjgsMTcuNEg1LjRWMThINC44ek02LDE3LjRINi42VjE4SDZ6TTguNCwxNy40SDlWMThIOC40ek0xMC4yLDE3LjRIMTAuOFYxOEgxMC4yek0xMC44LDE3LjRIMTEuNFYxOEgxMC44ek0xMiwxNy40SDEyLjZWMThIMTJ6TTEyLjYsMTcuNEgxMy4yVjE4SDEyLjZ6TTEzLjIsMTcuNEgxMy44VjE4SDEzLjJ6TTE0LjQsMTcuNEgxNVYxOEgxNC40ek0xNi4yLDE3LjRIMTYuOFYxOEgxNi4yek0xNi44LDE3LjRIMTcuNFYxOEgxNi44ek0xOCwxNy40SDE4LjZWMThIMTh6TTE4LjYsMTcuNEgxOS4yVjE4SDE4LjZ6TTE5LjIsMTcuNEgxOS44VjE4SDE5LjJ6TTIuNCwxOEgzVjE4LjZIMi40ek0zLjYsMThINC4yVjE4LjZIMy42ek00LjIsMThINC44VjE4LjZINC4yek00LjgsMThINS40VjE4LjZINC44ek02LDE4SDYuNlYxOC42SDZ6TTcuMiwxOEg3LjhWMTguNkg3LjJ6TTguNCwxOEg5VjE4LjZIOC40ek05LDE4SDkuNlYxOC42SDl6TTkuNiwxOEgxMC4yVjE4LjZIOS42ek0xMC4yLDE4SDEwLjhWMTguNkgxMC4yek0xMC44LDE4SDExLjRWMTguNkgxMC44ek0xMi42LDE4SDEzLjJWMTguNkgxMi42ek0xMy4yLDE4SDEzLjhWMTguNkgxMy4yek0xMy44LDE4SDE0LjRWMTguNkgxMy44ek0xNSwxOEgxNS42VjE4LjZIMTV6TTE2LjIsMThIMTYuOFYxOC42SDE2LjJ6TTE2LjgsMThIMTcuNFYxOC42SDE2Ljh6TTE3LjQsMThIMThWMTguNkgxNy40ek0xOS4yLDE4SDE5LjhWMTguNkgxOS4yek0yLjQsMTguNkgzVjE5LjJIMi40ek02LDE4LjZINi42VjE5LjJINnpNOC40LDE4LjZIOVYxOS4ySDguNHpNOS42LDE4LjZIMTAuMlYxOS4ySDkuNnpNMTAuMiwxOC42SDEwLjhWMTkuMkgxMC4yek0xMC44LDE4LjZIMTEuNFYxOS4ySDEwLjh6TTExLjQsMTguNkgxMlYxOS4ySDExLjR6TTEyLDE4LjZIMTIuNlYxOS4ySDEyek0xMi42LDE4LjZIMTMuMlYxOS4ySDEyLjZ6TTEzLjgsMTguNkgxNC40VjE5LjJIMTMuOHpNMTQuNCwxOC42SDE1VjE5LjJIMTQuNHpNMTUsMTguNkgxNS42VjE5LjJIMTV6TTE2LjgsMTguNkgxNy40VjE5LjJIMTYuOHpNMTguNiwxOC42SDE5LjJWMTkuMkgxOC42ek0yLjQsMTkuMkgzVjE5LjhIMi40ek0zLDE5LjJIMy42VjE5LjhIM3pNMy42LDE5LjJINC4yVjE5LjhIMy42ek00LjIsMTkuMkg0LjhWMTkuOEg0LjJ6TTQuOCwxOS4ySDUuNFYxOS44SDQuOHpNNS40LDE5LjJINlYxOS44SDUuNHpNNiwxOS4ySDYuNlYxOS44SDZ6TTcuMiwxOS4ySDcuOFYxOS44SDcuMnpNOSwxOS4ySDkuNlYxOS44SDl6TTEwLjgsMTkuMkgxMS40VjE5LjhIMTAuOHpNMTEuNCwxOS4ySDEyVjE5LjhIMTEuNHpNMTIsMTkuMkgxMi42VjE5LjhIMTJ6TTEyLjYsMTkuMkgxMy4yVjE5LjhIMTIuNnpNMTQuNCwxOS4ySDE1VjE5LjhIMTQuNHpNMTUuNiwxOS4ySDE2LjJWMTkuOEgxNS42ek0xNi44LDE5LjJIMTcuNFYxOS44SDE2Ljh6TTE4LjYsMTkuMkgxOS4yVjE5LjhIMTguNnpNMTkuMiwxOS4ySDE5LjhWMTkuOEgxOS4yeiIgaWQ9InFyLXBhdGgiIGZpbGw9IiMwMDAwMDAiIGZpbGwtb3BhY2l0eT0iMSIgZmlsbC1ydWxlPSJub256ZXJvIiBzdHJva2U9Im5vbmUiIC8+PC9zdmc+" alt="Scan to tip $christophermanlongat on Cash App" width="148" height="148" loading="lazy"><strong>Cash App ↗</strong><span>$christophermanlongat</span></a></div></section>`;
      s = { root, options, filter: { sport: 'all', status: 'open', query: '' }, peerGames: {}, peerBets: {}, summary: root.querySelector('.portfolio-summary'), notice: root.querySelector('.portfolio-notice'), list: root.querySelector('.portfolio-list') };
      states.set(root, s);
      const disclosure = root.querySelector('.portfolio-insights');
      if (disclosure) {
        disclosure.open = insightPreferences.expanded ?? Boolean(globalThis.matchMedia?.('(min-width: 760px)').matches);
        disclosure.addEventListener('toggle', () => { insightPreferences.expanded = disclosure.open; });
      }
      root.addEventListener('input', (ev) => {
        if (!ev.target.hasAttribute?.('data-pf-day')) return;
        const point = s.insightModel?.points[Number(ev.target.value)];
        if (point) updateInsightSelection(s, point.day);
      });
      root.addEventListener('click', (ev) => {
        const plot = ev.target.closest('[data-pf-plot]');
        if (plot && s.insightModel?.points.length) {
          const box = plot.getBoundingClientRect(), points = s.insightModel.points, geometry = chartGeometry(points);
          const x = (ev.clientX - box.left) / box.width * 640;
          const nearest = points.reduce((a, p) => Math.abs(geometry.x(p) - x) < Math.abs(geometry.x(a) - x) ? p : a);
          updateInsightSelection(s, nearest.day); return;
        }
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.pfExposure) { s.insightGroup = b.dataset.pfExposure; updateInsights(s, select(s.data?.tickets || [], { sport: s.filter.sport })); return; }
        if (b.dataset.pfDayStep) { updateInsightSelection(s, chooseInsightDay(s.insightModel?.points || [], s.insightDay, b.dataset.pfDayStep)); return; }
        if (b.hasAttribute('data-pf-new')) { const sport = root.querySelector('.portfolio-entry-sport').value; if (sport === s.options.sport) s.options.onNew?.(); else location.assign(`/${sport}/?portfolio=new#${sport === 'mlb' ? 'following' : 'bets'}`); }
        if (b.dataset.pfStatus) { s.filter.status = b.dataset.pfStatus; s.limit = 40; updateList(s); }
        if (b.hasAttribute('data-pf-more')) { s.limit = (s.limit || 40) + 40; updateList(s); }
        if (b.hasAttribute('data-pf-refresh') && !s.loading) { s.peerBets = {}; refresh(s, true); }
        if (b.hasAttribute('data-pf-results')) {
          const p = root.querySelector('.portfolio-analysis'); p.hidden = !p.hidden;
          b.setAttribute('aria-expanded', String(!p.hidden));
          if (!p.hidden) { p.innerHTML = s.options.resultsHTML?.() || ''; p.scrollIntoView({ behavior: 'auto', block: 'nearest' }); }
        }
      });
      root.querySelector('.portfolio-sport select').addEventListener('change', (e) => { s.filter.sport = e.target.value; s.limit = 40; updateList(s); });
      root.querySelector('input[type=search]').addEventListener('input', (e) => { s.filter.query = e.target.value; s.limit = 40; updateList(s); });
      s.timer = setInterval(() => {
        if (!root.isConnected) { s.disposed = true; clearInterval(s.timer); s.stop?.(); document.removeEventListener?.('visibilitychange', s.visibilityHandler); return; }
        if (!visible(s)) { s.stop?.(); s.stop = null; return; }
        if (!s.stop && typeof BoardPortfolio.subscribe === 'function') {
          s.stop = BoardPortfolio.subscribe({ sports: (s.options.sports || ['nfl','ncaaf','mlb','nhl']).filter((x) => x !== s.options.sport), basePaths: s.options.basePaths,
            onBets: (sport, bets) => { s.peerBets[sport] = bets; refresh(s); }, onGames: (sport, games) => { s.peerGames[sport] = games; refresh(s); },
            onStatus: (sport, info) => { (s.peerStatus ||= {})[sport] = info.status; if (['reconnecting','error','closed'].includes(info.status)) { delete s.peerBets[sport]; delete s.peerGames[sport]; BoardPortfolio.invalidate(sport); if (s.data) s.data.tickets = s.data.tickets.map((t) => t.sport === sport ? BoardPortfolio.normalizeTicket(sport, t.raw, { basePath: s.options.basePaths?.[sport] }) : t).filter(Boolean); } updateList(s); } });
        }
        refresh(s);
      }, 5000);
      s.visibilityHandler = () => { if (!visible(s)) { s.stop?.(); s.stop = null; } else refresh(s, true); };
      document.addEventListener('visibilitychange', s.visibilityHandler);
    }
    s.options = options;
    // The active sport arrives over its existing SSE connection, without another HTTP request.
    if (!s.data) s.data = { tickets: [], sources: [{sport: options.sport,status:'ok'}] };
    if (Array.isArray(options.currentBets)) {
      s.data.tickets = s.data.tickets.filter((t) => t.sport !== options.sport).concat(options.currentBets.map((b) => BoardPortfolio.normalizeTicket(options.sport, b, { gameOf: options.gameOf, games: options.currentGames, basePath: options.basePaths?.[options.sport] })).filter(Boolean));
      updateList(s);
    }
    refresh(s);
    return true;
  }
  // Sending a bet from the share sheets (nfl/ncaaf/mlb share.js). The system share sheet (iPhone, iPad, Mac Safari,
  // Windows) with the image when it can take files, else with the words and a link; copy the image or the words for
  // desktop browsers without a share sheet; and plain Email / Message links, which open Mail and Messages on a Mac or
  // an iPhone. Nothing is uploaded: the image is drawn on the device.
  const nav = () => (typeof navigator !== 'undefined' ? navigator : {});
  const share = {
    canShare: () => typeof nav().share === 'function',
    canFiles(file) { try { return !!nav().canShare && !!file && nav().canShare({ files: [file] }); } catch { return false; } },
    canCopyImage: () => typeof nav().clipboard?.write === 'function' && typeof globalThis.ClipboardItem === 'function',
    canCopyText: () => typeof nav().clipboard?.writeText === 'function',
    // 'shared' | 'aborted' | 'failed' | 'unsupported'. With a share link (preferLink) the words and the link go, and the
    // app on the other end shows the card as the link preview; without one, the picture itself where it can.
    async send({ file = null, text = '', title = 'My bet', url = '', preferLink = false } = {}) {
      if (!share.canShare()) return 'unsupported';
      const data = !(preferLink && url) && share.canFiles(file) ? { files: [file], title } : { title, text, ...(url ? { url } : {}) };
      try { await nav().share(data); return 'shared'; } catch (e) { return e && e.name === 'AbortError' ? 'aborted' : 'failed'; }
    },
    async copyImage(blob) { try { await nav().clipboard.write([new globalThis.ClipboardItem({ [blob.type || 'image/png']: blob })]); return true; } catch { return false; } },
    async copyText(text) { try { await nav().clipboard.writeText(text); return true; } catch { return false; } },
    // A share link like a song link: the picture is posted once to /api/share (shared/share-links.js) and comes back as
    // https://<host>/s/<id>, a public page whose preview is the card. Null when the server has no share links.
    async link({ blob, sport, title, text }) {
      try {
        const bytes = new Uint8Array(await blob.arrayBuffer()); let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const r = await fetch('/api/share', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: btoa(bin), sport, title, text }) });
        if (!r.ok) return null;
        const j = await r.json();
        return typeof j.url === 'string' && /^https?:\/\/[^\s]+\/s\/[A-Za-z0-9_-]{22}$/.test(j.url) ? j.url : null;
      } catch { return null; }
    },
    mailto: (text, subject = 'My bet') => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`,
    // "sms:?&body=" is the form both iPhone Messages and Mac Messages read.
    sms: (text) => `sms:?&body=${encodeURIComponent(text)}`,
    // The words that go with the picture: pick and price, book, game, status, the amount only when asked, and a link.
    text({ pick, odds, book, matchup, date, status, amount, url }) {
      return [[pick, odds].filter(Boolean).join(' ') + (book ? ` at ${book}` : ''), [matchup, date].filter(Boolean).join(' · '), status, amount, url].filter(Boolean).join('\n').replace(/\u2212/g, '-');
    },
  };
  return { mount, select, summarize, toWin, renderTicket, share, evidence, insightData, chooseInsightDay, renderInsights, scorecardData, renderScorecard };
});

;
/* /_board/mybooks.js */
'use strict';
/* THE.BOARD shared, loaded by all four boards (NFL, NCAAF, MLB, NHL):

   1. MyBooks — the books this user bets at. Nothing is highlighted by default. Picking a book (a star chip in a
      board's book controls or its "Where to bet" sheet) highlights that book's column and prices on every board;
      un-picking it takes the formatting away again. Saved on this device (localStorage "tb_myBooks", one list for
      all four sports, so a book picked on NFL is picked on MLB too) and, when signed in, to the account's
      preferences.books (design/foundation.js carries it; shared/accounts.js already stores it).
   2. BoardFair — the model's fair-price math for the boards' Model column: win probability from a fair margin
      (normal, the model's own margin SD) and the no-vig American price of a probability. Prices past ±2500 are
      noise, not a number to read, so they come back null (shown as a dash).

   Classic script (the terminal concatenates it into each board's bundle); also exports for node tests. */
(function (root) {
  const KEY = 'tb_myBooks';
  const valid = (k) => typeof k === 'string' && /^[a-z0-9_-]{1,48}$/.test(k);
  const clean = (list) => [...new Set((Array.isArray(list) ? list : []).filter(valid))].slice(0, 80);

  // ------------------------------------------------------------------ fair prices
  // Standard normal CDF (Abramowitz & Stegun 7.1.26, |error| < 1.5e-7).
  function ncdf(x) {
    if (!Number.isFinite(x)) return x > 0 ? 1 : x < 0 ? 0 : NaN;
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
    return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
  }
  // P(side wins) when the model's fair margin for that side is `margin` points/goals/runs with SD `sd`.
  const winFromMargin = (margin, sd) => (Number.isFinite(margin) && Number.isFinite(sd) && sd > 0 ? ncdf(margin / sd) : null);
  // No-vig American price for probability p. Null outside (0,1) or past ±cap.
  function american(p, cap = 2500) {
    if (!(p > 0 && p < 1)) return null;
    const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
    return Math.abs(v) > cap ? null : Math.round(v);
  }
  const fmtAmerican = (v) => (v == null ? '' : v > 0 ? `+${v}` : `−${Math.abs(v)}`);
  const BoardFair = { ncdf, winFromMargin, american, fmtAmerican };

  // ------------------------------------------------------------------ my books
  const VIEW_KEY = 'tb_bookView';
  // The board's book columns: an optional "My books only" filter and the column order. With no order of your own,
  // the order is smart: your starred books first (in the order you starred them), then the rest as the board lists
  // them. Dragging a column (or Alt+Arrow on its header) saves your own order; "Reset order" goes back to smart.
  function arrange(books, { mine = [], mineOnly = false, order = [] } = {}) {
    const list = Array.isArray(books) ? books.filter((b) => b && valid(b.key)) : [];
    const starred = new Set(mine);
    let out = mineOnly && list.some((b) => starred.has(b.key)) ? list.filter((b) => starred.has(b.key)) : list.slice();
    const pos = new Map(list.map((b, i) => [b.key, i]));
    if (order.length) {
      const at = new Map(order.map((k, i) => [k, i]));
      out.sort((a, b) => (at.has(a.key) ? at.get(a.key) : 1e6 + pos.get(a.key)) - (at.has(b.key) ? at.get(b.key) : 1e6 + pos.get(b.key)));
    } else {
      const rank = new Map(mine.map((k, i) => [k, i]));
      out.sort((a, b) => (rank.has(a.key) ? rank.get(a.key) : 1e6 + pos.get(a.key)) - (rank.has(b.key) ? rank.get(b.key) : 1e6 + pos.get(b.key)));
    }
    return out;
  }
  // Move `key` next to `target` (before it, or after it when `after`) in the shown order; books not shown keep their
  // place in the saved order after the shown ones.
  function moveKey(shown, key, target, after = false, saved = []) {
    const s = shown.filter((k) => k !== key);
    let i = s.indexOf(target);
    if (i < 0 || key === target) return shown.slice();
    if (after) i++;
    s.splice(i, 0, key);
    return [...s, ...saved.filter((k) => !s.includes(k))];
  }

  function create({ storage = null, emit = null } = {}) {
    const readView = () => { try { const v = storage && JSON.parse(storage.getItem(VIEW_KEY) || '{}'); return { mineOnly: !!(v && v.mineOnly), order: clean(v && v.order) }; } catch { return { mineOnly: false, order: [] }; } };
    const writeView = () => { try { if (storage) storage.setItem(VIEW_KEY, JSON.stringify(view)); } catch { /* private mode */ } };
    let view = readView(), lastBooks = [];
    const read = () => { try { const v = storage && storage.getItem(KEY); return v == null ? [] : clean(JSON.parse(v)); } catch { return []; } };
    const write = (list) => { try { if (storage) storage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ } };
    let set = new Set(read()), touched = false;
    // A change the account has not confirmed yet. Kept on the device so a change made just before the app is closed
    // (force-quit kills the account save in flight) still wins over the account's older list on the next launch.
    const PENDING = KEY + '_pending';
    const pending = () => { try { return !!(storage && storage.getItem(PENDING)); } catch { return false; } };
    const setPending = (on) => { try { if (!storage) return; if (on) storage.setItem(PENDING, '1'); else if (typeof storage.removeItem === 'function') storage.removeItem(PENDING); else storage.setItem(PENDING, ''); } catch { /* private mode */ } };
    const subs = [];
    const notify = () => { for (const fn of subs) { try { fn(api.list()); } catch { /* one board's repaint never blocks another */ } } };
    const push = () => { if (emit) emit('board:my-books', { books: api.list() }); };
    const api = {
      has: (k) => set.has(k),
      list: () => [...set],
      size: () => set.size,
      // Flip one book. Saves, repaints every subscriber, and hands the new list to the account sync.
      toggle(k) {
        if (!valid(k)) return false;
        if (set.has(k)) set.delete(k); else set.add(k);
        touched = true; write(api.list()); setPending(true); notify(); push();
        return set.has(k);
      },
      books: () => lastBooks.slice(),
      // ---- the board's book columns (this device)
      mineOnly: () => view.mineOnly && set.size > 0,
      setMineOnly(on) { view = { ...view, mineOnly: !!on }; writeView(); notify(); },
      order: () => view.order.slice(),
      customOrder: () => view.order.length > 0,
      setOrder(keys) { view = { ...view, order: clean(keys) }; writeView(); notify(); },
      resetOrder() { if (!view.order.length) return; view = { ...view, order: [] }; writeView(); notify(); },
      // What a board shows: books filtered and ordered. books: [{key, ...}] in the board's own order.
      arrange: (books) => arrange(books, { mine: [...set], mineOnly: view.mineOnly, order: view.order }),
      // Move one column; `shown` is the key order on screen now.
      move(shown, key, target, after = false) { api.setOrder(moveKey(shown, key, target, after, view.order)); },
      // The bar above a board: All books / My books, and how to rearrange.
      viewBarHTML(books, e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))) {
        const n = (books || []).filter((b) => b && set.has(b.key)).length, only = view.mineOnly && n > 0;
        const seg = `<div class="bkv-seg" role="group" aria-label="Book columns"><button type="button" data-bkview="all" aria-pressed="${!only}">All books</button><button type="button" data-bkview="mine" aria-pressed="${only}"${n ? '' : ' disabled title="Star books in the Book menu or Tools first"'}>My books${n ? ` (${n})` : ''}</button></div>`;
        const hint = `<span class="bkv-hint">${n ? '' : 'Choose your books to filter. '}Drag a book's column to move it${view.order.length ? '' : '; your books come first'}.</span>`;
        const reset = view.order.length ? '<button type="button" class="bkv-reset" data-bkorder-reset>Reset order</button>' : '';
        // Choose books right here: a popover on desktop, a bottom sheet on a phone (the browser wiring below).
        const list = (books || []).filter((b) => b && valid(b.key) && b.key !== 'cons' && b.key !== 'open');
        if (list.length) lastBooks = list;
        const pick = list.length ? `<button type="button" class="bkv-open" data-bkv-open aria-haspopup="dialog" aria-expanded="false"><span aria-hidden="true">★</span> ${n ? 'Edit my books' : 'Choose my books'}</button>` : '';
        return `<div class="bkv"><span class="bkv-l">Books</span>${seg}${pick}${hint}${reset}</div>`;
      },
      // Un-star every book at once (the picker's Clear button). Saves, repaints and syncs like toggle.
      clear() {
        if (!set.size) return false;
        set = new Set(); touched = true; write([]); setPending(true); notify(); push();
        return true;
      },
      subscribe(fn) { if (typeof fn === 'function') subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
      // Signed in (design/foundation.js): the account's saved list wins unless you changed books on this page
      // first (that change, a Clear included, is pushed up instead). An account that never chose books (empty and
      // not `set`) picks up this device's books instead of wiping them; one that was cleared on purpose clears here too.
      adoptAccount(list, { set: chosen = false } = {}) {
        const acct = clean(list);
        if (touched || pending()) { push(); return; }
        if (!acct.length && !chosen) { if (set.size) push(); return; }
        const same = acct.length === set.size && acct.every((k) => set.has(k));
        set = new Set(acct); write(api.list());
        if (!same) notify();
      },
      // The account confirmed it saved this device's list (design/foundation.js).
      saved(list) { const l = clean(list); if (l.length === set.size && l.every((k) => set.has(k))) setPending(false); },
      // Another tab changed the list.
      reloadView() { view = readView(); notify(); },
      reload() { const next = read(); const same = next.length === set.size && next.every((k) => set.has(k)); set = new Set(next); if (!same) notify(); },
      cls: (k) => (set.has(k) ? ' my-bk' : ''),
      star: (k) => (set.has(k) ? '★' : '☆'),
      // A row of star chips, one per book. books: [{key, name|short}]
      pickerHTML(books, { label = 'My books', note = 'Star the books you bet at. Their columns and prices are highlighted on every board, on this device and your account.' } = {}) {
        const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const chips = (books || []).filter((b) => b && valid(b.key)).map((b) => api.chipHTML(b.key, b.short || b.name || b.key, b.name || b.short || b.key, e)).join('');
        const clear = `<button type="button" class="mybk-clear" data-mybook-clear${set.size ? '' : ' disabled'} aria-label="Clear my books: un-star every book">Clear</button>`;
        return `<div class="mybk"><div class="mybk-top"><div class="mybk-h"><b>${e(label)}</b><span>${e(note)}</span></div>${clear}</div><div class="mybk-chips" role="group" aria-label="${e(label)}">${chips}</div></div>`;
      },
      chipHTML(k, short, full, e = (v) => String(v)) {
        const on = set.has(k);
        return `<button type="button" class="mybk-chip" data-mybook="${e(k)}" aria-pressed="${on}" aria-label="${e(full)}: ${on ? 'one of my books' : 'not one of my books'}"><span class="mybk-star" aria-hidden="true">${on ? '★' : '☆'}</span>${e(short)}</button>`;
      },
    };
    return api;
  }

  const out = { create, clean, KEY, VIEW_KEY, arrange, moveKey, BoardFair };
  if (typeof module === 'object' && module.exports) module.exports = out;
  if (!root || !root.document) return;

  // ------------------------------------------------------------------ browser wiring
  let storage = null; try { storage = root.localStorage; } catch { /* storage blocked */ }
  const doc = root.document;
  const MyBooks = create({ storage, emit: (name, detail) => doc.dispatchEvent(new CustomEvent(name, { detail })) });
  // Keep every chip on screen in step (a board may show the same book's chip in two places).
  const syncChips = () => {
    for (const b of doc.querySelectorAll('[data-mybook]')) {
      const k = b.dataset.mybook, on = MyBooks.has(k);
      b.setAttribute('aria-pressed', String(on));
      const s = b.querySelector('.mybk-star'); if (s) s.textContent = on ? '★' : '☆';
      const lbl = b.getAttribute('aria-label'); if (lbl) b.setAttribute('aria-label', lbl.replace(/: (not )?one of my books$/, on ? ': one of my books' : ': not one of my books'));
    }
  };
  const syncClear = () => { for (const c of doc.querySelectorAll('[data-mybook-clear]')) c.disabled = !MyBooks.size(); };
  MyBooks.subscribe(syncChips);
  MyBooks.subscribe(syncClear);
  doc.addEventListener('click', (ev) => {
    const c = ev.target && ev.target.closest && ev.target.closest('[data-mybook-clear]');
    if (c) { ev.preventDefault(); ev.stopPropagation(); MyBooks.clear(); return; }
    const b = ev.target && ev.target.closest && ev.target.closest('[data-mybook]');
    if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    MyBooks.toggle(b.dataset.mybook);
  }, true);
  // The board bar and its column moves.
  doc.addEventListener('click', (ev) => {
    const t = ev.target && ev.target.closest && ev.target.closest('[data-bkview],[data-bkorder-reset]');
    if (!t) return;
    ev.preventDefault();
    if (t.hasAttribute('data-bkorder-reset')) MyBooks.resetOrder(); else MyBooks.setMineOnly(t.dataset.bkview === 'mine');
  });
  const shownKeys = (th) => [...th.closest('tr').querySelectorAll('th[data-bk]')].map((x) => x.dataset.bk);
  // Mouse or pen: drag a column header sideways onto another. (Touch keeps scrolling the table; there the order is
  // smart by default and the keyboard / desktop order carries over.)
  let drag = null;
  doc.addEventListener('pointerdown', (ev) => {
    const th = ev.target && ev.target.closest && ev.target.closest('th[data-bk][data-bk-move]');
    if (!th || ev.pointerType === 'touch' || ev.button !== 0) return;
    drag = { th, key: th.dataset.bk, x: ev.clientX, on: false, target: null, after: false };
  });
  const clearMarks = () => { for (const x of doc.querySelectorAll('.bk-drag,.bk-drop-l,.bk-drop-r')) x.classList.remove('bk-drag', 'bk-drop-l', 'bk-drop-r'); };
  doc.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    if (!drag.on && Math.abs(ev.clientX - drag.x) < 6) return;
    drag.on = true; clearMarks();
    drag.th.classList.add('bk-drag');
    const over = doc.elementFromPoint(ev.clientX, ev.clientY), th = over && over.closest && over.closest('th[data-bk]');
    if (th && th !== drag.th && th.closest('tr') === drag.th.closest('tr')) {
      const r = th.getBoundingClientRect(); drag.target = th.dataset.bk; drag.after = ev.clientX > r.left + r.width / 2;
      th.classList.add(drag.after ? 'bk-drop-r' : 'bk-drop-l');
    } else drag.target = null;
  });
  const endDrag = () => {
    if (!drag) return;
    const d = drag; drag = null; clearMarks();
    if (d.on && d.target) MyBooks.move(shownKeys(d.th), d.key, d.target, d.after);
    if (d.on) { const stop = (e) => { e.stopPropagation(); e.preventDefault(); }; doc.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => doc.removeEventListener('click', stop, { capture: true }), 0); }
  };
  doc.addEventListener('pointerup', endDrag);
  doc.addEventListener('pointercancel', () => { drag = null; clearMarks(); });
  // Keyboard: Alt+Left / Alt+Right on a focused book header moves that column.
  doc.addEventListener('keydown', (ev) => {
    const th = ev.target && ev.target.closest && ev.target.closest('th[data-bk][data-bk-move]');
    if (!th || !ev.altKey || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
    const keys = shownKeys(th), i = keys.indexOf(th.dataset.bk), j = ev.key === 'ArrowLeft' ? i - 1 : i + 1;
    if (j < 0 || j >= keys.length) return;
    ev.preventDefault();
    const key = th.dataset.bk;
    MyBooks.move(keys, key, keys[j], ev.key === 'ArrowRight');
    requestAnimationFrame(() => { const again = doc.querySelector(`th[data-bk="${key}"][data-bk-move]`); if (again) again.focus(); });
  });
  // ---- "Choose my books": one panel for the whole page, outside the board so a board repaint never closes it.
  // Desktop: a popover under the button. Phone: a bottom sheet over a dimmed page. Search, your books first, a live
  // count, Clear and Done; Escape, Done or a tap outside closes it and focus goes back to the button.
  const escH = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let panel = null, scrim = null, opener = null, query = '';
  const phone = () => !!(root.matchMedia && root.matchMedia('(max-width: 700px)').matches);
  function listHTML() {
    const books = MyBooks.books(), q = query.trim().toLowerCase();
    const hit = (b) => !q || String(b.name || '').toLowerCase().includes(q) || String(b.short || '').toLowerCase().includes(q) || b.key.includes(q);
    const mine = books.filter((b) => MyBooks.has(b.key) && hit(b)), rest = books.filter((b) => !MyBooks.has(b.key) && hit(b));
    const chips = (l) => l.map((b) => MyBooks.chipHTML(b.key, b.short || b.name || b.key, b.name || b.short || b.key, escH)).join('');
    return (mine.length ? `<p class="bkp-h">Your books</p><div class="mybk-chips">${chips(mine)}</div>` : '')
      + (rest.length ? `<p class="bkp-h">${mine.length ? 'Add more' : 'All books'}</p><div class="mybk-chips">${chips(rest)}</div>` : '')
      + (!mine.length && !rest.length ? `<p class="bkp-empty">No book matches “${escH(query)}”.</p>` : '');
  }
  function paintPanel() {
    if (!panel) return;
    const n = MyBooks.size();
    panel.querySelector('.bkp-n').textContent = n ? `${n} chosen` : 'None chosen';
    panel.querySelector('.bkp-list').innerHTML = listHTML();
    panel.querySelector('[data-mybook-clear]').disabled = !n;
  }
  function place() {
    if (!panel || !opener) return;
    if (phone()) { panel.classList.add('is-sheet'); panel.style.top = panel.style.left = ''; return; }
    panel.classList.remove('is-sheet');
    const r = opener.getBoundingClientRect(), w = Math.min(420, root.innerWidth - 24);
    panel.style.width = w + 'px';
    panel.style.left = Math.max(12, Math.min(r.left, root.innerWidth - w - 12)) + 'px';
    const below = root.innerHeight - r.bottom;
    panel.style.maxHeight = Math.max(240, Math.min(560, below > 300 ? below - 20 : r.top - 20)) + 'px';
    panel.style.top = (below > 300 ? r.bottom + 8 : Math.max(12, r.top - 8 - panel.offsetHeight)) + 'px';
  }
  function closePanel(back = true) {
    if (!panel) return;
    panel.remove(); scrim && scrim.remove(); panel = scrim = null;
    doc.documentElement.classList.remove('bkp-lock');
    for (const b of doc.querySelectorAll('[data-bkv-open]')) b.setAttribute('aria-expanded', 'false');
    const o = opener; opener = null; query = '';
    if (back && o && o.isConnected) o.focus(); else if (back) { const b = doc.querySelector('[data-bkv-open]'); if (b) b.focus(); }
  }
  function openPanel(btn) {
    if (panel) { closePanel(false); }
    opener = btn; btn.setAttribute('aria-expanded', 'true');
    scrim = doc.createElement('div'); scrim.className = 'bkp-scrim'; scrim.addEventListener('click', () => closePanel());
    panel = doc.createElement('div'); panel.className = 'bkp'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Choose my books');
    panel.innerHTML = `<div class="bkp-grab" aria-hidden="true"></div><div class="bkp-top"><div><b>My books</b><span class="bkp-n"></span></div><button type="button" class="bkp-done" data-bkp-done>Done</button></div>
      <p class="bkp-note">Star the books you bet at. “My books” then shows only their columns, on every board, and they come first.</p>
      <div class="bkp-tools"><input type="search" class="bkp-q" placeholder="Find a book" aria-label="Find a book" autocomplete="off" enterkeyhint="done"><button type="button" class="mybk-clear" data-mybook-clear>Clear</button></div>
      <div class="bkp-list"></div>`;
    doc.body.append(scrim, panel);
    if (phone()) doc.documentElement.classList.add('bkp-lock');
    panel.querySelector('.bkp-q').addEventListener('input', (e) => { query = e.target.value; paintPanel(); });
    panel.querySelector('[data-bkp-done]').addEventListener('click', () => closePanel());
    paintPanel(); place();
    if (!phone()) panel.querySelector('.bkp-q').focus(); else panel.querySelector('[data-bkp-done]').focus();
  }
  MyBooks.subscribe(paintPanel);
  doc.addEventListener('click', (ev) => {
    const b = ev.target && ev.target.closest && ev.target.closest('[data-bkv-open]');
    if (!b) return;
    ev.preventDefault();
    if (panel && opener === b) closePanel(); else openPanel(b);
  });
  doc.addEventListener('keydown', (ev) => {
    if (!panel) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closePanel(); return; }
    if (ev.key === 'Tab') {   // keep Tab inside the panel while it is open
      const f = [...panel.querySelectorAll('button:not([disabled]),input')], i = f.indexOf(doc.activeElement);
      if (!f.length) return;
      if (ev.shiftKey && i <= 0) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && i === f.length - 1) { ev.preventDefault(); f[0].focus(); }
    }
  });
  root.addEventListener('resize', () => place());
  root.addEventListener('scroll', () => { if (panel && !phone()) place(); }, { passive: true });
  doc.addEventListener('board:my-books-saved', (ev) => MyBooks.saved(ev.detail && ev.detail.books));
  doc.addEventListener('board:account-books', (ev) => MyBooks.adoptAccount(ev.detail && ev.detail.books, { set: !!(ev.detail && ev.detail.set) }));
  root.addEventListener('storage', (ev) => { if (ev.key === KEY) MyBooks.reload(); if (ev.key === VIEW_KEY) MyBooks.reloadView(); });
  root.MyBooks = MyBooks;
  root.BoardFair = BoardFair;
})(typeof window !== 'undefined' ? window : null);

;
/* /_board/linesboard.js */
'use strict';
/* THE.BOARD shared, loaded by all four boards: LinesBoard, the "Openers and closes" panel of a game sheet.

   One row per book. A dumbbell chart shows where each book OPENED (hollow ring, neutral) and where it is NOW or
   CLOSED (filled amber; a diamond once the close is frozen at kickoff), on one shared axis, so a steam move across
   the market reads at a glance. Summary tiles give the market's median open, now/close and the biggest mover. The
   same numbers sit in a table under the chart (the accessible view, and the exact prices). Market tabs switch
   spread / total / moneyline; "Expand" opens the panel full screen because there are many books.

   Data (built by each board from the server's `reference` + its current books):
     LinesBoard.html(id, { markets: { s|t|ml: { label, rows: [{ key, name, open, now, close }] } }, home, away })
     where open/now/close = { line, price, pHome?, at? } (line: home spread or total; ml uses pHome, the no-vig
     home win chance, as the axis value).
   Classic script; also exports for node tests. */
(function (root) {
  const MINUS = '−';
  const state = { market: null, wide: false, view: 'books', range: 7, book: null };
  // Readable names when a board has not loaded its book list yet.
  const NAMES = { pin: 'Pinnacle', ps3838: 'PS3838', dk: 'DraftKings', fd: 'FanDuel', mgm: 'BetMGM', czr: 'Caesars', circa: 'Circa', sp: 'South Point',
    wg: 'Westgate', wynn: 'Wynn', stn: 'Station', bovada: 'Bovada', betonline: 'BetOnline', betrivers: 'BetRivers', fanatics: 'Fanatics', hardrock: 'Hard Rock', thescore: 'theScore' };
  const nameOf = (r) => (r.name && r.name !== r.key ? r.name : NAMES[r.key] || String(r.key || r.name || '').toUpperCase());
  const store = new Map();
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const odds = (o) => (o == null || !Number.isFinite(o) ? '' : o === 100 ? 'EV' : o > 0 ? `+${o}` : `${MINUS}${Math.abs(o)}`);
  const pts = (v) => (v == null ? '' : v === 0 ? 'PK' : `${v > 0 ? '+' : MINUS}${Math.abs(v)}`);
  const pct = (p) => (p == null ? '' : `${Math.round(p * 1000) / 10}%`);
  const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const when = (t) => { const x = Date.parse(t); return Number.isFinite(x) ? new Date(x).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
  const prob = (a) => (a < 0 ? -a / (100 - a) : 100 / (100 + a));
  // No-vig home win chance from a moneyline pair [home, away].
  function noVig(prices) {
    if (!Array.isArray(prices) || !prices.every((p) => Number.isFinite(p) && Math.abs(p) >= 100)) return null;
    const h = prob(prices[0]), a = prob(prices[1]); return h / (h + a);
  }
  const axisValue = (m, q) => (!q ? null : m === 'ml' ? (Number.isFinite(q.pHome) ? q.pHome * 100 : null) : Number.isFinite(q.line) ? q.line : null);
  function label(m, q, home) {
    if (!q) return '—';
    if (m === 'ml') return `${odds(q.price)}${Number.isFinite(q.pHome) ? ` <small>${pct(q.pHome)}</small>` : ''}`;
    if (m === 's') return `${esc(home)} ${pts(q.line)} <small>${odds(q.price)}</small>`;
    return `${q.line ?? ''} <small>o ${odds(q.price)}</small>`;
  }
  function niceTicks(lo, hi, n = 5) {
    const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => span / s <= n) || 10 * mag;
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  }

  // The model's own number on the same axis (data.model: { s: home spread, t: total, ml: home win chance 0-1 }).
  const modelValue = (m, model) => { const v = model && model[m]; return !Number.isFinite(v) ? null : m === 'ml' ? v * 100 : v; };
  const modelText = (m, v, home) => (v == null ? '' : m === 'ml' ? `${Math.round(v * 10) / 10}%` : m === 's' ? `${home} ${pts(Math.round(v * 10) / 10)}` : String(Math.round(v * 10) / 10));
  function chart(m, rows, home, away, W = 720, left = 120, cls = 'lb-svg', model = null) {
    const mv = modelValue(m, model);
    const vals = rows.flatMap((r) => [axisValue(m, r.open), axisValue(m, r.now), axisValue(m, r.close)]).concat(mv == null ? [] : [mv]).filter(Number.isFinite);
    if (!vals.length) return '';
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.08, m === 'ml' ? 1 : 0.5); lo -= pad; hi += pad;
    const rowH = 30, top = 28, right = W < 500 ? 14 : 24, H = top + rows.length * rowH + 8 + (mv == null ? 0 : 24);
    const x = (v) => left + (v - lo) / (hi - lo) * (W - left - right);
    const ticks = niceTicks(lo, hi, W < 500 ? 4 : 5);
    const fmt = (v) => (m === 'ml' ? `${v}%` : m === 's' ? pts(v) : String(v));
    const grid = ticks.map((t) => `<line class="lb-grid" x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${H - 8}"/><text class="lb-tick" x="${x(t)}" y="${top - 12}" text-anchor="middle">${esc(fmt(t))}</text>`).join('');
    const body = rows.map((r, i) => {
      const y = top + i * rowH + rowH / 2;
      const o = axisValue(m, r.open), n = axisValue(m, r.now), c = axisValue(m, r.close), end = Number.isFinite(c) ? c : n;
      const tip = `${r.name}: opened ${stripTags(label(m, r.open, home))}${r.open?.at ? ` (${when(r.open.at)})` : ''}` +
        `${r.now ? `, now ${stripTags(label(m, r.now, home))}` : ''}${r.close ? `, closed ${stripTags(label(m, r.close, home))}` : ''}`;
      const seg = Number.isFinite(o) && Number.isFinite(end) && o !== end ? `<line class="lb-seg" x1="${x(o)}" x2="${x(end)}" y1="${y}" y2="${y}"/>` : '';
      const ring = Number.isFinite(o) ? `<circle class="lb-open" cx="${x(o)}" cy="${y}" r="5"/>` : '';
      const now = Number.isFinite(n) && Number.isFinite(c) && n !== c ? `<circle class="lb-now2" cx="${x(n)}" cy="${y}" r="3.5"/>` : '';
      const endMark = !Number.isFinite(end) ? '' : Number.isFinite(c)
        ? `<rect class="lb-close" x="${x(c) - 5}" y="${y - 5}" width="10" height="10" rx="1.5" transform="rotate(45 ${x(c)} ${y})"/>`
        : `<circle class="lb-now" cx="${x(n)}" cy="${y}" r="5.5"/>`;
      const same = Number.isFinite(o) && Number.isFinite(end) && o === end ? `<circle class="lb-same" cx="${x(o)}" cy="${y}" r="8.5"/>` : '';
      return `<g class="lb-row"><title>${esc(tip)}</title><rect class="lb-hit" x="0" y="${y - rowH / 2}" width="${W}" height="${rowH}"/>` +
        `<text class="lb-book" x="${left - 10}" y="${y + 4}" text-anchor="end">${esc(r.name)}</text>${seg}${ring}${now}${endMark}${same}</g>`;
    }).join('');
    const axisName = m === 'ml' ? `${esc(home)} win chance (no vig)` : m === 's' ? `${esc(home)} spread` : 'Total points';
    // the model: a blue line down the chart at its fair number, labelled, so every book reads against it
    const mline = mv == null ? '' : `<g class="lb-model"><title>${esc(`Model (mine): ${modelText(m, mv, home)}. An estimate, not a price.`)}</title><line x1="${x(mv)}" x2="${x(mv)}" y1="${top - 4}" y2="${H - 22}"/><rect x="${x(mv) - 44}" y="${H - 20}" width="88" height="18" rx="9"/><text x="${x(mv)}" y="${H - 7.5}" text-anchor="middle">Model ${esc(modelText(m, mv, '').trim())}</text></g>`;
    return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${axisName}: each book's opener and latest number${mv == null ? '' : ', and the model at ' + esc(modelText(m, mv, home))}">${grid}${mline}${body}</svg>`;
  }
  // A move in words: spreads say which side the number moved toward, totals up/down, moneylines the home win chance.
  function moveText(m, d, home, away) {
    if (d == null) return '';
    if (Math.abs(d) < 1e-9) return 'No move';
    const n = Math.abs(Math.round(d * 10) / 10);
    if (m === 's') return `${n} toward ${d > 0 ? away : home}`;
    if (m === 't') return `${d > 0 ? 'Up' : 'Down'} ${n}`;
    return `${home} ${d > 0 ? '+' : MINUS}${n} pts`;
  }
  const stripTags = (h) => String(h).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  // Timeline: every book's number over time as a step line (neutral), the market median (ink) and one chosen book
  // (amber). Values: the home spread, the total, or the home moneyline's implied win chance (vig included).
  function series(m, d, rows) {
    const H = d.history || {}, out = [];
    for (const r of rows) {
      const pts = (H[r.key] && H[r.key][m]) || [];
      const v = (p) => (m === 'ml' ? (Math.abs(p[2]) >= 100 ? prob(p[2]) * 100 : null) : p[1]);
      const list = pts.map((p) => [p[0], v(p)]).filter((p) => Number.isFinite(p[1]));
      if (list.length) out.push({ key: r.key, name: r.name, pts: list });
    }
    return out;
  }
  function timeline(m, d, rows, W, cls) {
    const S = series(m, d, rows); if (!S.length) return '';
    const end = Math.min(Date.now(), Number.isFinite(d.start) ? d.start : Infinity);
    const first = Math.min(...S.map((x) => x.pts[0][0]));
    const from = state.range ? Math.max(first, end - state.range * 86400e3) : first;
    if (!(end > from)) return '';
    // value of a series at time t (last change at or before t)
    const at = (x, t) => { let v = null; for (const p of x.pts) { if (p[0] <= t) v = p[1]; else break; } return v; };
    const clip = (x) => { const inside = x.pts.filter((p) => p[0] > from && p[0] <= end); const v0 = at(x, from); return (v0 == null ? inside : [[from, v0], ...inside]).concat([[end, at(x, end)]]).filter((p) => p[1] != null); };
    const lines = S.map((x) => ({ ...x, c: clip(x) })).filter((x) => x.c.length);
    // The median on an even grid (240 steps), so quick back-and-forth juice flips at one book do not draw as noise.
    const times = Array.from({ length: 241 }, (_, i) => from + (end - from) * i / 240);
    const med = times.map((t) => [t, median(lines.map((x) => at({ pts: x.c }, t)))]).filter((p) => p[1] != null)
      .filter((p, i, a) => i === 0 || i === a.length - 1 || p[1] !== a[i - 1][1]);
    const vals = lines.flatMap((x) => x.c.map((p) => p[1])); let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.1, m === 'ml' ? 1 : 0.5); lo -= pad; hi += pad;
    const H = W < 500 ? 220 : W > 1000 ? 380 : 280, L = W < 500 ? 40 : 56, R = 16, T = 14, B = 26;
    const x = (t) => L + (t - from) / (end - from) * (W - L - R), y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
    const step = (c) => c.map((p, i) => (i ? `H${x(p[0]).toFixed(1)}V${y(p[1]).toFixed(1)}` : `M${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`)).join('');
    const fmt = (v) => (m === 'ml' ? `${v}%` : m === 's' ? pts(v) : String(v));
    const yt = niceTicks(lo, hi, 4).map((v) => `<line class="lb-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="lb-tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v))}</text>`).join('');
    const span = end - from, dayMs = 86400e3, stepDays = span > 60 * dayMs ? 14 : span > 20 * dayMs ? 7 : span > 6 * dayMs ? 2 : 1;
    const xt = []; for (let t = Math.ceil(from / dayMs) * dayMs; t <= end; t += stepDays * dayMs) xt.push(t);
    const xl = xt.slice(0, W < 500 ? 4 : 10).map((t) => `<text class="lb-tick" x="${x(t)}" y="${H - 6}" text-anchor="middle">${esc(new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }))}</text>`).join('');
    const pick = lines.find((z) => z.key === state.book) || null;
    const ctx = lines.filter((z) => z !== pick).map((z) => `<path class="lb-tl-ctx" d="${step(z.c)}"><title>${esc(z.name)}</title></path>`).join('');
    const mline = med.length > 1 ? `<path class="lb-tl-med" d="${step(med)}"><title>Market median</title></path>` : '';
    const sel = pick ? `<path class="lb-tl-pick" d="${step(pick.c)}"><title>${esc(pick.name)}</title></path>${pick.c.filter((p, i, a) => i > 0 && i < a.length - 1 && p[1] !== a[i - 1][1]).map((p) => `<circle class="lb-tl-dot" cx="${x(p[0])}" cy="${y(p[1])}" r="3"><title>${esc(pick.name)} ${esc(fmt(Math.round(p[1] * 10) / 10))} · ${esc(when(new Date(p[0]).toISOString()))}</title></circle>`).join('')}` : '';
    const label = m === 'ml' ? `${esc(d.home)} win chance (implied, with vig)` : m === 's' ? `${esc(d.home)} spread` : 'Total points';
    return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} over time for every book">${yt}${xl}${ctx}${mline}${sel}</svg>`;
  }
  function timelineBlock(m, d, rows) {
    const S = series(m, d, rows);
    if (!S.length) return '<p class="lb-empty">No line history saved for this game yet. It fills in as the books are read.</p>';
    if (state.book && !S.some((x) => x.key === state.book)) state.book = null;
    const chips = S.map((x) => `<button type="button" class="lb-chip" data-lb-b="${esc(x.key)}" aria-pressed="${x.key === state.book}">${esc(x.name)}</button>`).join('');
    const ranges = [[1, '24 h'], [3, '3 days'], [7, '7 days'], [0, 'All']].map(([v, l]) => `<button type="button" class="lb-tab" data-lb-r="${v}" aria-pressed="${state.range === v}">${l}</button>`).join('');
    const legend = `<div class="lb-legend"><span><svg width="18" height="10" aria-hidden="true"><line class="lb-tl-med" x1="1" x2="17" y1="5" y2="5"/></svg>Market median</span>${state.book ? `<span><svg width="18" height="10" aria-hidden="true"><line class="lb-tl-pick" x1="1" x2="17" y1="5" y2="5"/></svg>${esc(S.find((x) => x.key === state.book)?.name || '')}</span>` : ''}<span><svg width="18" height="10" aria-hidden="true"><line class="lb-tl-ctx" x1="1" x2="17" y1="5" y2="5"/></svg>Each book</span>${modelValue(m, d.model) != null ? '<span><svg width="14" height="14" aria-hidden="true"><line class="lb-model-key" x1="7" x2="7" y1="1" y2="13"/></svg>Model (mine)</span>' : ''}</div>`;
    return `<div class="lb-tlctl"><div class="lb-tabs" role="group" aria-label="Time range">${ranges}</div><div class="lb-chips" role="group" aria-label="Highlight a book">${chips}</div></div>${legend}` +
      `<div class="lb-chart">${timeline(m, d, rows, 720, 'lb-svg')}${timeline(m, d, rows, 360, 'lb-svg lb-svg-n')}${timeline(m, d, rows, 1200, 'lb-svg lb-svg-w')}</div>`;
  }

  function tiles(m, rows, home, away, model = null) {
    const med = (k) => median(rows.map((r) => axisValue(m, r[k])));
    const o = med('open'), n = med('now'), c = med('close');
    const fmt = (v) => (v == null ? '—' : m === 'ml' ? `${Math.round(v * 10) / 10}%` : m === 's' ? `${esc(home)} ${pts(Math.round(v * 2) / 2)}` : String(Math.round(v * 2) / 2));
    const movers = rows.map((r) => { const a = axisValue(m, r.open), b = axisValue(m, r.close) ?? axisValue(m, r.now); return Number.isFinite(a) && Number.isFinite(b) ? { r, d: b - a } : null; }).filter(Boolean).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const top = movers[0];
    const moveTxt = top && Math.abs(top.d) > 1e-9 ? `${esc(top.r.name)} <small>${esc(moveText(m, top.d, home, away))}</small>` : 'No moves';
    const t = (k, v, sub) => `<div class="lb-tile"><div class="lb-k">${k}</div><div class="lb-v">${v}</div>${sub ? `<div class="lb-s">${sub}</div>` : ''}</div>`;
    const mv = modelValue(m, model), cur = c ?? n;
    const gap = mv != null && cur != null ? (m === 's' ? `${Math.abs(Math.round((mv - cur) * 10) / 10)} pts from the market` : m === 't' ? `${Math.abs(Math.round((mv - cur) * 10) / 10)} pts ${mv > cur ? 'over' : 'under'} the market` : `${Math.abs(Math.round((mv - cur) * 10) / 10)} pts vs the market`) : 'an estimate, not a price';
    const modelTile = mv == null ? '' : `<div class="lb-tile lb-tile-model"><div class="lb-k">Model <span>mine</span></div><div class="lb-v">${esc(modelText(m, mv, home))}</div><div class="lb-s">${esc(gap)}</div></div>`;
    return `<div class="lb-tiles${modelTile ? ' has-model' : ''}">${t('Market opened', fmt(o), 'median of the books')}${t(c != null ? 'Market closed' : 'Market now', fmt(c ?? n), c != null ? 'last price before kickoff' : 'median of the books')}${modelTile}${t('Biggest mover', moveTxt, 'open to latest')}${t('Books', String(rows.length), '')}</div>`;
  }

  function table(m, rows, home, away) {
    const body = rows.map((r) => {
      const a = axisValue(m, r.open), b = axisValue(m, r.close) ?? axisValue(m, r.now);
      const d = Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
      const mv = d == null ? '' : Math.abs(d) < 1e-9 ? '—' : esc(moveText(m, d, home, away));
      return `<tr><th scope="row">${esc(r.name)}</th><td class="num">${label(m, r.open, home)}</td><td class="lb-when">${esc(when(r.open?.at))}</td><td class="num">${r.now ? label(m, r.now, home) : '—'}</td><td class="num">${r.close ? label(m, r.close, home) : '—'}</td><td class="num">${mv}</td></tr>`;
    }).join('');
    return `<div class="lb-tablewrap"><table class="lb-table"><thead><tr><th scope="col">Book</th><th scope="col">Opened</th><th scope="col">Posted</th><th scope="col">Now</th><th scope="col">Closed</th><th scope="col">Move</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function inner(id) {
    const d = store.get(id); if (!d) return '';
    const keys = Object.keys(d.markets).filter((k) => ['s', 't', 'ml'].includes(k) && d.markets[k]?.rows?.length);   // the board's own order: MLB/NHL lead with moneyline
    if (!keys.length) return '';
    const m = keys.includes(state.market) ? state.market : keys[0];
    const rows = d.markets[m].rows.slice().sort((a, b) => (axisValue(m, a.open) ?? Infinity) - (axisValue(m, b.open) ?? Infinity));
    const tabs = keys.map((k) => `<button type="button" class="lb-tab" data-lb-m="${k}" aria-pressed="${k === m}">${esc(d.markets[k].label)}</button>`).join('');
    const hasHist = !!(d.history && Object.keys(d.history).length);
    if (!hasHist) state.view = 'books';
    const views = hasHist ? `<div class="lb-tabs" role="group" aria-label="View"><button type="button" class="lb-tab" data-lb-v="books" aria-pressed="${state.view === 'books'}">By book</button><button type="button" class="lb-tab" data-lb-v="time" aria-pressed="${state.view === 'time'}">Over time</button></div>` : '';
    const legend = `<div class="lb-legend"><span><svg width="14" height="14" aria-hidden="true"><circle class="lb-open" cx="7" cy="7" r="5"/></svg>Opened</span><span><svg width="14" height="14" aria-hidden="true"><circle class="lb-now" cx="7" cy="7" r="5.5"/></svg>Now</span><span><svg width="14" height="14" aria-hidden="true"><rect class="lb-close" x="2" y="2" width="10" height="10" rx="1.5" transform="rotate(45 7 7)"/></svg>Closed (last price before kickoff)</span>${modelValue(m, d.model) != null ? '<span><svg width="14" height="14" aria-hidden="true"><line class="lb-model-key" x1="7" x2="7" y1="1" y2="13"/></svg>Model (mine)</span>' : ''}</div>`;
    return `<div class="lb-head"><div><h3 class="lb-title">Openers and closes <span>${rows.length} books</span></h3><p class="lb-sub">Where every book opened, when it posted, and where it is now or closed.</p></div>` +
      `<div class="lb-ctl">${views}<div class="lb-tabs" role="group" aria-label="Market">${tabs}</div><button type="button" class="lb-wide" data-lb-wide aria-pressed="${state.wide}">${state.wide ? 'Close' : 'Expand'}</button></div></div>` +
      `${tiles(m, rows, d.home, d.away, d.model)}${state.view === 'time' ? timelineBlock(m, d, rows) + table(m, rows, d.home, d.away) : `${legend}<div class="lb-chart">${chart(m, rows, d.home, d.away, 720, 120, 'lb-svg', d.model)}${chart(m, rows, d.home, d.away, 360, 78, 'lb-svg lb-svg-n', d.model)}${chart(m, rows, d.home, d.away, 1200, 150, 'lb-svg lb-svg-w', d.model)}</div>${table(m, rows, d.home, d.away)}`}`;
  }

  function html(id, data) {
    for (const k of Object.keys(data.markets || {})) for (const r of data.markets[k].rows || []) r.name = nameOf(r);
    store.set(id, data);
    const body = inner(id);
    return body ? `<section class="lb${state.wide ? ' is-wide' : ''}" data-lb="${esc(id)}">${body}</section>` : '';
  }
  function repaint(el) { const id = el.getAttribute('data-lb'); el.classList.toggle('is-wide', state.wide); el.innerHTML = inner(id); document.body.classList.toggle('lb-lock', state.wide); }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const t = e.target.closest && e.target.closest('[data-lb-m],[data-lb-wide],[data-lb-v],[data-lb-r],[data-lb-b]'); if (!t) return;
      const el = t.closest('[data-lb]'); if (!el) return;
      if (t.hasAttribute('data-lb-wide')) state.wide = !state.wide;
      else if (t.hasAttribute('data-lb-v')) state.view = t.getAttribute('data-lb-v');
      else if (t.hasAttribute('data-lb-r')) state.range = Number(t.getAttribute('data-lb-r'));
      else if (t.hasAttribute('data-lb-b')) { const b = t.getAttribute('data-lb-b'); state.book = state.book === b ? null : b; }
      else state.market = t.getAttribute('data-lb-m');
      repaint(el);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.wide) { state.wide = false; document.querySelectorAll('[data-lb]').forEach(repaint); } });
  }
  const api = { html, noVig, niceTicks, moveText, _state: state };
  root.LinesBoard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* SheetNav: a game sheet you can move around in (NFL and NCAAF game sheets; any sheet with a .gs-h header and three or
   more .sub-h section headings). A sheet runs thousands of pixels, so:
     - a sticky "Jump to" bar of chips, one per section (VAS, Model, Injuries, Movement, Numbers, Books, ...), plus
       "Collapse all" / "Expand all";
     - every section heading folds its section (tap, Enter or Space), and the choice is remembered per sport on this
       device (localStorage tb_sheetFold);
     - the long reference sections start folded the first time (injury report text, Injury Matrix, public money, key
       numbers, first half and team totals); jumping to a folded section opens it.
   It works on the DOM the sheet already renders, and re-applies itself when the sheet repaints. */
(function (root) {
  const KEY = 'tb_sheetFold';
  const SHORT = { 'VAS': 'VAS', 'Model read': 'Model', 'Injury Matrix': 'Matrix', 'Injury report': 'Injuries', 'Line movement': 'Movement',
    'The numbers': 'Numbers', 'Every book': 'Books', 'Where the money is': 'Money', 'Key numbers': 'Keys', 'First half & team totals': '1st half',
    'Your bets here': 'Your bets', 'Openers and closes': 'Openers', 'Opener read': 'Opener', 'Why the line moved': 'Why it moved' };
  const SHUT_FIRST = new Set(['Injury report', 'Injury Matrix', 'Where the money is', 'Key numbers', 'First half & team totals']);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const titleOf = (h) => (h.classList.contains('vas-head') ? 'VAS' : String((h.firstChild && h.firstChild.nodeType === 3 ? h.firstChild.textContent : h.textContent) || '').trim());
  const shortOf = (t) => SHORT[t] || (t.length > 14 ? t.slice(0, 13) + '…' : t);
  const isOpen = (saved, title) => (Object.prototype.hasOwnProperty.call(saved, title) ? saved[title] !== false : !SHUT_FIRST.has(title));
  const api = { SHORT, SHUT_FIRST, shortOf, isOpen };
  root.SheetNav = api;
  if (typeof module !== 'undefined' && module.exports) { module.exports.SheetNav = api; }
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;
  const sport = () => ((root.location && root.location.pathname.match(/^\/(nfl|ncaaf|mlb|nhl)\//)) || [])[1] || 'board';
  const readAll = () => { try { const v = JSON.parse(root.localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const saved = () => { const v = readAll()[sport()]; return v && typeof v === 'object' ? v : {}; };
  const save = (m) => { try { const all = readAll(); all[sport()] = m; root.localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage blocked: folds last this visit */ } };

  function heads(body) { return [...body.querySelectorAll('.vas-panel > .vas-head, .sub-h')].filter((h) => titleOf(h)); }
  function apply(body) {
    if (!body) return;
    const nav0 = body.querySelector(':scope > .tb-jump');
    const hs = body.querySelector('.gs-h') ? heads(body) : [];
    if (hs.length < 3) { if (nav0) nav0.remove(); return; }
    const m = saved(), seen = new Set(), chips = [];
    let anyOpen = false;
    for (const h of hs) {
      const title = titleOf(h), open = isOpen(m, title);
      if (open) anyOpen = true;
      if (!h.classList.contains('tb-fold-h')) { h.classList.add('tb-fold-h'); h.setAttribute('role', 'button'); h.tabIndex = 0; }
      if (h.getAttribute('aria-expanded') !== String(open)) h.setAttribute('aria-expanded', String(open));
      if (h.dataset.tbFold !== title) h.dataset.tbFold = title;
      for (let n = h.nextElementSibling; n && !n.matches('.sub-h'); n = n.nextElementSibling) if (n.classList.contains('tb-fold-x') === open) n.classList.toggle('tb-fold-x', !open);
      if (!seen.has(title)) { seen.add(title); chips.push(`<button type="button" class="tb-jump-c${open ? '' : ' is-shut'}" data-tb-jump="${esc(title)}">${esc(shortOf(title))}</button>`); }
    }
    const html = chips.join('') + `<button type="button" class="tb-jump-c tb-jump-all" data-tb-all="${anyOpen ? 'shut' : 'open'}">${anyOpen ? 'Collapse all' : 'Expand all'}</button>`;
    let nav = nav0;
    if (!nav) {
      nav = doc.createElement('nav'); nav.className = 'tb-jump'; nav.setAttribute('aria-label', 'Jump to a section');
      const meta = body.querySelector(':scope > .gs-meta') || body.querySelector(':scope > .gs-h');
      if (meta) meta.after(nav); else body.prepend(nav);
    }
    if (nav.innerHTML !== html) nav.innerHTML = html;
  }
  function set(title, open) { const m = saved(); m[title] = open; save(m); }
  function headFor(body, title) { return heads(body).find((h) => titleOf(h) === title) || null; }

  let body = null, queued = false;
  const later = () => { if (queued) return; queued = true; (root.requestAnimationFrame || setTimeout)(() => { queued = false; apply(body); }); };
  const mo = new root.MutationObserver(later);
  function attach() {
    const b = doc.getElementById('dlgBody');
    if (!b || b === body) return !!b;
    body = b; mo.observe(b, { childList: true, subtree: true }); later(); return true;
  }
  if (!attach()) doc.addEventListener('DOMContentLoaded', attach, { once: true });

  function toggle(h) {
    const title = titleOf(h);
    set(title, h.getAttribute('aria-expanded') !== 'true');
    apply(body);
  }
  doc.addEventListener('click', (e) => {
    if (!body || !e.target.closest) return;
    const j = e.target.closest('[data-tb-jump]');
    if (j && body.contains(j)) {
      const title = j.dataset.tbJump;
      if (!isOpen(saved(), title)) { set(title, true); apply(body); }
      const h = headFor(body, title);
      if (h) h.scrollIntoView({ behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    const all = e.target.closest('[data-tb-all]');
    if (all && body.contains(all)) {
      const open = all.dataset.tbAll === 'open', m = saved();
      for (const h of heads(body)) m[titleOf(h)] = open;
      save(m); apply(body); return;
    }
    const h = e.target.closest('.tb-fold-h');
    // controls inside a heading (a market switch, a link) keep working; the rest of the heading folds
    if (h && body.contains(h) && !e.target.closest('button, a, input, select, label, summary')) toggle(h);
  });
  doc.addEventListener('keydown', (e) => {
    const h = e.target && e.target.classList && e.target.classList.contains('tb-fold-h') ? e.target : null;
    if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(h); }
  });
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardFX, on all four boards:
   1. Frozen columns. When a wide board (NFL/NCAAF .bt, MLB .odds-bt, NHL .nb-table) runs past FREEZE_AT pixels, the
      columns right after Matchup (Model, Open, Market; on NHL Model, Market, Best) freeze beside it, so the model and
      the market stay in view while you scroll across the books. Offsets come from the live column widths (a column
      focus mode hides counts as zero), re-measured whenever the board repaints or the window resizes.
   2. Model flash. When the model's number for a game changes (a new read, a line the model now prices), that number
      flashes once. Changing market, day or week is not a change; neither is a number appearing for the first time. */
(function (root) {
  const FREEZE_AT = 3000, FROZEN = 3;   // columns 2..4
  const TABLES = '.bt, .odds-bt, .nb-table';
  const MODEL = '.bt .px.mdl, .odds-bt .odds-px.mdl, .nb-table .px.mdl, .mdl-b b';
  const isNum = (t) => (/\d/.test(t) || /\bPK\b/.test(t)) && !/^[—–-]+$/.test(t.trim());   // PK (a pick'em) is a number too
  const api = { FREEZE_AT, FROZEN, isNum };
  root.BoardFX = api;
  if (typeof module !== 'undefined' && module.exports) module.exports.BoardFX = api;
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;

  function freeze() {
    for (const t of doc.querySelectorAll(TABLES)) {
      const head = t.tHead && t.tHead.rows[0];
      if (!head) continue;
      const on = t.scrollWidth > FREEZE_AT && head.cells.length > FROZEN + 2;
      if (t.classList.contains('tb-freeze') !== on) t.classList.toggle('tb-freeze', on);
      if (!on) continue;
      let left = 0;
      for (let i = 0; i <= FROZEN; i++) {
        const c = head.cells[i];
        if (i > 0) { const v = `${Math.round(left)}px`; if (t.style.getPropertyValue(`--fz${i + 1}`) !== v) t.style.setProperty(`--fz${i + 1}`, v); }
        left += c ? c.getBoundingClientRect().width : 0;
      }
    }
  }

  const seen = new Map();
  let primed = false;
  function flash() {
    const now = new Map();
    for (const el of doc.querySelectorAll(MODEL)) {
      const row = el.closest('[data-open],[data-odds-open],[data-game-row],[data-game-id],tr');
      if (!row) continue;
      const id = row.getAttribute('data-open') || row.getAttribute('data-odds-open') || row.getAttribute('data-game-row') || row.getAttribute('data-game-id') || row.querySelector('[data-open],[data-odds-open],[data-game]')?.getAttribute('data-open') || row.querySelector('[data-odds-open]')?.getAttribute('data-odds-open') || row.querySelector('[data-game]')?.getAttribute('data-game');
      if (!id) continue;
      const tbl = el.closest('table'), card = el.closest('.brd,.odds-brd,.card');
      const ctx = tbl ? tbl.querySelector('th.mdl-th')?.title || '' : (card && card.firstElementChild ? card.firstElementChild.textContent : '') + (el.closest('[title]')?.title || '');
      const idx = [...row.querySelectorAll(MODEL)].indexOf(el);
      const key = `${location.pathname}|${tbl ? 't' : 'p'}|${ctx}|${id}|${idx}`, text = el.textContent.trim();
      now.set(key, text);
      const was = seen.get(key);
      if (primed && was !== undefined && was !== text && isNum(was) && isNum(text)) {
        el.classList.remove('mdl-flash'); void el.offsetWidth; el.classList.add('mdl-flash');
        setTimeout(() => el.classList.remove('mdl-flash'), 1600);
      }
    }
    for (const [k, v] of now) seen.set(k, v);
    if (seen.size > 4000) { for (const k of [...seen.keys()].slice(0, seen.size - 3000)) seen.delete(k); }
    primed = true;
  }

  let queued = false;
  const run = () => { queued = false; try { freeze(); } catch { /* layout only */ } try { flash(); } catch { /* cosmetic */ } };
  const later = () => { if (queued) return; queued = true; (root.requestAnimationFrame || setTimeout)(run); };
  const start = () => { new root.MutationObserver(later).observe(doc.body, { childList: true, subtree: true, characterData: true }); root.addEventListener('resize', later); later(); };
  if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardGrid, on all four boards (the owner's reference: a strip of games across the top, sortable columns, heat pills):
   1. Game strip. One chip per game (both logos, day and time) above the board; tap one to jump to that game, which
      flashes. Built from the board the page already drew, rebuilt only when the games change.
   2. Sort by gap. The Model column header sorts each table by how far the model sits from the market (largest first);
      tap again to go back to kickoff order. Remembered per sport on this device.
   3. Heat. The model's number is shaded by that gap, so the big disagreements stand out without reading every cell. */
(function (root) {
  const MINUS = /[−–]/g;
  const num = (t) => { const m = String(t || '').replace(MINUS, '-').match(/[+-]?\d+(?:\.\d+)?/); return m ? Number(m[0]) : (/\bPK\b/.test(t || '') ? 0 : null); };
  const prob = (a) => (a < 0 ? -a / (100 - a) : 100 / (100 + a));
  // gap between the model and the market in one side's cell; kind from the column's content
  function gap(modelText, marketText) {
    const a = num(modelText), b = num(marketText);
    if (a == null || b == null) return null;
    const isOdds = Math.abs(a) >= 100 && Math.abs(b) >= 100;
    return isOdds ? Math.abs(prob(a) - prob(b)) * 100 : Math.abs(a - b);
  }
  // heat level 0-3: points for spreads/totals (1.5 / 3 / 5), percentage points of win chance for moneylines (3 / 6 / 10)
  const heat = (g, isOdds) => (g == null ? 0 : isOdds ? (g >= 10 ? 3 : g >= 6 ? 2 : g >= 3 ? 1 : 0) : (g >= 5 ? 3 : g >= 3 ? 2 : g >= 1.5 ? 1 : 0));
  const api = { num, gap, heat };
  root.BoardGrid = api;
  if (typeof module !== 'undefined' && module.exports) module.exports.BoardGrid = api;
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;
  const HOST = '#boardBody, .odds-boards, #game-list';
  const TABLE = '.bt, .odds-bt, .nb-table';
  const idOf = (el) => el.getAttribute('data-open') || el.getAttribute('data-odds-open') || el.getAttribute('data-game-row');
  const sport = () => ((root.location && root.location.pathname.match(/^\/(nfl|ncaaf|mlb|nhl)\//)) || [])[1] || 'board';
  const SORT_KEY = 'tb_boardSort';
  const readSort = () => { try { return (JSON.parse(root.localStorage.getItem(SORT_KEY) || '{}') || {})[sport()] || 'time'; } catch { return 'time'; } };
  const saveSort = (v) => { try { const all = JSON.parse(root.localStorage.getItem(SORT_KEY) || '{}') || {}; all[sport()] = v; root.localStorage.setItem(SORT_KEY, JSON.stringify(all)); } catch { /* storage blocked */ } };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function colIndex(table, test) { const h = table.tHead && table.tHead.rows[0]; if (!h) return -1; return [...h.cells].findIndex(test); }
  function sideTexts(cell) {
    if (!cell) return [];
    const parts = [...cell.querySelectorAll('.px, .odds-px')];
    return (parts.length ? parts : [cell]).map((p) => (p.querySelector('.num') || p).firstChild ? (p.querySelector('.num') || p).textContent.trim().split(/\s+/)[0] : '');
  }
  function shade(table) {
    const mi = colIndex(table, (c) => c.classList.contains('mdl-th')), ki = colIndex(table, (c) => /^market$/i.test(c.textContent.trim()));
    if (mi < 0 || ki < 0) return;
    for (const tr of table.tBodies[0] ? table.tBodies[0].rows : []) {
      const mc = tr.cells[mi], kc = tr.cells[ki];
      const m = sideTexts(mc)[0], k = sideTexts(kc)[0];
      const g = gap(m, k), lvl = heat(g, Math.abs(num(m) || 0) >= 100);
      tr.dataset.gap = g == null ? '' : String(Math.round(g * 10) / 10);
      if (mc && mc.dataset.heat !== String(lvl)) mc.dataset.heat = String(lvl);
    }
  }
  // The gap order is taken once, when you sort (or when a game joins the board), then held: a price that moves
  // re-shades the model's number but never reshuffles the rows under you. Tap the header twice to re-sort.
  let frozen = null;   // Map game id -> rank
  function sortTable(table, mode) {
    const body = table.tBodies[0]; if (!body) return;
    const rows = [...body.rows];
    rows.forEach((r, i) => { if (r.dataset.ord == null) r.dataset.ord = String(i); });
    if (mode === 'gap') {
      const ids = rows.map((r) => r.getAttribute('data-open') || r.getAttribute('data-odds-open') || r.getAttribute('data-game-row'));
      if (!frozen || ids.some((id) => !frozen.has(id))) {
        const all = [...doc.querySelectorAll('tr[data-gap]')].map((r) => ({ id: r.getAttribute('data-open') || r.getAttribute('data-odds-open') || r.getAttribute('data-game-row'), g: Number(r.dataset.gap) || -1 }));
        frozen = new Map(all.sort((a, b) => b.g - a.g).map((x, i) => [x.id, i]));
      }
    } else frozen = null;
    const rank = (r) => frozen.get(r.getAttribute('data-open') || r.getAttribute('data-odds-open') || r.getAttribute('data-game-row')) ?? 1e6;
    const want = rows.slice().sort((a, b) => mode === 'gap' ? (rank(a) - rank(b)) || (a.dataset.ord - b.dataset.ord) : a.dataset.ord - b.dataset.ord);
    if (want.some((r, i) => r !== rows[i])) for (const r of want) body.appendChild(r);
    const th = table.tHead && [...table.tHead.rows[0].cells].find((c) => c.classList.contains('mdl-th'));
    if (th) {
      if (!th.hasAttribute('data-tb-sort')) { th.setAttribute('data-tb-sort', ''); th.tabIndex = 0; th.setAttribute('role', 'button'); }
      const label = mode === 'gap' ? 'Sorted by the model’s gap to the market. Tap for kickoff order.' : 'Sort by the model’s gap to the market';
      if (th.getAttribute('aria-sort') !== (mode === 'gap' ? 'descending' : 'none')) th.setAttribute('aria-sort', mode === 'gap' ? 'descending' : 'none');
      if (th.getAttribute('aria-label') !== label) th.setAttribute('aria-label', label);
      th.classList.toggle('is-sorted', mode === 'gap');
    }
  }

  function chips(host) {
    const seen = new Map();
    for (const el of host.querySelectorAll('tr[data-open], tr[data-odds-open], tr[data-game-row], .br[data-open], .nb-card[data-game-id], .odds-br[data-odds-open]')) {
      const id = idOf(el) || el.getAttribute('data-game-id'); if (!id || seen.has(id)) continue;
      const imgs = [...el.querySelectorAll('img')].filter((i) => !i.classList.contains('lg-d')).slice(0, 2).map((i) => i.getAttribute('src'));
      const b = el.querySelector('.meta b, .odds-bt-st b, .nb-st b');
      // phone cards: the time is one of the footer's own bits (a node whose whole text is a time, Final or Live)
      const TIME = /^(\d{1,2}:\d{2}\s?[AP]M|Final.*|Time TBA|Q\d.*|Half.*|Top \d.*|Bot \d.*|P\d.*|Live)$/i;
      const bit = [...el.querySelectorAll('span, b, small')].find((x) => !x.children.length && TIME.test(x.textContent.replace(/\s+/g, ' ').trim()));
      const time = (b || bit) ? (b || bit).textContent.replace(/\s+/g, ' ').trim() : '';
      let day = '', p = el.closest('.bt-wrap, .odds-btwrap, .nb-wrap, .card, .odds-brd, table') || el;
      for (let s = p.previousElementSibling; s; s = s.previousElementSibling) { const h = s.matches('.win-h, .odds-grp, .nb-grp') ? s : null; if (h) { day = (h.querySelector('h2, h3') || h).textContent.trim().split(/[\s,·]+/)[0]; break; } }
      const live = !!el.querySelector('.hot, .dot, .nb-live, .odds-br-live');
      seen.set(id, { id, imgs, time, day, live });
    }
    return [...seen.values()];
  }
  function strip(host) {
    const list = chips(host);
    let bar = host.querySelector(':scope > .tb-strip');
    if (list.length < 2) { if (bar) bar.remove(); return; }
    const sig = list.map((c) => `${c.id}|${c.time}|${c.live}`).join(',');
    if (bar && bar.dataset.sig === sig) return;
    const html = list.map((c) => `<button type="button" class="tb-chip${c.live ? ' is-live' : ''}" data-tb-go="${esc(c.id)}"><span class="tb-lg">${c.imgs.map((s) => `<img src="${esc(s)}" alt="" loading="lazy">`).join('')}</span><span class="tb-tt"><small>${esc(c.live ? 'Live' : c.day)}</small>${esc(c.live ? '' : c.time)}</span></button>`).join('');
    if (!bar) { bar = doc.createElement('nav'); bar.className = 'tb-strip'; bar.setAttribute('aria-label', 'Jump to a game'); host.prepend(bar); }
    bar.dataset.sig = sig; bar.innerHTML = html;
  }
  let hl = null;   // the game just jumped to: its highlight survives a board repaint for a moment
  const rowsFor = (id) => [...doc.querySelectorAll(`[data-open="${CSS.escape(id)}"], [data-odds-open="${CSS.escape(id)}"], [data-game-row="${CSS.escape(id)}"], [data-game-id="${CSS.escape(id)}"]`)]
    .filter((el) => el.matches('tr, .br, .nb-card, .odds-br') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  function apply() {
    if (hl && Date.now() < hl.until) for (const el of rowsFor(hl.id)) el.classList.add('tb-hl'); else hl = null;
    const mode = readSort();
    for (const t of doc.querySelectorAll(TABLE)) { shade(t); sortTable(t, mode); }
    for (const h of doc.querySelectorAll(HOST)) strip(h);
  }
  let queued = false, busy = false;
  const later = () => { if (queued || busy) return; queued = true; (root.requestAnimationFrame || setTimeout)(() => { queued = false; busy = true; try { apply(); } catch { /* display only */ } finally { setTimeout(() => { busy = false; }, 0); } }); };
  const start = () => { new root.MutationObserver(later).observe(doc.body, { childList: true, subtree: true }); later(); };
  if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });

  function jump(id) {
    const el = rowsFor(id)[0]; if (!el) return;
    hl = { id, until: Date.now() + 1800 };
    el.scrollIntoView({ behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('tb-hl'); void el.offsetWidth; el.classList.add('tb-hl');
    setTimeout(() => { hl = null; for (const x of doc.querySelectorAll('.tb-hl')) x.classList.remove('tb-hl'); }, 1900);
  }
  doc.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('[data-tb-go]');
    if (g) { e.preventDefault(); e.stopPropagation(); jump(g.getAttribute('data-tb-go')); return; }
    const th = e.target.closest && e.target.closest('th[data-tb-sort]');
    if (th) { e.preventDefault(); saveSort(readSort() === 'gap' ? 'time' : 'gap'); apply(); }
  }, true);
  doc.addEventListener('keydown', (e) => { const th = e.target && e.target.closest && e.target.closest('th[data-tb-sort]'); if (th && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); saveSort(readSort() === 'gap' ? 'time' : 'gap'); apply(); } });
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardSteady, on all four boards: when prices update, the board stays where you left it.
   The boards redraw their tables on every price change. That used to throw each table's sideways scroll back to the
   first book and could shift rows under you. This keeps, across every redraw:
     - each wide table's sideways scroll (by its place on the page),
     - the game at the top of your screen, at the same height (the page scrolls to follow it if rows above changed),
   and the stylesheet drops the price "pop" (a scale-up) and reserves room for a price's status line, so a price that
   changes, or turns Aging, no longer changes the row's height. The flash of colour on a changed price stays. */
(function (root) {
  if (!root.document || !root.MutationObserver) return;
  const doc = root.document;
  const WRAPS = '.bt-wrap, .odds-btwrap, .nb-wrap';
  const ROWS = 'tr[data-open], tr[data-odds-open], tr[data-game-row], .br[data-open], .nb-card[data-game-id], .odds-br[data-odds-open]';
  const key = (el) => el.getAttribute('data-open') || el.getAttribute('data-odds-open') || el.getAttribute('data-game-row') || el.getAttribute('data-game-id');
  let lefts = [], anchor = null, restoring = false;
  const visible = (el) => el.getClientRects().length > 0;
  function remember() {
    lefts = [...doc.querySelectorAll(WRAPS)].map((w) => (visible(w) ? w.scrollLeft : 0));
    anchor = null;
    const band = 96;   // below the sticky headers
    for (const el of doc.querySelectorAll(ROWS)) {
      if (!visible(el)) continue;
      const t = el.getBoundingClientRect().top;
      if (t >= band) { anchor = { id: key(el), kind: el.tagName, top: t }; break; }
    }
  }
  function restore() {
    restoring = true;
    try {
      const ws = [...doc.querySelectorAll(WRAPS)];
      ws.forEach((w, i) => { const want = lefts[i] || 0; if (want && visible(w) && Math.abs(w.scrollLeft - want) > 1) w.scrollLeft = want; });
      if (anchor && !doc.querySelector('dialog[open]')) {
        const el = [...doc.querySelectorAll(ROWS)].find((x) => key(x) === anchor.id && x.tagName === anchor.kind && visible(x));
        if (el) { const d = el.getBoundingClientRect().top - anchor.top; if (Math.abs(d) >= 1) root.scrollBy(0, d); }
      }
    } finally { restoring = false; remember(); }
  }
  // restore in the observer callback: it runs after the redraw and before the browser paints, so nothing visibly jumps
  const mo = new root.MutationObserver((list) => { if (list.some((m) => m.type === 'childList' && [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.(WRAPS + ',' + ROWS) || n.querySelector?.(WRAPS + ',' + ROWS))))) restore(); });
  const start = () => { mo.observe(doc.body, { childList: true, subtree: true }); remember(); };
  if (doc.body) start(); else doc.addEventListener('DOMContentLoaded', start, { once: true });
  doc.addEventListener('scroll', () => { if (!restoring) remember(); }, { capture: true, passive: true });
  root.addEventListener('resize', remember);
})(typeof window !== 'undefined' ? window : globalThis);

/* BoardMorph: update a board in place instead of replacing it.
   BoardMorph(el, html) makes el's content match html by patching what changed: a price's text and class, a new row,
   a removed game. Everything that did not change stays the same DOM node, so there is no redraw at all: sideways and
   page scroll, focus, an open menu, a running flash and a hover all survive a price update. Rows and columns are
   matched by their game or book key (data-open, data-odds-open, data-game-row, data-bk, id), so a sorted or moved
   column still lines up. What the page's own helpers add (the game strip, heat, sort order, frozen columns, flashes)
   is kept, not undone. */
(function (root) {
  const KEEP_EL = (n) => n.nodeType === 1 && (n.classList.contains('tb-strip') || n.hasAttribute('data-keep'));
  const KEEP_ATTR = /^(data-(tb|heat|gap|ord|keep)|aria-sort|aria-expanded|tabindex|role)/;
  const KEEP_CLASS = /^(tb-|mdl-flash|is-sorted|is-shut)/;
  const keyOf = (n) => (n.nodeType !== 1 ? null : n.getAttribute('data-open') || n.getAttribute('data-odds-open') || n.getAttribute('data-game-row') || n.getAttribute('data-bk') || n.getAttribute('data-game-id') || (n.id || null));
  function syncAttrs(a, b) {
    for (const { name } of [...a.attributes]) {
      if (b.hasAttribute(name)) continue;
      if (KEEP_ATTR.test(name) || (name === 'style' && /--fz\d/.test(a.getAttribute('style') || ''))) continue;
      a.removeAttribute(name);
    }
    for (const { name, value } of [...b.attributes]) {
      const cur = a.getAttribute(name);
      if (cur === value) continue;
      if (name === 'class') {
        const kept = (cur || '').split(/\s+/).filter((c) => KEEP_CLASS.test(c));
        const next = [...new Set([...value.split(/\s+/).filter(Boolean), ...kept])].join(' ');
        if (next !== cur) a.setAttribute('class', next);
        continue;
      }
      // a running flash: only its catch-up delay changed, so leave it alone rather than nudge the animation
      if (name === 'style' && /^animation-delay:-\d+ms;?$/.test(value) && /^animation-delay:-\d+ms;?$/.test(cur || '')) continue;
      if (name === 'value' && a === a.ownerDocument.activeElement) continue;
      a.setAttribute(name, value);
    }
  }
  function syncChildren(a, b) {
    const olds = [...a.childNodes].filter((n) => !KEEP_EL(n)), news = [...b.childNodes];
    const byKey = new Map();
    for (const n of olds) { const k = keyOf(n); if (k != null && !byKey.has(`${n.nodeName}|${k}`)) byKey.set(`${n.nodeName}|${k}`, n); }
    const used = new Set(), out = [];
    const loose = olds.filter((n) => keyOf(n) == null);   // unkeyed nodes line up in order, by kind
    let ui = 0;
    for (const nb of news) {
      const k = keyOf(nb);
      let na = null;
      if (k != null) { na = byKey.get(`${nb.nodeName}|${k}`) || null; if (na && used.has(na)) na = null; }
      else { const c = loose[ui]; if (c && c.nodeName === nb.nodeName) { na = c; ui++; } }
      if (na) { used.add(na); patch(na, nb); out.push(na); } else out.push(nb);
    }
    for (const n of olds) if (!used.has(n)) n.remove();
    // place in order, moving only what is out of place (keeps kept elements such as the game strip where they are)
    let ref = a.firstChild;
    while (ref && KEEP_EL(ref)) ref = ref.nextSibling;
    for (const n of out) {
      if (n === ref) { ref = ref.nextSibling; while (ref && KEEP_EL(ref)) ref = ref.nextSibling; continue; }
      a.insertBefore(n, ref);
    }
  }
  function patch(a, b) {
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
    syncAttrs(a, b);
    if (a.nodeName === 'TEXTAREA' || (a.nodeName === 'DETAILS' && a.open !== b.hasAttribute('open') && a.hasAttribute('data-user'))) return;
    syncChildren(a, b);
  }
  function morph(el, html) {
    if (!el) return;
    const tpl = el.ownerDocument.createElement('template');
    tpl.innerHTML = html;
    if (!el.firstChild) { el.append(tpl.content); return; }
    syncChildren(el, tpl.content);
  }
  root.BoardMorph = morph;
  if (typeof module !== 'undefined' && module.exports) module.exports.BoardMorph = morph;
})(typeof window !== 'undefined' ? window : globalThis);

;
/* js/core.js */
'use strict';
/* Bing Bong Live — core: state, baseball helpers, geometry. Classic scripts share these top-level names. */

// ------------------------------------------------------------ utils
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const store = {
  get(k, d) {
    try {
      let v = localStorage.getItem(`bbl.${k}`);
      if (v == null) v = localStorage.getItem(`moonshot.${k}`); // carry settings over from the old name
      return v == null ? d : JSON.parse(v);
    } catch { return d; }
  },
  set(k, v) { try { localStorage.setItem(`bbl.${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ------------------------------------------------------------ constants
const TC = {
  108: '#BA0021', 109: '#A71930', 110: '#DF4601', 111: '#BD3039', 112: '#0E3386', 113: '#C6011F', 114: '#00385D',
  115: '#333366', 116: '#0C2340', 117: '#EB6E1F', 118: '#004687', 119: '#005A9C', 120: '#AB0003', 121: '#002D72',
  133: '#003831', 134: '#FDB827', 135: '#2F241D', 136: '#005C5C', 137: '#FD5A1E', 138: '#C41E3A', 139: '#092C5C',
  140: '#003278', 141: '#134A8E', 142: '#002B5C', 143: '#E81828', 144: '#CE1141', 145: '#27251F', 146: '#00A3E0',
  147: '#0C2340', 158: '#12284B',
};
const HEAD = (id, w = 240) => `https://img.mlbstatic.com/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_${w},q_auto:best/v1/people/${id}/headshot/67/current`;
const LOGO = (id) => `https://www.mlbstatic.com/team-logos/${id}.svg`;
const LOGO_DARK = (id) => `https://www.mlbstatic.com/team-logos/team-cap-on-dark/${id}.svg`;
const face = (id, size, alt = '', attrs = '') => `<img class="face" src="${HEAD(id, size >= 60 ? 360 : 240)}" width="${size}" height="${size}" style="width:${size}px;height:${size}px" alt="${esc(alt)}" loading="lazy" ${attrs}>`;
// Two versions; CSS shows the one that reads on the current theme (navy logos vanish on black otherwise).
const logo = (id, cls = 'logo', alt = '') => `<img class="${cls} lg-l" src="${LOGO(id)}" alt="${esc(alt)}" loading="lazy"><img class="${cls} lg-d" src="${LOGO_DARK(id)}" alt="${esc(alt)}" loading="lazy">`;
const isOff = (g) => /postponed|cancel/i.test(g?.detail || '') || (g?.state === 'Final' && g?.away?.score == null);
const ICON = {
  play: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 2.8v10.4c0 .6.7 1 1.2.7l8.3-5.2c.5-.3.5-1.1 0-1.4L5.7 2.1c-.5-.3-1.2.1-1.2.7z"/></svg>',
  muted: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" fill="currentColor"/><path d="M11 6l3.5 4M14.5 6L11 10"/></svg>',
  sound: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" fill="currentColor"/><path d="M10.8 5.6a3.4 3.4 0 0 1 0 4.8M12.8 3.8a6 6 0 0 1 0 8.4"/></svg>',
  chev: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5L8 6l-3.5 3.5"/></svg>',
  down: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5"/></svg>',
  share: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10V2.5M5 5.2L8 2.3l3 2.9M4 8H3.5v5.5h9V8H12"/></svg>',
  bell: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.4L3 10.8h10l-1.2-2.4V6A3.8 3.8 0 0 0 8 2.2z"/><path d="M6.5 12.8a1.6 1.6 0 0 0 3 0"/></svg>',
  bellOn: '<svg viewBox="0 0 16 16" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.4L3 10.8h10l-1.2-2.4V6A3.8 3.8 0 0 0 8 2.2z"/><path d="M6.5 12.8a1.6 1.6 0 0 0 3 0" fill="none"/></svg>',
  auto: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/></svg>',
  sun: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>',
  moon: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13.4 10.2A5.8 5.8 0 0 1 5.8 2.6a5.8 5.8 0 1 0 7.6 7.6z"/></svg>',
  star: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.9l1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4L2.2 6.2l4-.6z"/></svg>',
  starOn: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.9l1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4L2.2 6.2l4-.6z"/></svg>',
};

// ------------------------------------------------------------ state
function normFollow(f) {
  return { players: [...new Set((f?.players || []).map(Number))], teams: [...new Set((f?.teams || []).map(Number))], names: f?.names || {} };
}
const S = {
  date: null, today: null, isToday: true, loading: null,
  games: new Map(), events: new Map(), pending: new Map(), atbats: new Map(), pitches: [], swings: [],
  tab: 'live', seg: store.get('seg', 'tonight'), sort: 'new', kind: 'all',
  follow: normFollow(store.get('follow', {})), followData: null, teamsList: null,
  alerts: store.get('alerts', 'off'), theme: store.get('theme', 'auto'), muted: true,
  offset: 0, feedAt: 0, liveCount: 0, connected: false, lastMsg: Date.now(), feedMs: 2000,
  leaders: null, leadersAt: 0, fresh: new Set(), alerted: new Set(), unseen: 0,
  gameOpen: null, gameData: null, dlgKind: null,
  me: { role: 'owner', name: '', named: true, owner: '', shared: false },  // who you are on this board (server sets it)
  recap: null, // the last day with home runs, shown on today's page before the first one lands
};
const serverNow = () => Date.now() + S.offset;

// ------------------------------------------------------------ baseball helpers
const game = (pk) => S.games.get(pk);
const byTime = (a, b) => (Date.parse(b.t || 0) || b.seenAt || 0) - (Date.parse(a.t || 0) || a.seenAt || 0);
const homers = () => [...S.events.values()].filter((e) => e.isHR).sort(byTime);
const sprayAngle = (e) => (e.cx == null || e.cy == null ? null : (Math.atan2(e.cx - 125.42, 198.27 - e.cy) * 180) / Math.PI);
const direction = (a) => (a == null ? null : a < -30 ? 'left field' : a < -12 ? 'left-center' : a <= 12 ? 'center field' : a <= 30 ? 'right-center' : 'right field');
const halfWord = (h) => (/^t/i.test(h || '') ? 'Top' : /^b/i.test(h || '') ? 'Bot' : /^m/i.test(h || '') ? 'Mid' : /^e/i.test(h || '') ? 'End' : '');
const inningLabel = (x) => (x?.inning ? `${halfWord(x.half)} ${x.inning}` : '');
const timeLabel = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
function ago(iso) {
  if (!iso) return '';
  const m = Math.round((serverNow() - Date.parse(iso)) / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  if (m < 360) return `${Math.floor(m / 60)} hr ago`;
  return timeLabel(iso);
}
// Seconds from bat-on-ball to this app knowing about it.
function spotted(e) {
  const base = Date.parse(e.contact || e.t || '');
  if (!e.live || !base || !e.seenAt) return null;
  const s = Math.round((e.seenAt - base) / 1000);
  return s >= 0 && s <= 300 ? s : null;
}
const HIT = { single: 'Single', double: 'Double', triple: 'Triple', home_run: 'Home run' };
function hrKind(e) {
  if (e.inside) return 'Inside-the-park HR';
  if (e.grandSlam || e.rbi === 4) return 'Grand slam';
  return e.rbi > 1 ? `${e.rbi}-run homer` : 'Solo homer';
}
const kindShort = (e) => (e.grandSlam || e.rbi === 4 ? 'Slam' : e.rbi > 1 ? `${e.rbi}-run` : 'Solo');
const kindLabel = (e) => (e.isHR ? hrKind(e) : HIT[e.kind] || e.label);
function scoreStory(e) {
  const top = e.half === 'top';
  const my = top ? e.score?.away : e.score?.home;
  const th = top ? e.score?.home : e.score?.away;
  if (my == null || th == null) return '';
  const before = my - (e.rbi || 0);
  if (e.walkoff) return `Walk-off, wins it ${my}–${th}`;
  if (my > th && before <= th && e.rbi) return before === th ? `Breaks the tie, ${my}–${th}` : `Takes the lead, ${my}–${th}`;
  if (my === th && before < th && e.rbi) return `Ties it ${my}–${th}`;
  if (my > th) return `${e.team.abbr} leads ${my}–${th}`;
  if (my < th) return `${e.team.abbr} trails ${my}–${th}`;
  return `Tied ${my}–${th}`;
}
function persona(e) {
  if (!e?.isHR) return null;
  if (e.inside) return 'Inside-the-park';
  if (e.dist >= 450) return 'Tape-measure shot';
  if (e.la != null && e.la >= 36) return 'Moonshot';
  if (e.la != null && e.la <= 22 && e.ev >= 103) return 'Line-drive laser';
  if (e.parks != null && e.parks <= 8) return 'Wall-scraper';
  if (e.parks === 30) return 'No-doubter';
  if (e.ev >= 110) return 'Scorcher';
  return null;
}
const fields = (d) => `${f1(d / 300)} football fields`;
const highway = (ev) => `${f1(ev / 70)}× highway speed`;
const pitchWord = (p) => (p?.type || p?.name || 'pitch').replace(/^Four-Seam Fastball$/i, 'four-seamer').replace(/^Two-Seam Fastball$/i, 'two-seamer').toLowerCase();
const lastPitch = (p) => (p ? `${p.mph ? `${p.mph} mph ` : ''}${pitchWord(p)}, ${(p.call || '').replace(/ \(Blocked\)/, '').toLowerCase()}.` : 'No pitches yet.');
function plainLine(e) {
  if (e.isHR) {
    const s = [];
    if (e.dist) s.push(`${e.dist} feet is about ${fields(e.dist)}`);
    if (e.parks != null) s.push(e.parks === 30 ? 'it would have left every ballpark in the majors' : `it would have cleared the wall in ${e.parks} of 30 ballparks`);
    return s.length ? `${s.join(', and ')}.` : '';
  }
  if (!e.isHit && e.parks >= 1) return `Caught, but it would have been a home run in ${e.parks} of 30 ballparks.`;
  const dir = e.traj !== 'ground_ball' ? direction(sprayAngle(e)) : null;
  const traj = { fly_ball: 'fly ball', line_drive: 'line drive', ground_ball: 'grounder', popup: 'pop-up' }[e.traj] || 'ball';
  const s = [];
  if (e.ev) s.push(`A ${e.ev} mph ${traj}${dir ? ` to ${dir}` : ''}.`);
  if (e.xba != null) s.push(`Contact like this falls for a hit ${Math.round(e.xba * 100)}% of the time.`);
  return s.join(' ');
}

// What's at stake in the at-bat right now.
function story(ab) {
  if (!ab) return '';
  if (ab.result) return (ab.result.desc || ab.result.event || '').replace('Pitching Change:', 'Pitching change:');
  const b = ab.bases || {};
  const on = ['first', 'second', 'third'].filter((k) => b[k]).length;
  const risp = !!(b.second || b.third);
  const top = ab.half === 'top';
  const my = (top ? ab.score?.away : ab.score?.home) ?? 0;
  const th = (top ? ab.score?.home : ab.score?.away) ?? 0;
  const diff = my - th;
  const two = ab.outs === 2;
  const out = [];
  if (on === 3) out.push(two ? 'Bases loaded, two outs.' : 'Bases loaded.');
  else if (risp) out.push(`${on === 2 ? 'Two on' : 'Runner in scoring position'}${two ? ', two outs' : ''}.`);
  else if (on === 1) out.push(two ? 'Runner on first, two outs.' : 'Runner on first.');
  if (diff < 0 && on + 1 === -diff) out.push('The tying run is at the plate.');
  else if (diff < 0 && on + 1 > -diff) out.push('The go-ahead run is at the plate.');
  else if (diff === 0) out.push(ab.inning >= 7 ? 'Late and tied.' : 'Tie game.');
  const cw = {
    '3-2': 'Full count: the next pitch decides it.', '3-0': 'The pitcher has to throw a strike.', '0-2': 'The pitcher is in control.',
    '1-2': 'Two strikes: the batter is fighting to stay alive.', '2-2': 'Two strikes: the batter is fighting to stay alive.',
    '2-0': "Hitter's count.", '3-1': "Hitter's count.", '0-0': 'New at-bat.',
  }[`${ab.balls}-${Math.min(ab.strikes, 2)}`];
  if (cw) out.push(cw);
  return out.slice(0, 3).join(' ');
}

// ------------------------------------------------------------ geometry
const PLATE = 0.708; // half the plate's width, in feet
function zoneSVG(pitches = [], big = false) {
  const shown = pitches.filter((p) => p.px != null && p.pz != null);
  const tops = pitches.map((p) => p.top).filter(Boolean), bots = pitches.map((p) => p.bot).filter(Boolean);
  const top = tops.length ? tops.reduce((a, b) => a + b) / tops.length : 3.4;
  const bot = bots.length ? bots.reduce((a, b) => a + b) / bots.length : 1.6;
  const X = (x) => (clamp(x, -1.75, 1.75) + 1.9).toFixed(3);
  const Y = (z) => (4.8 - clamp(z, 0.3, 4.7)).toFixed(3);
  const w = (2 * PLATE).toFixed(3);
  const grid = big ? [1, 2].map((i) => {
    const x = -PLATE + (i * 2 * PLATE) / 3, z = bot + (i * (top - bot)) / 3;
    return `<line x1="${X(x)}" x2="${X(x)}" y1="${Y(top)}" y2="${Y(bot)}"/><line x1="${X(-PLATE)}" x2="${X(PLATE)}" y1="${Y(z)}" y2="${Y(z)}"/>`;
  }).join('') : '';
  const r = big ? 0.19 : 0.15;
  const dots = shown.map((p, i) => `<g class="pd k${p.k || 'B'}${i === shown.length - 1 ? ' last' : ''}"><circle cx="${X(p.px)}" cy="${Y(p.pz)}" r="${r}"/>${big ? `<text x="${X(p.px)}" y="${(+Y(p.pz) + 0.012).toFixed(3)}">${p.n}</text>` : ''}</g>`).join('');
  return `<svg class="zone ${big ? 'big' : 'mini'}" viewBox="0 0 3.8 4.6" role="img" aria-label="Strike zone, catcher's view, ${shown.length} pitch${shown.length === 1 ? '' : 'es'}">
    <rect class="zbox" x="${X(-PLATE)}" y="${Y(top)}" width="${w}" height="${(top - bot).toFixed(3)}" rx=".04"/>
    <g class="zgrid">${grid}</g>
    <path class="plate" d="M${X(-PLATE)},4.4 h${w} v0.07 l-${PLATE.toFixed(3)},0.1 l-${PLATE.toFixed(3)},-0.1 z"/>
    ${dots}</svg>`;
}
function diamond(b = {}) {
  const r = (x, y, on) => `<rect class="${on ? 'on' : ''}" x="${x - 6}" y="${y - 6}" width="12" height="12" rx="2" transform="rotate(45 ${x} ${y})"/>`;
  const on = ['first', 'second', 'third'].filter((k) => b?.[k]);
  return `<svg class="dia" viewBox="0 0 46 38" role="img" aria-label="${on.length ? `Runner on ${on.join(' and ')}` : 'Bases empty'}">${r(23, 10, b?.second)}${r(36, 23, b?.first)}${r(10, 23, b?.third)}</svg>`;
}
function lights(ab) {
  const row = (n, max) => Array.from({ length: max }, (_, i) => `<i class="${n > i ? 'on' : ''}"></i>`).join('');
  return `<div class="lights" role="img" aria-label="${ab.balls} balls, ${Math.min(ab.strikes, 2)} strikes, ${ab.outs} outs"><b>B</b><span>${row(ab.balls, 3)}</span><b>S</b><span>${row(Math.min(ab.strikes, 2), 2)}</span><b>O</b><span>${row(ab.outs, 3)}</span></div>`;
}
// Small top-down field with the flight path to the landing spot.
function miniField(e) {
  if (e.cx == null || !e.dist) return '';
  const s = 0.3, P = { x: 100, y: 150 };
  const R = 385 * s, k = Math.SQRT1_2;
  const lp = [P.x - R * k, P.y - R * k], rp = [P.x + R * k, P.y - R * k];
  const b = 90 * s;
  const a = clamp(sprayAngle(e) ?? 0, -44, 44) * (Math.PI / 180);
  const d = Math.min(e.dist || 0, 470) * s;
  const L = [P.x + Math.sin(a) * d, P.y - Math.cos(a) * d];
  return `<svg class="field" viewBox="0 0 200 160" role="img" aria-label="Landing spot, ${e.dist} feet${direction(sprayAngle(e)) ? ` to ${direction(sprayAngle(e))}` : ''}">
    <path class="grass" d="M${P.x},${P.y} L${lp[0].toFixed(1)},${lp[1].toFixed(1)} A${R} ${R} 0 0 1 ${rp[0].toFixed(1)},${rp[1].toFixed(1)} Z"/>
    <path class="fl" d="M${P.x},${P.y} L${(P.x + b * k).toFixed(1)},${(P.y - b * k).toFixed(1)} L${P.x},${(P.y - 2 * b * k).toFixed(1)} L${(P.x - b * k).toFixed(1)},${(P.y - b * k).toFixed(1)} Z"/>
    <path class="path" d="M${P.x},${P.y} Q${((P.x + L[0]) / 2).toFixed(1)},${(Math.min(P.y, L[1]) - 34).toFixed(1)} ${L[0].toFixed(1)},${L[1].toFixed(1)}"/>
    <circle class="landring" cx="${L[0].toFixed(1)}" cy="${L[1].toFixed(1)}" r="8"/>
    <circle class="land" cx="${L[0].toFixed(1)}" cy="${L[1].toFixed(1)}" r="4"/>
  </svg>`;
}
// Park wall from its published distances (lines, gaps, center), as a smooth function of spray angle.
function wallFn(f) {
  f = f || {};
  const C = f.center || 400, LL = f.leftLine || 330, RL = f.rightLine || 330;
  const pts = [[-45, LL]];
  if (f.left) pts.push([-31, f.left]);
  pts.push([-20, f.leftCenter || Math.round((LL + C) / 2 + 10)], [0, C], [20, f.rightCenter || Math.round((RL + C) / 2 + 10)]);
  if (f.right) pts.push([31, f.right]);
  pts.push([45, RL]);
  const n = pts.length;
  return (a) => {
    a = clamp(a, -45, 45);
    let i = 0;
    while (i < n - 2 && a > pts[i + 1][0]) i++;
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const [x0, y0] = pts[i - 1] || pts[i], [x3, y3] = pts[i + 2] || pts[i + 1];
    const h = x2 - x1, t = (a - x1) / h, t2 = t * t, t3 = t2 * t;
    const m1 = ((y2 - y0) / (x2 - x0)) * h, m2 = ((y3 - y1) / (x3 - x1)) * h;
    return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * y2 + (t3 - t2) * m2;
  };
}
// Point-mass flight with drag, calibrated so it lands at the measured distance.
function simulate(ev, la, dist) {
  const v0 = ev * 1.46667, th = (la * Math.PI) / 180, g = 32.174, dt = 0.01;
  const run = (k, rec) => {
    let x = 0, y = 3, vx = v0 * Math.cos(th), vy = v0 * Math.sin(th), t = 0, apex = 3, ax = 0, step = 0;
    const path = rec ? [[0, 3]] : null;
    while (y > 0 && t < 14) {
      const v = Math.hypot(vx, vy);
      vx += -k * v * vx * dt; vy += (-g - k * v * vy) * dt;
      x += vx * dt; y += vy * dt; t += dt;
      if (y > apex) { apex = y; ax = x; }
      if (rec && ++step % 4 === 0) path.push([x, Math.max(0, y)]);
    }
    if (rec) path.push([x, 0]);
    return { x, t, apex, ax, path };
  };
  if (run(0).x <= dist) return run(0, true);
  let lo = 0, hi = 0.02;
  for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2; if (run(m).x > dist) lo = m; else hi = m; }
  return run((lo + hi) / 2, true);
}
function flightSVG(e, wallAt, W = 640) {
  if (!e.ev || e.la == null || !e.dist || e.la <= 5) return '';
  const sim = simulate(e.ev, e.la, e.dist);
  const xMax = Math.max(e.dist, wallAt || 0) + (W < 500 ? 110 : 70), s = (W - 20) / xMax;
  const yTop = Math.max(sim.apex * 1.2 + 16, 50), H = Math.round(yTop * s + 22);
  const X = (x) => (10 + x * s).toFixed(1), Y = (y) => (yTop * s - y * s + 4).toFixed(1);
  const d = sim.path.map((p, i) => `${i ? 'L' : 'M'}${X(p[0])},${Y(p[1])}`).join(' ');
  return `<svg class="flight" viewBox="0 0 ${W} ${H + 4}" role="img" aria-label="Side view of the flight: about ${Math.round(sim.apex)} feet high, ${f1(sim.t)} seconds in the air">
    <line class="gnd" x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}"/>
    ${wallAt ? `<rect class="fence" x="${X(wallAt)}" y="${Y(10)}" width="3" height="${(10 * s).toFixed(1)}"/>` : ''}
    <path class="arc" d="${d}"/>
    <circle class="apex" cx="${X(sim.ax)}" cy="${Y(sim.apex)}" r="3.5"/>
    <text class="b" x="${clamp(+X(sim.ax), 50, W - 50)}" y="${(+Y(sim.apex) - 10).toFixed(0)}" text-anchor="middle">~${Math.round(sim.apex)} ft up</text>
    <text x="${(+X(e.dist) + 8).toFixed(0)}" y="${(+Y(0) - 6).toFixed(0)}">${e.dist} ft</text>
  </svg>`;
}
// Win probability: home team % after each plate appearance.
function wpSVG(wp, g, log = [], W = 640) {
  if (!wp?.length || !g) return '';
  const pts = [{ ab: -1, home: 50 }, ...wp];
  const Hh = W < 500 ? 190 : 210, Lf = 40, R = 66, T = 18, B = 26;
  const X = (i) => Lf + (i / Math.max(1, pts.length - 1)) * (W - Lf - R);
  const Y = (v) => T + (1 - v / 100) * (Hh - T - B);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.home).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  const lead = last.home >= 50 ? g.home : g.away;
  const pct = Math.round(last.home >= 50 ? last.home : 100 - last.home);
  const idx = (ab) => pts.findIndex((p) => p.ab === ab);
  let lastLabelX = -1e9;
  const marks = log.filter((l) => l.kind === 'home_run').map((h) => {
    const i = idx(h.ab);
    if (i < 0) return '';
    const up = pts[i].home > 50;
    const x = X(i);
    const label = x - lastLabelX > 52; // skip a label that would collide with the previous one
    if (label) lastLabelX = x;
    return `<circle class="hrm" cx="${x.toFixed(1)}" cy="${Y(pts[i].home).toFixed(1)}" r="5"><title>${esc(h.batter.name)} home run</title></circle>${label ? `<text class="hrl" x="${clamp(x, 24, W - R + 20).toFixed(1)}" y="${(Y(pts[i].home) + (up ? -12 : 20)).toFixed(1)}" text-anchor="middle">${esc(h.batter.name.split(' ').slice(-1)[0])} HR</text>` : ''}`;
  }).join('');
  const inns = [];
  log.forEach((l) => { if (l.half === 'top' && !inns.find((x) => x.n === l.inning)) inns.push({ n: l.inning, ab: l.ab }); });
  const ticks = inns.filter((x, k) => W >= 500 || k % 2 === 0 || x === inns[inns.length - 1]).map((x) => { const i = idx(x.ab); return i < 0 ? '' : `<line class="tick" x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${Hh - B}" y2="${Hh - B + 4}"/><text class="ax" x="${X(i).toFixed(1)}" y="${Hh - 6}" text-anchor="middle">${x.n}</text>`; }).join('');
  return `<svg class="wp" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Win probability over the game: ${esc(lead.abbr)} ${pct}%">
    <line class="mid" x1="${Lf}" x2="${W - R}" y1="${Y(50)}" y2="${Y(50)}"/>
    <line class="tick" x1="${Lf}" x2="${W - R}" y1="${Hh - B}" y2="${Hh - B}"/>
    <text class="tm" x="${Lf - 10}" y="${Y(100) + 4}" text-anchor="end">${esc(g.home.abbr)}</text>
    <text class="tm" x="${Lf - 10}" y="${Y(0)}" text-anchor="end">${esc(g.away.abbr)}</text>
    <text class="ax" x="${Lf - 10}" y="${Y(50) + 4}" text-anchor="end">50%</text>
    <path class="ar" d="${d} L${X(pts.length - 1).toFixed(1)},${Y(50)} L${X(0)},${Y(50)} Z"/>
    <path class="ln" d="${d}"/>
    ${ticks}${marks}
    <circle class="end" cx="${X(pts.length - 1).toFixed(1)}" cy="${Y(last.home).toFixed(1)}" r="4.5"/>
    <text class="tm" x="${(X(pts.length - 1) + 10).toFixed(1)}" y="${(Y(last.home) + 4).toFixed(1)}" style="fill:var(--ink)">${esc(lead.abbr)} ${pct}%</text>
  </svg>`;
}
// The biggest swing in the game, in words.
function wpNote(wp, g, log) {
  if (!wp?.length || !g) return '';
  let best = null, prev = 50;
  for (const w of wp) { const d = Math.abs(w.home - prev); if (!best || d > best.d) best = { d, w, from: prev }; prev = w.home; }
  if (!best || best.d < 8) return '';
  const pa = log.find((l) => l.ab === best.w.ab);
  if (!pa) return '';
  const team = pa.half === 'top' ? g.away : g.home;
  const from = pa.half === 'top' ? 100 - best.from : best.from, to = pa.half === 'top' ? 100 - best.w.home : best.w.home;
  return `${pa.batter.name}'s ${pa.event.toLowerCase()} in the ${ordinal(pa.inning)} moved ${team.abbr} from ${Math.round(from)}% to ${Math.round(to)}%.`;
}
function groupLog(log = [], g) {
  const groups = [];
  let cur = null;
  log.forEach((x) => { const key = `${x.inning}-${x.half}`; if (!cur || cur.key !== key) { cur = { key, inning: x.inning, half: x.half, items: [] }; groups.push(cur); } cur.items.push(x); });
  let prev = { away: 0, home: 0 };
  groups.forEach((gr) => {
    const end = gr.items[gr.items.length - 1].score || prev;
    const side = gr.half === 'top' ? 'away' : 'home';
    gr.runs = (end[side] ?? 0) - (prev[side] ?? 0);
    gr.team = g ? (gr.half === 'top' ? g.away.abbr : g.home.abbr) : '';
    prev = end;
  });
  return groups.reverse();
}
function halfSummary(gr) {
  const hits = gr.items.filter((x) => HIT[x.kind]).length;
  const hr = gr.items.find((x) => x.kind === 'home_run');
  if (!gr.runs && !hits && gr.items.length === 3) return '3 up, 3 down';
  const parts = [];
  if (gr.runs) parts.push(`${gr.runs} run${gr.runs > 1 ? 's' : ''}`);
  parts.push(`${hits} hit${hits === 1 ? '' : 's'}`);
  if (hr) parts.push(`${hr.batter.name.split(' ').slice(-1)[0]} HR`);
  return parts.join(' · ');
}
// "In the air" verdict from the park's wall in that direction.
function verdict(b) {
  const a = sprayAngle(b);
  if (a == null || b.dist == null || Math.abs(a) > 46) return b.ev >= 105 ? { k: 1, label: 'Rocket' } : null;
  const wall = wallFn(game(b.pk)?.venue?.field)(a);
  if (b.dist >= wall + 5) return { k: 3, label: 'Looks gone', wall };
  if (b.dist >= wall - 25) return { k: 2, label: 'Could be gone', wall };
  if (b.dist >= 320 && b.traj !== 'ground_ball') return { k: 1, label: 'Deep drive', wall };
  if (b.ev >= 105) return { k: 1, label: 'Rocket', wall };
  return null;
}
function gameStatus(g) {
  if (/postponed/i.test(g.detail)) return 'Postponed';
  if (/cancel/i.test(g.detail)) return 'Canceled';
  if (/suspended/i.test(g.detail)) return 'Suspended';
  if (g.state === 'Preview') return timeLabel(g.start);
  if (g.state === 'Final') return g.inning > 9 ? `Final · ${g.inning}` : 'Final';
  if (/delay/i.test(g.detail)) return 'Delayed';
  if (/warmup/i.test(g.detail)) return 'Warming up';
  if (g.outs >= 3 || /mid|end/i.test(g.half || '')) return `${/^t|^m/i.test(g.half || '') ? 'Mid' : 'End'} ${g.inning}`;
  return `${halfWord(g.half)} ${g.inning} · ${g.outs ?? 0} out`;
}

// ------------------------------------------------------------ following
const followsPlayer = (id) => S.follow.players.includes(Number(id));
const followsTeam = (id) => S.follow.teams.includes(Number(id));
const isFollowed = (e) => followsPlayer(e?.batter?.id) || followsTeam(e?.team?.id);
function saveFollow() { store.set('follow', S.follow); }
function liveStatus(id) {
  for (const [pk, ab] of S.atbats) {
    if (ab.batter?.id === id && !ab.result) return { pk, text: 'Batting now', hot: true };
    if (ab.onDeck?.id === id) return { pk, text: 'On deck', hot: false };
    if (ab.inHole?.id === id) return { pk, text: 'In the hole', hot: false };
    if (ab.pitcher?.id === id) return { pk, text: 'Pitching', hot: true };
  }
  return null;
}

;
/* js/live.js */
'use strict';
/* Bing Bong Live — live data: the event stream, day loading, alerts, following data, clips. */

// ------------------------------------------------------------ render scheduling
let raf = 0;
function invalidate() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderAll(); }); }

// Today's plays and batters, kept even while another day is on screen, so alerts never miss.
const T = { hr: new Map(), events: new Map(), batter: new Map() };
function trackToday(d) {
  T.hr = new Map(d.events.map((e) => [e.id, e.isHR]));
  T.events = new Map(d.events.map((e) => [e.id, e]));
  T.batter = new Map(Object.entries(d.atbats || {}).map(([pk, ab]) => [Number(pk), ab?.batter?.id]));
}

// ------------------------------------------------------------ snapshot
function recount() {
  const live = [...S.games.values()].filter((g) => g.state === 'Live' && !/suspend/i.test(g.detail || ''));
  S.liveCount = live.length;
  S.feedAt = Math.max(S.feedAt || 0, ...live.map((g) => g.feedAt || 0));
}
function loadSnapshot(d) {
  const dayChanged = d.date !== S.date;
  if (d.today) trackToday(d);
  S.date = d.date;
  if (d.today) S.today = d.date;
  S.isToday = !!d.today;
  S.games = new Map(d.games.map((g) => [g.pk, g]));
  S.events = new Map(d.events.map((e) => [e.id, e]));
  S.pending = new Map((d.pending || []).map((b) => [b.id, b]));
  S.atbats = new Map(Object.entries(d.atbats || {}).map(([pk, ab]) => [Number(pk), ab]));
  S.pitches = d.pitches || [];
  S.swings = d.swings || [];
  S.feedMs = d.feedMs || S.feedMs;
  S.offset = d.now - Date.now();
  if (d.me) S.me = d.me;
  if (typeof grpMaybeWelcome === 'function') grpMaybeWelcome();
  recount();
  if (dayChanged) S.hrSeen = homers().length; // the "new homers" badge starts fresh each day
  if (S.gameOpen) refreshGameSheet(S.gameOpen, { partial: true });
  const url = new URL(location.href);
  if (S.isToday) url.searchParams.delete('date'); else url.searchParams.set('date', S.date);
  if (url.href !== location.href) history.replaceState(null, '', url);
  invalidate();
}

// ------------------------------------------------------------ event stream
let es = null;
function connect() {
  es = new EventSource('api/stream');
  const on = (type, fn) => es.addEventListener(type, (m) => { S.lastMsg = Date.now(); S.connected = true; fn(JSON.parse(m.data)); });
  es.onopen = () => { S.connected = true; S.lastMsg = Date.now(); renderPill(); };
  es.onerror = () => { S.connected = false; renderPill(); };
  on('snapshot', (d) => { S.today = d.date; if (S.isToday && !S.loading) loadSnapshot(d); else invalidate(); document.dispatchEvent(new CustomEvent('bbl:snapshot', { detail: d })); });
  // Betting stack (odds.js, bets.js) listens for these as DOM events.
  for (const t of ['odds', 'odds_status', 'move', 'bets']) on(t, (d) => document.dispatchEvent(new CustomEvent(`bbl:${t}`, { detail: d })));
  on('tick', (d) => { S.offset = d.now - Date.now(); if (S.isToday) { S.liveCount = d.live; S.feedAt = d.feedAt; } renderPill(); });
  on('event', (e) => {
    const wasHR = T.hr.get(e.id);
    T.hr.set(e.id, e.isHR);
    T.events.set(e.id, e);
    if (e.isHR && e.live && !wasHR) announce(e);
    else if (wasHR === undefined && !e.isHR && S.alerted.has(e.id)) toast(e, `Stayed in the park · ${kindLabel(e)}`, [e.dist && `${e.dist} ft`, `${e.team.abbr} vs ${e.opp.abbr}`].filter(Boolean).join(' · '), { open: e.id });
    if (S.eventOpen === e.id) updateEventSheet(e);
    if (!S.isToday || S.loading) return;
    const prev = S.events.get(e.id);
    S.pending.delete(e.id);
    S.events.set(e.id, e);
    if (!prev) S.fresh.add(e.id);
    invalidate();
  });
  on('pending', (b) => {
    if (T.hr.has(b.id)) return;
    onPending(b);
    if (!S.isToday || S.loading) return;
    S.pending.set(b.id, b);
    invalidate();
  });
  on('unpending', (d) => { if (S.isToday && !S.loading) { S.pending.delete(d.id); invalidate(); } });
  on('remove', (d) => { if (S.isToday && !S.loading) { S.events.delete(d.id); invalidate(); } });
  on('game', (g) => {
    if (!S.isToday || S.loading) return;
    S.games.set(g.pk, g);
    recount();
    if (S.gameOpen === g.pk) {
      const d = S.gameData;
      // New plate appearance logged, new win probability, or the game just ended: reload those parts.
      if (d && (g.logN !== (d.log?.length ?? 0) || g.wpN !== (d.wp?.length ?? 0) || g.state !== d.game?.state)) refreshGameSheet(g.pk, { partial: true });
      else updateGameSheet();
    }
    invalidate();
  });
  on('atbat', ({ pk, ab }) => {
    const prevBatter = T.batter.get(pk);
    T.batter.set(pk, ab?.batter?.id);
    if (ab && ab.batter?.id !== prevBatter && followsPlayer(ab.batter.id) && !ab.result) upToBat(ab, pk);
    if (!S.isToday || S.loading) return;
    if (ab) S.atbats.set(pk, ab); else S.atbats.delete(pk);
    if (S.gameOpen === pk) updateGameSheet();
    if (S.tab === 'live' || S.tab === 'games' || S.tab === 'odds' || S.tab === 'following') invalidate();
  });
  on('extras', (d) => { if (S.isToday && !S.loading) { S.pitches = d.pitches; S.swings = d.swings; if (S.tab === 'homers') invalidate(); } });
}
function reconnect() {
  try { es?.close(); } catch { /* already closed */ }
  S.connected = false;
  renderPill();
  connect();
}
// iOS suspends background pages and can leave a dead connection behind; reconnect when it goes quiet.
setInterval(() => { if (!document.hidden && Date.now() - S.lastMsg > 12000) reconnect(); }, 4000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  S.unseen = 0;
  document.title = 'Bing Bong Live';
  if (Date.now() - S.lastMsg > 6000) reconnect();
});
window.addEventListener('pageshow', (ev) => { if (ev.persisted) reconnect(); });

// ------------------------------------------------------------ other days
async function go(date) {
  if (!date) return;
  if (date === S.today) {
    S.loading = date;
    invalidate();
    const r = await fetch(`api/day?date=${date}`).catch(() => null);
    S.loading = null;
    if (r?.ok) loadSnapshot(await r.json());
    return;
  }
  S.loading = date;
  S.isToday = false;
  S.events = new Map(); S.games = new Map(); S.pending = new Map(); S.atbats = new Map(); S.pitches = []; S.swings = [];
  invalidate();
  try {
    const r = await fetch(`api/day?date=${date}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    if (S.loading !== date) return;
    S.loading = null;
    loadSnapshot(d);
  } catch (err) {
    if (S.loading !== date) return;
    S.loading = null;
    S.date = date;
    invalidate();
    toastText(`Couldn't load ${dayLabel(date)}. ${err.message}`);
  }
}
function dayLabel(d, long = false) {
  if (!d) return '';
  return new Date(`${d}T12:00:00`).toLocaleDateString([], long ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
}
// "2026-09-19" moved by n days, same format.
function shiftDay(d, n) {
  const t = new Date(`${d}T12:00:00`);
  t.setDate(t.getDate() + n);
  return t.toLocaleDateString('en-CA');
}
// "Yesterday" or "Thu, Sep 17", relative to today's slate.
const relDay = (d) => (d === S.today ? 'Today' : S.today && d === shiftDay(S.today, -1) ? 'Yesterday' : dayLabel(d));

// ------------------------------------------------------------ the last day with home runs
// Before today's first homer the Live page would be empty, so it shows the most recent day that had some,
// clearly labeled with its date. Loaded once per day, and never mixed into today's events.
let recapBusy = false;
async function loadRecap() {
  if (recapBusy || !S.today) return;
  if (S.recap?.for === S.today && (S.recap.hrs || Date.now() - S.recap.at < 60e3)) return;
  recapBusy = true;
  let found = null;
  try {
    for (let back = 1; back <= 5 && !found; back++) {
      const date = shiftDay(S.today, -back);
      const r = await fetch(`api/day?date=${date}`);
      if (!r.ok) continue;
      const d = await r.json();
      const events = new Map((d.events || []).map((e) => [e.id, e]));
      const hrs = [...events.values()].filter((e) => e.isHR);
      if (hrs.length) found = { date: d.date || date, events, hrs, hits: [...events.values()].filter((e) => e.isHit).length, games: (d.games || []).length };
    }
  } catch { /* offline: the plain pregame card stays up and this retries in a minute */ }
  recapBusy = false;
  S.recap = { for: S.today, at: Date.now(), ...(found || {}) };
  if (found) invalidate();
}

// ------------------------------------------------------------ alerts
let audio = null;
function unlockAudio() {
  try {
    if (!audio) {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      // Play one silent sample inside the gesture; iOS then lets the page make sound later.
      const b = audio.createBuffer(1, 1, 22050), src = audio.createBufferSource();
      src.buffer = b; src.connect(audio.destination); src.start(0);
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    }
    if (audio.state !== 'running') audio.resume();
  } catch { audio = null; }
}
// iOS only counts touchend and click as gestures (not pointerdown).
['touchend', 'click'].forEach((t) => document.addEventListener(t, () => { if (S.alerts !== 'off') unlockAudio(); }, { capture: true, passive: true }));
// A short "crack of the bat" and a rising tone.
function crack() {
  if (!audio) return;
  try {
    if (audio.state !== 'running') audio.resume();
    const t = audio.currentTime, len = 0.14;
    const buf = audio.createBuffer(1, Math.floor(audio.sampleRate * len), audio.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 5);
    const src = audio.createBufferSource(); src.buffer = buf;
    const bp = audio.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.8;
    const g = audio.createGain(); g.gain.value = 0.9;
    src.connect(bp).connect(g).connect(audio.destination); src.start(t);
    const o = audio.createOscillator(), og = audio.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(440, t + 0.08); o.frequency.exponentialRampToValueAtTime(1320, t + 0.7);
    og.gain.setValueAtTime(0.0001, t + 0.08); og.gain.exponentialRampToValueAtTime(0.12, t + 0.18); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(og).connect(audio.destination); o.start(t + 0.08); o.stop(t + 0.95);
  } catch { /* audio unavailable */ }
}
function notify(title, body, pid, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  const opts = { body, icon: HEAD(pid, 120), badge: '/icons/icon-192.png', tag };
  // Android only allows notifications through the service worker; desktop browsers allow both.
  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.ready.then((reg) => reg.showNotification(title, opts)).catch(() => {});
    return;
  }
  try {
    const n = new Notification(title, opts);
    n.onclick = () => { window.focus(); if (S.events.has(tag)) openEvent(tag); };
  } catch { /* not allowed here */ }
}
function toastText(msg) {
  const t = document.createElement('div');
  t.className = 'toast text';
  t.textContent = msg;
  $('#toasts').prepend(t);
  setTimeout(() => t.remove(), 5000);
}
function toast(x, kicker, line, { open, gamePk } = {}) {
  const t = document.createElement(open || gamePk ? 'button' : 'div');
  t.className = 'toast';
  if (open) t.dataset.open = open;
  if (gamePk) t.dataset.game = gamePk;
  t.innerHTML = `${face(x.batter.id, 40, x.batter.name)}<div><div class="t1"><span class="dot"></span>${esc(kicker)}</div><div class="t2">${esc(x.batter.name)}</div><div class="t3">${esc(line)}</div></div>`;
  $('#toasts').prepend(t);
  while ($('#toasts').children.length > 3) $('#toasts').lastElementChild.remove();
  setTimeout(() => t.remove(), 12000);
}
const wants = (x) => S.alerts === 'all' || (S.alerts === 'follow' && isFollowed(x));
function announce(e) {
  const early = S.alerted.has(e.id);
  S.alerted.add(e.id);
  const line = [e.dist && `${e.dist} ft`, e.ev && `${e.ev} mph`, scoreStory(e)].filter(Boolean).join(' · ');
  toast(e, `${early ? 'Confirmed · ' : ''}${hrKind(e)}`, line, { open: e.id });
  if (document.hidden) { S.unseen++; document.title = `(${S.unseen}) Home run! · Bing Bong Live`; }
  if (!wants(e)) return;
  if (!early) crack();
  notify(`Home run: ${e.batter.name}`, `${hrKind(e)} · ${line}`, e.batter.id, e.id);
}
function onPending(b) {
  const v = verdict(b);
  if (v?.k !== 3 || S.alerted.has(b.id)) return;
  S.alerted.add(b.id);
  toast(b, 'Looks gone · waiting on the call', [b.dist && `${b.dist} ft`, b.ev && `${b.ev} mph`, `${b.team.abbr} vs ${b.opp.abbr}`].filter(Boolean).join(' · '));
  if (wants(b)) { crack(); notify(`Looks gone: ${b.batter.name}`, `${b.dist} ft · ${b.ev} mph. Waiting on the official call.`, b.batter.id, b.id); }
}
function upToBat(ab, pk) {
  const on = ['first', 'second', 'third'].filter((k) => ab.bases?.[k]).length;
  const line = [`${ab.team.abbr} vs ${ab.opp.abbr}`, inningLabel(ab), on ? `${on} on` : 'bases empty', `${ab.outs} out`].join(' · ');
  toast(ab, 'Now batting', line, { gamePk: pk });
  if (S.alerts !== 'off') notify(`${ab.batter.name} is up`, line, ab.batter.id, `ab-${pk}-${ab.ab}`);
}

// ------------------------------------------------------------ following data
let followBusy = false;
async function refreshFollowing() {
  if (followBusy) return;
  if (!S.follow.players.length) { S.followData = []; invalidate(); return; }
  followBusy = true;
  try {
    const r = await fetch(`api/players/today?ids=${S.follow.players.join(',')}`);
    const d = await r.json();
    S.followData = d.players || [];
    for (const p of S.followData) if (p.name) S.follow.names[p.id] = p.name;
    saveFollow();
  } catch { /* keep the last good data */ }
  followBusy = false;
  invalidate();
}
setInterval(() => { if (S.tab === 'following' && !document.hidden && S.isToday) refreshFollowing(); }, 10000);
async function loadTeams() {
  if (S.teamsList) return S.teamsList;
  try { S.teamsList = await (await fetch('api/teams')).json(); } catch { S.teamsList = []; }
  return S.teamsList;
}
function toggleFollowPlayer(id, name) {
  id = Number(id);
  S.follow.players = followsPlayer(id) ? S.follow.players.filter((x) => x !== id) : [...S.follow.players, id];
  if (name) S.follow.names[id] = name;
  saveFollow();
  refreshFollowing();
  return followsPlayer(id);
}
function toggleFollowTeam(id) {
  id = Number(id);
  S.follow.teams = followsTeam(id) ? S.follow.teams.filter((x) => x !== id) : [...S.follow.teams, id];
  saveFollow();
  invalidate();
  return followsTeam(id);
}
// Share links carry ids only: /?players=1,2&teams=3
let lanBase = null;
async function shareBase() {
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return location.origin;
  if (lanBase) return lanBase;
  try { lanBase = (await (await fetch('api/lan')).json()).urls?.[0] || location.origin; } catch { lanBase = location.origin; }
  return lanBase;
}
function copyText(text) {
  const ta = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
  ta.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* unsupported */ }
  ta.remove();
  return ok;
}
async function shareLineup() {
  // Keep this synchronous where possible so the tap still counts as a gesture for the share sheet.
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const base = local ? await shareBase() : location.origin;
  const url = `${base}/?players=${S.follow.players.join(',')}&teams=${S.follow.teams.join(',')}`;
  const note = local ? ' Anyone on your Wi-Fi can open it.' : '';
  if (navigator.share) {
    try { await navigator.share({ title: 'My Bing Bong Live lineup', url }); return; } catch (err) { if (err?.name === 'AbortError') return; }
  }
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(url); toastText(`Link copied.${note}`); return; } catch { /* fall through */ }
  }
  toastText(copyText(url) ? `Link copied.${note}` : url);
}
function pendingImport() {
  const q = new URL(location.href).searchParams;
  const ids = (k) => (q.get(k) || '').split(',').filter((x) => /^\d+$/.test(x)).map(Number);
  const players = ids('players'), teams = ids('teams');
  return players.length || teams.length ? { players, teams } : null;
}
function clearImportParams() {
  const url = new URL(location.href);
  url.searchParams.delete('players');
  url.searchParams.delete('teams');
  history.replaceState(null, '', url);
}

// ------------------------------------------------------------ a player's latest home run clip
const clipCache = new Map(); // playerId -> Promise<video|null>
function latestClip(id) {
  if (!clipCache.has(id)) {
    clipCache.set(id, fetch(`api/player/${id}/hr-video?season=${(S.date || '').slice(0, 4)}`)
      .then((r) => r.json()).then((d) => d.video || null).catch(() => null));
    setTimeout(() => clipCache.delete(id), 5 * 60e3);
  }
  return clipCache.get(id);
}

;
/* js/views.js */
'use strict';
/* Bing Bong Live — the four tabs: Live, Homers, Games, Following. */

const isDesk = () => matchMedia('(min-width:1024px)').matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function renderAll() {
  renderPill();
  renderTopButtons();
  $$('.view').forEach((v) => v.classList.toggle('on', v.dataset.view === S.tab));
  $$('[data-tab]').forEach((a) => {
    if (!a.closest('.nav,.tabbar')) return;
    a.classList.toggle('on', a.dataset.tab === S.tab);
    if (a.dataset.tab === S.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const newHR = Math.max(0, homers().length - (S.hrSeen ?? homers().length));
  $('#hrBadge').hidden = !newHR || S.tab === 'homers';
  $('#hrBadge').textContent = newHR;
  renderDays();
  if (S.tab === 'live') renderLive();
  else if (S.tab === 'homers') { S.hrSeen = homers().length; renderHomers(); }
  else if (S.tab === 'games') renderGames();
  else if (S.tab === 'odds' && typeof oddsGamesHook === 'function') oddsGamesHook();   // the odds board (odds.js)
  else if (S.tab === 'following') renderFollowing();
  else if (S.tab === 'tools' && typeof mlbToolsHook === 'function') mlbToolsHook();
  S.fresh.clear();
}

// ------------------------------------------------------------ top bar
function renderPill() {
  const el = $('#livePill');
  const txt = $('#liveText');
  const age = S.feedAt ? Math.max(0, Math.round((serverNow() - S.feedAt) / 1000)) : null;
  el.classList.remove('stale');
  let dot = true;
  const wide = isDesk();
  if (!S.connected) { el.classList.add('stale'); txt.textContent = wide ? 'Reconnecting' : 'Offline'; }
  else if (!S.isToday) {
    dot = false;
    const d = new Date(`${S.loading || S.date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });
    txt.textContent = wide ? `Replay · ${dayLabel(S.loading || S.date)}` : d;
  } else if (S.liveCount) {
    if (age != null && age > 20) el.classList.add('stale');
    txt.textContent = wide ? `Live · ${S.liveCount} game${S.liveCount === 1 ? '' : 's'}` : `${S.liveCount} live`;
  } else {
    dot = false;
    const next = [...S.games.values()].filter((g) => g.state === 'Preview').sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
    txt.textContent = next ? `${wide ? 'First pitch ' : ''}${timeLabel(next.start)}` : S.games.size ? 'Final' : 'No games';
  }
  el.querySelector('.dot').hidden = !dot;
  const m = $('#abMeta');
  if (m && S.tab === 'live' && S.isToday && S.liveCount) m.textContent = `${S.atbats.size} game${S.atbats.size === 1 ? '' : 's'}${age != null ? ` · updated ${age}s ago` : ''}`;
}
function renderTopButtons() {
  const a = $('#alertBtn');
  a.innerHTML = S.alerts === 'off' ? ICON.bell : ICON.bellOn;
  a.classList.toggle('on', S.alerts !== 'off');
  a.setAttribute('aria-label', `Home run alerts: ${S.alerts === 'all' ? 'every homer' : S.alerts === 'follow' ? 'players and teams you follow' : 'off'}`);
  a.title = a.getAttribute('aria-label');
  const t = $('#themeBtn');
  t.innerHTML = S.theme === 'dark' ? ICON.moon : S.theme === 'light' ? ICON.sun : ICON.auto;
  t.setAttribute('aria-label', `Theme: ${S.theme === 'auto' ? 'automatic' : S.theme}`);
  t.title = t.getAttribute('aria-label');
}

// ------------------------------------------------------------ day strip
// The last two weeks as big tappable days, today on the right, plus a calendar for anything older.
// Pinned under the top bar on Live, Homers and Games so switching days is always one tap away.
function renderDays() {
  const nav = $('#days');
  nav.hidden = S.tab === 'following' || !S.today;
  if (nav.hidden) return;
  const sel = S.loading || S.date || S.today;
  const days = Array.from({ length: 14 }, (_, i) => shiftDay(S.today, i - 13));
  if (sel && sel < days[0]) days.unshift(sel);
  const live = S.isToday && S.liveCount > 0;
  const html = days.map((d) => {
    const t = new Date(`${d}T12:00:00`);
    const today = d === S.today;
    const top = today ? 'Today' : d === shiftDay(S.today, -1) ? 'Yest.' : t.toLocaleDateString([], { weekday: 'short' });
    const full = `${today ? 'Today, ' : ''}${dayLabel(d, true)}`;
    return `<button type="button" class="day${today ? ' is-today' : ''}" data-day="${d}" aria-pressed="${d === sel}" aria-label="${esc(full)}">${today && live ? '<i class="ldot" aria-hidden="true"></i>' : ''}<span class="dw">${esc(top)}</span><span class="dn">${t.getDate()}</span></button>`;
  }).join('');
  const strip = $('#dayStrip');
  if (strip.dataset.key !== html) {
    strip.innerHTML = html;
    strip.dataset.key = html;
    // Keep the chosen day in view without moving the page.
    const on = strip.querySelector('[aria-pressed="true"]');
    if (on) strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2;
  }
  const input = $('#dateInput');
  if (document.activeElement !== input) { input.value = sel || ''; input.max = S.today; }
}

// ------------------------------------------------------------ LIVE
function renderLive() {
  renderBanner();
  if (typeof oddsStripRender === 'function') oddsStripRender();   // today's odds, top of the page (odds.js)
  renderHead();
  renderAir();
  renderHero();
  renderStrip();
  renderAtBats();
  renderGlance();
  if (typeof mlbHomeHook === 'function') mlbHomeHook(); // odds on the home page (mlbhome.js)
}
function renderBanner() {
  const el = $('#banner');
  const show = isIOS && !isStandalone() && !store.get('bannerDone', false);
  if (!show) { el.innerHTML = ''; return; }
  if (el.dataset.on) return;
  el.dataset.on = '1';
  el.innerHTML = `<div class="card banner"><span class="mark"><i></i></span><p><b>Put it on your Home Screen</b>Tap Share, then Add to Home Screen. It opens full-screen like an app.</p><button class="ibtn" data-act="banner-off" aria-label="Dismiss"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>`;
}
function renderHead() {
  const hrs = homers();
  const games = [...S.games.values()];
  const hits = [...S.events.values()].filter((e) => e.isHit).length;
  const day = S.loading || S.date;
  const next = [...S.games.values()].filter((g) => g.state === 'Preview').sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  const pregame = S.isToday && !S.loading && !hrs.length && games.length && !games.some((g) => g.state === 'Live' || g.state === 'Final');
  let h;
  if (S.loading) h = `Loading ${esc(dayLabel(S.loading))}…`;
  else if (!games.length) h = S.isToday ? 'No games today' : 'No games on this day';
  else if (pregame) h = `<span class="num">${games.length}</span> games today`;
  else if (!hrs.length) h = S.isToday ? 'No home runs yet' : 'No home runs';
  else h = `<span class="num">${hrs.length}</span> home run${hrs.length === 1 ? '' : 's'}${S.isToday ? ' tonight' : ''}`;
  if ($('#headline').innerHTML !== h) $('#headline').innerHTML = h;
  // Which day this page is about, stated above the headline so today and replays never look alike.
  const dl = S.isToday && !S.loading
    ? `${S.liveCount ? '<span class="dot pulse"></span>' : ''}Today · ${esc(dayLabel(day, true))}`
    : `<span class="tag replay">${S.loading ? 'Loading' : 'Replay'}</span>${esc(dayLabel(day, true))}`;
  const dlEl = $('#dayline');
  dlEl.className = `dayline${S.isToday && !S.loading ? ' today' : ''}`;
  if (dlEl.innerHTML !== dl) dlEl.innerHTML = dl;
  // Counts and the back-to-today chip are built once and only their text changes.
  if (!$('#subCounts')) $('#subline').innerHTML = '<span id="subCounts"></span><span id="todaySlot"></span>';
  const parts = S.loading ? [] : pregame
    ? [next && `First pitch ${timeLabel(next.start)}`, 'every home run lands here seconds after it\'s hit, with the video']
    : [`${games.length} game${games.length === 1 ? '' : 's'}`, hits ? `${hits} hits` : ''];
  $('#subCounts').textContent = parts.filter(Boolean).join(' · ');
  const chip = !S.isToday && S.today ? '<button class="today-chip" data-act="today">Back to today</button>' : '';
  if ($('#todaySlot').dataset.key !== chip) { $('#todaySlot').innerHTML = chip; $('#todaySlot').dataset.key = chip; }
  const ev = [...S.events.values()];
  const L = ev.filter((e) => e.dist).sort((a, b) => b.dist - a.dist)[0];
  const H = ev.filter((e) => e.ev).sort((a, b) => b.ev - a.ev)[0];
  const live = games.filter((g) => g.state === 'Live').length;
  S.glance = [
    { v: hrs.length, u: '', l: 'Home runs', s: `Across ${games.length} games`, tab: 'homers' },
    L && { v: L.dist, u: 'ft', l: 'Longest', s: `${L.batter.name}, ${L.team.abbr}`, open: L.id },
    H && { v: H.ev, u: 'mph', l: 'Hardest hit', s: `${H.batter.name}, ${H.team.abbr}`, open: H.id },
    { v: hits, u: '', l: 'Hits', s: live ? `${live} game${live === 1 ? '' : 's'} still going` : 'All games', seg: 'hits' },
  ].filter(Boolean);
  $('#glanceTop').innerHTML = S.loading || !S.events.size ? '' : S.glance.slice(1).map((g) => `<div role="button" tabindex="0" ${g.open ? `data-open="${esc(g.open)}"` : g.seg ? `data-seg-go="${g.seg}"` : ''}><div class="v num">${g.v}${g.u ? `<small>${g.u}</small>` : ''}</div><div class="l">${g.l} · ${esc(g.s.split(',')[0])}</div></div>`).join('');
}
function renderGlance() {
  $('#glanceTitle').textContent = S.isToday && !S.loading ? 'Today at a glance' : `${dayLabel(S.loading || S.date)} at a glance`;
  if (S.loading) { $('#glance').innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Loading…</b></div>'; return; }
  const quiet = S.isToday && !S.events.size;
  $('.sec-glance').hidden = quiet;
  if (quiet) return;
  $('#glance').innerHTML = (S.glance || []).map((g) => `<div role="button" tabindex="0" ${g.open ? `data-open="${esc(g.open)}"` : g.seg ? `data-seg-go="${g.seg}"` : g.tab ? `data-tab="${g.tab}"` : ''}><div class="v num">${g.v}${g.u ? `<small>${g.u}</small>` : ''}</div><div class="l">${g.l}</div><div class="s">${esc(g.s)}</div></div>`).join('');
}

// In the air: Statcast measured the ball, MLB hasn't ruled.
function airHTML() {
  if (!S.isToday || S.loading) return '';
  const list = [...S.pending.values()].map((b) => ({ b, v: verdict(b) })).filter((x) => x.v).slice(0, 2);
  return list.map(({ b, v }) => `<div class="card air">
    <div class="air-top"><span class="lab"><span class="dot pulse"></span>In the air</span><span class="muted">${esc(inningLabel(b))} · ${esc(b.team.abbr)} vs ${esc(b.opp.abbr)}</span></div>
    <div class="air-main">
      ${face(b.batter.id, 40, b.batter.name)}
      <div class="who"><b>${esc(b.batter.name)}</b><span>Statcast has it. MLB hasn't ruled.</span></div>
      <div class="air-dist num">${b.dist ?? '—'}<small>ft</small></div>
    </div>
    <div class="air-foot">
      <span class="num">${b.ev ?? '—'} mph · ${b.la ?? '—'}°${v.wall ? ` · wall ${Math.round(v.wall)} ft` : ''}</span>
      <span style="display:flex;align-items:center;gap:10px"><span class="verdict-scale" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= v.k ? 'on' : ''}${i === 3 && v.k === 3 ? ' hot' : ''}"></i>`).join('')}</span><span class="verdict">${esc(v.label)}</span></span>
    </div>
    <div class="wait" aria-hidden="true"></div>
  </div>`).join('');
}
function renderAir() {
  const html = airHTML();
  const slot = isDesk() ? null : $('#airSlot');
  if (slot) { if (slot.dataset.key !== html) { slot.innerHTML = html; slot.dataset.key = html; } }
  else $('#airSlot').innerHTML = '';
  S.airHTML = html;
}

// ---- hero: the latest home run with its clip playing
// The recap's hero: its longest homer that has video, else its longest.
function recapPick(R) {
  const byDist = [...R.hrs].sort((a, b) => (b.dist || 0) - (a.dist || 0));
  return byDist.find((e) => e.video) || byDist[0];
}
function renderHero() {
  const hero = $('#hero');
  const side = $('#heroSide');
  let e = homers()[0];
  // Before today's first homer: show the last day that had some, under its own date.
  const R = !e && S.isToday && !S.loading ? S.recap : null;
  if (!e && S.isToday && !S.loading) {
    if (R?.hrs?.length) e = recapPick(R);
    else loadRecap();
  }
  const recap = !!(R?.hrs?.length && e);
  if (!e) {
    const upcoming = [...S.games.values()].filter((g) => g.state === 'Preview').sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
    const html = `<div class="card detail"><p class="plain">${S.loading ? 'Loading the day…' : S.isToday
      ? `${upcoming ? `First pitch at ${esc(timeLabel(upcoming.start))}.` : 'Waiting for the first one.'} <span class="muted">Leave this open. Every home run shows up here seconds after it's hit, with the video.</span>`
      : 'No home runs on this day.'}</p></div>`;
    if (hero.dataset.key !== html) { hero.innerHTML = html; hero.dataset.key = html; delete hero.dataset.id; }
    const sideHTML = isDesk() ? S.airHTML || '' : '';
    if (side.dataset.key !== sideHTML) { side.innerHTML = sideHTML; side.dataset.key = sideHTML; }
    return;
  }
  const rel = recap ? relDay(R.date) : '';
  const heroId = recap ? `recap:${R.date}:${S.liveCount ? 1 : 0}:${e.id}` : e.id;
  if (hero.dataset.id !== heroId) {
    hero.dataset.id = heroId;
    delete hero.dataset.key;
    // Games under way but no homer yet: say so first (before first pitch the subline already covers it).
    // Then a dated band, so nothing below it can be read as today's.
    const lead = recap ? `${S.liveCount ? `<div class="card pretoday"><span class="dot pulse"></span><p><b>No home runs yet today</b>${S.liveCount} game${S.liveCount === 1 ? '' : 's'} going. The first one shows up here seconds after it's hit.</p></div>` : ''}
      <div class="dayband"><span class="dchip">${esc(rel)}</span><span><b>${esc(dayLabel(R.date, true))}</b> · ${R.hrs.length} home run${R.hrs.length === 1 ? '' : 's'}</span><button type="button" class="more" data-day="${R.date}" data-to="homers">See all</button></div>` : '';
    const label = recap ? `Longest of the night` : S.isToday ? 'Latest home run' : 'Last home run of the day';
    hero.innerHTML = `${lead}<div class="hero-lab"><b>${recap || !S.isToday ? '' : '<span class="dot"></span>'}${label}</b><span class="eyebrow" id="heroWhen"></span></div>
      <div class="frame" id="heroFrame"></div>
      <div id="heroInfo"></div>`;
    setHeroMedia(e, recap ? `${rel} · ${dayLabel(R.date)}` : '');
  } else if (!recap && e.video && $('#heroFrame').dataset.src !== e.video.mp4 && $('#heroFrame').dataset.own !== '1') {
    setHeroMedia(e); // tonight's clip just arrived
  }
  const sp = spotted(e);
  const when = ago(e.t);
  $('#heroWhen').textContent = recap ? `${rel} · ${timeLabel(e.t)}` : S.isToday
    ? `${when}${when !== timeLabel(e.t) ? ` · ${timeLabel(e.t)}` : ''}${sp != null && sp < 120 ? ` · on screen ${sp}s after contact` : ''}`
    : `${dayLabel(S.date)} · ${timeLabel(e.t)}`;
  const tag = persona(e);
  const info = `<div class="who-row">
      <span data-player="${e.batter.id}">${face(e.batter.id, 44, e.batter.name)}</span>
      <div style="min-width:0"><div class="n" data-player="${e.batter.id}">${esc(e.batter.name)}</div><div class="m">${esc(hrKind(e))} · ${esc(e.team.abbr)} vs ${esc(e.opp.abbr)} · ${esc(inningLabel(e))}${e.seasonHR ? ` · No. ${e.seasonHR}` : ''}</div></div>
      ${tag ? `<span class="tag">${esc(tag)}</span>` : ''}
    </div>
    <div class="big3" data-open="${esc(e.id)}" role="button" tabindex="0" aria-label="Full breakdown">
      <div><div class="v num">${e.dist ?? '—'}</div><div class="l">Feet</div></div>
      <div><div class="v num">${e.ev ?? '—'}</div><div class="l">Exit mph<a class="info" href="#learn" data-act="learn" aria-label="What is exit velocity">i</a></div></div>
      <div><div class="v num">${e.la != null ? `${e.la}°` : '—'}</div><div class="l">Launch<a class="info" href="#learn" data-act="learn" aria-label="What is launch angle">i</a></div></div>
    </div>`;
  if ($('#heroInfo').dataset.key !== info) { $('#heroInfo').innerHTML = info; $('#heroInfo').dataset.key = info; }
  const g = game(e.pk);
  const wpTeam = g ? (e.half === 'top' ? g.away : g.home).name : e.team.abbr;
  const pitch = e.pitchMph ? `Off a ${e.pitchMph} mph ${pitchWord({ type: e.pitchName })} from ${esc(e.pitcher?.name || '')}.` : e.pitcher?.name ? `Off ${esc(e.pitcher.name)}.` : '';
  const pl = plainLine(e);
  const detail = `<div class="card detail" data-open="${esc(e.id)}" role="button" tabindex="0" aria-label="Full breakdown of ${esc(e.batter.name)}'s home run">
    <p class="plain">${esc(pl || `${scoreStory(e)}.`)}
      <span class="muted">${pitch} ${e.barrel ? 'Barreled.' : ''} ${pl ? `${esc(scoreStory(e))}.` : ''}</span></p>
    <div class="facts">
      ${miniField(e) || '<span></span>'}
      <div>
        <div class="fact"><div class="k">Parks<a class="info" href="#learn" data-act="learn" aria-label="What are parks">i</a></div><div class="v num">${e.parks != null ? `${e.parks}/30` : S.isToday && e.live ? '…' : '—'}</div>${e.parks != null ? `<div class="parks" aria-hidden="true">${Array.from({ length: 30 }, (_, i) => `<i class="${i < e.parks ? '' : 'off'}"></i>`).join('')}</div>` : `<div class="k">${S.isToday && e.live ? 'Statcast posts this within a minute' : 'Not measured'}</div>`}</div>
        ${e.wp ? `<div class="fact"><div class="k">${esc(wpTeam)} win chance</div><div class="v num">${e.wp.added >= 0 ? '+' : ''}${e.wp.added} <span class="muted" style="font-weight:500">→ ${Math.round(e.wp.after)}%</span></div></div>` : ''}
      </div>
    </div>
  </div>`;
  // The recap also lists the rest of that day's longest, still under its date.
  const more = recap ? [...R.hrs].filter((h) => h.id !== e.id).sort((a, b) => (b.dist || 0) - (a.dist || 0)).slice(0, 5) : [];
  const list = more.length ? `<div class="recap-list"><div class="sub-h">More from ${esc(rel === 'Yesterday' ? 'last night' : dayLabel(R.date))}<span>${esc(dayLabel(R.date))}</span></div>
    <div class="card feed">${more.map((h, i) => hrRow(h, i + 1)).join('')}</div>
    <button type="button" class="btn ghost" data-day="${R.date}" data-to="homers">All ${R.hrs.length} from ${esc(dayLabel(R.date))}</button></div>` : '';
  const sideHTML = (isDesk() ? S.airHTML || '' : '') + detail + list;
  if (side.dataset.key !== sideHTML) { side.innerHTML = sideHTML; side.dataset.key = sideHTML; }
}
// The clip: tonight's if MLB has posted it, otherwise this player's most recent homer, labeled.
async function setHeroMedia(e, dateTag = '') {
  const frame = $('#heroFrame');
  if (!frame) return;
  let clip = e.video ? { ...e.video, own: true } : null;
  if (!clip) {
    frame.innerHTML = `<div class="noclip"><div>${face(e.batter.id, 96, e.batter.name)}Finding the clip…</div></div>`;
    const v = await latestClip(e.batter.id);
    if (!($('#hero').dataset.id || '').endsWith(e.id)) return; // a newer homer (or day) took the hero meanwhile
    if (v && v.playId === e.id) clip = { ...v, own: true };
    else if (v) clip = { ...v, own: false };
  }
  if (!clip) {
    frame.dataset.src = '';
    frame.innerHTML = `<div class="noclip"><div>${face(e.batter.id, 96, e.batter.name)}MLB usually posts the video 10–20 minutes after the play.<br>It will start playing here on its own.</div></div>`;
    return;
  }
  if (frame.dataset.src === clip.mp4) return;
  frame.dataset.src = clip.mp4;
  frame.dataset.own = clip.own ? '1' : '0';
  const dur = (clip.dur || '').replace(/^00:0?/, '');
  // A clip from another day always says which day it's from.
  const label = dateTag ? `<span class="fallback">${esc(dateTag)}</span>` : clip.own ? '' : `<span class="fallback">Their last homer · ${esc(dayLabel(clip.date))}${clip.opp ? ` vs ${esc(clip.opp)}` : ''}</span>`;
  frame.innerHTML = `${clip.thumb ? `<img class="poster" src="${esc(clip.thumb)}" alt="">` : ''}
    <video id="heroVideo" autoplay ${S.muted ? 'muted' : ''} loop playsinline preload="auto" ${clip.thumb ? `poster="${esc(clip.thumb)}"` : ''} src="${esc(clip.mp4)}" aria-label="${esc(clip.title || 'Home run clip')}"></video>
    ${label}
    <button class="ctl watch" data-open="${esc(e.id)}" data-play="1">${ICON.play}Watch full clip${dur ? ` <span class="faint">${esc(dur)}</span>` : ''}</button>
    <button class="ctl mute" data-act="mute" aria-label="${S.muted ? 'Unmute clip' : 'Mute clip'}" aria-pressed="${!S.muted}">${S.muted ? ICON.muted : ICON.sound}</button>`;
  const v = $('#heroVideo');
  v.muted = S.muted;
  v.addEventListener('playing', () => { const p = frame.querySelector('.poster'); if (p) p.style.opacity = 0; });
  const tapToPlay = () => {
    // Autoplay blocked (e.g. Low Power Mode): offer a tap to play.
    if (frame.querySelector('.tapplay')) return;
    const b = document.createElement('button');
    b.className = 'tapplay';
    b.setAttribute('aria-label', 'Play clip');
    b.innerHTML = `<span>${ICON.play}</span>`;
    b.addEventListener('click', () => { v.play().then(() => b.remove()).catch(() => {}); });
    frame.appendChild(b);
  };
  v.play().catch((err) => {
    // Sound needs a tap on iPhone; a new clip arriving on its own has to start muted.
    if (!v.muted && err?.name === 'NotAllowedError') {
      v.muted = S.muted = true;
      const m = frame.querySelector('.mute');
      if (m) { m.innerHTML = ICON.muted; m.setAttribute('aria-label', 'Unmute clip'); m.setAttribute('aria-pressed', 'false'); }
      v.play().catch(tapToPlay);
      return;
    }
    tapToPlay();
  });
}

function renderStrip() {
  const order = [...S.games.values()].sort((a, b) => ({ Live: 0, Preview: 1, Final: 2 }[a.state] ?? 3) - ({ Live: 0, Preview: 1, Final: 2 }[b.state] ?? 3) || Date.parse(a.start) - Date.parse(b.start));
  const html = S.loading ? '<p class="muted" style="margin:0">Loading games…</p>' : order.map((g) => {
    const live = g.state === 'Live';
    const off = isOff(g);
    const fin = g.state === 'Final' && !off;
    const pre = g.state === 'Preview';
    const aw = g.away.score > g.home.score, hw = g.home.score > g.away.score;
    const sc = (v) => (pre || off || v == null ? '' : v);
    return `<button class="gm ${live ? 'live' : ''}" data-game="${g.pk}" aria-label="${esc(g.away.abbr)} at ${esc(g.home.abbr)}, ${esc(gameStatus(g))}">
      <div class="gm-h">${live ? '<span class="dot"></span>' : ''}${esc(gameStatus(g))}</div>
      <div class="gm-r ${fin && !aw ? 'lose' : ''}">${logo(g.away.id)}${esc(g.away.abbr)}<b class="num">${sc(g.away.score)}</b></div>
      <div class="gm-r ${fin && !hw ? 'lose' : ''}">${logo(g.home.id)}${esc(g.home.abbr)}<b class="num">${sc(g.home.score)}</b></div>
    </button>`;
  }).join('') || '<p class="muted" style="margin:0">No games scheduled.</p>';
  const strip = $('#strip');
  if (strip.dataset.key !== html) { strip.innerHTML = html; strip.dataset.key = html; }
  const live = order.filter((g) => g.state === 'Live').length;
  const fin = order.filter((g) => g.state === 'Final').length;
  $('#scoresTitle').textContent = S.isToday && !S.loading ? 'Today\'s games' : `Games · ${dayLabel(S.loading || S.date)}`;
  $('#scoreMeta').textContent = S.loading ? '' : [live && `${live} live`, fin && `${fin} final`, order.length - live - fin && `${order.length - live - fin} later`].filter(Boolean).join(' · ');
}

function abCard(pk, ab, i = 0) {
  const g = game(pk);
  if (!g || !ab) return '';
  const p = ab.pitches[ab.pitches.length - 1];
  const zone = ab.pitches.length ? zoneSVG(ab.pitches, false) : '<div class="zone-empty">No pitches yet</div>';
  const say = ab.result
    ? `<b style="font-weight:600">${esc(ab.result.event)}.</b> <span class="muted">${esc(story(ab))}</span>`
    : `${esc(lastPitch(p))} <span class="muted">${esc(story(ab))}</span>`;
  const s = ab.batter.season;
  const fol = followsPlayer(ab.batter.id);
  return `<article class="card ab" data-game="${pk}">
    <div class="ab-top">
      <span class="sc">${logo(g.away.id)}${esc(g.away.abbr)} <span class="num">${g.away.score ?? 0}</span></span>
      <span class="sc">${logo(g.home.id)}${esc(g.home.abbr)} <span class="num">${g.home.score ?? 0}</span></span>
      <span class="inn"><span class="dot${i === 0 ? ' pulse' : ''}"></span>${esc(inningLabel(ab))}</span>
    </div>
    <div class="ab-mid">
      <div class="l">
        <div class="bat"><span data-player="${ab.batter.id}">${face(ab.batter.id, 48, ab.batter.name)}</span><div style="min-width:0"><div class="n" data-player="${ab.batter.id}">${fol ? '★ ' : ''}${esc(ab.batter.name)}</div><div class="m">${esc(ab.batter.today || 'First time up')}${ab.batter.today ? ' today' : ''}</div>${s ? `<div class="m faint">${esc(s.avg)} · ${s.hr} HR · ${esc(s.ops)} OPS</div>` : ''}</div></div>
        <div class="pit">vs ${face(ab.pitcher.id, 24, ab.pitcher.name)}<span><b>${esc(ab.pitcher.name)}</b>${ab.pitcher.pitches ? ` · ${ab.pitcher.pitches} pitches` : ''}</span></div>
      </div>
      ${zone}
    </div>
    <div class="count"><span class="c num">${ab.balls}–${Math.min(ab.strikes, 2)}</span>${lights(ab)}${diamond(ab.bases)}</div>
    <p class="ab-say" style="margin-bottom:0">${say}</p>
    <div class="ab-foot"><span>${ab.onDeck ? `On deck: ${esc(ab.onDeck.name)}` : '&nbsp;'}</span><button class="more" data-game="${pk}" style="color:var(--ink);font-weight:500">Open game</button></div>
  </article>`;
}
// Followed batters first, then the tensest spots.
function abOrder() {
  const weight = ([pk, ab]) => {
    const g = game(pk);
    const diff = Math.abs((g?.away.score ?? 0) - (g?.home.score ?? 0));
    const on = ['first', 'second', 'third'].filter((k) => ab.bases?.[k]).length;
    return (followsPlayer(ab.batter?.id) || followsTeam(ab.team?.id) ? 100 : 0) + (ab.inning || 0) * 2 + (diff <= 1 ? 8 : diff <= 3 ? 3 : 0) + on * 2;
  };
  return [...S.atbats].filter(([pk]) => game(pk)?.state === 'Live').sort((a, b) => weight(b) - weight(a));
}
function renderAtBats() {
  const list = abOrder();
  const sec = $('#absSec');
  if (!S.isToday || S.loading || !list.length) { sec.hidden = true; $('#abMeta').textContent = ''; return; }
  sec.hidden = false;
  const html = list.length ? list.map(([pk, ab], i) => abCard(pk, ab, i)).join('')
    : `<div class="card empty"><b>No games live right now</b>${(() => { const n = [...S.games.values()].filter((g) => g.state === 'Preview').sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0]; return n ? `Next first pitch at ${esc(timeLabel(n.start))}: ${esc(n.away.abbr)} at ${esc(n.home.abbr)}.` : 'Every at-bat shows up here, pitch by pitch.'; })()}</div>`;
  const el = $('#abs');
  if (el.dataset.key !== html) { el.innerHTML = html; el.dataset.key = html; }
  if (!list.length) $('#abMeta').textContent = '';
}

// ------------------------------------------------------------ HOMERS
function hrRow(h, i) {
  return `<div class="hr ${i === 0 && S.sort === 'new' ? 'now' : ''} ${S.fresh.has(h.id) ? 'fresh' : ''}" data-open="${esc(h.id)}" role="button" tabindex="0">
    <div class="fw">${face(h.batter.id, 44, h.batter.name)}<span class="tdot" style="background:${TC[h.team.id] || 'var(--ink-3)'}"></span></div>
    <div style="min-width:0">
      <div class="n">${esc(h.batter.name)}</div>
      <div class="m">${esc(kindShort(h))} · ${esc(h.team.abbr)} vs ${esc(h.opp.abbr)} · ${esc(timeLabel(h.t))}</div>
      <div class="m m2 num" style="letter-spacing:0">${h.ev ?? '—'} mph · ${h.la ?? '—'}° · ${h.parks != null ? `${h.parks}/30 parks` : 'parks soon'}</div>
    </div>
    <div class="d"><div class="v num">${h.dist ?? '—'}<small>ft</small></div>${h.video ? `<span class="c">${ICON.play}Clip</span>` : ''}</div>
    <div class="cols"><span class="num dist">${h.dist ?? '—'} ft</span><span class="num">${h.ev ?? '—'} mph</span><span class="num">${h.la ?? '—'}°</span><span class="num">${h.parks != null ? `${h.parks}/30` : '…'}</span></div>
    <div class="clip">${h.video ? `<span class="tag" style="height:28px;padding:0 10px;gap:5px">${ICON.play.replace('<svg', '<svg style="width:10px;height:10px"')}${esc((h.video.dur || 'Clip').replace(/^00:0?/, ''))}</span>` : ''}</div>
  </div>`;
}
const SORTS = { new: byTime, long: (a, b) => (b.dist || 0) - (a.dist || 0), hard: (a, b) => (b.ev || 0) - (a.ev || 0) };
function pills(name, opts, cur) {
  return `<div class="pills" role="group">${opts.map(([k, l, dot]) => `<button class="pbtn" data-${name}="${k}" aria-pressed="${cur === k}">${dot ? `<i style="background:${dot}"></i>` : ''}${l}</button>`).join('')}</div>`;
}
function board(title, sub, rows, empty = 'Nothing yet.') {
  return `<section class="card board"><div class="bh"><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
    ${rows.length ? rows.map((r, i) => `<div class="row2 ${r.hl ? 'hl' : ''}" ${r.attr ? `${r.attr} role="button" tabindex="0"` : ''}>${r.id ? face(r.id, 36, r.name) : `<span class="rk">${i + 1}</span>`}<div style="min-width:0"><div class="n">${esc(r.name)}</div><div class="m">${r.sub || ''}</div>${r.pct != null ? `<div class="bar"><i style="width:${clamp(r.pct, 0.04, 1) * 100}%"></i></div>` : ''}</div><div class="v num">${r.value}</div></div>`).join('') : `<div class="none">${esc(empty)}</div>`}
  </section>`;
}
function renderHomers() {
  $$('#homersSeg [data-seg]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.seg === S.seg)));
  if (S.loading && S.seg !== 'season') {
    const html = '<div class="card empty"><b>Loading…</b></div>';
    if ($('#homersBody').dataset.key !== html) { $('#homersBody').innerHTML = html; $('#homersBody').dataset.key = html; }
    $('#homersSub').textContent = '';
    return;
  }
  const ev = [...S.events.values()];
  const hrs = ev.filter((e) => e.isHR);
  const body = $('#homersBody');
  let html = '';
  if (S.seg === 'tonight') {
    $('#homersTitle').textContent = 'Home runs';
    $('#homersSub').textContent = hrs.length ? `${hrs.length} ${S.isToday ? 'so far today' : 'on the day'}. Tap one for the video and full breakdown.` : '';
    const list = [...hrs].sort(SORTS[S.sort]);
    html = pills('sort', [['new', 'Newest'], ['long', 'Longest'], ['hard', 'Hardest hit']], S.sort)
      + (list.length ? `<div class="card feed"><div class="feed-h"><span></span><span style="text-align:left">Player</span><span>Distance</span><span>Exit velo</span><span>Angle</span><span>Parks</span><span>Clip</span></div>${list.map(hrRow).join('')}</div>`
        : `<div class="card empty"><b>No home runs ${S.isToday ? 'yet' : 'this day'}</b>${S.isToday ? 'They show up here seconds after they land.' : ''}</div>`);
  } else if (S.seg === 'hits') {
    $('#homersTitle').textContent = 'All hits';
    const hits = ev.filter((e) => e.isHit && (S.kind === 'all' || e.kind === S.kind)).sort(SORTS[S.sort]);
    $('#homersSub').textContent = `${ev.filter((e) => e.isHit).length} hits. Singles, doubles, triples and homers as they happen.`;
    html = pills('kind', [['all', 'All'], ['single', 'Singles'], ['double', 'Doubles'], ['triple', 'Triples'], ['home_run', 'Homers']], S.kind)
      + (hits.length ? `<div class="card feed">${hits.slice(0, 200).map((e) => `<div class="row2" data-open="${esc(e.id)}" role="button" tabindex="0">${face(e.batter.id, 36, e.batter.name)}<div style="min-width:0"><div class="n">${esc(e.batter.name)}</div><div class="m"><span class="kdot k-${e.kind}"></span>${esc(kindLabel(e))} · ${esc(e.team.abbr)} vs ${esc(e.opp.abbr)} · ${esc(inningLabel(e))}</div></div><div class="v num">${e.ev ?? '—'}<small>mph</small></div></div>`).join('')}</div>` : '<div class="card empty"><b>No hits here yet</b></div>');
  } else if (S.seg === 'statcast') {
    $('#homersTitle').textContent = 'Statcast';
    $('#homersSub').textContent = 'The measurements behind every swing and pitch.';
    const bip = ev.filter((e) => e.ev || e.dist);
    const hard = bip.filter((e) => e.ev).sort((a, b) => b.ev - a.ev).slice(0, 8);
    const long = bip.filter((e) => e.dist).sort((a, b) => b.dist - a.dist).slice(0, 8);
    const almost = bip.filter((e) => !e.isHR && ((e.parks ?? 0) >= 1 || (e.parks == null && e.dist >= 385))).sort((a, b) => (b.parks ?? 0) - (a.parks ?? 0) || b.dist - a.dist).slice(0, 8);
    const per = {};
    hrs.forEach((e) => { per[e.batter.id] = per[e.batter.id] || { e, n: 0 }; per[e.batter.id].n++; });
    const multi = Object.values(per).filter((x) => x.n > 1).sort((a, b) => b.n - a.n);
    const evRow = (e, value, pct, sub) => ({ id: e.batter.id, name: e.batter.name, sub: `${esc(kindLabel(e))} · ${esc(e.team.abbr)}${sub ? ` · ${sub}` : ''}`, value, pct, hl: e.isHR, attr: `data-open="${esc(e.id)}"` });
    html = `<div class="boards" style="margin-top:var(--s2)">
      ${board('Hardest-hit balls', 'How fast the ball left the bat.', hard.map((e) => evRow(e, `${e.ev}<small>mph</small>`, (e.ev - 85) / ((hard[0]?.ev || 100) - 85), e.dist ? `${e.dist} ft` : '')))}
      ${board('Longest drives', 'Homers or not.', long.map((e) => evRow(e, `${e.dist}<small>ft</small>`, (e.dist - 300) / ((long[0]?.dist || 400) - 300), e.ev ? `${e.ev} mph` : '')))}
      ${board('Almost homers', 'Stayed in the park here, gone somewhere else.', almost.map((e) => evRow(e, e.parks != null ? `${e.parks}<small>/30</small>` : `${e.dist}<small>ft</small>`, e.parks != null ? e.parks / 30 : null, e.dist ? `${e.dist} ft` : '')), 'No near misses yet.')}
      ${board('Fastest pitches', '100 mph is elite.', S.pitches.slice(0, 8).map((p) => ({ id: p.pitcher.id, name: p.pitcher.name, sub: `${esc(p.team || '')} · ${esc(p.type || '')} to ${esc(p.batter.name || '')}`, value: `${p.mph}<small>mph</small>`, pct: (p.mph - 94) / ((S.pitches[0]?.mph || 100) - 94) })), 'Pitch speeds arrive a few seconds after each pitch.')}
      ${board('Fastest swings', 'Most big leaguers swing about 72 mph.', S.swings.slice(0, 8).map((w) => ({ id: w.batter.id, name: w.batter.name, sub: `${esc(w.team || '')} · ${esc(w.result || '')}`, value: `${w.mph}<small>mph</small>`, pct: (w.mph - 70) / ((S.swings[0]?.mph || 80) - 70), attr: `data-player="${w.batter.id}"` })), 'Bat speed arrives during games.')}
      ${board('Multi-homer games', 'Two in one game is a big night.', multi.map((x) => ({ id: x.e.batter.id, name: x.e.batter.name, sub: esc(x.e.team.abbr), value: `${x.n}<small>HR</small>`, hl: true, attr: `data-player="${x.e.batter.id}"` })), 'Nobody has two yet.')}
    </div>`;
  } else {
    $('#homersTitle').textContent = `Season ${(S.date || '').slice(0, 4)}`;
    $('#homersSub').textContent = 'The leaders, updated through tonight.';
    html = seasonHTML();
  }
  if (body.dataset.key !== html) { body.innerHTML = html; body.dataset.key = html; }
}
function seasonHTML() {
  const season = (S.date || '').slice(0, 4);
  if (!S.leaders || S.leaders.season !== season || Date.now() - S.leadersAt > 3 * 60e3) {
    if (!S.leadersLoading) {
      S.leadersLoading = true;
      fetch(`api/leaders?season=${season}`).then((r) => r.json()).then((d) => { S.leaders = d; S.leadersAt = Date.now(); })
        .catch(() => {}).finally(() => { S.leadersLoading = false; invalidate(); });
    }
    if (!S.leaders || S.leaders.season !== season) return '<div class="card empty"><b>Loading the leaders…</b></div>';
  }
  const todayHR = new Set(homers().map((e) => e.batter.id));
  const mk = (key, title, sub, unit) => {
    const rows = (S.leaders.cats?.[key] || []).slice(0, 10);
    const top = rows[0]?.value || 1;
    return board(title, sub, rows.map((l) => ({ id: l.id, name: l.name, sub: `${esc(l.abbr || '')}${key === 'homeRuns' && todayHR.has(l.id) && S.isToday ? ' · <b style="color:var(--accent);font-weight:600">homered today</b>' : ''}`, value: `${l.value}<small>${unit}</small>`, pct: l.value / top, attr: `data-player="${l.id}"` })));
  };
  return `<div class="boards" style="margin-top:var(--s2)">
    ${mk('homeRuns', 'Home runs', 'The home run race.', 'HR')}
    ${mk('hits', 'Hits', 'Reaching base on a batted ball.', 'H')}
    ${mk('runsBattedIn', 'Runs batted in', 'Runs that scored because of the batter.', 'RBI')}
    ${mk('stolenBases', 'Stolen bases', 'Taking the next base on a pitch.', 'SB')}
  </div>`;
}

// ------------------------------------------------------------ GAMES
function gameCard(g) {
  const off = isOff(g);
  const live = g.state === 'Live' && !/suspend/i.test(g.detail || ''), fin = g.state === 'Final' && !off, pre = g.state === 'Preview';
  const aw = g.away.score > g.home.score, hw = g.home.score > g.away.score;
  const n = [...S.events.values()].filter((e) => e.isHR && e.pk === g.pk).length;
  const ab = S.atbats.get(g.pk);
  const sc = (v) => (pre || off || v == null ? '' : v);
  const wp = g.wp != null && live ? (g.wp >= 50 ? `${g.home.abbr} ${Math.round(g.wp)}% to win` : `${g.away.abbr} ${Math.round(100 - g.wp)}% to win`) : '';
  return `<button class="card gcard" data-game="${g.pk}">
    <div class="gh">${live ? '<span class="dot"></span>' : ''}${esc(gameStatus(g))}${wp ? ` · ${esc(wp)}` : ''}${n ? `<span class="hrs" aria-label="${n} home runs">${'<i></i>'.repeat(Math.min(n, 6))}${n > 6 ? `+${n - 6}` : ''}</span>` : ''}</div>
    <div class="tr ${fin && !aw ? 'lose' : ''}">${logo(g.away.id)}<span class="nm">${esc(g.away.name || g.away.abbr)}</span><b class="num">${sc(g.away.score)}</b></div>
    <div class="tr ${fin && !hw ? 'lose' : ''}">${logo(g.home.id)}<span class="nm">${esc(g.home.name || g.home.abbr)}</span><b class="num">${sc(g.home.score)}</b></div>
    ${live && ab ? `<div class="now">${diamond(ab.bases)}<span><b>${esc(ab.batter.name)}</b> vs ${esc(ab.pitcher.name)} · ${ab.balls}–${Math.min(ab.strikes, 2)}, ${ab.outs} out</span></div>` : ''}
    ${pre ? `<div class="now"><span>${esc(g.venue?.name || '')}</span></div>` : ''}
  </button>`;
}
function renderGames() {
  const order = [...S.games.values()].sort((a, b) => ({ Live: 0, Preview: 1, Final: 2 }[a.state] ?? 3) - ({ Live: 0, Preview: 1, Final: 2 }[b.state] ?? 3) || Date.parse(a.start) - Date.parse(b.start));
  $('#gamesSub').textContent = S.loading ? 'Loading…' : `${dayLabel(S.date, true)} · ${order.length} game${order.length === 1 ? '' : 's'}. Tap one for every at-bat. Prices from every book are on the Odds tab.`;
  const html = S.loading ? '<div class="card empty"><b>Loading games…</b></div>'
    : order.map(gameCard).join('') || `<div class="card empty"><b>No games ${S.isToday ? 'today' : 'on this day'}</b>Pick another day from the Live tab.</div>`;
  const el = $('#gamesList');
  if (el.dataset.key !== html) { el.innerHTML = html; el.dataset.key = html; }
}

// ------------------------------------------------------------ FOLLOWING
function renderFollowing() {
  const body = $('#followBody');
  if (S.followData === null && S.follow.players.length) { refreshFollowing(); }
  if (!S.teamsList) loadTeams().then(invalidate);
  const players = (S.followData || []).map((p) => ({ ...p, live: liveStatus(p.id) }))
    .sort((a, b) => (b.live?.hot ? 2 : b.live ? 1 : 0) - (a.live?.hot ? 2 : a.live ? 1 : 0));
  const status = (p) => {
    if (p.live) return { text: p.live.text, hot: p.live.hot, pk: p.live.pk };
    const g = p.game;
    if (!g) return { text: 'No game today' };
    if (g.state === 'Live') return { text: gameStatus(g), dot: true, pk: g.pk };
    if (g.state === 'Preview') return { text: `Plays ${timeLabel(g.start)}`, pk: g.pk };
    return { text: gameStatus(g), pk: g.pk };
  };
  const cards = players.map((p) => {
    const st = status(p);
    const opp = p.game ? (p.game.away.id === p.teamId ? p.game.home : p.game.away) : null;
    const s = p.season || {};
    return `<div class="card fp" data-player="${p.id}" role="button" tabindex="0">
      ${face(p.id, 52, p.name)}
      <div style="min-width:0"><div class="n">${esc(p.name || S.follow.names[p.id] || 'Player')}</div><div class="m">${[p.abbr, p.pos, opp && `vs ${opp.abbr}`].filter(Boolean).map(esc).join(' · ')}</div></div>
      <span class="st ${st.hot ? 'hot' : ''}">${st.hot || st.dot ? '<span class="dot"></span>' : ''}${esc(st.text)}</span>
      <div class="line"><b class="num">${esc(p.line || (!p.game ? '—' : p.game.state === 'Final' ? (p.pos === 'P' ? 'Didn\'t bat' : 'Didn\'t play') : p.pos === 'P' ? (p.status === 'pitching' ? 'Pitching now' : 'Not in yet') : 'Not up yet'))}</b><span class="num">${p.pitching ? `${esc(p.pitching.era)} ERA · ${p.pitching.k} K` : s.avg ? `${esc(s.avg)} · ${s.hr} HR · ${esc(s.ops)} OPS` : ''}</span></div>
    </div>`;
  }).join('');
  const teams = S.teamsList || [];
  const mine = teams.filter((t) => followsTeam(t.id));
  const teamGames = [...S.games.values()].filter((g) => followsTeam(g.away.id) || followsTeam(g.home.id));
  const suggest = [...new Map(homers().map((e) => [e.batter.id, e])).values()].filter((e) => !followsPlayer(e.batter.id)).slice(0, 6);
  const html = `
    ${S.follow.players.length ? `<div class="fol">${cards || '<div class="card empty"><b>Loading your players…</b></div>'}</div>` : ''}
    ${suggest.length ? `<div class="card suggest" style="margin-top:12px"><h3>${S.follow.players.length ? 'More players to follow' : 'Start with tonight\'s home run hitters'}</h3><p>You'll see when they come up to bat, and get their homers first.</p>${suggest.map((e) => `<div class="row2">${face(e.batter.id, 36, e.batter.name)}<div style="min-width:0"><div class="n">${esc(e.batter.name)}</div><div class="m">${esc(e.team.abbr)} · ${e.dist ? `${e.dist} ft homer` : 'homered'}</div></div><button class="fbtn" data-follow="${e.batter.id}" data-name="${esc(e.batter.name)}">Follow</button></div>`).join('')}</div>` : ''}
    ${!S.follow.players.length && !suggest.length ? '<div class="card empty"><b>Follow your players</b>Tap any player, then Follow. You\'ll see when they\'re up to bat and get their homers first.</div>' : ''}
    <div class="card teams">
      <div class="sub-h" style="margin:0">Your teams<span>${mine.length ? `${mine.length} followed` : 'Tap a logo to follow'}</span></div>
      <div class="all">${teams.map((t) => `<button class="tm ${followsTeam(t.id) ? 'on' : ''}" data-team="${t.id}" aria-pressed="${followsTeam(t.id)}" title="${esc(t.name)}" aria-label="${esc(t.name)}">${logo(t.id, '', t.abbr)}</button>`).join('')}</div>
      ${S.follow.players.length || S.follow.teams.length ? `<button class="btn" data-act="share">${ICON.share}Share my lineup</button>` : ''}
    </div>
    ${teamGames.length ? `<div class="sec-h" style="margin-top:var(--s4)"><h2>Your teams today</h2></div><div class="games">${teamGames.map(gameCard).join('')}</div>` : ''}`;
  if (body.dataset.key !== html) { body.innerHTML = html; body.dataset.key = html; }
  if (typeof betsMineHook === 'function') betsMineHook(); // betting stack (odds.js / bets.js)
}

;
/* js/sheets.js */
'use strict';
/* Bing Bong Live — sheets: home run breakdown, player, live game, phone, import. */

const dlg = $('#dlg');
function openSheet(html, kind) {
  // Only one sheet is open at a time; forget what the others were tracking.
  if (kind !== 'game') { S.gameOpen = null; S.gameData = null; }
  if (kind !== 'event') S.eventOpen = null;
  if (kind !== 'player') S.playerOpen = null;
  $('#dlgBody').innerHTML = html;
  S.dlgKind = kind;
  if (!dlg.open) dlg.showModal();
  $('#dlgIn').scrollTop = 0;
}
function closeSheet() { if (dlg.open) dlg.close(); }
dlg.addEventListener('close', () => {
  $$('#dlgBody video').forEach((v) => v.pause());
  $('#dlgBody').innerHTML = '';
  S.gameOpen = null; S.gameData = null; S.dlgKind = null; S.eventOpen = null; S.playerOpen = null;
});
// Remember which innings are expanded in a game's at-bat log, so live refreshes don't collapse them.
$('#dlgBody').addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (!d.matches?.('details[data-key]') || !S.openInnings) return;
  if (d.open) S.openInnings.add(d.dataset.key); else S.openInnings.delete(d.dataset.key);
}, true);
const chartW = () => (isDesk() ? 640 : 360);
dlg.addEventListener('click', (ev) => { if (ev.target === dlg) closeSheet(); });
$('#dlgClose').addEventListener('click', closeSheet);
const kv = (k, v, x) => `<div><div class="k">${k}</div><div class="v num">${v ?? '—'}</div>${x ? `<div class="x">${x}</div>` : ''}</div>`;
const videoTag = (clip, { autoplay = false, muted = false } = {}) => `<div class="frame">${clip.thumb ? `<img class="poster" src="${esc(clip.thumb)}" alt="">` : ''}<video controls playsinline ${autoplay ? 'autoplay' : ''} ${muted ? 'muted loop' : ''} preload="metadata" ${clip.thumb ? `poster="${esc(clip.thumb)}"` : ''} src="${esc(clip.mp4)}" aria-label="${esc(clip.title || 'Home run clip')}"></video></div>`;
function wireVideos() {
  $$('#dlgBody video').forEach((v) => v.addEventListener('playing', () => { const p = v.parentElement.querySelector('.poster'); if (p) p.style.opacity = 0; }));
}

// ------------------------------------------------------------ one play, fully broken down
const eventMedia = (e, c, play) => (c
  ? `${videoTag(c, { autoplay: true, muted: !play })}${c.own ? '' : `<p class="wp-note">This play's clip isn't posted yet. This is ${esc(e.batter.name)}'s last homer, ${esc(dayLabel(c.date))}${c.opp ? ` vs ${esc(c.opp)}` : ''}.</p>`}`
  : `<div class="frame"><div class="noclip"><div>${face(e.batter.id, 96, e.batter.name)}MLB usually posts the video 10–20 minutes after the play. It will show up here.</div></div></div>`);
function eventDetailHTML(e) {
  const g = game(e.pk);
  const a = sprayAngle(e);
  const wall = a != null && e.dist >= 250 ? wallFn(g?.venue?.field)(clamp(a, -45, 45)) : null;
  const sim = e.ev && e.la != null && e.dist && e.la > 5 ? simulate(e.ev, e.la, e.dist) : null;
  const wpTeam = g ? (e.half === 'top' ? g.away : g.home).name : e.team.abbr;
  return `<p class="plain">${esc(plainLine(e) || e.desc)}${e.ev ? `<span class="muted">It left the bat at ${e.ev} mph, ${highway(e.ev)}.${sim ? ` It flew about ${Math.round(sim.apex)} feet high and hung in the air for about ${f1(sim.t)} seconds.` : ''}</span>` : ''}</p>
    ${sim ? flightSVG(e, wall, chartW()) : ''}
    <div class="facts">
      ${miniField(e) || '<span></span>'}
      <div>
        <div class="fact"><div class="k">Parks</div><div class="v num">${e.parks != null ? `${e.parks}/30` : e.isHR && S.isToday && e.live ? '…' : '—'}</div>${e.parks != null ? `<div class="parks" aria-hidden="true">${Array.from({ length: 30 }, (_, i) => `<i class="${i < e.parks ? '' : 'off'}"></i>`).join('')}</div>` : ''}</div>
        ${e.wp ? `<div class="fact"><div class="k">${esc(wpTeam)} win chance</div><div class="v num">${e.wp.added >= 0 ? '+' : ''}${e.wp.added} <span class="muted" style="font-weight:500">→ ${Math.round(e.wp.after)}%</span></div></div>` : ''}
      </div>
    </div>`;
}
const eventKvHTML = (e) => `${kv('xBA', e.xba != null ? e.xba.toFixed(3).replace(/^0/, '') : null, e.xba != null ? `A hit ${Math.round(e.xba * 100)}% of the time` : 'Expected batting average')}
  ${kv('Barrel', e.barrel == null ? null : e.barrel ? 'Yes' : 'No', 'Ideal speed and angle')}
  ${kv('Bat speed', e.bat ? `${e.bat} mph` : null, 'Average is about 72 mph')}
  ${kv('Pitch', e.pitchMph ? `${e.pitchMph} mph` : null, esc([e.pitchName, e.pitcher?.name && `from ${e.pitcher.name}`].filter(Boolean).join(' ')))}`;
// A play's numbers and clip keep arriving after it happens; fill them in while the sheet is open.
function updateEventSheet(e) {
  if (S.dlgKind !== 'event' || S.eventOpen !== e.id) return;
  const m = $('#evMedia');
  if (m && e.video && m.dataset.own !== '1') { m.innerHTML = eventMedia(e, { ...e.video, own: true }, false); m.dataset.own = '1'; wireVideos(); }
  const d = $('#evDetail'), k = $('#evKv');
  const dh = eventDetailHTML(e), kh = eventKvHTML(e);
  if (d && d.dataset.key !== dh) { d.innerHTML = dh; d.dataset.key = dh; }
  if (k && k.dataset.key !== kh) { k.innerHTML = kh; k.dataset.key = kh; }
}
async function openEvent(id, play = false) {
  const e = S.events.get(id) || T.events.get(id) || S.recap?.events?.get(id);
  if (!e) return;
  let clip = e.video ? { ...e.video, own: true } : null;
  const media = (c) => eventMedia(e, c, play);
  const tag = persona(e);
  const fol = followsPlayer(e.batter.id);
  openSheet(`
    <div class="hero-lab"><b><span class="dot"></span>${esc(kindLabel(e))}</b><span class="eyebrow">${esc(ago(e.t))} · ${esc(inningLabel(e))}</span></div>
    <div class="ev-grid">
      <div>
        <div id="evMedia" data-own="${clip ? '1' : '0'}">${media(clip)}</div>
        <div class="who-row">
          <span data-player="${e.batter.id}">${face(e.batter.id, 44, e.batter.name)}</span>
          <div style="min-width:0"><h2 id="dlgTitle" class="n" data-player="${e.batter.id}">${esc(e.batter.name)}</h2><div class="m">${esc(e.team.abbr)} vs ${esc(e.opp.abbr)} · ${esc(scoreStory(e))}${e.seasonHR ? ` · No. ${e.seasonHR} this season` : ''}</div></div>
          ${tag ? `<span class="tag">${esc(tag)}</span>` : ''}
        </div>
        <div class="big3">
          <div><div class="v num">${e.dist ?? '—'}</div><div class="l">Feet</div></div>
          <div><div class="v num">${e.ev ?? '—'}</div><div class="l">Exit mph</div></div>
          <div><div class="v num">${e.la != null ? `${e.la}°` : '—'}</div><div class="l">Launch</div></div>
        </div>
      </div>
      <div>
        <div class="card detail" id="evDetail" style="margin-top:var(--s3)">${eventDetailHTML(e)}</div>
      </div>
    </div>
    <div class="kv" id="evKv">${eventKvHTML(e)}</div>
    <p class="quote">“${esc(e.desc)}”</p>
    <div class="links">
      <button class="lbtn" data-follow="${e.batter.id}" data-name="${esc(e.batter.name)}">${fol ? '★ Following' : '☆ Follow'} ${esc(e.batter.name.split(' ').slice(-1)[0])}</button>
      <button class="lbtn" data-game="${e.pk}">Open the game</button>
      <a class="lbtn" href="https://baseballsavant.mlb.com/sporty-videos?playId=${encodeURIComponent(e.id)}" target="_blank" rel="noopener">Baseball Savant</a>
    </div>`, 'event');
  S.eventOpen = id;
  wireVideos();
  if (!clip) {
    const v = await latestClip(e.batter.id);
    if (S.eventOpen !== id || !v || !$('#evMedia') || $('#evMedia').dataset.own === '1') return;
    clip = v.playId === e.id ? { ...v, own: true } : { ...v, own: false };
    $('#evMedia').innerHTML = media(clip);
    $('#evMedia').dataset.own = clip.own ? '1' : '0';
    wireVideos();
  }
}

// ------------------------------------------------------------ player
async function openPlayer(id) {
  id = Number(id);
  openSheet('<h2 id="dlgTitle" class="sr-only">Player</h2><div class="empty"><b>Loading…</b></div>', 'player');
  S.playerOpen = id;
  let p;
  try {
    const r = await fetch(`api/player/${id}?season=${(S.date || '').slice(0, 4)}`);
    p = await r.json();
    if (!r.ok) throw new Error(p.error || r.status);
  } catch (err) {
    $('#dlgBody').innerHTML = `<div class="empty"><b>Couldn't load this player</b>${esc(err.message)}</div>`;
    return;
  }
  if (S.playerOpen !== id) return;
  const s = p.season || {};
  const avg = Number(s.avg);
  const pi = p.pitching;
  const pitcher = !!pi && (p.pos === 'P' || !s.ab);
  const ipNum = pi ? Number(String(pi.ip || '0').replace(/\.(\d)$/, (m, d) => `.${Math.round((d / 3) * 10)}`)) : 0;
  const mine = [...S.events.values()].filter((e) => e.batter.id === id).sort(byTime);
  const st = liveStatus(id);
  $('#dlgBody').innerHTML = `
    <div class="pl-head">${face(p.id, 72, p.name)}<div style="min-width:0">
      <h2 id="dlgTitle">${esc(p.name)}</h2>
      <div class="m">${[p.pos, p.team?.name, p.bats ? `Bats ${p.bats === 'L' ? 'left' : p.bats === 'R' ? 'right' : 'both'}` : '', p.age ? `Age ${p.age}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
    </div></div>
    <div class="links" style="margin-top:var(--s2)">
      <button class="btn" style="width:auto;padding:0 20px;margin:0" data-follow="${p.id}" data-name="${esc(p.name)}">${followsPlayer(p.id) ? '★ Following' : '☆ Follow'}</button>
      ${st ? `<button class="lbtn" data-game="${st.pk}">${esc(st.text)} · open game</button>` : ''}
    </div>
    <div id="plClip" class="dlg-sec"></div>
    ${!pitcher ? `<div class="kv">
      ${kv('Home runs', s.hr, s.hr && s.g ? `One every ${f1(s.g / s.hr)} games` : '')}
      ${kv('Batting avg', s.avg, avg ? `A hit in ${Math.round(avg * 100)}% of at-bats` : '')}
      ${kv('OPS', s.ops, Number(s.ops) >= 0.9 ? 'Star level' : Number(s.ops) >= 0.75 ? 'Above average' : 'On-base plus power')}
      ${kv('Hits', s.h, s.d != null ? `${s.d} doubles, ${s.t} triples` : '')}
    </div>` : ''}
    ${pi && (pitcher || p.pos === 'TWP') ? `<div class="kv">
      ${kv('ERA', pi.era, 'Runs allowed per 9 innings. Under 3.00 is excellent.')}
      ${kv('Strikeouts', pi.k, ipNum ? `${f1((pi.k / ipNum) * 9)} per 9 innings` : '')}
      ${kv('Record', pi.w != null ? `${pi.w}–${pi.l}` : null, pi.sv ? `${pi.sv} saves` : pi.gs ? `${pi.gs} starts` : '')}
      ${kv('WHIP', pi.whip, 'Walks + hits per inning. Under 1.10 is elite.')}
    </div>` : ''}
    ${pitcher ? '' : raceChart(p)}
    ${mine.length ? `<div class="dlg-sec"><h3 class="sub-h">${S.isToday ? 'Today' : esc(dayLabel(S.date))}</h3><div class="card feed">${mine.map((e) => `<div class="row2" data-open="${esc(e.id)}" role="button" tabindex="0">${face(e.batter.id, 36, e.batter.name)}<div style="min-width:0"><div class="n"><span class="kdot k-${e.kind}"></span>${esc(kindLabel(e))}</div><div class="m">${esc(inningLabel(e))} · ${esc(e.team.abbr)} vs ${esc(e.opp.abbr)}</div></div><div class="v num">${e.dist ?? e.ev ?? '—'}<small>${e.dist ? 'ft' : 'mph'}</small></div></div>`).join('')}</div></div>` : ''}`;
  // Their latest home run, playing.
  if (pitcher) return;
  const v = await latestClip(id);
  if (S.playerOpen !== id || !$('#plClip')) return;
  if (v) {
    $('#plClip').innerHTML = `<h3 class="sub-h">Latest home run<span>${esc(dayLabel(v.date))}${v.opp ? ` vs ${esc(v.opp)}` : ''}</span></h3>${videoTag(v, { autoplay: true, muted: true })}`;
    wireVideos();
    $('#plClip video')?.play().catch(() => {});
  }
}
function raceChart(p) {
  const log = (p.log || []).filter((g) => g.date);
  if (!log.length || !p.season?.hr) return '';
  let c = 0;
  const pts = log.map((g) => ({ d: g.date, v: (c += g.hr) }));
  const W = chartW(), max = Math.max(1, c), H = W < 500 ? 150 : 170, L = 30, R = 44, T = 14, B = 24;
  const X = (i) => L + (i / Math.max(1, pts.length - 1)) * (W - L - R);
  const Y = (v) => T + (1 - v / max) * (H - T - B);
  const d = pts.map((q, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(q.v).toFixed(1)}`).join(' ');
  const mon = (s) => new Date(`${s}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `<div class="card race"><h3 class="sub-h">Home run race<span>${pts.length} games</span></h3>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${c} home runs over ${pts.length} games">
      ${[0, Math.round(max / 2), max].filter((v, i, a) => a.indexOf(v) === i).map((v) => `<line class="ax" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
      <path class="ar" d="${d} L${X(pts.length - 1).toFixed(1)},${Y(0)} L${X(0)},${Y(0)} Z"/><path class="ln" d="${d}"/>
      <circle class="end" cx="${X(pts.length - 1)}" cy="${Y(c)}" r="5"/><text class="endlab" x="${X(pts.length - 1) + 10}" y="${Y(c) + 5}">${c}</text>
      <text x="${L}" y="${H - 4}">${esc(mon(pts[0].d))}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${esc(mon(pts[pts.length - 1].d))}</text>
    </svg></div>`;
}

// ------------------------------------------------------------ a live game: at-bat now, win probability, every at-bat
async function openGame(pk) {
  pk = Number(pk);
  S.gameOpen = pk;
  S.openInnings = null; // the first render opens the two latest innings
  S.knownInnings = null;
  openSheet('<h2 id="dlgTitle" class="sr-only">Game</h2><div class="empty"><b>Loading the game…</b></div>', 'game');
  await refreshGameSheet(pk);
}
let gameFetch = 0;
// partial: keep the header and at-bat as they are (they update pitch by pitch) and reload the chart and the log.
async function refreshGameSheet(pk, { partial = false } = {}) {
  const ticket = ++gameFetch;
  try {
    const r = await fetch(`api/game/${pk}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.status);
    if (S.gameOpen !== pk || S.dlgKind !== 'game' || ticket !== gameFetch) return;
    S.gameData = d;
    if (partial && $('#gvHead')) renderGameParts(); else renderGameSheet();
  } catch (err) {
    if (S.gameOpen === pk && S.dlgKind === 'game' && !partial) $('#dlgBody').innerHTML = `<h2 id="dlgTitle" class="sr-only">Game</h2><div class="empty"><b>Couldn't load this game</b>${esc(err.message)}</div>`;
  }
}
function atBatNowHTML(g, ab) {
  if (!ab || g.state !== 'Live') return '';
  const b = ab.batter, pi = ab.pitcher;
  return `<div id="abNow">
    <h3 class="sub-h">At bat<span>${esc(inningLabel(ab))} · ${ab.outs} out</span></h3>
    <div class="abx-who"><span data-player="${b.id}">${face(b.id, 44, b.name)}</span><div style="min-width:0"><div class="n" data-player="${b.id}">${followsPlayer(b.id) ? '★ ' : ''}${esc(b.name)}</div><div class="m">${esc(b.today ? `${b.today} today` : 'First time up')}${b.season ? ` · ${esc(b.season.avg)}, ${b.season.hr} HR` : ''}</div></div></div>
    <div class="pit" style="margin:-4px 0 0">vs ${face(pi.id, 24, pi.name)}<span><b data-player="${pi.id}">${esc(pi.name)}</b>${pi.pitches ? ` · ${pi.pitches} pitches` : ''}${pi.season?.era ? ` · ${esc(pi.season.era)} ERA` : ''}</span></div>
    <div class="abx-state"><span class="c num">${ab.balls}–${Math.min(ab.strikes, 2)}</span>${lights(ab)}${diamond(ab.bases)}</div>
    <div class="atbat-now">
      ${ab.pitches.length ? zoneSVG(ab.pitches, true) : '<div class="zone-empty" style="width:150px;height:180px">No pitches yet</div>'}
      <ol class="pl">${ab.pitches.map((p) => `<li><span class="i">${p.n}</span><span class="t">${esc(p.type || 'Pitch')}<span>${esc((p.call || '').replace(/ \(Blocked\)/, ''))}${p.count ? ` · ${esc(p.count)}` : ''}</span></span><span class="mph num">${p.mph ?? ''}</span></li>`).join('') || '<li><span></span><span class="t">Waiting on the first pitch</span><span></span></li>'}</ol>
    </div>
    <div class="legend"><span><i class="b"></i>Ball</span><span><i class="s"></i>Strike</span><span><i class="x"></i>In play</span><span class="faint">Catcher's view</span></div>
    <p class="ab-say">${esc(story(ab))}</p>
    <p class="matchup" id="matchup"></p>
    ${ab.onDeck ? `<p class="matchup">On deck: <b>${esc(ab.onDeck.name)}</b>${ab.inHole ? ` · In the hole: ${esc(ab.inHole.name)}` : ''}</p>` : ''}
  </div>`;
}
const matchupCache = new Map();
async function fillMatchup(ab) {
  if (!ab || !$('#matchup')) return;
  const key = `${ab.batter.id}:${ab.pitcher.id}`;
  if (!matchupCache.has(key)) matchupCache.set(key, fetch(`api/matchup?b=${ab.batter.id}&p=${ab.pitcher.id}`).then((r) => r.json()).catch(() => null));
  const m = await matchupCache.get(key);
  const el = $('#matchup');
  if (!el || S.gameData?.ab?.batter?.id !== ab.batter.id && S.atbats.get(S.gameOpen)?.batter?.id !== ab.batter.id) return;
  el.innerHTML = !m || !m.pa ? `First career meeting between ${esc(ab.batter.name)} and ${esc(ab.pitcher.name)}.`
    : `Career vs ${esc(ab.pitcher.name.split(' ').slice(-1)[0])}: <b>${m.h}-for-${m.ab}</b>${m.hr ? `, ${m.hr} HR` : ''}${m.k ? `, ${m.k} K` : ''}${m.bb ? `, ${m.bb} BB` : ''}.`;
}
function gameLiveHTML(g, ab) {
  if (isOff(g)) return `<h3 class="sub-h">${esc(gameStatus(g))}</h3><p class="plain">This game didn't happen. MLB will make it up on another date.</p>`;
  const now = atBatNowHTML(g, ab);
  if (now) return now;
  if (g.state === 'Final') {
    const aw = g.away.score > g.home.score;
    return `<h3 class="sub-h">Final</h3><p class="plain">${esc(aw ? g.away.name : g.home.name)} won ${Math.max(g.away.score, g.home.score)}–${Math.min(g.away.score, g.home.score)}.</p>`;
  }
  return `<h3 class="sub-h">${esc(gameStatus(g))}</h3><p class="muted">Every pitch shows up here once the game starts.</p>`;
}
function gameWpHTML(g, d) {
  if (!d.wp?.length) return '';
  const lead = g.wp != null ? (g.wp >= 50 ? `${g.home.abbr} ${Math.round(g.wp)}%` : `${g.away.abbr} ${Math.round(100 - g.wp)}%`) : '';
  return `<h3 class="sub-h">Win probability<span>${esc(lead)}</span></h3>${wpSVG(d.wp, g, d.log || [], chartW())}<p class="wp-note">${esc(wpNote(d.wp, g, d.log || []))}</p>`;
}
function gameLogHTML(g, d) {
  const log = d.log || [];
  if (!log.length) return '';
  const groups = groupLog(log, g);
  if (!S.openInnings) { S.openInnings = new Set(groups.slice(0, 2).map((gr) => gr.key)); S.knownInnings = new Set(groups.map((gr) => gr.key)); }
  for (const gr of groups) if (!S.knownInnings.has(gr.key)) { S.knownInnings.add(gr.key); S.openInnings.add(gr.key); } // a new inning opens itself
  return `<h3 class="sub-h">Every at-bat<span>${log.length} plate appearances</span></h3><div class="log">${groups.map((gr) => `<details data-key="${gr.key}" ${S.openInnings.has(gr.key) ? 'open' : ''}>
    <summary>${ICON.chev}${gr.half === 'top' ? 'Top' : 'Bottom'} ${gr.inning}<span class="sm">${esc(gr.team)} · ${esc(halfSummary(gr))}</span></summary>
    ${[...gr.items].reverse().map((x) => { const open = x.id && (S.events.has(x.id) || T.events.has(x.id)); return `<div class="pa" ${open ? `data-open="${esc(x.id)}" role="button" tabindex="0"` : ''}><span class="e ${x.kind === 'home_run' ? 'hr' : ''}">${esc(x.event)} · <span style="font-weight:500">${esc(x.batter.name)}</span></span><span class="sc num">${x.rbi ? `${esc(g.away.abbr)} ${x.score.away}–${x.score.home} ${esc(g.home.abbr)}` : ''}</span><span class="ds">${esc(x.desc.replace(/^.*?challenged \(pitch result\), call on the field was (overturned|confirmed): /, 'Challenge $1: '))}</span></div>`; }).join('')}
  </details>`).join('')}</div>`;
}
function renderGameSheet() {
  const d = S.gameData;
  if (!d) return;
  const g = S.games.get(d.game.pk) || d.game;
  const ab = g.state === 'Live' ? S.atbats.get(g.pk) || d.ab : null;
  const n = (d.log || []).filter((l) => l.kind === 'home_run').length;
  $('#dlgBody').innerHTML = `<div class="sheet">
    <h2 id="dlgTitle" class="sr-only">${esc(g.away.name || g.away.abbr)} at ${esc(g.home.name || g.home.abbr)}</h2>
    <div class="gv-head" id="gvHead">${gvHead(g)}</div>
    <div class="links" style="justify-content:center">
      <button class="lbtn" data-team="${g.away.id}">${followsTeam(g.away.id) ? '★' : '☆'} ${esc(g.away.abbr)}</button>
      <button class="lbtn" data-team="${g.home.id}">${followsTeam(g.home.id) ? '★' : '☆'} ${esc(g.home.abbr)}</button>
      ${n ? `<button class="lbtn" data-act="game-homers">${n} home run${n === 1 ? '' : 's'}</button>` : ''}
    </div>
    <div class="gv-grid">
      <div id="gvLive">${gameLiveHTML(g, ab)}</div>
      <div id="gvWp">${gameWpHTML(g, d)}</div>
      <div class="log-wrap" id="gvLog">${gameLogHTML(g, d)}</div>
    </div></div>`;
  fillMatchup(ab);
}
function renderGameParts() {
  const d = S.gameData;
  const g = S.games.get(d.game.pk) || d.game;
  $('#gvWp').innerHTML = gameWpHTML(g, d);
  $('#gvLog').innerHTML = gameLogHTML(g, d);
  updateGameSheet();
}
function gvHead(g) {
  const off = isOff(g), fin = g.state === 'Final' && !off;
  const aw = g.away.score > g.home.score;
  const sc = (v) => (off || v == null ? '–' : v);
  return `<div class="gv-team ${fin && !aw ? 'lose' : ''}">${logo(g.away.id)}<div><div class="a">${esc(g.away.name || g.away.abbr)}</div><div class="s num">${sc(g.away.score)}</div></div></div>
    <div class="gv-mid"><b>${g.state === 'Live' && !off ? '<span class="dot pulse"></span>' : ''}${esc(gameStatus(g))}</b>${esc(g.venue?.name || '')}</div>
    <div class="gv-team ${fin && aw ? 'lose' : ''}" style="flex-direction:row-reverse;text-align:right">${logo(g.home.id)}<div><div class="a">${esc(g.home.name || g.home.abbr)}</div><div class="s num">${sc(g.home.score)}</div></div></div>`;
}
// Pitch-by-pitch updates without rebuilding the sheet (keeps scroll and open innings).
function updateGameSheet() {
  if (!S.gameOpen || !S.gameData || S.dlgKind !== 'game' || !$('#gvHead')) return;
  const g = S.games.get(S.gameOpen) || S.gameData.game;
  const head = gvHead(g);
  if ($('#gvHead').dataset.key !== head) { $('#gvHead').innerHTML = head; $('#gvHead').dataset.key = head; }
  const ab = g.state === 'Live' ? S.atbats.get(S.gameOpen) : null;
  const html = gameLiveHTML(g, ab);
  if ($('#gvLive').dataset.key !== html) { $('#gvLive').innerHTML = html; $('#gvLive').dataset.key = html; fillMatchup(ab); }
}

// ------------------------------------------------------------ phone, import
async function openPhone() {
  let urls = [];
  try { urls = (await (await fetch('api/lan')).json()).urls || []; } catch { /* offline */ }
  const url = urls[0];
  openSheet(`<h2 id="dlgTitle">Open on your iPhone</h2>
    <p class="muted" style="margin:8px 0 0">Your iPhone needs to be on the same Wi-Fi as this Mac, and the app needs to stay running here.</p>
    ${url ? `<div class="qr" id="qr"></div><div class="url">${esc(url)}</div>` : '<div class="card empty" style="margin-top:var(--s3)"><b>No Wi-Fi address found</b>Connect this Mac to Wi-Fi and try again.</div>'}
    <ol class="steps">
      <li><b>1</b><span>Point your iPhone's camera at the code, or type the address into Safari.</span></li>
      <li><b>2</b><span>In Safari, tap Share, then <b style="all:unset;font-weight:600">Add to Home Screen</b>.</span></li>
      <li><b>3</b><span>Open Bing Bong Live from your Home Screen. It runs full-screen, like an app.</span></li>
    </ol>`, 'phone');
  if (!url) return;
  const draw = () => { try { new QRCode($('#qr'), { text: url, width: 200, height: 200, colorDark: '#0B0B0D', colorLight: '#FFFFFF' }); } catch { $('#qr').remove(); } };
  if (window.QRCode) return draw();
  const sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  sc.onload = draw;
  sc.onerror = () => $('#qr')?.remove();
  document.head.appendChild(sc);
}
async function openImport(imp) {
  let players = [];
  try { players = imp.players.length ? (await (await fetch(`api/players/today?ids=${imp.players.join(',')}`)).json()).players : []; } catch { /* names optional */ }
  openSheet(`<h2 id="dlgTitle">Add this lineup?</h2>
    <p class="muted" style="margin:8px 0 0">Someone shared ${imp.players.length ? `${imp.players.length} player${imp.players.length === 1 ? '' : 's'}` : ''}${imp.players.length && imp.teams.length ? ' and ' : ''}${imp.teams.length ? `${imp.teams.length} team${imp.teams.length === 1 ? '' : 's'}` : ''} with you.</p>
    ${players.length ? `<div class="card feed" style="margin-top:var(--s3)">${players.map((p) => `<div class="row2">${face(p.id, 36, p.name)}<div style="min-width:0"><div class="n">${esc(p.name || 'Player')}</div><div class="m">${esc(p.abbr || '')}</div></div><span></span></div>`).join('')}</div>` : ''}
    ${imp.teams.length ? `<div class="teams" style="padding:0;margin-top:var(--s2)"><div class="row">${imp.teams.map((t) => `<span class="tm">${logo(t)}</span>`).join('')}</div></div>` : ''}
    <button class="btn" data-act="import-yes">Add to my follows</button>
    <button class="lbtn" style="width:100%;justify-content:center;margin-top:8px" data-act="import-no">No thanks</button>`, 'import');
  S.importing = imp;
}

;
/* js/odds.js */
'use strict';
/* Bing Bong Live — odds: the Games tab "Odds" view (a board per game, line moves), the game odds sheet
   (line history chart, every book, Nevada links) and Edge Finder MLB.

   Informational by design: no alerts, no stakes, no urgency. Every model number is labeled an estimate.
   Data comes from the stream (bbl:snapshot, bbl:odds, bbl:move) and /api/odds?date= for other days.
   Every top-level name here starts with odds / ODDS_. */

// ------------------------------------------------------------ books
// Names and types for every book key in the spec. The server's list can rename them; links never come from it.
const ODDS_BOOKS = [
  { key: 'circa', name: 'Circa Sports', short: 'Circa', code: 'CIR', nv: true, sharp: true },
  { key: 'pin', name: 'Pinnacle', short: 'Pinnacle', code: 'PIN', sharp: true },
  { key: 'stn', name: 'Station Casinos', short: 'Station', code: 'STN', nv: true },
  { key: 'boom', name: "Boomer's", short: "Boomer's", code: 'BMR', nv: true },
  { key: 'czr', name: 'Caesars', short: 'Caesars', code: 'CZR', nv: true },
  { key: 'mgm', name: 'BetMGM', short: 'BetMGM', code: 'MGM', nv: true },
  { key: 'sp', name: 'South Point', short: 'S. Point', code: 'SP', nv: true },
  { key: 'wg', name: 'Westgate SuperBook', short: 'Westgate', code: 'WG', nv: true },
  { key: 'wynn', name: 'Wynn', short: 'Wynn', code: 'WYN', nv: true },
  { key: 'dk', name: 'DraftKings', short: 'DK', code: 'DK' },
  { key: 'fd', name: 'FanDuel', short: 'FanDuel', code: 'FD' },
];
// Verified Nevada pages. Boomer's and Wynn have no betting website, only their Nevada iPhone apps.
const ODDS_NV_LINK = {
  boom: 'https://apps.apple.com/us/app/boomers-sportsbook-nevada/id6749002754',
  wynn: 'https://apps.apple.com/us/app/wynn-sports-nevada/id6476514610',
  mgm: 'https://www.nv.betmgm.com/en/sports',
  czr: 'https://sportsbook.caesars.com/us/nv/bet',
  circa: 'https://www.circasports.com/',
  stn: 'https://stnsports.com/',
  wg: 'https://www.superbook.com/',
  sp: 'https://southpointcasino.com/',
};
const ODDS_NOT_BETTABLE = new Set(['cons', 'open']);
const ODDS_FLASH_MS = 2400;
const ODDS_MINUS = '−';

// ------------------------------------------------------------ state
const ODDS = {
  games: new Map(),     // pk -> O
  books: [],            // server book list, merged over ODDS_BOOKS
  moves: new Map(),     // id -> Move
  fetched: new Map(),   // date -> { at, ok }
  next: null,           // { date, games, priced }: the next day's slate, from today's odds
  flashed: new Map(),   // cell key -> ms it changed
  view: store.get('gamesView', 'odds'),
  sheetPk: null, sheetHist: null, sheetPaint: 0, sheetTimer: 0,
  chartMkt: store.get('oddsChart', 'ml'), chartBook: 'cons', chartAt: null,
  phoneBook: store.get('oddsBook', 'cons'), status: new Map(),
  mkt: store.get('oddsMkt', 'ml'),   // which market the board shows
  manual: {},           // pk -> book -> L: numbers you typed in at a window, yours alone
  keys: null,           // last season's run margins and totals
  filter: store.get('oddsFilter', 'all'), query: '',
  edgePaint: 0, edgeTimer: 0, edgeMkt: 'all',
  raf: 0, flashTimer: 0,
};

// ------------------------------------------------------------ small helpers
const oddsBook = (k) => ODDS.books.find((b) => b.key === k) || ODDS_BOOKS.find((b) => b.key === k) || { key: k, name: k, short: k, code: String(k).toUpperCase() };
const oddsBookName = (k) => ({ cons: 'Market', open: 'Open' }[k] || oddsBook(k).short);
const oddsBookFull = (k) => ({ cons: 'Market consensus', open: 'Opening line' }[k] || oddsBook(k).name);
const oddsBookCode = (k) => oddsBook(k).code || String(k).toUpperCase();
const oddsBookType = (k) => { const b = oddsBook(k); return b.nv ? 'NV' : b.sharp ? 'Sharp' : ['dk', 'fd'].includes(k) ? 'Online' : ''; };
const oddsTrim = (v) => String(Math.round(v * 100) / 100);
const oddsFmt = (o) => (o == null ? '—' : o > 0 ? `+${o}` : `${ODDS_MINUS}${Math.abs(o)}`);
const oddsFmtLine = (v) => (v == null ? '—' : v === 0 ? 'PK' : `${v > 0 ? '+' : ODDS_MINUS}${oddsTrim(Math.abs(v))}`);
const oddsSpoken = (s) => String(s).replace(new RegExp(ODDS_MINUS, 'g'), 'minus ').replace(/\+/g, 'plus ');
const oddsDec = (o) => (o == null ? null : o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o));
const oddsImp = (o) => (o == null ? null : o > 0 ? 100 / (o + 100) : Math.abs(o) / (Math.abs(o) + 100));
const oddsProbToAm = (p) => (p <= 0 || p >= 1 ? null : p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
// American odds on one continuous "how favored" scale: -145 -> 145, +110 -> 90. Differences are cents.
const oddsScale = (o) => (o == null ? null : o < 0 ? -o : 200 - o);
const oddsUnscale = (y) => (y >= 100 ? -Math.round(y) : Math.round(200 - y));
const oddsAgeMin = (ms) => (ms == null ? null : Math.max(0, Math.round((serverNow() - ms) / 60e3)));
function oddsAgo(ms) {
  const m = oddsAgeMin(ms);
  if (m == null) return '';
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  if (m < 360) return `${Math.floor(m / 60)} hr ago`;
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
const oddsOther = (side) => ({ home: 'away', away: 'home', over: 'under', under: 'over' }[side]);
const oddsIsPre = (g) => !!g && g.state === 'Preview' && !isOff(g);
// The game's prices, with any number you typed in at a window layered on top. Yours holds until that
// book's feed reports a fresher one, and it never leaves this device.
const oddsGame = (pk) => {
  const O = ODDS.games.get(Number(pk));
  const mine = ODDS.manual[Number(pk)];
  if (!O || !mine) return O || null;
  const books = { ...O.books };
  for (const [k, L] of Object.entries(mine)) {
    const fed = books[k];
    if (!fed || (L.seen || 0) >= (fed.seen || 0)) books[k] = { ...L, m: true };
  }
  return { ...O, books };
};
async function oddsLoadManual() {
  try { ODDS.manual = (await (await fetch('api/manual')).json()) || {}; } catch { /* offline */ }
}
async function oddsLoadKeys() {
  if (ODDS.keys) return ODDS.keys;
  try { ODDS.keys = await (await fetch('api/keys')).json(); } catch { ODDS.keys = null; }
  return ODDS.keys;
}

// One side of a book line: { line, odds }. Run lines are stored from the home side.
function oddsSide(L, mkt, side) {
  if (!L) return null;
  if (mkt === 'ml') { const o = L.ml?.[side === 'home' ? 0 : 1]; return o == null ? null : { line: null, odds: o }; }
  if (mkt === 'rl') { if (!L.rl || L.rl.line == null) return null; return side === 'home' ? { line: L.rl.line, odds: L.rl.odds?.[0] ?? null } : { line: -L.rl.line, odds: L.rl.odds?.[1] ?? null }; }
  if (mkt === 't') { if (!L.t || L.t.line == null) return null; return { line: L.t.line, odds: (side === 'over' ? L.t.odds?.[0] : L.t.odds?.[1]) ?? null }; }
  return null;
}
// Live display is a separate projection. Never feed it into opening/closing history or pregame models.
const oddsIsLive = (g) => !!g && g.state === 'Live' && !isOff(g) && !/suspend/i.test(g.detail || '');
function oddsLiveQuote(g, O, book, mkt, side) {
  if (!['ml', 'rl', 't'].includes(mkt) || !(mkt === 't' ? ['over', 'under'] : ['home', 'away']).includes(side)) return null;
  const L = O?.live?.[book], q = L?.quote_meta?.[mkt]?.[side];
  if (!q) return null;
  const stamp = (value) => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : NaN;
  const sourceAt = stamp(q.source_observed_at), receivedAt = stamp(q.received_at);
  const age = serverNow() - sourceAt;
  let freshness = 'FRESH';
  if (q.conflicted || q.freshness === 'CONFLICTED' || (Number.isFinite(sourceAt) && (sourceAt > serverNow() || sourceAt > receivedAt))) freshness = 'CONFLICTED';
  else if (['suspended', 'removed'].includes(q.market_status) || (g?.state === 'Live' && !oddsIsLive(g))) freshness = 'SUSPENDED';
  else if (!oddsIsLive(g) || L.is_live !== true || q.is_live !== true || q.market_status !== 'active' || !Number.isFinite(sourceAt) || !Number.isFinite(receivedAt) || !Number.isFinite(q.max_age_ms) || q.max_age_ms <= 0 || !Number.isFinite(q.american_odds) || Math.abs(q.american_odds) < 100 || (mkt !== 'ml' && !Number.isFinite(q.line_value))) freshness = 'UNVERIFIED';
  else if (age > q.max_age_ms || q.freshness === 'STALE') freshness = 'STALE';
  else if (q.actionable !== true || q.freshness !== 'FRESH') freshness = 'UNVERIFIED';
  return { line: mkt === 'ml' ? null : q.line_value ?? null, odds: q.american_odds ?? null, book,
    freshness, actionable: freshness === 'FRESH', seen: Number.isFinite(sourceAt) ? sourceAt : null,
    source_observed_at: q.source_observed_at, source: q.source || L.source || L.src || null, provider_received_at:q.provider_received_at || null,
    feedOnly:freshness==='UNVERIFIED' && (q.source || q.src)==='sharp' && q.timestamp_kind==='FEED_DELIVERY' && q.market_status==='active' && q.is_live===true && q.reason_code==='MISSING_SOURCE_TIMESTAMP' };
}
function oddsLiveBest(g, O, mkt, side) {
  let best = null;
  for (const book of Object.keys(O?.live || {})) {
    if (ODDS_NOT_BETTABLE.has(book)) continue;
    const p = oddsLiveQuote(g, O, book, mkt, side);
    if (p?.actionable && (!best || oddsBetter(mkt, side, p, best))) best = p;
  }
  return best;
}
function oddsLiveCell(g, O, mkt, side, book, best = null, actionable = true) {
  const p = oddsLiveQuote(g, O, book, mkt, side);
  if (!p) return '<span class="odds-px na">—<small>Live unavailable</small></span>';
  const { main, sub } = oddsTwoLine(mkt, side, p);
  const state = p.feedOnly ? 'Feed quote' : p.actionable ? 'Live' : p.freshness.charAt(0) + p.freshness.slice(1).toLowerCase();
  const isBest = !!(p.actionable && best && (best.book === book || (p.odds === best.odds && (mkt === 'ml' || p.line === best.line))));
  const label = `${oddsBookFull(book)}, ${oddsWho(g, mkt, side)} ${oddsSpokenPrice(mkt, side, p)}, live ${state.toLowerCase()}`;
  const inner = `<span class="num">${esc(main)}</span>${sub ? `<small class="num">${esc(sub)}</small>` : ''}<small>${esc(state)}${isBest ? ' · Best' : ''}</small>`;
  if (!actionable || !p.actionable || ODDS_NOT_BETTABLE.has(book)) return oddsHandoff(g,O?.live?.[book],mkt,side,book,label,`<span class="odds-px na${p.actionable ? '' : ' old'}" aria-label="${esc(label)}">${inner}</span>`);
  return oddsHandoff(g,O?.live?.[book],mkt,side,book,label,`<button type="button" class="odds-px${isBest ? ' best' : ''}" data-odds-bet="${g.pk}|${mkt}|${side}|${book}" aria-label="${esc(label + '. Opens a bet slip.')}" data-fk="live${g.pk}${book}${mkt}${side}">${inner}</button>`);
}
// Better for the bettor: the better number first, then the better price.
function oddsBetter(mkt, side, a, b) {
  if (!b) return true;
  if (!a) return false;
  if (mkt !== 'ml' && a.line !== b.line) return mkt === 't' ? (side === 'over' ? a.line < b.line : a.line > b.line) : a.line > b.line;
  return oddsDec(a.odds) > oddsDec(b.odds);
}
// Receipt proves delivery; only a valid upstream quote clock proves quote freshness.
const oddsStamp = (v) => typeof v === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(v) ? Date.parse(v) : NaN;
function oddsQuote(L, mkt, side) {
  const p = oddsSide(L, mkt, side);
  if (!p) return null;
  const q = L?.quote_meta?.[mkt]?.[side], at = oddsStamp(q?.source_observed_at), received = oddsStamp(q?.received_at);
  let freshness = 'FRESH';
  if (q?.conflicted || q?.freshness === 'CONFLICTED' || (Number.isFinite(at) && (at > serverNow() || at > received))) freshness = 'CONFLICTED';
  else if (['suspended', 'removed'].includes(q?.market_status)) freshness = 'SUSPENDED';
  else if (!q || L.m || q.is_live !== false || q.market_status !== 'active' || !Number.isFinite(at) || !Number.isFinite(received) || !Number.isFinite(q.max_age_ms) || q.max_age_ms <= 0 || !Number.isFinite(q.american_odds) || Math.abs(q.american_odds) < 100 || q.american_odds !== p.odds || (mkt !== 'ml' && (!Number.isFinite(q.line_value) || q.line_value !== p.line))) freshness = 'UNVERIFIED';
  else if (serverNow() - at > q.max_age_ms || q.freshness === 'STALE') freshness = 'STALE';
  else if (q.freshness === 'AGING' || (Number.isFinite(q.fresh_for_ms) && q.fresh_for_ms > 0 && serverNow() - at > q.fresh_for_ms)) freshness = 'AGING';
  else if (q.freshness !== 'FRESH' || q.actionable !== true) freshness = 'UNVERIFIED';
  return { ...p, freshness, actionable: freshness === 'FRESH' || freshness === 'AGING', seen: Number.isFinite(at) ? at : null,   // Aging is usable, labelled, as on NFL/NCAAF
    source: q?.source || q?.src || L?.market_sources?.[mkt] || L?.src || null,
    provider_received_at:q?.provider_received_at || null, feedOnly:freshness==='UNVERIFIED' && (q?.source || q?.src)==='sharp' && q?.timestamp_kind==='FEED_DELIVERY' && q?.market_status==='active' && q?.is_live===false && q?.reason_code==='MISSING_SOURCE_TIMESTAMP',
    source_observed_at: q?.source_observed_at || null, reason_code: q?.reason_code || (Number.isFinite(at) ? freshness : 'SOURCE_TIME_UNAVAILABLE') };
}
function oddsPairFresh(L, mkt) {
  const sides = mkt === 't' ? ['over', 'under'] : ['home', 'away'];
  const a = oddsQuote(L, mkt, sides[0]), b = oddsQuote(L, mkt, sides[1]);
  return !!(a?.actionable && b?.actionable && a.source && a.source === b.source && a.source_observed_at === b.source_observed_at && (mkt === 'ml' || (mkt === 't' ? a.line === b.line : a.line === -b.line)));
}
const oddsStale = (L) => !['ml', 'rl', 't'].some((m) => (m === 't' ? ['over', 'under'] : ['home', 'away']).some((sd) => oddsQuote(L, m, sd)?.actionable));
const oddsStateLabel = (p) => p?.feedOnly ? 'Feed quote' : ({ FRESH: 'Fresh', AGING: 'Aging', STALE: 'Stale', UNVERIFIED: 'Unverified', SUSPENDED: 'Suspended', CONFLICTED: 'Conflict' }[p?.freshness] || 'Unavailable');
function oddsQuoteNote(p) {
  if(p?.feedOnly) return `WebSocket feed quote · delivered ${oddsAgo(oddsStamp(p.provider_received_at))} · sportsbook observation time unavailable`;
  return p ? `${oddsStateLabel(p)} · ${p.source || 'Source unavailable'} · ${p.seen ? 'source ' + oddsAgo(p.seen) : 'source time unavailable'}` : 'No quote supplied';
}
// The bettable books with a price, in the display order.
function oddsBookKeys(O) {
  const have = Object.keys(O?.books || {}).filter((k) => !ODDS_NOT_BETTABLE.has(k));
  const order = [...ODDS.books.map((b) => b.key), ...ODDS_BOOKS.map((b) => b.key)];
  return have.sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)));
}
// Best price for one side, at the market's number when any book hangs it (same-number comparisons), else anywhere.
function oddsBest(O, mkt, side) {
  const want = mkt === 'ml' ? null : oddsSide(oddsMarket(O).L, mkt, side)?.line ?? null;
  let best = null, bestAt = null;
  for (const k of oddsBookKeys(O)) {
    const L = O.books[k];
    if (oddsStale(L)) continue;
    const p = oddsQuote(L, mkt, side);
    if (!p?.actionable) continue;
    if (!best || oddsBetter(mkt, side, p, best)) best = { ...p, book: k };
    if (want != null && p.line === want && (!bestAt || oddsDec(p.odds) > oddsDec(bestAt.odds))) bestAt = { ...p, book: k };
  }
  return bestAt || best;
}
// The market line on the board: consensus, else Pinnacle, else Circa.
function oddsMarket(O) {
  const b = O?.books || {};
  if (b.cons) return { L: b.cons, key: 'cons' };
  for (const k of ['pin', 'circa']) if (b[k]) return { L: b[k], key: k };
  const k = oddsBookKeys(O)[0];
  return k ? { L: b[k], key: k } : { L: null, key: null };
}
// Exposed for the bet slip: one book's current price for one side.
function oddsPriceAt(pk, mkt, side, book) {
  const O = oddsGame(pk), g = S.games.get(Number(pk));
  if (!oddsIsPre(g)) { const p = oddsLiveQuote(g, O, book, mkt, side); return p?.actionable ? p : null; }
  const f5 = String(mkt).startsWith('f5');
  const L = (f5 ? O?.f5 : O?.books)?.[book];
  const p = oddsQuote(L, f5 ? mkt.slice(2) || 'ml' : mkt, side);
  return !ODDS_NOT_BETTABLE.has(book) && p?.actionable ? { ...p, book } : null;
}

// ------------------------------------------------------------ data in
function oddsSetBooks(list) {
  if (!Array.isArray(list) || !list.length) return;
  ODDS.books = list.map((b) => {
    const d = ODDS_BOOKS.find((x) => x.key === b.key) || {};
    return { ...d, ...b, code: d.code || String(b.short || b.key).slice(0, 4).toUpperCase() };
  });
}
// Every price the screen can show, as text, so a change can flash exactly the cell that moved.
function oddsCells(O) {
  const out = {};
  if (!O) return out;
  const m = oddsMarket(O).L;
  const sides = { ml: ['home', 'away'], rl: ['home', 'away'], t: ['over', 'under'] };
  for (const [mkt, ss] of Object.entries(sides)) {
    for (const s of ss) {
      const p = oddsSide(m, mkt, s);
      out[`m|${mkt}|${s}`] = p ? `${p.line}|${p.odds}` : '';
      const b = oddsBest(O, mkt, s);
      out[`b|${mkt}|${s}`] = b ? `${b.line}|${b.odds}|${b.book}` : '';
      for (const k of Object.keys(O.books || {})) {
        const q = oddsSide(O.books[k], mkt, s);
        out[`k|${k}|${mkt}|${s}`] = q ? `${q.line}|${q.odds}` : '';
      }
    }
  }
  return out;
}
function oddsPut(O, flash) {
  if (!O || O.pk == null) return;
  const pk = Number(O.pk);
  const prev = ODDS.games.get(pk);
  if (flash && prev) {
    const a = oddsCells(prev), b = oddsCells(O), now = Date.now();
    let any = false;
    for (const k of Object.keys(b)) if (a[k] !== undefined && a[k] !== b[k] && b[k] !== '') { ODDS.flashed.set(`${pk}|${k}`, now); any = true; }
    if (any) { clearTimeout(ODDS.flashTimer); ODDS.flashTimer = setTimeout(oddsRepaint, ODDS_FLASH_MS + 60); }
  }
  ODDS.games.set(pk, O);
  for (const mv of O.moves || []) if (mv?.id != null) ODDS.moves.set(mv.id, mv);
  if (ODDS.sheetPk === pk && ODDS.sheetHist) oddsHistAppend(ODDS.sheetHist, O);
}
function oddsLoad(d, flash) {
  if (!d) return;
  if (d.sources || d.coverage || d.refresh) ODDS.status.set(d.date || S.date, { sources: d.sources, coverage: d.coverage, refresh: d.refresh });
  if ('next' in d) ODDS.next = d.next || null; // only today's odds carry it: the next day's slate and how much of it is priced
  oddsSetBooks(d.books);
  const games = d.games || {};
  for (const O of Array.isArray(games) ? games : Object.values(games)) oddsPut(O, flash);
  for (const mv of d.moves || []) if (mv?.id != null) ODDS.moves.set(mv.id, mv);
}
// Class, inline delay and spoken note for a flashing cell. Redraws resume the animation instead of restarting it.
function oddsFlash(pk, ...keys) {
  let at = null;
  for (const k of keys) { const t = ODDS.flashed.get(`${pk}|${k}`); if (t != null && (at == null || t > at)) at = t; }
  const age = at == null ? Infinity : Date.now() - at;
  if (age >= ODDS_FLASH_MS) { for (const k of keys) ODDS.flashed.delete(`${pk}|${k}`); return { cls: '', style: '', label: '' }; }
  return { cls: ' tick', style: ` style="animation-delay:-${Math.round(age)}ms"`, label: ' Just moved.' };
}

oddsLoadManual();
document.addEventListener('bbl:snapshot', (ev) => {
  const d = ev.detail;
  if (!d?.odds) return;
  oddsLoad(d.odds, true);
  if (d.date) ODDS.fetched.set(d.date, { at: Date.now(), ok: true });
  oddsRepaint();
});
document.addEventListener('bbl:odds', (ev) => {
  oddsPut(ev.detail, true);
  oddsRepaint();
  if (ev.detail && Number(ev.detail.pk) === ODDS.sheetPk) oddsSheetRefresh();
});
document.addEventListener('bbl:move', (ev) => {
  const mv = ev.detail;
  if (mv?.id == null) return;
  ODDS.moves.set(mv.id, mv);
  const O = ODDS.games.get(Number(mv.pk));
  if (O) O.moves = [...(O.moves || []).filter((x) => x.id !== mv.id), mv];
  oddsRepaint();
});

// Other days (and today, if the snapshot came without odds): fetch once, retry a failure after a minute.
async function oddsFetchDay(date, force = false) {
  const f = ODDS.fetched.get(date);
  if (!date || f?.busy || (!force && f && (f.ok || Date.now() - f.at < 60e3))) return;
  ODDS.fetched.set(date, { at: Date.now(), busy: true, ok: !!f?.ok });
  oddsRepaint();
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 18000);
  try {
    const r = await fetch(`api/odds?date=${encodeURIComponent(date)}${force ? '&refresh=1' : ''}`, { signal: controller.signal });
    if (!r.ok) throw new Error('Refresh unavailable');
    oddsLoad(await r.json(), !!force);
    ODDS.fetched.set(date, { at: Date.now(), ok: true });
  } catch {
    ODDS.fetched.set(date, { at: Date.now(), ok: !!f?.ok, error: 'Refresh unavailable. Existing quote status is unchanged.' });
  } finally { clearTimeout(timer); oddsRepaint(); }
}

// ------------------------------------------------------------ repaint scheduling
function oddsRepaint() {
  if (ODDS.raf) return;
  ODDS.raf = requestAnimationFrame(() => {
    ODDS.raf = 0;
    if (S.tab === 'odds') oddsGamesHook();
    if (S.tab === 'live') oddsStripRender();
    if (S.dlgKind === 'edges') oddsEdgeRefresh();
    if (S.dlgKind === 'odds') oddsSheetRefresh();
  });
}
// Replace a container's HTML only when it changed, keeping keyboard focus on the same control.
function oddsSwap(el, html) {
  if (!el || el.dataset.key === html) return;
  const f = document.activeElement;
  const fk = f && el.contains(f) ? f.dataset.fk : null;
  const selection = fk && typeof f.selectionStart === 'number' ? [f.selectionStart, f.selectionEnd] : null;
  const scrolls = [...el.querySelectorAll('.odds-btwrap')].map((box) => box.scrollLeft);
  // update in place (BoardMorph, design/linesboard.js): unchanged prices and rows are left untouched
  if (typeof BoardMorph === 'function' && el.firstChild) BoardMorph(el, html); else el.innerHTML = html;
  el.dataset.key = html;
  if (fk) { const next = el.querySelector(`[data-fk="${CSS.escape(fk)}"]`); next?.focus({ preventScroll: true }); if (selection && next?.setSelectionRange) try { next.setSelectionRange(...selection); } catch {} }
  el.querySelectorAll('.odds-btwrap').forEach((box, i) => { box.scrollLeft = scrolls[i] || 0; });
}

// ------------------------------------------------------------ Games tab: Scores | Odds
function oddsGamesHook() {
  const host = $('#oddsHost');
  if (!host) return;
  const day = S.loading || S.date;
  if (day && !S.loading) oddsFetchDay(day);
  // The Odds tab is its own view now (it used to be a Scores | Odds switch inside Games).
  if (!host.dataset.ready) { host.dataset.ready = '1'; host.innerHTML = '<div id="oddsView" class="odds-view"></div>'; }
  oddsSwap($('#oddsView'), oddsViewHTML());
}

function oddsDayGames() {
  return [...S.games.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.pk - b.pk);
}
function oddsViewHTML() {
  const games = oddsDayGames(), f = ODDS.fetched.get(S.date), mkt = ODDS.mkt;
  const refresh = ODDS.status.get(S.date)?.refresh, busy = f?.busy || refresh?.in_progress;
  const dayPending = !!S.loading || !S.date; // No selected day exists before the initial snapshot.
  const cooldown = Number.isFinite(refresh?.next_allowed_at) && refresh.next_allowed_at > serverNow();
  const head = `<div class="odds-workspace-head"><div><p class="odds-kicker">MLB · Prices & movement</p><h1>MLB market board</h1></div>${S.me?.role === 'owner' ? `<button type="button" class="odds-refresh" data-odds-refresh data-fk="refresh" ${busy || dayPending ? 'disabled aria-busy="true"' : cooldown ? 'disabled' : ''}>${busy ? 'Refreshing…' : cooldown ? `Refresh in ${Math.ceil((refresh.next_allowed_at - serverNow()) / 1000)}s` : 'Refresh odds'}</button>` : '<span class="odds-auto-note">Updates automatically</span>'}</div>`;
  if (dayPending) return `${head}<div class="card empty" role="status"><b>Loading this day’s games…</b></div>`;
  if (!games.length) return `${head}<div class="card empty"><b>No games ${S.isToday ? 'today' : 'on this day'}</b>Choose another day above.</div>${oddsNextHTML([])}`;
  const shown = games.filter((g) => oddsPasses(g) && oddsMatches(g));
  const live = shown.filter((g) => g.state === 'Live' && !isOff(g));
  const soon = shown.filter(oddsIsPre);
  const done = shown.filter((g) => g.state === 'Final' || isOff(g));
  const block = (list) => { const best = list.some((g) => oddsIsPre(g) || (oddsIsLive(g) && mkt !== 'f5')); return `<div class="card odds-brd">${oddsRowHead(mkt, best)}${list.map((g) => oddsRow(g, mkt, best)).join('')}</div>${oddsBoardTable(list, mkt)}`; };
  const section = (title, list) => list.length ? `<div class="odds-grp"><h2>${esc(title)}</h2><span>${list.length} game${list.length === 1 ? '' : 's'}</span></div>${block(list)}` : '';
  const wasOpen = document.getElementById('oddsDone')?.open;
  const contextOpen = document.getElementById('oddsContext')?.open;
  return `${head}${oddsOverview(games, mkt)}<div class="odds-toolbar">${oddsMktSeg(mkt)}${oddsFilterBar(games)}</div>${typeof mlbVasBlock === 'function' ? mlbVasBlock(games) : ''}
    ${f?.error ? `<p class="odds-health" role="status">${esc(f.error)} <button type="button" class="odds-link" data-odds-refresh>Retry</button></p>` : oddsRefreshFeedback(refresh)}
    <div class="odds-lay"><div class="odds-boards">${typeof MyBooks !== 'undefined' && MyBooks.viewBarHTML ? `<div class="odds-bkv">${MyBooks.viewBarHTML([...ODDS.books, ...ODDS_BOOKS].filter((b, i, a) => a.findIndex((x) => x.key === b.key) === i))}</div>` : ''}
      ${section('Live', live)}${section(S.isToday ? 'Up next' : 'Scheduled', soon)}${oddsNextHTML(soon)}
      ${done.length ? `<details class="odds-done" id="oddsDone"${wasOpen || (!live.length && !soon.length) ? ' open' : ''}><summary class="odds-grp"><h2>Final & off board</h2><span>${done.length} · recorded prices ${ICON.chev}</span></summary>${block(done)}</details>` : ''}
      ${!shown.length ? `<div class="card empty"><b>No matching games</b>${ODDS.query ? `No team matches “${esc(ODDS.query)}”.` : 'This filter has no games on this day.'}<button type="button" class="lbtn" data-odds-reset>Clear filters</button></div>` : ''}
    </div></div>
    <p class="odds-board-guide">${mkt === 'f5' ? 'First five innings moneyline. ' : ''}Fresh and aging book prices open a ticket (aging ones are labelled). Stale and unverified prices are reference only.<span class="odds-wide-guide"> Scroll across for every book →</span></p>
    ${oddsSourceStatus()}<details class="odds-context" id="oddsContext"${contextOpen ? ' open' : ''}><summary>Market analysis <span>Recorded moves · price comparisons ${ICON.chev}</span></summary><div>${S.isToday || (ODDS.next?.date && S.date === ODDS.next.date) ? oddsEdgeEntry() : ''}${oddsMovesHTML(games)}<button type="button" class="odds-link" data-bets-books>Sportsbook links ↗</button></div></details>`;
}
/* Once today has nothing left to bet pregame (every game under way or final, or no games at all), point at the next
   day's board: its lines are priced ahead, as soon as books post them. */
function oddsNextHTML(soon) {
  const n = ODDS.next;
  if (!S.isToday || soon.length || !n?.date || !n.games) return '';
  const count = `${n.games} game${n.games === 1 ? '' : 's'}`;
  const sub = n.priced ? `${n.priced === n.games ? count : `${n.priced} of ${count}`} priced` : `${count} · lines not posted yet`;
  const label = typeof dayLabel === 'function' ? dayLabel(n.date, true) : n.date;
  return `<div class="card odds-next"><div><b>Next up · ${esc(label)}</b><span>${esc(sub)}</span></div><button type="button" class="lbtn" data-day="${esc(n.date)}" data-to="odds" data-fk="next-day">See the board</button></div>`;
}
const ODDS_FILTERS = [['all', 'All games'], ['moving', 'Moving'], ['public', 'Public heavy'], ['mine', 'My bets']];

function oddsPasses(g) {
  const f = ODDS.filter;
  if (f === 'all') return true;
  const O = oddsGame(g.pk);
  if (f === 'moving') {
    const open = O?.open, now = oddsMarket(O).L;
    if (!open || !now) return false;
    const ml = open.ml?.[0] != null && now.ml?.[0] != null ? Math.abs(oddsScale(now.ml[0]) - oddsScale(open.ml[0])) : 0;
    const t = open.t?.line != null && now.t?.line != null ? Math.abs(now.t.line - open.t.line) : 0;
    return ml >= 15 || t >= 0.5 || (O?.moves || []).length > 0;
  }
  if (f === 'public') {
    const sp = O?.splits?.[ODDS.mkt] || O?.splits?.ml;
    return !!sp && (sp.tix >= 65 || sp.tix <= 35);
  }
  if (f === 'mine') return typeof BETS !== 'undefined' && (BETS.list || []).some((b) => b.status === 'open' && (b.legs || []).some((l) => Number(l.pk) === Number(g.pk)));
  return true;
}
function oddsMatches(g) {
  const q = ODDS.query.trim().toLowerCase();
  if (!q) return true;
  return ['home', 'away'].some((s) => { const t = oddsTeam(g, s); return [t.name, t.abbr, t.short].some((x) => String(x || '').toLowerCase().includes(q)); });
}
function oddsFilterBar(games) {
  const opts = ODDS_FILTERS.map(([f, label]) => `<option value="${f}"${ODDS.filter === f ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const keys = [...new Set([...ODDS.books, ...ODDS_BOOKS].map((b) => b.key))].filter((k) => !ODDS_NOT_BETTABLE.has(k));
  return `<div class="odds-ctrl"><label class="odds-select-label"><span class="odds-control-label">Show</span><select id="oddsGameFilter" data-fk="filter">${opts}</select></label><label class="odds-select-label odds-book-select"><span class="odds-control-label">Book</span><select id="oddsBookPick" data-fk="book"><option value="cons"${ODDS.phoneBook === 'cons' ? ' selected' : ''}>Market</option>${keys.map((k) => `<option value="${esc(k)}"${ODDS.phoneBook === k ? ' selected' : ''}>${oddsMy(k) ? '★ ' : ''}${esc(oddsBookName(k))}</option>`).join('')}</select></label><button type="button" class="odds-link mybk-open" data-bets-books data-fk="mybooks"><span class="mybk-star" aria-hidden="true">★</span>My books</button><input class="odds-find" id="oddsFind" data-fk="find" type="search" placeholder="Find a team" autocomplete="off" aria-label="Find a team" value="${esc(ODDS.query)}"></div>`;
}
function oddsCoverage(games, mkt) {
  const counts = { FRESH: 0, AGING: 0, STALE: 0, UNVERIFIED: 0, SUSPENDED: 0, CONFLICTED: 0 }, books = new Set();
  for (const g of games) {
    if (!oddsIsPre(g) && !oddsIsLive(g)) continue;
    const O = oddsGame(g.pk), set = oddsIsLive(g) ? O?.live : oddsBooksFor(O, mkt);
    for (const [k, L] of Object.entries(set || {})) {
      if (ODDS_NOT_BETTABLE.has(k)) continue;
      for (const side of oddsSides(mkt)) {
        const q = oddsIsLive(g) ? oddsLiveQuote(g, O, k, mkt, side) : oddsQuote(L, oddsBaseMkt(mkt), side);
        if (q) { counts[q.freshness] = (counts[q.freshness] || 0) + 1; books.add(k); }
      }
    }
  }
  return { ...counts, books: books.size };
}
function oddsOverview(games, mkt) {
  const c = oddsCoverage(games, mkt), unknown = c.UNVERIFIED + c.SUSPENDED + c.CONFLICTED;
  return `<div class="odds-overview" aria-label="Selected market quote coverage"><span class="odds-health" data-state="FRESH"><b>${c.FRESH}</b> current prices</span><span class="odds-health" data-state="AGING"><b>${c.AGING}</b> aging</span><span class="odds-health" data-state="STALE"><b>${c.STALE}</b> stale</span><span class="odds-health"><b>${unknown}</b> unverified / unavailable</span><span class="odds-coverage-books">${c.books} books · ${games.length} games</span></div>`;
}
function oddsRefreshFeedback(refresh) {
  if (!refresh || refresh.in_progress) return '';
  const text = {
    error: 'Feeds could not refresh. Existing prices keep their source status.',
    partial: 'Some feeds could not refresh. Check feed coverage below.',
    scheduled: 'No feed was due yet. Scheduled polling continues.',
    historical: 'Recorded prices reloaded. Historical days do not request new quotes.',
  }[refresh.result];
  return text ? `<p class="odds-health odds-refresh-feedback" role="status">${text}</p>` : '';
}
function oddsSourceStatus() {
  const status = ODDS.status.get(S.date);
  if (!status?.sources) return '';
  const open = document.getElementById('oddsSourceStatus')?.open;
  const names = { sharp: 'WebSocket API', owls: 'Additional Coverage', an: 'Action', an1: 'Action v1', espn: 'ESPN', pin: 'Pinnacle', vsin: 'VSiN' };
  const rows = Object.entries(status.sources).map(([key, source]) => {
    const at = oddsStamp(source.source_observed_at), receipt = oddsStamp(source.received_at);
    const state = ['sharp','owls'].includes(key) ? (source.streamHealthy ? 'Streaming' : source.enabled ? (source.connection === 'polling' ? 'Polling' : 'Connecting') : 'Not connected') : { loading: 'Checking', ok: 'Responding', error: 'Unavailable', waiting: 'Waiting', idle: 'Idle' }[source.state] || 'Unavailable';
    return `<div class="odds-source-row"><strong>${esc(names[key] || key)}</strong><span>${state}</span><small>Last check: ${Number.isFinite(receipt) ? esc(oddsAgo(receipt)) : 'not recorded'}<br>Newest source quote: ${Number.isFinite(at) ? esc(oddsAgo(at)) : 'time unavailable'}</small></div>`;
  }).join('');
  const missing = status.coverage?.missing?.length;
  return `<details class="odds-source-status" id="oddsSourceStatus"${open ? ' open' : ''}><summary>Feed coverage <span>${Number.isFinite(missing) ? `${missing} incomplete book markets · ` : ''}Source checks ${ICON.chev}</span></summary><div>${rows}</div><p>A responding feed can contain old quotes. Source clocks determine each price’s status; a refresh never resets that clock.</p></details>`;
}
function oddsFreshText(games) { const c = oddsCoverage(games, ODDS.mkt); return `${c.FRESH} current prices · ${c.STALE} stale · source timestamps required`; }

function oddsMktSeg(mkt) {
  const one = ([k, label]) => `<button type="button" data-odds-mkt="${k}" aria-pressed="${mkt === k}">${esc(label)}</button>`;
  return `<div class="seg odds-mseg" role="group" aria-label="Which market to show">${ODDS_MKT_TABS.map(one).join('')}</div>`;
}


// ------------------------------------------------------------ Live page: today's odds strip
/* One compact card per game, directly under the date strip: each side's moneyline and the total. In play it shows
   only a fresh live price; with no live price it falls back to the pregame close, labelled "Close", never passed off
   as current. A final game shows its close. Tapping a card opens that game's odds (every book, line history). */
function oddsStripQuote(g, O, mkt, side) {
  if (oddsIsLive(g)) {
    for (const k of [...new Set(['cons', 'pin', 'circa', ...Object.keys(O?.live || {})])]) { const q = oddsLiveQuote(g, O, k, mkt, side); if (q?.actionable) return { p: q, tag: 'Live' }; }
    // no fresh live price: the pregame close (or, before it is recorded, the last pregame market), labelled as such
    const c = oddsSide(O?.close || oddsMarket(O).L, mkt, side);
    return c && c.odds != null ? { p: c, tag: O?.close ? 'Close' : 'Pregame' } : null;
  }
  if (g.state === 'Final' || isOff(g)) { const c = oddsSide(O?.close || oddsMarket(O).L, mkt, side); return c && c.odds != null ? { p: c, tag: O?.close ? 'Close' : 'Last' } : null; }
  const p = oddsSide(oddsMarket(O).L, mkt, side);
  return p && p.odds != null ? { p, tag: '' } : null;
}
function oddsStripCard(g) {
  const O = oddsGame(g.pk), live = oddsIsLive(g) || (g.state === 'Live' && !isOff(g)), fin = g.state === 'Final' || isOff(g);
  const a = oddsStripQuote(g, O, 'ml', 'away'), h = oddsStripQuote(g, O, 'ml', 'home'), t = oddsStripQuote(g, O, 't', 'over');
  const tag = [a, h, t].map((x) => x?.tag).find(Boolean) || '';
  const team = (side, q) => { const tm = oddsTeam(g, side); return `<span class="ostrip-tm${!oddsIsPre(g) && g[side]?.score != null ? '' : ''}">${logo(tm.id)}<span class="ostrip-ab">${esc(tm.abbr)}</span>${!oddsIsPre(g) && g[side]?.score != null ? `<span class="ostrip-sc num">${g[side].score}</span>` : ''}<b class="num">${q ? esc(oddsFmt(q.p.odds)) : '—'}</b></span>`; };
  const status = oddsIsPre(g) ? timeLabel(g.start) : gameStatus(g);
  const spoken = `${oddsTeam(g, 'away').name} ${a ? oddsSpoken(oddsFmt(a.p.odds)) : 'no price'}, ${oddsTeam(g, 'home').name} ${h ? oddsSpoken(oddsFmt(h.p.odds)) : 'no price'}${t ? `, total ${oddsTrim(t.p.line)}` : ''}${tag ? `, ${tag.toLowerCase()} prices` : ''}. Opens every book and the line history.`;
  return `<button type="button" class="ostrip-card${live ? ' live' : ''}${fin ? ' fin' : ''}" data-odds-open="${g.pk}" data-fk="strip${g.pk}" aria-label="${esc(spoken)}">
    <span class="ostrip-st">${live ? '<span class="dot"></span>' : ''}<span>${esc(status)}</span>${tag ? `<small class="ostrip-tag${tag === 'Live' ? ' on' : ''}">${esc(tag)}</small>` : ''}</span>
    ${team('away', a)}${team('home', h)}
    <span class="ostrip-tot"><span>Total</span><b class="num">${t ? esc(oddsTrim(t.p.line)) : '—'}</b></span></button>`;
}
function oddsStripRender() {
  const sec = $('#oddsStripSec'), el = $('#oddsStrip');
  if (!sec || !el) return;
  const day = S.loading || S.date;
  if (day && !S.loading) oddsFetchDay(day);
  const rank = (g) => (oddsIsLive(g) || (g.state === 'Live' && !isOff(g)) ? 0 : oddsIsPre(g) ? 1 : 2);
  const games = oddsDayGames().sort((x, y) => rank(x) - rank(y) || Date.parse(x.start) - Date.parse(y.start));
  sec.hidden = !games.length;
  if (!games.length) return;
  const keep = el.scrollLeft;
  oddsSwap(el, games.map(oddsStripCard).join(''));
  el.scrollLeft = keep;
}

// ------------------------------------------------------------ the Model column and My books
/* The model's number per side, from the cached model read (server lib/vas-service.js, refreshed every 10 minutes and
   fetched by js/vas.js; nothing is computed per request). The MLB model predicts the winner (win probability) and its
   own expected total runs. It has no run-margin stage and is fitted on full games only, so the run line and the
   first five show a dash. Estimates, not picks. */
const ODDS_MODEL_TIP = {
  ml: "The model's fair moneyline: its win chance for each side (team, lineup and starting-pitcher fundamentals) with no vig. An estimate, not a pick.",
  rl: "The model's fair run line, derived from its win chance and expected total runs (runs as two Poisson scores that reproduce both). Derived, not fitted on run lines. An estimate, not a pick.",
  t: "The model's own expected total runs (fundamentals). Its totals have not beaten the closing line in testing. An estimate, not a pick.",
  f5: "The model's fair first-five moneyline (a tie pushes), derived from its win chance and total scaled to five innings. Derived, not fitted on first fives. An estimate, not a pick.",
};
let oddsModelIdx = { at: -1, map: new Map() };
function oddsModelRead(g) {
  // Before first pitch and on finished games (the pregame number); hidden while a game is in play.
  if (!g || !(oddsIsPre(g) || g.state === 'Final') || typeof MLBVAS === 'undefined') return null;
  if (typeof mlbVasWantDate === 'function' && typeof S !== 'undefined' && S.date) mlbVasWantDate(S.date);
  if (oddsModelIdx.at !== MLBVAS.at) oddsModelIdx = { at: MLBVAS.at, map: new Map((MLBVAS.reads || []).map((r) => [Number(r.pk), r])) };
  const r = oddsModelIdx.map.get(Number(g.pk));
  return r && Number.isFinite(r.pHome) && r.pHome > 0 && r.pHome < 1 ? r : null;
}
function oddsFairAm(p) {
  if (!(p > 0 && p < 1)) return null;
  if (typeof BoardFair !== 'undefined') return BoardFair.american(p);
  const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  return Math.abs(v) > 2500 ? null : Math.round(v);
}
/* Run line and first five from the model's two numbers. Home and away runs as negative-binomial scores (runs are
   over-dispersed: variance about 2.2x the mean in MLB) whose means add up to the model's total and reproduce its win
   chance (a tie after nine goes to extras, split by the means); the run line is then P(margin >= 2) for the -1.5 side,
   and the first five uses 5/9 of each mean with a tie pushing. Derived, labelled so. Without the model's total, a
   typical 8.6 runs is used.
   Run line recalibration: the raw score model reads the favourite's -1.5 about 2.4 points off the books' no-vig run
   lines (home teams skip the bottom of the ninth when ahead, which a two-score model cannot see). A three-number
   logistic map, fitted to 700 book quotes on 45 games (Sep 21-24 2026) against the same books' moneyline and total,
   brings that to about 1.0 point on each held-out day. It maps the model's inputs the way the market does. */
const ODDS_MLB_TOTAL = 8.6, ODDS_RUN_DISP = 1.2;   // variance = mean + mean^2 / r with r = mean / 1.2  ->  2.2x the mean
function oddsPois(l, n = 30) {
  const r = l / ODDS_RUN_DISP, q = r / (r + l), p = [Math.pow(q, r)];
  for (let k = 1; k <= n; k++) p.push(p[k - 1] * (k - 1 + r) / k * (1 - q));
  return p;
}
function oddsMargin(lh, la) {       // [P(home - away = d)] as a map d -> p, d in -30..30
  const ph = oddsPois(lh), pa = oddsPois(la), out = new Map();
  for (let h = 0; h < ph.length; h++) for (let a = 0; a < pa.length; a++) out.set(h - a, (out.get(h - a) || 0) + ph[h] * pa[a]);
  return out;
}
const oddsWinOf = (lh, la) => { const m = oddsMargin(lh, la); let w = 0, t = m.get(0) || 0; for (const [d, p] of m) if (d > 0) w += p; return w + t * (lh / (lh + la)); };
function oddsRates(pHome, total) {
  let lo = 0.02, hi = 0.98;
  for (let i = 0; i < 50; i++) { const s = (lo + hi) / 2; if (oddsWinOf(total * s, total * (1 - s)) < pHome) lo = s; else hi = s; }
  const s = (lo + hi) / 2; return [total * s, total * (1 - s)];
}
const oddsDerivedMemo = new Map();
function oddsDerived(r) {
  const T = Number.isFinite(r.total) && r.total > 3 ? r.total : ODDS_MLB_TOTAL, key = `${r.pHome.toFixed(4)}|${T}`;
  if (oddsDerivedMemo.has(key)) return oddsDerivedMemo.get(key);
  const [lh, la] = oddsRates(r.pHome, T);
  const m = oddsMargin(lh, la); let home2 = 0, away2 = 0; for (const [d, p] of m) { if (d >= 2) home2 += p; if (d <= -2) away2 += p; }
  const f = oddsMargin(lh * 5 / 9, la * 5 / 9); let fw = 0, fl = 0; for (const [d, p] of f) { if (d > 0) fw += p; else if (d < 0) fl += p; }
  // favourite's -1.5 cover chance, recalibrated: logit(p) = 0.14 + 0.96 * logit(raw) - 0.20 * [home is the favourite]
  const favHome = r.pHome >= 0.5, raw = favHome ? home2 : away2, lg = Math.log(raw / (1 - raw));
  const cal = 1 / (1 + Math.exp(-(0.14 + 0.96 * lg - 0.20 * (favHome ? 1 : 0))));
  const out = { homeRl: favHome ? cal : home2, awayRl: favHome ? away2 : cal, f5Home: fw / (fw + fl) };
  if (oddsDerivedMemo.size > 500) oddsDerivedMemo.clear();
  oddsDerivedMemo.set(key, out); return out;
}
function oddsModelSide(g, mkt, side) {
  const r = oddsModelRead(g);
  if (!r) return '';
  if (mkt === 'ml') { const v = oddsFairAm(side === 'home' ? r.pHome : 1 - r.pHome); return v == null ? '' : oddsFmt(v); }
  if (mkt === 't') return Number.isFinite(r.total) ? `${side === 'over' ? 'o' : 'u'}${r.total.toFixed(1)}` : '';
  const D = oddsDerived(r);
  if (mkt === 'rl') {
    // the model's favourite lays 1.5: P(it wins by 2+); the other side +1.5 is everything else
    const favHome = r.pHome >= 0.5, fav = favHome ? D.homeRl : D.awayRl, isFav = (side === 'home') === favHome;
    const v = oddsFairAm(isFav ? fav : 1 - fav); return v == null ? '' : `${isFav ? '−1.5' : '+1.5'} ${oddsFmt(v)}`;
  }
  if (mkt === 'f5') { const v = oddsFairAm(side === 'home' ? D.f5Home : 1 - D.f5Home); return v == null ? '' : oddsFmt(v); }
  return '';
}
function oddsModelFair(g, mkt) {
  const r = oddsModelRead(g);
  if (!r) return '';
  if (mkt === 'ml') { const fav = r.pHome >= 0.5 ? 'home' : 'away'; const v = oddsFairAm(fav === 'home' ? r.pHome : 1 - r.pHome); return v == null ? '' : `${oddsTeam(g, fav).abbr} ${oddsFmt(v)}`; }
  if (mkt === 't') return Number.isFinite(r.total) ? `o/u ${r.total.toFixed(1)}` : '';
  if (mkt === 'rl' || mkt === 'f5') {
    const fav = r.pHome >= 0.5 ? 'home' : 'away', t = oddsModelSide(g, mkt, fav);
    return t ? `${oddsTeam(g, fav).abbr} ${t}` : '';
  }
  return '';
}
// My books (design/mybooks.js): the books this user starred; nothing is highlighted until they pick some.
const oddsMy = (k) => typeof MyBooks !== 'undefined' && MyBooks.has(k);
const oddsMyCls = (k) => (oddsMy(k) ? ' my-bk' : '');
const oddsMyStar = (k) => (oddsMy(k) ? '<span class="my-bk-star" aria-hidden="true">★</span>' : '');
function oddsMyBooksPicker() {
  if (typeof MyBooks === 'undefined') return '';
  const seen = new Set();
  const list = [...ODDS.books, ...ODDS_BOOKS].filter((b) => b && !ODDS_NOT_BETTABLE.has(b.key) && !seen.has(b.key) && seen.add(b.key));
  return MyBooks.pickerHTML(list);
}
if (typeof MyBooks !== 'undefined') MyBooks.subscribe(() => { ODDS.sheetPaint = 0; oddsRepaint(); });

// ------------------------------------------------------------ the board
function oddsTeam(g, side) { return g?.[side] || { abbr: side === 'home' ? 'Home' : 'Away', name: side === 'home' ? 'Home' : 'Away' }; }
function oddsPick(g, mkt, side, line) {
  if (mkt === 't') return `${side === 'over' ? 'Over' : 'Under'} ${oddsTrim(line)}`;
  const t = oddsTeam(g, side).abbr;
  return mkt === 'ml' ? `${t} ML` : `${t} ${oddsFmtLine(line)}`;
}
function oddsMainTxt(mkt, side, p) {
  if (!p) return '—';
  if (mkt === 'ml') return oddsFmt(p.odds);
  if (mkt === 'rl') return `${oddsFmtLine(p.line)} ${oddsFmt(p.odds)}`;
  return `${side === 'over' ? 'o' : 'u'}${oddsTrim(p.line)} ${oddsFmt(p.odds)}`;
}
// Split for narrow columns: the number on top, the juice underneath.
function oddsTwoLine(mkt, side, p) {
  if (!p) return { main: '—', sub: '' };
  if (mkt === 'ml') return { main: oddsFmt(p.odds), sub: '' };
  if (mkt === 'rl') return { main: oddsFmtLine(p.line), sub: oddsFmt(p.odds) };
  return { main: `${side === 'over' ? 'o' : 'u'}${oddsTrim(p.line)}`, sub: oddsFmt(p.odds) };
}
function oddsSpokenPrice(mkt, side, p) {
  if (!p) return 'no price';
  if (mkt === 'ml') return oddsSpoken(oddsFmt(p.odds));
  if (mkt === 'rl') return `${oddsSpoken(oddsFmtLine(p.line))} at ${oddsSpoken(oddsFmt(p.odds))}`;
  return `${side === 'over' ? 'over' : 'under'} ${oddsTrim(p.line)} at ${oddsSpoken(oddsFmt(p.odds))}`;
}
const ODDS_MKT_WORD = { ml: 'moneyline', rl: 'run line', t: 'total', f5: 'first five innings moneyline' };
const ODDS_MKT_TABS = [['ml', 'Moneyline'], ['rl', 'Run line'], ['t', 'Total'], ['f5', 'First 5']];
// The first five innings is its own set of prices; everything else reads the full-game book.
const oddsBooksFor = (O, mkt) => (mkt === 'f5' ? O?.f5 : O?.books) || {};
const oddsBaseMkt = (mkt) => (mkt === 'f5' ? 'ml' : mkt);
const oddsIsF5 = (mkt) => mkt === 'f5';
// What the bet slip should call this market.
const oddsBetMkt = (mkt) => (mkt === 'f5' ? 'f5ml' : mkt);
// The best price for one side within a given set of books.
function oddsBestIn(books, mkt, side) {
  let best = null;
  for (const [k, L] of Object.entries(books || {})) {
    if (k === 'cons' || k === 'open' || oddsStale(L)) continue;
    const p = oddsQuote(L, mkt, side);
    if (!p?.actionable) continue;
    if (!best || oddsBetter(mkt, side, p, best)) best = { ...p, book: k };
  }
  return best;
}
const oddsWho = (g, mkt, side) => (mkt === 't' ? (side === 'over' ? 'Over' : 'Under') : oddsTeam(g, side).name || oddsTeam(g, side).abbr);
const oddsSides = (mkt) => (mkt === 't' ? ['over', 'under'] : ['away', 'home']);
// The number the market is at: the live consensus before first pitch, the closing price afterwards.
function oddsMktLine(O, pre) {
  return pre ? oddsMarket(O) : { L: O?.close || oddsMarket(O).L, key: O?.close ? 'close' : 'last' };
}
// The market cell. Not a price you can take, so it isn't a button.
function oddsMktCell(g, O, mkt, side, pre) {
  if (g?.state === 'Live') {
    const candidates = [...new Set(['cons', 'pin', 'circa', ...Object.keys(O?.live || {})])];
    const book = candidates.find((k) => oddsLiveQuote(g, O, k, mkt, side)?.actionable) || candidates.find((k) => oddsLiveQuote(g, O, k, mkt, side));
    return oddsLiveCell(g, O, mkt, side, book, null, false);
  }
  const base = oddsBaseMkt(mkt);
  const books = oddsBooksFor(O, mkt);
  const mk = oddsIsF5(mkt) ? { L: books.cons || books.pin || Object.values(books)[0] || null, key: 'market' } : oddsMktLine(O, pre);
  const p = oddsSide(mk.L, base, side);
  const { main, sub } = oddsTwoLine(base, side, p);
  const word = oddsIsF5(mkt) || pre ? 'market' : mk.key === 'close' ? 'close' : 'last price';
  const fl = oddsFlash(g.pk, `m|${mkt}|${side}`);
  const state = pre ? oddsStateLabel(oddsQuote(mk.L, base, side)) : 'Recorded';
  const label = `${oddsWho(g, base, side)} ${ODDS_MKT_WORD[mkt]}, ${word} ${oddsSpokenPrice(base, side, p)}, ${state}. ${pre ? oddsQuoteNote(oddsQuote(mk.L, base, side)) : 'Historical context'}`;
  return `<span class="odds-px na${fl.cls}"${fl.style} data-fk="m${g.pk}${mkt}${side}" title="${esc(label)}" aria-label="${esc(label)}"><span class="num">${esc(main)}</span>${sub ? `<small class="num">${esc(sub)}</small>` : ''}<small>${state}</small></span>`;
}
// The best price anywhere, with the book underneath. Tapping it opens the slip at that book.
function oddsBestCell(g, O, mkt, side, pre) {
  const base = oddsBaseMkt(mkt);
  const best = g?.state === 'Live' ? oddsLiveBest(g, O, mkt, side) : pre ? (oddsIsF5(mkt) ? oddsBestIn(O?.f5, base, side) : oddsBest(O, mkt, side)) : null;
  if (!best) return '<span class="odds-px na">—<small>No fresh price</small></span>';
  const { main } = oddsTwoLine(base, side, best);
  const sub = `${base === 'ml' ? '' : `${oddsFmt(best.odds)} `}${oddsMy(best.book) ? '★' : ''}${oddsBookCode(best.book)}`;
  const fl = oddsFlash(g.pk, `b|${mkt}|${side}`);
  const label = `${oddsWho(g, base, side)} ${ODDS_MKT_WORD[mkt]}, best price ${oddsSpokenPrice(base, side, best)} at ${oddsBookFull(best.book)}.${fl.label} Opens a bet slip.`;
  return oddsHandoff(g,(g.state==='Live'?O.live:oddsBooksFor(O,mkt))?.[best.book],oddsBetMkt(mkt),side,best.book,label,`<button type="button" class="odds-px best${fl.cls}${oddsMyCls(best.book)}"${fl.style} data-fk="b${g.pk}${mkt}${side}" data-odds-bet="${g.pk}|${oddsBetMkt(mkt)}|${side}|${best.book}" aria-label="${esc(label)}"><span class="num">${esc(main)}</span><small class="num">${esc(sub)}</small></button>`);
}
// One book's own price, for the wide table.
function oddsBookCell(g, O, mkt, side, book, best, pre) {
  if (g?.state === 'Live') return oddsLiveCell(g, O, mkt, side, book, best);
  const base = oddsBaseMkt(mkt);
  const L = oddsBooksFor(O, mkt)[book];
  const p = oddsSide(L, base, side);
  if (!p || p.odds == null) return '<span class="odds-px na" aria-hidden="true">—</span>';
  const { main, sub } = oddsTwoLine(base, side, p);
  const q = oddsQuote(L, base, side), canAct = pre && q?.actionable && !ODDS_NOT_BETTABLE.has(book);
  const isBest = !!(canAct && best && (best.book === book || (p.odds === best.odds && (base === 'ml' || p.line === best.line))));   // ties count
  const old = !q?.actionable;
  const fl = oddsFlash(g.pk, `k|${book}|${mkt}|${side}`);
  const label = `${oddsBookFull(book)}, ${oddsWho(g, base, side)} ${oddsSpokenPrice(base, side, p)}${isBest ? ', best price' : ''}${L.m ? `, typed in ${oddsAgo(L.seen)}` : old ? `, last seen ${oddsAgo(L.seen)}` : ''}.${fl.label}${canAct ? ' Opens a bet slip.' : ''} ${pre ? oddsQuoteNote(q) : 'Recorded pregame price.'}`;
  const cls = `odds-px${isBest ? ' best' : ''}${old ? ' old' : ''}${L.m ? ' mine' : ''}${fl.cls}${oddsMyCls(book)}`;
  const inner = `<span class="num">${esc(main)}</span>${sub ? `<small class="num">${esc(sub)}</small>` : ''}<small class="odds-px-state" data-state="${q?.freshness || 'UNVERIFIED'}">${pre ? oddsStateLabel(q) : 'Recorded'}</small>`;
  if (!canAct) return oddsHandoff(g,L,oddsBetMkt(mkt),side,book,label,`<span class="${cls}"${fl.style} title="${esc(label)}" aria-label="${esc(label)}">${inner}</span>`);
  // BetMGM Nevada is the one book this board links into: a real anchor, so one tap goes straight to a
  // prefilled slip. It carries data-mgmbet rather than data-odds-bet, because the odds click handler
  // calls preventDefault on everything it matches, which would kill the navigation.
  if (book === 'mgm') return oddsHandoff(g,L,oddsBetMkt(mkt),side,book,label,`<a class="${cls}"${fl.style} href="api/betmgm/go?g=${encodeURIComponent(g.pk)}&m=${encodeURIComponent(mkt)}&s=${encodeURIComponent(side)}" target="_blank" rel="noopener" data-fk="k${g.pk}${book}${mkt}${side}" data-mgmbet="${g.pk}|${oddsBetMkt(mkt)}|${side}|${book}" aria-label="${esc(label)}, bet at BetMGM">${inner}</a>`);
  return oddsHandoff(g,L,oddsBetMkt(mkt),side,book,label,`<button type="button" class="${cls}"${fl.style} data-fk="k${g.pk}${book}${mkt}${side}" data-odds-bet="${g.pk}|${oddsBetMkt(mkt)}|${side}|${book}" aria-label="${esc(label)}">${inner}</button>`);
}

function oddsSpark(O, g) {
  const pts = (O?.spark?.ml || []).filter((x) => x && x[1] != null);
  if (pts.length < 2) return '';
  const W = 56, H = 18;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  const ys = pts.map((x) => oddsScale(x[1]));
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const X = (t) => (2 + ((t - t0) / (t1 - t0 || 1)) * (W - 4)).toFixed(1);
  const Y = (y) => (hi === lo ? H / 2 : 2 + (1 - (y - lo) / span) * (H - 4)).toFixed(1);
  const d = pts.map((x, i) => `${X(x[0])},${Y(ys[i])}`).join(' ');
  const first = pts[0][1], last = pts[pts.length - 1][1];
  const label = `${oddsTeam(g, 'home').abbr} moneyline since open: ${oddsSpoken(oddsFmt(first))} to ${oddsSpoken(oddsFmt(last))}`;
  return `<svg class="odds-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}"><polyline points="${d}"/><circle cx="${X(pts[pts.length - 1][0])}" cy="${Y(ys[ys.length - 1])}" r="2"/></svg>`;
}
// "Open → now": the favorite's moneyline and the total, with an arrow and a sign so it doesn't lean on color.
function oddsMovement(g, O, pre) {
  const open = O?.open || O?.books?.open || null;
  const now = pre ? oddsMarket(O).L : O?.close || oddsMarket(O).L;
  if (!open || !now) return '';
  const parts = [], spoken = [];
  const hNow = oddsSide(now, 'ml', 'home')?.odds, aNow = oddsSide(now, 'ml', 'away')?.odds;
  if (hNow != null && aNow != null) {
    const side = oddsScale(hNow) >= oddsScale(aNow) ? 'home' : 'away';
    const o = oddsSide(open, 'ml', side)?.odds, n = oddsSide(now, 'ml', side)?.odds;
    if (o != null && n != null) {
      const c = oddsScale(n) - oddsScale(o);
      const arrow = c > 0 ? '▲' : c < 0 ? '▼' : '';
      const t = oddsTeam(g, side).abbr;
      parts.push(`<span>ML ${esc(t)} <span class="num">${esc(oddsFmt(o))} → ${esc(oddsFmt(n))}</span>${c ? ` <span class="odds-mv-d num">${arrow} ${c > 0 ? '+' : ODDS_MINUS}${Math.abs(c)}¢</span>` : ' <span class="odds-mv-d">no change</span>'}</span>`);
      spoken.push(`${t} moneyline ${oddsSpoken(oddsFmt(o))} at open, ${oddsSpoken(oddsFmt(n))} ${pre ? 'now' : 'at the close'}${c ? `, ${Math.abs(c)} cents ${c > 0 ? 'more' : 'less'} favored` : ''}`);
    }
  }
  const to = open.t?.line, tn = now.t?.line;
  if (to != null && tn != null) {
    const c = tn - to;
    parts.push(`<span>Total <span class="num">${oddsTrim(to)} → ${oddsTrim(tn)}</span>${c ? ` <span class="odds-mv-d num">${c > 0 ? '▲ +' : `▼ ${ODDS_MINUS}`}${oddsTrim(Math.abs(c))}</span>` : ' <span class="odds-mv-d">no change</span>'}</span>`);
    spoken.push(`total ${oddsTrim(to)} at open, ${oddsTrim(tn)} ${pre ? 'now' : 'at the close'}`);
  }
  if (!parts.length) return '';
  return `<div class="odds-open" aria-label="${esc(`${pre ? 'Open to now' : 'Open to close'}: ${spoken.join('; ')}.`)}"><span class="odds-open-k" aria-hidden="true">${pre ? 'Open → now' : 'Open → close'}</span><span class="odds-open-v" aria-hidden="true">${parts.join('')}</span></div>`;
}
// Tickets over money, as two thin bars, from the first side's point of view.
function oddsSplitCell(g, O, mkt) {
  const sp = O?.splits?.[mkt];
  if (!sp || (sp.tix == null && sp.money == null)) return '<span class="faint">—</span>';
  const over = mkt === 't';
  const left = over ? 'O' : oddsTeam(g, 'away').abbr, right = over ? 'U' : oddsTeam(g, 'home').abbr;
  // splits are home/over-first; the board reads away/over-first, so flip the team markets
  const v = (x) => (x == null ? null : over ? x : 100 - x);
  const bar = (x, cls) => (x == null ? '' : `<div class="odds-bar2 ${cls}"><i style="width:${Math.max(x, 18)}%">${x}%</i><i>${100 - x}%</i></div>`);
  return `<div class="odds-spl" role="img" aria-label="${esc(`Tickets ${left} ${v(sp.tix)} percent, ${right} ${100 - v(sp.tix)} percent`)}">${bar(v(sp.tix), 'tix')}${bar(v(sp.money), 'mny')}</div>`;
}
function oddsWxCell(O, pre) {
  const w = O?.wx;
  if (!w || !pre) return '<span class="faint">—</span>';
  if (w.roof === 'Dome') return '<span class="odds-wxc">Dome</span>';
  return `<span class="odds-wxc"><b class="${w.wind >= 18 ? 'odds-hot' : ''}">${w.wind}</b> mph${w.dir ? `<br>${esc(w.dir)}` : ''}</span>`;
}

function oddsRowHead(mkt, showBest) {
  const name = { ml: 'Moneyline', rl: 'Run line', t: 'Total', f5: 'First 5 moneyline' }[mkt];
  const mid = showBest ? oddsBookName(ODDS.phoneBook) : 'Recorded';
  return `<div class="odds-brhd${showBest ? '' : ' nb'}" aria-hidden="true"><span>${esc(name)}</span><span>${showBest ? oddsMyStar(ODDS.phoneBook) : ''}${mid}</span>${showBest ? '<span>Best fresh</span>' : ''}</div>`;
}
// One game on a phone: a row per side, then a line of context.
function oddsRow(g, mkt, showBest = true) {
  const O = oddsGame(g.pk);
  const pre = oddsIsPre(g);
  const live = g.state === 'Live' && !isOff(g);
  const [s1, s2] = oddsSides(mkt);
  const lead = g.home?.score > g.away?.score ? 'home' : g.away?.score > g.home?.score ? 'away' : null;
  const side = (tSide, pSide) => {
    const t = oddsTeam(g, tSide);
    const trail = !pre && lead && lead !== tSide;
    return `<div class="odds-br-t${trail ? ' trail' : ''}">${logo(t.id)}<span class="odds-br-n">${esc(t.abbr)}${mkt === 't' ? `<small>${pSide === 'over' ? 'Over' : 'Under'}</small>` : ''}</span><span class="odds-br-s num">${!pre && g[tSide]?.score != null ? g[tSide].score : ''}</span>${showBest && ODDS.phoneBook !== 'cons' ? oddsBookCell(g, O, mkt, pSide, ODDS.phoneBook, null, pre) : oddsMktCell(g, O, mkt, pSide, pre)}${showBest ? oddsBestCell(g, O, mkt, pSide, pre) : ''}</div>`;
  };
  const move = oddsMoveBits(g, O, pre);
  const extra = pre ? oddsRowExtras(g, O) : '';
  const status = pre ? `First pitch ${timeLabel(g.start)}` : gameStatus(g);
  const mf = oddsModelFair(g, mkt);
  const foot = `<button type="button" class="odds-br-f" data-odds-open="${g.pk}" data-fk="o${g.pk}" aria-label="${esc(`${oddsTeam(g, 'away').name} at ${oddsTeam(g, 'home').name}: every book and line history`)}">
    ${mf ? `<span class="mdl-b" title="${esc(ODDS_MODEL_TIP[mkt] || '')}"><i>Model</i><b class="num">${esc(mf)}</b></span><span class="odds-sep"></span>` : ''}<span class="${live ? 'odds-br-live' : ''}">${live ? '<span class="dot"></span>' : ''}${esc(status)}</span>${move ? `<span class="odds-sep"></span>${move}` : ''}${extra}<span class="odds-br-spk">${O && !oddsIsF5(mkt) ? oddsSpark(O, g) : ''}${ICON.chev}</span></button>`;
  return `<div class="odds-br${showBest ? '' : ' nb'}">${side('away', s1)}${side('home', s2)}${foot}</div>`;
}
// "Opened −140 ▲12¢" for the row footer: how far this market has come since it opened.
function oddsMoveBits(g, O, pre) {
  if (g?.state === 'Live') return '<span>Live prices · closing history in details</span>';
  const open = O?.open || O?.books?.open;
  const now = oddsMktLine(O, pre).L;
  if (!open || !now) return '';
  const mkt = ODDS.mkt;
  if (mkt === 'f5') return '';   // the first five has no opener to compare against
  if (mkt === 't') {
    const o = open.t?.line, n = now.t?.line;
    if (o == null || n == null) return '';
    const c = Math.round((n - o) * 10) / 10;
    return `<span>Opened <span class="num">${oddsTrim(o)}</span>${c ? ` <span class="odds-mv-d num">${c > 0 ? '▲ +' : `▼ ${ODDS_MINUS}`}${oddsTrim(Math.abs(c))}</span>` : ''}</span>`;
  }
  const hNow = oddsSide(now, 'ml', 'home')?.odds, aNow = oddsSide(now, 'ml', 'away')?.odds;
  if (hNow == null || aNow == null) return '';
  const fav = oddsScale(hNow) >= oddsScale(aNow) ? 'home' : 'away';
  const o = oddsSide(open, mkt, fav), n = oddsSide(now, mkt, fav);
  if (!o || !n) return '';
  const c = Math.round(oddsScale(n.odds) - oddsScale(o.odds));
  const num = mkt === 'rl' ? `${oddsFmtLine(o.line)} ${oddsFmt(o.odds)}` : oddsFmt(o.odds);
  return `<span>${esc(oddsTeam(g, fav).abbr)} opened <span class="num">${esc(num)}</span>${c ? ` <span class="odds-mv-d num">${c > 0 ? '▲ +' : `▼ ${ODDS_MINUS}`}${Math.abs(c)}¢</span>` : ''}</span>`;
}

// The public count and the wind, where they're worth a glance on a phone.
function oddsRowExtras(g, O) {
  const out = [];
  const sp = O?.splits?.[ODDS.mkt === 'rl' ? 'rl' : ODDS.mkt === 't' ? 't' : 'ml'];
  if (sp?.tix != null) {
    const over = ODDS.mkt === 't';
    const side = sp.tix >= 50 ? (over ? 'Over' : oddsTeam(g, 'home').abbr) : (over ? 'Under' : oddsTeam(g, 'away').abbr);
    out.push(`<span>${Math.max(sp.tix, 100 - sp.tix)}% of tickets on ${esc(side)}</span>`);
  }
  const w = O?.wx;
  if (w?.roof === 'Dome') out.push('<span>Dome</span>');
  else if (w?.wind >= 12) out.push(`<span class="${w.wind >= 18 ? 'odds-hot' : ''}">Wind ${w.wind}${w.dir ? ` ${esc(w.dir)}` : ''}</span>`);
  return out.map((x) => `<span class="odds-sep"></span>${x}`).join('');
}

// The wide board: every book as a column, the way the college football app shows it. Desktop only (CSS).
function oddsBoardTable(games, mkt) {
  if (!games.length) return '';
  const keys = [...new Set(games.flatMap((g) => Object.keys(oddsBooksFor(oddsGame(g.pk), mkt))))].filter((k) => k !== 'cons' && k !== 'open');
  // Every book, always (owner: "all books everywhere"); an unpriced book shows dashes instead of vanishing.
  const all = [...ODDS.books, ...ODDS_BOOKS].map((b) => b.key).filter((k, i, a) => a.indexOf(k) === i && k !== 'cons' && k !== 'open');
  // My books (design/mybooks.js): "My books only" filters the columns; the order is yours, or your books first.
  const books = typeof MyBooks !== 'undefined' && MyBooks.arrange ? MyBooks.arrange(all.map((key) => ({ key }))).map((b) => b.key) : all;
  const [s1, s2] = oddsSides(mkt);
  const head = `<tr><th class="l stk">Matchup</th><th class="mdl-th" title="${esc(ODDS_MODEL_TIP[mkt] || ODDS_MODEL_TIP.ml)}">Model</th><th>Open</th><th>Market</th><th>Move</th>${books.map((k) => `<th data-bk="${esc(k)}" data-bk-move tabindex="0"${oddsMy(k) ? ' class="my-bk"' : ''} title="${esc(oddsBookFull(k))}${oddsMy(k) ? ' · one of my books' : ''} · drag, or Alt+Arrow, to move this column"><span class="odds-bt-bk">${oddsMyStar(k)}${esc(oddsBookName(k))}</span>${oddsBook(k).sharp ? '<span class="odds-sharp" aria-hidden="true">S</span>' : ''}</th>`).join('')}<th>Tickets · money</th><th>Wind</th></tr>`;
  const rows = games.map((g) => {
    const O = oddsGame(g.pk);
    const pre = oddsIsPre(g);
    const live = g.state === 'Live' && !isOff(g);
    const lead = g.home?.score > g.away?.score ? 'home' : g.away?.score > g.home?.score ? 'away' : null;
    const open = (pSide) => {
      const src = oddsIsF5(mkt) ? O?.f5?.open : O?.open || O?.books?.open;
      const p = oddsSide(src, oddsBaseMkt(mkt), pSide);
      const { main } = oddsTwoLine(oddsBaseMkt(mkt), pSide, p);
      return `<span class="odds-px na">${esc(main)}</span>`;
    };
    const tm = (tSide, pSide) => {
      const t = oddsTeam(g, tSide);
      const trail = !pre && lead && lead !== tSide;
      return `<div class="${trail ? 'trail' : ''}">${logo(t.id)}<span class="odds-bt-n">${esc(t.name || t.abbr)}${mkt === 't' ? `<small>${pSide === 'over' ? 'Over' : 'Under'}</small>` : ''}</span><span class="odds-bt-s num">${!pre && g[tSide]?.score != null ? g[tSide].score : ''}</span></div>`;
    };
    const bestOf = (side) => (oddsIsF5(mkt) ? oddsBestIn(O?.f5, 'ml', side) : oddsBest(O, mkt, side));
    const best1 = live ? oddsLiveBest(g, O, mkt, s1) : pre ? bestOf(s1) : null, best2 = live ? oddsLiveBest(g, O, mkt, s2) : pre ? bestOf(s2) : null;
    const move = oddsMoveBits(g, O, pre);
    return `<tr data-odds-open="${g.pk}">
      <td class="l stk"><button type="button" class="odds-bt-mu" data-odds-open="${g.pk}" data-fk="match${g.pk}" aria-label="${esc(oddsTeam(g, 'away').name + ' at ' + oddsTeam(g, 'home').name + ', line history and every book')}"><div class="odds-bt-st">${live ? '<span class="dot"></span>' : ''}<b>${esc(pre ? timeLabel(g.start) : gameStatus(g))}</b></div><div class="odds-bt-tms">${tm('away', s1)}${tm('home', s2)}</div></button></td>
      <td class="mdl-td">${oddsModelRead(g) ? `<div class="odds-st2"><span class="odds-px mdl"><span class="num">${esc(oddsModelSide(g, mkt, s1) || '—')}</span></span><span class="odds-px mdl"><span class="num">${esc(oddsModelSide(g, mkt, s2) || '—')}</span></span></div>` : '<span class="odds-px na" aria-hidden="true">—</span>'}</td>
      <td><div class="odds-st2">${open(s1)}${open(s2)}</div></td>
      <td><div class="odds-st2">${oddsMktCell(g, O, mkt, s1, pre)}${oddsMktCell(g, O, mkt, s2, pre)}</div></td>
      <td><div class="odds-bt-mv">${O && !oddsIsF5(mkt) ? oddsSpark(O, g) : ''}${move || (oddsIsF5(mkt) ? '<span class="faint">—</span>' : '<span class="faint">steady</span>')}</div></td>
      ${books.map((k) => `<td${oddsMy(k) ? ' class="my-bk"' : ''}><div class="odds-st2">${oddsBookCell(g, O, mkt, s1, k, best1, pre)}${oddsBookCell(g, O, mkt, s2, k, best2, pre)}</div></td>`).join('')}
      <td>${oddsSplitCell(g, O, mkt)}</td>
      <td>${oddsWxCell(O, pre)}</td>
    </tr>`;
  }).join('');
  return `<div class="odds-btwrap" tabindex="0" role="region" aria-label="Every sportsbook. Scroll horizontally to compare prices."><table class="odds-bt has-model"><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
}

// ------------------------------------------------------------ line moves, in plain words
function oddsMoveText(mv, g) {
  const tn = (s) => oddsTeam(g, s).name || oddsTeam(g, s).abbr;
  const isOdds = (v) => v != null && Math.abs(v) >= 100;
  const teamSide = mv.dir === 'home' || mv.dir === 'away';
  // Whose numbers are these? The side that got more favored if they moved up, the other side if down.
  let whose = teamSide ? mv.dir : null;
  if (teamSide && isOdds(mv.from) && isOdds(mv.to)) whose = oddsScale(mv.to) >= oddsScale(mv.from) ? mv.dir : oddsOther(mv.dir);
  const num = (v) => (isOdds(v) ? oddsFmt(v) : mv.mkt === 'rl' ? oddsFmtLine(v) : oddsTrim(v));
  const range = mv.from != null && mv.to != null ? ` (${whose ? `${oddsTeam(g, whose).abbr} ` : ''}${num(mv.from)} → ${num(mv.to)})` : '';
  const toward = teamSide ? `the ${tn(mv.dir)}` : `the ${mv.dir}`;
  const n = mv.books?.length >= 3 ? `${mv.books.length} books` : 'Several books';
  const word = ODDS_MKT_WORD[mv.mkt] || 'line';
  if (mv.kind === 'flip') return `New favorite: the ${tn(teamSide ? mv.dir : 'home')}${range}.`;
  if (mv.mkt === 't' && mv.from != null && mv.to != null && !isOdds(mv.from) && !isOdds(mv.to)) {
    const s = `total ${mv.to > mv.from ? 'up' : 'down'} to ${oddsTrim(mv.to)} from ${oddsTrim(mv.from)}`;
    return mv.kind === 'steam' ? `${n} moved the ${s} within 10 minutes.` : `The ${s}.`;
  }
  if (mv.kind === 'steam') return `Steam toward ${toward}: ${n.toLowerCase()} moved the ${word} within 10 minutes${range}.`;
  return `The ${word} moved toward ${toward}${range}.`;
}
const ODDS_KIND = { steam: 'Steam', flip: 'Flip', move: 'Move' };
function oddsMovesHTML(games, limit = isDesk() ? 8 : 4) {
  const onDay = new Map(games.map((g) => [g.pk, g]));
  const list = [...ODDS.moves.values()].filter((m) => onDay.has(Number(m.pk))).sort((a, b) => b.t - a.t);
  const rows = list.slice(0, limit).map((mv) => {
    const g = onDay.get(Number(mv.pk));
    const txt = oddsMoveText(mv, g);
    const who = `${g.away.abbr} @ ${g.home.abbr}`;
    return `<li><button type="button" class="odds-mv" data-odds-open="${g.pk}" data-fk="mv${esc(mv.id)}" aria-label="${esc(`${ODDS_KIND[mv.kind] || 'Move'}, ${who}, ${oddsAgo(mv.t)}: ${oddsSpoken(txt)} Opens every book for this game.`)}">
      <span class="odds-mv-h"><b>${esc(ODDS_KIND[mv.kind] || 'Move')}</b> · ${esc(who)}<span class="faint"> · ${esc(oddsAgo(mv.t))}</span></span>
      <span class="odds-mv-t">${esc(txt)}</span></button></li>`;
  }).join('');
  return `<section class="card odds-moves" aria-label="Line moves">
    <h3 class="sub-h">Line moves<span>${list.length ? `${list.length} today` : ''}</span></h3>
    ${rows ? `<ul>${rows}</ul>${list.length > limit ? `<button type="button" class="odds-more" data-odds-moves>All ${list.length} moves</button>` : ''}` : '<p class="odds-none">No notable moves yet. Steam, favorite flips and big moves show up here.</p>'}
  </section>`;
}
function oddsMovesSheet() {
  const games = oddsDayGames();
  openSheet(`<h2 id="dlgTitle">Line moves</h2><p class="odds-lede">Steam is three or more books moving the same way within 10 minutes. A flip is a new favorite. A move is the market moneyline moving 20 cents or the total moving half a run.</p>${oddsMovesHTML(games, 200)}`, 'odds-moves');
}

// ------------------------------------------------------------ game odds sheet
function oddsOpenSheet(pk) {
  oddsLoadKeys().then((k) => { if (k && ODDS.sheetPk === Number(pk)) oddsSheetPaint(); });
  pk = Number(pk);
  ODDS.sheetPk = pk;
  ODDS.sheetHist = null; ODDS.chartAt = null;
  openSheet(oddsSheetHTML(pk), 'odds');
  ODDS.sheetPaint = Date.now();
  oddsLoadHist(pk);
}
async function oddsLoadHist(pk) {
  try {
    const r = await fetch(`api/odds/${pk}`);
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    if (ODDS.sheetPk !== pk || S.dlgKind !== 'odds') return;
    if (d.odds) oddsPut(d.odds, false);
    ODDS.sheetHist = d.hist || { b: {} };
    ODDS.sheetExtra = { pk, reference: d.reference || null, injuryReport: d.injuryReport || null };
    const x = document.getElementById('oddsExtra'); if (x) x.innerHTML = oddsExtraHTML(pk);
  } catch {
    if (ODDS.sheetPk !== pk) return;
    ODDS.sheetHist = { b: {}, failed: true };
  }
  oddsSheetPaint();
}
// Keep the chart live: add the newest price per book when it differs from the last point.
function oddsHistAppend(h, O) {
  if (!h?.b || !O?.books) return;
  const t = O.at;
  if (!Number.isFinite(t) || t <= 0 || t > serverNow()) return;
  for (const [k, L] of Object.entries(O.books)) {
    const b = h.b[k] || (h.b[k] = {});
    const add = (m, row) => { const a = b[m] || (b[m] = []); const last = a[a.length - 1]; if (!last || last.slice(1).join() !== row.join()) a.push([t, ...row]); };
    if (L.ml) add('ml', [L.ml[0], L.ml[1]]);
    if (L.rl) add('rl', [L.rl.line, L.rl.odds?.[0], L.rl.odds?.[1]]);
    if (L.t) add('t', [L.t.line, L.t.odds?.[0], L.t.odds?.[1]]);
  }
}
function oddsSheetRefresh() {
  if (S.dlgKind !== 'odds' || ODDS.sheetPk == null) return;
  const wait = 50 - (Date.now() - ODDS.sheetPaint);
  if (wait > 0) { if (!ODDS.sheetTimer) ODDS.sheetTimer = setTimeout(() => { ODDS.sheetTimer = 0; oddsSheetRefresh(); }, wait); return; }
  oddsSheetPaint();
}
function oddsSheetPaint() {
  if (S.dlgKind !== 'odds' || ODDS.sheetPk == null) return;
  ODDS.sheetPaint = Date.now();
  const pk = ODDS.sheetPk;
  if (document.activeElement?.id !== 'oddsHistoryCursor') oddsSwap($('#oddsChart'), oddsChartBlock(pk));
  oddsSwap($('#oddsTable'), oddsTableHTML(pk));
  oddsSwap($('#oddsSheetMove'), oddsSheetMoveHTML(pk));
}

// ------------------------------------------------------------ where the money is, weather, key numbers
// Tickets are how many bets; money is how much of the cash. When they disagree, the bigger bets are on the
// side with more money than tickets. Nothing here is a tip; it's what the public count says.
function oddsSplitsHTML(pk) {
  const O = oddsGame(pk), g = S.games.get(pk);
  const sp = O?.splits;
  if (!sp || (!sp.ml && !sp.rl && !sp.t)) return '';
  const bar = (label, leftName, rightName, home) => {
    if (home == null) return '';
    const a = Math.round(home), b = 100 - a;
    return `<div class="odds-sp-row"><span>${esc(label)}</span><div class="odds-bar2" role="img" aria-label="${esc(`${label}: ${leftName} ${a} percent, ${rightName} ${b} percent`)}"><i style="width:${Math.max(a, 16)}%">${esc(leftName)} ${a}%</i><i>${b}% ${esc(rightName)}</i></div></div>`;
  };
  const part = (title, one, leftName, rightName) => (!one ? '' : `<div class="odds-sp"><div class="odds-sp-h">${esc(title)}</div>${bar('Tickets', leftName, rightName, one.tix)}${bar('Money', leftName, rightName, one.money)}</div>`);
  const home = oddsTeam(g, 'home').abbr, away = oddsTeam(g, 'away').abbr;
  const sig = oddsSignals(pk).map((x) => `<p class="odds-signal">${x}</p>`).join('');
  return `<section class="dlg-sec" aria-label="Where the money is"><h3 class="sub-h">Where the money is<span>Public count</span></h3>
    <div class="card odds-splits">${part('Moneyline', sp.ml, home, away)}${part('Run line', sp.rl, home, away)}${part('Total', sp.t, 'Over', 'Under')}
    ${sig || '<p class="odds-signal muted">Tickets and money are saying the same thing here.</p>'}</div></section>`;
}
// Reverse moves and big-bet sides, in plain words.
function oddsSignals(pk) {
  const O = oddsGame(pk), g = S.games.get(pk);
  const sp = O?.splits;
  if (!sp || !g) return [];
  const out = [];
  const name = (side) => oddsTeam(g, side).name || oddsTeam(g, side).abbr;
  const open = O.open, now = oddsMarket(O).L;
  if (sp.ml && open?.ml && now?.ml) {
    const moved = oddsScale(now.ml[0]) - oddsScale(open.ml[0]); // + = home got more favored
    const pub = sp.ml.tix >= 60 ? 'home' : sp.ml.tix <= 40 ? 'away' : null;
    if (pub && Math.abs(moved) >= 10 && ((pub === 'home' && moved < 0) || (pub === 'away' && moved > 0))) {
      const other = pub === 'home' ? 'away' : 'home';
      out.push(`<b>The price is moving against the public.</b> ${pub === 'home' ? sp.ml.tix : 100 - sp.ml.tix}% of tickets are on the ${esc(name(pub))}, yet the ${esc(name(other))} got ${Math.abs(moved)} cents shorter since it opened. That's usually bigger money on the other side.`);
    }
    if (sp.ml.money != null) {
      const gap = sp.ml.money - sp.ml.tix;
      if (Math.abs(gap) >= 12) {
        const side = gap > 0 ? 'home' : 'away';
        out.push(`<b>Bigger bets on the ${esc(name(side))}.</b> ${gap > 0 ? sp.ml.tix : 100 - sp.ml.tix}% of tickets but ${gap > 0 ? sp.ml.money : 100 - sp.ml.money}% of the money.`);
      }
    }
  }
  if (sp.t && open?.t?.line != null && now?.t?.line != null) {
    const d = now.t.line - open.t.line;
    if (sp.t.tix >= 60 && d <= -0.5) out.push(`<b>The total is falling against the public.</b> ${sp.t.tix}% of tickets are on the over, but the number is down ${oddsTrim(Math.abs(d))} from ${oddsTrim(open.t.line)}.`);
    if (sp.t.tix <= 40 && d >= 0.5) out.push(`<b>The total is rising against the public.</b> ${100 - sp.t.tix}% of tickets are on the under, but the number is up ${oddsTrim(d)} from ${oddsTrim(open.t.line)}.`);
  }
  return out;
}
// Wind is the weather that moves a baseball total.
function oddsWxHTML(pk) {
  const O = oddsGame(pk), g = S.games.get(pk);
  const w = O?.wx;
  if (!w || !oddsIsPre(g)) return '';
  if (w.roof === 'Dome') return `<section class="dlg-sec" aria-label="Weather"><h3 class="sub-h">First pitch weather</h3><div class="card odds-wx"><div class="odds-wx-v">Dome</div><p>Indoors: no wind, no rain, nothing to price in.</p></div></section>`;
  const note = w.wind >= 15
    ? `Wind around ${w.wind} mph, gusting to ${w.gust}. Strong wind is the weather that moves a total most; which way depends on whether it's blowing out or in at this park.`
    : w.wind <= 6 ? 'Close to still. Wind isn’t a factor tonight.' : `A light ${w.wind} mph breeze out of the ${esc(w.dir || '')}.`;
  return `<section class="dlg-sec" aria-label="Weather"><h3 class="sub-h">First pitch weather<span>${esc(w.roof === 'Retractable' ? 'Retractable roof' : 'Open air')}</span></h3>
    <div class="card odds-wx"><div class="odds-wx-v"><span class="num">${w.wind}</span><small>mph ${esc(w.dir || '')}</small></div>
    <div class="odds-wx-k">${w.temp != null ? `${w.temp}°` : ''}${w.gust ? ` · gusts ${w.gust}` : ''}${w.pop != null ? ` · ${w.pop}% rain` : ''}</div>
    <p>${note}</p></div></section>`;
}
// Key numbers, measured from last season's finals.
function oddsKeysHTML(pk) {
  const k = ODDS.keys;
  const O = oddsGame(pk);
  if (!k?.n) return '';
  const total = oddsMarket(O).L?.t?.line ?? null;
  const pct = (o, x) => ((o[x] || 0) / k.n) * 100;
  const mx = (o, list) => Math.max(...list.map((x) => o[x] || 0), 1);
  const margins = [1, 2, 3, 4, 5, 6, 7, 8];
  const mMax = mx(k.margin, margins);
  const around = total == null ? [6, 7, 8, 9, 10, 11] : [-2, -1, 0, 1, 2, 3].map((d) => Math.round(total + d - 0.5)).filter((x) => x > 0);
  const tMax = mx(k.total, around);
  const bars = (list, src, max, on) => `<div class="odds-hist">${list.map((x) => `<div class="${on(x) ? 'on' : ''}" title="${x}: ${pct(src, x).toFixed(1)}%"><i style="height:${((src[x] || 0) / max) * 100}%"></i><span>${x}</span></div>`).join('')}</div>`;
  const oneRun = pct(k.margin, 1).toFixed(1);
  const whole = total != null && Number.isInteger(total);
  const lands = total == null ? ''
    : whole ? ` This total sits on ${oddsTrim(total)}, which came up in ${pct(k.total, total).toFixed(1)}% of games last season — those are the pushes.`
    : ` ${oddsTrim(Math.floor(total))} came up in ${pct(k.total, Math.floor(total)).toFixed(1)}% of games and ${oddsTrim(Math.ceil(total))} in ${pct(k.total, Math.ceil(total)).toFixed(1)}%, so the hook here is worth shopping.`;
  return `<section class="dlg-sec" aria-label="Key numbers"><h3 class="sub-h">Key numbers<span>${k.season} finals</span></h3>
    <div class="card odds-keys">
      <div class="odds-keys-h">Winning margin</div>${bars(margins, k.margin, mMax, (x) => x === 1)}
      <p><b>${oneRun}% of games were decided by one run</b> last season, out of ${k.n.toLocaleString()}. That's why the run line sits at 1.5: the favourite laying it has to win by two.</p>
      <div class="odds-keys-h">Combined runs</div>${bars(around, k.total, tMax, (x) => total != null && (x === Math.floor(total) || x === Math.ceil(total)))}
      <p>Odd totals land more often than the even ones beside them, because an odd total means an odd winning margin, and one-run games are the most common result of all.${lands}</p>
    </div></section>`;
}
// The first five innings, book by book, and what each team is priced to score on its own.
function oddsFiveHTML(pk) {
  const O = oddsGame(pk), g = S.games.get(pk);
  const f5 = O?.f5, tt = O?.tt;
  if (!f5 && !tt) return '';
  const home = oddsTeam(g, 'home'), away = oddsTeam(g, 'away');
  const order = [...ODDS.books, ...ODDS_BOOKS].map((b) => b.key).filter((k, i, a) => a.indexOf(k) === i);
  const keys = f5 ? ['cons', ...order.filter((k) => k !== 'cons' && k !== 'open' && f5[k])].filter((k) => f5[k]) : [];
  const best = (m, side) => oddsBestIn(f5, m, side);
  const cell = (k, m, side) => {
    const p = oddsSide(f5[k], m, side);
    if (!p || p.odds == null) return '<span class="odds-px na" aria-hidden="true">—</span>';
    const { main, sub } = oddsTwoLine(m, side, p);
    const b = best(m, side);
    const isBest = oddsIsPre(g) && k !== 'cons' && !!b && (b.book === k || (p.odds === b.odds && (m === 'ml' || p.line === b.line)) && !!oddsQuote(f5[k], m, side)?.actionable);
    const who = m === 't' ? (side === 'over' ? 'Over' : 'Under') : oddsTeam(g, side).name;
    const label = `${oddsBookFull(k)}, first five innings, ${who} ${oddsSpokenPrice(m, side, p)}${isBest ? ', best price' : ''}. Opens a bet slip.`;
    const q = oddsQuote(f5[k], m, side);
    if (!oddsIsPre(g) || !q?.actionable || ODDS_NOT_BETTABLE.has(k)) return `<span class="odds-px na" title="${esc(oddsQuoteNote(q))}"><span class="num">${esc(main)}</span>${sub ? `<small class="num">${esc(sub)}</small>` : ''}<small>${oddsIsPre(g) ? oddsStateLabel(q) : 'Recorded'}</small></span>`;
    return oddsHandoff(g,f5[k],'f5'+m,side,k,label,`<button type="button" class="odds-px${isBest ? ' best' : ''}" data-odds-bet="${pk}|f5${m}|${side}|${k}" aria-label="${esc(label)}"><span class="num">${esc(main)}</span>${sub ? `<small class="num">${esc(sub)}</small>` : ''}</button>`);
  };
  const rows = keys.map((k) => `<tr><td><div class="odds-bk">${esc(oddsBookName(k))}</div></td><td>${cell(k, 'ml', 'away')}</td><td>${cell(k, 'ml', 'home')}</td><td>${cell(k, 'rl', 'away')}</td><td>${cell(k, 'rl', 'home')}</td><td>${cell(k, 't', 'over')}</td><td>${cell(k, 't', 'under')}</td></tr>`).join('');
  const ttCards = tt ? ['away', 'home'].filter((sd) => tt[sd]?.pts != null).map((sd) => `<div><div class="odds-tt-k">${esc(oddsTeam(g, sd).abbr)} team total</div><div class="odds-tt-v num">${oddsTrim(tt[sd].pts)}</div><div class="odds-tt-x">o ${esc(oddsFmt(tt[sd].over))} · u ${esc(oddsFmt(tt[sd].under))}</div></div>`).join('') : '';
  return `<section class="dlg-sec" aria-label="First five innings and team totals"><h3 class="sub-h">First five innings<span>${keys.length ? `${keys.length} books` : 'Team totals'}</span></h3>
    ${rows ? `<div class="card odds-f5"><table class="odds-f5t"><thead><tr><th>Book</th><th>${esc(away.abbr)} ML</th><th>${esc(home.abbr)} ML</th><th>${esc(away.abbr)} RL</th><th>${esc(home.abbr)} RL</th><th>Over</th><th>Under</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="odds-note">ML = moneyline · RL = run line; PK is a zero run line. First five innings settles on the score after five complete innings. If the game is called before that, these bets are void.</p></div>` : ''}
    ${ttCards ? `<div class="odds-tt">${ttCards}</div>` : ''}</section>`;
}

// A number you saw at a window. Private to this device.
function oddsCounterHTML(pk) {
  const g = S.games.get(pk);
  const mine = ODDS.manual[pk] || {};
  const books = [...ODDS.books, ...ODDS_BOOKS].filter((b, i, a) => a.findIndex((x) => x.key === b.key) === i).filter((b) => b.nv || b.sharp);
  const pick = ODDS.counterBook && books.some((b) => b.key === ODDS.counterBook) ? ODDS.counterBook : books[0]?.key;
  const have = Object.entries(mine).map(([k, L]) => `<li><span class="tag">${esc(oddsBookName(k))}</span><span class="num">${L.ml ? `${oddsFmt(L.ml[0])} / ${oddsFmt(L.ml[1])}` : ''}${L.t ? ` · o/u ${oddsTrim(L.t.line)}` : ''}</span><span class="faint">${esc(oddsAgo(L.seen))}</span><button type="button" class="odds-more" data-odds-mdel="${pk}|${k}">Remove</button></li>`).join('');
  return `<section class="dlg-sec" aria-label="Add a number you saw"><h3 class="sub-h">Standing at a window?<span>Only you see these</span></h3>
    <div class="card odds-counter">
      <p class="odds-lede">Type what the board says. It shows on your board with a marker until that book's feed reports something newer.</p>
      <div class="chips">${books.map((b) => `<button type="button" class="chip" data-odds-mbook="${b.key}" aria-pressed="${b.key === pick}">${esc(b.short)}</button>`).join('')}</div>
      <div class="fgrid">
        <label class="fld">${esc(oddsTeam(g, 'home').abbr)} moneyline<input class="inp" id="mMlHome" inputmode="text" autocomplete="off" placeholder="-145"></label>
        <label class="fld">${esc(oddsTeam(g, 'away').abbr)} moneyline<input class="inp" id="mMlAway" inputmode="text" autocomplete="off" placeholder="+125"></label>
        <label class="fld">Total<input class="inp" id="mTotal" inputmode="decimal" autocomplete="off" placeholder="8.5"></label>
        <label class="fld">Over / under juice<input class="inp" id="mOver" inputmode="text" autocomplete="off" placeholder="-115"></label>
      </div>
      <div class="err" id="mErr" role="alert"></div>
      <button type="button" class="btn" data-odds-msave="${pk}">Save this number</button>
      ${have ? `<ul class="odds-mine">${have}</ul>` : ''}
    </div></section>`;
}

function oddsSheetHTML(pk) {
  const g = S.games.get(pk);
  const away = oddsTeam(g, 'away'), home = oddsTeam(g, 'home');
  const pre = oddsIsPre(g);
  const O = oddsGame(pk);
  const nv = oddsBookKeys(O).filter((k) => ODDS_NV_LINK[k]);
  const links = (nv.length ? nv : Object.keys(ODDS_NV_LINK)).map((k) => `<a class="lbtn odds-nv" href="${ODDS_NV_LINK[k]}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(oddsBookFull(k))} Nevada sportsbook in a new tab">${esc(oddsBookName(k))} ↗</a>`).join('');
  return `<div class="odds-sheet">
    <div class="odds-sh-head">
      <div class="odds-sh-teams">${g ? `${logo(away.id)}${logo(home.id)}` : ''}</div>
      <div style="min-width:0"><h2 id="dlgTitle">${esc(away.name || away.abbr)} at ${esc(home.name || home.abbr)}</h2>
      <p class="muted odds-sh-sub">${g ? esc(pre ? `First pitch ${timeLabel(g.start)}` : gameStatus(g)) : ''}${g?.venue?.name ? ` · ${esc(g.venue.name)}` : ''}</p></div>
    </div>
    <div id="oddsSheetMove">${oddsSheetMoveHTML(pk)}</div>
    <section class="dlg-sec" aria-label="Line history"><div id="oddsChart">${oddsChartBlock(pk)}</div></section>
    <section class="dlg-sec" aria-label="Every book"><div id="oddsTable">${oddsTableHTML(pk)}</div></section>
    ${oddsFiveHTML(pk)}
    ${oddsSplitsHTML(pk)}
    ${oddsWxHTML(pk)}
    <div id="oddsExtra">${oddsExtraHTML(pk)}</div>
    ${oddsKeysHTML(pk)}
    ${pre ? oddsCounterHTML(pk) : ''}
    <section class="dlg-sec" aria-label="Nevada sportsbooks">
      <h3 class="sub-h">Open a Nevada book<span>For use in Nevada</span></h3>
      <div class="links odds-links">${links}</div>
    </section>
    ${g ? `<div class="links"><button type="button" class="lbtn" data-game="${pk}">Scores and every at-bat</button></div>` : ''}
    <p class="odds-note">Source clocks determine quote status. A recent app check does not make an old price current. Recorded prices remain available as historical context.</p>
  </div>`;
}
// Injury report (full league list and injured-list moves) and each book's opener and close (server: shared/injuries.js,
// shared/reference-lines.js). Moneyline only, which is what the MLB board prices.
function oddsExtraHTML(pk) {
  const X = ODDS.sheetExtra; if (!X || X.pk !== pk) return '';
  const g = S.games.get(pk), away = oddsTeam(g, 'away'), home = oddsTeam(g, 'home');
  const parts = [];
  const R = X.injuryReport;
  if (R && (R.away?.length || R.home?.length || R.ilMoves)) {
    const side = (s, t) => {
      const rows = (R[s] || []).slice(0, 12), moves = (R.ilMoves?.[s] || []).slice(0, 4);
      return `<div><h4 class="sub-h">${esc(t.abbr || t.name || s)}</h4>${rows.length ? rows.map((r) => `<p class="inj-r"><b>${esc(r.status || '')}</b> ${esc(r.name)}${r.pos ? ` <small>${esc(r.pos)}</small>` : ''}${r.comment ? `<br><small>${esc(r.comment)}</small>` : ''}</p>`).join('') : '<p class="muted">No one listed.</p>'}${moves.map((m) => `<p class="inj-r"><small>${esc(m.date || '')} · ${esc(m.text)}</small></p>`).join('')}</div>`;
    };
    parts.push(`<section class="dlg-sec" aria-label="Injury report"><h3 class="sub-h">Injury report<span>Full league list and injured-list moves</span></h3><div class="odds-inj">${side('away', away)}${side('home', home)}</div></section>`);
  }
  const F = X.reference;
  if (F && typeof LinesBoard !== 'undefined') {
    const O = oddsGame(pk), cur = oddsIsPre(g) ? (O?.books || {}) : {};
    const keys = [...new Set([...Object.keys(F.open || {}), ...Object.keys(F.close || {})])];
    const q = (M, i = 0) => (M && M.prices ? { line: M.line ?? null, price: M.prices[i] ?? null, pHome: LinesBoard.noVig(M.prices), at: M.observed_at?.[i] || null } : null);
    const now = (L, m) => {
      if (!L) return null;
      if (m === 's') return L.rl?.line == null ? null : { line: L.rl.line, price: L.rl.odds?.[0] ?? null };
      if (m === 't') return L.t?.line == null ? null : { line: L.t.line, price: L.t.odds?.[0] ?? null };
      const p = LinesBoard.noVig(L.ml); return p == null ? null : { price: L.ml[0], pHome: p };
    };
    const rows = (m) => keys.map((k) => ({ key: k, name: oddsBookFull(k), open: q(F.open?.[k]?.[m]), now: now(cur[k], m), close: q(F.close?.[k]?.[m]) })).filter((r) => r.open || r.close);
    parts.push(LinesBoard.html(`m${pk}`, { home: home.abbr || home.name, away: away.abbr || away.name, history: F.history || null, start: Date.parse(g?.start),
      markets: { ml: { label: 'Moneyline', rows: rows('ml') }, s: { label: 'Run line', rows: rows('s') }, t: { label: 'Total', rows: rows('t') } } }));
  }
  return parts.join('');
}
function oddsSheetMoveHTML(pk) {
  const g = S.games.get(pk), O = oddsGame(pk);
  if (!O) return '';
  return oddsMovement(g, O, oddsIsPre(g));
}

// The chart uses only recorded observations. A receipt timestamp is never called a source quote time.
const ODDS_CHART_MKTS = [['ml', 'Moneyline'], ['rl', 'Run line'], ['t', 'Total']];
function oddsHistorySeries(h, mkt) {
  const validOdds = (o) => Number.isFinite(o) && Math.abs(o) >= 100;
  return Object.entries(h?.b || {}).filter(([k]) => k !== 'open').map(([k, b]) => ({ k,
    pts: (b?.[mkt] || []).filter((r) => Array.isArray(r) && Number.isFinite(r[0]) && r[0] > 0 && r[0] <= serverNow() && (mkt === 'ml' ? validOdds(r[1]) : Number.isFinite(r[1]) && validOdds(r[2])))
      .map((r) => ({ at: r[0], value: mkt === 'ml' ? oddsScale(r[1]) : r[1], line: mkt === 'ml' ? null : r[1], odds: mkt === 'ml' ? r[1] : r[2], opposite: mkt === 'ml' ? r[2] : r[3] }))
      .sort((a, b) => a.at - b.at),
  })).filter((s) => s.pts.length);
}
function oddsHistorySelection(series) {
  const one = series.find((s) => s.k === ODDS.chartBook) || series.find((s) => s.k === 'cons') || series[0];
  if (!one) return null;
  let index = one.pts.length - 1;
  if (Number.isFinite(ODDS.chartAt)) { index = one.pts.findLastIndex((p) => p.at <= ODDS.chartAt); if (index < 0) index = 0; }
  return { one, index, point: one.pts[index] };
}
function oddsObservationText(sel, mkt, g) {
  if (!sel) return '';
  const p = sel.point, side = mkt === 't' ? 'over' : 'home';
  const when = new Date(p.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
  const who = mkt === 't' ? 'Over' : oddsTeam(g, 'home').abbr;
  const opposite = Number.isFinite(p.opposite) && Math.abs(p.opposite) >= 100 ? ` · ${mkt === 't' ? 'Under' : oddsTeam(g, 'away').abbr} ${oddsFmt(p.opposite)}` : '';
  return `${oddsBookFull(sel.one.k)} · ${who} ${oddsMainTxt(mkt, side, p)}${opposite}. Recorded ${when}. Observation ${sel.index + 1} of ${sel.one.pts.length}.`;
}
function oddsChartBlock(pk) {
  const h = ODDS.sheetHist, g = S.games.get(pk), mkt = ODDS.chartMkt;
  const seg = `<div class="seg odds-chart-seg" role="group" aria-label="History market">${ODDS_CHART_MKTS.map(([k, l]) => `<button type="button" data-odds-chart="${k}" data-fk="ch${k}" aria-pressed="${mkt === k}">${l}</button>`).join('')}</div>`;
  const head = `<h3 class="sub-h">Price history<span>${mkt === 't' ? 'Total runs' : esc(oddsTeam(g, 'home').abbr) + (mkt === 'rl' ? ' run line' : ' moneyline')}</span></h3>${seg}`;
  if (!h) return `${head}<div class="odds-chart-empty" role="status">Loading recorded observations…</div>`;
  const series = oddsHistorySeries(h, mkt), sel = oddsHistorySelection(series);
  if (!sel) return `${head}<div class="odds-chart-empty">${h.failed ? 'History could not be loaded.' : 'No recorded observations for this market yet.'}${h.failed ? '<button type="button" class="lbtn" data-odds-history-retry>Retry history</button>' : ''}</div>`;
  return `${head}<div class="odds-chart-panel"><div class="odds-history-controls"><label>Sportsbook<select id="oddsHistoryBook" data-fk="historybook">${series.map((s) => `<option value="${esc(s.k)}"${s.k === sel.one.k ? ' selected' : ''}>${esc(oddsBookName(s.k))} · ${s.pts.length} observation${s.pts.length === 1 ? '' : 's'}</option>`).join('')}</select></label><span>${series.length} recorded sources</span></div>
    ${oddsChartSVG(h, oddsGame(pk), g, mkt, chartW())}
    <label class="odds-history-scrub">Explore observations<input type="range" id="oddsHistoryCursor" data-fk="historycursor" min="0" max="${sel.one.pts.length - 1}" step="1" value="${sel.index}"${sel.one.pts.length === 1 ? ' disabled' : ''} aria-label="Recorded price observation" aria-valuetext="${esc(oddsObservationText(sel, mkt, g))}"></label>
    <p class="odds-observation" id="oddsObservation" aria-live="polite">${esc(oddsObservationText(sel, mkt, g))}</p>
    <p class="odds-history-note">Times are app records. Historical source quote timestamps are unavailable. Lines stop at their last observation.${mkt === 'rl' ? ' Run line changes are shown in runs; price is listed with each observation.' : ''}</p></div>`;
}
function oddsChartSVG(h, O, g, mkt, width) {
  const series = oddsHistorySeries(h, mkt), sel = oddsHistorySelection(series);
  if (!sel) return '';
  const W = Math.max(270, width || 600), H = W < 500 ? 210 : 238, left = 46, right = 22, top = 20, bottom = 30;
  const all = series.flatMap((s) => s.pts), first = Math.min(...all.map((p) => p.at)), last = Math.max(...all.map((p) => p.at));
  const x0 = first === last ? first - 60e3 : first, x1 = first === last ? last + 60e3 : last;
  let lo = Math.min(...all.map((p) => p.value)), hi = Math.max(...all.map((p) => p.value));
  const minSpan = mkt === 'ml' ? 20 : 1;
  if (hi - lo < minSpan) { const mid = (lo + hi) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const pad = (hi - lo) * .15; lo -= pad; hi += pad;
  const X = (t) => (left + (t - x0) / (x1 - x0) * (W - left - right)).toFixed(1);
  const Y = (v) => (top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom)).toFixed(1);
  const fmt = (v) => mkt === 'ml' ? oddsFmt(oddsUnscale(v)) : mkt === 'rl' ? oddsFmtLine(v) : oddsTrim(v);
  const step = mkt === 'ml' ? [5, 10, 20, 50, 100].find((n) => (hi - lo) / n <= 4) || 100 : [0.5, 1, 2, 5, 10].find((n) => (hi - lo) / n <= 4) || 10;
  const ticks = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const grid = ticks.map((v) => `<line class="gl" x1="${left}" x2="${W - right}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${left - 8}" y="${+Y(v) + 4}" text-anchor="end">${esc(fmt(v))}</text>`).join('');
  const path = (pts) => pts.map((p, i) => i ? `H${X(p.at)} V${Y(p.value)}` : `M${X(p.at)},${Y(p.value)}`).join(' ');
  const lines = [...series].sort((a, b) => Number(a.k === sel.one.k) - Number(b.k === sel.one.k)).map((s) => `<path class="ln ${s.k === sel.one.k ? 't2' : 't0'}" d="${path(s.pts)}"><title>${esc(oddsBookFull(s.k))}</title></path>`).join('');
  const dots = sel.one.pts.map((p, i) => `<circle class="odds-history-point${i === sel.index ? ' selected' : ''}" data-history-point="${i}" cx="${X(p.at)}" cy="${Y(p.value)}" r="${i === sel.index ? 4.5 : 2.5}"/>`).join('');
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `<svg class="odds-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${oddsBookFull(sel.one.k)} recorded ${mkt === 'ml' ? 'moneyline' : mkt === 'rl' ? 'run line' : 'total'}. ${sel.one.pts.length} observations. ${oddsObservationText(sel, mkt, g)}`)}">${grid}${lines}<line class="odds-history-line" id="oddsHistoryLine" x1="${X(sel.point.at)}" x2="${X(sel.point.at)}" y1="${top}" y2="${H - bottom}"/>${dots}<text class="ax" x="${left}" y="${H - 6}">${esc(time(first))}</text><text class="ax" x="${W - right}" y="${H - 6}" text-anchor="end">${esc(time(last))}</text></svg>`;
}
function oddsHistoryScrub(index) {
  const series = oddsHistorySeries(ODDS.sheetHist, ODDS.chartMkt), sel = oddsHistorySelection(series);
  if (!sel) return;
  const n = Math.max(0, Math.min(sel.one.pts.length - 1, Math.round(Number(index) || 0)));
  ODDS.chartAt = sel.one.pts[n].at;
  const next = { one: sel.one, index: n, point: sel.one.pts[n] };
  const text = oddsObservationText(next, ODDS.chartMkt, S.games.get(ODDS.sheetPk));
  const readout = $('#oddsObservation'); if (readout) readout.textContent = text;
  $('#oddsHistoryCursor')?.setAttribute('aria-valuetext', text);
  const points = document.querySelectorAll('[data-history-point]');
  points.forEach((p) => { const selected = Number(p.dataset.historyPoint) === n; p.classList.toggle('selected', selected); p.setAttribute('r', selected ? '4.5' : '2.5'); if (selected) { const x = p.getAttribute('cx'); $('#oddsHistoryLine')?.setAttribute('x1', x); $('#oddsHistoryLine')?.setAttribute('x2', x); } });
}

// Every book: moneyline, run line and total, best price marked, price age when it's over 5 minutes.
function oddsLiveTableHTML(pk) {
  const O = oddsGame(pk), g = S.games.get(Number(pk));
  if (g?.state !== 'Live') return '';
  const books = Object.keys(O?.live || {}).filter((k) => !ODDS_NOT_BETTABLE.has(k));
  const cells = (book, mkt, sides) => sides.map((side) => oddsLiveCell(g, O, mkt, side, book, oddsLiveBest(g, O, mkt, side))).join('');
  return `<h3 class="sub-h">Live prices<span>Source-verified prices only</span></h3><p class="odds-note">Top: away / over · bottom: home / under. Unavailable prices cannot prefill a ticket. Pregame closing history stays below.</p>${books.length ? `<div class="card odds-tbl-wrap"><table class="odds-tbl"><thead><tr><th scope="col">Book</th><th scope="col">Money</th><th scope="col">Run line</th><th scope="col">Total</th></tr></thead><tbody>${books.map((book) => `<tr><th scope="row">${esc(oddsBookName(book))}</th><td>${cells(book, 'ml', ['away', 'home'])}</td><td>${cells(book, 'rl', ['away', 'home'])}</td><td>${cells(book, 't', ['over', 'under'])}</td></tr>`).join('')}</tbody></table></div>` : '<p class="odds-none">Live quotes unavailable.</p>'}`;
}
function oddsTableHTML(pk) {
  const O = oddsGame(pk), g = S.games.get(pk);
  if (!O) return '<h3 class="sub-h">Every book</h3><div class="odds-chart-empty">No prices for this game yet.</div>';
  const pre = oddsIsPre(g);
  const keys = [...(O.books?.cons ? ['cons'] : []), ...(O.open || O.books?.open ? ['open'] : []), ...oddsBookKeys(O)];
  const best = {};
  for (const mkt of ['ml', 'rl', 't']) for (const s of mkt === 't' ? ['over', 'under'] : ['away', 'home']) best[`${mkt}|${s}`] = pre ? oddsBest(O, mkt, s) : null;
  const away = oddsTeam(g, 'away'), home = oddsTeam(g, 'home');
  const cell = (k, L, mkt, side) => {
    const p = oddsSide(L, mkt, side);
    if (!p || p.odds == null) return '<span class="odds-tp na" aria-label="No price">—</span>';
    const txt = mkt === 'ml' ? oddsFmt(p.odds) : mkt === 'rl' ? `${oddsFmtLine(p.line)} ${oddsFmt(p.odds)}` : `${side === 'over' ? 'o' : 'u'}${oddsTrim(p.line)} ${oddsFmt(p.odds)}`;
    const b = best[`${mkt}|${side}`];
    const isBest = !!b && (b.book === k || (k !== 'cons' && k !== 'open' && p.odds === b.odds && (mkt === 'ml' || p.line === b.line) && !!oddsQuote(L, mkt, side)?.actionable));
    const who = mkt === 't' ? (side === 'over' ? 'Over' : 'Under') : (side === 'home' ? home : away).abbr;
    const fl = oddsFlash(pk, `k|${k}|${mkt}|${side}`);
    const spoken = `${oddsBookFull(k)}, ${who} ${ODDS_MKT_WORD[mkt]} ${oddsSpokenPrice(mkt, side, p)}${isBest ? ', best price' : ''}.${fl.label}`;
    const q = oddsQuote(L, mkt, side), state = k === 'open' || !pre ? 'Recorded' : oddsStateLabel(q);
    if (!pre || ODDS_NOT_BETTABLE.has(k) || !q?.actionable) return oddsHandoff(g,L,mkt,side,k,spoken,`<span class="odds-tp na${isBest ? ' best' : ''}${fl.cls}"${fl.style} role="img" title="${esc(oddsQuoteNote(q))}" aria-label="${esc(spoken + ' ' + state)}"><span class="num">${esc(txt)}</span><small>${state}</small></span>`);
    return oddsHandoff(g,L,mkt,side,k,spoken,`<button type="button" class="odds-tp${isBest ? ' best' : ''}${fl.cls}"${fl.style} data-fk="t${k}${mkt}${side}" data-odds-bet="${pk}|${mkt}|${side}|${k}" aria-label="${esc(`${spoken} Opens a bet slip.`)}"><span class="num">${esc(txt)}</span><small>${isBest ? 'Best · fresh' : 'Fresh'}</small></button>`);
  };
  const rows = keys.map((k) => {
    const L = k === 'open' ? O.open || O.books?.open : O.books[k];
    const type = ODDS_NOT_BETTABLE.has(k) ? (k === 'cons' ? 'Average' : 'Where it started') : oddsBookType(k);
    const age = oddsAgeMin(L?.seen);
    const ageTxt = !ODDS_NOT_BETTABLE.has(k) && age != null && age > 5 ? `${age < 120 ? `${age} min` : `${Math.round(age / 60)} hr`} old` : '';
    return `<tr class="${ODDS_NOT_BETTABLE.has(k) ? 'ref' : ''}${oddsStale(L) ? ' stale' : ''}">
      <th scope="row"><b>${esc(oddsBookName(k))}</b>${type ? `<span>${esc(type)}</span>` : ''}${ageTxt ? `<em>${esc(ageTxt)}</em>` : ''}</th>
      <td>${cell(k, L, 'ml', 'away')}${cell(k, L, 'ml', 'home')}</td>
      <td>${cell(k, L, 'rl', 'away')}${cell(k, L, 'rl', 'home')}</td>
      <td>${cell(k, L, 't', 'over')}${cell(k, L, 't', 'under')}</td>
    </tr>`;
  }).join('');
  return `${oddsLiveTableHTML(pk)}<h3 class="sub-h">${pre ? 'Every book' : 'Pregame closing context'}<span>${pre ? `Top: ${esc(away.abbr)} / over · bottom: ${esc(home.abbr)} / under` : 'Last prices before first pitch'}</span></h3>
    <div class="card odds-tbl-wrap"><table class="odds-tbl">
      <thead><tr><th scope="col">Book</th><th scope="col">Money</th><th scope="col">Run line</th><th scope="col">Total</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

// ------------------------------------------------------------ Edge Finder MLB
/* How each book's price compares with the sharp price, honestly (ported from Hook & Ladder's edge.js).

   The sharp price is Pinnacle's (else Circa's) with the bookmaker's cut removed, and only when that book listed it in
   the last 10 minutes. If neither is fresh, there is no comparison: the market consensus is never used as "fair".
   MLB v1 compares only at the same number (the same run line, the same total). Moneylines remove the cut with the
   power method (proportional removal flatters underdogs).

   Gap = expected return per $1 at that price if the sharp price is right: P(win) × decimal odds + P(push) − 1,
   where P(win) is the no-vig chance conditional on no push and P(push), for a whole-number total, is how often
   last season's games landed on exactly that number.
     Solid      the gap is at least twice its uncertainty AND the other books agree (still +1% against their median).
     Thin       the gap is bigger than its uncertainty and the other books don't contradict it.
     Weak read  everything else. Hidden unless you ask for it.
   Presentation: sorted by first pitch, whole percentages, no stakes, no alerts; rows open the game odds sheet. */
const ODDS_EDGE_MIN = 0.01;          // shown from +1%
const ODDS_EDGE_MAX = 0.12;          // above this it's almost always a stale or broken price
const ODDS_EDGE_ML_LONG = 500;       // skip moneylines longer than +500
const ODDS_EDGE_SRC = ['pin', 'circa'];
const ODDS_SHARP_FRESH = 10 * 60e3;
const ODDS_PUSH_T = 0.085;           // fallback until last season's finals are loaded
// A whole-number total pushes when the game lands exactly on it, and that chance is not the same at 7 as at 11.
// Measured from last season's finals (/api/keys) rather than assumed; the flat number is only a fallback.
function oddsPushT(line) {
  const k = ODDS.keys;
  const n = k?.n ? k.n : 0;
  const hit = n ? Number(k.total?.[String(line)]) || 0 : 0;
  return n > 500 ? hit / n : ODDS_PUSH_T;
}
const ODDS_MKTS = ['ml', 'rl', 't'];
// First-five markets price off the first-five book, with the same maths as the full game.
const ODDS_F5_BASE = { f5ml: 'ml', f5rl: 'rl', f5t: 't' };
const oddsBase = (mkt) => ODDS_F5_BASE[mkt] || mkt;
const oddsSetFor = (O, mkt) => (ODDS_F5_BASE[mkt] ? O?.f5 : O?.books) || {};
const ODDS_CONF = { solid: 'Solid', thin: 'Thin', weak: 'Weak read' };

// Chance for side A with the cut removed. Moneylines: power method, find k with pA^k + pB^k = 1.
function oddsNoVig(mkt, a, b) {
  const pa = oddsImp(a), pb = oddsImp(b);
  if (!(pa > 0 && pb > 0 && pa < 1 && pb < 1)) return null;
  if (mkt !== 'ml') return pa / (pa + pb);
  let lo = 0.5, hi = 4;
  for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; if (pa ** k + pb ** k > 1) lo = k; else hi = k; }
  return pa ** ((lo + hi) / 2);
}
function oddsSharp(O, mkt) {
  const base = oddsBase(mkt);
  const set = oddsSetFor(O, mkt);
  const [a, b] = base === 't' ? ['over', 'under'] : ['home', 'away'];
  for (const k of ODDS_EDGE_SRC) {
    const L = set[k];
    const q = oddsQuote(L, base, a), age = q?.seen ? serverNow() - q.seen : null;
    if (!oddsPairFresh(L, base) || age == null || age > ODDS_SHARP_FRESH) continue; // sharp prices must be recent
    const pa = oddsSide(L, base, a), pb = oddsSide(L, base, b);
    if (!pa || !pb || pa.odds == null || pb.odds == null) continue;
    if (base !== 'ml' && pa.line == null) continue;
    const p = oddsNoVig(base, pa.odds, pb.odds);
    if (p == null) continue;
    return { book: k, line: pa.line, p, sideA: a, age };
  }
  return null;
}
// Median no-vig chance for this side among the other fresh books hanging this exact number.
function oddsMarketP(O, mkt, side, line, exclude) {
  const base = oddsBase(mkt);
  const ps = [];
  for (const [k, L] of Object.entries(oddsSetFor(O, mkt))) {
    if (k === exclude || ODDS_NOT_BETTABLE.has(k) || !oddsPairFresh(L, base)) continue;
    const a = oddsSide(L, base, side), b = oddsSide(L, base, oddsOther(side));
    if (!a || !b || a.odds == null || b.odds == null) continue;
    if (base !== 'ml' && a.line !== line) continue;
    const p = oddsNoVig(base, a.odds, b.odds);
    if (p != null) ps.push(p);
  }
  if (ps.length < 2) return null;
  ps.sort((x, y) => x - y);
  const mid = ps.length >> 1;
  return { p: ps.length % 2 ? ps[mid] : (ps[mid - 1] + ps[mid]) / 2, n: ps.length };
}
// True when no other book offers this side at as good a number or price (a lone outlier is often a stale line).
function oddsOnlyBook(O, mkt, side, line, odds, book) {
  const base = oddsBase(mkt);
  const d0 = oddsDec(odds);
  for (const [k, L] of Object.entries(oddsSetFor(O, mkt))) {
    if (k === book || ODDS_NOT_BETTABLE.has(k) || !L || oddsStale(L)) continue;
    const px = oddsQuote(L, base, side);
    if (!px?.actionable) continue;
    if (base !== 'ml') {
      const better = base === 't' ? (side === 'over' ? px.line < line : px.line > line) : px.line > line;
      if (better) return false;
      if (px.line !== line) continue;
    }
    if (oddsDec(px.odds) >= d0 - 0.05) return false;
  }
  return true;
}
// One price, fully read. The list and the bet slip both use this, so they always agree.
function oddsEdgePrice(pk, mkt, side, line, odds, book = null) {
  pk = Number(pk);
  const O = oddsGame(pk), g = S.games.get(pk);
  const base = oddsBase(mkt);
  if (!O || (!ODDS_MKTS.includes(mkt) && !ODDS_F5_BASE[mkt]) || odds == null || !Number.isFinite(+odds) || Math.abs(odds) < 100) return null;
  if (g && !oddsIsPre(g)) return null;
  if (!['home', 'away', 'over', 'under'].includes(side) || (base === 't') !== (side === 'over' || side === 'under')) return null;
  const target = book ? oddsQuote(oddsSetFor(O, mkt)[book], base, side) : null;
  if (book && (!target?.actionable || target.odds !== +odds || (base !== 'ml' && target.line !== +line))) return null;
  const F = oddsSharp(O, mkt);
  if (!F) return null;
  const pSide = side === F.sideA ? F.p : 1 - F.p;
  const sLine = base === 'ml' ? null : base === 't' ? F.line : side === 'home' ? F.line : -F.line;
  let push = 0;
  if (base !== 'ml') {
    if (line == null || !Number.isFinite(+line) || +line !== sLine) return null; // same number only
    if (Number.isInteger(+line)) { if (base === 'rl') return null; push = oddsPushT(+line); }
  }
  const d = oddsDec(odds);
  const w = pSide * (1 - push);
  const ev = w * d + push - 1;
  const M = oddsMarketP(O, mkt, side, base === 'ml' ? null : +line, book);
  const evMkt = M ? M.p * (1 - push) * d + push - 1 : null;
  let sig = 0.013;
  if (base === 'ml' && odds >= 150) sig = 0.025;
  if (push) sig += 0.005;
  const conf = ev >= 2 * sig && evMkt != null && evMkt >= 0.01 ? 'solid' : ev >= sig && (evMkt == null || evMkt > 0) ? 'thin' : 'weak';
  const L = book ? oddsSetFor(O, mkt)[book] : null;
  return {
    pk, g, mkt, side, book, line: base === 'ml' ? null : +line, odds: +odds, ev, evMkt, mktN: M?.n || 0,
    p: pSide, push, fairAm: oddsProbToAm(pSide), src: F.book, srcAge: F.age, sig, conf,
    onlyBook: book ? oddsOnlyBook(O, mkt, side, +line, +odds, book) : false,
    age: target?.seen ? serverNow() - target.seen : null,
  };
}
// For the bet slip: the fair chance of this price, from the same calculation as the list.
function oddsFairFor(pk, mkt, side, line, odds) {
  const e = oddsEdgePrice(pk, mkt, side, line, odds, null);
  return e ? { p: e.p, push: e.push, ev: e.ev, src: e.src, conf: e.conf } : null;
}
function oddsEdgeScore(g) {
  const out = [];
  const O = oddsGame(g?.pk);
  if (!O || !oddsIsPre(g)) return out;
  for (const mkt of ODDS_MKTS) {
    const F = oddsSharp(O, mkt);
    if (!F) continue;
    for (const side of mkt === 't' ? ['over', 'under'] : ['home', 'away']) {
      for (const k of oddsBookKeys(O)) {
        if (k === F.book) continue;
        const L = O.books[k];
        if (!L || oddsStale(L)) continue;
        const px = oddsSide(L, mkt, side);
        if (!px || px.odds == null || Math.abs(px.odds) < 100) continue;
        if (mkt === 'ml' && px.odds > ODDS_EDGE_ML_LONG) continue;
        const e = oddsEdgePrice(g.pk, mkt, side, px.line, px.odds, k);
        if (e && e.ev >= ODDS_EDGE_MIN && e.ev <= ODDS_EDGE_MAX) out.push(e);
      }
    }
  }
  return out;
}
const oddsShowWeak = () => !!store.get('edgeWeak', false);
// Rows for the list: the same price at several books is one row. Sorted by first pitch, never by size.
function oddsEdgeRows(all = false) {
  const groups = new Map();
  for (const e of oddsDayGames().filter(oddsIsPre).flatMap(oddsEdgeScore)) {
    if (!all && !oddsShowWeak() && e.conf === 'weak') continue;
    const k = `${e.pk}|${e.mkt}|${e.side}|${e.line}|${e.odds}`;
    const r = groups.get(k);
    if (!r) groups.set(k, { ...e, books: [e.book] });
    else { r.books.push(e.book); r.onlyBook = false; if (e.age != null && (r.age == null || e.age < r.age)) r.age = e.age; }
  }
  // Both sides of the same number showing a gap (Over 8.5 at one book, Under 8.5 at another) is the books disagreeing
  // with each other, not a lean: each side alone is close to a coin flip. Mark both rows so they say so.
  const num = (e) => (e.mkt === 't' ? e.line : e.line == null ? 'ml' : e.side === 'home' ? e.line : -e.line);
  const OTHER = { home: 'away', away: 'home', over: 'under', under: 'over' }, bySide = new Map();
  for (const r of groups.values()) { const k = `${r.pk}|${r.mkt}|${num(r)}|${r.side}`, b = bySide.get(k); if (!b || r.ev > b.ev) bySide.set(k, r); }
  for (const r of groups.values()) {
    const o = bySide.get(`${r.pk}|${r.mkt}|${num(r)}|${OTHER[r.side]}`);
    r.twoWay = o ? { pick: oddsPick(o.g, o.mkt, o.side, o.line), odds: o.odds, books: o.books } : null;
  }
  // A pair is the books disagreeing, not an edge on either side: both sides are left out.
  const rank = { solid: 0, thin: 1, weak: 2 };
  return [...groups.values()].filter((r) => !r.twoWay).sort((a, b) => Date.parse(a.g.start) - Date.parse(b.g.start) || a.pk - b.pk || rank[a.conf] - rank[b.conf]);
}
const oddsEdgePct = (e) => `+${Math.max(1, Math.round(e.ev * 100))}%`;
function oddsEdgeCaveats(e) {
  const c = [];
  if (e.twoWay) c.push(`Other side too: ${e.twoWay.pick} ${oddsFmt(e.twoWay.odds)} at ${e.twoWay.books.map(oddsBookName).join(', ')}, books disagree, a coin flip alone`);
  if (e.evMkt != null && e.evMkt < 0) c.push('Other books disagree');
  if (e.onlyBook) c.push('Only book at this price');
  const age = e.age != null ? Math.round(e.age / 60e3) : null;
  if (age != null && age >= 5) c.push(`Price ${age} min old`);
  const O = oddsGame(e.pk);
  if ([...ODDS.moves.values(), ...(O?.moves || [])].some((m) => Number(m.pk) === e.pk && m.mkt === e.mkt && serverNow() - m.t < 3600e3)) c.push('Line moved in the last hour');
  if (e.mkt === 'ml' && e.odds >= 200) c.push('Long moneyline');
  return [...new Set(c)].slice(0, 3);
}
const oddsEdgeWhen = (g) => `First pitch ${timeLabel(g.start)}`;
function oddsEdgeRead(e) {
  const fair = oddsFmt(e.fairAm);
  return `Estimate: ${oddsBookName(e.src)} without the cut, ${fair}${e.push ? ' (can push)' : ''}`;
}
function oddsEdgeRow(e) {
  const g = e.g;
  const t = e.mkt === 't' ? g.home : g[e.side];
  const cav = oddsEdgeCaveats(e);
  const pick = oddsPick(g, e.mkt, e.side, e.line);
  const label = `${e.books.map(oddsBookFull).join(', ')}: ${pick} at ${oddsFmt(e.odds)}. An estimated ${Math.max(1, Math.round(e.ev * 100))} percent above the sharp price. ${ODDS_CONF[e.conf]}.${cav.length ? ` ${cav.join('. ')}.` : ''} ${g.away.name || g.away.abbr} at ${g.home.name || g.home.abbr}, ${oddsEdgeWhen(g)}. Opens every book for this game.`;
  return `<button type="button" class="odds-edge-row c-${e.conf}" data-odds-open="${e.pk}" data-fk="e${e.pk}${e.mkt}${e.side}${e.odds}" aria-label="${esc(oddsSpoken(label))}">
    ${logo(t.id, 'logo odds-edge-logo')}
    <span class="odds-edge-mid">
      <span class="odds-edge-t"><b>${esc(pick)}</b> <span class="num">${esc(oddsFmt(e.odds))}</span> <span class="odds-edge-bk">· ${esc(e.books.map(oddsBookName).join(', '))}</span></span>
      <span class="odds-edge-s">${esc(oddsEdgeRead(e))}</span>
      ${cav.length ? `<span class="odds-edge-c">${esc(cav.join(' · '))}</span>` : ''}
      <span class="odds-edge-s">${esc(oddsEdgeWhen(g))} · ${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</span>
    </span>
    <span class="odds-edge-v"><span class="odds-edge-p num">${esc(oddsEdgePct(e))}</span><span class="odds-edge-k">${esc(ODDS_CONF[e.conf])}</span></span>
  </button>`;
}
const ODDS_EDGE_EXPLAIN = 'An estimate of how each price compares with the sharp price after removing the bookmaker’s cut. Sharp prices are close, not exact, and small gaps are often noise.';
function oddsEdgeEntry() {
  // The push chances come from last season's finals; fetch them once, then redraw with the real numbers.
  if (!ODDS.keys) oddsLoadKeys().then((k) => { if (k) oddsRepaint(); });
  const rows = oddsEdgeRows();
  const solid = rows.filter((e) => e.conf === 'solid').length;
  const sub = rows.length ? `${rows.length} price${rows.length === 1 ? '' : 's'} differ from the sharp price${solid ? ` · ${solid} solid` : ''} · estimates` : 'Nothing notable against the sharp price right now';
  return `<button type="button" class="odds-edge-entry" data-odds-edges data-fk="edges" aria-label="${esc(`Open Edge Finder. ${sub}`)}"><span><b>Edge Finder</b><span>${esc(sub)}</span></span>${ICON.chev}</button>`;
}
const ODDS_EDGE_CHIPS = [['all', 'All'], ['ml', 'Money'], ['rl', 'Run line'], ['t', 'Total']];
function oddsEdgeSheetHTML() {
  const rows = oddsEdgeRows();
  const list = rows.filter((e) => ODDS.edgeMkt === 'all' || e.mkt === ODDS.edgeMkt);
  const weakN = oddsShowWeak() ? 0 : oddsEdgeRows(true).filter((e) => e.conf === 'weak').length;
  const chips = ODDS_EDGE_CHIPS.map(([k, l]) => `<button type="button" data-odds-edge-mkt="${k}" data-fk="em${k}" aria-pressed="${ODDS.edgeMkt === k}">${esc(l)} <span class="num faint">${rows.filter((e) => k === 'all' || e.mkt === k).length}</span></button>`).join('');
  return `<h2 id="dlgTitle">Edge Finder</h2>
    <p class="odds-lede">${esc(ODDS_EDGE_EXPLAIN)}</p>
    <p class="odds-edge-sizing">Today's pre-game prices, by first pitch. Showing gaps of +1% or more, at the same number only.</p>
    <div class="seg odds-edge-chips" role="group" aria-label="Market">${chips}</div>
    ${list.length ? `<div class="card odds-edge-list">${list.map(oddsEdgeRow).join('')}</div>`
      : `<p class="odds-edge-none">${rows.length ? 'Nothing +1% or more from the sharp price in this market.' : 'No prices are +1% or more from the sharp price right now. That’s normal most of the time.'}</p>`}
    <div class="odds-edge-opts">
      <button type="button" class="lbtn" data-odds-weak data-fk="weak" aria-pressed="${oddsShowWeak()}">${oddsShowWeak() ? 'Hide weak reads' : `Show weak reads${weakN ? ` (${weakN})` : ''}`}</button>
    </div>
    <p class="odds-note"><b>How this works.</b> We take Pinnacle’s price (else Circa’s), remove the cut (the power method on moneylines), and use it only if it was listed in the last 10 minutes; otherwise there’s no comparison. We only compare at the same run line and the same total. <b>Solid</b> means the gap is well beyond its uncertainty and the other books agree; <b>Thin</b> means it might be real; <b>Weak read</b> is probably noise. Whole-number totals can push, so those use a rough push chance. None of this predicts a result, and prices change often.</p>`;
}
function oddsEdgeOpen() {
  const html = oddsEdgeSheetHTML();
  openSheet(html, 'edges');
  $('#dlgBody').dataset.key = html;
  ODDS.edgePaint = Date.now();
}
function oddsEdgeRefresh() {
  if (S.dlgKind !== 'edges') return;
  const wait = 50 - (Date.now() - ODDS.edgePaint);
  if (wait > 0) { if (!ODDS.edgeTimer) ODDS.edgeTimer = setTimeout(() => { ODDS.edgeTimer = 0; oddsEdgeRefresh(); }, wait); return; }
  oddsEdgePaint();
}
function oddsEdgePaint() {
  if (S.dlgKind !== 'edges') return;
  ODDS.edgePaint = Date.now();
  const box = $('#dlgIn'), top = box ? box.scrollTop : 0;
  oddsSwap($('#dlgBody'), oddsEdgeSheetHTML());
  if (box) box.scrollTop = top;
}

// Save (or clear) a number you typed in at a window.
async function oddsSaveCounter(pk) {
  const val = (id) => String($(`#${id}`)?.value || '').trim().replace(/−/g, '-');
  const books = [...ODDS.books, ...ODDS_BOOKS];
  const book = ODDS.counterBook || books.find((b) => b.nv || b.sharp)?.key;
  const body = { pk: Number(pk), book, mlHome: val('mMlHome'), mlAway: val('mMlAway'), total: val('mTotal'), over: val('mOver'), under: val('mOver') ? -(200 + Number(val('mOver'))) : '' };
  const err = $('#mErr');
  try {
    const r = await fetch('api/manual', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'That didn’t save.');
    await oddsLoadManual();
    oddsSheetPaint();
    oddsRepaint();
    if (typeof toastText === 'function') toastText(`${oddsBookFull(book)} number saved. Only you see it.`);
  } catch (e) {
    if (err) err.textContent = e.message;
  }
}
async function oddsClearCounter(pk, book) {
  try {
    await fetch(`api/manual?pk=${encodeURIComponent(pk)}&book=${encodeURIComponent(book)}`, { method: 'DELETE' });
    await oddsLoadManual();
    oddsSheetPaint();
    oddsRepaint();
  } catch { /* offline */ }
}

// ------------------------------------------------------------ clicks (data-odds-* only)
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-odds-refresh],[data-odds-reset],[data-odds-history-retry],[data-odds-view],[data-odds-filter],[data-odds-mkt],[data-odds-bet],[data-odds-open],[data-odds-edges],[data-odds-edge-mkt],[data-odds-weak],[data-odds-chart],[data-odds-moves],[data-odds-mbook],[data-odds-msave],[data-odds-mdel]');
  if (!t) return;
  const d = t.dataset;
  ev.preventDefault();
  if (d.oddsRefresh !== undefined) { oddsFetchDay(S.date, true); return; }
  if (d.oddsReset !== undefined) { ODDS.filter = 'all'; ODDS.query = ''; store.set('oddsFilter', 'all'); oddsRepaint(); return; }
  if (d.oddsHistoryRetry !== undefined) { ODDS.sheetHist = null; oddsSheetPaint(); oddsLoadHist(ODDS.sheetPk); return; }
  if (d.oddsView) {
    if (typeof setTab === 'function') setTab(d.oddsView === 'odds' ? 'odds' : 'games');
  } else if (d.oddsFilter) {
    ODDS.filter = d.oddsFilter;
    store.set('oddsFilter', ODDS.filter);
    oddsRepaint();
  } else if (d.oddsMkt) {
    ODDS.mkt = d.oddsMkt;
    store.set('oddsMkt', ODDS.mkt);
    oddsRepaint();
  } else if (d.oddsBet) {
    const [pk, mkt, side, book] = d.oddsBet.split('|');
    const px = oddsPriceAt(pk, mkt, side, book);
    if (!px) { if (typeof betsToast === 'function') betsToast('This price is no longer available. Refresh the board or enter your ticket manually.'); return; }
    if (typeof betsOpenSlip === 'function') betsOpenSlip({ pk: Number(pk), mkt, side, book, line: px?.line ?? null, odds: px?.odds ?? null });
    else if (typeof toastText === 'function') toastText('The bet slip isn’t available yet.');
  } else if (d.oddsOpen) oddsOpenSheet(d.oddsOpen);
  else if (d.oddsEdges !== undefined) oddsEdgeOpen();
  else if (d.oddsEdgeMkt) { ODDS.edgeMkt = d.oddsEdgeMkt; oddsEdgePaint(); }
  else if (d.oddsWeak !== undefined) { store.set('edgeWeak', !oddsShowWeak()); oddsEdgePaint(); oddsRepaint(); }
  else if (d.oddsChart) { ODDS.chartMkt = d.oddsChart; ODDS.chartAt = null; store.set('oddsChart', ODDS.chartMkt); oddsSwap($('#oddsChart'), oddsChartBlock(ODDS.sheetPk)); }
  else if (d.oddsMoves !== undefined) oddsMovesSheet();
  else if (d.oddsMbook) { ODDS.counterBook = d.oddsMbook; oddsSheetPaint(); }
  else if (d.oddsMsave) oddsSaveCounter(d.oddsMsave);
  else if (d.oddsMdel) { const [pk, book] = d.oddsMdel.split('|'); oddsClearCounter(pk, book); }
});
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'oddsHistoryCursor') { oddsHistoryScrub(ev.target.value); return; }
  if (ev.target.id !== 'oddsFind') return;
  ODDS.query = ev.target.value;
  const at = ev.target.selectionStart;
  oddsRepaint();
  const again = $('#oddsFind');
  if (again) { again.focus(); try { again.setSelectionRange(at, at); } catch { /* search inputs */ } }
});
$('#dlg')?.addEventListener('close', () => { ODDS.sheetPk = null; ODDS.sheetHist = null; });
// Relative times ("12 min old") and freshness keep moving while the view is up.
setInterval(() => { if (!document.hidden && (S.tab === 'odds' || S.tab === 'live' || S.dlgKind === 'odds' || S.dlgKind === 'edges')) oddsRepaint(); }, 5000);

/* BetMGM Nevada — its price is a real link, so one tap opens BetMGM with the bet already in the slip (a
   popup blocker can stop window.open, never an anchor). This opens the board's own slip alongside it so
   the bet is still logged here. Deliberately no preventDefault. */
document.addEventListener('click', (ev) => {
  const a = ev.target && ev.target.closest && ev.target.closest('[data-mgmbet]');
  if (!a) return;
  const parts = String(a.dataset.mgmbet || '').split('|');
  const pk = parts[0], mkt = parts[1], side = parts[2], book = parts[3];
  if (!oddsIsPre(S.games.get(Number(pk)))) { ev.preventDefault(); if (typeof betsToast === 'function') betsToast('Pregame links are unavailable after first pitch. Use a current live price.'); return; }
  try {
    const px = typeof oddsPriceAt === 'function' ? oddsPriceAt(pk, mkt, side, book) : null;
    if (!px) { ev.preventDefault(); if (typeof betsToast === 'function') betsToast('This quote is no longer fresh. Refresh odds or enter your ticket manually.'); return; }
    if (typeof betsOpenSlip === 'function') betsOpenSlip({ pk: Number(pk), mkt, side, book, line: px?.line ?? null, odds: px?.odds ?? null });
  } catch (e) { ev.preventDefault(); }
});

document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.id === 'oddsBookPick') { ODDS.phoneBook = t.value; store.set('oddsBook', t.value); oddsRepaint(); }
  if (t.id === 'oddsGameFilter') { ODDS.filter = t.value; store.set('oddsFilter', t.value); oddsRepaint(); }
  if (t.id === 'oddsHistoryBook') { ODDS.chartBook = t.value; ODDS.chartAt = null; oddsSwap($('#oddsChart'), oddsChartBlock(ODDS.sheetPk)); }
});

document.addEventListener('bbl:odds_status', (ev) => { const d = ev.detail; if (!d?.date) return; ODDS.status.set(d.date, { sources: d.sources, coverage: d.coverage, refresh: d.refresh }); if ('next' in d) ODDS.next = d.next || null; oddsRepaint(); });

function oddsHandoff(g,L,mkt,side,book,label,html) {
 if(typeof betHandoffCell!=='function'||!S.isToday||!g||L?.m||!(oddsIsPre(g)||oddsIsLive(g)))return html;
 const base=mkt.replace(/^f5/,'')||'ml',q=L?.quote_meta?.[base]?.[side];if(!q||q.is_live!==oddsIsLive(g))return html;
 return betHandoffCell(q,book,g.pk,mkt,side,label,html);
}

;
/* js/vas.js */
'use strict';
/* Bing Bong Live — VAS model block on the MLB market board (server: lib/vas-service.js).
   One proven rule: the model and DraftKings' OPENING moneyline disagree by a wide margin (>= 0.30 logit). In back-testing
   (2024-26, never trained on) betting that side at the opener beat the no-vig close by +1.45% over 482 games, positive
   every season. It holds for about two hours after DraftKings posts; after that it shows only while DraftKings'
   current price still clears the gap and is no worse than the opener. Totals are not proven, so none are shown. */
const MLBVAS = { reads: [], ready: false, at: 0 };
async function mlbVasLoad() {
  try {
    // Every cached read (today and tomorrow): the board's Model column needs whichever day is on screen.
    const r = await fetch('api/vas', { headers: { accept: 'application/json' } });
    if (r.ok) { const d = await r.json(); const fresh = d.reads || [], keep = new Set(fresh.map((x) => Number(x.pk))); MLBVAS.reads = fresh.concat(MLBVAS.reads.filter((x) => x.past && !keep.has(Number(x.pk)))); MLBVAS.ready = !!d.ready; MLBVAS.at = Date.now(); if (typeof oddsRepaint === 'function') oddsRepaint(); }
  } catch { /* the board works without it */ }
}
function mlbVasBlock(games) {
  if (!MLBVAS.at) return '';
  const odds = (o) => (o > 0 ? '+' + o : String(o));
  const hits = MLBVAS.reads.filter((r) => r.tier === 'DIAMOND' && r.price != null && Date.parse(r.start) > Date.now() && (!S.date || r.day === S.date));
  const team = (r) => (r.names ? (r.side === 'home' ? r.names.home : r.names.away) : r.side);
  const ago = (t) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const body = !MLBVAS.ready ? '<p class="vas-quiet">The model is loading its game history. Reads start once it is complete.</p>'
    : hits.length ? hits.map((r) => `<div class="vas-row"><span class="vas-tag">💎 DIAMOND</span><div><b>${esc(team(r))} ML ${esc(odds(r.price))} at DraftKings</b><small>${esc(r.matchup)} · model ${Math.round((r.side === 'home' ? r.pHome : 1 - r.pHome) * 100)}% vs DraftKings opener ${Math.round((r.side === 'home' ? r.market : 1 - r.market) * 100)}% · opener seen ${esc(ago(r.openerSeenAt))} ago</small></div></div>`).join('')
    : '<p class="vas-quiet">No game clears the proven gap right now. That is normal: it fires about once a day, usually within two hours of DraftKings posting its openers.</p>';
  return `<div class="card vas-card"><div class="vas-head"><b>VAS model</b><span>DraftKings opener gap · proven on 2024-26 back-tests · every signal is scored against the close</span></div>${body}</div>`;
}
// An earlier day on screen: fetch that day's completed-game reads once and merge them in.
const MLBVAS_DAYS = new Set();
function mlbVasWantDate(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || MLBVAS_DAYS.has(day)) return;
  if (MLBVAS.reads.some((r) => r.day === day)) { MLBVAS_DAYS.add(day); return; }
  MLBVAS_DAYS.add(day);
  fetch('api/vas?date=' + day, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d || !Array.isArray(d.reads) || !d.reads.length) return;
    const have = new Set(MLBVAS.reads.map((r) => Number(r.pk)));
    MLBVAS.reads = MLBVAS.reads.concat(d.reads.filter((r) => !have.has(Number(r.pk)))); MLBVAS.at = Date.now();
    if (typeof oddsRepaint === 'function') oddsRepaint();
  }).catch(() => {});
}
setInterval(mlbVasLoad, 2 * 60e3);
setTimeout(mlbVasLoad, 1500);

;
/* js/bets.js */
'use strict';
/* Bing Bong Live — your bets. The bet slip (betsOpenSlip), the parlay tray, Mine → My bets (with "Most likely to hit"),
   Mine → Results (closing line value, profit, by market and book), Kelly sizing and "Your bets" device linking.
   Ported from Hook & Ladder and adapted to MLB: ml (moneyline), rl (run line) and t (total runs).
   Informational only: no default stakes, Kelly is opt-in, every model number says est.
   A leg's line is stored from the bettor's side (away +1.5, home −1.5, over/under 8.5). */

// ------------------------------------------------------------ constants
const BETS_MINUS = '−';
// Nevada sportsbook pages. Boomer's and Wynn have no betting website, only their Nevada iPhone apps.
const BETS_SITE = {
  boom: 'https://apps.apple.com/us/app/boomers-sportsbook-nevada/id6749002754',
  wynn: 'https://apps.apple.com/us/app/wynn-sports-nevada/id6476514610',
  mgm: 'https://www.nv.betmgm.com/en/sports',
  czr: 'https://sportsbook.caesars.com/us/nv/bet',
  circa: 'https://www.circasports.com/',
  stn: 'https://stnsports.com/',
  wg: 'https://www.superbook.com/',
  sp: 'https://southpointcasino.com/',
};
// Used until the server's odds list arrives (snapshot.odds.books).
const BETS_BOOKS = [
  { key: 'circa', name: 'Circa Sports', short: 'Circa', sharp: true, nv: true },
  { key: 'pin', name: 'Pinnacle', short: 'Pinnacle', sharp: true },
  { key: 'stn', name: 'Station Casinos', short: 'Station', nv: true },
  { key: 'boom', name: "Boomer's", short: "Boomer's", nv: true },
  { key: 'czr', name: 'Caesars', short: 'Caesars', nv: true },
  { key: 'mgm', name: 'BetMGM', short: 'BetMGM', nv: true },
  { key: 'sp', name: 'South Point', short: 'S. Point', nv: true },
  { key: 'wg', name: 'Westgate SuperBook', short: 'Westgate', nv: true },
  { key: 'wynn', name: 'Wynn', short: 'Wynn', nv: true },
  { key: 'dk', name: 'DraftKings', short: 'DK' },
  { key: 'fd', name: 'FanDuel', short: 'FanDuel' },
];
const BETS_MKT = { ml: 'Moneyline', rl: 'Run line', t: 'Total runs', f5ml: 'First 5 innings', f5rl: 'First 5 run line', f5t: 'First 5 total' };
const BETS_MKTS = { ml: 'Moneylines', rl: 'Run lines', t: 'Totals', f5ml: 'First 5 moneylines', f5rl: 'First 5 run lines', f5t: 'First 5 totals' };
const BETS_CONF = { solid: 'Solid', thin: 'Thin', weak: 'Weak read' };
const BETS_SEGS = [['follow', 'Following'], ['mine', 'My bets'], ['results', 'Results']];

const BETS = {
  list: [], loaded: false,
  odds: new Map(), books: [], games: new Map(),
  pending: new Set(), // bets hidden while their Undo toast is showing
  seg: new URLSearchParams(location.search).has('portfolio') ? 'mine' : ['follow', 'mine', 'results'].includes(store.get('betsSeg', 'mine')) ? store.get('betsSeg', 'mine') : 'mine',
  parlay: (() => { const p = store.get('betsParlay', null); return p && Array.isArray(p.legs) && Date.now() - (p.at || 0) < 24 * 3600e3 ? p.legs.slice(0, 12) : []; })(),
  slip: null, more: false,
  me: null, link: null, linkTimer: 0,
};

// ------------------------------------------------------------ small helpers
const betsTrim = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toFixed(1));
const betsFmtLine = (v) => (v == null || !Number.isFinite(v) ? '—' : v === 0 ? 'PK' : `${v > 0 ? '+' : BETS_MINUS}${betsTrim(Math.abs(v))}`);
const betsFmtTot = (v) => (v == null || !Number.isFinite(v) ? '—' : betsTrim(v));
const betsFmtOdds = (o) => (o == null || !Number.isFinite(o) ? '' : o === 100 ? 'EV' : o > 0 ? `+${o}` : `${BETS_MINUS}${Math.abs(o)}`);
const betsFmtPct = (p, d = 0) => (p == null || !Number.isFinite(p) ? '—' : `${(p * 100).toFixed(d)}%`);
function betsFmtMoney(n, sign = false) {
  if (n == null || Number.isNaN(n)) return '—';
  const a = Math.abs(n);
  const s = a >= 1000 ? `$${Math.round(a).toLocaleString()}` : `$${a % 1 ? a.toFixed(2) : a}`;
  return n < 0 ? `${BETS_MINUS}${s}` : sign && n > 0 ? `+${s}` : s;
}
const betsPlural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;
const betsDec = (o) => (o == null || !Number.isFinite(o) ? null : o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o));
const betsImp = (o) => (o == null || !Number.isFinite(o) ? null : o > 0 ? 100 / (o + 100) : Math.abs(o) / (Math.abs(o) + 100));
const betsToAm = (d) => (d == null || d <= 1 ? null : d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
const betsToWin = (stake, o) => (stake > 0 && o != null && Number.isFinite(o) ? stake * (betsDec(o) - 1) : null);
const betsSigned = (v, unit = '', d = 1) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? BETS_MINUS : ''}${Math.abs(v).toFixed(d)}${unit}`);
async function betsApi(path, opts = {}) {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
const betsBookList = () => (BETS.books.length ? BETS.books : BETS_BOOKS).filter((b) => b.key !== 'cons' && b.key !== 'open');
const betsBook = (k) => (BETS.books.length ? BETS.books : BETS_BOOKS).find((b) => b.key === k);
const betsBookName = (k) => ({ cons: 'Market', open: 'Open', close: 'Close' }[k] || betsBook(k)?.short || k || '');
const betsBookFull = (k) => ({ cons: 'Market consensus', open: 'Opening line' }[k] || betsBook(k)?.name || k || '');
const betsBookKey = (name) => (BETS.books.length ? BETS.books : BETS_BOOKS).find((b) => b.key === name || b.name === name || b.short === name)?.key || '';

// Games: today's live copy (S.games) first, then the last snapshot (kept even while another day is on screen).
const betsGame = (pk) => (S.isToday ? S.games.get(Number(pk)) : null) || BETS.games.get(Number(pk)) || S.games.get(Number(pk)) || null;
const betsOff = (g) => typeof isOff === 'function' && isOff(g);
const betsIsPre = (g) => !!g && g.state === 'Preview' && !betsOff(g);
const betsIsLive = (g) => !!g && g.state === 'Live' && !betsOff(g) && !/suspend/i.test(g.detail || '');
const betsIsFinal = (g) => !!g && g.state === 'Final' && !betsOff(g);
const betsMatchup = (g) => (g ? `${g.away.abbr} @ ${g.home.abbr}` : '');
function betsWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date(serverNow()).toDateString() === d.toDateString();
  return `${today ? 'Today' : d.toLocaleDateString([], { weekday: 'short' })} ${t}`;
}
const betsShortDate = (t) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
function betsInningText(g) {
  if (!g) return '';
  return typeof gameStatus === 'function' ? gameStatus(g) : `${g.half || ''} ${g.inning || ''}`;
}

// ------------------------------------------------------------ prices
// { line, odds } for one side at one book. Book lines keep the run line from the HOME side; legs keep the bettor's side.
const betsOddsFor = (pk) => (typeof oddsGame === 'function' ? oddsGame(pk) : null) || BETS.odds.get(Number(pk)) || null;
// Current quote evidence for display. Reference/open/close prices never become slip prefills.
function betsQuote(pk, book, mkt, side) {
  const f5 = String(mkt).startsWith('f5'), base = f5 ? mkt.slice(2) : mkt;
  if (['open', 'close'].includes(book) || !['ml', 'rl', 't'].includes(base) || !(base === 't' ? ['over', 'under'] : ['home', 'away']).includes(side)) return null;
  const O = betsOddsFor(pk), g = betsGame(pk);
  if (g?.state === 'Live') return typeof oddsLiveQuote === 'function' ? oddsLiveQuote(g, O, book, mkt, side) : null;
  if (!betsIsPre(g) || /suspend/i.test(g.detail || '')) return null;
  const L = (f5 ? O?.f5 : O?.books)?.[book];
  if (L?.is_live === true) return null;
  return typeof oddsQuote === 'function' ? oddsQuote(L, base, side) : null;
}
function betsPrice(pk, book, mkt, side) {
  const p = betsQuote(pk, book, mkt, side);
  return p?.actionable && (p.freshness === 'FRESH' || p.freshness === 'AGING') ? p : null;
}
function betsLegLabel(g, l) {
  const who = l.side === 'home' || l.side === 'away' ? (g ? g[l.side].abbr : l.side === 'home' ? 'Home' : 'Away') : null;
  const f5 = l.mkt.startsWith('f5') ? ' F5' : '';
  if (l.mkt === 'ml' || l.mkt === 'f5ml') return `${who}${f5} ML`;
  if (l.mkt === 'rl' || l.mkt === 'f5rl') return `${who}${f5} ${betsFmtLine(l.line)}`;
  if (l.mkt === 't' || l.mkt === 'f5t') return `${l.side === 'over' ? 'Over' : 'Under'}${f5} ${betsFmtTot(l.line)}`;
  return '';
}
// The sharp read, from the odds board (odds.js). Pre-game only. Returns { p, push, ev, src, conf } or null.
function betsFair(l) {
  if (typeof oddsFairFor !== 'function' || !l || !Number.isFinite(l.odds)) return null;
  const g = betsGame(l.pk);
  if (g && !betsIsPre(g)) return null;
  try {
    const r = oddsFairFor(Number(l.pk), l.mkt, l.side, l.mkt === 'ml' || l.mkt === 'f5ml' ? null : l.line, l.odds);
    return r && Number.isFinite(r.p) ? r : null;
  } catch { return null; }
}
function betsWords(g, l, okOdds) {
  if (l.mkt === 'rl' && Number.isFinite(l.line)) {
    const n = g ? g[l.side].name || g[l.side].abbr : 'This side';
    const m = Math.abs(l.line);
    if (l.line < 0) return Number.isInteger(m) ? `${n} has to win by ${m + 1} or more. Winning by exactly ${m} is a push.` : `${n} has to win by ${Math.ceil(m)} or more.`;
    if (l.line > 0) return Number.isInteger(m) ? `${n} covers by winning, or losing by ${m - 1} or fewer. Losing by exactly ${m} is a push.` : `${n} covers by winning, or by losing by ${Math.floor(m)} or fewer.`;
    return `${n} just has to win.`;
  }
  if (l.mkt === 't' && Number.isFinite(l.line)) {
    const t = l.line;
    return Number.isInteger(t) ? `The over needs ${t + 1}+ total runs; exactly ${t} is a push.` : `The over needs ${Math.ceil(t)}+ total runs; the under needs ${Math.floor(t)} or fewer.`;
  }
  if ((l.mkt === 'ml' || l.mkt === 'f5ml') && okOdds) {
    const o = l.odds;
    return o < 0 ? `Risk ${betsFmtMoney(Math.abs(o))} to win $100 (${betsFmtPct(betsImp(o))} implied).` : `$100 wins ${betsFmtMoney(o)} (${betsFmtPct(betsImp(o))} implied).`;
  }
  return '';
}

// ------------------------------------------------------------ toasts with Undo
// When a sheet is open, toasts go inside the dialog so the Undo button stays reachable above the backdrop.
function betsToast(msg, action) {
  const dlgEl = $('#dlg');
  let box = $('#toasts');
  if (dlgEl?.open) {
    box = $('#betsDlgToasts');
    if (!box) { box = document.createElement('div'); box.id = 'betsDlgToasts'; box.className = 'toasts bets-dlg-toasts'; box.setAttribute('aria-live', 'polite'); dlgEl.appendChild(box); }
  }
  const el = document.createElement('div');
  el.className = 'toast text bets-toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="bets-undo" type="button">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').addEventListener('click', (ev) => { ev.stopPropagation(); el.remove(); action.run(); });
  box.prepend(el);
  while (box.children.length > 3) box.lastElementChild.remove();
  setTimeout(() => el.remove(), action ? 6000 : 4000);
}
$('#dlg')?.addEventListener('close', () => {
  // Carry any toasts still showing out of the closed sheet.
  const inner = $('#betsDlgToasts');
  if (inner) [...inner.children].reverse().forEach((t) => $('#toasts').prepend(t));
  betsTray();
});

// ------------------------------------------------------------ where the slip came from
// Remember the sheet (Bing Bong's game sheet, the odds game sheet, Edge Finder…) and how far down you were, so
// Add to parlay and Save bet put you back there instead of closing everything.
function betsOrigin() {
  const d = $('#dlg');
  if (!d?.open || !S.dlgKind) return null;
  if (S.dlgKind === 'slip') return BETS.slip?.returnTo || null;
  const scroll = $('#dlgIn')?.scrollTop || 0;
  if (S.dlgKind === 'game') return { kind: 'game', pk: S.gameOpen, scroll };
  // The odds board's sheets (odds.js): 'odds' (one game, ODDS.sheetPk), 'edges' (Edge Finder), 'odds-moves'.
  const pk = S.dlgKind === 'odds' && typeof ODDS !== 'undefined' ? ODDS.sheetPk : null;
  return { kind: S.dlgKind, pk, scroll };
}
function betsReturn(r) {
  let ok = false;
  try {
    if (r?.kind === 'game' && r.pk) { openGame(r.pk); ok = true; }
    else if (r?.kind === 'odds' && r.pk != null && typeof oddsOpenSheet === 'function') { oddsOpenSheet(r.pk); ok = true; }
    else if (r?.kind === 'edges' && typeof oddsEdgeOpen === 'function') { oddsEdgeOpen(); ok = true; }
    else if (r?.kind === 'odds-moves' && typeof oddsMovesSheet === 'function') { oddsMovesSheet(); ok = true; }
  } catch { ok = false; }
  if (!ok) { closeSheet(); return; }
  if (!r.scroll) return;
  // The sheet may still be loading; keep trying to restore the scroll for a moment.
  const until = Date.now() + 1500;
  const put = () => {
    const box = $('#dlgIn');
    if (!box) return;
    if (box.scrollHeight - box.clientHeight >= r.scroll || Date.now() > until) { box.scrollTop = r.scroll; return; }
    requestAnimationFrame(put);
  };
  requestAnimationFrame(put);
}

// ------------------------------------------------------------ the bet slip
function betsLegFrom(pk, mkt, side, book) {
  pk = Number(pk);
  const b = book && book !== 'cons' && book !== 'open' && book !== 'close' ? book : '';
  const p = betsPrice(pk, book || 'cons', mkt, side) || {};
  return { pk, mkt, side, line: mkt === 'ml' || mkt === 'f5ml' ? null : p.line ?? NaN, odds: p.odds ?? NaN, book: b };
}
function betsOpenSlip(opts = {}) {
  const returnTo = betsOrigin();
  let slip;
  if (opts.parlay) slip = { legs: BETS.parlay.map((l) => ({ ...l })), stake: NaN, book: BETS.parlay.find((l) => l.book)?.book || '', parlay: true };
  else if (opts.pk && opts.mkt && opts.side) {
    const l = betsLegFrom(opts.pk, opts.mkt, opts.side, opts.book);
    // A named book is a quoted handoff. Re-read it now; rendered opts can already be out of date.
    // The manual picker has no named book and remains usable with blank price fields.
    if (l.book && !Number.isFinite(l.odds)) {
      betsToast(`This ${betsGame(opts.pk)?.state === 'Live' ? 'live ' : ''}price is unavailable. Enter your ticket manually.`);
      return;
    }
    slip = { legs: [l], stake: NaN, book: l.book };
  } else slip = { legs: [], stake: NaN, book: '', pick: true };
  slip.returnTo = returnTo;
  BETS.slip = slip;
  openSheet(`<div class="bets-slip" id="betsSlip">${betsSlipHTML()}</div>`, 'slip');
}
function betsPaintSlip() {
  const el = $('#betsSlip');
  if (!el || S.dlgKind !== 'slip') return;
  el.innerHTML = betsSlipHTML();
  const on = el.querySelector('.bets-bk.on');
  if (on) on.parentElement.scrollLeft = Math.max(0, on.offsetLeft - on.parentElement.offsetLeft - 16);
}
function betsSlipOdds() {
  const sl = BETS.slip;
  if (sl.legs.length === 1) return sl.legs[0].odds;
  if (Number.isFinite(sl.odds) && sl.odds !== sl.autoOdds) return sl.odds;
  const d = sl.legs.reduce((p, l) => p * (betsDec(l.odds) || NaN), 1);
  sl.autoOdds = Number.isFinite(d) ? betsToAm(d) : NaN;
  return sl.autoOdds;
}
// Book icons shipped in public/icons/books; books without one get a clean monogram.
const BETS_BOOK_ICON = new Set(['circa', 'stn', 'czr', 'mgm', 'sp', 'wg', 'wynn', 'dk', 'fd', 'pin']);
function betsBookIcon(k, size = 32) {
  if (BETS_BOOK_ICON.has(k)) return `<img class="bets-bk-ico" src="icons/books/${k}.png" width="${size}" height="${size}" alt="" loading="lazy">`;
  const name = k === 'other' ? '…' : (betsBook(k)?.short || k || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return `<span class="bets-bk-ico bets-bk-mono" style="width:${size}px;height:${size}px" aria-hidden="true">${esc(name)}</span>`;
}
// Better for the bettor: the better number first, then the better price.
function betsBetter(mkt, side, a, b) {
  if (mkt !== 'ml' && a.line !== b.line) return mkt === 't' ? (side === 'over' ? a.line < b.line : a.line > b.line) : a.line > b.line;
  return (betsDec(a.odds) || 0) > (betsDec(b.odds) || 0);
}
// Every book's price for this exact pick. Only fresh selection evidence can change the slip.
function betsSlipBooksHTML(l, sel) {
  if (!l) return '';
  const g = betsGame(l.pk), live = g?.state === 'Live';
  if (!betsIsPre(g) && !live) return '';
  const f5 = l.mkt.startsWith('f5'), base = f5 ? l.mkt.slice(2) : l.mkt;
  if (live && f5) return '';
  const O = betsOddsFor(l.pk), books = live ? O?.live : f5 ? O?.f5 : O?.books;
  if (!books) return '';
  const rows = [];
  for (const b of betsBookList()) {
    const L = books[b.key], p = betsQuote(l.pk, b.key, l.mkt, l.side);
    if (!p || p.odds == null || (base !== 'ml' && p.line == null)) continue;
    const enabled = p.actionable && (p.freshness === 'FRESH' || p.freshness === 'AGING');
    rows.push({ k: b.key, p, typed: !live && !!L?.m, old: !enabled, enabled,
      state: live ? enabled ? 'Live' : p.freshness : typeof oddsStateLabel === 'function' ? oddsStateLabel(p) : p.freshness });
  }
  if (!rows.length) return '';
  const best = rows.filter((r) => r.enabled).reduce((a, r) => (!a || betsBetter(base, l.side, r.p, a.p) ? r : a), null)?.k || null;
  rows.sort((a, b) => (a.k === best ? -1 : b.k === best ? 1 : 0) || Number(b.enabled) - Number(a.enabled) || (betsBetter(base, l.side, a.p, b.p) ? -1 : betsBetter(base, l.side, b.p, a.p) ? 1 : 0));
  const priceTxt = (p) => (base === 'ml' ? betsFmtOdds(p.odds) : `${base === 't' ? (l.side === 'over' ? 'o' : 'u') + betsFmtTot(p.line) : betsFmtLine(p.line)} ${betsFmtOdds(p.odds)}`);
  const spoken = (s) => s.replace(new RegExp(BETS_MINUS, 'g'), 'minus ').replace(/\+/g, 'plus ');
  return `<div class="bets-books-h"><span>Where to bet</span><span>Tap a fresh price to use it · <button type="button" class="bets-k" data-bets-books>book links</button></span></div>
    <div class="bets-books" role="group" aria-label="Choose a book">${rows.map((r) => `<button type="button" class="bets-bk${sel === r.k ? ' on' : ''}${r.old ? ' old' : ''}" ${r.enabled ? `data-bets-book="${r.k}"` : 'disabled'} aria-pressed="${sel === r.k}" aria-label="${esc(spoken(`${betsBookFull(r.k)}: ${priceTxt(r.p)}, ${r.state}${r.k === best ? ', best price' : ''}${r.typed ? ', typed in' : ''}${r.old ? ', unavailable for prefill' : ''}`))}">
      ${betsBookIcon(r.k)}<span class="bets-bk-n">${esc(betsBookName(r.k))}</span><span class="bets-bk-p num">${esc(priceTxt(r.p))}</span><span class="bets-bk-tag">${esc(r.state)}${r.k === best ? ' · Best' : ''}${r.typed ? ' · Typed' : ''}</span>
    </button>`).join('')}
      <button type="button" class="bets-bk${sel === 'other' ? ' on' : ''}" data-bets-book="other" aria-pressed="${sel === 'other'}" aria-label="Another book. Type the price.">${betsBookIcon('other')}<span class="bets-bk-n">Other</span><span class="bets-bk-p">Type the price</span></button>
    </div>${betsWhereHTML(sel)}`;
}
// ------------------------------------------------------------ where to bet
// Where to place it: the book's own site and its Nevada app. You sign in at the book — this app never asks
// for a sportsbook login, never stores one, and never places a bet.
function betsBookGo(k) {
  const b = betsBook(k) || {};
  return { site: b.site || null, app: b.ios || null };
}
function betsWhereHTML(book) {
  const { site, app } = betsBookGo(book);
  if (!site && !app) return `<p class="bets-go"><button type="button" class="bets-k" data-bets-books>Where to bet ↗</button><span>Pick a Nevada book to place this at.</span></p>`;
  const links = [site ? `<a class="bets-k" href="${site}" target="_blank" rel="noopener noreferrer">Open ${esc(betsBookFull(book))} ↗</a>` : '',
                 app ? `<a class="bets-k" href="${app}" target="_blank" rel="noopener noreferrer">Get the app ↗</a>` : ''].filter(Boolean).join('');
  return `<p class="bets-go">${links}<span>You sign in at the book. Prices there can differ from what\u2019s shown here \u2014 check the ticket before you bet.</span></p>`;
}
// Every Nevada book on the board, with the two ways in. Nothing here takes a login.
function betsBooksSheet() {
  const all = betsBookList();
  const nv = all.filter((b) => b.nv);
  const off = all.filter((b) => !b.nv);
  const row = (b) => {
    const links = [b.site ? `<a class="bets-btn ghost sm" href="${b.site}" target="_blank" rel="noopener noreferrer">Open site \u2197</a>` : '',
                   b.ios ? `<a class="bets-btn ghost sm" href="${b.ios}" target="_blank" rel="noopener noreferrer">Get the app \u2197</a>` : ''].filter(Boolean).join('');
    const tags = [b.sharp ? '<span class="bets-tag sharp">Sharp</span>' : '', b.feed ? '<span class="bets-tag">Live on the board</span>' : '<span class="bets-tag">Counter numbers</span>'].join('');
    return `<div class="bets-bkrow">${betsBookIcon(b.key, 36)}<div class="bets-bkrow-m"><b>${esc(b.name)}</b><div class="bets-tags">${tags}</div></div>
      <div class="bets-bkrow-go">${links || '<span class="bets-m">No app or site \u2014 at the window only</span>'}</div></div>`;
  };
  openSheet(`<h2 id="dlgTitle">Where to bet</h2>
    <p class="odds-lede">Bing Bong Live shows the numbers. The bet is placed at the book: these open the book\u2019s own site or its Nevada app, where you sign in yourself. This app never asks for a sportsbook login, never stores one, and never places a bet for you.</p>
    ${typeof oddsMyBooksPicker === 'function' ? oddsMyBooksPicker() : ''}
    <div class="card bets-note" style="margin-top:16px"><b>Two things Nevada asks first</b>Nevada apps make you sign up in person at the casino once, with ID. After that you can bet from your phone, but only while you\u2019re inside the state.</div>
    <h3 class="sub-h" style="margin-top:20px">Nevada books</h3>
    <div class="card bets-bklist">${nv.map(row).join('')}</div>
    <h3 class="sub-h" style="margin-top:20px">On the board for comparison</h3>
    <p class="bets-m" style="margin:0 0 8px">${esc(off.map((b) => b.name).join(', '))} don\u2019t take Nevada bets. They\u2019re here because the sharp offshore number and the big national apps tell you where the market really is.</p>`, 'books');
}

// The parlay button follows what's in your parlay right now.
function betsBtnsHTML() {
  const sl = BETS.slip;
  const single = sl.legs.length === 1 && !sl.parlay;
  const save = `<button class="bets-btn" type="button" data-bets-save>${sl.limAck ? 'Save anyway' : 'Save bet'}</button>`;
  if (!single) return `<div class="bets-btns">${save}</div>`;
  const l = sl.legs[0];
  const n = BETS.parlay.length;
  const inIt = BETS.parlay.some((x) => Number(x.pk) === Number(l.pk) && x.mkt === l.mkt);
  const now = BETS.parlay.reduce((p, x) => p * (betsDec(x.odds) || 1), 1);
  const okOdds = Number.isFinite(l.odds) && Math.abs(l.odds) >= 100;
  const combo = n && okOdds ? betsToAm(now * betsDec(l.odds)) : null;
  const line = n ? `<p class="bets-parlay-l">Your parlay: ${betsPlural(n, 'leg')} · <span class="num">${esc(betsFmtOdds(betsToAm(now)))}</span> <button type="button" class="bets-link" data-bets-parlay-open aria-label="Review your ${betsPlural(n, 'leg')} parlay">Review</button></p>` : '';
  const btn = inIt ? `<button class="bets-btn ghost" type="button" data-bets-parlay-open aria-label="This pick is in your parlay. Review the parlay.">In your parlay ✓ · Review</button>`
    : n >= 12 ? ''
    : n ? `<button class="bets-btn ghost" type="button" data-bets-addleg aria-label="${esc(`Add as leg ${n + 1}${combo != null ? `, parlay odds ${betsFmtOdds(combo).replace(BETS_MINUS, 'minus ')}` : ''}`)}">Add as leg ${n + 1}${combo != null ? ` · <span class="num">${esc(betsFmtOdds(combo))}</span>` : ''}</button>`
    : '<button class="bets-btn ghost" type="button" data-bets-addleg>Start a parlay</button>';
  return `${line}<div class="bets-btns">${btn}${save}</div>`;
}
function betsSlipHTML() {
  const sl = BETS.slip;
  if (sl.pick && !sl.legs.length) return betsPickerHTML();
  const single = sl.legs.length === 1;
  const l0 = sl.legs[0];
  const g0 = betsGame(l0?.pk);
  const odds = betsSlipOdds();
  const books = betsBookList();
  const bookOpts = [['', 'Choose a book'], ...books.map((b) => [b.key, b.name]), ['other', 'Other']]
    .map(([k, n]) => `<option value="${esc(k)}" ${sl.book === k ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const tiles = single && !sl.parlay ? betsSlipBooksHTML(l0, sl.book) : '';
  const showBook = true;
  const lineVal = single && l0.mkt !== 'ml' && Number.isFinite(l0.line) ? (l0.mkt === 't' ? betsFmtTot(l0.line) : betsFmtLine(l0.line).replace(BETS_MINUS, '-')) : '';
  const legRow = (l, i) => {
    const g = betsGame(l.pk);
    const when = g ? (betsIsLive(g) ? `live, ${betsInningText(g)}` : betsIsFinal(g) ? 'final' : betsWhen(g.start)) : '';
    const label = betsLegLabel(g, l);
    return `<div class="card bets-pick"><div class="bets-pick-t"><b class="num">${esc(label)}</b><span>${esc([betsMatchup(g), when, single ? '' : l.book ? betsBookName(l.book) : ''].filter(Boolean).join(' · '))}</span></div>
      ${single ? '' : `<span class="num bets-pick-o">${esc(betsFmtOdds(l.odds))}</span><button class="bets-x" type="button" data-bets-rmleg="${i}" aria-label="Remove ${esc(label)} from the parlay">✕</button>`}</div>`;
  };
  return `
    <h2 id="dlgTitle">${single ? 'Log this bet' : `${sl.legs.length}-leg parlay`}</h2>
    <p class="bets-lede">${single ? esc(BETS_MKT[l0.mkt] || '') : 'Every leg has to win. Pushes drop out.'}</p>
    <div class="bets-picks">${sl.legs.map(legRow).join('')}</div>
    <div class="bets-fgrid portfolio-entry-primary">
      ${single && l0.mkt !== 'ml' && l0.mkt !== 'f5ml' ? `<label class="bets-fld">Line<input class="bets-inp" id="betsLine" inputmode="text" autocomplete="off" value="${esc(lineVal)}"></label>` : ''}
      <label class="bets-fld">${single ? 'Odds' : 'Ticket odds'}<input class="bets-inp" id="betsOdds" inputmode="text" autocomplete="off" value="${esc(Number.isFinite(odds) ? String(odds) : '')}" placeholder="-110"></label>
      <label class="bets-fld${!showBook && single && l0.mkt !== 'ml' ? ' bets-full' : ''}">Stake ($)<input class="bets-inp" id="betsStake" inputmode="decimal" autocomplete="off" value="${esc(Number.isFinite(sl.stake) ? String(sl.stake) : '')}" placeholder="Amount"></label>
      ${showBook ? `<label class="bets-fld${single && l0.mkt !== 'ml' ? '' : ' bets-full-m'}">Book<span class="bets-sel"><select class="bets-inp" id="betsBook">${bookOpts}</select></span></label>` : ''}
    </div><details class="portfolio-entry-more"><summary>Add a note</summary><div class="bets-fgrid">
      <label class="bets-fld bets-full">Note<input class="bets-inp bets-note" id="betsNote" autocomplete="off" placeholder="Optional: why you like it" maxlength="200" value="${esc(sl.note || '')}"></label>
    </div></details>
    ${single && g0 && betsIsFinal(g0) ? '<p class="bets-note-p">This game is over, so it can’t be logged.</p>' : ''}
    <div class="bets-err" id="betsErr" role="alert"></div>
    <div id="betsLim" aria-live="polite">${typeof limSlipHTML === 'function' ? limSlipHTML(sl) : ''}</div>
    <div id="betsBtns">${betsBtnsHTML()}</div>
    ${tiles ? `<details class="portfolio-entry-more"><summary>Compare available prices</summary><div>${tiles}</div></details>` : ''}
    <details class="portfolio-entry-more"><summary>Payout &amp; price analysis</summary><div id="betsCalc">${betsCalcHTML()}</div></details>`;
}
// Payout, implied chance and the price against the sharp fair price. Redrawn on every keystroke.
function betsCalcHTML() {
  const sl = BETS.slip;
  const single = sl.legs.length === 1;
  const l0 = sl.legs[0];
  const g0 = betsGame(l0?.pk);
  const odds = betsSlipOdds();
  const okOdds = Number.isFinite(odds) && Math.abs(odds) >= 100;
  const win = okOdds && sl.stake > 0 ? betsToWin(sl.stake, odds) : null;
  const fair = single && okOdds ? betsFair({ ...l0, odds }) : null;
  const src = fair ? betsBookName(fair.src) || 'sharp' : '';
  const words = single && l0 ? betsWords(g0, { ...l0, odds }, okOdds) : '';
  const vs = fair && Number.isFinite(fair.ev) ? `${fair.est ? '≈ ' : ''}${fair.ev >= 0 ? '+' : BETS_MINUS}${Math.abs(Math.round(fair.ev * 100))}%` : '—';
  return `<div class="bets-calc">
      <div><div class="k">To win</div><div class="v num">${win == null ? '—' : betsFmtMoney(Math.round(win * 100) / 100)}</div></div>
      <div><div class="k">Implied</div><div class="v num">${okOdds ? betsFmtPct(betsImp(odds), 1) : '—'}</div></div>
      <div><div class="k">${fair ? `vs ${esc(src)}${fair.est ? ' (est.)' : ''}` : 'vs sharp'}</div><div class="v num soft">${vs}</div></div>
    </div>
    ${betsKellySlipHTML(fair, odds, okOdds, sl.stake)}
    ${words || fair ? `<p class="bets-note-p">${esc(words)}${fair ? ` With the cut removed, ${esc(src)}’s price implies about ${Math.round(fair.p * 100)}% for this side: the market’s estimate, not a sure thing. ${fair.ev > 0 ? `Reading: ${esc(BETS_CONF[fair.conf] || fair.conf || 'est.')}.` : 'This price is at or below the sharp price.'}` : ''}</p>` : ''}
    ${single || sl.parlay ? betsBookLinkHTML(sl.book) : ''}`;
}
// Kelly sizing, only when asked: collapsed, never fills the stake by itself, and needs a bankroll you entered.
function betsKellySlipHTML(fair, odds, okOdds, stake) {
  if (!fair || !okOdds) return '';
  const c = betsKellyCfg();
  const open = BETS.slip?.kOpen ? ' open' : '';
  if (!c.bankroll) return `<details class="bets-kslip"${open}><summary>Kelly sizing</summary><p>Kelly sizing needs a bankroll. <button type="button" class="bets-link" data-bets-kelly-settings>Set one in Results</button></p></details>`;
  const push = fair.push || 0;
  const k = betsKellyStake(fair.p, odds, push);
  if (!k) return '';
  if (!k.dollars) return `<details class="bets-kslip"${open}><summary>Kelly sizing</summary><p>At ${esc(betsFmtOdds(odds))} this is at or below the sharp price, so Kelly sizing is $0.</p></details>`;
  const same = Math.abs((stake || 0) - k.dollars) < 0.5;
  return `<details class="bets-kslip"${open}><summary>Kelly sizing</summary><p>At your ${esc(betsKellyName())} settings this works out to <b class="num">${esc(betsFmtMoney(k.dollars))}</b> (${(k.pct * 100).toFixed(1)}% of your bankroll${k.capped ? ', held to your cap' : ''}). Kelly assumes the win chance is right; if it’s too high, Kelly bets too much.</p>${same ? '<span class="bets-kon">Stake matches</span>' : `<button type="button" class="bets-link" data-bets-kelly-use="${k.dollars}">Put ${esc(betsFmtMoney(k.dollars))} in the stake</button>`}</details>`;
}
// A plain link to a Nevada book's own page. Prices there can differ.
function betsBookLinkHTML(book) {
  const url = BETS_SITE[book];
  if (!url) return '';
  return `<p class="bets-go"><a class="bets-link" href="${url}" target="_blank" rel="noopener noreferrer">Open ${esc(betsBookFull(book))} ↗</a><span>Prices there can differ from what’s shown here. Check the ticket before you bet.</span></p>`;
}
function betsUpdateCalc() {
  const el = $('#betsCalc');
  if (el) el.innerHTML = betsCalcHTML();
  const lim = $('#betsLim');
  if (lim && typeof limSlipHTML === 'function') { const h = limSlipHTML(BETS.slip); if (lim.dataset.key !== h) { lim.innerHTML = h; lim.dataset.key = h; } }
  const bt = $('#betsBtns');
  if (bt) bt.innerHTML = betsBtnsHTML();
  betsShowProblems([]);
}

// Log a bet by hand: pick a game, then a side.
function betsPickerHTML() {
  const src = S.isToday ? S.games : BETS.games;
  const games = [...src.values()].filter((g) => betsIsPre(g) || betsIsLive(g)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const sel = BETS.slip.pickPk || '';
  return `<h2 id="dlgTitle">Log a bet</h2><p class="bets-lede">Pick the game, then the side. Or tap any price on the odds board.</p>
    ${games.length ? `<div class="bets-fgrid"><label class="bets-fld bets-full">Game<span class="bets-sel"><select class="bets-inp" id="betsPickGame"><option value="">Choose a game</option>${games.map((g) => `<option value="${g.pk}" ${String(sel) === String(g.pk) ? 'selected' : ''}>${esc(`${betsWhen(g.start)} · ${g.away.abbr} @ ${g.home.abbr}`)}</option>`).join('')}</select></span></label></div>
    <div id="betsPickSides">${sel ? betsPickSides(sel) : ''}</div>` : '<div class="card empty"><b>No games left today</b>Bets can be logged for games that haven’t finished.</div>'}`;
}
function betsPickSides(pk) {
  const g = betsGame(pk);
  if (!g) return '';
  const btn = (mkt, side, label) => {
    const p = betsPrice(pk, 'cons', mkt, side);
    const px = p ? (mkt === 'ml' ? betsFmtOdds(p.odds) : mkt === 't' ? betsFmtTot(p.line) : betsFmtLine(p.line)) : '';
    return `<button class="bets-chip" type="button" data-bets-pick="${g.pk}|${mkt}|${side}">${esc(label)}${px ? ` <small class="num">${esc(px)}</small>` : ''}</button>`;
  };
  return `<h3 class="sub-h bets-pick-h">Moneyline</h3><div class="bets-chips">${btn('ml', 'away', g.away.abbr)}${btn('ml', 'home', g.home.abbr)}</div>
    <h3 class="sub-h bets-pick-h">Run line</h3><div class="bets-chips">${btn('rl', 'away', g.away.abbr)}${btn('rl', 'home', g.home.abbr)}</div>
    <h3 class="sub-h bets-pick-h">Total runs</h3><div class="bets-chips">${btn('t', 'over', 'Over')}${btn('t', 'under', 'Under')}</div>`;
}

function betsReadSlip() {
  const sl = BETS.slip;
  if (!sl) return;
  const num = (id) => {
    const el = $(id);
    if (!el) return undefined;
    const t = String(el.value).trim().replace(/[−–]/g, '-');
    if (t === '') return NaN;
    if (/^pk$/i.test(t)) return 0;
    if (/^ev(en)?$/i.test(t)) return 100;
    return Number(t.replace(/[$,\s]/g, '').replace(/^\+/, ''));
  };
  const line = num('#betsLine'), odds = num('#betsOdds'), stake = num('#betsStake');
  if (line !== undefined && sl.legs.length === 1) sl.legs[0].line = line;
  if (odds !== undefined) { if (sl.legs.length === 1) sl.legs[0].odds = odds; sl.odds = odds; }
  if (stake !== undefined) sl.stake = stake;
  const bk = $('#betsBook')?.value;
  if (bk != null) { sl.book = bk; if (sl.legs.length === 1) sl.legs[0].book = bk === 'other' ? '' : bk; }
  const note = $('#betsNote')?.value;
  if (note != null) sl.note = note;
}
// A list of [fieldId, message]; empty means good to save. needStake=false for Add to parlay.
function betsProblems(needStake = true) {
  const sl = BETS.slip;
  const out = [];
  // The stake is optional (the log still grades and tracks prices); if typed, it has to read as an amount.
  if (needStake && !Number.isNaN(sl.stake) && sl.stake != null && !(sl.stake > 0)) out.push(['#betsStake', 'Enter an amount above $0, or leave it empty.']);
  if (needStake && Number.isNaN(sl.stake) && String($('#betsStake')?.value || '').trim() !== '') out.push(['#betsStake', 'That amount doesn’t read right.']);
  if (needStake && sl.stake > 1e6) out.push(['#betsStake', 'That stake looks too big. Check the amount.']);
  const odds = sl.legs.length === 1 ? sl.legs[0].odds : sl.odds;
  if (!Number.isFinite(odds) || Math.abs(odds) < 100 || Math.abs(odds) > 100000) out.push(['#betsOdds', 'Use American odds like −110 or +150.']);
  const l0 = sl.legs[0];
  if (sl.legs.length === 1 && l0.mkt !== 'ml') {
    const bad = !Number.isFinite(l0.line) || Math.abs(l0.line) > 40 || (l0.mkt === 't' && l0.line <= 0) || Math.round(l0.line * 2) !== l0.line * 2;
    if (bad) out.push(['#betsLine', l0.mkt === 't' ? 'Enter the total, like 8.5.' : 'Enter the run line, like −1.5 or +1.5.']);
  }
  return out;
}
function betsShowProblems(list) {
  for (const id of ['#betsStake', '#betsOdds', '#betsLine']) { const el = $(id); if (el) { el.removeAttribute('aria-invalid'); el.closest('.bets-fld')?.querySelector('.bets-hint')?.remove(); } }
  for (const [id, msg] of list) {
    const el = $(id);
    if (!el) continue;
    el.setAttribute('aria-invalid', 'true');
    el.insertAdjacentHTML('afterend', `<span class="bets-hint">${esc(msg)}</span>`);
  }
  if (list.length) $(list[0][0])?.focus();
}
function betsLegOut(l) {
  const g = betsGame(l.pk);
  return { pk: Number(l.pk), mkt: l.mkt, side: l.side, line: l.mkt === 'ml' ? null : l.line, odds: l.odds, label: l.label || betsLegLabel(g, l), matchup: l.matchup || betsMatchup(g), start: l.start || g?.start || null, book: l.book || '' };
}
async function betsSave() {
  betsReadSlip();
  const sl = BETS.slip;
  const problems = betsProblems(true);
  betsShowProblems(problems);
  if (problems.length) return;
  if (sl.legs.length === 1 && betsIsFinal(betsGame(sl.legs[0].pk))) { $('#betsErr').textContent = 'This game is over.'; return; }
  if (typeof limSlipGate === 'function' && !limSlipGate(sl)) return; // a play limit: one calm notice, then Save anyway
  const legs = sl.legs.map(betsLegOut);
  const book = sl.book === 'other' ? 'Other' : sl.book ? betsBookFull(sl.book) : '';
  const btn = $('[data-bets-save]');
  if (btn) btn.disabled = true;
  try {
    const bet = await betsApi('/api/bets', { method: 'POST', body: JSON.stringify({ legs, stake: sl.stake > 0 ? sl.stake : null, odds: legs.length > 1 ? betsSlipOdds() : undefined, book, note: (sl.note || '').trim() }) });
    if (bet?.id && !BETS.list.some((b) => b.id === bet.id)) BETS.list = [bet, ...BETS.list];
    if (sl.parlay) { BETS.parlay = []; betsTray(); }
    const back = sl.returnTo;
    BETS.slip = null;
    betsReturn(back);
    betsToast('Bet saved. It grades itself when the game ends.', bet?.id ? { label: 'Undo', run: () => betsRemoveNow(bet.id) } : null);
    invalidate();
  } catch (e) {
    if (btn) btn.disabled = false;
    const el = $('#betsErr');
    if (el) el.textContent = e.message;
  }
}
// Undo right after saving: take it away now and delete it on the server.
function betsRemoveNow(id) {
  BETS.pending.add(id);
  invalidate();
  betsApi(`/api/bets/${encodeURIComponent(id)}`, { method: 'DELETE' })
    .then(() => { BETS.list = BETS.list.filter((b) => b.id !== id); BETS.pending.delete(id); invalidate(); })
    .catch((e) => { BETS.pending.delete(id); betsToast(e.message); betsRefresh(); });
}
function betsAddLeg() {
  betsReadSlip();
  const problems = betsProblems(false);
  betsShowProblems(problems);
  if (problems.length) return;
  const sl = BETS.slip;
  const l = betsLegOut(sl.legs[0]);
  if (betsIsFinal(betsGame(l.pk))) { $('#betsErr').textContent = 'This game is over.'; return; }
  if (BETS.parlay.some((x) => x.pk === l.pk && x.mkt === l.mkt)) { $('#betsErr').textContent = 'That game and market is already in the parlay.'; return; }
  if (BETS.parlay.length >= 12) { $('#betsErr').textContent = 'A parlay here holds up to 12 legs.'; return; }
  BETS.parlay.push(l);
  betsTraySave();
  const back = sl.returnTo;
  BETS.slip = null;
  betsReturn(back);
  betsToast(`Added. ${betsPlural(BETS.parlay.length, 'leg')} in the parlay.`);
  betsTray();
}

// ------------------------------------------------------------ parlay tray (kept for a day across restarts)
function betsTraySave() { store.set('betsParlay', { at: Date.now(), legs: BETS.parlay }); }
function betsTray() {
  let t = $('#betsTray');
  if (!t) {
    t = document.createElement('div');
    t.id = 'betsTray';
    t.className = 'bets-tray';
    t.setAttribute('role', 'region');
    t.setAttribute('aria-label', 'Parlay');
    document.body.appendChild(t);
  }
  const n = BETS.parlay.length;
  t.hidden = !n;
  document.body.classList.toggle('bets-tray-on', !!n);
  if (!n) { t.innerHTML = ''; return; }
  const d = BETS.parlay.reduce((p, l) => p * (betsDec(l.odds) || 1), 1);
  const html = `<span class="bets-tray-t"><b>${betsPlural(n, 'leg')}</b> · <span class="num">${esc(betsFmtOdds(betsToAm(d)))}</span></span><button type="button" data-bets-parlay-open aria-label="Review the ${betsPlural(n, 'leg')} parlay">Review</button><button type="button" class="bets-tray-x" data-bets-parlay-clear aria-label="Clear the parlay">✕</button>`;
  if (t.dataset.key !== html) { t.innerHTML = html; t.dataset.key = html; }
}

// ------------------------------------------------------------ live chance to cash (est.)
// A simple, honest model: each team's remaining runs are Poisson, at a per-half-inning rate from the pre-game total
// (8.8 if none), split by the pre-game moneyline. Innings left come from the live inning, half and outs. A tie after
// the last out goes to extras, where the favorite is a slight edge and the final margin is one run.
const betsPois = (lam, K = 30) => { const out = []; let p = Math.exp(-lam); for (let k = 0; k <= K; k++) { out.push(p); p = (p * lam) / (k + 1); } return out; };
function betsHalvesLeft(g) {
  const n = g.inning || 1, half = String(g.half || '').toLowerCase(), outs = clamp(g.outs ?? 0, 0, 3);
  const cur = (3 - outs) / 3;
  const rest = Math.max(0, 9 - n);
  const hLead = (g.home.score ?? 0) > (g.away.score ?? 0);
  if (half.startsWith('t')) return { a: rest + cur, h: rest + 1 };
  if (half.startsWith('m')) return { a: rest, h: n >= 9 && hLead ? 0 : rest + 1 };
  if (half.startsWith('b')) return { a: rest, h: rest + cur };
  return { a: rest, h: rest };
}
function betsLiveDist(g) {
  const O = betsOddsFor(g.pk);
  const L = O?.close || O?.books?.cons || O?.books?.pin || null;
  const total = Number.isFinite(L?.t?.line) ? L.t.line : 8.8;
  let pH = 0.5;
  if (L?.ml?.[0] != null && L?.ml?.[1] != null) { const a = betsImp(L.ml[0]), b = betsImp(L.ml[1]); pH = a / (a + b); }
  const shareH = clamp(0.5 + (pH - 0.5) * 0.6, 0.3, 0.7);
  const left = betsHalvesLeft(g);
  const A = betsPois((total * (1 - shareH) / 9) * left.a), H = betsPois((total * shareH / 9) * left.h);
  const a0 = g.away.score ?? 0, h0 = g.home.score ?? 0;
  const pTieH = clamp(0.5 + (pH - 0.5) * 0.5, 0.3, 0.7);
  const margin = new Map(), tot = new Map();
  for (let i = 0; i < A.length; i++) {
    for (let j = 0; j < H.length; j++) {
      const p = A[i] * H[j];
      if (p < 1e-9) continue;
      const d = h0 + j - (a0 + i), t = h0 + j + a0 + i;
      if (d === 0) { margin.set(1, (margin.get(1) || 0) + p * pTieH); margin.set(-1, (margin.get(-1) || 0) + p * (1 - pTieH)); tot.set(t + 1, (tot.get(t + 1) || 0) + p); } // extras: about one more run
      else { margin.set(d, (margin.get(d) || 0) + p); tot.set(t, (tot.get(t) || 0) + p); }
    }
  }
  return { margin, tot };
}
// { p: chance to win, push } for one open leg of a live game.
function betsLiveChance(g, l) {
  if (!betsIsLive(g)) return null;
  const { margin, tot } = betsLiveDist(g);
  let win = 0, push = 0, all = 0;
  if (l.mkt === 'ml' || l.mkt === 'rl') {
    const line = l.mkt === 'ml' ? 0 : l.line ?? 0;
    for (const [d, p] of margin) {
      const mine = (l.side === 'home' ? d : -d) + line;
      all += p;
      if (mine > 0) win += p; else if (mine === 0 && l.mkt === 'rl') push += p;
    }
  } else if (l.mkt === 't') {
    for (const [t, p] of tot) {
      const mine = l.side === 'over' ? t - l.line : l.line - t;
      all += p;
      if (mine > 0) win += p; else if (mine === 0) push += p;
    }
  } else return null;
  if (!all) return null;
  return { p: clamp(win / all, 0.005, 0.995), push: push / all };
}
// Where a leg stands on the scoreboard: > 0 is winning, in runs past the number.
function betsLegNow(l, g, fin) {
  const h = fin ? fin.h : g?.home?.score, a = fin ? fin.a : g?.away?.score;
  if (h == null || a == null) return null;
  if (l.mkt === 'ml') return l.side === 'home' ? h - a : a - h;
  if (l.mkt === 'rl') return (l.side === 'home' ? h - a : a - h) + (l.line ?? 0);
  if (l.mkt === 't') return l.side === 'over' ? h + a - l.line : l.line - (h + a);
  return null;
}

// ------------------------------------------------------------ Most likely to hit
const BETS_TIERS = [[0.6, 'Likely'], [0.4, 'Toss-up'], [0, 'Long shot']];
const betsTier = (p) => BETS_TIERS.find(([t]) => p >= t)[1];
function betsHitLeg(l) {
  if (l.state === 'won') return { p: 1, how: 'won' };
  if (l.state === 'lost') return { p: 0, how: 'lost' };
  if (l.state === 'push' || l.state === 'void') return { p: 1, how: 'push' };
  const g = betsGame(l.pk);
  if (!g) return { p: betsImp(l.odds) ?? 0.5, how: 'price' };
  if (betsIsFinal(g)) { const now = betsLegNow(l, g); return { p: now > 0 ? 1 : now < 0 ? 0 : 1, how: now > 0 ? 'won' : now < 0 ? 'lost' : 'push', now, g }; }
  if (betsIsLive(g)) {
    const c = betsLiveChance(g, l);
    return { p: c ? c.p : 0.5, how: 'live', now: betsLegNow(l, g), g, rough: !c };
  }
  const f = betsFair(l);
  if (f) return { p: f.p, how: 'fair', g };
  return { p: betsImp(l.odds) ?? 0.5, how: 'price', g };
}
function betsHitBet(b) {
  const legs = b.legs.map((l) => ({ l, ...betsHitLeg(l) }));
  const p = legs.reduce((acc, x) => acc * x.p, 1);
  const open = legs.filter((x) => x.how === 'live' || x.how === 'fair' || x.how === 'price');
  const pays = betsToWin(b.stake, b.odds) || 0;
  const weakest = [...open].sort((x, y) => x.p - y.p)[0] || legs[0];
  const live = legs.some((x) => x.how === 'live');
  const first = Math.min(...legs.map((x) => (x.g ? Date.parse(x.g.start) : Date.parse(x.l.start) || Infinity)));
  // green only when your ticket is actually winning right now
  const winning = live && legs.every((x) => x.how === 'won' || x.how === 'push' || (x.how === 'live' && x.now > 0));
  return { b, legs, p, pays, ev: b.stake > 0 ? p * pays - (1 - p) * b.stake : null, weakest, live, first, winning };
}
function betsHitStatus(x) {
  if (x.b.legs.length > 1) {
    const left = x.legs.filter((y) => y.how === 'live' || y.how === 'fair' || y.how === 'price').length;
    return `${left} of ${x.legs.length} legs left${x.weakest && left ? ` · weakest ${esc(x.weakest.l.label || '')} ${betsFmtPct(x.weakest.p)}` : ''}`;
  }
  const g = x.weakest?.g;
  if (!g) return esc(x.b.legs[0].matchup || '');
  if (betsIsLive(g)) {
    const now = x.weakest.now, l = x.weakest.l;
    const where = now == null ? '' : l.mkt === 't' ? '' : now > 0 ? ` · ahead by ${betsTrim(now)}` : now < 0 ? ` · needs ${betsTrim(-now)}` : ' · even';
    return `<span class="dot pulse" aria-hidden="true"></span>${esc(g.away.abbr)} ${g.away.score ?? 0}–${g.home.score ?? 0} ${esc(g.home.abbr)} · ${esc(betsInningText(g))}${esc(where)}`;
  }
  return `${esc(betsMatchup(g))} · ${esc(betsWhen(g.start))}`;
}
function betsHitList(open) {
  if (!open.length) return '';
  const rows = open.map(betsHitBet);
  const sort = store.get('betsHitSort', 'p');
  rows.sort(sort === 'time' ? (a, b) => a.first - b.first || b.p - a.p : (a, b) => b.p - a.p || a.first - b.first);
  const exp = rows.reduce((s, x) => s + x.p, 0);
  const staked = rows.filter((x) => x.ev != null);
  const ev = staked.reduce((s, x) => s + x.ev, 0);
  const risk = rows.reduce((s, x) => s + (x.b.stake || 0), 0);
  const anyPrice = rows.some((x) => x.legs.some((y) => y.how === 'price'));
  const row = (x, i) => {
    const pct = Math.round(x.p * 100);
    const pk = x.weakest?.l?.pk || x.b.legs[0].pk;
    const tier = betsTier(x.p);
    return `<button type="button" class="bets-hit-row${x.live ? ' is-live' : ''}" data-bets-game="${esc(pk)}" aria-label="${esc(`${betsLabel(x.b)}, ${pct}% estimated chance to cash, ${tier}. Opens the game.`)}">
      <span class="bets-hit-rk num" aria-hidden="true">${i + 1}</span>
      <span class="bets-hit-main">
        <b class="bets-hit-pick">${esc(betsLabel(x.b))} <small class="num">${esc(betsFmtOdds(x.b.odds))}</small></b>
        <span class="bets-hit-sub">${betsHitStatus(x)}</span>
        <span class="bets-hit-bar" aria-hidden="true"><i class="${x.winning ? 'win' : ''}" style="width:${Math.max(2, pct)}%"></i><em></em></span>
      </span>
      <span class="bets-hit-v"><b class="num${x.winning && x.p >= 0.5 ? ' win' : ''}">${pct}%</b><span class="bets-tier t-${tier.replace(/\W/g, '').toLowerCase()}">${tier}</span></span>
    </button>`;
  };
  return `<section class="card bets-hit" aria-labelledby="betsHitTitle">
    <div class="bets-hit-h">
      <div><h3 id="betsHitTitle">Most likely to hit</h3><p>Updates live. Chances are est.${rows.some((x) => x.winning) ? ' A green bar is winning right now.' : ''}${anyPrice ? ' Some pre-game bets use the price you took.' : ''}</p></div>
      <div class="seg bets-seg-sm" role="group" aria-label="Order"><button type="button" data-bets-hitsort="p" aria-pressed="${sort !== 'time'}">Likeliest</button><button type="button" data-bets-hitsort="time" aria-pressed="${sort === 'time'}">First pitch</button></div>
    </div>
    <div class="bets-sum3">
      <div><b class="num">${exp.toFixed(1)}</b><span>of ${open.length} expected to cash, est.</span></div>
      <div><b class="num">${staked.length ? esc(betsFmtMoney(Math.round(ev), true)) : '—'}</b><span>expected profit, est.${staked.length && staked.length < rows.length ? ` (${staked.length} with a stake)` : ''}</span></div>
      <div><b class="num">${esc(betsFmtMoney(risk))}</b><span>at risk</span></div>
    </div>
    <div class="bets-hit-list">${rows.map(row).join('')}</div>
  </section>`;
}

// ------------------------------------------------------------ My bets
const betsLabel = (b) => (b.legs.length > 1 ? `${b.legs.length}-leg parlay` : b.legs[0]?.label || '');
const betsState = (s) => ({ won: 'Won', lost: 'Lost', push: 'Push', void: 'Void', open: 'Open' }[s] || s);
function betsCard(b) {
  const legs = b.legs.map((l) => {
    const g = betsGame(l.pk);
    let status = '', prog = '';
    if (l.state && l.state !== 'open') {
      status = `<span class="bets-cov ${l.state === 'won' ? 'win' : ''}">${esc(betsState(l.state))}</span>`;
      const fin = l.final || (g && betsIsFinal(g) ? { h: g.home.score, a: g.away.score } : null);
      const ab = l.matchup ? l.matchup.split(' @ ') : [g?.away.abbr, g?.home.abbr];
      if (fin && fin.h != null) prog = `<div class="bets-leg-s"><span>Final · ${esc(ab[0] || 'Away')} ${fin.a}, ${esc(ab[1] || 'Home')} ${fin.h}</span></div>`;
    } else if (g && betsIsLive(g)) {
      const now = betsLegNow(l, g);
      const c = betsLiveChance(g, l);
      const txt = now == null ? '' : l.mkt === 'ml' ? (now > 0 ? `Up ${now}` : now < 0 ? `Down ${-now}` : 'Tied') : now > 0 ? `+${betsTrim(now)}` : now < 0 ? `${BETS_MINUS}${betsTrim(-now)}` : 'Even';
      status = `<span class="bets-cov ${now > 0 ? 'win' : ''}" aria-label="${esc(now > 0 ? `Winning, ${txt}` : now < 0 ? `Behind, ${txt}` : txt)}">${esc(txt)}</span>`;
      const span = l.mkt === 't' ? 8 : 5;
      const pos = clamp(50 + ((now || 0) / span) * 50, 2, 98);
      prog = `<div class="bets-leg-s"><span>${esc(g.away.abbr)} <b>${g.away.score ?? 0}</b> · ${esc(g.home.abbr)} <b>${g.home.score ?? 0}</b> · ${esc(betsInningText(g))}</span><span>${c ? `est. ${betsFmtPct(c.p)} to cash` : ''}</span></div><div class="bets-prog" aria-hidden="true"><i class="${now > 0 ? 'win' : ''}" style="${now >= 0 ? `left:50%;width:${pos - 50}%` : `left:${pos}%;width:${50 - pos}%`}"></i><b></b></div>`;
    } else if (g && betsIsPre(g)) {
      const cur = betsPrice(l.pk, 'cons', l.mkt, l.side);
      const same = cur && (l.mkt === 'ml' || cur.line === l.line);
      prog = `<div class="bets-leg-s"><span>${esc(betsWhen(l.start || g.start))}${cur ? ` · market now ${esc(l.mkt === 'ml' ? betsFmtOdds(cur.odds) : `${l.mkt === 't' ? betsFmtTot(cur.line) : betsFmtLine(cur.line)} ${same ? betsFmtOdds(cur.odds) : ''}`.trim())}` : ''}</span></div>`;
    } else if (g && betsOff(g)) {
      prog = `<div class="bets-leg-s"><span>${esc(betsInningText(g))}. Postponed games are void.</span></div>`;
    } else if (!g && l.start) {
      prog = `<div class="bets-leg-s"><span>${esc(betsWhen(l.start))}</span></div>`;
    }
    const clv = l.clv ? (l.clv.pts != null && l.clv.pts !== 0 ? `<span class="bets-legclv">${betsSigned(l.clv.pts, l.clv.pts === 1 || l.clv.pts === -1 ? ' run' : ' runs', l.clv.pts % 1 ? 1 : 0)} vs close</span>` : l.clv.pct != null ? `<span class="bets-legclv" title="Your price against the no-vig closing price">${betsSigned(l.clv.pct, '%')} vs close</span>` : l.clv.pts === 0 ? '<span class="bets-legclv">Same as close</span>' : '') : '';
    return `<div class="bets-leg" data-bets-game="${esc(l.pk)}" role="button" tabindex="0" aria-label="${esc(`${l.label}, ${l.matchup || ''}. Opens the game.`)}"><div class="bets-leg-h"><span class="bets-leg-l">${esc(l.label)}${b.legs.length > 1 && l.odds != null ? ` <small class="num">${esc(betsFmtOdds(l.odds))}</small>` : ''}</span>${status}</div><div class="bets-leg-s"><span>${esc(l.matchup || '')}</span>${clv}</div>${prog}</div>`;
  }).join('');
  const st = b.status;
  const live = st === 'open' && b.legs.some((l) => l.state === 'open' && betsIsLive(betsGame(l.pk)));
  const tag = st === 'open' ? (live ? '<span class="bets-tag hot"><span class="dot" aria-hidden="true"></span>Live</span>' : '<span class="bets-tag">Open</span>') : `<span class="bets-tag ${st === 'won' ? 'win' : ''}">${esc(betsState(st))}</span>`;
  const label = betsLabel(b);
  const win = betsToWin(b.stake, b.odds);
  const share = st !== 'void' && typeof shareOpen === 'function' ? `<button type="button" data-share-bet="${esc(b.id)}" aria-label="Share ${esc(label)} as an image">Share</button>` : '';
  const acts = share + (st === 'open'
    ? `<button type="button" data-bets-void="${esc(b.id)}" aria-label="Void ${esc(label)}">Void</button><button type="button" data-bets-del="${esc(b.id)}" aria-label="Delete ${esc(label)}">Delete</button>`
    : `${st === 'void' ? `<button type="button" data-bets-reopen="${esc(b.id)}" aria-label="Restore ${esc(label)}">Restore</button>` : ''}<button type="button" data-bets-del="${esc(b.id)}" aria-label="Delete ${esc(label)}">Delete</button>`);
  const foot = st === 'open'
    ? `<span class="bets-f-t">Placed ${esc(betsShortDate(b.placed || b.created))}${b.note ? ` · ${esc(b.note)}` : ''}</span>`
    : `<span class="bets-f-t">${st === 'void' ? 'No win or loss' : b.net == null ? esc(betsState(st)) : `<b class="num ${b.net > 0 ? 'win' : ''}">${esc(betsFmtMoney(b.net, true))}</b>`} · ${esc(betsShortDate(b.settled || b.placed || b.created))}${b.note ? ` · ${esc(b.note)}` : ''}</span>`;
  return `<article class="card bets-card${st === 'void' ? ' is-void' : ''}" aria-label="${esc(`${label}, ${betsState(st)}`)}">
    <div class="bets-card-h"><div class="bets-card-t"><b>${esc(label)} <span class="num">${esc(betsFmtOdds(b.odds))}</span></b><div class="m">${esc([b.book, b.stake ? `${betsFmtMoney(b.stake)} to win ${betsFmtMoney(win == null ? null : Math.round(win * 100) / 100)}` : ''].filter(Boolean).join(' · '))}</div></div>${tag}</div>
    ${legs}
    <div class="bets-card-f">${foot}<span class="bets-acts">${acts}</span></div>
  </article>`;
}
function betsStats(list) {
  const done = list.filter((b) => b.status !== 'open' && b.status !== 'void');
  const money = done.filter((b) => b.stake > 0 && b.net != null); // bets logged without a stake count in the record only
  const net = money.reduce((s, b) => s + b.net, 0);
  const risked = money.reduce((s, b) => s + b.stake, 0);
  const w = done.filter((b) => b.status === 'won').length, l = done.filter((b) => b.status === 'lost').length, p = done.filter((b) => b.status === 'push').length;
  const open = list.filter((b) => b.status === 'open');
  return { net, risked, roi: risked ? net / risked : null, w, l, p, done: done.length, money: money.length, openRisk: open.reduce((s, b) => s + (b.stake || 0), 0), openWin: open.reduce((s, b) => s + (betsToWin(b.stake, b.odds) || 0), 0), open: open.length };
}
function betsSummaryHTML(st) {
  return `<div class="bets-stats">
    <div><div class="v num ${st.net > 0 ? 'win' : ''}">${st.money ? esc(betsFmtMoney(Math.round(st.net * 100) / 100, true)) : '—'}</div><div class="l">Net</div><div class="s">${st.roi != null ? `${(st.roi * 100).toFixed(1)}% on ${esc(betsFmtMoney(Math.round(st.risked)))} risked` : st.done ? 'No stakes logged' : 'No results yet'}</div></div>
    <div><div class="v num">${st.w}–${st.l}${st.p ? `–${st.p}` : ''}</div><div class="l">Record</div><div class="s">${st.w + st.l ? `${Math.round((st.w / (st.w + st.l)) * 100)}% winners` : 'Won–lost'}</div></div>
    <div><div class="v num">${esc(betsFmtMoney(Math.round(st.openRisk * 100) / 100))}</div><div class="l">At risk</div><div class="s">${betsPlural(st.open, 'open bet')}${st.open ? ` · to win ${esc(betsFmtMoney(Math.round(st.openWin)))}` : ''}</div></div>
  </div>`;
}
const betsVisible = () => BETS.list.filter((b) => !BETS.pending.has(b.id));
const betsLiveBet = (b) => b.legs.some((l) => l.state === 'open' && betsIsLive(betsGame(l.pk)));
function betsMineHTML() {
  const list = betsVisible();
  const st = betsStats(list);
  const open = list.filter((b) => b.status === 'open').sort((a, b) => Number(betsLiveBet(b)) - Number(betsLiveBet(a)) || (Date.parse(a.legs[0]?.start) || 0) - (Date.parse(b.legs[0]?.start) || 0));
  const settled = list.filter((b) => b.status !== 'open').sort((a, b) => (b.settled || Date.parse(b.placed) || b.created || 0) - (a.settled || Date.parse(a.placed) || a.created || 0));
  const shown = BETS.more ? settled : settled.slice(0, 20);
  const top = `${betsSummaryHTML(st)}${typeof limMineHTML === 'function' ? limMineHTML(list) : ''}
    <div class="bets-btns bets-top-btns"><button class="bets-btn" type="button" data-bets-new>Log a bet</button>${list.length ? '<a class="bets-btn ghost" href="/api/bets.csv" download>Export CSV</a>' : ''}</div>`;
  if (!BETS.loaded && !list.length) return `${top}<div class="card empty"><b>Loading your bets…</b></div>`;
  if (!list.length) return `${top}<div class="card empty bets-empty"><b>No bets yet</b>Tap any price on the Games → Odds board to log one, or use Log a bet. Your bets are private to this device.</div>`;
  return `${top}
    <div class="bets-cols">
      <div>
        ${betsHitList(open)}
        <h2 class="bets-h2">Open<span>${open.length ? betsPlural(open.length, 'bet') : ''}</span></h2>
        ${open.length ? `<div class="bets-list">${open.map(betsCard).join('')}</div>` : '<div class="card empty bets-empty"><b>No open bets</b>Bets you log show up here and follow the game live.</div>'}
      </div>
      <div>
        <h2 class="bets-h2">Settled<span>${settled.length ? betsPlural(settled.length, 'bet') : ''}</span></h2>
        ${settled.length ? `<div class="bets-list">${shown.map(betsCard).join('')}</div>${settled.length > shown.length ? `<button class="bets-btn ghost" type="button" data-bets-more>Show all ${settled.length}</button>` : ''}` : '<div class="card empty bets-empty"><b>Nothing settled yet</b>Bets grade themselves when the game goes final.</div>'}
      </div>
    </div>`;
}

// ------------------------------------------------------------ Results: closing line value, profit, by market and book
function betsClvLegs(list) {
  const out = [];
  for (const b of list) {
    if (b.status === 'void') continue;
    for (const l of b.legs) if (l.clv && (l.clv.pts != null || l.clv.pct != null)) out.push({ b, l, t: Date.parse(b.placed) || b.created || 0 });
  }
  return out.sort((x, y) => x.t - y.t);
}
const betsAvg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
// A leg beat the close if its number was better, or at the same number its price was better.
const betsBeat = (c) => (c.pts != null && c.pts !== 0 ? c.pts > 0 : c.pct != null ? c.pct > 0 : false);
const betsSame = (c) => (c.pts == null || c.pts === 0) && (c.pct == null || Math.abs(c.pct) < 0.05);
function betsClvCard(list) {
  const legs = betsClvLegs(list);
  if (!legs.length) return `<section class="card bets-clv"><h3>Closing line value</h3><p class="bets-clv-lede">At first pitch, each bet is compared with where the market closed. Getting a better price than the close is the most reliable sign of good betting over time. Your report shows up after your first bet’s game starts.</p></section>`;
  const pts = legs.filter((x) => x.l.clv.pts != null && x.l.clv.pts !== 0).map((x) => x.l.clv.pts);
  const pcts = legs.map((x) => x.l.clv.pct).filter((v) => v != null);
  const avgPts = betsAvg(pts), avgPct = betsAvg(pcts);
  const n = legs.length;
  const beat = legs.filter((x) => betsBeat(x.l.clv)).length, same = legs.filter((x) => betsSame(x.l.clv)).length, worse = n - beat - same;
  let verdict;
  if (n < 20) verdict = `Early days: ${betsPlural(n, 'bet')} with a closing price. Closing line value starts to mean something around 50 bets.`;
  else if ((avgPct ?? 0) > 1 || (avgPct == null && (avgPts ?? 0) > 0.2)) verdict = 'You’re regularly getting a better price than where the market closed. Over time that’s the most reliable sign of good betting, though it says nothing about any single result.';
  else if ((avgPct ?? 0) < -1 || (avgPct == null && (avgPts ?? 0) < -0.2)) verdict = 'You’re usually getting a worse price than the close. Betting earlier, or comparing books before you bet, tends to help.';
  else verdict = 'You’re getting about the closing price on average.';
  let run = 0;
  const series = legs.filter((x) => x.l.clv.pct != null).map((x, i) => (run += x.l.clv.pct) / (i + 1));
  const group = (keyOf) => {
    const m = new Map();
    for (const x of legs) {
      const k = keyOf(x);
      const r = m.get(k) || { n: 0, pts: [], pct: [], beat: 0 };
      r.n++;
      if (x.l.clv.pts != null && x.l.clv.pts !== 0) r.pts.push(x.l.clv.pts);
      if (x.l.clv.pct != null) r.pct.push(x.l.clv.pct);
      if (betsBeat(x.l.clv)) r.beat++;
      m.set(k, r);
    }
    return [...m].sort((a, b) => b[1].n - a[1].n);
  };
  const rows = (title, g) => `<table class="bets-tbl"><thead><tr><th scope="col">${esc(title)}</th><th scope="col">Bets</th><th scope="col">Avg vs close</th><th scope="col">Beat it</th></tr></thead><tbody>${g.map(([k, r]) => `<tr><td>${esc(k)}</td><td class="num">${r.n}</td><td class="num">${r.pct.length ? betsSigned(betsAvg(r.pct), '%') : '—'}${r.pts.length ? `<small>${betsSigned(betsAvg(r.pts), ' runs')}</small>` : ''}</td><td class="num">${betsFmtPct(r.beat / r.n)}</td></tr>`).join('')}</tbody></table>`;
  return `<section class="card bets-clv" aria-labelledby="betsClvTitle">
    <h3 id="betsClvTitle">Closing line value</h3>
    <p class="bets-clv-lede">How your price compared with where the market closed at first pitch, with the cut removed. It measures the price you got, not whether you won.</p>
    <div class="bets-sum3">
      <div><b class="num">${betsSigned(avgPct, '%')}</b><span>avg price vs the close</span></div>
      <div><b class="num">${betsFmtPct(beat / n)}</b><span>beat the close</span></div>
      <div><b class="num">${n}</b><span>${n === 1 ? 'bet' : 'bets'} measured</span></div>
    </div>
    <div class="bets-split" role="img" aria-label="${beat} better, ${same} same, ${worse} worse than the close"><i style="flex:${beat}"></i><i style="flex:${same}"></i><i style="flex:${worse}"></i></div>
    <div class="bets-split-l" aria-hidden="true"><span>Better ${beat}</span><span>Same ${same}</span><span>Worse ${worse}</span></div>
    <p class="bets-clv-v">${esc(verdict)}</p>
    ${pts.length ? `<p class="bets-note-p">When the run line or total moved, your number averaged ${esc(betsSigned(avgPts, ' runs'))} against the close (${betsPlural(pts.length, 'bet')}).</p>` : ''}
    ${series.length >= 3 ? betsClvSpark(series) : ''}
    ${rows('Market', group((x) => BETS_MKTS[x.l.mkt] || x.l.mkt))}
    ${rows('Book', group((x) => x.b.book || 'Unknown'))}
  </section>`;
}
function betsClvSpark(series) {
  const W = 640, H = 120, P = 8;
  const lo = Math.min(0, ...series), hi = Math.max(0, ...series);
  const X = (i) => P + (i / Math.max(1, series.length - 1)) * (W - 2 * P);
  const Y = (v) => P + ((hi - v) / (hi - lo || 1)) * (H - 2 * P);
  return `<div class="bets-chart"><h4 class="sub-h">Running average<span>price vs the close, over time</span></h4>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Running average closing line value, now ${esc(betsSigned(series[series.length - 1], ' percent'))}">
      <line class="z" x1="${P}" x2="${W - P}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>
      <polyline class="ln" points="${series.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>
      <circle class="end" cx="${X(series.length - 1).toFixed(1)}" cy="${Y(series[series.length - 1]).toFixed(1)}" r="4"/>
    </svg></div>`;
}
function betsResultsHTML() {
  const list = betsVisible();
  const done = list.filter((b) => b.status !== 'open' && b.status !== 'void' && b.stake > 0 && b.net != null).sort((a, b) => (a.settled || 0) - (b.settled || 0));
  let body = betsClvCard(list);
  if (!done.length) {
    body += '<div class="card empty bets-empty"><b>No results yet</b>Your profit chart and your results by market and book show up after your first graded bet with a stake.</div>';
  } else {
    let run = 0;
    const pts = [[0, 0], ...done.map((b, i) => [i + 1, (run += b.net || 0)])];
    const W = 640, H = 200, L = 64, lo = Math.min(0, ...pts.map((p) => p[1])), hi = Math.max(0, ...pts.map((p) => p[1]));
    const X = (i) => L + (i / Math.max(1, pts.length - 1)) * (W - L - 12), Y = (v) => 12 + ((hi - v) / (hi - lo || 1)) * (H - 36);
    const last = pts[pts.length - 1];
    const chart = `<section class="card bets-pnl"><h3 class="sub-h">Profit over time<span>${betsPlural(done.length, 'graded bet')}</span></h3><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative profit over ${done.length} bets, now ${esc(betsFmtMoney(Math.round(last[1]), true))}">
      <line class="z" x1="${L}" x2="${W - 12}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>
      <text x="${L - 10}" y="${(Y(hi) + 5).toFixed(1)}" text-anchor="end">${esc(betsFmtMoney(Math.round(hi)))}</text>${lo < 0 && Y(lo) - Y(hi) > 24 ? `<text x="${L - 10}" y="${(Y(lo) + 5).toFixed(1)}" text-anchor="end">${esc(betsFmtMoney(Math.round(lo)))}</text>` : ''}${hi > 0 && lo < 0 && Y(0) - Y(hi) > 24 && Y(lo) - Y(0) > 24 ? `<text x="${L - 10}" y="${(Y(0) + 5).toFixed(1)}" text-anchor="end">$0</text>` : ''}
      <polyline class="ln" points="${pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/><circle class="end" cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="5"/></svg></section>`;
    const by = (keyFn) => {
      const m = new Map();
      for (const b of done) { const k = keyFn(b); const r = m.get(k) || { n: 0, w: 0, net: 0, risk: 0 }; r.n++; r.w += b.status === 'won' ? 1 : 0; r.net += b.net || 0; r.risk += b.stake || 0; m.set(k, r); }
      return [...m].sort((a, b) => b[1].net - a[1].net);
    };
    const table = (title, col, rows) => `<section class="card bets-brk"><h3 class="sub-h">${esc(title)}</h3><table class="bets-tbl"><thead><tr><th scope="col">${esc(col)}</th><th scope="col">Bets</th><th scope="col">Won</th><th scope="col">Net</th><th scope="col">ROI</th></tr></thead><tbody>${rows.map(([k, r]) => `<tr><td>${esc(k)}</td><td class="num">${r.n}</td><td class="num">${r.w}</td><td class="num ${r.net > 0 ? 'win' : ''}">${esc(betsFmtMoney(Math.round(r.net * 100) / 100, true))}</td><td class="num">${r.risk ? `${((r.net / r.risk) * 100).toFixed(0)}%` : '—'}</td></tr>`).join('')}</tbody></table></section>`;
    body += `<div class="bets-res-grid">${chart}<div class="bets-res-tables">${table('By market', 'Market', by((b) => (b.legs.length > 1 ? 'Parlays' : BETS_MKTS[b.legs[0]?.mkt] || b.legs[0]?.mkt || '—')))}${table('By book', 'Book', by((b) => b.book || 'Unknown'))}</div></div>`;
  }
  return `${betsSummaryHTML(betsStats(list))}<div class="bets-res">${body}</div>`;
}

// ------------------------------------------------------------ Kelly (opt-in; saved on this device only)
// Full Kelly as a share of bankroll: f* = (b·p − q) / b, b = decimal odds − 1, q = chance to lose (a push sits out).
const BETS_KELLY_DEF = { bankroll: 0, frac: 0.25, capPct: 2, round: 5 };
const BETS_KELLY_PRESETS = [[0.125, '⅛'], [0.25, '¼'], [0.5, '½']]; // no one-tap full Kelly
const BETS_KELLY_ROUNDS = [1, 5, 10, 25];
function betsKellyCfg() {
  const c = { ...BETS_KELLY_DEF, ...(store.get('betsKelly', null) || {}) };
  c.bankroll = Number(c.bankroll) > 0 ? Number(c.bankroll) : 0; // never invented
  c.frac = clamp(Number(c.frac) || BETS_KELLY_DEF.frac, 0.05, 0.5);
  c.capPct = clamp(Number(c.capPct) || BETS_KELLY_DEF.capPct, 0.5, 10);
  c.round = BETS_KELLY_ROUNDS.includes(Number(c.round)) ? Number(c.round) : BETS_KELLY_DEF.round;
  return c;
}
function betsKellySet(patch) {
  store.set('betsKelly', { ...betsKellyCfg(), ...patch });
  betsKellyPaint();
  if (BETS.slip && $('#betsCalc')) betsUpdateCalc();
}
function betsKellyName(f = betsKellyCfg().frac) {
  const p = BETS_KELLY_PRESETS.find(([v]) => Math.abs(v - f) < 0.001);
  return p ? `${p[1]} Kelly` : `${Math.round(f * 100)}% Kelly`;
}
// p = chance to win, odds = American, push = chance of a push. Returns { full, pct, dollars, capped, edge } or null.
function betsKellyStake(p, odds, push = 0, c = betsKellyCfg()) {
  const d = betsDec(odds);
  if (!(p > 0 && p < 1) || d == null || d <= 1) return null;
  const b = d - 1, q = Math.max(0, 1 - p - push);
  const edge = p * d + push - 1;
  const full = (b * p - q) / b;
  if (!(full > 0)) return { full: 0, pct: 0, dollars: 0, capped: false, edge };
  const want = full * c.frac;
  const pct = Math.min(want, c.capPct / 100);
  const dollars = c.bankroll ? Math.max(c.round, Math.round((pct * c.bankroll) / c.round) * c.round) : null;
  return { full, pct, dollars, capped: want > c.capPct / 100, edge };
}
function betsKellyCard() {
  return `<section class="card bets-tool bets-kelly" id="betsKelly" aria-labelledby="betsKellyTitle">
    <h3 id="betsKellyTitle">Bet sizing · Kelly</h3>
    <p>Kelly is a formula that sizes a bet from a win chance and a price. It’s only as good as the win chance: overestimate it a little and Kelly bets too much. Most people who use it bet a small fraction of it, or nothing. Nothing is sized in dollars until you enter a bankroll.</p>
    <div class="bets-fgrid">
      <label class="bets-fld">Bankroll ($)<input class="bets-inp" id="betsKBank" inputmode="decimal" autocomplete="off" placeholder="Not set"></label>
      <label class="bets-fld">Round stakes to<span class="bets-sel"><select class="bets-inp" id="betsKRound">${BETS_KELLY_ROUNDS.map((r) => `<option value="${r}">$${r}</option>`).join('')}</select></span></label>
    </div>
    <div class="bets-kf">
      <div class="bets-kh"><span>How much of Kelly</span><b class="num" id="betsKFracV"></b></div>
      <div class="bets-chips" role="group" aria-label="Kelly fraction presets">${BETS_KELLY_PRESETS.map(([v, l]) => `<button type="button" class="bets-chip" data-bets-kelly-frac="${v}" aria-label="${l} Kelly">${l}</button>`).join('')}</div>
      <input class="bets-range" id="betsKFrac" type="range" min="5" max="50" step="5" aria-label="Fraction of Kelly, percent">
    </div>
    <div class="bets-kf">
      <div class="bets-kh"><span>Most on one bet</span><b class="num" id="betsKCapV"></b></div>
      <input class="bets-range" id="betsKCap" type="range" min="0.5" max="10" step="0.5" aria-label="Largest bet, percent of bankroll">
    </div>
    <div class="bets-kex" id="betsKEx" aria-live="polite"></div>
    <div class="bets-btns"><button type="button" class="bets-btn ghost" data-bets-kelly-clear>Clear bankroll</button></div>
    <p class="bets-note-p">Sizes are estimates, not advice, and only as good as the win chance behind them: in the bet slip that’s the sharp fair price with the vig removed. Saved on this device only.</p>
  </section>`;
}
function betsKellyPaint() {
  const card = $('#betsKelly');
  if (!card) return;
  const c = betsKellyCfg();
  const set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };
  set('#betsKBank', c.bankroll ? String(c.bankroll) : '');
  set('#betsKRound', String(c.round));
  set('#betsKFrac', String(Math.round(c.frac * 100)));
  set('#betsKCap', String(c.capPct));
  $('#betsKFracV').textContent = betsKellyName(c.frac);
  $('#betsKCapV').textContent = c.bankroll ? `${c.capPct}% · ${betsFmtMoney(Math.round((c.capPct / 100) * c.bankroll))}` : `${c.capPct}% of bankroll`;
  for (const b of $$('[data-bets-kelly-frac]', card)) b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.betsKellyFrac) - c.frac) < 0.001));
  const ex = betsKellyStake(1.04 / betsDec(-110), -110, 0, c);
  $('#betsKEx').innerHTML = ex ? `At these settings, a <b>+4% estimate at ${esc(betsFmtOdds(-110))}</b> would size to ${ex.dollars ? `<b class="num">${esc(betsFmtMoney(ex.dollars))}</b>, ` : ''}${(ex.pct * 100).toFixed(1)}% of your bankroll${ex.capped ? ' (held to your cap)' : ''}. If the real edge is 0%, Kelly’s answer is $0.` : '';
  const clr = $('[data-bets-kelly-clear]', card);
  if (clr) clr.hidden = !c.bankroll;
}

// ------------------------------------------------------------ Your bets: link a device, claim old bets
function betsAcctCard() {
  return `<section class="card bets-tool bets-acct" id="betsAcct" aria-labelledby="betsAcctTitle">
    <h3 id="betsAcctTitle">Your bets</h3>
    <p>Your bet log is private: only this device sees it. To see the same bets on your phone and your computer, link them.</p>
    <div class="bets-acct-link" id="betsLinkBox"></div>
    <div class="bets-acct-join">
      <label class="bets-fld">Have a code from your other device?<input class="bets-inp bets-code" id="betsJoinCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="8-character code" maxlength="9"></label>
      <button class="bets-btn ghost" type="button" data-bets-join>Link this device</button>
    </div>
    <div class="bets-err" id="betsAcctErr" role="alert"></div>
    <div id="betsClaim"></div>
  </section>`;
}
function betsAcctPaint() {
  const box = $('#betsLinkBox');
  if (!box) return;
  if (!BETS.me) betsAcctLoad();
  const left = BETS.link ? Math.max(0, Math.round((BETS.link.exp - Date.now()) / 1000)) : 0;
  if (BETS.link && left <= 0) BETS.link = null;
  const html = BETS.link
    ? `<div class="bets-code-show"><span>On your other device, open Mine → Results → Your bets and enter</span><b class="num">${esc(BETS.link.code.slice(0, 4))} ${esc(BETS.link.code.slice(4))}</b><span>Good for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · one use</span></div>`
    : '<button class="bets-btn" type="button" data-bets-link>Link another device</button>';
  if (box.dataset.key !== html) { box.innerHTML = html; box.dataset.key = html; }
  const c = $('#betsClaim');
  const claim = BETS.me?.claimable
    ? `<div class="bets-claim"><b>${betsPlural(BETS.me.claimable, 'bet')} from before logs were private</b><p>They’re hidden from everyone. If you run this app, enter your owner code to move them into your log; delete any that aren’t yours.</p>
       <div class="bets-acct-join"><label class="bets-fld">Owner code<input class="bets-inp" id="betsOwner" type="password" autocomplete="off" spellcheck="false"></label><button class="bets-btn ghost" type="button" data-bets-claim>Claim</button></div></div>`
    : '';
  if (c.dataset.key !== claim) { c.innerHTML = claim; c.dataset.key = claim; }
}
async function betsAcctLoad() {
  BETS.me = { bets: 0, claimable: 0 };
  try { BETS.me = await betsApi('/api/me'); } catch { /* offline: linking still works */ }
  betsAcctPaint();
}
function betsAcctErr(msg) { const e = $('#betsAcctErr'); if (e) e.textContent = msg || ''; }
async function betsRefresh() {
  try { const list = await betsApi('/api/bets'); if (Array.isArray(list)) betsSetList(list); } catch { /* server not ready */ }
}

// ------------------------------------------------------------ Mine tab: Following | My bets | Results
function betsMineHook() {
  const host = $('#betsHost');
  if (!host) return;
  if (!host.dataset.built) {
    host.innerHTML = `<div class="bets-segrow"><div class="seg bets-seg" role="group" aria-label="Show">${BETS_SEGS.map(([k, l]) => `<button type="button" data-bets-seg="${k}">${l}</button>`).join('')}</div></div>
      <div id="betsMain"></div>
      <div id="betsTools" hidden><h2 class="bets-h2">Settings</h2><div class="bets-tools">${betsKellyCard()}${typeof limCardHTML === 'function' ? limCardHTML() : ''}${betsAcctCard()}</div>${typeof limHelpHTML === 'function' ? limHelpHTML() : ''}</div>`;
    host.dataset.built = '1';
  }
  const seg = BETS.seg;
  $$('[data-bets-seg]', host).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.betsSeg === seg)));
  const follow = $('#followBody');
  if (follow) follow.hidden = seg !== 'follow';
  const sub = $('#followSub');
  if (sub) sub.textContent = seg === 'mine' ? 'Your bets, live. Private to this device.' : seg === 'results' ? 'How your bets and your prices have done.' : 'Your players and teams, live.';
  const main = $('#betsMain');
  if (seg === 'mine' && typeof BoardPortfolioView !== 'undefined' && BoardPortfolioView.mount(main, {
    sport: 'mlb', currentBets: betsVisible(), currentGames: BETS.games,
    sports: location.pathname.startsWith('/mlb/') ? undefined : ['mlb'],
    basePaths: location.pathname.startsWith('/mlb/') ? undefined : { mlb: '' },
    onNew: () => betsOpenSlip({}), detailHTML: (ticket) => ticket.sport === 'mlb' ? betsCard(ticket.raw) : null,
    shareHTML: (ticket) => (ticket.sport === 'mlb' && ticket.raw && ticket.raw.status !== 'void' && typeof shareOpen === 'function' ? `<button type="button" data-share-bet="${esc(ticket.raw.id)}" aria-label="Share this bet">Share</button>` : ''),
    resultsHTML: () => `<h2>MLB results</h2>${betsResultsHTML()}`
  })) {
    $('#view-following')?.classList.add('portfolio-mode');
    $('#betsTools').hidden = true;
    if (!betsMineHook.didOpen && new URLSearchParams(location.search).get('portfolio') === 'new' && BETS.games.size) { betsMineHook.didOpen = true; betsOpenSlip({}); }
    return;
  }
  $('#view-following')?.classList.remove('portfolio-mode');
  main.classList.remove('portfolio');
  const html = seg === 'mine' ? betsMineHTML() : seg === 'results' ? betsResultsHTML() : '';
  if (main.dataset.key !== html) { main.innerHTML = html; main.dataset.key = html; }
  const tools = $('#betsTools');
  tools.hidden = seg !== 'results';
  if (seg === 'results') { betsKellyPaint(); betsAcctPaint(); if (typeof limPaint === 'function') limPaint(); }
}
function betsSetSeg(seg) {
  BETS.seg = seg;
  store.set('betsSeg', seg);
  betsMineHook();
}

// ------------------------------------------------------------ data from the stream
function betsSetList(list) {
  // Pending deletes stay in the list but hidden (betsVisible), so the stream can't bring them back and Undo still can.
  BETS.list = list.filter((b) => b && b.id && Array.isArray(b.legs));
  BETS.loaded = true;
  if (BETS.me) BETS.me.bets = BETS.list.length;
  if (S.tab === 'following' && BETS.seg !== 'follow') invalidate();
}
function betsTakeOdds(o) {
  if (!o) return;
  const games = o.games || {};
  for (const O of Array.isArray(games) ? games : Object.values(games)) if (O?.pk != null) BETS.odds.set(Number(O.pk), O);
  if (Array.isArray(o.books) && o.books.length) BETS.books = o.books;
}
document.addEventListener('bbl:snapshot', (ev) => {
  const d = ev.detail || {};
  if (Array.isArray(d.games) && d.today !== false) BETS.games = new Map(d.games.map((g) => [g.pk, g]));
  if (d.odds) betsTakeOdds(d.odds);
  if (Array.isArray(d.bets)) betsSetList(d.bets);
  else if (!BETS.loaded) betsRefresh();
  if (S.tab === 'following' && BETS.seg !== 'follow') invalidate();
});
document.addEventListener('bbl:odds', (ev) => {
  const O = ev.detail;
  if (O?.pk == null) return;
  BETS.odds.set(Number(O.pk), O);
  if (S.tab === 'following' && BETS.seg === 'mine') invalidate();
});
document.addEventListener('bbl:bets', (ev) => { if (Array.isArray(ev.detail)) betsSetList(ev.detail); });

// ------------------------------------------------------------ interactions (data-bets-*; boot.js ignores these)
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-bets-seg],[data-bets-hitsort],[data-bets-game],[data-bets-save],[data-bets-addleg],[data-bets-rmleg],[data-bets-parlay-open],[data-bets-parlay-clear],[data-bets-new],[data-bets-pick],[data-bets-void],[data-bets-reopen],[data-bets-del],[data-bets-more],[data-bets-kelly-frac],[data-bets-kelly-settings],[data-bets-kelly-use],[data-bets-kelly-clear],[data-bets-link],[data-bets-join],[data-bets-claim],[data-bets-book],[data-bets-books]');
  if (!t) return;
  const d = t.dataset;
  if (d.betsBooks !== undefined) { ev.preventDefault(); betsBooksSheet(); return; }
  if (d.betsSeg) { betsSetSeg(d.betsSeg); return; }
  if (d.betsHitsort) { store.set('betsHitSort', d.betsHitsort); betsMineHook(); return; }
  if (d.betsGame) {
    if (ev.target.closest('button') && ev.target.closest('button') !== t) return; // a button inside the leg
    ev.preventDefault();
    if (typeof openGame === 'function') openGame(Number(d.betsGame));
    return;
  }
  if (d.betsBook && BETS.slip?.legs.length === 1) { // a book tile in the slip: use that book and its price
    betsReadSlip();
    const sl = BETS.slip, l = sl.legs[0];
    const p = d.betsBook === 'other' ? null : betsPrice(l.pk, d.betsBook, l.mkt, l.side);
    if (d.betsBook !== 'other' && !p) { betsToast('This price is no longer available.'); betsPaintSlip(); return; }
    sl.book = d.betsBook;
    if (d.betsBook === 'other') l.book = '';
    else {
      l.odds = p.odds;
      if (l.mkt !== 'ml' && l.mkt !== 'f5ml') l.line = p.line;
      l.book = d.betsBook;
    }
    betsPaintSlip();
    $(`[data-bets-book="${CSS.escape(d.betsBook)}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (d.betsSave !== undefined) { betsSave(); return; }
  if (d.betsAddleg !== undefined) { betsAddLeg(); return; }
  if (d.betsRmleg !== undefined) {
    betsReadSlip();
    BETS.slip.legs.splice(Number(d.betsRmleg), 1);
    BETS.parlay = BETS.slip.legs.map((l) => ({ ...l }));
    betsTraySave();
    betsTray();
    if (!BETS.parlay.length) { betsReturn(BETS.slip.returnTo); BETS.slip = null; return; }
    BETS.slip.odds = NaN;
    betsPaintSlip();
    return;
  }
  if (d.betsParlayOpen !== undefined) { betsOpenSlip({ parlay: true }); return; }
  if (d.betsParlayClear !== undefined) {
    const was = BETS.parlay;
    BETS.parlay = [];
    betsTraySave();
    betsTray();
    betsToast('Parlay cleared.', { label: 'Undo', run: () => { BETS.parlay = was; betsTraySave(); betsTray(); } });
    return;
  }
  if (d.betsNew !== undefined) { betsOpenSlip({}); return; }
  if (d.betsPick) { const [pk, mkt, side] = d.betsPick.split('|'); const back = BETS.slip?.returnTo || null; betsOpenSlip({ pk, mkt, side, book: 'cons' }); BETS.slip.returnTo = back; return; }
  if (d.betsVoid || d.betsReopen) {
    const id = d.betsVoid || d.betsReopen;
    const to = d.betsVoid ? 'void' : 'open';
    const b = BETS.list.find((x) => x.id === id);
    const prev = b?.status;
    const patch = (status) => {
      if (b) { b.status = status; if (status === 'open') { b.net = null; } invalidate(); }
      return betsApi(`/api/bets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    };
    patch(to)
      .then(() => betsToast(to === 'void' ? 'Bet voided. No win or loss.' : 'Bet restored.', { label: 'Undo', run: () => patch(to === 'void' ? 'open' : 'void').catch((e) => { betsToast(e.message); betsRefresh(); }) }))
      .catch((e) => { if (b) b.status = prev; invalidate(); betsToast(e.message); });
    return;
  }
  if (d.betsDel) {
    // Off the screen now; deleted on the server only if Undo isn't tapped within 6 seconds.
    const id = d.betsDel;
    BETS.pending.add(id);
    invalidate();
    const timer = setTimeout(() => {
      betsApi(`/api/bets/${encodeURIComponent(id)}`, { method: 'DELETE' })
        .then(() => { BETS.pending.delete(id); BETS.list = BETS.list.filter((b) => b.id !== id); invalidate(); })
        .catch((e) => { BETS.pending.delete(id); invalidate(); betsToast(e.message); });
    }, 6000);
    betsToast('Bet deleted.', { label: 'Undo', run: () => { clearTimeout(timer); BETS.pending.delete(id); invalidate(); } });
    return;
  }
  if (d.betsMore !== undefined) { BETS.more = true; betsMineHook(); return; }
  if (d.betsKellyFrac) { betsKellySet({ frac: Number(d.betsKellyFrac) }); return; }
  if (d.betsKellyClear !== undefined) { betsKellySet({ bankroll: 0 }); const el = $('#betsKBank'); if (el) el.value = ''; return; }
  if (d.betsKellySettings !== undefined) {
    ev.preventDefault();
    closeSheet();
    BETS.seg = 'results';
    store.set('betsSeg', 'results');
    if (typeof setTab === 'function') setTab('following');
    setTimeout(() => { betsMineHook(); $('#betsKelly')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }, 60);
    return;
  }
  if (d.betsKellyUse && BETS.slip) {
    betsReadSlip();
    BETS.slip.stake = Number(d.betsKellyUse);
    const el = $('#betsStake');
    if (el) el.value = String(BETS.slip.stake);
    betsUpdateCalc();
    return;
  }
  if (d.betsLink !== undefined) {
    betsAcctErr('');
    betsApi('/api/me/link', { method: 'POST', body: '{}' }).then((r) => {
      BETS.link = r;
      clearInterval(BETS.linkTimer);
      BETS.linkTimer = setInterval(() => { betsAcctPaint(); if (!BETS.link) clearInterval(BETS.linkTimer); }, 1000);
      betsAcctPaint();
    }).catch((e) => betsAcctErr(e.message));
    return;
  }
  if (d.betsJoin !== undefined) {
    const code = String($('#betsJoinCode')?.value || '').replace(/[\s-]/g, '').toUpperCase();
    if (code.length < 8) { betsAcctErr('Enter the 8-character code from your other device.'); return; }
    betsAcctErr('');
    betsApi('/api/me/join', { method: 'POST', body: JSON.stringify({ code }) }).then((r) => {
      $('#betsJoinCode').value = '';
      BETS.me = null;
      betsToast(`Linked. This device now shares that log${r?.moved ? `, and brought ${betsPlural(r.moved, 'bet')} with it` : ''}.`);
      betsAcctPaint();
      betsRefresh();
    }).catch((e) => betsAcctErr(e.message));
    return;
  }
  if (d.betsClaim !== undefined) {
    const code = String($('#betsOwner')?.value || '').trim();
    if (!code) { betsAcctErr('Enter the owner code.'); return; }
    betsAcctErr('');
    betsApi('/api/me/claim', { method: 'POST', body: JSON.stringify({ code }) }).then((r) => {
      BETS.me = null;
      betsToast(r?.claimed ? `Moved ${betsPlural(r.claimed, 'bet')} into your log. Delete any that aren’t yours in My bets.` : 'Nothing left to claim.');
      betsAcctPaint();
      betsRefresh();
    }).catch((e) => betsAcctErr(e.message));
  }
});
document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'betsOdds' || id === 'betsStake' || id === 'betsLine') { betsReadSlip(); betsUpdateCalc(); return; } // math only; never redraw a field mid-typing
  if (id === 'betsKBank') { const v = Number(String(ev.target.value).replace(/[^\d.]/g, '')); if (v >= 10) betsKellySet({ bankroll: v }); return; }
  if (id === 'betsKFrac') { betsKellySet({ frac: Number(ev.target.value) / 100 }); return; }
  if (id === 'betsKCap') betsKellySet({ capPct: Number(ev.target.value) });
});
document.addEventListener('change', (ev) => {
  const id = ev.target.id;
  if (id === 'betsBook') { betsReadSlip(); betsUpdateCalc(); return; } // the Open-book link follows the book
  if (id === 'betsKRound') { betsKellySet({ round: Number(ev.target.value) }); return; }
  if (id === 'betsPickGame' && BETS.slip) { BETS.slip.pickPk = ev.target.value; const el = $('#betsPickSides'); if (el) el.innerHTML = ev.target.value ? betsPickSides(ev.target.value) : ''; }
});
document.addEventListener('toggle', (ev) => { if (ev.target.matches?.('.bets-kslip') && BETS.slip) BETS.slip.kOpen = ev.target.open; }, true);
document.addEventListener('keydown', (ev) => {
  // Enter in a slip field saves, like a form.
  if (ev.key === 'Enter' && BETS.slip && ['betsOdds', 'betsStake', 'betsLine', 'betsNote'].includes(ev.target.id)) { ev.preventDefault(); betsSave(); }
});
// Live bets move with the game; keep "Most likely to hit" and the cards fresh even between stream events.
setInterval(() => { if (S.tab === 'following' && BETS.seg === 'mine' && !document.hidden && BETS.list.some((b) => b.status === 'open')) invalidate(); }, 15000);

// ------------------------------------------------------------ start
betsTray();

;
/* js/group.js */
'use strict';
/* Bing Bong Live — the group: share links on the owner's side, a name on a friend's.

   A friend never types a code. The owner makes one link per person (or one for a whole crew), sends it, and
   opening it lets that phone in for good. Turning a link off locks out only the phones that used it.

   Guests see the same board and their own tickets, never each other's and never the owner's. Whoever runs the
   board can see the group's, and the guest's own Tools card says so in one line — keep it there.

   Every top-level name here starts with grp, except the entry points grpToolsCard / grpToolsPaint. */

const GRP = { links: null, people: null, loading: false, timer: 0 };

const grpIsOwner = () => S.me?.role !== 'guest';
const grpShared = () => !!S.me?.shared;
const grpOwnerLabel = () => (S.me?.owner ? S.me.owner : 'the person who runs this board');
const grpUrl = (t) => `${GRP.links?.base || location.origin}/j/${t}`;

// ------------------------------------------------------------ the Tools card
function grpToolsCard() {
  if (!grpShared()) return '';
  if (!grpIsOwner()) {
    return `<section class="card mlbt-card" aria-labelledby="grpYouH">
      <h3 id="grpYouH">You on this board</h3>
      <p>Your bet log is yours — the other people here can't see it. Whoever runs the board can.</p>
      <div class="mlbt-fgrid">
        <label class="mlbt-fld">Your name here<input class="mlbt-inp" id="grpName" autocomplete="off" maxlength="24" value="${esc(S.me?.name || '')}"></label>
      </div>
      <button type="button" class="bets-btn ghost" data-grp-name>Save</button>
      <p class="grp-err" id="grpErr" role="alert"></p>
    </section>`;
  }
  return `<section class="card mlbt-card grp-card" aria-labelledby="grpH">
    <h3 id="grpH">The group</h3>
    <p>Everyone on your board, what they have running, and the links that let them in.</p>
    <div id="grpSummary" class="grp-sum-s"></div>
    <button type="button" class="bets-btn" data-grp-open>Open the group</button>
  </section>`;
}

function grpToolsPaint() {
  const box = $('#grpSummary');
  if (!box || !grpIsOwner() || !grpShared()) return;
  if (!GRP.people && !GRP.loading) grpLoad();
  const P = GRP.people || [];
  const open = P.reduce((n, x) => n + x.open.length, 0);
  const html = P.length
    ? `<b>${P.length === 1 ? '1 person' : `${P.length} people`}</b> · ${open ? `${open} open ticket${open === 1 ? '' : 's'}` : 'nothing running'}`
    : '<b>Nobody yet</b> · make a link and send it';
  if (box.dataset.key !== html) { box.innerHTML = html; box.dataset.key = html; }
}

async function grpLoad() {
  GRP.loading = true;
  try {
    const [g, l] = await Promise.all([
      fetch('api/group').then((r) => (r.ok ? r.json() : { people: [] })),
      fetch('api/invites').then((r) => (r.ok ? r.json() : { base: '', links: [] })),
    ]);
    GRP.people = g.people || [];
    GRP.links = l;
  } catch { GRP.people = GRP.people || []; GRP.links = GRP.links || { base: '', links: [] }; }
  GRP.loading = false;
  grpToolsPaint();
  if (S.dlgKind === 'group') grpSheet();
}

// ------------------------------------------------------------ the group sheet (the owner's screen)
function grpSheet() {
  const P = GRP.people || [];
  const open = P.reduce((n, x) => n + x.open.length, 0);
  const atRisk = P.reduce((n, x) => n + x.open.reduce((t, b) => t + (b.stake || 0), 0), 0);
  const net = P.reduce((n, x) => n + (x.net || 0), 0);
  const here = P.filter((x) => x.last && serverNow() - x.last < 15 * 60e3).length;
  const stat = (k, v, sub, cls = '') => `<div class="grp-stat"><span class="grp-stat-k">${esc(k)}</span><b class="${cls}">${esc(v)}</b><span class="grp-stat-s">${esc(sub)}</span></div>`;
  openSheet(`<h2 id="dlgTitle">The group</h2>
    <p class="odds-lede">Everyone who joined on a link, and what they have running. They see the same board and their own tickets — not each other's, and not yours.</p>
    <div class="grp-sum">
      ${stat('On the board', String(P.length), here ? `${here} here now` : 'nobody on right now')}
      ${stat('Open tickets', String(open), open ? `${betsFmtMoney(atRisk)} at risk` : 'nothing running')}
      ${stat('Group net', betsFmtMoney(net, true), 'settled bets only', net > 0 ? 'w' : net < 0 ? 'l' : '')}
    </div>
    <h3 class="sub-h" style="margin-top:24px">People</h3>
    <div class="card grp-list">${P.length ? P.map(grpPersonHTML).join('') : '<p class="grp-none">Nobody has opened a link yet.</p>'}</div>
    <h3 class="sub-h" style="margin-top:24px">Share links</h3>
    <div class="card grp-share">
      <p class="grp-lede">Make a link and send it. They tap it once and they're in — no code to type. Turn a link off and only the phones that used it are out.</p>
      <div class="mlbt-fgrid"><label class="mlbt-fld">Who's it for?<input class="mlbt-inp" id="grpLabel" autocomplete="off" placeholder="e.g. Mike" maxlength="40"></label></div>
      <button type="button" class="bets-btn" data-grp-make>Make a link</button>
      <p class="grp-err" id="grpErr" role="alert"></p>
      ${(GRP.links?.links || []).map(grpLinkHTML).join('') || '<p class="grp-none">No links yet.</p>'}
    </div>`, 'group');
}

const grpLinkHTML = (l) => `<div class="grp-link">
  <div class="grp-link-m"><b>${esc(l.label)}</b><span>${l.uses ? `opened ${l.uses} time${l.uses === 1 ? '' : 's'}${l.last ? ` · last ${esc(oddsAgo(l.last))}` : ''}` : 'not opened yet'}</span></div>
  <div class="grp-link-go">
    <button type="button" class="bets-btn ghost sm" data-grp-copy="${esc(l.token)}">Copy link</button>
    <button type="button" class="grp-off" data-grp-revoke="${esc(l.id)}" aria-label="${esc(`Turn off ${l.label}'s link`)}">Turn off</button>
  </div></div>`;

function grpPersonHTML(P) {
  const done = P.won + P.lost;
  const roi = P.risk ? (P.net / P.risk) * 100 : null;
  const risk = P.open.reduce((t, b) => t + (b.stake || 0), 0);
  return `<button type="button" class="grp-p" data-grp-person="${esc(P.uid)}">
    <span class="grp-p-n">${esc(P.name || 'Someone')}${P.via ? `<small>${esc(P.via)}${P.last ? ` · ${esc(oddsAgo(P.last))}` : ''}</small>` : ''}</span>
    <span class="grp-p-o">${P.open.length ? `${P.open.length} open<small>${esc(betsFmtMoney(risk))} at risk</small>` : '<small>nothing open</small>'}</span>
    <span class="grp-p-r">${done ? `<b class="${P.net > 0 ? 'w' : P.net < 0 ? 'l' : ''}">${esc(betsFmtMoney(P.net, true))}</b><small>${P.won}-${P.lost}${roi != null ? ` · ${roi > 0 ? '+' : ''}${roi.toFixed(0)}%` : ''}</small>` : '<small>no results yet</small>'}</span>
  </button>`;
}

// Their full log, newest first. Read-only.
async function grpPersonSheet(uid) {
  const P = (GRP.people || []).find((x) => x.uid === uid);
  openSheet(`<h2 id="dlgTitle">${esc(P?.name || 'Someone')}</h2><div class="card empty"><b>Loading their log…</b></div>`, 'group-person');
  let d = null;
  try { d = await (await fetch(`api/group/${uid}`)).json(); } catch { d = null; }
  if (S.dlgKind !== 'group-person') return;
  if (!d || d.error) { openSheet(`<h2 id="dlgTitle">Couldn't load that</h2><p class="odds-lede">${esc(d?.error || 'Try again.')}</p>`, 'group-person'); return; }
  const open = d.bets.filter((b) => b.status === 'open');
  const done = d.bets.filter((b) => b.status !== 'open');
  const row = (b) => `<div class="grp-b">
    <span class="grp-b-m">${esc(grpLegs(b))}${b.book ? `<small>${esc(betsBookName(b.book))}</small>` : ''}</span>
    <span class="grp-b-r">${esc(betsFmtMoney(b.stake))}${b.status === 'open' ? '<small>open</small>' : `<b class="${b.net > 0 ? 'w' : b.net < 0 ? 'l' : ''}">${esc(betsFmtMoney(b.net || 0, true))}</b><small>${esc(b.status)}</small>`}</span></div>`;
  openSheet(`<h2 id="dlgTitle">${esc(d.name || P?.name || 'Someone')}</h2>
    <p class="odds-lede">${P?.via ? `Joined on ${esc(P.via)}'s link. ` : ''}${d.bets.length} ticket${d.bets.length === 1 ? '' : 's'} in their log.</p>
    ${open.length ? `<h3 class="sub-h" style="margin-top:20px">Running now</h3><div class="card grp-blist">${open.map(row).join('')}</div>` : ''}
    ${done.length ? `<h3 class="sub-h" style="margin-top:20px">Settled</h3><div class="card grp-blist">${done.slice(0, 60).map(row).join('')}</div>` : ''}
    ${d.bets.length ? '' : '<div class="card empty"><b>No tickets yet</b>They haven\'t logged a bet.</div>'}
    <button type="button" class="bets-btn ghost" data-grp-back>Back to the group</button>`, 'group-person');
}

const GRP_MKT = { ml: 'ML', rl: 'run line', t: 'total', f5ml: 'F5 ML', f5rl: 'F5 run line', f5t: 'F5 total' };
function grpLegs(b) {
  return b.legs.map((l) => `${l.team || (l.side === 'over' ? 'Over' : l.side === 'under' ? 'Under' : l.side || '')} ${l.line != null ? l.line : ''} ${betsFmtOdds(l.odds)} ${GRP_MKT[l.mkt] || ''}`.replace(/\s+/g, ' ').trim()).join(' + ');
}

// ------------------------------------------------------------ the first screen a guest sees
function grpWelcome() {
  openSheet(`<h2 id="dlgTitle">Welcome to the board</h2>
    <p class="odds-lede">${esc(S.me?.owner ? `${S.me.owner}'s` : 'This')} board: every home run as it lands, every book's number side by side, and a place to keep your tickets.</p>
    <div class="mlbt-fgrid" style="margin-top:20px"><label class="mlbt-fld">What should the board call you?<input class="mlbt-inp" id="grpWName" autocomplete="off" maxlength="24" placeholder="First name"></label></div>
    <p class="grp-err" id="grpWErr" role="alert"></p>
    <button type="button" class="bets-btn" data-grp-wsave>Start</button>
    <p class="grp-fine">Nothing you type here reaches a sportsbook — bets are placed at the book, in your own account.</p>`, 'welcome');
  setTimeout(() => $('#grpWName')?.focus(), 80);
}
function grpMaybeWelcome() {
  if (grpIsOwner() || !grpShared() || S.me?.named || S.dlgKind || store.get('welcomed', false)) return;
  store.set('welcomed', true);
  grpWelcome();
}

// ------------------------------------------------------------ clicks
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-grp-open],[data-grp-make],[data-grp-copy],[data-grp-revoke],[data-grp-person],[data-grp-back],[data-grp-name],[data-grp-wsave]');
  if (!t) return;
  const d = t.dataset;
  const err = (sel, m) => { const e = $(sel); if (e) e.textContent = m || ''; };

  if (d.grpOpen !== undefined) { if (!GRP.people) await grpLoad(); grpSheet(); return; }
  if (d.grpBack !== undefined) { grpSheet(); return; }
  if (d.grpPerson) { grpPersonSheet(d.grpPerson); return; }

  if (d.grpMake !== undefined) {
    err('#grpErr', '');
    const label = String($('#grpLabel')?.value || '').trim();
    try {
      const r = await fetch('api/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label }) });
      const inv = await r.json();
      if (!r.ok) throw new Error(inv.error || 'Could not make a link');
      await grpLoad();
      grpSheet();
      grpCopy(grpUrl(inv.token), `Link for ${inv.label} copied. Send it to them.`);
    } catch (e) { err('#grpErr', e.message); }
    return;
  }
  if (d.grpCopy) { grpCopy(grpUrl(d.grpCopy), 'Link copied.'); return; }
  if (d.grpRevoke) {
    const label = GRP.links?.links.find((l) => l.id === d.grpRevoke)?.label || 'That link';
    try {
      await fetch(`api/invites/${d.grpRevoke}`, { method: 'DELETE' });
      await grpLoad();
      grpSheet();
      toastText(`${label}'s link is off. Anyone using it is signed out.`);
    } catch (e) { err('#grpErr', e.message); }
    return;
  }
  if (d.grpName !== undefined || d.grpWsave !== undefined) {
    const welcome = d.grpWsave !== undefined;
    const sel = welcome ? '#grpWName' : '#grpName';
    const esel = welcome ? '#grpWErr' : '#grpErr';
    const name = String($(sel)?.value || '').trim();
    if (!name) { err(esel, 'Type a name the board can call you.'); return; }
    err(esel, '');
    try {
      const r = await fetch('api/me/name', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not save that');
      S.me = { ...S.me, name: j.name, named: true };
      if (welcome) { closeSheet(); toastText(`You're in, ${j.name}.`); } else toastText('Saved.');
    } catch (e) { err(esel, e.message); }
  }
});

function grpCopy(url, msg) {
  const show = () => openSheet(`<h2 id="dlgTitle">Share link</h2><p class="odds-lede">Send this to one person. Anyone with it can open the board.</p>
    <div class="grp-url">${esc(url)}</div><button type="button" class="bets-btn ghost" data-grp-back>Back to the group</button>`, 'group');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => toastText(msg)).catch(show);
  else show();
}

// The group is re-read while its sheet is open, so a friend's ticket shows up without a reload.
setInterval(() => { if (S.dlgKind === 'group' && document.visibilityState === 'visible') grpLoad(); }, 20000);

;
/* js/mlbhome.js */
'use strict';
/* Bing Bong Live — the betting story on the home (Live) page.

   Three blocks, modelled on Hook & Ladder's home page and adapted to baseball:
     1. Move cards  (#mlbMoveSlot)   at most two, only for fresh moves on games that haven't started.
     2. Game of the moment (top of #liveOddsHost)  the live game worth watching, else the next one up.
     3. Line moves  (#liveOddsHost)  the newest moves, newest first.

   Informational by design: no urgency, no countdowns, no stakes, no "act now". Every model number says est.
   Green is never used here — it belongs to the user's own winning tickets. The one red accent is the live dot
   and the steam tag, nothing else.

   Nothing here owns data: prices, moves and wording all come from odds.js (ODDS, oddsBest, oddsMarket,
   oddsMoveText, oddsNoVig, oddsAgo, oddsOpenSheet…). Rows and cards carry data-odds-open / data-odds-moves so
   odds.js's own click handler opens the sheets.

   Classic scripts share one global scope, so every top-level name here starts with mlbHome. The one entry
   point views.js calls on every Live render is mlbHomeHook(); it must stay cheap and idempotent. */

// ------------------------------------------------------------ constants & tiny helpers
const mlbHomeFreshMs = 20 * 60e3;          // a move card is worth showing for this long
const mlbHomeLiveMs = 15 * 60e3;           // a market price older than this is a "last" price, not a live one
const mlbHomeMktWord = { ml: 'Money', rl: 'Run line', t: 'Total' };
const mlbHomeTagWord = { steam: 'Steam', flip: 'Flip', move: 'Move' };
const mlbHomeState = { raf: 0 };

const mlbHomeGame = (pk) => S.games.get(Number(pk)) || null;
const mlbHomeOdds = (pk) => (typeof oddsGame === 'function' ? oddsGame(pk) : null);
const mlbHomeTeam = (g, side) => g?.[side] || {};
const mlbHomeAbbr = (g, side) => mlbHomeTeam(g, side).abbr || (side === 'home' ? 'Home' : 'Away');
const mlbHomeName = (g, side) => mlbHomeTeam(g, side).name || mlbHomeAbbr(g, side);
const mlbHomeMatch = (g) => `${mlbHomeAbbr(g, 'away')} @ ${mlbHomeAbbr(g, 'home')}`;
const mlbHomePct = (p) => `${Math.round(p * 100)}%`;
const mlbHomeScore = (g, side) => mlbHomeTeam(g, side).score ?? 0;
const mlbHomeLiveNow = (g) => !!g && g.state === 'Live' && !isOff(g) && !/suspend|delay|postpon/i.test(g.detail || '');

// The opening line, wherever odds.js kept it for this game.
const mlbHomeOpenLine = (O) => O?.open || O?.books?.open || null;
// One price, read off a stored line object. Null-safe all the way down.
const mlbHomeOddsAt = (L, mkt, side) => oddsSide(L, mkt, side)?.odds ?? null;
// The side the market makes the favorite. American odds compare on oddsScale: more favored is higher.
function mlbHomeFavSide(home, away) {
  if (home == null || away == null) return null;
  return oddsScale(home) >= oddsScale(away) ? 'home' : 'away';
}

// ------------------------------------------------------------ 1. move cards
// A move's number, in the units that market uses: American odds, a run line, or a total.
function mlbHomeMoveNum(mv, v) {
  if (v == null) return '—';
  if (Math.abs(v) >= 100) return oddsFmt(v);
  return mv.mkt === 'rl' ? oddsFmtLine(v) : oddsTrim(v);
}
// What just happened, in one short line. The full sentence lives in the odds sheet.
function mlbHomeMoveTitle(mv, g) {
  const teamSide = mv.dir === 'home' || mv.dir === 'away';
  if (mv.kind === 'flip') return `New favorite: the ${mlbHomeName(g, teamSide ? mv.dir : 'home')}`;
  if (mv.mkt === 't') return mv.to == null ? 'The total moved' : `Total ${mv.dir === 'under' ? 'down' : 'up'} to ${oddsTrim(mv.to)}`;
  if (!teamSide) return `The ${mlbHomeMktWord[mv.mkt] === 'Money' ? 'money line' : 'line'} moved`;
  const word = mv.mkt === 'rl' ? 'Run line' : 'Money line';
  return mv.kind === 'steam' ? `Steam toward the ${mlbHomeName(g, mv.dir)}` : `${word} toward the ${mlbHomeName(g, mv.dir)}`;
}
// The kicker above the card: how many books moved together, or simply that it was a big one.
function mlbHomeKicker(mv) {
  if (mv.kind === 'flip') return 'New favorite';
  if (mv.kind !== 'steam') return 'Big move';
  const n = mv.books?.length || 3;
  const when = mv.secs != null ? `in ${Math.max(1, Math.round(mv.secs / 60))} min` : 'within 10 min';
  return `Steam · ${n} books ${when}`;
}
// Fresh moves on games that haven't started, steam first, one per game and market, at most two.
function mlbHomeFreshMoves() {
  const now = serverNow();
  const seen = new Set();
  return [...ODDS.moves.values()]
    .filter((m) => m && m.t != null && now - m.t < mlbHomeFreshMs && oddsIsPre(mlbHomeGame(m.pk)))
    .sort((a, b) => (b.kind === 'steam') - (a.kind === 'steam') || b.t - a.t)
    .filter((m) => { const k = `${m.pk}|${m.mkt}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 2);
}
function mlbHomeMoveCard(mv) {
  const g = mlbHomeGame(mv.pk);
  const teamSide = mv.dir === 'home' || mv.dir === 'away';
  const t = teamSide ? mlbHomeTeam(g, mv.dir) : null;
  const title = mlbHomeMoveTitle(mv, g);
  const from = mlbHomeMoveNum(mv, mv.from), to = mlbHomeMoveNum(mv, mv.to);
  // Money-line and run-line moves are stored from the home side, so that's whose number this is.
  const cap = mv.mkt === 't' ? 'runs' : mlbHomeAbbr(g, 'home');
  const books = mv.books?.length ? mv.books.map(oddsBookName).join(', ') : 'Market consensus';
  const when = `${mlbHomeMatch(g)} · first pitch ${timeLabel(g.start)}`;
  const market = mlbHomeMktWord[mv.mkt] || 'Line';
  const label = `${mlbHomeKicker(mv)}. ${title}. ${when}. ${cap} ${oddsSpoken(from)} to ${oddsSpoken(to)} at ${books}. ${market}. Opens every book for this game.`;
  return `<button type="button" class="card mh-mv" data-odds-open="${g.pk}" data-fk="mhc${esc(mv.id)}" aria-label="${esc(label)}">
    <span class="mh-mv-top"><span class="mh-mv-k${mv.kind === 'steam' ? ' hot' : ''}">${mv.kind === 'steam' ? '<span class="dot pulse"></span>' : ''}${esc(mlbHomeKicker(mv))}</span><span class="muted">${esc(oddsAgo(mv.t))}</span></span>
    <span class="mh-mv-main">${t?.id ? logo(t.id, 'logo mh-mv-lg') : ''}
      <span class="mh-mv-who"><b>${esc(title)}</b><span>${esc(when)}</span></span>
      <span class="mh-mv-num num"><s>${esc(from)}</s>${esc(to)}<small>${esc(cap)}</small></span></span>
    <span class="mh-mv-foot"><span>${esc(books)}</span><span>${esc(market)} ${ICON.chev}</span></span>
  </button>`;
}
function mlbHomeCardsHTML() {
  return mlbHomeFreshMoves().map(mlbHomeMoveCard).join('');
}

// ------------------------------------------------------------ 2. game of the moment
// A live game is more interesting the closer it is and the later it gets. Prices break ties.
function mlbHomeHeat(g) {
  const d = Math.abs(mlbHomeScore(g, 'home') - mlbHomeScore(g, 'away'));
  const inn = Math.min(g.inning || 1, 12);
  return (10 - Math.min(d, 10)) * 4 + inn * 5 + (d <= 1 ? 12 : 0) + (mlbHomeOdds(g.pk) ? 8 : 0);
}
function mlbHomeHeroGame() {
  const games = oddsDayGames();
  const live = games.filter(mlbHomeLiveNow);
  if (live.length) return [...live].sort((a, b) => mlbHomeHeat(b) - mlbHomeHeat(a))[0];
  const pre = games.filter(oddsIsPre).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return pre[0] || null;
}
// Two rows: away over home, with the score when there is one.
function mlbHomeBoard(g, live) {
  const row = (side) => {
    const t = mlbHomeTeam(g, side);
    const behind = live && mlbHomeScore(g, side) < mlbHomeScore(g, side === 'home' ? 'away' : 'home');
    return `<span class="mh-t${behind ? ' behind' : ''}">${t.id ? logo(t.id, 'logo mh-t-lg') : ''}<span class="mh-t-nm">${esc(mlbHomeName(g, side))}</span>${live ? `<b class="num mh-t-sc">${mlbHomeScore(g, side)}</b>` : ''}</span>`;
  };
  return `<span class="mh-sb">${row('away')}${row('home')}</span>`;
}
function mlbHomeStat(value, label) {
  return `<span class="mh-st"><span class="v num">${esc(value)}</span><span class="l">${esc(label)}</span></span>`;
}
// The win-chance bar. No color beyond the ink and line tokens — it reads as a share, not as good news.
function mlbHomeBar(g, pHome) {
  if (pHome == null) return '';
  return `<span class="mh-wpb" aria-hidden="true"><i style="width:${((1 - pHome) * 100).toFixed(1)}%"></i></span>
    <span class="mh-wpl" aria-hidden="true"><span><b>${esc(mlbHomeAbbr(g, 'away'))}</b> ${mlbHomePct(1 - pHome)}</span><span>${mlbHomePct(pHome)} <b>${esc(mlbHomeAbbr(g, 'home'))}</b></span></span>`;
}
function mlbHomeSay(lines, muted) {
  const say = lines.filter(Boolean).join(' ');
  if (!say && !muted) return '';
  return `<span class="mh-say">${esc(say)}${muted ? `<span class="muted">${esc(muted)}</span>` : ''}</span>`;
}
// A live game: the live money line, the closing money line, and the chance the live price implies.
function mlbHomeHeroLive(g, O) {
  const mk = O ? oddsMarket(O) : { L: null };
  const hNow = mlbHomeOddsAt(mk.L, 'ml', 'home'), aNow = mlbHomeOddsAt(mk.L, 'ml', 'away');
  const fav = mlbHomeFavSide(hNow, aNow) || 'home';
  const abbr = mlbHomeAbbr(g, fav);
  const nowOdds = fav === 'home' ? hNow : aNow;
  const closeL = O?.close || null;
  const closeOdds = mlbHomeOddsAt(closeL, 'ml', fav);
  const openL = mlbHomeOpenLine(O);
  const openOdds = mlbHomeOddsAt(openL, 'ml', fav);
  const pHome = hNow != null && aNow != null ? oddsNoVig('ml', hNow, aNow) : null;
  const pFav = pHome == null ? null : fav === 'home' ? pHome : 1 - pHome;
  // A price is only "live" when the market moved after first pitch froze the closing line. Otherwise the books
  // are still showing the number they closed at, and calling that a live win chance would be wrong.
  const live = mk.L?.seen != null && (closeL?.at == null ? serverNow() - mk.L.seen < mlbHomeLiveMs : mk.L.seen > closeL.at + 60e3);

  const lead = mlbHomeScore(g, 'home') === mlbHomeScore(g, 'away') ? null : mlbHomeScore(g, 'home') > mlbHomeScore(g, 'away') ? 'home' : 'away';
  const inn = g.inning ? ` in the ${ordinal(g.inning)}` : '';
  const diff = Math.abs(mlbHomeScore(g, 'home') - mlbHomeScore(g, 'away'));
  const s1 = lead ? `The ${mlbHomeName(g, lead)} lead by ${diff}${inn}.` : `Tied ${mlbHomeScore(g, 'home')}–${mlbHomeScore(g, 'away')}${inn}.`;
  let s2 = '';
  if (openOdds != null && nowOdds != null) s2 = `The market opened ${abbr} at ${oddsFmt(openOdds)} and ${live ? `now has them ${oddsFmt(nowOdds)}` : `closed them at ${oddsFmt(nowOdds)}`}.`;
  else if (closeOdds != null && nowOdds != null && live) s2 = `${abbr} closed at ${oddsFmt(closeOdds)} and the live market has them ${oddsFmt(nowOdds)}.`;
  const closeT = closeL?.t?.line ?? openL?.t?.line ?? null;
  const runs = mlbHomeScore(g, 'home') + mlbHomeScore(g, 'away');
  const muted = [
    closeT != null ? `${runs} run${runs === 1 ? '' : 's'} so far against a total of ${oddsTrim(closeT)} at the close.` : '',
    live ? '' : 'No live price for this game, so these are the numbers the market closed at.',
    pFav != null ? `The chance is an estimate from the ${live ? 'live' : 'closing'} price with the book’s cut taken out.` : '',
  ].filter(Boolean).join(' ');

  const stats = nowOdds == null && closeOdds == null && pFav == null ? '' : `<span class="mh-big3">
    ${mlbHomeStat(nowOdds == null ? '—' : oddsFmt(nowOdds), nowOdds == null ? 'No price' : `${abbr} ${live ? 'live money' : 'last money'}`)}
    ${mlbHomeStat(closeOdds == null ? '—' : oddsFmt(closeOdds), closeOdds == null ? 'No closing line' : `${abbr} at the close`)}
    ${mlbHomeStat(pFav == null ? '—' : mlbHomePct(pFav), pFav == null ? 'Win chance' : `${abbr} ${live ? 'win chance' : 'chance at the close'} · est.`)}
  </span>`;
  const spoken = `${oddsSpoken(s1)} ${oddsSpoken(s2)}`.trim();
  return { body: `${mlbHomeBoard(g, true)}${stats}${mlbHomeBar(g, pHome)}${mlbHomeSay([s1, s2], muted)}`, spoken };
}
// A game that hasn't started: the money line, the total, and how far the money line has moved since it opened.
function mlbHomeHeroPre(g, O) {
  const mk = O ? oddsMarket(O) : { L: null };
  const hNow = mlbHomeOddsAt(mk.L, 'ml', 'home'), aNow = mlbHomeOddsAt(mk.L, 'ml', 'away');
  const fav = mlbHomeFavSide(hNow, aNow);
  const abbr = fav ? mlbHomeAbbr(g, fav) : '';
  const nowOdds = fav ? (fav === 'home' ? hNow : aNow) : null;
  const openL = mlbHomeOpenLine(O);
  const openOdds = fav ? mlbHomeOddsAt(openL, 'ml', fav) : null;
  const total = mk.L?.t?.line ?? null;
  const openT = openL?.t?.line ?? null;
  const cents = openOdds != null && nowOdds != null ? oddsScale(nowOdds) - oddsScale(openOdds) : null;
  const pHome = hNow != null && aNow != null ? oddsNoVig('ml', hNow, aNow) : null;
  const pFav = pHome == null ? null : fav === 'home' ? pHome : 1 - pHome;

  const s1 = fav && nowOdds != null
    ? `The ${mlbHomeName(g, fav)} are the favorite at ${oddsFmt(nowOdds)}${pFav != null ? `, an estimated ${mlbHomePct(pFav)} chance once the book’s cut is taken out` : ''}.`
    : O ? 'Neither side is favored yet.' : 'No prices for this game yet.';
  const toward = cents == null || cents === 0 ? '' : mlbHomeName(g, cents > 0 ? fav : fav === 'home' ? 'away' : 'home');
  const s2 = cents == null ? '' : cents === 0
    ? 'The money line has not moved since it opened.'
    : `The money line has moved ${Math.abs(cents)} cent${Math.abs(cents) === 1 ? '' : 's'} toward the ${toward} since it opened.`;
  const muted = `First pitch ${timeLabel(g.start)}${g.venue?.name ? ` · ${g.venue.name}` : ''}. Prices change often.`;

  const stats = nowOdds == null && total == null ? '' : `<span class="mh-big3">
    ${mlbHomeStat(nowOdds == null ? '—' : oddsFmt(nowOdds), nowOdds == null ? 'Money line' : `${abbr} money line`)}
    ${mlbHomeStat(total == null ? '—' : oddsTrim(total), total == null ? 'Total' : `Total runs${openT != null ? ` · opened ${oddsTrim(openT)}` : ''}`)}
    ${mlbHomeStat(cents == null ? '—' : cents === 0 ? 'Flat' : `${cents > 0 ? '+' : '−'}${Math.abs(cents)}¢`, cents == null ? 'No opening line' : 'Money line since it opened')}
  </span>`;
  const spoken = `${oddsSpoken(s1)} ${oddsSpoken(s2)}`.trim();
  return { body: `${mlbHomeBoard(g, false)}${stats}${mlbHomeSay([s1, s2], muted)}`, spoken };
}
function mlbHomeHeroHTML() {
  const g = mlbHomeHeroGame();
  if (!g) return '';
  const live = mlbHomeLiveNow(g);
  const O = mlbHomeOdds(g.pk);
  const { body, spoken } = live ? mlbHomeHeroLive(g, O) : mlbHomeHeroPre(g, O);
  const side = live ? gameStatus(g) : `First pitch ${timeLabel(g.start)}`;
  const title = `${mlbHomeName(g, 'away')} at ${mlbHomeName(g, 'home')}`;
  const label = `Game of the moment. ${title}, ${side}. ${spoken} Opens every book for this game.`;
  return `<div class="hero-lab mh-lab"><b>${live ? '<span class="dot pulse"></span>' : ''}Game of the moment</b><span>${esc(side)}</span></div>
    <button type="button" class="card mh-hero" data-odds-open="${g.pk}" data-fk="mhhero" aria-label="${esc(label)}">${body}</button>`;
}

// ------------------------------------------------------------ 3. line moves
function mlbHomeMoveRow(mv, g) {
  const kind = mlbHomeTagWord[mv.kind] || 'Move';
  // Short in the row, the full sentence odds.js writes in the label and in the sheet.
  const title = mlbHomeMoveTitle(mv, g);
  const to = mlbHomeMoveNum(mv, mv.to);
  const label = `${kind}, ${mlbHomeMatch(g)}, ${oddsAgo(mv.t)}: ${oddsSpoken(oddsMoveText(mv, g))} Now ${oddsSpoken(to)}. Opens every book for this game.`;
  return `<button type="button" class="mh-li" data-odds-open="${g.pk}" data-fk="mhl${esc(mv.id)}" aria-label="${esc(label)}">
    <span class="tag mh-tag${mv.kind === 'steam' ? ' hot' : ''}">${esc(kind)}</span>
    <span class="mh-li-mid"><span class="mh-li-t">${esc(title)}</span><span class="mh-li-s">${esc(mlbHomeMatch(g))} · ${esc(oddsAgo(mv.t))}</span></span>
    <span class="mh-li-v num">${esc(to)}</span>
  </button>`;
}
function mlbHomeMovesHTML() {
  const onDay = new Map(oddsDayGames().map((g) => [g.pk, g]));
  const list = [...ODDS.moves.values()].filter((m) => onDay.has(Number(m.pk))).sort((a, b) => b.t - a.t);
  const limit = isDesk() ? 8 : 6;
  const rows = list.slice(0, limit).map((mv) => mlbHomeMoveRow(mv, onDay.get(Number(mv.pk)))).join('');
  const more = list.length > limit ? `<button type="button" class="mh-more" data-odds-moves data-fk="mhmore">All ${list.length} moves ${ICON.chev}</button>` : '';
  return `<section class="sec mh-sec" aria-label="Line moves">
    <div class="sec-h"><h2>Line moves</h2><span class="more">${list.length ? 'Newest first' : ''}</span></div>
    <div class="card mh-list">${rows || '<div class="empty mh-empty"><b>Quiet so far</b>Steam and big moves show up here the moment they happen.</div>'}${more}</div>
  </section>`;
}

// ------------------------------------------------------------ paint
function mlbHomeOddsHTML() {
  const hero = mlbHomeHeroHTML();
  return `${hero ? `<section class="sec mh-sec" aria-label="Game of the moment">${hero}</section>` : ''}${mlbHomeMovesHTML()}`;
}
// views.js calls this at the end of every Live render, so it has to be cheap: oddsSwap only touches the DOM
// when the markup actually changed.
function mlbHomeHook() {
  const slot = $('#mlbMoveSlot'), host = $('#liveOddsHost');
  if (!slot && !host) return;
  // Replay days never open the Games tab, so ask odds.js for that day's prices here too. It fetches once.
  if (S.date && !S.loading && typeof oddsFetchDay === 'function') oddsFetchDay(S.date);
  if (slot) oddsSwap(slot, mlbHomeCardsHTML());
  if (host) oddsSwap(host, mlbHomeOddsHTML());
}
function mlbHomeRepaint() {
  if (mlbHomeState.raf || S.tab !== 'live') return;
  mlbHomeState.raf = requestAnimationFrame(() => {
    mlbHomeState.raf = 0;
    if (S.tab === 'live') mlbHomeHook();
  });
}
for (const mlbHomeEv of ['bbl:snapshot', 'bbl:odds', 'bbl:move', 'bbl:bets']) document.addEventListener(mlbHomeEv, mlbHomeRepaint);
// "12 min ago" and price freshness keep moving even when nothing new arrives.
setInterval(() => { if (!document.hidden && S.tab === 'live') mlbHomeRepaint(); }, 20e3);

;
/* js/mlbtools.js */
'use strict';
/* Bing Bong Live — Tools: the calculators, your sizing, and where every number on the board comes from.

   Informational by design: nothing here tells you to bet, nothing suggests a stake, and every number that
   comes out of a model says est. The arithmetic ones (converter, parlay, hedge) are exact and say so.
   Odds math is borrowed from odds.js (oddsDec, oddsImp, oddsProbToAm, oddsNoVig) and formatting from
   bets.js (betsFmtOdds, betsFmtMoney, betsFmtPct) so one price never reads two ways.
   Every top-level name here starts with mlbTools / MLBTOOLS_, except the entry point mlbToolsHook. */

// ------------------------------------------------------------ state
const MLBTOOLS = { health: null, healthAt: 0, healthErr: false, nvMkt: 'ml' };

// Where the numbers come from. `host` is the key the server's health record uses, when it keeps one.
const MLBTOOLS_SRC = [
  ['MLB Stats API', 'feed', "Scores, every at-bat pitch by pitch, Statcast and the home run video"],
  ['Action Network', 'api.actionnetwork.com', 'The book list, prices and line moves'],
  ['VSiN line tracker', 'data.vsin.com', "The Nevada counters: Circa, Boomer's, Station, South Point, Westgate and Wynn"],
  ['Pinnacle', 'guest.api.arcadia.pinnacle.com', 'The sharp price, which can be up to 15 minutes old'],
  ['ESPN', 'site.api.espn.com', 'DraftKings prices'],
];

// ------------------------------------------------------------ small helpers
// Read a field defensively: an empty box, a stray "$" or a pasted "−110" all have to land somewhere sane.
function mlbToolsNum(sel) {
  const raw = String($(sel)?.value ?? '').trim().replace(/[−–—]/g, '-').replace(/[^0-9.+-]/g, '');
  if (!raw) return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}
// American odds are only American odds from ±100 out.
const mlbToolsAm = (n) => (Number.isFinite(n) && Math.abs(n) >= 100 ? Math.round(n) : null);
const mlbToolsOdds = (sel) => mlbToolsAm(mlbToolsNum(sel));
const mlbToolsCents = (n) => Math.round(n * 100) / 100;
const mlbToolsMoney = (n) => betsFmtMoney(mlbToolsCents(n));
const mlbToolsOddsTxt = (o) => (o == null ? '—' : betsFmtOdds(o));
// One output tile, the same shape in every card.
const mlbToolsTile = (k, v, sub = '', small = false) => `<div><div class="k">${esc(k)}</div><div class="v num${small ? ' sm' : ''}">${esc(v)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div>`;
const mlbToolsHint = (msg) => `<div class="mlbt-hint">${esc(msg)}</div>`;
// Paint only when something actually changed: this runs on every render while the tab is open.
function mlbToolsSet(sel, html) {
  const el = $(sel);
  if (!el || el.dataset.key === html) return;
  el.dataset.key = html;
  el.innerHTML = html;
}

// ------------------------------------------------------------ entry point
function mlbToolsHook() {
  const body = $('#toolsBody');
  if (!body) return;
  if (!body.dataset.built) {
    body.dataset.built = '1';
    body.innerHTML = mlbToolsHTML();
    body.addEventListener('input', mlbToolsUpdate);
    body.addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-mlbt-nv]');
      if (!t) return;
      MLBTOOLS.nvMkt = t.dataset.mlbtNv === 't' ? 't' : 'ml';
      mlbToolsUpdate();
    });
  }
  mlbToolsLoadHealth();
  mlbToolsUpdate();
  if (typeof grpToolsPaint === 'function') grpToolsPaint();
}

// ------------------------------------------------------------ the cards
function mlbToolsHTML() {
  return `<div class="mlbt-tools">
    ${typeof grpToolsCard === 'function' && S.me?.role !== 'guest' ? grpToolsCard() : ''}
    <section class="card mlbt-card" aria-labelledby="mlbtConvH">
      <h3 id="mlbtConvH">Odds converter</h3>
      <p>American odds as a decimal price, the chance they imply, and what a stake wins.</p>
      <div class="mlbt-fgrid">
        <label class="mlbt-fld">American odds<input class="mlbt-inp" id="mlbtOdds" inputmode="text" autocomplete="off" spellcheck="false" value="-110"></label>
        <label class="mlbt-fld">Stake ($)<input class="mlbt-inp" id="mlbtStake" inputmode="decimal" autocomplete="off" value="100"></label>
      </div>
      <div class="mlbt-out" id="mlbtConvOut" aria-live="polite"></div>
      <p class="mlbt-note" id="mlbtConvNote"></p>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtNvH">
      <h3 id="mlbtNvH">No-vig fair price</h3>
      <p>Both sides of the same market, with the book's cut taken back out. Pinnacle or Circa gives the sharpest read, because their price is the one other books follow.</p>
      <div class="mlbt-chips" role="group" aria-label="Which market">
        <button type="button" class="mlbt-chip" data-mlbt-nv="ml" id="mlbtNvMl">Money line</button>
        <button type="button" class="mlbt-chip" data-mlbt-nv="t" id="mlbtNvT">Run line or total</button>
      </div>
      <div class="mlbt-fgrid">
        <label class="mlbt-fld">Side A<input class="mlbt-inp" id="mlbtNvA" inputmode="text" autocomplete="off" spellcheck="false" value="-140"></label>
        <label class="mlbt-fld">Side B<input class="mlbt-inp" id="mlbtNvB" inputmode="text" autocomplete="off" spellcheck="false" value="+120"></label>
      </div>
      <div class="mlbt-out" id="mlbtNvOut" aria-live="polite"></div>
      <p class="mlbt-note">Fair prices and chances are estimates (est.). Money lines use the power method, the same one the odds board uses; run lines and totals are split straight down the middle.</p>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtParH">
      <h3 id="mlbtParH">Parlay</h3>
      <p>Every leg's odds, separated by spaces or commas. The legs are treated as unrelated, which is the same assumption the book's own price makes.</p>
      <div class="mlbt-fgrid">
        <label class="mlbt-fld full">Leg odds<input class="mlbt-inp" id="mlbtParLegs" inputmode="text" autocomplete="off" spellcheck="false" value="-110, -110, +150"></label>
        <label class="mlbt-fld">Stake ($)<input class="mlbt-inp" id="mlbtParStake" inputmode="decimal" autocomplete="off" value="100"></label>
      </div>
      <div class="mlbt-out" id="mlbtParOut" aria-live="polite"></div>
      <p class="mlbt-note" id="mlbtParNote"></p>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtHedgeH">
      <h3 id="mlbtHedgeH">Hedge</h3>
      <p>What the other side costs if you want the same result either way. Useful on a live sweat or a parlay's last leg.</p>
      <div class="mlbt-fgrid">
        <label class="mlbt-fld">Original win ($)<input class="mlbt-inp" id="mlbtHedgePay" inputmode="decimal" autocomplete="off" value="500"></label>
        <label class="mlbt-fld">Original stake ($)<input class="mlbt-inp" id="mlbtHedgeStake" inputmode="decimal" autocomplete="off" value="100"></label>
        <label class="mlbt-fld full">Odds on the other side<input class="mlbt-inp" id="mlbtHedgeOdds" inputmode="text" autocomplete="off" spellcheck="false" value="-150"></label>
      </div>
      <div class="mlbt-out" id="mlbtHedgeOut" aria-live="polite"></div>
      <p class="mlbt-note" id="mlbtHedgeNote"></p>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtKellyH">
      <h3 id="mlbtKellyH">Bet sizing · Kelly</h3>
      <p>Kelly turns a win chance and a price into a share of a bankroll. It is only as good as the win chance behind it: a chance that is a little too high sizes a bet that is a lot too big. Your settings live on this device.</p>
      <div class="mlbt-kv" id="mlbtKellyOut" aria-live="polite"></div>
      <button type="button" class="mlbt-link" data-bets-kelly-settings>Open the sizing settings in Results</button>
      <p class="mlbt-note">Any dollar figure Kelly produces is an estimate (est.), not advice, and nothing is sized in dollars until you enter a bankroll yourself.</p>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtBetsH">
      <h3 id="mlbtBetsH">Your bets on this device</h3>
      <p id="mlbtBetsP">Your bet log is private. It lives on this device and nobody else sees it, not even on your own phone, until you link the two.</p>
      <p class="mlbt-note">Linking lives in <b>Mine → Results → Your bets</b>: one device shows an 8-character code, the other enters it. The button above opens the same settings block.</p>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtSrcH">
      <h3 id="mlbtSrcH">Where the numbers come from</h3>
      <p>Five feeds, all public. Prices can lag the counter by a few minutes, so check the ticket before you bet.</p>
      <div class="mlbt-srcs" id="mlbtSrcOut" aria-live="polite"></div>
    </section>

    <section class="card mlbt-card" aria-labelledby="mlbtKeyH">
      <h3 id="mlbtKeyH">Baseball numbers worth knowing</h3>
      <p>Football has key numbers. Baseball has three habits instead, and they explain most of what the board does.</p>
      <dl class="mlbt-defs">
        <div><dt>The run line is 1.5</dt><dd>Almost every game is posted at −1.5 and +1.5 rather than a moving spread. The favorite at −1.5 has to win by two; the underdog at +1.5 is fine losing by one.</dd></div>
        <div><dt>Why those prices swing so hard</dt><dd>Baseball games end by one run often enough that the whole difference between −1.5 and the money line sits in that single run. A team can be a heavy money-line favorite and close to even money on the run line, and the two prices move together: when the money line shortens, −1.5 shortens with it.</dd></div>
        <div><dt>Half a run on the total</dt><dd>Totals are hung in half-run steps, mostly in the 7 to 10 range. The half run matters because it removes the push: at a whole number the game can land exactly on it and the bet comes back.${typeof ODDS_PUSH_T === 'number' ? ` This app prices that push at roughly ${esc((ODDS_PUSH_T * 100).toFixed(0))}% on a whole-number total (est.).` : ''} Buying the half run either buys that push out or sells it, which is why the price changes so much for so little line.</dd></div>
        <div><dt>Money lines move on the pitcher</dt><dd>Lines go up with the probable starters, so a confirmation, a scratch or a late change re-prices the game before anything else does. A number that looks off is usually a number posted against a different starter.</dd></div>
      </dl>
      <p class="mlbt-note">No projections here, only how the market is shaped. Anything the app estimates is labelled est. wherever it is shown.</p>
    </section>
    ${typeof grpToolsCard === 'function' && S.me?.role === 'guest' ? grpToolsCard() : ''}
  </div>`;
}

// ------------------------------------------------------------ paint
function mlbToolsUpdate() {
  mlbToolsConvert();
  mlbToolsNoVig();
  mlbToolsParlay();
  mlbToolsHedge();
  mlbToolsKelly();
  mlbToolsBets();
  mlbToolsSources();
}

// 1. Odds converter
function mlbToolsConvert() {
  const o = mlbToolsOdds('#mlbtOdds');
  const stake = mlbToolsNum('#mlbtStake');
  if (o == null) {
    mlbToolsSet('#mlbtConvOut', mlbToolsHint('Enter odds like −110 or +150.'));
    mlbToolsSet('#mlbtConvNote', '');
    return;
  }
  const d = oddsDec(o);
  const win = stake > 0 ? stake * (d - 1) : null;
  mlbToolsSet('#mlbtConvOut', mlbToolsTile('Decimal', d.toFixed(3))
    + mlbToolsTile('Implied', betsFmtPct(oddsImp(o), 1))
    + mlbToolsTile('Wins', win == null ? '—' : mlbToolsMoney(win)));
  mlbToolsSet('#mlbtConvNote', win == null
    ? 'Add a stake to see what it wins.'
    : `${esc(mlbToolsMoney(stake))} at ${esc(betsFmtOdds(o))} wins ${esc(mlbToolsMoney(win))} and returns ${esc(mlbToolsMoney(stake + win))}. Exact, not an estimate.`);
}

// 2. No-vig fair price
function mlbToolsNoVig() {
  const mkt = MLBTOOLS.nvMkt === 't' ? 't' : 'ml';
  for (const [id, key] of [['#mlbtNvMl', 'ml'], ['#mlbtNvT', 't']]) $(id)?.setAttribute('aria-pressed', String(mkt === key));
  const a = mlbToolsOdds('#mlbtNvA');
  const b = mlbToolsOdds('#mlbtNvB');
  if (a == null || b == null) {
    mlbToolsSet('#mlbtNvOut', mlbToolsHint('Enter both sides, like −140 and +120.'));
    return;
  }
  const pa = oddsNoVig(mkt, a, b);
  if (pa == null) { mlbToolsSet('#mlbtNvOut', mlbToolsHint('Those two prices do not make a market. Check both sides.')); return; }
  const pb = 1 - pa;
  const hold = oddsImp(a) + oddsImp(b) - 1;
  mlbToolsSet('#mlbtNvOut', mlbToolsTile('Side A fair, est.', mlbToolsOddsTxt(oddsProbToAm(pa)), betsFmtPct(pa, 1))
    + mlbToolsTile('Side B fair, est.', mlbToolsOddsTxt(oddsProbToAm(pb)), betsFmtPct(pb, 1))
    + mlbToolsTile("Book's cut", `${(hold * 100).toFixed(1)}%`, hold < 0 ? 'both sides beatable' : 'of the two prices'));
}

// 3. Parlay
function mlbToolsParlay() {
  const raw = String($('#mlbtParLegs')?.value ?? '').replace(/[−–—]/g, '-');
  const parts = raw.split(/[\s,]+/).filter(Boolean);
  const legs = parts.map((p) => mlbToolsAm(Number(p.replace(/[^0-9.+-]/g, '')))).filter((o) => o != null);
  const stake = mlbToolsNum('#mlbtParStake');
  if (!legs.length) {
    mlbToolsSet('#mlbtParOut', mlbToolsHint('Enter two or more prices, like −110, −110, +150.'));
    mlbToolsSet('#mlbtParNote', '');
    return;
  }
  const d = legs.reduce((p, o) => p * oddsDec(o), 1);
  const pays = stake > 0 ? stake * (d - 1) : null;
  mlbToolsSet('#mlbtParOut', mlbToolsTile('Odds', mlbToolsOddsTxt(betsToAm(d)))
    + mlbToolsTile('Implied', betsFmtPct(1 / d, 1))
    + mlbToolsTile('Pays', pays == null ? '—' : mlbToolsMoney(pays)));
  const skipped = parts.length - legs.length;
  mlbToolsSet('#mlbtParNote', `${legs.length === 1 ? 'One leg read' : `${legs.length} legs read`}, decimal ${esc(d.toFixed(3))}.${skipped > 0 ? ` ${skipped} entr${skipped === 1 ? 'y was' : 'ies were'} not odds and ${skipped === 1 ? 'was' : 'were'} skipped.` : ''}${pays == null ? ' Add a stake to see the payout.' : ''}`);
}

// 4. Hedge — stake h on the other side so both outcomes land the same: pay − h = h·(dec − 1) − stake.
function mlbToolsHedge() {
  const pay = mlbToolsNum('#mlbtHedgePay');
  const stake = mlbToolsNum('#mlbtHedgeStake');
  const o = mlbToolsOdds('#mlbtHedgeOdds');
  if (!(pay > 0) || o == null) {
    mlbToolsSet('#mlbtHedgeOut', mlbToolsHint('Enter what the open bet wins and the price on the other side.'));
    mlbToolsSet('#mlbtHedgeNote', '');
    return;
  }
  const risk = stake > 0 ? stake : 0;
  const h = (pay + risk) / oddsDec(o);
  const lock = pay - h;
  mlbToolsSet('#mlbtHedgeOut', mlbToolsTile('Hedge stake', mlbToolsMoney(h))
    + mlbToolsTile('Locks in', betsFmtMoney(mlbToolsCents(lock), true))
    + mlbToolsTile('Instead of', `${mlbToolsMoney(pay)} or ${betsFmtMoney(-risk)}`, '', true));
  mlbToolsSet('#mlbtHedgeNote', `${esc(mlbToolsMoney(h))} at ${esc(betsFmtOdds(o))} leaves ${esc(betsFmtMoney(mlbToolsCents(lock), true))} whichever way the game goes, against ${esc(mlbToolsMoney(pay))} if the open bet wins or ${esc(betsFmtMoney(-risk))} if it loses.${lock < 0 ? ' Here that locks in a loss rather than a profit.' : ''}`);
}

// 5. Kelly — bets.js owns the setting and the editor; this only reports what is saved.
function mlbToolsKelly() {
  if (typeof betsKellyCfg !== 'function') { mlbToolsSet('#mlbtKellyOut', mlbToolsHint('Sizing settings live in Mine → Results.')); return; }
  const c = betsKellyCfg();
  const rows = [
    ['Bankroll', c.bankroll ? betsFmtMoney(c.bankroll) : 'Not set'],
    ['How much of Kelly', typeof betsKellyName === 'function' ? betsKellyName(c.frac) : `${Math.round(c.frac * 100)}%`],
    ['Most on one bet', c.bankroll ? `${c.capPct}% · ${betsFmtMoney(Math.round((c.capPct / 100) * c.bankroll))}` : `${c.capPct}% of bankroll`],
    ['Stakes rounded to', betsFmtMoney(c.round)],
  ];
  mlbToolsSet('#mlbtKellyOut', rows.map(([k, v]) => `<div><span>${esc(k)}</span><b class="num">${esc(v)}</b></div>`).join('')
    + `<p class="mlbt-kv-p">${c.bankroll ? 'With a bankroll saved, the bet slip can show a size in dollars next to a price (est.).' : 'With no bankroll saved, nothing is sized in dollars anywhere in the app. No default is invented for you.'}</p>`);
}

// 6. Your bets on this device
function mlbToolsBets() {
  const n = typeof BETS === 'object' && Array.isArray(BETS?.list) ? BETS.list.length : null;
  mlbToolsSet('#mlbtBetsP', `Your bet log is private. It lives on this device and nobody else sees it, not even your own phone, until you link the two.${n ? ` ${esc(typeof betsPlural === 'function' ? betsPlural(n, 'bet') : `${n} bets`)} in the log here.` : ''}`);
}

// 7. Where the numbers come from
function mlbToolsLoadHealth() {
  if (Date.now() - MLBTOOLS.healthAt < 60e3) return;
  MLBTOOLS.healthAt = Date.now();
  const get = typeof betsApi === 'function' ? betsApi('/api/health') : fetch('api/health').then((r) => (r.ok ? r.json() : Promise.reject(new Error('health'))));
  get.then((h) => { MLBTOOLS.health = h && typeof h === 'object' ? h : null; MLBTOOLS.healthErr = !MLBTOOLS.health; })
    .catch(() => { MLBTOOLS.health = null; MLBTOOLS.healthErr = true; })
    .then(() => { if (S.tab === 'tools') mlbToolsSources(); });
}
function mlbToolsSources() {
  const h = MLBTOOLS.health;
  const hosts = h?.odds?.hosts || null;
  const rows = MLBTOOLS_SRC.map(([name, key, what]) => {
    let state = 'wait';   // wait = nothing reported yet, never a guess
    let when = '';
    if (key === 'feed') {
      if (h) { state = h.ok ? 'ok' : 'bad'; when = Array.isArray(h.games) ? `${h.games.length} games today` : ''; }
    } else if (hosts) {
      const s = hosts[key];
      if (s?.lastErr) { state = 'bad'; when = s.lastOk ? `last ok ${ago(new Date(s.lastOk).toISOString())}` : 'no reply yet'; }
      else if (s?.lastOk) { state = 'ok'; when = ago(new Date(s.lastOk).toISOString()); }
      else if (s) { state = 'wait'; when = 'not called yet'; }
      else { state = 'wait'; when = 'not called yet'; }
    } else if (h) { when = 'status not reported'; }
    const tag = { ok: 'OK', bad: 'Error', wait: '…' }[state];
    return `<div class="mlbt-src"><span class="mlbt-tag ${state}">${esc(tag)}</span><div><div class="mlbt-src-n">${esc(name)}</div><div class="mlbt-src-w">${esc(what)}</div></div><div class="mlbt-src-t">${esc(when)}</div></div>`;
  }).join('');
  const foot = MLBTOOLS.healthErr
    ? '<p class="mlbt-note">The status check did not answer, so these say nothing rather than guess.</p>'
    : h && !h.odds
      ? '<p class="mlbt-note">This server does not report per-feed status, so only the live MLB feed shows one.</p>'
      : '<p class="mlbt-note">Status comes from the server\'s own health check, refreshed about once a minute.</p>';
  mlbToolsSet('#mlbtSrcOut', rows + foot);
}

;
/* js/share.js */
'use strict';
/* Bing Bong Live — share a bet as an image. "Share" on a bet card in My bets opens a preview sheet with a clean
   1080×1350 PNG drawn on a canvas in the app's own colors (the design tokens, light or dark as shown): the pick and
   odds, the book, matchup and date, Open / Won / Lost / Push with the final runs, and closing line value when known.
   Team colors appear only as a thin identifier line. The amount stays off unless you switch it on.
   Every top-level name here starts with share / SHARE_. */

const SHARE_W = 1080, SHARE_H = 1350;
const SHARE_FONT = 'Geist, ui-sans-serif, system-ui, -apple-system, sans-serif';
const SHARE_ICON = new Set(['circa', 'stn', 'czr', 'mgm', 'sp', 'wg', 'wynn', 'dk', 'fd', 'pin']);
const SHARE_MKT = { ml: 'Moneyline', rl: 'Run line', t: 'Total runs' };
const SHARE_STATE = { open: 'Open', won: 'Won', lost: 'Lost', push: 'Push' };
const SHARE_MINUS = '−';
const SHARE = { bet: null, amount: false, blob: null, url: '', seq: 0 };

// ------------------------------------------------------------ helpers
const shareOdds = (o) => (o == null || !Number.isFinite(o) ? '' : o === 100 ? 'EV' : o > 0 ? `+${o}` : `${SHARE_MINUS}${Math.abs(o)}`);
function shareMoney(n, sign = false) {
  if (typeof betsFmtMoney === 'function') return betsFmtMoney(Math.round(n * 100) / 100, sign);
  const s = `$${Math.abs(n).toFixed(2).replace(/\.00$/, '')}`;
  return n < 0 ? `${SHARE_MINUS}${s}` : sign && n > 0 ? `+${s}` : s;
}
const shareSigned = (v, unit, d = 1) => `${v > 0 ? '+' : v < 0 ? SHARE_MINUS : ''}${Math.abs(v).toFixed(d)}${unit}`;
function shareTokens() {
  const cs = getComputedStyle(document.documentElement);
  const v = (k, d) => (cs.getPropertyValue(k) || '').trim() || d;
  return {
    bg: v('--bg', '#F4F4F6'), surface: v('--surface', '#FFFFFF'), ink: v('--ink', '#0B0B0D'), ink2: v('--ink-2', '#62626B'),
    ink3: v('--ink-3', '#A3A3AB'), line: v('--line', 'rgba(11,11,13,.08)'), fill: v('--fill', 'rgba(11,11,13,.045)'),
    win: v('--bets-win', '#1A8F4C'), winFill: v('--bets-win-fill', 'rgba(26,143,76,.12)'),
  };
}
const shareBookKey = (name) => (typeof betsBookKey === 'function' ? betsBookKey(name) : '') || '';
const shareGame = (pk) => (typeof betsGame === 'function' ? betsGame(pk) : null);
function shareWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
function shareFinal(l) {
  const f = l.final;
  if (!f || f.h == null || f.a == null) return '';
  const [a, h] = (l.matchup || '').split(' @ ');
  return `Final · ${a || 'Away'} ${f.a}, ${h || 'Home'} ${f.h}`;
}
function shareClv(c) {
  if (!c) return '';
  if (c.pts != null && c.pts !== 0) return `${shareSigned(c.pts, Math.abs(c.pts) === 1 ? ' run' : ' runs', c.pts % 1 ? 1 : 0)} vs the close`;
  if (c.pct != null) return `${shareSigned(c.pct, '%')} vs the closing price`;
  if (c.pts === 0) return 'Same number as the close';
  return '';
}
function shareLabel(b) { return b.legs.length > 1 ? `${b.legs.length}-leg parlay` : b.legs[0]?.label || ''; }
function shareImg(src) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = src;
  });
}
async function shareFonts() {
  try {
    await Promise.all(['400', '500', '600', '700'].map((w) => document.fonts.load(`${w} 40px Geist`)));
    await document.fonts.ready;
  } catch { /* system font fallback */ }
}

// ------------------------------------------------------------ drawing
function shareRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function shareFont(ctx, weight, size) { ctx.font = `${weight} ${size}px ${SHARE_FONT}`; }
// Shrink to fit, then ellipsize if even the smallest size is too wide.
function shareFit(ctx, text, maxW, weight, size, min = size * 0.55) {
  let s = size;
  shareFont(ctx, weight, s);
  while (s > min && ctx.measureText(text).width > maxW) { s -= 2; shareFont(ctx, weight, s); }
  let t = text;
  while (t.length > 1 && ctx.measureText(t).width > maxW) t = t.slice(0, -2) + '…';
  return { t, s };
}
function shareText(ctx, text, x, y, { weight = 500, size = 32, color, align = 'left', maxW = 824, min } = {}) {
  const f = shareFit(ctx, text, maxW, weight, size, min);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(f.t, x, y);
  return f;
}
function sharePill(ctx, text, xRight, y, T, state) {
  shareFont(ctx, 600, 30);
  const w = ctx.measureText(text).width + 48, h = 56;
  const x = xRight - w;
  const win = state === 'won';
  shareRound(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = win ? T.winFill : T.fill;
  ctx.fill();
  ctx.fillStyle = win ? T.win : state === 'lost' ? T.ink2 : T.ink;
  ctx.textAlign = 'center';
  ctx.fillText(text, x + w / 2, y + 38);
}
async function shareBookMark(ctx, key, name, x, y, size, T) {
  shareRound(ctx, x, y, size, size, size * 0.28);
  ctx.save();
  ctx.clip();
  const im = SHARE_ICON.has(key) ? await shareImg(`icons/books/${key}.png`) : null;
  if (im) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, size, size);
    ctx.drawImage(im, x, y, size, size);
  } else {
    ctx.fillStyle = T.fill;
    ctx.fillRect(x, y, size, size);
    const mono = (name || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '…';
    shareFont(ctx, 650, Math.round(size * 0.38));
    ctx.fillStyle = T.ink;
    ctx.textAlign = 'center';
    ctx.fillText(mono, x + size / 2, y + size * 0.63);
  }
  ctx.restore();
}
// Thin identifier line in team colors: away then home for each game on the ticket.
function shareTeamLine(ctx, b, x, y, w) {
  const cols = [];
  for (const l of b.legs) {
    const g = shareGame(l.pk);
    if (!g || typeof TC === 'undefined') continue;
    for (const t of [g.away, g.home]) if (TC[t?.id]) cols.push(TC[t.id]);
  }
  if (!cols.length) return;
  const seg = w / cols.length;
  cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(x + i * seg, y, Math.ceil(seg), 6); });
}

async function shareDraw(b, { amount = false } = {}) {
  await shareFonts();
  const T = shareTokens();
  const cv = document.createElement('canvas');
  cv.width = SHARE_W;
  cv.height = SHARE_H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  // page and card
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  const M = 56, P = 72;
  shareRound(ctx, M, M, SHARE_W - 2 * M, SHARE_H - 2 * M, 56);
  ctx.fillStyle = T.surface;
  ctx.fill();
  const L = M + P, R = SHARE_W - M - P, W = R - L;

  // header: the app's mark, name and the ticket's status
  shareRound(ctx, L, 124, 48, 48, 14);
  ctx.fillStyle = T.ink;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(L + 24, 148, 9, 0, Math.PI * 2);
  ctx.fillStyle = T.surface;
  ctx.fill();
  shareText(ctx, 'Bing Bong Live', L + 68, 162, { weight: 650, size: 38, color: T.ink, maxW: W - 260 });
  const st = SHARE_STATE[b.status] || 'Open';
  sharePill(ctx, st, R, 120, T, b.status);
  shareTeamLine(ctx, b, L, 212, W);

  const single = b.legs.length === 1;
  const l0 = b.legs[0] || {};
  let y = 300;
  if (single) {
    // center the pick block between the header and the book row
    const fin = b.status !== 'open' ? shareFinal(l0) : '';
    const clv = shareClv(l0.clv);
    const h = 34 + 118 + 96 + 116 + 54 + (fin ? 66 : 0) + (clv ? (fin ? 50 : 66) : 0);
    y = 250 + Math.max(0, Math.round((760 - h) / 2)) + 34;
    shareText(ctx, SHARE_MKT[l0.mkt] || '', L, y, { weight: 500, size: 34, color: T.ink2 });
    y += 118;
    shareText(ctx, l0.label || '', L, y, { weight: 700, size: 124, color: T.ink, min: 64 });
    y += 96;
    shareText(ctx, shareOdds(b.odds), L, y, { weight: 600, size: 76, color: T.ink2 });
    y += 116;
    shareText(ctx, l0.matchup || '', L, y, { weight: 600, size: 44, color: T.ink });
    y += 54;
    shareText(ctx, shareWhen(l0.start) || '', L, y, { weight: 500, size: 32, color: T.ink2 });
    if (fin) { y += 66; shareText(ctx, fin, L, y, { weight: 600, size: 36, color: T.ink }); }
    if (clv) { y += fin ? 50 : 66; shareText(ctx, `Closing line value: ${clv}`, L, y, { weight: 500, size: 32, color: T.ink2 }); }
  } else {
    shareText(ctx, `${b.legs.length}-leg parlay`, L, y + 40, { weight: 700, size: 96, color: T.ink, min: 60 });
    y += 124;
    shareText(ctx, shareOdds(b.odds), L, y, { weight: 600, size: 64, color: T.ink2 });
    y += 40;
    const max = b.legs.length > 6 ? 5 : 6;
    for (const l of b.legs.slice(0, max)) {
      ctx.fillStyle = T.line;
      ctx.fillRect(L, y, W, 2);
      const tag = l.state && l.state !== 'open' ? SHARE_STATE[l.state] || (l.state === 'void' ? 'Void' : '') : '';
      shareFont(ctx, 600, 26);
      const tagW = tag ? ctx.measureText(tag).width + 36 : 0;
      shareText(ctx, `${l.label || ''}  ${shareOdds(l.odds)}`, L, y + 52, { weight: 600, size: 36, color: T.ink, maxW: W - tagW - 16 });
      const sub = [l.matchup, l.state && l.state !== 'open' ? shareFinal(l).replace(/^Final · /, 'Final ') : shareWhen(l.start), shareClv(l.clv)].filter(Boolean).join(' · ');
      shareText(ctx, sub, L, y + 92, { weight: 500, size: 26, color: T.ink2, maxW: W - tagW - 16 });
      if (tag) {
        shareFont(ctx, 600, 26);
        const x = R - tagW;
        shareRound(ctx, x, y + 22, tagW, 44, 22);
        ctx.fillStyle = l.state === 'won' ? T.winFill : T.fill;
        ctx.fill();
        ctx.fillStyle = l.state === 'won' ? T.win : T.ink2;
        ctx.textAlign = 'center';
        ctx.fillText(tag, x + tagW / 2, y + 53);
      }
      y += 112;
    }
    if (b.legs.length > max) shareText(ctx, `+ ${b.legs.length - max} more legs`, L, y + 40, { weight: 500, size: 28, color: T.ink2 });
  }

  // book, amount, footer
  const bookName = b.book || '';
  const showAmt = amount && b.stake > 0;
  const by = 1040;
  if (bookName) {
    await shareBookMark(ctx, shareBookKey(bookName), bookName, L, by, 76, T);
    shareText(ctx, bookName, L + 100, by + 50, { weight: 600, size: 38, color: T.ink, maxW: showAmt ? W / 2 - 124 : W - 100 });
  }
  if (showAmt) {
    const win = typeof betsToWin === 'function' ? betsToWin(b.stake, b.odds) : null;
    const txt = b.status === 'open' || b.net == null ? `${shareMoney(b.stake)} to win ${win == null ? '' : shareMoney(win)}`
      : b.status === 'won' ? `Won ${shareMoney(b.net, true)} on ${shareMoney(b.stake)}`
      : b.status === 'push' ? `${shareMoney(b.stake)} back` : `${shareMoney(b.stake)} staked`;
    shareText(ctx, txt, bookName ? R : L, by + 50, { weight: 600, size: 38, color: b.status === 'won' ? T.win : T.ink, align: bookName ? 'right' : 'left', maxW: bookName ? W / 2 : W });
  }
  ctx.fillStyle = T.line;
  ctx.fillRect(L, 1170, W, 2);
  const placed = b.placed ? new Date(b.placed).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  shareText(ctx, placed ? `Logged ${placed}` : 'Logged in Bing Bong Live', L, 1224, { weight: 500, size: 28, color: T.ink3, maxW: W / 2 });
  shareText(ctx, 'For fun. Not advice.', R, 1224, { weight: 500, size: 28, color: T.ink3, align: 'right', maxW: W / 2 });
  return cv;
}

// ------------------------------------------------------------ the preview sheet
const shareKit = () => (typeof BoardPortfolioView !== 'undefined' ? BoardPortfolioView.share : null);
// The words and link that travel with the picture (Messages, Mail, the system share sheet, the clipboard).
function shareWords(b, withUrl = true) {
  const K = shareKit(), l0 = b.legs[0] || {}, single = b.legs.length === 1, url = withUrl ? SHARE.link || `${location.origin}/mlb/` : '';
  const win = typeof betsToWin === 'function' ? betsToWin(b.stake, b.odds) : null;
  const amount = SHARE.amount && b.stake > 0 ? (b.status === 'open' || b.net == null ? `${shareMoney(b.stake)} to win ${win == null ? '' : shareMoney(win)}` : b.status === 'won' ? `Won ${shareMoney(b.net, true)} on ${shareMoney(b.stake)}` : `${shareMoney(b.stake)} staked`) : '';
  const f = { pick: shareLabel(b), odds: shareOdds(b.odds), book: b.book || '', matchup: single ? l0.matchup || '' : b.legs.map((l) => l.label).join(' · '),
    date: single ? shareWhen(l0.start) : '', status: b.status === 'open' ? '' : single && shareFinal(l0) ? `${SHARE_STATE[b.status] || ''} · ${shareFinal(l0)}` : SHARE_STATE[b.status] || '', amount, url };
  return K ? K.text(f) : [f.pick + ' ' + f.odds, f.matchup, url].filter(Boolean).join('\n');
}
function shareLinks() {
  const b = SHARE.bet, K = shareKit();
  if (!b || !K) return;
  const t = shareWords(b), m = $('#shareMail'), x = $('#shareSms');
  if (m) m.href = K.mailto(t, `My bet: ${shareLabel(b)}`);
  if (x) x.href = K.sms(t);
}
const shareSay = (msg) => { const er = $('#shareErr'); if (er) er.textContent = msg; };
function shareSheetHTML(b) {
  const K = shareKit(), can = !!K?.canShare();
  const label = shareLabel(b);
  const amt = b.stake > 0 ? `<div class="share-opt">
      <div><b id="shareAmtL">Include amount</b><span>Adds your stake and payout to the image.</span></div>
      <button type="button" class="share-sw" role="switch" aria-checked="${SHARE.amount}" aria-labelledby="shareAmtL" data-share-amount><i></i></button>
    </div>` : '';
  return `<div class="share-sheet">
    <h2 id="dlgTitle">Share this bet</h2>
    <p class="share-lede">${esc(label)} ${esc(shareOdds(b.odds))}. A picture and a link that shows it, like sharing a song. The amount stays off unless you add it.</p>
    <div class="share-prev" id="sharePrev"><span class="share-wait">Drawing…</span></div>
    ${amt}
    <div class="bets-btns share-btns" id="shareBtns">
      ${can ? '<button type="button" class="bets-btn" data-share-go disabled>Share</button>' : ''}
      ${K?.canCopyImage() ? `<button type="button" class="bets-btn${can ? ' ghost' : ''}" data-share-copy-img disabled>Copy image</button>` : ''}
      <a class="bets-btn ghost" id="shareSave" download="bing-bong-bet.png" aria-disabled="true">Save image</a>
    </div>
    <div class="bets-btns share-btns share-send">
      ${K?.canCopyText() ? '<button type="button" class="bets-btn ghost" data-share-copy-link disabled>Copy link</button><button type="button" class="bets-btn ghost" data-share-copy-txt>Copy text</button>' : ''}
      <a class="bets-btn ghost" id="shareMail" href="#">Email</a>
      <a class="bets-btn ghost" id="shareSms" href="#">Message</a>
    </div>
    <p class="share-err" id="shareErr" role="status" aria-live="polite"></p>
  </div>`;
}
async function sharePaint() {
  const b = SHARE.bet;
  if (!b) return;
  const seq = ++SHARE.seq;
  let cv;
  try { cv = await shareDraw(b, { amount: SHARE.amount }); } catch (e) { const er = $('#shareErr'); if (er) er.textContent = 'The image couldn’t be drawn. Try again.'; return; }
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  if (seq !== SHARE.seq || S.dlgKind !== 'share' || !blob) return;
  if (SHARE.url) URL.revokeObjectURL(SHARE.url);
  SHARE.blob = blob;
  SHARE.url = URL.createObjectURL(blob);
  const st = SHARE_STATE[b.status] || 'Open';
  const alt = `Share image: ${shareLabel(b)} ${shareOdds(b.odds)}${b.book ? ` at ${b.book}` : ''}, ${st}${SHARE.amount && b.stake > 0 ? ', with the amount' : ''}.`.replace(/−/g, 'minus ');
  $('#sharePrev').innerHTML = `<img src="${SHARE.url}" width="${SHARE_W}" height="${SHARE_H}" alt="${esc(alt)}">`;
  const save = $('#shareSave');
  if (save) { save.href = SHARE.url; save.removeAttribute('aria-disabled'); }
  const go = $('[data-share-go]');
  if (go) go.disabled = false;
  const ci = $('[data-share-copy-img]');
  if (ci) ci.disabled = false;
  shareLinks();
  shareMakeLink(b, blob);
}
// One share link per picture (the amount switch makes a new picture), made as soon as the picture is ready so a tap on
// Share, Message or Email already has it (Safari only opens the share sheet straight from the tap).
async function shareMakeLink(b, blob) {
  const K = shareKit(), key = `${b.id}|${SHARE.amount}`;
  if (!K?.link || SHARE.linkKey === key) return;
  SHARE.linkKey = key; SHARE.link = null;
  const url = await K.link({ blob, sport: 'mlb', title: `${shareLabel(b)} ${shareOdds(b.odds)}`.trim(), text: shareWords(b, false) });
  if (SHARE.bet !== b || SHARE.linkKey !== key) return;
  SHARE.link = url;
  const cl = $('[data-share-copy-link]');
  if (cl) cl.disabled = !url;
  shareLinks();
}
function shareOpen(id) {
  const b = typeof id === 'object' ? id : (typeof BETS !== 'undefined' ? BETS.list.find((x) => x.id === id) : null);
  if (!b) return;
  SHARE.bet = b;
  SHARE.link = null; SHARE.linkKey = null;
  SHARE.amount = false; // hidden by default, every time
  openSheet(shareSheetHTML(b), 'share');
  shareLinks();
  sharePaint();
}
// Share works either way: with the picture where the browser can take files, else with the words and a link.
async function shareGo() {
  const K = shareKit();
  if (!K || !SHARE.bet) return;
  const file = SHARE.blob ? new File([SHARE.blob], 'bing-bong-bet.png', { type: 'image/png' }) : null;
  const link = SHARE.link;
  const r = await K.send({ file, title: 'My bet · Bing Bong Live', text: shareWords(SHARE.bet, !link), url: link || `${location.origin}/mlb/`, preferLink: !!link });
  if (r === 'failed' || r === 'unsupported') shareSay('Sharing didn’t work here. Copy or save the image instead.');
}

// ------------------------------------------------------------ interactions (data-share-*)
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-share-bet],[data-share-amount],[data-share-go],[data-share-copy-img],[data-share-copy-txt],[data-share-copy-link],#shareSave,#shareMail,#shareSms');
  if (!t) return;
  if (t.id === 'shareSave') { if (!SHARE.url) ev.preventDefault(); return; }
  if (t.id === 'shareMail' || t.id === 'shareSms') { shareLinks(); return; }   // plain links: Mail / Messages open with the words
  const d = t.dataset;
  const K = shareKit();
  if (d.shareCopyImg !== undefined) { if (K && SHARE.blob) K.copyImage(SHARE.blob).then((ok) => shareSay(ok ? 'Image copied. Paste it into Messages, Mail or a chat.' : 'Couldn’t copy the image here. Save it instead.')); return; }
  if (d.shareCopyLink !== undefined) { if (K && SHARE.link) K.copyText(SHARE.link).then((ok) => shareSay(ok ? 'Link copied. It shows this card when you paste it into Messages or a chat.' : 'Couldn’t copy the link here.')); return; }
  if (d.shareCopyTxt !== undefined) { if (K && SHARE.bet) K.copyText(shareWords(SHARE.bet)).then((ok) => shareSay(ok ? 'Text copied.' : 'Couldn’t copy the text here.')); return; }
  if (d.shareBet) { ev.preventDefault(); shareOpen(d.shareBet); return; }
  if (d.shareAmount !== undefined) {
    SHARE.amount = !SHARE.amount;
    t.setAttribute('aria-checked', String(SHARE.amount));
    const go = $('[data-share-go]');
    if (go) go.disabled = true;
    shareLinks();
    sharePaint();
    return;
  }
  if (d.shareGo !== undefined) shareGo();
});
$('#dlg')?.addEventListener('close', () => {
  SHARE.seq++;
  SHARE.bet = null;
  SHARE.blob = null;
  SHARE.link = null; SHARE.linkKey = null;
  if (SHARE.url) { URL.revokeObjectURL(SHARE.url); SHARE.url = ''; }
});

;
/* js/limits.js */
'use strict';
/* Bing Bong Live — play limits. Optional daily and weekly caps on the total stake you log, saved on this device only and
   off until you set one. Going past a cap never blocks a bet: the slip says so once, calmly, and Save becomes
   "Save anyway". "Take a break" hides the Odds view's Edge Finder entry and the price flashes until a date you pick
   (up to 30 days) or until you turn it off. Every top-level name here starts with lim / LIM_. */

const LIM_MAX_DAYS = 30;
const LIM_DEF = { day: 0, week: 0, brk: false, until: '' };

// ------------------------------------------------------------ settings (store: bbl.limits)
function limCfg() {
  const c = { ...LIM_DEF, ...(store.get('limits', null) || {}) };
  c.day = Number(c.day) > 0 ? Math.round(Number(c.day) * 100) / 100 : 0;
  c.week = Number(c.week) > 0 ? Math.round(Number(c.week) * 100) / 100 : 0;
  c.brk = !!c.brk;
  c.until = /^\d{4}-\d{2}-\d{2}$/.test(c.until || '') ? c.until : '';
  return c;
}
function limSet(patch) {
  store.set('limits', { ...limCfg(), ...patch });
  limApplyBreak();
}
const limMoney = (n) => (typeof betsFmtMoney === 'function' ? betsFmtMoney(Math.round(n * 100) / 100) : `$${Math.round(n)}`);
const limISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function limAddDays(n) { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return limISO(d); }
const limDateTxt = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '');

// ------------------------------------------------------------ what you've logged (local day, week starting Monday)
function limStarts() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const day = d.getTime();
  const w = new Date(d);
  w.setDate(w.getDate() - ((w.getDay() + 6) % 7));
  return { day, week: w.getTime() };
}
function limLogged(list) {
  const src = list || (typeof betsVisible === 'function' ? betsVisible() : []);
  const s = limStarts();
  let day = 0, week = 0;
  for (const b of src) {
    if (!b || b.status === 'void' || !(b.stake > 0)) continue; // a voided bet's stake came back
    const t = Date.parse(b.placed) || b.created || 0;
    if (t >= s.week) week += b.stake;
    if (t >= s.day) day += b.stake;
  }
  return { day, week };
}
// The limits a new stake would pass, as plain sentences. Empty when it wouldn't pass any.
function limOver(stake) {
  const c = limCfg();
  if (!(stake > 0) || (!c.day && !c.week)) return [];
  const n = limLogged();
  const out = [];
  if (c.week && n.week + stake > c.week) out.push(`This would take you to ${limMoney(n.week + stake)} logged this week, past your ${limMoney(c.week)} limit.`);
  if (c.day && n.day + stake > c.day) out.push(`This would take you to ${limMoney(n.day + stake)} logged today, past your ${limMoney(c.day)} daily limit.`);
  return out;
}

// ------------------------------------------------------------ the bet slip (called from bets.js)
// The notice shows only after the first Save tap, and goes away if the stake drops back under.
function limSlipHTML(sl) {
  if (!sl?.limAck) return '';
  const over = limOver(sl.stake);
  if (!over.length) { sl.limAck = false; return ''; }
  return `<div class="lim-note" role="status">${over.map((t) => `<p>${esc(t)}</p>`).join('')}<p class="lim-note-s">It’s still your call. Tap Save anyway to log it, or change the amount.</p></div>`;
}
// true = go ahead and save. The first tap past a limit shows the notice and turns Save into "Save anyway".
function limSlipGate(sl) {
  if (!sl) return true;
  if (!limOver(sl.stake).length) { sl.limAck = false; return true; }
  if (sl.limAck) return true;
  sl.limAck = true;
  const box = $('#betsLim');
  if (box) { const h = limSlipHTML(sl); box.innerHTML = h; box.dataset.key = h; }
  const bt = $('#betsBtns');
  if (bt && typeof betsBtnsHTML === 'function') bt.innerHTML = betsBtnsHTML();
  $('[data-bets-save]')?.focus({ preventScroll: true });
  return false;
}

// ------------------------------------------------------------ My bets: where you are this week
function limMineHTML(list) {
  const c = limCfg();
  if (!c.day && !c.week) return '';
  const n = limLogged(list);
  const row = (label, have, cap) => {
    const pct = Math.min(100, Math.round((have / cap) * 100));
    const past = have > cap;
    return `<div class="lim-row"><div class="lim-row-t"><span>${label}: <b class="num">${esc(limMoney(have))}</b> of your <span class="num">${esc(limMoney(cap))}</span> limit${past ? ' · past it' : ''}</span></div><div class="lim-bar" aria-hidden="true"><i style="width:${Math.max(pct, have > 0 ? 2 : 0)}%"></i></div></div>`;
  };
  return `<section class="card lim-mine" aria-label="Play limits">${c.week ? row('This week', n.week, c.week) : ''}${c.day ? row('Today', n.day, c.day) : ''}</section>`;
}

// ------------------------------------------------------------ Mine → Results → Settings
function limCardHTML() {
  return `<section class="card bets-tool lim-card" id="limCard" aria-labelledby="limTitle">
    <h3 id="limTitle">Play limits</h3>
    <p>Pick how much you want to log in a day or a week. If a bet would go past it, the slip lets you know before you save. It never stops you. Leave a box empty to keep that limit off.</p>
    <div class="bets-fgrid">
      <label class="bets-fld">Daily limit ($)<input class="bets-inp" id="limDay" inputmode="decimal" autocomplete="off" placeholder="Off"></label>
      <label class="bets-fld">Weekly limit ($)<input class="bets-inp" id="limWeek" inputmode="decimal" autocomplete="off" placeholder="Off"></label>
    </div>
    <p class="lim-now" id="limNow" aria-live="polite"></p>
    <div class="lim-brk">
      <div class="lim-brk-h">
        <div><b id="limBrkLabel">Take a break</b><span>Hides Edge Finder and the price flashes on the Odds board. Your bets and scores stay as they are.</span></div>
        <button type="button" class="lim-sw" id="limBrk" role="switch" aria-checked="false" aria-labelledby="limBrkLabel" data-lim-brk><i></i></button>
      </div>
      <div class="lim-until" id="limUntilBox" hidden>
        <label class="bets-fld">Until (optional)<input class="bets-inp" id="limUntil" type="date"></label>
        <div class="bets-chips" role="group" aria-label="Break length">
          <button type="button" class="bets-chip" data-lim-days="1">1 day</button>
          <button type="button" class="bets-chip" data-lim-days="7">1 week</button>
          <button type="button" class="bets-chip" data-lim-days="30">30 days</button>
          <button type="button" class="bets-chip" data-lim-days="0">Until I turn it off</button>
        </div>
        <p class="lim-brk-s" id="limBrkNow"></p>
      </div>
    </div>
    <div class="bets-btns"><button type="button" class="bets-btn ghost" data-lim-clear>Clear limits</button></div>
    <p class="bets-note-p">Saved on this device only.</p>
  </section>`;
}
function limHelpHTML() {
  return '<p class="lim-help">Gambling problem? Call <a href="tel:+18004262537" aria-label="Call 1-800-GAMBLER, 1 800 426 2537">1-800-GAMBLER</a>.</p>';
}
function limPaint() {
  const card = $('#limCard');
  if (!card) return;
  const c = limCfg();
  const set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };
  set('#limDay', c.day ? String(c.day) : '');
  set('#limWeek', c.week ? String(c.week) : '');
  const n = limLogged();
  $('#limNow').textContent = `Logged today ${limMoney(n.day)} · this week ${limMoney(n.week)}${c.day || c.week ? '' : ' · no limits set'}`;
  const on = limBreakOn();
  const sw = $('#limBrk');
  sw.setAttribute('aria-checked', String(on));
  $('#limUntilBox').hidden = !on;
  const u = $('#limUntil');
  u.min = limAddDays(1);
  u.max = limAddDays(LIM_MAX_DAYS);
  set('#limUntil', c.until || '');
  const days = c.until ? Math.round((Date.parse(`${c.until}T12:00:00`) - Date.parse(`${limAddDays(0)}T12:00:00`)) / 864e5) : 0;
  for (const b of $$('[data-lim-days]', card)) b.setAttribute('aria-pressed', String(Number(b.dataset.limDays) === days));
  $('#limBrkNow').textContent = on ? (c.until ? `On until ${limDateTxt(c.until)}. It turns itself off that morning.` : 'On until you turn it off.') : '';
  const clr = $('[data-lim-clear]', card);
  if (clr) clr.hidden = !c.day && !c.week;
}

// ------------------------------------------------------------ Take a break
function limBreakOn() {
  const c = limCfg();
  if (!c.brk) return false;
  return !c.until || limISO(new Date()) < c.until;
}
function limApplyBreak() {
  const c = limCfg();
  if (c.brk && c.until && limISO(new Date()) >= c.until) store.set('limits', { ...c, brk: false, until: '' }); // the date came: back on quietly
  const on = limBreakOn();
  document.documentElement.classList.toggle('lim-break', on);
  if (on && S.dlgKind === 'edges' && typeof closeSheet === 'function') closeSheet();
}
function limUntilPick(iso) {
  let v = iso || '';
  if (v) { const lo = limAddDays(1), hi = limAddDays(LIM_MAX_DAYS); v = v < lo ? lo : v > hi ? hi : v; }
  limSet({ brk: true, until: v });
  limPaint();
}

// ------------------------------------------------------------ interactions (data-lim-*)
let limTimer = 0;
function limReadMoney(el) {
  const t = String(el.value || '').replace(/[$,\s]/g, '');
  if (t === '') return 0;
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? Math.min(v, 1e7) : null;
}
document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id !== 'limDay' && id !== 'limWeek') return;
  const v = limReadMoney(ev.target);
  if (v == null) return; // not a number yet; keep what was saved
  clearTimeout(limTimer);
  limTimer = setTimeout(() => {
    limSet(id === 'limDay' ? { day: v } : { week: v });
    limPaint();
    if (typeof invalidate === 'function') invalidate();
  }, 300);
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'limUntil') limUntilPick(ev.target.value);
  if (ev.target.id === 'limDay' || ev.target.id === 'limWeek') { clearTimeout(limTimer); const v = limReadMoney(ev.target); if (v != null) limSet(ev.target.id === 'limDay' ? { day: v } : { week: v }); limPaint(); if (typeof invalidate === 'function') invalidate(); }
});
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-lim-brk],[data-lim-days],[data-lim-clear]');
  if (!t) return;
  const d = t.dataset;
  if (d.limBrk !== undefined) {
    const on = !limBreakOn();
    limSet(on ? { brk: true, until: '' } : { brk: false, until: '' });
    limPaint();
    if (typeof toastText === 'function') toastText(on ? 'Break on. Edge Finder and price flashes are hidden.' : 'Break off. Edge Finder is back on the Odds board.');
    return;
  }
  if (d.limDays !== undefined) { const n = Number(d.limDays); limUntilPick(n ? limAddDays(n) : ''); return; }
  if (d.limClear !== undefined) {
    limSet({ day: 0, week: 0 });
    for (const id of ['#limDay', '#limWeek']) { const el = $(id); if (el) el.value = ''; }
    limPaint();
    if (typeof invalidate === 'function') invalidate();
  }
});

// ------------------------------------------------------------ start
limApplyBreak();
setInterval(() => { if (!document.hidden) limApplyBreak(); }, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) limApplyBreak(); });

;
/* js/boot.js */
'use strict';
/* Bing Bong Live — interactions and startup. */

// ------------------------------------------------------------ tabs
const TABS = ['live', 'homers', 'odds', 'games', 'following', 'tools'];
function setTab(tab, { push = true } = {}) {
  if (!TABS.includes(tab)) tab = 'live';
  const changed = S.tab !== tab;
  S.tab = tab;
  if (push && location.hash !== `#${tab}`) history.replaceState(null, '', `${location.pathname}${location.search}#${tab}`);
  if (changed) window.scrollTo({ top: 0 });
  if (tab === 'following') refreshFollowing();
  if (tab === 'tools' && typeof mlbToolsHook === 'function') mlbToolsHook();
  invalidate();
}
window.addEventListener('hashchange', () => setTab(location.hash.slice(1), { push: false }));

// ------------------------------------------------------------ theme
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  if (S.theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = S.theme;
  // Safari's toolbar and the Home Screen app's status bar take this color; match the theme actually shown.
  const dark = S.theme === 'dark' || (S.theme === 'auto' && darkQuery.matches);
  $$('meta[name="theme-color"]').forEach((m) => { m.removeAttribute('media'); m.content = dark ? '#000000' : '#F4F4F6'; });
}
darkQuery.addEventListener?.('change', () => { if (S.theme === 'auto') applyTheme(); });
$('#themeBtn').addEventListener('click', () => {
  S.theme = S.theme === 'auto' ? 'dark' : S.theme === 'dark' ? 'light' : 'auto';
  store.set('theme', S.theme);
  applyTheme();
  renderTopButtons();
  toastText(S.theme === 'auto' ? 'Theme follows your device' : S.theme === 'dark' ? 'Dark mode' : 'Light mode');
});

// ------------------------------------------------------------ alerts
$('#alertBtn').addEventListener('click', async () => {
  unlockAudio();
  S.alerts = S.alerts === 'off' ? 'all' : S.alerts === 'all' ? 'follow' : 'off';
  store.set('alerts', S.alerts);
  renderTopButtons();
  if (S.alerts === 'off') { toastText('Alerts off'); return; }
  crack();
  toastText(S.alerts === 'all' ? 'Alerts on for every home run' : 'Alerts only for players and teams you follow');
  if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* ignore */ } }
});
$('#phoneBtn').addEventListener('click', openPhone);

// ------------------------------------------------------------ one click handler for the whole app
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-act],[data-follow],[data-team],[data-player],[data-open],[data-game],[data-tab],[data-seg],[data-seg-go],[data-sort],[data-kind],[data-day]');
  if (!t) return;
  const d = t.dataset;
  if (d.act) return act(d.act, t, ev);
  if (d.day) { // a day in the strip, or "See all" on a recap
    ev.preventDefault();
    if (d.day !== (S.loading || S.date)) { go(d.day); window.scrollTo({ top: 0 }); }
    if (d.to) setTab(d.to);
    return;
  }
  if (d.follow) {
    const on = toggleFollowPlayer(d.follow, d.name);
    if (t.classList.contains('fbtn')) { t.classList.toggle('on', on); t.textContent = on ? 'Following' : 'Follow'; }
    else if (t.classList.contains('btn') || t.classList.contains('lbtn')) t.textContent = `${on ? '★ Following' : '☆ Follow'}${t.classList.contains('lbtn') ? ` ${(d.name || '').split(' ').slice(-1)[0]}` : ''}`;
    toastText(on ? `Following ${d.name || 'player'}. You'll see when they're up.` : `Unfollowed ${d.name || 'player'}`);
    invalidate();
    return;
  }
  if (d.team) {
    const on = toggleFollowTeam(d.team);
    if (t.classList.contains('tm')) { t.classList.toggle('on', on); t.setAttribute('aria-pressed', String(on)); }
    else if (t.classList.contains('lbtn')) t.textContent = `${on ? '★' : '☆'} ${t.textContent.replace(/^[★☆]\s*/, '')}`;
    return;
  }
  if (d.player) { ev.preventDefault(); ev.stopPropagation(); openPlayer(d.player); return; }
  if (d.open) { ev.preventDefault(); if (t.classList.contains('toast')) t.remove(); openEvent(d.open, !!d.play); return; }
  if (d.game) { ev.preventDefault(); if (t.classList.contains('toast')) t.remove(); openGame(d.game); return; }
  if (d.tab) { ev.preventDefault(); closeSheet(); setTab(d.tab); return; }
  if (d.seg) { S.seg = d.seg; store.set('seg', S.seg); invalidate(); return; }
  if (d.segGo) { S.seg = d.segGo; store.set('seg', S.seg); setTab('homers'); return; }
  if (d.sort) { S.sort = d.sort; invalidate(); return; }
  if (d.kind) { S.kind = d.kind; invalidate(); }
});
function act(name, t, ev) {
  if (name === 'mute') {
    const v = $('#heroVideo');
    if (!v) return;
    S.muted = !v.muted;
    v.muted = S.muted;
    if (!S.muted) v.play().catch(() => {});
    t.innerHTML = S.muted ? ICON.muted : ICON.sound;
    t.setAttribute('aria-label', S.muted ? 'Unmute clip' : 'Mute clip');
    t.setAttribute('aria-pressed', String(!S.muted));
  } else if (name === 'today') go(S.today);
  else if (name === 'learn') { ev.preventDefault(); setTab('live'); requestAnimationFrame(() => $('#learn').scrollIntoView({ behavior: 'smooth', block: 'start' })); }
  else if (name === 'banner-off') { store.set('bannerDone', true); $('#banner').innerHTML = ''; }
  else if (name === 'share') shareLineup();
  else if (name === 'game-homers') { closeSheet(); S.seg = 'tonight'; S.sort = 'new'; setTab('homers'); }
  else if (name === 'import-yes' && S.importing) {
    S.follow.players = [...new Set([...S.follow.players, ...S.importing.players])];
    S.follow.teams = [...new Set([...S.follow.teams, ...S.importing.teams])];
    saveFollow();
    S.importing = null;
    clearImportParams();
    closeSheet();
    setTab('following');
    toastText('Lineup added');
  } else if (name === 'import-no') { S.importing = null; clearImportParams(); closeSheet(); }
}
document.addEventListener('keydown', (ev) => {
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('[role="button"]')) { ev.preventDefault(); ev.target.click(); }
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'dateInput' && ev.target.value) go(ev.target.value); });
// Hero layout moves the "In the air" card between phone and desktop positions.
let wasDesk = isDesk();
addEventListener('resize', () => { if (isDesk() !== wasDesk) { wasDesk = isDesk(); $('#heroSide').dataset.key = ''; $('#airSlot').dataset.key = ''; invalidate(); } });
// Relative times ("4 min ago", "updated 2s ago") keep moving.
setInterval(() => { renderPill(); if (S.tab === 'live' && homers()[0]) renderHero(); }, 1000);

// ------------------------------------------------------------ start
// Installable app (Android "Install app", iPhone Home Screen) and instant reopen. Needs https, or localhost.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
applyTheme();
S.tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'live';
const want = new URL(location.href).searchParams.get('date');
if (want && /^\d{4}-\d{2}-\d{2}$/.test(want)) { S.isToday = false; go(want); }
connect();
if (S.follow.players.length) refreshFollowing();
const imp = pendingImport();
if (imp) openImport(imp);
invalidate();

;
/* /_board/activity.js */
/* First-party activity: named board actions only, never general browser history. */
(function () {
  'use strict';
  var match = /^\/(nfl|ncaaf|mlb|nhl)\/(?:index\.html)?$/.exec(location.pathname);
  if (!match || (window.tel && window.tel.activityVersion === 1)) return;
  var sport = match[1], endpoint = '/' + sport + '/api/telemetry';
  var routes = new Set(['board', 'live', 'bets', 'tools', 'games', 'homers', 'following', 'mine', 'odds', 'edges', 'week', 'game', 'replays']);
  var actions = new Set(['APP_FOREGROUND', 'APP_BACKGROUND', 'PAGE_EXIT', 'ONLINE', 'OFFLINE']);
  var clicks = new Set(['OPEN_GAME', 'OPEN_REPLAYS', 'PLAY_REPLAY', 'REPLAY_SPEED', 'OPEN_TICKET', 'OPEN_SPORTSBOOK', 'CLOSE_DIALOG', 'CHANGE_MARKET', 'CHANGE_FILTER', 'CHANGE_WEEK', 'CHANGE_THEME', 'CHANGE_ALERTS', 'OPEN_PHONE', 'OPEN_SUPPORT', 'OPEN_RESULTS']);
  var queue = [], timer = 0, rateStart = Date.now(), count = 0, route = '', lastView = '', lastErrorAt = -Infinity;
  var visit;
  try {
    var random = new Uint32Array(3); crypto.getRandomValues(random);
    visit = 'v_' + Array.from(random, function (n) { return n.toString(36); }).join('_');
  } catch (_) { visit = 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12); }

  function currentRoute() {
    var hash = location.hash.slice(1);
    if (!hash) return sport === 'nhl' ? 'board' : 'live';
    if (routes.has(hash)) return hash;
    // Identifiers in game links never leave the page.
    if (/^game\/[a-z0-9_-]+$/i.test(hash)) return 'game';
    return '';
  }
  function context() {
    var c = { visible: document.visibilityState === 'visible' };
    function number(key, value, min, max) { if (Number.isFinite(value) && value >= min && value <= max) c[key] = value; }
    try {
      number('vw', innerWidth, 1, 16384); number('vh', innerHeight, 1, 16384);
      number('sw', screen.width, 1, 16384); number('sh', screen.height, 1, 16384);
      number('dpr', Math.round((devicePixelRatio || 1) * 100) / 100, 0.1, 10);
      number('tzo', new Date().getTimezoneOffset(), -840, 840);
      number('touch', navigator.maxTouchPoints, 0, 20);
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (typeof tz === 'string' && tz.length <= 60 && /^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(tz)) c.tz = tz;
      var langs = Array.from(navigator.languages || [navigator.language || '']).slice(0, 4)
        .filter(function (s) { return typeof s === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(s) && s.length <= 24; });
      if (langs.length) { c.locale = langs[0]; c.langs = langs.join(',').slice(0, 60); }
      c.standalone = navigator.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
    } catch (_) { /* Optional browser context must never interrupt the board. */ }
    return c;
  }
  function schedule() { if (!timer && queue.length) timer = setTimeout(flush, 4000); }
  function push(kind, data) {
    if (!route) return;
    var now = Date.now();
    if (now - rateStart >= 60000) { rateStart = now; count = 0; }
    if (count >= 120 || queue.length >= 60) return;
    count++;
    var event = { kind: kind, t: now, route: route, vid: visit };
    if (data) event.data = data;
    queue.push(event);
    if (queue.length >= 20) flush(); else schedule();
  }
  function flush(sync) {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!queue.length) return;
    var body = JSON.stringify({ events: queue.splice(0, 20) });
    try {
      if (sync === true && navigator.sendBeacon) {
        navigator.sendBeacon(endpoint, new Blob([body], { type: 'application/json' }));
      } else {
        fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body, keepalive: true, credentials: 'same-origin' })
          .catch(function () { /* Drop the batch; never retry activity. */ });
      }
    } catch (_) { /* Drop the batch. */ }
    schedule();
  }
  function view(value) {
    var next = value === undefined ? currentRoute() : value;
    if (!routes.has(next)) { if (value === undefined) route = ''; return; }
    route = next;
    if (next === lastView) return;
    lastView = next; push('page_view');
  }
  function action(name) { if (actions.has(name)) push('app_action', { action: name }); }
  function applicationError() {
    var now = Date.now();
    if (!route || now - lastErrorAt < 60000) return;
    lastErrorAt = now;
    // Presence only: never inspect messages, stacks, rejected values, or resource URLs.
    push('client_error');
  }
  function click(label) {
    if (clicks.has(label) || (typeof label === 'string' && label.startsWith('tab:') && routes.has(label.slice(4)))) push('click', { label: label });
  }
  window.tel = { activityVersion: 1, view: view, act: action, click: click, flush: flush };

  addEventListener('hashchange', function () { view(); });
  addEventListener('popstate', function () { view(); });
  addEventListener('click', function (event) {
    var el = event.target && event.target.closest && event.target.closest('button,a,[data-tab],[data-open],[data-game],[data-bet]');
    if (!el) return;
    var tab = el.getAttribute('data-tab');
    if (tab !== null) { if (routes.has(tab)) { click('tab:' + tab); view(tab); } return; }
    if (el.tagName === 'A') {
      // Native NHL tabs are local fragment links. Other link destinations are never captured.
      var href = el.getAttribute('href');
      if (href && /^#[a-z]+$/.test(href) && routes.has(href.slice(1))) { click('tab:' + href.slice(1)); view(href.slice(1)); return; }
    }
    var room = el.getAttribute('data-room-tab');
    if (room === 'replays' || room === 'overview') { click(room === 'replays' ? 'OPEN_REPLAYS' : 'OPEN_GAME'); view(room === 'replays' ? 'replays' : 'game'); return; }
    var controls = [
      ['[data-goals]', 'OPEN_REPLAYS', 'replays'], ['[data-replay]', 'PLAY_REPLAY', 'replays'],
      ['[data-game],[data-open]', 'OPEN_GAME', 'game'], ['[data-ticket],[data-bet],[data-pf-new]', 'OPEN_TICKET'],
      ['[data-bet-handoff],[data-mgmgo],[data-mgmbet]', 'OPEN_SPORTSBOOK'], ['[data-rate]', 'REPLAY_SPEED'],
      ['[data-market],[data-mkt]', 'CHANGE_MARKET'], ['[data-filter],[data-phbook]', 'CHANGE_FILTER'],
      ['[data-week]', 'CHANGE_WEEK'], ['#themeBtn', 'CHANGE_THEME'], ['#alertBtn', 'CHANGE_ALERTS'],
      ['#phoneBtn,#phoneBtn2', 'OPEN_PHONE'], ['[data-creator-open]', 'OPEN_SUPPORT'],
      ['[data-manage],[data-pf-results]', 'OPEN_RESULTS'], ['[data-close],#dlgClose', 'CLOSE_DIALOG']
    ];
    for (var i = 0; i < controls.length; i++) {
      if (el.matches(controls[i][0])) { click(controls[i][1]); if (controls[i][2]) view(controls[i][2]); return; }
    }
  }, true);
  addEventListener('visibilitychange', function () {
    action(document.visibilityState === 'visible' ? 'APP_FOREGROUND' : 'APP_BACKGROUND');
    flush(document.visibilityState !== 'visible');
  });
  addEventListener('pagehide', function () { action('PAGE_EXIT'); flush(true); });
  addEventListener('online', function () { action('ONLINE'); });
  addEventListener('offline', function () { action('OFFLINE'); });
  addEventListener('error', applicationError, true);
  addEventListener('unhandledrejection', applicationError);
  // Native dialogs emit close without a route/hash change.
  document.addEventListener('close', function (event) {
    if (event.target && ['dlg', 'game-dialog', 'ticket-dialog'].includes(event.target.id)) view();
  }, true);
  route = currentRoute();
  push('visit_open', { ctx: context() });
  view();
})();

;
/* /_board/broadcast.js */
/* THE.BOARD — broadcast layer: puts each game's real team colours onto its cards.

   Every game card on all three boards already carries its game id (data-open on NFL/NCAAF, data-game on
   MLB). This watches the page, looks each game up in the board's own state, and sets two CSS variables on
   the card: --ta (away) and --th (home). broadcast.css does the rest. Nothing about the data changes, and
   nothing is sent anywhere.

   Team colours come from ESPN for football (t.color / t.alt). MLB's feed has none, so they are listed here.
   A colour too dark to read on the navy board (the Yankees' navy, say) is lifted until it shows. */
(function () {
  'use strict';
  var MLB = { ARI: '#A71930', AZ: '#A71930', ATL: '#CE1141', BAL: '#DF4601', BOS: '#BD3039', CHC: '#0E3386', CWS: '#C4CED4', CHW: '#C4CED4',
    CIN: '#C6011F', CLE: '#E31937', COL: '#5E3FA3', DET: '#FA4616', HOU: '#EB6E1F', KC: '#004687', KCR: '#004687', LAA: '#BA0021',
    LAD: '#005A9C', MIA: '#00A3E0', MIL: '#FFC52F', MIN: '#D31145', NYM: '#FF5910', NYY: '#1C3F7A', ATH: '#EFB21E', OAK: '#EFB21E',
    PHI: '#E81828', PIT: '#FDB827', SD: '#FFC425', SDP: '#FFC425', SF: '#FD5A1E', SFG: '#FD5A1E', SEA: '#00857C', STL: '#C41E3A',
    TB: '#8FBCE6', TBR: '#8FBCE6', TEX: '#1E4FA0', TOR: '#1D5BB0', WSH: '#AB0003', WSN: '#AB0003' };

  function rgb(h) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lum(c) {
    var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function hex(c) { return '#' + c.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }
  // Lift a colour toward white just enough that it reads on the dark board. Hue is kept.
  function lift(c) {
    var out = c.slice(), i = 0;
    while (lum(out) < 0.13 && i++ < 14) out = out.map(function (v) { return v + (255 - v) * 0.12; });
    return out;
  }
  function pick(t) {
    if (!t) return null;
    var a = rgb(t.color || MLB[t.abbr]), b = rgb(t.alt);
    if (!a && !b) return null;
    // Pure black/white/grey primaries (Raiders, Nets-style) say nothing on a board; prefer a real alt colour.
    var grey = function (c) { return Math.max.apply(null, c) - Math.min.apply(null, c) < 24; };
    if (a && grey(a) && b && !grey(b)) a = b;
    return hex(lift(a || b));
  }

  function lookup(el) {
    try {
      var id = el.getAttribute('data-open');
      if (id != null && typeof gameById === 'function') return gameById(id);
      id = el.getAttribute('data-game');
      // eslint-disable-next-line no-undef
      if (id != null && typeof S !== 'undefined' && S.games && S.games.get) return S.games.get(Number(id)) || S.games.get(id);
    } catch (e) { /* a board that has not loaded yet */ }
    return null;
  }

  var SEL = '.hcard[data-open],.lc[data-open],.gm[data-open],.br[data-open],.mv[data-open],.li[data-open],'
    + '.gm[data-game],.gcard[data-game],.ab[data-game],.bt tr[data-open]';
  function paint() {
    var els = document.querySelectorAll(SEL);
    for (var i = 0; i < els.length; i++) {
      var el = els[i], g = lookup(el);
      if (!g || !g.home || !g.away) continue;
      var a = pick(g.away), h = pick(g.home);
      if (!a && !h) continue;
      var key = (a || '') + (h || '');
      if (el.getAttribute('data-tint') === key) continue;
      el.style.setProperty('--ta', a || h);
      el.style.setProperty('--th', h || a);
      el.setAttribute('data-tint', key);
    }
  }
  var queued = false;
  function soon() { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; paint(); }); }
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState !== 'loading') soon(); else document.addEventListener('DOMContentLoaded', soon);
})();

;
/* /_board/support.js */
/* Creator support stays outside live-price rendering and never interrupts a ticket. */
(function () {
  'use strict';
  const PAYMENTS = [{"label":"Venmo","handle":"@cmanlongat","url":"https://venmo.com/u/cmanlongat","image":"data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0nMS4wJyBlbmNvZGluZz0nVVRGLTgnPz4KPHN2ZyBzdHlsZT0iYmFja2dyb3VuZDp3aGl0ZSIgd2lkdGg9IjIyLjJtbSIgaGVpZ2h0PSIyMi4ybW0iIHZlcnNpb249IjEuMSIgdmlld0JveD0iMCAwIDIyLjIgMjIuMiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cGF0aCBkPSJNMi40LDIuNEgzVjNIMi40ek0zLDIuNEgzLjZWM0gzek0zLjYsMi40SDQuMlYzSDMuNnpNNC4yLDIuNEg0LjhWM0g0LjJ6TTQuOCwyLjRINS40VjNINC44ek01LjQsMi40SDZWM0g1LjR6TTYsMi40SDYuNlYzSDZ6TTksMi40SDkuNlYzSDl6TTkuNiwyLjRIMTAuMlYzSDkuNnpNMTAuMiwyLjRIMTAuOFYzSDEwLjJ6TTEwLjgsMi40SDExLjRWM0gxMC44ek0xMS40LDIuNEgxMlYzSDExLjR6TTEzLjIsMi40SDEzLjhWM0gxMy4yek0xMy44LDIuNEgxNC40VjNIMTMuOHpNMTQuNCwyLjRIMTVWM0gxNC40ek0xNS42LDIuNEgxNi4yVjNIMTUuNnpNMTYuMiwyLjRIMTYuOFYzSDE2LjJ6TTE2LjgsMi40SDE3LjRWM0gxNi44ek0xNy40LDIuNEgxOFYzSDE3LjR6TTE4LDIuNEgxOC42VjNIMTh6TTE4LjYsMi40SDE5LjJWM0gxOC42ek0xOS4yLDIuNEgxOS44VjNIMTkuMnpNMi40LDNIM1YzLjZIMi40ek02LDNINi42VjMuNkg2ek03LjgsM0g4LjRWMy42SDcuOHpNOC40LDNIOVYzLjZIOC40ek05LDNIOS42VjMuNkg5ek0xMC4yLDNIMTAuOFYzLjZIMTAuMnpNMTAuOCwzSDExLjRWMy42SDEwLjh6TTExLjQsM0gxMlYzLjZIMTEuNHpNMTIsM0gxMi42VjMuNkgxMnpNMTMuMiwzSDEzLjhWMy42SDEzLjJ6TTE0LjQsM0gxNVYzLjZIMTQuNHpNMTUuNiwzSDE2LjJWMy42SDE1LjZ6TTE5LjIsM0gxOS44VjMuNkgxOS4yek0yLjQsMy42SDNWNC4ySDIuNHpNMy42LDMuNkg0LjJWNC4ySDMuNnpNNC4yLDMuNkg0LjhWNC4ySDQuMnpNNC44LDMuNkg1LjRWNC4ySDQuOHpNNiwzLjZINi42VjQuMkg2ek03LjIsMy42SDcuOFY0LjJINy4yek04LjQsMy42SDlWNC4ySDguNHpNOSwzLjZIOS42VjQuMkg5ek05LjYsMy42SDEwLjJWNC4ySDkuNnpNMTAuMiwzLjZIMTAuOFY0LjJIMTAuMnpNMTEuNCwzLjZIMTJWNC4ySDExLjR6TTE0LjQsMy42SDE1VjQuMkgxNC40ek0xNS42LDMuNkgxNi4yVjQuMkgxNS42ek0xNi44LDMuNkgxNy40VjQuMkgxNi44ek0xNy40LDMuNkgxOFY0LjJIMTcuNHpNMTgsMy42SDE4LjZWNC4ySDE4ek0xOS4yLDMuNkgxOS44VjQuMkgxOS4yek0yLjQsNC4ySDNWNC44SDIuNHpNMy42LDQuMkg0LjJWNC44SDMuNnpNNC4yLDQuMkg0LjhWNC44SDQuMnpNNC44LDQuMkg1LjRWNC44SDQuOHpNNiw0LjJINi42VjQuOEg2ek03LjIsNC4ySDcuOFY0LjhINy4yek03LjgsNC4ySDguNFY0LjhINy44ek05LjYsNC4ySDEwLjJWNC44SDkuNnpNMTAuOCw0LjJIMTEuNFY0LjhIMTAuOHpNMTEuNCw0LjJIMTJWNC44SDExLjR6TTEyLjYsNC4ySDEzLjJWNC44SDEyLjZ6TTEzLjgsNC4ySDE0LjRWNC44SDEzLjh6TTE1LjYsNC4ySDE2LjJWNC44SDE1LjZ6TTE2LjgsNC4ySDE3LjRWNC44SDE2Ljh6TTE3LjQsNC4ySDE4VjQuOEgxNy40ek0xOCw0LjJIMTguNlY0LjhIMTh6TTE5LjIsNC4ySDE5LjhWNC44SDE5LjJ6TTIuNCw0LjhIM1Y1LjRIMi40ek0zLjYsNC44SDQuMlY1LjRIMy42ek00LjIsNC44SDQuOFY1LjRINC4yek00LjgsNC44SDUuNFY1LjRINC44ek02LDQuOEg2LjZWNS40SDZ6TTcuMiw0LjhINy44VjUuNEg3LjJ6TTcuOCw0LjhIOC40VjUuNEg3Ljh6TTExLjQsNC44SDEyVjUuNEgxMS40ek0xMiw0LjhIMTIuNlY1LjRIMTJ6TTEyLjYsNC44SDEzLjJWNS40SDEyLjZ6TTEzLjIsNC44SDEzLjhWNS40SDEzLjJ6TTEzLjgsNC44SDE0LjRWNS40SDEzLjh6TTE0LjQsNC44SDE1VjUuNEgxNC40ek0xNS42LDQuOEgxNi4yVjUuNEgxNS42ek0xNi44LDQuOEgxNy40VjUuNEgxNi44ek0xNy40LDQuOEgxOFY1LjRIMTcuNHpNMTgsNC44SDE4LjZWNS40SDE4ek0xOS4yLDQuOEgxOS44VjUuNEgxOS4yek0yLjQsNS40SDNWNkgyLjR6TTYsNS40SDYuNlY2SDZ6TTcuMiw1LjRINy44VjZINy4yek05LDUuNEg5LjZWNkg5ek05LjYsNS40SDEwLjJWNkg5LjZ6TTEyLjYsNS40SDEzLjJWNkgxMi42ek0xNC40LDUuNEgxNVY2SDE0LjR6TTE1LjYsNS40SDE2LjJWNkgxNS42ek0xOS4yLDUuNEgxOS44VjZIMTkuMnpNMi40LDZIM1Y2LjZIMi40ek0zLDZIMy42VjYuNkgzek0zLjYsNkg0LjJWNi42SDMuNnpNNC4yLDZINC44VjYuNkg0LjJ6TTQuOCw2SDUuNFY2LjZINC44ek01LjQsNkg2VjYuNkg1LjR6TTYsNkg2LjZWNi42SDZ6TTcuMiw2SDcuOFY2LjZINy4yek04LjQsNkg5VjYuNkg4LjR6TTkuNiw2SDEwLjJWNi42SDkuNnpNMTAuOCw2SDExLjRWNi42SDEwLjh6TTEyLDZIMTIuNlY2LjZIMTJ6TTEzLjIsNkgxMy44VjYuNkgxMy4yek0xNC40LDZIMTVWNi42SDE0LjR6TTE1LjYsNkgxNi4yVjYuNkgxNS42ek0xNi4yLDZIMTYuOFY2LjZIMTYuMnpNMTYuOCw2SDE3LjRWNi42SDE2Ljh6TTE3LjQsNkgxOFY2LjZIMTcuNHpNMTgsNkgxOC42VjYuNkgxOHpNMTguNiw2SDE5LjJWNi42SDE4LjZ6TTE5LjIsNkgxOS44VjYuNkgxOS4yek03LjIsNi42SDcuOFY3LjJINy4yek03LjgsNi42SDguNFY3LjJINy44ek05LDYuNkg5LjZWNy4ySDl6TTkuNiw2LjZIMTAuMlY3LjJIOS42ek0xMC44LDYuNkgxMS40VjcuMkgxMC44ek0xMiw2LjZIMTIuNlY3LjJIMTJ6TTEzLjIsNi42SDEzLjhWNy4ySDEzLjJ6TTEzLjgsNi42SDE0LjRWNy4ySDEzLjh6TTIuNCw3LjJIM1Y3LjhIMi40ek0zLjYsNy4ySDQuMlY3LjhIMy42ek00LjIsNy4ySDQuOFY3LjhINC4yek00LjgsNy4ySDUuNFY3LjhINC44ek01LjQsNy4ySDZWNy44SDUuNHpNNiw3LjJINi42VjcuOEg2ek03LjgsNy4ySDguNFY3LjhINy44ek05LjYsNy4ySDEwLjJWNy44SDkuNnpNMTIsNy4ySDEyLjZWNy44SDEyek0xMi42LDcuMkgxMy4yVjcuOEgxMi42ek0xNS42LDcuMkgxNi4yVjcuOEgxNS42ek0xNi4yLDcuMkgxNi44VjcuOEgxNi4yek0xNi44LDcuMkgxNy40VjcuOEgxNi44ek0xNy40LDcuMkgxOFY3LjhIMTcuNHpNMTgsNy4ySDE4LjZWNy44SDE4ek00LjIsNy44SDQuOFY4LjRINC4yek02LjYsNy44SDcuMlY4LjRINi42ek03LjIsNy44SDcuOFY4LjRINy4yek03LjgsNy44SDguNFY4LjRINy44ek04LjQsNy44SDlWOC40SDguNHpNOSw3LjhIOS42VjguNEg5ek0xMC4yLDcuOEgxMC44VjguNEgxMC4yek0xMC44LDcuOEgxMS40VjguNEgxMC44ek0xMS40LDcuOEgxMlY4LjRIMTEuNHpNMTIuNiw3LjhIMTMuMlY4LjRIMTIuNnpNMTMuMiw3LjhIMTMuOFY4LjRIMTMuMnpNMTMuOCw3LjhIMTQuNFY4LjRIMTMuOHpNMTQuNCw3LjhIMTVWOC40SDE0LjR6TTE1LDcuOEgxNS42VjguNEgxNXpNMTUuNiw3LjhIMTYuMlY4LjRIMTUuNnpNMTYuMiw3LjhIMTYuOFY4LjRIMTYuMnpNMTYuOCw3LjhIMTcuNFY4LjRIMTYuOHpNMTkuMiw3LjhIMTkuOFY4LjRIMTkuMnpNMyw4LjRIMy42VjlIM3pNMy42LDguNEg0LjJWOUgzLjZ6TTQuMiw4LjRINC44VjlINC4yek02LDguNEg2LjZWOUg2ek02LjYsOC40SDcuMlY5SDYuNnpNOSw4LjRIOS42VjlIOXpNMTAuMiw4LjRIMTAuOFY5SDEwLjJ6TTEwLjgsOC40SDExLjRWOUgxMC44ek0xMS40LDguNEgxMlY5SDExLjR6TTEyLDguNEgxMi42VjlIMTJ6TTE0LjQsOC40SDE1VjlIMTQuNHpNMTUuNiw4LjRIMTYuMlY5SDE1LjZ6TTE2LjIsOC40SDE2LjhWOUgxNi4yek0xNi44LDguNEgxNy40VjlIMTYuOHpNNC44LDlINS40VjkuNkg0Ljh6TTcuMiw5SDcuOFY5LjZINy4yek0xMC4yLDlIMTAuOFY5LjZIMTAuMnpNMTEuNCw5SDEyVjkuNkgxMS40ek0xMy4yLDlIMTMuOFY5LjZIMTMuMnpNMTMuOCw5SDE0LjRWOS42SDEzLjh6TTE0LjQsOUgxNVY5LjZIMTQuNHpNMTUuNiw5SDE2LjJWOS42SDE1LjZ6TTE2LjIsOUgxNi44VjkuNkgxNi4yek0xNy40LDlIMThWOS42SDE3LjR6TTE4LjYsOUgxOS4yVjkuNkgxOC42ek0yLjQsOS42SDNWMTAuMkgyLjR6TTQuMiw5LjZINC44VjEwLjJINC4yek00LjgsOS42SDUuNFYxMC4ySDQuOHpNNiw5LjZINi42VjEwLjJINnpNNy4yLDkuNkg3LjhWMTAuMkg3LjJ6TTcuOCw5LjZIOC40VjEwLjJINy44ek04LjQsOS42SDlWMTAuMkg4LjR6TTksOS42SDkuNlYxMC4ySDl6TTEwLjgsOS42SDExLjRWMTAuMkgxMC44ek0xMS40LDkuNkgxMlYxMC4ySDExLjR6TTEyLjYsOS42SDEzLjJWMTAuMkgxMi42ek0xMy44LDkuNkgxNC40VjEwLjJIMTMuOHpNMTUsOS42SDE1LjZWMTAuMkgxNXpNMTcuNCw5LjZIMThWMTAuMkgxNy40ek0xOCw5LjZIMTguNlYxMC4ySDE4ek0yLjQsMTAuMkgzVjEwLjhIMi40ek0zLDEwLjJIMy42VjEwLjhIM3pNMy42LDEwLjJINC4yVjEwLjhIMy42ek00LjIsMTAuMkg0LjhWMTAuOEg0LjJ6TTQuOCwxMC4ySDUuNFYxMC44SDQuOHpNNS40LDEwLjJINlYxMC44SDUuNHpNNi42LDEwLjJINy4yVjEwLjhINi42ek03LjIsMTAuMkg3LjhWMTAuOEg3LjJ6TTkuNiwxMC4ySDEwLjJWMTAuOEg5LjZ6TTExLjQsMTAuMkgxMlYxMC44SDExLjR6TTEyLDEwLjJIMTIuNlYxMC44SDEyek0xMi42LDEwLjJIMTMuMlYxMC44SDEyLjZ6TTEzLjIsMTAuMkgxMy44VjEwLjhIMTMuMnpNMTMuOCwxMC4ySDE0LjRWMTAuOEgxMy44ek0xNSwxMC4ySDE1LjZWMTAuOEgxNXpNMTUuNiwxMC4ySDE2LjJWMTAuOEgxNS42ek0xNi4yLDEwLjJIMTYuOFYxMC44SDE2LjJ6TTE2LjgsMTAuMkgxNy40VjEwLjhIMTYuOHpNMTkuMiwxMC4ySDE5LjhWMTAuOEgxOS4yek02LDEwLjhINi42VjExLjRINnpNNy4yLDEwLjhINy44VjExLjRINy4yek05LDEwLjhIOS42VjExLjRIOXpNMTIuNiwxMC44SDEzLjJWMTEuNEgxMi42ek0xNC40LDEwLjhIMTVWMTEuNEgxNC40ek0xNS42LDEwLjhIMTYuMlYxMS40SDE1LjZ6TTE3LjQsMTAuOEgxOFYxMS40SDE3LjR6TTE4LDEwLjhIMTguNlYxMS40SDE4ek0zLDExLjRIMy42VjEySDN6TTMuNiwxMS40SDQuMlYxMkgzLjZ6TTQuMiwxMS40SDQuOFYxMkg0LjJ6TTUuNCwxMS40SDZWMTJINS40ek03LjIsMTEuNEg3LjhWMTJINy4yek03LjgsMTEuNEg4LjRWMTJINy44ek05LjYsMTEuNEgxMC4yVjEySDkuNnpNMTAuOCwxMS40SDExLjRWMTJIMTAuOHpNMTIsMTEuNEgxMi42VjEySDEyek0xNC40LDExLjRIMTVWMTJIMTQuNHpNMTUsMTEuNEgxNS42VjEySDE1ek0xNS42LDExLjRIMTYuMlYxMkgxNS42ek0xNi4yLDExLjRIMTYuOFYxMkgxNi4yek0xOC42LDExLjRIMTkuMlYxMkgxOC42ek0zLDEySDMuNlYxMi42SDN6TTMuNiwxMkg0LjJWMTIuNkgzLjZ6TTQuMiwxMkg0LjhWMTIuNkg0LjJ6TTYsMTJINi42VjEyLjZINnpNOS42LDEySDEwLjJWMTIuNkg5LjZ6TTEyLDEySDEyLjZWMTIuNkgxMnpNMTIuNiwxMkgxMy4yVjEyLjZIMTIuNnpNMTQuNCwxMkgxNVYxMi42SDE0LjR6TTE3LjQsMTJIMThWMTIuNkgxNy40ek0xOCwxMkgxOC42VjEyLjZIMTh6TTIuNCwxMi42SDNWMTMuMkgyLjR6TTcuOCwxMi42SDguNFYxMy4ySDcuOHpNOS42LDEyLjZIMTAuMlYxMy4ySDkuNnpNMTAuMiwxMi42SDEwLjhWMTMuMkgxMC4yek0xMC44LDEyLjZIMTEuNFYxMy4ySDEwLjh6TTExLjQsMTIuNkgxMlYxMy4ySDExLjR6TTEyLjYsMTIuNkgxMy4yVjEzLjJIMTIuNnpNMTMuMiwxMi42SDEzLjhWMTMuMkgxMy4yek0xMy44LDEyLjZIMTQuNFYxMy4ySDEzLjh6TTE0LjQsMTIuNkgxNVYxMy4ySDE0LjR6TTE1LDEyLjZIMTUuNlYxMy4ySDE1ek0xNS42LDEyLjZIMTYuMlYxMy4ySDE1LjZ6TTE2LjIsMTIuNkgxNi44VjEzLjJIMTYuMnpNMTYuOCwxMi42SDE3LjRWMTMuMkgxNi44ek0xOCwxMi42SDE4LjZWMTMuMkgxOHpNMTkuMiwxMi42SDE5LjhWMTMuMkgxOS4yek0yLjQsMTMuMkgzVjEzLjhIMi40ek0zLjYsMTMuMkg0LjJWMTMuOEgzLjZ6TTQuOCwxMy4ySDUuNFYxMy44SDQuOHpNNS40LDEzLjJINlYxMy44SDUuNHpNNiwxMy4ySDYuNlYxMy44SDZ6TTcuOCwxMy4ySDguNFYxMy44SDcuOHpNOC40LDEzLjJIOVYxMy44SDguNHpNOSwxMy4ySDkuNlYxMy44SDl6TTkuNiwxMy4ySDEwLjJWMTMuOEg5LjZ6TTEwLjIsMTMuMkgxMC44VjEzLjhIMTAuMnpNMTAuOCwxMy4ySDExLjRWMTMuOEgxMC44ek0xMS40LDEzLjJIMTJWMTMuOEgxMS40ek0xMiwxMy4ySDEyLjZWMTMuOEgxMnpNMTIuNiwxMy4ySDEzLjJWMTMuOEgxMi42ek0xNC40LDEzLjJIMTVWMTMuOEgxNC40ek0xNSwxMy4ySDE1LjZWMTMuOEgxNXpNMTYuMiwxMy4ySDE2LjhWMTMuOEgxNi4yek0xNi44LDEzLjJIMTcuNFYxMy44SDE2Ljh6TTE4LDEzLjJIMTguNlYxMy44SDE4ek0yLjQsMTMuOEgzVjE0LjRIMi40ek0zLjYsMTMuOEg0LjJWMTQuNEgzLjZ6TTUuNCwxMy44SDZWMTQuNEg1LjR6TTYuNiwxMy44SDcuMlYxNC40SDYuNnpNMTAuMiwxMy44SDEwLjhWMTQuNEgxMC4yek0xMS40LDEzLjhIMTJWMTQuNEgxMS40ek0xMy4yLDEzLjhIMTMuOFYxNC40SDEzLjJ6TTEzLjgsMTMuOEgxNC40VjE0LjRIMTMuOHpNMTQuNCwxMy44SDE1VjE0LjRIMTQuNHpNMTUuNiwxMy44SDE2LjJWMTQuNEgxNS42ek0xNi4yLDEzLjhIMTYuOFYxNC40SDE2LjJ6TTE2LjgsMTMuOEgxNy40VjE0LjRIMTYuOHpNMTguNiwxMy44SDE5LjJWMTQuNEgxOC42ek0yLjQsMTQuNEgzVjE1SDIuNHpNNC4yLDE0LjRINC44VjE1SDQuMnpNNS40LDE0LjRINlYxNUg1LjR6TTYsMTQuNEg2LjZWMTVINnpNNy4yLDE0LjRINy44VjE1SDcuMnpNOC40LDE0LjRIOVYxNUg4LjR6TTksMTQuNEg5LjZWMTVIOXpNMTAuOCwxNC40SDExLjRWMTVIMTAuOHpNMTEuNCwxNC40SDEyVjE1SDExLjR6TTEyLjYsMTQuNEgxMy4yVjE1SDEyLjZ6TTEzLjgsMTQuNEgxNC40VjE1SDEzLjh6TTE0LjQsMTQuNEgxNVYxNUgxNC40ek0xNSwxNC40SDE1LjZWMTVIMTV6TTE1LjYsMTQuNEgxNi4yVjE1SDE1LjZ6TTE2LjIsMTQuNEgxNi44VjE1SDE2LjJ6TTE2LjgsMTQuNEgxNy40VjE1SDE2Ljh6TTE4LDE0LjRIMTguNlYxNUgxOHpNMTguNiwxNC40SDE5LjJWMTVIMTguNnpNMTkuMiwxNC40SDE5LjhWMTVIMTkuMnpNNy4yLDE1SDcuOFYxNS42SDcuMnpNNy44LDE1SDguNFYxNS42SDcuOHpNOSwxNUg5LjZWMTUuNkg5ek0xMS40LDE1SDEyVjE1LjZIMTEuNHpNMTIsMTVIMTIuNlYxNS42SDEyek0xMy4yLDE1SDEzLjhWMTUuNkgxMy4yek0xNC40LDE1SDE1VjE1LjZIMTQuNHpNMTYuOCwxNUgxNy40VjE1LjZIMTYuOHpNMTcuNCwxNUgxOFYxNS42SDE3LjR6TTE4LDE1SDE4LjZWMTUuNkgxOHpNMTguNiwxNUgxOS4yVjE1LjZIMTguNnpNMTkuMiwxNUgxOS44VjE1LjZIMTkuMnpNMi40LDE1LjZIM1YxNi4ySDIuNHpNMywxNS42SDMuNlYxNi4ySDN6TTMuNiwxNS42SDQuMlYxNi4ySDMuNnpNNC4yLDE1LjZINC44VjE2LjJINC4yek00LjgsMTUuNkg1LjRWMTYuMkg0Ljh6TTUuNCwxNS42SDZWMTYuMkg1LjR6TTYsMTUuNkg2LjZWMTYuMkg2ek05LDE1LjZIOS42VjE2LjJIOXpNOS42LDE1LjZIMTAuMlYxNi4ySDkuNnpNMTIuNiwxNS42SDEzLjJWMTYuMkgxMi42ek0xMy44LDE1LjZIMTQuNFYxNi4ySDEzLjh6TTE0LjQsMTUuNkgxNVYxNi4ySDE0LjR6TTE1LjYsMTUuNkgxNi4yVjE2LjJIMTUuNnpNMTYuOCwxNS42SDE3LjRWMTYuMkgxNi44ek0xNy40LDE1LjZIMThWMTYuMkgxNy40ek0xOCwxNS42SDE4LjZWMTYuMkgxOHpNMi40LDE2LjJIM1YxNi44SDIuNHpNNiwxNi4ySDYuNlYxNi44SDZ6TTcuMiwxNi4ySDcuOFYxNi44SDcuMnpNOSwxNi4ySDkuNlYxNi44SDl6TTkuNiwxNi4ySDEwLjJWMTYuOEg5LjZ6TTEwLjgsMTYuMkgxMS40VjE2LjhIMTAuOHpNMTIsMTYuMkgxMi42VjE2LjhIMTJ6TTE0LjQsMTYuMkgxNVYxNi44SDE0LjR6TTE2LjgsMTYuMkgxNy40VjE2LjhIMTYuOHpNMTguNiwxNi4ySDE5LjJWMTYuOEgxOC42ek0xOS4yLDE2LjJIMTkuOFYxNi44SDE5LjJ6TTIuNCwxNi44SDNWMTcuNEgyLjR6TTMuNiwxNi44SDQuMlYxNy40SDMuNnpNNC4yLDE2LjhINC44VjE3LjRINC4yek00LjgsMTYuOEg1LjRWMTcuNEg0Ljh6TTYsMTYuOEg2LjZWMTcuNEg2ek03LjIsMTYuOEg3LjhWMTcuNEg3LjJ6TTcuOCwxNi44SDguNFYxNy40SDcuOHpNOC40LDE2LjhIOVYxNy40SDguNHpNMTIuNiwxNi44SDEzLjJWMTcuNEgxMi42ek0xNC40LDE2LjhIMTVWMTcuNEgxNC40ek0xNSwxNi44SDE1LjZWMTcuNEgxNXpNMTUuNiwxNi44SDE2LjJWMTcuNEgxNS42ek0xNi4yLDE2LjhIMTYuOFYxNy40SDE2LjJ6TTE2LjgsMTYuOEgxNy40VjE3LjRIMTYuOHpNMTgsMTYuOEgxOC42VjE3LjRIMTh6TTE5LjIsMTYuOEgxOS44VjE3LjRIMTkuMnpNMi40LDE3LjRIM1YxOEgyLjR6TTMuNiwxNy40SDQuMlYxOEgzLjZ6TTQuMiwxNy40SDQuOFYxOEg0LjJ6TTQuOCwxNy40SDUuNFYxOEg0Ljh6TTYsMTcuNEg2LjZWMThINnpNNy4yLDE3LjRINy44VjE4SDcuMnpNOC40LDE3LjRIOVYxOEg4LjR6TTksMTcuNEg5LjZWMThIOXpNMTAuOCwxNy40SDExLjRWMThIMTAuOHpNMTEuNCwxNy40SDEyVjE4SDExLjR6TTEzLjIsMTcuNEgxMy44VjE4SDEzLjJ6TTEzLjgsMTcuNEgxNC40VjE4SDEzLjh6TTE3LjQsMTcuNEgxOFYxOEgxNy40ek0xOCwxNy40SDE4LjZWMThIMTh6TTIuNCwxOEgzVjE4LjZIMi40ek0zLjYsMThINC4yVjE4LjZIMy42ek00LjIsMThINC44VjE4LjZINC4yek00LjgsMThINS40VjE4LjZINC44ek02LDE4SDYuNlYxOC42SDZ6TTcuMiwxOEg3LjhWMTguNkg3LjJ6TTcuOCwxOEg4LjRWMTguNkg3Ljh6TTEwLjgsMThIMTEuNFYxOC42SDEwLjh6TTExLjQsMThIMTJWMTguNkgxMS40ek0xMy4yLDE4SDEzLjhWMTguNkgxMy4yek0xMy44LDE4SDE0LjRWMTguNkgxMy44ek0xNC40LDE4SDE1VjE4LjZIMTQuNHpNMTUsMThIMTUuNlYxOC42SDE1ek0xNS42LDE4SDE2LjJWMTguNkgxNS42ek0xNi4yLDE4SDE2LjhWMTguNkgxNi4yek0xNi44LDE4SDE3LjRWMTguNkgxNi44ek0xNy40LDE4SDE4VjE4LjZIMTcuNHpNMTgsMThIMTguNlYxOC42SDE4ek0xOC42LDE4SDE5LjJWMTguNkgxOC42ek0yLjQsMTguNkgzVjE5LjJIMi40ek02LDE4LjZINi42VjE5LjJINnpNNy44LDE4LjZIOC40VjE5LjJINy44ek04LjQsMTguNkg5VjE5LjJIOC40ek05LDE4LjZIOS42VjE5LjJIOXpNMTEuNCwxOC42SDEyVjE5LjJIMTEuNHpNMTIsMTguNkgxMi42VjE5LjJIMTJ6TTE0LjQsMTguNkgxNVYxOS4ySDE0LjR6TTE1LjYsMTguNkgxNi4yVjE5LjJIMTUuNnpNMTcuNCwxOC42SDE4VjE5LjJIMTcuNHpNMTguNiwxOC42SDE5LjJWMTkuMkgxOC42ek0yLjQsMTkuMkgzVjE5LjhIMi40ek0zLDE5LjJIMy42VjE5LjhIM3pNMy42LDE5LjJINC4yVjE5LjhIMy42ek00LjIsMTkuMkg0LjhWMTkuOEg0LjJ6TTQuOCwxOS4ySDUuNFYxOS44SDQuOHpNNS40LDE5LjJINlYxOS44SDUuNHpNNiwxOS4ySDYuNlYxOS44SDZ6TTcuMiwxOS4ySDcuOFYxOS44SDcuMnpNOS42LDE5LjJIMTAuMlYxOS44SDkuNnpNMTEuNCwxOS4ySDEyVjE5LjhIMTEuNHpNMTIsMTkuMkgxMi42VjE5LjhIMTJ6TTEyLjYsMTkuMkgxMy4yVjE5LjhIMTIuNnpNMTMuOCwxOS4ySDE0LjRWMTkuOEgxMy44ek0xNS42LDE5LjJIMTYuMlYxOS44SDE1LjZ6TTE2LjIsMTkuMkgxNi44VjE5LjhIMTYuMnpNMTYuOCwxOS4ySDE3LjRWMTkuOEgxNi44ek0xNy40LDE5LjJIMThWMTkuOEgxNy40ek0xOCwxOS4ySDE4LjZWMTkuOEgxOHoiIGlkPSJxci1wYXRoIiBmaWxsPSIjMDAwMDAwIiBmaWxsLW9wYWNpdHk9IjEiIGZpbGwtcnVsZT0ibm9uemVybyIgc3Ryb2tlPSJub25lIiAvPjwvc3ZnPg=="},{"label":"Cash App","handle":"$christophermanlongat","url":"https://cash.app/$christophermanlongat","image":"data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0nMS4wJyBlbmNvZGluZz0nVVRGLTgnPz4KPHN2ZyBzdHlsZT0iYmFja2dyb3VuZDp3aGl0ZSIgd2lkdGg9IjIyLjJtbSIgaGVpZ2h0PSIyMi4ybW0iIHZlcnNpb249IjEuMSIgdmlld0JveD0iMCAwIDIyLjIgMjIuMiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cGF0aCBkPSJNMi40LDIuNEgzVjNIMi40ek0zLDIuNEgzLjZWM0gzek0zLjYsMi40SDQuMlYzSDMuNnpNNC4yLDIuNEg0LjhWM0g0LjJ6TTQuOCwyLjRINS40VjNINC44ek01LjQsMi40SDZWM0g1LjR6TTYsMi40SDYuNlYzSDZ6TTguNCwyLjRIOVYzSDguNHpNOSwyLjRIOS42VjNIOXpNOS42LDIuNEgxMC4yVjNIOS42ek0xMC44LDIuNEgxMS40VjNIMTAuOHpNMTEuNCwyLjRIMTJWM0gxMS40ek0xMy44LDIuNEgxNC40VjNIMTMuOHpNMTUuNiwyLjRIMTYuMlYzSDE1LjZ6TTE2LjIsMi40SDE2LjhWM0gxNi4yek0xNi44LDIuNEgxNy40VjNIMTYuOHpNMTcuNCwyLjRIMThWM0gxNy40ek0xOCwyLjRIMTguNlYzSDE4ek0xOC42LDIuNEgxOS4yVjNIMTguNnpNMTkuMiwyLjRIMTkuOFYzSDE5LjJ6TTIuNCwzSDNWMy42SDIuNHpNNiwzSDYuNlYzLjZINnpNNy4yLDNINy44VjMuNkg3LjJ6TTcuOCwzSDguNFYzLjZINy44ek05LjYsM0gxMC4yVjMuNkg5LjZ6TTEwLjIsM0gxMC44VjMuNkgxMC4yek0xMS40LDNIMTJWMy42SDExLjR6TTEyLDNIMTIuNlYzLjZIMTJ6TTEzLjgsM0gxNC40VjMuNkgxMy44ek0xNC40LDNIMTVWMy42SDE0LjR6TTE1LjYsM0gxNi4yVjMuNkgxNS42ek0xOS4yLDNIMTkuOFYzLjZIMTkuMnpNMi40LDMuNkgzVjQuMkgyLjR6TTMuNiwzLjZINC4yVjQuMkgzLjZ6TTQuMiwzLjZINC44VjQuMkg0LjJ6TTQuOCwzLjZINS40VjQuMkg0Ljh6TTYsMy42SDYuNlY0LjJINnpNNy44LDMuNkg4LjRWNC4ySDcuOHpNMTEuNCwzLjZIMTJWNC4ySDExLjR6TTE0LjQsMy42SDE1VjQuMkgxNC40ek0xNS42LDMuNkgxNi4yVjQuMkgxNS42ek0xNi44LDMuNkgxNy40VjQuMkgxNi44ek0xNy40LDMuNkgxOFY0LjJIMTcuNHpNMTgsMy42SDE4LjZWNC4ySDE4ek0xOS4yLDMuNkgxOS44VjQuMkgxOS4yek0yLjQsNC4ySDNWNC44SDIuNHpNMy42LDQuMkg0LjJWNC44SDMuNnpNNC4yLDQuMkg0LjhWNC44SDQuMnpNNC44LDQuMkg1LjRWNC44SDQuOHpNNiw0LjJINi42VjQuOEg2ek05LjYsNC4ySDEwLjJWNC44SDkuNnpNMTAuOCw0LjJIMTEuNFY0LjhIMTAuOHpNMTEuNCw0LjJIMTJWNC44SDExLjR6TTEzLjIsNC4ySDEzLjhWNC44SDEzLjJ6TTE1LjYsNC4ySDE2LjJWNC44SDE1LjZ6TTE2LjgsNC4ySDE3LjRWNC44SDE2Ljh6TTE3LjQsNC4ySDE4VjQuOEgxNy40ek0xOCw0LjJIMTguNlY0LjhIMTh6TTE5LjIsNC4ySDE5LjhWNC44SDE5LjJ6TTIuNCw0LjhIM1Y1LjRIMi40ek0zLjYsNC44SDQuMlY1LjRIMy42ek00LjIsNC44SDQuOFY1LjRINC4yek00LjgsNC44SDUuNFY1LjRINC44ek02LDQuOEg2LjZWNS40SDZ6TTcuMiw0LjhINy44VjUuNEg3LjJ6TTcuOCw0LjhIOC40VjUuNEg3Ljh6TTExLjQsNC44SDEyVjUuNEgxMS40ek0xMy44LDQuOEgxNC40VjUuNEgxMy44ek0xNS42LDQuOEgxNi4yVjUuNEgxNS42ek0xNi44LDQuOEgxNy40VjUuNEgxNi44ek0xNy40LDQuOEgxOFY1LjRIMTcuNHpNMTgsNC44SDE4LjZWNS40SDE4ek0xOS4yLDQuOEgxOS44VjUuNEgxOS4yek0yLjQsNS40SDNWNkgyLjR6TTYsNS40SDYuNlY2SDZ6TTguNCw1LjRIOVY2SDguNHpNMTAuMiw1LjRIMTAuOFY2SDEwLjJ6TTEwLjgsNS40SDExLjRWNkgxMC44ek0xMS40LDUuNEgxMlY2SDExLjR6TTEyLjYsNS40SDEzLjJWNkgxMi42ek0xMy4yLDUuNEgxMy44VjZIMTMuMnpNMTMuOCw1LjRIMTQuNFY2SDEzLjh6TTE1LjYsNS40SDE2LjJWNkgxNS42ek0xOS4yLDUuNEgxOS44VjZIMTkuMnpNMi40LDZIM1Y2LjZIMi40ek0zLDZIMy42VjYuNkgzek0zLjYsNkg0LjJWNi42SDMuNnpNNC4yLDZINC44VjYuNkg0LjJ6TTQuOCw2SDUuNFY2LjZINC44ek01LjQsNkg2VjYuNkg1LjR6TTYsNkg2LjZWNi42SDZ6TTcuMiw2SDcuOFY2LjZINy4yek04LjQsNkg5VjYuNkg4LjR6TTkuNiw2SDEwLjJWNi42SDkuNnpNMTAuOCw2SDExLjRWNi42SDEwLjh6TTEyLDZIMTIuNlY2LjZIMTJ6TTEzLjIsNkgxMy44VjYuNkgxMy4yek0xNC40LDZIMTVWNi42SDE0LjR6TTE1LjYsNkgxNi4yVjYuNkgxNS42ek0xNi4yLDZIMTYuOFY2LjZIMTYuMnpNMTYuOCw2SDE3LjRWNi42SDE2Ljh6TTE3LjQsNkgxOFY2LjZIMTcuNHpNMTgsNkgxOC42VjYuNkgxOHpNMTguNiw2SDE5LjJWNi42SDE4LjZ6TTE5LjIsNkgxOS44VjYuNkgxOS4yek03LjgsNi42SDguNFY3LjJINy44ek04LjQsNi42SDlWNy4ySDguNHpNOSw2LjZIOS42VjcuMkg5ek0xMC4yLDYuNkgxMC44VjcuMkgxMC4yek0xMiw2LjZIMTIuNlY3LjJIMTJ6TTEyLjYsNi42SDEzLjJWNy4ySDEyLjZ6TTIuNCw3LjJIM1Y3LjhIMi40ek0zLjYsNy4ySDQuMlY3LjhIMy42ek00LjgsNy4ySDUuNFY3LjhINC44ek02LDcuMkg2LjZWNy44SDZ6TTcuOCw3LjJIOC40VjcuOEg3Ljh6TTEwLjgsNy4ySDExLjRWNy44SDEwLjh6TTExLjQsNy4ySDEyVjcuOEgxMS40ek0xMiw3LjJIMTIuNlY3LjhIMTJ6TTEyLjYsNy4ySDEzLjJWNy44SDEyLjZ6TTE2LjgsNy4ySDE3LjRWNy44SDE2Ljh6TTE4LjYsNy4ySDE5LjJWNy44SDE4LjZ6TTIuNCw3LjhIM1Y4LjRIMi40ek0zLDcuOEgzLjZWOC40SDN6TTMuNiw3LjhINC4yVjguNEgzLjZ6TTQuOCw3LjhINS40VjguNEg0Ljh6TTYuNiw3LjhINy4yVjguNEg2LjZ6TTkuNiw3LjhIMTAuMlY4LjRIOS42ek0xMiw3LjhIMTIuNlY4LjRIMTJ6TTE0LjQsNy44SDE1VjguNEgxNC40ek0xNSw3LjhIMTUuNlY4LjRIMTV6TTE1LjYsNy44SDE2LjJWOC40SDE1LjZ6TTE2LjIsNy44SDE2LjhWOC40SDE2LjJ6TTE3LjQsNy44SDE4VjguNEgxNy40ek0xOS4yLDcuOEgxOS44VjguNEgxOS4yek0yLjQsOC40SDNWOUgyLjR6TTMsOC40SDMuNlY5SDN6TTMuNiw4LjRINC4yVjlIMy42ek01LjQsOC40SDZWOUg1LjR6TTYsOC40SDYuNlY5SDZ6TTYuNiw4LjRINy4yVjlINi42ek03LjIsOC40SDcuOFY5SDcuMnpNOC40LDguNEg5VjlIOC40ek05LDguNEg5LjZWOUg5ek05LjYsOC40SDEwLjJWOUg5LjZ6TTEwLjIsOC40SDEwLjhWOUgxMC4yek0xMi42LDguNEgxMy4yVjlIMTIuNnpNMTQuNCw4LjRIMTVWOUgxNC40ek0xNSw4LjRIMTUuNlY5SDE1ek0xNi44LDguNEgxNy40VjlIMTYuOHpNMTgsOC40SDE4LjZWOUgxOHpNMTguNiw4LjRIMTkuMlY5SDE4LjZ6TTE5LjIsOC40SDE5LjhWOUgxOS4yek0yLjQsOUgzVjkuNkgyLjR6TTMuNiw5SDQuMlY5LjZIMy42ek00LjgsOUg1LjRWOS42SDQuOHpNNi42LDlINy4yVjkuNkg2LjZ6TTcuOCw5SDguNFY5LjZINy44ek05LDlIOS42VjkuNkg5ek05LjYsOUgxMC4yVjkuNkg5LjZ6TTEyLDlIMTIuNlY5LjZIMTJ6TTEyLjYsOUgxMy4yVjkuNkgxMi42ek0xMy4yLDlIMTMuOFY5LjZIMTMuMnpNMTMuOCw5SDE0LjRWOS42SDEzLjh6TTE1LDlIMTUuNlY5LjZIMTV6TTE1LjYsOUgxNi4yVjkuNkgxNS42ek0xNi4yLDlIMTYuOFY5LjZIMTYuMnpNMTYuOCw5SDE3LjRWOS42SDE2Ljh6TTE4LjYsOUgxOS4yVjkuNkgxOC42ek01LjQsOS42SDZWMTAuMkg1LjR6TTYsOS42SDYuNlYxMC4ySDZ6TTYuNiw5LjZINy4yVjEwLjJINi42ek03LjIsOS42SDcuOFYxMC4ySDcuMnpNNy44LDkuNkg4LjRWMTAuMkg3Ljh6TTguNCw5LjZIOVYxMC4ySDguNHpNOS42LDkuNkgxMC4yVjEwLjJIOS42ek0xMS40LDkuNkgxMlYxMC4ySDExLjR6TTEyLDkuNkgxMi42VjEwLjJIMTJ6TTEyLjYsOS42SDEzLjJWMTAuMkgxMi42ek0xMy44LDkuNkgxNC40VjEwLjJIMTMuOHpNMTQuNCw5LjZIMTVWMTAuMkgxNC40ek0xNSw5LjZIMTUuNlYxMC4ySDE1ek0xNS42LDkuNkgxNi4yVjEwLjJIMTUuNnpNMTcuNCw5LjZIMThWMTAuMkgxNy40ek0xOC42LDkuNkgxOS4yVjEwLjJIMTguNnpNMTkuMiw5LjZIMTkuOFYxMC4ySDE5LjJ6TTIuNCwxMC4ySDNWMTAuOEgyLjR6TTQuMiwxMC4ySDQuOFYxMC44SDQuMnpNNS40LDEwLjJINlYxMC44SDUuNHpNNy4yLDEwLjJINy44VjEwLjhINy4yek03LjgsMTAuMkg4LjRWMTAuOEg3Ljh6TTEwLjIsMTAuMkgxMC44VjEwLjhIMTAuMnpNMTIsMTAuMkgxMi42VjEwLjhIMTJ6TTEyLjYsMTAuMkgxMy4yVjEwLjhIMTIuNnpNMTMuMiwxMC4ySDEzLjhWMTAuOEgxMy4yek0xNC40LDEwLjJIMTVWMTAuOEgxNC40ek0xNSwxMC4ySDE1LjZWMTAuOEgxNXpNMTUuNiwxMC4ySDE2LjJWMTAuOEgxNS42ek0xNy40LDEwLjJIMThWMTAuOEgxNy40ek0xOS4yLDEwLjJIMTkuOFYxMC44SDE5LjJ6TTMuNiwxMC44SDQuMlYxMS40SDMuNnpNNC4yLDEwLjhINC44VjExLjRINC4yek00LjgsMTAuOEg1LjRWMTEuNEg0Ljh6TTYsMTAuOEg2LjZWMTEuNEg2ek03LjIsMTAuOEg3LjhWMTEuNEg3LjJ6TTcuOCwxMC44SDguNFYxMS40SDcuOHpNMTAuOCwxMC44SDExLjRWMTEuNEgxMC44ek0xMiwxMC44SDEyLjZWMTEuNEgxMnpNMTMuMiwxMC44SDEzLjhWMTEuNEgxMy4yek0xNS42LDEwLjhIMTYuMlYxMS40SDE1LjZ6TTE2LjIsMTAuOEgxNi44VjExLjRIMTYuMnpNMTcuNCwxMC44SDE4VjExLjRIMTcuNHpNMTguNiwxMC44SDE5LjJWMTEuNEgxOC42ek0xOS4yLDEwLjhIMTkuOFYxMS40SDE5LjJ6TTMsMTEuNEgzLjZWMTJIM3pNNC44LDExLjRINS40VjEySDQuOHpNNS40LDExLjRINlYxMkg1LjR6TTcuMiwxMS40SDcuOFYxMkg3LjJ6TTguNCwxMS40SDlWMTJIOC40ek05LDExLjRIOS42VjEySDl6TTEwLjIsMTEuNEgxMC44VjEySDEwLjJ6TTEwLjgsMTEuNEgxMS40VjEySDEwLjh6TTExLjQsMTEuNEgxMlYxMkgxMS40ek0xMiwxMS40SDEyLjZWMTJIMTJ6TTEyLjYsMTEuNEgxMy4yVjEySDEyLjZ6TTE2LjIsMTEuNEgxNi44VjEySDE2LjJ6TTE3LjQsMTEuNEgxOFYxMkgxNy40ek0xOC42LDExLjRIMTkuMlYxMkgxOC42ek0yLjQsMTJIM1YxMi42SDIuNHpNNC44LDEySDUuNFYxMi42SDQuOHpNNS40LDEySDZWMTIuNkg1LjR6TTYsMTJINi42VjEyLjZINnpNNi42LDEySDcuMlYxMi42SDYuNnpNNy4yLDEySDcuOFYxMi42SDcuMnpNOC40LDEySDlWMTIuNkg4LjR6TTksMTJIOS42VjEyLjZIOXpNMTAuOCwxMkgxMS40VjEyLjZIMTAuOHpNMTEuNCwxMkgxMlYxMi42SDExLjR6TTEyLDEySDEyLjZWMTIuNkgxMnpNMTIuNiwxMkgxMy4yVjEyLjZIMTIuNnpNMTQuNCwxMkgxNVYxMi42SDE0LjR6TTE1LDEySDE1LjZWMTIuNkgxNXpNMTUuNiwxMkgxNi4yVjEyLjZIMTUuNnpNMTYuMiwxMkgxNi44VjEyLjZIMTYuMnpNMTcuNCwxMkgxOFYxMi42SDE3LjR6TTE4LjYsMTJIMTkuMlYxMi42SDE4LjZ6TTE5LjIsMTJIMTkuOFYxMi42SDE5LjJ6TTMsMTIuNkgzLjZWMTMuMkgzek0zLjYsMTIuNkg0LjJWMTMuMkgzLjZ6TTQuMiwxMi42SDQuOFYxMy4ySDQuMnpNNC44LDEyLjZINS40VjEzLjJINC44ek01LjQsMTIuNkg2VjEzLjJINS40ek02LjYsMTIuNkg3LjJWMTMuMkg2LjZ6TTksMTIuNkg5LjZWMTMuMkg5ek05LjYsMTIuNkgxMC4yVjEzLjJIOS42ek0xMC44LDEyLjZIMTEuNFYxMy4ySDEwLjh6TTEyLDEyLjZIMTIuNlYxMy4ySDEyek0xNC40LDEyLjZIMTVWMTMuMkgxNC40ek0xNS42LDEyLjZIMTYuMlYxMy4ySDE1LjZ6TTE3LjQsMTIuNkgxOFYxMy4ySDE3LjR6TTE4LDEyLjZIMTguNlYxMy4ySDE4ek0xOS4yLDEyLjZIMTkuOFYxMy4ySDE5LjJ6TTIuNCwxMy4ySDNWMTMuOEgyLjR6TTMuNiwxMy4ySDQuMlYxMy44SDMuNnpNNS40LDEzLjJINlYxMy44SDUuNHpNNiwxMy4ySDYuNlYxMy44SDZ6TTYuNiwxMy4ySDcuMlYxMy44SDYuNnpNOC40LDEzLjJIOVYxMy44SDguNHpNMTAuMiwxMy4ySDEwLjhWMTMuOEgxMC4yek0xMiwxMy4ySDEyLjZWMTMuOEgxMnpNMTMuMiwxMy4ySDEzLjhWMTMuOEgxMy4yek0xNC40LDEzLjJIMTVWMTMuOEgxNC40ek0xNS42LDEzLjJIMTYuMlYxMy44SDE1LjZ6TTE2LjIsMTMuMkgxNi44VjEzLjhIMTYuMnpNMTYuOCwxMy4ySDE3LjRWMTMuOEgxNi44ek0xOC42LDEzLjJIMTkuMlYxMy44SDE4LjZ6TTE5LjIsMTMuMkgxOS44VjEzLjhIMTkuMnpNMywxMy44SDMuNlYxNC40SDN6TTMuNiwxMy44SDQuMlYxNC40SDMuNnpNNC4yLDEzLjhINC44VjE0LjRINC4yek00LjgsMTMuOEg1LjRWMTQuNEg0Ljh6TTcuMiwxMy44SDcuOFYxNC40SDcuMnpNOSwxMy44SDkuNlYxNC40SDl6TTEyLDEzLjhIMTIuNlYxNC40SDEyek0xMi42LDEzLjhIMTMuMlYxNC40SDEyLjZ6TTEzLjgsMTMuOEgxNC40VjE0LjRIMTMuOHpNMTQuNCwxMy44SDE1VjE0LjRIMTQuNHpNMTUsMTMuOEgxNS42VjE0LjRIMTV6TTE2LjIsMTMuOEgxNi44VjE0LjRIMTYuMnpNMTcuNCwxMy44SDE4VjE0LjRIMTcuNHpNMTguNiwxMy44SDE5LjJWMTQuNEgxOC42ek0yLjQsMTQuNEgzVjE1SDIuNHpNNC44LDE0LjRINS40VjE1SDQuOHpNNS40LDE0LjRINlYxNUg1LjR6TTYsMTQuNEg2LjZWMTVINnpNNi42LDE0LjRINy4yVjE1SDYuNnpNOSwxNC40SDkuNlYxNUg5ek05LjYsMTQuNEgxMC4yVjE1SDkuNnpNMTEuNCwxNC40SDEyVjE1SDExLjR6TTEyLDE0LjRIMTIuNlYxNUgxMnpNMTIuNiwxNC40SDEzLjJWMTVIMTIuNnpNMTQuNCwxNC40SDE1VjE1SDE0LjR6TTE1LDE0LjRIMTUuNlYxNUgxNXpNMTUuNiwxNC40SDE2LjJWMTVIMTUuNnpNMTYuMiwxNC40SDE2LjhWMTVIMTYuMnpNMTYuOCwxNC40SDE3LjRWMTVIMTYuOHpNNy4yLDE1SDcuOFYxNS42SDcuMnpNOSwxNUg5LjZWMTUuNkg5ek0xMC4yLDE1SDEwLjhWMTUuNkgxMC4yek0xMiwxNUgxMi42VjE1LjZIMTJ6TTEyLjYsMTVIMTMuMlYxNS42SDEyLjZ6TTEzLjgsMTVIMTQuNFYxNS42SDEzLjh6TTE0LjQsMTVIMTVWMTUuNkgxNC40ek0xNi44LDE1SDE3LjRWMTUuNkgxNi44ek0xOCwxNUgxOC42VjE1LjZIMTh6TTE4LjYsMTVIMTkuMlYxNS42SDE4LjZ6TTE5LjIsMTVIMTkuOFYxNS42SDE5LjJ6TTIuNCwxNS42SDNWMTYuMkgyLjR6TTMsMTUuNkgzLjZWMTYuMkgzek0zLjYsMTUuNkg0LjJWMTYuMkgzLjZ6TTQuMiwxNS42SDQuOFYxNi4ySDQuMnpNNC44LDE1LjZINS40VjE2LjJINC44ek01LjQsMTUuNkg2VjE2LjJINS40ek02LDE1LjZINi42VjE2LjJINnpNNy44LDE1LjZIOC40VjE2LjJINy44ek05LDE1LjZIOS42VjE2LjJIOXpNOS42LDE1LjZIMTAuMlYxNi4ySDkuNnpNMTAuOCwxNS42SDExLjRWMTYuMkgxMC44ek0xMy44LDE1LjZIMTQuNFYxNi4ySDEzLjh6TTE0LjQsMTUuNkgxNVYxNi4ySDE0LjR6TTE1LjYsMTUuNkgxNi4yVjE2LjJIMTUuNnpNMTYuOCwxNS42SDE3LjRWMTYuMkgxNi44ek0xNy40LDE1LjZIMThWMTYuMkgxNy40ek0xOC42LDE1LjZIMTkuMlYxNi4ySDE4LjZ6TTE5LjIsMTUuNkgxOS44VjE2LjJIMTkuMnpNMi40LDE2LjJIM1YxNi44SDIuNHpNNiwxNi4ySDYuNlYxNi44SDZ6TTguNCwxNi4ySDlWMTYuOEg4LjR6TTksMTYuMkg5LjZWMTYuOEg5ek0xMC4yLDE2LjJIMTAuOFYxNi44SDEwLjJ6TTEwLjgsMTYuMkgxMS40VjE2LjhIMTAuOHpNMTEuNCwxNi4ySDEyVjE2LjhIMTEuNHpNMTIuNiwxNi4ySDEzLjJWMTYuOEgxMi42ek0xMy4yLDE2LjJIMTMuOFYxNi44SDEzLjJ6TTEzLjgsMTYuMkgxNC40VjE2LjhIMTMuOHpNMTQuNCwxNi4ySDE1VjE2LjhIMTQuNHpNMTYuOCwxNi4ySDE3LjRWMTYuOEgxNi44ek0xNy40LDE2LjJIMThWMTYuOEgxNy40ek0xOC42LDE2LjJIMTkuMlYxNi44SDE4LjZ6TTE5LjIsMTYuMkgxOS44VjE2LjhIMTkuMnpNMi40LDE2LjhIM1YxNy40SDIuNHpNMy42LDE2LjhINC4yVjE3LjRIMy42ek00LjIsMTYuOEg0LjhWMTcuNEg0LjJ6TTQuOCwxNi44SDUuNFYxNy40SDQuOHpNNiwxNi44SDYuNlYxNy40SDZ6TTcuMiwxNi44SDcuOFYxNy40SDcuMnpNNy44LDE2LjhIOC40VjE3LjRINy44ek05LDE2LjhIOS42VjE3LjRIOXpNMTAuOCwxNi44SDExLjRWMTcuNEgxMC44ek0xMiwxNi44SDEyLjZWMTcuNEgxMnpNMTIuNiwxNi44SDEzLjJWMTcuNEgxMi42ek0xNC40LDE2LjhIMTVWMTcuNEgxNC40ek0xNSwxNi44SDE1LjZWMTcuNEgxNXpNMTUuNiwxNi44SDE2LjJWMTcuNEgxNS42ek0xNi4yLDE2LjhIMTYuOFYxNy40SDE2LjJ6TTE2LjgsMTYuOEgxNy40VjE3LjRIMTYuOHpNMTguNiwxNi44SDE5LjJWMTcuNEgxOC42ek0xOS4yLDE2LjhIMTkuOFYxNy40SDE5LjJ6TTIuNCwxNy40SDNWMThIMi40ek0zLjYsMTcuNEg0LjJWMThIMy42ek00LjIsMTcuNEg0LjhWMThINC4yek00LjgsMTcuNEg1LjRWMThINC44ek02LDE3LjRINi42VjE4SDZ6TTguNCwxNy40SDlWMThIOC40ek0xMC4yLDE3LjRIMTAuOFYxOEgxMC4yek0xMC44LDE3LjRIMTEuNFYxOEgxMC44ek0xMiwxNy40SDEyLjZWMThIMTJ6TTEyLjYsMTcuNEgxMy4yVjE4SDEyLjZ6TTEzLjIsMTcuNEgxMy44VjE4SDEzLjJ6TTE0LjQsMTcuNEgxNVYxOEgxNC40ek0xNi4yLDE3LjRIMTYuOFYxOEgxNi4yek0xNi44LDE3LjRIMTcuNFYxOEgxNi44ek0xOCwxNy40SDE4LjZWMThIMTh6TTE4LjYsMTcuNEgxOS4yVjE4SDE4LjZ6TTE5LjIsMTcuNEgxOS44VjE4SDE5LjJ6TTIuNCwxOEgzVjE4LjZIMi40ek0zLjYsMThINC4yVjE4LjZIMy42ek00LjIsMThINC44VjE4LjZINC4yek00LjgsMThINS40VjE4LjZINC44ek02LDE4SDYuNlYxOC42SDZ6TTcuMiwxOEg3LjhWMTguNkg3LjJ6TTguNCwxOEg5VjE4LjZIOC40ek05LDE4SDkuNlYxOC42SDl6TTkuNiwxOEgxMC4yVjE4LjZIOS42ek0xMC4yLDE4SDEwLjhWMTguNkgxMC4yek0xMC44LDE4SDExLjRWMTguNkgxMC44ek0xMi42LDE4SDEzLjJWMTguNkgxMi42ek0xMy4yLDE4SDEzLjhWMTguNkgxMy4yek0xMy44LDE4SDE0LjRWMTguNkgxMy44ek0xNSwxOEgxNS42VjE4LjZIMTV6TTE2LjIsMThIMTYuOFYxOC42SDE2LjJ6TTE2LjgsMThIMTcuNFYxOC42SDE2Ljh6TTE3LjQsMThIMThWMTguNkgxNy40ek0xOS4yLDE4SDE5LjhWMTguNkgxOS4yek0yLjQsMTguNkgzVjE5LjJIMi40ek02LDE4LjZINi42VjE5LjJINnpNOC40LDE4LjZIOVYxOS4ySDguNHpNOS42LDE4LjZIMTAuMlYxOS4ySDkuNnpNMTAuMiwxOC42SDEwLjhWMTkuMkgxMC4yek0xMC44LDE4LjZIMTEuNFYxOS4ySDEwLjh6TTExLjQsMTguNkgxMlYxOS4ySDExLjR6TTEyLDE4LjZIMTIuNlYxOS4ySDEyek0xMi42LDE4LjZIMTMuMlYxOS4ySDEyLjZ6TTEzLjgsMTguNkgxNC40VjE5LjJIMTMuOHpNMTQuNCwxOC42SDE1VjE5LjJIMTQuNHpNMTUsMTguNkgxNS42VjE5LjJIMTV6TTE2LjgsMTguNkgxNy40VjE5LjJIMTYuOHpNMTguNiwxOC42SDE5LjJWMTkuMkgxOC42ek0yLjQsMTkuMkgzVjE5LjhIMi40ek0zLDE5LjJIMy42VjE5LjhIM3pNMy42LDE5LjJINC4yVjE5LjhIMy42ek00LjIsMTkuMkg0LjhWMTkuOEg0LjJ6TTQuOCwxOS4ySDUuNFYxOS44SDQuOHpNNS40LDE5LjJINlYxOS44SDUuNHpNNiwxOS4ySDYuNlYxOS44SDZ6TTcuMiwxOS4ySDcuOFYxOS44SDcuMnpNOSwxOS4ySDkuNlYxOS44SDl6TTEwLjgsMTkuMkgxMS40VjE5LjhIMTAuOHpNMTEuNCwxOS4ySDEyVjE5LjhIMTEuNHpNMTIsMTkuMkgxMi42VjE5LjhIMTJ6TTEyLjYsMTkuMkgxMy4yVjE5LjhIMTIuNnpNMTQuNCwxOS4ySDE1VjE5LjhIMTQuNHpNMTUuNiwxOS4ySDE2LjJWMTkuOEgxNS42ek0xNi44LDE5LjJIMTcuNFYxOS44SDE2Ljh6TTE4LjYsMTkuMkgxOS4yVjE5LjhIMTguNnpNMTkuMiwxOS4ySDE5LjhWMTkuOEgxOS4yeiIgaWQ9InFyLXBhdGgiIGZpbGw9IiMwMDAwMDAiIGZpbGwtb3BhY2l0eT0iMSIgZmlsbC1ydWxlPSJub256ZXJvIiBzdHJva2U9Im5vbmUiIC8+PC9zdmc+"}];
  const heart = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.2 5.3a5 5 0 0 0-7.1 0L12 6.4l-1.1-1.1a5 5 0 0 0-7.1 7.1L12 20.5l8.2-8.1a5 5 0 0 0 0-7.1Z"/></svg>';
  function links() {
    return PAYMENTS.map(p => '<a class="creator-pay creator-pay-' + (p.label === 'Venmo' ? 'venmo' : 'cash') + '" href="' + p.url + '" target="_blank" rel="noopener noreferrer" aria-label="Support Christopher on ' + p.label + ', ' + p.handle + ' (opens a new tab)">' + p.label + '<span aria-hidden="true">↗</span></a>').join('');
  }
  function mount() {
    const app = document.getElementById('app');
    if (!app || document.getElementById('creator-support-rail')) return;
    const rail = document.createElement('aside');
    rail.id = 'creator-support-rail';
    rail.className = 'creator-rail';
    rail.setAttribute('aria-label', 'Support the creator');
    rail.innerHTML = '<span>Independent models. <b>Built by Christopher.</b></span><button type="button" data-creator-open>' + heart + '<span>Support the creator</span><span aria-hidden="true">↗</span></button>';
    app.prepend(rail);

    // Static view containers survive live data updates. No polling or mutation observer needed.
    const board = document.querySelector('#view-board, #view-games, #board-view');
    const tools = document.getElementById('view-tools');
    for (const [host, isTools] of [[board, false], [tools, true]]) {
      if (!host) continue;
      const card = document.createElement('aside');
      card.className = 'creator-card';
      card.setAttribute('aria-label', 'Support Christopher’s models');
      card.innerHTML = '<div class="creator-card-copy"><p class="creator-eyebrow">THE PERSON BEHIND THE BOARD</p><h2>' + (isTools ? 'Hand-built models. Hours of work.' : 'Help build what comes next.') + '</h2><p>I built these models by hand. Your support helps cover live data and the work behind every improvement.</p><span class="creator-signature">Christopher <span>· Creator, THE.BOARD</span></span></div><div class="creator-card-actions">' + links() + '<button type="button" class="creator-qr-button" data-creator-open>Show QR codes <span aria-hidden="true">↗</span></button></div>';
      host.appendChild(card);
    }

    let dialog;
    function open() {
      if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'creator-support-dialog';
        dialog.setAttribute('aria-labelledby', 'creator-support-title');
        dialog.innerHTML = '<div class="creator-dialog-head"><span class="creator-eyebrow">CREATOR SUPPORTED</span><button type="button" class="creator-close" aria-label="Close support" autofocus>×</button></div><div class="creator-dialog-copy"><h2 id="creator-support-title">Back the work.<br><span>Build the next chapter.</span></h2><p>I’m Christopher. I built these models by hand, and I’m continuing to improve THE.BOARD. Your support helps fund the data and the time it takes.</p></div><div class="creator-codes">' + PAYMENTS.map(p => '<a class="creator-code" href="' + p.url + '" target="_blank" rel="noopener noreferrer" aria-label="Support Christopher on ' + p.label + ', ' + p.handle + ' (opens a new tab)"><div class="creator-code-label"><strong>' + p.label + '</strong><span aria-hidden="true">↗</span></div><img src="' + p.image + '" width="168" height="168" alt="Scan to support ' + p.handle + ' on ' + p.label + '"><span class="creator-handle">' + p.handle + '</span></a>').join('') + '</div><p class="creator-dialog-foot">On your phone? Tap a card. On desktop? Scan a code.</p>';
        document.body.appendChild(dialog);
        dialog.querySelector('.creator-close').addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => {
          if (event.target !== dialog) return;
          const box = dialog.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
        });
      }
      if (!dialog.open) dialog.showModal();
    }
    document.addEventListener('click', event => {
      if (event.target.closest('[data-creator-open]')) open();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();

;
/* /_board/feeds.js */
/* Shared feed monitor. Delivery timings never stand in for sportsbook quote age. */
(function () {
  'use strict';
  function mount() {
    const bar = document.getElementById('xsport');
    if (!bar || document.getElementById('feed-monitor')) return;
    const sport = location.pathname.split('/')[1];
    if (!['nfl','ncaaf','mlb','nhl'].includes(sport)) return;
    const root = document.createElement('details');root.id='feed-monitor';root.className='feed-monitor';
    root.innerHTML='<summary aria-label="Market feed status"><span class="feed-dot"></span><span class="feed-summary">Connecting</span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></summary>'
      +'<section class="feed-panel" aria-label="Market connection"><div class="feed-panel-heading"><span class="feed-eyebrow">THE.BOARD · CONNECTION</span><strong>Every update, in view.</strong></div>'
      +'<div class="feed-provider" data-provider="sharp"><div><b>WebSocket API</b><span class="feed-provider-role">Streaming feed</span></div><span class="feed-state">Connecting</span></div>'
      +'<div class="feed-metrics"><div><span>Latest feed delivery</span><strong class="feed-latency">—</strong></div><div><span>Books observed</span><strong class="feed-books">—</strong></div></div>'
      +'<div class="feed-provider" data-provider="owls"><div><b>Additional Coverage</b><span class="feed-provider-role">Supplemental markets</span></div><span class="feed-state">Connecting</span></div>'
      +'<div class="feed-updated">Waiting for connection data</div><p class="feed-note">Delivery speed and price freshness are different. Each price keeps its own source and verification.</p></section>';
    if(typeof BoardHandoff!=='undefined')BoardHandoff.mountSettings(root.querySelector('.feed-panel'));
    const admin=bar.querySelector('.xadm');bar.insertBefore(root,admin || null);
    const target=document.createElement('button');target.className='feed-target';target.type='button';target.innerHTML='<span class="feed-target-dot" aria-hidden="true"></span><span class="feed-target-label">SUBSECOND TARGET</span><strong>0.20–0.79s</strong><span class="feed-target-more">Waiting for a measured result</span>';target.setAttribute('aria-label','Subsecond target: 0.20 to 0.79 seconds. View measured delivery.');target.onclick=()=>{root.open=!root.open;};bar.insertAdjacentElement('afterend',target);
    const summary=root.querySelector('.feed-summary'),latency=root.querySelector('.feed-latency'),books=root.querySelector('.feed-books'),updated=root.querySelector('.feed-updated');
    let pending=false,timer=null,lastReached=null;
    try { const saved=JSON.parse(sessionStorage.getItem('board.last-subsecond')); if(saved&&Number.isFinite(saved.ms)&&saved.ms>=0&&saved.ms<1000&&Number.isFinite(saved.at)&&saved.at<=Date.now())lastReached=saved; } catch {}
    function reached(feed) {
      const value=feed.transportLatencyMs, at=feed.lastFrameAt?Date.parse(feed.lastFrameAt):feed.lastReceivedAt;
      if(feed.streamHealthy&&Number.isFinite(value)&&value>=0&&value<1000&&Number.isFinite(at)&&at<=Date.now()&&Date.now()-at<60000&&(!lastReached||at-lastReached.at>=180000)) {
        lastReached={ms:value,at};try{sessionStorage.setItem('board.last-subsecond',JSON.stringify(lastReached));}catch{}
      }
      if(!lastReached)return;
      const valueText=lastReached.ms===0?'<1 ms':lastReached.ms<100?lastReached.ms.toFixed(0)+' ms':(lastReached.ms/1000).toFixed(2)+'s';
      const when=new Date(lastReached.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
      write(target.querySelector('.feed-target-label'),'LAST REACHED');write(target.querySelector('strong'),valueText);
      write(target.querySelector('.feed-target-more'),when+' · measured feed delivery ↗');
      target.setAttribute('aria-label','Last measured subsecond feed delivery: '+valueText+' at '+when+'. View connection details.');
    }

    function label(feed) {
      if (!feed?.enabled) return 'Not connected';
      if (feed.streamHealthy) return 'Streaming';
      if (feed.connection === 'polling') return 'Polling';
      if (feed.connection === 'displaced') return 'Connection in use';
      return 'Reconnecting';
    }
    function write(el,value) { if (el.textContent!==value) el.textContent=value; }
    async function refresh() {
      if (document.hidden || pending) return;
      pending=true;const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),4000);
      try {
        const response=await fetch('/health',{cache:'no-store',signal:controller.signal});
        if (!response.ok) throw new Error('unavailable');
        const status=await response.json(),feeds=status.feeds || {owls:status.oddsFeed};
        const sharp=feeds.sharp || {},owls=feeds.owls || {};
        const live=!!(sharp.streamHealthy || owls.streamHealthy);
        root.dataset.state=live?'live':sharp.enabled || owls.enabled?'fallback':'offline';
        write(summary,live?'Live stream':sharp.enabled || owls.enabled?'Polling':'Offline');
        for (const name of ['sharp','owls']) {
          const row=root.querySelector('[data-provider="'+name+'"]'),feed=feeds[name] || {};
          row.dataset.state=feed.streamHealthy?'live':'fallback';write(row.querySelector('.feed-state'),label(feed));
        }
        reached(sharp);
        const value=sharp.transportLatencyMs;
        write(latency,sharp.streamHealthy && typeof value==='number' && value>=0 ? (value<1000?Math.round(value)+' ms':(value/1000).toFixed(1)+' s'):'—');
        // Provider book spellings differ; report each count instead of a misleading merged total.
        const a=Array.isArray(sharp.books?.[sport])?sharp.books[sport].length:null,b=Array.isArray(owls.books?.[sport])?owls.books[sport].length:null;
        write(books,a?String(a)+' streaming':b?String(b)+' additional':a===0?'0 streaming':'—');
        const stamp=Math.max(Number(sharp.lastReceivedAt)||0,Number(owls.lastReceivedAt)||0);
        const age=stamp?Math.max(0,Math.floor((Date.now()-stamp)/1000)):null;
        write(updated,age===null?'Waiting for first update':age<2?'Latest update just received':'Latest update '+age+'s ago');
      } catch {
        root.dataset.state='offline';write(summary,'Reconnecting');write(latency,'—');for(const row of root.querySelectorAll('.feed-provider')){row.dataset.state='fallback';write(row.querySelector('.feed-state'),'Checking');}write(updated,'Checking the connection. Existing price timestamps still apply.');
      } finally {clearTimeout(timeout);pending=false;}
    }
    root.addEventListener('keydown',event=>{if(event.key==='Escape'){root.open=false;root.querySelector('summary').focus();}});
    document.addEventListener('click',event=>{if(root.open&&!root.contains(event.target)&&!target.contains(event.target))root.open=false;});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    refresh();timer=setInterval(refresh,5000);
    window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();

;
/* /_board/notifications.js */
/* Explicit opt-in only: mounting settings never requests browser permission or subscribes. */
(function (root) {
  'use strict';
  const states = new WeakMap();
  const names = { nfl: 'NFL', ncaaf: 'College', mlb: 'MLB', nhl: 'NHL' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function local(value, fallback) {
    const url = new URL(value || fallback, root.location.origin);
    if (url.origin !== root.location.origin) throw new Error('Notification settings require a same-origin URL.');
    return url.pathname + url.search;
  }
  function bytes(value) { const s = root.atob(value.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }
  async function subscriptionId(sub) { const digest = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint)); return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
  async function request(s, method = 'GET', data) {
    const response = await root.fetch(s.api, { method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { accept: 'application/json', ...(data ? { 'content-type': 'application/json' } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
    let json; try { json = await response.json(); } catch { throw new Error('Alert settings are unavailable.'); }
    if (!response.ok) throw new Error(json?.error || 'Alert settings are unavailable.');
    return json;
  }
  function supported() { return root.isSecureContext && root.navigator?.serviceWorker && root.PushManager && root.Notification; }
  function render(s) {
    const value = s.value, r = value?.rules || { sports: ['nfl', 'ncaaf', 'mlb', 'nhl'], books: [], minEV: 3, cooldown: 900 };
    s.el.innerHTML = `<section class="board-notifications" aria-label="Opportunity alerts"><div class="bn-heading"><div><h2>Opportunity alerts</h2><p>Choose which eligible prices can send a background alert. An alert never places a bet.</p></div><span class="bn-state">${value?.enabled ? 'On' : 'Off'}</span></div>
      <p class="bn-status" role="status">${esc(s.message || (!supported() ? 'This browser cannot enable background alerts here. Open the installed app or a supported browser over HTTPS.' : root.Notification.permission === 'denied' ? 'Notifications are blocked in browser settings. You can still save your filters.' : value ? 'Alerts expire with their source prices. Availability can change before you open them.' : 'Loading alert settings…'))}</p>
      <form class="bn-form"><fieldset><legend>Sports</legend><div class="bn-options">${Object.entries(names).map(([key, label]) => `<label><input type="checkbox" name="sports" value="${key}" ${r.sports.includes(key) ? 'checked' : ''}> ${label}</label>`).join('')}</div></fieldset>
      <details class="bn-books"><summary>Sportsbooks <span>${r.books.length ? `${r.books.length} selected` : 'All available'}</span></summary><p>Leave all unchecked to include every available book.</p><div class="bn-options">${(value?.supportedBooks || []).map((key) => `<label><input type="checkbox" name="books" value="${esc(key)}" ${r.books.includes(key) ? 'checked' : ''}> ${esc(key.toUpperCase())}</label>`).join('')}</div></details>
      <div class="bn-fields"><label>Minimum estimated EV (%)<input name="minEV" type="number" min="0" max="100" step="0.1" value="${esc(r.minEV)}" required></label><label>Minimum time between alerts<select name="cooldown">${[[60,'1 minute'],[300,'5 minutes'],[900,'15 minutes'],[1800,'30 minutes'],[3600,'1 hour'],[21600,'6 hours'],[86400,'1 day']].map(([value, label]) => `<option value="${value}" ${r.cooldown === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div>
      <div class="bn-actions"><button type="submit" ${!value || s.busy ? 'disabled' : ''}>Save filters</button><button type="button" data-bn-enable ${!value || s.busy || !supported() || root.Notification?.permission === 'denied' ? 'disabled' : ''}>Enable on this browser</button>${value?.enabled ? '<button type="button" data-bn-pause>Pause all alerts</button>' : ''}<button type="button" data-bn-remove ${!value || s.busy || !supported() ? 'disabled' : ''}>Remove this browser</button></div>
      <p class="bn-caption">${value?.subscriptions?.length || 0} registered browser${value?.subscriptions?.length === 1 ? '' : 's'}. Filters and pause apply to your signed-in identity.</p></form></section>`;
  }
  function read(s) {
    const form = s.el.querySelector('form');
    return { sports: [...form.querySelectorAll('[name=sports]:checked')].map((el) => el.value), books: [...form.querySelectorAll('[name=books]:checked')].map((el) => el.value), minEV: Number(form.elements.minEV.value), cooldown: Number(form.elements.cooldown.value) };
  }
  async function action(s, kind) {
    if (s.busy) return;
    const rules = read(s);
    if (!rules.sports.length) { s.message = 'Choose at least one sport.'; render(s); return; }
    s.busy = true; s.message = '';
    try {
      if (kind === 'enable') {
        // Keep permission inside this user click, before any network or worker await.
        const permission = await root.Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Alerts remain off. Browser permission was not granted.');
        const reg = await root.navigator.serviceWorker.register(s.worker, { scope: s.scope });
        if (!reg.active) await new Promise((resolve, reject) => { const worker = reg.installing || reg.waiting; if (!worker) { reject(new Error('The alert worker is unavailable.')); return; } const timer = root.setTimeout(() => reject(new Error('The alert worker did not become ready. Retry to enable alerts.')), 10000); worker.addEventListener('statechange', () => { if (worker.state === 'activated') { root.clearTimeout(timer); resolve(); } }); });
        const existing = await reg.pushManager.getSubscription();
        const sub = existing || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(s.value.publicKey) });
        try { s.value = await request(s, 'POST', { subscription: sub.toJSON(), rules }); } catch (error) { if (!existing) await sub.unsubscribe().catch(() => {}); throw error; }
        s.message = 'Alerts enabled on this browser.';
      } else if (kind === 'remove') {
        const reg = await root.navigator.serviceWorker.getRegistration(s.scope);
        const sub = await reg?.pushManager.getSubscription();
        if (sub) { s.value = await request(s, 'DELETE', { id: await subscriptionId(sub) }); await sub.unsubscribe(); }
        s.message = 'This browser is no longer subscribed.';
      } else { s.value = await request(s, 'PATCH', kind === 'pause' ? { enabled: false } : { rules }); s.message = kind === 'pause' ? 'All alerts paused.' : 'Alert filters saved.'; }
    } catch (error) { s.message = error.message || 'Alert settings could not be saved.'; }
    finally { s.busy = false; render(s); }
  }
  async function mount(el, options = {}) {
    if (!el) return false;
    let s = states.get(el); if (s) return true;
    s = { el, api: local(options.api, '/api/notifications'), worker: local(options.serviceWorker, '/sw.js'), scope: local(options.scope, '/'), value: null, busy: false, message: '' }; states.set(el, s);
    el.addEventListener('submit', (event) => { if (!event.target.closest('.bn-form')) return; event.preventDefault(); action(s, 'save'); });
    el.addEventListener('click', (event) => { const button = event.target.closest('[data-bn-enable],[data-bn-pause],[data-bn-remove]'); if (!button || button.disabled) return; action(s, button.hasAttribute('data-bn-enable') ? 'enable' : button.hasAttribute('data-bn-pause') ? 'pause' : 'remove'); });
    render(s);
    try { s.value = await request(s); } catch (error) { s.message = error.message; }
    render(s); return true;
  }
  root.BoardNotifications = Object.freeze({ mount });
})(globalThis);

;
/* /_board/foundation.js */
(() => {
  'use strict';
  function mount() {
    if (document.getElementById('board-workspace-nav')) return;
    const nav = document.createElement('nav'); nav.id = 'board-workspace-nav'; nav.setAttribute('aria-label', 'Workspace');
    nav.innerHTML = '<a href="/opportunities">Opportunities <span aria-hidden="true">↗</span></a><a href="/account">Account & sync</a><button type="button" aria-pressed="false">Focus mode</button>';
    const sportbar = document.getElementById('xsport'); if (sportbar) sportbar.after(nav); else document.body.prepend(nav);
    let account, focusTouched = false, regionTouched = false, applyingAccount = false, revision = 0, queue = Promise.resolve();
    const button = nav.querySelector('button');
    const apply = enabled => { enabled = enabled === true; document.documentElement.classList.toggle('board-focus', enabled); button.setAttribute('aria-pressed', String(enabled)); button.textContent = enabled ? 'Exit focus' : 'Focus mode'; button.title = enabled ? 'Show everything again (F)' : 'Only the games, prices, model and your bets (F)'; try { localStorage.setItem('board.focus', enabled ? '1' : '0'); } catch { /* Storage optional. */ } };
    function persist(patch) {
      if (!account?.account) return;
      account.account.preferences = { ...account.account.preferences, ...patch }; const current = ++revision;
      queue = queue.catch(() => {}).then(async () => {
        // keepalive: a save started just before the app is closed still reaches the server
        const response = await fetch('/api/account/preferences', { method:'POST', credentials:'same-origin', keepalive:true, headers:{'content-type':'application/json','x-account-csrf':account.csrf}, body:JSON.stringify(account.account.preferences) });
        if (!response.ok) throw new Error('Preferences unavailable.');
        const value = await response.json(); if (revision === current && value?.preferences) account.account.preferences = value.preferences;
        if (Array.isArray(patch.books)) document.dispatchEvent(new CustomEvent('board:my-books-saved', { detail: { books: value?.preferences?.books || patch.books } }));
      }).catch(() => { button.title = 'Saved on this device. Account preference sync is unavailable.'; });
    }
    try { apply(localStorage.getItem('board.focus') === '1'); } catch { apply(false); }
    const toggleFocus = () => { focusTouched = true; const enabled = button.getAttribute('aria-pressed') !== 'true'; apply(enabled); persist({ focusMode:enabled }); };
    button.addEventListener('click', toggleFocus);
    // F turns focus mode on and off, except while typing.
    document.addEventListener('keydown', event => { if (event.key !== 'f' && event.key !== 'F') return; if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return; const t = event.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; event.preventDefault(); toggleFocus(); });
    // My books (design/mybooks.js): a change on any board is saved to the account's preferences.books.
    document.addEventListener('board:my-books', event => { const books = event.detail?.books; if (Array.isArray(books)) persist({ books, booksSet: true }); });
    document.addEventListener('board:betting-state', event => { if (applyingAccount) return; const state = event.detail?.state; if (!/^[a-z]{2}$/.test(state || '')) return; regionTouched = true; persist({ region:state.toUpperCase() }); });
    fetch('/api/account/me', { cache:'no-store', credentials:'same-origin' }).then(r => r.ok ? r.json() : null).then(value => {
      account = value; if (!account?.account) return;
      nav.querySelector('a[href="/account"]').textContent = 'My account';
      const local = {};
      if (!focusTouched) apply(account.account.preferences?.focusMode === true); else local.focusMode = button.getAttribute('aria-pressed') === 'true';
      if (!regionTouched && window.BoardHandoff?.setState) { applyingAccount = true; try { window.BoardHandoff.setState(account.account.preferences?.region?.toLowerCase()); } finally { applyingAccount = false; } }
      else if (regionTouched && window.BoardHandoff?.getState) local.region = window.BoardHandoff.getState().toUpperCase();
      if (Object.keys(local).length) persist(local);
      const prefs = account.account.preferences || {};
      document.dispatchEvent(new CustomEvent('board:account-books', { detail: { books: prefs.books || [], set: prefs.booksSet === true || (prefs.books || []).length > 0 } }));
    }).catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once:true }); else mount();
})();

;
/* /_board/theme.js */
/* THE.BOARD masthead: one bar instead of five.
   Before this, a board opened under five stacked bars (sport switcher, workspace links, the subsecond
   target strip, the creator rail, then the board's own header) — about 250px on a desktop and a third
   of a phone screen before the first price. This moves the pieces that belong at the top (section tabs,
   status, alerts, theme, Edges, Admin) into the sport bar and folds the rest (Opportunities, Account,
   Focus mode, Open on iPhone, feed target, Support the creator) into one menu. Nodes are MOVED, never
   rebuilt, so every listener the boards and the other layers attached keeps working. */
(() => {
  'use strict';
  function mount() {
    const bar = document.getElementById('xsport');
    if (!bar || bar.dataset.masthead) return;
    bar.dataset.masthead = '1';
    document.documentElement.classList.add('xt');
    const $ = (s, r = document) => r.querySelector(s);

    // section tabs (Live · Board · My bets · Tools · Admin) sit beside the sport switcher on wide screens
    const nav = $('header.top .nav');
    if (nav) { nav.classList.add('xnav'); ($('.xseg', bar) || bar.firstElementChild).after(nav); }

    // the right cluster: Edges, feed status, live pill, alerts, theme, Admin, menu
    const right = document.createElement('div');
    right.className = 'xright';
    bar.appendChild(right);
    const edge = $('.xedge', bar); if (edge) right.appendChild(edge);
    const feed = $('#feed-monitor'); if (feed) right.appendChild(feed);
    for (const id of ['livePill', 'alertBtn', 'themeBtn']) { const el = document.getElementById(id); if (el) right.appendChild(el); }
    const adm = $('.xadm', bar); if (adm) right.appendChild(adm);

    // the menu
    const menu = document.createElement('details');
    menu.className = 'xmenu';
    menu.innerHTML = '<summary aria-label="Menu" title="Menu"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></summary><div class="xmenu-p" role="menu"></div>';
    const panel = $('.xmenu-p', menu);
    right.appendChild(menu);
    const ws = document.getElementById('board-workspace-nav'); if (ws) panel.appendChild(ws);
    const phone = document.getElementById('phoneBtn'); if (phone) panel.appendChild(phone);
    const target = $('.feed-target'); if (target) panel.appendChild(target);
    const rail = document.getElementById('creator-support-rail'); if (rail) panel.appendChild(rail);
    const close = () => { menu.open = false; };
    document.addEventListener('pointerdown', (e) => { if (menu.open && !menu.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) close(); });
    panel.addEventListener('click', (e) => { if (e.target.closest('a, button')) setTimeout(close, 0); });

    // the board's own header is now empty of everything but the hidden brand
    const top = $('header.top'); if (top) top.classList.add('xtop-empty');

    // "New to betting?" opens on request. The board re-renders that card, so the state lives on the section.
    const learn = document.getElementById('learn');
    if (learn) learn.addEventListener('click', (e) => { if (e.target.closest('.card.learn > h3')) learn.classList.toggle('open'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true }); else mount();
})();

;
/* /_board/dad.js */
/* The little dad. Every now and then a tiny 8-bit dad in red panties and high heels walks along the bottom of the
   screen, left to right or right to left, dragging a piece of sports gear behind him on a string: a baseball bat,
   a tennis ball, a water polo ball, a baseball, a football (that walk he wears a helmet), or a hockey stick.
   Owner's request, 2026-09-24. Tiny (about 50 x 32 px), rare (first walk 2-8 minutes in, then every 12-35 minutes),
   never while the tab is hidden, never for people who asked their system for reduced motion, and off with
   localStorage board.dad = "0". BoardDad.walk('football') from the console makes him walk now with that gear. */
(() => {
  'use strict';
  const PAL = { S: '#F1C27D', H: '#4A2E1A', W: '#F4F4F4', R: '#E0242B', K: '#111111', B: '#FAFAFA', L: '#D7263D', T: '#8A8A8A', G: '#B0B0B0',
    N: '#8B5A2B', D: '#5C3A1A', Y: '#C8E23A', P: '#F2C230', U: '#1E6FD9', F: '#7A3B12', M: '#1F3A93', C: '#DDDDDD' };
  // 12 x 16, two walk frames. S skin, H hair and moustache, W tank top, R panties, K heels.
  const FRAMES = [[
    '....HHHH....', '...HSSSSH...', '...SSSSSS...', '...SHHHHS...', '....SSSS....', '...WWWWWW...', '..SWWWWWWS..', '..S.WWWW.S..',
    '...RRRRRR...', '...RRRRRR...', '....S..S....', '....S..S....', '....S..S....', '....S..S....', '...KK..KK...', '..K.....K...',
  ], [
    '....HHHH....', '...HSSSSH...', '...SSSSSS...', '...SHHHHS...', '....SSSS....', '...WWWWWW...', '..SWWWWWWS..', '...SWWWWS...',
    '...RRRRRR...', '...RRRRRR...', '...S....S...', '...S....S...', '..S......S..', '..S......S..', '.KK......KK.', 'K..........K',
  ]];
  // the football walk: a helmet (M) with a facemask (C) instead of hair, drawn over the top four rows
  const HELMET = ['...MMMMMM...', '..MMMMMMMM..', '..MMSSSSMM..', '..MCSSSSCM..'];
  // the gear, each drawn behind him at ground level and dragged along on a string
  const GEAR = {
    bat:       ['.....NN', '....NN.', '...NN..', '..NN...', '.DD....', 'DD.....'],
    tennis:    ['.YY.', 'YBYY', 'YYBY', '.YY.'],
    waterpolo: ['.PPP.', 'PUPUP', 'PPPPP', 'PUPUP', '.PPP.'],
    baseball:  ['.BBB.', 'BLBLB', 'BBLBB', 'BLBLB', '.BBB.'],
    football:  ['..FFF..', '.FFWFF.', 'FFWWWFF', '.FFWFF.', '..FFF..'],
    hockey:    ['N.....', 'N.....', 'N.....', 'N.....', 'N.....', 'NNNNKK'],
  };
  const KINDS = Object.keys(GEAR);
  const SCALE = 2, W = 12, H = 16, CW = 26;
  let canvas, ctx, timer = null, walking = false;
  const reduced = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  const off = () => { try { return localStorage.getItem('board.dad') === '0'; } catch { return false; } };
  const rand = (a, b) => a + Math.random() * (b - a);

  function paint(frame, dir, t, kind) {
    ctx.clearRect(0, 0, CW * SCALE, H * SCALE);
    const px = (x, y, c) => { ctx.fillStyle = PAL[c]; ctx.fillRect(x * SCALE, y * SCALE, SCALE, SCALE); };
    const dx = 14;   // the dad stands at the right of the canvas; the gear trails behind at the left
    FRAMES[frame].forEach((row, y) => { for (let x = 0; x < W; x++) if (row[x] !== '.') px(dx + x, y, row[x]); });
    if (kind === 'football') { for (let y = 0; y < 4; y++) for (let x = 0; x < W; x++) if (HELMET[y][x] !== '.') px(dx + x, y, HELMET[y][x]); }
    const gear = GEAR[kind], gh = gear.length, gw = gear[0].length;
    const bob = kind === 'bat' || kind === 'hockey' ? 0 : Math.round(Math.abs(Math.sin(t / 90)) * 1.2);
    const gx = 1, gy = H - gh - bob;
    // string from the back hand (row 7) to the top of the gear
    const hx = dx + 1, hy = 7, ex = gx + gw - 1, ey = gy;
    const steps = Math.max(Math.abs(hx - ex), Math.abs(hy - ey));
    for (let i = 1; i < steps; i++) px(Math.round(hx + (ex - hx) * i / steps), Math.round(hy + (ey - hy) * i / steps), i % 2 ? 'T' : 'G');
    gear.forEach((row, y) => { for (let x = 0; x < gw; x++) if (row[x] !== '.') px(gx + x, gy + y, row[x]); });
    canvas.style.transform = dir < 0 ? 'scaleX(-1)' : '';
  }
  function walk(kind) {
    if (walking || off() || reduced() || document.hidden) return schedule();
    walking = true;
    if (!canvas) {
      canvas = document.createElement('canvas'); canvas.className = 'xdad'; canvas.width = CW * SCALE; canvas.height = H * SCALE;
      canvas.setAttribute('aria-hidden', 'true');
      ctx = canvas.getContext('2d'); document.body.appendChild(canvas);
    }
    const gear = GEAR[kind] ? kind : KINDS[Math.floor(Math.random() * KINDS.length)];
    const dir = Math.random() < 0.5 ? 1 : -1;
    const width = canvas.width, span = window.innerWidth + width * 2;
    const duration = rand(11000, 16000), start = performance.now();
    canvas.style.display = 'block';
    const step = (now) => {
      const t = Math.max(0, now - start), p = Math.min(1, t / duration);   // rAF can stamp the first frame just before start
      const x = dir > 0 ? -width + p * span : window.innerWidth + width - p * span;
      canvas.style.left = Math.round(x) + 'px';
      paint(Math.floor(t / 160) % 2, dir, t, gear);
      if (p < 1 && !document.hidden) requestAnimationFrame(step);
      else { canvas.style.display = 'none'; walking = false; schedule(); }
    };
    requestAnimationFrame(step);
  }
  function schedule(first = false) {
    clearTimeout(timer);
    if (off() || reduced()) return;
    timer = setTimeout(() => walk(), first ? rand(2, 8) * 60000 : rand(12, 35) * 60000);
  }
  // five quick taps on the mark in the top bar summon him (phones have no console)
  let taps = [];
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#xsport .brand')) return;
    const now = Date.now(); taps = taps.filter((t) => now - t < 2000); taps.push(now);
    if (taps.length >= 5) { taps = []; walking = false; clearTimeout(timer); walk(); }
  });
  window.BoardDad = { kinds: KINDS, walk: (kind) => { walking = false; clearTimeout(timer); walk(kind); }, stop: () => { clearTimeout(timer); if (canvas) canvas.style.display = 'none'; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => schedule(true), { once: true }); else schedule(true);
})();

;