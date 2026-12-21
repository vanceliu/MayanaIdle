import type { ActiveEffect, StatModifier } from './effect';
import { hasSkillRage } from './rage';

export type SkillTarget = 'single' | 'aoe';
/** `passive`：學會即生效，不可施放、不進快捷列與天賦（`23-class-magic.md` § 23.7 閃避反擊） */
export type SkillType = 'attack' | 'heal' | 'buff' | 'passive';
export type SkillElement = 'fire' | 'ice' | 'wind' | 'earth' | 'light' | 'dark' | 'none';

/** `requiredWeaponType` 的特殊值：手持任一近戰武器（非遠程，`models/equipment.ts` 的 `isRangedWeapon`） */
export const MELEE_WEAPON_REQUIREMENT = 'melee';

export interface SkillDebuffDef {
  category: string;
  name: string;
  description: string;
  dotDamagePercent?: number;
  /** 手持雙手武器時改用的 DoT 比例（§ 23.3 裂傷斬） */
  twoHandedDotDamagePercent?: number;
  dotDamage?: number;
  dotInterval?: number;
  dotDuration?: number;
  dotElement?: string;
  duration?: number;
  /** 左手裝備盾牌時改用的持續時間（ms）（§ 23.3 盾擊） */
  shieldDuration?: number;
  modifiers?: { stat: string; value: number; isPercent: boolean }[];
  stun?: boolean;
  /** 定身（`24-buff-debuff.md` § 24.5.1b）。與暈眩同屬控場：不可刷新、Boss 控場免疫 */
  root?: boolean;
  tags: string[];
}

/** 技能 debuff 的實際持續時間：有 `shieldDuration` 且裝備盾牌時用它，否則用 `duration` */
export function resolveDebuffDuration(def: SkillDebuffDef, shieldEquipped: boolean): number | undefined {
  return shieldEquipped && def.shieldDuration !== undefined ? def.shieldDuration : def.duration;
}

/** 技能 DoT 的實際比例：有 `twoHandedDotDamagePercent` 且手持雙手武器時用它，否則用 `dotDamagePercent` */
export function resolveDotDamagePercent(def: SkillDebuffDef, twoHanded: boolean): number | undefined {
  return twoHanded && def.twoHandedDotDamagePercent !== undefined ? def.twoHandedDotDamagePercent : def.dotDamagePercent;
}

/** 技能 debuff 秒數的顯示文字，例：`5s`、`1.5s／持盾 3s` */
export function formatDebuffDuration(def: SkillDebuffDef): string {
  const base = `${(def.dotDuration ?? def.duration ?? 0) / 1000}s`;
  return def.shieldDuration !== undefined ? `${base}／持盾 ${def.shieldDuration / 1000}s` : base;
}

/**
 * 攻擊技能附帶的「對自身 buff」。
 * 於傷害結算前施加；技能公式不讀攻擊力%，加成只作用於之後的物理傷害（§ 23.1.1 B 組）。
 */
export interface SkillSelfBuff {
  category: string;
  name: string;
  description: string;
  /** 持續時間（ms） */
  duration: number;
  /** 固定加成 */
  modifiers?: StatModifier[];
  /**
   * 依施放當下的「已損失血量比率」動態決定加成（§ 23.3 復仇之刃）。
   * 加成% = min(maxPercent, (1 - hp/maxHp) × 100)
   */
  scaleByMissingHp?: { stat: string; maxPercent: number };
}

export interface Skill {
  id: string;
  name: string;
  level: number; // magic level (1~10)
  element: SkillElement;
  type: SkillType;
  target: SkillTarget;
  power: number;
  lifestealPercent?: number; // Restore HP from final damage dealt (100 = 100%)
  mpDrainRatio?: number; // Restore MP from final damage dealt (1 = 100%)
  mpCost: number;
  cooldown: number; // ms
  lastUsedAt: number;
  range?: number; // 施放距離（格數）。0=對自身、1.5=近戰、>1.5=遠程
  /** AOE 圓心模式（41-arpg-combat.md § 3.4）。target=以主目標為圓心，self=以角色為圓心 */
  aoeCenter?: 'target' | 'self';
  /** AOE 搜索半徑（格數）。undefined = 單體 */
  aoeRadius?: number;
  /** AOE 最大目標數（含主目標）。self 模式無上限，此欄留空 */
  maxTargets?: number;
  /** self 模式改為扇形：朝主目標方向的張角（度），長度＝`aoeRadius`（41-arpg-combat.md § 3.4） */
  aoeAngle?: number;
  description?: string;
  buffEffect?: string;
  buffDuration?: number; // ms
  buffModifiers?: StatModifier[];
  buffCategory?: string;
  cleanse?: boolean;
  hits?: number; // multi-hit: uses physical attack formula per hit
  /**
   * 走「技能攻擊力 + 當下基礎物理傷害」結算（`21-combat-formula.md` § 21.4a）。
   * `power` 是技能攻擊力，物理部分取 `calculateBasePhysicalDamage()`。
   * 仍然必定命中，不做命中判定（`23-class-magic.md` § 23.1.1 A 組）。
   */
  physicalSnapshot?: boolean;
  /** § 21.4a 技能必定爆擊，不擲爆擊（`23-class-magic.md` § 23.7 致命一擊） */
  guaranteedCrit?: boolean;
  /** 物理段倍率：§ 21.4a 的基礎物理傷害、多段普攻公式每下（星盤技能等級，`56-star-chart.md` § 56.5）；未設為 1 */
  physicalScale?: number;
  hotAmount?: number; // heal over time per second
  ignoreDefensePercent?: number; // 無視目標防禦的百分比（0~100）
  invincible?: boolean;
  /** buff 生效期間免疫所有負面狀態（§ 23.6 神聖領域） */
  immuneDebuff?: boolean;
  /** 全隊技能：治癒／buff 同時套用到同實例的存活隊友，數值以施放者為準（`23-class-magic.md` § 23.6） */
  party?: boolean;
  /** 全隊 buff 分給隊友的效果倍率；未帶＝與施放者相同（`23-class-magic.md` § 23.9 戰吼） */
  partyScale?: number;
  requiredWeaponType?: string;
  /** 突進至主目標相鄰格後結算（`41-arpg-combat.md` § 3.6） */
  dash?: boolean;
  /** 突進演出用躍擊（離地跳起，`48-vfx.md` § 48.7.8）；只影響畫面 */
  dashLeap?: boolean;
  /** 找不到突進落點時原地施放（`07-affix-ability.md` § 7S.5 神聖懲擊強化） */
  dashOptional?: boolean;
  /** 直接傷害 ×(1 + X%)，作用於最終傷害（星盤技能延伸） */
  abilityDamagePercent?: number;
  /** 施放後下一次攻擊技能傷害 +X%（§ 7S.5 精神匯聚強化） */
  nextAttackBonusPercent?: number;
  /** `applyDebuff` 的 DoT 改為施放當下一次打出 N 跳（§ 7S.5 冰霧強化）：不吃防禦、不爆擊 */
  instantDotTicks?: number;
  /** 護盾被打破時對自身周圍的怪造成傷害（星盤聖光反擊），寫進 buff 的 `shieldBreakBurst` */
  shieldBreakBurst?: { power: number; radius: number; element: string };
  /** 治癒改為持續回復：`ticks` 秒內每秒回復，總量 ×`scale`（星盤持續治癒） */
  healOverTime?: { ticks: number; scale: number };
  /** 施放時扣有效最大 MP 的 %、回復有效最大 HP 的 %（星盤魔血轉換） */
  selfMpCostPercent?: number;
  hpRestorePercent?: number;
  /** 迴避成功時取得「下一次攻擊必定爆擊」（星盤影返；取代閃避反擊的反擊） */
  dodgeGrantsCrit?: boolean;
  /** 走普攻公式的技能改用的攻擊元素（星盤審判之錘：維持光屬性） */
  physicalElement?: string;
  /** 施放後加回的 MP（星盤法力循環，`resolveSkill` 依 buff 算出） */
  mpRefund?: number;
  /** 施放瞬間，冷卻中的其他技能剩餘冷卻 −X%（星盤時間扭曲） */
  cooldownCutPercent?: number;
  /** `applyDebuff` 同時套到主目標 N 格內的其他怪（§ 7S.5 挑釁怒吼擴散；星盤震盪盾擊、撕裂） */
  debuffSpreadRadius?: number;
  /** 突進落地時，落點 `radius` 格內的其他怪受主目標該次傷害 `percent`% 並減速（星盤衝鋒震地）；不判定命中、爆擊、防禦 */
  landingSplash?: { radius: number; percent: number; slowPercent: number; slowMs: number };
  /** 出手前往主目標反方向後退的格數；退不了照常出手（§ 3.6 後退） */
  retreat?: number;
  /** 自身中心隨機多擊：N 下逐下從 `aoeRadius` 內活著的怪取後放回抽 1 隻（§ 3.4） */
  randomHits?: number;
  /** 施放時扣自身有效最大 HP 的百分比，最低留 1；HP 為 1 時不可施放（`23-class-magic.md` § 23.3） */
  selfHpCostPercent?: number;
  /** 施放時扣的固定 HP（血契之星：耗魔改扣等量 HP，`56-star-chart.md` § 56.6）；HP 不高於此值不可施放 */
  hpCost?: number;
  /** 護盾 buff：吸收量另加這個技能攻擊力的技能側數值（INT 加成、魔攻乘區，`21-combat-formula.md` § 21.4；§ 23.6 聖光護盾） */
  shieldPower?: number;
  /** buff：持續期間絕對迴避怪物攻擊 N 次，用完即消失（`23-class-magic.md` § 23.7 煙霧彈） */
  evadeCharges?: number;
  /** 攻擊技能只施加 `applyDebuff`，不造成直接傷害、不觸發命中類效果（§ 23.7 冰霧） */
  dotOnly?: boolean;
  /** 被動：近戰怪物攻擊 MISS 且在武器射程內時，反擊一次普攻（§ 23.7 閃避反擊） */
  counterOnDodge?: boolean;
  /** 閃避反擊的反擊普攻傷害倍率（`56-star-chart.md` § 56.5）；省略為 1 */
  counterDamageScale?: number;
  /** 施放時瞬間回復有效最大 MP 的百分比（無條件捨去，不超過上限；`23-class-magic.md` § 23.6） */
  mpRestorePercent?: number;
  /** 怒氣消耗（`23-class-magic.md` § 23.9）；戰士職業魔法的 `mpCost` 為 0 */
  rageCost?: number;
  /** 消耗當下全部怒氣（§ 23.9 狂暴），需達 `rageMin` 才能施放 */
  rageCostAll?: boolean;
  rageMin?: number;
  /** 怒氣獲得：buff 於施放時、攻擊於命中任一目標時（§ 23.9 戰吼、怒擊） */
  rageGain?: number;
  /** 每消耗 1 點怒氣給的 buff 加成（§ 23.9 狂暴：攻擊力 %）；`rageBonusStat` 省略為攻擊力 % */
  rageBonusPerPoint?: number;
  rageBonusStat?: string;
  /** buff 持續期間每秒怒氣 +X（星盤戰吼怒氣分支） */
  ragePerSecond?: number;
  /** buff 持續期間獲得的怒氣 +X%（星盤狂暴怒氣分支） */
  rageGainBonusPercent?: number;
  /** buff 持續期間被命中獲得的怒氣 +X%（星盤不屈怒氣分支） */
  rageHitGainBonusPercent?: number;
  /** 每命中 1 隻怒氣 +X（星盤震地猛擊怒氣分支） */
  rageGainPerTarget?: number;
  /** 每消耗 1 點怒氣傷害 +X%（星盤斬殺怒氣分支） */
  rageDamagePerPoint?: number;
  /** 每下對每隻的傷害＝出手當下 HP × X%，取代傷害公式（必定命中、不爆擊、無視防禦）；公式外的加成與觸發照一般技能（星盤旋風斬血量分支） */
  hpDamagePercent?: number;
  /** 引導：施放後共打 N 下、每 `channelIntervalMs` 一下，期間不能普攻與施放其他技能（§ 23.9 旋風斬） */
  channelTicks?: number;
  channelIntervalMs?: number;
  /** 目標 HP 低於此 % 時傷害乘 `executeMultiplier`（§ 23.9 斬殺） */
  executeBelowHpPercent?: number;
  executeMultiplier?: number;
  applyDebuff?: SkillDebuffDef;
  onHitDebuff?: SkillDebuffDef;
  selfBuff?: SkillSelfBuff;
}

export const WEAPON_TYPE_LABELS: Record<string, string> = {
  bow: '弓',
  melee: '近戰武器',
  sword: '劍',
  dagger: '匕首',
  axe: '斧',
  staff: '杖',
};

export const SKILL_CATALOG: Omit<Skill, 'lastUsedAt'>[] = [
  // Level 1
  { id: 'wind-blade', name: '風刃', level: 1, element: 'wind', type: 'attack', target: 'single', power: 7, mpCost: 5, cooldown: 3000, range: 10 },
  { id: 'bless-weapon', name: '祝福武器', level: 1, element: 'light', type: 'buff', target: 'single', power: 0, mpCost: 10, cooldown: 3000, range: 0, buffEffect: '對不死系命中+5', buffDuration: 600000, buffModifiers: [{ stat: 'hit_undead', value: 5, isPercent: false }], buffCategory: 'weapon-bless' },
  { id: 'ice-bolt', name: '冰彈', level: 1, element: 'ice', type: 'attack', target: 'single', power: 7, mpCost: 5, cooldown: 3000, range: 10 },
  { id: 'heal', name: '治癒', level: 1, element: 'none', type: 'heal', target: 'single', power: 19, mpCost: 15, cooldown: 6000, range: 0 },
  { id: 'protect-shield', name: '保護罩', level: 1, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 10, cooldown: 3000, range: 0, buffEffect: '防禦+2', buffDuration: 600000, buffModifiers: [{ stat: 'defense', value: 2, isPercent: false }], buffCategory: 'protect-shield' },
  // Level 2
  { id: 'thunder-strike', name: '風雷擊', level: 2, element: 'wind', type: 'attack', target: 'single', power: 13, mpCost: 9, cooldown: 4000, range: 10 },
  { id: 'flame-arrow', name: '火焰箭', level: 2, element: 'fire', type: 'attack', target: 'single', power: 13, mpCost: 10, cooldown: 4000, range: 12 },
  { id: 'frost', name: '寒霜', level: 2, element: 'ice', type: 'attack', target: 'single', power: 13, mpCost: 9, cooldown: 4000, range: 10, applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低30%', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['slowed'] } },
  { id: 'shadow-ball', name: '暗影球', level: 2, element: 'dark', type: 'attack', target: 'single', power: 13, mpCost: 10, cooldown: 4000, range: 10 },
  { id: 'holy-bolt', name: '聖光彈', level: 2, element: 'light', type: 'attack', target: 'single', power: 13, mpCost: 10, cooldown: 4000, range: 10 },
  // Level 3
  { id: 'rock-fall', name: '落石', level: 3, element: 'earth', type: 'attack', target: 'single', power: 18, mpCost: 15, cooldown: 6000, range: 12 },
  { id: 'fireball', name: '火球', level: 3, element: 'fire', type: 'attack', target: 'aoe', power: 18, mpCost: 15, cooldown: 6000, range: 12, aoeCenter: 'target', aoeRadius: 3, maxTargets: 3 },
  { id: 'ice-fog', name: '冰霜', level: 3, element: 'ice', type: 'attack', target: 'aoe', power: 11, mpCost: 14, cooldown: 6000, range: 12, aoeCenter: 'target', aoeRadius: 3, maxTargets: 3, applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低30%', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['slowed'] } },
  { id: 'mid-heal', name: '中治癒', level: 3, element: 'none', type: 'heal', target: 'single', power: 38, mpCost: 25, cooldown: 8000, range: 0 },
  { id: 'magic-armor', name: '魔法盔甲', level: 3, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 20, cooldown: 3000, range: 0, buffEffect: '防禦+5', buffDuration: 600000, buffModifiers: [{ stat: 'defense', value: 5, isPercent: false }], buffCategory: 'defense-buff' },
  // Level 4
  { id: 'storm', name: '風暴', level: 4, element: 'wind', type: 'attack', target: 'aoe', power: 25, mpCost: 20, cooldown: 5000, range: 12, aoeCenter: 'target', aoeRadius: 4, maxTargets: 4 },
  { id: 'inferno', name: '炎爆', level: 4, element: 'fire', type: 'attack', target: 'aoe', power: 22, mpCost: 22, cooldown: 7000, range: 12, aoeCenter: 'target', aoeRadius: 4, maxTargets: 4 },
  { id: 'ice-lance', name: '冰槍', level: 4, element: 'ice', type: 'attack', target: 'single', power: 27, mpCost: 20, cooldown: 5000, range: 12 },
  { id: 'agility-boost', name: '敏捷提升', level: 4, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 30, cooldown: 3000, range: 0, buffEffect: '敏捷+5', buffDuration: 600000, buffModifiers: [{ stat: 'agility', value: 5, isPercent: false }] },
  { id: 'vampire-kiss', name: '吸血鬼之吻', level: 4, element: 'dark', type: 'attack', target: 'single', power: 22, mpCost: 20, cooldown: 3000, range: 1.5, lifestealPercent: 100, description: '造成傷害，並回復等同最終傷害的HP' },
  // Level 5
  { id: 'gale-storm', name: '狂風暴', level: 5, element: 'wind', type: 'attack', target: 'aoe', power: 18, mpCost: 30, cooldown: 8000, range: 12, aoeCenter: 'target', aoeRadius: 5, maxTargets: 5 },
  { id: 'hellfire', name: '業火', level: 5, element: 'fire', type: 'attack', target: 'aoe', power: 20, mpCost: 35, cooldown: 8000, range: 12, aoeCenter: 'target', aoeRadius: 5, maxTargets: 5 },
  { id: 'ice-ring', name: '冰環', level: 5, element: 'ice', type: 'attack', target: 'aoe', power: 18, mpCost: 30, cooldown: 8000, range: 12, aoeCenter: 'target', aoeRadius: 5, maxTargets: 5, applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低30%', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['slowed'] } },
  { id: 'great-heal', name: '大治癒', level: 5, element: 'none', type: 'heal', target: 'single', power: 53, mpCost: 40, cooldown: 10000, range: 0 },
  { id: 'holy-light', name: '聖光術', level: 5, element: 'light', type: 'buff', target: 'single', power: 0, mpCost: 20, cooldown: 3000, range: 0, buffEffect: '淨化負面狀態', buffDuration: 0, cleanse: true },
  // Level 6
  { id: 'strength-boost', name: '力量提升', level: 6, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 40, cooldown: 3000, range: 0, buffEffect: '力量+5', buffDuration: 600000, buffModifiers: [{ stat: 'str', value: 5, isPercent: false }] },
  { id: 'flame-pillar', name: '炎柱', level: 6, element: 'fire', type: 'attack', target: 'single', power: 27, mpCost: 35, cooldown: 30000, range: 12 },
  { id: 'earth-rend', name: '地裂術', level: 6, element: 'earth', type: 'attack', target: 'single', power: 25, mpCost: 35, cooldown: 30000, range: 12 },
  { id: 'haste', name: '加速術', level: 6, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 20, cooldown: 30000, range: 0, buffEffect: '攻速+33%', buffDuration: 600000, buffModifiers: [{ stat: 'attack_speed', value: 33, isPercent: true }], buffCategory: 'speed' },
  { id: 'bless-magic-weapon', name: '祝福魔法武器', level: 6, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 40, cooldown: 12000, range: 0, buffEffect: '命中+10，額外攻擊+5', buffDuration: 600000, buffModifiers: [{ stat: 'hit', value: 10, isPercent: false }, { stat: 'extra_attack', value: 5, isPercent: false }], buffCategory: 'weapon-bless' },
  // Level 7
  { id: 'tornado', name: '龍捲風', level: 7, element: 'wind', type: 'attack', target: 'aoe', power: 27, mpCost: 45, cooldown: 35000, range: 12, aoeCenter: 'target', aoeRadius: 4, maxTargets: 6 },
  { id: 'meteor-shot', name: '隕石彈', level: 7, element: 'fire', type: 'attack', target: 'aoe', power: 32, mpCost: 50, cooldown: 35000, range: 12, aoeCenter: 'target', aoeRadius: 6, maxTargets: 6 },
  { id: 'curse', name: '詛咒', level: 7, element: 'dark', type: 'attack', target: 'single', power: 0, mpCost: 35, cooldown: 35000, range: 10, applyDebuff: { category: 'curse', name: '詛咒', description: '防禦力降低20%', duration: 10000, modifiers: [{ stat: 'defense', value: -20, isPercent: true }], tags: ['cursed'] } },
  { id: 'armor-break', name: '護甲崩壞', level: 7, element: 'earth', type: 'attack', target: 'single', power: 0, mpCost: 40, cooldown: 35000, range: 10, applyDebuff: { category: 'defense-down', name: '護甲崩壞', description: '防禦值降低15%', duration: 15000, modifiers: [{ stat: 'defense', value: -15, isPercent: true }], tags: ['armor-break'] } },
  { id: 'shadow-burst', name: '暗影爆發', level: 7, element: 'dark', type: 'attack', target: 'aoe', power: 32, mpCost: 50, cooldown: 35000, range: 12, aoeCenter: 'target', aoeRadius: 6, maxTargets: 6 },
  // Level 8
  { id: 'chain-lightning', name: '閃電鎖鏈', level: 8, element: 'wind', type: 'attack', target: 'aoe', power: 25, mpCost: 55, cooldown: 40000, range: 12, aoeCenter: 'target', aoeRadius: 7, maxTargets: 7 },
  { id: 'purgatory', name: '煉獄火', level: 8, element: 'fire', type: 'attack', target: 'aoe', power: 37, mpCost: 60, cooldown: 40000, range: 12, aoeCenter: 'target', aoeRadius: 7, maxTargets: 7 },
  { id: 'blizzard', name: '冰暴', level: 8, element: 'ice', type: 'attack', target: 'aoe', power: 27, mpCost: 45, cooldown: 40000, range: 12, aoeCenter: 'target', aoeRadius: 6, maxTargets: 6, applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低30%', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['slowed'] } },
  { id: 'full-heal', name: '完全治癒', level: 8, element: 'none', type: 'heal', target: 'single', power: 80, mpCost: 80, cooldown: 15000, range: 0 },
  { id: 'greater-haste', name: '強化加速術', level: 8, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 60, cooldown: 100000, range: 0, buffEffect: '攻速+40%', buffDuration: 600000, buffModifiers: [{ stat: 'attack_speed', value: 40, isPercent: true }], buffCategory: 'speed' },
  // Level 9
  { id: 'greater-magic-armor', name: '高級魔法盔甲', level: 9, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 70, cooldown: 12000, range: 0, buffEffect: '防禦+10', buffDuration: 600000, buffModifiers: [{ stat: 'defense', value: 10, isPercent: false }], buffCategory: 'defense-buff' },
  { id: 'meteor-shower', name: '流星雨', level: 9, element: 'fire', type: 'attack', target: 'aoe', power: 44, mpCost: 75, cooldown: 50000, range: 15, aoeCenter: 'target', aoeRadius: 8, maxTargets: 8 },
  { id: 'blizzard-storm', name: '暴風雪', level: 9, element: 'ice', type: 'attack', target: 'aoe', power: 41, mpCost: 70, cooldown: 50000, range: 12, aoeCenter: 'target', aoeRadius: 8, maxTargets: 8, applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低30%', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['slowed'] } },
  { id: 'sanctuary', name: '聖域', level: 9, element: 'light', type: 'buff', target: 'single', power: 0, mpCost: 90, cooldown: 90000, range: 0, buffEffect: '減傷20%+每秒回血20', buffDuration: 10000, buffModifiers: [{ stat: 'damageReduction', value: 20, isPercent: true }], buffCategory: 'sanctuary', hotAmount: 20 },
  { id: 'earth-shatter', name: '震裂術', level: 9, element: 'earth', type: 'attack', target: 'aoe', power: 44, mpCost: 75, cooldown: 50000, range: 15, aoeCenter: 'target', aoeRadius: 8, maxTargets: 8 },
  // Level 10
  { id: 'divine-thunder', name: '天雷', level: 10, element: 'wind', type: 'attack', target: 'aoe', power: 53, mpCost: 90, cooldown: 60000, range: 15, aoeCenter: 'self', aoeRadius: 10 },
  { id: 'apocalypse-flame', name: '末日烈焰', level: 10, element: 'fire', type: 'attack', target: 'aoe', power: 53, mpCost: 90, cooldown: 60000, range: 15, aoeCenter: 'self', aoeRadius: 10 },
  { id: 'absolute-zero', name: '極冰封印', level: 10, element: 'ice', type: 'attack', target: 'aoe', power: 37, mpCost: 85, cooldown: 60000, range: 15, aoeCenter: 'target', aoeRadius: 10, maxTargets: 10, applyDebuff: { category: 'defense-down', name: '防禦下降', description: '防禦力降低20%', duration: 10000, modifiers: [{ stat: 'defense', value: -20, isPercent: true }], tags: ['defense-down'] } },
  { id: 'ultimate-ray', name: '究極光裂術', level: 10, element: 'none', type: 'attack', target: 'single', power: 57, mpCost: 100, cooldown: 60000, range: 15 },
  { id: 'absolute-barrier', name: '絕對屏障', level: 10, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 100, cooldown: 120000, range: 0, buffEffect: '無敵10s', buffDuration: 10000, buffModifiers: [], buffCategory: 'invincible', invincible: true },
];

export const SKILL_WIND_BLADE: Skill = {
  ...SKILL_CATALOG.find(s => s.id === 'wind-blade')!,
  lastUsedAt: 0,
};

/**
 * 技能射程的顯示字串。攻擊技能才有意義，buff／heal 一律回空字串。
 *
 * - `range: 0` 是「對自己施放」，不做距離判定（`41-arpg-combat.md` § 3.1）
 * - 近身（1.5）直接寫「近身」，寫成「1.5 格」對玩家沒有資訊量
 * - 用詞固定為**射程**：介面上的「範圍」已經被 AOE 半徑佔用，兩者不可混用
 *
 * 顯示位置：技能面板 tooltip、Wiki 技能表、魔法學院 —— 共用這一個函式，
 * 避免四個地方各寫一套而說法不一致。
 */
export function formatSkillRange(skill: Pick<Skill, 'type' | 'range'>): string {
  if (skill.type !== 'attack') return '';
  const range = skill.range;
  if (range == null) return '武器射程';
  if (range <= 0) return '';
  return range <= 1.5 ? '近身' : `${range} 格`;
}

/**
 * Buff 持續時間的顯示字串。只有 `type: 'buff'` 且真的有持續時間才回值。
 *
 * - `heal` 沒有持續時間
 * - 聖光術是 `buffDuration: 0` + `cleanse: true`（瞬發淨化），不是漏填，故不顯示
 * - 60 秒以上改用分鐘：現有值是 300s／600s，寫「5 分鐘」比「300 秒」好判斷
 *
 * 攻擊技能附加的 debuff 早就有顯示持續時間，buff 自己的卻沒有 ——
 * 同一份 tooltip 看得到自己造成的減速幾秒、看不到自己身上的增益幾秒，說不過去。
 */
export function formatBuffDuration(
  skill: Pick<Skill, 'type' | 'buffDuration'>,
): string {
  if (skill.type !== 'buff') return '';
  const ms = skill.buffDuration;
  if (!ms || ms <= 0) return '';
  const seconds = ms / 1000;
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} 分鐘`;
  return `${seconds} 秒`;
}

/** buff 技能掛上的效果 category：有 `buffCategory` 用它，沒有就用技能 id。施放與「是否生效」判定一律走這裡 */
export function buffCategoryOf(skill: Pick<Skill, 'id' | 'buffCategory'>): string {
  return skill.buffCategory ?? skill.id;
}

/** 攻擊技能附帶自身 buff 的簡述；無 `selfBuff` 回傳空字串 */
export function formatSelfBuff(skill: Pick<Skill, 'selfBuff'>): string {
  const def = skill.selfBuff;
  if (!def) return '';
  return `${def.name}（施放後 ${def.duration / 1000} 秒，${def.description}）`;
}

/** 有效冷卻（`21-combat-formula.md` § 21.4b）：`floor(技能冷卻 × (1 - 冷卻縮減% / 100))`，冷卻縮減上限 50% */
export function effectiveCooldown(cooldown: number, cooldownReductionPercent: number = 0): number {
  return Math.floor(cooldown * (1 - Math.min(cooldownReductionPercent, 50) / 100));
}

export function isSkillReady(skill: Skill, now: number, cooldownReductionPercent: number = 0): boolean {
  return now - skill.lastUsedAt >= effectiveCooldown(skill.cooldown, cooldownReductionPercent);
}

/** 有自身 HP 消耗的技能在 HP ≤ 1 時不可施放（原因「血量不足」） */
export function isSkillHpBlocked(skill: Pick<Skill, 'selfHpCostPercent' | 'hpCost'>, hp: number): boolean {
  if ((skill.hpCost ?? 0) > 0 && hp <= (skill.hpCost ?? 0)) return true;
  return (skill.selfHpCostPercent ?? 0) > 0 && hp <= 1;
}

/** 自身 HP 消耗量：`floor(有效最大HP × %)` ＋ 固定 HP（血契），扣完最低留 1 */
export function resolveSelfHpCost(skill: Pick<Skill, 'selfHpCostPercent' | 'hpCost'>, hp: number, effectiveMaxHp: number): number {
  const cost = Math.floor(effectiveMaxHp * (skill.selfHpCostPercent ?? 0) / 100) + (skill.hpCost ?? 0);
  if (cost <= 0) return 0;
  return Math.max(0, Math.min(cost, hp - 1));
}

/** 施放後的 MP：扣消耗、加瞬間回復，夾在 0 與有效最大 MP 之間 */
export function resolveMpAfterSelfCast(
  skill: Pick<Skill, 'mpCost' | 'mpRestorePercent' | 'mpRefund' | 'selfMpCostPercent'>, mp: number, effectiveMaxMp: number,
): number {
  const restore = Math.floor(effectiveMaxMp * (skill.mpRestorePercent ?? 0) / 100);
  const selfCost = Math.floor(effectiveMaxMp * (skill.selfMpCostPercent ?? 0) / 100);
  return Math.min(effectiveMaxMp, Math.max(0, mp - skill.mpCost - selfCost) + restore + (skill.mpRefund ?? 0));
}

/** 星盤持續治癒：治癒量 × 倍率，分成每秒一跳的持續回復 buff */
export function healOverTimeEffect(skill: Skill, heal: number, now: number): ActiveEffect {
  const { ticks, scale } = skill.healOverTime!;
  const perTick = Math.max(1, Math.floor(heal * scale / ticks));
  return {
    id: `buff-${skill.id}-hot-${now}`, sourceSkillId: skill.id, sourceSkillName: skill.name, category: `${skill.id}-hot`,
    type: 'buff', target: 'player', startTime: now, duration: ticks * 1000, tags: [], name: skill.name,
    description: `${ticks} 秒內每秒回復 ${perTick} HP`, hot: { amount: perTick, interval: 1000 },
  };
}

/** 施放後的瞬間回血（星盤魔血轉換）：有效最大 HP × %，夾在有效最大 HP 之內 */
export function resolveHpRestoreOnSelfCast(skill: Pick<Skill, 'hpRestorePercent'>, hp: number, effectiveMaxHp: number): number {
  if (!skill.hpRestorePercent) return hp;
  return Math.max(hp, Math.min(effectiveMaxHp, hp + Math.floor(effectiveMaxHp * skill.hpRestorePercent / 100)));
}

/** `hp` 有給時一併檢查自身 HP 消耗的「血量不足」；`rage` 為施放者當下怒氣（§ 23.9） */
export function canUseSkill(skill: Skill, mp: number, now: number, cooldownReductionPercent: number = 0, hp?: number, rage: number = 0): boolean {
  if (skill.type === 'passive') return false;
  if (hp !== undefined && isSkillHpBlocked(skill, hp)) return false;
  return mp >= skill.mpCost && hasSkillRage(skill, rage) && isSkillReady(skill, now, cooldownReductionPercent);
}

export function instantiateSkill(id: string): Skill | null {
  const template = SKILL_CATALOG.find(s => s.id === id);
  if (!template) return null;
  return { ...template, lastUsedAt: 0 };
}
