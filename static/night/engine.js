// 一個晚上一個奇蹟：主引擎。純邏輯，不碰畫面。
//
// 時間用「21 點起算的小時」：21 = 當天 21:00，24 = 午夜，33 = 隔天 9:00。
// 存檔 = 種子 + 按過的選項代號，重播就能完全還原。

import { makeR, draw, chance, range, clamp } from "./rng.js?v=5";
import * as B from "./body.js?v=5";
import * as L from "./learn.js?v=5";
import { rollFate } from "./fate.js?v=5";
import { byId as eventCard } from "./events.js?v=5";
import { pGame } from "./world.js?v=5";

export const START = 21;
const EXAM_MIN = 100;                 // 一場考試幾分鐘
const LATE_LIMIT = 30;                // 遲到幾分鐘後不能進場

const h2 = m => m / 60;
export const clockLabel = t => {
  // 先換成整數分鐘再拆：不然 10:59.9 會變成 10:00，看起來時間倒退
  const m = Math.round((((t % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function newGame({ seed, sim = false, drama = 1 } = {}) {
  const fate = rollFate(seed ?? String(Date.now()), { drama });
  const g = {
    seed: fate.seed, fate, sim,
    clock: START,
    phase: "night",
    over: false,
    body: B.newBody({ now: START, woke: fate.startAlert.woke, slept: fate.startAlert.slept }),
    san: 68,
    cash: fate.cash,
    subjects: fate.exams.map(e => ({
      ...L.newSubject({ name: e.name, chapters: e.chapters, baseKnown: e.baseKnown ?? 0.3, credits: e.credits }),
      at: e.at, questions: e.questions, difficulty: e.difficulty, kind: e.kind,
    })),
    music: "none",
    phoneUses: 0,
    coffees: 0,
    flags: { overslept: false, died: false, healthWarning: false, heatWarning: false,
             riskRolled: false, helpedRoommate: false, miracle: false, umbrella: false, breakfast: false },
    known: { extraExam: false, classOff: false },
    log: [], picks: [], snaps: [], results: [], eventsFired: [],
    nextEvent: 0,
    focusIdx: 0,
    report: null,
  };
  say(g, `21:00　明天要考 ${g.subjects.length} 科。桌上是攤開的課本，窗外${fate.weather.label === "雨" ? "在下雨" : "已經全黑了"}。`, "start");
  return g;
}

function say(g, text, kind = "note", extra = null) { g.log.push({ t: g.clock, text, kind, ...(extra || {}) }); }

/** 時間往前走：遊戲時鐘和身體一起。所有選項都要走這裡。 */
function advance(g, hours) {
  const h = Math.max(0, hours);
  g.clock += h;
  B.stayAwake(g.body, h, g.clock - h);
  return g;
}

/* ---------------- 事件 ---------------- */

/** 時間往前走，但不會越過下一場考試（一定要讓玩家自己決定去不去）。 */
function advanceCapped(g, hours) {
  const at = nextExamAt(g);
  const room = at == null ? Infinity : Math.max(0, at - 0.25 - g.clock);
  advance(g, Math.min(Math.max(0, hours), room));
  return g;
}

function fireEvents(g, opts = {}) {
  const f = g.fate;
  let shown = 0;
  while (g.nextEvent < f.events.length && f.events[g.nextEvent].at <= g.clock) {
    const ev = f.events[g.nextEvent++];
    // 睡著時經過的事：最多提一件，其他當作沒發生；改到考試的事一定要算
    const asleep = !!opts.asleep;
    if (asleep && shown >= 1 && !eventCard(ev.id)?.world) continue;
    applyEvent(g, ev, { asleep });
    shown++;
    if (!asleep && shown >= 2) break;      // 同一刻最多兩件，其餘留到下一個決定
  }
  if (f.classOff && !g.known.classOff && g.clock >= f.classOff.at) {
    g.known.classOff = true;
    say(g, `停課公告：明天${f.classOff.kind === "dawn" ? "一早" : "全天"}停止上班上課。考試跟著延期。`, "good");
  }
}

function applyEvent(g, ev, opts = {}) {
  const card = eventCard(ev.id);
  if (!card) return;
  if (card.need && !card.need(g)) return;          // 條件不符就當沒發生
  g.eventsFired.push(ev.id);
  if (card.world) card.world(g);
  // 睡著的時候發生的事：只留一句，不扣時間也不改你的狀態
  if (opts.asleep) say(g, `（你睡著的時候：${card.text}）`, "note", { ev: card.id, tag: card.tag, asleep: true });
  else say(g, `${clockLabel(g.clock)}　${card.text}`, card.good ? "good" : "bad", { ev: card.id, tag: card.tag });
  if (card.apply && !opts.asleep) card.apply(g, {
    strength: ev.strength,
    r: makeR(`${g.seed}/ev/${ev.id}`),
    // 事件要花時間就走這裡：絕不會把你推過考試開始的時間
    time: h => advanceCapped(g, h),
  });
  // 加考：手機有在看才知道，收起來的人考場才發現
  if (g.wantExtra) {
    g.wantExtra = false;
    if (g.fate.extraExam) {
      if (g.phoneUses > 0) { g.known.extraExam = true; addExtra(g); }
      else { g.pendingExtra = true; say(g, "（你把手機收起來了，沒看到這則公告。）", "note"); }
    }
  }
  g.san = clamp(g.san);
}

function addExtra(g) {
  const e = g.fate.extraExam;
  if (!e || g.subjects.some(s => s.extra)) return;
  g.subjects.push({
    ...L.newSubject({ name: e.name, chapters: e.chapters, baseKnown: e.baseKnown ?? 0.15, credits: e.credits }),
    at: e.at, questions: e.questions, difficulty: e.difficulty, kind: e.kind, extra: true,
  });
  g.san = clamp(g.san - 14);
}

/* ---------------- 選項 ---------------- */

const nextExamAt = g => {
  const pending = g.subjects.filter(s => !g.results.some(r => r.name === s.name));
  if (!pending.length) return null;
  return Math.min(...pending.map(s => s.at + 24));
};

export function options(g) {
  if (g.over) return [];
  const at = nextExamAt(g);
  // 剩不到 15 分鐘就只剩「出門」這條路（浮點數留一點餘裕）
  if (at != null && (at - 0.25 - g.clock) * 60 < 3) return examOptions(g, at);

  const o = [];
  const focus = g.subjects[g.focusIdx % Math.max(1, g.subjects.length)];
  const name = focus ? focus.name : "課本";
  o.push({ id: "study", label: `讀 ${name}`, minutes: 50, hint: "一個段落" });
  o.push({ id: "study_hard", label: `硬讀 ${name}`, minutes: 110, hint: "連讀兩小時不休息" });
  if (g.subjects.length > 1) o.push({ id: "switch", label: "換一科讀", minutes: 5 });
  o.push({ id: "phone", label: "滑手機", minutes: 20, hint: g.phoneUses >= 3 ? "已經滑過好幾次了" : "喘口氣" });
  if (g.body.sat < 70) o.push({ id: "eat", label: "吃點東西", minutes: 25 });
  if (g.coffees < 6) o.push({ id: "coffee", label: "泡咖啡", minutes: 10, hint: g.coffees >= 3 ? "手已經在抖了" : "提神" });
  if (g.cash >= 49 && g.coffees < 6) o.push({ id: "buy_drink", label: "下樓買提神飲料（49 元）", minutes: 25 });
  o.push({ id: "water", label: "喝水、伸展", minutes: 10 });
  o.push({ id: "window", label: "看窗外", minutes: 8 });
  if (!g.flags.helpedRoommate) o.push({ id: "help", label: "幫室友看一題", minutes: 20 });
  o.push({ id: "nap", label: "趴著瞇一下", minutes: 50 });
  if (at != null) {
    const until = Math.min(at - 1.2, 31.2);
    if (until > g.clock + 0.5) o.push({ id: "sleep_alarm", label: `去睡，鬧鐘設 ${clockLabel(until)}`, minutes: Math.round((until - g.clock) * 60) });
  }
  // 不讓任何行動跨過考試時間：時間不夠就只做得完一半
  if (at != null) {
    const cap = Math.max(0, (at - 0.25 - g.clock) * 60);
    for (const x of o) {
      if (x.id === "sleep_alarm") continue;
      if (x.minutes > cap) { x.cut = x.minutes; x.minutes = Math.round(cap); }
    }
  }
  return o.filter(x => x.minutes >= 3);
}

function examOptions(g, at) {
  const s = g.subjects.find(x => x.at + 24 === at && !g.results.some(r => r.name === x.name));
  const late = Math.max(0, Math.round((g.clock - at) * 60));
  const o = [];
  if (late <= LATE_LIMIT) o.push({ id: "exam_go", label: late ? `趕去考場（已遲到 ${late} 分）` : `進考場：${s.name}`, minutes: EXAM_MIN - late });
  else o.push({ id: "exam_locked", label: `遲到 ${late} 分，進不去了`, minutes: 5 });
  if (late + 20 <= LATE_LIMIT) o.push({ id: "exam_cram", label: "再抱佛腳 20 分鐘再進去", minutes: 20 });
  o.push({ id: "exam_skip", label: "不去了", minutes: 10 });
  return o;
}

/* ---------------- 做決定 ---------------- */

export function choose(g, id) {
  if (g.over) return g;
  const opt = options(g).find(o => o.id === id) || options(g)[0];
  if (!opt) { finish(g); return g; }
  if (!g.sim) g.snaps.push(snapshot(g));
  g.picks.push(opt.id);
  // 骰子只綁「第幾個決定」，不綁做了什麼。
  // 這樣「做了 X」跟「沒做 X」兩條線在同一步遇到的是同一批運氣
  // （各種事用不同的 stream，彼此還是獨立的），
  // 紅筆分數才量得到決定本身的影響，而不是在量運氣。
  const r = makeR(`${g.seed}/${g.picks.length - (g.luck0 ?? 0)}`);
  const mins = opt.minutes;

  const from = g.clock;

  if (opt.id.startsWith("exam")) { doExam(g, opt, r); return g; }

  switch (opt.id) {
    case "study": case "study_hard": doStudy(g, opt, r); break;
    case "switch":
      g.focusIdx = (g.focusIdx + 1) % Math.max(1, g.subjects.length);
      advance(g, h2(mins));
      say(g, `改讀「${g.subjects[g.focusIdx]?.name ?? "課本"}」。`);
      break;
    case "phone": doPhone(g, opt, r); break;
    case "eat": {
      B.eat(g.body, { sat: 42, load: 1.05 });
      advance(g, h2(mins));
      g.san = clamp(g.san + 5);
      say(g, "吃完了。胃暖起來，眼皮也跟著重。", "note");
      break;
    }
    case "coffee": {
      B.drinkCaffeine(g.body, 95); g.coffees++;
      advance(g, h2(mins));
      say(g, g.coffees >= 3 ? "第三杯了。手有點抖。" : "熱咖啡下肚，大概一小時後會最有效。", "note");
      break;
    }
    case "buy_drink": {
      g.cash -= 49; B.drinkCaffeine(g.body, 160); g.coffees++;
      advance(g, h2(mins));
      g.san = clamp(g.san + 4);
      say(g, `買了提神飲料。剩 ${g.cash} 元${g.cash < 55 ? "——明天早餐買不起了。" : "。"}`, g.cash < 55 ? "bad" : "note");
      break;
    }
    case "water": {
      B.drinkWater(g.body, 28); B.addStrain(g.body, -6);
      advance(g, h2(mins));
      say(g, "喝水、站起來拉一下背。");
      break;
    }
    case "window": {
      // 第一次最有用，一直看就只是在發呆
      g.windowUses = (g.windowUses ?? 0) + 1;
      advance(g, h2(mins));
      g.san = clamp(g.san + 4 * Math.pow(0.6, g.windowUses - 1));
      B.addStrain(g.body, -2);
      say(g, windowView(g));
      break;
    }
    case "help": {
      g.flags.helpedRoommate = true;        // 他早上會叫你：多一個鬧鐘
      advance(g, h2(mins));
      g.san = clamp(g.san + 5);
      say(g, "室友卡在你也卡過的那一題。講到一半，兩個人都懂了。他說：「明天我叫你。」");
      break;
    }
    case "nap": doSleep(g, h2(mins), r, true); break;
    case "sleep_alarm": doSleep(g, h2(mins), r, false); break;
    default: advance(g, h2(mins)); break;
  }

  miracleStep(g, opt.id, from);
  fireEvents(g, { asleep: opt.id === "sleep_alarm" || opt.id === "nap" });
  if (g.flags.helpedRoommate) checkMiracle(g, "help");     // 陪哭的室友坐一下也算幫過
  healthCheck(g, r);
  if (!g.over && nextExamAt(g) == null) finish(g);
  return g;
}

function doStudy(g, opt, r) {
  const hard = opt.id === "study_hard";
  const hours = h2(opt.minutes);
  const s = g.subjects[g.focusIdx % Math.max(1, g.subjects.length)];
  if (!s) { advance(g, hours); return; }
  const alert = B.alertness(g.body);
  const sanPenalty = g.san < 35 ? 12 : 0;
  const bonus = (g.secondWindUntil ?? 0) > g.clock ? 12 : 0;
  const noise = (g.noiseUntil ?? 0) > g.clock ? 8 : 0;
  const dark = (g.blackoutUntil ?? 0) > g.clock;
  if (dark) {
    advance(g, hours);
    say(g, "沒有電，手機照明看了幾頁就放棄。", "bad");
    return;
  }
  const res = L.study(s, {
    hours, alert: clamp(alert - sanPenalty - noise + bonus), strain: g.body.strain,
    music: g.music, r,
  });
  advance(g, hours);
  B.addStrain(g.body, hard ? 22 : 9);
  g.san = clamp(g.san - (hard ? 9 : 4));
  if (g.notes) s.ch.forEach(c => { c.known = Math.min(1, c.known + 0.01); });
  const p = L.progressView(s);
  say(g, res.stuck
    ? `${clockLabel(g.clock)}　卡在一題上，繞了快半小時才想通。進度 ${p.chapter}/${p.chapters} 章。`
    : `${clockLabel(g.clock)}　讀完一段，${s.name} 進度 ${p.chapter}/${p.chapters} 章。`,
    res.stuck ? "bad" : "note");
  if (s.covered >= s.chapters) checkMiracle(g, "study_last");
}

function doPhone(g, opt, r) {
  g.phoneUses++;
  const gainBase = 16 * Math.pow(0.62, g.phoneUses - 1);     // 越滑越沒用
  let mins = opt.minutes;
  const overshoot = chance(r, Math.min(0.75, 0.25 + 0.14 * g.phoneUses), "over");
  if (overshoot) mins += Math.round(range(r, 25, 95, "len"));
  advance(g, h2(mins));
  g.san = clamp(g.san + gainBase - (overshoot ? 4 : 0));
  say(g, overshoot
    ? `${clockLabel(g.clock)}　本來只想滑十分鐘，抬頭已經過了 ${mins} 分鐘。`
    : `${clockLabel(g.clock)}　滑了一下手機，腦袋鬆一點。`, overshoot ? "bad" : "note");
  if (g.pendingExtra && !g.known.extraExam) { g.known.extraExam = true; addExtra(g); say(g, "往上滑才看到：明天多一科。", "bad"); }
}

function doSleep(g, hours, r, isNap) {
  const plan = B.sleepPlan(g.body);
  const real = B.sleep(g.body, hours, g.clock);
  g.clock += hours;
  for (const s of g.subjects) L.consolidate(s, { sleptHours: real });
  g.san = clamp(g.san + (isNap ? 6 : 14 * Math.min(1, real / 5)));
  const alarms = 1 + (g.flags.helpedRoommate ? 1 : 0) + (g.extraAlarm ? 1 : 0);
  const p = B.oversleepP({ slept: real, caf: g.body.caf, alarms, alert: plan.alert });
  const miracleSaves = g.fate.miracle.reward === "noOversleep" && g.flags.miracle;
  if (!isNap && chance(r, p, "oversleep") && !miracleSaves) {
    const late = range(r, 0.3, 1.6, "late");
    advance(g, late);
    g.flags.overslept = true;
    say(g, `${clockLabel(g.clock)}　鬧鐘響過了，而你完全沒印象。遲了 ${Math.round(late * 60)} 分鐘。`, "bad");
  } else {
    say(g, isNap
      ? `趴了一下，醒來還是昏的（真正睡到 ${Math.round(real * 60)} 分鐘）。`
      : `${clockLabel(g.clock)}　醒來。躺了 ${Math.round(hours * 60)} 分鐘，真正睡到 ${Math.round(real * 60)} 分鐘。`, "note");
  }
}

/** 猝死與中暑：一定先警告，而且一個晚上最多賭一次。 */
function healthCheck(g, r) {
  if (g.flags.died) return;
  const b = g.body, f = g.fate;
  const strain = b.strain, alert = B.alertness(b);
  const cold = (g.cold ? 1 : 0) + Math.max(0, f.weather.tempDrop - 5) / 6;
  const hot = f.weather.hot ? 1 : 0;

  // 心臟：硬操 + 降溫 + 咖啡因 + 睡眠不足
  const heartMult = (strain / 55) * (1 + cold * 0.9) * (1 + b.caf / 320) * (1 + Math.max(0, 6 - b.sleepTotal) / 7);
  if (strain >= 68 && cold > 0.4 && !g.flags.healthWarning) {
    g.flags.healthWarning = true;
    say(g, "胸口悶了一下，心跳亂了兩拍。手是冰的。", "bad");
    return;
  }
  if (g.flags.healthWarning && !g.flags.riskRolled && strain >= 68) {
    g.flags.riskRolled = true;
    if (chance(r, pGame("suddenDeath", heartMult), "heart")) {
      g.flags.died = true;
      say(g, "再站起來的時候，眼前整片黑掉了。", "dead");
      finish(g);
      return;
    }
    say(g, "緩了一會兒，心跳慢慢回來了。該停了。", "note");
  }

  // 中暑：悶熱 + 沒喝水 + 操勞
  const heatMult = hot ? (1 + Math.max(0, 40 - b.water) / 22) * (1 + strain / 90) : 0;
  if (hot && b.water < 38 && !g.flags.heatWarning) {
    g.flags.heatWarning = true;
    say(g, "頭開始脹痛，汗卻停了。房間悶得像蒸籠。", "bad");
  } else if (g.flags.heatWarning && !g.flags.heatRolled && b.water < 32) {
    g.flags.heatRolled = true;
    if (chance(r, pGame("heatstroke", heatMult * 1.6), "heat")) {
      g.flags.heatstroke = true;
      B.addStrain(b, 25);
      advanceCapped(g, 1.5);     // 躺著也不能躺過考試：要讓你自己決定去不去
      say(g, "站起來的時候整個人軟掉。室友把你扶到冷氣房，灌了半瓶水。", "bad");
    }
  }
}

/** 這一步有沒有碰到今晚的奇蹟。from 是開始做的時間，g.clock 是做完的時間。 */
function miracleStep(g, id, from) {
  const w = g.fate.miracle.when;
  const during = w.from == null || (from <= w.to && g.clock >= w.from);
  if (w.action === "window" && id === "window" && during) checkMiracle(g, "window");
  if (w.action === "hot_drink" && id === "coffee" && during) checkMiracle(g, "hot_drink");
  if (w.action === "nophone") {
    // 那一小時裡滑了手機或睡掉了就沒有；撐過去之後，讀書的時候才發現
    if (["phone", "nap", "sleep_alarm"].includes(id) && from < w.to && g.clock > w.from) g.quietBroken = true;
    if (id.startsWith("study") && g.clock >= w.to && !g.quietBroken) checkMiracle(g, "nophone");
  }
}

function checkMiracle(g, action) {
  const m = g.fate.miracle;
  if (g.flags.miracle || m.when.action !== action) return;
  g.flags.miracle = true;
  g.san = clamp(g.san + 14);
  if (m.reward === "mastery") for (const s of g.subjects) s.ch.forEach(c => { c.known = Math.min(1, c.known + 0.08); });
  if (m.reward === "efficiency") g.secondWindUntil = g.clock + 2.5;
  if (m.reward === "health") B.addStrain(g.body, -25);
  say(g, `✦ ${m.label}：${m.note}`, "miracle");
}

/** 看窗外看到什麼：跟著時間和天氣走 */
function windowView(g) {
  if (g.windowUses > 3) return "還是同一扇窗。你只是不想回座位。";
  if (g.fate.weather.typhoon) return "雨是橫的，對面的招牌一直晃。你把窗戶又關緊一點。";
  if (g.clock < 24) return "對面大樓還亮著十幾盞燈。原來不是只有你。";
  if (g.clock < 28) return "路燈下面一個人都沒有。看了一會兒，眼睛沒那麼酸了。";
  if (g.clock < 30.5) return "天邊有一點點灰。最早的那班公車亮著燈開過去。";
  if (g.clock < 33) return "天亮了。樓下有人在遛狗，看起來昨晚有睡。";
  return "外面是很普通的一天，路上的人走得都不趕。";
}

/* ---------------- 考試 ---------------- */

function doExam(g, opt, r) {
  const at = nextExamAt(g);
  const s = g.subjects.find(x => x.at + 24 === at && !g.results.some(y => y.name === x.name));
  if (!s) { advance(g, h2(opt.minutes)); return g; }

  // 整晚沒看手機的人，到了考場才知道多一科
  if (g.pendingExtra && !g.known.extraExam) {
    g.known.extraExam = true; addExtra(g);
    if (!g.known.classOff) say(g, "走廊上有人問你下一科讀了沒。你才知道今天多一科。", "bad");
  }

  if (g.known.classOff) {                       // 停課或改期
    g.results.push({ name: s.name, score: null, postponed: true, credits: s.credits });
    say(g, g.known.later ? `${s.name} 後天才考。` : `${s.name} 因停課延期。`, "good");
    if (nextExamAt(g) == null) finish(g);
    return g;
  }

  if (opt.id === "exam_cram") {
    const alert = B.alertness(g.body);
    L.study(s, { hours: h2(20), alert, strain: g.body.strain, music: "none", r });
    advance(g, h2(20));
    say(g, "在走廊上又翻了 20 分鐘。", "note");
    return g;
  }
  if (opt.id === "exam_skip" || opt.id === "exam_locked") {
    advance(g, h2(opt.minutes));
    g.results.push({ name: s.name, score: 0, skipped: opt.id === "exam_skip", locked: opt.id === "exam_locked", credits: s.credits, questions: s.questions, difficulty: s.difficulty });
    say(g, opt.id === "exam_skip" ? `沒有去考 ${s.name}。` : `${s.name} 的考場已經關門了。`, "bad");
    g.san = clamp(g.san - 18);
    if (nextExamAt(g) == null) finish(g);
    return g;
  }

  // 真的進場
  const late = Math.max(0, (g.clock - at) * 60);
  const minutes = Math.max(10, EXAM_MIN - late);
  const alert = B.alertness(g.body);
  L.consolidate(s, { sleptHours: g.body.lastSlept ?? 0 });
  const m = L.mastery(s);
  const speed = L.writeSpeed({ alert, strain: g.body.strain });
  let difficulty = s.difficulty;
  if (g.hint) difficulty = Math.max(0, difficulty - 0.12);
  const out = L.examScore({ mastery: m, minutes, speed, questions: s.questions, difficulty, alert, r });
  g.results.push({
    name: s.name, score: out.score, credits: s.credits, mastery: Math.round(m * 100) / 100,
    alert, late: Math.round(late), minutes, questions: s.questions, written: out.written,
    difficulty: Math.round(difficulty * 100) / 100, hungry: g.body.sat < 25, extra: !!s.extra,
  });
  advance(g, h2(minutes) + 0.3);
  B.addStrain(g.body, 10);
  say(g, `${clockLabel(at)}　${s.name} 考完。${out.unwritten > 0 ? `有 ${out.unwritten} 題沒寫完。` : "全部寫完了。"}`, "exam");
  if (g.body.sat < 25) say(g, "寫到一半肚子叫，整排人都聽到。", "bad");
  if (nextExamAt(g) == null) finish(g);
  return g;
}

/* ---------------- 結束與成績單 ---------------- */

function finish(g) {
  if (g.over) return;
  g.over = true;
  g.phase = "done";
  if (!g.sim) g.report = buildReport(g, g.reportSalt ?? "");
}

function snapshot(g) {
  const { fate, log, snaps, report, ...rest } = g;
  return structuredClone({ ...rest, fateSeed: fate.seed });
}

function restore(g, snap) {
  const r = { ...structuredClone(snap), fate: g.fate, log: [], snaps: [], report: null, sim: true };
  delete r.fateSeed;
  return r;
}

/** 以目前狀態往下用「一般過法」推到底，回傳平均分（紅筆分數用）。 */
/**
 * 從這個狀態用「預設玩法」往下走到底，回傳平均分數。
 * tag 會換掉之後每個行動的骰子，命運（考哪幾科、會發生什麼事）不變。
 */
function rollout(state, tag = "") {
  const g = { ...structuredClone(state), sim: true, log: [], snaps: [], report: null };
  if (tag) g.seed = `${state.seed}/${tag}`;
  g.luck0 = g.picks.length;         // 兩條線都從「第 0 步」開始數運氣
  let guard = 0;
  while (!g.over && guard++ < 60) {
    const o = options(g);
    if (!o.length) break;
    const at = nextExamAt(g);
    let pick;
    if (at != null && g.clock >= at - 0.02) pick = o.find(x => x.id === "exam_go") || o[0];
    else if (g.clock >= 25.5 && o.some(x => x.id === "sleep_alarm")) pick = o.find(x => x.id === "sleep_alarm");
    else if (g.san < 30 && o.some(x => x.id === "phone")) pick = o.find(x => x.id === "phone");
    else if (g.body.sat < 25 && o.some(x => x.id === "eat")) pick = o.find(x => x.id === "eat");
    else pick = o.find(x => x.id === "study") || o[0];
    choose(g, pick.id);
  }
  return avgScore(g);
}

/**
 * 同一個命運、不同運氣各跑一次：回傳平均與標準差。
 * 平均＝這個決定大概帶你到哪；標準差＝這條路有多看運氣。
 */
function rolloutAvg(state, n = 9, salt = "") {
  const xs = [];
  for (let i = 0; i < n; i++) xs.push(rollout(state, `rw${salt}${i}`));
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const varr = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1);
  return { mean, sd: Math.sqrt(varr), n };
}

function avgScore(g) {
  const got = g.results.filter(r => r.score != null);
  if (!got.length) return 0;
  return got.reduce((a, x) => a + x.score, 0) / got.length;
}

const LABELS = {
  study: "讀書", study_hard: "硬讀", switch: "換科目", phone: "滑手機", eat: "吃東西",
  coffee: "咖啡", buy_drink: "提神飲料", water: "喝水伸展", music: "音樂", window: "看窗外",
  help: "幫室友", nap: "小睡", sleep_alarm: "去睡覺", exam_go: "進考場",
  exam_cram: "考前再翻", exam_skip: "棄考", exam_locked: "進不去",
};

function buildReport(g, salt = "") {
  const got = g.results.filter(r => r.score != null);
  const avg = avgScore(g);
  const graded = got.map(r => ({ ...r, ...L.gpaOf(r.score) }));
  const hoursStudied = g.subjects.reduce((a, s) => a + s.minutes, 0) / 60;
  const hoursSlept = g.body.sleepTotal - g.fate.startAlert.slept;

  // 每個決定的紅筆分數：做之前 vs 做之後，同一個命運往下推到底
  const decisions = [];
  let sanLow = 100, sanHigh = 0;
  for (let i = 0; i < g.snaps.length; i++) {
    const before = restore(g, g.snaps[i]);
    sanLow = Math.min(sanLow, before.san); sanHigh = Math.max(sanHigh, before.san);
    const base = rolloutAvg(before, 9, salt);
    const after = restore(g, g.snaps[i]);
    choose(after, g.picks[i]);
    const now = rolloutAvg(after, 9, salt);
    // 兩邊平均的差，跟這個差本身的誤差比一比：差贏不了誤差就是運氣，不給分數。
    const delta = now.mean - base.mean;
    const noise = Math.sqrt((now.sd ** 2 + base.sd ** 2) / now.n);
    decisions.push({
      i, t: before.clock, at: clockLabel(before.clock), id: g.picks[i],
      label: LABELS[g.picks[i]] ?? g.picks[i],
      delta: Math.round(delta * 10) / 10,
      noise: Math.round(noise * 10) / 10,
      luck: Math.abs(delta) <= noise,          // 這一步看不出差別，是運氣
      san: Math.round(before.san),
    });
  }
  sanLow = Math.min(sanLow, g.san); sanHigh = Math.max(sanHigh, g.san);

  // 別種過法：同一個命運，三種固定玩法
  const alternatives = [
    ["早睡", ["study", "study", "sleep_alarm"]],
    ["均衡", ["study", "phone", "study", "eat", "study", "sleep_alarm"]],
    ["通宵", ["study_hard", "coffee", "study_hard", "coffee", "study_hard", "study_hard"]],
  ].map(([name, plan]) => {
    const runs = [];
    for (let t = 0; t < 3; t++) {
      const sim = newGame({ seed: g.seed, sim: true });
      sim.seed = `${g.seed}/alt${t}`;              // 命運一樣，運氣不一樣
      let k = 0, guard = 0;
      while (!sim.over && guard++ < 60) {
        const o = options(sim);
        const at = nextExamAt(sim);
        let want = at != null && sim.clock >= at - 0.02 ? "exam_go" : plan[Math.min(k++, plan.length - 1)];
        const pick = o.find(x => x.id === want) || o.find(x => x.id === "study") || o[0];
        choose(sim, pick.id);
      }
      runs.push({ avg: avgScore(sim), gpa: L.gpa(sim.results.filter(r => r.score != null)), died: sim.flags.died });
    }
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    return {
      name,
      avg: Math.round(mean(runs.map(x => x.avg))),
      gpa: Math.round(mean(runs.map(x => x.gpa)) * 100) / 100,
      died: runs.filter(x => x.died).length >= 2,
    };
  });

  const baseline = decisions.length ? rolloutAvg(restore(g, g.snaps[0]), 5, salt).mean : avg;
  const noStudy = 100 * Math.pow(0.18, 1.3);                  // 完全沒讀的大概分數
  const effortReturn = Math.round(((avg - noStudy) / Math.max(0.5, hoursStudied)) * 10) / 10;

  const postponed = g.results.length > 0 && got.length === 0;
  const headline = g.flags.died ? "沒有明天的考試了"
    : postponed ? (g.known.later ? "考試是後天。你多了一天。" : "停課。明天的考試全部延期。")
    : got.length === 0 ? "你沒有走進任何一間考場。"
    : L.gpa(got) >= 3.7 ? "這一晚你賭對了。"
    : L.gpa(got) >= 2.7 ? "還行。至少沒有白熬。"
    : L.gpa(got) >= 1.7 ? "活下來了，分數有點痛。"
    : "明天開始還來得及。";

  return {
    seed: g.seed,
    died: g.flags.died,
    postponed,
    headline,
    subjects: graded,
    gpa: got.length ? L.gpa(got) : null,
    avg: Math.round(avg),
    hoursStudied: Math.round(hoursStudied * 10) / 10,
    hoursSlept: Math.round(Math.max(0, hoursSlept) * 10) / 10,
    phoneUses: g.phoneUses,
    coffees: g.coffees,
    cash: g.cash,
    sanLow: Math.round(sanLow), sanHigh: Math.round(sanHigh), sanEnd: Math.round(g.san),
    strain: Math.round(g.body.strain),
    overslept: g.flags.overslept,
    miracle: g.flags.miracle ? g.fate.miracle : null,
    missedMiracle: g.flags.miracle ? null : g.fate.miracle,
    events: g.eventsFired,
    decisions,
    best: decisions.slice().sort((a, b) => b.delta - a.delta)[0] ?? null,
    worst: decisions.slice().sort((a, b) => a.delta - b.delta)[0] ?? null,
    alternatives,
    baseline: Math.round(baseline),
    effortReturn,
    classOff: !!g.known.classOff,
  };
}

/** 音樂是設定，不是行動：不花時間，隨時可以切。 */
export function setMusic(g, mode) {
  g.music = ["none", "lyrics", "instrumental"].includes(mode) ? mode : "none";
  g.musicChanges = (g.musicChanges ?? 0) + 1;
  return g;
}

/** 重播用：狀態的指紋。 */
export function stateHash(g) {
  const key = JSON.stringify({
    clock: Math.round(g.clock * 100), san: Math.round(g.san), cash: g.cash,
    sat: Math.round(g.body.sat), caf: Math.round(g.body.caf), strain: Math.round(g.body.strain),
    m: g.subjects.map(s => Math.round(L.mastery(s) * 1000)),
    results: g.results.map(r => r.score), picks: g.picks,
  });
  let h = 0;
  for (let i = 0; i < key.length; i++) { h = (Math.imul(h, 31) + key.charCodeAt(i)) >>> 0; }
  return h.toString(16);
}

/** 用另一批運氣重算一次成績單（測試用：同一局的判讀應該差不多）。 */
export function reReport(g, salt) { return buildReport(g, salt); }

export { nextExamAt, avgScore, LABELS };
