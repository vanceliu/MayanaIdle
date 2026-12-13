/**
 * @vitest-environment jsdom
 *
 * Wiki 星盤頁（`43-wiki-system.md`）：數值取自 model 常數；配點模擬可點。
 */
import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StarChartPage } from '../StarChartPage';
import { STAR_NODES, starPoints } from '../../../models/starChart';

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const renderPage = () => render(<MemoryRouter><StarChartPage /></MemoryRouter>);

describe('StarChartPage', () => {
  it('列出全部命星與點數規則', () => {
    renderPage();
    for (const k of STAR_NODES.filter(n => n.kind === 'keystone')) expect(screen.getByRole('cell', { name: k.name })).toBeTruthy();
    expect(screen.getByText(new RegExp(`Lv\\.100 為 ${starPoints(100)} 點`))).toBeTruthy();
  });

  it('配點模擬：點節點沿路徑點上', () => {
    const { container } = renderPage();
    fireEvent.click(container.querySelector('.star-node[data-id="knight-attack-p2"]')!);
    // 點下的節點仍在 hover 中，顯示為「點一下會取消」的 is-removing
    expect(container.querySelectorAll('.star-node.is-allocated, .star-node.is-removing')).toHaveLength(3);
    expect(container.querySelector('.star-planner-bar')?.textContent).toContain('星點 3 / 66');
  });

  it('星點數值表列出冷卻縮減；命星標出位置（中心、外緣、職業盤）', () => {
    renderPage();
    expect(screen.getByRole('cell', { name: '+1%（與詞綴、buff、智力合計上限 50%）' })).toBeTruthy();
    const area = (name: string) => screen.getByRole('cell', { name }).nextElementSibling?.textContent;
    expect(area('血契之星')).toBe('中心');
    expect(area('貪婪之星')).toMatch(/^外緣（.+區）$/);
    expect(area('雙刃之星')).toBe('戰士職業盤');
  });

  it('配點模擬：分頁切到職業盤，標籤顯示該盤點數', () => {
    const { container } = renderPage();
    fireEvent.click(screen.getByRole('tab', { name: /騎士職業盤/ }));
    fireEvent.click(container.querySelector('.star-node[data-id="knight-m0-o1"]')!);
    expect(screen.getByRole('tab', { name: '騎士職業盤（2）' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '共通盤（1）' })).toBeTruthy();
  });
});
