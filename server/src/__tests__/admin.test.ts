import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { adminPage } from '../adminPage';
import { getCachedTemplates, loadTemplateCache } from '../../../client/src/systems/templateSync';
import { getItemById } from '../../../client/src/models/items';
import { CLASS_BASE_ATTRIBUTES } from '../../../client/src/models/character';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, migrate, DB_FILE } from '../db/sqlite';
import { SqliteRepository } from '../db/sqliteRepository';
import { AuthService } from '../auth';
import { createAdminHandler } from '../admin';
import { GameServer } from '../ws';
import { buildConfig, type ServerConfig } from '../config';
import { defaultSession } from '../../../client/src/stores/session';
import { createPlayerSession } from '../playerSession';
import { deliverPendingAccountMail } from '../../../client/src/systems/mailbox';

/** 存檔一定有的素質欄位（能力值計算用） */
const KNIGHT_ATTRS = { baseAttributes: CLASS_BASE_ATTRIBUTES.knight, bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 }, skills: [] };

/** 管理介面 API（`97-selfhosted-server.md` § 97.8） */

interface Reply { status: number; body: any }

function fakeReq(method: string, token: string | null, body?: unknown, remoteAddress = '10.0.0.1'): IncomingMessage {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const req = {
    method,
    socket: { remoteAddress },
    headers: token ? { authorization: `Bearer ${token}` } : {},
    async *[Symbol.asyncIterator]() {
      for (const c of chunks) yield c;
    },
  };
  return req as unknown as IncomingMessage;
}

function fakeRes(): { res: ServerResponse; reply: Reply } {
  const reply: Reply = { status: 0, body: null };
  const res = {
    writeHead(status: number) { reply.status = status; return this; },
    end(payload?: string) {
      // 管理頁回的是 HTML，其餘 API 一律 JSON
      if (!payload) { reply.body = null; return; }
      reply.body = payload.startsWith('{') ? JSON.parse(payload) : payload;
    },
  };
  return { res: res as unknown as ServerResponse, reply };
}

describe('管理介面 API', () => {
  let db: DatabaseSync;
  let auth: AuthService;
  let server: GameServer;
  let handler: ReturnType<typeof createAdminHandler>;
  let config: ServerConfig;
  let dataDir: string;
  let token: string;

  async function call(path: string, opts: { token?: string | null; body?: unknown; method?: string; remoteAddress?: string } = {}): Promise<Reply> {
    const { res, reply } = fakeRes();
    const authToken = opts.token === undefined ? token : opts.token;
    const handled = await handler(fakeReq(opts.method ?? (opts.body ? 'POST' : 'GET'), authToken, opts.body, opts.remoteAddress), res, new URL(`http://x${path}`));
    expect(handled).toBe(true);
    return reply;
  }

  beforeEach(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'mayana-admin-'));
    db = openDatabase(join(dataDir, DB_FILE));
    migrate(db);
    const repo = new SqliteRepository(db);
    defaultSession.repo = repo;
    auth = new AuthService(db);
    config = { ...buildConfig(new Map(), dataDir).config, adminUser: 'ops', adminPassword: 'opspw123' };
    await auth.ensureHost('host');
    server = new GameServer({ repo, auth, config: () => config, version: 'test', hostUsername: 'host', mode: 'open', leaderboard: () => ({ top: 20, count: 0, fields: [], rows: [] }) });
    handler = createAdminHandler({
      db, dataDir, dbPath: join(dataDir, DB_FILE), auth, server,
      stats: () => ({ samples: 1, avgMs: 0.5, p99Ms: 1, overruns: 0, lastMs: 0.5 }),
      config: () => config,
      setConfig: next => { config = next; },
      version: 'test',
    });
    const login = await call('/admin/api/login', { token: null, body: { username: 'ops', password: 'opspw123' } });
    token = login.body.token;
  });

  it('不是 /admin 的路徑不接手', async () => {
    const { res } = fakeRes();
    expect(await handler(fakeReq('GET', null), res, new URL('http://x/api/version'))).toBe(false);
  });

  it('管理頁本身不需要 token；API 一律要管理員憑證', async () => {
    const { res, reply } = fakeRes();
    await handler(fakeReq('GET', null), res, new URL('http://x/admin'));
    expect(reply.status).toBe(200);
    expect(String(reply.body)).toContain('管理介面');
    expect(await call('/admin/api/status', { token: null })).toMatchObject({ status: 401 });

    // 遊戲帳號不是管理員：帳號密碼對也登不進管理介面（§ 97.8）
    const player = await auth.register('player', 'playerpw');
    const playerToken = await auth.issueSession(player.id);
    expect(await call('/admin/api/status', { token: playerToken })).toMatchObject({ status: 401 });
    expect((await call('/admin/api/login', { token: null, body: { username: 'player', password: 'playerpw' } })).status).toBe(401);
  });

  it('管理介面登入同 IP 失敗 5 次鎖定，正確密碼也被拒；其他 IP 不受影響（§ 97.8）', async () => {
    const wrong = { token: null, body: { username: 'ops', password: 'nope' }, remoteAddress: '6.6.6.6' };
    for (let i = 0; i < 5; i++) expect((await call('/admin/api/login', wrong)).status).toBe(401);
    expect((await call('/admin/api/login', { ...wrong, body: { username: 'ops', password: 'opspw123' } })).status).toBe(429);
    expect((await call('/admin/api/login', { token: null, body: { username: 'ops', password: 'opspw123' }, remoteAddress: '7.7.7.7' })).status).toBe(200);
  });

  it('admin-password 留空時管理介面停用', async () => {
    config = { ...config, adminPassword: '' };
    expect((await call('/admin/api/login', { token: null, body: { username: 'ops', password: '' } })).status).toBe(403);
  });

  it('設定檔的憑證改掉，既有的管理登入立刻失效', async () => {
    expect((await call('/admin/api/status')).status).toBe(200);
    config = { ...config, adminPassword: 'rotated456' };
    expect((await call('/admin/api/status')).status).toBe(401);
  });

  it('狀態總覽帶 tick 耗時、連線數與 SQLite 檔大小', async () => {
    const reply = await call('/admin/api/status');
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ version: 'test', online: 0, connections: 0, instances: 0, bind: '0.0.0.0' });
    expect(reply.body.tick.avgMs).toBe(0.5);
    expect(reply.body.dbBytes).toBeGreaterThan(0);
  });

  it('玩家列表與踢除連線', async () => {
    const session = createPlayerSession(new SqliteRepository(db), '127.0.0.1', () => {});
    let closed = '';
    session.close = (_code, reason) => { closed = reason; };
    session.userId = 1;
    session.username = 'host';
    server.sessions.add(session);

    const list = await call('/admin/api/players');
    expect(list.body.players).toHaveLength(1);
    expect(list.body.players[0].username).toBe('host');

    const kick = await call('/admin/api/kick', { body: { connectionId: session.connectionId, reason: '測試' } });
    expect(kick.status).toBe(200);
    expect(closed).toBe('測試');
    expect((await call('/admin/api/kick', { body: { connectionId: 999 } })).status).toBe(404);
  });

  it('封鎖帳號會作廢 session 並解除封鎖', async () => {
    const user = await auth.register('bad', 'badpw123');
    const userToken = await auth.issueSession(user.id);
    expect(await call('/admin/api/ban', { body: { userId: user.id } })).toMatchObject({ status: 200 });
    expect(auth.findById(user.id)!.bannedUntil).not.toBeNull();
    expect(auth.resolveSession(userToken)).toBeNull();
    await call('/admin/api/unban', { body: { userId: user.id } });
    expect(auth.findById(user.id)!.bannedUntil).toBeNull();
  });

  it('帳號列表與發救援碼：舊碼失效，玩家用新碼自行重設密碼（§ 97.8）', async () => {
    const user = await auth.register('someone', 'oldpw123');
    const oldCode = await auth.issueRecoveryCode(user.id);
    const users = await call('/admin/api/users');
    expect(users.body.users.map((u: any) => u.username)).toEqual(['host', 'someone']);
    expect(users.body.users.find((u: any) => u.username === 'someone').hasRecoveryCode).toBe(true);
    expect(users.body.registration).toBe('open');

    const issued = await call('/admin/api/issue-recovery-code', { body: { userId: user.id } });
    expect(issued.status).toBe(200);
    expect(issued.body.code).toMatch(new RegExp(`^${user.id}-`));
    await expect(auth.recover(oldCode, 'newpw12345')).rejects.toMatchObject({ code: 'invalid_recovery_code' });
    await auth.recover(issued.body.code, 'newpw12345');
    await expect(auth.login('someone', 'newpw12345')).resolves.toMatchObject({ username: 'someone' });

    expect((await call('/admin/api/set-password', { body: { userId: user.id, password: 'newpw67890' } })).status).toBe(404);
  });

  it('host 帳號不發救援碼；不存在的帳號回 404', async () => {
    const host = auth.findByUsername('host')!;
    expect((await call('/admin/api/issue-recovery-code', { body: { userId: host.id } })).status).toBe(400);
    expect((await call('/admin/api/issue-recovery-code', { body: { userId: 999 } })).status).toBe(404);
  });

  it('同 IP 放行名單：新增、重複新增只更新備註、移除；IP 格式不對回 400（§ 97.8）', async () => {
    expect((await call('/admin/api/ip-allowlist/add', { body: { ip: '203.0.113.24', note: '宿舍' } })).status).toBe(200);
    expect((await call('/admin/api/ip-allowlist/add', { body: { ip: '::ffff:203.0.113.25' } })).status).toBe(200);
    expect((await call('/admin/api/ip-allowlist/add', { body: { ip: '203.0.113.24', note: '宿舍 3 人' } })).status).toBe(200);
    expect((await call('/admin/api/ip-allowlist/add', { body: { ip: '203.0.113.0/24' } })).status).toBe(400);
    expect((await call('/admin/api/ip-allowlist/add', { body: { ip: '' } })).status).toBe(400);

    const list = (await call('/admin/api/ip-allowlist')).body.entries;
    expect(list.map((e: { ip: string; note: string }) => [e.ip, e.note])).toEqual([['203.0.113.24', '宿舍 3 人'], ['::ffff:203.0.113.25', '']]);
    expect(server.ipAllowlist.has('203.0.113.24')).toBe(true);

    expect((await call('/admin/api/ip-allowlist/remove', { body: { ip: '203.0.113.24' } })).status).toBe(200);
    expect((await call('/admin/api/ip-allowlist/remove', { body: { ip: '203.0.113.24' } })).status).toBe(404);
    expect(server.ipAllowlist.has('203.0.113.24')).toBe(false);
  });

  it('角色查詢是唯讀的：列表、搜尋、明細', async () => {
    db.prepare('INSERT INTO characters (user_id, uuid, name_key, data) VALUES (?, ?, ?, ?)')
      .run(1, 'uuid-1', '測試角', JSON.stringify({ name: '測試角', className: 'knight', level: 7, gold: 123, currentRegion: 'dawn-plains', createdAt: 1, ...KNIGHT_ATTRS, skills: [{ id: 'shield-bash' }] }));
    const id = Number((db.prepare('SELECT id FROM characters').get() as { id: number }).id);
    db.prepare('INSERT INTO character_prefs (character_id, data) VALUES (?, ?)')
      .run(id, JSON.stringify({
        statistics: { monstersKilled: 42 },
        quickSlots: [{ kind: 'potion', potionType: 'red' }, { kind: 'skill', skillId: 'shield-bash' }],
        scriptTemplates: [{ id: 'default', name: '預設', emergencyRetreat: { enabled: true, hpThreshold: 15, action: 'flee_town' } }],
        activeTemplateId: 'default',
      }));
    db.prepare('INSERT INTO talent_slots (character_id, data) VALUES (?, ?)').run(id, JSON.stringify({
      characterId: id, tier: 1, assignedType: 'persistent', templateId: 'default', order: 0, enabled: true,
      conditions: [{ ruleId: 'hp_below', params: { value: 30 } }], action: { ruleId: 'potion', params: { potionType: 'red' } },
    }));

    const list = await call('/admin/api/characters');
    expect(list.body.characters[0]).toMatchObject({ name: '測試角', level: 7, userId: 1, username: 'host' });
    expect(list.body.characters[0]).not.toHaveProperty('gold');
    expect((await call('/admin/api/characters?q=不存在')).body.characters).toEqual([]);

    db.prepare('INSERT INTO equipment_instances (owner_id, data) VALUES (?, ?)')
      .run(id, JSON.stringify({ name: '長劍', slot: 'rightHand', enhancement: 3, equipped: true, quality: 0, affixes: [{ type: 'attack_power', tier: 1, value: 5 }] }));
    db.prepare('INSERT INTO character_bag (character_id, item_template_id, data) VALUES (?, ?, ?)')
      .run(id, 1, JSON.stringify({ name: '紅色藥水', itemTemplateId: 1, amount: 12 }));

    const detail = await call(`/admin/api/character?id=${id}`);
    expect(detail.body.character.name).toBe('測試角');
    expect(detail.body.character).toMatchObject({ username: 'host', gold: 123 });
    expect(detail.body.statistics.monstersKilled).toBe(42);
    expect(detail.body.view.className).toBe('騎士');
    expect(detail.body.view.appearanceSvg).toMatch(/^<svg [^>]*viewBox="[-\d. ]+">.*<path /);
    const { items } = detail.body.view;
    expect(items.equipped[0]).toMatchObject({ name: '長劍', place: '右手', enhancement: 3 });
    const tip = items.equipped[0].tip as { cls?: string; parts: { text: string }[] }[];
    expect(tip[0]).toEqual({ cls: 'equipped', parts: [{ text: '裝備中（右手）' }] });
    expect(tip.filter(l => l.cls?.startsWith('affix tier-1'))).toHaveLength(1);
    expect(items.bag).toEqual([expect.objectContaining({ name: getItemById(1)!.name, amount: 12 })]);
    expect(items.bag[0].tip).toContainEqual({ cls: 'count', parts: [{ text: '數量: 12' }] });
    for (const cell of [...items.equipped, ...items.bag]) expect(items.icons[cell.icon]).toMatch(/^<svg/);
    expect(detail.body.view.statistics).toContainEqual({ label: '殺敵數', value: 42 });
    expect(detail.body.view.star).toMatchObject({ unlocked: false, used: 0, total: 0 });
    expect(detail.body.view.star.boards.map((b: any) => b.title)).toEqual(['共通盤', '騎士職業盤']);
    expect(detail.body.view.star.boards[0].svg).toMatch(/^<svg /);
    const { combat, talent } = detail.body.view;
    expect(combat.stats.map((g: { title: string }) => g.title)).toEqual(['基礎屬性', '攻擊', '防禦', '爆擊', '回復', '掉落', '負重']);
    expect(combat.maxHp).toBeGreaterThan(0);
    expect(combat.skills).toEqual([expect.objectContaining({ name: '盾擊' })]);
    expect(combat.icons[combat.skills[0].icon]).toMatch(/^<svg/);
    expect(combat.quickSlots.slice(0, 3).map((q: { name: string | null }) => q.name)).toEqual([getItemById(1)!.name, '盾擊', null]);
    expect(talent.templates[0]).toMatchObject({ name: '預設', active: true, retreat: 'HP 低於 15% → 回城（任意卷軸）' });
    expect(talent.templates[0].types[0].slots).toHaveLength(1);
    expect(detail.body.talentSlots).toHaveLength(1);
    expect((await call('/admin/api/character?id=999')).status).toBe(404);
  });

  it('角色查詢的帳號對應：搜尋比對角色名稱與帳號，userId 只列該帳號的角色', async () => {
    const player = await auth.register('alice', 'alicepw1');
    const insert = db.prepare('INSERT INTO characters (user_id, uuid, name_key, data) VALUES (?, ?, ?, ?)');
    for (const [userId, name] of [[1, '主機角'], [player.id, '愛麗絲一號'], [player.id, '愛麗絲二號']] as const) {
      insert.run(userId, `uuid-${name}`, name, JSON.stringify({ name, className: 'knight', level: 1, gold: 0, currentRegion: 'dawn-plains', createdAt: 1 }));
    }
    const names = async (query: string) =>
      (await call(`/admin/api/characters${query}`)).body.characters.map((c: { name: string }) => c.name);

    expect(await names('?q=ALI')).toEqual(['愛麗絲一號', '愛麗絲二號']);
    expect(await names('?q=主機')).toEqual(['主機角']);
    expect(await names(`?userId=${player.id}`)).toEqual(['愛麗絲一號', '愛麗絲二號']);
    expect(await names(`?userId=${player.id}&q=二號`)).toEqual(['愛麗絲二號']);
    expect(await names('?userId=999')).toEqual([]);
    expect((await call('/admin/api/users')).body.users.find((u: { id: number }) => u.id === player.id).characters).toBe(2);
  });

  it('角色查詢的物品格：存檔只有 templateId，名稱與部位依模板補上；裝備中、背包、個人倉庫、帳號倉庫、拍賣中分開', async () => {
    await loadTemplateCache();
    const weapon = getCachedTemplates().find(t => t.slot === 'rightHand')!;
    const helmet = getCachedTemplates().find(t => t.slot === 'helmet')!;
    const insertChar = db.prepare('INSERT INTO characters (user_id, uuid, name_key, data) VALUES (?, ?, ?, ?)');
    const charData = (name: string) => JSON.stringify({ name, className: 'knight', level: 1, gold: 0, currentRegion: 'dawn-plains', createdAt: 1, ...KNIGHT_ATTRS });
    insertChar.run(1, 'uuid-1', '佔位', charData('佔位'));
    insertChar.run(1, 'uuid-2', '查裝備', charData('查裝備'));
    const id = Number((db.prepare('SELECT id FROM characters WHERE uuid = ?').get('uuid-2') as { id: number }).id);
    expect(id).not.toBe(1);
    const insert = db.prepare('INSERT INTO equipment_instances (owner_id, data) VALUES (?, ?)');
    const gear = (ownerId: number, templateId: number, extra: object) =>
      Number(insert.run(ownerId, JSON.stringify({ templateId, quality: 0, enhancement: 0, affixes: [], equipped: false, ...extra })).lastInsertRowid);
    gear(id, weapon.id!, { equipped: true });
    gear(id, helmet.id!, {});
    gear(id, helmet.id!, { inStorage: true, storageType: 'personal' });
    gear(id, helmet.id!, { inStorage: true, storageType: 'mail' });
    // owner_id 與角色 ID 相同的帳號，其帳號倉庫不算這個角色的
    gear(id, weapon.id!, { inStorage: true, storageType: 'shared' });
    gear(1, helmet.id!, { inStorage: true, storageType: 'shared' });
    const listed = gear(id, weapon.id!, { inStorage: true, storageType: 'auction' });
    const insertWarehouse = db.prepare('INSERT INTO warehouses (user_id, character_id, storage_type, data) VALUES (?, ?, ?, ?)');
    insertWarehouse.run(1, id, 'personal', JSON.stringify({ userId: 1, characterId: id, name: '', type: 'material', itemTemplateId: 1, amount: 5, storageType: 'personal' }));
    insertWarehouse.run(1, null, 'shared', JSON.stringify({ userId: 1, name: '', type: 'material', itemTemplateId: 2, amount: 7, storageType: 'shared' }));
    db.prepare('INSERT INTO warehouse_gold (user_id, amount) VALUES (?, ?)').run(1, 12345);
    const insertListing = db.prepare(`INSERT INTO auction_listings
      (seller_character_id, seller_name, kind, equipment_instance_id, item_id, amount, price_kind, price_gold, price_item_id, price_amount, created_at)
      VALUES (?, '查裝備', ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insertListing.run(id, 'equipment', listed, null, 1, 'gold', 5000, null, null, 1);
    insertListing.run(id, 'item', null, 1, 3, 'item', null, 2, 4, 1);

    const detail = (await call(`/admin/api/character?id=${id}`)).body;
    const { items } = detail.view;
    const placed = (list: { name: string; place: string; amount?: number }[]) => list.map(e => [e.name, e.place, e.amount ?? 1]);
    expect(placed(items.equipped)).toEqual([[weapon.name, '右手', 1]]);
    expect(placed(items.bag)).toEqual([[helmet.name, '背包', 1]]);
    expect(placed(items.personal)).toEqual([[helmet.name, '個人倉庫', 1], [getItemById(1)!.name, '個人倉庫', 5]]);
    expect(placed(items.shared)).toEqual([[helmet.name, '帳號倉庫', 1], [getItemById(2)!.name, '帳號倉庫', 7]]);
    expect(items.sharedGold).toBe(12345);
    expect(placed(items.auction)).toEqual([[weapon.name, '拍賣中', 1], [getItemById(1)!.name, '拍賣中', 3]]);
    expect(items.auction[0].tip).toContainEqual({ cls: 'tip-stat', parts: [{ text: '售價: 5,000 金幣' }] });
    expect(items.auction[1].tip).toContainEqual({ cls: 'tip-stat', parts: [{ text: `售價: ${getItemById(2)!.name} ×4` }] });
    for (const cell of [...items.personal, ...items.shared, ...items.auction]) expect(items.icons[cell.icon]).toMatch(/^<svg/);
    expect(detail.auctionListings).toHaveLength(2);
  });

  describe('信箱補償（52-mailbox.md § 52.2.6）', () => {
    const mailRows = () => (db.prepare('SELECT character_id, source_key, data FROM mailbox ORDER BY id').all() as { character_id: number; source_key: string; data: string }[])
      .map(r => ({ characterId: r.character_id, sourceKey: r.source_key, items: JSON.parse(r.data).items }));
    const addChar = (userId: number, name: string): number => Number(db.prepare('INSERT INTO characters (user_id, uuid, name_key, data) VALUES (?, ?, ?, ?)')
      .run(userId, `uuid-${name}`, name.toLowerCase(), JSON.stringify({ userId, name, className: 'knight', level: 1, gold: 0, currentRegion: 'neutral-town', createdAt: 1 })).lastInsertRowid);
    const potion = { type: 'item', itemId: 1, amount: 20 };
    const send = (sourceKey: string, target: unknown, items: unknown[] = [potion]) =>
      call('/admin/api/send-mail', { body: { title: '補償', sourceKey, target, items } });

    it('道具清單：全部道具的 id、名稱、分類', async () => {
      const reply = await call('/admin/api/items');
      expect(reply.body.items[0]).toEqual({ id: 1, name: getItemById(1)!.name, category: getItemById(1)!.category });
      expect(reply.body.items.length).toBeGreaterThan(100);
    });

    it('全部角色：多個附件各寄一封；同代號再發跳過', async () => {
      const a = addChar(1, 'A');
      const b = addChar(1, 'B');
      const items = [potion, { type: 'talent_slot', slotTier: 2 }];
      expect((await send('comp-1', { kind: 'all' }, items)).body).toMatchObject({ kind: 'all', sent: 2, targets: 2 });
      expect((await send('comp-1', { kind: 'all' }, items)).body.sent).toBe(0);
      expect(mailRows()).toEqual([
        { characterId: a, sourceKey: 'comp-1', items },
        { characterId: b, sourceKey: 'comp-1', items },
      ]);
    });

    it('指定角色：只寄那一隻；角色不存在回 404', async () => {
      addChar(1, 'A');
      const b = addChar(1, 'B');
      expect((await send('comp-2', { kind: 'character', id: b })).body).toMatchObject({ sent: 1, targets: 1 });
      expect(mailRows().map(m => m.characterId)).toEqual([b]);
      expect((await send('comp-2', { kind: 'character', id: 999 })).status).toBe(404);
    });

    it('寄送紀錄記在角色：信刪掉後同代號不會重發', async () => {
      const a = addChar(1, 'A');
      await send('comp-3', { kind: 'character', id: a });
      expect(JSON.parse((db.prepare('SELECT data FROM characters WHERE id = ?').get(a) as { data: string }).data).sentMailKeys).toEqual({ 'comp-3': true });
      db.prepare('DELETE FROM mailbox').run();
      expect((await send('comp-3', { kind: 'all' })).body.sent).toBe(0);
      expect(mailRows()).toHaveLength(0);
    });

    it('指定帳號：登記待寄，該帳號下次進遊戲的角色收到；同帳號其他角色不再收到', async () => {
      const user = await auth.register('acc', 'accpw123');
      const first = addChar(user.id, 'First');
      const second = addChar(user.id, 'Second');
      expect((await send('acc-1', { kind: 'account', id: user.id })).body).toMatchObject({ kind: 'account', sent: 1, targets: 1 });
      expect(mailRows()).toHaveLength(0);

      expect(await deliverPendingAccountMail(second)).toBe(1);
      expect(await deliverPendingAccountMail(first)).toBe(0);
      expect(mailRows()).toEqual([{ characterId: second, sourceKey: 'acc-1', items: [potion] }]);
      expect((await send('acc-1', { kind: 'account', id: user.id })).body.sent).toBe(0);
      expect((await send('acc-1', { kind: 'account', id: 999 })).status).toBe(404);
    });

    it('帳號寄送紀錄另存 admin_account_mail_keys，不寫帳號獎勵的 account_mail_keys', async () => {
      const user = await auth.register('acc', 'accpw123');
      await send('acc-2', { kind: 'account', id: user.id });
      expect(db.prepare('SELECT user_id, key FROM admin_account_mail_keys').all()).toEqual([{ user_id: user.id, key: 'acc-2' }]);
      expect((db.prepare('SELECT COUNT(*) AS n FROM account_mail_keys').get() as { n: number }).n).toBe(0);
    });

    it('全部帳號：發送當下的每個帳號各登記一次', async () => {
      await auth.register('acc', 'accpw123');
      const users = auth.listUsers().length;
      expect((await send('acc-all', { kind: 'allAccounts' })).body).toMatchObject({ sent: users, targets: users });
      expect((db.prepare('SELECT COUNT(*) AS n FROM pending_account_mail').get() as { n: number }).n).toBe(users);
      expect((await send('acc-all', { kind: 'allAccounts' })).body.sent).toBe(0);
    });

    it('帳號在線：直接寄給目前的角色，不留待寄', async () => {
      const user = await auth.register('acc', 'accpw123');
      const id = addChar(user.id, 'Online');
      const session = createPlayerSession(new SqliteRepository(db), '127.0.0.1', () => {});
      session.userId = user.id;
      session.game.setState({ character: { ...(await defaultSession.repo.getCharacter(id))!, id } });
      server.sessions.add(session);

      await send('acc-online', { kind: 'account', id: user.id });
      expect(mailRows()).toEqual([{ characterId: id, sourceKey: 'acc-online', items: [potion] }]);
      expect((db.prepare('SELECT COUNT(*) AS n FROM pending_account_mail').get() as { n: number }).n).toBe(0);
    });

    it('附件與欄位驗證', async () => {
      addChar(1, 'A');
      expect((await call('/admin/api/send-mail', { body: { title: '', sourceKey: 'x', target: { kind: 'all' }, items: [potion] } })).status).toBe(400);
      expect((await call('/admin/api/send-mail', { body: { title: 't', sourceKey: '', target: { kind: 'all' }, items: [potion] } })).status).toBe(400);
      expect((await send('x', { kind: 'nobody' })).status).toBe(400);
      expect((await send('x', { kind: 'all' }, [])).status).toBe(400);
      expect((await send('x', { kind: 'all' }, [{ type: 'talent_slot', slotTier: 9 }])).status).toBe(400);
      expect((await send('x', { kind: 'all' }, [{ type: 'item', itemId: 999999, amount: 1 }])).status).toBe(400);
      expect((await send('x', { kind: 'all' }, [{ type: 'item', itemId: 1, amount: 0 }])).status).toBe(400);
      expect((await send('x', { kind: 'all' }, [{ type: 'item', itemId: 1, amount: 1.5 }])).status).toBe(400);
      expect((await send('x', { kind: 'all' }, [{ type: 'gold', amount: 100 }])).status).toBe(400);
      expect(mailRows()).toHaveLength(0);
    });

    it('發送歷史：新到舊，記代號、標題、對象、附件與結果', async () => {
      const a = addChar(1, 'A');
      await send('h-1', { kind: 'all' });
      await send('h-2', { kind: 'character', id: a }, [{ type: 'talent_slot', slotTier: 3 }]);
      const { entries } = (await call('/admin/api/mail-history')).body;
      expect(entries.map((e: any) => e.sourceKey)).toEqual(['h-2', 'h-1']);
      expect(entries[0]).toMatchObject({ title: '補償', target: { kind: 'character', id: a, label: `A（#${a}）` }, items: [{ type: 'talent_slot', slotTier: 3 }], sent: 1, targets: 1 });
      expect(entries[1]).toMatchObject({ target: { kind: 'all', id: null, label: '全部角色' }, sent: 1, targets: 1 });
      expect(typeof entries[0].createdAt).toBe('number');
    });
  });

  it('備份：WAL checkpoint 後複製到 backup-dir', async () => {
    const reply = await call('/admin/api/backup', { body: {} });
    expect(reply.status).toBe(200);
    expect(reply.body.file.startsWith(config.backupDir)).toBe(true);
    if (process.platform !== 'win32') expect(statSync(reply.body.file).mode & 0o777).toBe(0o600);
    expect(reply.body.bytes).toBeGreaterThan(0);
  });

  it('設定頁：讀寫 server.properties，restart 的鍵回報需重啟', async () => {
    const read = await call('/admin/api/config');
    expect(read.body.keys.find((k: any) => k.key === 'port')).toMatchObject({ value: '25580', timing: 'restart' });

    const saved = await call('/admin/api/config/save', { body: { values: { 'exp-rate': '2', port: '25599' } } });
    expect(saved.body.needsRestart).toEqual(['port']);
    expect(config.expRate).toBe(2);
    expect(config.port).toBe(25599);

    const bad = await call('/admin/api/config/save', { body: { values: { port: '不是數字' } } });
    expect(bad.status).toBe(400);
  });

  it('設定值含換行：拒絕，不寫入（不能藉此注入其他鍵）', async () => {
    const reply = await call('/admin/api/config/save', { body: { values: { 'server-name': 'X\nadmin-password=pwned' } } });

    expect(reply.status).toBe(400);
    expect(config.adminPassword).not.toBe('pwned');
    const file = join(dataDir, 'server.properties');
    if (existsSync(file)) expect(readFileSync(file, 'utf-8')).not.toContain('pwned');
  });

  it('經管理介面改 backup-dir：必須在資料目錄底下', async () => {
    const outside = await call('/admin/api/config/save', { body: { values: { 'backup-dir': '/tmp/elsewhere' } } });
    expect(outside.status).toBe(400);

    const inside = await call('/admin/api/config/save', { body: { values: { 'backup-dir': join(dataDir, 'my-backups') } } });
    expect(inside.status).toBe(200);
    expect(config.backupDir).toBe(join(dataDir, 'my-backups'));
  });

  it('管理頁的內嵌腳本語法正確', () => {
    const html = adminPage('test', '1.0.0');
    const script = html.slice(html.lastIndexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'));

    expect(script).toContain('doUserCharacters');
    expect(() => new Function(script)).not.toThrow();
  });

  it('管理頁標題的伺服器名稱經過跳脫', () => {
    const html = adminPage('<script>alert(1)</script>', '1.0.0');

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
