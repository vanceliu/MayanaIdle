import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { MapsPage } from '../MapsPage';
import { ItemsPage } from '../ItemsPage';
import { MONSTER_SEEDS } from '../../../db/seed';
import { UNIQUE_MONSTER_DROPS } from '../../../db/seed/dropSeeds';
import { getItemById } from '../../../models/items';

/**
 * @vitest-environment jsdom
 *
 * 獨特魔物在地圖頁與道具頁的呈現（`43-wiki-system.md` § 4.4、§ 4.5；`25-monster-system.md` § 25.13）
 */

function renderMap(areaId: string) {
  return render(
    <MemoryRouter initialEntries={[`/wiki/maps/${areaId}`]}>
      <Routes>
        <Route path="/wiki/maps/:areaId" element={<MapsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderItem(name: string) {
  return render(
    <MemoryRouter initialEntries={[`/wiki/items/${encodeURIComponent(name)}`]}>
      <Routes>
        <Route path="/wiki/items/:itemName" element={<ItemsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const SPAWN_LINE = /（(Boss|獨特魔物)）：/;

describe('地圖頁的 Boss／獨特魔物出現方式（`26-spawn-pressure.md` § 26.4、§ 26.4.1）', () => {
  it('隨機出現：待滿 5 分鐘後每生一隻怪判定，機率 10%', () => {
    renderMap('snow-field');
    const line = screen.getByText('冰牙狼王', { selector: 'strong' }).closest('li') as HTMLElement;
    expect(line.textContent).toBe('冰牙狼王（獨特魔物）：在此地圖待滿 5 分鐘後，每生一隻怪判定一次，場上最多 1 隻；機率 每次 10%');
  });

  it('Boss：同隨機出現的規則', () => {
    renderMap('snow-field-deep');
    expect((screen.getByText('雪地之主', { selector: 'strong' }).closest('li') as HTMLElement).textContent).toContain('（Boss）：在此地圖待滿 5 分鐘後');
  });

  it('每 10 分鐘：同地圖組合併一條，出現其中 1 隻、必出', () => {
    renderMap('demon-altar');
    const line = screen.getByText('血祭大祭司、祭壇巨像').closest('li') as HTMLElement;
    expect(line.textContent).toBe('血祭大祭司、祭壇巨像（獨特魔物）：台灣時間每 10 分鐘整（:00、:10、:20…）出現其中 1 隻；機率 100%');
  });

  it('每 15 分鐘群出：名單全部同時出現、必出', () => {
    renderMap('dragon-valley');
    const lines = screen.getAllByText('大莫蜘蛛女王、骷髏神射將、骷髏親衛隊長').map(el => (el.closest('li') as HTMLElement).textContent);
    expect(lines).toHaveLength(2);
    for (const text of lines) expect(text).toContain('台灣時間每 15 分鐘整（:00、:15、:30、:45）全部同時出現；機率 100%');
  });

  it('多樓層地圖：有 Boss 或獨特魔物的樓層各自列出', () => {
    renderMap('ivory-tower');
    const floors = new Set(MONSTER_SEEDS.filter(m => (m.isUnique || m.isBoss) && m.area.startsWith('ivory-tower-')).map(m => m.area));
    expect(floors.size).toBeGreaterThan(0);
    const lines = screen.getAllByRole('listitem').filter(li => SPAWN_LINE.test(li.textContent ?? ''));
    expect(lines.length).toBeGreaterThanOrEqual(floors.size);
  });

  it('沒有 Boss 與獨特魔物的地圖不列出現方式', () => {
    const area = MONSTER_SEEDS.find(m => !MONSTER_SEEDS.some(u => (u.isUnique || u.isBoss) && u.area === m.area) && !/-\d+f$/.test(m.area))!.area;
    renderMap(area);
    expect(screen.queryAllByRole('listitem').filter(li => SPAWN_LINE.test(li.textContent ?? ''))).toHaveLength(0);
  });
});

describe('道具頁的獨特材料', () => {
  it.each(UNIQUE_MONSTER_DROPS.map(d => [getItemById(d.materialItemId)!.name, d.monster]))('%s 每個出沒地圖一列：地圖連結、來源獨特魔物、10% 掉率與獨特配方用途', (material, monster) => {
    renderItem(material);
    const areas = [...new Set(MONSTER_SEEDS.filter(m => m.name === monster).map(m => m.area))];
    const rows = screen.getAllByText(new RegExp(`（獨特魔物：${monster}）`)).map(el => el.closest('tr') as HTMLElement);
    expect(rows.map(r => within(r).getByRole('link').getAttribute('href'))).toEqual(areas.map(a => `/wiki/maps/${a}`));
    for (const row of rows) expect(within(row).getAllByRole('cell')[1].textContent).toBe('10.0%');
    expect(screen.getAllByText(/獨特配方/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/無掉落資料/)).toBeNull();
  });
});
