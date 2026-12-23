// 真實世界的機率，和換算成「一個晚上」的做法。
//
// 照真實機率，考前一晚幾乎什麼都不會發生（猝死一年百萬分之一、颱風假一年三天）。
// 所以統一用一條公式換算，越稀有的事還是越稀有，但一個晚上遇得到：
//
//     一晚機率 = SHRINK × 真實一晚機率^(1/ROOT)
//
// 玩家做的事再乘上風險倍數（操勞、降溫、沒喝水…）。
// 頁面上「機率怎麼來的」直接讀這份資料，數字只有這裡一份。

export const ROOT = 4;       // 開四次方根
export const SHRINK = 0.6;   // 再打六折
// 劇情模式要的是「欸怎麼會突然這樣」，所以稀有事件再乘一個戲劇倍率。
// 「真的要考」模式用 1（照真實機率）。頁面上兩個數字都會寫出來。
export const DRAMA = 3.5;

/** 每一筆：rate 事件發生率；per 單位；註明算法與來源。 */
export const REAL = {
  feltQuake: {
    label: "在家裡感覺得到的地震",
    rate: 150 / 3 / 365,
    per: "一天（自己所在的城市）",
    note: "氣象署：顯著有感地震（規模 4 以上）一年約 150 個，全台有感一年約 500 次。這裡估計其中約三分之一在自己所在地感覺得到（除以 3 是估計）。",
    estimate: true,
    src: { title: "中央氣象署地震統計（新聞報導）", url: "https://news.pts.org.tw/article/822623" },
  },
  bigQuake: {
    label: "規模 6 以上地震",
    rate: 4 / 365,
    per: "一天（全台）",
    note: "氣象署 10 年平均：規模 6–7 每年約 4.5 個。",
    src: { title: "中央氣象署地震統計（新聞報導）", url: "https://udn.com/news/story/7266/9234254" },
  },
  housefire: {
    label: "住宅火災（單一住戶）",
    rate: 3479 / 9_000_000 / 365,
    per: "一天（一戶）",
    note: "112 年全國住宅火災 3,479 件，除以全國約 900 萬戶。",
    src: { title: "內政部消防署 住宅防火對策執行計畫", url: "https://www.fdma.gov.tw/" },
  },
  blackout: {
    label: "停電",
    rate: 0.209 / 365,
    per: "一天（一戶）",
    note: "台電 2024 年 SAIFI＝每戶每年停電 0.209 次（SAIDI 15.8 分鐘）。",
    src: { title: "台電 2024 提升供電穩定性報告", url: "https://service.taipower.com.tw/csr/report/20O/2024_%E6%8F%90%E5%8D%87%E4%BE%9B%E9%9B%BB%E7%A9%A9%E5%AE%9A%E6%80%A7.pdf" },
  },
  suddenDeath: {
    label: "年輕人猝死",
    rate: 2.2 / 100_000 / 365,
    per: "一天（12–35 歲一個人）",
    note: "丹麥全國研究：1–35 歲每 10 萬人年 2.2 例。系統性回顧多數落在 1–2 例。",
    src: { title: "Incidence of sudden cardiac death in the young: a systematic review", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7542928/" },
  },
  heatstroke: {
    label: "熱傷害就醫",
    rate: 3000 / 23_000_000 / 365,
    per: "一天（一個人）",
    note: "2024 年全年熱傷害就診首度破 3,000 人次，除以約 2,300 萬人。即時監測未涵蓋所有院所。",
    src: { title: "衛福部 熱傷害就診人次統計", url: "https://www.mohw.gov.tw/cp-16-79003-1.html" },
  },
  typhoonDay: {
    label: "停班停課（颱風假）",
    rate: 3 / 365,
    per: "一天（高雄）",
    note: "2015–2025 高雄累計約 31 天停班停課，約每年 3 天（網友統計，非官方）。",
    src: { title: "高雄市天然災害停止上班上課一覽表", url: "https://data.gov.tw/dataset/127872" },
  },
  receiptWin: {
    label: "發票中 200 元",
    rate: 0.003,
    per: "一張發票",
    note: "六獎末 3 碼相同、固定 3 組，約千分之三；加開獎組時更高。",
    src: { title: "財政部統一發票中獎號碼", url: "https://www.cna.com.tw/news/firstnews/201709070259.aspx" },
  },
  coldSnap: {
    label: "寒流（低溫特報）",
    rate: 12 / 365,
    per: "一天（冬天的南部）",
    note: "估計：南部一個冬天約 10–15 天明顯降溫；日夜溫差 10 度以上在西部常見。",
    estimate: true,
    src: { title: "中央氣象署 低溫特報說明（新聞報導）", url: "https://www.cna.com.tw/news/ahel/202502090068.aspx" },
  },
  ohcaCold: {
    label: "寒流時的心肺停止",
    rate: 181 / 6 / 23_000_000,
    per: "一天（一個人，寒流期間）",
    note: "消防署：2025/12/31–2026/1/5 六天內全台 181 件非創傷性 OHCA（含各年齡，未必與天氣直接相關）。",
    src: { title: "全台急凍 123 人心肺驟停送醫", url: "https://udn.com/news/story/7266/9244296" },
  },
  extraExam: {
    label: "臨時加考一科",
    rate: 0.02,
    per: "一個考試週的一天",
    note: "估計：沒有統計，抓一個學期遇到一兩次。",
    estimate: true,
    src: { title: "（估計值，無官方統計）", url: "https://www.nsysu.edu.tw/" },
  },
  aiQuota: {
    label: "AI 額度用完",
    rate: 0.25,
    per: "一個晚上密集問 AI",
    note: "估計：各家 AI 都有看不到的額度，熬夜密集問常常撞到。",
    estimate: true,
    src: { title: "（估計值）", url: "https://www.nsysu.edu.tw/" },
  },
};

/** 把真實機率換算成一個晚上的機率。 */
export function nightly(key) {
  const e = REAL[key];
  if (!e) throw new Error("沒有這筆機率：" + key);
  const p = Math.min(0.999, e.rate);
  return Math.min(0.95, SHRINK * Math.pow(p, 1 / ROOT));
}

/** 乘上行為風險倍數（和劇情的戲劇倍率）之後的機率。 */
export function pGame(key, multiplier = 1, drama = DRAMA) {
  return Math.min(0.95, nightly(key) * Math.max(0, multiplier) * Math.max(0, drama));
}

/** 頁面「機率怎麼來的」用的清單。 */
export const SOURCES = Object.entries(REAL).map(([key, e]) => ({
  key, label: e.label, per: e.per, note: e.note, src: e.src,
  estimate: !!e.estimate,
  real: e.rate, game: nightly(key), story: Math.min(0.95, nightly(key) * DRAMA),
}));

/** 中山大學的考試規則（真的要考模式會用到）。 */
export const EXAM_RULES = {
  lateLimitMin: 30,
  note: "多數學校規定遲到 30 分鐘後不得入場、開始 40 分鐘內不得離場；各校不同，以自己學校公告為準。",
  src: { title: "大學試場規則（例）", url: "https://exam.aca.ntu.edu.tw/fcc/doc/rules.pdf" },
};

/** 停班停課公布時間（天然災害停止上班及上課作業辦法）。 */
export const TYPHOON_RULE = {
  eveningFrom: 19, eveningTo: 22, dawnBy: 4.5,
  note: "前一日晚間 19:00–22:00 發布；若當日凌晨風雨才達標準，須在上午 4:30 前發布。",
  src: { title: "天然災害停止上班及上課作業辦法", url: "https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=s0110022" },
};

/** 咖啡因建議上限。 */
export const CAFFEINE_RULE = {
  dailyMax: 300,
  note: "衛福部引用歐盟評估：每日 300 毫克以下對健康不致造成影響。能量飲料一天不超過一瓶。",
  src: { title: "衛福部 咖啡因攝取建議", url: "https://www.mohw.gov.tw/cp-16-21749-1.html" },
};
