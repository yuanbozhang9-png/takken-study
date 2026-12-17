import {comparableSteps, formatTime, gameLabel, groupTrials, median, trialStats} from './brain-records.js?v=round-detail';

const BASELINE_ROUNDS = 5;
const MIN_ANSWERS = 5;
const MIN_PER_GROUP = 3;
const FEELINGS = {alert: '清醒', usual: '一般', tired: '困'};

function resultText({correct, answered}) {
  return answered ? `${correct}/${answered}` : '暂无作答';
}

function statsLine(label, stats) {
  const {answered, correct, ms} = stats;
  const result = answered ? `答对 ${correct}/${answered}` : '暂无作答';
  return `${label} · ${result}` + (ms === null ? '' : ` · 答对题用时中位数 ${formatTime(ms)}`);
}

function baseline(record, step, history) {
  if (record.test || !record.completed) return {};
  const previous = comparableSteps(record, step, history).filter(entry => entry.answered >= MIN_ANSWERS)
    .slice(0, BASELINE_ROUNDS);
  if (previous.length < BASELINE_ROUNDS) {
    return {line: `同玩法、模式、难度和时长的基线积累中（此前 ${previous.length}/${BASELINE_ROUNDS} 轮）`};
  }
  const rates = previous.map(item => item.correct / item.answered);
  const speeds = previous.map(item => trialStats(item.trials))
    .filter(item => item.correct >= MIN_PER_GROUP && item.ms !== null).map(item => item.ms);
  const typicalRate = median(rates);
  const typicalSpeed = speeds.length === BASELINE_ROUNDS ? median(speeds) : null;
  const line = `近 ${BASELINE_ROUNDS} 次同设置 · 正确率中位数 ${Math.round(typicalRate * 100)}%`
    + (typicalSpeed === null ? '' : ` · 答对题用时中位数 ${formatTime(typicalSpeed)}`);
  if (step.answered < MIN_ANSWERS) return {line};

  const rate = step.correct / step.answered;
  const speed = trialStats(step.trials);
  let note = '';
  if (rate < Math.min(...rates) && typicalRate - rate >= 0.1) {
    note = '这次正确率低于近期同设置的记录。';
  } else if (rate > Math.max(...rates) && rate - typicalRate >= 0.1) {
    note = '这次正确率高于近期同设置的记录。';
  } else if (typicalSpeed > 0 && speed.correct >= MIN_PER_GROUP && speed.ms !== null
    && Math.abs(rate - typicalRate) <= 0.1) {
    if (speed.ms > Math.max(...speeds) && speed.ms - typicalSpeed >= Math.max(100, typicalSpeed * 0.2)) {
      note = '这次正确率接近近期水平，作答用时更长。';
    } else if (speed.ms < Math.min(...speeds) && typicalSpeed - speed.ms >= Math.max(100, typicalSpeed * 0.2)) {
      note = '这次正确率接近近期水平，作答用时更短。';
    }
  }
  return {line, note};
}

function checkStroop(step, lines) {
  const conflict = step.trials.filter(trial => trial.type === '颜色与字义冲突');
  const congruent = step.trials.filter(trial => trial.type === '颜色与字义一致');
  const a = trialStats(conflict);
  const b = trialStats(congruent);
  lines.push(statsLine('冲突题', a), statsLine('一致题', b));
  const mistakes = conflict.filter(trial => trial.outcome === 'wrong' && trial.entered !== undefined);
  if (mistakes.length) {
    const wordErrors = mistakes.filter(trial => trial.entered === trial.prompt);
    if (wordErrors.length) lines.push(`冲突题有 ${wordErrors.length} 次选了汉字字义。`);
    const pairs = groupTrials(mistakes.map(trial => ({
      ...trial, pair: `实际是${trial.expected}，选成${trial.entered}`
    })), 'pair');
    const repeated = [...pairs].sort(([, a], [, b]) => b.length - a.length)[0];
    if (repeated[1].length >= 2) lines.push(`${repeated[0]} · ${repeated[1].length} 次`);
  }
  const timeGap = a.correct >= MIN_PER_GROUP && b.correct >= MIN_PER_GROUP && a.ms !== null && b.ms !== null
    ? a.ms - b.ms : 0;
  const accuracyGap = a.answered >= MIN_PER_GROUP && b.answered >= MIN_PER_GROUP
    ? b.correct / b.answered - a.correct / a.answered : 0;
  return {
    headline: a.answered ? `颜色冲突题 ${resultText(a)}` + (timeGap >= 150
      ? `，比一致题多用约 ${formatTime(timeGap)}` : accuracyGap >= 0.1 ? '，比一致题更容易答错' : '')
      : `颜色题 ${resultText(step)}`,
    slower: timeGap >= 150,
    moreErrors: accuracyGap >= 0.1
  };
}

function checkSwitching(step, lines) {
  const byType = groupTrials(step.trials, 'type');
  for (const name of ['切换规则', '沿用规则']) {
    lines.push(statsLine(name, trialStats(byType.get(name) ?? [])));
  }

  const timeDifferences = [];
  const accuracyDifferences = [];
  for (const [rule, trials] of groupTrials(step.trials, 'rule')) {
    const types = groupTrials(trials, 'type');
    const switched = trialStats(types.get('切换规则') ?? []);
    const repeated = trialStats(types.get('沿用规则') ?? []);
    const formatGroup = stats => resultText(stats) + (stats.ms === null ? '' : `（${formatTime(stats.ms)}）`);
    lines.push(`${rule} · 切换 ${formatGroup(switched)} · 沿用 ${formatGroup(repeated)}`);
    if (switched.answered >= MIN_PER_GROUP && repeated.answered >= MIN_PER_GROUP) {
      accuracyDifferences.push(repeated.correct / repeated.answered - switched.correct / switched.answered);
    }
    if (switched.correct >= MIN_PER_GROUP && repeated.correct >= MIN_PER_GROUP
      && switched.ms !== null && repeated.ms !== null) {
      timeDifferences.push(switched.ms - repeated.ms);
    }
  }
  // Compare two outcomes for the same rule before combining across rules.
  const ms = timeDifferences.length >= 2 ? median(timeDifferences) : null;
  const difference = accuracyDifferences.length >= 2 ? median(accuracyDifferences) : null;
  const slower = ms !== null && ms >= 150;
  const moreErrors = difference !== null && difference >= 0.1;
  if (ms !== null) {
    if (Math.abs(ms) >= 150) {
      lines.push(`按同规则配对（${timeDifferences.length} 条），切换时答对题用时${ms > 0 ? '多' : '少'}约 ${formatTime(Math.abs(ms))}。`);
    } else {
      lines.push(`按同规则配对（${timeDifferences.length} 条），两种用时相近。`);
    }
  } else {
    lines.push('同一规则下的切换和沿用题数较少，用时差暂待积累。');
  }
  if (moreErrors) {
    lines.push(`按同规则配对（${accuracyDifferences.length} 条），切换时正确率低约 ${Math.round(difference * 100)} 个百分点。`);
  }
  return {
    headline: `数字题 ${resultText(step)}` + (slower ? `，同规则切换后多用约 ${formatTime(ms)}`
      : moreErrors ? '，同规则切换时更容易答错' : ''),
    slower, moreErrors
  };
}

function analyze(record, step, history) {
  const title = gameLabel(step.game, record.level);
  const lines = [];
  if (step.game === 'words') {
    for (const {topic, words, ms} of step.topicResults) lines.push(`${topic} · 自记 ${words} 词 · ${formatTime(ms)}`);
    return {title, lines, step, headline: `日语口答自记 ${step.words} 词`};
  }
  lines.push(statsLine('本项', {answered: step.answered, correct: step.correct, ms: trialStats(step.trials).ms}));
  const expired = step.trials.filter(trial => trial.outcome === 'expired').length;
  if (step.skipped || expired) lines.push(`跳过 ${step.skipped} 题 · 到时未答 ${expired} 题`);
  let summary = {headline: `${title} ${resultText(step)}`};
  if (step.game === 'stroop') summary = checkStroop(step, lines);
  else if (step.game === 'switching') summary = checkSwitching(step, lines);
  else {
    if (step.game === 'math') summary.headline = `心算 ${resultText(step)}`;
    for (const [label, trials] of groupTrials(step.trials, 'type')) lines.push(statsLine(label, trialStats(trials)));
    if (step.game === 'memory') {
      const missed = step.trials.filter(trial => trial.type === '相同' && trial.outcome === 'wrong').length;
      const falseAlarms = step.trials.filter(trial => trial.type === '不同' && trial.outcome === 'wrong').length;
      lines.push(`漏判「相同」 ${missed} 次 · 误判为「相同」 ${falseAlarms} 次`);
    }
  }
  if (step.answered < MIN_ANSWERS) summary.headline += '（题量较少）';
  const comparison = baseline(record, step, history);
  if (comparison.line) lines.push(comparison.line);
  if (comparison.note) lines.push(comparison.note);
  return {title, lines, step, ...summary, comparison: comparison.note};
}

function suggestTask(sections, feeling) {
  if (feeling === 'tired') return '按你现在的感受，先休息或选轻量、熟悉的事。';
  const switching = sections.find(item => item.step.game === 'switching');
  if (switching?.slower || switching?.moreErrors) return '可以先做能沿着一个目标推进的事，把需要频繁切换的任务分批做。';
  const stroop = sections.find(item => item.step.game === 'stroop');
  if (stroop?.slower || stroop?.moreErrors) return '可以先做目标明确、干扰较少的事。';
  const measured = sections.filter(item => item.step.answered >= MIN_ANSWERS);
  const hadErrors = game => measured.some(({step}) => step.game === game && step.correct / step.answered < 0.7);
  if (hadErrors('switching')) return '可以先做规则熟悉、步骤清楚的事，切到下一项时先确认要求。';
  if (hadErrors('stroop')) return '可以先做目标明确、干扰较少的事。';
  if (hadErrors('math')) {
    return '涉及多步计算时，可以拆成几步，给复核留一点时间。';
  }
  if (measured.length === 1 && measured[0].step.game === 'memory') {
    return '需要记信息时，可以分成短段，一次处理一小组。';
  }
  if (sections.some(item => item.step.game === 'words')) return '如果刚才开口顺畅，可以做表达、复述或口头整理。';
  return feeling === 'alert' ? '可以按你自评的精力安排，先选一件目标明确的事。'
    : '可以先选一件步骤清楚的事，按自己的感受调整节奏。';
}

export function describeRound(record, feeling, history) {
  const sections = record.steps.filter(step => step.started).map(step => analyze(record, step, history));
  const self = FEELINGS[feeling] ? `你自评${FEELINGS[feeling]}。` : '自评未填。';
  const headline = sections.length ? sections.map(item => item.headline).join('。') + '。' : '本次暂无作答数据。';
  const comparison = sections.length === 1 ? sections[0].comparison ?? '' : '';
  return {
    state: self + headline + comparison,
    task: suggestTask(sections, feeling),
    sections
  };
}
