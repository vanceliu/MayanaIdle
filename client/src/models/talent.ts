/**
 * 自動天賦系統（`51-auto-talent.md`）
 *
 * 天賦格是規則的容器，也是**唯一的取得軸**。條件與動作一律內建（§ 51.4.1），
 * 不掉落、不合成、不綁定，只是天賦格上的欄位。
 *
 * **條件與動作本身的規格不在這裡** —— 那些仍在 `03-combat.md` § 3.12~3.13
 * 與 `49-village-script.md` § 49.2~49.3，由 `scriptEngine.ts` / `villageScript.ts`
 * 的型別與標籤常數承載。本檔只管「適用哪個類型、放在哪一格」。
 */

/** 三種天賦類型。天賦格不綁類型，條件與動作綁（§ 51.2.1） */
export type TalentType = 'combat' | 'persistent' | 'supply';

export const TALENT_TYPES: readonly TalentType[] = ['combat', 'persistent', 'supply'];

export const TALENT_TYPE_LABELS: Record<TalentType, string> = {
  combat: '戰鬥',
  persistent: '常駐',
  supply: '補給',
};

export type TalentRuleKind = 'condition' | 'action';

/** 天賦格 tier（§ 51.3）。**tier 只存在於天賦格**（§ 51.4.2） */
export type TalentSlotTier = 1 | 2 | 3 | 4;

/** 天賦格 tier → 總格數（條件槽＋動作槽） */
export function talentSlotCapacity(tier: TalentSlotTier): number {
  return tier + 1;
}

/** 預設分配的條件槽數（N 條件＋1 動作）。新取得、合成、改裝到補給時用 */
export function defaultConditionCount(tier: TalentSlotTier): number {
  return tier;
}

/**
 * 選單分區（§ 51.4.2）。**不是 tier，不是門檻**，純粹是選單的分區依據。
 * 陣列順序即選單的分區順序。
 */
export const TALENT_GROUPS = [
  'vitals', 'self', 'gear', 'surroundings', 'location',
  'target_hp', 'target_identity', 'target_state', 'range', 'field', 'forecast',
  'timing', 'party', 'bag', 'gold',
  'attack', 'movement', 'targeting',
  'healing', 'buffs', 'consumables',
  'travel', 'restock', 'clearout',
] as const;
export type TalentGroup = typeof TALENT_GROUPS[number];

export const TALENT_GROUP_LABELS: Record<TalentGroup, string> = {
  vitals: '生命與魔力',
  self: '自身狀態',
  gear: '裝備與負重',
  surroundings: '周遭',
  location: '位置',
  target_hp: '目標血量',
  target_identity: '目標身分',
  target_state: '目標狀態',
  range: '距離與命中',
  field: '戰場',
  forecast: '出手預測',
  timing: '時效',
  party: '隊伍',
  bag: '背包',
  gold: '金幣與倉庫',
  attack: '攻擊',
  movement: '走位',
  targeting: '切換目標',
  healing: '治癒與藥水',
  buffs: '增益',
  consumables: '道具',
  travel: '移動',
  restock: '補貨',
  clearout: '出清',
};

/**
 * 條件／動作的定義（靜態 seed，`18-data-schema.md` § 18.9）。
 *
 * **全部內建，沒有實例表** —— 玩家不「持有」條件與動作（§ 51.5）。
 * `ruleId` 是唯一的鍵：能力階梯塌成完整版之後不再重複（§ 51.4.1）。
 * **標籤不存在這裡** —— 一律經 `models` 既有的標籤常數渲染，
 * 編輯器與 Wiki 共用同一份（§ 43.4.12）。
 */
export interface TalentRuleDef {
  ruleId: string;
  kind: TalentRuleKind;
  /** 適用類型，可多選（§ 51.2.1） */
  appliesTo: TalentType[];
  group: TalentGroup;
  /**
   * 尚未接上判定引擎。帶這個旗標的**不出現在選單**（§ 51.4.3.2）——
   * 選得上去卻永遠不觸發，玩家只會覺得那條規則寫錯了。
   */
  blocked?: boolean;
  /**
   * `monster`：怪物側機制未做，不可先行實作（§ 51.4.4 成對原則）
   * `pending`：判定引擎還沒接上（§ 51.4.3.2）
   */
  blockedReason?: 'monster' | 'pending';
}

/**
 * 放在槽位上的一筆條件或動作（`18-data-schema.md` § 18.9）。
 *
 * **不是實體。** 同一個 `ruleId` 可出現在任意多個天賦格，各自帶不同 `params`
 * （§ 51.5.1）。`params` 內的技能與道具指涉一律存 id（§ 99.1 第 7 條）。
 */
export interface TalentSlotEntry {
  ruleId: string;
  /**
   * 玩家設定的參數：X%、N、技能 id、道具 id、篩選條件…
   *
   * 形狀＝對應條件／動作的既有參數（`CombatCondition` 等扣掉 `type`），
   * 由 `systems/talentRules.ts` 併回 `{ type: ruleId, ...params }`。
   */
  params: Record<string, unknown> | null;
}

/**
 * 天賦格在一份天賦配置的安裝與設定（`18-data-schema.md` § 18.9）。
 * 每份配置各存一份，互不影響（§ 51.3.2）。
 */
export interface TalentSlotConfig {
  /** 這份配置指派的類型。**null ＝ 這份配置沒安裝** */
  assignedType: TalentType | null;
  /** 判定順序。沒安裝時為 null */
  order: number | null;
  enabled: boolean;
  /** 拆下時原樣保留，在同一份配置重新安裝到同類型即復原（§ 51.3.4） */
  conditions: (TalentSlotEntry | null)[];
  action: TalentSlotEntry | null;
  extraActions?: (TalentSlotEntry | null)[];
}

/**
 * 天賦格實體（`18-data-schema.md` § 18.9）。**自動天賦唯一的實例**，持有與合成的單位。
 *
 * **取得後不會自動生效**（§ 51.3.4）：先以未安裝狀態列在背包「天賦」分頁，
 * 玩家在天賦面板安裝並指定類型後才進入該配置的判定。
 */
export interface TalentSlotRecord {
  id?: number;
  characterId: number;
  tier: TalentSlotTier;
  /** `templateId` → 該配置的設定。沒有該鍵＝該配置沒裝過 */
  configs: Record<string, TalentSlotConfig>;
}

/**
 * 天賦格在一份天賦配置的檢視：實體 ＋ 該配置的設定。
 * 判定、編輯器、後台檢視吃這個；寫入走 `TalentSlotRecord.configs`。
 */
export interface TalentSlot {
  id?: number;
  characterId: number;
  tier: TalentSlotTier;
  /**
   * 指派給哪個類型。**null ＝ 未安裝**（還在背包）。
   * 改類型走拆下再安裝（§ 51.3.2）。
   */
  assignedType: TalentType | null;
  /** 屬於哪一組天賦配置。未安裝時為 null */
  templateId: string | null;
  /** 同一組配置內的判定順序。未安裝時為 null */
  order: number | null;
  enabled: boolean;
  /**
   * 條件槽。長度上限＝`tier`，空槽為 null。
   * 拆下天賦格時**原樣保留**，重新安裝到同類型即復原（§ 51.3.4）。
   */
  conditions: (TalentSlotEntry | null)[];
  /** 第 1 個動作槽。全部動作槽都未設時，該天賦格不參與判定（§ 51.3.1） */
  action: TalentSlotEntry | null;
  /**
   * 第 2 個以後的動作槽，空槽為 null（§ 51.3.0）。只有 T3、T4 的戰鬥與常駐格可以有；
   * 欄位不存在視為空陣列。條件槽數＝總格數－動作槽數。
   */
  extraActions?: (TalentSlotEntry | null)[];
}

/** 動作槽，依判定順序 */
export function slotActions(slot: Pick<TalentSlot, 'action' | 'extraActions'>): (TalentSlotEntry | null)[] {
  return [slot.action, ...(slot.extraActions ?? [])];
}

type SlotShape = Pick<TalentSlot, 'tier' | 'extraActions'>;

export function actionSlotCount(slot: SlotShape): number {
  return 1 + (slot.extraActions?.length ?? 0);
}

export function conditionSlotCount(slot: SlotShape): number {
  return talentSlotCapacity(slot.tier) - actionSlotCount(slot);
}

/** 可以有多個動作：T3、T4 的戰鬥與常駐格（§ 51.3） */
export function supportsExtraActions(slot: Pick<TalentSlot, 'tier' | 'assignedType'>): boolean {
  return slot.tier >= 3 && (slot.assignedType === 'combat' || slot.assignedType === 'persistent');
}

/** 已安裝 ＝ 指派了類型。未安裝的躺在背包，不進判定 */
export function isSlotInstalled(slot: TalentSlot): boolean {
  return slot.assignedType !== null;
}

/** 這個天賦格有沒有被設定過。信箱對帳只收全新的格（`52-mailbox.md` § 52.2.3.1） */
export function isSlotPristine(slot: TalentSlot): boolean {
  return !isSlotInstalled(slot)
    && slotActions(slot).every(a => a === null)
    && slot.conditions.every(c => c === null);
}

/** 預設分配的空白條件槽陣列。天賦格新建與 tier 變動時用 */
export function emptyConditions(tier: TalentSlotTier): (TalentSlotEntry | null)[] {
  return Array.from({ length: defaultConditionCount(tier) }, () => null);
}

/** 這份配置第一次裝這格時的設定：空白、預設分配（§ 51.3.2） */
export function blankConfig(tier: TalentSlotTier): TalentSlotConfig {
  return { assignedType: null, order: null, enabled: true, conditions: emptyConditions(tier), action: null, extraActions: [] };
}

/** 天賦格在這份配置的檢視；沒裝過就是空白設定 */
export function slotView(record: TalentSlotRecord, templateId: string): TalentSlot {
  const config = record.configs[templateId] ?? blankConfig(record.tier);
  return {
    id: record.id,
    characterId: record.characterId,
    tier: record.tier,
    assignedType: config.assignedType,
    templateId: config.assignedType === null ? null : templateId,
    order: config.order,
    enabled: config.enabled,
    conditions: config.conditions,
    action: config.action,
    extraActions: config.extraActions ?? [],
  };
}

/** 檢視 → 該配置的設定 */
export function configOf(slot: Pick<TalentSlot, 'assignedType' | 'order' | 'enabled' | 'conditions' | 'action' | 'extraActions'>): TalentSlotConfig {
  return {
    assignedType: slot.assignedType,
    order: slot.order,
    enabled: slot.enabled,
    conditions: slot.conditions,
    action: slot.action,
    extraActions: slot.extraActions ?? [],
  };
}

/** 所有配置裡已安裝的檢視，每個（天賦格, 配置）一筆 */
export function installedViews(records: TalentSlotRecord[]): TalentSlot[] {
  return records.flatMap(r =>
    Object.entries(r.configs)
      .filter(([, c]) => c.assignedType !== null)
      .map(([templateId]) => slotView(r, templateId)),
  );
}

export function isInstalledIn(record: TalentSlotRecord, templateId: string): boolean {
  return (record.configs[templateId]?.assignedType ?? null) !== null;
}

/** 在 `templateIds` 任一份配置裡有安裝。不存在的配置不算（§ 51.5.2） */
export function isInstalledInAny(record: TalentSlotRecord, templateIds: readonly string[]): boolean {
  return templateIds.some(id => isInstalledIn(record, id));
}

/** 換掉一份配置的設定；`config` 為 null ＝ 刪除該鍵 */
export function withConfig(
  configs: Record<string, TalentSlotConfig>,
  templateId: string,
  config: TalentSlotConfig | null,
): Record<string, TalentSlotConfig> {
  const next = { ...configs };
  if (config === null) delete next[templateId];
  else next[templateId] = config;
  return next;
}

type LegacyTalentSlot = Omit<TalentSlot, 'id'> & { id?: number };

/**
 * 讀取時把舊資料（頂層一份設定）轉成 `configs`（`18-data-schema.md` § 18.9）：
 * 有 `templateId` 放在該鍵；沒安裝但有設定放在預設配置、未安裝。
 */
export function normalizeTalentSlotRecord(raw: TalentSlotRecord | LegacyTalentSlot, defaultTemplateId: string): TalentSlotRecord {
  if ('configs' in raw && raw.configs) {
    return { id: raw.id, characterId: raw.characterId, tier: raw.tier, configs: raw.configs };
  }
  const legacy = raw as LegacyTalentSlot;
  const base = { id: legacy.id, characterId: legacy.characterId, tier: legacy.tier };
  const config = configOf(legacy);
  if (legacy.assignedType !== null && legacy.templateId !== null) {
    return { ...base, configs: { [legacy.templateId]: config } };
  }
  if (isSlotPristine({ ...legacy, assignedType: null })) return { ...base, configs: {} };
  return { ...base, configs: { [defaultTemplateId]: { ...config, assignedType: null, order: null } } };
}

// === 取得 ===

/** 創角時給的 T1 天賦格數，三個類型加總（§ 51.3.3） */
export const STARTING_SLOT_COUNT = 5;

/** 每 N 級 +1 個 T1 天賦格，不設停止點（§ 51.3.3） */
export const SLOT_GRANT_LEVEL_INTERVAL = 5;

/** 到指定等級為止累計持有的 T1 天賦格數（含創角給的 5 個） */
export function totalSlotsFromLevel(level: number): number {
  return STARTING_SLOT_COUNT + Math.floor(level / SLOT_GRANT_LEVEL_INTERVAL);
}

/**
 * 天賦格合成投入數：同 tier ×2 → T+1 ×1，**必定成功**（§ 51.5.2）。
 * 純換算、產物確定，沒有成功率表 —— 這是系統唯一的合成。
 */
export const FUSE_INPUT_COUNT = 2;

// === 掉落（`27-drop-table.md` § 27.9）===

/** 天賦格掉率（%）：Boss 1%、獨特魔物 0.1%；一般怪不掉，T1 格不掉落 */
export const SLOT_DROP_RATE_BOSS = 1;
export const SLOT_DROP_RATE_UNIQUE = 0.1;

/** Boss 與獨特魔物掉落的天賦格 tier 區間。**天賦格保留下限**（§ 51.6.1） */
export const SLOT_TIER_BAND: readonly { maxAreaLevel: number; min: TalentSlotTier; max: TalentSlotTier }[] = [
  { maxAreaLevel: 40, min: 2, max: 2 },
  { maxAreaLevel: 60, min: 2, max: 3 },
  { maxAreaLevel: Infinity, min: 3, max: 4 },
];

export function slotTierBandFor(areaLevel: number): { min: TalentSlotTier; max: TalentSlotTier } {
  const band = SLOT_TIER_BAND.find(b => areaLevel <= b.maxAreaLevel);
  // 表的最後一筆是 Infinity，find 必定命中
  return { min: band!.min, max: band!.max };
}

/** 同類型、同天賦配置最多安裝的天賦格數（§ 51.3.4）。已超過者維持，只是不能再裝 */
export const TALENT_INSTALL_MAX = 20;

/** 「購買道具至」「從倉庫取道具至」「依序補滿多個 buff」的組數上限（§ 51.4.11） */
export const MULTI_GROUP_MAX = 3;

/** 未開放的原因，Wiki 用（§ 51.4.3.2、§ 51.4.4） */
export const BLOCKED_LABELS: Record<'monster' | 'pending', string> = {
  monster: '尚未開放（等怪物機制）',
  pending: '尚未開放（等判定實作）',
};
