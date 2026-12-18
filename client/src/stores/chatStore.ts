/**
 * 聊天（`97-selfhosted-server.md` § 97.7.2）。
 *
 * **一份共用的 log**：所有頻道的訊息照時間排在同一串，上面的分類鈕只決定「顯不顯示」。
 * 分頻道各存一份的話，玩家得自己在分頁之間對時間軸，同一段對話會被切開。
 *
 * 訊息依角色存在本機 localStorage，進角色時讀回；server 不保存。送出走 RPC（`net/mirror.ts`），單機形態沒有聊天。
 */
import { create } from 'zustand';
import type { ChatChannel, ChatMessageView } from '../net/protocol';

export const CHAT_CHANNELS: readonly ChatChannel[] = ['world', 'party', 'town', 'guild', 'whisper'];

export const CHAT_CHANNEL_LABELS: Record<ChatChannel, string> = {
  world: '世界',
  guild: '公會',
  party: '隊伍',
  town: '城鎮',
  whisper: '密語',
};

/** 共用 log 保留的訊息數（記憶體與本機紀錄共用） */
export const CHAT_BUFFER = 300;

/** 本機紀錄保留期限 */
export const CHAT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const CHAT_LOG_KEY_PREFIX = 'mayana_chat_log_';

export function chatLogKey(characterId: number): string {
  return `${CHAT_LOG_KEY_PREFIX}${characterId}`;
}

function isChatMessageView(value: unknown): value is ChatMessageView {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Partial<ChatMessageView>;
  return typeof m.id === 'number'
    && CHAT_CHANNELS.includes(m.channel as ChatChannel)
    && typeof m.text === 'string'
    && Number.isFinite(m.at)
    && typeof m.from?.name === 'string'
    && typeof m.from.characterId === 'number';
}

function retained(messages: ChatMessageView[], now: number): ChatMessageView[] {
  return messages.filter(m => now - m.at < CHAT_RETENTION_MS).slice(-CHAT_BUFFER);
}

function readStoredLog(key: string, now: number): ChatMessageView[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? retained(parsed.filter(isChatMessageView), now) : [];
  } catch {
    // 無痕模式或內容損毀：當作沒有紀錄
    return [];
  }
}

function writeStoredLog(characterId: number, messages: ChatMessageView[]): void {
  try {
    localStorage.setItem(chatLogKey(characterId), JSON.stringify(messages));
  } catch {
    // 存不進去就只留在本次 session
  }
}

/** 刪除角色時清掉該角色的本機紀錄 */
export function removeStoredChatLog(characterId: number): void {
  try {
    localStorage.removeItem(chatLogKey(characterId));
  } catch {
    // 取不到 localStorage 時本來就沒有紀錄
  }
}

/** 清掉所有訊息都已過期的本機紀錄（含在其他裝置刪掉的角色） */
function pruneExpiredLogs(now: number): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(CHAT_LOG_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      if (readStoredLog(key, now).length === 0) localStorage.removeItem(key);
    }
  } catch {
    // 取不到 localStorage 時沒有東西可清
  }
}

function allVisible(): Record<ChatChannel, boolean> {
  return { world: true, guild: true, party: true, town: true, whisper: true };
}

export interface ChatState {
  /** 紀錄所屬的角色；`null` 時不寫本機紀錄 */
  characterId: number | null;
  /** 共用 log，照收到的順序排 */
  messages: ChatMessageView[];
  /** 哪些頻道要顯示（上面那排分類鈕） */
  visible: Record<ChatChannel, boolean>;
  /** 送出時要講到哪個頻道（輸入格左邊那個選單） */
  input: ChatChannel;
  /** 密語對象：角色 ID 或角色名稱 */
  whisperTarget: string;
  /** 面板沒開時收到的訊息數 */
  unread: number;
  /** 其中別人密給自己的則數（徽章數字） */
  whisperUnread: number;
  panelOpen: boolean;

  /** 換角色：讀回該角色的本機紀錄；`null` 為離開角色，清空畫面上的 log */
  bindCharacter: (characterId: number | null) => void;
  /** `myId`：自己的角色 ID，用來分辨收到的密語與自己送出的回顯 */
  receive: (message: ChatMessageView, myId?: number) => void;
  toggleVisible: (channel: ChatChannel) => void;
  setInput: (channel: ChatChannel) => void;
  setWhisperTarget: (target: string) => void;
  setPanelOpen: (open: boolean) => void;
  send: (channel: ChatChannel, text: string, target?: string) => Promise<unknown>;
  reset: () => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  characterId: null,
  messages: [],
  visible: allVisible(),
  input: 'world',
  whisperTarget: '',
  unread: 0,
  whisperUnread: 0,
  panelOpen: false,

  bindCharacter: characterId => {
    if (characterId === get().characterId) return;
    if (characterId === null) {
      get().reset();
      return;
    }
    const now = Date.now();
    pruneExpiredLogs(now);
    set({ characterId, messages: readStoredLog(chatLogKey(characterId), now), unread: 0, whisperUnread: 0, whisperTarget: '' });
  },
  receive: (message, myId) => {
    const { characterId, messages, panelOpen, unread, whisperUnread } = get();
    const incomingWhisper = message.channel === 'whisper' && message.from.characterId !== myId;
    const next = [...messages, message].slice(-CHAT_BUFFER);
    if (characterId !== null) writeStoredLog(characterId, retained(next, Date.now()));
    set({
      messages: next,
      unread: panelOpen ? 0 : unread + 1,
      whisperUnread: panelOpen ? 0 : whisperUnread + (incomingWhisper ? 1 : 0),
    });
  },
  toggleVisible: channel => set(s => ({ visible: { ...s.visible, [channel]: !s.visible[channel] } })),
  setInput: channel => set({ input: channel }),
  setWhisperTarget: target => set({ whisperTarget: target }),
  setPanelOpen: open => set(open
    ? { panelOpen: true, unread: 0, whisperUnread: 0 }
    : { panelOpen: false }),
  send: async () => false,
  reset: () => set({ characterId: null, messages: [], unread: 0, whisperUnread: 0, whisperTarget: '' }),
}));

/** 依分類鈕過濾出要畫的訊息 */
export function visibleMessages(messages: ChatMessageView[], visible: Record<ChatChannel, boolean>): ChatMessageView[] {
  return messages.filter(m => visible[m.channel]);
}
