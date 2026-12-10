## PURPOSE

測試自架 FRP Server，請 Genimi 4 Neon (Thinking Level High) 寫個簡易伺服器

## PROMPT

寫一個每天認識新知識的網頁，開在port3000，認識完就會有題目，這個資料庫具備可填充性，把這個檔案規格化，讓genimi不用完整了解程式邏輯就可以生成，並提供一個prompt讓我隨時可以沒有上下文的限制就能生出填充檔。

## RESPONSE

## HOW TO START
在 `daily-knowledge/` 目錄下執行：
   python3 server.py

## DESCRIPTION

0. 專案目錄結構
daily-knowledge/
├── server.py          # Port 3000 伺服器，自動掃描並驗證 data/*.json
├── index.html         # 單檔前端（每日閱讀、課後測驗、進度紀錄）
└── data/              # 知識資料庫（可無限放入 .json 填充檔）
    └── sample.json    # 初始範例檔
1. 後端伺服器：server.py
支援同時讀取多個 .json 檔（無論單篇物件或陣列皆可相容），並內建格式檢查；就算某個填充檔格式寫壞了，也只會跳過並回報錯誤檔名，不會導致整個網站崩潰。
2. 前端介面：index.html
包含今日自動排程（優先對應當天日期，沒有指定日期則依當天日期穩定挑選一篇未讀知識）、閱讀與測驗分離流程（按「我讀完了」才解鎖題目）、即時判分與詳解、以及瀏覽器本地進度紀錄。
3. 資料庫檔案規格（Schema Specification）
為了讓任何 AI 在完全沒看過前後端程式碼的情況下就能零失誤產出填充檔，規格採用統一的「JSON 陣列」結構（就算只有 1 篇也放進陣列中）：欄位名稱型別必填說明與限制idstring是全域唯一識別碼，建議格式：領域英文簡稱-YYYYMMDD-編號（如 psy-20261210-01）datestring | null否指定推播日期 "YYYY-MM-DD"；填 null 則由系統依每日自動輪播categorystring是分類標籤（如 "認知心理學"、"演化生物學"、"電腦科學"）titlestring是知識主題標題read_time_minnumber否預估閱讀分鐘數（整數，通常 2–5）summarystring是一句話核心摘要contentstring[]是內文段落陣列（每個元素為一段純文字，禁止使用 Markdown 語法或手動 \n 換行）key_takeawaysstring[]否2–4 條精華重點quizobject[]是2–3 題測驗題陣列，每題包含以下 4 個欄位：quiz[].questionstring是題目敘述（必須可由內文邏輯推導）quiz[].optionsstring[]是4 個選項純文字（不可自帶 A.、B. 等前綴）quiz[].answer_indexinteger是正確選項的索引值（0 代表第 1 個選項，範圍 0–3）quiz[].explanationstring是詳解，清楚說明正確原因與干擾項盲點
4. 零上下文專用生成 Prompt
隨時開一個全新的 Gemini 對話，直接複製以下整段貼上，只需修改最底部的【本次生成任務】即可產出可直接存檔進 data/ 的合法 JSON 檔：

/////COPY BELOW/////

你現在是一個「每日知識資料庫生成器」。你不需要了解任何系統程式碼，只需嚴格依照下方 JSON 規格，生成高品質的繁體中文知識卡片與隨堂測驗。

### 輸出規則（必須嚴格遵守）
1. 只輸出**單一合法的 JSON 程式碼區塊**（最外層必須是陣列 `[ ... ]`），禁止輸出任何開場白、結語、說明文字或 JSON 註解。
2. 所有文字請使用台灣繁體中文，語氣精準、具啟發性，避免空泛形容詞與教科書式八股文。
3. 字串中不可包含未跳脫的雙引號，也不要使用 Markdown 語法（如 `**粗體**`、`# 標題`）。

### 資料結構規格（陣列中每個物件皆須完整包含以下欄位）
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