/**
 * 元素師技能延伸的新設計效果（`56-star-chart.md` § 56.5「技能延伸」）：冷卻縮減強化、時間扭曲、魔力斬、元素精通、
 * 法力循環、魔力屏障、生命湧泉、冰之風暴。
 */
import { describe, it, expect } from 'vitest';
import { getCombatBonuses, reduceWithManaShield } from '../combat';
import { getHpRegen } from '../regen';
import { skillMeetsWeaponRequirement } from '../scriptRunner';
import { cutCoolingSkills } from '../abilityCombat';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { canUseSkill, resolveMpAfterSelfCast } from '../../models/skill';
import { HP_REGEN_MAX_PERCENT_STAT, MANA_BARRIER_STAT, MP_REFUND_STAT } from '../../models/abilitySkill';
import type { Character } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { ActiveEffect } from '../../models/effect';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch') => kind === 'o'
  ? [`elementalist-m${i}-learn`, `elementalist-m${i}-o1`, `elementalist-m${i}-o2`, `elementalist-m${i}-boost`]
  : [`elementalist-m${i}-learn`, `elementalist-m${i}-branch`, `elementalist-m${i}-branch1`, `elementalist-m${i}-branch2`];
function ele(starChart: string[], over: Partial<Character> = {}): Character {
  return {
    name: 'M', className: 'elementalist', level: 70, exp: 0, expToNext: 100, hp: 500, mp: 1000,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.elementalist }, bonusAttributes: { ...zero }, starChart: ['elementalist-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1, ...over,
  };
}
const resolved = (id: string, starChart: string[], effects?: ActiveEffect[]) =>
  resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], ele(starChart), effects);
const buff = (stat: string, value: number) => ({
  id: stat, sourceSkillId: stat, sourceSkillName: stat, category: stat, type: 'buff', target: 'player',
  modifiers: [{ stat, value, isPercent: true }], startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: stat, description: '',
}) as ActiveEffect;

describe('技能改寫（等級 III）', () => {
  it('冷卻縮減強化：30% → 40%；時間扭曲：沒有持續效果，施放瞬間其他冷卻中技能剩餘 −30%', () => {
    expect(resolved('cd-reduce', line(0, 'o')).buffModifiers!.find(m => m.stat === 'cooldown_reduction')!.value).toBe(40);
    const warp = resolved('cd-reduce', line(0, 'branch'));
    expect(warp.buffDuration).toBe(0);
    expect(warp.cooldownCutPercent).toBe(30);
    const skills = [{ id: 'a', lastUsedAt: 0 }, { id: 'cd-reduce', lastUsedAt: 1000 }, { id: 'b', lastUsedAt: -20000 }];
    const cut = cutCoolingSkills(skills, () => 10000, 30, 1000, 'cd-reduce');
    expect(cut[0].lastUsedAt).toBe(-2700); // 剩 9000 → 縮 2700
    expect(cut[1].lastUsedAt).toBe(1000);
    expect(cut[2].lastUsedAt).toBe(-20000);
  });

  it('魔力斬：需近戰武器、走普攻公式、回魔照舊', () => {
    const s = resolved('mana-drain', line(1, 'branch'));
    expect([s.hits, s.power, s.mpDrainRatio]).toEqual([1, 0, 1]);
    expect(skillMeetsWeaponRequirement(s, 'staff')).toBe(true);
    expect(skillMeetsWeaponRequirement(s, 'bow')).toBe(false);
  });

  it('元素精通：被動不可施放，元素技能傷害常駐 +12%', () => {
    const s = resolved('element-boost', line(2, 'branch'));
    expect(s.type).toBe('passive');
    expect(canUseSkill(s, 9999, 1e9)).toBe(false);
    const plain = getCombatBonuses([], [], ele(line(2, 'o').slice(0, 3))).skill_elemental;
    expect(getCombatBonuses([], [], ele(line(2, 'branch'))).skill_elemental - plain).toBe(12);
  });

  it('法力循環：不減 MP 消耗；buff 期間施放技能加回消耗的 30%', () => {
    const cycle = resolved('greater-cd-reduce', line(3, 'branch'));
    expect(cycle.buffModifiers).toEqual([{ stat: MP_REFUND_STAT, value: 30, isPercent: true }]);
    const fireball = resolveSkill({ ...instantiateFromTemplate('fireball')!, lastUsedAt: 0 }, [], ele([]), [buff(MP_REFUND_STAT, 30)]);
    expect(fireball.mpRefund).toBe(Math.floor(fireball.mpCost * 0.3));
    expect(resolveMpAfterSelfCast({ mpCost: 100, mpRefund: 30 }, 500, 1000)).toBe(430);
  });

  it('魔力屏障：受到傷害的 30% 由 MP 扣抵，MP 不足時其餘扣 HP', () => {
    expect(resolved('mana-shield', line(4, 'branch')).buffModifiers).toEqual([{ stat: MANA_BARRIER_STAT, value: 30, isPercent: true }]);
    expect(reduceWithManaShield(100, 500, 1000, [buff(MANA_BARRIER_STAT, 30)])).toMatchObject({ damage: 70, mpSpent: 30 });
    expect(reduceWithManaShield(100, 10, 1000, [buff(MANA_BARRIER_STAT, 30)])).toMatchObject({ damage: 90, mpSpent: 10 });
  });

  it('生命湧泉：不扣 HP，每次回血另加最大 HP 5%', () => {
    const s = resolved('mana-spring', line(5, 'branch'));
    expect(s.selfHpCostPercent).toBeUndefined();
    expect(s.buffModifiers).toEqual([{ stat: HP_REGEN_MAX_PERCENT_STAT, value: 5, isPercent: true }]);
    const c = ele([]);
    expect(getHpRegen(c, false, [], [buff(HP_REGEN_MAX_PERCENT_STAT, 5)]) - getHpRegen(c, false, [], [])).toBeGreaterThan(0);
  });

  it('冰之風暴：冰屬性、技能攻擊力 ×0.9、命中減速', () => {
    const base = resolved('element-storm', line(6, 'o').slice(0, 3));
    const s = resolved('element-storm', line(6, 'branch'));
    expect(s.element).toBe('ice');
    expect(s.power).toBe(Math.floor(base.power * 0.9));
    expect(s.applyDebuff).toMatchObject({ category: 'slow', duration: 3000, tags: ['slowed'] });
  });
});
