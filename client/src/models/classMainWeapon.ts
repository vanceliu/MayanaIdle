/**
 * 職業主力武器類型 — `docs/design/06-equipment.md` § 6.7「職業武器類型偏好」表的「主力」（不含副手）。
 * 掉落偏向用（`27-drop-table.md` § 27.1「裝備掉落的抽取流程」），不是裝備限制；裝備限制看模板 `requiredClass`。
 */

import type { ClassName } from './character';
import type { WeaponType } from './equipment';

export const CLASS_MAIN_WEAPON_TYPES: Readonly<Record<ClassName, readonly WeaponType[]>> = {
  knight: ['sword', 'axe', 'mace', 'staff', 'twoHandSword', 'twoHandAxe'],
  elf: ['sword', 'axe', 'staff', 'twoHandSword', 'bow', 'dualBlade'],
  elementalist: ['staff', 'twoHandStaff'],
  priest: ['mace', 'staff', 'twoHandStaff'],
  thief: ['staff', 'bow', 'dualBlade', 'claw'],
  warrior: ['sword', 'axe', 'mace', 'staff', 'twoHandSword', 'twoHandAxe'],
};

/** 抽到右手武器時，改從取得者主力類型重抽的機率 */
export const CLASS_MAIN_WEAPON_DROP_CHANCE = 0.5;

export function isClassMainWeapon(className: ClassName, type: string): boolean {
  return (CLASS_MAIN_WEAPON_TYPES[className] as readonly string[]).includes(type);
}
