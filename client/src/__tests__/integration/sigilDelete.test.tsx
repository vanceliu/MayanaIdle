/**
 * 刪除印記與印記狀態（`46-sigil.md` § 46.2、§ 46.14）——
 * store 刪一條佔洞的詞綴（封印除外）、洞數不變、扣 1 個印記；停用的印記不受理、不扣印記。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useGameStore } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { loadTemplateCache, resolveEquipment } from '../../systems/templateSync';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import type { EquipmentInstance } from '../../models/equipment';
import type { Affix } from '../../models/affix';
import { getSigilDefinition, type SigilType } from '../../models/sigil';
import { makeBagItem, getBagItemAmount } from '../../models/bagItem';

/** 上衣：池內有特殊詞綴（`07-affix.md` § 7.10.1）；實例不帶 `isCraftedGear`，視同掉落品 */
const TEMPLATE = EQUIPMENT_SEEDS.find(t => t.slot === 'shirt')!;

const SPECIAL: Affix = { type: 'immune_poison', tier: 0, value: 0 };
const SEALED: Affix = { type: 'max_mp', tier: 5, value: 30, sealed: true };
const NORMAL: Affix = { type: 'max_hp', tier: 4, value: 55 };

const character = () => ({
  name: 'T', className: 'knight', level: 60, exp: 0, expToNext: 1, hp: 1, maxHp: 1, mp: 1, maxMp: 1,
  baseAttributes: { STR: 1, AGI: 1, VIT: 1, SPI: 1, INT: 1, CHA: 1 },
  bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
  gold: 1000, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
  currentFloor: null, skills: [], unspentAttributePoints: 0, areaEnteredAt: 0, createdAt: 0, userId: 1, id: 1,
}) as never;

function setup(affixes: Affix[], sigils: SigilType[]) {
  const item = resolveEquipment({
    id: 7, templateId: TEMPLATE.id!, name: TEMPLATE.name, type: TEMPLATE.type, slot: TEMPLATE.slot,
    isTwoHanded: TEMPLATE.isTwoHanded, quality: 0, enhancement: 0, affixes, affixSlots: 4,
    ownerId: 1, equipped: false,
  } as EquipmentInstance);
  useGameStore.setState({
    character: character(),
    bagItems: sigils.map(t => makeBagItem(getSigilDefinition(t).itemId, 2)!),
    inventory: [item],
    equippedGear: {},
  });
}

const held = (type: SigilType) => getBagItemAmount(useGameStore.getState().bagItems, getSigilDefinition(type).itemId);
const apply = (type: SigilType) => useGameStore.getState().applySigil(7, type, null) as { ok: boolean; message: string };

beforeEach(async () => {
  resetTestDb();
  await loadTemplateCache();
});

describe('刪除印記（store）', () => {
  it('特殊詞綴也刪得掉：封印詞綴保留、洞數不變、扣 1 個', () => {
    setup([SPECIAL, SEALED], ['delete']);
    const res = apply('delete');
    expect(res.ok).toBe(true);
    const item = useGameStore.getState().inventory[0];
    expect(item.affixes).toEqual([SEALED]);
    expect(item.affixSlots).toBe(4);
    expect(held('delete')).toBe(1);
  });

  it('只剩封印詞綴：不受理、不扣印記', () => {
    setup([SEALED], ['delete']);
    expect(apply('delete')).toEqual({ ok: false, message: '沒有可以刪除的詞綴' });
    expect(useGameStore.getState().inventory[0].affixes).toEqual([SEALED]);
    expect(held('delete')).toBe(2);
  });
});

describe('停用的印記（store）', () => {
  it.each([
    ['sting', '刺針印記已停用'],
  ] as const)('%s：不受理、不扣印記、詞綴不變', (type, message) => {
    setup([NORMAL], [type]);
    const res = useGameStore.getState().applySigil(7, type, 0) as { ok: boolean; message: string };
    expect(res).toEqual({ ok: false, message });
    expect(useGameStore.getState().inventory[0].affixes).toEqual([NORMAL]);
    expect(held(type)).toBe(2);
  });
});
