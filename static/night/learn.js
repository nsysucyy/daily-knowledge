// 讀書、記憶、考試、成績。
//
// 關鍵設計：玩家看得到「讀到哪一章」（進度），看不到「真的會多少」（熟練度）。
// 考完才揭曉。這是使用者要的「有些資訊不能提前預知」。

import { clamp, draw, chance } from "./rng.js?v=3";

/* ---------------- 科目與熟練度 ---------------- */

export function newSubject(o = {}) {
  const chapters = o.chapters ?? 8;
  return {
    name: o.name ?? "科目",
    chapters,
    // 每一章：known 當下記得多少 0–1，fresh 今天剛讀的（沒睡覺就會掉）
    ch: Array.from({ length: chapters }, () => ({ known: o.baseKnown ?? 0.2, fresh: 0 })),
    covered: 0,          // 讀到第幾章（看得見）
    minutes: 0,          // 總共讀了幾分鐘
    stuckMin: 0,         // 卡題卡掉幾分鐘
    credits: o.credits ?? 3,
    difficultyHint: o.difficultyHint ?? null,
  };
}

/** 真正的熟練度 0–1（玩家看不到）。 */
export function mastery(s) {
  const total = s.ch.reduce((a, c) => a + Math.min(1, c.known + c.fresh), 0);
  return total / s.chapters;
}

/** 讀書效率：精神、操勞、音樂都影響。 */
export function efficiency({ alert = 70, strain = 0, music = "none" }) {
  const a = clamp(alert, 0, 100) / 100;
  // 精神 30 以下效率掉很快（讀了等於沒讀）
  let e = 0.18 + 0.95 * Math.pow(a, 1.6);
  e *= 1 - 0.0035 * strain;
  if (music === "lyrics") e *= 0.88;          // 有歌詞的歌干擾語文類記憶
  else if (music === "instrumental") e *= 0.99;
  return Math.max(0.05, e);
}

/**
 * 讀 hours 小時。回傳 {gained, stuck, chaptersDone}。
 * opts: {hours, alert, strain, music, r, subjectKind}
 */
export function study(s, opts) {
  const { hours, alert = 70, strain = 0, music = "none", r } = opts;
  const eff = efficiency({ alert, strain, music });
  const before = mastery(s);

  // 卡題：精神越差、操勞越高越容易卡住
  const pStuck = clamp(0.1 + 0.004 * Math.max(0, 60 - alert) + 0.004 * strain, 0, 0.75);
  const stuck = r ? chance(r, pStuck, "stuck") : false;
  const stuckLoss = stuck ? (r ? 0.25 + 0.35 * draw(r, "stuckLen") : 0.4) : 0;
  const useful = Math.max(0, hours * (1 - stuckLoss)) * eff;

  // 把時間鋪在章節上：先推進還沒讀的，再回頭複習
  let left = useful;
  const perChapter = 0.30;        // 一章大約要讀多久（小時，效率 1 的情況）
  while (left > 0.001) {
    const i = Math.min(s.chapters - 1, Math.floor(s.covered));
    const c = s.ch[i];
    const take = Math.min(left, perChapter);
    const room = Math.max(0, 1 - (c.known + c.fresh));
    // 越接近全會，越難再進步
    c.fresh += room * (take / perChapter) * 0.85;
    s.covered = Math.min(s.chapters, s.covered + take / perChapter);
    left -= take;
    if (s.covered >= s.chapters && room < 0.02) break;   // 全讀完又都會了
  }
  s.minutes += hours * 60;
  s.stuckMin += hours * stuckLoss * 60;
  return { gained: mastery(s) - before, stuck, eff, covered: s.covered };
}

/** 睡覺把今天讀的固化；沒睡就記不牢。 */
export function consolidate(s, { sleptHours = 0 }) {
  // 睡滿 6.5 小時幾乎全部留下；通宵的人還是記得一半多一點（睡眠剝奪主要傷的是「記牢」）
  const keep = clamp(0.62 + 0.42 * Math.min(1, sleptHours / 6.5), 0, 1);
  for (const c of s.ch) {
    c.known = Math.min(1, c.known + c.fresh * keep);
    c.fresh = 0;
  }
  return mastery(s);
}

/** 放著不讀會忘（每小時一點點）。 */
export function decay(s, hours) {
  const f = Math.pow(0.995, hours);
  for (const c of s.ch) c.known *= f;
  return mastery(s);
}

/** 玩家看得到的進度（刻意不含真實熟練度）。 */
export function progressView(s) {
  const covered = Math.min(1, s.covered / s.chapters);
  // 「自我感覺」：讀過就覺得會了，所以會高估
  const confidence = clamp(covered * 0.75 + 0.25 * Math.min(1, s.minutes / 240), 0, 1);
  return {
    covered,
    chapter: Math.min(s.chapters, Math.floor(s.covered) + (s.covered % 1 > 0 ? 1 : 0)),
    chapters: s.chapters,
    minutes: Math.round(s.minutes),
    stuckMin: Math.round(s.stuckMin),
    confidence,
  };
}

/* ---------------- 考試 ---------------- */

/** 寫字速度（幾題／分鐘的相對值）。 */
export function writeSpeed({ alert = 70, strain = 0 }) {
  return Math.max(0.4, 0.55 + 0.75 * (clamp(alert, 0, 100) / 100) - 0.003 * strain);
}

/** 時間夠寫幾題。 */
export function answerable({ mastery: m, minutes, speed, questions }) {
  const minPerQ = 6 / speed;                       // 一題大概幾分鐘
  const capacity = minutes / minPerQ;
  // 會的題目才寫得出來；不會的題目很快就放棄，不太佔時間
  const knows = questions * m;
  const written = Math.min(questions, Math.max(0, Math.min(knows, capacity) + Math.max(0, capacity - knows) * 0.25));
  return { written: Math.min(questions, written), capacity, minPerQ, knows };
}

/**
 * 考試分數 0–100。
 * difficulty 0＝老師把答案畫線，1＝超級難。
 */
export function examScore({ mastery: m, minutes, speed, questions, difficulty = 0.5, alert = 70, r }) {
  const a = answerable({ mastery: m, minutes, speed, questions });
  // 難度：簡單時連半懂的都寫得出來，難時要很熟才拿得到分
  const curve = Math.pow(clamp(m, 0, 1), 0.45 + 1.05 * difficulty);
  const easyLift = (1 - difficulty) * 0.34 * (1 - curve);        // 畫重點的幫助
  const perQuestion = clamp(curve + easyLift, 0, 1);
  // 精神差會粗心
  const careless = clamp((60 - alert) / 60, 0, 1) * 0.12;
  const noise = r ? (draw(r, "exam") - 0.5) * 0.08 : 0;
  const ratio = clamp((a.written / questions) * perQuestion * (1 - careless) + noise, 0, 1);
  return {
    score: Math.round(clamp(ratio * 100, 0, 100)),
    written: Math.round(a.written * 10) / 10,
    questions,
    unwritten: Math.max(0, questions - Math.round(a.written)),
    perQuestion,
    careless,
  };
}

/* ---------------- 成績 ---------------- */
// 中山大學等第制（自 100 學年度起）
const GRADES = [
  [90, "A+", 4.3], [85, "A", 4.0], [80, "A-", 3.7], [77, "B+", 3.3], [73, "B", 3.0],
  [70, "B-", 2.7], [67, "C+", 2.3], [63, "C", 2.0], [60, "C-", 1.7], [50, "D", 1.0],
  [40, "E", 0.8], [0, "F", 0],
];

export function gpaOf(score) {
  for (const [min, letter, point] of GRADES) if (score >= min) return { letter, point, min };
  return { letter: "F", point: 0, min: 0 };
}

export function gpa(list) {
  const cr = list.reduce((a, x) => a + (x.credits ?? 3), 0);
  if (!cr) return 0;
  const pts = list.reduce((a, x) => a + gpaOf(x.score).point * (x.credits ?? 3), 0);
  return Math.round((pts / cr) * 100) / 100;
}

export const GRADE_TABLE = GRADES.map(([min, letter, point]) => ({ min, letter, point }));
export const GRADE_SRC = {
  title: "國立中山大學 等第制成績定義與等第績分表",
  url: "https://regs.nsysu.edu.tw/rule/file/202505261642210452.pdf",
};
