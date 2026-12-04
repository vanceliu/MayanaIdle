import { describe, it, expect } from 'vitest';
import {
  buildCombatRules, buildPersistentRules, buildVillageRules, firstUnreachableActionIndex, slotSkipReason,
} from '../talentRules';
import { evaluateCombatScript, type CombatScriptContext } from '../scriptRunner';
import { getScriptChaseRange } from '../playerCombatFSM';
import {
  actionSlotCount, conditionSlotCount, isSlotPristine, supportsExtraActions, talentSlotCapacity,
  type TalentSlot, type TalentSlotEntry, type TalentSlotTier, type TalentType,
} from '../../models/talent';
import type { Character } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { Skill } from '../../models/skill';

/** 多個動作（`51-auto-talent.md` § 51.3.0） */

const TPL = 'default';

function e(ruleId: string, params: Record<string, unknown> | null = null): TalentSlotEntry {
  return { ruleId, params };
}

function slot(
  type: TalentType | null,
  tier: TalentSlotTier,
  conditions: (TalentSlotEntry | null)[],
  actions: (TalentSlotEntry | null)[],
  id = 1,
): TalentSlot {
  return {
    id, characterId: 1, tier, assignedType: type, templateId: type === null ? null : TPL,
    order: type === null ? null : id, enabled: true,
    conditions, action: actions[0] ?? null, extraActions: actions.slice(1),
  };
}

function attackSkill(id: string, range: number, lastUsedAt = 0): Skill {
  return {
    id, name: id, level: 1, element: 'fire', type: 'attack', target: 'single',
    power: 10, mpCost: 5, cooldown: 6000, range, lastUsedAt,
  };
}

function combatCtx(skills: Skill[], now: number): CombatScriptContext {
  return {
    character: { level: 10, hp: 100, maxHp: 100, mp: 100, maxMp: 100, areaEnteredAt: 0 } as unknown as Character,
    monsters: [{
      id: 'm1', position: { x: 2, y: 0 },
      instance: { currentHp: 100, maxHp: 100, level: 10, defense: 0, isBoss: false } as MonsterInstance,
    }],
    skills, now, playerPos: { x: 0, y: 0 }, primaryTargetId: 'm1', weaponRange: 1.5,
  };
}

describe('格數與分配', () => {
  it('總格數＝tier＋1；條件槽數＝總格數－動作槽數', () => {
    expect(([1, 2, 3, 4] as TalentSlotTier[]).map(talentSlotCapacity)).toEqual([2, 3, 4, 5]);
    const s = slot('combat', 4, [null, null], [null, null, null]);
    expect(actionSlotCount(s)).toBe(3);
    expect(conditionSlotCount(s)).toBe(2);
    expect(conditionSlotCount({ tier: 3 })).toBe(3);
  });

  it('只有 T3／T4 的戰鬥與常駐格可以有多個動作', () => {
    expect(supportsExtraActions({ tier: 3, assignedType: 'combat' })).toBe(true);
    expect(supportsExtraActions({ tier: 4, assignedType: 'persistent' })).toBe(true);
    expect(supportsExtraActions({ tier: 2, assignedType: 'combat' })).toBe(false);
    expect(supportsExtraActions({ tier: 4, assignedType: 'supply' })).toBe(false);
    expect(supportsExtraActions({ tier: 4, assignedType: null })).toBe(false);
  });

  it('多出來的動作槽有內容時不算全新的格（信箱對帳）', () => {
    expect(isSlotPristine(slot(null, 3, [null, null], [null, null]))).toBe(true);
    expect(isSlotPristine(slot(null, 3, [null, null], [null, e('normal_attack')]))).toBe(false);
  });
});

describe('展開成規則', () => {
  it('依動作順序展開成共用條件的相鄰規則', () => {
    const rules = buildCombatRules([
      slot('combat', 3, [e('mp_above', { value: 30 }), null], [e('skill', { skillId: 'a' }), e('skill', { skillId: 'b' })]),
    ], TPL);

    expect(rules.map(r => r.id)).toEqual(['slot-1', 'slot-1-1']);
    expect(rules.map(r => r.action)).toEqual([{ type: 'skill', skillId: 'a' }, { type: 'skill', skillId: 'b' }]);
    expect(rules[0].conditions).toEqual([{ type: 'mp_above', value: 30 }]);
    expect(rules[1].conditions).toEqual(rules[0].conditions);
  });

  it('未選定或空的動作只略過自己', () => {
    const s = slot('persistent', 4, [null], [e('buff_skill'), null, e('potion', { potionType: 'red' }), e('heal_skill', { skillId: 'heal' })]);
    const rules = buildPersistentRules([s], TPL);

    expect(rules.map(r => r.id)).toEqual(['slot-1-2', 'slot-1-3']);
    expect(slotSkipReason(s)).toBeNull();
  });

  it('全部動作都空 → 不參與；全部未選定 → 未選定', () => {
    expect(slotSkipReason(slot('combat', 3, [null], [null, null, null]))).toBe('no-action');
    expect(slotSkipReason(slot('combat', 3, [null, null], [e('skill'), null]))).toBe('unresolved');
    expect(buildCombatRules([slot('combat', 3, [null, null], [e('skill'), null])], TPL)).toEqual([]);
  });

  it('條件未選定時整格跳過', () => {
    const s = slot('persistent', 3, [e('buff_not_active')], [e('potion', { potionType: 'red' }), e('potion', { potionType: 'orange' })]);
    expect(buildPersistentRules([s], TPL)).toEqual([]);
    expect(slotSkipReason(s)).toBe('unresolved');
  });

  it('補給格不展開多出來的動作', () => {
    const s = slot('supply', 3, [null, null], [e('return_town'), e('use_inn')]);
    expect(buildVillageRules([s], TPL).map(r => r.action.type)).toEqual(['return_town']);
  });
});

describe('判定：依序取第一個可執行的', () => {
  const rules = buildCombatRules([
    slot('combat', 3, [null, null], [e('skill', { skillId: 'meteor' }), e('skill', { skillId: 'fireball' })]),
  ], TPL);

  it('第 1 個可執行就用第 1 個', () => {
    const skills = [attackSkill('meteor', 8), attackSkill('fireball', 8)];
    expect(evaluateCombatScript(rules, combatCtx(skills, 100_000))).toEqual({ type: 'skill', skillId: 'meteor' });
  });

  it('第 1 個冷卻中就改用第 2 個，每次只做一件事', () => {
    const skills = [attackSkill('meteor', 8, 99_000), attackSkill('fireball', 8)];
    expect(evaluateCombatScript(rules, combatCtx(skills, 100_000))).toEqual({ type: 'skill', skillId: 'fireball' });
  });

  it('依動作而定的條件對每個動作各自判定（攻擊範圍內怪物數）', () => {
    const ranged = buildCombatRules([
      slot('combat', 3, [e('monster_count_gte', { value: 1 }), null], [e('skill', { skillId: 'short' }), e('skill', { skillId: 'long' })]),
    ], TPL);
    // 怪在 2 格外：短射程的那個動作條件不成立，輪到長射程的
    const skills = [attackSkill('short', 1), attackSkill('long', 8)];
    expect(evaluateCombatScript(ranged, combatCtx(skills, 100_000))).toEqual({ type: 'skill', skillId: 'long' });
  });

  it('追擊距離計入每個動作的技能射程', () => {
    const skills = [attackSkill('meteor', 4), attackSkill('fireball', 9)];
    expect(getScriptChaseRange(rules, skills, 1.5)).toBe(9);
  });
});

describe('排不到的動作', () => {
  it('戰鬥格：一定能執行的動作之後全部排不到', () => {
    expect(firstUnreachableActionIndex(slot('combat', 4, [null], [e('skill'), e('normal_attack'), e('skill'), null]))).toBe(2);
    expect(firstUnreachableActionIndex(slot('combat', 3, [null], [e('switch_target_lowest_hp'), e('skill'), null]))).toBe(1);
  });

  it('一定能執行的動作在最後、或沒有這種動作時沒有排不到的', () => {
    expect(firstUnreachableActionIndex(slot('combat', 3, [null, null], [e('skill'), e('normal_attack')]))).toBeNull();
    expect(firstUnreachableActionIndex(slot('combat', 3, [null, null], [e('skill'), e('skill')]))).toBeNull();
  });

  it('常駐格不標示', () => {
    expect(firstUnreachableActionIndex(slot('persistent', 3, [null], [e('keep_distance'), e('potion'), e('buff_skill')]))).toBeNull();
  });
});
