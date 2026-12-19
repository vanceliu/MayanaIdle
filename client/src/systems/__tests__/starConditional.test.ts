/**
 * 星盤條件型效果（`56-star-chart.md` § 56.4、`56-star-chart.md` § 56.6 星座）：
 * 手持某類武器時、對帶某減益的目標、對 Boss、元素傷害、【普攻】／【技能】／【持續傷害】，與攻擊力%／魔法攻擊% 同乘區相加。
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  applyStarShieldPct, calculatePlayerAttack, getCombatBonuses, getPlayerBlockRate, getTotalAttackSpeedPercent, starHitPct, starStat,
} from '../combat';
import { getMaxHp } from '../maxHpMp';
import { getMpRegen } from '../regen';
import { STAR_NODES } from '../../models/starChart';
import type { Character, ClassName } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { EquipmentInstance } from '../../models/equipment';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';

afterEach(() => vi.restoreAllMocks());

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
/** 星座節點 id（依名稱） */
const star = (name: string) => STAR_NODES.find(n => n.name === name && n.kind === 'constellation')!.id;
function char(className: ClassName, starChart: string[]): Character {
  return {
    name: 'T', className, level: 60, exp: 0, expToNext: 100, hp: 500, mp: 1,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES[className] }, bonusAttributes: { ...zero }, starChart,
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const item = (type: string, slot: 'rightHand' | 'leftHand', over: Partial<EquipmentInstance> = {}) => ({
  templateId: 1, name: type, type, slot, isTwoHanded: false, smallMonsterDamage: 50, largeMonsterDamage: 50,
  quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true, ...over,
}) as unknown as EquipmentInstance;
const sword = item('sword', 'rightHand');
const axe = item('axe', 'rightHand');
const greatAxe = item('twoHandAxe', 'rightHand', { isTwoHanded: true });
const shield = item('shield', 'leftHand', { smallMonsterDamage: 0, largeMonsterDamage: 0, defense: 5 });
const monster = (over: Partial<MonsterInstance> = {}) => ({
  templateId: 1, name: '木樁', level: 60, currentHp: 9999, maxHp: 9999, attackMin: 1, attackMax: 1, defense: 0, exp: 0,
  race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 1000, ...over,
}) as MonsterInstance;
const debuffOn = (targetId: string, tag: string): ActiveEffect => ({
  id: `d-${tag}`, sourceSkillId: 'x', sourceSkillName: 'x', category: tag, type: 'debuff', target: 'monster',
  targetMonsterId: targetId, startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [tag], name: tag, description: '',
});

describe('手持某類武器時', () => {
  it('劍術精通：持劍時攻擊力 +8%、命中 +3；換斧不生效', () => {
    const c = char('knight', [star('劍術精通')]);
    expect(getCombatBonuses([sword], [], c).attack_power).toBe(8);
    expect(starStat(c, 'hit', [sword])).toBe(3);
    expect(getCombatBonuses([axe], [], c).attack_power).toBe(0);
    expect(starStat(c, 'hit', [axe])).toBe(0);
  });

  it('斧術精通涵蓋單手斧與雙手斧；巨兵只在雙手武器時加 HP', () => {
    const c = char('knight', [star('斧術精通'), star('巨兵')]);
    expect(getCombatBonuses([greatAxe], [], c).crit_damage).toBe(10);
    expect(getCombatBonuses([axe], [], c).crit_damage).toBe(10);
    expect(getMaxHp(c, [greatAxe])).toBeGreaterThan(getMaxHp(c, [axe]));
  });

  it('盾衛：持盾時格擋率 +4%、防禦力 +6%', () => {
    const c = char('knight', [star('盾衛')]);
    expect(getPlayerBlockRate([sword, shield], [], c) - getPlayerBlockRate([sword, shield], [])).toBe(4);
    expect(getCombatBonuses([sword, shield], [], c).defense).toBe(6);
    expect(getCombatBonuses([sword], [], c).defense).toBe(0);
  });

  it('雙刀精通：持雙刀時攻速 +3%', () => {
    const c = char('thief', [star('雙刀精通')]);
    expect(getTotalAttackSpeedPercent([item('dualBlade', 'rightHand')], [], c)).toBe(3);
    expect(getTotalAttackSpeedPercent([sword], [], c)).toBe(0);
  });
});

describe('條件傷害與標籤傷害（starHitPct）', () => {
  it('對帶某減益的目標、對 Boss／獨特魔物', () => {
    const c = char('knight', [star('放血'), star('屠王者')]);
    const bleeding = [debuffOn('m1', 'bleeding')];
    expect(starHitPct(c, [sword], { kind: 'normal', targetId: 'm1', activeEffects: bleeding, monster: monster() })).toBe(12);
    expect(starHitPct(c, [sword], { kind: 'normal', targetId: 'm2', activeEffects: bleeding, monster: monster() })).toBe(0);
    expect(starHitPct(c, [sword], { kind: 'skill', monster: monster({ isBoss: true }) })).toBe(10);
    expect(starHitPct(c, [sword], { kind: 'skill', monster: monster({ isUnique: true }) })).toBe(10);
  });

  it('鈍器精通的「對暈眩目標」要持鈍器', () => {
    const c = char('knight', [star('鈍器精通')]);
    const stunned = { kind: 'normal' as const, targetId: 'm1', activeEffects: [debuffOn('m1', 'stunned')] };
    expect(starHitPct(c, [item('mace', 'rightHand')], stunned)).toBe(10);
    expect(starHitPct(c, [sword], stunned)).toBe(0);
  });

  it('元素傷害看這次傷害的元素；對闇屬性怪看怪物元素', () => {
    const c = char('priest', [star('聖光'), star('淨化')]);
    expect(starHitPct(c, [], { kind: 'skill', element: 'light' })).toBe(12);
    expect(starHitPct(c, [], { kind: 'skill', element: 'fire' })).toBe(0);
    expect(starHitPct(c, [], { kind: 'skill', monster: monster({ element: 'dark' }) })).toBe(12);
  });

  it('【普攻】／【技能】／【持續傷害】；流血傷害只給流血 DoT', () => {
    const c = char('thief', [star('連射'), star('法術專注'), star('蔓延'), star('放血')]);
    expect(starHitPct(c, [], { kind: 'normal' })).toBe(8);
    expect(starHitPct(c, [], { kind: 'skill' })).toBe(8);
    expect(starHitPct(c, [], { kind: 'dot', dotCategory: 'poisoned' })).toBe(15);
    expect(starHitPct(c, [], { kind: 'dot', dotCategory: 'bleeding' })).toBe(25);
  });

  it('普攻：條件傷害% 與攻擊力% 同乘區相加', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const plain = char('knight', []);
    const withStar = char('knight', [star('屠王者')]);
    const boss = monster({ isBoss: true });
    const base = calculatePlayerAttack(plain, sword, boss, [sword]).damage;
    expect(calculatePlayerAttack(withStar, sword, boss, [sword]).damage).toBe(Math.floor(base * 1.1));
    expect(calculatePlayerAttack(withStar, sword, monster(), [sword]).damage).toBe(base);
  });
});

describe('回魔、護盾吸收量', () => {
  it('魔泉：回魔 +3', () => {
    const c = char('elementalist', [star('魔泉')]);
    expect(getMpRegen(c, false, []) - getMpRegen(char('elementalist', []), false, [])).toBe(3);
  });

  it('守護：護盾吸收量 +12%', () => {
    expect(applyStarShieldPct(100, char('priest', [star('守護')]), [])).toBe(112);
    expect(applyStarShieldPct(100, char('priest', []), [])).toBe(100);
  });
});
