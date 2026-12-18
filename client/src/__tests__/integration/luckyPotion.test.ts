/**
 * 幸運藥水（`30-items.md` § 30.4b）。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useGameStore } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { bagItemById } from '../../testing/bagFixtures';
import { getBagItemAmount } from '../../models/bagItem';
import { getItemById, isTradeRestricted } from '../../models/items';
import { validateOffer } from '../../systems/trade';
import {
  LUCKY_DROP_MULTIPLIER, LUCKY_POTION_DURATION_MS, LUCKY_POTION_ITEM_ID,
  addLuckyPotion, drainLuckyPotion, getLuckyDropMultiplier, getLuckyPotionRemaining,
} from '../../models/luckyPotion';
import { accrueRestedExp } from '../../systems/restedExp';
import type { Character } from '../../models/character';

const HOUR = 60 * 60 * 1000;

const character = (over: Partial<Character> = {}) => ({
  name: 'T', className: 'knight', level: 60, exp: 0, expToNext: 1, hp: 1, maxHp: 1, mp: 1, maxMp: 1,
  baseAttributes: { STR: 1, AGI: 1, VIT: 1, SPI: 1, INT: 1, CHA: 1 },
  bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
  gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
  currentFloor: null, skills: [], unspentAttributePoints: 0, areaEnteredAt: 0, createdAt: 0, userId: 1, id: 1,
  ...over,
}) as Character;

beforeEach(() => {
  resetTestDb();
});

describe('道具定義', () => {
  it('重量 5、不可販售、不可交易', () => {
    expect(getItemById(LUCKY_POTION_ITEM_ID)).toMatchObject({ name: '幸運藥水', category: 'potion', weight: 5, noSell: true, noTrade: true });
    expect(getItemById(LUCKY_POTION_ITEM_ID)?.bound).toBeUndefined();
    expect(isTradeRestricted(LUCKY_POTION_ITEM_ID)).toBe(true);
  });

  it('不可交易', () => {
    useGameStore.setState({ character: character(), bagItems: [bagItemById(LUCKY_POTION_ITEM_ID, 3)], inventory: [], equippedGear: {} });
    const r = validateOffer(useGameStore.getState(), { equipmentIds: [], items: [{ itemId: LUCKY_POTION_ITEM_ID, amount: 1 }], gold: 0 });
    expect(r).toEqual({ ok: false, message: '幸運藥水 不可交易' });
  });

  it('可存個人倉庫與帳號倉庫', () => {
    useGameStore.setState({
      character: character(), bagItems: [bagItemById(LUCKY_POTION_ITEM_ID, 5)], inventory: [], equippedGear: {},
      personalStoredMaterials: [], personalStoredEquipment: [], storedMaterials: [], storedEquipment: [],
    });
    useGameStore.getState().depositToWarehouse({ warehouse: 'personal', materials: [{ itemId: LUCKY_POTION_ITEM_ID, amount: 2 }] });
    useGameStore.getState().depositToWarehouse({ warehouse: 'shared', materials: [{ itemId: LUCKY_POTION_ITEM_ID, amount: 3 }] });
    const s = useGameStore.getState();
    expect(getBagItemAmount(s.bagItems, LUCKY_POTION_ITEM_ID)).toBe(0);
    expect(getBagItemAmount(s.personalStoredMaterials, LUCKY_POTION_ITEM_ID)).toBe(2);
    expect(getBagItemAmount(s.storedMaterials, LUCKY_POTION_ITEM_ID)).toBe(3);
  });
});

describe('使用', () => {
  it('扣一瓶、存量 +2 小時；效果還在時再喝累加', () => {
    useGameStore.setState({ character: character(), bagItems: [bagItemById(LUCKY_POTION_ITEM_ID, 2)], activeEffects: [], combatLogs: [] });
    useGameStore.getState().useLuckyPotion();
    expect(useGameStore.getState().character!.luckyPotionMs).toBe(LUCKY_POTION_DURATION_MS);
    useGameStore.getState().useLuckyPotion();
    expect(useGameStore.getState().character!.luckyPotionMs).toBe(2 * LUCKY_POTION_DURATION_MS);
    expect(getBagItemAmount(useGameStore.getState().bagItems, LUCKY_POTION_ITEM_ID)).toBe(0);
  });

  it('背包沒有就不動', () => {
    useGameStore.setState({ character: character(), bagItems: [], activeEffects: [], combatLogs: [] });
    useGameStore.getState().useLuckyPotion();
    expect(useGameStore.getState().character!.luckyPotionMs).toBeUndefined();
  });
});

describe('存量與倍率', () => {
  it('每瓶 2 小時、倍率 ×2', () => {
    expect(LUCKY_POTION_DURATION_MS).toBe(2 * HOUR);
    expect(LUCKY_DROP_MULTIPLIER).toBe(2);
  });

  it('上線時實時扣減，扣完倍率回 1', () => {
    const drunk = addLuckyPotion(character());
    expect(getLuckyDropMultiplier(drunk)).toBe(2);
    const half = drainLuckyPotion(drunk, HOUR);
    expect(half.luckyPotionMs).toBe(HOUR);
    const done = drainLuckyPotion(half, 2 * HOUR);
    expect(done.luckyPotionMs).toBe(0);
    expect(getLuckyDropMultiplier(done)).toBe(1);
  });

  it('離線不扣：上線結算只更新離線基準，存量不變', () => {
    const drunk = { ...addLuckyPotion(character()), lastSeenAt: 0 };
    const back = accrueRestedExp(drunk, 10 * HOUR);
    expect(back.luckyPotionMs).toBe(LUCKY_POTION_DURATION_MS);
    expect(getLuckyPotionRemaining(back, 10 * HOUR)).toBe(LUCKY_POTION_DURATION_MS);
  });

  it('UI 剩餘量扣掉上次落帳後經過的時間', () => {
    const drunk = { ...addLuckyPotion(character()), lastSeenAt: 1_000 };
    expect(getLuckyPotionRemaining(drunk, 1_000 + 5_000)).toBe(LUCKY_POTION_DURATION_MS - 5_000);
    expect(getLuckyPotionRemaining(character(), 5_000)).toBe(0);
  });
});
