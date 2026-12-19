import type { Character, ClassName } from '../models/character';
import { monsterLogName } from '../models/monsterAffix';
import type { Attributes } from '../models/attributes';
import type { MonsterInstance } from '../models/monster';
import type { EquipmentInstance, WeaponMaterial } from '../models/equipment';
import { isAccessorySlot, enhancementCountsAsDefense, isRangedWeapon, isOffhandDefenseType } from '../models/equipment';
import { getAccessoryMagicResist } from './enhancement';
import type { ActiveEffect } from '../models/effect';
import { getTotalAttributes, getEffectiveSTR, getEffectiveAGI, getEffectiveINT, getMagicResist } from '../models/character';
import { RAGE_GAIN_BONUS_STAT, RAGE_MAX, rageBuffTotal, usesRage } from '../models/rage';
import { collectAffixBonuses, getEffectiveAffixValue, getBrandElement, elementDownCategory, isPartySharedAffixDebuff, ELEMENT_DOWN_STAT, HIT_DOWN_STAT, EVASION_POINTS_PER_PERCENT, roundAffixTenth, type AffixBonuses, type BrandElement } from '../models/affix';
import { sumUniqueAffix, type UniqueAffixType } from '../models/uniqueAffix';
import { BASIC_IGNORE_DEFENSE_STAT, FIRE_ENCHANT_ANY_WEAPON_STAT, HOLY_ARMS_STAT, MAGIC_ATTACK_PCT_STAT, MANA_BARRIER_STAT, MELEE_ATTACK_STAT, NEXT_CRIT_STAT } from '../models/abilitySkill';
import { ABILITY_ADVERSITY_TAGS, maxAbilityParam } from '../models/ability';
import { random } from '../core/rng';
import { gameNow } from '../core/clock';
import { starTotalsOf } from '../models/starChart';
import { starPassiveModifiers } from '../models/skillStar';
import { getMaxHp } from './maxHpMp';

export type CombatLogType =
  | 'player_miss'
  | 'player_hit'
  | 'player_crit'
  | 'skill_hit'
  | 'skill_crit'
  | 'player_dodged'
  | 'monster_hit';

export interface CombatLog {
  type: CombatLogType;
  message: string;
}

export interface CombatResult {
  playerDamage: number;
  monsterDamage: number;
  playerHit: boolean;
  monsterHit: boolean;
  isCritical: boolean;
  playerDodged: boolean;
  logs: CombatLog[];
}

function randomInt(min: number, max: number): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

const MATERIAL_RACE_TABLE: Record<string, { races: string[]; min: number; max: number }> = {
  silver: { races: ['undead', 'demon'], min: 1, max: 4 },
  mithril: { races: ['undead'], min: 1, max: 6 },
  orichalcum: { races: ['undead'], min: 1, max: 10 },
  dragon: { races: ['dragon'], min: 1, max: 6 },
};

export function getMaterialRaceBonus(material: WeaponMaterial | undefined, monsterRace: string): number {
  if (!material) return 0;
  const entry = MATERIAL_RACE_TABLE[material];
  if (!entry) return 0;
  if (!entry.races.includes(monsterRace)) return 0;
  return randomInt(entry.min, entry.max);
}

/** 攻擊元素 → 被它克制的元素（§ 42.2）。 */
export const ELEMENT_COUNTER: Record<string, string> = {
  fire: 'wind',
  wind: 'earth',
  earth: 'ice',
  ice: 'fire',
  light: 'dark',
  dark: 'light',
};

/** 元素克制的固定額外攻擊（§ 42.2）：克制／無克制／被克制。攻擊方無屬性固定 0。 */
export const ELEMENT_COUNTER_BONUS = {
  advantage: 5,
  neutral: 3,
  disadvantage: 0,
} as const;

export function getElementCounterBonus(attackElement: string | undefined, monsterElement: string): number {
  if (!attackElement || attackElement === 'none') return 0;
  if (ELEMENT_COUNTER[attackElement] === monsterElement) return ELEMENT_COUNTER_BONUS.advantage;
  if (ELEMENT_COUNTER[monsterElement] === attackElement) return ELEMENT_COUNTER_BONUS.disadvantage;
  return ELEMENT_COUNTER_BONUS.neutral;
}

/** 火矢附魔的 +15 只給弓；火矢附魔強化（`07-affix-ability.md` § 7S.5）時任何武器都給 */
export function fireEnchantApplies(weapon: EquipmentInstance | null, activeEffects: ActiveEffect[]): boolean {
  return weapon?.type === 'bow' || getBuffFlatBonus(activeEffects, FIRE_ENCHANT_ANY_WEAPON_STAT) > 0;
}

export function getFireEnchantBonus(activeEffects: ActiveEffect[]): number {
  const now = gameNow();
  let bonus = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (effect.category !== 'fire-enchant') continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === 'fire_damage' && !mod.isPercent) bonus += mod.value;
    }
  }
  return bonus;
}

export function hasActiveFireEnchant(activeEffects: ActiveEffect[]): boolean {
  const now = gameNow();
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (effect.category === 'fire-enchant') return true;
  }
  return false;
}

/** 角色 buff 的固定值加成（非百分比），例如 命中 +3、額外攻擊 +5 */
export function getBuffFlatBonus(activeEffects: ActiveEffect[], stat: string): number {
  const now = gameNow();
  let bonus = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === stat && !mod.isPercent) bonus += mod.value;
    }
  }
  return bonus;
}

/**
 * 遠程攻擊力加成：僅在裝備遠程武器（弓）時生效。
 * 見 21-combat-formula.md § 遠程攻擊力（普攻）
 */
export function getRangedAttackBonus(
  weapon: EquipmentInstance | null,
  activeEffects: ActiveEffect[],
): number {
  if (weapon?.type !== 'bow') return 0;
  return getBuffFlatBonus(activeEffects, 'ranged_attack');
}

/** 近戰攻擊力加成：裝備非遠程武器時生效（星盤獵手直覺） */
export function getMeleeAttackBonus(weapon: EquipmentInstance | null, activeEffects: ActiveEffect[]): number {
  if (!weapon || isRangedWeapon(weapon.type)) return 0;
  return getBuffFlatBonus(activeEffects, MELEE_ATTACK_STAT);
}

/** 神聖武裝：近戰普攻附加光屬性傷害（非遠程武器；同火矢附魔，`56-star-chart.md` § 56.6） */
export function getHolyArmsBonus(weapon: EquipmentInstance | null, activeEffects: ActiveEffect[]): number {
  if (!weapon || isRangedWeapon(weapon.type)) return 0;
  return getBuffFlatBonus(activeEffects, HOLY_ARMS_STAT);
}

export function getRaceHitBonus(activeEffects: ActiveEffect[], monsterRace: string): number {
  const now = gameNow();
  let bonus = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === `hit_${monsterRace}` && !mod.isPercent) bonus += mod.value;
    }
  }
  return bonus;
}

/**
 * 怪物身上某 stat 的 debuff 百分比修正合計。
 * 全隊共用的武器詞綴 debuff（`07-affix.md` § 7.9）同 category 只取最後施放的一筆 ——
 * 隊友各自施加的同種 debuff 會同時出現在合併後的清單裡。
 */
function sumMonsterDebuff(activeEffects: ActiveEffect[], onTarget: (e: ActiveEffect) => boolean, stat: string): number {
  const now = gameNow();
  let percentMod = 0;
  const latestShared = new Map<string, ActiveEffect>();
  for (const effect of activeEffects) {
    if (effect.type !== 'debuff' || effect.target !== 'monster') continue;
    if (!onTarget(effect)) continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    if (isPartySharedAffixDebuff(effect.category)) {
      const prev = latestShared.get(effect.category!);
      if (!prev || effect.startTime >= prev.startTime) latestShared.set(effect.category!, effect);
      continue;
    }
    for (const mod of effect.modifiers) {
      if (mod.stat === stat && mod.isPercent) percentMod += mod.value;
    }
  }
  for (const effect of latestShared.values()) {
    for (const mod of effect.modifiers!) {
      if (mod.stat === stat && mod.isPercent) percentMod += mod.value;
    }
  }
  return percentMod;
}

export function getMonsterDebuffModifier(activeEffects: ActiveEffect[], targetIdx: number, stat: string): number {
  return sumMonsterDebuff(activeEffects, e => e.targetIdx === targetIdx, stat);
}

/**
 * 角色身上 debuff 的百分比修正合計（詛咒 defense / 虛弱 attack / 減速 attack_speed）
 * 設計來源：docs/design/24-buff-debuff.md § 24.4.1
 */
export function getPlayerDebuffModifier(activeEffects: ActiveEffect[], stat: string): number {
  const now = gameNow();
  let percentMod = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'debuff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === stat && mod.isPercent) percentMod += mod.value;
    }
  }
  return percentMod;
}

function applyWeaken(damage: number, activeEffects: ActiveEffect[]): number {
  const weakenPercent = getPlayerDebuffModifier(activeEffects, 'attack');
  if (weakenPercent === 0) return damage;
  return Math.max(1, Math.floor(damage * (100 + weakenPercent) / 100));
}

/**
 * 以 monsterId 查詢怪物身上的 debuff 百分比修正。
 * targetIdx 會隨怪物死亡/生成而位移，需要跨 tick 穩定對應時使用此版本。
 */
export function getMonsterDebuffModifierById(
  activeEffects: ActiveEffect[],
  monsterId: string,
  stat: string,
): number {
  return sumMonsterDebuff(activeEffects, e => e.targetMonsterId === monsterId, stat);
}

/**
 * 目標身上與這次攻擊同元素的元素下降%（`07-affix.md` § 7.9）。
 * 同元素以最後施放的一筆為準（含隊友施加的，呼叫端併入 `activeEffects`）；無屬性攻擊為 0。
 */
export function getElementDownPercent(
  activeEffects: ActiveEffect[],
  targetId: string | undefined,
  element: string | undefined,
): number {
  if (targetId === undefined || !element || element === 'none') return 0;
  const now = gameNow();
  const category = elementDownCategory(element);
  let latest: ActiveEffect | undefined;
  for (const e of activeEffects) {
    if (e.type !== 'debuff' || e.target !== 'monster' || e.category !== category || e.targetMonsterId !== targetId) continue;
    if (now - e.startTime >= e.duration) continue;
    if (!latest || e.startTime >= latest.startTime) latest = e;
  }
  return latest?.modifiers?.find(m => m.stat === ELEMENT_DOWN_STAT)?.value ?? 0;
}

/** 怪物身上的 debuff 修正：有 `targetId` 一律以 id 查（`24-buff-debuff.md`），未給時退回位置索引 */
function monsterDebuff(activeEffects: ActiveEffect[], targetIdx: number, targetId: string | undefined, stat: string): number {
  return targetId !== undefined
    ? getMonsterDebuffModifierById(activeEffects, targetId, stat)
    : getMonsterDebuffModifier(activeEffects, targetIdx, stat);
}

/** 無視防禦：直接扣減目標的減傷率 */
function applyIgnoreDefense(reduction: number, ignorePercent: number): number {
  if (ignorePercent <= 0) return reduction;
  return Math.max(0, Math.floor(reduction * (100 - Math.min(ignorePercent, 100)) / 100));
}

/** 強化可提升魔法攻擊的武器類型（§ 6.9：每 +2 強化 → 魔攻 +1） */
/**
 * 強化會提供魔法攻擊的**武器**類型（`06-equipment.md` § 6.9）。
 *
 * **`magicBook` 不在此列。** 魔導書是防具（§ 6.5：詞綴走防具池、用防具強化卷軸、
 * 走 § 6.10 的防具成功率），強化只給防禦。把它加回來會讓它成為唯一同時吃到
 * 武器強化與防具強化兩套效果的裝備 —— 兩套系統是獨立的，不可合併。
 * 魔導書的 `magicAttack` 基底照算，不受影響。
 */
const MAGIC_ATTACK_WEAPON_TYPES = new Set(['staff', 'twoHandStaff']);

/**
 * 手持武器的**唯一取用來源**：依 slot 語意取，右手優先，右手空手時才看左手。
 *
 * 不可改回用陣列位置（`equippedGear[0]`）—— 傳進戰鬥系統的陣列是
 * `Object.values(equippedGear).filter(Boolean)` 拍平的，順序是 record 的 key
 * 插入順序（＝ instance id 順序）。玩家一換掉新手武器，`rightHand` 就會排到
 * 防具後面，第 0 格變防具：武器基傷退回保底值 1，額外攻擊／攻擊成功／材質
 * 克制／火矢的 `isBow` 判定全部靜默失效。
 */
export function getEquippedWeapon(
  equippedGear: (EquipmentInstance | null)[],
): EquipmentInstance | null {
  return equippedGear.find(g => g?.slot === 'rightHand')
    ?? equippedGear.find(g => g?.slot === 'leftHand')
    ?? null;
}

/** 職業小盤雙持節點的效果 key（`56-star-chart.md` § 56.6） */
export const DUAL_WIELD_STAR_KEY = 'dualWield';

/** 戰士點了雙持節點（`06-equipment.md` § 6.4） */
export function canDualWield(char: Pick<Character, 'className' | 'starChart'>): boolean {
  return usesRage(char.className) && starTotalsOf(char.starChart, char.className).totals.has(DUAL_WIELD_STAR_KEY);
}

/** 雙持的副手武器：左手的單手武器；不能雙持時為 null */
export function getOffhandWeapon(
  equippedGear: (EquipmentInstance | null)[],
  char: Pick<Character, 'className' | 'starChart'>,
): EquipmentInstance | null {
  if (!canDualWield(char) || !equippedGear.some(g => g?.slot === 'rightHand')) return null;
  const left = equippedGear.find(g => g?.slot === 'leftHand');
  return left && left.type !== 'armor' && !left.isTwoHanded && !isOffhandDefenseType(left.type) ? left : null;
}

/** 左手是否裝備盾牌（雙手武器佔用左手，必為 false） */
export function isShieldEquipped(equippedGear: readonly (EquipmentInstance | null)[]): boolean {
  return equippedGear.some(g => g?.slot === 'leftHand' && g.type === 'shield');
}

/** 雙刃之星：每把武器的傷害 %（`56-star-chart.md` § 56.6） */
export let DUAL_STRIKE_DAMAGE_PERCENT = 40;
/** 模擬調參用（`simulateReaperFight.mts --dual-strike=N`） */
export function setDualStrikeDamagePercent(n: number): void { DUAL_STRIKE_DAMAGE_PERCENT = n; }
/** 盾鋒之星：盾牌防禦力（含強化）轉為額外攻擊力的 %、格擋率扣減（百分點） */
export const SHIELD_EDGE_DEFENSE_PERCENT = 50;
export const SHIELD_EDGE_BLOCK_PENALTY = 8;

/** 雙刃之星：雙持時左右手同時攻擊 */
export function hasDualStrike(char: Pick<Character, 'className' | 'starChart'>, equippedGear: (EquipmentInstance | null)[]): boolean {
  return hasStarRule(char, 'dualStrike') && !!getOffhandWeapon(equippedGear, char);
}

const hasShieldEdge = (char: Pick<Character, 'className' | 'starChart'>, equippedGear: readonly (EquipmentInstance | null)[]) =>
  hasStarRule(char, 'shieldEdge') && isShieldEquipped(equippedGear);

/** 盾鋒之星的額外攻擊力：持盾時盾牌防禦力（含隨機額外與強化）× X%，無條件捨去 */
export function getShieldEdgeAttack(char: Pick<Character, 'className' | 'starChart'>, equippedGear: readonly (EquipmentInstance | null)[]): number {
  if (!hasShieldEdge(char, equippedGear)) return 0;
  const shield = equippedGear.find(g => g?.slot === 'leftHand' && g.type === 'shield');
  return shield ? Math.floor(itemDefense(shield) * SHIELD_EDGE_DEFENSE_PERCENT / 100) : 0;
}

/** 物理基礎攻擊力的固定值加成：遠程攻擊力（弓）、近戰攻擊力（非遠程武器）、星盤遠程攻擊力、盾鋒之星 */
function weaponFlatBonus(
  char: Character, weapon: EquipmentInstance | null, equippedGear: (EquipmentInstance | null)[], activeEffects: ActiveEffect[],
): number {
  return getRangedAttackBonus(weapon, activeEffects) + getMeleeAttackBonus(weapon, activeEffects)
    + starStat(char, 'rangedAtk', equippedGear) + getShieldEdgeAttack(char, equippedGear);
}

/** 白字取哪一個：依怪物體型，或物理快照用的小怪大怪平均（§ 21.4a） */
export type WeaponDamageBasis = 'small' | 'large' | 'average';

/**
 * 武器基傷擲骰範圍（`21-combat-formula.md` § 21.3）：floor(W / 2) ~ W，W = 白字 + 強化。
 * 未裝備武器或無白字固定 1。
 */
export function getWeaponDamageRange(
  gear: EquipmentInstance | null,
  basis: WeaponDamageBasis,
): { min: number; max: number } {
  if (!gear) return { min: 1, max: 1 };
  const white = basis === 'average'
    ? Math.floor(((gear.smallMonsterDamage ?? 0) + (gear.largeMonsterDamage ?? 0)) / 2)
    : basis === 'small' ? gear.smallMonsterDamage : gear.largeMonsterDamage;
  if (white == null) return { min: 1, max: 1 };
  const max = white + (gear.enhancement ?? 0);
  return { min: Math.floor(max / 2), max };
}

export function rollWeaponDamage(gear: EquipmentInstance | null, basis: WeaponDamageBasis): number {
  const { min, max } = getWeaponDamageRange(gear, basis);
  return randomInt(min, max);
}

/**
 * 一次攻擊裡**單獨一下**的結果。
 *
 * 多下判定（雙刀／鋼爪打兩下、多段技能）要讓畫面一下跳一個數字，
 * 所以判定層不能只回合計 —— 合計看不出「第二下 MISS」。
 */
export interface HitBreakdown {
  damage: number;
  isCrit: boolean;
  isMiss: boolean;
  /** 隨機技能追打觸發的那一下（`07-affix-ability.md` § 7S.7） */
  combo?: boolean;
}

/** 各職業基礎迴避 %（`21-combat-formula.md` § 21.6） */
export const CLASS_BASE_DODGE: Record<ClassName, number> = { knight: 5, elf: 5, elementalist: 5, priest: 5, thief: 10, warrior: 5 };

/** 戰士雙持的攻速加成 %（`21-combat-formula.md` § 21.3） */
export let DUAL_WIELD_ATTACK_SPEED_PERCENT = 10;
/** 模擬調參用（`simulateReaperFight.mts --dual-speed=N`） */
export function setDualWieldAttackSpeedPercent(n: number): void { DUAL_WIELD_ATTACK_SPEED_PERCENT = n; }

/** 雙刀、鋼爪每次普攻打兩下的機率 %（`21-combat-formula.md` § 21.4） */
export const DUAL_STRIKE_CHANCE = 30;

/** 一次普攻打幾下：雙刀、鋼爪 30% 機率 2 下，其餘 1 下；每次呼叫各擲一次 */
export function getWeaponHitCount(weapon: EquipmentInstance | null): number {
  const dual = weapon?.type === 'dualBlade' || weapon?.type === 'claw';
  return dual && random() * 100 < DUAL_STRIKE_CHANCE ? 2 : 1;
}

/**
 * 裝備提供的魔法攻擊。
 * 基底 `magicAttack`（法杖為 0.1 單位）+ 法杖／雙手法杖的強化加成（§ 6.9 每 +2 強化 → 魔攻 +1），
 * 加總後取到小數一位（`21-combat-formula.md` § 21.4）。不受 INT 倍率與攻擊力%詞綴影響。
 */
export function getTotalMagicAttack(equippedGear: (EquipmentInstance | null)[]): number {
  let total = 0;
  for (const g of equippedGear) {
    if (!g) continue;
    total += g.magicAttack ?? 0;
    if (MAGIC_ATTACK_WEAPON_TYPES.has(g.type)) {
      total += Math.floor((g.enhancement ?? 0) / 2);
    }
  }
  return roundAffixTenth(total);
}

/**
 * 裝備防禦合計 —— 逐件三段相加（`21-combat-formula.md` § 21.5）：
 * 基礎 `defense` + 隨機額外 `defenseBonus`(0~2) + 強化等級，再加 T7 額外防禦（`07-affix-tier7.md`）。
 *
 * 後兩段與強化同一條規則：**看裝備分類，不看基礎防禦數值**，
 * 所以基礎 0 的 T4 上衣照樣吃隨機額外與強化，飾品則兩者都不計入。
 * 素質需求未滿足時三段全部照算（凍結的只有詞綴）。
 */
export function getTotalDefense(equippedGear: (EquipmentInstance | null)[]): number {
  return equippedGear.reduce((sum, g) => (g ? sum + itemDefense(g) : sum), 0) + sumUniqueAffix(equippedGear, 'extra_defense');
}

/** 單件裝備的防禦力：基礎 + 隨機額外 + 強化（後兩段看裝備分類） */
function itemDefense(g: EquipmentInstance): number {
  const counts = enhancementCountsAsDefense(g);
  return (g.defense ?? 0) + (counts ? (g.defenseBonus ?? 0) + (g.enhancement ?? 0) : 0);
}

/**
 * 可由 buff 提供的詞綴類加成。
 * 這些 stat 原本只從裝備詞綴聚合，導致同名的技能 buff 完全失效。
 */
const BUFFABLE_AFFIX_STATS = ['attack_power', 'crit_rate', 'crit_damage', 'skill_elemental', 'cooldown_reduction', 'attack_lifesteal', 'skill_lifesteal'] as const;

function getBuffPercentBonus(activeEffects: ActiveEffect[], stat: string): number {
  const now = gameNow();
  let bonus = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === stat && mod.isPercent) bonus += mod.value;
    }
  }
  return bonus;
}

/** 怒氣上限：基礎 100 ＋ 詞綴「怒氣上限」（`23-class-magic.md` § 23.9） */
export function getRageMax(equippedGear: readonly (EquipmentInstance | null)[]): number {
  return RAGE_MAX + getAffixBonusesFromGear([...equippedGear]).rage_max;
}

/** 怒氣獲得倍率：星盤怒氣獲得%（戰士的「最大 MP%／怒氣獲得%」）× buff 怒氣獲得加成（狂暴怒氣分支）；所有怒氣來源共用 */
export function getRageGainScale(
  char: Pick<Character, 'className' | 'starChart'>,
  equippedGear: readonly (EquipmentInstance | null)[],
  activeEffects: readonly ActiveEffect[] = [],
): number {
  const star = usesRage(char.className) ? starStat(char, 'mpPct', equippedGear) : 0;
  return (1 + star / 100) * (1 + rageBuffTotal(activeEffects, RAGE_GAIN_BONUS_STAT) / 100);
}

/** 裝備詞綴 + 角色 buff 的合計加成 */
export function getCombatBonuses(
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  char?: Pick<Character, 'className' | 'starChart' | 'rage'>,
): AffixBonuses {
  const bonuses = getAffixBonusesFromGear(equippedGear);
  for (const stat of BUFFABLE_AFFIX_STATS) {
    bonuses[stat] += getBuffPercentBonus(activeEffects, stat);
  }
  // 詞綴「怒氣攻擊」：怒氣超過上限一半時（`07-affix.md` § 7.6）
  if (char && usesRage(char.className) && (char.rage ?? 0) * 2 > RAGE_MAX + bonuses.rage_max) {
    bonuses.attack_power += bonuses.rage_attack;
  }
  if (char) addStarBonuses(bonuses, char, equippedGear);
  // 星盤被動化技能（元素精通）的常駐效果併入同名加成
  if (char) for (const m of starPassiveModifiers(char)) if (m.stat in bonuses) bonuses[m.stat as keyof AffixBonuses] += m.value;
  return bonuses;
}

/**
 * 星盤數值節點併入同名加成欄位（`56-star-chart.md` § 56.4、§ 56.8）：
 * 攻擊力%、遠程攻擊力%（裝備弓時）、爆擊率、防禦%、迴避值、冷卻縮減%、治癒效果%、跑速%。
 */
function addStarBonuses(bonuses: AffixBonuses, char: Pick<Character, 'className' | 'starChart'>, equippedGear: (EquipmentInstance | null)[]): void {
  if (!char.starChart?.length) return;
  const t = starTotalsWithGear(char, equippedGear);
  const bow = getEquippedWeapon(equippedGear)?.type === 'bow';
  bonuses.attack_power += (t.get('atkPct') ?? 0) + (bow ? t.get('rangedAtkPct') ?? 0 : 0) + starLowHpPowerPct(char, equippedGear);
  bonuses.crit_rate += t.get('critPct') ?? 0;
  bonuses.crit_damage += t.get('critDmgPct') ?? 0;
  bonuses.attack_lifesteal += t.get('attackLifestealPct') ?? 0;
  bonuses.skill_lifesteal += t.get('skillLifestealPct') ?? 0;
  bonuses.potion_effect += t.get('potionPct') ?? 0;
  bonuses.drop_rate += t.get('dropPct') ?? 0;
  bonuses.gold_rate += t.get('goldPct') ?? 0;
  bonuses.defense += t.get('defPct') ?? 0;
  bonuses.evasion += t.get('evasion') ?? 0;
  bonuses.cooldown_reduction += t.get('cdrPct') ?? 0;
  bonuses.heal_effect += t.get('healPct') ?? 0;
  bonuses.move_speed += t.get('moveSpeedPct') ?? 0;
}

/** 背水之星：HP 低於有效最大 HP 50% 時的攻擊力%／魔法攻擊% 加成（`56-star-chart.md` § 56.6） */
export const LOW_HP_POWER_THRESHOLD = 0.5;
export function starLowHpPowerPct(char: Pick<Character, 'className' | 'starChart'>, equippedGear: (EquipmentInstance | null)[]): number {
  const pct = starStat(char, 'lowHpPowerPct');
  if (pct === 0 || !('hp' in char) || !('baseAttributes' in char)) return 0;
  const full = char as Character;
  return full.hp < getMaxHp(full, equippedGear) * LOW_HP_POWER_THRESHOLD ? pct : 0;
}

/** 星盤命星的造成傷害倍率：獨行（未組隊／組隊）與燃魔（只算技能），彼此相乘（§ 56.6） */
export function starDamageDealtFactor(char: Pick<Character, 'className' | 'starChart'>, isSkill: boolean, inParty: boolean): number {
  const party = starStat(char, inParty ? 'partyDmgPct' : 'soloDmgPct');
  const skill = isSkill ? starStat(char, 'skillDmgPct') : 0;
  return (1 + party / 100) * (1 + skill / 100);
}

/** 星盤命星的規則旗標（血契、燃魔） */
export function hasStarFlag(char: Pick<Character, 'className' | 'starChart'>, flag: Parameters<ReturnType<typeof starTotalsOf>['flags']['has']>[0]): boolean {
  return !!char.starChart?.length && starTotalsOf(char.starChart, char.className).flags.has(flag);
}

/** 星盤單一數值（命中、魔法攻擊%、受到傷害%、迴避率%） */
export function starStat(
  char: Pick<Character, 'className' | 'starChart'>, key: string, equippedGear?: readonly (EquipmentInstance | null)[],
): number {
  if (!char.starChart?.length) return 0;
  return (equippedGear ? starTotalsWithGear(char, equippedGear) : starTotalsOf(char.starChart, char.className).totals).get(key) ?? 0;
}

/** 星盤爆擊類規則（`56-star-chart.md` § 56.6 命星）：精準一擊、必然爆擊、元素超載 */
const hasStarRule = (char: Pick<Character, 'className' | 'starChart'>, key: string) =>
  !!char.starChart?.length && starTotalsOf(char.starChart, char.className).totals.has(key);
/** 必定命中（精準一擊） */
export const starAlwaysHits = (char: Pick<Character, 'className' | 'starChart'>) => hasStarRule(char, 'alwaysHit');

/** 星盤爆擊規則：永不爆擊（精準一擊）優先於必定爆擊（必然爆擊） */
export function starCritRule(char: Pick<Character, 'className' | 'starChart'>): 'never' | 'always' | null {
  if (hasStarRule(char, 'neverCrit')) return 'never';
  return hasStarRule(char, 'alwaysCrit') ? 'always' : null;
}

/** 爆擊判定：`canCrit` 為否（魔法技能，§ 21.8）不爆擊；永不爆擊優先於必定爆擊（星盤、技能的必定爆擊） */
export function rollStarCrit(char: Pick<Character, 'className' | 'starChart'>, critRate: number, canCrit = true, guaranteed = false): boolean {
  const rule = starCritRule(char);
  if (!canCrit || rule === 'never') return false;
  if (guaranteed || rule === 'always') return true;
  return random() * 100 < critRate;
}

/** 星盤影返：迴避成功後的「下一次攻擊必定爆擊」buff 生效中 */
export const hasNextAttackCrit = (activeEffects: readonly ActiveEffect[]) => getBuffFlatBonus(activeEffects as ActiveEffect[], NEXT_CRIT_STAT) > 0;

/** 爆擊倍率：必然爆擊（爆擊傷害 −100%）、元素超載（爆擊傷害不再加成）時爆擊不加傷害，只觸發爆擊時效果 */
export function starCritMultiplier(char: Pick<Character, 'className' | 'starChart'>, critDamageBonus: number): number {
  if (hasStarRule(char, 'noCritDmg') || hasStarRule(char, 'elementalOverload:cost')) return 1;
  return 2.0 + critDamageBonus / 100;
}

/** 元素超載：爆擊後的 buff（stat 為元素傷害%，見 `starHitPct`） */
export const ELEMENTAL_OVERLOAD_CATEGORY = 'star-elemental-overload';
export const ELEMENTAL_OVERLOAD_STAT = 'star_element_damage';
export const ELEMENTAL_OVERLOAD_PERCENT = 40;
export const ELEMENTAL_OVERLOAD_MS = 8000;
export const hasElementalOverload = (char: Pick<Character, 'className' | 'starChart'>) => hasStarRule(char, 'elementalOverload');

/** 星盤「手持某類武器時」的武器名（`56-star-chart.md` § 56.6 星座；副手盾、魔導書、雙持同此） */
const STAR_WEAPON_NAMES: Partial<Record<string, string[]>> = {
  sword: ['劍'], twoHandSword: ['劍'], axe: ['斧'], twoHandAxe: ['斧'], mace: ['鈍器'], dualBlade: ['雙刀'], claw: ['鋼爪'],
  bow: ['弓'], staff: ['單手法杖'], twoHandStaff: ['雙手法杖'],
};
const STAR_OFFHAND_NAMES: Partial<Record<string, string>> = { shield: '盾', magicBook: '魔導書', armGuard: '臂甲' };
const STAR_HELD_KEY = /^weapon:([^:]+):(.+)$/;

function heldStarWeapons(char: Pick<Character, 'className' | 'starChart'>, equippedGear: readonly (EquipmentInstance | null)[]): Set<string> {
  const gear = equippedGear as (EquipmentInstance | null)[];
  const held = new Set<string>();
  const main = gear.find(g => g?.slot === 'rightHand') ?? null;
  for (const name of STAR_WEAPON_NAMES[main?.type ?? ''] ?? []) held.add(name);
  if (main?.isTwoHanded) held.add('雙手武器');
  const left = gear.find(g => g?.slot === 'leftHand');
  const offhand = STAR_OFFHAND_NAMES[left?.type ?? ''];
  if (offhand) held.add(offhand);
  if (getOffhandWeapon(gear, char)) held.add('雙持');
  return held;
}

/**
 * 星盤效果加總，併入「手持某類武器時」的效果（key `weapon:{武器}:{效果 key}`，`power`＝攻擊力%＋魔法攻擊%）：
 * 手持該類武器時加到對應的效果 key，否則不計。
 */
export function starTotalsWithGear(
  char: Pick<Character, 'className' | 'starChart'>, equippedGear: readonly (EquipmentInstance | null)[],
): ReadonlyMap<string, number> {
  const totals = starTotalsOf(char.starChart, char.className).totals;
  let held: Set<string> | null = null;
  let out: Map<string, number> | null = null;
  for (const [key, value] of totals) {
    const m = STAR_HELD_KEY.exec(key);
    if (!m) continue;
    held ??= heldStarWeapons(char, equippedGear);
    out ??= new Map(totals);
    if (!held.has(m[1])) continue;
    for (const k of m[2] === 'power' ? ['atkPct', 'matkPct'] : [m[2]]) out.set(k, (out.get(k) ?? 0) + value);
  }
  return out ?? totals;
}

/** 護盾吸收量（聖光護盾等）乘星盤護盾吸收量%（`56-star-chart.md` § 56.6 守護） */
export function applyStarShieldPct(amount: number, char: Pick<Character, 'className' | 'starChart'>, equippedGear: readonly (EquipmentInstance | null)[]): number {
  const pct = starStat(char, 'shieldPct', equippedGear);
  return pct ? Math.floor(amount * (1 + pct / 100)) : amount;
}

/** 星盤條件傷害的目標狀態（`24-buff-debuff.md` § 24.4.1 tag） */
const STAR_VS_TAGS: Record<string, string> = { 暈眩: 'stunned', 流血: 'bleeding', 中毒: 'poisoned', 凍傷: 'frostbite', 定身: 'rooted' };
const STAR_ELEMENT_NAMES: Record<string, string> = { 火: 'fire', 冰: 'ice', 風: 'wind', 地: 'earth', 光: 'light', 闇: 'dark' };
const STAR_TAG_KINDS: Record<string, StarHitContext['kind']> = { 普攻: 'normal', 技能: 'skill', 持續傷害: 'dot' };

/** 一次傷害的條件（星盤條件傷害、標籤傷害，`56-star-chart.md` § 56.4） */
export interface StarHitContext {
  /** 普攻類（含走普攻公式的技能）、技能類、持續傷害（`07-affix-ability.md` § 7S.4） */
  kind: 'normal' | 'skill' | 'dot';
  /** 這次傷害的元素；無屬性為 undefined 或 'none' */
  element?: string;
  monster?: Pick<MonsterInstance, 'isBoss' | 'isUnique' | 'element'>;
  /** 目標怪物 id：判定目標身上的 debuff tag */
  targetId?: string;
  activeEffects?: readonly ActiveEffect[];
  /** 持續傷害的 debuff category（流血 `bleeding` 另吃流血傷害%） */
  dotCategory?: string;
}

function monsterHasTag(activeEffects: readonly ActiveEffect[], targetId: string, tag: string): boolean {
  const now = gameNow();
  return activeEffects.some(e => e.target === 'monster' && e.targetMonsterId === targetId && now - e.startTime < e.duration && e.tags.includes(tag));
}

/**
 * 星盤條件型「傷害提高%」（對帶某減益的目標、對 Boss／獨特魔物、對闇屬性怪、元素傷害、【普攻】／【技能】／【持續傷害】、
 * 【普攻】帶元素、流血傷害），與攻擊力%／魔法攻擊% 同乘區相加（`56-star-chart.md` § 56.4）
 */
export function starHitPct(
  char: Pick<Character, 'className' | 'starChart'>, equippedGear: readonly (EquipmentInstance | null)[], ctx: StarHitContext,
): number {
  if (!char.starChart?.length) return 0;
  const totals = starTotalsWithGear(char, equippedGear);
  const element = ctx.element && ctx.element !== 'none' ? ctx.element : undefined;
  let pct = 0;
  for (const [key, value] of totals) {
    const [kind, arg] = key.split(':', 2) as [string, string | undefined];
    if (kind === 'vs' && arg !== undefined) {
      if (arg === 'Boss／獨特魔物' ? !!(ctx.monster?.isBoss || ctx.monster?.isUnique)
        : !!ctx.targetId && !!ctx.activeEffects && !!STAR_VS_TAGS[arg] && monsterHasTag(ctx.activeEffects, ctx.targetId, STAR_VS_TAGS[arg])) pct += value;
    } else if (kind === 'vsElement' && arg !== undefined) {
      if (ctx.monster?.element === STAR_ELEMENT_NAMES[arg]) pct += value;
    } else if (kind === 'element' && arg !== undefined) {
      if (element && element === STAR_ELEMENT_NAMES[arg]) pct += value;
    } else if (kind === 'tag' && arg !== undefined) {
      if (STAR_TAG_KINDS[arg] === ctx.kind) pct += value;
    } else if (key === 'attackElementPct') {
      if (ctx.kind === 'normal' && element) pct += value;
    } else if (key === 'bleedPct') {
      if (ctx.kind === 'dot' && ctx.dotCategory === 'bleeding') pct += value;
    }
  }
  // 元素超載：爆擊後 buff 期間，帶元素的直接傷害 +40%
  if (element && ctx.kind !== 'dot' && ctx.activeEffects) pct += getBuffPercentBonus(ctx.activeEffects as ActiveEffect[], ELEMENTAL_OVERLOAD_STAT);
  return pct;
}

/**
 * 角色初始防禦（`21-combat-formula.md` § 21.5）。
 *
 * 防禦值**直接等於減傷百分比**，所以這個負值等於全體減傷少 10 個百分點。
 * 前 10 點裝備防禦形同填坑，前期生存壓力明顯，高階裝早已頂到 75% 上限故無感。
 */
export const BASE_CHARACTER_DEFENSE = -10;

/**
 * 最終防禦值：裝備防禦 + buff 固定防禦，套用防禦%詞綴與詛咒（防禦 -20%），
 * **最後**才加上角色初始防禦，再夾底於 0。
 *
 * 初始防禦**必須放在最後**，不可併進括號被防禦%詞綴放大（`21-combat-formula.md` § 21.5）。
 * 夾底於 0：裸裝時是 0% 減傷。
 *
 * 戰鬥與角色狀態面板共用同一支。
 */
export function getEffectiveDefense(
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[],
  defensePercent: number,
): number {
  return Math.max(0, getUnclampedDefense(equippedGear, activeEffects, defensePercent));
}

/**
 * 未夾底的最終防禦值 —— **顯示專用**，戰鬥一律走 `getEffectiveDefense()`。
 *
 * 起始防禦是 -10（§ 21.5），所以新手裝一整套也還在負值區。
 * 夾底到 0 顯示的話，玩家換上前幾件防具時面板紋風不動，看起來像裝備沒作用；
 * 顯示負值才看得出「還差幾點才開始減傷」。
 * 減傷率仍以夾底後的值計算，負防禦不會讓玩家承受超過 100% 傷害。
 */
export function getUnclampedDefense(
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[],
  defensePercent: number,
): number {
  const rawDefense = getTotalDefense(equippedGear) + getBuffDefenseBonus(activeEffects);
  const curseDefPercent = getPlayerDebuffModifier(activeEffects, 'defense');
  const geared = Math.floor(rawDefense * (1 + defensePercent / 100) * (100 + curseDefPercent) / 100);
  return geared + BASE_CHARACTER_DEFENSE;
}

/** T7 獨有詞綴中併入同名加成欄位的常駐數值（`07-affix-tier7.md` § 7T.2：與一般詞綴加算） */
const UNIQUE_AFFIX_BONUS_STATS: [keyof AffixBonuses, UniqueAffixType][] = [
  ['crit_rate', 'crit_rate'],
  ['crit_damage', 'crit_damage'],
  ['attack_speed', 'attack_speed'],
  ['drop_rate', 'drop_rate'],
  ['magic_resist', 'magic_resist'],
  ['evasion', 'evasion'],
];

/** 這種獨有詞綴是否已併入同名加成欄位（裝備欄詞綴加總據此決定另列與否） */
export function isUniqueAffixMergedIntoBonuses(type: UniqueAffixType): boolean {
  return UNIQUE_AFFIX_BONUS_STATS.some(([, unique]) => unique === type);
}

/**
 * 一般詞綴與 T7 獨有詞綴的合計，另併入裝備本體的補血效果%（鈍器 `healEffect`）。
 * 傳入的裝備須已過 `getEffectiveGear()`（凍結與同類去重）
 */
export function getAffixBonusesFromGear(equippedGear: (EquipmentInstance | null)[]): AffixBonuses {
  const validGear = equippedGear.filter((g): g is EquipmentInstance => g != null);
  const bonuses = collectAffixBonuses(validGear);
  for (const [stat, unique] of UNIQUE_AFFIX_BONUS_STATS) {
    bonuses[stat] += sumUniqueAffix(validGear, unique);
  }
  for (const g of validGear) bonuses.heal_effect += g.healEffect ?? 0;
  return bonuses;
}

/** § 21.9 格擋率上限 */
export const BLOCK_RATE_CAP = 50;

/** 格擋率：副手基礎 + 格擋率詞綴 + buff（T7 不朽壁壘），上限 50%。戰鬥與狀態面板共用 */
export function getPlayerBlockRate(
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  /** 星盤格擋率（持盾時，`56-star-chart.md` § 56.6 盾衛） */
  char?: Pick<Character, 'className' | 'starChart'>,
): number {
  let blockRate = getBuffFlatBonus(activeEffects, 'block_rate') + (char && isShieldEquipped(equippedGear) ? starStat(char, 'blockPct', equippedGear) : 0);
  for (const item of equippedGear) {
    if (!item) continue;
    if (item.blockRate) blockRate += item.blockRate;
    if (item.affixes) {
      for (const affix of item.affixes) {
        if (affix.type === 'block_rate') {
          blockRate += getEffectiveAffixValue(affix, item.quality);
        }
      }
    }
  }
  if (char && hasShieldEdge(char, equippedGear)) blockRate -= SHIELD_EDGE_BLOCK_PENALTY;
  return Math.max(0, Math.min(BLOCK_RATE_CAP, roundAffixTenth(blockRate)));
}

/** § 21.6 迴避率上限 */
export const DODGE_RATE_CAP = 35;

/**
 * 未封頂迴避率（§ 21.6）：基礎 + AGI + 防禦溢出 + 迴避值 ÷ 100（一般與 T7）+ 迴避 buff，保留小數。
 * 命中下降不在此列 —— 它只對施加對象生效，且加在上限之後（`calculateMonsterAttack()`）。
 */
export function getUncappedPlayerDodgeRate(
  char: Character,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
): number {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);
  const baseDodge = CLASS_BASE_DODGE[char.className];
  const agiDodge = Math.floor(getEffectiveAGI(attrs.AGI) / 3);
  const finalDefense = getEffectiveDefense(equippedGear, activeEffects, bonuses.defense);
  const defOverflowDodge = finalDefense > DAMAGE_REDUCTION_CAP ? Math.floor((finalDefense - DAMAGE_REDUCTION_CAP) / 5) : 0;
  const buffDodge = getBuffPercentBonus(activeEffects, 'evasion') + getBuffFlatBonus(activeEffects, 'evasion');
  const rate = baseDodge + agiDodge + defOverflowDodge + bonuses.evasion / EVASION_POINTS_PER_PERCENT + buffDodge;
  // 堅忍之星「迴避率 −25%」乘在合計上（`56-star-chart.md` § 56.6）
  return rate * (1 + starStat(char, 'evasionRatePct') / 100);
}

/** 迴避率（§ 21.6），上限 35%。戰鬥與狀態面板共用 */
export function getPlayerDodgeRate(
  char: Character,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
): number {
  return Math.min(DODGE_RATE_CAP, getUncappedPlayerDodgeRate(char, equippedGear, activeEffects));
}

/** buff 提供的魔法抗性（T7 受擊魔抗，`07-affix-tier7.md`） */
export function getBuffMagicResist(activeEffects: ActiveEffect[]): number {
  return getBuffFlatBonus(activeEffects, 'magic_resist');
}

/** § 21.5：防禦減傷（含魔法）的總上限 */
export const DAMAGE_REDUCTION_CAP = 75;
/** § 21.16：裝備防禦對魔法傷害每 10 點給 1%（照比例不取整） */
export const MAGIC_DEFENSE_PER_PERCENT = 10;
/** § 21.16：魔法減傷計入的防禦上限，與物理的 `DAMAGE_REDUCTION_CAP` 分開 */
export const MAGIC_DEFENSE_CAP = 100;
/** § 21.16：裝備防禦對魔法的減傷貢獻上限（100 / 10 = 10%） */
export const MAGIC_DEFENSE_CONTRIBUTION_CAP = MAGIC_DEFENSE_CAP / MAGIC_DEFENSE_PER_PERCENT;

/** 裝備防禦對魔法傷害的減傷貢獻（§ 21.16）：`min(最終防禦, 100) / 10`；用除法避免 `× 0.1` 的浮點誤差 */
export function getMagicDefenseContribution(finalDefense: number): number {
  return Math.min(finalDefense, MAGIC_DEFENSE_CAP) / MAGIC_DEFENSE_PER_PERCENT;
}

/**
 * 裝備提供的魔法抗性（%）：詞綴（受品質放大）+ 飾品強化（每 +1 給 2%）。
 * 見 `21-combat-formula.md` § 21.16。
 */
export function getGearMagicResist(equippedGear: (EquipmentInstance | null)[]): number {
  const affixResist = getAffixBonusesFromGear(equippedGear).magic_resist;
  let enhanceResist = 0;
  for (const g of equippedGear) {
    if (!g || !isAccessorySlot(g.slot)) continue;
    enhanceResist += getAccessoryMagicResist(g.enhancement ?? 0);
  }
  return affixResist + enhanceResist;
}

/** 角色的魔法抗性總值：SPI + 裝備（詞綴與飾品強化） */
export function getTotalMagicResist(
  char: Character,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
): number {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  return getMagicResist(attrs.SPI) + getGearMagicResist(equippedGear) + getBuffMagicResist(activeEffects);
}

export const BASE_ATTACK_INTERVAL_MS = 1200;
export const MIN_ATTACK_INTERVAL_MS = 300;

/** § 21.8 基礎爆擊率與爆擊率上限 */
export const BASE_CRIT_RATE = 5;
export const CRIT_RATE_CAP = 75;

/**
 * 攻速百分比合計：裝備詞綴 + 加速 buff + 減速 debuff。
 * 戰鬥與角色狀態面板共用。
 */
export function getTotalAttackSpeedPercent(
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  char?: Pick<Character, 'className' | 'starChart'>,
): number {
  return getAffixBonusesFromGear(equippedGear).attack_speed
    + getBuffPercentBonus(activeEffects, 'attack_speed')
    + getPlayerDebuffModifier(activeEffects, 'attack_speed')
    + (char ? starStat(char, 'attackSpeedPct', equippedGear) : 0)
    + (char && getOffhandWeapon(equippedGear, char) && !hasStarRule(char, 'dualStrike') ? DUAL_WIELD_ATTACK_SPEED_PERCENT : 0);
}

export function getPlayerAttackInterval(
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  char?: Pick<Character, 'className' | 'starChart'>,
): number {
  const attackSpeedPercent = getTotalAttackSpeedPercent(equippedGear, activeEffects, char);
  const interval = Math.floor(BASE_ATTACK_INTERVAL_MS / Math.max(0.1, 1 + attackSpeedPercent / 100));
  return Math.max(MIN_ATTACK_INTERVAL_MS, interval);
}

/**
 * § 20.6：INT 每 2 點提供的技能威力%。
 *
 * 9.5 ＝ 每 2 點 +9.5%，即 `INT加成 = floor(技能攻擊力 × (有效INT / 2 × 0.095))`（§ 21.4）。
 * 這個值與 `MAGIC_ATTACK_PERCENT_PER_POINT` 共同決定基礎魔攻的組成 ——
 * 滿裝法系（有效INT 42、裝備魔攻 39）為 智力 50%／技能攻擊力 25%／裝備魔攻 25%。
 * 技能攻擊力表已依此係數縮放（§ 22.4），**改係數就要重新縮表**。
 */
export const INT_SKILL_DAMAGE_PERCENT_PER_2 = 9.5;

/**
 * § 21.4：裝備魔攻每 1 點換算的技能威力%。
 *
 * 2.5 ＝ 滿裝魔攻 39 點（T7 法杖 35 ＋ 強化 4）給 +97.5%，讓裝備魔攻與技能攻擊力本體在基礎魔攻裡各佔約 25%。
 * 它是**乘在技能攻擊力上的乘區**，不是加項 —— 同一件魔攻裝備在高階魔法上給的絕對值更大。
 *
 * 與 `INT_SKILL_DAMAGE_PERCENT_PER_2`、法杖魔攻錨點（`weaponSeedSpec.ts`）是一組的：任一改動都會讓 50:25:25 跑掉，
 * 也都需要重跑 `scripts/simulateReaperFight.mts` 驗證。
 */
export const MAGIC_ATTACK_PERCENT_PER_POINT = 2.5;

/**
 * § 21.4 的「技能側」：`floor(技能攻擊力 × (1 + 裝備魔攻%)) + INT加成`。
 *
 * 傷害與治癒共用同一段 —— 傷害在這之上再加元素克制（`getBaseMagicAttack()`），
 * 治癒則換上治癒效果%乘區（`calculateHealAmount()`）。
 * **兩邊不可各自展開這段算式**：任何一次係數調整都必須同時反映在傷害與治癒上。
 */
export function getSkillSideValue(
  char: Character,
  skillPower: number,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[],
  /** 星盤魔法攻擊%，與裝備魔攻同格相加；只給傷害，治癒與護盾不吃（`56-star-chart.md` § 56.8） */
  starMagicPercent: number = 0,
): number {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  const effINT = getEffectiveINT(attrs.INT);
  const intBonus = Math.floor(skillPower * (effINT / 2 * INT_SKILL_DAMAGE_PERCENT_PER_2) / 100);
  // 魔攻以 0.1 為單位（§ 21.4）：換成整數十分位計算，避免小數誤差讓 floor 少 1
  const magicTenths = Math.round((getTotalMagicAttack(equippedGear) + getBuffFlatBonus(activeEffects, 'magic_attack')) * 10);
  return Math.floor(skillPower * (1000 + magicTenths * MAGIC_ATTACK_PERCENT_PER_POINT + starMagicPercent * 10) / 1000) + intBonus;
}

/**
 * 治癒量（`21-combat-formula.md` § 21.4c）。
 *
 * 與傷害走**同一條技能側公式**，兩點差異：
 * - 沒有元素克制
 * - 最後的乘區是「治癒效果%」而非「技能元素傷害%」
 *
 * **唯一實作**：常駐腳本、戰鬥腳本、快捷格手動施放全部走這一支。
 * 回傳的是「打算回多少」，呼叫端自行夾在有效最大 HP 之內。
 */
export function calculateHealAmount(
  char: Character,
  skillPower: number,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
): number {
  const base = getSkillSideValue(char, skillPower, equippedGear, activeEffects);
  const healEffect = getAffixBonusesFromGear(equippedGear).heal_effect + starStat(char, 'healPct');
  return Math.floor(base * (1 + healEffect / 100));
}

/** § 20.6：INT 每 2 點提供的冷卻縮減% */
export const INT_COOLDOWN_PERCENT_PER_2 = 1;
/** § 21.4：冷卻縮減總上限 */
export const COOLDOWN_REDUCTION_CAP = 50;

/** INT 提供的冷卻縮減%（未套上限）：`有效INT / 2 × 1%` */
export function getIntCooldownReduction(
  char: Character,
  activeEffects: ActiveEffect[] = [],
  equippedGear: (EquipmentInstance | null)[] = [],
): number {
  const effINT = getEffectiveINT(getTotalAttributes(char, activeEffects, equippedGear).INT);
  return (effINT / 2) * INT_COOLDOWN_PERCENT_PER_2;
}

/**
 * 技能冷卻縮減總量：「減少冷卻時間」詞綴 + 冷卻縮減 buff + 星盤 + INT，加總後受 50% 上限。
 */
export function getSkillCooldownReduction(
  char: Character,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
): number {
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);
  const total = bonuses.cooldown_reduction + getIntCooldownReduction(char, activeEffects, equippedGear);
  return Math.min(total, COOLDOWN_REDUCTION_CAP);
}

/**
 * 武器的元素（`07-affix.md` § 7.4）。
 * **唯一來源是武器自己的「元素刻印」詞綴** —— 沒有刻印的武器就是無屬性，
 * 不吃元素刻印的乘區、也不吃 § 21.15 的克制加成。
 */
export function getWeaponElement(weapon: EquipmentInstance | null): BrandElement | undefined {
  return getBrandElement(weapon?.affixes);
}

/** 【普攻】的攻擊元素（`42-element-system.md`「元素的判定來源」）：武器刻印 → 神聖武裝（近戰） → 火矢附魔 → 無 */
export function getBasicAttackElement(weapon: EquipmentInstance | null, activeEffects: ActiveEffect[]): BrandElement | undefined {
  return getWeaponElement(weapon) ?? (getHolyArmsBonus(weapon, activeEffects) > 0 ? 'light' : undefined) ?? (hasActiveFireEnchant(activeEffects) ? 'fire' : undefined);
}

/**
 * 普攻基礎攻擊力裡的屬性加成（`21-combat-formula.md` § 21.3）。
 *
 * | 武器 | 屬性 |
 * |---|---|
 * | 近戰（劍／斧／錘／杖／雙刀／鋼爪） | 有效力量 / 2 |
 * | 遠程（弓） | 有效敏捷 / 2 |
 *
 * 換算率相同，但有效敏捷走每 3 點門檻、有效力量走每 2 點（`20-attributes.md` § 20.2），
 * 所以遠程的每點邊際比近戰鈍。盜賊的雙刀與鋼爪是近戰，維持吃力量。
 */
export function getWeaponAttributeBonus(
  weapon: EquipmentInstance | null,
  attrs: Attributes,
): number {
  const effective = isRangedWeapon(weapon?.type)
    ? getEffectiveAGI(attrs.AGI)
    : getEffectiveSTR(attrs.STR);
  return Math.floor(effective / 2);
}

export function getWeaponAttackSuccess(weapon: EquipmentInstance | null): number {
  if (!weapon) return 0;
  const baseSuccess = weapon.attackSuccess ?? 0;
  const enhanceBonus = Math.floor((weapon.enhancement ?? 0) / 2);
  return baseSuccess + enhanceBonus;
}


export function calculateBasePhysicalDamage(
  char: Character,
  weapon: EquipmentInstance | null,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  /** 火矢附魔 +15 只作用於普攻（`23-class-magic.md` § 23.4）；A 組技能傳 false */
  includeFireEnchant = true,
  /** 星盤條件傷害%（`starHitPct`），與攻擊力% 同乘區相加 */
  starHitPercent = 0,
): number {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);

  const weaponDmg = rollWeaponDamage(weapon, 'average');
  const strBonus = getWeaponAttributeBonus(weapon, attrs);
  const rawFireEnchantDmg = getFireEnchantBonus(activeEffects);
  const fireEnchantDmg = includeFireEnchant && fireEnchantApplies(weapon, activeEffects) ? rawFireEnchantDmg : 0;

  let damage = weaponDmg + strBonus + (weapon?.extraAttack ?? 0) + weaponFlatBonus(char, weapon, equippedGear, activeEffects) + fireEnchantDmg;
  damage = Math.floor(damage * (1 + (bonuses.attack_power + starHitPercent) / 100));
  // 虛弱作用於最終傷害（§ 21.3）——此函式不含防禦減傷，最末端即為最終值
  damage = applyWeaken(damage, activeEffects);

  return Math.max(1, damage);
}

/** 技能 tooltip 的物理段數值（武器取平均、不含爆擊與防禦）：A 組 § 21.4a 不含火矢附魔，普攻公式的多段技能含 */
export function previewSkillPhysicalDamage(
  char: Character,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[],
  physicalScale: number,
  normalAttackFormula: boolean,
): number {
  return Math.floor(calculateBasePhysicalDamage(char, getEquippedWeapon(equippedGear), equippedGear, activeEffects, normalAttackFormula) * physicalScale);
}

export function calculatePlayerAttack(
  char: Character,
  weapon: EquipmentInstance | null,
  monster: MonsterInstance,
  equippedGear: (EquipmentInstance | null)[] = [],
  activeEffects: ActiveEffect[] = [],
  targetIdx: number = 0,
  /** 目標怪物 id；有給時以 id 查怪物 debuff */
  targetId?: string,
): { damage: number; hit: boolean; isCritical: boolean; hits: HitBreakdown[]; log: CombatLog } {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  const effAGI = getEffectiveAGI(attrs.AGI);
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);

  // Hit check (with weapon attackSuccess and race hit bonus from buffs)
  const baseHit = 80;
  const agiBonus = Math.floor(effAGI / 3);
  const levelDiff = char.level - monster.level;
  const monsterDodge = 5;
  const raceHitBonus = getRaceHitBonus(activeEffects, monster.race);
  const buffHitBonus = getBuffFlatBonus(activeEffects, 'hit');
  const hitRateOf = (w: EquipmentInstance | null) =>
    Math.min(95, Math.max(5, baseHit + agiBonus + getWeaponAttackSuccess(w) + levelDiff + raceHitBonus + buffHitBonus + starStat(char, 'hit', equippedGear) - monsterDodge));

  // `21-combat-formula.md` § 21.4：每下獨立判定命中與爆擊
  const hitCount = getWeaponHitCount(weapon);
  const rawFireEnchantDmg = getFireEnchantBonus(activeEffects);
  const fireEnchantDmg = fireEnchantApplies(weapon, activeEffects) ? rawFireEnchantDmg : 0;
  const attackElement = getBasicAttackElement(weapon, activeEffects);
  const hasElement = !!attackElement;
  const elementDown = getElementDownPercent(activeEffects, targetId, attackElement);
  const starPct = starHitPct(char, equippedGear, { kind: 'normal', element: attackElement, monster, targetId, activeEffects });
  const critRate = Math.min(CRIT_RATE_CAP, BASE_CRIT_RATE + bonuses.crit_rate);
  const defDebuffPercent = monsterDebuff(activeEffects, targetIdx, targetId, 'defense');
  const effectiveMonsterDef = Math.max(0, Math.floor(monster.defense * (100 + defDebuffPercent) / 100));
  // 普攻無視防禦 buff（星盤破甲射擊）
  const monsterReduction = applyIgnoreDefense(Math.min(effectiveMonsterDef, 75), getBuffFlatBonus(activeEffects, BASIC_IGNORE_DEFENSE_STAT));

  let total = 0;
  let anyHit = false;
  let anyCrit = false;
  /**
   * 逐下明細 —— 演出層要一下跳一個數字（`48-vfx.md` § 48.7.3）。
   * 只回合計的話，畫面沒有辦法把「第二下 MISS」這件事表現出來。
   */
  const hits: HitBreakdown[] = [];

  for (let i = 0; i < hitCount; i++) {
    const w = weapon;
    if (!starAlwaysHits(char) && !(random() * 100 < hitRateOf(w))) {
      hits.push({ damage: 0, isCrit: false, isMiss: true });
      continue;
    }
    anyHit = true;
    let hitCrit = false;

    // Base damage (including race/element counter bonuses)
    let damage = rollWeaponDamage(w, monster.size) + getWeaponAttributeBonus(w, attrs) + (w?.extraAttack ?? 0)
      + getBuffFlatBonus(activeEffects, 'extra_attack') + weaponFlatBonus(char, w, equippedGear, activeEffects)
      + fireEnchantDmg + getHolyArmsBonus(w, activeEffects) + getMaterialRaceBonus(w?.material, monster.race)
      + getElementCounterBonus(attackElement, monster.element);

    // 攻擊力% 乘區（含星盤條件傷害%）
    damage = Math.floor(damage * (1 + (bonuses.attack_power + starPct) / 100));

    // 普攻元素乘區：元素刻印% ＋ 目標身上同元素的元素下降%（§ 21.3）
    if (hasElement) {
      damage = Math.floor(damage * (1 + (bonuses.element_brand + elementDown) / 100));
    }

    // Critical check
    if (rollStarCrit(char, critRate, true, hasNextAttackCrit(activeEffects))) {
      anyCrit = true;
      hitCrit = true;
      damage = Math.floor(damage * starCritMultiplier(char, bonuses.crit_damage));
    }

    // Monster defense reduction (last, with debuff)
    damage = Math.max(1, Math.floor(damage * (100 - monsterReduction) / 100));

    // 虛弱 debuff（攻擊力 -20%）作用於最終傷害（§ 21.3）
    const final = applyWeaken(damage, activeEffects);
    total += final;
    hits.push({ damage: final, isCrit: hitCrit, isMiss: false });
  }

  if (!anyHit) {
    return {
      damage: 0, hit: false, isCritical: false, hits,
      log: { type: 'player_miss', message: '攻擊未命中' },
    };
  }

  const prefix = hitCount > 1 ? '雙擊！' : '';
  const log: CombatLog = anyCrit
    ? { type: 'player_crit', message: `${prefix}暴擊！對 ${monsterLogName(monster)} 造成 ${total} 點傷害` }
    : { type: 'player_hit', message: `${prefix}對 ${monsterLogName(monster)} 造成 ${total} 點傷害` };

  return { damage: total, hit: true, isCritical: anyCrit, hits, log };
}

export function calculatePhysicalSkillHit(
  char: Character,
  weapon: EquipmentInstance | null,
  monster: MonsterInstance,
  equippedGear: (EquipmentInstance | null)[],
  hasFireEnchant: boolean,
  skillName: string,
  activeEffects: ActiveEffect[] = [],
  targetIdx: number = 0,
  ignoreDefensePercent: number = 0,
  targetId?: string,
  physicalScale: number = 1,
  /** 改用的攻擊元素（星盤審判之錘）；省略為武器元素或火矢附魔 */
  elementOverride?: string,
): { damage: number; hit: boolean; isCritical: boolean; log: CombatLog } {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  const effAGI = getEffectiveAGI(attrs.AGI);
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);

  // Hit check (each hit independently, with weapon attackSuccess and race hit bonus)
  const baseHit = 80;
  const agiBonus = Math.floor(effAGI / 3);
  const levelDiff = char.level - monster.level;
  const monsterDodge = 5;
  const weaponHitBonus = getWeaponAttackSuccess(weapon);
  const raceHitBonus = getRaceHitBonus(activeEffects, monster.race);
  const buffHitBonus = getBuffFlatBonus(activeEffects, 'hit');
  const hitRate = Math.min(95, Math.max(5, baseHit + agiBonus + weaponHitBonus + levelDiff + raceHitBonus + buffHitBonus + starStat(char, 'hit', equippedGear) - monsterDodge));

  const hit = starAlwaysHits(char) || random() * 100 < hitRate;
  if (!hit) {
    return {
      damage: 0,
      hit: false,
      isCritical: false,
      log: { type: 'player_miss', message: `${skillName} 未命中` },
    };
  }

  // Base damage (physical formula, including race/element counter bonuses + fire enchant)
  const weaponDmg = rollWeaponDamage(weapon, monster.size);
  const strBonus = getWeaponAttributeBonus(weapon, attrs);
  const fireEnchantDmg = hasFireEnchant ? getFireEnchantBonus(activeEffects) : 0;
  const brandElement = elementOverride ?? getWeaponElement(weapon);
  const attackElement = brandElement ?? (hasFireEnchant ? 'fire' : undefined);
  let damage = weaponDmg + strBonus + (weapon?.extraAttack ?? 0) + getBuffFlatBonus(activeEffects, 'extra_attack') + weaponFlatBonus(char, weapon, equippedGear, activeEffects) + fireEnchantDmg + getMaterialRaceBonus(weapon?.material, monster.race) + getElementCounterBonus(attackElement, monster.element);

  // 攻擊力% 乘區（含星盤條件傷害%；走普攻公式的技能為普攻類，`07-affix-ability.md` § 7S.4）
  const starPct = starHitPct(char, equippedGear, { kind: 'normal', element: attackElement, monster, targetId, activeEffects });
  damage = Math.floor(damage * (1 + (bonuses.attack_power + starPct) / 100));

  // 普攻元素乘區：元素刻印% ＋ 目標身上同元素的元素下降%（§ 21.3）
  const hasElement = !!brandElement || hasFireEnchant;
  if (hasElement) {
    const elementDown = getElementDownPercent(activeEffects, targetId, attackElement);
    damage = Math.floor(damage * (1 + (bonuses.element_brand + elementDown) / 100));
  }

  // 星盤技能等級的物理段倍率（`56-star-chart.md` § 56.5）
  damage = Math.floor(damage * physicalScale);

  // Critical check
  const critRate = Math.min(CRIT_RATE_CAP, BASE_CRIT_RATE + bonuses.crit_rate);
  const isCritical = rollStarCrit(char, critRate, true, hasNextAttackCrit(activeEffects));
  if (isCritical) {
    damage = Math.floor(damage * starCritMultiplier(char, bonuses.crit_damage));
  }

  // Monster defense reduction (last, with debuff)
  const defDebuffPercent = monsterDebuff(activeEffects, targetIdx, targetId, 'defense');
  const effectiveMonsterDef2 = Math.max(0, Math.floor(monster.defense * (100 + defDebuffPercent) / 100));
  const monsterReduction = applyIgnoreDefense(Math.min(effectiveMonsterDef2, 75), ignoreDefensePercent + getBuffFlatBonus(activeEffects, BASIC_IGNORE_DEFENSE_STAT));
  damage = Math.max(1, Math.floor(damage * (100 - monsterReduction) / 100));

  // 虛弱 debuff（攻擊力 -20%）作用於最終傷害（§ 21.3）
  damage = applyWeaken(damage, activeEffects);

  const log: CombatLog = isCritical
    ? { type: 'skill_crit', message: `${skillName} 暴擊！對 ${monsterLogName(monster)} 造成 ${damage} 點傷害` }
    : { type: 'skill_hit', message: `${skillName} 對 ${monsterLogName(monster)} 造成 ${damage} 點傷害` };

  return { damage, hit: true, isCritical, log };
}

/**
 * 基礎魔攻（`21-combat-formula.md` § 21.4）：
 * `floor(技能攻擊力 × (1 + 裝備魔攻/100)) + INT加成 + 元素克制`。
 *
 * **裝備魔攻是乘區不是加項** —— 它乘在技能攻擊力上，因此高階魔法才吃得到魔攻的價值。
 *
 * § 21.4 的魔法技能與 § 21.4a 的物理快照技能共用這一段，
 * 兩者的技能側必須完全一致 —— 不可各算各的。
 */
export function getBaseMagicAttack(
  char: Character,
  skillPower: number,
  skillElement: string,
  monster: MonsterInstance,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[],
  /** 星盤條件傷害%（`starHitPct`），與魔法攻擊% 同格相加 */
  starHitPercent = 0,
): number {
  return getSkillSideValue(char, skillPower, equippedGear, activeEffects,
    starStat(char, 'matkPct', equippedGear) + starLowHpPowerPct(char, equippedGear) + starHitPercent + getBuffPercentBonus(activeEffects, MAGIC_ATTACK_PCT_STAT))
    + getElementCounterBonus(skillElement, monster.element);
}

/** 技能元素乘區（§ 21.4）：【技能元素】（`05-skill.md` § 5.5）乘 技能元素傷害% ＋ 目標身上同元素的元素下降%；無屬性不吃 */
export function applySkillElementZone(
  damage: number,
  element: string | undefined,
  skillElementalPercent: number,
  activeEffects: ActiveEffect[],
  targetId?: string,
): number {
  if (!element || element === 'none') return damage;
  const elementDown = getElementDownPercent(activeEffects, targetId, element);
  return Math.floor(damage * (1 + (skillElementalPercent + elementDown) / 100));
}

/**
 * 物理快照技能（`21-combat-formula.md` § 21.4a）：盾擊／裂傷斬／挑釁怒吼。
 *
 * `傷害 = 基礎魔攻 + 當下基礎物理傷害` → 爆擊 → 怪物防禦減傷。
 *
 * 技能側與 § 21.4 完全相同（含 INT 加成與裝備魔攻）；
 * 物理側取 `calculateBasePhysicalDamage()`（與流血／毒 DoT 的快照同一顆），
 * 因此含 STR 加成、強化、額外攻擊、攻擊力%與虛弱，**不含元素刻印%與材質種族克制**。
 * 與普攻不同的是**必定命中**，不做命中判定。
 */
export function calculatePhysicalSnapshotSkill(
  char: Character,
  skillPower: number,
  skillElement: string,
  weapon: EquipmentInstance | null,
  monster: MonsterInstance,
  equippedGear: (EquipmentInstance | null)[] = [],
  skillName: string = '技能',
  activeEffects: ActiveEffect[] = [],
  targetIdx: number = 0,
  ignoreDefensePercent: number = 0,
  targetId?: string,
  physicalScale: number = 1,
  guaranteedCrit: boolean = false,
): { damage: number; isCritical: boolean; log: CombatLog } {
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);
  const starPct = starHitPct(char, equippedGear, { kind: 'skill', element: skillElement, monster, targetId, activeEffects });

  // 物理段乘星盤技能等級倍率；技能攻擊力的倍率已在 `applyStarLevel()` 套用（`56-star-chart.md` § 56.5）
  let damage = getBaseMagicAttack(char, skillPower, skillElement, monster, equippedGear, activeEffects, starPct)
    + Math.floor(calculateBasePhysicalDamage(char, weapon, equippedGear, activeEffects, false, starPct) * physicalScale);

  const critRate = Math.min(CRIT_RATE_CAP, BASE_CRIT_RATE + bonuses.crit_rate);
  const isCritical = rollStarCrit(char, critRate, true, guaranteedCrit || hasNextAttackCrit(activeEffects));
  if (isCritical) {
    damage = Math.floor(damage * starCritMultiplier(char, bonuses.crit_damage));
  }

  const defDebuffPercent = monsterDebuff(activeEffects, targetIdx, targetId, 'defense');
  const effectiveMonsterDef = Math.max(0, Math.floor(monster.defense * (100 + defDebuffPercent) / 100));
  const monsterReduction = applyIgnoreDefense(Math.min(effectiveMonsterDef, 75), ignoreDefensePercent);
  damage = Math.max(1, Math.floor(damage * (100 - monsterReduction) / 100));

  const log: CombatLog = isCritical
    ? { type: 'skill_crit', message: `${skillName} 暴擊！對 ${monsterLogName(monster)} 造成 ${damage} 點傷害` }
    : { type: 'skill_hit', message: `${skillName} 對 ${monsterLogName(monster)} 造成 ${damage} 點傷害` };

  return { damage, isCritical, log };
}

export function calculateSkillAttack(
  char: Character,
  skillPower: number,
  skillElement: string,
  monster: MonsterInstance,
  equippedGear: (EquipmentInstance | null)[] = [],
  skillName: string = '技能',
  activeEffects: ActiveEffect[] = [],
  targetIdx: number = 0,
  ignoreDefensePercent: number = 0,
  targetId?: string,
  /** § 21.8：只有物理系技能（`Skill.physicalDamage`）判定爆擊 */
  canCrit: boolean = false,
): { damage: number; isCritical: boolean; log: CombatLog } {
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);

  // § 21.4：基礎魔攻 = 技能攻擊力 + INT加成 + 裝備魔攻 + 元素克制
  const starPct = starHitPct(char, equippedGear, { kind: 'skill', element: skillElement, monster, targetId, activeEffects });
  let damage = getBaseMagicAttack(char, skillPower, skillElement, monster, equippedGear, activeEffects, starPct);

  damage = applySkillElementZone(damage, skillElement, bonuses.skill_elemental, activeEffects, targetId);

  const isCritical = rollStarCrit(char, Math.min(CRIT_RATE_CAP, BASE_CRIT_RATE + bonuses.crit_rate), canCrit, hasNextAttackCrit(activeEffects));
  if (isCritical) {
    damage = Math.floor(damage * starCritMultiplier(char, bonuses.crit_damage));
  }

  // Monster defense reduction (last, with debuff)
  const defDebuffPercent = monsterDebuff(activeEffects, targetIdx, targetId, 'defense');
  const effectiveMonsterDef3 = Math.max(0, Math.floor(monster.defense * (100 + defDebuffPercent) / 100));
  const monsterReduction = applyIgnoreDefense(Math.min(effectiveMonsterDef3, 75), ignoreDefensePercent);
  damage = Math.max(1, Math.floor(damage * (100 - monsterReduction) / 100));

  const log: CombatLog = isCritical
    ? { type: 'skill_crit', message: `${skillName} 暴擊！對 ${monsterLogName(monster)} 造成 ${damage} 點傷害` }
    : { type: 'skill_hit', message: `${skillName} 對 ${monsterLogName(monster)} 造成 ${damage} 點傷害` };

  return { damage, isCritical, log };
}

export function calculateMpRestored(
  damage: number,
  mpDrainRatio: number | undefined,
  currentMp: number,
  maxMp: number,
): number {
  if (!mpDrainRatio || damage <= 0 || currentMp >= maxMp) return 0;
  const requested = Math.floor(damage * mpDrainRatio);
  return Math.max(0, Math.min(requested, maxMp - currentMp));
}

/**
 * 生效中 buff 提供的減傷率（%），同類加算。
 * 與防禦減傷「類間乘算」，見 21-combat-formula.md § 21.5。
 */
export interface ShieldAbsorbResult {
  /** 扣除吸收後實際造成的傷害 */
  damage: number;
  /** 本次被護盾吸收的量 */
  absorbed: number;
  /** 更新後的效果清單（護盾耗盡的效果已移除） */
  effects: ActiveEffect[];
  /** 本次被打破的護盾效果 */
  brokenEffects?: ActiveEffect[];
  /** 是否有護盾在本次被打破 */
  broken: boolean;
}

/**
 * 護盾吸收：在所有減傷之後結算，優先扣除護盾池（§ 24.4.9）。
 * 護盾剩餘量歸零時該 buff 立即消失。
 */
export function absorbWithShield(
  damage: number,
  activeEffects: ActiveEffect[],
  now: number = gameNow(),
): ShieldAbsorbResult {
  if (damage <= 0) return { damage, absorbed: 0, effects: activeEffects, broken: false };

  let remaining = damage;
  let absorbed = 0;
  let broken = false;
  const effects: ActiveEffect[] = [];
  const brokenEffects: ActiveEffect[] = [];

  for (const effect of activeEffects) {
    const isActiveShield = effect.type === 'buff'
      && effect.target === 'player'
      && effect.shieldRemaining !== undefined
      && effect.shieldRemaining > 0
      && now < effect.startTime + effect.duration;

    if (!isActiveShield || remaining <= 0) {
      effects.push(effect);
      continue;
    }

    const pool = effect.shieldRemaining!;
    const used = Math.min(pool, remaining);
    remaining -= used;
    absorbed += used;

    const left = pool - used;
    if (left <= 0) {
      broken = true; // 護盾破裂，效果移除
      brokenEffects.push(effect);
    } else {
      effects.push({ ...effect, shieldRemaining: left });
    }
  }

  return { damage: remaining, absorbed, effects, broken, brokenEffects };
}

/** 魔力護盾的 buff 修正值 stat：最高減傷 %（`23-class-magic.md` § 23.5） */
export const MANA_SHIELD_STAT = 'mana_shield';

/** 魔力護盾當下的減傷 %：最高減傷 × 目前 MP ÷ 最大 MP，無條件捨去 */
export function manaShieldPercent(maxPercent: number, mp: number, maxMp: number): number {
  if (maxMp <= 0) return 0;
  return Math.floor(maxPercent * Math.min(1, Math.max(0, mp) / maxMp));
}

/**
 * 魔力護盾（`23-class-magic.md` § 23.5）：聖光護盾吸收之後，剩餘傷害再減去「當下減傷 %」，
 * 減去量無條件捨去；不扣 MP，MP 為 0 時減傷為 0、護盾不解除。
 */
export function reduceWithManaShield(
  damage: number,
  mp: number,
  maxMp: number,
  activeEffects: ActiveEffect[],
  now: number = gameNow(),
): { damage: number; percent: number; mpSpent: number } {
  const active = (stat: string) => activeEffects.find(e => e.type === 'buff' && e.target === 'player'
    && now < e.startTime + e.duration && e.modifiers?.some(m => m.stat === stat));
  if (damage <= 0) return { damage, percent: 0, mpSpent: 0 };
  // 星盤魔力屏障：受到傷害的 X% 由 MP 扣抵，MP 不足的部分照扣 HP
  const barrier = active(MANA_BARRIER_STAT);
  if (barrier) {
    const percent = barrier.modifiers!.find(m => m.stat === MANA_BARRIER_STAT)!.value;
    const mpSpent = Math.min(Math.max(0, mp), Math.floor(damage * percent / 100));
    return { damage: damage - mpSpent, percent, mpSpent };
  }
  const shield = active(MANA_SHIELD_STAT);
  if (!shield) return { damage, percent: 0, mpSpent: 0 };
  const percent = manaShieldPercent(shield.modifiers!.find(m => m.stat === MANA_SHIELD_STAT)!.value, mp, maxMp);
  return { damage: damage - Math.floor(damage * percent / 100), percent, mpSpent: 0 };
}

/**
 * 煙霧彈的絕對迴避（`23-class-magic.md` § 23.7）：有剩餘次數就扣 1，歸 0 移除該 buff。
 * 回 null ＝ 沒有可用的次數。
 */
export function consumeEvadeCharge(activeEffects: ActiveEffect[], now: number = gameNow()): ActiveEffect[] | null {
  const idx = activeEffects.findIndex(e => e.type === 'buff' && e.target === 'player'
    && (e.evadeCharges ?? 0) > 0 && now < e.startTime + e.duration);
  if (idx < 0) return null;
  const left = activeEffects[idx].evadeCharges! - 1;
  return left > 0
    ? activeEffects.map((e, i) => (i === idx ? { ...e, evadeCharges: left } : e))
    : activeEffects.filter((_, i) => i !== idx);
}

/** 是否處於無敵狀態（絕對屏障）：完全免疫傷害 */
export function isPlayerInvincible(activeEffects: ActiveEffect[], now: number = gameNow()): boolean {
  return activeEffects.some(
    e => e.type === 'buff' && e.target === 'player' && e.invincible && now < e.startTime + e.duration
  );
}

/** 逆境（`07-affix-ability.md` § 7S.5）：身上每種 debuff（依 tag）× X% */
export function getAdversityReduction(gear: readonly (EquipmentInstance | null)[], activeEffects: ActiveEffect[], now: number = gameNow()): number {
  const percent = maxAbilityParam(gear, 'adversity', 'reduction');
  if (percent <= 0) return 0;
  const tags = new Set<string>();
  for (const e of activeEffects) {
    if (e.type !== 'debuff' || e.target !== 'player' || now >= e.startTime + e.duration) continue;
    for (const tag of e.tags ?? []) if (ABILITY_ADVERSITY_TAGS.includes(tag)) tags.add(tag);
  }
  return tags.size * percent;
}

/** buff 減傷%（§ 21.5），上限 100；給 `gear` 時含逆境 */
export function getBuffDamageReduction(activeEffects: ActiveEffect[], gear?: readonly (EquipmentInstance | null)[]): number {
  const now = gameNow();
  let reduction = gear ? getAdversityReduction(gear, activeEffects, now) : 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === 'damageReduction' && mod.isPercent) reduction += mod.value;
    }
  }
  return Math.min(reduction, 100);
}

/** 只減魔法傷害的 buff%（§ 23.9 不屈智力分支），與 `getBuffDamageReduction` 相加 */
export function getBuffMagicDamageReduction(activeEffects: ActiveEffect[]): number {
  const now = gameNow();
  let reduction = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    for (const mod of effect.modifiers ?? []) {
      if (mod.stat === 'magicDamageReduction' && mod.isPercent) reduction += mod.value;
    }
  }
  return reduction;
}

export function getBuffDefenseBonus(activeEffects: ActiveEffect[]): number {
  const now = gameNow();
  let bonus = 0;
  for (const effect of activeEffects) {
    if (effect.type !== 'buff' || effect.target !== 'player') continue;
    if (now - effect.startTime >= effect.duration) continue;
    if (!effect.modifiers) continue;
    for (const mod of effect.modifiers) {
      if (mod.stat === 'defense' && !mod.isPercent) bonus += mod.value;
    }
  }
  return bonus;
}

export function calculateMonsterAttack(
  monster: MonsterInstance,
  char: Character,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  monsterIdx: number = 0,
  /** 詠唱攻擊的傷害倍率，套在基礎傷害上（`25-monster-system.md` § 25.11） */
  damageMultiplier: number = 1,
  /** 有給時以 id 查命中下降與攻擊下降（跨 tick 穩定）；未給時退回 `monsterIdx` */
  monsterId?: string,
): { damage: number; hit: boolean; dodged: boolean; log: CombatLog } {
  const attrs = getTotalAttributes(char, activeEffects, equippedGear);
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);

  // 無敵：完全免疫傷害（§ 24.4.8）
  if (isPlayerInvincible(activeEffects)) {
    return {
      damage: 0,
      hit: false,
      dodged: false,
      log: { type: 'player_dodged', message: `無敵！完全擋下 ${monsterLogName(monster)} 的攻擊` },
    };
  }

  // § 21.6 迴避；命中下降（§ 7.9）以負值存在怪物身上，加在 35% 上限之後
  const finalDefense = getEffectiveDefense(equippedGear, activeEffects, bonuses.defense);
  const hitDown = monsterDebuff(activeEffects, monsterIdx, monsterId, HIT_DOWN_STAT);
  const dodgeRate = getPlayerDodgeRate(char, equippedGear, activeEffects) - hitDown;

  const dodged = random() * 100 < dodgeRate;
  if (dodged) {
    return {
      damage: 0,
      hit: false,
      dodged: true,
      log: { type: 'player_dodged', message: `迴避了 ${monsterLogName(monster)} 的攻擊` },
    };
  }

  // Monster damage (apply attack debuffs)
  let rawDamage = randomInt(monster.attackMin, monster.attackMax);
  if (damageMultiplier !== 1) {
    rawDamage = Math.max(1, Math.floor(rawDamage * damageMultiplier));
  }
  const atkDebuffPercent = monsterDebuff(activeEffects, monsterIdx, monsterId, 'attack');
  if (atkDebuffPercent !== 0) {
    rawDamage = Math.max(1, Math.floor(rawDamage * (100 + atkDebuffPercent) / 100));
  }

  // Player defense reduction（§ 21.5 物理／§ 21.16 魔法）
  // 魔法：裝備防禦每 10 點 1%（貢獻上限 10%），不足部分由魔法抗性補，總上限同樣 75%
  const reductionRate = monster.attackType === 'magic'
    ? Math.min(
        getMagicDefenseContribution(finalDefense)
          + getMagicResist(attrs.SPI) + getGearMagicResist(equippedGear) + getBuffMagicResist(activeEffects),
        DAMAGE_REDUCTION_CAP,
      )
    : Math.min(finalDefense, DAMAGE_REDUCTION_CAP);
  let finalDamage = Math.max(1, Math.floor(rawDamage * (100 - reductionRate) / 100));

  // buff 減傷與防禦減傷為類間乘算（§ 21.5）；不屈之星「受到傷害 −5%」併入 buff 減傷；魔法攻擊另加只減魔法的 buff（§ 23.9 不屈智力分支）
  const magicOnly = monster.attackType === 'magic' ? getBuffMagicDamageReduction(activeEffects) : 0;
  const buffReduction = Math.min(100, getBuffDamageReduction(activeEffects, equippedGear) + magicOnly - starStat(char, 'damageTakenPct'));
  if (buffReduction > 0) {
    finalDamage = Math.max(1, Math.floor(finalDamage * (100 - buffReduction) / 100));
  }

  // Block check (only with shield equipped, after defense reduction)
  const totalBlockRate = getPlayerBlockRate(equippedGear, activeEffects, char);
  const blocked = totalBlockRate > 0 && random() * 100 < totalBlockRate;
  if (blocked) {
    finalDamage = Math.max(1, Math.floor(finalDamage / 2));
    return {
      damage: finalDamage,
      hit: true,
      dodged: false,
      log: { type: 'monster_hit', message: `格擋！${monsterLogName(monster)} 對你造成 ${finalDamage} 點傷害` },
    };
  }

  return {
    damage: finalDamage,
    hit: true,
    dodged: false,
    log: { type: 'monster_hit', message: `${monsterLogName(monster)} 對你造成 ${finalDamage} 點傷害` },
  };
}

/**
 * 荊棘反彈對角色的傷害（`25-monster-system.md` § 25.12.3）：
 * 依 § 21.5 傷害結算順序步驟 1、3、4（無敵、物理防禦減傷、buff 減傷），不迴避、不格擋。
 * 護盾吸收（步驟 6）由呼叫端處理。
 */
export function calculateThornsDamage(
  base: number,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  char?: Pick<Character, 'className' | 'starChart'>,
): number {
  if (base <= 0 || isPlayerInvincible(activeEffects)) return 0;
  const bonuses = getCombatBonuses(equippedGear, activeEffects, char);
  const finalDefense = getEffectiveDefense(equippedGear, activeEffects, bonuses.defense);
  const reductionRate = Math.min(finalDefense, DAMAGE_REDUCTION_CAP);
  let damage = Math.max(1, Math.floor(base * (100 - reductionRate) / 100));
  const buffReduction = Math.min(100, getBuffDamageReduction(activeEffects, equippedGear) - (char ? starStat(char, 'damageTakenPct') : 0));
  if (buffReduction > 0) damage = Math.max(1, Math.floor(damage * (100 - buffReduction) / 100));
  return damage;
}

export function processCombatRound(
  char: Character,
  monster: MonsterInstance,
  weapon: EquipmentInstance | null,
  equippedGear: (EquipmentInstance | null)[],
  activeEffects: ActiveEffect[] = [],
  targetIdx: number = 0
): CombatResult {
  const playerAtk = calculatePlayerAttack(char, weapon, monster, equippedGear, activeEffects, targetIdx);
  const logs: CombatLog[] = [playerAtk.log];

  const monsterAtk = calculateMonsterAttack(monster, char, equippedGear, activeEffects, targetIdx);
  logs.push(monsterAtk.log);

  return {
    playerDamage: playerAtk.damage,
    monsterDamage: monsterAtk.damage,
    playerHit: playerAtk.hit,
    monsterHit: monsterAtk.hit,
    isCritical: playerAtk.isCritical,
    playerDodged: monsterAtk.dodged,
    logs,
  };
}
