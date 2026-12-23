## v2（2026-12-20 改版）

- **每一篇都有自己的網址**：`/k/<id>`（例 `https://dailyknowledge.onlte.com/k/stat-2026-01`），頁面列出這篇的所有題目（可點題號跳到 `#q3`）、同系列的上一篇／下一篇、同分類的其他篇。
- **系列**：卡片加 `collection`（例 `"資料結構 模擬考"`）和 `order`（排序用的數字），系列頁在 `/c/<系列名稱>`。
- 首頁還是**每日一題**；`/library` 是題庫（搜尋、分類、做過／還沒做）。
- 登入後會回到原本那一頁。
- **格式放寬**（舊的檔案照樣能用）：
  - `content` 可以省略或空陣列 → 純題目（例如模擬考）。`summary`、`key_takeaways`、`read_time_min` 都可省略。
  - 選擇題：`options` + `answer_index`（+ `explanation`）。
  - 問答題／計算題：不給 `options`，改給 `answer`（文字，+ 可選 `explanation`），頁面上是「看答案」。
  - 文字裡 `` `x` `` 是行內程式碼；用 ```` ``` ```` 包起來的區塊會用等寬字（樹、表格、程式碼排版不會歪）。
  - `id` 只能用英數字、底線、點、連字號。
- **直接推題目（不用網頁上傳）**：
  - 在 NUC 上：`cd /home/math/dailyknowledge && sudo -u yyc python3 tools/push.py <pack> <檔案.json|->`，`--dry-run` 只檢查不存，`--delete <id> ...` 刪除。token 從 `.env` 讀，不會出現在指令裡。
  - HTTP：`POST /api/push`，`Authorization: Bearer <DK_PUSH_TOKEN>`，body `{"pack": "ds-ch5-9", "items": [...], "delete": [], "dry_run": false}`；同 id 會覆蓋（upsert），寫進 `data/<pack>.json`，回傳每篇的網址。`DK_PUSH_TOKEN` 只放在 `.env`（不進 git）；沒設就是關閉。

## PURPOSE

測試自架 FRP Server，請 Gemini 4 Neon (Thinking Level High) 寫個簡易伺服器

## PROMPT

1. 寫一個每天認識新知識的網頁，開在port3000，認識完就會有題目，這個資料庫具備可填充性，把這個檔案規格化，讓genimi不用完整了解程式邏輯就可以生成，並提供一個prompt讓我隨時可以沒有上下文的限制就能生出填充檔。

2. 能不能串接我的Oauth2這樣可以記得回答過啥然後我想新增可以線上上傳.json題庫然後一次可以多傳一點題

## HOW TO START
在 `daily-knowledge/` 目錄下執行：
   python3 server.py

## DESCRIPTION
```
0. 專案目錄結構

daily-knowledge/
├──.env                # OAuth 2.0 端點、Client ID 與 Scopes 對應 SSO 設定
├──.gitignore          # 防止機密與資料庫被推上 GitHub
├── server.py          # Port 3000 伺服器，自動掃描並驗證 data/*.json
├── index.html         # 單檔前端（每日閱讀、課後測驗、進度紀錄）
└── data/              # 知識資料庫（可無限放入 .json 填充檔）
    └── sample.json    # 初始範例檔

1. 後端伺服器：server.py
v0.0.1
支援同時讀取多個 .json 檔（無論單篇物件或陣列皆可相容），並內建格式檢查；就算某個填充檔格式寫壞了，也只會跳過並回報錯誤檔名，不會導致整個網站崩潰。
v0.0.2新增功能：
OAuth2 + PKCE 登入／登出／Session 管理（/auth/login、/auth/callback、/auth/logout、/api/me）。
SQLite 資料庫（state/app.db）記錄每個帳號答過哪些卡片、每一題選了哪個選項、得分與作答次數（/api/progress）。
線上批次上傳 API（POST /api/upload），單次請求支援上限 20 MB，可一次傳多個 .json 檔或直接貼上含數十篇題目的大型 JSON，自動逐篇驗證格式並以原子寫入存進 data/。
2. 前端介面：index.html
v0.0.1
包含今日自動排程（優先對應當天日期，沒有指定日期則依當天日期穩定挑選一篇未讀知識）、閱讀與測驗分離流程（按「我讀完了」才解鎖題目）、即時判分與詳解、以及瀏覽器本地進度紀錄。
v0.0.2
新版介面新增：
右上角 OAuth2 登入／登出：登入後作答紀錄自動同步到伺服器；未登入仍可試用（暫存於瀏覽器）。
記得回答過什麼：完成過的知識卡會顯示「查看上次作答紀錄」按鈕，點開後直接標出你上次每題選了哪個選項、對錯與詳解，也可隨時重測。
線上批次匯入題庫：點右上角「上傳題庫」，支援一次拖曳／選取多個 .json 檔案，或直接把 Gemini 生出來的整大包 JSON 貼進文字框立即驗證並存檔。
3. 資料庫檔案規格（Schema Specification）
為了讓任何 AI 在完全沒看過前後端程式碼的情況下就能零失誤產出填充檔，規格採用統一的「JSON 陣列」結構（就算只有 1 篇也放進陣列中）：欄位名稱型別必填說明與限制idstring是全域唯一識別碼，建議格式：領域英文簡稱-YYYYMMDD-編號（如 psy-20261210-01）datestring | null否指定推播日期 "YYYY-MM-DD"；填 null 則由系統依每日自動輪播categorystring是分類標籤（如 "認知心理學"、"演化生物學"、"電腦科學"）titlestring是知識主題標題read_time_minnumber否預估閱讀分鐘數（整數，通常 2–5）summarystring是一句話核心摘要contentstring[]是內文段落陣列（每個元素為一段純文字，禁止使用 Markdown 語法或手動 \n 換行）key_takeawaysstring[]否2–4 條精華重點quizobject[]是2–3 題測驗題陣列，每題包含以下 4 個欄位：quiz[].questionstring是題目敘述（必須可由內文邏輯推導）quiz[].optionsstring[]是4 個選項純文字（不可自帶 A.、B. 等前綴）quiz[].answer_indexinteger是正確選項的索引值（0 代表第 1 個選項，範圍 0–3）quiz[].explanationstring是詳解，清楚說明正確原因與干擾項盲點
4. 零上下文專用生成 Prompt
v0.0.1
隨時開一個全新的 Gemini 對話，直接複製以下整段貼上，只需修改最底部的【本次生成任務】即可產出可直接存檔進 data/ 的合法 JSON 檔
v0.0.2
一次生成大量題庫的用法:
先前給你的零上下文 Prompt 不用改結構，只要把最底部的任務改成批量需求即可：
一次生多篇：把 生成篇數 改成 15 篇 或 20 篇（受限於單次輸出長度，建議每批 10–15 篇品質最穩、不容易被截斷）。
每篇多幾題：在任務中加註 每篇 quiz 固定生成 4–5 題，前端與後端都已經原生支援任意題數。
最快匯入流程：請 Gemini 生成完後，直接按程式碼區塊右上角複製 → 到網頁點「上傳題庫」→ 貼進「方式 B」的文字框按匯入，連本機存檔步驟都省掉；如果手邊累積了好幾個 .json 檔，也能一次全選拖進「方式 A」整批吃進去。
```
## /////COPY BELOW/////

你現在是一個「每日知識資料庫生成器」。你不需要了解任何系統程式碼，只需嚴格依照下方 JSON 規格，生成高品質的繁體中文知識卡片與隨堂測驗。

輸出規則（必須嚴格遵守）
1. 只輸出**單一合法的 JSON 程式碼區塊**（最外層必須是陣列 `[ ... ]`），禁止輸出任何開場白、結語、說明文字或 JSON 註解。
2. 所有文字請使用台灣繁體中文，語氣精準、具啟發性，避免空泛形容詞與教科書式八股文。
3. 字串中不可包含未跳脫的雙引號，也不要使用 Markdown 語法（如 `**粗體**`、`# 標題`）。

資料結構規格（陣列中每個物件皆須完整包含以下欄位）
- `id` (string): 全域唯一 ID，格式為 `英文分類縮寫-亂數或流水號`（例如 `"bio-8472-01"`），同一批次不可重複。
- `date` (string | null): 若任務未指定日期則填 `null`；若指定起始日期，則依序填入 `"YYYY-MM-DD"`。
- `category` (string): 2–6 字的知識分類標籤。
- `title` (string): 具體、有記憶點的知識標題。
- `read_time_min` (integer): 預估閱讀分鐘數（2 至 5 之間）。
- `summary` (string): 一句話核心結論（50 字以內）。
- `content` (string[]): 3 至 5 個段落組成的陣列。每個元素是一段完整內文（約 80–150 字），涵蓋核心原理、反直覺機制或實務案例。
- `key_takeaways` (string[]): 3 條簡潔的重點整理。
- `quiz` (object[]): 2 至 3 題高品質選擇題。題目必須能從 `content` 推導出來，且強調概念理解而非死背冷門數字：
  - `question` (string): 題幹。
  - `options` (string[]): 嚴格 4 個選項的純文字陣列，**嚴禁**加上 `A.`、`B.`、`1.` 等選項前綴。
  - `answer_index` (integer): 正確答案在 `options` 中的索引（`0`、`1`、`2` 或 `3`），請分散正確答案的位置，不要全部都是同一個數字。
  - `explanation` (string): 解析（說明為何該選項正確，並簡述常見誤區）。

### 結構參考範例
```json
[
  {
    "id": "econ-1042-01",
    "date": null,
    "category": "行為經濟學",
    "title": "沉沒成本謬誤：為什麼我們很難放棄已經賠錢的決定？",
    "read_time_min": 3,
    "summary": "人類對損失的厭惡遠大於對等額獲利的喜悅，常導致我們為了挽回過去投入而持續做出非理性決策。",
    "content": [
      "第一段內容...",
      "第二段內容...",
      "第三段內容..."
    ],
    "key_takeaways": [
      "重點一",
      "重點二",
      "重點三"
    ],
    "quiz": [
      {
        "question": "問題敘述？",
        "options": ["選項零", "選項一", "選項二", "選項三"],
        "answer_index": 2,
        "explanation": "解析內容..."
      }
    ]
  }
]
一次生多篇：15 篇。
每篇多幾題：5 題。


## 管理後台（/admin）

只有 SSO 管理員（role = admin，或列在 `ADMIN_USERS` 的帳號）看得到。手機可用。

- **系列**：改名、整個系列改分類、↑↓ 排順序、移出系列、解散系列、把未分系列的文章勾選起來建新系列。
- **文章**：搜尋、編輯標題／分類／系列／內文／重點、逐題編輯（選擇題圈正確答案、問答題、詳解、排序），或切到 JSON 模式；可以改 id、搬到別的檔案、刪除。
- **檔案**：每個 `data/*.json` 的篇數與題數，下載、改名、刪除。
- **匯入**：原本的上傳頁。
- **備份**：每次修改（含 push API、匯入）前自動備份到 `state/backups/`（保留最近 120 份），可以一鍵還原。

API（都要管理員 session，POST 只收同站 `application/json`）：
`GET /api/admin/state`、`GET /api/admin/item?id=`、`GET /api/admin/download?pack=`、
`POST /api/admin/save|delete|collection|pack|restore`。
