#!/usr/bin/env node
// 版面檢查：用真的瀏覽器在各種螢幕上玩一整局，確認
//   1. 劇情模式不用滑：選項全部在畫面裡，整頁、整張考卷都不會捲
//   2. 字不會疊在一起，也不會被切掉（字放大 125% 也一樣）
//   3. 剛剛發生的事看得到
// 用法：先開伺服器，再 node tools/layout_check.js http://127.0.0.1:3000 [放截圖的資料夾]
// 需要 Playwright。各種螢幕同時跑，約 10 秒。
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:3000";
const SHOTS = process.argv[3];
const SCREENS = [
  { name: "iPhone 13", w: 390, h: 664 },
  { name: "iPhone SE", w: 375, h: 553 },
  { name: "iPhone Pro Max", w: 430, h: 740 },
  { name: "Android 小", w: 360, h: 612 },
  { name: "最窄 320", w: 320, h: 568, scrollOk: true },
  { name: "橫著拿", w: 844, h: 390 },
  { name: "電腦", w: 1280, h: 800 },
  { name: "iPhone SE 沒字型", w: 375, h: 553, noFont: true },
  { name: "橫著拿 沒字型", w: 844, h: 390, noFont: true },
  { name: "字放大 125%", w: 390, h: 664, zoom: 1.25, scrollOk: true },
];

/** 在頁面裡跑：找疊在一起、被切掉的字 */
function inspect() {
  const bad = [];
  const seen = e => e.checkVisibility?.() !== false && e.getClientRects().length;
  // 每一段字真正畫出來的範圍（一行一個框）
  const lines = root => {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (!n.data.trim() || !seen(n.parentElement)) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      // 被外框裁掉的部分看不到，不算（例如太長縮成「…」的科目名稱）
      let L = -1e9, R = 1e9, T = -1e9, B = 1e9;
      for (let e = n.parentElement; e && e !== document.body; e = e.parentElement) {
        if (getComputedStyle(e).overflowX === "visible") continue;
        const c = e.getBoundingClientRect();
        L = Math.max(L, c.left); R = Math.min(R, c.right); T = Math.max(T, c.top); B = Math.min(B, c.bottom);
      }
      for (const q of r.getClientRects()) {
        const b = { left: Math.max(q.left, L), right: Math.min(q.right, R), top: Math.max(q.top, T), bottom: Math.min(q.bottom, B) };
        b.width = b.right - b.left; b.height = b.bottom - b.top;
        if (b.width > 1 && b.height > 1) out.push({ b, n });
      }
    }
    return out;
  };
  const scope = [".stage", ".shot", ".sheet", ".paper-head", ".now", ".vitals", ".statusbar", ".forecast", ".report", ".doc", "#tabbody", ".subnav", ".title-screen"];
  for (const sel of scope) for (const root of document.querySelectorAll(sel)) {
    const L = lines(root);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      if (L[i].n === L[j].n) continue;
      const a = L[i].b, b = L[j].b;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      // 行高本來就會讓上下框疊一點點，要疊超過半個字高才算
      if (x > 1.5 && y > Math.min(a.height, b.height) * 0.5)
        bad.push(`${sel} 疊字 ${Math.round(x)}px：「${L[i].n.data.trim().slice(0, 12)}」×「${L[j].n.data.trim().slice(0, 12)}」`);
    }
  }
  for (const e of document.querySelectorAll(".choice, .vital, .q, .note-card, .next-card, .btn, .fold summary, .whisper"))
    if (seen(e) && e.scrollWidth > e.clientWidth + 1) bad.push(`被切掉：${e.className}「${e.textContent.trim().slice(0, 14)}」`);
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push("整頁可以左右滑");

  const paper = document.querySelector("#paper"), log = document.querySelector("#log") || paper;
  if (!paper || !location.hash.startsWith("#/story")) return { bad };
  const hidden = [...document.querySelectorAll(".choice")].filter(c => {
    const r = c.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight + 1;
  }).length;
  const fresh = [...log.querySelectorAll(".new")];
  const lr = log.getBoundingClientRect();
  const cut = fresh.length ? fresh.at(-1).getBoundingClientRect().bottom - lr.bottom : 0;
  return { bad, hidden, scroll: paper.scrollHeight - paper.clientHeight, log: Math.round(lr.height),
    cut: Math.max(0, Math.round(cut)), lost: fresh.length > 0 && fresh[0].getBoundingClientRect().top < lr.top - 1 };
}

const REAL = {   // 「真的要考」：故意用很長的科目名稱
  v: 1, startedAt: 21, woke: 7.5, slept: 6,
  exams: [{ name: "高等資料庫系統設計與大型分散式儲存架構專題研討", at: 33 }, { name: "Introduction-to-Computational-Neuroscience", at: 37 }],
  acts: [{ t: 21, kind: "coffee", mg: 95 }, { t: 21.2, kind: "sleep", hours: 6.5 }, { t: 21.3, kind: "coffee", mg: 95 }], answers: {},
};

async function run(browser, s) {
  const errs = new Set(), out = { cut: [], log: [] };
  // noFont：手寫字型抓不到（網路慢）時會用系統字型，字比較高，一樣要放得下
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, hasTouch: s.w < 900, isMobile: s.w < 900, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", e => errs.add("程式錯誤：" + e.message));
  if (s.zoom) await page.addInitScript(z => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = 16 * z + "px"; }), s.zoom);
  if (s.noFont) await page.route("**/*.woff2*", r => r.abort());
  await page.clock.install({ time: new Date("2026-12-25T21:30:00") });
  const shot = n => SHOTS && page.screenshot({ path: `${SHOTS}/${s.name}-${n}.png` });
  const look = async (where) => { const r = await page.evaluate(inspect); r.bad.forEach(b => errs.add(`${where}：${b}`)); return r; };

  await page.goto(BASE + "/"); await page.waitForSelector(".mode"); await look("開場"); await shot("title");
  // 第二局是從朋友的連結進來的：多了挑戰那句話和比分數的表
  for (const [seed, vs] of [["demo1", ""], ["long7", "&vs=287-66-65-48"]]) {
    await page.goto(`${BASE}/#/story?seed=${seed}${vs}`); await page.waitForSelector(".choice");
    await page.evaluate(() => document.fonts.load("16px Iansui", "題").catch(() => 0));
    for (let i = 0; i < 60 && !(await page.locator(".report").count()); i++) {
      const r = await look(`${seed} 第 ${i + 1} 題`);
      if (r.hidden && !s.scrollOk) errs.add(`${seed} 第 ${i + 1} 題：${r.hidden} 個選項在畫面外`);
      if (r.scroll > 1 && !s.scrollOk) errs.add(`${seed} 第 ${i + 1} 題：考卷還要滑 ${r.scroll}px`);
      if (r.lost) errs.add(`${seed} 第 ${i + 1} 題：剛剛發生的事跑到上面去了`);
      if (i) out.cut.push(r.cut); out.log.push(r.log);
      if (i === 0 || i === 13) await shot(`${seed}-${i}`);
      if (i === 0 && !(await page.locator(".whisper").count())) errs.add(`${seed}：開場沒有線索`);
      const n = await page.locator(".choice").count();
      // 三個選項＝考場門口：大多進場，讓一局走到底
      await page.locator(".choice").nth(n <= 3 ? 0 : (i * 5 + 1) % n).evaluate(e => e.click());
      await page.clock.runFor(400);
      if (await page.locator(".examing").count()) await page.clock.runFor(3000);
    }
    if (!(await page.locator(".report").count())) errs.add(`${seed}：沒有走到成績單`);
    await look("成績單");
    if (vs && !(await page.locator(".versus tr").count())) errs.add("成績單沒有跟朋友比");
    await page.locator("#shot").click();
    if (await page.waitForSelector(".shot img", { timeout: 8000 }).catch(() => null)) {
      await look("成績單圖片"); await shot(`${seed}-card`);
      const b = await page.locator("[data-close]").boundingBox();
      if (!b || b.y + b.height > s.h + 1) errs.add("成績單圖片：關閉按鈕在畫面外");
      await page.locator("[data-close]").click();
    } else errs.add("成績單圖片做不出來");
    if (await page.locator(".fold summary").count()) { await page.locator(".fold summary").click(); await look("成績單（全部展開）"); }
    await shot(`${seed}-report`);
  }

  await page.goto(BASE + "/#/exam"); await page.waitForSelector("#go"); await look("真的要考：設定");
  await page.evaluate(st => { st.dayStart = new Date().setHours(0, 0, 0, 0); localStorage.setItem("night_real_v1", JSON.stringify(st)); }, REAL);
  await page.reload(); await page.waitForSelector(".subnav"); await look("今晚怎麼過"); await shot("real-plan");
  await page.locator('[data-tab="quiz"]').click();
  if (await page.waitForSelector("[data-cat]", { timeout: 4000 }).catch(() => null)) {
    await look("挑題庫"); await page.locator("[data-cat]").first().click(); await look("題目");
    await page.locator("[data-opt]").first().click(); await look("詳解"); await shot("real-quiz");
  }
  await page.locator('[data-tab="ai"]').click(); await look("給 AI");
  await ctx.close();
  const c = out.cut.filter(x => x > 0);
  return { s, errs: [...errs], note: `紀錄區 ${Math.min(...out.log)}–${Math.max(...out.log)}px，${out.cut.length} 題裡有 ${c.length} 題的新內容要再滑一點（最多 ${Math.max(0, ...c)}px）` };
}

(async () => {
  // 不開 3D：這裡只量字和按鈕，房間畫什麼不影響
  const browser = await chromium.launch({ args: ["--disable-gpu", "--disable-software-rasterizer"] });
  const res = await Promise.all(SCREENS.map(s => run(browser, s).catch(e => ({ s, errs: ["跑不完：" + e.message.split("\n")[0]], note: "" }))));
  await browser.close();
  for (const r of res) {
    console.log(`${r.errs.length ? "✗" : "✓"} ${r.s.name}（${r.s.w}×${r.s.h}）${r.note}`);
    r.errs.slice(0, 8).forEach(e => console.log("    " + e));
    if (r.errs.length > 8) console.log(`    …還有 ${r.errs.length - 8} 個`);
  }
  process.exit(res.some(r => r.errs.length) ? 1 : 0);
})();
