// 開場線索、同命運連結、成績單圖片用的資料。畫出來的樣子由 tools/layout_check.js 檢查。
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../static/night/engine.js";
import { MIRACLES } from "../static/night/fate.js";
import { storyLink, parseStory, versus, dareText, sanSeries, newSeed } from "../static/night/share.js";

const finished = (seed, policy = () => "study") => {
  const g = E.newGame({ seed });
  for (let k = 0; !g.over && k < 80; k++) {
    const o = E.options(g), want = o[0].id.startsWith("exam") ? "exam_go" : policy(g);
    E.choose(g, (o.find(x => x.id === want) || o[0]).id);
  }
  return g;
};

test("每種奇蹟都有一句線索，而且不能直接講出答案", () => {
  const giveaway = /窗|室友|手機|咖啡|最後一章|點到|點半|\d/;
  for (const m of MIRACLES) {
    assert.ok(m.clue && m.clue.length >= 8 && m.clue.length <= 18, `${m.id}：${m.clue}`);
    assert.ok(!giveaway.test(m.clue), `${m.id} 的線索太明顯：${m.clue}`);
    assert.ok(!m.clue.includes(m.hint) && m.clue !== m.note);
  }
  assert.equal(new Set(MIRACLES.map(m => m.clue)).size, MIRACLES.length);
});

test("連結來回一趟：朋友拿到同一個種子和我的分數", () => {
  const g = finished("link-1", g => (g.clock > 24 ? "sleep_alarm" : "study"));
  const url = storyLink("https://exam.onlte.com", g.seed, g.report);
  const p = parseStory(url.split("#")[1]);
  assert.equal(p.seed, "link-1");
  assert.equal(p.vs.gpa, g.report.gpa);
  assert.equal(p.vs.avg, g.report.avg);
  assert.equal(p.vs.studied, g.report.hoursStudied);
  assert.equal(p.vs.slept, g.report.hoursSlept);
  assert.deepEqual(E.newGame({ seed: p.seed }).fate, g.fate, "命運要一模一樣");
});

test("連結不會洩漏奇蹟是哪一種，也不帶其他東西", () => {
  const g = finished("link-2");
  const url = storyLink("https://exam.onlte.com", g.seed, g.report);
  assert.match(url, /^https:\/\/exam\.onlte\.com\/#\/story\?seed=link-2(&vs=\d+-\d+-\d+-\d+)?$/);
  for (const m of MIRACLES) assert.ok(!decodeURIComponent(url).includes(m.label) && !dareText(g.report).includes(m.label));
});

test("亂改的連結不會壞掉，也塞不進奇怪的東西", () => {
  for (const bad of ["9999-1-1-1", "100-101-1-1", "1-2-3", "<b>-1-1-1", "", "NaN-1-1-1", "1-1-1-1-1", "-5-1-1-1", "430-100-999-1"])
    assert.equal(parseStory("/story?seed=abc&vs=" + encodeURIComponent(bad)).vs, null, bad);
  assert.equal(parseStory("/story?seed=" + encodeURIComponent('"><img src=x>')).seed, undefined);
  assert.equal(parseStory("/story?seed=" + "a".repeat(200)).seed, undefined);
  assert.equal(parseStory("/story").seed, undefined);
  assert.equal(parseStory("/story?vs=200-50-50-50").vs, null, "沒有種子就不是同一晚，不能比");
  assert.equal(parseStory("/story?seed=demo1").seed, "demo1");
});

test("沒有分數的晚上（停課、沒撐到天亮）也能傳，只是不帶分數", () => {
  const url = storyLink("https://x", "s1", { gpa: null, avg: 0, hoursStudied: 3, hoursSlept: 0, died: true });
  assert.ok(!url.includes("vs="));
  assert.match(dareText({ gpa: null, died: true }), /沒撐到天亮/);
  assert.match(dareText({ gpa: null, postponed: true }), /延期|停課/);
});

test("比輸贏：看平均分，差不到 1 分算平手，沒分數不硬比", () => {
  const vs = { gpa: 2, avg: 60, studied: 5, slept: 5 };
  assert.equal(versus({ gpa: 3, avg: 72 }, vs).result, "win");
  assert.match(versus({ gpa: 3, avg: 72 }, vs).text, /12/);
  assert.equal(versus({ gpa: 1, avg: 50 }, vs).result, "lose");
  assert.equal(versus({ gpa: 2, avg: 60 }, vs).result, "tie");
  assert.equal(versus({ gpa: null, avg: 0, died: true }, vs).result, "none");
  assert.equal(versus({ gpa: null, avg: 0, postponed: true }, vs).result, "none");
});

test("SAN 走勢：時間一路往後，每個決定一個點，加上結束那一刻", () => {
  for (const seed of ["san-1", "san-2", "san-3"]) {
    const g = finished(seed);
    const s = sanSeries(g.report, g.clock);
    assert.equal(s.length, g.report.decisions.length + 1);
    assert.equal(s[0].t, 21);
    for (let i = 1; i < s.length; i++) assert.ok(s[i].t >= s[i - 1].t, `${seed} 第 ${i} 點時間倒退`);
    assert.ok(s.every(p => p.san >= 0 && p.san <= 100));
    assert.equal(s.at(-1).san, g.report.sanEnd);
    assert.equal(Math.min(...s.map(p => p.san)), g.report.sanLow, "圖上的最低點要跟成績單寫的一樣");
  }
});

test("新種子短、可以放進網址，而且不會一直一樣", () => {
  const s = new Set(Array.from({ length: 200 }, newSeed));
  assert.ok(s.size > 190);
  for (const x of s) { assert.match(x, /^[a-z0-9]{6,16}$/); assert.equal(parseStory("/story?seed=" + x).seed, x); }
});

test("手寫字型有這些新文字，不會有幾個字突然變成別的字體", async () => {
  const { readFileSync } = await import("node:fs");
  const have = new Set(readFileSync(new URL("../static/vendor/iansui-subset-chars.txt", import.meta.url), "utf8"));
  const say = [...MIRACLES.map(m => m.clue), "一個晚上一個奇蹟結案延期已批改最低",
    ...[80, 60, 50].map(avg => versus({ gpa: 1, avg }, { gpa: 1, avg: 60 }).text),
    versus({ gpa: null, died: true }, {}).text, versus({ gpa: null }, {}).text].join("");
  assert.deepEqual([...new Set(say)].filter(c => !have.has(c)), []);
});
