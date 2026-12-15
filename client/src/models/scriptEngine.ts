import type { PlayerDebuffType } from './playerDebuff';
import type { BasicPotionType } from './quickSlot';

/**
 * 常駐腳本「狀態異常」條件的選項。
 * 詛咒、虛弱、沉默共用淨化藥水，因此合併為一項，避免腳本過長。
 * 暈眩不列入：無解除道具，且暈眩中無法使用任何道具。
 */
export type ScriptDebuffCondition = 'poison' | 'bleed' | 'curse_weaken' | 'slow';

/** 每個條件對應到的實際 debuff 類型 */
export const SCRIPT_DEBUFF_TYPES: Record<ScriptDebuffCondition, PlayerDebuffType[]> = {
  poison: ['poison'],
  bleed: ['bleed'],
  curse_weaken: ['curse', 'weaken', 'silence'],
  slow: ['slow'],
};

export const SCRIPT_DEBUFF_LABELS: Record<ScriptDebuffCondition, string> = {
  poison: '中毒',
  bleed: '流血',
  curse_weaken: '詛咒、虛弱或沉默',
  slow: '減速',
};

/**
 * 技能施加於**怪物**的 debuff tag（`24-buff-debuff.md` § 24.4.1 下半）。
 *
 * 與上面的 `SCRIPT_DEBUFF_*` 是兩套：那是玩家身上的合併條件，
 * 這裡的 key 是場上效果 `ActiveEffect.tags` 的實際字面值，鑲材選項一律取自這張表。
 */
export const MONSTER_DEBUFF_TAG_LABELS: Record<string, string> = {
  poisoned: '中毒',
  frostbite: '凍傷',
  bleeding: '流血',
  cursed: '詛咒',
  slowed: '減速',
  stunned: '暈眩',
  rooted: '定身',
  'armor-break': '護甲崩壞',
  'defense-down': '防禦下降',
  taunt: '挑釁',
};

// === Target Condition Types ===

/**
 * 目標血量／身分／狀態／距離條件（`51-auto-talent.md` § 51.4.6）：戰鬥 ∪ 常駐，判定的是主目標。
 * 主目標的解析規則兩邊不同，見 `systems/scriptRunner.ts` 的 `checkTargetCondition`。
 */
export const TARGET_CONDITION_TYPES = [
  'monster_hp_below',
  'monster_hp_above',
  'target_attack_type',
  'target_race',
  'target_element',
  'target_size',
  'target_is_boss',
  /** 目標是獨特魔物（`25-monster-system.md` § 25.13） */
  'target_is_unique',
  'target_defense',
  'target_level_diff',
  'target_range_gt',
  'target_has_debuff',
  'target_lacks_debuff',
  /** 目標帶有／沒有指定強化詞綴（`25-monster-system.md` § 25.12.6） */
  'target_has_affix',
  'target_lacks_affix',
  'target_cc_immune',
  'target_shielded',
  /** 目標正在詠唱前搖（`25-monster-system.md` § 25.11） */
  'target_casting',
  'target_distance',
] as const;

export type TargetConditionType = typeof TARGET_CONDITION_TYPES[number];

export function isTargetCondition<C extends { type: string }>(
  condition: C,
): condition is C & { type: TargetConditionType } {
  return (TARGET_CONDITION_TYPES as readonly string[]).includes(condition.type);
}

export const TARGET_CONDITION_LABELS: Record<TargetConditionType, string> = {
  monster_hp_below: '目標 HP 低於',
  monster_hp_above: '目標 HP 高於',
  target_attack_type: '目標攻擊型別 ＝',
  target_race: '目標種族 ＝',
  target_element: '目標元素 ＝',
  target_size: '目標體型 ＝',
  target_is_boss: '目標是 Boss',
  target_is_unique: '目標是獨特魔物',
  target_defense: '目標防禦',
  target_level_diff: '目標等級 － 自身',
  target_range_gt: '目標射程 大於',
  target_has_debuff: '目標身上有指定 debuff',
  target_lacks_debuff: '目標身上沒有指定 debuff',
  target_has_affix: '目標帶有指定強化詞綴',
  target_lacks_affix: '目標沒有指定強化詞綴',
  target_cc_immune: '目標控場免疫中',
  target_shielded: '目標無敵中／帶護盾',
  target_casting: '目標正在詠唱',
  target_distance: '目標距離',
};

/** 場上條件（§ 51.4.6）：戰鬥 ∪ 常駐，看全場活著的怪，不看目標 */
export const FIELD_CONDITION_TYPES = [
  /** 場上存在指定種族／元素的怪 */
  'field_has_race',
  /** 場上怪物平均 HP 低於 X% */
  'field_avg_hp_below',
] as const;

export type FieldConditionType = typeof FIELD_CONDITION_TYPES[number];

export function isFieldCondition<C extends { type: string }>(
  condition: C,
): condition is C & { type: FieldConditionType } {
  return (FIELD_CONDITION_TYPES as readonly string[]).includes(condition.type);
}

export const FIELD_CONDITION_LABELS: Record<FieldConditionType, string> = {
  field_has_race: '場上存在指定種族／元素',
  field_avg_hp_below: '場上怪物平均 HP 低於',
};

/** 隊伍條件（`51-auto-talent.md` § 51.4.5）：戰鬥 ∪ 常駐，看隊友與隊長，不看自己 */
export const PARTY_CONDITION_TYPES = [
  /** 任一隊友的當前目標 HP 低於 X% */
  'party_target_hp_below',
  /** 任一隊友的當前目標 HP 高於 X% */
  'party_target_hp_above',
  /** 與隊長距離大於 N 格 */
  'leader_distance_gt',
] as const;

export type PartyConditionType = typeof PARTY_CONDITION_TYPES[number];

export function isPartyCondition<C extends { type: string }>(
  condition: C,
): condition is C & { type: PartyConditionType } {
  return (PARTY_CONDITION_TYPES as readonly string[]).includes(condition.type);
}

export const PARTY_CONDITION_LABELS: Record<PartyConditionType, string> = {
  party_target_hp_below: '任一隊友的目標 HP 低於',
  party_target_hp_above: '任一隊友的目標 HP 高於',
  leader_distance_gt: '與隊長距離大於',
};

/** 跟隨隊長走到隊長幾格內停（§ 51.4.9） */
export const FOLLOW_LEADER_STOP_DISTANCE = 2;

/** 跟隨隊長的模式（§ 51.4.9）：純跟隨＝途中不出手；邊走邊打＝射程內有怪就打，不追怪 */
export type FollowMode = 'pure' | 'fight';

export const FOLLOW_MODE_LABELS: Record<FollowMode, string> = {
  pure: '純跟隨',
  fight: '邊走邊打',
};

// === Combat Script Types ===

export type CombatConditionType =
  | 'always'
  | TargetConditionType
  | FieldConditionType
  | PartyConditionType
  | 'monster_count_gte'
  | 'monsters_near_self_gte'
  | 'aoe_hit_count_gte'
  | 'mp_above'
  | 'mp_below'
  | 'rage_above'
  | 'rage_below'
  | 'skill_ready'
  // === 共用（戰鬥 ∪ 常駐），`51-auto-talent.md` § 51.4.5 ===
  | 'hp_below'
  | 'hp_above'
  | 'weapon_type_is'
  | 'area_dwell_gte'
  | 'weight_over'
  | 'self_shielded'
  // 飾品隨機技能的堅毅／平靜（`07-affix-ability.md` § 7S.5）
  | 'ability_meter'
  | 'current_area_is'
  /** 共用條件（戰鬥 ∪ 常駐，§ 51.4.5）：判定的是**自身**的 buff／加速／狀態異常 */
  | 'buff_not_active'
  | 'speed_not_active'
  | 'debuff_active'
  | 'hp_dropped_recently';

/** 數值比較方向。「目標距離 大於／小於 N」這種一條鑲材兩個方向的用它 */
export type CompareMode = 'gt' | 'lt';

export type CombatActionType =
  | 'skill'
  | 'normal_attack'
  | 'wait'
  // === `51-auto-talent.md` § 51.4.9 新增 ===
  | 'switch_target_lowest_hp'
  | 'switch_target_highest_hp'
  | 'switch_target_farthest'
  | 'switch_target_by_kind'
  | 'switch_target_by_debuff'
  | 'switch_target_by_affix'
  | 'lock_target'
  | 'keep_distance'
  | 'close_in'
  | 'follow_leader';

/**
 * 切換目標與走位類動作。
 *
 * **這些會消耗該次出手機會**，與「不動作」同性質 —— 一個天賦格只有一個實作槽
 * （`51-auto-talent.md` § 51.3），先切目標再打就是兩格兩個 tick。
 */
export const NON_ATTACK_ACTIONS: readonly CombatActionType[] = [
  'wait',
  'switch_target_lowest_hp', 'switch_target_highest_hp', 'switch_target_farthest',
  'switch_target_by_kind', 'switch_target_by_debuff', 'switch_target_by_affix', 'lock_target',
  'keep_distance', 'close_in', 'follow_leader',
];

/** 戰鬥中一定能執行的動作：多動作格裡排在它後面的動作永遠輪不到（`51-auto-talent.md` § 51.3.0） */
export function isAlwaysExecutableCombatAction(type: string): boolean {
  if (type === 'follow_leader') return false;
  return type === 'normal_attack' || (NON_ATTACK_ACTIONS as readonly string[]).includes(type);
}

export function isNonAttackAction(type: CombatActionType): boolean {
  return NON_ATTACK_ACTIONS.includes(type);
}

export interface CombatCondition {
  type: CombatConditionType;
  value?: number;
  skillId?: string;
  /** `monsters_near_self_gte` 用：以角色為圓心的半徑（格） */
  radius?: number;
  /** `target_distance`／`target_defense`／`target_level_diff` 用 */
  compare?: CompareMode;
  /** `weapon_type_is`／`target_attack_type`／`target_race`／`target_element`／`target_size`／`current_area_is`／`ability_meter` 用 */
  match?: string;
  /** `debuff_active` 用：自身狀態異常條件（§ 51.4.5） */
  debuffType?: ScriptDebuffCondition;
}

export interface CombatAction {
  type: CombatActionType;
  skillId?: string;
  /** `switch_target_by_kind`（種族／元素）／`switch_target_by_debuff`（tag）／`switch_target_by_affix`（強化詞綴 id）用 */
  match?: string;
  /** `switch_target_by_debuff`／`switch_target_by_affix` 用：true＝挑**沒有**的 */
  invert?: boolean;
  /** `keep_distance`／`close_in` 用：目標距離（格）。未帶時用武器射程 */
  distance?: number;
  /** `follow_leader` 用。未帶＝純跟隨 */
  followMode?: FollowMode;
}

export interface CombatRule {
  id: string;
  enabled: boolean;
  /** AND：全部成立才觸發。空陣列＝無條件（等同「永遠」） */
  conditions: CombatCondition[];
  action: CombatAction;
}

// === 顯示標籤（編輯器與 Wiki 共用同一份，改名不會走鐘）===

export const COMBAT_CONDITION_LABELS: Record<CombatConditionType, string> = {
  always: '永遠',
  ...TARGET_CONDITION_LABELS,
  ...FIELD_CONDITION_LABELS,
  ...PARTY_CONDITION_LABELS,
  monster_count_gte: '攻擊範圍內怪物數 ≥',
  monsters_near_self_gte: '自身周圍怪物數 ≥',
  aoe_hit_count_gte: '本招命中數 ≥',
  mp_above: 'MP 高於',
  mp_below: 'MP 低於',
  rage_above: '怒氣高於',
  rage_below: '怒氣低於',
  skill_ready: '技能就緒',
  hp_below: 'HP 低於',
  hp_above: 'HP 高於',
  weapon_type_is: '手持武器類型 ＝',
  area_dwell_gte: '在本區停留超過',
  weight_over: '負重超過',
  self_shielded: '自身無敵中／帶護盾',
  ability_meter: '堅毅／平靜',
  current_area_is: '所在區域 ＝',
  buff_not_active: 'Buff 未激活',
  speed_not_active: '加速未激活',
  debuff_active: '狀態異常',
  hp_dropped_recently: 'HP 在 N 秒內下降超過',
};

/** 條件的補充說明，滑鼠移上去看得到（`03-combat.md` § 3.12） */
export const COMBAT_CONDITION_HINTS: Partial<Record<CombatConditionType, string>> = {
  monster_count_gte: '以這條規則自己的射程為半徑：技能用技能射程，普通攻擊用武器射程',
  monsters_near_self_gte: '以角色為圓心、指定格數內的活怪數，用來判斷是不是被圍住了。數量填 1＝最近的怪在指定格數內',
  aoe_hit_count_gte: '照這條規則要放的技能實算命中幾隻。範圍技怪沒聚在一起就不放，單體技與普攻永遠是 1',
};

export const COMBAT_ACTION_LABELS: Record<CombatActionType, string> = {
  skill: '施放攻擊技能',
  normal_attack: '普通攻擊',
  wait: '不動作',
  switch_target_lowest_hp: '切換目標：最低 HP%',
  switch_target_highest_hp: '切換目標：最高 HP%',
  switch_target_farthest: '切換目標：最遠',
  switch_target_by_kind: '切換目標：指定種族／元素',
  switch_target_by_debuff: '切換目標：帶／不帶指定 debuff',
  switch_target_by_affix: '切換目標：帶／不帶指定強化詞綴',
  lock_target: '鎖定目標（目標死前不換）',
  keep_distance: '保持距離',
  close_in: '進逼',
  follow_leader: '跟隨隊長',
};

/** `monsters_near_self_gte` 沒填半徑時的預設值（格） */
export const DEFAULT_NEAR_SELF_RADIUS = 3;

// === Persistent Script Types ===

export type PersistentConditionType =
  | 'always'
  | 'hp_below'
  | 'hp_above'
  | 'mp_below'
  | 'mp_above'
  | 'rage_below'
  | 'rage_above'
  | 'buff_not_active'
  | 'speed_not_active'
  | 'skill_ready'
  | 'debuff_active'
  // === 共用（戰鬥 ∪ 常駐），`51-auto-talent.md` § 51.4.5 ===
  | 'monsters_near_self_gte'
  | 'weapon_type_is'
  | 'area_dwell_gte'
  | 'weight_over'
  | 'self_shielded'
  // 飾品隨機技能的堅毅／平靜（`07-affix-ability.md` § 7S.5）
  | 'ability_meter'
  | 'current_area_is'
  // 補給 T1，適用擴大到常駐（§ 51.2.1 的唯一交集）
  | 'item_count_below'
  // === 常駐專屬，§ 51.4.7 ===
  | 'buff_remaining_below'
  | 'potion_cooldown_ready'
  | 'party_hp_below'
  | 'hp_dropped_recently'
  // 目標與場上條件（戰鬥 ∪ 常駐，§ 51.4.6）
  | TargetConditionType
  | FieldConditionType
  // 隊伍條件（戰鬥 ∪ 常駐，§ 51.4.5）
  | PartyConditionType;

export type PersistentActionType =
  | 'potion' | 'speed_potion' | 'buff_skill' | 'heal_skill' | 'cure_item'
  | 'use_town_scroll' | 'use_consumable' | 'refill_to_percent' | 'refill_all_buffs'
  /** 走位（戰鬥 ∪ 常駐，§ 51.4.9 T5）。只設意圖，實際移動由 FSM 處理 */
  | 'keep_distance' | 'close_in' | 'follow_leader';

export interface PersistentCondition {
  type: PersistentConditionType;
  value?: number;
  skillId?: string;
  /** debuff_active 用：指定狀態異常條件 */
  debuffType?: ScriptDebuffCondition;
  /** `monsters_near_self_gte` 用：以角色為圓心的半徑（格） */
  radius?: number;
  /** `weapon_type_is`／`current_area_is`／`ability_meter`／目標與場上條件用 */
  match?: string;
  /** `ability_meter`／`target_defense`／`target_level_diff`／`target_distance` 用 */
  compare?: CompareMode;
  /** `item_count_below`／`potion_cooldown_ready` 用。存 id 不存名稱（§ 99.1.7） */
  itemId?: number;
  /** `potion_cooldown_ready` 用 */
  potionType?: BasicPotionType;
  /** `party_hp_below` 用：至少幾位隊友 */
  count?: number;
}

export interface PersistentAction {
  type: PersistentActionType;
  potionType?: BasicPotionType;
  speedPotionType?: 'green' | 'enhanced-green';
  skillId?: string;
  /** cure_item 用：狀態解除道具的 `ITEM_DEFINITIONS` id（存 id，不存名稱） */
  cureItemId?: number;
  /** `use_consumable` 用：道具 id */
  itemId?: number;
  /** `refill_to_percent` 用：補到 HP 的百分之幾 */
  value?: number;
  /** `refill_all_buffs` 用：依序檢查的第 2、3 個 buff（第 1 個走 `skillId`） */
  skillId2?: string;
  skillId3?: string;
  /** 走位用：目標距離（格） */
  distance?: number;
  /** `follow_leader` 用。未帶＝純跟隨 */
  followMode?: FollowMode;
}

export interface PersistentRule {
  id: string;
  enabled: boolean;
  /** AND：全部成立才觸發。空陣列＝無條件（等同「永遠」） */
  conditions: PersistentCondition[];
  action: PersistentAction;
}

export const PERSISTENT_CONDITION_LABELS: Record<PersistentConditionType, string> = {
  always: '永遠',
  hp_below: 'HP 低於',
  hp_above: 'HP 高於',
  mp_below: 'MP 低於',
  mp_above: 'MP 高於',
  rage_below: '怒氣低於',
  rage_above: '怒氣高於',
  buff_not_active: 'Buff 未激活',
  speed_not_active: '加速未激活',
  skill_ready: '技能就緒',
  debuff_active: '狀態異常',
  monsters_near_self_gte: '自身周圍怪物數 ≥',
  weapon_type_is: '手持武器類型 ＝',
  area_dwell_gte: '在本區停留超過',
  weight_over: '負重超過',
  self_shielded: '自身無敵中／帶護盾',
  ability_meter: '堅毅／平靜',
  current_area_is: '所在區域 ＝',
  item_count_below: '道具數量少於',
  buff_remaining_below: 'Buff 剩餘時間少於',
  potion_cooldown_ready: '指定藥水冷卻已完成',
  party_hp_below: '隊友 HP 低於',
  hp_dropped_recently: 'HP 在 N 秒內下降超過',
  ...TARGET_CONDITION_LABELS,
  ...FIELD_CONDITION_LABELS,
  ...PARTY_CONDITION_LABELS,
};

export const PERSISTENT_ACTION_LABELS: Record<PersistentActionType, string> = {
  potion: '使用藥水',
  speed_potion: '使用加速藥水',
  buff_skill: '施放 Buff',
  heal_skill: '施放治癒',
  cure_item: '使用解除道具',
  use_town_scroll: '使用回城卷軸',
  use_consumable: '使用指定消耗品',
  refill_to_percent: '補至指定百分比',
  refill_all_buffs: '依序補滿多個 buff',
  keep_distance: '保持距離',
  close_in: '進逼',
  follow_leader: '跟隨隊長',
};

// === Emergency Retreat ===

/** § 3.13：瞬移逃跑已移除，緊急撤退僅保留回城 */
export type EmergencyRetreatAction = 'flee_town';

export interface EmergencyRetreat {
  enabled: boolean;
  hpThreshold: number;
  action: EmergencyRetreatAction;
  scrollTownId?: string;
}

/** 緊急撤退設定的格式（`03-combat.md` § 3.13）：HP 門檻 1~100、動作固定回城、城鎮為空或已定義的卷軸城鎮 */
export function isValidEmergencyRetreat(value: unknown, townIds: ReadonlySet<string>): value is EmergencyRetreat {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.enabled === 'boolean'
    && typeof v.hpThreshold === 'number' && Number.isFinite(v.hpThreshold) && v.hpThreshold >= 1 && v.hpThreshold <= 100
    && v.action === 'flee_town'
    && (v.scrollTownId === undefined || (typeof v.scrollTownId === 'string' && townIds.has(v.scrollTownId)));
}

export const DEFAULT_EMERGENCY_RETREAT: EmergencyRetreat = {
  enabled: true,
  hpThreshold: 15,
  action: 'flee_town',
};

/** 戰鬥後等待的門檻預設值（`03-combat.md` § 3.13），單位 % */
export const DEFAULT_AFTER_COMBAT_THRESHOLDS = {
  afterCombatHpThreshold: 30,
  afterCombatMpThreshold: 20,
  afterCombatHpResumeThreshold: 60,
  afterCombatMpResumeThreshold: 60,
} as const;

// === Defaults ===

export const DEFAULT_COMBAT_SCRIPT: CombatRule[] = [
  {
    id: 'rule-wind-blade',
    enabled: true,
    conditions: [{ type: 'skill_ready', skillId: 'wind-blade' }],
    action: { type: 'skill', skillId: 'wind-blade' },
  },
  {
    id: 'rule-normal-attack',
    enabled: true,
    conditions: [{ type: 'always' }],
    action: { type: 'normal_attack' },
  },
];

export const DEFAULT_PERSISTENT_SCRIPT: PersistentRule[] = [
  {
    id: 'rule-heal-potion',
    enabled: true,
    conditions: [{ type: 'hp_below', value: 30 }],
    action: { type: 'potion', potionType: 'red' },
  },
];

// === 讀檔防線：形狀不對就整份重置 ===

/**
 * 舊存檔一條規則只有單一 `condition`，新格式是 `conditions` 陣列（AND）。
 * **不做欄位轉換**：只要有一條規則不是現行形狀，整份腳本重置成預設。
 * 玩家自訂的順序會消失，這是刻意接受的代價（越晚換痛的人越多）。
 *
 * 這道防線本身不可省略 —— localStorage 的舊資料不會自己過期，
 * 少了它，`evaluateCombatScript` 會直接炸在 `rule.conditions.every`。
 */
function isCurrentShape(rule: unknown): boolean {
  if (!rule || typeof rule !== 'object') return false;
  const r = rule as { id?: unknown; action?: unknown; conditions?: unknown };
  return typeof r.id === 'string' && !!r.action && Array.isArray(r.conditions);
}

export function normalizeCombatRules(rules: unknown): CombatRule[] {
  if (!Array.isArray(rules) || !rules.every(isCurrentShape)) return DEFAULT_COMBAT_SCRIPT;
  return rules as CombatRule[];
}

export function normalizePersistentRules(rules: unknown): PersistentRule[] {
  if (!Array.isArray(rules) || !rules.every(isCurrentShape)) return DEFAULT_PERSISTENT_SCRIPT;
  return rules as PersistentRule[];
}

// === Legacy types (for migration) ===

export type ConditionType =
  | 'always'
  | 'hp_below'
  | 'hp_above'
  | 'mp_below'
  | 'mp_above'
  | 'monster_count_gte'
  | 'monster_hp_below'
  | 'monster_hp_above'
  | 'skill_ready';

export type ActionType =
  | 'skill'
  | 'potion'
  | 'flee_town'
  | 'flee_teleport'
  | 'normal_attack';

export interface ScriptCondition {
  type: ConditionType;
  value?: number;
  skillId?: string;
}

export interface ScriptAction {
  type: ActionType;
  skillId?: string;
  potionType?: BasicPotionType;
  scrollTownId?: string;
}

export interface ScriptRule {
  id: string;
  enabled: boolean;
  condition: ScriptCondition;
  action: ScriptAction;
}

export const DEFAULT_SCRIPT: ScriptRule[] = [
  {
    id: 'rule-heal-potion',
    enabled: true,
    condition: { type: 'hp_below', value: 30 },
    action: { type: 'potion', potionType: 'red' },
  },
  {
    id: 'rule-flee',
    enabled: true,
    condition: { type: 'hp_below', value: 15 },
    action: { type: 'flee_town' },
  },
  {
    id: 'rule-wind-blade',
    enabled: true,
    condition: { type: 'skill_ready', skillId: 'wind-blade' },
    action: { type: 'skill', skillId: 'wind-blade' },
  },
  {
    id: 'rule-normal-attack',
    enabled: true,
    condition: { type: 'always' },
    action: { type: 'normal_attack' },
  },
];
