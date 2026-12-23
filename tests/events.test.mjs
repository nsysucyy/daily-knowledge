import test from "node:test";
import assert from "node:assert/strict";
import { CARDS, schedule, byId } from "../static/night/events.js";
import { makeR } from "../static/night/rng.js";

test("每張事件卡都有文字、效果、權重，而且不會印出 undefined", () => {
  assert.ok(CARDS.length >= 35, `只有 ${CARDS.length} 張`);
  const ids = new Set();
  for (const c of CARDS) {
    assert.ok(c.id && !ids.has(c.id), `id 重複或缺少：${c.id}`);
    ids.add(c.id);
    assert.ok(typeof c.text === "string" && c.text.length > 6, `${c.id} 文字太短`);
    assert.ok(!/undefined|NaN/.test(c.text), `${c.id} 文字有 undefined`);
    // 權重 0 = 只會由連鎖引出，不會自己發生
    assert.ok(typeof c.weight === "number" && c.weight >= 0, `${c.id} 權重`);
    if (c.weight === 0) assert.ok(CARDS.some(o => [].concat(o.then ?? []).some(t => t.id === c.id)), `${c.id} 權重 0 又沒人引出它`);
    assert.ok(!c.apply || typeof c.apply === "function");
    if (c.then) for (const t of [].concat(c.then)) assert.ok(byId(t.id), `${c.id} 的後續 ${t.id} 不存在`);
  }
});

test("一個晚上排 3 到 9 件事，照時間排好", () => {
  for (let i = 0; i < 300; i++) {
    const list = schedule(makeR("sch" + i), { drama: 1 });
    assert.ok(list.length >= 3 && list.length <= 9, `${list.length} 件`);
    for (let k = 1; k < list.length; k++) assert.ok(list[k].at >= list[k - 1].at, "沒照時間排");
    for (const e of list) assert.ok(e.at >= 21 && e.at <= 34, `時間 ${e.at} 超出範圍`);
  }
});

test("同一張事件卡一個晚上不會重複出現", () => {
  for (let i = 0; i < 200; i++) {
    const ids = schedule(makeR("dup" + i), { drama: 1 }).map(e => e.id);
    assert.equal(new Set(ids).size, ids.length, `重複：${ids}`);
  }
});

test("有連鎖反應：有些事會引出後續", () => {
  let chained = 0;
  for (let i = 0; i < 300; i++) {
    const list = schedule(makeR("ch" + i), { drama: 1 });
    if (list.some(e => e.fromChain)) chained++;
  }
  assert.ok(chained > 60, `只有 ${chained}/300 晚有連鎖`);
});

test("好事壞事都有，而且壞事不會多到讓人玩不下去", () => {
  let good = 0, bad = 0;
  for (let i = 0; i < 300; i++)
    for (const e of schedule(makeR("gb" + i), { drama: 1 })) (e.good ? good++ : bad++);
  assert.ok(good > bad * 0.5, `好事 ${good}、壞事 ${bad}`);
});

test("drama 調高會排更多事", () => {
  const n = d => Array.from({ length: 120 }, (_, i) => schedule(makeR("d" + i), { drama: d }).length)
    .reduce((a, b) => a + b, 0) / 120;
  assert.ok(n(2) > n(0.5) + 1, `${n(0.5)} → ${n(2)}`);
});

test("每張卡都能套用到遊戲狀態上而不會爆掉", async () => {
  const E = await import("../static/night/engine.js");
  for (const c of CARDS) {
    const g = E.newGame({ seed: "apply-" + c.id, sim: true });
    if (c.apply) c.apply(g, { strength: 0.5, r: makeR("x") });
    assert.ok(Number.isFinite(g.clock) && Number.isFinite(g.san), `${c.id} 把狀態弄壞了`);
    assert.ok(g.san >= 0 && g.san <= 100, `${c.id} SAN ${g.san}`);
  }
});
