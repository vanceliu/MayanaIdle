/**
 * Wiki 活動頁（`wiki-events.html`）。資料取自 `SEASONAL_EVENTS` 與 `models/seasonalEvent.ts`，日期可切換。
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SEASONAL_EVENTS } from '../src/db/seed/seasonalEvents';
import {
  formatEventEnd, formatGiftChance, getActiveEvent, getEventAreaCandidates, getEventDailyTargets,
  getEventExchanges, getEventGiftOdds, getEventTiers, type EventGiftEntry, type SeasonalEventDef,
} from '../src/models/seasonalEvent';
import { getItemById } from '../src/models/items';
import { EQUIPMENT_TIER_COLORS } from '../src/models/equipmentTier';
import { getAreaDisplayName } from '../src/wiki/hooks/useWikiData';
import { GameIcon } from '../src/components/GameIcon';

const SECTION_TITLE = { color: 'var(--accent-gold)', fontFamily: 'var(--font-display)', marginBottom: 12 } as const;
const CARD = { background: 'var(--bg-card)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 } as const;
const CARD_TEXT = { color: 'var(--text-primary)', fontSize: 'var(--fs-sm)', lineHeight: 2, margin: 0 } as const;
const WRAP_TEXT = { whiteSpace: 'normal', textAlign: 'left' } as const;
const LINK = { color: 'var(--accent-secondary, var(--accent-primary))' } as const;

const DATES = [
  { label: '12/25（活動中）', at: Date.parse('2026-12-25T12:00:00+08:00') },
  { label: '12/26（活動中，隔天重抽）', at: Date.parse('2026-12-26T12:00:00+08:00') },
  { label: '1/5（活動已結束）', at: Date.parse('2027-01-05T12:00:00+08:00') },
];

function formatEventStart(e: SeasonalEventDef): string {
  const d = new Date(e.startAt + 8 * 3_600_000);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
const period = (e: SeasonalEventDef) => `${formatEventStart(e)} ～ ${formatEventEnd(e)}（UTC+8）`;
const status = (e: SeasonalEventDef, now: number) => (now < e.startAt ? '即將開始' : now < e.endAt ? '進行中' : '已結束');

function ItemName({ itemId }: { itemId: number }) {
  const def = getItemById(itemId);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {def?.icon && <GameIcon name={def.icon} size={16} color={def.iconColor} />}
      <a style={LINK} href="#">{def?.name ?? `#${itemId}`}</a>
    </span>
  );
}

function entryCell(entry: EventGiftEntry) {
  if ('gold' in entry) return <>金幣 {entry.gold[0].toLocaleString()}～{entry.gold[1].toLocaleString()}</>;
  return <><ItemName itemId={entry.itemId} /> ×{entry.amount}</>;
}

function EventPage({ event, now }: { event: SeasonalEventDef; now: number }) {
  const active = status(event, now) === '進行中';
  const tiers = getEventTiers(event);
  const targets = active ? getEventDailyTargets(event, now) : [];
  return (
    <>
      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>{event.name}<span style={{ fontSize: 'var(--fs-sm)', color: active ? 'var(--accent-success)' : 'var(--text-dim)', marginLeft: 8 }}>{status(event, now)}</span></h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>
            期間：{period(event)}<br />
            活動期間，冒險者工會多一個「{event.name}」分頁。每天 00:00 換一次指定的地圖與怪物，擊殺指定怪有 {Math.round(event.dropRate * 100)}% 機率掉 1 個同階的活動道具；
            道具可以到工會兌換同階裝備，也可以在背包使用開出禮物。<br />
            掉落不受掉寶率、Pressure、幸運藥水影響；組隊時每位成員各自判定，不必是拿到掉落的那個人。<br />
            活動道具不可交易、拍賣、存倉、販售，<strong>活動結束後從背包移除</strong>。
          </p>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>今日掉落</h3>
        {active ? (
          <div className="wiki-table-wrap">
            <table className="wiki-table">
              <thead><tr><th>階級</th><th>地圖</th><th>指定怪</th><th>掉落</th></tr></thead>
              <tbody>
                {targets.map(t => (
                  <tr key={t.tier}>
                    <td style={{ color: EQUIPMENT_TIER_COLORS[t.tier] }}>T{t.tier}</td>
                    <td><a style={LINK} href="#">{getAreaDisplayName(t.areaId)}</a></td>
                    <td style={WRAP_TEXT}>{t.monsters.map((m, i) => <span key={m}>{i > 0 && '、'}<a style={LINK} href="#">{m}</a></span>)}</td>
                    <td><ItemName itemId={t.currencyItemId} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={CARD}><p style={CARD_TEXT}>活動已結束，沒有今日掉落。</p></div>
        )}
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>可能抽到的地圖</h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>每階每天從下列地圖抽一張，再從該地圖的怪物抽 2～3 隻（不含 Boss 與獨特魔物）。地圖依一般怪的裝備掉落階級分階。</p>
        </div>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead><tr><th>階級</th><th>地圖</th><th>可能的指定怪</th></tr></thead>
            <tbody>
              {tiers.flatMap(tier => getEventAreaCandidates(tier).map((c, i) => (
                <tr key={`${tier}-${c.areaId}`}>
                  {i === 0 && <td rowSpan={getEventAreaCandidates(tier).length} style={{ color: EQUIPMENT_TIER_COLORS[tier] }}>T{tier}</td>}
                  <td><a style={LINK} href="#">{getAreaDisplayName(c.areaId)}</a></td>
                  <td style={WRAP_TEXT}>{c.monsters.join('、')}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>兌換</h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>
            在城鎮的冒險者工會兌換，次數不限。裝備的產生方式同該階一般怪掉落：均勻抽一件；武器有 50% 改抽自己職業的主力武器；詞綴依一般怪掉落。<br />
            背包滿時不能兌換（扣光該階道具空出一格時可以）。
          </p>
        </div>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead><tr><th>兌換</th><th>價格</th><th>內容</th></tr></thead>
            <tbody>
              {getEventExchanges(event).map(x => (
                <tr key={x.id}>
                  <td style={{ color: EQUIPMENT_TIER_COLORS[x.tier] }}>T{x.tier} {x.kind === 'weapon' ? '武器' : '裝備'}</td>
                  <td><ItemName itemId={x.currencyItemId} /> ×{x.cost}</td>
                  <td style={WRAP_TEXT}>{x.kind === 'weapon' ? `T${x.tier} 武器隨機一把` : `T${x.tier} 防具、副手（盾牌／魔導書／臂甲）、腰帶、項鍊、戒指隨機一件`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {event.gifts && (
        <section style={{ marginBottom: 32 }}>
          <h3 style={SECTION_TITLE}>開禮物</h3>
          <div style={CARD}>
            <p style={CARD_TEXT}>
              背包點活動道具兩下，消耗 1 個開出一項禮物：先依類別機率抽類別，再於類別內平均抽一項。背包「機率」按鈕再點活動道具也能看這張表。<br />
              抽到的道具背包放不下時不能開（不扣道具）；金幣不受影響。
            </p>
          </div>
          {tiers.map(tier => {
            const table = event.gifts?.[tier];
            if (!table) return null;
            return (
              <div key={tier} className="wiki-table-wrap" style={{ marginBottom: 12 }}>
                <table className="wiki-table">
                  <thead>
                    <tr><th colSpan={3} style={{ textAlign: 'left' }}><ItemName itemId={event.currencyItemIds[tier]!} /></th></tr>
                    <tr><th>類別</th><th>內容</th><th>機率</th></tr>
                  </thead>
                  <tbody>
                    {getEventGiftOdds(table).flatMap(c => c.entries.map((e, i) => (
                      <tr key={`${c.label}-${i}`}>
                        {i === 0 && <td rowSpan={c.entries.length}>{c.label}<br /><span style={{ color: 'var(--text-dim)' }}>{formatGiftChance(c.chance)}</span></td>}
                        <td style={WRAP_TEXT}>{entryCell(e.entry)}</td>
                        <td className="cell-number">{formatGiftChance(e.chance)}</td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

function App() {
  const [now, setNow] = useState(DATES[0].at);
  const active = getActiveEvent(now);
  const latest = active ?? [...SEASONAL_EVENTS].filter(e => e.startAt <= now).sort((a, b) => b.startAt - a.startAt)[0];
  return (
    <>
      <div className="demo-bar">
        日期：
        {DATES.map(d => (
          <label key={d.at}><input type="radio" checked={now === d.at} onChange={() => setNow(d.at)} /> {d.label}</label>
        ))}
      </div>
      <div className="demo-page">
        <h2 className="wiki-page-title">活動</h2>
        {latest ? <EventPage event={latest} now={now} /> : <div style={CARD}><p style={CARD_TEXT}>目前沒有活動。</p></div>}

        <section style={{ marginBottom: 32 }}>
          <h3 style={SECTION_TITLE}>活動時程</h3>
          <div className="wiki-table-wrap">
            <table className="wiki-table">
              <thead><tr><th>活動</th><th>期間（UTC+8）</th><th>狀態</th></tr></thead>
              <tbody>
                {[...SEASONAL_EVENTS].sort((a, b) => b.startAt - a.startAt).map(e => (
                  <tr key={e.id}>
                    <td>{e.name}</td>
                    <td>{formatEventStart(e)} ～ {formatEventEnd(e)}</td>
                    <td>{status(e, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
