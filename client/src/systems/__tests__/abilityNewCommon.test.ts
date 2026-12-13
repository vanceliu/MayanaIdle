/**
 * 隨機技能新增 5 種（`07-affix-ability.md` § 7S.5）：蓄勢、爆擊亢奮、處決（武器），擊殺回復、還擊（飾品）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { processPlayerAttack } from '../arpgEventHandler';
import { applyMonsterAttacks } from '../combatLoop';
import { createMapInstance, attachInstance } from '../mapInstance';
import { useGameStore } from '../../stores/gameStore';
import { useMapControlStore } from '../../stores/mapControlStore';
import { useMapMonsterStore, type MapMonster } from '../../stores/mapMonsterStore';
import { defaultSession } from '../../stores/session';
import { getSkillTemplate } from '../../models/skillTemplate';
import { CRIT_FRENZY_CATEGORY, MOMENTUM_CATEGORY } from '../../models/abilitySkill';
import { UNTIMED_EFFECT_MS, type ActiveEffect } from '../../models/effect';
import type { Ability } from '../../models/ability';
import type { Character } from '../../models/character';
import type { EquipmentInstance } from '../../models/equipment';
import type { MonsterInstance } from '../../models/monster';
import type { Skill } from '../../models/skill';
import type { MapData } from '../../models/mapControl';

if (typeof globalThis.window === 'undefined') {
  (globalThis as any).window = {
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

const NOW = 950_000;

function knight(over: Partial<Character> = {}): Character {
  return {
    userId: 1, id: 1, name: 'K', className: 'knight', level: 70, exp: 0, expToNext: 1_000_000, hp: 500, mp: 1000,
    baseAttributes: { STR: 25, AGI: 15, VIT: 14, SPI: 10, INT: 10, CHA: 10 },
    bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
    gold: 0, currentArea: 'dawn-plains', currentZone: 'newbie-neutral', currentRegion: 'dawn-plains', currentFloor: null,
    skills: [], areaEnteredAt: NOW, createdAt: NOW, starChart: ['knight-start', 'knight-m0-learn', 'knight-m1-learn', 'knight-m6-learn'], ...over,
  };
}
const monster = (over: Partial<MonsterInstance> = {}): MonsterInstance => ({
  templateId: 1, name: '木樁', level: 60, currentHp: 99999, maxHp: 99999, attackMin: 60, attackMax: 60, defense: 0, exp: 1,
  race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 100_000, ...over,
});
const sword = (ability?: Ability): EquipmentInstance => ({
  id: 9, templateId: 1019, name: '劍', type: 'sword', slot: 'rightHand', isTwoHanded: false, smallMonsterDamage: 10, largeMonsterDamage: 10,
  quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true, ...(ability ? { ability } : {}),
}) as EquipmentInstance;
const ring = (ability: Ability): EquipmentInstance => ({
  id: 50, templateId: 1, name: '戒指', type: 'armor', slot: 'ring1', isTwoHanded: false, quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true, ability,
}) as EquipmentInstance;
const skillOf = (id: string): Skill => ({ ...getSkillTemplate(id)!, lastUsedAt: 0 });
const mapMonsters = [{ id: 'm1', position: { x: 6, y: 5 }, isBoss: false }, { id: 'm2', position: { x: 6, y: 6 }, isBoss: false }] as unknown as MapMonster[];
const effects = (category: string) => useGameStore.getState().activeEffects.filter(e => e.category === category);

function run(gear: EquipmentInstance[], targets: Record<string, MonsterInstance>, skill?: Skill) {
  const gs = useGameStore.getState();
  return processPlayerAttack(
    { type: 'player_attack', action: skill ? { type: 'skill', skillId: skill.id } : { type: 'normal_attack' }, targetMonsterIds: Object.keys(targets), ...(skill ? { skill } : {}) },
    { character: gs.character!, equippedGear: gear, activeEffects: gs.activeEffects, skills: gs.skills, monsterInstances: new Map(Object.entries(targets)), mapMonsters },
  );
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW + 100);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  useGameStore.setState({ character: knight(), skills: [], equippedGear: {}, activeEffects: [], combatLogs: [], bagItems: [] });
});
afterEach(() => vi.restoreAllMocks());

describe('蓄勢', () => {
  it('施放輔助類技能後掛不限時 buff；下一次攻擊類技能傷害 ×(1 + X%) 並用掉；普攻不用掉', () => {
    const gear = [sword({ type: 'momentum', params: { percent: 20 } })];
    const vengeance = skillOf('vengeance');
    const rend = skillOf('rend');
    useGameStore.setState({ skills: [vengeance, rend] });
    const base = run(gear, { m1: monster() }, rend).damages[0].damage;
    useGameStore.setState({ activeEffects: [], skills: [skillOf('vengeance'), skillOf('rend')] });
    run(gear, {}, skillOf('iron-shield'));
    expect(effects(MOMENTUM_CATEGORY)).toHaveLength(1);
    expect(effects(MOMENTUM_CATEGORY)[0].duration).toBe(UNTIMED_EFFECT_MS);
    run(gear, { m1: monster() });
    expect(effects(MOMENTUM_CATEGORY)).toHaveLength(1);
    const boosted = run(gear, { m1: monster() }, skillOf('rend')).damages[0].damage;
    expect(boosted).toBe(Math.floor(base * 1.2));
    expect(effects(MOMENTUM_CATEGORY)).toHaveLength(0);
  });

  it('攻擊類技能施放不給蓄勢', () => {
    run([sword({ type: 'momentum', params: { percent: 20 } })], { m1: monster() }, skillOf('rend'));
    expect(effects(MOMENTUM_CATEGORY)).toHaveLength(0);
  });
});

describe('爆擊亢奮', () => {
  it('爆擊時取得爆擊傷害 +X% 的 buff，持續 N 秒；沒爆擊不給', () => {
    const gear = [sword({ type: 'crit_frenzy', params: { critDamage: 20, duration: 4000 } })];
    run(gear, { m1: monster() });
    expect(effects(CRIT_FRENZY_CATEGORY)).toHaveLength(0);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    run(gear, { m1: monster() });
    const buff = effects(CRIT_FRENZY_CATEGORY);
    expect(buff).toHaveLength(1);
    expect([buff[0].duration, buff[0].modifiers]).toEqual([4000, [{ stat: 'crit_damage', value: 20, isPercent: true }]]);
    run(gear, { m1: monster() });
    expect(effects(CRIT_FRENZY_CATEGORY)).toHaveLength(1);
  });
});

describe('處決', () => {
  it('出手當下目標 HP 低於 T% 時直接傷害 ×(1 + X%)', () => {
    const gear = [sword({ type: 'executioner', params: { threshold: 25, bonus: 20 } })];
    const plain = run([sword()], { m1: monster({ currentHp: 20000 }) }).damages[0].damage;
    expect(run(gear, { m1: monster({ currentHp: 30000 }) }).damages[0].damage).toBe(plain);
    expect(run(gear, { m1: monster({ currentHp: 20000 }) }).damages[0].damage).toBe(Math.floor(plain * 1.2));
  });
});

describe('擊殺回復', () => {
  it('每擊殺一隻回 X HP，不超過最大 HP', () => {
    useGameStore.setState({ character: knight({ hp: 100 }) });
    const r = run([sword(), ring({ type: 'kill_heal', params: { heal: 30 } })], { m1: monster({ currentHp: 1 }) });
    expect(useGameStore.getState().character!.hp).toBe(130);
    expect(r.logs.some(l => l.text === '擊殺回復 30 HP')).toBe(true);
    run([sword(), ring({ type: 'kill_heal', params: { heal: 30 } })], { m1: monster() });
    expect(useGameStore.getState().character!.hp).toBe(130);
  });
});

describe('還擊', () => {
  const MAP: MapData = {
    id: 'test-map', name: 'Test Map', width: 12, height: 12, spawnPoint: { x: 5, y: 5 }, autoSpawn: false,
    tiles: Array.from({ length: 12 }, () => Array(12).fill(0)),
  };
  const evade = (): ActiveEffect => ({
    id: 'buff-smoke', sourceSkillId: 'smoke-bomb', sourceSkillName: '煙霧彈', category: 'evasion', type: 'buff', target: 'player',
    modifiers: [], startTime: NOW, duration: 10000, tags: [], name: '煙霧彈', description: '', evadeCharges: 1,
  });

  function setup(attackType: 'melee' | 'ranged', skills: Skill[] = [], className: Character['className'] = 'knight') {
    const instance = createMapInstance('test', useMapMonsterStore);
    attachInstance(defaultSession, instance);
    useMapMonsterStore.setState({
      monsters: [{
        id: 'm1', position: { x: 6, y: 5 }, targetPosition: { x: 5, y: 5 }, speed: 1, path: [], pathIndex: 0, pathRecalcTimer: 0, moveTimer: 0,
        lastPathPlayerPos: { x: 5, y: 5 }, isBoss: false, attackRange: 1.5,
      } as MapMonster],
      combatMonsterIds: [], maxMonsters: 5,
    });
    useMapControlStore.setState({
      currentMap: MAP, playerPosition: { x: 5, y: 5 }, prevPlayerPosition: { x: 5, y: 5 }, currentPath: [], pathIndex: 0, isMoving: false, autoMove: false, paused: false,
    });
    useGameStore.setState({
      character: knight({ className }), skills, activeEffects: [evade()], combatLogs: [], bagItems: [],
      equippedGear: { rightHand: sword(), ring1: ring({ type: 'riposte', params: { chance: 10 } }) } as never,
    });
    defaultSession.combat.monsterInstances.set('m1', monster({ attackType }));
    return instance;
  }
  const strikes = (instance: ReturnType<typeof setup>, attackType: 'melee' | 'ranged') =>
    applyMonsterAttacks(instance, [{ type: 'monster_attack', monsterId: 'm1', attackType }]).filter(v => v.kind === 'player_attack');

  it('迴避成功時擲中機率就反擊 1 次普攻，不限攻擊類型', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(strikes(setup('ranged'), 'ranged')).toHaveLength(1);
    expect(useGameStore.getState().combatLogs.some(l => l.text === '還擊！')).toBe(true);
  });

  it('沒擲中不反擊', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(strikes(setup('melee'), 'melee')).toHaveLength(0);
  });

  it('閃避反擊已反擊的那次不觸發還擊', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(strikes(setup('melee', [skillOf('dodge-counter')], 'thief'), 'melee')).toHaveLength(1);
    expect(useGameStore.getState().combatLogs.some(l => l.text === '還擊！')).toBe(false);
  });
});
