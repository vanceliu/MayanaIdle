/**
 * 產生 `src/models/starBoardLayout.generated.ts`：共通盤 `relaxLayout()` 的排版結果與輸入指紋。
 * 星盤節點、連線或排版演算法改動後執行；`starBoardLayout.test.ts` 會檢查是否過期。
 *
 * 用法：cd client && npx vite-node scripts/generateStarLayout.mts
 */
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeCommonStarLayout } from '../src/models/starBoardV2';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../src/models/starBoardLayout.generated.ts');

const { key, positions } = computeCommonStarLayout();
const rows: string[] = [];
for (let i = 0; i < positions.length; i += 20) rows.push(`    ${positions.slice(i, i + 20).join(', ')},`);
writeFileSync(OUT, `/** 由 \`scripts/generateStarLayout.mts\` 產生，勿手改：共通盤排版後座標（依節點順序 x, y 交錯）與排版輸入指紋 */
export const STAR_COMMON_LAYOUT: { key: string; positions: readonly number[] } = {
  key: '${key}',
  positions: [
${rows.join('\n')}
  ],
};
`);
console.log(`已寫入 ${OUT}：指紋 ${key}，${positions.length / 2} 個節點`);
