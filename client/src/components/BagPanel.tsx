import { useState, useRef, useEffect, useMemo } from 'react';
import { getBuffPotionType } from '../models/buffPotion';
import { LUCKY_POTION_ITEM_ID } from '../models/luckyPotion';
import { useGameStore, type PendingDiscard } from '../stores/gameStore';
import { buildBagLayout, moveBagSlot, moveBagSlots, sortBagLayout, type BagDragPayload, type BagSlotMap } from '../models/bagLayout';
import {
  buildTalentBagCells,
  sortTalentBag,
} from '../models/talentBag';
import { useTalentStore, availableSlots } from '../stores/talentStore';
import { BagTooltip, anchorOf, type AnchorRect } from './BagTooltip';
import { useDragStore, type DragItem, type DropTarget } from '../stores/dragStore';
import { useLongPress } from '../hooks/useLongPress';
import { toQuickSlotEntry, isSameQuickSlotEntry, quickSlotLabel, QUICK_SLOT_COUNT } from '../models/quickSlot';
import { POTION_CONFIG, POTION_TYPES, SPEED_POTION_CONFIG, getPotionName, type SpeedPotionType, getPotionCount, getBagMaxSlots } from '../stores/gameStore';
import { SLOT_ORDER, type EquipmentInstance, type EquippedGear, type EquipSlot } from '../models/equipment';
import type { BagItem } from '../models/bagItem';
import { GameIcon } from './GameIcon';
import { getEquipIcon } from '../models/iconMap';
import { isCureItem, getCureItem, hasCurableDebuff } from '../models/cureItem';
import { getTownScrollByItemId } from '../models/townScroll';
import { useEquipmentTemplates } from '../hooks/useEquipmentTemplates';
import { getEquipmentInstanceTierColor } from '../models/equipmentTier';
import { isSigilItemId } from '../models/sigil';
import { getArenaBox, isArenaTicketItemId } from '../systems/arenaBox';
import { findEventGiftTable, isEventCurrencyItemId } from '../models/seasonalEvent';
import { EventGiftRateWindow } from './EventGiftRateWindow';
import { BagTalentTab } from './BagTalentTab';
import { BagGrid, rowsForSlots } from './BagGrid';
import { getShortName } from '../models/bagItem';
import { BagCellVisual, BagItemTooltipBody, type BagGridItem } from './BagCell';
import { CLICK_SLOP } from '../hooks/usePressDrag';
import {
  getEnhanceScroll, canScrollTarget, isEnhanceable, type EnhanceOutcome,
  type EnhanceScroll,
} from '../systems/enhanceScroll';
import { EnhanceRateWindow } from './EnhanceRateWindow';
import { useOneShotFx } from './town/useOneShotFx';
import { useLatestSent } from '../hooks/useLatestSent';

/**
 * 指定目標模式。`scroll` 是「點卷軸 → 點裝備」的強化，`rate` 是機率查詢。
 * 兩者的選取與取消完全相同，只差最後對目標做什麼。
 */
type TargetingMode =
  | { kind: 'scroll'; scroll: EnhanceScroll; label: string }
  | { kind: 'rate' };

function scrollTargetLabel(scroll: EnhanceScroll): string {
  const category = scroll.category === 'weapon' ? '武器' : '防具';
  return scroll.variant === 'minus' ? `要降級的${category}` : `要強化的${category}`;
}

/**
 * 強化演出（`48-vfx.md` § 48.4）。背包格 `overflow: hidden` 會切掉光環與碎片，
 * 所以演出不畫在格子裡，而是照格子當下的位置疊一層 fixed 覆蓋層。
 * 失敗時裝備已從背包移除，覆蓋層自己畫一份 `ghost` 把碎裂演完。
 */
interface BagEnhanceFx {
  kind: EnhanceOutcome['fx'];
  rect: { left: number; top: number; width: number; height: number };
  label?: string;
  ghost?: EquipmentInstance;
}

const SHARD_INDEXES = [1, 2, 3, 4, 5, 6];

/**
 * 一次按壓在多選（§ 35.1.5）下的意義。
 * `multi-shift`：Shift＋按下已切換；`multi-toggle`：觸控多選中，放開才切換（長按要能開選單）；
 * `multi-exit`：不按 Shift 按在已選格，放開＝回到該格單選、拖曳＝整組拖。
 */
type PressMode = 'normal' | 'multi-shift' | 'multi-toggle' | 'multi-exit';

/** 多項丟棄的請求（§ 35.5.3）。裝備中不列入 */
function discardEntriesOf(items: BagGridItem[]): PendingDiscard[] {
  const entries: PendingDiscard[] = [];
  for (const item of items) {
    if (item.equippedSlot) continue;
    if (item.equipment) {
      entries.push({ kind: 'equipment', name: item.name, maxAmount: 1, equipmentId: item.equipment.id });
    } else if (item.itemId != null) {
      entries.push({ kind: 'bag', name: item.name, itemId: item.itemId, maxAmount: item.count ?? 1 });
    }
  }
  return entries;
}

function isTownScroll(itemId: number): boolean {
  return getTownScrollByItemId(itemId) != null;
}

/** 背包格對應的道具定義。一律以 id 反查 seed（§ 99.1），不用名稱 */
/** 背包格子與印記抽屜的內容，由 store 狀態推導（§ 35.1、§ 35.20） */
function buildBagCells(
  bagItems: BagItem[],
  equippedGear: EquippedGear,
  inventory: EquipmentInstance[],
): { gridItems: BagGridItem[]; sigilItems: BagGridItem[]; ticketItems: BagGridItem[] } {
  const gridItems: BagGridItem[] = [];

  const basicPotionIds = new Set(Object.values(POTION_CONFIG).map(c => c.itemId));

  for (const potionType of POTION_TYPES) {
    const count = getPotionCount(bagItems, potionType);
    if (count > 0) {
      gridItems.push({ id: `potion-${potionType}`, type: 'potion', name: getPotionName(potionType), itemId: POTION_CONFIG[potionType].itemId, count, potionType });
    }
  }

  for (const item of bagItems) {
    if (item.type === 'potion' && !basicPotionIds.has(item.itemId)) {
      const spt: SpeedPotionType | undefined =
        item.itemId === SPEED_POTION_CONFIG.green.itemId ? 'green'
        : item.itemId === SPEED_POTION_CONFIG['enhanced-green'].itemId ? 'enhanced-green'
        : undefined;
      gridItems.push({
        id: `bag-${item.itemId}`,
        type: 'potion',
        name: item.name,
        itemId: item.itemId,
        count: item.amount,
        speedPotionType: spt,
        buffPotionType: getBuffPotionType(item.itemId),
        luckyPotion: item.itemId === LUCKY_POTION_ITEM_ID || undefined,
        cureItemId: isCureItem(item.itemId) ? item.itemId : undefined,
      });
    }
  }

  /*
   * § 35.20：印記收在底部抽屜，**完全不進 gridItems** ——
   * 格數、整理、拖曳位置都不該看到它。
   */
  const sigilItems: BagGridItem[] = [];
  /** § 35.20.5：競技場票券同樣不佔格，收在印記旁的票券抽屜 */
  const ticketItems: BagGridItem[] = [];

  for (const item of bagItems) {
    if (item.type === 'potion') continue;
    const cell: BagGridItem = { id: `bag-${item.itemId}`, type: item.type, name: item.name, itemId: item.itemId, count: item.amount };
    if (isSigilItemId(item.itemId)) sigilItems.push(cell);
    else if (isArenaTicketItemId(item.itemId)) ticketItems.push(cell);
    else gridItems.push(cell);
  }

  /*
   * § 35.1：穿上不等於離開背包 —— 裝備中的裝備照樣佔一格，只是多一個「裝備中」標記。
   * 格子 id 用裝備實例 id，穿脫時同一件東西的 id 不變。
   *
   * § 35.1.3：**裝備中與背包裝備排在同一個序列裡**，依實例 id（取得順序）排，
   * 不可分兩段推入。位置只由整理或拖曳改變。
   */
  const allEquipment: { item: EquipmentInstance; slot?: EquipSlot }[] = [];
  for (const slot of SLOT_ORDER) {
    const item = equippedGear[slot];
    if (item) allEquipment.push({ item, slot });
  }
  for (const item of inventory) {
    allEquipment.push({ item });
  }
  allEquipment.sort((a, b) => (a.item.id ?? Infinity) - (b.item.id ?? Infinity));

  for (const { item, slot } of allEquipment) {
    gridItems.push({ id: `equip-${item.id}`, type: 'equipment', name: item.name, equipment: item, equippedSlot: slot });
  }

  return { gridItems, sigilItems, ticketItems };
}

export function BagPanel() {
  /** § 35.20／§ 35.20.5：底部抽屜（印記／票券），同時只開一個。不持久化，重開回到收合 */
  const [drawer, setDrawer] = useState<'sigil' | 'ticket' | null>(null);
  /** § 35.21 背包分頁。不持久化：切分頁是當下的動作，不是設定 */
  const [bagTab, setBagTab] = useState<'normal' | 'talent'>('normal');
  /**
   * 天賦分頁的順序。整理一次性落位、位置持久化（§ 35.21.1）。
   * 存在角色資料裡（線上模式即 server），換角色時跟著角色一起載入。
   */
  const setTalentBagOrder = useGameStore(s => s.setTalentBagOrder);
  const talentOrderSent = useLatestSent(useGameStore(s => s.talentBagOrder), useGameStore(s => s.character?.id));
  const talentOrder = talentOrderSent.latest();
  const setTalentOrder = (next: BagSlotMap) => talentOrderSent.send(next, setTalentBagOrder);
  const talentRecords = useTalentStore(s => s.records);
  const activeTemplateId = useGameStore(s => s.activeTemplateId);

  /** 天賦分頁的整理。把當下的排序結果整批寫成位置 */
  function handleTalentSort() {
    const cells = buildTalentBagCells(availableSlots(talentRecords, activeTemplateId));
    const next = sortTalentBag(cells);
    setTalentOrder(next);
  }
  const [tooltip, setTooltip] = useState<{ item: BagGridItem; anchor: AnchorRect } | null>(null);
  /** `group`：在已選格開的選單（§ 35.1.5），開啟當下的已選格依版面順序；`touch`：由長按開啟 */
  const [contextMenu, setContextMenu] = useState<{
    item: BagGridItem; x: number; y: number; touch: boolean; group: BagGridItem[] | null;
  } | null>(null);
  /**
   * 「移動」模式選中的格子（`47-mobile.md`）。`group` 為多重移動（§ 35.1.5）。
   *
   * 觸控裝置**不做拖曳** —— 長按已經被次要選單佔走，再把拖曳疊上去只會互相誤觸，
   * 而背包格擠在一起、手指又比游標粗，拖錯格的成本比多點一下高。
   * 改成選單裡選「移動」→ 點目標格，兩下完成，滑鼠玩家照樣可以用。
   */
  const [moving, setMoving] = useState<{ ids: string[]; group: boolean } | null>(null);
  /** § 35.1.5 多選中的格子。非空＝多選中 */
  const [multiIds, setMultiIds] = useState<string[]>([]);
  /** 整組拖曳的來源索引；單格拖曳為 null */
  const [dragGroup, setDragGroup] = useState<number[] | null>(null);
  /**
   * 指定目標模式：卷軸強化與機率查詢共用同一套（`35-inventory-constraints.md` § 35.5.5）。
   * 模式中所有點擊都被它接管，不會落到原本的使用／裝備／移動。
   */
  const [targeting, setTargeting] = useState<TargetingMode | null>(null);
  // 提示一律走 log：背包版面不因為點了什麼而位移，插一列提示會把整片格子往下推
  /** 機率視窗要看的裝備。由指定目標模式選出來 */
  const [rateTarget, setRateTarget] = useState<EquipmentInstance | null>(null);
  /** 禮物機率視窗要看的活動貨幣（`58-seasonal-event.md` § 58.8） */
  const [giftRateItemId, setGiftRateItemId] = useState<number | null>(null);
  const { fx: enhanceFx, play: playEnhanceFx } = useOneShotFx<BagEnhanceFx>();

  // 拖曳狀態由 dragStore 統一持有：落點可能在背包外（快捷格／地圖），
  // 每個目標各自記一份 hover 狀態會對不起來
  const dragItem = useDragStore(s => s.item);
  const dragOver = useDragStore(s => s.over);
  /**
   * 背包一律點兩次才動作：第一次選取、第二次才使用／裝備。
   * 一格一格擠在一起，手滑就喝掉藥水或換掉整套裝備，代價比多點一下高。
   */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  /** 這次按壓的起點：判斷放開時算不算「點擊」，以及是不是剛選起來的那一下 */
  const pressRef = useRef<{
    id: string;
    x: number;
    y: number;
    justSelected: boolean;
    /** 按住的是哪一格（長按開選單、拖曳起手都要知道） */
    item: BagGridItem;
    index: number;
    /** 觸控不走拖曳（見 `moving`），起手判定要分流 */
    touch: boolean;
    mode: PressMode;
  } | null>(null);

  const character = useGameStore(s => s.character);
  const inventory = useGameStore(s => s.inventory);
  const bagItems = useGameStore(s => s.bagItems);
  const equippedGear = useGameStore(s => s.equippedGear);
  const equipItem = useGameStore(s => s.equipItem);
  const unequipItem = useGameStore(s => s.unequipItem);
  const drinkPotionByType = useGameStore(s => s.usePotionByType);
  const readTownScroll = useGameStore(s => s.useTownScroll);
  const applyCureItem = useGameStore(s => s.useCureItem);
  const assignQuickSlot = useGameStore(s => s.assignQuickSlot);
  const pushSystemLog = useGameStore(s => s.pushSystemLog);
  /** § 35.1.3：格子位置持久化在 store，拖曳與整理共用同一條寫入路徑 */
  const characterId = useGameStore(s => s.character?.id);
  const setBagSlotMap = useGameStore(s => s.setBagSlotMap);
  // 整份覆寫：送出後、回覆前的版面與下一次移動以本機最後送出的位置為準（`97-selfhosted-server.md` § 97.2）
  const slotMapSent = useLatestSent(useGameStore(s => s.bagSlotMap), characterId);
  const slotMap = slotMapSent.latest();
  const setSlotMap = (next: BagSlotMap) => slotMapSent.send(next, setBagSlotMap);
  const quickSlots = useGameStore(s => s.quickSlots);
  const activeEffects = useGameStore(s => s.activeEffects);
  const templates = useEquipmentTemplates();

  const { gridItems, sigilItems, ticketItems } = useMemo(
    () => buildBagCells(bagItems, equippedGear, inventory),
    [bagItems, equippedGear, inventory],
  );

  // Esc 退出指定目標。面板不吃鍵盤焦點，所以掛在 window 上
  useEffect(() => {
    if (!targeting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setTargeting(null);
      useGameStore.getState().pushSystemLog('已取消選擇目標');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [targeting]);

  // Esc 結束多選
  const multiActive = multiIds.length > 0;
  useEffect(() => {
    if (!multiActive) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMultiIds([]); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [multiActive]);

  // 選取的東西離開背包（用掉、穿上、賣掉、丟棄）後把選取狀態收掉。
  // 兩個分頁的格子都可能被選取，所以一起看。
  if (selectedId != null && ![...gridItems, ...sigilItems, ...ticketItems].some(i => i.id === selectedId)) {
    setSelectedId(null);
  }
  const gridIds = new Set(gridItems.map(i => i.id));
  if (multiIds.some(id => !gridIds.has(id))) {
    setMultiIds(multiIds.filter(id => gridIds.has(id)));
  }
  const multiSet = new Set(multiIds);

  /*
   * § 35.17：剔除已不在版面上的位置（賣掉、存進倉庫、丟棄）。
   * 拖曳與整理寫入的 slotMap 本來就是乾淨的，這裡處理的是
   * 「擺好之後物品才消失」留下的殘留，避免存檔無限累積。
   */
  useEffect(() => {
    const alive = new Set(gridItems.map(i => i.id));
    const ids = Object.keys(slotMap);
    if (!ids.some(id => !alive.has(id))) return;
    const next: BagSlotMap = {};
    for (const id of ids) {
      if (alive.has(id)) next[id] = slotMap[id];
    }
    setSlotMap(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gridItems, slotMap]);

  const usedSlots = gridItems.length;
  // § 35.1：背包格數 = 基礎 60 + 腰帶的 bonusBagSlots
  const maxSlots = getBagMaxSlots(equippedGear);

  // 手動位置優先，其餘依預設順序流入剩餘空格
  const layout = buildBagLayout(gridItems, slotMap, maxSlots);

  /** 把格子搬到目標索引（拖放與「移動」模式共用同一條路徑） */
  function moveTo(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) return;
    setSlotMap(moveBagSlot(layout, slotMap, fromIndex, toIndex));
  }

  /** 多重移動（§ 35.1.5）。移動後多選保留 */
  function moveGroupTo(fromIndexes: number[], toIndex: number) {
    setSlotMap(moveBagSlots(layout, slotMap, fromIndexes, toIndex));
  }

  /** 多選中的格子，依版面順序 */
  function multiSelectedCells(): BagGridItem[] {
    return layout.filter((i): i is BagGridItem => i != null && multiSet.has(i.id));
  }

  /** 切換一格的多選；第一次切換時原本的單選格一併加入（§ 35.1.5） */
  function toggleMulti(id: string) {
    const carried = selectedId != null && selectedId !== id && gridIds.has(selectedId) ? selectedId : null;
    setMultiIds(prev => {
      const base = prev.length === 0 && carried ? [carried] : prev;
      return base.includes(id) ? base.filter(x => x !== id) : [...base, id];
    });
    setSelectedId(null);
  }

  function requestGroupDiscard(items: BagGridItem[]) {
    const entries = discardEntriesOf(items);
    if (entries.length > 0) useGameStore.getState().requestDiscardBatch(entries);
  }

  /** 這一格拖出去時要交給快捷格／地圖的描述（§ 35.5.3） */
  function dragPayloadOf(item: BagGridItem): BagDragPayload {
    return item.equipment
      ? { kind: 'equipment', name: item.name, amount: 1, equipmentId: item.equipment.id, equipped: item.equippedSlot != null }
      : { kind: 'bag', name: item.name, itemId: item.itemId, amount: item.count ?? 1 };
  }

  /**
   * 落點處理。三個目標的語意都不一樣，但**一律由拖曳來源決定**——
   * 快捷格綁定與丟棄都是全域 store action，來源這裡就做得完，
   * 不必讓每個目標各自去解析拖曳負載。
   */
  function applyDrop(target: DropTarget | null, item: DragItem, group: number[] | null) {
    if (!target) return;
    /*
     * 技能拖曳由 `SkillPanel` 自己落地（§ 35.7.3）。這裡只會收到背包自己發起的拖曳，
     * 但型別上 payload 是聯集，早退比在下面每一處補 `?.` 清楚。
     */
    if (item.payload.kind === 'skill') return;
    // § 35.1.5：整組拖曳。快捷格只綁拖起的那一格，走下方單格路徑
    if (group && target.kind === 'bag-slot') {
      moveGroupTo(group, target.index);
      return;
    }
    if (group && target.kind === 'map') {
      requestGroupDiscard(group.map(i => layout[i]).filter((i): i is BagGridItem => i != null));
      return;
    }
    if (target.kind === 'bag-slot') {
      moveTo(item.fromIndex, target.index);
      return;
    }
    if (target.kind === 'quick-slot') {
      // 天賦的東西不能綁快捷格：不是道具，也沒有「使用」這個動作
      if (item.payload.kind === 'talent-affix' || item.payload.kind === 'talent-slot-item') return;
      const entry = toQuickSlotEntry(
        item.payload.kind,
        item.payload.itemId ?? -1,
        item.payload.equipmentId,
        item.payload.name,
      );
      if (entry) assignQuickSlot(target.index, entry);
      return;
    }
    // 天賦的東西不進地圖丟棄流程：不佔格、沒有丟棄的動機（§ 35.21.1）
    if (item.payload.kind === 'talent-affix' || item.payload.kind === 'talent-slot-item') return;
    // § 35.9：裝備中的東西不能丟，先脫下來才算數
    if (item.payload.equipped) return;
    // § 35.5.3：丟到地圖上＝丟棄，需二次確認（DiscardConfirmModal）
    useGameStore.getState().requestDiscard({
      kind: item.payload.kind,
      name: item.payload.name,
      itemId: item.payload.itemId,
      maxAmount: item.payload.kind === 'equipment' ? 1 : item.payload.amount,
      equipmentId: item.payload.equipmentId,
    });
  }

  /**
   * 整理（§ 35.8）：**一次性落位，非 toggle** ——
   * 把當下的排序結果整批寫成位置，不保留整理前的快照。
   * 整理過後每個項目都有明確格子，新獲得的物品因此不會再插隊到分類中間。
   */
  function handleSort() {
    setSlotMap(sortBagLayout(gridItems, maxSlots));
    setMoving(null);
  }

  function showTooltipFor(el: HTMLElement, item: BagGridItem) {
    // 落點與邊界翻轉都在 `BagTooltip` 裡算（§ 35.6.4），這裡只給錨點
    setTooltip({ item, anchor: anchorOf(el) });
  }

  function handleMouseEnter(e: React.MouseEvent, item: BagGridItem) {
    showTooltipFor(e.currentTarget as HTMLElement, item);
  }

  function handleMouseLeave() {
    setTooltip(null);
  }

  function openContextMenu(item: BagGridItem, x: number, y: number, touch: boolean) {
    setTooltip(null);
    setMoving(null);
    setContextMenu({ item, x, y, touch, group: multiSet.has(item.id) ? multiSelectedCells() : null });
  }

  function handleContextMenu(e: React.MouseEvent, item: BagGridItem) {
    e.preventDefault();
    openContextMenu(item, e.clientX, e.clientY, false);
  }

  /**
   * 長按＝右鍵（`47-mobile.md`）。手機沒有右鍵，不接這條路徑等於「設快捷鍵」與「丟棄」
   * 在手機上不存在。
   *
   * hook 只能在元件頂層呼叫，不能在 `layout.map()` 裡每格開一個，
   * 所以「按住的是哪一格」從 `pressRef` 讀 —— 格子的 pointerdown 一定先跑。
   */
  const longPress = useLongPress(point => {
    const press = pressRef.current;
    if (!press) return;
    openContextMenu(press.item, point.clientX, point.clientY, press.touch);
  });

  function handleAssignSlot(slotIdx: number) {
    if (!contextMenu) return;
    const item = contextMenu.item;
    const entry = toQuickSlotEntry(
      item.equipment ? 'equipment' : 'bag',
      item.itemId ?? -1,
      item.equipment?.id,
      item.name,
    );
    if (!entry) return;
    assignQuickSlot(slotIdx, entry);
    setContextMenu(null);
  }

  function handleDiscard() {
    if (!contextMenu) return;
    const item = contextMenu.item;
    // 選單本來就不顯示這顆按鈕；這裡是第二道保險，裝備中一律不可丟
    if (item.equippedSlot) return;
    if (item.equipment) {
      useGameStore.getState().discardInventoryItem(item.equipment.id!);
    } else if (item.itemId != null) {
      useGameStore.getState().discardBagItem(item.itemId);
    }
    setContextMenu(null);
  }

  /** 第二次點擊才執行的實際動作 */
  function activate(item: BagGridItem) {
    if (item.potionType) {
      drinkPotionByType(item.potionType);
    } else if (item.cureItemId != null) {
      applyCureItem(item.cureItemId);
    } else if (item.speedPotionType) {
      useGameStore.getState().useSpeedPotion(item.speedPotionType);
    } else if (item.buffPotionType) {
      useGameStore.getState().useBuffPotion(item.buffPotionType);
    } else if (item.luckyPotion) {
      useGameStore.getState().useLuckyPotion();
    } else if (item.equippedSlot) {
      // § 35.9.2：裝備中的格子第二下是卸下（容量／腰帶溢出保護在 store 內）
      unequipItem(item.equippedSlot);
    } else if (item.equipment) {
      equipItem(item.equipment);
    } else if (item.type === 'scroll' && item.itemId != null && isTownScroll(item.itemId)) {
      readTownScroll(item.itemId);
    } else if (item.itemId != null && getArenaBox(item.itemId)) {
      // 失敗訊息由 store／遠端 action 寫進系統訊息
      void Promise.resolve(useGameStore.getState().openArenaBox(item.itemId)).catch(() => undefined);
    } else if (item.itemId != null && isEventCurrencyItemId(item.itemId)) {
      // 季節活動貨幣開禮物（`58-seasonal-event.md` § 58.8）；結果寫進系統訊息
      void Promise.resolve(useGameStore.getState().openEventGift(item.itemId)).catch(() => undefined);
    } else {
      // 強化卷軸不直接生效，第二下是「進入指定目標模式」（§ 35.5.5）
      enterScrollTargeting(item);
    }
  }

  /**
   * 點在有東西的格子以外的任何地方（空格、標題列、金幣列、面板留白）就取消選取。
   * 事件從格子往上冒泡，所以這裡用 closest 判斷來源，不必在每個子元素上擋。
   *
   * **必須綁 pointerdown 而不是 click**：click 在「按下與放開落在不同元素」時會改派到
   * 共同祖先，快速點擊時游標漂幾 px 落到格子間隙就會變成 `.bag-grid` 的 click，
   * 選取會莫名其妙被清掉。pointerdown 的 target 就是實際按下的位置，不會被改派。
   */
  function handlePanelPointerDown(e: React.PointerEvent) {
    // 只認主鍵：右鍵是快捷鍵選單，不該順手把選取清掉
    if (e.button !== 0) return;
    // 操作選單（含關閉選單的遮罩）屬於選單本身，不是「點在別處」
    if ((e.target as HTMLElement).closest?.('.bag-context-menu, .context-menu-overlay')) return;
    // 移動模式要能點到空格，所以只有「連格子都沒點到」才取消
    if (!(e.target as HTMLElement).closest?.('.bag-cell')) {
      setMoving(null);
      // 格子以外的地方（面板留白、標題列）點下去就退出指定目標
      cancelTargeting();
    }
    if (!(e.target as HTMLElement).closest?.('.bag-cell:not(.empty)')) {
      setSelectedId(null);
      // 多重移動以空格為目標時多選保留（§ 35.1.5）
      if (!(moving?.group && (e.target as HTMLElement).closest?.('.bag-cell'))) setMultiIds([]);
      // 觸控沒有 mouseleave，詳情要跟著取消選取一起收
      setTooltip(null);
    }
  }

  /**
   * 選取在 **pointerdown** 就完成 —— 拖曳本身就帶著「按下＝選到這格」的語意。
   *
   * 動作不可綁在 `click` 上：按下與放開落在不同元素時 click 會改派到共同祖先，
   * 快速點擊漂幾 px 落到格子間隙就中，症狀正是「點了沒反應」。
   */
  function handleCellPointerDown(e: React.PointerEvent, item: BagGridItem, index: number) {
    if (e.button !== 0) return;
    longPress.onPointerDown(e);
    const touch = e.pointerType === 'touch';
    let mode: PressMode = 'normal';
    if (!touch && e.shiftKey) {
      mode = 'multi-shift';
      toggleMulti(item.id);
    } else if (multiActive && touch) {
      mode = 'multi-toggle';
    } else if (multiActive && multiSet.has(item.id)) {
      mode = 'multi-exit';
    } else if (multiActive) {
      setMultiIds([]);
    }
    const justSelected = mode === 'normal' && selectedId !== item.id;
    if (justSelected) setSelectedId(item.id);
    /*
     * 觸控沒有 hover，物品詳情本來只掛在 hover tooltip 上（`47-mobile.md`）——
     * 手機玩家會完全看不到重量、詞綴、用途。改成「選取的同時把詳情叫出來」：
     * 第一次點＝選取＋看詳情，第二次點＝使用，正好是既有的兩段式流程。
     */
    if (touch && mode === 'normal') showTooltipFor(e.currentTarget as HTMLElement, item);
    pressRef.current = {
      id: item.id,
      x: e.clientX,
      y: e.clientY,
      justSelected,
      item,
      index,
      touch,
      mode,
    };
  }

  /**
   * 超過容忍距離就從「點擊」轉成拖曳。
   *
   * **必須 `setPointerCapture`**：手指／游標一離開這一格，後續的 move 與 up 就會
   * 派給別的元素，拖曳會在半路斷掉且永遠收不到落點。
   *
   * 觸控不走這條路：長按已經給了次要選單，再讓「按住滑動」變成拖曳，
   * 玩家想捲背包時每次都會抓起一格東西。觸控改用選單裡的「移動」。
   */
  function handleCellPointerMove(e: React.PointerEvent) {
    const press = pressRef.current;
    if (!press) return;
    longPress.onPointerMove(e);
    if (press.touch || useDragStore.getState().item) {
      if (useDragStore.getState().item) useDragStore.getState().move(e.clientX, e.clientY);
      return;
    }
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= CLICK_SLOP) return;

    setTooltip(null);
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    // § 35.1.5：拖起的是已選格＝整組拖
    const group = multiSet.has(press.item.id)
      ? multiSelectedCells().map(i => layout.indexOf(i))
      : null;
    setDragGroup(group);
    useDragStore.getState().begin(
      {
        fromIndex: press.index,
        payload: dragPayloadOf(press.item),
        label: group ? `${group.length} 格` : press.item.name,
      },
      e.clientX,
      e.clientY,
    );
  }

  /**
   * 執行動作綁 **pointerup**，不綁 click：
   * click 會被 dragstart 吃掉，也會在按下／放開跨元素時改派到共同祖先。
   * 真的拖起來時瀏覽器不發 pointerup（改發 dragend），所以拖曳不會誤觸使用／裝備。
   */
  function handleCellPointerUp(e: React.PointerEvent, item: BagGridItem) {
    const press = pressRef.current;
    pressRef.current = null;
    longPress.onPointerUp(e);

    // 拖曳中：這一下是「放開」，不是點擊。落點由 dragStore 判定
    const dragging = useDragStore.getState().item;
    if (dragging) {
      const group = dragGroup;
      setDragGroup(null);
      (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
      useDragStore.getState().move(e.clientX, e.clientY);
      applyDrop(useDragStore.getState().drop(), dragging, group);
      return;
    }

    // 長按已經開了選單，這一下只是手指離開螢幕，不能再算一次動作
    if (longPress.didFire()) return;
    if (!press || press.id !== item.id) return;
    // 手一定會抖，給 8px 容忍；超過就當成拖曳的起手，不算點擊
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP) return;
    if (press.mode === 'multi-shift') return;
    if (press.mode === 'multi-toggle') {
      toggleMulti(item.id);
      return;
    }
    if (press.mode === 'multi-exit') {
      setMultiIds([]);
      setSelectedId(item.id);
      return;
    }
    // 剛在這一下選起來的，放開不算「第二次點擊」
    if (press.justSelected) return;

    // 選的是「格子」不是「一次動作」：選起來就留著，之後每點一下都直接執行。
    // 連喝三瓶藥水＝點四下，而不是選一下用一下地來回切換。
    if (selectedId === item.id) activate(item);
  }

  function handleCellPointerCancel(e: React.PointerEvent) {
    pressRef.current = null;
    setDragGroup(null);
    longPress.onPointerCancel(e);
    useDragStore.getState().cancel();
  }

  /**
   * 移動模式下點任何一格＝把來源搬過來（目標有東西就互換；多重移動見 § 35.1.5）。
   * 回傳 true 代表這一下已經被移動模式吃掉，呼叫端不要再當成一般點擊。
   */
  function consumeMoveTap(toIndex: number): boolean {
    if (moving == null) return false;
    const fromIndexes = moving.ids.map(id => layout.findIndex(i => i?.id === id)).filter(i => i >= 0);
    setMoving(null);
    if (moving.group) moveGroupTo(fromIndexes, toIndex);
    else if (fromIndexes.length > 0) moveTo(fromIndexes[0], toIndex);
    return true;
  }

  /** 這一格在目前的指定目標模式下能不能點。機率查詢與卷軸共用同一組標示 */
  function isTargetable(item: BagGridItem): boolean {
    if (targeting?.kind === 'rate' && isGiftRateTarget(item)) return true;
    if (!targeting || !item.equipment) return false;
    if (targeting.kind === 'rate') return isEnhanceable(item.equipment);
    return canScrollTarget(targeting.scroll, item.equipment);
  }

  /** 機率查詢也能指定進行中活動的貨幣（看禮物機率） */
  function isGiftRateTarget(item?: BagGridItem): boolean {
    return item?.itemId != null && findEventGiftTable(Date.now(), item.itemId) !== undefined;
  }

  /** 取消指定目標。點空白、點不能當目標的東西、Esc 都走這裡 */
  function cancelTargeting() {
    if (!targeting) return;
    setTargeting(null);
    pushSystemLog('已取消選擇目標');
  }

  /**
   * 第二次點擊卷軸＝進入指定目標模式（不是直接使用）。
   * 回傳 true 代表這一下已經被卷軸吃掉。
   */
  function enterScrollTargeting(item: BagGridItem): boolean {
    const scroll = getEnhanceScroll(item.itemId);
    if (!scroll) return false;
    const label = scrollTargetLabel(scroll);
    setTargeting({ kind: 'scroll', scroll, label });
    pushSystemLog(`${item.name}：請選擇${label}（Esc 或點空白處取消）`);
    return true;
  }

  /**
   * 指定目標模式下點任何一格。回傳 true 代表這一下已經被模式吃掉，
   * 呼叫端不要再當成一般點擊 —— 否則點到藥水會順手喝掉。
   */
  function consumeTargetTap(item?: BagGridItem, cell?: Element | null): boolean {
    if (!targeting) return false;
    if (targeting.kind === 'rate' && isGiftRateTarget(item)) {
      setTargeting(null);
      setGiftRateItemId(item!.itemId!);
      return true;
    }
    const equipment = item?.equipment;
    // 空格與非裝備都是取消手勢（含「再點一次該卷軸」）
    if (!equipment) {
      cancelTargeting();
      return true;
    }
    if (targeting.kind === 'rate') {
      setTargeting(null);
      setRateTarget(equipment);
      return true;
    }
    const { scroll } = targeting;
    setTargeting(null);
    if (!canScrollTarget(scroll, equipment)) {
      pushSystemLog(`${equipment.name} 不是${targeting.label}`);
      return true;
    }
    const box = cell?.getBoundingClientRect();
    // 單機同步結算；線上模式回 Promise（server 判定）。演出兩邊共用同一段
    const settled = useGameStore.getState().enhanceWithScroll(scroll.itemId, equipment.id!, item.equippedSlot);
    const apply = (outcome: EnhanceOutcome | null) => {
      if (!outcome) return;
      pushSystemLog(outcome.message);
      // 演出不參與判定（§ 48.1）：結算已經寫完狀態，這裡只是照剛才的位置疊一層
      if (box) {
        playEnhanceFx({
          kind: outcome.fx,
          rect: { left: box.left, top: box.top, width: box.width, height: box.height },
          label: outcome.fx === 'fail' ? undefined : outcome.fx === 'still' ? '無變化' : `+${outcome.nextLevel}`,
          ghost: outcome.ghost,
        });
      }
    };
    if (settled && typeof (settled as Promise<unknown>).then === 'function') void (settled as Promise<EnhanceOutcome | null>).then(apply);
    else apply(settled as EnhanceOutcome | null);
    return true;
  }

  /** 操作提示是背包自己的事（點一次選取、再點一次執行）；數值區與交易共用 */
  function tooltipHint(item: BagGridItem) {
    const selected = selectedId === item.id;
    if (item.potionType || item.speedPotionType || item.buffPotionType) {
      return <div className="tooltip-hint">{selected ? '再點一次使用' : '點擊選取'} / 右鍵設為快捷鍵</div>;
    }
    if (item.luckyPotion) {
      return <div className="tooltip-hint">{selected ? '再點一次使用' : '點擊選取'}</div>;
    }
    if (item.cureItemId != null) {
      const def = getCureItem(item.cureItemId);
      const curable = def ? hasCurableDebuff(def, activeEffects) : false;
      return <div className="tooltip-hint">{!curable ? '沒有需要解除的狀態' : selected ? '再點一次使用' : '點擊選取'}</div>;
    }
    if (item.equipment) {
      return (
        <div className="tooltip-hint">
          {selected ? (item.equippedSlot ? '再點一次卸下' : '再點一次裝備') : '點擊選取'}
        </div>
      );
    }
    if (item.type === 'scroll' && item.name.includes('回城卷軸')) {
      return <div className="tooltip-hint">{selected ? '再點一次傳送至城鎮' : '點擊選取'}</div>;
    }
    if (item.itemId != null && getArenaBox(item.itemId)) {
      return <div className="tooltip-hint">{selected ? '再點一次開箱' : '點擊選取'}</div>;
    }
    if (item.itemId != null && isEventCurrencyItemId(item.itemId)) {
      return <div className="tooltip-hint">{selected ? '再點一次開禮物' : '點擊選取'}</div>;
    }
    if (getEnhanceScroll(item.itemId)) {
      return <div className="tooltip-hint">{selected ? '再點一次選擇強化目標' : '點擊選取'}</div>;
    }
    return null;
  }

  function renderTooltipContent(item: BagGridItem) {
    return (
      <BagItemTooltipBody
        item={item}
        templates={templates}
        activeEffects={activeEffects}
        hint={tooltipHint(item)}
      />
    );
  }

  /**
   * 開合抽屜時把殘留的互動狀態收掉：選取、tooltip、右鍵選單、移動模式
   * 都是「當前那一格」的事，抽屜一蓋上去或收起來就指向看不到的格子了。
   */
  function toggleDrawer(kind: 'sigil' | 'ticket') {
    setDrawer(open => (open === kind ? null : kind));
    setSelectedId(null);
    setTooltip(null);
    setContextMenu(null);
    setMoving(null);
    setMultiIds([]);
    setTargeting(null);
  }

  /** 格子內容。一般分頁與印記分頁只差在互動，長相完全一樣 */
  function cellVisual(item: BagGridItem) {
    return <BagCellVisual item={item} templates={templates} />;
  }

  /*
   * § 35.21：背包分頁列。「一般」＝現有格子 ＋ 印記抽屜，「天賦」＝未安裝的天賦格與鑲材。
   * 印記**維持抽屜**掛在一般分頁底下，不獨立成第三個分頁 ——
   * 八種兩排就放得下，分頁列與抽屜兩套收納語言不必並存。
   */
  if (bagTab === 'talent') {
    return (
      <div className="bag-panel">
        {/* 列數與一般分頁對齊 */}
        <BagTabs tab={bagTab} onChange={setBagTab}>
          {/* 整理鈕與一般分頁同一顆、同一個位置、同一種行為 */}
          <button className="bag-sort-toggle" onClick={handleTalentSort}>整理</button>
        </BagTabs>
        <BagTalentTab
          rows={rowsForSlots(maxSlots)}
          order={talentOrder}
          onReorder={setTalentOrder}
        />
      </div>
    );
  }

  return (
    <div className="bag-panel" ref={panelRef} onPointerDown={handlePanelPointerDown}>
      <BagTabs tab={bagTab} onChange={tab => { setBagTab(tab); setMultiIds([]); }}>
        <button className="bag-sort-toggle" onClick={handleSort}>整理</button>
        <button
          className="bag-rate-toggle"
          onClick={() => setTargeting(t => (t?.kind === 'rate' ? null : { kind: 'rate' }))}
        >
          機率
        </button>
        <span className={`bag-slots-count${usedSlots >= maxSlots ? ' danger' : usedSlots >= maxSlots * 0.9 ? ' warning' : ''}`}>
          {usedSlots}/{maxSlots}
        </span>
      </BagTabs>
      <div className="bag-gold-row">
        <span className="bag-gold-label">金幣</span>
        <span className="bag-gold-value">{(character?.gold ?? 0).toLocaleString()}</span>
      </div>
      {moving && (
        <div className="bag-move-hint" role="status">
          選擇要移到的格子（點空白處取消）
        </div>
      )}
      <div className="bag-grid-container">
        <BagGrid>
          {layout.map((item, idx) => {
            /* 落點是靠 `elementFromPoint` 命中這兩個 data 屬性，不是靠事件冒泡 ——
               拖曳期間指標被來源格 capture 住，目標格收不到任何 pointer 事件（`47-mobile.md`） */
            const dropProps = { 'data-drop-kind': 'bag-slot', 'data-drop-index': idx } as const;
            const overClass = dragOver?.kind === 'bag-slot' && dragOver.index === idx ? ' drag-over' : '';
            if (!item) {
              return (
                <div
                  key={`empty-${idx}`}
                  className={`bag-cell empty${overClass}${moving ? ' move-target' : ''}`}
                  {...dropProps}
                  onPointerDown={() => { if (!consumeTargetTap()) consumeMoveTap(idx); }}
                />
              );
            }
            return (
              <div
                key={item.id}
                className={`bag-cell ${item.type}${overClass}${
                  dragItem && (dragGroup?.includes(idx) ?? dragItem.fromIndex === idx) ? ' dragging' : ''
                }${item.equippedSlot ? ' is-equipped' : ''}${selectedId === item.id ? ' is-selected' : ''}${
                  multiSet.has(item.id) ? ' is-multi-selected' : ''
                }${
                  moving?.ids.includes(item.id) ? ' is-moving' : moving ? ' move-target' : ''
                }${targeting ? (isTargetable(item) ? ' enh-target' : ' enh-target-off') : ''}`}
                {...dropProps}
                onMouseEnter={(e) => handleMouseEnter(e, item)}
                onMouseLeave={handleMouseLeave}
                onContextMenu={(e) => handleContextMenu(e, item)}
                onPointerDown={(e) => {
                  if (consumeTargetTap(item, e.currentTarget)) return;
                  if (!consumeMoveTap(idx)) handleCellPointerDown(e, item, idx);
                }}
                onPointerMove={handleCellPointerMove}
                onPointerUp={(e) => handleCellPointerUp(e, item)}
                onPointerCancel={handleCellPointerCancel}
                /* 保險絲：捕獲被系統收走（切到別的視窗、來電）時拖曳要結束，
                   否則殘影會一直黏在指標上。正常放開時 store 已清空，這裡是 no-op */
                onLostPointerCapture={handleCellPointerCancel}
              >
                {cellVisual(item)}
              </div>
            );
          })}
        </BagGrid>
      </div>

      {/*
        § 35.20：印記抽屜。由下往上展開，**覆蓋**在背包格上方而不是把格子往上推 ——
        推擠會讓格子區高度與捲動位置跟著跳。開合狀態不持久化。
      */}
      {enhanceFx && (
        <div
          key={`bag-enh-fx-${enhanceFx.token}`}
          className={`bag-enh-fx${enhanceFx.kind === 'fail' ? ' enh-shake enh-breaking' : ''}`}
          style={{
            left: enhanceFx.rect.left, top: enhanceFx.rect.top,
            width: enhanceFx.rect.width, height: enhanceFx.rect.height,
          }}
          data-testid={enhanceFx.kind === 'fail' ? 'enh-fx-ghost' : enhanceFx.kind === 'still' ? 'enh-fx-still' : 'enh-fx-success'}
        >
          {enhanceFx.ghost && (
            <>
              <GameIcon
                name={getEquipIcon(enhanceFx.ghost.type === 'armor' ? (enhanceFx.ghost.slot || 'chest') : (enhanceFx.ghost.type || 'sword'))}
                size={24}
                color={getEquipmentInstanceTierColor(enhanceFx.ghost, templates)}
              />
              <span className="bag-cell-name">{getShortName(enhanceFx.ghost.name)}</span>
            </>
          )}
          <div className="enh-fx-layer">
            {enhanceFx.kind === 'success' && (
              <>
                <div className="enh-flash-gold" />
                <div className="enh-ring" />
                <div className="enh-ring delay" />
              </>
            )}
            {enhanceFx.kind === 'fail' && (
              <>
                <div className="enh-flash-red" />
                {SHARD_INDEXES.map(i => <div key={i} className={`enh-shard enh-shard--${i}`} />)}
              </>
            )}
            {enhanceFx.kind === 'still' && (
              <>
                <div className="enh-dim" />
                <div className="enh-flash-dull" />
              </>
            )}
            {enhanceFx.label && (
              <div className={`enh-float${enhanceFx.kind === 'still' ? ' is-still' : ''}`}>{enhanceFx.label}</div>
            )}
            <div className="enh-flash-soft" />
          </div>
        </div>
      )}

      {rateTarget && <EnhanceRateWindow item={rateTarget} onClose={() => setRateTarget(null)} />}
      {giftRateItemId != null && <EventGiftRateWindow itemId={giftRateItemId} onClose={() => setGiftRateItemId(null)} />}

      <div className="bag-sigil-dock">
      {drawer && (
        <div className="bag-sigil-drawer" role="group" aria-label={drawer === 'sigil' ? '印記' : '票券'}>
          {(drawer === 'sigil' ? sigilItems : ticketItems).length === 0 ? (
            <div className="bag-sigil-empty">{drawer === 'sigil' ? '沒有印記' : '沒有票券'}</div>
          ) : (
            <BagGrid>
              {/*
                § 35.20.3：抽屜格不做拖曳重排、不進 slotMap、不吃整理 ——
                種類固定，位置管理沒有意義。點一下只選取（沒有可執行的動作），
                選起來是為了讓觸控裝置也看得到 tooltip（§ 35.5.4）。
              */}
              {(drawer === 'sigil' ? sigilItems : ticketItems).map(item => (
                <div
                  key={item.id}
                  className={`bag-cell ${item.type}${selectedId === item.id ? ' is-selected' : ''}`}
                  onMouseEnter={(e) => handleMouseEnter(e, item)}
                  onMouseLeave={handleMouseLeave}
                  onContextMenu={(e) => handleContextMenu(e, item)}
                  onPointerDown={() => setSelectedId(item.id)}
                >
                  {cellVisual(item)}
                </div>
              ))}
            </BagGrid>
          )}
        </div>
      )}

      <div className="bag-drawer-toggles">
        {([['sigil', '印記'], ['ticket', '票券']] as const).map(([kind, label]) => (
          <button
            key={kind}
            className={`bag-sigil-toggle${drawer === kind ? ' active' : ''}`}
            aria-expanded={drawer === kind}
            onClick={() => toggleDrawer(kind)}
          >
            {label} {drawer === kind ? '▾' : '▴'}
          </button>
        ))}
      </div>
      </div>

      {tooltip && (
        <BagTooltip anchor={tooltip.anchor}>
          {renderTooltipContent(tooltip.item)}
        </BagTooltip>
      )}

      {contextMenu && (
        <>
          <div className="context-menu-overlay" onClick={() => setContextMenu(null)} />
          <div
            className="bag-context-menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            {contextMenu.group ? (
              <GroupMenuItems
                group={contextMenu.group}
                onMove={ids => { setMoving({ ids, group: true }); setContextMenu(null); }}
                onDiscard={items => { requestGroupDiscard(items); setContextMenu(null); }}
              />
            ) : (
            <>
            {toQuickSlotEntry(
              contextMenu.item.equipment ? 'equipment' : 'bag',
              contextMenu.item.itemId ?? -1,
              contextMenu.item.equipment?.id,
              contextMenu.item.name,
            ) && (
              <>
                <div className="context-menu-title">設為快捷鍵</div>
                {Array.from({ length: QUICK_SLOT_COUNT }, (_, idx) => idx).map(idx => (
                  <button
                    key={idx}
                    className="context-menu-item"
                    onClick={() => handleAssignSlot(idx)}
                  >
                    快捷鍵 {quickSlotLabel(idx)}
                    {isSameQuickSlotEntry(
                      quickSlots[idx],
                      toQuickSlotEntry(
                        contextMenu.item.equipment ? 'equipment' : 'bag',
                        contextMenu.item.itemId ?? -1,
                        contextMenu.item.equipment?.id,
                        contextMenu.item.name,
                      ),
                    ) && <span className="context-menu-active">●</span>}
                  </button>
                ))}
                <div className="context-menu-divider" />
              </>
            )}
            {/* 觸控裝置沒有拖曳（`47-mobile.md`），重排背包只剩這條路；滑鼠玩家也可以用 */}
            <button
              className="context-menu-item"
              onClick={() => {
                setMoving({ ids: [contextMenu.item.id], group: false });
                setContextMenu(null);
              }}
            >
              移動到其他格
            </button>
            {/* § 35.1.5：觸控沒有 Shift，多選由長按選單進入 */}
            {contextMenu.touch && (
              <button
                className="context-menu-item"
                onClick={() => {
                  setMultiIds([contextMenu.item.id]);
                  setSelectedId(null);
                  setTooltip(null);
                  setContextMenu(null);
                }}
              >
                多選
              </button>
            )}
            {/* § 35.9：裝備中的不給丟棄，得先卸下來 */}
            {!contextMenu.item.equippedSlot && (
              <>
                <div className="context-menu-divider" />
                <button className="context-menu-item context-menu-danger" onClick={handleDiscard}>
                  丟棄{contextMenu.item.count && contextMenu.item.count > 1 ? ' ×1' : ''}
                </button>
              </>
            )}
            </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** 已選格的選單（§ 35.1.5）。丟棄的件數不含裝備中，為 0 時不顯示 */
function GroupMenuItems({ group, onMove, onDiscard }: {
  group: BagGridItem[];
  onMove: (ids: string[]) => void;
  onDiscard: (items: BagGridItem[]) => void;
}) {
  const discardable = group.filter(i => !i.equippedSlot);
  return (
    <>
      <button className="context-menu-item" onClick={() => onMove(group.map(i => i.id))}>
        移動選取的 {group.length} 格
      </button>
      {discardable.length > 0 && (
        <>
          <div className="context-menu-divider" />
          <button className="context-menu-item context-menu-danger" onClick={() => onDiscard(discardable)}>
            丟棄選取的 {discardable.length} 項
          </button>
        </>
      )}
    </>
  );
}

/** 背包分頁列（§ 35.21）。`children` 是靠右的工具列（整理、格數） */
function BagTabs({ tab, onChange, children }: {
  tab: 'normal' | 'talent';
  onChange: (t: 'normal' | 'talent') => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="bag-tabs" role="tablist">
      {([['normal', '一般'], ['talent', '天賦']] as const).map(([key, label]) => (
        <button
          key={key}
          role="tab"
          aria-selected={tab === key}
          className={`bag-tab${tab === key ? ' active' : ''}`}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
      {children && <span className="bag-tabs-meta">{children}</span>}
    </div>
  );
}
