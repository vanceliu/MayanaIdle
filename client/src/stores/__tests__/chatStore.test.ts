// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useChatStore, visibleMessages, CHAT_BUFFER, CHAT_RETENTION_MS, chatLogKey, removeStoredChatLog } from '../chatStore';
import type { ChatChannel, ChatMessageView } from '../../net/protocol';

/**
 * 聊天狀態（`97-selfhosted-server.md` § 97.7.2）。
 *
 * **一份共用的 log**：所有頻道照時間排在同一串，上面的分類鈕只決定顯不顯示。
 * 分頻道各存一份的話，同一段對話會被切在不同分頁裡。
 */
function msg(id: number, channel: ChatChannel = 'world'): ChatMessageView {
  return { id, channel, from: { characterId: 1, name: 'A' }, text: `m${id}`, at: id };
}

describe('chatStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useChatStore.getState().reset();
    useChatStore.getState().setPanelOpen(false);
    useChatStore.setState({ visible: { world: true, guild: true, party: true, town: true, whisper: true }, input: 'world' });
  });

  it('所有頻道進同一串，順序照收到的時間', () => {
    useChatStore.getState().receive(msg(1, 'world'));
    useChatStore.getState().receive(msg(2, 'party'));
    useChatStore.getState().receive(msg(3, 'whisper'));
    expect(useChatStore.getState().messages.map(m => [m.id, m.channel])).toEqual([
      [1, 'world'], [2, 'party'], [3, 'whisper'],
    ]);
  });

  it('分類鈕只過濾顯示，訊息照收', () => {
    const chat = useChatStore.getState();
    chat.receive(msg(1, 'world'));
    chat.receive(msg(2, 'party'));
    chat.toggleVisible('world');

    const { messages, visible } = useChatStore.getState();
    expect(visible.world).toBe(false);
    expect(messages).toHaveLength(2);
    expect(visibleMessages(messages, visible).map(m => m.id)).toEqual([2]);

    useChatStore.getState().toggleVisible('world');
    expect(visibleMessages(useChatStore.getState().messages, useChatStore.getState().visible)).toHaveLength(2);
  });

  it('發言頻道與顯示過濾是兩件事', () => {
    useChatStore.getState().toggleVisible('whisper');
    useChatStore.getState().setInput('whisper');
    expect(useChatStore.getState().input).toBe('whisper');
    expect(useChatStore.getState().visible.whisper).toBe(false);
  });

  it('密語對象記在 store，供輸入格與點名稱共用', () => {
    useChatStore.getState().setWhisperTarget('42');
    expect(useChatStore.getState().whisperTarget).toBe('42');
    useChatStore.getState().reset();
    expect(useChatStore.getState().whisperTarget).toBe('');
  });

  it('面板沒開時累加未讀，開啟即歸零', () => {
    useChatStore.getState().receive(msg(1));
    useChatStore.getState().receive(msg(2, 'party'));
    expect(useChatStore.getState().unread).toBe(2);
    useChatStore.getState().setPanelOpen(true);
    expect(useChatStore.getState().unread).toBe(0);
    useChatStore.getState().receive(msg(3));
    expect(useChatStore.getState().unread).toBe(0);
  });

  it('未讀密語只算別人密給自己的，自己送出的回顯不算', () => {
    const me = 1;
    const incoming: ChatMessageView = { id: 1, channel: 'whisper', from: { characterId: 2, name: 'B' }, to: { characterId: me, name: 'A' }, text: 'hi', at: 1 };
    const outgoing: ChatMessageView = { id: 2, channel: 'whisper', from: { characterId: me, name: 'A' }, to: { characterId: 2, name: 'B' }, text: 'yo', at: 2 };
    useChatStore.getState().receive(incoming, me);
    useChatStore.getState().receive(outgoing, me);
    useChatStore.getState().receive(msg(3, 'world'), me);

    expect(useChatStore.getState().unread).toBe(3);
    expect(useChatStore.getState().whisperUnread).toBe(1);

    useChatStore.getState().setPanelOpen(true);
    expect(useChatStore.getState().whisperUnread).toBe(0);
    useChatStore.getState().receive({ ...incoming, id: 4 }, me);
    expect(useChatStore.getState().whisperUnread).toBe(0);
  });

  it('共用 log 只留最後 300 則', () => {
    for (let i = 0; i < CHAT_BUFFER + 20; i++) useChatStore.getState().receive(msg(i));
    const list = useChatStore.getState().messages;
    expect(list).toHaveLength(CHAT_BUFFER);
    expect(list[0].id).toBe(20);
  });

  describe('本機紀錄', () => {
    function stored(characterId: number): ChatMessageView[] {
      return JSON.parse(localStorage.getItem(chatLogKey(characterId)) ?? '[]') as ChatMessageView[];
    }

    it('收到的訊息寫進該角色的本機紀錄，進角色時讀回顯示', () => {
      const now = Date.now();
      useChatStore.getState().bindCharacter(7);
      useChatStore.getState().receive({ ...msg(1, 'world'), at: now });
      useChatStore.getState().receive({ ...msg(2, 'whisper'), at: now });
      expect(stored(7).map(m => m.id)).toEqual([1, 2]);

      useChatStore.getState().bindCharacter(null);
      expect(useChatStore.getState().messages).toEqual([]);

      useChatStore.getState().bindCharacter(7);
      expect(useChatStore.getState().messages.map(m => [m.id, m.channel])).toEqual([[1, 'world'], [2, 'whisper']]);
    });

    it('讀回的紀錄不算未讀', () => {
      useChatStore.getState().bindCharacter(7);
      useChatStore.getState().receive({ ...msg(1), at: Date.now() });
      useChatStore.getState().bindCharacter(null);
      useChatStore.getState().bindCharacter(7);
      expect(useChatStore.getState().unread).toBe(0);
      expect(useChatStore.getState().whisperUnread).toBe(0);
    });

    it('每個角色各存一份，換角色只看到該角色的紀錄', () => {
      const now = Date.now();
      useChatStore.getState().bindCharacter(7);
      useChatStore.getState().receive({ ...msg(1), at: now });
      useChatStore.getState().bindCharacter(8);
      expect(useChatStore.getState().messages).toEqual([]);
      useChatStore.getState().receive({ ...msg(2), at: now });

      expect(stored(7).map(m => m.id)).toEqual([1]);
      expect(stored(8).map(m => m.id)).toEqual([2]);
      useChatStore.getState().bindCharacter(7);
      expect(useChatStore.getState().messages.map(m => m.id)).toEqual([1]);
    });

    it('本機紀錄只留最後 300 則', () => {
      const now = Date.now();
      useChatStore.getState().bindCharacter(7);
      for (let i = 0; i < CHAT_BUFFER + 20; i++) useChatStore.getState().receive({ ...msg(i), at: now });
      const list = stored(7);
      expect(list).toHaveLength(CHAT_BUFFER);
      expect(list[0].id).toBe(20);
    });

    it('超過 7 天的訊息讀回時不顯示，寫入時也不保留', () => {
      const now = Date.now();
      localStorage.setItem(chatLogKey(7), JSON.stringify([
        { ...msg(1), at: now - CHAT_RETENTION_MS - 1 },
        { ...msg(2), at: now - CHAT_RETENTION_MS + 60_000 },
      ]));
      useChatStore.getState().bindCharacter(7);
      expect(useChatStore.getState().messages.map(m => m.id)).toEqual([2]);

      useChatStore.setState({ messages: [{ ...msg(3), at: now - CHAT_RETENTION_MS - 1 }] });
      useChatStore.getState().receive({ ...msg(4), at: now });
      expect(stored(7).map(m => m.id)).toEqual([4]);
    });

    it('進角色時清掉所有訊息都過期的其他角色紀錄', () => {
      const now = Date.now();
      localStorage.setItem(chatLogKey(8), JSON.stringify([{ ...msg(1), at: now - CHAT_RETENTION_MS - 1 }]));
      localStorage.setItem(chatLogKey(9), JSON.stringify([{ ...msg(2), at: now }]));
      useChatStore.getState().bindCharacter(7);
      expect(localStorage.getItem(chatLogKey(8))).toBeNull();
      expect(stored(9).map(m => m.id)).toEqual([2]);
    });

    it('內容損毀時當作沒有紀錄，格式不合的訊息略過', () => {
      localStorage.setItem(chatLogKey(7), '{not json');
      useChatStore.getState().bindCharacter(7);
      expect(useChatStore.getState().messages).toEqual([]);

      useChatStore.getState().bindCharacter(null);
      localStorage.setItem(chatLogKey(7), JSON.stringify([{ id: 1, channel: 'nope', text: 'x', at: Date.now() }, { ...msg(2), at: Date.now() }]));
      useChatStore.getState().bindCharacter(7);
      expect(useChatStore.getState().messages.map(m => m.id)).toEqual([2]);
    });

    it('沒有綁定角色時不寫本機紀錄', () => {
      useChatStore.getState().receive({ ...msg(1), at: Date.now() });
      expect(Object.keys(localStorage).filter(k => k.startsWith('mayana_chat_log_'))).toEqual([]);
    });

    it('刪除角色清掉該角色的本機紀錄', () => {
      useChatStore.getState().bindCharacter(7);
      useChatStore.getState().receive({ ...msg(1), at: Date.now() });
      removeStoredChatLog(7);
      expect(localStorage.getItem(chatLogKey(7))).toBeNull();
    });

    it('localStorage 無法使用時照常收訊，只是不保留', () => {
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
      try {
        useChatStore.getState().bindCharacter(7);
        useChatStore.getState().receive({ ...msg(1), at: Date.now() });
        expect(useChatStore.getState().messages.map(m => m.id)).toEqual([1]);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
