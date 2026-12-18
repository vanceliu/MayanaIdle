import type { MailItem } from '../../models/mailbox';
import { LUCKY_POTION_ITEM_ID } from '../../models/luckyPotion';

/**
 * 帳號層級的獎勵信（`52-mailbox.md` § 52.2.5）：每個帳號只發一次，寄給該帳號進遊戲的角色。
 * `id` 是身分，用過的 `id` 不可再給另一筆獎勵。
 */
export interface AccountReward {
  /** 帳號寄送紀錄的 key，也當信件的 `sourceKey` */
  id: string;
  /** 只在這一季發（`CURRENT_SEASON`） */
  season: number;
  /** 帳號要有這一季的封存角色（`45-legacy-archive.md`） */
  legacySeason: number;
  title: string;
  items: MailItem[];
}

export const ACCOUNT_REWARDS: AccountReward[] = [
  {
    id: 'season1-return',
    season: 2,
    legacySeason: 1,
    title: 'Season 1 回流獎勵（每個帳號限領一次）',
    items: [{ type: 'item', itemId: LUCKY_POTION_ITEM_ID, amount: 10 }],
  },
];
