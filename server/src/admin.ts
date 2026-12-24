/**
 * 管理介面的 API（`97-selfhosted-server.md` § 97.8）。路由 `/admin`，與遊戲同一個 HTTP server。
 *
 * 身分沿用 § 97.5 的帳號密碼與 session token，另驗 admin 旗標。
 * 不做：改角色資料、改靜態模板、改資料目錄、由介面重啟（§ 97.8「不做」）。
 */
import { writeGateOf } from './db/writeGate';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { restrictFile } from './secretFile';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Character } from '../../client/src/models/character';
import type { Mail, MailItem, PendingAccountMail } from '../../client/src/models/mailbox';
import { ITEM_DEFINITIONS } from '../../client/src/db/seed';
import { getItemById } from '../../client/src/models/items';
import { deliverPendingAccountMail } from '../../client/src/systems/mailbox';
import { normalizeStatistics } from '../../client/src/models/statistics';
import { CLASS_NAMES_ZH } from '../../client/src/models/character';
import { LEADERBOARD_LABELS, type LeaderboardField } from '../../client/src/services/leaderboardService';
import { appearanceSvg } from './pawnSvg';
import { buildItemCells } from './adminItemCells';
import { buildStarView } from './adminStarView';
import { buildCombatView } from './adminCombatView';
import { buildTalentView, type TalentPrefs } from './adminTalentView';
import type { EquipmentInstance } from '../../client/src/models/equipment';
import type { AuctionListing } from '../../client/src/models/auction';
import type { WarehouseEntry } from '../../client/src/db/rowTypes';
import { listingFromRow } from './db/auctionStorage';
import { normalizeTalentSlotRecord, type TalentSlotRecord, type TalentSlotTier } from '../../client/src/models/talent';
import { DEFAULT_TEMPLATE_ID } from '../../client/src/models/scriptTemplate';
import { resolveEquipment } from '../../client/src/systems/templateSync';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import type { AuthService } from './auth';
import { CONFIG_SPECS, buildConfig, saveConfig, type ServerConfig } from './config';
import type { GameServer } from './ws';
import type { TickStats } from './tick';
import { adminPage } from './adminPage';
import { log } from './log';
import { LoginThrottle } from './loginThrottle';
import { clientAddress } from './clientAddress';
import { SHUTDOWN_ANNOUNCE_AT, SHUTDOWN_COUNTDOWN_SECONDS } from './shutdown';

export interface AdminDeps {
  db: DatabaseSync;
  dataDir: string;
  dbPath: string;
  auth: AuthService;
  server: GameServer;
  stats: () => TickStats;
  config: () => ServerConfig;
  setConfig: (config: ServerConfig) => void;
  version: string;
}

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
}

/**
 * 管理介面的登入（`97-selfhosted-server.md` § 97.8）。
 *
 * 憑證來自 `server.properties`，**不在 `users` 表裡** —— 管理員是開服者，不是玩家。
 * session 只存在記憶體：重啟即失效，這對一個管理介面來說是正確的預設。
 */
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

class AdminSessions {
  private readonly tokens = new Map<string, number>();

  issue(): string {
    const token = randomBytes(32).toString('hex');
    this.tokens.set(token, Date.now() + ADMIN_SESSION_TTL_MS);
    return token;
  }

  valid(token: string): boolean {
    const expires = this.tokens.get(token);
    if (expires === undefined) return false;
    if (expires < Date.now()) {
      this.tokens.delete(token);
      return false;
    }
    return true;
  }

  /** 設定檔的憑證換過就把所有人請出去 */
  clear(): void {
    this.tokens.clear();
  }
}

export class AdminError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** 信箱補償的發送對象（`52-mailbox.md` § 52.2.6）：角色兩種寄信、帳號兩種登記待寄 */
const MAIL_TARGET_KINDS = ['all', 'allAccounts', 'account', 'character'] as const;
type MailTargetKind = typeof MAIL_TARGET_KINDS[number];

/** 發送歷史一筆（`admin_mail_log.data`）；`sent` 為寄出封數（角色）或登記帳號數（帳號） */
interface AdminMailLogData {
  sourceKey: string;
  title: string;
  target: { kind: MailTargetKind; id: number | null; label: string };
  items: MailItem[];
  sent: number;
  targets: number;
}

/** 附件：道具（存在的 itemId、數量為正整數）或天賦格（T1~T4），至少一個 */
export function parseMailItems(raw: unknown): MailItem[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new AdminError(400, '至少要有一個附件');
  return raw.map((r: { type?: unknown; itemId?: unknown; amount?: unknown; slotTier?: unknown }) => {
    if (r?.type === 'talent_slot') {
      const tier = Number(r.slotTier);
      if (![1, 2, 3, 4].includes(tier)) throw new AdminError(400, '天賦格階級只能是 1~4');
      return { type: 'talent_slot', slotTier: tier as TalentSlotTier };
    }
    if (r?.type === 'item') {
      const itemId = Number(r.itemId);
      const amount = Number(r.amount);
      if (!getItemById(itemId)) throw new AdminError(400, '道具不存在');
      if (!Number.isInteger(amount) || amount < 1) throw new AdminError(400, '數量必須是 1 以上的整數');
      return { type: 'item', itemId, amount };
    }
    throw new AdminError(400, '附件類型只能是道具或天賦格');
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 256 * 1024) throw new AdminError(413, '請求內容過大');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>;
  } catch {
    throw new AdminError(400, '請求不是合法 JSON');
  }
}

export function createAdminHandler(deps: AdminDeps) {
  const routes = buildRoutes(deps);
  const sessions = new AdminSessions();
  const throttle = new LoginThrottle();
  let lastCredential = credentialOf(deps.config());

  return async function handleAdmin(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) return false;

    // 管理頁本身不需要 token：登入表單就在頁面上
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(adminPage(deps.config().serverName, deps.version));
      return true;
    }

    try {
      // 憑證改過（管理介面自己改的設定也算）就作廢既有登入
      const credential = credentialOf(deps.config());
      if (credential !== lastCredential) {
        lastCredential = credential;
        sessions.clear();
      }

      if (url.pathname === '/admin/api/login') {
        const body = await readBody(req);
        const config = deps.config();
        if (!config.adminPassword) throw new AdminError(403, '尚未設定 admin-password，管理介面停用');
        // 登入嘗試限制（§ 97.8）：規則同遊戲登入，計數獨立
        const ip = clientAddress(req, config.trustProxy);
        const locked = throttle.lockedFor(ip);
        if (locked > 0) throw new AdminError(429, `嘗試次數過多，請 ${Math.ceil(locked / 60_000)} 分鐘後再試`);
        if (String(body.username ?? '') !== config.adminUser || String(body.password ?? '') !== config.adminPassword) {
          throttle.recordFailure(ip);
          throw new AdminError(401, '帳號或密碼錯誤');
        }
        throttle.recordSuccess(ip);
        json(res, 200, { token: sessions.issue(), username: config.adminUser });
        return true;
      }

      const route = routes[url.pathname];
      if (!route) throw new AdminError(404, '找不到這個 API');
      authorize(sessions, req);
      await route({ req, res, url });
    } catch (e) {
      const status = e instanceof AdminError ? e.status : 500;
      if (status >= 500) log.error(`admin ${url.pathname} failed`, e);
      json(res, status, { error: (e as Error).message });
    }
    return true;
  };
}

function isInsideDir(dir: string, target: string): boolean {
  const rel = relative(resolve(dir), resolve(dir, target));
  return !rel.startsWith('..') && !isAbsolute(rel);
}

function credentialOf(config: ServerConfig): string {
  return `${config.adminUser}\u0000${config.adminPassword}`;
}

function authorize(sessions: AdminSessions, req: IncomingMessage): void {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new AdminError(401, '請先登入');
  if (!sessions.valid(token)) throw new AdminError(401, '登入已過期');
}

function buildRoutes(deps: AdminDeps): Record<string, (ctx: Ctx) => Promise<void>> {
  const { db, auth, server } = deps;

  const characterRow = (id: number): { row: { id: number; user_id: number; uuid: string; data: string }; char: Character } => {
    const row = db.prepare('SELECT id, user_id, uuid, data FROM characters WHERE id = ?').get(id) as { id: number; user_id: number; uuid: string; data: string } | undefined;
    if (!row) throw new AdminError(404, '找不到這個角色');
    return { row, char: { ...(JSON.parse(row.data) as Character), id: row.id } };
  };

  return {
    // ---------- 狀態總覽 ----------
    '/admin/api/status': async ({ res }) => {
      const config = deps.config();
      let dbBytes = 0;
      try {
        dbBytes = statSync(deps.dbPath).size;
      } catch {
        dbBytes = 0;
      }
      json(res, 200, {
        version: deps.version,
        serverName: config.serverName,
        bind: config.bind,
        port: config.port,
        online: server.onlineCount(),
        connections: server.sessions.size,
        instances: server.world.instances.count(),
        parties: server.world.parties.parties.size,
        maxPlayers: config.maxPlayers,
        dbBytes,
        tick: deps.stats(),
      });
    },

    // ---------- 玩家管理 ----------
    '/admin/api/players': async ({ res }) => {
      const players = [...server.sessions].map(s => {
        const ch = s.game.getState().character;
        return {
          connectionId: s.connectionId,
          userId: s.userId,
          username: s.username,
          remoteAddress: s.clientAddress,
          characterId: ch?.id ?? null,
          characterName: ch?.name ?? null,
          level: ch?.level ?? null,
          regionId: ch?.currentRegion ?? null,
          floor: ch?.currentFloor ?? null,
          instanceKey: s.instance?.key ?? null,
          // 禁言狀態（§ 97.7.2）。只存記憶體，所以直接問 limiter
          mutedUntil: ch?.id ? server.world.chatLimit.mutedUntil(ch.id, Date.now()) : 0,
          partyId: ch?.id ? server.world.parties.partyOf(ch.id)?.id ?? null : null,
        };
      });
      json(res, 200, { players });
    },

    '/admin/api/kick': async ({ req, res }) => {
      const body = await readBody(req);
      const connectionId = Number(body.connectionId);
      const target = [...server.sessions].find(s => s.connectionId === connectionId);
      if (!target) throw new AdminError(404, '找不到這個連線');
      await server.kick(target, String(body.reason ?? '被管理員踢除'));
      json(res, 200, { ok: true });
    },

    '/admin/api/ban': async ({ req, res }) => {
      const body = await readBody(req);
      const userId = Number(body.userId);
      if (!auth.findById(userId)) throw new AdminError(404, '找不到這個帳號');
      const until = body.until === null || body.until === undefined ? null : Number(body.until);
      await auth.ban(userId, until);
      await auth.revokeAllSessions(userId);
      const kicked = await server.kickUser(userId, '此帳號已被封鎖');
      json(res, 200, { ok: true, kicked });
    },

    /** 禁言（§ 97.7.2）。只擋公開頻道，且只存記憶體，server 重啟即清 */
    '/admin/api/mute': async ({ req, res }) => {
      const body = await readBody(req);
      const characterId = Number(body.characterId);
      const minutes = Number(body.minutes);
      if (!Number.isInteger(characterId) || characterId <= 0) throw new AdminError(400, '角色 id 不合法');
      if (!Number.isFinite(minutes) || minutes <= 0) throw new AdminError(400, '禁言時間必須大於 0 分鐘');
      server.world.chatLimit.mute(characterId, Date.now() + minutes * 60_000);
      json(res, 200, { ok: true });
    },

    '/admin/api/unmute': async ({ req, res }) => {
      const body = await readBody(req);
      const characterId = Number(body.characterId);
      if (!Number.isInteger(characterId) || characterId <= 0) throw new AdminError(400, '角色 id 不合法');
      server.world.chatLimit.unmute(characterId);
      json(res, 200, { ok: true });
    },

    '/admin/api/unban': async ({ req, res }) => {
      const body = await readBody(req);
      const userId = Number(body.userId);
      if (!auth.findById(userId)) throw new AdminError(404, '找不到這個帳號');
      await auth.unban(userId);
      json(res, 200, { ok: true });
    },

    // ---------- 帳號管理 ----------
    '/admin/api/users': async ({ res }) => {
      const counts = new Map<number, number>();
      for (const r of db.prepare('SELECT user_id, COUNT(*) AS n FROM characters GROUP BY user_id').all() as { user_id: number; n: number }[]) {
        counts.set(r.user_id, r.n);
      }
      const online = new Set([...server.sessions].map(s => s.userId));
      json(res, 200, {
        users: auth.listUsers().map(u => ({
          id: u.id,
          username: u.username,
          hasPassword: u.hasPassword,
          hasRecoveryCode: u.hasRecoveryCode,
          bannedUntil: u.bannedUntil,
          characters: counts.get(u.id) ?? 0,
          online: online.has(u.id),
        })),
        registration: deps.config().registration,
      });
    },

    /** 發救援碼（§ 97.8）：取代玩家原本的救援碼，明碼只回這一次；玩家用它在登入畫面自行重設密碼 */
    '/admin/api/issue-recovery-code': async ({ req, res }) => {
      const body = await readBody(req);
      const user = auth.findById(Number(body.userId));
      if (!user) throw new AdminError(404, '找不到這個帳號');
      if (!user.hasPassword) throw new AdminError(400, 'host 帳號不使用救援碼');
      json(res, 200, { code: await auth.issueRecoveryCode(user.id) });
    },

    /** 同 IP 放行名單（§ 97.5「同 IP 同時在場」、§ 97.8） */
    '/admin/api/ip-allowlist': async ({ res }) => {
      json(res, 200, { entries: server.ipAllowlist.list() });
    },

    '/admin/api/ip-allowlist/add': async ({ req, res }) => {
      const body = await readBody(req);
      const ip = String(body.ip ?? '').trim();
      if (isIP(ip) === 0) throw new AdminError(400, 'IP 格式不正確');
      await server.ipAllowlist.add(ip, String(body.note ?? '').trim(), Date.now());
      json(res, 200, { ok: true });
    },

    /** 移除後已在遊戲中的帳號不踢除 */
    '/admin/api/ip-allowlist/remove': async ({ req, res }) => {
      const body = await readBody(req);
      const ip = String(body.ip ?? '');
      if (!await server.ipAllowlist.remove(ip)) throw new AdminError(404, '名單上沒有這個 IP');
      json(res, 200, { ok: true });
    },

    // ---------- 角色查詢（唯讀） ----------
    /** `q` 比對角色名稱與帳號（部分符合）；`userId` 只列該帳號的角色 */
    '/admin/api/characters': async ({ res, url }) => {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const userIdParam = url.searchParams.get('userId');
      const userId = userIdParam ? Number(userIdParam) : null;
      const rows = db.prepare(
        'SELECT c.id, c.user_id, c.uuid, c.data, u.username FROM characters c LEFT JOIN users u ON u.id = c.user_id ORDER BY c.id',
      ).all() as { id: number; user_id: number; uuid: string; data: string; username: string | null }[];
      const list = rows.map(r => {
        const c = JSON.parse(r.data) as Character;
        return {
          id: r.id, userId: r.user_id, username: r.username ?? '', uuid: r.uuid,
          name: c.name, className: c.className, level: c.level, regionId: c.currentRegion,
        };
      }).filter(c => (userId === null || c.userId === userId)
        && (!q || c.name.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)));
      json(res, 200, { characters: list });
    },

    '/admin/api/character': async ({ res, url }) => {
      const { row, char } = characterRow(Number(url.searchParams.get('id')));
      const bag = (db.prepare('SELECT item_template_id, data FROM character_bag WHERE character_id = ?').all(row.id) as { item_template_id: number | null; data: string }[])
        .map(b => {
          const data = JSON.parse(b.data) as { itemId?: number; amount?: number };
          return { ...data, itemId: data.itemId ?? b.item_template_id ?? 0, amount: data.amount ?? 1 };
        });
      const equipmentOf = (ownerId: number) => (db.prepare('SELECT id, data FROM equipment_instances WHERE owner_id = ?').all(ownerId) as { id: number; data: string }[])
        .map(e => resolveEquipment({ ...(JSON.parse(e.data) as EquipmentInstance), id: e.id }));
      // 帳號倉庫的 owner_id 是帳號 ID，與角色 ID 同一數值空間
      const equipment = equipmentOf(row.id).filter(e => e.storageType !== 'shared');
      const sharedEquipment = equipmentOf(row.user_id).filter(e => e.inStorage && e.storageType === 'shared');
      const warehouseOf = (where: string, key: number) => (db.prepare(`SELECT data FROM warehouses WHERE ${where} ORDER BY id`).all(key) as { data: string }[])
        .map(w => JSON.parse(w.data) as WarehouseEntry)
        .filter(w => w.type !== 'equipment' && w.itemTemplateId != null)
        .map(w => ({ itemId: w.itemTemplateId!, amount: w.amount }));
      const personalWarehouse = warehouseOf("character_id = ? AND storage_type = 'personal'", row.id);
      const sharedWarehouse = warehouseOf("user_id = ? AND storage_type = 'shared'", row.user_id);
      const warehouseGold = (db.prepare('SELECT amount FROM warehouse_gold WHERE user_id = ?').get(row.user_id) as { amount: number } | undefined)?.amount ?? 0;
      const equipmentById = new Map(equipment.map(e => [e.id!, e]));
      const auctionListings = (db.prepare('SELECT * FROM auction_listings WHERE seller_character_id = ? ORDER BY id').all(row.id) as Record<string, unknown>[])
        .map(r => listingFromRow(r, equipmentById))
        .filter((l): l is AuctionListing => l !== null);
      const prefRow = db.prepare('SELECT data FROM character_prefs WHERE character_id = ?').get(row.id) as { data: string } | undefined;
      const prefs = prefRow ? JSON.parse(prefRow.data) as TalentPrefs & { statistics?: Record<string, number>; quickSlots?: unknown } : {};
      const talentSlots = (db.prepare('SELECT id, data FROM talent_slots WHERE character_id = ?').all(row.id) as { id: number; data: string }[])
        .map(t => normalizeTalentSlotRecord({ ...(JSON.parse(t.data) as TalentSlotRecord), id: t.id }, DEFAULT_TEMPLATE_ID));
      const statistics = normalizeStatistics(prefs.statistics);
      json(res, 200, {
        /** 彈出視窗的顯示用：中文名稱與詞綴文字，裝備中的排前面 */
        view: {
          className: CLASS_NAMES_ZH[char.className] ?? char.className,
          appearanceSvg: appearanceSvg(char.appearance),
          items: buildItemCells({
            equipment, bag, personalItems: personalWarehouse,
            sharedEquipment, sharedItems: sharedWarehouse, sharedGold: warehouseGold, auction: auctionListings,
          }),
          star: buildStarView(char),
          combat: buildCombatView(char, equipment, bag, prefs.quickSlots),
          talent: buildTalentView(talentSlots, prefs),
          statistics: (Object.keys(statistics) as (keyof typeof statistics)[])
            .map(k => ({ label: LEADERBOARD_LABELS[k as LeaderboardField] ?? k, value: statistics[k] })),
        },
        character: {
          id: row.id, uuid: row.uuid, userId: row.user_id, username: auth.findById(row.user_id)?.username ?? null,
          name: char.name, className: char.className, level: char.level, exp: char.exp,
          gold: char.gold, regionId: char.currentRegion, floor: char.currentFloor,
          createdAt: char.createdAt, lastSeenAt: char.lastSeenAt ?? null,
        },
        bag,
        equipment,
        personalWarehouse,
        sharedEquipment,
        sharedWarehouse,
        warehouseGold,
        auctionListings,
        talentSlots,
        statistics,
      });
    },

    // ---------- 信箱補償（`52-mailbox.md` § 52.2.6） ----------
    '/admin/api/items': async ({ res }) => {
      json(res, 200, { items: ITEM_DEFINITIONS.map(i => ({ id: i.id, name: i.name, category: i.category })) });
    },

    '/admin/api/mail-history': async ({ res }) => {
      const rows = db.prepare('SELECT id, created_at, data FROM admin_mail_log ORDER BY id DESC').all() as { id: number; created_at: number; data: string }[];
      json(res, 200, { entries: rows.map(r => ({ id: r.id, createdAt: r.created_at, ...(JSON.parse(r.data) as AdminMailLogData) })) });
    },

    '/admin/api/send-mail': async ({ req, res }) => {
      const body = await readBody(req);
      const title = String(body.title ?? '').trim();
      const sourceKey = String(body.sourceKey ?? '').trim();
      if (!title) throw new AdminError(400, '標題不可為空');
      if (!sourceKey) throw new AdminError(400, '補償代號不可為空');
      const items = parseMailItems(body.items);
      const target = (body.target ?? {}) as { kind?: unknown; id?: unknown };
      const kind = target.kind as MailTargetKind;
      if (!MAIL_TARGET_KINDS.includes(kind)) throw new AdminError(400, '發送對象不正確');
      const gate = writeGateOf(db);
      const now = Date.now();
      let sent: number;
      let targets: number;
      let label: string;

      if (kind === 'all' || kind === 'character') {
        let ids: number[];
        if (kind === 'character') {
          const { row, char } = characterRow(Number(target.id));
          ids = [row.id];
          label = `${char.name}（#${row.id}）`;
        } else {
          ids = (db.prepare('SELECT id FROM characters ORDER BY id').all() as { id: number }[]).map(r => r.id);
          label = '全部角色';
        }
        if (ids.length === 0) throw new AdminError(404, '沒有可發送的角色');
        // 寄送紀錄記在角色的 `sentMailKeys`，與寄信同一個交易（§ 52.2.4.2）
        const read = db.prepare('SELECT data FROM characters WHERE id = ?');
        const write = db.prepare('UPDATE characters SET data = ? WHERE id = ?');
        const insert = db.prepare('INSERT OR IGNORE INTO mailbox (character_id, source_key, data) VALUES (?, ?, ?)');
        sent = await gate.atomic(() => {
          let count = 0;
          for (const characterId of ids) {
            const char = JSON.parse((read.get(characterId) as { data: string }).data) as Character;
            if (char.sentMailKeys?.[sourceKey]) continue;
            const mail: Mail = { characterId, sourceKey, title, items, createdAt: now, claimedAt: null };
            count += Number(insert.run(characterId, sourceKey, JSON.stringify(mail)).changes);
            write.run(JSON.stringify({ ...char, sentMailKeys: { ...char.sentMailKeys, [sourceKey]: true } }), characterId);
          }
          return count;
        });
        targets = ids.length;
        // 在線的收件者要立刻看到信：refresh 會經 patch 鏡像回 client
        for (const session of server.sessions) {
          const id = session.game.getState().character?.id;
          if (id && ids.includes(id)) void session.mailbox.getState().refresh();
        }
      } else {
        let userIds: number[];
        if (kind === 'account') {
          const user = auth.listUsers().find(u => u.id === Number(target.id));
          if (!user) throw new AdminError(404, '帳號不存在');
          userIds = [user.id];
          label = user.username;
        } else {
          userIds = auth.listUsers().map(u => u.id);
          label = '全部帳號';
        }
        if (userIds.length === 0) throw new AdminError(404, '沒有可發送的帳號');
        // 寄送紀錄記在帳號（`admin_account_mail_keys`，換季清空），與登記待寄同一個交易
        const hasKey = db.prepare('SELECT 1 AS hit FROM admin_account_mail_keys WHERE user_id = ? AND key = ?');
        const addKey = db.prepare('INSERT INTO admin_account_mail_keys (user_id, key, sent_at) VALUES (?, ?, ?)');
        const addPending = db.prepare('INSERT OR IGNORE INTO pending_account_mail (user_id, source_key, data) VALUES (?, ?, ?)');
        const registered: number[] = await gate.atomic(() => {
          const out: number[] = [];
          for (const userId of userIds) {
            if (hasKey.get(userId, sourceKey)) continue;
            const pending: PendingAccountMail = { userId, sourceKey, title, items, createdAt: now };
            addPending.run(userId, sourceKey, JSON.stringify(pending));
            addKey.run(userId, sourceKey, now);
            out.push(userId);
          }
          return out;
        });
        sent = registered.length;
        targets = userIds.length;
        // 帳號在線時直接寄給目前的角色
        for (const session of server.sessions) {
          const character = session.game.getState().character;
          if (!character?.id || !registered.includes(character.userId)) continue;
          await deliverPendingAccountMail(character.id, session.repo);
          void session.mailbox.getState().refresh();
        }
      }

      const entry: AdminMailLogData = { sourceKey, title, target: { kind, id: kind === 'account' || kind === 'character' ? Number(target.id) : null, label }, items, sent, targets };
      await gate.atomic(() => db.prepare('INSERT INTO admin_mail_log (created_at, data) VALUES (?, ?)').run(now, JSON.stringify(entry)));
      json(res, 200, { ok: true, kind, sent, targets });
    },

    // ---------- 備份 ----------
    '/admin/api/backup': async ({ res }) => {
      const dir = deps.config().backupDir;
      mkdirSync(dir, { recursive: true });
      // WAL checkpoint 後複製，不停服（§ 97.8 操作規則）
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = join(dir, `mayana-${stamp}.sqlite`);
      copyFileSync(deps.dbPath, file);
      restrictFile(file);
      json(res, 200, { ok: true, file, bytes: statSync(file).size });
    },

    /**
     * 關服倒數（§ 97.8）：先給玩家 `SHUTDOWN_COUNTDOWN_SECONDS` 秒把自己處理好，
     * 倒數期間拒新連線並持續廣播，時間到才送 SIGTERM 走原本的 graceful shutdown。
     * **不可取消**，所以重複按只會回報剩幾秒。
     */
    '/admin/api/shutdown': async ({ res }) => {
      log.info(`管理介面要求 graceful shutdown（${SHUTDOWN_COUNTDOWN_SECONDS} 秒後）`);
      deps.server.beginShutdown(
        SHUTDOWN_COUNTDOWN_SECONDS,
        SHUTDOWN_ANNOUNCE_AT,
        () => process.kill(process.pid, 'SIGTERM'),
      );
      json(res, 200, { ok: true, seconds: SHUTDOWN_COUNTDOWN_SECONDS });
    },

    // ---------- 設定（`server.properties`） ----------
    '/admin/api/config': async ({ res }) => {
      const config = deps.config();
      json(res, 200, {
        keys: CONFIG_SPECS.map(s => ({
          key: s.key,
          timing: s.timing,
          value: s.format(config[s.field] as never),
        })),
      });
    },

    '/admin/api/config/save': async ({ req, res }) => {
      const body = await readBody(req);
      const entries = new Map<string, string>();
      const incoming = (body.values ?? {}) as Record<string, unknown>;
      for (const spec of CONFIG_SPECS) {
        const raw = incoming[spec.key];
        entries.set(spec.key, raw === undefined ? spec.format(deps.config()[spec.field] as never) : String(raw));
      }
      let next: ServerConfig;
      try {
        next = buildConfig(entries, deps.dataDir).config;
      } catch (e) {
        throw new AdminError(400, (e as Error).message);
      }
      const previous = deps.config();
      // 經管理介面改備份目錄，只能指向資料目錄底下（§ 97.8）；既有設定不受影響
      if (next.backupDir !== previous.backupDir && !isInsideDir(deps.dataDir, next.backupDir)) {
        throw new AdminError(400, 'backup-dir 必須在資料目錄底下');
      }
      saveConfig(deps.dataDir, next);
      deps.setConfig(next);
      // `restart` 的鍵改了要標示需重啟（§ 97.8 設定頁）
      const needsRestart = CONFIG_SPECS
        .filter(s => s.timing === 'restart' && s.format(previous[s.field] as never) !== s.format(next[s.field] as never))
        .map(s => s.key);
      json(res, 200, { ok: true, needsRestart });
    },
  };
}
