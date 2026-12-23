import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../static/night/engine.js";
import * as L from "../static/night/learn.js";

// 把「哪種玩法比較好」鎖起來：以後改數值不能把這個順序弄反。
const POLICIES = {
  早睡: g => (g.clock >= 23.5 ? "sleep_alarm" : "study"),
  均衡: g => (g.clock >= 25.5 ? "sleep_alarm" : g.san < 45 ? "phone" : g.body.sat < 30 ? "eat" : "study"),
  通宵硬讀: () => "study_hard",
  直接睡: () => "sleep_alarm",
  一直滑手機: () => "phone",
};

function run(policy, n = 150) {
  let total = 0, gpas = [], died = 0, warned = 0;
  for (let i = 0; i < n; i++) {
    const g = E.newGame({ seed: "bt-" + i, sim: true });
    let guard = 0;
    while (!g.over && guard++ < 120) {
      if (g.subjects.length > 1) {
        let lo = 9, best = 0;
        g.subjects.forEach((s, k) => { const c = s.covered / s.chapters; if (c < lo) { lo = c; best = k; } });
        g.focusIdx = best;
      }
      const o = E.options(g), at = E.nextExamAt(g);
      const want = (at != null && (at - 0.25 - g.clock) * 60 < 3) ? "exam_go" : policy(g);
      E.choose(g, (o.find(x => x.id === want) || o.find(x => x.id === "study") || o[0]).id);
    }
    total += E.avgScore(g);
    gpas.push(L.gpa(g.results.filter(r => r.score != null)));
    if (g.flags.died) died++;
    if (g.flags.healthWarning) warned++;
  }
  gpas.sort((a, b) => a - b);
  return { avg: total / n, gpaMid: gpas[Math.floor(n / 2)], died: died / n, warned: warned / n };
}

const R = Object.fromEntries(Object.entries(POLICIES).map(([k, p]) => [k, run(p)]));

test("睡飽又讀書的人考得最好", () => {
  assert.ok(R.早睡.avg > R.通宵硬讀.avg + 8, `早睡 ${R.早睡.avg.toFixed(1)} vs 通宵 ${R.通宵硬讀.avg.toFixed(1)}`);
  assert.ok(R.早睡.avg > R.一直滑手機.avg + 20, `早睡 ${R.早睡.avg.toFixed(1)} vs 滑手機 ${R.一直滑手機.avg.toFixed(1)}`);
  assert.ok(R.均衡.avg > R.直接睡.avg + 5, `均衡 ${R.均衡.avg.toFixed(1)} vs 直接睡 ${R.直接睡.avg.toFixed(1)}`);
});

test("讀了書就不會白讀：通宵也比完全不讀好", () => {
  assert.ok(R.通宵硬讀.avg > R.一直滑手機.avg + 10, `通宵 ${R.通宵硬讀.avg.toFixed(1)} vs 滑手機 ${R.一直滑手機.avg.toFixed(1)}`);
});

test("好好玩的人拿得到 C 以上，不是每次都當掉", () => {
  assert.ok(R.早睡.gpaMid >= 2.0, `早睡 GPA 中位數 ${R.早睡.gpaMid}`);
  assert.ok(R.均衡.gpaMid >= 1.7, `均衡 GPA 中位數 ${R.均衡.gpaMid}`);
  assert.ok(R.早睡.avg >= 55 && R.早睡.avg <= 92, `早睡平均 ${R.早睡.avg.toFixed(1)}`);
});

// 猝死是罕見事件，樣本太小會時好時壞：單獨多跑幾百晚再看。
const DEATH = run(POLICIES.通宵硬讀, 600);

test("死亡率：硬操的人才有風險，而且不會動不動就死", () => {
  assert.ok(DEATH.died > 0, "一直硬操完全不會出事也不對");
  assert.ok(DEATH.died < 0.05, `通宵死亡率 ${DEATH.died}`);
  assert.ok(R.早睡.died < 0.03, `早睡死亡率 ${R.早睡.died}`);
});

test("會先給警告：倒下之前身體一定先講過話", () => {
  assert.ok(DEATH.warned > DEATH.died * 3, `警告 ${DEATH.warned} / 死 ${DEATH.died}`);
  assert.ok(DEATH.warned > 0.05, `硬操整晚只有 ${(DEATH.warned * 100).toFixed(1)}% 的人收到警告`);
});
