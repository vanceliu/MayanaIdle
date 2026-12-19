/**
 * 星盤節點的型別、命星規則與技能線效果（`56-star-chart.md` § 56.3～§ 56.5）；盤面（`starBoardV2.ts`）與配點（`starChart.ts`）共用。
 */
import type { ClassName } from './character';
import type { ClassSkillDef } from './classSkills';

export type StarNodeKind = 'start' | 'point' | 'constellation' | 'keystone';
/** 命星的規則效果（不是數值，不加總） */
export type StarFlag = 'bloodPact' | 'manaBurn';

/** 可加總的效果；同 key 相加（§ 56.4） */
export interface StarEffect {
  key: string;
  label: string;
  value: number;
  unit: '' | '%';
  /** 取代「名稱 數值」的顯示文字 */
  text?: string;
}

export interface StarNode {
  id: string;
  name: string;
  kind: StarNodeKind;
  x: number;
  y: number;
  effects: StarEffect[];
  flags?: StarFlag[];
  /** true：星點也顯示名稱；false：星座、命星也不顯示名稱（只在 tooltip） */
  showLabel?: boolean;
  /** 起點與職業魔法節點所屬職業 */
  classId?: ClassName;
  /** 角色等級門檻（職業魔法的生效節點，§ 56.5） */
  requiredLevel?: number;
}

/** 最大 MP%／怒氣獲得% 合併效果的通用名稱；依職業顯示見 `starDisplay.ts` 的 `starTextForClass` */
export const STAR_MP_OR_RAGE_LABEL = '最大 MP／怒氣獲得';

export const STAR_FLAG_LABEL: Record<StarFlag, string> = {
  bloodPact: '技能耗魔改扣等量 HP',
  manaBurn: '技能耗魔 +30%',
};

/** 冷卻依等級 I／II／III 逐招指定的技能，ms（§ 56.5） */
export const STAR_COOLDOWN_BY_LEVEL: Readonly<Record<string, readonly number[]>> = {
  rend: [20000, 14000, 8000],
  'blood-curse': [20000, 16000, 12000],
  'precise-shot': [20000, 10000, 3000],
  'fire-arrow': [20000, 10000, 3000],
  'hawk-eye': [20000, 10000, 3000],
};

const seconds = (ms: number) => `${ms / 1000}s`;
/** 技能線第 k 個節點的效果：0＝生效，1、2＝等級 +1（等級含冷卻，§ 56.5） */
export function skillLineEffect(skill: ClassSkillDef, k: number): StarEffect {
  const { id, name } = skill;
  if (k === 0) return { key: `skill:${id}:learn`, label: `${name} 生效`, value: 1, unit: '', text: `學會 ${name}` };
  const level: StarEffect = { key: `skill:${id}:level`, label: `${name} 等級`, value: 1, unit: '' };
  const steps = STAR_COOLDOWN_BY_LEVEL[id];
  if (steps) return { ...level, text: `${name} 等級 +1、冷卻 ${seconds(steps[k - 1])} → ${seconds(steps[k])}` };
  return { ...level, text: skill.skill.cooldown > 0 ? `${name} 等級 +1、冷卻 −10%` : `${name} 等級 +1` };
}
