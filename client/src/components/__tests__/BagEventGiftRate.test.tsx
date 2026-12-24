import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BagPanel } from '../BagPanel';
import { useGameStore } from '../../stores/gameStore';
import { bagItemById } from '../../testing/bagFixtures';
import { SEASONAL_EVENTS } from '../../db/seed/seasonalEvents';

vi.mock('../../hooks/useEquipmentTemplates', () => ({
  useEquipmentTemplates: () => [],
}));

/**
 * @vitest-environment jsdom
 *
 * 背包「機率」按鈕也能指定季節活動貨幣，開禮物機率視窗（`58-seasonal-event.md` § 58.8）。
 */

const T5_SOCK = SEASONAL_EVENTS.find(e => e.id === 'christmas-2026')!.currencyItemIds[5]!;

function tap(el: Element) {
  fireEvent.pointerDown(el, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerUp(el, { button: 0, clientX: 10, clientY: 10 });
}

const firstCell = () => document.querySelector('.bag-cell') as HTMLElement;

beforeEach(() => {
  useGameStore.setState({
    character: { name: 'T', className: 'knight', level: 50, gold: 0, id: 1, userId: 1 } as never,
    equippedGear: {}, inventory: [], bagItems: [bagItemById(T5_SOCK, 4)], bagSlotMap: {}, combatLogs: [],
  });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('禮物機率視窗', () => {
  it('活動期間：機率模式標出貨幣，點下開視窗，列出類別與各項機率', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-28T12:00:00+08:00'));
    render(<BagPanel />);
    fireEvent.click(screen.getByRole('button', { name: '機率' }));
    expect(firstCell().className).toContain('enh-target');
    tap(firstCell());
    expect(screen.getByText('禮物機率')).toBeDefined();
    expect(screen.getByText('金幣 3,000～5,000')).toBeDefined();
    expect(screen.getByText('50.0%')).toBeDefined();
    expect(screen.getByText('印記')).toBeDefined();
    expect(screen.getAllByText('0.015%').length).toBe(6);
    expect(screen.getAllByText('0.0077%').length).toBe(1);
    expect(useGameStore.getState().bagItems[0].amount).toBe(4);
  });

  it('活動外：貨幣不是機率模式的目標', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-03T12:00:00+08:00'));
    render(<BagPanel />);
    fireEvent.click(screen.getByRole('button', { name: '機率' }));
    expect(firstCell().className).toContain('enh-target-off');
    tap(firstCell());
    expect(screen.queryByText('禮物機率')).toBeNull();
  });
});
