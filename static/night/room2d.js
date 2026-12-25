// 沒有 WebGL（或 three.js 還在下載）時的房間：一張 SVG 剪影。
// 介面跟 Room3D 一樣，畫面那邊可以互換。

import { windowColor, lightPlan } from "./look.js?v=4";

const NS = "http://www.w3.org/2000/svg";
const el = (n, a = {}) => {
  const e = document.createElementNS(NS, n);
  for (const k in a) e.setAttribute(k, a[k]);
  return e;
};

export class Room2D {
  constructor() { this.clock = 21; this.weather = {}; this.pose = "study"; this.blackout = false; }

  mount(host) {
    const svg = el("svg", { viewBox: "0 0 320 180", preserveAspectRatio: "xMidYMid slice", class: "fallback" });
    svg.style.width = "100%"; svg.style.height = "100%"; svg.style.display = "block";

    this.bg = el("rect", { x: 0, y: 0, width: 320, height: 180, fill: "#0b111c" });
    this.win = el("rect", { x: 28, y: 22, width: 118, height: 82, fill: "#16223a" });
    const bars = el("g", { stroke: "#0b111c", "stroke-width": 3, opacity: .85 });
    for (let i = 1; i < 4; i++) bars.appendChild(el("line", { x1: 28 + i * 29.5, y1: 22, x2: 28 + i * 29.5, y2: 104 }));
    for (let j = 1; j < 3; j++) bars.appendChild(el("line", { x1: 28, y1: 22 + j * 27, x2: 146, y2: 22 + j * 27 }));
    this.rain = el("g", { stroke: "#9fb8d8", "stroke-width": 1.2, opacity: 0 });
    for (let i = 0; i < 16; i++)
      this.rain.appendChild(el("line", {
        x1: 32 + (i * 7.3) % 110, y1: 24 + (i * 23) % 70,
        x2: 29 + (i * 7.3) % 110, y2: 34 + (i * 23) % 70,
      }));

    this.room = el("g", { fill: "#1b2431" });
    this.room.appendChild(el("rect", { x: 0, y: 104, width: 320, height: 76, fill: "#141c28" }));
    this.room.appendChild(el("rect", { x: 150, y: 30, width: 54, height: 60, fill: "#1b2431" }));   // 書架
    this.room.appendChild(el("rect", { x: 40, y: 118, width: 200, height: 6, fill: "#263142" }));   // 桌面
    this.room.appendChild(el("rect", { x: 48, y: 124, width: 6, height: 40, fill: "#263142" }));
    this.room.appendChild(el("rect", { x: 226, y: 124, width: 6, height: 40, fill: "#263142" }));
    this.room.appendChild(el("rect", { x: 60, y: 110, width: 36, height: 8, fill: "#2d3a4d" }));    // 課本堆
    this.glow = el("circle", { cx: 78, cy: 100, r: 44, fill: "#ffcf7a", opacity: .18 });            // 檯燈光暈

    this.body = el("g");
    this.torso = el("rect", { x: 128, y: 86, width: 30, height: 36, rx: 12, fill: "#3b4a63" });
    this.head = el("circle", { cx: 143, cy: 78, r: 11, fill: "#53627b" });
    this.arm = el("rect", { x: 150, y: 100, width: 26, height: 7, rx: 3.5, fill: "#3b4a63" });
    this.body.appendChild(this.torso); this.body.appendChild(this.head); this.body.appendChild(this.arm);

    svg.append(this.bg, this.win, this.rain, bars, this.room, this.glow, this.body);
    host.appendChild(svg);
    this.svg = svg;
    this.ok = true;
    this.setTime(this.clock);
    this.setPose(this.pose);
    return true;
  }

  setTime(clock) {
    this.clock = clock;
    if (!this.ok) return;
    const k = windowColor(clock, this.weather);
    const p = lightPlan({ clock, blackout: this.blackout, weather: this.weather });
    this.win.setAttribute("fill", this.blackout ? k.sky : k.sky);
    this.bg.setAttribute("fill", this.blackout ? "#05080d" : mixDown(k.sky, 0.3));
    this.glow.setAttribute("opacity", p.lamp > 0 ? 0.2 : 0);
    this.room.setAttribute("opacity", 0.55 + Math.min(0.45, p.amb));
  }

  setWeather(w = {}) {
    this.weather = w;
    if (!this.ok) return;
    this.rain.setAttribute("opacity", w.typhoon ? 0.8 : Math.min(0.7, (w.rain || 0) * 0.8));
    this.setTime(this.clock);
  }

  setLights({ blackout = false } = {}) { this.blackout = blackout; this.setTime(this.clock); }

  /** 換景：平面版只把房間的東西換成一塊黑板 */
  setScene(name) {
    if (!this.ok || this.scene0 === name) return;
    this.scene0 = name;
    const atExam = name === "exam";
    this.room.setAttribute("opacity", atExam ? 0.25 : 1);
    if (!this.board) {
      this.board = el("rect", { x: 60, y: 30, width: 150, height: 58, fill: "#24402f" });
      this.svg.insertBefore(this.board, this.body);
    }
    this.board.setAttribute("opacity", atExam ? 1 : 0);
    this.glow.setAttribute("opacity", atExam ? 0 : 0.2);
  }

  setPose(pose) {
    this.pose = pose;
    if (!this.ok) return;
    const s = {
      study: [143, 78, 150, 100, 0],
      exam: [143, 78, 150, 100, 0],
      phone: [143, 82, 146, 96, -8],
      eat: [143, 80, 148, 98, 0],
      drink: [143, 76, 148, 92, 0],
      window: [96, 70, 92, 92, 0],
      stretch: [143, 70, 150, 84, 0],
      walk: [175, 76, 182, 98, 0],
      sleep: [250, 112, 232, 116, 90],
      collapse: [150, 108, 158, 114, 70],
      gone: [-99, -99, -99, -99, 0],
    }[pose] || [143, 78, 150, 100, 0];
    this.head.setAttribute("cx", s[0]); this.head.setAttribute("cy", s[1]);
    this.arm.setAttribute("x", s[2]); this.arm.setAttribute("y", s[3]);
    const tx = s[0] - 143;
    this.torso.setAttribute("x", 128 + tx);
    this.torso.setAttribute("y", pose === "sleep" || pose === "collapse" ? 108 : 86);
    this.torso.setAttribute("width", pose === "sleep" ? 44 : 30);
    this.torso.setAttribute("height", pose === "sleep" ? 18 : 36);
  }

  shake() { /* 平面版不搖，交給畫面的 CSS */ }
  look() {}
  resize() {}
  dispose() { this.svg?.remove(); this.ok = false; }
}

/** 這台裝置畫得動 3D 嗎？ */
export function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch (e) { return false; }
}

function mixDown(hex, t) {
  const v = [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * t));
  return "#" + v.map(x => x.toString(16).padStart(2, "0")).join("");
}
