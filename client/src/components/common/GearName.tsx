import { CORRUPTED_GEAR_SUFFIX, type EquipmentInstance } from '../../models/equipment';

type GearNameItem = Pick<EquipmentInstance, 'name'> & Partial<Pick<EquipmentInstance, 'enhancement' | 'isDestroyed'>>;

/**
 * 裝備名稱（＋強化值）。腐化裝備的 `[腐]` 以紅色顯示、損毀裝備加「損毀」標記（`46-sigil.md` § 46.15）。
 * 名稱字串本身已帶 `[腐]`（`resolveEquipment`），這裡依字尾上色；只有名稱字串時（丟棄確認等）也適用。
 */
export function GearName({ item, showEnhancement = true }: { item: GearNameItem; showEnhancement?: boolean }) {
  const corrupted = item.name.endsWith(CORRUPTED_GEAR_SUFFIX);
  const base = corrupted ? item.name.slice(0, -CORRUPTED_GEAR_SUFFIX.length) : item.name;
  const enhancement = item.enhancement ?? 0;
  return (
    <>
      {base}
      {corrupted && <span className="gear-corrupted-suffix">{CORRUPTED_GEAR_SUFFIX}</span>}
      {showEnhancement && enhancement > 0 ? ` +${enhancement}` : ''}
      {item.isDestroyed && <span className="gear-destroyed-tag">損毀</span>}
    </>
  );
}
