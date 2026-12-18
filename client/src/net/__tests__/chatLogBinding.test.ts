// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { installOnlineProxies } from '../mirror';
import { useGameStore } from '../../stores/gameStore';
import { chatLogKey, useChatStore } from '../../stores/chatStore';
import type { Character } from '../../models/character';
import type { ChatMessageView } from '../protocol';
import type { GameConnection } from '../connection';
import '../../stores/talentStore';
import '../../stores/mailboxStore';
import '../../stores/partyStore';
import '../../stores/tradeStore';

/** 聊天本機紀錄跟著目前角色（`97-selfhosted-server.md` § 97.7.2） */
describe('線上模式的聊天本機紀錄', () => {
  const message: ChatMessageView = { id: 1, channel: 'world', from: { characterId: 3, name: 'C' }, text: 'hi', at: Date.now() };

  beforeEach(() => {
    localStorage.clear();
    useGameStore.setState({ character: null });
    useChatStore.getState().reset();
  });

  it('進角色讀回該角色的紀錄，離開角色清空畫面', () => {
    localStorage.setItem(chatLogKey(7), JSON.stringify([message]));
    installOnlineProxies({ rpc: vi.fn(() => Promise.resolve(undefined)), send: vi.fn() } as unknown as GameConnection);

    useGameStore.setState({ character: { id: 7 } as Character });
    expect(useChatStore.getState().messages.map(m => m.id)).toEqual([1]);

    useGameStore.setState({ character: null });
    expect(useChatStore.getState().messages).toEqual([]);
  });

  it('刪除角色清掉該角色的本機紀錄並送出刪除請求', async () => {
    localStorage.setItem(chatLogKey(7), JSON.stringify([message]));
    const send = vi.fn();
    installOnlineProxies({ rpc: vi.fn(() => Promise.resolve(undefined)), send } as unknown as GameConnection);

    await useGameStore.getState().deleteCharacter(7);
    expect(localStorage.getItem(chatLogKey(7))).toBeNull();
    expect(send).toHaveBeenCalledWith({ t: 'delete_character', id: 7 });
  });
});
