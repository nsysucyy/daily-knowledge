// 身體狀態：清醒度、飽足、咖啡因、睡眠債。兩個模式共用。
//
// 清醒度用睡眠研究常見的「三歷程」寫法：
//   S 睡眠壓力（醒著越久越高，睡覺時掉得快）
//   C 日夜節律（晚上有一段特別清醒，凌晨 4–5 點最低）
//   U 半日節律（下午那個凹）
//   W 剛醒來的睡眠慣性（半小時內散掉）
// 咖啡因用一吸收一代謝的標準曲線：喝完約 1 小時到高峰，之後每 5 小時剩一半。
// 數字是為了玩起來合理而調的，不是臨床工具。

import { clamp } from "./rng.js?v=4";

export const CAF_HALF_LIFE = 5;            // 小時
const KE = Math.LN2 / CAF_HALF_LIFE;       // 代謝速率
const KA = 2.5;                            // 吸收速率（高峰約在 1 小時）
const CAF_SHAPE = KA / (KA - KE);
const SAT_PER_HOUR = 5.5;                  // 飽足每小時掉多少
const FOOD_PEAK = 1.0;                     // 飯後幾小時最想睡
const FOOD_SPAN = 2.4;                     // 幾小時後影響散掉

export function newBody(o = {}) {
  const woke = o.woke ?? 7;
  const slept = o.slept ?? 7;
  const b = {
    t: o.now ?? 21,                  // 現在幾點（21 = 當天 21:00，33 = 隔天 9:00）
    woke,                            // 今天幾點起床
    slept,                           // 昨晚睡幾小時
    awake: (o.now ?? 21) - woke,     // 已經醒著幾小時
    debt: Math.max(0, 7.5 - slept),  // 睡眠債
    sat: o.sat ?? 55,                // 飽足 0–100
    water: o.water ?? 65,            // 水分 0–100
    caf: 0,                          // 血中咖啡因（毫克）
    doses: [],                       // 喝過的咖啡因 {t, mg}
    strain: o.strain ?? 0,           // 操勞度 0–100
    meals: [],                       // 最近吃的東西 {t, load}
    lastSleepEnd: woke,
    sleepTotal: slept,
  };
  if (o.caf) { b.doses.push({ t: b.t - 1, mg: o.caf / 0.83 }); b.caf = cafAt(b, b.t); }
  return b;
}

const circadian = h => {              // 以 24 小時為週期，凌晨 4–5 點最低
  const x = ((h % 24) + 24) % 24;
  return Math.cos(((x - 16.5) / 24) * 2 * Math.PI);
};
const semi = h => {                   // 半日節律：午後的凹
  const x = ((h % 24) + 24) % 24;
  return Math.cos(((x - 10) / 12) * 2 * Math.PI);
};

/** 某個時間點血中還有多少咖啡因（毫克）。 */
export function cafAt(b, h = b.t) {
  let mg = 0;
  for (const d of b.doses) {
    const dt = h - d.t;
    if (dt <= 0) continue;
    mg += d.mg * CAF_SHAPE * (Math.exp(-KE * dt) - Math.exp(-KA * dt));
  }
  return mg;
}

/** 飯後想睡的凹陷（分數，越大越想睡） */
export function foodDip(b, h) {
  let dip = 0;
  for (const m of b.meals) {
    const d = h - m.t;
    if (d < 0 || d > FOOD_SPAN * 2) continue;
    dip += 17 * m.load * Math.exp(-Math.pow((d - FOOD_PEAK) / (FOOD_SPAN / 2), 2));
  }
  return dip;
}

/** 0–100。70 以上＝清醒，40 以下＝精神很差，20 以下＝幾乎撐不住。 */
export function alertness(b, h = b.t) {
  const awake = Math.max(0, b.awake + (h - b.t));
  const S = 100 * (1 - Math.exp(-awake / 12.5));
  const sinceWake = Math.max(0, h - b.lastSleepEnd);
  const inertia = sinceWake < 0.6 ? 22 * (1 - sinceWake / 0.6) : 0;
  const caf = cafAt(b, h);
  const cafBoost = 26 * (caf / (caf + 110));                  // 再多也沒用
  const v = 96
    - 0.55 * S
    - 5.5 * b.debt
    + 16 * circadian(h)
    + 4 * semi(h)
    - inertia
    - foodDip(b, h)
    + cafBoost
    - 0.10 * b.strain
    - (b.sat < 25 ? (25 - b.sat) * 0.35 : 0)
    - (b.water < 30 ? (30 - b.water) * 0.25 : 0);
  return Math.round(clamp(v));
}

/** 時間往前走 hours 小時（醒著）。 */
export function stayAwake(b, hours, from = b.t) {
  const h = Math.max(0, hours);
  b.t = from + h;
  b.awake += h;
  b.sat = clamp(b.sat - SAT_PER_HOUR * h);
  b.water = clamp(b.water - 4.5 * h);
  b.caf = cafAt(b, b.t);
  b.meals = b.meals.filter(m => b.t - m.t < FOOD_SPAN * 2);
  b.doses = b.doses.filter(d => b.t - d.t < CAF_HALF_LIFE * 6);
  return b;
}

export function drinkCaffeine(b, mg) {
  b.doses.push({ t: b.t, mg });
  b.water = clamp(b.water + 6);
  return b;
}
export function drinkWater(b, amount = 25) { b.water = clamp(b.water + amount); return b; }

/** food: {sat 補多少, load 多油膩 0–1.5} */
export function eat(b, food) {
  b.sat = clamp(b.sat + (food.sat ?? 30));
  b.meals.push({ t: b.t, load: food.load ?? 1 });
  if (food.caffeine) drinkCaffeine(b, food.caffeine);
  b.water = clamp(b.water + (food.water ?? 8));
  return b;
}

/** 躺下去會怎樣：多久睡著（分鐘）、睡得多沉。 */
export function sleepPlan(b, at = b.t) {
  const a = alertness(b, at);
  const caf = cafAt(b, at);
  const latency = Math.round(clamp(
    6 + 0.22 * Math.max(0, a - 35) + 0.14 * caf + (b.strain > 60 ? 6 : 0), 4, 180));
  const efficiency = Math.max(0.45, Math.min(0.96,
    0.94 - 0.0009 * caf - (b.strain > 70 ? 0.06 : 0) - (b.sat < 20 ? 0.05 : 0)));
  return { latency, efficiency, alert: a };
}

/** 睡 hours 小時（含躺著睡不著的時間）。回傳真正睡到多少。 */
export function sleep(b, hours, from = b.t) {
  const plan = sleepPlan(b, from);
  const real = Math.max(0, (hours - plan.latency / 60) * plan.efficiency);
  b.t = from + hours;
  b.caf = cafAt(b, b.t);
  b.awake = 0;
  b.lastSleepEnd = b.t;
  b.sleepTotal += real;
  b.debt = Math.max(0, b.debt - real * 0.55);
  b.sat = clamp(b.sat - SAT_PER_HOUR * 0.45 * hours);
  b.water = clamp(b.water - 2.5 * hours);
  b.strain = clamp(b.strain - 13 * real);
  b.meals = [];
  b.lastSlept = real;
  return real;
}

/** 睡過頭的機率。alert 是躺下時的清醒度（越低越叫不醒）。 */
export function oversleepP({ slept, caf = 0, alarms = 1, alert = 70 }) {
  const short = Math.max(0, 6.5 - slept);
  let p = 0.03 + 0.085 * short + 0.0009 * caf + 0.0022 * Math.max(0, 55 - alert);
  p *= Math.pow(0.55, Math.max(0, alarms - 1));
  return Math.min(0.85, Math.max(0.01, p));
}

/** 操勞：連續讀書、硬撐會累積。 */
export function addStrain(b, amount) { b.strain = clamp(b.strain + amount); return b; }
