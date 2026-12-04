/**
 * 戰士（`04-character.md` § 4.13）：沒有 MP、雙持（`21-combat-formula.md` § 21.3、§ 21.4a）、
 * 斬殺目標上限、MP 類詞綴重抽（`07-affix.md` § 7.6）。
 */
import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import { DUAL_WIELD_ATTACK_SPEED_PERCENT, calculatePlayerAttack, canDualWield, getCombatBonuses, getOffhandWeapon, getRageMax, getTotalAttackSpeedPercent } from '../combat';
import { getMaxMp } from '../maxHpMp';
import { resolveActionTargets } from '../targeting';
import { setActiveStarBoard } from '../../models/starChart';
import { buildClassStarBoard, buildCommonStarBoard } from '../../models/starBoardV2';
import { CLASS_SKILLS } from '../../models/classSkills';
import { MP_AFFIX_TYPES, WARRIOR_AFFIX_TYPES, formatAffixValue, isAffixVoidFor, generateAffixes, getAffixPoolForSlot, rollAffixValue, type Affix } from '../../models/affix';
import { applyRageCostReduction } from '../../models/rage';
import { getCraftAbilityOptions } from '../../models/ability';
import { rollUniqueAffix } from '../../models/uniqueAffix';
import { getBasicMagicLearnText } from '../../models/skillRestrictions';
import type { Character } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { EquipmentInstance } from '../../models/equipment';

function warrior(overrides: Partial<Character> = {}): Character {
  return {
    name: 'W', className: 'warrior', level: 50, exp: 0, expToNext: 1_000_000,
    hp: 500, mp: 0, rage: 0,
    baseAttributes: { STR: 16, AGI: 14, VIT: 16, SPI: 10, INT: 8, CHA: 10 },
    bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
    gold: 0, currentArea: 'dawn-plains', currentZone: 'newbie-neutral',
    currentRegion: 'dawn-plains', currentFloor: null, skills: [],
    areaEnteredAt: 0, createdAt: 0, userId: 1,
    ...overrides,
  };
}

function dummy(overrides: Partial<MonsterInstance> = {}): MonsterInstance {
  return {
    templateId: 1, name: '木樁', level: 50, currentHp: 99999, maxHp: 99999,
    attackMin: 1, attackMax: 1, defense: 0, exp: 0,
    race: 'normal', size: 'small', element: 'none', isBoss: false,
    attackType: 'melee', attackRange: 1.5, attackInterval: 1200,
    ...overrides,
  };
}

function sword(slot: 'rightHand' | 'leftHand', overrides: Partial<EquipmentInstance> = {}): EquipmentInstance {
  return {
    templateId: 1, name: '測試劍', type: 'sword', slot,
    isTwoHanded: false, smallMonsterDamage: 20, largeMonsterDamage: 20,
    quality: 0, enhancement: 0, affixes: [], ownerId: 1, equipped: true,
    ...overrides,
  } as EquipmentInstance;
}

const DUAL = ['warrior-start', 'warrior-dual'];

beforeAll(() => {
  setActiveStarBoard([...buildCommonStarBoard().nodes, ...buildClassStarBoard('warrior').nodes]);
});
afterAll(() => setActiveStarBoard(null));
afterEach(() => vi.restoreAllMocks());

describe('沒有 MP', () => {
  it('最大 MP 固定 0，裝備 MP 也不算', () => {
    expect(getMaxMp(warrior(), [sword('rightHand', { bonusMp: 50 })])).toBe(0);
  });

  it('不能學基礎魔法', () => {
    expect(getBasicMagicLearnText('warrior')).toBe('不能學習基礎魔法');
  });
});

describe('雙持', () => {
  it('點了雙持節點才算；左手必須是單手武器', () => {
    expect(canDualWield(warrior())).toBe(false);
    expect(canDualWield(warrior({ starChart: DUAL }))).toBe(true);
    expect(canDualWield(warrior({ className: 'knight', starChart: DUAL }))).toBe(false);
    const gear = [sword('rightHand'), sword('leftHand')];
    expect(getOffhandWeapon(gear, warrior({ starChart: DUAL }))).toBe(gear[1]);
    expect(getOffhandWeapon([sword('leftHand')], warrior({ starChart: DUAL }))).toBeNull();
  });

  it('普攻每次一下（左右手輪流由出手處理）；攻速加成只在雙持時生效', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const main = sword('rightHand');
    const off = sword('leftHand');
    expect(calculatePlayerAttack(warrior({ starChart: DUAL }), main, dummy(), [main, off]).hits).toHaveLength(1);
    expect(getTotalAttackSpeedPercent([main, off], [], warrior({ starChart: DUAL }))).toBe(DUAL_WIELD_ATTACK_SPEED_PERCENT);
    expect(getTotalAttackSpeedPercent([main, off], [], warrior())).toBe(0);
    expect(getTotalAttackSpeedPercent([main], [], warrior({ starChart: DUAL }))).toBe(0);
  });
});

describe('旋風斬', () => {
  it('自身 3 格內最多 6 隻，取最近的', () => {
    const skill = { ...CLASS_SKILLS.find(s => s.id === 'whirlwind')!.skill, lastUsedAt: 0 };
    const candidates = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, position: { x: i * 0.3, y: 0 } }));
    const ids = resolveActionTargets({
      candidates, playerPos: { x: 0, y: 0 }, action: { type: 'skill', skillId: 'whirlwind' }, skills: [skill], maxRange: 3, primaryTargetId: 'm0',
    } as Parameters<typeof resolveActionTargets>[0]);
    expect(ids).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
  });
});

describe('MP 類詞綴與隨機技能重抽', () => {
  it('戰士取得的裝備不出 MP 類詞綴', () => {
    for (let i = 0; i < 300; i++) {
      const affixes = generateAffixes('helmChest', 50, 4, false, { ownerClass: 'warrior' });
      expect(affixes.some(a => MP_AFFIX_TYPES.includes(a.type as never))).toBe(false);
    }
  });

  it('戰士製作不能選低魔回復；其他職業可以', () => {
    const necklace = { slot: 'necklace', type: 'armor', tier: 5 } as const;
    expect(getCraftAbilityOptions(necklace, 'warrior')).not.toContain('low_mp_regen');
    expect(getCraftAbilityOptions(necklace, 'knight')).toContain('low_mp_regen');
  });

  it('戰士的 T7 獨有詞綴不出命中回魔', () => {
    const weapon = { slot: 'rightHand', tier: 7 };
    for (let i = 0; i < 200; i++) expect(rollUniqueAffix(weapon, 'warrior')?.type).not.toBe('hit_mana');
  });
});

describe('戰士專屬詞綴（`07-affix.md` § 7.6）', () => {
  const withAffix = (slot: string, affixes: Affix[]) => ({ ...sword('rightHand'), slot, type: 'armor', affixes } as EquipmentInstance);

  it('只併入戰士的詞綴池；其他職業抽不到', () => {
    const warriorPool = getAffixPoolForSlot('helmChest', 'warrior').map(d => d.type);
    expect(warriorPool).toEqual(expect.arrayContaining(['rage_cost_reduction', 'rage_max']));
    expect(warriorPool).not.toContain('max_mp');
    expect(getAffixPoolForSlot('helmChest', 'knight').map(d => d.type)).not.toContain('rage_max');
    expect(getAffixPoolForSlot('offhand', 'warrior').map(d => d.type)).not.toContain('rage_max');
    for (let i = 0; i < 300; i++) {
      const affixes = generateAffixes('necklace', 50, 4, false, { ownerClass: 'knight' });
      expect(affixes.some(a => WARRIOR_AFFIX_TYPES.includes(a.type as never))).toBe(false);
    }
  });

  it('怒氣上限每階固定值，加在上限 100 上', () => {
    expect(rollAffixValue(3, 'rage_max', 'belt')).toBe(3);
    expect(getRageMax([withAffix('belt', [{ type: 'rage_max', tier: 7, value: 7 }]), withAffix('boots', [{ type: 'rage_max', tier: 5, value: 5 }])])).toBe(112);
  });

  it('怒氣攻擊：怒氣超過上限一半才加攻擊力', () => {
    const gear = [withAffix('necklace', [{ type: 'rage_attack', tier: 7, value: 7 }])];
    expect(getCombatBonuses(gear, [], warrior({ rage: 51 })).attack_power).toBe(7);
    expect(getCombatBonuses(gear, [], warrior({ rage: 50 })).attack_power).toBe(0);
  });

  it('怒氣攻擊的「一半」以含詞綴的上限計算', () => {
    const gear = [
      withAffix('necklace', [{ type: 'rage_attack', tier: 7, value: 7 }]),
      withAffix('belt', [{ type: 'rage_max', tier: 7, value: 7 }]),
      withAffix('boots', [{ type: 'rage_max', tier: 3, value: 3 }]),
    ];
    expect(getRageMax(gear)).toBe(110);
    expect(getCombatBonuses(gear, [], warrior({ rage: 55 })).attack_power).toBe(0);
    expect(getCombatBonuses(gear, [], warrior({ rage: 55.5 })).attack_power).toBe(7);
  });

  it('怒氣攻擊實際加在普攻傷害上', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const main = sword('rightHand');
    const gear = [main, withAffix('necklace', [{ type: 'rage_attack', tier: 7, value: 50 }])];
    const low = calculatePlayerAttack(warrior({ rage: 40 }), main, dummy(), gear).damage;
    const high = calculatePlayerAttack(warrior({ rage: 60 }), main, dummy(), gear).damage;
    expect(high).toBeGreaterThan(low);
  });

  it('怒氣消耗：與狂暴的減免相加', () => {
    const skill = { ...CLASS_SKILLS.find(s => s.id === 'whirlwind')!.skill, lastUsedAt: 0 };
    expect(applyRageCostReduction(skill, [], 10).rageCost).toBe(27);
  });

  it('無效詞綴：戰士的 MP 類、其他職業的戰士專屬', () => {
    expect(isAffixVoidFor('max_mp', 'warrior')).toBe(true);
    expect(isAffixVoidFor('rage_max', 'warrior')).toBe(false);
    expect(isAffixVoidFor('rage_max', 'knight')).toBe(true);
    expect(isAffixVoidFor('max_mp', 'knight')).toBe(false);
  });

  it('迴避怒氣是小數但不帶 %', () => {
    expect(formatAffixValue({ type: 'dodge_rage', tier: 7, value: 20.5 })).toBe('+20.5');
    expect(formatAffixValue({ type: 'rage_full_speed', tier: 7, value: 13.2 })).toBe('+13.2%');
  });
});
