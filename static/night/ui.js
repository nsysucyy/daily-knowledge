// 劇情模式的畫面。上半是房間，下半是一張考卷。
// 這個檔只管「畫」與「接按鈕」，規則一律在 engine.js。

import * as E from "./engine.js?v=4";
import * as B from "./body.js?v=4";
import * as L from "./learn.js?v=4";
import { poseFor, effectFor, windowColor, cn, choiceSpans } from "./look.js?v=4";
import { Room2D, hasWebGL } from "./room2d.js?v=4";

const LETTERS = "ABCDEFGHJKLM";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dur = m => m >= 60 ? (m / 60).toFixed(1).replace(/\.0$/, "") + " 小時" : m + " 分";

// 三個一列的小格子放不下全名，畫面上用短的（考卷上記的、朗讀的還是全名）
const SHORT = {
  switch: "換一科", eat: "吃東西", buy_drink: "買飲料", water: "喝水",
  window: "看窗外", help: "幫室友", nap: "瞇一下",
};
const SHORT_HINT = { "連讀兩小時不休息": "中間不休息", "手已經在抖了": "手在抖了", "已經滑過好幾次了": "滑太多次" };

export class StoryUI {
  constructor(host, { onExit } = {}) {
    this.host = host;
    this.onExit = onExit;
    this.room = null;
    this.gradedUpTo = 0;
  }

  /** 開一局。seed 一樣、選擇一樣，結果就一樣。 */
  start(seed) {
    this.g = E.newGame({ seed: seed ?? String(Date.now()), drama: 1 });
    this.shell();
    this.mountRoom();
    this.render();
    return this.g;
  }

  /* ---------- 版面骨架 ---------- */
  shell() {
    document.body.classList.add("playing");
    this.host.innerHTML = `
      <div class="stage" id="stage">
        <div class="statusbar">
          <span class="clock" id="st-clock">21:00</span>
          <span class="wx" id="st-wx"></span>
          <span class="right">
            <button id="st-music" type="button">音樂：關</button>
            <button id="st-quit" type="button">離開</button>
          </span>
        </div>
        <div class="forecast" id="forecast"></div>
      </div>
      <div class="paper story" id="paper"></div>`;
    this.stage = this.host.querySelector("#stage");
    this.paper = this.host.querySelector("#paper");
    this.host.querySelector("#st-quit").onclick = () => this.onExit?.();
    this.host.querySelector("#st-music").onclick = () => this.cycleMusic();
    this.newFrom = 0;
    this.logTop = 0;
  }

  async mountRoom() {
    // 先放平面版（秒開），再在背景換成 3D。
    this.room = new Room2D();
    this.room.mount(this.stage);
    this.syncRoom();
    if (!hasWebGL()) return;
    try {
      const { Room3D } = await import("./scene3d.js?v=4");
      const r3 = new Room3D();
      if (r3.mount(this.stage)) {
        this.room.dispose();
        this.room = r3;
        this.syncRoom();
      }
    } catch (err) {
      console.warn("3D 載入失敗，續用平面版", err);
    }
  }

  /* ---------- 畫面同步 ---------- */
  syncRoom(pose) {
    const g = this.g;
    if (!this.room) return;
    if (!this.busy) this.room.setScene?.("home");
    const f = this.forecastNow();
    this.room.setWeather({
      rain: f ? f.rainReal : 0,
      typhoon: !!g.fate.weather.typhoon,
      cloud: f ? Math.max(f.rainReal, g.fate.weather.typhoon ? 1 : 0.2) : 0.2,
    });
    this.room.setTime(g.clock);
    this.room.setLights({ blackout: !!g.flags.blackout });
    if (pose) this.room.setPose(pose);
    // 考卷在檯燈下是暖的，天亮以後變白紙
    const amb = windowColor(g.clock, {}).amb;
    this.paper.style.setProperty("--tint", String(Math.max(0, 1 - amb * 1.25).toFixed(2)));
  }

  forecastNow() {
    const h = Math.floor(this.g.clock);
    return this.g.fate.forecast.find(f => f.hour === h) || this.g.fate.forecast.at(-1);
  }

  render() {
    const g = this.g;
    if (g.over) return this.renderReport();

    const alert = B.alertness(g.body);
    const s = g.subjects[g.focusIdx] || g.subjects[0];
    const pv = s ? L.progressView(s) : null;

    this.host.querySelector("#st-clock").textContent = E.clockLabel(g.clock);
    const f = this.forecastNow();
    this.host.querySelector("#st-wx").innerHTML = f
      ? `<span class="nm">${esc(g.fate.weather.label)}</span><span class="gap">${f.tempShown.toFixed(1)}°</span>` : "";
    this.host.querySelector("#st-music").textContent =
      "音樂：" + { none: "關", lyrics: "有歌詞", instrumental: "純音樂" }[g.music];

    this.renderForecast();

    // 一個畫面放得完：狀態在上、選項釘在下，中間寫過的自己捲。
    this.paper.innerHTML = `
      ${this.vitalsHTML(alert, pv)}
      <div class="log" id="log" tabindex="0" role="log" aria-label="今晚寫過的題目">
        ${this.headHTML()}
        <div class="sheet" id="sheet">${this.sheetHTML()}</div>
      </div>
      <div class="now" id="now">${this.nowHTML(pv)}</div>`;

    this.paper.querySelectorAll("[data-pick]").forEach(b => {
      b.onclick = () => this.pick(b.dataset.pick);
    });
    this.syncRoom();
    this.showLatest();
  }

  /** 寫過的那一段停在「剛剛發生的事」，不用自己滑下去找。 */
  showLatest() {
    const log = this.paper.querySelector("#log");
    const edge = () => {
      this.logTop = log.scrollTop;
      log.classList.toggle("up", log.scrollTop > 4);
      log.classList.toggle("down", log.scrollTop + log.clientHeight < log.scrollHeight - 4);
    };
    log.onscroll = edge;
    log.scrollTop = this.logTop;                 // 先回到剛才看的地方，再滑到新的
    if (this.scrollNext) {
      this.scrollNext = false;
      const first = log.querySelector(".new");
      const end = log.scrollHeight - log.clientHeight;
      // 新的內容比較長就從它的開頭看起
      const top = first
        ? Math.min(end, first.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop - 6)
        : end;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      log.scrollTo({ top, behavior: still ? "auto" : "smooth" });
    }
    edge();
  }

  headHTML() {
    const g = this.g;
    const names = g.subjects.map(s => s.name).join("、");
    return `<div class="paper-head">
      <span class="name">今晚的考卷</span>
      <span>科目：<b>${esc(names)}</b></span>
    </div>`;
  }

  vitalsHTML(alert, pv) {
    const g = this.g;
    const row = (k, v, pct, warn) => `<div class="vital${warn ? " warn" : ""}">
      <span class="v">${v}</span><span class="k">${k}</span>
      <span class="bar"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span></div>`;
    return `<div class="vitals">
      ${row("清醒", alert, alert, alert < 35)}
      ${row("SAN", Math.round(g.san), g.san, g.san < 30)}
      ${row("肚子", Math.round(g.body.sat), g.body.sat, g.body.sat < 25)}
      ${row("進度", pv ? Math.round(pv.covered * 100) + "%" : "—", pv ? pv.covered * 100 : 0, false)}
    </div>`;
  }

  /** 天氣預報：窗外的事，貼在房間那一塊的下緣 */
  renderForecast() {
    const box = this.host.querySelector("#forecast");
    if (!box) return;
    box.innerHTML = this.forecastHTML();
    const now = box.querySelector(".now");
    if (now) box.scrollLeft = now.offsetLeft;     // 從現在這個小時開始看
  }

  forecastHTML() {
    const g = this.g;
    const nowH = Math.floor(g.clock);
    const examHours = g.subjects.map(s => s.at + 24);
    return g.fate.forecast.map(f => {
      const isNow = f.hour === nowH;
      const isExam = examHours.includes(f.hour);
      const rain = f.rainShown >= 0.6 ? "大雨" : f.rainShown >= 0.3 ? "雨" : f.rainShown >= 0.1 ? "飄雨" : "";
      return `<div class="f${isNow ? " now" : ""}${isExam ? " exam" : ""}">
        <span class="h">${String(f.hour % 24).padStart(2, "0")}時</span>
        <span class="t">${f.tempShown.toFixed(0)}°</span>
        ${rain ? `<span class="r">${rain}</span>` : ""}
        ${isExam ? `<span class="x">考試</span>` : ""}
      </div>`;
    }).join("");
  }

  /** 已經做過的決定，一題一題寫在考卷上 */
  sheetHTML() {
    const g = this.g;
    const out = [];
    let qn = 0;
    g.log.forEach((line, i) => {
      const fresh = i >= this.newFrom ? " new" : "";      // 剛剛這一步新增的
      if (line.kind === "start") {
        out.push(`<div class="note-card${fresh}"><span class="tagline">今晚</span>${esc(line.text)}
          <span class="said">「進度」只是讀到哪裡。<span class="red">真正記住多少，要到考場才知道。</span></span></div>`);
        return;
      }
      if (line.ev) {
        // 時間已經寫在前面的標籤，內文開頭那個就不重複
        out.push(`<div class="note-card${line.kind === "good" ? " good" : ""}${fresh}">
          <span class="tagline">${E.clockLabel(line.t)}　突然</span>${esc(line.text.replace(/^\d\d:\d\d　/, ""))}</div>`);
        return;
      }
      if (line.pick) {
        qn++;
        out.push(`<div class="q${fresh}" data-i="${qn}">
          <span class="no">${cn(qn)}、<span class="ans">(${line.letter || "　"})</span></span>
          <span class="what">${esc(line.pick)}</span>
          ${line.text ? `<span class="said">${esc(line.text)}</span>` : ""}
        </div>`);
        return;
      }
      if (line.kind === "miracle") {
        out.push(`<div class="note-card miracle${fresh}"><span class="tagline">今晚的奇蹟</span>${esc(line.text.replace(/^✦ /, ""))}</div>`);
        return;
      }
      if (line.kind === "exam") {
        out.push(`<div class="exam-line${fresh}"><b>${esc(line.text)}</b></div>`);
        return;
      }
      // 其他敘述
      out.push(`<div class="q${fresh}">
        <span class="said ${line.kind === "bad" ? "bad" : line.kind === "good" ? "good" : ""}">${esc(line.text)}</span>
      </div>`);
    });
    return out.join("");
  }

  /** 現在這一題 */
  nowHTML(pv) {
    const g = this.g;
    const opts = E.options(g);
    const at = E.nextExamAt(g);
    const examing = at != null && g.clock >= at - 0.3;
    const ask = examing
      ? `${E.clockLabel(at)} 的考試到了。`
      : g.clock >= 30 ? "天亮了。你要做什麼？" : "你要做什麼？";
    const read = pv && !examing
      ? `已讀 ${Math.round(pv.minutes)} 分${pv.stuckMin > 0 ? `，卡住 ${Math.round(pv.stuckMin)} 分` : ""}` : "";
    const spans = choiceSpans(opts.map(o => o.id));

    return `<div class="ask-row"><p class="ask">${cn(g.picks.length + 1)}、${esc(ask)}</p>
        <span class="read">${read}</span></div>
      <div class="choices compact">${opts.map((o, i) => {
        const w = spans[i];
        const label = w < 3 && SHORT[o.id] ? SHORT[o.id]
          : o.id === "study_hard" && o.label.length > 8 ? "硬讀這一科"      // 科目名稱左邊那格就有
          : w < 3 && o.id === "sleep_alarm" ? "去睡" : o.label;
        const side = o.id === "study" && pv ? `讀到 ${pv.chapter}／${pv.chapters} 章`
          : w < 3 && o.id === "buy_drink" ? "49 元"
          : w < 3 && o.id === "sleep_alarm" ? o.label.replace("去睡，鬧鐘設", "到")
          : w < 3 && o.id === "water" ? "伸展" : SHORT_HINT[o.hint] || o.hint;
        return `<button class="choice w${w}" type="button" data-pick="${esc(o.id)}"
            aria-label="${esc(`${LETTERS[i] || ""}，${o.label}，${dur(o.minutes)}${side ? `，${side}` : ""}`)}">
          <span class="ltr">(${LETTERS[i] || "?"})</span>
          <span class="lb">${esc(label)}</span>
          <span class="mn"><b>${dur(o.minutes)}</b>${side ? ` ${esc(side)}` : ""}</span>
        </button>`;
      }).join("")}</div>`;
  }

  /* ---------- 操作 ---------- */
  pick(id) {
    // 選項釘在同一個位置，手指連點兩下會多選一題：剛換題的瞬間不收
    if (this.busy || performance.now() < (this.lockUntil ?? 0)) return;
    this.lockUntil = performance.now() + 350;
    const g = this.g;
    const opts = E.options(g);
    const idx = opts.findIndex(o => o.id === id);
    const opt = opts[idx];
    if (!opt) return;

    const before = g.log.length;
    const firedBefore = g.eventsFired.length;

    E.choose(g, id);

    // 把這次的選擇標進紀錄裡（engine 只記敘述，畫面要知道是第幾個選項）
    const said = g.log.slice(before).find(l => !l.ev && !l.pick);
    if (said) { said.pick = opt.label; said.letter = LETTERS[idx]; }
    this.newFrom = before;
    // 遇到今晚的奇蹟：房間亮一下
    if (g.log.slice(before).some(l => l.kind === "miracle")) {
      this.stage.classList.add("glow");
      setTimeout(() => this.stage.classList.remove("glow"), 3200);
    }

    // 事件的畫面特效
    for (const ev of g.eventsFired.slice(firedBefore)) {
      const fx = effectFor(ev.id ?? ev);
      if (fx.shake) this.room?.shake?.(fx.shake);
      if (fx.flash) { this.stage.classList.add("flash"); setTimeout(() => this.stage.classList.remove("flash"), 3400); }
      if (fx.blackout) g.flags.blackout = true;
    }

    if (id === "exam_go") return this.playExam(g);

    this.syncRoom(poseFor(id));
    this.scrollNext = true;
    this.render();
  }

  /** 進了考場就讓人看一下：換景、寫字、卷面上出現一張作答中的卡。 */
  playExam(g) {
    const done = g.results.at(-1);
    this.busy = true;
    this.room?.setScene?.("exam");
    this.room?.setPose?.("exam");
    const startAt = g.clock - (done?.minutes ?? 100) / 60;
    const clockEl = this.host.querySelector("#st-clock");
    if (clockEl) clockEl.textContent = E.clockLabel(startAt);
    const name = done?.name ?? "考試";
    const qs = done?.questions ?? 0;
    const late = done?.late ? `遲到 ${done.late} 分鐘進場。` : "";
    this.paper.innerHTML = `<div class="examing">
      <p class="sub">${esc(E.clockLabel(startAt))}　${esc(name)}</p>
      <h3>作答中</h3>
      <div class="exam-bar"><i></i></div>
      <p class="muted" id="ex-note">${esc(late)}題目有 ${qs} 題。</p>
    </div>`;
    const notes = [
      "第一題就卡住了。先跳過。",
      "隔壁的人翻頁翻得好快。",
      "想起昨天讀到一半的那一章。",
      done?.hungry ? "肚子在叫，整排人都聽到。" : "手有點抖，字寫得很醜。",
      "剩十五分鐘。",
    ];
    let k = 0;
    const tick = setInterval(() => {
      const el = this.paper.querySelector("#ex-note");
      if (el) el.textContent = notes[k % notes.length];
      k++;
    }, 620);
    setTimeout(() => {
      clearInterval(tick);
      this.busy = false;
      this.room?.setScene?.("home");
      this.scrollNext = true;
      this.render();
    }, 2800);
  }

  cycleMusic() {
    const next = { none: "instrumental", instrumental: "lyrics", lyrics: "none" }[this.g.music];
    E.setMusic(this.g, next);
    this.render();
  }

  /* ---------- 成績單 ---------- */
  renderReport() {
    const g = this.g, R = g.report;
    if (!R) return;
    document.body.classList.remove("playing");
    this.room?.setPose?.(g.flags.died ? "gone" : "stretch");

    const grades = R.subjects.length ? `<table class="grades">
      <tr><th>科目</th><th>題數</th><th>分數</th><th>等第</th></tr>
      ${R.subjects.map(s => `<tr>
        <td>${esc(s.name)}${s.extra ? "（臨時加考）" : ""}</td>
        <td class="n">${s.questions ?? "—"}</td>
        <td class="n">${s.score == null ? "延期" : s.score}</td>
        <td class="g">${s.letter ?? "—"}</td>
      </tr>`).join("")}
    </table>` : `<p class="sec muted">沒有任何一科有成績。</p>`;

    const mark = (d, k) => `<div class="q graded">
      <span class="no">${cn(d.i + 1)}、</span>
      <span class="body"><span class="what">${esc(d.at)}　${esc(d.label)}</span>
      <span class="said">當下 SAN ${d.san}</span></span>
      <span class="mark${d.luck ? " luck" : ""}" style="animation-delay:${k * 70}ms"
        >${d.luck ? "運氣" : (d.delta > 0 ? "+" : "") + d.delta}</span>
    </div>`;
    // 一個晚上二十幾題，全列出來要滑很久：先看影響最大的，其他收起來
    const TOP = 5;
    const top = R.decisions.length <= TOP + 2 ? R.decisions
      : R.decisions.slice().sort((a, b) => a.luck - b.luck || Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, TOP).sort((a, b) => a.i - b.i);
    const folded = top.length < R.decisions.length;

    const alt = `<div class="alt">${R.alternatives.map(a => `
      <div><div class="nm">${esc(a.name)}</div><div class="sc">${a.died ? "—" : a.avg}</div>
      <div class="nm">${a.died ? "猝死" : "GPA " + a.gpa.toFixed(2)}</div></div>`).join("")}</div>`;

    this.host.innerHTML = `<div class="report">
      <div class="report-head">
        <span class="stamp">${g.flags.died ? "結案" : R.postponed ? "延期" : "已批改"}</span>
        <h2>${esc(R.headline)}</h2>
      </div>

      <div class="gpa-row">
        <div class="gpa-big">${R.gpa == null ? "—" : R.gpa.toFixed(2)}</div>
        <div class="side">
          GPA（中山等第制）<br>
          平均 ${R.avg} 分 ·
          讀 ${R.hoursStudied} 小時 · 睡 ${R.hoursSlept} 小時
        </div>
      </div>
      ${grades}

      <div class="sec">
        <h3>付出回報比</h3>
        <p>每讀一小時，大概換到 <b class="hand">${R.effortReturn}</b> 分。
        ${R.effortReturn >= 8 ? "這一晚的時間花得很值。" : R.effortReturn >= 4 ? "普通，但沒有白讀。" : "讀的時間沒有變成分數——通常是因為讀的時候已經不清醒了。"}</p>
        <dl class="kv">
          <dt>咖啡</dt><dd>${R.coffees} 杯</dd>
          <dt>滑手機</dt><dd>${R.phoneUses} 次</dd>
          <dt>身體耗損</dt><dd>${R.strain}</dd>
          <dt>剩下的錢</dt><dd>${R.cash} 元${R.cash < 55 ? "（買不起早餐）" : ""}</dd>
        </dl>
      </div>

      <div class="sec">
        <h3>SAN 值走勢</h3>
        <p>最低 <b class="hand red">${R.sanLow}</b>、最高 <b class="hand">${R.sanHigh}</b>、結束時 <b class="hand">${R.sanEnd}</b>。
        ${R.sanLow < 25 ? "中間有一段你其實撐不住了。" : R.sanLow < 45 ? "有晃到，但沒有垮。" : "心情全程算穩。"}</p>
      </div>

      ${R.miracle ? `<div class="sec"><h3>今晚的奇蹟：${esc(R.miracle.label)}</h3>
        <p>${esc(R.miracle.note)}</p></div>` : ""}
      ${R.missedMiracle ? `<div class="sec"><h3>你錯過的奇蹟</h3>
        <p class="muted">今晚本來有一個：<b>${esc(R.missedMiracle.label)}</b>。
        條件是「${esc(R.missedMiracle.hint)}」，你沒碰到。</p></div>` : ""}

      <div class="sec">
        <h3>紅筆批改</h3>
        <p class="muted" style="font-size:.86rem">每一題右邊的數字，是「做了這件事」跟「不做這件事」之後，
        同一個命運各跑九次、往下走到底的平均分差。
        差距贏不過它自己的誤差就寫「運氣」——那一步你做什麼都差不多。</p>
        ${folded ? `<p class="muted" style="font-size:.86rem">影響最大的 ${top.length} 題：</p>` : ""}
        <div class="sheet flat">${top.map(mark).join("")}</div>
        ${folded ? `<details class="fold"><summary>看全部 ${R.decisions.length} 題</summary>
          <div class="sheet flat">${R.decisions.map((d, k) => mark(d, Math.min(k, 8))).join("")}</div></details>` : ""}
      </div>

      <div class="sec">
        <h3>別種過法（同一個命運）</h3>
        ${alt}
        <p class="muted" style="font-size:.84rem;margin-top:8px">你這一晚平均 ${R.avg} 分。</p>
      </div>

      <div class="btn-row">
        <button class="btn pri" id="again" type="button">再來一晚</button>
        <button class="btn" id="same" type="button">同樣的命運重來</button>
        <button class="btn red" id="home" type="button">回開頭</button>
      </div>
    </div>`;

    this.host.querySelector("#again").onclick = () => this.start(String(Date.now()));
    this.host.querySelector("#same").onclick = () => this.start(g.seed);
    this.host.querySelector("#home").onclick = () => this.onExit?.();
  }
}
