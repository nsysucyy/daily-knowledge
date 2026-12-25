// 入口：開場、模式切換、說明頁。
// 網址用 hash（#/story、#/exam、#/odds），重新整理不會掉。

import { StoryUI } from "./ui.js?v=5";
import { parseStory } from "./share.js?v=5";
import { SOURCES, ROOT, SHRINK, DRAMA, EXAM_RULES, TYPHOON_RULE, CAFFEINE_RULE } from "./world.js?v=5";
import { GRADE_TABLE, GRADE_SRC } from "./learn.js?v=5";

const app = document.getElementById("app");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function route() {
  const h = location.hash.replace(/^#/, "") || "/";
  document.body.classList.remove("playing");
  document.body.scrollTop = 0; window.scrollTo(0, 0);
  if (h.startsWith("/story")) return story(parseStory(h));
  if (h.startsWith("/exam")) return realMode();
  if (h.startsWith("/odds")) return odds();
  return title();
}

/* ---------- 開場 ---------- */
function title() {
  document.title = "一個晚上一個奇蹟";
  app.innerHTML = `<div class="title-screen">
    <h1>一個晚上<br><span class="m">一個奇蹟</span></h1>
    <p class="sub">晚上九點到隔天早上九點。明天有一到三科考試，
      而你現在要決定每一個小時怎麼過。</p>

    <div class="modes">
      <button class="mode pri" type="button" data-go="/story">
        <b>只玩劇情</b>
        <span>假的考試、真的荒謬。看你這一晚會發生什麼事，最後給你一張成績單。</span>
      </button>
      <button class="mode" type="button" data-go="/exam">
        <b>真的要考</b>
        <span>明天真的有考試？用同一套介面陪你熬過今晚：真實時鐘、題庫作答、
          什麼時候該睡該吃該喝，還有一份可以貼給 AI 的狀況說明。</span>
      </button>
    </div>

    <p class="title-foot" id="foot">
      <a href="#/odds">這裡面的機率是怎麼來的</a><br>
      <a href="/daily">每日知識題庫（原本的站）</a>
    </p>
  </div>`;
  app.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go("#" + b.dataset.go));

  // 已經在用「真的要考」就把它推到前面
  try {
    const saved = JSON.parse(localStorage.getItem("night_real_v1") || "null");
    if (saved?.exams?.length) {
      const b = app.querySelector('[data-go="/exam"]');
      b.classList.add("pri");
      b.querySelector("span").textContent =
        `你還有一份今晚的計畫：${saved.exams.map(e => e.name).join("、")}。回去看現在該做什麼。`;
    }
  } catch (e) { /* 沒有就算了 */ }
}

/* ---------- 劇情模式 ---------- */
let ui = null;
function story({ seed, vs }) {
  document.title = "今晚｜一個晚上一個奇蹟";
  app.innerHTML = "";
  ui = new StoryUI(app, { onExit: () => go("#/") });
  ui.start(seed, vs);
}

/* ---------- 真的要考（另一個檔） ---------- */
async function realMode() {
  document.title = "今晚真的要考｜一個晚上一個奇蹟";
  app.innerHTML = `<div class="doc"><p class="muted">載入中…</p></div>`;
  const { RealUI } = await import("./real.js?v=5");
  new RealUI(app, { onExit: () => go("#/") }).start();
}

/* ---------- 機率從哪裡來 ---------- */
function odds() {
  document.title = "機率怎麼來的｜一個晚上一個奇蹟";
  const pct = x => (x * 100).toFixed(x < 0.01 ? 3 : x < 0.1 ? 2 : 1) + "%";
  app.innerHTML = `<div class="doc">
    <h2>機率怎麼來的</h2>
    <p class="muted">遊戲裡的倒楣事都對得上真實世界的數字。只是真實世界太無聊，
      所以換算過：先開 ${ROOT} 次方根，再乘 ${SHRINK}。
      這樣「罕見的事還是比較罕見」，但一個晚上也遇得到。
      劇情模式再乘 ${DRAMA} 倍——那是為了好笑，不是為了準。</p>

    <table>
      <tr><th>事情</th><th>真實發生率</th><th>遊戲一晚</th><th>劇情一晚</th></tr>
      ${SOURCES.map(s => `<tr>
        <td>${esc(s.label)}${s.estimate ? "<br><span class='src'>（我自己的估計）</span>" : ""}
          <br><span class="src">${esc(s.note)}</span>
          <br><span class="src"><a href="${esc(s.src.url)}" target="_blank" rel="noopener">${esc(s.src.title)}</a></span></td>
        <td class="n">${s.real < 0.01 ? s.real.toExponential(1) : s.real}<br><span class="src">${esc(s.per)}</span></td>
        <td class="n">${pct(s.game)}</td>
        <td class="n">${pct(s.story)}</td>
      </tr>`).join("")}
    </table>

    <h3>考試規則</h3>
    <p>${esc(EXAM_RULES.note)}
      <br><span class="src"><a href="${esc(EXAM_RULES.src.url)}" target="_blank" rel="noopener">${esc(EXAM_RULES.src.title)}</a></span></p>

    <h3>颱風假</h3>
    <p>${esc(TYPHOON_RULE.note)}
      <br><span class="src"><a href="${esc(TYPHOON_RULE.src.url)}" target="_blank" rel="noopener">${esc(TYPHOON_RULE.src.title)}</a></span></p>

    <h3>咖啡因</h3>
    <p>${esc(CAFFEINE_RULE.note)}
      <br><span class="src"><a href="${esc(CAFFEINE_RULE.src.url)}" target="_blank" rel="noopener">${esc(CAFFEINE_RULE.src.title)}</a></span></p>

    <h3>等第與 GPA</h3>
    <p>照中山大學的等第制換算。
      <br><span class="src"><a href="${esc(GRADE_SRC.url)}" target="_blank" rel="noopener">${esc(GRADE_SRC.title)}</a></span></p>
    <table>
      <tr><th>分數</th><th>等第</th><th>GPA</th></tr>
      ${GRADE_TABLE.map((g, i) => `<tr>
        <td class="n">${g.min}${i === 0 ? "–100" : "–" + (GRADE_TABLE[i - 1].min - 1)}</td>
        <td class="n">${esc(g.letter)}</td><td class="n">${g.point}</td></tr>`).join("")}
    </table>

    <div class="btn-row" style="padding-left:0">
      <button class="btn" type="button" id="back">回開頭</button>
    </div>
  </div>`;
  app.querySelector("#back").onclick = () => go("#/");
}

window.addEventListener("hashchange", route);
route();
