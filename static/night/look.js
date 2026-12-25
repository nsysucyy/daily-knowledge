// 畫面的規則：時間 → 窗外顏色、選項 → 人的動作、事件 → 特效。
// 這裡只有算式，沒有 three.js，所以可以單獨測。

export const POSES = ["study", "phone", "eat", "drink", "sleep", "window",
  "stretch", "walk", "exam", "collapse", "gone"];

/* 窗外的顏色。clock 是「21 點起算」的時鐘：21=當晚九點、33=隔天九點。 */
const SKY = [
  { h: 21, sky: "#141f36", glow: "#2a3a5c", amb: 0.22 },   // 21:00 剛入夜
  { h: 24, sky: "#0d1526", glow: "#1d2840", amb: 0.17 },   // 00:00
  { h: 28, sky: "#080f1c", glow: "#131c2e", amb: 0.12 },   // 04:00 最暗最冷
  { h: 29.5, sky: "#2a2a46", glow: "#6b4a5a", amb: 0.26 }, // 05:30 天要亮
  { h: 30.5, sky: "#8a6a72", glow: "#ff9f5a", amb: 0.48 }, // 06:30 日出
  { h: 32, sky: "#bcd0e2", glow: "#ffe6bd", amb: 0.78 },   // 08:00
  { h: 34, sky: "#cfe0ef", glow: "#fff4dd", amb: 0.95 },   // 10:00
  { h: 39, sky: "#c6daee", glow: "#fff0cf", amb: 0.92 },   // 15:00
  { h: 42, sky: "#d8c9b4", glow: "#ffd9a0", amb: 0.8 },    // 18:00 傍晚
];

const rgb = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
const toHex = v => "#" + v.map(x => Math.max(0, Math.min(255, Math.round(x)))
  .toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t);

/** 亮度（0–255），測試和畫面都用它判斷明暗 */
export function lum(hex) {
  const [r, g, b] = rgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 往灰色靠：t=1 完全沒有顏色 */
function desaturate(v, t) {
  const g = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  return v.map(x => x + (g - x) * t);
}

/**
 * 窗外的顏色。
 * @param {number} clock 21 起算的時鐘
 * @param {{rain?:number, typhoon?:boolean, cloud?:number}} w 天氣
 * @returns {{sky:string, glow:string, amb:number}} 天空色、光的顏色、環境亮度
 */
export function windowColor(clock, w = {}) {
  const c = Math.max(SKY[0].h, Math.min(SKY.at(-1).h, clock));
  let i = 0;
  while (i < SKY.length - 2 && SKY[i + 1].h < c) i++;
  const a = SKY[i], b = SKY[i + 1];
  const t = (c - a.h) / (b.h - a.h);
  let sky = mix(a.sky, b.sky, t);
  let glow = mix(a.glow, b.glow, t);
  let amb = a.amb + (b.amb - a.amb) * t;

  const rain = w.typhoon ? 1 : Math.max(0, Math.min(1, w.rain ?? 0));
  const cloud = Math.max(0, Math.min(1, w.cloud ?? rain));
  if (cloud > 0) {
    // 雲和雨會把顏色洗掉，也會變暗；但夜裡本來就沒什麼顏色，所以按亮度加權
    const strength = cloud * 0.75;
    sky = desaturate(sky, strength).map(x => x * (1 - cloud * 0.18));
    glow = desaturate(glow, strength * 0.6).map(x => x * (1 - cloud * 0.12));
    amb *= 1 - cloud * 0.3;
  }
  if (w.typhoon) {
    sky = sky.map(x => x * 0.72);
    glow = glow.map(x => x * 0.8);
    amb *= 0.72;
  }
  return { sky: toHex(sky), glow: toHex(glow), amb: Math.round(amb * 1000) / 1000 };
}

/* 選項 → 人在做什麼 */
const POSE_BY_OPTION = {
  study: "study", study_hard: "study", switch: "study", help: "study",
  phone: "phone",
  eat: "eat",
  coffee: "drink", buy_drink: "walk", water: "drink",
  window: "window",
  nap: "sleep", sleep_alarm: "sleep",
  exam_go: "exam", exam_cram: "study", exam_locked: "window", exam_skip: "walk",
};

/** 選項 id → 場景裡的動作（不認得的就當作在讀書） */
export function poseFor(optionId) {
  return POSE_BY_OPTION[optionId] || "study";
}

/** 燈光：停電全黑；天亮之後日光燈可以關小 */
export function lightPlan({ clock = 21, blackout = false, lampOn = true, weather = {} } = {}) {
  if (blackout) return { lamp: 0, ceiling: 0, amb: 0.04, screen: 0 };
  const k = windowColor(clock, weather);
  return {
    lamp: lampOn ? 1.9 : 0,
    // 夜裡房間要暗，檯燈才看得出來；天亮以後日光燈可以關掉
    ceiling: Math.max(0.04, 0.4 - k.amb * 0.42),
    amb: 0.06 + k.amb * 0.5,
    window: k.amb * 1.35,
    screen: 0,
  };
}

/* 事件 → 畫面特效。沒寫的事件就沒有特效。 */
const EFFECTS = {
  quake: { shake: 1.2, sound: "quake" },
  quake_books: { shake: 0.5 },
  quake_group: { shake: 0.2 },
  blackout: { blackout: true },
  blackout_candle: { blackout: true, candle: true },
  fire_drill: { flash: true, sound: "alarm" },
  drill_friend: { flash: false, walk: true },
  typhoon_off: { confetti: true },
  wifi_dead: { glitch: true },
  phone_1pct: { glitch: true },
  cat_keyboard: { shake: 0.15, cat: true },
  pigeon: { pigeon: true },
  pigeon_return: { pigeon: true },
  construction: { shake: 0.1 },
  garbage_truck: { sound: "garbage" },
  dream_answer: { dream: true },
  receipt_win: { confetti: true },
  laptop_alive: { glitch: true },
  chair_broke: { shake: 0.3 },
};

/** 事件卡 id → 畫面要做什麼（普通事件回空物件） */
export function effectFor(eventId) {
  return EFFECTS[eventId] ? { ...EFFECTS[eventId] } : {};
}

/* ---------- 考卷的版面 ---------- */

/** 題號：1 → 一、21 → 二十一（到九十九，一個晚上用不完） */
export function cn(n) {
  const D = "一二三四五六七八九";
  if (n > 99) return String(n);
  const t = Math.floor(n / 10), o = n % 10;
  return (t > 1 ? D[t - 1] : "") + (t ? "十" : "") + (o ? D[o - 1] : "");
}

/**
 * 選項怎麼排，才能一個畫面看完：一列 6 欄。
 * 讀書的兩個各佔半列，其他一列三個，最後一列補滿不留洞。
 * 選項很少的時候（考場門口）字比較長，一列一個。
 * @returns {number[]} 每個選項佔幾欄
 */
export function choiceSpans(ids) {
  if (ids.length <= 4) return ids.map(() => 6);
  const out = ids.map(id => (id === "study" || id === "study_hard" ? 3 : 2));
  const last = out.length - 1;
  const rem = (6 - out.reduce((a, b) => a + b, 0) % 6) % 6;
  // 剩兩格：兩個小的各分一半。「去睡」的字比較長，整格給它
  if (rem === 2 && ids[last] !== "sleep_alarm") { out[last - 1]++; out[last]++; }
  else out[last] += rem;
  return out;
}
