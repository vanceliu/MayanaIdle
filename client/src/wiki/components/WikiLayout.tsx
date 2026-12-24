import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import './WikiLayout.css';

const NAV_ITEMS = [
  { path: '/wiki', label: '首頁', end: true },
  { path: '/wiki/changes', label: '改版資訊' },
  { path: '/wiki/start', label: '開始' },
  { path: '/wiki/classes', label: '職業' },
  { path: '/wiki/weapons', label: '武器' },
  { path: '/wiki/armor', label: '防具' },
  { path: '/wiki/affixes', label: '詞綴' },
  { path: '/wiki/monsters', label: '怪物' },
  { path: '/wiki/maps', label: '地圖' },
  { path: '/wiki/items', label: '道具' },
  { path: '/wiki/skills', label: '技能' },
  { path: '/wiki/star-chart', label: '星盤' },
  { path: '/wiki/crafting', label: '鐵匠鋪' },
  { path: '/wiki/exp-table', label: '經驗表' },
  { path: '/wiki/attributes', label: '屬性公式' },
  { path: '/wiki/combat', label: '戰鬥計算' },
  { path: '/wiki/quests', label: '任務系統' },
  { path: '/wiki/talents', label: '自動天賦' },
  { path: '/wiki/arena', label: '競技場' },
  { path: '/wiki/events', label: '活動' },
  { path: '/wiki/credits', label: '素材來源' },
];

export function WikiLayout() {
  const navigate = useNavigate();

  return (
    <div className="wiki-layout">
      <header className="wiki-header">
        <h1 className="wiki-title" onClick={() => navigate('/wiki')}>
          MayanaIdle Wiki
        </h1>
      </header>
      <div className="wiki-body">
        <nav className="wiki-sidebar">
          {NAV_ITEMS.map(item => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              className={({ isActive }) =>
                `wiki-nav-link ${isActive ? 'active' : ''}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <main className="wiki-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
