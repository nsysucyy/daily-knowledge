import test from "node:test";
import assert from "node:assert/strict";
import { plan, RULES, buildBody } from "../static/night/coach.js";
import * as B from "../static/night/body.js";

// 23:30 的人，明天 9 點跟 13 點各一科
const base = () => ({
  now: 23.5,
  exams: [{ at: 33, name: "離散數學" }, { at: 37, name: "計算機組織" }],
  body: B.newBody({ now: 23.5, woke: 8, slept: 6 }),
});

test("建議睡覺：一定在第一科之前醒，而且留緩衝", () => {
  const p = plan(base());
  assert.ok(p.sleep, "應該要建議睡覺");
  assert.ok(p.sleep.to <= 33 - RULES.wakeBufferH,
    `${p.sleep.to} 太晚起，第一科 33 點`);
  assert.ok(p.sleep.from >= 23.5, "不能建議睡在過去");
});

test("時間不夠睡滿就建議睡 90 分鐘的倍數，而且講原因", () => {
  const p = plan({ ...base(), now: 29 });          // 凌晨 5 點才問
  assert.ok(p.sleep, "還是要睡");
  const cycles = p.sleep.hours / 1.5;
  assert.ok(Math.abs(cycles - Math.round(cycles)) < 0.02,
    `睡 ${p.sleep.hours} 小時不是 90 分鐘的倍數`);
  assert.ok(p.sleep.why.includes("週期") || p.sleep.why.includes("90"), p.sleep.why);
});

test("咖啡建議的時間真的會讓考試時咖啡因更高", () => {
  const s = base();
  const p = plan(s);
  assert.ok(p.coffee.length > 0, "總要有一杯");
  const c = p.coffee[0];
  const with_ = B.newBody({ now: s.now, woke: 8, slept: 6 });
  with_.doses.push({ t: c.at, mg: c.mg });
  const before = B.cafAt(s.body, 33);
  assert.ok(B.cafAt(with_, 33) > before + 20, "考試的時候咖啡因要在高點");
});

test("咖啡不會建議在睡前太近，也不會超過一天的上限", () => {
  const p = plan(base());
  const total = p.coffee.reduce((a, c) => a + c.mg, 0);
  assert.ok(total <= RULES.dailyCaffeineMg, `一天建議了 ${total} 毫克`);
  if (p.sleep) {
    for (const c of p.coffee) {
      const gap = p.sleep.from - c.at;
      assert.ok(gap <= 0 || gap >= RULES.caffeineBeforeSleepH,
        `${c.at} 的咖啡離睡覺只有 ${gap.toFixed(1)} 小時`);
    }
  }
});

test("吃飯建議不會讓考試正好落在飯後最想睡的那一段", () => {
  const s = base();
  const p = plan(s);
  assert.ok(p.meal.length > 0, "要吃東西");
  const b = B.newBody({ now: s.now, woke: 8, slept: 6 });
  for (const m of p.meal) b.meals.push({ t: m.at, load: m.load ?? 1 });
  // 飯後凹陷最深是 17 分（吃完約一小時）。考試時要明顯過了那個峰值。
  const dipAtExam = B.foodDip(b, 33);
  assert.ok(dipAtExam < 10, `考試時還在飯後凹陷 ${dipAtExam}`);
  for (const m of p.meal) {
    const e = p.exams.find(x => x.at > m.at);
    if (e) assert.ok(e.at - m.at >= 1.5, `${m.at} 吃，${e.at} 就考，太近了`);
  }
});

test("清醒度曲線從現在畫到最後一科，時間是遞增的", () => {
  const s = base();
  const p = plan(s);
  assert.ok(p.curve.length > 10);
  assert.ok(p.curve[0].h <= s.now + 0.01);
  assert.ok(p.curve.at(-1).h >= 37);
  for (let i = 1; i < p.curve.length; i++) assert.ok(p.curve[i].h > p.curve[i - 1].h);
  for (const pt of p.curve) assert.ok(pt.alert >= 0 && pt.alert <= 100, `清醒度 ${pt.alert}`);
});

test("照建議走，考試時會比不睡硬撐清醒", () => {
  const s = base();
  const p = plan(s);
  const followed = p.curve.find(x => x.h >= 33).alert;
  const awake = B.newBody({ now: s.now, woke: 8, slept: 6 });
  B.stayAwake(awake, 33 - s.now, s.now);
  assert.ok(followed > B.alertness(awake, 33) + 5,
    `照建議 ${followed}，硬撐 ${B.alertness(awake, 33)}`);
});

test("每一條建議都說得出理由", () => {
  const p = plan(base());
  for (const item of [...p.coffee, ...p.meal, ...(p.sleep ? [p.sleep] : [])]) {
    assert.ok(item.why && item.why.length > 4, JSON.stringify(item));
  }
});

test("考試已經過去就不再給建議", () => {
  const p = plan({ ...base(), now: 38 });
  assert.equal(p.sleep, null);
  assert.equal(p.coffee.length, 0);
  assert.ok(p.done, "要標成結束了");
});

test("照紀錄重建身體：喝過的、吃過的、睡過的都要算進去", () => {
  const s = {
    startedAt: 22, woke: 7, slept: 5,
    acts: [
      { t: 22.5, kind: "coffee", mg: 95 },
      { t: 23.5, kind: "meal", load: 1 },
      { t: 25, kind: "sleep", hours: 5 },
    ],
  };
  const b = buildBody(s, 31);
  assert.ok(B.cafAt(b, 31) < 95, "咖啡因會代謝掉");
  assert.ok(b.sleepTotal > s.slept, "睡過的要加上去");
  assert.ok(b.awake < 2, `睡醒後醒著 ${b.awake} 小時`);
  assert.ok(Math.abs(b.t - 31) < 0.01, `身體的時間 ${b.t}`);
});

test("重建身體：還沒做的事不會先算進去", () => {
  const s = { startedAt: 22, woke: 7, slept: 7, acts: [{ t: 26, kind: "coffee", mg: 95 }] };
  const b = buildBody(s, 23);
  assert.equal(B.cafAt(b, 23), 0, "還沒喝的咖啡不算");
});
