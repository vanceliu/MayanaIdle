/**
 * 模擬角色的星盤配點（`44-dps-prediction.md` § 44.2）。
 *
 *  1. 起點
 *  2. 依目標順序把職業技能整串點滿（生效 → 等級 → 等級，即等級 III；點數不足時停在半串）
 *  3. 剩餘點數貪婪分配：每次選「路徑上效果分數總和 ÷ 路徑點數」最高的節點（`restarts` > 1 時換起手多跑幾次取總分最高）
 *
 * 分數：輸出%（物理職業攻擊力%、法系魔法攻擊%）每 1% 得 1；主攻屬性每點 1；最大 HP% 每 1% 得 `hpWeight`（預設 0.5）；其餘 0（命星不點）。
 */
import {
  activeStarBoard, starPoints, starStartNodeId, normalizeStarAllocation,
  type StarNode,
} from '../src/models/starChart';
import type { Attributes, ClassName } from '../src/models/character';
import { starSkillLineOf, type StarSkillLine } from '../src/models/starExtension';

/**
 * `attack-first`（預設）與 `skills-first`：輪替攻擊職業技能 → 輪替 buff → 其餘職業技能（兩者相同）；
 * `sustain-first`：續航類職業技能（回魔、回血、護盾、減傷）→ 其餘同 `attack-first`；
 * `stats-first`：不設目標，全部貪婪
 */
export type StarPolicy = 'attack-first' | 'skills-first' | 'stats-first' | 'sustain-first' | AnalysisPolicy;

/** 分析用：`none` 只有起點；其餘只對單一類節點計分（其他類節點只當路徑），點完該類就停 */
export type AnalysisPolicy = 'none' | 'attr-only' | 'offense-only' | 'skills-only';

const ANALYSIS_SCORE: Record<AnalysisPolicy, (key: string, input: StarPlanInput) => number> = {
  none: () => 0,
  'attr-only': (key, i) => (key === `attr:${i.mainStat}` ? 1 : 0),
  'offense-only': (key, i) => (key === i.offenseKey ? 1 : 0),
  'skills-only': (key, i) => (i.targets.some(t => (key === `skill:${t.skill}:learn` || key === `skill:${t.skill}:level`)) ? 1 : 0),
};

export type StarTarget = { skill: string; group: 'attack' | 'buff' | 'other'; sustain?: boolean };

export interface StarPlanInput {
  className: ClassName;
  level: number;
  /** 職業技能（已依優先順序） */
  targets: StarTarget[];
  mainStat: keyof Attributes;
  offenseKey: 'atkPct' | 'matkPct';
  policy?: StarPolicy;
  /** 配點用的盤面；省略為使用中盤面（平衡調校頁傳入候選盤面） */
  board?: { nodes: readonly StarNode[]; edges: readonly (readonly [string, string])[] };
  /** 點數；省略為 `starPoints(level)` */
  points?: number;
  /** 先點到的節點（例：戰士雙持），依序走最短路徑 */
  required?: string[];
  /** 職業技能走哪條線（原支 `o`、分支 `branch`、戰士怒氣分支 `rage`）；省略為原支 */
  line?: StarSkillLine;
  /** 最大 HP% 每 1% 的分數；省略為 0.5 */
  hpWeight?: number;
  /** 貪婪配點的起手候選數：依序以前 N 個最佳路徑起手各跑一次，取總分最高；省略為 1 */
  restarts?: number;
}

interface StarGraph {
  byId: ReadonlyMap<string, StarNode>;
  nodes: readonly StarNode[];
  neighbors: (id: string) => readonly string[];
}

/** 命星是終點（§ 56.2），與 `starNeighbors` 同一條規則；省略盤面為使用中盤面（`activeStarBoard`） */
function graphOf(board: StarPlanInput['board'] = activeStarBoard()): StarGraph {
  const byId = new Map(board.nodes.map(n => [n.id, n]));
  const adj = new Map<string, string[]>(board.nodes.map(n => [n.id, []]));
  for (const [a, b] of board.edges) { adj.get(a)?.push(b); adj.get(b)?.push(a); }
  return { byId, nodes: board.nodes, neighbors: id => (byId.get(id)?.kind === 'keystone' ? [] : adj.get(id) ?? []) };
}


/** 從已點集合出發的 BFS：每個未點節點的最短路徑（不含已點節點），不經等級未達門檻的節點 */
function pathsFrom(graph: StarGraph, allocated: ReadonlySet<string>, level: number): Map<string, string[]> {
  const prev = new Map<string, string | null>();
  const queue: string[] = [];
  for (const id of allocated) { prev.set(id, null); queue.push(id); }
  for (let i = 0; i < queue.length; i++) {
    for (const nb of graph.neighbors(queue[i])) {
      if (prev.has(nb) || (graph.byId.get(nb)?.requiredLevel ?? 0) > level) continue;
      prev.set(nb, queue[i]);
      queue.push(nb);
    }
  }
  const out = new Map<string, string[]>();
  for (const id of prev.keys()) {
    if (allocated.has(id)) continue;
    const path: string[] = [];
    for (let cur: string | null = id; cur !== null && !allocated.has(cur); cur = prev.get(cur) ?? null) path.unshift(cur);
    out.set(id, path);
  }
  return out;
}

/** 目標的終點節點：職業技能取指定線的最外側 */
function targetNode(graph: StarGraph, className: ClassName, t: StarTarget, line: StarSkillLine): StarNode | null {
  const prefix = `skill:${t.skill}:`;
  const nodes = graph.nodes
    .filter(n => n.classId === className && n.effects.some(e => e.key.startsWith(prefix)))
    .filter(n => (starSkillLineOf(n.id)?.line ?? line) === line)
    .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  return nodes[nodes.length - 1] ?? null;
}

function orderedTargets(targets: StarTarget[], policy: StarPolicy): StarTarget[] {
  if (policy !== 'attack-first' && policy !== 'skills-first' && policy !== 'sustain-first') return [];
  const rank = (t: StarTarget) => (policy === 'sustain-first' && t.sustain ? -1 : { attack: 0, buff: 1, other: 2 }[t.group]);
  return targets.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map(x => x.t);
}

function nodeScore(node: StarNode, input: StarPlanInput): number {
  if (node.kind === 'keystone') return 0;
  const analysis = ANALYSIS_SCORE[input.policy as AnalysisPolicy];
  if (analysis) return node.effects.reduce((sum, e) => sum + analysis(e.key, input) * Math.abs(e.value), 0);
  let s = 0;
  for (const e of node.effects) {
    if (e.key === input.offenseKey) s += e.value;
    else if (e.key === `attr:${input.mainStat}`) s += e.value;
    else if (e.key === 'hpPct') s += e.value * (input.hpWeight ?? 0.5);
    else if (e.key === 'cdrPct') s += e.value;
  }
  return s;
}

export function simStarChart(input: StarPlanInput): string[] {
  const { className, level } = input;
  const graph = graphOf(input.board);
  const budget = input.points ?? starPoints(level);
  if (budget <= 0) return [];
  const allocated = new Set([starStartNodeId(className)]);
  const left = () => budget - allocated.size;

  for (const id of input.required ?? []) {
    const path = pathsFrom(graph, allocated, level).get(id) ?? [];
    for (const n of path.slice(0, Math.max(0, left()))) allocated.add(n);
  }

  for (const t of orderedTargets(input.targets, input.policy ?? 'attack-first')) {
    const end = targetNode(graph, className, t, input.line ?? 'o');
    if (!end) continue;
    const path = pathsFrom(graph, allocated, level).get(end.id) ?? [];
    for (const n of path.slice(0, Math.max(0, left()))) allocated.add(n);
    if (left() <= 0) break;
  }

  const candidates = (set: Set<string>) => {
    const out: { path: string[]; rate: number }[] = [];
    for (const path of pathsFrom(graph, set, level).values()) {
      if (path.length === 0 || path.length > budget - set.size) continue;
      const score = path.reduce((s, id) => s + nodeScore(graph.byId.get(id)!, input), 0);
      if (score > 0) out.push({ path, rate: score / path.length });
    }
    return out.sort((a, z) => z.rate - a.rate || a.path.length - z.path.length);
  };
  const fill = (set: Set<string>) => {
    for (let best = candidates(set)[0]; best && budget - set.size > 0; best = candidates(set)[0]) for (const id of best.path) set.add(id);
    return set;
  };
  const total = (set: Set<string>) => [...set].reduce((s, id) => s + nodeScore(graph.byId.get(id)!, input), 0);
  let result = fill(new Set(allocated));
  for (const first of candidates(allocated).slice(1, input.restarts ?? 1)) {
    const trial = fill(new Set([...allocated, ...first.path]));
    if (total(trial) > total(result)) result = trial;
  }
  allocated.clear();
  for (const id of result) allocated.add(id);
  return input.board || input.points !== undefined ? [...allocated] : normalizeStarAllocation([...allocated], className, level);
}
