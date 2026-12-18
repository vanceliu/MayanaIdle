/**
 * 帳號獎勵（`52-mailbox.md` § 52.2.5）：每帳號一次，帳號要有指定季的封存角色。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { db, repo, resetTestDb } from '../../testing/testDb';
import { syncAccountRewards } from '../mailbox';
import { ACCOUNT_REWARDS, type AccountReward } from '../../db/seed/accountRewards';
import { LUCKY_POTION_ITEM_ID } from '../../models/luckyPotion';
import type { LegacyArchiveType } from '../../models/legacyArchive';

const USER = 7;
const REWARD: AccountReward = ACCOUNT_REWARDS.find(r => r.id === 'season1-return')!;

async function addCharacter(userId = USER): Promise<number> {
  return db.characters.add({ userId, name: `c${Math.random()}`, createdAt: Date.now() } as never);
}

function archive(season: number, type: LegacyArchiveType = 'character', userId = USER): void {
  repo.legacyArchives.push({ id: repo.legacyArchives.length + 1, userId, type, label: 'old', dataVersion: 1, season, archivedAt: 0, payload: '{}' } as never);
}

const mailOf = async (characterId: number) => (await repo.listMail(characterId)).filter(m => m.sourceKey === REWARD.id);

describe('帳號獎勵', () => {
  beforeEach(() => {
    resetTestDb();
    repo.legacyArchives.length = 0;
  });

  it('Season 1 回流獎勵：Season 2 發、需 Season 1 封存角色、幸運藥水 ×10', () => {
    expect(REWARD).toMatchObject({ season: 2, legacySeason: 1, title: 'Season 1 回流獎勵（每個帳號限領一次）' });
    expect(REWARD.items).toEqual([{ type: 'item', itemId: LUCKY_POTION_ITEM_ID, amount: 10 }]);
  });

  it('有 Season 1 封存角色的帳號：寄給進遊戲的角色，並記在帳號上', async () => {
    archive(1);
    const id = await addCharacter();
    expect(await syncAccountRewards(id, repo, [REWARD], 2)).toBe(1);
    expect(await mailOf(id)).toHaveLength(1);
    expect((await mailOf(id))[0]).toMatchObject({ title: REWARD.title, items: REWARD.items, claimedAt: null });
    expect(await repo.listAccountMailKeys(USER)).toEqual([REWARD.id]);
  });

  it('整個帳號只發一次：同帳號第二隻角色、刪角重建都不再發', async () => {
    archive(1);
    const first = await addCharacter();
    await syncAccountRewards(first, repo, [REWARD], 2);
    expect(await syncAccountRewards(first, repo, [REWARD], 2)).toBe(0);

    const second = await addCharacter();
    expect(await syncAccountRewards(second, repo, [REWARD], 2)).toBe(0);
    await repo.deleteCharacter(first);
    const rebuilt = await addCharacter();
    expect(await syncAccountRewards(rebuilt, repo, [REWARD], 2)).toBe(0);
    expect(await mailOf(second)).toEqual([]);
    expect(await mailOf(rebuilt)).toEqual([]);
  });

  it('沒有封存角色、只有其他季或只有帳號倉庫封存都不發', async () => {
    const none = await addCharacter();
    expect(await syncAccountRewards(none, repo, [REWARD], 2)).toBe(0);

    archive(0);
    archive(1, 'sharedWarehouse');
    expect(await syncAccountRewards(none, repo, [REWARD], 2)).toBe(0);
    expect(await repo.listAccountMailKeys(USER)).toEqual([]);
  });

  it('不是當季就不發', async () => {
    archive(1);
    const id = await addCharacter();
    expect(await syncAccountRewards(id, repo, [REWARD], 3)).toBe(0);
    expect(await repo.listAccountMailKeys(USER)).toEqual([]);
  });

  it('其他帳號的封存不算', async () => {
    archive(1, 'character', USER + 1);
    const id = await addCharacter();
    expect(await syncAccountRewards(id, repo, [REWARD], 2)).toBe(0);
  });
});
