import { describe, it, expect, afterEach } from 'vitest';
import { getAffixTierRange, isTierlessAffixType, type Affix } from '../affix';
import { getAbilityDefinition, resolveParamRange, type Ability, type AbilityTemplate } from '../ability';
import { getUniqueAffixDefinition, type UniqueAffix } from '../uniqueAffix';
import type { SigilContext } from '../sigil';
import {
  AFFIX_COUNT_CHANGE_WEIGHTS,
  CORRUPTION_NEW_AFFIX_TIER_WEIGHTS,
  CORRUPTION_QUALITY_RANGE,
  CORRUPTION_WEIGHTS,
  applyCorruption,
  type CorruptionTarget,
} from '../corruption';
import { createSeededSource, reseed, setRandomSource } from '../../core/rng';

/** `46-sigil.md` § 46.15 腐化印記 */

/** 依序回傳指定值，用完改走固定種子 */
function sequence(values: number[]) {
  const rest = createSeededSource(7);
  let i = 0;
  setRandomSource(() => (i < values.length ? values[i++] : rest()));
}

/** 效果類別的擲值（權重順序：極值 20、品質 20、增減 20、Tier 15、混沌 15、損毀 10） */
const KIND = { extreme: 0.1, quality: 0.3, affixCount: 0.5, tier: 0.7, chaos: 0.8, destroy: 0.95 };
/** 詞綴增減四種各 25% */
const CHANGE = { sealAdd: 0.1, sealRemove: 0.3, add: 0.6, remove: 0.9 };

const CTX: SigilContext = { category: 'weapon', charLevel: 60, weaponBaseDamage: 40, affixSlots: 4 };
const TEMPLATE: AbilityTemplate = { slot: 'rightHand', tier: 5, smallMonsterDamage: 40, largeMonsterDamage: 40 } as AbilityTemplate;

const ATK: Affix = { type: 'attack_power', tier: 4, value: 10 };
const CRIT: Affix = { type: 'crit_rate', tier: 5, value: 12 };
const ATTR: Affix = { type: 'bonus_attribute', tier: 0, value: 1, attribute: 'STR' };
const SEALED: Affix = { type: 'attack_speed', tier: 3, value: 2, sealed: true };
const ABILITY: Ability = { type: 'bonus_damage', params: { chance: 9, damage: 20 } };
const UNIQUE: UniqueAffix = { type: 'hit_heal', value: 15 };

const item = (over: Partial<CorruptionTarget> = {}): CorruptionTarget =>
  ({ affixes: [ATK, CRIT, ATTR, SEALED], quality: 5, affixSlots: 4, ability: ABILITY, uniqueAffix: UNIQUE, ...over });

afterEach(() => reseed(1));

describe('腐化印記（§ 46.15）', () => {
  it('機率表照文件', () => {
    expect(CORRUPTION_WEIGHTS).toEqual({ extreme: 20, quality: 20, affixCount: 20, tier: 15, chaos: 15, destroy: 10 });
    expect(AFFIX_COUNT_CHANGE_WEIGHTS).toEqual({ sealAdd: 25, sealRemove: 25, add: 25, remove: 25 });
    expect(CORRUPTION_QUALITY_RANGE).toEqual([10, 40]);
    expect(CORRUPTION_NEW_AFFIX_TIER_WEIGHTS).toEqual({ 4: 50, 5: 40, 6: 10 });
  });

  it('每種結果都標成腐化裝備', () => {
    for (const roll of Object.values(KIND)) {
      sequence([roll]);
      expect(applyCorruption(item(), CTX, TEMPLATE).patch.isCorrupted).toBe(true);
    }
  });

  it.each([[true, 0.1], [false, 0.9]] as const)('數值極值（最好＝%s）：整件同一方向，含封印詞綴、隨機技能、T7 獨有詞綴；額外屬性不變', (best, dir) => {
    sequence([KIND.extreme, dir]);
    const r = applyCorruption(item(), CTX, TEMPLATE);
    expect(r).toMatchObject({ kind: 'extreme', best });
    for (const a of r.patch.affixes!) {
      if (isTierlessAffixType(a.type)) { expect(a).toEqual(ATTR); continue; }
      const range = getAffixTierRange(a, CTX.category)!;
      expect(a.value, a.type).toBe(best ? range.max : range.min);
    }
    expect(r.patch.affixes!.find(a => a.sealed)?.sealed).toBe(true);
    for (const p of getAbilityDefinition('bonus_damage')!.params) {
      const [min, max] = resolveParamRange(p, TEMPLATE);
      expect(r.patch.ability!.params[p.key], p.key).toBe(best ? max : min);
    }
    const [lo, hi] = getUniqueAffixDefinition('hit_heal').range!;
    expect(r.patch.uniqueAffix!.value).toBe(best ? hi : lo);
  });

  it('數值極值：「數值越小越好」的技能參數方向相反', () => {
    sequence([KIND.extreme, 0.1]);
    const every = getAbilityDefinition('combo_strike')!.params.find(p => p.key === 'every')!;
    const r = applyCorruption(item({ ability: { type: 'combo_strike', params: { every: 7, bonus: 20 } } }), CTX, TEMPLATE);
    expect(r.patch.ability!.params.every).toBe(every.min);
  });

  it('元素侵蝕的每跳傷害推到區間端點', () => {
    const erosion: Affix = { type: 'element_erosion', tier: 3, value: 5, element: 'fire', dotDamage: 30 };
    sequence([KIND.extreme, 0.1]);
    expect(applyCorruption(item({ affixes: [erosion] }), CTX, TEMPLATE).patch.affixes![0].dotDamage).toBe(40);
    sequence([KIND.extreme, 0.9]);
    expect(applyCorruption(item({ affixes: [erosion] }), CTX, TEMPLATE).patch.affixes![0].dotDamage).toBe(20);
  });

  it('品質重抽 10~40% 均等整數，可超過工藝上限', () => {
    sequence([KIND.quality, 0]);
    expect(applyCorruption(item(), CTX).patch.quality).toBe(10);
    sequence([KIND.quality, 0.999]);
    expect(applyCorruption(item(), CTX).patch.quality).toBe(40);
  });

  describe('詞綴增減', () => {
    it('封印詞綴 −1：刪掉；沒有時什麼都不發生', () => {
      sequence([KIND.affixCount, CHANGE.sealRemove]);
      expect(applyCorruption(item(), CTX).patch.affixes).toEqual([ATK, CRIT, ATTR]);
      sequence([KIND.affixCount, CHANGE.sealRemove]);
      const none = applyCorruption(item({ affixes: [ATK] }), CTX);
      expect(none.patch.affixes).toBeUndefined();
      expect(none.message).toContain('沒有變化');
    });

    it('封印詞綴 +1：已有封印詞綴時什麼都不發生；沒有時新抽一條封印詞綴，不與已有種類重複', () => {
      sequence([KIND.affixCount, CHANGE.sealAdd]);
      expect(applyCorruption(item(), CTX).patch.affixes).toBeUndefined();
      sequence([KIND.affixCount, CHANGE.sealAdd]);
      const affixes = applyCorruption(item({ affixes: [ATK, CRIT] }), CTX).patch.affixes!;
      expect(affixes).toHaveLength(3);
      expect(affixes[2].sealed).toBe(true);
      expect(new Set(affixes.map(a => a.type)).size).toBe(3);
    });

    it('新增普通詞綴：沒有空洞時什麼都不發生；有空洞時排在封印詞綴之前', () => {
      sequence([KIND.affixCount, CHANGE.add]);
      const full = item({ affixes: [ATK, CRIT, ATTR, { type: 'max_hp', tier: 2, value: 20 }, SEALED] });
      expect(applyCorruption(full, CTX).patch.affixes).toBeUndefined();
      sequence([KIND.affixCount, CHANGE.add]);
      const affixes = applyCorruption(item({ affixes: [ATK, SEALED] }), CTX).patch.affixes!;
      expect(affixes).toHaveLength(3);
      expect(affixes[0]).toEqual(ATK);
      expect(affixes[1].sealed).toBeUndefined();
      expect(affixes[2]).toEqual(SEALED);
    });

    it('新抽詞綴的 Tier 只有 T4／T5／T6，比例約 50／40／10', () => {
      reseed(20261213);
      const count: Record<number, number> = {};
      let n = 0;
      for (let i = 0; i < 4000; i++) {
        const r = applyCorruption(item({ affixes: [] }), CTX);
        const added = r.kind === 'affixCount' && r.change === 'add' ? r.patch.affixes?.[0] : undefined;
        if (!added || isTierlessAffixType(added.type)) continue;
        count[added.tier] = (count[added.tier] ?? 0) + 1;
        n++;
      }
      expect(Object.keys(count).map(Number).sort()).toEqual([4, 5, 6]);
      expect(count[4] / n).toBeGreaterThan(0.42);
      expect(count[5] / n).toBeGreaterThan(0.32);
      expect(count[6] / n).toBeLessThan(0.16);
    });

    it('隨機刪除：所有詞綴都可能被刪（含封印、額外屬性）', () => {
      const all = item().affixes;
      for (let i = 0; i < all.length; i++) {
        sequence([KIND.affixCount, CHANGE.remove, (i + 0.5) / all.length]);
        expect(applyCorruption(item(), CTX).patch.affixes).toEqual(all.filter((_, j) => j !== i));
      }
    });
  });

  it('Tier 變更：挑到的詞綴 50% 變 T7、50% 變 T1，數值在新 Tier 區間內', () => {
    for (const [roll, tier] of [[0.1, 7], [0.9, 1]] as const) {
      sequence([KIND.tier, 0, roll]);
      const changed = applyCorruption(item(), CTX).patch.affixes![0];
      expect(changed.tier).toBe(tier);
      const range = getAffixTierRange(changed, CTX.category)!;
      expect(changed.value).toBeGreaterThanOrEqual(range.min);
      expect(changed.value).toBeLessThanOrEqual(range.max);
    }
  });

  it('Tier 變更：挑到額外屬性時什麼都不發生', () => {
    sequence([KIND.tier, 0.6]);
    const r = applyCorruption(item(), CTX);
    expect(r.patch.affixes).toBeUndefined();
    expect(r.message).toContain('沒有變化');
  });

  it('混沌：重抽填滿詞綴洞，封印詞綴保留', () => {
    sequence([KIND.chaos]);
    const affixes = applyCorruption(item(), CTX).patch.affixes!;
    expect(affixes.filter(a => !a.sealed)).toHaveLength(4);
    expect(affixes.filter(a => a.sealed)).toEqual([SEALED]);
  });

  it('損毀：標成損毀裝備', () => {
    sequence([KIND.destroy]);
    expect(applyCorruption(item(), CTX).patch).toMatchObject({ isCorrupted: true, isDestroyed: true });
  });
});
