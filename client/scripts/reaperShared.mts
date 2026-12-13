/**
 * 百柱死神模擬的共用部分：角色建構、配裝、技能盤點與輪替、校準、BiS 搜尋（`44-dps-prediction.md`）。
 * `simulateReaperFight.mts`（實戰）與 `simulateArena.mts`（競技場）共用；詞綴配裝規則在 `affixLoadout.mts`。
 */
import { applySupportScale } from './starTweaks.mts';
import {
  calculatePlayerAttack,
  calculateSkillAttack,
  calculatePhysicalSkillHit,
  calculatePhysicalSnapshotSkill,
  calculateBasePhysicalDamage,
  getPlayerAttackInterval,
  getCombatBonuses,
  getTotalMagicAttack,
  getTotalDefense,
  getWeaponAttackSuccess,
  hasActiveFireEnchant,
  DUAL_STRIKE_CHANCE,
  COOLDOWN_REDUCTION_CAP,
  INT_SKILL_DAMAGE_PERCENT_PER_2,
  INT_COOLDOWN_PERCENT_PER_2,
  starStat,
} from '../src/systems/combat';
import {
  ATTRIBUTE_KEYS, CLASS_NAMES_ZH,
  getEffectiveAGI, getEffectiveINT, getEffectiveSTR, getTotalAttributes,
} from '../src/models/character';
import { getMaxHp, getMaxMp } from '../src/systems/maxHpMp';
import { getMpRegen, MP_REGEN_INTERVAL_MS } from '../src/systems/regen';
import type { Attributes, Character, ClassName } from '../src/models/character';
import type { EquipmentInstance } from '../src/models/equipment';
import type { MonsterInstance } from '../src/models/monster';
import { SPEED_POTION_ATTACK_SPEED_PERCENT, type ActiveEffect, type StatModifier } from '../src/models/effect';
import type { Skill } from '../src/models/skill';
import { SKILL_CATALOG, resolveDotDamagePercent } from '../src/models/skill';
import { CLASS_MAGIC_RESTRICTIONS, getLearnableMaxLevel } from '../src/models/skillRestrictions';
import { TALENT_INSTALL_MAX } from '../src/models/talent';
import { CLASS_SKILLS } from '../src/models/classSkills';
import {
  getErosion, getWeaponBaseDamage, getWeaponDebuffAffixes, getAffixCategoryOf, elementDownCategory,
  AFFIX_DEBUFF_CHANCE, AFFIX_DEBUFF_DURATION_MS, DEFENSE_DOWN_CATEGORY, ELEMENT_DOWN_STAT,
  type AffixType as GameAffixType, type BrandElement,
} from '../src/models/affix';
import {
  UNIQUE_AFFIX_DEFINITIONS, UNIQUE_AFFIX_POOLS, getUniqueAffixDefinition, type UniqueAffixType,
} from '../src/models/uniqueAffix';
import {
  ARMOR_OFFENSE_AFFIXES, ARMOR_UNIQUE, GLOVES_UNIQUE_OPTIONS, WEAPON_OFFENSE_AFFIXES,
  armorAffixTypes, armorOffenseProbeValue, buildAffixes,
} from './affixLoadout.mts';
import { getEffectiveGear, getFrozenGear } from '../src/systems/gear';
import {
  ABILITY_FOCUS_MAX_PERCENT, getAbilityCommonPool, getCraftAbilityOptions, getAbilityDefinition, resolveParamRange, formatAbilityDisplay,
  type Ability, type AbilityType,
} from '../src/models/ability';
import { resolveSkill } from '../src/models/skillStar';
import { withNextAttackBonus } from '../src/models/abilitySkill';
import { starTotalsOf } from '../src/models/starChart';
import { simStarChart, type StarPolicy, type StarTarget } from './starAllocation.mts';
import type { StarSkillLine } from '../src/models/starExtension';
import { setRandomSource } from '../src/core/rng';
import { EQUIPMENT_SEEDS } from '../src/db/seed/equipmentSeeds';
import { MONSTER_SEEDS } from '../src/db/seed/monsterSeeds';


// ---------------------------------------------------------------- RNG

/** 遊戲端亂數（`core/rng.ts`）改走 `Math.random`，`withSeed()` 才能固定整場模擬的亂數 */
setRandomSource(() => Math.random());

/** 可重現的 LCG（mulberry32）。覆寫 Math.random，讓真實 combat.ts 也吃到固定亂數流。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const nativeRandom = Math.random;
export function withSeed<T>(seed: number, fn: () => T): T {
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = nativeRandom;
  }
}

// ---------------------------------------------------------------- 常數

/**
 * 每個情境的模擬次數。`--runs=N` 可覆寫。
 *
 * **預設 600**：全五職業 `--top=40` 約 9.5 分鐘，落在「改一次數值就能重跑」的範圍。
 * 每個候選的成本約 4.7 秒 × (runs/1000)，粗排的固定成本不到 1 秒。
 * `--runs=10000` 誤差更小但全跑要兩個多小時，只在要把數字寫進報告時才用。
 */
export const RUNS_ARG = Number(process.argv.find(a => a.startsWith('--runs='))?.split('=')[1]);
export const RUNS = Number.isFinite(RUNS_ARG) && RUNS_ARG > 0 ? RUNS_ARG : 600;

/** 回魔技（魔力奪取）的施放門檻：MP 低於上限的這個比例才放 */
export const MP_DRAIN_THRESHOLD = 0.3;

/**
 * 可切換的規則組（`--rules=<name>`），用來評估數值調整的假設。
 *
 * **INT 不在規則組的控制範圍內。** 傷害一律交給 `combat.ts` 的 `calculateSkillAttack()`
 * 原生處理（含 INT 加成、魔攻乘區、暴擊、防禦減傷與取整順序），腳本不重算任何公式。
 * 規則組能動的只有「餵進去的技能威力」與「裝備上的 magicAttack」。
 */
export interface Rules {
  name: string;
  label: string;
  /**
   * 每 2 點有效 INT 提供的「技能威力%」—— **僅供表頭顯示，不會改變計算**。
   *
   * INT 加成由 `combat.ts` 的 `getBaseMagicAttack()` 原生處理，腳本沒有覆寫點。
   * 要試算不同的 INT 係數，只能暫時改 `INT_SKILL_DAMAGE_PERCENT_PER_2` 再跑。
   * 曾有 `no-int` / `int-10` 兩組規則掛在這個欄位上，因為改了不生效而**靜默失真**，已移除。
   */
  intDamagePer2: number;
  /** 每 2 點有效 INT 提供的「冷卻縮減%」（與詞綴/buff 加總後同樣受 50% 上限） */
  intCdrPer2: number;
  /** 基礎魔法威力倍率 */
  basicPowerMult: number;
  /** 職業魔法威力倍率（預設） */
  classPowerMult: number;
  /** 職業魔法威力倍率的職業別覆寫 */
  classPowerMultBy?: Partial<Record<ClassName, number>>;
  /**
   * 裝備 `magicAttack` 的倍率，用來試算「每 1 點魔攻換算幾 %」的匯率調整。
   * 1 = 現行（每 1 點 → +1%）。法杖強化那一份走 `getTotalMagicAttack()`，
   * 不吃這個倍率，因此本欄只放大裝備模板上的基底魔攻。
   */
  magicAttackMult: number;
}

/**
 * `current` 直接沿用 `combat.ts` 的常數與 seed 的技能威力，因此**必定與遊戲一致**；
 * 其餘規則組是用來評估調整方向的假設，只改這裡不會影響遊戲。
 */
export const RULE_SETS: Record<string, Rules> = {
  current: {
    name: 'current', label: '現行規則',
    intDamagePer2: INT_SKILL_DAMAGE_PERCENT_PER_2,
    intCdrPer2: INT_COOLDOWN_PERCENT_PER_2,
    basicPowerMult: 1, classPowerMult: 1, magicAttackMult: 1,
  },
  'nerf-more': {
    name: 'nerf-more', label: '技能威力再砍 20%（在現行值之上）',
    intDamagePer2: INT_SKILL_DAMAGE_PERCENT_PER_2,
    intCdrPer2: INT_COOLDOWN_PERCENT_PER_2,
    basicPowerMult: 0.8, classPowerMult: 1, magicAttackMult: 1,
    classPowerMultBy: { elementalist: 0.8, priest: 0.8 },
  },
};

/** `--no-skill-debuff`：技能的降防 debuff 不施加（量測降防技能的貢獻用） */
export const NO_SKILL_DEBUFF = process.argv.includes('--no-skill-debuff');

export const RULES_ARG = process.argv.find(a => a.startsWith('--rules='))?.split('=')[1] ?? 'current';
export const RULES = RULE_SETS[RULES_ARG];
if (!RULES) throw new Error(`未知的規則組：${RULES_ARG}（可用：${Object.keys(RULE_SETS).join(', ')}）`);

/** INT 提供的冷卻縮減%（未套 50% 上限） */
export function intCooldownReduction(effInt: number): number {
  return (effInt / 2) * RULES.intCdrPer2;
}

/**
 * 交給 `calculateSkillAttack()` 的威力：只套規則組的威力倍率。
 * **INT 一律交給 combat.ts 原生處理** —— § 21.4 改成乘區之後，
 * 腳本側先折算會整個繞過那個乘區，量到的數字會與遊戲不符。
 */
export function ruledSkillPower(
  entry: { power?: number; isBasicMagic?: boolean },
  effInt: number,
  className: ClassName,
): number {
  const mult = entry.isBasicMagic
    ? RULES.basicPowerMult
    : (RULES.classPowerMultBy?.[className] ?? RULES.classPowerMult);
  return Math.floor((entry.power ?? 0) * mult);
}
/** PixiJS ticker 60fps —— 行動只會在幀邊界觸發，模擬時對齊避免高估 DPS */
export const FRAME_MS = 1000 / 60;
/** gameLoop.ts DOT_TICK_INTERVAL */
export const DOT_TICK_MS = 1000;
/** § 7.4 元素侵蝕的 DoT 持續時間 */
export const EROSION_MS = 5000;
/** 打不死就中止（避免無限迴圈） */
export const TIMEOUT_MS = 10 * 60 * 1000;

export const ATTRIBUTE_CAP_NOTE = '建角 80 點（單項上限 18）＋星盤屬性';

/**
 * `--warrior-skill=power:1.3,cd:0.8,ww:60`：戰士攻擊類職業魔法的技能攻擊力、冷卻倍率與旋風斬每下技能攻擊力（試算，只改模擬程序的記憶體）
 */
const WARRIOR_SKILL_ARG = process.argv.find(a => a.startsWith('--warrior-skill='))?.split('=')[1];
if (WARRIOR_SKILL_ARG) {
  const opt = Object.fromEntries(WARRIOR_SKILL_ARG.split(',').map(kv => kv.split(':')).map(([k, v]) => [k, Number(v)]));
  for (const d of CLASS_SKILLS.filter(s => s.className === 'warrior' && s.skill.type === 'attack')) {
    if (opt.power) d.skill.power = Math.round(d.skill.power * opt.power);
    if (opt.cd) d.skill.cooldown = Math.round(d.skill.cooldown * opt.cd);
  }
  // ww:<技能攻擊力>：旋風斬每下的技能攻擊力；ww:0 表示不學旋風斬（單體戰對照）
  const ww = CLASS_SKILLS.findIndex(s => s.id === 'whirlwind');
  if (opt.ww === 0) CLASS_SKILLS.splice(ww, 1);
  else if (opt.ww) CLASS_SKILLS[ww].skill.power = opt.ww;
}

// ---------------------------------------------------------------- 角色

/** § 44.4：建角 80 點的最終分配（單項上限 18）；之後的屬性只來自星盤與裝備 */
export const CREATION_ATTRIBUTES: Record<ClassName, Attributes> = {
  knight: { STR: 18, AGI: 14, VIT: 16, SPI: 10, INT: 10, CHA: 12 },
  // 妖精用弓，普攻吃敏捷不吃力量（`21-combat-formula.md` § 21.3）—— 建角把敏捷推到 18
  elf: { STR: 14, AGI: 18, VIT: 16, SPI: 12, INT: 10, CHA: 10 },
  elementalist: { STR: 8, AGI: 8, VIT: 18, SPI: 16, INT: 18, CHA: 12 },
  priest: { STR: 6, AGI: 8, VIT: 18, SPI: 15, INT: 18, CHA: 15 },
  thief: { STR: 18, AGI: 18, VIT: 12, SPI: 10, INT: 12, CHA: 10 },
  // 戰士 6 點自由點數：力量、體質推到 18，其餘 2 點給敏捷
  warrior: { STR: 18, AGI: 16, VIT: 18, SPI: 10, INT: 8, CHA: 10 },
};

export const STAR_POLICIES: StarPolicy[] = ['attack-first', 'skills-first', 'stats-first'];
/**
 * `--star=<policy>` 全職業同一配法，`--star=knight:attack-first,elf:stats-first` 逐職業指定；
 * 沒指定的職業由各腳本逐一試 `STAR_POLICIES` 取最佳（`starAllocation.mts`）
 */
const STAR_ARG = process.argv.find(a => a.startsWith('--star='))?.split('=')[1];
const STAR_POLICY_BY_CLASS = new Map<ClassName, StarPolicy>(
  STAR_ARG?.includes(':') ? STAR_ARG.split(',').map(kv => kv.split(':') as [ClassName, StarPolicy]) : [],
);
for (const p of STAR_ARG?.includes(':') ? STAR_POLICY_BY_CLASS.values() : STAR_ARG ? [STAR_ARG as StarPolicy] : []) {
  if (![...STAR_POLICIES, 'sustain-first', 'none', 'attr-only', 'offense-only', 'skills-only'].includes(p)) throw new Error(`--star 無效的配法：${p}`);
}
/** 命令列指定的配法；沒指定回 null */
export function fixedStarPolicy(className: ClassName): StarPolicy | null {
  return STAR_POLICY_BY_CLASS.get(className) ?? (STAR_ARG && !STAR_ARG.includes(':') ? STAR_ARG as StarPolicy : null);
}
const activePolicy = new Map<ClassName, StarPolicy>();
/** 之後建立的角色、技能盤點改用這個配法 */
export function setStarPolicy(className: ClassName, policy: StarPolicy): void {
  activePolicy.set(className, policy);
}
export function starPolicyOf(className: ClassName): StarPolicy {
  return fixedStarPolicy(className) ?? activePolicy.get(className) ?? 'attack-first';
}
/** 競技場要試的配法（含續航優先）；星盤節點相同的配法只留一個 */
export function arenaStarCandidates(className: ClassName, level: number): StarPolicy[] {
  const fixed = fixedStarPolicy(className);
  if (fixed) return [fixed];
  if (level < 30) return ['attack-first'];
  const seen = new Set<string>();
  return (['attack-first', 'skills-first', 'stats-first', 'sustain-first'] as StarPolicy[]).filter(p => {
    setStarPolicy(className, p);
    const key = [...getSkillPlan(className, level).starChart].sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 要試的配法：命令列有指定就只試那一個 */
export function starPolicyCandidates(className: ClassName, level: number): StarPolicy[] {
  const fixed = fixedStarPolicy(className);
  return fixed ? [fixed] : level < 30 ? ['attack-first'] : STAR_POLICIES;
}

export const STAR_POLICY_LABEL: Record<StarPolicy, string> = {
  'attack-first': '攻擊技能優先', 'skills-first': '職業技能全點', 'stats-first': '屬性優先', 'sustain-first': '續航優先',
  none: '全空', 'attr-only': '只點主攻屬性', 'offense-only': '只點輸出%', 'skills-only': '只點職業技能',
};

/** 星盤摘要：技能等級分佈與主要數值 */
export function starSummary(className: ClassName, starChart: readonly string[] | undefined): string {
  const totals = starTotalsOf(starChart as string[] | undefined, className).totals;
  const levels = [...totals.entries()].filter(([k]) => /^skill:.+:level$/.test(k)).map(([, v]) => 1 + v);
  const parts = [
    `職業技能 III×${levels.filter(l => l === 3).length}／II×${levels.filter(l => l === 2).length}`,
    ...['atkPct', 'matkPct', 'hpPct', 'mpPct', 'defPct', 'hit', 'evasion'].filter(k => totals.get(k)).map(k => `${k} ${totals.get(k)}`),
    ...ATTRIBUTE_KEYS.filter(k => totals.get(`attr:${k}`)).map(k => `${k} +${totals.get(`attr:${k}`)}`),
  ];
  return parts.join('、');
}

/** 星盤給的屬性點 */
export function starAttribute(className: ClassName, starChart: readonly string[] | undefined, key: keyof Attributes): number {
  return starTotalsOf(starChart as string[] | undefined, className).totals.get(`attr:${key}`) ?? 0;
}

/** 各職業「設計上」的有效 INT（建角 + 星盤 + 裝備），用於 INT 冷卻縮減與表頭顯示 */
export function designEffectiveInt(className: ClassName, gear: (EquipmentInstance | null)[], level: number = CHAR_LEVEL): number {
  const raw = CREATION_ATTRIBUTES[className].INT + starAttribute(className, getSkillPlan(className, level).starChart, 'INT');
  const fromGear = gear.reduce((sum, g) => sum + (GEAR_INT_BONUS.get(g?.name ?? '') ?? 0), 0);
  return getEffectiveINT(raw + fromGear);
}

/** 裝備模板的 INT 額外屬性（makeItem 會把 instance 的 INT 歸零，這裡另存一份） */
export const GEAR_INT_BONUS = new Map<string, number>(
  EQUIPMENT_SEEDS.filter(t => t.bonusAttributes?.INT).map(t => [t.name, t.bonusAttributes!.INT!]),
);

/** 模擬角色：建角配點、模擬星盤（`starAllocation.mts`），HP／MP 為不含裝備的上限 */
export function buildCharacter(className: ClassName, level: number = CHAR_LEVEL, base: Attributes = CREATION_ATTRIBUTES[className]): Character {
  const creationTotal = ATTRIBUTE_KEYS.reduce((s, k) => s + base[k], 0);
  if (creationTotal !== 80) throw new Error(`${className} 建角配點應為 80 點，實得 ${creationTotal}`);
  const char = {
    name: `Lv${level}-${className}`,
    className,
    level,
    exp: 0,
    expToNext: 1,
    hp: 0,
    mp: 0,
    baseAttributes: { ...base },
    bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
    starChart: getSkillPlan(className, level).starChart,
    gold: 0,
    currentArea: 'hundred-pillar-91-100f',
    currentZone: 'hundred-pillar',
    currentRegion: 'hundred-pillar',
    currentFloor: 100,
    skills: [],
    areaEnteredAt: 0,
    createdAt: 0,
    userId: 1,
  } as Character;
  return { ...char, hp: getMaxHp(char, []), mp: getMaxMp(char, []) };
}

// ---------------------------------------------------------------- 怪物

export const REAPER_SEED = MONSTER_SEEDS.find(m => m.name === '百柱死神');
if (!REAPER_SEED) throw new Error('找不到百柱死神 seed');

export function makeReaper(): MonsterInstance {
  return {
    templateId: REAPER_SEED!.id!,
    name: REAPER_SEED!.name,
    level: REAPER_SEED!.level,
    currentHp: REAPER_SEED!.hp,
    maxHp: REAPER_SEED!.hp,
    attackMin: REAPER_SEED!.attackMin,
    attackMax: REAPER_SEED!.attackMax,
    defense: REAPER_SEED!.defense,
    exp: REAPER_SEED!.exp,
    race: REAPER_SEED!.race,
    size: REAPER_SEED!.size,
    element: REAPER_SEED!.element,
    isBoss: REAPER_SEED!.isBoss,
    attackType: 'melee',
    attackRange: 1.5,
    attackInterval: 1200,
    debuffs: REAPER_SEED!.debuffs,
  };
}

// ---------------------------------------------------------------- 裝備

export type AffixType = GameAffixType;

/** T7 獨有詞綴一律取區間上限（`07-affix-tier7.md` § 7T.5），與一般詞綴取 T7 上限一致 */
export function uniqueMax(type: UniqueAffixType): number {
  return UNIQUE_AFFIX_DEFINITIONS.find(d => d.type === type)?.range?.[1] ?? 0;
}

/**
 * 木樁上有輸出價值的武器獨有詞綴：被動三種（爆擊傷害／爆擊率／攻擊速度）＋ 追加傷害。
 * 回血、回魔、擊殺回血、命中暈眩對擊殺時間無貢獻（MP 不是瓶頸，§ 44.10）。
 */
export const WEAPON_UNIQUE_OPTIONS: UniqueAffixType[] = UNIQUE_AFFIX_POOLS.weapon
  .filter(t => getUniqueAffixDefinition(t).trigger === 'passive');

/** 武器的一般詞綴條數（4 洞全滿）；其後再 1 條封印詞綴（`07-affix.md` § 7.1／§ 7.11.1） */
export const WEAPON_GENERAL_AFFIXES = 4;
export const QUALITY = 20;
/** 死神配裝的詞綴階級 */
export const BIS_AFFIX_TIER = 7;

/** 防具／飾品／副手的詞綴規劃：攻擊詞綴排名與手套的 T7 獨有詞綴（`affixLoadout.mts`） */
export interface SupportPlan {
  cn: ClassName;
  ranking: AffixType[];
  glovesUnique: UniqueAffixType | null;
}

export interface Loadout {
  label: string;
  /** 武器的 T7 獨有詞綴；非 T7 武器為 null */
  unique: UniqueAffixType | null;
  /** 武器的隨機技能（`07-affix-ability.md`）；所有參數取最佳端 */
  ability: Ability | null;
  weaponName: string;
  weapon: EquipmentInstance;
  gear: (EquipmentInstance | null)[];
}

// ---------------------------------------------------------------- BiS 自動選定（§ 44.5）

export type Template = (typeof EQUIPMENT_SEEDS)[number];

/** 缺件報告。找不到部位時累積在這裡，最後印出來 —— 不 throw（§ 44.9） */
export const MISSING: string[] = [];

export const ARMOR_SLOTS = ['helmet', 'chest', 'shirt', 'cloak', 'gloves', 'boots', 'belt', 'necklace', 'ring1'] as const;
export const OFFHAND_TYPES = new Set(['shield', 'magicBook', 'armGuard']);
/**
 * 各職業的主攻屬性。**妖精是敏捷** —— 弓走遠程公式，基礎攻擊力吃 AGI 加成
 * （`21-combat-formula.md` § 21.3）。盜賊的雙刀與鋼爪是近戰，維持力量。
 */
export const MAIN_STAT: Record<ClassName, keyof Attributes> = {
  knight: 'STR', elf: 'AGI', thief: 'STR', elementalist: 'INT', priest: 'INT', warrior: 'STR',
};

/** 防具路線依主攻屬性（`06-equipment-armor.md`：每部位每階布／輕／重各一件，不限職業） */
export const LINE_BY_MAIN_STAT: Partial<Record<keyof Attributes, string>> = { STR: 'heavy', AGI: 'light', INT: 'robe' };
/** 沒有路線的模板（武器、飾品、腰帶等）不受限 */
export const onLine = (cn: ClassName, t: Template) => !t.line || t.line === LINE_BY_MAIN_STAT[MAIN_STAT[cn]];

export function usableBy(t: Template, cn: ClassName): boolean {
  return !t.requiredClass || t.requiredClass.length === 0 || t.requiredClass.includes(cn);
}

/** 腰帶安定值 −1 不可強化；飾品 +8 封頂（§ 44.1）；其餘 +9 */
export function enhancementFor(slot: string): number {
  if (slot === 'belt') return 0;
  if (slot === 'necklace' || slot.startsWith('ring')) return 8;
  return 9;
}

/**
 * 元素刻印在模擬裡一律取「克制目標的元素」（`42-element-system.md` § 42.2）——
 * BiS 的前提是玩家挑得到最適合這場的裝備，刻印當然也挑克制的那一把。
 * 目標是暗屬性的百柱死神，因此刻印為光。
 */
export const BRAND_COUNTER: Record<string, string> = {
  wind: 'fire', earth: 'wind', ice: 'earth', fire: 'ice', dark: 'light', light: 'dark',
};
export const BIS_BRAND_ELEMENT = (BRAND_COUNTER[REAPER_SEED.element] ?? 'fire') as BrandElement;

/** `--erosion=max|mean`：侵蝕每跳傷害取完美 roll 或範圍期望值 */
export const EROSION_MODE = process.argv.find(a => a.startsWith('--erosion='))?.split('=')[1] ?? 'max';
if (!['max', 'mean', 'low'].includes(EROSION_MODE)) throw new Error(`未知的 --erosion=${EROSION_MODE}（可用：max, mean, low）`);
export function erosionRollValue(base: number): number {
  const max = Math.max(1, Math.floor(base));
  const min = Math.max(1, Math.floor(max / 2));
  if (EROSION_MODE === 'max') return max;
  if (EROSION_MODE === 'low') return min;
  return Math.max(1, Math.round((min + max) / 2));
}

export function instantiate(
  tpl: Template, enhancement: number, affixTypes: AffixType[], unique: UniqueAffixType | null = null, ability: Ability | null = null,
  mainStat: keyof Attributes = 'INT', affixTier: number = BIS_AFFIX_TIER,
): EquipmentInstance {
  const bonusAttributes = tpl.bonusAttributes;
  /*
   * 裝備魔攻的「點數 → 百分比」匯率調整（`magicAttackMult`）。
   *
   * `getBaseMagicAttack()` 是 `floor(威力 × (1 + Σ魔攻 / 100))`，把裝備上的
   * `magicAttack` 先乘上倍率，效果**等同**改那個 /100 的匯率，不必動 `combat.ts`。
   *
   * 但法杖／雙手法杖的強化那一份是 `getTotalMagicAttack()` 於執行期補的
   * `floor(強化/2)`，吃不到這裡的倍率 —— 因此把差額 `floor(強化/2) × (倍率−1)`
   * 一併塞進來，讓最終總和等於 `(基底 + 強化) × 倍率`。少了這段，
   * 匯率只套到一半，量出來的法系會低估。
   */
  const mult = RULES.magicAttackMult;
  // 與 `combat.ts` 的 `MAGIC_ATTACK_WEAPON_TYPES` 一致：魔導書是防具，強化不給魔攻
  const enhanceMagic = (tpl.type === 'staff' || tpl.type === 'twoHandStaff')
    ? Math.floor(enhancement / 2)
    : 0;
  // 法杖魔攻是 0.1 單位（§ 21.4），換算後保留小數一位
  const magicAttack = (tpl.magicAttack != null || enhanceMagic > 0)
    ? Math.round(((tpl.magicAttack ?? 0) * mult + enhanceMagic * (mult - 1)) * 10) / 10
    : tpl.magicAttack;
  return {
    ...tpl, bonusAttributes, magicAttack, templateId: tpl.id!, quality: QUALITY, enhancement,
    // 數值取所屬分類階級表的上限（`affixLoadout.mts`）；第 5 條為封印詞綴（§ 7.11.1）。
    // 侵蝕的每跳傷害：`--erosion=max` 取完美 roll，`--erosion=mean` 取範圍期望值。
    affixes: buildAffixes(tpl, affixTypes, affixTier, {
      element: BIS_BRAND_ELEMENT,
      erosionDamage: erosionRollValue(getWeaponBaseDamage(tpl)),
      mainStat,
      ...(affixTypes.length > WEAPON_GENERAL_AFFIXES ? { sealedIndex: WEAPON_GENERAL_AFFIXES } : {}),
    }),
    ...(unique ? { uniqueAffix: { type: unique, value: uniqueMax(unique) } } : {}),
    ...(ability ? { ability } : {}),
    ownerId: 1, equipped: true,
  } as EquipmentInstance;
}

/**
 * 木樁測試下，防具／飾品／副手對**輸出**的影響只有 `bonusAttributes` 與 `magicAttack`
 * ——它們沒有攻擊詞綴（§ 7.6），防禦與格擋在不還手的目標上不生效。
 * 各部位彼此獨立，因此逐部位取最佳即為全域最佳，不需要跨部位窮舉。
 */
export function scoreSupportPiece(t: Template, cn: ClassName): number {
  const main = t.bonusAttributes?.[MAIN_STAT[cn]] ?? 0;
  return main * 1000 + (t.magicAttack ?? 0) * 100 + (t.defense ?? 0);
}

export function pickSupport(cn: ClassName, pred: (t: Template) => boolean, what: string): Template | null {
  const pool = EQUIPMENT_SEEDS.filter(t => t.acquireType !== 'starter' && usableBy(t, cn) && pred(t));
  if (pool.length === 0) { MISSING.push(`${CLASS_NAMES_ZH[cn]} 缺 ${what}`); return null; }
  return pool.reduce((a, b) => (scoreSupportPiece(b, cn) > scoreSupportPiece(a, cn) ? b : a));
}

/** T7 防具的獨有詞綴（`affixLoadout.mts`）；非 T7 為 null */
export function armorUnique(tpl: Template, plan: SupportPlan): UniqueAffixType | null {
  if (tpl.tier !== 7) return null;
  const category = getAffixCategoryOf(tpl);
  return category === 'gloves' ? plan.glovesUnique : ARMOR_UNIQUE[category] ?? null;
}

/**
 * 防具與飾品（不含手部）：每件 2 條攻擊 ＋ 2 條生存（`affixLoadout.mts`）。
 * 防具限主攻屬性的路線；素質需求以遊戲的 `getFrozenGear` 判定，被凍結的件排除後重選，直到整套都生效。
 */
export function buildSupportGear(plan: SupportPlan, affixTier: number = BIS_AFFIX_TIER): EquipmentInstance[] {
  const { cn } = plan;
  const char = buildCharacter(cn);
  const effects = preCombatBuffs(cn);
  const excluded = new Set<string>();
  let out: EquipmentInstance[] = [];
  for (let guard = 0; guard < 50; guard++) {
    out = [];
    for (const slot of ARMOR_SLOTS) {
      const tpl = pickSupport(cn, t => t.slot === slot && onLine(cn, t) && !excluded.has(t.name), slot);
      if (!tpl) continue;
      // 同類 T7 獨有詞綴只有一件生效，由 getEffectiveGear() 去重（§ 7T.3）
      const make = () => instantiate(tpl, enhancementFor(slot), armorAffixTypes(getAffixCategoryOf(tpl), plan.ranking, cn),
        armorUnique(tpl, plan), null, MAIN_STAT[cn], affixTier);
      out.push(make());
      if (slot === 'ring1') out.push(make()); // 兩隻戒指
    }
    const frozen = getFrozenGear(char, effects, out);
    if (frozen.size === 0) break;
    for (const g of frozen) excluded.add(g.name);
  }
  return out;
}

/** 副手的詞綴：依副手池 2 攻 2 守 */
export function offhandAffixes(plan: SupportPlan): AffixType[] {
  return armorAffixTypes('offhand', plan.ranking, plan.cn);
}

/** 最佳副手：限主攻屬性的路線，且單獨穿上時素質需求滿足 */
export function bestOffhand(cn: ClassName): Template | null {
  const char = buildCharacter(cn);
  const effects = preCombatBuffs(cn);
  const wearable = (t: Template) => getFrozenGear(char, effects, [instantiate(t, 0, [])]).size === 0;
  return pickSupport(cn, t => OFFHAND_TYPES.has(t.type as string) && onLine(cn, t) && wearable(t), '副手');
}

const HANDS_ARG = process.argv.find(a => a.startsWith('--hands='))?.split('=')[1];

/** 候選手部組合：雙手武器，以及「單手武器 ＋ 該職業最佳副手」 */
export function handCombos(cn: ClassName): { label: string; weapon: Template; offhand: Template | null }[] {
  const weapons = EQUIPMENT_SEEDS.filter(t =>
    t.acquireType !== 'starter' && usableBy(t, cn)
    && t.smallMonsterDamage != null && !OFFHAND_TYPES.has(t.type as string));
  if (weapons.length === 0) { MISSING.push(`${CLASS_NAMES_ZH[cn]} 缺武器`); return []; }
  const off = bestOffhand(cn);
  const combos = weapons.map(w => w.isTwoHanded
    ? { label: `${w.name}+9（雙手）`, weapon: w, offhand: null }
    : { label: `${w.name}+9 ＋ ${off?.name ?? '空手'}`, weapon: w, offhand: off });
  // 戰士雙持：兩把同款單手武器（`21-combat-formula.md` § 21.3）
  if (cn === 'warrior') {
    combos.push(...weapons.filter(w => !w.isTwoHanded).map(w => ({ label: `${w.name}+9 ×2（雙持）`, weapon: w, offhand: w })));
  }
  // `--hands=dual|two|shield`：只留雙持／雙手武器／單手＋副手（對照用）
  if (HANDS_ARG === 'dual') return combos.filter(c => c.offhand && !OFFHAND_TYPES.has(c.offhand.type as string));
  if (HANDS_ARG === 'two') return combos.filter(c => c.weapon.isTwoHanded);
  if (HANDS_ARG === 'shield') return combos.filter(c => c.offhand && OFFHAND_TYPES.has(c.offhand.type as string));
  return combos;
}

export function buildLoadout(
  label: string,
  weapon: Template,
  offhand: Template | null,
  weaponAffixes: AffixType[],
  support: EquipmentInstance[],
  unique: UniqueAffixType | null,
  ability: Ability | null,
  plan: SupportPlan,
): Loadout {
  const w = instantiate(weapon, 9, weaponAffixes, unique, ability, MAIN_STAT[plan.cn]);
  const gear: (EquipmentInstance | null)[] = [w];
  if (offhand && !OFFHAND_TYPES.has(offhand.type as string)) {
    gear.push({ ...instantiate(offhand, 9, weaponAffixes, null, null, MAIN_STAT[plan.cn]), slot: 'leftHand' });
  } else if (offhand) gear.push(instantiate(offhand, 9, offhandAffixes(plan), null, null, MAIN_STAT[plan.cn]));
  gear.push(...support);
  return { label, unique, ability, weaponName: weapon.name, weapon: w, gear };
}

/** 套用素質需求凍結與獨有詞綴同類去重（`systems/gear.ts`），戰鬥一律吃這份 */
export function resolveLoadout(char: Character, effects: ActiveEffect[], loadout: Loadout): Loadout {
  const gear = getEffectiveGear(char, effects, loadout.gear);
  return { ...loadout, gear, weapon: gear[0] as EquipmentInstance };
}

/** 非 Lv.75 死神情境（`simulateArena.mts`）：角色、等級、目標怪物與有效 INT。省略時為 Lv.75 對百柱死神 */
export interface SimContext {
  character: Character;
  level: number;
  monster: MonsterInstance;
  effectiveInt: (gear: (EquipmentInstance | null)[]) => number;
}

// ---------------------------------------------------------------- Buff

/**
 * combat.ts 用 `Date.now() - startTime >= duration` 判定過期。
 * 模擬用虛擬時鐘，因此 buff 一律設為永不過期，由本檔自行 add/remove 控制生效期間。
 */
export function makeBuff(id: string, category: string, modifiers: StatModifier[]): ActiveEffect {
  return {
    id, sourceSkillId: id, sourceSkillName: id, category,
    type: 'buff', target: 'player', modifiers,
    startTime: 0, duration: Number.MAX_SAFE_INTEGER,
    tags: [], name: id, description: '',
  };
}

/** 掛在怪物身上的數值型 debuff（防禦下降詞綴、詛咒、護甲崩壞等），生效期間由本檔控制 */
/** 粗排（`proxyDps`）的目標 id：元素下降以怪物 id 查（§ 7.9） */
export const PROXY_TARGET_ID = 'proxy-target';

export function makeMonsterDebuff(id: string, category: string, modifiers: StatModifier[]): ActiveEffect {
  return {
    id, sourceSkillId: id, sourceSkillName: id, category,
    type: 'debuff', target: 'monster', targetIdx: 0, targetMonsterId: PROXY_TARGET_ID, modifiers,
    startTime: 0, duration: Number.MAX_SAFE_INTEGER,
    tags: [], name: id, description: '',
  };
}

// ---------------------------------------------------------------- 技能盤點

/** § 44.1 的角色等級 */
/** 角色等級；`--level=N` 改用其他等級（§ 44.4 預設 Lv.75） */
export const CHAR_LEVEL = Number(process.argv.find(a => a.startsWith('--level='))?.split('=')[1]) || 75;
/** § 44.1：持續時間達此值的 buff 視為戰前開好，不佔戰鬥中的行動 */
export const PRECOMBAT_MIN_DURATION_MS = 300_000;
/** 只影響承傷的屬性：木樁不還手，這些 modifier 對輸出沒有作用 */
export const DEFENSIVE_STATS = new Set(['defense', 'damageReduction', 'shield_absorb', 'evasion', 'mana_shield']);
/** 怪物 debuff 中會改變玩家輸出的屬性（防禦 → 減傷，`21-combat-formula.md` § 21.16） */
export const OUTPUT_MONSTER_DEBUFF_STATS = new Set(['defense']);
export const SPEED_CATEGORY = 'speed';
export const SPEED_POTION_NAME = '綠色藥水';

export type SkillDef = Omit<Skill, 'lastUsedAt'>;

/**
 * 技能在模擬中的處理方式：
 * 加速來源／戰前開好／進輪替／被同類覆蓋／木樁量不到／超出學習上限
 */
export type SkillHandling = 'speed' | 'precombat' | 'rotation' | 'sustain' | 'superseded' | 'unmeasurable' | 'over_budget';

export const HANDLING_LABEL: Record<SkillHandling, string> = {
  speed: '加速來源', precombat: '戰前', rotation: '輪替', sustain: '續航（不佔行動）', superseded: '同類覆蓋',
  unmeasurable: '量不到', over_budget: '超出學習上限',
};

export interface SkillPlanItem {
  skill: SkillDef;
  isBasicMagic: boolean;
  source: string;
  handling: SkillHandling;
  note: string;
}

/** 普攻命中觸發的 DoT（淬毒） */
export interface OnHitDot { category: string; percent: number; interval: number; duration: number }

export interface ClassSkillPlan {
  items: SkillPlanItem[];
  precombat: ActiveEffect[];
  speed: { name: string; effect: ActiveEffect };
  rotation: SkillPlanItem[];
  onHitDot: OnHitDot | null;
  /** 戰前 buff 與加速技能（由 `preCombatBuffs`／`speedBuff` 依裝備解析） */
  precombatSkills: SkillDef[];
  speedSkill: SkillDef | null;
  /** 模擬星盤配點（§ 44.2） */
  starChart: string[];
}

export const hasOutputModifier = (mods: StatModifier[] | undefined) => !!mods?.some(m => !DEFENSIVE_STATS.has(m.stat));

/** 攻擊技能附帶的 debuff 是否會降低怪物防禦（會的話照實模擬） */
export function lowersMonsterDefense(s: SkillDef): boolean {
  const d = s.applyDebuff;
  return !!d && !d.stun && !!d.modifiers?.some(m => OUTPUT_MONSTER_DEBUFF_STATS.has(m.stat) && m.value < 0);
}

export const speedPercentOf = (s: SkillDef) =>
  s.buffModifiers?.find(m => m.stat === 'attack_speed')?.value ?? 0;

/** buff／治療類技能在木樁上量不到的原因；量得到時回 null */
export function unmeasurableReason(s: SkillDef): string | null {
  if (s.type === 'heal') return '治療，木樁不還手';
  if (s.type === 'passive') return '被動（閃避反擊），木樁不還手';
  if (s.evadeCharges) return '絕對迴避，木樁不還手';
  if (s.type !== 'buff') return null;
  if (s.invincible) return '無敵，木樁不還手';
  if (s.cleanse) return '淨化，木樁不施加負面狀態';
  if (s.onHitDebuff) return null;
  if (!hasOutputModifier(s.buffModifiers)) return '只影響承傷，木樁不還手';
  return null;
}

/** 攻擊技能的附帶效果在模擬中如何處理 */
export function attackSideNote(s: SkillDef): string {
  const notes: string[] = [];
  const d = s.applyDebuff;
  if (d) {
    if (d.dotDamagePercent || d.dotDamage) notes.push(`${d.name} DoT 照實模擬`);
    else if (lowersMonsterDefense(s)) notes.push(`${d.name}（${d.description}）照實模擬`);
    else notes.push(`${d.name}量不到（目標不還手）`);
  }
  if (s.selfBuff?.scaleByMissingHp) notes.push('殘血加成依模擬中的 HP（自扣 HP 的技能會壓低）');
  if (s.randomHits) notes.push(`單一目標時 ${s.randomHits} 下全中`);
  if (s.selfHpCostPercent) notes.push(`自扣有效最大 HP ${s.selfHpCostPercent}%`);
  if (s.dotOnly) notes.push('只上毒，不造成直接傷害');
  if (s.dash || s.retreat) notes.push('位移量不到（木樁不動）');
  if (s.selfBuff?.modifiers?.length) notes.push(`${s.selfBuff.name}自身增益照實模擬`);
  if (s.lifestealPercent) notes.push('吸血量不到');
  if (s.mpDrainRatio) notes.push('回魔技，MP 低於 30% 才放');
  if (s.requiredWeaponType) notes.push(`需裝備${s.requiredWeaponType}`);
  return notes.join('；');
}

export function classifySkill(s: SkillDef, isBasicMagic: boolean, source: string): SkillPlanItem {
  const item = (handling: SkillHandling, note: string): SkillPlanItem => ({ skill: s, isBasicMagic, source, handling, note });
  if (s.type === 'buff' && s.buffCategory === SPEED_CATEGORY) return item('speed', `攻速 +${speedPercentOf(s)}%`);
  if (s.mpRestorePercent) {
    return item('sustain', `MP 低於 ${100 - s.mpRestorePercent}% 時扣 HP ${s.selfHpCostPercent ?? 0}% 換 MP ${s.mpRestorePercent}%，不佔行動`);
  }
  const reason = unmeasurableReason(s);
  if (reason) return item('unmeasurable', reason);
  if (s.type === 'buff') {
    if ((s.buffDuration ?? 0) >= PRECOMBAT_MIN_DURATION_MS) {
      return item('precombat', s.onHitDebuff ? `普攻命中觸發${s.onHitDebuff.name}（${s.onHitDebuff.description}）` : (s.buffEffect ?? ''));
    }
    return item('rotation', `短效 buff（${s.buffEffect ?? ''}，${(s.buffDuration ?? 0) / 1000}s）`);
  }
  return item('rotation', attackSideNote(s));
}

/** 學習上限超出時的保留順序：加速 → 戰前 → 降防 → 其餘依技能攻擊力 */
export function learnPriority(i: SkillPlanItem): number {
  if (i.handling === 'speed') return 0;
  if (i.handling === 'precombat' || i.handling === 'sustain') return 1;
  if (i.handling === 'rotation' && lowersMonsterDefense(i.skill)) return 2;
  if (i.handling === 'rotation') return 3 + 1 / (1 + i.skill.power);
  return 5;
}

/**
 * 該職業在 `level` 學得到的所有技能及其處理方式。
 * 基礎魔法可學等級與學習數上限讀 `skillRestrictions.ts`；同 category 的戰前 buff 只留等級最高者。
 */
export function buildSkillPlan(className: ClassName, level: number = CHAR_LEVEL): ClassSkillPlan {
  const items: SkillPlanItem[] = [];
  for (const cs of CLASS_SKILLS) {
    if (cs.className !== className || cs.requiredLevel > level) continue;
    items.push(classifySkill(cs.skill, false, `職業 ${cs.classLevel} 級`));
  }
  const maxBasicLevel = getLearnableMaxLevel(className, level);
  const basics = SKILL_CATALOG
    .filter(s => s.level <= maxBasicLevel)
    .map(s => classifySkill(s, true, `基礎 ${s.level} 級`))
    .sort((a, b) => learnPriority(a) - learnPriority(b));
  const basicBudget = CLASS_MAGIC_RESTRICTIONS[className].maxSkills;
  basics.forEach((b, i) => {
    if (i >= basicBudget) { b.handling = 'over_budget'; b.note = `學習上限 ${basicBudget} 個`; }
  });
  items.push(...basics);

  const winners = new Map<string, SkillPlanItem>();
  for (const i of items.filter(x => x.handling === 'precombat')) {
    const category = i.skill.buffCategory ?? i.skill.id;
    const cur = winners.get(category);
    if (!cur || i.skill.level > cur.skill.level) winners.set(category, i);
  }
  for (const i of items.filter(x => x.handling === 'precombat')) {
    const winner = winners.get(i.skill.buffCategory ?? i.skill.id)!;
    if (winner !== i) { i.handling = 'superseded'; i.note = `被${winner.skill.name}覆蓋（同 category）`; }
  }

  const starChart = planStarChart(className, level, items);
  applySupportScale(className, starChart);
  const owner = { className, starChart };
  const resolved = (sk: SkillDef): SkillDef => resolveSkill({ ...sk, lastUsedAt: 0 } as Skill, [], owner);

  const speedSkills = items.filter(x => x.handling === 'speed')
    .sort((a, b) => speedPercentOf(resolved(b.skill)) - speedPercentOf(resolved(a.skill)));
  const bestSpeedSkill = speedSkills[0];
  const useSkillSpeed = !!bestSpeedSkill && speedPercentOf(resolved(bestSpeedSkill.skill)) >= SPEED_POTION_ATTACK_SPEED_PERCENT;
  for (const s of speedSkills) {
    if (!useSkillSpeed || s !== bestSpeedSkill) {
      s.handling = 'superseded';
      s.note = `被${useSkillSpeed ? bestSpeedSkill.skill.name : SPEED_POTION_NAME}覆蓋（同 category）`;
    }
  }
  const speed = useSkillSpeed
    ? { name: bestSpeedSkill.skill.name, effect: makeBuff(bestSpeedSkill.skill.name, SPEED_CATEGORY, resolved(bestSpeedSkill.skill).buffModifiers!) }
    : { name: SPEED_POTION_NAME, effect: makeBuff(SPEED_POTION_NAME, SPEED_CATEGORY, [{ stat: 'attack_speed', value: SPEED_POTION_ATTACK_SPEED_PERCENT, isPercent: true }]) };

  const precombatItems = items.filter(x => x.handling === 'precombat');
  const precombat = precombatItems.map(i => makeBuff(i.skill.name, i.skill.buffCategory ?? i.skill.id, resolved(i.skill).buffModifiers ?? []));
  const poisonSkill = precombatItems.find(i => i.skill.onHitDebuff?.dotDamagePercent)?.skill;
  const poison = poisonSkill ? resolved(poisonSkill).onHitDebuff : undefined;
  const onHitDot = poison
    ? { category: poison.category, percent: poison.dotDamagePercent!, interval: poison.dotInterval ?? DOT_TICK_MS, duration: poison.dotDuration ?? 5000 }
    : null;

  // 短效 buff 由等級高者先放（強化冷卻縮減先於冷卻縮減）；校準對 buff 之間維持這個順序
  const rotationItems = items.filter(x => x.handling === 'rotation');
  const rotation = [
    ...rotationItems.filter(x => x.skill.type === 'buff').sort((a, b) => b.skill.level - a.skill.level),
    ...rotationItems.filter(x => x.skill.type !== 'buff'),
  ];

  return {
    items, precombat, speed, rotation, onHitDot, starChart,
    precombatSkills: precombatItems.map(i => i.skill), speedSkill: useSkillSpeed ? bestSpeedSkill.skill : null,
  };
}

/** 續航類職業技能（`sustain-first` 先點）：治療、回魔、護盾、減傷、回血 */
const SUSTAIN_STATS = new Set(['mp_regen', 'mp_regen_max_percent', 'hp_regen', 'damageReduction', 'shield_absorb', 'defense']);
export function isSustainSkill(s: SkillDef): boolean {
  return s.type === 'heal' || !!s.mpRestorePercent || !!s.shieldPower || !!s.evadeCharges || !!s.invincible
    || !!s.buffModifiers?.some(m => SUSTAIN_STATS.has(m.stat)) || s.buffCategory === 'mana-shield';
}

/** 星盤配點的目標：實際用到的職業技能（攻擊技依威力 → 輪替 buff → 其餘） */
/** 分析用：直接指定星盤節點（`analyzeStarMarginal.mts`） */
const STAR_OVERRIDE = new Map<ClassName, string[]>();
/** `--star-line=rage`（全職業）或 `--star-line=warrior:rage,knight:branch`：職業技能走哪條線；省略為原支 */
const STAR_LINE_ARG = process.argv.find(a => a.startsWith('--star-line='))?.split('=')[1];
const starLineOf = (className: ClassName): StarSkillLine | undefined => (STAR_LINE_ARG?.includes(':')
  ? new Map(STAR_LINE_ARG.split(',').map(kv => kv.split(':') as [ClassName, StarSkillLine])).get(className)
  : STAR_LINE_ARG as StarSkillLine | undefined);
/** `--star-require=warrior-dual-strike,...`：先點到的節點（命星等貪婪配點不會點的） */
const STAR_REQUIRE_ARG = process.argv.find(a => a.startsWith('--star-require='))?.split('=')[1]?.split(',') ?? [];
export function setStarOverride(className: ClassName, chart: string[] | null): void {
  if (chart) STAR_OVERRIDE.set(className, chart); else STAR_OVERRIDE.delete(className);
}

function planStarChart(className: ClassName, level: number, items: SkillPlanItem[]): string[] {
  const override = STAR_OVERRIDE.get(className);
  if (override) return override;
  const used = items.filter(i => i.handling !== 'over_budget' && i.handling !== 'superseded');
  const group = (i: SkillPlanItem) => (i.handling === 'rotation' && i.skill.type === 'attack' ? 'attack'
    : i.handling === 'rotation' ? 'buff' : 'other') as 'attack' | 'buff' | 'other';
  const skills: StarTarget[] = used.filter(i => !i.isBasicMagic)
    .sort((a, b) => (b.skill.power ?? 0) - (a.skill.power ?? 0))
    .map(i => ({ skill: i.skill.id, group: group(i), sustain: isSustainSkill(i.skill) }));
  const caster = className === 'elementalist' || className === 'priest';
  return simStarChart({
    className, level, targets: skills, mainStat: MAIN_STAT[className],
    offenseKey: caster ? 'matkPct' : 'atkPct', policy: starPolicyOf(className),
    required: [...(className === 'warrior' ? ['warrior-dual'] : []), ...STAR_REQUIRE_ARG.filter(id => id.startsWith(`${className}-`))],
    line: starLineOf(className),
  });
}

export const SKILL_PLANS = new Map<string, ClassSkillPlan>();
export function getSkillPlan(className: ClassName, level: number = CHAR_LEVEL): ClassSkillPlan {
  const key = `${className}@${level}@${starPolicyOf(className)}@${STAR_OVERRIDE.get(className)?.join('|') ?? ''}`;
  let plan = SKILL_PLANS.get(key);
  if (!plan) { plan = buildSkillPlan(className, level); SKILL_PLANS.set(key, plan); }
  applySupportScale(className, plan.starChart);
  return plan;
}

/**
 * 戰前開好的長效 buff（每次回傳新陣列，呼叫端可自由 push）。
 * `gear` 給實際裝備時依武器／飾品的隨機技能解析（淬毒強化、精神匯聚強化等，`07-affix-ability.md` § 7S.5）；
 * 精神匯聚強化的「下一次攻擊技能」加成在開戰時掛一次
 */
export function preCombatBuffs(className: ClassName, level: number = CHAR_LEVEL, gear: readonly (EquipmentInstance | null)[] = []): ActiveEffect[] {
  const plan = getSkillPlan(className, level);
  const owner = { className, starChart: plan.starChart };
  let effects: ActiveEffect[] = [];
  for (const raw of plan.precombatSkills) {
    const s = resolveSkill({ ...raw, lastUsedAt: 0 } as Skill, gear as EquipmentInstance[], owner);
    effects.push(makeBuff(s.name, s.buffCategory ?? s.id, s.buffModifiers ?? []));
    effects = withNextAttackBonus(effects, s, 0);
  }
  return effects;
}

/** 加速來源（技能依裝備解析，學不到或不如綠色藥水時為綠色藥水） */
export function speedBuff(className: ClassName, level: number = CHAR_LEVEL, gear: readonly (EquipmentInstance | null)[] = []): ActiveEffect {
  const plan = getSkillPlan(className, level);
  if (!plan.speedSkill) return plan.speed.effect;
  const s = resolveSkill({ ...plan.speedSkill, lastUsedAt: 0 } as Skill, gear as EquipmentInstance[], { className, starChart: plan.starChart });
  return makeBuff(s.name, SPEED_CATEGORY, s.buffModifiers ?? []);
}

// ---------------------------------------------------------------- 輪替

export type ActionKind = 'normal' | 'magic_skill' | 'physical_skill' | 'self_buff';

export interface RotationEntry {
  id: string;
  name: string;
  kind: ActionKind;
  /** magic_skill 用 */
  power?: number;
  element?: string;
  ignoreDefensePercent?: number;
  /** physical_skill（三連射）用 */
  hits?: number;
  /** § 21.4a 物理快照技能（盾擊／裂傷斬／挑釁怒吼）：基礎魔攻 + 基礎物理傷害 */
  physicalSnapshot?: boolean;
  /** § 99.1 第 6 條：【需裝備弓】是實際限制，配裝不符時整招不可用 */
  requiredWeaponType?: string;
  /** 冷卻（ms，未套 CDR） */
  cooldown: number;
  /** 星盤技能等級的物理倍率（三連射、物理快照技能） */
  physicalScale?: number;
  /** 必定爆擊（致命一擊） */
  guaranteedCrit?: boolean;
  /** MP 消耗（`canUseSkill` 會擋） */
  mpCost: number;
  /** 回復等同最終傷害的 MP（魔力奪取 = 1） */
  mpDrainRatio?: number;
  /** 單一目標時連打幾下（血濺咒殺的隨機多擊全落在死神身上） */
  randomHits?: number;
  /** 只上 DoT，不造成直接傷害（冰霧） */
  dotOnly?: boolean;
  /** 隨機技能：直接傷害 ×(1 + X%)（魔力奪取／元素風暴強化） */
  abilityDamagePercent?: number;
  /** 隨機技能：DoT 一次打出 N 跳（冰霧強化），每跳 = 基礎物理傷害 × percent */
  instantDot?: { percent: number; ticks: number };
  /** 隨機技能：施放後下一次攻擊技能 +X%（精神匯聚強化，self_buff 用） */
  nextAttackBonusPercent?: number;
  /** 自扣有效最大 HP 的百分比（血濺咒殺），最低留 1 */
  selfHpCostPercent?: number;
  /** 施放後給自己的 buff（背刺）；`scaleByMissingHp` 依當下殘血決定加成（復仇之刃） */
  selfBuff?: {
    category: string; modifiers: StatModifier[]; duration: number;
    scaleByMissingHp?: { stat: string; maxPercent: number };
  };
  /** 施放後給怪的 DoT（裂傷斬流血），比例乘 calculateBasePhysicalDamage */
  dot?: { category: string; percent: number; interval: number; duration: number };
  /** 命中後給怪的降防 debuff（詛咒／護甲崩壞／極冰封印），同 category 覆蓋並刷新 */
  debuff?: { category: string; modifiers: StatModifier[]; duration: number };
  /** 校準結果：直接傷害本身就勝過普攻，debuff 還掛著時照樣施放 */
  debuffRecast?: boolean;
  /** 校準結果：價值全在降防（直接傷害不如普攻），由 runScenario 試算放與不放 */
  debuffOnly?: boolean;
  /** 純 buff 類（元素增幅／強化冷卻縮減） */
  buff?: { category: string; modifiers: StatModifier[]; duration: number };
  /** true = 基礎魔法，false = 職業魔法（決定套用哪個威力倍率） */
  isBasicMagic?: boolean;
}

/** § 99.1 第 6 條：配裝是否滿足技能的武器需求 */
export function meetsWeaponRequirement(e: RotationEntry, loadout: Loadout): boolean {
  return !e.requiredWeaponType || loadout.weapon?.type === e.requiredWeaponType;
}

export function magicEntry(s: SkillDef, isBasicMagic = false): RotationEntry {
  return {
    id: s.id, name: s.name, kind: 'magic_skill', isBasicMagic,
    power: s.power, element: s.element, physicalSnapshot: s.physicalSnapshot,
    requiredWeaponType: s.requiredWeaponType,
    ignoreDefensePercent: s.ignoreDefensePercent ?? 0,
    cooldown: s.cooldown,
    physicalScale: s.physicalScale,
    guaranteedCrit: s.guaranteedCrit,
    mpCost: s.mpCost,
    mpDrainRatio: s.mpDrainRatio,
    randomHits: s.randomHits,
    dotOnly: s.dotOnly,
    selfHpCostPercent: s.selfHpCostPercent,
  };
}

/** 盤點結果中「輪替」的技能 → 輪替項目。DoT／降防／自身增益一律讀技能定義（§ 44.9） */
export function toRotationEntry(item: SkillPlanItem, weapon: EquipmentInstance, className: ClassName, starChart: string[]): RotationEntry {
  // 星盤冷卻 → 武器隨機技能（`07-affix-ability.md` § 7S.5）→ 星盤等級，同遊戲施放（`skillStar.ts`）
  const s = resolveSkill({ ...item.skill, lastUsedAt: 0 } as Skill, [weapon], { className, starChart });
  if (s.type === 'buff') {
    return {
      id: s.id, name: s.name, kind: 'self_buff', cooldown: s.cooldown, mpCost: s.mpCost,
      buff: { category: s.buffCategory ?? s.id, duration: s.buffDuration!, modifiers: s.buffModifiers! },
      ...(s.nextAttackBonusPercent ? { nextAttackBonusPercent: s.nextAttackBonusPercent } : {}),
    };
  }
  if (s.hits && (s.hits > 1 || !s.power)) {
    return {
      id: s.id, name: s.name, kind: 'physical_skill', hits: s.hits, cooldown: s.cooldown, mpCost: s.mpCost, physicalScale: s.physicalScale,
      requiredWeaponType: s.requiredWeaponType, ignoreDefensePercent: s.ignoreDefensePercent ?? 0,
    };
  }
  const e = magicEntry(s, item.isBasicMagic);
  if (s.abilityDamagePercent) e.abilityDamagePercent = s.abilityDamagePercent;
  const d = s.applyDebuff;
  if (s.instantDotTicks && d?.dotDamagePercent) {
    e.instantDot = { percent: d.dotDamagePercent, ticks: s.instantDotTicks };
  } else if (d?.dotDamagePercent) {
    e.dot = {
      category: d.category,
      percent: resolveDotDamagePercent(d, weapon.isTwoHanded)!,
      interval: d.dotInterval ?? DOT_TICK_MS,
      duration: d.dotDuration ?? 5000,
    };
  } else if (d && lowersMonsterDefense(s) && !NO_SKILL_DEBUFF) {
    e.debuff = { category: d.category, modifiers: d.modifiers!, duration: d.duration! };
  }
  if (s.selfBuff?.modifiers?.length || s.selfBuff?.scaleByMissingHp) {
    e.selfBuff = {
      category: s.selfBuff.category, modifiers: s.selfBuff.modifiers ?? [], duration: s.selfBuff.duration,
      scaleByMissingHp: s.selfBuff.scaleByMissingHp,
    };
  }
  return e;
}

export function buildRotation(className: ClassName, weapon: EquipmentInstance, level: number = CHAR_LEVEL): RotationEntry[] {
  const plan = getSkillPlan(className, level);
  return plan.rotation.map(i => toRotationEntry(i, weapon, className, plan.starChart));
}

/** 武器隨機技能的候選（該職業可指定的武器技能），參數一律取最佳端（§ 44.1） */
export function abilityOptions(className: ClassName, weapon: Template): (Ability | null)[] {
  const types = getCraftAbilityOptions(weapon, className);
  return [null, ...types.map(type => bestAbility(type, weapon))];
}

export function bestAbility(type: AbilityType, weapon: Template): Ability {
  const params: Record<string, number> = {};
  for (const p of getAbilityDefinition(type)!.params) {
    const [, max] = resolveParamRange(p, weapon);
    params[p.key] = p.lowerIsBetter ? p.min : max;
  }
  return { type, params };
}

export const abilityLabel = (a: Ability | null) => (a ? `｜(技)${formatAbilityDisplay(a)}` : '');

// ---------------------------------------------------------------- 校準

export const CALIBRATION_SAMPLES = 20_000;

export interface ActionScore { name: string; avg: number; note: string }

/**
 * 先量測每個候選動作的「單次期望傷害」，把**打不贏普通攻擊**的技能剔除，再依期望值排序。
 * 因為一個攻擊 tick 只能做一件事（`playerCombatFSM.ts:96-99`），放一招比普攻弱的技能是淨損失。
 */
export function calibrate(
  char: Character,
  loadout: Loadout,
  allEntries: RotationEntry[],
  effects: ActiveEffect[],
  effInt: number,
  seed: number,
  monster: MonsterInstance = makeReaper(),
): { order: RotationEntry[]; scores: ActionScore[] } {
  // § 99.1 第 6 條：requiredWeaponType 是實際限制（scriptRunner 的 meetsWeaponRequirement 會擋），
  // 配裝不帶弓時三連射／穿透箭雨整招不可用，不可讓它們照樣進校準。
  const rotation = allEntries.filter(e => meetsWeaponRequirement(e, loadout));
  const scores: ActionScore[] = [];
  let normalAvg = 0;

  withSeed(seed, () => {
    let sum = 0;
    for (let i = 0; i < CALIBRATION_SAMPLES; i++) {
      const r = calculatePlayerAttack(char, loadout.weapon, monster, loadout.gear, effects, 0);
      sum += r.hit ? r.damage : 0;
    }
    normalAvg = sum / CALIBRATION_SAMPLES;
    scores.push({ name: '普通攻擊', avg: normalAvg, note: '基準' });

    for (const e of rotation) {
      if (e.kind === 'self_buff') {
        scores.push({ name: e.name, avg: Number.POSITIVE_INFINITY, note: '純增益，一律保留' });
        continue;
      }
      let s = 0;
      for (let i = 0; i < CALIBRATION_SAMPLES; i++) {
        if (e.kind === 'physical_skill') {
          const fire = hasActiveFireEnchant(effects);
          for (let h = 0; h < (e.hits ?? 1); h++) {
            const r = calculatePhysicalSkillHit(char, loadout.weapon, monster, loadout.gear, fire, e.name, effects, 0, e.ignoreDefensePercent ?? 0, undefined, e.physicalScale);
            s += r.hit ? r.damage : 0;
          }
        } else if (e.physicalSnapshot) {
          const r = calculatePhysicalSnapshotSkill(char, ruledSkillPower(e, effInt, char.className), e.element!, loadout.weapon, monster, loadout.gear, e.name, effects, 0, e.ignoreDefensePercent ?? 0, undefined, e.physicalScale, e.guaranteedCrit);
          s += r.damage;
        } else if (!e.dotOnly) {
          for (let h = 0; h < (e.randomHits ?? 1); h++) {
            const r = calculateSkillAttack(char, ruledSkillPower(e, effInt, char.className), e.element!, monster, loadout.gear, e.name, effects, 0, e.ignoreDefensePercent ?? 0);
            s += r.damage;
          }
        }
      }
      let avg = s / CALIBRATION_SAMPLES;
      let note = '';
      if (e.debuff) {
        // 降防的價值 = 掛載期間每次普攻的增傷 × 期間內的行動數；直接傷害本身勝過普攻時，掛著也照放
        const debuffed = [...effects, makeMonsterDebuff(e.name, e.debuff.category, e.debuff.modifiers)];
        let sd = 0;
        for (let i = 0; i < CALIBRATION_SAMPLES; i++) {
          const r = calculatePlayerAttack(char, loadout.weapon, monster, loadout.gear, debuffed, 0);
          sd += r.hit ? r.damage : 0;
        }
        const gainPerAction = sd / CALIBRATION_SAMPLES - normalAvg;
        const actions = Math.floor(e.debuff.duration / getPlayerAttackInterval(loadout.gear, effects));
        e.debuffRecast = avg > normalAvg;
        e.debuffOnly = !e.debuffRecast;
        note = `直接 ${avg.toFixed(1)}＋降防 ${gainPerAction.toFixed(1)}×${actions}`;
        avg += gainPerAction * actions;
      }
      if (e.dot) {
        // DoT 直接扣血、不吃防禦（PixiGame.tsx:610），快照制
        const base = calculateBasePhysicalDamage(char, loadout.weapon, loadout.gear, effects);
        const tick = Math.max(1, Math.floor(base * e.dot.percent));
        const ticks = Math.floor(e.dot.duration / e.dot.interval);
        avg += tick * ticks;
        note = `含 DoT ${tick}×${ticks}`;
      }
      scores.push({ name: e.name, avg, note });
    }
  });

  const scoreOf = new Map(scores.map(s => [s.name, s.avg]));
  const order = rotation
    // 回魔技（魔力奪取）**不以單次傷害評價** —— 它的價值是續戰資源，
    // 用傷害門檻篩會把它整個踢掉，模擬就永遠不回魔、再回報「MP 見底」。
    // 它排在傷害技之後，且只在 MP 低於門檻時才會被選中（見 simulateOnce）。
    .filter(e => e.kind === 'self_buff' || e.mpDrainRatio != null || (scoreOf.get(e.name) ?? 0) > normalAvg)
    .sort((a, b) => {
      if (a.mpDrainRatio != null && b.mpDrainRatio == null) return 1;
      if (b.mpDrainRatio != null && a.mpDrainRatio == null) return -1;
      if (a.kind === 'self_buff' && b.kind !== 'self_buff') return -1;
      if (b.kind === 'self_buff' && a.kind !== 'self_buff') return 1;
      if (a.kind === 'self_buff' && b.kind === 'self_buff') return 0;
      return (scoreOf.get(b.name) ?? 0) - (scoreOf.get(a.name) ?? 0);
    });

  // 每招技能佔一格戰鬥天賦（`51-auto-talent.md` § 51.3.4 同類型最多 TALENT_INSTALL_MAX 格）；回魔技保留一格
  const drain = order.filter(e => e.mpDrainRatio != null);
  const capped = [
    ...order.filter(e => e.mpDrainRatio == null).slice(0, TALENT_INSTALL_MAX - drain.length),
    ...drain,
  ];

  return { order: capped, scores: scores.sort((a, b) => b.avg - a.avg) };
}


export function percentile(sorted: number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
}

/** 有效最大 MP（`maxHpMp.ts`） */
export function effectiveMaxMp(char: Character, gear: (EquipmentInstance | null)[]): number {
  return getMaxMp(char, gear);
}

/** 有效最大 HP（`maxHpMp.ts`） */
export function effectiveMaxHp(char: Character, gear: (EquipmentInstance | null)[]): number {
  return getMaxHp(char, gear);
}

// ---------------------------------------------------------------- BiS 搜尋

/**
 * § 7.6 武器詞綴池中有輸出價值的 8 種（命中下降只影響怪打人，不列入）。
 * T7 單件最多 4 條一般詞綴 ＋ 1 條封印詞綴，互不重複 → C(8,5) = 56 組
 */
export const WEAPON_AFFIX_POOL: AffixType[] = WEAPON_OFFENSE_AFFIXES;
/** 粗排用的取樣數（全模擬另有 RUNS） */
export let PROXY_SAMPLES = 600;

/** 粗排取樣數。實戰腳本只取第一名配裝，可用較少取樣換時間 */
export function setProxySamples(n: number): void {
  PROXY_SAMPLES = n;
}
/**
 * 粗排後進入下一階段的組合數。可用 `--top=<n>` 放大。
 */
export const TOP_N_ARG = Number(process.argv.find(a => a.startsWith('--top='))?.split('=')[1]);
export const TOP_HANDS = Number.isFinite(TOP_N_ARG) && TOP_N_ARG > 0 ? TOP_N_ARG : 20;
export const TOP_FINAL = TOP_HANDS;

/** 手部排名用的起始武器詞綴（之後窮舉 `WEAPON_AFFIX_POOL`）。法系的普攻與爆擊幾乎無用，以降防與元素下降為主 */
export const SEED_AFFIXES: Record<ClassName, AffixType[]> = {
  knight: ['attack_power', 'crit_damage', 'attack_speed', 'element_brand', 'defense_down'],
  elf: ['attack_power', 'crit_damage', 'attack_speed', 'element_brand', 'defense_down'],
  thief: ['attack_power', 'crit_damage', 'attack_speed', 'element_brand', 'defense_down'],
  elementalist: ['element_down', 'defense_down', 'element_erosion', 'attack_power', 'element_brand'],
  priest: ['element_down', 'defense_down', 'element_erosion', 'attack_power', 'element_brand'],
  warrior: ['attack_power', 'crit_damage', 'attack_speed', 'element_brand', 'defense_down'],
};

/** 所有子集合（含空集合） */
export function chooseAll<T>(arr: T[]): T[][] {
  return arr.reduce<T[][]>((acc, x) => acc.concat(acc.map(sub => [...sub, x])), [[]]);
}

export function chooseK<T>(arr: T[], k: number, from = 0): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  for (let i = from; i <= arr.length - k; i++) {
    for (const rest of chooseK(arr, k - 1, i + 1)) out.push([arr[i], ...rest]);
  }
  return out;
}

/** 武器的獨有詞綴候選：T7 武器逐一試 `WEAPON_UNIQUE_OPTIONS`，其餘不帶 */
export function uniqueOptions(weapon: Template): (UniqueAffixType | null)[] {
  return weapon.tier === 7 ? WEAPON_UNIQUE_OPTIONS : [null];
}

export const uniqueLabel = (u: UniqueAffixType | null) => (u ? `｜(獨)${u}` : '');

/**
 * 粗排指標：**輪替加權的每次行動期望傷害 ÷ 攻擊間隔**，少量取樣。
 * 技能依「攻擊間隔 ÷ 冷卻（含減CD）」取代普攻的比例；不計 MP 與自身 buff 的行動佔用，
 * 精確排序由前 K 名的全模擬決定。
 */
export function proxyDps(
  className: ClassName, rawLoadout: Loadout, seed: number, ctx?: SimContext,
  /** 只算普攻（普攻擴散的邊際估計用） */
  opts: { normalOnly?: boolean } = {},
): number {
  const char = ctx?.character ?? buildCharacter(className);
  const effects = preCombatBuffs(className, ctx?.level, rawLoadout.gear);
  const loadout = resolveLoadout(char, effects, rawLoadout);
  const effInt = ctx ? ctx.effectiveInt(loadout.gear) : designEffectiveInt(className, loadout.gear);
  const monster = ctx?.monster ?? makeReaper();
  const rotation = buildRotation(className, loadout.weapon, ctx?.level);
  // 隨機技能（`07-affix-ability.md` § 7S.5）的期望值
  const ability = loadout.weapon.ability;
  const bonusPerHit = ability?.type === 'bonus_damage' ? ability.params.chance / 100 * ability.params.damage : 0;

  const intervalMs = getPlayerAttackInterval(loadout.gear, effects);
  const cdr = Math.min(COOLDOWN_REDUCTION_CAP, getCombatBonuses(loadout.gear, effects).cooldown_reduction + starStat(char, 'cdrPct') + intCooldownReduction(effInt));
  const normalRolls = expectedHitCount(loadout.weapon);

  /**
   * 輪替加權的每次行動期望傷害。普攻為底，每招技能依「冷卻內可施放的比例」取代普攻，
   * 依增益大小貪婪分配行動數；`rolls` 為每次行動平均的防禦下降判定次數。
   */
  function rotationAction(fx: ActiveEffect[]): { damage: number; rolls: number } {
    let normal = 0;
    const skills: { damage: number; cooldownMs: number }[] = [];
    withSeed(seed, () => {
      let sum = 0;
      for (let i = 0; i < PROXY_SAMPLES; i++) {
        const r = calculatePlayerAttack(char, loadout.weapon, monster, loadout.gear, fx, 0, PROXY_TARGET_ID);
        if (r.hit) sum += r.damage + r.hits.filter(h => !h.isMiss).length * bonusPerHit;
      }
      normal = sum / PROXY_SAMPLES;
      for (const e of opts.normalOnly ? [] : rotation) {
        if (e.kind === 'self_buff') continue;
        if (!meetsWeaponRequirement(e, loadout)) continue;
        let s = 0;
        for (let i = 0; i < PROXY_SAMPLES; i++) {
          if (e.kind === 'physical_skill') {
            const fire = hasActiveFireEnchant(fx);
            for (let h = 0; h < (e.hits ?? 1); h++) {
              const r = calculatePhysicalSkillHit(char, loadout.weapon, monster, loadout.gear, fire, e.name, fx, 0, e.ignoreDefensePercent ?? 0, PROXY_TARGET_ID, e.physicalScale);
              s += r.hit ? r.damage + bonusPerHit : 0;
            }
          } else if (e.instantDot) {
            const base = calculateBasePhysicalDamage(char, loadout.weapon, loadout.gear, fx);
            s += Math.max(1, Math.floor(base * e.instantDot.percent)) * e.instantDot.ticks;
          } else if (e.physicalSnapshot) {
            const r = calculatePhysicalSnapshotSkill(char, ruledSkillPower(e, effInt, className), e.element!, loadout.weapon, monster, loadout.gear, e.name, fx, 0, e.ignoreDefensePercent ?? 0, PROXY_TARGET_ID, e.physicalScale, e.guaranteedCrit);
            s += Math.floor(r.damage * (100 + (e.abilityDamagePercent ?? 0)) / 100) + bonusPerHit;
          } else {
            const r = calculateSkillAttack(char, ruledSkillPower(e, effInt, className), e.element!, monster, loadout.gear, e.name, fx, 0, e.ignoreDefensePercent ?? 0, PROXY_TARGET_ID);
            s += Math.floor(r.damage * (100 + (e.abilityDamagePercent ?? 0)) / 100) + bonusPerHit;
          }
        }
        skills.push({ damage: s / PROXY_SAMPLES, cooldownMs: e.cooldown * (1 - cdr / 100) });
      }
    });
    let damage = normal;
    let rolls = normalRolls;
    let remaining = 1;
    for (const k of skills.filter(k => k.damage > normal).sort((a, b) => b.damage - a.damage)) {
      if (remaining <= 0) break;
      const share = Math.min(remaining, k.cooldownMs > 0 ? intervalMs / k.cooldownMs : 1);
      damage += share * (k.damage - normal);
      rolls += share * (1 - normalRolls);
      remaining -= share;
    }
    return { damage, rolls };
  }

  const plain = rotationAction(effects);
  let best = plain.damage;
  /*
   * § 7.9 防禦下降／元素下降：穩態掛著的比例 = 1 − (1 − 觸發率)^(3 秒內的判定次數)。
   * 兩者各自獨立判定，四種狀態（都沒掛／只掛一種／都掛）依佔用率加權
   */
  const procs = getWeaponDebuffAffixes(loadout.weapon.affixes, loadout.weapon.quality ?? 0);
  const debuffs = procs
    .filter(d => d.type === 'defense_down' || d.type === 'element_down')
    .map(d => d.type === 'defense_down'
      ? makeMonsterDebuff('防禦下降', DEFENSE_DOWN_CATEGORY, [{ stat: 'defense', value: -d.value, isPercent: true }])
      : makeMonsterDebuff('元素下降', elementDownCategory(d.element!), [{ stat: ELEMENT_DOWN_STAT, value: d.value, isPercent: true }]));
  if (debuffs.length > 0) {
    const rollsInWindow = plain.rolls * AFFIX_DEBUFF_DURATION_MS / intervalMs;
    const uptime = 1 - Math.pow(1 - AFFIX_DEBUFF_CHANCE / 100, rollsInWindow);
    best = 0;
    for (let mask = 0; mask < 1 << debuffs.length; mask++) {
      const active = debuffs.filter((_, i) => mask & (1 << i));
      const weight = debuffs.reduce((w, _, i) => w * (mask & (1 << i) ? uptime : 1 - uptime), 1);
      if (weight === 0) continue;
      best += weight * (active.length === 0 ? plain.damage : rotationAction([...effects, ...active]).damage);
    }
  }
  // § 7.4 元素侵蝕：粗排也要算進去，否則它永遠進不了前 3 名。
  // DoT 不吃防禦，穩態貢獻 = 佔用率 × 每跳傷害；佔用率 = 1 − e^(−每秒觸發次數 × 5s)
  const erosion = getErosion(loadout.weapon.affixes, loadout.weapon.quality ?? 0);
  let erosionDps = 0;
  if (erosion) {
    const perAttack = hitDistribution(loadout.weapon)
      .reduce((sum, [hits, p]) => sum + p * (1 - Math.pow(1 - erosion.chance / 100, hits)), 0);
    const procsPerSec = perAttack / (intervalMs / 1000);
    erosionDps = (1 - Math.exp(-procsPerSec * (EROSION_MS / 1000))) * erosion.damage;
  }
  // 追打：平均每次出手的直接傷害 ×(1 + M% ÷ N)
  if (ability?.type === 'combo_strike') best *= 1 + ability.params.bonus / 100 / ability.params.every;
  // 專注打擊：打死目標所需下數內，各下加成 min(100%, 層數 × X%) 的平均
  if (ability?.type === 'focus_strike') best *= focusAverageMultiplier(monster.maxHp, best / Math.max(1, plain.rolls), ability.params.percent / 10);
  return best / intervalMs * 1000 + erosionDps;
}

/** 每次普攻的下數分佈：雙刀／鋼爪 `DUAL_STRIKE_CHANCE`% 打兩下（`combat.ts` `getWeaponHitCount`） */
export function hitDistribution(weapon: EquipmentInstance | null): [number, number][] {
  const dual = weapon?.type === 'dualBlade' || weapon?.type === 'claw';
  return dual ? [[1, 1 - DUAL_STRIKE_CHANCE / 100], [2, DUAL_STRIKE_CHANCE / 100]] : [[1, 1]];
}
export const expectedHitCount = (weapon: EquipmentInstance | null): number =>
  hitDistribution(weapon).reduce((sum, [hits, p]) => sum + hits * p, 0);

/** 專注打擊：每下 `perHit` 傷害打 `hp` 血的目標，打完所需各下的平均倍率 */
export function focusAverageMultiplier(hp: number, perHit: number, percentPerStack: number): number {
  if (perHit <= 0) return 1;
  let dealt = 0;
  let hits = 0;
  while (dealt < hp && hits < 100_000) {
    dealt += perHit * (1 + Math.min(ABILITY_FOCUS_MAX_PERCENT, hits * percentPerStack) / 100);
    hits++;
  }
  return dealt / (hits * perHit);
}

/**
 * 非武器部位攻擊詞綴的邊際輸出排名（`affixLoadout.mts`）：在基準配裝上多掛一條該詞綴（取非武器部位的最高 T7 值），
 * 量粗排輸出的增量；不增加輸出的詞綴不列入。
 * 普攻擴散不能在單一目標上量，以「普攻輸出 × X% × 額外目標數」估計。
 */
export function rankArmorOffense(
  className: ClassName, base: Loadout, seed: number, ctx?: SimContext, splashTargets = 0,
): AffixType[] {
  const baseScore = proxyDps(className, base, seed, ctx);
  const normalOnly = splashTargets > 0 ? proxyDps(className, base, seed, ctx, { normalOnly: true }) : 0;
  const probe = (type: AffixType): EquipmentInstance => ({
    id: -1, templateId: -1, name: '（邊際量測）', type: 'armor', slot: 'probe', isTwoHanded: false,
    quality: QUALITY, enhancement: 0, ownerId: 1, equipped: true,
    affixes: [{
      type, tier: BIS_AFFIX_TIER, value: armorOffenseProbeValue(type),
      ...(type === 'bonus_attribute' ? { attribute: MAIN_STAT[className] } : {}),
    }],
  } as unknown as EquipmentInstance);
  const scored = ARMOR_OFFENSE_AFFIXES.map(type => {
    if (type === 'attack_splash') {
      const value = armorOffenseProbeValue(type) * (1 + QUALITY / 100);
      return { type, gain: Math.min(normalOnly, baseScore) * value / 100 * splashTargets };
    }
    const gain = proxyDps(className, { ...base, gear: [...base.gear, probe(type)] }, seed, ctx) - baseScore;
    return { type, gain };
  });
  return scored.filter(s => s.gain > 1e-6).sort((a, b) => b.gain - a.gain).map(s => s.type);
}

/** 實例的裝備階級（實例由模板展開，帶著 `tier`） */
const tierOf = (g: EquipmentInstance): number | undefined => (g as EquipmentInstance & { tier?: number }).tier;

/** 把手套換上指定的 T7 獨有詞綴（手套池與武器池同類，§ 7T.3 去重） */
export function withGlovesUnique(lo: Loadout, u: UniqueAffixType): Loadout {
  const gear = lo.gear.map(g => (g && g.slot === 'gloves' && tierOf(g) === 7
    ? { ...g, uniqueAffix: { type: u, value: uniqueMax(u) } } : g));
  return { ...lo, label: `${lo.label}｜(手套獨)${u}`, gear };
}

/**
 * 依 § 44.2 自動選出該職業的前 TOP_FINAL 名配置。
 * `splashTargets`：普攻擴散的額外目標數（死神 0；競技場依波次怪數）
 */
export function searchBis(className: ClassName, splashTargets = 0): { loadouts: Loadout[]; searched: number; plan: SupportPlan } {
  const hands = handCombos(className);
  const seedSet = SEED_AFFIXES[className];
  // **所有候選共用同一顆種子**：粗排是要比武器素質，不是比運氣。
  // 每個候選各給一顆種子時，暴擊擲骰的雜訊（±數點）會蓋過候選之間的真實差距
  // （例：T5 星霜杖 10/10 曾因此排在 T7 星辰權杖 18/18 之前）。
  const PROXY_SEED = 777;
  let searched = 0;

  /*
   * 1. 防具先只帶生存詞綴，以起始武器詞綴排手部，取第一名當基準量非武器部位攻擊詞綴的邊際排名
   * 2. 依排名組出「2 攻 2 守」的防具，再排一次手部（每把 T7 武器試遍獨有詞綴）
   * 3. 前 TOP_HANDS 名窮舉武器詞綴組合，前 TOP_FINAL 名再換獨有詞綴、手套獨有詞綴、隨機技能重排
   */
  const rankHands = (plan: SupportPlan, support: EquipmentInstance[]) => hands
    .map(h => {
      let bestUnique: UniqueAffixType | null = null;
      let score = -Infinity;
      for (const u of uniqueOptions(h.weapon)) {
        searched++;
        const v = proxyDps(className, buildLoadout(h.label, h.weapon, h.offhand, seedSet, support, u, null, plan), PROXY_SEED);
        if (v > score) { score = v; bestUnique = u; }
      }
      return { h, score, bestUnique };
    })
    .sort((a, b) => b.score - a.score);

  const survivalPlan: SupportPlan = { cn: className, ranking: [], glovesUnique: null };
  const survivalSupport = buildSupportGear(survivalPlan);
  const baseHand = rankHands(survivalPlan, survivalSupport)[0];
  const baseLoadout = buildLoadout(baseHand.h.label, baseHand.h.weapon, baseHand.h.offhand, seedSet,
    survivalSupport, baseHand.bestUnique, null, survivalPlan);
  const ranking = rankArmorOffense(className, baseLoadout, PROXY_SEED, undefined, splashTargets);
  const plan: SupportPlan = { cn: className, ranking, glovesUnique: null };
  const support = buildSupportGear(plan);
  const rankedHands = rankHands(plan, support).slice(0, TOP_HANDS);

  const affixSets = chooseK(WEAPON_AFFIX_POOL, WEAPON_GENERAL_AFFIXES + 1);
  type Candidate = { h: (typeof hands)[number]; set: AffixType[]; lo: Loadout; score: number };
  const make = (h: (typeof hands)[number], set: AffixType[], u: UniqueAffixType | null, a: Ability | null = null): Candidate => {
    searched++;
    const lo = buildLoadout(`${h.label}｜${set.join('+')}${uniqueLabel(u)}${abilityLabel(a)}`, h.weapon, h.offhand, set, support, u, a, plan);
    return { h, set, lo, score: proxyDps(className, lo, PROXY_SEED) };
  };
  const stage2 = rankedHands
    .flatMap(({ h, bestUnique }) => affixSets.map(set => make(h, set, bestUnique)))
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_FINAL);
  const ranked = [
    ...stage2,
    ...stage2.flatMap(c => uniqueOptions(c.h.weapon)
      .filter(u => u !== c.lo.unique)
      .map(u => make(c.h, c.set, u))),
  ].sort((a, b) => b.score - a.score);

  // 4. 前 TOP_FINAL 名逐一試武器隨機技能（`07-affix-ability.md`）
  const top = ranked.slice(0, TOP_FINAL);
  const withAbility = [
    ...top,
    ...top.flatMap(c => abilityOptions(className, c.h.weapon)
      .filter((a): a is Ability => a !== null)
      .map(a => make(c.h, c.set, c.lo.unique, a))),
  ].sort((a, b) => b.score - a.score).slice(0, TOP_FINAL);

  // 5. T7 手套的獨有詞綴依武器的選擇擇優（同類只有一件生效）
  const hasT7Gloves = support.some(g => g.slot === 'gloves' && tierOf(g) === 7);
  const final = !hasT7Gloves ? withAbility : withAbility.map(c => {
    let best = c;
    for (const u of GLOVES_UNIQUE_OPTIONS) {
      searched++;
      const lo = withGlovesUnique(c.lo, u);
      const score = proxyDps(className, lo, PROXY_SEED);
      if (score > best.score) best = { ...c, lo, score };
    }
    return best;
  }).sort((a, b) => b.score - a.score);

  return { loadouts: final.map(r => r.lo), searched, plan };
}

/**
 * `--class=knight[,thief]` 只跑指定職業。改動只影響單一職業的技能時
 * （例：裂傷斬是騎士專屬），沒有必要把另外四個職業重算一遍。
 */
export const CLASS_ARG = process.argv.find(a => a.startsWith('--class='))?.split('=')[1];
export const ALL_CLASSES: ClassName[] = ['knight', 'elf', 'thief', 'elementalist', 'priest', 'warrior'];
export const TARGET_CLASSES = CLASS_ARG
  ? ALL_CLASSES.filter(c => CLASS_ARG.split(',').includes(c))
  : ALL_CLASSES;
if (TARGET_CLASSES.length === 0) {
  throw new Error(`--class 無效：${CLASS_ARG}（可用 ${ALL_CLASSES.join('／')}）`);
}
