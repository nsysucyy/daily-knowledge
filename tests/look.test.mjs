import test from "node:test";
import assert from "node:assert/strict";
import { windowColor, poseFor, lightPlan, effectFor, lum, POSES } from "../static/night/look.js";

const hex = /^#[0-9a-f]{6}$/;

test("窗外顏色一定是合法的顏色", () => {
  for (let c = 21; c <= 42; c += 0.5) {
    const k = windowColor(c, {});
    assert.match(k.sky, hex, `clock=${c} sky=${k.sky}`);
    assert.match(k.glow, hex, `clock=${c} glow=${k.glow}`);
    assert.ok(k.amb >= 0 && k.amb <= 1.2, `clock=${c} amb=${k.amb}`);
  }
});

test("窗外顏色：半夜最暗、天亮後最亮", () => {
  const night = lum(windowColor(25, {}).sky);     // 01:00
  const predawn = lum(windowColor(28, {}).sky);   // 04:00
  const dawn = lum(windowColor(30.5, {}).sky);    // 06:30
  const day = lum(windowColor(33, {}).sky);       // 09:00
  assert.ok(predawn <= night, `04 點 ${predawn} 該比 01 點 ${night} 暗`);
  assert.ok(dawn > predawn, "天要亮了要變亮");
  assert.ok(day > dawn, "白天最亮");
});

test("日出的顏色偏暖（紅多於藍），半夜偏冷", () => {
  const warm = windowColor(30.5, {}).glow;
  const cold = windowColor(25, {}).glow;
  const r = s => parseInt(s.slice(1, 3), 16), b = s => parseInt(s.slice(5, 7), 16);
  assert.ok(r(warm) > b(warm), `日出 ${warm} 該偏暖`);
  assert.ok(b(cold) >= r(cold), `半夜 ${cold} 該偏冷`);
});

test("下雨會讓窗外變灰、颱風更暗", () => {
  const clear = windowColor(33, { rain: 0 });
  const rainy = windowColor(33, { rain: 1 });
  const typhoon = windowColor(33, { typhoon: true });
  const sat = s => {
    const v = [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
    return Math.max(...v) - Math.min(...v);
  };
  assert.ok(sat(rainy.sky) < sat(clear.sky), "下雨該變灰");
  assert.ok(lum(typhoon.sky) < lum(rainy.sky), "颱風該更暗");
});

test("每個選項都有對應的動作，而且是場景認得的動作", () => {
  const ids = ["study", "study_hard", "switch", "phone", "eat", "coffee", "buy_drink",
    "water", "window", "help", "nap", "sleep_alarm",
    "exam_go", "exam_locked", "exam_cram", "exam_skip"];
  for (const id of ids) {
    const p = poseFor(id);
    assert.ok(POSES.includes(p), `${id} → ${p} 不是合法動作`);
  }
  assert.equal(poseFor("phone"), "phone");
  assert.equal(poseFor("sleep_alarm"), "sleep");
  assert.equal(poseFor("exam_go"), "exam");
  assert.equal(poseFor("買個不存在的東西"), "study", "不認得的要退回讀書");
});

test("燈光：停電全黑、天亮之後不用開日光燈", () => {
  const night = lightPlan({ clock: 23, blackout: false });
  const dark = lightPlan({ clock: 23, blackout: true });
  const morning = lightPlan({ clock: 33, blackout: false });
  assert.ok(night.lamp > 0 && night.ceiling > 0, "晚上燈要亮");
  assert.equal(dark.lamp, 0);
  assert.equal(dark.ceiling, 0);
  assert.ok(morning.ceiling < night.ceiling, "天亮了日光燈可以關小");
});

test("事件會變成畫面上的效果：地震會搖、停電會黑、火災有紅光", () => {
  assert.ok(effectFor("quake").shake > 0.5, "地震要搖");
  assert.ok(effectFor("quake_books").shake > 0, "餘震也要搖");
  assert.ok(effectFor("blackout").blackout, "停電要黑");
  assert.ok(effectFor("fire_drill").flash, "火警要閃");
  assert.deepEqual(effectFor("mom_call"), {}, "普通事件不要亂加特效");
});
