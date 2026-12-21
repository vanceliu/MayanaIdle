/**
 * 星盤技能等級對技能數值與冷卻的轉換（`56-star-chart.md` § 56.5）。
 *
 * 順序：依等級的冷卻 → 隨機技能（`abilitySkill.ts`）→ 依等級乘數值（只有職業技能有等級）。
 * 施放當下轉換，存回 store 的仍是原技能。
 */
import type { Character } from './character';
import type { Skill, SkillDebuffDef, SkillSelfBuff } from './skill';
import type { ActiveEffect, StatModifier } from './effect';
import { gameNow } from '../core/clock';
import { isClassMagic } from './classSkills';
import { STAR_COOLDOWN_BY_LEVEL, starSkillLevel, starTotalsOf } from './starChart';
import { MP_REFUND_STAT, applyStarExtension } from './abilitySkill';
import { STAR_EXTENSION_ABILITIES, starExtensionAbility } from './starExtension';
import { instantiateFromTemplate } from './skillTemplate';
import { applyRageCostReduction } from './rage';
import { collectAffixBonuses, type Affix } from './affix';
import type { Ability } from './ability';

type StarOwner = Pick<Character, 'className' | 'starChart'>;
type GearLike = readonly ({ ability?: Ability; affixes?: Affix[]; quality?: number } | null | undefined)[];

/** 職業技能 I／II／III 的倍率 */
export const CLASS_SKILL_LEVEL_SCALE = [0.3, 0.6, 1] as const;
/** 逐招等級倍率例外（`56-star-chart.md` § 56.5），I／II／III；未列的部分照職業倍率 */
interface SkillLevelOverride {
  buff?: readonly [number, number, number];
  selfBuff?: readonly [number, number, number];
  /** `applyDebuff` 的持續時間（含持盾），四捨五入到 ms */
  debuffDuration?: readonly [number, number, number];
  /** 增益持續時間，四捨五入到 ms */
  buffDuration?: readonly [number, number, number];
  ignoreDefense?: readonly [number, number, number];
  /** 閃避反擊的反擊普攻傷害倍率 */
  counterDamage?: readonly [number, number, number];
  /** 技能攻擊力與物理段不打折，改以打擊次數與 HP 消耗區分等級：與 III 的差 */
  randomHitsDelta?: readonly [number, number, number];
  selfHpCostDelta?: readonly [number, number, number];
  /** 每點怒氣的加成照職業倍率打折（嗜血怒氣分支） */
  rageBonusPerPoint?: true;
  /** 期間怒氣獲得 % 照職業倍率打折（狂暴怒氣分支） */
  rageGainBonus?: true;
}
const SKILL_LEVEL_OVERRIDES: Record<string, SkillLevelOverride> = {
  'shield-bash': { debuffDuration: [1 / 3, 2 / 3, 1] },
  'iron-shield': { buff: [0.25, 0.625, 1] },
  'blood-curse': { randomHitsDelta: [-3, -2, 0], selfHpCostDelta: [10, 5, 0] },
  vengeance: { selfBuff: [0.4, 0.7, 1] },
  'precise-shot': { buffDuration: [1 / 3, 2 / 3, 1] },
  'fire-arrow': { buff: [1 / 3, 2 / 3, 1], buffDuration: [1 / 3, 2 / 3, 1] },
  'hawk-eye': { buffDuration: [1 / 3, 2 / 3, 1] },
  'binding-arrow': { debuffDuration: [0.2, 0.5, 1] },
  'arrow-rain': { ignoreDefense: [0.4, 0.7, 1] },
  'cd-reduce': { buff: [1 / 3, 2 / 3, 1] },
  'dodge-counter': { counterDamage: [0.3, 0.6, 1] },
  bloodthirst: { rageBonusPerPoint: true },
  berserk: { rageGainBonus: true },
};

/** 等級 I 的冷卻＝表列 ÷ 0.8；每升一級 −10%（以 I 的冷卻計） */
const CD_BASE_DIVISOR = 0.8;

/** 四捨五入的效果數值（其餘無條件捨去） */
const ROUNDED_STATS: Record<string, ReadonlySet<string>> = {
  'precise-shot': new Set(['hit']),
  'hawk-eye': new Set(['ranged_attack', 'melee_attack']),
};
/** 打折持續時間而非數值的技能 */
const DURATION_SCALED = new Set(['smoke-bomb']);

/** 依絕對值無條件捨去（負值效果不放大） */
const FLOOR_EPSILON = 1e-9;
const scaleDown = (value: number, f: number) => Math.sign(value) * Math.floor(Math.abs(value) * f + FLOOR_EPSILON);
const scaleRound = (value: number, f: number) => Math.sign(value) * Math.round(Math.abs(value) * f);
/** 百分比小數（0.7＝70%）以整數 % 捨去 */
const scaleRatio = (ratio: number, f: number) => Math.floor(Math.round(ratio * 100) * f + FLOOR_EPSILON) / 100;

/**
 * 說明文字裡的數字跟著改：依序在文字中尋找每個舊值（絕對值）並換成新值，
 * 從上一個替換處往後找，同一句裡相同的數字不會被重複替換。
 */
function rewriteNumbers(text: string | undefined, pairs: [number, number][]): string | undefined {
  if (!text) return text;
  let out = text;
  let cursor = 0;
  for (const [from, to] of pairs) {
    const re = new RegExp(`(?<![\\d.])${Math.abs(from)}(?![\\d.])`, 'g');
    re.lastIndex = cursor;
    const m = re.exec(out);
    if (!m) continue;
    const next = from === to ? m[0] : String(Math.abs(to));
    out = out.slice(0, m.index) + next + out.slice(m.index + m[0].length);
    cursor = m.index + next.length;
  }
  return out;
}

const modifierPairs = (from?: StatModifier[], to?: StatModifier[]): [number, number][] =>
  (from ?? []).map((m, i) => [m.value, to?.[i]?.value ?? m.value]);
const ratioPercent = (r: number | undefined) => Math.round((r ?? 0) * 100);

function scaleModifiers(mods: StatModifier[] | undefined, f: number, rounded?: ReadonlySet<string>): StatModifier[] | undefined {
  return mods?.map(m => ({ ...m, value: rounded?.has(m.stat) ? scaleRound(m.value, f) : scaleDown(m.value, f) }));
}

function scaleDebuff(def: SkillDebuffDef | undefined, f: number, durationF = 1): SkillDebuffDef | undefined {
  if (!def) return def;
  const next: SkillDebuffDef = {
    ...def,
    ...(durationF !== 1 ? {
      ...(def.duration !== undefined ? { duration: Math.round(def.duration * durationF) } : {}),
      ...(def.shieldDuration !== undefined ? { shieldDuration: Math.round(def.shieldDuration * durationF) } : {}),
    } : {}),
    ...(def.modifiers ? { modifiers: scaleModifiers(def.modifiers, f) } : {}),
    ...(def.dotDamagePercent !== undefined ? { dotDamagePercent: scaleRatio(def.dotDamagePercent, f) } : {}),
    ...(def.twoHandedDotDamagePercent !== undefined ? { twoHandedDotDamagePercent: scaleRatio(def.twoHandedDotDamagePercent, f) } : {}),
    ...(def.dotDamage !== undefined ? { dotDamage: scaleDown(def.dotDamage, f) } : {}),
  };
  return { ...next, description: rewriteNumbers(def.description, debuffPairs(def, next)) ?? def.description };
}

function debuffPairs(from: SkillDebuffDef, to: SkillDebuffDef): [number, number][] {
  return [
    ...modifierPairs(from.modifiers, to.modifiers),
    [ratioPercent(from.dotDamagePercent), ratioPercent(to.dotDamagePercent)],
    [ratioPercent(from.twoHandedDotDamagePercent), ratioPercent(to.twoHandedDotDamagePercent)],
    [from.dotDamage ?? 0, to.dotDamage ?? 0],
  ];
}

function scaleSelfBuff(buff: SkillSelfBuff | undefined, f: number): SkillSelfBuff | undefined {
  if (!buff) return buff;
  const next: SkillSelfBuff = {
    ...buff,
    ...(buff.modifiers ? { modifiers: scaleModifiers(buff.modifiers, f) } : {}),
    ...(buff.scaleByMissingHp ? { scaleByMissingHp: { ...buff.scaleByMissingHp, maxPercent: scaleDown(buff.scaleByMissingHp.maxPercent, f) } } : {}),
  };
  const pairs: [number, number][] = [
    ...modifierPairs(buff.modifiers, next.modifiers),
    [buff.scaleByMissingHp?.maxPercent ?? 0, next.scaleByMissingHp?.maxPercent ?? 0],
  ];
  return { ...next, description: rewriteNumbers(buff.description, pairs) ?? buff.description };
}

/** 職業技能依等級倍率轉換：傷害、治癒、護盾、輔助效果、攻擊技附帶效果；時間與代價不變（逐招例外見 SKILL_LEVEL_OVERRIDES） */
function scaleClassSkill(skill: Skill, f: number, level: number): Skill {
  if (f === 1) return skill;
  const rounded = ROUNDED_STATS[skill.id];
  const o = SKILL_LEVEL_OVERRIDES[skill.id] ?? {};
  const at = (scale: readonly number[] | undefined) => scale?.[level - 1] ?? f;
  const next: Skill = {
    ...skill,
    ...(o.randomHitsDelta
      ? {
        randomHits: (skill.randomHits ?? 0) + o.randomHitsDelta[level - 1],
        selfHpCostPercent: (skill.selfHpCostPercent ?? 0) + (o.selfHpCostDelta?.[level - 1] ?? 0),
      }
      : {
        power: scaleDown(skill.power, f),
        physicalScale: (skill.physicalScale ?? 1) * f,
      }),
    ...(skill.shieldPower !== undefined ? { shieldPower: scaleDown(skill.shieldPower, f) } : {}),
    ...(skill.mpRestorePercent !== undefined ? { mpRestorePercent: scaleDown(skill.mpRestorePercent, f) } : {}),
    ...(skill.hpRestorePercent !== undefined ? { hpRestorePercent: scaleDown(skill.hpRestorePercent, f) } : {}),
    ...(skill.shieldBreakBurst ? { shieldBreakBurst: { ...skill.shieldBreakBurst, power: scaleDown(skill.shieldBreakBurst.power, f) } } : {}),
    ...(DURATION_SCALED.has(skill.id) && skill.buffDuration !== undefined
      ? { buffDuration: Math.floor(skill.buffDuration * f) }
      : { buffModifiers: scaleModifiers(skill.buffModifiers, at(o.buff), rounded) }),
    ...(o.buffDuration && skill.buffDuration !== undefined ? { buffDuration: Math.round(skill.buffDuration * o.buffDuration[level - 1]) } : {}),
    ...(o.ignoreDefense && skill.ignoreDefensePercent !== undefined
      ? { ignoreDefensePercent: scaleDown(skill.ignoreDefensePercent, o.ignoreDefense[level - 1]) } : {}),
    ...(o.counterDamage ? { counterDamageScale: o.counterDamage[level - 1] } : {}),
    ...(o.rageBonusPerPoint && skill.rageBonusPerPoint !== undefined
      ? { rageBonusPerPoint: Math.round(skill.rageBonusPerPoint * f * 1000) / 1000 } : {}),
    ...(o.rageGainBonus && skill.rageGainBonusPercent !== undefined
      ? { rageGainBonusPercent: scaleDown(skill.rageGainBonusPercent, f) } : {}),
    ...(skill.hpDamagePercent !== undefined
      ? { hpDamagePercent: Math.floor(skill.hpDamagePercent * f * 1000 + FLOOR_EPSILON) / 1000 } : {}),
    applyDebuff: scaleDebuff(skill.applyDebuff, f, o.debuffDuration?.[level - 1]),
    onHitDebuff: scaleDebuff(skill.onHitDebuff, f),
    selfBuff: scaleSelfBuff(skill.selfBuff, at(o.selfBuff)),
  };
  // 說明文字：增益效果（含淬毒的附毒％、聖光護盾的技能攻擊力）、回魔％
  const buffPairs: [number, number][] = [
    ...modifierPairs(skill.buffModifiers, next.buffModifiers),
    [skill.shieldPower ?? 0, next.shieldPower ?? 0],
    [ratioPercent(skill.onHitDebuff?.dotDamagePercent), ratioPercent(next.onHitDebuff?.dotDamagePercent)],
    ...(o.rageBonusPerPoint && skill.rageBonusPerPoint !== undefined ? [[skill.rageBonusPerPoint, next.rageBonusPerPoint ?? 0] as [number, number]] : []),
    ...(o.rageGainBonus && skill.rageGainBonusPercent !== undefined
      ? [[1 + skill.rageGainBonusPercent / 100, 1 + (next.rageGainBonusPercent ?? 0) / 100] as [number, number]] : []),
  ];
  return {
    ...next,
    buffEffect: rewriteNumbers(skill.buffEffect, buffPairs),
    description: skill.mpRestorePercent !== undefined && skill.selfHpCostPercent !== undefined
      ? `扣最大 HP ${skill.selfHpCostPercent}%，回復最大 MP ${next.mpRestorePercent}%`
      : skill.hpRestorePercent !== undefined && skill.selfMpCostPercent !== undefined
      ? `扣最大 MP ${skill.selfMpCostPercent}%，回復最大 HP ${next.hpRestorePercent}%`
      : rewriteNumbers(skill.description, o.randomHitsDelta
        ? [[skill.selfHpCostPercent ?? 0, next.selfHpCostPercent ?? 0], [skill.aoeRadius ?? 0, skill.aoeRadius ?? 0], [skill.randomHits ?? 0, next.randomHits ?? 0]]
        : [[skill.ignoreDefensePercent ?? 0, next.ignoreDefensePercent ?? 0], [skill.hpDamagePercent ?? 0, next.hpDamagePercent ?? 0]]),
  };
}

/** 基礎魔法分類（技能 tooltip）：攻擊、回復、護盾增益；聖光術不屬任何一類 */
export type BasicMagicCategory = 'attack' | 'heal' | 'shield';
export const BASIC_MAGIC_CATEGORY_LABEL: Record<BasicMagicCategory, string> = {
  attack: '基礎攻擊魔法', heal: '基礎回復魔法', shield: '基礎護盾增益魔法',
};
const UNCATEGORIZED_MAGIC = new Set(['holy-light']);

export function basicMagicCategoryOf(skill: Pick<Skill, 'id' | 'type'>): BasicMagicCategory | null {
  if (isClassMagic(skill.id) || UNCATEGORIZED_MAGIC.has(skill.id)) return null;
  if (skill.type === 'attack') return 'attack';
  if (skill.type === 'heal') return 'heal';
  return skill.type === 'buff' ? 'shield' : null;
}

/** 冷卻隨星盤等級變動的技能（有冷卻的職業技能） */
export const hasStarCooldown = (skill: Pick<Skill, 'id' | 'cooldown'>): boolean =>
  isClassMagic(skill.id) && skill.cooldown > 0;

/** 等級 I～III 的冷卻（ms）：表列 ÷ 0.8 × (1 − 10% × (等級 − 1))，四捨五入到 0.1 秒 */
export function starCooldownAt(cooldown: number, level: number): number {
  return Math.round((cooldown / CD_BASE_DIVISOR) * (1 - (level - 1) * 0.1) / 100) * 100;
}

/** 等級 I／II／III 的冷卻（ms） */
export function starCooldownSteps(skill: Pick<Skill, 'id' | 'cooldown'>): number[] {
  return [...(STAR_COOLDOWN_BY_LEVEL[skill.id] ?? [1, 2, 3].map(level => starCooldownAt(skill.cooldown, level)))];
}

export function applyStarCooldown(skill: Skill, owner: StarOwner): Skill {
  if (!hasStarCooldown(skill)) return skill;
  const cooldown = starCooldownSteps(skill)[starSkillLevel(starTotalsOf(owner.starChart, owner.className).totals, skill.id) - 1];
  return cooldown === skill.cooldown ? skill : { ...skill, cooldown };
}

/** 指定等級（I～III）的職業技能數值；基礎魔法原樣回傳 */
export function skillAtStarLevel(skill: Skill, level: number): Skill {
  if (!isClassMagic(skill.id)) return skill;
  return scaleClassSkill(skill, CLASS_SKILL_LEVEL_SCALE[level - 1], level);
}

/** 依星盤等級乘數值（職業技能 I～III；基礎魔法沒有等級） */
export function applyStarLevel(skill: Skill, owner: StarOwner): Skill {
  const level = skillStarLevel(skill, owner);
  return level === null ? skill : skillAtStarLevel(skill, level);
}

/** 血契之星：技能耗魔改扣等量 HP（`56-star-chart.md` § 56.6） */
function applyBloodPact(skill: Skill, owner: StarOwner): Skill {
  if (skill.mpCost <= 0 || !starTotalsOf(owner.starChart, owner.className).flags.has('bloodPact')) return skill;
  return { ...skill, hpCost: (skill.hpCost ?? 0) + skill.mpCost, mpCost: 0 };
}

/** 燃魔之星的耗魔加成 %（`56-star-chart.md` § 56.6） */
export const MANA_BURN_PERCENT = 30;

/** 燃魔之星：技能耗魔 +30%（floor），在血契之前套用 */
function applyManaBurn(skill: Skill, owner: StarOwner): Skill {
  if (skill.mpCost <= 0 || !starTotalsOf(owner.starChart, owner.className).flags.has('manaBurn')) return skill;
  return { ...skill, mpCost: Math.floor(skill.mpCost * (100 + MANA_BURN_PERCENT) / 100) };
}

/** 魔法節約等 buff 的耗魔減免 stat（`23-class-magic.md` § 23.5） */
export const MP_COST_REDUCTION_STAT = 'mp_cost_reduction';

/** 生效中的耗魔減免 %，上限 100 */
export function mpCostReductionPercent(activeEffects: readonly ActiveEffect[] | undefined, now: number = gameNow()): number {
  if (!activeEffects) return 0;
  let pct = 0;
  for (const e of activeEffects) {
    if (e.type !== 'buff' || e.target !== 'player' || now >= e.startTime + e.duration) continue;
    for (const m of e.modifiers ?? []) if (m.stat === MP_COST_REDUCTION_STAT) pct += m.value;
  }
  return Math.min(100, pct);
}

/** 法力循環 buff 期間：`mpRefund`＝實際 MP 消耗 × X%（扣完消耗後加回） */
function applyMpRefund(skill: Skill, activeEffects: readonly ActiveEffect[] | undefined, now: number = gameNow()): Skill {
  if (!activeEffects || skill.mpCost <= 0) return skill;
  let pct = 0;
  for (const e of activeEffects) {
    if (e.type !== 'buff' || e.target !== 'player' || now >= e.startTime + e.duration) continue;
    for (const m of e.modifiers ?? []) if (m.stat === MP_REFUND_STAT) pct += m.value;
  }
  return pct > 0 ? { ...skill, mpRefund: Math.floor(skill.mpCost * Math.min(100, pct) / 100) } : skill;
}

function applyMpCostReduction(skill: Skill, activeEffects: readonly ActiveEffect[] | undefined): Skill {
  const pct = mpCostReductionPercent(activeEffects);
  if (pct <= 0 || skill.mpCost <= 0) return skill;
  return { ...skill, mpCost: Math.floor(skill.mpCost * (100 - pct) / 100) };
}

/** 施放當下的技能：星盤冷卻 → 隨機技能 → 星盤等級 → 燃魔 → 耗魔減免 → 血契 */
export function resolveSkill(skill: Skill, gear: GearLike, owner: StarOwner, activeEffects?: readonly ActiveEffect[]): Skill {
  const starAbility = starExtensionAbility(starTotalsOf(owner.starChart, owner.className).totals, skill.id);
  const leveled = applyManaBurn(applyStarLevel(applyStarExtension(applyStarCooldown(skill, owner), starAbility), owner), owner);
  const affixRageCut = collectAffixBonuses(gear.filter(g => g != null)).rage_cost_reduction;
  return applyMpRefund(applyBloodPact(applyRageCostReduction(applyMpCostReduction(leveled, activeEffects), activeEffects, affixRageCut), owner), activeEffects);
}

/** 星盤把技能改為被動的改寫（元素精通）：學會且走這條線時，被動的效果數值常駐 */
const PASSIVE_EXTENSION_TYPES: ReadonlySet<string> = new Set(['element_mastery']);
const PASSIVE_EXTENSIONS = Object.entries(STAR_EXTENSION_ABILITIES)
  .flatMap(([skillId, nodes]) => Object.entries(nodes).filter(([, e]) => PASSIVE_EXTENSION_TYPES.has(e!.type)).map(([node]) => ({ skillId, node })));
const PASSIVE_CACHE = new WeakMap<readonly string[], { cls: string; mods: StatModifier[] }>();

/** 星盤被動化技能的常駐效果（依技能等級打折）；`systems/combat.ts` 的 `getCombatBonuses` 併入同名加成 */
export function starPassiveModifiers(owner: StarOwner): StatModifier[] {
  if (!owner.starChart?.length) return [];
  const hit = PASSIVE_CACHE.get(owner.starChart);
  if (hit && hit.cls === owner.className) return hit.mods;
  const totals = starTotalsOf(owner.starChart, owner.className).totals;
  const mods: StatModifier[] = [];
  for (const { skillId, node } of PASSIVE_EXTENSIONS) {
    if (!totals.has(`skill:${skillId}:learn`) || !totals.has(`skill:${skillId}:${node}`)) continue;
    const template = instantiateFromTemplate(skillId);
    if (!template) continue;
    mods.push(...(resolveSkill({ ...template, lastUsedAt: 0 }, [], owner).buffModifiers ?? []));
  }
  PASSIVE_CACHE.set(owner.starChart, { cls: owner.className, mods });
  return mods;
}

/** 未點任何星盤節點時的技能：技能 tooltip 用它找出隨星盤變動的數值（§ 56.5 一律標黃） */
export function resolveSkillWithoutStars(skill: Skill, gear: GearLike, owner: StarOwner, activeEffects?: readonly ActiveEffect[]): Skill {
  return resolveSkill(skill, gear, { className: owner.className, starChart: [] }, activeEffects);
}

export function resolveSkills(skills: Skill[], gear: GearLike, owner: StarOwner, activeEffects?: readonly ActiveEffect[]): Skill[] {
  return skills.map(s => resolveSkill(s, gear, owner, activeEffects));
}

/** 技能目前的星盤等級（I～III）；基礎魔法回 null */
export function skillStarLevel(skill: Pick<Skill, 'id' | 'type'>, owner: StarOwner): number | null {
  if (!isClassMagic(skill.id)) return null;
  return starSkillLevel(starTotalsOf(owner.starChart, owner.className).totals, skill.id);
}

const ROMAN = ['I', 'II', 'III'];

/** 技能等級的羅馬數字（`56-star-chart.md` § 56.5）：II、III；I 與沒有等級的技能為空字串 */
export function starLevelRoman(skill: Pick<Skill, 'id' | 'type'>, owner: StarOwner): string {
  const level = skillStarLevel(skill, owner);
  return level && level > 1 ? ROMAN[level - 1] : '';
}

/** 技能名稱後的等級後綴：`(II)`，I 與沒有等級的技能為空字串 */
export function starLevelSuffix(skill: Pick<Skill, 'id' | 'type'>, owner: StarOwner): string {
  const roman = starLevelRoman(skill, owner);
  return roman ? `(${roman})` : '';
}

/** 技能分類（技能 tooltip）：職業技能、基礎魔法三類；不屬任何一類的基礎魔法為「基礎魔法」 */
export function skillCategoryLabel(skill: Pick<Skill, 'id' | 'type'>): string {
  if (isClassMagic(skill.id)) return '職業技能';
  const category = basicMagicCategoryOf(skill);
  return category ? BASIC_MAGIC_CATEGORY_LABEL[category] : '基礎魔法';
}
