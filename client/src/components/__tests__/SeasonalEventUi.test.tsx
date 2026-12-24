/**
 * @vitest-environment jsdom
 *
 * 季節活動介面（`58-seasonal-event.md` § 58.6、§ 58.7）：工會活動分頁與任務追蹤的活動列。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { AdventurerGuild } from '../town/AdventurerGuild';
import { QuestTrackerContent } from '../QuestTracker';
import { useGameStore } from '../../stores/gameStore';
import { useEventTrackerStore } from '../../stores/eventTrackerStore';
import { SEASONAL_EVENTS } from '../../db/seed/seasonalEvents';
import { getEventDailyTargets } from '../../models/seasonalEvent';
import { bagItemById } from '../../testing/bagFixtures';

const CHRISTMAS = SEASONAL_EVENTS.find(e => e.id === 'christmas-2026')!;
const DURING = Date.parse('2026-12-25T12:00:00+08:00');

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(DURING);
  localStorage.clear();
  useEventTrackerStore.setState({ hidden: {} });
  useGameStore.setState({
    character: {
      id: 7, name: 'Xmas', className: 'knight', level: 50, exp: 0, expToNext: 1000, hp: 100, mp: 30,
      baseAttributes: { STR: 14, AGI: 14, VIT: 16, SPI: 10, INT: 10, CHA: 12 },
      bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
      gold: 1000, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
      currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
    } as never,
    bagItems: [bagItemById(CHRISTMAS.currencyItemIds[4]!, 12)],
    adventurerQuests: [], craftQuests: [], bountyContracts: [], guildProgress: { rank: 'F', points: 0 }, questBoardTownId: null,
  });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('工會活動分頁', () => {
  it('列出今日三階的地圖與指定怪；持有數夠的項目才可兌換', () => {
    render(<AdventurerGuild />);
    fireEvent.click(screen.getByText('聖誕節活動', { selector: '.storage-tabs button' }));
    for (const t of getEventDailyTargets(CHRISTMAS, DURING)) {
      for (const m of t.monsters) expect(screen.getAllByText(m).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('至 12/31 12:59（UTC+8）')).toBeDefined();
    const cards = [...document.querySelectorAll('.shop-item')];
    expect(cards).toHaveLength(6);
    const button = (i: number) => within(cards[i] as HTMLElement).getByRole('button', { name: '兌換' }) as HTMLButtonElement;
    expect(button(0).disabled).toBe(false);
    expect(button(1).disabled).toBe(true);
    expect(button(2).disabled).toBe(true);
  });
});

describe('任務追蹤的活動列', () => {
  it('預設顯示；取消追蹤後隱藏並寫入 localStorage，活動分頁可再追蹤', () => {
    const tracker = render(<QuestTrackerContent />);
    expect(tracker.getByText('[活動]')).toBeDefined();
    fireEvent.click(tracker.getByRole('button', { name: '取消追蹤' }));
    expect(tracker.queryByText('[活動]')).toBeNull();
    expect(localStorage.getItem('mayana_event_tracker_hidden_christmas-2026_7')).toBe('1');
    tracker.unmount();

    render(<AdventurerGuild />);
    fireEvent.click(screen.getByText('聖誕節活動', { selector: '.storage-tabs button' }));
    fireEvent.click(screen.getByRole('button', { name: '追蹤' }));
    expect(localStorage.getItem('mayana_event_tracker_hidden_christmas-2026_7')).toBeNull();
  });

  it('活動外不顯示', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-02T12:00:00+08:00'));
    render(<QuestTrackerContent />);
    expect(screen.queryByText('[活動]')).toBeNull();
    expect(screen.getByText('目前無進行中的任務')).toBeDefined();
  });
});
