/**
 * @vitest-environment jsdom
 *
 * 遺產頁（`45-legacy-archive.md` § 45.3）：一次只看一季、缺欄位顯示「—」、刪除前確認。
 */
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { LegacyArchivePage } from '../LegacyArchivePage';
import type { LegacyArchive } from '../../models/legacyArchive';

const archive = (id: number, season: number, label: string, payload: object): LegacyArchive => ({
  id, type: 'character', label, className: 'knight', level: 50, dataVersion: 14, season, archivedAt: 0, payload: JSON.stringify(payload),
});
const ARCHIVES = [
  archive(1, 0, '舊騎士', { character: { name: '舊騎士', className: 'knight', level: 50 } }),
  archive(2, 1, '新騎士', { character: { name: '新騎士', className: 'knight', level: 90, gold: 7 } }),
];

function renderPage(onDelete = vi.fn(async () => true)) {
  render(
    <LegacyArchivePage
      archives={ARCHIVES}
      loadArchive={async id => ARCHIVES.find(a => a.id === id) ?? null}
      loadStarBoard={async () => null}
      onDelete={onDelete}
      onBack={() => {}}
    />,
  );
  return onDelete;
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

describe('LegacyArchivePage', () => {
  it('預設最新一季，下拉切換季別只列該季', async () => {
    renderPage();
    const select = screen.getByRole('combobox', { name: '季別' }) as HTMLSelectElement;
    expect(select.value).toBe('1');
    expect(screen.queryByText('舊騎士')).toBeNull();
    fireEvent.change(select, { target: { value: '0' } });
    expect(screen.getByRole('button', { name: /舊騎士/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /新騎士/ })).toBeNull();
  });

  it('快照缺的欄位顯示「—」', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('經驗').nextSibling?.textContent).toBe('—'));
    expect(screen.getByText('金幣').nextSibling?.textContent).toBe('7');
  });

  it('刪除前要確認，取消就不刪', async () => {
    const onDelete = renderPage();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const del = await screen.findByRole('button', { name: '刪除這筆遺產' });
    fireEvent.click(del);
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(del);
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(2));
    confirm.mockRestore();
  });
});

describe('LegacyArchivePage 星盤（§ 45.3）', () => {
  const BOARD = {
    nodes: [
      { id: 'thief-start', name: '盜賊起點', kind: 'start', x: 0, y: 0, effects: [], classId: 'thief' },
      { id: 'old-node', name: '舊星點', kind: 'point', x: 40, y: 0, effects: [{ key: 'hpPct', label: '最大 HP', value: 1, unit: '%' }] },
      { id: 'other', name: '沒點的', kind: 'point', x: 80, y: 0, effects: [] },
    ],
    edges: [['thief-start', 'old-node'], ['old-node', 'other']],
  };
  const THIEF = archive(3, 1, '盜賊', { character: { name: '盜賊', className: 'thief', level: 60, starChart: ['thief-start', 'old-node'] } });

  function renderWith(loadStarBoard: (season: number) => Promise<string | null>) {
    return render(
      <LegacyArchivePage
        archives={[THIEF]}
        loadArchive={async () => THIEF}
        loadStarBoard={loadStarBoard}
        onDelete={async () => true}
        onBack={() => {}}
      />,
    );
  }

  it('以該季封存盤面唯讀顯示，標示已點節點', async () => {
    const load = vi.fn(async () => JSON.stringify(BOARD));
    const { container } = renderWith(load);
    await waitFor(() => expect(container.querySelector('.legacy-star-board .star-board.is-locked')).not.toBeNull());
    expect(load).toHaveBeenCalledWith(1);
    const node = (id: string) => container.querySelector(`.star-node[data-id="${id}"]`)!;
    expect(node('old-node').classList.contains('is-allocated')).toBe(true);
    expect(node('other').classList.contains('is-allocated')).toBe(false);
    expect(node('other').classList.contains('is-reachable')).toBe(false);
    fireEvent.click(node('other'));
    expect(node('other').classList.contains('is-allocated')).toBe(false);
  });

  it('該季沒有封存盤面顯示「—」', async () => {
    renderWith(async () => null);
    await waitFor(() => expect(screen.getByText('星盤', { selector: 'h4' }).nextSibling?.textContent).toBe('—'));
  });
});
