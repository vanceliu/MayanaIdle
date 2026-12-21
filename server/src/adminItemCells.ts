/**
 * 管理介面角色查詢的物品格（`97-selfhosted-server.md` § 97.8）：裝備與道具排成遊戲背包同款的格子，
 * 圖示、顏色、簡稱沿用遊戲的 `iconMap`／`equipmentTier`／`bagItem`，詳細內容放在 tooltip。
 */
import { CORRUPTED_GEAR_SUFFIX, SLOT_NAMES, type EquipmentInstance, type EquipSlot } from '../../client/src/models/equipment';
import { getEquipmentInstanceTierColor } from '../../client/src/models/equipmentTier';
import { getEquipIcon, getItemIconKey, resolveItemIcon } from '../../client/src/models/iconMap';
import { getItemById } from '../../client/src/models/items';
import { getShortName, mapItemCategoryToBagType } from '../../client/src/models/bagItem';
import { auctionListedAtText, auctionPriceText, type AuctionListing } from '../../client/src/models/auction';
import {
  AFFIX_SOCKETS, countSocketedAffixes, formatAffixDisplay, formatAffixDisplayParts, getAffixCategoryOf, getAffixSockets,
  getWeaponBaseDamage, isSpecialAffixType, shouldBoldAffix, type Affix,
} from '../../client/src/models/affix';
import { formatAbilityDisplay } from '../../client/src/models/ability';
import { formatUniqueAffixDisplay } from '../../client/src/models/uniqueAffix';
import { attributeRequirementEntries } from '../../client/src/models/attributes';
import { equipmentStatRows, getClassDisplay } from '../../client/src/models/equipmentDetail';
import { getEquipmentInstanceTierLevel } from '../../client/src/models/equipmentTier';
import { formatMaterialUsage } from '../../client/src/systems/craftMaterialUsage';
import { roundWeight } from '../../client/src/systems/weight';
import { getCachedTemplates } from '../../client/src/systems/templateSync';
import { ICONS } from './generated/iconsIndex';

/** tooltip 的一行；`cls` 對應管理頁的樣式（詞綴 Tier 色、隨機技能、空洞等，同遊戲 `.equip-detail-*`） */
export interface TipLine {
  cls?: string;
  parts: { text: string; cls?: string }[];
}

export interface ItemCell {
  icon: string;
  color?: string;
  shortName: string;
  name: string;
  amount?: number;
  enhancement?: number;
  /** 損毀裝備（`46-sigil.md` § 46.15） */
  destroyed?: boolean;
  /** 裝備中為部位名稱，否則為背包／個人倉庫／帳號倉庫／拍賣中 */
  place?: string;
  /** 名稱以下的內容，與遊戲背包 tooltip 相同（`components/EquipmentInfo.tsx`、`BagCell.tsx`） */
  tip: TipLine[];
}

const line = (text: string, cls?: string): TipLine => ({ cls, parts: [{ text }] });

/** 裝備說明（同遊戲 `EquipmentDetail` 完整模式）；素質是否達標與同類去重屬於玩家當下狀態，不列 */
function equipmentTip(e: EquipmentInstance): TipLine[] {
  const templates = getCachedTemplates();
  const tier = getEquipmentInstanceTierLevel(e, templates);
  const category = getAffixCategoryOf(e);
  const weaponBaseDamage = e.smallMonsterDamage || e.largeMonsterDamage ? getWeaponBaseDamage(e) : undefined;
  const affixLine = (a: Affix): TipLine => isSpecialAffixType(a.type)
    ? line(formatAffixDisplay(a), `affix special${a.sealed ? ' sealed' : ''}`)
    : line(
      formatAffixDisplayParts(a, e.quality, weaponBaseDamage, category).filter(p => !p.range).map(p => p.text).join(''),
      `affix tier-${a.tier}${shouldBoldAffix(a, category) ? ' max-roll' : ''}${a.sealed ? ' sealed' : ''}`,
    );
  const affixes = e.affixes ?? [];
  const emptySockets = e.isStarterGear ? 0 : Math.max(0, getAffixSockets(e) - countSocketedAffixes(affixes));
  const brokenSockets = e.isStarterGear ? 0 : AFFIX_SOCKETS - getAffixSockets(e);
  const requirement = e.requiredAttributes ? attributeRequirementEntries(e.requiredAttributes) : [];
  return [
    ...(e.equipped ? [line(`裝備中（${SLOT_NAMES[e.slot as EquipSlot] ?? e.slot}）`, 'equipped')] : []),
    line(`${SLOT_NAMES[e.slot as EquipSlot] ?? ''}${e.isTwoHanded ? '（雙手）' : ''}`, 'slot'),
    ...(tier > 0 ? [line(`裝備Tier: ${tier}`, 'tier')] : []),
    ...equipmentStatRows(e).map(row => ({ cls: 'tip-stat', parts: row.parts.map(p => ({ text: p.text, cls: p.maxRoll ? 'max-roll' : undefined })) })),
    ...(!e.requiredAttributes || (e.requiredClass?.length ?? 0) > 0 ? [line(`可用職業: ${getClassDisplay(e.requiredClass)}`, 'tip-stat')] : []),
    ...(requirement.length ? [line(`素質需求: ${requirement.map(r => `${r.label} ${r.value}`).join(' / ')}`, 'tip-stat')] : []),
    ...(e.ability ? [line(formatAbilityDisplay(e.ability), 'affix ability')] : []),
    ...(e.uniqueAffix ? [line(formatUniqueAffixDisplay(e.uniqueAffix), 'affix unique')] : []),
    ...affixes.filter(a => !a.sealed).map(affixLine),
    ...Array.from({ length: emptySockets }, () => line('空洞', 'affix empty-socket')),
    ...Array.from({ length: brokenSockets }, () => line('已毀壞', 'affix broken-socket')),
    ...affixes.filter(a => a.sealed).map(affixLine),
  ];
}

export interface ItemCells {
  equipped: ItemCell[];
  bag: ItemCell[];
  personal: ItemCell[];
  shared: ItemCell[];
  sharedGold: number;
  auction: ItemCell[];
  /** 用到的圖示：名稱 → SVG */
  icons: Record<string, string>;
}

export interface ItemAmount {
  itemId: number;
  amount: number;
}

/** 皆為已套模板（`resolveEquipment()`）的實例 */
export interface ItemSources {
  /** `owner_id` 為這個角色的裝備：裝備中、背包、個人倉庫（`storageType = 'personal'`）；其他保管狀態不列 */
  equipment: EquipmentInstance[];
  bag: ItemAmount[];
  personalItems: ItemAmount[];
  /** 帳號倉庫（`storageType = 'shared'`，`owner_id` 為帳號） */
  sharedEquipment: EquipmentInstance[];
  sharedItems: ItemAmount[];
  sharedGold: number;
  /** 這個角色上架中的 listing（`57-auction.md`） */
  auction: Pick<AuctionListing, 'kind' | 'equipment' | 'itemId' | 'amount' | 'price' | 'createdAt'>[];
}

function equipmentCell(e: EquipmentInstance, storagePlace?: string): ItemCell {
  const base = e.name ?? `#${e.templateId}`;
  // 腐化裝備的 [腐]（`46-sigil.md` § 46.15）；資料庫存的名稱不帶後綴
  const name = e.isCorrupted && !base.endsWith(CORRUPTED_GEAR_SUFFIX) ? `${base}${CORRUPTED_GEAR_SUFFIX}` : base;
  return {
    icon: getEquipIcon(e.type === 'armor' ? (e.slot || 'chest') : (e.type || 'sword')),
    color: getEquipmentInstanceTierColor(e, getCachedTemplates()),
    shortName: getShortName(name),
    name,
    enhancement: e.enhancement ?? 0,
    ...(e.isDestroyed ? { destroyed: true } : {}),
    place: e.equipped ? (SLOT_NAMES[e.slot as EquipSlot] ?? '裝備中') : storagePlace ?? '背包',
    tip: equipmentTip(e),
  };
}

/** 背包道具一律依 `itemId` 反查名稱與圖示（`99-ai-constraints.md` § 99.1 第 7 條） */
function itemCell({ itemId, amount }: ItemAmount, place: string): ItemCell {
  const def = getItemById(itemId);
  const name = def?.name ?? `#${itemId}`;
  const { icon, color } = resolveItemIcon(def, getItemIconKey(name, def ? mapItemCategoryToBagType(def.category) : 'material'));
  const usage = formatMaterialUsage(itemId);
  return {
    icon, color, shortName: def?.shortName ?? getShortName(name), name, amount, place,
    tip: [
      line(`重量: ${roundWeight((def?.weight ?? 0) * amount)}`, 'tip-stat'),
      line(`數量: ${amount}`, 'count'),
      ...(usage ? [line(`⚒ 用途：${usage}`, 'usage')] : []),
    ],
  };
}

/** 拍賣中：tooltip 末尾加售價與上架時間 */
function auctionCell(listing: ItemSources['auction'][number]): ItemCell {
  const cell = listing.equipment
    ? equipmentCell(listing.equipment, '拍賣中')
    : itemCell({ itemId: listing.itemId!, amount: listing.amount }, '拍賣中');
  return {
    ...cell,
    tip: [...cell.tip, line(`售價: ${auctionPriceText(listing.price)}`, 'tip-stat'), line(`上架: ${auctionListedAtText(listing.createdAt)}`, 'tip-stat')],
  };
}

/** 每區裝備在前、道具在後 */
export function buildItemCells(src: ItemSources): ItemCells {
  const unequipped = src.equipment.filter(e => !e.equipped);
  const cells = {
    equipped: src.equipment.filter(e => e.equipped).map(e => equipmentCell(e)),
    bag: [...unequipped.filter(e => !e.inStorage).map(e => equipmentCell(e)), ...src.bag.map(b => itemCell(b, '背包'))],
    personal: [
      ...unequipped.filter(e => e.inStorage && e.storageType === 'personal').map(e => equipmentCell(e, '個人倉庫')),
      ...src.personalItems.map(b => itemCell(b, '個人倉庫')),
    ],
    shared: [...src.sharedEquipment.map(e => equipmentCell(e, '帳號倉庫')), ...src.sharedItems.map(b => itemCell(b, '帳號倉庫'))],
    auction: src.auction.map(auctionCell),
  };
  const icons: Record<string, string> = {};
  for (const c of [...cells.equipped, ...cells.bag, ...cells.personal, ...cells.shared, ...cells.auction]) {
    if (ICONS[c.icon]) icons[c.icon] = ICONS[c.icon];
  }
  return { ...cells, sharedGold: src.sharedGold, icons };
}
