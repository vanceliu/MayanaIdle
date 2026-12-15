// @vitest-environment jsdom
/**
 * 裝備 tooltip 按住 Ctrl+Alt 在詞綴下方顯示敘述（`34-ui-guidelines.md` § 34.2）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { EquipmentDetail } from '../EquipmentInfo';
import { useGameStore } from '../../stores/gameStore';
import { resetTooltipKeyMode } from '../../hooks/useTooltipKeyMode';
import { AFFIX_DEFINITIONS, SPECIAL_AFFIX_DEFINITIONS, getAffixDetail } from '../../models/affix';
import { ABILITY_DETAIL } from '../../models/ability';
import { UNIQUE_AFFIX_DETAIL } from '../../models/uniqueAffix';
import type { EquipmentInstance } from '../../models/equipment';

vi.mock('../GameIcon', () => ({
  GameIcon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`}>icon</span>,
}));

function sword(): EquipmentInstance {
  return {
    id: 1, templateId: 1019, name: '終焉之刃', type: 'sword', slot: 'rightHand', isTwoHanded: false,
    smallMonsterDamage: 19, largeMonsterDamage: 18, quality: 10, enhancement: 0,
    affixes: [{ type: 'max_hp', tier: 7, value: 190 }, { type: 'heal_effect', tier: 3, value: 5 }],
    ownerId: 1, equipped: true,
    ability: { type: 'bonus_damage', params: { chance: 8, damage: 12 } },
    uniqueAffix: { type: 'hit_heal', value: 18 },
  } as EquipmentInstance;
}

const details = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.equip-detail-affix-detail')).map(e => e.textContent);
const ctrlAlt = () => fireEvent.keyDown(window, { key: 'Control', altKey: true, ctrlKey: true });

beforeEach(() => {
  resetTooltipKeyMode();
  useGameStore.setState({ character: null, activeEffects: [], equippedGear: {} });
});

describe('詞綴敘述資料', () => {
  it('每種一般與特殊詞綴都有敘述', () => {
    for (const d of [...AFFIX_DEFINITIONS, ...SPECIAL_AFFIX_DEFINITIONS]) expect(d.detail, d.type).toBeTruthy();
  });
});

describe('裝備 tooltip Ctrl+Alt 詞綴敘述', () => {
  it('不按與只按 Alt 都不顯示敘述', () => {
    const { container } = render(<EquipmentDetail item={sword()} />);
    expect(details(container)).toEqual([]);
    act(() => { fireEvent.keyDown(window, { key: 'Alt', altKey: true }); });
    expect(details(container)).toEqual([]);
  });

  it('按住 Ctrl+Alt：每條詞綴下方加敘述，不顯示數值區間；詞綴行照舊', () => {
    const { container } = render(<EquipmentDetail item={sword()} />);
    act(() => { ctrlAlt(); });
    expect(details(container)).toEqual([
      ABILITY_DETAIL, UNIQUE_AFFIX_DETAIL, getAffixDetail('max_hp'), getAffixDetail('heal_effect'),
    ]);
    expect(container.querySelectorAll('.stat-range')).toHaveLength(0);
    expect(container.textContent).toContain('最大 HP +209 (T7)');
  });

  it('放開 Ctrl 回到 Alt 區間，放開全部即收起', () => {
    const { container } = render(<EquipmentDetail item={sword()} />);
    act(() => { ctrlAlt(); });
    act(() => { fireEvent.keyUp(window, { key: 'Control', altKey: true, ctrlKey: false }); });
    expect(details(container)).toEqual([]);
    expect(container.querySelectorAll('.stat-range').length).toBeGreaterThan(0);
    act(() => { fireEvent.keyUp(window, { key: 'Alt' }); });
    expect(container.querySelectorAll('.stat-range')).toHaveLength(0);
  });

  it('compact 不顯示敘述', () => {
    const { container } = render(<EquipmentDetail item={sword()} compact />);
    act(() => { ctrlAlt(); });
    expect(details(container)).toEqual([]);
  });
});
