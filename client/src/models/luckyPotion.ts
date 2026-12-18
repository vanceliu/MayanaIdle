/**
 * 幸運藥水（`30-items.md` § 30.4b）：掉寶倍率 ×2，存量制，只在上線時以實時扣減。
 */
import type { Character } from './character';

export const LUCKY_POTION_ITEM_ID = 230;
/** 每瓶加的存量 */
export const LUCKY_POTION_DURATION_MS = 2 * 60 * 60 * 1000;
/** 存量 > 0 時乘在掉寶倍率 */
export const LUCKY_DROP_MULTIPLIER = 2;

/** 喝一瓶：剩餘存量再加 2 小時 */
export function addLuckyPotion(char: Character): Character {
  return { ...char, luckyPotionMs: (char.luckyPotionMs ?? 0) + LUCKY_POTION_DURATION_MS };
}

/** 遊戲進行中以實時扣減；與回鍋加倍同一落帳週期，`lastSeenAt` 由 `drainRestedExp` 更新 */
export function drainLuckyPotion(char: Character, deltaMs: number): Character {
  const current = char.luckyPotionMs ?? 0;
  if (current <= 0) return char;
  return { ...char, luckyPotionMs: Math.max(0, current - Math.max(0, deltaMs)) };
}

/** UI 用的即時剩餘量：扣掉上次落帳（`lastSeenAt`）之後經過的時間 */
export function getLuckyPotionRemaining(char: Character, now: number): number {
  const stored = char.luckyPotionMs ?? 0;
  if (stored <= 0) return 0;
  const sinceLastTick = char.lastSeenAt == null ? 0 : Math.max(0, now - char.lastSeenAt);
  return Math.max(0, stored - sinceLastTick);
}

export function getLuckyDropMultiplier(char: Character): number {
  return (char.luckyPotionMs ?? 0) > 0 ? LUCKY_DROP_MULTIPLIER : 1;
}
