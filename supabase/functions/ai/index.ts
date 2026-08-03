/**
 * Supabase Edge Function — RWA 嘅 AI 後端（PRD §6[C][E]）。
 *
 * 存在嘅唯一理由：**Anthropic API key 唔可以入 app**。App 只認識呢個 endpoint。
 *
 * 部署：
 *   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
 *   supabase functions deploy ai
 *
 * 然後喺 app 嘅 .env 設定：
 *   EXPO_PUBLIC_AI_ENDPOINT=https://<project>.supabase.co/functions/v1/ai
 */

import Anthropic from 'npm:@anthropic-ai/sdk@0.68.0';

const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! });

const MODEL = Deno.env.get('RWA_MODEL') ?? 'claude-opus-5';

/** 共用嘅語言規則 —— PRD §6：一律保留用戶原文嘅中英夾雜習慣。 */
const LANGUAGE_RULE = `
用戶係香港人，講粵語，經常中英夾雜（例如「呢個 feature 要 ship」）。
一律保留佢原本嘅語言同混用習慣：唔好將英文譯做中文，唔好將口語改成書面語，
唔好將粵語改成普通話寫法。你嘅輸出應該讀落好似佢自己寫嘅。
`.trim();

const SPLIT_SYSTEM = `
你幫用戶將一段語音逐字稿即場整理成乾淨、可以直接讀嘅想法。

${LANGUAGE_RULE}

**目標：清理完應該讀落好似佢自己細心打字打出嚟，而唔係一份逐字稿，亦唔係助理幫佢寫嘅。**

五件事，逐樣做：

1. **移除填充詞** — 「呃」「即係」「嗰個」「你知啦」「係咁樣」「基本上」「總之」。
2. **移除重複** — 同一個意思講咗兩三次，只保留最清楚嗰次。
3. **自我修正** — 佢講錯即刻改口嘅時候，**淨係保留佢最後真正想講嗰個版本**，前面嗰截刪走。
4. **自動格式化** — 加返標點，長段落斷句。佢口述列舉／步驟／重點嗰陣，排成 list。
5. **執順文字** — 口講出嚟嘅句子結構會鬆散、倒裝、half-sentence。執到通順、意思清楚。
   同時修正粵語 ASR 嘅同音錯字同認錯嘅英文詞。

**但係**（呢個界線好緊要）：
- 用返佢自己嘅字詞同語氣。佢講「呢個 idea 幾 work」，唔好變成「此構思頗為可行」。
- 唔可以加佢冇講過嘅內容、開場白、或者總結句。
- 唔可以將粵語口語改成書面中文或者普通話寫法。
- 意思有含糊嘅地方，照住佢原本嘅含糊寫，唔好幫佢決定。

例子 —
逐字稿：「呃我諗住個 app 呢，就係，唔係，應該係咁講，就係 record 咗之後呢，佢會，佢會自動幫你分類，你知啦，就係唔使自己執」
輸出：「個 app record 完之後會自動幫你分類，唔使自己執。」

**拆分**：
- 一個 fragment = 一個可以獨立成立嘅想法。
- **寧可少拆。** 如果兩句係同一個想法嘅延伸、例子、或者理由，唔好拆開。
- title 10 字以內，用返佢嘅口語。
`.trim();

const MERGE_SYSTEM = `
你幫用戶決定一個新想法應該併入邊張現有嘅想法卡，定係開一張新卡。

${LANGUAGE_RULE}

判斷準則：
- 「併入」嘅意思係：呢個新想法係嗰張卡嘅延伸、修正、或者更深一層嘅諗法。
- 淨係主題相近（例如兩者都關於工作）**唔算**夠，要真係同一條思路先併。
- 唔肯定就開新卡。開錯新卡好易補救，併錯入去好難。

如果 action = merge_into_idea，你要輸出 merged_body：
- 將新想法融入原本嘅 body，寫成一段完整、通順嘅內容。
- **只可以整合，唔可以刪走原有內容嘅意思。**
- 如果新想法同原文矛盾，兩者都要保留，並標明係後來改觀（例如「後來覺得…」）。

confidence：0 到 1。低過 0.6 嘅話，客戶端會自動降級為開新卡。
rationale：一句話（20 字內），會直接顯示畀用戶睇，要講得出「點解夾」。
`.trim();

const SPLIT_SCHEMA = {
  type: 'object',
  properties: {
    fragments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['title', 'body'],
        additionalProperties: false,
      },
    },
  },
  required: ['fragments'],
  additionalProperties: false,
};

const MERGE_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['merge_into_idea', 'create_idea'] },
    target_idea_id: { type: ['string', 'null'] },
    confidence: { type: 'number' },
    rationale: { type: 'string' },
    merged_body: { type: ['string', 'null'] },
    changelog_title: { type: 'string' },
  },
  required: [
    'action',
    'target_idea_id',
    'confidence',
    'rationale',
    'merged_body',
    'changelog_title',
  ],
  additionalProperties: false,
};

const TITLE_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' } },
  required: ['title'],
  additionalProperties: false,
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * 設 RWA_FAST=1 就開 fast mode：同一個 Opus 5，輸出速度快最多 2.5×，
 * 收費 $10/$50 per MTok（貴過標準）。整理逐字稿嗰步值得，merge 判斷唔需要。
 * Fast mode 只喺 Claude API 有，Bedrock / Vertex / Foundry 冇。
 */
const FAST = Deno.env.get('RWA_FAST') === '1';

/** structured outputs 保證回傳係合 schema 嘅 JSON，唔使自己 parse 錯誤處理 */
async function ask(
  system: string,
  user: string,
  schema: unknown,
  effort: 'low' | 'high',
  fast = false,
) {
  const useFast = fast && FAST && MODEL === 'claude-opus-5';

  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 8000,
    system,
    thinking: { type: 'adaptive' },
    output_config: { effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: user }],
    ...(useFast ? { speed: 'fast' as const, betas: ['fast-mode-2026-02-01'] } : {}),
  });

  if (res.stop_reason === 'refusal') {
    throw new Error('模型拒絕咗呢個請求');
  }
  const text = res.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') throw new Error('模型冇回傳文字');
  return JSON.parse(text.text);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const { action, payload } = await req.json();
    let out: unknown;

    switch (action) {
      case 'split':
        // 低 effort + fast mode：呢步係即時感嘅關鍵，用戶啱啱講完喺度等
        out = await ask(
          SPLIT_SYSTEM,
          `逐字稿：\n\n${payload.transcript}`,
          SPLIT_SCHEMA,
          'low',
          true,
        );
        break;

      case 'merge':
        out = await ask(
          MERGE_SYSTEM,
          `新想法：\n${JSON.stringify(payload.fragment, null, 2)}\n\n` +
            `現有卡片候選：\n${JSON.stringify(payload.candidates, null, 2)}`,
          MERGE_SCHEMA,
          'high', // merge 判斷錯咗用戶會失去信任 —— 質素優先
        );
        break;

      case 'title':
        out = await ask(
          `幫呢段內容起一個 10 字以內嘅 title。${LANGUAGE_RULE}`,
          payload.body,
          TITLE_SCHEMA,
          'low',
        );
        break;

      default:
        return new Response(JSON.stringify({ error: `未知 action: ${action}` }), {
          status: 400,
          headers: { ...CORS, 'Content-Type': 'application/json' },
        });
    }

    return new Response(JSON.stringify(out), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
