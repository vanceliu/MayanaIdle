import { describe, it, expect } from 'vitest';
import {
  evaluateCombatScript, evaluatePersistentScript,
  type CombatScriptContext, type PersistentScriptContext, type ScriptMonsterView,
} from '../scriptRunner';
import { createArpgEngine, getCurrentTargetView, type ArpgMonster } from '../arpgEngine';
import { TARGET_CONDITION_TYPES, FIELD_CONDITION_TYPES, type CombatRule, type PersistentRule } from '../../models/scriptEngine';
import { TALENT_RULE_DEFS } from '../../db/seed/talentSeeds';
import type { Character } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';
import type { Skill } from '../../models/skill';

/** 常駐天賦的目標與場上條件（`51-auto-talent.md` § 51.4.6） */

const baseChar = {
  level: 20, hp: 100, maxHp: 100, mp: 100, maxMp: 100,
  areaEnteredAt: 0, currentArea: 'wind-woods', currentRegion: 'starter',
} as unknown as Character;

const shieldBuff: Skill = {
  id: 'magic-shield', name: '魔法護盾', level: 1, element: 'none', type: 'buff', target: 'single',
  power: 0, mpCost: 0, cooldown: 0, lastUsedAt: 0, buffCategory: 'magic-shield',
};

function monster(over: Partial<MonsterInstance> = {}): MonsterInstance {
  return {
    templateId: 1, name: 'M', level: 20, currentHp: 100, maxHp: 100,
    attackMin: 1, attackMax: 2, defense: 10, exp: 1,
    race: 'normal', size: 'small', element: 'fire', isBoss: false,
    attackType: 'magic', attackRange: 6, attackInterval: 1000,
    ...over,
  } as MonsterInstance;
}

function view(over: Partial<ScriptMonsterView> = {}, inst: Partial<MonsterInstance> = {}): ScriptMonsterView {
  return { id: 'm1', instance: monster(inst), position: { x: 3, y: 0 }, ...over };
}

function persistentCtx(over: Partial<PersistentScriptContext> = {}): PersistentScriptContext {
  return {
    character: baseChar,
    effectiveMaxHp: 100,
    effectiveMaxMp: 100,
    skills: [shieldBuff],
    bagItems: [],
    activeEffects: [],
    lastPotionUsedAt: 0,
    now: 60_000,
    ...over,
  };
}

function combatCtx(target: ScriptMonsterView, activeEffects: ActiveEffect[], monsters = [target]): CombatScriptContext {
  return {
    character: baseChar,
    monsters,
    skills: [],
    now: 60_000,
    playerPos: { x: 0, y: 0 },
    primaryTargetId: target.id,
    weaponRange: 1.5,
    activeEffects,
  };
}

function castBuffWhen(condition: Record<string, unknown>): PersistentRule[] {
  return [{
    id: 'r', enabled: true, conditions: [condition], action: { type: 'buff_skill', skillId: 'magic-shield' },
  }] as unknown as PersistentRule[];
}

function attackWhen(condition: Record<string, unknown>): CombatRule[] {
  return [{
    id: 'r', enabled: true, conditions: [condition], action: { type: 'normal_attack' },
  }] as unknown as CombatRule[];
}

const poisoned: ActiveEffect = {
  id: 'poison-m1', sourceSkillId: 'poison', sourceSkillName: '毒', category: 'poison',
  type: 'debuff', target: 'monster', targetMonsterId: 'm1', modifiers: [],
  startTime: 0, duration: 600_000, tags: ['poisoned'], name: '中毒', description: '',
};

describe('適用類型', () => {
  it('目標與場上條件放得進戰鬥與常駐格', () => {
    for (const type of [...TARGET_CONDITION_TYPES, ...FIELD_CONDITION_TYPES]) {
      const def = TALENT_RULE_DEFS.find(d => d.ruleId === type);
      expect(def?.appliesTo, type).toEqual(expect.arrayContaining(['combat', 'persistent']));
    }
  });

  it('依這條規則自己的射程的條件仍是戰鬥專屬', () => {
    for (const id of ['monster_count_gte', 'aoe_hit_count_gte']) {
      expect(TALENT_RULE_DEFS.find(d => d.ruleId === id)?.appliesTo, id).toEqual(['combat']);
    }
  });
});

describe('常駐天賦的目標條件', () => {
  it('目標正在詠唱 → 施放 Buff', () => {
    const rules = castBuffWhen({ type: 'target_casting' });
    expect(evaluatePersistentScript(rules, persistentCtx({ target: view({ casting: true }) }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(rules, persistentCtx({ target: view({ casting: false }) }))).toBeNull();
  });

  it('沒有當前目標時一律不成立，不退回最近的怪', () => {
    const c = persistentCtx({ playerPos: { x: 0, y: 0 }, monsterPositions: [{ x: 1, y: 0 }] });
    expect(evaluatePersistentScript(castBuffWhen({ type: 'target_casting' }), c)).toBeNull();
    expect(evaluatePersistentScript(castBuffWhen({ type: 'target_lacks_debuff', match: 'poisoned' }), c)).toBeNull();
    expect(evaluatePersistentScript(castBuffWhen({ type: 'monster_hp_below', value: 100 }), c)).toBeNull();
  });

  it('Boss／獨特魔物', () => {
    expect(evaluatePersistentScript(castBuffWhen({ type: 'target_is_boss' }), persistentCtx({ target: view({}, { isBoss: true }) }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(castBuffWhen({ type: 'target_is_boss' }), persistentCtx({ target: view() }))).toBeNull();
    expect(evaluatePersistentScript(castBuffWhen({ type: 'target_is_unique' }), persistentCtx({ target: view({}, { isUnique: true }) }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(castBuffWhen({ type: 'target_is_unique' }), persistentCtx({ target: view() }))).toBeNull();
  });

  it('目標 HP 低於', () => {
    const target = view({}, { currentHp: 20 });
    expect(evaluatePersistentScript(castBuffWhen({ type: 'monster_hp_below', value: 30 }), persistentCtx({ target }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(castBuffWhen({ type: 'monster_hp_below', value: 10 }), persistentCtx({ target }))).toBeNull();
  });

  it('目標距離 → 開盾；沒有自身位置時不成立', () => {
    const rules = castBuffWhen({ type: 'target_distance', value: 4, compare: 'lt' });
    const target = view({ position: { x: 3, y: 0 } });
    expect(evaluatePersistentScript(rules, persistentCtx({ target, playerPos: { x: 0, y: 0 } }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(rules, persistentCtx({ target, playerPos: { x: -5, y: 0 } }))).toBeNull();
    expect(evaluatePersistentScript(rules, persistentCtx({ target }))).toBeNull();
  });

  it('目標身上的 debuff 看常駐的 activeEffects', () => {
    const rules = castBuffWhen({ type: 'target_has_debuff', match: 'poisoned' });
    expect(evaluatePersistentScript(rules, persistentCtx({ target: view(), activeEffects: [poisoned] }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(rules, persistentCtx({ target: view() }))).toBeNull();
  });
});

describe('常駐天賦的場上條件', () => {
  const undead = view({ id: 'm2' }, { race: 'undead', currentHp: 10 });

  it('場上存在指定種族 → 開盾，不需要當前目標', () => {
    const rules = castBuffWhen({ type: 'field_has_race', match: 'undead' });
    expect(evaluatePersistentScript(rules, persistentCtx({ monsters: [view(), undead] }))?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(rules, persistentCtx({ monsters: [view()] }))).toBeNull();
    expect(evaluatePersistentScript(rules, persistentCtx())).toBeNull();
  });

  it('場上怪物平均 HP 低於', () => {
    // (100% + 10%) / 2 ＝ 55%
    const c = persistentCtx({ monsters: [view(), undead] });
    expect(evaluatePersistentScript(castBuffWhen({ type: 'field_avg_hp_below', value: 60 }), c)?.type).toBe('buff_skill');
    expect(evaluatePersistentScript(castBuffWhen({ type: 'field_avg_hp_below', value: 50 }), c)).toBeNull();
    expect(evaluatePersistentScript(castBuffWhen({ type: 'field_avg_hp_below', value: 60 }), persistentCtx())).toBeNull();
  });
});

describe('戰鬥與常駐同一套判定', () => {
  const cases: { condition: Record<string, unknown>; target: ScriptMonsterView; effects?: ActiveEffect[] }[] = [
    { condition: { type: 'target_casting' }, target: view({ casting: true }) },
    { condition: { type: 'target_is_boss' }, target: view({}, { isBoss: true }) },
    { condition: { type: 'target_race', match: 'undead' }, target: view({}, { race: 'undead' }) },
    { condition: { type: 'target_attack_type', match: 'magic' }, target: view() },
    { condition: { type: 'target_level_diff', value: 3, compare: 'gt' }, target: view({}, { level: 25 }) },
    { condition: { type: 'target_has_affix', match: 'swift' }, target: view({}, { affixes: ['swift'] }) },
    { condition: { type: 'target_lacks_debuff', match: 'poisoned' }, target: view(), effects: [poisoned] },
    { condition: { type: 'target_cc_immune' }, target: view({}, { ccImmuneUntil: 70_000 }) },
  ];

  it.each(cases)('$condition.type', ({ condition, target, effects = [] }) => {
    const combat = evaluateCombatScript(attackWhen(condition), combatCtx(target, effects)) !== null;
    const persistent = evaluatePersistentScript(castBuffWhen(condition), persistentCtx({ target, activeEffects: effects })) !== null;
    expect(persistent).toBe(combat);
  });

  const second = view({ id: 'm2', position: { x: 8, y: 0 } }, { element: 'ice', currentHp: 30 });
  const positional: Record<string, unknown>[] = [
    { type: 'target_distance', value: 5, compare: 'lt' },
    { type: 'target_distance', value: 2, compare: 'gt' },
    { type: 'field_has_race', match: 'ice' },
    { type: 'field_avg_hp_below', value: 70 },
  ];

  it.each(positional)('$type $compare', condition => {
    const target = view();
    const monsters = [target, second];
    const combat = evaluateCombatScript(attackWhen(condition), combatCtx(target, [], monsters)) !== null;
    const persistent = evaluatePersistentScript(
      castBuffWhen(condition), persistentCtx({ target, monsters, playerPos: { x: 0, y: 0 } }),
    ) !== null;
    expect(combat).toBe(true);
    expect(persistent).toBe(combat);
  });
});

describe('getCurrentTargetView', () => {
  function engineWith(currentHp: number, state: string) {
    const engine = createArpgEngine();
    engine.monsters.set('m1', {
      instance: monster({ currentHp }),
      mapMonster: { position: { x: 2, y: 2 } },
      combatCtx: { state },
    } as unknown as ArpgMonster);
    return engine;
  }

  it('回傳 FSM 當前目標，帶詠唱狀態', () => {
    const engine = engineWith(50, 'casting');
    engine.playerCtx.targetMonsterId = 'm1';
    expect(getCurrentTargetView(engine)).toMatchObject({ id: 'm1', casting: true, position: { x: 2, y: 2 } });
  });

  it('沒有目標、目標已死或不在場上時為 undefined', () => {
    const idle = engineWith(50, 'idle');
    expect(getCurrentTargetView(idle)).toBeUndefined();

    const dead = engineWith(0, 'idle');
    dead.playerCtx.targetMonsterId = 'm1';
    expect(getCurrentTargetView(dead)).toBeUndefined();

    const gone = engineWith(50, 'idle');
    gone.playerCtx.targetMonsterId = 'm2';
    expect(getCurrentTargetView(gone)).toBeUndefined();
  });
});
