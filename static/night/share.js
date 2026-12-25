// 成績單怎麼給別人看：同命運連結、跟朋友比、存成一張圖。
// 分數只寫在連結裡（# 後面，不會送到伺服器），我們不存任何人的成績。

const SEED = /^[\w.-]{1,40}$/;

/** 新的一晚。短一點，放進連結才好看 */
export const newSeed = () => Date.now().toString(36) + Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, "0");

/* ---------- 同一個命運的連結 ---------- */

/** vs＝GPA×100-平均-讀書×10-睡覺×10。沒有分數（停課、沒撐到天亮）就只帶命運 */
export function storyLink(origin, seed, R) {
  const vs = R?.gpa == null ? "" : "&vs=" + [R.gpa * 100, R.avg, R.hoursStudied * 10, R.hoursSlept * 10].map(Math.round).join("-");
  return `${origin}/#/story?seed=${encodeURIComponent(seed)}${vs}`;
}

/** 讀連結。網址誰都能改，不合規矩的一律當作沒有 */
export function parseStory(hash) {
  const q = new URLSearchParams(String(hash).split("?")[1] || "");
  const seed = SEED.test(q.get("seed") || "") ? q.get("seed") : undefined;
  const m = /^(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})$/.exec(q.get("vs") || "");
  let vs = null;
  if (seed && m) {
    const [gpa, avg, studied, slept] = m.slice(1).map(Number);
    if (gpa <= 430 && avg <= 100 && studied <= 450 && slept <= 450)
      vs = { gpa: gpa / 100, avg, studied: studied / 10, slept: slept / 10 };
  }
  return { seed, vs };
}

/** 傳給朋友的那句話。不提奇蹟是哪一種，不然就破梗了 */
export function dareText(R) {
  if (R.postponed) return "我這一晚的考試延期了。同一個晚上，換你過過看：";
  const me = R.gpa != null ? `我這一晚 GPA ${R.gpa.toFixed(2)}，平均 ${R.avg} 分。`
    : R.died ? "我這一晚沒撐到天亮。" : "我這一晚沒走進考場。";
  return me + "同一個晚上、同樣的突發狀況，換你考考看：";
}

/** 跟朋友比：看平均分（四捨五入後一樣就算平手） */
export function versus(R, vs) {
  if (R.gpa == null) return { result: "none", text: R.died ? "你沒撐到天亮，這次比不了。" : "你這邊沒有分數，這次比不了。" };
  const d = R.avg - vs.avg;
  if (d === 0) return { result: "tie", text: "平手。過法不一樣，分數一樣。" };
  return d > 0 ? { result: "win", text: `你贏了 ${d} 分。` } : { result: "lose", text: `你輸了 ${-d} 分。` };
}

/** SAN 走勢：做每個決定當下的值，最後補上結束那一刻 */
export function sanSeries(R, endClock) {
  return [...R.decisions.map(d => ({ t: d.t, san: d.san })), { t: endClock, san: R.sanEnd }];
}

/* ---------- 成績單圖片 ---------- */

const C = {
  night0: "#0d1420", night1: "#1c2636", pane: "#22304a", lamp: "#ffcf7a", paper: "#f6f3e9",
  pencil: "#2f3338", soft: "#6b6e73", rule: "#cfc7b4", red: "#d8362a", gold: "#8a5d0c",
};
const HAND = '"Iansui", "Noto Sans TC", sans-serif';
const BODY = '-apple-system, BlinkMacSystemFont, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const W = 1080, M = 72;

const clock = t => {
  const m = Math.round((((t % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * 畫一張成績單。高度跟著內容走。
 * @param {object} R 成績單（engine 的 report）
 * @param {{endClock:number}} o
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function drawReport(R, { endClock }) {
  // 畫布不會等字型：先載好，不然第一次會用到系統字型
  await document.fonts?.load?.(`80px "Iansui"`, "一個晚上奇蹟").catch(() => {});

  const cv = document.createElement("canvas");
  let c = cv.getContext("2d");
  const text = (s, x, y, { size = 32, font = BODY, color = C.pencil, align = "left", weight = 400, max = Infinity } = {}) => {
    s = String(s);
    c.font = `${weight} ${size}px ${font}`;
    while (size > 18 && c.measureText(s).width > max) { size -= 1; c.font = `${weight} ${size}px ${font}`; }
    c.fillStyle = color; c.textAlign = align; c.textBaseline = "alphabetic";
    c.fillText(s, x, y);
    return c.measureText(s).width;
  };
  const line = (y, color = C.rule, h = 2) => { c.fillStyle = color; c.fillRect(M, y, W - M * 2, h); };

  const paint = () => {
    /* 夜裡的大樓：只有一格還亮著，就是你 */
    const H0 = 330;
    const g = c.createLinearGradient(0, 0, 0, H0);
    g.addColorStop(0, C.night0); g.addColorStop(1, C.night1);
    c.fillStyle = g; c.fillRect(0, 0, W, H0);
    const lit = [3, 2];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
      const x = 700 + i * 54, y = 46 + j * 54, on = i === lit[0] && j === lit[1];
      if (on) {
        const r = c.createRadialGradient(x + 17, y + 19, 4, x + 17, y + 19, 120);
        r.addColorStop(0, "rgba(255,207,122,.55)"); r.addColorStop(1, "rgba(255,207,122,0)");
        c.fillStyle = r; c.fillRect(x - 110, y - 110, 260, 260);
      }
      c.fillStyle = on ? C.lamp : C.pane; c.globalAlpha = on ? 1 : .62;
      c.fillRect(x, y, 34, 38); c.globalAlpha = 1;
    }
    text("一個晚上", M, 148, { size: 92, font: HAND, color: "#f4efe2" });
    text("一個奇蹟", M, 254, { size: 92, font: HAND, color: C.lamp });

    /* 考卷 */
    c.fillStyle = C.paper; c.fillRect(0, H0, W, cv.height - H0);
    let y = H0 + 62;
    c.save();
    c.translate(M + 4, y + 8); c.rotate(-0.05);
    const stamp = R.died ? "結案" : R.postponed ? "延期" : "已批改";
    c.font = `400 34px ${HAND}`;
    const sw = c.measureText(stamp).width + 40;
    c.strokeStyle = C.red; c.lineWidth = 4; c.strokeRect(0, -32, sw, 50);
    text(stamp, 20, 5, { size: 34, font: HAND, color: C.red });
    c.restore();
    y += 100;
    text(R.headline, M, y, { size: 54, weight: 600, max: W - M * 2 });
    y += 44; line(y, C.pencil, 4);

    /* GPA */
    y += 196;
    const gw = text(R.gpa == null ? "—" : R.gpa.toFixed(2), M, y, { size: 208, font: HAND, color: C.red });
    const sx = M + Math.max(gw, 300) + 52, sm = W - M - sx;
    text(R.gpa == null ? "沒有 GPA" : `GPA　平均 ${R.avg} 分`, sx, y - 104, { size: 38, max: sm });
    text(`讀 ${R.hoursStudied} 小時，睡 ${R.hoursSlept} 小時`, sx, y - 50, { size: 34, color: C.soft, max: sm });
    text(`咖啡 ${R.coffees} 杯，滑手機 ${R.phoneUses} 次`, sx, y - 2, { size: 34, color: C.soft, max: sm });
    y += 48; line(y);

    /* 各科 */
    for (const s of R.subjects) {
      y += 62;
      text(s.name + (s.extra ? "（臨時加考）" : ""), M, y, { size: 38, max: 620 });
      text(s.score == null ? "延期" : s.score, W - M - 120, y, { size: 46, font: HAND, align: "right" });
      text(s.letter ?? "—", W - M - 4, y, { size: 48, font: HAND, color: C.red, align: "right" });
      y += 24; line(y);
    }

    /* SAN 走勢：一條線，只標最低點和結尾 */
    y += 66;
    text("SAN 值走勢", M, y, { size: 32, color: C.soft });
    const pts = sanSeries(R, endClock), t0 = pts[0].t, t1 = Math.max(t0 + .5, pts.at(-1).t);
    const top = y + 50, h = 170, right = W - M - 74;
    const X = t => M + 8 + (t - t0) / (t1 - t0) * (right - M - 8), Y = v => top + h - v / 100 * h;
    c.fillStyle = C.rule; c.fillRect(M, top + h, right - M, 2);
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(X(p.t), Y(p.san)) : c.moveTo(X(p.t), Y(p.san))));
    c.strokeStyle = C.pencil; c.lineWidth = 5; c.lineJoin = c.lineCap = "round"; c.stroke();
    const dot = (p, color) => {
      c.beginPath(); c.arc(X(p.t), Y(p.san), 14, 0, 7); c.fillStyle = C.paper; c.fill();
      c.beginPath(); c.arc(X(p.t), Y(p.san), 10, 0, 7); c.fillStyle = color; c.fill();
    };
    const end = pts.at(-1), low = pts.reduce((a, b) => (b.san < a.san ? b : a));
    dot(end, C.pencil); text(end.san, X(end.t) + 26, Y(end.san) + 13, { size: 38, font: HAND });
    if (low.san < end.san && X(end.t) - X(low.t) > 90) {
      dot(low, C.red);
      const lx = Math.min(right - 90, Math.max(M + 60, X(low.t)));
      text(`最低 ${low.san}`, lx, Y(low.san) - 30, { size: 28, align: "center" });
    }
    y = top + h + 42;
    text(clock(t0), M, y, { size: 26, color: C.soft });
    text(clock(t1), right, y, { size: 26, color: C.soft, align: "right" });

    /* 最值得和最後悔的一步 */
    const real = R.decisions.filter(d => !d.luck);
    const best = real.filter(d => d.delta > 0).sort((a, b) => b.delta - a.delta)[0];
    const worst = real.filter(d => d.delta < 0).sort((a, b) => a.delta - b.delta)[0];
    if (best || worst) { y += 34; line(y); }
    for (const [k, d] of [["最值得的一步", best], ["最後悔的一步", worst]]) {
      if (!d) continue;
      y += 58;
      text(k, M, y, { size: 32, color: C.soft });
      text(`${d.at}　${d.label}`, M + 230, y, { size: 36, max: 480 });
      text(`${d.delta > 0 ? "+" : ""}${d.delta} 分`, W - M - 4, y, { size: 44, font: HAND, color: C.red, align: "right" });
    }
    y += 30; line(y);
    y += 58;
    text(R.miracle ? "✦ 遇到了今晚的奇蹟" : "今晚的奇蹟沒有遇到", M, y, { size: 36, color: R.miracle ? C.gold : C.soft });

    /* 頁尾 */
    y += 40; line(y, C.pencil, 4);
    y += 62;
    text("同一個晚上，換你考考看", M, y, { size: 34 });
    text("exam.onlte.com", W - M, y, { size: 34, align: "right", weight: 600 });
    return y + 52;
  };

  // 先畫一次量高度，再用剛好的高度畫一次
  cv.width = W; cv.height = 2400;
  const h = Math.ceil(paint());
  cv.height = h; c = cv.getContext("2d");
  paint();
  return cv;
}
