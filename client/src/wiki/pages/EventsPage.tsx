import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../components/WikiTable.css';
import { SEASONAL_EVENTS } from '../../db/seed/seasonalEvents';
import {
  formatEventEnd, formatGiftChance, getActiveEvent, getEventAreaCandidates, getEventDailyTargets,
  getEventExchanges, getEventGiftOdds, getEventTiers, type EventGiftEntry, type SeasonalEventDef,
} from '../../models/seasonalEvent';
import { GAME_UTC_OFFSET_MINUTES } from '../../models/gameClock';
import { getItemById } from '../../models/items';
import { EQUIPMENT_TIER_COLORS } from '../../models/equipmentTier';
import { getAreaDisplayName } from '../hooks/useWikiData';
import { GameIcon } from '../../components/GameIcon';

/** 季節活動（`58-seasonal-event.md`）。數值與名單一律取自活動設定與 `models/seasonalEvent.ts`；規則敘述為硬編碼文字 */

const SECTION_TITLE = { color: 'var(--accent-gold)', fontFamily: 'var(--font-display)', marginBottom: 12 } as const;
const CARD = { background: 'var(--bg-card)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 } as const;
const CARD_TEXT = { color: 'var(--text-primary)', fontSize: 'var(--fs-sm)', lineHeight: 2, margin: 0 } as const;
/** 名單類欄位：換行、靠左（同 `CreditsPage`） */
const WRAP_TEXT = { whiteSpace: 'normal', textAlign: 'left' } as const;

type EventStatus = '即將開始' | '進行中' | '已結束';

function eventStatus(e: SeasonalEventDef, now: number): EventStatus {
  return now < e.startAt ? '即將開始' : now < e.endAt ? '進行中' : '已結束';
}

/** 開始時刻（遊戲時間「YYYY/M/D HH:MM」） */
function formatEventStart(e: SeasonalEventDef): string {
  const d = new Date(e.startAt + GAME_UTC_OFFSET_MINUTES * 60_000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hh}:${mm}`;
}

/** 各階每次抽的地圖數，例「T4 2 張、T5 3～4 張、T6 1 張」 */
function mapCountText(e: SeasonalEventDef): string {
  return getEventTiers(e).map(t => {
    const [min, max] = e.mapsPerTier?.[t] ?? [1, 1];
    return `T${t} ${min === max ? min : `${min}～${max}`} 張`;
  }).join('、');
}

function ItemLink({ itemId }: { itemId: number }) {
  const def = getItemById(itemId);
  if (!def) return <>#{itemId}</>;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {def.icon && <GameIcon name={def.icon} size={16} color={def.iconColor} />}
      <Link className="wiki-link" to={`/wiki/items/${encodeURIComponent(def.name)}`}>{def.name}</Link>
    </span>
  );
}

function AreaLink({ areaId }: { areaId: string }) {
  return <Link className="wiki-link" to={`/wiki/maps/${areaId}`}>{getAreaDisplayName(areaId)}</Link>;
}

function MonsterLinks({ names }: { names: string[] }) {
  return (
    <>
      {names.map((m, i) => (
        <span key={m}>{i > 0 && '、'}<Link className="wiki-link" to={`/wiki/monsters/${encodeURIComponent(m)}`}>{m}</Link></span>
      ))}
    </>
  );
}

function GiftEntryCell({ entry }: { entry: EventGiftEntry }) {
  if ('gold' in entry) return <>金幣 {entry.gold[0].toLocaleString()}～{entry.gold[1].toLocaleString()}</>;
  return <><ItemLink itemId={entry.itemId} /> ×{entry.amount}</>;
}

function TierLabel({ tier, suffix = '' }: { tier: number; suffix?: string }) {
  return <span style={{ color: EQUIPMENT_TIER_COLORS[tier as keyof typeof EQUIPMENT_TIER_COLORS] }}>T{tier}{suffix}</span>;
}

function EventDetail({ event, now }: { event: SeasonalEventDef; now: number }) {
  const status = eventStatus(event, now);
  const active = status === '進行中';
  const tiers = getEventTiers(event);
  const targets = active ? getEventDailyTargets(event, now) : [];

  return (
    <>
      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>
          {event.name}
          <span style={{ fontSize: 'var(--fs-sm)', color: active ? 'var(--accent-success)' : 'var(--text-dim)', marginLeft: 8 }}>{status}</span>
        </h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>
            期間：{formatEventStart(event)} ～ {formatEventEnd(event)}（UTC+8）<br />
            活動期間，冒險者工會多一個「{event.name}」分頁。每 6 小時（0／6／12／18 點）換一次指定的地圖與怪物，擊殺指定怪有 {Math.round(event.dropRate * 100)}% 機率掉 1 個同階的活動道具；
            道具可以到工會兌換同階裝備{event.gifts ? '，也可以在背包使用開出禮物' : ''}。<br />
            掉落不受掉寶率、Pressure、幸運藥水影響；組隊時每位成員各自判定，不必是拿到掉落的那個人。<br />
            活動道具不可交易、拍賣、存倉、販售，<strong>活動結束後從背包移除</strong>。
          </p>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>目前掉落</h3>
        {active ? (
          <div className="wiki-table-wrap">
            <table className="wiki-table">
              <thead><tr><th>階級</th><th>地圖</th><th>指定怪</th><th>掉落</th></tr></thead>
              <tbody>
                {targets.map(t => (
                  <tr key={`${t.tier}-${t.areaId}`}>
                    <td><TierLabel tier={t.tier} /></td>
                    <td><AreaLink areaId={t.areaId} /></td>
                    <td style={WRAP_TEXT}><MonsterLinks names={t.monsters} /></td>
                    <td><ItemLink itemId={t.currencyItemId} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={CARD}><p style={CARD_TEXT}>{status === '已結束' ? '活動已結束，沒有掉落目標。' : '活動尚未開始。'}</p></div>
        )}
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>可能抽到的地圖</h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>每次從下列地圖抽出 {mapCountText(event)}（同階不重複），每張地圖再從怪物抽 2～3 隻（不含 Boss 與獨特魔物）。地圖依一般怪的裝備掉落階級分階。</p>
        </div>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead><tr><th>階級</th><th>地圖</th><th>可能的指定怪</th></tr></thead>
            <tbody>
              {tiers.flatMap(tier => {
                const candidates = getEventAreaCandidates(tier);
                return candidates.map((c, i) => (
                  <tr key={`${tier}-${c.areaId}`}>
                    {i === 0 && <td rowSpan={candidates.length}><TierLabel tier={tier} /></td>}
                    <td><AreaLink areaId={c.areaId} /></td>
                    <td style={WRAP_TEXT}>{c.monsters.join('、')}</td>
                  </tr>
                ));
              })}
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
                  <td><TierLabel tier={x.tier} suffix={x.kind === 'weapon' ? ' 武器' : ' 裝備'} /></td>
                  <td><ItemLink itemId={x.currencyItemId} /> ×{x.cost}</td>
                  <td style={WRAP_TEXT}>
                    {x.kind === 'weapon'
                      ? `T${x.tier} 武器隨機一把`
                      : `T${x.tier} 防具、副手（盾牌／魔導書／臂甲）、腰帶、項鍊、戒指隨機一件`}
                  </td>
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
              背包點活動道具兩下，消耗 1 個開出一項禮物：先依類別機率抽類別，再於類別內依機率抽一項。背包「機率」按鈕再點活動道具也能看這張表。<br />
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
                    <tr><th colSpan={3} style={{ textAlign: 'left' }}><ItemLink itemId={event.currencyItemIds[tier]!} /></th></tr>
                    <tr><th>類別</th><th>內容</th><th>機率</th></tr>
                  </thead>
                  <tbody>
                    {getEventGiftOdds(table).flatMap(c => c.entries.map((e, i) => (
                      <tr key={`${c.label}-${i}`}>
                        {i === 0 && (
                          <td rowSpan={c.entries.length}>
                            {c.label}<br /><span style={{ color: 'var(--text-dim)' }}>{formatGiftChance(c.chance)}</span>
                          </td>
                        )}
                        <td style={WRAP_TEXT}><GiftEntryCell entry={e.entry} /></td>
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

export function EventsPage() {
  const [now] = useState(() => Date.now());
  const shown = getActiveEvent(now)
    ?? [...SEASONAL_EVENTS].filter(e => e.startAt <= now).sort((a, b) => b.startAt - a.startAt)[0];

  return (
    <div>
      <h2 className="wiki-page-title">活動</h2>
      {shown ? <EventDetail event={shown} now={now} /> : <div style={CARD}><p style={CARD_TEXT}>目前沒有活動。</p></div>}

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
                  <td>{eventStatus(e, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
