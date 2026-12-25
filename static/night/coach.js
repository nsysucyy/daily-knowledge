// 「真的要考」模式的建議：幾點睡、幾點喝、幾點吃。
// 全部用 body.js 的同一套身體模型算，不是口號。
//
// 時間一律用「21 點起算」的小時：21=今晚九點、33=明天九點、45=明天晚上九點。

import * as B from "./body.js?v=3";

export const RULES = {
  idealSleepH: 6.5,          // 睡滿這麼多，睡過頭的機率與記憶固化才正常
  cycleH: 1.5,               // 睡不滿就睡 90 分鐘的倍數，避免在深睡中被挖起來
  minSleepH: 1.5,
  wakeBufferH: 1.2,          // 醒來到進考場至少留這麼久（睡眠慣性約 36 分鐘）
  caffeinePeakH: 1.1,        // 咖啡因大約一小時後最有效
  caffeineBeforeSleepH: 6,   // 半衰期 5 小時：睡前 6 小時內不要再喝
  dailyCaffeineMg: 300,      // 衛福部引用歐盟評估的每日上限
  cupMg: 95,                 // 一杯手沖／美式
  mealBeforeExamH: 2.0,      // 飯後 1 小時最想睡，考前兩小時吃剛好
  waterEveryH: 2,
  src: {
    caffeine: { title: "衛福部 咖啡因攝取建議", url: "https://www.mohw.gov.tw/cp-16-21749-1.html" },
  },
};

const r1 = x => Math.round(x * 100) / 100;

/**
 * 今晚到考完的建議。
 * @param {{now:number, exams:{at:number,name:string}[], body:object, ate?:boolean}} input
 */
export function plan({ now, exams = [], body, maxCaffeine = RULES.dailyCaffeineMg }) {
  const list = exams.slice().sort((a, b) => a.at - b.at);
  const next = list.find(e => e.at > now);
  const last = list.at(-1);

  if (!next) {
    return { done: true, sleep: null, coffee: [], meal: [], water: [], curve: [], warnings: [],
             peak: null, first: null, exams: list };
  }

  // ---- 睡：從現在算，睡到第一科前 ----
  // 醒來還要吃早餐：飯後一小時最想睡，所以起床時間要留得下「吃完再過兩小時才考」。
  const wakeNeed = Math.max(RULES.wakeBufferH, RULES.mealBeforeExamH + 0.2);
  const latest = next.at - wakeNeed;                   // 最晚要醒的時間
  const room = latest - now;                           // 現在到那時候還有幾小時
  let sleep = null;
  if (room >= RULES.minSleepH + 0.25) {
    let hours = Math.min(RULES.idealSleepH + 0.4, room);   // +0.4 是躺下到睡著
    let why;
    if (hours >= RULES.idealSleepH) {
      hours = RULES.idealSleepH + 0.4;
      why = `睡滿 ${RULES.idealSleepH} 小時，記得住、也比較不會睡過頭。`;
    } else {
      // 睡不滿就取 90 分鐘的倍數，從深睡中間醒來反而更累
      const cycles = Math.max(1, Math.floor(hours / RULES.cycleH));
      hours = cycles * RULES.cycleH;
      why = `只睡得到 ${cycles} 個睡眠週期（90 分鐘一個），整個週期醒來比較不昏。`;
    }
    const from = r1(latest - hours);
    sleep = { from, to: r1(latest), hours: r1(hours), why };
  }

  // ---- 咖啡：考前一小時，且不要撞到睡覺 ----
  const coffee = [];
  let budget = Math.max(0, maxCaffeine - currentIntake(body));
  for (const e of list) {
    if (e.at <= now || budget < RULES.cupMg) continue;
    let at = r1(e.at - RULES.caffeinePeakH);
    if (at < now) at = r1(now);
    if (sleep) {
      const tooClose = at > sleep.from - RULES.caffeineBeforeSleepH && at < sleep.to;
      if (tooClose) {
        // 撞到睡覺就移到醒來之後
        at = Math.max(r1(sleep.to), r1(e.at - RULES.caffeinePeakH));
        if (at >= e.at) continue;
      }
    }
    if (coffee.some(c => Math.abs(c.at - at) < 2)) continue;   // 兩小時內不重複
    coffee.push({
      at, mg: RULES.cupMg,
      why: `${hhmm(e.at)} 的 ${e.name} 開始時剛好最有效（咖啡因大約一小時後到高點）。`,
    });
    budget -= RULES.cupMg;
  }

  // ---- 吃：考前兩小時 ----
  const meal = [];
  for (const e of list) {
    if (e.at <= now) continue;
    let at = r1(e.at - RULES.mealBeforeExamH);
    if (at < now) at = r1(now);
    if (sleep && at > sleep.from && at < sleep.to) at = r1(sleep.to + 0.15);
    if (at >= e.at - 0.4) continue;
    if (meal.some(m => Math.abs(m.at - at) < 3)) continue;
    // 離考試不到兩小時就只能吃少一點：吃飽的凹陷正好會砸在考卷上
    const gap = e.at - at;
    const light = gap < RULES.mealBeforeExamH - 0.05;
    meal.push({
      at, load: light ? 0.6 : 1,
      why: light
        ? `離 ${hhmm(e.at)} 只剩 ${gap.toFixed(1)} 小時，吃少一點——吃飽的那股睏意大概一小時後來。`
        : `飯後一小時最想睡；${hhmm(e.at)} 要考，提早兩小時吃剛好醒過來。`,
    });
  }

  // ---- 照建議走的清醒度曲線 ----
  const until = Math.max(last.at + 1.8, next.at + 1.8);
  const curve = simulate({ now, body, sleep, coffee, meal, until });

  // ---- 提醒 ----
  const warnings = [];
  if (!sleep) warnings.push(`到 ${hhmm(next.at)} 只剩 ${(next.at - now).toFixed(1)} 小時，睡不下去了。那就不要躺——躺 40 分鐘醒來會更昏。`);
  else if (sleep.hours < RULES.idealSleepH) warnings.push(`今晚睡不滿 ${RULES.idealSleepH} 小時，記憶固化會打折。能背的今晚背，推導的留到早上。`);
  if (currentIntake(body) > maxCaffeine * 0.6) warnings.push("今天的咖啡因已經不少了，再喝只會手抖，不會更清醒。");
  const examPts = list.filter(e => e.at > now)
    .map(e => ({ ...e, alert: curve.find(c => c.h >= e.at)?.alert ?? 0 }));
  for (const e of examPts) if (e.alert < 45) warnings.push(`照這樣走，${hhmm(e.at)} 的 ${e.name} 清醒度只有 ${e.alert}，寫字速度會明顯變慢。`);

  const peak = curve.reduce((a, b) => (b.alert > a.alert ? b : a), curve[0]);
  return { done: false, sleep, coffee, meal, curve, warnings, peak, first: next, exams: examPts };
}

/** 現在身上還有多少咖啡因（換算成「喝下去的量」，用來抓一天的額度） */
function currentIntake(body) {
  return (body.doses ?? []).reduce((a, d) => a + d.mg, 0);
}

/** 照建議走一遍，每 10 分鐘記一次清醒度 */
function simulate({ now, body, sleep, coffee, meal, until }) {
  const b = structuredClone(body);
  b.t = now;
  const events = [
    ...coffee.map(c => ({ at: c.at, run: () => B.drinkCaffeine(b, c.mg) })),
    ...meal.map(m => ({ at: m.at, run: () => B.eat(b, { sat: 38 * (m.load ?? 1), load: m.load ?? 1 }) })),
    ...(sleep ? [{ at: sleep.from, run: () => B.sleep(b, sleep.hours, sleep.from) }] : []),
  ].sort((x, y) => x.at - y.at);

  const out = [];
  let t = now, i = 0;
  while (t <= until + 1e-9) {
    while (i < events.length && events[i].at <= t + 1e-9) {
      if (b.t < events[i].at) B.stayAwake(b, events[i].at - b.t, b.t);
      events[i].run();
      i++;
    }
    if (b.t < t) B.stayAwake(b, t - b.t, b.t);
    out.push({ h: r1(t), alert: B.alertness(b, Math.max(t, b.t)) });
    t = r1(t + 1 / 6);
  }
  return out;
}

/** 21 起算的小時 → "HH:MM" */
export function hhmm(h) {
  const m = Math.round((h % 24) * 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * 照使用者按過的紀錄，把身體重建到 now 這個時間。
 * 紀錄只存「幾點做了什麼」，狀態每次都重算，關掉網頁再回來也不會亂。
 * @param {{startedAt:number, woke:number, slept:number, acts:{t:number,kind:string}[]}} state
 */
export function buildBody(state, now) {
  const b = B.newBody({ now: state.startedAt, woke: state.woke, slept: state.slept });
  const acts = (state.acts ?? []).filter(a => a.t <= now).sort((x, y) => x.t - y.t);
  for (const a of acts) {
    if (a.t > b.t) B.stayAwake(b, a.t - b.t, b.t);
    if (a.kind === "coffee") B.drinkCaffeine(b, a.mg ?? RULES.cupMg);
    else if (a.kind === "meal") B.eat(b, { sat: 38 * (a.load ?? 1), load: a.load ?? 1 });
    else if (a.kind === "water") B.drinkWater(b, 25);
    else if (a.kind === "sleep") B.sleep(b, Math.min(a.hours ?? 0, Math.max(0, now - a.t)), a.t);
    else if (a.kind === "study") B.addStrain(b, 6);
  }
  if (b.t < now) B.stayAwake(b, now - b.t, b.t);
  return b;
}
