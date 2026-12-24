/**
 * @vitest-environment jsdom
 *
 * 追蹤列隱藏紀錄（`58-seasonal-event.md` § 58.6）：只存 localStorage，沒有 key＝顯示；不屬於進行中活動的紀錄啟動時刪除。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { pruneEventTrackerKeys, useEventTrackerStore } from '../eventTrackerStore';
import { eventTrackerHiddenKey } from '../../models/seasonalEvent';

const DURING = Date.parse('2026-12-26T12:00:00+08:00');
const AFTER = Date.parse('2027-01-10T12:00:00+08:00');

beforeEach(() => {
  localStorage.clear();
  useEventTrackerStore.setState({ hidden: {} });
});

describe('隱藏紀錄', () => {
  it('取消追蹤寫入 key，重新追蹤刪除 key', () => {
    const key = eventTrackerHiddenKey('christmas-2026', 3);
    expect(useEventTrackerStore.getState().isHidden('christmas-2026', 3)).toBe(false);
    useEventTrackerStore.getState().setHidden('christmas-2026', 3, true);
    expect(localStorage.getItem(key)).toBe('1');
    expect(useEventTrackerStore.getState().isHidden('christmas-2026', 3)).toBe(true);
    expect(useEventTrackerStore.getState().isHidden('christmas-2026', 4)).toBe(false);
    useEventTrackerStore.getState().setHidden('christmas-2026', 3, false);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('啟動時保留進行中活動的紀錄，刪掉其他活動的紀錄，其他 key 不動', () => {
    localStorage.setItem(eventTrackerHiddenKey('christmas-2026', 1), '1');
    localStorage.setItem(eventTrackerHiddenKey('halloween-2026', 1), '1');
    localStorage.setItem('mayana_bag_layout_1', '{}');
    expect(Object.keys(pruneEventTrackerKeys(DURING))).toEqual([eventTrackerHiddenKey('christmas-2026', 1)]);
    expect(localStorage.getItem(eventTrackerHiddenKey('halloween-2026', 1))).toBeNull();
    expect(localStorage.getItem('mayana_bag_layout_1')).toBe('{}');
  });

  it('活動結束後啟動，該活動的紀錄被刪除', () => {
    localStorage.setItem(eventTrackerHiddenKey('christmas-2026', 1), '1');
    expect(pruneEventTrackerKeys(AFTER)).toEqual({});
    expect(localStorage.getItem(eventTrackerHiddenKey('christmas-2026', 1))).toBeNull();
  });
});
