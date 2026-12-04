{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {get(k,d){try{const v=localStorage.getItem(k);return v==null?d:v}catch(e){return d}}, set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const fmt = (v,d=2) => v==null||isNaN(v) ? '—' : Number(v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const sgn = (v,d=2) => v==null ? '—' : (v>0?'+':v<0?'−':'') + fmt(Math.abs(v),d);
const usd = (v,d=2) => v==null ? '—' : '$' + fmt(v,d);
let LANG = store.get('desk.lang','en'); if(!I18N[LANG]) LANG='en';
const t = (k,p={}) => (I18N[LANG][k] ?? I18N.en[k] ?? k).replace(/\{(\w+)\}/g,(m,n)=>p[n]??'');
const HOL=['2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24'];
const EARLY=['2026-12-24','2027-11-26'];
const LIVEPX=new Map(),PREV=new Map();
let IDX=null, TOP=null, ROWS=new Map(), cur=null, CH={a:{},b:{}}, chart=null, rsiChart=null, S={}, plines=[];

// ---------- market clock ----------
const ymd=d=>d.toISOString().slice(0,10);
function addSessions(ds,n){const d=new Date(ds+'T12:00:00Z');let k=0;while(k<n){d.setUTCDate(d.getUTCDate()+1);const w=d.getUTCDay();if(w&&w<6&&!HOL.includes(ymd(d)))k++}return ymd(d)}
function ny(date){const o={};new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,weekday:'short'}).formatToParts(date).forEach(p=>o[p.type]=p.value);return o}
function nyAt(ds,hh,mm){for(const off of [4,5]){const d=new Date(`${ds}T${String(hh+off).padStart(2,'0')}:${String(mm).padStart(2,'0')}:00Z`);const p=ny(d);if(+p.hour%24===hh&&+p.minute===mm)return d}return new Date(`${ds}T${hh+5}:${mm}:00Z`)}
function clock(){const now=new Date(),p=ny(now),d=`${p.year}-${p.month}-${p.day}`,m=(+p.hour%24)*60+ +p.minute;
  const tr=!['Sat','Sun'].includes(p.weekday)&&!HOL.includes(d),cl=EARLY.includes(d)?780:960;
  const loc=x=>x.toLocaleString(LANG==='bn'?'bn-BD':'en-GB',{weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
  const cd=ms=>{const s2=Math.max(0,Math.floor(ms/1000)),h=Math.floor(s2/3600),mi=Math.floor(s2%3600/60),se=s2%60;return (h?h+':':'')+String(mi).padStart(2,'0')+':'+String(se).padStart(2,'0')};
  if(tr&&m>=570&&m<cl){const end=nyAt(d,Math.floor(cl/60),cl%60);$('#mkt').textContent='● '+t('mkt_open',{t:loc(end)})+' · '+t('cd_close',{c:cd(end-now)});return}
  const nd=(tr&&m<570)?d:addSessions(d,1),st=nyAt(nd,9,30);$('#mkt').textContent='○ '+t('mkt_closed',{t:loc(st)})+' · '+t('cd_open',{c:cd(st-now)})}

// ---------- money ----------
function money(plan){
  const inv=Math.max(0,parseFloat($('#invest').value)||0),ml=Math.max(0,parseFloat($('#maxloss').value)||0);
  if(!plan||!inv||!ml)return {txt:''};
  const amt=Math.min(inv/plan.entry, ml/plan.risk), sh=Math.floor(amt);
  if(amt*plan.risk<1)return {txt:t('with_money_small'),bad:true};
  if(sh>=1)return {txt:t('with_money',{n:sh,v:fmt(sh*plan.entry,0),l:fmt(sh*plan.risk,0)}),q:String(sh),loss:sh*plan.risk};
  return {txt:t('with_money_frac',{v:fmt(amt*plan.entry,0),l:fmt(amt*plan.risk,0)}),q:'$'+fmt(amt*plan.entry,0),loss:amt*plan.risk};
}

// ---------- static text ----------
function i18nStatic(){document.documentElement.lang=LANG;document.querySelectorAll('[data-i18n]').forEach(el=>el.textContent=t(el.dataset.i18n));
  document.querySelectorAll('.lang button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.lang===LANG));
  $('#q').placeholder=t('search_ph');
  $('#glist').innerHTML=['trend','st','stop','target','rsi','earn'].map(k=>`<div><b>${esc(t('gl_'+k))}</b><p>${esc(t('gl_'+k+'_d'))}</p></div>`).join('');
  if(IDX)$('#hint').textContent=t('search_hint',{n:IDX.rows.length.toLocaleString('en-US')});
  if(TOP){const at=new Date((TOP.screener_at||'').replace(' UTC','Z').replace(' ','T'));$('#stamp').textContent=t('live_pill',{t:isNaN(at)?'—':at.toLocaleString(LANG==='bn'?'bn-BD':'en-GB',{hour:'2-digit',minute:'2-digit',hour12:false,day:'numeric',month:'short'})});$('#livedot').className=TOP.market_state==='REGULAR'?'':'off';$('#stamp').title=t('live_note')}
  clock()}

// ---------- search ----------
let hits=[],sel=-1;
function search(q){q=q.trim();if(!q||!IDX)return[];const U=q.toUpperCase(),L=q.toLowerCase();
  const a=[],b=[];for(const r of IDX.rows){if(r[0].startsWith(U))a.push(r);else if(r[1].toLowerCase().includes(L))b.push(r);if(a.length>40&&b.length>40)break}
  const exact=a.filter(r=>r[0]===U);return [...exact,...a.filter(r=>r[0]!==U),...b].slice(0,8)}
function showResults(){const box=$('#results'),q=$('#q').value;hits=search(q);sel=hits.length?0:-1;
  if(!q.trim()){box.hidden=true;$('#q').setAttribute('aria-expanded','false');return}
  box.innerHTML=hits.length?hits.map((r,i)=>`<li role="option" id="opt${i}" data-s="${esc(r[0])}" aria-selected="${i===sel}"><span class="dot ${esc(r[4])}"></span><span class="s">${esc(r[0])}</span><span class="n">${esc(r[1])}</span><span class="p num">${usd(LIVEPX.get(r[0])??r[2])}</span></li>`).join(''):`<li aria-disabled="true">${esc(t('search_none',{q}))}</li>`;
  box.hidden=false;$('#q').setAttribute('aria-expanded','true')}
$('#q').addEventListener('input',showResults);
$('#q').addEventListener('keydown',e=>{const box=$('#results');if(box.hidden)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();sel=(sel+(e.key==='ArrowDown'?1:-1)+hits.length)%Math.max(1,hits.length);box.querySelectorAll('li').forEach((li,i)=>li.setAttribute('aria-selected',i===sel))}
  else if(e.key==='Enter'&&hits[sel]){e.preventDefault();choose(hits[sel][0])}else if(e.key==='Escape'){box.hidden=true}});
$('#results').addEventListener('mousedown',e=>{const li=e.target.closest('li[data-s]');if(li){e.preventDefault();choose(li.dataset.s)}});
document.addEventListener('click',e=>{if(!e.target.closest('.search'))$('#results').hidden=true});
function choose(sym){$('#results').hidden=true;$('#q').value='';open(sym,true)}

// ---------- data loading ----------
async function getChunk(kind,key){if(CH[kind][key])return CH[kind][key];const r=await fetch(`data/${kind}/${key}.json`);if(!r.ok)throw new Error(r.status);return CH[kind][key]=await r.json()}
async function open(sym,scroll){const row=ROWS.get(sym);if(!row)return;store.set('desk.sym',sym);setTimeout(reapplyLive,50);
  try{if(row[5]){const m=await getChunk('a',row[7]);if(m[sym]){renderFull(m[sym]);}}else{let m={};try{m=await getChunk('b',row[7])}catch(e){}renderQuick(row,IDX.extra[sym],m[sym])}}
  catch(e){$('#s-light').textContent='Could not load this stock ('+e.message+').'}
  if(scroll)$('#stock').scrollIntoView({behavior:'smooth'})}

// ---------- top 3 ----------
function scoreChips(s){const c=(TOP.scorecard||[]).find(z=>z.s===s);if(!c||c.chg==null)return'';
  return `<div class="score"><span>${esc(t('sc_today'))}: <b class="num ${c.chg>=0?'g':'r'}" data-lc="${esc(s)}" data-prev="${c.prev}">${sgn(c.chg)}%</b></span>${c.from_open!=null?`<span>${esc(t('sc_open'))}: <b class="num ${c.from_open>=0?'g':'r'}" data-lc="${esc(s)}" data-prev="${c.open}">${sgn(c.from_open)}%</b></span>`:''}${c.hit_stop?`<span class="r">${esc(t('sc_stop'))}</span>`:''}</div>`}
const loc=d=>d.toLocaleString(LANG==='bn'?'bn-BD':'en-GB',{hour:'2-digit',minute:'2-digit',hour12:false});
function renderTop(){
  $('#top-sub').textContent=t('top_sub',{n:TOP.candidates});
  const pa=TOP.picked_at?new Date(TOP.picked_at.replace(' UTC','Z').replace(' ','T')):null;
  $('#picked').textContent=TOP.scorecard&&TOP.scorecard.some(z=>z.chg!=null)&&pa?t('sc_picked',{t:loc(pa)}):'';
  $('#cards').innerHTML=TOP.top3.map((s,i)=>{const x=TOP.top3_detail[s],p=x.plan,mo=money(p);
    const ws=[...x.why.filter(w=>w[0]==='w_jump'||w[0]==='w_hot'),...x.why.filter(w=>w[0]!=='w_jump'&&w[0]!=='w_hot')].slice(0,5);
    const why=ws.map(w=>`<li class="${w[0]==='w_hot'||w[0]==='w_jump'?'warn':''}">${esc(t(w[0],w[1]))}</li>`).join('');
    return `<article class="pick l${x.light}"><span class="rank" aria-hidden="true">${i+1}</span><div><h3>${esc(s)}</h3></div><div class="nm">${esc(x.name)}</div>
      <div class="px"><b class="num" data-lp="${esc(s)}" data-v="${x.now??x.close}">${usd(x.now??x.close)}</b><span class="num ${(x.live?x.chg_today:x.chg)>=0?'g':'r'}" data-lc="${esc(s)}" data-prev="${x.live?x.close:prevOf(x.close,x.chg)}" data-suffix=" ${x.live?esc(t('sc_today')):''}">${sgn(x.live?x.chg_today:x.chg)}% ${x.live?esc(t('sc_today')):''}</span>${x.live?'':`<span class="mute" style="font-size:13px">${x.pre!=null?esc(t('pre'))+': <span class="num '+(x.pre>=0?'g':'r')+'">'+sgn(x.pre)+'%</span>':esc(t('pre_none'))}</span>`}</div>
      <span class="badge fill ${x.light}">${esc(t('l_'+x.light))}</span>${scoreChips(s)}
      <div><div class="mute" style="font-size:13px;font-weight:600;margin-bottom:4px">${esc(t('why'))}</div><ul class="why">${why}</ul></div>
      <dl class="plan"><dt>${esc(t('p_buy'))}</dt><dd class="num">${usd(p.entry)}</dd><dt>${esc(t('p_stop'))}</dt><dd class="num r">${usd(p.stop)}</dd><dt>${esc(t('p_target'))}</dt><dd class="num g">${usd(p.target)}</dd></dl>
      <p class="yours" data-plan="${esc(s)}">${esc(mo.txt)}</p>
      <button class="btn ghost" type="button" data-open="${esc(s)}">${esc(t('see_chart'))}</button></article>`}).join('');
  const b=TOP.backtest;
  $('#honest').innerHTML=`<h3>${esc(t('honest_title'))}</h3><p>${esc(t('honest',{d:b.days,p:fmt(b.pick_up_pct,0),a:fmt(b.all_up_pct,0),pr:sgn(b.pick_avg_cc),ar:sgn(b.all_avg_cc)}))} ${esc(t('honest_beat',{b:fmt(b.beat_days_pct,0)}))}</p><p><b>${esc(t(b.pick_up_pct>=b.all_up_pct+2&&b.pick_avg_cc>b.all_avg_cc?'honest_note':'honest_none'))}</b></p>
    <details><summary>${esc(t('recent_title'))}</summary><div style="overflow-x:auto"><table><thead><tr><th>${esc(t('r_day'))}</th><th>${esc(t('r_picks'))}</th><th class="rr">${esc(t('r_next'))}</th><th class="rr">${esc(t('r_all'))}</th></tr></thead><tbody>${[...b.recent].reverse().map(r=>`<tr><td class="num">${esc(r.day)}</td><td>${esc(r.picks.join(', '))}</td><td class="rr num ${r.ret>=0?'g':'r'}">${sgn(r.ret)}%</td><td class="rr num">${sgn(r.all)}%</td></tr>`).join('')}</tbody></table></div></details>`;
  const MN={SPY:'S&P 500',QQQ:'Nasdaq 100'};
  if($('#mood'))$('#mood').innerHTML=`<b>${esc(t('mood_title'))}:</b> `+TOP.mood.filter(Boolean).map(m=>`<span><b>${esc(MN[m.s]||m.s)}</b> <span class="mute">(${esc(m.s)})</span> <span class="num">${usd(m.close)}</span> <span class="num ${m.chg>=0?'g':'r'}">${sgn(m.chg)}%</span> · ${m.st_dir===1?`<span class="g">▲ ${esc(t('mood_up'))}</span>`:`<span class="r">▼ ${esc(t('mood_down'))}</span>`}${m.pre!=null?` · ${esc(t('pre'))} <span class="num ${m.pre>=0?'g':'r'}">${sgn(m.pre)}%</span>`:''}</span>`).join('');
}
$('#cards').addEventListener('click',e=>{const b=e.target.closest('[data-open]');if(b)open(b.dataset.open,true)});
function updateMoney(){if(!TOP)return;document.querySelectorAll('[data-plan]').forEach(el=>{el.textContent=money(TOP.top3_detail[el.dataset.plan].plan).txt});if(cur&&cur.plan)renderSide(cur);store.set('desk.invest',$('#invest').value);store.set('desk.maxloss',$('#maxloss').value)}
['invest','maxloss'].forEach(id=>{$('#'+id).value=store.get('desk.'+id,$('#'+id).value);$('#'+id).addEventListener('input',updateMoney)});

// ---------- charts ----------
function isDark(){const th=document.documentElement.dataset.theme;return th?th==='dark':matchMedia('(prefers-color-scheme: dark)').matches}
function pal(){const d=isDark();return{bg:d?'#0b0c0c':'#ffffff',ink:d?'#c9d0cc':'#3a403d',grid:d?'#1d2120':'#eef1ef',up:d?'#4fd18b':'#0f8a4b',down:d?'#ff7a6e':'#c2352b'}}
function makeCharts(){if(!window.LightweightCharts){$('#chart').textContent='Chart library did not load. Please reload.';return}
  const L=LightweightCharts,c=pal();
  const lt=t2=>typeof t2==='number'?new Date(t2*1000).toLocaleTimeString(LANG==='bn'?'bn-BD':'en-GB',{hour:'2-digit',minute:'2-digit',hour12:false}):null;
  const base={layout:{background:{color:c.bg},textColor:c.ink,fontFamily:'Inter'},grid:{vertLines:{color:c.grid},horzLines:{color:c.grid}},rightPriceScale:{borderColor:c.grid,minimumWidth:64},timeScale:{borderColor:c.grid,tickMarkFormatter:(t2)=>lt(t2)},localization:{timeFormatter:t2=>lt(t2)??(typeof t2==='string'?t2:`${t2.year}-${String(t2.month).padStart(2,'0')}-${String(t2.day).padStart(2,'0')}`)},crosshair:{mode:L.CrosshairMode.Normal},autoSize:true};
  chart=L.createChart($('#chart'),base);
  S.c=chart.addCandlestickSeries({upColor:c.up,downColor:c.down,borderVisible:false,wickUpColor:c.up,wickDownColor:c.down});
  S.line=chart.addAreaSeries({lineColor:c.ink,topColor:c.ink+'33',bottomColor:c.ink+'00',lineWidth:2,priceLineVisible:false});
  S.v=chart.addHistogramSeries({priceFormat:{type:'volume'},priceScaleId:'vol',lastValueVisible:false,priceLineVisible:false});
  chart.priceScale('vol').applyOptions({scaleMargins:{top:.85,bottom:0}});S.c.priceScale().applyOptions({scaleMargins:{top:.06,bottom:.18}});
  const ln=(color,w=2,style=0)=>chart.addLineSeries({color,lineWidth:w,lineStyle:style,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
  S.st=ln(c.up,3);S.ema21=ln('#f2994a');S.sma50=ln('#2f80ed');S.sma200=ln('#9b51e0',2,2);
  rsiChart=L.createChart($('#rsichart'),{...base,timeScale:{...base.timeScale,visible:false},handleScroll:false,handleScale:false});
  S.rsi=rsiChart.addLineSeries({color:c.ink,lineWidth:2,priceLineVisible:false});
  S.rsi.createPriceLine({price:70,color:c.down,lineStyle:2,lineWidth:1,title:'70'});S.rsi.createPriceLine({price:30,color:c.up,lineStyle:2,lineWidth:1,title:'30'});
  chart.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(r)rsiChart.timeScale().setVisibleLogicalRange(r)})}
function clearChart(){['c','line','v','st','ema21','sma50','sma200','rsi'].forEach(k=>S[k]&&S[k].setData([]));S.c&&S.c.setMarkers([]);plines.forEach(l=>S.c.removePriceLine(l));plines=[]}
function drawFull(x){if(!chart)return;clearChart();const c=pal(),b=x.bars,more=$('#more').checked,ser=x.ser;
  S.c.setData(b.map(r=>({time:r[0],open:r[1],high:r[2],low:r[3],close:r[4]})));
  S.v.setData(b.map(r=>({time:r[0],value:r[5],color:(r[4]>=r[1]?c.up:c.down)+'55'})));
  S.st.setData(b.map((r,i)=>ser.st[i]==null||(i>0&&ser.sd[i]!==ser.sd[i-1])?{time:r[0]}:{time:r[0],value:ser.st[i],color:ser.sd[i]===1?c.up:c.down}));
  const L2=(k,s2)=>s2.setData(more?b.map((r,i)=>ser[k][i]==null?{time:r[0]}:{time:r[0],value:ser[k][i]}):[]);
  L2('ema21',S.ema21);L2('sma50',S.sma50);L2('sma200',S.sma200);
  $('#rsichart').hidden=!more;if(more)S.rsi.setData(b.map((r,i)=>ser.rsi[i]==null?{time:r[0]}:{time:r[0],value:ser.rsi[i]}));
  S.c.setMarkers(x.flips.map(f=>({time:f[0],position:f[1]===1?'belowBar':'aboveBar',color:f[1]===1?c.up:c.down,shape:f[1]===1?'arrowUp':'arrowDown',text:f[1]===1?'BUY':'SELL'})));
  const p=x.plan,show=x.light!=='r';S.c.applyOptions({autoscaleInfoProvider:o=>{const r=o();if(!r||!show)return r;return{...r,priceRange:{minValue:Math.min(r.priceRange.minValue,p.stop),maxValue:Math.max(r.priceRange.maxValue,p.target)}}}});
  if(show){plines.push(S.c.createPriceLine({price:p.stop,color:c.down,lineStyle:2,lineWidth:2,title:'Stop loss'}));
  plines.push(S.c.createPriceLine({price:p.target,color:c.up,lineStyle:2,lineWidth:2,title:'Target'}))}
  chart.timeScale().fitContent()}
function drawQuick(cl,nowPx){if(!chart)return;clearChart();if(!cl)return;let y=+cl.t0.slice(0,4),prev=0;
  const pts=cl.d.map((md,i)=>{const m=+md;if(m<prev)y++;prev=m;return{time:`${y}-${md.slice(0,2)}-${md.slice(2)}`,value:cl.c[i]}});
  if(nowPx&&TOP.today&&pts.length&&pts[pts.length-1].time<TOP.today)pts.push({time:TOP.today,value:nowPx});
  S.c.applyOptions({autoscaleInfoProvider:o=>o()});S.line.setData(pts);$('#rsichart').hidden=true;chart.timeScale().fitContent()}
function retheme(){if(!chart)return;const c=pal(),o={layout:{background:{color:c.bg},textColor:c.ink},grid:{vertLines:{color:c.grid},horzLines:{color:c.grid}}};chart.applyOptions(o);rsiChart.applyOptions(o);
  S.c.applyOptions({upColor:c.up,downColor:c.down,wickUpColor:c.up,wickDownColor:c.down});S.line.applyOptions({lineColor:c.ink,topColor:c.ink+'33',bottomColor:c.ink+'00'});if(cur)drawCurrent()}

// ---------- the stock view ----------
const prevOf=(p,c)=>p&&c!=null?p/(1+c/100):null;
function head(sym,name,px,chg,sub,prev){setTimeout(renderStar,0);setTimeout(liveSync,0);$('#s-sym').textContent=sym;const pe=$('#s-px');pe.textContent=usd(px);pe.dataset.lp=sym;pe.dataset.v=px;const e=$('#s-chg');e.textContent=sgn(chg)+'%';e.className='num '+(chg>=0?'g':'r');e.dataset.lc=sym;e.dataset.prev=prev??prevOf(px,chg)??'';e.dataset.suffix='';tvLink(sym);$('#s-nm').textContent=name+(sub?' · '+sub:'')}
function lightBox(l,title,desc){const el=$('#s-light');el.className='light '+l;el.innerHTML=`<span class="dot big ${l}"></span><div><h3>${esc(title)}</h3><p>${esc(desc)}</p></div>`}
function renderFull(x){cur=x;head(x.s,x.name,x.now??x.close,x.live?x.chg_today:x.chg,`${x.ex}${x.live?' · '+t('live_candle'):''}`,x.live?x.close:null);
  lightBox(x.light,t('l_'+x.light),t('l_'+x.light+'_d'));$('#s-cap').textContent=t('chart_cap');$('#more').disabled=false;
  renderSide(x);renderExpert(x);drawCurrent()}
function renderSide(x){const p=x.plan,mo=money(p);
  const chk=x.checks.map(k=>{let txt=t(k[0],k[2]);if(k[0]==='k_no_earn'&&!k[1])txt=t('k_earn_on',{d:x.earnings});return`<li><span class="${k[1]?'ok':'no'}">${k[1]?'✓':'✗'}</span><span>${esc(txt)}</span></li>`}).join('');
  const own=x.hold==='keep'?t('o_keep',{p:usd(p.supertrend||p.stop)}):x.hold==='trim'?t('o_trim'):t('o_sell',{d:x.last_flip?x.last_flip[0]:'—'});
  const planBox=x.light==='r'?`<div class="box"><h3>${esc(t('plan'))}</h3><p style="margin:0">${esc(t('plan_red'))}</p></div>`:`<div class="box"><h3>${esc(t(x.light==='g'?'plan':'plan_wait'))}</h3><dl class="plan" style="border:0;padding:0"><dt>${esc(t('p_buy'))}</dt><dd class="num">${usd(p.entry)}</dd><dt>${esc(t('p_stop'))}</dt><dd class="num r">${usd(p.stop)}</dd><dt>${esc(t('p_target'))}</dt><dd class="num g">${usd(p.target)}</dd></dl><p class="yours">${esc(mo.txt)}</p></div>`;
  $('#s-side').innerHTML=planBox+`
   <div class="box"><h3>${esc(t('checks_title'))}</h3><ul class="checks">${chk}</ul></div>
   <div class="box"><h3>${esc(t('own_title'))}</h3><p style="margin:0">${esc(own)}</p></div>
   <ul class="facts"><li>${esc(t('typical',{p:fmt(x.atr_pct,1)}))}</li>${x.earnings?`<li>${esc(t('earn_line',{d:x.earnings}))}</li>`:''}${x.analyst?`<li>${esc(t('analysts_line',{w:t('w_'+x.analyst.word)}))}</li>`:''}<li>${esc(t('range52',{lo:usd(x.lo52),hi:usd(x.hi52)}))}</li></ul>`}
function renderQuick(row,ex,cl){cur={s:row[0]};const [f50,t200,lo,hi,earn,aw,exch]=ex||[];head(row[0],row[1],row[2],row[3],exch||'');
  lightBox(row[4],t('l_'+row[4]),t('lb_'+row[4]+'_d')+' '+t('lb_note',{n:TOP.detailed}));$('#s-cap').textContent=t('chart_cap_b');$('#more').checked=false;$('#more').disabled=true;
  $('#s-side').innerHTML=`<div class="box"><ul class="facts" style="color:var(--ink)"><li>SMA 50: <b class="num">${usd(f50)}</b></li><li>SMA 200: <b class="num">${usd(t200)}</b></li><li>${esc(t('range52',{lo:usd(lo),hi:usd(hi)}))}</li>${earn?`<li>${esc(t('earn_line',{d:earn}))}</li>`:''}${aw?`<li>${esc(t('analysts_line',{w:t('w_'+aw)}))}</li>`:''}</ul></div>`;
  $('#expert').hidden=true;cur.quick={cl,now:row[2]};drawCurrent()}
function renderExpert(x){$('#expert').hidden=false;const p=x.plan,mo=money(p);
  const vb=x.votes.filter(v=>v[2]>0).length,vs=x.votes.filter(v=>v[2]<0).length,vn=x.votes.length-vb-vs;
  const rr=(p.target-p.entry)/p.risk,earnSoon=x.earn_days!=null&&x.earn_days>=0&&x.earn_days<=7;
  const rules=[[t('k_stop',{p:fmt(p.risk/p.entry*100,1)}),p.risk/p.entry<=0.12],[t('rk_loss'),!mo.bad&&!!mo.q],[t('rk_rr',{r:fmt(rr,1)}),rr>=1.99],[t('k_no_earn'),!earnSoon],[t('k_trend'),x.st_dir===1]];
  const go=x.light==='g'&&rules.every(r=>r[1]);
  const tk=go?t('ticket_txt',{q:mo.q,s:x.s,e:fmt(p.entry),st:fmt(p.stop),t:fmt(p.target)}):'';
  const tm=x.tm,st=x.st_test;
  $('#expert-body').innerHTML=`
   <div><h3>${esc(t('rating'))}</h3><p style="margin:4px 0"><b class="${x.rating_key.includes('buy')?'g':x.rating_key.includes('sell')?'r':'mute'}">${esc(t('r_'+x.rating_key))}</b> · ${esc(t('rating_d',{b:vb,s:vs,n:vn}))}</p>
    <details><summary>${esc(t('rating'))}</summary><table><tbody>${x.votes.map(v=>`<tr><td>${esc(v[0])}</td><td class="rr num">${fmt(v[1])}</td><td class="rr ${v[2]>0?'g':v[2]<0?'r':'mute'}">${v[2]>0?esc(t('r_buy')):v[2]<0?esc(t('r_sell')):esc(t('r_neutral'))}</td></tr>`).join('')}</tbody></table></details></div>
   <div><h3>${esc(t('tm'))}</h3><p style="margin:4px 0">${esc(t('tm_d',{runs:tm.runs.toLocaleString('en-US'),t:fmt(tm.target,0),s:fmt(tm.stop,0),n:fmt(tm.neither,0)}))}</p></div>
   <div><h3>${esc(t('risk'))}</h3><ul class="checks" style="margin-top:6px">${rules.map(r=>`<li><span class="${r[1]?'ok':'no'}">${r[1]?'✓':'✗'}</span><span>${esc(r[0])}</span></li>`).join('')}</ul></div>
   <div><h3>${esc(t('ticket'))}</h3>${go?`<pre style="white-space:pre-wrap;font:14px/1.5 var(--f);background:var(--panel);border-radius:10px;padding:10px;margin:6px 0">${esc(tk)}</pre><button class="btn" type="button" id="copy">${esc(t('copy'))}</button>`:`<p style="margin:4px 0">${esc(t('ticket_wait',{v:t('l_'+x.light)}))}</p>`}</div>
   <div><h3>${esc(t('alerts'))}</h3><p class="mute" style="margin:4px 0">${esc(t('al_d'))}</p><ul class="facts" style="color:var(--ink)"><li>↓ ${esc(t('p_stop'))}: <b class="num r">${usd(p.stop)}</b></li><li>↑ ${esc(t('p_target'))}: <b class="num g">${usd(p.target)}</b></li><li>↑ ${esc(t('setup_breakout_20d'))}: <b class="num">${usd(p.trigger)}</b></li></ul></div>
   <div><h3>${esc(t('setups'))}</h3><p style="margin:4px 0">${x.setups.length?x.setups.map(s=>esc(t('setup_'+s))).join(', '):esc(t('setups_none'))}</p>
    <h3 style="margin-top:12px">${esc(t('st_test'))}</h3><p style="margin:4px 0">${esc(t('st_test_d',{d:st.since,t:sgn(st.total,1),b:sgn(st.buy_hold,1),n:st.n,w:st.wins}))}</p></div>
   <div><h3>${esc(t('news'))}</h3>${x.news.length?`<ul class="facts">${x.news.map(n=>`<li>${/^https?:\/\//.test(n.link||'')?`<a href="${esc(n.link)}" target="_blank" rel="noopener" style="color:var(--ink)">${esc(n.title)}</a>`:esc(n.title)} <span class="mute">${esc((n.time||'').slice(0,10))}</span></li>`).join('')}</ul>`:`<p style="margin:4px 0">${esc(t('no_news'))}</p>`}</div>
   <div><h3>${esc(t('congress'))}</h3>${x.congress.length?`<table><tbody>${x.congress.map(c=>`<tr><td>${esc(c.member)}</td><td class="${/purchase/.test(c.side||'')?'g':'r'}">${esc(c.side)}</td><td class="num">${esc(c.date)}</td><td class="rr num">${esc(c.amount)}</td></tr>`).join('')}</tbody></table>`:`<p style="margin:4px 0">${esc(t('no_congress'))}</p>`}</div>`;
  const b=$('#copy');if(b)b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(tk);b.textContent=t('copied')}catch(e){b.textContent=t('copy_fail')}})}

// ---------- watchlist ----------
function stars(){try{return JSON.parse(store.get('desk.stars','[]'))}catch(e){return[]}}
function myList(){return [...new Set([...stars(),...TOP.watch])]}
function renderWatch(){$('#wlist').innerHTML=myList().map(s=>{const r=ROWS.get(s);if(!r)return'';const pv=prevOf(r[2],r[3])??'';const d=DAY.get(s);
  return `<tr data-open="${esc(s)}" tabindex="0"><td><div class="sym"><span class="dot ${esc(r[4])}"></span><b>${esc(s)}</b><span class="mute">${esc(r[1])}</span></div></td>
  <td class="n"><b data-lp="${esc(s)}" data-v="${r[2]}">${usd(r[2])}</b></td><td class="n hide-m ${r[3]>=0?'g':'r'}" data-lca="${esc(s)}" data-prev="${pv}">${pv?((r[2]-pv>0?'+':r[2]-pv<0?'−':'')+fmt(Math.abs(r[2]-pv))):'—'}</td>
  <td class="n ${r[3]>=0?'g':'r'}" data-lc="${esc(s)}" data-prev="${pv}">${sgn(r[3])}%</td>
  <td class="hide-m"><div class="rng" data-rng="${esc(s)}"><span>${d?usd(d.l):'—'}</span><div class="bar"><i style="left:50%"></i></div><span>${d?usd(d.h):'—'}</span></div></td>
  <td><svg class="spark2" data-spark="${esc(s)}" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"></svg></td>
  <td class="hide-m"><span class="sig ${esc(r[4])}">${esc(t('l_'+r[4]))}</span></td></tr>`}).join('');paintRows(true)}
$('#wlist').addEventListener('click',e=>{const b=e.target.closest('[data-open]');if(b)open(b.dataset.open,true)});
$('#wlist').addEventListener('keydown',e=>{const b=e.target.closest('[data-open]');if(b&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(b.dataset.open,true)}});


// ---------- star ----------
function renderStar(){const b=$('#star');if(!cur||!cur.s){b.hidden=true;return}b.hidden=false;const on=stars().includes(cur.s);b.textContent=t(on?'star_on':'star_add');b.setAttribute('aria-pressed',on)}
$('#star').addEventListener('click',()=>{if(!cur||!cur.s)return;let a=stars();a=a.includes(cur.s)?a.filter(x=>x!==cur.s):[cur.s,...a];store.set('desk.stars',JSON.stringify(a.slice(0,40)));renderStar();renderWatch();liveSync();reapplyLive()});
// ---------- hero tiles ----------
function renderTiles(){const MN={SPY:'S&P 500',QQQ:'Nasdaq 100'},b=TOP.breadth;
  const idx=TOP.mood.filter(Boolean).map(m=>`<button type="button" class="tile" data-open="${esc(m.s)}" style="all:unset;box-sizing:border-box;cursor:pointer;background:#151b19;border:1px solid #26302c;border-radius:16px;padding:14px 16px;display:grid;gap:2px"><span class="k">${esc(MN[m.s]||m.s)} (${esc(m.s)})</span><span class="v num" data-lp="${esc(m.s)}" data-v="${m.close}">${usd(m.close)}</span><span class="c ${m.chg>=0?'up':'dn'}"><span class="num" data-lc="${esc(m.s)}" data-prev="${prevOf(m.close,m.chg)??''}" data-cls="updn">${sgn(m.chg)}%</span> ${esc(t('sc_today'))} · ${esc(t(m.st_dir===1?'mood_up':'mood_down'))}</span></button>`).join('');
  const br=b?`<div class="tile"><span class="k">${esc(t('breadth_t'))}</span><span class="v num ${b.up>=50?'up':'dn'}">${fmt(b.up,0)}%</span><div class="bbar"><span style="width:${b.up}%;background:#4fd18b"></span><span style="width:${Math.max(0,100-b.up-b.down)}%;background:#9aa39f"></span><span style="width:${b.down}%;background:#ff7a6e"></span></div><span class="k">${esc(t('breadth_d',{u:fmt(b.up,0),d:fmt(b.down,0),a:fmt(b.above50,0)}))}</span><span class="k" id="big60" style="color:#eef1ef"></span></div>`:'';
  $('#tiles').innerHTML=idx+br}
$('#tiles').addEventListener('click',e=>{const b=e.target.closest('[data-open]');if(b)open(b.dataset.open,true)});
// ---------- heatmap (squarified treemap) ----------
function squarify(items,x,y,w,h,out){
  const total=items.reduce((p,q)=>p+q.v,0);let rest=items.map(it=>({...it,a:it.v/total*w*h}));
  while(rest.length){const short=Math.min(w,h);let row=[],best=Infinity;
    while(rest.length){const cand=[...row,rest[0]],sm=cand.reduce((p,q)=>p+q.a,0);
      const wr=Math.max(...cand.map(r=>Math.max(short*short*r.a/(sm*sm),(sm*sm)/(short*short*r.a))));
      if(wr>best&&row.length)break;best=wr;row=cand;rest=rest.slice(1)}
    const sm=row.reduce((p,q)=>p+q.a,0),th=sm/short;let off=0;
    for(const r of row){const len=r.a/th;if(w>=h)out.push({...r,x,y:y+off,w:th,h:len});else out.push({...r,x:x+off,y,w:len,h:th});off+=len}
    if(w>=h){x+=th;w-=th}else{y+=th;h-=th}}}
function heatColor(c){const a=Math.min(1,Math.abs(c)/3);return c>=0?`rgb(${Math.round(40-20*a)},${Math.round(70+90*a)},${Math.round(55+30*a)})`:`rgb(${Math.round(80+130*a)},${Math.round(55-15*a)},${Math.round(55-10*a)})`}
function drawHeat(){const el=$('#tmap');if(!TOP||!TOP.heat)return;const W=el.clientWidth,H=el.clientHeight;if(!W||!H)return;
  const items=TOP.heat.map(r=>({s:r[0],v:Math.sqrt(r[1]),c:r[2]}));const out=[];squarify(items,0,0,W,H,out);
  el.innerHTML=out.map(b=>{const small=b.w<46||b.h<30,lp=LIVEPX.get(b.s),pv=PREV.get(b.s),c=lp&&pv?(lp/pv-1)*100:b.c;return `<button type="button" data-open="${esc(b.s)}" data-heat="${esc(b.s)}" title="${esc(b.s)} ${sgn(c)}%" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;background:${heatColor(c)}">${small?'':`<b>${esc(b.s)}</b><span class="num">${sgn(c)}%</span>`}</button>`}).join('')}
const heatRO=new ResizeObserver(()=>drawHeat());heatRO.observe($('#tmap'));
$('#tmap').addEventListener('click',e=>{const b=e.target.closest('[data-open]');if(b)open(b.dataset.open,true)});
// ---------- movers ----------
function renderMovers(){const m=TOP.movers;if(!m)return;const li=r=>`<li><button type="button" data-open="${esc(r[0])}"><span class="s">${esc(r[0])}</span><span class="n">${esc(r[1])}</span><span class="num" data-lp="${esc(r[0])}" data-v="${r[2]}">${usd(r[2])}</span><span class="c num ${r[3]>=0?'g':'r'}" data-lc="${esc(r[0])}" data-prev="${prevOf(r[2],r[3])??''}">${sgn(r[3])}%</span></button></li>`;
  $('#gain').innerHTML=m.up.map(li).join('');$('#lose').innerHTML=m.down.map(li).join('')}
document.querySelector('.movers').addEventListener('click',e=>{const b=e.target.closest('[data-open]');if(b&&ROWS.has(b.dataset.open))open(b.dataset.open,true)});


// ---------- live prices every second (Finnhub WebSocket, key kept in this browser) ----------
const LIVE={ws:null,key:'',subs:new Set(),pending:new Map(),last:0,status:'off',fails:0,err:''};
function nyToday(){const p=ny(new Date());return `${p.year}-${p.month}-${p.day}`}
function allLive(){if(!TOP)return[];return [...new Set([...(cur&&cur.s?[cur.s]:[]),'SPY','QQQ',...VIS,...TOP.top3,...myList(),...TOP.heat.map(r=>r[0]),...(TOP.movers?[...TOP.movers.up,...TOP.movers.down].map(r=>r[0]):[])])]}
function liveSymbols(){return new Set(allLive().slice(0,50))}
function pollPool(){const rest=allLive().slice(50),vis=rest.filter(s=>VIS.includes(s));return vis.length?vis:rest}
function liveStart(){const key=store.get('desk.fh','');if(!key){liveStop();return}if(LIVE.ws&&LIVE.key===key)return;liveStop(true);LIVE.key=key;LIVE.status='connecting';renderLive();
  let ws;try{ws=new WebSocket('wss://ws.finnhub.io?token='+encodeURIComponent(key))}catch(e){LIVE.status='error';LIVE.err=String(e.message||e);renderLive();return}
  LIVE.ws=ws;
  ws.onopen=()=>{LIVE.status='on';LIVE.fails=0;LIVE.subs.clear();liveSync();renderLive()};
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(_){return}
    if(m.type==='trade'){for(const d of m.data||[]){if(typeof d.p==='number'){LIVE.pending.set(d.s,d.p);LIVE.last=Math.max(LIVE.last,d.t||Date.now());onTick(d.s,d.p,d.t||Date.now(),d.v||0)}}}
    else if(m.type==='error'){LIVE.status='error';LIVE.err=String(m.msg||'');renderLive()}};
  ws.onclose=()=>{if(LIVE.ws!==ws)return;LIVE.ws=null;LIVE.subs.clear();if(LIVE.status!=='on')LIVE.fails++;
    if(LIVE.fails>=2||LIVE.status==='error'){LIVE.status='error';if(!LIVE.err)LIVE.err='connection refused';renderLive();return}
    LIVE.status='retry';renderLive();setTimeout(()=>{if(!LIVE.ws&&store.get('desk.fh',''))liveStart()},LIVE.fails?2500:5000)}}
function liveStop(keep){if(LIVE.ws){const w=LIVE.ws;LIVE.ws=null;try{w.close()}catch(e){}}LIVE.subs.clear();if(!keep){LIVE.status='off';LIVE.key='';LIVE.fails=0;renderLive()}}
function liveSync(){if(!LIVE.ws||LIVE.ws.readyState!==1)return;const want=liveSymbols();
  for(const s of want)if(!LIVE.subs.has(s)){LIVE.ws.send(JSON.stringify({type:'subscribe',symbol:s}));LIVE.subs.add(s)}
  for(const s of [...LIVE.subs])if(!want.has(s)){LIVE.ws.send(JSON.stringify({type:'unsubscribe',symbol:s}));LIVE.subs.delete(s)}}
function flash(el,up){el.classList.remove('flash-up','flash-down');void el.offsetWidth;el.classList.add(up?'flash-up':'flash-down')}
function applyTrade(s,p,quiet){LIVEPX.set(s,p);const q=CSS.escape(s);
  document.querySelectorAll(`[data-lp="${q}"]`).forEach(el=>{const old=parseFloat(el.dataset.v);if(old===p)return;el.textContent=usd(p);el.dataset.v=p;if(!quiet)flash(el,!(p<old))});
  const pv=PREV.get(s);if(pv)document.querySelectorAll(`[data-heat="${q}"]`).forEach(el=>{const c=(p/pv-1)*100,sp=el.querySelector('span');el.style.background=heatColor(c);el.title=`${s} ${sgn(c)}%`;if(sp&&sp.textContent!==sgn(c)+'%'){sp.textContent=sgn(c)+'%';if(!quiet)flash(el,c>=0)}});
  if(cur&&cur.s===s){const pv2=parseFloat(($('#s-chg')||{}).dataset?.prev)||PREV.get(s);document.title=`${s} ${usd(p)}${pv2?' '+sgn((p/pv2-1)*100)+'%':''} · Swing Signals Desk`}
  document.querySelectorAll(`[data-lc="${q}"]`).forEach(el=>{const prev=parseFloat(el.dataset.prev);if(!prev)return;const c=(p/prev-1)*100;el.textContent=sgn(c)+'%'+(el.dataset.suffix||'');
    if(el.dataset.cls==='updn'){const box=el.parentElement;box.classList.toggle('up',c>=0);box.classList.toggle('dn',c<0)}else{el.classList.toggle('g',c>=0);el.classList.toggle('r',c<0)}});
  document.querySelectorAll(`[data-lca="${q}"]`).forEach(el=>{const prev=parseFloat(el.dataset.prev);if(!prev)return;const c=p-prev;el.textContent=(c>0?'+':c<0?'−':'')+fmt(Math.abs(c));el.classList.toggle('g',c>=0);el.classList.toggle('r',c<0)});
  if(cur&&cur.s===s&&MODE==='5m'&&S.c){const ar=INTRA.get(s);if(ar&&ar.length){const l2=ar[ar.length-1];try{S.c.update({time:l2[0],open:l2[1],high:l2[2],low:l2[3],close:l2[4]});$('#chartmsg')&&$('#chartmsg').remove()}catch(e){}}return}
  if(cur&&cur.s===s&&cur.bars&&S.c){const b=cur.bars,d=nyToday();let last=b[b.length-1];
    if(last[0]!==d){if(last[0]>d)return;last=[d,p,p,p,p,0];b.push(last)}else{last[2]=Math.max(last[2],p);last[3]=Math.min(last[3],p);last[4]=p}
    try{S.c.update({time:last[0],open:last[1],high:last[2],low:last[3],close:last[4]})}catch(e){}}}
setInterval(()=>{renderTS();if(!LIVE.pending.size)return;for(const [s,p] of LIVE.pending)applyTrade(s,p);LIVE.pending.clear();renderLive();big60();paintRows()},1000);
// stocks beyond the 50 streamed ones: one quote request every 1.2 s (under the free 60 a minute)
let pollI=0;setInterval(async()=>{if(LIVE.status!=='on'||document.hidden)return;const pool=pollPool();if(!pool.length)return;const s=pool[pollI++%pool.length];
  try{const r=await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(s)}&token=${encodeURIComponent(LIVE.key)}`);if(!r.ok)return;const q=await r.json();
    if(q&&q.c){if(q.pc&&!PREV.has(s))PREV.set(s,q.pc);if(q.h&&q.l){const dd=DAY.get(s)||{};DAY.set(s,{o:dd.o??q.o,h:Math.max(dd.h??q.h,q.h),l:Math.min(dd.l??q.l,q.l)})}LIVE.pending.set(s,q.c);onTick(s,q.c,(q.t||Date.now()/1000)*1000,0,true)}}catch(e){}},1200);
function big60(){const el=$('#big60');if(!el||!TOP||!TOP.heat)return;let up=0,dn=0,live=0;for(const r of TOP.heat){const p=LIVEPX.get(r[0]),pv=PREV.get(r[0]);const c=p&&pv?(live++,(p/pv-1)*100):r[2];if(c>0)up++;else if(c<0)dn++}
  el.textContent=live?t('big60',{u:up,d:dn}):''}
function reapplyLive(){for(const [s,p] of LIVEPX)applyTrade(s,p,true);big60()}
function renderLive(){const btn=$('#livebtn');if(!btn)return;const on=LIVE.status==='on';btn.textContent=t(on?'lv_btn_on':'lv_btn');btn.setAttribute('aria-pressed',on||LIVE.status==='connecting'||LIVE.status==='retry');
  const st=$('#livestate');if(st)st.textContent=LIVE.status==='off'?'':LIVE.status==='error'?t('lv_err',{m:LIVE.err||'—'}):LIVE.status==='on'?(LIVE.last?t('lv_on',{t:new Date(LIVE.last).toLocaleTimeString(LANG==='bn'?'bn-BD':'en-GB',{hour12:false})}):t('lv_wait')):LIVE.status==='retry'?t('lv_retry'):t('lv_conn');
  if(on){$('#livedot').className='';$('#stamp').textContent=(LIVE.last?t('lv_pill',{t:new Date(LIVE.last).toLocaleTimeString(LANG==='bn'?'bn-BD':'en-GB',{hour12:false})}):t('lv_wait'))+' · '+t('lv_stats',{n:LIVE.subs.size,m:tradesPerMin()})}}
$('#livebtn').addEventListener('click',()=>{const p=$('#livepanel'),open=p.hidden;p.hidden=!open;$('#livebtn').setAttribute('aria-expanded',open);if(open){$('#fhkey').value=store.get('desk.fh','');$('#fhkey').focus()}});
$('#liveform').addEventListener('submit',e=>{e.preventDefault();const k=$('#fhkey').value.trim();if(!k)return;store.set('desk.fh',k);LIVE.fails=0;LIVE.err='';LIVE.key='';liveStart()});
$('#liveoff').addEventListener('click',()=>{store.set('desk.fh','');$('#fhkey').value='';liveStop();i18nStatic()});
window.__deskLive={feed:(arr)=>{for(const d of arr){LIVE.pending.set(d.s,d.p);onTick(d.s,d.p,d.t||Date.now(),d.v||0)}LIVE.last=Date.now()},fakeOn:()=>{LIVE.status='on';renderLive()},state:()=>({status:LIVE.status,subs:[...liveSymbols()]})};

// ---------- TradingView: ticker tape (no key; may be delayed) and chart link ----------
const tvx=s=>{const r=ROWS.get(s);const x={SPY:'AMEX',QQQ:'NASDAQ'}[s]||(r&&r[8])||'';return x?`${x}:${s.replace('.','_')}`:s};
function tvLink(s){const a=$('#tvlink');if(!a)return;a.href='https://www.tradingview.com/chart/?symbol='+encodeURIComponent(tvx(s));a.textContent=t('tv_open')}
function renderTape(){const box=$('#tape');if(!box||!TOP)return;box.innerHTML='';
  const syms=[{proName:'AMEX:SPY',title:'S&P 500'},{proName:'NASDAQ:QQQ',title:'Nasdaq 100'},...[...new Set([...TOP.top3,...myList()])].slice(0,18).map(s=>({proName:tvx(s),title:s}))];
  const w=document.createElement('div');w.className='tradingview-widget-container';const inner=document.createElement('div');inner.className='tradingview-widget-container__widget';w.appendChild(inner);
  const sc=document.createElement('script');sc.src='https://s3.tradingview.com/external-embedding/embed-widget-ticker-tape.js';sc.async=true;
  sc.textContent=JSON.stringify({symbols:syms,showSymbolLogo:true,isTransparent:true,displayMode:'adaptive',colorTheme:'dark',locale:'en'});
  w.appendChild(sc);box.appendChild(w)}


// ---------- pro live layer: intraday 5-min store, day stats, time & sales, visible-first ----------
const INTRA=new Map(),DAY=new Map(),DIRTY=new Set();let TS=[],TSnew=0,TICKS=[],MODE=store.get('desk.tf','');
let VIS=[];
function computeVisible(){const H=innerHeight,W=innerWidth,seen=new Set(),out=[];document.querySelectorAll('[data-lp],[data-heat]').forEach(el=>{const s=el.dataset.lp||el.dataset.heat;if(seen.has(s))return;const r=el.getBoundingClientRect();if(r.width>0&&r.bottom>0&&r.top<H&&r.right>0&&r.left<W){seen.add(s);out.push(s)}});VIS=out}
let visT=0;function onView(){clearTimeout(visT);visT=setTimeout(()=>{computeVisible();liveSync()},350)}
addEventListener('scroll',onView,{passive:true});addEventListener('resize',onView);
function tradesPerMin(){const c=Date.now()-60000;while(TICKS.length&&TICKS[0]<c)TICKS.shift();return TICKS.length}
function onTick(s,p,tms,v,polled){const b=Math.floor(tms/1000/300)*300;let ar=INTRA.get(s);if(!ar){ar=[];INTRA.set(s,ar)}const l=ar[ar.length-1];
  if(l&&l[0]===b){l[2]=Math.max(l[2],p);l[3]=Math.min(l[3],p);l[4]=p}else if(!l||b>l[0]){ar.push([b,l?l[4]:p,Math.max(p,l?l[4]:p),Math.min(p,l?l[4]:p),p]);if(ar.length>200)ar.shift()}
  const d=DAY.get(s);if(d){d.h=Math.max(d.h,p);d.l=Math.min(d.l,p)}else DAY.set(s,{o:p,h:p,l:p});DIRTY.add(s);
  if(!polled){TICKS.push(Date.now());if(cur&&cur.s===s){TS.push([tms,p,v]);TSnew++;if(TS.length>60)TS.shift()}}}
function seedLive(){for(const [s,raw] of Object.entries(TOP.intraday||{})){const ar=[];for(const x of raw){const b=Math.floor(x[0]/300)*300,l=ar[ar.length-1];if(l&&l[0]===b){l[2]=Math.max(l[2],x[2]);l[3]=Math.min(l[3],x[3]);l[4]=x[4]}else ar.push([b,x[1],x[2],x[3],x[4]])}if(!ar.length)continue;INTRA.set(s,ar);const hs=ar.map(x=>x[2]),ls=ar.map(x=>x[3]);DAY.set(s,{o:ar[0][1],h:Math.max(...hs),l:Math.min(...ls)})}
  for(const r of IDX.rows){if(r[9]!=null&&r[10]!=null&&!DAY.has(r[0]))DAY.set(r[0],{o:r[9],h:r[10],l:r[11]})}}
function paintRows(all){const set=all?null:DIRTY;
  document.querySelectorAll('[data-rng]').forEach(el=>{const s=el.dataset.rng;if(set&&!set.has(s))return;const d=DAY.get(s);if(!d)return;const p=LIVEPX.get(s)??ROWS.get(s)?.[2];const sp=el.querySelectorAll('span');sp[0].textContent=usd(d.l);sp[1].textContent=usd(d.h);
    const x=d.h>d.l?Math.max(0,Math.min(100,(p-d.l)/(d.h-d.l)*100)):50;el.querySelector('i').style.left=x+'%'});
  document.querySelectorAll('[data-spark]').forEach(el=>{const s=el.dataset.spark;if(set&&!set.has(s))return;const ar=INTRA.get(s);if(!ar||ar.length<2){el.innerHTML='';return}
    const cs=ar.map(x=>x[4]),pv=PREV.get(s)??cs[0],mn=Math.min(pv,...cs),mx=Math.max(pv,...cs),y=v=>28-(mx>mn?(v-mn)/(mx-mn)*26:13);
    const col=cs[cs.length-1]>=pv?'var(--g)':'var(--r)';
    el.innerHTML=`<line x1="0" x2="100" y1="${y(pv).toFixed(1)}" y2="${y(pv).toFixed(1)}" stroke="var(--line)" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/><polyline points="${cs.map((v,i)=>`${(i/(cs.length-1)*100).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>`});
  if(!all)DIRTY.clear()}
function renderTS(){const box=$('#ts');if(!box||!cur||!cur.s)return;const s=cur.s,d=DAY.get(s),p=LIVEPX.get(s);
  const on=LIVE.status==='on';const lt=ms=>new Date(ms).toLocaleTimeString(LANG==='bn'?'bn-BD':'en-GB',{hour12:false});
  if(box.dataset.s!==s){box.dataset.s=s;TS=[];TSnew=0}
  const stats=`<div class="box"><h3>${esc(t('day_title'))}<small>${esc(s)}</small></h3><dl class="dstats"><div><dt>${esc(t('day_last'))}</dt><dd>${usd(p??ROWS.get(s)?.[2])}</dd></div><div><dt>${esc(t('day_open'))}</dt><dd>${d?usd(d.o):'—'}</dd></div><div><dt>${esc(t('day_high'))}</dt><dd class="g">${d?usd(d.h):'—'}</dd></div><div><dt>${esc(t('day_low'))}</dt><dd class="r">${d?usd(d.l):'—'}</dd></div><div><dt>${esc(t('day_prev'))}</dt><dd>${usd(PREV.get(s))}</dd></div><div><dt>${esc(t('day_trades'))}</dt><dd>${on?TS.length:'—'}</dd></div></dl></div>`;
  let tape;if(!on)tape=`<p class="mute" style="margin:0">${esc(t('ts_off'))}</p>`;else if(!TS.length)tape=`<p class="mute" style="margin:0">${esc(t('ts_wait'))}</p>`;
  else{const rows=[];for(let i=TS.length-1;i>=Math.max(0,TS.length-30);i--){const x=TS[i],pr=TS[i-1],dir=pr?(x[1]>pr[1]?'up':x[1]<pr[1]?'dn':''):'';rows.push(`<li class="${dir}${TS.length-1-i<TSnew?' new':''}"><span>${lt(x[0])}</span><span class="p">${usd(x[1])}</span><span class="v">${x[2]?fmt(x[2],0):''}</span></li>`)}tape=`<ul class="tape2">${rows.join('')}</ul>`}
  box.innerHTML=stats+`<div class="box"><h3>${esc(t('ts_title'))}<small>${esc(t('ts_src'))}</small></h3>${tape}</div>`;TSnew=0}
function setMode(m){MODE=m;store.set('desk.tf',m);document.querySelectorAll('[data-tf]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tf===m));drawCurrent()}
document.querySelectorAll('[data-tf]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.tf)));
function drawCurrent(){if(!cur||!chart)return;if(!MODE)MODE=store.get('desk.fh','')?'5m':'1d';document.querySelectorAll('[data-tf]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tf===MODE));
  const old=$('#chartmsg');if(old)old.remove();
  if(MODE==='5m'){drawIntra(cur);return}
  chart.applyOptions({timeScale:{timeVisible:false}});$('#s-cap').textContent=t(cur.bars?'chart_cap':'chart_cap_b');
  if(cur.bars)drawFull(cur);else if(cur.quick)drawQuick(cur.quick.cl,cur.quick.now)}
function drawIntra(x){clearChart();const c=pal(),ar=INTRA.get(x.s)||[];chart.applyOptions({timeScale:{timeVisible:true,secondsVisible:false}});$('#rsichart').hidden=true;
  S.c.applyOptions({autoscaleInfoProvider:o=>o()});
  if(!ar.length){const m=document.createElement('div');m.id='chartmsg';m.className='chartmsg';m.textContent=t(LIVE.status==='on'?'intra_build':'intra_off');$('#chart').appendChild(m)}
  S.c.setData(ar.map(b=>({time:b[0],open:b[1],high:b[2],low:b[3],close:b[4]})));
  const pv=PREV.get(x.s);if(pv)plines.push(S.c.createPriceLine({price:pv,color:c.ink,lineStyle:3,lineWidth:1,title:t('day_prev')}));
  if(x.plan&&x.light!=='r'){plines.push(S.c.createPriceLine({price:x.plan.stop,color:c.down,lineStyle:2,lineWidth:2,title:'Stop loss'}));plines.push(S.c.createPriceLine({price:x.plan.target,color:c.up,lineStyle:2,lineWidth:2,title:'Target'}))}
  chart.timeScale().fitContent();$('#s-cap').textContent=t('chart_cap_5m')}

// ---------- language and boot ----------
function renderAll(){i18nStatic();if(!TOP)return;renderTop();renderWatch();renderTiles();renderMovers();renderStar();renderLive();drawHeat();reapplyLive();if(cur&&cur.s)tvLink(cur.s);if(cur&&cur.s){const r=ROWS.get(cur.s);if(r)open(cur.s,false)}}
document.querySelectorAll('.lang button').forEach(b=>b.addEventListener('click',()=>{LANG=b.dataset.lang;store.set('desk.lang',LANG);renderAll()}));
$('#more').addEventListener('change',()=>{if(cur)drawCurrent()});
new MutationObserver(retheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',retheme);
setInterval(clock,1000);
i18nStatic();$('#stamp').textContent=t('loading');
Promise.all([fetch('data/index.json').then(r=>r.json()),fetch('data/top.json').then(r=>r.json())]).then(([idx,top])=>{
  IDX=idx;TOP=top;idx.rows.forEach(r=>{ROWS.set(r[0],r);const pv=r[2]&&r[3]!=null?r[2]/(1+r[3]/100):null;if(pv)PREV.set(r[0],pv)});(top.heat||[]).forEach(r=>{if(r[3]&&r[2]!=null)PREV.set(r[0],r[3]/(1+r[2]/100))});(top.mood||[]).filter(Boolean).forEach(m=>{if(m.close&&m.chg!=null)PREV.set(m.s,m.close/(1+m.chg/100))});(top.top3_detail?Object.values(top.top3_detail):[]).forEach(x=>{if(x.live)PREV.set(x.s,x.close)});makeCharts();i18nStatic();seedLive();renderTop();renderWatch();renderTiles();renderMovers();drawHeat();renderTape();setTimeout(()=>{computeVisible();liveStart();renderLive()},300);
  const saved=store.get('desk.sym','');open(ROWS.has(saved)?saved:top.top3[0],false);
}).catch(e=>{$('#stamp').textContent='Could not load data ('+e.message+'). Try again in a few minutes.'});
}
