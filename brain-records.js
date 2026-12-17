import {games, levels} from './brain-games.js?v=practice-records';

const STORE = 'completed-rounds';
const DAY_MS = 86_400_000;
const dateLabel = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
});
let database;

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('takken-brain-practice', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, {keyPath: 'id'});
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { database = undefined; throw error; });
  }
  return database;
}

export async function loadPractice() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.endedAt - a.endedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function writePractice(record) {
  if (record.test || !record.completed) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore(STORE).put(record);
  });
}

export function practiceDay(timestamp) {
  return Math.floor((timestamp + 9 * 3_600_000) / DAY_MS);
}

export function formatPracticeDate(timestamp) {
  return dateLabel.format(timestamp);
}

export function gameLabel(id, level) {
  return id === 'memory' ? `工作记忆 · ${level + 1}-back` : games[id].name;
}

function durationLabel(seconds) {
  const minutes = Math.floor(seconds / 60), rest = seconds % 60;
  return (minutes ? minutes + ' 分钟' : '') + (rest ? rest + ' 秒' : '');
}

function accuracy(step) {
  return step.answered ? Math.round(100 * step.correct / step.answered) + '%' : '—';
}

function score(step) {
  return step.game === 'words' ? `自记 ${step.words} 词` : `答对 ${step.correct}/${step.answered} 题`;
}

function median(values) {
  if (!values.length) return null;
  const ordered = values.slice().sort((a, b) => a - b);
  const center = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[center] : (ordered[center - 1] + ordered[center]) / 2;
}

function typicalTime(step) {
  return median(step.trials.filter(trial => trial.outcome === 'correct').map(trial => trial.ms));
}

function formatTime(ms) {
  return (ms / 1000).toFixed(1) + ' 秒';
}

export function comparableSteps(record, step, history) {
  return history.filter(entry => entry.id !== record.id && entry.level === record.level
    && entry.mixed === record.mixed)
    .flatMap(entry => entry.steps.filter(previous => previous.game === step.game
      && previous.seconds === step.seconds && (previous.version ?? 1) === (step.version ?? 1)));
}

function taskPerformance(step) {
  if (step.game === 'words') return '';
  if (step.answered < (step.game === 'math' ? 5 : 8)) return '';
  const keyTypes = {memory: ['相同', '不同'], stroop: ['颜色与字义冲突'], switching: ['切换规则']}[step.game] ?? [];
  for (const type of keyTypes) {
    const group = step.trials.filter(t => t.type === type && ['correct', 'wrong'].includes(t.outcome));
    if (group.length < 3) return '';
    if (group.filter(t => t.outcome === 'correct').length / group.length < 0.75) return 'variable';
  }
  return step.correct / (step.answered + step.skipped) >= 0.8 ? 'steady' : 'variable';
}

const stateDescriptions = {
  math: ['这轮多步计算答得较准。', '分步计算、核对数字一类的任务。'],
  memory: ['这轮短时信息跟得上，能记住并更新数字。', '短段记忆、复述或需要暂时记住少量信息的事。'],
  stroop: ['这轮大多能按目标作答，干扰题答得较准。', '筛选信息、围绕一个明确目标推进的事。'],
  switching: ['这轮能跟上规则变化，按提示切换判断。', '规则清楚、可以分步推进的事，比如整理、核对或简单规划。']
};

export function describeRound(record, feeling, history) {
  if (feeling === 'tired') return ['你自评有些困。', '先休息、放松，或做轻松熟悉的事。'];

  const measured = record.steps.filter(step => step.started && step.game !== 'words');
  const steady = measured.filter(step => taskPerformance(step) === 'steady');
  const leading = steady.find(step => step.game === 'switching') ?? steady[0];
  if (leading) {
    let [state, task] = stateDescriptions[leading.game];
    if (record.mixed && steady.some(step => step.game === 'stroop') && leading.game === 'switching') {
      state = '这轮规则切换和抗干扰表现较稳。';
    }
    const previous = record.test || !record.completed ? []
      : comparableSteps(record, leading, history).filter(step => step.answered >= 5).slice(0, 5);
    if (previous.length >= 3) {
      const previousTime = median(previous.map(typicalTime).filter(value => value !== null));
      const currentTime = typicalTime(leading);
      const previousAccuracy = median(previous.map(step => step.correct / step.answered));
      if (previousTime > 0 && currentTime !== null && currentTime > previousTime * 1.25
        && Math.abs(leading.correct / leading.answered - previousAccuracy) <= 0.1) {
        state += '正确率接近平时，作答节奏稍慢。';
      }
    }
    return [state, task];
  }

  const words = record.steps.find(step => step.game === 'words');
  if (words) {
    return [
      words.words ? `这轮日语口答自记 ${words.words} 词。` : '这轮暂时没有记录口答词数。',
      '如果刚才开口顺畅，可以接着做表达、复述或口头整理。'
    ];
  }
  const hasSample = measured.some(step => taskPerformance(step));
  return [
    hasSample ? '这轮作答有起伏，暂时看不出原因。' : '这轮有效答题较少，暂时难判断状态。',
    '可以先做熟悉、步骤短的事。'
  ];
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

export function renderPractice(records) {
  const today = practiceDay(Date.now());
  const weekday = new Date(today * DAY_MS).getUTCDay();
  const monday = today - (weekday + 6) % 7;
  const activeDays = new Set(records.map(record => practiceDay(record.endedAt)));
  let checked = 0;
  const cells = [...'一二三四五六日'].map((day, index) => {
    const current = monday + index;
    const done = activeDays.has(current);
    const text = '周' + day;
    if (done) checked++;
    const cell = element('li', day + (done ? ' ✓' : ''));
    cell.classList.toggle('done', done);
    cell.setAttribute('aria-label', text + (done ? '已练习' : '未练习'));
    if (current === today) cell.setAttribute('aria-current', 'date');
    return cell;
  });
  document.getElementById('practiceWeek').replaceChildren(...cells);
  document.getElementById('practiceTotal').textContent = `本周 ${checked} 天 · 累计 ${records.length} 轮`;

  const list = document.getElementById('practiceHistory');
  const openCards = new Set([...list.querySelectorAll('.practice-card[open]')].map(node => node.dataset.game));
  list.replaceChildren(...Object.entries(games).map(([id, game]) => {
    const entries = records.flatMap(record => record.steps.filter(step => step.game === id && step.started)
      .map(step => ({record, step})));
    const card = element('details', undefined, 'practice-card');
    card.dataset.game = id;
    card.open = openCards.has(id);
    const summary = element('summary');
    summary.append(element('span', game.name), element('span', entries.length
      ? `${entries.length} 次 · 最近${score(entries[0].step)}` : '暂无记录', 'session-meta'));
    card.append(summary);
    if (entries.length) {
      const {record, step} = entries[0];
      const peers = [step, ...comparableSteps(record, step, records)];
      if (id !== 'words') {
        const best = peers.reduce((a, b) => b.correct > a.correct ? b : a);
        card.append(element('p', `相同模式、难度和时长 · 最多答对 ${best.correct} 题 · ${peers.length} 次`, 'session-meta'));
      }
      const recent = element('ol', undefined, 'practice-entries');
      recent.append(...entries.slice(0, 10).map(renderEntry));
      card.append(recent);
    } else {
      card.append(element('p', '完成一轮后建立个人记录。', 'session-meta'));
    }
    return card;
  }));
}

function renderEntry({record, step}) {
  const row = element('li');
  const detail = element('details');
  const title = element('summary');
  const label = step.game === 'memory' ? `${record.level + 1}-back` : levels[record.level];
  title.append(
    element('span', `${formatPracticeDate(record.endedAt)} · ${label} · ${durationLabel(step.seconds)}`),
    element('span', score(step))
  );
  detail.append(title);
  const rating = {alert: '清醒', usual: '一般', tired: '困'}[record.feeling];
  detail.append(element('p', (record.mixed ? '组合热身' : '单项练习')
    + (rating ? ` · 自评${rating}` : ''), 'session-meta'));
  if (step.game === 'words') {
    for (const {topic, words, ms} of step.topicResults) {
      detail.append(element('p', `${topic} · ${words} 词 · ${formatTime(ms)}`, 'session-meta'));
    }
  } else {
    const time = typicalTime(step);
    const expired = step.trials.filter(trial => trial.outcome === 'expired').length;
    detail.append(element('p', `正确率 ${accuracy(step)} · 跳过 ${step.skipped} · 到时未答 ${expired}`
      + (time === null ? '' : ` · 答对题用时中位数 ${formatTime(time)}`), 'session-meta'));
    const types = new Set(step.trials.map(trial => trial.type));
    for (const type of types) {
      const trials = step.trials.filter(trial => trial.type === type);
      const answered = trials.filter(t => t.outcome === 'correct' || t.outcome === 'wrong');
      const correct = answered.filter(t => t.outcome === 'correct');
      const ms = median(answered.map(trial => trial.ms));
      detail.append(element('p', `${type} · 答对 ${correct.length}/${answered.length}`
        + (ms === null ? '' : ` · 用时中位数 ${formatTime(ms)}`), 'session-meta'));
    }
    if (step.game === 'math') {
      for (const trial of step.trials.filter(t => t.outcome === 'wrong')) {
        detail.append(element('p', `${trial.prompt} · 填了 ${trial.entered} · 答案 ${trial.expected} · ${formatTime(trial.ms)}`, 'session-meta'));
      }
    }
  }
  row.append(detail);
  return row;
}
