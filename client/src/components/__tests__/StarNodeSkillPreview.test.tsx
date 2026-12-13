/**
 * @vitest-environment jsdom
 *
 * 星盤技能節點的技能預覽（`56-star-chart.md` § 56.5）：顯示點下後的實際數值。
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { StarNodeSkillPreview } from '../StarNodeSkillPreview';
import { STAR_NODE_BY_ID } from '../../models/starChart';

afterEach(cleanup);

const preview = (nodeId: string, allocated: string[], classId: 'elf' | 'knight' | 'warrior' = 'elf') =>
  render(<StarNodeSkillPreview node={STAR_NODE_BY_ID.get(nodeId)!} classId={classId} allocated={new Set(allocated)} />).container;

describe('StarNodeSkillPreview', () => {
  it('火矢附魔點到 II：額外火傷 +10、持續 200 秒、冷卻 10s，變動數字標黃', () => {
    const el = preview('elf-m1-o1', ['elf-start', 'elf-m1-learn']);
    expect(el.textContent).toContain('火矢附魔(II)');
    expect(el.textContent).toContain('弓額外 +10 火傷害');
    expect(el.textContent).toContain('持續: 200 秒');
    expect(el.textContent).toContain('冷卻: 10s');
    expect(el.textContent).not.toContain('×');
    expect(el.querySelector('.stat-changed')).not.toBeNull();
  });

  it('盾擊點到 II：物理段依角色數值顯示數字、暈眩 1s', () => {
    const node = STAR_NODE_BY_ID.get('knight-m0-o1')!;
    const el = render(
      <StarNodeSkillPreview node={node} classId="knight" allocated={new Set(['knight-start'])} physicalOf={scale => Math.floor(150 * scale)} />,
    ).container;
    expect(el.textContent).toContain('威力: 32 + 90');
    expect(el.textContent).toContain('1s／持盾 2s');
  });

  it('沒有角色資料時物理段寫「物理傷害」；血濺咒殺點到 II 打 2 下、扣 20%', () => {
    expect(preview('knight-m0-o1', ['knight-start'], 'knight').textContent).toContain('威力: 32 + 物理傷害');
    const curse = preview('knight-m5-o1', ['knight-start'], 'knight').textContent;
    expect(curse).toContain('威力: 40');
    expect(curse).toContain('扣自身最大 HP 20%，對 4 格內隨機打 2 下');
  });

  it('分支線的等級節點：依分支那條線計等級（戰士怒氣分支第 1 個等級＝II）', () => {
    expect(preview('warrior-m1-rage1', ['warrior-start', 'warrior-m1-learn', 'warrior-m1-rage'], 'warrior').textContent).toContain('怒擊(II)');
    expect(preview('warrior-m1-rage2', ['warrior-start', 'warrior-m1-learn', 'warrior-m1-rage', 'warrior-m1-rage1'], 'warrior').textContent).toContain('怒擊(III)');
  });

  it('分支效果節點：預覽改寫後的技能（復仇之刃固定攻擊力，I 為 +15% 的 40%）；分支上的等級節點照分支算', () => {
    const head = preview('knight-m6-branch', ['knight-start', 'knight-m6-learn'], 'knight').textContent;
    expect(head).toContain('攻擊力 +6%');
    const lv = preview('knight-m6-branch2', ['knight-start', 'knight-m6-learn', 'knight-m6-branch', 'knight-m6-branch1'], 'knight').textContent;
    expect(lv).toContain('復仇之刃(III)');
    expect(lv).toContain('攻擊力 +15%');
  });

  it('分支首節點還沒點：分支上的等級節點預覽含路徑上的分支效果', () => {
    const lv = preview('knight-m6-branch1', ['knight-start', 'knight-m6-learn'], 'knight').textContent;
    expect(lv).toContain('復仇之刃(II)');
    expect(lv).not.toContain('依已損失血量');
  });

  it('與同一招已走的線衝突時不顯示', () => {
    expect(preview('knight-m6-branch', ['knight-start', 'knight-m6-learn', 'knight-m6-o1'], 'knight').textContent).toBe('');
  });

  it('非技能節點與他職業的技能節點不顯示', () => {
    expect(preview('elf-attack-p1', ['elf-start']).textContent).toBe('');
    expect(preview('knight-m0-o1', ['elf-start']).textContent).toBe('');
  });
});
