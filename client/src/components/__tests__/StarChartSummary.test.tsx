/**
 * @vitest-environment jsdom
 *
 * 星盤加成合計（`56-star-chart.md` § 56.5）：學會的職業技能一招一列，顯示目前等級。
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import { StarChartSummary } from '../StarChartPanel';

afterEach(cleanup);

const rendLine = (n: number) => ['learn', 'level0', 'level1'].slice(0, n).map(k => `knight-magic1-${k}`);

describe('StarChartSummary 職業技能', () => {
  it('只點生效顯示 I；生效＋等級 1 點顯示 II', () => {
    render(<StarChartSummary classId="knight" allocated={new Set(['knight-start', ...rendLine(1)])} />);
    expect(screen.getByText(/裂傷斬/).textContent).toBe('裂傷斬(I)');
    cleanup();
    render(<StarChartSummary classId="knight" allocated={new Set(['knight-start', ...rendLine(2)])} />);
    expect(screen.getByText(/裂傷斬/).textContent).toBe('裂傷斬(II)');
  });

  it('他職業的技能線列為不生效', () => {
    render(<StarChartSummary classId="thief" allocated={new Set(['thief-start', ...rendLine(3)])} />);
    expect(screen.getByText(/裂傷斬/).textContent).toBe('裂傷斬(III)（不生效）');
  });
});
