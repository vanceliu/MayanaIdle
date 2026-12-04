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
  defaultConditionCount,
  emptyConditions,
  isSlotInstalled,
  slotActions,
  supportsExtraActions,
  type TalentSlot,
  type TalentSlotEntry,
  type TalentSlotTier,
  type TalentType,
} from '../models/talent';
import { STARTING_LAYOUT, getTalentRuleDef } from '../db/seed/talentSeeds';
import { defaultParams, sanitizeParams } from '../models/talentParams';
import { buildCombatRules, buildPersistentRules, buildVillageRules } from '../systems/talentRules';
import type { CombatRule, PersistentRule } from '../models/scriptEngine';
import type { VillageRule } from '../models/villageScript';
import { defaultSession, type Session } from './session';

export interface TalentState {
  characterId: number | null;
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

  fuseSlots: (tier: TalentSlotTier) => Promise<TalentSlot | null>;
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

/** 完全沒安裝在任何天賦配置裡的天賦格。合成只能吃這一種（§ 51.5.2） */
export function uninstalledSlots(slots: TalentSlot[]): TalentSlot[] {
  return slots.filter(s => !isSlotInstalled(s));
}

/**
 * 這份天賦配置可動用的天賦格（§ 51.3.2）：沒安裝的 ＋ 擺在別份配置裡的。
 * 全新的排在前面 —— 手上有閒置格時不該去動別份配置。
 */
export function availableSlots(slots: TalentSlot[], templateId: string): TalentSlot[] {
  const free = slots.filter(s => !isSlotInstalled(s));
  const elsewhere = slots.filter(s => isSlotInstalled(s) && s.templateId !== templateId);
  return [...free, ...elsewhere];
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
  return create<TalentState>((set, get) => ({
  characterId: null,
  slots: [],

  load: async characterId => {
    const slots = await session.repo.listTalentSlots(characterId);
    set({ characterId, slots });
  },

  /**
   * 創角配置（§ 51.3.3、§ 51.7）：5 個 T1 格，直接安裝好並設定內容。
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
          assignedType: layout.type,
          templateId: 'default',
          order: i,
          enabled: true,
          conditions: layout.conditions,
          action: layout.action,
        });
      }
    });
    await get().load(characterId);
  },

  reset: () => set({ characterId: null, slots: [] }),

  /**
   * 安裝天賦格到某個類型。來源含別份配置裡的格子（等於搬家，§ 51.3.2）。
   * 設定跟著走，不適用新類型的槽位清空。
   */
  installSlot: async (slotId, type, templateId) => {
    const { slots, characterId } = get();
    if (characterId === null || !TALENT_TYPES.includes(type)) return;
    if (!session.game.getState().scriptTemplates.some(t => t.id === templateId)) return;
    const slot = slots.find(s => s.id === slotId);
    if (!slot) return;

    const sameType = slots.filter(s => s.assignedType === type && s.templateId === templateId);
    if (sameType.filter(s => s.id !== slotId).length >= TALENT_INSTALL_MAX) return;
    const nextOrder = sameType.reduce((max, s) => Math.max(max, s.order ?? -1), -1) + 1;

    await session.repo.updateTalentSlot(slotId, {
      assignedType: type,
      templateId,
      order: nextOrder,
      ...keepApplicable(slot, type),
    });
    await get().load(characterId);
  },

  /**
   * 拆下天賦格 → 回背包。**設定原樣保留**（§ 51.3.4）：
   * 條件與動作不是實體，沒有東西需要退回，重新安裝到同類型即復原。
   */
  uninstallSlot: async slotId => {
    const { characterId, slots } = get();
    if (characterId === null || !slots.some(s => s.id === slotId)) return;
    await session.repo.updateTalentSlot(slotId, { assignedType: null, templateId: null, order: null });
    await get().load(characterId);
  },

  /** 重排天賦格（§ 51.3.1）。順序決定判定優先權 */
  reorderSlot: async (slotId, toOrder) => {
    const { characterId, slots } = get();
    if (characterId === null) return;
    const moving = slots.find(s => s.id === slotId);
    if (!moving || !isSlotInstalled(moving)) return;

    const siblings = slots
      .filter(s => s.assignedType === moving.assignedType && s.templateId === moving.templateId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const without = siblings.filter(s => s.id !== slotId);
    const clamped = Math.max(0, Math.min(toOrder, without.length));
    without.splice(clamped, 0, moving);

    await session.repo.transaction(async () => {
      for (let i = 0; i < without.length; i++) {
        await session.repo.updateTalentSlot(without[i].id!, { order: i });
      }
    });
    await get().load(characterId);
  },

  /** 停用的天賦格照樣組進規則，但帶 `enabled: false`，由 evaluator 跳過 */
  toggleSlot: async slotId => {
    const { characterId, slots } = get();
    if (characterId === null) return;
    const slot = slots.find(s => s.id === slotId);
    if (!slot) return;
    await session.repo.updateTalentSlot(slotId, { enabled: !slot.enabled });
    await get().load(characterId);
  },

  /**
   * 設定槽位。同一個 `ruleId` 可出現在任意多個天賦格（§ 51.5.1），
   * 所以這裡不必去別處清位置 —— 沒有「一實體一格」要維護。
   */
  setEntry: async (slotId, slotIndex, ruleId) => {
    const { characterId, slots } = get();
    if (characterId === null || !isSlotPos(slotIndex)) return;
    const slot = slots.find(s => s.id === slotId);
    if (!slot) return;

    let entry: TalentSlotEntry | null = null;
    if (ruleId !== null) {
      if (!canPlaceRule(ruleId, slot, slotIndex)) return;
      entry = { ruleId, params: defaultParams(ruleId) };
    }
    await session.repo.updateTalentSlot(slotId, withEntry(slot, slotIndex, entry));
    await get().load(characterId);
  },

  setEntryParams: async (slotId, slotIndex, params) => {
    const { characterId, slots } = get();
    if (characterId === null || !isSlotPos(slotIndex)) return;
    const slot = slots.find(s => s.id === slotId);
    if (!slot) return;
    const current = entryAt(slot, slotIndex);
    if (!current) return;
    const clean = sanitizeParams(current.ruleId, params);
    if (!clean) return;
    await session.repo.updateTalentSlot(slotId, withEntry(slot, slotIndex, { ...current, params: clean }));
    await get().load(characterId);
  },

  addActionSlot: async slotId => {
    const { characterId, slots } = get();
    if (characterId === null) return;
    const slot = slots.find(s => s.id === slotId);
    if (!slot || !supportsExtraActions(slot) || conditionSlotCount(slot) <= 1) return;
    await session.repo.updateTalentSlot(slotId, {
      conditions: paddedConditions(slot).slice(0, -1),
      extraActions: [...(slot.extraActions ?? []), null],
    });
    await get().load(characterId);
  },

  removeActionSlot: async (slotId, actionIndex) => {
    const { characterId, slots } = get();
    if (characterId === null || !Number.isSafeInteger(actionIndex)) return;
    const slot = slots.find(s => s.id === slotId);
    if (!slot || actionIndex < 1 || actionIndex >= actionSlotCount(slot)) return;
    await session.repo.updateTalentSlot(slotId, {
      conditions: [...paddedConditions(slot), null],
      extraActions: (slot.extraActions ?? []).filter((_, i) => i !== actionIndex - 1),
    });
    await get().load(characterId);
  },

  /**
   * 天賦格合成：同 tier ×2 → T+1 ×1，**必定成功**（§ 51.5.2）。
   * 純換算、產物確定，沒有成功率表 —— 這是系統唯一的合成。
   */
  fuseSlots: async tier => {
    const { characterId, slots } = get();
    if (characterId === null || tier >= 4) return null;
    const pool = uninstalledSlots(slots).filter(s => s.tier === tier);
    if (pool.length < FUSE_INPUT_COUNT) return null;

    const consumed = pool.slice(0, FUSE_INPUT_COUNT);
    const nextTier = (tier + 1) as TalentSlotTier;
    const produced: TalentSlot = {
      characterId,
      tier: nextTier,
      assignedType: null,
      templateId: null,
      order: null,
      enabled: true,
      conditions: emptyConditions(nextTier),
      action: null,
    };
    await session.repo.transaction(async () => {
      await session.repo.bulkDeleteTalentSlots(consumed.map(s => s.id!));
      await session.repo.addTalentSlot(produced);
    });
    await get().load(characterId);
    return produced;
  },
}));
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
