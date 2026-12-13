/**
 * 騎士技能延伸的新設計效果（`56-star-chart.md` § 56.5「技能延伸」）：震盪盾擊、撕裂、反擊之壁、挑釁怒吼強化、
 * 衝鋒突進強化、衝鋒震地、復仇之刃強化。
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { processMonsterAttack, processPlayerAttack } from '../arpgEventHandler';
import { useGameStore } from '../../stores/gameStore';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { STAR_THORNS_STAT } from '../../models/abilitySkill';
import type { Character } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { Skill } from '../../models/skill';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
/** 騎士第 i 招：生效＋整條線到等級 III（原支含強化，分支含分支效果） */
const line = (i: number, kind: 'o' | 'branch') => kind === 'o'
  ? [`knight-m${i}-learn`, `knight-m${i}-o1`, `knight-m${i}-o2`, `knight-m${i}-boost`]
  : [`knight-m${i}-learn`, `knight-m${i}-branch`, `knight-m${i}-branch1`, `knight-m${i}-branch2`];
function knight(starChart: string[]): Character {
  return {
    name: 'K', className: 'knight', level: 70, exp: 0, expToNext: 100, hp: 1000, mp: 500,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.knight }, bonusAttributes: { ...zero }, starChart: ['knight-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const resolved = (id: string, starChart: string[]) => resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], knight(starChart));

describe('技能改寫（等級 III）', () => {
  it('震盪盾擊：暈眩擴散到 3 格內，暈眩時間 ×0.5', () => {
    const base = resolved('shield-bash', line(0, 'o').slice(0, 3));
    const s = resolved('shield-bash', line(0, 'branch'));
    expect(s.debuffSpreadRadius).toBe(3);
    expect(s.applyDebuff!.duration).toBe(Math.floor(base.applyDebuff!.duration! * 0.5));
  });

  it('撕裂：流血擴散到 3 格內', () => {
    expect(resolved('rend', line(1, 'branch')).debuffSpreadRadius).toBe(3);
  });

  it('反擊之壁：減傷 ×0.75、反彈 30%', () => {
    const s = resolved('iron-shield', line(2, 'branch'));
    expect(s.buffModifiers!.find(m => m.stat === 'damageReduction')!.value).toBe(30);
    expect(s.buffModifiers!.find(m => m.stat === STAR_THORNS_STAT)!.value).toBe(30);
  });

  it('挑釁怒吼強化：降攻 30%、持續 +5 秒', () => {
    const base = instantiateFromTemplate('taunt')!;
    const s = resolved('taunt', line(3, 'o'));
    expect(s.applyDebuff!.modifiers!.find(m => m.stat === 'attack')!.value).toBe(-30);
    expect(s.applyDebuff!.duration).toBe(base.applyDebuff!.duration! + 5000);
  });

  it('衝鋒突進強化：射程 +2、技能攻擊力 ×1.2；衝鋒震地改走魔法公式並帶落點擴散', () => {
    const base = instantiateFromTemplate('charge')!;
    const boost = resolved('charge', line(4, 'o'));
    expect(boost.range).toBe(base.range! + 2);
    expect(boost.power).toBe(Math.floor(base.power * 1.2));
    const quake = resolved('charge', line(4, 'branch'));
    expect(quake.physicalSnapshot).toBe(false);
    expect(quake.landingSplash).toEqual({ radius: 3, percent: 50, slowPercent: 30, slowMs: 3000 });
  });

  it('復仇之刃強化：攻擊力上限 70%、持續 +5 秒', () => {
    const s = resolved('vengeance', line(6, 'o'));
    expect(s.selfBuff!.scaleByMissingHp!.maxPercent).toBe(70);
    expect(s.selfBuff!.duration).toBe(15000);
  });
});

describe('實際流程', () => {
  const monster = (id: string) => ({
    templateId: 1, name: id, level: 60, currentHp: 99999, maxHp: 99999, attackMin: 100, attackMax: 100, defense: 0, exp: 0,
    race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 1000,
  }) as MonsterInstance;
  const mapMonsters = [
    { id: 'm1', position: { x: 6, y: 5 }, isBoss: false },
    { id: 'm2', position: { x: 7, y: 6 }, isBoss: false },
    { id: 'm3', position: { x: 15, y: 15 }, isBoss: false },
  ] as never;
  const cast = (c: Character, skill: Skill, instances: Map<string, MonsterInstance>) => {
    useGameStore.setState({ character: c, activeEffects: [], skills: [skill], equippedGear: {}, combatLogs: [] });
    return processPlayerAttack(
      { type: 'player_attack', action: { type: 'skill', skillId: skill.id }, targetMonsterIds: ['m1'], skill },
      { character: c, equippedGear: [], activeEffects: [], skills: [skill], monsterInstances: instances, mapMonsters },
    );
  };
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.5));
  afterEach(() => vi.restoreAllMocks());

  it('震盪盾擊：主目標與 3 格內的怪都暈眩，遠的不受影響', () => {
    const c = knight(line(0, 'branch'));
    const skill = resolveSkill({ ...instantiateFromTemplate('shield-bash')!, lastUsedAt: -1e9 }, [], c);
    cast(c, skill, new Map(['m1', 'm2', 'm3'].map(id => [id, monster(id)])));
    const stunned = useGameStore.getState().activeEffects.filter(e => e.category === 'stun').map(e => e.targetMonsterId).sort();
    expect(stunned).toEqual(['m1', 'm2']);
  });

  it('衝鋒震地：落點附近的怪受主目標傷害 50% 並減速', () => {
    const c = knight(line(4, 'branch'));
    const skill = resolveSkill({ ...instantiateFromTemplate('charge')!, lastUsedAt: -1e9 }, [], c);
    const instances = new Map(['m1', 'm2', 'm3'].map(id => [id, monster(id)]));
    const r = cast(c, skill, instances);
    const main = r.damages.find(d => d.targetId === 'm1')!.damage;
    expect(r.damages.find(d => d.targetId === 'm2')?.damage).toBe(Math.floor(main * 0.5));
    expect(r.damages.some(d => d.targetId === 'm3')).toBe(false);
    expect(useGameStore.getState().activeEffects.some(e => e.category === 'slow' && e.targetMonsterId === 'm2')).toBe(true);
  });

  it('反擊之壁 buff 期間被命中：反彈實際受到傷害的 30%', () => {
    const c = knight([]);
    const m1 = monster('m1');
    useGameStore.setState({
      character: c, skills: [], equippedGear: {}, combatLogs: [],
      activeEffects: [{ id: 'b', sourceSkillId: 'iron-shield', sourceSkillName: '鋼鐵護盾', category: 'defense-buff', type: 'buff', target: 'player',
        modifiers: [{ stat: STAR_THORNS_STAT, value: 30, isPercent: false }], startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: '鋼鐵護盾', description: '' }],
    });
    const gs = useGameStore.getState();
    const r = processMonsterAttack(
      { type: 'monster_attack', monsterId: 'm1', attackType: 'melee' } as never,
      { character: gs.character!, equippedGear: [], activeEffects: gs.activeEffects, skills: [], monsterInstances: new Map([['m1', m1]]), mapMonsters },
    )!;
    expect(r.thorns?.damage).toBeGreaterThan(0);
    expect(m1.currentHp).toBe(99999 - r.thorns!.damage);
  });
});
