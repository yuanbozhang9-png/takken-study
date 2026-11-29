const dates=['11/23','11/24','11/25','11/26','11/27','11/28','11/29'];
const sleep=[
 {parts:[36,249,93,17],times:['00:48','07:23']},
 {parts:[41,280,102,20],times:['00:36','07:59']},
 {parts:[31,227,82,16],times:['01:23','07:19']},
 {parts:[43,286,99,24],times:['00:25','07:57']},
 null,
 {parts:[42,255,97,19],times:['00:53','07:46']},
 {parts:[45,252,113,20],times:['00:45','07:55']}
];
const stages=[['深度','var(--health-deep)'],['核心','var(--health-core)'],['REM','var(--health-rem)'],['清醒','var(--health-awake)']];
const groups=[
 ['日常活动',[
  ['活动消耗热量','kcal','var(--health-chart-c)',[330,410,300,490,360,425,388]],
  ['静息消耗热量','kcal','var(--health-chart-d)',[1371,1422,1330,1480,1428,1372,1440]],
  ['站立时间','min','var(--health-chart-sage)',[113,125,99,149,120,130,126]],
  ['锻炼时间','min','var(--health-chart-orange)',[19,39,10,54,25,35,29]],
  ['步行距离','km','var(--health-chart-purple)',[3.4,5.1,2.9,6.2,4.1,5.0,4.8],1]
 ]],
 ['心脏健康',[
  ['静息心率','bpm','var(--health-chart-d)',[66,64,70,59,62,67,62]],
  ['睡眠心率','bpm','var(--health-chart-purple)',[59,57,61,53,51,57,55]],
  ['全天平均心率','bpm','var(--health-chart-c)',[81,74,90,70,77,85,77]],
  ['步行平均心率','bpm','var(--health-chart-orange)',[104,100,102,95,100,96,98]],
  ['心率变异性 HRV','ms','var(--health-chart-sage)',[32,43,37,49,null,54,46]]
 ]],
 ['身体机能',[
  ['心肺适能 VO₂ max','mL/kg/min','var(--health-chart-c)',[41.2,null,null,41.9,null,null,42.6],1],
  ['有氧恢复心率','bpm','var(--health-chart-purple)',[23,null,24,null,null,null,28]],
  ['夜间呼吸频率','次/min','var(--health-chart-orange)',[15.4,14.5,15.8,15.0,null,15.6,15.2],1]
 ]]
];
const duration=n=>n>=60?Math.floor(n/60)+' 小时 '+n%60+' 分':n+' 分';
const asleep=night=>night.parts.slice(0,3).reduce((a,b)=>a+b,0);
const total=night=>night.parts.reduce((a,b)=>a+b,0);
const bar=(night,width=100)=>'<div class="bar" style="width:'+width+'%" role="img" aria-label="'+night.parts.map((v,i)=>stages[i][0]+' '+duration(v)).join('，')+'">'+night.parts.map((v,i)=>'<span style="--minutes:'+v+';--stage:'+stages[i][1]+'"></span>').join('')+'</div>';
const recent=sleep.at(-1);
const nights=sleep.filter(Boolean);
const maxNight=Math.max(...nights.map(total));
const sleepCard='<section><div class="section-title"><h2>睡眠管理</h2><span class="secondary">'+dates.at(-1)+'</span></div><div class="sleep"><div class="summary"><strong>'+duration(asleep(recent))+'</strong><div class="times">入睡 '+recent.times[0]+'<br>醒来 '+recent.times[1]+'</div></div>'+bar(recent)+'<div class="legend">'+stages.map(([name,color],i)=>'<div><i class="dot" style="--stage:'+color+'"></i>'+name+'<b>'+duration(recent.parts[i])+'</b></div>').join('')+'</div><details><summary>近 7 天睡眠记录</summary><p class="secondary">平均睡眠 '+duration(Math.round(nights.reduce((a,n)=>a+asleep(n),0)/nights.length))+'</p>'+sleep.map((night,i)=>'<div class="night"><span>'+dates[i]+'</span>'+(night?bar(night,100*total(night)/maxNight)+'<strong>'+Math.floor(asleep(night)/60)+'h '+asleep(night)%60+'m</strong>':'<span></span><span></span>')+'</div>').join('')+'</details></div></section>';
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
function metric([name,unit,color,data,dec=0],id){
 const latest=data.findLast(Number.isFinite);
 return '<button class="metric metric-grid" aria-expanded="false" aria-controls="'+id+'"><span class="label">'+name+'</span>'+spark(data,color)+'<span class="latest"><strong>'+nums(latest,dec)+'</strong><span class="unit">'+unit+'</span></span></button><div class="values metric-grid" id="'+id+'" hidden><span class="secondary">7 天明细</span><div class="slots">'+dates.map(d=>'<small>'+d.split('/')[1]+'</small>').join('')+data.map(v=>'<span>'+nums(v,dec)+'</span>').join('')+'</div><span class="secondary right">'+unit+'</span></div>';
}
document.getElementById('dashboard').innerHTML=sleepCard+groups.map(([name,rows],g)=>'<section><div class="section-title"><h2>'+name+'</h2></div><div class="dates metric-grid"><span>11 月</span><div class="slots">'+dates.map(d=>'<span>'+d.split('/')[1]+'</span>').join('')+'</div><span class="right">最新</span></div>'+rows.map((r,i)=>metric(r,'values-'+g+'-'+i)).join('')+'</section>').join('');
document.querySelectorAll('.metric').forEach(button=>button.addEventListener('click',()=>{const detail=document.getElementById(button.getAttribute('aria-controls')); detail.hidden=!detail.hidden;button.setAttribute('aria-expanded',String(!detail.hidden));}));
