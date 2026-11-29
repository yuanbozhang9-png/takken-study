import {CONFIG} from './config.js';
const stages=[['深度','var(--health-deep)'],['核心','var(--health-core)'],['REM','var(--health-rem)'],['清醒','var(--health-awake)']];
const groups=[
 ['日常活动',[
  ['活动消耗热量','kcal','var(--health-chart-c)','active_kcal'],
  ['站立时间','min','var(--health-chart-sage)','stand_minutes'],
  ['锻炼时间','min','var(--health-chart-orange)','exercise_minutes'],
  ['步行＋跑步距离','km','var(--health-chart-purple)','walking_running_km',1]
 ]],
 ['心脏健康',[
  ['静息心率','bpm','var(--health-chart-d)','resting_bpm'],
  ['睡眠心率','bpm','var(--health-chart-purple)','sleep_bpm'],
  ['全天平均心率','bpm','var(--health-chart-c)','average_bpm'],
  ['步行平均心率','bpm','var(--health-chart-orange)','walking_bpm'],
  ['心率变异性 HRV','ms','var(--health-chart-sage)','hrv_ms']
 ]],
 ['身体机能',[
  ['心肺适能 VO₂ max','mL/kg/min','var(--health-chart-c)','vo2_max',1],
  ['有氧恢复心率','bpm','var(--health-chart-purple)','recovery_bpm'],
  ['夜间呼吸频率','次/min','var(--health-chart-orange)','sleep_breaths_per_min',1]
 ]]
];
const energyFields=[['活动消耗','active_kcal'],['静息消耗','resting_kcal']];
function duration(minutes){
 if(!Number.isFinite(minutes))return '—';
 const n=Math.round(minutes);
 if(n<60)return n+'m';
 return Math.floor(n/60)+'h'+String(n%60).padStart(2,'0')+'m';
}
const total=night=>night.parts.reduce((a,b)=>a+b,0);
const bar=(night,width=100)=>'<div class="bar" style="width:'+width+'%" role="img" aria-label="'+night.parts.map((v,i)=>stages[i][0]+' '+duration(v)).join('，')+'">'+night.parts.map((v,i)=>'<span style="--minutes:'+(v??0)+';--stage:'+stages[i][1]+'"></span>').join('')+'</div>';
function spark(data,color){
 const present=data.filter(Number.isFinite);
 const min=Math.min(...present), max=Math.max(...present);
 const point=(i,v)=>[i*30+15, max===min?15:25-20*(v-min)/(max-min)];
 let path='', contiguous=false;
 data.forEach((v,i)=>{if(v===null){contiguous=false;return;}path+=(contiguous?'L':'M')+point(i,v).join(' ');contiguous=true;});
 const last=data.findLastIndex(Number.isFinite);
 return '<svg class="chart" viewBox="0 0 210 30" preserveAspectRatio="none" aria-hidden="true">'+data.map((_,i)=>'<path d="M'+(i*30+15)+' 1v28" stroke="var(--rule)" stroke-width=".7" vector-effect="non-scaling-stroke"/>').join('')+'<path d="'+path+'" stroke="'+color+'" stroke-width="1.45" vector-effect="non-scaling-stroke" fill="none"/>'+data.map((v,i)=>{if(v===null)return '';const [x,y]=point(i,v);return '<circle cx="'+x+'" cy="'+y+'" r="'+(i===last?2.8:1.35)+'" fill="'+color+'"/>';}).join('')+'</svg>';
}
const nums=(x,dec)=>Number.isFinite(x)?x.toFixed(dec):'';
function metric([name,unit,color,data,dec=0],id,dateSlots){
 const latest=data.findLast(Number.isFinite);
 return '<button class="metric metric-grid" aria-expanded="false" aria-controls="'+id+'"><span class="label">'+name+'</span>'+spark(data,color)+'<span class="latest"><strong>'+(nums(latest,dec)||'—')+'</strong><span class="unit">'+unit+'</span></span></button><div class="values metric-grid" id="'+id+'" hidden><span class="secondary">7 天明细</span><div class="slots">'+dateSlots+data.map(v=>'<span>'+nums(v,dec)+'</span>').join('')+'</div><span class="secondary right">'+unit+'</span></div>';
}
function weekDateSlots(days){
 return days.map((date,i)=>{
  const month=Number(date.slice(5,7));
  const day=Number(date.slice(8));
  const monthClass=i===0||day===1?'date-month month-start':'date-month';
  return `<time datetime="${date}" aria-label="${month}月${day}日"><span class="${monthClass}">${month}<span class="date-divider">/</span></span>${day}</time>`;
 }).join('');
}
const shortDate=day=>day.slice(5).replace('-','/');
function dailyEnergy(days,energy){
 const [yesterday,today]=days.slice(-2);
 return '<dl class="daily-energy" aria-label="热量消耗">'+energyFields.map(([label,field],i)=>{
  const row=energy[i];
  const day=row?.day??today;
  const prefix=day===today?'今日':day===yesterday?'昨日':
   (day.slice(0,4)===today.slice(0,4)?shortDate(day):day.replaceAll('-','/'))+' ';
  return `<div><dt>${prefix}${label}</dt><dd><span class="energy-value">${nums(row?.[field],0)||'—'}</span><span class="energy-unit">kcal</span></dd></div>`;
 }).join('')+'</dl>';
}
const status = document.getElementById('healthStatus');
const dashboard = document.getElementById('dashboard');
const dayFormat = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'});
const weekday = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Tokyo',weekday:'short'});
const clock = new Intl.DateTimeFormat('ja-JP', {timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const updateClock = new Intl.DateTimeFormat('ja-JP', {
 timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const finite = value => Number.isFinite(value) ? value : null;
function recentDays(){
 const parts=Object.fromEntries(dayFormat.formatToParts(new Date()).map(({type,value})=>[type,value]));
 const today=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
 return Array.from({length:7},(_,i)=>new Date(today+(i-6)*86400000).toISOString().slice(0,10));
}
function sleepScore(minutes,start,end){
 const elapsed=(Date.parse(end)-Date.parse(start))/60000;
 if(minutes<=0||!Number.isFinite(elapsed)||elapsed<=0)return null;
 return Math.round(70*Math.min(minutes/480,1)+30*Math.min(minutes/elapsed,1));
}
function sleepSection(days,rows){
 const sleep = rows.map(row=>row && Number.isFinite(row.sleep_minutes) ? {
  minutes: row.sleep_minutes,
  parts: [row.deep_minutes,row.core_minutes,row.rem_minutes,row.awake_minutes].map(finite),
  times: [row.sleep_start,row.sleep_end].map(time=>time && Number.isFinite(Date.parse(time)) ? clock.format(new Date(time)) : '—'),
  score: sleepScore(row.sleep_minutes,row.sleep_start,row.sleep_end)
 } : null);
 const index = sleep.findLastIndex(Boolean);
 const recent = sleep[index];
 const day = days[index];
 const nights = sleep.filter(Boolean);
 const max = Math.max(1,...nights.map(total));
 const average = nights.length ? duration(nights.reduce((sum,n)=>sum+n.minutes,0)/nights.length) : '—';
 const date = day ? `<time class="sleep-day" datetime="${day}">${day.replaceAll('-','/')} ${weekday.format(new Date(day+'T00:00:00Z'))}</time>` : '';
 const scoreTitle = '参考分由睡眠时长（8h 为满分，70 分）和睡眠时长占记录区间的比例（30 分）计算';
 const summary = recent
  ? `<div class="summary"><div class="sleep-total"><span class="sleep-duration">${duration(recent.minutes)}</span><span class="sleep-score" title="${scoreTitle}">参考分 ${recent.score??'—'}</span></div><div class="times">入睡 ${recent.times[0]}<br>醒来 ${recent.times[1]}</div></div>`
  : '<p class="times">暂无睡眠记录</p>';
 const legend = stages.map(([name,color],i)=>`<div><i class="dot" style="--stage:${color}"></i>${name}<span class="stage-duration">${duration(recent?.parts[i])}</span></div>`).join('');
 const history = sleep.map((night,i)=>`<div class="night">
  <time datetime="${days[i]}">${shortDate(days[i])}</time>
  ${night ? bar(night,100*total(night)/max)+`<span class="night-duration">${duration(night.minutes)}</span><span class="night-score">${night.score??'—'}</span>` : ''}
 </div>`).join('');
 return `<section class="sleep-section"><div class="section-title"><h2>睡眠管理</h2>${date}</div>
  <div class="sleep">${summary}${recent?bar(recent):''}<div class="legend">${legend}</div>
   <details><summary>近 7 天睡眠记录<span class="sleep-average">（平均 ${average}）</span></summary>
    ${nights.length?`<div class="night night-heading"><span title="${scoreTitle}">参考分</span></div>`:''}${history}
   </details>
  </div></section>`;
}
function draw(days,records,energy){
 const dateSlots = weekDateSlots(days);
 const byDay = new Map(records.map(row=>[row.day,row]));
 const rows = days.map(day=>byDay.get(day));
 dashboard.innerHTML=dailyEnergy(days,energy)+sleepSection(days,rows)+
 groups.map(([name,metrics],g)=>'<section><div class="section-title"><h2>'+name+'</h2></div><div class="dates metric-grid"><span>近 7 天</span><div class="slots">'+dateSlots+'</div><span class="right">最新</span></div>'+metrics.map(([label,unit,color,field,dec],i)=>metric([label,unit,color,rows.map(row=>finite(row?.[field])),dec],'values-'+g+'-'+i,dateSlots)).join('')+'</section>').join('');
}
dashboard.addEventListener('click',event=>{
 const button=event.target.closest('.metric');
 if(!button)return;
 const detail=document.getElementById(button.getAttribute('aria-controls'));
 detail.hidden=!detail.hidden;
 button.setAttribute('aria-expanded',String(!detail.hidden));
});
let refreshId=0;
let refreshedAt=0;
let refreshedDay;
async function loadEnergy(client,days,records){
 return Promise.all(energyFields.map(async ([,field])=>{
  const recent=records.findLast(row=>Number.isFinite(row[field]));
  if(recent)return recent;
  const {data}=await client.from('health_daily').select('day,'+field).lt('day',days[0])
   .not(field,'is',null).order('day',{ascending:false}).limit(1);
  return data?.[0];
 }));
}
async function start(){
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/+esm');
 const client=createClient(CONFIG.SUPABASE_URL,CONFIG.SUPABASE_PUBLISHABLE_KEY);
 const pairing=document.getElementById('healthPairing');
 const pairButton=document.getElementById('healthPair');
 const token=document.getElementById('healthToken');
 const pairStatus=document.getElementById('healthPairStatus');
 let accountId=null;
 pairButton.addEventListener('click',async()=>{
  const owner=accountId;
  if(!owner)return;
  pairButton.disabled=true;
  token.hidden=true;
  token.value='';
  pairStatus.textContent='正在生成…';
  try{
   const {data,error}=await client.rpc('pair_health_sync');
   if(accountId!==owner)return;
   if(error||!/^([0-9a-f]{64})$/.test(data??''))throw Error();
   token.value=data;
   token.hidden=false;
   pairStatus.textContent='请复制凭证到 iPhone 快捷指令。';
  }catch{
   if(accountId===owner)pairStatus.textContent='生成失败，请重试。';
  }finally{pairButton.disabled=false;}
 });
 async function refresh(session){
  const id=++refreshId;
  const nextAccount=session?.user?.id??null;
  if(nextAccount!==accountId){
   accountId=nextAccount;
   token.value='';
   token.hidden=true;
   pairStatus.textContent='';
  }
  pairing.hidden=!accountId;
  dashboard.replaceChildren();
  if(!session){
   status.replaceChildren('请先在 ');
   const link=document.createElement('a');
   link.href='./#studyAccount';
   link.textContent='GOAL 登录';
   status.append(link);
   return;
  }
  status.textContent='正在读取健康记录…';
  const days=recentDays();
  const [{data,error},{data:latest}]=await Promise.all([
   client.from('health_daily').select('*').gte('day',days[0]).lte('day',days[6]).order('day'),
   client.from('health_daily').select('updated_at').not('updated_at','is',null)
    .order('updated_at',{ascending:false}).limit(1)
  ]);
  if(id!==refreshId)return;
  if(error){status.textContent='健康记录读取失败，请刷新页面重试';return;}
  const energy=await loadEnergy(client,days,data);
  if(id!==refreshId)return;
  refreshedAt=Date.now();
  refreshedDay=days[6];
  const updated=new Date(latest?.[0]?.updated_at??NaN);
  if(Number.isFinite(updated.getTime())){
   const time=document.createElement('time');
   time.dateTime=updated.toISOString();
   time.textContent=updateClock.format(updated);
   status.replaceChildren('Apple 健康 · 最后更新时间 ',time);
  }else{
   status.textContent=data.length||energy.some(Boolean)?'Apple 健康 · 最后更新时间 —':'等候 iPhone 上传健康数据';
  }
  draw(days,data,energy);
 }
 client.auth.onAuthStateChange((event,session)=>{
  if(['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT'].includes(event))setTimeout(()=>refresh(session),0);
 });
 document.addEventListener('visibilitychange',async()=>{
  if(document.hidden||(Date.now()-refreshedAt<30000&&recentDays()[6]===refreshedDay))return;
  const {data}=await client.auth.getSession();
  await refresh(data.session);
 });
}
start().catch(()=>{status.textContent='健康记录连接失败，请刷新页面重试';});
