import { findEventGiftTable, formatGiftChance, getEventGiftOdds, type EventGiftEntry } from '../models/seasonalEvent';
import { getItemById } from '../models/items';
import { EventCurrencyIcon } from './town/SeasonalEventTab';

function entryText(entry: EventGiftEntry): string {
  if ('gold' in entry) return `金幣 ${entry.gold[0].toLocaleString()}～${entry.gold[1].toLocaleString()}`;
  return `${getItemById(entry.itemId)?.name ?? `#${entry.itemId}`} ×${entry.amount}`;
}

/**
 * 禮物機率視窗（`58-seasonal-event.md` § 58.8）：背包「機率」按鈕指定活動貨幣後開啟，
 * 列出各類別與各項的機率。
 */
export function EventGiftRateWindow({ itemId, onClose }: { itemId: number; onClose: () => void }) {
  const found = findEventGiftTable(Date.now(), itemId);
  const odds = found ? getEventGiftOdds(found.table) : [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content enh-rate-modal event-gift-rate-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">禮物機率</span>
          <button className="modal-close" onClick={onClose} aria-label="關閉">×</button>
        </div>

        <div className="enh-rate-body">
          <p className="enh-rate-target">
            <EventCurrencyIcon itemId={itemId} /> {getItemById(itemId)?.name}
            <span className="enh-rate-stability">每次開出一項</span>
          </p>
          {odds.length === 0 ? (
            <p className="enh-rate-none">活動已結束</p>
          ) : (
            <table className="enh-rate-table">
              {odds.map(c => (
                <tbody key={c.label} className="event-gift-rate-group">
                  <tr>
                    <th className="event-gift-rate-category">{c.label}</th>
                    <td className="event-gift-rate-category">{formatGiftChance(c.chance)}</td>
                  </tr>
                  {c.entries.length > 1 && c.entries.map((e, i) => (
                    <tr key={i}>
                      <th>{entryText(e.entry)}</th>
                      <td>{formatGiftChance(e.chance)}</td>
                    </tr>
                  ))}
                  {c.entries.length === 1 && (
                    <tr>
                      <th>{entryText(c.entries[0].entry)}</th>
                      <td />
                    </tr>
                  )}
                </tbody>
              ))}
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
