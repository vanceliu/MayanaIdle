import { useNavigate } from 'react-router-dom';
import './WikiHome.css';

const CATEGORIES = [
  { path: '/wiki/changes', label: '改版資訊', desc: '各版本（換季）的改動內容' },
  { path: '/wiki/start', label: '新手開始', desc: '選職業、出城、任務、製作、換地圖與遊戲機制，依遊玩順序介紹' },
  { path: '/wiki/classes', label: '職業', desc: '各職業定位、HP／MP、基礎迴避、基礎魔法、可用武器與職業特性' },
  { path: '/wiki/weapons', label: '武器', desc: '所有武器模板、材質、安定值、強化資訊' },
  { path: '/wiki/armor', label: '防具', desc: '防具列表、部位、安定值、強化資訊' },
  { path: '/wiki/affixes', label: '詞綴', desc: '各部位可帶的詞綴、階級數值、掉落機率' },
  { path: '/wiki/monsters', label: '怪物', desc: '怪物資料、屬性、等級、出沒區域、掉落物' },
  { path: '/wiki/maps', label: '地圖', desc: '區域結構、等級對應、怪物分佈' },
  { path: '/wiki/items', label: '道具', desc: '材料、藥水、卷軸、取得方式' },
  { path: '/wiki/skills', label: '技能', desc: '職業技能列表、學習限制' },
  { path: '/wiki/star-chart', label: '星盤', desc: '點數、節點數值、技能等級、命星、配點模擬' },
  { path: '/wiki/crafting', label: '鐵匠鋪', desc: '製作配方、材料需求與來源' },
  { path: '/wiki/exp-table', label: '經驗表', desc: 'Lv.1~100 升級所需經驗' },
  { path: '/wiki/attributes', label: '屬性公式', desc: 'STR/AGI/VIT/SPI/INT/CHA 效果' },
  { path: '/wiki/combat', label: '戰鬥計算', desc: '攻擊力、技能、命中、防禦公式' },
  { path: '/wiki/quests', label: '任務', desc: '冒險者工會（冒險任務／懸賞）、貢獻等階' },
  { path: '/wiki/talents', label: '自動天賦', desc: '天賦格、三種天賦的條件與實作、掉落與升級' },
  { path: '/wiki/arena', label: '競技場', desc: '段位與入場費、波次、票券場、兌換箱' },
  { path: '/wiki/events', label: '活動', desc: '季節活動的期間、目前掉落、兌換與禮物機率' },
  { path: '/wiki/credits', label: '素材來源', desc: '第三方素材的作者、授權與來源網址' },
];

export function WikiHome() {
  const navigate = useNavigate();

  return (
    <div className="wiki-home">
      <h2 className="wiki-home-title">瑪雅那 Wiki</h2>
      <p className="wiki-home-desc">遊戲資料查詢，點擊分類開始瀏覽。</p>
      <div className="wiki-home-grid">
        {CATEGORIES.map(cat => (
          <div
            key={cat.path}
            className="wiki-category-card"
            onClick={() => navigate(cat.path)}
          >
            <h3 className="wiki-category-label">{cat.label}</h3>
            <p className="wiki-category-desc">{cat.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
