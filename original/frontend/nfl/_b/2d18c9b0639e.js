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
/* /_board/wire.js */
/* THE.BOARD wire format for a football game's public view (NFL, NCAAF). Runs in Node (the engines pack) and in
   the browser (js/live.js unpacks), one file so both sides always agree.

   After shared/wire-diet.js trimmed each quote observation to the fields the boards read, the remaining bytes were
   the field NAMES and the fields every quote repeats from its position: the event id (the game's id), the sportsbook
   (the map key), market_type and selection (the map keys), period (full_game, or first_half for h1 markets) and
   canonical_market_key (`sport:event:market:period:-`). This packs each quote to short keys and drops those
   derivable fields; unpack restores them from context. Lossless for every field the diet keeps — a packed then
   unpacked game deep-equals its input (tests/wire-format.test.js, and the offline check on live snapshots).

   Only the live stream is packed (snapshot week + game events). /api/week and /api/game stay plain; unpack is
   idempotent (it keys on `_w`), so the client runs it on every game it receives. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BoardWire = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = 2;
  // full key -> short key. Absent stays absent; null travels as null.
  const KEYS = [
    ['snapshot_id', 'i'], ['pair_id', 'p'], ['american_odds', 'o'], ['line_value', 'l'], ['is_live', 'L'],
    ['market_status', 'm'], ['validation_status', 'v'], ['reason_code', 'r'], ['source', 's'],
    ['source_observed_at', 't'], ['provider_received_at', 'd'], ['freshness', 'f'], ['age_ms', 'a'],
    ['conflict', 'c'], ['source_conflict', 'C'], ['timestamp_conflict', 'T'], ['bet_link', 'b'],
    ['canonical_event_id', 'e'], ['canonical_market_key', 'k'], ['market_type', 'mt'], ['selection', 'sl'],
    ['sportsbook', 'sb'], ['period', 'pd'], ['timestamp_kind', 'tk'],
  ];
  const SHORT = new Map(KEYS), LONG = new Map(KEYS.map(([a, b]) => [b, a]));
  // fields whose value usually follows from the quote's position; when it does, the key is left out and
  // restored on unpack. A different value travels; an absent field travels as an explicit null marker (`_`).
  const DERIVED = ['canonical_event_id', 'sportsbook', 'market_type', 'selection', 'period', 'canonical_market_key', 'market_status', 'validation_status'];
  const periodOf = (mkt) => (typeof mkt === 'string' && mkt.startsWith('h1') ? 'first_half' : 'full_game');
  function expected(ctx, q) {
    const market_type = q && q.market_type !== undefined ? q.market_type : ctx.mkt;
    const period = q && q.period !== undefined ? q.period : periodOf(market_type);
    return { canonical_event_id: ctx.event, sportsbook: ctx.book, market_type: ctx.mkt, selection: ctx.side, period: periodOf(ctx.mkt),
      canonical_market_key: `${ctx.sport}:${ctx.event}:${market_type}:${period}:-`, market_status: 'active', validation_status: 'VALID' };
  }
  function packQuote(q, ctx) {
    if (!q || typeof q !== 'object') return q;
    const exp = expected(ctx, q), o = {};
    let missing = '';
    for (const [long, short] of KEYS) {
      if (DERIVED.includes(long)) {
        if (!(long in q)) { missing += short + ','; continue; }
        if (q[long] === exp[long]) continue;
      } else if (!(long in q)) continue;
      o[short] = q[long];
    }
    if (missing) o._ = missing.slice(0, -1);
    return o;
  }
  function unpackQuote(c, ctx) {
    if (!c || typeof c !== 'object') return c;
    const q = {};
    const missing = new Set(typeof c._ === 'string' ? c._.split(',') : []);
    for (const [long, short] of KEYS) {
      if (short in c) { q[long] = c[short]; continue; }
      if (DERIVED.includes(long) && !missing.has(short)) q[long] = null;   // placeholder, filled below in order
    }
    // derived values depend on each other (the market key on market_type and period), so resolve in order
    const exp = expected(ctx, { market_type: 'mt' in c ? c.mt : undefined, period: 'pd' in c ? c.pd : undefined });
    for (const long of DERIVED) if (!(SHORT.get(long) in c) && !missing.has(SHORT.get(long))) q[long] = exp[long];
    // keep the diet's key order (cosmetic, but deep-equal in tests compares values only)
    return q;
  }
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function mapLine(L, fn, ctx) {
    if (!isObj(L) || !isObj(L.integrity)) return L;
    const integrity = {};
    for (const [mkt, sides] of Object.entries(L.integrity)) {
      if (!isObj(sides)) { integrity[mkt] = sides; continue; }
      integrity[mkt] = {};
      for (const [side, q] of Object.entries(sides)) integrity[mkt][side] = fn(q, { ...ctx, mkt, side });
    }
    return { ...L, integrity };
  }
  function mapMarket(r, fn, ctx) {
    if (!isObj(r)) return r;
    const o = { ...r };
    const c = { ...ctx, book: r.sportsbook, mkt: r.market_type, side: r.selection };
    for (const k of ['open', 'current', 'close']) if (isObj(o[k])) o[k] = fn(o[k], c);
    return o;
  }
  function mapGame(g, fn, sport) {
    const out = { ...g };
    const ctx = { sport, event: String(g.id) };
    for (const grp of ['books', 'live', 'h1', 'tt']) {
      if (!isObj(out[grp])) continue;
      out[grp] = Object.fromEntries(Object.entries(out[grp]).map(([book, L]) => [book, mapLine(L, fn, { ...ctx, book })]));
    }
    for (const k of ['mkt', 'open', 'close']) if (isObj(out[k])) out[k] = mapLine(out[k], fn, { ...ctx, book: out[k].sportsbook || out[k].src || 'cons' });
    if (isObj(out.integrity) && isObj(out.integrity.markets)) {
      out.integrity = { ...out.integrity, markets: Object.fromEntries(Object.entries(out.integrity.markets).map(([k, r]) => [k, mapMarket(r, fn, ctx)])) };
    }
    return out;
  }
  function packGame(g, sport) {
    if (!isObj(g) || g._w === VERSION) return g;
    const out = mapGame(g, packQuote, sport);
    out._w = VERSION; out._s = sport;
    return out;
  }
  function unpackGame(g) {
    if (!isObj(g) || g._w !== VERSION) return g;
    const { _w, _s, ...rest } = g;
    return mapGame(rest, unpackQuote, _s);
  }
  const packWeek = (w, sport) => (isObj(w) && Array.isArray(w.games) ? { ...w, games: w.games.map((g) => packGame(g, sport)) } : w);
  return { VERSION, packGame, unpackGame, packWeek, packQuote, unpackQuote };
});

;
/* js/core.js */
'use strict';
/* Pick Six — core: state, formatting, betting math, football helpers, small SVG pieces.
   Classic scripts share these top-level names (same pattern as Bing Bong Live). */

// ------------------------------------------------------------ utils
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const store = {
  get(k, d) { try { const v = localStorage.getItem(`ps.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`ps.${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};
const MINUS = '−';
const trim = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toFixed(1));
const fmtPts = (v) => (v == null ? '—' : v === 0 ? 'PK' : `${v > 0 ? '+' : MINUS}${trim(Math.abs(v))}`);
const fmtTot = (v) => (v == null ? '—' : trim(v));
const fmtOdds = (o) => (o == null ? '' : o === 100 ? 'EV' : o > 0 ? `+${o}` : `${MINUS}${Math.abs(o)}`);
const fmtPct = (p, d = 0) => (p == null ? '—' : `${(p * 100).toFixed(d)}%`);
const fmtMoney = (n, sign = false) => {
  if (n == null || Number.isNaN(n)) return '—';
  const a = Math.abs(n);
  const s = a >= 1000 ? `$${Math.round(a).toLocaleString()}` : `$${a % 1 ? a.toFixed(2) : a}`;
  return n < 0 ? `${MINUS}${s}` : sign && n > 0 ? `+${s}` : s;
};
const plural = (n, w, p = `${w}s`) => `${n} ${n === 1 ? w : p}`;

// ------------------------------------------------------------ icons
const ICON = {
  chev: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5L8 6l-3.5 3.5"/></svg>',
  back: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2.5L4 6l3.5 3.5"/></svg>',
  bell: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.4L3 10.8h10l-1.2-2.4V6A3.8 3.8 0 0 0 8 2.2z"/><path d="M6.5 12.8a1.6 1.6 0 0 0 3 0"/></svg>',
  bellOn: '<svg viewBox="0 0 16 16" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.4L3 10.8h10l-1.2-2.4V6A3.8 3.8 0 0 0 8 2.2z"/><path d="M6.5 12.8a1.6 1.6 0 0 0 3 0" fill="none"/></svg>',
  auto: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/></svg>',
  sun: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>',
  moon: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M13.4 10.2A5.8 5.8 0 0 1 5.8 2.6a5.8 5.8 0 1 0 7.6 7.6z"/></svg>',
  star: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.9l1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4L2.2 6.2l4-.6z"/></svg>',
  starOn: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.9l1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4L2.2 6.2l4-.6z"/></svg>',
  plus: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
  wind: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2 6h8.5a2 2 0 1 0-2-2M2 10h10.5a2 2 0 1 1-2 2"/></svg>',
  share: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10V2.5M5 5.2L8 2.3l3 2.9M4 8H3.5v5.5h9V8H12"/></svg>',
  play: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 2.8v10.4c0 .6.7 1 1.2.7l8.3-5.2c.5-.3.5-1.1 0-1.4L5.7 2.1c-.5-.3-1.2.1-1.2.7z"/></svg>',
  up: '<svg viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><path d="M5 2l3.5 5h-7z"/></svg>',
  down: '<svg viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><path d="M5 8L1.5 3h7z"/></svg>',
};

// ------------------------------------------------------------ state
const S = {
  offset: 0, connected: false, lastMsg: Date.now(), liveMs: 8000,
  season: null, cal: [], def: null, cur: null, tracked: [],
  weeks: new Map(),       // week id -> { meta, games: Map }
  boardWeek: null,        // week id the board is showing
  books: [],              // [{ key, name, short, vegas, sharp, site, ios, feed }]
  mine: {},               // gid -> book -> number you typed in at a window: yours, on this device only
  bets: [],
  me: { role: 'owner', name: '', named: true, owner: '', shared: false },  // who you are on this board (server sets it)
  moves: [],              // recent line moves across tracked weeks, newest first
  keys: null,             // last season's margin/total distribution
  tab: 'live',
  mkt: store.get('mkt', 's'),
  phBook: store.get('phBook', 'mkt'),  // which book the narrow board shows beside Best ('mkt' = market consensus)
  filter: store.get('filter', 'all'),
  query: '',
  bseg: store.get('bseg', 'open'),
  hidden: new Set(store.get('hiddenBooks', [])),
  follow: new Set(store.get('follow', [])),
  alerts: store.get('alerts', 'off'), // off | mine | all
  theme: store.get('theme', 'dark'),
  unit: store.get('unit', 100),
  parlay: (() => { const p = store.get('parlay', null); return p && Array.isArray(p.legs) && Date.now() - (p.at || 0) < 24 * 3600e3 ? p.legs.slice(0, 12) : []; })(), // legs waiting in the tray, kept across restarts for a day
  ticks: new Map(),       // "gid|book|mkt" -> last value, for flashing changed prices
  flashed: new Map(),     // flash key -> time the price changed (live.js flashAttr)
  sheet: null,            // { kind, gid, ... }
  game: null,             // detail payload for the open game sheet
};
const serverNow = () => Date.now() + S.offset;
const defWeek = () => S.weeks.get(S.def);
const boardWeek = () => S.weeks.get(S.boardWeek) || defWeek();
function gameById(id) {
  for (const w of S.weeks.values()) { const g = w.games.get(id); if (g) return g; }
  return null;
}
const bookName = (k) => ({ cons: 'Market', open: 'Open' }[k] || S.books.find((b) => b.key === k)?.short || k);
const bookFull = (k) => ({ cons: 'Market consensus', open: 'Opening line' }[k] || S.books.find((b) => b.key === k)?.name || k);
const visibleBooks = () => S.books.filter((b) => !S.hidden.has(b.key));
// Where to go to place the bet: the book's own page and its Nevada app. You sign in there; this app never
// asks for a sportsbook login, never holds one, and never places a bet for you.
const bookOf = (k) => S.books.find((b) => b.key === k) || null;
const bookSite = (k) => bookOf(k)?.site || null;
const bookApp = (k) => bookOf(k)?.ios || null;
const canBetAt = (k) => !!(bookSite(k) || bookApp(k));

// ------------------------------------------------------------ odds math
const dec = (o) => (o == null ? null : o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o));
const imp = (o) => (o == null ? null : o > 0 ? 100 / (o + 100) : Math.abs(o) / (Math.abs(o) + 100));
const toAm = (d) => (d == null || d <= 1 ? null : d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
const probToAm = (p) => (p <= 0 || p >= 1 ? null : p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
function noVig(a, b) {
  const pa = imp(a), pb = imp(b);
  if (pa == null || pb == null) return null;
  return { a: pa / (pa + pb), b: pb / (pa + pb), hold: pa + pb - 1 };
}
/* ---------------------------------------------------------------- de-vigging, done properly

   Turning two prices into a probability is the single most-used calculation in this app, and the obvious
   way to do it is wrong in a known direction.

   Plain normalisation (p_i / sum) assumes the book spreads its cut evenly across both sides. It does not.
   Shin (1992, 1993) models the overround as the book protecting itself against a proportion z of money
   from people who know something, which falls harder on the longshot — so the longshot's implied price
   overstates its true chance. Inverting that model:

       p_i = [ sqrt(z^2 + 4(1-z) * pi_i^2 / PI) - z ] / (2(1-z)),   z chosen so the p_i sum to 1

   Strumbelj (2014), testing on a very large sample of football odds, found Shin better calibrated than
   both plain normalisation and the odds-ratio/power family. Measured on this app's own prices: on a
   -1200/+750 market plain normalisation says 88.70/11.30, the power method this repo used says
   91.28/8.72, and Shin says 90.27/9.73 — the power method over-corrects the same bias Shin corrects.

   Near even money all three agree to a hundredth of a point, and -110/-110 returns exactly 50/50 as it
   must. The difference only bites on lopsided prices — which is exactly where a live in-game number
   lives, and where a 1-point error in p is worth about 2 points of EV against a 4% bar.

   It is a root-find, but a cheap one: measured 0.25 microseconds per call, so a full board costs well
   under a millisecond. Nothing here forecasts anything — it is a better reading of a price the book
   already published. */
const SHIN_ITERS = 40;
function shinNoVig(oddsA, oddsB) {
  const a = imp(oddsA), b = imp(oddsB);
  if (!(a > 0 && b > 0)) return null;
  const PI = a + b;
  if (!(PI > 1)) return a / PI;              // no overround to undo (or a crossed market)
  const pOf = (pi, z) => (Math.sqrt(z * z + 4 * (1 - z) * pi * pi / PI) - z) / (2 * (1 - z));
  let lo = 0, hi = 0.9;
  for (let i = 0; i < SHIN_ITERS; i++) {
    const m = (lo + hi) / 2;
    if (pOf(a, m) + pOf(b, m) > 1) lo = m; else hi = m;
  }
  const p = pOf(a, (lo + hi) / 2);
  return p > 0 && p < 1 ? p : null;
}

const toWin = (stake, o) => (stake && o != null ? stake * (dec(o) - 1) : null);
// Standard normal CDF and its inverse (Acklam), for turning win chances into point spreads.
function ncdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function ninv(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) return -ninv(1 - p);
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
const SIGMA = 13.5; // spread of NFL final margins around the market, in points: COVER math only (edge.js, coverChance on spreads)
// Win chance from a spread uses its own, tighter sigma. Calibrated on TeamRankings closing lines 2003-25 (6,232 NFL
// favorites): the best-fit normal is 11.33 (95% CI 10.64-12.10). At 13.5 favorites read 3-6 points low (a 7-9.5 point
// favorite: 71.9% vs 76.2% won; at 11.3, 75.5%). Where the model has a read, the Model column uses its key-number
// distribution instead (lib/vas-service.js winHome), which matched about as well. Win% only, never cover chances.
const WIN_SIGMA = 11.3;
const winFromSpread = (margin) => (Number.isFinite(margin) ? ncdf(margin / WIN_SIGMA) : null);  // P(home wins), margin = home minus away
const spreadFromWin = (pHome) => (pHome == null ? null : Math.round(-WIN_SIGMA * ninv(clamp(pHome, 0.005, 0.995)) * 10) / 10);

// ------------------------------------------------------------ lines
// A line from one side's point of view: { line, odds } for spread / total / moneyline.
function sideOf(L, mkt, side) {
  if (!L) return null;
  if (mkt === 's' || mkt === 'h1s') { if (L.s == null) return null; return side === 'home' ? { line: L.s, odds: L.so?.[0] } : { line: -L.s, odds: L.so?.[1] }; }
  if (mkt === 't' || mkt === 'h1t') { if (L.t == null) return null; return { line: L.t, odds: side === 'over' ? L.to?.[0] : L.to?.[1] }; }
  if (mkt === 'ml') { const o = side === 'home' ? L.ml?.[0] : L.ml?.[1]; return o == null ? null : { line: null, odds: o }; }
  return null;
}
// Which of two prices is better for the bettor on that side.
function better(mkt, side, a, b) {
  if (!b) return true;
  if (!a) return false;
  if (mkt === 'ml') return a.odds > b.odds;
  const la = a.line, lb = b.line;
  const gain = mkt === 's' || mkt === 'h1s' ? la - lb : side === 'over' ? lb - la : la - lb;
  if (gain !== 0) return gain > 0;
  return (a.odds ?? -110) > (b.odds ?? -110);
}
function bestOf(books, mkt, side) {
  let best = null;
  for (const b of visibleBooks()) {
    const L = books?.[b.key];
    const p = sideOf(L, mkt, side);
    if (!p || p.odds == null || !quoteCanAct(L, null, mkt, side)) continue;
    if (!best || better(mkt, side, p, best)) best = { ...p, book: b.key };
  }
  return best;
}
const halfBooks = (g) => g.h1 || {};

// ------------------------------------------------------------ games
const isLive = (g) => g?.state === 'in';
const isFinal = (g) => g?.state === 'post';
const isPre = (g) => g?.state === 'pre';
const timeLabel = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0') : '');
// Vegas rotation numbers are three or four digits; anything else in the feed is an internal id.
const rotOf = (g, side) => { const v = g.rot?.[side]; return v > 0 && v < 10000 ? v : null; };
const isOld = (L) => !quoteCanAct(L);
const dayLabel = (iso, long = false) => (iso ? new Date(iso).toLocaleDateString([], long ? { weekday: 'long', month: 'short', day: 'numeric' } : { weekday: 'short' }) : '');
const localDay = (iso) => new Date(iso).toLocaleDateString('en-CA');
const etHour = (iso) => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(iso)); return Number(p.find((x) => x.type === 'hour').value) + Number(p.find((x) => x.type === 'minute').value) / 60; };
const etDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(iso));
// The betting day: Eastern date, held until 5 AM so a late West Coast kickoff still counts as its own day.
const todayET = () => etDay(new Date(serverNow() - 5 * 3600e3).toISOString());
// The NFL's week is a handful of named windows, in Eastern time.
function windowOf(g) {
  const h = etHour(g.start);
  const day = new Date(g.start).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long' });
  if (g.tbd) return 'Time TBA';
  if (day === 'Thursday') return 'Thursday night';
  if (day === 'Friday') return 'Friday';
  if (day === 'Saturday') return h < 17 ? 'Saturday' : 'Saturday night';
  if (day === 'Monday') return 'Monday night';
  if (day === 'Tuesday' || day === 'Wednesday') return day;
  if (h < 12) return 'London';          // the early kickoffs from abroad
  if (h < 15.5) return 'Sunday early';
  if (h < 19) return 'Sunday late';
  return 'Sunday night';
}
const quarter = (n) => (n <= 4 ? ['1st', '2nd', '3rd', '4th'][n - 1] : n === 5 ? 'OT' : `${n - 4}OT`);
function clockLabel(g) {
  if (isFinal(g)) return g.period > 4 ? `Final/${g.period === 5 ? 'OT' : `${g.period - 4}OT`}` : 'Final';
  if (g.state === 'off') return g.detail || 'Postponed';
  if (isPre(g)) return g.tbd ? 'TBA' : timeLabel(g.start);
  if (g.half) return 'Halftime';
  if (!g.period) return 'Starting';
  return `${quarter(g.period)} ${g.clock || ''}`.trim();
}
const teamName = (t) => t.short || t.loc || t.abbr;
const rankTag = (t) => (t.rank ? `<span class="rk">${t.rank}</span>` : '');
const logo = (t, cls = 'logo') => `<img class="${cls}" src="${esc(t.logo)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
// How much of the game is left, 0..1.
function remaining(g) {
  if (isPre(g)) return 1;
  if (isFinal(g)) return 0;
  if (g.half) return 0.5;
  if (g.period > 4) return 0.04;
  const secs = g.secs ?? 900;
  return clamp(((4 - g.period) * 900 + secs) / 3600, 0, 1);
}
const margin = (g, side) => (side === 'home' ? (g.home.score ?? 0) - (g.away.score ?? 0) : (g.away.score ?? 0) - (g.home.score ?? 0));
const favSide = (g) => (g.mkt?.s == null ? null : g.mkt.s < 0 ? 'home' : g.mkt.s > 0 ? 'away' : null);
const closeOf = (g) => canonicalClose(g);
function lineFor(g, side, L = closeOf(g)) { return L?.s == null ? null : side === 'home' ? L.s : -L.s; }

// Where a bet at `line` stands right now: coverBy > 0 is winning.
function legNow(g, leg) {
  if (!g) return null;
  const h = leg.mkt?.startsWith('h1') ? (g.home.q?.[0] ?? 0) + (g.home.q?.[1] ?? 0) : g.home.score ?? 0;
  const a = leg.mkt?.startsWith('h1') ? (g.away.q?.[0] ?? 0) + (g.away.q?.[1] ?? 0) : g.away.score ?? 0;
  if (leg.mkt === 's' || leg.mkt === 'h1s') return (leg.side === 'home' ? h - a : a - h) + leg.line;
  if (leg.mkt === 'ml') return leg.side === 'home' ? h - a : a - h;
  if (leg.mkt === 't' || leg.mkt === 'h1t') return leg.side === 'over' ? h + a - leg.line : leg.line - (h + a);
  if (leg.mkt === 'tt') { const s = leg.team === 'home' ? g.home.score ?? 0 : g.away.score ?? 0; return leg.side === 'over' ? s - leg.line : leg.line - s; }
  return null;
}

// Estimated chance a spread or total bet cashes from here. The live market line is the best guess of the
// final margin/total; the uncertainty shrinks with the time left. It's an estimate and labeled that way.
function coverChance(g, leg) {
  if (!g || isPre(g) || isFinal(g)) return null;
  const left = remaining(g);
  const live = g.live?.cons || g.live?.dk;
  if (!quoteCanAct(live, g, leg.mkt, leg.side)) return null;
  const h = g.home.score ?? 0, a = g.away.score ?? 0;
  if (leg.mkt === 's' || leg.mkt === 'ml') {
    // expected final home margin
    let mu = live?.s != null ? -live.s : (h - a) + (-(closeOf(g)?.s ?? 0)) * left;
    const sd = Math.max(0.6, (leg.mkt === 'ml' ? WIN_SIGMA : SIGMA) * Math.sqrt(left));   // ml = win chance, s = cover chance
    const need = leg.mkt === 'ml' ? 0 : -(leg.side === 'home' ? leg.line : -leg.line); // home margin must beat this
    let p = 1 - ncdf((need - mu) / sd);
    if (leg.side === 'away') p = 1 - p;
    return clamp(p, 0.005, 0.995);
  }
  if (leg.mkt === 't') {
    const mu = live?.t != null ? live.t : h + a + (closeOf(g)?.t ?? h + a) * left;
    const sd = Math.max(0.6, 13 * Math.sqrt(left));
    const p = 1 - ncdf((leg.line - mu) / sd);
    return clamp(leg.side === 'over' ? p : 1 - p, 0.005, 0.995);
  }
  return null;
}

// ------------------------------------------------------------ plain English
function spreadWords(team, line) {
  if (line == null) return '';
  const n = teamName(team);
  if (line === 0) return `Pick'em: ${n} just has to win.`;
  if (line < 0) {
    const m = Math.abs(line);
    return Number.isInteger(m) ? `${n} has to win by ${m + 1} or more. Winning by exactly ${m} is a push.` : `${n} has to win by ${Math.ceil(m)} or more.`;
  }
  return Number.isInteger(line) ? `${n} covers by winning or losing by ${line - 1} or fewer. Losing by exactly ${line} is a push.` : `${n} covers by winning, or by losing by ${Math.floor(line)} or fewer.`;
}
const totalWords = (t) => (t == null ? '' : Number.isInteger(t) ? `The over needs ${t + 1}+ combined points; exactly ${t} is a push.` : `The over needs ${Math.ceil(t)}+ combined points; the under needs ${Math.floor(t)} or fewer.`);
function oddsWords(o) {
  if (o == null) return '';
  return o < 0 ? `Risk ${fmtMoney(Math.abs(o))} to win $100 (${fmtPct(imp(o))} implied).` : `$100 wins ${fmtMoney(o)} (${fmtPct(imp(o))} implied).`;
}

// What the betting splits and movement say. Signals, not advice.
function signals(g) {
  const out = [];
  if (!quoteCanAct(g.books?.cons, g)) return out;
  const sp = g.splits?.s, o = g.open, m = g.mkt;
  if (sp && sp.tix != null && o?.s != null && m?.s != null) {
    const moved = m.s - o.s; // negative = toward home
    const homeTix = sp.tix, homeMoney = sp.money;
    const pub = homeTix >= 60 ? 'home' : homeTix <= 40 ? 'away' : null;
    if (pub && Math.abs(moved) >= 1 && ((pub === 'home' && moved > 0) || (pub === 'away' && moved < 0))) {
      const other = pub === 'home' ? g.away : g.home;
      out.push({ kind: 'rlm', side: pub === 'home' ? 'away' : 'home', text: `<b>Reverse line move toward ${esc(teamName(other))}.</b> ${pub === 'home' ? homeTix : 100 - homeTix}% of tickets are on ${esc(teamName(pub === 'home' ? g.home : g.away))}, yet the line moved ${trim(Math.abs(moved))} the other way. That usually means bigger, sharper bets.` });
    }
    if (homeMoney != null) {
      const gap = homeMoney - homeTix;
      if (Math.abs(gap) >= 12) {
        const t = gap > 0 ? g.home : g.away;
        out.push({ kind: 'money', side: gap > 0 ? 'home' : 'away', text: `<b>Bigger bets on ${esc(teamName(t))}.</b> ${gap > 0 ? homeTix : 100 - homeTix}% of tickets but ${gap > 0 ? homeMoney : 100 - homeMoney}% of the money.` });
      }
    }
  }
  const st = g.splits?.t;
  if (st && st.tix != null && o?.t != null && m?.t != null) {
    const moved = m.t - o.t;
    if (st.tix >= 60 && moved <= -1.5) out.push({ kind: 'rlm', side: 'under', text: `<b>Total dropping against the public.</b> ${st.tix}% of tickets on the over, but it's down ${trim(-moved)} since it opened.` });
    if (st.tix <= 40 && moved >= 1.5) out.push({ kind: 'rlm', side: 'over', text: `<b>Total rising against the public.</b> ${100 - st.tix}% of tickets on the under, but it's up ${trim(moved)} since it opened.` });
  }
  return out;
}

// ------------------------------------------------------------ small SVGs
// The field, left end zone is the home team's. yl = yards from the home goal line (ESPN's convention).
function fieldSVG(g, big = false) {
  const s = g.sit || {};
  const X = (yl) => 10 + clamp(yl, 0, 100);
  const H = big ? 22 : 16;
  const lines = [20, 30, 40, 50, 60, 70, 80, 90, 100].map((x) => `<line class="${x === 60 ? 'mid' : 'yd'}" x1="${x}" x2="${x}" y1="1" y2="${H - 1}"/>`).join('');
  const nums = big ? [10, 20, 30, 40, 50, 40, 30, 20, 10].map((n, i) => `<text x="${20 + i * 10}" y="${H - 3}">${n}</text>`).join('') : '';
  let marks = '';
  // The last play, drawn from where it started to where it ended. The SVG is rebuilt whenever the data
  // changes, so the animation runs once per play and then sits still. Nothing here loops.
  if (g.lastYl && g.lastYl[0] !== g.lastYl[1]) {
    marks += `<line class="swp" pathLength="1" x1="${X(g.lastYl[0])}" x2="${X(g.lastYl[1])}" y1="${H / 2}" y2="${H / 2}"/>`;
  }
  if (s.yl != null && g.poss) {
    const dir = g.poss === 'home' ? 1 : -1;
    const bx = X(s.yl);
    marks += `<line class="los" x1="${bx}" x2="${bx}" y1="1" y2="${H - 1}"/>`;
    if (s.dist > 0) {
      const toGoal = g.poss === 'home' ? 100 - s.yl : s.yl;
      const fd = s.dist >= toGoal ? (g.poss === 'home' ? 110 : 10) : bx + dir * s.dist;
      marks += `<line class="fd" x1="${fd}" x2="${fd}" y1="1" y2="${H - 1}"/>`;
    }
    const cy = H / 2;
    marks += `<path class="ball" d="M${bx - dir * 2.2},${cy - 1.6} L${bx + dir * 1.6},${cy} L${bx - dir * 2.2},${cy + 1.6} z"/>`;
  }
  if (s.to) {
    const pips = (n, x0, d) => Array.from({ length: 3 }, (_, i) => `<circle class="to${i < n ? '' : ' off'}" cx="${x0 + d * i * 2.6}" cy="2.4" r=".75"/>`).join('');
    marks += pips(s.to[0], 12.5, 1) + pips(s.to[1], 117.5, -1);
  }
  const ez = (t, x) => `<rect class="ez" x="${x}" y="0" width="10" height="${H}" rx="${x ? 0 : 1.5}" fill="${esc(t.color || 'var(--ink)')}"/><text class="ezl" x="${x + 5}" y="${H / 2}">${esc(t.abbr)}</text>`;
  return `<svg class="fieldv${s.rz ? ' rz' : ''}" viewBox="0 0 120 ${H}" role="img" aria-label="${esc([s.text, g.last].filter(Boolean).join('. ') || 'Field')}">
    <rect class="turf" x="0" y="0" width="120" height="${H}" rx="1.5"/>${ez(g.home, 0)}${ez(g.away, 110)}${lines}${nums}${marks}</svg>`;
}

function sparkSVG(pts, w = 64, h = 22) {
  if (!pts || pts.length < 2) return '';
  const vs = pts.map((p) => p[1]);
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const span = hi - lo || 1;
  const X = (i) => (2 + (i * (w - 4)) / (pts.length - 1)).toFixed(1);
  const Y = (v) => (hi === lo ? h / 2 : 2 + ((hi - v) / span) * (h - 4)).toFixed(1);
  const d = pts.map((p, i) => `${X(i)},${Y(p[1])}`).join(' ');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${d}"/><circle class="o" cx="${X(0)}" cy="${Y(pts[0][1])}" r="2"/><circle cx="${X(pts.length - 1)}" cy="${Y(pts.at(-1)[1])}" r="2.5"/></svg>`;
}

const moveWord = { steam: 'Steam', key: 'Key number', flip: 'Favorite flipped', move: 'Big move' };
// "Steam" only for a move the server confirmed across two independent feeds (lib/lines.js); older records and a
// single feed refreshing several books at once read as a plain line move.
const isSteam = (m) => m?.kind === 'steam' && m.verified === true;
const moveKicker = (m) => (isSteam(m) ? `Steam · ${m.books?.length || 3} books, ${m.sources?.length || 2} feeds` : m?.kind === 'steam' ? `Line move · ${m.books?.length || 3} books` : moveWord[m?.kind] || 'Line move');
// Where that market is now, across the books: how many sit at the moved-to number, and where the sharp books are.
function moveNow(m, g) {
  if (!g || !g.books || (m.mkt !== 's' && m.mkt !== 't')) return null;
  const vals = Object.entries(g.books).filter(([k, L]) => k !== 'cons' && k !== 'open' && L && L[m.mkt] != null && quoteCanAct(L, g, m.mkt, m.mkt === 't' ? 'over' : 'home')).map(([k, L]) => [k, L[m.mkt]]);
  if (!vals.length) return null;
  const at = vals.filter(([, v]) => v === m.to).length;
  const sharp = ['pin', 'circa'].map((k) => vals.find(([b]) => b === k)).filter(Boolean);
  const fmt = (v) => (m.mkt === 't' ? fmtTot(v) : fmtPts(v));
  const counts = new Map(); for (const [, v] of vals) counts.set(v, (counts.get(v) || 0) + 1);
  const common = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  return { at, of: vals.length, holds: at * 2 >= vals.length, common, text: `Now ${fmt(m.to)} at ${at} of ${vals.length} books${common !== m.to ? ` · most at ${fmt(common)}` : ''}${sharp.length ? ` · ${sharp.map(([k, v]) => `${bookName(k)} ${fmt(v)}`).join(', ')}` : ''}` };
}
function moveText(m, g) {
  const abbr = (side) => (g ? g[side].abbr : side === 'home' ? m.home : m.away);
  if (m.mkt === 't') return { title: `Total ${m.dir === 'over' ? 'up' : 'down'} to ${fmtTot(m.to)}`, from: fmtTot(m.from), to: fmtTot(m.to) };
  const fav = (v) => (v < 0 ? 'home' : 'away');
  const line = (v) => (v === 0 ? 'PK' : `${abbr(fav(v))} ${fmtPts(-Math.abs(v))}`);
  const toward = g ? teamName(g[m.dir]) : abbr(m.dir);
  const title = m.kind === 'flip' ? `${g ? teamName(g[fav(m.to)]) : abbr(fav(m.to))} now favored`
    : m.kind === 'key' ? `${m.onto ? 'Onto' : 'Through'} ${m.key}, toward ${toward}` : `Moving toward ${toward}`;
  return { title, from: line(m.from), to: line(m.to) };
}
function ago(t) {
  const m = Math.round((serverNow() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 36 * 60) return `${Math.round(m / 60)} hr ago`;
  return `${Math.round(m / 1440)} days ago`;
}

;
/* js/integrity.js */
'use strict';
/* CLV Integrity v1. Poll/receipt time is never proof of quote freshness. */
const INTEGRITY_DEFAULTS = { pregame_ms: 600000, live_ms: 30000, aging_ratio: 0.5 };
function quoteEvidence(L, mkt, side) {
  if (mkt && side) return L?.integrity?.[mkt]?.[side] || (L?.snapshot_id && L.market_type === mkt && L.selection === side ? L : null);
  return L || null;
}
function quoteFreshness(L, g = null, mkt = null, side = null) {
  const q = quoteEvidence(L, mkt, side);
  const raw = q?.freshness ?? L?.freshness;
  const related = q === L && !mkt ? Object.values(L?.integrity || {}).flatMap(sides => Object.values(sides)) : [];
  const hasEvidence = q?.snapshot_id && q.validation_status === 'VALID' || related.length > 0 && related.every(row => row.snapshot_id && row.validation_status === 'VALID');
  const supplied = typeof raw === 'string' ? raw : raw?.status;
  const status = String(q?.market_status || L?.market_status || '').toUpperCase();
  if (['SUSPENDED', 'REMOVED', 'CLOSED', 'INACTIVE'].includes(status) || supplied === 'SUSPENDED') return { status: 'SUSPENDED', age_ms: null };
  if (q?.conflict || q?.validation_status === 'SOURCE_CONFLICT' || ['CONFLICTED', 'SOURCE_CONFLICT'].includes(supplied)) return { status: 'CONFLICTED', age_ms: null };
  const at = typeof q?.source_observed_at === 'number' ? q.source_observed_at : Date.parse(q?.source_observed_at);
  if (!q || !hasEvidence || L?.m || !Number.isFinite(at) || at > serverNow() || !['ACTIVE', 'OPEN', 'TRADING'].includes(status) || supplied === 'UNVERIFIED') return { status: 'UNVERIFIED', age_ms: null };
  if (g && !isFinal(g) && typeof q.is_live === 'boolean' && q.is_live !== isLive(g)) return { status: 'UNVERIFIED', age_ms: null };
  const cfg = { ...INTEGRITY_DEFAULTS, ...g?.integrity?.thresholds };
  const age = Math.max(0, serverNow() - at);
  const limit = (g ? isLive(g) : q.is_live) ? cfg.live_ms : cfg.pregame_ms;
  return { status: age > limit || supplied === 'STALE' ? 'STALE' : age >= limit * cfg.aging_ratio ? 'AGING' : 'FRESH', age_ms: age };
}
function quoteCanAct(L, g = null, mkt = null, side = null) {
  return ['FRESH', 'AGING'].includes(quoteFreshness(L, g, mkt, side).status);
}
function quotePairCanDevig(L, g, mkt) {
  const [a,b] = ['t','h1t','tt'].includes(mkt) ? ['over','under'] : ['home','away'];
  const qa = quoteEvidence(L,mkt,a), qb = quoteEvidence(L,mkt,b);
  if (!quoteCanAct(L,g,mkt,a) || !quoteCanAct(L,g,mkt,b) || !qa || !qb) return false;
  for (const key of ['canonical_event_id','canonical_market_key','market_type','period','sportsbook','source','source_observed_at']) {
    if (!qa[key] || qa[key] !== qb[key]) return false;
  }
  if (qa.pair_id !== qb.pair_id || qa.is_live !== qb.is_live) return false;
  const pa=sideOf(L,mkt,a), pb=sideOf(L,mkt,b);
  if (!pa || !pb || pa.odds !== qa.american_odds || pb.odds !== qb.american_odds) return false;
  if (mkt === 'ml') return qa.line_value == null && qb.line_value == null;
  if (pa.line !== qa.line_value || pb.line !== qb.line_value) return false;
  return ['s','h1s'].includes(mkt) ? qa.line_value === -qb.line_value : qa.line_value === qb.line_value;
}
function quoteSnapshotId(L, mkt, side) {
  return quoteEvidence(L, mkt, side)?.snapshot_id || L?.snapshot_ids?.[mkt]?.[side] || null;
}
function quoteIsDeliveryOnly(L, g, mkt, side) {
  const q = quoteEvidence(L, mkt, side);
  if (!q || L?.m || q.source !== 'sharp' || !q.snapshot_id || q.validation_status !== 'UNVERIFIED'
      || q.reason_code !== 'MISSING_SOURCE_TIMESTAMP' || q.source_observed_at != null
      || q.market_status !== 'active' || q.conflict || q.source_conflict || q.timestamp_conflict
      || typeof q.is_live !== 'boolean' || g && q.is_live !== isLive(g)) return false;
  const delivered = typeof q.provider_received_at === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/i.test(q.provider_received_at)
    ? Date.parse(q.provider_received_at) : NaN;
  if (!Number.isFinite(delivered) || delivered > serverNow() || !Number.isFinite(q.american_odds)
      || Math.abs(q.american_odds) < 100 || q.market_type !== 'ml' && !Number.isFinite(q.line_value)) return false;
  if (mkt && side && q !== L) {
    const price = sideOf(L, mkt, side);
    if (q.market_type !== mkt || q.selection !== side || !price || price.odds !== q.american_odds
        || mkt !== 'ml' && price.line !== q.line_value) return false;
  }
  return true;
}
function quoteStatusHTML(L, g, mkt, side) {
  const f = quoteFreshness(L, g, mkt, side);
  const feedOnly = f.status === 'UNVERIFIED' && quoteIsDeliveryOnly(L, g, mkt, side);
  const title = feedOnly ? 'Provider delivery time is known; sportsbook observation time is unavailable. Not eligible for verified CLV.' : 'Age is measured from source observation time';
  if(f.status==='FRESH')return '<small class="quote-status-dot" aria-label="Recent source quote" title="Recently observed by the source. Open source details for the exact time."></small>';
  return `<small class="integrity-fresh" data-state="${esc(f.status)}" title="${esc(title)}">${esc(feedOnly ? 'Feed quote' : ({AGING:'Aging',STALE:'Stale',SUSPENDED:'Suspended',CONFLICTED:'Conflict',UNVERIFIED:'Feed price'}[f.status] || f.status))}</small>`;
}
function canonicalResolution(g, mkt, side) {
  return g?.integrity?.markets?.[`${mkt}:${side}`] || g?.integrity?.markets?.[mkt]?.[side] || null;
}
function canonicalClose(g) {
  // g.close is only published by the canonical resolver. Old cached payloads have no evidence.
  if (!g?.integrity) return null;
  return g.close || null;
}
function integrityStatus(l) {
  return l?.integrity?.eligibility_status || l?.integrity?.status || 'MISSING_ENTRY_SNAPSHOT';
}
function integrityVerified(l) { return integrityStatus(l) === 'VERIFIED_CLV'; }
function integrityMetric(l, key, verifiedOnly = false) {
  if (!(verifiedOnly ? integrityVerified(l) : ['VERIFIED_CLV', 'PROVISIONAL_CLV'].includes(integrityStatus(l)))) return null;
  const v = l?.integrity?.[key];
  return Number.isFinite(v) ? v : null;
}
function integrityLocalInput(value) {
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0,19) : '';
}
function integrityUTC(value) {
  const n = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(n) ? new Date(n).toISOString().replace('T', ' ').replace('.000Z', ' UTC') : 'timestamp unavailable';
}
function integrityQuoteText(q, fallback = null) {
  if (!q && !fallback) return 'Unavailable';
  const row = q || fallback;
  const value = row.line_value ?? row.line;
  const odds = row.american_odds ?? row.odds;
  return [value != null ? String(value) : null, odds != null ? fmtOdds(odds) : 'price unavailable'].filter(Boolean).join(' · ');
}
function integrityShort(l) {
  const status = integrityStatus(l), pts = integrityMetric(l, 'line_clv_points');
  return `${status.replace(/_/g, ' ')}${pts == null ? '' : ` · ${pts > 0 ? '+' : ''}${pts} pts line CLV`}`;
}
function provenanceLabel(value, fallback = 'Unavailable') {
  const labels = {
    FRESH: 'Fresh', AGING: 'Aging', STALE: 'Stale', SUSPENDED: 'Suspended', UNVERIFIED: 'Feed price',
    CONFLICTED: 'Conflicting evidence', VERIFIED: 'Verified close', PROVISIONAL: 'Provisional close', UNAVAILABLE: 'Unavailable',
    EVENT_NOT_STARTED: 'Awaiting kickoff', VERIFIED_ACTUAL_START: 'Verified kickoff', SCHEDULED_START: 'Scheduled kickoff',
    ACTUAL_KICKOFF_UNAVAILABLE: 'Scheduled kickoff', VERIFIED_ACTUAL_KICKOFF: 'Verified actual kickoff',
    SOURCE_CONFLICT: 'Conflicting evidence', STALE_CLOSE: 'Closing quote too old', MISSING_CLOSE: 'Closing quote unavailable',
    POST_KICK_CONTAMINATION: 'Only post-kickoff quotes available', MISSING_KICKOFF_TIMESTAMP: 'Kickoff time unavailable',
    SUSPENDED_MARKET: 'Market suspended', REMOVED_MARKET: 'Market removed', MISSING_SOURCE_TIMESTAMP: 'Source time unavailable',
    INVALID_INTEGRITY_JOURNAL: 'Evidence history could not be verified', TIMESTAMP_CONFLICT: 'Conflicting timestamps'
  };
  return labels[value] || fallback;
}
function provenanceBook(key) {
  const known = { czr: 'Caesars', mgm: 'BetMGM', pin: 'Pinnacle', dk: 'DraftKings', fd: 'FanDuel', stn: 'Station', sp: 'South Point', wg: 'Westgate', circa: 'Circa', wynn: 'Wynn', cons: 'Market consensus' };
  return known[key] || (key ? bookName(key) : 'Sportsbook unavailable');
}
function provenanceSource(key) {
  return { sharp: 'WebSocket API', owls: 'Additional Coverage', vsin: 'VSiN', an: 'Action Network', an1: 'Action Network', pin: 'Pinnacle', espn: 'ESPN', manual: 'Manual entry' }[key] || key || 'Source unavailable';
}
function provenanceTime(value) {
  const n = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(n)) return '<span class="provenance-time">Time unavailable</span>';
  const d = new Date(n), iso = d.toISOString();
  const day = d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  return `<time class="provenance-time" datetime="${esc(iso)}" title="${esc(integrityUTC(value))}"><span>${esc(day)}</span><span>${iso.slice(11,16)} UTC</span></time>`;
}
function provenancePrice(q, market) {
  if (!q) return '<span class="provenance-missing">Unavailable</span>';
  const line = q.line_value ?? q.line, odds = q.american_odds ?? q.odds;
  const price = Number.isFinite(odds) ? fmtOdds(odds) : 'Price unavailable';
  if (market === 'ml') return `<span class="provenance-value">${esc(price)}</span>`;
  const number = !Number.isFinite(line) ? 'Line unavailable' : market === 's' && line === 0 ? 'PK' : market === 's' && line > 0 ? '+' + line : String(line).replace('-', '−');
  return `<span class="provenance-value">${esc(number)}</span><span class="provenance-price">${esc(price)}</span>`;
}
function provenanceQuote(q, market, phase, status, emptyLabel = 'Unavailable') {
  const tone = ['FRESH','VERIFIED'].includes(status) ? 'good' : ['AGING','PROVISIONAL'].includes(status) ? 'caution' : ['STALE','SUSPENDED','CONFLICTED'].includes(status) ? 'warn' : 'neutral';
  return `<div class="provenance-quote${phase === 'Current' ? ' provenance-current' : ''}"><span class="provenance-phase">${phase}</span><div class="provenance-amount">${q ? provenancePrice(q, market) : `<span class="provenance-missing">${esc(emptyLabel)}</span>`}</div>${q ? `<span class="provenance-book">${esc(provenanceBook(q.sportsbook))}</span>` : ''}${status ? `<span class="provenance-status provenance-${tone}" data-status="${esc(status)}">${esc(provenanceLabel(status))}</span>` : ''}</div>`;
}
function integrityGamePanel(g) {
  const audit = [], rows = [['s','home',`${g.home?.abbr || 'Home'} spread`],['t','over','Total · Over'],['ml','home',`${g.home?.abbr || 'Home'} moneyline`]].map(([m,s,label]) => {
    const r = canonicalResolution(g,m,s);
    if (!r) return '';
    const rawFresh = typeof r.current_freshness === 'string' ? r.current_freshness : r.current_freshness?.status;
    // A suppressed current quote stays suppressed; retain its reason without promoting latest_snapshot.
    const fresh = r.current ? quoteFreshness(r.current,g).status : ['STALE','SUSPENDED','CONFLICTED'].includes(rawFresh) ? rawFresh : 'UNVERIFIED';
    const closeStatus = r.close_status || 'UNAVAILABLE';
    const pending = !r.close && r.reason_code === 'EVENT_NOT_STARTED';
    const reason = provenanceLabel(r.reason_code, 'Closing evidence unavailable');
    const basis = provenanceLabel(r.kickoff_basis, 'Scheduled kickoff');
    const currentSource = r.current ? `<div class="provenance-current-meta"><span>Current quote via ${esc(provenanceSource(r.current.source))}</span>${provenanceTime(r.current.source_observed_at)}</div>` : '';
    audit.push(`<div class="provenance-audit-market"><h4>${esc(label)}</h4><dl>${[['Opening',r.open],['Current',r.current],['Close',r.close]].map(([phase,q]) => `<div><dt>${phase}</dt><dd>${q ? `${esc(integrityUTC(q.source_observed_at))}<br>${esc(provenanceBook(q.sportsbook))} · ${esc(provenanceSource(q.source))}<br><span class="provenance-id">Snapshot: ${esc(q.snapshot_id || 'unavailable')}</span>` : 'No eligible quote'}</dd></div>`).join('')}<div><dt>Closing check</dt><dd>${esc(basis)} · ${esc(reason)}<br><code>${esc(closeStatus)} · ${esc(r.kickoff_basis || 'UNAVAILABLE')} · ${esc(r.reason_code || 'MISSING_CLOSE')}</code></dd></div></dl></div>`);
    return `<article class="provenance-market"><h4>${esc(label)}</h4><div class="provenance-quotes">${provenanceQuote(r.open,m,'Opening',null)}${provenanceQuote(r.current,m,'Current',fresh)}${provenanceQuote(r.close,m,'Close',pending ? null : closeStatus,pending ? 'Awaiting kickoff' : provenanceLabel(closeStatus))}</div>${currentSource}${pending ? '' : `<p class="provenance-close-note">${esc(r.close ? closeStatus === 'VERIFIED' ? basis : basis + ' · ' + reason : reason)}</p>`}</article>`;
  }).filter(Boolean);
  return `<section class="card integrity-panel provenance-panel" aria-label="Market provenance"><header class="provenance-head"><div><p class="provenance-eyebrow">Quote history</p><h3>Market provenance</h3></div><span class="provenance-kind">Market history</span></header><p class="provenance-intro">Earliest recorded prices, current quotes and closing evidence. Earned CLV requires a timestamped entry snapshot.</p>${rows.length ? `<div class="provenance-markets">${rows.join('')}</div><details class="provenance-details"><summary>Source details<span aria-hidden="true">+</span></summary><div class="provenance-audit"><p>RETROSPECTIVE MARKET MOVE · Opening-to-current or opening-to-close movement describes market history. It is not earned CLV.</p>${audit.join('')}</div></details>` : '<div class="provenance-empty"><b>Quote history unavailable</b><p>These historical lines have no canonical quote evidence. Source, timing and closing status were not recorded for this entry.</p></div>'}</section>`;
}
const integritySignals = new Map();
function recordDisplayedSignal(g, e, model = 'edge-existing-v1') {
  if (!g || !e || !e.book || !e.mkt || !e.side) return 'UNAVAILABLE';
  const books = e.mkt.startsWith('h1') ? g.h1 : isLive(g) ? g.live : g.books;
  const L = books?.[e.book], q = quoteEvidence(L,e.mkt,e.side);
  const id = quoteSnapshotId(L,e.mkt,e.side);
  if (!id || !quoteCanAct(L,g,e.mkt,e.side)) return 'UNAVAILABLE';
  const px = sideOf(L,e.mkt,e.side);
  if (!px || px.odds !== e.odds || (e.mkt !== 'ml' && px.line !== e.line)) return 'UNAVAILABLE';
  const src = books?.[e.src], anchor = quoteEvidence(src,e.mkt,e.side);
  const featureAt = Math.max(Date.parse(q.source_observed_at) || 0, Date.parse(anchor?.source_observed_at) || 0);
  const at = serverNow();
  if (!featureAt || featureAt > at || !Number.isFinite(e.p)) return 'UNAVAILABLE';
  const key = `${model}|${id}|${e.p}|${e.ev}`;
  if (integritySignals.has(key)) return integritySignals.get(key);
  integritySignals.set(key, 'PENDING');
  // This timestamp records the feature set observed when the recommendation is displayed.
  // Original source timestamps remain on the referenced immutable quote.
  const body = { event_id: g.id, model_version: model, feature_version: 'observed-quotes-and-historical-keys-v1', prediction_created_at: new Date(at).toISOString(), features_as_of: new Date(at).toISOString(), entry_snapshot_id: id, predicted_probability: e.p, predicted_line: null, direction: e.side, strength: e.ev ?? null };
  api('/api/integrity/signals', { method: 'POST', body: JSON.stringify(body) }).then(result => {
    integritySignals.set(key, result?.signal?.signal_id ? 'RECORDED' : 'UNAVAILABLE');
    if (typeof invalidate === 'function') invalidate();
    if (S.sheet?.kind === 'slip' && typeof updateSlipCalc === 'function') updateSlipCalc();
  }).catch(() => {
    integritySignals.set(key, 'UNAVAILABLE');
    if (typeof invalidate === 'function') invalidate();
    if (S.sheet?.kind === 'slip' && typeof updateSlipCalc === 'function') updateSlipCalc();
  });
  return 'PENDING';
}

function signalEvidenceMessage(status) { return status === 'PENDING' ? 'Recommendation pending: saving immutable entry evidence.' : 'Recommendation unavailable: immutable signal evidence could not be saved.'; }

function sportsbookPrice(g,L,mkt,side,book,label,html) {
 if(typeof betHandoffCell!=='function'||!g||isFinal(g)||L?.m)return html;
 const q=quoteEvidence(L,mkt,side);if(!q||q.is_live!==isLive(g))return html;
 return betHandoffCell({...q,freshness:quoteFreshness(L,g,mkt,side).status},book,g.id,mkt,side,label,html);
}

;
/* js/live.js */
'use strict';
/* Pick Six — live data: the event stream, week loading, alerts and toasts. */

// ------------------------------------------------------------ render scheduling
let raf = 0;
function invalidate() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderAll(); }); }

// ------------------------------------------------------------ numbers you typed in at a window
/* The server sends what the feeds report, the same board for everyone. Numbers typed in at a counter belong
   to the device that typed them, so they're fetched separately and merged in here — one person at a window
   never moves a friend's screen. A typed number holds until that book's feed reports something newer. */
async function loadMine() {
  try { S.mine = (await (await fetch('api/manual')).json()) || {}; } catch { /* offline: the board still works */ }
}
function withMine(g) {
  const feed = g.feed || g.books || {};
  const mine = S.mine[g.id];
  const out = { ...g, feed };
  if (!mine || !Object.keys(mine).length) { out.books = feed; return out; }
  const books = { ...feed };
  for (const [k, L] of Object.entries(mine)) {
    if (!(books[k]?.seen > L.at)) books[k] = { ...L, m: true, src: 'you', seen: L.at };
  }
  out.books = books;
  return out;
}
// Re-merge one game everywhere it's shown, after you save or remove a number.
function repaintMine(gid) {
  for (const w of S.weeks.values()) { const g = w.games.get(gid); if (g) w.games.set(gid, withMine(g)); }
  if (S.game?.game?.id === gid) S.game.game = gameById(gid);
  invalidate();
}
// Your numbers can land after the first board does; fold them into whatever is already on screen.
function remergeMine() {
  for (const w of S.weeks.values()) for (const [id, g] of w.games) w.games.set(id, withMine(g));
  if (S.game?.game) S.game.game = gameById(S.game.game.id) || S.game.game;
  invalidate();
}

// ------------------------------------------------------------ weeks
// The stream sends games in the compact form of design/wire.js; plain games pass through unchanged.
function putWeek(w, meta = {}) {
  const prev = S.weeks.get(w.id);
  const games = new Map(w.games.map((g) => [g.id, withMine(typeof BoardWire !== 'undefined' ? BoardWire.unpackGame(g) : g)]));
  S.weeks.set(w.id, { meta: { id: w.id, season: w.season, type: w.type, week: w.week, label: w.label, detail: w.detail, ...meta }, games, moves: w.moves || [] });
  if (S.weekRequests?.get(w.id)?.status === 'error') S.weekRequests.delete(w.id);
  if (prev) for (const g of w.games) notePrices(prev.games.get(g.id), g);
}

function loadSnapshot(d) {
  S.snapshotLoaded = true;
  S.offset = d.now - Date.now();
  S.season = d.season;
  S.cal = d.cal || [];
  S.def = d.def;
  S.cur = d.cur;
  S.tracked = d.tracked || [];
  S.books = d.books || S.books;
  S.bets = d.bets || [];
  if (d.me) S.me = d.me;
  S.liveMs = d.liveMs || S.liveMs;
  if (d.week) putWeek(d.week, { tracked: true });
  if (!S.boardWeek || !S.weeks.has(S.boardWeek) && !S.weekRequests?.has(S.boardWeek)) S.boardWeek = S.def;
  S.moves = mergeMoves(d.week?.moves || [], S.moves);
  invalidate();
}
const mergeMoves = (a, b) => [...new Map([...a, ...b].map((m) => [m.id, m])).values()].sort((x, y) => y.t - x.t).slice(0, 120);

async function openWeek(id) {
  if (!id) return;
  const requests = S.weekRequests ||= new Map();
  const prior = requests.get(id);
  if (prior?.status === 'loading') { S.boardWeek = id; invalidate(); return prior.promise; }
  if (id === S.boardWeek && S.weeks.has(id) && prior?.status !== 'error') return;
  S.boardWeek = id;
  if (S.weeks.get(id)?.meta.tracked && prior?.status !== 'error') { invalidate(); return; }
  const c = S.cal.find((x) => x.id === id), season = S.season;
  const request = { status: 'loading', message: '', promise: null };
  requests.set(id, request);
  renderBoard();
  request.promise = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      if (!c || !Number.isInteger(c.type) || !Number.isInteger(c.week)) throw new Error('Week unavailable');
      const r = await fetch(`api/week?season=${season}&type=${c.type}&week=${c.week}`, { signal: controller.signal });
      const j = await r.json();
      if (!r.ok || j.week?.id !== id || !Array.isArray(j.week.games)) throw new Error('Week unavailable');
      if (S.season !== season) { requests.delete(id); return; }
      putWeek(j.week, { tracked: j.tracked });
      request.status = 'ready';
    } catch (e) {
      request.status = 'error';
      request.message = e.name === 'AbortError' ? 'The schedule took too long to respond. Try again.' : 'The schedule could not be loaded. Check your connection and try again.';
    } finally {
      clearTimeout(timeout);
      invalidate();
    }
  })();
  return request.promise;
}

// ------------------------------------------------------------ price flashes
// Remember each visible price so the board can flash the ones that just moved.
// Pregame, live and first-half prices are separate numbers, so each gets its own key.
const FLASH_MS = 2400;
const flashKey = (gid, src, book, m) => `${gid}|${src}|${book}|${m}`;
function notePrices(prev, g) {
  if (!prev) return;
  const now = Date.now();
  const diff = (src, cur, old, fields) => {
    for (const [k, L] of Object.entries(cur || {})) {
      const P = old?.[k];
      if (!P || !L) continue;
      for (const [m, a, b] of fields(P, L)) if (a !== b && !(a == null && b == null)) S.flashed.set(flashKey(g.id, src, k, m), now);
    }
  };
  const full = (P, L) => [['s', P.s, L.s], ['s', P.so?.[0], L.so?.[0]], ['t', P.t, L.t], ['t', P.to?.[0], L.to?.[0]], ['ml', P.ml?.[0], L.ml?.[0]], ['ml', P.ml?.[1], L.ml?.[1]]];
  diff('pre', g.books, prev.books, full);
  diff('live', g.live, prev.live, full);
  diff('h1', g.h1, prev.h1, (P, L) => [['h1s', P.s, L.s], ['h1s', P.so?.[0], L.so?.[0]], ['h1t', P.t, L.t], ['h1t', P.to?.[0], L.to?.[0]]]);
  // Redraw once the flash has run its course, so reduced-motion outlines clear on time.
  clearTimeout(notePrices.t);
  notePrices.t = setTimeout(invalidate, FLASH_MS + 50);
}
// Class and inline delay for a price cell. Redraws resume the animation where it was instead of restarting it.
function flashAttr(gid, src, book, m) {
  const at = S.flashed.get(flashKey(gid, src, book, m));
  const age = at == null ? Infinity : Date.now() - at;
  if (age >= FLASH_MS) { if (at != null) S.flashed.delete(flashKey(gid, src, book, m)); return { cls: '', style: '', label: '' }; }
  return { cls: ' tick', style: ` style="animation-delay:-${age}ms"`, label: 'just moved' };
}

// ------------------------------------------------------------ event stream
let es = null;
function connect() {
  es = new EventSource('api/stream');
  const on = (type, fn) => es.addEventListener(type, (m) => { S.lastMsg = Date.now(); S.connected = true; fn(JSON.parse(m.data)); });
  es.onopen = () => { S.connected = true; S.lastMsg = Date.now(); renderPill(); };
  es.onerror = () => { S.connected = false; renderPill(); };
  on('snapshot', loadSnapshot);
  on('tick', (d) => { S.offset = d.now - Date.now(); S.liveCount = d.live; S.at = d.at || S.at; renderPill(); renderFreshness(); });
  on('game', (packed) => {
    const g = typeof BoardWire !== 'undefined' ? BoardWire.unpackGame(packed) : packed;   // design/wire.js compact form
    const w = S.weeks.get(g.wk);
    if (!w) return;
    const prev = w.games.get(g.id);
    const cur = withMine(g);
    notePrices(prev, cur);
    w.games.set(cur.id, cur);
    if (prev) watchGame(prev, cur);
    if (S.game?.game?.id === cur.id) S.game.game = cur;
    document.dispatchEvent(new CustomEvent('hl:game', { detail: { prev, g: cur } }));
    invalidate();
  });
  // Clock-only updates (a book re-observed the same price): merge into the game we already hold.
  on('touch', (d) => {
    const w = S.weeks.get(d.wk), g = w?.games.get(d.id);
    if (!g) return;
    const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (k === 'id' || k === 'wk') continue; if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object') merge(a[k], v); else a[k] = v; } };
    merge(g, d);
    invalidate();
  });
  on('move', (m) => {
    S.moves = mergeMoves([m], S.moves);
    const w = S.weeks.get(m.wk);
    if (w) w.moves = mergeMoves([m], w.moves || []);
    announceMove(m);
    invalidate();
  });
  on('bets', (list) => { const before = S.bets; S.bets = list.filter((b) => !pendingDeletes.has(b.id)); settleAlerts(before, S.bets); invalidate(); });
}
function reconnect() {
  try { es?.close(); } catch { /* already closed */ }
  connect();
}
// Phones freeze background tabs; reconnect the moment the page is visible again.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (!S.connected || Date.now() - S.lastMsg > 20000)) reconnect();
});
window.addEventListener('pageshow', (ev) => { if (ev.persisted) reconnect(); });
setInterval(() => { if (Date.now() - S.lastMsg > 30000) { S.connected = false; renderPill(); reconnect(); } }, 10000);

// ------------------------------------------------------------ alerts
let audio = null;
function unlockAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { audio = null; } }
document.addEventListener('pointerdown', () => { if (S.alerts !== 'off') unlockAudio(); }, { passive: true });
// Two soft notes, like a sportsbook ticker: up for good news, down for a line move.
function chime(up = true) {
  if (!audio) return;
  const t0 = audio.currentTime;
  [0, 0.12].forEach((dt, i) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine';
    o.frequency.value = up ? [660, 880][i] : [740, 554][i];
    g.gain.setValueAtTime(0, t0 + dt);
    g.gain.linearRampToValueAtTime(0.12, t0 + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.35);
    o.connect(g).connect(audio.destination);
    o.start(t0 + dt);
    o.stop(t0 + dt + 0.4);
  });
}
function notify(title, body, tag) {
  if (document.visibilityState === 'visible' || !('Notification' in window) || Notification.permission !== 'granted') return;
  try { new Notification(title, { body, tag, icon: 'icons/icon-192.png' }); } catch { /* not allowed here */ }
}
// Toasts wait while you're reading or reaching for them.
function autoDismiss(el, ms) {
  let left = ms, t0 = Date.now(), timer = setTimeout(() => el.remove(), left);
  const pause = () => { clearTimeout(timer); left -= Date.now() - t0; };
  const resume = () => { t0 = Date.now(); clearTimeout(timer); timer = setTimeout(() => el.remove(), Math.max(1500, left)); };
  el.addEventListener('pointerenter', pause); el.addEventListener('pointerleave', resume);
  el.addEventListener('focusin', pause); el.addEventListener('focusout', resume);
}
function toastText(msg, action) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast text';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="undo" type="button">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { el.remove(); action.run(); };
  box.prepend(el);
  autoDismiss(el, action ? 6000 : 4000);
}
function toast({ logoUrl, kicker, title, line, win = false, open }) {
  const box = $('#toasts');
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'toast';
  el.innerHTML = `${logoUrl ? `<img src="${esc(logoUrl)}" alt="">` : '<span></span>'}<div><div class="t1${win ? ' w' : ''}">${win ? '' : '<span class="dot"></span>'}${esc(kicker)}</div><div class="t2">${esc(title)}</div><div class="t3">${esc(line || '')}</div></div>`;
  el.onclick = () => { el.remove(); if (open) openGame(open); };
  box.prepend(el);
  while (box.children.length > 3) box.lastChild.remove();
  autoDismiss(el, 8000);
}

const myGameIds = () => new Set(S.bets.filter((b) => b.status === 'open').flatMap((b) => b.legs.map((l) => l.gid)));
const followsGame = (g) => g && (S.follow.has(g.home.id) || S.follow.has(g.away.id));
function cares(gid) {
  if (S.alerts === 'all') return true;
  if (S.alerts !== 'mine') return false;
  return myGameIds().has(gid) || followsGame(gameById(gid));
}

function announceMove(m) {
  if (!cares(m.gid) || m.t < serverNow() - 5 * 60e3) return;
  const g = gameById(m.gid);
  const tx = moveText(m, g);
  const kicker = moveKicker(m);
  toast({ logoUrl: g?.[m.dir === 'home' || m.dir === 'away' ? m.dir : 'home']?.logo, kicker, title: tx.title, line: `${tx.from} → ${tx.to} · ${m.matchup || ''}`, open: m.gid });
  chime(false);
  notify(`${kicker}: ${tx.title}`, `${tx.from} → ${tx.to} · ${m.matchup || ''}`, m.id);
}

// Score and cover changes on games you have money on.
function watchGame(prev, g) {
  const legs = S.bets.filter((b) => b.status === 'open').flatMap((b) => b.legs.filter((l) => l.gid === g.id && l.state === 'open'));
  const kick = isPre(prev) && isLive(g);
  if (kick && (legs.length || (S.alerts !== 'off' && followsGame(g)))) {
    toast({ logoUrl: g.home.logo, kicker: 'Kickoff', title: `${g.away.abbr} @ ${g.home.abbr}`, line: closeOf(g)?.s != null ? `Canonical close ${favSide(g) ? `${g[favSide(g)].abbr} ${fmtPts(-Math.abs(closeOf(g).s))}` : 'PK'} · O/U ${fmtTot(closeOf(g).t)}` : '', open: g.id });
  }
  if (!legs.length || S.alerts === 'off') return;
  const scored = (prev.home.score ?? 0) !== (g.home.score ?? 0) || (prev.away.score ?? 0) !== (g.away.score ?? 0);
  for (const l of legs) {
    const a = legNow(prev, l), b = legNow(g, l);
    if (a == null || b == null) continue;
    if (scored && Math.sign(a) !== Math.sign(b)) {
      const winning = b > 0, push = b === 0;
      const kicker = push ? 'On the number · push' : winning ? 'Now covering' : 'Not covering';
      toast({ logoUrl: g[l.side === 'away' ? 'away' : 'home'].logo, kicker, title: `${l.label}`, line: `${g.away.abbr} ${g.away.score} · ${g.home.abbr} ${g.home.score} · ${clockLabel(g)}`, win: winning, open: g.id });
      if (!push) chime(winning);
      notify(`${kicker}: ${l.label}`, `${g.away.abbr} ${g.away.score} – ${g.home.abbr} ${g.home.score}, ${clockLabel(g)}`, `${g.id}-${l.label}`);
    }
  }
  if (!prev.sit?.rz && g.sit?.rz && legs.length) {
    const t = g[g.poss];
    toast({ logoUrl: t?.logo, kicker: 'Red zone', title: `${t?.abbr} at the ${g.sit.spot || 'red zone'}`, line: `${g.sit.short || ''} · ${clockLabel(g)} · you have ${plural(legs.length, 'bet')} here`, open: g.id });
  }
}

function settleAlerts(before, after) {
  const was = new Map(before.map((b) => [b.id, b.status]));
  for (const b of after) {
    if (was.get(b.id) !== 'open' || b.status === 'open') continue;
    const win = b.status === 'won';
    const label = b.legs.length > 1 ? `${b.legs.length}-leg parlay` : b.legs[0].label;
    toast({ kicker: b.status === 'won' ? 'Winner' : b.status === 'lost' ? 'Lost' : b.status === 'push' ? 'Push' : 'Void', title: label, line: `${fmtMoney(b.net, true)} · ${b.book || ''}`, win });
    if (S.alerts !== 'off') { chime(win); notify(`${b.status === 'won' ? 'Winner' : 'Graded'}: ${label}`, fmtMoney(b.net, true), `bet-${b.id}`); }
  }
}

// ------------------------------------------------------------ server calls
async function api(path, opts = {}) {
  const r = await fetch(path.replace(/^\//, ''), { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
async function loadKeys() {
  if (S.keys) return S.keys;
  try { S.keys = await api('/api/keys'); } catch { S.keys = null; }
  return S.keys;
}

;
/* js/views.js */
'use strict';
/* Pick Six — the four tabs: Live, Board, My bets, Tools. */

function renderAll() {
  renderPill();
  renderNav();
  renderTray();
  // While a sheet covers the screen, leave the tab underneath alone: on a full Sunday the board is thousands of nodes and
  // rebuilding it on every live update froze phones mid-tap (and got the app restarted). closeSheet() catches up.
  if (S.sheet && dlg().open && renderAll.drawn === S.tab) { refreshSheet(); return; }
  renderAll.drawn = S.tab; // each tab still draws once, so a sheet opened at start-up has something behind it
  if (S.tab === 'live') renderLive();
  if (S.tab === 'board') renderBoard();
  if (S.tab === 'bets') renderBets();
  if (S.tab === 'tools') renderTools();
  if (S.tab === 'admin' && typeof renderAdmin === 'function') renderAdmin();
  renderFoot();
  if (S.sheet) refreshSheet();
}

// ------------------------------------------------------------ top bar
function renderPill() {
  const pill = $('#livePill');
  const n = liveGames().length;
  pill.classList.toggle('stale', !S.connected);
  $('#liveText').textContent = !S.connected ? 'Reconnecting' : n ? `Live · ${plural(n, 'game')}` : 'Up to date';
  pill.querySelector('.dot').classList.toggle('pulse', S.connected && n > 0);
}
function renderNav() {
  // The Group tab appears only for whoever runs the board, and only when the board is shared at all.
  const admin = typeof canAdmin === 'function' && canAdmin();
  for (const id of ['#adminTab', '#adminNav']) { const el = $(id); if (el) el.hidden = !admin; }
  const open = S.bets.filter((b) => b.status === 'open');
  const live = open.filter((b) => b.legs.some((l) => isLive(gameById(l.gid)))).length;
  for (const id of ['#betBadge', '#betBadgeD']) {
    const el = $(id);
    el.hidden = !live;
    el.textContent = live;
  }
}

// ------------------------------------------------------------ shared selectors
const allGames = () => [...new Map([...S.weeks.values()].filter((w) => S.tracked.includes(w.meta.id)).flatMap((w) => [...w.games.values()]).map((g) => [g.id, g])).values()];
const liveGames = () => allGames().filter(isLive);
const todayGames = () => allGames().filter((g) => g.day === todayET() || isLive(g));
const openLegs = () => S.bets.filter((b) => b.status === 'open').flatMap((b) => b.legs.map((l) => ({ ...l, bet: b })));

// Covered or not, from the closing line: "ALA covered", "Over".
function atsResult(g) {
  const c = closeOf(g);
  if (!isFinal(g) || !c) return null;
  const out = {};
  if (c.s != null) {
    const m = (g.home.score - g.away.score) + c.s;
    out.side = m > 0 ? 'home' : m < 0 ? 'away' : null;
    out.s = m === 0 ? 'Push' : `${g[out.side].abbr} covered`;
    const fav = c.s < 0 ? 'home' : c.s > 0 ? 'away' : null;
    out.favCovered = fav ? out.side === fav : null;
  }
  if (c.t != null) {
    const t = g.home.score + g.away.score;
    out.t = t > c.t ? 'Over' : t < c.t ? 'Under' : 'Push';
  }
  return out;
}

// The favorite's number, "ALA −19.5".
function favLine(g, L = g.mkt) {
  if (!L || L.s == null) return '—';
  if (L.s === 0) return 'PK';
  const f = L.s < 0 ? g.home : g.away;
  return `${f.abbr} ${fmtPts(-Math.abs(L.s))}`;
}

// How exciting a live game is right now, for picking the hero.
function drama(g) {
  const p = g.prob?.home ?? 0.5;
  const close = 1 - Math.abs(p - 0.5) * 2;
  const late = 1 - remaining(g);
  const ranked = (g.home.rank || g.away.rank) ? 0.35 : 0;
  const mine = openLegs().some((l) => l.gid === g.id) ? 3 : 0;
  const pop = Math.log10((g.tickets || 10) + 1) / 8;
  return close * 1.4 + late * 0.8 + ranked + pop + mine;
}

// ------------------------------------------------------------ LIVE
function renderLive() {
  const games = todayGames();
  const live = games.filter(isLive).sort((a, b) => drama(b) - drama(a));
  const pre = games.filter(isPre).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const done = games.filter(isFinal);
  const W = defWeek();
  const scheduleReady = Boolean(W || S.snapshotLoaded);

  // headline
  const next = pre[0] || allGames().filter(isPre).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  if (live.length) {
    $('#headline').textContent = `${plural(live.length, 'game')} live`;
    $('#subline').textContent = [pre.length && `${pre.length} more kick off today`, next && `next at ${timeLabel(next.start)}`, done.length && `${done.length} final`].filter(Boolean).join(' · ');
  } else if (pre.length) {
    $('#headline').textContent = `${plural(games.length, 'game')} today`;
    $('#subline').textContent = `First kickoff ${timeLabel(pre[0].start)} · ${W?.meta.label || ''}`;
  } else if (done.length) {
    $('#headline').textContent = 'All final today';
    $('#subline').textContent = next ? `Next kickoff ${dayLabel(next.start)} ${timeLabel(next.start)} · ${gameById(next.id)?.wk === S.def ? W?.meta.label : 'next week'}` : 'No upcoming games in the loaded schedule.';
  } else {
    $('#headline').textContent = next ? `${W?.meta.label || 'This week'}` : 'NFL';
    $('#subline').textContent = next ? `No games today. Next kickoff ${dayLabel(next.start, true)}, ${timeLabel(next.start)}.` : scheduleReady ? 'No upcoming games in the loaded schedule. Browse other weeks on the Board.' : S.connected ? 'Loading the schedule…' : 'Connecting to the schedule…';
  }

  // desktop numbers next to the headline
  const g8 = glanceNumbers(games);
  $('#glanceTop').innerHTML = [
    ['Live now', live.length, ''],
    ['Favorites ATS', g8.fav, g8.favSub],
    ['Overs', g8.over, g8.overSub],
  ].map(([l, v, s]) => `<div><div class="v num">${v}</div><div class="l">${esc(l)}${s ? ` · ${esc(s)}` : ''}</div></div>`).join('');

  renderMoveCards();
  if (typeof edgeLive === 'function' && !(typeof limBreak === 'function' && limBreak())) edgeLive(); // Edge Finder: top edges on the Live tab (edge.js)
  else $('#edgeTop')?.remove(); // hidden while you're taking a break (limits.js)
  if (typeof vasRenderLive === 'function') vasRenderLive(); // VAS live triggers (vas.js)
  renderHero(live, pre);
  renderHeroSide();

  // scores strip
  const strip = [...live, ...pre, ...done.sort((a, b) => Date.parse(b.start) - Date.parse(a.start))];
  $('#scoreMeta').textContent = strip.length ? `All ${strip.length} ›` : 'Board ›';
  $('#strip').innerHTML = strip.length ? strip.slice(0, 40).map(stripCard).join('') : `<div class="gm" style="width:auto" role="status"><div class="gm-h">${scheduleReady ? 'No games today' : 'Loading the schedule'}</div><div class="muted" style="font-size:13px">${scheduleReady ? 'Browse other weeks on the Board.' : 'Waiting for the schedule feed.'}</div></div>`;

  // on the field
  $('#liveSec').hidden = !live.length;
  $('#liveMeta').textContent = live.length ? `${live.filter((g) => g.sit?.rz).length ? `${live.filter((g) => g.sit?.rz).length} in the red zone · ` : ''}updates every ${Math.round(S.liveMs / 1000)}s` : '';
  $('#liveCards').innerHTML = live.map(liveCard).join('');

  // glance (phone)
  $('#glance').innerHTML = [
    [g8.fav, 'Favorites ATS', g8.favSub || 'Against the closing spread'],
    [g8.over, 'Overs', g8.overSub || 'Against the closing total'],
    [g8.upset, 'Biggest upset', g8.upsetSub],
    [g8.move, 'Biggest move', g8.moveSub],
  ].map(([v, l, s]) => `<div><div class="v num">${v}</div><div class="l">${esc(l)}</div><div class="s">${esc(s || '')}</div></div>`).join('');

  renderLearn();
}

function glanceNumbers(games) {
  const fin = games.filter(isFinal).map((g) => ({ g, r: atsResult(g) })).filter((x) => x.r);
  const fw = fin.filter((x) => x.r.favCovered === true).length, fl = fin.filter((x) => x.r.favCovered === false).length;
  const ov = fin.filter((x) => x.r.t === 'Over').length, un = fin.filter((x) => x.r.t === 'Under').length;
  // biggest upset: the longest moneyline underdog that won today
  let upset = null;
  for (const { g } of fin) {
    const c = closeOf(g);
    if (!c?.ml) continue;
    const winner = g.home.score > g.away.score ? 'home' : 'away';
    const o = winner === 'home' ? c.ml[0] : c.ml[1];
    if (o > 0 && (!upset || o > upset.o)) upset = { o, g, winner };
  }
  // biggest move this week, open to now
  let move = null;
  for (const g of defWeek() ? [...defWeek().games.values()] : []) {
    if (g.open?.s == null || g.mkt?.s == null) continue;
    const d = Math.abs(g.mkt.s - g.open.s);
    if (!move || d > move.d) move = { d, g };
  }
  return {
    fav: fin.length ? `${fw}–${fl}` : '—', favSub: fin.length ? `${plural(fin.length, 'final')}` : 'No finals yet',
    over: fin.length ? `${ov}–${un}` : '—', overSub: fin.length ? `Over–under` : '',
    upset: upset ? fmtOdds(upset.o) : '—', upsetSub: upset ? `${upset.g[upset.winner].abbr} beat ${upset.g[upset.winner === 'home' ? 'away' : 'home'].abbr}` : 'None yet',
    move: move ? `${trim(move.d)}` : '—', moveSub: move ? `${move.g.away.abbr} @ ${move.g.home.abbr}: ${fmtPts(move.g.open.s)} → ${fmtPts(move.g.mkt.s)} (home)` : '',
  };
}

// The early signal: a line that just moved. Shows for 20 minutes.
function renderMoveCards() {
  const seen = new Set();
  const fresh = S.moves.filter((m) => serverNow() - m.t < 20 * 60e3 && gameById(m.gid) && isPre(gameById(m.gid)))
    .sort((a, b) => isSteam(b) - isSteam(a) || b.t - a.t)
    .filter((m) => { const k = `${m.gid}|${m.mkt}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 2);
  $('#moveSlot').innerHTML = fresh.map((m) => {
    const g = gameById(m.gid);
    const tx = moveText(m, g);
    const kicker = moveKicker(m), now = moveNow(m, g);
    const t = m.dir === 'over' || m.dir === 'under' ? null : g[m.dir];
    return `<button class="card mv${isSteam(m) ? ' is-steam' : ' is-move'}" type="button" data-open="${g.id}">
      <div class="mv-top"><span class="lab"><span class="dot pulse"></span>${esc(kicker)}</span><span class="muted">${esc(ago(m.t))}</span></div>
      <div class="mv-main">${t ? logo(t, 'logo') : ''}<div class="who"><b>${esc(tx.title)}</b><span>${esc(g.away.short)} @ ${esc(g.home.short)} · ${esc(dayLabel(g.start))} ${esc(timeLabel(g.start))}</span></div>
        <div class="mv-num num"><s>${esc(tx.from.replace(/^[A-Z&]+ /, ''))}</s>${esc(tx.to.replace(/^[A-Z&]+ /, ''))}</div></div>
      <div class="mv-foot"><span>${m.books?.length ? `Moved: ${esc(m.books.map(bookName).join(', '))}` : 'Market consensus'}${now ? `<br><span class="mv-now${now.holds ? '' : ' is-split'}">${esc(now.text)}</span>` : ''}</span><span>${esc(m.mkt === 't' ? 'Total' : 'Spread')} ${ICON.chev}</span></div>
      <div class="wait"></div></button>`;
  }).join('');
}

function renderHero(live, pre) {
  const hero = $('#hero');
  const myLive = openLegs().filter((l) => isLive(gameById(l.gid)));
  if (myLive.length) {
    // Your sweat: every live leg, most urgent first.
    const rows = myLive.map((l) => ({ l, g: gameById(l.gid), now: legNow(gameById(l.gid), l) })).sort((a, b) => Math.abs(a.now) - Math.abs(b.now));
    hero.innerHTML = `<div class="hero-lab"><b><span class="dot pulse"></span>Your sweat</b><button type="button" class="sweat-open" data-sweat-open>${plural(myLive.length, 'live bet')} · Sweat mode ${ICON.chev}</button></div>
      <div class="card hcard">${rows.map(({ l, g, now }) => sweatRow(l, g, now)).join('')}</div>`;
    return;
  }
  const g = live[0];
  if (g) { hero.innerHTML = heroLive(g); return; }
  const up = pre.slice(0, 12).sort((a, b) => interest(b) - interest(a))[0] || allGames().filter(isPre).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  hero.innerHTML = up ? heroPre(up) : '';
}
const interest = (g) => (g.home.rank ? 30 - g.home.rank : 0) + (g.away.rank ? 30 - g.away.rank : 0) + Math.log10((g.tickets || 1) + 1) * 4 - Date.parse(g.start) / 3.6e6 / 6;

function sweatRow(l, g, now) {
  const p = coverChance(g, l);
  const win = now > 0;
  const pos = clamp(50 + (now / 28) * 50, 2, 98);
  return `<div class="bet-leg" data-open="${g.id}">
    <div class="leg-h">${esc(l.label)} <span class="cov ${now > 0 ? 'win' : now < 0 ? 'lose' : 'push'}">${now > 0 ? `Covering by ${trim(now)}` : now < 0 ? `Needs ${trim(-now + (Number.isInteger(l.line) ? 1 : 0.5))}` : 'Push right now'}</span></div>
    <div class="leg-s"><span>${esc(g.away.abbr)} <b>${g.away.score}</b> · ${esc(g.home.abbr)} <b>${g.home.score}</b> · ${esc(clockLabel(g))}${g.sit?.rz ? ' · <b class="rz">Red zone</b>' : ''}</span><span>${p != null ? `${fmtPct(p)} to cash <i class="info" title="Estimate from the live line and time left">i</i>` : ''}</span></div>
    <div class="prog"><i class="${win ? 'win' : ''}" style="${now >= 0 ? `left:50%;width:${pos - 50}%` : `left:${pos}%;width:${50 - pos}%`}"></i><b></b></div>
  </div>`;
}

function heroLive(g) {
  const fav = favSide(g) || 'home';
  const c = closeOf(g);
  const favLineClose = lineFor(g, fav, c);
  const cover = favLineClose == null ? null : margin(g, fav) + favLineClose;
  const lv = g.live?.cons || g.live?.dk;
  const pts = (g.home.score ?? 0) + (g.away.score ?? 0);
  const played = 1 - remaining(g);
  const pace = played > 0.2 ? Math.round(pts / played) : null;
  const ph = g.prob?.home;
  const lead = (g.home.score ?? 0) === (g.away.score ?? 0) ? null : (g.home.score > g.away.score ? 'home' : 'away');
  const favT = g[fav];
  const say = [];
  const m = Math.abs(margin(g, 'home'));
  say.push(lead ? `${teamName(g[lead])} leads by ${m}${g.half ? ' at the half' : g.period ? ` in the ${quarter(g.period)}` : ''}.` : 'Tied.');
  if (cover != null) say.push(`At ${fmtPts(favLineClose)}, ${teamName(favT)} ${cover > 0 ? `is covering by ${trim(cover)}` : cover < 0 ? `needs ${trim(-cover)} more to cover` : 'is sitting on a push'}.`);
  if (lv?.s != null) say.push(`The live market has it ${favLine(g, lv)}.`);
  const tot = c?.t != null ? `Total ${pts} so far${pace ? `, on pace for ${pace}` : ''} against a close of ${fmtTot(c.t)}.` : '';
  return `<div class="hero-lab"><b><span class="dot pulse"></span>Game of the moment</b><span>${esc([g.tv, g.home.conf === g.away.conf ? g.home.conf : null].filter(Boolean).join(' · '))}</span></div>
  <button class="card hcard" type="button" data-open="${g.id}">
    ${scoreboard(g)}
    ${fieldSVG(g, true)}
    <div class="situ"><span>${g.sit?.text ? `<b>${esc(g.sit.text)}</b>` : esc(g.last ? g.last.slice(0, 80) : '')}</span>${g.sit?.rz ? '<span class="rz">Red zone</span>' : `<span>${esc(g.poss ? `${g[g.poss].abbr} ball` : '')}</span>`}</div>
    <div class="big3">
      <div><div class="v num">${cover == null ? '—' : cover === 0 ? 'Push' : `${trim(Math.abs(cover))}<small>${cover > 0 ? 'ahead' : 'short'}</small>`}</div><div class="l">${esc(favT.abbr)} ${esc(fmtPts(favLineClose))} at the close</div></div>
      <div><div class="v num">${lv?.s != null ? esc(fmtPts(-Math.abs(lv.s))) : '—'}</div><div class="l">Live line${lv?.s != null ? ` (${esc(lv.s < 0 ? g.home.abbr : g.away.abbr)})` : ''}</div></div>
      <div><div class="v num">${ph == null ? '—' : fmtPct(ph >= 0.5 ? ph : 1 - ph)}</div><div class="l">${ph == null ? 'Win chance' : `${esc(g[ph >= 0.5 ? 'home' : 'away'].abbr)} win chance`}</div></div>
    </div>
    ${ph != null ? `<div class="wpb"><i style="width:${(1 - ph) * 100}%"></i></div><div class="wpl"><span><b>${esc(g.away.abbr)}</b> ${fmtPct(1 - ph)}</span><span>${fmtPct(ph)} <b>${esc(g.home.abbr)}</b></span></div>` : ''}
    <p class="say">${esc(say.join(' '))}<span class="muted">${esc(tot)}</span></p>
  </button>`;
}

function heroPre(g) {
  const m = g.mkt, o = g.open;
  const fav = favSide(g);
  const moved = o?.s != null && m?.s != null ? m.s - o.s : null;
  const sig = signals(g)[0];
  const w = g.wx || {};
  return `<div class="hero-lab"><b>Up next</b><span>${esc(dayLabel(g.start))} ${esc(timeLabel(g.start))}${g.tv ? ` · ${esc(g.tv)}` : ''}</span></div>
  <button class="card hcard" type="button" data-open="${g.id}">
    ${scoreboard(g)}
    <div class="big3">
      <div><div class="v num">${m?.s == null ? '—' : m.s === 0 ? 'PK' : esc(fmtPts(-Math.abs(m.s)))}</div><div class="l">${fav ? `${esc(g[fav].abbr)} spread` : 'Spread'}${o?.s != null ? ` · opened ${esc(fmtPts(-Math.abs(o.s)))}` : ''}</div></div>
      <div><div class="v num">${fmtTot(m?.t)}</div><div class="l">Total${o?.t != null ? ` · opened ${fmtTot(o.t)}` : ''}</div></div>
      <div><div class="v num">${g.splits?.s?.tix != null ? `${Math.max(g.splits.s.tix, 100 - g.splits.s.tix)}%` : '—'}</div><div class="l">${g.splits?.s?.tix != null ? `of tickets on ${esc(g[g.splits.s.tix >= 50 ? 'home' : 'away'].abbr)}` : 'Tickets'}</div></div>
    </div>
    <p class="say">${esc(fav ? spreadWords(g[fav], -Math.abs(m.s)) : m?.s === 0 ? 'Pick\'em.' : '')} ${moved ? esc(`The line has moved ${trim(Math.abs(moved))} toward ${teamName(moved < 0 ? g.home : g.away)} since it opened.`) : ''}
      <span class="muted">${sig ? sig.text.replace(/<[^>]+>/g, '') : ''}${w.wind != null && w.wind >= 12 ? ` Wind ${w.wind} mph, gusts ${w.gust}.` : ''}</span></p>
  </button>`;
}

function scoreboard(g) {
  const tm = (t, side) => {
    const other = side === 'home' ? g.away : g.home;
    const trail = !isPre(g) && (t.score ?? 0) < (other.score ?? 0);
    return `<div class="t ${side === 'home' ? 'h' : ''}${trail ? ' trail' : ''}">${logo(t)}<div style="min-width:0"><div class="nm">${rankTag(t)}${esc(teamName(t))}${g.poss === side ? '<span class="poss-dot"></span>' : ''}</div><div class="rc">${esc(t.rec || '')}${rotOf(g, side) ? ` · ${rotOf(g, side)}` : ''}</div></div>${isPre(g) ? '' : `<div class="sc num">${t.score ?? 0}</div>`}</div>`;
  };
  return `<div class="sb">${tm(g.away, 'away')}<div class="mid"><b>${isLive(g) ? '<span class="dot pulse"></span>' : ''}${esc(clockLabel(g))}</b>${isPre(g) ? esc(dayLabel(g.start)) : ''}</div>${tm(g.home, 'home')}</div>`;
}

function renderHeroSide() {
  const side = $('#heroSide');
  const moves = S.moves.filter((m) => gameById(m.gid) && isPre(gameById(m.gid))).slice(0, 6);
  const sigs = allGames().filter(isPre).map((g) => ({ g, s: signals(g) })).filter((x) => x.s.length).sort((a, b) => Date.parse(a.g.start) - Date.parse(b.g.start)).slice(0, 4);
  side.innerHTML = `
    <section><div class="sec-h" style="margin-bottom:12px"><h2 style="font-size:17px">Line moves</h2><span class="more" style="font-size:13px">${moves.length ? 'Newest first' : ''}</span></div>
      <div class="card list">${moves.length ? moves.map((m) => {
        const g = gameById(m.gid), tx = moveText(m, g);
        return `<div class="li" data-open="${g.id}">${isSteam(m) ? '<span class="tag hot">Steam</span>' : `<span class="tag">${esc(m.kind === 'key' ? `Key ${m.key}` : m.kind === 'flip' ? 'Flip' : 'Move')}</span>`}<div><div>${esc(tx.title)}</div><div class="m">${esc(g.away.abbr)} @ ${esc(g.home.abbr)} · ${esc(ago(m.t))}</div></div><div class="v num">${esc(tx.to)}</div></div>`;
      }).join('') : '<div class="empty" style="padding:24px 16px;font-size:13px"><b style="font-size:15px">Quiet so far</b>Steam, key-number crossings and big moves show up here the moment they happen.</div>'}</div></section>
    ${sigs.length ? `<section><div class="sec-h" style="margin-bottom:12px"><h2 style="font-size:17px">Sharp signals</h2><span class="more" style="font-size:13px">Splits vs movement</span></div>
      <div class="card list">${sigs.map(({ g, s }) => `<div class="li" data-open="${g.id}" style="grid-template-columns:1fr auto"><div><div style="font-weight:600">${esc(g.away.abbr)} @ ${esc(g.home.abbr)} <span class="m">· ${esc(dayLabel(g.start))} ${esc(timeLabel(g.start))}</span></div><div class="m" style="margin-top:2px">${s[0].text.replace(/<[^>]+>/g, '')}</div></div><div class="v num">${esc(favLine(g))}</div></div>`).join('')}</div></section>` : ''}`;
}

function stripCard(g) {
  const r = atsResult(g);
  const lead = (g.home.score ?? 0) > (g.away.score ?? 0) ? 'home' : 'away';
  const row = (t, side) => `<div class="gm-r${!isPre(g) && lead !== side && g.home.score !== g.away.score ? ' lose' : ''}">${logo(t)}${rankTag(t)}${esc(t.abbr)}${g.poss === side && isLive(g) ? '<span class="poss-dot"></span>' : ''}<b class="num">${isPre(g) ? '' : t.score ?? ''}</b></div>`;
  let foot;
  if (isFinal(g) && r) foot = `<b>${esc(r.s || '')}</b><span>${esc(r.t || '')}</span>`;
  else if (isLive(g)) {
    const fav = favSide(g);
    const cov = fav ? margin(g, fav) + lineFor(g, fav) : null;
    foot = `<span>${esc(favLine(g, closeOf(g)))}</span>${cov == null ? '' : `<b>${cov > 0 ? 'covering' : cov < 0 ? `needs ${trim(-cov)}` : 'push'}</b>`}`;
  } else foot = `<span>${esc(favLine(g))}</span><b class="num">${fmtTot(g.mkt?.t)}</b>`;
  return `<button class="gm${isLive(g) ? ' live' : ''}" type="button" data-open="${g.id}"><div class="gm-h">${isLive(g) ? '<span class="dot pulse"></span>' : ''}${esc(clockLabel(g))}${g.tv && !isFinal(g) ? ` · ${esc(g.tv)}` : ''}</div>${row(g.away, 'away')}${row(g.home, 'home')}<div class="gm-f">${foot}</div></button>`;
}

function liveCard(g) {
  const fav = favSide(g) || 'home';
  const c = closeOf(g);
  const fl = lineFor(g, fav, c);
  const cover = fl == null ? null : margin(g, fav) + fl;
  const lv = g.live?.cons || g.live?.dk;
  const ph = g.prob?.home;
  const lead = g.home.score === g.away.score ? null : g.home.score > g.away.score ? 'home' : 'away';
  const mine = openLegs().filter((l) => l.gid === g.id);
  const row = (t, side) => `<div class="lc-tr${lead && lead !== side ? ' trail' : ''}"><span class="pos${g.poss === side ? '' : ' off'}"></span>${logo(t)}<span class="nm">${rankTag(t)}${esc(teamName(t))}<small>${esc(t.rec || '')}</small></span><b class="num">${t.score ?? 0}</b></div>`;
  return `<button class="card lc" type="button" data-open="${g.id}">
    <div class="lc-top"><span>${esc([g.tv, mine.length ? `${plural(mine.length, 'bet')} here` : null].filter(Boolean).join(' · '))}</span><span class="q"><span class="dot pulse"></span>${esc(clockLabel(g))}</span></div>
    ${row(g.away, 'away')}${row(g.home, 'home')}
    ${fieldSVG(g)}
    <div class="lc-mk">
      <div><div class="k">Closed</div><div class="v num">${esc(favLine(g, c))}</div></div>
      <div><div class="k">Live</div><div class="v num">${lv?.s != null ? esc(favLine(g, lv)) : '—'}<small>${lv?.t != null ? `o/u ${fmtTot(lv.t)}` : ''}</small></div></div>
      <div><div class="k">Win</div><div class="v num">${ph == null ? '—' : `${esc(g[ph >= 0.5 ? 'home' : 'away'].abbr)} ${fmtPct(ph >= 0.5 ? ph : 1 - ph)}`}</div></div>
    </div>
    <div class="lc-say">${g.sit?.text ? `<b>${esc(g.sit.text)}</b>${g.sit.rz ? ' · <b style="color:var(--accent)">red zone</b>' : ''}. ` : ''}${cover == null ? '' : `${esc(g[fav].abbr)} ${cover > 0 ? `covering by ${trim(cover)}` : cover < 0 ? `needs ${trim(-cover)} to cover` : 'on the number'}.`}</div>
  </button>`;
}

function renderLearn() {
  const k = S.keys;
  const pct = (n) => (k?.n ? `${((k.margin[n] || 0) / k.n * 100).toFixed(1)}%` : null);
  const keyLine = k?.n ? `Last season ${pct(3)} of NFL games ended by exactly 3 and ${pct(7)} by exactly 7, so half a point around those numbers is worth more than anywhere else.` : 'Games end on 3 and 7 far more than on other margins, so half a point around them matters most.';
  $('#learn').innerHTML = `<div class="card learn">
    <h3>New to betting?</h3>
    <p>Eight ideas explain almost every number on this app.</p>
    <div class="terms">
      <div class="term"><b>Spread</b><span>Points added to the underdog. A team at −6.5 has to win by 7 or more; the other side at +6.5 covers by losing by 6 or fewer — or winning outright.</span></div>
      <div class="term"><b>Total (over/under)</b><span>Both teams' points added together. Bet whether the game lands over or under the number.</span></div>
      <div class="term"><b>Moneyline</b><span>Just pick the winner. −300 means risk $300 to win $100; +250 means $100 wins $250.</span></div>
      <div class="term"><b>Juice</b><span>The −110 next to most lines. It's the book's cut: risk $110 to win $100. Better juice at another book adds up over a season.</span></div>
      <div class="term"><b>Key numbers &amp; the hook</b><span>${esc(keyLine)} The ".5" is called the hook.</span></div>
      <div class="term"><b>Line movement</b><span>Books move numbers when money comes in. Movement from sharp books like Circa and Pinnacle tends to matter most.</span></div>
      <div class="term"><b>Steam &amp; reverse moves</b><span>Steam is several books moving the same way within minutes. A reverse move is the line going against the side most tickets are on.</span></div>
      <div class="term"><b>Closing line value</b><span>Beat the final number before kickoff and you're usually on the right side long-term, win or lose that day. My bets tracks it for you.</span></div>
    </div></div>`;
}

// ------------------------------------------------------------ BOARD
const FILTERS = [
  ['all', 'All'], ['mine', 'My teams'], ['bets', 'My bets'], ['moving', 'Moving'], ['live', 'Live'], ['edges', 'Vs sharp'],
  ['AFC', 'AFC'], ['NFC', 'NFC'],
  ['AFC East', 'AFC East'], ['AFC North', 'AFC North'], ['AFC South', 'AFC South'], ['AFC West', 'AFC West'],
  ['NFC East', 'NFC East'], ['NFC North', 'NFC North'], ['NFC South', 'NFC South'], ['NFC West', 'NFC West'],
];
function passes(g, f) {
  if (f === 'all') return true;
  if (f === 'mine') return S.follow.has(g.home.id) || S.follow.has(g.away.id);
  if (f === 'bets') return S.bets.some((b) => b.legs.some((l) => l.gid === g.id));
  if (f === 'moving') return (g.open?.s != null && g.mkt?.s != null && Math.abs(g.mkt.s - g.open.s) >= 1.5) || (g.open?.t != null && g.mkt?.t != null && Math.abs(g.mkt.t - g.open.t) >= 2) || (g.moves || []).some((m) => serverNow() - m.t < 6 * 3600e3);
  if (f === 'live') return isLive(g);
  if (f === 'edges') return typeof edgeGame === 'function' && !(typeof limBreak === 'function' && limBreak()) && edgeGame(g);
  if (f === 'AFC' || f === 'NFC') return [g.home.conf, g.away.conf].some((c) => String(c || '').startsWith(f));
  return g.home.conf === f || g.away.conf === f;
}
function matchesQuery(g) {
  const q = S.query.trim().toLowerCase();
  if (!q) return true;
  return [g.home, g.away].some((t) => [t.name, t.abbr, t.short, t.loc].some((x) => String(x || '').toLowerCase().includes(q)));
}

// Live feed paints must not interrupt a person choosing a filter.
function syncBoardChoices(selector, html, dataKey) {
  const root = $(selector);
  if (!root || root.dataset.choicesHtml === html) return;
  const active = document.activeElement;
  const focusedChoice = root.contains(active) ? active.dataset?.[dataKey] : null;
  root.innerHTML = html;
  root.dataset.choicesHtml = html;
  if (focusedChoice != null) {
    const choice = [...root.querySelectorAll('button')].find((button) => button.dataset[dataKey] === focusedChoice);
    (choice || root.closest('details')?.querySelector('summary'))?.focus();
  }
}

function renderBoard(loading = false) {
  // Never substitute the default slate while a different selected week is unavailable.
  const W = S.boardWeek ? S.weeks.get(S.boardWeek) : defWeek();
  const request = S.weekRequests?.get(S.boardWeek);
  const busy = loading || request?.status === 'loading' || !W && !request && !S.snapshotLoaded;
  $('#boardBody').setAttribute('aria-busy', String(busy));
  const meta = W?.meta || S.cal.find((c) => c.id === S.boardWeek) || {};
  $('#boardTitle').textContent = meta.label || 'The board';
  const idx = S.cal.findIndex((c) => c.id === (meta.id || S.boardWeek));
  const prev = S.cal[idx - 1], next = S.cal[idx + 1];
  $('#weekNav').innerHTML = `<button class="ibtn" type="button" data-week="${prev?.id || ''}" ${prev ? '' : 'disabled'} aria-label="Previous week">${ICON.back}</button><span class="lab">${esc(meta.detail || meta.label || '')}</span><button class="ibtn" type="button" data-week="${next?.id || ''}" ${next ? '' : 'disabled'} aria-label="Next week">${ICON.chev}</button>`;
  $$('#mktSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mkt === S.mkt)));
  if (typeof wxBoard === 'function') wxBoard(busy || request?.status === 'error' ? null : W); // Weather watch card (weather.js)
  if (request?.status === 'error') {
    $('#boardSub').textContent = 'Schedule unavailable';
    $('#boardBody').innerHTML = `<div class="card empty" role="status"><b>Could not load this week</b><p>${esc(request.message)}</p><button class="btn ghost" type="button" data-week="${esc(S.boardWeek)}">Retry week</button></div>`;
    return;
  }
  if (busy) { $('#boardSub').textContent = 'Loading…'; $('#boardBody').innerHTML = '<div class="card empty" role="status"><b>Loading the week</b>Pulling every game and line.</div>'; return; }
  if (!W) {
    $('#boardSub').textContent = 'No schedule loaded';
    $('#boardBody').innerHTML = `<div class="card empty" role="status"><b>No schedule available</b><p>Choose another week above.</p>${S.boardWeek ? `<button class="btn ghost" type="button" data-week="${esc(S.boardWeek)}">Retry week</button>` : ''}</div>`;
    return;
  }

  const games = [...W.games.values()].filter((g) => g.state !== 'off' || true);
  const counts = Object.fromEntries(FILTERS.map(([f]) => [f, games.filter((g) => passes(g, f)).length]));
  syncBoardChoices('#filters', FILTERS.filter(([f]) => counts[f] || f === 'all' || f === S.filter).map(([f, l]) => `<button class="pbtn" type="button" data-filter="${esc(f)}" aria-pressed="${S.filter === f}">${f === 'mine' ? ICON.starOn.replace('<svg', '<svg width="12" height="12"') : ''}${esc(l)}<span class="n">${counts[f]}</span></button>`).join(''), 'filter');
  const shown = games.filter((g) => passes(g, S.filter) && matchesQuery(g)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || (a.rot?.away || 0) - (b.rot?.away || 0));
  const filterLabel = $('#filterLabel'), boardCount = $('#boardCount');
  if (filterLabel) filterLabel.textContent = S.filter === 'all' ? 'All games' : (FILTERS.find(([f]) => f === S.filter)?.[1] || 'All games');
  const resultCount = S.filter !== 'all' || S.query.trim() ? plural(shown.length, 'game') + ' shown' : '';
  if (boardCount && boardCount.textContent !== resultCount) boardCount.textContent = resultCount;
  const live = games.filter(isLive).length;
  const feeds = S.books.filter((b) => b.feed).length;
  $('#boardSub').innerHTML = `${plural(games.length, 'game')}${live ? ` · ${live} live` : ''} · ${feeds} book feeds${W.meta.tracked === false ? ' · archive' : ''}<span id="fresh"></span>`;
  renderFreshness();

  // Keep book controls current even when a filter has no results.
  // My books (design/mybooks.js): "My books only" filters the columns; the order is yours, or your books first.
  const availableBooks = myBooks()?.arrange ? myBooks().arrange(visibleBooks()) : visibleBooks();
  if (S.phBook !== 'mkt' && !availableBooks.some((b) => b.key === S.phBook)) S.phBook = 'mkt';
  const bookLabel = $('#bookLabel');
  if (bookLabel) bookLabel.textContent = S.phBook === 'mkt' ? 'Market' : bookName(S.phBook);

  // Every book, always — a book with nothing on this slate shows dashes rather than vanishing (owner: "all books everywhere").
  const cols = availableBooks;
  syncBoardChoices('#phBooks', [['mkt', 'Market'], ...cols.map((b) => [b.key, b.short])]
    .map(([k, l]) => `<button class="pbtn${myBkCls(k)}" type="button" data-phbook="${esc(k)}" aria-pressed="${S.phBook === k}">${myBkStar(k)}${esc(l)}${k !== 'mkt' && S.books.find((b) => b.key === k)?.sharp ? '<span class="tag sharp">S</span>' : ''}</button>`).join(''), 'phbook');

  const mbp = $('#myBooksPick');
  if (mbp) { const html = myBooksPicker(); if (mbp.dataset.html !== html) { mbp.innerHTML = html; mbp.dataset.html = html; } }

  if (!shown.length) { $('#boardBody').innerHTML = games.length ? `<div class="card empty" style="margin-top:24px" role="status"><b>No games match</b>${S.query ? `Nothing for “${esc(S.query)}”.` : 'Try another filter.'}</div>` : `<div class="card empty" style="margin-top:24px" role="status"><b>No games scheduled</b>No games are listed for ${esc(meta.label || 'this week')}. Choose another week above.</div>`; return; }

  // group by day + TV window; games that are over drop to one folded group at the bottom
  const groups = [];
  const done = shown.filter((g) => isFinal(g) || g.state === 'off');
  for (const g of shown.filter((x) => !done.includes(x))) {
    const key = `${etDay(g.start)}|${windowOf(g)}`;
    let grp = groups.find((x) => x.key === key);
    if (!grp) groups.push(grp = { key, day: dayLabel(g.start, true), win: windowOf(g), games: [] });
    grp.games.push(g);
  }
  const mkt = S.mkt;
  const colName = S.phBook === 'mkt' ? 'Market' : bookName(S.phBook);
  const head = `<div class="br-hd"><span>${esc(mkt === 't' ? 'Over / under' : mkt === 'ml' ? 'Moneyline' : mkt === 'h1' ? '1st-half spread' : 'Spread')}</span><span class="mdl-h">Model</span><span>${myBkStar(S.phBook)}${esc(colName)}</span><span>Best</span></div>`;
  const block = (games) => `<div class="card brd m">${head}${games.map((g) => boardRow(g, mkt)).join('')}</div>${boardTable(games, mkt, cols)}`;
  const wasOpen = $('#doneGroup')?.open;
  const bkBar = myBooks()?.viewBarHTML ? myBooks().viewBarHTML(visibleBooks()) : '';
  // Update in place (design/linesboard.js BoardMorph): only changed prices and rows touch the page, so scroll,
  // focus, hover and an open menu stay exactly where they were when lines move.
  const boardHTML = bkBar + groups.map((grp) => `
    <div class="win-h"><h3>${esc(grp.day)} · ${esc(grp.win)}</h3><span>${plural(grp.games.length, 'game')}</span></div>${block(grp.games)}`).join('')
    + (done.length ? `<details class="done" id="doneGroup"${wasOpen || !groups.length ? ' open' : ''}><summary class="win-h"><h3>Final</h3><span>${plural(done.length, 'game')} · closing lines and results ${ICON.chev}</span></summary>${block(done.sort((a, b) => Date.parse(b.start) - Date.parse(a.start)))}</details>` : '');
  if (typeof BoardMorph === 'function') BoardMorph($('#boardBody'), boardHTML); else $('#boardBody').innerHTML = boardHTML;
}

// My books (design/mybooks.js): the books this user starred. Nothing is highlighted until they pick some; un-picking
// takes the formatting away on the next paint (boot.js repaints on every change).
const myBooks = () => (typeof MyBooks !== 'undefined' ? MyBooks : null);
const isMyBook = (k) => !!myBooks()?.has(k);
const myBkCls = (k) => (isMyBook(k) ? ' my-bk' : '');
const myBkStar = (k) => (isMyBook(k) ? '<span class="my-bk-star" aria-hidden="true">★</span>' : '');
const myBooksPicker = () => (myBooks() ? myBooks().pickerHTML(S.books) : '');

// What the board shows for one side: live line when a game is on, else the current pregame number.
function boardPrice(g, mkt, side, book) {
  const L = mkt === 'h1' ? g.h1?.[book] : isLive(g) ? g.live?.[book] : g.books?.[book];
  const m = mkt === 'h1' ? 'h1s' : mkt;
  return sideOf(L, m, side);
}
function sideKeys(mkt) { return mkt === 't' ? ['over', 'under'] : ['away', 'home']; }
function pxCell(g, mkt, side, book, best, opts = {}) {
  const p = boardPrice(g, mkt, side, book);
  const m = mkt === 'h1' ? 'h1s' : mkt;
  if (!p || (p.odds == null && p.line == null)) {
    // Boomer's, Wynn, Station and Pinnacle have no in-game feed. In a live game show their last pregame
    // number, marked "close" and not tappable, so the column still says something true instead of going blank.
    const q = isLive(g) && mkt !== 'h1' ? sideOf(g.books?.[book], m, side) : null;
    if (q && (q.line != null || q.odds != null)) {
      const qm = m === 'ml' ? fmtOdds(q.odds) : mkt === 't' ? `${side === 'over' ? 'o' : 'u'}${fmtTot(q.line)}` : fmtPts(q.line);
      return `<span class="px num na pre" title="${esc(bookFull(book))} has no live feed. This was its last pregame number." aria-label="${esc(`${bookFull(book)}, no live feed, last pregame ${qm}`)}">${esc(qm)}<small>Pregame</small></span>`;
    }
    return `<span class="px na" aria-hidden="true">—</span>`;
  }
  const L = mkt === 'h1' ? g.h1?.[book] : isLive(g) ? g.live?.[book] : g.books?.[book];
  // Best price: every book tied at the best number and price is marked, not only the first one found.
  const isBest = !!best && !isFinal(g) && (best.book === book || (book !== 'cons' && book !== 'open' && p.odds === best.odds && (m === 'ml' || p.line === best.line) && quoteCanAct(L, g, m, side)));
  const flash = flashAttr(g.id, mkt === 'h1' ? 'h1' : isLive(g) ? 'live' : 'pre', book, m);
  const main = m === 'ml' ? fmtOdds(p.odds) : mkt === 't' ? `${side === 'over' ? 'o' : 'u'}${fmtTot(p.line)}` : fmtPts(p.line);
  const sub = opts.sub ?? (m === 'ml' ? '' : fmtOdds(p.odds));
  const who = side === 'over' ? 'Over' : side === 'under' ? 'Under' : teamName(g[side]);
  const old = isOld(L);
  const label = [bookFull(book), `${who} ${m === 'ml' ? fmtOdds(p.odds) : mkt === 't' ? fmtTot(p.line) : fmtPts(p.line)}`, m === 'ml' ? '' : fmtOdds(p.odds), isBest ? 'best price' : '', L?.m ? 'typed in' : '', flash.label, quoteFreshness(L, g, m, side).status].filter(Boolean).join(', ');
  const cls = `px num${isBest ? ' best' : ''}${L?.m ? ' man' : ''}${flash.cls}${old ? ' old' : ''}${myBkCls(book)}`;
  if (isFinal(g) || !quoteCanAct(L, g, m, side)) return sportsbookPrice(g,L,m,side,book,label,`<span class="${cls}"${flash.style} aria-label="${esc(label)}">${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}${quoteStatusHTML(L, g, m, side)}</span>`);
  const inner = `${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}${quoteStatusHTML(L, g, m, side)}${typeof edgeBadge === 'function' && !(typeof limBreak === 'function' && limBreak()) ? edgeBadge(g, m, side, book) : ''}`;
  // BetMGM Nevada: a real link, so one tap goes straight there. A popup blocker can stop
  // window.open, but it can never stop an anchor. boot.js still opens the slip off data-mgmbet
  // (deliberately without preventDefault) so the bet can be logged here at the same time.
  if (book === 'mgm') return sportsbookPrice(g,L,m,side,book,label,`<a class="${cls}"${flash.style} href="api/betmgm/go?g=${encodeURIComponent(g.id)}&m=${m}&s=${side}" target="_blank" rel="noopener" data-mgmbet="${g.id}|${m}|${side}|${book}" aria-label="${esc(label)}, bet at BetMGM" title="${esc(label)} \u2014 tap to bet at BetMGM">${inner}</a>`);
  return sportsbookPrice(g,L,m,side,book,label,`<button type="button" class="${cls}"${flash.style} data-bet="${g.id}|${m}|${side}|${book}" aria-label="${esc(label)}" title="${esc(label)}">${inner}</button>`);
}
function bestFor(g, mkt, side) {
  const books = mkt === 'h1' ? g.h1 : isLive(g) ? g.live : g.books;
  return bestOf(books, mkt === 'h1' ? 'h1s' : mkt, side);
}
function marketKey(g, mkt) {
  const src = mkt === 'h1' ? g.h1 : isLive(g) ? g.live : g.books;
  return src?.cons ? 'cons' : src?.dk ? 'dk' : Object.keys(src || {})[0];
}

// The model's fair numbers from the cached model read (lib/vas-service.js, computed once per history build).
// fairMargin = home minus away, so the favourite is home when it is > 0. Shown before kickoff and on finished
// games (earlier weeks keep the read the model made before that game day); hidden while a game is in play.
function modelMargin(g) {
  const m = g.model && g.model.status === 'OK' ? g.model.fairMargin : null;
  return (isPre(g) || isFinal(g)) && Number.isFinite(m) ? m : null;
}
// The Board column only: the same read while the game is in play (a pregame number, shown dimmed and labelled), and a
// one-word reason instead of a blank when the model has nothing yet. Edges and sheets keep the pre/final gate above.
function modelCell(g, side, mkt) {
  if (modelMargin(g) != null) return `<span class="px num mdl">${esc(modelSide(g, side, mkt) || '—')}</span>`;
  const st = g.model && g.model.status;
  if (isLive(g)) {
    const live = { ...g, state: 'pre' };
    if (modelMargin(live) != null) return `<span class="px num mdl mdl-pre" title="The model's pregame number. The game is in play.">${esc(modelSide(live, side, mkt) || '—')}</span>`;
  }
  const word = st === 'WAIT' ? 'wait' : st === 'OFF' ? 'off' : st === 'LOADING' ? '…' : '—';
  return `<span class="px na mdl" title="${esc((g.model && g.model.note) || 'No model read for this game.')}">${word}</span>`;
}
// The model's number for one side of the board's current market. Spread and 1st half come from the margin
// (1st half = half of it, a derived estimate), the total from the model's own total-points stage, the
// moneyline from the margin's win probability (the model's key-number distribution) as a no-vig fair price.
const r1 = (v) => Math.round(v * 10) / 10;
const MODEL_TIP = {
  s: "The model's own fair spread (team fundamentals). Its spread stage has not beaten the closing line in testing. An estimate, not a pick.",
  t: "The model's own total points (team fundamentals). An estimate, not a pick.",
  ml: "The model's fair moneyline: its win chance from the fair spread (the model's key-number distribution), with no vig. An estimate, not a pick.",
  h1: "Half the model's full-game spread. A derived estimate: the model is not fitted on first halves.",
};
function modelPoints(v) { return Math.abs(v) < 0.05 ? 'PK' : `${v > 0 ? '+' : MINUS}${Math.abs(v).toFixed(1)}`; }
function modelTotal(g) { const t = g.model && g.model.fairTotal; return modelMargin(g) != null && Number.isFinite(t) ? t : null; }
// Win chance: the model's own key-number distribution centred on its fair margin (winHome, lib/vas-service.js) when the
// read carries it, else a normal at the calibrated win-% sigma (WIN_SIGMA, core.js). Never the model's margin SD
// (13.66): on TeamRankings closes 2003-25 that read favorites 3-6 points low.
function modelWinHome(g) {
  const m = modelMargin(g);
  if (m == null) return null;
  const w = g.model && g.model.winHome;
  return Number.isFinite(w) && w > 0 && w < 1 ? w : winFromSpread(m);
}
function fairAmerican(p) {
  if (!(p > 0 && p < 1)) return '';
  const v = p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p;
  return Math.abs(v) > 2500 ? '' : fmtOdds(Math.round(v));   // past ±2500 the price is noise, not a number to read
}
function modelSide(g, side, mkt = 's') {
  const m = modelMargin(g);
  if (m == null) return '';
  if (mkt === 't') { const t = modelTotal(g); return t != null ? `${side === 'over' ? 'o' : 'u'}${r1(t).toFixed(1)}` : ''; }
  if (mkt === 'ml') { const p = modelWinHome(g); return fairAmerican(side === 'home' ? p : 1 - p); }
  const mm = mkt === 'h1' ? m / 2 : m;
  return modelPoints(side === 'home' ? -r1(mm) : r1(mm));
}
function modelFair(g, mkt = 's') {
  const m0 = modelMargin(g);
  if (m0 == null) return '';
  if (mkt === 't') { const t = modelTotal(g); return t != null ? `o/u ${r1(t).toFixed(1)}` : ''; }
  if (mkt === 'ml') { const p = modelWinHome(g); const fav = p >= 0.5 ? 'home' : 'away'; const px = fairAmerican(fav === 'home' ? p : 1 - p); return px ? `${g[fav].abbr} ${px}` : ''; }
  const m = mkt === 'h1' ? m0 / 2 : m0;
  const fav = m > 0 ? g.home : g.away;
  return Math.abs(m) < 0.05 ? 'PK' : `${fav.abbr} ${MINUS}${Math.abs(m).toFixed(1)}`;
}

function boardRow(g, mkt) {
  const [s1, s2] = sideKeys(mkt);
  const lead = (g.home.score ?? 0) > (g.away.score ?? 0) ? 'home' : 'away';
  // On a narrow screen there's room for two numbers: the book you picked (market consensus by default)
  // and the best price anywhere. The wide board shows every book at once, so it ignores this.
  const mk = S.phBook === 'mkt' ? marketKey(g, mkt) : S.phBook;
  const row = (t, side, pside) => {
    const best = bestFor(g, mkt, pside);
    return `<div class="br-t${!isPre(g) && lead !== side && g.home.score !== g.away.score ? ' trail' : ''}"><span class="rot">${rotOf(g, side) ?? ''}</span>${logo(t)}<span class="nm">${rankTag(t)}${esc(teamName(t))}<small>${esc(t.rec || '')}</small></span><span class="sc num">${isPre(g) ? '' : t.score ?? ''}</span>${modelCell(g, pside, mkt)}${mk ? pxCell(g, mkt, pside, mk, null) : '<span class="px na">—</span>'}${best && !isFinal(g) ? pxCell(g, mkt, pside, best.book, best, { sub: `${isMyBook(best.book) ? '★ ' : ''}${bookName(best.book)}` }) : '<span class="px na"></span>'}</div>`;
  };
  const r = atsResult(g);
  const moved = mkt === 't' ? (g.open?.t != null && g.mkt?.t != null ? g.mkt.t - g.open.t : null) : (g.open?.s != null && g.mkt?.s != null ? g.mkt.s - g.open.s : null);
  const sp = mkt === 't' ? g.splits?.t : g.splits?.s;
  const bits = [];
  bits.push(isLive(g) ? `<span class="hot">${esc(clockLabel(g))}</span>` : isFinal(g) ? `<b>${esc(clockLabel(g))}</b>` : `<b>${esc(timeLabel(g.start))}</b>`);
  if (g.tv && !isFinal(g)) bits.push(esc(g.tv));
  if (r) bits.push(`<b>${esc(mkt === 't' ? r.t : r.s)}</b>`);
  else if (moved) bits.push(`Opened ${mkt === 't' ? fmtTot(g.open.t) : fmtPts(g.open.s)} <b>${moved > 0 ? '▲' : '▼'}${trim(Math.abs(moved))}</b>`);
  if (sp?.tix != null && isPre(g)) bits.push(mkt === 't' ? `${sp.tix}% on over` : `${Math.max(sp.tix, 100 - sp.tix)}% on ${esc(g[sp.tix >= 50 ? 'home' : 'away'].abbr)}`);
  if (g.wx?.wind >= 12 && isPre(g)) bits.push(`<span class="${g.wx.wind >= 18 ? 'hot' : ''}">Wind ${g.wx.wind}</span>`);
  if ((g.moves || []).some((m) => isSteam(m) && serverNow() - m.t < 3 * 3600e3)) bits.push('<span class="hot">Steam</span>');
  if (S.bets.some((b) => b.status === 'open' && b.legs.some((l) => l.gid === g.id))) bits.push('<b>Your bet</b>');
  const spark = mkt === 't' ? g.spark?.t : g.spark?.s;
  return `<div class="br" data-open="${g.id}">${row(g.away, 'away', s1)}${row(g.home, 'home', s2)}<button type="button" class="br-f" data-open="${g.id}" aria-label="${esc(`${g.away.short} at ${g.home.short}: open the game`)}">${bits.join('<span class="sep"></span>')}<span class="spk">${isPre(g) ? sparkSVG(spark) : ''}</span></button></div>`;
}

function boardTable(games, mkt, books = visibleBooks()) {
  const [s1, s2] = sideKeys(mkt);
  const head = `<thead><tr><th class="l stk">Matchup</th><th class="mdl-th" title="${esc(MODEL_TIP[mkt] || MODEL_TIP.s)}">Model</th><th>Open</th><th>Market</th><th>Move</th>${books.map((b) => `<th data-bk="${esc(b.key)}" data-bk-move tabindex="0"${isMyBook(b.key) ? ' class="my-bk"' : ''} title="${esc(b.name)}${b.sharp ? ' (sharp)' : ''}${isMyBook(b.key) ? ' · one of my books' : ''} · drag, or Alt+Arrow, to move this column">${myBkStar(b.key)}${b.color ? `<i class="bkdot" style="background:${esc(b.color)}"></i>` : ''}${esc(b.short)}${b.sharp ? '<span class="tag sharp">S</span>' : ''}</th>`).join('')}<th>Tickets · money</th></tr></thead>`;
  const rows = games.map((g, i) => {
    const lead = (g.home.score ?? 0) > (g.away.score ?? 0) ? 'home' : 'away';
    const trail = !isPre(g) && g.home.score !== g.away.score ? (lead === 'home' ? 'trail0' : 'trail1') : '';
    const bestA = bestFor(g, mkt, s1), bestH = bestFor(g, mkt, s2);
    const open = (side) => {
      const o = g.open;
      if (!o) return '<span class="px na">—</span>';
      if (mkt === 't') return o.t == null ? '<span class="px na">—</span>' : `<span class="px num na" style="color:var(--ink-2)">${side === 'over' ? 'o' : 'u'}${fmtTot(o.t)}</span>`;
      if (mkt === 'ml') return `<span class="px num na" style="color:var(--ink-2)">${fmtOdds(o.ml?.[side === 'home' ? 0 : 1])}</span>`;
      if (mkt === 'h1') return '<span class="px na">—</span>';
      return o.s == null ? '<span class="px na">—</span>' : `<span class="px num na" style="color:var(--ink-2)">${fmtPts(side === 'home' ? o.s : -o.s)}</span>`;
    };
    const mk = marketKey(g, mkt);
    const moved = mkt === 't' ? (g.open?.t != null && g.mkt?.t != null ? g.mkt.t - g.open.t : null) : (g.open?.s != null && g.mkt?.s != null ? g.mkt.s - g.open.s : null);
    const sp = mkt === 't' ? g.splits?.t : mkt === 'ml' ? g.splits?.ml : g.splits?.s;
    const aw = mkt === 't' ? 'O' : g.away.abbr, hm = mkt === 't' ? 'U' : g.home.abbr;
    const a = sp?.tix == null ? null : mkt === 't' ? sp.tix : 100 - sp.tix;
    const am = sp?.money == null ? null : mkt === 't' ? sp.money : 100 - sp.money;
    const r = atsResult(g);
    const w = g.wx || {};
    const wind = w.dome ? 'Dome' : w.wind >= 10 && isPre(g) ? `<span class="${w.wind >= 18 ? 'hot' : ''}">Wind ${w.wind}</span>` : '';
    const status = isLive(g) ? `<b class="hot"><span class="dot pulse" style="margin-right:5px"></span>${esc(clockLabel(g))}</b>` : `<b>${esc(isFinal(g) ? clockLabel(g) : timeLabel(g.start))}</b>`;
    return `<tr class="${i ? '' : 'g0'}" data-open="${g.id}">
      <td class="l stk"><div class="mu"><div class="meta">${status}${esc(g.tv || '')}${r ? `<br><span class="w">${esc(mkt === 't' ? r.t : r.s)}</span>` : ''}${wind ? `<br>${wind}` : ''}</div>
        <div class="tm2 ${trail}"><div><span class="rt">${rotOf(g, 'away') ?? ''}</span>${logo(g.away)}<span class="nm">${rankTag(g.away)}${esc(teamName(g.away))}<small>${esc(g.away.rec || '')}</small></span><span class="sc num">${isPre(g) ? '' : g.away.score ?? ''}</span></div><div><span class="rt">${rotOf(g, 'home') ?? ''}</span>${logo(g.home)}<span class="nm">${rankTag(g.home)}${esc(teamName(g.home))}<small>${esc(g.home.rec || '')}</small></span><span class="sc num">${isPre(g) ? '' : g.home.score ?? ''}</span></div></div></div></td>
      <td class="mdl-td"><div class="st2">${modelCell(g, s1, mkt)}${modelCell(g, s2, mkt)}</div></td>
      <td><div class="st2">${open(s1)}${open(s2)}</div></td>
      <td><div class="st2">${mk ? pxCell(g, mkt, s1, mk, null) : '<span class="px na">—</span>'}${mk ? pxCell(g, mkt, s2, mk, null) : '<span class="px na">—</span>'}</div></td>
      <td><div class="meta mvc">${isPre(g) ? sparkSVG(mkt === 't' ? g.spark?.t : g.spark?.s, 48, 18) : ''}${moved ? `<span>${moved > 0 ? '▲' : '▼'} ${trim(Math.abs(moved))}</span>` : isPre(g) ? '<span class="faint">steady</span>' : ''}</div></td>
      ${books.map((b) => `<td data-bk="${esc(b.key)}"${isMyBook(b.key) ? ' class="my-bk"' : ''}><div class="st2">${pxCell(g, mkt, s1, b.key, bestA)}${pxCell(g, mkt, s2, b.key, bestH)}</div></td>`).join('')}
      <td><div class="spl">${a != null ? `<div class="bar2" title="Tickets: ${esc(aw)} ${a}% / ${esc(hm)} ${100 - a}%"><i style="width:${Math.max(a, 18)}%">${a}%</i><i>${100 - a}%</i></div>` : ''}${am != null ? `<div class="bar2 m" style="margin-top:4px" title="Money: ${esc(aw)} ${am}% / ${esc(hm)} ${100 - am}%"><i style="width:${Math.max(am, 18)}%">${am}%</i><i>${100 - am}%</i></div>` : ''}${a == null ? '<span class="faint">—</span>' : ''}</div></td>
    </tr>`;
  }).join('');
  return `<div class="bt-wrap" tabindex="0" role="region" aria-label="Sportsbook odds comparison. Scroll horizontally for all books."><table class="bt has-model">${head}<tbody>${rows}</tbody></table></div>`;
}

// "Lines checked 12s ago": how fresh the board is, updated every tick without redrawing it.
function renderFreshness() {
  const el = $('#fresh');
  if (!el) return;
  const at = S.at?.[S.boardWeek];
  const t = at ? Math.max(at.an || 0, at.vsin || 0) : 0;
  if (!t) { el.textContent = ''; return; }
  const s = Math.max(0, Math.round((serverNow() - t) / 1000));
  el.textContent = ` · feed polled ${s < 60 ? `${s}s` : `${Math.round(s / 60)} min`} ago`;
}

// ------------------------------------------------------------ MY BETS
function betLabel(b) { return b.legs.length > 1 ? `${b.legs.length}-leg parlay` : b.legs[0].label; }
function betCard(b) {
  const legs = b.legs.map((l) => {
    const g = gameById(l.gid);
    let status = '', prog = '';
    if (l.state !== 'open') {
      status = `<span class="cov ${l.state === 'won' ? 'win' : l.state === 'lost' ? 'lose' : ''}">${esc(l.state === 'won' ? 'Won' : l.state === 'lost' ? 'Lost' : l.state === 'push' ? 'Push' : 'Void')}</span>`;
    } else if (g && isLive(g)) {
      const now = legNow(g, l);
      const p = coverChance(g, l);
      status = `<span class="cov ${now > 0 ? 'win' : now < 0 ? 'lose' : 'push'}">${now > 0 ? `+${trim(now)}` : now < 0 ? `${MINUS}${trim(-now)}` : 'Push'}</span>`;
      const pos = clamp(50 + (now / 28) * 50, 2, 98);
      prog = `<div class="leg-s"><span>${esc(g.away.abbr)} <b>${g.away.score}</b> · ${esc(g.home.abbr)} <b>${g.home.score}</b> · ${esc(clockLabel(g))}</span><span>${p != null ? `est. ${fmtPct(p)} to cash` : ''}</span></div><div class="prog"><i class="${now > 0 ? 'win' : ''}" style="${now >= 0 ? `left:50%;width:${pos - 50}%` : `left:${pos}%;width:${50 - pos}%`}"></i><b></b></div>`;
    } else if (g && isPre(g)) {
      // closing line value so far: your number vs the market now
      const current = canonicalResolution(g, l.mkt, l.side)?.current;
      const cur = current && quoteCanAct(current, g) ? {line: current.line_value, odds: current.american_odds} : null;
      let edge = '';
      if (cur && l.mkt === 's') edge = trim(l.line - cur.line);
      if (cur && l.mkt === 't') edge = trim(l.side === 'over' ? cur.line - l.line : l.line - cur.line);
      const e = Number(edge);
      prog = `<div class="leg-s"><span>${esc(dayLabel(l.start || g.start))} ${esc(timeLabel(l.start || g.start))}${cur?.line != null ? ` · market now ${esc(l.mkt === 't' ? fmtTot(cur.line) : fmtPts(cur.line))}` : cur?.odds != null ? ` · market now ${esc(fmtOdds(cur.odds))}` : ''}</span>${edge !== '' && e !== 0 ? `<span class="${e > 0 ? 'w' : ''}">${e > 0 ? `${trim(e)} better than market` : `${trim(-e)} worse than market`}</span>` : ''}</div>`;
    } else if (g && isFinal(g)) {
      prog = `<div class="leg-s"><span>Final · ${esc(g.away.abbr)} ${g.away.score}, ${esc(g.home.abbr)} ${g.home.score}</span></div>`;
    }
    const clv = clvLegHTML(l, b);
    return `<div class="bet-leg" data-open="${l.gid}"><div class="leg-h">${esc(l.label)} ${fmtOdds(l.odds) && b.legs.length > 1 ? `<span>${esc(fmtOdds(l.odds))}</span>` : ''}${status}</div><div class="leg-s"><span>${esc(l.matchup)}</span></div>${clv}${prog}</div>`;
  }).join('');
  const st = b.status;
  const tag = st === 'open' ? (b.legs.some((l) => isLive(gameById(l.gid))) ? '<span class="tag hot">Live</span>' : '<span class="tag">Open</span>') : `<span class="tag ${st === 'won' ? 'ink' : ''}">${esc(st[0].toUpperCase() + st.slice(1))}</span>`;
  return `<div class="card bet"><div class="bet-h"><div><b>${esc(betLabel(b))} <span class="num" style="font-weight:500;color:var(--ink-2);font-size:15px">${esc(fmtOdds(b.odds))}</span></b><div class="m">${esc([b.book, `${fmtMoney(b.stake)} to win ${fmtMoney(toWin(b.stake, b.odds))}`].filter(Boolean).join(' · '))}</div></div>${tag}</div>
    ${legs}
    <div class="bet-f">${st === 'open' ? `<span>Placed ${esc(new Date(b.placed).toLocaleDateString([], { month: 'short', day: 'numeric' }))}${b.note ? ` · ${esc(b.note)}` : ''}</span><span class="acts">${typeof shareBtn === 'function' ? shareBtn(b) : ''}<button type="button" data-void="${b.id}">Void</button><button type="button" data-del="${b.id}">Delete</button></span>` : `<span>${esc(b.note || new Date(b.settled || b.created).toLocaleDateString([], { month: 'short', day: 'numeric' }))}</span><span class="share-f">${typeof shareBtn === 'function' ? shareBtn(b) : ''}<b class="num ${b.net > 0 ? 'w' : ''}">${fmtMoney(b.net, true)}</b></span>`}</div></div>`;
}

function betStats(list) {
  const done = list.filter((b) => b.status !== 'open' && b.status !== 'void');
  const net = done.reduce((s, b) => s + (b.net || 0), 0);
  const risked = done.reduce((s, b) => s + b.stake, 0);
  const w = done.filter((b) => b.status === 'won').length, l = done.filter((b) => b.status === 'lost').length, p = done.filter((b) => b.status === 'push').length;
  const clvs = list.flatMap((b) => (b.legs.length === 1 && b.legs[0].mkt === 's' && integrityMetric(b.legs[0], 'line_clv_points', true) != null ? [integrityMetric(b.legs[0], 'line_clv_points', true)] : []));
  const avgClv = clvs.length ? clvs.reduce((a, b) => a + b, 0) / clvs.length : null;
  const beat = clvs.length ? clvs.filter((x) => x > 0).length / clvs.length : null;
  const open = list.filter((b) => b.status === 'open');
  return { net, risked, roi: risked ? net / risked : null, w, l, p, avgClv, beat, n: clvs.length, openRisk: open.reduce((s, b) => s + b.stake, 0), openWin: open.reduce((s, b) => s + (toWin(b.stake, b.odds) || 0), 0), open: open.length };
}

function renderBets() {
  if (typeof BoardPortfolioView !== 'undefined' && BoardPortfolioView.mount($('#betsBody'), {
    sport: 'nfl', currentBets: S.bets, gameOf: gameById,
    sports: location.pathname.startsWith('/nfl/') ? undefined : ['nfl'],
    basePaths: location.pathname.startsWith('/nfl/') ? undefined : { nfl: '' },
    onNew: () => openSlip({}), detailHTML: (ticket) => ticket.sport === 'nfl' ? betCard(ticket.raw) : null,
    shareHTML: (ticket) => (ticket.sport === 'nfl' && ticket.raw && ticket.raw.status !== 'void' && typeof shareBtn === 'function' ? shareBtn(ticket.raw) : ''),
    resultsHTML: () => `<h2>NFL results</h2>${resultsView()}`,
    signalText: (ticket) => {
      if (ticket.sport !== 'nfl' || ticket.status !== 'open') return '';
      const live = ticket.legs.map((leg) => gameById(leg.gid)).filter((g) => g && isLive(g));
      return live.length ? live.map((g) => `${g.away.abbr} ${g.away.score} · ${g.home.abbr} ${g.home.score} · ${clockLabel(g)}`).join(' / ') : '';
    }
  })) {
    if (!renderBets.didOpen && new URLSearchParams(location.search).get('portfolio') === 'new' && S.weeks.size) {
      renderBets.didOpen = true; openSlip({});
    }
    return;
  }
  $$('#betSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bseg === S.bseg)));
  const st = betStats(S.bets);
  const units = (n) => (S.unit ? `${(n / S.unit).toFixed(1)}u` : '');
  const top = `<div class="stats">
      <div><div class="v num ${st.net > 0 ? 'win' : ''}">${fmtMoney(st.net, true)}</div><div class="l">Net</div><div class="s">${esc(units(st.net))}${st.roi != null ? ` · ${(st.roi * 100).toFixed(1)}% ROI` : ''}</div></div>
      <div><div class="v num">${st.w}–${st.l}${st.p ? `–${st.p}` : ''}</div><div class="l">Record</div><div class="s">${st.w + st.l ? `${Math.round((st.w / (st.w + st.l)) * 100)}% winners` : 'No results yet'}</div></div>
      <div><div class="v num">${st.avgClv == null ? '—' : `${st.avgClv > 0 ? '+' : ''}${st.avgClv.toFixed(1)}`}</div><div class="l">Verified spread CLV <i class="info" title="Eligible immutable entries compared with a verified actual-kickoff close">i</i></div><div class="s">${st.beat == null ? 'Verified evidence required' : `Beat the close ${fmtPct(st.beat)} of ${st.n}`}</div></div>
      <div><div class="v num">${fmtMoney(st.openRisk)}</div><div class="l">At risk</div><div class="s">${plural(st.open, 'open bet')} · to win ${fmtMoney(st.openWin)}</div></div>
    </div>${typeof limBetsLine === 'function' ? limBetsLine() : ''}`;
  let list = '';
  if (S.bseg === 'open' || S.bseg === 'settled') {
    const bets = S.bets.filter((b) => (S.bseg === 'open' ? b.status === 'open' : b.status !== 'open'));
    if (S.bseg === 'open') bets.sort((a, b) => Number(b.legs.some((l) => isLive(gameById(l.gid)))) - Number(a.legs.some((l) => isLive(gameById(l.gid)))));
    // Open bets lead with the ranked 'Most likely to hit' board (hitlist.js).
    list = (S.bseg === 'open' ? hitList(bets) : '') + (bets.length ? `<div class="bets">${bets.map(betCard).join('')}</div>` : `<div class="card empty"><b>${S.bseg === 'open' ? 'No open bets' : 'Nothing settled yet'}</b>${S.bseg === 'open' ? 'Tap any price on the board to log a bet, or log one by hand.' : 'Bets grade themselves the moment a game goes final.'}</div>`);
  } else {
    list = resultsView();
  }
  $('#betsBody').innerHTML = `${top}
    <div class="row-btns" style="margin-top:var(--s2)"><button class="btn" type="button" data-newbet>${ICON.plus} Log a bet</button>${openLegs().some((l) => isLive(gameById(l.gid))) ? `<button class="btn ghost" type="button" data-sweat-open><span class="dot pulse"></span>Sweat mode</button>` : ''}${S.bets.length ? `<a class="btn ghost" href="/api/bets.csv" download>Export CSV</a>` : ''}</div>
    <div style="margin-top:var(--s3)">${list}</div>`;
}

function resultsView() {
  const done = S.bets.filter((b) => b.status !== 'open' && b.status !== 'void').sort((a, b) => (a.settled || 0) - (b.settled || 0));
  if (!done.length) return clvCard() + '<div class="card empty"><b>No results yet</b>Your profit chart, closing line value and best books show up after your first graded bet.</div>';
  // cumulative P&L
  let run = 0;
  const pts = [[0, 0], ...done.map((b, i) => [i + 1, (run += b.net || 0)])];
  const W = 640, H = 180, lo = Math.min(0, ...pts.map((p) => p[1])), hi = Math.max(0, ...pts.map((p) => p[1]));
  const X = (i) => 36 + (i / Math.max(1, pts.length - 1)) * (W - 48), Y = (v) => 12 + ((hi - v) / (hi - lo || 1)) * (H - 36);
  const chart = `<div class="card pnl"><div class="sub-h">Profit over time <span>${plural(done.length, 'bet')}</span></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative profit">
    <line class="z" x1="36" x2="${W - 12}" y1="${Y(0)}" y2="${Y(0)}"/><text x="0" y="${Y(hi) + 4}">${esc(fmtMoney(hi))}</text><text x="0" y="${Y(lo) + 4}">${esc(fmtMoney(lo))}</text>
    <polyline class="ln" points="${pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/><circle class="end" cx="${X(pts.at(-1)[0])}" cy="${Y(pts.at(-1)[1])}" r="4"/></svg></div>`;
  const by = (keyFn) => {
    const m = new Map();
    for (const b of done) { const k = keyFn(b); const r = m.get(k) || { n: 0, w: 0, net: 0, risk: 0 }; r.n++; r.w += b.status === 'won'; r.net += b.net || 0; r.risk += b.stake; m.set(k, r); }
    return [...m].sort((a, b) => b[1].net - a[1].net);
  };
  const MK = { s: 'Spreads', t: 'Totals', ml: 'Moneylines', h1s: '1st-half spreads', h1t: '1st-half totals', tt: 'Team totals' };
  const table = (title, rows) => `<div class="card" style="padding:16px 0 4px"><div class="sub-h" style="padding:0 16px">${esc(title)}</div><table class="brk"><thead><tr><th>${esc(title.split(' ')[1] || '')}</th><th>Bets</th><th>Won</th><th>Net</th><th>ROI</th></tr></thead><tbody>${rows.map(([k, r]) => `<tr><td>${esc(k)}</td><td>${r.n}</td><td>${r.w}</td><td class="${r.net > 0 ? 'w' : ''}">${fmtMoney(r.net, true)}</td><td>${r.risk ? `${((r.net / r.risk) * 100).toFixed(0)}%` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
  return clvCard() + `<div class="gs-grid even">${chart}<div style="display:grid;gap:12px">${table('By market', by((b) => (b.legs.length > 1 ? 'Parlays' : MK[b.legs[0].mkt] || b.legs[0].mkt)))}${table('By book', by((b) => b.book || 'Unknown'))}</div></div>`;
}

// ------------------------------------------------------------ TOOLS
// Line shopping: for every pregame price on this week's board (spread, total, moneyline, both sides), which books hang
// the best number (ties count for each), and what your books cover. The one book that would add the most is named.
function shopHTML() {
  const games = allGames().filter((g) => isPre(g) && g.state !== 'off');
  const books = visibleBooks().filter((b) => b.key !== 'cons' && b.key !== 'open');
  const wins = new Map(books.map((b) => [b.key, new Set()]));
  let total = 0;
  for (const g of games) for (const [m, sides] of [['s', ['home', 'away']], ['t', ['over', 'under']], ['ml', ['home', 'away']]]) for (const side of sides) {
    const best = bestOf(g.books, m, side);
    if (!best) continue;
    total++;
    const id = `${g.id}|${m}|${side}`;
    for (const b of books) {
      const L = g.books?.[b.key], p = sideOf(L, m, side);
      if (!p || p.odds == null || !quoteCanAct(L, null, m, side)) continue;
      if (p.odds === best.odds && (m === 'ml' || p.line === best.line)) wins.get(b.key).add(id);
    }
  }
  if (!total) return '<p class="note">No pregame prices on this week\'s board right now.</p>';
  const mine = books.filter((b) => isMyBook(b.key)), mineSet = new Set(mine.flatMap((b) => [...wins.get(b.key)]));
  const rows = books.map((b) => ({ b, n: wins.get(b.key).size })).filter((r) => r.n).sort((a, b) => b.n - a.n);
  const add = books.filter((b) => !isMyBook(b.key)).map((b) => ({ b, n: [...wins.get(b.key)].filter((id) => !mineSet.has(id)).length })).sort((a, b) => b.n - a.n)[0];
  const pct = (n) => Math.round(n / total * 100);
  const head = mine.length
    ? `<p class="shop-sum"><b>Your ${mine.length === 1 ? 'book has' : `${mine.length} books have`} the best number on ${mineSet.size} of ${total} prices (${pct(mineSet.size)}%).</b>${add && add.n ? ` Adding ${esc(add.b.name)} would add ${add.n} more.` : ''}</p>`
    : `<p class="shop-sum"><b>${total} prices this week.</b> Star your books (Board › Choose my books) to see how much of the best number you can reach.</p>`;
  const list = rows.slice(0, 12).map((r) => `<div class="shop-row${isMyBook(r.b.key) ? ' my-bk' : ''}"><span class="shop-bk">${myBkStar(r.b.key)}${esc(r.b.name)}</span><span class="shop-bar" aria-hidden="true"><i style="width:${Math.max(3, pct(r.n))}%"></i></span><span class="shop-n num">${r.n} · ${pct(r.n)}%</span></div>`).join('');
  return head + `<div class="shop-list" role="list" aria-label="Best-number count by book">${list}</div>`;
}
let toolsState = { health: null, at: 0 };
function renderTools() {
  if (Date.now() - toolsState.at > 15000) {
    toolsState.at = Date.now();
    api('/api/health').then((h) => { toolsState.health = h; if (S.tab === 'tools') renderTools(); }).catch(() => {});
    loadKeys().then(() => { if (S.tab === 'tools' && !$('#keysTool')?.dataset.ready) renderTools(); });
  }
  const body = $('#toolsBody');
  if (body.dataset.built) { updateTools(); return; }
  body.dataset.built = '1';
  body.innerHTML = `<div class="tools"><div class="card tool" id="shopTool"><h3>Line shopping</h3><p>Which books hang the best number on this week's games before kickoff (spreads, totals and moneylines; ties count for every book). Your books are starred.</p><div id="shopOut"></div></div>
    <div class="card tool"><h3>Odds converter</h3><p>American odds to decimal, implied chance and payout.</p>
      <div class="fgrid"><label class="fld">American odds<input class="inp" id="tOdds" inputmode="text" value="-110"></label><label class="fld">Stake<input class="inp" id="tStake" inputmode="decimal" value="${S.unit}"></label></div>
      <div class="out" id="tOddsOut"></div></div>
    <div class="card tool"><h3>No-vig fair price</h3><p>Strip the book's cut from both sides to see the real chance and fair odds. Use Pinnacle or Circa for the sharpest read.</p>
      <div class="fgrid"><label class="fld">Side A<input class="inp" id="nvA" inputmode="text" value="-112"></label><label class="fld">Side B<input class="inp" id="nvB" inputmode="text" value="-108"></label></div>
      <div class="out" id="nvOut"></div></div>
    <div class="card tool"><h3>Parlay</h3><p>Add each leg's odds, separated by spaces or commas.</p>
      <div class="fgrid"><label class="fld full">Leg odds<input class="inp" id="pLegs" value="-110, -110, +150"></label><label class="fld">Stake<input class="inp" id="pStake" inputmode="decimal" value="${S.unit}"></label></div>
      <div class="out" id="pOut"></div></div>
    <div class="card tool"><h3>Hedge</h3><p>Lock in profit (or cut a loss) by betting the other side. Works for a live sweat or a parlay's last leg.</p>
      <div class="fgrid"><label class="fld">Original payout if it wins<input class="inp" id="hPay" inputmode="decimal" value="500"></label><label class="fld">Original stake<input class="inp" id="hStake" inputmode="decimal" value="100"></label><label class="fld full">Hedge odds on the other side<input class="inp" id="hOdds" value="-150"></label></div>
      <div class="out" id="hOut"></div></div>
    ${acctCard()}
    ${kellyCard()}
    ${typeof limCard === 'function' ? limCard() : ''}
    <div class="card tool" id="keysTool"><h3>Key numbers</h3><p id="keysLede">How often last season's NFL games ended by exactly each margin.</p><div id="keysBody"></div></div>
    <div class="card tool"><h3>Where to bet</h3><p>Every Nevada book on this board, with a link to its site and its app. You sign in at the book — Pick Six never asks for a sportsbook login and never places a bet.</p>
      <button class="btn ghost" type="button" data-books>Open a sportsbook</button></div>
    <div class="card tool"><h3>Books on the board</h3><p>Tap to hide a book everywhere on this device. Books without a live feed take numbers you type in from the counter.</p><div class="bk-tog" id="bookTog"></div><div id="myBookTog"></div><div class="srcs" id="srcList" style="margin-top:16px"></div></div>
    ${typeof grpGuestCard === 'function' ? grpGuestCard() : ''}
    <div class="card tool"><h3>Settings</h3><p>Unit size is used to show results in units.</p>
      <div class="fgrid"><label class="fld">Unit size ($)<input class="inp" id="unitIn" inputmode="decimal" value="${S.unit}"></label><label class="fld">Alerts<select class="inp" id="alertSel"><option value="off">Off</option><option value="mine">My bets &amp; teams</option><option value="all">Every line move</option></select></label></div>
      <button class="btn ghost" type="button" id="phoneBtn2">Open on iPhone</button></div>
  </div>`;
  updateTools();
}

function updateTools() {
  kellyPaint();
  acctPaint();
  if (typeof grpPaint === 'function') grpPaint();
  if (typeof limPaint === 'function') limPaint();
  const n = (id) => Number(String($(id)?.value || '').replace(/[^\d.+-]/g, ''));
  const odds = n('#tOdds'), stake = n('#tStake');
  $('#tOddsOut').innerHTML = odds && Math.abs(odds) >= 100 ? `<div><div class="k">Decimal</div><div class="v num">${dec(odds).toFixed(3)}</div></div><div><div class="k">Implied</div><div class="v num">${fmtPct(imp(odds), 1)}</div></div><div><div class="k">Wins</div><div class="v num win">${fmtMoney(Math.round(toWin(stake, odds) * 100) / 100)}</div></div>` : '<div><div class="k">Enter odds like −110 or +150</div></div>';
  const a = n('#nvA'), b = n('#nvB');
  const nv = Math.abs(a) >= 100 && Math.abs(b) >= 100 ? noVig(a, b) : null;
  $('#nvOut').innerHTML = nv ? `<div><div class="k">Side A fair</div><div class="v num">${fmtOdds(probToAm(nv.a))}</div><div class="k">${fmtPct(nv.a, 1)}</div></div><div><div class="k">Side B fair</div><div class="v num">${fmtOdds(probToAm(nv.b))}</div><div class="k">${fmtPct(nv.b, 1)}</div></div><div><div class="k">Book's cut</div><div class="v num">${(nv.hold * 100).toFixed(1)}%</div></div>` : '';
  const legs = String($('#pLegs').value).split(/[\s,]+/).map(Number).filter((x) => Math.abs(x) >= 100);
  const pst = n('#pStake');
  const d = legs.reduce((p, o) => p * dec(o), 1);
  $('#pOut').innerHTML = legs.length ? `<div><div class="k">Odds</div><div class="v num">${fmtOdds(toAm(d))}</div></div><div><div class="k">Implied</div><div class="v num">${fmtPct(1 / d, 1)}</div></div><div><div class="k">Pays</div><div class="v num win">${fmtMoney(Math.round(pst * (d - 1) * 100) / 100)}</div></div>` : '';
  const pay = n('#hPay'), hs = n('#hStake'), ho = n('#hOdds');
  if (pay > 0 && Math.abs(ho) >= 100) {
    // Bet h on the other side so both outcomes net the same: pay - h = h*(dec-1) - hs  =>  h = (pay + hs) / dec
    const h = (pay + hs) / dec(ho);
    const lock = pay - h;
    $('#hOut').innerHTML = `<div><div class="k">Hedge stake</div><div class="v num">${fmtMoney(Math.round(h * 100) / 100)}</div></div><div><div class="k">Locked in</div><div class="v num ${lock > 0 ? 'win' : ''}">${fmtMoney(Math.round(lock * 100) / 100, true)}</div></div><div><div class="k">Either way</div><div class="v num" style="font-size:13px;font-weight:500">vs ${fmtMoney(pay)} or ${fmtMoney(-hs)}</div></div>`;
  } else $('#hOut').innerHTML = '';

  const k = S.keys;
  if (k?.n && !$('#keysTool').dataset.ready) {
    $('#keysTool').dataset.ready = '1';
    $('#keysLede').textContent = `How often ${k.n} NFL-vs-NFL games in ${k.season} ended by exactly each margin. Half a point across a tall bar is worth the most.`;
    const top = Object.entries(k.margin).map(([m, c]) => [Number(m), c]).filter(([m]) => m > 0 && m <= 35).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const mx = Math.max(...top.map((x) => x[1]));
    const all = Array.from({ length: 28 }, (_, i) => i + 1);
    $('#keysBody').innerHTML = `<div class="hist">${all.map((m) => { const c = k.margin[m] || 0; return `<div class="${[3, 7, 10, 14].includes(m) ? 'k' : ''}" title="${m}: ${(c / k.n * 100).toFixed(1)}%"><i style="height:${(c / mx) * 100}%"></i><span>${m % 7 === 0 || m === 3 || m === 10 ? m : ''}</span></div>`; }).join('')}</div>
      <table class="brk" style="margin-top:12px"><thead><tr><th>Margin</th><th>Games</th><th>Share</th><th>Rank</th></tr></thead><tbody>${top.map(([m, c], i) => `<tr><td>${m}</td><td>${c}</td><td>${(c / k.n * 100).toFixed(1)}%</td><td>${i + 1}</td></tr>`).join('')}</tbody></table>`;
  }

  if ($('#myBookTog')) $('#myBookTog').innerHTML = myBooksPicker();
  $('#bookTog').innerHTML = S.books.map((b) => `<button class="chip" type="button" data-hide="${b.key}" aria-pressed="${!S.hidden.has(b.key)}">${esc(b.short)}${b.sharp ? '<small>sharp</small>' : b.vegas ? '<small>NV</small>' : ''}</button>`).join('');
  const h = toolsState.health;
  const so = $('#shopOut');
  if (so) { const html = shopHTML(); if (so.dataset.html !== html) { so.innerHTML = html; so.dataset.html = html; } }
  const src = [
    ['ESPN', 'site.api.espn.com', 'Scores, field position, DraftKings, FPI'],
    ['Action Network', 'api.actionnetwork.com', 'Books, live lines, splits, rotation numbers'],
    ['VSiN line tracker', 'data.vsin.com', "Circa, Boomer's, Station, South Point, Westgate, Wynn"],
    ['Pinnacle', 'guest.api.arcadia.pinnacle.com', 'Sharp line and limits (up to 15 min old)'],
    ['Open-Meteo', 'api.open-meteo.com', 'Kickoff wind and rain'],
  ];
  $('#srcList').innerHTML = `<div class="list" style="padding:0">${src.map(([name, host, what]) => {
    const s = h?.sources?.[host];
    const ok = s?.lastOk && !s.lastErr;
    return `<div class="li" style="padding-left:0;padding-right:0"><span class="tag ${ok ? '' : s?.lastErr ? 'hot' : ''}">${ok ? 'OK' : s?.lastErr ? 'Error' : '…'}</span><div><div style="font-weight:600">${esc(name)}</div><div class="m">${esc(what)}</div></div><div class="v">${s?.lastOk ? esc(ago(s.lastOk)) : ''}</div></div>`;
  }).join('')}</div>`;
  $('#alertSel').value = S.alerts;
}

// ------------------------------------------------------------ footer + parlay tray
function renderFoot() {
  $('#foot').innerHTML = `Odds rechecked every few seconds while games are on: the Las Vegas windows through VSiN, the market through Action Network and Pinnacle. Scores from ESPN, kickoff weather from Open-Meteo.<br>Numbers can lag the window by a few minutes. Check the ticket before you bet. 21+. Gambling problem? Call 1-800-GAMBLER.`;
}
function renderTray() {
  const saved = JSON.stringify(S.parlay);
  if (saved !== renderTray.last) { renderTray.last = saved; store.set('parlay', { at: Date.now(), legs: S.parlay }); }
  const t = $('#tray');
  t.hidden = !S.parlay.length;
  if (!S.parlay.length) return;
  const d = S.parlay.reduce((p, l) => p * dec(l.odds), 1);
  t.innerHTML = `<span>${plural(S.parlay.length, 'leg')} · ${esc(fmtOdds(toAm(d)))}</span><button type="button" data-parlay-open>Review</button><button type="button" class="x" data-parlay-clear aria-label="Clear parlay">✕</button>`;
}


;
/* js/sheets.js */
'use strict';
/* Pick Six — sheets: one game in depth (with the interactive line chart), the bet slip,
   typing in a number from the counter, and opening the app on a phone. */

const dlg = () => $('#dlg');
function showSheet(kind, narrow = false) {
  const d = dlg();
  d.classList.toggle('narrow', narrow);
  if (!d.open) d.showModal();
  S.sheet = { ...(S.sheet || {}), kind };
}
function closeSheet() {
  S.sheet = null;
  S.game = null;
  clearTimeout(gameTimer);
  if (dlg().open) dlg().close();
  if (location.hash.startsWith('#game/')) history.replaceState(null, '', `#${S.tab}`);
  invalidate(); // the tab underneath wasn't redrawn while the sheet was up
}

// ------------------------------------------------------------ one game
let gameTimer = 0;
async function openGame(gid) {
  const g = gameById(gid);
  S.sheet = { kind: 'game', gid, chartMkt: S.sheet?.gid === gid ? S.sheet.chartMkt : (S.mkt === 't' ? 't' : 's'), focus: null };
  S.game = { game: g, hist: null, summary: null };
  $('#dlgBody').innerHTML = g ? gameSheet() : '<div class="empty"><b>Loading…</b></div>';
  showSheet('game');
  if (!location.hash.startsWith('#game/')) history.replaceState(null, '', `#game/${gid}`);
  await fetchGame(gid);
}
async function fetchGame(gid) {
  clearTimeout(gameTimer);
  if (S.sheet?.kind !== 'game' || S.sheet.gid !== gid) return;
  try {
    const d = await api(`/api/game/${gid}`);
    if (S.sheet?.gid !== gid) return;
    S.game = d;
    loadKeys().then(() => { if (S.sheet?.gid === gid) paintGame(); });
    paintGame();
  } catch (e) {
    if (!S.game?.game) $('#dlgBody').innerHTML = `<div class="empty"><b>Couldn't load this game</b>${esc(e.message)}</div>`;
  }
  const g = S.game?.game;
  gameTimer = setTimeout(() => fetchGame(gid), g && isLive(g) ? Math.max(8000, S.liveMs) : 60000);
}
let lastPaint = 0;
function refreshSheet() {
  // Feature sheets repaint themselves on live data (sweat.js, tmachine.js, edge.js).
  const hook = { sweat: 'sweatRefresh', tm: 'tmRefresh', edges: 'edgeRefresh' }[S.sheet?.kind];
  if (hook) { if (typeof window[hook] === 'function') window[hook](); return; }
  if (S.sheet?.kind !== 'game' || !S.game) return;
  const g = gameById(S.sheet.gid);
  if (g) S.game.game = g;
  if (Date.now() - lastPaint < 1500 || chartActive) return;
  paintGame();
}
function paintGame() {
  if (S.sheet?.kind !== 'game') return;
  lastPaint = Date.now();
  const body = $('#dlgBody');
  const evidence = body.querySelector('.provenance-details');
  const expanded = !!evidence?.open;
  const summaryFocused = !!evidence && evidence.querySelector('summary') === document.activeElement;
  body.innerHTML = gameSheet();
  // Live repainting must not collapse evidence or steal keyboard focus from its disclosure.
  const nextEvidence = body.querySelector('.provenance-details');
  if (nextEvidence) {
    nextEvidence.open = expanded;
    if (summaryFocused) nextEvidence.querySelector('summary')?.focus({ preventScroll: true });
  }
  wireChart();
}

function gameSheet() {
  const { game: g, hist: H, summary: sm } = S.game || {};
  if (!g) return '<div class="empty"><b>Loading…</b></div>';
  const mkt = S.sheet.chartMkt;
  const tm = (t, side) => {
    const other = side === 'home' ? g.away : g.home;
    const trail = !isPre(g) && (t.score ?? 0) < (other.score ?? 0);
    return `<div class="gs-t ${side === 'home' ? 'h' : ''}${trail ? ' trail' : ''}">${logo(t)}<div style="min-width:0"><div class="a">${esc([t.rank ? `#${t.rank}` : null, t.rec, rotOf(g, side) ? `rot ${rotOf(g, side)}` : null].filter(Boolean).join(' · '))}</div><div class="n">${esc(teamName(t))}${g.poss === side && isLive(g) ? '<span class="poss-dot"></span>' : ''}</div></div>${isPre(g) ? '' : `<div class="s num">${t.score ?? 0}</div>`}</div>`;
  };
  const meta = [g.tv, g.venue?.name, g.neutral ? 'Neutral site' : null, g.confGame ? 'Conference game' : null, g.note].filter(Boolean);
  const follow = (t) => `<button class="chip" type="button" data-follow="${t.id}" aria-pressed="${S.follow.has(t.id)}">${S.follow.has(t.id) ? ICON.starOn.replace('<svg', '<svg width="14" height="14"') : ICON.star.replace('<svg', '<svg width="14" height="14"')}${esc(t.abbr)}</button>`;
  const mine = S.bets.filter((b) => b.legs.some((l) => l.gid === g.id));
  return `
    <div class="gs-h">${tm(g.away, 'away')}<div class="gs-mid"><b>${isLive(g) ? '<span class="dot pulse"></span>' : ''}${esc(clockLabel(g))}</b>${esc(isPre(g) ? dayLabel(g.start, true) : g.detail || '')}</div>${tm(g.home, 'home')}</div>
    <div class="gs-meta">${meta.map((m) => `<span class="tag">${esc(m)}</span>`).join('')}${follow(g.away)}${follow(g.home)}</div>
    ${isLive(g) ? `<div class="gs-sec">${fieldSVG(g, true)}<div class="situ"><span>${g.sit?.text ? `<b>${esc(g.sit.text)}</b>` : ''}${g.last ? ` ${esc(g.last.slice(0, 120))}` : ''}</span>${g.sit?.rz ? '<span class="rz">Red zone</span>' : ''}</div></div>` : ''}
    ${typeof vasPanel === 'function' ? vasPanel(g) : ''}
    ${typeof modelPanel === 'function' ? modelPanel(g) : ''}
    ${injuryReportPanel(g)}
    ${refLinesPanel(g)}
    <div class="gs-grid gs-sec">
      <div>
        <div class="sub-h">Line movement <span class="seg" style="padding:2px" role="group" aria-label="Chart market"><button type="button" data-cm="s" aria-pressed="${mkt === 's'}" style="height:28px">Spread</button><button type="button" data-cm="t" aria-pressed="${mkt === 't'}" style="height:28px">Total</button></span></div>
        <div class="card chart" id="chart">${chartSVG(g, H, mkt)}</div>
        ${H ? `<button type="button" class="tm-open" data-tm-open="${g.id}" data-tm-mkt="${mkt}">Replay the line, book by book</button>` : ''}
      </div>
      <div>${numbersPanel(g)}</div>
    </div>
    <div class="gs-sec"><div class="sub-h">Every book <span class="bt-note">Tap a price to open its sportsbook</span><span class="seg bt-seg" role="group" aria-label="Book table market"><button type="button" data-tm="s" aria-pressed="${(S.sheet.tableMkt || 's') === 's'}">Spread</button><button type="button" data-tm="t" aria-pressed="${S.sheet.tableMkt === 't'}">Total</button><button type="button" data-tm="ml" aria-pressed="${S.sheet.tableMkt === 'ml'}">Money</button></span></div>${bookTable(g)}</div>
    <div class="gs-grid gs-sec even">
      <div>${splitsPanel(g)}</div>
      <div>${keysPanel(g)}</div>
    </div>
    ${g.h1 || g.tt ? `<div class="gs-sec"><div class="sub-h">First half &amp; team totals</div>${halfPanel(g)}</div>` : ''}
    ${!isPre(g) && sm ? livePanel(g, sm) : ''}
    ${mine.length ? `<div class="gs-sec"><div class="sub-h">Your bets here</div><div class="bets">${mine.map(betCard).join('')}</div></div>` : ''}
    <p class="note" style="margin-top:24px">${esc(spreadWords(g[favSide(g) || 'home'], lineFor(g, favSide(g) || 'home', g.mkt)))} ${esc(totalWords(g.mkt?.t))}</p>`;
}

// ------------------------------------------------------------ chart
let chartActive = false;
function chartModel(g, H, mkt) {
  if (!H) return null;
  // Plot from the favorite's side, "points favored by", so up means the favorite got more expensive.
  const favHome = (g.mkt?.s ?? g.close?.s ?? -1) <= 0;
  const conv = (v) => (mkt === 't' ? v : favHome ? -v : v);
  const series = [];
  const books = ['cons', ...visibleBooks().map((b) => b.key)];
  for (const k of books) {
    const pts = (H.b?.[k]?.[mkt] || []).map((p) => [p[0], conv(p[1])]);
    if (pts.length) series.push({ key: k, pts });
  }
  const open = H.open?.[mkt] != null ? { t: H.open.at, v: conv(H.open[mkt]) } : null;
  const live = (H.l?.[mkt] || []).map((p) => [p[0], conv(p[1])]);
  const ko = Date.parse(g.start);
  const end = isPre(g) ? serverNow() : isLive(g) ? serverNow() : Math.max(ko + 4 * 3600e3, ...(live.length ? [live.at(-1)[0]] : [ko]));
  const firstSeen = Math.min(...series.flatMap((s) => [s.pts[0][0]]), Infinity);
  const t0 = open?.t && open.t < firstSeen ? open.t : Number.isFinite(firstSeen) ? firstSeen : end - 3600e3;
  const vals = [...series.flatMap((s) => s.pts.map((p) => p[1])), ...(open ? [open.v] : []), ...live.map((p) => p[1])];
  if (!vals.length) return null;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  const moves = (H.moves || []).filter((m) => m.mkt === mkt && m.t >= t0);
  return { series, open, live, t0, t1: Math.max(end, t0 + 60e3), lo: Math.floor(lo * 2) / 2 - 0.5, hi: Math.ceil(hi * 2) / 2 + 0.5, ko, moves, favHome, firstSeen };
}
// Time runs left to right, but hours before the first recorded point are squeezed so the tracked part is readable.
function chartScale(M, W) {
  // No book history yet means firstSeen is Infinity: that's not a gap, and drawing it would throw.
  const gapEnd = Number.isFinite(M.firstSeen) && M.open?.t && M.firstSeen - M.open.t > 6 * 3600e3 ? M.firstSeen : null;
  const L = 44, R = W - 12;
  if (!gapEnd) return { X: (t) => L + ((t - M.t0) / (M.t1 - M.t0)) * (R - L), inv: (x) => M.t0 + ((x - L) / (R - L)) * (M.t1 - M.t0), gapEnd: null, L, R };
  const gw = (R - L) * 0.14;
  const X = (t) => (t <= gapEnd ? L + ((t - M.t0) / (gapEnd - M.t0)) * gw : L + gw + ((t - gapEnd) / (M.t1 - gapEnd)) * (R - L - gw));
  const inv = (x) => (x <= L + gw ? M.t0 + ((x - L) / gw) * (gapEnd - M.t0) : gapEnd + ((x - L - gw) / (R - L - gw)) * (M.t1 - gapEnd));
  return { X, inv, gapEnd, L, R };
}
const stepAt = (pts, t) => { let v = null; for (const p of pts) { if (p[0] <= t) v = p[1]; else break; } return v; };

function chartSVG(g, H, mkt) {
  const M = chartModel(g, H, mkt);
  if (!M) return `<div class="empty" style="padding:32px 8px"><b>${H ? 'No line history yet' : 'Loading history…'}</b>${H ? 'The app records every change from now on. Lines usually open Sunday.' : ''}</div>`;
  const W = 640, Ht = 240, T = 12, B = Ht - 26;
  const sc = chartScale(M, W);
  const Y = (v) => T + ((M.hi - v) / (M.hi - M.lo)) * (B - T);
  const step = M.hi - M.lo > 16 ? 4 : M.hi - M.lo > 8 ? 2 : M.hi - M.lo > 3 ? 1 : 0.5;
  let grid = '';
  for (let v = Math.ceil(M.lo / step) * step; v <= M.hi; v += step) {
    const label = mkt === 't' ? fmtTot(v) : fmtPts(-v);
    grid += `<line class="gl" x1="${sc.L}" x2="${sc.R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ax" x="${sc.L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(label)}</text>`;
  }
  const path = (pts, tEnd) => {
    if (!pts.length) return '';
    let d = `M${sc.X(pts[0][0]).toFixed(1)},${Y(pts[0][1]).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) d += ` H${sc.X(pts[i][0]).toFixed(1)} V${Y(pts[i][1]).toFixed(1)}`;
    return `${d} H${sc.X(tEnd).toFixed(1)}`;
  };
  const tEndPre = isPre(g) ? M.t1 : Math.min(M.ko, M.t1);
  const focus = S.sheet.focus;
  const colors = {};
  const lines = M.series.map((s, i) => {
    const color = s.key === 'cons' ? 'var(--ink)' : `hsl(${(i * 47 + 200) % 360} 55% 50%)`;
    colors[s.key] = color;
    const cls = s.key === 'cons' ? 'ser cons' : `ser${focus ? (focus === s.key ? ' focus' : ' dim') : ''}`;
    return `<path class="${cls}" d="${path(s.pts, tEndPre)}" style="${s.key === 'cons' ? '' : `stroke:${color}`}"/>`;
  }).join('');
  const cons = M.series.find((s) => s.key === 'cons') || M.series[0];
  const gap = M.open && cons && M.open.t < cons.pts[0][0] ? `<path class="gap" d="M${sc.X(M.open.t).toFixed(1)},${Y(M.open.v).toFixed(1)} L${sc.X(cons.pts[0][0]).toFixed(1)},${Y(cons.pts[0][1]).toFixed(1)}"/>` : '';
  const live = M.live.length ? `<path class="ser live" d="${path(M.live, M.t1)}"/>` : '';
  const ko = M.ko > M.t0 && M.ko < M.t1 ? `<line class="ko" x1="${sc.X(M.ko)}" x2="${sc.X(M.ko)}" y1="${T}" y2="${B}"/><text class="kol" x="${sc.X(M.ko) + 4}" y="${T + 10}">Kickoff</text>` : '';
  const mk = M.moves.map((m) => { const v = cons ? stepAt(cons.pts, m.t) : null; return v == null ? '' : `<circle class="mk" cx="${sc.X(m.t).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="5"><title>${esc(moveWord[m.kind])}</title></circle>`; }).join('');
  const openDot = M.open ? `<circle class="open" cx="${sc.X(M.open.t || M.t0).toFixed(1)}" cy="${Y(M.open.v).toFixed(1)}" r="4.5"><title>Opened</title></circle>` : '';
  const last = cons?.pts.at(-1);
  const nowDot = last ? `<circle class="now" cx="${sc.X(tEndPre).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="4"/>` : '';
  // x labels: open, gap end, now
  const xl = [];
  if (M.open?.t) xl.push([sc.X(M.open.t), `Opened ${dayLabel(new Date(M.open.t).toISOString())}`, 'start']);
  xl.push([sc.R, isPre(g) ? 'Now' : isFinal(g) ? 'Final' : 'Now', 'end']);
  if (sc.gapEnd) xl.push([sc.X(sc.gapEnd), `Tracking since ${timeLabel(new Date(sc.gapEnd).toISOString())}`, 'start']);
  const xlab = xl.map(([x, t, a]) => `<text class="ax" x="${x.toFixed(1)}" y="${Ht - 6}" text-anchor="${a}">${esc(t)}</text>`).join('');
  const legend = M.series.map((s) => `<button class="lg" type="button" data-focus="${s.key}" aria-pressed="${focus === s.key}"><i style="background:${colors[s.key]}"></i>${esc(bookName(s.key))}</button>`).join('');
  const fav = M.favHome ? g.home : g.away;
  const note = mkt === 't' ? 'Total points. Up means the total went up.' : `${fav.abbr}'s spread. Up means ${fav.abbr} became a bigger favorite.`;
  S.chart = { M, sc, Y, W, Ht, T, B, colors, tEndPre };
  return `<svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Line movement chart">${grid}${gap}${lines}${live}${ko}${openDot}${mk}${nowDot}${xlab}<line class="cur" id="cur" x1="0" x2="0" y1="${T}" y2="${B}" visibility="hidden"/></svg>
    <div class="tip" id="tip" hidden></div>
    <div class="legend">${legend}</div>
    <div class="chart-note">${esc(note)} ${M.live.length ? 'Dashed: the live in-game line.' : ''} ${M.moves.length ? 'Red dots: steam or key-number moves.' : ''} Drag across the chart to read any moment.</div>`;
}

function wireChart() {
  const box = $('#chart');
  const svg = box?.querySelector('svg');
  if (!svg || !S.chart) return;
  const tip = $('#tip'), cur = $('#cur');
  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * S.chart.W;
    const { M, sc } = S.chart;
    if (x < sc.L || x > sc.R) return hide();
    const t = sc.inv(x);
    chartActive = true;
    cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.setAttribute('visibility', 'visible');
    const mkt = S.sheet.chartMkt;
    const rows = M.series.map((s) => [s.key, stepAt(s.pts, Math.min(t, S.chart.tEndPre))]).filter((r) => r[1] != null);
    const lv = t > M.ko && M.live.length ? stepAt(M.live, t) : null;
    const fmt = (v) => (mkt === 't' ? fmtTot(v) : fmtPts(-v));
    const when = new Date(t);
    tip.innerHTML = `<b>${esc(when.toLocaleDateString([], { weekday: 'short' }))} ${esc(when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</b>${lv != null ? `<div><span>Live</span><strong class="num">${esc(fmt(lv))}</strong></div>` : ''}${rows.slice(0, 9).map(([k, v]) => `<div><span>${esc(bookName(k))}</span><strong class="num">${esc(fmt(v))}</strong></div>`).join('')}`;
    tip.hidden = false;
    const px = (x / S.chart.W) * box.clientWidth;
    tip.style.left = `${clamp(px, 80, box.clientWidth - 80)}px`;
  };
  const hide = () => { chartActive = false; tip.hidden = true; cur.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') setTimeout(hide, 1500); });
}

// ------------------------------------------------------------ sheet panels
function bookTable(g) {
  const live = isLive(g);
  const src = live ? g.live || {} : g.books || {};
  const keys = ['cons', ...(!live ? ['open'] : []), ...visibleBooks().map((b) => b.key)];
  const best = {};
  for (const [m, s] of [['s', 'away'], ['s', 'home'], ['t', 'over'], ['t', 'under'], ['ml', 'away'], ['ml', 'home']]) best[`${m}${s}`] = bestOf(src, m, s);
  const cell = (k, m, side) => {
    const L = k === 'open' ? { s: g.open?.s, so: [null, null], t: g.open?.t, to: [null, null], ml: g.open?.ml || [null, null] } : src[k];
    const p = sideOf(L, m, side);
    if (!p || (p.line == null && p.odds == null)) {
      const q = live && k !== 'cons' && k !== 'open' ? sideOf(g.books?.[k], m, side) : null;
      if (q && (q.line != null || q.odds != null)) return `<span class="px num na pre" title="No live feed for this book. Its last pregame number.">${esc(m === 'ml' ? fmtOdds(q.odds) : m === 't' ? `${side === 'over' ? 'o' : 'u'}${fmtTot(q.line)}` : fmtPts(q.line))}<small>Pregame</small></span>`;
      return '<span class="px na">—</span>';
    }
    const b = best[`${m}${side}`];
    const isBest = k !== 'cons' && k !== 'open' && !!b && !isFinal(g) && (b.book === k || (p.odds === b.odds && (m === 'ml' || p.line === b.line) && quoteCanAct(L, g, m, side)));   // ties count
    const main = m === 'ml' ? fmtOdds(p.odds) : m === 't' ? `${side === 'over' ? 'o' : 'u'}${fmtTot(p.line)}` : fmtPts(p.line);
    const flash = flashAttr(g.id, live ? 'live' : 'pre', k, m);
    const old = isOld(L);
    const cls = `px num${isBest ? ' best' : ''}${L?.m ? ' man' : ''}${flash.cls}${k === 'open' ? ' na' : ''}${old ? ' old' : ''}`;
    const inner = `${esc(main)}${m !== 'ml' && p.odds != null ? `<small>${esc(fmtOdds(p.odds))}</small>` : ''}${k !== 'open' ? quoteStatusHTML(L, g, m, side) : ''}`;
    const who = side === 'over' ? 'Over' : side === 'under' ? 'Under' : teamName(g[side]);
    const label = [bookFull(k), `${who} ${main}`, m !== 'ml' ? fmtOdds(p.odds) : '', isBest ? 'best price' : '', L?.m ? 'typed in' : '', flash.label, quoteFreshness(L, g, m, side).status].filter(Boolean).join(', ');
    if (k === 'open' || isFinal(g) || !quoteCanAct(L, g, m, side)) return sportsbookPrice(g,L,m,side,k,label,`<span class="${cls}"${flash.style}>${inner}</span>`);
    return sportsbookPrice(g,L,m,side,k,label,`<button type="button" class="${cls}"${flash.style} data-bet="${g.id}|${m}|${side}|${k}" aria-label="${esc(label)}">${inner}</button>`);
  };
  const rows = keys.map((k) => {
    const b = S.books.find((x) => x.key === k);
    const L = src[k];
    const age = L?.m ? `typed ${ago(L.at)}` : live && !L && k !== 'cons' && g.books?.[k] ? 'no live feed · last pregame shown' : !L && k !== 'cons' && k !== 'open' ? 'no price posted' : L?.src === 'vsin' ? 'via VSiN' : L?.src === 'pin' ? 'Pinnacle feed' : k === 'open' && g.open?.at ? dayLabel(new Date(g.open.at).toISOString()) : '';
    const op = g.opens?.[k]?.s != null && !live ? `opened ${fmtPts(favSide(g) === 'away' ? -g.opens[k].s : g.opens[k].s)}` : '';
    return `<tr class="${k === 'cons' ? 'cons' : ''}${myBkCls(k)}"><td><div class="bk">${myBkStar(k)}${esc(bookName(k))}${b?.sharp ? '<span class="tag sharp">Sharp</span>' : ''}</div><small class="faint" style="font-size:11px">${esc([age, op].filter(Boolean).join(' · ') || (b && !b.feed && !L ? 'counter only' : ''))}</small></td>
      <td class="c-s">${cell(k, 's', 'away')}</td><td class="c-s">${cell(k, 's', 'home')}</td><td class="c-t">${cell(k, 't', 'over')}</td><td class="c-t">${cell(k, 't', 'under')}</td><td class="c-ml">${cell(k, 'ml', 'away')}</td><td class="c-ml">${cell(k, 'ml', 'home')}</td></tr>`
      + (k === 'cons' ? modelBookRow(g) : '');
  }).join('');
  return `<div class="card" style="overflow-x:auto;padding-top:14px"><table class="btable m-${S.sheet.tableMkt || 's'}"><thead><tr><th>${live ? 'Live' : 'Book'}</th><th class="c-s">${esc(g.away.abbr)}</th><th class="c-s">${esc(g.home.abbr)}</th><th class="c-t">Over</th><th class="c-t">Under</th><th class="c-ml">${esc(g.away.abbr)} ML</th><th class="c-ml">${esc(g.home.abbr)} ML</th></tr></thead><tbody>${rows}</tbody></table>
    ${isFinal(g) ? '' : `<button class="addnum" type="button" data-counter="${g.id}">${ICON.plus} Add a number from the counter</button>`}</div>`;
}

// The model's own numbers as a row of the every-book table, right under Market, in its own color so it reads as a
// comparison, not a price: fair spread, its total, and its no-vig moneyline (views.js modelSide). Never a bet button.
function modelBookRow(g) {
  if (typeof modelSide !== 'function' || typeof modelMargin !== 'function' || modelMargin(g) == null) return '';
  const v = (side, mkt) => { const t = modelSide(g, side, mkt); return t ? `<span class="px num mdl-x" title="The model's fair number. An estimate, not a price you can bet.">${esc(t)}</span>` : '<span class="px na">—</span>'; };
  return `<tr class="mdl-row"><td><div class="bk">Model <span class="tag mdl-tag">Mine</span></div><small class="faint" style="font-size:11px">fair numbers, no vig · an estimate</small></td>
      <td class="c-s">${v('away', 's')}</td><td class="c-s">${v('home', 's')}</td><td class="c-t">${v('over', 't')}</td><td class="c-t">${v('under', 't')}</td><td class="c-ml">${v('away', 'ml')}</td><td class="c-ml">${v('home', 'ml')}</td></tr>`;
}

function numbersPanel(g) {
  const out = [];
  const m = g.mkt, c = closeOf(g);
  const fav = favSide(g);
  if (fav && m?.s != null) out.push([`${g[fav].abbr} spread`, fmtPts(-Math.abs(m.s)), g.open?.s != null ? `Opened ${fmtPts(fav === 'home' ? g.open.s : -g.open.s)}${c ? ` · closed ${fmtPts(fav === 'home' ? c.s : -c.s)}` : ''}` : '']);
  if (m?.t != null) out.push(['Total', fmtTot(m.t), g.open?.t != null ? `Opened ${fmtTot(g.open.t)}${c ? ` · closed ${fmtTot(c.t)}` : ''}` : '']);
  // the model: ESPN's FPI win chance turned into points
  if (g.fpi != null) {
    const ms = spreadFromWin(g.fpi);
    const mf = ms < 0 ? 'home' : 'away';
    const edge = null; // Upstream FPI creation/as-of evidence is absent, so no actionable market comparison.
    out.push(['ESPN FPI reference', `${g[mf].abbr} ${fmtPts(-Math.abs(ms))}`, `${fmtPct(g.fpi >= 0.5 ? g.fpi : 1 - g.fpi)} win chance for ${g[g.fpi >= 0.5 ? 'home' : 'away'].abbr} · prediction timestamp unavailable; no earned signal CLV`]);
  }
  const pin = g.books?.pin;
  if (pin?.ml?.[0] != null && pin?.ml?.[1] != null && quotePairCanDevig(pin, g, 'ml')) {
    const nv = noVig(pin.ml[0], pin.ml[1]);
    out.push(['Pinnacle fair', fmtPct(Math.max(nv.a, nv.b), 1), `No-vig win chance for ${g[nv.a >= nv.b ? 'home' : 'away'].abbr}${g.pinLimit ? ` · limit ${fmtMoney(g.pinLimit)}` : ''}`]);
  }
  const w = g.wx || {};
  if (w.dome) out.push(['Weather', 'Dome', 'Indoors']);
  else if (w.wind != null || w.temp != null) out.push(['Wind', w.wind != null ? `${w.wind}<small>mph</small>` : '—', [w.gust ? `gusts ${w.gust}` : null, w.dir, w.temp != null ? `${w.temp}°` : null, w.pop != null ? `${w.pop}% rain` : null, w.cond].filter(Boolean).join(' · ')]);
  if (g.tickets) out.push(['Bets tracked', g.tickets.toLocaleString(), 'Tickets in the public count']);
  const windy = w.wind >= 15 ? `<p class="quote"><b>Windy.</b> Sustained wind around ${w.wind} mph with gusts to ${w.gust} tends to cut deep passing and long kicks, which pulls scoring down.</p>` : '';
  return `<div class="sub-h">The numbers</div><div class="kv" style="grid-template-columns:1fr 1fr">${out.slice(0, 6).map(([k, v, x]) => `<div><div class="k">${esc(k)}</div><div class="v num">${v}</div><div class="x">${esc(x)}</div></div>`).join('')}</div>${windy}${integrityGamePanel(g)}`;
}

function splitsPanel(g) {
  const sp = g.splits;
  if (!sp || (!sp.s && !sp.t && !sp.ml)) return `<div class="sub-h">Where the money is</div><div class="card empty" style="padding:24px 16px;font-size:13px">No public betting splits for this game yet.</div>`;
  const bar = (label, left, right, a) => (a == null ? '' : `<div class="sp-row"><span>${esc(label)}</span><div class="bar2"><i style="width:${Math.max(a, 12)}%">${esc(left)} ${a}%</i><i>${100 - a}% ${esc(right)}</i></div></div>`);
  const part = (title, s, left, right, flip) => (!s ? '' : `<div class="sp"><div class="sp-h">${esc(title)}<span>${esc(left)} vs ${esc(right)}</span></div>${bar('Tickets', left, right, flip ? 100 - s.tix : s.tix)}${bar('Money', left, right, s.money == null ? null : flip ? 100 - s.money : s.money)}</div>`);
  const sig = signals(g);
  return `<div class="sub-h">Where the money is <span>Action Network public count</span></div><div class="card splits">
    ${part('Spread', sp.s, g.away.abbr, g.home.abbr, true)}${part('Total', sp.t, 'Over', 'Under', false)}${part('Moneyline', sp.ml, g.away.abbr, g.home.abbr, true)}
    ${sig.length ? sig.map((s) => `<p class="signal">${s.text}</p>`).join('') : '<p class="signal muted">No split between the public and the line movement yet.</p>'}</div>`;
}

function keysPanel(g) {
  const k = S.keys;
  const m = g.mkt;
  if (!k?.n || m?.s == null) return `<div class="sub-h">Key numbers</div><div class="card empty" style="padding:24px 16px;font-size:13px">Loading last season's margins…</div>`;
  const L = Math.abs(m.s);
  const lo = Math.max(1, Math.floor(L) - 6), hi = Math.floor(L) + 7;
  const range = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const mx = Math.max(...range.map((x) => k.margin[x] || 0), 1);
  const pct = (x) => ((k.margin[x] || 0) / k.n) * 100;
  const land = Number.isInteger(L) ? [L] : [Math.floor(L), Math.ceil(L)];
  const fav = favSide(g);
  const text = Number.isInteger(L)
    ? `At ${fmtPts(-L)}, a ${L}-point ${fav ? `${g[fav].abbr} ` : ''}win is a push. That exact margin happened in ${pct(L).toFixed(1)}% of NFL games last season.`
    : `At ${fmtPts(-L)}, a ${Math.ceil(L)}-point ${fav ? `${g[fav].abbr} ` : ''}win covers and a ${Math.floor(L)}-point win doesn't. ${Math.floor(L)} happened in ${pct(Math.floor(L)).toFixed(1)}% of games last season, ${Math.ceil(L)} in ${pct(Math.ceil(L)).toFixed(1)}%.`;
  const nearKey = [3, 7, 10, 14].find((x) => Math.abs(x - L) <= 1);
  return `<div class="sub-h">Key numbers <span>${k.season} NFL finals</span></div><div class="card keys">
    <div class="hist">${range.map((x) => `<div class="${land.includes(x) ? 'on' : [3, 7, 10, 14, 17, 21, 24, 28].includes(x) ? 'k' : ''}" title="${x}: ${pct(x).toFixed(1)}%"><i style="height:${((k.margin[x] || 0) / mx) * 100}%"></i><span>${x}</span></div>`).join('')}</div>
    <p>${esc(text)}${nearKey ? ` <b>${nearKey} is a key number</b>: getting the hook on the right side of it is worth shopping for.` : ''}</p></div>`;
}

function halfPanel(g) {
  const h = g.h1 || {};
  const keys = ['cons', ...visibleBooks().map((b) => b.key)].filter((k) => h[k]);
  const rows = keys.map((k) => {
    const L = h[k];
    const c = (m, side) => {
      const p = sideOf(L, m, side);
      if (p?.line == null) return '<span class="px na" aria-hidden="true">—</span>';
      const main = m === 'h1t' ? `${side === 'over' ? 'o' : 'u'}${fmtTot(p.line)}` : fmtPts(p.line);
      const who = side === 'over' ? 'First-half over' : side === 'under' ? 'First-half under' : `${teamName(g[side])} first half`;
      const detail = `${esc(main)}<small>${esc(fmtOdds(p.odds))}</small>${quoteStatusHTML(L,g,m,side)}`;
      if (isFinal(g) || !quoteCanAct(L,g,m,side)) return `<span class="px num old">${detail}</span>`;
      return sportsbookPrice(g,L,m,side,k,`${bookFull(k)}, ${who} ${main}`,`<button type="button" class="px num" data-bet="${g.id}|${m}|${side}|${k}" aria-label="${esc(`${bookFull(k)}, ${who} ${main}, ${fmtOdds(p.odds)}`)}">${detail}</button>`);
    };
    return `<tr><td><div class="bk">${esc(bookName(k))}</div></td><td>${c('h1s', 'away')}</td><td>${c('h1s', 'home')}</td><td>${c('h1t', 'over')}</td><td>${c('h1t', 'under')}</td></tr>`;
  }).join('');
  const tt = g.tt ? ['away', 'home'].filter((s) => g.tt[s]).map((s) => `<div><div class="k">${esc(g[s].abbr)} team total</div><div class="v num">${fmtTot(g.tt[s].pts)}</div><div class="x">o ${esc(fmtOdds(g.tt[s].over))} · u ${esc(fmtOdds(g.tt[s].under))}${quoteStatusHTML(g.tt[s],g,'tt','over')}<small>${esc(integrityUTC(quoteEvidence(g.tt[s],'tt','over')?.source_observed_at))} · ${esc(quoteEvidence(g.tt[s],'tt','over')?.source || 'source unavailable')}</small></div></div>`).join('') : '';
  return `<div class="gs-grid">${rows ? `<div class="card" style="overflow-x:auto;padding-top:14px"><table class="btable"><thead><tr><th>1st half</th><th>${esc(g.away.abbr)}</th><th>${esc(g.home.abbr)}</th><th>Over</th><th>Under</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div></div>'}${tt ? `<div class="kv" style="grid-template-columns:1fr 1fr;align-self:start">${tt}</div>` : ''}</div>`;
}

function livePanel(g, sm) {
  const parts = [];
  if (sm.wp?.length > 2) {
    const W = 640, H = 150, n = sm.wp.length;
    const X = (i) => 8 + (i / (n - 1)) * (W - 16), Y = (v) => 8 + ((100 - v) / 100) * (H - 16);
    const d = sm.wp.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    const last = sm.wp.at(-1);
    parts.push(`<div><div class="sub-h">Win probability <span>${esc(g.home.abbr)} ${last.toFixed(0)}% · per play</span></div><div class="card chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Win probability"><line class="gl" x1="8" x2="${W - 8}" y1="${Y(50)}" y2="${Y(50)}" stroke-dasharray="3 4"/><text class="ax" x="10" y="18">${esc(g.home.abbr)}</text><text class="ax" x="10" y="${H - 10}">${esc(g.away.abbr)}</text><polyline points="${d}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/><circle cx="${X(n - 1)}" cy="${Y(last)}" r="4" fill="var(--accent)"/></svg></div></div>`);
  }
  if (sm.box) {
    const order = ['yardsPerPlay', 'totalYards', 'netPassingYards', 'rushingYards', 'turnovers', 'thirdDownEff', 'firstDowns', 'possessionTime', 'totalPenaltiesYards'];
    const rows = order.filter((k) => sm.box[k]).map((k) => {
      const r = sm.box[k];
      const a = parseFloat(r.away), h = parseFloat(r.home);
      const better = k === 'turnovers' || k === 'totalPenaltiesYards' ? (a < h ? 'a' : h < a ? 'h' : '') : a > h ? 'a' : h > a ? 'h' : '';
      return `<tr><td class="${better === 'a' ? 'lead' : 'lag'}">${esc(r.away ?? '—')}</td><td>${esc(r.label)}</td><td class="${better === 'h' ? 'lead' : 'lag'}">${esc(r.home ?? '—')}</td></tr>`;
    }).join('');
    parts.push(`<div><div class="sub-h">Box score <span>${esc(g.away.abbr)} · ${esc(g.home.abbr)}</span></div><div class="card" style="padding:4px 0"><table class="box">${rows}</table></div></div>`);
  }
  const scoring = (sm.scoring || []).slice(-8).reverse();
  const sc = scoring.length ? `<div class="gs-sec"><div class="sub-h">Scoring</div><div class="card list">${scoring.map((p) => `<div class="li"><span class="tag">${esc(p.type || '')}</span><div><div>${esc((p.text || '').slice(0, 110))}</div><div class="m">${esc(quarter(p.q || 1))} ${esc(p.clock || '')}</div></div><div class="v num">${p.a}–${p.h}</div></div>`).join('')}</div></div>` : '';
  return `${parts.length ? `<div class="gs-grid gs-sec even">${parts.join('')}</div>` : ''}${sc}`;
}

// ------------------------------------------------------------ bet slip
const MKT_NAME = { s: 'Spread', t: 'Total', ml: 'Moneyline', h1s: '1st-half spread', h1t: '1st-half total', tt: 'Team total' };
function legFrom(g, mkt, side, book) {
  const src = mkt.startsWith('h1') ? g.h1 : isLive(g) ? g.live : g.books;
  const L = book ? src?.[book] : null;
  const p = sideOf(L, mkt, side) || {};
  return { gid: g.id, mkt, side, line: p.line ?? null, odds: p.odds ?? -110, book: book && book !== 'cons' && book !== 'open' ? book : '', live: isLive(g), entry_snapshot_id: quoteSnapshotId(L, mkt, side) };
}
function legLabel(g, l) {
  const t = l.side === 'home' || l.side === 'away' ? g[l.side] : null;
  if (l.mkt === 's') return `${t.abbr} ${fmtPts(l.line)}`;
  if (l.mkt === 'h1s') return `${t.abbr} 1H ${fmtPts(l.line)}`;
  if (l.mkt === 'ml') return `${t.abbr} ML`;
  if (l.mkt === 't') return `${l.side === 'over' ? 'Over' : 'Under'} ${fmtTot(l.line)}`;
  if (l.mkt === 'h1t') return `1H ${l.side === 'over' ? 'Over' : 'Under'} ${fmtTot(l.line)}`;
  if (l.mkt === 'tt') return `${g[l.team].abbr} ${l.side === 'over' ? 'o' : 'u'}${fmtTot(l.line)}`;
  return '';
}
// The fair price for the side from the sharpest book that has it, with the vig removed.
// The sharp read for one bet: the same calculation Edge Finder shows, so the slip and the list always agree.
// Pre-game only; live prices aren't compared. Returns { p, push, ev, book, est, conf } or null.
function fairFor(g, l) {
  if (!g || !isPre(g) || typeof edgePrice !== 'function') return null;
  const r = edgePrice(g, l.mkt, l.side, l.mkt === 'ml' ? null : l.line, l.odds, l.book || null);
  if (r && recordDisplayedSignal(g, { ...r, mkt: l.mkt, side: l.side, line: l.line, odds: l.odds, book: l.book }, 'edge-existing-v1') !== 'RECORDED') return null;
  return r ? { p: r.p, push: r.push, ev: r.ev, book: r.src, est: r.est, conf: r.conf } : null;
}

// Where a bet slip was opened from (a game, Edges, Sweat Mode, the Time Machine) and how far down you were, so
// Add to parlay and Save bet put you back there instead of closing everything onto the tab underneath.
function sheetOrigin() {
  const s = S.sheet;
  if (!s) return null;
  if (s.kind === 'slip') return s.returnTo || null;
  const scroll = $('#dlgIn')?.scrollTop || 0;
  if (s.kind === 'game') return { kind: 'game', gid: s.gid, scroll };
  if (s.kind === 'edges' || s.kind === 'sweat') return { kind: s.kind, scroll };
  if (s.kind === 'tm') return { kind: 'tm', gid: s.gid, mkt: s.mkt, scroll };
  return null;
}
function returnFromSlip(r) {
  if (r?.kind === 'game') openGame(r.gid);
  else if (r?.kind === 'edges' && typeof edgeOpen === 'function') edgeOpen();
  else if (r?.kind === 'sweat' && typeof sweatOpen === 'function') sweatOpen();
  else if (r?.kind === 'tm' && typeof tmOpen === 'function') tmOpen(r.gid, r.mkt);
  else { closeSheet(); return; }
  if (r.scroll) requestAnimationFrame(() => requestAnimationFrame(() => { const box = $('#dlgIn'); if (box) box.scrollTop = r.scroll; }));
}

function openSlip(opts = {}) {
  let slip;
  if (opts.parlay) slip = { legs: S.parlay.map((l) => ({ ...l })), stake: null, book: S.parlay.find((l) => l.book)?.book || '', parlay: true };
  else if (opts.gid) {
    const g = gameById(opts.gid);
    const l = legFrom(g, opts.mkt, opts.side, opts.book);
    slip = { legs: [l], stake: null, book: l.book, odds: l.odds };
  } else slip = { legs: [], stake: null, book: '', pick: true };
  slip.placed = new Date(serverNow()).toISOString();
  S.sheet = { kind: 'slip', slip, returnTo: sheetOrigin() };
  paintSlip();
  showSheet('slip', true);
  if (slip.pick) return ensurePickerGames(slip);
}

// Book icons shipped in public/icons/books; books without one get a clean monogram.
const BOOK_ICON = new Set(['circa', 'stn', 'czr', 'mgm', 'sp', 'wg', 'wynn', 'dk', 'fd', 'pin']);
function bookIcon(k, size = 32) {
  // BetMGM Nevada is the one book this app links into, so its mark is always a way in — wherever
  // it appears (slip, books sheet, bets), tapping it opens BetMGM. boot.js handles it first, so it
  // never also fires whatever the mark happens to be sitting inside.
  if (k === 'mgm') return `<img class="bk-ico bk-go" src="icons/books/mgm.png" width="${size}" height="${size}" alt="BetMGM" title="Open BetMGM" data-mgmgo="1" loading="lazy">`;
  if (BOOK_ICON.has(k)) return `<img class="bk-ico" src="icons/books/${k}.png" width="${size}" height="${size}" alt="" loading="lazy">`;
  const name = k === 'other' ? '…' : (S.books.find((b) => b.key === k)?.short || k).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return `<span class="bk-ico bk-mono" style="width:${size}px;height:${size}px" aria-hidden="true">${esc(name)}</span>`;
}
// Every book's price for this exact pick, best first, as big tappable tiles. Tapping one switches the slip to it.
function slipBooksHTML(g, l, sel) {
  const src = (l.mkt.startsWith('h1') ? g.h1 : isLive(g) ? g.live : g.books) || {};
  const m = l.mkt === 'h1s' ? 'h1s' : l.mkt;
  const rows = [];
  for (const b of visibleBooks()) {
    const L = src[b.key];
    const p = sideOf(L, m, l.side);
    if (!p || p.odds == null || (m !== 'ml' && p.line == null)) continue;
    if (quoteCanAct(L, g, l.mkt, l.side)) rows.push({ k: b.key, p, typed: !!L?.m, old: isOld(L) });
  }
  if (!rows.length) return '';
  const best = bestOf(src, m, l.side)?.book;
  rows.sort((a, b) => (a.k === best ? -1 : b.k === best ? 1 : 0) || (better(m, l.side, a.p, b.p) ? -1 : better(m, l.side, b.p, a.p) ? 1 : 0));
  const priceTxt = (p) => (m === 'ml' ? fmtOdds(p.odds) : `${m === 't' || m === 'h1t' ? (l.side === 'over' ? 'o' : 'u') + fmtTot(p.line) : fmtPts(p.line)} ${fmtOdds(p.odds)}`);
  return `<div class="slip-books-h"><span>Where to bet</span><span>Tap a book to use its price · <button type="button" class="k-link" data-books>book links</button></span></div>
    <div class="slip-books" role="group" aria-label="Choose a book">${rows.map((r) => `<button type="button" class="bk-tile${sel === r.k ? ' on' : ''}${r.old ? ' old' : ''}" data-slip-book="${r.k}" aria-pressed="${sel === r.k}" aria-label="${esc(`${bookFull(r.k)}: ${priceTxt(r.p)}${r.k === best ? ', best price' : ''}${r.typed ? ', typed in' : ''}${r.old ? ', price may be old' : ''}`.replace(MINUS, 'minus '))}">
      ${bookIcon(r.k)}<span class="bk-n">${esc(bookName(r.k))}</span><span class="bk-p num">${esc(priceTxt(r.p))}</span>${r.k === best ? '<span class="bk-best">Best</span>' : r.typed ? '<span class="bk-best">Typed</span>' : ''}
    </button>`).join('')}
      <button type="button" class="bk-tile${sel === 'other' ? ' on' : ''}" data-slip-book="other" aria-pressed="${sel === 'other'}" aria-label="Another book">${bookIcon('other')}<span class="bk-n">Other</span><span class="bk-p">Type the price</span></button>
    </div>`;
}
// The parlay button follows what's in your parlay right now.
function slipBtnsHTML() {
  const sl = S.sheet.slip;
  const single = sl.legs.length === 1 && !sl.parlay;
  let parlayBtn = '', parlayLine = '';
  if (single) {
    const l = sl.legs[0];
    const n = S.parlay.length;
    const inIt = S.parlay.some((x) => x.gid === l.gid && x.mkt === l.mkt);
    const combo = n && Number.isFinite(l.odds) && Math.abs(l.odds) >= 100 ? toAm(S.parlay.reduce((p, x) => p * dec(x.odds), 1) * dec(l.odds)) : null;
    if (n) parlayLine = `<p class="slip-parlay">Your parlay: ${plural(n, 'leg')} · <span class="num">${esc(fmtOdds(toAm(S.parlay.reduce((p, x) => p * dec(x.odds), 1))))}</span> <button type="button" class="k-link" data-parlay-open>Review</button></p>`;
    parlayBtn = inIt ? `<button class="btn ghost" type="button" data-parlay-open>In your parlay ✓ · Review</button>`
      : n ? `<button class="btn ghost" type="button" data-addleg>Add as leg ${n + 1}${combo != null ? ` · <span class="num">${esc(fmtOdds(combo))}</span>` : ''}</button>`
      : `<button class="btn ghost" type="button" data-addleg>Start a parlay</button>`;
  }
  return `${parlayLine}<div class="row-btns">${parlayBtn}<button class="btn" type="button" data-savebet>Save bet</button></div>`;
}

function paintSlip() {
  const sl = S.sheet.slip;
  const body = $('#dlgBody');
  if (sl.pick && !sl.legs.length) { body.innerHTML = pickerHTML(); return; }
  const legs = sl.legs.map((l) => ({ l, g: gameById(l.gid) })).filter((x) => x.g);
  const single = legs.length === 1;
  const odds = slipOdds();
  const bookOpts = ['', ...S.books.map((b) => b.key), 'other'].map((k) => `<option value="${k}" ${sl.book === k ? 'selected' : ''}>${k ? esc(k === 'other' ? 'Other' : bookFull(k)) : 'Choose a book'}</option>`).join('');
  const lineVal = single && legs[0].l.mkt !== 'ml' ? (legs[0].l.mkt.endsWith('t') || legs[0].l.mkt === 'tt' ? fmtTot(legs[0].l.line) : fmtPts(legs[0].l.line).replace(MINUS, '-')) : '';
  body.innerHTML = `
    <h2 id="dlgTitle">${single ? 'Log this bet' : `${legs.length}-leg parlay`}</h2>
    <p class="lede">${single ? esc(MKT_NAME[legs[0].l.mkt] || '') : 'Every leg has to win. Pushes drop out.'}</p>
    ${legs.map(({ l, g }, i) => `<div class="card slip-pick" style="margin-top:12px"><div><b class="num">${esc(legLabel(g, l))}</b><span>${esc(g.away.abbr)} @ ${esc(g.home.abbr)} · ${esc(isLive(g) ? `live, ${clockLabel(g)}` : `${dayLabel(g.start)} ${timeLabel(g.start)}`)}${rotOf(g, l.side === 'home' ? 'home' : 'away') ? ` · rot ${rotOf(g, l.side === 'home' ? 'home' : 'away')}` : ''}</span></div>${single ? '' : `<span class="num" style="font-weight:600">${esc(fmtOdds(l.odds))}</span><button class="ibtn" type="button" data-rmleg="${i}" aria-label="Remove ${esc(legLabel(g, l))}">✕</button>`}</div>`).join('')}

    <div class="fgrid portfolio-entry-primary">
      ${single && legs[0].l.mkt !== 'ml' ? `<label class="fld">Line<input class="inp" id="slLine" inputmode="text" autocomplete="off" value="${esc(lineVal)}"></label>` : ''}
      <label class="fld">${single ? 'Odds' : 'Ticket odds'}<input class="inp" id="slOdds" inputmode="text" autocomplete="off" value="${esc(Number.isFinite(odds) ? String(odds) : '')}"></label>
      <label class="fld">Stake ($)<input class="inp" id="slStake" inputmode="decimal" autocomplete="off" placeholder="${esc(String(S.unit))}" value="${esc(Number.isFinite(sl.stake) ? String(sl.stake) : '')}"></label>
      <label class="fld">Book on your ticket<select class="inp" id="slBook">${bookOpts}</select></label>
    </div>
    <details class="portfolio-entry-more"><summary>Wager time &amp; note <span>Recorded ${esc(timeLabel(sl.placed))}</span></summary><div class="fgrid">
      <label class="fld full">Actual wager time (your timezone)<input class="inp" id="slPlaced" type="datetime-local" step="1" value="${esc(integrityLocalInput(sl.placed))}"><span class="hint">Use the time shown on your ticket. Earlier bets without captured quote evidence show no recorded source.</span></label>
      <label class="fld full">Note<input class="inp" id="slNote" style="font-weight:500;font-size:15px" placeholder="Optional: why you like it" value="${esc(sl.note || '')}"></label>
    </div></details>
    <div class="err" id="slErr" role="alert"></div>
    <div id="slBtns">${slipBtnsHTML()}</div>
    ${single && !sl.parlay ? `<details class="portfolio-entry-more"><summary>Compare available prices</summary><div>${slipBooksHTML(legs[0].g, legs[0].l, sl.book)}</div></details>` : ''}
    <details class="portfolio-entry-more"><summary>Payout &amp; price analysis</summary><div id="slCalc">${slipCalcHTML()}</div></details>`;
  // Keep the chosen book's tile in view.
  const on = body.querySelector('.bk-tile.on');
  if (on) on.parentElement.scrollLeft = Math.max(0, on.offsetLeft - on.parentElement.offsetLeft - 16);
}
function slipOdds() {
  const sl = S.sheet.slip;
  if (sl.legs.length === 1) return sl.legs[0].odds;
  if (Number.isFinite(sl.odds) && sl.odds !== sl.autoOdds) return sl.odds;
  sl.autoOdds = toAm(sl.legs.reduce((p, l) => p * dec(l.odds), 1));
  return sl.autoOdds;
}
// Payout, implied chance and edge against the sharp fair price. Redrawn on every keystroke.
function slipCalcHTML() {
  const sl = S.sheet.slip;
  const legs = sl.legs.map((l) => ({ l, g: gameById(l.gid) })).filter((x) => x.g);
  const single = legs.length === 1;
  const odds = slipOdds();
  const okOdds = Number.isFinite(odds) && Math.abs(odds) >= 100;
  const win = okOdds && sl.stake > 0 ? toWin(sl.stake, odds) : null;
  const fair = single && okOdds ? fairFor(legs[0].g, legs[0].l) : null;
  const edge = fair ? fair.ev : null;
  const l0 = legs[0]?.l;
  const words = !single || !l0 ? '' : l0.mkt === 's' && Number.isFinite(l0.line) ? spreadWords(legs[0].g[l0.side], l0.line) : l0.mkt === 't' && Number.isFinite(l0.line) ? totalWords(l0.line) : l0.mkt === 'ml' && okOdds ? oddsWords(l0.odds) : '';
  return `<div class="calc"><div><div class="k">To win</div><div class="v num">${win == null ? '—' : fmtMoney(Math.round(win * 100) / 100)}</div></div><div><div class="k">Implied</div><div class="v num">${okOdds ? fmtPct(imp(odds), 1) : '—'}</div></div><div><div class="k">${fair ? `vs ${esc(bookName(fair.book))}${fair.est ? ' (est.)' : ''}` : 'vs sharp'}</div><div class="v num soft">${edge == null ? '—' : `${fair.est ? '≈ ' : ''}${edge >= 0 ? '+' : MINUS}${Math.abs(Math.round(edge * 100))}%`}</div></div></div>
    ${single && !fair ? '<p class="note">Edge unavailable until a fresh quote and immutable signal evidence are verified.</p>' : ''}
    ${kellySlipHTML(fair, odds, okOdds, sl.stake)}
    ${words || fair ? `<p class="note">${esc(words)}${fair ? ` With the cut removed, ${esc(bookName(fair.book))}’s price implies about ${Math.round(fair.p * 100)}% for this side: the market’s estimate, not a sure thing. ${fair.ev > 0 ? `Reading: ${esc(EDGE_CONF[fair.conf] || '')}.` : 'This price is at or below the sharp price.'}` : ''}</p>` : ''}
    ${bookLinkHTML(single ? S.sheet.slip.book : '')}`;
}
// Kelly sizing, only when asked: collapsed by default, never pre-fills the stake, and needs a bankroll you entered.
function kellySlipHTML(fair, odds, okOdds, stake) {
  if (!fair || !okOdds) return '';
  const c = kellyCfg();
  const open = S.sheet?.slip?.kOpen ? ' open' : '';
  if (!c.bankroll) return `<details class="k-slip"${open}><summary>Kelly sizing</summary><p>Kelly sizing needs a bankroll. <button type="button" class="k-link" data-kelly-settings>Set one in Tools</button></p></details>`;
  const k = kellyStake(fair.p * (1 - (fair.push || 0)), odds, fair.push || 0);
  if (!k) return '';
  if (!k.dollars) return `<details class="k-slip"${open}><summary>Kelly sizing</summary><p>At ${esc(fmtOdds(odds))} this is at or below the sharp price, so Kelly sizing is $0.</p></details>`;
  const same = Math.abs((stake || 0) - k.dollars) < 0.5;
  return `<details class="k-slip"${open}><summary>Kelly sizing</summary><p>At your ${esc(kellyName())} settings this works out to <b class="num">${esc(fmtMoney(k.dollars))}</b> (${(k.pct * 100).toFixed(1)}% of your bankroll${k.capped ? ', held to your cap' : ''}). Kelly assumes the win chance is right; if it’s too high, Kelly bets too much.</p>${same ? '<span class="k-on">Stake matches</span>' : `<button type="button" class="k-link" data-kelly-use="${k.dollars}">Put ${esc(fmtMoney(k.dollars))} in the stake</button>`}</details>`;
}
// Where to place it: the book's own site and its Nevada app. You sign in at the book — this app never asks
// for a sportsbook login and never places a bet.
function bookLinkHTML(book) {
  const site = bookSite(book), app = bookApp(book);
  if (!site && !app) return `<p class="book-go"><button type="button" class="k-link" data-books>Where to bet ↗</button><span>Pick a Nevada book to place this at.</span></p>`;
  const links = [site ? `<a class="k-link" href="${site}" target="_blank" rel="noopener noreferrer">Open ${esc(bookFull(book))} ↗</a>` : '',
                 app ? `<a class="k-link" href="${app}" target="_blank" rel="noopener noreferrer">Get the app ↗</a>` : ''].filter(Boolean).join('');
  return `<p class="book-go">${links}<span>You sign in at the book. Prices there can differ from what’s shown here — check the ticket before you bet.</span></p>`;
}

// ------------------------------------------------------------ where to bet
// Every Nevada book on the board, with the two ways in. Nothing here takes a login: the links open the book's
// own site or its App Store page, and the account stays entirely between you and the book.
function openBooks() {
  S.sheet = { kind: 'books' };
  const nv = S.books.filter((b) => b.vegas);
  const off = S.books.filter((b) => !b.vegas);
  const row = (b) => {
    const links = [b.site ? `<a class="btn ghost sm" href="${b.site}" target="_blank" rel="noopener noreferrer">Open site ↗</a>` : '',
                   b.ios ? `<a class="btn ghost sm" href="${b.ios}" target="_blank" rel="noopener noreferrer">Get the app ↗</a>` : ''].filter(Boolean).join('');
    const tags = [b.sharp ? '<span class="tag sharp">Sharp</span>' : '', b.feed ? '<span class="tag">Live on the board</span>' : '<span class="tag">Counter numbers</span>'].join('');
    return `<div class="bk-row">${bookIcon(b.key, 36)}<div class="bk-row-m"><b>${esc(b.name)}</b><div class="tags">${tags}</div></div>
      <div class="bk-row-go">${links || '<span class="m">No app or site — at the window only</span>'}</div></div>`;
  };
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">Where to bet</h2>
    <p class="lede">Pick Six shows the numbers. The bet is placed at the book: these open the book's own site or its Nevada app, where you sign in yourself. This app never asks for a sportsbook login, never stores one, and never places a bet for you.</p>
    ${myBooksPicker()}
    <div class="card bk-note" style="margin-top:16px"><b>Two things Nevada asks first</b>Nevada apps make you sign up in person at the casino once, with ID. After that you can bet from your phone, but only while you're inside the state.</div>
    <div class="sub-h" style="margin-top:20px">Nevada books</div>
    <div class="card list bk-list">${nv.map(row).join('')}</div>
    <div class="sub-h" style="margin-top:20px">On the board for comparison</div>
    <p class="m" style="margin:0 0 8px">${esc(off.map((b) => b.name).join(', '))} don't take Nevada bets. They're here because ${esc(off.some((b) => b.sharp) ? 'the sharp offshore number and the big national apps tell you where the market really is' : 'the big national apps tell you where the market really is')}.</p>
    <button class="btn ghost" type="button" data-closesheet>Done</button>`;
  showSheet('books', true);
}
document.addEventListener('toggle', (ev) => { if (ev.target.matches?.('.k-slip') && S.sheet?.slip) S.sheet.slip.kOpen = ev.target.open; }, true);
function updateSlipCalc() {
  const el = $('#slCalc');
  if (el) el.innerHTML = slipCalcHTML();
  const bt = $('#slBtns');
  if (bt) bt.innerHTML = slipBtnsHTML();
  showSlipProblems([]);
}

// Manual entry can need the next calendar week before the board has visited it.
// Share one request across picker openings without changing the active board or tab.
const pickerWeekLoads = new Map();
function pickerGames(sl = S.sheet?.slip) {
  // allGames deliberately contains only stream-tracked weeks. Include this picker's
  // explicitly fetched week without changing tracking or the board's active week.
  const extra = S.weeks.get(sl?.pickerWeekId)?.games;
  const games = new Map([...allGames(), ...(extra ? [...extra.values()] : [])].map((g) => [g.id, g]));
  return [...games.values()].filter((g) => !isFinal(g)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
function pickerNextWeek() {
  const calendar = S.cal || [];
  let index = calendar.findIndex((c) => c.id === S.def);
  if (index < 0) index = calendar.findIndex((c) => c.id === S.cur);
  if (index < 0) index = calendar.findIndex((c) => c.id === S.boardWeek);
  const next = index >= 0 ? calendar[index + 1] : null;
  return next && Number.isInteger(next.type) && Number.isInteger(next.week) && Number.isInteger(S.season) ? next : null;
}
function pickerStatusText(sl, games) {
  if (sl.pickerState === 'loading') return `No selectable games are loaded. Loading ${sl.pickerWeekLabel || 'the next calendar week'}…`;
  if (sl.pickerState === 'error') return games.length ? 'Additional games could not be loaded. You can choose a loaded game.' : 'Games could not be loaded. Close this form and try again, or choose a week on the Board.';
  if (!games.length) return 'No non-final games are available in the loaded weeks. Try again later or choose a different week on the Board.';
  return '';
}
function pickerOptionsHTML(games, query = '') {
  const q = query.trim().toLowerCase();
  return `<option value="">${games.length ? 'Choose a game' : 'No games available'}</option>${games.map((g) => {
    const label = `${dayLabel(g.start)} ${timeLabel(g.start)} · ${g.away.short} @ ${g.home.short}`;
    return `<option value="${esc(g.id)}"${q && !label.toLowerCase().includes(q) ? ' hidden' : ''}>${esc(label)}</option>`;
  }).join('')}`;
}
function refreshPickerOptions(sl) {
  if (S.sheet?.kind !== 'slip' || S.sheet.slip !== sl || !sl.pick || sl.legs.length || !dlg()?.open) return;
  const select = $('#pkGame'), search = $('#pkSearch'), status = $('#pkStatus');
  // Choosing a game or side owns the form from this point; a late request cannot replace it.
  if (!select || select.value) return;
  const games = pickerGames(sl);
  select.innerHTML = pickerOptionsHTML(games, search?.value || '');
  select.disabled = !games.length;
  if (status) { status.textContent = pickerStatusText(sl, games); status.hidden = !status.textContent; }
}
async function ensurePickerGames(sl) {
  if (pickerGames(sl).length) return;
  const next = pickerNextWeek();
  if (!next) { sl.pickerState = 'empty'; refreshPickerOptions(sl); return; }
  sl.pickerWeekId = next.id;
  sl.pickerWeekLabel = next.label || 'the next calendar week';
  if (S.weeks.has(next.id)) { sl.pickerState = pickerGames(sl).length ? 'ready' : 'empty'; refreshPickerOptions(sl); return; }
  sl.pickerState = 'loading';
  refreshPickerOptions(sl);
  const season = S.season, key = `${season}:${next.type}:${next.week}`;
  try {
    if (!pickerWeekLoads.has(key)) {
      const pending = api(`/api/week?season=${season}&type=${next.type}&week=${next.week}`).then((j) => {
        if (S.season !== season || !j.week || j.week.id !== next.id || !Array.isArray(j.week.games)) throw new Error('Week response unavailable');
        putWeek(j.week, { tracked: j.tracked });
      }).finally(() => pickerWeekLoads.delete(key));
      pickerWeekLoads.set(key, pending);
    }
    await pickerWeekLoads.get(key);
    sl.pickerState = pickerGames(sl).length ? 'ready' : 'empty';
  } catch { sl.pickerState = 'error'; }
  refreshPickerOptions(sl);
}

function pickerHTML() {
  const games = pickerGames(), sl = S.sheet?.slip || {};
  const status = pickerStatusText(sl, games);
  return `<h2 id="dlgTitle">Log a bet</h2><p class="lede">Choose a game and side, then enter the details from your ticket.</p>
    <p class="note" id="pkStatus" role="status" aria-live="polite"${status ? '' : ' hidden'}>${esc(status)}</p>
    <div class="fgrid"><label class="fld full">Find a team<input class="inp" id="pkSearch" type="search" placeholder="Search teams" autocomplete="off"></label><label class="fld full">Game<select class="inp" id="pkGame"${games.length ? '' : ' disabled'}>${pickerOptionsHTML(games)}</select></label></div>
    <div id="pkSides" style="margin-top:16px"></div>`;
}
function pickerSides(gid) {
  const g = gameById(gid);
  if (!g) return '';
  const mk = marketKey(g, 's') || 'cons';
  const btn = (mkt, side, label) => { const p = sideOf((isLive(g) ? g.live : g.books)?.[mk], mkt, side); return `<button class="chip" type="button" data-pick="${g.id}|${mkt}|${side}|${mk}">${esc(label)}${p ? ` <small>${esc(mkt === 'ml' ? fmtOdds(p.odds) : mkt === 't' ? fmtTot(p.line) : fmtPts(p.line))}</small>` : ''}</button>`; };
  return `<div class="sub-h">Spread</div><div class="chips">${btn('s', 'away', g.away.abbr)}${btn('s', 'home', g.home.abbr)}</div>
    <div class="sub-h" style="margin-top:16px">Total</div><div class="chips">${btn('t', 'over', 'Over')}${btn('t', 'under', 'Under')}</div>
    <div class="sub-h" style="margin-top:16px">Moneyline</div><div class="chips">${btn('ml', 'away', g.away.abbr)}${btn('ml', 'home', g.home.abbr)}</div>`;
}

function readSlip() {
  const sl = S.sheet.slip;
  const num = (id) => {
    const v = $(id)?.value;
    if (v == null) return undefined;
    const t = String(v).trim().replace(MINUS, '-');
    if (/^pk$/i.test(t)) return 0;
    if (/^ev(en)?$/i.test(t)) return 100;
    const n = Number(t.replace(/[$,\s]/g, '').replace(/^\+/, ''));
    return t === '' ? NaN : n;
  };
  const line = num('#slLine'), odds = num('#slOdds'), stake = num('#slStake');
  if (line !== undefined && sl.legs.length === 1) { if (sl.legs[0].line !== line) sl.legs[0].entry_snapshot_id = null; sl.legs[0].line = line; }
  if (odds !== undefined) { if (sl.legs.length === 1) { if (sl.legs[0].odds !== odds) sl.legs[0].entry_snapshot_id = null; sl.legs[0].odds = odds; } sl.odds = odds; }
  if (stake !== undefined) sl.stake = stake;
  const selectedBook = $('#slBook')?.value ?? sl.book;
  if (selectedBook !== sl.book) sl.legs.forEach((leg) => { leg.entry_snapshot_id = null; });
  sl.book = selectedBook;
  sl.note = $('#slNote')?.value ?? sl.note;
  if ($('#slPlaced')) { const at = new Date($('#slPlaced').value).getTime(); sl.placed = Number.isFinite(at) ? new Date(at).toISOString() : null; }
}

// Returns a list of [fieldId, message]; empty means the slip is good to save.
function slipProblems() {
  const sl = S.sheet.slip;
  const out = [];
  if (!Number.isFinite(Date.parse(sl.placed)) || Date.parse(sl.placed) > serverNow()) out.push(['#slPlaced', 'Enter the actual wager time, no later than now.']);
  if (!(sl.stake > 0) || !Number.isFinite(sl.stake)) out.push(['#slStake', 'Enter how much you risked.']);
  const odds = sl.legs.length === 1 ? sl.legs[0].odds : sl.odds;
  if (!Number.isFinite(odds) || Math.abs(odds) < 100) out.push(['#slOdds', 'Use American odds like −110 or +150.']);
  if (sl.legs.length === 1 && sl.legs[0].mkt !== 'ml' && !Number.isFinite(sl.legs[0].line)) out.push(['#slLine', 'Enter the line, like −3.5 or 51.5.']);
  return out;
}
function showSlipProblems(list) {
  for (const id of ['#slStake', '#slOdds', '#slLine', '#slPlaced']) { const el = $(id); if (el) { el.removeAttribute('aria-invalid'); el.parentElement.querySelector('.hint')?.remove(); } }
  for (const [id, msg] of list) {
    const el = $(id);
    if (!el) continue;
    el.setAttribute('aria-invalid', 'true');
    el.insertAdjacentHTML('afterend', `<span class="hint err">${esc(msg)}</span>`);
  }
  if (list.length) { const el = $(list[0][0]); const detail = el?.closest('details'); if (detail) detail.open = true; el?.focus(); }
}

async function saveBet() {
  readSlip();
  const problems = slipProblems();
  showSlipProblems(problems);
  if (problems.length) return;
  if (typeof limGate === 'function' && !limGate()) return; // past a play limit: say so once, then "Save anyway" (limits.js)
  const sl = S.sheet.slip;
  const legs = sl.legs.map((l) => { const g = gameById(l.gid); return { ...l, label: legLabel(g, l), matchup: `${g.away.abbr} @ ${g.home.abbr}`, start: g.start }; });
  try {
    const bet = await api('/api/bets', { method: 'POST', body: JSON.stringify({ legs, placed: sl.placed, stake: sl.stake, odds: legs.length > 1 ? sl.odds : undefined, book: sl.book === 'other' ? 'Other' : sl.book ? bookFull(sl.book) : '', note: sl.note }) });
    if (sl.parlay) S.parlay = [];
    const back = S.sheet.returnTo;
    toastText('Bet saved. It grades itself when the game ends.', { label: 'Undo', run: () => api(`/api/bets/${bet.id}`, { method: 'DELETE' }).catch((e) => toastText(e.message)) });
    returnFromSlip(back);
    invalidate();
  } catch (e) {
    $('#slErr').textContent = e.message;
  }
}

// ------------------------------------------------------------ swipe a sheet down to close (phones)
(() => {
  const d = $('#dlg');
  let y0 = null, dy = 0;
  d.addEventListener('touchstart', (e) => {
    const inner = $('#dlgIn');
    if (inner.scrollTop > 0 || e.target.closest('input, select, textarea, .chart, .bt-wrap, .strip')) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; d.classList.add('drag');
  }, { passive: true });
  d.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    d.style.transform = dy ? `translateY(${dy}px)` : '';
  }, { passive: true });
  d.addEventListener('touchend', () => {
    if (y0 == null) return;
    d.classList.remove('drag');
    y0 = null;
    if (dy > 110) { d.style.transform = ''; closeSheet(); return; }
    d.classList.add('snap');
    d.style.transform = '';
    setTimeout(() => d.classList.remove('snap'), 260);
  });
})();

// ------------------------------------------------------------ counter numbers
function openCounter(gid) {
  const g = gameById(gid);
  if (!g) return;
  const books = S.books.filter((b) => b.vegas || b.sharp);
  S.sheet = { kind: 'counter', gid, book: books.find((b) => !b.feed)?.key || books[0]?.key, fav: favSide(g) || 'home', returnTo: gid };
  paintCounter();
  showSheet('counter', true);
}
function paintCounter() {
  const { gid, book, fav } = S.sheet;
  const g = gameById(gid);
  const L = g.books?.[book];
  const cur = L ? { s: L.s == null ? '' : trim(Math.abs(L.s)), t: L.t == null ? '' : trim(L.t) } : { s: '', t: '' };
  const books = S.books.filter((b) => b.vegas || b.sharp);
  const mine = Object.entries(g.books || {}).filter(([, x]) => x.m);
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">Add a number</h2><p class="lede">Standing at a window? Type what the board says. It shows on <em>your</em> board with a thin outline and a timestamp — nobody else sharing this app sees it — and the next live update from that book replaces it.</p>
    <div class="sub-h" style="margin-top:16px">Book</div><div class="chips">${books.map((b) => `<button class="chip" type="button" data-cbook="${b.key}" aria-pressed="${b.key === book}">${esc(b.short)}${b.feed ? '' : ' <small>counter</small>'}</button>`).join('')}</div>
    <div class="sub-h" style="margin-top:16px">Favorite</div><div class="chips"><button class="chip" type="button" data-cfav="away" aria-pressed="${fav === 'away'}">${esc(g.away.abbr)}</button><button class="chip" type="button" data-cfav="home" aria-pressed="${fav === 'home'}">${esc(g.home.abbr)}</button></div>
    <div class="fgrid">
      <label class="fld">Spread (favorite gives)<input class="inp" id="cS" inputmode="decimal" placeholder="e.g. 3.5" value="${esc(cur.s)}"></label>
      <label class="fld">Juice on favorite<input class="inp" id="cSo" inputmode="text" value="-110"></label>
      <label class="fld">Total<input class="inp" id="cT" inputmode="decimal" placeholder="e.g. 51.5" value="${esc(cur.t)}"></label>
      <label class="fld">Over juice<input class="inp" id="cTo" inputmode="text" value="-110"></label>
      <label class="fld">${esc(g.away.abbr)} moneyline<input class="inp" id="cMa" inputmode="text" placeholder="optional"></label>
      <label class="fld">${esc(g.home.abbr)} moneyline<input class="inp" id="cMh" inputmode="text" placeholder="optional"></label>
    </div>
    <div class="err" id="cErr"></div>
    <button class="btn" type="button" data-csave>Save number</button>
    ${mine.length ? `<div class="sub-h" style="margin-top:24px">Typed in for this game</div><div class="card list">${mine.map(([k, x]) => `<div class="li"><span class="tag">${esc(bookName(k))}</span><div><div>${esc(favLine(g, x))} · ${esc(fmtTot(x.t))}</div><div class="m">${esc(ago(x.at))}</div></div><button class="lg" type="button" data-cdel="${k}">Remove</button></div>`).join('')}</div>` : ''}
    <button class="btn ghost" type="button" data-back="${gid}">Back to the game</button>`;
}
async function saveCounter() {
  const { gid, book, fav } = S.sheet;
  const n = (id) => { const v = String($(id).value || '').trim().replace(MINUS, '-'); if (!v) return null; if (/^pk$/i.test(v)) return 0; const x = Number(v.replace(/^\+/, '')); return Number.isFinite(x) ? x : NaN; };
  const s = n('#cS'), so = n('#cSo') ?? -110, t = n('#cT'), to = n('#cTo') ?? -110, ma = n('#cMa'), mh = n('#cMh');
  if ([s, so, t, to, ma, mh].some((x) => Number.isNaN(x))) { $('#cErr').textContent = 'One of those numbers doesn’t read right.'; return; }
  const home = s == null ? null : fav === 'home' ? -Math.abs(s) : Math.abs(s);
  const other = (o) => (o == null ? -110 : o < 0 ? -(220 + o) : -110); // mirror the juice on the other side (e.g. -120 / +100)
  try {
    const L = await api('/api/manual', { method: 'POST', body: JSON.stringify({ gid, book, s: home, so: fav === 'home' ? [so, other(so)] : [other(so), so], t, to: [to, other(to)], ml: [mh, ma] }) });
    (S.mine[gid] ||= {})[book] = L;
    repaintMine(gid);
    toastText(`${bookName(book)} number saved. It shows on your board only.`);
    openGame(gid);
  } catch (e) { $('#cErr').textContent = e.message; }
}

// ------------------------------------------------------------ phone
async function openPhone() {
  S.sheet = { kind: 'phone' };
  $('#dlgBody').innerHTML = '<div class="empty"><b>Finding this Mac on Wi-Fi…</b></div>';
  showSheet('phone', true);
  let url = null, pub = false;
  try { const j = await api('/api/lan'); url = j.urls?.[0] || null; pub = !!j.public; } catch { /* offline */ }
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">Open on your iPhone</h2><p class="lede">${pub ? 'This link works anywhere, on Wi-Fi or cellular.' : 'Your phone needs to be on the same Wi-Fi as this Mac.'}</p>
    ${url ? `<div class="qr" id="qr"></div><div class="url">${esc(url)}</div>` : '<div class="card empty" style="margin-top:24px"><b>No Wi-Fi address found</b>Connect this Mac to Wi-Fi and try again.</div>'}
    <ol class="steps"><li><b>1</b><span>Point the iPhone camera at the code and tap the link.</span></li><li><b>2</b><span>In Safari, tap Share, then <strong>Add to Home Screen</strong>.</span></li><li><b>3</b><span>Turn on alerts with the bell to hear line moves and cover changes.</span></li></ol>`;
  if (!url) return;
  const draw = () => { try { new QRCode($('#qr'), { text: url, width: 200, height: 200, colorDark: '#0B0B0D', colorLight: '#FFFFFF' }); } catch { $('#qr')?.remove(); } };
  if (window.QRCode) return draw();
  const sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  sc.onload = draw;
  sc.onerror = () => $('#qr')?.remove();
  document.head.appendChild(sc);
}

// Openers and closes by book (server: shared/reference-lines.js), drawn by the shared LinesBoard (design/linesboard.js):
// each book's opener with the time it posted, its current number before kickoff, and its close.
function refLinesPanel(g) {
  const R = S.game && S.game.reference;
  if (!R || typeof LinesBoard === 'undefined') return '';
  const cur = isPre(g) ? (g.books || {}) : {};
  const keys = [...new Set([...Object.keys(R.open || {}), ...Object.keys(R.close || {})])];
  const q = (M, i = 0) => (M && M.prices ? { line: M.line ?? null, price: M.prices[i] ?? null, pHome: LinesBoard.noVig(M.prices), at: M.observed_at?.[i] || null } : null);
  const now = (L, m) => {
    if (!L) return null;
    if (m === 's') return L.s == null ? null : { line: L.s, price: L.so?.[0] ?? null };
    if (m === 't') return L.t == null ? null : { line: L.t, price: L.to?.[0] ?? null };
    const p = LinesBoard.noVig(L.ml); return p == null ? null : { price: L.ml[0], pHome: p };
  };
  const rows = (m) => keys.map((k) => ({ key: k, name: bookName(k), open: q(R.open?.[k]?.[m]), now: now(cur[k], m), close: q(R.close?.[k]?.[m]) }))
    .filter((r) => r.open || r.close);
  // The model (mine) on the same axes: home spread = minus the fair margin, its total, its home win chance.
  const mm = typeof modelMargin === 'function' ? modelMargin(g) : null;
  const model = mm == null ? null : { s: -mm, t: typeof modelTotal === 'function' ? modelTotal(g) : (Number.isFinite(g.model?.total) ? g.model.total : null), ml: typeof modelWinHome === 'function' ? modelWinHome(g) : null };
  return LinesBoard.html(`g${g.id}`, { home: g.home.abbr, away: g.away.abbr, history: R.history || null, start: Date.parse(g.start), model,
    markets: { s: { label: 'Spread', rows: rows('s') }, t: { label: 'Total', rows: rows('t') }, ml: { label: 'Moneyline', rows: rows('ml') } } });
}

// The league's full injury report for both teams (server: shared/injuries.js), newest first. Players listed as
// Active are left out. Each row says when it was last updated.
function injuryReportPanel(g) {
  const R = S.game && S.game.injuryReport;
  if (!R || !(R.away?.length || R.home?.length)) return '';
  const side = (s) => {
    const rows = (R[s] || []).slice(0, 14);
    if (!rows.length) return `<div><div class="k">${esc(g[s].abbr)}</div><p class="mr-quiet">No one listed.</p></div>`;
    return `<div><div class="k">${esc(g[s].abbr)}</div>${rows.map((r) => `<p class="inj-r"><b>${esc(r.status || '')}</b> ${esc(r.name)}${r.pos ? ` <small>${esc(r.pos)}</small>` : ''}${r.comment ? `<br><small>${esc(r.comment)}</small>` : ''}${Number.isFinite(Date.parse(r.date)) ? ` <small>· ${esc(ago(Date.parse(r.date)))}</small>` : ''}</p>`).join('')}</div>`;
  };
  return `<div class="gs-sec"><div class="sub-h">Injury report <span class="bt-note">full league report, updated every minute</span></div><div class="gs-grid">${side('away')}${side('home')}</div></div>`;
}

;
/* js/account.js */
'use strict';
/* Pick Six — your private bet log. Each device has its own log (a random id in a secure cookie; nothing to
   sign up for). This card links a second device to the same log with a 10-minute code, and lets the app's owner
   claim bets saved before logs were private. */

let acctMe = null;       // { bets, claimable } from /api/me
let acctLink = null;     // { code, exp } while a link code is showing
let acctTimer = 0;

function acctCard() {
  return `<div class="card tool acct" id="acctTool">
    <h3>Your bets</h3>
    <p>Your bet log is private: only this device sees it. To see the same bets on your phone and your computer, link them.</p>
    <div class="acct-link" id="acctLinkBox"></div>
    <div class="acct-join">
      <label class="fld">Have a code from your other device?<input class="inp acct-code" id="acctJoinCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="8-character code" maxlength="9"></label>
      <button class="btn ghost" type="button" data-acct-join>Link this device</button>
    </div>
    <div class="err" id="acctErr" role="alert"></div>
    <div id="acctClaim"></div>
  </div>`;
}

function acctPaint() {
  const box = $('#acctLinkBox');
  if (!box) return;
  if (!acctMe) acctLoad();
  const left = acctLink ? Math.max(0, Math.round((acctLink.exp - Date.now()) / 1000)) : 0;
  if (acctLink && left <= 0) acctLink = null;
  const html = acctLink
    ? `<div class="acct-code-show"><span>On your other device, open Tools → Your bets and enter</span><b class="num">${esc(acctLink.code.slice(0, 4))} ${esc(acctLink.code.slice(4))}</b><span>Good for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · one use</span></div>`
    : `<button class="btn" type="button" data-acct-link>Link another device</button>`;
  if (box.dataset.key !== html) { box.innerHTML = html; box.dataset.key = html; }
  const c = $('#acctClaim');
  const claim = acctMe?.claimable
    ? `<div class="acct-claim"><b>${plural(acctMe.claimable, 'bet')} from before logs were private</b><p>They're hidden from everyone. If you run this app, enter your owner code to move them into your log; delete any that aren't yours.</p>
       <div class="acct-join"><label class="fld">Owner code<input class="inp" id="acctOwner" type="password" autocomplete="off" spellcheck="false"></label><button class="btn ghost" type="button" data-acct-claim>Claim</button></div></div>`
    : '';
  if (c.dataset.key !== claim) { c.innerHTML = claim; c.dataset.key = claim; }
}
async function acctLoad() {
  acctMe = { bets: 0, claimable: 0 };
  try { acctMe = await api('/api/me'); } catch { /* offline: the card still works for linking */ }
  acctPaint();
}
function acctErr(msg) { const e = $('#acctErr'); if (e) e.textContent = msg || ''; }

document.addEventListener('click', async (ev) => {
  if (ev.target.closest('[data-acct-link]')) {
    acctErr('');
    try { acctLink = await api('/api/me/link', { method: 'POST', body: '{}' }); } catch (e) { acctErr(e.message); return; }
    clearInterval(acctTimer);
    acctTimer = setInterval(() => { acctPaint(); if (!acctLink) clearInterval(acctTimer); }, 1000);
    acctPaint();
    return;
  }
  if (ev.target.closest('[data-acct-join]')) {
    const code = String($('#acctJoinCode')?.value || '').replace(/\s/g, '');
    if (code.length < 8) { acctErr('Enter the 8-character code from your other device.'); return; }
    acctErr('');
    try {
      const r = await api('/api/me/join', { method: 'POST', body: JSON.stringify({ code }) });
      $('#acctJoinCode').value = '';
      acctMe = null;
      toastText(`Linked. This device now shares that log${r.moved ? `, and brought ${plural(r.moved, 'bet')} with it` : ''}.`);
      acctPaint();
    } catch (e) { acctErr(e.message); }
    return;
  }
  if (ev.target.closest('[data-acct-claim]')) {
    const code = String($('#acctOwner')?.value || '').trim();
    if (!code) { acctErr('Enter the owner code.'); return; }
    acctErr('');
    try {
      const r = await api('/api/me/claim', { method: 'POST', body: JSON.stringify({ code }) });
      acctMe = null;
      toastText(r.claimed ? `Moved ${plural(r.claimed, 'bet')} into your log. Delete any that aren't yours in My bets.` : 'Nothing left to claim.');
      acctPaint();
    } catch (e) { acctErr(e.message); }
  }
});

;
/* js/group.js */
'use strict';
/* Pick Six — the group: share links on the owner's side, a name and a plain explanation on a friend's.

   A friend never types a code. The owner makes one link per person, sends it, and opening it lets that phone
   in for good. Turning a link off locks out only the phones that used it.
 */

let grpLinks = null;    // { base, links: [] } from /api/invites
let grpPeople = null;   // [{ uid, name, via, last, bets }] from /api/group

const isOwner = () => S.me?.role !== 'guest';
const ownerLabel = () => (S.me?.owner ? `${S.me.owner}` : 'the person who runs this board');
const grpShareUrl = (t) => `${grpLinks?.base || location.origin}/j/${t}`;

// ------------------------------------------------------------ the Group tab (the owner's own screen)
/* One screen for the whole board: what the group has running right now, each person's log, and the links
   that let them in. Everything here is read-only — the owner watches, they don't touch anyone's tickets. */
/* ------------------------------------------------------------------ board health

   An admin's first question is not "who is on the board", it is "is the board actually working". The
   server has always known — /api/health carries every feed's last success, its consecutive failures and
   whether it is currently backing off — and none of it had anywhere to go. A feed can quietly stop and
   the only symptom is numbers that look slightly old, which is the hardest kind of failure to notice.

   Colour follows the house rule: green means a ticket of yours is winning and nothing else, so a healthy
   feed is just ink. Trouble takes the accent. */
const GRP_FEEDS = [
  ['site.api.espn.com', 'ESPN', 'scores, schedule, injuries'],
  ['api.actionnetwork.com', 'Action Network', 'live odds and splits'],
  ['data.vsin.com', 'VSiN', 'the Vegas windows'],
  ['guest.api.arcadia.pinnacle.com', 'Pinnacle', 'the sharp line'],
  ['api.open-meteo.com', 'Weather', 'wind and rain'],
];
const GRP_QUIET = 10 * 60e3;   // a feed with nothing new for this long is worth a second look
let grpHealth = null;

function grpLoadHealth() {
  if (typeof api !== 'function') return Promise.resolve();
  return api('/api/health')
    .then((h) => { grpHealth = h; })
    .catch(() => { grpHealth = { unreachable: true }; });
}

function grpFeedRow(host, name, what) {
  const src = grpHealth?.sources?.[host];
  if (!src) return `<div class="grp-feed"><b>${esc(name)}</b><span class="grp-feed-w">${esc(what)}</span><span class="grp-feed-s quiet">not called yet</span></div>`;
  const ago = src.lastOk ? serverNow() - src.lastOk : null;
  const bad = src.pausedFor > 0 || src.fails > 0;
  const state = src.pausedFor > 0
    ? `backing off ${vasAgoish(src.pausedFor)}`
    : src.fails > 0
      ? `${plural(src.fails, 'failed try', 'failed tries')}`
      : ago == null ? 'no answer yet'
        : ago > GRP_QUIET ? `quiet ${vasAgoish(ago)}`
          : `ok · ${vasAgoish(ago)} ago`;
  const cls = bad ? 'bad' : ago != null && ago > GRP_QUIET ? 'quiet' : '';
  return `<div class="grp-feed"><b>${esc(name)}</b><span class="grp-feed-w">${esc(what)}</span><span class="grp-feed-s ${cls}">${esc(state)}</span></div>`;
}
// A short duration, without pulling in the VAS file just for this.
function vasAgoish(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)}h`;
}

function grpHealthHTML() {
  if (!grpHealth) return '<div class="card grp-health"><p class="grp-lede">Checking the feeds…</p></div>';
  if (grpHealth.unreachable) return '<div class="card grp-health"><p class="grp-lede bad">Could not reach the server for a health check.</p></div>';
  const w = (grpHealth.weeks || [])[0];
  const here = grpHealth.clients ?? 0;
  const bad = GRP_FEEDS.filter(([h]) => { const x = grpHealth.sources?.[h]; return x && (x.fails > 0 || x.pausedFor > 0); }).length;
  return `<div class="card grp-health">
    <div class="grp-health-h">
      <span>${esc(bad ? `${plural(bad, 'feed')} having trouble` : 'Every feed answering')}</span>
      <span class="grp-health-n">${esc(plural(here, 'phone'))} connected${w ? ` · ${esc(`${w.matched}/${w.games} games matched`)}` : ''}</span>
    </div>
    ${GRP_FEEDS.map(([h, n, wt]) => grpFeedRow(h, n, wt)).join('')}
  </div>`;
}

/* ------------------------------------------------------- telling the owner what people are doing

   The Admin Center answers "what happened" when you go and look. This is the other half: the board
   telling you as it happens, wherever you are in the app. Somebody joining on a link you just sent, or
   putting money on something, is the kind of thing you want to know without going to check.

   It polls the slim end of the activity endpoint, which returns only what is new since the last ask —
   a few hundred bytes a minute — and it only runs for the owner, only while the tab is visible, and
   only while alerts are not switched off. The watermark lives in localStorage so a reload does not
   replay a whole evening of events at you. */
const GRP_WATCH_KEY = 'grpseen';
const GRP_WATCH_MS = 45000;
let grpWatchBusy = false;

function grpWatchTick() {
  if (grpWatchBusy || typeof api !== 'function') return;
  if (!isOwner() || !S.me?.shared) return;              // nothing to watch on a board with nobody on it
  if (S.alerts === 'off' || document.visibilityState !== 'visible') return;
  const since = store.get(GRP_WATCH_KEY, 0) || Date.now() - 10 * 60e3;
  grpWatchBusy = true;
  api(`/api/group/activity?since=${since}`)
    .then((d) => {
      store.set(GRP_WATCH_KEY, d.now || Date.now());
      for (const e of (d.events || []).slice(-4)) grpAnnounce(e);
    })
    .catch(() => { /* a quiet failure here must never interrupt the board */ })
    .finally(() => { grpWatchBusy = false; });
}

function grpAnnounce(e) {
  const who = e.name || 'Someone';
  let kicker = '', title = '', line = '';
  if (e.kind === 'joined') {
    kicker = 'Joined the board';
    title = who === 'Someone' ? 'A new phone is in' : `${who} is in`;
    line = [e.dev, 'they can log tickets now'].filter(Boolean).join(' · ');
  } else if (e.kind === 'placed') {
    kicker = 'New ticket';
    title = `${who} put ${fmtMoney(e.stake)} on it`;
    line = [e.legs > 1 ? `${plural(e.legs, 'leg')} parlay` : 'single', e.book ? bookName(e.book) : ''].filter(Boolean).join(' · ');
  } else if (e.kind === 'won' || e.kind === 'lost' || e.kind === 'push') {
    kicker = e.kind === 'won' ? 'Winner on the board' : e.kind === 'lost' ? 'Settled' : 'Push';
    title = `${who} ${e.kind === 'won' ? 'won' : e.kind === 'lost' ? 'lost' : 'pushed'}`;
    line = e.net != null ? fmtMoney(e.net, true) : '';
  } else return;
  try {
    toast({ kicker, title, line, open: null });
    if (typeof notify === 'function') notify(`${kicker}: ${title}`, line, `grp-${e.kind}-${e.uid}-${e.t}`);
  } catch { /* an alert is never worth breaking a render over */ }
}

setInterval(grpWatchTick, GRP_WATCH_MS);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') grpWatchTick(); });

/* ------------------------------------------------------------ the owner's ledger

   Everything on the board, in one list, newest first. /api/group paints the running summary; this is the
   full log including settled bets, which is what "I run this board" actually means. Server-side it is
   owner-only and answers 403 to anyone else.

   Guests are told, the first time they open the app, that the person who runs the board sees their
   tickets. That disclosure is what makes this fair, and it stays. */
let grpAct = null;
let grpArmed = null;   // a clear is two taps: destructive, and a mis-tap on a phone is easy

function grpLoadActivity() {
  if (typeof api !== 'function') return Promise.resolve();
  return api('/api/group/activity')
    .then((d) => { grpAct = d; })
    .catch(() => { grpAct = { failed: true }; });
}
let grpSweepArmed = false;
// Rows that never named themselves and never logged a bet — the residue of testing a link.
function grpIdleCount() {
  return (grpAct?.people || []).filter((x) => !x.name && !x.n && !x.self).length;
}
const grpActOf = (uid) => (grpAct?.people || []).find((x) => x.uid === uid) || null;

// Closing line value, the one number that means something at this sample size.
function grpClvBadge(P) {
  if (!P || !P.clvN || P.clvStatus !== 'VERIFIED_CLV') return '';
  const avg = P.clvAvg;
  const cls = avg > 0.05 ? 'w' : avg < -0.05 ? 'l' : '';
  return `<span class="grp-clv ${cls}">CLV ${avg > 0 ? '+' : ''}${avg.toFixed(2)}<small>${Math.round((P.clvBeat || 0) * 100)}% beat · ${P.clvN}</small></span>`;
}

/* Exact and relative, both. "2h ago" is how you read a log at a glance; the wall-clock stamp is what
   you need when you are reconstructing what somebody did and when. */
function grpStamp(iso, ms) {
  const t = iso ? Date.parse(iso) : ms;
  if (!t) return '';
  const day = dayLabel(new Date(t).toISOString());
  return `${day} ${timeLabel(new Date(t).toISOString())} · ${ago(t)}`;
}
/* "home -2.5" is what the record holds; "KC -2.5" is what a person reading a log needs. The game is
   usually still in memory, so resolve the side to a team when we can and fall back to the stored text
   when we cannot — an old bet whose week is no longer loaded still has to render. */
function grpPickTxt(b) {
  const parts = (b.legs || []).map((l) => {
    const g = typeof gameById === 'function' ? gameById(l.gid) : null;
    const who = l.team
      || (g && (l.side === 'home' ? g.home?.abbr : l.side === 'away' ? g.away?.abbr : null))
      || (l.side === 'over' ? 'Over' : l.side === 'under' ? 'Under' : l.side || '');
    const num = l.line != null ? (l.mkt === 't' || l.mkt === 'h1t' ? fmtTot(l.line) : fmtPts(l.line)) : '';
    return `${who} ${num} ${fmtOdds(l.odds)}`.replace(/\s+/g, ' ').trim();
  });
  return parts.join(' + ') || grpLegs(b);
}
function grpLedgerRow(b) {
  const clv = (b.legs || []).map((l) => ({line_clv_points: integrityMetric(l, 'line_clv_points', true)})).find((c) => Number.isFinite(c.line_clv_points));
  const st = b.status === 'won' ? 'w' : b.status === 'lost' ? 'l' : '';
  const result = b.status === 'open'
    ? '<small>open</small>'
    : `<b class="${st}">${esc(fmtMoney(b.net, true))}</b><small>${esc(b.status)}${b.settled ? ` ${esc(ago(b.settled))}` : ''}</small>`;
  return `<div class="grp-led" data-grp-person="${esc(b.uid)}">
    <span class="grp-led-w">${esc(b.name)}<small>${esc(grpStamp(b.placed, b.created))}</small></span>
    <span class="grp-led-p">${esc(grpPickTxt(b))}<small>${esc(b.legs.length > 1 ? `${plural(b.legs.length, 'leg')} parlay` : '')}${esc(b.note ? `${b.legs.length > 1 ? ' · ' : ''}\u201c${b.note}\u201d` : '')}</small></span>
    <span class="grp-led-s">${esc(fmtMoney(b.stake))}<small>${esc(b.book || 'no book')} ${esc(fmtOdds(b.odds))}</small></span>
    <span class="grp-led-r">${result}</span>
    <span class="grp-led-c">${clv ? `${clv.line_clv_points > 0 ? '+' : ''}${clv.line_clv_points} pts · VERIFIED` : '—'}</span>
  </div>`;
}

function grpLedgerHTML() {
  if (!grpAct) return '<div class="card grp-health"><p class="grp-lede">Loading the log…</p></div>';
  if (grpAct.failed) return '<div class="card grp-health"><p class="grp-lede bad">Could not load the activity log.</p></div>';
  const rows = grpAct.bets || [];
  if (!rows.length) {
    return '<div class="card grp-health"><p class="grp-lede">No tracked bets on the board yet. Everything anyone logs lands here, settled ones included.</p></div>';
  }
  const shown = rows.slice(0, 200);
  return `<div class="card grp-ledger">
    <div class="grp-health-h">
      <span>Everyone&rsquo;s bets</span>
      <span class="grp-health-n">${esc(plural(rows.length, 'bet'))}${grpAct.capped ? ` of ${grpAct.betsTotal}` : ''} · tap one for that person&rsquo;s log</span>
    </div>
    <div class="grp-led-h"><span>Who</span><span>Pick</span><span>Risk</span><span>Result</span><span>CLV</span></div>
    ${shown.map(grpLedgerRow).join('')}
    ${rows.length > shown.length ? `<p class="grp-fine" style="padding:12px 16px">Showing the newest ${shown.length}.</p>` : ''}
  </div>`;
}

function renderAdmin() {
  const body = $('#adminBody');
  if (!body) return;
  if (!grpPeople && !grpLoading) { grpLoading = Promise.all([grpLoadGroup(), grpLoadLinks(), grpLoadHealth(), grpLoadActivity()]).finally(() => { grpLoading = null; renderAdmin(); }); }
  const P = grpPeople || [];
  const open = P.reduce((n, x) => n + x.open.length, 0);
  const atRisk = P.reduce((n, x) => n + x.open.reduce((t, b) => t + (b.stake || 0), 0), 0);
  const net = P.reduce((n, x) => n + (x.net || 0), 0);
  const here = P.filter((x) => x.last && serverNow() - x.last < 15 * 60e3).length;
  $('#adminSub').textContent = `${plural(P.length, 'person', 'people')} · ${plural(open, 'open ticket')}${here ? ` · ${here} here now` : ''}`;
  body.innerHTML = `
    <div class="grp-sum">
      ${grpStat('On the board', String(P.length), here ? `${here} open right now` : 'nobody on right now')}
      ${grpStat('Open tickets', String(open), open ? `${fmtMoney(atRisk)} at risk` : 'nothing running')}
      ${grpStat('Group net', fmtMoney(net, true), 'settled bets only', net > 0 ? 'w' : net < 0 ? 'l' : '')}
    </div>
    <div class="sec-h" style="margin-top:28px"><h2>Board health</h2><a class="m" href="#security" data-open-security>Open Security Center &rsaquo;</a></div>
    ${grpHealthHTML()}
    <div class="sec-h" style="margin-top:28px"><h2>People</h2><span class="m">${P.length ? `Each row is one device${grpIdleCount() ? ` · ${plural(grpIdleCount(), 'empty one')}` : ''}` : ''}</span></div>
    ${grpIdleCount() ? `<button type="button" class="grp-sweep" data-grp-sweep>${grpSweepArmed ? `Clear ${esc(plural(grpIdleCount(), 'empty device'))}?` : `Clear ${esc(plural(grpIdleCount(), 'empty device'))}`}<small>Unnamed, never logged a bet. They can come back through a live link.</small></button>` : ''}
    <div class="card grp-list" id="grpPeople"></div>
    <div class="sec-h" style="margin-top:28px"><h2>Everything logged</h2><span class="m">Every tracked bet on this board, settled included</span></div>
    ${grpLedgerHTML()}
    <div class="sec-h" style="margin-top:28px"><h2>Share links</h2><span class="m">One per person</span></div>
    <div class="card grp-share">
      <p class="grp-lede">Make a link and send it. They tap it once and they're in &mdash; no code to type, nothing to install. The link works on any number of phones, so make one per person if you want to be able to turn them off separately. Turning a link off signs out only the phones that used it.</p>
      <p class="grp-fine" style="margin:0 0 12px">Every phone that opens a link becomes its own row below, even two phones belonging to the same person. Clearing a row tidies the list; it does not sign anyone out, and that phone comes back on its next visit while the link is on.</p>
      <div class="acct-join">
        <label class="fld">Who's it for?<input class="inp" id="grpLabel" autocomplete="off" placeholder="e.g. Mike" maxlength="40"></label>
        <button class="btn" type="button" data-grp-make>Make a link</button>
      </div>
      <div class="err" id="grpErr" role="alert"></div>
      <div id="grpLinkList"></div>
    </div>
    <p class="grp-fine">Your own tickets stay in My bets. Nobody here can see them — guests only ever see their own.</p>`;
  grpPaint();
}
/* What the summary cannot say: whether they are any good, how often they play, and where they are now.
   Only rendered when there is something real to report — an empty strip under every name is clutter. */
function grpAnalyticsHTML(uid) {
  const P = grpActOf(uid);
  if (!P || (!P.clvN && !P.n)) return '';
  const bits = [];
  if (P.clvN) bits.push(grpClvBadge(P));
  if (P.n) bits.push(`<span class="grp-a">${esc(P.perWeek >= 0.1 ? `${P.perWeek.toFixed(1)} bets a week` : 'rarely bets')}</span>`);
  if (P.medStake) bits.push(`<span class="grp-a">typical ${esc(fmtMoney(P.medStake))}${P.maxStake && P.maxStake > P.medStake ? ` · biggest ${esc(fmtMoney(P.maxStake))}` : ''}</span>`);
  if (P.streak >= 2 && P.streakKind) bits.push(`<span class="grp-a">${P.streak} ${esc(P.streakKind === 'won' ? 'in a row' : 'losses running')}</span>`);
  if (P.lastBet) bits.push(`<span class="grp-a">last bet ${esc(ago(P.lastBet))}</span>`);
  if (P.last) bits.push(`<span class="grp-a">${esc(serverNow() - P.last < 10 * 60e3 ? 'on the board now' : `last open ${ago(P.last)}`)}</span>`);
  if (P.first) bits.push(`<span class="grp-a">joined ${esc(ago(P.first))}${P.via ? ` via ${esc(P.via)}` : ''}</span>`);
  if (P.dev) bits.push(`<span class="grp-a">${esc(P.dev)}</span>`);
  if (P.addr) bits.push(`<span class="grp-a grp-dev">${esc(P.addr)}</span>`);
  if (P.opens) bits.push(`<span class="grp-a">opened ${esc(plural(P.opens, 'time'))}</span>`);
  // A row is a device, not a person: the id is the only way to tell two phones of the same name apart.
  bits.push(`<span class="grp-a grp-dev" title="device id">${esc(P.uid.slice(0, 8))}</span>`);
  if (!P.self) {
    const armed = grpArmed === P.uid;
    bits.push(`<button type="button" class="grp-clear${armed ? ' armed' : ''}" data-grp-clear="${esc(P.uid)}">${armed ? `Clear this device${P.n ? ` and ${esc(plural(P.n, 'bet'))}` : ''}?` : 'Clear'}</button>`);
  }
  return bits.length ? `<div class="grp-arow">${bits.join('')}</div>` : '';
}
const grpStat = (k, v, sub, cls = '') => `<div class="grp-stat"><span class="grp-stat-k">${esc(k)}</span><b class="${cls}">${esc(v)}</b><span class="grp-stat-s">${esc(sub)}</span></div>`;

// A guest's own card: their name, and the truth about who can see what.
function grpGuestCard() {
  if (isOwner()) return '';
  return `<div class="card tool grp" id="grpGuest">
    <h3>You on this board</h3>
    <p>Set the name the board shows next to your tickets.</p>
    <div class="acct-join">
      <label class="fld">Your name here<input class="inp" id="grpName" autocomplete="off" maxlength="24" value="${esc(S.me?.name || '')}"></label>
      <button class="btn ghost" type="button" data-grp-name>Save</button>
    </div>
    <div class="err" id="grpErr" role="alert"></div>
  </div>`;
}

function grpPaint() {
  const list = $('#grpLinkList');
  if (list) {
    const rows = (grpLinks?.links || []).map((l) => `<div class="grp-link">
      <div class="grp-link-m"><b>${esc(l.label)}</b><span>${l.uses ? `opened ${plural(l.uses, 'time')}${l.last ? ` · last ${ago(l.last)}` : ''}` : 'not opened yet'}</span></div>
      <div class="grp-link-go">
        <button type="button" class="btn ghost sm" data-grp-copy="${esc(l.token)}">Copy link</button>
        <button type="button" class="btn ghost sm" data-grp-qr="${esc(l.token)}">QR</button>
        <button type="button" class="lg" data-grp-revoke="${esc(l.id)}" aria-label="${esc(`Turn off ${l.label}'s link`)}">Turn off</button>
      </div></div>`).join('');
    const html = rows || '<p class="grp-none">No links yet. Make one above and send it.</p>';
    if (list.dataset.key !== html) { list.innerHTML = html; list.dataset.key = html; }
  }
  const box = $('#grpPeople');
  if (box) {
    const html = (grpPeople || []).length ? grpPeople.map(grpPersonHTML).join('') : '<p class="grp-none">Nobody has opened a link yet. Make one below and send it.</p>';
    if (box.dataset.key !== html) { box.innerHTML = html; box.dataset.key = html; }
  }
}

// One person, at a glance: what they have running and how they've done.
function grpPersonHTML(P) {
  const A0 = grpActOf(P.uid);
  const done = P.won + P.lost;
  const roi = P.risk ? (P.net / P.risk) * 100 : null;
  return `<button type="button" class="grp-p" data-grp-person="${esc(P.uid)}">
    <span class="grp-p-n">${esc(P.name || (A0?.self ? 'You' : 'Unnamed device'))}${A0?.self ? '<em class="grp-self">this device</em>' : ''}${P.via ? `<small>${esc(P.via)}${P.last ? ` · ${esc(ago(P.last))}` : ''}</small>` : ''}</span>
    <span class="grp-p-o">${P.open.length ? `${P.open.length} open<small>${esc(fmtMoney(P.open.reduce((t, b) => t + (b.stake || 0), 0)))} at risk</small>` : '<small>nothing open</small>'}</span>
    <span class="grp-p-r">${done ? `<b class="${P.net > 0 ? 'w' : P.net < 0 ? 'l' : ''}">${esc(fmtMoney(P.net, true))}</b><small>${P.won}-${P.lost}${roi != null ? ` · ${roi > 0 ? '+' : ''}${roi.toFixed(0)}%` : ''}</small>` : '<small>no results yet</small>'}</span>
    <span class="grp-p-c">${ICON.chev}</span>
  </button>
  ${grpAnalyticsHTML(P.uid)}`;
}

// Their full log, newest first. Read-only.
async function grpPersonSheet(uid) {
  const P = (grpPeople || []).find((x) => x.uid === uid);
  S.sheet = { kind: 'person', uid };
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">${esc(P?.name || 'Someone')}</h2><div class="empty"><b>Loading their log…</b></div>`;
  showSheet('person', true);
  let d = null;
  try { d = await api(`/api/group/${uid}`); } catch (e) { $('#dlgBody').innerHTML = `<h2 id="dlgTitle">Couldn't load that</h2><p class="lede">${esc(e.message)}</p>`; return; }
  if (S.sheet?.kind !== 'person' || S.sheet.uid !== uid) return;
  const open = d.bets.filter((b) => b.status === 'open');
  const done = d.bets.filter((b) => b.status !== 'open');
  const A = grpActOf(uid);
  /* The old row said "home +210 + away +185" and nothing else — no game, no date, no price context, no
     closing line. That is a record, not a log. This says which game, which side by name, what they paid,
     where, when, and whether the number moved for or against them afterwards. */
  const row = (b) => {
    const g = typeof gameById === 'function' ? gameById(b.legs?.[0]?.gid) : null;
    const match = g ? `${g.away?.abbr} @ ${g.home?.abbr}` : '';
    const clvTxt = (b.legs || []).map(integrityShort).join(' · ');
    const when = b.placed ? Date.parse(b.placed) : b.created;
    return `<div class="grp-b">
      <span class="grp-b-m">${esc(grpPickTxt(b))}
        <small>${esc([match, b.book ? bookName(b.book) : '', when ? `${dayLabel(new Date(when).toISOString())} ${timeLabel(new Date(when).toISOString())}` : ''].filter(Boolean).join(' · '))}</small>
        ${clvTxt ? `<small class="grp-b-clv">${esc(clvTxt)}</small>` : ''}
        ${b.note ? `<small>&ldquo;${esc(b.note)}&rdquo;</small>` : ''}</span>
      <span class="grp-b-r">${esc(fmtMoney(b.stake))}<small>${esc(fmtOdds(b.odds))}</small>${b.status === 'open' ? '<small>open</small>' : `<b class="${b.net > 0 ? 'w' : b.net < 0 ? 'l' : ''}">${esc(fmtMoney(b.net || 0, true))}</b><small>${esc(b.status)}${b.settled ? ` ${esc(ago(b.settled))}` : ''}</small>`}</span></div>`;
  };
  const facts = [];
  if (A?.dev) facts.push(A.dev);
  if (A?.addr) facts.push(A.addr);
  if (A?.opens) facts.push(`opened ${plural(A.opens, 'time')}`);
  if (P?.last) facts.push(serverNow() - P.last < 10 * 60e3 ? 'on the board now' : `last open ${ago(P.last)}`);
  if (P?.first) facts.push(`joined ${ago(P.first)}${P?.via ? ` via ${P.via}` : ''}`);
  facts.push(uid.slice(0, 8));
  const stat = (k, v, cls = '') => `<div class="grp-stat"><span class="grp-stat-k">${esc(k)}</span><b class="${cls}">${esc(v)}</b></div>`;
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">${esc(d.name || P?.name || 'Someone')}</h2>
    <p class="lede">${esc(facts.join(' · '))}</p>
    ${A && A.n ? `<div class="grp-sum" style="margin-top:16px">
      ${stat('Record', `${A.won}-${A.lost}${A.push ? `-${A.push}` : ''}`)}
      ${stat('Net', fmtMoney(A.net, true), A.net > 0 ? 'w' : A.net < 0 ? 'l' : '')}
      ${stat('Beats the close', A.clvStatus === 'VERIFIED_CLV' && A.clvN ? `${Math.round((A.clvBeat || 0) * 100)}%` : '—', A.clvAvg > 0 ? 'w' : A.clvAvg < 0 ? 'l' : '')}
    </div>` : ''}
    ${open.length ? `<div class="sub-h" style="margin-top:20px">Running now</div><div class="card grp-blist">${open.map(row).join('')}</div>` : ''}
    ${done.length ? `<div class="sub-h" style="margin-top:20px">Settled</div><div class="card grp-blist">${done.slice(0, 60).map(row).join('')}</div>` : ''}
    ${d.bets.length ? '' : '<div class="card empty" style="margin-top:20px"><b>No tickets yet</b>They haven\'t logged a bet.</div>'}
    <button class="btn ghost" type="button" data-closesheet>Done</button>`;
}
const GRP_MKT = { s: 'spread', t: 'total', ml: 'ML', h1s: '1H spread', h1t: '1H total', tt: 'team total' };
function grpLegs(b) {
  return b.legs.map((l) => `${l.team || (l.side === 'over' ? 'Over' : l.side === 'under' ? 'Under' : l.side || '')} ${l.line != null ? (l.mkt === 't' || l.mkt === 'h1t' ? fmtTot(l.line) : fmtPts(l.line)) : ''} ${fmtOdds(l.odds)}`.replace(/\s+/g, ' ').trim()).join(' + ') || GRP_MKT[b.legs[0]?.mkt] || 'Bet';
}

let grpLoading = null;
async function grpLoadLinks() {
  if (!grpLinks) grpLinks = { base: '', links: [] };
  try { grpLinks = await api('/api/invites'); } catch { /* offline: the tab still draws */ }
  grpPaint();
}
async function grpLoadGroup() {
  if (!grpPeople) grpPeople = [];
  try { grpPeople = (await api('/api/group')).people || []; } catch { /* offline */ }
  if (S.tab === 'admin' && !S.sheet) renderAdmin(); else grpPaint();
}
// The group is re-read while the tab is open, so a friend's ticket shows up without a reload.
setInterval(() => { if (S.tab === 'admin' && !S.sheet && document.visibilityState === 'visible') { grpLoadGroup(); Promise.all([grpLoadHealth(), grpLoadActivity()]).then(() => { if (S.tab === 'admin' && !S.sheet) renderAdmin(); }); } }, 20000);
function grpErr(msg) { const e = $('#grpErr'); if (e) e.textContent = msg || ''; }

// ------------------------------------------------------------ clicks
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-grp-make],[data-grp-copy],[data-grp-qr],[data-grp-revoke],[data-grp-person],[data-grp-name],[data-grp-clear],[data-grp-sweep]');
  if (!t) return;
  const d = t.dataset;

  if (d.grpMake !== undefined) {
    grpErr('');
    const label = String($('#grpLabel')?.value || '').trim();
    try {
      const inv = await api('/api/invites', { method: 'POST', body: JSON.stringify({ label }) });
      $('#grpLabel').value = '';
      grpLinks = null;
      await grpLoadLinks();
      grpCopy(grpShareUrl(inv.token), `Link for ${inv.label} copied. Send it to them.`);
    } catch (e) { grpErr(e.message); }
    return;
  }
  if (d.grpCopy) { grpCopy(grpShareUrl(d.grpCopy), 'Link copied.'); return; }
  if (d.grpQr) { grpQrSheet(d.grpQr); return; }
  if (d.grpRevoke) {
    const label = grpLinks?.links.find((l) => l.id === d.grpRevoke)?.label || 'that link';
    try {
      await api(`/api/invites/${d.grpRevoke}`, { method: 'DELETE' });
      grpLinks = null; grpPeople = null;
      await Promise.all([grpLoadLinks(), grpLoadGroup()]);
      if (S.tab === 'admin') renderAdmin();
      toastText(`${label}'s link is off. Anyone using it is signed out.`);
    } catch (e) { grpErr(e.message); }
    return;
  }
  if (d.grpClear !== undefined) {
    const uid = d.grpClear;
    if (grpArmed !== uid) { grpArmed = uid; grpSweepArmed = false; renderAdmin(); return; }
    grpArmed = null;
    const P = grpActOf(uid);
    try {
      await api(`/api/group/person/${encodeURIComponent(uid)}${P && P.n ? '?bets=1' : ''}`, { method: 'DELETE' });
      grpPeople = null; grpAct = null;
      await Promise.all([grpLoadGroup(), grpLoadActivity()]);
      renderAdmin();
      toastText(`Cleared${P?.name ? ` ${P.name}` : ' that device'}.`);
    } catch (e) { grpErr(e.message); renderAdmin(); }
    return;
  }
  if (d.grpSweep !== undefined) {
    if (!grpSweepArmed) { grpSweepArmed = true; grpArmed = null; renderAdmin(); return; }
    grpSweepArmed = false;
    try {
      const r = await api('/api/group/sweep', { method: 'POST' });
      grpPeople = null; grpAct = null;
      await Promise.all([grpLoadGroup(), grpLoadActivity()]);
      renderAdmin();
      toastText(`Cleared ${plural(r.cleared || 0, 'empty device')}.`);
    } catch (e) { grpErr(e.message); renderAdmin(); }
    return;
  }
  if (d.grpPerson) { grpPersonSheet(d.grpPerson); return; }
  if (d.grpName !== undefined) {
    const name = String($('#grpName')?.value || '').trim();
    if (!name) { grpErr('Type a name the board can call you.'); return; }
    grpErr('');
    try {
      const r = await api('/api/me/name', { method: 'POST', body: JSON.stringify({ name }) });
      S.me = { ...S.me, name: r.name, named: true };
      toastText('Saved.');
    } catch (e) { grpErr(e.message); }
  }
});

function grpCopy(url, msg) {
  const done = () => toastText(msg);
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done).catch(() => grpShowUrl(url));
  else grpShowUrl(url);
}
// Clipboards are blocked in some browsers; show the link so it can be copied by hand.
function grpShowUrl(url) {
  S.sheet = { kind: 'link' };
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">Share link</h2><p class="lede">Send this to one person. Anyone with it can open the board.</p>
    <div class="url" style="user-select:all">${esc(url)}</div><button class="btn ghost" type="button" data-closesheet>Done</button>`;
  showSheet('link', true);
}

function grpQrSheet(token) {
  const url = grpShareUrl(token);
  S.sheet = { kind: 'link' };
  $('#dlgBody').innerHTML = `<h2 id="dlgTitle">Scan to join</h2><p class="lede">Point their camera at this. It opens the board on their phone and remembers it.</p>
    <div class="qr" id="grpQr"></div><div class="url" style="user-select:all">${esc(url)}</div>
    <button class="btn ghost" type="button" data-closesheet>Done</button>`;
  showSheet('link', true);
  const draw = () => { try { new QRCode($('#grpQr'), { text: url, width: 200, height: 200, colorDark: '#0B0B0D', colorLight: '#FFFFFF' }); } catch { $('#grpQr')?.remove(); } };
  if (window.QRCode) return draw();
  const sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  sc.onload = draw;
  sc.onerror = () => $('#grpQr')?.remove();
  document.head.appendChild(sc);
}

;
/* js/kelly.js */
'use strict';
/* Pick Six — bet sizing with the Kelly criterion, tuned by you.
   Full Kelly, as a share of bankroll: f* = (b·p − q) / b, where b = decimal odds − 1, p = the chance to win and
   q = the chance to lose (a push returns the stake, so it sits out). You pick how much of that to bet (a fraction
   of Kelly), your bankroll, a per-bet cap, the smallest edge worth showing and how stakes round. Edge Finder, the
   bet slip and the calculator here all size from these settings. Stored on this device only. */

const KELLY_DEF = { bankroll: 0, frac: 0.25, capPct: 2, minEdge: 1, round: 5 };
const KELLY_PRESETS = [[0.125, '⅛'], [0.25, '¼'], [0.5, '½']]; // no one-tap full Kelly
const KELLY_ROUNDS = [1, 5, 10, 25];

function kellyCfg() {
  const c = { ...KELLY_DEF, ...(store.get('kelly', null) || {}) };
  c.bankroll = Number(c.bankroll) > 0 ? Number(c.bankroll) : 0; // never invented: nothing is sized in dollars until you enter one
  c.frac = clamp(Number(c.frac) || KELLY_DEF.frac, 0.05, 0.5);
  c.capPct = clamp(Number(c.capPct) || KELLY_DEF.capPct, 0.5, 25);
  c.minEdge = clamp(Number(c.minEdge) || KELLY_DEF.minEdge, 0.5, 10);
  c.round = KELLY_ROUNDS.includes(Number(c.round)) ? Number(c.round) : KELLY_DEF.round;
  return c;
}
function kellySet(patch) {
  store.set('kelly', { ...kellyCfg(), ...patch });
  kellyPaint();
  invalidate(); // Edge Finder and any open sheet re-size on the next frame
}
// "¼ Kelly", or "30% Kelly" for a custom fraction.
function kellyName(f = kellyCfg().frac) {
  const p = KELLY_PRESETS.find(([v]) => Math.abs(v - f) < 0.001);
  return p ? `${p[1]} Kelly` : `${Math.round(f * 100)}% Kelly`;
}
// The smallest edge the user wants surfaced (Edge Finder filters on this).
const kellyMinEdge = () => kellyCfg().minEdge / 100;

// Stake for one bet. p = chance to win, odds = American, push = chance of a push.
// Returns null for unusable input, or { full, pct, dollars, capped, edge } at the user's settings.
function kellyStake(p, odds, push = 0, c = kellyCfg()) {
  const d = dec(odds);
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
// "$120 · 1.2%" for rows and chips.
const kellyShort = (k) => (k && k.pct > 0 ? (k.dollars ? `${fmtMoney(k.dollars)} · ${(k.pct * 100).toFixed(1)}%` : `${(k.pct * 100).toFixed(1)}% of bankroll`) : '');

// ------------------------------------------------------------ the Tools card
// Rendered inside the Tools tab (views.js renderTools calls kellyCard once, then kellyPaint on every update).
function kellyCard() {
  return `<div class="card tool kelly" id="kellyTool">
    <h3>Bet sizing · Kelly</h3>
    <p>Kelly is a formula that sizes a bet from a win chance and a price. It’s only as good as the win chance: overestimate it a little and Kelly bets too much. Most people who use it bet a small fraction of it, or nothing. Nothing is sized in dollars until you enter a bankroll.</p>
    <div class="fgrid">
      <label class="fld">Bankroll ($)<input class="inp" id="kBank" inputmode="decimal" autocomplete="off" placeholder="Not set"></label>
      <label class="fld">Round stakes to<select class="inp" id="kRound">${KELLY_ROUNDS.map((r) => `<option value="${r}">$${r}</option>`).join('')}</select></label>
    </div>
    <div class="k-fld">
      <div class="k-h"><span>How much of Kelly</span><b class="num" id="kFracV"></b></div>
      <div class="k-presets" role="group" aria-label="Kelly fraction presets">${KELLY_PRESETS.map(([v, l]) => `<button type="button" class="chip" data-kelly-frac="${v}">${l}</button>`).join('')}</div>
      <input class="k-range" id="kFrac" type="range" min="5" max="50" step="5" aria-label="Fraction of Kelly, percent">
    </div>
    <div class="k-fld">
      <div class="k-h"><span>Most on one bet</span><b class="num" id="kCapV"></b></div>
      <input class="k-range" id="kCap" type="range" min="0.5" max="10" step="0.5" aria-label="Largest bet, percent of bankroll">
    </div>
    <div class="k-fld">
      <div class="k-h"><span>Smallest edge to show</span><b class="num" id="kMinV"></b></div>
      <input class="k-range" id="kMin" type="range" min="0.5" max="5" step="0.5" aria-label="Smallest edge Edge Finder shows, percent">
    </div>
    <div class="k-ex" id="kEx" aria-live="polite"></div>
    <h4 class="k-sub">Try a bet</h4>
    <div class="fgrid">
      <label class="fld">Odds<input class="inp" id="kOdds" inputmode="text" autocomplete="off" value="-110"></label>
      <label class="fld">Your win chance (%)<input class="inp" id="kWin" inputmode="decimal" autocomplete="off" value="55"></label>
    </div>
    <div class="out" id="kOut"></div>
    <p class="note">Stakes are suggestions, not advice. They're only as good as the win chance behind them; in Edge Finder that's the sharp fair price with the vig removed. Saved on this device.</p>
  </div>`;
}
function kellyPaint() {
  const card = $('#kellyTool');
  if (!card) return;
  const c = kellyCfg();
  const set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };
  set('#kBank', c.bankroll ? String(c.bankroll) : '');
  set('#kRound', String(c.round));
  set('#kFrac', String(Math.round(c.frac * 100)));
  set('#kCap', String(c.capPct));
  set('#kMin', String(c.minEdge));
  $('#kFracV').textContent = kellyName(c.frac);
  $('#kCapV').textContent = c.bankroll ? `${c.capPct}% · ${fmtMoney(Math.round((c.capPct / 100) * c.bankroll))}` : `${c.capPct}% of bankroll`;
  $('#kMinV').textContent = `+${c.minEdge}%`;
  for (const b of $$('[data-kelly-frac]', card)) b.setAttribute('aria-pressed', String(Math.abs(Number(b.dataset.kellyFrac) - c.frac) < 0.001));
  // A worked example at the current settings: a +4% edge at −110.
  const ex = kellyStake(1.04 / dec(-110), -110, 0, c);
  $('#kEx').innerHTML = ex ? `At these settings, a <b>+4% estimate at ${fmtOdds(-110)}</b> would size to ${ex.dollars ? `<b class="num">${fmtMoney(ex.dollars)}</b>, ` : ''}${(ex.pct * 100).toFixed(1)}% of your bankroll${ex.capped ? ' (held to your cap)' : ''}. If the real edge is 0%, Kelly’s answer is $0.` : '';
  kellyCalc();
}
function kellyCalc() {
  const out = $('#kOut');
  if (!out) return;
  const odds = Number(String($('#kOdds').value).replace(MINUS, '-').replace(/[^\d.+-]/g, ''));
  const win = Number(String($('#kWin').value).replace(/[^\d.]/g, '')) / 100;
  if (!(Math.abs(odds) >= 100) || !(win > 0 && win < 1)) { out.innerHTML = '<div><div class="k">Enter odds like −110 and a win chance between 1 and 99</div></div>'; return; }
  const k = kellyStake(win, odds);
  const cell = (label, v) => `<div><div class="k">${label}</div><div class="v num">${v}</div></div>`;
  out.innerHTML = !k || !(k.pct > 0)
    ? cell('Edge', `${(k ? k.edge * 100 : 0).toFixed(1)}%`) + cell('Kelly sizing', '$0') + cell('Break-even', fmtPct(imp(odds), 1))
    : cell('Edge', `+${(k.edge * 100).toFixed(1)}%`) + cell(kellyName(), k.dollars ? fmtMoney(k.dollars) : '—') + cell('Of bankroll', `${(k.pct * 100).toFixed(1)}%${k.capped ? ' cap' : ''}`);
}

// ------------------------------------------------------------ wiring
document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'kBank') { const v = Number(String(ev.target.value).replace(/[^\d.]/g, '')); if (v >= 10) kellySet({ bankroll: v }); return; }
  if (id === 'kFrac') { kellySet({ frac: Number(ev.target.value) / 100 }); return; }
  if (id === 'kCap') { kellySet({ capPct: Number(ev.target.value) }); return; }
  if (id === 'kMin') { kellySet({ minEdge: Number(ev.target.value) }); return; }
  if (id === 'kOdds' || id === 'kWin') kellyCalc();
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'kRound') kellySet({ round: Number(ev.target.value) }); });
document.addEventListener('click', (ev) => {
  const f = ev.target.closest('[data-kelly-frac]');
  if (f) { kellySet({ frac: Number(f.dataset.kellyFrac) }); return; }
  const s = ev.target.closest('[data-kelly-settings]');
  if (s) { ev.preventDefault(); if (S.sheet) closeSheet(); setTab('tools'); requestAnimationFrame(() => $('#kellyTool')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); return; }
  const u = ev.target.closest('[data-kelly-use]');
  if (u && S.sheet?.slip) { S.sheet.slip.stake = Number(u.dataset.kellyUse); paintSlip(); }
});

;
/* js/hitlist.js */
'use strict';
/* Pick Six — "Most likely to hit": your open bets ranked by their chance to cash, live.
   Where each leg's chance comes from:
     live game       coverChance (core.js), the live market line and time left. est.
     before kickoff  the sharp fair price with the vig removed (fairFor, sheets.js); if the sharp book isn't on
                     your number, the price you took (vig included, so slightly low). est.
     final           the result (won 100%, lost 0%, push counts as surviving).
   A parlay's chance is its open legs multiplied together. Expected profit = chance × payout − (1 − chance) × stake. */

const HIT_TIERS = [[0.6, 'Likely'], [0.4, 'Toss-up'], [0, 'Long shot']];
const hitTier = (p) => HIT_TIERS.find(([t]) => p >= t)[1];

// One leg: { p, how, now, g } where now = points ahead of the number (live/final) and how says where p came from.
function hitLeg(l) {
  if (l.state === 'won') return { p: 1, how: 'won' };
  if (l.state === 'lost') return { p: 0, how: 'lost' };
  if (l.state === 'push' || l.state === 'void') return { p: 1, how: 'push' };
  const g = gameById(l.gid);
  if (!g) return { p: null, how: 'unavailable' };
  const now = isPre(g) ? null : legNow(g, l);
  if (isFinal(g)) return { p: now > 0 ? 1 : now < 0 ? 0 : 1, how: now > 0 ? 'won' : now < 0 ? 'lost' : 'push', now, g };
  if (isLive(g)) {
    const p = coverChance(g, l);
    if (p != null) return { p, how: 'live', now, g };
    return { p: null, how: 'unavailable', now, g }; // halves and team totals: no model yet
  }
  const f = typeof fairFor === 'function' ? fairFor(g, l) : null;
  if (f) return { p: f.p, how: 'fair', g };
  return { p: null, how: 'unavailable', g };
}

// One bet: its chance, what it pays, what it's expected to make, and the leg to open when tapped.
function hitBet(b) {
  const legs = b.legs.map((l) => ({ l, ...hitLeg(l) }));
  const p = legs.every(x => Number.isFinite(x.p)) ? legs.reduce((acc, x) => acc * x.p, 1) : null;
  const open = legs.filter((x) => x.how === 'live' || x.how === 'fair' || x.how === 'price');
  const pays = toWin(b.stake, b.odds) || 0;
  const weakest = [...open].sort((x, y) => x.p - y.p)[0] || legs[0];
  const live = legs.some((x) => x.how === 'live');
  const kick = Math.min(...legs.map((x) => (x.g ? Date.parse(x.g.start) : Infinity)));
  // green only when your ticket is actually winning right now
  const winning = legs.every((x) => x.how === 'won' || x.how === 'push' || (x.how === 'live' && x.now > 0));
  return { b, legs, p, pays, ev: p * pays - (1 - p) * b.stake, weakest, live, kick, winning: live && winning };
}

function hitStatus(x) {
  const g = x.weakest?.g;
  if (x.b.legs.length > 1) {
    const left = x.legs.filter((y) => y.how === 'live' || y.how === 'fair' || y.how === 'price').length;
    return `${left} of ${x.legs.length} legs left${x.weakest && left ? ` · weakest ${esc(betLegShort(x.weakest.l))} ${fmtPct(x.weakest.p)}` : ''}`;
  }
  if (!g) return esc(x.b.legs[0].matchup || '');
  if (isLive(g)) {
    const now = x.weakest.now;
    const where = now == null ? '' : now > 0 ? ` · covering by ${trim(now)}` : now < 0 ? ` · needs ${trim(-now)}` : ' · on the number';
    return `<span class="dot pulse"></span>${esc(g.away.abbr)} ${g.away.score ?? 0}–${g.home.score ?? 0} ${esc(g.home.abbr)} · ${esc(clockLabel(g))}${esc(where)}`;
  }
  return `${esc(g.away.abbr)} @ ${esc(g.home.abbr)} · ${esc(dayLabel(g.start))} ${esc(timeLabel(g.start))}`;
}
const betLegShort = (l) => l.label || '';

// The ranked board, shown above your open bets.
function hitList(bets) {
  const open = bets.filter((b) => b.status === 'open');
  if (!open.length) return '';
  const rows = open.map(hitBet).filter(x => Number.isFinite(x.p));
  const omitted = open.length - rows.length;
  if (!rows.length) return '<section class="card hit"><h3>Most likely to hit</h3><p class="note">Estimates unavailable: fresh, verified market evidence is required. Your tickets and grading remain below.</p></section>';
  const sort = store.get('hitSort', 'p');
  rows.sort(sort === 'time' ? (a, b) => a.kick - b.kick || b.p - a.p : (a, b) => b.p - a.p || a.kick - b.kick);
  const exp = rows.reduce((s, x) => s + x.p, 0);
  const ev = rows.reduce((s, x) => s + x.ev, 0);
  const risk = rows.reduce((s, x) => s + x.b.stake, 0);
  const anyPrice = rows.some((x) => x.legs.some((y) => y.how === 'price'));
  const row = (x, i) => {
    const pct = Math.round(x.p * 100);
    const openGid = x.weakest?.l?.gid || x.b.legs[0].gid;
    return `<button type="button" class="hit-row${x.live ? ' is-live' : ''}" data-open="${esc(openGid)}" aria-label="${esc(`${betLabel(x.b)}, ${pct}% estimated chance to cash, ${hitTier(x.p)}`)}">
      <span class="hit-rk num" aria-hidden="true">${i + 1}</span>
      <span class="hit-main">
        <b class="hit-pick">${esc(betLabel(x.b))} <small class="num">${esc(fmtOdds(x.b.odds))}</small></b>
        <span class="hit-sub">${hitStatus(x)}</span>
        <span class="hit-bar" aria-hidden="true"><i class="${x.winning ? 'win' : ''}" style="width:${Math.max(2, pct)}%"></i><em style="left:50%"></em></span>
      </span>
      <span class="hit-v"><b class="num${x.winning && x.p >= 0.5 ? ' win' : ''}">${pct}%</b><span class="hit-tier t-${hitTier(x.p).replace(/\W/g, '').toLowerCase()}">${hitTier(x.p)}</span></span>
    </button>`;
  };
  return `<section class="card hit" aria-labelledby="hitTitle">
    <div class="hit-h">
      <div><h3 id="hitTitle">Most likely to hit</h3><p>Updates live. Chances are est.${rows.some((x) => x.winning) ? ' A green bar is covering right now.' : ''}${omitted ? ` ${omitted} tickets omitted because current market evidence is unavailable.` : ''}</p></div>
      <div class="seg hit-seg" role="group" aria-label="Order"><button type="button" data-hit-sort="p" aria-pressed="${sort !== 'time'}">Likeliest</button><button type="button" data-hit-sort="time" aria-pressed="${sort === 'time'}">Kickoff</button></div>
    </div>
    <div class="hit-sum">
      <div><b class="num">${exp.toFixed(1)}</b><span>of ${rows.length} eligible tickets expected to cash</span></div>
      <div><b class="num">${esc(fmtMoney(Math.round(ev), true))}</b><span>expected profit, est.</span></div>
      <div><b class="num">${esc(fmtMoney(risk))}</b><span>at risk</span></div>
    </div>
    <div class="hit-list">${rows.map(row).join('')}</div>
  </section>`;
}

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-hit-sort]');
  if (!t) return;
  store.set('hitSort', t.dataset.hitSort);
  invalidate();
});

;
/* js/clv.js */
'use strict';
/* Only independently eligible entries contribute to earned CLV summaries. */
const clvAvg = (a) => a.length ? a.reduce((s,v)=>s+v,0)/a.length : null;
const clvSigned = (v,unit,d=1) => Number.isFinite(v) ? `${v>0?'+':v<0?MINUS:''}${Math.abs(v).toFixed(d)}${unit}` : '—';
function clvLegs() {
  return S.bets.filter(b=>b.status!=='void').flatMap(b=>b.legs.map(l=>({b,l,t:Date.parse(b.placed)||b.created||0}))).sort((a,b)=>a.t-b.t);
}
function clvLegHTML(l,b) {
  const I=l.integrity||{}, status=integrityStatus(l), entry=I.entry, close=I.close;
  const ef=I.entry_freshness?.status||'UNVERIFIED', cf=I.close_freshness?.status||'UNVERIFIED';
  const reason=I.reason_code || (status==='MISSING_ENTRY_SNAPSHOT'?'No immutable quote captured at wager time':'');
  const qrow=(label,q,fallback,stamp,fresh)=>`<div><b>${label}</b> ${esc(integrityQuoteText(q,fallback))}<small>${esc(integrityUTC(q?.source_observed_at||stamp))} · ${esc(q?.sportsbook?bookName(q.sportsbook):l.entry_record?.sportsbook||l.book||b?.book||'source unavailable')} / ${esc(q?.source||'source not recorded')} · ${esc(fresh)}</small></div>`;
  return `<details class="integrity-leg"><summary>${esc(integrityShort(l))}</summary><div class="integrity-detail"><div><b>Wager placed</b> ${esc(integrityUTC(l.entry_record?.entry_created_at || b?.placed))}</div>${qrow('Entry quote',entry,l.entry_record||l,b?.placed,ef)}${qrow('Close',close,null,null,cf)}<div><b>Line CLV</b> ${clvSigned(integrityMetric(l,'line_clv_points'),' pts')}</div><div><b>No-vig probability CLV</b> ${clvSigned(integrityMetric(l,'clv_fair_probability_pp'),' pp',2)}</div><div><b>CLV-EV</b> ${clvSigned(integrityMetric(l,'clv_ev_pct'),'%',2)}</div><div class="note">${esc(I.kickoff_basis||I.resolution?.kickoff_basis||'Kickoff basis unavailable')} · ${esc(reason)}${I.price_clv_status&&!['VERIFIED_CLV','PROVISIONAL_CLV','COMPARABLE','AVAILABLE'].includes(I.price_clv_status)?` · Price CLV: ${esc(I.price_clv_status)}`:''}</div></div></details>`;
}
function clvCard() {
  const all=clvLegs(), verified=all.filter(x=>integrityVerified(x.l));
  const values=k=>verified.map(x=>integrityMetric(x.l,k,true)).filter(Number.isFinite);
  const labels={s:'Spread',t:'Total',h1s:'First-half spread',h1t:'First-half total',tt:'Team total'};
  const lineGroups=Object.entries(labels).map(([m,label])=>({label,legs:verified.filter(x=>x.l.mkt===m)}));
  const pts=values('line_clv_points'), pp=values('clv_fair_probability_pp'), ev=values('clv_ev_pct');
  const trends=lineGroups.map(({label,legs})=>{let sum=0;const series=legs.map(x=>integrityMetric(x.l,'line_clv_points',true)).filter(Number.isFinite).map((v,i)=>(sum+=v)/(i+1));return series.length>=3?`<h4>${esc(label)} CLV</h4>${clvSpark(series)}`:'';}).join('');
  const breakdown=(title,key)=>{
    const groups=new Map();for(const x of verified){const k=key(x);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x.l);}
    return `<table class="brk clv-t"><thead><tr><th>${esc(title)}</th><th>Verified</th><th>Line CLV (pts)</th><th>Probability (pp)</th><th>CLV-EV (%)</th></tr></thead><tbody>${[...groups].map(([k,legs])=>`<tr><td>${esc(k)}</td><td>${legs.length}</td>${['line_clv_points','clv_fair_probability_pp','clv_ev_pct'].map(m=>`<td>${clvSigned(clvAvg(legs.map(l=>integrityMetric(l,m,true)).filter(Number.isFinite)),'',2)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  };
  const counts=new Map();for(const {l} of all){const s=integrityStatus(l);counts.set(s,(counts.get(s)||0)+1);}
  return `<div class="card clv"><h3>Closing line value</h3><p class="clv-lede">Verified entries and actual-kickoff closes only in these averages. Provisional results and unavailable evidence are listed separately.</p><div class="clv-sum">${lineGroups.map(({label,legs})=>{const points=legs.map(x=>integrityMetric(x.l,'line_clv_points',true)).filter(Number.isFinite);return `<div><b class="num">${clvSigned(clvAvg(points),'')}</b><span>${esc(label)} line CLV · pts (${points.length})</span></div>`;}).join('')}<div><b class="num">${clvSigned(clvAvg(pp),' pp',2)}</b><span>no-vig probability CLV (${pp.length})</span></div><div><b class="num">${clvSigned(clvAvg(ev),'%',2)}</b><span>CLV-EV (${ev.length})</span></div></div><p class="note">${all.length?[...counts].map(([s,n])=>`${esc(s.replace(/_/g,' '))}: ${n}`).join(' · '):'No timestamped entries with closing evidence yet.'}</p>${trends}${breakdown('Market',x=>x.l.mkt)}${breakdown('Book / market',x=>`${x.b.book||'Unknown'} · ${labels[x.l.mkt]||x.l.mkt}`)}<p class="note">Price CLV requires the same market number and both opposing prices. Missing values remain unavailable.</p></div>`;
}

function clvSpark(series) {
  const W = 640, H = 120, P = 8;
  const lo = Math.min(0, ...series), hi = Math.max(0, ...series);
  const X = (i) => P + (i / Math.max(1, series.length - 1)) * (W - 2 * P);
  const Y = (v) => P + ((hi - v) / (hi - lo || 1)) * (H - 2 * P);
  return `<div class="clv-chart"><div class="sub-h">Running average<span>verified points vs the close, over time</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Running average closing line value, now ${clvSigned(series.at(-1), ' points')}">
      <line class="z" x1="${P}" x2="${W - P}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>
      <polyline class="ln" points="${series.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>
      <circle class="end" cx="${X(series.length - 1).toFixed(1)}" cy="${Y(series.at(-1)).toFixed(1)}" r="4"/>
    </svg></div>`;
}

;
/* js/edge.js */
'use strict';
/* Pick Six — Edge Finder: how each book's price compares with the sharp price, honestly.

   The sharp price is Pinnacle's (else Circa's) with the bookmaker's cut removed, and only when that price is fresh
   (listed by the source in the last 10 minutes). If neither sharp book is fresh, no comparison is made: the market
   average is never used as "fair", since it's built from the very books being scored.

   Gap = expected return per $1 at that price if the sharp price is right: P(win) × decimal odds + P(push) − 1.
   When a book hangs a different number than the sharp one, a model moves between numbers: a normal curve of final
   margins (SIGMA points; 16.5 for totals) fitted to the sharp price, bumped only at the margins that history supports
   (3, 7, 10, 14). Moneylines remove the cut with the power method (proportional removal flatters underdogs).

   Every reading is an estimate, so each row says how sure it is:
     Solid      the gap is at least twice its uncertainty AND the rest of the market agrees (still +1% against the
                median of the other books) AND the sharp price is fresh with a real limit behind it.
     Thin       the gap is bigger than its uncertainty and the other books don't contradict it.
     Weak read  everything else. Hidden unless you ask for it.
   Uncertainty (1 sd, in edge): about 1.3% at the sharp number, 2.2% across numbers on a spread, 3% on a total,
   2.5% on moneyline underdogs, plus 0.5% when a key number is crossed.

   Presentation is informational by design: sorted by kickoff (not by size), whole percentages, no stake on the
   list, no alerts, and tapping a row opens the game rather than a bet slip. */

const EDGE_MIN = 0.005;           // scored from +0.5%; the user's setting chooses what's shown
const EDGE_MAX = 0.12;            // above this it's almost always a stale or broken price
const EDGE_MAX_GAP = 3;           // points between a book's line and the sharp line we'll model across
const EDGE_ML_LONG = 500;         // skip moneylines longer than +500
const EDGE_TOTAL_SD = 16.5;       // spread of final totals around the market total, points
const EDGE_SRC = ['pin', 'circa'];
const EDGE_KEYS = [3, 7, 10, 14]; // the only margins with enough history to trust a bump
const EDGE_MKTS = new Set(['s', 't', 'ml', 'h1s']);

// ------------------------------------------------------------ key-number shape from last season (spreads only)
let edgeLumpSrc = null, edgeLumpM = null;
function edgeLumpOf(hist) {
  const out = new Map();
  if (!hist) return out;
  const c = (v) => Number(hist[v]) || 0;
  for (const v of EDGE_KEYS) {
    let sum = 0, n = 0;
    for (let d = -3; d <= 3; d++) { const x = v + d; if (x >= 1) { sum += c(x); n++; } }
    if (sum < 25 || !n) continue;
    out.set(v, clamp(c(v) / (sum / n), 0.5, 3));
  }
  return out;
}
function edgeLumps() {
  if (edgeLumpSrc !== S.keys) { edgeLumpSrc = S.keys; edgeLumpM = S.keys?.n ? edgeLumpOf(S.keys.margin) : new Map(); }
  return edgeLumpM;
}
const edgeModeled = () => !!S.keys?.n;

// Probability of each integer outcome: home margins (no ties in NFL) or totals.
function edgePmf(kind, mu) {
  if (!Number.isFinite(mu)) return [];
  const L = kind === 's' ? edgeLumps() : null;
  const sd = kind === 's' ? SIGMA : EDGE_TOTAL_SD;
  const lo = kind === 's' ? Math.floor(mu - 5 * sd) : Math.max(0, Math.floor(mu - 5 * sd));
  const hi = Math.ceil(mu + 5 * sd);
  const pts = [];
  let z = 0;
  for (let v = lo; v <= hi; v++) {
    if (kind === 's' && v === 0) continue;
    const w = Math.exp(-0.5 * ((v - mu) / sd) ** 2) * (L?.get(Math.abs(v)) ?? 1);
    pts.push([v, w]); z += w;
  }
  return z > 0 ? pts.map(([v, w]) => [v, w / z]) : [];
}
// Win / push chances for "outcome + line > 0" (spread, home side) or "total > line" (over).
function edgeWP(pmf, kind, line) {
  let w = 0, p = 0;
  for (const [v, q] of pmf) {
    const x = kind === 's' ? v + line : v - line;
    if (x > 0) w += q; else if (x === 0) p += q;
  }
  return { w, p };
}
// Fit the curve's centre so it reproduces the sharp no-vig chance at the sharp number.
function edgeFit(kind, line, pNoVig) {
  let lo = kind === 's' ? -90 : 0, hi = kind === 's' ? 90 : 160;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    const { w, p } = edgeWP(edgePmf(kind, mid), kind, line);
    if (w / (1 - p || 1) < pNoVig) lo = mid; else hi = mid;
  }
  return edgePmf(kind, (lo + hi) / 2);
}
// Chance for side A with the cut removed. Moneylines use the power method: find k with pA^k + pB^k = 1.
/* Two prices in, one probability out — the calculation everything else here is built on.

   This used Shin's method as of 2026-09-20, replacing plain normalisation for spreads and totals and the
   power method for moneylines. Shin (1992,1993) treats the overround as the book protecting itself
   against informed money, which falls harder on the longshot; Strumbelj (2014) found it better calibrated
   than both of the methods it replaces. `shinNoVig` in core.js carries the derivation.

   The reason for changing it here was consistency rather than accuracy. Measured on a real board, the
   pregame effect is almost nothing — NFL pregame prices sit near -110 where every method agrees, no
   confidence tier moved and no solid row changed, the largest EV move was 0.31 points. But VAS prices a
   branch with the live path after kickoff and this path before it, into the same card. Two methods meant
   an edge could appear or vanish at kickoff because the arithmetic changed rather than the market.

   The old power method is kept as the fallback, so an odd market degrades instead of dropping out. */
function edgeNoVig(mkt, a, b) {
  const shin = shinNoVig(a, b);
  if (shin != null && shin > 0 && shin < 1) return shin;
  if (mkt !== 'ml') return noVig(a, b)?.a ?? null;
  const pa = imp(a), pb = imp(b);
  if (!(pa > 0 && pb > 0 && pa < 1 && pb < 1)) return null;
  let lo = 0.5, hi = 4;
  for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; if (pa ** k + pb ** k > 1) lo = k; else hi = k; }
  return pa ** ((lo + hi) / 2);
}

// ------------------------------------------------------------ the sharp price
const edgeSrcOf = (g, mkt) => (mkt === 'h1s' ? g.h1 : g.books) || {};
const edgeAgeOf = (L) => quoteFreshness(L).age_ms;
const edgeFairMemo = new WeakMap(); // game object -> { v, byMkt }
function edgeFair(g, mkt) {
  const v = edgeVer();
  let m = edgeFairMemo.get(g);
  if (!m || m.v !== v) { m = { v, byMkt: {} }; edgeFairMemo.set(g, m); }
  if (mkt in m.byMkt) return m.byMkt[mkt];
  let out = null;
  const src = edgeSrcOf(g, mkt);
  const [a, b] = mkt === 't' ? ['over', 'under'] : ['home', 'away'];
  for (const k of EDGE_SRC) {
    const L = src[k];
    const age = edgeAgeOf(L);
    if (!L || L.m || !quoteCanAct(L, g, mkt, a) || !quoteCanAct(L, g, mkt, b) || age == null) continue; // sharp prices must be recent, and never typed in
    const pa = sideOf(L, mkt, a), pb = sideOf(L, mkt, b);
    if (!pa || !pb || pa.odds == null || pb.odds == null) continue;
    if (mkt !== 'ml' && pa.line == null) continue;
    if (!quotePairCanDevig(L,g,mkt)) continue;
    const p = edgeNoVig(mkt, pa.odds, pb.odds);
    if (p == null) continue;
    out = { book: k, line: pa.line, p, sideA: a, age, limit: k === 'pin' ? g.pinLimit ?? null : null, pmf: null };
    break;
  }
  m.byMkt[mkt] = out;
  return out;
}
const edgeCurve = (F, kind) => F.pmf || (F.pmf = edgeFit(kind, F.line, F.p));

// ------------------------------------------------------------ the rest of the market
// Median no-vig chance for this side among the other fresh books hanging this exact number.
function edgeMarketP(g, mkt, side, line, exclude) {
  const other = { home: 'away', away: 'home', over: 'under', under: 'over' }[side];
  const ps = [];
  for (const [k, L] of Object.entries(edgeSrcOf(g, mkt))) {
    if (k === exclude || k === 'cons' || k === 'open' || !L || L.m || isOld(L)) continue;
    const a = sideOf(L, mkt, side), b = sideOf(L, mkt, other);
    if (!a || !b || a.odds == null || b.odds == null) continue;
    if (mkt !== 'ml' && a.line !== line) continue;
    if (!quotePairCanDevig(L,g,mkt)) continue;
    const p = edgeNoVig(mkt, a.odds, b.odds);
    if (p != null) ps.push(p);
  }
  if (ps.length < 2) return null;
  ps.sort((x, y) => x - y);
  const mid = ps.length >> 1;
  return { p: ps.length % 2 ? ps[mid] : (ps[mid - 1] + ps[mid]) / 2, n: ps.length };
}
// True when no other book offers this side at as good a number or price (a lone outlier is often a stale line).
function edgeOnlyBook(g, mkt, side, line, odds, book) {
  const d0 = dec(odds);
  for (const [k, L] of Object.entries(edgeSrcOf(g, mkt))) {
    if (k === book || k === 'cons' || k === 'open' || !L || isOld(L)) continue;
    const px = sideOf(L, mkt, side);
    if (!px || px.odds == null) continue;
    if (mkt !== 'ml') {
      if (px.line == null) continue;
      const better = mkt === 't' ? (side === 'over' ? px.line < line : px.line > line) : px.line > line;
      if (better) return false;
      if (px.line !== line) continue;
    }
    if (dec(px.odds) >= d0 - 0.05) return false;
  }
  return true;
}

// ------------------------------------------------------------ one price, fully read
// Used by the list, the bet slip and the "Most likely to hit" ranking, so they always agree.
function edgePrice(g, mkt, side, line, odds, book = null) {
  if (!g || !EDGE_MKTS.has(mkt) || odds == null || Math.abs(odds) < 100) return null;
  const target = book ? edgeSrcOf(g, mkt)[book] : null;
  const captured = sideOf(target, mkt, side);
  if (!quoteCanAct(target, g, mkt, side) || !quoteSnapshotId(target, mkt, side) || !captured || captured.odds !== odds || (mkt !== 'ml' && captured.line !== line)) return null;
  const F = edgeFair(g, mkt);
  if (!F) return null;
  const kind = mkt === 't' ? 't' : 's';
  const pSide = side === F.sideA ? F.p : 1 - F.p;
  const sLine = mkt === 'ml' ? null : mkt === 't' ? F.line : side === 'home' ? F.line : -F.line;
  const d = dec(odds);
  let w = pSide, push = 0, est = false, gap = 0;
  if (mkt !== 'ml') {
    if (line == null || !Number.isFinite(line)) return null;
    gap = Math.abs(line - sLine);
    if (line !== sLine) {
      if (mkt === 'h1s' || gap > EDGE_MAX_GAP) return null; // no first-half margin history to model with
      const pmf = edgeCurve(F, kind);
      const r = kind === 't' ? edgeWP(pmf, 't', line) : side === 'home' ? edgeWP(pmf, 's', line) : edgeWP(pmf, 's', -line);
      push = r.p;
      w = (kind === 't' && side === 'under') || (kind === 's' && side === 'away') ? 1 - r.w - r.p : r.w;
      est = true;
    } else if (Number.isInteger(line)) {
      if (mkt === 'h1s') return null; // a whole-number first half can push, and we can't price that
      const r = edgeWP(edgeCurve(F, kind), kind, kind === 's' && side === 'away' ? -line : line);
      push = r.p; w = pSide * (1 - push);
    }
  }
  const ev = w * d + push - 1;
  const M = edgeMarketP(g, mkt, side, mkt === 'ml' ? null : line, book);
  const evMkt = M ? M.p * (1 - push) * d + push - 1 : null;
  // how uncertain the reading is
  let sig = est ? (kind === 't' ? 0.03 : 0.022) : 0.013;
  if (mkt === 'ml' && odds >= 150) sig = Math.max(sig, 0.025);
  if (mkt === 'h1s') sig = Math.max(sig, 0.02);
  const lo = Math.min(Math.abs(line ?? 0), Math.abs(sLine ?? 0)), hi = Math.max(Math.abs(line ?? 0), Math.abs(sLine ?? 0));
  const keyCrossed = est && kind === 's' ? EDGE_KEYS.find((k) => lo <= k && k <= hi && lo !== hi) ?? null : null;
  if (keyCrossed) sig += 0.005;
  const lowLimit = F.book === 'pin' && F.limit != null && F.limit < 5000;
  const tinyLimit = F.book === 'pin' && F.limit != null && F.limit < 3000;
  let conf = ev >= 2 * sig && evMkt != null && evMkt >= 0.01 && !lowLimit ? 'solid' : ev >= sig && (evMkt == null || evMkt > 0) ? 'thin' : 'weak';
  if (tinyLimit && conf === 'thin') conf = 'weak';
  const pFair = w / (1 - push || 1);
  return {
    g, gid: g.id, mkt, side, book, line, odds, ev, evMkt, mktN: M?.n || 0, p: pFair, push, fairAm: probToAm(pFair),
    src: F.book, srcLine: sLine, srcAge: F.age, srcLimit: F.limit, est, gap, keyCrossed, lowLimit, sig, conf,
    onlyBook: book ? edgeOnlyBook(g, mkt, side, line, odds, book) : false,
    age: book ? edgeAgeOf(edgeSrcOf(g, mkt)[book]) : null,
  };
}

function edgeScoreGame(g) {
  const out = [];
  if (!g || !isPre(g) || g.state === 'off') return out;
  // The price has to be one you can actually take. Pinnacle, DraftKings and FanDuel don't book Nevada
  // bets, so they stay what lib/books.js calls them — reference. They set the fair number; they never
  // appear as the play.
  const books = visibleBooks().filter((b) => b.vegas).map((b) => b.key);
  for (const mkt of EDGE_MKTS) {
    const F = edgeFair(g, mkt);
    if (!F) continue;
    for (const side of mkt === 't' ? ['over', 'under'] : ['home', 'away']) {
      for (const k of books) {
        if (k === F.book) continue;
        const L = edgeSrcOf(g, mkt)[k];
        if (!L || isOld(L)) continue;
        const px = sideOf(L, mkt, side);
        if (!px || px.odds == null || Math.abs(px.odds) < 100) continue;
        if (mkt === 'ml' && px.odds > EDGE_ML_LONG) continue;
        const e = edgePrice(g, mkt, side, mkt === 'ml' ? null : px.line, px.odds, k);
        if (e && e.ev >= EDGE_MIN && e.ev <= EDGE_MAX) out.push(e);
      }
    }
  }
  return out;
}

// Memo: games are replaced on every update, so key on the object and on everything else the score reads.
const edgeMemo = new WeakMap();
const edgeVer = () => `${S.lastMsg}|${[...S.hidden].sort().join(',')}|${S.keys ? 1 : 0}|${S.books.length}|${Math.floor(serverNow() / 60e3)}`;
const edgeShowWeak = () => !!store.get('edgeWeak', false);
function edgesFor(g, all = false) {
  if (!g) return [];
  const v = edgeVer();
  let m = edgeMemo.get(g);
  if (!m || m.v !== v) { m = { v, list: edgeScoreGame(g) }; edgeMemo.set(g, m); }
  const min = kellyMinEdge();
  return m.list.filter((e) => e.ev >= min && (all || edgeShowWeak() || e.conf !== 'weak'));
}
// Rows for the list: the same price at several books is one row. Sorted by kickoff, then game, never by size.
let edgeLeftOut = 0;
function edgeRows(all = false) {
  const groups = new Map();
  for (const e of allGames().filter(isPre).flatMap((g) => edgesFor(g, all))) {
    const k = `${e.gid}|${e.mkt}|${e.side}|${e.line}|${e.odds}`;
    const r = groups.get(k);
    if (!r) groups.set(k, { ...e, books: [e.book] });
    else { r.books.push(e.book); if (e.onlyBook === false) r.onlyBook = false; r.onlyBook = r.onlyBook && r.books.length === 1; }
  }
  // Both sides of the same number showing a gap (Over 45.5 at one book, Under 45.5 at another) is the books disagreeing
  // with each other, not a lean: each side alone is close to a coin flip. Mark both rows so they say so.
  const num = (e) => (e.mkt === 'ml' ? 'ml' : e.mkt === 't' ? e.line : e.side === 'home' ? e.line : -e.line);
  const OTHER = { home: 'away', away: 'home', over: 'under', under: 'over' };
  const bySide = new Map();
  for (const r of groups.values()) { const k = `${r.gid}|${r.mkt}|${num(r)}|${r.side}`; const b = bySide.get(k); if (!b || r.ev > b.ev) bySide.set(k, r); }
  for (const r of groups.values()) {
    const o = bySide.get(`${r.gid}|${r.mkt}|${num(r)}|${OTHER[r.side]}`);
    r.twoWay = o ? { pick: edgePick(o), odds: o.odds, ev: o.ev, books: o.books, both: 1 / (1 / dec(r.odds) + 1 / dec(o.odds)) - 1 } : null;
  }
  // A pair is the books disagreeing, not an edge on either side: both sides are left out (counted for the sheet).
  const rowsAll = [...groups.values()];
  edgeLeftOut = new Set(rowsAll.filter((r) => r.twoWay).map((r) => `${r.gid}|${r.mkt}`)).size;
  const rank = { solid: 0, thin: 1, weak: 2 };
  return rowsAll.filter((r) => !r.twoWay).sort((a, b) => Date.parse(a.g.start) - Date.parse(b.g.start) || a.gid.localeCompare(b.gid) || rank[a.conf] - rank[b.conf]);
}
const edgeAll = () => edgeRows();

// ------------------------------------------------------------ words
const EDGE_CONF = { solid: 'Solid', thin: 'Thin', weak: 'Weak read' };
const edgePctTxt = (e) => `${e.est ? '≈ ' : ''}+${Math.max(1, Math.round(e.ev * 100))}%`;
function edgePick(e) {
  const g = e.g;
  if (e.mkt === 't') return `${e.side === 'over' ? 'Over' : 'Under'} ${fmtTot(e.line)}`;
  const t = g[e.side].abbr;
  if (e.mkt === 'ml') return `${t} ML`;
  if (e.mkt === 'h1s') return `${t} 1H ${fmtPts(e.line)}`;
  return `${t} ${fmtPts(e.line)}`;
}
const edgeLineTxt = (e, v) => (e.mkt === 't' ? fmtTot(v) : fmtPts(v));
const edgeWhen = (g) => (g.tbd ? 'Time TBA' : `${dayLabel(g.start)} ${timeLabel(g.start)}`);
function edgeReadTxt(e) {
  const src = bookName(e.src);
  if (!e.est) return `${src}, no cut: ${fmtOdds(e.fairAm)}`;
  return `${edgeModeled() ? 'Model' : 'Rough model'}: about ${fmtOdds(e.fairAm)} here, from ${src} at ${edgeLineTxt(e, e.srcLine)}`;
}
// What could make this reading wrong, in plain words. At most three, most important first.
function edgeCaveats(e) {
  const c = [];
  if (e.twoWay) c.push(`Other side too: ${e.twoWay.pick} ${fmtOdds(e.twoWay.odds)} at ${e.twoWay.books.map(bookName).join(', ')}, books disagree, a coin flip alone`);
  if (e.evMkt != null && e.evMkt < 0) c.push('Other books disagree');
  if (e.mktN < 2) c.push('Few books to compare');
  if (e.onlyBook) c.push('Only book at this price');
  if (e.keyCrossed) c.push(`Across ${e.keyCrossed}`); else if (e.est) c.push(`Across ${trim(e.gap)} pt${e.gap === 1 ? '' : 's'}`);
  const age = e.age != null ? Math.round(e.age / 60e3) : null;
  if (age != null && age >= 5) c.push(`Price ${age} min old`);
  if (e.lowLimit) c.push('Low Pinnacle limit');
  if ((e.g.moves || []).some((m) => (m.mkt === e.mkt || (e.mkt === 'h1s' && m.mkt === 's')) && serverNow() - m.t < 3600e3)) c.push('Line moved in the last hour');
  if (e.mkt === 'h1s') c.push('First half, thinner market');
  if (e.mkt === 'ml' && e.odds >= 200) c.push('Long moneyline');
  return c.slice(0, 3);
}
function edgeLabel(e) {
  const pct = Math.max(1, Math.round(e.ev * 100));
  return `${e.books.map(bookFull).join(', ')}: ${edgePick(e)} at ${fmtOdds(e.odds)}. ${e.est ? 'About' : ''} ${pct} percent above the ${e.est ? 'estimated ' : ''}sharp price. ${EDGE_CONF[e.conf]}. ${edgeCaveats(e).join('. ')}. ${e.g.away.short} at ${e.g.home.short}, ${edgeWhen(e.g)}. Opens game details.`.replace(MINUS, 'minus ');
}
function edgeRow(e) {
  const g = e.g;
  const captured = recordDisplayedSignal(g, e);
  if (captured !== 'RECORDED') return `<div class="edge-row"><span class="edge-s">${esc(signalEvidenceMessage(captured))}</span></div>`;
  const t = e.mkt === 't' ? g.home : g[e.side];
  const cav = edgeCaveats(e);
  return `<button type="button" class="edge-row c-${e.conf}" data-open="${esc(e.gid)}" aria-label="${esc(edgeLabel(e))}">
    ${logo(t, 'logo edge-logo')}
    <span class="edge-mid">
      <span class="edge-t"><b>${esc(edgePick(e))}</b> <span class="num">${esc(fmtOdds(e.odds))}</span> <span class="edge-bk">· ${esc(e.books.map(bookName).join(', '))}</span></span>
      <span class="edge-s">${esc(edgeReadTxt(e))}</span>
      ${cav.length ? `<span class="edge-c">${esc(cav.join(' · '))}</span>` : ''}
      <span class="edge-s">${esc(edgeWhen(g))} · ${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</span>
    </span>
    <span class="edge-v"><span class="edge-p num">${esc(edgePctTxt(e))}</span><span class="edge-k">${esc(EDGE_CONF[e.conf])}</span></span>
  </button>`;
}

// ------------------------------------------------------------ Live tab: one quiet entry, no picks
const EDGE_EXPLAIN = 'An estimate of how each price compares with the sharp price after removing the bookmaker’s cut. Sharp prices are close, not exact, and small gaps are often noise.';
function edgeLive() {
  const view = $('#view-live');
  if (!view) return;
  let sec = $('#edgeTop');
  if (!sec) {
    sec = document.createElement('section');
    sec.id = 'edgeTop';
    sec.className = 'edge-top';
    sec.setAttribute('aria-label', 'Edge Finder');
    const after = $('#liveSec') || $('#hero');
    if (after?.parentNode) after.parentNode.insertBefore(sec, after.nextSibling); else view.appendChild(sec);
  }
  edgeDeepLink();
  const rows = edgeRows();
  const solid = rows.filter((e) => e.conf === 'solid').length;
  const sub = rows.length ? `${plural(rows.length, 'price')} differ from the sharp price${solid ? ` · ${solid} solid` : ''} · estimates` : 'Nothing notable against the sharp price right now';
  const html = `<button type="button" class="edge-entry" data-edge-all aria-label="Open Edge Finder. ${esc(sub)}"><span><b>Edge Finder</b><span>${esc(sub)}</span></span>${ICON.chev}</button>`;
  if (sec.dataset.html !== html) { sec.innerHTML = html; sec.dataset.html = html; }
}

// ------------------------------------------------------------ the list (sheet)
const EDGE_CHIPS = [['all', 'All'], ['s', 'Spread'], ['t', 'Total'], ['ml', 'Money']];
let edgeMkt = 'all', edgeLastPaint = 0, edgeTimer = 0, edgeLastHTML = '';
const edgeInChip = (e, f) => f === 'all' || (f === 's' ? e.mkt === 's' || e.mkt === 'h1s' : e.mkt === f);
function edgeSheetHTML() {
  const rows = edgeRows();
  const list = rows.filter((e) => edgeInChip(e, edgeMkt));
  const weakN = edgeShowWeak() ? 0 : edgeRows(true).filter((e) => e.conf === 'weak').length;
  const chips = EDGE_CHIPS.map(([k, l]) => `<button type="button" class="chip" data-edge-mkt="${k}" aria-pressed="${edgeMkt === k}">${esc(l)}<small class="num">${rows.filter((e) => edgeInChip(e, k)).length}</small></button>`).join('');
  const min = kellyCfg().minEdge;
  return `<h2 id="dlgTitle">Edge Finder</h2>
    <p class="lede">${esc(EDGE_EXPLAIN)}</p>
    <p class="edge-sizing">Pre-game prices, by kickoff. Showing gaps of +${min}% or more · <button type="button" class="edge-sizing-btn" data-kelly-settings>Change</button></p>
    ${edgeLeftOut ? `<p class="note">${edgeLeftOut} ${edgeLeftOut === 1 ? 'market is' : 'markets are'} left out: both sides beat the sharp price at different books. That is the books disagreeing (usually one stale price), not an edge.</p>` : ''}
    <div class="chips edge-chips" role="group" aria-label="Market">${chips}</div>
    ${list.length ? `<div class="card edge-list">${list.map(edgeRow).join('')}</div>`
      : `<p class="edge-none">${rows.length ? `Nothing +${min}% or more from the sharp price in this market.` : `No prices are +${min}% or more from the sharp price right now. That’s normal most of the time.`}</p>`}
    <div class="edge-opts">
      <button type="button" class="chip" data-edge-weak aria-pressed="${edgeShowWeak()}">${edgeShowWeak() ? 'Showing weak reads' : `Show weak reads${weakN ? ` (${weakN})` : ''}`}</button>
      <button type="button" class="chip" data-edge-marks aria-pressed="${!!store.get('edgeMarks', false)}">Mark on the board</button>
    </div>
    <p class="note"><b>How this works.</b> We take Pinnacle’s price (else Circa’s), remove the cut, and use it only if it was listed in the last 10 minutes; otherwise there’s no comparison. When a book hangs a different number, a model converts between numbers using how often games have landed on 3, 7, 10 and 14; those rows show “≈” and are less reliable. <b>Solid</b> means the gap is well beyond its uncertainty and the other books agree; <b>Thin</b> means it might be real; <b>Weak read</b> is probably noise. None of this predicts a result, and prices change often.</p>`;
}
function edgePaintSheet() {
  if (S.sheet?.kind !== 'edges') return;
  edgeLastPaint = Date.now();
  const html = edgeSheetHTML();
  if (html === edgeLastHTML && $('#dlgBody .edge-chips')) return;
  edgeLastHTML = html;
  const box = $('#dlgIn'), top = box ? box.scrollTop : 0;
  const focused = document.activeElement?.closest?.('#dlgBody [data-edge-mkt], #dlgBody [data-open]');
  const fKey = focused ? (focused.dataset.edgeMkt ? `[data-edge-mkt="${focused.dataset.edgeMkt}"]` : null) : null;
  $('#dlgBody').innerHTML = html;
  if (box) box.scrollTop = top;
  if (fKey) $(`#dlgBody ${fKey}`)?.focus({ preventScroll: true });
}
function edgeOpen() {
  S.sheet = { kind: 'edges' };
  edgeLastHTML = edgeSheetHTML();
  $('#dlgBody').innerHTML = edgeLastHTML;
  showSheet('edges', true);
  const box = $('#dlgIn');
  if (box) box.scrollTop = 0;
  edgeLastPaint = Date.now();
}
// Called by refreshSheet() on every live update while this sheet is open; repaints at most every 1.5 s.
function edgeRefresh() {
  if (S.sheet?.kind !== 'edges') return;
  const wait = 1500 - (Date.now() - edgeLastPaint);
  if (wait > 0) {
    if (!edgeTimer) edgeTimer = setTimeout(() => { edgeTimer = 0; edgeRefresh(); }, wait);
    return;
  }
  edgePaintSheet();
}

// Deep link: #edges opens the list once the week has loaded.
let edgeWantLink = location.hash === '#edges';
window.addEventListener('hashchange', () => { if (location.hash === '#edges') { edgeWantLink = true; edgeDeepLink(); } });
function edgeDeepLink() {
  if (!edgeWantLink || !S.books.length || !allGames().length) return;
  edgeWantLink = false;
  setTimeout(edgeOpen, 0);
}
$('#dlg').addEventListener('close', () => { if (location.hash === '#edges') history.replaceState(null, '', `#${S.tab}`); });

// ------------------------------------------------------------ board: optional quiet marks, and the filter
function edgeBadge(g, mkt, side, book) {
  if (!store.get('edgeMarks', false) || !g || !isPre(g) || book === 'cons' || book === 'open') return '';
  const e = edgesFor(g).find((x) => x.mkt === mkt && x.side === side && x.book === book);
  if (e && recordDisplayedSignal(g, e) !== 'RECORDED') return '';
  return e ? '<span class="edge-b" aria-hidden="true"></span>' : '';
}
function edgeGame(g) { return isPre(g) && edgesFor(g).length > 0; }

// ------------------------------------------------------------ clicks (data-edge-* only; rows open the game via data-open)
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-edge-all], [data-edge-mkt], [data-edge-weak], [data-edge-marks]');
  if (!t) return;
  const d = t.dataset;
  if (d.edgeAll !== undefined) { ev.preventDefault(); edgeOpen(); return; }
  if (d.edgeMkt) { edgeMkt = d.edgeMkt; edgePaintSheet(); return; }
  if (d.edgeWeak !== undefined) { store.set('edgeWeak', !edgeShowWeak()); edgePaintSheet(); invalidate(); return; }
  if (d.edgeMarks !== undefined) { store.set('edgeMarks', !store.get('edgeMarks', false)); edgePaintSheet(); invalidate(); }
});

;
/* js/sweat.js */
'use strict';
/* Pick Six — Sweat mode: one calm, full-screen sheet for the bets that are live right now.
   Every number updates in place, play by play. Chances are estimates (see coverChance in core.js).
   The hedge calculator only shows numbers; it never places or logs anything. */

// ------------------------------------------------------------ state (memory only, except the watch list)
const SWEAT_HIST = new Map();      // history key -> [[time, chance]] for the momentum sparkline
const SWEAT_HIST_MAX = 400;
const SWEAT_DRIVES = new Map();    // gid -> { poss, yl } where the current drive started
const SWEAT_POSS = new Map();      // gid -> last known team with the ball (ignores the gaps between plays)
const SWEAT_SEEDED = new Map();    // gid -> when we last asked the game endpoint for the current drive
const SWEAT_HEDGE = new Set();     // leg keys with the hedge calculator open
const SWEAT_UI = { pick: false, last: 0, timer: 0, waiting: 0 };
const sweatWatch = new Set(store.get('sweatWatch', []));
const sweatOpp = { home: 'away', away: 'home', over: 'under', under: 'over' };
const sweatR2 = (n) => Math.round(n * 100) / 100;
const sweatCalm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------ which bets and games
const sweatLiveBets = () => S.bets.filter((b) => b.status === 'open' && b.legs.some((l) => l.state === 'open' && isLive(gameById(l.gid))));
const sweatWatched = () => [...sweatWatch].map(gameById).filter((g) => g && isLive(g));
const sweatLegKey = (l) => `L:${l.gid}|${l.mkt}|${l.side}|${l.line ?? ''}|${l.team ?? ''}`;

// Estimated chance a leg cashes. Live: coverChance. Before kickoff: the same model from the market number.
function sweatChance(g, l) {
  if (l.state && l.state !== 'open') return l.state === 'lost' ? 0 : 1; // pushes and voids drop out of a parlay
  if (!g) return null;
  const now = legNow(g, l);
  if (isFinal(g)) return now == null ? null : now < 0 ? 0 : 1;
  if (isLive(g)) {
    const p = coverChance(g, l);
    if (p != null) return p;
    if (l.mkt?.startsWith('h1') && (g.half || g.period >= 3) && now != null) return now < 0 ? 0 : 1;
    return null;
  }
  if (isPre(g)) {
    const m = g.mkt || closeOf(g);
    if ((l.mkt === 's' || l.mkt === 'ml') && m?.s != null) {
      const need = l.mkt === 'ml' ? 0 : -(l.side === 'home' ? l.line : -l.line);
      const p = 1 - ncdf((need - -m.s) / (l.mkt === 'ml' ? WIN_SIGMA : SIGMA));   // ml = win chance (calibrated), s = cover chance
      return clamp(l.side === 'away' ? 1 - p : p, 0.005, 0.995);
    }
    if (l.mkt === 't' && m?.t != null) {
      const p = 1 - ncdf((l.line - m.t) / 13);
      return clamp(l.side === 'over' ? p : 1 - p, 0.005, 0.995);
    }
  }
  return null;
}
function sweatTicket(b) {
  let p = 1;
  for (const l of b.legs) {
    const c = sweatChance(gameById(l.gid), l);
    if (c == null) return null;
    p *= c;
  }
  return p;
}
// Most urgent first: closest to flipping, then least time left.
function sweatUrgency(b) {
  let pts = Infinity, left = 1;
  for (const l of b.legs) {
    const g = gameById(l.gid);
    if (l.state !== 'open' || !isLive(g)) continue;
    const n = Math.abs(legNow(g, l) ?? 99);
    if (n < pts || (n === pts && remaining(g) < left)) { pts = n; left = remaining(g); }
  }
  return [pts, left];
}
const sweatByUrgency = (a, b) => a.u[0] - b.u[0] || a.u[1] - b.u[1];

// The closing-line view of a game with no bet on it: the favorite's spread and the over.
function sweatWatchLegs(g) {
  const c = closeOf(g);
  const out = {};
  if (c?.s != null) {
    const fav = c.s < 0 ? 'home' : c.s > 0 ? 'away' : 'home';
    const line = lineFor(g, fav, c);
    out.s = { gid: g.id, mkt: 's', side: fav, line, label: `${g[fav].abbr} ${fmtPts(line)}`, state: 'open' };
  }
  if (c?.t != null) out.t = { gid: g.id, mkt: 't', side: 'over', line: c.t, label: `Over ${fmtTot(c.t)}`, state: 'open' };
  return out;
}

// ------------------------------------------------------------ momentum history
function sweatRecord(key, p) {
  if (p == null || Number.isNaN(p)) return;
  const t = Date.now();
  let a = SWEAT_HIST.get(key);
  if (!a) SWEAT_HIST.set(key, (a = []));
  const last = a.at(-1);
  if (last && Math.abs(last[1] - p) < 0.0005) return; // flat: the line to "now" carries it
  if (last && t - last[0] < 1500 && a.length > 1) { last[0] = t; last[1] = p; return; }
  a.push([t, p]);
  if (a.length > SWEAT_HIST_MAX) a.splice(0, a.length - SWEAT_HIST_MAX);
}
function sweatSample(g) {
  if (!g || !isLive(g)) return;
  for (const b of S.bets) {
    if (b.status !== 'open' || !b.legs.some((l) => l.gid === g.id)) continue;
    for (const l of b.legs) if (l.gid === g.id && l.state === 'open') sweatRecord(sweatLegKey(l), sweatChance(g, l));
    if (b.legs.length > 1) sweatRecord(`T:${b.id}`, sweatTicket(b));
  }
  if (sweatWatch.has(g.id)) {
    const w = sweatWatchLegs(g);
    if (w.s) sweatRecord(`W:${g.id}:s`, sweatChance(g, w.s));
    if (w.t) sweatRecord(`W:${g.id}:t`, sweatChance(g, w.t));
  }
}
function sweatSampleAll() {
  const ids = new Set([...S.bets.filter((b) => b.status === 'open').flatMap((b) => b.legs.map((l) => l.gid)), ...sweatWatch]);
  for (const id of ids) sweatSample(gameById(id));
}

// ------------------------------------------------------------ the current drive
// Tracked locally from possession changes; seeded once from the game endpoint (a read-only GET).
function sweatNoteDrive(prev, g) {
  if (!g.poss || g.sit?.yl == null) return;
  const was = SWEAT_POSS.get(g.id) ?? prev?.poss ?? null;
  SWEAT_POSS.set(g.id, g.poss);
  if (was && was !== g.poss) SWEAT_DRIVES.set(g.id, { poss: g.poss, yl: g.sit.yl });
}
function sweatSpotYl(g, txt) {
  const m = /^\s*([A-Za-z&.'-]+)?\s*(\d{1,2})\s*$/.exec(txt || '');
  if (!m) return null;
  const n = Number(m[2]);
  if (n === 0) return null; // ESPN writes touchbacks as "XXX 0"; better no shading than wrong shading
  if (!m[1] || n === 50) return 50;
  if (m[1].toUpperCase() === String(g.home.abbr).toUpperCase()) return n;
  if (m[1].toUpperCase() === String(g.away.abbr).toUpperCase()) return 100 - n;
  return null;
}
async function sweatSeedDrive(gid) {
  const g0 = gameById(gid);
  if (!g0 || !isLive(g0) || SWEAT_DRIVES.has(gid) || Date.now() - (SWEAT_SEEDED.get(gid) || 0) < 120e3) return;
  SWEAT_SEEDED.set(gid, Date.now());
  try {
    const d = await api(`/api/game/${gid}`);
    const g = gameById(gid);
    const cur = d.summary?.drives?.at(-1);
    if (!g?.poss || !cur || cur.result || SWEAT_DRIVES.has(gid) || cur.team !== String(g[g.poss].id)) return;
    const yl = sweatSpotYl(g, cur.start);
    if (yl != null) { SWEAT_DRIVES.set(gid, { poss: g.poss, yl }); SWEAT_POSS.set(gid, g.poss); sweatPaint(true); }
  } catch { /* the field still shows the ball without the drive */ }
}
function sweatField(g) {
  let svg = fieldSVG(g);
  const d = SWEAT_DRIVES.get(g.id), yl = g.sit?.yl;
  if (d && d.poss === g.poss && yl != null && d.yl !== yl) {
    const a = 10 + clamp(Math.min(d.yl, yl), 0, 100), w = Math.abs(clamp(yl, 0, 100) - clamp(d.yl, 0, 100));
    svg = svg.replace('<line class="los"', `<rect class="drive" x="${a}" y="1" width="${w}" height="14" rx="1"/><line class="los"`);
  }
  return svg;
}

// ------------------------------------------------------------ small pieces
function sweatStand(l, now, g) {
  if (now == null) return { cls: 'push', text: '—' };
  const n = trim(Math.abs(now));
  const need = trim(-now + (Number.isInteger(l.line ?? 0) ? 1 : 0.5));
  if (l.mkt === 'ml') return now > 0 ? { cls: 'win', text: `Leading by ${n}` } : now < 0 ? { cls: 'lose', text: `Trailing by ${n}` } : { cls: 'push', text: 'Tied' };
  if (now === 0) return { cls: 'push', text: 'On the number · push' };
  if (l.side === 'under') return now > 0 ? { cls: 'win', text: `Under by ${n}` } : { cls: 'lose', text: `Over by ${n}` };
  if (l.side === 'over') return now > 0 ? { cls: 'win', text: `Over by ${n}` } : { cls: 'lose', text: `Needs ${need} more` };
  return now > 0 ? { cls: 'win', text: `Covering by ${n}` } : { cls: 'lose', text: `Needs ${need} more` };
}
function sweatLiveNote(g, l) {
  const L = g.live?.cons || g.live?.dk;
  if (!L) return 'No live line';
  if ((l.mkt === 's' || l.mkt === 'ml') && L.s != null) return `Live ${L.s === 0 ? 'PK' : `${g[L.s < 0 ? 'home' : 'away'].abbr} ${fmtPts(-Math.abs(L.s))}`}`;
  if (l.mkt === 't' && L.t != null) return `Live total ${fmtTot(L.t)}`;
  return '';
}
function sweatScore(g) {
  const tm = (side) => {
    const t = g[side], o = g[sweatOpp[side]];
    return `<span class="sw-tm${(t.score ?? 0) < (o.score ?? 0) ? ' trail' : ''}">${logo(t)}<b>${esc(t.abbr)}</b><b class="num">${t.score ?? 0}</b>${g.poss === side ? '<span class="poss-dot" title="Has the ball"></span>' : ''}</span>`;
  };
  return `${tm('away')}${tm('home')}<span class="sw-clk"><span class="dot pulse"></span>${esc(clockLabel(g))}</span>`;
}
function sweatSpark(key, win) {
  const pts = SWEAT_HIST.get(key) || [];
  if (!pts.length) return '';
  const W = 120, H = 40;
  const t0 = pts[0][0], t1 = Math.max(Date.now(), t0 + 60e3);
  const X = (t) => (1 + ((t - t0) / (t1 - t0)) * (W - 5)).toFixed(1);
  const Y = (p) => (3 + (1 - p) * (H - 6)).toFixed(1);
  const last = pts.at(-1);
  const d = `M${pts.map((p) => `${X(p[0])},${Y(p[1])}`).join(' L')} L${X(t1)},${Y(last[1])}`;
  const since = timeLabel(new Date(t0).toISOString());
  return `<svg class="sw-spark${win ? ' win' : ''}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Chance to cash since ${esc(since)}: ${fmtPct(pts[0][1])} to ${fmtPct(last[1])}"><line class="g" x1="0" x2="${W}" y1="${Y(0.5)}" y2="${Y(0.5)}"/><path d="${d}"/><circle cx="${X(t1)}" cy="${Y(last[1])}" r="2.5"/></svg><span class="sw-lab">since ${esc(since)}</span>`;
}
function sweatBig(p, key, win, label) {
  return `<div class="sw-big" data-sw-part="big-${key}"><div><div class="sw-pct num${win ? ' win' : ''}">${p == null ? '—' : `${Math.round(p * 100)}%`}</div><div class="sw-lab">${esc(label)}</div></div><div class="sw-mo">${sweatSpark(key, win)}</div></div>
    <div class="sw-meter" data-sw-part="meter-${key}" data-sw-w="${p == null ? 0 : (p * 100).toFixed(1)}" role="img" aria-label="${p == null ? 'No estimate' : `Estimated ${fmtPct(p)} chance`}"><i class="${win ? 'win' : ''}" style="width:${p == null ? 0 : (p * 100).toFixed(1)}%"></i></div>`;
}

// ------------------------------------------------------------ hedge (numbers only)
function sweatQuote(g, l) {
  if (!['s', 't', 'ml'].includes(l.mkt)) return null;
  const opp = sweatOpp[l.side];
  for (const k of ['cons', 'dk']) {
    const q = sideOf(g.live?.[k], l.mkt, opp);
    if (q && q.odds != null && Math.abs(q.odds) >= 100 && (l.mkt === 'ml' || q.line != null)) return { ...q, book: k, opp };
  }
  return null;
}
function sweatPayout(b) {
  // Same as the server's grading: pushed or voided legs drop out and the rest pay at their own prices.
  const dropped = b.legs.some((l) => l.state === 'push' || l.state === 'void');
  const d = b.legs.length === 1 || !dropped ? dec(b.odds) : b.legs.filter((l) => l.state !== 'push' && l.state !== 'void').reduce((p, l) => p * dec(l.odds), 1);
  return b.stake * (d - 1);
}
function sweatHedge(b, g, l, key) {
  const q = sweatQuote(g, l);
  if (!q) return `<p class="sw-s">There's no live price on the other side of this bet right now, so there's nothing to hedge against yet.</p>`;
  const pay = sweatPayout(b), hs = b.stake;
  // Bet h on the other side so both outcomes net the same: pay - h = h*(dec-1) - hs  =>  h = (pay + hs) / dec
  const h = (pay + hs) / dec(q.odds);
  const lock = pay - h;
  const side = l.mkt === 't' ? `${q.opp === 'under' ? 'Under' : 'Over'} ${fmtTot(q.line)}` : l.mkt === 'ml' ? `${g[q.opp].abbr} to win` : `${g[q.opp].abbr} ${fmtPts(q.line)}`;
  const mine = l.mkt === 't' ? fmtTot(l.line) : fmtPts(-l.line);
  const differs = l.mkt !== 'ml' && q.line !== (l.mkt === 't' ? l.line : -l.line);
  return `<div class="sw-hq"><div><div class="sw-lab">Bet on ${esc(side)} ${esc(fmtOdds(q.odds))}</div><div class="sw-hv num">${fmtMoney(sweatR2(h))}</div></div><div><div class="sw-lab">${lock >= 0 ? 'Locks in, either way' : 'Caps the loss at'}</div><div class="sw-hv num">${fmtMoney(sweatR2(lock), true)}</div></div></div>
    <p class="sw-s">Unhedged it's ${fmtMoney(sweatR2(pay), true)} or ${fmtMoney(-hs)}. Live ${esc(bookName(q.book))} price.${differs ? ` The live number (${esc(mine)} for you) has moved from yours, so a final score between them can win or lose both.` : ''} For reference only; nothing is placed or logged.</p>`;
}

// ------------------------------------------------------------ cards
// One live leg in full: score, estimated chance, where it stands, the field, momentum and the hedge.
function sweatLegBlock(key, g, l, { pick = false, hedgeBet = null, neutral = false, hist = sweatLegKey(l), label = 'est. chance to cash', stop = '' } = {}) {
  const now = legNow(g, l);
  const p = sweatChance(g, l);
  const st = sweatStand(l, now, g);
  const win = !neutral && now > 0;
  const hOpen = SWEAT_HEDGE.has(key);
  const sit = g.half ? '<b>Halftime</b>' : `${g.sit?.text ? `<b>${esc(g.sit.text)}</b>` : ''}${g.sit?.rz ? ' <b class="sw-rz">Red zone</b>' : ''}${g.last ? ` ${esc(g.last.slice(0, 140))}` : ''}`;
  return `<div class="sw-leg" data-sw-leg="${key}">
    ${pick ? `<div class="sw-pick"><b>${esc(l.label)}</b><span class="sw-s num">${esc(fmtOdds(l.odds))}</span></div>` : ''}
    <div class="sw-score" data-sw-part="score-${key}">${sweatScore(g)}</div>
    ${sweatBig(p, hist, win, label)}
    <div class="sw-st" data-sw-part="st-${key}"><span class="cov ${neutral ? (st.cls === 'push' ? 'push' : 'lose') : st.cls}">${esc(st.text)}</span><span class="sw-s">${esc(sweatLiveNote(g, l))}</span></div>
    <div class="sw-fld" data-sw-part="fld-${key}">${g.half ? '' : sweatField(g)}<div class="sw-situ">${sit}</div></div>
    <div class="sw-acts" data-sw-part="acts-${key}">${hedgeBet ? `<button type="button" class="sw-btn" data-sweat-hedge="${key}" aria-expanded="${hOpen}" aria-controls="swh-${key}">Hedge</button>` : ''}${stop}<button type="button" class="sw-btn" data-open="${g.id}">Open game ${ICON.chev}</button></div>
    ${hedgeBet ? `<div class="sw-hedge" id="swh-${key}" data-sw-part="hedge-${key}"${hOpen ? '' : ' hidden'}>${hOpen ? sweatHedge(hedgeBet, g, l, key) : ''}</div>` : ''}
  </div>`;
}
function sweatHead(title, odds, sub, extra = '') {
  return `<div class="sw-hd"><div style="min-width:0"><div class="sw-ttl"><b>${esc(title)}</b>${odds ? ` <span class="num">${esc(odds)}</span>` : ''}</div><div class="sw-s">${esc(sub)}</div></div>${extra}</div>`;
}
function sweatBetCard(b) {
  const gids = [...new Set(b.legs.map((l) => l.gid))];
  const sub = [`${fmtMoney(b.stake)} to win ${fmtMoney(sweatR2(sweatPayout(b)))}`, b.book].filter(Boolean).join(' · ');
  const open = b.legs.filter((l) => l.state === 'open');
  if (b.legs.length === 1) {
    const l = b.legs[0], g = gameById(l.gid);
    return `<article class="card sw-card" data-sw-key="B:${b.id}" data-sw-gids=" ${gids.join(' ')} ">
      ${sweatHead(l.label, fmtOdds(b.odds), sub)}
      ${sweatLegBlock(`${b.id}-0`, g, l, { hedgeBet: b })}
    </article>`;
  }
  const p = sweatTicket(b);
  const liveLegs = b.legs.map((l, i) => ({ l, i, g: gameById(l.gid) })).filter((x) => x.l.state === 'open' && isLive(x.g));
  const allCovering = !b.legs.some((l) => l.state === 'lost') && liveLegs.every((x) => legNow(x.g, x.l) > 0);
  const rows = b.legs.map((l, i) => {
    const g = gameById(l.gid);
    let cls = 'push', txt = '';
    if (l.state !== 'open') { cls = l.state === 'won' ? 'win' : l.state === 'lost' ? 'lose' : 'push'; txt = { won: 'Won', lost: 'Lost', push: 'Push', void: 'Void' }[l.state] || l.state; }
    else if (g && isLive(g)) { const s = sweatStand(l, legNow(g, l), g); cls = s.cls; txt = s.text; }
    else if (g && isPre(g)) txt = `${dayLabel(g.start)} ${timeLabel(g.start)}`;
    else if (g && isFinal(g)) txt = 'Grading';
    return `<div class="sw-lrow" data-sw-part="lrow-${b.id}-${i}"><span class="sw-lname"><b>${esc(l.label)}</b><span class="sw-s">${esc(l.matchup || '')}</span></span><span class="cov ${cls}">${esc(txt)}</span></div>`;
  }).join('');
  const hedgeIdx = open.length === 1 && liveLegs.length === 1 ? liveLegs[0].i : -1;
  return `<article class="card sw-card sw-parlay" data-sw-key="B:${b.id}" data-sw-gids=" ${gids.join(' ')} ">
    ${sweatHead(`${b.legs.length}-leg parlay`, fmtOdds(b.odds), sub)}
    ${sweatBig(p, `T:${b.id}`, allCovering, 'est. chance the ticket cashes')}
    <div class="sw-lrows">${rows}</div>
    ${liveLegs.map(({ l, i, g }) => sweatLegBlock(`${b.id}-${i}`, g, l, { pick: true, hedgeBet: i === hedgeIdx ? b : null })).join('')}
  </article>`;
}
function sweatWatchCard(g) {
  const w = sweatWatchLegs(g);
  const c = closeOf(g);
  const stop = `<button type="button" class="sw-btn" data-sweat-watch="${g.id}" aria-pressed="true" aria-label="Stop watching ${esc(g.away.abbr)} at ${esc(g.home.abbr)}">Stop watching</button>`;
  const sub = `Watching, no bet · closing line${c?.s != null ? ` ${w.s.label}` : ''}${c?.t != null ? `, O/U ${fmtTot(c.t)}` : ''}`;
  let tot = '';
  if (w.t) {
    const now = legNow(g, w.t), p = sweatChance(g, w.t);
    const pts = (g.home.score ?? 0) + (g.away.score ?? 0);
    tot = `<div class="sw-tot" data-sw-part="tot-${g.id}"><span>Total <b class="num">${pts}</b> vs ${fmtTot(w.t.line)} · ${esc(now > 0 ? `over by ${trim(now)}` : now === 0 ? 'on the number' : `over needs ${trim(-now + (Number.isInteger(w.t.line) ? 1 : 0.5))} more`)}</span><span>${p == null ? '' : `est. ${fmtPct(p)} over`}</span></div>`;
  }
  const body = w.s
    ? sweatLegBlock(`W${g.id}`, g, w.s, { neutral: true, hist: `W:${g.id}:s`, label: `est. chance ${g[w.s.side].abbr} covers`, stop })
    : `<div class="sw-leg"><div class="sw-score" data-sw-part="score-W${g.id}">${sweatScore(g)}</div><div class="sw-fld" data-sw-part="fld-W${g.id}">${sweatField(g)}</div><div class="sw-acts">${stop}<button type="button" class="sw-btn" data-open="${g.id}">Open game ${ICON.chev}</button></div></div>`;
  return `<article class="card sw-card sw-watch" data-sw-key="W:${g.id}" data-sw-gids=" ${g.id} ">
    ${sweatHead(`${g.away.abbr} @ ${g.home.abbr}`, '', sub)}
    ${body}${tot}
  </article>`;
}

// ------------------------------------------------------------ the sheet
function sweatModel() {
  const bets = sweatLiveBets().map((b) => ({ b, u: sweatUrgency(b) })).sort(sweatByUrgency).map((x) => x.b);
  const watched = sweatWatched().map((g) => {
    const w = sweatWatchLegs(g);
    return { g, u: [Math.abs(w.s ? legNow(g, w.s) : 99), remaining(g)] };
  }).sort(sweatByUrgency).map((x) => x.g);
  return { bets, watched, live: liveGames() };
}
function sweatLede(m) {
  if (!m.bets.length) return m.live.length ? `${plural(m.live.length, 'game')} live · none of your bets in play` : 'Nothing is live right now.';
  const legs = m.bets.flatMap((b) => b.legs.filter((l) => l.state === 'open' && isLive(gameById(l.gid))));
  const cov = legs.filter((l) => legNow(gameById(l.gid), l) > 0).length;
  const risk = m.bets.reduce((s, b) => s + b.stake, 0);
  return `${plural(m.bets.length, 'live bet')} · ${cov} of ${plural(legs.length, 'live leg')} covering · ${fmtMoney(risk)} at risk`;
}
function sweatPicker(m) {
  if (!m.live.length) {
    const next = allGames().filter(isPre).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
    return `<div class="card empty sw-none"><b>No games are live</b>${next ? `Next kickoff: ${esc(next.away.abbr)} @ ${esc(next.home.abbr)}, ${esc(dayLabel(next.start))} ${esc(timeLabel(next.start))}.` : 'Check back on game day.'}</div>`;
  }
  const collapsed = m.bets.length && !SWEAT_UI.pick;
  const head = `<div class="sub-h sw-sub-h"><span class="sw-h">${m.bets.length ? 'Watch a game without a bet' : 'Live now'}</span>${m.bets.length ? `<button type="button" class="sw-more" data-sweat-pick aria-expanded="${!collapsed}">${collapsed ? `Show ${plural(m.live.length, 'game')}` : 'Hide'}</button>` : `<span>${plural(m.live.length, 'game')}</span>`}</div>`;
  if (collapsed) return head;
  const games = [...m.live].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || String(a.id).localeCompare(String(b.id)));
  const row = (g) => {
    const on = sweatWatch.has(g.id);
    const c = closeOf(g), fav = c?.s == null ? null : c.s < 0 ? 'home' : c.s > 0 ? 'away' : null;
    const t = (side) => `<span class="sw-pt${(g[side].score ?? 0) < (g[sweatOpp[side]].score ?? 0) ? ' trail' : ''}">${logo(g[side])}<b>${esc(g[side].abbr)}</b><b class="num">${g[side].score ?? 0}</b></span>`;
    const line = c?.s == null ? '' : fav ? `${g[fav].abbr} ${fmtPts(-Math.abs(c.s))}` : 'PK';
    return `<button type="button" class="sw-prow" data-sweat-watch="${g.id}" aria-pressed="${on}"><span class="sw-pteams">${t('away')}${t('home')}</span><span class="sw-pmeta"><span>${esc(clockLabel(g))}</span><span>${esc(line)}</span></span><span class="sw-ptog">${on ? 'Watching' : 'Watch'}</span></button>`;
  };
  return `${head}<div class="card sw-plist">${games.map(row).join('')}</div>`;
}
function sweatParts(m) {
  const empty = m.bets.length ? '' : `<div class="card empty sw-empty"><b>No live bets right now</b>When a game you have money on kicks off, it lands here with its chance to cash, updating play by play.${m.live.length ? ' Until then, pick a live game below to sweat along.' : ''}</div>`;
  return {
    lede: `<p class="lede" data-sw-part="lede">${esc(sweatLede(m))}</p>`,
    empty: `<div data-sw-part="empty">${empty}</div>`,
    hwatch: `<div data-sw-part="hwatch">${m.watched.length ? `<div class="sub-h sw-sub-h"><span class="sw-h">Watching</span><span>closing lines, no money on it</span></div>` : ''}</div>`,
    picker: `<div class="sw-sec" data-sw-part="picker">${sweatPicker(m)}</div>`,
  };
}
function sweatHTML(m) {
  const p = sweatParts(m);
  return `<div class="sw" id="swRoot">
    <div class="sw-top"><h2 id="dlgTitle"><span class="dot pulse"></span>Sweat mode</h2>${p.lede}</div>
    ${p.empty}
    <div class="sw-list" id="swBets">${m.bets.map(sweatBetCard).join('')}</div>
    ${p.hwatch}
    <div class="sw-list" id="swWatch">${m.watched.map(sweatWatchCard).join('')}</div>
    ${p.picker}
    <p class="sw-note">Chances are estimates from the live market line and the time left, not a promise. The hedge calculator only does the math; nothing is placed or logged.</p>
  </div>`;
}

// ------------------------------------------------------------ painting in place
const sweatFrag = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
function sweatPatchPart(old, nu) {
  if (old.outerHTML === nu.outerHTML) return;
  if (old.dataset.swW !== undefined && nu.dataset.swW !== undefined && old.firstElementChild && nu.firstElementChild) {
    // The meter slides to its new width instead of being redrawn.
    old.firstElementChild.className = nu.firstElementChild.className;
    old.firstElementChild.style.width = nu.firstElementChild.style.width;
    old.dataset.swW = nu.dataset.swW;
    old.setAttribute('aria-label', nu.getAttribute('aria-label') || '');
    return;
  }
  old.replaceWith(nu);
}
function sweatPatchCard(el, html) {
  const nu = sweatFrag(html);
  const oldParts = [...el.querySelectorAll('[data-sw-part]')];
  const newParts = [...nu.querySelectorAll('[data-sw-part]')];
  const names = (a) => a.map((x) => x.dataset.swPart).join(',');
  if (names(oldParts) !== names(newParts)) { if (el.classList.contains('sw-flash')) nu.classList.add('sw-flash'); el.replaceWith(nu); return; }
  const flashing = el.classList.contains('sw-flash');
  if (el.className.replace(' sw-flash', '') !== nu.className) el.className = nu.className + (flashing ? ' sw-flash' : '');
  newParts.forEach((p, i) => sweatPatchPart(oldParts[i], p));
  // Header text (stake, closing line) rarely changes; keep it honest anyway.
  const oh = el.querySelector('.sw-hd'), nh = nu.querySelector('.sw-hd');
  if (oh && nh && oh.outerHTML !== nh.outerHTML) oh.replaceWith(nh);
}
function sweatSync(box, cards) {
  const have = new Map([...box.children].map((c) => [c.dataset.swKey, c]));
  // Re-sort only near the top of the sheet; while you're reading further down, cards stay where they are.
  const same = cards.length === have.size && cards.every((c) => have.has(c.key));
  if (same && ($('#dlgIn')?.scrollTop || 0) > 40) {
    const order = [...have.keys()];
    cards = [...cards].sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key));
  }
  const keep = new Set();
  let prev = null;
  for (const { key, html } of cards) {
    keep.add(key);
    let el = have.get(key);
    if (el) sweatPatchCard(el, html);
    else el = sweatFrag(html);
    el = box.querySelector(`[data-sw-key="${key}"]`) || el;
    const want = prev ? prev.nextElementSibling : box.firstElementChild;
    if (want !== el) box.insertBefore(el, want);
    prev = el;
  }
  for (const [k, c] of have) if (!keep.has(k)) c.remove();
}
function sweatPaint(now = false) {
  if (S.sheet?.kind !== 'sweat') return;
  const root = $('#swRoot');
  const m = sweatModel();
  SWEAT_UI.last = Date.now();
  if (!root || now === 'full') { $('#dlgBody').innerHTML = sweatHTML(m); return; }
  // Put keyboard focus back on the same control after its part is redrawn.
  const a = document.activeElement;
  const focusSel = a && root.contains(a) ? ['sweatWatch', 'sweatHedge', 'sweatPick', 'open'].map((k) => (a.dataset[k] !== undefined ? `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${a.dataset[k]}"]` : null)).find(Boolean) : null;
  const parts = sweatParts(m);
  for (const [name, html] of Object.entries(parts)) {
    const old = root.querySelector(`[data-sw-part="${name}"]`);
    if (old) sweatPatchPart(old, sweatFrag(html));
  }
  sweatSync($('#swBets'), m.bets.map((b) => ({ key: `B:${b.id}`, html: sweatBetCard(b) })));
  sweatSync($('#swWatch'), m.watched.map((g) => ({ key: `W:${g.id}`, html: sweatWatchCard(g) })));
  if (focusSel && document.activeElement !== a) root.querySelector(focusSel)?.focus({ preventScroll: true });
}

// ------------------------------------------------------------ public entry points
function sweatOpen() {
  const inner = $('#dlgIn');
  const already = S.sheet?.kind === 'sweat' && $('#swRoot');
  S.sheet = { kind: 'sweat' };
  sweatSampleAll();
  sweatPaint('full');
  showSheet('sweat');
  if (!already && inner) inner.scrollTop = 0;
  if (location.hash !== '#sweat') history.replaceState(null, '', '#sweat');
  for (const b of sweatLiveBets()) for (const l of b.legs) sweatSeedDrive(l.gid);
  for (const g of sweatWatched()) sweatSeedDrive(g.id);
}
// Called by refreshSheet() on every live update while this sheet is open. About once a second, at most.
function sweatRefresh() {
  if (S.sheet?.kind !== 'sweat') return;
  const wait = 1000 - (Date.now() - SWEAT_UI.last);
  if (wait > 0) {
    if (!SWEAT_UI.timer) SWEAT_UI.timer = setTimeout(() => { SWEAT_UI.timer = 0; sweatRefresh(); }, wait);
    return;
  }
  sweatPaint();
}

// ------------------------------------------------------------ events
document.addEventListener('hl:game', (e) => {
  const { prev, g } = e.detail || {};
  if (!g) return;
  sweatNoteDrive(prev, g);
  sweatSample(g);
  if (S.sheet?.kind !== 'sweat' || !prev || sweatCalm()) return;
  const scored = (prev.home.score ?? 0) !== (g.home.score ?? 0) || (prev.away.score ?? 0) !== (g.away.score ?? 0);
  if (!scored) return;
  for (const c of $$(`[data-sw-gids*=" ${g.id} "]`)) {
    c.classList.remove('sw-flash');
    void c.offsetWidth; // restart the animation
    c.classList.add('sw-flash');
    setTimeout(() => c.classList.remove('sw-flash'), 1700);
  }
});

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-sweat-open], [data-sweat-watch], [data-sweat-hedge], [data-sweat-pick]');
  if (!t) return;
  ev.preventDefault();
  const d = t.dataset;
  if (d.sweatOpen !== undefined) { sweatOpen(); return; }
  if (d.sweatWatch) {
    const id = d.sweatWatch;
    if (sweatWatch.has(id)) sweatWatch.delete(id); else { sweatWatch.add(id); sweatSample(gameById(id)); sweatSeedDrive(id); }
    store.set('sweatWatch', [...sweatWatch]);
    sweatPaint();
    return;
  }
  if (d.sweatHedge) {
    if (SWEAT_HEDGE.has(d.sweatHedge)) SWEAT_HEDGE.delete(d.sweatHedge); else SWEAT_HEDGE.add(d.sweatHedge);
    sweatPaint();
    return;
  }
  if (d.sweatPick !== undefined) { SWEAT_UI.pick = !SWEAT_UI.pick; sweatPaint(); }
});

// Deep link: #sweat opens the sheet once the first snapshot has loaded.
function sweatWhenReady(fn) {
  if (S.weeks.size) { fn(); return; }
  clearInterval(SWEAT_UI.waiting);
  SWEAT_UI.waiting = setInterval(() => { if (S.weeks.size) { clearInterval(SWEAT_UI.waiting); SWEAT_UI.waiting = 0; if (location.hash === '#sweat') fn(); } }, 200);
}
if (location.hash === '#sweat') sweatWhenReady(sweatOpen);
window.addEventListener('hashchange', () => { if (location.hash === '#sweat') sweatWhenReady(sweatOpen); });
// Leaving the sheet takes #sweat off the address so a reload lands on the tab you were on.
$('#dlg').addEventListener('close', () => { if (location.hash === '#sweat') history.replaceState(null, '', `#${S.tab}`); });

;
/* js/tmachine.js */
'use strict';
/* Pick Six — the Line Time Machine: replay one game's line history across every book, like scrubbing a
   video. Drag the scrubber (or press play) and the whole market moves: each book's number at that moment, who
   moved first, steam and key-number crossings, the open, the close, and where your own bets sit.
   Every top-level name here starts with tm / TM_ (all scripts share one global scope). */

const TM_PLAY_MS = 8000;        // a full replay takes about this long
const TM_STEP_MS = 650;         // reduced motion: one change per step, no easing
const TM_KEYS = [3, 7, 10, 14]; // same key numbers lib/lines.js watches
const TM_REFETCH_MS = 60000;
const TM_SVG = {
  play: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3.1v9.8c0 .5.5.8.9.5l7.4-4.9a.6.6 0 0 0 0-1L5.9 2.6c-.4-.3-.9 0-.9.5z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="3" width="3.2" height="10" rx="1"/><rect x="9.3" y="3" width="3.2" height="10" rx="1"/></svg>',
  prev: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8l4.5 4.5"/></svg>',
  next: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg>',
};

let tmS = null;       // the open time machine: { gid, mkt, data, game, M, sc, t, atEnd, playing, drag, pending, focus, … }
let tmTimer = 0;      // periodic refetch
let tmSoon = 0;       // throttled refetch after live data

const tmReduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const tmIso = (t) => new Date(t).toISOString();
const tmWhen = (t) => `${dayLabel(tmIso(t))} ${timeLabel(tmIso(t))}`;
const tmActive = () => !!(tmS && S.sheet?.kind === 'tm' && S.sheet.gid === tmS.gid && $('#dlg')?.open);
const tmSigned = (d) => (d == null ? '—' : d === 0 ? '0' : `${d > 0 ? '+' : MINUS}${trim(Math.abs(d))}`);
const tmArrow = (d) => (!d ? '' : `${d > 0 ? '▲' : '▼'} ${tmSigned(d)}`);
const tmPointAt = (pts, t) => { let v = null; for (const p of pts) { if (p[0] <= t) v = p; else break; } return v; };
const tmLastMove = (mv, t) => { let v = null; for (const m of mv) { if (m.t <= t) v = m; else break; } return v; };

// ------------------------------------------------------------ model
// Lines are plotted from the favorite's side ("points favored by"), like the game sheet's chart: up = the
// favorite got more expensive (or the total went up).
function tmModel(g, H, mkt) {
  if (!g || !H) return null;
  const favHome = (g.mkt?.s ?? g.close?.s ?? H.close?.s ?? -1) <= 0;
  const conv = (v) => (v == null ? null : mkt === 't' ? v : favHome ? -v : v);
  const fav = favHome ? g.home : g.away, dog = favHome ? g.away : g.home;
  const series = [];
  for (const k of ['cons', ...visibleBooks().map((b) => b.key)]) {
    const pts = (H.b?.[k]?.[mkt] || []).filter((p) => p[1] != null).map((p) => [p[0], conv(p[1]), p[2] ?? null]);
    const mv = [];
    for (let i = 1; i < pts.length; i++) if (pts[i][1] !== pts[i - 1][1]) mv.push({ t: pts[i][0], from: pts[i - 1][1], to: pts[i][1] });
    series.push({ key: k, pts, mv, cons: k === 'cons', sharp: !!S.books.find((b) => b.key === k)?.sharp });
  }
  const has = series.filter((s) => s.pts.length);
  const open = H.open?.[mkt] != null ? { t: H.open.at || null, v: conv(H.open[mkt]) } : null;
  const live = (H.l?.[mkt] || []).filter((p) => p[1] != null).map((p) => [p[0], conv(p[1])]);
  const resolution = canonicalResolution(g, mkt, mkt === 't' ? 'over' : 'home');
  const ko = Date.parse(g.actual_start_at || g.start);
  const firstSeen = has.length ? Math.min(...has.map((s) => s.pts[0][0])) : null;
  const lastSeen = has.length ? Math.max(...has.map((s) => s.pts.at(-1)[0])) : null;
  if (firstSeen == null && !open?.t) return null;
  const end = isFinal(g) ? Math.max(ko + 4 * 3600e3, live.at(-1)?.[0] ?? 0, lastSeen ?? 0) : Math.max(serverNow(), lastSeen ?? 0, live.at(-1)?.[0] ?? 0);
  const t0 = open?.t && (firstSeen == null || open.t < firstSeen) ? open.t : firstSeen ?? end - 3600e3;
  const t1 = Math.max(end, t0 + 60e3);
  const tEndPre = isPre(g) ? t1 : Math.min(ko, t1);
  const cons = has.find((s) => s.cons) || null;
  const closeV = resolution?.close?.line_value != null ? conv(resolution.close.line_value) : null;

  const M = { g, H, mkt, favHome, conv, fav, dog, series, has, cons, open, live, ko, t0, t1, tEndPre, firstSeen, closeV };
  // your bets on this game
  M.legs = S.bets.flatMap((b) => b.legs.filter((l) => l.gid === g.id && (l.mkt === 's' || l.mkt === 't') && l.line != null)
    .map((l) => {
      const raw = l.mkt === 't' ? l.line : l.side === 'home' ? l.line : -l.line;
      const placed = Date.parse(l.placed || b.placed) || b.created || null;
      return { bet: b, leg: l, placed, v: l.mkt === mkt ? conv(raw) : null };
    }));
  M.mine = M.legs.filter((x) => x.leg.mkt === mkt);

  const vals = [...has.flatMap((s) => s.pts.map((p) => p[1])), ...(open ? [open.v] : []), ...live.map((p) => p[1]), ...M.mine.filter((x) => x.placed >= t0 && x.placed <= t1).map((x) => x.v)];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  M.lo = Math.floor(lo * 2) / 2 - 0.5;
  M.hi = Math.ceil(hi * 2) / 2 + 0.5;
  M.moves = (H.moves || []).filter((m) => m.mkt === mkt && m.t >= t0 - 60e3).sort((a, b) => a.t - b.t);
  M.events = tmEvents(M);
  const stops = new Set([t0, t1, ...M.events.map((e) => e.t)]);
  for (const s of has) { stops.add(s.pts[0][0]); for (const m of s.mv) stops.add(m.t); }
  for (const p of live) stops.add(p[0]);
  M.stops = [...stops].filter((t) => t >= t0 && t <= t1).sort((a, b) => a - b);
  return M;
}

// A line in plain words from whichever team is favored at that value.
function tmLine(M, v) {
  if (v == null) return '—';
  if (M.mkt === 't') return fmtTot(v);
  if (v === 0) return 'PK';
  return v > 0 ? `${M.fav.abbr} ${fmtPts(-v)}` : `${M.dog.abbr} ${fmtPts(v)}`;
}
const tmNum = (M, v) => (v == null ? '—' : M.mkt === 't' ? fmtTot(v) : fmtPts(-v));

// The market number at time t: in-game line after scheduled start, else consensus, else the median book, else the open.
function tmMarketAt(M, t) {
  if (t > M.ko && M.live.length) { const v = stepAt(M.live, t); if (v != null) return { v, kind: 'live' }; }
  const tt = Math.min(t, M.tEndPre);
  if (M.cons) { const v = stepAt(M.cons.pts, tt); if (v != null) return { v, kind: t > M.ko && !isPre(M.g) ? 'close' : 'cons' }; }
  const vs = M.has.map((s) => stepAt(s.pts, tt)).filter((v) => v != null).sort((a, b) => a - b);
  if (vs.length) return { v: vs[Math.floor(vs.length / 2)], kind: 'median' };
  if (M.open && M.open.t <= t) return { v: M.open.v, kind: 'open' };
  return null;
}

// The earliest book to move in direction `dir` around time t (optionally only among `only`).
function tmLeader(M, t, dir, only) {
  let best = null;
  for (const s of M.has) {
    if (s.cons || (only && !only.includes(s.key))) continue;
    const m = s.mv.find((x) => x.t >= t - 20 * 60e3 && x.t <= t + 2 * 60e3 && Math.sign(x.to - x.from) === dir);
    if (m && (!best || m.t < best.t)) best = { key: s.key, t: m.t };
  }
  return best;
}

function tmEvents(M) {
  const ev = [];
  const word = { steam: 'Line move', key: 'Key number', flip: 'Favorite flipped', move: 'Big move' };
  if (M.open?.t) ev.push({ t: M.open.t, kind: 'open', label: 'Opened', text: tmLine(M, M.open.v) });
  for (const m of M.moves) {
    const from = M.conv(m.from), to = M.conv(m.to);
    const dir = Math.sign(to - from);
    const lead = dir ? tmLeader(M, m.t, dir, m.kind === 'steam' ? m.books : null) : null;
    let text = `${tmLine(M, from)} → ${tmLine(M, to)}`;
    if (m.kind === 'steam') {
      const n = m.books?.length || 0;
      const secs = m.secs || 0;
      text = `${plural(n, 'book')} to ${tmLine(M, to)}${secs >= 60 ? ` in ${Math.round(secs / 60)} min` : secs > 0 ? ` in ${secs} sec` : ''}`;
    } else if (m.kind === 'key') text = `${m.onto ? 'Onto' : 'Through'} ${m.key}: ${text}`;
    ev.push({ t: m.t, kind: m.kind, label: (m.kind === 'steam' && m.verified === true ? 'Steam' : word[m.kind]) || 'Move', text, lead });
  }
  // Market (consensus) changes the server didn't call out, so the log still shows how the number walked.
  const mk = (M.cons?.mv || []).filter((c) => !M.moves.some((m) => Math.abs(m.t - c.t) < 5 * 60e3)).slice(-40);
  for (const c of mk) {
    const dir = Math.sign(c.to - c.from);
    ev.push({ t: c.t, kind: 'mkt', label: 'Market', text: `${tmLine(M, c.from)} → ${tmLine(M, c.to)}`, lead: tmLeader(M, c.t, dir) });
  }
  for (const x of M.mine) if (x.placed) ev.push({ t: x.placed, kind: 'bet', label: 'Your bet', text: tmLegText(M.g, x.leg) });
  if (M.ko >= M.t0 && M.ko <= M.t1) ev.push({ t: M.ko, kind: 'ko', label: M.g.actual_start_at ? 'Actual kickoff' : 'Scheduled start', text: M.closeV != null ? `Closed ${tmLine(M, M.closeV)}` : '' });
  return ev.filter((e) => e.t >= M.t0 - 60e3 && e.t <= M.t1 + 60e3).sort((a, b) => a.t - b.t);
}

const tmLegText = (g, l) => (l.mkt === 't' ? `${l.side === 'over' ? 'Over' : 'Under'} ${fmtTot(l.line)}` : `${g[l.side]?.abbr || l.side} ${fmtPts(l.line)}`);
// Points in the bettor's favor versus a market value v (plotted scale). Positive = you beat that number.
function tmClv(M, leg, v) {
  if (v == null || leg.line == null) return null;
  const raw = M.mkt === 't' ? v : M.favHome ? -v : v; // back to the home team's side
  const d = leg.mkt === 't' ? (leg.side === 'over' ? raw - leg.line : leg.line - raw) : leg.line - (leg.side === 'home' ? raw : -raw);
  return Math.round(d * 10) / 10;
}

function tmHistSig(H) {
  if (!H) return '';
  let n = 0, last = 0;
  for (const b of Object.values(H.b || {})) for (const m of ['s', 't']) { n += b[m]?.length || 0; last += b[m]?.at(-1)?.[0] || 0; }
  return [n, last, H.moves?.length, H.moves?.at(-1)?.t, H.close?.at, H.l?.s?.length, H.l?.t?.length, H.open?.at, H.open?.s, H.open?.t].join('|');
}

// ------------------------------------------------------------ open / fetch / refresh
async function tmOpen(gid, mkt = 's') {
  gid = String(gid);
  mkt = mkt === 't' ? 't' : 's';
  tmStop();
  const same = tmS?.gid === gid;
  const cached = S.game?.game?.id === gid && S.game.hist ? S.game : same && tmS.data?.hist ? tmS.data : null;
  tmS = {
    gid, mkt, data: cached, game: gameById(gid) || cached?.game || null, M: null,
    t: same ? tmS.t : null, atEnd: same ? tmS.atEnd : true, playing: false, drag: false, pending: false,
    focus: null, fetchedAt: 0, hsig: '', gsig: '', bets: S.bets, boardSig: '', W: 0,
  };
  S.sheet = { kind: 'tm', gid, mkt, chartMkt: mkt };
  $('#dlgBody').innerHTML = '<div class="empty" style="padding:64px 16px"><b>Loading the line history…</b>Every number every book has posted for this game.</div>';
  showSheet('tm');
  const want = `#tm/${gid}${mkt === 't' ? '/t' : ''}`;
  if (location.hash !== want) history.replaceState(null, '', want);
  if (cached) tmPaint();
  tmFetch();
}

async function tmFetch() {
  clearTimeout(tmTimer);
  const st = tmS;
  if (!st || !tmActive()) return;
  st.fetchedAt = Date.now();
  try {
    const d = await api(`/api/game/${st.gid}`);
    if (tmS !== st || !tmActive()) return;
    tmApply(d);
  } catch (e) {
    if (tmS === st && !st.data && tmActive()) $('#dlgBody').innerHTML = `${tmNavHTML(st.gid)}<div class="empty"><b>Couldn't load this game's history</b>${esc(e.message)}</div>`;
  }
  if (tmS === st) tmTimer = setTimeout(tmFetch, TM_REFETCH_MS);
}

function tmApply(d) {
  const st = tmS;
  const first = !st.data;
  st.data = d;
  st.game = gameById(st.gid) || d.game || st.game;
  // Only redraw (and only extend "Now") when new points actually arrived.
  if (!first && tmHistSig(d.hist) === st.hsig) return;
  if (st.drag || st.playing) { st.pending = true; return; }
  tmPaint();
}

// Called by refreshSheet() on every live update while this sheet is open. Cheap unless something changed.
function tmRefresh() {
  const st = tmS;
  if (!st || !tmActive()) return;
  const g = gameById(st.gid);
  if (g) {
    const sig = JSON.stringify([g.state, g.mkt?.s, g.mkt?.t, g.close?.s, g.close?.t, g.live?.cons?.s, g.live?.cons?.t]);
    if (sig !== st.gsig) {
      const had = st.gsig;
      st.gsig = sig;
      st.game = g;
      if (had && !tmSoon) tmSoon = setTimeout(() => { tmSoon = 0; tmFetch(); }, Math.max(0, 8000 - (Date.now() - st.fetchedAt)));
    }
  }
  if (S.bets !== st.bets) {
    st.bets = S.bets;
    if (st.drag || st.playing) st.pending = true; else if (st.data) tmPaint();
  }
}

// ------------------------------------------------------------ paint
function tmPaint() {
  const st = tmS;
  if (!st || !tmActive()) return;
  st.pending = false;
  st.game = gameById(st.gid) || st.data?.game || st.game;
  st.M = tmModel(st.game, st.data?.hist, st.mkt);
  st.hsig = tmHistSig(st.data?.hist);
  st.boardSig = '';
  if (st.M) {
    if (st.t == null || st.atEnd) st.t = st.M.t1;
    st.t = clamp(st.t, st.M.t0, st.M.t1);
  }
  const inner = $('#dlgIn');
  const top = inner?.scrollTop || 0;
  $('#dlgBody').innerHTML = tmHTML();
  if (inner) inner.scrollTop = top;
  tmDrawChart();
  tmWire();
  tmUpdate();
}

const tmNavHTML = (gid) => `<div class="tm-nav"><button class="tm-back" type="button" data-tm-back="${esc(gid)}">${ICON.back}<span>Game</span></button></div>`;

function tmHTML() {
  const st = tmS, M = st.M, g = st.game;
  if (!g) return `${tmNavHTML(st.gid)}<div class="empty"><b>Loading…</b></div>`;
  const when = g.tbd ? `${dayLabel(g.start, true)} · time TBA` : `${dayLabel(g.start, true)} · ${timeLabel(g.start)}`;
  const head = `${tmNavHTML(st.gid)}
    <div class="tm-head">
      <div class="tm-ttl"><div class="tm-eye">Line time machine</div>
        <h2 id="dlgTitle">${esc(teamName(g.away))} <span>at</span> ${esc(teamName(g.home))}</h2>
        <div class="tm-meta">${esc([when, isPre(g) ? null : clockLabel(g), g.tv].filter(Boolean).join(' · '))}</div></div>
      <div class="seg tm-seg" role="group" aria-label="Market"><button type="button" data-tm-mkt="s" aria-pressed="${st.mkt === 's'}">Spread</button><button type="button" data-tm-mkt="t" aria-pressed="${st.mkt === 't'}">Total</button></div>
    </div>`;
  if (!M) {
    return `${head}<div class="card empty tm-none"><b>${st.data ? 'No line history yet' : 'Loading history…'}</b>${st.data ? 'The app records every change each book makes from now on. Lines usually open Sunday.' : ''}</div>`;
  }
  const chips = [
    '<button type="button" class="tm-chip" data-tm-jump="open">Open</button>',
    `<button type="button" class="tm-chip tm-ic" data-tm-jump="prev" aria-label="Previous change">${TM_SVG.prev}</button>`,
    `<button type="button" class="tm-chip tm-ic" data-tm-jump="next" aria-label="Next change">${TM_SVG.next}</button>`,
    !isPre(g) && M.ko >= M.t0 && M.ko <= M.t1 ? '<button type="button" class="tm-chip" data-tm-jump="close">Close</button>' : '',
    !isFinal(g) ? '<button type="button" class="tm-chip" data-tm-jump="now">Now</button>' : '',
  ].join('');
  const legend = [
    ['cons', 'Market'], ['sh', 'Sharp books'], ['bk', 'Other books'],
  ].map(([c, t]) => `<span><i class="tm-sw ${c}"></i>${t}</span>`).join('')
    + (M.moves.some((m) => m.kind === 'steam') ? '<span><i class="tm-mk steam"></i>Steam</span>' : '')
    + (M.moves.some((m) => m.kind !== 'steam') ? '<span><i class="tm-mk key"></i>Key number or flip</span>' : '')
    + (M.mine.length ? '<span><i class="tm-mk ybet"></i>Your bet</span>' : '');
  const note = M.mkt === 't' ? 'Total points. Up means the total went up.' : `${M.fav.abbr}'s spread. Up means ${M.fav.abbr} became a bigger favorite.`;
  const mineOther = M.legs.length - M.mine.length;
  return `${head}
    <section class="tm-now" id="tmNow" aria-label="The market at the playhead"></section>
    <div class="tm-grid">
      <div class="tm-col tm-main">
        <div class="card tm-chart" id="tmChart">
          <div class="tm-plot"><div id="tmSvg" class="tm-svg"></div>
            <div class="tm-scrub" id="tmScrub"><input class="tm-range" id="tmRange" type="range" min="0" max="1000" step="1" value="1000" aria-label="Replay time"></div></div>
          <div class="tm-ctl">
            <button type="button" class="tm-play" id="tmPlay" data-tm-play="1" aria-label="Play the replay">${TM_SVG.play}</button>
            <div class="tm-chips">${chips}</div>
          </div>
          <div class="tm-legend">${legend}</div>
          <p class="tm-note">${esc(note)}${M.mkt === 's' ? ' Dashed rows are key numbers.' : ''}${M.live.length ? ' Dashed line after scheduled start: the in-game line.' : ''}</p>
        </div>
        <section class="tm-sec tm-o4" aria-label="What moved">
          <div class="sub-h">What moved <span>${plural(M.events.length, 'event')} · tap to jump</span></div>
          ${tmLogHTML(M)}
        </section>
      </div>
      <div class="tm-col tm-side">
        <section class="tm-sec tm-o2" aria-label="Every book at the playhead">
          <div class="sub-h">Every book at this moment <span>${M.mkt === 't' ? '▲ up · ▼ down' : `▲ toward ${esc(M.fav.abbr)} · ▼ toward ${esc(M.dog.abbr)}`}</span></div>
          <div class="card tm-board" id="tmBoard"></div>
        </section>
        ${M.mine.length ? `<section class="tm-sec tm-o3" aria-label="Your bets"><div class="sub-h">Your bets <span>+ means you beat that number</span></div><div class="card tm-bets" id="tmBets"></div></section>`
          : mineOther ? `<p class="note tm-o3">${plural(mineOther, 'bet')} on this game's ${M.mkt === 's' ? 'total' : 'spread'}. Switch markets to see ${mineOther === 1 ? 'it' : 'them'}.</p>` : ''}
      </div>
    </div>`;
}

function tmMarker(kind, x, y) {
  if (kind === 'steam') return `<circle class="ev steam" cx="${x}" cy="${y}" r="4.5"/>`;
  if (kind === 'key' || kind === 'flip') return `<circle class="ev key" cx="${x}" cy="${y}" r="4"/>`;
  if (kind === 'bet') return `<path class="ev ybet" d="M${x} ${y - 5}l5 5-5 5-5-5z"/>`;
  if (kind === 'open') return `<circle class="ev open" cx="${x}" cy="${y}" r="4"/>`;
  if (kind === 'ko') return `<path class="ev ko" d="M${x - 0.75} ${y - 6}h1.5v12h-1.5z"/>`;
  return `<circle class="ev emv" cx="${x}" cy="${y}" r="3"/>`;
}

function tmLogHTML(M) {
  if (!M.events.length) return '<div class="card empty tm-empty">No steam, key-number crossings or flips yet. Every change a book makes shows up here.</div>';
  return `<div class="card tm-log" id="tmLog">${M.events.map((e, i) => `<button type="button" class="tm-ev" data-tm-t="${e.t}" data-tm-ev="${i}">
      <svg class="tm-evm" viewBox="0 0 16 16" aria-hidden="true">${tmMarker(e.kind, 8, 8)}</svg>
      <span class="tm-evx"><span class="tm-evt num">${esc(tmWhen(e.t))} · <b>${esc(e.label)}</b></span><span class="tm-evd">${esc(e.text)}${e.lead ? ` · ${esc(bookName(e.lead.key))} moved first` : ''}</span></span>
    </button>`).join('')}</div>`;
}

// ------------------------------------------------------------ chart
function tmDrawChart() {
  const st = tmS, M = st?.M, box = $('#tmSvg');
  if (!box || !M) return;
  const W = Math.max(280, Math.round(box.clientWidth || 640));
  const Ht = W < 560 ? 232 : 300;
  const T = 14, B = Ht - 44, EY = B + 14;
  const sc = chartScale(M, W);
  const Y = (v) => T + ((M.hi - v) / (M.hi - M.lo)) * (B - T);
  const X = (t) => clamp(sc.X(t), sc.L, sc.R);
  Object.assign(st, { W, Ht, T, B, EY, sc, Y, X });
  const f = (n) => n.toFixed(1);

  // value grid, key numbers
  const range = M.hi - M.lo;
  const step = range > 16 ? 4 : range > 8 ? 2 : range > 3 ? 1 : 0.5;
  let grid = '';
  for (let v = Math.ceil(M.lo / step) * step; v <= M.hi; v += step) {
    grid += `<line class="gl" x1="${sc.L}" x2="${sc.R}" y1="${f(Y(v))}" y2="${f(Y(v))}"/><text class="ax" x="${sc.L - 8}" y="${f(Y(v) + 4)}" text-anchor="end">${esc(tmNum(M, v))}</text>`;
  }
  if (M.mkt === 's') for (const k of TM_KEYS) for (const v of [k, -k]) if (v > M.lo && v < M.hi) grid += `<line class="kl" x1="${sc.L}" x2="${sc.R}" y1="${f(Y(v))}" y2="${f(Y(v))}"/>`;

  // time axis: day or hour ticks, the squeezed pre-tracking gap, scheduled start
  const from = sc.gapEnd || M.t0;
  const ticks = [];
  if (M.t1 - from > 30 * 3600e3) {
    const d = new Date(from); d.setHours(24, 0, 0, 0);
    for (; d.getTime() < M.t1; d.setDate(d.getDate() + 1)) ticks.push([d.getTime(), dayLabel(tmIso(d.getTime()))]);
  } else {
    const hrs = [1, 2, 3, 6, 12].find((h) => (M.t1 - from) / (h * 3600e3) <= (sc.R - sc.L) / 72) || 12;
    const d = new Date(from); d.setMinutes(0, 0, 0); d.setHours(Math.ceil((d.getHours() + (from > d.getTime() ? 1 : 0)) / hrs) * hrs);
    for (; d.getTime() < M.t1; d.setHours(d.getHours() + hrs)) ticks.push([d.getTime(), timeLabel(tmIso(d.getTime())).replace(':00', '')]);
  }
  const labels = [];
  const place = (x, text, anchor, cls = 'ax') => {
    const w = text.length * 6.4;
    const a = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    if (labels.some((l) => a < l.b + 8 && a + w > l.a - 8)) return '';
    labels.push({ a, b: a + w });
    return `<text class="${cls}" x="${f(x)}" y="${Ht - 6}" text-anchor="${anchor}">${esc(text)}</text>`;
  };
  let xa = '';
  if (sc.gapEnd && M.open?.t) xa += place(sc.L, `Opened ${dayLabel(tmIso(M.open.t))}`, 'start');
  if (!isFinal(M.g)) xa += place(sc.R, 'Now', 'end');
  let tl = '';
  for (const [t, text] of ticks) {
    const x = X(t);
    if (x < (sc.gapEnd ? sc.X(sc.gapEnd) + 4 : sc.L + 4) || x > sc.R - 4) continue;
    const lab = place(x, text, 'middle');
    if (lab) { tl += `<line class="gt" x1="${f(x)}" x2="${f(x)}" y1="${T}" y2="${B}"/>`; xa += lab; }
  }
  if (!sc.gapEnd && M.open?.t) xa += place(sc.L, 'Open', 'start');
  const brk = sc.gapEnd ? `<path class="xbrk" d="M${f(sc.X(sc.gapEnd) - 4)} ${B + 5}l3 -10M${f(sc.X(sc.gapEnd))} ${B + 5}l3 -10"/>` : '';

  // series: faint books, then sharp, then the market on top
  const path = (pts, tEnd) => {
    let d = `M${f(X(pts[0][0]))},${f(Y(pts[0][1]))}`;
    for (let i = 1; i < pts.length; i++) d += ` H${f(X(pts[i][0]))} V${f(Y(pts[i][1]))}`;
    return `${d} H${f(X(tEnd))}`;
  };
  const order = [...M.has].sort((a, b) => (a.cons - b.cons) || (a.sharp - b.sharp));
  const lines = order.map((s) => {
    const cls = `s${s.cons ? ' cons' : s.sharp ? ' sh' : ''}${st.focus ? (st.focus === s.key ? ' on' : ' dim') : ''}`;
    return `<path class="${cls}" data-k="${esc(s.key)}" d="${path(s.pts, M.tEndPre)}"/>`;
  }).join('');
  const lead = M.cons || M.has[0];
  const gap = M.open?.t && lead && M.open.t < lead.pts[0][0] ? `<path class="gap" d="M${f(X(M.open.t))},${f(Y(M.open.v))} L${f(X(lead.pts[0][0]))},${f(Y(lead.pts[0][1]))}"/>` : '';
  const live = M.live.length ? `<path class="s live" d="${path(M.live, M.t1)}"/>` : '';
  const openDot = M.open?.t ? `<circle class="od" cx="${f(X(M.open.t))}" cy="${f(Y(M.open.v))}" r="4"><title>Opened ${esc(tmLine(M, M.open.v))}</title></circle>` : '';
  const koX = X(M.ko);
  const ko = M.ko > M.t0 && M.ko < M.t1 ? `<line class="ko" x1="${f(koX)}" x2="${f(koX)}" y1="${T}" y2="${B}"/><text class="kol" x="${f(koX + (koX > sc.R - 60 ? -4 : 4))}" y="${T + 10}" text-anchor="${koX > sc.R - 60 ? 'end' : 'start'}">${M.g.actual_start_at ? 'Actual kickoff' : 'Scheduled start'}</text>` : '';
  const bets = M.mine.filter((x) => x.placed >= M.t0 && x.placed <= M.t1).map((x) => { const bx = f(X(x.placed)); return `<path class="ybet" d="M${bx} ${f(Y(x.v) - 6)}l6 6-6 6-6-6z"><title>Your bet: ${esc(tmLegText(M.g, x.leg))}</title></path><text class="bl" x="${bx}" y="${f(Y(x.v) - 10)}" text-anchor="middle">You ${esc(tmNum(M, x.v))}</text>`; }).join('');
  const evs = M.events.filter((e) => ['steam', 'key', 'flip', 'move', 'bet'].includes(e.kind)).sort((a, b) => (a.kind === 'steam') - (b.kind === 'steam')).map((e) => `<g><title>${esc(`${e.label}: ${e.text}`)}</title>${tmMarker(e.kind, f(X(e.t)), EY)}</g>`).join('');
  const aria = `Line history for ${M.mkt === 't' ? 'the total' : `${M.fav.abbr}'s spread`} across ${plural(M.has.length, 'book')}, from ${tmWhen(M.t0)} to ${tmWhen(M.t1)}.`;
  box.innerHTML = `<svg class="tm-c" viewBox="0 0 ${W} ${Ht}" width="${W}" height="${Ht}" role="img" aria-label="${esc(aria)}">
    ${tl}${grid}<line class="axl" x1="${sc.L}" x2="${sc.R}" y1="${B}" y2="${B}"/>${brk}${gap}${lines}${live}${ko}${openDot}${bets}${evs}${xa}<g id="tmHead"></g></svg>`;
  // line the scrubber's thumb travel up with the plot area (thumb is 24px wide)
  const sw = $('#tmScrub');
  if (sw) { sw.style.marginLeft = `calc(${((sc.L / W) * 100).toFixed(3)}% - 12px)`; sw.style.width = `calc(${(((sc.R - sc.L) / W) * 100).toFixed(3)}% + 24px)`; }
}

function tmDrawHead() {
  const st = tmS, M = st.M, g = $('#tmHead');
  if (!g || !st.sc) return;
  const x = st.X(st.t).toFixed(1);
  const tt = Math.min(st.t, M.tEndPre);
  let dots = '';
  const order = [...M.has].sort((a, b) => (a.cons - b.cons) || (a.sharp - b.sharp));
  for (const s of order) {
    if (tt < s.pts[0][0]) continue;
    const v = stepAt(s.pts, tt);
    if (v == null) continue;
    const r = s.cons ? 4.5 : s.sharp ? 3.5 : 2.75;
    dots += `<circle class="d${s.cons ? ' cons' : s.sharp ? ' sh' : ''}${st.focus === s.key ? ' on' : ''}" cx="${x}" cy="${st.Y(v).toFixed(1)}" r="${r}"/>`;
  }
  if (st.t > M.ko && M.live.length) { const v = stepAt(M.live, st.t); if (v != null) dots += `<circle class="d cons" cx="${x}" cy="${st.Y(v).toFixed(1)}" r="4.5"/>`; }
  g.innerHTML = `<line class="ph" x1="${x}" x2="${x}" y1="${st.T - 6}" y2="${st.EY + 8}"/>${dots}`;
}

// ------------------------------------------------------------ the playhead
function tmUpdate(src) {
  const st = tmS, M = st?.M;
  if (!M || !tmActive()) return;
  const t = st.t;
  st.atEnd = t >= M.t1 - 1000;
  const mk = tmMarketAt(M, t);
  const r = $('#tmRange');
  if (r && st.sc) {
    if (src !== 'range') r.value = String(Math.round(((st.X(t) - st.sc.L) / (st.sc.R - st.sc.L)) * 1000));
    r.setAttribute('aria-valuetext', `${tmWhen(t)}, ${mk ? tmLine(M, mk.v) : 'no line yet'}`);
  }
  tmDrawHead();
  tmReadout(M, t, mk);
  tmBoard(M, t);
  tmBets(M, t);
  // the event log: highlight the latest event at or before the playhead
  const rows = $$('#tmLog .tm-ev');
  let on = -1;
  M.events.forEach((e, i) => { if (e.t <= t + 1000) on = i; });
  rows.forEach((b, i) => { b.classList.toggle('on', i === on); if (i === on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
}

function tmRel(t, M) {
  const ms = M.ko - t, a = Math.abs(ms);
  if (a < 60e3) return M.g.actual_start_at ? 'at actual kickoff' : 'at scheduled start';
  const m = Math.round(a / 60e3), h = Math.round(a / 3600e3), d = Math.round(a / 86400e3);
  const n = m < 90 ? `${m} min` : a < 40 * 3600e3 ? `${h} hr` : `${d} days`;
  return `${n} ${ms > 0 ? 'before' : 'after'} scheduled start`;
}

function tmReadout(M, t, mk) {
  const el = $('#tmNow');
  if (!el) return;
  const st = tmS;
  const now = st.atEnd && !isFinal(M.g);
  const when = `<b>${now ? 'Now' : esc(tmWhen(t))}</b> · ${esc(M.g.tbd ? 'scheduled start time TBA' : tmRel(t, M))}`;
  const eye = !mk ? 'No line yet' : mk.kind === 'live' ? 'In-game line' : mk.kind === 'close' ? 'Closing line' : mk.kind === 'open' ? 'Opening line' : mk.kind === 'median' ? 'Middle of the books' : 'Market';
  let mv = '';
  if (mk && M.open) {
    const d = Math.round((mk.v - M.open.v) * 10) / 10;
    const toward = M.mkt === 't' ? '' : d > 0 ? ` toward ${M.fav.abbr}` : d < 0 ? ` toward ${M.dog.abbr}` : '';
    mv = d ? `<span class="tm-mv num">${tmArrow(d)}</span><span class="tm-mvx">${esc(toward)} since the open</span>` : '<span class="tm-mvx">Even with the open</span>';
  }
  // who got to the current market number first
  let lead = '';
  const tt = Math.min(t, M.tEndPre);
  const cv = M.cons ? stepAt(M.cons.pts, tt) : null;
  const cm = M.cons ? tmLastMove(M.cons.mv, tt) : null;
  if (cv != null && cm) {
    let best = null;
    for (const s of M.has) {
      if (s.cons || stepAt(s.pts, tt) !== cv) continue;
      const lm = tmLastMove(s.mv, tt);
      if (lm && lm.to === cv && (!best || lm.t < best.t)) best = { key: s.key, t: lm.t };
    }
    if (best) lead = `${bookName(best.key)} got to ${tmLine(M, cv)} first, ${tmWhen(best.t)}`;
  }
  const ctx = [M.open ? `Opened ${tmLine(M, M.open.v)}${M.open.t ? ` ${dayLabel(tmIso(M.open.t))}` : ''}` : null, M.closeV != null ? `closed ${tmLine(M, M.closeV)}` : null, lead || null].filter(Boolean).join(' · ');
  el.innerHTML = `<div class="tm-when">${when}</div>
    <div class="tm-eye2">${esc(eye)}</div>
    <div class="tm-big"><span class="tm-line num">${esc(mk ? tmLine(M, mk.v) : '—')}</span><span class="tm-mvw">${mv}</span></div>
    ${ctx ? `<div class="tm-ctx">${esc(ctx)}</div>` : ''}`;
}

function tmBoard(M, t) {
  const el = $('#tmBoard');
  if (!el) return;
  const st = tmS;
  const tt = Math.min(t, M.tEndPre);
  const win = Math.max(10 * 60e3, (M.t1 - M.t0) * 0.012);
  const cv = M.cons ? stepAt(M.cons.pts, tt) : null;
  const rows = M.series.map((s) => {
    const p = s.pts.length ? tmPointAt(s.pts, tt) : null;
    const lm = tmLastMove(s.mv, tt);
    return { s, v: p ? p[1] : null, j: p ? p[2] : null, lm, moved: !!(lm && tt - lm.t < win && t <= M.tEndPre + win) };
  });
  // first to the market's current number
  let lead = null;
  if (cv != null && M.cons && tmLastMove(M.cons.mv, tt)) {
    for (const r of rows) if (!r.s.cons && r.v === cv && r.lm && r.lm.to === cv && (!lead || r.lm.t < lead.lm.t)) lead = r;
  }
  const sig = rows.map((r) => `${r.s.key}${r.v}${r.j}${r.lm?.t}${r.moved}`).join() + (lead?.s.key || '') + st.focus;
  if (sig === st.boardSig) return;
  st.boardSig = sig;
  const name = (k) => bookName(k);
  rows.sort((a, b) => (b.s.cons - a.s.cons) || ((a.v == null) - (b.v == null)) || ((b.v ?? 0) - (a.v ?? 0)) || name(a.s.key).localeCompare(name(b.s.key)));
  // juice is stored for the home side (spread) or the over (total)
  const juice = (j) => (j == null || (M.mkt === 's' && !M.favHome) ? '' : `${M.mkt === 't' ? 'o' : ''}${fmtOdds(j)}`);
  // Books that never posted a number for this game collapse into one line instead of a stack of dashes.
  const none = rows.filter((r) => !r.s.pts.length && !r.s.cons);
  const shown = rows.filter((r) => r.s.pts.length || r.s.cons);
  el.innerHTML = shown.map((r) => {
    const k = r.s.key;
    const d = r.lm ? Math.round((r.lm.to - r.lm.from) * 10) / 10 : 0;
    const tags = `${r.s.sharp ? '<span class="tag sharp">Sharp</span>' : ''}${lead === r ? '<span class="tag ink">First</span>' : ''}${r.moved ? '<span class="tag tm-hot">Moved</span>' : ''}`;
    const sub = r.v == null ? (r.s.pts.length ? `from ${tmWhen(r.s.pts[0][0])}` : 'no line recorded') : r.lm ? `from ${tmNum(M, r.lm.from)} · ${tmWhen(r.lm.t)}` : 'no change yet';
    const label = `${bookFull(k)}: ${r.v == null ? 'no line yet' : tmLine(M, r.v)}${d ? `, ${d > 0 ? 'up' : 'down'} ${trim(Math.abs(d))} from ${tmNum(M, r.lm.from)}` : ''}${r.s.sharp ? ', sharp book' : ''}${r.moved ? ', just moved' : ''}. Tap to highlight on the chart.`;
    return `<button type="button" class="tm-row${r.s.cons ? ' cons' : ''}${r.moved ? ' moved' : ''}" data-tm-focus="${esc(k)}" aria-pressed="${st.focus === k}" aria-label="${esc(label)}">
      <span class="tm-bk"><span class="tm-bn">${esc(name(k))}</span>${tags}<small>${esc(sub)}</small></span>
      <span class="tm-ch num">${d ? esc(tmArrow(d)) : ''}</span>
      <span class="tm-v num">${esc(tmNum(M, r.v))}<small>${esc(juice(r.j))}</small></span>
    </button>`;
  }).join('') + (none.length ? `<div class="tm-none-row"><span>No line recorded</span> ${esc(none.map((r) => name(r.s.key)).join(', '))}</div>` : '');
}

function tmBets(M, t) {
  const el = $('#tmBets');
  if (!el) return;
  const at = tmMarketAt(M, t);
  const closed = M.closeV != null;
  const ref = closed ? M.closeV : (M.cons ? M.cons.pts.at(-1)[1] : null);
  el.innerHTML = M.mine.map((x) => {
    const l = x.leg, b = x.bet;
    const vsNow = tmClv(M, l, at?.v);
    const vsClose = tmClv(M, l, ref);
    const book = S.books.find((k) => k.key === b.book) ? bookName(b.book) : b.book;
    const won = l.state === 'won' || l.state === 'win';
    return `<button type="button" class="tm-bet" data-tm-t="${x.placed || ''}" aria-label="${esc(`Your bet ${tmLegText(M.g, l)} ${fmtOdds(l.odds)}. ${tmSigned(vsNow)} versus the line at the playhead, ${tmSigned(vsClose)} versus the ${closed ? 'close' : 'current line'}. Tap to jump to when you placed it.`)}">
      <span class="tm-bw"><b class="num">${esc(tmLegText(M.g, l))}</b> <span class="num muted">${esc(fmtOdds(l.odds))}</span>${won ? ' <span class="tm-won">Won</span>' : ''}
        <small>${esc([book, x.placed ? `placed ${tmWhen(x.placed)}` : null].filter(Boolean).join(' · '))}</small></span>
      <span class="tm-cl"><b class="num">${esc(tmSigned(vsNow))}</b><small>vs playhead</small></span>
      <span class="tm-cl"><b class="num">${esc(tmSigned(vsClose))}</b><small>${closed ? 'retrospective vs close' : 'retrospective vs now'}</small></span>
    </button>`;
  }).join('');
}

// ------------------------------------------------------------ playback & seeking
function tmSeek(t) {
  const st = tmS;
  if (!st?.M) return;
  st.t = clamp(t, st.M.t0, st.M.t1);
  tmUpdate();
}
function tmPlayBtn() {
  const b = $('#tmPlay');
  if (!b) return;
  const on = !!tmS?.playing;
  b.innerHTML = on ? TM_SVG.pause : TM_SVG.play;
  b.setAttribute('aria-label', on ? 'Pause the replay' : 'Play the replay');
  b.classList.toggle('on', on);
}
function tmPlay() {
  const st = tmS;
  if (!st?.M || !st.sc) return;
  if (st.playing) { tmStop(); return; }
  if (st.atEnd || st.X(st.t) >= st.sc.R - 1) st.t = st.M.t0;
  st.playing = true;
  tmPlayBtn();
  if (tmReduced()) {
    // No animation: jump from one change to the next.
    const step = () => {
      if (!st.playing || tmS !== st || !tmActive()) { tmStop(); return; }
      const n = st.M.stops.find((x) => x > st.t + 500);
      st.t = n ?? st.M.t1;
      tmUpdate();
      if (n == null || st.t >= st.M.t1) { tmStop(); return; }
      st.timer = setTimeout(step, TM_STEP_MS);
    };
    tmUpdate();
    st.timer = setTimeout(step, TM_STEP_MS);
    return;
  }
  const x0 = st.X(st.t), start = performance.now();
  const frame = (now) => {
    if (!st.playing || tmS !== st || !tmActive()) { tmStop(); return; }
    const { sc } = st;
    const x = Math.min(sc.R, x0 + ((now - start) / TM_PLAY_MS) * (sc.R - sc.L));
    st.t = x >= sc.R ? st.M.t1 : sc.inv(x);
    tmUpdate();
    if (x >= sc.R) { tmStop(); return; }
    st.raf = requestAnimationFrame(frame);
  };
  st.raf = requestAnimationFrame(frame);
}
function tmStop() {
  const st = tmS;
  if (!st) return;
  const was = st.playing;
  st.playing = false;
  cancelAnimationFrame(st.raf);
  clearTimeout(st.timer);
  if (was) { tmPlayBtn(); if (st.pending && !st.drag && tmActive()) tmPaint(); }
}
function tmDragEnd() {
  const st = tmS;
  if (!st?.drag) return;
  st.drag = false;
  if (st.pending && !st.playing && tmActive()) tmPaint();
}
function tmJump(where) {
  const st = tmS, M = st?.M;
  if (!M) return;
  tmStop();
  if (where === 'open') tmSeek(M.open?.t ?? M.t0);
  else if (where === 'close') tmSeek(M.ko);
  else if (where === 'now') tmSeek(M.t1);
  else if (where === 'next') tmSeek(M.stops.find((x) => x > st.t + 500) ?? M.t1);
  else if (where === 'prev') tmSeek([...M.stops].reverse().find((x) => x < st.t - 500) ?? M.t0);
}

// Pointer scrubbing on the chart itself. Touch: a horizontal drag or a tap scrubs; a vertical drag scrolls.
function tmWire() {
  const st = tmS;
  const card = $('#tmChart');
  if (card) card.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true }); // never swipe the sheet closed from here
  const svg = $('#tmSvg');
  if (!svg || !st?.M) return;
  let id = null, x0 = 0, moved = false, type = '';
  const toT = (ev) => {
    const r = svg.getBoundingClientRect();
    const x = clamp(((ev.clientX - r.left) / r.width) * st.W, st.sc.L, st.sc.R);
    return st.sc.inv(x);
  };
  svg.addEventListener('pointerdown', (ev) => {
    id = ev.pointerId; x0 = ev.clientX; moved = false; type = ev.pointerType;
    if (type === 'mouse') { tmStop(); st.drag = true; moved = true; try { svg.setPointerCapture(id); } catch { /* ok */ } tmSeek(toT(ev)); }
  });
  svg.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== id) return;
    if (!moved) {
      if (Math.abs(ev.clientX - x0) < 6) return;
      moved = true; tmStop(); st.drag = true;
      try { svg.setPointerCapture(id); } catch { /* ok */ }
    }
    tmSeek(toT(ev));
  });
  const end = (ev, ok) => {
    if (ev.pointerId !== id) return;
    if (ok && !moved) { tmStop(); tmSeek(toT(ev)); }
    id = null;
    tmDragEnd();
  };
  svg.addEventListener('pointerup', (e) => end(e, true));
  svg.addEventListener('pointercancel', (e) => end(e, false));
}

// ------------------------------------------------------------ events (all delegated, data-tm-* only)
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-tm-open],[data-tm-back],[data-tm-mkt],[data-tm-play],[data-tm-jump],[data-tm-t],[data-tm-focus]');
  if (!el) return;
  const d = el.dataset;
  if (d.tmOpen) { ev.preventDefault(); tmOpen(d.tmOpen, d.tmMkt); return; }
  if (!tmS || S.sheet?.kind !== 'tm') return;
  if (d.tmBack) { tmStop(); clearTimeout(tmTimer); openGame(d.tmBack); return; }
  if (d.tmMkt) {
    if (d.tmMkt === tmS.mkt) return;
    tmStop();
    tmS.mkt = d.tmMkt === 't' ? 't' : 's';
    tmS.focus = null;
    S.sheet.mkt = tmS.mkt; S.sheet.chartMkt = tmS.mkt;
    history.replaceState(null, '', `#tm/${tmS.gid}${tmS.mkt === 't' ? '/t' : ''}`);
    tmPaint();
    return;
  }
  if (d.tmPlay) { tmPlay(); return; }
  if (d.tmJump) { tmJump(d.tmJump); return; }
  if (d.tmT) { const t = Number(d.tmT); if (t) { tmStop(); tmSeek(t); } return; }
  if (d.tmFocus) {
    tmS.focus = tmS.focus === d.tmFocus ? null : d.tmFocus;
    tmDrawChart();
    tmUpdate();
  }
});

document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'tmRange' || !tmS?.M || !tmS.sc) return;
  tmStop();
  const { sc } = tmS;
  const x = sc.L + (Number(ev.target.value) / 1000) * (sc.R - sc.L);
  tmS.t = clamp(sc.inv(x), tmS.M.t0, tmS.M.t1);
  tmUpdate('range');
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'tmRange') tmDragEnd(); });
document.addEventListener('pointerdown', (ev) => { if (ev.target.id === 'tmRange' && tmS) tmS.drag = true; });
document.addEventListener('pointerup', () => tmDragEnd());
document.addEventListener('pointercancel', () => tmDragEnd());
// Arrow keys on the scrubber step from one change to the next; Home/End still go to the ends.
document.addEventListener('keydown', (ev) => {
  if (ev.target.id !== 'tmRange' || !tmS?.M) return;
  if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') { ev.preventDefault(); tmJump('next'); }
  else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') { ev.preventDefault(); tmJump('prev'); }
  else if (ev.key === ' ' || ev.key === 'k') { ev.preventDefault(); tmPlay(); }
});

let tmResizeT = 0;
window.addEventListener('resize', () => {
  clearTimeout(tmResizeT);
  tmResizeT = setTimeout(() => {
    if (!tmActive() || !tmS.M) return;
    const w = $('#tmSvg')?.clientWidth || 0;
    if (Math.abs(w - tmS.W) > 4) { tmDrawChart(); tmUpdate(); }
  }, 120);
});

$('#dlg').addEventListener('close', () => {
  if (tmS) { tmStop(); tmS.drag = false; }
  clearTimeout(tmTimer); clearTimeout(tmSoon); tmSoon = 0;
  if (location.hash.startsWith('#tm/')) history.replaceState(null, '', `#${S.tab}`);
});

// ------------------------------------------------------------ deep link: #tm/<gid> or #tm/<gid>/t
function tmRoute() {
  const m = /^#tm\/(\d+)(?:\/(s|t))?$/.exec(location.hash);
  if (!m) return;
  const gid = m[1], mkt = m[2] || 's';
  const go = (n) => {
    if (location.hash !== m[0]) return;
    if (!S.weeks.size && n < 80) { setTimeout(() => go(n + 1), 200); return; }
    if (tmActive() && tmS.gid === gid && tmS.mkt === mkt) return;
    tmOpen(gid, mkt);
  };
  go(0);
}
window.addEventListener('hashchange', tmRoute);
setTimeout(tmRoute, 0);

;
/* js/weather.js */
'use strict';
/* Pick Six — Weather watch (Board tab). Pre-game outdoor games in the week on the board with strong wind
   (15+ mph sustained or 25+ mph gusts, averaged kickoff through the second half; lib/weather.js), with the total's
   move since it opened. Informational only: what the forecast says and what the number did, no advice. The card
   is hidden when no game is windy. The summary stays visible for affected games; details expand on demand.
   renderBoard (views.js) calls wxBoard(week) on every paint. */

const WX_WIND = 15;  // sustained, mph
const WX_GUST = 25;  // gusts, mph

const wxWindy = (g) => isPre(g) && !!g.wx && !g.wx.dome && ((g.wx.wind ?? 0) >= WX_WIND || (g.wx.gust ?? 0) >= WX_GUST);

// "Wind 18 mph from the NW, gusts 27"
function wxWindTxt(w) {
  return `Wind ${w.wind ?? '—'} mph${w.dir ? ` from the ${w.dir}` : ''}${w.gust != null ? `, gusts ${w.gust}` : ''}`;
}
// "Total 52.5 → 50.5 since open", "Total 52.5, same as the open", "Total 52.5"
function wxTotalTxt(g) {
  const now = g.mkt?.t, open = g.open?.t;
  if (now == null) return open != null ? `Total opened ${fmtTot(open)}` : 'No total posted yet';
  if (open == null) return `Total ${fmtTot(now)}`;
  if (now === open) return `Total ${fmtTot(now)}, same as the open`;
  return `Total ${fmtTot(open)} → ${fmtTot(now)} since open`;
}

function wxRow(g) {
  const w = g.wx;
  const extra = [w.temp != null ? `${w.temp}°F` : null, w.pop != null ? `${w.pop}% rain` : null].filter(Boolean).join(' · ');
  const when = `${dayLabel(g.start)} ${g.tbd ? 'TBA' : timeLabel(g.start)}`;
  const label = `${g.away.short} at ${g.home.short}, ${when}. ${wxWindTxt(w)}. ${extra}. ${wxTotalTxt(g)}. Open the game.`;
  return `<button type="button" class="wx-row" data-open="${esc(g.id)}" aria-label="${esc(label.replace(/→/g, 'to').replace(MINUS, 'minus '))}">
    <span class="wx-top"><b>${esc(g.away.short)} @ ${esc(g.home.short)}</b><span class="num">${esc(when)}</span></span>
    <span class="wx-l num">${esc(wxWindTxt(w))}${extra ? ` <span class="wx-x">· ${esc(extra)}</span>` : ''}</span>
    <span class="wx-l wx-t num">${esc(wxTotalTxt(g))}</span>
  </button>`;
}

function wxBoard(W) {
  let sec = $('#wxWatch');
  if (!sec) {
    sec = document.createElement('details');
    sec.id = 'wxWatch';
    sec.className = 'card wx';
    sec.setAttribute('aria-labelledby', 'wxTitle');
    sec.innerHTML = `<summary class="wx-h"><h3 id="wxTitle">${ICON.wind}Weather watch</h3><span class="wx-count"></span></summary>
      <div class="wx-list"></div>
      <p class="wx-note">Strong wind has tended to lower scoring. It’s one factor among many. Forecast from Open-Meteo, kickoff through the second half.</p>`;
    const body = $('#boardBody');
    if (!body?.parentNode) return;
    body.parentNode.insertBefore(sec, body);
  }
  const games = W ? [...W.games.values()].filter(wxWindy).sort((a, b) => Date.parse(a.start) - Date.parse(b.start)) : [];
  const summary = sec.querySelector('.wx-h'), count = sec.querySelector('.wx-count'), list = sec.querySelector('.wx-list');
  const label = `${plural(games.length, 'game')} affected · wind ${WX_WIND}+ mph / gusts ${WX_GUST}+ mph`;
  if (count.textContent !== label) count.textContent = label;
  const html = games.map(wxRow).join('');
  const activeRow = document.activeElement?.closest?.('.wx-row');
  const focusedGame = activeRow && sec.contains(activeRow) ? activeRow.dataset.open : null;
  sec.hidden = !games.length;
  // Keep the disclosure and summary stable; restore a focused game after changed forecast rows.
  if (list.dataset.html !== html) {
    list.innerHTML = html;
    list.dataset.html = html;
    if (focusedGame && !sec.hidden) {
      const target = [...list.querySelectorAll('.wx-row')].find((row) => row.dataset.open === focusedGame) || summary;
      target.focus({ preventScroll: true });
    }
  }
}

;
/* js/share.js */
'use strict';
/* Pick Six — share a bet as an image. A Share button on each bet card (betCard, views.js) opens a preview sheet
   with a 1080×1350 PNG drawn on a canvas in the app's own colors (read live from the design tokens, so it follows
   light or dark). Stake and payout stay off the image unless you turn on "Include amount". Share uses the system
   share sheet with the file when the browser supports it; Save image is always there as a plain download. */

const SHARE_W = 1080, SHARE_H = 1350, SHARE_P = 72;
const SHARE_FONT = '"Geist", ui-sans-serif, system-ui, sans-serif';
const SHARE_STATUS = { open: 'Open', won: 'Won', lost: 'Lost', push: 'Push', void: 'Void' };
const SHARE_LEG_STATE = { won: 'Won', lost: 'Lost', push: 'Push', void: 'Void' };
let shareUrl = null, shareFile = null, shareSeq = 0;

// The button that goes on each bet card.
const shareBtn = (b) => `<button type="button" class="share-btn" data-share-bet="${esc(b.id)}" aria-label="Share this bet as an image">${ICON.share}Share</button>`;

// ------------------------------------------------------------ drawing helpers
function shareTokens() {
  const cs = getComputedStyle(document.documentElement);
  const v = (k, d) => cs.getPropertyValue(k).trim() || d;
  return { bg: v('--bg', '#F4F4F6'), surface: v('--surface', '#FFFFFF'), ink: v('--ink', '#0B0B0D'), ink2: v('--ink-2', '#62626B'), ink3: v('--ink-3', '#707078'), line: v('--line', 'rgba(11,11,13,.08)'), fill: v('--fill', 'rgba(11,11,13,.045)'), accent: v('--accent', '#EE3A2E'), win: v('--win', '#12753F'), winFill: v('--win-fill', 'rgba(18,117,63,.1)') };
}
function shareFont(ctx, size, weight = 500, track = 0) {
  ctx.font = `${weight} ${size}px ${SHARE_FONT}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${track}px`;
}
function shareRound(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
}
// Text that must fit a width: shrink down to min, then cut with an ellipsis.
function shareFit(ctx, text, maxW, size, min, weight, track = 0) {
  let s = size;
  shareFont(ctx, s, weight, track);
  while (s > min && ctx.measureText(text).width > maxW) { s -= 2; shareFont(ctx, s, weight, track); }
  let t = text;
  while (t.length > 1 && ctx.measureText(t).width > maxW) t = t.slice(0, -2) + '…';
  return { t, s };
}
function shareImg(src) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}
// The app's mark: an ink tile with the football, and the live-red dot.
function shareMark(ctx, x, y, s, T) {
  shareRound(ctx, x, y, s, s, s * 0.3); ctx.fillStyle = T.ink; ctx.fill();
  ctx.save();
  ctx.translate(x + s / 2, y + s / 2); ctx.scale(s / 26, s / 26); ctx.rotate(-35 * Math.PI / 180);
  ctx.beginPath(); ctx.ellipse(0, 0, 7.6, 4.4, 0, 0, Math.PI * 2); ctx.fillStyle = T.surface; ctx.fill();
  ctx.strokeStyle = T.ink; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); for (const lx of [-1.6, 0, 1.6]) { ctx.moveTo(lx, -1.2); ctx.lineTo(lx, 1.2); } ctx.stroke();
  ctx.restore();
  const r = s * 0.16;
  ctx.beginPath(); ctx.arc(x + s - r * 0.4, y + r * 0.4, r + s * 0.06, 0, Math.PI * 2); ctx.fillStyle = T.bg; ctx.fill();
  ctx.beginPath(); ctx.arc(x + s - r * 0.4, y + r * 0.4, r, 0, Math.PI * 2); ctx.fillStyle = T.accent; ctx.fill();
}
// Book logo (same-origin PNG, on white like the slip tiles) or the slip's monogram.
async function shareBookIcon(ctx, key, name, x, y, s, T) {
  const icon = key && typeof BOOK_ICON !== 'undefined' && BOOK_ICON.has(key) ? await shareImg(`icons/books/${key}.png`) : null;
  shareRound(ctx, x, y, s, s, s * 0.28);
  if (icon) {
    ctx.save(); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.clip();
    ctx.drawImage(icon, x, y, s, s);
    ctx.restore();
    return;
  }
  ctx.fillStyle = T.fill; ctx.fill();
  const mono = /^other$/i.test(name) ? '…' : (name || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
  shareFont(ctx, s * 0.38, 650, 1); ctx.fillStyle = T.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(mono, x + s / 2, y + s / 2 + 1);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

// ------------------------------------------------------------ what the card says
function shareModel(b) {
  const leg0 = b.legs[0];
  const single = b.legs.length === 1;
  const g = single ? gameById(leg0.gid) : null;
  const [awayAb, homeAb] = String(leg0.matchup || '').split(' @ ');
  const bk = S.books.find((x) => x.name === b.book || x.short === b.book || x.key === b.book);
  const when = (iso) => (iso ? `${new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${timeLabel(iso).replace(/\u00a0/g, ' ')}` : '');
  const clvTxt = (l) => l ? integrityShort(l) : '';
  const finalTxt = (l) => (l?.final ? `Final · ${l.matchup ? `${shareAwayAb(l)} ${l.final.a}, ${shareHomeAb(l)} ${l.final.h}` : `${l.final.a}–${l.final.h}`}` : '');
  const pays = toWin(b.stake, b.odds);
  const amount = b.status === 'won' ? `Stake ${fmtMoney(b.stake)} · Paid ${fmtMoney(Math.round((b.stake + (b.net ?? pays ?? 0)) * 100) / 100)}`
    : b.status === 'open' ? `Stake ${fmtMoney(b.stake)} · To win ${fmtMoney(Math.round((pays || 0) * 100) / 100)}`
    : b.status === 'push' || b.status === 'void' ? `Stake ${fmtMoney(b.stake)} · Returned` : `Stake ${fmtMoney(b.stake)}`;
  return {
    status: SHARE_STATUS[b.status] || 'Open', st: b.status,
    kind: single ? (typeof MKT_NAME !== 'undefined' && MKT_NAME[leg0.mkt]) || 'Straight bet' : 'Parlay',
    pick: single ? leg0.label : `${b.legs.length}-leg parlay`,
    odds: fmtOdds(b.odds),
    bookKey: bk?.key || '', book: b.book || '',
    matchup: g ? `${g.away.short} @ ${g.home.short}` : single ? (awayAb && homeAb ? `${awayAb} @ ${homeAb}` : leg0.matchup || '') : '',
    date: single ? when(leg0.start || g?.start) : '',
    final: single && b.status !== 'open' ? finalTxt(leg0) : '',
    clv: single ? clvTxt(leg0) : '',
    legs: single ? [] : b.legs.map((l) => ({ label: l.label, odds: fmtOdds(l.odds), sub: [l.matchup, l.final ? `${l.final.a}–${l.final.h}` : when(l.start)].filter(Boolean).join(' · '), state: SHARE_LEG_STATE[l.state] || '', won: l.state === 'won' && b.status === 'won' })), // green only on a winning ticket
    amount,
    placed: b.placed ? new Date(b.placed).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '',
  };
}
const shareAwayAb = (l) => String(l.matchup || '').split(' @ ')[0] || 'Away';
const shareHomeAb = (l) => String(l.matchup || '').split(' @ ')[1] || 'Home';

// ------------------------------------------------------------ the image
async function shareDraw(b, withAmount) {
  try { await Promise.all([document.fonts.load(`650 96px ${SHARE_FONT}`), document.fonts.load(`500 32px ${SHARE_FONT}`)]); } catch { /* system font fallback */ }
  try { await document.fonts.ready; } catch { /* fine */ }
  const T = shareTokens();
  const M = shareModel(b);
  const cv = document.createElement('canvas');
  cv.width = SHARE_W; cv.height = SHARE_H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = T.bg; ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  const P = SHARE_P;

  // header: mark + name, status pill on the right
  shareMark(ctx, P, P, 84, T);
  shareFont(ctx, 44, 650, -0.8); ctx.fillStyle = T.ink; ctx.fillText('Pick Six', P + 108, P + 57);
  const pill = { won: [T.winFill, T.win], lost: [T.fill, T.ink2], push: [T.fill, T.ink], void: [T.fill, T.ink2] }[M.st] || [T.surface, T.ink];
  shareFont(ctx, 34, 600, 0);
  const pw = ctx.measureText(M.status).width + 64;
  shareRound(ctx, SHARE_W - P - pw, P + 6, pw, 72, 36); ctx.fillStyle = pill[0]; ctx.fill();
  ctx.fillStyle = pill[1]; ctx.fillText(M.status, SHARE_W - P - pw + 32, P + 54);

  // the ticket
  const cx = P, cy = 208, cw = SHARE_W - 2 * P, ch = 1000;
  shareRound(ctx, cx, cy, cw, ch, 56); ctx.fillStyle = T.surface; ctx.fill();
  const x0 = cx + 64, iw = cw - 128;
  let y = cy + 104;
  shareFont(ctx, 34, 500, 0); ctx.fillStyle = T.ink2; ctx.fillText(M.kind, x0, y);
  y += 118;
  const pk = shareFit(ctx, M.pick, iw, 104, 60, 650, -3);
  ctx.fillStyle = T.ink; ctx.fillText(pk.t, x0, y);
  y += 88;
  shareFont(ctx, 64, 600, -1.5); ctx.fillStyle = T.ink2; ctx.fillText(M.odds, x0, y);

  // book
  y += 60;
  const bs = 88;
  if (M.book) {
    await shareBookIcon(ctx, M.bookKey, M.book, x0, y, bs, T);
    const bt = shareFit(ctx, M.book, iw - bs - 28, 40, 28, 600, -0.4); ctx.fillStyle = T.ink; ctx.fillText(bt.t, x0 + bs + 28, y + bs / 2 + 14);
    y += bs;
  } else y += 8;

  // divider
  y += 52;
  ctx.fillStyle = T.line; ctx.fillRect(x0, y, iw, 2);
  y += 2;

  if (M.legs.length) {
    // As many legs as fit above the amount line (or the card's bottom); the rest become "and N more legs".
    const limit = cy + ch - (withAmount ? 150 : 48);
    const n = M.legs.length;
    let max = n;
    while (max > 1 && y + 12 + max * 120 + (max < n ? 56 : 0) > limit) max--;
    y += 12;
    for (const l of M.legs.slice(0, max)) {
      y += 60;
      const right = [l.state, l.odds].filter(Boolean).join('  ');
      shareFont(ctx, 34, 600, 0);
      const rw = ctx.measureText(right).width;
      const lt = shareFit(ctx, l.label, iw - rw - 32, 38, 28, 600, -0.4);
      ctx.fillStyle = T.ink; ctx.fillText(lt.t, x0, y);
      shareFont(ctx, 34, 600, 0); ctx.textAlign = 'right';
      if (l.state) {
        const ow = l.odds ? ctx.measureText(`  ${l.odds}`).width : 0;
        ctx.fillStyle = l.won ? T.win : T.ink2; ctx.fillText(l.state, x0 + iw - ow, y);
        ctx.fillStyle = T.ink2; if (l.odds) ctx.fillText(`  ${l.odds}`, x0 + iw, y);
      } else { ctx.fillStyle = T.ink2; ctx.fillText(l.odds, x0 + iw, y); }
      ctx.textAlign = 'left';
      y += 44;
      const st = shareFit(ctx, l.sub, iw, 28, 22, 500, 0); ctx.fillStyle = T.ink2; ctx.fillText(st.t, x0, y);
      y += 16;
    }
    if (n > max) { y += 48; shareFont(ctx, 30, 500, 0); ctx.fillStyle = T.ink2; ctx.fillText(`and ${plural(M.legs.length - max, 'more leg')}`, x0, y); }
  } else {
    y += 84;
    const mu = shareFit(ctx, M.matchup, iw, 48, 32, 600, -0.8); ctx.fillStyle = T.ink; ctx.fillText(mu.t, x0, y);
    if (M.date) { y += 56; shareFont(ctx, 34, 500, 0); ctx.fillStyle = T.ink2; ctx.fillText(M.date, x0, y); }
    const facts = [M.final, M.clv].filter(Boolean);
    for (const f of facts) { y += 64; const ft = shareFit(ctx, f, iw, 36, 26, 500, 0); ctx.fillStyle = T.ink; ctx.fillText(ft.t, x0, y); }
  }
  if (withAmount) {
    const ay = cy + ch - 72;
    ctx.fillStyle = T.line; ctx.fillRect(x0, ay - 70, iw, 2);
    const at = shareFit(ctx, M.amount, iw, 38, 26, 600, -0.4); ctx.fillStyle = T.ink; ctx.fillText(at.t, x0, ay);
  }

  // footer
  shareFont(ctx, 30, 500, 0); ctx.fillStyle = T.ink2;
  ctx.fillText(`Logged on Pick Six${M.placed ? ` · ${M.placed}` : ''}`, P, SHARE_H - 84);
  shareFont(ctx, 26, 500, 0); ctx.fillStyle = T.ink3;
  ctx.fillText('21+. Gambling problem? Call 1-800-GAMBLER.', P, SHARE_H - 40);
  return cv;
}

// ------------------------------------------------------------ the sheet
function shareAlt(b, withAmount) {
  const M = shareModel(b);
  return [`Pick Six bet card: ${M.pick} ${M.odds}`, M.book, M.matchup, M.date, M.status, M.final, M.clv, withAmount ? M.amount : ''].filter(Boolean).join('. ').replace(MINUS, 'minus ');
}
const shareKit = () => (typeof BoardPortfolioView !== 'undefined' ? BoardPortfolioView.share : null);
// The words and link that travel with the picture (Messages, Mail, the system share sheet, the clipboard).
function shareWords(b, withAmount, withUrl = true) {
  const M = shareModel(b), K = shareKit();
  const url = withUrl ? S.sheet?.link || `${location.origin}/nfl/` : '';
  const f = { pick: M.pick, odds: M.odds, book: M.book, matchup: M.matchup, date: M.date, status: M.st === 'open' ? '' : M.status, amount: withAmount ? M.amount : '', url };
  return K ? K.text(f) : [M.pick + ' ' + M.odds, M.matchup, url].filter(Boolean).join('\n');
}
function shareSheetHTML() {
  const s = S.sheet, K = shareKit();
  const can = !!K?.canShare();
  return `<h2 id="dlgTitle">Share this bet</h2>
    <p class="lede">A picture of your ticket and a link that shows it, like sharing a song. Amounts stay off unless you add them.</p>
    <div class="share-prev"><img id="shareImg" alt="" width="${SHARE_W}" height="${SHARE_H}"></div>
    <button type="button" class="share-sw" role="switch" aria-checked="${!!s.amt}" data-share-amt><span>Include amount</span><i aria-hidden="true"></i></button>
    <div class="row-btns share-btns">${can ? `<button class="btn" type="button" data-share-go disabled>${ICON.share}Share</button>` : ''}${K?.canCopyImage() ? `<button class="btn${can ? ' ghost' : ''}" type="button" data-share-copy-img disabled>Copy image</button>` : ''}<a class="btn ghost" id="shareSave" download="pick-six-bet.png" aria-disabled="true">Save image</a></div>
    <div class="row-btns share-btns share-send">${K?.canCopyText() ? '<button class="btn ghost" type="button" data-share-copy-link disabled>Copy link</button><button class="btn ghost" type="button" data-share-copy-txt>Copy text</button>' : ''}<a class="btn ghost" id="shareMail" href="#">Email</a><a class="btn ghost" id="shareSms" href="#">Message</a></div>
    <p class="err" id="shareErr" role="status" aria-live="polite"></p>`;
}
function shareLinks() {
  const b = S.bets.find((x) => x.id === S.sheet?.id), K = shareKit();
  if (!b || !K) return;
  const t = shareWords(b, !!S.sheet.amt);
  const m = $('#shareMail'), x = $('#shareSms');
  if (m) m.href = K.mailto(t, `My bet: ${shareModel(b).pick}`);
  if (x) x.href = K.sms(t);
}
async function shareRender() {
  const s = S.sheet;
  if (s?.kind !== 'share') return;
  const b = S.bets.find((x) => x.id === s.id);
  if (!b) return;
  const seq = ++shareSeq;
  const cv = await shareDraw(b, !!s.amt);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  if (seq !== shareSeq || S.sheet?.kind !== 'share' || !blob) return;
  if (shareUrl) URL.revokeObjectURL(shareUrl);
  shareUrl = URL.createObjectURL(blob);
  shareFile = new File([blob], 'pick-six-bet.png', { type: 'image/png' });
  const img = $('#shareImg');
  if (img) { img.src = shareUrl; img.alt = shareAlt(b, !!s.amt); }
  const save = $('#shareSave');
  if (save) { save.href = shareUrl; save.removeAttribute('aria-disabled'); }
  // Share works either way: with the picture where the browser can take files, else with the words and a link.
  const go = $('[data-share-go]');
  if (go) go.disabled = false;
  const ci = $('[data-share-copy-img]');
  if (ci) ci.disabled = false;
  shareLinks();
  shareMakeLink(b, blob);
}
// One share link per picture (the amount switch makes a new picture). Made as soon as the picture is ready, so a tap on
// Share, Message or Email already has it (Safari only opens the share sheet straight from the tap).
async function shareMakeLink(b, blob) {
  const K = shareKit(), s = S.sheet, key = `${b.id}|${!!s.amt}`;
  if (!K?.link || s.linkKey === key) return;
  s.linkKey = key; s.link = null;
  const url = await K.link({ blob, sport: 'nfl', title: `${shareModel(b).pick} ${shareModel(b).odds}`.trim(), text: shareWords(b, !!s.amt, false) });
  if (S.sheet !== s || s.linkKey !== key) return;
  s.link = url;
  const cl = $('[data-share-copy-link]');
  if (cl) cl.disabled = !url;
  shareLinks();
}
function shareOpen(id) {
  if (!S.bets.some((x) => x.id === id)) return;
  S.sheet = { kind: 'share', id, amt: false };
  $('#dlgBody').innerHTML = shareSheetHTML();
  showSheet('share', true);
  const box = $('#dlgIn');
  if (box) box.scrollTop = 0;
  shareLinks();
  shareRender();
}
const shareSay = (msg) => { const er = $('#shareErr'); if (er) er.textContent = msg; };

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-share-bet], [data-share-amt], [data-share-go], [data-share-copy-img], [data-share-copy-txt], [data-share-copy-link], #shareSave, #shareMail, #shareSms');
  if (!t) return;
  if (t.dataset.shareBet) { ev.preventDefault(); ev.stopPropagation(); shareOpen(t.dataset.shareBet); return; }
  if (S.sheet?.kind !== 'share') return;
  if (t.dataset.shareAmt !== undefined) {
    S.sheet.amt = !S.sheet.amt;
    t.setAttribute('aria-checked', String(S.sheet.amt));
    shareLinks();
    shareRender();
    return;
  }
  if (t.id === 'shareSave') { if (!shareUrl) ev.preventDefault(); return; }
  if (t.id === 'shareMail' || t.id === 'shareSms') { shareLinks(); return; }   // plain links: Mail / Messages open with the words
  const K = shareKit(), b = S.bets.find((x) => x.id === S.sheet.id);
  if (!K || !b) return;
  if (t.dataset.shareGo !== undefined) {
    const link = S.sheet.link;
    const r = await K.send({ file: shareFile, title: 'My bet', text: shareWords(b, !!S.sheet.amt, !link), url: link || `${location.origin}/nfl/`, preferLink: !!link });
    if (r === 'failed' || r === 'unsupported') shareSay('Couldn’t open sharing here. Copy or save the image instead.');
    return;
  }
  if (t.dataset.shareCopyImg !== undefined) {
    if (!shareFile) return;
    shareSay(await K.copyImage(shareFile) ? 'Image copied. Paste it into Messages, Mail or a chat.' : 'Couldn’t copy the image here. Save it instead.');
    return;
  }
  if (t.dataset.shareCopyLink !== undefined) { if (S.sheet.link) shareSay(await K.copyText(S.sheet.link) ? 'Link copied. It shows this card when you paste it into Messages or a chat.' : 'Couldn’t copy the link here.'); return; }
  if (t.dataset.shareCopyTxt !== undefined) shareSay(await K.copyText(shareWords(b, !!S.sheet.amt)) ? 'Text copied.' : 'Couldn’t copy the text here.');
});
$('#dlg').addEventListener('close', () => { shareSeq++; if (shareUrl) { URL.revokeObjectURL(shareUrl); shareUrl = null; } shareFile = null; });

;
/* js/limits.js */
'use strict';
/* Pick Six — Play limits (Tools). Optional daily and weekly limits on the total stake you log, off by default
   and stored on this device only. When saving a bet would take you past one, the slip says so plainly and the Save
   button becomes "Save anyway"; a second tap saves. Nothing is ever blocked. My bets shows "This week: $X of your
   $Y limit" while a limit is set. "Take a break" hides Edge Finder's entry on Live and its marks and filter on the
   board until you turn it off or the date you picked has passed (up to 30 days).
   Hooks: renderTools/updateTools (limCard, limPaint), renderBets (limBetsLine), saveBet (limGate), and limBreak()
   checks in renderLive, passes() and pxCell (views.js). */

const LIM_DEF = { day: 0, week: 0, brk: false, until: 0 };
const LIM_MAX_DAYS = 30;
let limCache = null;

function limCfg() {
  if (limCache) return limCache;
  const c = { ...LIM_DEF, ...(store.get('limits', null) || {}) };
  c.day = Number(c.day) > 0 ? Number(c.day) : 0;
  c.week = Number(c.week) > 0 ? Number(c.week) : 0;
  c.brk = !!c.brk;
  c.until = Number(c.until) > 0 ? Number(c.until) : 0;
  return (limCache = c);
}
function limSet(patch) {
  const c = { ...limCfg(), ...patch };
  store.set('limits', c);
  limCache = null;
  limPaint();
  invalidate();
}
// True while a break is on. Called for every price on the board, so it only reads the cached settings.
function limBreak() {
  const c = limCfg();
  return c.brk && (!c.until || Date.now() < c.until);
}

// ------------------------------------------------------------ what's been logged
const limDayStart = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const limWeekStart = (t = Date.now()) => { const d = new Date(limDayStart(t)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }; // Monday
function limLogged(since) {
  let sum = 0;
  for (const b of S.bets) {
    if (b.status === 'void') continue;
    const t = Date.parse(b.placed) || b.created || 0;
    if (t >= since) sum += Number(b.stake) || 0;
  }
  return sum;
}
const limMoney = (n) => fmtMoney(Math.round(n * 100) / 100);

// ------------------------------------------------------------ the slip: a calm notice, then "Save anyway"
function limOver(stake) {
  const c = limCfg();
  const out = [];
  if (!(stake > 0)) return out;
  if (c.day) { const to = limLogged(limDayStart()) + stake; if (to > c.day) out.push(`This would take you to ${limMoney(to)} logged today, past your ${limMoney(c.day)} daily limit.`); }
  if (c.week) { const to = limLogged(limWeekStart()) + stake; if (to > c.week) out.push(`This would take you to ${limMoney(to)} logged this week, past your ${limMoney(c.week)} limit.`); }
  return out;
}
// Called by saveBet() after the slip checks out. Returns true to save now.
function limGate() {
  const sl = S.sheet?.slip;
  if (!sl) return true;
  const msgs = limOver(sl.stake);
  if (!msgs.length) { $('#limNote')?.remove(); return true; }
  if ($('#limNote') && sl.limAck === sl.stake) return true; // second tap, same amount: save
  sl.limAck = sl.stake;
  limNotice(msgs);
  return false;
}
function limNotice(msgs) {
  let n = $('#limNote');
  const btns = $('#slBtns');
  if (!btns) return;
  if (!n) { n = document.createElement('p'); n.id = 'limNote'; n.className = 'lim-note'; n.setAttribute('role', 'status'); btns.parentNode.insertBefore(n, btns); }
  n.textContent = msgs.join(' ');
  limSaveLabel();
}
function limSaveLabel() {
  const b = $('#slBtns [data-savebet]');
  if (b && $('#limNote')) b.textContent = 'Save anyway';
}
// Typing a new stake redraws the slip's buttons (updateSlipCalc); keep or clear the notice to match.
function limSlipSync() {
  const sl = S.sheet?.slip;
  if (!sl || !$('#limNote')) return;
  if (sl.stake !== sl.limAck) { $('#limNote').remove(); sl.limAck = null; return; }
  limSaveLabel();
}

// ------------------------------------------------------------ My bets
function limBetsLine() {
  const c = limCfg();
  if (!c.day && !c.week) return '';
  const parts = [];
  if (c.day) parts.push(`Today: <b class="num">${esc(limMoney(limLogged(limDayStart())))}</b> of your ${esc(limMoney(c.day))} limit`);
  if (c.week) parts.push(`This week: <b class="num">${esc(limMoney(limLogged(limWeekStart())))}</b> of your ${esc(limMoney(c.week))} limit`);
  return `<div class="lim-line"><span>${parts.join('<span class="lim-sep" aria-hidden="true"> · </span>')}</span><button type="button" class="k-link" data-lim-settings aria-label="Change play limits in Tools">Limits</button></div>`;
}

// ------------------------------------------------------------ the Tools card
const limDateStr = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function limCard() {
  const today = limDateStr(Date.now());
  const max = limDateStr(Date.now() + LIM_MAX_DAYS * 864e5);
  return `<div class="card tool lim" id="limTool">
    <h3>Play limits</h3>
    <p>Optional limits on how much you log. If a bet would take you past one, the slip mentions it before you save, and you can still save. Leave a box empty for no limit. Saved on this device.</p>
    <div class="fgrid">
      <label class="fld">Daily limit ($)<input class="inp" id="limDay" inputmode="decimal" autocomplete="off" placeholder="None"></label>
      <label class="fld">Weekly limit ($)<input class="inp" id="limWeek" inputmode="decimal" autocomplete="off" placeholder="None"></label>
    </div>
    <div class="lim-now" id="limNow" aria-live="polite"></div>
    <button type="button" class="lim-sw" role="switch" id="limBrk" aria-checked="false" aria-describedby="limBrkSub" data-lim-break><span><b>Take a break</b><span id="limBrkSub">Hides Edge Finder on Live and its marks on the board.</span></span><i aria-hidden="true"></i></button>
    <div class="lim-until" id="limUntilBox">
      <label class="fld">Until (optional)<input class="inp" id="limUntil" type="date" min="${today}" max="${max}"></label>
      <p class="lim-until-s" id="limUntilS"></p>
    </div>
  </div>`;
}
function limPaint() {
  const card = $('#limTool');
  if (!card) return;
  let c = limCfg();
  if (c.brk && c.until && Date.now() >= c.until) { store.set('limits', { ...c, brk: false, until: 0 }); limCache = null; c = limCfg(); } // the break ran its course
  const set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };
  set('#limDay', c.day ? String(c.day) : '');
  set('#limWeek', c.week ? String(c.week) : '');
  $('#limNow').innerHTML = `Logged today <b class="num">${esc(limMoney(limLogged(limDayStart())))}</b> · this week <b class="num">${esc(limMoney(limLogged(limWeekStart())))}</b> <span class="faint">(weeks start Monday)</span>`;
  const on = limBreak();
  $('#limBrk').setAttribute('aria-checked', String(on));
  $('#limUntilBox').hidden = !on;
  set('#limUntil', c.until ? limDateStr(c.until - 1) : '');
  $('#limUntilS').textContent = on ? (c.until ? `On through ${new Date(c.until - 1).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}. Turn it off any time.` : 'On until you turn it off.') : '';
}

// ------------------------------------------------------------ wiring
document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'limDay' || id === 'limWeek') {
    const raw = String(ev.target.value).replace(/[^\d.]/g, '');
    const v = raw === '' ? 0 : Number(raw);
    if (Number.isFinite(v)) limSet({ [id === 'limDay' ? 'day' : 'week']: v > 0 ? v : 0 });
    return;
  }
  if (id === 'slStake' || id === 'slOdds' || id === 'slLine') setTimeout(limSlipSync, 0); // after the slip redraws its buttons
});
document.addEventListener('change', (ev) => {
  if (ev.target.id !== 'limUntil') return;
  const v = ev.target.value; // YYYY-MM-DD, local
  if (!v) { limSet({ until: 0 }); return; }
  const [y, m, d] = v.split('-').map(Number);
  const end = new Date(y, m - 1, d + 1).getTime(); // through the end of that day
  const cap = limDayStart() + (LIM_MAX_DAYS + 1) * 864e5;
  limSet({ until: clamp(end, limDayStart() + 864e5, cap) });
});
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-lim-break], [data-lim-settings]');
  if (!t) return;
  if (t.dataset.limBreak !== undefined) {
    const on = limBreak();
    limSet(on ? { brk: false, until: 0 } : { brk: true, until: 0 });
    toastText(on ? 'Break over. Edge Finder is back.' : 'Break on. Edge Finder is hidden until you turn this off.');
    return;
  }
  ev.preventDefault();
  if (S.sheet) closeSheet();
  setTab('tools');
  requestAnimationFrame(() => $('#limTool')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
});
window.addEventListener('storage', (ev) => { if (ev.key === 'ps.limits') { limCache = null; invalidate(); } }); // another tab changed them

;
/* js/vas.js */
'use strict';
/* Pick Six — VAS: the pre-armed branch tree, and the live price trigger. NFL only.

   WHAT THIS IS. Every game gets a tree you can read before kickoff: three vector rows (Personnel,
   Context, Fundamental — marked ✓ / ⚠ / –, never a number and never a tier), then the IF/THEN branches
   those vectors imply. A branch names a condition to watch and a market to price when it happens.

   WHAT THIS IS NOT. It never predicts. A full backtest showed the predictive model does not beat the
   closing line, so there is no win probability here, no tier, no confidence score. The only number that
   ever appears is a MEASURED gap: a price a book is hanging against the sharp no-vig price from Pinnacle
   or Circa. That is arithmetic. Everything else on the screen is factual game state — quarter and clock,
   down and distance, field position, possession, timeouts, quarterback status, wind, and where the
   number sits relative to the key numbers 3 and 7.

   THREE STATES, AND ONLY THE LAST CARRIES A NUMBER.
     ARMED     the condition has not happened. One quiet line.
     WATCHING  the condition IS true, but nothing can be measured — says which, in words.
     FIRED     the condition is true AND a bettable price is off a fresh sharp number. Card with the
               gap, the limit and a stake.
     VOID      a quarterback on that side is listed out. Outranks everything, carries no number.

   THE QUIET STATE IS THE PRODUCT. Measured on a full Sunday: the honest pregame rule produced zero
   cards in thirteen consecutive scans of an eighteen-game board (3,916 prices), and the honest live rule
   with its freshness gate produced about zero. This is built so that hours of nothing look intended,
   because they are. The tree is what earns the screen; the card is the rare guest.

   THE LIVE GATES, all ANDed. Any one missing means WATCHING, never FIRED.
     1. The sharp price must be PROVABLY fresh (<= 120s). Pinnacle's guest feed is CDN-cached for up to
        ~15 minutes, so the time we polled it says nothing about the age of the price inside it. Only two
        things count as proof: a true `age` in milliseconds that the server read off the HTTP `age`
        header, or an Action Network live line, whose poll time IS the price's age. Without proof we do
        not fire. Firing against a stale sharp number is the worst failure this feature can have.
     2. SAME NUMBER ONLY. Never model between two live numbers: SIGMA and EDGE_TOTAL_SD are full-game
        constants and applied to a remaining-game line they invent EV out of nothing. A whole-number live
        line is skipped too, because its push cannot be priced without that same model.
     3. The gap must be >= 3%. The live noise floor is wider than pregame.
     4. The live market must not contradict it: the same price scored against the live consensus must
        still be >= 0. Without this gate, four out of five live "edges" against Pinnacle are lag.
     5. Price-shape guards: no moneyline longer than +500 or shorter than −300, and nothing above 12%.
     6. The stake is min(quarter Kelly, Pinnacle's live limit), and the limit is printed. Live limits run
        around $2,000–$5,000 against $100,000 pregame. Never print a stake nobody can bet.

   WHAT THIS FILE EXPORTS (plain globals; the app uses no modules):
     vasTriggers(g)   the tree. Returns an Array of branches, ranked void → fired (by gap) → watching →
                      armed, and that same array also carries .vectors and .branches so either shape in
                      the build contract works. vasTree(g) is the {vectors, branches} alias.
     vasCard(g, t)    HTML for ONE trigger card.
     vasPanel(g)      HTML for one game's VAS block: vectors, tree, context, measured edge.
     vasLiveStrip()   HTML for the ranked live trigger list, or '' when nothing qualifies.
   Every class name is prefixed vas- and styled in public/vas.css.

   INPUTS IT WILL USE IF THE SERVER EVER SENDS THEM, and degrades without:
     g.live[book].age    true age of that live price in ms (read from the HTTP `age` header)
     g.live.pin          Pinnacle's live child matchup, once lib/pinnacle.js stops skipping parentId
     g.pinLiveLimit      Pinnacle's live maxRiskStake. g.pinLimit is NOT used on a live game: the server
                         keeps the last PREGAME limit there, and showing $100,000 on a live card is a lie.
*/

// ------------------------------------------------------------ thresholds, all measured (see VAS.md)
const VAS_SHARP = ['pin', 'circa'];   // the sharp anchors, in order of preference
const VAS_LIVE_FRESH = 120e3;         // gate 1
const VAS_LIVE_EV = 0.03;             // gate 3, against a sharp book
const VAS_LIVE_EV_PEER = 0.04;        // gate 3, against the peer market: a weaker anchor pays a higher bar
const VAS_PEER_MIN = 3;               // peers required before their median may anchor a fire
const VAS_MAX_HOLD = 0.10;            // a peer holding more than this prices too loosely to inform an anchor
const VAS_ANCHOR_Z = 1;               // how pessimistic the anchor's low bound is (1 sd)
const VAS_SD_FLOOR = 0.0025;          // never claim the books agree to better than a quarter of a point
const VAS_LAG_MS = 45e3;              // a book this far behind a moved market is measurably stale
const VAS_PRE_EV = 0.02;              // pregame fire: above the 99th percentile of a real board
const VAS_PRE_EVMKT = 0.01;           // pregame fire: the rest of the market has to agree
const VAS_EV_CAP = typeof EDGE_MAX === 'number' ? EDGE_MAX : 0.12;
const VAS_ML_LONG = typeof EDGE_ML_LONG === 'number' ? EDGE_ML_LONG : 500;
const VAS_ML_SHORT = -300;            // gate 5: a cent is several EV points on a −450 live favourite
const VAS_KEYS = [3, 7];              // the NFL key numbers
const VAS_WIND = 15;                  // sustained mph
const VAS_GUST = 25;
const VAS_LEAD = 10;                  // Clock branch
const VAS_CLOSE = 3;                  // Shootout branch: "within a field goal"
const VAS_BLOWOUT = 14;               // Backdoor branch
const VAS_SWING_PTS = 7;              // Swing branch: one score
const VAS_SWING_MS = 5 * 60e3;
const VAS_MAX_CARDS = 6;              // hard ceiling on the live strip

const VAS_STATE = { fired: 'FIRED', watching: 'WATCHING', armed: 'ARMED', void: 'VOID' };
const VAS_RANK = { void: 0, fired: 1, watching: 2, armed: 3 };
const VAS_MARK = { ok: '✓', warn: '⚠', none: '–' };
const VAS_MARK_TXT = { ok: 'noted', warn: 'watch this', none: 'no flag' };

// ------------------------------------------------------------ small helpers
const vasReady = () => typeof edgeNoVig === 'function' && typeof sideOf === 'function' && typeof dec === 'function';
const vasFin = (v) => (Number.isFinite(v) ? v : null);
function vasAgo(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} hr`;
}
const vasPct = (ev) => (ev == null ? '' : `${ev >= 0 ? '+' : MINUS}${(Math.abs(ev) * 100).toFixed(1)}%`);
// A pregame row where the book hangs a different number than the sharp book is modelled between the two,
// so it is an estimate and says so — the same "≈" edge.js puts on its own rows.
const vasEvTxt = (e) => `${e && e.est ? '≈ ' : ''}${vasPct(e ? e.ev : null)}`;
const vasTeam = (g, side) => (g?.[side] ? teamName(g[side]) : side);
const vasAbbr = (g, side) => g?.[side]?.abbr || side;

// "Under 44.5", "NE −7.5", "NE ML"
function vasPick(g, mkt, side, line) {
  if (mkt === 't' || mkt === 'h1t') return `${side === 'over' ? 'Over' : 'Under'} ${fmtTot(line)}`;
  if (mkt === 'ml') return `${vasAbbr(g, side)} ML`;
  if (mkt === 'h1s') return `${vasAbbr(g, side)} 1H ${fmtPts(line)}`;
  return `${vasAbbr(g, side)} ${fmtPts(line)}`;
}
const VAS_MKT_TXT = { s: 'spread', t: 'total', ml: 'moneyline', h1s: 'first-half spread', h1t: 'first-half total' };

// The whole point of the key numbers: does one sit between the book's number and the sharp one?
function vasKeyBetween(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const lo = Math.min(Math.abs(a), Math.abs(b)), hi = Math.max(Math.abs(a), Math.abs(b));
  return VAS_KEYS.find((k) => lo <= k && k <= hi && lo !== hi) ?? null;
}
// Where a spread sits relative to 3 and 7 — always true, needs no price.
function vasKeyTxt(v) {
  if (!Number.isFinite(v)) return null;
  const m = Math.abs(v);
  const k = VAS_KEYS.find((x) => Math.abs(m - x) < 0.001);
  if (k) return `the number is on ${k}`;
  const near = VAS_KEYS.find((x) => Math.abs(m - x) <= 0.5);
  return near ? `the number sits just ${m > near ? 'outside' : 'inside'} ${near}` : null;
}

// ------------------------------------------------------------ game state, read straight off the feed
const vasLive = (g) => typeof isLive === 'function' && isLive(g);
const vasPre = (g) => typeof isPre === 'function' && isPre(g);
const vasDead = (g) => !g || g.state === 'off' || (typeof isFinal === 'function' && isFinal(g));
const vasMargin = (g) => (g?.home?.score == null && g?.away?.score == null ? 0 : (g.home.score ?? 0) - (g.away.score ?? 0));
function vasLeader(g) {
  const m = vasMargin(g);
  return m > 0 ? 'home' : m < 0 ? 'away' : null;
}
// Points each side had at the half, from ESPN's line scores. Null until two quarters exist.
function vasHalfMargin(g) {
  const h = g?.home?.q, a = g?.away?.q;
  if (!Array.isArray(h) || !Array.isArray(a) || h.length < 2 || a.length < 2) return null;
  return Math.abs((h[0] ?? 0) + (h[1] ?? 0) - ((a[0] ?? 0) + (a[1] ?? 0)));
}
// Scoring against the number the market set, pro-rated by how much of the game has been played.
function vasPace(g) {
  const total = vasFin(g?.mkt?.t) ?? vasFin(g?.close?.t);
  if (total == null || typeof remaining !== 'function') return null;
  const played = 1 - remaining(g);
  if (!(played > 0.1)) return null;
  const pts = (g.home.score ?? 0) + (g.away.score ?? 0);
  const on = total * played;
  return { pts, total, on: Math.round(on * 10) / 10, ahead: pts > on };
}
// Quarter, clock, down and distance, field position, possession, timeouts. All facts, always available.
function vasSitTxt(g) {
  if (!vasLive(g)) return null;
  if (g.half) return 'Halftime';
  const out = [typeof clockLabel === 'function' ? clockLabel(g) : null];
  const s = g.sit;
  if (s && s.down > 0) {
    const who = g.poss ? vasAbbr(g, g.poss) : null;
    // s.text already names the spot ("2nd & 9 at SF 19"); s.short does not.
    const dd = s.text || [s.short || `${s.down} and ${s.dist}`, s.spot ? `at ${s.spot}` : null].filter(Boolean).join(' ');
    out.push(`${who ? `${who} ball, ` : ''}${dd}${s.rz ? ' · red zone' : ''}`);
  }
  if (s && Array.isArray(s.to) && s.to[0] != null && s.to[1] != null) {
    out.push(`timeouts ${vasAbbr(g, 'home')} ${s.to[0]}, ${vasAbbr(g, 'away')} ${s.to[1]}`);
  }
  return out.filter(Boolean).join(' · ') || null;
}
function vasScoreTxt(g) {
  if (g?.home?.score == null || g?.away?.score == null) return null;
  return `${vasAbbr(g, 'away')} ${g.away.score}, ${vasAbbr(g, 'home')} ${g.home.score}`;
}

// The live number the market is showing, used to name what a branch would price. Never used as "fair".
function vasLiveBooks(g) {
  const out = { ...(g?.live || {}) };
  const pin = g?.livePin || g?.pinLive || null;   // wherever lib/pinnacle.js's live child matchup lands
  if (pin && !out.pin) out.pin = pin;
  return out;
}
function vasLiveNum(g, mkt) {
  const src = vasLiveBooks(g);
  const order = ['cons', 'czr', 'mgm', 'dk', 'fd', ...Object.keys(src)];
  for (const k of order) {
    const L = src[k];
    if (!L || L.m || !quoteCanAct(L, g)) continue;
    const v = mkt === 't' ? L.t : L.s;
    if (v != null) return v;
  }
  return null;
}
// The under's number, live if the market is quoting one, otherwise the number the game opened against.
function vasTotalNow(g) {
  return vasLiveNum(g, 't') ?? vasFin(g?.mkt?.t) ?? vasFin(g?.close?.t) ?? null;
}
function vasSpreadNow(g) {
  return vasLiveNum(g, 's') ?? vasFin(g?.mkt?.s) ?? vasFin(g?.close?.s) ?? null;
}

// ------------------------------------------------------------ the score trail (for the Swing branch)
/* A swing is a fact about the scoreboard, not a probability. We keep the last half hour of margin
   changes per game so "the margin moved 10 points in five minutes" can be stated from real values.
   On a fresh page load the trail is empty, so nothing swings — which is the calm, correct answer. */
const vasTrail = new Map();
function vasNote(g) {
  if (!vasLive(g) || typeof serverNow !== 'function') { if (g && g.id) vasTrail.delete(g.id); return; }
  // A missing score is not a 0-0 tie. Recording one would invent a swing out of a feed hiccup.
  if (g.home?.score == null || g.away?.score == null) return;
  const t = serverNow(), m = vasMargin(g);
  const a = vasTrail.get(g.id) || [];
  const last = a[a.length - 1];
  if (!last || last[1] !== m) a.push([t, m]);
  while (a.length > 60 || (a.length > 1 && t - a[0][0] > 30 * 60e3)) a.shift();
  vasTrail.set(g.id, a);
}
/* De-vigging for the live path. The method itself is shinNoVig() in core.js, where the rest of the odds
   arithmetic lives; this is the anchor's entry point, with the app's older method as the fallback so an
   odd market degrades instead of dropping the game off the board. */
function vasDevig(mkt, oddsA, oddsB) {
  return shinNoVig(oddsA, oddsB) ?? edgeNoVig(mkt, oddsA, oddsB);
}
const vasShin = (a, b) => shinNoVig(a, b);   // kept: the name the rest of this file and its tests use

/* ------------------------------------------------------- the price trail, and which book is behind

   The live edge in this sport is usually a SLOW BOOK. Measured IND@KC, 3rd quarter: the market moved
   80.1%% -> 84.0%% on the home side over ~2.5 minutes while FanDuel never moved off -460. An EV number
   alone cannot tell that apart from a book that simply disagrees — but they are different things, and
   only one of them is an edge you can trust.

   So we keep a short series of each book's no-vig price and one for the market as a whole. If the market
   has moved more recently than a book has, that book is measurably behind, and by how long. That is a
   fact about observed prices, not a forecast, and it is the single most useful thing on a live card:
   a gap at a book that just moved is a disagreement; the same gap at a book that has not moved in two
   minutes is lag, and lag is what closes.

   On a fresh page load every trail is empty, so nothing is "behind" — the calm, correct answer. */
const vasPriceTrail = new Map();            // `${gid}|${book}|${mkt}` -> [[t, p], ...]
const vasPriceKey = (gid, k, mkt) => `${gid}|${k}|${mkt}`;
function vasPushPrice(key, t, p) {
  if (p == null || !(p > 0 && p < 1)) return;
  const a = vasPriceTrail.get(key) || [];
  const last = a[a.length - 1];
  // Ignore sub-point jitter so a book is not credited with "moving" on rounding.
  if (!last || Math.abs(last[1] - p) > 0.002) a.push([t, p]);
  while (a.length > 40 || (a.length > 1 && t - a[0][0] > 20 * 60e3)) a.shift();
  vasPriceTrail.set(key, a);
}
function vasNotePrices(g) {
  if (!vasLive(g) || !vasReady() || typeof serverNow !== 'function') return;
  const src = vasLiveBooks(g);
  const t = serverNow();
  for (const mkt of ['s', 't', 'ml']) {
    const [a, b] = mkt === 't' ? ['over', 'under'] : ['home', 'away'];
    const ps = [];
    for (const k of Object.keys(src)) {
      const L = src[k];
      if (!L || L.m || k === 'open') continue;
      const pa = sideOf(L, mkt, a), pb = sideOf(L, mkt, b);
      if (!pa || !pb || pa.odds == null || pb.odds == null) continue;
      if (!quotePairCanDevig(L,g,mkt)) continue;
    const p = vasDevig(mkt, pa.odds, pb.odds);
      if (p == null || !(p > 0 && p < 1)) continue;
      vasPushPrice(vasPriceKey(g.id, k, mkt), t, p);
      if (k !== 'cons') ps.push(p);
    }
    if (ps.length >= 2) {
      ps.sort((x, y) => x - y);
      const mid = ps.length >> 1;
      vasPushPrice(vasPriceKey(g.id, '__mkt', mkt), t, ps.length % 2 ? ps[mid] : (ps[mid - 1] + ps[mid]) / 2);
    }
  }
  try { vasFoldSpeed(g); } catch { /* a profile is a nicety; never let it break the board */ }
}
/* ------------------------------------------------- how fast each book is, kept across sessions

   `vasResponse` measures a book's speed within one game, which dies on reload. The useful version of
   that number is the one you have BEFORE kickoff: a book that has answered the market at a median of 68
   seconds across forty-odd measured moves is the book to have open when the next score lands. That is a
   fact you can act on ahead of time, which almost nothing else in a live board can claim.

   It accumulates per device in localStorage rather than on the server, deliberately. The server records
   pregame lines per book but live prices only as a consensus, so a shared profile would need a new
   per-book live series in the persistence layer — real work, real data volume, and not something to
   slip in unreviewed. This gets the same number in front of the user now, honestly labelled as this
   device's observations, and the server version can replace it later without changing the display.

   Each market move folds in at most once: the fold key carries the move's timestamp, so re-renders and
   reloads cannot count the same response twice. */
const VAS_SPEED_KEY = 'bookspeed';
const VAS_SPEED_MAX = 60;          // samples kept per book
const vasFolded = new Set();

function vasSpeedAll() {
  const v = typeof store !== 'undefined' ? store.get(VAS_SPEED_KEY, {}) : {};
  return v && typeof v === 'object' ? v : {};
}
function vasSpeedOf(k) {
  const a = vasSpeedAll()[k];
  if (!a || !Array.isArray(a.s) || a.s.length < VAS_LAG_MIN_N) return null;
  const v = [...a.s].sort((x, y) => x - y);
  const mid = v.length >> 1;
  return { ms: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, n: v.length };
}
// Fold this game's newly-observed responses into the stored profile. Cheap, idempotent, bounded.
function vasFoldSpeed(g) {
  if (typeof store === 'undefined' || !g) return;
  let all = null;
  for (const k of vasBettable()) {
    for (const mkt of ['ml', 's', 't']) {
      const bk = vasPriceTrail.get(vasPriceKey(g.id, k, mkt));
      const mk = vasPriceTrail.get(vasPriceKey(g.id, '__mkt', mkt));
      if (!bk || !mk || mk.length < 2) continue;
      for (let i = 1; i < mk.length; i++) {
        const tm = mk[i][0];
        if (Math.abs(mk[i][1] - mk[i - 1][1]) < VAS_LAG_MIN_DRIFT) continue;
        const key = `${g.id}|${k}|${mkt}|${tm}`;
        if (vasFolded.has(key)) continue;
        const next = bk.find((x) => x[0] >= tm);
        if (!next) continue;                       // still waiting: fold it when the book answers
        vasFolded.add(key);
        all = all || vasSpeedAll();
        const rec = (all[k] ||= { s: [] });
        rec.s.push(next[0] - tm);
        if (rec.s.length > VAS_SPEED_MAX) rec.s = rec.s.slice(-VAS_SPEED_MAX);
        rec.at = serverNow();
      }
    }
  }
  if (vasFolded.size > 2000) vasFolded.clear();
  if (all) store.set(VAS_SPEED_KEY, all);
}

/* The market's travel since a book stopped tracking it.

   The subtle part: start from the market's last point AT OR BEFORE the book's last move — the value the
   book was still correct about — not the first point after it. Starting after it silently throws away
   the jump that happened in between, which is exactly the jump that made the book stale. */
function vasDriftSince(mk, bookLast) {
  let i = 0;
  for (let j = 0; j < mk.length; j++) if (mk[j][0] <= bookLast) i = j;
  const seg = mk.slice(i);
  return seg.length >= 2 ? seg[seg.length - 1][1] - seg[0][1] : 0;
}

/* How far behind a moved market this book is, in ms — or null when it is keeping up (or we cannot tell).
   Needs a real move on both series, so a quiet market never makes every book look stale. */
function vasLagOf(g, k, mkt) {
  if (!g || typeof serverNow !== 'function') return null;
  const bk = vasPriceTrail.get(vasPriceKey(g.id, k, mkt));
  const mk = vasPriceTrail.get(vasPriceKey(g.id, '__mkt', mkt));
  if (!bk || !mk || bk.length < 1 || mk.length < 2) return null;
  const bookLast = bk[bk.length - 1][0];
  const behind = mk[mk.length - 1][0] - bookLast;
  if (!(behind >= VAS_LAG_MS)) return null;
  const drift = Math.abs(vasDriftSince(mk, bookLast));
  return { ms: behind, pts: drift * 100 };
}
function vasLagTxt(g, k, mkt) {
  const l = vasLagOf(g, k, mkt);
  if (!l) return null;
  const pts = l.pts != null && l.pts >= 0.5 ? `, and the market has moved ${l.pts.toFixed(1)} points since` : '';
  return `${bookName(k)} has not moved in ${vasAgo(l.ms)}${pts}.`;
}
const VAS_TURN = /^(INT|FUM|FUMR|TO)/i;
function vasSwing(g) {
  if (!vasLive(g) || g.home?.score == null || g.away?.score == null) return null;
  const turn = VAS_TURN.test(String(g.lastType || '')) ? String(g.lastType).toUpperCase() : null;
  const a = vasTrail.get(g.id);
  let moved = null;
  if (a && a.length > 1) {
    const t = serverNow(), cut = t - VAS_SWING_MS;
    let base = a[0][1];
    for (const [ts, m] of a) { if (ts <= cut) base = m; }
    const d = a[a.length - 1][1] - base;
    if (Math.abs(d) >= VAS_SWING_PTS) moved = d;
  }
  if (moved == null && !turn) return null;
  return {
    pts: moved == null ? null : Math.abs(moved),
    toward: moved == null ? null : moved > 0 ? 'home' : 'away',
    turnover: turn ? (/^INT/i.test(turn) ? 'interception' : 'fumble') : null,
  };
}

// ------------------------------------------------------------ Personnel: injuries and the QB gate
/* ESPN sends at most five names per team on the game summary, and the summary only exists for the game
   that is open, so this is the headline list and nothing else. Every rendering says so. */
function vasInj(g) {
  const sm = typeof S !== 'undefined' && S.game && S.game.game && S.game.game.id === g?.id ? S.game.summary : null;
  const src = sm && Array.isArray(sm.inj) ? sm.inj : null;
  if (!src) return null;
  const out = { home: [], away: [] };
  for (const t of src) {
    const side = String(t.team) === String(g.home?.id) ? 'home' : String(t.team) === String(g.away?.id) ? 'away' : null;
    if (side) out[side] = (t.rows || []).filter((r) => r && r.name);
  }
  return out.home.length || out.away.length ? out : null;
}
const VAS_OUT = /^(out|injured reserve|ir\b|suspension|suspended)/i;
const VAS_IFFY = /^(doubtful|questionable|probable|day)/i;
// The one hard gate the design keeps: a quarterback listed out voids every branch on that side.
function vasQbGate(g) {
  const inj = vasInj(g);
  if (!inj) return null;
  const out = [], iffy = [];
  for (const side of ['home', 'away']) {
    for (const r of inj[side]) {
      if (String(r.pos || '').toUpperCase() !== 'QB') continue;
      if (VAS_OUT.test(String(r.status || ''))) out.push({ side, ...r });
      else if (VAS_IFFY.test(String(r.status || ''))) iffy.push({ side, ...r });
    }
  }
  return out.length || iffy.length ? { out, iffy } : null;
}

/* ================================================================ WHO IS BEHIND

   The one thing measured on a real Sunday that is both common and useful: books do not move together.
   IND@KC, 3rd quarter - the market went 80.1% -> 84.0% on the home side over about two and a half
   minutes while FanDuel never moved off -460, and Caesars trailed by 4.8 points. That is not rare and it
   is not subtle. It is the ordinary texture of a live board.

   A price that has not caught up is the only kind of live edge a person without a co-located server can
   actually reach, and it announces itself BEFORE it is worth anything: the market moves, and some book
   sits there. This says which book is sitting, for how long, and - the part that makes it actionable -
   WHICH SIDE is still carrying the old number.

   It deliberately stops short of telling anyone to bet. A stale price is not automatically a good price;
   it is an old one, and old can be old in either direction. What this answers is "where should I be
   looking right now", which is a question a board can answer honestly and an EV number cannot.

   Two facts per book, both measured, neither predicted:
     behind   the market has moved more recently than this book has - by how long, and how far it went
     habit    when the market moves, how long this book has taken to follow, over this game so far

   `habit` is the part that is useful before anything happens. A book that has answered the market four
   times at a median of 71 seconds is a book worth having open when the next score lands. */
const VAS_LAG_MIN_DRIFT = 0.005;   // 0.5 probability points: below this the market has not really moved
const VAS_LAG_MIN_N = 2;           // responses needed before a median is worth printing

// When the market moved, how long did this book take to answer? Median over this game.
function vasResponse(gid, k, mkt) {
  const bk = vasPriceTrail.get(vasPriceKey(gid, k, mkt));
  const mk = vasPriceTrail.get(vasPriceKey(gid, '__mkt', mkt));
  if (!bk || !mk || mk.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < mk.length; i++) {
    const tm = mk[i][0];
    if (Math.abs(mk[i][1] - mk[i - 1][1]) < VAS_LAG_MIN_DRIFT) continue;   // the market barely twitched
    const next = bk.find((x) => x[0] >= tm);
    if (next) gaps.push(next[0] - tm);
  }
  if (gaps.length < VAS_LAG_MIN_N) return null;
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  return { ms: gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2, n: gaps.length };
}

/* Which books are behind right now, and on which side. Bettable Nevada books only - a stale number at a
   book you cannot reach is trivia. */
function vasLagRows(g) {
  if (!vasLive(g) || !vasReady() || typeof serverNow !== 'function') return [];
  const src = vasLiveBooks(g);
  const out = [];
  for (const k of vasBettable()) {
    const L = src[k];
    if (!L || L.m || !quoteCanAct(L, g)) continue;
    for (const mkt of ['ml', 's', 't']) {
      const mk = vasPriceTrail.get(vasPriceKey(g.id, '__mkt', mkt));
      const bk = vasPriceTrail.get(vasPriceKey(g.id, k, mkt));
      if (!mk || !bk || mk.length < 2 || !bk.length) continue;
      const bookLast = bk[bk.length - 1][0];
      const behind = mk[mk.length - 1][0] - bookLast;
      const drift = vasDriftSince(mk, bookLast);
      const habit = vasResponse(g.id, k, mkt);
      if (behind < VAS_LAG_MS || Math.abs(drift) < VAS_LAG_MIN_DRIFT) {
        if (habit) out.push({ gid: g.id, book: k, mkt, behind: 0, drift: 0, habit, quiet: true });
        continue;
      }
      /* The direction is the whole point. The trail stores the probability of side A (home, or over).
         If the market drifted UP on A, the lagging book still has A at the older, cheaper number, so A
         is the side still carrying the stale price. Down, and it is the other side. */
      const [A, B] = mkt === 't' ? ['over', 'under'] : ['home', 'away'];
      const side = drift > 0 ? A : B;
      const px = sideOf(L, mkt, side);
      if (!quoteCanAct(L, g, mkt, side) || !quoteSnapshotId(L, mkt, side)) continue;
      out.push({
        gid: g.id, book: k, mkt, side, behind, drift: Math.abs(drift) * 100, habit,
        line: px ? px.line : null, odds: px ? px.odds : null, quiet: false,
      });
    }
  }
  return out.sort((a, b) => (b.drift - a.drift) || (b.behind - a.behind));
}

function vasSideWord(g, mkt, side, line) {
  try { return vasPick(g, mkt, side, line); } catch { return `${side} ${mkt}`; }
}

// One game's lag block, for the game sheet.
function vasLagPanel(g) {
  const rows = vasLagRows(g);
  const live = rows.filter((r) => !r.quiet).slice(0, 4);
  const seen = new Set();
  const habitRows = rows.filter((r) => r.habit).filter((r) => { const k = r.book + r.mkt; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
  if (!live.length && !habitRows.length) return '';
  const lagLi = (r) => `<li class="vas-lag-row">
    <b>${esc(bookName(r.book))}</b>
    <span class="vas-lag-n">${esc(vasAgo(r.behind))} behind</span>
    <span class="vas-lag-d">market moved ${r.drift.toFixed(1)} pts</span>
    ${r.odds != null ? `<span class="vas-lag-s">still ${esc(vasSideWord(g, r.mkt, r.side, r.line))} at ${esc(fmtOdds(r.odds))}</span>` : ''}
  </li>`;
  /* A book that turns with the median is not "following it in 0 seconds" — it is one of the books the
     median is made of. Say that instead of printing a number that reads like a stopwatch error. */
  const habitTxt = (h) => (h.ms < 5000 ? 'moves with the market' : `follows the market in ${vasAgo(h.ms)}`);
  const habitLi = (r) => {
    // Prefer the profile built across sessions once it has seen more than this game has.
    const kept = vasSpeedOf(r.book);
    const use = kept && kept.n > r.habit.n ? kept : r.habit;
    const scope = use === kept ? `over ${plural(use.n, 'move')} on this device` : `over ${plural(use.n, 'market move')} here`;
    return `<li class="vas-lag-row vas-lag-habit">
      <b>${esc(bookName(r.book))}</b>
      <span class="vas-lag-n">${esc(habitTxt(use))}</span>
      <span class="vas-lag-d">${esc(scope)}</span>
    </li>`;
  };
  return `<div class="vas-lag">
    <h4 class="vas-h4">Who is behind</h4>
    ${live.length
      ? `<ul class="vas-lag-list">${live.map(lagLi).join('')}</ul>`
      : '<p class="vas-lag-none">Every book here has kept up with the last move.</p>'}
    ${habitRows.length ? `<ul class="vas-lag-list vas-lag-habits">${habitRows.map(habitLi).join('')}</ul>` : ''}
    <p class="vas-fine">Measured from the prices themselves: how long since each book last moved, against a market that has. A number that has not caught up is old, not automatically good &mdash; it can be old in either direction. This says where to look, never what to back.</p>
  </div>`;
}

/* ------------------------------------------------------------------ the alert

   The board only helps if you are looking at it, and the moment that matters is short: a score lands,
   the market turns, and one book has not. This is the one place VAS reaches out rather than waiting to
   be read.

   It has to be rarer than the board, or it is noise. The board shows anything 45s behind; this waits for
   a full minute behind AND at least a point and a half of market travel. It also fires once per episode,
   never once per render: the dedupe key carries the timestamp of the book's last move, so the moment the
   book finally moves the key changes on its own and the next genuine episode can speak. No timers, no
   cooldown bookkeeping, and nothing to reset when a game ends.

   It obeys the app's existing alert switch (off / my bets and teams / everything) exactly like line-move
   alerts do, because a user who turned alerts down meant it. And the words stay flat: what is behind, by
   how much, which side still has the old number. Never "bet this". */
const VAS_ALERT_BEHIND = 60e3;     // a full minute, against the board's 45s
const VAS_ALERT_DRIFT = 1.5;       // probability points the market travelled meanwhile
const vasAlerted = new Set();

function vasAnnounceLag() {
  if (typeof S === 'undefined' || S.alerts === 'off') return;
  if (typeof toast !== 'function' || typeof cares !== 'function') return;
  let games = [];
  try { games = allGames().filter(vasLive); } catch { return; }
  for (const g of games) {
    if (!cares(g.id)) continue;
    for (const r of vasLagRows(g)) {
      if (r.quiet || r.behind < VAS_ALERT_BEHIND || r.drift < VAS_ALERT_DRIFT) continue;
      const bk = vasPriceTrail.get(vasPriceKey(g.id, r.book, r.mkt));
      const since = bk && bk.length ? bk[bk.length - 1][0] : 0;   // this episode began when the book last moved
      const key = `${g.id}|${r.book}|${r.mkt}|${since}`;
      if (vasAlerted.has(key)) continue;
      vasAlerted.add(key);
      if (vasAlerted.size > 400) vasAlerted.clear();              // bounded; a Sunday never gets close
      const what = r.odds != null ? `${vasSideWord(g, r.mkt, r.side, r.line)} still ${fmtOdds(r.odds)}` : 'its number has not moved';
      const line = `${what} · market moved ${r.drift.toFixed(1)} pts · ${vasAbbr(g, 'away')} @ ${vasAbbr(g, 'home')}`;
      try {
        toast({ logoUrl: g?.home?.logo, kicker: 'Behind the market', title: `${bookName(r.book)} ${vasAgo(r.behind)} behind`, line, open: g.id });
        if (typeof chime === 'function') chime(false);
        if (typeof notify === 'function') notify(`Behind the market: ${bookName(r.book)}`, line, key);
      } catch { /* an alert must never take the tab down */ }
      return;   // one at a time. A board where four things shout at once is a board nobody reads.
    }
  }
}

// The ranked strip across every live game, for the Live tab.
function vasLagStrip() {
  let games = [];
  try { games = allGames().filter(vasLive); } catch { return ''; }
  const rows = [];
  // Keep the trail warm here too. The cards also do this, but they can be gated off, and a lag board
  // whose history only fills when another feature happens to run is a lag board that reads empty.
  for (const g of games) { try { vasNotePrices(g); } catch { /* a bad game must not stop the strip */ } }
  for (const g of games) for (const r of vasLagRows(g)) if (!r.quiet) rows.push({ ...r, g });
  if (!rows.length) return '';
  rows.sort((a, b) => (b.drift - a.drift) || (b.behind - a.behind));
  return `<section class="vas-lagstrip" aria-label="Books behind the market">
    <div class="vas-head"><h3 class="vas-t">Behind the market</h3><span class="vas-sub">measured from the prices, not predicted</span></div>
    <ul class="vas-lag-list">${rows.slice(0, 5).map((r) => `<li class="vas-lag-row">
      <button type="button" class="vas-lag-go" data-open="${esc(r.g.id)}" aria-label="${esc(`${bookName(r.book)} is ${vasAgo(r.behind)} behind in ${vasAbbr(r.g, 'away')} at ${vasAbbr(r.g, 'home')}`)}">
        <span class="vas-lag-gm">${esc(vasAbbr(r.g, 'away'))}@${esc(vasAbbr(r.g, 'home'))}</span>
        <b>${esc(bookName(r.book))}</b>
        <span class="vas-lag-n">${esc(vasAgo(r.behind))} behind</span>
        <span class="vas-lag-d">market moved ${r.drift.toFixed(1)} pts</span>
        ${r.odds != null ? `<span class="vas-lag-s">still ${esc(vasSideWord(r.g, r.mkt, r.side, r.line))} at ${esc(fmtOdds(r.odds))}</span>` : ''}
      </button>
    </li>`).join('')}</ul>
  </section>`;
}

// ------------------------------------------------------------ the sharp price, live
/* edgeFair() reads g.books, which on a live game is PREGAME data. Wiring it up as-is would silently
   cross-check a live price against kickoff lines, so the live anchor is computed here instead. */
function vasTrueAge(g, L, key) {
  const f = quoteFreshness(L, g);
  return { ms: f.age_ms, proven: quoteCanAct(L, g) };
}

function vasFeedAt(g) {
  const at = typeof S !== 'undefined' && S.at ? S.at[g?.wk] : null;
  const v = at && typeof at === 'object' ? at.an : at;
  return Number.isFinite(v) ? v : null;
}
// Pinnacle's live limit only. g.pinLimit is the last PREGAME limit and must never be shown on a live card.
function vasLiveLimit(g, key) {
  if (key !== 'pin') return null;
  const src = vasLiveBooks(g);
  return vasFin(src.pin?.limit) ?? vasFin(g?.pinLiveLimit) ?? null;
}
/* The peer market as an anchor of last resort.

   MEASURED 2026-09-20, IND@KC 3rd quarter: the consensus moved 80.1%% -> 84.0%% on the home side while
   FanDuel sat frozen at -460 for two and a half minutes (6.4 probability points behind) and Caesars lagged
   4.8. Pinnacle quoted no live moneyline at all for that whole window. That is the shape of a live edge in
   this sport: a SLOW BOOK, not a sharp disagreement — and it is invisible to an engine that can only
   measure against Pinnacle.

   This is deliberately not as good as a sharp price and is never presented as one. The median of the other
   live books is a market average that includes soft books, so it pays a higher EV bar (VAS_LIVE_EV_PEER),
   needs VAS_PEER_MIN of them, and reports itself as "the live market", never as a book name.

   `exclude` is the whole point: the book being measured must not be inside its own anchor, or it is being
   compared against a number it helped set. */
function vasPeerFair(g, mkt, exclude) {
  const src = vasLiveBooks(g);
  const [a, b] = mkt === 't' ? ['over', 'under'] : ['home', 'away'];
  const rows = [];
  for (const k of Object.keys(src)) {
    if (k === exclude || k === 'cons' || k === 'open') continue;   // cons is an aggregate: it contains `exclude`
    const L = src[k];
    if (!L || L.m || !quoteCanAct(L, g)) continue;
    const age = vasTrueAge(g, L, k);
    if (!age.proven || !Number.isFinite(age.ms)) continue;   // gate 1 still applies
    const pa = sideOf(L, mkt, a), pb = sideOf(L, mkt, b);
    if (!pa || !pb || pa.odds == null || pb.odds == null) continue;
    if (mkt !== 'ml' && pa.line == null) continue;
    if (!quotePairCanDevig(L,g,mkt)) continue;
    const p = vasDevig(mkt, pa.odds, pb.odds);
    if (p == null || !(p > 0 && p < 1)) continue;
    // A book holding 12% is not quoting a considered price, it is quoting a wide one. De-vigging it
    // produces a number with no information in it, and three of those make a confident-looking anchor
    // out of nothing.
    const h = noVig(pa.odds, pb.odds)?.hold;
    if (Number.isFinite(h) && h > VAS_MAX_HOLD) continue;
    rows.push({ p, line: pa.line, age: age.ms, hold: Number.isFinite(h) ? h : null });
  }
  if (rows.length < VAS_PEER_MIN) return null;
  // Same-number rule: a spread or total anchor is only meaningful among books hanging the SAME line.
  let use = rows;
  if (mkt !== 'ml') {
    const byLine = new Map();
    for (const r of rows) byLine.set(r.line, [...(byLine.get(r.line) || []), r]);
    use = [...byLine.values()].sort((x, y) => y.length - x.length)[0] || [];
    if (use.length < VAS_PEER_MIN) return null;
  }
  const ps = use.map((r) => r.p).sort((x, y) => x - y);
  const mid = ps.length >> 1;
  const med = ps.length % 2 ? ps[mid] : (ps[mid - 1] + ps[mid]) / 2;
  /* How much the anchor itself could be wrong.

     A median of three books is not a fact, it is an estimate, and the books' own disagreement is the
     only honest measure of how good an estimate it is. Spread of 0.2 points across six books and spread
     of 3 points across three books produce the same median and are not remotely the same number — but a
     bare EV figure shows them identically, which is how a tool talks someone into a thin bet.

     Dispersion is the median absolute deviation (robust: one stray book cannot inflate it), scaled to a
     standard deviation, floored so we never claim more precision than the books have earned. The median's
     standard error carries the usual 1.2533 factor. */
  const devs = ps.map((x) => Math.abs(x - med)).sort((x, y) => x - y);
  const dmid = devs.length >> 1;
  const mad = devs.length % 2 ? devs[dmid] : (devs[dmid - 1] + devs[dmid]) / 2;
  const range = (ps[ps.length - 1] - ps[0]) / 2;
  const sd = Math.max(mad * 1.4826, mad > 0 ? 0 : range, VAS_SD_FLOOR);
  const se = (1.2533 * sd) / Math.sqrt(ps.length);
  const clamp = (v) => Math.min(0.999, Math.max(0.001, v));
  return {
    book: 'peer', peer: true, n: use.length, line: mkt === 'ml' ? null : use[0].line, sideA: a,
    p: med, pLo: clamp(med - VAS_ANCHOR_Z * se), pHi: clamp(med + VAS_ANCHOR_Z * se), sd, se,
    spread: (ps[ps.length - 1] - ps[0]) * 100,
    age: Math.max(...use.map((r) => r.age)), limit: null,
  };
}
function vasLiveFair(g, mkt) {
  if (!vasLive(g) || !vasReady() || (mkt !== 's' && mkt !== 't' && mkt !== 'ml')) return null;
  const src = vasLiveBooks(g);
  const [a, b] = mkt === 't' ? ['over', 'under'] : ['home', 'away'];
  for (const k of VAS_SHARP) {
    const L = src[k];
    if (!L || L.m || !quoteCanAct(L, g)) continue;
    const age = vasTrueAge(g, L, k);
    if (!age.proven || !Number.isFinite(age.ms)) continue;   // gate 1
    const pa = sideOf(L, mkt, a), pb = sideOf(L, mkt, b);
    if (!pa || !pb || pa.odds == null || pb.odds == null) continue;
    if (mkt !== 'ml' && pa.line == null) continue;
    if (!quotePairCanDevig(L,g,mkt)) continue;
    const p = vasDevig(mkt, pa.odds, pb.odds);
    if (p == null || !(p > 0 && p < 1)) continue;
    return { book: k, line: pa.line, p, sideA: a, age: age.ms, limit: vasLiveLimit(g, k) };
  }
  return null;
}
// Why there is no live anchor, in words. Silence explained, not silence unexplained.
function vasNoFairTxt(g) {
  const src = vasLiveBooks(g);
  for (const k of VAS_SHARP) {
    const L = src[k];
    if (!L || L.m || !quoteCanAct(L, g)) continue;
    const age = vasTrueAge(g, L, k);
    if (!age.proven) return `${bookName(k)} is quoting, but nothing proves how old that price is — it is not a live feed.`;
    if (Number.isFinite(age.ms) && age.ms > VAS_LIVE_FRESH) return `${bookName(k)}'s live price is ${vasAgo(age.ms)} old — too old to measure against.`;
  }
  const quoting = Object.keys(vasLiveBooks(g)).filter((k) => k !== 'cons' && k !== 'open' && !VAS_SHARP.includes(k));
  const sharp = VAS_SHARP.map((k) => bookName(k)).join(' nor ');
  return quoting.length
    ? `Neither ${sharp} is quoting this game live, so there is no sharp number to measure ${quoting.map(bookName).join(', ')} against.`
    : `Neither ${sharp} is quoting this game live, so there is no sharp number to measure against.`;
}

// The live market as a veto, never as "fair". Same number only.
function vasLiveVeto(g, mkt, side, line, exclude) {
  const src = vasLiveBooks(g);
  const other = { home: 'away', away: 'home', over: 'under', under: 'over' }[side];
  const at = (k) => {
    const L = src[k];
    if (!L || L.m) return null;
    const a = sideOf(L, mkt, side), b = sideOf(L, mkt, other);
    if (!a || !b || a.odds == null || b.odds == null) return null;
    if (mkt !== 'ml' && a.line !== line) return null;
    if (!quotePairCanDevig(L,g,mkt)) return null;
    const p = vasDevig(mkt, a.odds, b.odds);
    return p != null && p > 0 && p < 1 ? p : null;
  };
  // The published consensus is an aggregate we cannot take `exclude` back out of, so a book is partly
  // vetoed by itself. Peers we can actually exclude are worth more here; cons is the fallback.
  const ps = [];
  for (const k of Object.keys(src)) {
    if (k === exclude || k === 'cons' || k === 'open' || VAS_SHARP.includes(k)) continue;
    const p = at(k);
    if (p != null) ps.push(p);
  }
  if (ps.length < 2) {
    const cons = at('cons');
    return cons != null ? { p: cons, from: 'the live market consensus', n: 1 } : null;
  }
  ps.sort((x, y) => x - y);
  const mid = ps.length >> 1;
  return { p: ps.length % 2 ? ps[mid] : (ps[mid - 1] + ps[mid]) / 2, from: `the ${ps.length} other live books`, n: ps.length };
}

// ------------------------------------------------------------ prices that clear the bar
function vasBettable() {
  try { return visibleBooks().filter((b) => b.vegas).map((b) => b.key); } catch { return []; }
}
/* Live. Pure arithmetic against a provably fresh sharp no-vig price at the SAME number, vetoed by the
   live consensus. No model runs anywhere in here: there is no calibrated one for a remaining-game line. */
function vasLiveEdges(g) {
  if (!vasLive(g) || !vasReady()) return [];
  const src = vasLiveBooks(g);
  const books = vasBettable();
  const out = [];
  for (const mkt of ['s', 't', 'ml']) {
    // The sharp anchor is one number for the whole market. The peer anchor is not: it has to be rebuilt
    // for every book, because each book must be left out of the anchor it is measured against.
    const sharp = vasLiveFair(g, mkt);
    // The anchor depends on the book (which one is excluded), never on the side — so it is built once
    // per book here rather than once per book per side.
    for (const k of books) {
      const A = sharp || vasPeerFair(g, mkt, k);
      if (!A || k === A.book) continue;
      const L = src[k];
      if (!L || L.m || !quoteCanAct(L, g)) continue;
      for (const side of mkt === 't' ? ['over', 'under'] : ['home', 'away']) {
        const srcLine = mkt === 'ml' ? null : mkt === 't' ? A.line : side === 'home' ? A.line : -A.line;
        const px = sideOf(L, mkt, side);
      if (!quoteCanAct(L, g, mkt, side) || !quoteSnapshotId(L, mkt, side)) continue;
        if (!px || px.odds == null || Math.abs(px.odds) < 100) continue;
        if (mkt === 'ml') {
          if (px.odds > VAS_ML_LONG || px.odds < VAS_ML_SHORT) continue;          // gate 5
        } else {
          if (px.line == null || px.line !== srcLine) continue;                   // gate 2
          if (Number.isInteger(px.line)) continue;                                // a push we cannot price
        }
        const p = side === A.sideA ? A.p : 1 - A.p;
        // The pessimistic end of the anchor for THIS side: the interval flips with the side.
        const pLo = A.peer && A.pLo != null ? (side === A.sideA ? A.pLo : 1 - A.pHi) : p;
        const d = dec(px.odds);
        if (!(p > 0 && p < 1) || !(d > 1)) continue;
        const ev = p * d - 1;
        const evLo = pLo * d - 1;
        const bar = A.peer ? VAS_LIVE_EV_PEER : VAS_LIVE_EV;                      // gate 3
        if (!(ev >= bar && ev <= VAS_EV_CAP)) continue;                           // gates 3 and 5
        // Gate 3b: the edge has to survive the anchor's own disagreement. If three books spread far
        // enough apart that the pessimistic end of their median is already negative, there is no edge
        // here — there is a wide market, and a wide market is not an opportunity.
        if (A.peer && !(evLo >= 0)) continue;
        const V = vasLiveVeto(g, mkt, side, px.line, k);                          // gate 4
        if (!V) continue;
        const evMkt = V.p * d - 1;
        if (!(evMkt >= 0)) continue;
        out.push({
          live: true, gid: g.id, mkt, side, line: px.line, odds: px.odds, book: k, ev, evMkt, p,
          src: A.book, peer: !!A.peer, peerN: A.n || 0, srcLine, srcAge: A.age, limit: A.limit,
          evLo, anchorSpread: A.spread ?? null, anchorSd: A.sd ?? null,
          lag: vasLagOf(g, k, mkt), veto: V, push: 0,
          // Stake off the pessimistic end of the anchor, never the point estimate. Kelly is famously
          // unforgiving about an overstated p, and a 3-book median is exactly the kind of p that gets
          // overstated. This under-bets slightly when the anchor is sharp and a lot when it is not,
          // which is the correct direction to be wrong in.
          kelly: typeof kellyStake === 'function' ? kellyStake(pLo, px.odds, 0, kellyCfg()) : null,
        });
      }
    }
  }
  return out.sort((x, y) => y.ev - x.ev);
}
/* Pregame. edge.js already does this arithmetic and ships it; all this adds is the corroboration gate
   set that a fired card has to clear. On a real board it returns nothing, most of the time. */
function vasPreEdges(g) {
  if (!vasPre(g) || typeof edgesFor !== 'function') return [];
  return edgesFor(g, true)
    .filter((e) => e.ev >= VAS_PRE_EV && e.ev <= VAS_EV_CAP && e.conf === 'solid' && e.mktN >= 2 && !e.onlyBook && e.evMkt != null && e.evMkt >= VAS_PRE_EVMKT)
    .map((e) => ({
      live: false, gid: g.id, mkt: e.mkt, side: e.side, line: e.line, odds: e.odds, book: e.book,
      ev: e.ev, evMkt: e.evMkt, p: e.p, src: e.src, srcLine: e.srcLine, srcAge: e.srcAge,
      limit: e.srcLimit, push: e.push, est: e.est, keyCrossed: e.keyCrossed, raw: e,
      kelly: typeof kellyStake === 'function' ? kellyStake(e.p, e.odds, e.push, kellyCfg()) : null,
    }))
    .sort((x, y) => y.ev - x.ev);
}
// The quiet list: measured gaps worth knowing about, well under the bar to become a card.
function vasQuiet(g) {
  if (!vasPre(g) || typeof edgesFor !== 'function') return [];
  const min = typeof kellyMinEdge === 'function' ? kellyMinEdge() : 0.01;
  return edgesFor(g).filter((e) => e.ev >= min && e.ev <= VAS_EV_CAP).sort((a, b) => b.ev - a.ev).slice(0, 3);
}

// Stake: never more than the sharpest book will actually take.
function vasStake(e) {
  const k = e && e.kelly;
  if (!k || !(k.pct > 0)) return null;
  const lim = Number.isFinite(e.limit) && e.limit > 0 ? e.limit : null;
  let dollars = k.dollars, held = k.capped ? 'cap' : null;
  if (dollars != null && lim != null && dollars > lim) { dollars = lim; held = 'limit'; }
  return { dollars, pct: k.pct, limit: lim, held };
}
function vasStakeTxt(s) {
  if (!s) return null;
  if (s.dollars == null) return `${(s.pct * 100).toFixed(1)}% of bankroll${s.held === 'cap' ? ' · held to your cap' : ''}`;
  return `${fmtMoney(s.dollars)}${s.held === 'limit' ? ' · held to the live limit' : s.held === 'cap' ? ' · held to your cap' : ''}`;
}

// The anchor's name. `peer` is not a book and must never be printed as one.
function vasSrcName(e) {
  if (!e) return '';
  if (e.peer || e.src === 'peer') return e.peerN ? `the live market (${e.peerN} books)` : 'the live market';
  return typeof bookName === 'function' ? bookName(e.src) : e.src;
}
// ------------------------------------------------------------ why: real values, rendered in words
function vasWhy(g, e) {
  const w = [];
  if (!e) return w;
  const src = vasSrcName(e);
  if (e.live) {
    const age = vasAgo(e.srcAge);
    w.push(e.peer
      ? `Measured against the median of ${e.peerN} other live books, with the cut removed — ${bookName(e.book)} is not in its own anchor. A market median, not a sharp price, so this one clears a higher bar.`
      : `Measured against ${src}'s live price${age ? `, ${age} old` : ''}, with the cut removed.`);
    w.push(e.mkt === 'ml'
      ? `${bookName(e.book)} ${fmtOdds(e.odds)} against ${src}'s two-sided price — no number to model across.`
      : `Same number: ${bookName(e.book)} at ${vasPick(g, e.mkt, e.side, e.line)}, ${src} at ${vasPick(g, e.mkt, e.side, e.srcLine)}.`);
    // What the anchor's own disagreement does to this number. A reader deserves to see the worse end.
    if (e.peer && Number.isFinite(e.evLo)) {
      w.push(e.anchorSpread != null && e.anchorSpread >= 0.1
        ? `Those ${e.peerN} books spread ${e.anchorSpread.toFixed(1)} points apart, and at the pessimistic end of that the price is still ${vasPct(e.evLo)} — the edge survives them disagreeing.`
        : `Those ${e.peerN} books agree closely, and the edge holds at ${vasPct(e.evLo)} even at the cautious end of the anchor.`);
      w.push('The stake below is sized off that cautious end, not the middle.');
    }
    // The most useful line on the card: a gap at a book that has stopped moving is lag, and lag closes.
    if (e.lag) {
      const pts = e.lag.pts != null && e.lag.pts >= 0.5 ? ` while the market moved ${e.lag.pts.toFixed(1)} points` : '';
      w.push(`${bookName(e.book)} has not moved in ${vasAgo(e.lag.ms)}${pts} — this reads as lag, not disagreement.`);
    }
    if (e.veto) w.push(`${e.veto.from.replace(/^the /, 'The ')} reads ${vasPct(e.evMkt)} on the same price, so the market is not contradicting it.`);
    if (e.limit != null) {
      const pre = vasFin(g.pinLimit);
      w.push(`${src} will take ${fmtMoney(e.limit)} on it — that is the whole live limit${pre && pre !== e.limit ? `, against ${fmtMoney(pre)} before kickoff` : ''}.`);
    } else w.push('No live limit published, so there is nothing to say about how much is available.');
  } else {
    if (typeof edgeReadTxt === 'function' && e.raw) w.push(`${edgeReadTxt(e.raw)}.`);
    else w.push(`Measured against ${src}'s price with the cut removed.`);
    const kc = e.keyCrossed ?? vasKeyBetween(e.line, e.srcLine);
    if (kc) w.push(`${kc} sits between ${bookName(e.book)}'s number and ${src}'s.`);
    if (e.evMkt != null) w.push(`The rest of the market reads ${vasPct(e.evMkt)} on the same price.`);
    if (e.limit != null) w.push(`${src} will take ${fmtMoney(e.limit)} on it.`);
    if (typeof edgeCaveats === 'function' && e.raw) for (const c of edgeCaveats(e.raw)) w.push(`${c}.`);
  }
  const sit = vasSitTxt(g);
  if (sit) w.push(sit);
  const score = vasScoreTxt(g);
  if (score && vasLive(g)) w.push(score);
  return w.filter(Boolean);
}
function vasExpires(g, b, e) {
  const bits = [];
  if (b && b.expires) bits.push(b.expires);
  if (e) {
    const moved = e.mkt === 'ml'
      ? `${bookName(e.book)} moves off ${fmtOdds(e.odds)}`
      : `${bookName(e.book)} moves off ${vasPick(g, e.mkt, e.side, e.line)}`;
    bits.push(bits.length ? `It also goes when ${moved}` : `It goes when ${moved}`);
    if (e.live) bits.push(`or when ${bookName(e.src)}'s price ages past ${Math.round(VAS_LIVE_FRESH / 1000)} seconds`);
  }
  return bits.length ? `${bits.join(', ')}.` : '';
}

// ------------------------------------------------------------ the vector rows
function vasVectors(g) {
  const qb = vasQbGate(g);
  const inj = vasInj(g);
  // Personnel — quarterback status and the headline injury list. The QB is the NFL's hard gate.
  let personnel = { mark: 'none', text: 'Nothing notable listed.' };
  if (qb && qb.out.length) {
    personnel = { mark: 'warn', text: qb.out.map((r) => `${vasAbbr(g, r.side)} ${r.name} (QB) ${String(r.status).toLowerCase()}`).join(' · ') };
  } else if (qb && qb.iffy.length) {
    personnel = { mark: 'warn', text: qb.iffy.map((r) => `${vasAbbr(g, r.side)} ${r.name} (QB) ${String(r.status).toLowerCase()}`).join(' · ') };
  } else if (inj) {
    const n = inj.home.length + inj.away.length;
    personnel = { mark: n ? 'ok' : 'none', text: n ? `${plural(n, 'name')} listed, no quarterback among them` : 'Nothing notable listed.' };
  } else {
    personnel = { mark: 'none', text: 'No injury list loaded for this game.' };
  }
  // Context — wind, roof, temperature. Facts about how the game gets played.
  const w = g.wx || null;
  let context = { mark: 'none', text: 'No forecast yet.' };
  if (w && w.dome) context = { mark: 'ok', text: 'Indoors — no wind, no weather.' };
  else if (w && ((w.wind ?? 0) >= VAS_WIND || (w.gust ?? 0) >= VAS_GUST)) {
    context = { mark: 'warn', text: `Wind ${w.wind ?? '—'} mph${w.dir ? ` from the ${w.dir}` : ''}${w.gust != null ? `, gusts ${w.gust}` : ''}` };
  } else if (w && (w.wind != null || w.temp != null)) {
    const bits = [w.wind != null ? `Wind ${w.wind} mph` : null, w.temp != null ? `${w.temp}°F` : null, w.pop != null ? `${w.pop}% rain` : null].filter(Boolean);
    context = { mark: 'none', text: bits.length ? `${bits.join(' · ')} — nothing notable` : 'Nothing notable.' };
  }
  // Fundamental — where the number actually sits. No EPA in this build, and nothing is invented to fill it.
  let fundamental = { mark: 'none', text: 'No priced-in edge to point at.' };
  const sp = vasSpreadNow(g), tot = vasTotalNow(g);
  const kt = vasKeyTxt(sp);
  if (sp != null) {
    const fav = sp < 0 ? 'home' : sp > 0 ? 'away' : null;
    const line = fav ? `${vasAbbr(g, fav)} ${fmtPts(-Math.abs(sp))}` : 'Pick';
    fundamental = { mark: kt ? 'ok' : 'none', text: `${line}${tot != null ? `, total ${fmtTot(tot)}` : ''}${kt ? ` — ${kt}` : ''}` };
  }
  return { personnel, context, fundamental };
}

// ------------------------------------------------------------ the branches
/* Generated per game from measurable state, never authored per game. A branch that can no longer happen
   is not returned at all: a tree of dead branches is exactly the wall of text this design avoids. */
function vasSpecs(g) {
  const live = vasLive(g), pre = vasPre(g);
  const m = vasMargin(g), am = Math.abs(m);
  const lead = vasLeader(g);
  const q = g.period || 0;
  const specs = [];

  // --- QB exit. The one hard gate; it outranks everything and carries no number.
  const qb = vasQbGate(g);
  if (!vasDead(g)) {
    const out = qb && qb.out.length ? qb.out : null;
    specs.push({
      key: 'qb',
      name: 'QB exit',
      voided: !!out,
      met: !!out,
      condition: out
        ? out.map((r) => `${vasAbbr(g, r.side)}: ${r.name} (QB) listed ${String(r.status).toLowerCase()}`).join(' · ')
        : 'A quarterback on either side stops being the passer of record',
      action: out
        ? `Void every ${out.map((r) => vasAbbr(g, r.side)).join(' and ')} side until you know who is taking snaps.`
        : 'Void every side that loses its quarterback.',
      because: ['This gate is a rule, not a read: the sharp price we would measure against was set for a different quarterback.'],
      mkts: [],
      note: 'ESPN lists up to five names per team, so this is the headline list, not the full report.',
      expires: 'It stays until ESPN updates the listing',
    });
  }

  // --- Clock. A double-digit lead after the first quarter means fewer possessions left to score in.
  const clockGone = !live && !pre ? true : live && q >= 4 && (g.secs ?? 900) < 120;
  if (!vasDead(g) && !clockGone) {
    const met = live && q >= 2 && am >= VAS_LEAD;
    const tot = vasTotalNow(g);
    const want = [{ mkt: 't', side: 'under' }];
    if (met && lead) want.push({ mkt: 's', side: lead });
    specs.push({
      key: 'clock',
      name: 'Clock',
      met,
      condition: met
        ? `${vasAbbr(g, lead)} leads by ${am} in the ${quarter(q)}`
        : `Either side leads by ${VAS_LEAD}+ after the first quarter`,
      action: met
        ? `Price the live under${tot != null ? ` ${fmtTot(tot)}` : ''}${lead ? ` and ${vasAbbr(g, lead)} on the live spread` : ''}.`
        : `Price the live under${tot != null ? ` — ${fmtTot(tot)} now` : ''}.`,
      because: ['A double-digit lead leaves fewer possessions to score in. That is a fact about the clock, not a forecast of the score.'],
      mkts: want,
      expires: `It goes if the lead drops under ${VAS_LEAD}, or inside two minutes of the fourth quarter`,
    });
  }

  // --- Shootout. Close at the half with the scoring already ahead of the number.
  const hm = g.half ? am : q >= 3 ? vasHalfMargin(g) : null;
  const pace = vasPace(g);
  const shootDead = live && (q >= 4 || (q >= 3 && hm != null && hm > VAS_CLOSE));
  if (!vasDead(g) && !shootDead) {
    const met = !!(live && hm != null && hm <= VAS_CLOSE && pace && pace.ahead);
    specs.push({
      key: 'shootout',
      name: 'Shootout',
      met,
      condition: met
        ? `Within ${hm} at the half, ${pace.pts} points in against a ${fmtTot(pace.total)} total`
        : `Tied or within ${VAS_CLOSE} at the half with the scoring ahead of the number`,
      action: 'Price the live over.',
      because: [
        ...(met ? [`${pace.on} points was the pace for that number at this point.`] : []),
        'A one-score game at the half keeps both offences throwing and the clock running. That is a fact about the script, not a forecast of the score.',
      ],
      mkts: [{ mkt: 't', side: 'over' }],
      expires: 'It goes at the end of the third quarter, or once the half ends more than a field goal apart',
    });
  }

  // --- Swing. A score or a turnover, and whether the book has caught up yet.
  if (live) {
    const sw = vasSwing(g);
    const bits = [];
    if (sw && sw.pts) bits.push(`the margin moved ${sw.pts} points in the last five minutes`);
    if (sw && sw.turnover) bits.push(`the last play was ${sw.turnover === 'interception' ? 'an' : 'a'} ${sw.turnover}`);
    specs.push({
      key: 'swing',
      name: 'Swing',
      met: !!sw,
      condition: sw ? `${bits.join(' and ')}`.replace(/^./, (c) => c.toUpperCase()) : `One score or a turnover moves the game by ${VAS_SWING_PTS}+`,
      action: 'Price both sides against the live sharp number.',
      because: [sw && sw.toward
        ? `The book that has not moved off ${vasAbbr(g, sw.toward === 'home' ? 'away' : 'home')} yet is the one to read.`
        : 'The moment one book lags the others is the whole window here, and it is short.'],
      mkts: [{ mkt: 's' }, { mkt: 'ml' }],
      expires: 'It goes five minutes after the play, or as soon as the book moves its number',
    });
  }

  // --- Wind. A standing fact about the stadium, true from the forecast onward.
  const w = g.wx || null;
  const windy = !!(w && !w.dome && ((w.wind ?? 0) >= VAS_WIND || (w.gust ?? 0) >= VAS_GUST));
  if (!vasDead(g) && windy) {
    const tot = vasTotalNow(g);
    specs.push({
      key: 'wind',
      name: 'Wind',
      met: true,
      condition: `Wind ${w.wind ?? '—'} mph${w.dir ? ` from the ${w.dir}` : ''}${w.gust != null ? `, gusts ${w.gust}` : ''}`,
      action: `Price the under${tot != null ? ` ${fmtTot(tot)}` : ''}.`,
      because: ['Wind is a fact about how far the ball travels, not a forecast of the score.'],
      mkts: [{ mkt: 't', side: 'under' }],
      expires: 'It goes if the forecast drops under 15 mph sustained, or the roof is closed',
    });
  }

  // --- Backdoor. Late, a two-score lead, and a number a single score reaches.
  if (live && q >= 4 && am >= VAS_BLOWOUT && lead) {
    const s = vasSpreadNow(g);
    const dog = lead === 'home' ? 'away' : 'home';
    const dogLine = s == null ? null : dog === 'home' ? s : -s;
    const need = dogLine == null ? null : Math.round((am - Math.abs(dogLine)) * 10) / 10;
    const met = need != null && need >= 0 && need <= VAS_SWING_PTS;
    if (dogLine == null || (need != null && need >= -VAS_SWING_PTS)) {
      specs.push({
        key: 'backdoor',
        name: 'Backdoor',
        met,
        condition: met
          ? `${vasAbbr(g, lead)} up ${am} in the fourth, ${vasPick(g, 's', dog, dogLine)} — one score reaches the number`
          : `${vasAbbr(g, lead)} up ${am} in the fourth, with the live spread inside a single score`,
        action: `Price ${dogLine == null ? `${vasAbbr(g, dog)}` : vasPick(g, 's', dog, dogLine)} on the live spread.`,
        because: met ? [`It needs ${need} point${need === 1 ? '' : 's'} of the margin back, and both 3 and 7 cover that.`] : [],
        mkts: [{ mkt: 's', side: dog }],
        expires: 'It goes if the lead moves outside a single score of the number, or at the final whistle',
      });
    }
  }
  return specs;
}

// ------------------------------------------------------------ the tree
function vasPickPrice(prices, want) {
  if (!want || !want.length) return null;
  let best = null;
  for (const e of prices) {
    if (!want.some((x) => x.mkt === e.mkt && (x.side == null || x.side === e.side))) continue;
    if (!best || e.ev > best.ev) best = e;
  }
  return best;
}
// Which markets a branch could be priced in, and whether any of them has a sharp anchor at all.
function vasAnchor(g, mkts) {
  if (!mkts || !mkts.length) return null;
  const live = vasLive(g);
  for (const w of mkts) {
    const F = live ? vasLiveFair(g, w.mkt) : typeof edgeFair === 'function' ? edgeFair(g, w.mkt) : null;
    if (F) return F;
  }
  return null;
}

/* A price that clears every gate but belongs to no narrative branch still has to surface: the
   measurement IS its own condition, and it is the only thing on this screen that was ever allowed to
   carry a number. Without this, a corroborated live edge would sit invisible because no branch in the
   catalogue happened to be true at that second. */
function vasPriceBranch(g, e) {
  const stake = vasStake(e);
  const pick = vasPick(g, e.mkt, e.side, e.line);
  const sharp = e.mkt === 'ml' ? `${bookName(e.src)}'s two-sided price` : `${bookName(e.src)}'s ${vasPick(g, e.mkt, e.side, e.srcLine)}`;
  const b = {
    key: `${g.id}:price:${e.mkt}:${e.side}:${e.line}:${e.odds}:${e.book}`,
    id: `${g.id}:price:${e.mkt}:${e.side}`,
    kind: 'price',
    name: 'Price',
    gid: g.id,
    state: 'fired',
    condition: `${bookName(e.book)} is hanging ${pick} at ${fmtOdds(e.odds)} against ${sharp}`,
    action: `Price ${pick} at ${bookName(e.book)} — ${vasEvTxt(e)} against ${bookName(e.src)}'s number${e.est ? ', modelled between the two numbers' : ' with the cut removed, measured at the same number'}.`,
    mkt: e.mkt,
    mkts: [{ mkt: e.mkt, side: e.side }],
    why: vasWhy(g, e),
    expiresWhen: vasExpires(g, null, e),
    side: e.side, line: e.line, odds: e.odds, book: e.book, ev: e.ev, evPct: vasEvTxt(e), evMkt: e.evMkt,
    limit: e.limit ?? null, stake: stake ? stake.dollars : null, stakeOf: stake,
    src: e.src, srcAge: e.srcAge, live: !!e.live, price: e,
  };
  return b;
}

/* Called from every paint, for every game, so the work is memoised on the game object. Games are
   replaced wholesale on each update, so a new object always recomputes; the time bucket is what lets a
   sharp price age out of its freshness window between updates. */
const vasMemo = new WeakMap();
function vasVer() {
  const k = typeof S !== 'undefined' ? S : null;
  return `${k?.lastMsg}|${k?.hidden ? [...k.hidden].sort().join(',') : ''}|${k?.books?.length}|${k?.game?.game?.id || ''}|${k?.game?.summary ? 1 : 0}|${Math.floor(serverNow() / 5e3)}`;
}
// The game's own volatile state, so a memo can never outlive a score, a snap or a clock.
const vasSig = (g) => `${g.state}|${g.period}|${g.secs}|${g.half ? 1 : 0}|${g.home?.score}|${g.away?.score}|${g.lastType}|${g.poss}|${g.sit?.down}|${g.sit?.dist}|${g.sit?.yl}`;
function vasTriggers(g) {
  if (g && g.id) {
    const v = `${vasVer()}|${vasSig(g)}`;
    const hit = vasMemo.get(g);
    if (hit && hit.v === v) return hit.t;
    const t = vasBuild(g);
    vasMemo.set(g, { v, t });
    return t;
  }
  return vasBuild(g);
}
function vasBuild(g) {
  const out = [];
  out.vectors = { personnel: { mark: 'none', text: '' }, context: { mark: 'none', text: '' }, fundamental: { mark: 'none', text: '' } };
  out.branches = out;
  if (!g || vasDead(g)) return out;
  vasNote(g);
  vasNotePrices(g);
  out.vectors = vasVectors(g);
  const live = vasLive(g);
  /* The Personnel VOID is a rule, not a read, and it blocks. While a quarterback is listed out, nothing
     in this game carries a number: the sharp price we would measure against was set for a different
     quarterback and has not necessarily moved yet. Totals go too — a total has no side, but it has no
     immunity either. */
  const blocked = !!(vasQbGate(g) || {}).out?.length;
  const prices = blocked ? [] : live ? vasLiveEdges(g) : vasPreEdges(g);
  const used = new Set();
  for (const spec of vasSpecs(g)) {
    let e = null;
    if (!spec.voided && spec.met) {
      const cand = vasPickPrice(prices.filter((x) => !used.has(`${x.mkt}|${x.side}|${x.book}|${x.line}|${x.odds}`)), spec.mkts);
      if (cand) { e = cand; used.add(`${cand.mkt}|${cand.side}|${cand.book}|${cand.line}|${cand.odds}`); }
    }
    const state = spec.voided ? 'void' : e ? 'fired' : spec.met ? 'watching' : 'armed';
    const anchor = spec.met && !e && !spec.voided ? vasAnchor(g, spec.mkts) : null;
    const why = e ? vasWhy(g, e) : [];
    if (state === 'watching') {
      if (!spec.mkts.length) why.push('Nothing to price here — this branch is a gate, not a bet.');
      else if (!anchor) why.push(live ? vasNoFairTxt(g) : 'No fresh sharp price to measure against right now.');
      else why.push(`${bookName(anchor.book)} is the sharp number and every bettable price is at or inside it — there is nothing to take.`);
      const sit = vasSitTxt(g);
      if (sit) why.push(sit);
    }
    for (const x of spec.because || []) why.push(x);
    if (spec.note) why.push(spec.note);
    const b = {
      key: `${g.id}:${spec.key}${e ? `:${e.mkt}:${e.side}:${e.line}:${e.odds}:${e.book}` : ''}`,
      id: `${g.id}:${spec.key}`,
      kind: spec.key,
      name: spec.name,
      gid: g.id,
      state,
      condition: spec.condition,
      action: spec.action,
      mkt: e ? e.mkt : spec.mkts[0] ? spec.mkts[0].mkt : null,
      mkts: spec.mkts,
      why,
      expiresWhen: vasExpires(g, spec, e),
    };
    if (e) {
      const stake = vasStake(e);
      Object.assign(b, {
        side: e.side, line: e.line, odds: e.odds, book: e.book, ev: e.ev, evPct: vasEvTxt(e),
        evMkt: e.evMkt, limit: e.limit ?? null, stake: stake ? stake.dollars : null, stakeOf: stake,
        src: e.src, srcAge: e.srcAge, live: !!e.live, price: e,
      });
    }
    out.push(b);
  }
  let spare = 0;
  for (const e of prices) {
    if (spare >= 3) break;
    const sig = `${e.mkt}|${e.side}|${e.book}|${e.line}|${e.odds}`;
    if (used.has(sig)) continue;
    used.add(sig);
    spare++;
    out.push(vasPriceBranch(g, e));
  }
  out.sort((a, b2) => (VAS_RANK[a.state] - VAS_RANK[b2.state]) || ((b2.ev ?? -1) - (a.ev ?? -1)) || a.kind.localeCompare(b2.kind));
  return out;
}
const vasTree = (g) => { const t = vasTriggers(g); return { vectors: t.vectors, branches: [...t] }; };

// ------------------------------------------------------------ words for the screen
function vasWhenTxt(g) {
  if (vasLive(g)) return vasSitTxt(g) || (typeof clockLabel === 'function' ? clockLabel(g) : '');
  if (vasPre(g)) return typeof edgeWhen === 'function' ? edgeWhen(g) : timeLabel(g.start);
  return typeof clockLabel === 'function' ? clockLabel(g) : '';
}
function vasLabel(g, b) {
  const who = `${g.away?.short || g.away?.abbr} at ${g.home?.short || g.home?.abbr}`;
  if (b.state === 'fired') {
    return `${who}. ${VAS_STATE[b.state]}. ${vasPick(g, b.mkt, b.side, b.line)} at ${fmtOdds(b.odds)}, ${bookName(b.book)}. Measured gap ${b.evPct} against ${bookName(b.src)}. ${b.condition}. Opens the game.`.split(MINUS).join('minus ');
  }
  return `${who}. ${VAS_STATE[b.state]}. ${b.condition}. ${b.action} Opens the game.`.split(MINUS).join('minus ');
}
const vasStateTag = (s) => `<span class="vas-state vas-s-${s}">${VAS_STATE[s] || ''}</span>`;

// One trigger card. Header is the tap target; the why sits beside it so the markup stays valid.
function vasCard(g, t) {
  if (t && t.state === 'fired') { const status = recordDisplayedSignal(g, t.price || t, 'vas-existing-v1'); if (status !== 'RECORDED') return `<article class="vas-card"><p class="note">${esc(signalEvidenceMessage(status))}</p></article>`; }
  if (!g || !t) return '';
  const fired = t.state === 'fired';
  const stake = t.stakeOf || null;
  const nums = [];
  if (fired) {
    const srcTxt = vasSrcName(t.price || t);
    nums.push(`<span class="vas-ev num">${esc(t.evPct)}</span> <span class="vas-vs">vs ${esc(srcTxt)}${!(t.price || t).peer && t.srcAge != null ? `, ${esc(vasAgo(t.srcAge))} old` : ''}</span>`);
    if (t.limit != null) nums.push(`<span class="vas-lim">limit <b class="num">${esc(fmtMoney(t.limit))}</b></span>`);
    if (stake) {
      const money = stake.dollars != null ? fmtMoney(stake.dollars) : `${(stake.pct * 100).toFixed(1)}% of bankroll`;
      const held = stake.held === 'limit' ? ' held to the live limit' : stake.held === 'cap' ? ' held to your cap' : '';
      nums.push(`<span class="vas-stake">stake <b class="num">${esc(money)}</b>${held ? `<span class="vas-held">${esc(held)}</span>` : ''}</span>`);
    }
  }
  return `<article class="vas-card vas-c-${esc(t.state)}" data-vas-key="${esc(t.key)}">
    <button type="button" class="vas-ch" data-open="${esc(g.id)}" aria-label="${esc(vasLabel(g, t))}">
      <span class="vas-who">${esc(vasAbbr(g, 'away'))} @ ${esc(vasAbbr(g, 'home'))}</span>
      ${vasStateTag(t.state)}
      ${fired ? `<b class="vas-pick">${esc(vasPick(g, t.mkt, t.side, t.line))}</b><span class="vas-odds num">${esc(fmtOdds(t.odds))}</span><span class="vas-book">${esc(bookName(t.book))}</span>` : `<span class="vas-cond">${esc(t.condition)}</span>`}
      <span class="vas-when">${esc(vasWhenTxt(g))}</span>
    </button>
    ${nums.length ? `<div class="vas-nums">${nums.join('<span class="vas-dot" aria-hidden="true">·</span>')}</div>` : ''}
    ${fired ? '' : `<p class="vas-act">${esc(t.action)}</p>`}
    <details class="vas-why"><summary>Why</summary>
      ${fired ? `<p class="vas-act">${esc(t.action)}</p>` : ''}
      <ul class="vas-wl">${t.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="vas-exp">${esc(t.expiresWhen)}</p>
      ${fired ? '<p class="vas-fine">A measured gap against a sharp price, not a prediction. 21+. Gambling problem? Call 1-800-GAMBLER.</p>' : ''}
    </details>
  </article>`;
}

// One branch, as a line in the tree. Quiet by default, detail on tap.
function vasBranchRow(g, b) {
  if (b.state === 'fired') { const status = recordDisplayedSignal(g, b.price || b, 'vas-existing-v1'); if (status !== 'RECORDED') return `<li class="vas-branch">${esc(signalEvidenceMessage(status))}</li>`; }
  const fired = b.state === 'fired';
  const head = fired
    ? `<b class="vas-pick">${esc(vasPick(g, b.mkt, b.side, b.line))}</b> <span class="vas-odds num">${esc(fmtOdds(b.odds))}</span> <span class="vas-book">${esc(bookName(b.book))}</span> <span class="vas-ev num">${esc(b.evPct)}</span>`
    : `<span class="vas-cond">${esc(b.condition)}</span>`;
  const extra = [];
  if (fired) {
    if (b.limit != null) extra.push(`limit ${fmtMoney(b.limit)}`);
    const s = b.stakeOf;
    if (s) {
      const money = s.dollars != null ? fmtMoney(s.dollars) : `${(s.pct * 100).toFixed(1)}% of bankroll`;
      extra.push(`stake ${money}${s.held === 'limit' ? ' (held to the live limit)' : s.held === 'cap' ? ' (held to your cap)' : ''}`);
    }
  }
  return `<li class="vas-branch vas-c-${esc(b.state)}" data-vas-key="${esc(b.key)}">
    <div class="vas-bh">${vasStateTag(b.state)}<span class="vas-bn">${esc(b.name)}</span>${head}</div>
    <p class="vas-act"><span class="vas-arrow" aria-hidden="true">→</span> ${esc(fired ? b.condition : b.action)}</p>
    ${extra.length ? `<p class="vas-nums">${esc(extra.join(' · '))}</p>` : ''}
    <details class="vas-why"><summary>Why</summary>
      ${fired ? `<p class="vas-act">${esc(b.action)}</p>` : ''}
      ${b.why.length ? `<ul class="vas-wl">${b.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="vas-exp">${esc(b.expiresWhen)}</p>
    </details>
  </li>`;
}

function vasVectorRow(k, label, v) {
  return `<div class="vas-vec vas-m-${esc(v.mark)}" aria-label="${esc(`${label}: ${VAS_MARK_TXT[v.mark]}. ${v.text}`)}">
    <span class="vas-mark" aria-hidden="true">${esc(VAS_MARK[v.mark])}</span>
    <span class="vas-vk">${esc(label)}</span>
    <span class="vas-vt">${esc(v.text)}</span>
  </div>`;
}

// The quiet measured-edge rows: arithmetic, no card, no stake.
function vasQuietRows(g) {
  const candidates = vasQuiet(g);
  const rows = candidates.filter(e => recordDisplayedSignal(g, e) === 'RECORDED');
  if (candidates.length && !rows.length) return '<p class="note">Recommendations await immutable signal evidence.</p>';
  if (!rows.length) return '';
  return `<div class="vas-meas">
    <h4 class="vas-h4">Measured price edge</h4>
    <ul class="vas-ml">${rows.map((e) => `<li><b>${esc(vasPick(g, e.mkt, e.side, e.line))}</b> <span class="num">${esc(fmtOdds(e.odds))}</span> <span class="vas-book">${esc(bookName(e.book))}</span> <span class="num vas-ev">${esc(vasEvTxt(e))}</span> <span class="vas-vs">vs ${esc(vasSrcName(e))}</span></li>`).join('')}</ul>
    <p class="vas-fine">The gap between the price and the sharp no-vig price. Arithmetic, not a forecast, and it is below the bar to become a card.</p>
  </div>`;
}

// Context: what is factually known about this game, every minute of it.
function vasContext(g) {
  const bits = [];
  const w = g.wx || null;
  if (w && w.dome) bits.push('Indoors');
  else if (w && (w.wind != null || w.temp != null)) {
    bits.push([w.wind != null ? `Wind ${w.wind} mph${w.dir ? ` ${w.dir}` : ''}` : null, w.gust != null ? `gusts ${w.gust}` : null, w.temp != null ? `${w.temp}°F` : null, w.pop != null ? `${w.pop}% rain` : null].filter(Boolean).join(' · '));
  }
  if (g.venue?.name) bits.push(`${g.venue.name}${g.venue.city ? `, ${g.venue.city}` : ''}${g.neutral ? ' · neutral site' : ''}`);
  if (g.home?.rec || g.away?.rec) bits.push(`${vasAbbr(g, 'away')} ${g.away.rec || '—'} · ${vasAbbr(g, 'home')} ${g.home.rec || '—'}`);
  const sit = vasSitTxt(g);
  if (sit) bits.unshift(sit);
  const score = vasScoreTxt(g);
  if (score && vasLive(g)) bits.unshift(score);
  const inj = vasInj(g);
  let injHtml = '';
  if (inj) {
    const list = (side) => inj[side].map((r) => `${r.name}${r.pos ? ` (${r.pos})` : ''}${r.status ? ` — ${r.status}` : ''}`);
    const rows = [['away', list('away')], ['home', list('home')]].filter(([, l]) => l.length);
    if (rows.length) {
      injHtml = `<div class="vas-inj"><h4 class="vas-h4">Injuries</h4>${rows.map(([s, l]) => `<p><b>${esc(vasAbbr(g, s))}</b> ${esc(l.join(' · '))}</p>`).join('')}<p class="vas-fine">ESPN lists up to five per team, so this is the headline list, not the full report.</p></div>`;
    }
  }
  if (!bits.length && !injHtml) return '';
  return `<div class="vas-ctx">${bits.length ? `<p class="vas-facts">${esc(bits.join(' · '))}</p>` : ''}${injHtml}</div>`;
}

// The VAS block for one game: vectors, the tree, the facts, the measured edge.
function vasPanel(g) {
  if (!g || vasDead(g)) return '';
  const t = vasTriggers(g);
  const v = t.vectors;
  const rest = t.filter((b) => b.state !== 'fired' && b.state !== 'void');
  const top = t.filter((b) => b.state === 'fired' || b.state === 'void');
  const when = vasLive(g) ? 'live' : vasPre(g) ? 'armed · pre-kick' : '';
  return `<section class="vas-panel" aria-label="VAS — ${esc(vasAbbr(g, 'away'))} at ${esc(vasAbbr(g, 'home'))}">
    <div class="vas-head"><h3 class="vas-t">VAS</h3>${when ? `<span class="vas-sub">${esc(when)}</span>` : ''}</div>
    <div class="vas-vectors">
      ${vasVectorRow('personnel', 'Personnel', v.personnel)}
      ${vasVectorRow('context', 'Context', v.context)}
      ${vasVectorRow('fundamental', 'Fundamental', v.fundamental)}
    </div>
    ${t.length ? `<ol class="vas-tree">${[...top, ...rest].map((b) => vasBranchRow(g, b)).join('')}</ol>` : ''}
    ${vasLagPanel(g)}
    ${vasContext(g)}
    ${vasQuietRows(g)}
    <p class="vas-fine">Branches name a condition to watch and a market to price when it happens. Nothing here predicts a result: a branch only carries a number when a bettable price is measurably off a fresh sharp price.</p>
  </section>`;
}

// The ranked live list across every live game. '' when nothing qualifies — the caller renders nothing.
function vasLiveStrip() {
  if (typeof allGames !== 'function') return '';
  let games = [];
  try { games = allGames().filter(vasLive); } catch { return ''; }
  const rows = [];
  for (const g of games) {
    const t = vasTriggers(g);
    const act = t.filter((b) => b.state === 'fired' || b.state === 'void');
    if (!act.length) continue;
    rows.push({ g, top: act[0], more: act.slice(1) });
  }
  if (!rows.length) return '';
  rows.sort((a, b) => (VAS_RANK[a.top.state] - VAS_RANK[b.top.state]) || ((b.top.ev ?? -1) - (a.top.ev ?? -1)));
  const shown = rows.slice(0, VAS_MAX_CARDS);
  const over = rows.length - shown.length;
  const cards = shown.map(({ g, top, more }) => `${vasCard(g, top)}${more.length ? `<details class="vas-more"><summary>+${more.length} more in this game</summary>${more.map((b) => vasCard(g, b)).join('')}</details>` : ''}`).join('');
  return `<section class="vas-strip" aria-label="Live triggers">
    <div class="vas-head"><h3 class="vas-t">Live triggers</h3><span class="vas-sub">${esc(plural(rows.length, 'game'))} · ranked by the measured gap</span></div>
    ${cards}
    ${over > 0 ? `<p class="vas-overflow">${esc(plural(over, 'more live edge', 'more live edges'))} below the top ${VAS_MAX_CARDS}.</p>` : ''}
  </section>`;
}

/* ------------------------------------------------------------------ wiring
   The live strip's host on the Live tab. Mirrors edgeLive() in edge.js — same insertion rules, so the
   two sit together under "On the field" and neither one fights the other for position.

   VAS_SHOW_CARDS is the build gate from the spec, expressed as one flag rather than scattered edits.
   Flip it to false and the engine still runs and still logs; the cards simply do not render. That is
   the intended state until the live model has evidence behind it. Nothing in the UI explains the
   difference, because a feature that is not present needs no announcement. */
const VAS_SHOW_CARDS = true;

function vasRenderLive() {
  const view = document.getElementById('view-live');
  if (!view) return;
  let sec = document.getElementById('vasTop');
  if (!sec) {
    sec = document.createElement('section');
    sec.id = 'vasTop';
    sec.className = 'vas-top';
    sec.setAttribute('aria-label', 'Live triggers');
    const after = document.getElementById('edgeTop') || document.getElementById('liveSec') || document.getElementById('hero');
    if (after && after.parentNode) after.parentNode.insertBefore(sec, after.nextSibling);
    else view.appendChild(sec);
  }
  let html = '';
  // A throw in here must never take the Live tab down with it: the strip is an extra, not the page.
  try { html = (VAS_SHOW_CARDS ? vasLiveStrip() : '') + vasLagStrip(); }
  catch (e) { html = ''; if (typeof console !== 'undefined') console.warn('vas: live strip failed', e); }
  if (sec.dataset.html !== html) { sec.innerHTML = html; sec.dataset.html = html; }
  sec.hidden = !html;
  try { vasAnnounceLag(); } catch (e) { if (typeof console !== 'undefined') console.warn('vas: lag alert failed', e); }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { vasTriggers, vasTree, vasCard, vasPanel, vasLiveStrip, vasRenderLive, vasLagRows, vasLagPanel, vasLagStrip, vasResponse, vasAnnounceLag, vasSpeedOf, vasFoldSpeed };
}

;
/* js/model.js */
'use strict';
/* Pick Six — model read + Injury Matrix (server: lib/vas-service.js). NFL only.

   Informational, never a pick. The research model did NOT beat the closing line on spreads, so there is no
   spread read. It did pass a pre-set bar on TOTALS, but only provisionally (not yet significant on modern
   book opens), so the totals read is labelled Provisional and explains itself. It describes where the model
   expects the total to settle from the open; it never says what to bet. The Injury Matrix is display only:
   ESPN's headline list, weighted by each player's snap share and the chance that status means a missed game. */
function modelPanel(g) {
  const m = g && g.model;
  const inj = S.game && S.game.injuries;
  const rows = [];
  if (m && m.status === 'OK' && m.total && m.total.tier && m.total.tier !== 'PASS') {
    const t = m.total, dir = t.direction === 'up' ? 'rise' : 'fall';
    const done = t.currentTotal != null && t.openTotal != null ? (t.currentTotal - t.openTotal) : null;
    const moved = done == null ? '' : Math.abs(done) < 0.25 ? ' It has not moved yet.'
      : (done > 0) === (t.direction === 'up') ? ` It has already moved ${Math.abs(done).toFixed(1)} points that way.` : ' It has moved the other way so far.';
    rows.push(`<div class="mr-read"><span class="tag">${esc(t.label || t.tier)}</span><p><b>Total: the model expects it to ${dir} from ${esc(String(t.openTotal))} (the line when both teams' last games were final), toward about ${esc(t.expected.toFixed(1))}.</b>${esc(moved)}</p>
      <p class="mr-why">${t.tier === 'PROVEN' ? "Provisional: in back-testing this kind of read beat the closing total (+1.96% expected value, 238 games, 2016 and 2023-25), and it held up with nothing refit on the owner's AusSportsBetting openers 2017-22 (+3.47%, 416 games, positive in all 6 seasons). Those openers are untimed (Pinnacle to Feb 2018, bet365 after), so it is not settled yet. Every read is being scored live against the close." : 'Lean: a smaller expected move. Shown for context; this size was not proven in back-testing.'} An estimate, not advice.</p></div>`);
  } else if (m && m.status === 'OK') {
    rows.push(`<p class="mr-quiet">No total read for this game${m.total && m.total.note ? ` (${esc(m.total.note)})` : ''}. Spreads get no read: in back-testing the model did not beat the closing spread.</p>`);
  } else if (m && m.note) {
    rows.push(`<p class="mr-quiet">${esc(m.note)}</p>`);
  }
  const side = (k) => {
    const list = inj && inj[k];
    if (!list || !list.length) return '';
    return `<div class="mr-inj"><div class="k">${esc(g[k].abbr)}</div><table><thead><tr><th>Player</th><th>Pos</th><th>Status</th><th>Snap share</th><th>Miss chance</th><th>Weight</th></tr></thead><tbody>${list.map((r) => `<tr><td>${esc(r.name || '—')}</td><td>${esc(r.pos || '')}</td><td>${esc(r.status || '')}</td><td>${r.share ? Math.round(r.share * 100) + '%' : '—'}</td><td>${Math.round((r.pMiss || 0) * 100)}%</td><td>${r.weight ? r.weight.toFixed(2) : '—'}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const matrix = side('away') + side('home');
  if (!rows.length && !matrix) return '';
  return `<div class="gs-sec model-read"><div class="sub-h">Model read <span class="bt-note">Estimates, not picks</span></div>${rows.join('')}${matrix ? `<div class="sub-h" style="margin-top:14px">Injury Matrix <span class="bt-note">ESPN headline list · weighted by snap share</span></div><div class="mr-injs">${matrix}</div>` : ''}</div>`;
}

;
/* js/security.js */
'use strict';
/* Owner Security Center — the investigation surface over the telemetry API. Owner only; every endpoint it
   calls is owner-gated server-side, so this is a convenience layer, not the security boundary.

   It opens on #security as a full-screen overlay with sub-views: Overview, Devices, Sessions, Network,
   Security, Audit, and a filterable Timeline. Any device / session / IP / user drills into a detail view
   with its unified chronological timeline and the admin actions that apply to it. */

(function () {
  var S = { view: 'overview', data: {}, filter: {}, all: false };
  var api = function (path) {
    // All-apps mode reads the aggregate route, which merges this board with its sibling and tags each
    // row with the app it came from. Actions always stay on the owning app, so they never go through all/.
    var url = 'api/security/' + (S.all ? 'all/' : '') + path;
    return fetch(url, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); });
  };
  var action = function (a, target, extra) {
    return fetch('api/security/action', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({ action: a, target: target }, extra || {})) }).then(function (r) { return r.json(); });
  };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var ago = function (t) { if (!t) return ''; var s = (Date.now() - t) / 1000; if (s < 60) return Math.round(s) + 's ago'; if (s < 3600) return Math.round(s / 60) + 'm ago'; if (s < 86400) return Math.round(s / 3600) + 'h ago'; return Math.round(s / 86400) + 'd ago'; };
  var clock = function (t) { if (!t) return ''; var d = new Date(t); return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
  var short = function (s, n) { s = String(s || ''); return s.length > (n || 10) ? s.slice(0, n || 10) + '…' : s; };
  // Which board a row came from. Only rendered in All-apps mode, where it is what disambiguates rows.
  var appTag = function (a) { return S.all && a ? '<span class="sc-app">' + esc(a) + '</span>' : ''; };

  function el() { var e = document.getElementById('secCenter'); if (!e) { e = document.createElement('div'); e.id = 'secCenter'; e.className = 'sec-center'; document.body.appendChild(e); } return e; }

  var NAV = [['overview', 'Overview'], ['devices', 'Devices'], ['sessions', 'Sessions'], ['network', 'Network'], ['security', 'Security'], ['risk', 'Risk'], ['audit', 'Audit'], ['timeline', 'Timeline']];

  function open() {
    if (location.hash.indexOf('security') < 0) location.hash = 'security';
    // Deep-link a sub-view or a detail: #security/devices, #security/device/<id>, #security/timeline
    var parts = location.hash.replace(/^#/, '').split('/');
    if (parts[0] === 'security' && parts[1]) {
      if (parts[2] && ['device', 'session', 'ip', 'user'].indexOf(parts[1]) >= 0) return detail(parts[1], decodeURIComponent(parts[2]));
      if (NAV.some(function (n) { return n[0] === parts[1]; })) { S.view = parts[1]; return render(); }
    }
    render();
  }
  function close() { var e = document.getElementById('secCenter'); if (e) e.remove(); if (location.hash === '#security') history.replaceState(null, '', '#' + (window.S && S.tab || 'live')); }

  function chrome(body) {
    return '<div class="sc-wrap"><header class="sc-head"><h1>Security Center</h1>'
      + '<nav class="sc-nav">' + NAV.map(function (n) { return '<button data-sv="' + n[0] + '" class="' + (S.view === n[0] ? 'on' : '') + '">' + n[1] + '</button>'; }).join('') + '</nav>'
      + '<button class="sc-all' + (S.all ? ' on' : '') + '" data-scall aria-pressed="' + (S.all ? 'true' : 'false') + '">All apps</button>'
      + '<button class="sc-x" data-scx aria-label="Close">✕</button></header><div class="sc-body">' + body + '</div></div>';
  }
  function loading() { el().innerHTML = chrome('<div class="sc-load">Loading…</div>'); }

  function render() {
    loading();
    var v = S.view;
    if (v === 'overview') return api('overview').then(function (d) { paint(overview(d)); });
    if (v === 'devices') return api('devices').then(function (d) { paint(devices(d.devices)); });
    if (v === 'sessions') return api('sessions').then(function (d) { paint(sessions(d.sessions)); });
    if (v === 'network') return api('ips').then(function (d) { paint(network(d.ips)); });
    if (v === 'security') return api('security').then(function (d) { paint(events('Security events', d.events)); });
    if (v === 'risk') return Promise.all([api('devices'), api('relationships')]).then(function (r) { paint(risk(r[0].devices, r[1])); });
    if (v === 'audit') return api('audit').then(function (d) { paint(events('Admin audit trail', d.events)); });
    if (v === 'timeline') return timeline();
  }
  function paint(html) { el().innerHTML = chrome(html); }

  // ---- views ----
  function stat(k, v, sub) { return '<div class="sc-stat"><b>' + esc(v) + '</b><span>' + esc(k) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>'; }
  function overview(d) {
    return '<div class="sc-grid">'
      + stat('Active users (24h)', d.activeUsers) + stat('Active devices', d.activeDevices, 'last 15 min')
      + stat('Active sessions', d.activeSessions) + stat('Visits today', d.visitsToday)
      + stat('Actions today', d.actionsToday) + stat('Unique IPs', d.uniqueIps)
      + stat('New devices', d.newDevices) + stat('New IPs', d.newIps)
      + stat('Login failures', d.loginFailures) + stat('401 / 403 / 429', d.e401 + ' / ' + d.e403 + ' / ' + d.e429)
      + stat('5xx errors', d.e5xx) + stat('Client errors', d.clientErrors)
      + stat('API latency p50 / p95', (d.apiLatencyP50 == null ? '—' : d.apiLatencyP50 + 'ms') + ' / ' + (d.apiLatencyP95 == null ? '—' : d.apiLatencyP95 + 'ms'))
      + stat('Elevated / high risk', d.riskElevated + ' / ' + d.riskHigh) + stat('Devices known', d.devicesKnown)
      + '</div>'
      + (d.per ? '<h2 class="sc-h2">Per app</h2><table class="sc-tbl"><thead><tr><th>App</th><th>Devices</th><th>Active</th><th>Visits</th><th>Actions</th><th>Login fails</th><th>Errors</th></tr></thead><tbody>'
        + Object.keys(d.per).map(function (k) { var a = d.per[k] || {}; return '<tr><td>' + esc(k) + '</td><td>' + (a.devicesKnown || 0) + '</td><td>' + (a.activeDevices || 0) + '</td><td>' + (a.visitsToday || 0) + '</td><td>' + (a.actionsToday || 0) + '</td><td>' + (a.loginFailures || 0) + '</td><td>' + (a.clientErrors || 0) + '</td></tr>'; }).join('')
        + '</tbody></table>' : '')
      + '<p class="sc-fine">' + esc(d.apps ? d.apps.join(' + ') : d.app) + ' · ' + esc(d.env) + ' · commit ' + esc(d.commit) + '</p>';
  }
  function riskPill(r) { return '<span class="sc-risk ' + r + '">' + r + '</span>'; }
  function devices(list) {
    return '<table class="sc-tbl"><thead><tr><th>Device</th><th>Users</th><th>Device</th><th>IPs</th><th>Sessions</th><th>Seen</th><th>Risk</th><th></th></tr></thead><tbody>'
      + list.map(function (d) {
        return '<tr data-dev="' + esc(d.did) + '"><td class="mono">' + esc(short(d.did, 12)) + appTag(d.app) + (d.blocked ? ' <span class="sc-tag bad">blocked</span>' : '') + '</td>'
          + '<td>' + esc((d.users || []).join(', ') || '—') + '</td>'
          + '<td>' + esc(d.ua || d.os || '—') + '</td><td>' + d.ipCount + '</td><td>' + d.sessions + '</td>'
          + '<td>' + esc(ago(d.last)) + '</td><td>' + riskPill(d.risk) + '</td><td class="chev">›</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function sessions(list) {
    return '<table class="sc-tbl"><thead><tr><th>Session</th><th>Device</th><th>User</th><th>IPs</th><th>Reqs</th><th>Started</th><th>State</th></tr></thead><tbody>'
      + list.map(function (s) {
        return '<tr data-sess="' + esc(s.sid) + '"><td class="mono">' + esc(short(s.sid, 12)) + appTag(s.app) + '</td><td class="mono">' + esc(short(s.deviceId, 10)) + '</td>'
          + '<td>' + esc(s.userId || '—') + '</td><td>' + (s.ips ? s.ips.length : 0) + (s.multiIp ? ' <span class="sc-tag">multi</span>' : '') + '</td>'
          + '<td>' + s.reqs + '</td><td>' + esc(ago(s.created)) + '</td><td>' + (s.revoked ? '<span class="sc-tag bad">revoked</span>' : s.active ? '<span class="sc-tag ok">active</span>' : 'ended') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function network(list) {
    return '<table class="sc-tbl"><thead><tr><th>IP (hashed)</th><th>Devices</th><th>Users</th><th>Events</th><th>First</th><th>Last</th></tr></thead><tbody>'
      + list.map(function (i) {
        return '<tr data-ip="' + esc(i.ipHash) + '"><td class="mono">' + esc(i.ipHash) + appTag(i.app) + ((i.users || []).length > 1 ? ' <span class="sc-tag">shared</span>' : '') + '</td>'
          + '<td>' + (i.devices || []).length + '</td><td>' + esc((i.users || []).join(', ') || '—') + '</td>'
          + '<td>' + i.events + '</td><td>' + esc(ago(i.first)) + '</td><td>' + esc(ago(i.last)) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function events(title, list) {
    return '<h2 class="sc-h2">' + esc(title) + '</h2>' + timelineList(list);
  }
  function risk(list, rel) {
    var flagged = list.filter(function (d) { return d.risk !== 'low'; });
    var block = function (title, rows, cols) {
      if (!rows.length) return '';
      return '<h2 class="sc-h2">' + esc(title) + '</h2><ul class="sc-rel">' + rows.map(cols).join('') + '</ul>';
    };
    return (flagged.length ? '<h2 class="sc-h2">Elevated devices</h2><table class="sc-tbl"><tbody>' + flagged.map(function (d) {
        return '<tr data-dev="' + esc(d.did) + '"><td class="mono">' + esc(short(d.did, 12)) + '</td><td>' + riskPill(d.risk) + '</td><td>' + esc((d.riskWhy || []).join('; ')) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="sc-fine">No elevated devices.</p>')
      + block('Devices used by more than one user', rel.devicesWithMultipleUsers, function (r) { return '<li><span class="mono">' + esc(short(r.key, 12)) + '</span> — ' + esc(r.members.join(', ')) + '</li>'; })
      + block('IPs shared by multiple users', rel.ipsWithMultipleUsers, function (r) { return '<li><span class="mono">' + esc(short(r.key, 12)) + '</span> — ' + esc(r.members.join(', ')) + '</li>'; })
      + block('Devices using many IPs', rel.devicesWithManyIps, function (r) { return '<li><span class="mono">' + esc(short(r.key, 12)) + '</span> — ' + r.n + ' IPs</li>'; })
      + block('Concurrent sessions', rel.concurrentSessions, function (r) { return '<li><span class="mono">' + esc(short(r.device, 12)) + '</span> — ' + r.sessions.length + ' at once</li>'; });
  }

  // ---- the unified timeline, used raw and filtered ----
  function timelineList(list) {
    if (!list || !list.length) return '<p class="sc-fine">Nothing here yet.</p>';
    return '<ol class="sc-tl">' + list.map(function (e) {
      var d = e.data || {};
      var label = e.kind === 'security' ? (d.signal || 'security') : e.kind === 'app_action' ? (d.action || 'action') : e.kind === 'request' ? (e.method + ' ' + e.route + ' ' + e.status) : e.kind === 'client_error' ? (d.cls + ': ' + (d.msg || '')) : (e.route || e.kind);
      var extra = [e.user, e.uid ? short(e.uid, 8) : '', e.ipHash ? short(e.ipHash, 8) : ''].filter(Boolean).join(' · ');
      return '<li class="sc-ev sev-' + esc(e.sev) + '"><span class="sc-t">' + esc(clock(e.t)) + appTag(e.app) + '</span>'
        + '<span class="sc-k">' + esc(e.kind) + '</span><span class="sc-l">' + esc(label) + '</span>'
        + '<span class="sc-m">' + esc(extra) + '</span></li>';
    }).join('') + '</ol>';
  }
  function timeline() {
    var f = S.filter;
    var qs = Object.keys(f).filter(function (k) { return f[k]; }).map(function (k) { return k + '=' + encodeURIComponent(f[k]); }).join('&');
    var bar = '<div class="sc-filters">'
      + inp('q', 'search…') + inp('uid', 'device id') + inp('sid', 'session id') + inp('user', 'user') + inp('ip', 'ip hash')
      + sel('kind', ['', 'request', 'page_view', 'click', 'app_action', 'login_success', 'login_failure', 'security', 'client_error', 'perf', 'admin_audit'])
      + sel('sev', ['', 'info', 'notice', 'warn', 'error'])
      + sel('risk', ['', 'low', 'elevated', 'high'])
      + '<button data-scq>Search</button><button data-scclear class="ghost">Clear</button></div>';
    return api('query' + (qs ? '?' + qs : '')).then(function (d) { paint(bar + timelineList(d.events)); });
  }
  function inp(name, ph) { return '<input class="sc-in" data-f="' + name + '" placeholder="' + ph + '" value="' + esc(S.filter[name] || '') + '">'; }
  function sel(name, opts) { return '<select class="sc-in" data-f="' + name + '">' + opts.map(function (o) { return '<option' + (S.filter[name] === o ? ' selected' : '') + '>' + esc(o || (name)) + '</option>'; }).join('') + '</select>'; }

  // ---- detail drill-downs with actions ----
  function actionsFor(kind, target, d) {
    var b = [];
    if (kind === 'device') {
      b.push(btn(d.blocked ? 'unblock_device' : 'block_device', target, d.blocked ? 'Unblock device' : 'Block device', !d.blocked));
      b.push(btn('require_reauth', target, 'Require re-auth', true));
    } else if (kind === 'session') {
      b.push(btn('revoke_session', target, 'Revoke session', true));
    } else if (kind === 'user') {
      b.push(btn(d.disabled ? 'enable_user' : 'disable_user', target, d.disabled ? 'Enable user' : 'Disable user', !d.disabled));
      b.push(btn('revoke_user', target, 'Revoke all sessions', true));
      b.push(btn('require_reauth_user', target, 'Require re-auth', true));
    }
    return '<div class="sc-acts">' + b.join('') + '</div>';
  }
  function btn(a, target, label, danger) { return '<button class="sc-act ' + (danger ? 'danger' : '') + '" data-act="' + a + '" data-target="' + esc(target) + '">' + esc(label) + '</button>'; }

  function detail(kind, id) {
    loading();
    var path = kind === 'user' ? 'user/' + encodeURIComponent(id) : kind + '/' + encodeURIComponent(id);
    return api(path).then(function (d) {
      var head, meta;
      if (kind === 'device') { head = 'Device ' + short(id, 16); meta = kv({ Users: (d.users || []).join(', '), Device: d.ua, OS: d.os, Browser: d.browser, Class: d.cls, Timezone: d.tz, Locale: d.locale, Viewport: d.viewport, Touch: d.touch, Standalone: d.standalone, 'IP count': d.ipCount, Sessions: d.sessions, Logins: d.logins, Fails: d.fails, Risk: d.risk + (d.riskWhy && d.riskWhy.length ? ' (' + d.riskWhy.join('; ') + ')' : ''), Blocked: d.blocked, 'First seen': clock(d.first), 'Last seen': clock(d.last) }); }
      else if (kind === 'session') { head = 'Session ' + short(id, 16); meta = kv({ Device: d.deviceId, User: d.userId, Started: clock(d.created), Authenticated: d.authenticated ? clock(d.authenticated) : 'no', 'Last activity': clock(d.last), State: d.revoked ? 'revoked' : d.active ? 'active' : 'ended', 'IP hashes': (d.ips || []).join(', '), Requests: d.reqs, 'Page views': d.views, Clicks: d.clicks, Actions: d.acts, Errors: d.errs }); }
      else if (kind === 'ip') { head = 'IP hash ' + id; meta = kv({ Devices: (d.devices || []).join(', '), Users: (d.users || []).join(', '), Events: d.events, 'First seen': clock(d.first), 'Last seen': clock(d.last) }); }
      else { head = 'User ' + esc(id); meta = kv({ Devices: (d.devices || []).length, Sessions: (d.sessions || []).length, Disabled: d.disabled }); }
      var ipHist = kind === 'device' && d.ipHistory && d.ipHistory.length ? '<h2 class="sc-h2">IP hash history</h2><table class="sc-tbl"><tbody>' + d.ipHistory.map(function (h) { return '<tr><td class="mono">' + esc(h.ipHash) + '</td><td>' + h.n + ' events</td><td>' + esc(clock(h.first)) + '</td><td>' + esc(clock(h.last)) + '</td></tr>'; }).join('') + '</tbody></table>' : '';
      paint('<button class="sc-back" data-scback>‹ Back</button><h2 class="sc-h2">' + esc(head) + '</h2>' + actionsFor(kind, id, d) + meta + ipHist
        + '<h2 class="sc-h2">Timeline</h2>' + timelineList(d.timeline));
    }).catch(function () { paint('<button class="sc-back" data-scback>‹ Back</button><p class="sc-fine">Not found.</p>'); });
  }
  function kv(o) { return '<dl class="sc-kv">' + Object.keys(o).map(function (k) { return o[k] == null || o[k] === '' ? '' : '<div><dt>' + esc(k) + '</dt><dd>' + esc(o[k]) + '</dd></div>'; }).join('') + '</dl>'; }

  // ---- events ----
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-open-security]')) { e.preventDefault(); open(); return; }
    if (!document.getElementById('secCenter')) return;
    var sv = t.closest('[data-sv]'); if (sv) { S.view = sv.getAttribute('data-sv'); render(); return; }
    if (t.closest('[data-scx]')) { close(); return; }
    if (t.closest('[data-scall]')) { S.all = !S.all; render(); return; }
    if (t.closest('[data-scback]')) { render(); return; }
    var dv = t.closest('[data-dev]'); if (dv) { detail('device', dv.getAttribute('data-dev')); return; }
    var ss = t.closest('[data-sess]'); if (ss) { detail('session', ss.getAttribute('data-sess')); return; }
    var ip = t.closest('[data-ip]'); if (ip) { detail('ip', ip.getAttribute('data-ip')); return; }
    if (t.closest('[data-scq]')) { readFilters(); S.view = 'timeline'; timeline(); return; }
    if (t.closest('[data-scclear]')) { S.filter = {}; timeline(); return; }
    var act = t.closest('[data-act]');
    if (act) {
      var a = act.getAttribute('data-act'), target = act.getAttribute('data-target');
      if (act.classList.contains('danger') && !confirm('Run "' + a + '" on ' + short(target, 16) + '?')) return;
      act.disabled = true; act.textContent = 'Working…';
      action(a, target).then(function () { render(); }).catch(function () { act.disabled = false; act.textContent = 'Failed — retry'; });
      return;
    }
  });
  function readFilters() { S.filter = {}; Array.prototype.forEach.call(document.querySelectorAll('#secCenter [data-f]'), function (i) { var v = i.value.trim(); if (v && v !== i.getAttribute('data-f')) S.filter[i.getAttribute('data-f')] = v; }); }

  var isSec = function () { return location.hash.replace(/^#/, '').split('/')[0] === 'security'; };
  addEventListener('hashchange', function () { if (isSec()) open(); else if (document.getElementById('secCenter')) close(); });
  if (isSec()) open();
  window.openSecurity = open;
})();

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
/* js/boot.js */
'use strict';
/* Pick Six — wiring: tabs and routes, one delegated click handler, theme and alerts, start-up. */

const pendingDeletes = new Set(); // bets hidden while their Undo toast is showing

// ------------------------------------------------------------ tabs & routes
const TABS = ['live', 'board', 'bets', 'tools', 'admin'];
// The Group tab belongs to whoever runs the board. A guest never sees it, and can't reach it by typing #admin.
const canAdmin = () => S.me?.role !== 'guest' && !!S.me?.shared;
function setTab(tab, push = true) {
  if (!TABS.includes(tab)) tab = 'live';
  if (tab === 'admin' && !canAdmin()) tab = 'live';
  S.tab = tab;
  for (const v of $$('.view')) v.classList.toggle('on', v.dataset.view === tab);
  for (const a of $$('[data-tab]')) {
    const active = a.dataset.tab === tab && !a.classList.contains('brand');
    a.classList.toggle('on', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  store.set('tab.v2', tab);
  if (push && location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
  if (tab === 'board' && !S.boardWeek) S.boardWeek = S.def;
  window.scrollTo({ top: 0 });
  renderAll();
}
// A tab hash switches tabs. Anything else (#game/…, #edges, #sweat, #tm/…) is a sheet that opens over the tab you
// were on, so a restart or a deep link never throws you back to Live. Feature sheets open themselves from the hash.
let routed = false;
function route() {
  const h = location.hash.slice(1);
  if (TABS.includes(h)) { setTab(h, false); routed = true; return; }
  if (!routed) { const last = store.get('tab.v2', 'board'); setTab(TABS.includes(last) ? last : 'board', false); routed = true; }
  const gm = /^game\/(\d+)$/.exec(h);
  if (gm) openGame(gm[1]);
}
window.addEventListener('hashchange', route);

// ------------------------------------------------------------ theme & alerts
function applyTheme() {
  const t = S.theme;
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const b = $('#themeBtn');
  b.innerHTML = t === 'dark' ? ICON.moon : t === 'light' ? ICON.sun : ICON.auto;
  b.setAttribute('aria-label', `Theme: ${t === 'auto' ? 'automatic' : t}`);
}
function applyAlerts() {
  const b = $('#alertBtn');
  b.innerHTML = S.alerts === 'off' ? ICON.bell : ICON.bellOn;
  b.classList.toggle('on', S.alerts !== 'off');
  b.setAttribute('aria-label', `Alerts: ${S.alerts === 'off' ? 'off' : S.alerts === 'mine' ? 'my bets and teams' : 'everything, board included'}`);
  b.title = b.getAttribute('aria-label');
}
async function setAlerts(mode) {
  S.alerts = mode;
  store.set('alerts', mode);
  applyAlerts();
  if (mode !== 'off') {
    unlockAudio();
    chime(true);
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* ignore */ } }
  }
  toastText(mode === 'off' ? 'Alerts off.' : mode === 'mine' ? 'Alerts on for your bets and teams.' : 'Alerts on for every line move.');
}

// ------------------------------------------------------------ one click handler for the whole app
document.addEventListener('click', (ev) => {
  // BetMGM's mark, anywhere it appears, opens BetMGM. Handled first and stopped here so it never
  // also triggers the tile or row it sits inside.
  const mgmMark = ev.target.closest && ev.target.closest('[data-mgmgo]');
  if (mgmMark) {
    ev.preventDefault(); ev.stopPropagation();
    try { window.open('https://www.nv.betmgm.com/en/sports', '_blank', 'noopener'); } catch (e) { /* blocked */ }
    return;
  }
  if (ev.target.closest('.integrity-leg')) return; // Native details expand without opening the game behind them.
  const t = ev.target.closest('button, a, [data-open], [data-bet]');
  if (!t) return;
  const d = t.dataset;

  if (d.mgmbet) { // BetMGM: the anchor itself opens BetMGM; open the slip too so it can be logged
    const [gid, mkt, side, book] = d.mgmbet.split('|');
    openSlip({ gid, mkt, side, book });
    return;                       // no preventDefault on purpose: the link must still open
  }
  if (d.bet) { // a price: log a bet at that number
    ev.preventDefault(); ev.stopPropagation();
    const [gid, mkt, side, book] = d.bet.split('|');
    openSlip({ gid, mkt, side, book });
    return;
  }
  if (d.tab && t.tagName === 'A') { ev.preventDefault(); setTab(d.tab); return; }
  if (d.open) { ev.preventDefault(); openGame(d.open); return; }
  if (d.week !== undefined && d.week) { openWeek(d.week); return; }
  if (d.mkt) { S.mkt = d.mkt; store.set('mkt', S.mkt); renderBoard(); return; }
  if (d.filter) {
    const disclosure = t.closest('details.refine');
    S.filter = d.filter; store.set('filter', S.filter); renderBoard();
    if (disclosure) { disclosure.open = false; disclosure.querySelector('summary')?.focus(); }
    return;
  }
  if (d.phbook) {
    const disclosure = t.closest('details.refine');
    S.phBook = d.phbook; store.set('phBook', S.phBook); renderBoard();
    if (disclosure) { disclosure.open = false; disclosure.querySelector('summary')?.focus(); }
    return;
  }
  if (d.bseg) { S.bseg = d.bseg; store.set('bseg', S.bseg); renderBets(); return; }
  if (d.cm) { S.sheet.chartMkt = d.cm; if (d.cm !== 'ml') S.sheet.tableMkt = d.cm; paintGame(); return; }
  if (d.tm) { S.sheet.tableMkt = d.tm; paintGame(); return; }
  if (d.focus) { S.sheet.focus = S.sheet.focus === d.focus ? null : d.focus; paintGame(); return; }
  if (d.follow) {
    if (S.follow.has(d.follow)) S.follow.delete(d.follow); else S.follow.add(d.follow);
    store.set('follow', [...S.follow]);
    paintGame(); invalidate();
    return;
  }
  if (d.counter) { openCounter(d.counter); return; }
  if (d.books !== undefined) { openBooks(); return; }
  if (d.closesheet !== undefined) { closeSheet(); return; }
  if (d.cbook) { S.sheet.book = d.cbook; paintCounter(); return; }
  if (d.cfav) { S.sheet.fav = d.cfav; paintCounter(); return; }
  if (d.csave !== undefined) { saveCounter(); return; }
  if (d.cdel) {
    const gid = S.sheet.gid;
    api(`/api/manual?gid=${gid}&book=${d.cdel}`, { method: 'DELETE' })
      .then(() => { if (S.mine[gid]) { delete S.mine[gid][d.cdel]; if (!Object.keys(S.mine[gid]).length) delete S.mine[gid]; } repaintMine(gid); openGame(gid); })
      .catch((e) => toastText(e.message));
    return;
  }
  if (d.back) { openGame(d.back); return; }
  if (d.slipBook && S.sheet?.slip) { // a book tile in the slip: use that book and its price
    readSlip();
    const sl = S.sheet.slip, l = sl.legs[0], g = gameById(l?.gid);
    sl.book = d.slipBook;
    if (g && d.slipBook !== 'other') { const f = legFrom(g, l.mkt, l.side, d.slipBook); if (f.odds != null) { l.odds = f.odds; if (f.line != null) l.line = f.line; l.book = d.slipBook; l.entry_snapshot_id = f.entry_snapshot_id; } }
    else { l.book = 'other'; l.entry_snapshot_id = null; }
    paintSlip();
    return;
  }
  if (d.savebet !== undefined) { saveBet(); return; }
  if (d.addleg !== undefined) {
    readSlip();
    const l = S.sheet.slip.legs[0];
    if (S.parlay.some((x) => x.gid === l.gid && x.mkt === l.mkt)) { toastText('That game and market is already in the parlay.'); return; }
    S.parlay.push({ ...l });
    toastText(`Added. ${plural(S.parlay.length, 'leg')} in the parlay.`);
    returnFromSlip(S.sheet.returnTo);
    renderTray();
    return;
  }
  if (d.rmleg !== undefined) { readSlip(); S.sheet.slip.legs.splice(Number(d.rmleg), 1); S.parlay = S.sheet.slip.legs.map((l) => ({ ...l })); if (!S.parlay.length) closeSheet(); else paintSlip(); renderTray(); return; }
  if (d.parlayOpen !== undefined) { openSlip({ parlay: true }); return; }
  if (d.parlayClear !== undefined) { S.parlay = []; renderTray(); return; }
  if (d.pick) { const [gid, mkt, side, book] = d.pick.split('|'); openSlip({ gid, mkt, side, book }); return; }
  if (d.newbet !== undefined) { openSlip({}); return; }
  if (d.void) {
    const id = d.void;
    api(`/api/bets/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'void' }) })
      .then(() => toastText('Bet voided. No win or loss.', { label: 'Undo', run: () => api(`/api/bets/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'open' }) }).catch((e) => toastText(e.message)) }))
      .catch((e) => toastText(e.message));
    return;
  }
  if (d.del) {
    // Take it off the screen now; only delete on the server if Undo isn't tapped within 6 seconds.
    const id = d.del;
    const bet = S.bets.find((b) => b.id === id);
    S.bets = S.bets.filter((b) => b.id !== id);
    pendingDeletes.add(id);
    invalidate();
    const timer = setTimeout(() => { pendingDeletes.delete(id); api(`/api/bets/${id}`, { method: 'DELETE' }).catch((e) => toastText(e.message)); }, 6000);
    toastText('Bet deleted.', { label: 'Undo', run: () => { clearTimeout(timer); pendingDeletes.delete(id); if (bet && !S.bets.some((b) => b.id === id)) S.bets = [bet, ...S.bets]; invalidate(); } });
    return;
  }
  if (d.hide) {
    if (S.hidden.has(d.hide)) S.hidden.delete(d.hide); else S.hidden.add(d.hide);
    store.set('hiddenBooks', [...S.hidden]);
    invalidate();
    return;
  }
});

document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'search') { S.query = ev.target.value; renderBoard(); return; }
  if (['tOdds', 'tStake', 'nvA', 'nvB', 'pLegs', 'pStake', 'hPay', 'hStake', 'hOdds'].includes(id)) { updateTools(); return; }
  if (id === 'unitIn') { const v = Number(ev.target.value); if (v > 0) { S.unit = v; store.set('unit', v); } return; }
  if (['slOdds', 'slStake', 'slLine'].includes(id)) { readSlip(); updateSlipCalc(); } // payout math only; never redraw a field mid-typing
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'alertSel') setAlerts(ev.target.value);
  if (ev.target.id === 'slBook') { readSlip(); updateSlipCalc(); } // the Open-book link follows the book
  if (ev.target.id === 'pkGame') $('#pkSides').innerHTML = pickerSides(ev.target.value);
});

$('#alertBtn').addEventListener('click', () => setAlerts(S.alerts === 'off' ? 'mine' : S.alerts === 'mine' ? 'all' : 'off'));
$('#themeBtn').addEventListener('click', () => {
  S.theme = S.theme === 'auto' ? 'dark' : S.theme === 'dark' ? 'light' : 'auto';
  store.set('theme', S.theme);
  applyTheme();
});
$('#phoneBtn').addEventListener('click', openPhone);
document.addEventListener('click', (ev) => { if (ev.target.id === 'phoneBtn2') openPhone(); });
$('#dlgClose').addEventListener('click', closeSheet);
$('#dlg').addEventListener('click', (ev) => { if (ev.target === $('#dlg')) closeSheet(); });
$('#dlg').addEventListener('close', () => { if (S.sheet) closeSheet(); });

// Clocks, "3 min ago" labels and the move card's 20-minute window all age without new data.
setInterval(() => { if (S.tab === 'live' && !S.sheet) renderLive(); renderPill(); }, 30000);

// ------------------------------------------------------------ start
applyTheme();
applyAlerts();
route();
connect();
loadMine().then(remergeMine);
loadKeys().then(() => invalidate());

// Filter the native game picker without discarding the selected game or typed ticket.
document.addEventListener('input', (event) => {
  if (event.target.id !== 'pkSearch') return;
  const q = event.target.value.trim().toLowerCase();
  document.querySelectorAll('#pkGame option').forEach((option) => { option.hidden = !!option.value && !option.textContent.toLowerCase().includes(q); });
  const picker = document.querySelector('#pkGame');
  const matches = [...(picker?.options || [])].filter((option) => option.value && !option.hidden);
  if (q && matches.length === 1 && picker.value !== matches[0].value) { picker.value = matches[0].value; picker.dispatchEvent(new Event('change', { bubbles: true })); }
});

// My books (design/mybooks.js): repaint the board, the sheet and the tools the moment the selection changes.
if (typeof MyBooks !== 'undefined') MyBooks.subscribe(() => invalidate());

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
    root.innerHTML='<summary aria-label="Odds source status"><span class="feed-dot"></span><span class="feed-summary">Online</span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></summary>'
      +'<section class="feed-panel" aria-label="Odds sources"><div class="feed-panel-heading"><span class="feed-eyebrow">THE.BOARD · WEBSOCKET &amp; ODDS SOURCES</span><strong class="feed-headline">Online</strong></div>'
      +'<div class="feed-sources" role="list"></div>'
      +'<div class="feed-updated">Waiting for source data</div><p class="feed-note"><b>Speed</b> is how long a request to the source takes. <b>Price age</b> is how old its newest price is. A source can answer fast and still carry older prices, so both are shown. Each price on the board keeps the book it came from.</p></section>';
    if(typeof BoardHandoff!=='undefined')BoardHandoff.mountSettings(root.querySelector('.feed-panel'));
    const admin=bar.querySelector('.xadm');bar.insertBefore(root,admin || null);
    const target=document.createElement('button');target.className='feed-target';target.type='button';target.innerHTML='<span class="feed-target-dot" aria-hidden="true"></span><span class="feed-target-label">FASTEST SOURCE</span><strong>—</strong><span class="feed-target-more">Measuring</span>';target.setAttribute('aria-label','Fastest odds source. View all sources.');target.onclick=()=>{root.open=!root.open;};bar.insertAdjacentElement('afterend',target);
    const summary=root.querySelector('.feed-summary'),headline=root.querySelector('.feed-headline'),list=root.querySelector('.feed-sources'),updated=root.querySelector('.feed-updated');
    let pending=false,timer=null;
    const STATE={live:'Live',polling:'Polling',starting:'Starting',idle:'Waiting',error:'Unreachable',off:'Not connected'};
    const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    function ms(v){ if(typeof v!=='number'||!(v>=0))return '—'; return v<1000?Math.round(v)+' ms':(v/1000).toFixed(v<10000?1:0)+' s'; }
    function age(v){ if(typeof v!=='number'||!(v>=0))return '—'; const s=v/1000; return s<2?'just now':s<90?Math.round(s)+' s':s<5400?Math.round(s/60)+' min':Math.round(s/3600)+' h'; }
    function write(el,value) { if (el.textContent!==value) el.textContent=value; }
    function row(s){
      const delay=s.delaySec?'<div><span>Provider delay</span><strong>'+(s.delaySec>=60?Math.round(s.delaySec/60)+' min':s.delaySec+' s')+'</strong></div>':'';
      const how=s.pollSec?'Checks every '+(s.pollSec>=60?Math.round(s.pollSec/60)+' min':s.pollSec+' s'):(s.state==='live'?'Pushed as prices change':'');
      const err=s.error?'<p class="feed-err">'+esc(s.error)+'</p>':(s.note?'<p class="feed-msg">'+esc(s.note)+'</p>':'');
      return '<div class="feed-src" role="listitem" data-state="'+esc(s.state)+'"><div class="feed-src-head"><div><b>'+esc(s.name)+'</b><span class="feed-provider-role">'+esc(s.role)+(how?' · '+esc(how):'')+'</span></div><span class="feed-state">'+(STATE[s.state]||esc(s.state))+'</span></div>'
        +(s.state==='off'?'':'<div class="feed-src-metrics"><div><span>Speed</span><strong>'+ms(s.latencyMs)+'</strong></div><div><span>Price age</span><strong>'+age(s.dataAgeMs)+'</strong></div>'+delay+'<div><span>Games</span><strong>'+(s.events||0)+'</strong></div></div>')+err+'</div>';
    }
    async function refresh() {
      if (document.hidden || pending) return;
      pending=true;const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),4000);
      try {
        const response=await fetch('/health',{cache:'no-store',signal:controller.signal});
        if (!response.ok) throw new Error('unavailable');
        const status=await response.json();
        const sources=Array.isArray(status.sources)?status.sources:[];
        const up=sources.filter(s=>s.state==='live'||s.state==='polling');
        const live=sources.some(s=>s.state==='live');
        root.dataset.state=up.length?(live?'live':'fallback'):'fallback';
        write(summary,'Online');
        const timed=up.filter(s=>typeof s.latencyMs==='number').sort((a,b)=>a.latencyMs-b.latencyMs),best=timed[0];
        const fresh=up.filter(s=>typeof s.dataAgeMs==='number').sort((a,b)=>a.dataAgeMs-b.dataAgeMs)[0];
        write(headline,'Online · WebSocket + REST · '+up.length+' of '+sources.length+' sources reporting');
        const html=sources.map(row).join('');
        if(list.dataset.h!==html){list.dataset.h=html;list.innerHTML=html;}
        write(target.querySelector('strong'),best?ms(best.latencyMs):'—');
        write(target.querySelector('.feed-target-more'),best?best.name+(fresh?' · newest price '+age(fresh.dataAgeMs):''):'Measuring');
        target.setAttribute('aria-label','Fastest odds source: '+(best?best.name+', '+ms(best.latencyMs):'measuring')+'. View all sources.');
        write(updated,'Updated '+new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}));
      } catch {
        root.dataset.state='fallback';write(summary,'Online');write(updated,'Refreshing source status. Existing price timestamps still apply.');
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