import type { EventGiftCategory, SeasonalEventDef } from '../../models/seasonalEvent';

const RED = 1, ORANGE = 2, WHITE = 3, GREEN = 133, STRONG_GREEN = 134;
const LIGHT_RED = 177, LIGHT_ORANGE = 178, LIGHT_WHITE = 179;
const BUFF_POTIONS = [173, 174, 175, 176];
const WEAPON_SCROLL = 7, ARMOR_SCROLL = 8, WEAPON_SCROLL_PLUS = 157, ARMOR_SCROLL_PLUS = 158;
/** 混沌、重刻、突破、新增、封印、腐化、刪除（刺針停用不放） */
const GIFT_SIGILS = [147, 149, 150, 161, 162, 228, 229];
const BREAKTHROUGH_SIGIL = 150;
const CRAFT_SIGIL = 9, REFINE_SIGIL = 10;

const items = (ids: readonly number[], amount: number) => ids.map(itemId => ({ itemId, amount }));
/** 突破印記的項目權重為其他印記的一半 */
const sigils = (amount: number) => GIFT_SIGILS.map(itemId => (itemId === BREAKTHROUGH_SIGIL ? { itemId, amount, weight: 0.5 } : { itemId, amount }));
const potions = (amount: number, strongGreen: number) => [
  ...items([RED, ORANGE, WHITE, LIGHT_RED, LIGHT_ORANGE, LIGHT_WHITE, GREEN], amount),
  { itemId: STRONG_GREEN, amount: strongGreen },
];

/** 聖誕襪禮物（`58-seasonal-event.md` § 58.8） */
const CHRISTMAS_GIFTS: Record<4 | 5 | 6, EventGiftCategory[]> = {
  4: [
    { label: '金幣', weight: 60, entries: [{ gold: [1000, 3000] }] },
    { label: '藥水', weight: 30, entries: potions(30, 10) },
    { label: '特殊藥水', weight: 9.8, entries: items(BUFF_POTIONS, 5) },
    { label: '卷軸', weight: 0.1, entries: items([ARMOR_SCROLL], 1) },
    { label: '印記', weight: 0.1, entries: items([CRAFT_SIGIL, REFINE_SIGIL], 1) },
  ],
  5: [
    { label: '金幣', weight: 50, entries: [{ gold: [3000, 5000] }] },
    { label: '藥水', weight: 40, entries: potions(50, 20) },
    { label: '特殊藥水', weight: 9.7, entries: items(BUFF_POTIONS, 7) },
    { label: '卷軸', weight: 0.2, entries: items([ARMOR_SCROLL, WEAPON_SCROLL], 1) },
    { label: '印記', weight: 0.1, entries: sigils(1) },
  ],
  6: [
    { label: '金幣', weight: 50, entries: [{ gold: [5000, 7000] }] },
    { label: '藥水', weight: 40, entries: potions(70, 30) },
    { label: '特殊藥水', weight: 9.7, entries: items(BUFF_POTIONS, 10) },
    { label: '卷軸', weight: 0.2, entries: items([ARMOR_SCROLL, WEAPON_SCROLL, ARMOR_SCROLL_PLUS, WEAPON_SCROLL_PLUS], 1) },
    { label: '印記', weight: 0.1, entries: sigils(2) },
  ],
};

/** 季節活動（`58-seasonal-event.md` § 58.2）：時間一律帶 +08:00，`endAt` 不含 */
export const SEASONAL_EVENTS: SeasonalEventDef[] = [
  {
    id: 'christmas-2026',
    name: '聖誕節活動',
    startAt: Date.parse('2026-12-24T00:00:00+08:00'),
    endAt: Date.parse('2026-12-31T13:00:00+08:00'),
    dropRate: 0.1,
    currencyItemIds: { 4: 231, 5: 232, 6: 233 },
    exchangeCost: { armor: 10, weapon: 30 },
    mapsPerTier: { 4: [2, 2], 5: [3, 4], 6: [1, 1] },
    gifts: CHRISTMAS_GIFTS,
  },
];
