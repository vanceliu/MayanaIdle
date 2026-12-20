/**
 * 地圖頁的 Boss／獨特魔物出現方式說明（`43-wiki-system.md` § 4.4）。
 * 規則與機率出自 `26-spawn-pressure.md` § 26.4、§ 26.4.1，數字一律讀常數。
 */
import type { MonsterTemplate } from '../models/monster';
import { BOSS_SPAWN_MIN_MINUTES } from '../stores/mapMonsterStore';
import { getBossSpawnChance, getTimedUniqueSpawnChance } from '../systems/globalRates';
import { TIMED_UNIQUE_SLOT_MINUTES } from '../systems/uniqueSpawn';
import { MONSTER_RANK_LABEL } from './monsterRankMark';

export interface SpawnNote {
  names: string[];
  rank: string;
  rule: string;
  chance: string;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** 判定時刻：:00 起每 N 分鐘；超過 4 個時列前 3 個加「…」 */
function slotTimes(minutes: number): string {
  const times = Array.from({ length: 60 / minutes }, (_, i) => `:${String(i * minutes).padStart(2, '0')}`);
  return times.length > 4 ? `${times.slice(0, 3).join('、')}…` : times.join('、');
}

/** 一張地圖（樓層）的出現方式：Boss、隨機獨特魔物各一條；定時出現的同一種合併一條 */
export function spawnNotes(monsters: readonly MonsterTemplate[]): SpawnNote[] {
  const names = (pick: (m: MonsterTemplate) => boolean) => [...new Set(monsters.filter(pick).map(m => m.name))];
  const randomRule = `在此地圖待滿 ${BOSS_SPAWN_MIN_MINUTES} 分鐘後，每生一隻怪判定一次，場上最多 1 隻`;
  const randomChance = `每次 ${pct(getBossSpawnChance())}`;
  const notes: SpawnNote[] = [
    ...names(m => m.isBoss).map(name => ({ names: [name], rank: MONSTER_RANK_LABEL.boss, rule: randomRule, chance: randomChance })),
    ...names(m => !!m.isUnique && (m.spawnMode ?? 'random') === 'random')
      .map(name => ({ names: [name], rank: MONSTER_RANK_LABEL.unique, rule: randomRule, chance: randomChance })),
  ];
  const every = names(m => !!m.isUnique && m.spawnMode === 'every10min');
  if (every.length > 0) {
    const min = TIMED_UNIQUE_SLOT_MINUTES.every10min;
    notes.push({
      names: every, rank: MONSTER_RANK_LABEL.unique,
      rule: `台灣時間每 ${min} 分鐘整（${slotTimes(min)}）出現${every.length > 1 ? '其中 1 隻' : ''}`,
      chance: pct(getTimedUniqueSpawnChance()),
    });
  }
  const group = names(m => !!m.isUnique && m.spawnMode === 'quarterHourGroup');
  if (group.length > 0) {
    const min = TIMED_UNIQUE_SLOT_MINUTES.quarterHourGroup;
    notes.push({
      names: group, rank: MONSTER_RANK_LABEL.unique,
      rule: `台灣時間每 ${min} 分鐘整（${slotTimes(min)}）全部同時出現`,
      chance: pct(getTimedUniqueSpawnChance()),
    });
  }
  return notes;
}
