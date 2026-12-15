import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Affix } from '../affix';
import type { EquipmentInstance } from '../equipment';
import {
  EQUIP_ATTACH_BLOCK_TEXT,
  EQUIP_ATTACH_GOLD_COST,
  applyEquipAttach,
  checkEquipAttach,
  getEquipAttachCandidates,
  isSameAttachClass,
  type AttachTemplate,
} from '../equipAttach';

/** `06-equipment-acquire.md` § 6A.3.2 裝備附著 */

const GLOVES_T5: AttachTemplate = { tier: 5, type: 'armor', slot: 'gloves' };
const ATTR: Affix = { type: 'bonus_attribute', tier: 0, value: 1, attribute: 'STR' };
const FOUR: Affix[] = [
  { type: 'crit_rate', tier: 5, value: 12 },
  { type: 'max_hp', tier: 4, value: 55 },
  { type: 'attack_speed', tier: 6, value: 3.5 },
  ATTR,
];

function gear(affixes: Affix[], over: Partial<EquipmentInstance> = {}): EquipmentInstance {
  return { id: 1, templateId: 1, name: '手套', type: 'armor', slot: 'gloves', isTwoHanded: false,
    quality: 0, enhancement: 0, affixes, ownerId: 1, equipped: false, ...over } as EquipmentInstance;
}

const target = (over: Partial<EquipmentInstance> = {}) => gear([{ type: 'max_hp', tier: 2, value: 30 }], { id: 1, ...over });
const material = (over: Partial<EquipmentInstance> = {}) => gear(FOUR, { id: 2, ...over });

function reason(check: ReturnType<typeof checkEquipAttach>): string | undefined {
  return check.ok ? undefined : check.reason;
}

afterEach(() => vi.restoreAllMocks());

describe('裝備附著（§ 6A.3.2）', () => {
  it('收 10,000G', () => {
    expect(EQUIP_ATTACH_GOLD_COST).toBe(10_000);
  });

  it('同類：階級、部位、種類都要相同', () => {
    expect(isSameAttachClass(GLOVES_T5, { tier: 5, type: 'armor', slot: 'gloves' })).toBe(true);
    expect(isSameAttachClass(GLOVES_T5, { tier: 4, type: 'armor', slot: 'gloves' })).toBe(false);
    expect(isSameAttachClass(GLOVES_T5, { tier: 5, type: 'armor', slot: 'boots' })).toBe(false);
    expect(isSameAttachClass({ tier: 5, type: 'sword', slot: 'rightHand' }, { tier: 5, type: 'sword', slot: 'rightHand' })).toBe(true);
    expect(isSameAttachClass({ tier: 5, type: 'sword', slot: 'rightHand' }, { tier: 5, type: 'twoHandSword', slot: 'rightHand' })).toBe(false);
    expect(isSameAttachClass({ tier: 5, type: 'shield', slot: 'leftHand' }, { tier: 5, type: 'magicBook', slot: 'leftHand' })).toBe(false);
  });

  it('合法：可抽到的詞綴扣掉目標已有的種類（含封印詞綴）', () => {
    const sealed: Affix = { type: 'crit_rate', tier: 3, value: 6, sealed: true };
    const check = checkEquipAttach(target({ affixes: [{ type: 'max_hp', tier: 2, value: 30 }, sealed] }), GLOVES_T5, material(), GLOVES_T5);
    expect(check).toEqual({ ok: true, candidates: [FOUR[2], ATTR], drawCount: 2 });
  });

  it.each([
    ['同一件', target(), material({ id: 1 }), 'sameItem'],
    ['目標沒有空洞', target({ affixes: FOUR }), material(), 'noEmptySocket'],
    ['目標洞被毀壞到滿', target({ affixSlots: 1 }), material(), 'noEmptySocket'],
    ['目標腐化', target({ isCorrupted: true }), material(), 'corrupted'],
    ['目標 (鍛)', target({ isCraftedGear: true }), material(), 'crafted'],
    ['目標 (獨)', target({ isUniqueCraftedGear: true }), material(), 'uniqueCrafted'],
    ['目標 (擬)', target({ isMimicGear: true }), material(), 'mimic'],
    ['目標商店裝', target({ maxAffixTier: 3 }), material(), 'shop'],
    ['材料腐化', target(), material({ isCorrupted: true }), 'corrupted'],
    ['材料 (鍛)', target(), material({ isCraftedGear: true }), 'crafted'],
    ['材料 (獨)', target(), material({ isUniqueCraftedGear: true }), 'uniqueCrafted'],
    ['材料 (擬)', target(), material({ isMimicGear: true }), 'mimic'],
    ['材料商店裝', target(), material({ maxAffixTier: 3 }), 'shop'],
    ['材料帶隨機技能', target(), material({ ability: { type: 'bonus_damage', params: { chance: 5, damage: 5 } } }), 'materialAbility'],
    ['材料帶封印詞綴', target(), material({ affixes: [...FOUR.slice(0, 3), { ...FOUR[3], sealed: true }] }), 'materialSealed'],
    ['材料只有 3 條', target(), material({ affixes: FOUR.slice(0, 3) }), 'materialAffixCount'],
    ['材料帶 T7 獨有詞綴', target(), material({ uniqueAffix: { type: 'execute', value: 1 } as never }), 'tier7'],
  ] as const)('%s：不受理', (_label, t, m, block) => {
    expect(reason(checkEquipAttach(t, GLOVES_T5, m, GLOVES_T5))).toBe(EQUIP_ATTACH_BLOCK_TEXT[block]);
  });

  it('新手裝、T7 模板、不同類都不受理', () => {
    const starter: AttachTemplate = { ...GLOVES_T5, acquireType: 'starter' };
    const t7: AttachTemplate = { ...GLOVES_T5, tier: 7 };
    expect(reason(checkEquipAttach(target(), starter, material(), GLOVES_T5))).toBe(EQUIP_ATTACH_BLOCK_TEXT.starter);
    expect(reason(checkEquipAttach(target(), GLOVES_T5, material(), starter))).toBe(EQUIP_ATTACH_BLOCK_TEXT.starter);
    expect(reason(checkEquipAttach(target(), t7, material(), t7))).toBe(EQUIP_ATTACH_BLOCK_TEXT.tier7);
    expect(reason(checkEquipAttach(target(), GLOVES_T5, material(), { ...GLOVES_T5, tier: 4 })))
      .toBe(EQUIP_ATTACH_BLOCK_TEXT.notSameClass);
  });

  it('材料 4 條都和目標重複時不受理（目標 3 條佔洞＋1 條封印，仍有 1 個空洞）', () => {
    const t = target({ affixes: [...FOUR.slice(0, 3), { ...ATTR, sealed: true }] });
    expect(getEquipAttachCandidates(t.affixes, FOUR)).toEqual([]);
    expect(reason(checkEquipAttach(t, GLOVES_T5, material(), GLOVES_T5))).toBe(EQUIP_ATTACH_BLOCK_TEXT.allDuplicate);
  });

  it('有幾個空洞就抽幾條：條數＝空洞數，可抽的不夠時抽完為止', () => {
    const oneHole = target({ affixes: FOUR.slice(0, 3) });
    expect(checkEquipAttach(oneHole, GLOVES_T5, material({ affixes: [FOUR[0], FOUR[1], FOUR[2], { type: 'max_mp', tier: 4, value: 26 }] }), GLOVES_T5))
      .toMatchObject({ ok: true, drawCount: 1 });
    const threeHoles = target();
    expect(checkEquipAttach(threeHoles, GLOVES_T5, material(), GLOVES_T5)).toMatchObject({ ok: true, drawCount: 3 });
    const twoCandidates = target({ affixes: [FOUR[0]], affixSlots: 4 });
    expect(checkEquipAttach(twoCandidates, GLOVES_T5, material({ affixes: [FOUR[0], FOUR[1], FOUR[2], ATTR] }), GLOVES_T5))
      .toMatchObject({ ok: true, drawCount: 3 });
  });

  it('抽中的詞綴不重複、原樣帶過去，排在佔洞詞綴最後、封印詞綴之前；每條都抽得到', () => {
    const sealed: Affix = { type: 'defense', tier: 5, value: 2, sealed: true };
    const base: Affix[] = [{ type: 'max_hp', tier: 2, value: 30 }, sealed];
    const candidates = [FOUR[0], FOUR[2], ATTR];
    const seen: Affix[] = [];
    for (const roll of [0, 0.5, 0.99]) {
      vi.spyOn(Math, 'random').mockReturnValue(roll);
      const { affixes, attached } = applyEquipAttach(base, candidates, 1);
      expect(attached).toHaveLength(1);
      expect(affixes).toEqual([base[0], ...attached, sealed]);
      seen.push(attached[0]);
      vi.restoreAllMocks();
    }
    expect(seen).toEqual(candidates);

    const all = applyEquipAttach(base, candidates, 5);
    expect([...all.attached].sort((a, b) => a.type.localeCompare(b.type))).toEqual([...candidates].sort((a, b) => a.type.localeCompare(b.type)));
    expect(all.affixes).toHaveLength(5);
    expect(all.affixes[4]).toEqual(sealed);
  });
});
