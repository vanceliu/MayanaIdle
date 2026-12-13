/**
 * 妖精技能延伸的新設計效果（`56-star-chart.md` § 56.5「技能延伸」）：精準射擊強化、破甲射擊、火矢附魔強化、三連斬、
 * 束縛網、突進斬、穿透箭雨強化。
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { calculatePlayerAttack } from '../combat';
import { skillMeetsWeaponRequirement } from '../scriptRunner';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { BASIC_IGNORE_DEFENSE_STAT } from '../../models/abilitySkill';
import type { Character } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { EquipmentInstance } from '../../models/equipment';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';

afterEach(() => vi.restoreAllMocks());

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch') => kind === 'o'
  ? [`elf-m${i}-learn`, `elf-m${i}-o1`, `elf-m${i}-o2`, `elf-m${i}-boost`]
  : [`elf-m${i}-learn`, `elf-m${i}-branch`, `elf-m${i}-branch1`, `elf-m${i}-branch2`];
function elf(starChart: string[]): Character {
  return {
    name: 'E', className: 'elf', level: 70, exp: 0, expToNext: 100, hp: 1000, mp: 500,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.elf }, bonusAttributes: { ...zero }, starChart: ['elf-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const resolved = (id: string, starChart: string[]) => resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], elf(starChart));

describe('技能改寫（等級 III）', () => {
  it('精準射擊強化：命中 +3；破甲射擊：不加命中，普攻無視 20% 防禦', () => {
    const base = instantiateFromTemplate('precise-shot')!.buffModifiers!.find(m => m.stat === 'hit')!.value;
    expect(resolved('precise-shot', line(0, 'o')).buffModifiers!.find(m => m.stat === 'hit')!.value).toBe(base + 3);
    const pierce = resolved('precise-shot', line(0, 'branch'));
    expect(pierce.buffModifiers).toEqual([{ stat: BASIC_IGNORE_DEFENSE_STAT, value: 20, isPercent: false }]);
  });

  it('火矢附魔強化：弓額外火傷 15 → 25', () => {
    expect(resolved('fire-arrow', line(1, 'o')).buffModifiers!.find(m => m.stat === 'fire_damage')!.value).toBe(25);
  });

  it('三連斬：需近戰武器、近戰射程；突進斬：需近戰武器、改為突進不後退', () => {
    const slash = resolved('triple-shot', line(2, 'branch'));
    expect(skillMeetsWeaponRequirement(slash, 'sword')).toBe(true);
    expect(skillMeetsWeaponRequirement(slash, 'dualBlade')).toBe(true);
    expect(skillMeetsWeaponRequirement(slash, 'bow')).toBe(false);
    expect(skillMeetsWeaponRequirement(slash, undefined)).toBe(false);
    expect(slash.range).toBe(1.5);
    const dash = resolved('leap-shot', line(5, 'branch'));
    expect(dash.dash).toBe(true);
    expect(dash.retreat).toBeUndefined();
    expect(skillMeetsWeaponRequirement(dash, 'bow')).toBe(false);
  });

  it('束縛網：定身擴散到 3 格內，定身時間 ×0.5', () => {
    const base = resolved('binding-arrow', line(4, 'o').slice(0, 3));
    const net = resolved('binding-arrow', line(4, 'branch'));
    expect(net.debuffSpreadRadius).toBe(3);
    expect(net.applyDebuff!.duration).toBe(Math.floor(base.applyDebuff!.duration! * 0.5));
  });

  it('穿透箭雨強化：最多目標 +2、無視防禦 50% → 60%', () => {
    const s = resolved('arrow-rain', line(6, 'o'));
    expect(s.maxTargets).toBe(8);
    expect(s.ignoreDefensePercent).toBe(60);
  });
});

describe('破甲射擊 buff：普攻無視防禦', () => {
  it('同一下普攻，目標防禦 50 時傷害提高', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const bow = { templateId: 1, name: '弓', type: 'bow', slot: 'rightHand', isTwoHanded: true, smallMonsterDamage: 50, largeMonsterDamage: 50,
      quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true } as unknown as EquipmentInstance;
    const target = { templateId: 1, name: '木樁', level: 70, currentHp: 9999, maxHp: 9999, attackMin: 1, attackMax: 1, defense: 50, exp: 0,
      race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5, attackInterval: 1000 } as MonsterInstance;
    const buff = { category: 'accuracy', type: 'buff', target: 'player', startTime: 0, duration: Number.MAX_SAFE_INTEGER,
      modifiers: [{ stat: BASIC_IGNORE_DEFENSE_STAT, value: 20, isPercent: false }], tags: [] } as unknown as ActiveEffect;
    const plain = calculatePlayerAttack(elf([]), bow, target, [bow]).damage;
    const pierced = calculatePlayerAttack(elf([]), bow, target, [bow], [buff]).damage;
    expect(pierced).toBeGreaterThan(plain);
  });
});
