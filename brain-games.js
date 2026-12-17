export const levels = ['入门', '标准', '挑战'];

export const quickPlan = [
  {game: 'math', seconds: 120},
  {game: 'stroop', seconds: 90},
  {game: 'switching', seconds: 90}
];

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pick(values) {
  return values[randomInt(0, values.length - 1)];
}

function shuffle(values) {
  const deck = values.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function arithmeticQuestions(level) {
  function generate() {
    const a = randomInt(12, level === 0 ? 24 : 48);
    const b = randomInt(2, 9);
    const c = randomInt(2, 8);
    const d = randomInt(3, 12);
    if (level === 0) return [`${a} + ${b} − ${c}`, a + b - c, '连续加减'];
    if (level === 1) {
      return pick([
        [`${a} × ${b} − ${d}`, a * b - d, '乘后减'],
        [`${a} + ${b} × ${c}`, a + b * c, '混合加乘'],
        [`${a * b} ÷ ${b} + ${d}`, a + d, '除后加']
      ]);
    }
    return pick([
      [`(${a} + ${b}) × ${c} − ${d}`, (a + b) * c - d, '带括号'],
      [`${a * c} ÷ ${c} + ${b} × ${d}`, a + b * d, '混合乘除'],
      [`${a} × ${c} − ${d} + ${b}`, a * c - d + b, '乘后加减']
    ]);
  }
  let previous;
  return () => {
    let [prompt, answer, type] = generate();
    if (prompt === previous) [prompt, answer, type] = generate();
    previous = prompt;
    return {kind: 'number', cue: '在脑中计算，输入最终结果。', prompt, answer: String(answer), type};
  };
}

function memoryQuestions(level) {
  const distance = level + 1;
  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const history = [];
  return () => {
    const target = history[history.length - distance];
    let digit = target;
    if (target === undefined || Math.random() >= 0.35) {
      digit = pick(digits.filter(value => value !== target));
    }
    history.push(digit);
    if (target === undefined) {
      return {
        kind: 'remember', prompt: digit,
        cue: `先记住这个数字（${history.length}/${distance}）。`
      };
    }
    const answer = digit === target ? '相同' : '不同';
    return {
      kind: 'choice', prompt: digit,
      cue: `第 ${history.length} 个数字 · 和往前 ${distance} 位的数字相同吗？`,
      options: ['相同', '不同'], answer, type: answer
    };
  };
}

const colors = [
  {name: '红', ink: 'red'}, {name: '蓝', ink: 'blue'},
  {name: '绿', ink: 'green'}, {name: '紫', ink: 'purple'},
  {name: '橙', ink: 'orange'}, {name: '灰', ink: 'gray'}
];

function stroopQuestions(level) {
  const palette = colors.slice(0, [2, 5, 6][level]);
  const options = palette.map(color => color.name);
  const conflicts = [4, 5, 6][level];
  let deck = [];
  let colorDeck = [];
  return () => {
    if (!deck.length) deck = shuffle(Array.from({length: 8}, (_, i) => i >= conflicts));
    if (!colorDeck.length) colorDeck = shuffle(palette);
    const ink = colorDeck.pop();
    const congruent = deck.pop();
    const prompt = congruent ? ink.name : pick(options.filter(name => name !== ink.name));
    return {
      kind: 'choice', cue: '按字体实际显示的颜色作答。',
      prompt, ink: ink.ink, options, answer: ink.name, type: congruent ? '颜色与字义一致' : '颜色与字义冲突'
    };
  };
}

const parityRule = {name: '奇偶', cue: '判断奇偶', options: ['奇数', '偶数'], first: n => n % 2 === 1};
const tens = n => Math.floor(n / 10);
const ones = n => n % 10;
const standardRules = [
  parityRule,
  {name: '和 50 比大小', cue: '和 50 比大小', options: ['小于 50', '50 及以上'], first: n => n < 50},
  {
    name: '范围判断', cue: '是否在 20～49 之间（含边界）',
    options: ['范围内', '范围外'], first: n => n >= 20 && n <= 49
  },
  {
    name: '数位比较', cue: '比较十位和个位',
    options: ['十位 ＞ 个位', '十位 ≤ 个位'], first: n => tens(n) > ones(n)
  },
  {name: '是否含 7', cue: '数字里有没有 7', options: ['含 7', '不含 7'], first: n => tens(n) === 7 || ones(n) === 7}
];
const challengeRules = [
  {
    name: '被 3 整除', cue: '能否被 3 整除',
    options: ['能整除', '不能整除'], first: n => n % 3 === 0
  },
  {
    name: '数位和奇偶', cue: '十位加个位，判断和的奇偶',
    options: ['和是奇数', '和是偶数'], first: n => (tens(n) + ones(n)) % 2 === 1
  }
];

function switchingQuestions(level) {
  const beginnerRules = [parityRule, {
    name: '和 5 比大小', cue: '和 5 比大小', options: ['小于 5', '5 及以上'], first: n => n < 5
  }];
  const rules = [beginnerRules, standardRules, [...standardRules, ...challengeRules]][level];
  const numbers = level === 0 ? Array.from({length: 9}, (_, i) => i + 1)
    : Array.from({length: 90}, (_, i) => i + 10);
  const choicesByRule = new Map(rules.map(rule => [rule, {
    numbers: [numbers.filter(rule.first), numbers.filter(n => !rule.first(n))],
    bag: []
  }]));
  let rule;
  let ruleDeck = [];
  let repeats = 0;
  let previousNumber;

  function nextRule() {
    if (!ruleDeck.length) ruleDeck = shuffle(rules);
    const index = ruleDeck.findIndex(candidate => candidate !== rule);
    return ruleDeck.splice(index, 1)[0];
  }

  return () => {
    const previousRule = rule;
    if (repeats === 0) {
      rule = nextRule();
      repeats = level === 0 ? 2 : pick([1, 1, 2]);
    } else {
      repeats--;
    }
    const choices = choicesByRule.get(rule);
    if (!choices.bag.length) choices.bag = shuffle([0, 0, 1, 1]);
    const side = choices.bag.pop();
    const number = pick(choices.numbers[side].filter(n => n !== previousNumber));
    previousNumber = number;
    return {
      kind: 'choice', cue: rule.cue, prompt: String(number),
      options: rule.options, answer: rule.options[side], rule: rule.name,
      type: !previousRule ? '首题' : rule === previousRule ? '沿用规则' : '切换规则'
    };
  };
}

const wordTopics = [
  ['果物', '動物', '乗り物', '野菜', '飲み物', '家具', '色', '服', 'スポーツ', '楽器'],
  ['住宅の設備', '駅にあるもの', '調理器具', '文房具', '家電製品', '海にいる生き物',
    '職業', '天気を表す言葉', '身に着けるもの', '台所にあるもの'],
  ['「か」で始まる名詞', '部屋を説明する形容詞', '移動を表す動詞', '「水」を含む言葉',
    '賃貸契約に関する名詞', '気持ちを表す形容詞', '「た」で始まる動詞',
    '音を表すオノマトペ', '建物の共用部分にあるもの', '「し」で始まる名詞']
];

function wordQuestions(level) {
  let remaining = [];
  let last;
  return () => {
    if (!remaining.length) remaining = wordTopics[level].slice();
    const topic = pick(remaining.filter(item => item !== last));
    remaining.splice(remaining.indexOf(topic), 1);
    last = topic;
    return {
      kind: 'words', prompt: topic,
      cue: '直接用日语说词。每说出一个符合主题、没重复的词，点一次「记 1 个词」。'
    };
  };
}

export const games = {
  math: {
    name: '多步心算', description: '在脑中保留中间结果，连续完成运算。',
    regions: '顶叶、外侧前额叶', paper: '39098250', questions: arithmeticQuestions
  },
  memory: {
    name: '工作记忆', description: '入门 1-back、标准 2-back、挑战 3-back。默认比较往前两位。',
    regions: '背外侧前额叶、后顶叶', paper: '15846822', questions: memoryQuestions
  },
  stroop: {
    name: '抗干扰', description: '按字体实际颜色作答。标准 5 色，挑战 6 色。',
    regions: '前扣带皮层、外侧前额叶', paper: '14963333', questions: stroopQuestions, version: 2
  },
  switching: {
    name: '规则切换', description: '按提示二选一。标准 5 条规则，挑战 7 条规则。',
    regions: '外侧额叶、后顶叶', paper: '21391260', questions: switchingQuestions, version: 2
  },
  words: {
    name: '语言提取', description: '围绕一个主题用日语说词，自行计数。每 30 秒换一个主题。',
    regions: '左侧额下回、额中回', paper: '24456150', questions: wordQuestions
  }
};
