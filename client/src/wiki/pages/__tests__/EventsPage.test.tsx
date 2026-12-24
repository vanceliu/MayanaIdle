import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EventsPage } from '../EventsPage';
import { SEASONAL_EVENTS } from '../../../db/seed/seasonalEvents';
import { getEventAreaCandidates, getEventDailyTargets } from '../../../models/seasonalEvent';

/**
 * @vitest-environment jsdom
 *
 * Wiki 活動頁（`43-wiki-system.md` § 4.12.2）：進行中顯示目前掉落，結束後顯示最近一次活動並標已結束。
 */
const CHRISTMAS = SEASONAL_EVENTS.find(e => e.id === 'christmas-2026')!;
const DURING = Date.parse('2026-12-26T12:00:00+08:00');

function renderAt(now: number) {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  return render(<MemoryRouter><EventsPage /></MemoryRouter>);
}

describe('EventsPage', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('進行中：期間、目前掉落連到地圖與怪物、候選地圖全列', () => {
    renderAt(DURING);
    expect(screen.getAllByText('進行中').length).toBeGreaterThan(0);
    expect(screen.getByText(/2026\/12\/24 00:00 ～ 12\/31 12:59（UTC\+8）/)).toBeDefined();
    for (const t of getEventDailyTargets(CHRISTMAS, DURING)) {
      for (const m of t.monsters) {
        expect(screen.getAllByRole('link', { name: m }).some(a => a.getAttribute('href') === `/wiki/monsters/${encodeURIComponent(m)}`)).toBe(true);
      }
    }
    const candidateCount = [4, 5, 6].reduce((n, t) => n + getEventAreaCandidates(t as 4 | 5 | 6).length, 0);
    expect(screen.getAllByText(/^T[456]$/).length).toBeGreaterThanOrEqual(3 + 3);
    expect(candidateCount).toBeGreaterThan(0);
  });

  it('兌換 6 項、禮物三張表；禮物機率與背包視窗同一套格式', () => {
    renderAt(DURING);
    expect(screen.getAllByText('×10').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText('×30').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('金幣 1,000～3,000')).toBeDefined();
    expect(screen.getByText('金幣 5,000～7,000')).toBeDefined();
    expect(screen.getAllByText('0.0077%').length).toBe(2);
  });

  it('活動結束後：顯示最近一次活動標已結束，沒有掉落目標', () => {
    renderAt(Date.parse('2027-01-05T12:00:00+08:00'));
    expect(screen.getAllByText('已結束').length).toBeGreaterThan(0);
    expect(screen.getByText('活動已結束，沒有掉落目標。')).toBeDefined();
  });
});
