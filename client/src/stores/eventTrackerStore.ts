import { create } from 'zustand';
import { SEASONAL_EVENTS } from '../db/seed/seasonalEvents';
import { eventTrackerHiddenKey, getActiveEvent, parseEventTrackerHiddenKey } from '../models/seasonalEvent';

/**
 * 追蹤視窗活動列的隱藏紀錄（`58-seasonal-event.md` § 58.6）：只存 client localStorage，沒有 key＝顯示。
 * 讀寫失敗（私密模式、封鎖儲存）時只影響本次顯示。
 */
interface EventTrackerState {
  hidden: Record<string, true>;
  isHidden: (eventId: string, characterId: number) => boolean;
  setHidden: (eventId: string, characterId: number, hidden: boolean) => void;
}

function storageKeys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => k !== null);
  } catch {
    return [];
  }
}

/** § 58.6：刪掉不屬於進行中活動的隱藏紀錄，回傳留下的 */
export function pruneEventTrackerKeys(now: number, events = SEASONAL_EVENTS): Record<string, true> {
  const activeId = getActiveEvent(now, events)?.id;
  const kept: Record<string, true> = {};
  for (const key of storageKeys()) {
    const eventId = parseEventTrackerHiddenKey(key);
    if (eventId === null) continue;
    if (eventId === activeId) {
      kept[key] = true;
      continue;
    }
    try { localStorage.removeItem(key); } catch { /* 留著也不影響新活動 */ }
  }
  return kept;
}

export const useEventTrackerStore = create<EventTrackerState>((set, get) => ({
  hidden: pruneEventTrackerKeys(Date.now()),
  isHidden: (eventId, characterId) => !!get().hidden[eventTrackerHiddenKey(eventId, characterId)],
  setHidden: (eventId, characterId, hidden) => {
    const key = eventTrackerHiddenKey(eventId, characterId);
    try {
      if (hidden) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch { /* 只影響本次顯示 */ }
    const next = { ...get().hidden };
    if (hidden) next[key] = true;
    else delete next[key];
    set({ hidden: next });
  },
}));
