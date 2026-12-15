import type { EquipmentTemplate, EquipmentInstance } from '../models/equipment';
import type { GameRepository } from '../db/repository';
import { EQUIPMENT_SEEDS } from '../db/seed/equipmentSeeds';
import { isAccessorySlot, rollDefenseBonus, rollArmorStability, ARMOR_STABILITY_MIN, CORRUPTED_GEAR_SUFFIX, CRAFTED_GEAR_SUFFIX, MIMIC_GEAR_SUFFIX, UNIQUE_CRAFTED_GEAR_SUFFIX } from '../models/equipment';
import { getAccessoryStatMultiplier } from './enhancement';
import { rollUniqueAffix, type UniqueAffix } from '../models/uniqueAffix';
import { rollAbility, type Ability, type AbilityRollContext } from '../models/ability';

/** 飾品強化倍率作用的欄位（§ 6.10.1）——不含額外屬性 */
const ACCESSORY_SCALED_FIELDS = ['bonusHp', 'bonusMp', 'hpRegen', 'mpRegen'] as const;

let templateCache: Map<number, EquipmentTemplate> = new Map();
let templateByNameCache: Map<string, EquipmentTemplate> = new Map();

/**
 * 裝備模板隨程式碼發布（`97-selfhosted-server.md` § 97.4）：
 * client 直接用 bundle 裡的 seed，server 傳入自己的 repo（SQLite）。
 */
export async function loadTemplateCache(repo?: GameRepository): Promise<void> {
  const templates = repo ? await repo.listEquipmentTemplates() : (EQUIPMENT_SEEDS as EquipmentTemplate[]);
  templateCache = new Map(templates.map(t => [t.id!, t]));
  templateByNameCache = new Map(templates.map(t => [t.name, t]));
}

export function getTemplateById(id: number): EquipmentTemplate | undefined {
  return templateCache.get(id);
}

export function getTemplateByName(name: string): EquipmentTemplate | undefined {
  return templateByNameCache.get(name);
}

export function getCachedTemplates(): EquipmentTemplate[] {
  return [...templateCache.values()];
}

export function isTemplateCacheReady(): boolean {
  return templateCache.size > 0;
}

/**
 * 每次載入都從模板覆蓋回實例的欄位 —— 模板改了數值，舊實例跟著改。
 *
 * **`stability` 不在此列**：防具的安定值是實例屬性（逐件加權抽 4~6，§ 6.10），
 * 模板沒有這個欄位，照抄會把抽好的值洗成 undefined。武器與飾品仍走模板，
 * 由下方的 `resolveStability()` 分流。
 * `defenseBonus` 同理，它只存在於實例上。
 */
const TEMPLATE_FIELDS = [
  'name', 'type', 'isTwoHanded',
  'smallMonsterDamage', 'largeMonsterDamage', 'defense',
  'attackSuccess', 'extraAttack', 'magicAttack', 'healEffect',
  'bonusHp', 'bonusMp', 'hpRegen', 'mpRegen',
  'bonusWeight', 'bonusBagSlots', 'bonusStats', 'bonusAttributes', 'blockRate', 'weight',
  'material', 'requiredClass', 'line', 'requiredAttributes',
] as const;

/**
 * 模板有安定值就用模板的（武器 6、飾品 0、腰帶 -1）；沒有的是防具，
 * 用實例抽好的值。舊實例沒有這個欄位時退回安定值下限，不重抽 ——
 * 每次載入重抽等於玩家每次開遊戲都換一次安定值。
 */
function resolveStability(template: EquipmentTemplate, instance: EquipmentInstance): number | undefined {
  if (template.stability !== undefined) return template.stability;
  return instance.stability ?? ARMOR_STABILITY_MIN;
}

/**
 * 實例生成時要抽的欄位（`06-equipment.md` § 6A.8.8、§ 6.10）。
 * 掉落、商店、製作、新手裝共用這一支，各自寫一份會漂移。
 *
 * | 來源 | 安定值 | 隨機額外防禦 |
 * |---|---|---|
 * | 武器／飾品／腰帶／新手裝 | 模板值 | 無 |
 * | 商店防具 | 固定 4（下限） | 抽 |
 * | 製作與掉落的防具 | 抽 4~6 | 抽 |
 *
 * T7 另抽獨有詞綴（`07-affix-tier7.md`）；有 `abilityCtx` 時另抽隨機技能（`07-affix-ability.md`）。
 * 每件只能呼叫一次：存檔與記憶體中的實例要用同一份結果。
 *
 * **商店防具不抽安定值**：商店是最低階管道，詞綴也是硬上限 T3，
 * 抽得到 6 會讓商店貨的強化潛力贏過製作品與掉落品。
 */
export function rollNewInstanceFields(
  template: Pick<EquipmentTemplate, 'id' | 'slot' | 'type' | 'stability' | 'acquireType' | 'tier' | 'requiredClass' | 'smallMonsterDamage' | 'largeMonsterDamage'>,
  abilityCtx?: AbilityRollContext,
): { defenseBonus?: number; stability?: number; uniqueAffix?: UniqueAffix; ability?: Ability } {
  const uniqueAffix = rollUniqueAffix(template, abilityCtx?.className);
  const ability = abilityCtx ? rollAbility(template, abilityCtx) : undefined;
  const unique = { ...(uniqueAffix ? { uniqueAffix } : {}), ...(ability ? { ability } : {}) };
  if (template.stability !== undefined) return { stability: template.stability, ...unique };
  return {
    defenseBonus: rollDefenseBonus(),
    stability: template.acquireType === 'shop' ? ARMOR_STABILITY_MIN : rollArmorStability(),
    ...unique,
  };
}

export function resolveEquipment(instance: EquipmentInstance): EquipmentInstance {
  const template = templateCache.get(instance.templateId);
  if (!template) return instance;

  const resolved = { ...instance };
  // 逐欄位複製，欄位名來自常數清單；用 Record 索引而不是 any，才不會連型別檢查都關掉
  const resolvedFields = resolved as unknown as Record<string, unknown>;
  const templateFields = template as unknown as Record<string, unknown>;
  for (const field of TEMPLATE_FIELDS) {
    resolvedFields[field] = templateFields[field];
  }
  if (instance.isCraftedGear) resolved.name = `${template.name}${CRAFTED_GEAR_SUFFIX}`;
  if (instance.isUniqueCraftedGear) resolved.name = `${template.name}${UNIQUE_CRAFTED_GEAR_SUFFIX}`;
  if (instance.isMimicGear) resolved.name = `${template.name}${MIMIC_GEAR_SUFFIX}`;
  if (instance.isCorrupted) resolved.name = `${resolved.name}${CORRUPTED_GEAR_SUFFIX}`;
  resolved.stability = resolveStability(template, instance);
  if (!resolved.slot) {
    resolved.slot = template.slot;
  }

  // 飾品強化的數值倍率（§ 6.10.1）在此統一套用，
  // 避免各消費端（最大HP/MP、回復、面板）各算一份而漂移。
  if (isAccessorySlot(resolved.slot) && (resolved.enhancement ?? 0) > 0) {
    const mult = getAccessoryStatMultiplier(resolved.enhancement ?? 0);
    if (mult > 1) {
      for (const field of ACCESSORY_SCALED_FIELDS) {
        const base = resolvedFields[field];
        if (typeof base === 'number' && base > 0) {
          resolvedFields[field] = Math.floor(base * mult);
        }
      }
    }
  }

  return resolved;
}

export function resolveEquipmentList(instances: EquipmentInstance[]): EquipmentInstance[] {
  return instances.map(resolveEquipment);
}

export function toStorableInstance(instance: EquipmentInstance): Record<string, unknown> {
  const { id, templateId, quality, enhancement, affixes, element, ownerId, equipped, inStorage, isStarterGear, isCraftedGear, isUniqueCraftedGear, isMimicGear } = instance;
  return {
    id, templateId, quality, enhancement, affixes, element, ownerId, equipped, inStorage,
    ...(isStarterGear ? { isStarterGear } : {}), ...(isCraftedGear ? { isCraftedGear } : {}),
    ...(isUniqueCraftedGear ? { isUniqueCraftedGear } : {}), ...(isMimicGear ? { isMimicGear } : {}),
  };
}
