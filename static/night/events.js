// 事件卡：考前一晚會發生的那些事。
//
// 重點不是合理，是「欸怎麼會突然這樣」。
// 每張卡可以帶 then：發生之後會引出別的事（連鎖反應），這才是驚喜的來源。
//
// 欄位：
//   id       代號
//   text     發生時的敘述（一句話講完，不要解釋）
//   weight   抽中的權重
//   good     是好事嗎（只影響統計與顏色）
//   window   [最早, 最晚]，用 21 起算的小時
//   need     (g) => 條件，不符合就不抽
//   world    (g) => 改到考試本身的事（延期、加考、範圍）。睡著、沒看到也一樣算數，
//            這樣同一個種子每個人考的才是同一場，可以拿來比
//   apply    (g, ctx) => 對你這個人的效果，醒著遇到才有
//   then     [{ id, p, after }] 之後可能引出的事（after 是幾小時後）
//   tag      分類，給畫面配色與音效用

import { clamp, draw, chance, range, pick, shuffle } from "./rng.js?v=5";
import * as B from "./body.js?v=5";
import * as L from "./learn.js?v=5";

const san = (g, d) => { g.san = clamp(g.san + d); };
// 花時間一律透過引擎給的 ctx.time：它不會讓事件把你推過考試時間
const time = (g, h, c) => { g.lost = (g.lost ?? 0) + h; if (c?.time) c.time(h); else { g.clock += h; B.stayAwake(g.body, h, g.clock - h); } };
const know = (g, d) => { for (const s of g.subjects) s.ch.forEach(c => { c.known = clamp(c.known + d, 0, 1); }); };

// 教授改範圍只改原本排好的科目，臨時加考那科不算：每個人發現加考的時間不同，算進去就不公平
const planned = g => g.subjects.filter(s => !s.extra);

export const CARDS = [
  /* ---------- 家裡的人 ---------- */
  { id: "mom_call", tag: "family", weight: 10, window: [21, 25],
    text: "媽打電話來問你有沒有在讀書。講了四十分鐘，最後問你要不要吃蛤蜊。",
    apply: (g, c) => { time(g, 0.55, c); san(g, 6); },
    then: [{ id: "mom_fridge", p: 0.5, after: 0.5 }] },
  { id: "mom_fridge", tag: "family", weight: 0, window: [21, 30], good: true,
    text: "冰箱門上多了一張字條：「湯在電鍋，記得喝」。你不知道她什麼時候放的。",
    apply: (g, c) => { B.eat(g.body, { sat: 38, load: 0.8 }); san(g, 10); } },
  { id: "dad_tv", tag: "family", weight: 8, window: [21, 24.5],
    text: "客廳的政論節目音量開到 40，而且爸在跟電視吵架。",
    apply: (g, c) => { g.noiseUntil = g.clock + 1.5; san(g, -5); } },
  { id: "sister_karaoke", tag: "family", weight: 6, window: [21, 25],
    text: "妹妹在隔壁練合唱團的指定曲，同一段唱了十一次。",
    apply: (g, c) => { g.noiseUntil = g.clock + 1; san(g, -4); },
    then: [{ id: "sister_duet", p: 0.45, after: 0.6 }] },
  { id: "sister_duet", tag: "family", weight: 0, window: [21, 27], good: true,
    text: "你受不了跟著唱了一次，結果兩個人在走廊上合唱完整首。",
    apply: (g, c) => { time(g, 0.3, c); san(g, 16); } },

  /* ---------- 室友與鄰居 ---------- */
  { id: "cat_keyboard", tag: "chaos", weight: 10, window: [21, 32],
    text: "室友的貓跳上鍵盤，全選、刪除、存檔，一氣呵成。",
    apply: (g, c) => { const s = g.subjects[g.focusIdx % Math.max(1, g.subjects.length)]; if (s) { s.covered = Math.max(0, s.covered - 1.5); } san(g, -12); },
    then: [{ id: "cat_rewrite", p: 0.6, after: 0.8 }] },
  { id: "cat_rewrite", tag: "chaos", weight: 0, window: [21, 33], good: true,
    text: "你重寫了一次筆記，結果這次是真的記起來了。貓在旁邊看。",
    apply: (g, c) => { know(g, 0.1); san(g, 8); } },
  { id: "scooter_alarm", tag: "noise", weight: 9, window: [23, 31],
    text: "樓下的機車防盜器每四分鐘叫一次，而且車主顯然不在這一區。",
    apply: (g, c) => { g.noiseUntil = g.clock + 3; san(g, -8); } },
  { id: "neighbour_fight", tag: "noise", weight: 8, window: [22, 28],
    text: "隔壁在吵架，而且劇情比你的課本精彩。你聽完了整季。",
    apply: (g, c) => { time(g, 0.5, c); san(g, -3); },
    then: [{ id: "neighbour_makeup", p: 0.55, after: 1.2 }] },
  { id: "neighbour_makeup", tag: "noise", weight: 0, window: [22, 32], good: true,
    text: "隔壁和好了，而且開始放情歌。你莫名其妙鬆了一口氣。",
    apply: (g, c) => { san(g, 7); } },
  { id: "roommate_hotpot", tag: "food", weight: 13, window: [21, 27], good: true,
    text: "室友半夜煮火鍋，說一個人吃很奇怪，硬是分你一碗。",
    apply: (g, c) => { B.eat(g.body, { sat: 45, load: 1.3 }); san(g, 12); time(g, 0.4, c); } },
  { id: "roommate_cry", tag: "chaos", weight: 6, window: [23, 30],
    text: "室友坐在地上哭，說他也是明天考。你陪他坐了一下。",
    apply: (g, c) => { time(g, 0.5, c); san(g, -4); g.flags.helpedRoommate = true; },
    then: [{ id: "roommate_wake", p: 0.6, after: 2 }] },
  { id: "roommate_wake", tag: "chaos", weight: 0, window: [23, 33], good: true,
    text: "室友說：「明天我叫你。」他真的記得。",
    apply: (g, c) => { g.extraAlarm = true; san(g, 6); } },
  { id: "pigeon", tag: "chaos", weight: 5, window: [21, 32],
    text: "一隻鴿子從氣窗飛進來，在你的書桌上繞了兩圈，大便在第三章。",
    apply: (g, c) => { time(g, 0.4, c); san(g, -6); },
    then: [{ id: "pigeon_return", p: 0.25, after: 2.5 }] },
  { id: "pigeon_return", tag: "chaos", weight: 0, window: [21, 33],
    text: "鴿子回來了。這次帶朋友。",
    apply: (g, c) => { time(g, 0.5, c); san(g, -10); } },

  /* ---------- 科技 ---------- */
  { id: "wifi_dead", tag: "tech", weight: 9, window: [21, 31],
    text: "Wi-Fi 掛了。你拆了分享器、重設、查教學，四十分鐘後發現插頭鬆了。",
    apply: (g, c) => { time(g, 0.66, c); san(g, -10); } },
  { id: "windows_update", tag: "tech", weight: 8, window: [21, 32],
    text: "筆電自己開始更新，進度停在 32%，說「請勿關機」。",
    apply: (g, c) => { time(g, 0.5, c); san(g, -9); },
    then: [{ id: "windows_done", p: 0.7, after: 0.8 }] },
  { id: "windows_done", tag: "tech", weight: 0, window: [21, 33],
    text: "更新完了。桌布被換掉，而且它想教你用新功能。",
    apply: (g, c) => { time(g, 0.2, c); san(g, -4); } },
  { id: "ai_quota", tag: "tech", weight: 10, window: [22, 32],
    text: "AI 回你「額度已用完」。你看了一下時間，離重置還有四小時。",
    apply: (g, c) => { g.aiOut = true; san(g, -8); },
    then: [{ id: "ai_reset", p: 0.65, after: 2.5 }] },
  { id: "ai_reset", tag: "tech", weight: 0, window: [22, 33], good: true,
    text: "額度回來了。你問的第一個問題是「現在幾點」。",
    apply: (g, c) => { g.aiOut = false; san(g, 5); } },
  { id: "ai_wrong", tag: "tech", weight: 7, window: [21, 32],
    text: "AI 非常有自信地教了你一個解法。它是錯的，但你要到考場才會知道。",
    apply: (g, c) => { know(g, -0.06); san(g, 5); } },
  { id: "phone_1pct", tag: "tech", weight: 7, window: [25, 32],
    text: "手機剩 1%，而充電線在客廳，而客廳的燈的開關在你房間。",
    apply: (g, c) => { time(g, 0.25, c); san(g, -5); } },
  { id: "coffee_spill", tag: "chaos", weight: 6, window: [21, 32],
    text: "咖啡打翻在鍵盤上。你把筆電倒過來，像在拍打一個嬰兒。",
    apply: (g, c) => { time(g, 0.5, c); san(g, -16); g.body.caf = Math.max(0, g.body.caf - 40); },
    then: [{ id: "laptop_alive", p: 0.8, after: 0.7 }] },
  { id: "laptop_alive", tag: "chaos", weight: 0, window: [21, 33], good: true,
    text: "筆電活過來了。它只是 Enter 鍵現在有點黏。",
    apply: (g, c) => { san(g, 14); } },

  /* ---------- 學校 ---------- */
  { id: "prof_mail_less", tag: "school", weight: 11, window: [21.5, 31], good: true,
    text: "教授凌晨寄信：考試範圍縮小到第三章以後。",
    world: g => { for (const s of planned(g)) s.difficulty = Math.max(0, (s.difficulty ?? .5) - 0.18); },
    apply: g => san(g, 18) },
  { id: "prof_mail_more", tag: "school", weight: 6, window: [21.5, 31],
    text: "教授凌晨寄信：補充教材請一併準備。附件 47 頁。",
    world: g => { for (const s of planned(g)) { s.difficulty = Math.min(1, (s.difficulty ?? .5) + 0.15); s.chapters += 1; s.ch.push({ known: 0.05, fresh: 0 }); } },
    apply: g => san(g, -16) },
  { id: "wrong_chapter", tag: "school", weight: 7, window: [23, 31],
    text: "你發現範圍是第五到第九章。你讀的是第一到第四章。",
    apply: (g, c) => { const s = g.subjects[g.focusIdx % Math.max(1, g.subjects.length)]; if (s) s.ch.slice(0, Math.floor(s.chapters / 2)).forEach(c => { c.fresh *= 0.3; }); san(g, -20); },
    then: [{ id: "wrong_chapter_ok", p: 0.5, after: 1 }] },
  { id: "wrong_chapter_ok", tag: "school", weight: 0, window: [23, 33], good: true,
    text: "再看一次公告：是「第一到第四章」沒錯。剛剛那封是上學期的。",
    apply: (g, c) => { san(g, 22); } },
  { id: "group_rumour", tag: "school", weight: 9, window: [21, 32],
    text: "群組有人說「老師講過這題一定會考」。沒有人知道是誰說的。",
    apply: (g, c) => { san(g, -6); g.rumour = true; } },
  { id: "senior_notes", tag: "school", weight: 13, window: [21, 30], good: true,
    text: "學長丟來一份考古題，附註「我那年考一模一樣」。",
    apply: (g, c) => { g.notes = true; know(g, 0.07); san(g, 14); },
    then: [{ id: "senior_notes_old", p: 0.3, after: 1.5 }] },
  { id: "senior_notes_old", tag: "school", weight: 0, window: [21, 33],
    text: "你翻到最後一頁，日期是六年前，而且換過教授。",
    apply: (g, c) => { san(g, -10); } },
  { id: "exam_tomorrow", tag: "school", weight: 7, window: [21, 26], good: true,
    text: "有人在群組問「考試是明天嗎」。全班才發現是後天。",
    world: g => { if (!g.known.classOff) g.known.later = true; g.known.classOff = true; },
    apply: g => san(g, 35) },
  { id: "extra_exam", tag: "school", weight: 6, window: [21, 30],
    text: "系辦公告：明天多加一科。沒有人記得這件事什麼時候決定的。",
    world: g => { g.wantExtra = true; },
    apply: g => san(g, -18) },
  { id: "classmate_ask", tag: "school", weight: 10, good: true, window: [22, 31],
    text: "完全沒講過話的同學敲你：「可以教我嗎」。你教了，而且講得很好。",
    apply: (g, c) => { time(g, 0.5, c); know(g, 0.05); san(g, 10); } },

  /* ---------- 天災人禍 ---------- */
  { id: "quake", tag: "disaster", weight: 7, window: [21, 32],
    text: "整張桌子晃起來，吊燈在畫圓。你在想要不要躲，就結束了。",
    apply: (g, c) => { san(g, -10 - 10 * (c?.strength ?? .5)); B.addStrain(g.body, 5); },
    then: [{ id: "quake_books", p: 0.4, after: 0.02 }, { id: "quake_group", p: 0.5, after: 0.1 }] },
  { id: "quake_books", tag: "disaster", weight: 0, window: [21, 33],
    text: "書架上的原文書砸下來，正中腳背。那本你整學期沒翻過。",
    apply: (g, c) => { time(g, 0.3, c); B.addStrain(g.body, 12); san(g, -8); } },
  { id: "quake_group", tag: "disaster", weight: 0, window: [21, 33],
    text: "群組瞬間 200 則：「有感嗎」「幾級」「我在洗澡」。",
    apply: (g, c) => { time(g, 0.3, c); san(g, 4); } },
  { id: "blackout", tag: "disaster", weight: 7, window: [22, 31],
    text: "啪一聲，全暗。冰箱的聲音停了，你才發現它一直在響。",
    apply: (g, c) => { g.blackoutUntil = g.clock + 1; san(g, -10); },
    then: [{ id: "blackout_candle", p: 0.6, after: 0.3 }] },
  { id: "blackout_candle", tag: "disaster", weight: 0, window: [22, 33], good: true,
    text: "你點了蠟燭，用手機照明讀完了一章。這一章你記得特別清楚。",
    apply: (g, c) => { know(g, 0.08); san(g, 10); } },
  { id: "fire_drill", tag: "disaster", weight: 5, window: [24, 30],
    text: "凌晨三點，大樓消防演習。所有人穿睡衣站在中庭，管理員在點名。",
    apply: (g, c) => { time(g, 0.7, c); san(g, -12); B.addStrain(g.body, 6); },
    then: [{ id: "drill_friend", p: 0.55, after: 0.1 }] },
  { id: "drill_friend", tag: "disaster", weight: 0, window: [24, 33], good: true,
    text: "站你旁邊的人抱著同一本課本。你們在中庭對答案。",
    apply: (g, c) => { know(g, 0.06); san(g, 12); } },
  { id: "typhoon_off", tag: "weather", weight: 7, window: [21.5, 28.5], good: true,
    need: g => g.fate.weather.typhoon,
    text: "市長宣布停班停課。你盯著那則通知看了三十秒才尖叫。",
    world: g => { g.known.classOff = true; },
    apply: g => san(g, 40) },
  { id: "cold_hands", tag: "weather", weight: 6, window: [23, 31],
    need: g => g.fate.weather.cold,
    text: "手指凍到按不動筆。你把兩隻手夾在大腿中間，像在孵蛋。",
    apply: (g, c) => { B.addStrain(g.body, 8); san(g, -5); },
    then: [{ id: "hot_drink", p: 0.65, after: 0.4 }] },
  { id: "hot_drink", tag: "weather", weight: 0, window: [21, 33], good: true,
    text: "泡了一杯熱的。手回暖的那一刻，整個人重新開機。",
    apply: (g, c) => { B.addStrain(g.body, -18); san(g, 10); } },

  /* ---------- 自己的問題 ---------- */
  { id: "ex_message", tag: "self", weight: 8, window: [23, 30],
    text: "前任傳來「在幹嘛」。你盯著輸入框二十五分鐘，最後沒回。",
    apply: (g, c) => { time(g, 0.42, c); san(g, -14); },
    then: [{ id: "ex_message2", p: 0.35, after: 0.8 }] },
  { id: "ex_message2", tag: "self", weight: 0, window: [23, 33],
    text: "他收回了那則訊息。你更想知道他要說什麼了。",
    apply: (g, c) => { time(g, 0.3, c); san(g, -8); } },
  { id: "shorts_hole", tag: "self", weight: 10, window: [21, 32],
    text: "你點開一支「三分鐘搞懂」的影片，抬頭的時候已經在看鯨魚解剖。",
    apply: (g, c) => { time(g, 0.55 + 0.6 * (c?.strength ?? .5), c); san(g, 10); } },
  { id: "clean_desk", tag: "self", weight: 8, window: [21, 28],
    text: "你決定先整理桌子。兩小時後桌子很乾淨，課本在地上。",
    apply: (g, c) => { time(g, 0.85, c); san(g, 8); } },
  { id: "nostalgia", tag: "self", weight: 7, good: true, window: [24, 31],
    text: "你翻到國中的畢業紀念冊。有人在上面寫「以後一定會成功」。",
    apply: (g, c) => { time(g, 0.5, c); san(g, 3); } },
  { id: "chair_broke", tag: "self", weight: 5, window: [21, 32],
    text: "椅子的氣壓桿壞了，你一路沉到最低。現在你和桌面等高。",
    apply: (g, c) => { time(g, 0.2, c); san(g, -6); B.addStrain(g.body, 5); } },
  { id: "stomach", tag: "self", weight: 6, window: [22, 32],
    text: "剛剛那份宵夜開始在裡面抗議。你跟馬桶培養出革命情感。",
    need: g => g.body.sat > 55,
    apply: (g, c) => { time(g, 0.6, c); san(g, -10); g.body.sat = clamp(g.body.sat - 30); B.addStrain(g.body, 8); } },
  { id: "hands_shake", tag: "self", weight: 6, window: [23, 32],
    need: g => g.body.caf > 200,
    text: "手抖到字跡像心電圖。你試著用兩隻手握筆。",
    apply: (g, c) => { B.addStrain(g.body, 10); san(g, -6); } },
  { id: "dream_answer", tag: "self", weight: 9, window: [26, 32], good: true,
    need: g => (g.body.lastSlept ?? 0) > 1,
    text: "你夢到考卷，醒來發現夢裡那題真的被你想通了。",
    apply: (g, c) => { know(g, 0.09); san(g, 12); } },

  /* ---------- 外面的世界 ---------- */
  { id: "wrong_delivery", tag: "food", weight: 12, window: [21, 30], good: true,
    text: "外送員按錯門鈴，送來一份你沒點的鹹酥雞。他說不用退。",
    apply: (g, c) => { B.eat(g.body, { sat: 40, load: 1.4 }); san(g, 14); time(g, 0.25, c); } },
  { id: "receipt_win", tag: "luck", weight: 10, window: [21, 32], good: true,
    text: "翻抽屜翻到一張發票，對中兩百塊。",
    apply: (g, c) => { g.cash += 200; san(g, 10); } },
  { id: "store_closed", tag: "food", weight: 6, window: [24, 31],
    text: "你走到巷口，便利商店在盤點。關東煮的湯在那裡，但你不能碰。",
    apply: (g, c) => { time(g, 0.4, c); san(g, -7); } },
  { id: "breakfast_open", tag: "food", weight: 10, window: [29, 33], good: true,
    text: "四點半，早餐店剛開。老闆看你一眼，多給了一顆蛋。",
    apply: (g, c) => { B.eat(g.body, { sat: 45, load: 0.9 }); san(g, 16); time(g, 0.4, c); g.flags.breakfast = true; } },
  { id: "dog_choir", tag: "noise", weight: 5, window: [24, 31],
    text: "巷子裡一隻狗開始叫，然後是第二隻，第三隻。整條街在合唱。",
    apply: (g, c) => { g.noiseUntil = g.clock + 0.8; san(g, -4); } },
  { id: "construction", tag: "noise", weight: 5, window: [28, 32],
    text: "六點整，對面工地開工。他們今天打的是地基。",
    apply: (g, c) => { g.noiseUntil = g.clock + 2; san(g, -9); } },
  { id: "garbage_truck", tag: "noise", weight: 6, window: [21, 25],
    text: "垃圾車來了，而且你是家裡唯一醒著的人。",
    apply: (g, c) => { time(g, 0.35, c); san(g, -5); },
    then: [{ id: "garbage_neighbour", p: 0.45, after: 0.05 }] },
  { id: "garbage_neighbour", tag: "noise", weight: 0, window: [21, 27], good: true,
    text: "排隊的時候，鄰居阿姨塞給你兩顆橘子，說考試加油。",
    apply: (g, c) => { B.eat(g.body, { sat: 12, load: 0.2, water: 15 }); san(g, 14); } },
];

const INDEX = Object.fromEntries(CARDS.map(c => [c.id, c]));
export const byId = id => INDEX[id];

/**
 * 排今晚要發生哪些事。drama 越高越熱鬧。
 * 回傳 [{id, at, good, fromChain}]，照時間排好。
 */
export function schedule(r, { drama = 1, need = null } = {}) {
  const base = CARDS.filter(c => c.weight > 0);
  const want = Math.max(3, Math.min(9, Math.round(2.5 + drama * 2 + draw(r, "n") * 2.5)));
  const out = [];
  const used = new Set();

  const pool = shuffle(r, base, "pool");
  // 依權重挑：權重高的比較容易被挑到
  const total = pool.reduce((a, c) => a + c.weight, 0);
  let guard = 0;
  while (out.length < want && guard++ < 200) {
    let x = draw(r, "pickw") * total, chosen = pool[0];
    for (const c of pool) { x -= c.weight; if (x <= 0) { chosen = c; break; } }
    if (used.has(chosen.id)) continue;
    if (need && chosen.need && !need(chosen)) continue;
    used.add(chosen.id);
    const [lo, hi] = chosen.window ?? [21, 32];
    out.push({ id: chosen.id, at: range(r, lo, hi, "at"), good: !!chosen.good, tag: chosen.tag });
    // 連鎖
    for (const t of [].concat(chosen.then ?? [])) {
      if (used.has(t.id)) continue;
      if (!chance(r, t.p, "chain_" + t.id)) continue;
      const card = INDEX[t.id];
      const at = Math.min(33.5, out.at(-1).at + (t.after ?? 0.5));
      used.add(t.id);
      out.push({ id: t.id, at, good: !!card.good, tag: card.tag, fromChain: chosen.id });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 9);
}

export const TAGS = [...new Set(CARDS.map(c => c.tag))];
