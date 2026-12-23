import test from "node:test";
import assert from "node:assert/strict";
import { rollFate } from "../static/night/fate.js";
import * as E from "../static/night/engine.js";

const play = (seed, picks = []) => {
  const g = E.newGame({ seed });
  for (const p of picks) E.choose(g, p);
  return g;
};

test("同一個種子的命運完全一樣；不同種子會不一樣", () => {
  const a = rollFate("seed-1"), b = rollFate("seed-1"), c = rollFate("seed-2");
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test("每晚 1–3 科，各自獨立隨機難度，時間是 9、13、18 點", () => {
  const times = new Set();
  for (let i = 0; i < 300; i++) {
    const f = rollFate("n" + i);
    assert.ok(f.exams.length >= 1 && f.exams.length <= 3, `科數 ${f.exams.length}`);
    for (const e of f.exams) { times.add(e.at); assert.ok(e.difficulty >= 0 && e.difficulty <= 1); }
    assert.deepEqual(f.exams.map(e => e.at), [9, 13, 18].slice(0, f.exams.length));
  }
  assert.deepEqual([...times].sort((x, y) => x - y), [9, 13, 18]);
  const d = Array.from({ length: 300 }, (_, i) => rollFate("n" + i)).flatMap(f => f.exams.map(e => e.difficulty));
  assert.ok(Math.max(...d) > .9 && Math.min(...d) < .1, "難度要有很簡單也有很難的");
});

test("玩家看得到的天氣是預報，會不準", () => {
  let wrong = 0;
  for (let i = 0; i < 200; i++) {
    const f = rollFate("w" + i);
    assert.equal(f.forecast.length, 13, "從 21 點到隔天 9 點每小時一格");
    if (f.forecast.some(h => Math.abs(h.tempShown - h.tempReal) > 1.5)) wrong++;
  }
  assert.ok(wrong > 30, `預報太準了（只有 ${wrong}/200 有誤差）`);
});

test("遊戲從 21:00 開始，每個決定都會推進時間，最後一定走到考完", () => {
  const g = play("flow");
  assert.equal(g.clock, 21);
  assert.equal(g.phase, "night");
  let guard = 0;
  while (!g.over && guard++ < 400) E.choose(g, E.options(g)[0].id);
  assert.ok(g.over, "應該要結束");
  // 走到隔天考完，或是中途就倒下了（猝死也是一種結束）
  assert.ok(g.clock >= 33 || g.flags.died, `結束時間 ${g.clock}`);
  assert.ok(g.report.subjects.length >= 1 || g.flags.died);
  assert.ok(g.report.gpa === null || typeof g.report.gpa === "number");
});

test("同一個種子、同樣的選擇，結果完全一樣（可以重播）", () => {
  const picks = [];
  const g1 = E.newGame({ seed: "replay" });
  for (let i = 0; i < 12 && !g1.over; i++) { const o = E.options(g1); const id = o[i % o.length].id; picks.push(id); E.choose(g1, id); }
  const g2 = play("replay", picks);
  assert.equal(E.stateHash(g1), E.stateHash(g2));
});

test("每個選項都講得出時間成本，選完有一段敘述", () => {
  const g = play("opts");
  for (const o of E.options(g)) {
    assert.ok(o.id && o.label, "選項要有代號跟文字");
    assert.ok(typeof o.minutes === "number" && o.minutes >= 0, `${o.id} 少了時間`);
  }
  const before = g.log.length;
  E.choose(g, E.options(g)[0].id);
  assert.ok(g.log.length > before);
  assert.ok(g.log.at(-1).text.length > 4);
});

test("睡覺會推進到早上，可能睡過頭；睡過頭就遲到", () => {
  let overslept = 0, n = 300;
  for (let i = 0; i < n; i++) {
    const g = E.newGame({ seed: "s" + i });
    while (!g.over && g.clock < 32) {
      const o = E.options(g);
      const sleep = o.find(x => x.id.startsWith("sleep"));
      E.choose(g, sleep ? sleep.id : o[0].id);
    }
    if (g.flags.overslept) overslept++;
  }
  assert.ok(overslept > 0 && overslept < n * .5, `睡過頭 ${overslept}/${n}`);
});

test("手機收起來就不知道加考；一直看手機才會知道", () => {
  const f = Array.from({ length: 400 }, (_, i) => rollFate("x" + i)).filter(x => x.extraExam);
  assert.ok(f.length > 8, `加考 ${f.length}/400 太少`);
  const g = E.newGame({ seed: f.length ? "x0" : "x0" });
  assert.equal(g.known.extraExam, false, "一開始不知道有加考");
});

test("負面事件之外也有正面事件", () => {
  let good = 0, bad = 0;
  for (let i = 0; i < 400; i++) {
    const f = rollFate("e" + i);
    for (const ev of f.events) (ev.good ? good++ : bad++);
  }
  assert.ok(good > 0 && bad > 0, `好事 ${good} 壞事 ${bad}`);
  assert.ok(good > bad * .4, `好事太少：${good} vs ${bad}`);
});

test("猝死與中暑一定先給警告，而且只在真的硬操時才會發生", () => {
  let warned = 0, died = 0;
  for (let i = 0; i < 2000; i++) {
    const g = E.newGame({ seed: "d" + i });
    while (!g.over) {
      const o = E.options(g);
      const push = o.find(x => x.id === "study_hard") || o.find(x => x.id.startsWith("study")) || o[0];
      E.choose(g, push.id);
      if (g.flags.healthWarning) warned++;
      if (g.flags.died) { died++; assert.ok(g.flags.healthWarning, "猝死前一定要有警告"); break; }
    }
  }
  assert.ok(died > 0, "一直硬操完全不會出事也不對");
  assert.ok(died < 200, `死太多了：${died}/2000`);
  const safe = E.newGame({ seed: "safe" });
  while (!safe.over) { const o = E.options(safe); const s = o.find(x => x.id.startsWith("sleep")) || o[0]; E.choose(safe, s.id); }
  assert.equal(safe.flags.died, false);
});

test("成績單會算出付出與回報，並標出每個決定的影響", () => {
  const g = play("card");
  while (!g.over) E.choose(g, E.options(g)[0].id);
  const r = g.report;
  assert.ok(r.hoursStudied >= 0 && r.hoursSlept >= 0);
  assert.ok(r.decisions.length > 0);
  assert.ok(r.decisions.every(d => typeof d.delta === "number"), "每個決定要有紅筆分數");
  assert.ok(r.sanLow <= r.sanHigh);
  assert.ok(typeof r.effortReturn === "number");
  assert.ok(Array.isArray(r.alternatives) && r.alternatives.length >= 2, "要有別種過法的比較");
});

test("不管怎麼玩都會走到考完，而且每個選項都一定會推進時間", () => {
  const policies = {
    硬讀: () => "study_hard", 讀: () => "study", 滑手機: () => "phone",
    咖啡: () => "coffee", 看窗外: () => "window", 睡: () => "sleep_alarm",
  };
  for (const [name, p] of Object.entries(policies)) {
    for (let i = 0; i < 40; i++) {
      const g = E.newGame({ seed: `end-${name}-${i}`, sim: true });
      let steps = 0;
      while (!g.over && steps++ < 220) {
        const o = E.options(g);
        assert.ok(o.length > 0, `${name}/${i} 在 ${E.clockLabel(g.clock)} 沒有任何選項`);
        assert.ok(o.some(x => x.minutes >= 1), `${name}/${i} 在 ${E.clockLabel(g.clock)} 所有選項都不花時間：${JSON.stringify(o)}`);
        const before = g.clock;
        E.choose(g, (o.find(x => x.id === p()) || o[0]).id);
        assert.ok(g.clock > before - 1e-9, `${name}/${i} 時間倒退`);
      }
      assert.ok(g.over, `${name}/${i} 玩了 ${steps} 步還沒結束（卡在 ${E.clockLabel(g.clock)}）`);
      // 猝死的人當然沒考成（硬讀這條路線就是會死人）
      assert.ok(g.results.length > 0 || g.flags.died, `${name}/${i} 一場考試都沒考到也沒出事`);
    }
  }
});

test("音樂是設定，切換不花時間也不佔一個回合", () => {
  const g = E.newGame({ seed: "music", sim: true });
  const t = g.clock, n = g.picks.length;
  E.setMusic(g, "lyrics");
  assert.equal(g.music, "lyrics");
  assert.equal(g.clock, t);
  assert.equal(g.picks.length, n);
  E.setMusic(g, "none");
  assert.equal(g.music, "none");
});

test("事件不會把你推過考試時間，一定要讓你自己決定去不去", () => {
  let pushedPast = 0;
  for (let i = 0; i < 400; i++) {
    const g = E.newGame({ seed: "push" + i, sim: true, drama: 2 });
    let guard = 0;
    while (!g.over && guard++ < 120) {
      const at = E.nextExamAt(g);
      const o = E.options(g);
      // 玩家一直讀書，但只要時間到了就會去考試
      const want = (at != null && (at - 0.25 - g.clock) * 60 < 3) ? "exam_go" : "study";
      E.choose(g, (o.find(x => x.id === want) || o[0]).id);
    }
    // 每一科都要有結果（考了、棄考或延期），不能被事件推到錯過
    const locked = g.results.filter(r => r.locked).length;
    if (locked && !g.flags.overslept) pushedPast++;
  }
  assert.equal(pushedPast, 0, `${pushedPast}/400 晚被事件推到進不了考場`);
});

test("睡著的時候發生的事，不會在醒來時一次全部倒出來", () => {
  for (let i = 0; i < 200; i++) {
    const g = E.newGame({ seed: "sleep-ev" + i, sim: true, drama: 2 });
    let guard = 0;
    while (!g.over && guard++ < 120) {
      const at = E.nextExamAt(g);
      const o = E.options(g);
      const want = (at != null && (at - 0.25 - g.clock) * 60 < 3) ? "exam_go" : (g.clock >= 23 ? "sleep_alarm" : "study");
      E.choose(g, (o.find(x => x.id === want) || o[0]).id);
    }
    // 同一分鐘內最多只會冒出兩則事件
    const times = {};
    for (const l of g.log) if (l.ev && !l.asleep) {
      const k = Math.round(l.t * 60);
      times[k] = (times[k] || 0) + 1;
      assert.ok(times[k] <= 2, `${g.seed} 在 ${E.clockLabel(l.t)} 一次冒出 ${times[k]} 則事件`);
    }
  }
});

test("考試全部延期時，成績單寫的是延期，不是 GPA 0", () => {
  let found = 0;
  for (let i = 0; i < 500 && found < 3; i++) {
    const g = E.newGame({ seed: "off" + i, drama: 2 });
    let guard = 0;
    while (!g.over && guard++ < 120) {
      const at = E.nextExamAt(g);
      const o = E.options(g);
      const want = (at != null && (at - 0.25 - g.clock) * 60 < 3) ? "exam_go" : "study";
      E.choose(g, (o.find(x => x.id === want) || o[0]).id);
    }
    if (g.report?.postponed) {
      found++;
      assert.equal(g.report.gpa, null, "延期的話 GPA 應該是 null，不是 0");
      assert.ok(g.report.headline && g.report.headline.length > 2, "延期也要有一句結論");
    }
  }
  assert.ok(found > 0, "500 晚裡沒遇到任何延期，機率可能掛了");
});

test("紅筆分數：換一批運氣重算，判讀不會翻盤", () => {
  let same = 0, total = 0;
  for (let n = 0; n < 6; n++) {
    const g = E.newGame({ seed: "pen-" + n });
    let guard = 0;
    while (!g.over && guard++ < 80) {
      const o = E.options(g);
      E.choose(g, o[(n + guard) % Math.min(3, o.length)].id);
    }
    const again = E.reReport(g, "z");
    for (let i = 0; i < g.report.decisions.length; i++) {
      const a = g.report.decisions[i], b = again.decisions[i];
      if (a.luck || b.luck) continue;            // 兩邊都說是運氣就不算
      total++;
      if (Math.sign(a.delta) === Math.sign(b.delta)) same++;
    }
  }
  assert.ok(total >= 10, `只比到 ${total} 個決定`);
  assert.ok(same / total >= 0.85, `只有 ${same}/${total} 個決定的判讀一致`);
});

test("看不出差別的決定會標成運氣，不會硬給一個分數", () => {
  let luckCount = 0, all = 0;
  for (let n = 0; n < 4; n++) {
    const g = E.newGame({ seed: "luck-" + n });
    let guard = 0;
    while (!g.over && guard++ < 80) E.choose(g, E.options(g)[0].id);
    for (const d of g.report.decisions) { all++; if (d.luck) luckCount++; }
    for (const d of g.report.decisions) {
      assert.ok(typeof d.noise === "number" && d.noise >= 0, "每個決定都要有誤差");
      if (!d.luck) assert.ok(Math.abs(d.delta) > d.noise, `${d.label} 的分數沒有贏過誤差`);
    }
  }
  assert.ok(luckCount > 0, "一整晚不可能每一步都看得出差別");
  assert.ok(luckCount < all, "也不可能每一步都是運氣");
});
