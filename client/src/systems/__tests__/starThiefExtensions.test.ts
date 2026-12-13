/**
 * 盜賊技能延伸的新設計效果（`56-star-chart.md` § 56.5「技能延伸」）：劇毒技藝、致命一擊強化、致命節奏、影射、冰霧強化、影返；
 * 閃避反擊限手持近戰武器。
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { calculatePlayerAttack } from '../combat';
import { processPlayerAttack } from '../arpgEventHandler';
import { skillMeetsWeaponRequirement } from '../scriptRunner';
import { useGameStore } from '../../stores/gameStore';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { ENVENOM_ON_SKILL_STAT, NEXT_CRIT_CATEGORY, NEXT_CRIT_STAT } from '../../models/abilitySkill';
import type { Character } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { EquipmentInstance } from '../../models/equipment';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';
import type { Skill } from '../../models/skill';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch') => kind === 'o'
  ? [`thief-m${i}-learn`, `thief-m${i}-o1`, `thief-m${i}-o2`, `thief-m${i}-boost`]
  : [`thief-m${i}-learn`, `thief-m${i}-branch`, `thief-m${i}-branch1`, `thief-m${i}-branch2`];
function thief(starChart: string[]): Character {
  return {
    name: 'T', className: 'thief', level: 70, exp: 0, expToNext: 100, hp: 1000, mp: 1000,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.thief }, bonusAttributes: { ...zero }, starChart: ['thief-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const resolved = (id: string, starChart: string[]) => resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], thief(starChart));
const blade = {
  templateId: 1, name: '雙刀', type: 'dualBlade', slot: 'rightHand', isTwoHanded: false, smallMonsterDamage: 50, largeMonsterDamage: 50,
  quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true,
} as unknown as EquipmentInstance;
const dummy = () => ({
  templateId: 1, name: '木樁', level: 60, currentHp: 99999, maxHp: 99999, attackMin: 1, attackMax: 1, defense: 0, exp: 0,
  race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 100000,
}) as MonsterInstance;

describe('技能改寫（等級 III）', () => {
  it('劇毒技藝：毒傷害 ×1.3，改由技能命中施加', () => {
    const s = resolved('envenom', line(0, 'branch'));
    expect(s.buffModifiers!.some(m => m.stat === ENVENOM_ON_SKILL_STAT)).toBe(true);
  });

  it('致命一擊強化：技能攻擊力 ×1.2、冷卻 −2 秒（等級 III 的表列冷卻）', () => {
    const base = instantiateFromTemplate('deadly-strike')!;
    const s = resolved('deadly-strike', line(1, 'o'));
    expect(s.power).toBe(Math.floor(base.power * 1.2));
    expect(s.cooldown).toBe(base.cooldown - 2000);
  });

  it('致命節奏：不加命中，改為爆擊傷害 +20%（爆擊率照舊）', () => {
    const stats = resolved('precision-strike', line(3, 'branch')).buffModifiers!.map(m => m.stat);
    expect(stats).not.toContain('hit');
    expect(stats).toEqual(expect.arrayContaining(['crit_rate', 'crit_damage']));
  });

  it('影射：需弓、不突進', () => {
    const s = resolved('backstab', line(4, 'branch'));
    expect(s.dash).toBeUndefined();
    expect(skillMeetsWeaponRequirement(s, 'bow')).toBe(true);
    expect(skillMeetsWeaponRequirement(s, 'dualBlade')).toBe(false);
    expect(s.selfBuff).toBeDefined();
  });

  it('冰霧強化：減速 30% → 40%、範圍 +1 格', () => {
    const base = instantiateFromTemplate('poison-mist')!;
    const s = resolved('poison-mist', line(5, 'o'));
    expect(s.aoeRadius).toBe(base.aoeRadius! + 1);
    expect(s.applyDebuff!.modifiers!.find(m => m.stat === 'attack_speed')!.value).toBe(-40);
  });

  it('影返：不再反擊，改為迴避成功取得必定爆擊', () => {
    const s = resolved('dodge-counter', line(6, 'branch'));
    expect([s.counterOnDodge, s.dodgeGrantsCrit]).toEqual([false, true]);
  });
});

describe('實際流程', () => {
  const ctx = (c: Character, skills: Skill[], activeEffects: ActiveEffect[]) => ({
    character: c, equippedGear: [blade], activeEffects, skills, monsterInstances: new Map([['m1', dummy()]]),
    mapMonsters: [{ id: 'm1', position: { x: 6, y: 5 }, isBoss: false }] as never,
  });
  const poisonBuff = (onSkill: boolean): ActiveEffect => ({
    id: 'p', sourceSkillId: 'envenom', sourceSkillName: '淬毒', category: 'poison-enchant', type: 'buff', target: 'player',
    modifiers: onSkill ? [{ stat: ENVENOM_ON_SKILL_STAT, value: 1, isPercent: false }] : [],
    startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: '淬毒', description: '',
  });
  const poisoned = () => useGameStore.getState().activeEffects.some(e => e.category === 'poisoned' && e.targetMonsterId === 'm1');
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.3));
  afterEach(() => vi.restoreAllMocks());

  it('劇毒技藝：普攻不附毒，技能命中才附毒', () => {
    const c = thief([]);
    const buffs = [poisonBuff(true)];
    useGameStore.setState({ character: c, activeEffects: buffs, skills: [], equippedGear: { rightHand: blade } });
    processPlayerAttack({ type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: ['m1'] }, ctx(c, [], buffs));
    expect(poisoned()).toBe(false);
    const skill = { ...instantiateFromTemplate('deadly-strike')!, lastUsedAt: -1e9 };
    useGameStore.setState({ activeEffects: buffs, skills: [skill] });
    processPlayerAttack({ type: 'player_attack', action: { type: 'skill', skillId: skill.id }, targetMonsterIds: ['m1'], skill }, ctx(c, [skill], buffs));
    expect(poisoned()).toBe(true);
  });

  it('影返 buff：命中的那次出手必定爆擊，命中後用掉；全部未命中則保留', () => {
    const c = thief([]);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const crit: ActiveEffect = {
      id: 'c', sourceSkillId: 'dodge-counter', sourceSkillName: '影返', category: NEXT_CRIT_CATEGORY, type: 'buff', target: 'player',
      modifiers: [{ stat: NEXT_CRIT_STAT, value: 1, isPercent: false }], startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: '影返', description: '',
    };
    expect(calculatePlayerAttack(c, blade, dummy(), [blade], []).isCritical).toBe(false);
    useGameStore.setState({ character: c, activeEffects: [crit], skills: [], equippedGear: { rightHand: blade } });
    const r = processPlayerAttack({ type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: ['m1'] }, ctx(c, [], [crit]));
    expect(r.damages[0].isCrit).toBe(true);
    expect(useGameStore.getState().activeEffects.some(e => e.category === NEXT_CRIT_CATEGORY)).toBe(false);

    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    useGameStore.setState({ activeEffects: [crit] });
    const miss = processPlayerAttack({ type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: ['m1'] }, ctx(c, [], [crit]));
    expect(miss.damages[0].isMiss).toBe(true);
    expect(useGameStore.getState().activeEffects.some(e => e.category === NEXT_CRIT_CATEGORY)).toBe(true);
  });
});
