/**
 * 管理介面寄給帳號的待寄信（`52-mailbox.md` § 52.2.6）：寄給該帳號下次進遊戲的角色，寄出後刪除待寄。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { db, repo, resetTestDb } from '../../testing/testDb';
import { deliverPendingAccountMail } from '../mailbox';

const USER = 7;
const ITEMS = [{ type: 'item' as const, itemId: 1, amount: 20 }];

async function addCharacter(userId = USER): Promise<number> {
  return db.characters.add({ userId, name: `c${Math.random()}`, createdAt: Date.now() } as never);
}

describe('管理介面寄給帳號的待寄信', () => {
  beforeEach(() => {
    resetTestDb();
  });

  it('寄給進遊戲的角色，待寄刪除；同帳號其他角色收不到', async () => {
    await db.pendingAccountMail.add({ userId: USER, sourceKey: 'comp-a', title: '補償', items: ITEMS, createdAt: 1 });
    const first = await addCharacter();
    const second = await addCharacter();

    expect(await deliverPendingAccountMail(first, repo)).toBe(1);
    expect(await repo.listMail(first)).toEqual([expect.objectContaining({ sourceKey: 'comp-a', title: '補償', items: ITEMS, claimedAt: null })]);
    expect(await repo.listPendingAccountMail(USER)).toEqual([]);
    expect(await deliverPendingAccountMail(second, repo)).toBe(0);
  });

  it('其他帳號的待寄不動', async () => {
    await db.pendingAccountMail.add({ userId: 8, sourceKey: 'comp-b', title: '補償', items: ITEMS, createdAt: 1 });
    const id = await addCharacter();
    expect(await deliverPendingAccountMail(id, repo)).toBe(0);
    expect(await repo.listPendingAccountMail(8)).toHaveLength(1);
  });

  it('信箱已有同代號的信：只刪待寄，不重複寄', async () => {
    const id = await addCharacter();
    await repo.bulkAddMail([{ characterId: id, sourceKey: 'comp-c', title: '舊', items: ITEMS, createdAt: 1, claimedAt: null }]);
    await db.pendingAccountMail.add({ userId: USER, sourceKey: 'comp-c', title: '補償', items: ITEMS, createdAt: 1 });
    expect(await deliverPendingAccountMail(id, repo)).toBe(0);
    expect(await repo.listMail(id)).toHaveLength(1);
    expect(await repo.listPendingAccountMail(USER)).toEqual([]);
  });
});
