import { describe, it, expect } from 'vitest';
import { evaluatePersistentScript, nextRefillBuff, type PersistentScriptContext } from '../scriptRunner';
import { SKILL_CATALOG, buffCategoryOf, type Skill } from '../../models/skill';
import { CLASS_SKILLS } from '../../models/classSkills';
import type { ActiveEffect } from '../../models/effect';
import type { PersistentRule } from '../../models/scriptEngine';
import { TALENT_RULE_DEFS } from '../../db/seed/talentSeeds';
import { getParamFields } from '../../models/talentParams';
import { TOWN_SCROLL_CONFIG } from '../../models/townScroll';
import { buildPersistentRules } from '../talentRules';
import type { TalentSlot, TalentSlotEntry } from '../../models/talent';

/**
 * 常駐動作（`51-auto-talent.md` § 51.4.10）：
 * 使用回城卷軸、使用指定消耗品、補至指定百分比、依序補滿多個 buff。
 */

const CHAR = 1;
const TPL = 'default';

function ctx(over: Partial<PersistentScriptContext> = {}): PersistentScriptContext {
  return {
    character: { hp: 50, maxHp: 100, mp: 50, maxMp: 100, level: 10 } as never,
    effectiveMaxHp: 100,
    effectiveMaxMp: 100,
    bagItems: [],
    skills: [],
    activeEffects: [],
    lastPotionUsedAt: 0,
    now: 100000,
    ...over,
  } as PersistentScriptContext;
}

function rule(action: PersistentRule['action']): PersistentRule {
  return { id: 'r', enabled: true, conditions: [], action };
}

function slot(action: TalentSlotEntry): TalentSlot {
  return {
    id: 1, characterId: CHAR, tier: 1,
    assignedType: 'persistent', templateId: TPL, order: 0, enabled: true,
    conditions: [null], action,
  };
}

describe('常駐動作（§ 51.4.10）', () => {
  const RULE_IDS = ['use_town_scroll', 'use_consumable', 'refill_to_percent', 'refill_all_buffs'];

  it('四個都已接上判定引擎，不再是 blocked', () => {
    const defs = TALENT_RULE_DEFS.filter(d => RULE_IDS.includes(d.ruleId));
    expect(defs).toHaveLength(4);
    expect(defs.every(d => !d.blocked)).toBe(true);
  });

  it('回城卷軸：背包有卷軸才成立', () => {
    const scroll = { itemId: TOWN_SCROLL_CONFIG['neutral-town'].itemId, amount: 1 } as never;
    expect(evaluatePersistentScript([rule({ type: 'use_town_scroll' })], ctx())).toBeNull();
    expect(evaluatePersistentScript([rule({ type: 'use_town_scroll' })], ctx({ bagItems: [scroll] }))?.type)
      .toBe('use_town_scroll');
  });

  it('使用指定消耗品：背包有那個道具才成立', () => {
    const action = { type: 'use_consumable', itemId: 1 } as const;
    expect(evaluatePersistentScript([rule(action)], ctx())).toBeNull();
    expect(evaluatePersistentScript([rule(action)], ctx({ bagItems: [{ itemId: 1, amount: 3 } as never] }))?.type)
      .toBe('use_consumable');
  });

  /* 到標了就不再成立，所以「連續使用」會自己停下來 */
  it('補至指定百分比：已達標就不成立', () => {
    const action = { type: 'refill_to_percent', potionType: 'red', value: 80 } as const;
    const bag = [{ itemId: 1, amount: 5 } as never];
    expect(evaluatePersistentScript([rule(action)], ctx({ bagItems: bag }))?.type).toBe('refill_to_percent');
    expect(evaluatePersistentScript([rule(action)], ctx({
      bagItems: bag,
      character: { hp: 90, maxHp: 100, mp: 50, maxMp: 100, level: 10 } as never,
    }))).toBeNull();
  });

  it('補至指定百分比：沒藥水就不成立', () => {
    const action = { type: 'refill_to_percent', potionType: 'red', value: 80 } as const;
    expect(evaluatePersistentScript([rule(action)], ctx())).toBeNull();
  });

  it('依序補滿多個 buff：學過的技能放得出來才成立', () => {
    const skill = { id: 'bless', name: '祝福', type: 'buff', mpCost: 0, cooldown: 0, lastUsedAt: 0, buffCategory: 'bless' } as never;
    const action = { type: 'refill_all_buffs', skillId: 'bless' } as const;
    expect(evaluatePersistentScript([rule(action)], ctx())).toBeNull();
    expect(evaluatePersistentScript([rule(action)], ctx({ skills: [skill] }))?.type).toBe('refill_all_buffs');
  });

  it('使用回城卷軸不需要參數', () => {
    expect(getParamFields('use_town_scroll')).toHaveLength(0);
  });

  /* 只選一個 buff 也要能用，第 2、3 個是選填（§ 51.3.1） */
  it('依序補滿多個 buff 只填第一個也進判定', () => {
    const rules = buildPersistentRules(
      [slot({ ruleId: 'refill_all_buffs', params: { skillId: 'bless' } })],
      TPL,
    );
    expect(rules).toHaveLength(1);
  });

  it('依序補滿多個 buff：Buff 1 沒選、只選 Buff 2 也進判定', () => {
    const rules = buildPersistentRules(
      [slot({ ruleId: 'refill_all_buffs', params: { skillId2: 'bless' } })],
      TPL,
    );
    expect(rules).toHaveLength(1);
  });

  it('依序補滿多個 buff：沒選的格子跳過，從下一格開始找', () => {
    const bless = { id: 'bless', name: '祝福', type: 'buff', mpCost: 0, cooldown: 0, lastUsedAt: 0, buffCategory: 'bless' } as never;
    const haste = { id: 'haste', name: '加速', type: 'buff', mpCost: 0, cooldown: 0, lastUsedAt: 0, buffCategory: 'haste' } as never;
    const action = { type: 'refill_all_buffs', skillId2: 'bless', skillId3: 'haste' } as const;
    const result = evaluatePersistentScript([rule(action)], ctx({ skills: [bless, haste] }));
    expect(result?.type).toBe('refill_all_buffs');
    expect(nextRefillBuff(action, { skills: [bless, haste], activeEffects: [], now: 0, mp: 0, hp: 1, rage: 0, cooldownReduction: 0 })).toBe('bless');
  });

  it('依序補滿多個 buff 完全沒填就跳過', () => {
    const rules = buildPersistentRules(
      [slot({ ruleId: 'refill_all_buffs', params: {} })],
      TPL,
    );
    expect(rules).toEqual([]);
  });

  it('補至指定百分比帶藥水種類與目標百分比', () => {
    const keys = getParamFields('refill_to_percent').map(f => f.key);
    expect(keys).toEqual(['potionType', 'value']);
  });
});

/** buff 是否生效：基礎魔法與職業技能一律以 `buffCategoryOf` 比對（§ 51.4.10） */
describe('依序補滿多個 buff 的生效判定', () => {
  const NOW = 10_000_000;
  const BUFF_SKILLS: Skill[] = [...SKILL_CATALOG, ...CLASS_SKILLS.map(c => c.skill)]
    .filter(s => s.type === 'buff' && (s.buffDuration ?? 0) > 0)
    .map(s => ({ ...s, mpCost: 0, lastUsedAt: 0 }));

  function activeBuff(skill: Skill): ActiveEffect {
    return {
      id: `buff-${skill.id}`, sourceSkillId: skill.id, sourceSkillName: skill.name,
      category: buffCategoryOf(skill), type: 'buff', target: 'player',
      modifiers: [], startTime: NOW - 1000, duration: skill.buffDuration!, tags: [], name: skill.name, description: '',
    };
  }

  function refillCtx(skills: Skill[], activeEffects: ActiveEffect[] = []) {
    return { skills, activeEffects, now: NOW, mp: 1000, hp: 1000, rage: 1000, cooldownReduction: 0 };
  }

  it.each(BUFF_SKILLS.map(s => [s.name, s] as const))('%s 生效中不再選它', (_name, skill) => {
    expect(nextRefillBuff({ skillId: skill.id }, refillCtx([skill]))).toBe(skill.id);
    expect(nextRefillBuff({ skillId: skill.id }, refillCtx([skill], [activeBuff(skill)]))).toBeUndefined();
  });

  it('沒有 buffCategory 的敏捷提升生效中，跳到下一個', () => {
    const [fire, agility, hawk] = ['fire-arrow', 'agility-boost', 'hawk-eye']
      .map(id => BUFF_SKILLS.find(s => s.id === id)!);
    const action = { skillId: fire.id, skillId2: agility.id, skillId3: hawk.id };
    const effects = [activeBuff(fire), activeBuff(agility)];
    expect(nextRefillBuff(action, refillCtx([fire, agility, hawk], effects))).toBe(hawk.id);
  });

  it('沒生效但冷卻中的 buff 跳過，不擋後面的規則', () => {
    const cooling = { ...BUFF_SKILLS.find(s => s.id === 'protect-shield')!, cooldown: 60000, lastUsedAt: NOW };
    const rules = [
      rule({ type: 'refill_all_buffs', skillId: cooling.id }),
      rule({ type: 'use_consumable', itemId: 1 }),
    ];
    const result = evaluatePersistentScript(rules, ctx({ now: NOW, skills: [cooling], bagItems: [{ itemId: 1, amount: 1 } as never] }));
    expect(result?.type).toBe('use_consumable');
  });

  it('全部生效中就不成立', () => {
    const skills = BUFF_SKILLS.filter(s => ['fire-arrow', 'agility-boost'].includes(s.id));
    const action = { type: 'refill_all_buffs', skillId: skills[0].id, skillId2: skills[1].id } as const;
    expect(evaluatePersistentScript([rule(action)], ctx({ now: NOW, skills, activeEffects: skills.map(activeBuff) }))).toBeNull();
  });
});
