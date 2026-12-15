/**
 * 全服世界（`97-selfhosted-server.md` § 97.7）：所有 session、隊伍、地圖實例，與每 tick 的推進。
 * session 進出地圖時由 `playerSession.ts` 回呼 `place`／`remove`。
 */
import { TICK_MS } from '../../client/src/core/clock';
import { tickWorld, type TickFault } from '../../client/src/systems/worldTick';
import { tickTimedUniqueSpawns } from '../../client/src/systems/uniqueSpawn';
import type { CombatVisual } from '../../client/src/systems/combatLoop';
import { memberIdOf, presentMembers, type MapInstance } from '../../client/src/systems/mapInstance';
import type {
  OnMapPlayerView, PartyInviteView, PartyMemberView, PartyView, TeammateView,
} from '../../client/src/stores/partyStore';
import type { Session } from '../../client/src/stores/session';
import { getEffectiveMaxHp, getEffectiveMaxMp } from '../../client/src/stores/gameStore';
import { usesRage } from '../../client/src/models/rage';
import { getRageMax } from '../../client/src/systems/combat';
import { InstanceManager, instanceKey } from './instances';
import { PartyError, PartyManager, type MemberIdentity, type Party } from './party';
import { TradeError, TradeManager, type Trade } from './trade';
import { GuildError, GuildManager, type Guild, type GuildIdentity } from './guild';
import { MemoryGuildStorage, type GuildStorage } from './db/guildStorage';
import { MemoryAuctionStorage, type AuctionStorage } from './db/auctionStorage';
import { AuctionError, AuctionManager, parseAuctionQuery } from './auction';
import { AUCTION_LISTING_FEE, DEFAULT_AUCTION_QUERY, auctionListingName } from '../../client/src/models/auction';
import {
  GUILD_WAREHOUSE_FULL_MESSAGE, depositGoldToGuild, depositToGuild, withdrawFromGuild, withdrawGoldFromGuild,
} from './guildWarehouse';
import type { GuildInviteView } from '../../client/src/stores/guildStore';
import { getTotalAttributes } from '../../client/src/models/character';
import { getEffectiveGearArray } from '../../client/src/systems/gear';
import type { ChatChannel, ChatMessageView } from '../../client/src/net/protocol';
import { getRegion } from '../../client/src/models/mapData';
import type { PlayerSession } from './playerSession';
import { ChatLimiter, CHAT_MAX_LENGTH, MUTED_MESSAGE, TOO_LONG_MESSAGE, chatTextLength } from './chatLimit';
import { log } from './log';
import { ArenaRegistry } from './arena';
import type { ArenaExitRecord } from '../../client/src/systems/arenaRun';

function isTrainingRegion(regionId: string): boolean {
  return getRegion(regionId)?.type === 'training';
}

function isArenaRegion(regionId: string): boolean {
  return getRegion(regionId)?.type === 'arena';
}

export interface PartyActionResult {
  ok: boolean;
  message?: string;
}

/**
 * 只有公開頻道**計次**（§ 97.7.2）——騷擾發生在這裡。
 * 禁言一旦生效則擋住**所有**頻道：被禁言就是不能講話。
 */
const RATE_COUNTED_CHANNELS: ReadonlySet<string> = new Set(['world', 'town']);

export class World {
  readonly sessions = new Set<PlayerSession>();
  /** 公開頻道的發話頻率與禁言（§ 97.7.2）。只存記憶體 */
  readonly chatLimit = new ChatLimiter();
  readonly parties = new PartyManager();
  readonly instances = new InstanceManager();
  readonly trades = new TradeManager();
  readonly guilds: GuildManager;
  private nextChatId = 1;
  /** 上一次送出的公會分頁快照簽章，變了才 setState */
  private readonly guildSignature = new WeakMap<PlayerSession, string>();
  private readonly tradeSignature = new WeakMap<PlayerSession, string>();
  /** 上一次送出的隊伍面板快照簽章，變了才 setState */
  private readonly partySignature = new WeakMap<PlayerSession, string>();
  /**
   * 各人「邀請被回絕過、因此已經知道對方有隊伍」的角色（§ 97.7.1）。
   * 名單本身不透露隊籍，邀出去被擋才知道 —— 沒邀過就看得到誰有隊伍等於白送情報。
   */
  private readonly knownInParty = new WeakMap<PlayerSession, Set<number>>();
  /** tick 出錯、等待踢除的玩家（§ 97.2 硬性要求） */
  private readonly faulted = new WeakSet<PlayerSession>();
  /** 上一個 tick 的 wall clock（ms）；定時獨特魔物的判定時刻以 (上一 tick, 本 tick] 判定是否經過 */
  private lastTickWallAt: number | null = null;
  /** tick 出錯的玩家交給連線層踢除；由 `GameServer` 接上 */
  onSessionFault: (session: PlayerSession) => void = () => {};
  /** 競技場隊員離場的紀錄交給連線層寫排行榜；由 `GameServer` 接上 */
  onArenaExit: (record: ArenaExitRecord) => void = () => {};
  /** 競技場場次（`55-arena.md`），只存記憶體 */
  readonly arena = new ArenaRegistry(
    record => this.onArenaExit(record),
    (characterId, runKey) => this.sessionOf(characterId)?.game.getState().arenaRun?.runKey === runKey,
  );

  readonly auction: AuctionManager;

  constructor(guildStorage: GuildStorage = new MemoryGuildStorage(), auctionStorage: AuctionStorage = new MemoryAuctionStorage()) {
    this.guilds = new GuildManager(guildStorage);
    this.auction = new AuctionManager(auctionStorage);
  }

  // ---------- 查詢 ----------

  sessionOf(characterId: number): PlayerSession | undefined {
    for (const s of this.sessions) if (s.game.getState().character?.id === characterId) return s;
    return undefined;
  }

  identityOf(session: Session): MemberIdentity | null {
    const ch = session.game.getState().character;
    if (!ch?.id) return null;
    return { characterId: ch.id, name: ch.name, className: ch.className };
  }

  guildIdentityOf(session: Session): GuildIdentity | null {
    const ch = session.game.getState().character;
    if (!ch?.id) return null;
    return { characterId: ch.id, name: ch.name, className: ch.className, level: ch.level };
  }

  /** 公會人數上限用的魅力：含裝備（已套素質需求凍結），不含 buff（`11-guild.md` § 11.5） */
  chaOf(session: Session): number {
    const gs = session.game.getState();
    const ch = gs.character!;
    return getTotalAttributes(ch, undefined, getEffectiveGearArray(ch, gs.activeEffects, gs.equippedGear)).CHA;
  }

  partyKeyOf(session: Session): string {
    const id = memberIdOf(session);
    const party = this.parties.partyOf(id);
    return party ? `party:${party.id}` : `solo:${id}`;
  }

  /** 實例歸屬：試驗場一律個人（`50-training-ground.md` § 50.2）、競技場依場次（`55-arena.md`），其餘依隊伍 */
  private instanceOwnerKey(session: Session, regionId: string): string {
    if (isTrainingRegion(regionId)) return `solo:${memberIdOf(session)}`;
    if (isArenaRegion(regionId)) return this.arena.ownerKeyOf(session);
    return this.partyKeyOf(session);
  }

  // ---------- 進出地圖 ----------

  /** 角色所在地圖與隊籍決定實例鍵；`reason` 為 party 時切入既有隊伍實例要在入口重生 */
  place(session: PlayerSession, reason: 'map' | 'party'): void {
    const ch = session.game.getState().character;
    if (!ch || !session.mapControl.getState().currentMap) return;
    // 場次已不存在（重啟）或已結束：作廢並送回城鎮，下一次 `syncWorld` 載城鎮（§ 55.6）
    if (isArenaRegion(ch.currentRegion) && !this.arena.attach(session, null)) return;
    // 人已不在競技場卻還帶著場次（存檔中途中斷）：清掉，否則再也進不了場
    if (!isArenaRegion(ch.currentRegion)) this.arena.clearStale(session);
    const key = instanceKey(this.instanceOwnerKey(session, ch.currentRegion), ch.currentRegion, ch.currentFloor);
    const existing = this.instances.get(key);
    const respawn = reason === 'party' && !!existing && existing !== session.instance;
    const instance = this.instances.place(session, key, respawn);
    this.bindPartyHook(instance);
    if (isArenaRegion(ch.currentRegion)) this.arena.attach(session, instance);
  }

  remove(session: PlayerSession): void {
    this.instances.release(session);
  }

  /** 選角進入世界：回線自動回到隊伍（§ 97.7.3） */
  onCharacterEnter(session: PlayerSession): void {
    const identity = this.identityOf(session);
    if (identity) this.parties.setOnline(identity.characterId, true, identity);
    this.refreshGuildMember(session);
  }

  /** 離線名單顯示的是最後一次在線時的名稱、職業、等級；盟主同時記下魅力 */
  private refreshGuildMember(session: PlayerSession): void {
    const me = this.guildIdentityOf(session);
    if (!me) return;
    this.guilds.refreshMember(me.characterId, me);
    const guild = this.guilds.guildOf(me.characterId);
    if (guild?.leaderId === me.characterId) this.guilds.noteLeaderCha(guild, this.chaOf(session));
  }

  onCharacterLeave(session: PlayerSession): void {
    const identity = this.identityOf(session);
    this.refreshGuildMember(session);
    if (identity) {
      this.chatLimit.forget(identity.characterId, Date.now());
      this.parties.setOnline(identity.characterId, false);
      const dropped = this.trades.dropCharacter(identity.characterId);
      if (dropped) this.syncTradeViews(this.tradeSessions(dropped));
    }
    this.remove(session);
    session.party.setState({ party: null, invites: [], teammates: [], onMap: [] });
    session.trade.setState({ trade: null, offers: [], message: null });
    session.guild.setState({ guild: null, invites: [], warehouse: null, message: null });
    session.auction.getState().reset();
    this.guildSignature.delete(session);
    this.partySignature.delete(session);
    this.tradeSignature.delete(session);
    this.knownInParty.delete(session);
  }

  // ---------- 聊天（§ 97.7.2） ----------

  /**
   * 以角色名稱找在線的人；密語與組隊邀請共用。
   * 名稱在本服唯一（`19-account-character.md` § 19.4），比對忽略大小寫。
   */
  findOnlineByName(raw: unknown): PlayerSession | null {
    const name = String(raw ?? '').trim().normalize('NFC').toLowerCase();
    if (!name) return null;
    for (const s of this.sessions) {
      const other = s.game.getState().character?.name;
      if (other && other.normalize('NFC').toLowerCase() === name) return s;
    }
    return null;
  }

  /** 密語對象：沒填與查無此人分開回報，玩家才知道是打錯還是對方不在 */
  private findChatTarget(raw: unknown): { session: PlayerSession } | { error: string } {
    const name = String(raw ?? '').trim();
    if (!name) return { error: '請先填密語對象' };
    const session = this.findOnlineByName(name);
    if (!session) return { error: `找不到「${name}」，或對方不在線上` };
    return { session };
  }

  /** 依頻道路由 */
  handleChat(session: PlayerSession, channel: ChatChannel, rawText: unknown, rawTarget?: unknown): PartyActionResult {
    const me = this.identityOf(session);
    if (!me) return { ok: false, message: '尚未進入世界' };
    const text = String(rawText ?? '').trim();
    if (!text) return { ok: false, message: '訊息不可為空' };
    // 超長的訊息直接退回，不截斷也不計次（§ 97.7.2）
    if (chatTextLength(text) > CHAT_MAX_LENGTH) return { ok: false, message: TOO_LONG_MESSAGE };

    const now = Date.now();
    // 禁言中：所有頻道都擋，連密語也不行（§ 97.7.2）
    if (this.chatLimit.isMuted(me.characterId, now)) return { ok: false, message: MUTED_MESSAGE };
    // 計次只看公開頻道；空訊息不計次，所以擋在上面那一行之後。超量的那一則本身也不送出
    if (RATE_COUNTED_CHANNELS.has(channel) && this.chatLimit.record(me.characterId, now)) {
      return { ok: false, message: MUTED_MESSAGE };
    }
    const ch = session.game.getState().character!;
    let recipients: PlayerSession[];
    let to: { characterId: number; name: string } | undefined;
    switch (channel) {
      case 'world':
        recipients = [...this.sessions].filter(s => s.game.getState().character);
        break;
      case 'party': {
        const party = this.parties.partyOf(me.characterId);
        if (!party) return { ok: false, message: '尚未組隊' };
        recipients = [];
        for (const id of party.members.keys()) {
          const s = this.sessionOf(id);
          if (s) recipients.push(s);
        }
        break;
      }
      case 'town': {
        if (getRegion(ch.currentRegion)?.type !== 'town') return { ok: false, message: '不在城鎮內' };
        recipients = [...this.sessions].filter(s => s.game.getState().character?.currentRegion === ch.currentRegion);
        break;
      }
      case 'guild': {
        const guild = this.guilds.guildOf(me.characterId);
        if (!guild) return { ok: false, message: '尚無公會' };
        recipients = [];
        for (const id of guild.members.keys()) {
          const s = this.sessionOf(id);
          if (s) recipients.push(s);
        }
        break;
      }
      case 'whisper': {
        const found = this.findChatTarget(rawTarget);
        if ('error' in found) return { ok: false, message: found.error };
        const target = found.session;
        const identity = this.identityOf(target);
        if (!identity) return { ok: false, message: '對方尚未進入世界' };
        if (identity.characterId === me.characterId) return { ok: false, message: '不能密語自己' };
        to = { characterId: identity.characterId, name: identity.name };
        // 兩邊都要收到：發話者要看得到自己送出去的那一句
        recipients = [target, session];
        break;
      }
      default:
        return { ok: false, message: '未知的頻道' };
    }
    const message: ChatMessageView = {
      id: this.nextChatId++,
      channel,
      from: { characterId: me.characterId, name: me.name },
      ...(to ? { to } : {}),
      text,
      at: Date.now(),
    };
    for (const s of recipients) s.send({ t: 'chat', message });
    return { ok: true };
  }

  // ---------- 交易（§ 97.7 表） ----------

  private tradeSessions(trade: Trade): PlayerSession[] {
    return [trade.a.session, trade.b.session] as PlayerSession[];
  }

  async handleTradeAction(session: PlayerSession, name: string, args: unknown[]): Promise<PartyActionResult> {
    const me = this.identityOf(session);
    if (!me) return { ok: false, message: '尚未進入世界' };
    const now = Date.now();
    const affected = new Set<PlayerSession>([session]);
    try {
      switch (name) {
        case 'offer': {
          const target = this.sessionOf(Number(args[0]));
          if (!target) throw new TradeError('target_offline', '對方不在線上');
          this.trades.offer(session, target, now);
          affected.add(target);
          // 交易視窗要等對方接受才會開，回饋只能留在按下「交易」的那個面板
          session.party.setState({ message: `已向 ${target.game.getState().character!.name} 提出交易` });
          return { ok: true };
        }
        case 'accept': {
          const trade = this.trades.accept(String(args[0]), session, now);
          for (const s of this.tradeSessions(trade)) affected.add(s);
          return { ok: true };
        }
        case 'decline': {
          // 拒絕要讓發起者知道，否則他只能盯著畫面等邀請自己過期（§ 97.7.4）
          const declined = this.trades.decline(String(args[0]), me.characterId);
          const from = declined ? this.sessionOf(declined.fromCharacterId) : undefined;
          if (from) {
            affected.add(from);
            from.game.getState().pushSystemLog(`${me.name} 拒絕了你的交易邀請`);
          }
          return { ok: true };
        }
        case 'setOffer': {
          const trade = this.trades.setOffer(me.characterId, (args[0] ?? {}) as never);
          for (const s of this.tradeSessions(trade)) affected.add(s);
          return { ok: true };
        }
        case 'lock': {
          const trade = this.trades.lock(me.characterId);
          for (const s of this.tradeSessions(trade)) affected.add(s);
          return { ok: true };
        }
        case 'confirm': {
          const current = this.trades.tradeOf(me.characterId);
          if (current) for (const s of this.tradeSessions(current)) affected.add(s);
          const { completed } = await this.trades.confirm(me.characterId);
          if (completed && current) {
            for (const s of this.tradeSessions(current)) {
              const other = s === current.a.session ? current.b : current.a;
              // 交易一成立視窗就關了，結果只留在系統紀錄
              s.game.getState().pushSystemLog(`與 ${other.name} 的交易完成`);
            }
          }
          return { ok: true };
        }
        case 'cancel': {
          const trade = this.trades.cancel(me.characterId);
          if (trade) {
            for (const s of this.tradeSessions(trade)) {
              affected.add(s);
              // 視窗會跟著交易一起關掉，所以結果寫進系統紀錄才留得住
              const text = s === session ? '已取消交易' : `${me.name} 取消了交易`;
              s.game.getState().pushSystemLog(text);
            }
          }
          return { ok: true };
        }
        default:
          return { ok: false, message: `未知的交易操作 ${name}` };
      }
    } catch (e) {
      if (e instanceof TradeError) return { ok: false, message: e.message };
      throw e;
    } finally {
      this.syncTradeViews([...affected]);
    }
  }

  syncTradeViews(targets: PlayerSession[]): void {
    const now = Date.now();
    for (const s of targets) {
      const ch = s.game.getState().character;
      if (!ch?.id) continue;
      const trade = this.trades.tradeOf(ch.id);
      const view = trade ? this.trades.view(trade, ch.id) : null;
      const offers = this.trades.offersFor(ch.id, now);
      const signature = JSON.stringify([view, offers]);
      if (this.tradeSignature.get(s) === signature) continue;
      this.tradeSignature.set(s, signature);
      s.trade.setState({ trade: view, offers });
    }
  }

  private bindPartyHook(instance: MapInstance): void {
    if (!instance.key.startsWith('party:')) {
      instance.party = null;
      return;
    }
    const partyId = instance.key.slice('party:'.length, instance.key.indexOf('|'));
    instance.party = {
      dropMode: () => this.parties.parties.get(partyId)?.dropMode ?? 'participants',
      leaderId: () => this.parties.parties.get(partyId)?.leaderId ?? null,
      onlineMembers: () => {
        const party = this.parties.parties.get(partyId);
        if (!party) return [];
        const out: Session[] = [];
        for (const id of party.members.keys()) {
          const s = this.sessionOf(id);
          if (s && s.game.getState().character) out.push(s);
        }
        return out;
      },
    };
  }

  /** 隊籍變動後把受影響的人放到正確的實例；載圖中的人由 `syncWorld` 載完後自行放入（§ 97.7.1） */
  private replaceAll(reason: 'map' | 'party'): void {
    for (const s of this.sessions) {
      if (s.worldLoading) continue;
      if (!s.game.getState().character || !s.mapControl.getState().currentMap) continue;
      const ch = s.game.getState().character!;
      const key = instanceKey(this.instanceOwnerKey(s, ch.currentRegion), ch.currentRegion, ch.currentFloor);
      // 離隊者已被移出成員：實例鍵不隨隊籍變（競技場）時也要放回去
      if (s.instance?.key !== key || !s.instance.members.includes(s)) this.place(s, reason);
    }
    this.instances.prune();
  }

  // ---------- 競技場（`55-arena.md`） ----------

  /**
   * 進場：組隊時只有隊長能帶隊，全隊在線隊員一起進場、隊長付費（§ 55.1）。
   * 回傳受影響的人，呼叫端替他們 `syncWorld` 載圖。
   */
  handleArenaAction(session: PlayerSession, name: string, args: unknown[]): { result: PartyActionResult; affected: PlayerSession[] } {
    const me = this.identityOf(session);
    if (!me) return { result: { ok: false, message: '尚未進入世界' }, affected: [] };
    if (name !== 'enter') return { result: { ok: false, message: '未知的競技場操作' }, affected: [] };
    const party = this.parties.partyOf(me.characterId);
    if (party && party.leaderId !== me.characterId) return { result: { ok: false, message: '組隊時由隊長帶隊進場' }, affected: [] };
    const members = party
      ? [...party.members.keys()].map(id => this.sessionOf(id)).filter((s): s is PlayerSession => !!s?.game.getState().character)
      : [session];
    const result = this.arena.enter(members, session, args[0]);
    return { result, affected: result.ok ? members : [] };
  }

  // ---------- 隊伍操作（§ 97.7.3） ----------

  async handlePartyAction(session: PlayerSession, name: string, args: unknown[]): Promise<PartyActionResult> {
    const me = this.identityOf(session);
    if (!me) return { ok: false, message: '尚未進入世界' };
    const now = Date.now();
    // 解散會清空成員表，受影響的人要在變動前記下
    const before = this.parties.partyOf(me.characterId);
    const beforeIds = before ? [...before.members.keys()] : [];
    try {
      switch (name) {
        case 'invite': {
          // 名單上點的傳角色 id，手動輸入的傳角色名稱，兩種都收（§ 97.7.3）
          const raw = args[0];
          const byName = typeof raw === 'string' && !/^\d+$/.test(raw.trim());
          const target = byName ? this.findOnlineByName(raw) : this.sessionOf(Number(raw));
          const identity = target ? this.identityOf(target) : null;
          if (!identity) {
            throw new PartyError('target_offline', byName ? `找不到「${String(raw).trim()}」，或對方不在線上` : '對方不在線上');
          }
          this.parties.invite(me, identity, now);
          this.syncPartyViews([target!]);
          return { ok: true, message: `已邀請 ${identity.name}` };
        }
        case 'accept': {
          const party = this.parties.accept(String(args[0]), me, id => {
            const s = this.sessionOf(id);
            return s ? this.identityOf(s) : null;
          }, now);
          this.afterPartyChange(party);
          return { ok: true };
        }
        case 'decline': {
          // 同交易：拒絕組隊也要回報邀請者（§ 97.7.3）
          const declined = this.parties.decline(String(args[0]), me.characterId);
          const from = declined ? this.sessionOf(declined.fromCharacterId) : undefined;
          if (from) {
            from.game.getState().pushSystemLog(`${me.name} 拒絕了你的隊伍邀請`);
            this.syncPartyViews([from]);
          }
          return { ok: true };
        }
        case 'leave': {
          const party = this.parties.leave(me.characterId);
          if (party) this.afterPartyChange(party, beforeIds, [me.characterId]);
          return { ok: true };
        }
        case 'kick': {
          const targetId = Number(args[0]);
          const party = this.parties.kick(me.characterId, targetId);
          this.afterPartyChange(party, beforeIds, [targetId]);
          return { ok: true };
        }
        case 'transferLeader': {
          const party = this.parties.transferLeader(me.characterId, Number(args[0]));
          this.afterPartyChange(party);
          return { ok: true };
        }
        case 'setDropMode': {
          const party = this.parties.setDropMode(me.characterId, args[0] as never);
          this.afterPartyChange(party);
          return { ok: true };
        }
        case 'clearMessage':
          // 開啟隊伍面板時清除上一次操作的訊息（§ 97.7.3）；訊息由 `ws.ts` 依回傳值寫入
          return { ok: true };
        default:
          return { ok: false, message: `未知的隊伍操作 ${name}` };
      }
    } catch (e) {
      if (e instanceof PartyError) {
        if (e.code === 'target_in_party' && typeof e.targetCharacterId === 'number') {
          let known = this.knownInParty.get(session);
          if (!known) this.knownInParty.set(session, (known = new Set()));
          known.add(e.targetCharacterId);
        }
        return { ok: false, message: e.message };
      }
      throw e;
    } finally {
      this.syncPartyViews([session]);
    }
  }

  /** 離隊者先離開實例，留下的人才能沿用原實例（只剩自己時直接改鍵） */
  private afterPartyChange(party: Party, extraCharacterIds: number[] = [], leaverIds: number[] = []): void {
    for (const id of leaverIds) {
      const s = this.sessionOf(id);
      if (s) this.instances.release(s);
    }
    this.replaceAll('party');
    const affected = new Set<PlayerSession>();
    for (const id of [...party.members.keys(), ...extraCharacterIds]) {
      const s = this.sessionOf(id);
      if (s) affected.add(s);
    }
    this.syncPartyViews([...affected]);
  }

  // ---------- 每 tick ----------

  /** `wallNow`：本 tick 的 wall clock（ms），只作定時判定時刻的輸入（`26-spawn-pressure.md` § 26.4.1） */
  tick(wallNow: number = Date.now()): Map<Session, CombatVisual[]> {
    this.replaceAll('map');
    if (this.lastTickWallAt !== null) {
      tickTimedUniqueSpawns(this.instances.all(), this.lastTickWallAt, wallNow, (instance, error) => this.onTickFault({ kind: 'instance', instance, error }));
    }
    this.lastTickWallAt = wallNow;
    // 試驗場由 client 本機沙盒模擬（§ 97.2），server 不推進該玩家
    const ticking = [...this.sessions].filter(s => !this.faulted.has(s) && !isTrainingRegion(s.game.getState().character?.currentRegion ?? ''));
    const visuals = tickWorld(TICK_MS, ticking, this.instances.all(), fault => this.onTickFault(fault));
    this.instances.prune();
    this.syncPartyViews([...this.sessions]);
    this.syncTradeViews([...this.sessions]);
    this.syncGuildViews([...this.sessions]);
    return visuals;
  }

  /** tick 錯誤隔離（§ 97.2 硬性要求）：出錯的玩家不再進 tick，交給 `onSessionFault` 踢除 */
  private onTickFault(fault: TickFault): void {
    if (fault.kind === 'instance') {
      log.error(`tick instance ${fault.instance.key} failed`, fault.error);
      return;
    }
    const session = fault.session as PlayerSession;
    log.error(`tick session #${session.connectionId} failed`, fault.error);
    if (this.faulted.has(session)) return;
    this.faulted.add(session);
    this.onSessionFault(session);
  }

  /** 隊伍面板、邀請、隊友位置、同圖名單的快照 */
  syncPartyViews(targets: PlayerSession[]): void {
    const now = Date.now();
    for (const s of targets) {
      const ch = s.game.getState().character;
      if (!ch?.id) continue;
      const party = this.parties.partyOf(ch.id);
      const view = party ? this.partyView(party) : null;
      const invites: PartyInviteView[] = this.parties.invitesFor(ch.id, now).map(i => ({
        id: i.id, partyId: i.partyId ?? '', fromCharacterId: i.fromCharacterId, fromName: i.fromName, expiresAt: i.expiresAt,
      }));
      const onMap = this.onMapView(s, ch.currentRegion, ch.currentFloor);
      const signature = JSON.stringify([view, invites, onMap]);
      const teammates = this.teammatesView(s);
      const patch: Record<string, unknown> = {};
      if (this.partySignature.get(s) !== signature) {
        this.partySignature.set(s, signature);
        patch.party = view;
        patch.invites = invites;
        patch.onMap = onMap;
      }
      const prev = s.party.getState().teammates;
      if (teammates.length > 0 || prev.length > 0) patch.teammates = teammates;
      if (Object.keys(patch).length > 0) s.party.setState(patch);
    }
  }

  private partyView(party: Party): PartyView {
    const members: PartyMemberView[] = [];
    for (const m of party.members.values()) {
      const s = this.sessionOf(m.characterId);
      const gs = s?.game.getState();
      const ch = gs?.character;
      members.push({
        characterId: m.characterId,
        name: m.name,
        className: m.className,
        level: ch?.level ?? 0,
        hp: ch?.hp ?? 0,
        maxHp: ch && gs ? getEffectiveMaxHp(ch, gs.equippedGear, gs.activeEffects) : 0,
        mp: ch?.mp ?? 0,
        maxMp: ch && gs ? getEffectiveMaxMp(ch, gs.equippedGear, gs.activeEffects) : 0,
        ...(ch && gs && usesRage(ch.className)
          ? { rage: Math.floor(ch.rage ?? 0), maxRage: getRageMax(getEffectiveGearArray(ch, gs.activeEffects, gs.equippedGear)) }
          : {}),
        regionId: ch?.currentRegion ?? '',
        floor: ch?.currentFloor ?? null,
        online: m.online && !!ch,
        joinedAt: m.joinedAt,
      });
    }
    members.sort((a, b) => a.joinedAt - b.joinedAt);
    return { id: party.id, leaderId: party.leaderId, dropMode: party.dropMode, members };
  }

  private teammatesView(session: PlayerSession): TeammateView[] {
    const instance = session.instance;
    if (!instance || !(instance.key.startsWith('party:') || instance.key.startsWith('arena:'))) return [];
    const out: TeammateView[] = [];
    for (const m of presentMembers(instance)) {
      if (m === session) continue;
      const gs = m.game.getState();
      const ch = gs.character!;
      const mc = m.mapControl.getState();
      out.push({
        characterId: ch.id!,
        name: ch.name,
        className: ch.className,
        appearance: ch.appearance,
        position: mc.playerPosition,
        prevPosition: mc.prevPlayerPosition,
        hp: ch.hp,
        maxHp: getEffectiveMaxHp(ch, gs.equippedGear, gs.activeEffects),
        ...this.guildNameField(ch.id!),
      });
    }
    return out;
  }

  private onMapView(session: PlayerSession, regionId: string, floor: number | null): OnMapPlayerView[] {
    const out: OnMapPlayerView[] = [];
    // 試驗場的在線名單不列任何人（`50-training-ground.md` § 50.2）
    if (isTrainingRegion(regionId)) return out;
    for (const s of this.sessions) {
      if (s === session) continue;
      const ch = s.game.getState().character;
      if (!ch?.id || ch.currentRegion !== regionId || (ch.currentFloor ?? null) !== (floor ?? null)) continue;
      // 競技場每場各自一個實例（`55-arena.md`）：只列同一場的人
      if (isArenaRegion(regionId) && s.instance !== session.instance) continue;
      // 隊籍只對「邀請過而被擋下」的對象揭露，且對方離隊後就不再標記
      const known = this.knownInParty.get(session)?.has(ch.id) ?? false;
      out.push({
        characterId: ch.id, name: ch.name, className: ch.className, level: ch.level,
        inParty: known && !!this.parties.partyOf(ch.id),
        ...this.guildNameField(ch.id),
      });
    }
    out.sort((a, b) => a.characterId - b.characterId);
    return out;
  }

  // ---------- 公會（`11-guild.md`） ----------

  private guildNameField(characterId: number): { guildName?: string } {
    const guild = this.guilds.guildOf(characterId);
    return guild ? { guildName: guild.name } : {};
  }

  async handleGuildAction(session: PlayerSession, name: string, args: unknown[]): Promise<PartyActionResult> {
    const me = this.guildIdentityOf(session);
    if (!me) return { ok: false, message: '尚未進入世界' };
    const now = Date.now();
    const affected = new Set<PlayerSession>([session]);
    /** 倉庫操作結束後（成功或失敗）都把最新內容送給這個人（§ 11.8） */
    let warehouseTouched = false;
    let saveNeeded = false;
    const addMembers = (guild: Guild) => {
      for (const id of guild.members.keys()) {
        const s = this.sessionOf(id);
        if (s) affected.add(s);
      }
    };
    try {
      switch (name) {
        case 'create': {
          // 建立與解散在公會 NPC（§ 11.3、§ 11.6），NPC 只站在城鎮
          this.requireTown(session);
          const guild = await this.guilds.create(me, this.chaOf(session), args[0], now);
          return { ok: true, message: `已建立公會「${guild.name}」` };
        }
        case 'disband': {
          this.requireTown(session);
          const guild = await this.guilds.disband(me.characterId);
          addMembers(guild);
          for (const s of affected) s.game.getState().pushSystemLog(`公會「${guild.name}」已解散`);
          return { ok: true };
        }
        case 'invite': {
          // 名單上點的傳角色 id，手動輸入的傳角色名稱，兩種都收（§ 11.6）
          const raw = args[0];
          const byName = typeof raw === 'string' && !/^\d+$/.test(raw.trim());
          const target = byName ? this.findOnlineByName(raw) : this.sessionOf(Number(raw));
          const identity = target ? this.guildIdentityOf(target) : null;
          if (!identity) {
            throw new GuildError('target_offline', byName ? `找不到「${String(raw).trim()}」，或對方不在線上` : '對方不在線上');
          }
          this.guilds.invite(me.characterId, this.chaOf(session), identity, now);
          affected.add(target!);
          return { ok: true, message: `已邀請 ${identity.name}` };
        }
        case 'accept': {
          const guild = await this.guilds.accept(String(args[0]), me, now);
          addMembers(guild);
          for (const s of affected) {
            s.game.getState().pushSystemLog(s === session ? `已加入公會「${guild.name}」` : `${me.name} 加入了公會`);
          }
          return { ok: true };
        }
        case 'decline': {
          const declined = this.guilds.decline(String(args[0]), me.characterId);
          const from = declined ? this.sessionOf(declined.fromCharacterId) : undefined;
          if (from) {
            affected.add(from);
            from.game.getState().pushSystemLog(`${me.name} 拒絕了你的公會邀請`);
          }
          return { ok: true };
        }
        case 'leave': {
          const guild = await this.guilds.leave(me.characterId);
          addMembers(guild);
          session.game.getState().pushSystemLog(`已退出公會「${guild.name}」`);
          return { ok: true };
        }
        case 'kick': {
          const targetId = Number(args[0]);
          const guild = await this.guilds.kick(me.characterId, targetId);
          addMembers(guild);
          const target = this.sessionOf(targetId);
          if (target) {
            affected.add(target);
            target.game.getState().pushSystemLog(`你已被移出公會「${guild.name}」`);
          }
          return { ok: true };
        }
        case 'clearMessage':
          // 開啟公會分頁時清除上一次操作的訊息；訊息由 `ws.ts` 依回傳值寫入
          return { ok: true };
        // ---------- 公會倉庫（§ 11.8）：只在打開分頁與自己存取後送內容 ----------
        case 'openWarehouse':
          this.requireTown(session);
          if (!this.guilds.guildOf(me.characterId)) throw new GuildError('no_guild', '你沒有公會');
          warehouseTouched = true;
          return { ok: true };
        case 'closeWarehouse':
          session.guild.setState({ warehouse: null });
          return { ok: true };
        case 'depositWarehouse': {
          this.requireTown(session);
          warehouseTouched = true;
          const result = await depositToGuild(this.guilds, session, args[0]);
          saveNeeded = result.equipment + result.materials > 0;
          return { ok: true, message: result.full ? GUILD_WAREHOUSE_FULL_MESSAGE : undefined };
        }
        case 'withdrawWarehouse':
          this.requireTown(session);
          warehouseTouched = true;
          await withdrawFromGuild(this.guilds, session, args[0]);
          saveNeeded = true;
          return { ok: true };
        case 'depositWarehouseGold':
          this.requireTown(session);
          warehouseTouched = true;
          saveNeeded = (await depositGoldToGuild(this.guilds, session, args[0])) > 0;
          return { ok: true };
        case 'withdrawWarehouseGold':
          this.requireTown(session);
          warehouseTouched = true;
          await withdrawGoldFromGuild(this.guilds, session, args[0]);
          saveNeeded = true;
          return { ok: true };
        default:
          return { ok: false, message: `未知的公會操作 ${name}` };
      }
    } catch (e) {
      if (e instanceof GuildError) return { ok: false, message: e.message };
      throw e;
    } finally {
      if (warehouseTouched) {
        const guild = this.guilds.guildOf(me.characterId);
        session.guild.setState({ warehouse: guild ? this.guilds.warehouseView(guild) : null });
      }
      // 倉庫那一側已落地，背包與金幣也要立刻落地（§ 11.8，同交易）
      if (saveNeeded) await session.game.getState().flushSaveNow();
      this.syncGuildViews([...affected]);
    }
  }

  // ---------- 拍賣場（`57-auction.md`） ----------

  /**
   * 搜尋結果只在自己操作後刷新（§ 57.6）；成交時賣家在線就立即刷新信箱（§ 57.5）。
   * 動到背包、倉庫、金幣的操作在 storage 落地後立刻 flush。
   */
  async handleAuctionAction(session: PlayerSession, name: string, args: unknown[]): Promise<PartyActionResult> {
    const characterId = session.game.getState().character?.id;
    if (!characterId) return { ok: false, message: '尚未進入世界' };
    const now = Date.now();
    const refresh = (s: PlayerSession) => {
      const id = s.game.getState().character?.id;
      const open = s.auction.getState().results;
      if (!id || !open) return;
      s.auction.setState({ results: this.auction.search(open.query), mine: this.auction.mine(id) });
    };
    try {
      if (name !== 'close' && name !== 'clearMessage') this.requireAuctionTown(session);
      switch (name) {
        case 'open':
          session.auction.setState({ results: this.auction.search(DEFAULT_AUCTION_QUERY), mine: this.auction.mine(characterId) });
          return { ok: true };
        case 'close':
          session.auction.getState().reset();
          return { ok: true };
        case 'search':
          session.auction.setState({ results: this.auction.search(parseAuctionQuery(args[0])) });
          return { ok: true };
        case 'list': {
          const listing = await this.auction.list(session, args[0], now);
          await session.game.getState().flushSaveNow();
          refresh(session);
          return { ok: true, message: `已上架 ${auctionListingName(listing)}（上架費 ${AUCTION_LISTING_FEE.toLocaleString()} 金幣）` };
        }
        case 'cancel':
          await this.auction.cancel(session, args[0], now);
          await session.mailbox.getState().refresh();
          refresh(session);
          return { ok: true, message: '已下架，物品已寄回信箱' };
        case 'buy': {
          const listing = await this.auction.buy(session, args[0], now);
          await session.game.getState().flushSaveNow();
          await session.mailbox.getState().refresh();
          refresh(session);
          const seller = this.sessionOf(listing.sellerCharacterId);
          if (seller) {
            await seller.mailbox.getState().refresh();
            seller.game.getState().pushSystemLog(`拍賣場：${auctionListingName(listing)} 已售出，貨款已寄到信箱`);
            refresh(seller);
          }
          return { ok: true, message: '購買成功，物品已寄到信箱' };
        }
        case 'clearMessage':
          return { ok: true };
        default:
          return { ok: false, message: `未知的拍賣場操作 ${name}` };
      }
    } catch (e) {
      if (e instanceof AuctionError) {
        refresh(session);
        return { ok: false, message: e.message };
      }
      throw e;
    }
  }

  private requireAuctionTown(session: PlayerSession): void {
    const region = session.game.getState().character?.currentRegion ?? '';
    if (getRegion(region)?.type !== 'town') throw new AuctionError('not_in_town', '請到城鎮的拍賣場 NPC 操作');
  }

  private requireTown(session: PlayerSession): void {
    const region = session.game.getState().character?.currentRegion ?? '';
    if (getRegion(region)?.type !== 'town') throw new GuildError('not_in_town', '請到城鎮的公會 NPC 操作');
  }

  /** 刪除角色（§ 11.6）：成員移出；盟主則公會解散並通知在線成員 */
  async onCharacterDeleted(characterId: number): Promise<void> {
    this.arena.forgetCharacter(characterId);
    await this.auction.dropSeller(characterId);
    const { disbanded, left } = await this.guilds.removeCharacter(characterId);
    const guild = disbanded ?? left;
    if (!guild) return;
    const affected: PlayerSession[] = [];
    for (const id of guild.members.keys()) {
      const s = this.sessionOf(id);
      if (s) affected.push(s);
    }
    if (disbanded) for (const s of affected) s.game.getState().pushSystemLog(`公會「${disbanded.name}」已解散`);
    this.syncGuildViews(affected);
  }

  /** 公會分頁與公會邀請的快照；盟主在線時順便更新最後已知魅力 */
  syncGuildViews(targets: PlayerSession[]): void {
    const now = Date.now();
    const online = new Map<number, PlayerSession>();
    for (const s of this.sessions) {
      const id = s.game.getState().character?.id;
      if (id) online.set(id, s);
    }
    for (const s of targets) {
      const ch = s.game.getState().character;
      if (!ch?.id) continue;
      const guild = this.guilds.guildOf(ch.id);
      if (guild?.leaderId === ch.id) this.guilds.noteLeaderCha(guild, this.chaOf(s));
      const view = guild ? this.guilds.view(guild, id => {
        const other = online.get(id)?.game.getState().character;
        return other ? { online: true, level: other.level } : { online: false };
      }) : null;
      const invites: GuildInviteView[] = this.guilds.invitesFor(ch.id, now).flatMap(i => {
        const g = this.guilds.guilds.get(i.guildId);
        const from = g?.members.get(i.fromCharacterId);
        return g ? [{ id: i.id, guildId: g.id, guildName: g.name, fromName: from?.name ?? '', expiresAt: i.expiresAt }] : [];
      });
      // 退出、被踢、解散後倉庫分頁不能留著舊內容
      if (!guild && s.guild.getState().warehouse) s.guild.setState({ warehouse: null });
      const signature = JSON.stringify([view, invites]);
      if (this.guildSignature.get(s) === signature) continue;
      this.guildSignature.set(s, signature);
      s.guild.setState({ guild: view, invites });
    }
  }
}
