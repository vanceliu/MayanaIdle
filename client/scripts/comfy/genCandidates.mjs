/**
 * 候選產圖（`38-map-control.md` § 38.9「候選產圖」）：擴寫 prompt → 產多張候選 → 機械檢查＋評分 → 排名對照頁。
 *
 *   node scripts/comfy/genCandidates.mjs --name <name> --kind <monster|object|texture|free> --subject "<描述>" [選項]
 *
 * --body <beast|humanoid|creature|custom>   monster 體型模板（預設 creature）
 * --background "<底色描述>"                 object 底色（預設洋紅）
 * --width / --height                        覆寫原圖尺寸
 * --engine <turbo|base>                     產圖引擎（預設 base；有 --control 時預設 turbo）
 * --count / --seed / --top                  候選張數、起始 seed、對照頁標出的前幾名
 * --raw                                     不擴寫，原始 prompt 直接產
 * --init <png> [--denoise]                  img2img 底圖與強度
 * --control <png> [--control-strength] [--canny]   結構控制圖（只配 turbo）；--canny 先抽邊緣
 *
 * 輸出：assets-src/ai-candidates/<name>/（<seed>.png、report.json、index.html）
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { queueWorkflow, runText, textWorkflow, uploadImage, waitForImages, waitForText, zImageWorkflow } from './comfyClient.mjs';
import { BASE_DENOISE } from './monsterJobs.mjs';
import {
  PIPELINE_KINDS, checkCandidate, contactSheetHtml, expansionRequest, judgeRequest, parseExpansion, parseJudgement, rankCandidates,
} from './pipeline.mjs';
import { decodePng } from './postprocess.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets-src', 'ai-candidates');

/** 候選預設值 */
const DEFAULTS = { count: 8, seed: 1, top: 3, controlStrength: 0.6 };

const { values } = parseArgs({
  options: {
    name: { type: 'string' }, kind: { type: 'string' }, subject: { type: 'string' },
    body: { type: 'string' }, background: { type: 'string' }, width: { type: 'string' }, height: { type: 'string' },
    engine: { type: 'string' },
    count: { type: 'string', default: String(DEFAULTS.count) },
    seed: { type: 'string', default: String(DEFAULTS.seed) },
    top: { type: 'string', default: String(DEFAULTS.top) },
    raw: { type: 'boolean', default: false },
    init: { type: 'string' }, denoise: { type: 'string', default: String(BASE_DENOISE) },
    control: { type: 'string' }, 'control-strength': { type: 'string', default: String(DEFAULTS.controlStrength) },
    canny: { type: 'boolean', default: false },
  },
});
const kind = PIPELINE_KINDS[values.kind];
if (!values.name || !kind || !values.subject) {
  console.error(`必填 --name、--kind（${Object.keys(PIPELINE_KINDS).join('／')}）、--subject`);
  process.exit(1);
}

const engine = values.engine ?? (values.control ? 'turbo' : 'base');
const outDir = join(ROOT, values.name);
mkdirSync(outDir, { recursive: true });
const count = Number(values.count);
const firstSeed = Number(values.seed);
const top = Number(values.top);
const width = Number(values.width ?? kind.width);
const height = Number(values.height ?? kind.height);
const startedAt = Date.now();
const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(0)}s`;

const rawPrompt = kind.prompt({ subject: values.subject, body: values.body, background: values.background });
const { positive, negative } = values.raw
  ? { positive: rawPrompt, negative: '' }
  : parseExpansion(await runText(textWorkflow({ prompt: expansionRequest(rawPrompt) })));
console.log(`[${elapsed()}] prompt 就緒${values.raw ? '（未擴寫）' : ''}`);

const image = values.init && await uploadImage(readFileSync(values.init), `mayana-cand-${values.name}-init.png`);
const control = values.control && await uploadImage(readFileSync(values.control), `mayana-cand-${values.name}-control.png`);
const seeds = Array.from({ length: count }, (_, i) => firstSeed + i);
const generations = [];
for (const seed of seeds) {
  generations.push(await queueWorkflow(zImageWorkflow({
    prompt: positive, negative, width, height, seed, engine, prefix: `mayana-cand-${values.name}`,
    image, denoise: image ? Number(values.denoise) : 1,
    control, controlStrength: Number(values['control-strength']), canny: values.canny,
  })));
}
const candidates = [];
for (const [i, promptId] of generations.entries()) {
  const [buffer] = await waitForImages(promptId);
  writeFileSync(join(outDir, `${seeds[i]}.png`), buffer);
  candidates.push({ seed: seeds[i], buffer, check: checkCandidate(values.kind, decodePng(buffer)) });
}
console.log(`[${elapsed()}] ${count} 張候選完成，${candidates.filter(c => c.check.ok).length} 張通過機械檢查`);

const judgeRuns = [];
for (const candidate of candidates) {
  const uploaded = await uploadImage(candidate.buffer, `mayana-cand-${values.name}-${candidate.seed}.png`);
  judgeRuns.push(await queueWorkflow(textWorkflow({ prompt: judgeRequest(rawPrompt), images: [uploaded], maxLength: 1024 })));
}
for (const [i, promptId] of judgeRuns.entries()) {
  try {
    candidates[i].judgement = parseJudgement(await waitForText(promptId));
  } catch (error) {
    console.warn(`seed ${candidates[i].seed} 評分失敗：${error.message}`);
  }
}

const ranked = rankCandidates(candidates).map(({ buffer, ...rest }) => rest);
const report = {
  name: values.name, kind: values.kind, engine, width, height, rawPrompt, positive, negative,
  init: values.init, denoise: image ? Number(values.denoise) : undefined,
  control: values.control, controlStrength: control ? Number(values['control-strength']) : undefined, canny: control ? values.canny : undefined,
  seconds: Math.round((Date.now() - startedAt) / 1000), ranked,
};
writeFileSync(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(join(outDir, 'index.html'), contactSheetHtml({ name: values.name, rawPrompt, positive, negative, engine, ranked, top }));
console.log(`[${elapsed()}] 前 ${top} 名：${ranked.slice(0, top).map(c => `seed ${c.seed}（${c.judgement ? c.judgement.subject + c.judgement.style : '—'}）`).join('、')}`);
console.log(join(outDir, 'index.html'));
