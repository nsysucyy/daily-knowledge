// 同一個晚上：不管你醒著、睡著、有沒有看手機，外面發生的事都一樣。
// （2026-12-25 之前，睡著時公布的改期、停課、加考都不算數，朋友之間沒辦法比。）
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../static/night/engine.js";
import { CARDS } from "../static/night/events.js";

const PLAY = {
  hard: () => "study",
  early: g => (g.clock >= 23.5 ? "sleep_alarm" : "study"),
  bed: () => "sleep_alarm",
  phone: g => (g.picks.length % 3 ? "study" : "phone"),
  naps: g => (g.picks.length % 3 ? "study" : "nap"),
};
const play = (seed, f) => {
  const g = E.newGame({ seed });
  for (let n = 0; !g.over && n < 90; n++) {
    const o = E.options(g), want = o[0].id.startsWith("exam") ? "exam_go" : f(g);
    E.choose(g, (o.find(x => x.id === want) || o[0]).id);
  }
  return g;
};

test("同一個種子，考哪幾科、難度、章數、有沒有延期都一樣", () => {
  let later = 0, extra = 0;
  for (let i = 0; i < 260; i++) {
    const got = {};
    for (const [k, f] of Object.entries(PLAY)) {
      const g = play("world" + i, f);
      if (g.flags.died) continue;
      got[k] = JSON.stringify({
        exams: g.subjects.map(s => [s.name, s.at, +s.difficulty.toFixed(3), s.chapters]).sort(),
        later: g.report.postponed, off: !!g.known.classOff,
      });
      if (k === "bed") { later += g.report.postponed; extra += g.subjects.some(s => s.extra); }
    }
    assert.equal(new Set(Object.values(got)).size, 1, `world${i}\n` + Object.entries(got).map(x => x.join(" ")).join("\n"));
  }
  assert.ok(later > 0, "這批種子要包含延期的晚上");
  assert.ok(extra > 0, "這批種子要包含加考的晚上");
});

test("會改到考試的卡，都要寫在 world 裡（睡著也算數）", () => {
  for (const c of CARDS) {
    const src = String(c.apply ?? "");
    assert.ok(!/difficulty|chapters \+=|classOff|postpone|wantExtra|pendingExtra/.test(src), `${c.id} 把考試的事寫在 apply 裡，睡著的人就遇不到`);
  }
});

test("醒來會知道錯過了什麼大事", () => {
  for (let i = 0; i < 2000; i++) {
    const g = E.newGame({ seed: "wakeup" + i });
    const ev = g.fate.events.find(e => e.id === "exam_tomorrow" && e.at > 22);
    if (!ev) continue;
    E.choose(g, "sleep_alarm");
    assert.ok(g.known.classOff);
    assert.ok(g.log.some(l => l.ev === "exam_tomorrow"), "紀錄裡要看得到");
    return;
  }
  assert.fail("找不到這種晚上");
});

test("改到後天不要寫成停課", () => {
  for (let i = 0; i < 3000; i++) {
    const seed = "later" + i, f = E.newGame({ seed }).fate;
    if (!f.events.some(e => e.id === "exam_tomorrow") || f.weather.typhoon) continue;
    const g = play(seed, PLAY.early);
    assert.ok(g.report.postponed);
    assert.ok(!/停課/.test(g.report.headline + g.log.map(l => l.text).join("")), g.report.headline);
    return;
  }
  assert.fail("找不到這種晚上");
});

test("臨時加考不會跟別科撞時間，去考就考得到", () => {
  let four = 0;
  for (let i = 0; i < 3000; i++) {
    const f = E.newGame({ seed: "sk" + i, sim: true }).fate;
    if (!f.extraExam) continue;
    assert.ok(!f.exams.some(e => e.at === f.extraExam.at), `sk${i} 撞時間`);
    if (f.exams.length < 3 || four >= 6) continue;
    four++;
    const g = play("sk" + i, PLAY.hard);
    if (!g.flags.died) assert.ok(!g.results.some(r => r.locked), `sk${i} 進不了考場`);
  }
  assert.ok(four > 0);
});
