import type { Skill } from './skill';
import type { ActiveEffect } from './effect';
import type { EquipmentInstance } from './equipment';
import type { Appearance } from './appearance';
import type { Attributes } from './attributes';
import { ATTRIBUTE_KEYS } from './attributes';
import { collectAffixAttributes } from './affix';
import { sumUniqueAffix } from './uniqueAffix';
import { gameNow } from '../core/clock';
import { starTotalsOf } from './starChart';

export type ClassName = 'knight' | 'elf' | 'elementalist' | 'priest' | 'thief' | 'warrior';

export type { Attributes } from './attributes';
export { ATTRIBUTE_KEYS, ATTRIBUTE_NAMES_ZH } from './attributes';

/**
 * 已裝備部位提供的單一屬性加總（`20-attributes.md` § 20.10）。三個來源：
 *
 * - 模板的 `bonusAttributes` —— 武器、飾品、腰帶。`bonusStats` 只是顯示字串，不參與計算
 * - **額外屬性詞綴** —— 防具唯一的來源（`07-affix.md` § 7.3.1）
 * - **T7 全屬性**（`07-affix-tier7.md`）—— 六項各加
 *
 * 傳進來的陣列必須已經套過素質需求的凍結（`systems/gear.ts` 的 `getEffectiveGear()`）：
 * 需求未滿足的件詞綴不生效，自然也不該貢獻屬性。
 */
export function getGearAttributeBonus(
  equippedGear: (EquipmentInstance | null)[],
  attr: keyof Attributes,
): number {
  const fromAffixes = collectAffixAttributes(equippedGear.filter((g): g is EquipmentInstance => !!g));
  let total = (fromAffixes[attr] ?? 0) + sumUniqueAffix(equippedGear, 'all_attributes');
  for (const item of equippedGear) {
    total += item?.bonusAttributes?.[attr] ?? 0;
  }
  return total;
}

export interface Character {
  id?: number;
  /**
   * 全球唯一識別碼（crypto.randomUUID()），排行榜以此為 key。
   * 不可改用 `id` —— 那是 IndexedDB 自增值，每個玩家的第一隻角色都是 1，
   * 上傳後會在 D1 互相覆蓋（見 `docs/design/37-statistics.md` § 37.4.2）。
   * 選填是為了相容 DB v12 以前建立的舊角色，v12 upgrade 會補發。
   */
  uuid?: string;
  /**
   * 排行榜的寫入密鑰，建立角色時於本機產生（見 `37-statistics.md` § 37.4.3）。
   * 伺服端只存 SHA-256，首次上傳統計時綁定；之後不符即拒絕，
   * 這是「任何人都能抄公開的 uuid 覆寫他人統計」的唯一防線。
   *
   * 選填：此機制上線前建立的角色沒有密鑰，首次上傳時補產生即可（TOFU）。
   */
  authToken?: string;
  userId: number;
  name: string;
  /**
   * 角色外觀（`04-character.md` § 4.10）。
   * 選填是為了相容 DB v17 以前建立的舊角色；讀取一律經
   * `normalizeAppearance()`，不要直接用這個欄位 —— 舊角色是 undefined。
   */
  appearance?: Appearance;
  className: ClassName;
  level: number;
  exp: number;
  expToNext: number;
  hp: number;
  mp: number;
  /** 戰士的怒氣（`23-class-magic.md` § 23.9）；其他職業沒有 */
  rage?: number;
  baseAttributes: Attributes;
  bonusAttributes: Attributes;
  /** 已點星盤節點 id（`56-star-chart.md`）；不可就地修改，效果由 `starTotalsOf()` 以陣列為鍵快取 */
  starChart?: string[];
  gold: number;
  currentArea: string;
  currentZone: string;
  currentRegion: string;
  currentFloor: number | null;
  skills: Skill[];
  areaEnteredAt: number;
  /**
   * 當前地圖的累積擊殺數，Pressure 的輸入（`26-spawn-pressure.md` § 26.3）。
   * 與 `areaEnteredAt` 同生命週期：離開地圖／切圖／死亡一起歸零。
   * 選填是為了相容 DB v22 以前的角色，讀取一律 `?? 0`。
   */
  areaKills?: number;
  /**
   * 回鍋經驗加倍的存量（毫秒），上限 24 小時（`04-character.md` § 4.11）。
   * 選填是為了相容 DB v22 以前的角色，讀取一律 `?? 0`。
   */
  restedExpMs?: number;
  /** 幸運藥水剩餘存量（毫秒，`30-items.md` § 30.4b）。讀取一律 `?? 0` */
  luckyPotionMs?: number;
  /**
   * 上次在線時間戳，離線時長由它與上線時間的差值換算（`18-data-schema.md` § 18.11）。
   * 選填是為了相容 DB v22 以前的角色；缺值時視為無離線時間，不追溯發放。
   */
  lastSeenAt?: number;
  /** 本次登入累計的狩獵金幣（`04-character.md` § 4.12）。讀取一律 `?? 0` */
  huntGold?: number;
  /** 本次登入累計的狩獵時長（毫秒，`04-character.md` § 4.12）。讀取一律 `?? 0` */
  huntMs?: number;
  createdAt: number;
  dataVersion?: number;
  /**
   * 天賦格已發過幾封（`52-mailbox.md` § 52.2.3）。
   * 選填是為了相容 DB v19 以前的角色，v19 upgrade 會回填。
   */
  talentSlotGrants?: number;
  /** 補償信寄送紀錄（`52-mailbox.md` § 52.2.4.2）：補償 key → 寄過了沒 */
  sentMailKeys?: Record<string, boolean>;
  mapPositionX?: number;
  mapPositionY?: number;
}

export const CLASS_BASE_ATTRIBUTES: Record<ClassName, Attributes> = {
  knight:       { STR: 14, AGI: 14, VIT: 16, SPI: 10, INT: 10, CHA: 12 },
  elf:          { STR: 14, AGI: 14, VIT: 14, SPI: 12, INT: 10, CHA: 10 },
  elementalist: { STR: 8,  AGI: 8,  VIT: 10, SPI: 14, INT: 14, CHA: 12 },
  priest:       { STR: 6,  AGI: 8,  VIT: 10, SPI: 12, INT: 18, CHA: 15 },
  thief:        { STR: 12, AGI: 14, VIT: 10, SPI: 10, INT: 12, CHA: 10 },
  warrior:      { STR: 16, AGI: 14, VIT: 16, SPI: 10, INT: 8,  CHA: 10 },
};

export const CLASS_TOTAL_POINTS = 80;

export const CLASS_NAMES_ZH: Record<ClassName, string> = {
  knight: '騎士',
  elf: '妖精',
  elementalist: '元素師',
  priest: '牧師',
  thief: '盜賊',
  warrior: '戰士',
};

export function getAvailablePoints(className: ClassName): number {
  const base = CLASS_BASE_ATTRIBUTES[className];
  const total = Object.values(base).reduce((a, b) => a + b, 0);
  return CLASS_TOTAL_POINTS - total;
}

/** 建角時單項屬性（初始 + 加點）上限（`04-character.md` § 4.2） */
export const CREATION_ATTRIBUTE_CAP = 18;

export type BonusAttributesError = 'shape' | 'not_integer' | 'over_cap' | 'wrong_total';

export const BONUS_ATTRIBUTES_ERROR_MESSAGES: Record<BonusAttributesError, string> = {
  shape: '屬性分配格式不正確',
  not_integer: '屬性加點必須是 0 以上的整數',
  over_cap: `單項屬性不可超過 ${CREATION_ATTRIBUTE_CAP}`,
  wrong_total: '屬性點數必須全部分配完',
};

/**
 * 建角加點驗證（`04-character.md` § 4.2）：恰為六項非負整數、
 * 初始 + 加點 ≤ `CREATION_ATTRIBUTE_CAP`、總和等於 `getAvailablePoints`。通過回傳 null。
 */
export function validateBonusAttributes(className: ClassName, bonus: unknown): BonusAttributesError | null {
  if (typeof bonus !== 'object' || bonus === null || Array.isArray(bonus)) return 'shape';
  const record = bonus as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== ATTRIBUTE_KEYS.length || !ATTRIBUTE_KEYS.every(k => Object.hasOwn(record, k))) return 'shape';

  const base = CLASS_BASE_ATTRIBUTES[className];
  let total = 0;
  for (const key of ATTRIBUTE_KEYS) {
    const value = record[key];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return 'not_integer';
    if (base[key] + value > CREATION_ATTRIBUTE_CAP) return 'over_cap';
    total += value;
  }
  return total === getAvailablePoints(className) ? null : 'wrong_total';
}

/**
 * 角色總屬性 = 建角配點 + 星盤 + **裝備額外屬性** + buff（`20-attributes.md` § 20.10）。
 * `equippedGear` 傳生效中的裝備；最大 HP/MP 不傳 `activeEffects`（buff 不計入，§ 20.4）。
 */
export function getTotalAttributes(
  char: Character,
  activeEffects?: ActiveEffect[],
  equippedGear?: (EquipmentInstance | null)[],
): Attributes {
  const base = char.baseAttributes;
  const bonus = char.bonusAttributes;
  const attrs: Attributes = {
    STR: base.STR + bonus.STR,
    AGI: base.AGI + bonus.AGI,
    VIT: base.VIT + bonus.VIT,
    SPI: base.SPI + bonus.SPI,
    INT: base.INT + bonus.INT,
    CHA: base.CHA + bonus.CHA,
  };

  const star = starTotalsOf(char.starChart, char.className).totals;
  for (const key of ATTRIBUTE_KEYS) {
    attrs[key] += star.get(`attr:${key}`) ?? 0;
  }

  if (equippedGear) {
    for (const key of ATTRIBUTE_KEYS) {
      attrs[key] += getGearAttributeBonus(equippedGear, key);
    }
  }

  if (activeEffects) {
    const now = gameNow();
    for (const effect of activeEffects) {
      if (effect.type !== 'buff' || effect.target !== 'player') continue;
      if (now - effect.startTime >= effect.duration) continue;
      if (!effect.modifiers) continue;
      for (const mod of effect.modifiers) {
        switch (mod.stat) {
          case 'str': attrs.STR += mod.value; break;
          case 'agility': attrs.AGI += mod.value; break;
          case 'vit': attrs.VIT += mod.value; break;
          case 'spi': attrs.SPI += mod.value; break;
          case 'int': attrs.INT += mod.value; break;
          case 'cha': attrs.CHA += mod.value; break;
        }
      }
    }
  }

  return attrs;
}

export function getEffectiveSTR(str: number): number {
  return Math.floor(str / 2) * 2;
}

export function getEffectiveAGI(agi: number): number {
  return Math.floor(agi / 3) * 3;
}

export function getEffectiveVIT(vit: number): number {
  return Math.floor(vit / 2) * 2;
}

export function getEffectiveSPI(spi: number): number {
  return Math.floor(spi / 2) * 2;
}

export function getEffectiveINT(int: number): number {
  return Math.floor(int / 2) * 2;
}

/**
 * 魔法抗性（`20-attributes.md` § 20.3：精神每 2 點 +1）。
 * 用於怪物魔法攻擊的減傷計算，見 `21-combat-formula.md` § 21.16。
 */
export function getMagicResist(spi: number): number {
  return Math.floor(getEffectiveSPI(spi) / 2);
}
