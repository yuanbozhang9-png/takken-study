import {CONFIG} from './config.js';

const historyDays = 30;
const displayedDays = 7;
const minimumHeartMetrics = 2;
const heartMetrics = [
 ['静息心率','bpm','var(--health-chart-d)','resting_bpm'],
 ['睡眠心率','bpm','var(--health-chart-purple)','sleep_bpm'],
 ['全天平均心率','bpm','var(--health-chart-c)','average_bpm'],
 ['步行平均心率','bpm','var(--health-chart-orange)','walking_bpm'],
 ['心率变异性 HRV','ms','var(--health-chart-sage)','hrv_ms'],
 ['有氧恢复心率','bpm','var(--health-chart-purple)','recovery_bpm']
];
const columns = ['day','sleep_minutes',...heartMetrics.map(([, , , field]) => field)].join(',');
const measured = value => Number.isFinite(value) && value > 0;
const shortDate = day => day.slice(5).replace('-', '/');

function validDays(records) {
 return records.filter(row => measured(row.sleep_minutes) &&
  heartMetrics.filter(([, , , field]) => measured(row[field])).length >= minimumHeartMetrics
 ).slice(-displayedDays);
}

function spark(data,color){
 const present=data.filter(measured);
 const min=Math.min(...present), max=Math.max(...present);
 const point=(i,v)=>[i*30+15, max===min?15:25-20*(v-min)/(max-min)];
 const last=data.findLastIndex(measured);
 let path='';
 const dots=data.map((value,i)=>{
  if(!measured(value))return '';
  const [x,y]=point(i,value);
  path+=(path?'L':'M')+x+' '+y;
  return `<circle cx="${x}" cy="${y}" r="${i===last?2.8:1.35}" fill="${color}"/>`;
 }).join('');
 const guides=data.map((_,i)=>`<path d="M${i*30+15} 1v28" stroke="var(--rule)" stroke-width=".7" vector-effect="non-scaling-stroke"/>`).join('');
 return `<svg class="chart" viewBox="0 0 ${data.length*30} 30" preserveAspectRatio="none" aria-hidden="true">${guides}<path d="${path}" stroke="${color}" stroke-width="1.45" vector-effect="non-scaling-stroke" fill="none"/>${dots}</svg>`;
}

function showMetric([name,unit,color,field],rows,dateSlots){
 const data=rows.map(row=>row[field]);
 const present=data.filter(measured);
 if(!present.length)return '';
 const latestIndex=data.findLastIndex(measured);
 const day=rows[latestIndex].day;
 const latestDate=latestIndex===rows.length-1?'':`<time class="reading-day" datetime="${day}">${shortDate(day)}</time>`;
 const mean=present.reduce((sum,value)=>sum+value,0)/present.length;
 const id='values-'+field;
 return `<button class="metric metric-grid" aria-expanded="false" aria-controls="${id}">
  <span class="label">${name}</span>${spark(data,color)}
  <span class="latest"><strong>${data[latestIndex].toFixed(0)}</strong><span class="unit">${unit}</span>${latestDate}</span>
 </button><div class="values metric-grid" id="${id}" hidden>
  <span class="secondary metric-average">均值 ${Number(mean.toFixed(1))} ${unit} · ${present.length} 日</span>
  <div class="slots">${dateSlots}${data.map(value=>`<span>${measured(value)?value.toFixed(0):'—'}</span>`).join('')}</div>
 </div>`;
}

function weekDateSlots(days){
 return days.map((date,i)=>{
  const month=Number(date.slice(5,7));
  const day=Number(date.slice(8));
  const monthClass=i===0||date.slice(0,7)!==days[i-1].slice(0,7)?'date-month month-start':'date-month';
  return `<time datetime="${date}" aria-label="${month}月${day}日"><span class="${monthClass}">${month}<span class="date-divider">/</span></span>${day}</time>`;
 }).join('');
}
const status = document.getElementById('healthStatus');
const dashboard = document.getElementById('dashboard');
const dayFormat = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'});
const updateClock = new Intl.DateTimeFormat('ja-JP', {
 timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
function recentDays(count){
 const parts=Object.fromEntries(dayFormat.formatToParts(new Date()).map(({type,value})=>[type,value]));
 const today=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
 return Array.from({length:count},(_,i)=>new Date(today+(i-count+1)*86400000).toISOString().slice(0,10));
}
function draw(records){
 const rows=validDays(records);
 const dayCount=rows.length;
 if(!dayCount){
  dashboard.innerHTML='<section><div class="section-title"><h2>心脏健康</h2></div><p class="small health-empty">暂无符合条件的记录</p></section>';
  return;
 }
 const dates=weekDateSlots(rows.map(row=>row.day));
 dashboard.innerHTML=`<section class="heart-section" style="--heart-days:${dayCount}">
  <div class="section-title"><h2>心脏健康</h2><span class="secondary">最近 ${dayCount} 个有效日</span></div>
  <div class="dates metric-grid"><span>日期</span><div class="slots">${dates}</div><span class="right">最新</span></div>
  ${heartMetrics.map(metric=>showMetric(metric,rows,dates)).join('')}
 </section>`;
}
dashboard.addEventListener('click',event=>{
 const button=event.target.closest('.metric');
 if(!button)return;
 const detail=document.getElementById(button.getAttribute('aria-controls'));
 detail.hidden=!detail.hidden;
 button.setAttribute('aria-expanded',String(!detail.hidden));
});
async function start(){
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/+esm');
 const client=createClient(CONFIG.SUPABASE_URL,CONFIG.SUPABASE_PUBLISHABLE_KEY);
 const pairing=document.getElementById('healthPairing');
 const pairButton=document.getElementById('healthPair');
 const token=document.getElementById('healthToken');
 const pairStatus=document.getElementById('healthPairStatus');
 let accountId=null;
 let refreshId=0;
 let refreshedDay;
 let displayedUpdate=null;
 let checking=false;
 const latestUpdate=()=>client.from('health_daily').select('updated_at').not('updated_at','is',null)
  .order('updated_at',{ascending:false}).limit(1);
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
 async function refresh(session,checkedUpdate){
  const id=++refreshId;
  const nextAccount=session?.user?.id??null;
  const background=checkedUpdate!==undefined&&nextAccount===accountId;
  if(nextAccount!==accountId){
   accountId=nextAccount;
   refreshedDay=undefined;
   displayedUpdate=null;
   token.value='';
   token.hidden=true;
   pairStatus.textContent='';
  }
  pairing.hidden=!accountId;
  if(!background)dashboard.replaceChildren();
  if(!session){
   status.replaceChildren('请先在 ');
   const link=document.createElement('a');
   link.href='./#studyAccount';
   link.textContent='GOAL 登录';
   status.append(link);
   return;
  }
  if(!background)status.textContent='正在读取健康记录…';
  const days=recentDays(historyDays);
  const today=days.at(-1);
  const [{data,error},{data:latest}]=await Promise.all([
   client.from('health_daily').select(columns).gte('day',days[0]).lte('day',today).order('day'),
   checkedUpdate??latestUpdate()
  ]);
  if(id!==refreshId)return;
  if(error){
   if(!background)status.textContent='健康记录读取失败，请刷新页面重试';
   return;
  }
  refreshedDay=today;
  displayedUpdate=latest?.[0]?.updated_at??null;
  const updated=new Date(displayedUpdate??NaN);
  if(Number.isFinite(updated.getTime())){
   const time=document.createElement('time');
   time.dateTime=updated.toISOString();
   time.textContent=updateClock.format(updated);
   status.replaceChildren('Apple 健康 · 最后更新时间 ',time);
  }else{
   status.textContent=data.length?'Apple 健康 · 最后更新时间 —':'等候 iPhone 上传健康数据';
  }
  draw(data);
 }
 client.auth.onAuthStateChange((event,session)=>{
  if(['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT'].includes(event))setTimeout(()=>refresh(session),0);
 });
 async function checkForUpdates(){
  if(document.hidden||!accountId||checking)return;
  checking=true;
  const id=refreshId;
  try{
   const {data}=await client.auth.getSession();
   const session=data?.session;
   if(id!==refreshId||session?.user?.id!==accountId||document.hidden)return;
   const latest=await latestUpdate();
   if(id!==refreshId||latest.error||document.hidden)return;
   const timestamp=latest.data?.[0]?.updated_at??null;
   if(timestamp===displayedUpdate&&recentDays(1)[0]===refreshedDay)return;
   await refresh(session,latest);
  }catch{
   // The next visible check can retry a transient network failure.
  }finally{
   checking=false;
  }
 }
 document.addEventListener('visibilitychange',checkForUpdates);
 window.addEventListener('focus',checkForUpdates);
 setInterval(checkForUpdates,30000);
}
start().catch(()=>{status.textContent='健康记录连接失败，请刷新页面重试';});
