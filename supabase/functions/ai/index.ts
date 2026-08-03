/**
 * Supabase Edge Function — RWA 嘅 AI 後端（PRD §6[C][E]）。
 *
 * 存在嘅唯一理由：**OpenAI API key 唔可以入 app**。App 只認識呢個 endpoint。
 *
 * 部署：
 *   supabase secrets set OPENAI_API_KEY=sk-...
 *   supabase functions deploy ai
 *
 * 然後喺 app 嘅 .env 設定：
 *   EXPO_PUBLIC_AI_ENDPOINT=https://<project>.supabase.co/functions/v1/ai
 */

const OPENAI_KEY = Deno.env.get('OPENAI_API_KEY') ?? '';
const MODEL = Deno.env.get('RWA_MODEL') ?? 'gpt-4o-mini';

/** 共用嘅語言規則 —— PRD §6：一律保留用戶原文嘅中英夾雜習慣。 */
const LANGUAGE_RULE = `
用戶係香港人，講粵語，經常中英夾雜（例如「呢個 feature 要 ship」）。
一律保留佢原本嘅語言同混用習慣：唔好將英文譯做中文，唔好將口語改成書面語，
唔好將粵語改成普通話寫法。你嘅輸出應該讀落好似佢自己寫嘅。
`.trim();

const SPLIT_SYSTEM = `
你幫用戶將一段語音逐字稿即場整理成乾淨、可以直接讀嘅想法／待辦。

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

**拆分**：
- 一個 fragment = 一個可以獨立成立嘅想法，或者一件要做嘅事。
- **寧可少拆。** 如果兩句係同一個想法嘅延伸、例子、或者理由，唔好拆開。
- title 一律輸出空字串 ""（想法唔使標題）。
- kind：如果係「要去做」嘅具體行動（買、約、記得、交…）就用 "todo"，否則用 "thought"。
`.trim();

const MERGE_SYSTEM = `
你幫用戶決定一個新想法應該併入邊張現有嘅知識卡、開一張新卡，定係變成待辦。

${LANGUAGE_RULE}

判斷準則：
- 「併入」嘅意思係：呢個新想法係嗰張卡嘅延伸、修正、或者更深一層嘅諗法。
- 淨係主題相近（例如兩者都關於工作）**唔算**夠，要真係同一條思路先併。
- 如果係一件要執行嘅事（買／約／交／記得…），用 create_todo。
- 唔肯定就開新卡。開錯新卡好易補救，併錯入去好難。

如果 action = merge_into_idea，你要輸出 merged_body：
- 將新想法融入原本嘅 body，寫成一段完整、通順嘅內容。
- **只可以整合，唔可以刪走原有內容嘅意思。**
- 如果新想法同原文矛盾，兩者都要保留，並標明係後來改觀（例如「後來覺得…」）。

confidence：0 到 1。低過 0.6 嘅話，客戶端會自動降級為開新卡。
rationale：一句話（20 字內），會直接顯示畀用戶睇，要講得出「點解夾」。
changelog_title：簡短一句（24 字內）描述呢次改動。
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
          kind: { type: 'string', enum: ['thought', 'todo'] },
        },
        required: ['title', 'body', 'kind'],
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
    action: { type: 'string', enum: ['merge_into_idea', 'create_idea', 'create_todo'] },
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

type TokenUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

/** OpenAI Chat Completions + structured outputs（json_schema） */
async function ask(
  system: string,
  user: string,
  schema: Record<string, unknown>,
  schemaName: string,
): Promise<{ result: unknown; usage: TokenUsage; model: string }> {
  if (!OPENAI_KEY) throw new Error('缺少 OPENAI_API_KEY secret');

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: schemaName,
          strict: true,
          schema,
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('模型冇回傳文字');

  const usage: TokenUsage = {
    prompt_tokens: Number(data.usage?.prompt_tokens ?? 0),
    completion_tokens: Number(data.usage?.completion_tokens ?? 0),
    total_tokens: Number(data.usage?.total_tokens ?? 0),
  };

  return {
    result: JSON.parse(text),
    usage,
    model: typeof data.model === 'string' ? data.model : MODEL,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const { action, payload } = await req.json();
    let pack: { result: unknown; usage: TokenUsage; model: string };

    switch (action) {
      case 'split':
        pack = await ask(
          SPLIT_SYSTEM,
          `逐字稿：\n\n${payload.transcript}`,
          SPLIT_SCHEMA,
          'split_result',
        );
        break;

      case 'merge':
        pack = await ask(
          MERGE_SYSTEM,
          `新想法：\n${JSON.stringify(payload.fragment, null, 2)}\n\n` +
            `現有卡片候選：\n${JSON.stringify(payload.candidates, null, 2)}`,
          MERGE_SCHEMA,
          'merge_result',
        );
        break;

      case 'title':
        pack = await ask(
          `幫呢段內容起一個 10 字以內嘅知識卡 title。${LANGUAGE_RULE}`,
          payload.body,
          TITLE_SCHEMA,
          'title_result',
        );
        break;

      default:
        return new Response(JSON.stringify({ error: `未知 action: ${action}` }), {
          status: 400,
          headers: { ...CORS, 'Content-Type': 'application/json' },
        });
    }

    // Envelope：result 係舊 payload；usage／model 畀 debug 計費
    return new Response(
      JSON.stringify({
        result: pack.result,
        usage: pack.usage,
        model: pack.model,
      }),
      {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      },
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
