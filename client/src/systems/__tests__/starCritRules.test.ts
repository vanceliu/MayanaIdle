/**
 * 星盤爆擊類命星與星座（`56-star-chart.md` § 56.6 命星）：精準一擊、必然爆擊、元素超載、爆擊觸發星座。
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  ELEMENTAL_OVERLOAD_CATEGORY, ELEMENTAL_OVERLOAD_STAT, calculatePlayerAttack, rollStarCrit, starCritMultiplier, starHitPct,
} from '../combat';
import { processPlayerAttack, STAR_ON_CRIT } from '../arpgEventHandler';
import { useGameStore } from '../../stores/gameStore';
import { STAR_NODES } from '../../models/starChart';
import type { Character, ClassName } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { EquipmentInstance } from '../../models/equipment';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const node = (name: string) => STAR_NODES.find(n => n.name === name)!.id;
function char(starChart: string[], className: ClassName = 'thief', over: Partial<Character> = {}): Character {
  return {
    name: 'T', className, level: 60, exp: 0, expToNext: 100, hp: 100, mp: 10,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES[className] }, bonusAttributes: { ...zero }, starChart,
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1, ...over,
  };
}
const sword = {
  templateId: 1, name: '劍', type: 'sword', slot: 'rightHand', isTwoHanded: false, smallMonsterDamage: 50, largeMonsterDamage: 50,
  quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true,
} as unknown as EquipmentInstance;
const dummy = () => ({
  templateId: 1, name: '木樁', level: 60, currentHp: 99999, maxHp: 99999, attackMin: 1, attackMax: 1, defense: 0, exp: 0,
  race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 100000,
}) as MonsterInstance;

afterEach(() => vi.restoreAllMocks());

describe('爆擊與命中規則', () => {
  it('精準一擊：必定命中、永不爆擊（優先於必然爆擊）', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const c = char([node('精準一擊')]);
    const r = calculatePlayerAttack(c, sword, dummy(), [sword]);
    expect(r.hit).toBe(true);
    expect(r.isCritical).toBe(false);
    expect(rollStarCrit(char([node('精準一擊'), node('必然爆擊')]), 100)).toBe(false);
  });

  it('必然爆擊：必定爆擊，爆擊不加傷害；元素超載的代價同樣不加傷害', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const c = char([node('必然爆擊')]);
    expect(rollStarCrit(c, 0)).toBe(true);
    expect(rollStarCrit(c, 0, false)).toBe(false);
    expect(starCritMultiplier(c, 50)).toBe(1);
    expect(starCritMultiplier(char([node('元素超載')]), 50)).toBe(1);
    expect(starCritMultiplier(char([]), 50)).toBe(2.5);
    const plain = calculatePlayerAttack(char([]), sword, dummy(), [sword]);
    const always = calculatePlayerAttack(c, sword, dummy(), [sword]);
    expect(always.isCritical).toBe(true);
    expect(always.damage).toBe(plain.damage);
  });

  it('元素超載 buff 期間：帶元素的直接傷害 +40%，持續傷害不吃', () => {
    const c = char([node('元素超載')], 'elementalist');
    const buff = { category: ELEMENTAL_OVERLOAD_CATEGORY, type: 'buff', target: 'player', startTime: 0, duration: Number.MAX_SAFE_INTEGER,
      modifiers: [{ stat: ELEMENTAL_OVERLOAD_STAT, value: 40, isPercent: true }], tags: [] } as unknown as ActiveEffect;
    expect(starHitPct(c, [], { kind: 'skill', element: 'fire', activeEffects: [buff] })).toBe(40);
    expect(starHitPct(c, [], { kind: 'skill', element: 'none', activeEffects: [buff] })).toBe(0);
    expect(starHitPct(c, [], { kind: 'dot', element: 'fire', activeEffects: [buff] })).toBe(0);
  });
});

describe('爆擊時效果（實際流程）', () => {
  const attack = (c: Character) => processPlayerAttack(
    { type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: ['m1'] },
    { character: c, equippedGear: [sword], activeEffects: [], skills: [], monsterInstances: new Map([['m1', dummy()]]),
      mapMonsters: [{ id: 'm1', position: { x: 6, y: 5 }, isBoss: false }] as never },
  );
  beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.5));

  it('必然爆擊＋爆擊觸發群：回血、爆擊疾速、元素超載 buff、目標流血', () => {
    const c = char([node('必然爆擊'), node('爆擊回血'), node('爆擊疾速'), node('爆擊撕裂'), node('元素超載')]);
    useGameStore.setState({ character: c, activeEffects: [], skills: [], equippedGear: { rightHand: sword } });
    const r = attack(c);
    expect(r.damages[0].isCrit).toBe(true);
    const s = useGameStore.getState();
    expect(s.character!.hp).toBeGreaterThan(100);
    expect(s.activeEffects.some(e => e.category === STAR_ON_CRIT.hasteCategory && e.target === 'player')).toBe(true);
    expect(s.activeEffects.some(e => e.category === ELEMENTAL_OVERLOAD_CATEGORY)).toBe(true);
    expect(s.activeEffects.some(e => e.target === 'monster' && e.targetMonsterId === 'm1' && e.category === 'bleeding')).toBe(true);
  });

  it('沒有爆擊不觸發', () => {
    const c = char([node('精準一擊'), node('爆擊回血'), node('爆擊疾速')]);
    useGameStore.setState({ character: c, activeEffects: [], skills: [], equippedGear: { rightHand: sword } });
    attack(c);
    const s = useGameStore.getState();
    expect(s.character!.hp).toBe(100);
    expect(s.activeEffects.some(e => e.category === STAR_ON_CRIT.hasteCategory)).toBe(false);
  });
});
