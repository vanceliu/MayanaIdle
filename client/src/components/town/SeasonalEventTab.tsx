import { useState } from 'react';
import { useGameStore } from '../../stores/gameStore';
import { useEventTrackerStore } from '../../stores/eventTrackerStore';
import { useEventTrackerVisible } from '../../hooks/useSeasonalEvent';
import { getBagItemAmount } from '../../models/bagItem';
import { getItemById } from '../../models/items';
import { EVENT_REROLL_HOURS, formatEventEnd, getEventExchanges, type EventDailyTarget, type EventExchange, type SeasonalEventDef } from '../../models/seasonalEvent';
import { EQUIPMENT_TIER_COLORS } from '../../models/equipmentTier';
import { formatGameTime, nextGameHourAt } from '../../models/gameClock';
import { getAreaDisplayName } from '../../wiki/hooks/useWikiData';
import { GameIcon } from '../GameIcon';

/** 活動貨幣圖示：顏色同該階裝備 */
export function EventCurrencyIcon({ itemId, size = 16 }: { itemId: number; size?: number }) {
  const def = getItemById(itemId);
  return <GameIcon name={def?.icon ?? 'items/gem-pendant'} size={size} color={def?.iconColor} />;
}

function TargetRow({ target }: { target: EventDailyTarget }) {
  const color = EQUIPMENT_TIER_COLORS[target.tier];
  return (
    <div className="event-target">
      <EventCurrencyIcon itemId={target.currencyItemId} size={24} />
      <div>
        <div className="event-target-area">
          <strong className="quest-highlight">{getAreaDisplayName(target.areaId)}</strong>
          　掉 <span style={{ color }}>{getItemById(target.currencyItemId)?.name}</span>
        </div>
        <div className="event-target-monsters">
          {target.monsters.map((m, i) => <span key={m}>{i > 0 && '、'}<strong className="quest-highlight">{m}</strong></span>)}
        </div>
      </div>
    </div>
  );
}

function ExchangeRow({ exchange, have, busy, onExchange }: {
  exchange: EventExchange; have: number; busy: boolean; onExchange: (e: EventExchange) => void;
}) {
  const enough = have >= exchange.cost;
  const tier = exchange.tier;
  const label = exchange.kind === 'weapon' ? '武器' : '裝備';
  const desc = exchange.kind === 'weapon'
    ? `隨機一把 T${tier} 武器，比照 T${tier} 一般怪掉落`
    : `隨機一件 T${tier} 防具／副手／飾品，比照 T${tier} 一般怪掉落`;
  return (
    <div className="shop-item">
      <div className="shop-item-info">
        <span className="shop-item-name"><span style={{ color: EQUIPMENT_TIER_COLORS[tier] }}>T{tier} {label}</span></span>
        <span className="shop-item-desc">{desc}</span>
        <span className="event-sock">
          <EventCurrencyIcon itemId={exchange.currencyItemId} />
          <span className={`event-exchange-cost ${enough ? '' : 'lacking'}`}>{have}/{exchange.cost}</span>
        </span>
      </div>
      <div className="shop-item-actions">
        <button disabled={!enough || busy} onClick={() => onExchange(exchange)}>兌換</button>
      </div>
    </div>
  );
}

/** 冒險者工會「活動」分頁（`58-seasonal-event.md` § 58.7） */
export function SeasonalEventTab({ event, targets }: { event: SeasonalEventDef; targets: EventDailyTarget[] }) {
  const bagItems = useGameStore(s => s.bagItems);
  const characterId = useGameStore(s => s.character?.id);
  const exchangeEventReward = useGameStore(s => s.exchangeEventReward);
  const setTrackerHidden = useEventTrackerStore(s => s.setHidden);
  const trackerVisible = useEventTrackerVisible(event);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const exchanges = getEventExchanges(event);
  const currencyIds = [...new Set(exchanges.map(e => e.currencyItemId))];

  async function exchange(e: EventExchange) {
    setBusy(true);
    try {
      setMessage((await exchangeEventReward(e.id)).message);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '兌換失敗');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-scroll">
      <div className="event-banner">
        <span className="event-banner-name">{event.name}</span>
        <span className="event-banner-time">至 {formatEventEnd(event)}（UTC+8）</span>
        {characterId != null && (
          <button className={trackerVisible ? 'btn-danger' : ''} onClick={() => setTrackerHidden(event.id, characterId, trackerVisible)}>
            {trackerVisible ? '取消追蹤' : '追蹤'}
          </button>
        )}
      </div>

      <div className="event-section-title">
        <h4>目前掉落</h4>
        <span className="event-hint">每 6 小時更新・下次 {formatGameTime(nextGameHourAt(Date.now(), EVENT_REROLL_HOURS))}</span>
      </div>
      <p className="event-hint">
        擊殺下列怪物有 {Math.round(event.dropRate * 100)}% 機率掉 1 個同階道具；不受掉寶率與藥水影響，組隊時每人各自判定。
      </p>
      <div className="event-targets">
        {targets.map(t => <TargetRow key={`${t.tier}-${t.areaId}`} target={t} />)}
      </div>

      <div className="event-section-title">
        <h4>兌換</h4>
        <div className="event-socks">
          {currencyIds.map(id => (
            <span key={id} className="event-sock">
              <EventCurrencyIcon itemId={id} />
              <span className="event-sock-count">{getBagItemAmount(bagItems, id)}</span>
            </span>
          ))}
        </div>
      </div>
      {message && <p className="arena-message">{message}</p>}
      <div className="shop-items">
        {exchanges.map(e => (
          <ExchangeRow key={e.id} exchange={e} have={getBagItemAmount(bagItems, e.currencyItemId)} busy={busy} onExchange={exchange} />
        ))}
      </div>
      <p className="event-hint">活動道具不可交易、拍賣或存倉，活動結束後從背包移除。</p>
    </div>
  );
}
