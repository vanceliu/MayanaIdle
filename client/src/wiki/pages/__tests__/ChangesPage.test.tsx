import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChangesPage, ChangeLogPage } from '../ChangesPage';
import { WikiHome } from '../WikiHome';
import { STAR_CHART_UNLOCK_LEVEL, starPoints } from '../../../models/starChart';

/**
 * @vitest-environment jsdom
 *
 * Wiki 改版資訊（`43-wiki-system.md` § 4.15）：首頁第一張卡片 → 版本列表 → 版本詳細。
 */
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/wiki" element={<WikiHome />} />
        <Route path="/wiki/changes" element={<ChangesPage />} />
        <Route path="/wiki/changes/:version" element={<ChangeLogPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ChangesPage', () => {
  afterEach(cleanup);

  it('Wiki 首頁第一張卡片是改版資訊', () => {
    renderAt('/wiki');
    expect(screen.getAllByRole('heading', { level: 3 })[0].textContent).toBe('改版資訊');
  });

  it('列表點 Season 2 進詳細頁', () => {
    renderAt('/wiki/changes');
    fireEvent.click(screen.getByRole('link', { name: 'Season 2' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Season 2（1.0.0）');
    expect(screen.getByRole('heading', { name: '新職業：戰士' })).toBeTruthy();
  });

  it('星盤點數讀常數', () => {
    renderAt('/wiki/changes/season2');
    expect(screen.getByText(new RegExp(`Lv30 → Lv${STAR_CHART_UNLOCK_LEVEL}；Lv100 共 71 → ${starPoints(100)} 點`))).toBeTruthy();
  });

  it('本季的鈍器補血效果、戰吼全隊、跟隨隊長讀常數', () => {
    renderAt('/wiki/changes/season2');
    expect(screen.getByText(/單手鈍器本體新增補血效果 \+2%～\+10%/)).toBeTruthy();
    expect(screen.getByText(/戰吼為全隊技能.*80% 的效果/)).toBeTruthy();
    expect(screen.getByText(/跟隨隊長.*走回隊長 2 格內.*「純跟隨」或「邊走邊打」/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '介面' })).toBeTruthy();
  });

  it('未知版本回列表', () => {
    renderAt('/wiki/changes/season9');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('改版資訊');
  });
});
