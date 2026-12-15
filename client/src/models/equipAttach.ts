/**
 * 裝備附著 — `docs/design/06-equipment-acquire.md` § 6A.3.2
 *
 * 目標有幾個空洞，就從材料的詞綴抽幾條原樣補進去，材料銷毀。判定只有這裡一個來源，UI 與 store 共用。
 */

import { AFFIX_SOCKETS, countSocketedAffixes, type Affix } from './affix';
import type { EquipmentInstance, EquipmentTemplate } from './equipment';
import { isShopGear } from './sigil';
import { random } from '../core/rng';

/** § 6A.3.2 每次附著收的金幣 */
export const EQUIP_ATTACH_GOLD_COST = 10_000;
/** § 6A.3.2 材料的佔洞詞綴必須剛好這麼多條 */
export const EQUIP_ATTACH_MATERIAL_AFFIXES = 4;
/** § 6A.3.2 T7 裝備不受理附著（空洞只能用新增印記補） */
const EXCLUDED_TIER = 7;

export type AttachTemplate = Pick<EquipmentTemplate, 'tier' | 'type' | 'slot' | 'acquireType'>;
type AttachInstance = Pick<
  EquipmentInstance,
  'affixes' | 'affixSlots' | 'maxAffixTier' | 'uniqueAffix' | 'ability'
  | 'isCraftedGear' | 'isUniqueCraftedGear' | 'isMimicGear' | 'isCorrupted'
>;

export type EquipAttachBlock =
  | 'corrupted' | 'crafted' | 'uniqueCrafted' | 'mimic' | 'shop' | 'starter' | 'tier7'
  | 'noEmptySocket' | 'materialAffixCount' | 'materialAbility' | 'materialSealed'
  | 'sameItem' | 'notSameClass' | 'allDuplicate';

export const EQUIP_ATTACH_BLOCK_TEXT: Readonly<Record<EquipAttachBlock, string>> = {
  corrupted: '腐化裝備不能附著',
  crafted: '(鍛) 製作品不能附著',
  uniqueCrafted: '(獨) 製作品不能附著',
  mimic: '(擬) 擬態品不能附著',
  shop: '商店裝不能附著',
  starter: '新手裝不能附著',
  tier7: 'T7 裝備不能附著，空洞只能用新增印記補',
  noEmptySocket: '目標裝備沒有空的詞綴洞',
  materialAffixCount: `材料裝備的詞綴要剛好 ${EQUIP_ATTACH_MATERIAL_AFFIXES} 條`,
  materialAbility: '帶隨機技能的裝備不能當材料',
  materialSealed: '帶封印詞綴的裝備不能當材料',
  sameItem: '目標與材料不能是同一件',
  notSameClass: '材料要與目標同階級、同部位（武器同種類）',
  allDuplicate: '材料的詞綴目標都已經有了',
};

/** 目標與材料共通的不受理條件 */
function commonBlock(item: AttachInstance, template: AttachTemplate): EquipAttachBlock | null {
  if (item.isCorrupted) return 'corrupted';
  if (item.isCraftedGear) return 'crafted';
  if (item.isUniqueCraftedGear) return 'uniqueCrafted';
  if (item.isMimicGear) return 'mimic';
  if (template.acquireType === 'starter') return 'starter';
  if (isShopGear(item.maxAffixTier)) return 'shop';
  if (template.tier === EXCLUDED_TIER || item.uniqueAffix) return 'tier7';
  return null;
}

export function getEquipAttachTargetBlock(target: AttachInstance, template: AttachTemplate): EquipAttachBlock | null {
  const common = commonBlock(target, template);
  if (common) return common;
  if (countSocketedAffixes(target.affixes) >= (target.affixSlots ?? AFFIX_SOCKETS)) return 'noEmptySocket';
  return null;
}

export function getEquipAttachMaterialBlock(material: AttachInstance, template: AttachTemplate): EquipAttachBlock | null {
  const common = commonBlock(material, template);
  if (common) return common;
  if (material.ability) return 'materialAbility';
  if (material.affixes.some(a => a.sealed)) return 'materialSealed';
  if (material.affixes.length !== EQUIP_ATTACH_MATERIAL_AFFIXES) return 'materialAffixCount';
  return null;
}

/** § 6A.3.2 同類：模板階級、部位、種類都相同（武器同種類、副手同種類、防具與飾品同部位） */
export function isSameAttachClass(a: AttachTemplate, b: AttachTemplate): boolean {
  return a.tier === b.tier && a.type === b.type && a.slot === b.slot;
}

/** § 6A.3.2 可抽到的詞綴：材料的詞綴扣掉目標已有的種類（含封印詞綴） */
export function getEquipAttachCandidates(targetAffixes: readonly Affix[], materialAffixes: readonly Affix[]): Affix[] {
  const owned = new Set(targetAffixes.map(a => a.type));
  return materialAffixes.filter(a => !owned.has(a.type));
}

export type EquipAttachCheck =
  /** `drawCount`＝目標空洞數，可抽的種類不夠時抽完為止 */
  | { ok: true; candidates: Affix[]; drawCount: number }
  | { ok: false; block: EquipAttachBlock; reason: string };

function blocked(block: EquipAttachBlock): EquipAttachCheck {
  return { ok: false, block, reason: EQUIP_ATTACH_BLOCK_TEXT[block] };
}

/** 判定順序：同一件、目標、材料、同類、抽取池 */
export function checkEquipAttach(
  target: AttachInstance & { id?: number },
  targetTemplate: AttachTemplate,
  material: AttachInstance & { id?: number },
  materialTemplate: AttachTemplate,
): EquipAttachCheck {
  if (target.id != null && target.id === material.id) return blocked('sameItem');
  const targetBlock = getEquipAttachTargetBlock(target, targetTemplate);
  if (targetBlock) return blocked(targetBlock);
  const materialBlock = getEquipAttachMaterialBlock(material, materialTemplate);
  if (materialBlock) return blocked(materialBlock);
  if (!isSameAttachClass(targetTemplate, materialTemplate)) return blocked('notSameClass');
  const candidates = getEquipAttachCandidates(target.affixes, material.affixes);
  if (candidates.length === 0) return blocked('allDuplicate');
  const empty = (target.affixSlots ?? AFFIX_SOCKETS) - countSocketedAffixes(target.affixes);
  return { ok: true, candidates, drawCount: Math.min(empty, candidates.length) };
}

/** § 6A.3.2 不重複均等抽 `count` 條，原樣排在目標佔洞詞綴的最後、封印詞綴之前 */
export function applyEquipAttach(
  targetAffixes: readonly Affix[],
  candidates: readonly Affix[],
  count: number,
): { affixes: Affix[]; attached: Affix[] } {
  const pool = [...candidates];
  const attached: Affix[] = [];
  while (attached.length < count && pool.length > 0) {
    attached.push({ ...pool.splice(Math.floor(random() * pool.length), 1)[0] });
  }
  return {
    affixes: [...targetAffixes.filter(a => !a.sealed), ...attached, ...targetAffixes.filter(a => a.sealed)],
    attached,
  };
}
