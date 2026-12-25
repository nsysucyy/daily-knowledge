// 每晚一個奇蹟：提示寫的事真的做到了，就一定要發生；沒做到就不能發生。
// （2026-12-25 發現五種裡有四種從來不會觸發，因為只有「讀書」會去檢查。）
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../static/night/engine.js";
import { MIRACLES, rollFate } from "../static/night/fate.js";

/** 開一局指定奇蹟的晚上，把時鐘撥到 clock；不放隨機事件，只看選擇本身 */
function night(id, clock) {
  for (let i = 0; i < 2000; i++) {
    const g = E.newGame({ seed: `m-${id}-${i}`, sim: true });
    if (g.fate.miracle.id !== id || g.fate.classOff) continue;
    g.nextEvent = g.fate.events.length;
    g.clock = clock;
    return g;
  }
  throw new Error("找不到這種晚上：" + id);
}
const hit = g => g.flags.miracle && g.log.some(l => l.kind === "miracle");

test("凌晨的那道光：天亮前看窗外才有", () => {
  const g = night("dawn_window", 28.5);
  const san = g.san;
  E.choose(g, "window");
  assert.ok(hit(g)); assert.ok(g.san >= san + 14);
  const early = night("dawn_window", 23); E.choose(early, "window"); assert.ok(!hit(early), "半夜以前看不算");
  const late = night("dawn_window", 31); E.choose(late, "window"); assert.ok(!hit(late), "天亮以後看不算");
  const other = night("dawn_window", 28.5); E.choose(other, "water"); assert.ok(!hit(other), "沒看窗外不算");
});

test("有人幫你叫起床：幫過室友就有，而且真的不會睡過頭", () => {
  const g = night("kind_roommate", 22);
  E.choose(g, "help");
  assert.ok(hit(g)); assert.ok(g.flags.helpedRoommate);
  assert.ok(!E.options(g).some(o => o.id === "help"), "幫過就不用再幫一次");
  const no = night("kind_roommate", 22); E.choose(no, "sleep_alarm"); assert.ok(!hit(no), "沒幫不算");
  let over = 0, base = 0;
  for (let i = 0; i < 1500; i++) for (const helped of [true, false]) {
    const x = E.newGame({ seed: "wake" + i, sim: true });
    if (x.fate.miracle.id !== "kind_roommate") continue;
    x.nextEvent = x.fate.events.length; x.clock = 26;
    if (helped) E.choose(x, "help");
    E.choose(x, "sleep_alarm");
    if (x.flags.overslept) helped ? over++ : base++;
  }
  assert.equal(over, 0); assert.ok(base > 0, "沒幫的人總有幾個會睡過頭");
});

test("最安靜的那小時：兩點到三點醒著、沒碰手機、有在讀書", () => {
  const g = night("quiet_hour", 25.9);
  E.choose(g, "study"); assert.ok(!hit(g), "還沒到三點不能先給");
  E.choose(g, "study"); assert.ok(hit(g));
  assert.ok(g.secondWindUntil > g.clock, "接下來要真的比較有效率");
  const phone = night("quiet_hour", 26.1);
  E.choose(phone, "phone"); for (let i = 0; i < 3; i++) E.choose(phone, "study");
  assert.ok(!hit(phone), "碰了手機就沒有");
  const asleep = night("quiet_hour", 25.5);
  E.choose(asleep, "sleep_alarm"); if (E.options(asleep).some(o => o.id === "study")) E.choose(asleep, "study");
  assert.ok(!hit(asleep), "睡掉那一小時不算");
  const before = night("quiet_hour", 25);
  E.choose(before, "phone"); if (before.clock < 26) { E.choose(before, "study"); E.choose(before, "study"); E.choose(before, "study"); assert.ok(hit(before), "兩點以前滑手機沒關係"); }
});

test("剛好還熱著：半夜最冷的時候喝熱的", () => {
  const g = night("warm_drink", 27.5);
  g.body.strain = 60;
  E.choose(g, "coffee");
  assert.ok(hit(g)); assert.ok(g.body.strain <= 36, `操勞 ${g.body.strain}`);
  const early = night("warm_drink", 22); E.choose(early, "coffee"); assert.ok(!hit(early), "剛入夜不算");
  const cold = night("warm_drink", 27.5); E.choose(cold, "buy_drink"); assert.ok(!hit(cold), "冰的提神飲料不算");
  for (let i = 0; i < 3000; i++) { const f = rollFate("hot" + i); assert.ok(!(f.weather.hot && f.miracle.id === "warm_drink"), "悶熱的晚上不該出這一種"); }
});

test("考古題的最後一頁：讀完最後一章", () => {
  const g = night("right_guess", 21);
  g.subjects.length = 1; g.subjects[0].covered = g.subjects[0].chapters - 0.05;
  g.body.debt = 0;
  for (let i = 0; i < 6 && !hit(g); i++) E.choose(g, "study");
  assert.ok(hit(g));
});

test("五種奇蹟上面都測到了，一晚最多一個", () => {
  assert.deepEqual(MIRACLES.map(m => m.id).sort(), ["dawn_window", "kind_roommate", "quiet_hour", "right_guess", "warm_drink"]);
  const g = night("dawn_window", 28.2);
  E.choose(g, "window"); E.choose(g, "window");
  assert.equal(g.log.filter(l => l.kind === "miracle").length, 1);
});

test("每個選項做了都有一段敘述，不會像沒按到", () => {
  for (const id of ["window", "help", "water", "coffee", "eat", "phone", "study", "switch", "nap"]) {
    const g = night("right_guess", 25);
    if (!E.options(g).some(o => o.id === id)) continue;
    const n = g.log.length; E.choose(g, id);
    assert.ok(g.log.length > n && g.log[n].text.length > 4, `${id} 沒有敘述`);
  }
});

test("看窗外：看第一次最有用，一直看就沒什麼了", () => {
  const g = night("right_guess", 23);
  const gain = [];
  for (let i = 0; i < 4; i++) { const s = g.san; E.choose(g, "window"); gain.push(g.san - s); }
  assert.ok(gain[0] > 0 && gain[0] <= 6, `第一次 ${gain[0]}`);
  assert.ok(gain[3] < gain[0] / 2, `第四次 ${gain[3]}`);
});
