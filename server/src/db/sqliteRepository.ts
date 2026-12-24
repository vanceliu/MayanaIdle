/**
 * `GameRepository` 的 SQLite 實作（`97-selfhosted-server.md` § 97.4）。
 * 複合欄位以 JSON 存於 `data`，查詢鍵另立欄位；靜態模板隨程式碼載入記憶體（§ 97.4）。
 */
import type { DatabaseSync } from 'node:sqlite';
import type { GameRepository } from '../../../client/src/db/repository';
import type { Character } from '../../../client/src/models/character';
import type { EquipmentInstance, EquipmentTemplate } from '../../../client/src/models/equipment';
import type { MonsterTemplate } from '../../../client/src/models/monster';
import { normalizeTalentSlotRecord, withConfig, type TalentSlotConfig, type TalentSlotRecord } from '../../../client/src/models/talent';
import { DEFAULT_TEMPLATE_ID } from '../../../client/src/models/scriptTemplate';
import type { Mail, PendingAccountMail } from '../../../client/src/models/mailbox';
import type { LegacyArchive, LegacyArchiveSummary, LegacyArchiveType } from '../../../client/src/models/legacyArchive';
import type {
  UserEntry, WarehouseEntry, DropTableEntry, BossDropTableEntry, CharacterBagEntry,
} from '../../../client/src/db/rowTypes';
import { EQUIPMENT_SEEDS } from '../../../client/src/db/seed/equipmentSeeds';
import { MONSTER_SEEDS } from '../../../client/src/db/seed/monsterSeeds';
import { DROP_TABLE_SEEDS, BOSS_DROP_TABLE_SEEDS } from '../../../client/src/db/seed/dropSeeds';
import { characterNameKey } from '../../../client/src/models/characterIdentity';
import { writeGateOf, type WriteGate } from './writeGate';
import { CURRENT_SEASON } from './legacyReset';

type Row = Record<string, unknown>;

function parseRow<T>(row: Row | undefined): T | undefined {
  if (!row) return undefined;
  const data = JSON.parse(row.data as string) as Record<string, unknown>;
  return { ...data, id: row.id } as T;
}

function parseRows<T>(rows: Row[]): T[] {
  return rows.map(r => parseRow<T>(r)!);
}

function stripId<T extends { id?: number }>(value: T): Omit<T, 'id'> {
  const { id: _id, ...rest } = value;
  return rest;
}

export class SqliteRepository implements GameRepository {
  private readonly db: DatabaseSync;
  private readonly equipmentTemplates: EquipmentTemplate[];
  private readonly equipmentById: Map<number, EquipmentTemplate>;
  private readonly monsterByArea: Map<string, MonsterTemplate[]>;
  private readonly dropByArea: Map<string, DropTableEntry[]>;
  private readonly bossDropByName: Map<string, BossDropTableEntry[]>;
  private readonly gate: WriteGate;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.gate = writeGateOf(db);
    this.equipmentTemplates = EQUIPMENT_SEEDS;
    this.equipmentById = new Map(EQUIPMENT_SEEDS.map(t => [t.id!, t]));
    this.monsterByArea = new Map();
    for (const m of MONSTER_SEEDS) {
      const list = this.monsterByArea.get(m.area) ?? [];
      list.push(m);
      this.monsterByArea.set(m.area, list);
    }
    this.dropByArea = new Map();
    for (const d of DROP_TABLE_SEEDS as DropTableEntry[]) {
      const list = this.dropByArea.get(d.area) ?? [];
      list.push(d);
      this.dropByArea.set(d.area, list);
    }
    this.bossDropByName = new Map();
    for (const d of BOSS_DROP_TABLE_SEEDS as BossDropTableEntry[]) {
      const list = this.bossDropByName.get(d.bossName) ?? [];
      list.push(d);
      this.bossDropByName.set(d.bossName, list);
    }
  }

  // ---------- users ----------
  async firstUser() {
    const row = this.db.prepare('SELECT id, created_at FROM users ORDER BY created_at ASC LIMIT 1').get() as Row | undefined;
    return row ? { id: row.id as number, createdAt: row.created_at as number } satisfies UserEntry : undefined;
  }
  async addUser(user: UserEntry) {
    return this.gate.write(() => {
      const r = this.db.prepare('INSERT INTO users (username, created_at) VALUES (?, ?)').run(`user-${Date.now()}`, user.createdAt);
      return Number(r.lastInsertRowid);
    });
  }

  // ---------- characters ----------
  async listCharacters(userId: number) {
    return parseRows<Character>(this.db.prepare('SELECT id, data FROM characters WHERE user_id = ? ORDER BY id').all(userId) as Row[]);
  }
  async getCharacter(id: number) {
    return this.readCharacter(id);
  }
  private readCharacter(id: number) {
    return parseRow<Character>(this.db.prepare('SELECT id, data FROM characters WHERE id = ?').get(id) as Row | undefined);
  }
  async lastCharacter(userId: number) {
    return parseRow<Character>(this.db.prepare('SELECT id, data FROM characters WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId) as Row | undefined);
  }
  async countCharacters(userId: number) {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM characters WHERE user_id = ?').get(userId) as { n: number };
    return row.n;
  }
  async addCharacter(char: Character) {
    return this.gate.write(() => {
      // `name_key` 由唯一索引把關（`db/sqlite.ts` schema v2）：重名會在這裡就被 SQLite 擋下
      const r = this.db.prepare('INSERT INTO characters (user_id, uuid, name_key, season_id, data) VALUES (?, ?, ?, ?, ?)')
        .run(char.userId, char.uuid ?? crypto.randomUUID(), characterNameKey(char.name), CURRENT_SEASON, JSON.stringify(stripId(char)));
      return Number(r.lastInsertRowid);
    });
  }
  async updateCharacter(id: number, changes: Partial<Character>) {
    return this.gate.write(() => {
      const current = this.readCharacter(id);
      if (!current) return;
      const next = stripId({ ...current, ...changes });
      this.db.prepare('UPDATE characters SET name_key = ?, data = ? WHERE id = ?')
        .run(characterNameKey(next.name), JSON.stringify(next), id);
    });
  }
  /** 這個名稱有沒有人用了（`19-account-character.md` § 19.4：本服唯一） */
  nameTaken(name: string): boolean {
    const row = this.db.prepare('SELECT 1 AS hit FROM characters WHERE name_key = ? LIMIT 1').get(characterNameKey(name));
    return !!row;
  }
  async deleteCharacter(id: number) {
    return this.gate.write(() => {
      this.db.prepare('DELETE FROM characters WHERE id = ?').run(id);
      this.db.prepare('DELETE FROM arena_records WHERE character_id = ?').run(id);
    });
  }

  // ---------- equipment instances ----------
  async listEquipmentByOwner(ownerId: number) {
    return parseRows<EquipmentInstance>(this.db.prepare('SELECT id, data FROM equipment_instances WHERE owner_id = ? ORDER BY id').all(ownerId) as Row[]);
  }
  async listSharedWarehouseEquipment(userId: number) {
    return (await this.listEquipmentByOwner(userId)).filter(i => i.inStorage === true && i.storageType === 'shared');
  }
  async addEquipment(record: Partial<EquipmentInstance>) {
    return this.gate.write(() => this.insertEquipment(record));
  }
  private insertEquipment(record: Partial<EquipmentInstance>): number {
    const r = this.db.prepare('INSERT INTO equipment_instances (owner_id, data) VALUES (?, ?)')
      .run(record.ownerId ?? 0, JSON.stringify(stripId(record)));
    return Number(r.lastInsertRowid);
  }
  async bulkAddEquipment(records: Partial<EquipmentInstance>[]) {
    return this.gate.atomic(() => records.map(r => this.insertEquipment(r)));
  }
  async updateEquipment(id: number, changes: Partial<EquipmentInstance>) {
    return this.gate.write(() => {
      const row = this.db.prepare('SELECT id, data FROM equipment_instances WHERE id = ?').get(id) as Row | undefined;
      const current = parseRow<EquipmentInstance>(row);
      if (!current) return;
      const next = stripId({ ...current, ...changes });
      this.db.prepare('UPDATE equipment_instances SET owner_id = ?, data = ? WHERE id = ?').run(next.ownerId ?? 0, JSON.stringify(next), id);
    });
  }
  async deleteEquipment(id: number) {
    return this.gate.write(() => {
      this.db.prepare('DELETE FROM equipment_instances WHERE id = ?').run(id);
    });
  }
  async bulkDeleteEquipment(ids: number[]) {
    return this.gate.write(() => {
      const stmt = this.db.prepare('DELETE FROM equipment_instances WHERE id = ?');
      for (const id of ids) stmt.run(id);
    });
  }
  async deleteCharacterEquipment(characterId: number) {
    const rows = await this.listEquipmentByOwner(characterId);
    await this.bulkDeleteEquipment(rows.filter(i => i.storageType !== 'shared').map(i => i.id!));
  }

  // ---------- bag ----------
  async listBag(characterId: number) {
    return parseRows<CharacterBagEntry>(this.db.prepare('SELECT id, data FROM character_bag WHERE character_id = ? ORDER BY id').all(characterId) as Row[]);
  }
  async replaceBag(characterId: number, entries: CharacterBagEntry[]) {
    await this.gate.atomic(() => {
      this.db.prepare('DELETE FROM character_bag WHERE character_id = ?').run(characterId);
      const stmt = this.db.prepare('INSERT INTO character_bag (character_id, item_template_id, data) VALUES (?, ?, ?)');
      for (const e of entries) stmt.run(characterId, e.itemTemplateId ?? null, JSON.stringify(stripId(e)));
    });
  }
  async deleteBag(characterId: number) {
    return this.gate.write(() => {
      this.db.prepare('DELETE FROM character_bag WHERE character_id = ?').run(characterId);
    });
  }
  async setBagItemAmount(characterId: number, itemTemplateId: number, amount: number) {
    return this.gate.write(() => {
      if (amount <= 0) {
        this.db.prepare('DELETE FROM character_bag WHERE character_id = ? AND item_template_id = ?').run(characterId, itemTemplateId);
        return;
      }
      const rows = this.db.prepare('SELECT id, data FROM character_bag WHERE character_id = ? AND item_template_id = ?').all(characterId, itemTemplateId) as Row[];
      for (const row of rows) {
        const data = JSON.parse(row.data as string) as CharacterBagEntry;
        data.amount = amount;
        this.db.prepare('UPDATE character_bag SET data = ? WHERE id = ?').run(JSON.stringify(data), row.id as number);
      }
    });
  }

  // ---------- warehouses ----------
  async listSharedWarehouse(userId: number) {
    return parseRows<WarehouseEntry>(this.db.prepare("SELECT id, data FROM warehouses WHERE user_id = ? AND storage_type = 'shared' ORDER BY id").all(userId) as Row[]);
  }
  async listPersonalWarehouse(characterId: number) {
    return parseRows<WarehouseEntry>(this.db.prepare("SELECT id, data FROM warehouses WHERE character_id = ? AND storage_type = 'personal' ORDER BY id").all(characterId) as Row[]);
  }
  async replaceSharedWarehouse(userId: number, entries: WarehouseEntry[]) {
    await this.gate.atomic(() => {
      this.db.prepare("DELETE FROM warehouses WHERE user_id = ? AND storage_type = 'shared'").run(userId);
      const stmt = this.db.prepare('INSERT INTO warehouses (user_id, character_id, storage_type, data) VALUES (?, ?, ?, ?)');
      for (const e of entries) stmt.run(userId, null, 'shared', JSON.stringify(stripId({ ...e, storageType: 'shared' })));
    });
  }
  async replacePersonalWarehouse(characterId: number, entries: WarehouseEntry[]) {
    await this.gate.atomic(() => {
      this.db.prepare("DELETE FROM warehouses WHERE character_id = ? AND storage_type = 'personal'").run(characterId);
      const stmt = this.db.prepare('INSERT INTO warehouses (user_id, character_id, storage_type, data) VALUES (?, ?, ?, ?)');
      for (const e of entries) stmt.run(e.userId, characterId, 'personal', JSON.stringify(stripId({ ...e, storageType: 'personal', characterId })));
    });
  }
  async deletePersonalWarehouse(characterId: number) {
    return this.gate.write(() => {
      this.db.prepare("DELETE FROM warehouses WHERE character_id = ? AND storage_type = 'personal'").run(characterId);
    });
  }
  async getWarehouseGold(userId: number) {
    const row = this.db.prepare('SELECT amount FROM warehouse_gold WHERE user_id = ?').get(userId) as { amount: number } | undefined;
    return row?.amount ?? 0;
  }
  async putWarehouseGold(userId: number, amount: number) {
    return this.gate.write(() => {
      this.db.prepare('INSERT INTO warehouse_gold (user_id, amount) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET amount = excluded.amount').run(userId, amount);
    });
  }

  // ---------- talent slots ----------
  async listTalentSlots(characterId: number) {
    return parseRows<TalentSlotRecord>(this.db.prepare('SELECT id, data FROM talent_slots WHERE character_id = ? ORDER BY id').all(characterId) as Row[])
      .map(r => normalizeTalentSlotRecord(r, DEFAULT_TEMPLATE_ID));
  }
  async countTalentSlots(characterId: number) {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM talent_slots WHERE character_id = ?').get(characterId) as { n: number };
    return row.n;
  }
  async addTalentSlot(slot: TalentSlotRecord) {
    return this.gate.write(() => {
      const r = this.db.prepare('INSERT INTO talent_slots (character_id, data) VALUES (?, ?)').run(slot.characterId, JSON.stringify(stripId(slot)));
      return Number(r.lastInsertRowid);
    });
  }
  async setTalentSlotConfig(id: number, templateId: string, config: TalentSlotConfig | null) {
    return this.gate.write(() => {
      const raw = parseRow<TalentSlotRecord>(this.db.prepare('SELECT id, data FROM talent_slots WHERE id = ?').get(id) as Row | undefined);
      if (!raw) return;
      const current = normalizeTalentSlotRecord(raw, DEFAULT_TEMPLATE_ID);
      const next = { ...current, configs: withConfig(current.configs, templateId, config) };
      this.db.prepare('UPDATE talent_slots SET data = ? WHERE id = ?').run(JSON.stringify(stripId(next)), id);
    });
  }
  async bulkDeleteTalentSlots(ids: number[]) {
    return this.gate.write(() => {
      const stmt = this.db.prepare('DELETE FROM talent_slots WHERE id = ?');
      for (const id of ids) stmt.run(id);
    });
  }
  async deleteTalentSlots(characterId: number) {
    return this.gate.write(() => {
      this.db.prepare('DELETE FROM talent_slots WHERE character_id = ?').run(characterId);
    });
  }

  // ---------- mailbox ----------
  async listMail(characterId: number) {
    return parseRows<Mail>(this.db.prepare('SELECT id, data FROM mailbox WHERE character_id = ? ORDER BY id').all(characterId) as Row[]);
  }
  async getMail(id: number) {
    return this.readMail(id);
  }
  private readMail(id: number) {
    return parseRow<Mail>(this.db.prepare('SELECT id, data FROM mailbox WHERE id = ?').get(id) as Row | undefined);
  }
  async bulkAddMail(mails: Mail[]) {
    return this.gate.write(() => {
      const stmt = this.db.prepare('INSERT INTO mailbox (character_id, source_key, data) VALUES (?, ?, ?)');
      for (const m of mails) stmt.run(m.characterId, m.sourceKey, JSON.stringify(stripId(m)));
    });
  }
  async updateMail(id: number, changes: Partial<Mail>) {
    return this.gate.write(() => {
      const current = this.readMail(id);
      if (!current) return;
      this.db.prepare('UPDATE mailbox SET data = ? WHERE id = ?').run(JSON.stringify(stripId({ ...current, ...changes })), id);
    });
  }
  async deleteMail(id: number) {
    return this.gate.write(() => {
      this.db.prepare('DELETE FROM mailbox WHERE id = ?').run(id);
    });
  }
  async bulkDeleteMail(ids: number[]) {
    return this.gate.write(() => {
      const stmt = this.db.prepare('DELETE FROM mailbox WHERE id = ?');
      for (const id of ids) stmt.run(id);
    });
  }
  async deleteMailByCharacter(characterId: number) {
    return this.gate.write(() => {
      this.db.prepare('DELETE FROM mailbox WHERE character_id = ?').run(characterId);
    });
  }

  // ---------- templates（記憶體） ----------
  async listEquipmentTemplates() { return this.equipmentTemplates; }
  async getEquipmentTemplate(id: number) { return this.equipmentById.get(id); }
  async findEquipmentTemplates(predicate: (t: EquipmentTemplate) => boolean) { return this.equipmentTemplates.filter(predicate); }
  async listDropTable(areaId: string) { return this.dropByArea.get(areaId) ?? []; }
  async listBossDropTable(bossName: string) { return this.bossDropByName.get(bossName) ?? []; }
  async listMonsterTemplates(area: string) { return this.monsterByArea.get(area) ?? []; }

  // ---------- prefs ----------
  async getCharacterPrefs(characterId: number) {
    const row = this.db.prepare('SELECT data FROM character_prefs WHERE character_id = ?').get(characterId) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : null;
  }
  async putCharacterPrefs(characterId: number, data: unknown) {
    return this.gate.write(() => {
      this.db.prepare('INSERT INTO character_prefs (character_id, data) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET data = excluded.data').run(characterId, JSON.stringify(data));
    });
  }
  async getBagLayout(characterId: number) {
    const row = this.db.prepare('SELECT data FROM bag_layouts WHERE character_id = ?').get(characterId) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : null;
  }
  async putBagLayout(characterId: number, data: unknown) {
    return this.gate.write(() => {
      this.db.prepare('INSERT INTO bag_layouts (character_id, data) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET data = excluded.data').run(characterId, JSON.stringify(data));
    });
  }
  async getTalentBagLayout(characterId: number) {
    const row = this.db.prepare('SELECT data FROM talent_bag_layouts WHERE character_id = ?').get(characterId) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : null;
  }
  async putTalentBagLayout(characterId: number, data: unknown) {
    return this.gate.write(() => {
      this.db.prepare('INSERT INTO talent_bag_layouts (character_id, data) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET data = excluded.data').run(characterId, JSON.stringify(data));
    });
  }
  async getMailPurgeVersion(characterId: number) {
    const row = this.db.prepare('SELECT version FROM mail_purge WHERE character_id = ?').get(characterId) as { version: string } | undefined;
    return row?.version ?? null;
  }
  async listAccountMailKeys(userId: number) {
    const rows = this.db.prepare('SELECT key FROM account_mail_keys WHERE user_id = ?').all(userId) as { key: string }[];
    return rows.map(r => r.key);
  }
  async addAccountMailKey(userId: number, key: string) {
    return this.gate.write(() => {
      this.db.prepare('INSERT OR IGNORE INTO account_mail_keys (user_id, key, sent_at) VALUES (?, ?, ?)').run(userId, key, Date.now());
    });
  }
  async listPendingAccountMail(userId: number) {
    return parseRows<PendingAccountMail>(this.db.prepare('SELECT id, data FROM pending_account_mail WHERE user_id = ? ORDER BY id').all(userId) as Row[]);
  }
  async deletePendingAccountMail(ids: number[]) {
    return this.gate.write(() => {
      const stmt = this.db.prepare('DELETE FROM pending_account_mail WHERE id = ?');
      for (const id of ids) stmt.run(id);
    });
  }
  async setMailPurgeVersion(characterId: number, version: string) {
    return this.gate.write(() => {
      this.db.prepare('INSERT INTO mail_purge (character_id, version) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET version = excluded.version').run(characterId, version);
    });
  }
  async deleteCharacterPrefs(characterId: number) {
    return this.gate.atomic(() => {
      this.db.prepare('DELETE FROM character_prefs WHERE character_id = ?').run(characterId);
      this.db.prepare('DELETE FROM bag_layouts WHERE character_id = ?').run(characterId);
      this.db.prepare('DELETE FROM talent_bag_layouts WHERE character_id = ?').run(characterId);
      this.db.prepare('DELETE FROM mail_purge WHERE character_id = ?').run(characterId);
    });
  }

  /** 交易規則見 `writeGate.ts`：只併入同一呼叫鏈的巢狀呼叫 */
  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return this.gate.transaction(fn);
  }

  // ---------- 遺產系統（`45-legacy-archive.md`） ----------
  async listLegacyArchives(userId: number): Promise<LegacyArchiveSummary[]> {
    const rows = this.db.prepare(`SELECT id, type, label, class_name, level, data_version, season, archived_at
      FROM legacy_archives WHERE user_id = ? ORDER BY season DESC, id`).all(userId) as Record<string, unknown>[];
    return rows.map(toLegacySummary);
  }
  async getLegacyArchive(id: number, userId: number): Promise<LegacyArchive | undefined> {
    const row = this.db.prepare(`SELECT id, type, label, class_name, level, data_version, season, archived_at, payload
      FROM legacy_archives WHERE id = ? AND user_id = ?`).get(id, userId) as Record<string, unknown> | undefined;
    return row ? { ...toLegacySummary(row), payload: String(row.payload) } : undefined;
  }
  /** 該季封存的星盤盤面 JSON（`45-legacy-archive.md` § 45.2「星盤盤面」）；沒有時 undefined */
  async getLegacyStarBoard(season: number): Promise<string | undefined> {
    const row = this.db.prepare('SELECT payload FROM legacy_star_boards WHERE season = ?').get(season) as { payload: string } | undefined;
    return row?.payload;
  }
  async deleteLegacyArchive(id: number, userId: number): Promise<boolean> {
    return this.gate.write(() => this.db.prepare('DELETE FROM legacy_archives WHERE id = ? AND user_id = ?').run(id, userId).changes > 0);
  }

}

function toLegacySummary(row: Record<string, unknown>): LegacyArchiveSummary {
  return {
    id: Number(row.id),
    type: row.type as LegacyArchiveType,
    label: String(row.label),
    ...(row.class_name != null ? { className: String(row.class_name) } : {}),
    ...(row.level != null ? { level: Number(row.level) } : {}),
    dataVersion: Number(row.data_version),
    season: Number(row.season),
    archivedAt: Number(row.archived_at),
  };
}
