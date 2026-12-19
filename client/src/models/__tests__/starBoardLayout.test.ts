/** 共通盤排版存檔（`starBoardLayout.generated.ts`）須對應目前的共通盤；只比對指紋，不重新排版 */
import { describe, it, expect } from 'vitest';
import { isCommonStarLayoutCurrent } from '../starBoardV2';

describe('共通盤排版存檔', () => {
  it('與目前的共通盤一致（過期時執行 `npx vite-node scripts/generateStarLayout.mts`）', () => {
    expect(isCommonStarLayoutCurrent()).toBe(true);
  });
});
