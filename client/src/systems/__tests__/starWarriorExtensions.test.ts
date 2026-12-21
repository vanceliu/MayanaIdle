/**
 * 戰士技能延伸三條線（原支、智力分支、怒氣分支）、雙刃之星、盾鋒之星、怒氣獲得%（`56-star-chart.md`）；
 * 另含獵手直覺、神聖武裝、煙幕後撤。
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  getMeleeAttackBonus, getHolyArmsBonus, getPlayerBlockRate, getRageGainScale, getShieldEdgeAttack, getTotalAttackSpeedPercent,
  DUAL_WIELD_ATTACK_SPEED_PERCENT,
} from '../combat';
import { processPlayerAttack } from '../arpgEventHandler';
import { getHpRegen } from '../regen';
import { nearestAliveMonster } from '../arpgEngine';
import { skillMeetsWeaponRequirement } from '../scriptRunner';
import { getEffectiveMaxHp, useGameStore } from '../../stores/gameStore';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { HOLY_ARMS_STAT, MAGIC_ATTACK_PCT_STAT, MELEE_ATTACK_STAT } from '../../models/abilitySkill';
import { RAGE_COST_REDUCTION_STAT, RAGE_GAIN_BONUS_STAT, RAGE_PER_SECOND_STAT, resolveRageOnSelfCast } from '../../models/rage';
import { STAR_NODES } from '../../models/starChart';
import { skillTags } from '../../models/skillTags';
import type { Character, ClassName } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { EquipmentInstance } from '../../models/equipment';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';
import type { Skill } from '../../models/skill';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch' | 'rage') => kind === 'o'
  ? [`warrior-m${i}-learn`, `warrior-m${i}-o1`, `warrior-m${i}-o2`, `warrior-m${i}-boost`]
  : [`warrior-m${i}-learn`, `warrior-m${i}-${kind}`, `warrior-m${i}-${kind}1`, `warrior-m${i}-${kind}2`];
function char(className: ClassName, starChart: string[], rage = 0): Character {
  return {
    name: 'W', className, level: 70, exp: 0, expToNext: 100, hp: 1000, mp: 1000, rage,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES[className] }, bonusAttributes: { ...zero }, starChart: [`${className}-start`, ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const resolved = (id: string, starChart: string[], cls: ClassName = 'warrior') =>
  resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], char(cls, starChart));
const mod = (s: Skill, stat: string) => s.buffModifiers?.find(m => m.stat === stat)?.value;
const item = (type: string, slot: 'rightHand' | 'leftHand', over: Partial<EquipmentInstance> = {}) => ({
  templateId: 1, name: type, type, slot, isTwoHanded: false, smallMonsterDamage: 50, largeMonsterDamage: 50,
  quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true, ...over,
}) as unknown as EquipmentInstance;
const sword = item('sword', 'rightHand');
const offSword = item('sword', 'leftHand');
const shield = item('shield', 'leftHand', { smallMonsterDamage: 0, largeMonsterDamage: 0, defense: 4, enhancement: 7, blockRate: 16 });
const dummy = () => ({
  templateId: 1, name: '木樁', level: 60, currentHp: 99999, maxHp: 99999, attackMin: 1, attackMax: 1, defense: 0, exp: 0,
  race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 100000,
}) as MonsterInstance;
const buff = (stat: string, value: number): ActiveEffect => ({
  id: stat, sourceSkillId: stat, sourceSkillName: stat, category: stat, type: 'buff', target: 'player',
  modifiers: [{ stat, value, isPercent: false }], startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: stat, description: '',
});

describe('戰士技能延伸（等級 III）', () => {
  it('戰吼：原支攻擊力 +5%、施放怒氣 +10；智力分支改魔攻 10%；怒氣分支改每秒怒氣 2', () => {
    const boost = resolved('battle-shout', line(0, 'o'));
    expect([mod(boost, 'attack_power'), boost.rageGain]).toEqual([15, 40]);
    const magic = resolved('battle-shout', line(0, 'branch'));
    expect([mod(magic, 'attack_power'), mod(magic, MAGIC_ATTACK_PCT_STAT)]).toEqual([undefined, 10]);
    const rage = resolved('battle-shout', line(0, 'rage'));
    expect(mod(rage, 'attack_power')).toBeUndefined();
    expect(resolveRageOnSelfCast(rage, 0).modifiers).toContainEqual({ stat: RAGE_PER_SECOND_STAT, value: 2, isPercent: false });
  });

  it('戰吼回血：原支 9／18／30（強化不變），怒氣分支、智力分支沒有；增益期間加進自然回血', () => {
    const levels = (kind: 'o' | 'branch' | 'rage') => [2, 3, 4].map(n => mod(resolved('battle-shout', line(0, kind).slice(0, n - (kind === 'o' ? 1 : 0))), 'hp_regen'));
    expect(levels('o')).toEqual([9, 18, 30]);
    expect(mod(resolved('battle-shout', line(0, 'o')), 'hp_regen')).toBe(30);
    expect(levels('rage')).toEqual([undefined, undefined, undefined]);
    expect(levels('branch')).toEqual([undefined, undefined, undefined]);
    const shout = resolved('battle-shout', line(0, 'o').slice(0, 3));
    const effect = { ...buff('battle-shout', 0), modifiers: shout.buffModifiers! };
    const c = char('warrior', line(0, 'o').slice(0, 3));
    expect(getHpRegen(c, false, [], [effect]) - getHpRegen(c, false, [], [])).toBe(30);
  });

  it('戰吼怒氣分支：防禦 +3／+6／+10（固定值）', () => {
    const defense = [2, 3, 4].map(n => resolved('battle-shout', line(0, 'rage').slice(0, n)).buffModifiers?.find(m => m.stat === 'defense'));
    expect(defense.map(m => [m?.value, m?.isPercent])).toEqual([[3, false], [6, false], [10, false]]);
    expect(resolved('battle-shout', line(0, 'rage')).buffEffect).toBe('施放時怒氣 +30，持續期間每秒怒氣 +2，防禦 +10');
  });

  it('怒擊技能攻擊力 30', () => {
    expect(instantiateFromTemplate('rage-strike')!.power).toBe(30);
  });

  it('怒擊：原支技能攻擊力 ×1.2；智力分支走魔法公式；怒氣分支命中怒氣 25、冷卻 −1 秒', () => {
    const base = instantiateFromTemplate('rage-strike')!;
    expect(resolved('rage-strike', line(1, 'o')).power).toBe(Math.floor(base.power * 1.2));
    expect(resolved('rage-strike', line(1, 'branch')).physicalSnapshot).toBe(false);
    const rage = resolved('rage-strike', line(1, 'rage'));
    expect([rage.rageGain, rage.cooldown]).toEqual([25, base.cooldown - 1000]);
    /* 怒氣分支改走普攻公式：1 次普攻，屬普攻類 */
    expect([rage.hits, rage.power, rage.physicalSnapshot]).toEqual([1, 0, false]);
    expect(skillTags(rage)).toContain('basic_attack');
  });

  it('旋風斬：原支範圍 +1 格；血量分支怒氣消耗照原技能 30、當下 HP 5.5% 傷害、5 下 5 秒、標籤只有【技能】', () => {
    const base = instantiateFromTemplate('whirlwind')!;
    const boost = resolved('whirlwind', line(2, 'o'));
    expect([boost.aoeRadius, boost.range]).toEqual([base.aoeRadius! + 1, (base.range ?? 0) + 1]);
    const rageLine = resolved('whirlwind', line(2, 'rage'));
    expect([rageLine.rageCost, rageLine.rageGainPerTarget, rageLine.channelTicks, rageLine.channelIntervalMs, rageLine.hpDamagePercent])
      .toEqual([30, undefined, 5, 1000, 5.5]);
    expect([rageLine.hits, rageLine.randomHits, rageLine.power, rageLine.physicalSnapshot]).toEqual([undefined, undefined, 0, false]);
    expect(rageLine.description).toContain('最多 6 隻造成當下 HP 5.5% 的傷害（滿血時最高；必定命中、不會爆擊、無視防禦減傷）');
    expect(skillTags(rageLine)).toEqual(['skill']);
    /* 技能等級 I／II 為 III 的 30%／60%（§ 56.5） */
    const atLevel = (n: number) => resolved('whirlwind', line(2, 'rage').slice(0, n + 1));
    expect([atLevel(1).hpDamagePercent, atLevel(2).hpDamagePercent]).toEqual([1.65, 3.3]);
    expect(atLevel(1).description).toContain('當下 HP 1.65%');
    expect(resolved('whirlwind', line(2, 'o')).physicalSnapshot).toBe(true);
    expect(resolved('whirlwind', line(2, 'branch')).hits).toBeUndefined();
  });

  it('嗜血：原支普攻回血 15%、持續 +5 秒；智力分支改技能回血 10%；怒氣分支消耗全部（至少 40），每點 +0.25%', () => {
    const boost = resolved('bloodthirst', line(3, 'o'));
    expect([mod(boost, 'attack_lifesteal'), boost.buffDuration]).toEqual([15, 20000]);
    const magic = resolved('bloodthirst', line(3, 'branch'));
    expect([mod(magic, 'attack_lifesteal'), mod(magic, 'skill_lifesteal')]).toEqual([undefined, 10]);
    const rage = resolved('bloodthirst', line(3, 'rage'));
    expect([rage.rageCostAll, rage.rageMin]).toEqual([true, 40]);
    const cast = resolveRageOnSelfCast(rage, 80);
    expect(cast.rage).toBe(0);
    expect(cast.modifiers).toContainEqual({ stat: 'attack_lifesteal', value: 20, isPercent: true });
  });

  it('破甲：原支防禦 −30%、持續 10 秒；怒氣分支不消耗、命中 +10', () => {
    const boost = resolved('sunder', line(4, 'o'));
    expect(boost.applyDebuff!.modifiers![0].value).toBe(-30);
    expect(boost.applyDebuff!.duration).toBe(10000);
    const rage = resolved('sunder', line(4, 'rage'));
    expect([rage.rageCost, rage.rageGain]).toEqual([undefined, 10]);
    /* 怒氣分支改走普攻公式：1 次普攻，防禦下降照舊 */
    expect([rage.hits, rage.power, rage.physicalSnapshot]).toEqual([1, 0, false]);
    expect(rage.applyDebuff?.modifiers?.[0].value).toBe(-20);
  });

  it('斬殺：原支門檻 40%；怒氣分支消耗全部（至少 30），不看目標 HP', () => {
    expect(resolved('execute', line(5, 'o')).executeBelowHpPercent).toBe(40);
    /* 斬殺是躍擊：三條線都保留突進與 8 格射程 */
    for (const l of [line(5, 'o'), line(5, 'branch'), line(5, 'rage')]) {
      expect([resolved('execute', l).dash, resolved('execute', l).range]).toEqual([true, 8]);
      expect(resolved('execute', l).description).toContain('躍至目標相鄰格後斬擊');
    }
    const rage = resolved('execute', line(5, 'rage'));
    expect([rage.rageCostAll, rage.rageMin, rage.rageDamagePerPoint, rage.executeBelowHpPercent]).toEqual([true, 30, 1, undefined]);
    /* 怒氣分支 I／II／III：技能攻擊力與物理段都 ×0.3／0.6／1；每點怒氣加成不打折 */
    const rageLevels = [2, 3, 4].map(n => resolved('execute', line(5, 'rage').slice(0, n)));
    expect(rageLevels.map(s => [s.power, s.physicalScale ?? 1, s.rageDamagePerPoint])).toEqual([[15, 0.3, 1], [30, 0.6, 1], [50, 1, 1]]);
  });

  it('狂暴：原支每點 0.6%、持續 20 秒；智力分支每點魔攻 0.5%；怒氣分支取消減半、獲得怒氣加倍', () => {
    const boost = resolved('berserk', line(6, 'o'));
    expect([boost.rageBonusPerPoint, boost.buffDuration]).toEqual([0.6, 20000]);
    expect(resolveRageOnSelfCast(boost, 100).modifiers).toContainEqual({ stat: 'attack_power', value: 60, isPercent: true });
    const magic = resolveRageOnSelfCast(resolved('berserk', line(6, 'branch')), 100).modifiers;
    expect(magic).toContainEqual({ stat: MAGIC_ATTACK_PCT_STAT, value: 50, isPercent: true });
    const rage = resolved('berserk', line(6, 'rage'));
    expect(mod(rage, RAGE_COST_REDUCTION_STAT)).toBeUndefined();
    expect(resolveRageOnSelfCast(rage, 60).modifiers).toContainEqual({ stat: RAGE_GAIN_BONUS_STAT, value: 100, isPercent: true });
  });
});

describe('怒氣獲得倍率', () => {
  it('星盤怒氣獲得% 與狂暴怒氣分支相乘', () => {
    const node = STAR_NODES.find(n => n.effects.some(e => e.key === 'mpPct'))!;
    const pct = node.effects.find(e => e.key === 'mpPct')!.value;
    const c = char('warrior', [node.id]);
    expect(getRageGainScale(c, [])).toBeCloseTo(1 + pct / 100);
    const doubled = { ...buff(RAGE_GAIN_BONUS_STAT, 100), modifiers: [{ stat: RAGE_GAIN_BONUS_STAT, value: 100, isPercent: true }] };
    expect(getRageGainScale(c, [], [doubled])).toBeCloseTo((1 + pct / 100) * 2);
    expect(getRageGainScale(char('knight', [node.id]), [])).toBe(1);
  });

  it('施放與命中的怒氣獲得乘上倍率', () => {
    const shout = resolved('battle-shout', []);
    expect(resolveRageOnSelfCast(shout, 0, 100, 1.5).rage).toBe(45);
  });
});

describe('實際流程', () => {
  const ctx = (c: Character, gear: EquipmentInstance[], activeEffects: ActiveEffect[], monsters: string[]) => ({
    character: c, equippedGear: gear, activeEffects, skills: [],
    monsterInstances: new Map(monsters.map(id => [id, dummy()])),
    mapMonsters: monsters.map((id, i) => ({ id, position: { x: 6 + i, y: 5 }, isBoss: false })) as never,
  });
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.3));
  afterEach(() => vi.restoreAllMocks());

  it('雙刃之星：普攻左右手同時出手，兩下各 ×40%；取消雙持攻速 +10%', () => {
    const plain = char('warrior', ['warrior-dual']);
    const dual = char('warrior', ['warrior-dual', 'warrior-dual-bonus', 'warrior-dual-strike']);
    const gear = [sword, offSword];
    useGameStore.setState({ character: plain, activeEffects: [], skills: [], equippedGear: { rightHand: sword, leftHand: offSword } });
    const one = processPlayerAttack({ type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: ['m1'] }, ctx(plain, gear, [], ['m1']));
    useGameStore.setState({ character: dual });
    const two = processPlayerAttack({ type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: ['m1'] }, ctx(dual, gear, [], ['m1']));
    expect(two.damages[0].hits).toHaveLength(one.damages[0].hits!.length * 2);
    expect(two.damages[0].hits![0].damage).toBeLessThan(one.damages[0].hits![0].damage);
    expect(getTotalAttackSpeedPercent(gear, [], plain) - getTotalAttackSpeedPercent(gear, [], dual)).toBe(DUAL_WIELD_ATTACK_SPEED_PERCENT - 3);
  });

  /** 血量分支測試用：HP 設為有效最大 HP × ratio */
  const atHp = (ratio: number, effects: ActiveEffect[] = []) => {
    const base = char('warrior', line(2, 'rage'), 50);
    return { ...base, hp: Math.floor(getEffectiveMaxHp(base, { rightHand: sword }, effects) * ratio) };
  };
  const whirl = (c: Character, effects: ActiveEffect[], defenseM2 = 0) => {
    const skill = { ...resolved('whirlwind', line(2, 'rage')), lastUsedAt: -1e9 };
    useGameStore.setState({ character: c, activeEffects: effects, skills: [skill], equippedGear: { rightHand: sword } });
    const context = ctx(c, [sword], effects, ['m1', 'm2']);
    context.monsterInstances.get('m2')!.defense = defenseM2;
    return processPlayerAttack({ type: 'player_attack', action: { type: 'skill', skillId: skill.id }, targetMonsterIds: ['m1', 'm2'], skill }, context);
  };

  it('旋風斬血量分支：範圍內每隻受當下 HP × 5.5%，滿血最高；不爆擊、不吃防禦；扣怒氣 30、命中不加怒氣', () => {
    const full = atHp(1);
    const r = whirl(full, [], 500);
    const expected = Math.floor(full.hp * 5.5 / 100);
    expect(expected).toBeGreaterThan(0);
    expect(r.damages.map(d => [d.targetId, d.damage, d.isCrit, d.isMiss])).toEqual([['m1', expected, false, false], ['m2', expected, false, false]]);
    expect(useGameStore.getState().character!.rage).toBe(20);
    const half = atHp(0.5);
    expect(whirl(half, []).damages[0].damage).toBe(Math.floor(half.hp * 5.5 / 100));
  });

  it('旋風斬血量分支：屬技能類，吃技能回血；攻擊力加成不影響傷害', () => {
    const percent = (stat: string, value: number): ActiveEffect => ({ ...buff(stat, value), modifiers: [{ stat, value, isPercent: true }] });
    const effects = [percent('skill_lifesteal', 10), percent('attack_power', 50)];
    const c = atHp(0.5, effects);
    const r = whirl(c, effects);
    const expected = Math.floor(c.hp * 5.5 / 100);
    expect(r.damages.map(d => d.damage)).toEqual([expected, expected]);
    expect(useGameStore.getState().character!.hp).toBe(c.hp + 2 * Math.floor(expected * 10 / 100));
  });

  it('破甲怒氣分支：走 1 次普攻，命中後目標防禦下降照舊、怒氣 +10', () => {
    const c = char('warrior', line(4, 'rage'), 0);
    const skill = { ...resolved('sunder', line(4, 'rage')), lastUsedAt: -1e9 };
    useGameStore.setState({ character: c, activeEffects: [], skills: [skill], equippedGear: { rightHand: sword } });
    const r = processPlayerAttack({ type: 'player_attack', action: { type: 'skill', skillId: skill.id }, targetMonsterIds: ['m1'], skill }, ctx(c, [sword], [], ['m1']));
    expect(r.damages[0].hits).toHaveLength(1);
    expect(r.damages[0].isMiss).toBe(false);
    const debuff = useGameStore.getState().activeEffects.find(e => e.type === 'debuff' && e.targetMonsterId === 'm1');
    expect(debuff?.modifiers?.[0]).toMatchObject({ stat: 'defense', value: -20 });
    expect(useGameStore.getState().character!.rage).toBe(10);
  });

  it('斬殺怒氣分支：消耗 100 點的傷害為消耗 30 點的約 2 / 1.3 倍', () => {
    const skill = { ...resolved('execute', line(5, 'rage')), lastUsedAt: -1e9 };
    const hit = (rage: number) => {
      const c = char('warrior', line(5, 'rage'), rage);
      useGameStore.setState({ character: c, activeEffects: [], skills: [skill], equippedGear: { rightHand: sword } });
      return processPlayerAttack({ type: 'player_attack', action: { type: 'skill', skillId: skill.id }, targetMonsterIds: ['m1'], skill }, ctx(c, [sword], [], ['m1'])).damages[0].damage;
    };
    const low = hit(30);
    expect(hit(100) / low).toBeCloseTo(2 / 1.3, 1);
    expect(useGameStore.getState().character!.rage).toBe(0);
  });
});

describe('盾鋒之星', () => {
  it('持盾時盾牌防禦（含強化）50% 轉為額外攻擊力；格擋率 −8', () => {
    const c = char('warrior', ['warrior-dual', 'warrior-dual-bonus', 'warrior-shield-edge']);
    expect(getShieldEdgeAttack(c, [sword, shield])).toBe(5);
    expect(getShieldEdgeAttack(c, [sword])).toBe(0);
    expect(getPlayerBlockRate([sword, shield], [], char('warrior', [])) - getPlayerBlockRate([sword, shield], [], c)).toBe(8);
  });
});

describe('其他職業', () => {
  it('獵手直覺：需近戰武器；不加遠攻，改為近戰攻擊力 +3（只對非遠程武器）', () => {
    const s = resolved('hawk-eye', ['elf-m3-learn', 'elf-m3-branch', 'elf-m3-branch1', 'elf-m3-branch2'], 'elf');
    expect([mod(s, 'ranged_attack'), mod(s, MELEE_ATTACK_STAT)]).toEqual([undefined, 3]);
    expect(skillMeetsWeaponRequirement(s, 'bow')).toBe(false);
    expect(getMeleeAttackBonus(sword, [buff(MELEE_ATTACK_STAT, 3)])).toBe(3);
    expect(getMeleeAttackBonus(item('bow', 'rightHand'), [buff(MELEE_ATTACK_STAT, 3)])).toBe(0);
  });

  it('神聖武裝：不免疫負面狀態，近戰普攻附加光屬性 30', () => {
    const s = resolved('holy-domain', ['priest-m6-learn', 'priest-m6-branch', 'priest-m6-branch1', 'priest-m6-branch2'], 'priest');
    expect([s.immuneDebuff, mod(s, HOLY_ARMS_STAT)]).toEqual([undefined, 30]);
    expect(getHolyArmsBonus(item('mace', 'rightHand'), [buff(HOLY_ARMS_STAT, 30)])).toBe(30);
  });

  it('煙幕後撤：不再絕對迴避、沒有持續效果，改為後退 2 格', () => {
    const s = resolved('smoke-bomb', ['thief-m2-learn', 'thief-m2-branch', 'thief-m2-branch1', 'thief-m2-branch2'], 'thief');
    expect([s.evadeCharges, s.buffDuration, s.retreat]).toEqual([undefined, 0, 2]);
    const monster = (x: number, hp: number) => ({ instance: { currentHp: hp }, mapMonster: { position: { x, y: 0 } } });
    const engine = { monsters: new Map([['far', monster(9, 10)], ['dead', monster(1, 0)], ['near', monster(4, 10)]]) } as never;
    expect(nearestAliveMonster(engine, { x: 0, y: 0 })).toEqual({ x: 4, y: 0 });
  });
});
