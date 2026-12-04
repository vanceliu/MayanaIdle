import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TalentTypeEditor } from '../TalentEditor';
import { useGameStore } from '../../stores/gameStore';
import { useTalentStore } from '../../stores/talentStore';
import type { TalentSlot, TalentSlotEntry, TalentSlotTier, TalentType } from '../../models/talent';

vi.mock('../../hooks/useEquipmentTemplates', () => ({
  useEquipmentTemplates: () => [],
}));

/**
 * @vitest-environment jsdom
 *
 * 天賦編輯器的多個動作（`51-auto-talent.md` § 51.3.0、§ 51.10）
 */
const TEMPLATE_ID = 'tpl-multi';

function slot(
  type: TalentType, tier: TalentSlotTier,
  conditions: (TalentSlotEntry | null)[], actions: (TalentSlotEntry | null)[],
): TalentSlot {
  return {
    id: 1, characterId: 1, tier, assignedType: type, templateId: TEMPLATE_ID, order: 0, enabled: true,
    conditions, action: actions[0] ?? null, extraActions: actions.slice(1),
  };
}

let addActionSlot: ReturnType<typeof vi.fn>;
let removeActionSlot: ReturnType<typeof vi.fn>;

function mount(s: TalentSlot) {
  addActionSlot = vi.fn(async () => {});
  removeActionSlot = vi.fn(async () => {});
  useTalentStore.setState({ characterId: 1, slots: [s], addActionSlot, removeActionSlot } as never);
  render(<TalentTypeEditor type={s.assignedType!} />);
}

beforeEach(() => {
  useGameStore.setState({ activeTemplateId: TEMPLATE_ID });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('天賦編輯器的多個動作', () => {
  it('T1、T2 與補給格顯示固定分配，沒有「＋ 動作槽」', () => {
    mount(slot('supply', 3, [null, null, null], [null]));
    expect(screen.getByText('固定')).toBeDefined();
    expect(screen.queryByText('＋ 動作槽')).toBeNull();
  });

  it('T3 戰鬥格顯示目前分配，動作之間以「否則」連接', () => {
    mount(slot('combat', 3, [null, null], [{ ruleId: 'normal_attack', params: null }, null]));
    expect(screen.getByText('2＋2')).toBeDefined();
    expect(screen.getAllByText('否則')).toHaveLength(1);
    expect(screen.getAllByText('＋ 動作')).toHaveLength(1);
  });

  it('最後一個條件槽是空的：直接改成動作槽，不跳確認', () => {
    const confirm = vi.spyOn(window, 'confirm');
    mount(slot('persistent', 3, [null, null, null], [null]));

    fireEvent.click(screen.getByText('＋ 動作槽'));

    expect(confirm).not.toHaveBeenCalled();
    expect(addActionSlot).toHaveBeenCalledWith(1);
  });

  it('最後一個條件槽有內容：確認後才改，取消就不改', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    mount(slot('persistent', 3, [null, null, { ruleId: 'hp_below', params: { value: 30 } }], [null]));

    fireEvent.click(screen.getByText('＋ 動作槽'));
    expect(addActionSlot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('＋ 動作槽'));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(addActionSlot).toHaveBeenCalledWith(1);
  });

  it('只剩 1 個條件槽時「＋ 動作槽」停用', () => {
    mount(slot('combat', 3, [null], [null, null, null]));
    expect((screen.getByText('＋ 動作槽') as HTMLButtonElement).disabled).toBe(true);
  });

  it('第 2 個以後的動作槽可以改回條件槽；有內容時先確認', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mount(slot('combat', 4, [null, null], [null, null, { ruleId: 'wait', params: null }]));

    const minus = screen.getAllByLabelText('改回條件槽');
    expect(minus).toHaveLength(2);

    fireEvent.click(minus[0]);
    expect(confirm).not.toHaveBeenCalled();
    expect(removeActionSlot).toHaveBeenLastCalledWith(1, 1);

    fireEvent.click(minus[1]);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(removeActionSlot).toHaveBeenLastCalledWith(1, 2);
  });

  it('安裝選單寫總格數；戰鬥、常駐的 T3 起標「可分配」，補給不標', () => {
    const spare = (id: number, tier: TalentSlotTier): TalentSlot => ({
      id, characterId: 1, tier, assignedType: null, templateId: null, order: null, enabled: true,
      conditions: [], action: null,
    });
    useTalentStore.setState({ characterId: 1, slots: [spare(11, 1), spare(12, 3)] } as never);
    const { unmount } = render(<TalentTypeEditor type="combat" />);
    fireEvent.click(screen.getByTitle('安裝天賦格到「戰鬥」'));
    expect(screen.getByText('共 2 格')).toBeDefined();
    expect(screen.getByText('共 4 格・可分配')).toBeDefined();
    unmount();

    render(<TalentTypeEditor type="supply" />);
    fireEvent.click(screen.getByTitle('安裝天賦格到「補給」'));
    expect(screen.getByText('共 4 格')).toBeDefined();
    expect(screen.queryByText(/可分配/)).toBeNull();
  });

  it('一定能執行的動作後面的動作標示排不到', () => {
    mount(slot('combat', 4, [null, null], [{ ruleId: 'normal_attack', params: null }, null, null]));
    expect(screen.getAllByLabelText('前面的動作一定能執行，這個永遠輪不到')).toHaveLength(2);
  });
});
