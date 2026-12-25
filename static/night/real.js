// 「真的要考」模式：明天真的有考試的時候用的。
// 跟劇情模式共用同一套身體模型與版面，但時間是真的、題目是真的。
//
// 狀態只存「幾點做了什麼」（localStorage），身體每次都重算，
// 關掉網頁再回來不會亂，也不會偷偷累積看不見的數字。

import * as B from "./body.js?v=3";
import { plan, buildBody, hhmm, RULES } from "./coach.js?v=3";
import { Room2D, hasWebGL } from "./room2d.js?v=3";
import { poseFor } from "./look.js?v=3";

const KEY = "night_real_v1";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** 真實時間 → 「今天 00:00 起算的小時」。跨夜的考試就是 24+ */
function nowHours(d = new Date()) {
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const save = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 無痕模式就算了 */ } };

export class RealUI {
  constructor(host, { onExit } = {}) {
    this.host = host;
    this.onExit = onExit;
    this.tab = "plan";
  }

  start() {
    this.state = load();
    if (!this.state) return this.setup();
    this.main();
  }

  /* ---------------- 設定 ---------------- */
  setup(err) {
    document.body.classList.remove("playing");
    const n = new Date();
    const hh = String(n.getHours()).padStart(2, "0") + ":" + String(n.getMinutes()).padStart(2, "0");
    this.host.innerHTML = `<div class="doc">
      <h2>明天真的要考</h2>
      <p class="muted">先告訴我幾件事，接下來整晚我會幫你算：什麼時候該睡、什麼時候喝咖啡、
        什麼時候吃，才能在考試那一刻最清醒。<br>
        這些只會留在你自己的瀏覽器裡，不會上傳。</p>
      ${err ? `<p class="red">${esc(err)}</p>` : ""}

      <h3>明天的考試</h3>
      <div id="exams"></div>
      <button class="btn" type="button" id="add" style="margin-top:8px">＋ 再加一科</button>

      <h3>你現在的狀態</h3>
      <div class="form-grid">
        <label>現在幾點<input type="time" id="f_now" value="${hh}"></label>
        <label>今天幾點起床<input type="time" id="f_woke" value="07:30"></label>
        <label>昨晚睡幾小時<input type="number" id="f_slept" value="6.5" step="0.5" min="0" max="14"></label>
        <label>今天已經喝了幾杯咖啡<input type="number" id="f_cups" value="0" step="1" min="0" max="8"></label>
      </div>

      <div class="btn-row" style="padding-left:0">
        <button class="btn pri" type="button" id="go">開始</button>
        <button class="btn" type="button" id="back">回開頭</button>
      </div>
    </div>`;

    this.examRows = [{ name: "", at: "09:00" }];
    this.drawExams();
    this.host.querySelector("#add").onclick = () => {
      if (this.examRows.length >= 4) return;
      const last = this.examRows.at(-1);
      const nextAt = { "09:00": "13:00", "13:00": "18:00" }[last.at] || "18:00";
      this.examRows.push({ name: "", at: nextAt });
      this.drawExams();
    };
    this.host.querySelector("#go").onclick = () => this.begin();
    this.host.querySelector("#back").onclick = () => this.onExit?.();
  }

  drawExams() {
    const box = this.host.querySelector("#exams");
    box.innerHTML = this.examRows.map((e, i) => `<div class="exam-row">
      <input type="text" placeholder="科目（例：離散數學）" value="${esc(e.name)}" data-i="${i}" data-k="name">
      <input type="time" value="${esc(e.at)}" data-i="${i}" data-k="at">
      ${this.examRows.length > 1 ? `<button type="button" data-del="${i}" aria-label="刪掉這一科">✕</button>` : ""}
    </div>`).join("");
    box.querySelectorAll("input").forEach(el => {
      el.oninput = () => { this.examRows[+el.dataset.i][el.dataset.k] = el.value; };
    });
    box.querySelectorAll("[data-del]").forEach(b => {
      b.onclick = () => { this.examRows.splice(+b.dataset.del, 1); this.drawExams(); };
    });
  }

  begin() {
    const q = id => this.host.querySelector(id).value;
    const toH = v => { const [a, b] = String(v).split(":").map(Number); return a + (b || 0) / 60; };
    const now = toH(q("#f_now"));
    const exams = this.examRows
      .filter(e => e.at)
      .map(e => {
        let at = toH(e.at);
        if (at < now) at += 24;                 // 比現在早＝明天
        return { name: e.name.trim() || "考試", at };
      })
      .sort((a, b) => a.at - b.at);
    if (!exams.length) return this.setup("至少要有一科。");

    const cups = Math.max(0, Number(q("#f_cups")) || 0);
    this.state = {
      v: 1,
      startedAt: now,
      dayStart: new Date().setHours(0, 0, 0, 0),    // 用來把真實時間換算成同一條時間軸
      woke: toH(q("#f_woke")),
      slept: Math.max(0, Number(q("#f_slept")) || 0),
      exams,
      acts: Array.from({ length: cups }, (_, i) => ({ t: now - 2 - i * 1.5, kind: "coffee", mg: RULES.cupMg })),
      answers: {},
    };
    save(this.state);
    this.main();
  }

  /* ---------------- 主畫面 ---------------- */
  now() {
    const d = new Date();
    let h = nowHours(d);
    // 跨過午夜就接到 24 以後，跟考試的時間軸對得起來
    const days = Math.round((d.setHours(0, 0, 0, 0) - this.state.dayStart) / 86400000);
    return h + days * 24;
  }

  main() {
    document.body.classList.add("playing");
    this.host.innerHTML = `
      <div class="stage" id="stage">
        <div class="statusbar">
          <span class="clock" id="st-clock">--:--</span>
          <span class="wx" id="st-sub"></span>
          <span class="right"><button id="st-reset" type="button">重設</button></span>
        </div>
      </div>
      <div class="paper" id="paper"></div>`;
    this.stage = this.host.querySelector("#stage");
    this.paper = this.host.querySelector("#paper");
    this.host.querySelector("#st-reset").onclick = () => {
      if (!confirm("把今晚的紀錄清掉，重新設定？")) return;
      localStorage.removeItem(KEY);
      this.setup();
    };
    this.mountRoom();
    this.render();
    clearInterval(this._tick);
    this._tick = setInterval(() => { if (document.body.contains(this.paper)) this.render(); else clearInterval(this._tick); }, 30000);
  }

  async mountRoom() {
    this.room = new Room2D();
    this.room.mount(this.stage);
    this.room.setTime(this.now());
    if (!hasWebGL()) return;
    try {
      const { Room3D } = await import("./scene3d.js?v=3");
      const r3 = new Room3D();
      if (r3.mount(this.stage)) { this.room.dispose(); this.room = r3; this.room.setTime(this.now()); }
    } catch (e) { /* 平面版就好 */ }
  }

  render() {
    const now = this.now();
    const body = buildBody(this.state, now);
    const p = plan({ now, exams: this.state.exams, body });
    this.p = p; this.body = body;

    const alert = B.alertness(body, now);
    this.host.querySelector("#st-clock").textContent = hhmm(now);
    // 科目名稱自己取的，可能很長：名稱可以縮成「…」，剩多久一定要看得到
    this.host.querySelector("#st-sub").innerHTML = p.done
      ? "考完了"
      : `<span class="nm">${esc(p.first.name)}</span><span class="gap">${fmtGap(p.first.at - now)}後</span>`;
    this.room?.setTime?.(now);
    this.room?.setPose?.(this.tab === "quiz" ? "study" : poseFor("study"));

    this.paper.innerHTML = `
      <div class="pinned">${this.vitals(alert, body, p)}
      <div class="subnav">
        ${["plan", "quiz", "ai"].map(t => `<button type="button" data-tab="${t}"
          class="${this.tab === t ? "on" : ""}">${{ plan: "今晚怎麼過", quiz: "做題目", ai: "給 AI 的 prompt" }[t]}</button>`).join("")}
      </div></div>
      <div id="tabbody"></div>`;
    this.paper.querySelectorAll("[data-tab]").forEach(b => {
      b.onclick = () => { this.tab = b.dataset.tab; this.render(); this.paper.scrollTop = 0; };
    });
    const body_ = this.paper.querySelector("#tabbody");
    if (this.tab === "plan") this.renderPlan(body_, p, now);
    else if (this.tab === "quiz") this.renderQuiz(body_);
    else this.renderAI(body_, p, now);
  }

  vitals(alert, body, p) {
    const caf = Math.round(B.cafAt(body, this.now()));
    const cell = (k, v, pct, warn) => `<div class="vital${warn ? " warn" : ""}">
      <span class="v">${v}</span><span class="k">${k}</span>
      <span class="bar"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span></div>`;
    return `<div class="vitals">
      ${cell("清醒", alert, alert, alert < 40)}
      ${cell("咖啡因", caf + "<small>mg</small>", (caf / 300) * 100, caf > 200)}
      ${cell("肚子", Math.round(body.sat), body.sat, body.sat < 25)}
      ${cell("水分", Math.round(body.water), body.water, body.water < 35)}
    </div>`;
  }

  /* ---------- 今晚怎麼過 ---------- */
  renderPlan(host, p, now) {
    if (p.done) {
      host.innerHTML = `<div class="sec"><h3>考完了</h3>
        <p>今晚的紀錄還留著。要重來就按右上角「重設」。</p>
        ${this.lookBack(now)}</div>`;
      return;
    }
    const nextThing = this.nextThing(p, now);
    host.innerHTML = `
      <div class="now">
        <p class="ask">現在該做什麼</p>
        <div class="next-card">
          <b>${esc(nextThing.what)}</b>
          <span>${esc(nextThing.why)}</span>
        </div>
        <div class="choices acts">
          <button class="choice act" type="button" data-act="coffee"><span class="ltr">☕</span><span class="lb">我喝了咖啡<em>一杯約 ${RULES.cupMg} 毫克</em></span></button>
          <button class="choice act" type="button" data-act="meal"><span class="ltr">🍚</span><span class="lb">我吃了東西</span></button>
          <button class="choice act" type="button" data-act="water"><span class="ltr">💧</span><span class="lb">我喝了水</span></button>
          <button class="choice act" type="button" data-act="sleep"><span class="ltr">🛏</span><span class="lb">我要去睡了<em>醒來再回到這一頁</em></span></button>
        </div>
      </div>

      <div class="sec">
        <h3>到考完為止的清醒度</h3>
        ${curveSVG(p, now)}
        <p class="muted" style="font-size:.8rem">灰色是睡覺、☕ 是建議喝咖啡的時間、🍚 是吃東西、紅線是考試。</p>
      </div>

      <div class="sec">
        <h3>今晚的建議</h3>
        <ol class="advice">
          ${p.sleep ? `<li><b>${hhmm(p.sleep.from)} 去睡，${hhmm(p.sleep.to)} 起床</b>（${p.sleep.hours} 小時）<br>
            <span class="muted">${esc(p.sleep.why)}</span></li>` : ""}
          ${p.coffee.map(c => `<li><b>${hhmm(c.at)} 喝咖啡</b><br><span class="muted">${esc(c.why)}</span></li>`).join("")}
          ${p.meal.map(m => `<li><b>${hhmm(m.at)} 吃東西</b><br><span class="muted">${esc(m.why)}</span></li>`).join("")}
        </ol>
        ${p.warnings.length ? `<div class="note-card">${p.warnings.map(esc).join("<br>")}</div>` : ""}
        <p class="muted" style="font-size:.8rem">咖啡因一天上限 ${RULES.dailyCaffeineMg} 毫克
          （<a href="${RULES.src.caffeine.url}" target="_blank" rel="noopener">${esc(RULES.src.caffeine.title)}</a>）。</p>
      </div>

      ${this.lookBack(now)}`;

    host.querySelectorAll("[data-act]").forEach(b => b.onclick = () => this.act(b.dataset.act));
  }

  /** 現在這一刻最該做的事 */
  nextThing(p, now) {
    const gap = p.first.at - now;
    const alert = B.alertness(this.body, now);
    if (p.sleep && now >= p.sleep.from - 0.25 && now < p.sleep.to)
      return { what: `去睡。鬧鐘設 ${hhmm(p.sleep.to)}。`, why: p.sleep.why };
    const soonCoffee = p.coffee.find(c => Math.abs(c.at - now) < 0.3);
    if (soonCoffee) return { what: "現在喝咖啡剛好", why: soonCoffee.why };
    const soonMeal = p.meal.find(m => Math.abs(m.at - now) < 0.4);
    if (soonMeal) return { what: "現在吃東西剛好", why: soonMeal.why };
    if (gap < 0.6) return { what: `出發去考場（${hhmm(p.first.at)} 開始）`, why: "遲到 30 分鐘後多數學校就不讓進了。" };
    if (this.body.water < 35) return { what: "先去喝水", why: "缺水會直接扣掉清醒度，而且喝水不花時間。" };
    if (alert < 40) return { what: "不要硬讀了，瞇 20 分鐘", why: `清醒度只有 ${alert}，這種狀態讀進去的東西明天想不起來。` };
    return { what: "繼續讀", why: `現在清醒度 ${alert}，是今晚還不錯的時段。讀完一段就按下面的紀錄。` };
  }

  lookBack(now) {
    const acts = (this.state.acts ?? []).filter(a => a.t <= now);
    if (!acts.length) return "";
    const name = { coffee: "咖啡", meal: "吃東西", water: "喝水", sleep: "睡覺", study: "讀書" };
    return `<div class="sec"><h3>你今晚做了什麼</h3>
      <div class="sheet flat">
        ${acts.slice().reverse().map(a => `<div class="q">
          <span class="no">${hhmm(a.t)}</span>
          <span class="what">${name[a.kind] ?? a.kind}${a.kind === "sleep" ? `，睡了 ${a.hours ?? "?"} 小時` : ""}</span>
        </div>`).join("")}
      </div></div>`;
  }

  act(kind) {
    const now = this.now();
    if (kind === "sleep") {
      const to = this.p?.sleep?.to ?? now + 6;
      const hours = Math.max(0.5, Math.round((to - now) * 2) / 2);
      if (!confirm(`記錄：現在去睡，睡到 ${hhmm(now + hours)}（${hours} 小時）。醒來再打開這一頁。`)) return;
      this.state.acts.push({ t: now, kind: "sleep", hours });
    } else if (kind === "coffee") {
      this.state.acts.push({ t: now, kind: "coffee", mg: RULES.cupMg });
    } else {
      this.state.acts.push({ t: now, kind });
    }
    save(this.state);
    this.room?.setPose?.(poseFor({ coffee: "coffee", meal: "eat", water: "water", sleep: "sleep_alarm" }[kind] ?? "study"));
    this.render();
  }

  /* ---------- 做題目 ---------- */
  async renderQuiz(host) {
    if (!this.bank) {
      host.innerHTML = `<div class="sec"><p class="muted">題庫載入中…</p></div>`;
      try {
        const r = await fetch("/api/knowledge");
        const d = await r.json();
        this.bank = (d.items ?? []).filter(x => (x.quiz ?? []).length);
      } catch (e) { this.bank = []; }
    }
    if (!this.bank.length) {
      host.innerHTML = `<div class="sec"><h3>題庫是空的</h3>
        <p>切到「給 AI 的 prompt」，讓 AI 照你明天的科目生一包題目，
        再到 <a href="/admin">管理頁</a> 上傳，回來就能做。</p></div>`;
      return;
    }
    if (!this.quiz) {
      const cats = [...new Set(this.bank.map(x => x.collection || x.category))];
      host.innerHTML = `<div class="sec">
        <h3>挑一包來做</h3>
        <p class="muted">邊等邊做幾題，比一直滑手機有用。做完會記進你的紀錄。</p>
        <div class="choices">
          ${cats.map(c => `<button class="choice" type="button" data-cat="${esc(c)}">
            <span class="ltr">▸</span><span class="lb">${esc(c)}
            <em>${this.bank.filter(x => (x.collection || x.category) === c).reduce((a, x) => a + x.quiz.length, 0)} 題</em></span>
          </button>`).join("")}
        </div></div>`;
      host.querySelectorAll("[data-cat]").forEach(b => b.onclick = () => {
        const items = this.bank.filter(x => (x.collection || x.category) === b.dataset.cat);
        const qs = [];
        for (const it of items) it.quiz.forEach((q, i) => qs.push({ ...q, from: it.title, key: it.id + "#" + i }));
        this.quiz = { cat: b.dataset.cat, qs, i: 0, right: 0, picked: null };
        this.render();
      });
      return;
    }

    const { qs, i } = this.quiz;
    if (i >= qs.length) {
      host.innerHTML = `<div class="sec">
        <h3>做完了：${this.quiz.right}／${qs.length}</h3>
        <p>${this.quiz.right / qs.length >= 0.8 ? "這一包你已經很熟了，換一包。" : "錯的那幾題，等一下睡前再看一次就好——不用整包重做。"}</p>
        <div class="btn-row" style="padding-left:0">
          <button class="btn pri" type="button" id="more">換一包</button>
        </div></div>`;
      host.querySelector("#more").onclick = () => { this.quiz = null; this.render(); };
      return;
    }
    const q = qs[i];
    const picked = this.quiz.picked;
    host.innerHTML = `<div class="now">
      <p class="muted" style="font-size:.8rem;margin:0">${esc(this.quiz.cat)}　第 ${i + 1}／${qs.length} 題　來自〈${esc(q.from)}〉</p>
      <p class="ask">${esc(q.question)}</p>
      <div class="choices">
        ${(q.options ?? []).map((o, k) => {
          const state = picked == null ? "" : k === q.answer_index ? " right" : k === picked ? " wrong" : "";
          return `<button class="choice${state}" type="button" data-opt="${k}" ${picked != null ? "disabled" : ""}>
            <span class="ltr">(${"ABCDEFG"[k]})</span><span class="lb">${esc(o)}</span></button>`;
        }).join("")}
      </div>
      ${picked != null ? `<div class="note-card${picked === q.answer_index ? " good" : ""}">
        <span class="tagline">${picked === q.answer_index ? "對了" : "正解是 " + "ABCDEFG"[q.answer_index]}</span>
        ${esc(q.explanation ?? "")}</div>
        <div class="btn-row" style="padding-left:0"><button class="btn pri" type="button" id="nx">下一題</button></div>` : ""}
    </div>`;
    host.querySelectorAll("[data-opt]").forEach(b => b.onclick = () => {
      this.quiz.picked = +b.dataset.opt;
      if (this.quiz.picked === q.answer_index) this.quiz.right++;
      this.render();
      // 題目長的時候詳解會在畫面外：帶過去，不用自己滑
      this.paper.querySelector("#nx")?.scrollIntoView({ block: "nearest" });
    });
    const nx = host.querySelector("#nx");
    if (nx) nx.onclick = () => {
      this.quiz.i++; this.quiz.picked = null;
      if (this.quiz.i % 5 === 0) { this.state.acts.push({ t: this.now(), kind: "study" }); save(this.state); }
      this.render();
      this.paper.scrollTop = 0;
    };
  }

  /* ---------- 給 AI 的 prompt ---------- */
  renderAI(host, p, now) {
    const subjects = this.state.exams.map(e => `${e.name}（${hhmm(e.at)}）`).join("、");
    const makePrompt = `你現在是一個「考前題庫生成器」。只輸出一個合法的 JSON 陣列，不要任何開場白或說明。

我明天要考：${subjects}。
請針對這些科目，生成 10 篇考前複習卡，每篇 3–5 題選擇題，難度偏向期末考會考的概念題。

每個物件的欄位：
- id (string)：英數字、底線、點、連字號，全域唯一，例如 "ds-final-01"
- collection (string)：系列名稱，填 "${esc(this.state.exams[0]?.name ?? "考前複習")} 考前複習"
- order (number)：系列內的排序，從 1 開始
- category (string)：2–6 字的分類
- title (string)：這一篇的主題
- summary (string)：一句話結論，50 字以內
- content (string[])：3–5 段內文，每段 80–150 字；只放考試會用到的推導與觀念，不要客套話
- key_takeaways (string[])：3 條重點
- quiz (object[])：3–5 題，每題 question / options（剛好 4 個，不要加 A. B. 前綴）/ answer_index（0–3，答案位置要分散）/ explanation

全部用台灣繁體中文。字串裡不要用 Markdown。
生成完我會把整段 JSON 貼到 ${location.origin}/admin 上傳。`;

    const acts = (this.state.acts ?? []).filter(a => a.t <= now);
    const name = { coffee: "喝咖啡", meal: "吃東西", water: "喝水", sleep: "睡覺", study: "讀書" };
    const analysePrompt = `我明天要考：${subjects}。現在是 ${hhmm(now)}。

我今晚到現在做過的事：
${acts.length ? acts.map(a => `- ${hhmm(a.t)} ${name[a.kind] ?? a.kind}${a.kind === "sleep" ? `（${a.hours} 小時）` : ""}`).join("\n") : "- （還沒做什麼）"}

我的狀態：今天 ${hhmm(this.state.woke)} 起床、昨晚睡 ${this.state.slept} 小時、
目前血中咖啡因約 ${Math.round(B.cafAt(this.body, now))} 毫克、
清醒度（0–100）約 ${B.alertness(this.body, now)}、飽足 ${Math.round(this.body.sat)}、水分 ${Math.round(this.body.water)}。

請幫我判斷：
1. 接下來到考試，我這樣安排會發生什麼事？哪一段會最想睡？
2. 如果我現在改做一件事，最該改哪一件？為什麼？
3. 考試當下最可能出問題的是什麼（寫不完、手抖、肚子餓、想睡），怎麼先擋掉？
請直接講結論和理由，不要重複我的資料。`;

    host.innerHTML = `<div class="sec">
      <h3>讓 AI 幫你出題</h3>
      <p class="muted">貼給任何一個 AI，它會生出可以直接上傳的題庫 JSON。
        上傳到 <a href="/admin">管理頁</a> 之後，回到「做題目」就能練。</p>
      <textarea class="prompt" readonly rows="8">${esc(makePrompt)}</textarea>
      <div class="btn-row" style="padding-left:0"><button class="btn pri" type="button" data-copy="0">複製</button></div>

      <h3 style="margin-top:26px">讓 AI 看你今晚的狀況</h3>
      <p class="muted">這段裡面是你按過的紀錄和算出來的身體狀態，沒有任何個人資料。</p>
      <textarea class="prompt" readonly rows="8">${esc(analysePrompt)}</textarea>
      <div class="btn-row" style="padding-left:0"><button class="btn pri" type="button" data-copy="1">複製</button></div>
    </div>`;
    host.querySelectorAll("[data-copy]").forEach((b, k) => b.onclick = async () => {
      const t = host.querySelectorAll("textarea")[+b.dataset.copy];
      try { await navigator.clipboard.writeText(t.value); b.textContent = "已複製"; }
      catch { t.select(); b.textContent = "請自己複製"; }
      setTimeout(() => { b.textContent = "複製"; }, 2000);
    });
  }
}

/* ---------- 清醒度曲線 ---------- */
function curveSVG(p, now) {
  const c = p.curve;
  if (!c.length) return "";
  const W = 320, H = 96, PAD = 6;
  const h0 = c[0].h, h1 = c.at(-1).h;
  const x = h => PAD + ((h - h0) / Math.max(0.1, h1 - h0)) * (W - PAD * 2);
  const y = a => H - 14 - (a / 100) * (H - 26);
  const pts = c.map(pt => `${x(pt.h).toFixed(1)},${y(pt.alert).toFixed(1)}`).join(" ");
  const bands = p.sleep
    ? `<rect x="${x(p.sleep.from)}" y="4" width="${x(p.sleep.to) - x(p.sleep.from)}" height="${H - 18}" fill="#2f3338" opacity=".10"/>`
    : "";
  const exams = p.exams.map(e => `
    <line x1="${x(e.at)}" y1="4" x2="${x(e.at)}" y2="${H - 14}" stroke="#d8362a" stroke-width="1.5"/>
    <text x="${x(e.at)}" y="${H - 3}" font-size="9" fill="#d8362a" text-anchor="middle">${esc(hhmm(e.at))}</text>`).join("");
  const dots = [
    ...p.coffee.map(k => ({ h: k.at, t: "☕" })),
    ...p.meal.map(k => ({ h: k.at, t: "🍚" })),
  ].map(d => `<text x="${x(d.h)}" y="16" font-size="11" text-anchor="middle">${d.t}</text>`).join("");
  const nowLine = now >= h0 && now <= h1
    ? `<line x1="${x(now)}" y1="4" x2="${x(now)}" y2="${H - 14}" stroke="#2f3338" stroke-dasharray="2 2" stroke-width="1"/>` : "";
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" role="img"
    aria-label="從現在到考完的清醒度預測">
    ${bands}
    <line x1="${PAD}" y1="${y(50)}" x2="${W - PAD}" y2="${y(50)}" stroke="#cfc7b4" stroke-dasharray="3 3"/>
    <polyline points="${pts}" fill="none" stroke="#2f3338" stroke-width="2"/>
    ${nowLine}${exams}${dots}
  </svg>`;
}

function fmtGap(h) {
  if (h <= 0) return "0 分鐘";
  const m = Math.round(h * 60);
  return m >= 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m} 分鐘`;
}
