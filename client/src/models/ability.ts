/**
 * 隨機技能（`docs/design/07-affix-ability.md`）。
 *
 * 存在實例的 `ability` 欄位，不佔詞綴洞、不吃品質、不受理印記。
 * 素質凍結由 `systems/gear.ts` 的 `getEffectiveGear()` 處理。
 */
import type { ClassName } from './character';
import { random } from '../core/rng';
import { usesRage } from './rage';
import type { DisplayPart } from './affix';

export type AbilityType =
  // 武器（§ 7S.5）
  | 'bonus_damage'
  | 'skill_splash'
  | 'combo_strike'
  | 'focus_strike'
  | 'corpse_explosion'
  | 'kill_cooldown'
  | 'freezing_strike'
  | 'momentum'
  | 'crit_frenzy'
  | 'executioner'
  // 飾品
  | 'low_hp_regen'
  | 'low_mp_regen'
  | 'thorns'
  | 'rage'
  | 'calm'
  | 'dodge_heal'
  | 'adversity'
  | 'kill_heal'
  | 'riposte';

/** 參數值以整數儲存；秒數以毫秒儲存；`tenths` 參數以 0.1% 儲存 */
export interface Ability {
  type: AbilityType;
  params: Record<string, number>;
}

/** 武器組（攻擊）／飾品組（防禦，項鍊與戒指共用）（§ 7S.5） */
export type AbilityGroup = 'weapon' | 'accessory';

/** `weaponValue`：區間上限為武器值 × `weaponValueScale`（§ 7S.2「數值單位」） */
export interface AbilityParamDef {
  key: string;
  min: number;
  max: number | 'weaponValue';
  /** `max: 'weaponValue'` 的倍數，預設 1；乘完四捨五入 */
  weaponValueScale?: number;
  /** 抽取單位，預設 1；秒數參數為 100（0.1 秒）或 1000（1 秒） */
  step?: number;
  unit: '%' | 's' | '';
  /** 數值越小越好（§ 7S.2「最弱值」標 ↓） */
  lowerIsBetter?: boolean;
  /** 以 0.1% 為單位（儲存值 ÷ 10 為 %） */
  tenths?: boolean;
}

export interface AbilityDefinition {
  type: AbilityType;
  name: string;
  group: AbilityGroup;
  params: AbilityParamDef[];
  /** 效果敘述，`{key}` 代入參數 */
  description: string;
}

/** 商店／掉落的出現機率（§ 7S.2） */
export const ABILITY_CHANCE = 30;
export const ABILITY_MIN_TIER = 3;
/** 「5~武器值」的下限，上限 ≤ 此值時固定為此值 */
export const ABILITY_WEAPON_VALUE_MIN = 5;
/** 擴散、屍爆、挑釁怒吼擴散的半徑（格） */
export const ABILITY_SPLASH_RADIUS = 3;
/** 凍結打擊：減速幅度（攻擊速度 %）與持續 */
export const ABILITY_FREEZE_SLOW_PERCENT = 30;
export const ABILITY_FREEZE_DURATION_MS = 5000;
/** 逆境計數的角色 debuff（依 tag，`24-buff-debuff.md` § 24.4.1） */
export const ABILITY_ADVERSITY_TAGS: readonly string[] = ['poisoned', 'bleeding', 'cursed', 'weakened', 'slowed', 'stunned', 'silenced'];
/** 專注打擊的加成上限（%） */
export const ABILITY_FOCUS_MAX_PERCENT = 100;
/** 堅毅上限與堅毅狀態的加成（§ 7S.5） */
export const ABILITY_RAGE_MAX = 100;
export const ABILITY_RAGE_MAGIC_RESIST = 10;
export const ABILITY_RAGE_DEFENSE = 5;
/** 平靜上限 */
export const ABILITY_CALM_MAX = 100;
/** 低血／低魔回復的門檻（有效最大值的 %） */
export const ABILITY_LOW_RESOURCE_PERCENT = 50;

const ms = (key: string, minSec: number, maxSec: number, stepSec: number): AbilityParamDef =>
  ({ key, min: minSec * 1000, max: maxSec * 1000, step: stepSec * 1000, unit: 's' });

/** 隨機技能的敘述（`07-affix-ability.md` § 7S.3），裝備說明框 Ctrl+Alt 用 */
export const ABILITY_DETAIL = '同種類的隨機技能裝備多件時，只有一件生效';

export const ABILITY_DEFINITIONS: AbilityDefinition[] = [
  { type: 'bonus_damage', name: '追加傷害', group: 'weapon',
    params: [
      { key: 'chance', min: 5, max: 15, unit: '%' },
      { key: 'damage', min: 5, max: 'weaponValue', weaponValueScale: 1.5, unit: '' },
    ],
    description: '命中 {chance} 機率追加 {damage} 傷害' },
  { type: 'skill_splash', name: '單體技能擴散', group: 'weapon',
    params: [{ key: 'percent', min: 15, max: 25, unit: '%' }],
    description: `【單體技能】命中時，${ABILITY_SPLASH_RADIUS} 格內其他怪受到該下傷害 {percent}` },
  { type: 'combo_strike', name: '追打傷害', group: 'weapon',
    params: [{ key: 'every', min: 5, max: 10, unit: '', lowerIsBetter: true }, { key: 'bonus', min: 10, max: 50, unit: '%' }],
    description: '每第 {every} 次出手傷害 +{bonus}' },
  { type: 'focus_strike', name: '專注打擊', group: 'weapon',
    params: [{ key: 'percent', min: 5, max: 15, unit: '%', tenths: true }],
    description: `對同一隻怪每命中 1 下，之後對牠的傷害 +{percent}（上限 +${ABILITY_FOCUS_MAX_PERCENT}%）` },
  { type: 'corpse_explosion', name: '屍爆', group: 'weapon',
    params: [{ key: 'percent', min: 1, max: 5, unit: '%' }],
    description: `擊殺時，${ABILITY_SPLASH_RADIUS} 格內其他怪受到被擊殺怪最大 HP {percent} 的傷害` },
  { type: 'kill_cooldown', name: '擊殺縮冷', group: 'weapon',
    params: [ms('cooldown', 1, 10, 0.1)],
    description: '擊殺時，冷卻中的技能剩餘冷卻 −{cooldown}' },
  { type: 'freezing_strike', name: '凍結打擊', group: 'weapon',
    params: [{ key: 'chance', min: 1, max: 10, unit: '%' }],
    description: `命中 {chance} 機率使目標減速（攻擊速度 −${ABILITY_FREEZE_SLOW_PERCENT}%）${ABILITY_FREEZE_DURATION_MS / 1000} 秒` },
  { type: 'momentum', name: '蓄勢', group: 'weapon',
    params: [{ key: 'percent', min: 10, max: 30, unit: '%' }],
    description: '施放輔助類技能後，下一次攻擊類技能的傷害 +{percent}（不疊加）' },
  { type: 'crit_frenzy', name: '爆擊亢奮', group: 'weapon',
    params: [{ key: 'critDamage', min: 10, max: 30, unit: '%' }, ms('duration', 3, 5, 0.1)],
    description: '爆擊時爆擊傷害 +{critDamage}，持續 {duration}（再次爆擊重新計時，不疊加）' },
  { type: 'executioner', name: '處決', group: 'weapon',
    params: [{ key: 'threshold', min: 20, max: 30, unit: '%' }, { key: 'bonus', min: 10, max: 30, unit: '%' }],
    description: '對 HP 低於 {threshold} 的怪，直接傷害 +{bonus}' },

  { type: 'low_hp_regen', name: '低血回復', group: 'accessory',
    params: [{ key: 'regen', min: 10, max: 20, unit: '' }],
    description: `HP 低於 ${ABILITY_LOW_RESOURCE_PERCENT}% 時回血 +{regen}` },
  { type: 'low_mp_regen', name: '低魔回復', group: 'accessory',
    params: [{ key: 'regen', min: 10, max: 20, unit: '' }],
    description: `MP 低於 ${ABILITY_LOW_RESOURCE_PERCENT}% 時回魔 +{regen}` },
  { type: 'thorns', name: '荊棘反彈', group: 'accessory',
    params: [{ key: 'percent', min: 20, max: 60, unit: '%' }],
    description: '被命中時反彈受到傷害的 {percent}' },
  { type: 'rage', name: '堅毅', group: 'accessory',
    params: [{ key: 'decay', min: 5, max: 15, unit: '', lowerIsBetter: true }],
    description: `被命中時累積等同受到傷害的堅毅（上限 ${ABILITY_RAGE_MAX}），每秒減少 {decay}；有堅毅時魔法抗性 +${ABILITY_RAGE_MAGIC_RESIST}、防禦 +${ABILITY_RAGE_DEFENSE}` },
  { type: 'calm', name: '平靜', group: 'accessory',
    params: [{ key: 'rate', min: 5, max: 10, unit: '' }],
    description: `未被命中時每秒累積平靜 {rate}（上限 ${ABILITY_CALM_MAX}）；被命中時消耗全部平靜，冷卻中的技能剩餘冷卻縮短同等 %` },
  { type: 'dodge_heal', name: '閃避回復', group: 'accessory',
    params: [{ key: 'heal', min: 30, max: 60, unit: '' }],
    description: '迴避成功時回復 {heal} HP' },
  { type: 'adversity', name: '逆境', group: 'accessory',
    params: [{ key: 'reduction', min: 3, max: 5, unit: '%' }],
    description: '身上每有一種負面狀態，減傷 +{reduction}' },
  { type: 'kill_heal', name: '擊殺回復', group: 'accessory',
    params: [{ key: 'heal', min: 20, max: 50, unit: '' }],
    description: '擊殺時回復 {heal} HP' },
  { type: 'riposte', name: '還擊', group: 'accessory',
    params: [{ key: 'chance', min: 5, max: 15, unit: '%' }],
    description: '迴避成功時 {chance} 機率反擊 1 次普攻（閃避反擊已反擊的那次不觸發）' },
];

const DEFINITION_BY_TYPE = new Map(ABILITY_DEFINITIONS.map(d => [d.type, d]));

export function getAbilityDefinition(type: AbilityType): AbilityDefinition | undefined {
  return DEFINITION_BY_TYPE.get(type);
}

export function isAbilityType(value: unknown): value is AbilityType {
  return typeof value === 'string' && DEFINITION_BY_TYPE.has(value as AbilityType);
}

/** 各部位所屬的技能組（§ 7S.5） */
const ABILITY_SLOT_GROUP: Readonly<Record<string, AbilityGroup>> = {
  rightHand: 'weapon', necklace: 'accessory', ring1: 'accessory', ring2: 'accessory',
};

export type AbilityTemplate = {
  slot: string;
  tier?: number;
  requiredClass?: string[];
  smallMonsterDamage?: number | null;
  largeMonsterDamage?: number | null;
};

/** 該模板的部位與階級可帶隨機技能（不看池是否為空） */
export function isAbilitySlot(template: Pick<AbilityTemplate, 'slot' | 'tier'>): boolean {
  return (template.tier ?? 0) >= ABILITY_MIN_TIER && ABILITY_SLOT_GROUP[template.slot] !== undefined;
}

/** 該部位的技能池（§ 7S.5） */
export function getAbilityCommonPool(template: AbilityTemplate): AbilityType[] {
  if (!isAbilitySlot(template)) return [];
  const group = ABILITY_SLOT_GROUP[template.slot];
  return ABILITY_DEFINITIONS.filter(d => d.group === group).map(d => d.type);
}

/** 戰士取得裝備時重抽的 MP 類隨機技能（`07-affix-ability.md` § 7S.5） */
const MP_ABILITY_TYPES: readonly AbilityType[] = ['low_mp_regen'];

/** 共通池；戰士排除 MP 類 */
function commonPoolFor(template: AbilityTemplate, className: ClassName | undefined): AbilityType[] {
  const pool = getAbilityCommonPool(template);
  return className && usesRage(className) ? pool.filter(t => !MP_ABILITY_TYPES.includes(t)) : pool;
}

/** 鐵匠鋪可指定的技能（§ 7S.6）：該部位的技能池；戰士排除 MP 類 */
export function getCraftAbilityOptions(template: AbilityTemplate, className: ClassName | undefined): AbilityType[] {
  return commonPoolFor(template, className);
}

/** 武器值：`(小怪 + 大怪) / 2` 四捨五入，不含強化（`07-affix.md` § 7.9） */
export function getAbilityWeaponValue(template: AbilityTemplate): number {
  const s = template.smallMonsterDamage ?? 0;
  const l = template.largeMonsterDamage ?? 0;
  return Math.round((s + l) / 2);
}

export function resolveParamRange(def: AbilityParamDef, template: AbilityTemplate): [number, number] {
  if (def.max !== 'weaponValue') return [def.min, def.max];
  return [def.min, Math.max(def.min, Math.round(getAbilityWeaponValue(template) * (def.weaponValueScale ?? 1)))];
}

/** 區間上限的文字：數值，或 `武器值`／`武器值×1.5` */
export function formatParamMax(def: AbilityParamDef): string {
  if (def.max !== 'weaponValue') return formatParam(def, def.max);
  return def.weaponValueScale && def.weaponValueScale !== 1 ? `武器值×${def.weaponValueScale}` : '武器值';
}

export type AbilityRollMode = 'weakest' | 'random';

function rollParams(def: AbilityDefinition, template: AbilityTemplate, mode: AbilityRollMode): Record<string, number> {
  const params: Record<string, number> = {};
  for (const p of def.params) {
    const [min, max] = resolveParamRange(p, template);
    if (mode === 'weakest') {
      params[p.key] = p.lowerIsBetter ? max : min;
      continue;
    }
    const step = p.step ?? 1;
    const steps = Math.floor((max - min) / step);
    params[p.key] = min + Math.floor(random() * (steps + 1)) * step;
  }
  return params;
}

export type AbilityChannel = 'shop' | 'craft' | 'drop';

export interface AbilityRollContext {
  channel: AbilityChannel;
  /** 取得的角色職業（戰士排除 MP 類，§ 7S.5） */
  className?: ClassName;
  /** 鐵匠製作指定的技能（§ 7S.6） */
  chosen?: AbilityType;
  /** 必定帶（不擲 `ABILITY_CHANCE`）：競技場擬態武器（`55-arena.md` § 55.9） */
  guaranteed?: boolean;
}

/**
 * 實例生成時抽隨機技能（§ 7S.2）。不出時回 undefined。
 * 製作：`chosen` 必須在 `getCraftAbilityOptions()` 內，否則回 undefined（呼叫端先驗證）。
 */
export function rollAbility(template: AbilityTemplate, ctx: AbilityRollContext): Ability | undefined {
  const common = commonPoolFor(template, ctx.className);
  if (common.length === 0) return undefined;

  if (ctx.channel === 'craft') {
    if (!ctx.chosen || !getCraftAbilityOptions(template, ctx.className).includes(ctx.chosen)) return undefined;
    return { type: ctx.chosen, params: rollParams(DEFINITION_BY_TYPE.get(ctx.chosen)!, template, 'weakest') };
  }

  if (!ctx.guaranteed && random() * 100 >= ABILITY_CHANCE) return undefined;
  const type = common[Math.floor(random() * common.length)];
  const mode: AbilityRollMode = ctx.channel === 'shop' ? 'weakest' : 'random';
  return { type, params: rollParams(DEFINITION_BY_TYPE.get(type)!, template, mode) };
}

/** 製作需要指定技能（§ 7S.6）：該部位池不為空 */
export function craftRequiresAbility(template: AbilityTemplate): boolean {
  return getAbilityCommonPool(template).length > 0;
}

type GearLike = { ability?: Ability; slot?: string } | null | undefined;

/** 同技能多件時的部位順序（§ 7S.3） */
const ABILITY_SLOT_ORDER = ['rightHand', 'necklace', 'ring1', 'ring2'];

/** 生效中的指定技能；同種類多件時回傳全部（戒指各自生效，§ 7S.3） */
export function collectAbilities(gear: readonly GearLike[], type: AbilityType): Ability[] {
  const out: Ability[] = [];
  for (const g of gear) if (g?.ability?.type === type) out.push(g.ability);
  return out;
}

export function findAbility(gear: readonly GearLike[], type: AbilityType): Ability | undefined {
  return gear.find(g => g?.ability?.type === type)?.ability;
}

/** 同種類多件取數值較好的一件：比第一個參數（↓ 取小），同值依部位順序（§ 7S.3） */
function betterAbility(
  a: { ability: Ability; def: AbilityDefinition; order: number },
  b: { ability: Ability; def: AbilityDefinition; order: number },
): boolean {
  const first = a.def.params[0];
  if (first) {
    const va = a.ability.params[first.key] ?? 0;
    const vb = b.ability.params[first.key] ?? 0;
    if (va !== vb) return first.lowerIsBetter ? va < vb : va > vb;
  }
  return a.order < b.order;
}

/** 同種類多件時未生效的那些件（§ 7S.3：只有一件生效，比第一個參數，同值依部位順序） */
export function getSuppressedAbilityGear<T extends GearLike>(gear: readonly T[]): Set<T> {
  const winners = new Map<AbilityType, { item: T; ability: Ability; def: AbilityDefinition; order: number }>();
  for (const g of gear) {
    const def = g?.ability ? DEFINITION_BY_TYPE.get(g.ability.type) : undefined;
    if (!def) continue;
    const candidate = { item: g, ability: g!.ability!, def, order: ABILITY_SLOT_ORDER.indexOf(g!.slot ?? '') };
    const current = winners.get(def.type);
    if (!current || betterAbility(candidate, current)) winners.set(def.type, candidate);
  }
  const losers = new Set<T>();
  for (const g of gear) {
    const winner = g?.ability ? winners.get(g.ability.type) : undefined;
    if (winner && winner.item !== g) losers.add(g);
  }
  return losers;
}

/** 越大越好的參數取最大值（§ 7S.3：同種類只有一件生效）；沒有時回 0 */
export function maxAbilityParam(gear: readonly GearLike[], type: AbilityType, key: string): number {
  let best = 0;
  for (const g of gear) if (g?.ability?.type === type) best = Math.max(best, g.ability.params[key] ?? 0);
  return best;
}

/** 越小越好的參數取最小值（堅毅衰減，§ 7S.3）；沒有時回 undefined */
export function minAbilityParam(gear: readonly GearLike[], type: AbilityType, key: string): number | undefined {
  let best: number | undefined;
  for (const g of gear) {
    if (g?.ability?.type !== type) continue;
    const v = g.ability.params[key] ?? 0;
    best = best === undefined ? v : Math.min(best, v);
  }
  return best;
}

export function formatParam(def: AbilityParamDef, value: number): string {
  if (def.unit === '%') return def.tenths ? `${(value / 10).toFixed(1)}%` : `${value}%`;
  if (def.unit === 's') {
    const seconds = value / 1000;
    return `${(def.step ?? 1000) < 1000 ? seconds.toFixed(1) : seconds} 秒`;
  }
  return String(value);
}

/** 效果敘述，參數代入數值 */
export function formatAbilityEffect(ability: Ability): string {
  const def = DEFINITION_BY_TYPE.get(ability.type);
  if (!def) return '';
  return def.params.reduce(
    (text, p) => text.replace(`{${p.key}}`, formatParam(p, ability.params[p.key] ?? 0)),
    def.description,
  );
}

/** tooltip 用的一行（§ 7S.7）：`名稱：效果` */
export function formatAbilityDisplay(ability: Ability): string {
  const def = DEFINITION_BY_TYPE.get(ability.type);
  return def ? `${def.name}：${formatAbilityEffect(ability)}` : '';
}

/** 這件裝備上該參數的區間：`(5 ~ 10%)`、`(1.5 ~ 3.0 秒)` */
function formatParamRange(def: AbilityParamDef, template: AbilityTemplate): string {
  const [min, max] = resolveParamRange(def, template);
  return `(${formatParam(def, min)} ~ ${formatParam(def, max)})`.replace(/ 秒 ~/, ' ~').replace(/% ~/, ' ~');
}

/** tooltip 一行的顯示片段：每個參數值後接一段區間；非區間片段串起來即 `formatAbilityDisplay()` */
export function formatAbilityDisplayParts(ability: Ability, template: AbilityTemplate): DisplayPart[] {
  const def = DEFINITION_BY_TYPE.get(ability.type);
  if (!def) return [];
  const parts: DisplayPart[] = [{ text: `${def.name}：` }];
  for (const piece of def.description.split(/(\{[a-zA-Z]+\})/)) {
    const param = def.params.find(p => `{${p.key}}` === piece);
    if (!param) {
      if (piece) parts.push({ text: piece });
      continue;
    }
    parts.push({ text: formatParam(param, ability.params[param.key] ?? 0) });
    parts.push({ text: formatParamRange(param, template), range: true });
  }
  return parts;
}

/** Wiki 用的數值欄：`A 5~15%、B 5~武器值×1.5`；無參數為 `—` */
export function formatAbilityRange(def: AbilityDefinition): string {
  if (def.params.length === 0) return '—';
  return def.params.map(p => {
    const max = formatParamMax(p);
    const min = formatParam(p, p.min);
    return `${min}~${max}`.replace(/ 秒~/, '~').replace(/%~/, '~');
  }).join('、');
}

/** Wiki 用的效果敘述片段：`range: true` 的片段是代入的數值區間 */
export function formatAbilityTemplateParts(def: AbilityDefinition): { text: string; range?: true }[] {
  const parts: { text: string; range?: true }[] = [];
  for (const piece of def.description.split(/(\{[a-zA-Z]+\})/)) {
    const param = def.params.find(p => `{${p.key}}` === piece);
    if (!param) {
      if (piece) parts.push({ text: piece });
      continue;
    }
    const range = `${formatParam(param, param.min)}~${formatParamMax(param)}`.replace(/ 秒~/, '~').replace(/%~/, '~');
    parts.push({ text: range, range: true });
    if (param.lowerIsBetter) parts.push({ text: '（越小越好）' });
  }
  return parts;
}

/** Wiki 用的效果敘述：參數以區間代入（例：`命中 5~15% 機率追加 5~武器值×1.5 傷害`） */
export function formatAbilityTemplate(def: AbilityDefinition): string {
  return formatAbilityTemplateParts(def).map(p => p.text).join('');
}
