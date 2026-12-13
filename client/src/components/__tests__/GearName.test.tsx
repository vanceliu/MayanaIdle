// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { GearName } from '../common/GearName';
import { CORRUPTED_GEAR_SUFFIX } from '../../models/equipment';

/** 裝備名稱：腐化的 [腐] 紅色、損毀加標記（`46-sigil.md` § 46.15） */
describe('GearName', () => {
  it('一般裝備：名稱＋強化值，沒有紅色後綴', () => {
    const { container } = render(<GearName item={{ name: '秘銀護手', enhancement: 3 }} />);
    expect(container.textContent).toBe('秘銀護手 +3');
    expect(container.querySelector('.gear-corrupted-suffix')).toBeNull();
  });

  it('腐化裝備：[腐] 獨立成紅色片段，強化值接在後面', () => {
    const { container } = render(<GearName item={{ name: `秘銀護手(鍛)${CORRUPTED_GEAR_SUFFIX}`, enhancement: 2 }} />);
    expect(container.textContent).toBe(`秘銀護手(鍛)${CORRUPTED_GEAR_SUFFIX} +2`);
    expect(container.querySelector('.gear-corrupted-suffix')?.textContent).toBe(CORRUPTED_GEAR_SUFFIX);
  });

  it('只有名稱字串時也上色；不顯示強化值時不接 +N', () => {
    const { container } = render(<GearName item={{ name: `護手${CORRUPTED_GEAR_SUFFIX}`, enhancement: 5 }} showEnhancement={false} />);
    expect(container.textContent).toBe(`護手${CORRUPTED_GEAR_SUFFIX}`);
  });

  it('損毀裝備加「損毀」標記', () => {
    const { container } = render(<GearName item={{ name: `護手${CORRUPTED_GEAR_SUFFIX}`, isDestroyed: true }} />);
    expect(container.querySelector('.gear-destroyed-tag')?.textContent).toBe('損毀');
  });
});
