import {games, levels} from './brain-games.js?v=round-detail';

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

export function median(values) {
  if (!values.length) return null;
  const ordered = values.slice().sort((a, b) => a - b);
  const center = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[center] : (ordered[center - 1] + ordered[center]) / 2;
}

export function trialStats(trials) {
  const answered = trials.filter(trial => trial.outcome === 'correct' || trial.outcome === 'wrong');
  const correct = answered.filter(trial => trial.outcome === 'correct');
  return {
    answered: answered.length,
    correct: correct.length,
    ms: median(correct.map(trial => trial.ms).filter(Number.isFinite))
  };
}

export function groupTrials(trials, key) {
  const groups = new Map();
  for (const trial of trials) {
    const label = trial[key];
    if (!label) continue;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(trial);
  }
  return groups;
}

export function formatTime(ms) {
  return (ms / 1000).toFixed(1) + ' 秒';
}

export function comparableSteps(record, step, history) {
  return history.filter(entry => entry.id !== record.id && !entry.test && entry.completed
    && entry.endedAt <= record.endedAt && entry.level === record.level
    && entry.mixed === record.mixed)
    .flatMap(entry => entry.steps.filter(previous => previous.started && previous.game === step.game
      && previous.seconds === step.seconds && (previous.version ?? 1) === (step.version ?? 1)));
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
        card.append(element('p', `相同玩法、模式、难度和时长 · 最多答对 ${best.correct} 题 · ${peers.length} 次`, 'session-meta'));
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
  const version = (step.version ?? 1) < (games[step.game].version ?? 1) ? ' · 旧版玩法' : '';
  detail.append(element('p', (record.mixed ? '组合热身' : '单项练习')
    + version + (rating ? ` · 自评${rating}` : ''), 'session-meta'));
  if (step.game === 'words') {
    for (const {topic, words, ms} of step.topicResults) {
      detail.append(element('p', `${topic} · ${words} 词 · ${formatTime(ms)}`, 'session-meta'));
    }
  } else {
    const time = trialStats(step.trials).ms;
    const expired = step.trials.filter(trial => trial.outcome === 'expired').length;
    detail.append(element('p', `正确率 ${accuracy(step)} · 跳过 ${step.skipped} · 到时未答 ${expired}`
      + (time === null ? '' : ` · 答对题用时中位数 ${formatTime(time)}`), 'session-meta'));
    for (const [type, trials] of groupTrials(step.trials, 'type')) {
      const {answered, correct, ms} = trialStats(trials);
      detail.append(element('p', `${type} · 答对 ${correct}/${answered}`
        + (ms === null ? '' : ` · 答对题用时中位数 ${formatTime(ms)}`), 'session-meta'));
    }
    if (step.game === 'switching') {
      for (const [rule, trials] of groupTrials(step.trials, 'rule')) {
        const {answered, correct} = trialStats(trials);
        detail.append(element('p', `${rule} · 答对 ${correct}/${answered}`, 'session-meta'));
      }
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
