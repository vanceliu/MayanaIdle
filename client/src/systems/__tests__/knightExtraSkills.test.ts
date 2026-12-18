/**
 * 騎士 8～10 級職業魔法：橫掃、守護誓言、戰場復甦（`23-class-magic.md` § 23.3、`56-star-chart.md` § 56.5）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { processMonsterAttack } from '../arpgEventHandler';
import { scalePartyBuff } from '../partySupport';
import { useGameStore } from '../../stores/gameStore';
import { CLASS_SKILLS } from '../../models/classSkills';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { normalizeStarAllocation } from '../../models/starChart';
import { skillTags } from '../../models/skillTags';
import { resolveHpRestoreOnSelfCast, type Skill } from '../../models/skill';
import { STAR_MELEE_THORNS_STAT } from '../../models/abilitySkill';
import { CLASS_BASE_ATTRIBUTES, type Character } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';
import type { MapMonster } from '../../stores/mapMonsterStore';

if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = {
    setInterval: globalThis.setInterval.bind(globalThis), clearInterval: globalThis.clearInterval.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch') => kind === 'o'
  ? [`knight-m${i}-learn`, `knight-m${i}-o1`, `knight-m${i}-o2`, `knight-m${i}-boost`]
  : [`knight-m${i}-learn`, `knight-m${i}-branch`, `knight-m${i}-branch1`, `knight-m${i}-branch2`];
function knight(starChart: string[] = [], level = 70): Character {
  return {
    userId: 1, id: 1, name: 'K', className: 'knight', level, exp: 0, expToNext: 100, hp: 500, mp: 300,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.knight }, bonusAttributes: { ...zero }, starChart: ['knight-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0,
  };
}
const resolved = (id: string, starChart: string[]) => resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], knight(starChart));
const mod = (s: Skill, stat: string) => s.buffModifiers?.find(m => m.stat === stat)?.value;
const def = (id: string) => CLASS_SKILLS.find(s => s.id === id)!.skill;

describe('定義', () => {
  it('橫掃：40 ＋ 物理、MP 20、冷卻 8 秒、90° 扇形長 2 格最多 5 隻', () => {
    expect(def('sweep')).toMatchObject({ power: 40, physicalSnapshot: true, mpCost: 20, cooldown: 8000, aoeCenter: 'self', aoeRadius: 2, aoeAngle: 90, maxTargets: 5 });
  });

  it('守護誓言：全隊減傷 10%、15 秒、MP 40、冷卻 60 秒、隊友 80%', () => {
    expect(def('guardian-oath')).toMatchObject({ type: 'buff', mpCost: 40, cooldown: 60000, buffDuration: 15000, party: true, partyScale: 0.8 });
    expect(mod(def('guardian-oath') as Skill, 'damageReduction')).toBe(10);
  });

  it('戰場復甦：回復最大 HP 15%、MP 30、冷卻 120 秒', () => {
    expect(def('battle-revival')).toMatchObject({ type: 'buff', mpCost: 30, cooldown: 120000, hpRestorePercent: 15 });
    expect(resolveHpRestoreOnSelfCast(def('battle-revival'), 100, 1000)).toBe(250);
  });

  it('Lv50 可同時學衝鋒突進與橫掃', () => {
    const wanted = ['knight-start', 'knight-m4-learn', 'knight-m7-learn'];
    expect(normalizeStarAllocation(wanted, 'knight', 50)).toEqual(expect.arrayContaining(wanted));
  });
});

describe('星盤兩條線（等級 III）', () => {
  it('橫掃：原支 120°、目標 6；分支走普攻公式（扇形內每隻 1 次），冷卻 30 秒', () => {
    const boost = resolved('sweep', line(7, 'o'));
    expect([boost.aoeAngle, boost.maxTargets]).toEqual([120, 6]);
    const basic = resolved('sweep', line(7, 'branch'));
    expect([basic.hits, basic.randomHits, basic.power, basic.physicalSnapshot, basic.cooldown]).toEqual([1, undefined, 0, false, 30000]);
    expect(skillTags(basic)).toContain('basic_attack');
  });

  it('守護誓言：原支減傷 15%、20 秒；反擊誓言減傷照舊＋近戰反彈 20%', () => {
    const boost = resolved('guardian-oath', line(8, 'o'));
    expect([mod(boost, 'damageReduction'), boost.buffDuration]).toEqual([15, 20000]);
    const counter = resolved('guardian-oath', line(8, 'branch'));
    expect([mod(counter, 'damageReduction'), mod(counter, STAR_MELEE_THORNS_STAT)]).toEqual([10, 20]);
  });

  it('戰場復甦：原支回復 20%、冷卻 90 秒；鮮血復甦回復 10%、冷卻 60 秒、10 秒普攻回血 +10%', () => {
    const boost = resolved('battle-revival', line(9, 'o'));
    expect([boost.hpRestorePercent, boost.cooldown]).toEqual([20, 90000]);
    const blood = resolved('battle-revival', line(9, 'branch'));
    expect([blood.hpRestorePercent, blood.cooldown, blood.buffDuration, mod(blood, 'attack_lifesteal')]).toEqual([10, 60000, 10000, 10]);
  });
});

describe('隊友效果 80%', () => {
  it('減傷與近戰反彈都打 8 折', () => {
    const counter = resolved('guardian-oath', line(8, 'branch'));
    const buff = {
      id: 'b', sourceSkillId: counter.id, sourceSkillName: counter.name, category: 'guardian-oath', type: 'buff', target: 'player',
      modifiers: counter.buffModifiers, startTime: 0, duration: 15000, tags: [], name: counter.name, description: '',
    } as ActiveEffect;
    const shared = scalePartyBuff(buff, 0.8);
    expect(shared.modifiers!.map(m => [m.stat, m.value])).toEqual([['damageReduction', 8], [STAR_MELEE_THORNS_STAT, 16]]);
    expect(shared.description).toContain('減傷 +8%');
  });
});

describe('反擊誓言只對近戰反彈', () => {
  const mapMonsters = [{ id: 'm1', position: { x: 1, y: 1 }, isBoss: false }] as unknown as MapMonster[];
  const monster = (attackType: 'melee' | 'ranged' | 'magic'): MonsterInstance => ({
    templateId: 1, name: '怪', level: 40, currentHp: 5000, maxHp: 5000, attackMin: 100, attackMax: 100, defense: 0, exp: 0,
    race: 'normal', size: 'small', element: 'none', isBoss: false, attackType, attackRange: 1.5, attackInterval: 1000,
  });
  const thorns: ActiveEffect = {
    id: 't', sourceSkillId: 'guardian-oath', sourceSkillName: '反擊誓言', category: 'guardian-oath', type: 'buff', target: 'player',
    modifiers: [{ stat: STAR_MELEE_THORNS_STAT, value: 20, isPercent: false }], startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: '反擊誓言', description: '',
  };

  beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.99); });
  afterEach(() => vi.restoreAllMocks());

  const attackedBy = (type: 'melee' | 'ranged' | 'magic') => {
    const ch = knight();
    const inst = monster(type);
    useGameStore.setState({ character: ch, activeEffects: [thorns], combatLogs: [] });
    const r = processMonsterAttack({ type: 'monster_attack', monsterId: 'm1' },
      { character: ch, equippedGear: [], activeEffects: [thorns], skills: [], monsterInstances: new Map([['m1', inst]]), mapMonsters })!;
    return { lost: 5000 - inst.currentHp, damage: r.damage };
  };

  it('近戰命中反彈實際受到傷害 20%；遠程、魔法不反彈', () => {
    const melee = attackedBy('melee');
    expect(melee.lost).toBe(Math.floor(melee.damage * 0.2));
    expect(attackedBy('ranged').lost).toBe(0);
    expect(attackedBy('magic').lost).toBe(0);
  });
});
