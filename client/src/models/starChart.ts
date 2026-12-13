/**
 * 星盤（`56-star-chart.md`）：點數、配點／退點與效果加總；盤面為 `starBoardV2.ts`（共通盤＋六職業小盤）。
 *
 * 純資料與純函式；角色上只存已點節點 id，效果一律由這裡即時算出。
 * 座標：原點為盤面中心，角度 0° 朝上、順時針（§ 56.6）。
 */
import type { ClassName } from './character';
import { CLASS_SKILLS, findLearnedSameTierClassSkill, type ClassSkillDef } from './classSkills';
import { STAR_V2_CLASSES, buildClassStarBoard, buildCommonStarBoard, mergeStarBoards } from './starBoardV2';
import type { StarEffect, StarFlag, StarNode } from './starNode';
import { starSkillLineOf } from './starExtension';

export { STAR_COOLDOWN_BY_LEVEL, STAR_FLAG_LABEL, skillLineEffect } from './starNode';
export type { StarEffect, StarFlag, StarNode, StarNodeKind } from './starNode';

/** 職業起點相鄰順序（順時針，§ 56.6） */
export const STAR_CLASS_ORDER: readonly ClassName[] = STAR_V2_CLASSES;

/** 星盤開放等級；Lv N 共 N − 9 點，開放那一點固定點在起點（§ 56.1） */
export const STAR_CHART_UNLOCK_LEVEL = 10;
/** 命星同時最多點幾顆（§ 56.6） */
export const KEYSTONE_CAP = 3;
/** 技能等級上限（§ 56.5） */
export const STAR_SKILL_LEVEL_CAP = 3;

export const starPoints = (level: number): number => Math.max(0, level - STAR_CHART_UNLOCK_LEVEL + 1);
/** 洗點費用：每退一點＝角色等級 × 1000 金幣（§ 56.7） */
export const starRefundCostPerPoint = (level: number): number => level * 1000;
export const starStartNodeId = (cls: ClassName): string => `${cls}-start`;

/** 盤面資料：節點與連線 */
export interface StarBoardData {
  nodes: readonly StarNode[];
  edges: readonly (readonly [string, string])[];
}

/** 顯示用：共通盤與各職業小盤（節點 id 與整份盤面相同） */
export const STAR_COMMON_BOARD: StarBoardData = buildCommonStarBoard();
export const STAR_CLASS_BOARDS: Readonly<Record<ClassName, StarBoardData>> =
  Object.fromEntries(STAR_CLASS_ORDER.map(c => [c, buildClassStarBoard(c)])) as unknown as Record<ClassName, StarBoardData>;
const BUILT = mergeStarBoards([STAR_COMMON_BOARD, ...STAR_CLASS_ORDER.map(c => STAR_CLASS_BOARDS[c])]);
/** 整份盤面（共通盤＋六職業小盤；各職業起點為兩盤共用的同一個節點） */
export const STAR_NODES: readonly StarNode[] = BUILT.nodes;
export const STAR_EDGES: readonly (readonly [string, string])[] = BUILT.edges;
export const STAR_NODE_BY_ID: ReadonlyMap<string, StarNode> = new Map(STAR_NODES.map(n => [n.id, n]));

interface StarGraph extends StarBoardData {
  byId: ReadonlyMap<string, StarNode>;
  adj: ReadonlyMap<string, readonly string[]>;
}
function graphOf(board: StarBoardData, byId?: ReadonlyMap<string, StarNode>): StarGraph {
  const adj = new Map<string, string[]>(board.nodes.map(n => [n.id, []]));
  for (const [a, b] of board.edges) {
    adj.get(a)?.push(b);
    adj.get(b)?.push(a);
  }
  return { ...board, byId: byId ?? new Map(board.nodes.map(n => [n.id, n])), adj };
}
const CURRENT_GRAPH = graphOf({ nodes: STAR_NODES, edges: STAR_EDGES }, STAR_NODE_BY_ID);
/** 配點判定、路徑、效果加總共用的盤面；預設為現行盤面 */
let active: StarGraph = CURRENT_GRAPH;

/** 目前使用中的盤面 */
export const activeStarBoard = (): StarBoardData => active;
/** 使用中盤面的節點 */
export const starNodeById = (id: string): StarNode | undefined => active.byId.get(id);

/** 由 id 往外可走的相鄰節點：命星是終點，不能經命星走到其他節點（§ 56.2） */
export function starNeighbors(id: string): readonly string[] {
  return active.byId.get(id)?.kind === 'keystone' ? [] : active.adj.get(id) ?? [];
}

/** 角色等級未達節點門檻（§ 56.5） */
export const isStarNodeLevelLocked = (id: string, level: number): boolean =>
  (active.byId.get(id)?.requiredLevel ?? 0) > level;

/** 本職業職業魔法的生效節點對應的技能；其他節點回 undefined */
function learnedSkillOf(id: string, cls: ClassName): ClassSkillDef | undefined {
  const node = active.byId.get(id);
  if (!node || node.classId !== cls) return undefined;
  const key = node.effects.find(e => e.key.endsWith(':learn'))?.key;
  return key ? CLASS_SKILLS.find(d => d.className === cls && key === `skill:${d.id}:learn`) : undefined;
}

/** 已點節點走的技能線：職業盤節點 → 該招 → 原支／分支 */
function chosenLines(ids: Iterable<string>): Map<string, string> {
  const lines = new Map<string, string>();
  for (const id of ids) {
    const l = starSkillLineOf(id);
    if (l && !lines.has(l.skill)) lines.set(l.skill, l.line);
  }
  return lines;
}
/** 同一招只能走一條線（`56-star-chart.md` § 56.5「技能延伸」） */
function lineBlocked(id: string, lines: ReadonlyMap<string, string>): boolean {
  const l = starSkillLineOf(id);
  return !!l && lines.has(l.skill) && lines.get(l.skill) !== l.line;
}

/** 從已點集合到 target 的最短路徑（不含已點節點），不經等級未達門檻的節點；不可達回 null */
export function starPathTo(target: string, allocated: ReadonlySet<string>, level = Number.POSITIVE_INFINITY): string[] | null {
  if (allocated.has(target)) return [];
  const lines = chosenLines(allocated);
  const prev = new Map<string, string | null>();
  const queue: string[] = [];
  for (const id of allocated) {
    prev.set(id, null);
    queue.push(id);
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === target) break;
    for (const nb of starNeighbors(cur)) {
      if (prev.has(nb) || isStarNodeLevelLocked(nb, level) || lineBlocked(nb, lines)) continue;
      prev.set(nb, cur);
      queue.push(nb);
    }
  }
  if (!prev.has(target)) return null;
  const path: string[] = [];
  for (let cur: string | null = target; cur !== null && !allocated.has(cur); cur = prev.get(cur) ?? null) {
    path.unshift(cur);
  }
  return path;
}

/** 退掉 target 後，連同與起點斷開的節點一起移除的清單（含 target） */
export function starRefundSet(target: string, allocated: ReadonlySet<string>, cls: ClassName): string[] {
  const start = starStartNodeId(cls);
  const kept = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nb of starNeighbors(cur)) {
      if (nb === target || kept.has(nb) || !allocated.has(nb)) continue;
      kept.add(nb);
      queue.push(nb);
    }
  }
  return [...allocated].filter(id => !kept.has(id));
}

/**
 * 存檔讀回的已點清單整理成合法狀態：未開放為空；開放後必含起點；
 * 丟掉不存在、與起點不相連、等級未達門檻、與已學同級職業魔法衝突（`23-class-magic.md` § 23.1）、同一招的第二條線的節點；
 * 超出點數時依離起點的 BFS 順序截斷（截完仍相連）。
 */
export function normalizeStarAllocation(allocated: readonly string[], cls: ClassName, level: number): string[] {
  if (level < STAR_CHART_UNLOCK_LEVEL) return [];
  const start = starStartNodeId(cls);
  const wanted = new Set(allocated);
  const result = [start];
  const kept = new Set(result);
  let keystones = 0;
  const learned: string[] = [];
  const lines = new Map<string, string>();
  for (let i = 0; i < result.length; i++) {
    for (const nb of starNeighbors(result[i])) {
      if (kept.has(nb) || !wanted.has(nb) || isStarNodeLevelLocked(nb, level) || lineBlocked(nb, lines)) continue;
      const line = starSkillLineOf(nb);
      if (line) lines.set(line.skill, line.line);
      const skill = learnedSkillOf(nb, cls);
      if (skill) {
        if (findLearnedSameTierClassSkill(skill, learned)) continue;
        learned.push(skill.id);
      }
      if (active.byId.get(nb)?.kind === 'keystone') {
        if (keystones >= KEYSTONE_CAP) continue;
        keystones++;
      }
      kept.add(nb);
      result.push(nb);
    }
  }
  return result.slice(0, starPoints(level));
}

/** 未點點數（底部面板列星盤按鈕的徽章）：`starChart` 在讀檔、升級時已正規化 */
export function unspentStarPoints(c: { level: number; starChart?: readonly string[] }): number {
  if (c.level < STAR_CHART_UNLOCK_LEVEL) return 0;
  return Math.max(0, starPoints(c.level) - (c.starChart?.length ?? 0));
}

export type StarApplyError = 'shape' | 'invalid' | 'points' | 'keystones';

/** 已點的命星顆數 */
export const countKeystones = (ids: Iterable<string>): number =>
  [...ids].filter(id => active.byId.get(id)?.kind === 'keystone').length;

/** 點下路徑後命星是否超過上限 */
export const exceedsKeystoneCap = (path: readonly string[], allocated: ReadonlySet<string>): boolean =>
  countKeystones(allocated) + countKeystones(path) > KEYSTONE_CAP;

/**
 * 一次套用整份配點（§ 56.7 草稿確認）：目標必須是合法狀態（含起點、只有存在且與起點相連的節點、不超過點數）。
 * `refunded`＝原本已點、目標裡沒有的節點數，即要付洗點費的點數。
 */
export function planStarChart(
  current: readonly string[], target: unknown, cls: ClassName, level: number,
): { allocated: string[]; refunded: number } | { error: StarApplyError } {
  if (!Array.isArray(target) || target.length > active.nodes.length || !target.every(id => typeof id === 'string')) return { error: 'shape' };
  const wanted = new Set(target as string[]);
  const allocated = normalizeStarAllocation([...wanted], cls, level);
  if (allocated.length !== wanted.size || allocated.some(id => !wanted.has(id))) {
    if (countKeystones(wanted) > KEYSTONE_CAP) return { error: 'keystones' };
    return { error: wanted.size > starPoints(level) ? 'points' : 'invalid' };
  }
  const before = normalizeStarAllocation(current, cls, level);
  return { allocated, refunded: before.filter(id => !wanted.has(id)).length };
}

/** 職業魔法節點只對本職業生效（§ 56.4） */
export function isStarEffectActive(e: StarEffect, node: StarNode, cls: ClassName): boolean {
  return !e.key.startsWith('skill:') || node.classId === cls;
}

/** 已點節點的生效效果加總（同 key 相加）與命星規則 */
export function sumStarEffects(
  allocated: Iterable<string>, cls: ClassName,
): { totals: Map<string, number>; flags: Set<StarFlag> } {
  const totals = new Map<string, number>();
  const flags = new Set<StarFlag>();
  for (const id of allocated) {
    const node = active.byId.get(id);
    if (!node) continue;
    node.flags?.forEach(f => flags.add(f));
    for (const e of node.effects) {
      if (!isStarEffectActive(e, node, cls)) continue;
      totals.set(e.key, (totals.get(e.key) ?? 0) + e.value);
    }
  }
  return { totals, flags };
}

let TOTALS_CACHE = new WeakMap<readonly string[], { cls: ClassName; result: ReturnType<typeof sumStarEffects> }>();

/** 換用其他盤面；傳 null 回到現行盤面 */
export function setActiveStarBoard(board: StarBoardData | null): void {
  active = board ? graphOf(board) : CURRENT_GRAPH;
  TOTALS_CACHE = new WeakMap();
}

/** `sumStarEffects` 的快取版：以角色上的已點陣列為鍵（陣列不可就地修改） */
export function starTotalsOf(allocated: readonly string[] | undefined, cls: ClassName): ReturnType<typeof sumStarEffects> {
  if (!allocated) return sumStarEffects([], cls);
  const hit = TOTALS_CACHE.get(allocated);
  if (hit && hit.cls === cls) return hit.result;
  const result = sumStarEffects(allocated, cls);
  TOTALS_CACHE.set(allocated, { cls, result });
  return result;
}

/** 星盤上已生效（學會）的本職業職業魔法 id（§ 56.4） */
export function starLearnedClassSkillIds(allocated: readonly string[] | undefined, cls: ClassName): string[] {
  const { totals } = starTotalsOf(allocated, cls);
  return CLASS_SKILLS.filter(d => d.className === cls && totals.has(`skill:${d.id}:learn`)).map(d => d.id);
}

/** 職業技能等級（I～III）：學會為 I，每個等級節點 +1 */
export function starSkillLevel(totals: ReadonlyMap<string, number>, skillId: string): number {
  return Math.min(1 + (totals.get(`skill:${skillId}:level`) ?? 0), STAR_SKILL_LEVEL_CAP);
}

