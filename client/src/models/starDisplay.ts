/**
 * 星盤的顯示用資料（`56-star-chart.md`）：效果文字、節點半徑與配色、加成合計。
 * 遊戲星盤面板與管理介面角色查詢（`97-selfhosted-server.md` § 97.8）共用；不含 React。
 */
import {
  STAR_FLAG_LABEL, STAR_NODE_BY_ID, STAR_SKILL_LEVEL_CAP,
  isStarEffectActive, type StarEffect, type StarNode,
} from './starChart';
import type { ClassName } from './character';

export const STAR_NODE_RADIUS: Record<StarNode['kind'], number> = {
  start: 16, point: 7, constellation: 12, keystone: 16,
};

export const STAR_ROMAN = ['I', 'II', 'III'] as const;

export const formatStarEffect = (e: Pick<StarEffect, 'value' | 'unit'>) => `${e.value > 0 ? '+' : ''}${e.value}${e.unit}`;
export const starEffectText = (e: StarEffect) => e.text ?? `${e.label} ${formatStarEffect(e)}`;

/** 節點顏色依屬性效果：單一屬性為該色，兩種屬性左右各半，其餘白色（§ 56.6） */
const ATTR_COLOR_KEYS = ['str', 'agi', 'int', 'spi', 'vit'];
export function starNodeAttrs(n: StarNode): string[] {
  if (n.kind === 'keystone') return [];
  const attrs = n.effects.map(e => e.key.replace(/^attr:/, '').toLowerCase()).filter(k => ATTR_COLOR_KEYS.includes(k));
  return [...new Set(attrs)].slice(0, 2);
}
export const starMixId = ([a, b]: string[]) => `star-mix-${a}-${b}`;
export function starNodeFill(n: StarNode): string {
  const attrs = starNodeAttrs(n);
  if (attrs.length === 2) return `url(#${starMixId(attrs)})`;
  return `var(--star-${attrs[0] ?? 'other'})`;
}
/** 盤面用到的雙屬性漸層 */
export const starMixPairs = (nodes: readonly StarNode[]): string[][] =>
  [...new Map(nodes.map(starNodeAttrs).filter(a => a.length === 2).map(a => [starMixId(a), a])).values()];

export interface StarSummaryRow { key: string; label: string; value: number; unit: StarEffect['unit']; effective: boolean }

export interface StarSummary {
  attrs: StarSummaryRow[];
  stats: StarSummaryRow[];
  skills: StarSummaryRow[];
  keystones: { name: string; flags: string[] }[];
}

/** 職業魔法一招一列：生效列帶上同招等級節點數，等級列併入（§ 56.5） */
function mergeSkillLevels(rows: Map<string, StarSummaryRow>) {
  for (const [key, row] of rows) {
    const m = /^skill:(.+):learn\|(true|false)$/.exec(key);
    if (!m) continue;
    const levelKey = `skill:${m[1]}:level|${m[2]}`;
    row.value = Math.min(1 + (rows.get(levelKey)?.value ?? 0), STAR_SKILL_LEVEL_CAP);
    rows.delete(levelKey);
  }
}

/** 已點節點的加成合計：同 key 相加，生效與不生效分列（§ 56.4） */
export function summarizeStarChart(allocated: Iterable<string>, classId: ClassName): StarSummary {
  const rows = new Map<string, StarSummaryRow>();
  const keystones: StarSummary['keystones'] = [];
  for (const id of allocated) {
    const node = STAR_NODE_BY_ID.get(id);
    if (!node) continue;
    if (node.kind === 'keystone') keystones.push({ name: node.name, flags: (node.flags ?? []).map(f => STAR_FLAG_LABEL[f]) });
    for (const e of node.effects) {
      const effective = isStarEffectActive(e, node, classId);
      const key = `${e.key}|${effective}`;
      const row = rows.get(key);
      if (row) row.value += e.value;
      else rows.set(key, { key, label: e.label, value: e.value, unit: e.unit, effective });
    }
  }
  mergeSkillLevels(rows);
  const all = [...rows.values()];
  return {
    attrs: all.filter(r => r.key.startsWith('attr:')),
    stats: all.filter(r => !/^(attr|skill|magic):/.test(r.key)),
    skills: all.filter(r => /^(skill|magic):/.test(r.key)),
    keystones,
  };
}

/** 技能列的名稱與數值：學會的職業魔法為 `名稱(II)`，其餘為 `名稱 數值`（§ 56.5） */
export function starSkillRowParts(r: StarSummaryRow): { label: string; value: string; bracket: boolean } {
  if (/^skill:.+:learn\|/.test(r.key)) {
    return { label: r.label.replace(/ 生效$/, ''), value: STAR_ROMAN[r.value - 1], bracket: true };
  }
  return { label: r.label, value: formatStarEffect(r), bracket: false };
}
