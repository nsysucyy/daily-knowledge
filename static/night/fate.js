// 命運：一個種子決定「跟玩家選擇無關的事」——天氣、考幾科、難度、
// 事件會在幾點發生、AI 額度、今晚的奇蹟。
//
// 分開的用意：同一個晚上可以用不同的玩法重來比較（成績單的「別種過法」）。

import { makeR, draw, chance, range, int, pick, gauss, shuffle } from "./rng.js?v=5";
import { REAL, nightly, TYPHOON_RULE } from "./world.js?v=5";
import { schedule, byId } from "./events.js?v=5";

export const HOURS = Array.from({ length: 13 }, (_, i) => 21 + i);   // 21:00 → 隔天 9:00
export const EXAM_TIMES = [9, 13, 18, 20];     // 最多三科，第四格留給臨時加考，不能撞時間

const SUBJECTS = [
  { name: "離散數學", kind: "math", chapters: 7 },
  { name: "線性代數", kind: "math", chapters: 6 },
  { name: "資料結構", kind: "code", chapters: 6 },
  { name: "機率與統計", kind: "math", chapters: 8 },
  { name: "計算機組織", kind: "memo", chapters: 8 },
  { name: "文化差異與倫理", kind: "memo", chapters: 5 },
  { name: "電磁學", kind: "math", chapters: 7 },
  { name: "作業系統", kind: "memo", chapters: 7 },
];

/** 天氣型態 */
const WEATHER = [
  { id: "clear", label: "晴", base: 22, swing: 7, rain: 0.05 },
  { id: "cloudy", label: "多雲", base: 21, swing: 4, rain: 0.2 },
  { id: "rain", label: "雨", base: 19, swing: 2, rain: 0.8 },
  { id: "cold", label: "強烈大陸冷氣團", base: 12, swing: 6, rain: 0.3, cold: true },
  { id: "muggy", label: "悶熱", base: 29, swing: 3, rain: 0.25, hot: true },
  { id: "typhoon", label: "颱風接近", base: 24, swing: 2, rain: 0.95, typhoon: true },
];

export function rollFate(seed, opts = {}) {
  const r = makeR(seed);

  // 考幾科：1 科 45%、2 科 38%、3 科 17%
  const u = draw(r, "count");
  const n = u < 0.45 ? 1 : u < 0.83 ? 2 : 3;
  const chosen = shuffle(r, SUBJECTS, "subjects").slice(0, n + 1);
  const exams = chosen.slice(0, n).map((s, i) => ({
    ...s,
    at: EXAM_TIMES[i],
    questions: int(r, 6, 14, "q" + i),
    baseKnown: Math.round(range(r, 0.15, 0.5, "base" + i) * 100) / 100,   // 整學期累積的底子
    difficulty: Math.round(draw(r, "diff" + i) * 100) / 100,   // 各科獨立
    credits: pick(r, [2, 3, 3, 3, 4], "cr" + i),
  }));

  // 天氣
  const w = pick(r, WEATHER, "weather");
  const forecast = HOURS.map((h, i) => {
    const night = Math.cos(((h % 24) - 15) / 24 * 2 * Math.PI);   // 15 點最熱
    const tempReal = Math.round((w.base + w.swing * night + gauss(r, 0, 1.1, "t" + i)) * 10) / 10;
    const rainReal = Math.min(1, Math.max(0, w.rain + gauss(r, 0, 0.15, "rr" + i)));
    return {
      hour: h,
      tempReal,
      // 預報：大致準，但會偏，而且離現在越遠越不準
      tempShown: Math.round((tempReal + gauss(r, 0, 0.6 + 0.18 * i, "ts" + i)) * 10) / 10,
      rainReal,
      rainShown: Math.round(Math.min(1, Math.max(0, rainReal + gauss(r, 0, 0.12 + 0.03 * i, "rs" + i))) * 20) / 20,
      label: w.label,
    };
  });
  // 降溫幅度：半夜比晚上低多少
  const dropAt = forecast.reduce((lo, f) => Math.min(lo, f.tempReal), 99);
  const tempDrop = Math.max(0, forecast[0].tempReal - dropAt);

  // 停課：颱風天才有機會；照規定在前一晚 19–22 點或凌晨 4:30 前公布
  let classOff = null;
  if (w.typhoon && chance(r, 0.72, "typhoonOff")) {
    classOff = chance(r, 0.55, "typhoonWhen")
      ? { at: range(r, TYPHOON_RULE.eveningFrom, TYPHOON_RULE.eveningTo, "offAt"), kind: "evening" }
      : { at: 24 + TYPHOON_RULE.dawnBy - range(r, 0, 0.5, "offAt2"), kind: "dawn" };
  }

  // 今晚會發生哪些事（事件卡在 events.js，含連鎖反應）
  const events = schedule(r, { drama: opts.drama ?? 1 }).map(e => ({
    ...e,
    strength: Math.round(draw(r, "st_" + e.id) * 100) / 100,
  }));

  const extraExam = events.find(e => e.id === "extra_exam")
    ? { ...chosen[n], at: EXAM_TIMES[n], questions: int(r, 6, 12, "qx"),
        baseKnown: Math.round(range(r, 0.1, 0.35, "basex") * 100) / 100,
        difficulty: Math.round(draw(r, "diffx") * 100) / 100, credits: 2, extra: true }
    : null;

  // AI 額度：看不到的剩餘次數
  const aiQuota = int(r, 6, 30, "quota");
  // AI 有機會講錯而你不知道
  const aiWrongRate = range(r, 0.05, 0.3, "aiwrong");

  // 今晚的奇蹟
  // （悶熱的晚上沒有「最冷的時候」，不出熱飲那一種）
  const miracle = pick(r, MIRACLES.filter(m => !(w.hot && m.id === "warm_drink")), "miracle");

  return {
    seed, exams, extraExam, weather: { ...w, tempDrop }, forecast, classOff, events,
    aiQuota, aiWrongRate, miracle,
    cash: int(r, 75, 110, "cash"),
    startAlert: { woke: Math.round(range(r, 7, 10.5, "woke") * 2) / 2, slept: Math.round(range(r, 4.5, 8, "slept") * 2) / 2 },
  };
}

/**
 * 每晚一個奇蹟：要在對的時間做對的事才遇得到。
 * clue 是開場給的線索：要模糊，不能直接講出做什麼、幾點（測試會擋）；hint 是考完才講的答案。
 * action 由 engine.js 的 miracleStep 判斷；新增一種就要在那裡加，並在 tests/miracle.test.mjs 補一題。
 */
export const MIRACLES = [
  { id: "dawn_window", label: "凌晨的那道光", clue: "有些光，只有還醒著的人看得到。",
    hint: "天還沒亮的時候往窗外看",
    when: { from: 28, to: 30.5, action: "window" }, reward: "san", note: "看到整座城市只有你還醒著。" },
  { id: "right_guess", label: "考古題的最後一頁", clue: "聽說答案都寫在最後一頁。",
    hint: "讀到最後一章還撐著",
    when: { action: "study_last" }, reward: "mastery", note: "最後一頁剛好就是明天的第一大題。" },
  { id: "kind_roommate", label: "有人幫你叫起床", clue: "今晚你對誰好，明天他會記得。",
    hint: "睡前先幫過室友一次",
    when: { action: "help" }, reward: "noOversleep", note: "室友記得你明天有考試。" },
  { id: "quiet_hour", label: "最安靜的那小時", clue: "夜最深的時候，螢幕暗著比較好。",
    hint: "半夜兩點到三點醒著，而且不要碰手機",
    when: { from: 26, to: 27, action: "nophone" }, reward: "efficiency", note: "整個世界安靜到只剩筆的聲音。" },
  { id: "warm_drink", label: "剛好還熱著", clue: "越冷的時候，越需要手上有點熱的。",
    hint: "半夜最冷的那幾個小時，泡一杯熱的",
    when: { from: 26, to: 30, action: "hot_drink" }, reward: "health", note: "手回暖的那一刻，心跳也穩下來。" },
];

export const WEATHER_TYPES = WEATHER;
export const SUBJECT_POOL = SUBJECTS;
