// Daily self-report and exploratory sleep association. No simulated rows.
const labels = ['很疲惫','无力','平静','精神','很精神'];
const tones = ['var(--error)','var(--health-chart-orange)','var(--muted)','var(--health-chart-sage)','var(--health-chart-c)'];
const mean = values => values.reduce((a,b)=>a+b,0)/values.length;
const dur = minutes => { const n=Math.round(minutes); return Math.floor(n/60)+'h'+String(n%60).padStart(2,'0')+'m'; };
const scoreText = score => labels[score-1] ?? '未记录';
const validScore = score => Number.isInteger(score)&&score>=1&&score<=5;
const validSleep = row => Number.isFinite(row?.sleep_minutes)&&row.sleep_minutes>0&&row.sleep_minutes<=1440;
const clock=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const shortDate=day=>day.slice(5).replace('-','/');
const sleepColumns='day,sleep_minutes,sleep_start,sleep_end,awake_minutes';
function features(record,period=null) {
  const duration = (record.total-450)/60;
  const wakeAngle = Math.PI*2*(record.wake-480)/1440;
  const row = [1,duration,duration*duration,(record.awake-20)/20,Math.sin(wakeAngle),Math.cos(wakeAngle)];
  if(period!==null) {
    const phase = 2*Math.PI*(record.total+record.awake)/period;
    row.push(Math.sin(phase),Math.cos(phase));
  }
  return row;
}
function coefficients(records,period=null) {
  const rows = records.map(record=>features(record,period));
  const dimension = rows[0].length;
  const matrix = Array.from({length:dimension},(_,i)=>
    Array.from({length:dimension+1},(_,j)=>j===dimension?
      rows.reduce((sum,row,k)=>sum+row[i]*records[k].score,0):
      rows.reduce((sum,row)=>sum+row[i]*row[j],0)+(i===j?0.0001:0)));
  for(let i=0;i<dimension;i++) {
    let pivot=i;
    for(let j=i+1;j<dimension;j++) if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i])) pivot=j;
    [matrix[i],matrix[pivot]]=[matrix[pivot],matrix[i]];
    const divisor=matrix[i][i];
    for(let j=i;j<=dimension;j++) matrix[i][j]/=divisor;
    for(let k=0;k<dimension;k++) {
      if(k===i) continue;
      const factor=matrix[k][i];
      for(let j=i;j<=dimension;j++) matrix[k][j]-=factor*matrix[i][j];
    }
  }
  return matrix.map(row=>row[dimension]);
}
function error(records,period,weights) {
  return mean(records.map(record=>{
    const prediction=features(record,period).reduce((sum,value,i)=>sum+value*weights[i],0);
    return (prediction-record.score)**2;
  }));
}
function bestPeriod(records) {
  let best={period:null,loss:Infinity};
  for(let period=80;period<=110;period++) {
    const weights=coefficients(records,period);
    const loss=error(records,period,weights);
    if(loss<best.loss) best={period,loss,weights};
  }
  return best;
}
// Exploratory prototype: choose the period on earlier nights, then evaluate on
// later, unseen nights. Thresholds are demonstration heuristics, not clinical cutoffs.
export function estimateCycle(records) {
  if(records.length<45) return {status:'few'};
  if(new Set(records.map(r=>r.score)).size<2) return {status:'unstable'};
  const span=Math.max(...records.map(r=>r.total))-Math.min(...records.map(r=>r.total));
  if(span<120) return {status:'coverage'};
  const split=Math.floor(records.length*2/3);
  const training=records.slice(0,split);
  const validation=records.slice(split);
  const candidate=bestPeriod(training);
  const baseline=error(validation,null,coefficients(training));
  const periodic=error(validation,candidate.period,candidate.weights);
  const improvement=baseline>0?(baseline-periodic)/baseline:0;
  const firstHalf=bestPeriod(records.slice(0,Math.floor(records.length/2))).period;
  const secondHalf=bestPeriod(records.slice(Math.floor(records.length/2))).period;
  if(!Number.isFinite(improvement) || improvement<.15 || Math.abs(firstHalf-secondHalf)>5 || Math.abs(candidate.period-firstHalf)>5)
    return {status:'unstable',improvement};
  return {status:'pattern',period:Math.round(candidate.period/5)*5,improvement};
}
export function pairedRecords(days,sleep,ratings){
  return days.flatMap(day=>{
    const row=sleep.get(day),score=ratings.get(day);
    if(!validSleep(row)||!validScore(score))return [];
    const start=Date.parse(row.sleep_start),end=Date.parse(row.sleep_end);
    const elapsed=(end-start)/60000;
    const wake=Number.isFinite(end)?clock.format(new Date(end)).split(':').map(Number):[];
    // Fit only when the full sleep interval, wake time and awake duration are usable.
    const awake=row.awake_minutes;
    const complete=Number.isFinite(elapsed)&&elapsed>0&&elapsed<=1440&&
      Number.isFinite(awake)&&awake>=0&&awake<=elapsed&&
      Math.abs(elapsed-row.sleep_minutes-awake)<=60&&wake.length===2&&wake.every(Number.isFinite);
    return [{date:day,total:row.sleep_minutes,score,awake,wake:complete?wake[0]*60+wake[1]:null,complete}];
  });
}
export function durationBins(records){
  // Show all observed duration bands, plus the common range from the preview.
  const starts=new Set(Array.from({length:8},(_,i)=>330+30*i));
  for(const r of records)starts.add(Math.floor(r.total/30)*30);
  return [...starts].sort((a,b)=>a-b).map(start=>{
    const observations=records.filter(r=>r.total>=start&&r.total<start+30);
    return {start,n:observations.length,avg:observations.length?mean(observations.map(r=>r.score)):null};
  });
}
function drawChart(records,bins){
  if(!records.length)return '<p class="sf-empty">还没有同时具备睡眠时长与感受的记录</p>';
  const low=Math.min(330,Math.floor(Math.min(...records.map(r=>r.total))/60)*60);
  const high=Math.max(570,Math.ceil((Math.max(...records.map(r=>r.total))+1)/60)*60);
  const x=v=>42+(v-low)/(high-low)*304;
  const y=v=>150-(v-1)*32;
  const out=[];
  for(let val=1;val<=5;val++){
    out.push('<line class="sf-grid" x1="42" y1="'+y(val)+'" x2="346" y2="'+y(val)+'"/>');
    out.push('<text class="sf-axis" x="36" y="'+(y(val)+3)+'" text-anchor="end">'+labels[val-1]+'</text>');
  }
  const step=Math.max(60,Math.ceil((high-low)/360)*60);
  for(let val=Math.ceil(low/step)*step;val<=high;val+=step){
    out.push('<line class="sf-grid" x1="'+x(val)+'" y1="22" x2="'+x(val)+'" y2="150"/>');
    out.push('<text class="sf-axis" x="'+x(val)+'" y="169" text-anchor="middle">'+(val/60)+'h</text>');
  }
  for(const r of records)out.push('<circle class="sf-dot" cx="'+x(r.total)+'" cy="'+y(r.score)+'" r="2.6"><title>'+r.date+' · '+dur(r.total)+' · '+scoreText(r.score)+'</title></circle>');
  for(const b of bins.filter(b=>b.n>=3))out.push('<circle class="sf-meandot" cx="'+x(b.start+15)+'" cy="'+y(b.avg)+'" r="4.1"><title>'+dur(b.start)+'–'+dur(b.start+30)+' · '+b.avg.toFixed(1)+' 分 · '+b.n+' 晚</title></circle>');
  return '<svg class="sf-chart" viewBox="0 0 360 185" role="img" aria-label="睡眠时长和起床感受散点图">'+out.join('')+'</svg><div class="sf-legend"><span><i></i>单晚评分</span><span><i></i>30分钟区间平均</span></div>';
}
const panel=(key,heading,summary,content,open)=>`<details class="sf-panel" data-sf-panel="${key}"${open?' open':''}>
 <summary><span>${heading}</span><span class="sf-summary">${summary}</span></summary><div class="sf-body">${content}</div></details>`;

export function createSleepFeedback(client,getToday){
  const root=document.createElement('div');
  root.className='sleep-feedback';
  let account=null,days=[],sleep=new Map(),ratings=new Map(),range=60;
  let active=0,readVersion=0,saving=false,loading=false,ratingsError=false,sleepError=false,message='';
  let openState={today:true,recent:false,analysis:false,chart:false,bins:false};
  function reset(){
    active++;readVersion++;account=null;days=[];sleep=new Map();ratings=new Map();
    saving=false;loading=false;ratingsError=false;sleepError=false;message='';range=60;
    openState={today:true,recent:false,analysis:false,chart:false,bins:false};
    root.replaceChildren();root.remove();
  }
  function render(){
    if(!account||!days.length)return;
    for(const el of root.querySelectorAll('[data-sf-panel]'))openState[el.dataset.sfPanel]=el.open;
    const today=days.at(-1),todayRating=ratings.get(today),night=sleep.get(today);
    const recent=days.slice(-7).map(day=>{
      const rating=ratings.get(day),record=sleep.get(day);
      return `<div><time datetime="${day}">${shortDate(day)}</time><span>${validSleep(record)?dur(record.sleep_minutes):'—'}</span><i style="--sf-tone:${validScore(rating)?tones[rating-1]:'var(--rule)'}"></i><span>${scoreText(rating)}</span></div>`;
    }).join('');
    const records=pairedRecords(days.slice(-range),sleep,ratings);
    const bins=durationBins(records),best=bins.filter(b=>b.n>=4).sort((a,b)=>b.avg-a.avg||b.n-a.n)[0];
    const full=records.filter(r=>r.complete);
    const fit=estimateCycle(full);
    const messages={
      few:`周期分析需要至少45晚完整配对记录（现有 ${full.length} 晚）。`,
      coverage:'睡眠时长变化范围不足，暂无法区分周期性影响。',
      unstable:'尚未发现稳定周期性规律，继续积累后再判断。',
      pattern:`加入周期项后，后段样本的预测平方误差下降约 ${Math.round(fit.improvement*100)}%。仅为探索性模型。`
    };
    const rows=bins.map(b=>`<tr${b===best?' class="sf-best"':''}><td>${dur(b.start)}–${dur(b.start+30)}</td><td><div class="sf-bin-score"><div class="sf-score-track"><i style="width:${b.avg===null?0:b.avg/5*100}%"></i></div><span>${b.avg===null?'—':b.avg.toFixed(1)}</span></div></td><td>${b.n?b.n+' 晚':'—'}</td></tr>`).join('');
    const todayBody=`<p class="sf-caption">${shortDate(today)} · ${validSleep(night)?'睡眠 '+dur(night.sleep_minutes):sleepError?'睡眠读取失败，仍可保存感受':'等待今日睡眠数据同步'} · 建议醒后约30分钟记录</p>
      <div class="sf-ratings" role="group" aria-label="今日起床感受">${[5,4,3,2,1].map(s=>`<button type="button" data-sf-score="${s}" style="--sf-tone:${tones[s-1]}" aria-pressed="${todayRating===s}"${saving||loading||ratingsError?' disabled':''}>${labels[s-1]}</button>`).join('')}</div>
      <p class="sf-caption sf-save" role="status">${saving?'保存中…':message|| (ratingsError?'感受读取失败，请重试':loading?'正在读取…':validScore(todayRating)?'已记录 '+scoreText(todayRating)+' · 可修改':'请选择一项')}${ratingsError||sleepError?' <button class="sf-retry" type="button" data-sf-retry>重试读取</button>':''}</p>`;
    const analysisBody=`<div class="sf-row"><span class="sf-caption">统计范围</span><div class="sf-ranges" role="group" aria-label="睡眠规律分析范围">${[7,30,60].map(n=>`<button type="button" data-sf-range="${n}" aria-pressed="${n===range}">${n}晚</button>`).join('')}</div></div>
      <div class="sf-row"><span class="sf-caption">有效感受配对</span><span>${records.length} / ${range} 晚</span></div>
      <div class="sf-progress"><i style="width:${records.length/range*100}%"></i></div>
      <div class="sf-results">
       <div><p class="sf-caption">感受较好的时长区间</p><p class="sf-value">${best?(best.start/60)+'–'+((best.start+30)/60)+'h':'继续积累'}</p><p class="sf-caption">${best?'平均 '+best.avg.toFixed(1)+' / 5 · '+best.n+' 晚':'每个时长区间至少4晚'}</p></div>
       <div><p class="sf-caption">可能的周期性间隔</p><p class="sf-value">${fit.status==='pattern'?'约 '+fit.period+' 分钟':'待验证'}</p><p class="sf-caption">${fit.status==='pattern'?'通过初步检验':'积累并复核记录'}</p></div>
      </div>
      <p class="sf-caption sf-fit">${messages[fit.status]}</p>
      ${panel('chart','睡眠时长与起床感受','每点代表一晚',drawChart(records,bins),openState.chart)}
      ${panel('bins','各时长区间平均感受','满分5',`<table class="sf-bin-table"><thead><tr><th>实际睡眠时长</th><th>平均感受</th><th>有效晚数</th></tr></thead><tbody>${rows}</tbody></table>`,openState.bins)}
      <p class="sf-caption sf-note">以日本时间醒来日期关联两个数据源。无睡眠或感受的日期不计入统计。相关性不能确定最佳生理睡眠时长或真实睡眠周期；不用于缩短睡眠或设定闹钟。</p>`;
    const analysisContent=loading?'<p class="sf-caption">正在读取睡眠及感受数据…</p>':ratingsError||sleepError?'<p class="sf-caption">数据未完全加载，暂不计算，请重试读取。</p><button class="sf-retry" type="button" data-sf-retry>重试读取</button>':analysisBody;
    root.innerHTML=panel('today','今天起床后的感受',validScore(todayRating)?scoreText(todayRating):'未记录',todayBody,openState.today)+
      panel('recent','近7晚感受','',loading?'<p class="sf-caption">正在读取…</p>':ratingsError||sleepError?'<p class="sf-caption">数据未完全加载，请重试读取。</p>':`<div class="sf-recent">${recent}</div>`,openState.recent)+
      panel('analysis','睡眠规律',loading?'读取中…':ratingsError||sleepError?'数据未完全加载':records.length+' 晚有效记录',analysisContent,openState.analysis);
  }
  async function load(){
    if(!account||!days.length||saving)return;
    const owner=account,id=active,version=++readVersion,first=days[0],last=days.at(-1);
    loading=true;ratingsError=false;sleepError=false;message='';render();
    const results=await Promise.allSettled([
      client.from('health_daily').select(sleepColumns).eq('user_id',owner).gte('day',first).lte('day',last).gt('sleep_minutes',0).order('day'),
      client.from('health_sleep_feedback').select('day,feeling').eq('user_id',owner).gte('day',first).lte('day',last).order('day')
    ]);
    if(id!==active||version!==readVersion||account!==owner)return;
    const [sleepResult,rateResult]=results.map(r=>r.status==='fulfilled'?r.value:{error:true});
    sleepError=Boolean(sleepResult.error);ratingsError=Boolean(rateResult.error);
    sleep=sleepError?new Map():new Map((sleepResult.data??[]).map(r=>[r.day,r]));
    ratings=ratingsError?new Map():new Map((rateResult.data??[]).filter(r=>validScore(r.feeling)).map(r=>[r.day,r.feeling]));
    loading=false;render();
  }
  async function save(value){
    if(saving||loading||ratingsError||!account||!validScore(value))return;
    const day=days.at(-1),owner=account,id=active;
    if(day!==getToday()){message='日期已更新，请刷新后记录';render();return;}
    if(ratings.get(day)===value)return;
    saving=true;message='';render();
    try{
      const {data,error}=await client.from('health_sleep_feedback').upsert({
        user_id:owner,day,feeling:value,updated_at:new Date().toISOString()
      },{onConflict:'user_id,day'}).select('day,feeling').single();
      if(id!==active||account!==owner)return;
      if(error||data?.day!==day||data.feeling!==value)throw Error('save not confirmed');
      ratings.set(day,value);
      message='已记录 '+scoreText(value)+' · 可修改';
    }catch{
      if(id===active&&account===owner)message='保存失败，未确认云端更新，请重试';
    }finally{
      if(id===active&&account===owner){
        saving=false;render();
        // Reload on a date rollover that happened during an in-flight save.
        if(days.at(-1)!==day)void load();
      }
    }
  }
  root.addEventListener('click',event=>{
    const rate=event.target.closest('[data-sf-score]');
    if(rate){void save(Number(rate.dataset.sfScore));return;}
    const period=event.target.closest('[data-sf-range]');
    if(period){const next=Number(period.dataset.sfRange);if([7,30,60].includes(next)&&next!==range){range=next;render();}return;}
    if(event.target.closest('[data-sf-retry]'))void load();
  });
  return {
    reset,
    attach(target,owner,nextDays){
      if(!target||!owner)return;
      if(owner!==account){reset();account=owner;}
      days=nextDays;target.append(root);
      if(!saving)void load();else render();
    }
  };
}
