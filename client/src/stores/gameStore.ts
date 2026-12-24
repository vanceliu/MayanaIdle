import { create } from 'zustand';
import { BUFF_POTION_CONFIG, BUFF_POTION_DURATION_MS, getBuffPotionType, type BuffPotionType } from '../models/buffPotion';
import { LUCKY_POTION_ITEM_ID, addLuckyPotion, getLuckyDropMultiplier } from '../models/luckyPotion';
import { monsterDropMultiplier, monsterGoldExpMultiplier, monsterLogName } from '../models/monsterAffix';
import { normalizeAppearance, type Appearance } from '../models/appearance';
import type { Character, ClassName, Attributes } from '../models/character';
import { monsterRank, type MonsterInstance } from '../models/monster';
import type { CraftMaterial, EquipmentInstance, EquipmentTemplate, EquippedGear } from '../models/equipment';
import { BOSS_DROP_ONLY_TIER, armGuardConflict, isOffhandDefenseType, isWeaponEquipment, occupiesHand, SLOT_ORDER } from '../models/equipment';
import type { Skill } from '../models/skill';
import { rates } from '../core/rates';
import { settleKillExp } from '../systems/globalRates';
import { syncTalentSlotGrants, syncCompensations, syncAccountRewards, deliverPendingAccountMail, sendOfflineGoldMail } from '../systems/mailbox';
import { addHuntGold, isHunting, settleOfflineGold } from '../systems/offlineGold';
import { rollTalentSlotDrop } from '../systems/talentDrops';
import { purgeClaimedMailOnVersionChange } from '../systems/mailbox';
import { talentPersistentRules, talentVillageRules } from './talentStore';
import { BUILD_INFO } from '../buildInfo';
import type { DropResult, DroppedItem } from '../systems/drops';
import { SPEED_POTION_ATTACK_SPEED_PERCENT, type ActiveEffect } from '../models/effect';
import { getCureItem, hasCurableDebuff } from '../models/cureItem';
import { getStarterGearNames } from '../systems/starterNpc';
import {
  QUICK_SLOT_COUNT,
  emptyQuickSlots,
  normalizeQuickSlots,
  resolveQuickSlotAction,
  type QuickSlotEntry,
  type QuickSlots,
} from '../models/quickSlot';
import { isPlayerSilenced, isPlayerStunned, applySpeedBuff, applyPlayerBuff } from '../systems/playerDebuffSystem';
import { CLASS_BASE_ATTRIBUTES, getTotalAttributes } from '../models/character';
import { generateCharacterUuid } from '../models/characterIdentity';
import { getExpToNextLevel, addExp } from '../systems/levelUp';
import { getMaxHp, getMaxMp } from '../systems/maxHpMp';
import { normalizeStarAllocation, planStarChart, starLearnedClassSkillIds, starRefundCostPerPoint } from '../models/starChart';
import { calculatePressure, getPressureDropMultiplier } from '../systems/pressure';
import { accrueRestedExp, getRestedExpMultiplier } from '../systems/restedExp';
import { SKILL_WIND_BLADE, buffCategoryOf, canUseSkill, effectiveCooldown, healOverTimeEffect, isSkillHpBlocked, resolveHpRestoreOnSelfCast, resolveMpAfterSelfCast, resolveSelfHpCost } from '../models/skill';
import { cutCoolingSkills } from '../systems/abilityCombat';
import { clampRage, hasSkillRage, markRageGain, rageBuffTotal, RAGE_PER_SECOND_STAT, resolveRageOnSelfCast, tickRageDecay, usesRage } from '../models/rage';
import { instantiateFromTemplate } from '../models/skillTemplate';
import { canDualWield, getRageMax, getRageGainScale, getSkillCooldownReduction, getCombatBonuses, getEquippedWeapon, calculateHealAmount, getSkillSideValue, applyStarShieldPct, MANA_SHIELD_STAT, manaShieldPercent } from '../systems/combat';
import { getEffectiveGearArray } from '../systems/gear';
import { getWeightStatus, getWeightPercent } from '../systems/weight';

/**
 * 短期 HP 取樣（`51-auto-talent.md` § 51.4.5 的 `hp_dropped_recently`）。
 *
 * **不進 store、不持久化**：這是「剛剛掉多快」的暫時緩衝，
 * 進 state 會讓每 300ms 一次的取樣觸發整棵樹重繪。
 */
const HP_SAMPLE_WINDOW_MS = 10_000;
import { rollDrops, rollBossDrops, persistDroppedEquipment, pickDropTemplate, rollDroppedEquipment } from '../systems/drops';
import { findEventGiftTable, findEventTarget, getActiveEvent, getEventExchangeAffixLevel, getEventExchangeCandidates, getEventExchanges, isExpiredEventCurrency, rollEventGift } from '../models/seasonalEvent';
import { getItemById, isBoundItem } from '../models/items';
import { isBagSlotMap, type BagSlotMap } from '../models/bagLayout';
import { isSigilItemId } from '../models/sigil';
import type { BagItem } from '../models/bagItem';
import { makeBagItem, addBagItem, consumeBagItem, getBagItemAmount, hasBagItem, isPositiveCount } from '../models/bagItem';
import {
  LEARN_PRICES, SPELLBOOK_FRAGMENT_ID, SPELLBOOK_RECIPES, getRequiredBookId,
} from '../models/magicAcademy';
import { canLearnBasicMagic } from '../models/skillRestrictions';
import { isClassMagic } from '../models/classSkills';
import { SKILL_CATALOG } from '../models/skill';
import type { AdventurerQuest, GuildProgress, AdventurerQuestDifficulty, QuestTownId } from '../models/adventurerQuest';
import { generateQuestList, generateSingleQuest as generateAdvSingleQuest, acceptQuest as acceptAdvQuest, abandonQuest as abandonAdvQuest, updateQuestProgress as updateAdvQuestProgress, updateCollectQuestProgress as updateAdvCollectProgress, rollCollectMaterialDrop as rollAdvCollectDrop, completeQuest as completeAdvQuest } from '../systems/adventurerQuestSystem';
import { getTownDifficulties, QUEST_DIFFICULTY_ORDER, createEmptyQuestBoard, QUEST_BOARD_REFRESH_COST, getRankForPoints, QUEST_TOWN_IDS } from '../models/adventurerQuest';
import type { CraftQuest } from '../models/craftQuest';
import { acceptCraftQuest as acceptCraftQuestFn, abandonCraftQuest as abandonCraftQuestFn } from '../systems/craftQuestSystem';
import {
  findBountyFor, generateBountyBoard, getBountyAreaName, getBountySignBlock, getBountyTotalPrice,
  isBountyBoardStale, recordBountyKill, BOUNTY_SIGN_BLOCK_TEXT,
  type BountyBoards, type SignedBounty,
} from '../models/bounty';
import {
  defaultBountyCompareSettings, normalizeBountyCompareSettings, pickBetterBountyEquipment,
  type BountyCompareSettings,
} from '../models/bountyCompare';
import type { CharacterStatistics } from '../models/statistics';
import { createDefaultStatistics, normalizeStatistics } from '../models/statistics';
import { getHpRegen, getMpRegen, HP_REGEN_INTERVAL_MS, MP_REGEN_INTERVAL_MS } from '../systems/regen';
import { evaluatePersistentScript, evaluateEmergencyRetreat, nextRefillBuff, skillMeetsWeaponRequirement, type PersistentScriptContext, type EmergencyRetreatContext } from '../systems/scriptRunner';
import { buildScriptMonsters, getCurrentTargetView } from '../systems/arpgEngine';
import { pushSelfCastFx } from '../systems/selfCastFx';
import { partyScriptView, shareBuffWithParty, shareHealWithParty, teammateHpPercents } from '../systems/partySupport';
import type { ScriptRule, EmergencyRetreat } from '../models/scriptEngine';
import {
  DEFAULT_SCRIPT, DEFAULT_EMERGENCY_RETREAT, DEFAULT_AFTER_COMBAT_THRESHOLDS, isValidEmergencyRetreat,
} from '../models/scriptEngine';
import type { ScriptTemplate } from '../models/scriptTemplate';
import {
  DEFAULT_TEMPLATE_ID, createDefaultTemplate, createScriptTemplate,
  nextTemplateName, normalizeScriptTemplates, resolveActiveTemplate, isDeletableTemplate,
  MAX_SCRIPT_TEMPLATES, normalizeTemplateName,
} from '../models/scriptTemplate';
import type { MapLocation } from '../models/area';
import { getRegion, resolveArea, resolveDropAreaId, ZONES } from '../models/mapData';
import { canNavigateTo, consumeScroll } from '../systems/navigation';
import { resolveEquipment, rollNewInstanceFields, getTemplateById, getCachedTemplates } from '../systems/templateSync';
import { arenaBoxCandidates, getArenaBox, isArenaTicketItemId, rollArenaBoxEquipment } from '../systems/arenaBox';
import { getBagMaxSlots, getBagUsedSlots } from '../systems/bagCapacity';
import { leaveArenaRun } from '../systems/arenaRun';
import { EMPTY_ARENA_SLOTS, normalizeArenaRun, normalizeArenaSlots, type ArenaCharacterRun, type ArenaSlotUsage } from '../models/arena';
import { createShopEquipment } from '../systems/shopEquipment';
import { withMomentum, withNextAttackBonus } from '../models/abilitySkill';
import { resolveSkill, resolveSkills } from '../models/skillStar';
import { craftRequiresAbility, formatAbilityDisplay, getAbilityDefinition, getCraftAbilityOptions, isAbilityType, type AbilityType } from '../models/ability';
import {
  addCrystal, crystalToAbility, getCrystalApplyBlock, getCrystalApplyCost, normalizeAbilityCrystals,
  CRYSTAL_APPLY_BLOCK_TEXT, type AbilityCrystal,
} from '../models/abilityCrystal';
import {
  evaluateCraftRequirements, getCraftSources, getMaterialTotal, removeCraftQuestByTemplate, type CraftSourceKind,
  getUniqueCraftPrerequisiteBlock, isRecipeCraftable, listCraftPrerequisiteOptions, UNIQUE_CRAFT_PREREQUISITE_BLOCK_TEXT,
  type CraftPrerequisiteCandidate, type CraftRecipeKind,
} from '../systems/craftQuestSystem';
import { drawCraftMaterials, generateCraftAffixes, getDismantleOutcome, pickCraftPrerequisites, rollUniqueCraftProduct } from '../systems/crafting';
import { type Affix, formatAffixName, getAffixCategoryForSlot, getWeaponBaseDamage, isTierlessAffixType } from '../models/affix';
import { EQUIP_ATTACH_GOLD_COST, applyEquipAttach, checkEquipAttach } from '../models/equipAttach';
import { applyCorruption, type CorruptionKind } from '../models/corruption';
import {
  POLISH_SIGIL_GOLD_COST, applyAddSigil, applyDeleteSigil, applySealSigil, applyChaosSigil, applyEnhanceSigil, applyPolishSigil, applyRecarveSigil, applyStingSigil, applyTemperSigil,
  canUseSigil, checkSigilExchange, getSigilDefinition, isSigilType, SIGIL_DEFINITIONS, type SigilContext, type SigilCounts, type SigilResult, type SigilType,
} from '../models/sigil';
import {
  claimStarterGear as claimStarterGearFn, enhanceStarterGear as enhanceStarterGearFn, getStarterEnhanceCost, getStarterEnhanceState, persistStarterEnhance,
} from '../systems/starterNpc';
import { applyEnhanceScroll, getEnhanceScroll, type EnhanceOutcome } from '../systems/enhanceScroll';
import type { EquipSlot } from '../models/equipment';
import { findScrollInBag, consumeTownScroll, getTownScrollByItemId, TOWN_SCROLL_CONFIG } from '../models/townScroll';
import type { CharacterBagEntry, WarehouseEntry } from '../db/rowTypes';
import { getItemSellPrice, getGeneralStorePrice, getInstanceSellPrice } from '../systems/shop';
import { getCachedEquipmentTemplates } from '../db/equipmentTemplateCache';
import type { HuntLocation } from '../models/villageScript';
import {
  evaluateVillageScript, findReturnScroll, collectBuyItems, getWarehouseKind,
  collectVillageSellMaterials, collectVillageSellEquipment,
  collectDepositMaterials, collectDepositEquipment, collectDepositItems, collectVillageDismantle, collectDiscardEquipment,
  type VillageDismantlePick,
  collectWithdrawItems, getDepositGoldAmount, getWithdrawGoldAmount,
  type VillageScriptContext,
} from '../systems/villageScriptRunner';
import { random } from '../core/rng';
import { gameNow } from '../core/clock';
import { defaultSession, type Session } from './session';
// 會話內其他 store 必須先登記進 defaultSession（模組副作用）
import './mapMonsterStore';
import './mapControlStore';
import './mailboxStore';
import './talentStore';
import './combatCommandStore';

/** 倉庫存取的搬運單。裝備走實例 id，道具走 id＋數量 */
export interface WarehouseMove {
  warehouse: 'shared' | 'personal';
  equipmentIds?: number[];
  materials?: { itemId: number; amount: number }[];
}

/** 帳號／個人倉庫是兩組獨立欄位，寫哪一組由這裡決定 */
function warehousePatch(shared: boolean, equip: EquipmentInstance[], materials: BagItem[]) {
  return shared
    ? { storedEquipment: equip, storedMaterials: materials }
    : { personalStoredEquipment: equip, personalStoredMaterials: materials };
}

/** 由背包與個人／帳號倉庫扣完道具後的 store 欄位（`06-equipment-acquire.md` § 6A.3「取用來源」） */
function drawnMaterialsPatch(drawn: Record<CraftSourceKind, BagItem[]>) {
  return { bagItems: drawn.bag, personalStoredMaterials: drawn.personal, storedMaterials: drawn.shared };
}

/** 村莊腳本的判定間隔。它會花錢與存檔，不需要跟常駐腳本的 300ms 一樣快 */
const VILLAGE_TICK_MS = 1000;

/** `legacy` 為遺產頁（§ 45.3）：唯讀，只能返回 characterSelect，不可進入任何遊玩畫面 */
export type GamePhase = 'title' | 'characterSelect' | 'create' | 'explore' | 'combat' | 'result' | 'dead';

export interface CraftResult {
  ok: boolean;
  message: string;
  name?: string;
}

export interface SigilApplyResult {
  ok: boolean;
  message: string;
  /** 突破成功與否；其餘印記一律 true */
  success?: boolean;
  affixes?: Affix[];
  quality?: number;
  /** 封印印記失敗時的新洞數（§ 46.12） */
  affixSlots?: number;
  /** 腐化印記抽到的效果類別（§ 46.15） */
  corruptionKind?: CorruptionKind;
}
export type SearchMode = 'auto' | 'manual';

export interface CombatLog {
  text: string;
  /**
   * debuff-self  = 我方身上的 debuff（施加、DoT 傷害、解除）→ 粉紅
   * debuff-enemy = 敵方身上的 debuff（施加、DoT 傷害、免疫）→ 淺藍
   */
  type: 'player' | 'monster' | 'system' | 'loot' | 'miss' | 'debuff-self' | 'debuff-enemy';
}

export type CombatLowHpAction = 'town' | 'teleport';
export type PotionType = 'red' | 'orange' | 'white' | 'light-red' | 'light-orange' | 'light-white';
export type SpeedPotionType = 'green' | 'enhanced-green';

/**
 * 旅館價格（`13-town.md` § 13.7）。
 *
 * 手動使用（`components/town/Inn.tsx`）與補給天賦的「使用旅館」共用同一份 ——
 * 兩邊各抄一份的話，改價時一定有一邊忘了。
 */
export const INN_PRICES = { full: 50, hpOnly: 30, mpOnly: 20 } as const;

/** 完全休息有事可做：HP 未滿、MP 未滿或身上有負面狀態（`13-town.md` § 13.7） */
export function needsFullRest(
  char: Pick<Character, 'hp' | 'mp'>, maxHp: number, maxMp: number, activeEffects: ActiveEffect[],
): boolean {
  return char.hp < maxHp || char.mp < maxMp
    || activeEffects.some(e => e.type === 'debuff' && e.target === 'player');
}

export const POTION_CONFIG: Record<PotionType, { itemId: number; healMin: number; healMax: number; cooldown: number; name: string }> = {
  red: { itemId: 1, healMin: 20, healMax: 25, cooldown: 600, name: '紅色藥水' },
  orange: { itemId: 2, healMin: 40, healMax: 55, cooldown: 900, name: '橙色藥水' },
  white: { itemId: 3, healMin: 70, healMax: 100, cooldown: 1500, name: '白色藥水' },
  'light-red': { itemId: 177, healMin: 20, healMax: 25, cooldown: 600, name: '減重紅色藥水' },
  'light-orange': { itemId: 178, healMin: 40, healMax: 55, cooldown: 900, name: '減重橙色藥水' },
  'light-white': { itemId: 179, healMin: 70, healMax: 100, cooldown: 1500, name: '減重白色藥水' },
};

/** 基礎藥水的顯示順序：一般版紅橙白、減重版紅橙白 */
export const POTION_TYPES = Object.keys(POTION_CONFIG) as PotionType[];

export const SPEED_POTION_CONFIG: Record<SpeedPotionType, { itemId: number; duration: number; name: string }> = {
  green: { itemId: 133, duration: 180000, name: '綠色藥水' },
  'enhanced-green': { itemId: 134, duration: 900000, name: '強化綠色藥水' },
};

export function getPotionName(type: PotionType): string {
  return getItemById(POTION_CONFIG[type].itemId)?.name ?? POTION_CONFIG[type].name;
}

export function getPotionCount(bagItems: BagItem[], type: PotionType): number {
  return getBagItemAmount(bagItems, POTION_CONFIG[type].itemId);
}

export function addPotionToBag(bagItems: BagItem[], type: PotionType, amount: number): BagItem[] {
  return addBagItem(bagItems, POTION_CONFIG[type].itemId, amount);
}

export function consumePotionFromBag(bagItems: BagItem[], type: PotionType): BagItem[] {
  return consumeBagItem(bagItems, POTION_CONFIG[type].itemId);
}

export { BAG_BASE_SLOTS, getBagMaxSlots, getEquippedCount, getBagUsedSlots } from '../systems/bagCapacity';

/** 競技場只能由 NPC 進場、只能用回城卷軸離開（`55-arena.md` § 55.5）；可移動時回 null */
export function arenaNavigationBlock(fromRegion: string, toRegion: string): string | null {
  if (getRegion(toRegion)?.type === 'arena') return '競技場只能從城鎮的競技場 NPC 進入';
  if (getRegion(fromRegion)?.type === 'arena') return '競技場內只能使用回城卷軸離開';
  return null;
}

export function isBagFull(
  bagItems: BagItem[],
  inventory: EquipmentInstance[],
  gear: EquippedGear,
): boolean {
  return getBagUsedSlots(bagItems, inventory, gear) >= getBagMaxSlots(gear);
}

const BAG_DROP_TYPES: ReadonlySet<DroppedItem['type']> = new Set(['potion', 'material', 'scroll', 'spellbook']);

/**
 * 依掉落順序判定每一件收不收得下（§ 35.3.1、§ 35.3.2）。
 * 裝備每件佔 1 格；印記不佔格；背包已有的堆疊品不佔新格；無法入包的掉落物一律 false。
 */
export function planDropIntake(
  items: DroppedItem[],
  bagItems: BagItem[],
  inventory: EquipmentInstance[],
  gear: EquippedGear,
): boolean[] {
  let free = getBagMaxSlots(gear) - getBagUsedSlots(bagItems, inventory, gear);
  const kinds = new Set(bagItems.filter(b => b.amount > 0).map(b => b.itemId));
  return items.map(item => {
    if (item.equipmentInstance) {
      if (free <= 0) return false;
      free -= 1;
      return true;
    }
    const id = item.itemTemplateId;
    if (id == null || !BAG_DROP_TYPES.has(item.type)) return false;
    if (isSigilItemId(id) || isArenaTicketItemId(id) || kinds.has(id)) return true;
    if (free <= 0) return false;
    free -= 1;
    kinds.add(id);
    return true;
  });
}

/**
 * 換裝後背包是否會超出上限（§ 35.1）。
 *
 * 裝備中一樣佔格，所以**穿脫不會改變佔格數** —— 同一件東西只是從「背包裡」
 * 換成「裝備中」，格子沒動。唯一還會溢出的是腰帶：換掉／卸下腰帶會讓**上限下降**，
 * 因此必須用換裝後的狀態一起判定，不能只看目前是否已滿。
 *
 * @param inventoryAfter 換裝後的背包裝備清單
 * @param gearAfter      換裝後的裝備狀態（佔格與上限都依這份算）
 */
export function wouldOverflowBag(
  bagItems: BagItem[],
  inventoryAfter: EquipmentInstance[],
  gearAfter: EquippedGear,
): boolean {
  return getBagUsedSlots(bagItems, inventoryAfter, gearAfter) > getBagMaxSlots(gearAfter);
}

/**
 * § 35.5.3：從背包拖到地圖上、等待玩家確認的丟棄請求。
 * 堆疊物品會在確認視窗讓玩家選擇數量。
 */
export interface PendingDiscard {
  kind: 'bag' | 'equipment';
  /** 顯示用名稱。裝備用實例名，背包物品由 `itemId` 反查 */
  name: string;
  /** kind === 'bag' 時的道具 id（丟棄一律以 id 定位） */
  itemId?: number;
  /** 可丟棄的最大數量（裝備恆為 1） */
  maxAmount: number;
  /** kind === 'equipment' 時的實例 id */
  equipmentId?: number;
}

/** 丟棄請求對應到自己背包的哪一項；名稱與上限以自己的資料為準，不屬於自己回 null（§ 97.2） */
function resolveDiscardFrom(
  inventory: ReadonlyMap<number, EquipmentInstance>,
  bag: ReadonlyMap<number, BagItem>,
  req: PendingDiscard | null | undefined,
): PendingDiscard | null {
  if (req?.kind === 'equipment') {
    const item = req.equipmentId != null ? inventory.get(req.equipmentId) : undefined;
    return item ? { kind: 'equipment', name: item.name, maxAmount: 1, equipmentId: item.id } : null;
  }
  if (req?.kind === 'bag') {
    const entry = req.itemId != null ? bag.get(req.itemId) : undefined;
    return entry ? { kind: 'bag', name: entry.name, itemId: entry.itemId, maxAmount: entry.amount } : null;
  }
  return null;
}

/** 丟棄請求的查表：裝備依實例 id、背包物品依道具 id */
function discardLookup(inventory: EquipmentInstance[], bagItems: BagItem[]) {
  return {
    inventory: new Map(inventory.filter(i => i.id != null).map(i => [i.id!, i])),
    bag: new Map(bagItems.map(b => [b.itemId, b])),
  };
}

export type { BagItem } from '../models/bagItem';

export interface CharacterSummary {
  id: number;
  name: string;
  className: ClassName;
  level: number;
  /**
   * 建角配點 + Lv.51+ 升級配點，**不含裝備與 buff**（`20-attributes.md` § 20.10）。
   * 角色選擇畫面只表達角色本身的成長，換裝不該讓這裡的數字跳動。
   */
  attributes: Attributes;
}

const EQUIP_SLOTS: ReadonlySet<string> = new Set(SLOT_ORDER);
const SCROLL_TOWN_IDS: ReadonlySet<string> = new Set(Object.values(TOWN_SCROLL_CONFIG).map(s => s.townId));

export type AfterCombatThresholdKey =
  'afterCombatHpThreshold' | 'afterCombatMpThreshold' | 'afterCombatHpResumeThreshold' | 'afterCombatMpResumeThreshold';

const AFTER_COMBAT_THRESHOLD_KEYS: ReadonlySet<string> = new Set<AfterCombatThresholdKey>([
  'afterCombatHpThreshold', 'afterCombatMpThreshold', 'afterCombatHpResumeThreshold', 'afterCombatMpResumeThreshold',
]);

export interface GameState {
  phase: GamePhase;
  userId: number | null;
  characterList: CharacterSummary[];
  character: Character | null;
  equippedGear: EquippedGear;
  inventory: EquipmentInstance[];
  bagItems: BagItem[];
  skills: Skill[];
  combatLogs: CombatLog[];
  lastDropResult: DropResult | null;
  gameLoopId: number | null;
  /** 回復是否進行中；實際回復由 `gameLoopTick` 以 tick 累積觸發 `tickRegen` */
  regenActive: boolean;
  scriptRules: ScriptRule[];
  /**
   * 腳本 template（`03-combat.md` § 3.14）。
   * 戰鬥／常駐／緊急撤退**唯一的真相在這裡**，不另存頂層鏡像 ——
   * 兩份互相同步的資料必然會不同步，症狀是「面板顯示 A、實際跑 B」。
   * 讀取一律走 `selectCombatRules` / `selectPersistentRules` / `selectEmergencyRetreat`。
   */
  scriptTemplates: ScriptTemplate[];
  activeTemplateId: string;
  /** 常駐天賦迴圈是否進行中；由 `gameLoopTick` 每 300ms 觸發 `tickPersistent` */
  persistentLoopActive: boolean;
  lastPotionUsedAt: number;
  lastPotionCooldown: number;
  /** 上次掛機點（`49-village-script.md` § 49.5）。進入非城鎮區域時記下來 */
  lastHuntLocation: HuntLocation | null;
  /** 待返回掛機點（§ 49.5）。只有自動回城設起，回到野外清除 */
  huntReturnPending: boolean;
  /** 村莊腳本上次判定的時間戳。它會花錢與存檔，不需要跟常駐腳本一樣快 */
  lastVillageTickAt: number;
  searchMode: SearchMode;
  /** 全域 Pressure 倍率（`19-account-character.md` § 19.9），探索列顯示用；server 改倍率時由 `GameServer.refreshPressureRate` 更新 */
  pressureRate: number;
  /** 實例在場人數（`26-spawn-pressure.md` § 26.3）；由 `mapInstance.ts` 掛入／移除成員時更新 */
  pressureMembers: number;
  afterCombatHpThreshold: number;
  afterCombatMpThreshold: number;
  afterCombatHpResumeThreshold: number;
  afterCombatMpResumeThreshold: number;
  quickSlots: QuickSlots;
  /**
   * 背包格子位置（`35-inventory-constraints.md` § 35.1.3、§ 35.17）。
   * 只收錄被拖曳或整理過的項目，存在獨立的 localStorage key，
   * **不跟著角色走** —— 裝備實例 id 由持久層配發，帶過去必然全部對不上。
   */
  bagSlotMap: BagSlotMap;
  /** 天賦分頁的格子位置（§ 35.21.1）。與一般分頁分開存，線上模式進 server */
  talentBagOrder: BagSlotMap;
  storedEquipment: EquipmentInstance[];
  storedMaterials: BagItem[];
  warehouseGold: number;
  personalStoredEquipment: EquipmentInstance[];
  personalStoredMaterials: BagItem[];
  activeEffects: ActiveEffect[];
  adventurerQuests: AdventurerQuest[];
  /** 任務板：一般分頁 D/C/B/A/S 與 BOSS 分頁 B+/A+/S+（§ 36.6.1） */
  adventurerQuestBoard: Record<AdventurerQuestDifficulty, AdventurerQuest[]>;
  questBoardTownId: QuestTownId | null;
  guildProgress: GuildProgress;
  /** 製作任務（§ 36.13）。上限與冒險者工會分開計算 */
  craftQuests: CraftQuest[];
  /** 懸賞契約（`53-bounty-contract.md`）：各城鎮清單、已簽契約、裝備比較設定 */
  bountyBoards: BountyBoards;
  bountyContracts: SignedBounty[];
  bountyCompare: BountyCompareSettings;
  /** 競技場（`55-arena.md`）：進行中的場次與票券場使用紀錄 */
  arenaRun: ArenaCharacterRun | null;
  arenaSlots: ArenaSlotUsage;
  /** 技能結晶（`07-affix-ability.md` § 7S.8） */
  abilityCrystals: AbilityCrystal[];
  statistics: CharacterStatistics;

  setPhase: (phase: GamePhase) => void;
  initUser: () => Promise<void>;
  loadCharacterList: () => Promise<void>;
  selectCharacter: (characterId: number) => Promise<void>;
  /** 純本機刪除。刪角不通知伺服端（§ 37.4.3），榜上舊列靠版本跳號清掉。 */
  deleteCharacter: (characterId: number) => Promise<void>;
  logout: () => Promise<void>;
  /** 建角在 server 端完成（`97-selfhosted-server.md` § 97.5），`uuid` 由 server 產生 */
  createCharacter: (name: string, className: ClassName, bonusAttrs: Attributes, appearance?: Appearance) => Promise<void>;
  loadCharacter: () => Promise<boolean>;
  startExploring: () => void;
  stopExploring: () => void;
  setSearchMode: (mode: SearchMode) => void;
  startRegen: () => void;
  stopRegen: () => void;
  /** 累積 elapsedMs，滿回復週期即回復一次（`29-regen.md`） */
  tickRegen: (elapsedMs: number) => void;
  /** 只認自己背包裡同 id 的實例，傳入物件的其他欄位不採用 */
  equipItem: (item: EquipmentInstance) => void;
  unequipItem: (slot: keyof EquippedGear) => void;
  usePotion: () => void;
  usePotionByType: (type: PotionType) => void;
  useSpeedPotion: (type: SpeedPotionType) => void;
  /** 增益藥水（`30-items.md` § 30.4a） */
  useBuffPotion: (type: BuffPotionType) => void;
  /** 幸運藥水（`30-items.md` § 30.4b）：存量 +2 小時 */
  useLuckyPotion: () => void;
  assignQuickSlot: (slotIdx: number, entry: QuickSlotEntry | null) => void;
  /** § 35.1.3：寫入背包格子位置（拖曳與整理共用），同時持久化到本機 */
  setBagSlotMap: (slotMap: BagSlotMap) => void;
  setTalentBagOrder: (order: BagSlotMap) => void;
  useQuickSlot: (slotIdx: number) => void;
  /**
   * 快捷格的手動施放（`03-combat.md` § 3.6.2）。回傳是否受理。
   *
   * 攻擊技能排進下一個攻擊 tick；buff／治癒立即施放。
   * CD／MP／武器不符當場拒絕並發日誌，**不排隊**。
   */
  castQuickSlotSkill: (skillId: string) => boolean;
  /**
   * 對自己施放 buff／治癒技能。回傳是否真的放出去。
   * 常駐腳本與快捷格手動施放共用這一支，不可各寫一套。
   */
  castSelfSkill: (skillId: string) => boolean;
  useTownScroll: (scrollItemId: number) => void;
  useCureItem: (itemId: number) => void;
  changeArea: (areaId: string) => void;
  navigateTo: (location: MapLocation) => void;
  setScriptRules: (rules: ScriptRule[]) => void;
  setEmergencyRetreat: (retreat: EmergencyRetreat) => void;
  /** 切換使用中的 template；id 不存在時不動作 */
  setActiveTemplate: (id: string) => void;
  /** 新增一頁（內容為預設腳本），並立刻切過去 */
  addScriptTemplate: () => void;
  /** 複製指定 template，並立刻切過去 */
  duplicateScriptTemplate: (id: string) => void;
  renameScriptTemplate: (id: string, name: string) => void;
  /** 刪除 template；預設 template（`DEFAULT_TEMPLATE_ID`）不可刪 */
  removeScriptTemplate: (id: string) => void;
  startPersistentLoop: () => void;
  stopPersistentLoop: () => void;
  /** 常駐天賦判定一次（`51-auto-talent.md`），每 300ms 由遊戲迴圈呼叫 */
  tickPersistent: () => void;
  rememberHuntLocation: () => void;
  /** 村莊腳本判定一輪（由常駐迴圈帶動，見 `49-village-script.md`） */
  runVillageScriptTick: () => void;
  addEffect: (effect: ActiveEffect) => void;
  removeEffect: (id: string) => void;
  clearExpiredEffects: () => void;
  discardBagItem: (itemId: number, amount?: number) => void;
  /** 賣掉背包道具，回傳獲得金幣（`39-batch-sell.md`；定價見 `systems/shop.ts`） */
  sellBagItems: (lines: { itemId: number; amount: number }[]) => number;
  /**
   * 雜貨店購買，回傳花費金幣。單價由所在城鎮的貨架決定（`getGeneralStorePrice`）；
   * 非貨架品、數量非正整數、金幣或背包格數不足時整筆不成交，回 0
   */
  buyBagItems: (lines: { itemId: number; amount: number }[]) => number;
  /** 賣掉背包裡可販售的裝備實例，回傳獲得金幣。售價依 server 模板快取；新手裝與無售價者不賣 */
  sellEquipmentInstances: (ids: number[]) => number;
  /** 商店購買：金幣與格數在 server 判定（`06-equipment-acquire.md` § 6A.2） */
  buyShopEquipment: (templateIds: number[]) => Promise<EquipmentInstance[]>;
  /** 鐵匠鋪製作（`06-equipment-acquire.md` § 6A.3） */
  /** 單機且模板已快取時同步結算；線上模式回 Promise */
  /** `abilityType`：武器必須指定隨機技能（`07-affix-ability.md` § 7S.6） */
  /** `prerequisiteIds`：指定的前置裝備實例，可在背包或個人／帳號倉庫（`06-equipment-acquire.md` § 6A.3「取用來源」） */
  craftEquipment: (templateId: number, abilityType?: AbilityType, prerequisiteIds?: number[]) => CraftResult | Promise<CraftResult>;
  /** 鐵匠鋪獨特製作（`06-equipment-acquire.md` § 6A.3.1）。`prerequisiteId`：指定的同模板前置裝備實例 */
  craftUniqueEquipment: (templateId: number, prerequisiteId: number) => CraftResult | Promise<CraftResult>;
  /** 鐵匠鋪拆解（`06-equipment-acquire.md` § 6A.3「拆解」）。線上模式回 Promise */
  dismantleEquipment: (instanceId: number) => CraftResult | Promise<CraftResult>;
  /** 競技場 NPC：以票券兌換兌換箱（`55-arena.md` § 55.9） */
  exchangeArenaBox: (boxItemId: number) => CraftResult;
  /** 使用兌換箱，開出 1 件裝備（`55-arena.md` § 55.9） */
  openArenaBox: (boxItemId: number) => CraftResult | Promise<CraftResult>;
  /** 冒險者工會活動分頁：以活動貨幣兌換裝備（`58-seasonal-event.md` § 58.5）。線上模式回 Promise */
  exchangeEventReward: (exchangeId: string) => CraftResult | Promise<CraftResult>;
  /** 移除背包裡已到期的活動貨幣（`58-seasonal-event.md` § 58.4） */
  purgeExpiredEventItems: () => void;
  /** 背包使用 1 個活動貨幣開禮物（`58-seasonal-event.md` § 58.8） */
  openEventGift: (itemId: number) => CraftResult;
  /** 鐵匠鋪技能更換（`07-affix-ability.md` § 7S.8）。線上模式回 Promise */
  applyAbilityCrystal: (instanceId: number, crystalType: AbilityType) => CraftResult | Promise<CraftResult>;
  /** 裝備附著（`06-equipment-acquire.md` § 6A.3.2）：目標可在身上或背包，材料取自背包、個人倉庫、帳號倉庫 */
  attachEquipment: (targetId: number, materialId: number) => CraftResult | Promise<CraftResult>;
  /** 印記師（`46-sigil.md`） */
  /** 單機同步結算；線上模式回 Promise（server 判定） */
  applySigil: (itemId: number, sigilType: SigilType, affixIndex: number | null) => SigilApplyResult | Promise<SigilApplyResult>;
  /** 印記兌換（`46-sigil.md` § 46.13）。線上模式回 Promise */
  exchangeSigils: (target: SigilType, inputs: SigilCounts, fee: SigilCounts, quantity?: number) => CraftResult | Promise<CraftResult>;
  /** 新手 NPC：領取新手裝（`13-town.md` § 13.11）；回傳領到的名稱 */
  /**
   * 旅館休息（`13-town.md` § 13.7）。判定在這裡，元件不可自己改 store ——
   * 線上模式的角色狀態由 server 推回來，本機改的會被蓋掉，金幣也不會真的扣。
   */
  restAtInn: (mode: 'full' | 'hp' | 'mp') => boolean;
  /** 星盤套用整份配點（`56-star-chart.md` § 56.7）：不合法不套；退掉的已點節點扣洗點金幣，金幣不足不套 */
  applyStarChart: (nodeIds: string[]) => boolean;
  /** 魔法學院學基礎魔法（`13-town.md` § 13.6）：Lv1~3 付金幣、Lv4 以上交魔法書 */
  learnBasicMagic: (skillId: string) => boolean;
  /** 魔法學院製作魔法書：碎片＋素材換一本 */
  craftSpellbook: (bookItemId: number) => boolean;
  /** 試驗場的免費補滿（`50-training-ground.md` § 50.5.3）；只在試驗場內有效 */
  restoreInTrainingGround: () => boolean;
  /**
   * 試驗場沙盒的道具消耗（`97-selfhosted-server.md` § 97.2）：只扣庫存，效果由 client 沙盒套用。
   * 只在試驗場內；任一行數量非正整數或庫存不足整筆不扣
   */
  consumeTrainingItems: (lines: { itemId: number; amount: number }[]) => boolean;
  /** 戰鬥後的等待／恢復門檻（存在角色偏好，線上模式由 server 的迴圈讀取） */
  setAfterCombatThreshold: (key: AfterCombatThresholdKey, value: number) => void;
  claimStarterGear: () => Promise<string[]>;
  enhanceStarterGear: (itemId: number) => Promise<{ ok: boolean; message: string; enhancement?: number }>;
  /** 背包強化卷軸（`35-inventory-constraints.md` § 35.5.5） */
  enhanceWithScroll: (scrollItemId: number, itemId: number, slot?: EquipSlot) => EnhanceOutcome | null | Promise<EnhanceOutcome | null>;
  /**
   * === 倉庫存取（`13-town.md` § 13.8）===
   * 手動存取與村莊腳本的自動存取共用這兩個 action。
   */
  depositToWarehouse: (params: WarehouseMove) => void;
  withdrawFromWarehouse: (params: WarehouseMove) => void;
  /** 帳號倉庫金幣（跨角色轉移用）。回傳實際搬動的金額 */
  depositWarehouseGold: (amount: number) => number;
  withdrawWarehouseGold: (amount: number) => number;
  discardInventoryItem: (id: number) => void;
  /** § 35.5.3：拖出背包後等待確認的丟棄請求 */
  pendingDiscard: PendingDiscard | null;
  requestDiscard: (req: PendingDiscard) => void;
  /** § 35.5.3「多項丟棄」：多選後等待確認的丟棄請求。與 `pendingDiscard` 同時只會有一個 */
  pendingDiscardBatch: PendingDiscard[] | null;
  requestDiscardBatch: (reqs: PendingDiscard[]) => void;
  cancelDiscard: () => void;
  confirmDiscard: (amount: number) => void;
  /** `amounts` 與 `pendingDiscardBatch` 一一對應 */
  confirmDiscardBatch: (amounts: number[]) => void;
  acceptAdventurerQuest: (quest: AdventurerQuest) => void;
  abandonAdventurerQuest: (questId: string) => void;
  completeAdventurerQuest: (questId: string) => void;
  refreshQuestBoard: (difficulty: AdventurerQuestDifficulty) => void;
  /** § 36.6.3：花 50 貢獻重刷單一分頁 */
  rerollQuestBoard: (difficulty: AdventurerQuestDifficulty) => void;
  initQuestBoard: () => void;
  /** 任務板不屬於目前城鎮時才重新產生（§ 36.6.3：同城重刷只能走 `rerollQuestBoard`） */
  ensureQuestBoardForTown: () => void;
  /** 加入製作追蹤（§ 36.13.2）。滿 3 個或已追蹤同配方時不做事 */
  acceptCraftQuest: (templateId: number, unique?: boolean) => void;
  /** 取消製作任務（§ 36.13.5）。無代價，不動貢獻 */
  abandonCraftQuest: (questId: string) => void;
  /** 過了更新時刻的懸賞清單重新生成（§ 53.4）；未過時刻不做事 */
  ensureBountyBoards: () => void;
  /** 簽目前城鎮清單上的契約（§ 53.3）；價格由定價等級查表 */
  signBounty: (contractId: string, takeBetter: boolean) => void;
  /** 放棄已簽契約，不退款（§ 53.3） */
  abandonBounty: (contractId: string) => void;
  setBountyCompare: (settings: BountyCompareSettings) => void;
  saveState: () => void;
  /** 強制把 dirty 狀態寫進持久層（§ 97.4） */
  flushSaveNow: () => Promise<void>;
  /** 推一則系統訊息到戰鬥日誌。面板動作的提示與結果一律走這裡，不各自持有 log 陣列 */
  pushSystemLog: (text: string) => void;
}

/**
 * 倉庫金幣輸入框空白時 `parseInt('')` 產生 NaN，把身上與倉庫的餘額一起寫成 NaN，
 * 金額本身無法從存檔還原。這是那一次事故的一次性補回，每個瀏覽器只執行一次。
 * 補回後即可刪除本區塊與 `takeGoldNaNRepair()` 的呼叫點。
 */
const GOLD_NAN_REPAIR_AMOUNT = 2_379_024;
const GOLD_NAN_REPAIR_KEY = 'mayana_gold_nan_repair';

/** 帳號倉庫（`19-account-character.md` § 19.7），選角與建角都要讀入 */
async function loadSharedWarehouse(userId: number, session: Session) {
  const storedEquipment = (await session.repo.listSharedWarehouseEquipment(userId)).map(resolveEquipment);
  const storedMaterials: BagItem[] = [];
  for (const row of await session.repo.listSharedWarehouse(userId)) {
    if (row.type === 'equipment') continue;
    const entry = makeBagItem(row.itemTemplateId!, row.amount);
    if (entry) storedMaterials.push(entry);
  }
  // 金幣是餘額不是物品，自 v16 起存在獨立表（`18-data-schema.md` § 18.7）
  const storedGold = await session.repo.getWarehouseGold(userId);
  const goldCorrupted = !Number.isFinite(storedGold);
  return { storedEquipment, storedMaterials, warehouseGold: goldCorrupted ? 0 : storedGold, goldCorrupted };
}

function takeGoldNaNRepair(): number {
  const storage = globalThis.localStorage;
  if (!storage) return 0;
  if (storage.getItem(GOLD_NAN_REPAIR_KEY)) return 0;
  storage.setItem(GOLD_NAN_REPAIR_KEY, '1');
  return GOLD_NAN_REPAIR_AMOUNT;
}

const MAX_LOGS = 200;

/**
 * § 24.5.1 / § 24.10.1：暈眩狀態下無法使用任何道具
 * 回傳 true 表示本次使用被暈眩阻擋。
 */
function blockedByStun(
  state: { activeEffects: ActiveEffect[]; combatLogs: CombatLog[] },
  set: (partial: Partial<GameState>) => void,
): boolean {
  if (!isPlayerStunned(state.activeEffects)) return false;
  set({ combatLogs: addLog(state.combatLogs, { text: '暈眩中，無法使用道具', type: 'system' }) });
  return true;
}

/** 職業魔法由星盤生效節點決定（`56-star-chart.md` § 56.4）：補上新生效的、移除已退回的，其餘技能不動 */
function withStarClassSkills(skills: Skill[], char: Pick<Character, 'className' | 'starChart'>): Skill[] {
  const learned = starLearnedClassSkillIds(char.starChart, char.className);
  const kept = skills.filter(s => !isClassMagic(s.id) || learned.includes(s.id));
  const added = learned.filter(id => !kept.some(s => s.id === id)).map(id => instantiateFromTemplate(id, 0)).filter(Boolean) as Skill[];
  return [...kept, ...added];
}

/**
 * 寫入新的星盤配點（`56-star-chart.md` § 56.7）：退回點數 × 每點費用扣金幣，金幣不足不寫；
 * 職業魔法隨生效節點增減；HP／MP 夾在新的有效上限內並存檔。
 */
function commitStarChart(get: () => GameState, set: (partial: Partial<GameState>) => void, allocated: string[], refunded: number): boolean {
  const state = get();
  const char = state.character!;
  const cost = refunded * starRefundCostPerPoint(char.level);
  if (char.gold < cost) return false;
  const skills = withStarClassSkills(state.skills, { className: char.className, starChart: allocated });
  const next = { ...char, starChart: allocated, gold: char.gold - cost, skills };
  next.hp = Math.min(next.hp, getEffectiveMaxHp(next, state.equippedGear, state.activeEffects));
  next.mp = Math.min(next.mp, getEffectiveMaxMp(next, state.equippedGear, state.activeEffects));
  const text = refunded > 0 ? `星盤退回 ${refunded} 點，花費 ${cost.toLocaleString()} 金幣` : '';
  set({ character: next, skills, ...(text ? { combatLogs: addLog(state.combatLogs, { text, type: 'system' }) } : {}) });
  get().saveState();
  return true;
}

function addLog(logs: CombatLog[], entry: CombatLog): CombatLog[] {
  const next = [...logs, entry];
  return next.length > MAX_LOGS ? next.slice(-MAX_LOGS) : next;
}

/**
 * 最大 HP／MP 的詞綴是**固定值**（`07-affix.md` § 7.3.1），直接加算，不是百分比。
 * 飾品模板的 `bonusHp`／`bonusMp` 仍是另一個加算來源。
 */
export function getEffectiveMaxHp(char: Character, gear: EquippedGear, activeEffects: ActiveEffect[]): number {
  return getMaxHp(char, getEffectiveGearArray(char, activeEffects, gear));
}

export function getEffectiveMaxMp(char: Character, gear: EquippedGear, activeEffects: ActiveEffect[]): number {
  return getMaxMp(char, getEffectiveGearArray(char, activeEffects, gear));
}

function isInArpgCombat(session: Session): boolean {
  const monsters = session.mapMonster.getState().monsters;
  if (monsters.length === 0) return false;
  const playerPos = session.mapControl.getState().playerPosition;
  return monsters.some(m => {
    const dx = m.position.x - playerPos.x;
    const dy = m.position.y - playerPos.y;
    return Math.sqrt(dx * dx + dy * dy) <= 8;
  });
}

// === 腳本 template selector（唯一真相在 scriptTemplates，讀取一律走這裡）===

export function selectActiveTemplate(state: GameState): ScriptTemplate {
  return resolveActiveTemplate(state.scriptTemplates, state.activeTemplateId);
}

export function selectEmergencyRetreat(state: GameState): EmergencyRetreat {
  return selectActiveTemplate(state).emergencyRetreat;
}

type StoreSet = (partial: Partial<GameState>) => void;
type StoreGet = () => GameState;

function persistTemplates(get: StoreGet, session: Session): void {
  const char = get().character;
  if (char?.id) saveLocalPreferences(char.id, get(), session);
}

/** 所有腳本編輯都寫進「使用中的那一頁」，寫完立刻持久化 */
function updateActiveTemplate(
  set: StoreSet,
  get: StoreGet,
  updater: (template: ScriptTemplate) => ScriptTemplate,
  session: Session,
): void {
  const activeId = selectActiveTemplate(get()).id;
  set({
    scriptTemplates: get().scriptTemplates.map(t => (t.id === activeId ? updater(t) : t)),
  });
  persistTemplates(get, session);
}

export function createGameStore(session: Session) {
  return create<GameState>((set, get) => ({
  phase: 'title',
  userId: null,
  characterList: [],
  character: null,
  equippedGear: {},
  inventory: [],
  bagItems: [],
  skills: [],
  combatLogs: [],
  lastDropResult: null,
  gameLoopId: null,
  regenActive: false,
  scriptRules: DEFAULT_SCRIPT,
  scriptTemplates: [createDefaultTemplate()],
  activeTemplateId: DEFAULT_TEMPLATE_ID,
  persistentLoopActive: false,
  lastPotionUsedAt: 0,
  lastPotionCooldown: 0,
  lastHuntLocation: null,
  huntReturnPending: false,
  lastVillageTickAt: 0,
  searchMode: 'auto',
  pressureRate: rates.pressure,
  pressureMembers: 1,
  ...DEFAULT_AFTER_COMBAT_THRESHOLDS,
  quickSlots: emptyQuickSlots(),
  bagSlotMap: {},
  talentBagOrder: {},
  storedEquipment: [],
  storedMaterials: [],
  warehouseGold: 0,
  personalStoredEquipment: [],
  personalStoredMaterials: [],
  activeEffects: [],
  adventurerQuests: [],
  adventurerQuestBoard: createEmptyQuestBoard(),
  questBoardTownId: null,
  guildProgress: { rank: 'F', points: 0 },
  craftQuests: [],
  bountyBoards: {},
  bountyContracts: [],
  bountyCompare: defaultBountyCompareSettings(),
  arenaRun: null,
  arenaSlots: EMPTY_ARENA_SLOTS,
  abilityCrystals: [],
  statistics: createDefaultStatistics(),

  setPhase: (phase) => set({ phase }),

  initUser: async () => {
    const existingUser = await session.repo.firstUser();
    if (existingUser) {
      set({ userId: existingUser.id! });
    } else {
      const id = await session.repo.addUser({ createdAt: Date.now() });
      set({ userId: id });
    }
  },

  loadCharacterList: async () => {
    const userId = get().userId;
    if (!userId) return;
    const chars = await session.repo.listCharacters(userId);
    const list: CharacterSummary[] = chars.map(c => ({
      id: c.id!,
      name: c.name,
      className: c.className,
      level: c.level,
      // 不傳 equippedGear / activeEffects：角色選擇畫面只算建角配點 + Lv.51+ 配點
      attributes: getTotalAttributes(c),
    }));
    set({ characterList: list, phase: 'characterSelect' });
  },

  selectCharacter: async (characterId) => {
    const char = await session.repo.getCharacter(characterId);
    if (!char) return;

    const items = await session.repo.listEquipmentByOwner(char.id!);
    const equipped: EquippedGear = {};
    const inventory: EquipmentInstance[] = [];
    const personalStoredEquipItems: EquipmentInstance[] = [];
    for (const item of items) {
      const resolved = resolveEquipment(item);
      if (resolved.equipped) {
        equipped[resolved.slot] = resolved;
      } else if (resolved.inStorage && resolved.storageType === 'personal') {
        personalStoredEquipItems.push(resolved);
      } else if (!resolved.inStorage) {
        inventory.push(resolved);
      }
    }

    // 存檔裡右手與臂甲不符搭配限制時卸下臂甲（`06-equipment.md` § 6.5）
    const guardConflict = equipped.leftHand?.type === 'armGuard' ? armGuardConflict(char.className, equipped.rightHand?.type) : null;
    const loadedGuard = guardConflict ? equipped.leftHand! : null;
    if (loadedGuard) {
      loadedGuard.equipped = false;
      equipped.leftHand = null;
      inventory.push(loadedGuard);
      await session.repo.updateEquipment(loadedGuard.id!, { equipped: false });
    }

    const shared = await loadSharedWarehouse(get().userId!, session);

    const bagRows = await session.repo.listBag(char.id!);
    // 名稱與分頁一律由 id 反查（§ 99.1），DB 列裡的舊 name 只是遷移殘留，不採用
    const bagItems: BagItem[] = bagRows
      .map(row => makeBagItem(row.itemTemplateId!, row.amount))
      .filter((b): b is BagItem => b !== null);

    // Load personal warehouse materials (character-level storage)
    const personalWarehouseRows = await session.repo.listPersonalWarehouse(char.id!);
    const personalStoredMaterials: BagItem[] = [];
    for (const row of personalWarehouseRows) {
      if (row.type !== 'equipment') {
        const entry = makeBagItem(row.itemTemplateId!, row.amount);
        if (entry) personalStoredMaterials.push(entry);
      }
    }

    const prefs = await loadLocalPreferences(char.id!, session);
    const scriptRules = prefs?.scriptRules ?? DEFAULT_SCRIPT;
    const scriptTemplates = prefs?.scriptTemplates ?? [createDefaultTemplate()];
    const activeTemplateId = prefs?.activeTemplateId ?? DEFAULT_TEMPLATE_ID;
    const lastHuntLocation = prefs?.lastHuntLocation ?? null;
    const huntReturnPending = prefs?.huntReturnPending ?? false;
    // 技能格指向未習得的技能時剔除（§ 35.7.4）；名單取自這隻角色實際學到的招
    const quickSlots = normalizeQuickSlots(
      prefs?.quickSlots,
      new Set((char.skills ?? []).map(s => s.id)),
    );
    // § 35.17：格子位置不在 prefs 裡，走獨立 key
    const bagSlotMap = await loadBagLayout(char.id!, session);
    const talentBagOrder = await loadTalentBagLayout(char.id!, session);
    const afterCombatHpThreshold = prefs?.afterCombatHpThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatHpThreshold;
    const afterCombatMpThreshold = prefs?.afterCombatMpThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatMpThreshold;
    const afterCombatHpResumeThreshold = prefs?.afterCombatHpResumeThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatHpResumeThreshold;
    const afterCombatMpResumeThreshold = prefs?.afterCombatMpResumeThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatMpResumeThreshold;
    const adventurerQuests = prefs?.adventurerQuests ?? [];
    const guildProgress = prefs?.guildProgress ?? { rank: 'F', points: 0 };
    const craftQuests = prefs?.craftQuests ?? [];
    const bountyBoards = prefs?.bountyBoards ?? {};
    const bountyContracts = prefs?.bountyContracts ?? [];
    const bountyCompare = normalizeBountyCompareSettings(prefs?.bountyCompare);
    const arenaRun = normalizeArenaRun(prefs?.arenaRun);
    const arenaSlots = normalizeArenaSlots(prefs?.arenaSlots);
    const abilityCrystals = prefs?.abilityCrystals ?? [];
    // 舊存檔缺少後來新增的統計欄位，補上預設值
    const statistics = normalizeStatistics(prefs?.statistics);

    // 載入角色即重置（`26-spawn-pressure.md` § 26.3 重置條件）
    char.areaEnteredAt = gameNow();
    char.areaKills = 0;

    // 離線金幣結算在前，要用到更新前的 `lastSeenAt`（`04-character.md` § 4.12）
    const loginAt = Date.now();
    const offlineGold = settleOfflineGold(char, loginAt);
    // 離線時長換成加倍存量（`04-character.md` § 4.11）
    Object.assign(char, accrueRestedExp(offlineGold.char, loginAt));
    if (offlineGold.mail) {
      await sendOfflineGoldMail(offlineGold.mail, {
        lastSeenAt: char.lastSeenAt, restedExpMs: char.restedExpMs, huntGold: 0, huntMs: 0,
      }, session.repo);
    }

    char.starChart = normalizeStarAllocation(char.starChart ?? [], char.className, char.level);
    char.skills = withStarClassSkills(char.skills ?? [], char);

    // 讀檔防線：存檔裡的金幣曾被 NaN 汙染過，NaN 會沿著每次加減擴散出去
    const goldCorrupted = !Number.isFinite(char.gold) || shared.goldCorrupted;
    if (!Number.isFinite(char.gold)) char.gold = 0;
    if (goldCorrupted) char.gold += takeGoldNaNRepair();

    set({
      character: char,
      equippedGear: equipped,
      inventory,
      skills: (char.skills ?? []).map(s => {
        // 遊戲時鐘自載入起算，存檔中的冷卻時間戳不再有意義
        return instantiateFromTemplate(s.id, 0);
      }).filter(Boolean) as Skill[],
      bagItems,
      storedMaterials: shared.storedMaterials,
      storedEquipment: shared.storedEquipment,
      warehouseGold: shared.warehouseGold,
      personalStoredEquipment: personalStoredEquipItems,
      personalStoredMaterials,
      scriptRules,
      scriptTemplates,
      activeTemplateId,
      lastHuntLocation,
      huntReturnPending,
      quickSlots,
      bagSlotMap,
      talentBagOrder,
      afterCombatHpThreshold,
      afterCombatMpThreshold,
      afterCombatHpResumeThreshold,
      afterCombatMpResumeThreshold,
      adventurerQuests,
      guildProgress,
      craftQuests,
      bountyBoards,
      bountyContracts,
      bountyCompare,
      arenaRun,
      arenaSlots,
      abilityCrystals,
      statistics,
      phase: 'explore',
      ...(loadedGuard ? { combatLogs: addLog(get().combatLogs, { text: `已卸下 ${loadedGuard.name}：${guardConflict}`, type: 'system' }) } : {}),
    });
    get().startRegen();
    get().startPersistentLoop();
    get().initQuestBoard();
    get().ensureBountyBoards();
    get().purgeExpiredEventItems();

    startTalentAndMailboxInit(char.id!, char.level, session);
    const region = getRegion(char.currentRegion);
    if (region?.type !== 'town') {
      get().startExploring();
    }
  },

  deleteCharacter: async (characterId) => {
    await session.repo.deleteCharacterEquipment(characterId);
    await session.repo.deleteBag(characterId);
    await session.repo.deletePersonalWarehouse(characterId);
    /*
     * characterId 會被重用，下列各項必須一併清除：
     * 天賦格、未領取的信、背包排列（§ 35.17）、天賦分頁順序、換版清理的版本戳記。
     */
    await session.repo.deleteTalentSlots(characterId);
    await session.repo.deleteMailByCharacter(characterId);
    await session.repo.deleteCharacter(characterId);
    await session.repo.deleteCharacterPrefs(characterId);
    if (get().character?.id === characterId) {
      session.talent.getState().reset();
      session.mailbox.getState().reset();
    }
    await get().loadCharacterList();
  },

  logout: async () => {
    get().stopExploring();
    get().stopRegen();
    get().stopPersistentLoop();
    await saveGame(get(), session);
    set({
      character: null,
      equippedGear: {},
      inventory: [],
      bagItems: [],
      skills: [],
      combatLogs: [],
      storedEquipment: [],
      personalStoredEquipment: [],
      personalStoredMaterials: [],
      activeEffects: [],
      scriptRules: DEFAULT_SCRIPT,
      scriptTemplates: [createDefaultTemplate()],
      activeTemplateId: DEFAULT_TEMPLATE_ID,
      quickSlots: emptyQuickSlots(),
      bagSlotMap: {},
  talentBagOrder: {},
      adventurerQuests: [],
      adventurerQuestBoard: createEmptyQuestBoard(),
  questBoardTownId: null,
      guildProgress: { rank: 'F', points: 0 },
      craftQuests: [],
      bountyBoards: {},
      bountyContracts: [],
      bountyCompare: defaultBountyCompareSettings(),
      arenaRun: null,
      arenaSlots: EMPTY_ARENA_SLOTS,
      abilityCrystals: [],
    });
    // 天賦與信箱是獨立 store，不跟著 set 清掉的話會留著上一隻角色的資料
    session.talent.getState().reset();
    session.mailbox.getState().reset();
    await get().loadCharacterList();
  },

  createCharacter: async (name, className, bonusAttrs, appearance) => {
    const userId = get().userId;
    if (!userId) return;

    // Check character limit (max 4)
    const existingCount = await session.repo.countCharacters(userId);
    if (existingCount >= 4) return;

    const base = CLASS_BASE_ATTRIBUTES[className];

    // Determine starting skills based on class
    const startingSkills: Skill[] = [];
    if (className === 'elementalist' || className === 'priest') {
      startingSkills.push({ ...SKILL_WIND_BLADE });
    }

    const char: Character = {
      uuid: generateCharacterUuid(),
      // 密鑰只存在本機與匯出檔，伺服端只拿得到 SHA-256（§ 37.4.3）
      authToken: generateCharacterUuid(),
      userId,
      name,
      // 沒指定就給預設外觀 —— 角色一定要有外觀才畫得出來
      appearance: normalizeAppearance(appearance),
      className,
      level: 1,
      exp: 0,
      expToNext: getExpToNextLevel(1),
      hp: 0,
      mp: 0,
      baseAttributes: { ...base },
      bonusAttributes: bonusAttrs,
      gold: 100,
      currentArea: 'neutral-town',
      currentZone: 'newbie-neutral',
      currentRegion: 'neutral-town',
      currentFloor: null,
      skills: startingSkills,
      areaEnteredAt: gameNow(),
      areaKills: 0,
      restedExpMs: 0,
      lastSeenAt: Date.now(),
      huntGold: 0,
      huntMs: 0,
      createdAt: Date.now(),
    };
    char.hp = getMaxHp(char, []);
    char.mp = getMaxMp(char, []);
    const id = await session.repo.addCharacter(char);
    char.id = id;

    // 創角直接穿上整套新手裝（裝備Tier 1）。清單與新手指導員共用
    // `STARTER_GEAR_MAP`，不要在這裡另外推導一份。
    // 舊版寫死「短劍／木弓…＋皮甲」，發的其實是商店貨而不是新手裝，
    // 而且只有武器與胸甲兩件。
    const starterNames = new Set(getStarterGearNames(className));
    const starterTemplates = (await session.repo.listEquipmentTemplates())
      .filter(t => starterNames.has(t.name));

    const equippedGear: EquippedGear = {};
    for (const template of starterTemplates) {
      const fields = rollNewInstanceFields(template);
      const dbRecord: Partial<EquipmentInstance> = {
        templateId: template.id!, slot: template.slot, quality: 0, enhancement: 0, affixes: [],
        ...fields,
        ownerId: char.id!, equipped: true, isStarterGear: true,
      };
      const instId = await session.repo.addEquipment(dbRecord);
      equippedGear[template.slot as keyof EquippedGear] = resolveEquipment({
        id: instId, templateId: template.id!, name: template.name, type: template.type,
        slot: template.slot, isTwoHanded: template.isTwoHanded,
        quality: 0, enhancement: 0, affixes: [], ...fields,
        ownerId: char.id!, equipped: true, isStarterGear: true,
      });
    }

    // Save initial bag items to DB
    const starterBag = addPotionToBag([], 'red', 10);
    await session.repo.replaceBag(char.id!, starterBag.map(item => ({
      characterId: char.id!, name: item.name, type: item.type, itemTemplateId: item.itemId, amount: item.amount,
    })));

    char.hp = getEffectiveMaxHp(char, equippedGear, []);
    char.mp = getEffectiveMaxMp(char, equippedGear, []);
    const shared = await loadSharedWarehouse(userId, session);

    set({
      character: char,
      equippedGear,
      inventory: [],
      skills: startingSkills,
      bagItems: starterBag,
      storedMaterials: shared.storedMaterials,
      storedEquipment: shared.storedEquipment,
      warehouseGold: shared.warehouseGold,
      personalStoredEquipment: [],
      personalStoredMaterials: [],
      adventurerQuests: [],
      adventurerQuestBoard: createEmptyQuestBoard(),
  questBoardTownId: null,
      guildProgress: { rank: 'F', points: 0 },
      craftQuests: [],
      bountyBoards: {},
      bountyContracts: [],
      bountyCompare: defaultBountyCompareSettings(),
      arenaRun: null,
      arenaSlots: EMPTY_ARENA_SLOTS,
      abilityCrystals: [],
      phase: 'explore',
    });
    get().startRegen();
    // 常駐迴圈同時餵常駐天賦、緊急撤退與補給天賦（`runVillageScriptTick`）。
    // 少這一行的話新角色要登出重進才會有這三樣，而且不會報錯。
    get().startPersistentLoop();
    get().initQuestBoard();
    startTalentAndMailboxInit(char.id!, char.level, session);
  },

  loadCharacter: async () => {
    const userId = get().userId;
    if (!userId) return false;
    const char = await session.repo.lastCharacter(userId);
    if (!char) return false;
    await get().selectCharacter(char.id!);
    return true;
  },

  startExploring: () => {
    const existing = get().gameLoopId;
    if (existing) clearInterval(existing);

    // Map control system handles encounter via red dot collision
    // Only keep the HP/MP regen wait check for the old non-map flow
    set({ gameLoopId: null });
  },

  stopExploring: () => {
    const id = get().gameLoopId;
    if (id) clearInterval(id);
    set({ gameLoopId: null });
  },

  setSearchMode: (mode) => {
    set({ searchMode: mode });
    if (mode === 'auto') {
      get().startExploring();
    } else {
      get().stopExploring();
    }
  },

  startRegen: () => {
    set({ regenActive: true });
  },

  stopRegen: () => {
    set({ regenActive: false });
  },

  tickRegen: (elapsedMs) => {
    const loop = session.loop;
    const rageChar = get().character;
    // 星盤戰吼怒氣分支：buff 期間每秒怒氣（× 怒氣獲得倍率），算一次獲得
    const ragePerSecond = rageChar && usesRage(rageChar.className) ? rageBuffTotal(get().activeEffects, RAGE_PER_SECOND_STAT) : 0;
    const rageGear = rageChar ? getEffectiveGearArray(rageChar, get().activeEffects, get().equippedGear) : [];
    const rageNow = rageChar && ragePerSecond > 0
      ? clampRage((rageChar.rage ?? 0) + ragePerSecond * elapsedMs / 1000 * getRageGainScale(rageChar, rageGear, get().activeEffects), getRageMax(rageGear))
      : rageChar?.rage ?? 0;
    if (rageChar && usesRage(rageChar.className) && rageNow > 0) {
      const decayed = tickRageDecay(rageNow, loop.rageIdleMs ?? 0, elapsedMs, ragePerSecond > 0, getRageMax(rageGear));
      loop.rageIdleMs = decayed.idleMs;
      if (decayed.rage !== rageChar.rage) set({ character: { ...rageChar, rage: decayed.rage } });
    } else {
      loop.rageIdleMs = 0;
    }
    loop.regenHpAcc += elapsedMs;
    loop.regenMpAcc += elapsedMs;
    if (loop.regenHpAcc >= HP_REGEN_INTERVAL_MS) {
      loop.regenHpAcc -= HP_REGEN_INTERVAL_MS;
      const state = get();
      if (state.character && state.character.hp > 0) {
        const effMaxHp = getEffectiveMaxHp(state.character, state.equippedGear, state.activeEffects);
        if (state.character.hp < effMaxHp) {
          const inCombat = state.phase === 'combat' || isInArpgCombat(session);
          const allGear = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
          // 超重時停止自然回復（`29-regen.md` § 29.3）
          const overweight = getWeightStatus(state.character, allGear, state.bagItems, state.activeEffects).overweight;
          const regen = overweight ? 0 : getHpRegen(state.character, inCombat, allGear, state.activeEffects);
          if (regen > 0) {
            const newHp = Math.min(effMaxHp, state.character.hp + regen);
            set({ character: { ...state.character, hp: newHp } });
          }
        }
      }
    }
    if (loop.regenMpAcc >= MP_REGEN_INTERVAL_MS) {
      loop.regenMpAcc -= MP_REGEN_INTERVAL_MS;
      const state = get();
      if (state.character && state.character.hp > 0) {
        const effMaxMp = getEffectiveMaxMp(state.character, state.equippedGear, state.activeEffects);
        if (state.character.mp < effMaxMp) {
          const inCombat = state.phase === 'combat' || isInArpgCombat(session);
          const allGearMp = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
          const overweight = getWeightStatus(state.character, allGearMp, state.bagItems, state.activeEffects).overweight;
          const regen = overweight ? 0 : getMpRegen(state.character, inCombat, allGearMp, state.activeEffects);
          if (regen > 0) {
            const newMp = Math.min(effMaxMp, state.character.mp + regen);
            set({ character: { ...state.character, mp: newMp } });
          }
        }
      }
    }
  },

  equipItem: (requested) => {
    const state = get();
    // 只認自己背包裡的實例（`97-selfhosted-server.md` § 97.2）：傳入的物件只取 id
    const item = state.inventory.find(i => i.id != null && i.id === requested?.id);
    // 損毀裝備不可裝備（`46-sigil.md` § 46.15）
    if (!item || item.isDestroyed) return;

    if (item.requiredClass && item.requiredClass.length > 0 && state.character) {
      if (!item.requiredClass.includes(state.character.className)) {
        return;
      }
    }

    const gear = { ...state.equippedGear };
    const inv = [...state.inventory];

    let targetSlot = item.slot;
    if (targetSlot === 'ring1' && gear['ring1'] && !gear['ring2']) {
      targetSlot = 'ring2';
    }
    // 戰士雙持（`06-equipment.md` § 6.4）：右手已有單手武器、左手空著時，單手武器進左手
    if (targetSlot === 'rightHand' && !item.isTwoHanded && state.character && canDualWield(state.character)
      && gear.rightHand && !gear.rightHand.isTwoHanded && !gear.leftHand) {
      targetSlot = 'leftHand';
    }

    /*
     * 雙手武器與副手的雙向互斥（`06-equipment.md` § 6.5）。
     *
     * **臂甲不在互斥範圍內**：它套在前臂上，手仍然是空的，
     * 所以雙手武器照樣裝得下（`occupiesHand()`）。盾牌與魔導書要握著，不行。
     */
    if (item.isTwoHanded) {
      const otherSlot = targetSlot === 'rightHand' ? 'leftHand' : 'rightHand';
      if (occupiesHand(gear[otherSlot])) {
        set({ combatLogs: addLog(state.combatLogs, { text: `無法裝備 ${item.name}，需先卸除副手裝備`, type: 'system' }) });
        return;
      }
    }
    if (!item.isTwoHanded && occupiesHand(item)) {
      const otherSlot = targetSlot === 'rightHand' ? 'leftHand' : 'rightHand';
      if (gear[otherSlot]?.isTwoHanded) {
        set({ combatLogs: addLog(state.combatLogs, { text: `無法裝備 ${item.name}，已裝備雙手武器`, type: 'system' }) });
        return;
      }
    }
    // 臂甲搭配限制（`06-equipment.md` § 6.5）：裝臂甲時右手不符就擋下；換上不符的右手武器時自動卸下臂甲
    const className = state.character?.className;
    if (item.type === 'armGuard') {
      const conflict = armGuardConflict(className, gear.rightHand?.type);
      if (conflict) {
        set({ combatLogs: addLog(state.combatLogs, { text: `無法裝備 ${item.name}，${conflict}`, type: 'system' }) });
        return;
      }
    }
    const displacedGuard = targetSlot === 'rightHand' && gear.leftHand?.type === 'armGuard' && armGuardConflict(className, item.type)
      ? gear.leftHand : null;

    // § 35.1：裝備中一樣佔格，所以換裝的佔格數不變；會溢出的只有「換上格數較少的腰帶」
    const existingInSlot = gear[targetSlot];
    const gearAfterEquip: EquippedGear = { ...gear, [targetSlot]: item, ...(displacedGuard ? { leftHand: null } : {}) };
    const invAfterEquip = inv.filter(i => i.id !== item.id).concat(existingInSlot ? [existingInSlot] : [], displacedGuard ? [displacedGuard] : []);
    if (wouldOverflowBag(state.bagItems, invAfterEquip, gearAfterEquip)) {
      const lostSlots = (existingInSlot?.bonusBagSlots ?? 0) - (item.bonusBagSlots ?? 0);
      set({
        combatLogs: addLog(state.combatLogs, {
          text: `背包空間不足，換上${item.name}會少 ${lostSlots} 格`,
          type: 'system',
        }),
      });
      return;
    }

    // Unequip existing item in slot
    const existing = gear[targetSlot];
    if (existing) {
      existing.equipped = false;
      inv.push(existing);
      session.repo.updateEquipment(existing.id!, { equipped: false });
    }

    if (displacedGuard) {
      displacedGuard.equipped = false;
      inv.push(displacedGuard);
      gear.leftHand = null;
      session.repo.updateEquipment(displacedGuard.id!, { equipped: false });
    }

    // Equip
    gear[targetSlot] = item;
    item.equipped = true;
    item.slot = targetSlot;
    session.repo.updateEquipment(item.id!, { equipped: true, slot: targetSlot });

    const filtered = inv.filter(i => i.id !== item.id);
    set({
      equippedGear: gear,
      inventory: filtered,
      ...(displacedGuard ? {
        combatLogs: addLog(state.combatLogs, { text: `已卸下 ${displacedGuard.name}：${armGuardConflict(className, item.type)}`, type: 'system' }),
      } : {}),
    });
  },

  unequipItem: (slot) => {
    if (!EQUIP_SLOTS.has(slot)) return;
    const state = get();
    const gear = { ...state.equippedGear };
    const item = gear[slot];
    if (!item) return;

    // § 35.1：卸下不會多佔格（裝備中本來就佔著），但卸下腰帶會降低上限，仍須以卸下後的狀態判定
    const gearAfter: EquippedGear = { ...state.equippedGear, [slot]: null };
    if (wouldOverflowBag(state.bagItems, [...state.inventory, item], gearAfter)) {
      const lostSlots = item.bonusBagSlots ?? 0;
      set({
        combatLogs: addLog(state.combatLogs, {
          text: lostSlots > 0
            ? `背包空間不足，卸下${item.name}會少 ${lostSlots} 格`
            : '背包已滿，無法卸除裝備',
          type: 'system',
        }),
      });
      return;
    }

    item.equipped = false;
    if (slot === 'ring2') {
      item.slot = 'ring1';
    }
    // 雙持的左手武器卸下後回到右手欄位
    if (slot === 'leftHand' && !isOffhandDefenseType(item.type) && item.type !== 'armor') {
      item.slot = 'rightHand';
    }
    gear[slot] = null;
    session.repo.updateEquipment(item.id!, { equipped: false, slot: item.slot });
    set({ equippedGear: gear, inventory: [...state.inventory, item] });
  },

  usePotion: () => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;
    const allGear = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
    const effMaxHp = getEffectiveMaxHp(state.character, state.equippedGear, state.activeEffects);
    if (state.character.hp >= effMaxHp) {
      set({ combatLogs: addLog(state.combatLogs, { text: 'HP 已滿，無法使用藥水', type: 'system' }) });
      return;
    }
    let potionType: PotionType | null = null;
    if (getPotionCount(state.bagItems, 'red') > 0) potionType = 'red';
    if (getPotionCount(state.bagItems, 'orange') > 0) potionType = 'orange';
    if (getPotionCount(state.bagItems, 'white') > 0) potionType = 'white';
    if (!potionType) return;

    const config = POTION_CONFIG[potionType];
    const bonuses = getCombatBonuses(allGear, [], state.character!);
    const baseHeal = Math.floor(random() * (config.healMax - config.healMin + 1)) + config.healMin;
    const heal = Math.floor(baseHeal * (1 + bonuses.potion_effect / 100));
    const newHp = Math.min(effMaxHp, state.character.hp + heal);
    set({
      character: { ...state.character, hp: newHp },
      bagItems: consumePotionFromBag(state.bagItems, potionType),
      combatLogs: addLog(state.combatLogs, { text: `使用${config.name}回復 ${heal} HP`, type: 'system' }),
    });
    get().saveState();
  },

  usePotionByType: (type) => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;
    const effMaxHp = getEffectiveMaxHp(state.character, state.equippedGear, state.activeEffects);
    if (state.character.hp >= effMaxHp) {
      set({ combatLogs: addLog(state.combatLogs, { text: 'HP 已滿，無法使用藥水', type: 'system' }) });
      return;
    }
    if (getPotionCount(state.bagItems, type) <= 0) return;

    const now = gameNow();
    const config = POTION_CONFIG[type];
    if (now - state.lastPotionUsedAt < state.lastPotionCooldown) return;

    const allGear = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
    const bonuses = getCombatBonuses(allGear, [], state.character!);
    const baseHeal = Math.floor(random() * (config.healMax - config.healMin + 1)) + config.healMin;
    const heal = Math.floor(baseHeal * (1 + bonuses.potion_effect / 100));
    const newHp = Math.min(effMaxHp, state.character.hp + heal);
    set({
      character: { ...state.character, hp: newHp },
      bagItems: consumePotionFromBag(state.bagItems, type),
      lastPotionUsedAt: now,
      lastPotionCooldown: config.cooldown,
      combatLogs: addLog(state.combatLogs, { text: `使用${config.name}回復 ${heal} HP`, type: 'system' }),
    });
    get().saveState();
  },

  useSpeedPotion: (type) => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;
    const config = SPEED_POTION_CONFIG[type];
    if (!hasBagItem(state.bagItems, config.itemId)) return;

    const speedBuff: ActiveEffect = {
      id: `buff-speed-potion-${gameNow()}`,
      sourceSkillId: `speed-potion-${type}`,
      sourceSkillName: config.name,
      category: 'speed',
      type: 'buff',
      target: 'player',
      modifiers: [{ stat: 'attack_speed', value: SPEED_POTION_ATTACK_SPEED_PERCENT, isPercent: true }],
      startTime: gameNow(),
      duration: config.duration,
      tags: [],
      name: config.name,
      description: `攻速+${SPEED_POTION_ATTACK_SPEED_PERCENT}%`,
    };

    // 減速與加速互相抵銷（§ 24.4.6）
    const applied = applySpeedBuff(state.activeEffects, speedBuff);

    const newBag = consumeBagItem(state.bagItems, config.itemId);

    set({
      activeEffects: applied.effects,
      bagItems: newBag,
      combatLogs: addLog(state.combatLogs, applied.cancelledSlow
        ? { text: `使用${config.name}，解除減速`, type: 'debuff-self' }
        : { text: `使用${config.name}（攻速+33%）`, type: 'system' }),
    });
    get().saveState();
  },

  useBuffPotion: (type) => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;
    const config = BUFF_POTION_CONFIG[type];
    if (!hasBagItem(state.bagItems, config.itemId)) return;
    const name = getItemById(config.itemId)?.name ?? type;
    const now = gameNow();
    const buff: ActiveEffect = {
      id: `buff-${config.category}-${now}`,
      sourceSkillId: config.category,
      sourceSkillName: name,
      category: config.category,
      type: 'buff',
      target: 'player',
      modifiers: [config.modifier],
      startTime: now,
      duration: BUFF_POTION_DURATION_MS,
      tags: [],
      name,
      description: config.description,
    };
    set({
      activeEffects: applyPlayerBuff(state.activeEffects, buff, now).effects,
      bagItems: consumeBagItem(state.bagItems, config.itemId),
      combatLogs: addLog(state.combatLogs, { text: `使用${name}（${config.description}）`, type: 'system' }),
    });
    get().saveState();
  },

  useLuckyPotion: () => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;
    if (!hasBagItem(state.bagItems, LUCKY_POTION_ITEM_ID)) return;
    const name = getItemById(LUCKY_POTION_ITEM_ID)?.name ?? '幸運藥水';
    set({
      character: addLuckyPotion(state.character),
      bagItems: consumeBagItem(state.bagItems, LUCKY_POTION_ITEM_ID),
      combatLogs: addLog(state.combatLogs, { text: `使用${name}（掉寶倍率×2，上線時間 +2 小時）`, type: 'system' }),
    });
    get().saveState();
  },

  assignQuickSlot: (slotIdx, entry) => {
    if (slotIdx < 0 || slotIdx >= QUICK_SLOT_COUNT) return;
    const slots = [...get().quickSlots];
    // 同一個物品已在別格時先移除，避免重複佔格
    if (entry) {
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (!s) continue;
        if (s.kind === entry.kind
          && ((s.kind === 'potion' && entry.kind === 'potion' && s.potionType === entry.potionType)
            || (s.kind === 'bagItem' && entry.kind === 'bagItem' && s.itemId === entry.itemId)
            || (s.kind === 'equipment' && entry.kind === 'equipment' && s.equipmentId === entry.equipmentId))) {
          slots[i] = null;
        }
      }
    }
    slots[slotIdx] = entry;
    set({ quickSlots: slots });
    const char = get().character;
    if (char?.id) {
      saveLocalPreferences(char.id, get(), session);
    }
  },

  setTalentBagOrder: (order) => {
    if (!isBagSlotMap(order)) return;
    set({ talentBagOrder: order });
    const char = get().character;
    if (char?.id) saveTalentBagLayout(char.id, order, session);
  },

  setBagSlotMap: (slotMap) => {
    if (!isBagSlotMap(slotMap)) return;
    set({ bagSlotMap: slotMap });
    const char = get().character;
    if (char?.id) saveBagLayout(char.id, slotMap, session);
  },

  useQuickSlot: (slotIdx) => {
    const state = get();
    const action = resolveQuickSlotAction(state.quickSlots[slotIdx] ?? null);
    if (!action) return;

    switch (action.type) {
      case 'potion':
        get().usePotionByType(action.potionType);
        return;
      case 'speedPotion':
        get().useSpeedPotion(action.speedType);
        return;
      case 'buffPotion':
        get().useBuffPotion(action.buffType);
        return;
      case 'cure':
        get().useCureItem(action.itemId);
        return;
      case 'townScroll':
        get().useTownScroll(action.itemId);
        return;
      case 'travel': {
        // § 35.7：通行卷軸直飛。changeArea 會做卷軸檢查與消耗
        if (state.character?.currentRegion === action.regionId) {
          set({ combatLogs: addLog(state.combatLogs, { text: '已經在這個區域了', type: 'system' }) });
          return;
        }
        get().changeArea(action.regionId);
        return;
      }
      case 'equip': {
        // § 35.7.2：裝備中的東西還在背包上，所以這一格是穿／脫的切換，不再用完就清空
        const item = state.inventory.find(i => i.id === action.equipmentId);
        if (item) {
          get().equipItem(item);
          return;
        }
        const slot = SLOT_ORDER.find(s => state.equippedGear[s]?.id === action.equipmentId);
        if (slot) {
          get().unequipItem(slot);
          return;
        }
        // 裝備已被賣掉／丟棄／存進倉庫 → 該格失效，直接清空
        get().assignQuickSlot(slotIdx, null);
        return;
      }
      case 'skill': {
        const skill = state.skills.find(s => s.id === action.skillId);
        // 未習得 → 該格失效（§ 35.7.4）。CD／MP／武器不符**不清空**，那些是暫時狀態
        if (!skill) {
          get().assignQuickSlot(slotIdx, null);
          return;
        }
        get().castQuickSlotSkill(skill.id);
        return;
      }
    }
  },

  castQuickSlotSkill: (skillId) => {
    const state = get();
    const char = state.character;
    if (!char) return false;

    const baseSkill = state.skills.find(s => s.id === skillId);
    if (!baseSkill || baseSkill.type === 'passive') return false;

    const allGear = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
    // 星盤等級、冷卻與技能延伸：以施放當下為準
    const skill = resolveSkill(baseSkill, allGear, char, state.activeEffects);
    const weapon = getEquippedWeapon(allGear);
    const weaponType = weapon?.type !== 'armor' ? weapon?.type : undefined;
    const cooldownReduction = getSkillCooldownReduction(char, allGear, state.activeEffects);

    /*
     * § 3.6.2：CD 中／MP 不足／武器不符／血量不足一律**當場拒絕並說明原因**，不排隊等待。
     * 排隊會讓「按下去之後不知道何時會放」變成常態；說明原因是為了讓玩家
     * 分得出「還在轉 CD」與「這把武器放不出這招」——兩者的畫面都是灰的。
     */
    if (isPlayerSilenced(state.activeEffects)) {
      set({ combatLogs: addLog(state.combatLogs, { text: '沉默中，無法施展技能', type: 'system' }) });
      return false;
    }
    if ((session.loop.channelUntil ?? 0) > gameNow()) {
      set({ combatLogs: addLog(state.combatLogs, { text: '引導中，無法施展技能', type: 'system' }) });
      return false;
    }
    if (!skillMeetsWeaponRequirement(skill, weaponType)) {
      set({ combatLogs: addLog(state.combatLogs, { text: `${skill.name} 需要對應武器`, type: 'system' }) });
      return false;
    }
    if (char.mp < skill.mpCost) {
      set({ combatLogs: addLog(state.combatLogs, { text: `${skill.name} MP 不足`, type: 'system' }) });
      return false;
    }
    if (!hasSkillRage(skill, char.rage ?? 0)) {
      set({ combatLogs: addLog(state.combatLogs, { text: `${skill.name} 怒氣不足`, type: 'system' }) });
      return false;
    }
    if (isSkillHpBlocked(skill, char.hp)) {
      set({ combatLogs: addLog(state.combatLogs, { text: `${skill.name} 血量不足`, type: 'system' }) });
      return false;
    }
    if (!canUseSkill(skill, char.mp, gameNow(), cooldownReduction, undefined, char.rage ?? 0)) {
      set({ combatLogs: addLog(state.combatLogs, { text: `${skill.name} 冷卻中`, type: 'system' }) });
      return false;
    }

    /*
     * buff／治癒**不佔攻擊 tick**，立即施放（§ 3.6.2）。
     * 攻擊 tick 只在「有目標且進入射程」時才觸發，把補血排進去
     * 等於「地圖上沒怪就補不了血」—— 而那正是最需要手動補的時候。
     */
    if (skill.type === 'buff' || skill.type === 'heal') {
      return get().castSelfSkill(skill.id);
    }

    // 攻擊技能排進下一個攻擊 tick，由 ARPG 引擎覆蓋該 tick 的腳本判定
    session.combatCommand.getState().requestSkill(skill.id);
    return true;
  },

  castSelfSkill: (skillId) => {
    const state = get();
    const char = state.character;
    if (!char) return false;

    const skillIdx = state.skills.findIndex(s => s.id === skillId);
    if (skillIdx < 0) return false;
    const baseSkill = state.skills[skillIdx];
    if (baseSkill.type !== 'buff' && baseSkill.type !== 'heal') return false;

    const now = gameNow();
    const allGear = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
    // 星盤等級、冷卻與技能延伸：以施放當下為準，存回的仍是原技能
    const skill = resolveSkill(baseSkill, allGear, char, state.activeEffects);
    const cooldownReduction = getSkillCooldownReduction(char, allGear, state.activeEffects);
    if (isPlayerSilenced(state.activeEffects, now)) return false;
    if ((session.loop.channelUntil ?? 0) > now) return false;
    const effMaxMp = getEffectiveMaxMp(char, state.equippedGear, state.activeEffects);
    if (!canUseSkill(skill, char.mp, now, cooldownReduction, char.hp, char.rage ?? 0)) return false;
    const mpCost = skill.mpCost;

    let newSkills = [...state.skills];
    newSkills[skillIdx] = { ...baseSkill, lastUsedAt: now };
    if (skill.cooldownCutPercent) {
      const effective = newSkills.map(s => resolveSkill(s, allGear, char, state.activeEffects));
      newSkills = cutCoolingSkills(newSkills, i => effectiveCooldown(effective[i].cooldown, cooldownReduction), skill.cooldownCutPercent, now, skill.id);
    }

    if (skill.type === 'heal') {
      if (!skill.power) return false;
      const effMaxHp = getEffectiveMaxHp(char, state.equippedGear, state.activeEffects);
      // § 21.4c：治癒量走技能側公式（技能攻擊力 × 魔攻乘區 + INT 加成）× 治癒效果%
      const effectiveHeal = calculateHealAmount(char, skill.power, allGear, state.activeEffects);
      // 血契之星的 HP 消耗先扣，再補血（`56-star-chart.md` § 56.6）
      const healHpCost = resolveSelfHpCost(skill, char.hp, effMaxHp);
      if (skill.healOverTime) {
        // 星盤持續治癒：改為持續回復（buff 的 hot），全隊照常分享
        const hot = healOverTimeEffect(skill, effectiveHeal, now);
        set({
          character: { ...char, hp: char.hp - healHpCost, mp: char.mp - mpCost + (skill.mpRefund ?? 0) },
          skills: newSkills,
          activeEffects: applyPlayerBuff(state.activeEffects, hot).effects,
          combatLogs: addLog(state.combatLogs, { text: `施放 ${skill.name}：${hot.description}`, type: 'player' }),
        });
        shareBuffWithParty(session, skill, hot);
        pushSelfCastFx({ skillId: skill.id, healed: 0 }, session.loop.selfCastFx);
        get().saveState();
        return true;
      }
      const healed = Math.min(effMaxHp - (char.hp - healHpCost), effectiveHeal);
      set({
        character: { ...char, hp: char.hp - healHpCost + healed, mp: char.mp - mpCost + (skill.mpRefund ?? 0) },
        skills: newSkills,
        combatLogs: addLog(state.combatLogs, { text: `施放 ${skill.name} 回復 ${healed} HP`, type: 'player' }),
      });
      const partyHeals = shareHealWithParty(session, skill, effectiveHeal);
      pushSelfCastFx({ skillId: skill.id, healed, partyHeals }, session.loop.selfCastFx);
      get().saveState();
      return true;
    }

    // 自身 HP 消耗（`23-class-magic.md` § 23.5 魔力湧泉）：穿透減傷與護盾，最低留 1
    const hpCost = resolveSelfHpCost(skill, char.hp, getEffectiveMaxHp(char, state.equippedGear, state.activeEffects));
    const mpAfter = resolveMpAfterSelfCast(skill, char.mp, effMaxMp);
    const mpRestored = mpAfter - (char.mp - mpCost);
    const rageCast = resolveRageOnSelfCast(skill, char.rage ?? 0, getRageMax(allGear), getRageGainScale(char, allGear, state.activeEffects));
    if (skill.rageGain) markRageGain(session.loop);
    const hpAfter = resolveHpRestoreOnSelfCast(skill, char.hp - hpCost, getEffectiveMaxHp(char, state.equippedGear, state.activeEffects));
    const newChar = { ...char, mp: mpAfter, hp: hpAfter, ...(char.rage !== undefined || skill.rageGain ? { rage: rageCast.rage } : {}) };
    // 魔力護盾施放時顯示當下減傷 %（`23-class-magic.md` § 23.5）
    const manaShieldMax = skill.buffModifiers?.find(m => m.stat === MANA_SHIELD_STAT)?.value;
    const parts = [
      hpCost > 0 ? `消耗 ${hpCost} HP` : '',
      mpRestored > 0 ? `回復 ${mpRestored} MP` : '',
      skill.selfMpCostPercent ? `消耗 ${char.mp - mpAfter} MP` : '',
      hpAfter > char.hp - hpCost ? `回復 ${hpAfter - (char.hp - hpCost)} HP` : '',
      manaShieldMax !== undefined ? `目前減傷 ${manaShieldPercent(manaShieldMax, newChar.mp, effMaxMp)}%` : '',
    ].filter(Boolean);
    const logs = addLog(state.combatLogs, {
      text: parts.length > 0 ? `施放 ${skill.name}，${parts.join('，')}` : `施放 ${skill.name}`,
      type: 'player',
    });
    const buffDuration = skill.buffDuration;

    if (buffDuration) {
      const buffEffect: ActiveEffect = {
        id: `buff-${skill.id}-${now}`,
        sourceSkillId: skill.id,
        sourceSkillName: skill.name,
        category: buffCategoryOf(skill),
        type: 'buff',
        target: 'player',
        modifiers: rageCast.modifiers,
        startTime: now,
        duration: buffDuration,
        tags: [],
        name: skill.name,
        description: skill.buffEffect ?? '',
      };
      if (skill.hotAmount) buffEffect.hot = { amount: skill.hotAmount, interval: 1000 };
      if (skill.invincible) buffEffect.invincible = true;
      if (skill.immuneDebuff) buffEffect.immuneDebuff = true;
      if (skill.evadeCharges) buffEffect.evadeCharges = skill.evadeCharges;
      if (skill.shieldBreakBurst) buffEffect.shieldBreakBurst = skill.shieldBreakBurst;
      const shieldMod = buffEffect.modifiers?.find(m => m.stat === 'shield_absorb');
      if (shieldMod) {
        buffEffect.shieldRemaining = applyStarShieldPct(shieldMod.value + (skill.shieldPower ? getSkillSideValue(char, skill.shieldPower, allGear, state.activeEffects) : 0), char, allGear);
      }
      const applied = applyPlayerBuff(get().activeEffects, buffEffect);
      const buffLogs = applied.cancelledSlow
        ? addLog(logs, { text: `${skill.name} 解除了減速`, type: 'debuff-self' })
        : logs;
      set({ character: newChar, skills: newSkills, combatLogs: buffLogs, activeEffects: withMomentum(withNextAttackBonus(applied.effects, skill, now), allGear, skill, now) });
      shareBuffWithParty(session, skill, buffEffect);
    } else {
      set({ character: newChar, skills: newSkills, combatLogs: logs, activeEffects: withMomentum(get().activeEffects, allGear, skill, now) });
    }

    /*
     * 常駐腳本碰不到 Pixi，所以演出走佇列（`48-vfx.md` § 48.8.5）——
     * 少了這一行，設在常駐腳本上的 buff 一個特效都不會演。
     */
    pushSelfCastFx({ skillId: skill.id, healed: 0 }, session.loop.selfCastFx);
    get().saveState();
    return true;
  },

  useCureItem: (itemId) => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;

    const def = getCureItem(itemId);
    if (!def) return;

    if (!hasBagItem(state.bagItems, itemId)) return;

    // § 24.10.1：無對應 debuff 時不可使用
    if (!hasCurableDebuff(def, state.activeEffects)) {
      set({ combatLogs: addLog(state.combatLogs, { text: '沒有需要解除的狀態', type: 'system' }) });
      return;
    }

    const now = gameNow();
    const cleared = state.activeEffects.filter(
      e => e.type === 'debuff' && e.target === 'player'
        && def.cures.includes(e.category)
        && now < e.startTime + e.duration
    );
    const remaining = state.activeEffects.filter(e => !cleared.includes(e));
    const newBag = consumeBagItem(state.bagItems, itemId);

    set({
      activeEffects: remaining,
      bagItems: newBag,
      combatLogs: addLog(state.combatLogs, {
        text: `使用${getItemById(itemId)?.name ?? def.name}，解除 ${cleared.map(e => e.name).join('、')}`,
        type: 'debuff-self',
      }),
    });
    get().saveState();
  },

  useTownScroll: (scrollItemId) => {
    const state = get();
    if (!state.character) return;
    if (blockedByStun(state, set)) return;

    const scrollInfo = getTownScrollByItemId(scrollItemId);
    if (!scrollInfo) return;

    if (!hasBagItem(state.bagItems, scrollItemId)) return;
    // 競技場撤退（`55-arena.md` § 55.5）：票券全留、寫排行榜，傳送照回城卷軸；不觸發「返回上次掛機點」
    if (getRegion(state.character.currentRegion)?.type === 'arena') {
      leaveArenaRun(session, 'retreat');
      set({ huntReturnPending: false });
    }

    const newBag = consumeTownScroll(state.bagItems, scrollItemId);
    const char = { ...state.character };
    char.currentArea = scrollInfo.townId;
    char.currentRegion = scrollInfo.townId;
    char.currentFloor = null;
    char.mapPositionX = undefined;
    char.mapPositionY = undefined;
    const townZone = ZONES.find(z => z.regions.includes(scrollInfo.townId));
    if (townZone) char.currentZone = townZone.id;
    char.areaEnteredAt = gameNow();
    char.areaKills = 0;

    get().stopExploring();
    set({
      character: char,
      bagItems: newBag,
      phase: 'explore',
      combatLogs: addLog(state.combatLogs, { text: `使用${scrollInfo.name}，傳送至${scrollInfo.townName}`, type: 'system' }),
    });
    saveGame(get(), session);
  },

  changeArea: (areaId) => {
    const state = get();
    if (!state.character) return;
    const arenaBlock = arenaNavigationBlock(state.character.currentRegion, areaId);
    if (arenaBlock) {
      set({ combatLogs: addLog(state.combatLogs, { text: arenaBlock, type: 'system' }) });
      return;
    }
    const region = getRegion(areaId);

    if (region?.entryScrollItemId) {
      if (!hasBagItem(state.bagItems, region.entryScrollItemId)) {
        const scrollLabel = getItemById(region.entryScrollItemId)?.name ?? '通行卷軸';
        set({ combatLogs: addLog(state.combatLogs, { text: `需要 ${scrollLabel} 才能進入！`, type: 'system' }) });
        return;
      }
      set({ bagItems: consumeBagItem(state.bagItems, region.entryScrollItemId) });
    }

    const zone = region ? ZONES.find(z => z.id === region.zoneId) : undefined;
    const updated = {
      ...state.character,
      currentArea: areaId,
      currentZone: zone?.id ?? state.character.currentZone,
      currentRegion: areaId,
      currentFloor: region?.type === 'dungeon' ? (region.floors?.[0]?.floor ?? 1) : null,
      areaEnteredAt: gameNow(),
      areaKills: 0,
      mapPositionX: undefined,
      mapPositionY: undefined,
    };
    const areaName = region?.name ?? areaId;
    set({
      character: updated,
      combatLogs: addLog(state.combatLogs, { text: `進入 ${areaName}！`, type: 'system' }),
    });
    // 必須在 saveGame 之前，否則存到的是舊快照
    get().rememberHuntLocation();
    saveGame(get(), session);
    get().stopExploring();
    get().startExploring();
  },

  navigateTo: (location) => {
    const state = get();
    if (!state.character) return;
    const arenaBlock = arenaNavigationBlock(state.character.currentRegion, location.regionId);
    if (arenaBlock) {
      set({ combatLogs: addLog(state.combatLogs, { text: arenaBlock, type: 'system' }) });
      return;
    }

    const result = canNavigateTo(location, state.bagItems);
    if (!result.success) {
      set({ combatLogs: addLog(state.combatLogs, { text: result.error!, type: 'system' }) });
      return;
    }

    let newBag = state.bagItems;
    if (result.scrollConsumed) {
      newBag = consumeScroll(state.bagItems, result.scrollConsumed);
    }

    const region = getRegion(location.regionId);
    const updated = {
      ...state.character,
      currentArea: location.regionId,
      currentZone: location.zoneId,
      currentRegion: location.regionId,
      currentFloor: location.floor,
      areaEnteredAt: gameNow(),
      areaKills: 0,
      mapPositionX: undefined,
      mapPositionY: undefined,
    };

    const floorText = location.floor != null ? ` ${location.floor}F` : '';
    const areaName = region?.name ?? location.regionId;
    set({
      character: updated,
      bagItems: newBag,
      combatLogs: addLog(state.combatLogs, { text: `進入 ${areaName}${floorText}！`, type: 'system' }),
    });
    // 必須在 saveGame 之前，否則存到的是舊快照
    get().rememberHuntLocation();
    saveGame(get(), session);
    get().stopExploring();
    if (region?.type !== 'town') {
      get().startExploring();
    }
  },

  setScriptRules: (rules) => {
    set({ scriptRules: rules });
    const char = get().character;
    if (char?.id) {
      saveLocalPreferences(char.id, get(), session);
    }
  },

  setEmergencyRetreat: (retreat) => {
    if (!isValidEmergencyRetreat(retreat, SCROLL_TOWN_IDS)) return;
    updateActiveTemplate(set, get, t => ({ ...t, emergencyRetreat: retreat }), session);
  },

  setActiveTemplate: (id) => {
    if (!get().scriptTemplates.some(t => t.id === id)) return;
    set({ activeTemplateId: id });
    // 常駐腳本換了一整份，計時器要重掛
    get().startPersistentLoop();
    persistTemplates(get, session);
  },

  addScriptTemplate: () => {
    const templates = get().scriptTemplates;
    if (templates.length >= MAX_SCRIPT_TEMPLATES) return;
    const created = createScriptTemplate(`tpl-${Date.now()}`, nextTemplateName(templates));
    set({ scriptTemplates: [...templates, created], activeTemplateId: created.id });
    get().startPersistentLoop();
    persistTemplates(get, session);
  },

  duplicateScriptTemplate: (id) => {
    const templates = get().scriptTemplates;
    if (templates.length >= MAX_SCRIPT_TEMPLATES) return;
    const source = templates.find(t => t.id === id);
    if (!source) return;
    const copy: ScriptTemplate = {
      ...source,
      id: `tpl-${Date.now()}`,
      name: nextTemplateName(templates),
    };
    set({ scriptTemplates: [...templates, copy], activeTemplateId: copy.id });
    get().startPersistentLoop();
    persistTemplates(get, session);
    void session.talent.getState().copyTemplate(source.id, copy.id);
  },

  renameScriptTemplate: (id, name) => {
    const trimmed = normalizeTemplateName(name);
    if (!trimmed) return;
    set({
      scriptTemplates: get().scriptTemplates.map(t => (t.id === id ? { ...t, name: trimmed } : t)),
    });
    persistTemplates(get, session);
  },

  removeScriptTemplate: (id) => {
    // 預設 template 不可刪 —— 這同時保證清單永遠不會空掉
    if (!isDeletableTemplate(id)) return;
    const remaining = get().scriptTemplates.filter(t => t.id !== id);
    if (remaining.length === 0) return;
    const activeId = get().activeTemplateId === id ? remaining[0].id : get().activeTemplateId;
    set({ scriptTemplates: remaining, activeTemplateId: activeId });
    get().startPersistentLoop();
    persistTemplates(get, session);
    void session.talent.getState().dropTemplate(id);
  },

  startPersistentLoop: () => {
    session.loop.persistentAcc = 0;
    set({ persistentLoopActive: true });
  },

  stopPersistentLoop: () => {
    set({ persistentLoopActive: false });
  },

  tickPersistent: () => {
    const state = get();
    if (!state.character) return;

    get().clearExpiredEffects();

    const now = gameNow();
    const char = state.character;
    const allGear = getEffectiveGearArray(state.character!, state.activeEffects, state.equippedGear);
    const cooldownReduction = getSkillCooldownReduction(char, allGear, state.activeEffects);

    /**
     * HP 取樣（`hp_dropped_recently`）。在常駐 loop 維護：它每 300ms 跑一次，
     * 是全遊戲最穩定的取樣節奏，掛在戰鬥 tick 上則會隨攻速變頻。
     */
    const effMaxHp = getEffectiveMaxHp(char, state.equippedGear, state.activeEffects);
    const hpSamples = session.loop.hpSamples;
    hpSamples.push({ t: now, percent: effMaxHp > 0 ? (char.hp / effMaxHp) * 100 : 100 });
    while (hpSamples.length > 0 && now - hpSamples[0].t > HP_SAMPLE_WINDOW_MS) hpSamples.shift();

    const ctx: PersistentScriptContext = {
      character: char,
      // 星盤等級與技能延伸：就緒判定看改寫後的冷卻與 MP，與戰鬥天賦一致
      skills: resolveSkills(state.skills, allGear, char, state.activeEffects),
      bagItems: state.bagItems,
      lastPotionUsedAt: state.lastPotionUsedAt,
      lastPotionCooldown: state.lastPotionCooldown,
      now,
      activeEffects: state.activeEffects,
      cooldownReduction,
      effectiveMaxHp: getEffectiveMaxHp(char, state.equippedGear, state.activeEffects),
      effectiveMaxMp: getEffectiveMaxMp(char, state.equippedGear, state.activeEffects),
      /**
       * 共用鑲材（§ 51.4.5）在常駐格也要成立，因此這幾個欄位不能只餵給戰鬥。
       * 少一個就等於那些鑲材鑲進常駐格之後永遠不觸發，而且不會報錯。
       */
      playerPos: session.mapControl.getState().playerPosition,
      monsterPositions: session.mapMonster.getState().monsters.map(m => m.position),
      weaponType: getEquippedWeapon(allGear)?.type,
      hpHistory: hpSamples,
      weightPercent: getWeightPercent(char, allGear, state.bagItems, state.activeEffects),
      teammateHpPercents: teammateHpPercents(session),
      party: partyScriptView(session),
      // 進地圖（`attachInstance`）前 session 還沒有戰鬥狀態
      target: session.combat ? getCurrentTargetView(session.combat.engine) : undefined,
      monsters: session.combat ? buildScriptMonsters(session.combat.engine) : undefined,
    };

    // 規則來自天賦格（`51-auto-talent.md`），不再讀 template 的規則陣列
    const action = evaluatePersistentScript(talentPersistentRules(state.activeTemplateId, session.talent.getState().slots), ctx);
    if (!action) {
      const retreatCtx: EmergencyRetreatContext = {
        character: char,
        bagItems: state.bagItems,
        inCombat: isInArpgCombat(session),
        effectiveMaxHp: getEffectiveMaxHp(char, state.equippedGear, state.activeEffects),
      };
      const retreat = evaluateEmergencyRetreat(selectEmergencyRetreat(state), retreatCtx);
      if (retreat) {
        const scroll = retreat.scrollTownId
          ? TOWN_SCROLL_CONFIG[retreat.scrollTownId] ?? null
          : findScrollInBag(state.bagItems);
        if (!scroll) return;
        set({ huntReturnPending: true });
        // 與手動使用回城卷軸共用同一條流程（停止探索、重置地圖座標、存檔）
        get().useTownScroll(scroll.itemId);
        return;
      }
      // 保命動作都沒事做的時候才輪到村莊腳本（它會花錢、賣東西、把角色傳走）
      get().runVillageScriptTick();
      return;
    }

    switch (action.type) {
      case 'potion': {
        drinkPotion(set, state, char, allGear, now, action.potionType ?? 'red');
        break;
      }
      case 'speed_potion': {
        const speedType = action.speedPotionType ?? 'green';
        get().useSpeedPotion(speedType);
        break;
      }
      case 'cure_item': {
        if (action.cureItemId == null) return;
        get().useCureItem(action.cureItemId);
        break;
      }
      /*
       * buff／治癒與快捷格的手動施放**共用同一支** `castSelfSkill()`（§ 3.6.2）。
       * 兩份實作會走鐘：MP 扣除、CD 寫入、buff 疊加規則、特效佇列全都要一致，
       * 而其中任何一項改了只改一邊，症狀都是「手動放跟自動放效果不同」這種難查的 bug。
       */
      case 'buff_skill':
      case 'heal_skill': {
        if (!action.skillId) break;
        get().castSelfSkill(action.skillId);
        break;
      }
      case 'use_town_scroll': {
        const scroll = findScrollInBag(state.bagItems);
        if (!scroll) break;
        set({ huntReturnPending: true });
        get().useTownScroll(scroll.itemId);
        break;
      }
      case 'use_consumable': {
        if (action.itemId == null) break;
        consumeItemById(get, action.itemId);
        break;
      }
      /*
       * 補到指定百分比：每一次判定喝一瓶，到標了條件就不成立，自然停下來。
       * 藥水冷卻擋住時直接跳過這一次（§ 51.4.10）。
       */
      case 'refill_to_percent': {
        const target = action.value ?? 80;
        const effMaxHp = getEffectiveMaxHp(char, state.equippedGear, state.activeEffects);
        if (char.hp / effMaxHp * 100 >= target) break;
        drinkPotion(set, state, char, allGear, now, action.potionType ?? 'red');
        break;
      }
      // 依序檢查，第一個沒生效的就放。一次只放一個，下一輪再處理下一個
      // 走位只設意圖，實際移動由 ARPG 的 FSM 處理（§ 51.4.9 T5）
      case 'keep_distance':
      case 'close_in':
      case 'follow_leader':
        session.combatCommand.getState().requestMove({
          kind: action.type, distance: action.distance, followMode: action.followMode,
        });
        break;
      case 'refill_all_buffs': {
        const next = nextRefillBuff(action, {
          skills: state.skills, activeEffects: state.activeEffects, now,
          mp: char.mp, hp: char.hp, rage: char.rage ?? 0,
          cooldownReduction: getSkillCooldownReduction(char, allGear, state.activeEffects),
        });
        if (next) get().castSelfSkill(next);
        break;
      }
    }
  },

  rememberHuntLocation: () => {
    const char = get().character;
    if (!char) return;
    // 城鎮不是掛機點，記下去會讓「返回上次掛機點」原地打轉
    if (getRegion(char.currentRegion)?.type === 'town') return;
    set({
      lastHuntLocation: {
        zoneId: char.currentZone,
        regionId: char.currentRegion,
        floor: char.currentFloor,
      },
      huntReturnPending: false,
    });
  },

  runVillageScriptTick: () => {
    const state = get();
    const char = state.character;
    if (!char) return;

    const rules = talentVillageRules(state.activeTemplateId, session.talent.getState().slots);
    if (rules.length === 0) return;

    const now = gameNow();
    if (now - state.lastVillageTickAt < VILLAGE_TICK_MS) return;
    set({ lastVillageTickAt: now });

    const templates = getCachedEquipmentTemplates();
    const equippedIds = new Set(
      Object.values(state.equippedGear).filter(Boolean).map(e => e!.id)
    );
    const ctx: VillageScriptContext = {
      className: char.className,
      // 不傳 activeEffects／equippedGear：篩選基準不含裝備與 buff（§ 49.4）
      selfAttributes: getTotalAttributes(char),
      gold: char.gold,
      bagItems: state.bagItems,
      inventory: state.inventory,
      equippedIds,
      templates,
      bagUsedSlots: getBagUsedSlots(state.bagItems, state.inventory, state.equippedGear),
      bagMaxSlots: getBagMaxSlots(state.equippedGear),
      inTown: getRegion(char.currentRegion)?.type === 'town',
      currentArea: char.currentArea,
      lastHuntLocation: state.lastHuntLocation,
      huntReturnPending: state.huntReturnPending,
      warehouse: {
        shared: { materials: state.storedMaterials, equipment: state.storedEquipment },
        personal: { materials: state.personalStoredMaterials, equipment: state.personalStoredEquipment },
        gold: state.warehouseGold,
      },
      bagFreeSlots: getBagMaxSlots(state.equippedGear)
        - getBagUsedSlots(state.bagItems, state.inventory, state.equippedGear),
      weightPercent: (() => {
        const w = getWeightStatus(
          char,
          getEffectiveGearArray(char, state.activeEffects, state.equippedGear),
          state.bagItems,
          state.activeEffects,
        );
        return w.capacity > 0 ? (w.carried / w.capacity) * 100 : 0;
      })(),
      // 旅館有沒有事情可做（`13-town.md` § 13.7）。全滿又沒異常狀態時為 false。
      abilityCrystals: state.abilityCrystals,
      needsInn: needsFullRest(
        char,
        getEffectiveMaxHp(char, state.equippedGear, state.activeEffects),
        getEffectiveMaxMp(char, state.equippedGear, state.activeEffects),
        state.activeEffects,
      ),
    };

    const action = evaluateVillageScript(rules, ctx);
    if (!action) return;

    switch (action.type) {
      case 'return_town': {
        const scroll = findReturnScroll(action.scrollTownId, ctx);
        if (!scroll) return;
        set({ huntReturnPending: true });
        get().useTownScroll(scroll.itemId);
        break;
      }
      case 'use_inn': {
        // 旅館：恢復 HP／MP ＋ 解除異常狀態（`13-town.md` § 13.7）。與手動休息同一支
        get().restAtInn('full');
        break;
      }
      case 'return_to_hunt': {
        const target = state.lastHuntLocation;
        if (!target) return;
        get().navigateTo({ zoneId: target.zoneId, regionId: target.regionId, floor: target.floor });
        break;
      }
      case 'buy_item': {
        // 逐組下單：一組不在貨架上不影響其他組
        const bought = collectBuyItems(action, ctx).filter(line => get().buyBagItems([line]) > 0);
        if (bought.length === 0) return;
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：購買${formatItemLines(bought)}`, type: 'system' }) });
        break;
      }
      case 'sell_materials': {
        const items = collectVillageSellMaterials(action, ctx);
        if (items.length === 0) return;
        const gained = get().sellBagItems(items.map(i => ({ itemId: i.itemId, amount: i.amount })));
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：販售素材 ${items.length} 種，獲得 ${gained.toLocaleString()}G`, type: 'system' }) });
        break;
      }
      case 'sell_equipment': {
        const items = collectVillageSellEquipment(action, ctx);
        if (items.length === 0) return;
        const gained = get().sellEquipmentInstances(items.map(i => i.id!));
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：販售裝備 ${items.length} 件，獲得 ${gained.toLocaleString()}G`, type: 'system' }) });
        break;
      }
      case 'deposit_materials': {
        const items = collectDepositMaterials(action, ctx);
        if (items.length === 0) return;
        get().depositToWarehouse({
          warehouse: getWarehouseKind(action),
          materials: items.map(i => ({ itemId: i.itemId, amount: i.amount })),
        });
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：存入素材 ${items.length} 種`, type: 'system' }) });
        break;
      }
      case 'deposit_items': {
        const items = collectDepositItems(action, ctx);
        if (items.length === 0) return;
        get().depositToWarehouse({ warehouse: getWarehouseKind(action), materials: items });
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：存入道具 ${items.length} 種`, type: 'system' }) });
        break;
      }
      case 'dismantle_equipment': {
        const picks = collectVillageDismantle(action, ctx);
        if (picks.length === 0) return;
        commitDismantle(session, get, set, picks);
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：拆解裝備 ${picks.length} 件，獲得 ${formatDismantleGain(picks)}`, type: 'system' }) });
        break;
      }
      case 'discard_equipment': {
        const items = collectDiscardEquipment(action, ctx);
        if (items.length === 0) return;
        const removed = new Set(items.map(i => i.id));
        if (char.id) for (const item of items) void session.repo.deleteEquipment(item.id!);
        set({ inventory: get().inventory.filter(i => !removed.has(i.id)) });
        get().saveState();
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：丟棄裝備 ${items.length} 件`, type: 'system' }) });
        break;
      }
      case 'deposit_equipment': {
        const items = collectDepositEquipment(action, ctx);
        if (items.length === 0) return;
        get().depositToWarehouse({
          warehouse: getWarehouseKind(action),
          equipmentIds: items.map(i => i.id!),
        });
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：存入裝備 ${items.length} 件`, type: 'system' }) });
        break;
      }
      case 'withdraw_item': {
        const lines = collectWithdrawItems(action, ctx);
        if (lines.length === 0) return;
        get().withdrawFromWarehouse({ warehouse: getWarehouseKind(action), materials: lines });
        set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：從倉庫取出${formatItemLines(lines)}`, type: 'system' }) });
        break;
      }
      case 'deposit_gold': {
        const amount = getDepositGoldAmount(action, ctx);
        const moved = get().depositWarehouseGold(amount);
        if (moved > 0) {
          set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：存入 ${moved.toLocaleString()}G`, type: 'system' }) });
        }
        break;
      }
      case 'withdraw_gold': {
        const amount = getWithdrawGoldAmount(action, ctx);
        const moved = get().withdrawWarehouseGold(amount);
        if (moved > 0) {
          set({ combatLogs: addLog(get().combatLogs, { text: `村莊腳本：領出 ${moved.toLocaleString()}G`, type: 'system' }) });
        }
        break;
      }
    }
  },

  addEffect: (effect) => {
    const { activeEffects } = get();
    // Same category buff overwrites (refresh duration)
    if (effect.type === 'buff') {
      const filtered = activeEffects.filter(
        e => !(e.type === 'buff' && e.category === effect.category && e.target === effect.target)
      );
      set({ activeEffects: [...filtered, effect] });
    } else {
      // Debuffs: DoT and stun cannot refresh while active；怪物身上的以怪物 id 對應
      const existing = activeEffects.find(
        e => e.category === effect.category && e.target === effect.target
          && (effect.target !== 'monster' || e.targetMonsterId === effect.targetMonsterId)
      );
      if (existing) return;
      set({ activeEffects: [...activeEffects, effect] });
    }
  },

  removeEffect: (id) => {
    set({ activeEffects: get().activeEffects.filter(e => e.id !== id) });
  },

  clearExpiredEffects: () => {
    const now = gameNow();
    set({ activeEffects: get().activeEffects.filter(e => e.startTime + e.duration > now) });
  },

  discardBagItem: (itemId, amount = 1) => {
    if (!isPositiveCount(amount)) return;
    const bag = get().bagItems;
    const existing = bag.find(b => b.itemId === itemId);
    if (!existing) return;
    const drop = Math.max(1, Math.min(amount, existing.amount));
    set({ bagItems: consumeBagItem(bag, itemId, drop) });
    saveGame(get(), session);
  },

  /**
   * === 商店買賣（`39-batch-sell.md`）===
   *
   * 三家商店的手動買賣、批量販售，之後的村莊腳本自動買賣，全部經過這三個 action。
   * 定價與可賣判定在 `systems/shop.ts`，這裡只負責寫入。
   */

  sellBagItems: (lines) => {
    if (!get().character || !Array.isArray(lines)) return 0;
    let bag = get().bagItems;
    let gained = 0;
    for (const line of lines) {
      if (!isPositiveCount(line?.amount)) continue;
      const held = bag.find(b => b.itemId === line.itemId);
      if (!held) continue;
      const actual = Math.min(line.amount, held.amount);
      if (actual <= 0) continue;
      gained += getItemSellPrice(line.itemId) * actual;
      bag = consumeBagItem(bag, line.itemId, actual);
    }
    if (gained === 0 && bag === get().bagItems) return 0;
    set({
      character: { ...get().character!, gold: get().character!.gold + gained },
      bagItems: bag,
    });
    get().saveState();
    return gained;
  },

  buyBagItems: (lines) => {
    const state = get();
    const char = state.character;
    if (!char || !Array.isArray(lines) || lines.length === 0) return 0;
    let cost = 0;
    let bag = state.bagItems;
    for (const line of lines) {
      const price = getGeneralStorePrice(char.currentRegion, line?.itemId);
      if (price === null || !Number.isSafeInteger(line.amount) || line.amount <= 0) return 0;
      cost += price * line.amount;
      bag = addBagItem(bag, line.itemId, line.amount);
    }
    if (!Number.isSafeInteger(cost) || cost > char.gold) return 0;
    if (getBagUsedSlots(bag, state.inventory, state.equippedGear) > getBagMaxSlots(state.equippedGear)) return 0;
    set({
      character: { ...char, gold: char.gold - cost },
      bagItems: bag,
    });
    get().saveState();
    return cost;
  },

  depositToWarehouse: ({ warehouse, equipmentIds = [], materials = [] }) => {
    const state = get();
    const shared = warehouse === 'shared';
    // 帳號倉庫的裝備要記 ownerId，沒有登入者就不搬裝備
    const canMoveEquip = shared ? !!state.userId : !!state.character;

    let inv = state.inventory;
    let bag = state.bagItems;
    let equip = shared ? state.storedEquipment : state.personalStoredEquipment;
    let mats = shared ? state.storedMaterials : state.personalStoredMaterials;

    if (canMoveEquip) {
      for (const id of equipmentIds) {
        const item = inv.find(i => i.id === id);
        if (!item) continue;
        const changes = shared
          ? { inStorage: true, storageType: 'shared' as const, ownerId: state.userId! }
          : { inStorage: true, storageType: 'personal' as const, ownerId: state.character!.id! };
        inv = inv.filter(i => i.id !== id);
        equip = [...equip, { ...item, ...changes }];
        session.repo.updateEquipment(id, changes);
      }
    }

    for (const line of materials) {
      if (!isPositiveCount(line?.amount)) continue;
      // 綁角色的道具不可存倉庫（`55-arena.md` § 55.8）
      if (isBoundItem(line.itemId)) continue;
      const held = bag.find(b => b.itemId === line.itemId);
      if (!held) continue;
      const actual = Math.min(line.amount, held.amount);
      if (actual <= 0) continue;
      bag = consumeBagItem(bag, line.itemId, actual);
      mats = addBagItem(mats, line.itemId, actual);
    }

    set({ inventory: inv, bagItems: bag, ...warehousePatch(shared, equip, mats) });
    get().saveState();
  },

  withdrawFromWarehouse: ({ warehouse, equipmentIds = [], materials = [] }) => {
    const state = get();
    const shared = warehouse === 'shared';
    // 取出的裝備要掛回自己名下，沒有角色就不動
    if (!state.character && equipmentIds.length > 0) return;

    let inv = state.inventory;
    let bag = state.bagItems;
    let equip = shared ? state.storedEquipment : state.personalStoredEquipment;
    let mats = shared ? state.storedMaterials : state.personalStoredMaterials;

    for (const id of equipmentIds) {
      const item = equip.find(i => i.id === id);
      if (!item) continue;
      const changes = shared
        ? { inStorage: false, storageType: undefined, ownerId: state.character!.id! }
        : { inStorage: false, storageType: undefined };
      equip = equip.filter(i => i.id !== id);
      inv = [...inv, { ...item, ...changes }];
      session.repo.updateEquipment(id, changes);
    }

    for (const line of materials) {
      if (!isPositiveCount(line?.amount)) continue;
      const held = mats.find(m => m.itemId === line.itemId);
      if (!held) continue;
      const actual = Math.min(line.amount, held.amount);
      if (actual <= 0) continue;
      mats = consumeBagItem(mats, line.itemId, actual);
      bag = addBagItem(bag, line.itemId, actual);
    }

    set({ inventory: inv, bagItems: bag, ...warehousePatch(shared, equip, mats) });
    get().saveState();
  },

  depositWarehouseGold: (amount) => {
    const char = get().character;
    // NaN 過不了 `<= 0`，不擋就會把身上與倉庫的餘額一起寫成 NaN
    if (!char || !Number.isFinite(amount) || amount <= 0) return 0;
    const actual = Math.min(amount, char.gold);
    if (actual <= 0) return 0;
    set({
      character: { ...char, gold: char.gold - actual },
      warehouseGold: get().warehouseGold + actual,
    });
    get().saveState();
    return actual;
  },

  withdrawWarehouseGold: (amount) => {
    const char = get().character;
    if (!char || !Number.isFinite(amount) || amount <= 0) return 0;
    const actual = Math.min(amount, get().warehouseGold);
    if (actual <= 0) return 0;
    set({
      character: { ...char, gold: char.gold + actual },
      warehouseGold: get().warehouseGold - actual,
    });
    get().saveState();
    return actual;
  },

  sellEquipmentInstances: (ids) => {
    const char = get().character;
    if (!char || !Array.isArray(ids) || ids.length === 0) return 0;
    const idSet = new Set(ids);
    const inventory = get().inventory;
    let gained = 0;
    const selling: EquipmentInstance[] = [];
    for (const item of inventory) {
      if (item.id == null || !idSet.has(item.id) || item.isStarterGear) continue;
      const price = getInstanceSellPrice(item, getTemplateById(item.templateId));
      if (price <= 0) continue;
      gained += price;
      selling.push(item);
    }
    if (selling.length === 0) return 0;

    const soldIds = new Set(selling.map(i => i.id));
    set({
      character: { ...char, gold: char.gold + gained },
      inventory: inventory.filter(i => !soldIds.has(i.id)),
    });
    session.repo.bulkDeleteEquipment(selling.map(i => i.id!));
    get().saveState();
    return gained;
  },

  pendingDiscard: null,
  pendingDiscardBatch: null,

  /** 只接受自己背包裡的東西；名稱與數量上限以自己的資料為準（§ 97.2） */
  requestDiscard: (req) => {
    const state = get();
    const { inventory, bag } = discardLookup(state.inventory, state.bagItems);
    const resolved = resolveDiscardFrom(inventory, bag, req);
    if (resolved) set({ pendingDiscard: resolved, pendingDiscardBatch: null });
  },

  /** 不屬於自己的項目剔除、重複的合併；項目數超過背包格數整筆不受理 */
  requestDiscardBatch: (reqs) => {
    const state = get();
    if (!Array.isArray(reqs) || reqs.length === 0 || reqs.length > getBagMaxSlots(state.equippedGear)) return;
    const { inventory, bag } = discardLookup(state.inventory, state.bagItems);
    const seen = new Set<string>();
    const entries: PendingDiscard[] = [];
    for (const req of reqs) {
      const resolved = resolveDiscardFrom(inventory, bag, req);
      if (!resolved) continue;
      const key = resolved.kind === 'equipment' ? `e${resolved.equipmentId}` : `b${resolved.itemId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(resolved);
    }
    if (entries.length > 0) set({ pendingDiscardBatch: entries, pendingDiscard: null });
  },

  cancelDiscard: () => set({ pendingDiscard: null, pendingDiscardBatch: null }),

  /** 數量 0 或負數時丟 1 個；非整數不處理 */
  confirmDiscard: (amount) => {
    const req = get().pendingDiscard;
    if (!req || !Number.isSafeInteger(amount)) return;
    const dropped = req.kind === 'equipment' ? 1 : Math.max(1, Math.min(amount, req.maxAmount));
    if (req.kind === 'equipment') {
      if (req.equipmentId != null) get().discardInventoryItem(req.equipmentId);
    } else if (req.itemId != null) {
      get().discardBagItem(req.itemId, dropped);
    }
    set({
      pendingDiscard: null,
      combatLogs: addLog(get().combatLogs, {
        text: `丟棄了 ${req.name}${dropped > 1 ? ` ×${dropped}` : ''}`,
        type: 'system',
      }),
    });
  },

  /** 每項數量夾在 1~持有量；任一數量非整數整筆不處理 */
  confirmDiscardBatch: (amounts) => {
    const entries = get().pendingDiscardBatch;
    if (!entries || !Array.isArray(amounts) || amounts.length !== entries.length) return;
    if (!amounts.every(a => Number.isSafeInteger(a))) return;
    let bag = get().bagItems;
    let logs = get().combatLogs;
    const inventory = get().inventory;
    const droppedIds = new Set<number>();
    entries.forEach((req, i) => {
      let dropped = 1;
      if (req.kind === 'equipment') {
        if (req.equipmentId == null || !inventory.some(it => it.id === req.equipmentId)) return;
        droppedIds.add(req.equipmentId);
      } else {
        const held = bag.find(b => b.itemId === req.itemId);
        if (!held) return;
        dropped = Math.max(1, Math.min(amounts[i], req.maxAmount, held.amount));
        bag = consumeBagItem(bag, held.itemId, dropped);
      }
      logs = addLog(logs, { text: `丟棄了 ${req.name}${dropped > 1 ? ` ×${dropped}` : ''}`, type: 'system' });
    });
    set({
      pendingDiscardBatch: null,
      bagItems: bag,
      inventory: droppedIds.size > 0 ? inventory.filter(it => !droppedIds.has(it.id!)) : inventory,
      combatLogs: logs,
    });
    if (droppedIds.size > 0) session.repo.bulkDeleteEquipment([...droppedIds]);
    saveGame(get(), session);
  },

  discardInventoryItem: (id) => {
    const inv = get().inventory;
    if (!inv.some(i => i.id != null && i.id === id)) return;
    set({ inventory: inv.filter(i => i.id !== id) });
    session.repo.deleteEquipment(id);
    saveGame(get(), session);
  },

  /** 只取傳入任務的 id，從自己的任務板取任務（§ 97.2） */
  acceptAdventurerQuest: (requested) => {
    const state = get();
    const quest = Object.values(state.adventurerQuestBoard).flat().find(q => q.id === requested?.id);
    if (!quest) return;
    const result = acceptAdvQuest(state.adventurerQuests, quest);
    if (!result) return;
    set({ adventurerQuests: result });
    saveGame(get(), session);
  },

  abandonAdventurerQuest: (questId) => {
    const state = get();
    const quest = state.adventurerQuests.find(q => q.id === questId);
    const { activeQuests, guildProgress } = abandonAdvQuest(
      state.adventurerQuests, questId, state.guildProgress
    );

    const townId = state.character?.currentArea as QuestTownId | undefined;
    const board = { ...state.adventurerQuestBoard };
    if (quest) {
      const diff = quest.difficulty;
      const oldList = board[diff];
      const idx = oldList.findIndex(q => q.id === questId);
      if (idx !== -1) {
        const newQuest = generateAdvSingleQuest(diff, guildProgress.rank, idx, townId);
        board[diff] = [...oldList.slice(0, idx), newQuest, ...oldList.slice(idx + 1)];
      }
    }

    set({ adventurerQuests: activeQuests, guildProgress, adventurerQuestBoard: board });
    saveGame(get(), session);
  },

  completeAdventurerQuest: (questId) => {
    const state = get();
    const quest = state.adventurerQuests.find(q => q.id === questId);
    const { activeQuests, guildProgress, reward, consumed } = completeAdvQuest(
      state.adventurerQuests, questId, state.guildProgress, state.bagItems
    );
    if (!reward) return;

    let newBag = state.bagItems;
    let newChar = state.character;

    // 交付型：先扣掉交出去的東西，再給獎勵（§ 36.11）
    if (consumed) newBag = consumeBagItem(newBag, consumed.itemId, consumed.amount);

    if (reward.type === 'gold' && newChar) {
      newChar = { ...newChar, gold: newChar.gold + reward.amount };
    } else if (reward.itemId != null) {
      // 名稱與背包分頁一律由 id 反查 seed（§ 99.1）——
      // 寫死成 material 會讓改歸 scroll 的道具（印記）在背包裡分裂成兩堆
      // 印記不佔格（§ 35.20），背包滿了照樣交得了任務
      if (!isSigilItemId(reward.itemId)
        && !hasBagItem(newBag, reward.itemId)
        && getBagUsedSlots(newBag, state.inventory, state.equippedGear) >= getBagMaxSlots(state.equippedGear)) {
        return;
      }
      newBag = addBagItem(newBag, reward.itemId, reward.amount);
    }

    const townId2 = state.character?.currentArea as QuestTownId | undefined;
    const board = { ...state.adventurerQuestBoard };
    if (quest) {
      const diff = quest.difficulty;
      const oldList = board[diff];
      const idx = oldList.findIndex(q => q.id === questId);
      if (idx !== -1) {
        const newQuest = generateAdvSingleQuest(diff, guildProgress.rank, idx, townId2);
        board[diff] = [...oldList.slice(0, idx), newQuest, ...oldList.slice(idx + 1)];
      }
    }

    const advQuestStats = { ...state.statistics, questsCompleted: state.statistics.questsCompleted + 1 };
    if (reward.type === 'gold') advQuestStats.totalGoldEarned += reward.amount;

    set({
      adventurerQuests: activeQuests,
      guildProgress,
      character: newChar,
      bagItems: newBag,
      statistics: advQuestStats,
      adventurerQuestBoard: board,
    });
    saveGame(get(), session);
  },

  acceptCraftQuest: (templateId, unique) => {
    if (!Number.isSafeInteger(templateId) || (unique !== undefined && typeof unique !== 'boolean')) return;
    const result = acceptCraftQuestFn(get().craftQuests, templateId, unique ? 'unique' : 'normal');
    if (!result) return;
    set({ craftQuests: result });
    saveGame(get(), session);
  },

  abandonCraftQuest: (questId) => {
    // § 36.13.5：取消製作任務不動貢獻，與冒險者工會的退出不同
    set({ craftQuests: abandonCraftQuestFn(get().craftQuests, questId) });
    saveGame(get(), session);
  },

  ensureBountyBoards: () => {
    const state = get();
    const now = Date.now();
    let boards: BountyBoards | null = null;
    for (const town of QUEST_TOWN_IDS) {
      if (!isBountyBoardStale(state.bountyBoards[town], now)) continue;
      boards ??= { ...state.bountyBoards };
      boards[town] = generateBountyBoard(town, random, now);
    }
    if (!boards) return;
    set({ bountyBoards: boards });
    saveGame(get(), session);
  },

  signBounty: (contractId, takeBetter) => {
    if (typeof contractId !== 'string') return;
    const withAddon = takeBetter === true;
    get().ensureBountyBoards();
    const state = get();
    const char = state.character;
    const town = char?.currentArea as QuestTownId | undefined;
    if (!char || !town || !QUEST_TOWN_IDS.includes(town)) return;
    const board = state.bountyBoards[town];
    const slotIndex = board?.slots.findIndex(c => c?.id === contractId) ?? -1;
    const contract = slotIndex >= 0 ? board!.slots[slotIndex] : null;
    if (!board || !contract) return;
    const block = getBountySignBlock(contract, withAddon, state.bountyContracts, char.gold);
    if (block) {
      get().pushSystemLog(`無法簽約：${BOUNTY_SIGN_BLOCK_TEXT[block]}`);
      return;
    }
    const price = getBountyTotalPrice(contract.priceLevel, withAddon)!;
    const slots = board.slots.map((c, i) => (i === slotIndex ? null : c));
    set({
      character: { ...char, gold: char.gold - price },
      bountyBoards: { ...state.bountyBoards, [town]: { ...board, slots } },
      bountyContracts: [...state.bountyContracts, { ...contract, kills: 0, takeBetter: withAddon }],
      combatLogs: addLog(state.combatLogs, { text: `簽下懸賞契約：${contract.monsterName}（-${price.toLocaleString()} 金幣）`, type: 'system' }),
    });
    saveGame(get(), session);
  },

  abandonBounty: (contractId) => {
    if (typeof contractId !== 'string') return;
    const state = get();
    if (!state.bountyContracts.some(c => c.id === contractId)) return;
    set({ bountyContracts: state.bountyContracts.filter(c => c.id !== contractId) });
    saveGame(get(), session);
  },

  setBountyCompare: (settings) => {
    set({ bountyCompare: normalizeBountyCompareSettings(settings) });
    saveGame(get(), session);
  },

  refreshQuestBoard: (difficulty) => {
    const state = get();
    const townId = state.character?.currentArea as QuestTownId | undefined;
    const board = { ...state.adventurerQuestBoard };
    board[difficulty] = generateQuestList(difficulty, state.guildProgress.rank, townId);
    set({ adventurerQuestBoard: board });
  },

  /**
   * § 36.6.3 手動刷新：只刷目前分頁，扣 50 貢獻。
   * 貢獻不足時不做任何事（UI 也會禁用按鈕），扣完跌破門檻照常降階。
   */
  rerollQuestBoard: (difficulty) => {
    const state = get();
    if (state.guildProgress.points < QUEST_BOARD_REFRESH_COST) return;

    const points = state.guildProgress.points - QUEST_BOARD_REFRESH_COST;
    const guildProgress = { rank: getRankForPoints(points), points };
    const townId = state.character?.currentArea as QuestTownId | undefined;
    const board = { ...state.adventurerQuestBoard };
    board[difficulty] = generateQuestList(difficulty, guildProgress.rank, townId);

    set({ adventurerQuestBoard: board, guildProgress });
    saveGame(get(), session);
  },

  initQuestBoard: () => {
    const state = get();
    const townId = state.character?.currentArea as QuestTownId | undefined;
    const difficulties = townId ? getTownDifficulties(townId) : QUEST_DIFFICULTY_ORDER;
    const board = createEmptyQuestBoard();
    for (const d of difficulties) {
      board[d] = generateQuestList(d, state.guildProgress.rank, townId);
    }
    set({ adventurerQuestBoard: board, questBoardTownId: townId ?? null });
  },

  ensureQuestBoardForTown: () => {
    const state = get();
    if (state.questBoardTownId === (state.character?.currentArea ?? null)) return;
    state.initQuestBoard();
  },

  pushSystemLog: (text: string) => {
    set(state => ({ combatLogs: addLog(state.combatLogs, { text, type: 'system' }) }));
  },

  buyShopEquipment: async (templateIds) => {
    const state = get();
    const char = state.character;
    if (!char?.id || templateIds.length === 0) return [];
    // 以 id 查模板（§ 99.1 第 3 條），一次撈齊
    const wanted = new Set(templateIds);
    const found = await session.repo.findEquipmentTemplates(t => wanted.has(t.id!));
    const byId = new Map(found.map(t => [t.id!, t]));
    const templates: EquipmentTemplate[] = [];
    for (const id of templateIds) {
      const t = byId.get(id);
      if (!t || t.acquireType !== 'shop') return [];
      templates.push(t);
    }
    const total = templates.reduce((sum, t) => sum + (t.buyPrice ?? 0), 0);
    if (total > char.gold) return [];
    const freeSlots = getBagMaxSlots(state.equippedGear) - getBagUsedSlots(state.bagItems, state.inventory, state.equippedGear);
    if (templates.length > freeSlots) return [];
    const instances = await createShopEquipment(templates, char.level, char.id, session.repo, char.className);
    const s2 = get();
    set({
      character: { ...s2.character!, gold: s2.character!.gold - total },
      inventory: [...s2.inventory, ...instances],
    });
    get().saveState();
    return instances;
  },

  craftEquipment: (templateId, abilityType, prerequisiteIds) => {
    // 快取命中時整段同步結算（無 id 的角色不持久化，與舊鐵匠鋪流程相同）；線上模式回 Promise
    const cached = getTemplateById(templateId);
    const run = (recipe: EquipmentTemplate | undefined): CraftResult | Promise<CraftResult> => {
      const char = get().character;
      if (!char) return { ok: false, message: '沒有角色' };
      if (!recipe || recipe.acquireType !== 'craft' || !recipe.craftMaterials?.length) return { ok: false, message: '無此配方' };
      const state = get();
      const sources = getCraftSources(state);
      const requirements = evaluateCraftRequirements(recipe, sources, char.gold);
      if (!requirements.ready) return { ok: false, message: requirements.gold.enough ? '材料不足' : '金幣不足' };
      if (getBagUsedSlots(state.bagItems, state.inventory, state.equippedGear) >= getBagMaxSlots(state.equippedGear)) return { ok: false, message: '背包已滿' };
      const chosenAbility = craftRequiresAbility(recipe) ? abilityType : undefined;
      if (craftRequiresAbility(recipe)
        && (!isAbilityType(chosenAbility) || !getCraftAbilityOptions(recipe, char.className).includes(chosenAbility))) {
        return { ok: false, message: '請選擇隨機技能' };
      }
      const prerequisites = pickCraftPrerequisites(recipe, sources, prerequisiteIds);
      if (!prerequisites) return { ok: false, message: '請選擇前置裝備' };

      const affixes = generateCraftAffixes(getAffixCategoryForSlot(recipe.slot, recipe.type), recipe, char.className);
      const fields = rollNewInstanceFields(recipe, { channel: 'craft', className: char.className, chosen: chosenAbility });
      return commitCraft(session, get, set, {
        recipe, kind: 'normal', materials: recipe.craftMaterials, prerequisites, goldCost: requirements.gold.need,
        record: { ...fields, affixes, isCraftedGear: true },
      });
    };
    return cached ? run(cached) : session.repo.findEquipmentTemplates(t => t.id === templateId).then(list => run(list[0]));
  },

  craftUniqueEquipment: (templateId, prerequisiteId) => {
    if (!Number.isSafeInteger(templateId)) return { ok: false, message: '無此配方' };
    const cached = getTemplateById(templateId);
    const run = (recipe: EquipmentTemplate | undefined): CraftResult | Promise<CraftResult> => {
      const char = get().character;
      if (!char) return { ok: false, message: '沒有角色' };
      if (!recipe || recipe.acquireType !== 'craft' || !isRecipeCraftable(recipe, 'unique')) return { ok: false, message: '無此配方' };
      const state = get();
      const sources = getCraftSources(state);
      const requirements = evaluateCraftRequirements(recipe, sources, char.gold, 'unique');
      if (!requirements.materials.every(m => m.enough)) return { ok: false, message: '材料不足' };
      if (!requirements.prerequisite?.enough) return { ok: false, message: '沒有可用的前置裝備' };
      if (!requirements.gold.enough) return { ok: false, message: '金幣不足' };
      if (getBagUsedSlots(state.bagItems, state.inventory, state.equippedGear) >= getBagMaxSlots(state.equippedGear)) return { ok: false, message: '背包已滿' };
      if (!Number.isSafeInteger(prerequisiteId)) return { ok: false, message: '請選擇前置裝備' };
      const blocked = listCraftPrerequisiteOptions(recipe, sources, 'unique').find(c => c.item.id === prerequisiteId);
      const block = blocked ? getUniqueCraftPrerequisiteBlock(blocked.item) : null;
      if (block) return { ok: false, message: UNIQUE_CRAFT_PREREQUISITE_BLOCK_TEXT[block] };
      const prerequisites = pickCraftPrerequisites(recipe, sources, [prerequisiteId], 'unique');
      if (!prerequisites) return { ok: false, message: '請選擇前置裝備' };

      return commitCraft(session, get, set, {
        recipe, kind: 'unique', materials: recipe.uniqueCraftMaterials!, prerequisites, goldCost: requirements.gold.need,
        record: { ...rollUniqueCraftProduct(recipe, char.className), isUniqueCraftedGear: true },
      });
    };
    return cached ? run(cached) : session.repo.findEquipmentTemplates(t => t.id === templateId).then(list => run(list[0]));
  },

  exchangeArenaBox: (boxItemId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    const box = getArenaBox(boxItemId);
    if (!box) return { ok: false, message: '沒有這種兌換箱' };
    if (getRegion(char.currentRegion)?.type !== 'town') return { ok: false, message: '只能在城鎮的競技場兌換' };
    if (getBagItemAmount(state.bagItems, box.ticketItemId) < box.price) return { ok: false, message: '票券不足' };
    if (getBagItemAmount(state.bagItems, box.itemId) <= 0 && isBagFull(state.bagItems, state.inventory, state.equippedGear)) {
      return { ok: false, message: '背包已滿' };
    }
    const bag = addBagItem(consumeBagItem(state.bagItems, box.ticketItemId, box.price), box.itemId, 1);
    if (char.id) {
      void session.repo.setBagItemAmount(char.id, box.ticketItemId, getBagItemAmount(bag, box.ticketItemId));
      void session.repo.setBagItemAmount(char.id, box.itemId, getBagItemAmount(bag, box.itemId));
    }
    set({ bagItems: bag });
    get().saveState();
    const name = getItemById(box.itemId)?.name ?? '兌換箱';
    return { ok: true, message: `兌換成功！獲得 ${name}`, name };
  },

  openArenaBox: (boxItemId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    // 結果寫系統訊息：背包開箱沒有自己的訊息欄
    const fail = (message: string): CraftResult => {
      get().pushSystemLog(message);
      return { ok: false, message };
    };
    const box = getArenaBox(boxItemId);
    if (!box) return fail('沒有這種兌換箱');
    if (getBagItemAmount(state.bagItems, box.itemId) <= 0) return fail('背包裡沒有這個兌換箱');
    // 開箱扣掉最後一個箱子會空出一格
    const freesSlot = getBagItemAmount(state.bagItems, box.itemId) === 1;
    if (!freesSlot && isBagFull(state.bagItems, state.inventory, state.equippedGear)) return fail('背包已滿');
    const candidates = arenaBoxCandidates(box, getCachedTemplates());
    if (candidates.length === 0) return fail('兌換箱內容不存在');
    const template = candidates[Math.floor(random() * candidates.length)];
    const record = rollArenaBoxEquipment(box, template, char.id!, char.className);
    // 先扣箱子再等 DB：等待期間的重複請求看得到已扣的數量
    const bag = consumeBagItem(state.bagItems, box.itemId, 1);
    set({ bagItems: bag });
    if (char.id) void session.repo.setBagItemAmount(char.id, box.itemId, getBagItemAmount(bag, box.itemId));
    const finish = (id: number | undefined): CraftResult => {
      const item = resolveEquipment({
        ...record, id, name: template.name, type: template.type, isTwoHanded: template.isTwoHanded,
      } as EquipmentInstance);
      set({ inventory: [...get().inventory, item] });
      get().pushSystemLog(`開箱獲得 ${item.name}`);
      get().saveState();
      return { ok: true, message: `開箱獲得 ${item.name}`, name: item.name };
    };
    return char.id ? session.repo.addEquipment(record).then(finish) : finish(undefined);
  },

  exchangeEventReward: (exchangeId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    const event = getActiveEvent(Date.now());
    if (!event) return { ok: false, message: '活動已結束' };
    const exchange = typeof exchangeId === 'string' ? getEventExchanges(event).find(e => e.id === exchangeId) : undefined;
    if (!exchange) return { ok: false, message: '沒有這個兌換項目' };
    if (getRegion(char.currentRegion)?.type !== 'town') return { ok: false, message: '只能在城鎮的冒險者工會兌換' };
    const have = getBagItemAmount(state.bagItems, exchange.currencyItemId);
    if (have < exchange.cost) return { ok: false, message: `${getItemById(exchange.currencyItemId)?.name ?? '活動道具'}不足` };
    // 扣光這一階的貨幣會空出一格
    const freesSlot = have === exchange.cost;
    if (!freesSlot && isBagFull(state.bagItems, state.inventory, state.equippedGear)) return { ok: false, message: '背包已滿' };
    const candidates = getEventExchangeCandidates(exchange, getCachedTemplates());
    if (candidates.length === 0) return { ok: false, message: '兌換內容不存在' };
    const template = pickDropTemplate(candidates, char.className);
    const { equipmentRecord } = rollDroppedEquipment(template, char.id!, getEventExchangeAffixLevel(exchange.tier), false, char.className);
    const record = equipmentRecord!;
    // 先扣貨幣再等 DB：等待期間的重複請求看得到已扣的數量
    const bag = consumeBagItem(state.bagItems, exchange.currencyItemId, exchange.cost);
    set({ bagItems: bag });
    if (char.id) void session.repo.setBagItemAmount(char.id, exchange.currencyItemId, getBagItemAmount(bag, exchange.currencyItemId));
    const finish = (id: number | undefined): CraftResult => {
      const item = resolveEquipment({
        ...record, id, name: template.name, type: template.type, isTwoHanded: template.isTwoHanded,
      } as EquipmentInstance);
      set({ inventory: [...get().inventory, item] });
      get().pushSystemLog(`兌換獲得 ${item.name}`);
      get().saveState();
      return { ok: true, message: `兌換獲得 ${item.name}`, name: item.name };
    };
    return char.id ? session.repo.addEquipment(record).then(finish) : finish(undefined);
  },

  openEventGift: (itemId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    // 結果寫系統訊息：背包開禮物沒有自己的訊息欄
    const fail = (message: string): CraftResult => {
      get().pushSystemLog(message);
      return { ok: false, message };
    };
    const found = Number.isSafeInteger(itemId) ? findEventGiftTable(Date.now(), itemId) : undefined;
    if (!found) return fail('活動已結束');
    const have = getBagItemAmount(state.bagItems, itemId);
    if (have <= 0) return fail('背包裡沒有這個道具');
    const sockName = getItemById(itemId)?.name ?? '活動道具';
    const gift = rollEventGift(found.table);
    let bag = consumeBagItem(state.bagItems, itemId, 1);
    let text: string;
    if ('gold' in gift) {
      set({ bagItems: bag, character: { ...char, gold: char.gold + gift.gold } });
      text = `${gift.gold.toLocaleString()} 金幣`;
    } else {
      // 已有同種或開掉最後一個（空出一格）時照常開；否則背包滿不能開
      const fits = getBagItemAmount(state.bagItems, gift.itemId) > 0 || have === 1
        || !isBagFull(state.bagItems, state.inventory, state.equippedGear);
      if (!fits) return fail('背包已滿');
      bag = addBagItem(bag, gift.itemId, gift.amount);
      set({ bagItems: bag });
      if (char.id) void session.repo.setBagItemAmount(char.id, gift.itemId, getBagItemAmount(bag, gift.itemId));
      text = `${getItemById(gift.itemId)?.name ?? '道具'} ×${gift.amount}`;
    }
    if (char.id) void session.repo.setBagItemAmount(char.id, itemId, getBagItemAmount(bag, itemId));
    get().pushSystemLog(`開啟 ${sockName}：獲得 ${text}`);
    get().saveState();
    return { ok: true, message: `獲得 ${text}`, name: text };
  },

  purgeExpiredEventItems: () => {
    const state = get();
    const char = state.character;
    if (!char) return;
    const now = Date.now();
    const expired = state.bagItems.filter(b => b.amount > 0 && isExpiredEventCurrency(b.itemId, now));
    if (expired.length === 0) return;
    set({ bagItems: state.bagItems.filter(b => !expired.includes(b)) });
    for (const b of expired) {
      if (char.id) void session.repo.setBagItemAmount(char.id, b.itemId, 0);
      get().pushSystemLog(`活動已結束，${getItemById(b.itemId)?.name ?? '活動道具'} ×${b.amount} 已移除`);
    }
    get().saveState();
  },

  dismantleEquipment: (instanceId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    // 只認背包裡未裝備的實例；`inventory` 不含身上裝備
    const item = state.inventory.find(i => i.id != null && i.id === instanceId);
    if (!item) return { ok: false, message: '沒有這件裝備' };
    // 掉落品的隨機技能存成結晶（`07-affix-ability.md` § 7S.8）；無配方者只得結晶
    const { yields, crystal } = getDismantleOutcome(item, getTemplateById(item.templateId));
    if (!yields && !crystal) return { ok: false, message: '這件裝備無法拆解' };
    const pick: VillageDismantlePick = { item, yields: yields ?? [], crystal };

    const newKinds = pick.yields.filter(m => getBagItemAmount(state.bagItems, m.itemId) <= 0).length;
    const usedAfter = getBagUsedSlots(state.bagItems, state.inventory, state.equippedGear) - 1 + newKinds;
    if (usedAfter > getBagMaxSlots(state.equippedGear)) return { ok: false, message: '背包已滿' };

    commitDismantle(session, get, set, [pick]);
    return { ok: true, message: `拆解 ${item.name}，獲得 ${formatDismantleGain([pick])}`, name: item.name };
  },

  applyAbilityCrystal: (instanceId, crystalType) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    const item = state.inventory.find(i => i.id != null && i.id === instanceId);
    if (!item) return { ok: false, message: '沒有這件裝備' };
    const crystal = state.abilityCrystals.find(c => c.type === crystalType);
    if (!crystal) return { ok: false, message: '沒有這顆技能結晶' };
    const template = getTemplateById(item.templateId);
    if (!template) return { ok: false, message: '沒有這件裝備' };
    const block = getCrystalApplyBlock(crystal, item, template);
    if (block) return { ok: false, message: CRYSTAL_APPLY_BLOCK_TEXT[block] };
    const cost = getCrystalApplyCost(template.tier ?? 0);
    if (char.gold < cost) return { ok: false, message: '金幣不足' };
    const ability = crystalToAbility(crystal, template)!;

    const updatedItem = { ...item, ability };
    if (item.id) void session.repo.updateEquipment(item.id, { ability });
    set({
      character: { ...char, gold: char.gold - cost },
      inventory: state.inventory.map(i => (i.id === item.id ? updatedItem : i)),
    });
    get().saveState();
    return { ok: true, message: `${item.name} 的隨機技能換成「${formatAbilityDisplay(ability)}」`, name: item.name };
  },

  attachEquipment: (targetId, materialId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    let slot: EquipSlot | null = null;
    let target: EquipmentInstance | null = state.inventory.find(i => i.id != null && i.id === targetId) ?? null;
    if (!target) {
      for (const s of SLOT_ORDER) {
        const it = state.equippedGear[s];
        if (it?.id != null && it.id === targetId) { target = it; slot = s; break; }
      }
    }
    if (!target) return { ok: false, message: '沒有目標裝備' };
    // 材料來源同製作（§ 6A.3「取用來源」）：身上裝備與公會倉庫不算
    const material = [...state.inventory, ...state.personalStoredEquipment, ...state.storedEquipment]
      .find(i => i.id != null && i.id === materialId);
    if (!material) return { ok: false, message: '沒有材料裝備' };
    const targetTemplate = getTemplateById(target.templateId);
    const materialTemplate = getTemplateById(material.templateId);
    if (!targetTemplate || !materialTemplate) return { ok: false, message: '沒有這件裝備' };
    const check = checkEquipAttach(target, targetTemplate, material, materialTemplate);
    if (!check.ok) return { ok: false, message: check.reason };
    if (char.gold < EQUIP_ATTACH_GOLD_COST) return { ok: false, message: '金幣不足' };

    const { affixes, attached } = applyEquipAttach(target.affixes, check.candidates, check.drawCount);
    const updatedTarget = { ...target, affixes };
    if (target.id) void session.repo.updateEquipment(target.id, { affixes });
    if (char.id) void session.repo.deleteEquipment(material.id!);
    const inventory = state.inventory
      .filter(i => i.id !== material.id)
      .map(i => (i.id === updatedTarget.id ? updatedTarget : i));
    set({
      character: { ...char, gold: char.gold - EQUIP_ATTACH_GOLD_COST },
      inventory,
      personalStoredEquipment: state.personalStoredEquipment.filter(i => i.id !== material.id),
      storedEquipment: state.storedEquipment.filter(i => i.id !== material.id),
      ...(slot ? { equippedGear: { ...state.equippedGear, [slot]: updatedTarget } } : {}),
    });
    get().saveState();
    const labels = attached.map(a => `${formatAffixName(a)}${isTierlessAffixType(a.type) ? '' : ` T${a.tier}`}`).join('、');
    return { ok: true, message: `${target.name}｜附著 ${labels}，${material.name} 已銷毀`, name: target.name };
  },

  applySigil: (itemId, sigilType, affixIndex) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    let slot: EquipSlot | null = null;
    let item: EquipmentInstance | null = state.inventory.find(i => i.id === itemId) ?? null;
    if (!item) {
      for (const s of SLOT_ORDER) {
        const it = state.equippedGear[s];
        if (it?.id === itemId) { item = it; slot = s; break; }
      }
    }
    if (!item) return { ok: false, message: '沒有裝備' };
    if (!isSigilType(sigilType)) return { ok: false, message: '印記不存在' };
    if (affixIndex !== null && (!Number.isInteger(affixIndex) || affixIndex < 0 || affixIndex >= (item.affixes?.length ?? 0))) {
      return { ok: false, message: '詞綴不存在' };
    }
    const def = getSigilDefinition(sigilType);
    const count = getBagItemAmount(state.bagItems, def.itemId);
    if (count <= 0) return { ok: false, message: `背包裡沒有${def.name}` };
    const ctx: SigilContext = {
      category: getAffixCategoryForSlot(item.slot, item.type),
      charLevel: char.level,
      ownerClass: char.className,
      maxAffixTier: item.maxAffixTier,
      quality: item.quality ?? 0,
      weaponBaseDamage: getWeaponBaseDamage(item),
      // 新手裝名單只有 seed 一個來源（§ 99.1 第 4 條）
      isStarterGear: getTemplateById(item.templateId)?.acquireType === 'starter',
      isCraftedGear: item.isCraftedGear,
      isUniqueCraftedGear: item.isUniqueCraftedGear,
      isMimicGear: item.isMimicGear,
      isCorrupted: item.isCorrupted,
      affixSlots: item.affixSlots,
    };

    let patch: Partial<EquipmentInstance>;
    let message: string;
    let goldCost = 0;
    let success = true;
    let corruptionKind: CorruptionKind | undefined;
    if (sigilType === 'corrupt') {
      // § 46.15 腐化印記：整件裝備抽一類效果
      const check = canUseSigil('corrupt', item.affixes, undefined, ctx);
      if (!check.ok) return { ok: false, message: check.reason ?? '無法使用' };
      const corrupted = applyCorruption(item, ctx, getTemplateById(item.templateId));
      patch = corrupted.patch;
      message = corrupted.message;
      corruptionKind = corrupted.kind;
      // 損毀裝備不可裝備：穿在身上的卸回背包
      if (patch.isDestroyed && slot) patch.equipped = false;
    } else if (sigilType === 'polish') {
      // § 46.8 工藝印記：對象是整件裝備，且是唯一要收金幣的印記
      const check = canUseSigil('polish', item.affixes, undefined, ctx);
      if (!check.ok) return { ok: false, message: check.reason ?? '無法使用' };
      if (char.gold < POLISH_SIGIL_GOLD_COST) return { ok: false, message: '金幣不足' };
      const polished = applyPolishSigil(item.quality ?? 0);
      if (!polished.success) return { ok: false, message: polished.message };
      patch = { quality: polished.quality };
      message = polished.message;
      goldCost = POLISH_SIGIL_GOLD_COST;
    } else {
      const check = canUseSigil(sigilType, item.affixes, affixIndex ?? undefined, ctx);
      if (!check.ok) return { ok: false, message: check.reason ?? '無法使用' };
      let result: SigilResult;
      const affixes = item.affixes ?? [];
      if (sigilType === 'chaos') result = applyChaosSigil(affixes, ctx);
      else if (sigilType === 'add') result = applyAddSigil(affixes, ctx);
      else if (sigilType === 'delete') result = applyDeleteSigil(affixes);
      else if (affixIndex == null) return { ok: false, message: '請先選一條詞綴' };
      else if (sigilType === 'seal') result = applySealSigil(affixes, affixIndex, ctx);
      else if (sigilType === 'sting') result = applyStingSigil(item.affixes!, affixIndex, ctx);
      else if (sigilType === 'recarve') result = applyRecarveSigil(item.affixes!, affixIndex, ctx);
      else if (sigilType === 'temper') result = applyTemperSigil(item.affixes!, affixIndex, ctx);
      else result = applyEnhanceSigil(item.affixes!, affixIndex, ctx);
      // 池抽空之類的「沒有東西可換」不消耗印記
      if (result.affixes === affixes) return { ok: false, message: result.message };
      patch = { affixes: result.affixes, ...(result.affixSlots != null ? { affixSlots: result.affixSlots } : {}) };
      message = result.message;
      success = result.success;
    }

    const updatedItem = resolveEquipment({ ...item, ...patch });
    if (item.id) void session.repo.updateEquipment(item.id, patch);
    const newBag = consumeBagItem(state.bagItems, def.itemId);
    if (char.id) void session.repo.setBagItemAmount(char.id, def.itemId, count - 1);
    const updatedChar = goldCost > 0 ? { ...char, gold: char.gold - goldCost } : char;
    if (slot && updatedItem.isDestroyed) {
      const { [slot]: _unequipped, ...equippedGear } = state.equippedGear;
      set({ character: updatedChar, equippedGear, inventory: [...state.inventory, updatedItem], bagItems: newBag });
    } else if (slot) {
      set({ character: updatedChar, equippedGear: { ...state.equippedGear, [slot]: updatedItem }, bagItems: newBag });
    } else {
      set({ character: updatedChar, inventory: state.inventory.map(i => (i.id === item!.id ? updatedItem : i)), bagItems: newBag });
    }
    get().saveState();
    return {
      ok: true, message: `${item.name}｜${message}`, success,
      affixes: updatedItem.affixes, quality: updatedItem.quality, affixSlots: updatedItem.affixSlots,
      ...(corruptionKind ? { corruptionKind } : {}),
    };
  },

  exchangeSigils: (target, inputs, fee, quantity = 1) => {
    const state = get();
    if (!state.character) return { ok: false, message: '沒有角色' };
    const held = Object.fromEntries(
      SIGIL_DEFINITIONS.map(d => [d.type, getBagItemAmount(state.bagItems, d.itemId)]),
    ) as Record<SigilType, number>;
    const check = checkSigilExchange(target, inputs, fee, held, quantity);
    if (!check.ok) return { ok: false, message: check.reason };

    const gained = getSigilDefinition(check.target);
    const spent = (Object.entries(check.cost) as [SigilType, number][])
      .reduce((bag, [type, n]) => consumeBagItem(bag, getSigilDefinition(type).itemId, n), state.bagItems);
    set({ bagItems: addBagItem(spent, gained.itemId, check.quantity) });
    get().saveState();
    return { ok: true, message: `兌換成功，獲得 ${gained.name} ×${check.quantity}`, name: gained.name };
  },

  restAtInn: (mode) => {
    const state = get();
    const char = state.character;
    if (!char || (mode !== 'full' && mode !== 'hp' && mode !== 'mp')) return false;
    // 旅館只在城鎮生效（`13-town.md` § 13.7）；其餘設施的位置限制只在介面
    if (getRegion(char.currentRegion)?.type !== 'town') return false;

    const price = mode === 'full' ? INN_PRICES.full : mode === 'hp' ? INN_PRICES.hpOnly : INN_PRICES.mpOnly;
    if (char.gold < price) return false;

    const maxHp = getEffectiveMaxHp(char, state.equippedGear, state.activeEffects);
    const maxMp = getEffectiveMaxMp(char, state.equippedGear, state.activeEffects);
    if (mode === 'hp' && char.hp >= maxHp) return false;
    if (mode === 'mp' && char.mp >= maxMp) return false;
    if (mode === 'full' && !needsFullRest(char, maxHp, maxMp, state.activeEffects)) return false;

    set({
      character: {
        ...char,
        hp: mode === 'mp' ? char.hp : maxHp,
        mp: mode === 'hp' ? char.mp : maxMp,
        gold: char.gold - price,
      },
      // § 24.10.4：完全休息同時解除所有角色 debuff
      ...(mode === 'full'
        ? { activeEffects: state.activeEffects.filter(e => !(e.type === 'debuff' && e.target === 'player')) }
        : {}),
    });
    get().saveState();
    return true;
  },

  applyStarChart: (nodeIds) => {
    const char = get().character;
    if (!char) return false;
    const plan = planStarChart(char.starChart ?? [], nodeIds, char.className, char.level);
    if ('error' in plan) return false;
    return commitStarChart(get, set, plan.allocated, plan.refunded);
  },

  learnBasicMagic: (skillId) => {
    const state = get();
    const char = state.character;
    if (!char) return false;

    const def = SKILL_CATALOG.find(s => s.id === skillId);
    if (!def || isClassMagic(def.id)) return false;
    if (state.skills.some(s => s.id === def.id)) return false;

    const level = def.level ?? 1;
    // 學習額度只算基礎魔法，職業魔法走 `23-class-magic.md` 的獨立額度
    const basicCount = state.skills.filter(s => !isClassMagic(s.id)).length;
    if (!canLearnBasicMagic(char.className, char.level, level, basicCount)) return false;

    const skills = [...state.skills, { ...def, lastUsedAt: 0 }];

    if (level <= 3) {
      const price = LEARN_PRICES[level];
      if (!price || char.gold < price) return false;
      set({ character: { ...char, gold: char.gold - price, skills }, skills });
      get().saveState();
      return true;
    }

    const bookItemId = getRequiredBookId(level);
    const sources = getCraftSources(state);
    if (bookItemId == null || getMaterialTotal(sources, bookItemId) < 1) return false;
    set({
      ...drawnMaterialsPatch(drawCraftMaterials([{ itemId: bookItemId, amount: 1 }], sources)),
      skills,
      character: { ...char, skills },
    });
    get().saveState();
    return true;
  },

  craftSpellbook: (bookItemId) => {
    const state = get();
    const recipe = SPELLBOOK_RECIPES.find(r => r.bookItemId === bookItemId);
    if (!recipe) return false;

    // 素材可取自背包與個人／帳號倉庫（`06-equipment-acquire.md` § 6A.3「取用來源」）
    const sources = getCraftSources(state);
    if (getMaterialTotal(sources, SPELLBOOK_FRAGMENT_ID) < recipe.fragments
      || getMaterialTotal(sources, recipe.materialItemId) < recipe.materialAmount) return false;

    const drawn = drawCraftMaterials([
      { itemId: SPELLBOOK_FRAGMENT_ID, amount: recipe.fragments },
      { itemId: recipe.materialItemId, amount: recipe.materialAmount },
    ], sources);
    // 已經有同一本就不佔新格；沒有的話要留得下一格才做得成
    if (!hasBagItem(drawn.bag, recipe.bookItemId)
      && getBagUsedSlots(drawn.bag, state.inventory, state.equippedGear) >= getBagMaxSlots(state.equippedGear)) {
      return false;
    }

    set({ ...drawnMaterialsPatch(drawn), bagItems: addBagItem(drawn.bag, recipe.bookItemId, 1) });
    get().saveState();
    return true;
  },

  consumeTrainingItems: (lines) => {
    const state = get();
    const char = state.character;
    if (!char || getRegion(char.currentRegion)?.type !== 'training') return false;
    if (!Array.isArray(lines) || lines.length === 0) return false;
    let bag = state.bagItems;
    for (const line of lines) {
      if (!isPositiveCount(line?.amount) || !hasBagItem(bag, line.itemId, line.amount)) return false;
      bag = consumeBagItem(bag, line.itemId, line.amount);
    }
    set({ bagItems: bag });
    saveGame(get(), session);
    return true;
  },

  restoreInTrainingGround: () => {
    const state = get();
    const char = state.character;
    // 免費、瞬間、不進統計，但只在試驗場內 —— 否則它就成了免費的旅館
    if (!char || getRegion(char.currentRegion)?.type !== 'training') return false;
    set({
      character: {
        ...char,
        hp: getEffectiveMaxHp(char, state.equippedGear, state.activeEffects),
        mp: getEffectiveMaxMp(char, state.equippedGear, state.activeEffects),
      },
    });
    get().saveState();
    return true;
  },

  setAfterCombatThreshold: (key, value) => {
    if (!AFTER_COMBAT_THRESHOLD_KEYS.has(key) || typeof value !== 'number' || !Number.isFinite(value)) return;
    const clamped = Math.min(100, Math.max(0, Math.round(value)));
    set({ [key]: clamped } as Partial<GameState>);
    get().saveState();
  },

  claimStarterGear: async () => {
    const state = get();
    const char = state.character;
    if (!char) return [];
    const allOwned = [
      ...state.inventory,
      ...(Object.values(state.equippedGear).filter(Boolean) as EquipmentInstance[]),
      ...state.storedEquipment,
      ...state.personalStoredEquipment,
    ];
    const result = await claimStarterGearFn(char.id!, char.className, char.level, allOwned, session.repo);
    if (result.claimed.length === 0) return [];
    set({ inventory: [...get().inventory, ...result.claimed] });
    get().saveState();
    return result.claimed.map(e => e.name);
  },

  enhanceStarterGear: async (itemId) => {
    const state = get();
    const char = state.character;
    if (!char) return { ok: false, message: '沒有角色' };
    const cost = getStarterEnhanceCost();
    if (char.gold < cost) return { ok: false, message: '金幣不足！' };
    const inEquipped = Object.entries(state.equippedGear).find(([, v]) => v?.id === itemId);
    const item = inEquipped?.[1] ?? state.inventory.find(i => i.id === itemId);
    if (!item) return { ok: false, message: '沒有裝備' };
    const enhanceState = getStarterEnhanceState(item);
    if (enhanceState !== 'enhanceable') {
      return { ok: false, message: enhanceState === 'unsupported' ? '此部位不適用強化系統。' : '此裝備已達強化上限。' };
    }
    const enhanced = enhanceStarterGearFn(item);
    await persistStarterEnhance(enhanced, session.repo);
    const newChar = { ...char, gold: char.gold - cost };
    if (inEquipped) {
      set({ character: newChar, equippedGear: { ...state.equippedGear, [inEquipped[0]]: enhanced } });
    } else {
      set({ character: newChar, inventory: state.inventory.map(i => (i.id === itemId ? enhanced : i)) });
    }
    get().saveState();
    return { ok: true, message: `${enhanced.name} 強化成功！(+${enhanced.enhancement})`, enhancement: enhanced.enhancement };
  },

  enhanceWithScroll: (scrollItemId, itemId, slot) => {
    const scroll = getEnhanceScroll(scrollItemId);
    if (!scroll) return null;
    const state = get();
    const item = slot ? state.equippedGear[slot] : state.inventory.find(i => i.id === itemId);
    if (!item || item.id !== itemId) return null;
    return applyEnhanceScroll(scroll, { item, slot: slot ?? undefined }, random, session);
  },

  /*
   * 標記有變動，不立刻寫盤（§ 97.4 dirty map）。
   * 真正落地由 `gameLoop` 每 5 秒一次，或呼叫 `flushSaveNow()` 強制寫。
   */
  saveState: () => {
    session.loop.saveDirty = true;
  },

  /** 強制落地（§ 97.4 的強制 flush 時機：登出、關服、交易、不可逆的結算） */
  flushSaveNow: () => saveGame(get(), session),

}));
}

export const useGameStore = createGameStore(defaultSession);
defaultSession.game = useGameStore;

/**
 * 單隻怪物死亡處理：任何傷害來源（普攻、技能、AOE、DOT）導致怪物 HP <= 0 時，
 * 對該隻怪物呼叫此函式。每隻怪物死亡各呼叫一次。
 * 負責：擊敗日誌、清除 debuff、經驗值、掉落 roll、任務進度更新。
 * 回傳更新後的 character 與 logs。
 */
/**
 * 隊伍結算選項（`97-selfhosted-server.md` § 97.7.1）。省略＝一人隊伍：全額經驗、自己收掉落。
 */
export interface MonsterDeathOptions {
  /** 經驗平分的人數 */
  expDivisor?: number;
  /** 這位成員是不是掉落接收者 */
  withDrops?: boolean;
  /** 實例的累積擊殺數（已含這一隻）；省略時以角色自己的 `areaKills` +1 */
  instanceKills?: number;
  /** 擊殺發生的區域；接收者可能在別張地圖（掉落模式「全隊」） */
  killArea?: { regionId: string; floor: number | null; areaId: string };
  /** 懸賞契約是否生效：一人隊伍才生效（`53-bounty-contract.md` § 53.5.1）。省略視為生效 */
  bountyActive?: boolean;
}

/** 製作結算（`06-equipment-acquire.md` § 6A.3、§ 6A.3.1）：扣材料、前置裝備與製作費，產物放進背包 */
function commitCraft(
  session: Session,
  get: () => GameState,
  set: (s: Partial<GameState>) => void,
  craft: {
    recipe: EquipmentTemplate;
    kind: CraftRecipeKind;
    materials: CraftMaterial[];
    prerequisites: CraftPrerequisiteCandidate[];
    goldCost: number;
    record: Partial<EquipmentInstance>;
  },
): CraftResult | Promise<CraftResult> {
  const { recipe, kind, materials, prerequisites, goldCost } = craft;
  const state = get();
  const char = state.character!;
  const drawn = drawCraftMaterials(materials, getCraftSources(state));
  if (char.id) {
    for (const mat of materials) void session.repo.setBagItemAmount(char.id, mat.itemId, getBagItemAmount(drawn.bag, mat.itemId));
  }
  const usedIds = new Set(prerequisites.map(p => p.item.id));
  for (const id of usedIds) if (id) void session.repo.deleteEquipment(id);
  const inv = state.inventory.filter(i => !usedIds.has(i.id));
  const personalEquip = state.personalStoredEquipment.filter(i => !usedIds.has(i.id));
  const sharedEquip = state.storedEquipment.filter(i => !usedIds.has(i.id));
  const record: Partial<EquipmentInstance> = {
    templateId: recipe.id!, slot: recipe.slot, quality: 0, enhancement: 0, ownerId: char.id!, equipped: false, ...craft.record,
  };
  const finish = (id: number | undefined): CraftResult => {
    const newEquip = resolveEquipment({
      ...record, id, name: recipe.name, type: recipe.type, isTwoHanded: recipe.isTwoHanded,
    } as EquipmentInstance);
    const s2 = get();
    set({
      character: { ...s2.character!, gold: s2.character!.gold - goldCost },
      bagItems: drawn.bag,
      inventory: [...inv, newEquip],
      personalStoredMaterials: drawn.personal,
      personalStoredEquipment: personalEquip,
      storedMaterials: drawn.shared,
      storedEquipment: sharedEquip,
      // § 36.13.5：製作成功即移除同配方的任務。沒追蹤過時是 no-op
      craftQuests: removeCraftQuestByTemplate(s2.craftQuests, recipe.id!, kind),
      statistics: { ...s2.statistics, equipmentCrafted: s2.statistics.equipmentCrafted + 1 },
    });
    get().saveState();
    return { ok: true, message: `製作成功！獲得 ${newEquip.name}`, name: newEquip.name };
  };
  return char.id ? session.repo.addEquipment(record).then(finish) : finish(undefined);
}

/** 拆解結算（`06-equipment-acquire.md` § 6A.3「拆解」）：刪實例、退材料、存結晶，一次寫回 */
function commitDismantle(
  session: Session,
  get: () => GameState,
  set: (s: Partial<GameState>) => void,
  picks: readonly VillageDismantlePick[],
): void {
  const state = get();
  const removed = new Set(picks.map(p => p.item.id));
  let bagItems = state.bagItems;
  let abilityCrystals = state.abilityCrystals;
  for (const { item, yields, crystal } of picks) {
    bagItems = yields.reduce((bag, m) => addBagItem(bag, m.itemId, m.amount), bagItems);
    if (crystal) abilityCrystals = addCrystal(abilityCrystals, crystal);
    if (state.character?.id) void session.repo.deleteEquipment(item.id!);
  }
  set({ bagItems, abilityCrystals, inventory: state.inventory.filter(i => !removed.has(i.id)) });
  get().saveState();
}

/** 日誌用：「名稱 ×數量」以頓號串接 */
function formatItemLines(lines: readonly { itemId: number; amount: number }[]): string {
  return lines.map(l => `${getItemById(l.itemId)?.name ?? '道具'} ×${l.amount}`).join('、');
}

/** 拆解獲得：材料依種類加總，結晶列名稱 */
function formatDismantleGain(picks: readonly VillageDismantlePick[]): string {
  const totals = new Map<number, number>();
  for (const { yields } of picks) {
    for (const m of yields) totals.set(m.itemId, (totals.get(m.itemId) ?? 0) + m.amount);
  }
  return [
    ...[...totals].map(([itemId, amount]) => `${getItemById(itemId)?.name ?? '未知素材'}×${amount}`),
    ...picks.flatMap(p => (p.crystal ? [`技能結晶「${getAbilityDefinition(p.crystal.type)!.name}」`] : [])),
  ].join('、');
}

export function processMonsterDeath(
  get: () => GameState,
  set: (s: Partial<GameState>) => void,
  monsters: MonsterInstance[],
  deadIdx: number,
  char: Character,
  logs: CombatLog[],
  allGear: EquipmentInstance[],
  session: Session = defaultSession,
  options: MonsterDeathOptions = {},
): { char: Character; logs: CombatLog[] } {
  const dead = monsters[deadIdx];
  monsters[deadIdx] = { ...dead, _processed: true };
  const withDrops = options.withDrops ?? true;
  const expDivisor = Math.max(1, options.expDivisor ?? 1);

  /*
   * 試驗場木樁零產出（`50-training-ground.md` § 50.1、§ 50.4.1）。
   *
   * 擋在這裡而不是只擋呼叫端：擊殺結算有兩個入口（直接傷害與 DoT），
   * 未來還可能長出第三個。任何一條漏掉，木樁就會開始給經驗、掉裝備、
   * 累加 `37-statistics.md` 的殺敵數 —— 而那些數字會上傳排行榜。
   */
  if (dead.isTrainingDummy) return { char, logs };

  logs.push({ text: `${monsterLogName(dead)} 被擊敗！`, type: 'system' });

  // 實例累積擊殺數是 Pressure 的輸入（`26-spawn-pressure.md` § 26.3、§ 97.7.1 隊伍全體共計）。
  // 木樁在上面就 return 了，不會計入。
  const areaKills = options.instanceKills ?? (char.areaKills ?? 0) + 1;
  if (options.instanceKills === undefined && session.instance) session.instance.kills = areaKills;
  char = { ...char, areaKills };

  // 基礎 ×3（`28-monster-stats.md` § 28.1）× 回鍋加倍（`04-character.md` § 4.11）× 全域經驗倍率；隊伍在參與者之間平分
  // 強化詞綴獎勵（`25-monster-system.md` § 25.12.4）：掉落倍率作用於掉寶倍率；金幣與經驗倍率作用於金幣與經驗
  const affixDropMult = monsterDropMultiplier(dead);
  const affixGoldExpMult = monsterGoldExpMultiplier(dead);
  const expGained = settleKillExp(dead.exp * affixGoldExpMult / expDivisor, getRestedExpMultiplier(char));
  const prevLevel = char.level;
  char = addExp(char, expGained);
  logs.push({ text: `獲得 ${expGained} 經驗值`, type: 'system' });
  if (char.level > prevLevel) {
    logs.push({ text: `升級！等級 ${prevLevel} → ${char.level}`, type: 'system' });
    // 開放時起點自動點上（`56-star-chart.md` § 56.1）
    char.starChart = normalizeStarAllocation(char.starChart ?? [], char.className, char.level);
    const { equippedGear, activeEffects } = get();
    char.hp = getEffectiveMaxHp(char, equippedGear, activeEffects);
    char.mp = getEffectiveMaxMp(char, equippedGear, activeEffects);
    // 每 5 級一封天賦格信（`52-mailbox.md` § 52.2）
    const levelForGrant = char.level;
    const charIdForGrant = char.id;
    if (charIdForGrant) {
      void syncTalentSlotGrants(charIdForGrant, levelForGrant)
        .then(sent => { if (sent > 0) return session.mailbox.getState().refresh(); })
        // 發信失敗不該打斷結算：下次載入角色會用累計數補回來
        .catch(() => {});
    }
  }

  // 掉落處理（排隊避免 race condition）
  const dropBonuses = getCombatBonuses(allGear, [], char);
  // Pressure 掉落倍率是掉寶倍率的一個因子（`26-spawn-pressure.md` § 26.3）
  const pressureDropMult = getPressureDropMultiplier(
    calculatePressure(char.areaKills ?? 0, undefined, get().pressureMembers).pressure,
  );
  const luckyDropMult = getLuckyDropMultiplier(char);
  const defeatedMonsterName = dead.name;
  const rank = monsterRank(dead);
  const killArea = options.killArea ?? { regionId: char.currentRegion, floor: char.currentFloor, areaId: char.currentArea };
  session.loop.dropQueue = session.loop.dropQueue.then(async () => {
    const dropRegion = getRegion(killArea.regionId);
    const dropAreaId = resolveDropAreaId(killArea.regionId, killArea.floor, killArea.areaId);
    // 懸賞契約（`53-bounty-contract.md` § 53.5）：對象判定在擲掉落前，加購者掉兩次取比較好
    const bountyActive = options.bountyActive ?? true;
    const bounty = bountyActive ? findBountyFor(get().bountyContracts, dropAreaId, defeatedMonsterName, rank) : undefined;
    const takeBetter = bounty?.takeBetter
      ? {
        pickEquipment: (first: EquipmentInstance, second: EquipmentInstance) => {
          const st = get();
          return st.character
            ? pickBetterBountyEquipment(first, second, {
              settings: st.bountyCompare,
              subject: { className: st.character.className, selfAttributes: getTotalAttributes(st.character) },
            })
            : first;
        },
      }
      : undefined;
    // Boss 掉落的區域等級也走 area id 解析：副本要取**該樓層**的等級，
    // 不是整座副本的（`27-drop-table.md` § 27.3 的掉落表本來就是逐層列的）
    const areaLevel = resolveArea(dropAreaId)?.levelMax ?? dropRegion?.levelMax ?? dead.level;
    const noDrops: Awaited<ReturnType<typeof rollDrops>> = { gold: 0, items: [] };
    const rolled = !withDrops
      ? noDrops
      : rank !== 'normal'
        ? await rollBossDrops(defeatedMonsterName, char.id!, areaLevel, { drop_rate: dropBonuses.drop_rate, gold_rate: dropBonuses.gold_rate, pressure_mult: pressureDropMult, affix_drop_mult: affixDropMult, affix_gold_mult: affixGoldExpMult, lucky_mult: luckyDropMult }, session.repo, takeBetter, char.className)
        : await rollDrops(dropAreaId, char.id!, { drop_rate: dropBonuses.drop_rate, gold_rate: dropBonuses.gold_rate, pressure_mult: pressureDropMult, affix_drop_mult: affixDropMult, affix_gold_mult: affixGoldExpMult, lucky_mult: luckyDropMult }, false, dead.level, session.repo, takeBetter, char.className);
    // 季節活動貨幣（`58-seasonal-event.md` § 58.3）：每位參與者各自判定，不看掉落接收者、不吃任何掉寶倍率
    const eventHit = findEventTarget(Date.now(), dropAreaId, defeatedMonsterName);
    const eventItem = eventHit && random() < eventHit.event.dropRate ? getItemById(eventHit.target.currencyItemId) : undefined;
    const drops: DropResult = eventItem
      ? { ...rolled, items: [...rolled.items, { name: eventItem.name, type: 'material', itemTemplateId: eventItem.id, amount: 1 }] }
      : rolled;
    // 天賦格走獨立實例表，不進 characterBag（`51-auto-talent.md` § 51.11）。
    // 不佔背包格，所以不需要容量檢查，撿不到的情況不存在。
    // 條件與動作不掉落 —— 一律內建（§ 51.4.1）
    // 天賦格只吃全域掉落倍率，不吃 `drop_rate` 與 Pressure（`27-drop-table.md` § 27.9）
    const talentSlotTier = withDrops ? rollTalentSlotDrop(areaLevel, rank, rates.drop) : null;
    const talentLogs: string[] = [];
    if (char.id && talentSlotTier !== null) {
      await session.repo.addTalentSlot({ characterId: char.id, tier: talentSlotTier, configs: {} });
      talentLogs.push(`獲得天賦格（T${talentSlotTier}）`);
      // 掉落只寫 DB，天賦面板與背包分頁讀的是 store，不重載就要等下次載入角色才看得到
      await session.talent.getState().load(char.id);
    }

    // 裝備收得下才寫 DB（§ 35.3.1）：被丟棄的若留在 DB，重新載入角色時會全部回到背包
    const beforePersist = get();
    const plannedFits = planDropIntake(drops.items, beforePersist.bagItems, beforePersist.inventory, beforePersist.equippedGear);
    const keptEquipment = drops.items.filter((item, i) => item.equipmentInstance && plannedFits[i]);
    const persistedInstances = await persistDroppedEquipment(keptEquipment, session.repo);
    const persisted = new Map(keptEquipment.map((item, i) => [item, persistedInstances[i]]));

    const state2 = get();
    if (!state2.character) {
      await Promise.all(persistedInstances.map(inst => session.repo.deleteEquipment(inst.id!)));
      return;
    }
    let char2 = { ...state2.character };
    const logs2 = [...state2.combatLogs];
    let newBag = state2.bagItems.map(b => ({ ...b }));
    const newEquipInv = [...state2.inventory];
    // 寫 DB 期間狀態可能被改動，以最新狀態重判；沒寫入的裝備不參與判定
    const candidates = drops.items.filter(item => !item.equipmentInstance || persisted.has(item));
    const candidateFits = planDropIntake(candidates, state2.bagItems, state2.inventory, state2.equippedGear);
    const fits = new Map(candidates.map((item, i) => [item, candidateFits[i]]));
    const orphanedEquipmentIds: number[] = [];

    for (const text of talentLogs) logs2.push({ text, type: 'loot' });

    char2.gold += drops.gold;
    // 狩獵金幣（`04-character.md` § 4.12）
    if (isHunting(dropRegion?.type, state2.searchMode)) char2 = addHuntGold(char2, drops.gold);
    if (drops.gold > 0) {
      logs2.push({ text: `獲得 ${drops.gold.toLocaleString()} 金幣`, type: 'loot' });
    }
    for (const item of drops.items) {
      if (item.equipmentInstance) {
        const instance = persisted.get(item);
        if (instance && fits.get(item)) {
          newEquipInv.push(instance);
          logs2.push({ text: `獲得 ${item.name}${item.amount > 1 ? ` ×${item.amount}` : ''}`, type: 'loot' });
        } else {
          if (instance) orphanedEquipmentIds.push(instance.id!);
          logs2.push({ text: `背包已滿，${item.name} 被丟棄`, type: 'system' });
        }
      } else if (item.type === 'potion' || item.type === 'material' || item.type === 'scroll' || item.type === 'spellbook') {
        if (item.itemTemplateId == null) {
          logs2.push({ text: `無法處理掉落物 ${item.name}（缺少道具 id）`, type: 'system' });
        } else if (!fits.get(item)) {
          logs2.push({ text: `背包已滿，${item.name} 被丟棄`, type: 'system' });
        } else {
          newBag = addBagItem(newBag, item.itemTemplateId, item.amount);
          logs2.push({ text: `獲得 ${item.name}${item.amount > 1 ? ` ×${item.amount}` : ''}`, type: 'loot' });
        }
      } else {
        logs2.push({ text: `無法處理掉落物 ${item.name}（未知類型：${item.type}）`, type: 'system' });
      }
    }

    // 競技場的擊殺不計任務與懸賞進度（`55-arena.md` § 55.3）
    // 以擊殺當下的位置判定：同一 tick 死亡已被傳回城鎮時仍算競技場
    const inArena = dropRegion?.type === 'arena';

    // 冒險者工會任務進度
    let advQuests = inArena ? state2.adventurerQuests : updateAdvQuestProgress(state2.adventurerQuests, dropAreaId, defeatedMonsterName, 1);
    if (!inArena && rollAdvCollectDrop(state2.adventurerQuests, defeatedMonsterName)) {
      advQuests = updateAdvCollectProgress(advQuests, defeatedMonsterName, 1);
    }

    // 懸賞契約擊殺數（§ 53.5.4）；達標即移除
    const bountyResult = bountyActive && !inArena
      ? recordBountyKill(state2.bountyContracts, dropAreaId, defeatedMonsterName, rank)
      : { signed: state2.bountyContracts, completed: [] };
    for (const done of bountyResult.completed) {
      logs2.push({ text: `懸賞契約完成：${getBountyAreaName(done.areaId)} ${done.monsterName} ${done.kills}/${done.targetKills}`, type: 'system' });
    }

    // 統計計數
    const stats = { ...state2.statistics };
    stats.monstersKilled += 1;
    if (rank === 'boss') stats.bossesKilled += 1;
    if (rank === 'unique') stats.uniqueMonstersKilled += 1;
    if (drops.gold > 0) stats.totalGoldEarned += drops.gold;
    // T7 掉落計數（`37-statistics.md` § 37.3）：以「掉出來」為準，
    // 背包滿而被丟棄的那件仍然計入 —— 記錄的是運氣，不是持有數。
    for (const item of drops.items) {
      if (item.equipmentTier !== BOSS_DROP_ONLY_TIER || !item.equipmentInstance) continue;
      const inst = item.equipmentInstance;
      if (isWeaponEquipment(inst.slot, inst.type)) stats.tier7WeaponsLooted += 1;
      else stats.tier7ArmorsLooted += 1;
    }

    newBag = newBag.filter(b => b.amount > 0);

    set({
      character: char2,
      combatLogs: logs2.slice(-MAX_LOGS),
      inventory: newEquipInv,
      bagItems: newBag,
      adventurerQuests: advQuests,
      bountyContracts: bountyResult.signed,
      statistics: stats,
    });
    await Promise.all(orphanedEquipmentIds.map(id => session.repo.deleteEquipment(id)));
  });

  return { char, logs };
}

export function waitForPendingDrops(session: Session = defaultSession): Promise<void> {
  return session.loop.dropQueue;
}

/**
 * 自動天賦與信箱的初始化（`51-auto-talent.md`、`52-mailbox.md`）。
 * 載入角色與**創角**都要跑 —— 創角不跑的話新角色身上一個天賦格都沒有。
 *
 * 順序有意義：
 * 1. 換版清理先做，只刪已領取的（§ 52.7.1）
 * 2. 補發天賦格信（走發放計數）
 * 3. 這一版的補償
 * 3-1. 帳號獎勵（每帳號一次）
 * 3-2. 管理介面寄給帳號的待寄信
 * 4. 起始配置只在完全沒有資料時發
 */
export function talentInitReady(session: Session = defaultSession): Promise<void> {
  return session.loop.talentInit;
}

function startTalentAndMailboxInit(characterId: number, level: number, session: Session): void {
  session.loop.talentInit = initTalentAndMailbox(characterId, level, session);
}

async function initTalentAndMailbox(characterId: number, level: number, session: Session): Promise<void> {
  try {
    await purgeClaimedMailOnVersionChange(characterId, BUILD_INFO.version);
    await syncTalentSlotGrants(characterId, level);
    await syncCompensations(characterId, BUILD_INFO.version);
    await syncAccountRewards(characterId);
    await deliverPendingAccountMail(characterId);
    await session.talent.getState().grantStartingIfEmpty(characterId);
  } catch {
    // 發放失敗不可中斷載入，否則面板會停在空的
  }

  try {
    await session.talent.getState().load(characterId);
    await session.mailbox.getState().load(characterId);
  } catch {
    // 背景初始化，失敗只是天賦格晚一點出現。測試關掉 DB 時最常見（DatabaseClosedError）
  }
}

/**
 * 常駐天賦的喝藥（`51-auto-talent.md` § 51.4.10）。
 * `potion` 與 `refill_to_percent` 共用 —— 冷卻、存量、詞綴加成三件事必須一致。
 */
function drinkPotion(
  set: (partial: Partial<GameState>) => void,
  state: GameState,
  char: Character,
  allGear: EquipmentInstance[],
  now: number,
  potionType: PotionType,
): void {
  const config = POTION_CONFIG[potionType];
  if (now - state.lastPotionUsedAt < state.lastPotionCooldown) return;
  if (getPotionCount(state.bagItems, potionType) <= 0) return;

  const bonuses = getCombatBonuses(allGear, [], char);
  const baseHeal = Math.floor(random() * (config.healMax - config.healMin + 1)) + config.healMin;
  const heal = Math.floor(baseHeal * (1 + bonuses.potion_effect / 100));
  const effMaxHp = getEffectiveMaxHp(char, state.equippedGear, state.activeEffects);
  set({
    character: { ...char, hp: Math.min(effMaxHp, char.hp + heal) },
    bagItems: consumePotionFromBag(state.bagItems, potionType),
    lastPotionUsedAt: now,
    lastPotionCooldown: config.cooldown,
    combatLogs: addLog(state.combatLogs, { text: `使用${config.name}回復 ${heal} HP`, type: 'system' as const }),
  });
}

/**
 * 使用指定消耗品（§ 51.4.10）。依道具 id 分派到既有的使用路徑，
 * 不另寫一套消耗與效果邏輯。
 */
function consumeItemById(get: () => GameState, itemId: number): void {
  const potion = (Object.entries(POTION_CONFIG) as [PotionType, { itemId: number }][])
    .find(([, c]) => c.itemId === itemId);
  if (potion) { get().usePotionByType(potion[0]); return; }

  const speed = (Object.entries(SPEED_POTION_CONFIG) as [SpeedPotionType, { itemId: number }][])
    .find(([, c]) => c.itemId === itemId);
  if (speed) { get().useSpeedPotion(speed[0]); return; }

  const buffPotion = getBuffPotionType(itemId);
  if (buffPotion) { get().useBuffPotion(buffPotion); return; }

  if (itemId === LUCKY_POTION_ITEM_ID) { get().useLuckyPotion(); return; }

  if (getTownScrollByItemId(itemId)) { get().useTownScroll(itemId); return; }

  get().useCureItem(itemId);
}

/** 存檔唯一入口，不可直接呼叫 `writeSave()`。串成佇列使寫入順序等於呼叫順序 */
function saveGame(state: GameState, session: Session): Promise<void> {
  const mapPos = session.mapControl.getState().playerPosition;
  const mine = session.loop.saveQueue.then(() => writeSave(state, mapPos, session));
  session.loop.saveQueue = mine.catch(() => {});
  return mine;
}

/**
 * 這份內容跟上次寫進去的一樣就不重寫（§ 97.4「只寫有變的表」）。
 *
 * 背包與倉庫都是 DELETE 全部再逐筆 INSERT，沒變也重寫等於每次存檔白付兩次交易。
 */
function changedSince(session: Session, key: string, value: unknown): boolean {
  const sig = JSON.stringify(value);
  if (session.loop.savedSig[key] === sig) return false;
  session.loop.savedSig[key] = sig;
  return true;
}

async function writeSave(state: GameState, mapPos: { x: number; y: number }, session: Session) {
  const char = state.character;
  if (!char || !char.id) return;
  // 先清：寫入期間又發生的變動要能重新標記，不可在寫完後才清掉
  session.loop.saveDirty = false;

  await session.repo.updateCharacter(char.id, {
    level: char.level,
    exp: char.exp,
    expToNext: char.expToNext,
    hp: char.hp,
    mp: char.mp,
    gold: char.gold,
    skills: state.skills,
    bonusAttributes: char.bonusAttributes,
    starChart: char.starChart ?? [],
    currentArea: char.currentArea,
    currentZone: char.currentZone,
    currentRegion: char.currentRegion,
    currentFloor: char.currentFloor,
    areaEnteredAt: char.areaEnteredAt,
    areaKills: char.areaKills ?? 0,
    // 這兩個漏掉的話離線時長永遠算不出來（`18-data-schema.md` § 18.11）
    restedExpMs: char.restedExpMs ?? 0,
    luckyPotionMs: char.luckyPotionMs ?? 0,
    lastSeenAt: char.lastSeenAt ?? Date.now(),
    huntGold: char.huntGold ?? 0,
    huntMs: char.huntMs ?? 0,
    mapPositionX: Math.round(mapPos.x),
    mapPositionY: Math.round(mapPos.y),
  });

  // Save bag items (all items including potions)
  const bagEntries: CharacterBagEntry[] = [];
  for (const item of state.bagItems) {
    if (item.amount > 0) {
      bagEntries.push({ characterId: char.id, name: item.name, type: item.type, itemTemplateId: item.itemId, amount: item.amount });
    }
  }
  if (changedSince(session, 'bag', bagEntries)) await session.repo.replaceBag(char.id, bagEntries);

  // Save shared warehouse (account-level storage)
  const userId = state.userId;
  if (userId) {
    const warehouseEntries: WarehouseEntry[] = [];
    for (const item of state.storedMaterials) {
      if (item.amount > 0) {
        warehouseEntries.push({ userId, name: item.name, type: item.type, itemTemplateId: item.itemId, amount: item.amount, storageType: 'shared' });
      }
    }
    if (changedSince(session, 'shared', warehouseEntries)) await session.repo.replaceSharedWarehouse(userId, warehouseEntries);
    // 金幣走獨立表：以 userId 為主鍵 put，不需要先刪再寫（§ 18.7）。
    // 餘額為 0 也要寫。
    if (changedSince(session, 'gold', state.warehouseGold)) await session.repo.putWarehouseGold(userId, state.warehouseGold);
  }

  // Save personal warehouse (character-level storage)
  if (userId) {
    const personalEntries: WarehouseEntry[] = [];
    for (const item of state.personalStoredMaterials) {
      if (item.amount > 0) {
        personalEntries.push({ userId, name: item.name, type: item.type, itemTemplateId: item.itemId, amount: item.amount, storageType: 'personal', characterId: char.id });
      }
    }
    if (changedSince(session, 'personal', personalEntries)) await session.repo.replacePersonalWarehouse(char.id, personalEntries);
  }

  // Save script rules + quick slots to localStorage
  saveLocalPreferences(char.id, state, session);
}

function saveLocalPreferences(characterId: number, state: GameState, session: Session) {
  const data = {
    scriptRules: state.scriptRules,
    scriptTemplates: state.scriptTemplates,
    activeTemplateId: state.activeTemplateId,
    lastHuntLocation: state.lastHuntLocation,
    huntReturnPending: state.huntReturnPending,
    quickSlots: state.quickSlots,
    afterCombatHpThreshold: state.afterCombatHpThreshold,
    afterCombatMpThreshold: state.afterCombatMpThreshold,
    afterCombatHpResumeThreshold: state.afterCombatHpResumeThreshold,
    afterCombatMpResumeThreshold: state.afterCombatMpResumeThreshold,
    adventurerQuests: state.adventurerQuests,
    guildProgress: state.guildProgress,
    craftQuests: state.craftQuests,
    bountyBoards: state.bountyBoards,
    bountyContracts: state.bountyContracts,
    bountyCompare: state.bountyCompare,
    arenaRun: state.arenaRun,
    arenaSlots: state.arenaSlots,
    abilityCrystals: state.abilityCrystals,
    statistics: state.statistics,
  };
  void session.repo.putCharacterPrefs(characterId, data);
}

function saveTalentBagLayout(characterId: number, order: BagSlotMap, session: Session) {
  void session.repo.putTalentBagLayout(characterId, order);
}

async function loadTalentBagLayout(characterId: number, session: Session): Promise<BagSlotMap> {
  const data = await session.repo.getTalentBagLayout(characterId);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const next: BagSlotMap = {};
  for (const [key, at] of Object.entries(data as Record<string, unknown>)) {
    if (typeof at === 'number' && Number.isInteger(at) && at >= 0) next[key] = at;
  }
  return next;
}

function saveBagLayout(characterId: number, slotMap: BagSlotMap, session: Session) {
  void session.repo.putBagLayout(characterId, slotMap);
}

async function loadBagLayout(characterId: number, session: Session): Promise<BagSlotMap> {
  const data = await session.repo.getBagLayout(characterId);
  if (!data) return {};
  try {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const next: BagSlotMap = {};
    for (const [id, idx] of Object.entries(data)) {
      if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0) next[id] = idx;
    }
    return next;
  } catch {
    return {};
  }
}

/**
 * 存進持久層的偏好。欄位全是選用的：舊存檔缺什麼由讀取端補預設，
 * 不可假設它與 `LoadedPreferences` 同形。
 */
type StoredPreferences = Partial<LoadedPreferences> & { emergencyRetreat?: EmergencyRetreat };

interface LoadedPreferences {
  scriptRules: ScriptRule[];
  scriptTemplates: ScriptTemplate[];
  activeTemplateId: string;
  lastHuntLocation: HuntLocation | null;
  huntReturnPending: boolean;
  quickSlots: QuickSlots;
  afterCombatHpThreshold: number;
  afterCombatMpThreshold: number;
  afterCombatHpResumeThreshold: number;
  afterCombatMpResumeThreshold: number;
  adventurerQuests: AdventurerQuest[];
  guildProgress: GuildProgress;
  craftQuests: CraftQuest[];
  bountyBoards: BountyBoards;
  bountyContracts: SignedBounty[];
  bountyCompare: BountyCompareSettings;
  arenaRun: ArenaCharacterRun | null;
  arenaSlots: ArenaSlotUsage;
  abilityCrystals: AbilityCrystal[];
  statistics: CharacterStatistics;
}

/** 舊存檔可能存有已移除的 flee_teleport，統一導回回城（§ 3.13） */
function migrateEmergencyRetreat(saved: EmergencyRetreat | undefined): EmergencyRetreat {
  if (!saved) return DEFAULT_EMERGENCY_RETREAT;
  if (saved.action !== 'flee_town') {
    return { ...saved, action: 'flee_town', scrollTownId: undefined };
  }
  return saved;
}

/**
 * 還沒有 template 概念的存檔：只撈得回緊急撤退，包成名為「預設」的第一頁。
 *
 * 舊存檔的三個規則陣列隨自動天賦改版廢除，這裡直接丟棄不再轉換
 * （規則本體現在在天賦格，見 `51-auto-talent.md`）。
 */
function wrapLegacyScriptsAsTemplate(data: { emergencyRetreat?: EmergencyRetreat }): ScriptTemplate[] {
  return [{
    ...createDefaultTemplate(),
    emergencyRetreat: migrateEmergencyRetreat(data.emergencyRetreat),
  }];
}

async function loadLocalPreferences(characterId: number, session: Session): Promise<LoadedPreferences | null> {
  const data = (await session.repo.getCharacterPrefs(characterId)) as StoredPreferences | null;
  if (!data) return null;
  try {
    /**
     * 腳本一律走 normalize：認不得的舊格式**整份重置成預設**，不做欄位轉換。
     * 腳本以外的欄位（快捷列、統計、公會、冒險者／工藝任務）照常讀回來 ——
     * 那些是進度資料，不該被腳本格式的世代交替波及。
     */
    const templates = normalizeScriptTemplates(
      data.scriptTemplates ?? wrapLegacyScriptsAsTemplate(data)
    );
    // 存下來的 id 認不得就退回第一份：先取出來才窄化得掉 undefined
    const savedTemplateId = data.activeTemplateId;
    return {
      ...data,
      // 舊存檔可能整個沒有這欄（規則本體已移到天賦格），補空陣列才符合回傳型別
      scriptRules: data.scriptRules ?? [],
      scriptTemplates: templates,
      activeTemplateId: savedTemplateId && templates.some((t: ScriptTemplate) => t.id === savedTemplateId)
        ? savedTemplateId
        : templates[0].id,
      lastHuntLocation: data.lastHuntLocation ?? null,
      huntReturnPending: data.huntReturnPending ?? false,
      quickSlots: normalizeQuickSlots(data.quickSlots),
      arenaRun: normalizeArenaRun(data.arenaRun),
      arenaSlots: normalizeArenaSlots(data.arenaSlots),
      afterCombatHpThreshold: data.afterCombatHpThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatHpThreshold,
      afterCombatMpThreshold: data.afterCombatMpThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatMpThreshold,
      afterCombatHpResumeThreshold: data.afterCombatHpResumeThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatHpResumeThreshold,
      afterCombatMpResumeThreshold: data.afterCombatMpResumeThreshold ?? DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatMpResumeThreshold,
      adventurerQuests: data.adventurerQuests ?? [],
      guildProgress: data.guildProgress ?? { rank: 'F', points: 0 },
      craftQuests: data.craftQuests ?? [],
      bountyBoards: data.bountyBoards ?? {},
      bountyContracts: data.bountyContracts ?? [],
      bountyCompare: normalizeBountyCompareSettings(data.bountyCompare),
      abilityCrystals: normalizeAbilityCrystals(data.abilityCrystals),
      statistics: normalizeStatistics(data.statistics),
    };
  } catch {
    return null;
  }
}
