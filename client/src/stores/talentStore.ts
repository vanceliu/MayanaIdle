/**
 * 自動天賦的持有與配置（`51-auto-talent.md`）。
 *
 * **只管「有幾格、格上設了什麼」，不管判定。** 判定在 `systems/scriptRunner.ts` 與
 * `systems/villageScriptRunner.ts`，它們只看天賦格設了什麼，不查持有清單
 * （`16-tech-frontend-architecture.md` § 32.18）。
 *
 * 條件與動作**沒有 store** —— 它們是 seed 常數，全部內建（§ 51.4.1）。
 */
import { create } from 'zustand';
import {
  FUSE_INPUT_COUNT,
  STARTING_SLOT_COUNT,
  TALENT_INSTALL_MAX,
  TALENT_TYPES,
  actionSlotCount,
  conditionSlotCount,
  configOf,
  defaultConditionCount,
  installedViews,
  isInstalledIn,
  isInstalledInAny,
  isSlotInstalled,
  slotActions,
  slotView,
  supportsExtraActions,
  type TalentSlot,
  type TalentSlotEntry,
  type TalentSlotRecord,
  type TalentSlotTier,
  type TalentType,
} from '../models/talent';
import { DEFAULT_TEMPLATE_ID } from '../models/scriptTemplate';
import { STARTING_LAYOUT, getTalentRuleDef } from '../db/seed/talentSeeds';
import { defaultParams, sanitizeParams } from '../models/talentParams';
import { buildCombatRules, buildPersistentRules, buildVillageRules } from '../systems/talentRules';
import type { CombatRule, PersistentRule } from '../models/scriptEngine';
import type { VillageRule } from '../models/villageScript';
import { defaultSession, type Session } from './session';

export interface TalentState {
  characterId: number | null;
  /** 持有的天賦格實體（§ 51.3.2） */
  records: TalentSlotRecord[];
  /** 各配置已安裝的檢視，每個（天賦格, 配置）一筆。由 `records` 導出 */
  slots: TalentSlot[];

  load: (characterId: number) => Promise<void>;
  grantStartingIfEmpty: (characterId: number) => Promise<void>;
  reset: () => void;

  installSlot: (slotId: number, type: TalentType, templateId: string) => Promise<void>;
  uninstallSlot: (slotId: number) => Promise<void>;
  reorderSlot: (slotId: number, toOrder: number) => Promise<void>;
  toggleSlot: (slotId: number) => Promise<void>;

  /** 設定或清空一個槽位（格位見 `TalentSlotPos`）；`ruleId` 為 null ＝ 清空 */
  setEntry: (slotId: number, slotIndex: TalentSlotPos, ruleId: string | null) => Promise<void>;
  setEntryParams: (slotId: number, slotIndex: TalentSlotPos, params: Record<string, unknown>) => Promise<void>;

  /** 最後一個條件槽 → 動作槽（§ 51.3.0），該條件槽的內容清除。條件至少保留 1 格 */
  addActionSlot: (slotId: number) => Promise<void>;
  /** 第 `actionIndex`＋1 個動作槽（≥ 1）→ 條件槽，補在條件列最後，該動作槽的內容清除 */
  removeActionSlot: (slotId: number, actionIndex: number) => Promise<void>;

  fuseSlots: (tier: TalentSlotTier) => Promise<TalentSlotRecord | null>;

  /** 複製天賦配置：每格在 `fromId` 的設定複製到 `toId`（§ 51.3.2） */
  copyTemplate: (fromId: string, toId: string) => Promise<void>;
  /** 刪除天賦配置：每格在該配置的設定一併刪除（§ 51.3.2） */
  dropTemplate: (templateId: string) => Promise<void>;
}

/** 格位：非負整數＝條件槽；null＝第 1 個動作槽；`{ action: n }`＝第 n＋1 個動作槽（§ 51.3.0） */
export type TalentSlotPos = number | null | { action: number };

function isSlotPos(value: unknown): value is TalentSlotPos {
  if (value === null) return true;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0;
  if (typeof value !== 'object' || Object.keys(value).length !== 1) return false;
  const n = (value as { action?: unknown }).action;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

/** 動作槽的索引；條件槽為 null */
function actionIndexOf(pos: TalentSlotPos): number | null {
  if (pos === null) return 0;
  return typeof pos === 'number' ? null : pos.action;
}

/** 補齊到目前分配的條件槽數。舊存檔的陣列可能短於應有長度（§ 51.9） */
function paddedConditions(slot: TalentSlot): (TalentSlotEntry | null)[] {
  const conditions = [...slot.conditions];
  while (conditions.length < conditionSlotCount(slot)) conditions.push(null);
  return conditions;
}

function entryAt(slot: TalentSlot, pos: TalentSlotPos): TalentSlotEntry | null {
  const actionIndex = actionIndexOf(pos);
  if (actionIndex === null) return slot.conditions[pos as number] ?? null;
  return slotActions(slot)[actionIndex] ?? null;
}

/** 每份配置（`templateIds`）都沒安裝的天賦格。合成只能吃這一種（§ 51.5.2） */
export function uninstalledSlots(records: TalentSlotRecord[], templateIds: readonly string[]): TalentSlotRecord[] {
  return records.filter(r => !isInstalledInAny(r, templateIds));
}

/** 這份天賦配置沒裝的天賦格（§ 51.3.2）。已裝在其他配置的排前面，每份都沒裝的留給合成 */
export function availableSlots(records: TalentSlotRecord[], templateId: string): TalentSlotRecord[] {
  const spare = records.filter(r => !isInstalledIn(r, templateId));
  const usedElsewhere = (r: TalentSlotRecord) => Object.values(r.configs).some(c => c.assignedType !== null);
  return [...spare.filter(usedElsewhere), ...spare.filter(r => !usedElsewhere(r))];
}

/**
 * 這個條件／動作能不能放進這個槽位。
 *
 * 四道檢查缺一不可：定義存在、沒被 `blocked`（§ 51.4.3.2）、
 * 適用該類型（§ 51.2.1）、種類對得上（條件槽只收條件）。
 */
export function canPlaceRule(
  ruleId: string,
  slot: TalentSlot,
  slotIndex: TalentSlotPos,
): boolean {
  const def = getTalentRuleDef(ruleId);
  if (!def || def.blocked) return false;
  if (!isSlotInstalled(slot)) return false;
  if (!def.appliesTo.includes(slot.assignedType!)) return false;

  const actionIndex = actionIndexOf(slotIndex);
  const wantKind = actionIndex === null ? 'condition' : 'action';
  if (def.kind !== wantKind) return false;
  if (actionIndex === null) {
    const index = slotIndex as number;
    return index >= 0 && index < conditionSlotCount(slot);
  }
  return actionIndex < actionSlotCount(slot);
}

type SlotContent = Pick<TalentSlot, 'conditions' | 'action' | 'extraActions'>;

/**
 * 換類型時留不下來的槽位一律清空（§ 51.3.2）。
 * 新類型不支援多動作時，第 2 個以後的動作槽清空並改回條件槽（預設分配，§ 51.3）。
 */
function keepApplicable(slot: TalentSlot, type: TalentType): SlotContent {
  const applies = (e: TalentSlotEntry | null) =>
    e !== null && (getTalentRuleDef(e.ruleId)?.appliesTo.includes(type) ?? false);
  const keep = (e: TalentSlotEntry | null) => (applies(e) ? e : null);
  if (supportsExtraActions({ tier: slot.tier, assignedType: type })) {
    return {
      conditions: slot.conditions.map(keep),
      action: keep(slot.action),
      extraActions: (slot.extraActions ?? []).map(keep),
    };
  }
  const conditions = slot.conditions.map(keep);
  while (conditions.length < defaultConditionCount(slot.tier)) conditions.push(null);
  return { conditions, action: keep(slot.action), extraActions: [] };
}

/** 寫回單一槽位後的完整欄位 */
function withEntry(
  slot: TalentSlot,
  slotIndex: TalentSlotPos,
  entry: TalentSlotEntry | null,
): SlotContent {
  const actionIndex = actionIndexOf(slotIndex);
  const extraActions = slot.extraActions ?? [];
  if (actionIndex === 0) return { conditions: slot.conditions, action: entry, extraActions };
  if (actionIndex !== null) {
    const extras = [...extraActions];
    extras[actionIndex - 1] = entry;
    return { conditions: slot.conditions, action: slot.action, extraActions: extras };
  }
  const conditions = paddedConditions(slot);
  conditions[slotIndex as number] = entry;
  return { conditions, action: slot.action, extraActions };
}

export function createTalentStore(session: Session) {
  const activeTemplateId = () => session.game.getState().activeTemplateId;

  return create<TalentState>((set, get) => {
  /** 使用中配置裡已安裝的那一筆檢視。編輯一律作用在使用中的配置 */
  const installedView = (slotId: number): TalentSlot | undefined => {
    const templateId = activeTemplateId();
    return get().slots.find(s => s.id === slotId && s.templateId === templateId);
  };

  const writeView = (slot: TalentSlot, changes: Partial<TalentSlot>) =>
    session.repo.setTalentSlotConfig(slot.id!, slot.templateId!, configOf({ ...slot, ...changes }));

  return {
  characterId: null,
  records: [],
  slots: [],

  load: async characterId => {
    const records = await session.repo.listTalentSlots(characterId);
    set({ characterId, records, slots: installedViews(records) });
  },

  /**
   * 創角配置（§ 51.3.3、§ 51.7）：5 個 T1 格，直接安裝在預設配置並設定內容。
   * 已經有資料就不重發。
   */
  grantStartingIfEmpty: async characterId => {
    const existing = await session.repo.countTalentSlots(characterId);
    if (existing > 0) return;

    await session.repo.transaction(async () => {
      for (let i = 0; i < STARTING_SLOT_COUNT; i++) {
        const layout = STARTING_LAYOUT[i];
        await session.repo.addTalentSlot({
          characterId,
          tier: 1,
          configs: {
            [DEFAULT_TEMPLATE_ID]: {
              assignedType: layout.type,
              order: i,
              enabled: true,
              conditions: layout.conditions,
              action: layout.action,
              extraActions: [],
            },
          },
        });
      }
    });
    await get().load(characterId);
  },

  reset: () => set({ characterId: null, records: [], slots: [] }),

  /**
   * 安裝天賦格到這份配置的某個類型，其他配置不受影響（§ 51.3.2）。
   * 這份配置拆下過就復原當時的設定，不適用新類型的槽位清空；沒裝過從空白開始。
   */
  installSlot: async (slotId, type, templateId) => {
    const { records, slots, characterId } = get();
    if (characterId === null || !TALENT_TYPES.includes(type)) return;
    if (!session.game.getState().scriptTemplates.some(t => t.id === templateId)) return;
    const record = records.find(r => r.id === slotId);
    if (!record || isInstalledIn(record, templateId)) return;

    const sameType = slots.filter(s => s.assignedType === type && s.templateId === templateId);
    if (sameType.length >= TALENT_INSTALL_MAX) return;
    const nextOrder = sameType.reduce((max, s) => Math.max(max, s.order ?? -1), -1) + 1;

    const current = slotView(record, templateId);
    await session.repo.setTalentSlotConfig(slotId, templateId, configOf({
      ...current,
      assignedType: type,
      order: nextOrder,
      ...keepApplicable(current, type),
    }));
    await get().load(characterId);
  },

  /**
   * 從使用中的配置拆下 → 回背包。**這份配置的設定原樣保留**（§ 51.3.4），
   * 在同一份配置重新安裝到同類型即復原。
   */
  uninstallSlot: async slotId => {
    const { characterId } = get();
    const slot = installedView(slotId);
    if (characterId === null || !slot) return;
    await writeView(slot, { assignedType: null, order: null });
    await get().load(characterId);
  },

  /** 重排天賦格（§ 51.3.1）。順序決定判定優先權 */
  reorderSlot: async (slotId, toOrder) => {
    const { characterId, slots } = get();
    if (characterId === null) return;
    const moving = installedView(slotId);
    if (!moving) return;

    const siblings = slots
      .filter(s => s.assignedType === moving.assignedType && s.templateId === moving.templateId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const without = siblings.filter(s => s.id !== slotId);
    const clamped = Math.max(0, Math.min(toOrder, without.length));
    without.splice(clamped, 0, moving);

    await session.repo.transaction(async () => {
      for (let i = 0; i < without.length; i++) {
        await writeView(without[i], { order: i });
      }
    });
    await get().load(characterId);
  },

  /** 停用的天賦格照樣組進規則，但帶 `enabled: false`，由 evaluator 跳過 */
  toggleSlot: async slotId => {
    const { characterId } = get();
    if (characterId === null) return;
    const slot = installedView(slotId);
    if (!slot) return;
    await writeView(slot, { enabled: !slot.enabled });
    await get().load(characterId);
  },

  /**
   * 設定槽位。同一個 `ruleId` 可出現在任意多個天賦格（§ 51.5.1），
   * 所以這裡不必去別處清位置 —— 沒有「一實體一格」要維護。
   */
  setEntry: async (slotId, slotIndex, ruleId) => {
    const { characterId } = get();
    if (characterId === null || !isSlotPos(slotIndex)) return;
    const slot = installedView(slotId);
    if (!slot) return;

    let entry: TalentSlotEntry | null = null;
    if (ruleId !== null) {
      if (!canPlaceRule(ruleId, slot, slotIndex)) return;
      entry = { ruleId, params: defaultParams(ruleId) };
    }
    await writeView(slot, withEntry(slot, slotIndex, entry));
    await get().load(characterId);
  },

  setEntryParams: async (slotId, slotIndex, params) => {
    const { characterId } = get();
    if (characterId === null || !isSlotPos(slotIndex)) return;
    const slot = installedView(slotId);
    if (!slot) return;
    const current = entryAt(slot, slotIndex);
    if (!current) return;
    const clean = sanitizeParams(current.ruleId, params);
    if (!clean) return;
    await writeView(slot, withEntry(slot, slotIndex, { ...current, params: clean }));
    await get().load(characterId);
  },

  addActionSlot: async slotId => {
    const { characterId } = get();
    if (characterId === null) return;
    const slot = installedView(slotId);
    if (!slot || !supportsExtraActions(slot) || conditionSlotCount(slot) <= 1) return;
    await writeView(slot, {
      conditions: paddedConditions(slot).slice(0, -1),
      extraActions: [...(slot.extraActions ?? []), null],
    });
    await get().load(characterId);
  },

  removeActionSlot: async (slotId, actionIndex) => {
    const { characterId } = get();
    if (characterId === null || !Number.isSafeInteger(actionIndex)) return;
    const slot = installedView(slotId);
    if (!slot || actionIndex < 1 || actionIndex >= actionSlotCount(slot)) return;
    await writeView(slot, {
      conditions: [...paddedConditions(slot), null],
      extraActions: (slot.extraActions ?? []).filter((_, i) => i !== actionIndex - 1),
    });
    await get().load(characterId);
  },

  /**
   * 天賦格合成：同 tier ×2 → T+1 ×1，**必定成功**（§ 51.5.2）。
   * 只吃每份配置都沒安裝的；純換算、產物確定，沒有成功率表 —— 這是系統唯一的合成。
   */
  fuseSlots: async tier => {
    const { characterId, records } = get();
    if (characterId === null || tier >= 4) return null;
    const templateIds = session.game.getState().scriptTemplates.map(t => t.id);
    const pool = uninstalledSlots(records, templateIds).filter(r => r.tier === tier);
    if (pool.length < FUSE_INPUT_COUNT) return null;

    const consumed = pool.slice(0, FUSE_INPUT_COUNT);
    const produced: TalentSlotRecord = { characterId, tier: (tier + 1) as TalentSlotTier, configs: {} };
    await session.repo.transaction(async () => {
      await session.repo.bulkDeleteTalentSlots(consumed.map(r => r.id!));
      await session.repo.addTalentSlot(produced);
    });
    await get().load(characterId);
    return produced;
  },

  copyTemplate: async (fromId, toId) => {
    const { characterId, records } = get();
    if (characterId === null) return;
    await session.repo.transaction(async () => {
      for (const r of records) {
        const config = r.configs[fromId];
        if (config) await session.repo.setTalentSlotConfig(r.id!, toId, config);
      }
    });
    await get().load(characterId);
  },

  dropTemplate: async templateId => {
    const { characterId, records } = get();
    if (characterId === null) return;
    await session.repo.transaction(async () => {
      for (const r of records) {
        if (r.configs[templateId]) await session.repo.setTalentSlotConfig(r.id!, templateId, null);
      }
    });
    await get().load(characterId);
  },
  };
  });
}

export const useTalentStore = createTalentStore(defaultSession);
defaultSession.talent = useTalentStore;

/**
 * 判定用的規則（`systems/talentRules.ts`）。
 *
 * 這三個是 runner 的唯一入口 —— 讀天賦格組出既有的規則形狀，
 * **不查持有清單**（`16-tech-frontend-architecture.md` § 32.18）。
 */
export function talentCombatRules(templateId: string, slots: TalentSlot[] = useTalentStore.getState().slots): CombatRule[] {
  return buildCombatRules(slots, templateId);
}

export function talentPersistentRules(templateId: string, slots: TalentSlot[] = useTalentStore.getState().slots): PersistentRule[] {
  return buildPersistentRules(slots, templateId);
}

export function talentVillageRules(templateId: string, slots: TalentSlot[] = useTalentStore.getState().slots): VillageRule[] {
  return buildVillageRules(slots, templateId);
}
