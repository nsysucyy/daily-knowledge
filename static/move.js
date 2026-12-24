/* 換網域（2026-12-24）：dailyknowledge.onlte.com → exam.onlte.com
   做題紀錄和「真的要考」的今晚計畫都存在瀏覽器裡，跟著網域走，不搬就看起來像資料不見了。
   從舊網址進來時，把紀錄放在網址 # 後面帶過去（# 不會送到伺服器），新網址只在自己沒有時才寫入。
   舊網域退場時這個檔案要一起拿掉。 */
(function () {
  var OLD = "dailyknowledge.onlte.com";
  var NEW = "https://exam.onlte.com";
  var TAG = "#dkmove=";
  var KEYS = ["daily_knowledge_progress_v2", "night_real_v1"];
  try {
    if (location.hostname === OLD) {
      var d = {}, n = 0;
      KEYS.forEach(function (k) {
        var v = localStorage.getItem(k);
        if (v) { d[k] = v; n++; }
      });
      location.replace(NEW + location.pathname + location.search +
        (n ? TAG + encodeURIComponent(JSON.stringify({ d: d, h: location.hash })) : location.hash));
    } else if (location.hash.indexOf(TAG) === 0) {
      var p = {};
      try { p = JSON.parse(decodeURIComponent(location.hash.slice(TAG.length))); } catch (e) {}
      // 只收從舊網址轉過來的，不然任何人都能用網址塞東西進別人的瀏覽器
      if (document.referrer.indexOf("https://" + OLD + "/") === 0) {
        KEYS.forEach(function (k) {
          var v = p.d && p.d[k];
          if (typeof v !== "string" || localStorage.getItem(k)) return;
          try { JSON.parse(v); localStorage.setItem(k, v); } catch (e) {}
        });
      }
      history.replaceState(null, "",
        location.pathname + location.search +
        (typeof p.h === "string" && p.h.charAt(0) === "#" ? p.h : ""));
    }
  } catch (e) { /* 無痕模式之類的就算了 */ }
})();
