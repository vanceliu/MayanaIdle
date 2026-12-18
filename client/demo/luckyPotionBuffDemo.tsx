/**
 * 幸運藥水倒數格（`lucky-potion-buff.html`）：排在回鍋加倍之後、一般 buff 之前，現實時間倒數。
 * 圖示用遊戲的 `GameIcon`／`getEffectIcon`；框色與圖示為候選，定案後寫進 App.css 與 BuffBar。
 */
import { StrictMode, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { GameIcon } from '../src/components/GameIcon';
import { getEffectIcon } from '../src/models/iconMap';

const COLORS = [
  { label: '綠', value: '#22C55E' },
  { label: '翠綠', value: '#10B981' },
  { label: '金', value: '#F59E0B' },
  { label: '紫', value: '#A855F7' },
  { label: '粉', value: '#EC4899' },
  { label: '青', value: '#06B6D4' },
];
const ICONS = ['items/bubbling-flask', 'items/potion-ball', 'items/standing-potion', 'items/gem-pendant'];
const BUFF_CATEGORIES = ['speed', 'crit-buff', 'defense-buff'];
const BUFF_TIMERS = ['14:23', '4:24', '58s'];

function formatTime(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  if (m > 0) return `${m}:${s.toString().padStart(2, '0')}`;
  return `${s}s`;
}

interface Look { color: string; icon: string; remainingMin: number; rested: boolean; tooltip: boolean }

function Bar({ look, iconSize, top }: { look: Look; iconSize: number; top: number }) {
  const timerStyle = iconSize < 36 ? { fontSize: 11 } : undefined;
  return (
    <div className="demo-bar" style={{ top, '--lucky-color': look.color } as CSSProperties}>
      {look.rested && (
        <div className="buff-icon is-rested">
          <GameIcon name="items/hourglass" size={iconSize} />
          <span className="buff-timer" style={timerStyle}>11:59:23</span>
        </div>
      )}
      <div className="buff-icon demo-lucky" style={{ position: 'relative' }}>
        <GameIcon name={look.icon} size={iconSize} />
        <span className="buff-timer" style={timerStyle}>{formatTime(look.remainingMin * 60_000)}</span>
        {look.tooltip && (
          <div className="demo-tooltip buff-tooltip-content" style={{ left: '100%', top: 0, marginLeft: 8 }}>
            <div className="buff-tooltip-name demo-lucky">幸運</div>
            <div className="buff-tooltip-desc">掉寶倍率 ×2</div>
            <div className="buff-tooltip-time">剩餘: {formatTime(look.remainingMin * 60_000)}</div>
            <div className="buff-tooltip-source">來源: 幸運藥水</div>
          </div>
        )}
      </div>
      {BUFF_CATEGORIES.map((category, i) => (
        <div key={category} className="buff-icon is-buff">
          <GameIcon name={getEffectIcon(category)} size={iconSize} />
          <span className="buff-timer" style={timerStyle}>{BUFF_TIMERS[i]}</span>
        </div>
      ))}
    </div>
  );
}

function App() {
  const [look, setLook] = useState<Look>({ color: COLORS[0].value, icon: ICONS[0], remainingMin: 83, rested: true, tooltip: true });
  const [copied, setCopied] = useState(false);
  const update = (patch: Partial<Look>) => setLook(l => ({ ...l, ...patch }));
  const exported = JSON.stringify({ color: look.color, icon: look.icon }, null, 2);

  return (
    <>
      <div className="demo-controls">
        <h3>樣式</h3>
        <label>
          <span>框色</span>
          <span className="demo-swatches">
            {COLORS.map(c => (
              <span
                key={c.value}
                title={`${c.label} ${c.value}`}
                className={`demo-swatch${look.color === c.value ? ' is-selected' : ''}`}
                style={{ background: c.value }}
                onClick={() => update({ color: c.value })}
              />
            ))}
          </span>
        </label>
        <label>
          <span>圖示</span>
          <select value={look.icon} onChange={e => update({ icon: e.target.value })}>
            {ICONS.map(icon => <option key={icon} value={icon}>{icon}</option>)}
          </select>
        </label>

        <h3>狀態</h3>
        <label>
          <span>剩餘時間（分）</span>
          <input type="range" min={0.5} max={1200} step={0.5} value={look.remainingMin} onChange={e => update({ remainingMin: Number(e.target.value) })} />
          <output>{formatTime(look.remainingMin * 60_000)}</output>
        </label>
        <label>
          <span>回鍋加倍</span>
          <input type="checkbox" checked={look.rested} onChange={e => update({ rested: e.target.checked })} />
        </label>
        <label>
          <span>顯示 tooltip</span>
          <input type="checkbox" checked={look.tooltip} onChange={e => update({ tooltip: e.target.checked })} />
        </label>

        <div className="demo-export">
          <button onClick={() => { void navigator.clipboard.writeText(exported); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? '已複製' : '匯出參數'}
          </button>
          <pre>{exported}</pre>
        </div>
      </div>

      <div className="demo-frames">
        <div className="demo-frame-wrap">
          <h2>桌機</h2>
          <div className="demo-frame" style={{ width: 640, height: 520 }}>
            <div className="demo-status" style={{ width: 260, height: 150 }}>角色狀態卡</div>
            <Bar look={look} iconSize={36} top={162} />
          </div>
        </div>
        <div className="demo-frame-wrap">
          <h2>手機</h2>
          <div className="demo-frame" style={{ width: 390, height: 520 }}>
            <div className="demo-status" style={{ width: 200, height: 144 }}>角色狀態卡</div>
            <Bar look={look} iconSize={28} top={156} />
          </div>
        </div>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
