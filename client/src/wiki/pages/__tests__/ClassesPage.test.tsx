import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ClassesPage, CLASS_PAGE_ORDER } from '../ClassesPage';
import { CLASS_NAMES_ZH } from '../../../models/character';
import { CLASS_SKILLS } from '../../../models/classSkills';
import { CLASS_BASE_DODGE, DUAL_STRIKE_CHANCE } from '../../../systems/combat';
import { getBasicMagicLearnText } from '../../../models/skillRestrictions';
import { getClassTraits } from '../../data/classGuide';

/**
 * @vitest-environment jsdom
 *
 * Wiki 職業頁（`43-wiki-system.md` § 4.0.1）：總覽表、職業切換、特性與可用武器取自 model 與 seed。
 */
function renderPage() {
  return render(<MemoryRouter><ClassesPage /></MemoryRouter>);
}

const selectClass = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

describe('職業頁涵蓋所有職業', () => {
  it('分頁順序包含每個職業各一次', () => {
    expect([...CLASS_PAGE_ORDER].sort()).toEqual(Object.keys(CLASS_NAMES_ZH).sort());
  });
});

describe('ClassesPage', () => {
  afterEach(cleanup);

  it('每個職業一顆分頁按鈕，總覽表每職業一列', () => {
    renderPage();
    const tabs = within(screen.getByRole('tablist', { name: '職業' })).getAllByRole('tab');
    expect(tabs.map(t => t.textContent)).toEqual(CLASS_PAGE_ORDER.map(c => CLASS_NAMES_ZH[c]));
    for (const c of CLASS_PAGE_ORDER) expect(screen.getByRole('cell', { name: CLASS_NAMES_ZH[c] })).toBeTruthy();
  });

  it('盜賊：基礎迴避與雙刀打兩下取自常數', () => {
    renderPage();
    selectClass(CLASS_NAMES_ZH.thief);
    expect(screen.getByText(new RegExp(`基礎迴避 ${CLASS_BASE_DODGE.thief}%（其他職業 ${CLASS_BASE_DODGE.knight}%）`))).toBeTruthy();
    expect(screen.getByText(new RegExp(`${DUAL_STRIKE_CHANCE}% 機率打兩下`))).toBeTruthy();
  });

  it('牧師：全隊技能列出所有 party 技能', () => {
    const party = CLASS_SKILLS.filter(s => s.className === 'priest' && s.skill.party).map(s => s.name);
    expect(party.length).toBeGreaterThan(0);
    expect(getClassTraits('priest')[0]).toBe(`${party.join('、')}同時作用於同地圖的隊友`);
  });

  it('騎士：盾擊暈眩依盾牌、基礎魔法條件', () => {
    renderPage();
    expect(screen.getByText('盾擊：左手裝備盾牌時暈眩 3 秒，否則 1.5 秒')).toBeTruthy();
    expect(screen.getByText(new RegExp(getBasicMagicLearnText('knight')))).toBeTruthy();
  });

  it('元素師沒有職業特性時顯示「無」', () => {
    renderPage();
    selectClass(CLASS_NAMES_ZH.elementalist);
    expect(getClassTraits('elementalist')).toEqual([]);
    expect(screen.getByText('無')).toBeTruthy();
  });

  it('可用武器：騎士單手法杖到 T6（T7 限法系）；鋼爪只有盜賊', () => {
    renderPage();
    const weaponCells = () => within(screen.getByRole('table', { name: '可用武器' })).getAllByRole('cell').map(c => c.textContent);
    expect(weaponCells()[3]).toBe('T6');
    expect(weaponCells()[9]).toBe('—');
    selectClass(CLASS_NAMES_ZH.thief);
    expect(weaponCells()[9]).toBe('T7');
  });

  it('職業魔法依級數列出該職業 7 招', () => {
    renderPage();
    selectClass(CLASS_NAMES_ZH.priest);
    const rows = within(screen.getByRole('table', { name: '職業魔法' })).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(CLASS_SKILLS.filter(s => s.className === 'priest').length);
  });
});

describe('getBasicMagicLearnText', () => {
  it('依學習限制推出間隔', () => {
    expect(getBasicMagicLearnText('knight')).toBe('等級 50 後才能學習 1 級魔法');
    expect(getBasicMagicLearnText('elf')).toBe('每 8 級可學習或升級一次');
    expect(getBasicMagicLearnText('elementalist')).toBe('每 4 級可學習或升級一次');
    expect(getBasicMagicLearnText('priest')).toBe('每 5 級可學習或升級一次');
    expect(getBasicMagicLearnText('thief')).toBe('每 8 級可學習或升級一次');
  });
});
