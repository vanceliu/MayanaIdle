/**
 * 季節活動（`58-seasonal-event.md`）：擊殺掉落、兌換、到期移除、移動限制。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetTestDb } from '../../testing/testDb';
import type { DropResult } from '../../systems/drops';
import type { MonsterInstance } from '../../models/monster';
import { createDefaultStatistics } from '../../models/statistics';

vi.mock('../../systems/drops', async () => {
  const actual = await vi.importActual<typeof import('../../systems/drops')>('../../systems/drops');
  const none = async (): Promise<DropResult> => ({ gold: 0, items: [] });
  return { ...actual, rollDrops: none, rollBossDrops: none };
});

import { useGameStore, processMonsterDeath, waitForPendingDrops } from '../../stores/gameStore';
import { defaultSession } from '../../stores/session';
import { loadTemplateCache, getCachedTemplates } from '../../systems/templateSync';
import { bagItemById } from '../../testing/bagFixtures';
import { getBagItemAmount } from '../../models/bagItem';
import { isWeaponEquipment } from '../../models/equipment';
import { getRegion } from '../../models/mapData';
import { validateOffer } from '../../systems/trade';
import { reseed, setRandomSource } from '../../core/rng';
import { SEASONAL_EVENTS } from '../../db/seed/seasonalEvents';
import { getEventDailyTargets } from '../../models/seasonalEvent';

if (typeof globalThis.window === 'undefined') {
  (globalThis as any).window = {
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

const CHRISTMAS = SEASONAL_EVENTS.find(e => e.id === 'christmas-2026')!;
const T4_SOCK = CHRISTMAS.currencyItemIds[4]!;
const T6_SOCK = CHRISTMAS.currencyItemIds[6]!;
const DURING = Date.parse('2026-12-27T15:00:00+08:00');
const AFTER = Date.parse('2026-12-31T13:00:00+08:00');

const monster = (name: string): MonsterInstance => ({
  templateId: 0, name, level: 50, currentHp: -1, maxHp: 100, attackMin: 0, attackMax: 0, defense: 0,
  exp: 10, race: 'normal', size: 'small', element: 'none', isBoss: false, attackType: 'melee', attackRange: 1.5,
  attackInterval: 1200, _processed: false,
});

function killAreaOf(areaId: string) {
  if (getRegion(areaId)) return { regionId: areaId, floor: null, areaId };
  const m = areaId.match(/^(.+)-(\d+)f$/)!;
  return { regionId: m[1], floor: Number(m[2]), areaId: m[1] };
}

async function kill(name: string, areaId: string, options: { withDrops?: boolean } = {}) {
  const char = useGameStore.getState().character!;
  processMonsterDeath(
    () => useGameStore.getState(), s => useGameStore.setState(s), [monster(name)], 0, { ...char }, [], [],
    defaultSession, { killArea: killAreaOf(areaId), ...options },
  );
  await waitForPendingDrops();
}

const sockCount = (id = T4_SOCK) => getBagItemAmount(useGameStore.getState().bagItems, id);

beforeEach(async () => {
  resetTestDb();
  vi.spyOn(Date, 'now').mockReturnValue(DURING);
  useGameStore.setState({
    phase: 'title', userId: null, characterList: [], character: null, equippedGear: {}, inventory: [], bagItems: [],
    skills: [], combatLogs: [], activeEffects: [], statistics: createDefaultStatistics(),
  });
  await useGameStore.getState().initUser();
  await useGameStore.getState().createCharacter('Xmas', 'knight', { STR: 2, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 2 });
  await loadTemplateCache();
});

afterEach(async () => {
  await waitForPendingDrops();
  reseed(1);
  vi.restoreAllMocks();
});

describe('擊殺掉落', () => {
  it('今日指定怪命中時掉 1 個同階貨幣', async () => {
    const [t4] = getEventDailyTargets(CHRISTMAS, DURING);
    setRandomSource(() => 0);
    await kill(t4.monsters[0], t4.areaId);
    expect(sockCount()).toBe(1);
  });

  it('沒擲中、不是指定怪、或活動已結束都不掉', async () => {
    const [t4] = getEventDailyTargets(CHRISTMAS, DURING);
    setRandomSource(() => 0.5);
    await kill(t4.monsters[0], t4.areaId);
    setRandomSource(() => 0);
    await kill('不存在的怪', t4.areaId);
    await kill(t4.monsters[0], 'dawn-plains');
    vi.spyOn(Date, 'now').mockReturnValue(AFTER);
    await kill(t4.monsters[0], t4.areaId);
    expect(sockCount()).toBe(0);
  });

  it('組隊時不是掉落接收者也各自判定', async () => {
    const [t4] = getEventDailyTargets(CHRISTMAS, DURING);
    setRandomSource(() => 0);
    await kill(t4.monsters[0], t4.areaId, { withDrops: false });
    expect(sockCount()).toBe(1);
  });
});

describe('兌換', () => {
  const inTown = () => useGameStore.setState({ character: { ...useGameStore.getState().character!, currentRegion: 'neutral-town', currentArea: 'neutral-town' } });

  it('10 個換一件同階裝備（非武器），扣掉貨幣', async () => {
    inTown();
    useGameStore.setState({ bagItems: [bagItemById(T6_SOCK, 12)], inventory: [] });
    const r = await useGameStore.getState().exchangeEventReward('6-armor');
    expect(r.ok).toBe(true);
    const [item] = useGameStore.getState().inventory;
    const template = getCachedTemplates().find(t => t.id === item.templateId)!;
    expect(template.tier).toBe(6);
    expect(isWeaponEquipment(template.slot, template.type)).toBe(false);
    expect(sockCount(T6_SOCK)).toBe(2);
  });

  it('30 個換一把同階武器', async () => {
    inTown();
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 30)], inventory: [] });
    const r = await useGameStore.getState().exchangeEventReward('4-weapon');
    expect(r.ok).toBe(true);
    const template = getCachedTemplates().find(t => t.id === useGameStore.getState().inventory[0].templateId)!;
    expect(template.tier).toBe(4);
    expect(isWeaponEquipment(template.slot, template.type)).toBe(true);
    expect(sockCount()).toBe(0);
  });

  it('數量不足、不在城鎮、活動結束、未知項目時拒絕', async () => {
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 9)], inventory: [] });
    inTown();
    expect((await useGameStore.getState().exchangeEventReward('4-armor')).ok).toBe(false);
    expect((await useGameStore.getState().exchangeEventReward('9-armor')).ok).toBe(false);
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 10)], character: { ...useGameStore.getState().character!, currentRegion: 'dawn-plains' } });
    expect((await useGameStore.getState().exchangeEventReward('4-armor')).ok).toBe(false);
    inTown();
    vi.spyOn(Date, 'now').mockReturnValue(AFTER);
    expect((await useGameStore.getState().exchangeEventReward('4-armor')).ok).toBe(false);
    expect(sockCount()).toBe(10);
  });
});

describe('到期與移動限制', () => {
  it('活動結束後移除背包裡的貨幣，其他道具不動', () => {
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 7), bagItemById(1, 3)] });
    useGameStore.getState().purgeExpiredEventItems();
    expect(sockCount()).toBe(7);
    vi.spyOn(Date, 'now').mockReturnValue(AFTER);
    useGameStore.getState().purgeExpiredEventItems();
    expect(sockCount()).toBe(0);
    expect(getBagItemAmount(useGameStore.getState().bagItems, 1)).toBe(3);
  });

  it('不可交易、不可存倉庫', () => {
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 5)], personalStoredMaterials: [], personalStoredEquipment: [] });
    expect(validateOffer(useGameStore.getState(), { equipmentIds: [], items: [{ itemId: T4_SOCK, amount: 1 }], gold: 0 }).ok).toBe(false);
    useGameStore.getState().depositToWarehouse({ warehouse: 'personal', materials: [{ itemId: T4_SOCK, amount: 5 }] });
    expect(sockCount()).toBe(5);
  });
});

describe('開禮物', () => {
  it('消耗 1 個貨幣；抽到金幣時加金幣', () => {
    setRandomSource(() => 0);
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 3)], character: { ...useGameStore.getState().character!, gold: 0 } });
    expect(useGameStore.getState().openEventGift(T4_SOCK).ok).toBe(true);
    expect(sockCount()).toBe(2);
    expect(useGameStore.getState().character!.gold).toBe(1000);
  });

  it('抽到道具時放進背包', () => {
    const rolls = [0.65, 0];
    setRandomSource(() => rolls.shift() ?? 0);
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 3)] });
    expect(useGameStore.getState().openEventGift(T4_SOCK).ok).toBe(true);
    expect(getBagItemAmount(useGameStore.getState().bagItems, 1)).toBe(30);
  });

  it('背包滿且抽到新道具時不能開，不扣貨幣；開掉最後一個時照常開', () => {
    const fullBag = [bagItemById(T4_SOCK, 2), ...Array.from({ length: 80 }, (_, i) => bagItemById(11 + i, 1))]
      .filter(b => b.itemId !== 1);
    useGameStore.setState({ bagItems: fullBag });
    let rolls = [0.65, 0];
    setRandomSource(() => rolls.shift() ?? 0);
    expect(useGameStore.getState().openEventGift(T4_SOCK)).toEqual({ ok: false, message: '背包已滿' });
    expect(sockCount()).toBe(2);
    useGameStore.setState({ bagItems: fullBag.map(b => (b.itemId === T4_SOCK ? { ...b, amount: 1 } : b)) });
    rolls = [0.65, 0];
    expect(useGameStore.getState().openEventGift(T4_SOCK).ok).toBe(true);
    expect(sockCount()).toBe(0);
    expect(getBagItemAmount(useGameStore.getState().bagItems, 1)).toBe(30);
  });

  it('活動結束後不能開', () => {
    useGameStore.setState({ bagItems: [bagItemById(T4_SOCK, 3)] });
    vi.spyOn(Date, 'now').mockReturnValue(AFTER);
    expect(useGameStore.getState().openEventGift(T4_SOCK).ok).toBe(false);
    expect(sockCount()).toBe(3);
  });
});
