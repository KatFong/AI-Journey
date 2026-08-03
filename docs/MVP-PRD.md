# RWA App — MVP 需求文檔 (PRD)

> Codename：RWA
> 版本：v0.4
> 日期：2026-08-03
> 狀態：W1–W6 已實作。實作紀錄見 §14。

---

## 1. 產品一句話

> 用講嘅記低想法，App 幫你自動整理、分拆，並且好似 git 咁 **merge 返入原本嘅想法卡**，而唔係開一堆新 note。

## 2. 問題與定位

一般筆記 app 嘅問題：同一個想法喺唔同時間諗到，會變成 5 條各自獨立嘅 note，冇人串連。RWA 嘅核心假設係：

- 想法係**有生命週期**嘅 — 佢會被後續嘅諗法 update、修正、延伸。
- 所以資料結構應該係 **Idea Card（主幹） + Update Card（commit）**，唔係 flat note list。
- 輸入成本要接近零 → **語音優先**，講一段話可以自動拆成多個獨立想法。

目標用戶：香港中英夾雜、鍾意 brain dump 嘅 solo builder / PM / 創作者（第一位用戶＝你）。

## 3. 核心概念（Git 類比）

| App 概念 | Git 類比 | 說明 |
|---|---|---|
| **Idea Card**（想法卡） | branch / file | 一個持續存在嘅想法主體，有 title + body |
| **Update Card**（子卡） | commit | 對某張 Idea Card 嘅一次補充／修正，掛喺卡面下方，只顯示 title |
| **Capture**（一次輸入） | working directory | 一次錄音或一次打字 session 嘅原始內容 |
| **Fragment**（想法片段） | staged change | 由一個 Capture 拆出嚟嘅單一想法 |
| **Push** | commit + merge | 分析所有 Fragment，決定「merge 入邊張卡」定「開新卡」 |
| **Merge Review** | PR review | Push 之後畀用戶確認／改 target 嘅畫面 |

> 重要決策：**Push 唔會自動靜靜地寫入。** MVP 一定要有 Merge Review 步驟，否則 AI 判斷錯一次，用戶就永遠唔再信呢個 app。

## 4. MVP 範圍

### 4.1 In scope（MVP 必做）

1. 三個 tab：首頁（按日）／日曆／想法（全部卡片）
2. 首頁：週曆橫條 + 當日 Idea Card 列表，卡下顯示 Update Card（只 title）
3. 點 Update Card → popup 詳情，可編輯／刪除／detach（搬去第二張卡）
4. 點 Idea Card 卡面 → 全屏編輯 Idea Card
5. 右下角 `＋` → Capture 頁
6. Capture 頁：大 mic 按鈕，**即時粵語轉錄**（邊講邊出字）；✕ 取消 / ✓ 確認
7. 錄音完成 → AI 分析、整理、**拆成多個 Fragment**（每個一行，可編輯／排序／刪除）
8. Capture 頁可切換鍵盤模式：一行一個想法，Enter = 下一行
9. 右上角 `Push` → 分析 Fragment vs 現有 Idea Card → **抽卡式 Merge Review（逐張 Confirm / Cancel）** → 寫入
10. 卡片內錄音可回放（卡右上 🎤 + 時長）
11. 本地優先儲存 + 單一帳戶雲端同步（單人使用，唔做分享）
12. 全文搜尋（Idea + Update，喺「想法」tab）

### 4.2 Out of scope（MVP 唔做，v1.1+）

- 多人協作／分享／權限
- **影相 / 圖片輸入**（Capture 頁 📷 掣）— 圖上有位，但 MVP 唔實作
- 情緒分析（卡左上色點 MVP 用固定色，唔由 AI 判斷）
- Tag、資料夾、手寫
- Web 版（MVP 只做 iOS）
- 卡片之間嘅關聯圖 / graph view
- Undo history UI（後台會存 version，但唔畀 UI 睇）
- 離線 AI（Push 需要網絡）
- Android（架構上留門，但唔測試）

## 5. 畫面規格

> 已按參考圖對齊。設計語言：淺灰底（#F2F2F2 系）＋ 白色圓角卡（radius ≈ 20）＋ 黑色實心主操作掣 ＋ 極簡無邊框。中文用系統字，英文內文用系統 serif／sans 混排（跟圖），標題 semibold。

### 5.0 全域框架

底部三個 tab（固定顯示，Capture 頁除外）：

| Tab | 圖示 | 內容 | MVP |
|---|---|---|---|
| 首頁 | 屋 | **Threads 式 Feed** — 每次入嚟都有唔同卡片，新鮮 ＋ 溫故知新 | ✅ |
| 想法 | 燈泡 | 全部 Idea Card 清單（`last_activity_at` 排序）＋ 搜尋 | ✅ |
| 我 | 人像 | **日記式** — 週曆／日曆，按日睇返自己寫過乜 ＋ 統計 | ✅ |

> **v0.3 定案**：首頁唔再係按日。按日嘅日記視圖搬去「我 / Profile」。理由（用戶原話）：首頁想似 Threads，每次入去都有唔同嘅卡可以睇，**溫故知新**。

### 5.1 首頁 — Feed（Threads 式）

```
┌─────────────────────────────┐
│  首頁                     ◯ │
├─────────────────────────────┤
│ ┌─────────────────────────┐ │
│ │                🎤0:10 12:41│  ← 錄音 chip（可播）＋ 相對時間
│ │ Unforeseen Discomfort…  │ │  ← Idea title（semibold）
│ │ A peculiar sense of…    │ │  ← 卡面 body 摘要 2–3 行
│ │ ┌─────────────────────┐ │ │
│ │ │ ◷ 3 次改動           │ │ │  ← Change log 預覽（只 title）
│ │ │ · 加返 tag 其實冇用   │ │ │
│ │ │ · Push 要有 review    │ │ │
│ │ └─────────────────────┘ │ │
│ └─────────────────────────┘ │
│ ┌─────────────────────────┐ │
│ │ ⟳ 3 個月前寫低      3月12日│  ← 「溫故知新」標籤（重新浮上嚟嘅舊卡）
│ │ 關於房貸的奇特想法        │ │
│ └─────────────────────────┘ │
│                        ( ＋)│  ← 黑色 FAB
├─────────────────────────────┤
│    🏠      💡      👤        │
└─────────────────────────────┘
```

**Feed 排序演算法（MVP 版，純本地、無 ML）**

每張卡計一個 `feed_score`，然後 desc 排：

```
score = freshness + resurface + jitter

freshness  = 3.0 / (1 + days_since_last_activity)      # 啱啱有 update 嘅排前
resurface  = 1.2  若 days_since_last_seen > 14 且 days_since_last_activity > 14
           = 0.6  若 days_since_last_seen > 7
           = 0    其他
jitter     = seeded_random(idea_id, session_seed) * 0.5   # 令每次入嚟次序唔同
```

- `session_seed` 每次 app 由背景返前景／冷啟動就換一次 → **每次入去都唔同**，但同一次 session 內捲動唔會跳來跳去
- `ideas.last_seen_at`：卡片喺 feed 出現超過 1 秒就更新 → 已經睇過嘅卡短期唔會再彈返出嚟
- 重新浮上嚟嘅舊卡，頂部加標籤：`⟳ 3 個月前寫低`（呢個標籤就係「溫故知新」嘅產品表達）
- 下拉刷新 = 重新抽一次 seed，換一批卡

其他規則：
- **卡左上唔要圓點**（v0.3 移除）
- 卡右上：**相對時間**（規則見下）；如果來源係錄音，時間左邊多一粒 🎤 + 時長 chip，點擊直接播放
- 相對時間格式（`last_activity_at`，本地時區）：

  | 情況 | 顯示 |
  |---|---|
  | 今日 | `12:41`（24 小時制） |
  | 昨日 | `昨天` |
  | 2–6 日內 | `上星期一`（星期幾） |
  | 今年 | `3月12日` |
  | 往年 | `2025年3月12日` |
- **Change log 區**：顯示最近 2 條改動 title ＋「N 次改動」，點擊展開 / 入卡片詳情
- 卡片左滑 = archive
- 空狀態：「撳 ＋ 講低你第一個諗法」

### 5.1b 我 / Profile（日記式）

- 頂部：週曆橫條（日 一 二 三 四 五 六，今日底線標示，可左右掃切週）＋ 可展開為月曆
- 有記錄嘅日子日期下方有小點
- 下方：**該日**有活動（新建或有改動）嘅卡片列表，`last_activity_at` desc
- 統計區（dogfood 用）：本週 Push 次數、卡片總數、Merge Review override 率
- 靠 `idea_day_activity` 表查詢（PRD §7）

### 5.2 Update Card Popup（Bottom Sheet）

- 顯示：title、full body、來源（錄音 / 打字）、時間、原始錄音片段（可播）
- 操作：編輯 title/body、**Move to another idea**（搜尋卡片）、**Promote to Idea**（獨立成一張新卡）、刪除
- 儲存即時生效，無 draft state

### 5.3 Idea Card 詳情（全屏）

- 可編輯 title + body
- 下方係 Update timeline（順序 desc），可以將某條 Update **「Fold in」** = 由 AI 幫手把 update 內容寫返入 body，然後 update 標記為 folded（仍保留紀錄）
- Fold in 係手動觸發，唔自動做

### 5.4 Capture 頁（`＋` 進入）＝ 紀錄區

全屏，冇 tab bar。頂部固定 prompt heading：「今天過得怎麼樣？」（可按時段變文案）。

> **紀錄區（v0.3 新增）**：heading 下面嗰個列表就係**紀錄區** —— 所有未 Push 嘅想法都住喺度，**跨 session 保留**。關咗 app 再入返嚟，未處理嘅想法仲喺度等你。
>
> 有三個來源會入紀錄區：
> 1. 新錄音拆出嚟嘅 fragment
> 2. 打字輸入嘅每一行
> 3. **Merge Review 撳咗 Cancel 嘅，同埋一次 Push 超出 7 個嘅剩餘部分**（見 §5.5）
>
> 語音同打字入嚟嘅唔分區，混在同一個列表。FAB 上面顯示紀錄區數量 badge，等你知有嘢未清。

**狀態 A — 待機**
```
┌─────────────────────────────┐
│  今天過得怎麼樣？             │
│  ┌───────────────────────┐  │
│  │ though 1              │  │  ← 已輸入嘅 fragment
│  │ though 2              │  │
│  └───────────────────────┘  │
│                             │
│                             │
│   ⌨️        ( ⬤🎤 )      📷  │  ← 左：切鍵盤  中：錄音  右：影相
└─────────────────────────────┘
```
- 中間大黑掣 = 開始錄音
- 左 ⌨️ = 切去打字模式（狀態 C）
- 右 📷 = 影相（**MVP 唔實作**，見 §4.2；圖示先擺定位或直接隱藏 — 見 §13 Q7）

**狀態 B — 錄音中**
```
┌─────────────────────────────┐
│  今天過得怎麼樣？             │
│  though 1                   │
│  though 2                   │
│                             │
│  ┌───────────────────────┐  │
│  │ A peculiar sense of   │  │  ← 即時轉錄浮動卡（灰底、淡色字）
│  │ aversion washed over… │  │     只顯示最近 2–3 行，自動捲動
│  └───────────────────────┘  │
│            0:10             │  ← 計時
│   ( ✕ )   ( ⬤🎤 )   ( ✓ )   │
└─────────────────────────────┘
```
- ✕ = 取消，丟棄呢段錄音（要二次確認）
- 中間掣 = 停止錄音
- ✓ = 停止並確認 → 進入分析 → 拆出嘅 fragment 追加落上方列表
- 最長單次 10 分鐘；即時字幕只求 feedback，準確度以 final transcript 為準
- 分析中：對應嘅列表項顯示 skeleton shimmer，唔阻住用戶繼續錄下一段

**狀態 C — 打字**
```
┌─────────────────────────────┐
│  今天過得怎麼樣？             │
│  though 1                   │
│  though 2                   │
│  though 3|              ⠿   │  ← 游標所在行，右邊拖拉手柄
│                             │
│  ┌─── iOS 鍵盤 ───────────┐  │
└─────────────────────────────┘
```
- 一行 = 一個想法。`Enter` → 新增下一行；空行按 `Backspace` → 合併返上一行
- 右邊 ⠿ 可長按拖拉重新排序
- 左滑一行 = 刪除
- 打字入嘅唔經 AI 拆分（用戶已自己分好），但 Push 時仍會生成 title

**Push 掣位置**
參考圖入面 Capture 頁見唔到 `Push`。按你原本描述「右上角有一個 Push button」，規格定為：**列表有 ≥1 個 fragment 時，右上角出現 `Push`**（待機／打字狀態顯示；錄音中隱藏，避免同 ✓ 撞）。左上角同時有 `✕` 離開（保留 draft）。

**原始逐字稿**
每個由語音來嘅 fragment，長按 → 「睇原文」，展示未整理嘅 transcript。保證用戶信得過 AI 冇漏嘢／冇作嘢。

### 5.5 Merge Review — 「抽卡」動畫（撳 Push 之後）

> **設計原則**：Push 係整個 app 唯一嘅儀式感時刻。用抽卡（gacha）嘅節奏一張張彈出，令「AI 幫我整理咗啲乜」變成期待，而唔係一份要 review 嘅清單。**每一張都要用戶親自 Confirm 或 Cancel — 冇「全部接受」嘅一鍵路徑**（除非張數過多，見下方溢出規則）。

**流程**

```
撳 Push
  → 全屏接管（背景模糊 + 壓暗，冇 tab bar）
  → 「分析緊 3 個想法…」載入動畫（卡疊背面朝上，輕微浮動）
  → 逐張翻開 ──► 用戶 Confirm / Cancel ──► 下一張
  → 全部處理完 → 結算畫面 → 卡片飛返首頁對應位置
```

**單張卡畫面**

```
┌─────────────────────────────┐
│              ● ● ○      1/3 │  ← 進度：已處理實心、當前放大、未開空心
│                             │
│      ┌───────────────┐      │
│      │ 併入現有想法    │      │  ← 動作標籤（顏色區分，見下）
│      │ ───────────── │      │
│      │ Push 要有      │      │  ← Fragment title
│      │ review 步驟    │      │
│      │               │      │
│      │ 「唔可以靜靜   │      │  ← Fragment body（可捲動）
│      │  地寫入…」     │      │
│      │ ───────────── │      │
│      │ ↓ 併入         │      │
│      │ 《用語音記想法  │      │  ← 目標卡（點擊 = 改目標）
│      │   嘅 app》     │      │
│      │ 信心 高 ●●●    │      │
│      │ 「兩者都係講    │      │  ← AI rationale，一句話
│      │  Push 嘅設計」  │      │
│      └───────────────┘      │
│                             │
│    ( ✕ Cancel )  ( ✓ 確認 )  │
│         ↕ 點卡片改目標        │
└─────────────────────────────┘
```

**動作標籤配色**

| action | 標籤 | 色 | 效果 |
|---|---|---|---|
| `merge_into_idea` | 併入現有想法 | 紫 | **直接改寫目標卡嘅 body**，同時寫一條 change log |
| `create_idea` | 開新想法卡 | 綠 | 新開一張 Idea Card |
| 低信心 (<0.6) | 開新想法卡 ⚠️ | 綠 + 警告細字「唔太肯定，所以開新卡」 | 同上 |

**`merge_into_idea` 嘅寫入細節（v0.3 定案：直接改寫卡面）**

用戶決定：溶合就係**直接改寫 Idea 卡面內容**，唔係淨係掛一張子卡 —— 因為每次 Push 都已經有 Merge Review 把關。

所以一次 merge 會做三件事（同一個 transaction）：

1. `idea_revisions` 存低改寫前嘅 body（可回溯，MVP 無 UI）
2. LLM 將 fragment 融入原 body，寫返 `ideas.body`
3. `updates` 加一條 **change log** 記錄：`title` = fragment title，`body` = 呢次改動嘅內容

> **change log ≠ 內容本體。** 卡面 body 先係最新嘅完整想法；change log 係「呢張卡點樣演變過」嘅歷史，喺 feed 卡下方同卡片詳情顯示。呢個就係 git 類比入面 commit 嘅角色。

Merge Review 嘅卡要**同時顯示改寫前後嘅 body diff 摘要**，否則用戶冇得判斷該唔該接受。

**互動**

- **✓ 確認** — 接受建議 → 卡向上飛走 + 成功 haptic（`notificationSuccess`）→ 下一張
- **✕ Cancel** — **唔係丟棄**，係「唔接受呢個安排」→ **該 fragment 原封不動放返紀錄區**（§5.4），下次 Push 再處理。卡向下滑走 + 輕 haptic，頂部出 toast「已放返紀錄區」。
  - 理由：Cancel 永遠唔會靜靜地掉咗用戶講過嘅嘢，亦唔會逼用戶即刻做第二個決定
  - 想真係刪除 → 喺紀錄區左滑刪，唔喺抽卡流程做
- **點卡片本身** — 開目標選擇 sheet：搜尋現有卡 / 開新卡 / 丟棄
- **手勢**（同掣等價，唔取代掣）：右掃 = 確認，左掃 = Cancel，卡片跟手指傾斜
- **上一張** — 頂部進度點可點返上一張，改返已處理嘅決定（未 commit 之前）

**動畫規格**

| 階段 | 動作 | 時長 |
|---|---|---|
| 入場 | 卡疊由底部升起，背面朝上，輕微 3D 傾斜浮動 | 400ms |
| 翻牌 | Y 軸翻轉 + scale 0.9→1.0 + 輕 haptic (`impactMedium`) | 350ms, spring |
| 確認飛出 | 向上 + 淡出 + rotate 微量 | 250ms |
| Cancel 降級 | 卡水平翻轉，標籤由紫變綠 | 300ms |
| 下一張補上 | 由卡疊升到前景 | 200ms（同上一張飛出重疊 100ms） |
| 結算 | 「3 個想法已整理」+ 卡片縮細飛向首頁對應位置 | 600ms |

- 全部用 `react-native-reanimated` 跑喺 UI thread，目標 60fps
- **必須尊重系統「減少動態效果」**：開咗就退化為簡單淡入淡出（150ms），保留全部功能
- 動畫**唔可以阻塞**：連撳 ✓ 唔會掉幀或漏 input（動畫進行中收到嘅操作要 queue）

**溢出規則（v0.3 定案）**

- **一次 Push 最多 7 個想法。** 紀錄區有多過 7 個 → 只帶頭 7 個入抽卡流程（依加入次序），**其餘原封不動留喺紀錄區**
- 抽卡開頭同結算畫面都要講清楚：「今次處理 7 個，紀錄區仲有 5 個」
- 結算畫面提供「繼續 Push 下一批」直接再開一輪
- 理由：抽 15 張會由儀式變成苦工；而剩低嘅唔會消失，所以無壓力

**寫入時機**

- 逐張確認嘅決定**只存喺記憶體**，去到結算畫面先一次過 commit（一個 transaction）
- 中途強制退出（殺 app / 電話打入）→ 整個 Capture 保留為 draft，重新開返可以再 Push，唔會半 commit
- Push 期間網絡失敗 → 停喺原地，出 retry，Capture 保留為 draft

**首次使用**

- 第一次 Push 前，卡疊上面有一行提示：「AI 幫你搵到相關嘅舊想法，你話事併唔併。」之後唔再出。

## 6. AI Pipeline

```
錄音 ──► [A] 即時 ASR（on-device，粵語）──► 螢幕即時文字
  │
  └──► [B] 最終 ASR（cloud，粵語 + 中英混合）──► final transcript
              │
              └──► [C] 拆分 + 整理（LLM）──► Fragments[{title, body}]
                          │
      撳 Push ────────────┴──► [D] 候選檢索（embedding + 近期卡）
                                  │
                                  └──► [E] Merge 判斷（LLM）──► 建議 actions
                                              │
                                              └──► Merge Review UI ──► 寫入
```

### [A] 即時轉錄（粵語）
- iOS 原生 `SFSpeechRecognizer`（經 `expo-speech-recognition`），要 native dev build
- Locale **唔硬編**：開機時問返裝置支援邊個，按 `yue-Hant-HK` → `yue-HK` → `zh-HK` → `zh-TW` 順序揀
- 揀到嘅唔係粵語（例如退到 `zh-TW`）→ UI 明確標示會出書面語，唔扮嘢
- `continuous: true`：講想法會停頓思考，唔可以一停就 cut

### [B] 最終轉錄（準確度關鍵）

**v0.4 實作變更：唔再需要獨立嘅雲端 ASR。**

`SFSpeechRecognizer` 一個 API 同時畀到即時字幕 **同埋** 最終逐字稿 —— 你講完嗰刻逐字稿已經完整，
唔使再上傳去雲端等第二轉。呢個令錄音體驗比串流上雲嘅做法（例如 Typeless）更快，
亦省返 §8 估算嘅 ASR 成本。

原本嘅雲端 provider bake-off（Google / Azure / Soniox / Whisper）由「揀邊間」變成
「on-device 夠唔夠準」。量度方法：

1. 錄 10 段真實想法（中英夾雜、有停頓、有改口 —— 唔好讀稿）
2. 「我」tab › 匯出逐字稿 → `captures.json`
3. 逐段人手填返 `ref` 欄
4. `node scripts/cer.mjs captures.json`

驗收標準：CER < 15%。工具會另外報一個「淨中文 CER」，睇下英文夾雜拉低咗幾多。

**過唔到先至接雲端。** 屆時 `src/asr/index.ts` 加一個 `transcribeFile()` 上傳去 Edge Function，
UI 唔使改。

### [C] 拆分 + 整理
- Model：`claude-sonnet-5`（成本／速度平衡）
- 輸入：final transcript（＋前 3 分鐘 context 如果係續錄）
- 輸出（structured output）：
```json
{
  "fragments": [
    { "title": "10 字內，用返口語，唔好文縐縐", "body": "整理過嘅內容，保留原意同語氣", "confidence": 0.0 }
  ],
  "transcript_cleaned": "修正錯別字後嘅逐字稿"
}
```
- Prompt 要求：唔可以創作內容、唔可以總結到失真、保留香港用語、一個 fragment = 一個可獨立成立嘅想法

### [D] 候選檢索
- 每張 Idea Card 存 embedding（title + body + 近期 updates 串連）
- Push 時：每個 Fragment 取 top-8 相似卡（cosine）∪ 最近 7 日活躍卡（上限 10）
- 目的：控制 LLM context，唔會全庫塞入去

### [E] Merge 判斷
- Model：`claude-opus-5`（判斷質素優先，Push 唔係高頻操作）
- 輸入：Fragment + 候選卡（title + body 摘要 + 最近 3 條 update titles）
- 輸出：
```json
{
  "action": "merge_into_idea | create_idea",
  "target_idea_id": "uuid | null",
  "confidence": 0.0,
  "rationale": "一句話解釋，會喺 UI 顯示",
  "merged_body": "改寫後嘅完整 body（action = merge_into_idea 先有）",
  "changelog_title": "呢次改動嘅一句話 title"
}
```
- 規則：`confidence < 0.6` → 強制降級為 `create_idea`
- `merged_body` 嘅 prompt 約束：**只可以整合，唔可以刪走原有內容嘅意思**；如果新想法同原文矛盾，要保留兩者並標明「後來改觀」
- **語言**：一律保留用戶原文嘅語言混用習慣（中英夾雜照寫，例如「呢個 feature 要 ship」），唔好統一翻譯

## 7. 資料模型

```sql
ideas
  id, user_id, title, body, status(active|archived), color_tag,
  embedding vector(1536), created_at, updated_at, last_activity_at

idea_day_activity              -- 支援首頁「按日」視圖
  idea_id, local_date, kind(created|updated), PRIMARY KEY(idea_id, local_date)
  -- 每次 Push 寫入；首頁查詢 = WHERE local_date = ? 再 join ideas
  -- local_date 用裝置時區計，避免跨時區跳日

updates                       -- 子卡 / commit
  id, idea_id, title, body,
  source_fragment_id, state(unread|read|folded),
  created_at, updated_at

captures                      -- 一次輸入 session
  id, user_id, mode(voice|text), audio_path, duration_ms,
  transcript_raw, transcript_cleaned, asr_provider,
  state(draft|analyzed|pushed), created_at

fragments                     -- 拆出嚟嘅想法片段
  id, capture_id, order_index, title, body, edited_by_user(bool)

merge_decisions               -- 稽核 + 之後可以拎嚟 fine-tune
  id, fragment_id, suggested_action, suggested_target_id, confidence,
  final_action, final_target_id, user_overrode(bool), created_at

idea_revisions                -- 每次 body 改動嘅 snapshot（無 UI）
  id, idea_id, body, reason(user_edit|fold_in), created_at
```

`merge_decisions.user_overrode` 係最重要嘅產品指標來源：override 率就係 AI 準唔準嘅直接量度。

## 8. 技術棧建議

| 層 | 選擇 | 理由 |
|---|---|---|
| App | Expo (React Native) + TypeScript | iOS 先行，之後 Android 唔使重寫；你既有 web stack 可複用 |
| 即時 ASR | iOS `SFSpeechRecognizer` (原生 module) | 唯一真正低延遲又免費嘅粵語即時方案 |
| 最終 ASR | Week 1 bake-off 決定 | 見 §6[B] |
| 後端 | Supabase (Postgres + pgvector + Storage + Auth) | embedding、檔案、auth 一次過解決 |
| AI | Anthropic API：`claude-sonnet-5`（拆分）、`claude-opus-5`（merge 判斷） | 用 structured output 保證 schema |
| Key 管理 | 所有 LLM / ASR 呼叫行 Supabase Edge Function | 唔可以喺 app 內放 API key |
| 本地儲存 | SQLite (expo-sqlite) 做 offline cache | 冇網絡都睇到卡、錄到音 |

估算成本（每日 10 次 Push、每次 3 分鐘錄音）：ASR ≈ US$0.5/月，LLM ≈ US$3–6/月。單人使用可忽略。

## 9. 非功能需求

- 撳 `+` 到可以開始錄音：< 500ms
- 即時字幕延遲：< 1.5s
- 錄音停止 → Fragment 出現：< 8s（要有 skeleton loading，唔可以白畫面）
- Push 分析：< 10s，要有進度提示（抽卡入場動畫本身就係等待畫面 — 卡疊浮動，唔會白畫面）
- Merge Review 動畫全程 60fps，跌幀 = bug；`prefers-reduced-motion` 開啟時退化為淡入淡出
- 錄音檔案本地保留 30 日，之後只留 transcript（可設定）
- 全部資料單一用戶私有，傳輸 TLS，Supabase RLS 按 `user_id` 隔離
- 麥克風權限文案要明確講「錄音會上傳做轉錄」

## 10. 里程碑（估 6 週，一人開發）

| 週 | 交付 |
|---|---|
| W1 | **粵語 ASR bake-off**（先做，因為結果會影響設計）＋ 資料模型 + Supabase schema |
| W2 | Tab 框架 + 首頁週曆橫條 + 卡片列表 + Idea/Update popup + 手動建立卡片（完全唔用 AI 都可以用嘅版本） |
| W3 | Capture 頁：錄音 + 即時字幕 + 最終轉錄 |
| W4 | 拆分 pipeline [C] + Fragment 編輯 UI + keyboard 模式 |
| W5 | Push：檢索 [D] + merge 判斷 [E] + 抽卡式 Merge Review（動畫佔呢週約一半工時） |
| W6 | 日曆 tab、想法 tab 搜尋、archive、offline cache、TestFlight 自用 dogfood |

**W2 結束時嘅版本應該已經自己用得** — 就算 AI 部分全部失敗，佢仍然係一個可用嘅卡片筆記 app。呢個係風險緩衝。

## 11. 成功指標（dogfood 4 週）

- 每週 Push 次數 ≥ 15（代表輸入成本夠低）
- Merge Review override 率 < 30%（代表 AI 判斷可信）
- 「一段錄音拆出多過 1 個 fragment」嘅比例 ≥ 40%（代表拆分功能真係有價值，而唔係多餘）
- 4 週後仍然每日用（最誠實嘅指標）

## 12. 主要風險

| 風險 | 影響 | 緩解 |
|---|---|---|
| 粵語 ASR 準確度唔夠 | 致命 — 整個輸入體驗崩潰 | W1 先 bake-off；保留鍵盤模式做完整 fallback |
| AI merge 判斷錯，用戶失去信任 | 高 | 強制 Merge Review；低信心自動降級為新卡；記錄 override 率 |
| 卡片累積後 Home 太亂 | 中 | archive + 搜尋；v1.1 再考慮分組 |
| 拆分過度（一句話拆成 5 個想法） | 中 | prompt 要求「寧可少拆」；Fragment UI 支援合併 |
| 中英夾雜令 title 生成怪 | 低 | prompt 明確要求保留原文語言混用習慣 |

## 13. 待你決定嘅問題

### 已定案（v0.3）

1. ~~首頁按日 vs 按想法~~ → **首頁 = Threads 式 Feed**（溫故知新），日記式移去「我 / Profile」tab，卡片內有 change log。見 §5.1 / §5.1b。
2. ~~平台：PWA 定 native~~ → **Expo React Native，出 native iOS**。原因：錄音 PWA 做到（MediaRecorder），但**即時粵語轉錄喺 iOS Safari 做唔到** — Web Speech API iOS 完全唔支援，只能串流去雲端 ASR。Native 有 `SFSpeechRecognizer` zh-HK，免費、on-device、低延遲。同一份 Expo code 仍然行到 web，決定可逆。
3. ~~Push 要唔要 Merge Review~~ → **要**，而且係抽卡式逐張 Confirm / Cancel（§5.5）。
4. ~~「溶合」行為~~ → **直接改寫 Idea 卡面 body**，同時寫一條 change log。因為每次 Push 都有 Merge Review 把關。見 §5.5。
5. ~~英文夾雜~~ → **保留原文**，唔統一翻譯。
6. ~~卡左上圓點~~ → **移除**。右上改為顯示相對時間（今日 = `12:41`，其他 = `昨天` / `上星期一` / `3月12日`）。

### 仲要決定

2b. **Android** — 要唔要同步做？（Expo 可以，但即時轉錄要另揀方案）
3. ~~Push 之後要唔要 Merge Review~~ — **已定案**：一定要有，而且係抽卡式逐張 Confirm / Cancel（見 §5.5）。
4. **「溶合」嘅預設行為** — 係掛一張 Update 子卡（我建議，可逆），定係直接改寫 Idea 卡面內容（不可逆）？
5. **英文夾雜** — 轉錄要唔要保留英文原文（例如「呢個 feature 要 ship」），定要全部譯做中文？我預設保留原文。（圖入面示範卡係全英文，但你講明係香港人講粵語 — 我當實際內容會係中英夾雜。）
6. **卡左上嘅紅色圓點** — 係情緒標示、分類色、定純裝飾？MVP 我暫定固定色（唔做 AI 情緒判斷）。
7. **Capture 頁嘅 📷 掣** — MVP 唔實作。要留住圖示做 placeholder（撳到出「即將推出」），定索性隱藏？我建議隱藏，唔好畀死路。
8. **✓ 同 Push 嘅關係** — 我定義 ✓ = 完成呢一段錄音（fragment 落列表），Push = 全部講完先分析合併。即係可以連錄幾段先 Push。確認？
9. ~~抽卡嘅 Cancel 語意~~ → **Cancel = 放返紀錄區**，下次再處理。
10. ~~一次 Push 上限~~ → **一次最多 7 個**，剩餘留喺紀錄區，唔會消失。

---

## 14. 實作紀錄（v0.4）

W1–W6 全部已寫成 code。以下係實作過程中同原本規格唔一樣嘅地方，同埋點解。

### 14.1 同規格有出入嘅決定

| 規格原文 | 實作 | 原因 |
|---|---|---|
| §6[B] 雲端 ASR bake-off（Google / Azure / Soniox / Whisper） | **唔需要。** `SFSpeechRecognizer` 一次過畀到即時字幕同最終逐字稿 | 講完即刻有全文，比串流上雲更快，亦省返 ASR 成本。過唔到 CER 標準先接雲端 |
| §5.1 卡片左滑 = archive | **長按 = archive** | 手勢 archive 要自訂 Pan + 動畫，易撞 FlatList 捲動。長按可靠又夠明顯，v1.1 再加左滑 |
| §5.4 錄完 → 分析 → fragment 出現 | **原文即刻上屏，AI 整理好先換走** | Typeless 級數嘅即時感。用戶零等待就見到自己講咗乜；整理失敗都唔會蝕咗段嘢 |
| §6 拆分用 Sonnet、merge 用 Opus | **兩步都用 `claude-opus-5`**，拆分行 `effort: low` ＋ fast mode | 單人用量下成本差異可忽略；統一 model 少一個變數。可用 `RWA_MODEL` env 覆寫 |
| §9 錄音本地保留 30 日 | **未實作自動清理** | 需要背景任務排程，dogfood 階段先觀察實際佔用 |

### 14.2 Typeless 對標（v0.4 新增）

用戶要求錄音體驗對齊 Typeless。五項功能全部落喺 `supabase/functions/ai` 嘅 split prompt：

| Typeless 功能 | 實作 |
|---|---|
| 移除填充詞 | prompt 明確列出「呃／即係／你知啦／基本上」 |
| 移除重複 | 同一意思講幾次只保留最清楚嗰次 |
| 自我修正 | 只保留改口後嘅最終版本，前半截刪走 |
| 自動格式化 | 加標點、斷句、口述列舉排成 list |
| 執順文字 | 執到通順，但明確界線：保留佢自己嘅字詞語氣，唔准變書面語、唔准加內容 |

Prompt 入面有一個完整嘅 before/after 例子 —— 正面示範比「唔好做乜」有效。

**速度**：轉錄 on-device 即時完成（比 Typeless 快，佢要串流上雲）；整理用 `effort: low`
＋ 選擇性 fast mode（`RWA_FAST=1`，輸出快最多 2.5×，$10/$50 per MTok）。

### 14.3 語音輸入雙軌（v0.4 補充）

用戶問：點解要 native build？可唔可以用鍵盤 dictation 扮錄音？

**答案：可以，而且已經實作成雙軌。** `src/asr/index.ts` 用 lazy require 載入 native module，
唔喺度就自動退落鍵盤 dictation，唔會 crash。

| | 鍵盤 dictation | Native module |
|---|---|---|
| 要 Xcode 26 | 唔使 | 要 |
| 轉錄引擎 | 一樣（Apple） | 一樣 |
| AI 整理／拆分／抽卡 | **完全一樣** | 一樣 |
| 錄音檔（卡片 🎤 回放） | ❌ | ✅ |
| 大 mic 掣 UI | ❌ iOS 冇 API 可以程式觸發鍵盤聽寫 | ✅ |
| 長篇 brain dump | ⚠️ 靜一陣自動停 | ✅ `continuous` |
| 粵語 locale | 用戶自己切鍵盤 | ✅ 自動揀最佳 |

核心價值（整理／拆分／合併／抽卡）全部處理文字，所以走 dictation 一個字都唔蝕。

### 14.4 環境要求（重要）

**Expo SDK 57 需要 Xcode 26。** 專案用嘅 `expo-modules-jsi` source 有 Swift 6.2 語言特性
（`weak let`，SE-0481），Xcode 16.4 嘅 Swift 6.1 編譯唔到。已驗證：

- ❌ 降 `swift-tools-version` 由 6.2 → 6.0：仍然 17 個編譯錯誤，因為係真嘅語言特性
- ❌ `EXPO_USE_SOURCE=1` 由原始碼 build：繞開唔到，ExpoModulesJSI 本身就要 6.2

另外兩個已解決嘅環境陷阱：
- CocoaPods 要行 Homebrew Ruby 3.2（系統 Ruby 2.6 冇 `Array#filter_map`）
- `pod install` 要 `LANG=en_US.UTF-8`，否則 Ruby 報 ASCII-8BIT normalize 錯誤

```bash
PATH="/opt/homebrew/lib/ruby/gems/3.2.0/bin:$PATH" LANG=en_US.UTF-8 pod install
```

**另一個獨立阻塞：Expo Go 喺 arm64 模擬器會 segfault。**
崩潰喺 `react-native-worklets` 嘅 `JSIWorkletsModuleProxy::toOptimizedObject`，
用一個淨係得 `<Text>` 嘅 layout 都一樣 crash → **同本專案嘅 code 無關**。
版本亦已核對冇問題（Expo Go 57.0.5 對 SDK 57，`npx expo install --check` 報 up to date）。

即係話喺呢部機上面，兩條路都撞牆：模擬器行唔到 Expo Go，native build 又要 Xcode 26。
**未試過嘅第三條路：真機行 Expo Go**（呢個 worklets bug 好可能係模擬器 arm64 專屬）。
有咗 dictation 模式，真機 Expo Go 唔需要任何 native module。

### 14.5 未做 / 已知缺口

- **未喺真機或模擬器行過。** 全部 code typecheck 過、native project 生成到、pod install 成功、
  Metro bundle 成功（1824 modules），但最後執行步驟喺呢部機兩條路都撞牆（見 §14.4）。
  UI 同互動未經實際驗證。
- 卡片之間嘅 embedding 語意檢索：schema 留咗 `vector(1536)` 欄，但 `src/ai/claude.ts`
  而家用關鍵詞 + 近期活躍做候選檢索。卡片數目上到幾百張先值得接 embedding。
- 錄音檔未上傳雲端（`storage.buckets` 已建，同步層未接）。
