// @vitest-environment jsdom
/**
 * 印記師的刪除印記與腐化印記（`46-sigil.md` § 46.14、§ 46.15、`13-town.md` § 13.13.1）——
 * 確認訊息、刪除候選標示、(鍛) 可腐化、腐化後名稱的紅色 [腐] 與按鈕旁不放文字。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useGameStore } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { loadTemplateCache, resolveEquipment } from '../../systems/templateSync';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import { CORRUPTED_GEAR_SUFFIX, type EquipmentInstance } from '../../models/equipment';
import type { Affix } from '../../models/affix';
import { getSigilDefinition, type SigilType } from '../../models/sigil';
import { makeBagItem, getBagItemAmount } from '../../models/bagItem';
import { SigilMaster } from '../../components/town/SigilMaster';
import { createSeededSource, reseed, setRandomSource } from '../../core/rng';

vi.mock('../../components/GameIcon', () => ({
  GameIcon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`}>icon</span>,
}));

const SHIRT = EQUIPMENT_SEEDS.find(t => t.slot === 'shirt')!;
const SPECIAL: Affix = { type: 'immune_poison', tier: 0, value: 0 };
const HP: Affix = { type: 'max_hp', tier: 4, value: 55 };
const SEALED: Affix = { type: 'max_mp', tier: 5, value: 30, sealed: true };

function gear(over: Partial<EquipmentInstance> = {}): EquipmentInstance {
  return resolveEquipment({
    id: 7, templateId: SHIRT.id!, name: SHIRT.name, type: SHIRT.type, slot: SHIRT.slot,
    isTwoHanded: SHIRT.isTwoHanded, quality: 0, enhancement: 0, affixes: [SPECIAL, HP, SEALED], affixSlots: 4,
    ownerId: 1, equipped: false, ...over,
  } as EquipmentInstance);
}

function setup(item: EquipmentInstance) {
  useGameStore.setState({
    character: {
      name: 'T', className: 'knight', level: 60, exp: 0, expToNext: 1, hp: 1, maxHp: 1, mp: 1, maxMp: 1,
      baseAttributes: { STR: 1, AGI: 1, VIT: 1, SPI: 1, INT: 1, CHA: 1 },
      bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
      gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
      currentFloor: null, skills: [], unspentAttributePoints: 0, areaEnteredAt: 0, createdAt: 0, userId: 1, id: 1,
    } as never,
    bagItems: (['delete', 'corrupt'] as SigilType[]).map(t => makeBagItem(getSigilDefinition(t).itemId, 2)!),
    inventory: [item],
    equippedGear: {},
  });
  render(<SigilMaster />);
}

const pickSigil = (name: string) => fireEvent.click(screen.getByText(new RegExp(`^⚠?\\s*${name}`)));
const applyBtn = (name: string) => screen.getByRole('button', { name: `使用${name}` }) as HTMLButtonElement;
const held = (type: SigilType) => getBagItemAmount(useGameStore.getState().bagItems, getSigilDefinition(type).itemId);

beforeEach(async () => {
  resetTestDb();
  await loadTemplateCache();
});
afterEach(() => { vi.restoreAllMocks(); reseed(1); });

describe('刪除印記', () => {
  it('可能被刪的詞綴加框，封印詞綴不加；取消確認就不動', () => {
    setup(gear());
    pickSigil('刪除印記');
    const rows = [...document.querySelectorAll('.sigil-affix-row')];
    const candidate = (label: string) => rows.find(r => r.textContent?.includes(label))!.classList.contains('is-delete-candidate');
    expect(candidate('毒免疫')).toBe(true);
    expect(candidate('最大 HP')).toBe(true);
    expect(candidate('(封)')).toBe(false);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(applyBtn('刪除印記'));
    expect(confirm.mock.calls[0][0]).toContain('從以下 2 條隨機刪除 1 條');
    expect(held('delete')).toBe(2);
  });

  it('確認後刪一條，扣 1 個', async () => {
    setup(gear());
    pickSigil('刪除印記');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(applyBtn('刪除印記'));
    await waitFor(() => expect(held('delete')).toBe(1));
    expect(useGameStore.getState().inventory[0].affixes).toHaveLength(2);
  });
});

describe('腐化印記', () => {
  it('(鍛) 製作品可以腐化；確認訊息不列機率', () => {
    setup(gear({ isCraftedGear: true }));
    pickSigil('腐化印記');
    expect(applyBtn('腐化印記').disabled).toBe(false);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(applyBtn('腐化印記'));
    expect(confirm.mock.calls[0][0]).toContain('腐化後不能再使用任何印記');
    expect(confirm.mock.calls[0][0]).not.toContain('%');
    expect(held('corrupt')).toBe(2);
  });

  it('腐化後：名稱接紅色 [腐]、按鈕旁不放文字、所有印記不能再用', async () => {
    setup(gear());
    pickSigil('腐化印記');
    const rest = createSeededSource(7);
    let first = true;
    // 第一個擲值 0.3 落在「品質重抽」
    setRandomSource(() => (first ? ((first = false), 0.3) : rest()));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(applyBtn('腐化印記'));
    await waitFor(() => expect(useGameStore.getState().inventory[0].isCorrupted).toBe(true));
    expect(useGameStore.getState().inventory[0].name).toBe(`${SHIRT.name}${CORRUPTED_GEAR_SUFFIX}`);

    const suffixes = [...document.querySelectorAll('.gear-corrupted-suffix')];
    expect(suffixes.length).toBeGreaterThan(0);
    expect(suffixes.every(el => el.textContent === CORRUPTED_GEAR_SUFFIX)).toBe(true);
    expect(document.querySelector('.sigil-footer-msg')!.textContent).toBe('');
    expect(applyBtn('腐化印記').disabled).toBe(true);
    pickSigil('刪除印記');
    expect(applyBtn('刪除印記').disabled).toBe(true);
  });

  it('損毀裝備顯示「損毀」標記', () => {
    setup(gear({ isCorrupted: true, isDestroyed: true }));
    expect(document.querySelector('.gear-destroyed-tag')?.textContent).toBe('損毀');
  });
});
