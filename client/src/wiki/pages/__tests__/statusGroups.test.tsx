import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { SkillsPage } from '../SkillsPage';
import { sharedStatusGroups, STATUS_CATEGORY_LABELS } from '../../data/statusGroups';

/**
 * @vitest-environment jsdom
 *
 * Wiki 技能頁「狀態種類」：同 category 的技能／道具互蓋（`24-buff-debuff.md` § 24.3）。
 */

const names = (category: string) => sharedStatusGroups().find(g => g.category === category)?.sources.map(s => s.name);

describe('sharedStatusGroups', () => {
  it.each([
    ['accuracy', ['精準射擊', '鷹眼', '精準打擊']],
    ['defense-buff', ['魔法盔甲', '高級魔法盔甲', '鋼鐵護盾']],
    ['weapon-bless', ['祝福武器', '祝福魔法武器']],
    ['speed', ['加速術', '強化加速術', '綠色藥水', '強化綠色藥水']],
    ['sanctuary', ['聖域', '神聖領域']],
    ['defense-down', ['護甲崩壞', '極冰封印']],
  ])('%s 包含 %j', (category, expected) => {
    expect(names(category)).toEqual(expect.arrayContaining(expected));
  });

  it('減速：基礎冰系魔法、職業技能、星盤分支與凍結打擊共用', () => {
    expect(names('slow')).toEqual(expect.arrayContaining([
      '寒霜', '冰霜', '冰環', '冰暴', '暴風雪', '血濺咒殺', '震地猛擊', '衝鋒突進・衝鋒震地', '元素風暴・冰之風暴', '凍結打擊',
    ]));
  });

  it('流血：裂傷斬與星盤爆擊撕裂共用', () => {
    expect(names('bleeding')).toEqual(['裂傷斬', '爆擊撕裂']);
  });

  it('暈眩、流血不可刷新；其餘為後施放覆蓋', () => {
    for (const g of sharedStatusGroups()) expect(g.refreshable).toBe(g.category !== 'stun' && g.category !== 'bleeding');
  });

  it('只有單一來源的中毒、凍傷不列', () => {
    const categories = sharedStatusGroups().map(g => g.category);
    expect(categories).not.toContain('poisoned');
    expect(categories).not.toContain('frostbite');
  });

  it('只列兩個以上來源的組，且每組都有顯示名稱', () => {
    for (const g of sharedStatusGroups()) {
      expect(g.sources.length).toBeGreaterThanOrEqual(2);
      expect(STATUS_CATEGORY_LABELS[g.category]).toBeDefined();
    }
  });

  it('單一技能的星盤改寫不算第二個來源（盾擊與震盪盾擊）', () => {
    expect(names('stun')?.filter(n => n.startsWith('盾擊'))).toEqual(['盾擊']);
  });

  it('自身增益排在怪物減益前面', () => {
    const targets = sharedStatusGroups().map(g => g.target);
    expect(targets.lastIndexOf('self')).toBeLessThan(targets.indexOf('monster'));
  });
});

describe('SkillsPage 狀態種類', () => {
  it('每個共用來源一列，種類與規則合併儲存格', () => {
    const { container } = render(<SkillsPage />);
    for (const g of sharedStatusGroups()) {
      const rows = [...container.querySelectorAll(`tr[data-status-category="${g.category}"]`)];
      expect(rows).toHaveLength(g.sources.length);
      expect(rows[0].querySelector('td[rowspan]')?.textContent).toContain(g.label);
      g.sources.forEach((s, i) => expect(rows[i].textContent).toContain(s.effect));
    }
  });
});
