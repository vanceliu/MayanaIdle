import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChangesPage, ChangeLogPage } from '../ChangesPage';
import { WikiHome } from '../WikiHome';
import { STAR_CHART_UNLOCK_LEVEL, starPoints, starRefundCostPerPoint } from '../../../models/starChart';
import { ABILITY_CRYSTAL_COST_PER_TIER } from '../../../models/abilityCrystal';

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

  it('列表點版本號進詳細頁，分類只顯示不連結', () => {
    renderAt('/wiki/changes');
    expect(screen.getByRole('columnheader', { name: '分類' })).toBeTruthy();
    expect(screen.getAllByRole('cell', { name: 'Season 2' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Season 2' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: '1.0.0' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Season 2（1.0.0）');
    expect(screen.getByRole('heading', { name: '新職業：戰士' })).toBeTruthy();
  });

  it('星盤點數讀常數', () => {
    renderAt('/wiki/changes/1.0.0');
    expect(screen.getByText(new RegExp(`Lv30 → Lv${STAR_CHART_UNLOCK_LEVEL}；Lv100 共 71 → ${starPoints(100)} 點`))).toBeTruthy();
  });

  it('隨機技能更換費用寫每階金額、讀常數', () => {
    renderAt('/wiki/changes/1.0.0');
    expect(screen.getByText(`隨機技能更換費用（× 裝備階級）每階 500,000 → ${ABILITY_CRYSTAL_COST_PER_TIER.toLocaleString()}`)).toBeTruthy();
  });

  it('回流獎勵、斬殺躍擊、聊天紀錄保存讀常數', () => {
    renderAt('/wiki/changes/1.0.0');
    expect(screen.getByRole('heading', { name: '回流獎勵' })).toBeTruthy();
    expect(screen.getByText(/信箱收到「Season 1 回流獎勵（每個帳號限領一次）」：幸運藥水 ×10/)).toBeTruthy();
    expect(screen.getByText(/幸運藥水：掉寶倍率 ×2，每瓶上線時間 2 小時（離線不扣）/)).toBeTruthy();
    expect(screen.getByText('斬殺：射程 8 格，躍至目標相鄰格後斬擊（已在相鄰格則原地斬）')).toBeTruthy();
    expect(screen.getByText(/聊天紀錄改存在自己的瀏覽器：每隻角色最多 300 則、保留 7 天/)).toBeTruthy();
  });

  it('洗點費用讀常數', () => {
    renderAt('/wiki/changes/1.0.0');
    expect(screen.getByText(`洗點費用每點：等級 × 1,000 → 等級 × ${starRefundCostPerPoint(1).toLocaleString()} 金幣`)).toBeTruthy();
  });

  it('本季的鈍器補血效果、戰吼全隊、跟隨隊長讀常數', () => {
    renderAt('/wiki/changes/1.0.0');
    expect(screen.getByText(/單手鈍器本體新增補血效果 \+2%～\+10%/)).toBeTruthy();
    expect(screen.getByText(/戰吼為全隊技能.*80% 的效果/)).toBeTruthy();
    expect(screen.getByText(/跟隨隊長.*走回隊長 2 格內.*「純跟隨」或「邊走邊打」/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '介面' })).toBeTruthy();
  });

  it('舊網址 /wiki/changes/season2 導向 1.0.0 詳細頁', () => {
    renderAt('/wiki/changes/season2');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Season 2（1.0.0）');
  });

  it('1.0.1 詳細頁：攻擊路星座、怒氣分支等級成長、交付印記、依序補滿 buff', () => {
    renderAt('/wiki/changes/1.0.1');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('1.0.1');
    expect(screen.getByText(/嗜血・怒氣分支.*I／II／III ＝ \+0\.075%／\+0\.15%／\+0\.25%/)).toBeTruthy();
    expect(screen.getByText(/狂暴・怒氣分支.*I／II／III ＝ \+30%／\+60%／\+100%/)).toBeTruthy();
    expect(screen.getByText(/另可交混沌、重刻、新增、封印、刪除、腐化印記，2～3 個換 1 個/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '自動天賦' })).toBeTruthy();
  });

  it('列表的 1.0.1 版本號連到詳細頁', () => {
    renderAt('/wiki/changes');
    fireEvent.click(screen.getByRole('link', { name: '1.0.1' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('1.0.1');
  });

  it('列表上每個版本號都連到自己的詳細頁', () => {
    renderAt('/wiki/changes');
    const versions = screen.getAllByRole('row').slice(1).map(row => row.querySelector('td')!.textContent!);
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      cleanup();
      renderAt('/wiki/changes');
      fireEvent.click(screen.getByRole('link', { name: version }));
      expect(screen.getByRole('heading', { level: 2 }).textContent).toMatch(new RegExp(version.replace(/\./g, '\\.')));
    }
  });

  it('1.0.4 詳細頁：定時獨特魔物機率、星盤說明數值讀常數', () => {
    renderAt('/wiki/changes/1.0.4');
    expect(screen.getByText(/每 10 分鐘判定機率 50% → 100%/)).toBeTruthy();
    expect(screen.getByText(/每把武器傷害 ×40%，兩把合計 80%/)).toBeTruthy();
    expect(screen.getByText(/盾牌防禦力（含強化）的 50% 轉為額外攻擊力；格擋率 −8（百分點）/)).toBeTruthy();
  });

  it('1.0.7 詳細頁：旋風斬血量分支', () => {
    renderAt('/wiki/changes/1.0.7');
    expect(screen.getByText(/改名「旋風斬・血量分支」/)).toBeTruthy();
    expect(screen.getByText(/當下 HP × 5\.5% 的傷害，滿血時最高/)).toBeTruthy();
    expect(screen.getByText('怒氣消耗 15 → 30；命中不獲得怒氣不變')).toBeTruthy();
  });

  it('1.0.6 詳細頁：旋風斬怒氣分支寫 1.0.6 當時的數值', () => {
    renderAt('/wiki/changes/1.0.6');
    expect(screen.getByText(/怒氣消耗 30 → 15；5 下持續 5 秒（每 1 秒一下）→ 持續 4 秒（每 0.8 秒一下）/)).toBeTruthy();
    expect(screen.getByText(/受到傷害 \+8% → \+5%/)).toBeTruthy();
  });

  it('1.0.2 詳細頁：技能等級倍率、旋風斬秒數、更新倒數讀常數', () => {
    renderAt('/wiki/changes/1.0.2');
    expect(screen.getByText(/技能攻擊力與物理段一起 ×0.3／×0.6/)).toBeTruthy();
    expect(screen.getByText(/持續到 5 秒結束/)).toBeTruthy();
    expect(screen.getByText(/倒數 5 秒自動重新整理/)).toBeTruthy();
  });

  it('不在列表上的版本回列表', () => {
    renderAt('/wiki/changes/0.9.18');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('改版資訊');
  });

  it('未知版本回列表', () => {
    renderAt('/wiki/changes/season9');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('改版資訊');
  });
});
