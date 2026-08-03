#!/usr/bin/env node
/**
 * 粵語 ASR 準確度量度（PRD §6[B] W1 bake-off）。
 *
 * 用法：
 *   1. 喺 app 錄 10 段真實嘅想法（中英夾雜、有停頓、有改口 —— 唔好讀稿）
 *   2. Profile tab › 匯出逐字稿 → 得到 captures.json
 *   3. 逐段人手打返正確版本，填入 "ref" 欄
 *   4. node scripts/cer.mjs captures.json
 *
 * 出 CER（字錯率）。PRD 驗收標準：CER < 15%。
 * 人名同英文術語錯咗可以容忍 —— 下游 LLM 會 normalize，所以亦會分開報一個
 * 「淨中文」CER 畀你參考。
 */

import { readFileSync } from 'node:fs';

/** Levenshtein 距離，逐個字（CJK 一個字 = 一個 token，拉丁字母亦然） */
function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  const cur = new Array(n + 1);

  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1, // 刪
        cur[j - 1] + 1, // 插
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), // 換
      );
    }
    prev = cur.slice();
  }
  return prev[n];
}

/** 標點同空白唔計入 CER —— ASR 加標點嘅策略唔同，唔應該當錯 */
function normalize(s) {
  return [...s.replace(/[\s\p{P}\p{S}]/gu, '')];
}

/** 剩返中文字（去走拉丁字母同數字），用嚟睇「英文夾雜」拉低咗幾多分 */
function cjkOnly(s) {
  return [...s.replace(/[^一-鿿]/g, '')];
}

const path = process.argv[2];
if (!path) {
  console.error('用法：node scripts/cer.mjs <captures.json>');
  process.exit(1);
}

const rows = JSON.parse(readFileSync(path, 'utf8'));
const scored = [];

for (const row of rows) {
  const ref = (row.ref ?? '').trim();
  const hyp = (row.transcript_raw ?? '').trim();
  if (!ref) continue; // 未填參考答案，跳過

  const r = normalize(ref);
  const h = normalize(hyp);
  const cer = r.length === 0 ? 0 : editDistance(r, h) / r.length;

  const rc = cjkOnly(ref);
  const hc = cjkOnly(hyp);
  const cerCjk = rc.length === 0 ? 0 : editDistance(rc, hc) / rc.length;

  scored.push({ id: row.id, chars: r.length, cer, cerCjk, provider: row.asr_provider });
}

if (scored.length === 0) {
  console.error('冇一行填咗 "ref"。逐段打返正確版本先再跑。');
  process.exit(1);
}

// 按字數加權（長段落應該影響大啲），唔係逐段平均
const totalChars = scored.reduce((s, x) => s + x.chars, 0);
const weighted = scored.reduce((s, x) => s + x.cer * x.chars, 0) / totalChars;
const weightedCjk = scored.reduce((s, x) => s + x.cerCjk * x.chars, 0) / totalChars;

console.log(`\n樣本：${scored.length} 段，共 ${totalChars} 字`);
console.log(`Provider：${[...new Set(scored.map((s) => s.provider))].join(', ')}\n`);

for (const s of scored) {
  const flag = s.cer > 0.15 ? ' ⚠️' : '';
  console.log(`  ${s.id.padEnd(20)} ${(s.cer * 100).toFixed(1).padStart(5)}%${flag}`);
}

console.log(`\n整體 CER：      ${(weighted * 100).toFixed(1)}%`);
console.log(`淨中文 CER：    ${(weightedCjk * 100).toFixed(1)}%`);
console.log(
  weighted < 0.15
    ? '\n✅ 過到 PRD 嘅 15% 標準\n'
    : '\n❌ 過唔到 15% 標準 —— 試下換 locale，或者接雲端 ASR（PRD §6[B]）\n',
);
