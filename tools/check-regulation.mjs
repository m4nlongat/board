// Finds books whose NHL totals leave out overtime (see lib/bookrules.js). For every alternate total it takes each book's
// no-vig Over minus the median of the sharp and US books. A 60-minute book is level at 5.5 and about 6 points low at 6.5.
// Real prices, one request. Usage: railway-env node tools/check-regulation.mjs
import { NHL_REGULATION_TOTALS } from '../lib/bookrules.js';
const u=new URL('https://api.sportsgameodds.com/v2/events');const ids=['points-all-game-ou-over','points-all-game-ou-under','points-home-game-ml-home','points-away-game-ml-away','points-all-reg-ou-over','points-all-reg-ou-under'];
for(const[k,v]of Object.entries({leagueID:'NHL',oddsAvailable:'true',finalized:'false',limit:100,oddIDs:ids.join(','),includeAltLines:'true'}))u.searchParams.set(k,v);
const j=await(await fetch(u,{headers:{'x-api-key':process.env.SPORTSGAMEODDS_API_KEY}})).json();
const p=o=>{o=Number(o);return o>0?100/(o+100):-o/(-o+100)},nv=(a,b)=>p(a)/(p(a)+p(b)),med=a=>[...a].sort((x,y)=>x-y)[a.length>>1];
const US=['pinnacle','circa','draftkings','fanduel','betmgm','caesars','betonline','bookmakereu'];const gap={};
const keys=new Set();for(const e of j.data)for(const k of Object.keys(e.odds||{}))keys.add(k);console.log('odd ids',[...keys].join(','));
for(const e of j.data){const O=e.odds?.[ids[0]]?.byBookmaker||{},U=e.odds?.[ids[1]]?.byBookmaker||{};const at={};
 for(const b of Object.keys(O)){const main=[O[b],...(O[b].altLines||[])],un=[U[b],...(U[b]?.altLines||[])].filter(Boolean);for(const x of main){if(x.available===false||x.odds==null)continue;const y=un.find(z=>z.overUnder===x.overUnder&&z.available!==false&&z.odds!=null);if(y)(at[x.overUnder]||={})[b]=nv(x.odds,y.odds)}}
 for(const[l,m]of Object.entries(at)){const r=US.map(b=>m[b]).filter(x=>x!=null);if(r.length<2)continue;const ref=med(r);for(const[b,v]of Object.entries(m))((gap[b]||={})[l]||=[]).push((v-ref)*100)}
 const H=e.odds?.[ids[2]]?.byBookmaker||{},A=e.odds?.[ids[3]]?.byBookmaker||{};const ml={};for(const b in H)if(A[b]&&H[b].available!==false&&A[b].available!==false&&H[b].odds!=null&&A[b].odds!=null)ml[b]=nv(H[b].odds,A[b].odds);const r=US.map(b=>ml[b]).filter(x=>x!=null);if(r.length>1){const ref=med(r);for(const b in ml)((gap[b]||={}).ML||=[]).push(Math.abs(ml[b]-ref)*100)}}
const f=a=>a?`${(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1)} (${Math.min(...a).toFixed(1)}..${Math.max(...a).toFixed(1)}) n${a.length}`:'-';
for(const[b,g]of Object.entries(gap).sort((a,b)=>(a[1]['6.5']?.[0]??9)-(b[1]['6.5']?.[0]??9)))console.log(b.padEnd(18),'5.5:',f(g['5.5']).padEnd(24),'6.5:',f(g['6.5']).padEnd(24),'ML abs:',f(g.ML));
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;const pattern=Object.entries(gap).filter(([,g])=>g['6.5']&&avg(g['6.5'])<-4&&(!g['5.5']||Math.abs(avg(g['5.5']))<2)).map(([b])=>b);
console.log('\n60-minute pattern today:',pattern.join(', ')||'none');console.log('not on the list yet:',pattern.filter(b=>!NHL_REGULATION_TOTALS.has(b)).join(', ')||'none');
