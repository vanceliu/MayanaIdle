/**
 * client 與 server 共用的 WebSocket 訊息（JSON）。版本協商見 `97-selfhosted-server.md` § 97.2。
 * 唯一出處；server 以相對路徑引用。
 */
import type { LegacyArchive, LegacyArchiveSummary } from '../models/legacyArchive';
import type { MonsterSize } from '../models/monster';
import type { MonsterAffixId, VenomDebuff } from '../models/monsterAffix';
import type { TrainingDummySpec } from '../models/trainingGround';

export type StoreKey = 'game' | 'mapControl' | 'mapMonster' | 'talent' | 'mailbox' | 'party' | 'trade' | 'guild' | 'auction';

/** 聊天頻道（`97-selfhosted-server.md` § 97.7.2） */
export type ChatChannel = 'world' | 'guild' | 'party' | 'town' | 'whisper';

export interface ChatMessageView {
  id: number;
  channel: ChatChannel;
  from: { characterId: number; name: string };
  /** 密語的收訊者。其他頻道沒有 */
  to?: { characterId: number; name: string };
  text: string;
  /** wall clock（顯示用） */
  at: number;
}

/**
 * 協定版本（`97-selfhosted-server.md` § 97.2）：本檔訊息格式改到不相容時 +1。
 *
 * 版本協商**兩個都要比**：協定版本擋格式不相容，發布版本擋同格式但行為不同的 client。
 */
export const PROTOCOL_VERSION = '3';

/** 版本協商擋在哪一關（`97-selfhosted-server.md` § 97.2） */
export type VersionMismatchKind = 'protocol' | 'release';

export type ClientMessage =
  | { t: 'hello'; version: string; release: string }
  | { t: 'register'; username: string; password: string; inviteCode?: string }
  | { t: 'login'; username: string; password: string }
  | { t: 'resume'; token: string }
  /** `current`：目前的密碼或救援碼（`97-selfhosted-server.md` § 97.5） */
  | { t: 'set_password'; id?: number; current: string; password: string }
  /** 以救援碼重設密碼並登入（§ 97.5） */
  | { t: 'recover'; code: string; password: string }
  /** `current`：已有救援碼時為目前的救援碼，沒有時為目前的密碼（§ 97.5） */
  | { t: 'regenerate_recovery_code'; id?: number; current: string }
  | { t: 'logout' }
  | { t: 'characters' }
  | { t: 'create_character'; name: string; className: string; bonusAttrs: Record<string, number>; appearance?: unknown }
  | { t: 'select_character'; id: number }
  | { t: 'delete_character'; id: number }
  | { t: 'leave_character' }
  | { t: 'action'; id?: number; store: ActionStore; name: string; args?: unknown[] }
  /** 本服排行榜 snapshot（`37-statistics.md` § 37.4）；`top` 預設 20、上限 100 */
  | { t: 'leaderboard'; id?: number; top?: number }
  /** 遺產系統（`45-legacy-archive.md` § 45.3）：只能讀、刪自己帳號的紀錄 */
  | { t: 'legacy_list'; id?: number }
  | { t: 'legacy_get'; id?: number; archiveId: number }
  | { t: 'legacy_delete'; id?: number; archiveId: number }
  | { t: 'legacy_star_board_get'; id?: number; season: number }
  | { t: 'arena_ranking'; id?: number; query: ArenaRankingQuery };

/**
 * 單條聊天訊息的字數上限（`97-selfhosted-server.md` § 97.7.2）。
 *
 * 放在協定檔：server 的判定與 client 輸入框的限制必須是同一個數字，
 * 各寫一份的結果是打得進去卻送不出來。
 * 以**碼位**計 —— 中日文一字一碼位，表情符號的代理對也算一個。
 */
export const CHAT_MAX_LENGTH = 50;

/** 世界形態（`97-selfhosted-server.md` § 97.1）。單機不提供聊天、隊伍、交易 */
export type WorldMode = 'solo' | 'open';

export type ServerMessage =
  | { t: 'hello_ok'; serverName: string; version: string; registration: string; mode: WorldMode; autoLogin?: { token: string; username: string; userId: number; isHost: boolean } }
  | { t: 'version_mismatch'; kind: VersionMismatchKind; required: string; received: string }
  /** `isHost`：單機世界的 host 帳號，不設密碼（§ 97.5）；管理介面密碼是 `server.properties` 的 `admin-password` */
  /** `recoveryCode`：註冊或救援碼重設時換發的新救援碼，只送這一次（§ 97.5） */
  | { t: 'auth_ok'; token: string; username: string; userId: number; hasPassword: boolean; hasRecoveryCode: boolean; isHost: boolean; recoveryCode?: string }
  | { t: 'recovery_code'; code: string }
  | { t: 'error'; code: string; message: string; id?: number }
  /**
   * 狀態同步（`97-selfhosted-server.md` § 97.2「狀態同步」）：一次推送一則。
   * `now` 只有 tick 推送帶，是 server 的遊戲時間（`core/clock.ts` 的 `gameNow()`），client 用它對時與插值。
   */
  | { t: 'frame'; now?: number; stores?: Partial<Record<StoreKey, StoreDelta>>; combat?: CombatDelta; visuals?: unknown[] }
  | { t: 'action_ok'; id: number; result: unknown }
  | { t: 'chat'; message: ChatMessageView }
  | { t: 'leaderboard'; id?: number; snapshot: LeaderboardSnapshotView }
  | { t: 'legacy_list'; id?: number; items: LegacyArchiveSummary[] }
  | { t: 'legacy_detail'; id?: number; archive: LegacyArchive | null }
  | { t: 'legacy_deleted'; id?: number; ok: boolean }
  | { t: 'legacy_star_board'; id?: number; board: string | null }
  | { t: 'arena_ranking'; id?: number; rows: ArenaRankingRow[] }
  /** server 公告（`97-selfhosted-server.md` § 97.8）：關服倒數這類全服訊息，不走聊天頻道 */
  | { t: 'notice'; text: string }
  /** 連線心跳量到的往返時間（`97-selfhosted-server.md` § 97.2），毫秒 */
  | { t: 'latency'; ms: number }
  | { t: 'kicked'; reason: string };

/** 與 `services/leaderboardService.ts` 的 columnar 格式相同 */
/** 競技場排行榜查詢（`55-arena.md` § 55.7）：段位 × 單人／組隊 × 職業（省略＝綜合） */
export interface ArenaRankingQuery {
  tier: number;
  party: boolean;
  className?: string;
}

export interface ArenaRankingRow {
  name: string;
  className: string;
  wave: number;
  timeMs: number;
}

export const ARENA_RANKING_LIMIT = 50;

export interface LeaderboardSnapshotView {
  top: number;
  count: number;
  fields: string[];
  rows: (string | number | null)[][];
}

/** 單一 store 的變動；同一欄位只會出現在其中一類 */
export interface StoreDelta {
  /** 整值取代 */
  set?: Record<string, unknown>;
  /** 物件欄位：只含變動的子鍵，client 併入現值 */
  merge?: Record<string, Record<string, unknown>>;
  /** 陣列欄位：只含尾端新增的元素，client 接上後保留最後 `length` 筆 */
  append?: Record<string, AppendDelta>;
}

export interface AppendDelta {
  items: unknown[];
  length: number;
}

/** `mapMonster.monsters` 的線上格式：只含顯示用欄位 */
export interface MonsterWire {
  id: string;
  position: { x: number; y: number };
  isBoss: boolean;
  isUnique?: boolean;
  attackRange?: number;
  dummy?: TrainingDummySpec;
}

/** 怪物戰鬥狀態的變動 */
export interface CombatDelta {
  /** 先清空 client 的怪物實例再套用（session 的第一則） */
  full?: true;
  /** 新出現或最大血量變動的怪物，完整資料 */
  add?: CombatInstanceView[];
  /** 目前血量有變動的怪物 */
  hp?: Record<string, number>;
  /** 護盾詞綴剩餘量有變動的怪物（`25-monster-system.md` § 25.12.3） */
  shield?: Record<string, number>;
  remove?: string[];
  /** 有此鍵才更新 */
  target?: string | null;
  /** 有此鍵才整份取代 */
  cast?: Record<string, number>;
}

export interface CombatInstanceView {
  id: string;
  /** 怪物模板 id，決定地圖上的怪物圖（`25-monster-system.md` § 25.2.2） */
  templateId: number;
  name: string;
  level: number;
  currentHp: number;
  maxHp: number;
  isBoss: boolean;
  /** 獨特魔物（`25-monster-system.md` § 25.13） */
  isUnique?: boolean;
  /** 體型，決定地圖上的球大小（`25-monster-system.md` § 25.2.1） */
  size: MonsterSize;
  element: string;
  attackType: string;
  isTrainingDummy?: boolean;
  /** 強化詞綴（`25-monster-system.md` § 25.12） */
  affixes?: MonsterAffixId[];
  venom?: VenomDebuff;
  shieldMax?: number;
  shieldRemaining?: number;
}

export type ActionStore = 'game' | 'mapControl' | 'mapMonster' | 'combatCommand' | 'talent' | 'mailbox' | 'party' | 'chat' | 'trade' | 'guild' | 'arena' | 'auction';

/** 每個 store 允許 client 呼叫的 action（其餘一律拒絕） */
export const ACTION_ALLOWLIST: Record<ActionStore, ReadonlySet<string>> = {
  game: new Set([
    'setSearchMode',
    'equipItem', 'unequipItem', 'usePotionByType', 'useSpeedPotion', 'useBuffPotion', 'useLuckyPotion',
    'assignQuickSlot', 'setBagSlotMap', 'setTalentBagOrder', 'useQuickSlot',
    'useTownScroll', 'useCureItem', 'navigateTo',
    'setEmergencyRetreat', 'setActiveTemplate', 'addScriptTemplate',
    'duplicateScriptTemplate', 'renameScriptTemplate', 'removeScriptTemplate',
    'discardBagItem', 'sellBagItems', 'buyBagItems', 'sellEquipmentInstances',
    'depositToWarehouse', 'withdrawFromWarehouse', 'depositWarehouseGold', 'withdrawWarehouseGold',
    'discardInventoryItem', 'requestDiscard', 'requestDiscardBatch', 'cancelDiscard', 'confirmDiscard', 'confirmDiscardBatch',
    'acceptAdventurerQuest', 'abandonAdventurerQuest', 'completeAdventurerQuest',
    'rerollQuestBoard', 'ensureQuestBoardForTown', 'acceptCraftQuest', 'abandonCraftQuest',
    'ensureBountyBoards', 'signBounty', 'abandonBounty', 'setBountyCompare',
    'buyShopEquipment', 'craftEquipment', 'craftUniqueEquipment', 'dismantleEquipment', 'exchangeArenaBox', 'openArenaBox', 'exchangeEventReward', 'openEventGift', 'applyAbilityCrystal', 'attachEquipment', 'applySigil', 'exchangeSigils', 'claimStarterGear', 'enhanceStarterGear', 'enhanceWithScroll',
    'restAtInn', 'learnBasicMagic', 'craftSpellbook', 'consumeTrainingItems',
    'applyStarChart',
    'setAfterCombatThreshold',
  ]),
  mapControl: new Set(['moveToTarget', 'setAutoMove']),
  // 試驗場木樁在 client 本機沙盒（`97-selfhosted-server.md` § 97.2）
  mapMonster: new Set(),
  combatCommand: new Set(['requestTarget']),
  talent: new Set(['installSlot', 'uninstallSlot', 'reorderSlot', 'toggleSlot', 'setEntry', 'setEntryParams', 'addActionSlot', 'removeActionSlot', 'fuseSlots']),
  mailbox: new Set(['claim', 'claimAll', 'remove', 'purgeClaimed']),
  // 組隊（`97-selfhosted-server.md` § 97.7.3）：判定在 server 的 PartyManager
  party: new Set(['invite', 'accept', 'decline', 'leave', 'kick', 'transferLeader', 'setDropMode', 'clearMessage']),
  chat: new Set(['send']),
  /** 競技場進場（`55-arena.md`）：隊伍層級的判定在 server `World` */
  arena: new Set(['enter']),
  // 交易（§ 97.7 表）：判定在 server 的 TradeManager
  trade: new Set(['offer', 'accept', 'decline', 'setOffer', 'lock', 'confirm', 'cancel']),
  // 公會（`11-guild.md`）：判定在 server 的 GuildManager；單機世界一律拒絕
  guild: new Set([
    'create', 'disband', 'invite', 'accept', 'decline', 'leave', 'kick', 'clearMessage',
    // 公會倉庫（`11-guild.md` § 11.8）：開關分頁才送快照
    'openWarehouse', 'closeWarehouse', 'depositWarehouse', 'withdrawWarehouse', 'depositWarehouseGold', 'withdrawWarehouseGold',
  ]),
  // 拍賣場（`57-auction.md`）：判定在 server 的 AuctionManager；單機世界一律拒絕
  auction: new Set(['open', 'close', 'search', 'list', 'cancel', 'buy', 'clearMessage']),
};
