/**
 * 線上模式的連線狀態（`97-selfhosted-server.md`）。
 * 由同源 `/api/version`（開發版另可用 `?server=ws://host:port`）決定是否連線 server；沒有 server 即現行單機版。
 */
import { create } from 'zustand';
import type { VersionMismatchKind, WorldMode } from './protocol';

export type OnlineStatus = 'offline' | 'connecting' | 'login' | 'authed' | 'disconnected' | 'version_mismatch';

export interface OnlineState {
  enabled: boolean;
  status: OnlineStatus;
  wsUrl: string | null;
  serverName: string;
  serverVersion: string;
  registration: string;
  /** server 的世界形態；尚未握手前為 null（`97-selfhosted-server.md` § 97.1） */
  worldMode: WorldMode | null;
  username: string | null;
  userId: number | null;
  hasPassword: boolean;
  hasRecoveryCode: boolean;
  /** 剛換發、尚未關閉顯示視窗的救援碼（`97-selfhosted-server.md` § 97.5） */
  recoveryCode: string | null;
  /** 單機世界的 host 帳號：不設密碼（§ 97.5）；管理介面密碼是 server.properties 的 admin-password */
  isHost: boolean;
  error: string | null;
  /** 被 server 踢除的原因；重連後保留，選角或建角時清除（§ 97.5） */
  kickedReason: string | null;
  /** 進場被拒的原因（§ 97.5 同 IP 同時在場）；選角或建角時清除 */
  entryNotice: string | null;
  /** 版本協商擋在哪一關；尚未被擋為 null */
  mismatchKind: VersionMismatchKind | null;
  requiredVersion: string | null;
  /** 版本不符時倒數後自動重新整理；同一版本自動重新整理過一次仍不符時為 false，改手動（§ 97.2） */
  autoReload: boolean;
  /** 最近一次心跳量到的往返時間（ms）；尚未量到或已斷線為 null（§ 97.2） */
  latencyMs: number | null;
  /** 已登入、停在起始畫面等玩家按「進入」（`19-account-character.md` § 19.3） */
  awaitingEnter: boolean;
}

export const useOnlineStore = create<OnlineState>(() => ({
  enabled: false,
  status: 'offline',
  wsUrl: null,
  serverName: '',
  serverVersion: '',
  registration: 'open',
  worldMode: null,
  username: null,
  userId: null,
  hasPassword: false,
  hasRecoveryCode: false,
  recoveryCode: null,
  isHost: false,
  error: null,
  kickedReason: null,
  entryNotice: null,
  mismatchKind: null,
  requiredVersion: null,
  autoReload: false,
  latencyMs: null,
  awaitingEnter: false,
}));

export function isOnline(): boolean {
  return useOnlineStore.getState().enabled;
}

/**
 * 有沒有別的玩家可言（`97-selfhosted-server.md` § 97.1）。
 * 單機世界也是連著一個 server 的，所以 `enabled` 不足以判斷 ——
 * 聊天、隊伍、在線名單、交易這些只在開放形態存在。
 */
export function isMultiplayer(): boolean {
  const { enabled, worldMode } = useOnlineStore.getState();
  return enabled && worldMode === 'open';
}

/** 元件用：跟著 store 變動重繪 */
export function useMultiplayer(): boolean {
  return useOnlineStore(s => s.enabled && s.worldMode === 'open');
}

export const SESSION_TOKEN_KEY = 'mayana_session_token';
/** 版本更新自動重新整理的紀錄（sessionStorage，只存在這個分頁）：防重複重新整理、重新整理後選回角色（§ 97.2） */
export const UPDATE_RELOAD_KEY = 'mayana_update_reload';

export interface UpdateReload {
  /** 重新整理時 server 要求的版本 */
  required: string;
  /** 重新整理後自動選回的角色 */
  characterId: number | null;
}

export function readUpdateReload(): UpdateReload | null {
  try {
    const raw = sessionStorage.getItem(UPDATE_RELOAD_KEY);
    return raw ? JSON.parse(raw) as UpdateReload : null;
  } catch {
    return null;
  }
}

export function writeUpdateReload(value: UpdateReload | null): void {
  try {
    if (value) sessionStorage.setItem(UPDATE_RELOAD_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(UPDATE_RELOAD_KEY);
  } catch {
    // 無痕模式等取不到 sessionStorage 時忽略
  }
}

export function readSessionToken(): string | null {
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function writeSessionToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(SESSION_TOKEN_KEY, token);
    else localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // 無痕模式等取不到 localStorage 時忽略
  }
}

/**
 * 連線位址（`97-selfhosted-server.md` § 97.2 硬性要求）：正式版只探測同源 server；
 * `?server=` 明確指定僅開發版生效。都沒有就是單機版。
 */
export async function resolveServerWsUrl(devMode: boolean): Promise<string | null> {
  if (devMode) {
    const explicit = new URLSearchParams(window.location.search).get('server');
    if (explicit) return explicit;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch('/api/version', { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return null;
    const body = await res.json() as { version?: string };
    if (typeof body.version !== 'string') return null;
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${window.location.host}/ws`;
  } catch {
    return null;
  }
}
