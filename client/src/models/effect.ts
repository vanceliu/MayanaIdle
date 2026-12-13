/** 綠色藥水／強化綠色藥水的攻速加成%（`30-items.md` § 30.4） */
export const SPEED_POTION_ATTACK_SPEED_PERCENT = 33;

export interface StatModifier {
  stat: string;
  value: number;
  isPercent: boolean;
}

export interface DotEffect {
  damage: number;
  element: string;
  interval: number;
  totalDuration: number;
}

/** 持續回復（heal over time），與 DotEffect 對稱 */
export interface HotEffect {
  amount: number;
  interval: number;
}

/** 沒有時間限制的效果的 `duration`（由觸發條件移除，例：星盤影返命中後消失）；狀態列不顯示倒數 */
export const UNTIMED_EFFECT_MS = Number.MAX_SAFE_INTEGER;

export interface ActiveEffect {
  id: string;
  sourceSkillId: string;
  sourceSkillName: string;
  category: string;
  type: 'buff' | 'debuff';
  target: 'player' | 'monster';
  targetIdx?: number;
  targetMonsterId?: string;

  modifiers?: StatModifier[];
  dot?: DotEffect;
  hot?: HotEffect;
  stun?: boolean;
  /** 定身：怪物不移動，攻擊照常（`24-buff-debuff.md` § 24.5.1b） */
  root?: boolean;
  /** 剩餘絕對迴避次數（煙霧彈），歸 0 即移除 */
  evadeCharges?: number;
  /** 無敵：完全免疫傷害（絕對屏障） */
  invincible?: boolean;
  /** 免疫所有負面狀態（§ 23.6 神聖領域） */
  immuneDebuff?: boolean;
  /** 護盾剩餘可吸收量（會隨受擊遞減，歸零時效果消失） */
  shieldRemaining?: number;
  /** 護盾被打破時對自身周圍的怪造成傷害（星盤聖光反擊）：技能攻擊力、半徑、元素 */
  shieldBreakBurst?: { power: number; radius: number; element: string };
  special?: string;

  startTime: number;
  duration: number;

  tags: string[];
  name: string;
  description: string;
}
