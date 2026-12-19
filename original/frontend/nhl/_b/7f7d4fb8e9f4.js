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
/* replays.js */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root?.document)root.NHLReplay=api.createResolver({fetchImpl:root.fetch.bind(root),canPlayType:type=>root.document.createElement('video').canPlayType(type)});
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  // Public, read-only Playback API; browser requests retain viewer Origin/geo enforcement.
  // https://player.support.brightcove.com/publish/using-non-brightcove-player.html
  // https://apis.support.brightcove.com/playback/getting-started/overview-playback-api.html
  const ACCOUNT='6415718365001';
  const CONFIG_URL='https://players.brightcove.net/'+ACCOUNT+'/default_default/config.json';
  const PLAYBACK_URL='https://edge.api.brightcove.com/playback/v1/accounts/'+ACCOUNT+'/videos/';
  const MAX_PENDING=8,TIMEOUT_MS=10000;
  class ReplayError extends Error {constructor(code,message){super(message);this.name='NHLReplayError';this.code=code;}}
  const abortError=()=>{const error=new Error('Replay request cancelled.');error.name='AbortError';return error;};
  const validClip=value=>typeof value==='string'&&/^[1-9][0-9]{9,15}$/.test(value);
  function safeMedia(value){
    try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>12000)return null;
      if(!['brightcovecdn.com','boltdns.net'].some(host=>url.hostname===host||url.hostname.endsWith('.'+host)))return null;
      return url.href;
    }catch{return null;}
  }
  const requiresSSAI=data=>!!(data?.ad_config_id||data?.ssai||data?.ssai_metadata||data?.vmap);
  function selectSource(data,{canPlayType=()=>''}={}){
    if(requiresSSAI(data))throw new ReplayError('RESTRICTED_PLAYBACK','This clip requires the official NHL player.');
    const sources=(Array.isArray(data?.sources)?data.sources:[]).slice(0,100).filter(source=>{
      const src=safeMedia(source?.src);
      return src&&source.key_systems==null&&!source.drm&&!requiresSSAI(source)
        && !/\/(?:ssai|vmap|aes128|widevine|fairplay)(?:\/|\.)/i.test(new URL(src).pathname)
        && !/ssai|vmap/i.test(source.type||'');
    });
    const mp4=canPlayType('video/mp4')?sources.filter(source=>(source.container==='MP4'||source.type==='video/mp4')
      && (!source.codec||source.codec==='H264')&&Number.isFinite(source.height)&&source.height>0&&source.height<=720
      && /\.mp4$/i.test(new URL(source.src).pathname)).sort((a,b)=>b.height-a.height||(a.avg_bitrate||Infinity)-(b.avg_bitrate||Infinity))[0]:null;
    const hls=canPlayType('application/vnd.apple.mpegurl')?sources.find(source=>/^(?:application\/x-mpegurl|application\/vnd\.apple\.mpegurl)$/i.test(source.type)
      && /\.m3u8$/i.test(new URL(source.src).pathname)):null;
    const selected=mp4||hls;
    if(!selected)throw new ReplayError('UNSUPPORTED_MEDIA','A native replay is unavailable. Open the NHL original.');
    return {src:safeMedia(selected.src),type:mp4?'video/mp4':'application/vnd.apple.mpegurl',poster:safeMedia(data.poster),title:typeof data.name==='string'?data.name.slice(0,256):'NHL replay'};
  }
  function cacheTTL(headers){
    const control=headers?.get?.('cache-control')||'';
    if(/(?:^|,)\s*(?:no-store|no-cache)\b/i.test(control))return 0;
    const match=/(?:^|,)\s*max-age=(\d+)\b/i.exec(control);if(!match)return 0;
    const age=Math.max(0,Number(headers?.get?.('age'))||0);
    return Math.min(300000,Math.max(0,Number(match[1])-age)*1000);
  }
  function observe(task,signal){
    if(!signal)return task.then(value=>({...value}));
    if(signal.aborted)return Promise.reject(abortError());
    return new Promise((resolve,reject)=>{
      const aborted=()=>{signal.removeEventListener('abort',aborted);reject(abortError());};
      signal.addEventListener('abort',aborted,{once:true});
      task.then(value=>{signal.removeEventListener('abort',aborted);resolve({...value});},error=>{signal.removeEventListener('abort',aborted);reject(error);});
    });
  }
  function createResolver({fetchImpl=globalThis.fetch?.bind(globalThis),now=Date.now,canPlayType=()=>'',setTimer=setTimeout,clearTimer=clearTimeout}={}){
    let config=null,configTask=null;
    const pending=new Map();
    async function jsonRequest(url,headers){
      const controller=new AbortController(),timer=setTimer(()=>controller.abort(),TIMEOUT_MS);
      try{
        const response=await fetchImpl(url,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',headers,signal:controller.signal});
        if(!response.ok)throw new ReplayError(response.status===401||response.status===403?'ACCESS_DENIED':response.status===404?'NOT_FOUND':'UNAVAILABLE',
          response.status===401||response.status===403?'This replay is unavailable for this viewer.':'Replay metadata is temporarily unavailable.');
        return {data:await response.json(),headers:response.headers};
      }catch(error){if(error instanceof ReplayError)throw error;throw new ReplayError('UNAVAILABLE','Replay metadata is temporarily unavailable.');}
      finally{clearTimer(timer);}
    }
    function policy(){
      if(config&&config.until>now())return Promise.resolve(config.key);
      if(configTask)return configTask;
      configTask=(async()=>{
        const {data,headers}=await jsonRequest(CONFIG_URL,{Accept:'application/json'});
        if(String(data?.account_id)!==ACCOUNT||requiresSSAI(data)||typeof data.video_cloud?.policy_key!=='string'||!data.video_cloud.policy_key||data.video_cloud.policy_key.length>4096)
          throw new ReplayError('RESTRICTED_PLAYBACK','This clip requires the official NHL player.');
        config={key:data.video_cloud.policy_key,until:now()+cacheTTL(headers)};return config.key;
      })().finally(()=>{configTask=null;});
      return configTask;
    }
    async function load(clip){
      const key=await policy();
      const {data}=await jsonRequest(PLAYBACK_URL+clip,{Accept:'application/json;pk='+key});
      if(String(data?.id)!==clip||String(data?.account_id)!==ACCOUNT)throw new ReplayError('UNAVAILABLE','The requested replay is unavailable.');
      return selectSource(data,{canPlayType});
    }
    function resolve(clip,{signal}={}){
      if(!validClip(clip))return Promise.reject(new ReplayError('INVALID_CLIP','Invalid NHL replay.'));
      if(signal?.aborted)return Promise.reject(abortError());
      let task=pending.get(clip);
      if(!task){
        if(pending.size>=MAX_PENDING)return Promise.reject(new ReplayError('BUSY','Replay requests are busy. Try again shortly.'));
        // Keep only in-flight metadata. Playback responses use no-store and signed
        // URLs expire; a completed/error response is never cached or persisted.
        task=load(clip).finally(()=>pending.delete(clip));pending.set(clip,task);
      }
      // Cancelling one dialog only cancels its wait, never another viewer's shared fetch.
      return observe(task,signal);
    }
    return Object.freeze({resolve});
  }
  return {createResolver,selectSource,validClip,cacheTTL,ACCOUNT,CONFIG_URL,PLAYBACK_URL};
});

;
/* vas.js */
'use strict';
// Goalie Matrix + VAS badges for the NHL board. Reads the `vas` object the server attaches to each game.
// DIAMOND is the proven tier (beat the no-vig close on the 2024-26 holdout); GOLD is a lean, not proven.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const odds = o => Number.isFinite(o) ? (o > 0 ? '+' + o : String(o)) : '—';
  const pct = p => Number.isFinite(p) ? Math.round(p * 100) + '%' : '—';
  const time = s => { try { return new Date(s).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  const TIER = { DIAMOND: '💎 DIAMOND', GOLD: '🥇 GOLD', PASS: '⛔ PASS' };
  const bookName = key => (typeof NH !== 'undefined' && NH.books.find(b => b.key === key)?.name) || key;

  function goalie(v, side, g) {
    const x = v.goalies && v.goalies[side]; if (!x || !x.id) return '<span class="vm-muted">Unknown</span>';
    const conf = v.confirmed && v.confirmed[side];
    const status = conf ? (conf === x.id ? '<span class="vm-ok" title="Confirmed by the NHL">✅</span>' : '<span class="vm-bad" title="NHL confirmed a different starter">⚠️</span>')
      : '<span class="vm-muted" title="Projected from recent starts">⏳</span>';
    const flags = [x.backToBack ? '<span class="vm-flag" title="Started last night">B2B</span>' : '', x.share10 < 0.6 ? '<span class="vm-flag" title="Split crease: started under 60% of the last 10">Split</span>' : ''].join('');
    const gs = Number.isFinite(x.gsax100) ? (x.gsax100 > 0 ? '+' : '') + x.gsax100.toFixed(2) : '—';
    return `<span class="vm-g"><strong>${esc(x.name || '#' + x.id)}</strong> ${status}${flags}<small>GSAx/100 ${gs} · ${Math.round((x.share10 || 0) * 10)}/10 starts</small></span>`;
  }
  function play(v, g) {
    if (!v.tier || v.tier === 'PASS' || !v.entry) return `<span class="vm-muted">${esc(v.reason || 'No edge')}</span>`;
    const team = v.side === 'home' ? g.home.abbr : g.away.abbr;
    return `<strong>${esc(team)} ML ${odds(v.entry.odds)}</strong><small>best at ${esc(bookName(v.entry.book))} · model ${pct(v.side === 'home' ? v.pHome : 1 - v.pHome)} vs market ${pct(v.market && (v.side === 'home' ? v.market.prob : 1 - v.market.prob))}</small>`;
  }
  function badge(g) {
    const v = g.vas; if (!v || (v.tier !== 'DIAMOND' && v.tier !== 'GOLD') || !v.entry) return '';
    const team = v.side === 'home' ? g.home.abbr : g.away.abbr;
    return `<div class="vas-badge vas-${v.tier.toLowerCase()}" title="${v.tier === 'DIAMOND' ? 'Proven tier: beat the closing line on the 2024-26 holdout' : 'Lean: not proven on its own'}">${TIER[v.tier]} · ${esc(team)} ML ${odds(v.entry.odds)} <span>${esc(bookName(v.entry.book))}</span></div>`;
  }
  function render(games) {
    const el = document.getElementById('goalie-matrix'); if (!el) return;
    const rows = games.filter(g => !g.final && g.vas && g.vas.status === 'OK');
    const off = games.find(g => g.vas && g.vas.status !== 'OK');
    let html;
    if (!rows.length) {
      html = `<div class="vm-empty"><strong>Goalie Matrix</strong><span>${esc(off ? off.vas.reason : 'No upcoming regular-season games on this slate.')} Signals start with the regular season.</span></div>`;
    } else {
      html = `<div class="vm-head"><div><strong>Full-slate Goalie Matrix</strong><span>Projected starters, GSAx and the VAS line-movement signal. 💎 = proven tier · 🥇 = lean · ⏳ projected · ✅ confirmed</span></div></div>
      <div class="vm-scroll"><table class="vm-table"><thead><tr><th>Time</th><th>Matchup</th><th>Away goalie</th><th>Home goalie</th><th>Goalie edge</th><th>VAS</th><th>Play</th></tr></thead><tbody>` +
        rows.map(g => { const v = g.vas; const edgeTeam = v.goalieEdge > 0 ? g.home.abbr : g.away.abbr;
          return `<tr class="vm-${(v.tier || 'pass').toLowerCase()}"><td>${esc(time(g.start))}</td><td><strong>${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</strong></td>
          <td>${goalie(v, 'away', g)}</td><td>${goalie(v, 'home', g)}</td>
          <td>${Math.abs(v.goalieEdge) < 0.05 ? 'Even' : esc(edgeTeam) + ' +' + Math.abs(v.goalieEdge).toFixed(2)}</td>
          <td class="vm-tier">${TIER[v.tier] || '—'}</td><td class="vm-play">${play(v, g)}</td></tr>`; }).join('') + '</tbody></table></div>';
    }
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  window.NHVas = { badge, render };
})();

;
/* app.js */
'use strict';
const NH={games:new Map(),books:[],bets:[],me:{role:'guest'},date:'',selected:'',market:'ml',view:'board',connected:false,dialogId:null,detail:null,player:null};
const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const american=v=>Number.isFinite(v)?v>0?'+'+v:String(v):'—';
const num=v=>v===''?null:Number(v),time=v=>new Date(v).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const bookName=key=>NH.books.find(b=>b.key===key)?.name||key;
function toastText(t){$('nh-toast').textContent=t;$('nh-toast').style.display='block';clearTimeout(toastText.timer);toastText.timer=setTimeout(()=>$('nh-toast').style.display='none',4500);}
async function request(url,options={}){const r=await fetch(url,{...options,headers:{'content-type':'application/json',...options.headers},signal:AbortSignal.timeout(12000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Request unavailable');return d;}
function setGames(data){NH.date=data.date;NH.books=data.books||NH.books;NH.bets=data.bets||[];NH.me=data.me||NH.me;if(!NH.selected)NH.selected=data.date;if(NH.selected===data.date)NH.games=new Map((data.week?.games||[]).map(g=>[g.id,g]));$('slate-date').value=NH.selected;$('feed-note').textContent=data.health?.scheduleError||'';paint();}
function currentQuote(c){const g=NH.games.get(String(c.gid));if(!NH.connected||!g||g.final||!['in','pre'].includes(g.state))return null;return g.books?.[c.book]?.integrity?.[c.market]?.[c.side]||null;}
function selection(g,m,s,q){return m==='ml'?g[s]?.abbr:m==='s'?g[s]?.abbr+' '+(q?.line_value>0?'+':'')+(q?.line_value??'—'):(s==='over'?'O':'U')+' '+(q?.line_value??'—');}
function fresh(q){if(!NH.connected||!q||q.market_status!=='active'||q.conflicted||q.freshness==='STALE')return false;const at=Date.parse(q.source_observed_at||q.provider_received_at),age=Date.now()-at;return age>=0&&age<=(q.is_live?30000:q.source==='sharp'?120000:600000);}
function price(g,book,market,side){const q=g.books?.[book]?.integrity?.[market]?.[side],label=selection(g,market,side,q);const context={sport:'nhl',gid:g.id,book,market,side,label:bookName(book)+' · '+g.away.abbr+' @ '+g.home.abbr+' · '+label+' '+american(q?.american_odds)};
 if(!q)return '<span class="nh-price quiet"><small>'+esc(label)+'</small>—</span>';
 const ok=fresh(q),stamp=q.source_observed_at?'Source quote':'Provider delivery';const html='<button class="nh-price'+(ok?'':' quiet')+'" type="button" data-ticket="'+esc([g.id,book,market,side].join('|'))+'" title="'+esc(stamp+' · '+(q.source_observed_at||q.provider_received_at||'Time unavailable'))+'"><span>'+esc(label)+'</span><b>'+american(q.american_odds)+(ok?'<i class="price-dot" aria-label="Recently received"></i>':'<small> '+(q.market_status!=='active'?'Paused':'Delayed')+'</small>')+'</b></button>';
 return ok&&window.BoardHandoff?BoardHandoff.cell(q,context,html):html;
}
function gameState(g){return g.final?'Final':g.state==='in'?(g.intermission?'Intermission':'P'+g.period+' · '+(g.clock||'Live')):time(g.start);}
/* The Model column (cached model read: the server's vas object, computed once per history build in lib/vas.js).
   The NHL model predicts who wins (pHome), shown as a no-vig fair moneyline. It has no goal-margin or totals stage,
   so the puck line and the total show a dash, with the reason in the tooltip. Pregame only. Estimates, not picks. */
const MODEL_TIP={ml:"The model's fair moneyline: its win chance for each side (team, goalie and lineup fundamentals) with no vig. An estimate, not a pick.",s:'No model number: the NHL model predicts who wins, not by how many goals, so it has no fair puck line.',t:'No model number: the NHL model has no totals stage.'};
// Before puck drop and on finished games (the pregame number); hidden while a game is in play.
function modelHome(g){const v=g.vas;return v&&v.status==='OK'&&v.pHome>0&&v.pHome<1?v.pHome:null;}
function fairAm(p){if(!(p>0&&p<1))return null;if(window.BoardFair)return BoardFair.american(p);const v=p>=.5?-100*p/(1-p):100*(1-p)/p;return Math.abs(v)>2500?null:Math.round(v);}
const signed=v=>v==null?'—':v>0?'+'+v:'−'+Math.abs(v);

// Model vs best price (moneyline, pregame): the model's fair price for each side beside the best price you can take, and the
// expected value of taking that best price if the model is right. Hidden in play and after the game: the model is pregame.
function vsBest(g,s,b){const p=modelHome(g);if(p==null||NH.market!=='ml'||g.state!=='pre'||g.final)return null;const ps=s==='home'?p:1-p,fair=fairAm(ps);if(fair==null)return null;
 const q=b&&b.q?Number(b.q.american_odds):null,ev=q==null?null:ps*dec(q)-1;return {fair,q,ev,ps};}
function vsHTML(g,s1,s2,b1,b2){const one=(s,b)=>{const v=vsBest(g,s,b);if(!v)return '';const team=s==='home'?g.home.abbr:s==='away'?g.away.abbr:s;
  const pos=v.ev!=null&&v.ev>0.005,tip='Model fair price for '+team+' '+signed(v.fair)+(v.q!=null?' · best '+signed(v.q)+(b?' at '+bookName(b.book):'')+' · expected value '+(v.ev>=0?'+':'−')+Math.abs(v.ev*100).toFixed(1)+'% per $1 if the model is right':' · no fresh price');
  return '<span class="mdl-vs-i'+(pos?' pos':'')+'" title="'+esc(tip)+'"><b>'+esc(team)+'</b> model '+signed(v.fair)+(v.q!=null?' <i>vs</i> '+signed(v.q)+' <em>'+(v.ev>=0?'+':'−')+Math.abs(v.ev*100).toFixed(1)+'%</em>':'')+'</span>';};
 const a=one(s1,b1),c=one(s2,b2);return a||c?'<div class="mdl-vs">'+a+c+'</div>':'';}
function modelFoot(g){const p=modelHome(g);if(p==null||NH.market!=='ml')return '';const fav=p>=.5?'home':'away',v=fairAm(fav==='home'?p:1-p);return v==null?'':'<span class="mdl-b" title="'+esc(MODEL_TIP.ml)+'"><i>Model</i><b>'+esc(g[fav].abbr+' '+signed(v))+'</b></span>';}
// My books (design/mybooks.js): the books this user starred; nothing is highlighted until they pick some.
const isMyBook=k=>!!(window.MyBooks&&MyBooks.has(k)),myBkCls=k=>isMyBook(k)?' my-bk':'',myBkStar=k=>isMyBook(k)?'<span class="my-bk-star" aria-hidden="true">★</span>':'';
function myBooksPanel(){const el=$('nh-mybooks');if(!el||!window.MyBooks)return;const html=MyBooks.pickerHTML(NH.books.filter(b=>b.key!=='cons'&&b.key!=='open'));if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}const n=MyBooks.size(),lbl=$('nh-mybooks-n');if(lbl)lbl.textContent=n?String(n):'';}
if(window.MyBooks)MyBooks.subscribe(()=>paint());
function slateOverview(games,live){const books=new Set(games.flatMap(g=>Object.keys(g.books||{}))).size,clips=games.reduce((n,g)=>n+(g.goals||[]).filter(x=>x.clip).length,0);$('slate-overview').innerHTML=[['Games',games.length],['Live now',live.length],['Books covered',books],['Goal replays',clips]].map(([label,value],i)=>'<div class="slate-stat'+(i===1&&value?' active':'')+'"><span>'+label+'</span><strong>'+value+'</strong></div>').join('');}

/* ================================================================ the board
   The same odds board as NFL, NCAAF and MLB: Moneyline / Puck line / Total; on desktop every book is a column with the
   Model, Market and Best lanes first; on phones each game shows the chosen book (Market by default) and Best. In play
   only in-play quotes are shown (lib/hockey.js drops the rest too); a book with no live price shows a dash, never its
   pregame number. Quotes that are not fresh are reference only: dimmed, never Best, never a one-tap ticket. */
const SIDES=m=>m==='t'?['over','under']:['away','home'];
const MKT_NAME={ml:'Moneyline',s:'Puck line',t:'Total'};
const dec=o=>o>0?1+o/100:1+100/-o;
NH.phBook=(()=>{try{return localStorage.getItem('nh.phBook')||'mkt';}catch{return 'mkt';}})();
function quoteOf(g,book,m,s){const q=g.books?.[book]?.integrity?.[m]?.[s];if(!q||!Number.isFinite(Number(q.american_odds)))return null;if(g.state==='in'&&q.is_live!==true)return null;return q;}
function lineMain(m,s,q){if(m==='ml')return american(Number(q.american_odds));const v=Number(q.line_value);if(!Number.isFinite(v))return '—';return m==='t'?(s==='over'?'o':'u')+v:(v>0?'+':v<0?'−':'')+(v===0?'PK':Math.abs(v));}
function betterQ(m,s,a,b){if(!b)return true;if(m!=='ml'){const la=Number(a.line_value),lb=Number(b.line_value);if(la!==lb)return m==='t'?(s==='over'?la<lb:la>lb):la>lb;}return dec(Number(a.american_odds))>dec(Number(b.american_odds));}
// Every book, always, as on the football boards (owner: "all books everywhere"): the same sportsbook columns as NFL
// and NCAAF, with a dash where a book has no NHL price yet, plus any other book that does have one on this slate.
const NH_BASE_BOOKS=['circa','pin','stn','boom','czr','mgm','sp','wg','wynn','dk','fd','bet365','betonline','hardrock','betr','bovada','novig','1xbet','ps3838','betrivers','betus','bet105','bookmaker','lowvig','mybookie','stake','thescore','thunderpick','versus'];
function boardBooks(games){const have=new Set(games.flatMap(g=>Object.keys(g.books||{})));const order=NH.books.map(b=>b.key);const all=new Set([...NH_BASE_BOOKS.filter(k=>order.includes(k)),...have]);return [...all].sort((a,b)=>(a==='pin'?-1:b==='pin'?1:0)||((order.indexOf(a)+1||999)-(order.indexOf(b)+1||999))||bookName(a).localeCompare(bookName(b)));}
function bestOf(g,m,s){let best=null;for(const book of Object.keys(g.books||{})){const q=quoteOf(g,book,m,s);if(!q||!fresh(q))continue;if(betterQ(m,s,q,best?.q))best={book,q};}return best;}
// Market: the median fresh price (moneyline) or, for lines, the most common fresh line and the median price at it.
function marketOf(g,m,s){const qs=Object.keys(g.books||{}).map(b=>quoteOf(g,b,m,s)).filter(q=>q&&fresh(q));if(!qs.length)return null;
 let pool=qs;if(m!=='ml'){const count=new Map();for(const q of qs)count.set(Number(q.line_value),(count.get(Number(q.line_value))||0)+1);const line=[...count.entries()].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0];pool=qs.filter(q=>Number(q.line_value)===line);}
 const ps=pool.map(q=>1/dec(Number(q.american_odds))).sort((a,b)=>a-b),p=ps.length%2?ps[ps.length>>1]:(ps[ps.length/2-1]+ps[ps.length/2])/2;
 const o=p>=.5?-Math.round(100*p/(1-p)):Math.round(100*(1-p)/p);return {q:{american_odds:o,line_value:pool[0].line_value},n:qs.length};}
function cell(g,book,m,s,best,sub){const q=quoteOf(g,book,m,s);
 if(!q)return '<span class="px na" title="'+esc(g.state==='in'?bookName(book)+' has no live price for this game.':bookName(book)+' has no price posted.')+'">—'+(g.state==='in'&&!g.final?'<small>No live price</small>':'')+'</span>';
 const ok=fresh(q);
 // in play a quote that is not fresh is not a price: no number at all, just why (a delayed in-play quote can be minutes old)
 if(g.state==='in'&&!ok){
  // In play, a quote past the 30 s budget is not a price you can act on: it is never best and never a ticket. Seen
  // within the last 90 s it still shows its number, dimmed, with its age; older than that only why it is missing.
  const ageS=Math.round((Date.now()-Date.parse(q.source_observed_at||q.provider_received_at))/1000);
  if(q.market_status==='active'&&!q.conflicted&&Number.isFinite(ageS)&&ageS>=0&&ageS<=90){const m0=lineMain(m,s,q),o0=american(Number(q.american_odds));
   return '<span class="px num old" title="'+esc(bookName(book)+': last seen '+ageS+'s ago, past the 30 s in-play budget. Shown for reference; not a best price and not a ticket.')+'">'+esc(m0)+'<small>'+esc((m!=='ml'?o0+' · ':'')+ageS+'s')+'</small></span>';}
  return '<span class="px na" title="'+esc(bookName(book)+': its in-play quote is delayed or paused, so no number is shown.')+'">—<small>'+(q.market_status!=='active'?'Paused':'Delayed')+'</small></span>';}
 const isBest=!!(ok&&best&&(best.book===book||(Number(q.american_odds)===Number(best.q.american_odds)&&(m==='ml'||Number(q.line_value)===Number(best.q.line_value))))),main=lineMain(m,s,q),odds=american(Number(q.american_odds));
 const smalls=(m!=='ml'?odds+' ':'')+(sub||'');const label=bookName(book)+' · '+g.away.abbr+' @ '+g.home.abbr+' · '+selection(g,m,s,q)+' '+odds+(isBest?' · best price':'')+(ok?'':' · reference only');
 const cls='px num'+(isBest?' best':'')+(ok?'':' old')+myBkCls(book);
 if(!ok)return '<span class="'+cls+'" title="'+esc(label+' · '+(q.market_status!=='active'?'Paused':'Delayed or stale'))+'">'+esc(main)+'<small>'+esc((m!=='ml'?odds+' · ':'')+(q.market_status!=='active'?'Paused':'Delayed'))+'</small></span>';
 const html='<button type="button" class="'+cls+'" data-ticket="'+esc([g.id,book,m,s].join('|'))+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+esc(main)+(smalls.trim()?'<small>'+esc(smalls.trim())+'</small>':'')+'</button>';
 return window.BoardHandoff?BoardHandoff.cell(q,{sport:'nhl',gid:g.id,book,market:m,side:s,label},html):html;}
function marketCell(g,m,s){const mk=marketOf(g,m,s);if(!mk)return '<span class="px na">—'+(g.state==='in'&&!g.final?'<small>No live price</small>':'')+'</span>';const q=mk.q;return '<span class="px num mkt" title="'+esc('Market: the median fresh price across '+mk.n+' book'+(mk.n===1?'':'s')+'. Not a price you can take.')+'">'+esc(lineMain(m,s,q))+'<small>'+esc((m!=='ml'?american(q.american_odds)+' · ':'')+mk.n+' bk')+'</small></span>';}
function modelSide(g,s){const p=modelHome(g);if(p==null||NH.market!=='ml')return '—';return signed(fairAm(s==='home'?p:1-p));}
function teamLine(g,side){const t=g[side];const trail=g.state!=='pre'&&g.home.score!=null&&g.away.score!=null&&g.home.score!==g.away.score&&(side==='home'?g.home.score<g.away.score:g.away.score<g.home.score);return '<span class="nb-tm'+(trail?' trail':'')+'">'+(t.logo?'<img src="'+esc(t.logo)+'" alt="" loading="lazy">':'<span class="team-monogram">'+esc(t.abbr)+'</span>')+'<span class="nb-nm"><b>'+esc(t.abbr)+'</b><span>'+esc(t.name)+'</span></span><span class="nb-sc num">'+(g.state==='pre'?'':t.score??'')+'</span></span>';}
function statusHTML(g){return g.state==='in'?'<b class="nb-live"><i class="dot"></i>'+esc(gameState(g))+'</b>':'<b>'+esc(gameState(g))+'</b>';}
function tableHTML(games,books){const m=NH.market,[s1,s2]=SIDES(m);
 const head='<thead><tr><th class="l stk">Matchup</th><th class="mdl-th" title="'+esc(MODEL_TIP[m])+'">Model</th><th title="The median fresh price across the books">Market</th><th>Best</th>'+books.map(b=>'<th data-bk="'+esc(b)+'" data-bk-move tabindex="0"'+(isMyBook(b)?' class="my-bk"':'')+' title="'+esc(bookName(b)+(isMyBook(b)?' · one of my books':'')+' · drag, or Alt+Arrow, to move this column')+'">'+myBkStar(b)+esc(bookName(b))+'</th>').join('')+'<th>Replays</th></tr></thead>';
 const rows=games.map(g=>{const b1=bestOf(g,m,s1),b2=bestOf(g,m,s2),clips=(g.goals||[]).filter(x=>x.clip).length,p=modelHome(g);
  const tip=p==null?(g.state!=='pre'&&!g.final?'No model read for this game.':(g.vas&&g.vas.reason)||'No model read for this game yet.'):MODEL_TIP[m];
  return '<tr data-game-row="'+esc(g.id)+'"><td class="l stk"><button type="button" class="nb-mu" data-game="'+esc(g.id)+'" aria-label="'+esc(g.away.name+' at '+g.home.name+': game room')+'"><span class="nb-st">'+statusHTML(g)+(g.preseason?'<small>Preseason</small>':'')+'</span><span class="nb-tms">'+teamLine(g,'away')+teamLine(g,'home')+'</span></button></td>'
   +'<td class="mdl-td" title="'+esc(tip)+'"><div class="st2"><span class="px num mdl">'+modelSide(g,s1)+'</span><span class="px num mdl">'+modelSide(g,s2)+'</span></div></td>'
   +'<td><div class="st2">'+marketCell(g,m,s1)+marketCell(g,m,s2)+'</div></td>'
   +'<td><div class="st2">'+(b1?cell(g,b1.book,m,s1,b1,bookName(b1.book)):'<span class="px na">—</span>')+(b2?cell(g,b2.book,m,s2,b2,bookName(b2.book)):'<span class="px na">—</span>')+'</div>'+vsHTML(g,s1,s2,b1,b2)+'</td>'
   +books.map(b=>'<td'+(isMyBook(b)?' class="my-bk"':'')+'><div class="st2">'+cell(g,b,m,s1,b1)+cell(g,b,m,s2,b2)+'</div></td>').join('')
   +'<td>'+(clips?'<button type="button" class="goal-watch" data-goals="'+esc(g.id)+'"><span class="play-glyph">▶</span> '+clips+'</button>':'<span class="clip-pending">'+(g.state==='pre'?'After puck drop':'Pending')+'</span>')+'</td></tr>';}).join('');
 return '<div class="nb-wrap" tabindex="0" role="region" aria-label="Every sportsbook. Scroll sideways for all books."><table class="nb-table has-model">'+head+'<tbody>'+rows+'</tbody></table></div>';}
function phoneHTML(games){const m=NH.market,[s1,s2]=SIDES(m),pb=NH.phBook;
 const head='<div class="nb-hd" aria-hidden="true"><span>'+MKT_NAME[m]+'</span><span>'+(pb==='mkt'?'Market':myBkStar(pb)+esc(bookName(pb)))+'</span><span>Best</span></div>';
 return '<div class="nb-card">'+head+games.map(g=>{const row=(side,ps)=>{const b=bestOf(g,m,ps);return '<div class="nb-r">'+teamLine(g,side)+(pb==='mkt'?marketCell(g,m,ps):cell(g,pb,m,ps,null))+(b?cell(g,b.book,m,ps,b,(isMyBook(b.book)?'★':'')+bookName(b.book)):'<span class="px na">—</span>')+'</div>';};
  const clips=(g.goals||[]).filter(x=>x.clip).length;
  return '<div class="nb-g" data-game-row="'+esc(g.id)+'">'+row('away',s1)+row('home',s2)+vsHTML(g,'away','home',bestOf(g,'ml','away'),bestOf(g,'ml','home'))+'<div class="nb-f">'+modelFoot(g)+statusHTML(g)+(g.preseason?'<span>Preseason</span>':'')+(clips?'<button type="button" class="goal-watch" data-goals="'+esc(g.id)+'"><span class="play-glyph">▶</span> Goals '+clips+'</button>':'')+'<button type="button" class="nb-room" data-game="'+esc(g.id)+'">Game room <span aria-hidden="true">›</span></button></div></div>';}).join('')+'</div>';}
// My books (design/mybooks.js): "My books only" filters the columns; the order is yours, or your books first.
const arrangeBooks=keys=>window.MyBooks&&MyBooks.arrange?MyBooks.arrange(keys.map(key=>({key}))).map(b=>b.key):keys;
function boardHTML(shown){const books=arrangeBooks(boardBooks(shown));const live=shown.filter(g=>g.state==='in'),soon=shown.filter(g=>g.state==='pre'&&!g.final),done=shown.filter(g=>g.final||g.state==='post');
 const sec=(title,list,note)=>list.length?'<div class="nb-grp"><h2>'+esc(title)+'</h2><span>'+list.length+' game'+(list.length===1?'':'s')+(note?' · '+note:'')+'</span></div>'+phoneHTML(list)+tableHTML(list,books):'';
 const bar=window.MyBooks&&MyBooks.viewBarHTML&&shown.length?'<div class="odds-bkv">'+MyBooks.viewBarHTML(NH.books.filter(b=>b.key!=='cons'&&b.key!=='open'))+'</div>':'';
 return bar+sec('Live',live,'in-play prices only')+sec('Up next',soon)+sec('Final',done,'prices closed');}
function syncPhBook(){const el=$('nh-phbook');if(!el)return;const keys=boardBooks([...NH.games.values()]);if(NH.phBook!=='mkt'&&!keys.includes(NH.phBook))keys.unshift(NH.phBook);const html='<option value="mkt">Market</option>'+keys.map(k=>'<option value="'+esc(k)+'"'+(k===NH.phBook?' selected':'')+'>'+(isMyBook(k)?'★ ':'')+esc(bookName(k))+'</option>').join('');if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}el.value=NH.phBook;}
function headline(games,live){const goals=games.reduce((n,g)=>n+(g.goals||[]).length,0),d=NH.selected||NH.date,today=d===NH.date;
 let when='';try{when=new Date(d+'T12:00:00').toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'});}catch{}
 $('nh-dayline').innerHTML='<span class="league-mark">NHL</span>'+(live.length?'<span class="dot"></span>':'')+esc((today?'Today · ':'')+when)+(games.some(g=>g.preseason)?' · Preseason':'');
 $('nh-title').textContent=goals?goals+' goal'+(goals===1?'':'s')+(today?' tonight':''):games.length?games.length+' game'+(games.length===1?'':'s')+(today?' tonight':''):'No games';}

/* ================================================================ latest goal (hero)
   The newest official NHL clip on the slate, playing muted and looping like MLB's latest home run, with 1×, ½ and ¼
   speed and the recent goals beside it. Clips resolve in the browser through replays.js (Brightcove playback: MP4, or
   HLS where only that plays, e.g. Safari). If a clip cannot play here it falls back to "Open on NHL.com", never blank. */
NH.seen=new Map();NH.hero={clip:null,pinned:false,ctl:null,video:null,rate:1};
function allGoals(){const now=Date.now(),out=[];for(const g of NH.games.values())for(const x of g.goals||[]){if(!NH.seen.has(x.id))NH.seen.set(x.id,now);out.push({...x,g});}
 const clock=t=>{const [a,b]=String(t||'0:0').split(':').map(Number);return (a||0)*60+(b||0);};
 return out.sort((a,b)=>NH.seen.get(b.id)-NH.seen.get(a.id)||(b.g.state==='in')-(a.g.state==='in')||Date.parse(b.g.start)-Date.parse(a.g.start)||(b.period||0)-(a.period||0)||clock(b.time)-clock(a.time));}
function goalLine(x){return x.team+' · P'+x.period+' '+x.time+' · '+x.g.away.abbr+' '+(x.away??'–')+'–'+(x.home??'–')+' '+x.g.home.abbr;}
function heroPause(){const v=NH.hero.video;if(v&&!v.paused){v.pause();NH.hero.wasPlaying=true;}}
function heroResume(){const v=NH.hero.video;if(v&&NH.hero.wasPlaying){NH.hero.wasPlaying=false;v.play().catch(()=>{});}}
function heroRate(r){const v=NH.hero.video;NH.hero.rate=r;if(v)v.playbackRate=r;document.querySelectorAll('[data-hero-rate]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.heroRate)===r)));}
function heroFallback(x,why){const box=document.querySelector('#nh-hero .nh-hero-v');if(!box)return;NH.hero.video=null;box.innerHTML='<a class="nh-hero-fb" href="'+esc(x.url||'https://www.nhl.com/video/')+'" target="_blank" rel="noopener"><span class="play-glyph">▶</span><strong>'+esc(x.player)+'</strong><span>'+esc(goalLine(x))+'</span><em>'+esc(why)+' Open on NHL.com ↗</em></a>';}
async function loadHero(x){NH.hero.ctl?.abort();const ctl=new AbortController();NH.hero.ctl=ctl;NH.hero.clip=x.clip;const el=$('nh-hero');
 el.innerHTML='<div class="nh-hero-h"><span class="nh-hero-k"><i class="dot"></i>'+(NH.hero.pinned?'Goal replay':'Latest goal')+'</span><span class="nh-hero-m">'+esc('P'+x.period+' '+x.time+(x.strength&&x.strength!=='ev'?' · '+String(x.strength).toUpperCase():''))+'</span></div>'
  +'<div class="nh-hero-v"><video id="nh-hero-video" muted autoplay loop playsinline preload="metadata" aria-label="'+esc(x.player+' goal, official NHL replay')+'"></video><div class="nh-hero-cap"><strong>'+esc(x.player)+'</strong><span>'+esc(goalLine(x))+'</span></div></div>'
  +'<div class="nh-hero-ctl"><span>Speed</span>'+[1,.5,.25].map(r=>'<button type="button" data-hero-rate="'+r+'" aria-pressed="'+(r===NH.hero.rate)+'">'+(r===1?'1×':r===.5?'½×':'¼×')+'</button>').join('')+'<button type="button" class="nh-hero-room" data-goals="'+esc(x.g.id)+'">Game room replays ›</button>'+(x.url?'<a class="nh-hero-nhl" href="'+esc(x.url)+'" target="_blank" rel="noopener">NHL.com ↗</a>':'')+'</div>';
 const v=$('nh-hero-video');NH.hero.video=v;v.addEventListener('error',()=>{if(NH.hero.video===v)heroFallback(x,'This replay will not play here.');});
 v.addEventListener('loadedmetadata',()=>{v.playbackRate=NH.hero.rate;});
 try{const media=await NHLReplay.resolve(x.clip,{signal:ctl.signal});if(ctl.signal.aborted||NH.hero.video!==v)return;v.src=media.src;if(media.poster)v.poster=media.poster;v.load();v.playbackRate=NH.hero.rate;if(!NH.dialogId)v.play().catch(()=>{});}
 catch(e){if(!ctl.signal.aborted)heroFallback(x,e&&e.code==='ACCESS_DENIED'?'The NHL limits this replay by region.':'The replay is not available to play here.');}}
function renderHero(){const goals=allGoals(),clips=goals.filter(x=>x.clip),el=$('nh-hero');
 if(!clips.length){NH.hero.ctl?.abort();NH.hero.clip=null;NH.hero.video=null;const next=[...NH.games.values()].filter(g=>g.state==='pre').sort((a,b)=>a.start.localeCompare(b.start))[0];const html='<div class="nh-hero-h"><span class="nh-hero-k">Latest goal</span></div><div class="nh-hero-v nh-hero-empty"><span class="play-glyph">▶</span><strong>'+(goals.length?'Replays are on the way':'The next goal plays here')+'</strong><span>'+(goals.length?'The NHL publishes each clip a few minutes after the goal.':next?'First puck drop '+esc(time(next.start))+'. Official NHL clips, muted, with ½ and ¼ speed.':'Official NHL clips, muted, with ½ and ¼ speed.')+'</span></div>';if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}}
 else{el.dataset.html='';const pick=(NH.hero.pinned&&clips.find(x=>x.clip===NH.hero.clip))||clips[0];if(pick.clip!==NH.hero.clip)loadHero(pick);}
 const recent=goals.slice(0,8).map(x=>x.clip?'<button type="button" class="nh-rg'+(x.clip===NH.hero.clip?' on':'')+'" data-hero-clip="'+esc(x.clip)+'" aria-label="'+esc('Play '+x.player+' goal')+'"><span class="play-glyph">▶</span><span><strong>'+esc(x.player)+'</strong><small>'+esc(goalLine(x))+'</small></span></button>':'<div class="nh-rg pending"><span class="play-glyph">·</span><span><strong>'+esc(x.player)+'</strong><small>'+esc(goalLine(x))+' · replay pending</small></span></div>').join('');
 const html='<p class="nh-recent-h">Recent goals</p>'+(recent||'<p class="muted">Goals appear here as they are scored.</p>');const side=$('nh-recent');if(side.dataset.html!==html){side.innerHTML=html;side.dataset.html=html;}}
function heroPick(clip){const x=allGoals().find(g=>g.clip===clip);if(!x)return;NH.hero.pinned=true;loadHero(x);document.querySelectorAll('.nh-rg').forEach(b=>b.classList.toggle('on',b.dataset.heroClip===clip));}

function paint(){refreshGoals();myBooksPanel();syncPhBook();const games=[...NH.games.values()].sort((a,b)=>a.start.localeCompare(b.start));const live=games.filter(g=>g.state==='in');slateOverview(games,live);headline(games,live);if(window.NHVas)NHVas.render(games);$('slate-status').textContent=games.length+' games · '+live.length+' live'+(games.some(g=>g.preseason)?' · Preseason':'');if(NH.view==='bets'){BoardPortfolioView.mount($('portfolio'),{sport:'nhl',currentBets:NH.bets,currentGames:[...NH.games.values()],gameOf:id=>NH.games.get(String(id)),onNew:()=>ticket(),resultsHTML:()=>'<button class="detail-button" data-manage>Update NHL ticket results</button>'});return;}
 renderHero();
 const shown=NH.view==='live'?live:games;const html=shown.length?boardHTML(shown):'<div class="empty">'+(NH.view==='live'?'No games live on this slate.':'No NHL games on this date.')+'</div>';
 const list=$('game-list');if(list.dataset.html!==html){const pos=[...list.querySelectorAll('.nb-wrap')].map(w=>w.scrollLeft);if(typeof BoardMorph==='function')BoardMorph(list,html);else list.innerHTML=html;list.dataset.html=html;list.querySelectorAll('.nb-wrap').forEach((w,i)=>{if(pos[i]&&w.scrollLeft!==pos[i])w.scrollLeft=pos[i];});}
}
function route(){NH.view=['live','bets'].includes(location.hash.slice(1))?location.hash.slice(1):'board';$('board-view').hidden=NH.view==='bets';$('bets-view').hidden=NH.view!=='bets';document.querySelectorAll('.nh-tabs a').forEach(a=>{const on=a.hash==='#'+NH.view;a.classList.toggle('on',on);if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});if(NH.view==='bets')heroPause();else heroResume();paint();}

function goalieCard(g,side){const rows=g.goalies?.[side]||[];return '<section class="detail-section"><h3>'+esc(g[side].abbr)+' · Goaltending</h3>'+(rows.length?rows.map(x=>'<p><strong>'+esc(x.name)+'</strong><br><span class="muted">'+(x.starterConfirmed?'Confirmed starter':x.appeared?'Appeared · '+esc(x.toi)+' TOI':'Rostered · starter unconfirmed')+' · '+(x.saves??'—')+' saves / '+(x.shots??'—')+' shots</span></p>').join(''):'<p class="muted">Starter confirmation unavailable.</p>')+'<p class="muted">GSAA comparison pending. A roster listing is not starter confirmation.</p></section>';}
function modelStatus(a){if(a?.model?.status==='VALIDATED_BASELINE')return 'Baseline validated';const reasons=a?.reasonCodes||[];if(reasons.includes('REGULAR_SEASON_ONLY'))return 'Regular season only';if(reasons.includes('PREGAME_ONLY'))return 'Pregame model only';if(reasons.some(r=>r.endsWith('_STARTER_UNCONFIRMED')))return 'Starter confirmation needed';if(reasons.some(r=>r.endsWith('_SAMPLE_SMALL')))return 'More game history needed';if(reasons.includes('MODEL_LOOKAHEAD')||reasons.includes('MODEL_VALIDATION_EXPIRED'))return 'Validation needs updating';if(reasons.includes('MODEL_ARTIFACT_UNAVAILABLE')||reasons.includes('MODEL_NOT_VALIDATED'))return 'Awaiting model validation';return 'Awaiting verified inputs';}
function valuation(g){const market=NH.market,sides=market==='t'?['over','under']:['away','home'];let rows=[];for(const [book,L]of Object.entries(g.books||{}))for(const side of sides){const q=L.integrity?.[market]?.[side];if(q)rows.push({book,side,q});}return '<div class="table-wrap"><table class="val-table"><thead><tr><th>Asset / book</th><th>Market</th><th>Fair price</th><th>Edge</th><th>VAS</th><th>Units</th></tr></thead><tbody>'+rows.slice(0,12).map(({book,side,q})=>'<tr><td>'+esc(selection(g,market,side,q))+'<br><small>'+esc(bookName(book))+'</small></td><td>'+price(g,book,market,side)+'</td><td>—</td><td>—</td><td>Pending</td><td>0.0u</td></tr>').join('')+'</tbody></table></div>';}
function chart(goals){if(!goals.length)return '<p class="muted">The score chart starts with the first goal.</p>';const max=Math.max(1,...goals.flatMap(g=>[g.home||0,g.away||0])),points=side=>['20,125',...goals.map((g,i)=>(20+(i+1)*660/goals.length)+','+(125-(g[side]||0)*100/max))].join(' ');return '<svg class="score-chart" viewBox="0 0 700 155" role="img" aria-label="Goals by scoring event: away in blue, home in gold"><path d="M20 15 V125 H680" fill="none" stroke="currentColor" opacity=".2"/><polyline points="'+points('away')+'" fill="none" stroke="#4669A2" stroke-width="3"/><polyline points="'+points('home')+'" fill="none" stroke="#B88722" stroke-width="3"/>'+goals.map((g,i)=>'<g><circle cx="'+(20+(i+1)*660/goals.length)+'" cy="'+(125-(g[g.team===NH.detail?.home.abbr?'home':'away']||0)*100/max)+'" r="5" fill="currentColor"><title>'+esc('P'+g.period+' '+g.time+' · '+g.player+' · '+g.away+'–'+g.home)+'</title></circle></g>').join('')+'<text x="20" y="150" fill="currentColor" font-size="11">AWAY — BLUE</text><text x="560" y="150" fill="currentColor" font-size="11">HOME — GOLD</text></svg>';}
function goalRows(g){return (g.goals||[]).slice().reverse().map(x=>'<div class="goal-row"><span class="goal-time">P'+x.period+'<small>'+esc(x.time)+'</small></span><div class="goal-scorer"><strong>'+esc(x.player)+'</strong><small>'+esc(x.team)+' · '+x.away+'–'+x.home+(x.strength?' · '+esc(x.strength):'')+'</small></div>'+(x.clip?'<button class="replay-choice" data-replay="'+x.clip+'" aria-label="Play '+esc(x.player)+' goal">▶</button>':'<span class="clip-pending">Pending</span>')+'</div>').join('')||'<div class="replay-empty"><strong>The next moment starts here.</strong><p>Goal replays appear when the NHL publishes them.</p></div>';}
function roomTab(tab){const watch=tab==='replays';$('nh-room-overview').hidden=watch;$('nh-room-replays').hidden=!watch;document.querySelectorAll('[data-room-tab]').forEach(b=>{const selected=b.dataset.roomTab===tab;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;});if(!watch)NH.player?.pause();}
async function openGame(id,watch=false){try{heroPause();const g=await request('api/game/'+id);disposeReplay();NH.detail=g;NH.dialogId=id;const a=g.analysis;
 const scoreboard='<div class="room-scoreboard"><div>'+ (g.away.logo?'<img src="'+esc(g.away.logo)+'" alt="">':'')+'<strong>'+esc(g.away.abbr)+'</strong><span>'+esc(g.away.name)+'</span></div><div class="room-score"><span>'+esc(gameState(g))+'</span><strong>'+(g.state==='pre'?'vs':(g.away.score??'–')+' <i>:</i> '+(g.home.score??'–'))+'</strong><small>'+esc(g.venue)+'</small></div><div>'+ (g.home.logo?'<img src="'+esc(g.home.logo)+'" alt="">':'')+'<strong>'+esc(g.home.abbr)+'</strong><span>'+esc(g.home.name)+'</span></div></div>';
 $('game-detail').innerHTML='<p class="eyebrow">NHL GAME ROOM'+(g.preseason?' · PRESEASON':'')+'</p>'+scoreboard+'<div class="room-tabs" role="tablist" aria-label="Game room"><button id="nh-tab-overview" role="tab" data-room-tab="overview" aria-controls="nh-room-overview">Matchup</button><button id="nh-tab-replays" role="tab" data-room-tab="replays" aria-controls="nh-room-replays">Goal replays <span>'+(g.goals||[]).filter(x=>x.clip).length+'</span></button></div><div id="nh-room-overview" role="tabpanel" aria-labelledby="nh-tab-overview"><div class="detail-grid">'+goalieCard(g,'away')+goalieCard(g,'home')+'</div><section class="detail-section"><p class="eyebrow">THE SCHEDULE</p><h3>Rest & readiness</h3><div class="rest-grid">'+['away','home'].map(side=>'<div><strong>'+esc(g[side].abbr)+'</strong><span>'+(g.schedule?.[side]?.backToBack?'Back-to-back':g.schedule?.[side]?.restDays==null?'History unavailable':g.schedule[side].restDays+' rest days')+'</span>'+(g.schedule?.[side]?.threeInFour?'<small>Third game in four days</small>':'')+'</div>').join('')+'</div></section>'+injurySection(g)+refSection(g)+'<details class="analysis-fold"><summary>Model & pricing <span>'+esc(modelStatus(a))+'</span></summary><div class="analysis-body"><span class="model-status">'+esc(a.status)+'</span><p><strong>'+esc(a.script)+'</strong></p><p class="muted">'+esc(a.reasons.join(' '))+'</p>'+valuation(g)+'<p class="muted"><strong>Failure mode:</strong> '+esc(a.failureMode)+'</p></div></details></div><div id="nh-room-replays" role="tabpanel" aria-labelledby="nh-tab-replays"><section id="nh-goals" class="replay-room"><div class="replay-stage"><div id="goal-replay"><div class="replay-empty"><span class="empty-play">▶</span><strong>'+(g.goals?.some(x=>x.clip)?'Choose a goal to replay':'Waiting for the first replay')+'</strong><p>Official NHL clips. Your speed.</p></div></div><div class="moment-chart"><p class="eyebrow">HOW THE GAME UNFOLDED</p>'+chart(g.goals||[])+'</div></div><aside class="replay-feed"><p class="eyebrow">GOAL FEED · LATEST FIRST</p><div class="goal-list">'+goalRows(g)+'</div></aside></section></div>';
 roomTab(watch?'replays':'overview');$('game-dialog').showModal();$('game-dialog').scrollTop=0;
 if(watch){const clip=(g.goals||[]).filter(x=>x.clip).at(-1)?.clip;if(clip)await replay(clip,true);}
 }catch(e){toastText(e.message);}}

function disposeReplay(){NH.replayRequest?.abort();NH.replayRequest=null;const p=NH.player;NH.player=null;if(p){p.pause();p.removeAttribute('src');p.load();}}
async function replay(clip,autoplay=false){
 const goal=NH.detail?.goals?.find(g=>g.clip===clip);if(!goal)return;
 disposeReplay();const controller=new AbortController();NH.replayRequest=controller;
 const el=$('goal-replay');el.innerHTML='<div class="replay"><video id="nhl-video" controls playsinline preload="metadata" aria-label="'+esc(goal.player+' goal replay')+'"></video><div class="replay-controls"><span>Speed</span>'+[.25,.5,1].map(r=>'<button data-rate="'+r+'" aria-pressed="'+(r===1)+'" disabled>'+r+'×</button>').join('')+'<span class="replay-credit">NHL · Official clip</span>'+'</div><p id="replay-status" class="muted" role="status">Loading goal replay…</p></div>';
 const video=$('nhl-video');NH.player=video;
 const active=()=>NH.player===video&&!controller.signal.aborted;
 const status=text=>{if(active())$('replay-status').textContent=text;};
 const speed=()=>{if(!active())return;const rate=video.playbackRate;status(rate===1?'Normal speed':rate+'× slow motion');el.querySelectorAll('[data-rate]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rate)===rate)));};
 video.addEventListener('loadedmetadata',()=>{if(!active())return;el.querySelectorAll('[data-rate]').forEach(b=>b.disabled=false);status(video.paused?'Tap Play to watch. Choose ½ or ¼ speed anytime.':video.playbackRate===1?'Normal speed':video.playbackRate+'× slow motion');});
 video.addEventListener('playing',speed);video.addEventListener('ratechange',speed);
 video.addEventListener('error',()=>status('Replay unavailable right now. Try the replay again shortly.'));
 try{const media=await NHLReplay.resolve(clip,{signal:controller.signal});if(!active())return;
  video.src=media.src;if(media.poster)video.poster=media.poster;video.load();
  if(autoplay&&!$('nh-room-replays').hidden)await video.play().catch(()=>status('Tap Play to watch.'));
 }catch(e){if(!controller.signal.aborted)status('Replay unavailable right now. Try the replay again shortly.');}
}
function ticket(d){const g=NH.games.get(String(d?.gid))||[...NH.games.values()][0];if(!g){toastText('Load a slate before logging a ticket.');return;}const selected={gid:g.id,market:d?.market||NH.market,side:d?.side||'away',book:d?.book||'mgm',line:d?.line??'',odds:d?.odds??''};$('ticket-detail').innerHTML='<p class="eyebrow">YOUR ACTUAL TICKET</p><h2>Log an NHL bet</h2><p class="muted">Full-game markets only. Opening a sportsbook never records a placed bet.</p><form id="nh-ticket" class="ticket-form"><label class="full">Game<select name="gid">'+[...NH.games.values()].map(x=>'<option value="'+x.id+'"'+(x.id===g.id?' selected':'')+'>'+esc(x.away.abbr+' @ '+x.home.abbr)+'</option>').join('')+'</select></label><label>Market<select name="market">'+[['ml','Moneyline'],['s','Puck line'],['t','Total']].map(([v,l])=>'<option value="'+v+'"'+(v===selected.market?' selected':'')+'>'+l+'</option>').join('')+'</select></label><label>Selection<select name="side">'+['away','home','over','under'].map(s=>'<option'+(s===selected.side?' selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Sportsbook<select name="book">'+NH.books.map(b=>'<option value="'+b.key+'"'+(b.key===selected.book?' selected':'')+'>'+esc(b.name)+'</option>').join('')+'</select></label><label>Line (spread / total)<input name="line" type="number" step="0.5" value="'+esc(selected.line)+'"></label><label>Actual American odds<input name="odds" type="number" required value="'+esc(selected.odds)+'"></label><label>Stake ($)<input name="stake" type="number" step="0.01" min="0.01" required></label><label class="full">Actual wager time<input name="placed" type="datetime-local" required></label><label class="full confirm"><input name="confirmed" type="checkbox" required> I placed this ticket at the sportsbook.</label><button class="full" type="submit">Save my ticket</button><p class="full muted">Book settlement varies, including shootouts. Mark the result after your book settles. No earned CLV without a verified entry snapshot.</p></form>';$('ticket-dialog').showModal();$('nh-ticket').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),game=NH.games.get(f.get('gid')),m=f.get('market'),side=f.get('side');const leg={gid:game.id,mkt:m,side,line:m==='ml'?null:num(f.get('line')),odds:Number(f.get('odds')),start:game.start,matchup:game.away.abbr+' @ '+game.home.abbr,label:selection(game,m,side,{line_value:num(f.get('line'))})};try{await request('api/bets',{method:'POST',body:JSON.stringify({book:f.get('book'),stake:Number(f.get('stake')),odds:leg.odds,legs:[leg],placed:new Date(f.get('placed')).toISOString(),confirmedPlaced:true})});$('ticket-dialog').close();NH.bets=(await request('api/bets'));BoardPortfolio.invalidate('nhl');paint();toastText('Ticket saved.');}catch(err){toastText(err.message);}};}
function manage(){const html=NH.bets.map(b=>'<div class="goal-row"><div><strong>'+esc(b.legs[0]?.label)+' · '+esc(b.book)+'</strong><small>'+esc(b.status)+' · $'+b.stake+'</small></div><select data-settle="'+b.id+'" aria-label="Ticket result"><option value="">Mark result…</option>'+['won','lost','push','void','open'].map(v=>'<option>'+v+'</option>').join('')+'</select>'+(b.status!=='void'?'<button type="button" class="nh-share" data-nh-share="'+esc(b.id)+'" aria-label="Share this ticket">Share</button>':'')+'</div>').join('');$('ticket-detail').innerHTML='<h2>NHL ticket results</h2><p class="muted">Use the result confirmed by your sportsbook.</p>'+ (html||'<p>No NHL tickets logged.</p>');$('ticket-dialog').showModal();}
window.NHLBoard={quote:currentQuote,ticket};
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.heroClip){heroPick(b.dataset.heroClip);return;}if(b.dataset.heroRate){heroRate(Number(b.dataset.heroRate));return;}if(b.hasAttribute('data-close')){b.closest('dialog').close();return;}if(b.hasAttribute('data-manage'))manage();if(b.dataset.market){NH.market=b.dataset.market;document.querySelectorAll('[data-market]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));paint();}if(b.dataset.game)openGame(b.dataset.game);if(b.dataset.goals)openGame(b.dataset.goals,true);if(b.dataset.ticket){const [gid,book,market,side]=b.dataset.ticket.split('|'),q=currentQuote({gid,book,market,side});ticket({gid,book,market,side,line:q?.line_value,odds:q?.american_odds});}if(b.dataset.roomTab){roomTab(b.dataset.roomTab);if(b.dataset.roomTab==='replays'&&!NH.player){const clip=NH.detail?.goals?.filter(x=>x.clip).at(-1)?.clip;if(clip)replay(clip,true);}}if(b.dataset.replay)replay(b.dataset.replay,true);if(b.dataset.rate&&NH.player){const rate=Number(b.dataset.rate);NH.player.playbackRate=rate;$('replay-status').textContent=rate===1?'Normal speed':rate+'× slow motion';document.querySelectorAll('[data-rate]').forEach(x=>x.setAttribute('aria-pressed',String(Number(x.dataset.rate)===rate)));}});
document.addEventListener('change',async e=>{if(e.target.id==='nh-phbook'){NH.phBook=e.target.value;try{localStorage.setItem('nh.phBook',NH.phBook);}catch{}paint();return;}if(e.target.dataset.settle&&e.target.value){try{await request('api/bets/'+e.target.dataset.settle,{method:'PATCH',body:JSON.stringify({status:e.target.value})});NH.bets=(await request('api/bets'));BoardPortfolio.invalidate('nhl');manage();paint();}catch(err){toastText(err.message);}}});
$('slate-date').onchange=async e=>{NH.selected=e.target.value;try{setGames(await request('api/day?date='+NH.selected));}catch(err){toastText(err.message);}};
$('game-dialog').addEventListener('close',()=>{disposeReplay();NH.dialogId=null;heroResume();});
window.addEventListener('hashchange',route);route();
const stream=new EventSource('api/stream');stream.addEventListener('snapshot',e=>{NH.connected=true;setGames(JSON.parse(e.data));});stream.addEventListener('bets',e=>{NH.bets=JSON.parse(e.data);BoardPortfolio.invalidate('nhl');paint();});stream.onerror=()=>{NH.connected=false;$('feed-note').textContent='Reconnecting — check quote times before acting.';paint();};setInterval(()=>{if(!document.hidden)paint();},10000);
if(new URLSearchParams(location.search).get('portfolio')==='new')request('api/day').then(d=>{setGames(d);ticket();});

function refreshGoals(){if(!NH.dialogId)return;const g=NH.games.get(NH.dialogId),el=document.querySelector('#game-detail .goal-list');if(!g||!el)return;NH.detail=g;const html=goalRows(g);if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;const plot=document.querySelector('.moment-chart');if(plot)plot.innerHTML='<p class="eyebrow">HOW THE GAME UNFOLDED</p>'+chart(g.goals||[]);}const score=document.querySelector('.room-score strong'),phase=document.querySelector('.room-score>span');if(score)score.textContent=g.state==='pre'?'vs':(g.away.score??'–')+' : '+(g.home.score??'–');if(phase)phase.textContent=gameState(g);const count=document.querySelector('#nh-tab-replays span');if(count)count.textContent=(g.goals||[]).filter(x=>x.clip).length;}
document.addEventListener('keydown',e=>{if(!e.target.matches('[data-room-tab]')||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const tabs=[...document.querySelectorAll('[data-room-tab]')],index=tabs.indexOf(e.target),next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[next].click();tabs[next].focus();});

// Injury report (full league list, server shared/injuries.js) and each book's moneyline opener and close
// (shared/reference-lines.js), in the game room.
function injurySection(g){const R=g.injuryReport;if(!R||!(R.away?.length||R.home?.length))return '';
 const side=s=>'<div><strong>'+esc(g[s].abbr)+'</strong>'+((R[s]||[]).slice(0,10).map(r=>'<p class="inj-r"><b>'+esc(r.status||'')+'</b> '+esc(r.name)+(r.pos?' <small>'+esc(r.pos)+'</small>':'')+(r.comment?'<br><small>'+esc(r.comment)+'</small>':'')+'</p>').join('')||'<p class="muted">No one listed.</p>')+'</div>';
 return '<section class="detail-section"><p class="eyebrow">INJURY REPORT</p><h3>Who is out</h3><div class="rest-grid">'+side('away')+side('home')+'</div></section>';}
function refSection(g){const F=g.reference;if(!F||typeof LinesBoard==='undefined')return '';
 const pre=g.state==='pre'&&!g.final,keys=[...new Set([...Object.keys(F.open||{}),...Object.keys(F.close||{})])];
 const q=(M,i=0)=>M&&M.prices?{line:M.line??null,price:M.prices[i]??null,pHome:LinesBoard.noVig(M.prices),at:M.observed_at?.[i]||null}:null;
 const now=(k,m)=>{if(!pre)return null;const I=g.books?.[k]?.integrity?.[m];if(!I)return null;const a=Number(I[m==='t'?'over':'home']?.american_odds),b=Number(I[m==='t'?'under':'away']?.american_odds);if(!Number.isFinite(a))return null;
  if(m==='ml'){const p=LinesBoard.noVig([a,b]);return p==null?null:{price:a,pHome:p};}const v=Number(I[m==='t'?'over':'home']?.line_value);return Number.isFinite(v)?{line:v,price:a}:null;};
 const rows=m=>keys.map(k=>({key:k,name:k.toUpperCase(),open:q(F.open?.[k]?.[m]),now:now(k,m),close:q(F.close?.[k]?.[m])})).filter(r=>r.open||r.close);
 return LinesBoard.html('h'+g.id,{home:g.home.abbr,away:g.away.abbr,history:F.history||null,start:Date.parse(g.start),markets:{ml:{label:'Moneyline',rows:rows('ml')},s:{label:'Puck line',rows:rows('s')},t:{label:'Total',rows:rows('t')}}});}
// Share a ticket (NHL): the pick, price, book and game in words with a board link, through the system share sheet
// (iPhone, Mac) or copied where there is none. Shared helper: BoardPortfolioView.share (design/portfolio-view.js).
document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-nh-share]');if(!b)return;e.preventDefault();
 const t=NH.bets.find(x=>x.id===b.dataset.nhShare),K=window.BoardPortfolioView&&BoardPortfolioView.share;if(!t||!K)return;const l=t.legs[0]||{},url=location.origin+'/nhl/';
 const text=K.text({pick:t.legs.length>1?t.legs.length+'-leg parlay':l.label,odds:Number.isFinite(t.odds)?american(t.odds):'',book:t.book,matchup:l.matchup||'',status:t.status==='open'?'':t.status.charAt(0).toUpperCase()+t.status.slice(1),url});
 const r=await K.send({title:'My bet',text});if(r==='shared'||r==='aborted')return;toastText(await K.copyText(text)?'Ticket copied. Paste it into Messages, Mail or a chat.':'Sharing isn’t available in this browser.');});

// No prices today? Books post NHL lines a few days out and often skip preseason games entirely, so an empty slate
// is the books, not the board. Say so, and offer the next day that has prices (looked up once per day, up to 10 ahead).
const NH_NEXT={};
async function nhNextPriced(from){if(NH_NEXT[from]!==undefined)return NH_NEXT[from];NH_NEXT[from]=null;const d0=Date.parse(from+'T12:00:00Z');
 for(let i=1;i<=10;i++){const day=new Date(d0+i*86400000).toISOString().slice(0,10);try{const d=await request('api/day?date='+day);const gs=d.week?.games||[];const books=new Set(gs.flatMap(g=>Object.keys(g.books||{})));if(gs.length&&books.size>=3){NH_NEXT[from]={day,games:gs.length,books:books.size};break;}}catch{break;}}
 return NH_NEXT[from];}
async function nhEmptyNote(){const list=$('game-list');if(!list||!NH.date)return;const games=[...NH.games.values()],books=new Set(games.flatMap(g=>Object.keys(g.books||{})));let el=$('nh-noprices');
 if(!games.length||books.size>=3||NH.view==='bets'){if(el)el.remove();return;}
 const next=await nhNextPriced(NH.date);if(!el){el=document.createElement('div');el.id='nh-noprices';el.className='nh-noprices';list.before(el);}
 const pre=games.some(g=>g.preseason),when=next?new Date(next.day+'T12:00:00Z').toLocaleDateString([], {weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}):'';
 const html='<b>'+(books.size?'Only '+books.size+' book has':'No books have')+' posted lines for '+(pre?'this preseason slate':'this slate')+' yet.</b> '+(pre?'Most books skip preseason games. ':'Books post NHL lines a few days out. ')+(next?'<button type="button" class="nh-next-btn" data-nh-day="'+esc(next.day)+'">'+esc(when)+': '+next.games+' games, '+next.books+' books →</button>':'');
 if(el.dataset.html!==html){el.innerHTML=html;el.dataset.html=html;}}
document.addEventListener('click',async e=>{const b=e.target.closest&&e.target.closest('[data-nh-day]');if(!b)return;e.preventDefault();NH.selected=b.dataset.nhDay;const inp=$('slate-date');if(inp)inp.value=NH.selected;try{setGames(await request('api/day?date='+NH.selected));}catch(err){toastText(err.message);}});
setInterval(()=>{nhEmptyNote().catch(()=>{});},1500);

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