// 版面的規則：題號怎麼寫、選項怎麼排、檔案版號有沒有一起換。
// 真的畫在手機上的樣子由 tools/layout_check.js（Playwright）檢查。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as E from "../static/night/engine.js";
import { cn, choiceSpans } from "../static/night/look.js";

test("題號：20 以後也是中文數字，不會重複", () => {
  assert.equal(cn(1), "一");
  assert.equal(cn(10), "十");
  assert.equal(cn(11), "十一");
  assert.equal(cn(20), "二十");
  assert.equal(cn(21), "二十一");
  assert.equal(cn(45), "四十五");
  const all = Array.from({ length: 99 }, (_, i) => cn(i + 1));
  assert.equal(new Set(all).size, 99);
});

/** 照 CSS grid 的規則一格一格放，回傳每一列用掉幾欄 */
function rows(spans) {
  const out = [];
  let left = 0;
  for (const s of spans) {
    if (s > left) { out.push(0); left = 6; }
    out[out.length - 1] += s; left -= s;
  }
  return out;
}

test("選項排列：每一列都排滿 6 欄，最多 5 列", () => {
  for (let s = 0; s < 40; s++) {
    const g = E.newGame({ seed: "layout" + s, sim: true });
    for (let k = 0; !g.over && k < 45; k++) {
      const ids = E.options(g).map(o => o.id);
      const spans = choiceSpans(ids);
      assert.equal(spans.length, ids.length);
      const r = rows(spans);
      assert.ok(r.every(x => x === 6), `${ids} → ${spans}`);
      assert.ok(r.length <= 5, `${ids.length} 個選項排了 ${r.length} 列`);
      E.choose(g, ids[(s * 7 + k * 5) % ids.length]);
    }
  }
});

test("考場的選項字比較長，一列一個", () => {
  assert.deepEqual(choiceSpans(["exam_go", "exam_cram", "exam_skip"]), [6, 6, 6]);
});

test("靜態檔的 ?v= 全部同一個版號（Cloudflare 會讓瀏覽器留 4 小時舊檔）", () => {
  const dir = new URL("../static/night/", import.meta.url);
  const seen = new Map();
  for (const f of readdirSync(dir).filter(x => x.endsWith(".js"))) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const m of src.matchAll(/(?:from|import\()\s*"(\.\/[^"]+)"/g)) {
      const v = m[1].match(/\?v=(\w+)$/);
      assert.ok(v, `${f} 載入 ${m[1]} 沒有帶版號`);
      seen.set(`${f} → ${m[1]}`, v[1]);
    }
  }
  const html = readFileSync(new URL("../night.html", import.meta.url), "utf8");
  for (const m of html.matchAll(/\/static\/night\/[\w.]+\?v=(\w+)/g)) seen.set("night.html " + m[0], m[1]);
  assert.equal(new Set(seen.values()).size, 1, JSON.stringify([...seen], null, 1));
});
