import {CONFIG} from './config.js';
import {createSleepFeedback} from './health-feedback.js?v=sleep-feedback-v1';
const stages=[['深度','var(--health-deep)'],['核心','var(--health-core)'],['REM','var(--health-rem)'],['清醒','var(--health-awake)']];
const activityMetrics=[
  ['活动消耗热量','kcal','var(--health-chart-c)','active_kcal'],
  ['站立时间','min','var(--health-chart-sage)','stand_minutes'],
  ['锻炼时间','min','var(--health-chart-orange)','exercise_minutes'],
  ['步行＋跑步距离','km','var(--health-chart-purple)','walking_running_km',1]
];
const heartMetrics=[
  ['静息心率','bpm','var(--health-chart-d)','resting_bpm'],
  ['睡眠心率','bpm','var(--health-chart-purple)','sleep_bpm'],
  ['全天平均心率','bpm','var(--health-chart-c)','average_bpm'],
  ['步行平均心率','bpm','var(--health-chart-orange)','walking_bpm'],
  ['心率变异性 HRV','ms','var(--health-chart-sage)','hrv_ms']
];
const energyFields=[['活动消耗','active_kcal'],['静息消耗','resting_kcal']];
const heartPeriod=7;
const activityPeriods=[30,7];
// Read the common case together. A sparse metric can reach further back
// independently, without loading every intervening day or changing any totals.
async function loadTrends(client,today){
 const fields=[...heartMetrics,...activityMetrics].map(([, , ,field])=>field);
 const batch=activityPeriods[0]*2;
 const {data,error}=await client.from('health_daily').select(['day',...fields].join(','))
  .lte('day',today).order('day',{ascending:false}).limit(batch);
 if(error)return {error};
 const series={};
 const errors=await Promise.all(fields.map(async field=>{
  const heart=heartMetrics.some(m=>m[3]===field);
  const count=heart?heartPeriod:activityPeriods[0];
  const valid=row=>Number.isFinite(row[field])&&(heart?row[field]>0:row[field]>=0);
  const rows=data.filter(valid).slice(0,count);
  if(rows.length<count&&data.length===batch){
   const query=client.from('health_daily').select('day,'+field).lt('day',data.at(-1).day);
   const older=await (heart?query.gt(field,0):query.gte(field,0))
    .order('day',{ascending:false}).limit(count-rows.length);
   if(older.error)return older.error;
   rows.push(...older.data.filter(valid));
  }
  series[field]=rows.reverse();
 }));
 return {series,error:errors.find(Boolean)};
}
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
 const x=i=>210*(i+.5)/data.length;
 const point=(i,v)=>[x(i), max===min?15:25-20*(v-min)/(max-min)];
 let path='';
 data.forEach((v,i)=>{if(v===null)return;path+=(path?'L':'M')+point(i,v).join(' ');});
 const last=data.findLastIndex(Number.isFinite);
 return '<svg class="chart" viewBox="0 0 210 30" preserveAspectRatio="none" aria-hidden="true">'+data.map((_,i)=>'<path d="M'+x(i)+' 1v28" stroke="var(--rule)" stroke-width=".7" vector-effect="non-scaling-stroke"/>').join('')+'<path d="'+path+'" stroke="'+color+'" stroke-width="1.45" vector-effect="non-scaling-stroke" fill="none"/>'+data.map((v,i)=>{if(v===null)return '';const [x,y]=point(i,v);return '<circle cx="'+x+'" cy="'+y+'" r="'+(i===last?2.8:1.35)+'" fill="'+color+'"/>';}).join('')+'</svg>';
}
const nums=(x,dec)=>Number.isFinite(x)?x.toFixed(dec):'';
function metric([name,unit,color,field,dec=0],id,rows){
 if(!rows.length)return `<div class="metric metric-grid"><span class="label">${name}</span><span class="secondary">暂无有效记录</span></div>`;
 const days=rows.map(row=>row.day);
 const data=rows.map(row=>row[field]);
 const day=days.at(-1);
 return `<button class="metric metric-grid" aria-expanded="false" aria-controls="${id}">
  <span class="label">${name}</span>${spark(data,color)}
  <span class="latest"><strong>${nums(data.at(-1),dec)}</strong><span class="unit">${unit}</span><time class="unit" datetime="${day}">${shortDate(day)}</time></span>
 </button><div class="values metric-grid" id="${id}" hidden style="--heart-days:${days.length}">
  <span class="secondary">有效日明细</span><div class="slots">${weekDateSlots(days)}${data.map(v=>'<span>'+nums(v,dec)+'</span>').join('')}</div><span class="secondary right">${unit}</span>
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
const shortDate=day=>day.slice(5).replace('-','/');
let activityPeriod=activityPeriods[0];
let renderActivity;
let distanceSyncState=null;
function activityChart(days,values,color,dec){
 if(!days.length)return '<div class="activity-plot"><p class="activity-empty">暂无有效记录</p></div>';
 const present=values.filter(Number.isFinite);
 const min=Math.min(...present), max=Math.max(...present);
 const x=index=>days.length===1?50:8+84*index/(days.length-1);
 const dateIndexes=[...new Set([0,Math.floor((days.length-1)/3),Math.floor(2*(days.length-1)/3),days.length-1])];
 const dates=dateIndexes.map(i=>`<time datetime="${days[i]}" style="--position:${x(i)}%">${shortDate(days[i])}</time>`).join('');
 const dateAxis=`<div class="activity-dates">${dates}</div>`;
 if(!present.length)return `<div class="activity-plot"><p class="activity-empty">暂无记录</p>${dateAxis}</div>`;

 const step=Math.max(dec ? 0.5 : 1,Math.ceil((max-min)/4));
 const low=Math.max(0,Math.floor(min/step)*step-(min===max?step:0));
 const high=Math.max(low+step,Math.ceil(max/step)*step+(min===max?step:0));
 const y=value=>95-90*(value-low)/(high-low);
 const ticks=[high,(high+low)/2,low];
 const last=values.findLastIndex(Number.isFinite);
 let path='';
 const points=values.map((value,i)=>{
  if(value===null)return '';
  path+=(path?' L ':'M ')+x(i)+' '+y(value);
  return `<i class="${i===last?'activity-point activity-latest-point':'activity-point'}" style="--x:${x(i)}%;--y:${y(value)}%"></i>`;
 }).join('');
 const guides=ticks.map(value=>`<path d="M0 ${y(value)}H100" stroke="var(--rule)" vector-effect="non-scaling-stroke"/>`).join('');
 return `<div class="activity-plot">
  <div class="activity-axis" aria-hidden="true">${ticks.map(value=>`<span style="--position:${y(value)}%">${Number(value.toFixed(2))}</span>`).join('')}</div>
  <div class="activity-graph" style="--activity-color:${color}" aria-hidden="true">
   <svg viewBox="0 0 100 100" preserveAspectRatio="none">${guides}<path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>
   ${points}
  </div>
  ${dateAxis}
 </div>`;
}
function activityTiles(series){
 return activityMetrics.map(([name,unit,color,field,dec=0])=>{
  const rows=series[field].slice(-activityPeriod);
  const periodDays=rows.map(row=>row.day);
  const values=rows.map(row=>row[field]);
  const latest=values.findLastIndex(Number.isFinite);
  const dateLabel=latest>=0?shortDate(periodDays[latest]):'—';
  const stamp=distanceSyncState;
  const source=stamp?.dates?.at(-1)===periodDays[latest]?(stamp?.selected==='phone'?' · 手机':stamp?.selected==='watch'?' · 手表':''):'';
  const notice=({failed:' · 更新失败',pending:' · 本次未收到',empty:' · 无新记录',partial:' · 部分更新',stored:' · 暂存',skipped:' · 跳过'})[stamp?.last_status]??'';
  const distanceStamp=field==='walking_running_km'?'<p class="distance-sync-note">数据 '+dateLabel+source+' · '+(stamp?.last_published_at?'上次写入 '+updateClock.format(new Date(stamp.last_published_at)):'尚未确认')+notice+'</p>':'';
  const date=latest>=0&&!distanceStamp?` <small><time datetime="${periodDays[latest]}">${dateLabel}</time></small>`:'';
  const heading=`<h3>${name}</h3><p class="activity-reading">${nums(values[latest],dec)||'—'} <small>${unit}</small>${date}</p>${distanceStamp}`;
  const detail=latest<0?'':`<details class="activity-values"><summary>每日数值</summary><dl>${values.map((value,i)=>
   `<div><dt><time datetime="${periodDays[i]}">${shortDate(periodDays[i])}</time></dt><dd>${nums(value,dec)||'—'}</dd></div>`).join('')}</dl></details>`;
  return `<div class="activity-tile">${heading}${activityChart(periodDays,values,color,dec)}${detail}</div>`;
 }).join('');
}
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
// V21 groups records on the calendar of the phone that started the run.
let dashboardOffset=540;
const weekday = new Intl.DateTimeFormat('zh-CN',{timeZone:'UTC',weekday:'short'});
function phoneClock(options={}){
 const fmt=new Intl.DateTimeFormat('ja-JP',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23',...options});
 return {format:d=>fmt.format(new Date(d.getTime()+dashboardOffset*60000))};
}
const clock=phoneClock(),updateClock=phoneClock({month:'numeric',day:'numeric'});
const finite = value => Number.isFinite(value) ? value : null;
function recentDays(count=7){
 const today=Math.floor((Date.now()+dashboardOffset*60000)/86400000)*86400000;
 return Array.from({length:count},(_,i)=>new Date(today+(i-count+1)*86400000).toISOString().slice(0,10));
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
  : '<p class="times">暂无有效睡眠记录</p>';
 const legend = stages.map(([name,color],i)=>`<div><i class="dot" style="--stage:${color}"></i>${name}<span class="stage-duration">${duration(recent?.parts[i])}</span></div>`).join('');
 const history = sleep.map((night,i)=>`<div class="night">
  <time datetime="${days[i]}">${shortDate(days[i])}</time>
  ${night ? bar(night,100*total(night)/max)+`<span class="night-duration">${duration(night.minutes)}</span><span class="night-score">${night.score??'—'}</span>` : ''}
 </div>`).join('');
 return `<section class="sleep-section"><div class="section-title"><h2>睡眠管理</h2>${date}</div>
  <div class="sleep">${summary}${recent?bar(recent):''}<div class="legend">${legend}</div>
   <details><summary>最近 ${nights.length} 个有效睡眠日<span class="sleep-average">（平均 ${average}）</span></summary>
    ${nights.length?`<div class="night night-heading"><span title="${scoreTitle}">参考分</span></div>`:''}${history}
   </details>
   <div id="sleepFeedback"></div>
  </div></section>`;
}
function draw(calendarDays,series,energy,sleepRecords){
 const heartDays=heartMetrics.map(m=>series[m[3]].map(row=>row.day));
 const days=heartDays[0];
 // A shared date axis is truthful only if every point in every row lines up.
 const aligned=heartDays.every(d=>d.length===days.length&&d.every((day,i)=>day===days[i]));
 const axis=aligned?`<span>有效日</span><div class="slots">${weekDateSlots(days)}</div>`:
  `<span>指标</span><span style="text-align:center">近 ${heartPeriod} 个有效日</span>`;
 const heartTrend=heartDays.some(d=>d.length)?`<div class="dates metric-grid">${axis}<span class="right">最新</span></div>
  ${heartMetrics.map((m,i)=>metric(m,'values-heart-'+i,series[m[3]])).join('')}`:
  '<p class="small heart-empty">暂无有效心脏记录</p>';
 dashboard.innerHTML=dailyEnergy(calendarDays,energy)+sleepSection(sleepRecords.map(row=>row.day),sleepRecords)+
 `<section class="activity-section"><div class="section-title"><h2>日常活动</h2>
  <div class="activity-periods" role="group" aria-label="日常活动趋势周期">${activityPeriods.map(period=>
   `<button type="button" data-activity-period="${period}" aria-pressed="${period===activityPeriod}" aria-controls="activityTiles">近 ${period} 个有效日</button>`).join('')}</div>
  </div><div class="activity-tiles" id="activityTiles">${activityTiles(series)}</div></section>`+
 `<section style="--heart-days:${Math.max(1,days.length)}"><div class="section-title"><h2>心脏健康</h2></div>${heartTrend}</section>`;
 renderActivity=()=>{document.getElementById('activityTiles').innerHTML=activityTiles(series);};
}
dashboard.addEventListener('click',event=>{
 const periodButton=event.target.closest('[data-activity-period]');
 if(periodButton){
  const period=Number(periodButton.dataset.activityPeriod);
  if(period===activityPeriod)return;
  activityPeriod=period;
  for(const option of dashboard.querySelectorAll('[data-activity-period]')){
   option.setAttribute('aria-pressed',String(option===periodButton));
  }
  renderActivity();
  return;
 }
 const button=event.target.closest('button.metric');
 if(!button)return;
 const detail=document.getElementById(button.getAttribute('aria-controls'));
 detail.hidden=!detail.hidden;
 button.setAttribute('aria-expanded',String(!detail.hidden));
});
async function loadEnergy(client,today){
 return Promise.all(energyFields.map(async ([,field])=>{
  const {data}=await client.from('health_daily').select('day,'+field).lte('day',today)
   .not(field,'is',null).order('day',{ascending:false}).limit(1);
  return data?.[0];
 }));
}
async function start(){
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/+esm');
 const client=createClient(CONFIG.SUPABASE_URL,CONFIG.SUPABASE_PUBLISHABLE_KEY);
 const feedback=createSleepFeedback(client,()=>recentDays(1)[0]);
 const pairing=document.getElementById('healthPairing');
 const pairButton=document.getElementById('healthPair');
 const token=document.getElementById('healthToken');
 const pairStatus=document.getElementById('healthPairStatus');
 let accountId=null;
 let refreshId=0;
 let refreshedDay;
 let displayedUpdate=null;
 let displayedSyncSignature=null;
 let checking=false;
 const latestUpdate=()=>client.from('health_daily').select('updated_at').not('updated_at','is',null)
  .order('updated_at',{ascending:false}).limit(1);
 const latestSync=async()=>{
  const latest=await client.from('health_v21_status').select('clicked_at,received_at,offset_min,updated_at,finished_at,results').limit(1);
  if(latest.error||latest.data?.length)return {...latest,v21:true};
  return client.from('health_v20_state').select('metric,last_attempt_at,last_saved_at,last_published_at,through_at,last_status,received_count,new_count,published_days,detail').order('metric');
 };
 const syncSignature=r=>JSON.stringify([!!r?.error,!!r?.v21,r?.data??[]]);
 const syncPanel=document.getElementById('healthSyncStatus');
 const syncLabels={sleep:'睡眠',active:'活动消耗热量',resting_energy:'静息消耗热量',stand:'站立时间',exercise:'锻炼时间',distance:'步行＋跑步距离',resting_heart:'静息心率',heart:'全天及睡眠心率',walking_heart:'步行平均心率',hrv:'心率变异性 HRV',vo2:'心肺适能',respiratory:'睡眠呼吸频率'};
 function renderV21(run,list,summary){
  const labels={saved:'已更新',partial:'部分更新',stored:'已暂存',skipped:'已跳过',empty:'无有效记录',failed:'未保存',pending:'未收到'};
  const keys=Object.keys(syncLabels),result=run.results??{};
  const received=keys.filter(k=>result[k]?.last_attempt_at).length;
  const runDay=new Date(Date.parse(run.clicked_at)+run.offset_min*60000).toISOString().slice(0,10);
  const written=r=>['saved','partial'].includes(r?.status)&&Array.isArray(r.dates)&&r.dates.length>0;
  const current=r=>written(r)&&r.dates.includes(runDay);
  const priorOnly=r=>written(r)&&!current(r);
  const updated=keys.filter(k=>current(result[k])).length;
  const yesterday=keys.filter(k=>priorOnly(result[k])).length;
  const failed=keys.filter(k=>result[k]?.status==='failed').length;
  const stamp=t=>updateClock.format(new Date(t));
  const seconds=ms=>(ms/1000).toFixed(1)+' 秒';
  function line(label,values,state=''){
   const item=document.createElement('div'),head=document.createElement('dt'),body=document.createElement('dd');
   head.textContent=label;
   item.dataset.state=state;
   for(const value of values.filter(Boolean)){
    const row=document.createElement('span');
    row.textContent=value;body.append(row);
   }
   item.append(head,body);list.append(item);
  }
  const elapsed=Date.parse(run.finished_at)-Date.parse(run.clicked_at);
  const local=keys.reduce((total,k)=>total+(result[k]?.read_ms??0)+(result[k]?.pack_ms??0),0);
  const stage=run.finished_at?shortDate(runDay)+' 已写入 '+updated+'/12':'已收到 '+received+'/12，尚未结束';
  summary.textContent='V21 同步状态 · '+stage+(failed?' · '+failed+' 项失败':'');
  const z=Math.abs(run.offset_min);
  const zone='UTC'+(run.offset_min<0?'−':'+')+Math.floor(z/60)+':'+String(z%60).padStart(2,'0');
  line('本次同步',[stamp(run.clicked_at)+' 开始 · '+zone,(run.finished_at?'服务器已生成报告':'未收到结束报告')+(received<12?' · '+(12-received)+' 项未收到':'')]);
  if(yesterday)line('仅更新前一天',[keys.filter(k=>priorOnly(result[k])).map(k=>syncLabels[k]).join('、')]);
  if(received)line('用时',[elapsed>=local?'从点击到确认约 '+seconds(elapsed):'最近回执 '+stamp(run.updated_at),'已收项目采集和整理 '+seconds(local)]);
  const priority=k=>({failed:0,partial:1,pending:2,stored:3,empty:4,skipped:5,saved:6})[result[k]?.status??'pending'];
  for(const key of keys.sort((a,b)=>priority(a)-priority(b))){
   const label=syncLabels[key];
   const r=result[key]??{},state=r.status??'pending';
   const dates=Array.isArray(r.dates)?r.dates.map(shortDate).join('、'):'';
   const origin=r.selected==='phone'?'采用手机':r.selected==='watch'?'采用手表':'';
   const caption=priorOnly(r)?'仅更新前一天':labels[state]??'待核实';
   const progress=[[caption,dates,origin].filter(Boolean).join(' · ')];
   if(state!=='saved'&&r.detail)progress.push(r.detail);
   if(key==='heart'&&r.average_dates?.length)progress.push('全天平均 '+r.average_dates.map(shortDate).join('、'));
   if(key==='heart'&&r.sleep_dates?.length)progress.push('匹配睡眠 '+r.sleep_dates.map(shortDate).join('、'));
   if(key==='distance'&&r.scaled)progress.push(r.scaled+' 条按数值所附单位换算');
   if(Number.isFinite(r.read_ms)){
    const unit=['active','stand','exercise','resting_energy'].includes(key)?' 条日汇总':' 条';
    progress.push('读 '+r.received+unit+' '+seconds(r.read_ms)+' · 整理 '+seconds(r.pack_ms));
   }
   if(Number.isFinite(r.window_hours))progress.push('查询近 '+r.window_hours+' 小时'+(Number.isFinite(r.new_count)?' · 新增 '+r.new_count+' 条':''));
   if(state!=='saved'&&r.last_published_at)progress.push('上次写入 '+stamp(r.last_published_at));
   line(label,progress,state);
  }
  const d=result.distance??{};
  distanceSyncState={...d,last_status:d.status??'pending'};
 }
 function renderSyncState(result){
  if(!syncPanel)return;
  syncPanel.hidden=false;
  const list=document.getElementById('healthSyncItems'),summary=document.getElementById('healthSyncSummary');
  list.replaceChildren();
  distanceSyncState=null;
  if(result?.error){summary.textContent='同步状态暂时读取失败';return;}
  if(result?.v21){renderV21(result.data[0],list,summary);return;}
  const map=new Map((result?.data??[]).map(r=>[r.metric,r]));
  distanceSyncState=map.get('distance')??null;
  const states=[...map.values()].filter(r=>r.last_attempt_at);
  const count=states.filter(x=>x.last_status==='saved').length;
  summary.textContent='V21 尚未收到同步'+(states.length?' · 旧版已确认 '+count+'/12':'');
  for(const [key,label] of Object.entries(syncLabels)){
   const r=map.get(key),item=document.createElement('div'),head=document.createElement('dt'),body=document.createElement('dd');head.textContent=label;
   const state=r?.last_status??'pending';const caption=({saved:'已更新',stored_not_published:'原始数据已保存，图表未更新',no_samples:'未读到新数据',failed:'本次未更新',pending:'尚未同步'})[state]??state;
   const last=r?.last_published_at?updateClock.format(new Date(r.last_published_at)):'尚未确认';
   body.textContent=caption+' · 最后入图 '+last+(r?.last_attempt_at?' · 读取 '+r.received_count+' 条':'')+(r?.detail?' · '+r.detail:'');
   item.append(head,body);list.append(item);
  }
 }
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
 async function refresh(session,checkedUpdate,checkedSync){
  const id=++refreshId;
  const nextAccount=session?.user?.id??null;
  const background=checkedUpdate!==undefined&&nextAccount===accountId;
  if(nextAccount!==accountId){
   feedback.reset();
   accountId=nextAccount;
   refreshedDay=undefined;
   displayedUpdate=null;
   displayedSyncSignature=null;
   distanceSyncState=null;
   dashboardOffset=540;
   document.getElementById('healthSyncItems')?.replaceChildren();
   document.getElementById('healthSyncSummary').textContent='同步状态';
   token.value='';
   token.hidden=true;
   pairStatus.textContent='';
  }
  pairing.hidden=!accountId;
  if(syncPanel)syncPanel.hidden=!accountId;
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
  const syncResult=checkedSync??await latestSync();
  if(id!==refreshId)return;
  const z=syncResult.v21?syncResult.data?.[0]?.offset_min:540;
  if(Number.isInteger(z)&&Math.abs(z)<=840)dashboardOffset=z;
  renderSyncState(syncResult);
  const days=recentDays(2);
  const today=days.at(-1);
  const [{series,error},{data:latest},{data:sleepData,error:sleepError},energy]=await Promise.all([
   loadTrends(client,today),
   checkedUpdate??latestUpdate(),
   client.from('health_daily').select('day,sleep_minutes,sleep_start,sleep_end,deep_minutes,core_minutes,rem_minutes,awake_minutes')
    .gt('sleep_minutes',0).lte('day',today).order('day',{ascending:false}).limit(7),
   loadEnergy(client,today)
  ]);
  if(id!==refreshId)return;
  if(error||sleepError){
   if(!background)status.textContent='健康记录读取失败，请刷新页面重试';
   return;
  }
  const sleepRecords=[...sleepData].reverse();
  refreshedDay=today;
  displayedUpdate=latest?.[0]?.updated_at??null;
  displayedSyncSignature=syncSignature(syncResult);
  const updated=new Date(displayedUpdate??NaN);
  if(Number.isFinite(updated.getTime())){
   const time=document.createElement('time');
   time.dateTime=updated.toISOString();
   time.textContent=updateClock.format(updated);
   status.replaceChildren('Apple 健康 · 最后更新时间 ',time);
  }else{
   status.textContent=(Object.values(series).some(rows=>rows.length)||sleepRecords.length)?'Apple 健康 · 最后更新时间 —':'等候 iPhone 上传健康数据';
  }
  draw(days,series,energy,sleepRecords);
  feedback.attach(document.getElementById('sleepFeedback'),accountId,recentDays(60));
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
   const [latest,syncResult]=await Promise.all([latestUpdate(),latestSync()]);
   if(id!==refreshId||latest.error||document.hidden)return;
   const timestamp=latest.data?.[0]?.updated_at??null;
   if(timestamp===displayedUpdate&&recentDays(1)[0]===refreshedDay&&syncSignature(syncResult)===displayedSyncSignature&&!syncResult.error)return;
   await refresh(session,latest,syncResult);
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
