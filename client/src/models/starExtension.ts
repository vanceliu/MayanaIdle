/**
 * 星盤技能延伸（`56-star-chart.md` § 56.5「技能延伸」）：職業盤強化／分支節點對應的技能改寫，與同一招只能走一條線的判定。
 * 改寫實作在 `abilitySkill.ts`，數值取 § 56.5「技能延伸」表列；未列的節點尚未生效。
 */
import type { Ability } from './ability';
import type { StarEffect } from './starNode';

/** 技能線：原支（`o`：等級、等級、強化）、分支（`branch`）、戰士怒氣分支（`rage`） */
export type StarSkillLine = 'o' | 'branch' | 'rage';

/** 強化／分支效果節點：原支末端為強化（`boost`），分支首節點為分支效果 */
type ExtensionNode = 'boost' | 'branch' | 'rage';

/** 強化／分支的技能改寫：`type` 為 `abilitySkill.ts` 的改寫名稱（沿用效果 `TRANSFORMS`、新設計 `STAR_TRANSFORMS`） */
export interface StarExtensionEffect {
  type: Ability['type'] | string;
  params: Record<string, number>;
}

const sec = (s: number) => s * 1000;

/** 技能 id → 強化／分支節點對應的改寫（只列已生效的） */
export const STAR_EXTENSION_ABILITIES: Readonly<Record<string, Partial<Record<ExtensionNode, StarExtensionEffect>>>> = {
  'shield-bash': {
    boost: { type: 'shield_bash_boost', params: { percent: 25 } },
    branch: { type: 'debuff_spread', params: { radius: 3, durationScale: 0.5 } },
  },
  rend: { boost: { type: 'rend_boost', params: { percent: 20 } }, branch: { type: 'debuff_spread', params: { radius: 3 } } },
  'iron-shield': {
    boost: { type: 'iron_shield_boost', params: { reduction: 46 } },
    branch: { type: 'counter_wall', params: { reductionScale: 0.75, thorns: 30 } },
  },
  taunt: { boost: { type: 'taunt_boost', params: { attackDown: 10, duration: sec(5) } }, branch: { type: 'taunt_spread', params: {} } },
  charge: {
    boost: { type: 'charge_boost', params: { range: 2, power: 20 } },
    branch: { type: 'charge_quake', params: { radius: 3, percent: 50, slowPercent: 30, slowMs: sec(3) } },
  },
  'blood-curse': { boost: { type: 'blood_curse_boost', params: { hits: 2 } }, branch: { type: 'blood_slash', params: {} } },
  vengeance: {
    boost: { type: 'vengeance_cap', params: { cap: 20, duration: sec(5) } },
    branch: { type: 'vengeance_boost', params: { percent: 15 } },
  },
  'precise-shot': {
    boost: { type: 'precise_boost', params: { hit: 3 } },
    branch: { type: 'armor_piercing_shot', params: { ignoreDefense: 20 } },
  },
  'fire-arrow': { boost: { type: 'fire_arrow_power', params: { fire: 10 } }, branch: { type: 'fire_arrow_boost', params: {} } },
  'triple-shot': { boost: { type: 'triple_shot_boost', params: { arrows: 1 } }, branch: { type: 'triple_slash', params: {} } },
  'hawk-eye': { boost: { type: 'hawk_eye_boost', params: { ranged: 2 } }, branch: { type: 'hunter_instinct', params: { melee: 3 } } },
  'binding-arrow': {
    boost: { type: 'binding_arrow_boost', params: { cooldown: sec(1.5), root: sec(2) } },
    branch: { type: 'debuff_spread', params: { radius: 3, durationScale: 0.5 } },
  },
  'leap-shot': { boost: { type: 'leap_shot_boost', params: { cooldown: sec(2) } }, branch: { type: 'dash_slash', params: {} } },
  'arrow-rain': { boost: { type: 'arrow_rain_more', params: { targets: 2, ignoreDefense: 10 } }, branch: { type: 'arrow_rain_boost', params: {} } },
  'cd-reduce': { boost: { type: 'cd_boost', params: { cdr: 10 } }, branch: { type: 'time_warp', params: { percent: 30 } } },
  'mana-drain': { boost: { type: 'mana_drain_boost', params: { percent: 20 } }, branch: { type: 'mana_slash', params: {} } },
  'element-boost': { boost: { type: 'element_boost_boost', params: { cooldown: sec(5) } }, branch: { type: 'element_mastery', params: { percent: 12 } } },
  'greater-cd-reduce': { boost: { type: 'greater_cd_reduce_boost', params: {} }, branch: { type: 'mana_cycle', params: { percent: 30 } } },
  'mana-shield': { boost: { type: 'mana_shield_boost', params: { reduction: 10 } }, branch: { type: 'mana_barrier', params: { percent: 30 } } },
  'mana-spring': { boost: { type: 'mana_spring_boost', params: { regen: 5, hpCost: 5 } }, branch: { type: 'life_spring', params: { percent: 5 } } },
  'element-storm': {
    boost: { type: 'element_storm_boost', params: { mp: 10, damage: 10 } },
    branch: { type: 'ice_storm', params: { powerScale: 0.9, slowPercent: 30, slowMs: sec(3) } },
  },
  'holy-shield': {
    boost: { type: 'holy_shield_boost', params: { absorb: 55, duration: sec(3) } },
    branch: { type: 'holy_retaliation', params: { power: 30, radius: 3 } },
  },
  'high-heal': { boost: { type: 'spirit_boost', params: { regen: 3, cdr: 5 } }, branch: { type: 'spirit_gathering_boost', params: { percent: 10 } } },
  'group-heal': { boost: { type: 'group_heal_boost', params: { mp: 10, power: 30 } }, branch: { type: 'heal_over_time', params: { ticks: 5, scale: 1.3 } } },
  'holy-judgment': { boost: { type: 'holy_judgment_boost', params: { targets: 1, power: 20 } }, branch: { type: 'judgment_hammer', params: {} } },
  'blood-mana': { boost: { type: 'blood_mana_boost', params: { hpCost: 5 } }, branch: { type: 'blood_reverse', params: { mpCost: 20, hpRestore: 15 } } },
  'holy-smite': { boost: { type: 'smite_boost', params: { lifesteal: 5 } }, branch: { type: 'holy_smite_boost', params: { stun: sec(2) } } },
  'holy-domain': { boost: { type: 'holy_domain_boost', params: { mp: 10, cooldown: sec(10) } }, branch: { type: 'holy_arms', params: { damage: 30 } } },
  envenom: { boost: { type: 'envenom_boost', params: { percent: 65 } }, branch: { type: 'toxic_art', params: { percent: 30 } } },
  'deadly-strike': { boost: { type: 'deadly_boost', params: { power: 20, cooldown: sec(2) } }, branch: { type: 'deadly_strike_boost', params: { duration: sec(4) } } },
  'smoke-bomb': { boost: { type: 'smoke_bomb_boost', params: {} }, branch: { type: 'smoke_retreat', params: { distance: 2 } } },
  'precision-strike': {
    boost: { type: 'precision_strike_boost', params: { defense: 3, crit: 5 } },
    branch: { type: 'deadly_rhythm', params: { critDamage: 20 } },
  },
  backstab: { boost: { type: 'backstab_boost', params: { duration: sec(3) } }, branch: { type: 'shadow_shot', params: {} } },
  'poison-mist': { boost: { type: 'mist_boost', params: { slow: 10, radius: 1 } }, branch: { type: 'poison_mist_boost', params: {} } },
  'dodge-counter': { boost: { type: 'dodge_counter_boost', params: { chance: 7 } }, branch: { type: 'shadow_return', params: {} } },
  'battle-shout': {
    boost: { type: 'shout_boost', params: { atk: 5, rage: 10 } },
    branch: { type: 'shout_magic', params: { matk: 10 } },
    rage: { type: 'shout_rage', params: { perSecond: 2, defense: 10 } },
  },
  'rage-strike': {
    boost: { type: 'rage_strike_boost', params: { power: 20 } },
    branch: { type: 'warrior_magic', params: {} },
    rage: { type: 'rage_strike_rage', params: { rage: 25, cooldown: sec(1) } },
  },
  whirlwind: {
    boost: { type: 'whirlwind_boost', params: { radius: 1 } },
    branch: { type: 'warrior_magic', params: {} },
    rage: { type: 'whirlwind_rage', params: { rageCost: 15, duration: sec(4) } },
  },
  bloodthirst: {
    boost: { type: 'bloodthirst_boost', params: { lifesteal: 5, duration: sec(5) } },
    branch: { type: 'bloodthirst_magic', params: { lifesteal: 10 } },
    rage: { type: 'bloodthirst_rage', params: { perPoint: 0.25 } },
  },
  sunder: {
    boost: { type: 'sunder_boost', params: { defense: 10, duration: sec(2) } },
    branch: { type: 'warrior_magic', params: {} },
    rage: { type: 'sunder_rage', params: { rage: 10 } },
  },
  execute: {
    boost: { type: 'execute_boost', params: { threshold: 40 } },
    branch: { type: 'warrior_magic', params: {} },
    rage: { type: 'execute_rage', params: { perPoint: 1 } },
  },
  berserk: {
    boost: { type: 'berserk_boost', params: { perPoint: 0.1, duration: sec(5) } },
    branch: { type: 'berserk_magic', params: { perPoint: 0.5 } },
    rage: { type: 'berserk_rage', params: { percent: 100 } },
  },
  sweep: { boost: { type: 'sweep_boost', params: { angle: 30, targets: 1 } }, branch: { type: 'sweep_basic', params: { cooldown: sec(30) } } },
  'guardian-oath': { boost: { type: 'oath_boost', params: { reduction: 5, duration: sec(5) } }, branch: { type: 'oath_counter', params: { thorns: 20 } } },
  'battle-revival': {
    boost: { type: 'revival_boost', params: { restore: 20, cooldown: sec(30) } },
    branch: { type: 'revival_blood', params: { restore: 10, cooldown: sec(60), lifesteal: 10, duration: sec(10) } },
  },
  'ground-slam': {
    boost: { type: 'whirlwind_boost', params: { radius: 1 } },
    branch: { type: 'warrior_magic', params: {} },
    rage: { type: 'ground_slam_rage', params: { perTarget: 3 } },
  },
  'axe-throw': {
    boost: { type: 'rage_strike_boost', params: { power: 20 } },
    branch: { type: 'warrior_magic', params: {} },
    rage: { type: 'axe_throw_rage', params: { rage: 25 } },
  },
  unyielding: {
    boost: { type: 'unyielding_boost', params: { reduction: 10, duration: sec(3) } },
    branch: { type: 'unyielding_magic', params: { reduction: 40 } },
    rage: { type: 'unyielding_rage', params: { percent: 100 } },
  },
};

const EXTENSION_KEY = /^skill:(.+):(boost|branch|rage)$/;

/** 已點的強化／分支效果（加總的 key）對應的改寫；一招只會有一條線，取第一個 */
export function starExtensionAbility(totals: ReadonlyMap<string, number>, skillId: string): StarExtensionEffect | undefined {
  for (const node of ['boost', 'branch', 'rage'] as const) {
    if (totals.has(`skill:${skillId}:${node}`)) return STAR_EXTENSION_ABILITIES[skillId]?.[node];
  }
  return undefined;
}

/** 職業盤技能線節點的所在線：`{cls}-m{i}-o1／o2／boost`、`-branch／branch1／branch2`、`-rage／rage1／rage2` */
export function starSkillLineOf(nodeId: string): { skill: string; line: StarSkillLine } | null {
  const m = /^(.+-m\d+)-(o[12]|boost|branch[12]?|rage[12]?)$/.exec(nodeId);
  if (!m) return null;
  const line: StarSkillLine = m[2].startsWith('branch') ? 'branch' : m[2].startsWith('rage') ? 'rage' : 'o';
  return { skill: m[1], line };
}

/** 點下 nodeId 是否與已點的同一招其他線衝突（同一招只能走一條線） */
export function starLineConflicts(nodeId: string, allocated: Iterable<string>): boolean {
  const target = starSkillLineOf(nodeId);
  if (!target) return false;
  for (const id of allocated) {
    const other = starSkillLineOf(id);
    if (other && other.skill === target.skill && other.line !== target.line) return true;
  }
  return false;
}

/** 戰鬥已讀取的效果 key（`systems/combat.ts` 的 `addStarBonuses`、`starStat`、`starHitPct`，`maxHpMp.ts`、`regen.ts`、`character.ts`、`skillStar.ts`） */
const ACTIVE_KEY = /^(attr:.+|skill:.+:(learn|level)|hpPct|mpPct|atkPct|matkPct|rangedAtkPct|rangedAtk|critPct|critDmgPct|attackLifestealPct|skillLifestealPct|potionPct|dropPct|goldPct|defPct|evasion|cdrPct|healPct|shieldPct|moveSpeedPct|lowHpPowerPct|partyDmgPct|soloDmgPct|skillDmgPct|evasionRatePct|attackSpeedPct|hit|damageTakenPct|blockPct|mpRegen|attackElementPct|bleedPct|power|dualWield|vs:.+|vsElement:.+|element:.+|tag:.+|alwaysHit|neverCrit|alwaysCrit|noCritDmg|elementalOverload(:cost)?|onCrit:(hp|mp|cd|aspd|bleed)|dualStrike(:cost)?|shieldEdge(:cost)?)$/;
/** 手持某類武器時的效果：`weapon:{武器}:{效果 key}` */
const HELD_KEY = /^weapon:[^:]+:(.+)$/;

/** 效果尚未接進戰鬥（只有顯示）：未列在 `STAR_EXTENSION_ABILITIES` 的強化／分支、戰鬥未讀取的 key */
export function isStarEffectPending(e: Pick<StarEffect, 'key'>): boolean {
  const ext = EXTENSION_KEY.exec(e.key);
  if (ext) return !STAR_EXTENSION_ABILITIES[ext[1]]?.[ext[2] as ExtensionNode];
  const key = HELD_KEY.exec(e.key)?.[1] ?? e.key;
  return !ACTIVE_KEY.test(key);
}
