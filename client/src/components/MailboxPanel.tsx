import { useMailboxStore } from '../stores/mailboxStore';
import { usePanelWindowStore, panelButtonA11y } from '../stores/panelWindowStore';
import { useIsMobile } from '../hooks/useViewport';
import { PanelDockFace } from './PanelDockFace';
import type { Mail, MailItem } from '../models/mailbox';
import { getItemById } from '../models/items';

/** 系統信箱（`52-mailbox.md`）：天賦格、補償、拍賣場交付（§ 52.0） */

/** 徽章只算未領取封數（§ 52.5）。不可掛在「安裝天賦格」上 */
export function MailboxButton() {
  const unread = useMailboxStore(s => s.unread);
  const isOpen = usePanelWindowStore(s => s.open.mail);
  const toggle = usePanelWindowStore(s => s.toggle);
  const isMobile = useIsMobile();

  return (
    <button
      className={`panel-dock-btn mailbox-btn ${isOpen ? 'active' : ''}`}
      aria-pressed={isOpen}
      onClick={() => toggle('mail', isMobile)}
      {...panelButtonA11y('mail')}
    >
      <PanelDockFace panelKey="mail" />
      {unread > 0 && <span className="quest-count-badge">{unread}</span>}
    </button>
  );
}

function describeItem(item: MailItem): string {
  switch (item.type) {
    case 'talent_slot':
      return `天賦格 T${item.slotTier ?? 1}`;
    case 'gold':
      return `${(item.amount ?? 0).toLocaleString()} 金幣`;
    case 'item':
      return `${getItemById(item.itemId ?? 0)?.name ?? '道具'} ×${item.amount ?? 0}`;
    case 'equipment':
      return '裝備 ×1';
    default:
      return '未知項目';
  }
}

function MailRow({ mail }: { mail: Mail }) {
  const claim = useMailboxStore(s => s.claim);
  const remove = useMailboxStore(s => s.remove);
  const claimed = mail.claimedAt !== null;

  return (
    <li className={`mail-row${claimed ? ' is-claimed' : ''}`}>
      <div className="mail-row-main">
        <span className="mail-title">{mail.title}</span>
        <span className="mail-items">{mail.items.map(describeItem).join('、')}</span>
      </div>
      {/* 已領取的才有刪除鈕（§ 52.4） */}
      {claimed
        ? (
          <button
            className="mail-delete-btn"
            aria-label="刪除"
            title="刪除這封信"
            onClick={() => void remove(mail.id!)}
          >
            ✕
          </button>
        )
        : <button className="mail-claim-btn" onClick={() => void claim(mail.id!)}>領取</button>}
    </li>
  );
}

export function MailboxContent() {
  const mails = useMailboxStore(s => s.mails);
  const unread = useMailboxStore(s => s.unread);
  const claimAll = useMailboxStore(s => s.claimAll);
  const purgeClaimed = useMailboxStore(s => s.purgeClaimed);
  const message = useMailboxStore(s => s.message);
  const claimedCount = mails.length - unread;

  if (mails.length === 0) {
    return <div className="mail-empty">目前沒有信件</div>;
  }

  return (
    <div className="mailbox-content">
      {(unread > 0 || claimedCount > 0) && (
        <div className="mail-actions">
          {unread > 0 && (
            <button className="mail-claim-all-btn" onClick={() => void claimAll()}>
              全部領取（{unread}）
            </button>
          )}
          {claimedCount > 0 && (
            <button className="mail-purge-btn" onClick={() => void purgeClaimed()}>
              清除已領取（{claimedCount}）
            </button>
          )}
        </div>
      )}
      {message && <div className="mail-message" role="status">{message}</div>}
      {/* 未領取在上、已領取在下，排序在 `systems/mailbox.ts` 的 listMail */}
      <ul className="mail-list">
        {mails.map(mail => <MailRow key={mail.id} mail={mail} />)}
      </ul>
    </div>
  );
}
