/**
 * 腐化印記的效果 — `docs/design/46-sigil.md` § 46.15
 *
 * 詞綴抽取一律走 `affix.ts` 的 `generateAffixes`／`rollAffixValue`，混沌類走 `applyChaosSigil`，不另寫一份。
 */

import {
  AFFIX_SOCKETS,
  countSocketedAffixes,
  formatAffixName,
  generateAffixes,
  getAffixTierRange,
  isTierlessAffixType,
  rollAffixValue,
  type Affix,
  type AffixType,
} from './affix';
import { getAbilityDefinition, resolveParamRange, type Ability, type AbilityTemplate } from './ability';
import { getUniqueAffixDefinition, type UniqueAffix } from './uniqueAffix';
import type { EquipmentInstance } from './equipment';
import { applyChaosSigil, type SigilContext } from './sigil';
import { chance, pickWeightedIndex, randomInt } from '../core/rng';

export type CorruptionKind = 'extreme' | 'quality' | 'affixCount' | 'tier' | 'chaos' | 'destroy';
export type AffixCountChange = 'sealAdd' | 'sealRemove' | 'add' | 'remove';

/** § 46.15 效果類別的機率 */
export const CORRUPTION_WEIGHTS: Readonly<Record<CorruptionKind, number>> = {
  extreme: 20, quality: 20, affixCount: 20, tier: 15, chaos: 15, destroy: 10,
};
/** § 46.15 詞綴增減的四種結果，各 25% */
export const AFFIX_COUNT_CHANGE_WEIGHTS: Readonly<Record<AffixCountChange, number>> = {
  sealAdd: 25, sealRemove: 25, add: 25, remove: 25,
};
/** § 46.15 品質重抽的範圍（均等整數，可超過工藝上限） */
export const CORRUPTION_QUALITY_RANGE: readonly [number, number] = [10, 40];
/** § 46.15 Tier 變更的兩個結果，各 50% */
export const CORRUPTION_TIER_TARGETS: readonly [number, number] = [7, 1];
/** § 46.15 新抽詞綴的 Tier 權重 */
export const CORRUPTION_NEW_AFFIX_TIER_WEIGHTS: Readonly<Record<number, number>> = { 4: 50, 5: 40, 6: 10 };
/** § 46.12 一件最多 1 條封印詞綴，腐化不突破 */
const MAX_SEALED = 1;

export type CorruptionTarget = Pick<EquipmentInstance, 'affixes' | 'quality' | 'ability' | 'uniqueAffix' | 'affixSlots'>;

export interface CorruptionResult {
  kind: CorruptionKind;
  /** 只在 `affixCount` 時帶 */
  change?: AffixCountChange;
  /** 只在 `extreme` 時帶：true＝最好 */
  best?: boolean;
  /** 寫回實例的欄位；一律含 `isCorrupted: true` */
  patch: Partial<EquipmentInstance>;
  message: string;
}

function pickWeighted<K extends string>(weights: Readonly<Record<K, number>>): K {
  const keys = Object.keys(weights) as K[];
  return keys[pickWeightedIndex(keys.map(k => weights[k]))];
}

function label(a: Affix): string {
  return isTierlessAffixType(a.type) ? formatAffixName(a) : `${formatAffixName(a)} T${a.tier}`;
}

/** 元素侵蝕每跳傷害的區間（同 `rollErosionDamage`，`07-affix.md` § 7.4） */
function erosionRange(weaponBaseDamage: number): [number, number] {
  const max = Math.max(1, Math.floor(weaponBaseDamage));
  return [Math.max(1, Math.floor(max / 2)), max];
}

function extremeAffix(a: Affix, best: boolean, ctx: SigilContext): Affix {
  if (isTierlessAffixType(a.type)) return a;
  const range = getAffixTierRange(a, ctx.category);
  if (!range) return a;
  const next: Affix = { ...a, value: best ? range.max : range.min };
  if (a.type === 'element_erosion' && a.dotDamage != null) {
    const [lo, hi] = erosionRange(ctx.weaponBaseDamage ?? 1);
    next.dotDamage = best ? hi : lo;
  }
  return next;
}

function extremeAbility(ability: Ability, best: boolean, template: AbilityTemplate): Ability {
  const def = getAbilityDefinition(ability.type);
  if (!def) return ability;
  const params = { ...ability.params };
  for (const p of def.params) {
    const [min, max] = resolveParamRange(p, template);
    params[p.key] = best === !p.lowerIsBetter ? max : min;
  }
  return { ...ability, params };
}

function extremeUnique(affix: UniqueAffix, best: boolean): UniqueAffix {
  const range = getUniqueAffixDefinition(affix.type).range;
  return range ? { ...affix, value: best ? range[1] : range[0] } : affix;
}

/** § 46.15 新抽一條詞綴：種類照新增印記（§ 46.11），Tier 走 `CORRUPTION_NEW_AFFIX_TIER_WEIGHTS` */
function rollNewAffix(ctx: SigilContext, exclude: Affix[]): Affix | undefined {
  return generateAffixes(ctx.category, ctx.charLevel, 1, false, {
    minTier: 4, maxTier: 6, uniformTier: true, tierWeights: CORRUPTION_NEW_AFFIX_TIER_WEIGHTS,
    excludeTypes: exclude.map(a => a.type),
    ownerClass: ctx.ownerClass,
    ...(ctx.weaponBaseDamage != null ? { weaponBaseDamage: ctx.weaponBaseDamage } : {}),
  })[0];
}

function changeAffixCount(item: CorruptionTarget, ctx: SigilContext, change: AffixCountChange): { affixes?: Affix[]; message: string } {
  const affixes = item.affixes;
  const socketed = affixes.filter(a => !a.sealed);
  const sealed = affixes.filter(a => a.sealed);
  if (change === 'sealAdd') {
    if (sealed.length >= MAX_SEALED) return { message: '封印詞綴已滿，沒有變化' };
    const added = rollNewAffix(ctx, affixes);
    if (!added) return { message: '沒有可以新增的詞綴種類，沒有變化' };
    return { affixes: [...affixes, { ...added, sealed: true }], message: `新增封印詞綴 ${label(added)}` };
  }
  if (change === 'sealRemove') {
    if (sealed.length === 0) return { message: '沒有封印詞綴，沒有變化' };
    return { affixes: socketed, message: `刪除封印詞綴 ${label(sealed[0])}` };
  }
  if (change === 'add') {
    if (countSocketedAffixes(affixes) >= (item.affixSlots ?? AFFIX_SOCKETS)) return { message: '沒有空洞，沒有變化' };
    const added = rollNewAffix(ctx, affixes);
    if (!added) return { message: '沒有可以新增的詞綴種類，沒有變化' };
    return { affixes: [...socketed, added, ...sealed], message: `新增詞綴 ${label(added)}` };
  }
  if (affixes.length === 0) return { message: '沒有詞綴，沒有變化' };
  const index = randomInt(0, affixes.length - 1);
  return { affixes: affixes.filter((_, i) => i !== index), message: `刪除詞綴 ${label(affixes[index])}` };
}

function changeTier(affixes: Affix[], ctx: SigilContext): { affixes?: Affix[]; message: string } {
  if (affixes.length === 0) return { message: '沒有詞綴，沒有變化' };
  const index = randomInt(0, affixes.length - 1);
  const old = affixes[index];
  if (isTierlessAffixType(old.type)) return { message: `抽到 ${label(old)}，沒有 Tier 可變，沒有變化` };
  const tier = CORRUPTION_TIER_TARGETS[chance(0.5) ? 0 : 1];
  const next = [...affixes];
  next[index] = { ...old, tier, value: rollAffixValue(tier, old.type as AffixType, ctx.category) };
  return { affixes: next, message: `${formatAffixName(old)} 從 T${old.tier} 變成 T${tier}` };
}

/**
 * § 46.15 腐化：抽一類效果套用，結果一律標成腐化裝備。
 * `abilityTemplate` 給隨機技能算參數區間（武器值上限）；沒有隨機技能時可省略。
 */
export function applyCorruption(item: CorruptionTarget, ctx: SigilContext, abilityTemplate?: AbilityTemplate): CorruptionResult {
  const kind = pickWeighted(CORRUPTION_WEIGHTS);
  const patch: Partial<EquipmentInstance> = { isCorrupted: true };
  const done = (message: string, extra: Partial<CorruptionResult> = {}): CorruptionResult =>
    ({ kind, patch, message: `腐化印記：${message}`, ...extra });

  if (kind === 'extreme') {
    const best = chance(0.5);
    patch.affixes = item.affixes.map(a => extremeAffix(a, best, ctx));
    if (item.ability && abilityTemplate) patch.ability = extremeAbility(item.ability, best, abilityTemplate);
    if (item.uniqueAffix) patch.uniqueAffix = extremeUnique(item.uniqueAffix, best);
    return done(best ? '所有數值推到最好' : '所有數值推到最差', { best });
  }
  if (kind === 'quality') {
    patch.quality = randomInt(...CORRUPTION_QUALITY_RANGE);
    return done(`品質變成 ${patch.quality}%`);
  }
  if (kind === 'affixCount') {
    const change = pickWeighted(AFFIX_COUNT_CHANGE_WEIGHTS);
    const result = changeAffixCount(item, ctx, change);
    if (result.affixes) patch.affixes = result.affixes;
    return done(result.message, { change });
  }
  if (kind === 'tier') {
    const result = changeTier(item.affixes, ctx);
    if (result.affixes) patch.affixes = result.affixes;
    return done(result.message);
  }
  if (kind === 'chaos') {
    patch.affixes = applyChaosSigil(item.affixes, ctx).affixes;
    return done('詞綴全部重抽');
  }
  patch.isDestroyed = true;
  return done('裝備損毀了');
}
