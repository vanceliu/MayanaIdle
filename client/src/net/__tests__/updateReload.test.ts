/** 版本更新自動重新整理（`97-selfhosted-server.md` § 97.2） */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GameConnection } from '../connection';
import { useOnlineStore, readUpdateReload, writeUpdateReload } from '../online';
import type { ClientMessage, ServerMessage } from '../protocol';
import { defaultSession } from '../../stores/session';
import type { Character } from '../../models/character';

class FakeSocket {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: ClientMessage[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor() {
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  serverOpens(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  receive(msg: ServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  setItem(key: string, value: string): void { this.items.set(key, value); }
  removeItem(key: string): void { this.items.delete(key); }
}

const HELLO_HOST: ServerMessage = {
  t: 'hello_ok', version: '3', serverName: 's', registration: 'open', mode: 'solo',
  autoLogin: { token: 't', username: 'host', userId: 1, isHost: true },
};
const MISMATCH: ServerMessage = { t: 'version_mismatch', kind: 'release', required: '9.9.9', received: '1.0.0' };

const latestSocket = () => FakeSocket.instances[FakeSocket.instances.length - 1];

function open(conn: GameConnection): FakeSocket {
  conn.connect('ws://test/ws');
  const socket = latestSocket();
  socket.serverOpens();
  return socket;
}

describe('版本更新自動重新整理', () => {
  const reload = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal('window', { location: { reload } });
    reload.mockClear();
    FakeSocket.instances = [];
    useOnlineStore.setState({ status: 'offline', error: null, kickedReason: null, autoReload: false, requiredVersion: null });
    defaultSession.game.setState({ character: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('第一次版本不符：倒數自動重新整理', () => {
    const conn = new GameConnection();
    open(conn).receive(MISMATCH);
    expect(useOnlineStore.getState()).toMatchObject({ status: 'version_mismatch', requiredVersion: '9.9.9', autoReload: true });
    conn.disconnect();
  });

  it('同一版本自動重新整理過仍不符：改手動', () => {
    writeUpdateReload({ required: '9.9.9', characterId: null });
    const conn = new GameConnection();
    open(conn).receive(MISMATCH);
    expect(useOnlineStore.getState().autoReload).toBe(false);
    conn.disconnect();
  });

  it('上次是別的版本：照樣倒數', () => {
    writeUpdateReload({ required: '9.9.8', characterId: null });
    const conn = new GameConnection();
    open(conn).receive(MISMATCH);
    expect(useOnlineStore.getState().autoReload).toBe(true);
    conn.disconnect();
  });

  it('遊戲中斷線遇到新版：重新整理前記下角色', () => {
    const conn = new GameConnection();
    const first = open(conn);
    first.receive(HELLO_HOST);
    conn.enterFromTitle();
    defaultSession.game.setState({ character: { id: 7 } as Character });

    first.close();
    vi.advanceTimersByTime(1000);
    const second = latestSocket();
    second.serverOpens();
    second.receive(MISMATCH);
    conn.reloadForUpdate();

    expect(readUpdateReload()).toEqual({ required: '9.9.9', characterId: 7 });
    expect(reload).toHaveBeenCalledOnce();
    conn.disconnect();
  });

  it('重新整理後握手成功：跳過起始畫面直接選回角色，並清掉紀錄', () => {
    writeUpdateReload({ required: '9.9.9', characterId: 7 });
    const conn = new GameConnection();
    const socket = open(conn);
    socket.receive(HELLO_HOST);

    expect(socket.sent.filter(m => m.t !== 'hello')).toEqual([{ t: 'select_character', id: 7 }]);
    expect(readUpdateReload()).toBeNull();
    conn.disconnect();
  });

  it('不在遊戲中時重新整理：照舊停在起始畫面', () => {
    writeUpdateReload({ required: '9.9.9', characterId: null });
    const conn = new GameConnection();
    const socket = open(conn);
    socket.receive(HELLO_HOST);

    expect(socket.sent.filter(m => m.t !== 'hello')).toEqual([]);
    expect(useOnlineStore.getState().awaitingEnter).toBe(true);
    conn.disconnect();
  });
});
