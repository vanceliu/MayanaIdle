import { MONSTER_SEEDS } from '../db/seed/monsterSeeds';
import { ITEM_DEFINITIONS } from '../db/seed/itemSeeds';
import { DROP_TABLE_SEEDS } from '../db/seed/dropSeeds';

export type AdventurerQuestType =
  | 'errand' | 'collect' | 'endurance' | 'errandboss' | 'collectboss'
  /** 多目標殲滅：同一區域 2~3 種怪各 N 隻（§ 36.2.8） */
  | 'multierrand'
  /** 交付素材（§ 36.2.6）、交付印記（§ 36.2.7）。兩者都不累積進度，看當下背包 */
  | 'deliver' | 'sigil';

/** 交付型任務：進度不累積，需求由當下背包即時計算（§ 36.11） */
export function isDeliverQuestType(type: AdventurerQuestType): boolean {
  return type === 'deliver' || type === 'sigil';
}
/** 一般任務分頁（errand／collect／endurance） */
export type BaseQuestDifficulty = 'D' | 'C' | 'B' | 'A' | 'S';
/** BOSS 任務分頁（errandboss／collectboss），目標含獨特魔物（§ 36.3.2） */
export type BossQuestDifficulty = 'B+' | 'A+' | 'S+';
export type AdventurerQuestDifficulty = BaseQuestDifficulty | BossQuestDifficulty;
export type AdventurerQuestStatus = 'available' | 'active' | 'completable';
export type GuildRank = 'F' | 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'SS' | 'US';
export type QuestTownId = 'neutral-town' | 'elsarth-town' | 'varden-town' | 'greyridge-town';

export type RewardType =
  | 'gold' | 'potion' | 'quality-stone' | 'enhancement-stone'
  | 'weapon-scroll' | 'armor-scroll' | 'crafting-material'
  /** 混沌／重刻／新增／封印／腐化／刪除印記，發放時隨機取一種（§ 36.5.1） */
  | 'affix-sigil'
  /** 突破印記，固定 1 個（§ 36.5.1） */
  | 'breakthrough-sigil'
  /** 增益藥水（回魔／爆擊／回血／慎重），發放時隨機取一種（§ 36.5.1） */
  | 'buff-potion'
  /** 目標獨特魔物的獨特材料，只在目標是獨特魔物時加入權重表（§ 36.5.2） */
  | 'unique-material';

export interface QuestReward {
  type: RewardType;
  /** 獎勵道具的 `ITEM_DEFINITIONS` id（`gold` 沒有）。名稱一律由 id 反查（§ 99.1） */
  itemId?: number;
  amount: number;
}

export interface AdventurerQuest {
  id: string;
  type: AdventurerQuestType;
  difficulty: AdventurerQuestDifficulty;
  status: AdventurerQuestStatus;
  title: string;
  description: string;
  targetArea: string;
  targetMonster?: string;
  targetCount: number;
  currentCount: number;
  reward: QuestReward;
  contributionPoints: number;
  /**
   * 交付型的目標道具 id（§ 36.2.6／§ 36.2.7）。
   * 一律存 id，名稱由 seed 反查（`99-ai-constraints.md` § 99.1 第 7 條）
   */
  targetItemId?: number;
  /** 多目標殲滅的各個子目標（§ 36.2.8）。`targetCount` 存的是總擊殺數 */
  subTargets?: { monster: string; targetCount: number; currentCount: number }[];
}

export interface GuildProgress {
  rank: GuildRank;
  points: number;
}

export const MAX_ACTIVE_ADVENTURER_QUESTS = 4;

/** § 36.6.3：手動刷新單一分頁的貢獻代價 */
export const QUEST_BOARD_REFRESH_COST = 50;

export const GUILD_RANK_ORDER: GuildRank[] = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'US'];

export const GUILD_RANK_THRESHOLDS: Record<GuildRank, number> = {
  F: 0,
  E: 200,
  D: 600,
  C: 1800,
  B: 5000,
  A: 15000,
  S: 100000,
  SS: 500000,
  US: 10000000,
};

/** § 36.4.2 基底貢獻表（一般分頁） */
export const CONTRIBUTION_POINTS: Record<
  BaseQuestDifficulty,
  Record<'errand' | 'collect' | 'endurance' | 'multierrand' | 'deliver' | 'sigil', number>
> = {
  D: { errand: 10, collect: 20, endurance: 30, multierrand: 12, deliver: 20, sigil: 20 },
  C: { errand: 15, collect: 30, endurance: 45, multierrand: 18, deliver: 30, sigil: 30 },
  B: { errand: 30, collect: 45, endurance: 60, multierrand: 36, deliver: 45, sigil: 45 },
  A: { errand: 80, collect: 100, endurance: 120, multierrand: 96, deliver: 100, sigil: 100 },
  S: { errand: 150, collect: 160, endurance: 180, multierrand: 180, deliver: 160, sigil: 160 },
};

/** § 36.4.2 基底貢獻表（BOSS 分頁），數值與拆分前的 B/A/S 相同 */
export const BOSS_CONTRIBUTION_POINTS: Record<BossQuestDifficulty, Record<'errandboss' | 'collectboss', number>> = {
  'B+': { errandboss: 80, collectboss: 100 },
  'A+': { errandboss: 150, collectboss: 200 },
  'S+': { errandboss: 200, collectboss: 250 },
};

export const QUEST_TYPE_WEIGHTS = {
  errand: 30, collect: 25, endurance: 20, multierrand: 15, deliver: 5, sigil: 5,
};
export const QUEST_TYPE_WEIGHTS_BOSS = { errandboss: 50, collectboss: 50 };

/** 一般難度 → 對應的 BOSS 分頁（§ 36.3.2） */
export const BOSS_DIFFICULTY_OF: Record<'B' | 'A' | 'S', BossQuestDifficulty> = {
  B: 'B+',
  A: 'A+',
  S: 'S+',
};

/** 分頁顯示順序（§ 36.6.1） */
export const QUEST_DIFFICULTY_ORDER: AdventurerQuestDifficulty[] = ['D', 'C', 'B', 'B+', 'A', 'A+', 'S', 'S+'];

/** 空任務板：每個分頁一個欄位，難度清單只有 `QUEST_DIFFICULTY_ORDER` 一個出處 */
export function createEmptyQuestBoard(): Record<AdventurerQuestDifficulty, AdventurerQuest[]> {
  return Object.fromEntries(
    QUEST_DIFFICULTY_ORDER.map(d => [d, [] as AdventurerQuest[]]),
  ) as Record<AdventurerQuestDifficulty, AdventurerQuest[]>;
}

export function isBossDifficulty(difficulty: AdventurerQuestDifficulty): difficulty is BossQuestDifficulty {
  return difficulty.endsWith('+');
}

/** BOSS 分頁沒有自己的區域／怪物／數值表，一律回退到同字母的一般難度 */
export function getBaseDifficulty(difficulty: AdventurerQuestDifficulty): BaseQuestDifficulty {
  return (isBossDifficulty(difficulty) ? difficulty.slice(0, -1) : difficulty) as BaseQuestDifficulty;
}

export const KILL_COUNT_RANGE: Record<BaseQuestDifficulty, { min: number; max: number }> = {
  D: { min: 15, max: 20 },
  C: { min: 15, max: 20 },
  B: { min: 20, max: 25 },
  A: { min: 20, max: 30 },
  S: { min: 25, max: 30 },
};

export const ENDURANCE_COUNT_RANGE: Record<BaseQuestDifficulty, { min: number; max: number }> = {
  D: { min: 50, max: 60 },
  C: { min: 55, max: 70 },
  B: { min: 60, max: 80 },
  A: { min: 70, max: 90 },
  S: { min: 80, max: 100 },
};

export const COLLECT_TARGET_COUNT_RANGE = { min: 1, max: 5 };
export const COLLECT_DROP_RATE = 0.4;
export const BOSS_KILL_COUNT_RANGE = { min: 1, max: 3 };
/** § 36.2.4：定時出現的獨特魔物，殲滅數固定 */
export const TIMED_UNIQUE_KILL_COUNT = 1;
export const BOSS_COLLECT_TARGET_COUNT = 3;
export const BOSS_COLLECT_DROP_RATE = 0.3;

/** § 36.2.8：同一區域指定幾種怪。總擊殺數沿用 `KILL_COUNT_RANGE` */
export const MULTI_ERRAND_TARGET_RANGE = { min: 2, max: 3 };
/** § 36.2.6：交付素材的目標個數，與難度無關 */
export const DELIVER_COUNT_RANGE = { min: 3, max: 10 };
/** § 36.2.6：交付素材的基準值倍率。低於這個倍率玩家會選擇直接賣掉 */
export const DELIVER_VALUE_MULTIPLIER = 3;

/** § 36.2.7：可交付的印記（工藝、精鍊），生成時隨機指定一種 */
export const SIGIL_DELIVER_ITEM_IDS = [9, 10];
/** § 36.5.1：報酬用的詞綴印記（混沌、重刻、新增、封印、腐化、刪除），發放時隨機一種 */
export const AFFIX_SIGIL_ITEM_IDS = [147, 149, 161, 162, 228, 229];
/** § 36.5.1：工藝／精鍊印記獎勵的換算單價（金/個） */
export const CRAFT_SIGIL_UNIT_VALUE = 2000;
/** § 36.5.1：詞綴印記獎勵的換算單價（金/個） */
export const AFFIX_SIGIL_UNIT_VALUE = 10000;
/** § 36.5.1：任務獎勵數量上限（金幣上限見 `systems/globalRates.ts`） */
export const QUEST_POTION_REWARD_CAP = 100;
export const BOSS_QUEST_POTION_REWARD_CAP = 150;
export const QUEST_CRAFTING_MATERIAL_REWARD_CAP = 50;
export const QUEST_SIGIL_REWARD_CAP = 5;
export const QUEST_AFFIX_SIGIL_REWARD_CAP = 2;
export const QUEST_BUFF_POTION_REWARD_CAP = 10;
/** § 36.5.1：獨特材料獎勵數量（不換算） */
export const QUEST_UNIQUE_MATERIAL_REWARD_RANGE = { min: 1, max: 5 } as const;
/** § 36.5.2：目標是獨特魔物時加入權重表的獨特材料權重 */
export const UNIQUE_MATERIAL_REWARD_WEIGHT = 15;
/** § 36.2.7：突破印記 */
export const BREAKTHROUGH_SIGIL_ITEM_ID = 150;

/**
 * § 36.2.7 交付印記的分頁對照。
 *
 * `exchangeRate` 是「幾個換一個」，`rewardCount` 是這張任務最多換幾個；
 * D～A 沒有印記可換，改給金幣（`goldMultiplier` × 印記賣價 × 交付數量）。
 */
export const SIGIL_QUEST_TABLE: Record<BaseQuestDifficulty, {
  exchangeRate?: { min: number; max: number };
  rewardCount?: { min: number; max: number };
  rewardType?: RewardType;
  deliverCount?: { min: number; max: number };
  goldMultiplier?: number;
}> = {
  D: { deliverCount: { min: 8, max: 12 }, goldMultiplier: 5 },
  C: { deliverCount: { min: 8, max: 12 }, goldMultiplier: 5 },
  B: { deliverCount: { min: 8, max: 12 }, goldMultiplier: 5 },
  A: { deliverCount: { min: 8, max: 12 }, goldMultiplier: 5 },
  S: { exchangeRate: { min: 10, max: 15 }, rewardCount: { min: 1, max: 2 }, rewardType: 'breakthrough-sigil' },
};

export interface AreaPoolEntry {
  areaId: string;
  areaName: string;
  avgGold: number;
}

function createFloorAreaEntries(
  baseId: string,
  baseName: string,
  floors: number[],
  avgGold: number,
): AreaPoolEntry[] {
  return floors.map(floor => ({
    areaId: `${baseId}-${floor}f`,
    areaName: `${baseName}${floor}樓`,
    avgGold,
  }));
}

export const AREA_POOLS: Record<BaseQuestDifficulty, AreaPoolEntry[]> = {
  D: [
    { areaId: 'dawn-plains', areaName: '曙光草原', avgGold: 30 },
    { areaId: 'green-valley', areaName: '翠綠谷地', avgGold: 57 },
  ],
  C: [
    { areaId: 'wind-woods', areaName: '風語林地', avgGold: 69 },
    { areaId: 'misty-swamp', areaName: '迷霧沼澤', avgGold: 78 },
    { areaId: 'trial-highlands', areaName: '試煉高地', avgGold: 90 },
  ],
  B: [
    { areaId: 'trial-highlands-top', areaName: '試煉高地頂部', avgGold: 115 },
    { areaId: 'snow-field', areaName: '雪原地帶', avgGold: 140 },
    { areaId: 'snow-field-deep', areaName: '雪原地帶深處', avgGold: 160 },
    ...createFloorAreaEntries('ivory-tower', '象牙塔', [1, 2, 3], 170),
  ],
  A: [
    { areaId: 'demon-forest', areaName: '妖魔森林', avgGold: 160 },
    { areaId: 'rotleaf-path', areaName: '腐葉林道', avgGold: 175 },
    { areaId: 'demon-altar', areaName: '妖魔祭壇', avgGold: 190 },
    { areaId: 'mirror-forest', areaName: '明鏡森林', avgGold: 160 },
    { areaId: 'glimmer-shore', areaName: '幻光湖畔', avgGold: 175 },
    { areaId: 'shattered-mirror', areaName: '碎鏡深林', avgGold: 190 },
    { areaId: 'dragon-valley-outskirts', areaName: '龍之谷外圍', avgGold: 120 },
    { areaId: 'dragon-valley-surface', areaName: '龍之谷', avgGold: 160 },
    { areaId: 'ancient-battlefield', areaName: '遠古戰場', avgGold: 275 },
    ...createFloorAreaEntries('ivory-tower', '象牙塔', [4, 5], 200),
    ...createFloorAreaEntries('misty-cave', '朦朧洞窟', [1, 2, 3], 250),
    ...createFloorAreaEntries('underwater-prison', '水下監獄', [1, 2, 3, 4], 250),
    ...createFloorAreaEntries('dragon-valley', '龍谷地間', [1, 2, 3, 4, 5, 6, 7], 250),
    { areaId: 'hundred-pillar-1-10f', areaName: '百柱塔 1-10F', avgGold: 275 },
    { areaId: 'hundred-pillar-11-20f', areaName: '百柱塔 11-20F', avgGold: 290 },
    { areaId: 'hundred-pillar-21-30f', areaName: '百柱塔 21-30F', avgGold: 300 },
    ...createFloorAreaEntries('ancient-dungeon', '遠古地監', [1, 2, 3, 4, 5, 6], 280),
  ],
  S: [
    { areaId: 'hundred-pillar-31-40f', areaName: '百柱塔 31-40F', avgGold: 350 },
    { areaId: 'hundred-pillar-41-50f', areaName: '百柱塔 41-50F', avgGold: 370 },
    { areaId: 'hundred-pillar-51-60f', areaName: '百柱塔 51-60F', avgGold: 390 },
    { areaId: 'hundred-pillar-61-70f', areaName: '百柱塔 61-70F', avgGold: 420 },
    { areaId: 'hundred-pillar-71-80f', areaName: '百柱塔 71-80F', avgGold: 430 },
    { areaId: 'hundred-pillar-81-90f', areaName: '百柱塔 81-90F', avgGold: 440 },
    { areaId: 'hundred-pillar-91-100f', areaName: '百柱塔 91-100F', avgGold: 450 },
    ...createFloorAreaEntries('ancient-dungeon', '遠古地監', [7, 8, 9], 400),
  ],
};

/**
 * 龍之谷與百柱塔是灰脊城鎮的守備範圍（§ 36.12.2）——
 * 兩陣營城鎮的 S 池因此只剩遠古地監深層。
 */
const CENTRAL_S_POOL: AreaPoolEntry[] = createFloorAreaEntries('ancient-dungeon', '遠古地監', [7, 8, 9], 400);

export const TOWN_AREA_POOLS: Record<QuestTownId, Partial<Record<BaseQuestDifficulty, AreaPoolEntry[]>>> = {
  'neutral-town': {
    D: AREA_POOLS.D,
    C: AREA_POOLS.C,
    B: AREA_POOLS.B,
    A: [
      ...createFloorAreaEntries('ivory-tower', '象牙塔', [4, 5], 200),
    ],
  },
  'elsarth-town': {
    A: [
      { areaId: 'demon-forest', areaName: '妖魔森林', avgGold: 160 },
      { areaId: 'rotleaf-path', areaName: '腐葉林道', avgGold: 175 },
      { areaId: 'demon-altar', areaName: '妖魔祭壇', avgGold: 190 },
      { areaId: 'ancient-battlefield', areaName: '遠古戰場', avgGold: 275 },
      ...createFloorAreaEntries('misty-cave', '朦朧洞窟', [1, 2, 3], 250),
      ...createFloorAreaEntries('ancient-dungeon', '遠古地監', [1, 2, 3, 4, 5, 6], 280),
    ],
    S: CENTRAL_S_POOL,
  },
  'varden-town': {
    A: [
      { areaId: 'mirror-forest', areaName: '明鏡森林', avgGold: 160 },
      { areaId: 'glimmer-shore', areaName: '幻光湖畔', avgGold: 175 },
      { areaId: 'shattered-mirror', areaName: '碎鏡深林', avgGold: 190 },
      { areaId: 'ancient-battlefield', areaName: '遠古戰場', avgGold: 275 },
      ...createFloorAreaEntries('underwater-prison', '水下監獄', [1, 2, 3, 4], 250),
      ...createFloorAreaEntries('ancient-dungeon', '遠古地監', [1, 2, 3, 4, 5, 6], 280),
    ],
    S: CENTRAL_S_POOL,
  },
  'greyridge-town': {
    A: [
      { areaId: 'ancient-battlefield', areaName: '遠古戰場', avgGold: 275 },
      { areaId: 'dragon-valley-outskirts', areaName: '龍之谷外圍', avgGold: 120 },
      { areaId: 'dragon-valley-surface', areaName: '龍之谷', avgGold: 160 },
      ...createFloorAreaEntries('dragon-valley', '龍谷地間', [1, 2, 3, 4, 5, 6, 7], 250),
      { areaId: 'hundred-pillar-1-10f', areaName: '百柱塔 1-10F', avgGold: 275 },
      { areaId: 'hundred-pillar-11-20f', areaName: '百柱塔 11-20F', avgGold: 290 },
      { areaId: 'hundred-pillar-21-30f', areaName: '百柱塔 21-30F', avgGold: 300 },
      ...createFloorAreaEntries('ancient-dungeon', '遠古地監', [1, 2, 3, 4, 5, 6], 280),
    ],
    S: AREA_POOLS.S,
  },
};

const QUEST_AREA_MAPPING: Record<string, { questArea: string; difficulty: BaseQuestDifficulty }> = {
  'dawn-plains': { questArea: 'dawn-plains', difficulty: 'D' },
  'green-valley': { questArea: 'green-valley', difficulty: 'D' },
  'wind-woods': { questArea: 'wind-woods', difficulty: 'C' },
  'misty-swamp': { questArea: 'misty-swamp', difficulty: 'C' },
  'trial-highlands': { questArea: 'trial-highlands', difficulty: 'C' },
  'trial-highlands-top': { questArea: 'trial-highlands-top', difficulty: 'B' },
  'snow-field': { questArea: 'snow-field', difficulty: 'B' },
  'snow-field-deep': { questArea: 'snow-field-deep', difficulty: 'B' },
  'ivory-tower-1f': { questArea: 'ivory-tower-1f', difficulty: 'B' },
  'ivory-tower-2f': { questArea: 'ivory-tower-2f', difficulty: 'B' },
  'ivory-tower-3f': { questArea: 'ivory-tower-3f', difficulty: 'B' },
  'ivory-tower-4f': { questArea: 'ivory-tower-4f', difficulty: 'A' },
  'ivory-tower-5f': { questArea: 'ivory-tower-5f', difficulty: 'A' },
  'demon-forest': { questArea: 'demon-forest', difficulty: 'A' },
  'rotleaf-path': { questArea: 'rotleaf-path', difficulty: 'A' },
  'demon-altar': { questArea: 'demon-altar', difficulty: 'A' },
  'mirror-forest': { questArea: 'mirror-forest', difficulty: 'A' },
  'glimmer-shore': { questArea: 'glimmer-shore', difficulty: 'A' },
  'shattered-mirror': { questArea: 'shattered-mirror', difficulty: 'A' },
  'dragon-valley-outskirts': { questArea: 'dragon-valley-outskirts', difficulty: 'A' },
  'dragon-valley-surface': { questArea: 'dragon-valley-surface', difficulty: 'A' },
  'ancient-battlefield': { questArea: 'ancient-battlefield', difficulty: 'A' },
  'misty-cave-1f': { questArea: 'misty-cave-1f', difficulty: 'A' },
  'misty-cave-2f': { questArea: 'misty-cave-2f', difficulty: 'A' },
  'misty-cave-3f': { questArea: 'misty-cave-3f', difficulty: 'A' },
  'underwater-prison-1f': { questArea: 'underwater-prison-1f', difficulty: 'A' },
  'underwater-prison-2f': { questArea: 'underwater-prison-2f', difficulty: 'A' },
  'underwater-prison-3f': { questArea: 'underwater-prison-3f', difficulty: 'A' },
  'underwater-prison-4f': { questArea: 'underwater-prison-4f', difficulty: 'A' },
  'dragon-valley-1f': { questArea: 'dragon-valley-1f', difficulty: 'A' },
  'dragon-valley-2f': { questArea: 'dragon-valley-2f', difficulty: 'A' },
  'dragon-valley-3f': { questArea: 'dragon-valley-3f', difficulty: 'A' },
  'dragon-valley-4f': { questArea: 'dragon-valley-4f', difficulty: 'A' },
  'dragon-valley-5f': { questArea: 'dragon-valley-5f', difficulty: 'A' },
  'dragon-valley-6f': { questArea: 'dragon-valley-6f', difficulty: 'A' },
  'dragon-valley-7f': { questArea: 'dragon-valley-7f', difficulty: 'A' },
  'hundred-pillar-1-10f': { questArea: 'hundred-pillar-1-10f', difficulty: 'A' },
  'hundred-pillar-11-20f': { questArea: 'hundred-pillar-11-20f', difficulty: 'A' },
  'hundred-pillar-21-30f': { questArea: 'hundred-pillar-21-30f', difficulty: 'A' },
  'ancient-dungeon-1f': { questArea: 'ancient-dungeon-1f', difficulty: 'A' },
  'ancient-dungeon-2f': { questArea: 'ancient-dungeon-2f', difficulty: 'A' },
  'ancient-dungeon-3f': { questArea: 'ancient-dungeon-3f', difficulty: 'A' },
  'ancient-dungeon-4f': { questArea: 'ancient-dungeon-4f', difficulty: 'A' },
  'ancient-dungeon-5f': { questArea: 'ancient-dungeon-5f', difficulty: 'A' },
  'ancient-dungeon-6f': { questArea: 'ancient-dungeon-6f', difficulty: 'A' },
  'hundred-pillar-31-40f': { questArea: 'hundred-pillar-31-40f', difficulty: 'S' },
  'hundred-pillar-41-50f': { questArea: 'hundred-pillar-41-50f', difficulty: 'S' },
  'hundred-pillar-51-60f': { questArea: 'hundred-pillar-51-60f', difficulty: 'S' },
  'hundred-pillar-61-70f': { questArea: 'hundred-pillar-61-70f', difficulty: 'S' },
  'hundred-pillar-71-80f': { questArea: 'hundred-pillar-71-80f', difficulty: 'S' },
  'hundred-pillar-81-90f': { questArea: 'hundred-pillar-81-90f', difficulty: 'S' },
  'hundred-pillar-91-100f': { questArea: 'hundred-pillar-91-100f', difficulty: 'S' },
  'ancient-dungeon-7f': { questArea: 'ancient-dungeon-7f', difficulty: 'S' },
  'ancient-dungeon-8f': { questArea: 'ancient-dungeon-8f', difficulty: 'S' },
  'ancient-dungeon-9f': { questArea: 'ancient-dungeon-9f', difficulty: 'S' },
};

function buildMonsterPools(): Record<BaseQuestDifficulty, { name: string; area: string; questArea: string }[]> {
  const pools: Record<BaseQuestDifficulty, Map<string, { name: string; area: string; questArea: string }>> = {
    D: new Map(), C: new Map(), B: new Map(), A: new Map(), S: new Map(),
  };

  for (const monster of MONSTER_SEEDS) {
    // 可指定怪物不含 Boss 與獨特魔物（`36-quest-system.md` § 36.8.0）
    if (monster.isBoss || monster.isUnique) continue;
    const mapping = QUEST_AREA_MAPPING[monster.area];
    if (!mapping) continue;
    const key = `${monster.name}|${monster.area}`;
    if (!pools[mapping.difficulty].has(key)) {
      pools[mapping.difficulty].set(key, { name: monster.name, area: monster.area, questArea: mapping.questArea });
    }
  }

  return {
    D: [...pools.D.values()],
    C: [...pools.C.values()],
    B: [...pools.B.values()],
    A: [...pools.A.values()],
    S: [...pools.S.values()],
  };
}

export const MONSTER_POOLS: Record<BaseQuestDifficulty, { name: string; area: string; questArea: string }[]> = buildMonsterPools();

export interface MaterialPoolEntry {
  itemId: number;
  area: string;
  sellPrice: number;
}

/**
 * § 36.2.6 交付素材的可指定素材 —— 由**掉落表**推導，不另行維護名單。
 *
 * 只收 `category === 'material'`：印記與藥水雖然也在掉落表裡，但它們不是製作素材，
 * 交付印記走自己的型別（§ 36.2.7）。
 */
function buildMaterialPools(): Record<BaseQuestDifficulty, MaterialPoolEntry[]> {
  const pools: Record<BaseQuestDifficulty, Map<string, MaterialPoolEntry>> = {
    D: new Map(), C: new Map(), B: new Map(), A: new Map(), S: new Map(),
  };

  for (const drop of DROP_TABLE_SEEDS) {
    if (drop.itemType !== 'item' || drop.itemTemplateId == null) continue;
    const mapping = QUEST_AREA_MAPPING[drop.area];
    if (!mapping) continue;
    const item = ITEM_DEFINITIONS.find(i => i.id === drop.itemTemplateId);
    if (!item || item.category !== 'material' || !item.sellPrice) continue;
    const key = `${item.id}|${drop.area}`;
    if (!pools[mapping.difficulty].has(key)) {
      pools[mapping.difficulty].set(key, { itemId: item.id, area: drop.area, sellPrice: item.sellPrice });
    }
  }

  return {
    D: [...pools.D.values()],
    C: [...pools.C.values()],
    B: [...pools.B.values()],
    A: [...pools.A.values()],
    S: [...pools.S.values()],
  };
}

export const MATERIAL_POOLS: Record<BaseQuestDifficulty, MaterialPoolEntry[]> = buildMaterialPools();

/** BOSS 分頁的可指定目標：BOSS 或獨特魔物（§ 36.3.2） */
export interface BossPoolEntry {
  name: string;
  /** 任務目標區域（§ 36.8.2 區域欄） */
  area: string;
  avgGold: number;
  level: number;
  rank: 'boss' | 'unique';
  /** 定時出現（`every10min`／`halfHourGroup`）的獨特魔物：殲滅固定 1 隻、不出素材收集（§ 36.2.4、§ 36.2.5） */
  timed: boolean;
}

interface BossQuestConfig {
  monsterName: string;
  difficulty: BossQuestDifficulty;
  questArea: string;
  avgGold: number;
}

const BOSS_QUEST_CONFIG: BossQuestConfig[] = [
  { monsterName: '試煉飛龍', difficulty: 'B+', questArea: 'trial-highlands-top', avgGold: 2500 },
  { monsterName: '雪地之主', difficulty: 'B+', questArea: 'snow-field-deep', avgGold: 3000 },
  { monsterName: '象牙塔惡魔', difficulty: 'A+', questArea: 'ivory-tower-5f', avgGold: 4000 },
  // 朦朧蛇魔／深海獄王歸入 S+（§ 36.12.2）
  { monsterName: '朦朧蛇魔', difficulty: 'S+', questArea: 'misty-cave-3f', avgGold: 5000 },
  { monsterName: '深海獄王', difficulty: 'S+', questArea: 'underwater-prison-4f', avgGold: 5000 },
  { monsterName: '安塔巨龍', difficulty: 'A+', questArea: 'dragon-valley-7f', avgGold: 5000 },
  { monsterName: '毒之皇女', difficulty: 'A+', questArea: 'hundred-pillar-1-10f', avgGold: 4500 },
  { monsterName: '哥布林之王', difficulty: 'A+', questArea: 'hundred-pillar-11-20f', avgGold: 4500 },
  { monsterName: '暗影吸血鬼', difficulty: 'A+', questArea: 'hundred-pillar-21-30f', avgGold: 4500 },
  { monsterName: '不死殭屍王', difficulty: 'S+', questArea: 'hundred-pillar-31-40f', avgGold: 7000 },
  { monsterName: '龍王約特勒', difficulty: 'S+', questArea: 'hundred-pillar-41-50f', avgGold: 7000 },
  { monsterName: '冥王哈馬斯', difficulty: 'S+', questArea: 'hundred-pillar-51-60f', avgGold: 7000 },
  { monsterName: '霜凍伊莉絲', difficulty: 'S+', questArea: 'hundred-pillar-61-70f', avgGold: 8000 },
  { monsterName: '熔岩伊弗利特', difficulty: 'S+', questArea: 'hundred-pillar-71-80f', avgGold: 8000 },
  { monsterName: '守護者之主', difficulty: 'S+', questArea: 'hundred-pillar-81-90f', avgGold: 8500 },
  { monsterName: '百柱死神', difficulty: 'S+', questArea: 'hundred-pillar-91-100f', avgGold: 9000 },
  { monsterName: '遠古騎士', difficulty: 'S+', questArea: 'ancient-dungeon-9f', avgGold: 7500 },
  // 獨特魔物（§ 36.8.2）：跨樓層地圖組的區域取最低樓層
  { monsterName: '冰牙狼王', difficulty: 'B+', questArea: 'snow-field', avgGold: 3000 },
  { monsterName: '妖魔大頭目', difficulty: 'B+', questArea: 'demon-forest', avgGold: 3000 },
  { monsterName: '鏡之守護靈', difficulty: 'B+', questArea: 'mirror-forest', avgGold: 3000 },
  { monsterName: '骸骨百夫長', difficulty: 'B+', questArea: 'dragon-valley-outskirts', avgGold: 3000 },
  { monsterName: '冰晶蝙蝠王', difficulty: 'B+', questArea: 'ivory-tower-1f', avgGold: 3000 },
  { monsterName: '腐根樹王', difficulty: 'B+', questArea: 'rotleaf-path', avgGold: 3000 },
  { monsterName: '湖光幻后', difficulty: 'B+', questArea: 'glimmer-shore', avgGold: 3000 },
  { monsterName: '象牙大巫師', difficulty: 'B+', questArea: 'ivory-tower-2f', avgGold: 3000 },
  { monsterName: '霜甲隊長', difficulty: 'A+', questArea: 'ivory-tower-3f', avgGold: 4000 },
  { monsterName: '象牙魔導長', difficulty: 'A+', questArea: 'ivory-tower-3f', avgGold: 4000 },
  { monsterName: '血祭大祭司', difficulty: 'A+', questArea: 'demon-altar', avgGold: 4000 },
  { monsterName: '祭壇巨像', difficulty: 'A+', questArea: 'demon-altar', avgGold: 4000 },
  { monsterName: '碎鏡魔君', difficulty: 'A+', questArea: 'shattered-mirror', avgGold: 4000 },
  { monsterName: '逆影獵王', difficulty: 'A+', questArea: 'shattered-mirror', avgGold: 4000 },
  { monsterName: '巨人酋長', difficulty: 'A+', questArea: 'dragon-valley-surface', avgGold: 4000 },
  { monsterName: '飛龍王', difficulty: 'A+', questArea: 'dragon-valley-surface', avgGold: 4000 },
  { monsterName: '霜核元素', difficulty: 'A+', questArea: 'ivory-tower-4f', avgGold: 4000 },
  { monsterName: '霜甲統領', difficulty: 'A+', questArea: 'ivory-tower-4f', avgGold: 4000 },
  { monsterName: '蜥蜴首領', difficulty: 'A+', questArea: 'misty-cave-1f', avgGold: 4000 },
  { monsterName: '典獄長', difficulty: 'A+', questArea: 'underwater-prison-1f', avgGold: 4000 },
  { monsterName: '骷髏軍團長', difficulty: 'A+', questArea: 'dragon-valley-1f', avgGold: 4000 },
  { monsterName: '溺亡之主', difficulty: 'A+', questArea: 'underwater-prison-2f', avgGold: 4000 },
  { monsterName: '亡魂將軍', difficulty: 'A+', questArea: 'ancient-battlefield', avgGold: 4000 },
  { monsterName: '洞窟巨蟲母', difficulty: 'A+', questArea: 'misty-cave-2f', avgGold: 5000 },
  { monsterName: '大莫蜘蛛女王', difficulty: 'A+', questArea: 'dragon-valley-3f', avgGold: 5000 },
  { monsterName: '骷髏神射將', difficulty: 'A+', questArea: 'dragon-valley-3f', avgGold: 5000 },
  { monsterName: '骷髏親衛隊長', difficulty: 'A+', questArea: 'dragon-valley-3f', avgGold: 5000 },
  { monsterName: '潮汐巨靈', difficulty: 'A+', questArea: 'underwater-prison-3f', avgGold: 5000 },
  { monsterName: '怨魂聚合體', difficulty: 'A+', questArea: 'dragon-valley-5f', avgGold: 5000 },
  { monsterName: '遠古獄卒長', difficulty: 'S+', questArea: 'ancient-dungeon-1f', avgGold: 5000 },
  { monsterName: '遠古狙擊官', difficulty: 'S+', questArea: 'ancient-dungeon-1f', avgGold: 5000 },
  { monsterName: '遠古典獄官', difficulty: 'S+', questArea: 'ancient-dungeon-3f', avgGold: 5000 },
  { monsterName: '遠古弓術長', difficulty: 'S+', questArea: 'ancient-dungeon-3f', avgGold: 5000 },
  { monsterName: '封印術士', difficulty: 'S+', questArea: 'ancient-dungeon-3f', avgGold: 5000 },
  { monsterName: '封印屍王', difficulty: 'S+', questArea: 'ancient-dungeon-5f', avgGold: 5000 },
  { monsterName: '遠古食人妖精王', difficulty: 'S+', questArea: 'ancient-dungeon-7f', avgGold: 7000 },
];

function buildBossPools(): Record<BossQuestDifficulty, BossPoolEntry[]> {
  const pools: Record<BossQuestDifficulty, BossPoolEntry[]> = { 'B+': [], 'A+': [], 'S+': [] };
  const bossSeeds = MONSTER_SEEDS.filter(m => m.isBoss || m.isUnique);

  for (const config of BOSS_QUEST_CONFIG) {
    const seed = bossSeeds.find(b => b.name === config.monsterName);
    if (!seed) continue;
    pools[config.difficulty].push({
      name: seed.name,
      area: config.questArea,
      avgGold: config.avgGold,
      level: seed.level,
      rank: seed.isBoss ? 'boss' : 'unique',
      timed: !seed.isBoss && seed.spawnMode !== undefined && seed.spawnMode !== 'random',
    });
  }

  return pools;
}

export const BOSS_POOLS: Record<BossQuestDifficulty, BossPoolEntry[]> = buildBossPools();

function getTownAreaIds(townId: QuestTownId): Set<string> {
  const pools = TOWN_AREA_POOLS[townId];
  const ids = new Set<string>();
  for (const entries of Object.values(pools)) {
    if (entries) for (const e of entries) ids.add(e.areaId);
  }
  return ids;
}

/** 分部名單唯一來源是 `TOWN_AREA_POOLS` —— 新增城鎮只改那一份，兩個池不必跟著列 */
export const QUEST_TOWN_IDS = Object.keys(TOWN_AREA_POOLS) as QuestTownId[];

function emptyPoolsByTown<T>(): Record<QuestTownId, T> {
  return Object.fromEntries(QUEST_TOWN_IDS.map(town => [town, {}])) as Record<QuestTownId, T>;
}

function buildTownMonsterPools(): Record<QuestTownId, Partial<Record<BaseQuestDifficulty, { name: string; area: string; questArea: string }[]>>> {
  const result = emptyPoolsByTown<Partial<Record<BaseQuestDifficulty, { name: string; area: string; questArea: string }[]>>>();
  for (const town of QUEST_TOWN_IDS) {
    const areaIds = getTownAreaIds(town);
    const difficulties = Object.keys(TOWN_AREA_POOLS[town]) as BaseQuestDifficulty[];
    for (const diff of difficulties) {
      const filtered = MONSTER_POOLS[diff].filter(m => areaIds.has(m.area));
      if (filtered.length > 0) result[town][diff] = filtered;
    }
  }
  return result;
}

export const TOWN_MONSTER_POOLS = buildTownMonsterPools();

function buildTownMaterialPools(): Record<QuestTownId, Partial<Record<BaseQuestDifficulty, MaterialPoolEntry[]>>> {
  const result = emptyPoolsByTown<Partial<Record<BaseQuestDifficulty, MaterialPoolEntry[]>>>();
  for (const town of QUEST_TOWN_IDS) {
    const areaIds = getTownAreaIds(town);
    const difficulties = Object.keys(TOWN_AREA_POOLS[town]) as BaseQuestDifficulty[];
    for (const diff of difficulties) {
      const filtered = MATERIAL_POOLS[diff].filter(m => areaIds.has(m.area));
      if (filtered.length > 0) result[town][diff] = filtered;
    }
  }
  return result;
}

export const TOWN_MATERIAL_POOLS = buildTownMaterialPools();

function buildTownBossPools(): Record<QuestTownId, Partial<Record<BossQuestDifficulty, BossPoolEntry[]>>> {
  const result = emptyPoolsByTown<Partial<Record<BossQuestDifficulty, BossPoolEntry[]>>>();
  for (const town of QUEST_TOWN_IDS) {
    const areaIds = getTownAreaIds(town);
    const difficulties: BossQuestDifficulty[] = ['B+', 'A+', 'S+'];
    for (const diff of difficulties) {
      // § 36.3.2：不要求同字母的一般難度池，城鎮任一區域池內有該難度目標即可
      const filtered = BOSS_POOLS[diff].filter(b => areaIds.has(b.area));
      if (filtered.length > 0) result[town][diff] = filtered;
    }
  }
  return result;
}

export const TOWN_BOSS_POOLS = buildTownBossPools();

/**
 * § 36.6.1：一般分頁需要該城鎮有對應區域池；
 * BOSS 分頁需該城鎮區域池內至少有一隻該難度的 BOSS 或獨特魔物；不滿足時整個分頁不顯示，不降級為殲滅任務。
 */
export function getTownDifficulties(townId: QuestTownId): AdventurerQuestDifficulty[] {
  return QUEST_DIFFICULTY_ORDER.filter(d => (
    isBossDifficulty(d)
      ? (TOWN_BOSS_POOLS[townId]?.[d]?.length ?? 0) > 0
      : !!TOWN_AREA_POOLS[townId]?.[d]
  ));
}

export const REWARD_WEIGHTS: Record<GuildRank, { type: RewardType; weight: number }[]> = {
  F: [
    { type: 'gold', weight: 40 },
    { type: 'potion', weight: 30 },
  ],
  E: [
    { type: 'gold', weight: 40 },
    { type: 'potion', weight: 30 },
  ],
  D: [
    { type: 'gold', weight: 40 },
    { type: 'potion', weight: 30 },
  ],
  C: [
    { type: 'gold', weight: 35 },
    { type: 'potion', weight: 25 },
  ],
  B: [
    { type: 'gold', weight: 25 },
    { type: 'potion', weight: 20 },
    { type: 'armor-scroll', weight: 15 },
    { type: 'crafting-material', weight: 10 },
    { type: 'buff-potion', weight: 10 },
  ],
  A: [
    { type: 'gold', weight: 20 },
    { type: 'potion', weight: 15 },
    { type: 'quality-stone', weight: 15 },
    { type: 'enhancement-stone', weight: 15 },
    { type: 'armor-scroll', weight: 13 },
    { type: 'weapon-scroll', weight: 10 },
    { type: 'crafting-material', weight: 12 },
    { type: 'buff-potion', weight: 10 },
  ],
  S: [
    { type: 'gold', weight: 17 },
    { type: 'potion', weight: 13 },
    { type: 'quality-stone', weight: 13 },
    { type: 'enhancement-stone', weight: 13 },
    { type: 'armor-scroll', weight: 15 },
    { type: 'weapon-scroll', weight: 15 },
    { type: 'crafting-material', weight: 14 },
    { type: 'affix-sigil', weight: 10 },
    { type: 'breakthrough-sigil', weight: 5 },
    { type: 'buff-potion', weight: 10 },
  ],
  SS: [
    { type: 'gold', weight: 17 },
    { type: 'potion', weight: 13 },
    { type: 'quality-stone', weight: 13 },
    { type: 'enhancement-stone', weight: 13 },
    { type: 'armor-scroll', weight: 15 },
    { type: 'weapon-scroll', weight: 15 },
    { type: 'crafting-material', weight: 14 },
    { type: 'affix-sigil', weight: 10 },
    { type: 'breakthrough-sigil', weight: 5 },
    { type: 'buff-potion', weight: 10 },
  ],
  US: [
    { type: 'gold', weight: 17 },
    { type: 'potion', weight: 13 },
    { type: 'quality-stone', weight: 13 },
    { type: 'enhancement-stone', weight: 13 },
    { type: 'armor-scroll', weight: 15 },
    { type: 'weapon-scroll', weight: 15 },
    { type: 'crafting-material', weight: 14 },
    { type: 'affix-sigil', weight: 10 },
    { type: 'breakthrough-sigil', weight: 5 },
    { type: 'buff-potion', weight: 10 },
  ],
};

export const CRAFTING_MATERIAL_REWARDS: Partial<Record<BaseQuestDifficulty, number[]>> = {
  B: [11, 12],
  A: [13, 14],
  S: [15, 16, 17, 18],
};

const POTION_REWARD_IDS = [1, 2, 3, 133, 134];

export const POTION_REWARDS = POTION_REWARD_IDS.map(id => {
  const item = ITEM_DEFINITIONS.find(i => i.id === id)!;
  return { itemId: item.id, name: item.name, unitPrice: item.buyPrice! };
});

export { QUEST_TITLE_TEMPLATES } from '../db/seed/questTemplateSeeds';

/** BOSS 分頁的目標區域可能落在其他字母的區域池（§ 36.3.2），同字母池查不到時查全部 */
export function getAreaNameById(areaId: string, difficulty: AdventurerQuestDifficulty): string {
  const pool = AREA_POOLS[getBaseDifficulty(difficulty)];
  return pool.find(a => a.areaId === areaId)?.areaName
    ?? Object.values(AREA_POOLS).flat().find(a => a.areaId === areaId)?.areaName
    ?? areaId;
}

export function getRankIndex(rank: GuildRank): number {
  return GUILD_RANK_ORDER.indexOf(rank);
}

export function getNextRank(rank: GuildRank): GuildRank | null {
  const idx = getRankIndex(rank);
  if (idx >= GUILD_RANK_ORDER.length - 1) return null;
  return GUILD_RANK_ORDER[idx + 1];
}

export function getRankForPoints(points: number): GuildRank {
  for (let i = GUILD_RANK_ORDER.length - 1; i >= 0; i--) {
    if (points >= GUILD_RANK_THRESHOLDS[GUILD_RANK_ORDER[i]]) {
      return GUILD_RANK_ORDER[i];
    }
  }
  return 'F';
}
