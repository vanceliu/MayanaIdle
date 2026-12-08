import { describe, it, expect, beforeEach } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, migrate } from '../db/sqlite';
import { SqliteRepository } from '../db/sqliteRepository';
import type { TalentSlotConfig } from '../../../client/src/models/talent';

const CHAR = 1;
const config = (over: Partial<TalentSlotConfig> = {}): TalentSlotConfig => ({
  assignedType: 'combat', order: 0, enabled: true, conditions: [null], action: null, extraActions: [], ...over,
});

describe('天賦格存檔（`18-data-schema.md` § 18.9）', () => {
  let db: DatabaseSync;
  let repo: SqliteRepository;

  beforeEach(() => {
    db = openDatabase(':memory:');
    migrate(db);
    repo = new SqliteRepository(db);
  });

  function insertRaw(data: unknown): number {
    const r = db.prepare('INSERT INTO talent_slots (character_id, data) VALUES (?, ?)').run(CHAR, JSON.stringify(data));
    return Number(r.lastInsertRowid);
  }

  const rawData = (id: number) =>
    JSON.parse((db.prepare('SELECT data FROM talent_slots WHERE id = ?').get(id) as { data: string }).data) as Record<string, unknown>;

  it('舊資料讀出來轉成 configs', async () => {
    const id = insertRaw({
      characterId: CHAR, tier: 1, assignedType: 'persistent', templateId: 'default', order: 2,
      enabled: false, conditions: [null], action: { ruleId: 'wait', params: null },
    });

    const [record] = await repo.listTalentSlots(CHAR);

    expect(record).toEqual({
      id, characterId: CHAR, tier: 1,
      configs: { default: { assignedType: 'persistent', order: 2, enabled: false, conditions: [null], action: { ruleId: 'wait', params: null }, extraActions: [] } },
    });
  });

  it('舊資料寫入一份配置後存成新格式，原本的配置保留', async () => {
    const id = insertRaw({
      characterId: CHAR, tier: 1, assignedType: 'combat', templateId: 'default', order: 0,
      enabled: true, conditions: [null], action: null,
    });

    await repo.setTalentSlotConfig(id, 'boss', config({ assignedType: 'supply' }));

    const data = rawData(id);
    expect(data).not.toHaveProperty('assignedType');
    expect(data).not.toHaveProperty('templateId');
    expect(Object.keys(data.configs as object).sort()).toEqual(['boss', 'default']);
  });

  it('寫一份配置不動其他配置；null 刪除該配置', async () => {
    const id = await repo.addTalentSlot({ characterId: CHAR, tier: 1, configs: { default: config() } });

    await repo.setTalentSlotConfig(id, 'boss', config({ assignedType: 'persistent' }));
    await repo.setTalentSlotConfig(id, 'default', null);

    const [record] = await repo.listTalentSlots(CHAR);
    expect(record.configs).toEqual({ boss: config({ assignedType: 'persistent' }) });
  });
});
