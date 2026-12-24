import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MagicAcademy } from '../town/MagicAcademy';
import { AdventurerGuild } from '../town/AdventurerGuild';
import { useGameStore } from '../../stores/gameStore';

/**
 * @vitest-environment jsdom
 *
 * 職業魔法改由星盤學會（`56-star-chart.md` § 56.4）：魔法學院沒有職業技能分頁，冒險者工會沒有職業任務分頁。
 */

beforeEach(() => {
  useGameStore.setState({
    character: {
      name: 'TestKnight', className: 'knight', level: 15, exp: 0, expToNext: 1000, hp: 100, mp: 30,
      baseAttributes: { STR: 14, AGI: 14, VIT: 16, SPI: 10, INT: 10, CHA: 12 },
      bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
      gold: 1000, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
      currentFloor: null, skills: [], areaEnteredAt: Date.now(), createdAt: Date.now(), userId: 1,
    },
    skills: [], bagItems: [], adventurerQuests: [], guildProgress: { rank: 'F', points: 0 }, questBoardTownId: null,
  });
});

describe('魔法學院分頁（`13-town.md` § 13.9）', () => {
  it('只有學習魔法、製作魔法書', () => {
    render(<MagicAcademy />);
    expect(screen.getByText('學習魔法')).toBeDefined();
    expect(screen.getByText('製作魔法書')).toBeDefined();
    expect(screen.queryByText('職業技能')).toBeNull();
  });
});

describe('冒險者工會分頁（`13-town.md` § 13.10）', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('活動期間外只有冒險任務、懸賞', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-02-01T12:00:00+08:00'));
    const { container } = render(<AdventurerGuild />);
    const tabs = [...container.querySelectorAll('.storage-tabs button')].map(b => b.textContent);
    expect(tabs).toEqual(['冒險任務', '懸賞']);
  });

  it('季節活動期間多一個活動分頁（`58-seasonal-event.md` § 58.7）', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T12:00:00+08:00'));
    const { container } = render(<AdventurerGuild />);
    const tabs = [...container.querySelectorAll('.storage-tabs button')].map(b => b.textContent);
    expect(tabs).toEqual(['冒險任務', '懸賞', '聖誕節活動']);
  });
});
