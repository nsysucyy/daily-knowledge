import test from "node:test";
import assert from "node:assert/strict";
import { REAL, nightly, pGame, SOURCES } from "../static/night/world.js";
import * as L from "../static/night/learn.js";
import { makeR } from "../static/night/rng.js";

test("每一筆真實機率都有來源、單位、換算後的一晚機率", () => {
  const keys = Object.keys(REAL);
  assert.ok(keys.length >= 10, `只有 ${keys.length} 筆`);
  for (const k of keys) {
    const e = REAL[k];
    assert.ok(e.label && e.per && e.note, `${k} 少了說明`);
    assert.ok(typeof e.rate === "number" && e.rate > 0, `${k} rate`);
    assert.ok(e.src && /^https?:\/\//.test(e.src.url) && e.src.title, `${k} 少了來源`);
    const n = nightly(k);
    assert.ok(n > 0 && n < 1, `${k} 換算後 ${n}`);
  }
});

test("換算：越稀有的事，遊戲裡還是越稀有，但不會稀有到遇不到", () => {
  const quake = nightly("feltQuake"), death = nightly("suddenDeath");
  assert.ok(quake > death * 5, "地震應該比猝死常見得多");
  assert.ok(death > 0.002, `猝死 ${death} 太罕見，一個晚上等於不存在`);
  assert.ok(death < 0.06, `猝死 ${death} 太常見`);
  assert.ok(quake < 0.5, `地震 ${quake} 太常見`);
});

test("行為會放大機率，但公式不會超過 1", () => {
  assert.ok(pGame("suddenDeath", 1) < pGame("suddenDeath", 40));
  assert.equal(pGame("suddenDeath", 1e9) <= 0.95, true);
  assert.ok(SOURCES.length >= 6);
});

test("劇情模式會把稀有事件放大，真的要考模式照真實機率", () => {
  assert.ok(pGame("suddenDeath", 1, 1) < pGame("suddenDeath", 1));
  assert.ok(SOURCES.every(s => s.story >= s.game), "每一筆都要有劇情版機率");
});

/* ---- 學習與記憶 ---- */
const subj = (o = {}) => L.newSubject({ name: "統計", chapters: 8, baseKnown: .2, ...o });

test("讀過的章節才會進步；沒讀的不會憑空會", () => {
  const s = subj(), r = makeR("k");
  const before = L.mastery(s);
  L.study(s, { hours: 1.5, alert: 80, r });
  assert.ok(L.mastery(s) > before + .04, `${before} → ${L.mastery(s)}`);
  assert.equal(L.mastery(subj()), before);
});

test("精神差的時候讀書，效率明顯比較低", () => {
  const good = subj(), bad = subj(), r1 = makeR("a"), r2 = makeR("a");
  L.study(good, { hours: 2, alert: 85, r: r1 });
  L.study(bad, { hours: 2, alert: 25, r: r2 });
  assert.ok(L.mastery(good) > L.mastery(bad) * 1.5, `${L.mastery(good)} vs ${L.mastery(bad)}`);
});

test("讀過的東西會忘，睡覺會把當天讀的固化起來", () => {
  const a = subj(), b = subj(), r = makeR("f");
  L.study(a, { hours: 3, alert: 80, r }); L.study(b, { hours: 3, alert: 80, r: makeR("f") });
  const m = L.mastery(a);
  L.consolidate(a, { sleptHours: 6.5 });     // 有睡
  L.consolidate(b, { sleptHours: 0 });       // 通宵
  assert.ok(L.mastery(a) >= m * .98, `睡過之後不該掉太多：${m} → ${L.mastery(a)}`);
  assert.ok(L.mastery(b) < m * .92, `通宵應該記不牢：${m} → ${L.mastery(b)}`);
});

test("卡題：讀越久、精神越差，越容易卡住，卡住那段時間效率很低", () => {
  let stuck = 0, n = 400;
  for (let i = 0; i < n; i++) {
    const s = subj(), r = makeR("st" + i);
    const res = L.study(s, { hours: 1, alert: 30, strain: 70, r });
    if (res.stuck) stuck++;
  }
  assert.ok(stuck > n * .2 && stuck < n * .8, `卡題率 ${stuck / n}`);
  const s1 = subj(), s2 = subj();
  const a = L.study(s1, { hours: 1, alert: 90, strain: 0, r: makeR("x1") });
  const b = L.study(s2, { hours: 1, alert: 25, strain: 80, r: makeR("x1") });
  assert.ok(a.gained > b.gained);
});

test("進度條看得到讀到哪，但看不到真正的熟練度", () => {
  const s = subj(), r = makeR("p");
  L.study(s, { hours: 2, alert: 40, r });
  const v = L.progressView(s);
  assert.ok(v.covered > 0 && v.covered <= 1);
  assert.equal("mastery" in v, false, "進度條不可以洩漏真實熟練度");
  assert.ok(v.confidence >= 0 && v.confidence <= 1);
});

/* ---- 考試 ---- */
test("寫得完多少＝會的量 × 速度；精神差寫比較慢", () => {
  const fast = L.writeSpeed({ alert: 85, strain: 10 }), slow = L.writeSpeed({ alert: 25, strain: 80 });
  assert.ok(fast > slow * 1.3);
  const r = L.answerable({ mastery: .6, minutes: 60, speed: fast, questions: 10 });
  assert.ok(r.written > 0 && r.written <= 10);
  assert.ok(L.answerable({ mastery: .6, minutes: 20, speed: fast, questions: 10 }).written < r.written);
});

test("會得少的人遲到比較沒差；會得多的人遲到損失大", () => {
  const speed = L.writeSpeed({ alert: 70, strain: 20 });
  const lowOn = L.examScore({ mastery: .2, minutes: 90, speed, questions: 10, difficulty: .5, alert: 70, r: makeR("e1") });
  const lowLate = L.examScore({ mastery: .2, minutes: 50, speed, questions: 10, difficulty: .5, alert: 70, r: makeR("e1") });
  const hiOn = L.examScore({ mastery: .9, minutes: 90, speed, questions: 10, difficulty: .5, alert: 70, r: makeR("e2") });
  const hiLate = L.examScore({ mastery: .9, minutes: 50, speed, questions: 10, difficulty: .5, alert: 70, r: makeR("e2") });
  assert.ok(hiOn.score - hiLate.score > lowOn.score - lowLate.score, "會得多的人遲到損失應該比較大");
  assert.ok(lowOn.score - lowLate.score < 8, `會得少遲到損失 ${lowOn.score - lowLate.score}`);
});

test("老師畫重點＝同樣熟練度分數變高；超級難＝變低", () => {
  const speed = L.writeSpeed({ alert: 70, strain: 20 });
  const base = { mastery: .5, minutes: 90, speed, questions: 10, alert: 70 };
  const easy = L.examScore({ ...base, difficulty: .1, r: makeR("d") });
  const hard = L.examScore({ ...base, difficulty: .95, r: makeR("d") });
  assert.ok(easy.score > hard.score + 20, `${easy.score} vs ${hard.score}`);
  assert.ok(easy.score <= 100 && hard.score >= 0);
});

test("GPA 用中山的等第表", () => {
  assert.equal(L.gpaOf(95).letter, "A+"); assert.equal(L.gpaOf(95).point, 4.3);
  assert.equal(L.gpaOf(87).letter, "A");  assert.equal(L.gpaOf(71).letter, "B-");
  assert.equal(L.gpaOf(55).letter, "D");  assert.equal(L.gpaOf(20).point, 0);
  // A+ 4.3 三學分 + C- 1.7 一學分 → (12.9+1.7)/4
  assert.equal(L.gpa([{ score: 95, credits: 3 }, { score: 60, credits: 1 }]), 3.65);
});
