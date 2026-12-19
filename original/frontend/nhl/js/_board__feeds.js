/* /_board/feeds.js */
/* Shared feed monitor. Lists every odds source with its own speed: request latency (how fast we reach it) and data age
   (how old its newest price is). Delivery timings never stand in for sportsbook quote age. */
(function () {
  'use strict';
  function mount() {
    const bar = document.getElementById('xsport');
    if (!bar || document.getElementById('feed-monitor')) return;
    const sport = location.pathname.split('/')[1];
    if (!['nfl','ncaaf','mlb','nhl'].includes(sport)) return;
    const root = document.createElement('details');root.id='feed-monitor';root.className='feed-monitor';
    root.innerHTML='<summary aria-label="Odds source status"><span class="feed-dot"></span><span class="feed-summary">Connecting</span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></summary>'
      +'<section class="feed-panel" aria-label="Odds sources"><div class="feed-panel-heading"><span class="feed-eyebrow">THE.BOARD · ODDS SOURCES</span><strong class="feed-headline">Checking sources…</strong></div>'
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
        root.dataset.state=up.length?(live?'live':'fallback'):'offline';
        write(summary,up.length?(live?'Live':'Polling')+' · '+up.length+(up.length===1?' source':' sources'):'Offline');
        const timed=up.filter(s=>typeof s.latencyMs==='number').sort((a,b)=>a.latencyMs-b.latencyMs),best=timed[0];
        const fresh=up.filter(s=>typeof s.dataAgeMs==='number').sort((a,b)=>a.dataAgeMs-b.dataAgeMs)[0];
        write(headline,up.length?(up.length+' of '+sources.length+' sources reporting'):'No odds source is reporting');
        const html=sources.map(row).join('');
        if(list.dataset.h!==html){list.dataset.h=html;list.innerHTML=html;}
        write(target.querySelector('strong'),best?ms(best.latencyMs):'—');
        write(target.querySelector('.feed-target-more'),best?best.name+(fresh?' · newest price '+age(fresh.dataAgeMs):''):'Measuring');
        target.setAttribute('aria-label','Fastest odds source: '+(best?best.name+', '+ms(best.latencyMs):'measuring')+'. View all sources.');
        write(updated,'Updated '+new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}));
      } catch {
        root.dataset.state='offline';write(summary,'Reconnecting');write(updated,'Checking the connection. Existing price timestamps still apply.');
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
