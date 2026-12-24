import { useEffect, useState } from 'react';
import { SEASONAL_EVENTS } from '../db/seed/seasonalEvents';
import { EVENT_REROLL_HOURS, getActiveEvent, getEventDailyTargets, type EventDailyTarget, type SeasonalEventDef } from '../models/seasonalEvent';
import { nextGameHourAt } from '../models/gameClock';
import { useGameStore } from '../stores/gameStore';
import { useEventTrackerStore } from '../stores/eventTrackerStore';

/** 下一個會改變活動狀態的時刻：目標重抽、活動結束、下一個活動開始 */
function nextBoundary(now: number): number {
  const candidates = [nextGameHourAt(now, EVENT_REROLL_HOURS)];
  for (const e of SEASONAL_EVENTS) {
    if (e.startAt > now) candidates.push(e.startAt);
    if (e.endAt > now) candidates.push(e.endAt);
  }
  return Math.min(...candidates);
}

/** 進行中的活動與目前的掉落目標；跨過重抽或活動起訖時重新計算 */
export function useSeasonalEvent(): { event: SeasonalEventDef | undefined; targets: EventDailyTarget[] } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const delay = Math.max(1000, nextBoundary(now) - Date.now() + 1000);
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [now]);
  const event = getActiveEvent(now);
  return { event, targets: event ? getEventDailyTargets(event, now) : [] };
}

/** 追蹤視窗是否顯示活動列（§ 58.6） */
export function useEventTrackerVisible(event: SeasonalEventDef | undefined): boolean {
  const characterId = useGameStore(s => s.character?.id);
  const hidden = useEventTrackerStore(s => (event && characterId != null ? s.isHidden(event.id, characterId) : false));
  return !!event && characterId != null && !hidden;
}
