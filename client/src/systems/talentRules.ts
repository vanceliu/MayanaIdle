/**
 * 天賦格 → 既有的規則形狀（`51-auto-talent.md`）。
 *
 * **判定邏輯完全不動。** `evaluateCombatScript` / `evaluatePersistentScript` /
 * `evaluateVillageScript` 吃的還是 `CombatRule[]` 那些形狀，這裡只負責
 * 「規則從哪裡來」—— 從玩家寫的陣列改成從天賦格組出來。
 *
 * 這也是 `16-tech-frontend-architecture.md` § 32.18 要的分工：
 * runner 只看天賦格設了什麼，不查持有清單。
 */
import { isAlwaysExecutableCombatAction, type CombatRule, type PersistentRule } from '../models/scriptEngine';
import type { VillageRule } from '../models/villageScript';
import { isSlotInstalled, slotActions, supportsExtraActions, type TalentSlot, type TalentSlotEntry, type TalentType } from '../models/talent';
import { getTalentRuleDef } from '../db/seed/talentSeeds';
import { getParamFields } from '../models/talentParams';

/** 組出來的一條規則（三種類型共用同一個形狀，差別只在 type 字串） */
interface BuiltRule {
  id: string;
  enabled: boolean;
  conditions: Record<string, unknown>[];
  action: Record<string, unknown>;
}

const KEEP_PARAM_KEYS = [
  'keepClassUsable', 'keepAffixTierAbove', 'keepAffixTypes', 'keepEquipTypes', 'keepTemplateIds',
] as const;

/**
 * 把槽位攤平成 `{ type, ...params }`。
 *
 * 參數一律來自玩家設定（§ 51.4.1）—— 沒有 roll 出來的綁定值要蓋。
 */
function toRulePart(entry: TalentSlotEntry): Record<string, unknown> | null {
  const def = getTalentRuleDef(entry.ruleId);
  if (!def || def.blocked) return null;

  const part: Record<string, unknown> = { type: def.ruleId, ...(entry.params ?? {}) };
  // 沒存過的欄位照編輯器顯示的預設值判定（boolean 不寫進槽位，見 `defaultParams`）
  for (const f of getParamFields(def.ruleId)) {
    if (part[f.key] !== undefined || !('def' in f) || f.def === null) continue;
    part[f.key] = f.def;
  }
  /*
   * `keep` 是巢狀物件，但槽位的 params 是平的，所以用 `keepXxx` 前綴宣告再組回來
   * （§ 49.4 的保留條件）。「本角色穿得起的」兼總開關，沒勾＝沒有保留條件。
   */
  if ('keepClassUsable' in part) {
    part.keep = part.keepClassUsable !== true ? undefined : {
      classUsable: true,
      affixTierAbove: typeof part.keepAffixTierAbove === 'number' ? part.keepAffixTierAbove : undefined,
      affixTypes: part.keepAffixTypes as string[] | undefined,
      equipTypes: part.keepEquipTypes as string[] | undefined,
      templateIds: part.keepTemplateIds as number[] | undefined,
    };
    for (const key of KEEP_PARAM_KEYS) delete part[key];
  }
  return part;
}

/**
 * 技能／道具還沒選定的動作 —— 這條規則放不出來（§ 51.3.1）。
 *
 * 數值與選單型的參數設定時就有預設值（`def` 為 null 的數值欄留空，由引擎補），
 * 只有技能與道具沒有：
 * 開局三格「施放攻擊技能」都是未選定的，沒選之前這條規則必須跳過（§ 51.7）。
 */
function isUnresolved(part: Record<string, unknown>, ruleId: string): boolean {
  const fields = getParamFields(ruleId);
  const empty = (key: string) => part[key] === undefined || part[key] === null || part[key] === '';
  if (fields.some(f => (f.kind === 'skill' || f.kind === 'item') && !f.optional && empty(f.key))) return true;
  // 同一組（`oneOf`）至少要選一個
  const groups = new Map<string, string[]>();
  for (const f of fields) if (f.kind === 'skill' && f.oneOf) groups.set(f.oneOf, [...(groups.get(f.oneOf) ?? []), f.key]);
  return [...groups.values()].some(keys => keys.every(empty));
}

/** 這個天賦格不參與判定的原因（§ 51.3.1）。null ＝ 有參與 */
export type SlotSkipReason = 'no-action' | 'unresolved';

/**
 * 組出單一天賦格的規則；不參與判定時回傳原因。
 *
 * 多個動作（§ 51.3.0）展開成共用條件的相鄰規則，依序取第一個可執行的就是引擎原本的判定順序。
 * 未選定的動作只略過自己；全部略過時整格不參與。
 */
function buildSlotRules(slot: TalentSlot): BuiltRule[] | SlotSkipReason {
  const entries = supportsExtraActions(slot) ? slotActions(slot) : [slot.action];
  const placed = entries
    .map((entry, index) => ({ entry, index, part: entry ? toRulePart(entry) : null }))
    .filter((a): a is { entry: TalentSlotEntry; index: number; part: Record<string, unknown> } => a.part !== null);
  if (placed.length === 0) return 'no-action';
  const actions = placed.filter(a => !isUnresolved(a.part, a.entry.ruleId));
  if (actions.length === 0) return 'unresolved';

  const conditions: Record<string, unknown>[] = [];
  for (const entry of slot.conditions) {
    // 空槽視為恆真（§ 51.3.1）
    if (!entry) continue;
    const part = toRulePart(entry);
    if (!part) continue;
    if (isUnresolved(part, entry.ruleId)) return 'unresolved';
    conditions.push(part);
  }

  return actions.map(({ index, part }) => ({
    id: index === 0 ? `slot-${slot.id}` : `slot-${slot.id}-${index}`,
    enabled: slot.enabled,
    conditions,
    action: part,
  }));
}

/**
 * 多動作的戰鬥格裡，從這個索引起的動作永遠輪不到：前面有一定能執行的動作（§ 51.3.0）。
 * 沒有排不到的動作時為 null。
 */
export function firstUnreachableActionIndex(slot: TalentSlot): number | null {
  if (slot.assignedType !== 'combat') return null;
  const actions = slotActions(slot);
  const blocker = actions.findIndex(a => a !== null && isAlwaysExecutableCombatAction(a.ruleId));
  return blocker >= 0 && blocker < actions.length - 1 ? blocker + 1 : null;
}

/** 編輯器用：這一列有沒有進判定 */
export function slotSkipReason(slot: TalentSlot): SlotSkipReason | null {
  const built = buildSlotRules(slot);
  return typeof built === 'string' ? built : null;
}

/**
 * 組出某個類型的規則列表。
 *
 * 跳過的情況：
 * - 天賦格未安裝（躺在背包，§ 51.3.4）
 * - **動作槽留空** —— 該天賦格不參與判定（§ 51.3.1）
 * - **技能／道具還沒選定**（動作或條件）—— 判定往下一條走
 */
export function buildRules(
  type: TalentType,
  slots: TalentSlot[],
  templateId: string,
): BuiltRule[] {
  return slots
    .filter(s => isSlotInstalled(s) && s.assignedType === type && s.templateId === templateId)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .flatMap(slot => {
      const built = buildSlotRules(slot);
      return typeof built === 'string' ? [] : built;
    });
}

export function buildCombatRules(slots: TalentSlot[], templateId: string): CombatRule[] {
  return buildRules('combat', slots, templateId) as unknown as CombatRule[];
}

export function buildPersistentRules(slots: TalentSlot[], templateId: string): PersistentRule[] {
  return buildRules('persistent', slots, templateId) as unknown as PersistentRule[];
}

export function buildVillageRules(slots: TalentSlot[], templateId: string): VillageRule[] {
  return buildRules('supply', slots, templateId) as unknown as VillageRule[];
}
