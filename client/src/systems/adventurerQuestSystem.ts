import type {
  AdventurerQuest,
  AdventurerQuestType,
  AdventurerQuestDifficulty,
  GuildProgress,
  GuildRank,
  QuestReward,
  RewardType,
  QuestTownId,
  BossQuestDifficulty,
  BossPoolEntry,
} from '../models/adventurerQuest';
import {
  MAX_ACTIVE_ADVENTURER_QUESTS,
  CONTRIBUTION_POINTS,
  BOSS_CONTRIBUTION_POINTS,
  QUEST_TYPE_WEIGHTS,
  QUEST_TYPE_WEIGHTS_BOSS,
  KILL_COUNT_RANGE,
  ENDURANCE_COUNT_RANGE,
  COLLECT_TARGET_COUNT_RANGE,
  COLLECT_DROP_RATE,
  BOSS_KILL_COUNT_RANGE,
  TIMED_UNIQUE_KILL_COUNT,
  BOSS_COLLECT_TARGET_COUNT,
  BOSS_COLLECT_DROP_RATE,
  MULTI_ERRAND_TARGET_RANGE,
  DELIVER_COUNT_RANGE,
  DELIVER_VALUE_MULTIPLIER,
  SIGIL_DELIVER_ITEM_IDS,
  AFFIX_SIGIL_ITEM_IDS,
  CRAFT_SIGIL_UNIT_VALUE,
  AFFIX_SIGIL_UNIT_VALUE,
  QUEST_POTION_REWARD_CAP,
  BOSS_QUEST_POTION_REWARD_CAP,
  QUEST_CRAFTING_MATERIAL_REWARD_CAP,
  QUEST_SIGIL_REWARD_CAP,
  QUEST_AFFIX_SIGIL_REWARD_CAP,
  QUEST_BUFF_POTION_REWARD_CAP,
  QUEST_UNIQUE_MATERIAL_REWARD_RANGE,
  UNIQUE_MATERIAL_REWARD_WEIGHT,
  BREAKTHROUGH_SIGIL_ITEM_ID,
  SIGIL_QUEST_TABLE,
  MATERIAL_POOLS,
  TOWN_MATERIAL_POOLS,
  AREA_POOLS,
  TOWN_AREA_POOLS,
  MONSTER_POOLS,
  TOWN_MONSTER_POOLS,
  BOSS_POOLS,
  TOWN_BOSS_POOLS,
  REWARD_WEIGHTS,
  POTION_REWARDS,
  CRAFTING_MATERIAL_REWARDS,
  GUILD_RANK_THRESHOLDS,
  GUILD_RANK_ORDER,
  getRankForPoints,
  getRankIndex,
  getBaseDifficulty,
  isBossDifficulty,
  isDeliverQuestType,
  BOSS_DIFFICULTY_OF,
} from '../models/adventurerQuest';
import type { BagItem } from '../models/bagItem';
import { hasBagItem } from '../models/bagItem';
import { ITEM_DEFINITIONS } from '../db/seed/itemSeeds';
import { UNIQUE_MONSTER_DROPS } from '../db/seed/dropSeeds';
import { BUFF_POTION_CONFIG } from '../models/buffPotion';
import { QUEST_TITLE_TEMPLATES, QUEST_DESCRIPTION_TEMPLATES } from '../db/seed/questTemplateSeeds';
import { getAreaDisplayName } from '../wiki/hooks/useWikiData';
import { settleQuestGold } from './globalRates';
import { random } from '../core/rng';

function getItem(id: number) {
  return ITEM_DEFINITIONS.find(i => i.id === id)!;
}

function randomInt(min: number, max: number): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(random() * arr.length)];
}

function weightedPick<T extends { weight: number }>(items: T[]): T {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  let roll = random() * totalWeight;
  for (const item of items) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

/** § 36.9 步驟 2a：BOSS 分頁只產 BOSS 任務，一般分頁只產一般任務 */
function pickQuestType(difficulty: AdventurerQuestDifficulty): AdventurerQuestType {
  if (isBossDifficulty(difficulty)) {
    const items = [
      { type: 'errandboss' as const, weight: QUEST_TYPE_WEIGHTS_BOSS.errandboss },
      { type: 'collectboss' as const, weight: QUEST_TYPE_WEIGHTS_BOSS.collectboss },
    ];
    return weightedPick(items).type;
  }
  const items = [
    { type: 'errand' as const, weight: QUEST_TYPE_WEIGHTS.errand },
    { type: 'collect' as const, weight: QUEST_TYPE_WEIGHTS.collect },
    { type: 'endurance' as const, weight: QUEST_TYPE_WEIGHTS.endurance },
    { type: 'multierrand' as const, weight: QUEST_TYPE_WEIGHTS.multierrand },
    { type: 'deliver' as const, weight: QUEST_TYPE_WEIGHTS.deliver },
    { type: 'sigil' as const, weight: QUEST_TYPE_WEIGHTS.sigil },
  ];
  return weightedPick(items).type;
}

/**
 * 任務板可能在城外被刷新（例：在任務追蹤視窗退出任務），此時 `currentArea` 不是城鎮 id。
 * 非城鎮一律視為「不做城鎮過濾」，不可直接拿去索引城鎮池（會取到 undefined）。
 */
function asQuestTown(townId?: string): QuestTownId | undefined {
  return townId && townId in TOWN_AREA_POOLS ? townId as QuestTownId : undefined;
}

/** § 36.12.5：城鎮 BOSS 池不回退到全域，避免出現該城鎮管不到的 BOSS */
function getBossPool(difficulty: AdventurerQuestDifficulty, townId?: QuestTownId): BossPoolEntry[] {
  if (!isBossDifficulty(difficulty)) return [];
  return townId ? (TOWN_BOSS_POOLS[townId][difficulty] ?? []) : BOSS_POOLS[difficulty];
}

/** 舊存檔的 BOSS 任務存的是拆分前的 'B'|'A'|'S'，查表前先轉成對應的 + 分頁 */
function toBossDifficulty(difficulty: AdventurerQuestDifficulty): BossQuestDifficulty {
  return isBossDifficulty(difficulty)
    ? difficulty
    : BOSS_DIFFICULTY_OF[getBaseDifficulty(difficulty) as 'B' | 'A' | 'S'] ?? 'B+';
}

function generateQuestTitle(type: AdventurerQuestType): string {
  const titles = QUEST_TITLE_TEMPLATES[type];
  return titles[Math.floor(random() * titles.length)];
}

function generateQuestDescription(
  type: AdventurerQuestType,
  areaName: string,
  monsterName: string | undefined,
  count: number,
  extra: {
    itemId?: number;
    subTargets?: { monster: string; targetCount: number }[];
  } = {},
): string {
  const templates = QUEST_DESCRIPTION_TEMPLATES[type];
  // 道具名一律由 id 反查 seed（`99-ai-constraints.md` § 99.1 第 7 條）
  const itemName = extra.itemId != null ? getItem(extra.itemId).name : '';
  const targets = (extra.subTargets ?? [])
    .map(t => `**${t.monster} ${t.targetCount} 隻**`)
    .join('、');
  const fill = (text: string) => text
    .replace('{area}', areaName)
    .replace('{monster}', monsterName ?? '')
    .replace('{item}', itemName)
    .replace('{targets}', targets)
    .replace('{count}', String(count));
  return fill(pickRandom(templates.openings)) + fill(pickRandom(templates.tasks));
}

/** § 36.5.1：換算數量至少 1 個，不超過上限 */
function convertAmount(baseValue: number, unitValue: number, cap: number): number {
  return Math.min(cap, Math.max(1, Math.floor(baseValue / unitValue)));
}

/** 獨特魔物的獨特材料 id；不是獨特魔物或沒有獨特材料時回 undefined */
export function uniqueMaterialOf(monsterName: string | undefined): number | undefined {
  return UNIQUE_MONSTER_DROPS.find(d => d.monster === monsterName)?.materialItemId;
}

function calculateReward(
  type: RewardType,
  baseValue: number,
  difficulty: AdventurerQuestDifficulty = 'D',
  targetMonster?: string,
): QuestReward {
  switch (type) {
    case 'gold':
      return { type: 'gold', amount: settleQuestGold(Math.floor(baseValue * 2)) };
    case 'potion': {
      const potion = pickRandom(POTION_REWARDS);
      const cap = isBossDifficulty(difficulty) ? BOSS_QUEST_POTION_REWARD_CAP : QUEST_POTION_REWARD_CAP;
      return { type: 'potion', itemId: potion.itemId, amount: convertAmount(baseValue, potion.unitPrice, cap) };
    }
    case 'quality-stone': {
      const item = getItem(9);
      return { type: 'quality-stone', itemId: item.id, amount: convertAmount(baseValue, CRAFT_SIGIL_UNIT_VALUE, QUEST_SIGIL_REWARD_CAP) };
    }
    case 'enhancement-stone': {
      const item = getItem(10);
      return { type: 'enhancement-stone', itemId: item.id, amount: convertAmount(baseValue, CRAFT_SIGIL_UNIT_VALUE, QUEST_SIGIL_REWARD_CAP) };
    }
    case 'weapon-scroll': {
      const item = getItem(7);
      return { type: 'weapon-scroll', itemId: item.id, amount: 1 };
    }
    case 'armor-scroll': {
      const item = getItem(8);
      return { type: 'armor-scroll', itemId: item.id, amount: 1 };
    }
    case 'crafting-material': {
      const materialIds = CRAFTING_MATERIAL_REWARDS[getBaseDifficulty(difficulty)] ?? CRAFTING_MATERIAL_REWARDS.B!;
      const itemId = pickRandom(materialIds);
      const item = getItem(itemId);
      const amount = convertAmount(baseValue, item.sellPrice! * 3, QUEST_CRAFTING_MATERIAL_REWARD_CAP);
      return { type: 'crafting-material', itemId: item.id, amount };
    }
    case 'affix-sigil': {
      const item = getItem(pickRandom(AFFIX_SIGIL_ITEM_IDS));
      return { type: 'affix-sigil', itemId: item.id, amount: convertAmount(baseValue, AFFIX_SIGIL_UNIT_VALUE, QUEST_AFFIX_SIGIL_REWARD_CAP) };
    }
    case 'breakthrough-sigil':
      // § 36.5.1：固定 1 個。掉率 0.1%，換算數量會讓它變成大宗貨
      return { type: 'breakthrough-sigil', itemId: BREAKTHROUGH_SIGIL_ITEM_ID, amount: 1 };
    case 'buff-potion': {
      const item = getItem(pickRandom(Object.values(BUFF_POTION_CONFIG)).itemId);
      return { type: 'buff-potion', itemId: item.id, amount: convertAmount(baseValue, item.buyPrice!, QUEST_BUFF_POTION_REWARD_CAP) };
    }
    case 'unique-material':
      return {
        type: 'unique-material',
        itemId: uniqueMaterialOf(targetMonster)!,
        amount: randomInt(QUEST_UNIQUE_MATERIAL_REWARD_RANGE.min, QUEST_UNIQUE_MATERIAL_REWARD_RANGE.max),
      };
  }
}

export function generateSingleQuest(
  difficulty: AdventurerQuestDifficulty,
  guildRank: GuildRank,
  index: number,
  rawTownId?: QuestTownId,
): AdventurerQuest {
  const townId = asQuestTown(rawTownId);
  const type = pickQuestType(difficulty);
  let targetArea: string;
  let areaName: string;
  let targetMonster: string | undefined;
  let targetCount: number;
  let avgGold: number;

  // BOSS 分頁沿用同字母一般難度的區域／怪物池（§ 36.3.2）
  const base = getBaseDifficulty(difficulty);
  const areaPool = (townId ? TOWN_AREA_POOLS[townId][base] : undefined) ?? AREA_POOLS[base];
  const monsterPool = (townId ? TOWN_MONSTER_POOLS[townId]?.[base] : undefined) ?? MONSTER_POOLS[base];
  const bossPool = getBossPool(difficulty, townId);

  const materialPool = (townId ? TOWN_MATERIAL_POOLS[townId]?.[base] : undefined) ?? MATERIAL_POOLS[base];

  /** § 36.9 步驟 8：可指定目標不足時一律降級為殲滅任務 */
  const fallbackErrand = (): AdventurerQuest => {
    const areaEntry = pickRandom(areaPool);
    return buildQuest(
      'errand', difficulty, areaEntry.areaId, getAreaDisplayName(areaEntry.areaId), undefined,
      randomInt(KILL_COUNT_RANGE[base].min, KILL_COUNT_RANGE[base].max),
      areaEntry.avgGold, guildRank, index,
    );
  };

  if (type === 'sigil') {
    return buildSigilQuest(difficulty, base, guildRank, index, areaPool);
  }

  if (type === 'deliver') {
    if (materialPool.length === 0) return fallbackErrand();
    const material = pickRandom(materialPool);
    const count = randomInt(DELIVER_COUNT_RANGE.min, DELIVER_COUNT_RANGE.max);
    return buildQuest(
      'deliver', difficulty, '', '', undefined, count,
      averageAreaGold(areaPool), guildRank, index,
      {
        targetItemId: material.itemId,
        // § 36.2.6：交付型以兌換率定價，不用擊殺數
        baseValueOverride: material.sellPrice * count * DELIVER_VALUE_MULTIPLIER,
      },
    );
  }

  if (type === 'multierrand') {
    const areaEntry = pickRandom(areaPool);
    const inArea = monsterPool.filter(m => m.area === areaEntry.areaId);
    if (inArea.length < MULTI_ERRAND_TARGET_RANGE.min) return fallbackErrand();

    const kinds = Math.min(
      randomInt(MULTI_ERRAND_TARGET_RANGE.min, MULTI_ERRAND_TARGET_RANGE.max),
      inArea.length,
    );
    const chosen = shuffle(inArea).slice(0, kinds);
    const total = randomInt(KILL_COUNT_RANGE[base].min, KILL_COUNT_RANGE[base].max);
    const per = Math.floor(total / kinds);
    // 餘數給第一個，總數才對得起 `targetCount`（§ 36.2.8）
    const subTargets = chosen.map((m, i) => ({
      monster: m.name,
      targetCount: i === 0 ? per + (total - per * kinds) : per,
      currentCount: 0,
    }));

    return buildQuest(
      'multierrand', difficulty, areaEntry.areaId, getAreaDisplayName(areaEntry.areaId), undefined,
      total, areaEntry.avgGold, guildRank, index, { subTargets },
    );
  }

  if (type === 'collect') {
    if (monsterPool.length === 0) {
      const areaEntry = pickRandom(areaPool);
      targetArea = areaEntry.areaId;
      areaName = getAreaDisplayName(targetArea);
      avgGold = areaEntry.avgGold;
      targetCount = randomInt(KILL_COUNT_RANGE[base].min, KILL_COUNT_RANGE[base].max);
      return buildQuest('errand', difficulty, targetArea, areaName, undefined, targetCount, avgGold, guildRank, index);
    }
    const monsterEntry = pickRandom(monsterPool);
    targetMonster = monsterEntry.name;
    targetArea = monsterEntry.area;
    areaName = getAreaDisplayName(monsterEntry.area);
    avgGold = areaPool.find(a => a.areaId === monsterEntry.questArea)?.avgGold ?? 50;
    targetCount = randomInt(COLLECT_TARGET_COUNT_RANGE.min, COLLECT_TARGET_COUNT_RANGE.max);
  } else if (type === 'errandboss' || type === 'collectboss') {
    // § 36.9 步驟 7：BOSS 分頁不降級。無可用 BOSS 的城鎮該分頁根本不會生成（見 generateQuestList），
    // 這裡退回全域 BOSS 池只是防禦，全域池必定非空。
    const targets = bossPool.length > 0 ? bossPool : BOSS_POOLS[difficulty as BossQuestDifficulty];
    // § 36.2.5：定時出現的獨特魔物不出素材收集；分頁內無可收集目標時改出殲滅
    const collectable = targets.filter(b => !b.timed);
    const bossType = type === 'collectboss' && collectable.length > 0 ? 'collectboss' : 'errandboss';
    const bossEntry = pickRandom(bossType === 'collectboss' ? collectable : targets);
    targetMonster = bossEntry.name;
    targetArea = bossEntry.area;
    areaName = getAreaDisplayName(targetArea);
    avgGold = bossEntry.avgGold;

    if (bossType === 'errandboss') {
      targetCount = bossEntry.timed
        ? TIMED_UNIQUE_KILL_COUNT
        : randomInt(BOSS_KILL_COUNT_RANGE.min, BOSS_KILL_COUNT_RANGE.max);
    } else {
      targetCount = randomInt(1, BOSS_COLLECT_TARGET_COUNT);
    }
    return buildQuest(bossType, difficulty, targetArea, areaName, targetMonster, targetCount, avgGold, guildRank, index);
  } else {
    const areaEntry = pickRandom(areaPool);
    targetArea = areaEntry.areaId;
    areaName = getAreaDisplayName(targetArea);
    avgGold = areaEntry.avgGold;

    if (type === 'errand') {
      const range = KILL_COUNT_RANGE[base];
      targetCount = randomInt(range.min, range.max);
    } else {
      const range = ENDURANCE_COUNT_RANGE[base];
      targetCount = randomInt(range.min, range.max);
    }
  }

  return buildQuest(type, difficulty, targetArea, areaName, targetMonster, targetCount, avgGold, guildRank, index);
}

interface BuildQuestExtra {
  /** 交付型的目標道具（§ 36.2.6／§ 36.2.7） */
  targetItemId?: number;
  /** 多目標殲滅的子目標（§ 36.2.8） */
  subTargets?: { monster: string; targetCount: number; currentCount: number }[];
  /** 交付素材的基準值不看區域金幣，改由素材售價算（§ 36.9 步驟 2d） */
  baseValueOverride?: number;
  /** 交付印記的獎勵由分頁固定，不抽權重表（§ 36.2.7） */
  fixedReward?: QuestReward;
}

function buildQuest(
  type: AdventurerQuestType,
  difficulty: AdventurerQuestDifficulty,
  targetArea: string,
  areaName: string,
  targetMonster: string | undefined,
  targetCount: number,
  avgGold: number,
  guildRank: GuildRank,
  index: number,
  extra: BuildQuestExtra = {},
): AdventurerQuest {
  const isBossQuest = type === 'errandboss' || type === 'collectboss';
  /*
   * § 36.9 步驟 2d：收集類的 `targetCount` 是**素材個數**不是擊殺數，
   * 基準值要除以掉率換回期望擊殺數 —— 不除的話 40% 掉率等於把每殺報酬
   * 直接砍到殲滅的四成。
   */
  const dropRate = type === 'collect' ? COLLECT_DROP_RATE
    : type === 'collectboss' ? BOSS_COLLECT_DROP_RATE
    : 1;
  const killEquivalent = targetCount / dropRate;
  const baseValue = extra.baseValueOverride
    ?? (isBossQuest ? avgGold * killEquivalent * 3 : avgGold * killEquivalent);
  // 等階只影響獎勵「種類」的權重（§ 36.5.2），不影響數量倍率。
  // 獎勵固定的型別（交付印記）連抽都不抽，抽了只是白轉一次 RNG
  // § 36.5.2：目標是有獨特材料的獨特魔物時，權重表加入獨特材料
  const rewardWeights = isBossQuest && uniqueMaterialOf(targetMonster) !== undefined
    ? [...REWARD_WEIGHTS[guildRank], { type: 'unique-material' as const, weight: UNIQUE_MATERIAL_REWARD_WEIGHT }]
    : REWARD_WEIGHTS[guildRank];
  const reward = extra.fixedReward ?? calculateReward(
    weightedPick(rewardWeights).type,
    baseValue,
    difficulty,
    targetMonster,
  );
  // § 36.4.2：BOSS 分頁與一般分頁各有一張基底貢獻表
  const baseContribution = isBossQuest
    ? BOSS_CONTRIBUTION_POINTS[toBossDifficulty(difficulty)][type as 'errandboss' | 'collectboss']
    : CONTRIBUTION_POINTS[getBaseDifficulty(difficulty)][
      type as 'errand' | 'collect' | 'endurance' | 'multierrand' | 'deliver' | 'sigil'
    ];
  const areaBonus = Math.floor(avgGold / 10);
  const contributionPoints = baseContribution + areaBonus;
  const title = generateQuestTitle(type);
  const description = generateQuestDescription(
    type, areaName, targetMonster, targetCount,
    { itemId: extra.targetItemId, subTargets: extra.subTargets },
  );

  return {
    id: `adv-${difficulty}-${index}-${Date.now()}-${random().toString(36).slice(2, 6)}`,
    type,
    difficulty,
    status: 'available',
    title,
    description,
    targetArea,
    targetMonster,
    targetCount,
    currentCount: 0,
    reward,
    contributionPoints,
    ...(extra.targetItemId != null ? { targetItemId: extra.targetItemId } : {}),
    ...(extra.subTargets ? { subTargets: extra.subTargets } : {}),
  };
}

/** 交付型沒有目標區域，額外貢獻改用該難度區域池的平均金幣（§ 36.4.2） */
function averageAreaGold(areaPool: { avgGold: number }[]): number {
  if (areaPool.length === 0) return 0;
  return Math.floor(areaPool.reduce((sum, a) => sum + a.avgGold, 0) / areaPool.length);
}

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * § 36.2.7 交付印記：交付數量與獎勵都由分頁固定，完全不看區域，也不抽獎勵權重表。
 *
 * D／C 沒有印記可換（Lv.31 前拿不到詞綴印記），改給金幣。
 */
function buildSigilQuest(
  difficulty: AdventurerQuestDifficulty,
  base: ReturnType<typeof getBaseDifficulty>,
  guildRank: GuildRank,
  index: number,
  areaPool: { avgGold: number }[],
): AdventurerQuest {
  const config = SIGIL_QUEST_TABLE[base];
  const deliverItem = getItem(pickRandom(SIGIL_DELIVER_ITEM_IDS));

  let count: number;
  let reward: QuestReward;

  if (config.exchangeRate && config.rewardCount && config.rewardType) {
    const rate = randomInt(config.exchangeRate.min, config.exchangeRate.max);
    const rewardCount = randomInt(config.rewardCount.min, config.rewardCount.max);
    count = rate * rewardCount;
    reward = config.rewardType === 'breakthrough-sigil'
      ? { type: 'breakthrough-sigil', itemId: BREAKTHROUGH_SIGIL_ITEM_ID, amount: rewardCount }
      : { type: 'affix-sigil', itemId: pickRandom(AFFIX_SIGIL_ITEM_IDS), amount: rewardCount };
  } else {
    count = randomInt(config.deliverCount!.min, config.deliverCount!.max);
    reward = {
      type: 'gold',
      amount: settleQuestGold(Math.floor(deliverItem.sellPrice! * count * config.goldMultiplier!)),
    };
  }

  return buildQuest(
    'sigil', difficulty, '', '', undefined, count,
    averageAreaGold(areaPool), guildRank, index,
    { targetItemId: deliverItem.id, fixedReward: reward },
  );
}

export function generateQuestList(
  difficulty: AdventurerQuestDifficulty,
  guildRank: GuildRank,
  rawTownId?: QuestTownId,
): AdventurerQuest[] {
  const townId = asQuestTown(rawTownId);
  // § 36.6.1：該城鎮該難度無可用 BOSS 時整個分頁不顯示，不產生降級後的殲滅任務
  if (isBossDifficulty(difficulty) && getBossPool(difficulty, townId).length === 0) return [];
  const count = randomInt(7, 9);
  const quests: AdventurerQuest[] = [];
  for (let i = 0; i < count; i++) {
    quests.push(generateSingleQuest(difficulty, guildRank, i, townId));
  }
  return quests;
}

export function acceptQuest(
  activeQuests: AdventurerQuest[],
  quest: AdventurerQuest,
): AdventurerQuest[] | null {
  if (activeQuests.length >= MAX_ACTIVE_ADVENTURER_QUESTS) return null;
  if (activeQuests.some(q => q.id === quest.id)) return null;
  return [...activeQuests, { ...quest, status: 'active' }];
}

export function abandonQuest(
  activeQuests: AdventurerQuest[],
  questId: string,
  guildProgress: GuildProgress,
): { activeQuests: AdventurerQuest[]; guildProgress: GuildProgress } {
  const quest = activeQuests.find(q => q.id === questId);
  if (!quest) return { activeQuests, guildProgress };

  const newPoints = Math.max(0, guildProgress.points - quest.contributionPoints);
  const newRank = getRankForPoints(newPoints);

  return {
    activeQuests: activeQuests.filter(q => q.id !== questId),
    guildProgress: { rank: newRank, points: newPoints },
  };
}

export function updateQuestProgress(
  activeQuests: AdventurerQuest[],
  currentArea: string,
  monsterName: string,
  killCount: number,
): AdventurerQuest[] {
  return activeQuests.map(quest => {
    if (quest.status !== 'active') return quest;

    /*
     * § 36.2.8：多目標殲滅要**區域與怪物名稱都符合**，而且逐項計數 ——
     * 只加總數會讓玩家把一種怪打爆就完成，指定三種等於白寫。
     */
    if (quest.type === 'multierrand' && quest.subTargets) {
      if (quest.targetArea !== currentArea) return quest;
      let changed = false;
      const subTargets = quest.subTargets.map(sub => {
        if (sub.monster !== monsterName || sub.currentCount >= sub.targetCount) return sub;
        changed = true;
        return { ...sub, currentCount: Math.min(sub.currentCount + killCount, sub.targetCount) };
      });
      if (!changed) return quest;
      const total = subTargets.reduce((sum, s) => sum + s.currentCount, 0);
      const done = subTargets.every(s => s.currentCount >= s.targetCount);
      return {
        ...quest,
        subTargets,
        currentCount: total,
        status: done ? 'completable' as const : 'active' as const,
      };
    }

    let shouldUpdate = false;

    if (quest.type === 'errand' || quest.type === 'endurance') {
      if (quest.targetArea === currentArea) {
        shouldUpdate = true;
      }
    } else if (quest.type === 'errandboss') {
      // § 36.11：BOSS／獨特魔物只認名稱，跨樓層地圖組任一樓層皆計入
      if (quest.targetMonster === monsterName) {
        shouldUpdate = true;
      }
    }

    if (!shouldUpdate) return quest;

    const newCount = Math.min(quest.currentCount + killCount, quest.targetCount);
    const newStatus = newCount >= quest.targetCount ? 'completable' as const : 'active' as const;
    return { ...quest, currentCount: newCount, status: newStatus };
  });
}

export function updateCollectQuestProgress(
  activeQuests: AdventurerQuest[],
  monsterName: string,
  amount: number,
): AdventurerQuest[] {
  return activeQuests.map(quest => {
    if (quest.status !== 'active') return quest;
    if (quest.type !== 'collect' && quest.type !== 'collectboss') return quest;
    if (quest.targetMonster !== monsterName) return quest;

    const newCount = Math.min(quest.currentCount + amount, quest.targetCount);
    const newStatus = newCount >= quest.targetCount ? 'completable' as const : 'active' as const;
    return { ...quest, currentCount: newCount, status: newStatus };
  });
}

export function rollCollectMaterialDrop(
  activeQuests: AdventurerQuest[],
  monsterName: string,
): boolean {
  const hasActiveBossCollect = activeQuests.some(
    q => q.type === 'collectboss' && q.status === 'active' && q.targetMonster === monsterName
  );
  if (hasActiveBossCollect) return random() < BOSS_COLLECT_DROP_RATE;

  const hasActiveCollect = activeQuests.some(
    q => q.type === 'collect' && q.status === 'active' && q.targetMonster === monsterName
  );
  if (!hasActiveCollect) return false;
  return random() < COLLECT_DROP_RATE;
}

/**
 * 交付型任務**不累積進度**，可交付與否每次由當下背包算（§ 36.11）。
 *
 * 與製作任務同一條規則：事後把素材賣掉，可交付狀態就即時消失，不做鎖定。
 */
export function isDeliverQuestSatisfied(quest: AdventurerQuest, bagItems: BagItem[]): boolean {
  if (!isDeliverQuestType(quest.type) || quest.targetItemId == null) return false;
  return hasBagItem(bagItems, quest.targetItemId, quest.targetCount);
}

export function completeQuest(
  activeQuests: AdventurerQuest[],
  questId: string,
  guildProgress: GuildProgress,
  /** 交付型必須帶背包：交不出東西就不算完成 */
  bagItems: BagItem[] = [],
): {
  activeQuests: AdventurerQuest[];
  guildProgress: GuildProgress;
  reward: QuestReward | null;
  /** 交付型要扣掉的道具，呼叫端負責從背包扣除 */
  consumed?: { itemId: number; amount: number };
} {
  const quest = activeQuests.find(q => q.id === questId);
  if (!quest) return { activeQuests, guildProgress, reward: null };

  const isDeliver = isDeliverQuestType(quest.type);
  if (isDeliver ? !isDeliverQuestSatisfied(quest, bagItems) : quest.status !== 'completable') {
    return { activeQuests, guildProgress, reward: null };
  }

  const newPoints = guildProgress.points + quest.contributionPoints;
  const newRank = getRankForPoints(newPoints);

  return {
    activeQuests: activeQuests.filter(q => q.id !== questId),
    guildProgress: { rank: newRank, points: newPoints },
    reward: quest.reward,
    ...(isDeliver ? { consumed: { itemId: quest.targetItemId!, amount: quest.targetCount } } : {}),
  };
}

export function getPointsToNextRank(guildProgress: GuildProgress): number | null {
  const currentIdx = getRankIndex(guildProgress.rank);
  if (currentIdx >= GUILD_RANK_ORDER.length - 1) return null;
  const nextRank = GUILD_RANK_ORDER[currentIdx + 1];
  return GUILD_RANK_THRESHOLDS[nextRank] - guildProgress.points;
}
