import test from "node:test";
import assert from "node:assert/strict";
import { draw, hash32, makeR } from "../static/night/rng.js";
import * as B from "../static/night/body.js";

const day = (o = {}) => B.newBody({ now: 21, woke: 9.5, slept: 7, ...o });

test("同一個種子、同一條亂數流，抽出來的順序固定", () => {
  const a = makeR("s1"), b = makeR("s1"), c = makeR("s2");
  const xs = [1, 2, 3, 4].map(() => draw(a, "ev"));
  assert.deepEqual(xs, [1, 2, 3, 4].map(() => draw(b, "ev")));
  assert.notDeepEqual(xs, [1, 2, 3, 4].map(() => draw(c, "ev")));
});

test("不同亂數流互不影響：多抽一條流不會改變另一條", () => {
  const a = makeR("s1"), b = makeR("s1");
  draw(a, "phone"); draw(a, "phone");
  assert.equal(draw(a, "ev"), draw(b, "ev"));
});

test("亂數大致均勻", () => {
  const r = makeR("uniform"); let sum = 0, lo = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const u = draw(r, "x"); assert.ok(u >= 0 && u < 1); sum += u; if (u < .1) lo++; }
  assert.ok(Math.abs(sum / n - .5) < .01); assert.ok(Math.abs(lo / n - .1) < .01);
  assert.equal(hash32("a"), hash32("a"));
});

test("正常的一天，晚上九點還算清醒；撐到凌晨四點半會很睏", () => {
  const b = day(), at21 = B.alertness(b, 21);
  assert.ok(at21 > 65 && at21 <= 100, `21:00=${at21}`);
  B.stayAwake(b, 7.5, 21);
  const at0430 = B.alertness(b, 28.5);
  assert.ok(at0430 < 30, `04:30=${at0430}`);
});

test("睡六小時的人，早上九點比通宵的人清醒很多", () => {
  const a = day(), n = day();
  B.stayAwake(a, 12, 21);
  B.stayAwake(n, 4.5, 21); B.sleep(n, 6, 25.5); B.stayAwake(n, 1.5, 31.5);
  assert.ok(B.alertness(n, 33) - B.alertness(a, 33) > 30, `${B.alertness(n, 33)} vs ${B.alertness(a, 33)}`);
});

test("咖啡因半衰期約五小時", () => {
  const b = day(); B.drinkCaffeine(b, 200); B.stayAwake(b, 1.5, 21);
  const peak = b.caf; B.stayAwake(b, 5, 22.5);
  assert.ok(peak > 150 && peak < 200, `peak=${peak}`);
  assert.ok(Math.abs(b.caf / peak - .5) < .03, `ratio=${b.caf / peak}`);
});

test("咖啡現在提神，但睡前還在身體裡就比較晚睡著、睡得比較淺", () => {
  const a = day(), c = day(); B.stayAwake(a, 3, 21); B.stayAwake(c, 2.3, 21); B.drinkCaffeine(c, 200); B.stayAwake(c, .7, 23.3);
  assert.ok(B.alertness(c, 24) > B.alertness(a, 24) + 10);
  const pa = B.sleepPlan(a, 24), pc = B.sleepPlan(c, 24);
  assert.ok(pc.latency > pa.latency + 20, `${pa.latency} ${pc.latency}`);
  assert.ok(pc.efficiency < pa.efficiency - .05);
});

test("吃完東西大約一小時後最想睡，三小時後就過去了", () => {
  const b = day(), base = day();
  B.eat(b, { sat: 40, load: 1 });
  const dip = h => { const x = structuredClone(b), y = structuredClone(base); B.stayAwake(x, h, 21); B.stayAwake(y, h, 21); return B.alertness(y, 21 + h) - B.alertness(x, 21 + h); };
  assert.ok(dip(1) > 12, `1h=${dip(1)}`);
  assert.ok(dip(1) > dip(.2) && dip(1) > dip(2));
  assert.ok(Math.abs(dip(3)) < 1.5, `3h=${dip(3)}`);
});

test("飽足值會隨時間下降，吃東西會補回來，不會超出 0–100", () => {
  const b = day({ sat: 60 }); B.stayAwake(b, 3, 21);
  assert.ok(b.sat < 45 && b.sat > 30, `sat=${b.sat}`);
  B.eat(b, { sat: 90, load: .5 }); assert.equal(b.sat, 100);
  B.stayAwake(b, 40, 24); assert.equal(b.sat, 0);
});

test("睡過頭的機率：睡得少、睡前有咖啡因、鬧鐘少都會升高；睡飽很低", () => {
  const p = o => B.oversleepP({ slept: 7, caf: 0, alarms: 1, alert: 70, ...o });
  assert.ok(p({}) <= .06, `${p({})}`);
  assert.ok(p({ slept: 2, alert: 30 }) > .3, `${p({ slept: 2, alert: 30 })}`);
  assert.ok(p({ slept: 4, alert: 45, caf: 120 }) > p({ slept: 4, alert: 45 }) + .05);
  assert.ok(p({ slept: 3, alert: 40, alarms: 5 }) < p({ slept: 3, alert: 40, alarms: 1 }) * .6);
  assert.ok(p({ slept: 0, alert: 0, caf: 400 }) <= .85);
});
