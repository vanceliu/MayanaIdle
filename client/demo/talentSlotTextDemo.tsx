/**
 * 天賦格格數文字（`talent-slot-text.html`）：背包 tooltip 與安裝選單，現行與建議並排。
 * 格數取自 `models/talent.ts`。
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  TALENT_TYPE_LABELS, defaultConditionCount, supportsExtraActions, talentSlotCapacity,
  type TalentSlotTier, type TalentType,
} from '../src/models/talent';

const TIERS: TalentSlotTier[] = [1, 2, 3, 4];
const COUNTS: Record<TalentSlotTier, number> = { 1: 3, 2: 2, 3: 1, 4: 1 };

function Tooltip({ tier, proposed }: { tier: TalentSlotTier; proposed: boolean }) {
  return (
    <div className="bag-tooltip">
      <div className="bag-tooltip-content">
        <div className="tooltip-name">天賦格</div>
        <div className="tooltip-stat">階級: T{tier}</div>
        {proposed ? (
          <>
            <div className="tooltip-stat">
              共 {talentSlotCapacity(tier)} 格：條件 {defaultConditionCount(tier)} ＋ 動作 1
            </div>
            {tier >= 3 && <div className="tooltip-stat">戰鬥、常駐可自由分配條件與動作</div>}
          </>
        ) : (
          <div className="tooltip-stat">條件槽 {tier} ＋ 動作槽 1</div>
        )}
        <div className="tooltip-count">數量: {COUNTS[tier]}</div>
        <div className="tooltip-hint">拖到天賦面板安裝</div>
      </div>
    </div>
  );
}

function InstallMenu({ type, proposed }: { type: TalentType; proposed: boolean }) {
  return (
    <div className="demo-menu-card">
      <div className="demo-menu-label">在「{TALENT_TYPE_LABELS[type]}」分頁按 ＋</div>
      <ul className="talent-slot-menu">
        {TIERS.map(tier => (
          <li key={tier}>
            <button>
              <span className="talent-slot-tier">T{tier}</span>
              {proposed
                ? `共 ${talentSlotCapacity(tier)} 格${supportsExtraActions({ tier, assignedType: type }) ? '・可分配' : ''}`
                : `${tier} 個條件槽`}
              <span className="talent-add-count">×{COUNTS[tier]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function App() {
  return (
    <>
      <p className="demo-section">背包「天賦」分頁的 tooltip</p>
      <div className="demo-cols">
        {[false, true].map(proposed => (
          <div key={String(proposed)} className="demo-col">
            <h3>{proposed ? '建議' : '現行'}</h3>
            <div className="demo-tips">
              {TIERS.map(tier => <Tooltip key={tier} tier={tier} proposed={proposed} />)}
            </div>
          </div>
        ))}
      </div>

      <p className="demo-section">天賦面板的安裝選單</p>
      <div className="demo-cols">
        {[false, true].map(proposed => (
          <div key={String(proposed)} className="demo-col">
            <h3>{proposed ? '建議' : '現行'}</h3>
            <InstallMenu type="combat" proposed={proposed} />
            <InstallMenu type="supply" proposed={proposed} />
          </div>
        ))}
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
