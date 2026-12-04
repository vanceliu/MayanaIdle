/**
 * WebSocket 協定處理（`97-selfhosted-server.md` § 97.2 版本協商、§ 97.5 帳號）。
 * 每個連線一個 `PlayerSession`；client 只送指令，所有判定在 server。
 */
import type { WebSocketServer } from 'ws';
import type { GameRepository } from '../../client/src/db/repository';
import { BONUS_ATTRIBUTES_ERROR_MESSAGES, validateBonusAttributes, type ClassName, type Attributes } from '../../client/src/models/character';
import { CHARACTER_NAME_ERROR_MESSAGES, validateCharacterName } from '../../client/src/models/characterIdentity';
import { AuthError, type AuthService } from './auth';
import { LoginThrottle } from './loginThrottle';
import { RegistrationLimit } from './registrationLimit';
import { IpEntryLimit } from './ipEntryLimit';
import { MemoryIpAllowlist, type IpAllowlist } from './db/ipAllowlist';
import { clientAddress } from './clientAddress';
import { isLoopbackBind, type ServerConfig } from './config';
import { applyAutoMove, createPlayerSession, syncWorld, type PlayerSession } from './playerSession';
import { resetSync } from './sync';
import { flush } from './tick';
import { ACTION_ALLOWLIST, ARENA_RANKING_LIMIT, PROTOCOL_VERSION, type ClientMessage, type LeaderboardSnapshotView, type ServerMessage, type WorldMode } from '../../client/src/net/protocol';
import { World } from './world';
import type { GuildStorage } from './db/guildStorage';
import type { AuctionStorage } from './db/auctionStorage';
import { MemoryArenaRecords, type ArenaRecordStorage } from './db/arenaRecords';
import { log } from './log';
import { rates } from '../../client/src/core/rates';
import { AUCTION_CLOSED_MESSAGE, AUCTION_ENABLED } from '../../client/src/models/auction';

const CLASS_NAMES: ReadonlySet<string> = new Set(['knight', 'elf', 'elementalist', 'priest', 'thief', 'warrior']);

export interface GameServerDeps {
  repo: GameRepository;
  auth: AuthService;
  config: () => ServerConfig;
  version: string;
  hostUsername: string;
  /** 世界形態（§ 97.1）。client 據此決定有沒有聊天、隊伍、在線名單 */
  mode: WorldMode;
  /** 本服排行榜 snapshot（`37-statistics.md` § 37.4） */
  leaderboard: (top: number) => LeaderboardSnapshotView;
  /** 公會持久層（`11-guild.md`）；未指定時只存記憶體 */
  guildStorage?: GuildStorage;
  auctionStorage?: AuctionStorage;
  /** 競技場排行榜（`55-arena.md` § 55.7）；未指定時只存記憶體 */
  arenaRecords?: ArenaRecordStorage;
  /** 同 IP 放行名單（§ 97.5「同 IP 同時在場」）；未指定時只存記憶體 */
  ipAllowlist?: IpAllowlist;
}

/** 單機世界沒有公會（`97-selfhosted-server.md` § 97.1） */
export const SOLO_NO_GUILD_MESSAGE = '單機世界沒有公會';
export const SOLO_NO_AUCTION_MESSAGE = '單機世界沒有拍賣場';

/** 訊息的最低形狀（§ 97.2 硬性要求）：非陣列物件且 `t` 為字串，其餘欄位由各訊息自行驗證 */
function isMessageShape(value: unknown): value is { t: string } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && typeof (value as { t?: unknown }).t === 'string';
}

function isLoopbackAddress(address: string): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/** 同帳號另一處進場時，被踢一方收到的原因（§ 97.5） */
export const DUPLICATE_ENTRY_REASON = '此帳號已在其他地方進入遊戲';

/** 非預期錯誤回給 client 的固定字串；細節只寫 log（§ 97.2 硬性要求） */
export const INTERNAL_ERROR_MESSAGE = '伺服器內部錯誤';

/** tick 中該玩家的狀態出錯、被隔離踢除時收到的原因（§ 97.2 硬性要求） */
export const TICK_FAULT_REASON = '角色狀態異常，已中斷連線';

/** 改密碼或救援碼重設後，同帳號其他連線收到的原因（§ 97.5） */
export const PASSWORD_CHANGED_REASON = '密碼已變更，請重新登入';

/** 同 IP 同時在遊戲中的帳號達上限時，進場被拒的原因（§ 97.5「同 IP 同時在場」） */
export const IP_LIMIT_MESSAGE = '此 IP 同時在遊戲中的帳號已達上限';

/** 計入登入嘗試限制的失敗（§ 97.5） */
const CREDENTIAL_FAILURES: ReadonlySet<string> = new Set(['invalid_credentials', 'invalid_recovery_code']);

/** 倒數公告的文案。單數複數不分，中文沒這個問題 */
export function shutdownNotice(seconds: number): string {
  return `server 將在 ${seconds} 秒後關閉，請盡快回到安全處並登出`;
}

export class GameServer {
  readonly world: World;
  private readonly arenaRecords: ArenaRecordStorage;
  readonly sessions: Set<PlayerSession>;
  private readonly deps: GameServerDeps;
  private closing = false;
  private readonly shutdownTimers: ReturnType<typeof setTimeout>[] = [];
  /** 每個帳號的進場佇列尾端（§ 97.5 同帳號的進場依序執行） */
  private readonly entryQueues = new Map<number, Promise<void>>();
  private readonly throttle: LoginThrottle;
  private readonly registrations: RegistrationLimit;
  private readonly ipEntries = new IpEntryLimit();
  readonly ipAllowlist: IpAllowlist;

  constructor(deps: GameServerDeps, throttle: LoginThrottle = new LoginThrottle(), registrations: RegistrationLimit = new RegistrationLimit()) {
    this.deps = deps;
    this.world = new World(deps.guildStorage, deps.auctionStorage);
    this.arenaRecords = deps.arenaRecords ?? new MemoryArenaRecords();
    this.world.onArenaExit = record => { void this.arenaRecords.save(record, Date.now()); };
    this.throttle = throttle;
    this.registrations = registrations;
    this.ipAllowlist = deps.ipAllowlist ?? new MemoryIpAllowlist();
    this.sessions = this.world.sessions;
    this.world.onSessionFault = session => void this.kick(session, TICK_FAULT_REASON);
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (socket, req) => {
      if (this.closing) {
        socket.close(1013, 'shutting down');
        return;
      }
      const remote = req.socket.remoteAddress ?? '';
      const session = createPlayerSession(this.deps.repo, remote, msg => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
      });
      session.clientAddress = clientAddress(req, this.deps.config().trustProxy);
      session.world = this.world;
      session.close = (code, reason) => socket.close(code, reason);
      this.sessions.add(session);
      log.info(`connection #${session.connectionId} from ${session.clientAddress}${session.clientAddress === remote ? '' : ` via ${remote}`}`);

      /** 同一連線的訊息依收到順序逐一處理（§ 97.2 硬性要求） */
      let inbox: Promise<void> = Promise.resolve();

      socket.on('message', raw => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw.toString());
        } catch {
          session.send({ t: 'error', code: 'bad_json', message: '訊息不是合法 JSON' });
          return;
        }
        if (!isMessageShape(parsed)) {
          session.send({ t: 'error', code: 'bad_message', message: '訊息格式不正確' });
          return;
        }
        const msg = parsed as ClientMessage;
        inbox = inbox.then(() => this.handle(session, socket, msg)).catch(e => {
          const rawId = (msg as { id?: unknown }).id;
          const id = typeof rawId === 'number' ? rawId : undefined;
          if (e instanceof AuthError) {
            session.send({ t: 'error', code: e.code, message: e.message, id });
          } else {
            log.error(`connection #${session.connectionId} ${msg.t} failed`, e);
            session.send({ t: 'error', code: 'internal', message: INTERNAL_ERROR_MESSAGE, id });
          }
        });
      });

      socket.on('close', () => {
        void this.detach(session);
      });
    });
  }

  onlineCount(): number {
    let n = 0;
    for (const s of this.sessions) if (s.userId !== null) n++;
    return n;
  }

  async detach(session: PlayerSession): Promise<void> {
    if (!this.sessions.has(session)) return;
    this.sessions.delete(session);
    try {
      if (session.game.getState().character) {
        this.world.onCharacterLeave(session);
        await session.game.getState().logout();
      }
    } catch (e) {
      log.error(`logout on close failed for #${session.connectionId}`, e);
    }
    log.info(`connection #${session.connectionId} closed`);
  }

  /** 踢除連線（§ 97.8 操作規則）：先強制 flush 該玩家 dirty state，再斷線 */
  async kick(session: PlayerSession, reason: string): Promise<void> {
    session.send({ t: 'kicked', reason });
    try {
      if (session.game.getState().character) {
        this.world.onCharacterLeave(session);
        await session.game.getState().logout();
      }
    } catch (e) {
      log.error(`kick flush failed for #${session.connectionId}`, e);
    }
    session.close(4000, reason);
  }

  /** 封鎖帳號時立即踢除該帳號的所有連線 */
  async kickUser(userId: number, reason: string): Promise<number> {
    const targets = [...this.sessions].filter(s => s.userId === userId);
    for (const s of targets) await this.kick(s, reason);
    return targets.length;
  }

  private async kickOtherConnections(userId: number, except: PlayerSession, reason: string): Promise<void> {
    const targets = [...this.sessions].filter(s => s.userId === userId && s !== except);
    for (const s of targets) await this.kick(s, reason);
  }

  /** 登入嘗試限制（§ 97.5）：鎖定中直接拒絕，帳密或救援碼錯誤才計入失敗 */
  private async throttled<T>(session: PlayerSession, attempt: () => Promise<T>): Promise<T> {
    const ip = session.clientAddress;
    const locked = this.throttle.lockedFor(ip);
    if (locked > 0) throw new AuthError('rate_limited', `嘗試次數過多，請 ${Math.ceil(locked / 60_000)} 分鐘後再試`);
    if (!this.throttle.begin(ip)) throw new AuthError('rate_limited', '嘗試次數過多，請稍後再試');
    try {
      const result = await attempt();
      this.throttle.finish(ip, 'success');
      return result;
    } catch (e) {
      this.throttle.finish(ip, e instanceof AuthError && CREDENTIAL_FAILURES.has(e.code) ? 'failure' : 'neutral');
      throw e;
    }
  }

  /** 註冊限制（§ 97.5）：名額在驗證帳密前取得，帳號實際建立才佔用 */
  private async limitedRegistration<T>(session: PlayerSession, register: () => Promise<T>): Promise<T> {
    const ip = session.clientAddress;
    if (!this.registrations.begin(ip)) {
      const wait = this.registrations.retryAfter(ip);
      throw new AuthError('rate_limited', wait > 0 ? `註冊次數過多，請 ${Math.ceil(wait / 60_000)} 分鐘後再試` : '註冊次數過多，請稍後再試');
    }
    let created = false;
    try {
      const result = await register();
      created = true;
      return result;
    } finally {
      this.registrations.finish(ip, created);
    }
  }

  /** 倍率即時生效後，把探索列顯示用的 Pressure 倍率推給在線 session */
  refreshPressureRate(): void {
    for (const session of this.sessions) session.game.setState({ pressureRate: rates.pressure });
  }

  /** 全服公告（§ 97.8）。玩家頻道會被聊天洗掉，公告自己一條路 */
  announce(text: string): void {
    for (const session of this.sessions) session.send({ t: 'notice', text });
    log.info(`公告：${text}`);
  }

  /**
   * 關服倒數（§ 97.8）：立刻拒新連線並開始廣播，時間到才真的關。
   *
   * **不可取消**，所以按鈕按下去就進到這個狀態；倒數期間遊戲照常跑，
   * 玩家可以自己走人，時間到仍在線的走原本的強制 flush。
   */
  beginShutdown(seconds: number, announceAt: readonly number[], onExpire: () => void): void {
    if (this.closing) return;
    this.closing = true;
    this.announce(shutdownNotice(seconds));
    for (const at of announceAt) {
      if (at >= seconds || at <= 0) continue;
      const timer = setTimeout(() => this.announce(shutdownNotice(at)), (seconds - at) * 1000);
      timer.unref?.();
      this.shutdownTimers.push(timer);
    }
    const final = setTimeout(onExpire, seconds * 1000);
    this.shutdownTimers.push(final);
  }

  async shutdown(): Promise<void> {
    for (const timer of this.shutdownTimers) clearTimeout(timer);
    this.shutdownTimers.length = 0;
    this.closing = true;
    for (const session of [...this.sessions]) {
      session.send({ t: 'kicked', reason: 'server shutdown' });
      await this.detach(session);
    }
  }

  private async handle(session: PlayerSession, socket: import('ws').WebSocket, msg: ClientMessage): Promise<void> {
    const config = this.deps.config();
    switch (msg.t) {
      case 'hello': {
        // 協定版本與發布版本兩個都要相同（§ 97.2）：
        // 協定擋格式不相容，發布版本擋同格式但行為不同的 client。
        if (msg.version !== PROTOCOL_VERSION) {
          session.send({ t: 'version_mismatch', kind: 'protocol', required: PROTOCOL_VERSION, received: msg.version });
          socket.close(4001, 'protocol version mismatch');
          return;
        }
        if (msg.release !== this.deps.version) {
          session.send({ t: 'version_mismatch', kind: 'release', required: this.deps.version, received: msg.release });
          socket.close(4001, 'release version mismatch');
          return;
        }
        let autoLogin: Extract<ServerMessage, { t: 'hello_ok' }>['autoLogin'];
        // 單機形態：bind 在 loopback 且來自本機的連線自動以 host 帳號登入（§ 97.5）
        if (isLoopbackBind(config.bind) && isLoopbackAddress(session.remoteAddress)) {
          const host = this.deps.auth.findByUsername(this.deps.hostUsername);
          if (host) {
            const token = await this.deps.auth.issueSession(host.id);
            await this.bindUser(session, host.id, host.username, token);
            autoLogin = { token, username: host.username, userId: host.id, isHost: true };
          }
        }
        session.send({ t: 'hello_ok', serverName: config.serverName, version: this.deps.version, registration: config.registration, mode: this.deps.mode, autoLogin });
        return;
      }
      case 'register': {
        if (config.registration === 'closed') throw new AuthError('registration_closed', '本服未開放註冊');
        if (config.registration === 'invite' && (msg.inviteCode ?? '') !== config.inviteCode) throw new AuthError('bad_invite', '邀請碼錯誤');
        const user = await this.limitedRegistration(session, () => this.deps.auth.register(msg.username, msg.password));
        const recoveryCode = await this.deps.auth.issueRecoveryCode(user.id);
        this.assertCapacity();
        const token = await this.deps.auth.issueSession(user.id);
        await this.bindUser(session, user.id, user.username, token);
        session.send({ t: 'auth_ok', token, username: user.username, userId: user.id, hasPassword: true, hasRecoveryCode: true, isHost: user.username === this.deps.hostUsername, recoveryCode });
        return;
      }
      case 'login': {
        const user = await this.throttled(session, () => this.deps.auth.login(msg.username, msg.password));
        this.assertCapacity();
        const token = await this.deps.auth.issueSession(user.id);
        await this.bindUser(session, user.id, user.username, token);
        session.send({ t: 'auth_ok', token, username: user.username, userId: user.id, hasPassword: user.hasPassword, hasRecoveryCode: user.hasRecoveryCode, isHost: user.username === this.deps.hostUsername });
        return;
      }
      case 'recover': {
        const { user, recoveryCode } = await this.throttled(session, () => this.deps.auth.recover(msg.code, msg.password));
        await this.kickOtherConnections(user.id, session, PASSWORD_CHANGED_REASON);
        this.assertCapacity();
        const token = await this.deps.auth.issueSession(user.id);
        await this.bindUser(session, user.id, user.username, token);
        session.send({ t: 'auth_ok', token, username: user.username, userId: user.id, hasPassword: true, hasRecoveryCode: true, isHost: user.username === this.deps.hostUsername, recoveryCode });
        return;
      }
      case 'resume': {
        const user = this.deps.auth.resolveSession(msg.token);
        if (!user) throw new AuthError('session_expired', '登入已過期');
        this.deps.auth.assertNotBanned(user);
        this.assertCapacity();
        await this.bindUser(session, user.id, user.username, msg.token);
        session.send({ t: 'auth_ok', token: msg.token, username: user.username, userId: user.id, hasPassword: user.hasPassword, hasRecoveryCode: user.hasRecoveryCode, isHost: user.username === this.deps.hostUsername });
        return;
      }
      case 'set_password': {
        const userId = this.requireUser(session);
        // host 不設密碼（§ 97.5）；單機世界要保護的只有管理介面，那是 admin-password
        if (session.username === this.deps.hostUsername) throw new AuthError('host_no_password', 'host 帳號不設密碼；管理介面的密碼請改 server.properties 的 admin-password');
        await this.throttled(session, () => this.deps.auth.changePassword(userId, msg.current, msg.password));
        if (session.token) await this.deps.auth.revokeOtherSessions(userId, session.token);
        await this.kickOtherConnections(userId, session, PASSWORD_CHANGED_REASON);
        if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: true });
        return;
      }
      case 'regenerate_recovery_code': {
        const userId = this.requireUser(session);
        if (session.username === this.deps.hostUsername) throw new AuthError('host_no_recovery', 'host 帳號不使用救援碼');
        const code = await this.throttled(session, () => this.deps.auth.regenerateRecoveryCode(userId, msg.current));
        session.send({ t: 'recovery_code', code });
        if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: true });
        return;
      }
      case 'logout': {
        if (session.token) await this.deps.auth.revokeSession(session.token);
        if (session.game.getState().character) {
          this.world.onCharacterLeave(session);
          await session.game.getState().logout();
        }
        session.userId = null;
        session.username = null;
        session.token = null;
        resetSync(session);
        session.game.setState({ userId: null, characterList: [], phase: 'title' });
        flush(session);
        return;
      }
      case 'characters': {
        this.requireUser(session);
        await session.game.getState().loadCharacterList();
        flush(session);
        return;
      }
      case 'create_character': {
        const userId = this.requireUser(session);
        if (typeof msg.className !== 'string' || !CLASS_NAMES.has(msg.className)) throw new AuthError('bad_class', '職業不存在');
        const className = msg.className as ClassName;
        // 名稱格式（`19-account-character.md` § 19.4）與加點（`04-character.md` § 4.2）由 server 把關
        const nameError = typeof msg.name === 'string' ? validateCharacterName(msg.name) : 'empty';
        if (nameError) throw new AuthError('bad_character', CHARACTER_NAME_ERROR_MESSAGES[nameError]);
        const bonusError = validateBonusAttributes(className, msg.bonusAttrs);
        if (bonusError) throw new AuthError('bad_character', BONUS_ATTRIBUTES_ERROR_MESSAGES[bonusError]);
        // 角色名稱在本服唯一（`19-account-character.md` § 19.4）
        if (this.deps.repo.nameTaken(msg.name)) throw new AuthError('name_taken', `名稱「${msg.name}」已經有人用了`);
        await this.enterGame(session, userId, () =>
          session.game.getState().createCharacter(msg.name, className, msg.bonusAttrs as unknown as Attributes, msg.appearance as never));
        flush(session);
        return;
      }
      case 'select_character': {
        const userId = this.requireUser(session);
        const owned = (await this.deps.repo.getCharacter(msg.id))?.userId === userId;
        if (!owned) throw new AuthError('not_owner', '不是你的角色');
        await this.enterGame(session, userId, () => session.game.getState().selectCharacter(msg.id));
        flush(session);
        return;
      }
      case 'delete_character': {
        this.requireUser(session);
        const owned = (await this.deps.repo.getCharacter(msg.id))?.userId === session.userId;
        if (!owned) throw new AuthError('not_owner', '不是你的角色');
        await session.game.getState().deleteCharacter(msg.id);
        await this.world.onCharacterDeleted(msg.id);
        await session.game.getState().loadCharacterList();
        flush(session);
        return;
      }
      case 'leave_character': {
        this.requireUser(session);
        if (session.game.getState().character) {
          this.world.onCharacterLeave(session);
          await session.game.getState().logout();
        }
        await syncWorld(session);
        await session.game.getState().loadCharacterList();
        flush(session);
        return;
      }
      case 'action': {
        this.requireUser(session);
        const allow = ACTION_ALLOWLIST[msg.store];
        if (!allow || !allow.has(msg.name)) throw new AuthError('action_denied', `不允許的操作 ${msg.store}.${msg.name}`);
        if (msg.store === 'party') {
          const result = await this.world.handlePartyAction(session, msg.name, msg.args ?? []);
          session.party.setState({ message: result.message ?? null });
          flush(session);
          if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: result.ok });
          return;
        }
        if (msg.store === 'trade') {
          const result = await this.world.handleTradeAction(session, msg.name, msg.args ?? []);
          session.trade.setState({ message: result.message ?? null });
          flush(session);
          if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: result.ok });
          return;
        }
        if (msg.store === 'guild') {
          const result = this.deps.mode === 'solo'
            ? { ok: false, message: SOLO_NO_GUILD_MESSAGE }
            : await this.world.handleGuildAction(session, msg.name, msg.args ?? []);
          session.guild.setState({ message: result.message ?? null });
          flush(session);
          if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: result.ok });
          return;
        }
        if (msg.store === 'auction') {
          const result = this.deps.mode === 'solo'
            ? { ok: false, message: SOLO_NO_AUCTION_MESSAGE }
            : !AUCTION_ENABLED
              ? { ok: false, message: AUCTION_CLOSED_MESSAGE }
              : await this.world.handleAuctionAction(session, msg.name, msg.args ?? []);
          session.auction.setState({ message: result.message ?? null });
          flush(session);
          if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: result.ok });
          return;
        }
        if (msg.store === 'arena') {
          const { result, affected } = this.world.handleArenaAction(session, msg.name, msg.args ?? []);
          for (const s of affected) {
            await syncWorld(s);
            if (s !== session) flush(s);
          }
          flush(session);
          if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result });
          return;
        }
        if (msg.store === 'chat') {
          const [channel, text, target] = msg.args ?? [];
          const result = this.world.handleChat(session, channel as never, text, target);
          if (msg.id !== undefined) {
            if (result.ok) session.send({ t: 'action_ok', id: msg.id, result: true });
            else session.send({ t: 'error', code: 'chat_rejected', message: result.message ?? '無法送出', id: msg.id });
          }
          return;
        }
        const store = session[msg.store];
        const fn = (store.getState() as unknown as Record<string, unknown>)[msg.name];
        if (typeof fn !== 'function') throw new AuthError('action_missing', `找不到操作 ${msg.store}.${msg.name}`);
        const result = await (fn as (...a: unknown[]) => unknown)(...(msg.args ?? []));
        await syncWorld(session);
        applyAutoMove(session);
        flush(session);
        if (msg.id !== undefined) session.send({ t: 'action_ok', id: msg.id, result: result === undefined ? null : result });
        return;
      }
      case 'arena_ranking': {
        this.requireUser(session);
        const q = msg.query ?? { tier: 4, party: false };
        const rows = this.arenaRecords.top({ tier: Number(q.tier), party: !!q.party, className: q.className || undefined }, ARENA_RANKING_LIMIT);
        session.send({ t: 'arena_ranking', id: msg.id, rows });
        return;
      }
      case 'legacy_list': {
        const userId = this.requireUser(session);
        session.send({ t: 'legacy_list', id: msg.id, items: await this.deps.repo.listLegacyArchives(userId) });
        return;
      }
      case 'legacy_get': {
        const userId = this.requireUser(session);
        const archive = Number.isSafeInteger(msg.archiveId) ? await this.deps.repo.getLegacyArchive(msg.archiveId, userId) : undefined;
        session.send({ t: 'legacy_detail', id: msg.id, archive: archive ?? null });
        return;
      }
      case 'legacy_delete': {
        const userId = this.requireUser(session);
        const ok = Number.isSafeInteger(msg.archiveId) && await this.deps.repo.deleteLegacyArchive(msg.archiveId, userId);
        session.send({ t: 'legacy_deleted', id: msg.id, ok });
        return;
      }
      case 'legacy_star_board_get': {
        this.requireUser(session);
        const board = Number.isSafeInteger(msg.season) ? await this.deps.repo.getLegacyStarBoard(msg.season) : undefined;
        session.send({ t: 'legacy_star_board', id: msg.id, board: board ?? null });
        return;
      }
      case 'leaderboard': {
        this.requireUser(session);
        const snapshot = this.deps.leaderboard(Math.min(100, Math.max(1, msg.top ?? 20)));
        session.send({ t: 'leaderboard', id: msg.id, snapshot });
        return;
      }
      default:
        session.send({ t: 'error', code: 'unknown_message', message: `未知訊息 ${(msg as { t: string }).t}` });
    }
  }

  /**
   * 進入遊戲（§ 97.5）：先過同 IP 同時在場上限，再踢除同帳號其他在場的連線並 flush，才讀角色。
   * 同帳號的進場排成佇列依序執行，同時送出的兩次進場只會留下後到的那條。
   */
  private async enterGame(session: PlayerSession, userId: number, load: () => Promise<unknown>): Promise<void> {
    const ip = session.clientAddress;
    const limited = !this.ipAllowlist.has(ip);
    if (limited && !this.ipEntries.begin(ip, userId, this.inGameUserIds(ip))) throw new AuthError('ip_limit', IP_LIMIT_MESSAGE);
    try {
      await this.enterQueued(session, userId, load);
    } finally {
      if (limited) this.ipEntries.finish(ip, userId);
    }
  }

  private *inGameUserIds(ip: string): Iterable<number> {
    for (const s of this.sessions) {
      if (s.clientAddress === ip && s.userId !== null && s.game.getState().character) yield s.userId;
    }
  }

  private async enterQueued(session: PlayerSession, userId: number, load: () => Promise<unknown>): Promise<void> {
    const previous = this.entryQueues.get(userId) ?? Promise.resolve();
    const entry = previous.then(async () => {
      for (const other of [...this.sessions]) {
        if (other !== session && other.userId === userId && other.game.getState().character) {
          await this.kick(other, DUPLICATE_ENTRY_REASON);
        }
      }
      await load();
      await syncWorld(session);
      this.world.onCharacterEnter(session);
      this.world.syncPartyViews([session]);
    });
    const tail = entry.catch(() => {});
    this.entryQueues.set(userId, tail);
    try {
      await entry;
    } finally {
      if (this.entryQueues.get(userId) === tail) this.entryQueues.delete(userId);
    }
  }

  /** 綁定帳號（§ 97.5）；同一連線換到別的帳號前先卸下目前角色（照常 flush），角色資料不跨帳號 */
  private async bindUser(session: PlayerSession, userId: number, username: string, token: string): Promise<void> {
    if (session.userId !== userId && session.game.getState().character) {
      this.world.onCharacterLeave(session);
      await session.game.getState().logout();
    }
    session.userId = userId;
    session.username = username;
    session.token = token;
    session.game.setState({ userId });
  }

  private requireUser(session: PlayerSession): number {
    if (session.userId === null) throw new AuthError('unauthenticated', '請先登入');
    return session.userId;
  }

  private assertCapacity(): void {
    if (this.onlineCount() >= this.deps.config().maxPlayers) throw new AuthError('server_full', '本服已滿');
  }
}
