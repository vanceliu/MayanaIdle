/**
 * 匯出網頁介面用的候選產圖流程（`38-map-control.md` § 38.9「候選產圖」），每個引擎一份，拖進 ComfyUI 即可開啟。
 *
 *   node scripts/comfy/exportUiWorkflows.mjs
 *
 * 輸出：scripts/comfy/ui/mayana-<engine>.json（API 格式，1024×1024）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINES } from './comfyClient.mjs';
import { PIPELINE_KINDS, uiWorkflow } from './pipeline.mjs';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'ui');
const { width, height } = PIPELINE_KINDS.free;
const request = 'a stocky dwarf warrior leaping forward in mid-air, swinging a double-bladed battle axe over his head with both hands, simple hand-painted 2D game sprite, RimWorld art style, thick dark outline, flat cel shading, muted natural colors, isolated on a pure flat magenta (#FF00FF) background, no ground, no shadow, not pixel art';

mkdirSync(OUT_DIR, { recursive: true });
for (const engine of Object.keys(ENGINES)) {
  const path = join(OUT_DIR, `mayana-${engine}.json`);
  writeFileSync(path, `${JSON.stringify(uiWorkflow({ engine, width, height, request }), null, 2)}\n`);
  console.log(path);
}
