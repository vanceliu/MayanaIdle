/**
 * 季節活動（`58-seasonal-event.md`）：期間、每日掉落目標、兌換清單、貨幣到期、追蹤列隱藏紀錄的 key。
 */
import { describe, it, expect } from 'vitest';
import { SEASONAL_EVENTS } from '../../db/seed/seasonalEvents';
import { EQUIPMENT_SEEDS, MONSTER_SEEDS } from '../../db/seed';
import { getItemById } from '../items';
import { isOffhandDefenseType } from '../equipment';
import {
  EVENT_REROLL_HOURS, EVENT_TARGET_MONSTERS, eventTrackerHiddenKey, getEventSlotIndex, findEventTarget, getActiveEvent, getAreaEquipmentTier,
  getEventAreaCandidates, getEventDailyTargets, getEventExchangeCandidates, getEventExchanges, getEventTiers,
  isEventCurrencyItemId, isExpiredEventCurrency, parseEventTrackerHiddenKey, findEventGiftTable, rollEventGift, getEventGiftOdds, formatGiftChance, type EventTier,
} from '../seasonalEvent';

const CHRISTMAS = SEASONAL_EVENTS.find(e => e.id === 'christmas-2026')!;
const at = (iso: string) => Date.parse(iso);

describe('活動期間', () => {
  it('聖誕節活動：12/24 00:00 開始，12/31 12:59 為最後一分鐘（UTC+8）', () => {
    expect(getActiveEvent(at('2026-12-23T23:59:59+08:00'))).toBeUndefined();
    expect(getActiveEvent(at('2026-12-24T00:00:00+08:00'))?.id).toBe('christmas-2026');
    expect(getActiveEvent(at('2026-12-31T12:59:59+08:00'))?.id).toBe('christmas-2026');
    expect(getActiveEvent(at('2026-12-31T13:00:00+08:00'))).toBeUndefined();
  });

  it('T4～T6 各一種貨幣，10 個換裝備、30 個換武器，掉率 10%', () => {
    expect(getEventTiers(CHRISTMAS)).toEqual([4, 5, 6]);
    expect(CHRISTMAS.dropRate).toBe(0.1);
    expect(getEventExchanges(CHRISTMAS).map(e => [e.id, e.cost])).toEqual([
      ['4-armor', 10], ['4-weapon', 30], ['5-armor', 10], ['5-weapon', 30], ['6-armor', 10], ['6-weapon', 30],
    ]);
  });

  it('貨幣道具：重量 0、綁角色、不可販售', () => {
    for (const id of Object.values(CHRISTMAS.currencyItemIds)) {
      expect(getItemById(id!)).toMatchObject({ weight: 0, bound: true, noSell: true });
    }
  });
});

describe('每日掉落目標', () => {
  it.each([4, 5, 6] as EventTier[])('T%i 候選地圖的一般怪裝備掉落階級相同，怪物不含 Boss 與獨特魔物', tier => {
    const candidates = getEventAreaCandidates(tier);
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(getAreaEquipmentTier(c.areaId)).toBe(tier);
      expect(c.monsters.length).toBeGreaterThanOrEqual(EVENT_TARGET_MONSTERS.min);
      for (const name of c.monsters) {
        expect(MONSTER_SEEDS.some(m => m.area === c.areaId && m.name === name && !m.isBoss && !m.isUnique)).toBe(true);
      }
    }
  });

  it('地圖數 T4 2 張、T5 3～4 張、T6 1 張，同階不重複；每張 2～3 隻該地圖的怪；同一時段結果相同', () => {
    const start = at('2026-12-25T06:00:00+08:00');
    const end = at('2026-12-25T11:59:59+08:00');
    const targets = getEventDailyTargets(CHRISTMAS, start);
    for (let i = 0; i < 40; i++) {
      const slot = getEventDailyTargets(CHRISTMAS, at('2026-12-24T01:00:00+08:00') + i * 6 * 3_600_000);
      const count = (tier: number) => slot.filter(t => t.tier === tier).length;
      expect(count(4)).toBe(2);
      expect(count(5)).toBeGreaterThanOrEqual(3);
      expect(count(5)).toBeLessThanOrEqual(4);
      expect(count(6)).toBe(1);
      expect(new Set(slot.map(t => t.areaId)).size).toBe(slot.length);
    }
    for (const t of targets) {
      expect(t.monsters.length).toBeGreaterThanOrEqual(EVENT_TARGET_MONSTERS.min);
      expect(t.monsters.length).toBeLessThanOrEqual(EVENT_TARGET_MONSTERS.max);
      expect(new Set(t.monsters).size).toBe(t.monsters.length);
      const pool = getEventAreaCandidates(t.tier).find(c => c.areaId === t.areaId)!;
      for (const m of t.monsters) expect(pool.monsters).toContain(m);
      expect(t.currencyItemId).toBe(CHRISTMAS.currencyItemIds[t.tier]);
    }
    expect(getEventDailyTargets(CHRISTMAS, end)).toEqual(targets);
  });

  it('每 6 小時（0／6／12／18 點，UTC+8）重抽', () => {
    expect(EVENT_REROLL_HOURS).toEqual([0, 6, 12, 18]);
    expect(getEventSlotIndex(at('2026-12-25T05:59:59+08:00')) + 1).toBe(getEventSlotIndex(at('2026-12-25T06:00:00+08:00')));
    expect(getEventSlotIndex(at('2026-12-25T06:00:00+08:00'))).toBe(getEventSlotIndex(at('2026-12-25T11:59:59+08:00')));
    const slots = Array.from({ length: 12 }, (_, i) => getEventDailyTargets(CHRISTMAS, at('2026-12-25T01:00:00+08:00') + i * 6 * 3_600_000));
    expect(slots.some((d, i) => i > 0 && JSON.stringify(d) !== JSON.stringify(slots[i - 1]))).toBe(true);
  });

  it('擊殺判定：區域與怪物名稱都要符合；活動外不算', () => {
    const now = at('2026-12-26T10:00:00+08:00');
    const [t4] = getEventDailyTargets(CHRISTMAS, now);
    expect(findEventTarget(now, t4.areaId, t4.monsters[0])?.target.tier).toBe(4);
    expect(findEventTarget(now, 'dawn-plains', t4.monsters[0])).toBeUndefined();
    expect(findEventTarget(now, t4.areaId, '不存在的怪')).toBeUndefined();
    expect(findEventTarget(at('2027-01-05T10:00:00+08:00'), t4.areaId, t4.monsters[0])).toBeUndefined();
  });
});

describe('兌換候選', () => {
  it('武器不含副手；裝備含副手與飾品；都不含新手裝且同階', () => {
    for (const tier of [4, 5, 6] as EventTier[]) {
      const weapons = getEventExchangeCandidates({ tier, kind: 'weapon' }, EQUIPMENT_SEEDS);
      const armors = getEventExchangeCandidates({ tier, kind: 'armor' }, EQUIPMENT_SEEDS);
      expect(weapons.length).toBeGreaterThan(0);
      expect(armors.length).toBeGreaterThan(0);
      for (const t of [...weapons, ...armors]) {
        expect(t.tier).toBe(tier);
        expect(t.acquireType).not.toBe('starter');
      }
      expect(weapons.some(t => isOffhandDefenseType(t.type))).toBe(false);
      expect(weapons.every(t => t.slot === 'rightHand' || t.slot === 'leftHand')).toBe(true);
    }
    expect([4, 5, 6].some(tier => getEventExchangeCandidates({ tier: tier as EventTier, kind: 'armor' }, EQUIPMENT_SEEDS)
      .some(t => isOffhandDefenseType(t.type)))).toBe(true);
  });
});

describe('貨幣到期', () => {
  it('活動期間不到期，結束後到期；非活動道具不受影響', () => {
    const sock = CHRISTMAS.currencyItemIds[4]!;
    expect(isEventCurrencyItemId(sock)).toBe(true);
    expect(isExpiredEventCurrency(sock, at('2026-12-28T00:00:00+08:00'))).toBe(false);
    expect(isExpiredEventCurrency(sock, at('2026-12-31T13:00:00+08:00'))).toBe(true);
    expect(isExpiredEventCurrency(1, at('2026-12-31T13:00:00+08:00'))).toBe(false);
  });
});

describe('追蹤列隱藏紀錄的 key', () => {
  it('帶活動 id 與角色 id，可反解出活動 id', () => {
    const key = eventTrackerHiddenKey('christmas-2026', 12);
    expect(key).toBe('mayana_event_tracker_hidden_christmas-2026_12');
    expect(parseEventTrackerHiddenKey(key)).toBe('christmas-2026');
    expect(parseEventTrackerHiddenKey('mayana_bag_layout_1')).toBeNull();
  });
});

describe('禮物', () => {
  const now = at('2026-12-28T12:00:00+08:00');
  const table = (tier: EventTier) => findEventGiftTable(now, CHRISTMAS.currencyItemIds[tier]!)!.table;
  const weights = (tier: EventTier) => table(tier).map(c => [c.label, c.weight]);
  const amountOf = (tier: EventTier, label: string, itemId: number) =>
    table(tier).find(c => c.label === label)!.entries
      .find((e): e is { itemId: number; amount: number } => 'itemId' in e && e.itemId === itemId);

  it('類別權重：金幣 > 藥水 > 特殊藥水 > 卷軸、印記', () => {
    expect(weights(4)).toEqual([['金幣', 60], ['藥水', 30], ['特殊藥水', 9.8], ['卷軸', 0.1], ['印記', 0.1]]);
    expect(weights(5)).toEqual([['金幣', 50], ['藥水', 40], ['特殊藥水', 9.7], ['卷軸', 0.2], ['印記', 0.1]]);
    expect(weights(6)).toEqual([['金幣', 50], ['藥水', 40], ['特殊藥水', 9.7], ['卷軸', 0.2], ['印記', 0.1]]);
  });

  it('各階數量：藥水 30／50／70、強化綠色 10／20／30、特殊藥水 5／7／10、印記 —／1／2', () => {
    expect([4, 5, 6].map(t => amountOf(t as EventTier, '藥水', 1))).toEqual([{ itemId: 1, amount: 30 }, { itemId: 1, amount: 50 }, { itemId: 1, amount: 70 }]);
    expect([4, 5, 6].map(t => amountOf(t as EventTier, '藥水', 134))).toEqual([{ itemId: 134, amount: 10 }, { itemId: 134, amount: 20 }, { itemId: 134, amount: 30 }]);
    expect([4, 5, 6].map(t => amountOf(t as EventTier, '特殊藥水', 173)?.amount)).toEqual([5, 7, 10]);
    expect([5, 6].map(t => amountOf(t as EventTier, '印記', 147)?.amount)).toEqual([1, 2]);
    expect(table(6).find(c => c.label === '卷軸')!.entries.map(e => 'itemId' in e && e.itemId)).toEqual([8, 7, 158, 157]);
  });

  it('禮物只有雜貨店藥水、強化卷軸與印記；不含狀態解除道具與刺針印記；工藝、精鍊印記只在 T4', () => {
    const ids = [4, 5, 6].flatMap(t => table(t as EventTier).flatMap(c => c.entries.flatMap(e => ('itemId' in e ? [e.itemId] : []))));
    for (const id of ids) expect(getItemById(id), `#${id}`).toBeDefined();
    expect(ids).not.toContain(144);
    expect(ids).not.toContain(145);
    expect(ids).not.toContain(148);
    const sigilIds = (tier: EventTier) => table(tier).find(c => c.label === '印記')!.entries.map(e => 'itemId' in e && e.itemId);
    expect(sigilIds(4)).toEqual([9, 10]);
    expect(sigilIds(5)).not.toContain(9);
    expect(sigilIds(6)).not.toContain(10);
  });

  it('機率：類別＝權重 ÷ 合計，項目＝類別 ÷ 項數；三階合計都是 100', () => {
    for (const tier of [4, 5, 6] as EventTier[]) {
      expect(table(tier).reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(100);
    }
    const odds = getEventGiftOdds(table(5));
    expect(odds.find(c => c.label === '印記')!.chance).toBeCloseTo(0.001);
    const sigilChance = (id: number) => odds.find(c => c.label === '印記')!.entries.find(e => 'itemId' in e.entry && e.entry.itemId === id)!.chance;
    expect(sigilChance(147)).toBeCloseTo(0.001 / 6.5);
    expect(sigilChance(150)).toBeCloseTo(0.001 * 0.5 / 6.5);
    expect(formatGiftChance(0.6)).toBe('60.0%');
    expect(formatGiftChance(0.001)).toBe('0.10%');
    expect(formatGiftChance(0.001 / 6.5)).toBe('0.015%');
    expect(formatGiftChance(0.0005 / 6.5)).toBe('0.0077%');
  });

  it('先抽類別再抽項目；金幣在區間內取整數', () => {
    expect(rollEventGift(table(4), () => 0)).toEqual({ gold: 1000 });
    expect(rollEventGift(table(4), () => 0.999999)).toEqual({ itemId: 10, amount: 1 });
    const rolls = [0.65, 0];
    expect(rollEventGift(table(4), () => rolls.shift()!)).toEqual({ itemId: 1, amount: 30 });
    const gold = rollEventGift(table(6), (() => { const r = [0, 0.999999]; return () => r.shift() ?? 0.999999; })());
    expect(gold).toEqual({ gold: 7000 });
  });

  it('活動外沒有禮物表', () => {
    expect(findEventGiftTable(at('2027-01-03T00:00:00+08:00'), CHRISTMAS.currencyItemIds[4]!)).toBeUndefined();
  });
});
