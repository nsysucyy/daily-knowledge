#!/usr/bin/env node
// 平衡測試：用幾種玩法各跑幾千晚，看結果合不合理。
// 用法：node tools/balance.mjs [幾晚]
import * as E from "../static/night/engine.js";
import * as L from "../static/night/learn.js";

const N = Number(process.argv[2] || 2000);
// 讀書前先挑進度最落後的那一科（真人會這樣做）
const focusWorst = g => {
  let best = 0, lo = 9;
  g.subjects.forEach((s, i) => { const c = s.covered / s.chapters; if (c < lo) { lo = c; best = i; } });
  return best;
};
const POLICIES = {
  "一直硬讀": g => "study_hard",
  "讀到天亮": g => (g.clock < 32 ? "study" : "study"),
  "均衡（讀、休息、睡）": g => {
    if (g.clock >= 25.5) return "sleep_alarm";
    if (g.san < 45) return "phone";
    if (g.body.sat < 30) return "eat";
    return "study";
  },
  "早睡": g => (g.clock >= 23.5 ? "sleep_alarm" : "study"),
  "直接睡": g => "sleep_alarm",
  "早睡、先幫室友": g => (!g.flags.helpedRoommate ? "help" : g.clock >= 23.5 ? "sleep_alarm" : "study"),
  "早睡、一直看窗外": g => (g.clock >= 23.5 ? "sleep_alarm" : g.picks.at(-1) === "window" ? "study" : "window"),
  "一直滑手機": g => "phone",
  "咖啡續命": g => (g.coffees < 4 && g.clock > 23 ? "coffee" : "study_hard"),
  "亂按": (g, r) => { const o = E.options(g); return o[Math.floor(r() * o.length)].id; },
};

const pct = (a, b) => (100 * a / b).toFixed(1) + "%";
const q = (xs, p) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.floor(s.length * p)] ?? 0; };

console.log(`每種玩法 ${N} 晚\n`);
console.log("玩法".padEnd(22), "GPA中位", "平均分", "死亡", "睡過頭", "棄考", "奇蹟", "讀書h", "睡眠h");
const rows = [];
for (const [name, policy] of Object.entries(POLICIES)) {
  const gpas = [], avgs = [], hs = [], ss = [];
  let died = 0, over = 0, skip = 0, miracle = 0, heat = 0, off = 0;
  for (let i = 0; i < N; i++) {
    let s = 1234567 + i;
    const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const g = E.newGame({ seed: "bal-" + i, sim: true });
    let guard = 0;
    while (!g.over && guard++ < 80) {
      if (g.subjects.length > 1) g.focusIdx = focusWorst(g);
      const want = policy(g, rnd);
      const o = E.options(g);
      const at = E.nextExamAt(g);
      const pick = (at != null && g.clock >= at - 0.25)
        ? (o.find(x => x.id === "exam_go") || o[0])
        : (o.find(x => x.id === want) || o.find(x => x.id === "study") || o[0]);
      E.choose(g, pick.id);
    }
    const got = g.results.filter(r => r.score != null);
    gpas.push(L.gpa(got)); avgs.push(E.avgScore(g));
    hs.push(g.subjects.reduce((a, x) => a + x.minutes, 0) / 60);
    ss.push(Math.max(0, g.body.sleepTotal - g.fate.startAlert.slept));
    if (g.flags.died) died++;
    if (g.flags.overslept) over++;
    if (g.results.some(r => r.skipped || r.locked)) skip++;
    if (g.flags.miracle) miracle++;
    if (g.flags.heatstroke) heat++;
    if (g.known.classOff) off++;
  }
  const row = { name, gpa: q(gpas, .5), avg: avgs.reduce((a, b) => a + b, 0) / N, died, over, skip, miracle, heat, off,
    h: hs.reduce((a, b) => a + b, 0) / N, s: ss.reduce((a, b) => a + b, 0) / N,
    gpa10: q(gpas, .1), gpa90: q(gpas, .9) };
  rows.push(row);
  console.log(name.padEnd(20), String(row.gpa).padStart(6), row.avg.toFixed(1).padStart(7),
    pct(died, N).padStart(6), pct(over, N).padStart(7), pct(skip, N).padStart(6),
    pct(miracle, N).padStart(6), row.h.toFixed(1).padStart(6), row.s.toFixed(1).padStart(6));
}
console.log("\n中暑／停課：", rows.map(r => `${r.name} 中暑${pct(r.heat, N)}`).join("　"));
console.log("GPA 十分位–九十分位：");
for (const r of rows) console.log("  ", r.name.padEnd(20), `${r.gpa10} – ${r.gpa90}`);
