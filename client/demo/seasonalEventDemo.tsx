/**
 * 季節活動（`seasonal-event.html`）：冒險者工會「活動」分頁、追蹤視窗 [活動] 列、背包襪子的版面樣本。
 * 區域階級＝該區域一般怪裝備掉落條目的最高 tier；怪物為該區域非 Boss、非獨特魔物；
 * 兌換候選＝同 tier、非新手裝，武器／裝備以 `isWeaponEquipment` 分界（副手算裝備）。
 * 追蹤列預設顯示；取消追蹤寫 localStorage `mayana_event_tracker_hidden_<活動 id>_<角色 id>`，沒有這個 key 就顯示。
 */
import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DROP_TABLE_SEEDS, EQUIPMENT_SEEDS, MONSTER_SEEDS } from '../src/db/seed';
import { AREA_POOLS } from '../src/models/adventurerQuest';
import { isWeaponEquipment, SLOT_NAMES } from '../src/models/equipment';
import { EQUIPMENT_TIER_COLORS } from '../src/models/equipmentTier';
import { GameIcon } from '../src/components/GameIcon';

type EventTier = 4 | 5 | 6;
const EVENT_TIERS: EventTier[] = [4, 5, 6];
const EVENT_ID = 'christmas-2026';
const EVENT_NAME = '聖誕節活動';
const DEMO_CHARACTER_ID = 1;
const EVENT_END_LABEL = '12/31 12:59';
const SOCK_DROP_RATE = 0.1;
const SOCK_ICON = 'items/leather-boot';
const COST = { armor: 10, weapon: 30 } as const;

const sockName = (tier: EventTier) => `T${tier} 聖誕襪`;

const trackerHiddenKey = (eventId: string, characterId: number) => `mayana_event_tracker_hidden_${eventId}_${characterId}`;
function loadTrackerHidden(): boolean {
  try { return localStorage.getItem(trackerHiddenKey(EVENT_ID, DEMO_CHARACTER_ID)) === '1'; } catch { return false; }
}
function saveTrackerHidden(hidden: boolean) {
  try {
    const key = trackerHiddenKey(EVENT_ID, DEMO_CHARACTER_ID);
    if (hidden) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch { /* 無法寫入時只影響本次顯示 */ }
}

const AREA_NAMES = new Map(Object.values(AREA_POOLS).flat().map(a => [a.areaId, a.areaName]));
const areaName = (id: string) => AREA_NAMES.get(id) ?? id;

function areaTier(area: string): number {
  return Math.max(0, ...DROP_TABLE_SEEDS
    .filter(d => d.area === area && d.itemType === 'equipment' && d.tier != null)
    .map(d => d.tier!));
}

const AREA_CANDIDATES: Record<EventTier, { area: string; monsters: string[] }[]> = Object.fromEntries(
  EVENT_TIERS.map(tier => {
    const areas = [...new Set(DROP_TABLE_SEEDS.map(d => d.area))].filter(a => areaTier(a) === tier);
    const entries = areas
      .map(area => ({
        area,
        monsters: MONSTER_SEEDS.filter(m => m.area === area && !m.isBoss && !m.isUnique).map(m => m.name),
      }))
      .filter(e => e.monsters.length >= 2);
    return [tier, entries];
  }),
) as Record<EventTier, { area: string; monsters: string[] }[]>;

const EXCHANGE_POOL: Record<EventTier, { weapon: typeof EQUIPMENT_SEEDS; armor: typeof EQUIPMENT_SEEDS }> = Object.fromEntries(
  EVENT_TIERS.map(tier => {
    const all = EQUIPMENT_SEEDS.filter(t => t.tier === tier && t.acquireType !== 'starter');
    return [tier, {
      weapon: all.filter(t => isWeaponEquipment(t.slot, t.type)),
      armor: all.filter(t => !isWeaponEquipment(t.slot, t.type)),
    }];
  }),
) as Record<EventTier, { weapon: typeof EQUIPMENT_SEEDS; armor: typeof EQUIPMENT_SEEDS }>;

interface DailyTarget { tier: EventTier; area: string; monsters: string[] }

const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];
function sample<T>(xs: T[], n: number): T[] {
  const copy = [...xs];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

function drawTargets(): DailyTarget[] {
  return EVENT_TIERS.map(tier => {
    const { area, monsters } = pick(AREA_CANDIDATES[tier]);
    const count = Math.min(monsters.length, 2 + Math.floor(Math.random() * 2));
    return { tier, area, monsters: sample(monsters, count) };
  });
}

function Sock({ tier, size = 20 }: { tier: EventTier; size?: number }) {
  return <GameIcon name={SOCK_ICON} size={size} color={EQUIPMENT_TIER_COLORS[tier]} />;
}

function Targets({ targets }: { targets: DailyTarget[] }) {
  return (
    <div className="demo-card" style={{ padding: 0 }}>
      {targets.map(t => (
        <div key={t.tier} className="event-target">
          <Sock tier={t.tier} size={24} />
          <div>
            <div className="event-target-area">
              <strong className="quest-highlight">{areaName(t.area)}</strong>　掉 <span style={{ color: EQUIPMENT_TIER_COLORS[t.tier] }}>{sockName(t.tier)}</span>
            </div>
            <div className="event-target-monsters">
              {t.monsters.map((m, i) => <span key={m}>{i > 0 && '、'}<strong className="quest-highlight">{m}</strong></span>)}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ExchangeCard({ tier, kind, have, onExchange }: {
  tier: EventTier; kind: 'armor' | 'weapon'; have: number; onExchange: () => void;
}) {
  const cost = COST[kind];
  const enough = have >= cost;
  const label = kind === 'weapon' ? '武器' : '裝備';
  const desc = kind === 'weapon'
    ? `隨機一把 T${tier} 武器，比照 T${tier} 一般怪掉落`
    : `隨機一件 T${tier} 防具／副手／飾品，比照 T${tier} 一般怪掉落`;
  return (
    <div className="shop-item">
      <div className="shop-item-info">
        <span className="shop-item-name">
          <span style={{ color: EQUIPMENT_TIER_COLORS[tier] }}>T{tier} {label}</span>
        </span>
        <span className="shop-item-desc">{desc}</span>
        <span className="event-sock">
          <Sock tier={tier} size={16} />
          <span className={`event-exchange-cost ${enough ? '' : 'lacking'}`}>{have}/{cost}</span>
        </span>
      </div>
      <div className="shop-item-actions">
        <button disabled={!enough} onClick={onExchange}>兌換</button>
      </div>
    </div>
  );
}

function useCheckbox(id: string): boolean {
  const el = document.getElementById(id) as HTMLInputElement;
  const [v, setV] = useState(el.checked);
  useEffect(() => {
    const on = () => setV(el.checked);
    el.addEventListener('change', on);
    return () => el.removeEventListener('change', on);
  }, [el]);
  return v;
}

function useButton(id: string, fn: () => void) {
  useEffect(() => {
    const el = document.getElementById(id)!;
    el.addEventListener('click', fn);
    return () => el.removeEventListener('click', fn);
  }, [id, fn]);
}

function App() {
  const ended = useCheckbox('ended');
  const [tab, setTab] = useState<'adventurer' | 'bounty' | 'event'>('event');
  const [targets, setTargets] = useState<DailyTarget[]>(drawTargets);
  const [socks, setSocks] = useState<Record<EventTier, number>>({ 4: 12, 5: 27, 6: 3 });
  const [result, setResult] = useState<string>('');
  const [log, setLog] = useState<string[]>([]);
  const [trackerHidden, setTrackerHiddenState] = useState(loadTrackerHidden);
  const setTrackerHidden = (hidden: boolean) => {
    saveTrackerHidden(hidden);
    setTrackerHiddenState(hidden);
    setLog(l => [hidden ? '取消追蹤：追蹤視窗不再顯示活動列' : '追蹤：追蹤視窗顯示活動列', ...l]);
  };

  const killBatch = useMemo(() => () => {
    const gained: Record<EventTier, number> = { 4: 0, 5: 0, 6: 0 };
    for (let i = 0; i < 50; i++) {
      const t = pick(targets);
      if (Math.random() < SOCK_DROP_RATE) gained[t.tier]++;
    }
    setSocks(s => ({ 4: s[4] + gained[4], 5: s[5] + gained[5], 6: s[6] + gained[6] }));
    setLog(l => [`擊殺 50 隻：T4 +${gained[4]}、T5 +${gained[5]}、T6 +${gained[6]}`, ...l]);
  }, [targets]);
  const reroll = useMemo(() => () => {
    setTargets(drawTargets());
    setLog(l => ['00:00 重抽今日地圖與怪物', ...l]);
  }, []);
  useButton('kill', killBatch);
  useButton('reroll', reroll);

  useEffect(() => {
    if (!ended) return;
    setSocks({ 4: 0, 5: 0, 6: 0 });
    if (tab === 'event') setTab('adventurer');
    setLog(l => ['活動結束：背包內的聖誕襪全部移除', ...l]);
  }, [ended]);

  const exchange = (tier: EventTier, kind: 'armor' | 'weapon') => {
    const template = pick(EXCHANGE_POOL[tier][kind]);
    setSocks(s => ({ ...s, [tier]: s[tier] - COST[kind] }));
    const where = isWeaponEquipment(template.slot, template.type) ? '' : `（${SLOT_NAMES[template.slot]}）`;
    setResult(`獲得 ${template.name}${where}`);
    setLog(l => [`兌換 T${tier} ${kind === 'weapon' ? '武器' : '裝備'}：${template.name}`, ...l]);
  };

  const bagSocks = EVENT_TIERS.filter(t => socks[t] > 0);

  return (
    <div className="demo-grid">
      <section className="demo-card demo-guild">
        <h2>冒險者工會 — 活動</h2>
        <div className="guild-panel">
          <p className="shop-greeting">「有什麼任務想接嗎？」</p>
          <div className="storage-tabs">
            <button className={tab === 'adventurer' ? 'active' : ''} onClick={() => setTab('adventurer')}>冒險任務</button>
            <button className={tab === 'bounty' ? 'active' : ''} onClick={() => setTab('bounty')}>懸賞</button>
            {!ended && <button className={tab === 'event' ? 'active' : ''} onClick={() => setTab('event')}>{EVENT_NAME}</button>}
          </div>
          {tab !== 'event' && <p className="empty-text">（demo 只做活動分頁{ended ? '；活動已結束，分頁不顯示' : ''}）</p>}
          {tab === 'event' && !ended && (
            <div className="panel-scroll">
              <div className="event-banner">
                <span className="event-banner-name">🎄 {EVENT_NAME}</span>
                <span className="event-banner-time">至 {EVENT_END_LABEL}（UTC+8）</span>
                <button className={trackerHidden ? '' : 'btn-danger'} onClick={() => setTrackerHidden(!trackerHidden)}>
                  {trackerHidden ? '追蹤' : '取消追蹤'}
                </button>
              </div>

              <div className="event-section-title">
                <h4>今日掉落</h4>
                <span className="event-hint">每天 00:00 更新</span>
              </div>
              <p className="event-hint">擊殺下列怪物有 {SOCK_DROP_RATE * 100}% 機率掉 1 隻同階襪子；不受掉寶率與藥水影響，組隊時每人各自判定。</p>
              <Targets targets={targets} />

              <div className="event-section-title">
                <h4>兌換</h4>
                <div className="event-socks">
                  {EVENT_TIERS.map(t => (
                    <span key={t} className="event-sock"><Sock tier={t} size={16} /><span className="event-sock-count">{socks[t]}</span></span>
                  ))}
                </div>
              </div>
              {result && <div className="event-result">{result}</div>}
              <div className="shop-items">
                {EVENT_TIERS.flatMap(t => [
                  <ExchangeCard key={`${t}-armor`} tier={t} kind="armor" have={socks[t]} onExchange={() => exchange(t, 'armor')} />,
                  <ExchangeCard key={`${t}-weapon`} tier={t} kind="weapon" have={socks[t]} onExchange={() => exchange(t, 'weapon')} />,
                ])}
              </div>
              <p className="event-hint">聖誕襪不可交易、拍賣或存倉，活動結束後從背包移除。</p>
            </div>
          )}
        </div>
      </section>

      <div className="demo-side">
        <section className="demo-card">
          <h2>任務追蹤 — 活動</h2>
          <div className="quest-tracker-content">
            {(ended || trackerHidden) && <p className="empty-text">目前無進行中的任務</p>}
            {!ended && !trackerHidden && (
              <div className="quest-tracker-item">
                <div className="tracker-title">
                  <span className="tracker-source">[活動]</span>
                  {EVENT_NAME}
                </div>
                {targets.map(t => (
                  <div key={t.tier} className="event-tracker-target">
                    <span style={{ color: EQUIPMENT_TIER_COLORS[t.tier] }}>T{t.tier}</span> {areaName(t.area)}：{t.monsters.join('、')}
                  </div>
                ))}
                <div className="event-tracker-socks">
                  {EVENT_TIERS.map(t => (
                    <span key={t} className="event-sock"><Sock tier={t} size={14} />{socks[t]}</span>
                  ))}
                </div>
                <div className="tracker-actions">
                  <button className="btn-danger tracker-cancel" onClick={() => setTrackerHidden(true)}>取消追蹤</button>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="demo-card">
          <h2>背包</h2>
          <div className="event-bag">
            {bagSocks.map(t => (
              <div key={t} className="bag-cell" title={`${sockName(t)} ×${socks[t]}`}>
                <Sock tier={t} size={24} />
                <span className="bag-cell-name">T{t}襪</span>
                {socks[t] > 1 && <span className="bag-cell-count">×{socks[t]}</span>}
              </div>
            ))}
            {Array.from({ length: 5 - bagSocks.length }, (_, i) => <div key={`e${i}`} className="bag-cell empty" />)}
          </div>
          <p className="event-bag-rules">每階一格、可疊加、重量 0。<br />不可交易／拍賣／存倉；活動結束後移除。</p>
        </section>

        <section className="demo-card">
          <h2>紀錄</h2>
          <div className="demo-log">{log.length === 0 ? '—' : log.map((l, i) => <div key={i}>{l}</div>)}</div>
        </section>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
