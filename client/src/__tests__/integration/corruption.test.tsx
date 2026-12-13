/**
 * 腐化印記與損毀裝備（`46-sigil.md` § 46.15）——
 * store 套用腐化、名稱加 [腐]、之後不能再用印記；損毀時卸下、不可裝備／拆解／強化／技能更換，只能賣 100G。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useGameStore, type SigilApplyResult } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { loadTemplateCache, resolveEquipment } from '../../systems/templateSync';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import {
  CORRUPTED_GEAR_SUFFIX, CRAFTED_GEAR_SUFFIX, DESTROYED_GEAR_SELL_PRICE, type EquipmentInstance,
} from '../../models/equipment';
import type { Affix } from '../../models/affix';
import { CORRUPTED_GEAR_SIGIL_REASON, getSigilDefinition, type SigilType } from '../../models/sigil';
import { makeBagItem, getBagItemAmount } from '../../models/bagItem';
import { getCrystalApplyBlock } from '../../models/abilityCrystal';
import { isEnhanceable } from '../../systems/enhanceScroll';
import { getDismantleOutcome } from '../../systems/crafting';
import { getTemplateById } from '../../systems/templateSync';
import { createSeededSource, reseed, setRandomSource } from '../../core/rng';

const GLOVES = EQUIPMENT_SEEDS.find(t => t.slot === 'gloves' && t.tier === 5)!;
const SHOP = EQUIPMENT_SEEDS.find(t => t.slot === 'gloves' && t.acquireType === 'shop')!;
const AFFIXES: Affix[] = [{ type: 'crit_rate', tier: 4, value: 9 }, { type: 'max_hp', tier: 3, value: 40 }];
/** 效果類別的擲值：品質重抽 0.3、損毀 0.95 */
const QUALITY = 0.3;
const DESTROY = 0.95;

function sequence(values: number[]) {
  const rest = createSeededSource(7);
  let i = 0;
  setRandomSource(() => (i < values.length ? values[i++] : rest()));
}

const character = (gold = 0) => ({
  name: 'T', className: 'knight', level: 60, exp: 0, expToNext: 1, hp: 1, maxHp: 1, mp: 1, maxMp: 1,
  baseAttributes: { STR: 1, AGI: 1, VIT: 1, SPI: 1, INT: 1, CHA: 1 },
  bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
  gold, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
  currentFloor: null, skills: [], unspentAttributePoints: 0, areaEnteredAt: 0, createdAt: 0, userId: 1, id: 1,
}) as never;

function gear(over: Partial<EquipmentInstance> = {}, template = GLOVES): EquipmentInstance {
  return resolveEquipment({
    id: 7, templateId: template.id!, name: template.name, type: template.type, slot: template.slot,
    isTwoHanded: template.isTwoHanded, quality: 0, enhancement: 0, affixes: AFFIXES, affixSlots: 4,
    ownerId: 1, equipped: false, ...over,
  } as EquipmentInstance);
}

function setup(item: EquipmentInstance, worn = false) {
  useGameStore.setState({
    character: character(),
    bagItems: (['corrupt', 'chaos', 'temper'] as SigilType[]).map(t => makeBagItem(getSigilDefinition(t).itemId, 3)!),
    inventory: worn ? [] : [item],
    equippedGear: worn ? { gloves: { ...item, equipped: true } } : {},
  });
}

const state = () => useGameStore.getState();
const corrupt = () => state().applySigil(7, 'corrupt', null) as SigilApplyResult;
const held = (type: SigilType) => getBagItemAmount(state().bagItems, getSigilDefinition(type).itemId);

beforeEach(async () => {
  resetTestDb();
  await loadTemplateCache();
});
afterEach(() => reseed(1));

describe('腐化印記（store）', () => {
  it('套用一類效果、扣 1 個、名稱加 [腐]，之後不能再用任何印記', () => {
    setup(gear());
    sequence([QUALITY, 0]);
    const res = corrupt();
    expect(res).toMatchObject({ ok: true, corruptionKind: 'quality', quality: 10 });
    const item = state().inventory[0];
    expect(item.isCorrupted).toBe(true);
    expect(item.name).toBe(`${GLOVES.name}${CORRUPTED_GEAR_SUFFIX}`);
    expect(held('corrupt')).toBe(2);

    for (const type of ['corrupt', 'chaos', 'temper'] as const) {
      expect(state().applySigil(7, type, type === 'temper' ? 0 : null), type)
        .toEqual({ ok: false, message: CORRUPTED_GEAR_SIGIL_REASON });
    }
    expect(held('corrupt')).toBe(2);
  });

  it('(鍛) 製作品也能腐化，名稱為 (鍛)[腐]', () => {
    setup(gear({ isCraftedGear: true }));
    sequence([QUALITY, 0.5]);
    expect(corrupt().ok).toBe(true);
    expect(state().inventory[0].name).toBe(`${GLOVES.name}${CRAFTED_GEAR_SUFFIX}${CORRUPTED_GEAR_SUFFIX}`);
  });

  it('商店裝不能腐化', () => {
    setup(gear({ maxAffixTier: 3 }, SHOP));
    expect(corrupt()).toEqual({ ok: false, message: '商店裝不能腐化' });
    expect(held('corrupt')).toBe(3);
  });

  it('穿在身上時腐化成損毀：卸回背包', () => {
    setup(gear(), true);
    sequence([DESTROY]);
    expect(corrupt()).toMatchObject({ ok: true, corruptionKind: 'destroy' });
    expect(state().equippedGear.gloves).toBeUndefined();
    expect(state().inventory[0]).toMatchObject({ id: 7, isDestroyed: true, isCorrupted: true, equipped: false });
  });
});

describe('損毀裝備（§ 46.15）', () => {
  const destroyed = () => gear({ isCorrupted: true, isDestroyed: true });

  it('不可裝備', () => {
    setup(destroyed());
    state().equipItem(state().inventory[0]);
    expect(state().equippedGear.gloves).toBeUndefined();
  });

  it('只能賣商店，一律 100G', () => {
    setup(destroyed());
    expect(state().sellEquipmentInstances([7])).toBe(DESTROYED_GEAR_SELL_PRICE);
    expect(state().inventory).toEqual([]);
  });

  it('不可拆解、強化、技能更換', () => {
    const item = destroyed();
    expect(getDismantleOutcome(item, getTemplateById(item.templateId))).toEqual({ yields: null });
    expect(isEnhanceable(item)).toBe(false);
    expect(getCrystalApplyBlock({ type: 'bonus_damage', positions: { chance: 1, damage: 1 } }, item, { slot: 'rightHand', tier: 5 } as never))
      .toBe('destroyed');
  });
});
