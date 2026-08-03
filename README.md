# RWA

> 用講嘅記低想法，App 幫你即時整理，並且好似 git 咁 **merge 返入原本嘅想法卡**，而唔係開一堆新 note。

規格：[docs/MVP-PRD.md](docs/MVP-PRD.md)

---

## 要行起佢

```bash
npm install
```

### 揀一條路行

**A. 真機 Expo Go（最快，唔使 build）**

```bash
npx expo start
```

用 Expo Go 掃 QR。語音輸入自動用鍵盤上面粒 🎤（同一個 Apple 引擎），
AI 整理／拆分／合併／抽卡全部一樣行到。代價：冇錄音檔回放、長錄會自動停。

> ⚠️ **arm64 模擬器上面嘅 Expo Go 會 crash**（`react-native-worklets` segfault，
> 同本專案 code 無關 —— 空白 layout 都一樣）。用真機。

**B. Native dev build（完整功能）**

解鎖大 mic 掣、錄音檔回放、長篇連續錄音、自動揀粵語 locale。

```bash
npx expo run:ios
```

需要 **Xcode 26**（SDK 57 嘅 `expo-modules-jsi` 用咗 Swift 6.2 特性）。
CocoaPods 要行 Homebrew Ruby 3.2：

```bash
PATH="/opt/homebrew/lib/ruby/gems/3.2.0/bin:$PATH" LANG=en_US.UTF-8 pod install
```

冇 key、冇網、冇登入都完整行到 —— 見 [.env.example](.env.example)。

---

## 架構

```
src/
  app/              expo-router 畫面
    (tabs)/         首頁 Feed ／ 想法 ／ 我
    capture.tsx     Capture 頁 ＝ 紀錄區（錄音 + 打字）
    review.tsx      抽卡式 Merge Review
    idea/[id].tsx   卡片詳情 + change log
  db/               SQLite —— source of truth
  ai/               拆分 + 合併判斷（local 啟發式 / Claude 可切換）
  asr/              粵語語音辨識
  sync/             Supabase 同步（選擇性）
supabase/
  functions/ai/     Edge Function：Anthropic key 住喺呢度，唔入 app
  schema.sql        雲端 schema + RLS
scripts/cer.mjs     W1 粵語準確度量度
```

**三條貫穿全 app 嘅原則：**

1. **本地優先。** SQLite 係 source of truth。雲端壞咗、冇網、未登入，一樣用得。
2. **唔可以靜靜地掉咗用戶講過嘅嘢。** 整理失敗保留原文；Cancel 放返紀錄區；Push 上限唔會刪嘢。
3. **AI 唔可以自把自為。** 每次合併都要用戶逐張確認，低信心自動降級為開新卡。

---

## 錄音體驗（Typeless 級數）

講完即刻上屏原文（零等待），AI 喺背景整理好先換走：

| Typeless 功能 | 喺邊度做 |
|---|---|
| 移除填充詞（呃／即係／你知啦） | `supabase/functions/ai` split prompt |
| 移除重複 | 同上 |
| 自我修正（只留最終意圖） | 同上 |
| 自動格式化（列表／斷句） | 同上 |
| 執順文字但保留你嘅語氣 | 同上（有明確界線同例子） |

速度：轉錄 on-device 即時完成；整理用 `effort: low` ＋ fast mode（`RWA_FAST=1`）。

---

## AI（W4/W5）

未設定 `EXPO_PUBLIC_AI_ENDPOINT` 就用本地啟發式引擎 —— 冇 key 都跑到成個 Push loop。
接 OpenAI：

```bash
supabase secrets set OPENAI_API_KEY=sk-...
supabase functions deploy ai
```

（可選）換 model：`supabase secrets set RWA_MODEL=gpt-4o`

`src/ai/types.ts` 定義咗 provider 介面，切換 provider **UI 一行都唔使改**。

---

## 雲端同步（W6）

```bash
supabase db push   # 或者喺 SQL editor 跑 supabase/schema.sql
```

Last-write-wins，按 `updated_at`。單人 app 唔會有真衝突，唔值得為 CRDT 加複雜度。
每張表都有 RLS 按 `auth.uid()` 隔離 —— 即使 anon key 洩漏都唔會變成全庫可讀。

---

## 匯入資料

格式：`rwa-import` JSON（version 1）。Template：

- App：「我」tab › 下載 icon（↓）分享 `rwa-import-template.json`
- Repo：[`assets/rwa-import-template.json`](assets/rwa-import-template.json)

匯入：「我」tab › 上傳 icon（↑）→ 貼上 JSON。會**追加**入庫，唔會清走現有資料。
（唔使 DocumentPicker／native rebuild。）

| 欄位 | 去邊 |
|---|---|
| `knowledge_cards` | 首頁知識卡（可連 `updates`） |
| `thoughts` | 「想法」inbox（`kind`: `thought` \| `todo`） |
| `todos` | 「待辦」（可設 `done` / `day` / `done_day`） |

---

## 量粵語準確度（W1）

1. 錄 10 段真實想法（中英夾雜、有停頓、有改口 —— **唔好讀稿**）
2. 「我」tab › 匯出逐字稿
3. 逐段人手填返 `ref` 欄
4. `node scripts/cer.mjs captures.json`

PRD 驗收：CER < 15%。會另外報一個「淨中文 CER」，睇下英文夾雜拉低咗幾多。

---

## 出 TestFlight

```bash
eas build --profile production --platform ios
eas submit --platform ios
```
