/**
 * 候選產圖流程的純邏輯（`38-map-control.md` § 38.9「候選產圖」）：
 * 原始 prompt → 文字模型擴寫成正負面 → 產多張候選 → 機械檢查＋文字模型看圖評分 → 排名。
 */
import { textWorkflow, zImageWorkflow } from './comfyClient.mjs';
import { MONSTER_RAW, processMonster } from './monsterPostprocess.mjs';
import { monsterPrompt } from './monsterJobs.mjs';
import { cropToContent, keyOutBackground, removeSpecks } from './postprocess.mjs';
import { objectPrompt, texturePrompt } from './tileJobs.mjs';
import { RAW_SIZE } from './tileSpec.mjs';

/** 素材類型：原始 prompt 沿用既有產圖清單的模板；free 為使用者自寫的完整 prompt */
export const PIPELINE_KINDS = {
  monster: { ...MONSTER_RAW, prompt: ({ subject, body = 'creature' }) => monsterPrompt(subject, body) },
  object: { width: RAW_SIZE, height: RAW_SIZE, prompt: ({ subject, background }) => objectPrompt(subject, background) },
  texture: { width: RAW_SIZE, height: RAW_SIZE, prompt: ({ subject }) => texturePrompt(subject) },
  free: { width: RAW_SIZE, height: RAW_SIZE, prompt: ({ subject }) => subject },
};

/** 擴寫指令：保留所有要求、正面只寫看得到的、排除詞移到負面 */
export function expansionRequest(rawPrompt) {
  return [
    'You rewrite an image-generation prompt for a diffusion model into a positive prompt and a negative prompt.',
    'Rules:',
    '1. Keep every requirement of the input: the subject, every named feature and color, the number, order and facing of views, the layout, the background color and the art style. Do not drop or weaken any of them.',
    '2. The positive prompt states only what should be visible. Rewrite each requirement as a concrete visual description (shape, color, position, size relative to the body). Do not add features, props or scenery that the input does not ask for.',
    '3. Every exclusion in the input ("no X", "not X", "without X") goes into the negative prompt as the plain term "X" and never appears in the positive prompt.',
    '4. The negative prompt is a comma-separated list of short terms.',
    '5. Write in English. Reply with only a JSON object: {"positive": "...", "negative": "..."}',
    '',
    'Input prompt:',
    rawPrompt,
  ].join('\n');
}

/** 評分指令：把 prompt 拆成逐項要求逐項判定，另給畫風分；指定的純色底不算缺失 */
export function judgeRequest(rawPrompt) {
  return [
    'You check a generated image against the prompt it was made from.',
    'Prompt:',
    rawPrompt,
    '',
    'Step 1: split the prompt into its individual visual requirements: each subject feature and color, the pose, each view and its facing, the layout, and each exclusion such as "no shadow".',
    'Step 2: look at the image and decide for each requirement whether it is met. Be strict: a requirement that is only partly met is not met.',
    'Step 3: score the art style from 0 to 10 against the style named in the prompt.',
    'The solid background color asked for in the prompt is intended.',
    'Reply with only a JSON object: {"checks": [{"requirement": "<short>", "met": true}], "style": <0-10>}',
  ].join('\n');
}

/** 取出回覆中的第一個 JSON 物件（容許前後文字與 ``` 區塊） */
export function parseJsonReply(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`回覆不是 JSON：${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1));
}

/** 擴寫回覆 → { positive, negative } */
export function parseExpansion(text) {
  const { positive, negative = '' } = parseJsonReply(text);
  if (typeof positive !== 'string' || positive.trim() === '') throw new Error(`擴寫缺 positive：${text.slice(0, 200)}`);
  return { positive: positive.trim(), negative: String(negative).trim() };
}

/** 評分回覆 → { subject, style, missing }：subject＝達成項目比例 × 10（取到小數一位），style 夾在 0～10，missing＝未達成項目 */
export function parseJudgement(text) {
  const reply = parseJsonReply(text);
  const checks = Array.isArray(reply.checks) ? reply.checks : [];
  if (checks.length === 0) throw new Error(`評分缺 checks：${text.slice(0, 200)}`);
  const met = checks.filter(check => check.met === true).length;
  return {
    subject: Math.round((met / checks.length) * 100) / 10,
    style: Math.min(10, Math.max(0, Math.round(Number(reply.style) || 0))),
    missing: checks.filter(check => check.met !== true).map(check => String(check.requirement)).join('; '),
  };
}

/** 機械檢查：monster 須切得出三視圖；object 須鍵得出背景且有內容；其餘不檢查 */
export function checkCandidate(kind, raw) {
  try {
    if (kind === 'monster') processMonster(raw, { legs: 'keep' });
    if (kind === 'object') {
      const content = cropToContent(removeSpecks(keyOutBackground(raw)));
      if (content.width === raw.width && content.height === raw.height) throw new Error('背景沒有鍵出');
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

/** 排名：通過機械檢查優先，再依 subject＋style 由高到低，同分 seed 小者在前 */
export function rankCandidates(candidates) {
  const total = c => (c.judgement ? c.judgement.subject + c.judgement.style : -1);
  return [...candidates].sort((a, b) => Number(b.check.ok) - Number(a.check.ok) || total(b) - total(a) || a.seed - b.seed);
}

/** 網頁介面用的 prompt 佔位字：介面上的指令文字含此字串，由「需求」節點的內容取代 */
export const UI_REQUEST_PLACEHOLDER = '{request}';

/**
 * 網頁介面用的單張流程（API 格式，拖進 ComfyUI 即可開啟）：需求 → 擴寫 → 產圖 → 逐項評分（PreviewAny 顯示）。
 * 擴寫回覆先去掉 ``` 區塊標記再取 JSON 欄位。
 */
export function uiWorkflow({ engine, width, height, request = '' }) {
  const workflow = zImageWorkflow({ prompt: '', width, height, seed: 1, engine, prefix: 'mayana-ui' });
  const text = textWorkflow({ prompt: '' });
  const generate = text.generate.inputs;
  const strip = (id, source, find) => ({ [id]: { class_type: 'StringReplace', inputs: { string: [source, 0], find, replace: '' } } });
  Object.assign(workflow, {
    request: { class_type: 'PrimitiveStringMultiline', inputs: { value: request } },
    expandTemplate: { class_type: 'PrimitiveStringMultiline', inputs: { value: expansionRequest(UI_REQUEST_PLACEHOLDER) } },
    expandPrompt: { class_type: 'StringReplace', inputs: { string: ['expandTemplate', 0], find: UI_REQUEST_PLACEHOLDER, replace: ['request', 0] } },
    textClip: text.clip,
    expand: { class_type: 'TextGenerateV2', inputs: { ...generate, clip: ['textClip', 0], prompt: ['expandPrompt', 0] } },
    ...strip('expandFenceOpen', 'expand', '```json'),
    ...strip('expandFenceClose', 'expandFenceOpen', '```'),
    positiveText: { class_type: 'JsonExtractString', inputs: { json_string: ['expandFenceClose', 0], key: 'positive' } },
    negativeText: { class_type: 'JsonExtractString', inputs: { json_string: ['expandFenceClose', 0], key: 'negative' } },
    judgeTemplate: { class_type: 'PrimitiveStringMultiline', inputs: { value: judgeRequest(UI_REQUEST_PLACEHOLDER) } },
    judgePrompt: { class_type: 'StringReplace', inputs: { string: ['judgeTemplate', 0], find: UI_REQUEST_PLACEHOLDER, replace: ['request', 0] } },
    judge: { class_type: 'TextGenerateV2', inputs: { ...generate, clip: ['textClip', 0], prompt: ['judgePrompt', 0], 'images.image1': ['decode', 0] } },
    judgeOutput: { class_type: 'PreviewAny', inputs: { source: ['judge', 0] } },
    promptOutput: { class_type: 'PreviewAny', inputs: { source: ['expandFenceClose', 0] } },
  });
  workflow.pos.inputs.text = ['positiveText', 0];
  if (workflow.neg.class_type === 'CLIPTextEncode') workflow.neg.inputs.text = ['negativeText', 0];
  return workflow;
}

const escapeHtml = text => String(text).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

/** 對照頁：依排名列出候選，前 top 名加框 */
export function contactSheetHtml({ name, rawPrompt, positive, negative, engine, ranked, top }) {
  const cards = ranked.map((c, i) => `
    <figure class="${i < top ? 'top' : ''}${c.check.ok ? '' : ' fail'}">
      <img src="${c.seed}.png" loading="lazy">
      <figcaption>#${i + 1} seed ${c.seed}${c.judgement ? ` · 描述 ${c.judgement.subject} · 畫風 ${c.judgement.style}` : ''}
        ${c.check.ok ? '' : `<br>檢查失敗：${escapeHtml(c.check.reason)}`}
        ${c.judgement?.missing ? `<br>缺：${escapeHtml(c.judgement.missing)}` : ''}</figcaption>
    </figure>`).join('');
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>${escapeHtml(name)} 候選</title>
<style>
  body { margin: 16px; font: 14px/1.5 system-ui, sans-serif; background: #1b1b1b; color: #ddd; }
  details { margin-bottom: 12px; } pre { white-space: pre-wrap; background: #262626; padding: 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; }
  figure { margin: 0; padding: 6px; background: #262626; border: 3px solid transparent; }
  figure.top { border-color: #e0b040; } figure.fail { opacity: .45; }
  img { width: 100%; display: block; }
</style></head><body>
<h1>${escapeHtml(name)}（${escapeHtml(engine)}，${ranked.length} 張）</h1>
<details><summary>prompt</summary><pre>原始：${escapeHtml(rawPrompt)}</pre><pre>正面：${escapeHtml(positive)}</pre><pre>負面：${escapeHtml(negative)}</pre></details>
<div class="grid">${cards}</div>
</body></html>
`;
}
