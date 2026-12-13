/**
 * 牧師技能延伸的新設計效果（`56-star-chart.md` § 56.5「技能延伸」）：聖光反擊、精神匯聚強化、持續治癒、審判之錘、
 * 魔血轉換、神聖懲擊強化。
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { absorbWithShield } from '../combat';
import { processMonsterAttack } from '../arpgEventHandler';
import { skillMeetsWeaponRequirement } from '../scriptRunner';
import { useGameStore } from '../../stores/gameStore';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { healOverTimeEffect, resolveHpRestoreOnSelfCast, resolveMpAfterSelfCast } from '../../models/skill';
import type { Character } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch') => kind === 'o'
  ? [`priest-m${i}-learn`, `priest-m${i}-o1`, `priest-m${i}-o2`, `priest-m${i}-boost`]
  : [`priest-m${i}-learn`, `priest-m${i}-branch`, `priest-m${i}-branch1`, `priest-m${i}-branch2`];
function priest(starChart: string[]): Character {
  return {
    name: 'P', className: 'priest', level: 70, exp: 0, expToNext: 100, hp: 1000, mp: 1000,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.priest }, bonusAttributes: { ...zero }, starChart: ['priest-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const resolved = (id: string, starChart: string[]) => resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], priest(starChart));

describe('技能改寫（等級 III）', () => {
  it('聖光反擊：護盾帶破裂爆發（技能攻擊力 30、3 格、光屬性）', () => {
    expect(resolved('holy-shield', line(0, 'branch')).shieldBreakBurst).toEqual({ power: 30, radius: 3, element: 'light' });
  });

  it('精神匯聚強化：回魔加成 5% → 8%、冷卻減免 20% → 25%', () => {
    const mods = resolved('high-heal', line(1, 'o')).buffModifiers!;
    expect([mods.find(m => m.stat === 'mp_regen_max_percent')!.value, mods.find(m => m.stat === 'cooldown_reduction')!.value]).toEqual([8, 25]);
  });

  it('持續治癒：5 秒內每秒回復，總量 ×1.3', () => {
    const s = resolved('group-heal', line(2, 'branch'));
    expect(s.healOverTime).toEqual({ ticks: 5, scale: 1.3 });
    const hot = healOverTimeEffect(s, 100, 0);
    expect(hot.hot).toEqual({ amount: 26, interval: 1000 });
    expect(hot.duration).toBe(5000);
  });

  it('審判之錘：需近戰武器、走普攻公式、維持光屬性', () => {
    const s = resolved('holy-judgment', line(3, 'branch'));
    expect([s.hits, s.power, s.physicalElement]).toEqual([1, 0, 'light']);
    expect(skillMeetsWeaponRequirement(s, 'mace')).toBe(true);
    expect(skillMeetsWeaponRequirement(s, 'bow')).toBe(false);
  });

  it('魔血轉換：扣最大 MP 20%、回復最大 HP 15%', () => {
    const s = resolved('blood-mana', line(4, 'branch'));
    expect([s.selfHpCostPercent, s.mpRestorePercent, s.selfMpCostPercent, s.hpRestorePercent]).toEqual([undefined, undefined, 20, 15]);
    expect(resolveMpAfterSelfCast(s, 500, 1000)).toBe(300);
    expect(resolveHpRestoreOnSelfCast(s, 500, 1000)).toBe(650);
    expect(resolveHpRestoreOnSelfCast(s, 950, 1000)).toBe(1000);
  });

  it('神聖懲擊強化：回血 10% → 15%，技能攻擊力不變', () => {
    const base = instantiateFromTemplate('holy-smite')!;
    const s = resolved('holy-smite', line(5, 'o'));
    expect(s.lifestealPercent).toBe(15);
    expect(s.power).toBe(base.power);
  });
});

describe('聖光反擊：護盾被怪物打破時', () => {
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.5));
  afterEach(() => vi.restoreAllMocks());

  it('護盾破裂回報被打破的效果', () => {
    const shield = { id: 's', category: 'holy-shield', type: 'buff', target: 'player', startTime: 0, duration: Number.MAX_SAFE_INTEGER,
      shieldRemaining: 10, tags: [] } as unknown as ActiveEffect;
    expect(absorbWithShield(50, [shield], 1).brokenEffects).toEqual([shield]);
  });

  it('打破後對自身 3 格內的怪造成光屬性傷害，遠的不受影響', () => {
    const c = priest([]);
    const monster = (id: string) => ({
      templateId: 1, name: id, level: 60, currentHp: 99999, maxHp: 99999, attackMin: 500, attackMax: 500, defense: 0, exp: 0,
      race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 1000,
    }) as MonsterInstance;
    const shield = {
      id: 's', sourceSkillId: 'holy-shield', sourceSkillName: '聖光護盾', category: 'holy-shield', type: 'buff', target: 'player',
      startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: '聖光護盾', description: '',
      shieldRemaining: 1, shieldBreakBurst: { power: 30, radius: 3, element: 'light' },
    } as ActiveEffect;
    useGameStore.setState({ character: c, skills: [], equippedGear: {}, combatLogs: [], activeEffects: [shield] });
    const near = monster('m1');
    const far = monster('m2');
    const r = processMonsterAttack(
      { type: 'monster_attack', monsterId: 'm1', attackType: 'melee' } as never,
      {
        character: useGameStore.getState().character!, equippedGear: [], activeEffects: [shield], skills: [],
        monsterInstances: new Map([['m1', near], ['m2', far]]),
        mapMonsters: [{ id: 'm1', position: { x: 1, y: 0 } }, { id: 'm2', position: { x: 20, y: 20 } }] as never,
      },
    )!;
    expect(r.explosionDamages?.map(d => d.targetId)).toEqual(['m1']);
    expect(near.currentHp).toBeLessThan(99999);
    expect(far.currentHp).toBe(99999);
  });
});
