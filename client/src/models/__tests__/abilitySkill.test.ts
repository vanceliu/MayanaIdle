/**
 * 星盤技能延伸沿用原職業池的改寫（`56-star-chart.md` § 56.5「技能延伸」），參數直接帶入。
 */
import { describe, it, expect } from 'vitest';
import { applyStarExtension, ENVENOM_DOT_BONUS_STAT, FIRE_ENCHANT_ANY_WEAPON_STAT, withNextAttackBonus, NEXT_ATTACK_BONUS_CATEGORY } from '../abilitySkill';
import { instantiateFromTemplate } from '../skillTemplate';
import type { Skill } from '../skill';

const skill = (id: string) => instantiateFromTemplate(id)!;
const apply = (id: string, type: string, params: Record<string, number> = {}) => applyStarExtension(skill(id), { type, params });

describe('沒有改寫時不改', () => {
  it('回傳原物件', () => {
    const s = skill('rend');
    expect(applyStarExtension(s, undefined)).toBe(s);
    expect(applyStarExtension(s, { type: 'bonus_damage', params: {} })).toBe(s);
  });
});

describe('騎士', () => {
  it('盾擊暈眩時間 ×(1 + X%)，持盾與否都放大', () => {
    const s = apply('shield-bash', 'shield_bash_boost', { percent: 20 });
    const base = skill('shield-bash').applyDebuff!;
    expect(s.applyDebuff!.duration).toBe(Math.floor(base.duration! * 1.2));
    expect(s.applyDebuff!.shieldDuration).toBe(Math.floor(base.shieldDuration! * 1.2));
  });

  it('裂傷斬流血比例 ×(1 + X%)', () => {
    const s = apply('rend', 'rend_boost', { percent: 30 });
    expect(s.applyDebuff!.dotDamagePercent).toBeCloseTo(0.7 * 1.3);
    expect(s.applyDebuff!.twoHandedDotDamagePercent).toBeCloseTo(0.85 * 1.3);
  });

  it('鋼鐵護盾減傷改為 X%、持續不變', () => {
    const s = apply('iron-shield', 'iron_shield_boost', { reduction: 23 });
    expect(s.buffModifiers).toEqual([{ stat: 'damageReduction', value: 23, isPercent: true }]);
    expect(s.buffDuration).toBe(skill('iron-shield').buffDuration);
  });

  it('血濺咒殺次數 +X；復仇之刃改固定攻擊力', () => {
    expect(apply('blood-curse', 'blood_curse_boost', { hits: 3 }).randomHits).toBe(7);
    const v = apply('vengeance', 'vengeance_boost', { percent: 15 }).selfBuff!;
    expect(v.scaleByMissingHp).toBeUndefined();
    expect(v.modifiers).toEqual([{ stat: 'attack_power', value: 15, isPercent: true }]);
    expect(v.duration).toBe(10000);
  });

  it('血濺斬擊：血濺咒殺改走普攻公式，仍 4 下隨機目標、HP 消耗與減速照舊', () => {
    const base = skill('blood-curse');
    const s = apply('blood-curse', 'blood_slash');
    expect(s).toMatchObject({ hits: 1, power: 0, element: 'none', randomHits: base.randomHits, selfHpCostPercent: base.selfHpCostPercent });
    expect(s.applyDebuff).toEqual(base.applyDebuff);
  });
});

describe('妖精', () => {
  it('火矢附魔加任意武器標記；三連射箭數；鷹眼遠攻', () => {
    expect(apply('fire-arrow', 'fire_arrow_boost').buffModifiers).toContainEqual({ stat: FIRE_ENCHANT_ANY_WEAPON_STAT, value: 15, isPercent: false });
    expect(apply('triple-shot', 'triple_shot_boost', { arrows: 2 }).hits).toBe(5);
    expect(apply('hawk-eye', 'hawk_eye_boost', { ranged: 2 }).buffModifiers).toContainEqual({ stat: 'ranged_attack', value: 5, isPercent: false });
  });

  it('束縛箭／後躍射擊冷卻縮短、定身延長', () => {
    const b = apply('binding-arrow', 'binding_arrow_boost', { cooldown: 1500, root: 2000 });
    expect(b.cooldown).toBe(skill('binding-arrow').cooldown - 1500);
    expect(b.applyDebuff!.duration).toBe(skill('binding-arrow').applyDebuff!.duration! + 2000);
    expect(apply('leap-shot', 'leap_shot_boost', { cooldown: 3000 }).cooldown).toBe(skill('leap-shot').cooldown - 3000);
  });

  it('穿透箭雨改走普攻公式（每目標一發）', () => {
    const s = apply('arrow-rain', 'arrow_rain_boost');
    expect(s).toMatchObject({ hits: 1, power: 0, ignoreDefensePercent: 50, target: 'aoe' });
  });
});

describe('元素師', () => {
  it('魔力奪取／元素風暴傷害加成、元素增幅冷卻', () => {
    expect(apply('mana-drain', 'mana_drain_boost', { percent: 20 }).abilityDamagePercent).toBe(20);
    const storm = apply('element-storm', 'element_storm_boost', { mp: 10, damage: 15 });
    expect(storm).toMatchObject({ mpCost: 70, abilityDamagePercent: 15 });
    expect(apply('element-boost', 'element_boost_boost', { cooldown: 5000 }).cooldown).toBe(55000);
  });

  it('魔力護盾另加 buff 減傷；魔力湧泉回魔乘算、扣血乘算', () => {
    expect(apply('mana-shield', 'mana_shield_boost', { reduction: 10 }).buffModifiers)
      .toContainEqual({ stat: 'damageReduction', value: 10, isPercent: true });
    const spring = apply('mana-spring', 'mana_spring_boost', { regen: 10, hpCost: 10 });
    expect(spring.buffModifiers![0].value).toBeCloseTo(8.8);
    expect(spring.selfHpCostPercent).toBeCloseTo(9);
  });
});

describe('牧師', () => {
  it('聖光護盾吸收與持續；群體治癒、聖光審判', () => {
    const shield = apply('holy-shield', 'holy_shield_boost', { absorb: 50, duration: 3000 });
    expect(shield.buffModifiers).toEqual([{ stat: 'shield_absorb', value: 150, isPercent: false }]);
    expect(shield.buffDuration).toBe(23000);
    expect(apply('group-heal', 'group_heal_boost', { mp: 10, power: 20 })).toMatchObject({ mpCost: 50, power: Math.floor(53 * 1.2) });
    expect(apply('holy-judgment', 'holy_judgment_boost', { targets: 2, power: 10 })).toMatchObject({ maxTargets: 8, power: Math.floor(45 * 1.1) });
  });

  it('血魔轉換扣血改為 X%；神聖懲擊突進＋暈眩；神聖領域', () => {
    expect(apply('blood-mana', 'blood_mana_boost', { hpCost: 10 }).selfHpCostPercent).toBe(10);
    const smite = apply('holy-smite', 'holy_smite_boost', { stun: 1500 });
    expect(smite).toMatchObject({ dash: true, dashOptional: true, lifestealPercent: 10 });
    expect(smite.applyDebuff).toMatchObject({ stun: true, duration: 1500 });
    expect(apply('holy-domain', 'holy_domain_boost', { mp: 15, cooldown: 15000 })).toMatchObject({ mpCost: 75, cooldown: 75000 });
  });

  it('精神匯聚帶下一次攻擊加成，施放時掛 buff、重複施放不疊加', () => {
    const s = apply('high-heal', 'spirit_gathering_boost', { percent: 12 });
    expect(s.nextAttackBonusPercent).toBe(12);
    const once = withNextAttackBonus([], s, 1000);
    const twice = withNextAttackBonus(once, s, 2000);
    expect(twice.filter(e => e.category === NEXT_ATTACK_BONUS_CATEGORY)).toHaveLength(1);
    expect(withNextAttackBonus([], skill('high-heal') as Skill, 1000)).toEqual([]);
  });
});

describe('盜賊', () => {
  it('淬毒加成寫進 buff；致命一擊施放後爆傷 buff；背刺持續；煙霧彈次數；精準打擊', () => {
    expect(apply('envenom', 'envenom_boost', { percent: 60 }).buffModifiers).toContainEqual({ stat: ENVENOM_DOT_BONUS_STAT, value: 60, isPercent: true });
    expect(apply('deadly-strike', 'deadly_strike_boost', { duration: 4000 }).selfBuff).toMatchObject({
      category: 'crit-buff', duration: 4000, modifiers: [{ stat: 'crit_damage', value: 50, isPercent: true }],
    });
    expect(apply('backstab', 'backstab_boost', { duration: 4000 }).selfBuff!.duration).toBe(9000);
    expect(apply('smoke-bomb', 'smoke_bomb_boost').evadeCharges).toBe(2);
    const p = apply('precision-strike', 'precision_strike_boost', { defense: 3, crit: 5 });
    expect(p.buffModifiers).toContainEqual({ stat: 'crit_rate', value: 15, isPercent: true });
    expect(p.buffModifiers).toContainEqual({ stat: 'defense', value: 3, isPercent: false });
  });

  it('冰霧強化改立即傷害', () => {
    expect(apply('poison-mist', 'poison_mist_boost')).toMatchObject({ dotOnly: false, instantDotTicks: 10 });
  });
});
