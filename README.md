# 一個晚上一個奇蹟

明天要考試，現在是晚上九點。你要讀書、睡覺、泡咖啡，還是看窗外？

**[exam.onlte.com](https://exam.onlte.com)**：免費，不用登入，手機和電腦都能玩。

<p>
  <img src="docs/img/game.webp" width="32%" alt="遊戲畫面：上面是 3D 房間和天氣預報，下面是一張考卷，每個決定是一題選擇題">
  <img src="docs/img/report.webp" width="32%" alt="考完的成績單，用紅筆寫著 GPA 和各科分數">
  <img src="docs/img/daily.webp" width="32%" alt="每日一題：一篇短文，讀完有測驗">
</p>

## 裡面有什麼

| | 網址 | 做什麼 |
|---|---|---|
| **玩劇情** | `/` | 從前一晚九點一路決定到考完。會餓、會睏、會睡過頭，也會遇到地震和颱風假，最後拿到一張紅筆批改的成績單 |
| **真的要考** | `/` | 明天真的有考試時用：真實時鐘、題庫練習、幾點該睡、現在喝咖啡會晚多久睡著 |
| **每日一題** | `/daily` | 一篇短文加幾題測驗，每天一篇 |
| **題庫** | `/library` | 所有文章，可以搜尋、看分類、看哪些還沒做 |

- 每個晚上都藏著一個奇蹟，開場會給一句線索。
- 同一個種子就是同一晚：天氣、難度、考幾科都一樣，可以把連結傳給朋友比誰考得好。
- 倒楣事的機率從真實統計換算，遊戲裡的「這裡面的機率是怎麼來的」列出每個數字和來源，查不到統計的會標「估計」。
- 「真的要考」給的是一般作息建議，不是醫療建議。

## 自己跑一份

只需要 Python 3，不用安裝套件，也不用建置前端：

```bash
git clone https://github.com/nsysucyy/daily-knowledge
cd daily-knowledge
python3 server.py
```

打開 <http://localhost:3000>。遊戲、每日一題和題庫都能直接用，作答紀錄存在瀏覽器裡。

預設會聽所有網路介面，同一個網路的人都連得到。只想自己用的話，改跑 `HOST=127.0.0.1 python3 server.py`。

## 加題目

把 JSON 檔放進 `data/`，重新整理頁面就會出現。格式寫錯的那一篇會被跳過，不影響其他篇。

最小的一篇：

```json
[
  {
    "id": "econ-1042-01",
    "category": "行為經濟學",
    "title": "沉沒成本謬誤",
    "content": ["第一段。", "第二段。"],
    "quiz": [
      {
        "question": "哪一個是沉沒成本？",
        "options": ["已經買的電影票", "明天的晚餐", "下個月的薪水", "還沒付的房租"],
        "answer_index": 0,
        "explanation": "已經付出、拿不回來的才是。"
      }
    ]
  }
]
```

| 欄位 | 必填 | 說明 |
|---|---|---|
| `id` | ✔ | 不能重複。英數字、底線、點、連字號，最多 96 字 |
| `category`、`title` | ✔ | 分類、標題 |
| `content` | | 內文，一段一個字串。`content` 和 `quiz` 至少要有一個 |
| `quiz` | | 題目，題數不限 |
| `summary`、`key_takeaways` | | 一句話摘要、重點清單 |
| `read_time_min` | | 預估幾分鐘讀完 |
| `date` | | `"YYYY-MM-DD"`，指定哪一天當每日一題 |
| `collection`、`order` | | 系列名稱、在系列裡的順序 |

題目有兩種：

- **選擇題**：`options`（至少 2 個）和 `answer_index`（從 0 開始數）。
- **問答題**：不寫 `options`，改寫 `answer`，頁面上會是「看答案」。

兩種都可以加 `explanation`。文字裡可以用 `**粗體**`、`# 小標題`、`- 條列`、`` `程式碼` `` 和三個反引號包起來的程式碼區塊。

**想請 AI 出題**：[`docs/card-prompt.md`](docs/card-prompt.md) 有一份可以整段複製的 prompt，AI 不用看過這個專案也寫得出正確的格式。

## 開啟登入和管理後台（可以不做）

登入後作答紀錄會跟著帳號走，管理員可以在 `/admin` 直接改題庫。需要一個支援 OAuth 2.0 授權碼流程（PKCE）的登入服務。

1. 複製設定檔：`cp template.env .env`
2. 填好每一個 `OIDC_` 欄位。**留空不會套用預設值**，會變成空字串。`OIDC_SCOPES` 通常是 `openid profile email`。
3. `PUBLIC_BASE_URL` 填對外網址，結尾不要斜線。
4. 在登入服務登記回呼網址：`<PUBLIC_BASE_URL>/auth/callback`
5. 重新啟動。

| 設定 | 說明 |
|---|---|
| `HOST`、`PORT` | 預設 `0.0.0.0`、`3000` |
| `OIDC_*` | 登入服務的 ID、密鑰、三個網址和 scope |
| `PUBLIC_BASE_URL` | 對外網址 |
| `SSO_ME_URL` | 使用管理功能時，用來重新確認管理員身分的網址（帶登入 cookie 去問，回 `authenticated`、`username`、`role`）；問不到就不給用 |
| `ADMIN_USERS` | 管理員的 email 或帳號，用逗號隔開。登入服務回傳 `role: "admin"` 的人也是管理員 |
| `DK_PUSH_TOKEN` | 用程式推題目的密碼，沒設就關閉這個功能 |

`.env` 和 `state/`（作答紀錄、備份）都不會進 git。

**管理後台**可以編輯文章和題目、整理系列、上傳 JSON。每次改動前會自動備份到 `state/backups/`，留最近 120 份，可以一鍵還原。

**用程式推題目**：設好 `DK_PUSH_TOKEN` 後，在同一台機器上：

```bash
PORT=3000 python3 tools/push.py my-pack cards.json --dry-run   # 只檢查，不存
PORT=3000 python3 tools/push.py my-pack cards.json             # 存進 data/my-pack.json，同 id 會覆蓋
PORT=3000 python3 tools/push.py my-pack --delete econ-1042-01  # 刪除
```

印出來的文章網址以 `PUBLIC_BASE_URL` 為準，沒設會顯示 exam.onlte.com。

## 程式怎麼分

```
server.py          伺服器：頁面、登入、題庫 API、管理後台 API（只用標準函式庫）
night.html         遊戲的頁面
static/night/      遊戲本體，純 ES module
  engine.js          規則，不碰畫面
  body.js            清醒度、咖啡因、睡眠債
  fate.js            一個種子決定這一晚的天氣、科目、難度
  events.js          隨機事件
  real.js            「真的要考」模式
index.html         每日一題、題庫、管理後台
data/              題庫
docs/              設計文件、出題 prompt
tests/  tools/     測試、平衡模擬、版面檢查
```

為什麼這樣設計、改規則要注意什麼，寫在 [`docs/one-night-design.md`](docs/one-night-design.md)（**會暴雷**，奇蹟的答案都在裡面）。

## 測試

```bash
node --test tests/*.test.mjs     # 遊戲規則，約 30 秒
python3 tests/test_denied.py     # 伺服器的權限紀錄
node tools/balance.mjs           # 用幾種玩法各跑兩千晚，看平均分數合不合理
node tools/layout_check.js http://127.0.0.1:3000   # 版面有沒有疊字、切字（需要 Playwright，先開伺服器）
```

改了 `static/night/` 任何一個檔，裡面全部的 `?v=` 要一起加一，不然瀏覽器會拿到舊檔；測試會檢查。

## 授權

第三方素材照各自的授權：[three.js](https://github.com/mrdoob/three.js)（MIT）、[芫荽 Iansui](https://github.com/ButTaiwan/iansui) 字型（SIL OFL 1.1，這裡只放用到的字）。細節在 [`static/vendor/README.md`](static/vendor/README.md)。

其他都是 MIT，全文在 [`LICENSE`](LICENSE)。
