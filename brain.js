import {games, levels, quickPlan} from './brain-games.js?v=round-detail';
import {
  comparableSteps, formatPracticeDate, gameLabel, loadPractice, practiceDay, renderPractice, writePractice
} from './brain-records.js?v=round-detail';
import {describeRound} from './brain-report.js?v=round-detail';

const byId = id => document.getElementById(id);
const formatClock = seconds => [Math.floor(seconds / 60), seconds % 60]
  .map(part => String(part).padStart(2, '0')).join(':');

let run = null;
let timer;
let lastConfig;
let launchButton;
let personalRecords = [];
let resultView;
let historyRequest = 0;

const testToggle = byId('testMode');
const feelingOptions = [...document.querySelectorAll('input[name="brainFeeling"]')];
try {
  testToggle.checked = sessionStorage.getItem('takken-brain-test-mode') === 'on';
} catch {
  // The switch works on this page when session storage is unavailable.
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showScreen(id) {
  for (const screen of ['home', 'play', 'results']) byId(screen).hidden = screen !== id;
  updateReport();
  window.scrollTo(0, 0);
}

function updateReport() {
  const record = resultView?.record ?? personalRecords[0];
  byId('practiceReport').hidden = !record || !byId('play').hidden;
  if (byId('practiceReport').hidden) return;
  const name = record.mixed ? '组合热身' : gameLabel(record.steps[0].game, record.level);
  const label = record.test ? '临时测试' : resultView ? '本次练习' : formatPracticeDate(record.endedAt);
  byId('reportSource').textContent = label + ' · ' + name;
  const {state, task, sections} = describeRound(record, resultView?.feeling ?? record.feeling, personalRecords);
  byId('reportState').textContent = state;
  byId('reportTask').textContent = task;
  byId('reportDetails').hidden = !sections.length;
  const evidence = sections.map(({title, lines}) => {
    const item = element('div');
    const list = element('ul', undefined, 'session-meta');
    list.append(...lines.map(line => element('li', line)));
    item.append(element('h3', title), list);
    return item;
  });
  byId('reportEvidence').replaceChildren(...evidence);
}

async function refreshPractice() {
  const request = ++historyRequest;
  try {
    const records = await loadPractice();
    if (request !== historyRequest) return;
    personalRecords = records;
    byId('historyStorage').textContent = '保存在当前浏览器';
    renderPractice(personalRecords);
    updateReport();
  } catch {
    if (request === historyRequest) byId('historyStorage').textContent = '暂时无法读取记录';
  }
}

function setRecordStatus(text, retry = false) {
  byId('recordStatus').textContent = text;
  byId('retryRecord').hidden = !retry;
}

function savedStatus(record) {
  const day = practiceDay(record.endedAt);
  const count = personalRecords.filter(entry => practiceDay(entry.endedAt) === day).length;
  const activity = day === practiceDay(Date.now())
    ? (count === 1 ? '今日已点亮' : `今日已完成 ${count} 轮`)
    : '已记入练习记录';
  let status = `${activity} · 累计 ${personalRecords.length} 轮`;
  const [step] = record.steps;
  if (!record.mixed && step.game !== 'words' && step.answered) {
    const previous = comparableSteps(record, step, personalRecords.filter(item => item.endedAt <= record.endedAt)).find(item => item.answered);
    if (previous) {
      const difference = step.correct - previous.correct;
      if (difference > 0) status += ` · 比上次多答对 ${difference} 题`;
      else if (difference === 0) status += ' · 答对题数和上次相同';
    }
  }
  return status;
}

async function saveResult(view) {
  if (view.record.test || !view.record.completed) return;
  const revision = ++view.revision;
  const record = {...view.record, feeling: view.feeling};
  if (resultView === view) setRecordStatus('正在保存练习记录…');
  view.pending = view.pending.catch(() => {}).then(() => writePractice(record));
  try {
    await view.pending;
    if (revision !== view.revision) return;
    personalRecords = [record, ...personalRecords.filter(entry => entry.id !== record.id)]
      .sort((a, b) => b.endedAt - a.endedAt);
    renderPractice(personalRecords);
    await refreshPractice();
    if (resultView === view && revision === view.revision) setRecordStatus(savedStatus(record));
  } catch {
    if (resultView === view && revision === view.revision) setRecordStatus('浏览器未能保存这次更新。', true);
  }
}

function updateTestSwitch() {
  byId('testModeHint').textContent = testToggle.checked
    ? '已开启 · 测试成绩仅在本轮显示。'
    : '已关闭 · 正式练习完成后自动保存。';
}

function buildMenu() {
  for (const {game, seconds} of quickPlan) {
    const item = element('li');
    item.append(element('span', games[game].name), element('span', formatClock(seconds), 'plan-time'));
    byId('quickPlan').append(item);
  }
  for (const [id, game] of Object.entries(games)) {
    const item = element('li');
    const description = element('div');
    description.append(element('h3', game.name), element('p', game.description));
    const button = element('button', '开始', 'btn secondary');
    button.type = 'button';
    button.setAttribute('aria-label', `开始${game.name}`);
    button.addEventListener('click', () => {
      launchButton = button;
      startRun([{game: id, seconds: Number(byId('duration').value)}], Number(byId('level').value));
    });
    item.append(description, button);
    byId('gameList').append(item);

    const area = element('div');
    const source = element('a', '研究');
    source.href = `https://pubmed.ncbi.nlm.nih.gov/${game.paper}/`;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    source.setAttribute('aria-label', `${game.name}的脑成像研究`);
    const regions = element('dd', game.regions);
    regions.append(' ', source);
    area.append(element('dt', game.name), regions);
    byId('areaList').append(area);
  }
}

function startRun(plan, level) {
  clearInterval(timer);
  lastConfig = {plan, level};
  let total = 0;
  const steps = plan.map(({game, seconds}) => {
    total += seconds;
    return {
      game, seconds, version: games[game].version ?? 1, end: total,
      answered: 0, correct: 0, skipped: 0, words: 0, trials: [], topicResults: []
    };
  });
  resultView = null;
  run = {steps, level, total, index: -1, elapsed: 0, since: performance.now(), test: testToggle.checked};
  byId('exercise').hidden = false;
  byId('pauseNote').hidden = true;
  byId('pause').textContent = '暂停';
  byId('progress').max = total;
  showScreen('play');
  tick();
  focusAnswer();
  timer = setInterval(tick, 200);
}

function elapsed() {
  return run.elapsed + (run.since === null ? 0 : (performance.now() - run.since) / 1000);
}

function tick() {
  if (!run || run.since === null) return;
  const used = elapsed();
  if (used >= run.total) {
    finish(true);
    return;
  }
  const index = run.steps.findIndex(step => used < step.end);
  const step = run.steps[index];
  const mixed = run.steps.length > 1;
  if (index !== run.index) {
    const changingStage = run.index >= 0;
    if (changingStage) closeTimedStep(run.steps[run.index]);
    run.index = index;
    step.started = true;
    run.draw = games[step.game].questions(run.level);
    run.nextTopicAt = used + 30;
    byId('stageTitle').textContent = gameLabel(step.game, run.level);
    const mode = run.test ? '临时测试 · ' : '';
    byId('sessionMeta').textContent = mode + (mixed
      ? `组合热身 · 第 ${index + 1}/${run.steps.length} 项 · ${levels[run.level]}`
      : `自选练习 · ${levels[run.level]}`);
    feedback('');
    showQuestion();
    if (changingStage) byId('stageTitle').focus({preventScroll: true});
  } else if (step.game === 'words' && used >= run.nextTopicAt) {
    run.nextTopicAt += 30 * (1 + Math.floor((used - run.nextTopicAt) / 30));
    feedback('');
    showQuestion();
  }
  byId('clock').textContent = formatClock(Math.ceil(run.total - used));
  byId('progress').value = used;
  const subClock = byId('stageClock');
  subClock.hidden = !mixed && step.game !== 'words';
  if (mixed) subClock.textContent = `本项 ${formatClock(Math.ceil(step.end - used))}`;
  if (step.game === 'words') {
    subClock.textContent = `本主题 ${formatClock(Math.ceil(Math.min(step.end, run.nextTopicAt) - used))}`;
  }
}

// An input arriving at a timed transition belongs to the question originally on screen.
function activeStep(expected = run?.question) {
  if (!run || run.since === null) return null;
  tick();
  if (!run || run.question !== expected) return null;
  return run.steps[run.index];
}

function showQuestion() {
  const step = run.steps[run.index];
  const question = run.draw();
  run.question = question;
  run.questionStarted = elapsed();
  byId('cue').textContent = question.cue;
  const prompt = byId('prompt');
  prompt.textContent = question.prompt;
  prompt.className = question.ink ? `ink-${question.ink}` : '';
  prompt.lang = question.kind === 'words' ? 'ja' : 'zh-CN';
  byId('exercise').dataset.kind = question.kind;
  byId('numberForm').hidden = question.kind !== 'number';
  byId('remember').hidden = question.kind !== 'remember';
  byId('wordActions').hidden = question.kind !== 'words';
  byId('numberAnswer').value = '';
  const choices = byId('choices');
  choices.replaceChildren();
  choices.hidden = question.kind !== 'choice';
  for (const [index, label] of (question.options || []).entries()) {
    const button = element('button', label, 'btn secondary');
    button.type = 'button';
    const key = element('kbd', String(index + 1));
    key.setAttribute('aria-hidden', 'true');
    button.append(key);
    button.addEventListener('click', () => answer(label, question));
    choices.append(button);
  }
  byId('skip').hidden = question.kind === 'remember';
  byId('skip').textContent = question.kind === 'words' ? '换个主题' : '跳过此题';
  if (question.kind === 'words') {
    closeTopic(step, run.questionStarted);
    step.topicResults.push({topic: question.prompt, words: 0, since: run.questionStarted, ms: 0});
  }
  updateTally();
}

function closeTopic(step, time) {
  const topic = step.topicResults.at(-1);
  if (topic?.since !== undefined) {
    topic.ms = Math.max(0, Math.round((time - topic.since) * 1000));
    delete topic.since;
  }
}

function trackTrial(step, outcome, time, entered) {
  const question = run.question;
  const trial = {type: question.type, outcome, ms: Math.max(0, Math.round((time - run.questionStarted) * 1000))};
  if (question.kind === 'number' || question.ink) {
    trial.prompt = question.prompt;
    trial.entered = entered;
    trial.expected = question.answer;
  }
  if (question.rule) trial.rule = question.rule;
  step.trials.push(trial);
}

function closeTimedStep(step) {
  if (step.game === 'words') closeTopic(step, step.end);
  else if (run.question?.answer !== undefined) trackTrial(step, 'expired', step.end);
}

function focusAnswer() {
  const controls = {
    number: byId('numberAnswer'), choice: byId('choices').firstElementChild,
    remember: byId('remember'), words: byId('wordAdd')
  };
  controls[run.question.kind]?.focus({preventScroll: true});
}

function updateTally() {
  const step = run.steps[run.index];
  if (step.game === 'words') {
    const {words} = step.topicResults.at(-1);
    byId('wordUndo').disabled = words === 0;
    byId('tally').textContent = `本主题 ${words} 词 · 合计 ${step.words} 词`;
  } else {
    byId('tally').textContent = `已答 ${step.answered} 题 · 正确 ${step.correct} 题`;
  }
}

function feedback(message, tone = '') {
  byId('feedback').textContent = message;
  byId('feedback').dataset.tone = tone;
}

function answer(value, question = run?.question) {
  const step = activeStep(question);
  if (!step || question.answer === undefined) return;
  const correct = value === question.answer;
  step.answered++;
  if (correct) step.correct++;
  trackTrial(step, correct ? 'correct' : 'wrong', elapsed(), value);
  feedback(correct ? '上一题答对了。' : `上一题的答案是「${question.answer}」。`, correct ? 'ok' : 'error');
  showQuestion();
  focusAnswer();
}

function skip() {
  const step = activeStep();
  if (!step) return;
  const question = run.question;
  if (question.kind === 'words') {
    run.nextTopicAt = elapsed() + 30;
    feedback('');
  } else if (question.answer !== undefined) {
    step.skipped++;
    trackTrial(step, 'skipped', elapsed());
    feedback(`已跳过，上一题的答案是「${question.answer}」。`);
  } else {
    return;
  }
  showQuestion();
  focusAnswer();
}

function countWord(delta) {
  const step = activeStep();
  if (step?.game !== 'words') return;
  const topic = step.topicResults.at(-1);
  if (topic.words + delta < 0) return;
  topic.words += delta;
  step.words += delta;
  updateTally();
}

function pauseRun() {
  if (!run || run.since === null) return;
  tick();
  if (!run) return;
  run.elapsed = elapsed();
  run.since = null;
  clearInterval(timer);
  byId('exercise').hidden = true;
  byId('pauseNote').hidden = false;
  byId('pause').textContent = '继续';
}

function resumeRun() {
  if (!run || run.since !== null) return;
  run.since = performance.now();
  byId('exercise').hidden = false;
  byId('pauseNote').hidden = true;
  byId('pause').textContent = '暂停';
  tick();
  if (run) {
    focusAnswer();
    timer = setInterval(tick, 200);
  }
}

function finish(completed = false) {
  if (!run) return;
  clearInterval(timer);
  const used = Math.min(elapsed(), run.total);
  const solo = run.steps.length === 1;
  const words = run.steps[0].game === 'words';
  const step = run.steps[run.index];
  if (completed) closeTimedStep(step);
  else if (words) closeTopic(step, used);
  const record = {
    id: crypto.randomUUID(), endedAt: Date.now(), level: run.level,
    mixed: !solo, completed, test: run.test,
    steps: run.steps.map(({end, ...entry}) => entry)
  };
  byId('resultTitle').textContent = completed ? '训练完成' : '本次练习已结束';
  const mode = record.test ? '临时测试 · ' : '';
  byId('resultMeta').textContent = mode + `${solo ? gameLabel(run.steps[0].game, run.level) : '5 分钟组合热身'} · ${levels[run.level]}`;
  byId('resultTime').textContent = formatClock(Math.floor(used));
  byId('scoreLabel').textContent = words ? '口答词数（自行记录）' : '正确率';
  const answered = run.steps.reduce((sum, step) => sum + step.answered, 0);
  const correct = run.steps.reduce((sum, step) => sum + step.correct, 0);
  const accuracy = answered ? Math.round(100 * correct / answered) + '%' : '—';
  byId('score').textContent = words ? String(run.steps[0].words) : accuracy;
  const list = byId('resultList');
  list.replaceChildren();
  for (const step of run.steps) {
    const row = element('li');
    let detail = step.game === 'words' ? `练过 ${step.topicResults.length} 个主题`
      : `答对 ${step.correct} / ${step.answered} 题 · 跳过 ${step.skipped} 题`;
    if (!step.started) detail = '尚未开始';
    row.append(element('span', games[step.game].name), element('span', detail));
    list.append(row);
  }
  resultView = {record, feeling: undefined, revision: 0, pending: Promise.resolve()};
  byId('reportDetails').open = false;
  for (const option of feelingOptions) option.checked = false;
  run = null;
  showScreen('results');
  byId('resultTitle').focus({preventScroll: true});
  if (record.test) setRecordStatus('临时测试 · 成绩仅在本轮显示。');
  else if (!completed) setRecordStatus('提前结束 · 本轮未打卡。');
  else void saveResult(resultView);
}

testToggle.addEventListener('change', () => {
  updateTestSwitch();
  try {
    sessionStorage.setItem('takken-brain-test-mode', testToggle.checked ? 'on' : 'off');
  } catch {
    // Session storage is optional.
  }
});
for (const option of feelingOptions) {
  option.addEventListener('change', () => {
    if (!option.checked || !resultView) return;
    resultView.feeling = option.value;
    updateReport();
    void saveResult(resultView);
  });
}
byId('retryRecord').addEventListener('click', () => { if (resultView) void saveResult(resultView); });
byId('startMix').addEventListener('click', () => {
  launchButton = byId('startMix');
  startRun(quickPlan, 1);
});
byId('numberForm').addEventListener('submit', event => {
  event.preventDefault();
  if (run?.question.kind !== 'number' || run.since === null) return;
  const value = byId('numberAnswer').value.normalize('NFKC').trim();
  if (/^\d+$/.test(value)) answer(String(Number(value)));
  else feedback('请输入整数。');
});
byId('remember').addEventListener('click', () => {
  if (activeStep() && run.question.kind === 'remember') {
    showQuestion();
    focusAnswer();
  }
});
byId('skip').addEventListener('click', skip);
byId('wordAdd').addEventListener('click', () => countWord(1));
byId('wordUndo').addEventListener('click', () => countWord(-1));
byId('pause').addEventListener('click', () => run?.since === null ? resumeRun() : pauseRun());
byId('end').addEventListener('click', () => {
  tick();
  if (run) finish();
});
byId('again').addEventListener('click', () => startRun(lastConfig.plan, lastConfig.level));
byId('back').addEventListener('click', () => {
  resultView = null;
  showScreen('home');
  launchButton?.focus({preventScroll: true});
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRun();
  else void refreshPractice();
});
window.addEventListener('pagehide', pauseRun);
document.addEventListener('keydown', event => {
  if (event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!run || run.since === null || run.question.kind !== 'choice' || !/^[1-9]$/.test(event.key)) return;
  const option = run.question.options[Number(event.key) - 1];
  if (option !== undefined) {
    event.preventDefault();
    answer(option);
  }
});
buildMenu();
updateTestSwitch();
renderPractice(personalRecords);
void refreshPractice();
