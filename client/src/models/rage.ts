/**
 * 戰士的怒氣（`23-class-magic.md` § 23.9）：存在 `character.rage`，職業魔法以怒氣取代 MP 消耗。
 */
import type { ActiveEffect, StatModifier } from './effect';
import type { Skill } from './skill';
import { gameNow } from '../core/clock';
import type { ClassName } from './character';

/** 沒有 MP、以怒氣施放職業魔法的職業（`04-character.md` § 4.13） */
export const usesRage = (cls: ClassName): boolean => cls === 'warrior';

/** 怒氣上限基礎值；詞綴「怒氣上限」另加（`07-affix.md` § 7.6） */
export const RAGE_MAX = 100;
/** 最後一次獲得怒氣後開始減少前的延遲 */
export const RAGE_DECAY_DELAY_MS = 2000;
export const RAGE_DECAY_PER_SECOND = 5;
/** 被命中時每受到有效最大 HP 1% 的傷害得到的怒氣（設計區間 3～5，以模擬決定） */
export let RAGE_PER_HP_PERCENT = 3;
/** 模擬調參用（`simulateReaperFight.mts --rage-per-hp=N`） */
export function setRagePerHpPercent(n: number): void { RAGE_PER_HP_PERCENT = n; }
/** 狂暴等 buff 的怒氣消耗減免 stat */
export const RAGE_COST_REDUCTION_STAT = 'rage_cost_reduction';
/** buff 持續期間每秒怒氣 +X（星盤戰吼怒氣分支） */
export const RAGE_PER_SECOND_STAT = 'rage_per_second';
/** buff 持續期間獲得的怒氣 +X%（星盤狂暴怒氣分支） */
export const RAGE_GAIN_BONUS_STAT = 'rage_gain_bonus';
/** buff 持續期間被命中獲得的怒氣 +X%（星盤不屈怒氣分支） */
export const RAGE_HIT_GAIN_BONUS_STAT = 'rage_hit_gain_bonus';

export const clampRage = (rage: number, max: number = RAGE_MAX): number => Math.max(0, Math.min(max, rage));

/** 被命中時的怒氣獲得：實際受到的傷害（減傷後）佔有效最大 HP 的比例 */
export function rageFromDamageTaken(damage: number, effectiveMaxHp: number): number {
  if (damage <= 0 || effectiveMaxHp <= 0) return 0;
  return (damage / effectiveMaxHp) * 100 * RAGE_PER_HP_PERCENT;
}

/** 這次施放實際扣的怒氣：消耗全部者扣當下怒氣 */
export function skillRageCost(skill: Pick<Skill, 'rageCost' | 'rageCostAll'>, rage: number): number {
  return skill.rageCostAll ? rage : skill.rageCost ?? 0;
}

/** 怒氣是否足以施放：消耗全部者需達 `rageMin` */
export function hasSkillRage(skill: Pick<Skill, 'rageCost' | 'rageCostAll' | 'rageMin'>, rage: number): boolean {
  return skill.rageCostAll ? rage >= (skill.rageMin ?? 0) : rage >= (skill.rageCost ?? 0);
}

/** 生效中的怒氣消耗減免 %，上限 100 */
export function rageCostReductionPercent(activeEffects: readonly ActiveEffect[] | undefined, now: number = gameNow()): number {
  if (!activeEffects) return 0;
  let pct = 0;
  for (const e of activeEffects) {
    if (e.type !== 'buff' || e.target !== 'player' || now >= e.startTime + e.duration) continue;
    for (const m of e.modifiers ?? []) if (m.stat === RAGE_COST_REDUCTION_STAT) pct += m.value;
  }
  return Math.min(100, pct);
}

/** 怒氣消耗減免：buff（狂暴）＋詞綴「減少怒氣消耗」，加總上限 100% */
export function applyRageCostReduction(skill: Skill, activeEffects: readonly ActiveEffect[] | undefined, affixPercent: number = 0): Skill {
  const pct = Math.min(100, rageCostReductionPercent(activeEffects) + affixPercent);
  if (pct <= 0 || !skill.rageCost) return skill;
  return { ...skill, rageCost: Math.floor(skill.rageCost * (100 - pct) / 100) };
}

/**
 * buff 類職業魔法施放後的怒氣與 buff 加成：扣消耗、加施放獲得（× `gainScale`）；
 * 依消耗量給加成者（狂暴、嗜血怒氣分支）把加成併進 buff；每秒怒氣、怒氣獲得加成併進 buff。
 */
export function resolveRageOnSelfCast(skill: Skill, rage: number, max: number = RAGE_MAX, gainScale = 1): { rage: number; modifiers: StatModifier[] } {
  const spent = skillRageCost(skill, rage);
  const modifiers = [...(skill.buffModifiers ?? [])];
  if (skill.rageBonusPerPoint) {
    modifiers.push({ stat: skill.rageBonusStat ?? 'attack_power', value: Math.floor(spent * skill.rageBonusPerPoint), isPercent: true });
  }
  if (skill.ragePerSecond) modifiers.push({ stat: RAGE_PER_SECOND_STAT, value: skill.ragePerSecond, isPercent: false });
  if (skill.rageGainBonusPercent) modifiers.push({ stat: RAGE_GAIN_BONUS_STAT, value: skill.rageGainBonusPercent, isPercent: true });
  if (skill.rageHitGainBonusPercent) modifiers.push({ stat: RAGE_HIT_GAIN_BONUS_STAT, value: skill.rageHitGainBonusPercent, isPercent: true });
  return { rage: clampRage(rage - spent + (skill.rageGain ?? 0) * gainScale, max), modifiers };
}

/** 攻擊類職業魔法施放後的怒氣：扣消耗；命中任一目標時加命中獲得（× `gainScale`） */
export function resolveRageAfterAttack(skill: Skill, rage: number, landed: boolean, max: number = RAGE_MAX, gainScale = 1): number {
  return clampRage(rage - skillRageCost(skill, rage) + (landed ? (skill.rageGain ?? 0) * gainScale : 0), max);
}

/** 生效中 buff 的怒氣 stat 合計（每秒怒氣、怒氣獲得 %） */
export function rageBuffTotal(activeEffects: readonly ActiveEffect[] | undefined, stat: string, now: number = gameNow()): number {
  let total = 0;
  for (const e of activeEffects ?? []) {
    if (e.type !== 'buff' || e.target !== 'player' || now >= e.startTime + e.duration) continue;
    for (const m of e.modifiers ?? []) if (m.stat === stat) total += m.value;
  }
  return total;
}

/** 記一次怒氣獲得（任何產生怒氣的事件，含已滿被截掉的），重置減少計時 */
export function markRageGain(loop: { rageIdleMs?: number }): void {
  loop.rageIdleMs = 0;
}

/** 怒氣減少：本 tick 有獲得怒氣則不減少並重置計時；距上次獲得滿延遲後每秒減少 */
export function tickRageDecay(
  rage: number, idleMs: number, elapsedMs: number, gainedNow: boolean, max: number = RAGE_MAX,
): { rage: number; idleMs: number } {
  if (gainedNow) return { rage: clampRage(rage, max), idleMs: 0 };
  const next = idleMs + elapsedMs;
  const decayingMs = Math.max(0, next - Math.max(RAGE_DECAY_DELAY_MS, idleMs));
  return { rage: clampRage(rage - decayingMs / 1000 * RAGE_DECAY_PER_SECOND, max), idleMs: next };
}
