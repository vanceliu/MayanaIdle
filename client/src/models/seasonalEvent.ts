/**
 * 季節活動（`58-seasonal-event.md`）：活動期間、每日掉落目標、兌換清單、活動貨幣到期、追蹤列隱藏紀錄。
 */
import { DROP_TABLE_SEEDS } from '../db/seed/dropSeeds';
import { MONSTER_SEEDS } from '../db/seed/monsterSeeds';
import { SEASONAL_EVENTS } from '../db/seed/seasonalEvents';
import { createSeededSource, random, type RandomSource } from '../core/rng';
import { formatGameTime, gameSlotIndex, GAME_UTC_OFFSET_MINUTES } from './gameClock';
import { getArenaTier } from './arena';
import { isWeaponEquipment, type EquipmentTemplate } from './equipment';

export type EventTier = 4 | 5 | 6;
export type EventExchangeKind = 'armor' | 'weapon';

export interface SeasonalEventDef {
  id: string;
  name: string;
  /** 開始時刻（毫秒，含） */
  startAt: number;
  /** 結束時刻（毫秒，不含） */
  endAt: number;
  /** 指定怪每次擊殺掉 1 個活動貨幣的機率（0~1） */
  dropRate: number;
  /** 各階的活動貨幣道具 id；有列的階才有掉落目標與兌換 */
  currencyItemIds: Partial<Record<EventTier, number>>;
  /** 兌換一件該階裝備／武器所需的同階貨幣數 */
  exchangeCost: Record<EventExchangeKind, number>;
  /** 各階每次抽的地圖數（含兩端）；沒有列的階抽 1 張 */
  mapsPerTier?: Partial<Record<EventTier, readonly [number, number]>>;
  /** 使用 1 個貨幣開出的禮物表；沒有列的階不能開 */
  gifts?: Partial<Record<EventTier, EventGiftCategory[]>>;
}

/** 禮物的一項：金幣區間（含兩端）或固定數量的道具；`weight` 為類別內的相對權重，省略為 1 */
export type EventGiftEntry = ({ gold: readonly [number, number] } | { itemId: number; amount: number }) & { weight?: number };

export interface EventGiftCategory {
  label: string;
  weight: number;
  entries: EventGiftEntry[];
}

export type EventGiftResult = { gold: number } | { itemId: number; amount: number };

export interface EventDailyTarget {
  tier: EventTier;
  areaId: string;
  monsters: string[];
  currencyItemId: number;
}

export interface EventExchange {
  id: string;
  tier: EventTier;
  kind: EventExchangeKind;
  cost: number;
  currencyItemId: number;
}

/** § 58.3：掉落目標的重抽時刻（遊戲時間 UTC+8，每 6 小時） */
export const EVENT_REROLL_HOURS = [0, 6, 12, 18] as const;
const SLOT_MINUTES = 6 * 60;
/** § 58.3：每階指定怪數量 */
export const EVENT_TARGET_MONSTERS = { min: 2, max: 3 } as const;

export function getActiveEvent(now: number, events: readonly SeasonalEventDef[] = SEASONAL_EVENTS): SeasonalEventDef | undefined {
  return events.find(e => e.startAt <= now && now < e.endAt);
}

export function getEventTiers(event: SeasonalEventDef): EventTier[] {
  return (Object.keys(event.currencyItemIds).map(Number) as EventTier[]).sort((a, b) => a - b);
}

/** 區域一般怪裝備掉落的最高階級；沒有裝備掉落為 0 */
export function getAreaEquipmentTier(areaId: string): number {
  let tier = 0;
  for (const d of DROP_TABLE_SEEDS) {
    if (d.area === areaId && d.itemType === 'equipment' && d.tier != null && d.tier > tier) tier = d.tier;
  }
  return tier;
}

const candidateCache = new Map<EventTier, { areaId: string; monsters: string[] }[]>();

/** § 58.3：該階可抽的地圖與怪物（非 Boss、非獨特魔物，至少 2 種），依區域 id 排序 */
export function getEventAreaCandidates(tier: EventTier): { areaId: string; monsters: string[] }[] {
  const cached = candidateCache.get(tier);
  if (cached) return cached;
  const areas = [...new Set(DROP_TABLE_SEEDS.map(d => d.area))]
    .filter(a => getAreaEquipmentTier(a) === tier)
    .sort();
  const result = areas
    .map(areaId => ({
      areaId,
      monsters: [...new Set(MONSTER_SEEDS.filter(m => m.area === areaId && !m.isBoss && !m.isUnique).map(m => m.name))],
    }))
    .filter(c => c.monsters.length >= EVENT_TARGET_MONSTERS.min);
  candidateCache.set(tier, result);
  return result;
}

/** FNV-1a 32-bit */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function sample<T>(xs: readonly T[], n: number, rng: RandomSource): T[] {
  const copy = [...xs];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

/** 時段序號：每到 `EVENT_REROLL_HOURS`（UTC+8）加一 */
export function getEventSlotIndex(now: number): number {
  return gameSlotIndex(now, SLOT_MINUTES);
}

const rollRange = ([min, max]: readonly [number, number], rng: RandomSource) => min + Math.floor(rng() * (max - min + 1));

/** § 58.3：目前時段的掉落目標，由活動 id、時段與階級決定，所有角色相同；同階的地圖不重複 */
export function getEventDailyTargets(event: SeasonalEventDef, now: number): EventDailyTarget[] {
  const slot = getEventSlotIndex(now);
  return getEventTiers(event).flatMap(tier => {
    const candidates = getEventAreaCandidates(tier);
    if (candidates.length === 0) return [];
    const rng = createSeededSource(hashString(`${event.id}:${slot}:${tier}`));
    const mapCount = Math.min(candidates.length, rollRange(event.mapsPerTier?.[tier] ?? [1, 1], rng));
    return sample(candidates, mapCount, rng).map(({ areaId, monsters }) => {
      const count = Math.min(monsters.length, rollRange([EVENT_TARGET_MONSTERS.min, EVENT_TARGET_MONSTERS.max], rng));
      return { tier, areaId, monsters: sample(monsters, count, rng), currencyItemId: event.currencyItemIds[tier]! };
    });
  });
}

/** § 58.3：這次擊殺對應的掉落目標（區域與怪物名稱都要符合） */
export function findEventTarget(now: number, areaId: string, monsterName: string): { event: SeasonalEventDef; target: EventDailyTarget } | undefined {
  const event = getActiveEvent(now);
  if (!event) return undefined;
  const target = getEventDailyTargets(event, now).find(t => t.areaId === areaId && t.monsters.includes(monsterName));
  return target ? { event, target } : undefined;
}

export function getEventExchanges(event: SeasonalEventDef): EventExchange[] {
  return getEventTiers(event).flatMap(tier => (['armor', 'weapon'] as const).map(kind => ({
    id: `${tier}-${kind}`,
    tier,
    kind,
    cost: event.exchangeCost[kind],
    currencyItemId: event.currencyItemIds[tier]!,
  })));
}

/** § 58.5：同階、非新手裝；武器以 `isWeaponEquipment` 分界，副手歸裝備 */
export function getEventExchangeCandidates<T extends Pick<EquipmentTemplate, 'tier' | 'acquireType' | 'slot' | 'type'>>(
  exchange: Pick<EventExchange, 'tier' | 'kind'>,
  templates: readonly T[],
): T[] {
  return templates.filter(t => t.tier === exchange.tier && t.acquireType !== 'starter'
    && isWeaponEquipment(t.slot, t.type) === (exchange.kind === 'weapon'));
}

/** § 58.5：詞綴依一般怪掉落，區域等級取同階競技場等級 */
export function getEventExchangeAffixLevel(tier: EventTier): number {
  return getArenaTier(tier)!.level;
}

/** § 58.8：進行中活動以這個貨幣開禮物的禮物表 */
export function findEventGiftTable(now: number, itemId: number): { event: SeasonalEventDef; tier: EventTier; table: EventGiftCategory[] } | undefined {
  const event = getActiveEvent(now);
  if (!event) return undefined;
  const tier = getEventTiers(event).find(t => event.currencyItemIds[t] === itemId);
  const table = tier !== undefined ? event.gifts?.[tier] : undefined;
  return tier !== undefined && table && table.length > 0 ? { event, tier, table } : undefined;
}

function entryWeightTotal(category: EventGiftCategory): number {
  return category.entries.reduce((sum, e) => sum + (e.weight ?? 1), 0);
}

/** § 58.8：先依類別權重抽類別，再依項目權重抽一項；金幣在區間內均勻取整數 */
export function rollEventGift(table: readonly EventGiftCategory[], rng: RandomSource = random): EventGiftResult {
  const total = table.reduce((sum, c) => sum + c.weight, 0);
  let roll = rng() * total;
  const category = table.find(c => (roll -= c.weight) < 0) ?? table[table.length - 1];
  let entryRoll = rng() * entryWeightTotal(category);
  const entry = category.entries.find(e => (entryRoll -= e.weight ?? 1) < 0) ?? category.entries[category.entries.length - 1];
  if ('gold' in entry) {
    const [min, max] = entry.gold;
    return { gold: min + Math.floor(rng() * (max - min + 1)) };
  }
  return { itemId: entry.itemId, amount: entry.amount };
}

/** § 58.8：各類別與各項的機率（0~1）；類別機率＝權重 ÷ 權重合計，項目機率＝類別機率 × 項目權重 ÷ 類別內項目權重合計 */
export function getEventGiftOdds(table: readonly EventGiftCategory[]): { label: string; chance: number; entries: { entry: EventGiftEntry; chance: number }[] }[] {
  const total = table.reduce((sum, c) => sum + c.weight, 0);
  return table.map(c => {
    const chance = c.weight / total;
    const entryTotal = entryWeightTotal(c);
    return { label: c.label, chance, entries: c.entries.map(entry => ({ entry, chance: chance * (entry.weight ?? 1) / entryTotal })) };
  });
}

/** 機率百分比：1% 以上取小數一位，以下取兩位有效數字 */
export function formatGiftChance(p: number): string {
  const pct = p * 100;
  return `${pct >= 1 ? pct.toFixed(1) : pct.toPrecision(2)}%`;
}

/** 結束時刻顯示為最後一分鐘（`endAt` 不含），遊戲時間「M/D HH:MM」 */
export function formatEventEnd(event: Pick<SeasonalEventDef, 'endAt'>): string {
  const last = event.endAt - 60_000;
  const d = new Date(last + GAME_UTC_OFFSET_MINUTES * 60_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${formatGameTime(last)}`;
}

/** 道具是否為任一活動的貨幣 */
export function isEventCurrencyItemId(itemId: number, events: readonly SeasonalEventDef[] = SEASONAL_EVENTS): boolean {
  return events.some(e => Object.values(e.currencyItemIds).includes(itemId));
}

/** § 58.4：活動貨幣在沒有進行中的活動使用它時到期 */
export function isExpiredEventCurrency(itemId: number, now: number, events: readonly SeasonalEventDef[] = SEASONAL_EVENTS): boolean {
  if (!isEventCurrencyItemId(itemId, events)) return false;
  const active = getActiveEvent(now, events);
  return !active || !Object.values(active.currencyItemIds).includes(itemId);
}

/** § 58.6：追蹤列隱藏紀錄（client localStorage），沒有這個 key＝顯示 */
export const EVENT_TRACKER_HIDDEN_PREFIX = 'mayana_event_tracker_hidden_';

export function eventTrackerHiddenKey(eventId: string, characterId: number): string {
  return `${EVENT_TRACKER_HIDDEN_PREFIX}${eventId}_${characterId}`;
}

/** 從隱藏紀錄的 key 取出活動 id；不是隱藏紀錄回 null */
export function parseEventTrackerHiddenKey(key: string): string | null {
  if (!key.startsWith(EVENT_TRACKER_HIDDEN_PREFIX)) return null;
  const rest = key.slice(EVENT_TRACKER_HIDDEN_PREFIX.length);
  const sep = rest.lastIndexOf('_');
  return sep > 0 ? rest.slice(0, sep) : null;
}
