/**
 * 星盤平衡調校頁（`star-balance.html`）：調盤面產生參數，比較候選盤面與 Season 1 在同等級的星盤加總。
 * 盤面取自遊戲的 `buildStarChart()`，配點取自模擬腳本的 `simStarChart()`（`44-dps-prediction.md` § 44.2）。
 */
import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StarChartBoard } from '../src/components/StarChartBoard';
import {
  DEFAULT_STAR_BOARD_OPTIONS, STAR_CLASS_ORDER, buildStarChart, starStartNodeId,
  type StarBoardOptions, type StarNode,
} from '../src/models/starChart';
import { CLASS_SKILLS } from '../src/models/classSkills';
import { CLASS_NAMES_ZH, type ClassName } from '../src/models/character';
import { simStarChart, type StarPolicy } from '../scripts/starAllocation.mts';
import SEASON1_STAR_BOARD from '../../server/src/db/starBoards/season1.json';

type Board = { nodes: readonly StarNode[]; edges: readonly (readonly [string, string])[] };

const SEASON1 = SEASON1_STAR_BOARD as unknown as Board;
const MAIN: Record<ClassName, 'STR' | 'AGI' | 'INT'> = { knight: 'STR', thief: 'STR', elf: 'AGI', elementalist: 'INT', priest: 'INT' };
const isCaster = (c: ClassName) => c === 'elementalist' || c === 'priest';
/** 星點當量：屬性 1、百分比 1%、迴避值 50 */
const UNIT: Record<string, number> = { evasion: 50 };
const POLICIES: StarPolicy[] = ['attack-first', 'stats-first'];
const POLICY_LABEL: Record<string, string> = { 'attack-first': '技能優先', 'stats-first': '純數值' };

interface Totals { points: number; equiv: number; main: number; offense: number; hp: number; chart: string[] }

function allocate(board: Board, cls: ClassName, level: number, points: number, policy: StarPolicy): Totals {
  const targets = CLASS_SKILLS.filter(s => s.className === cls)
    .sort((a, b) => (b.skill.power ?? 0) - (a.skill.power ?? 0))
    .map(s => ({ skill: s.id, group: (s.skill.type === 'attack' ? 'attack' : 'buff') as 'attack' | 'buff' }));
  const chart = simStarChart({
    className: cls, level, targets, mainStat: MAIN[cls], offenseKey: isCaster(cls) ? 'matkPct' : 'atkPct',
    policy, board, points,
  });
  const byId = new Map(board.nodes.map(n => [n.id, n]));
  const sum = new Map<string, number>();
  for (const id of chart) for (const e of byId.get(id)?.effects ?? []) {
    if (!e.key.startsWith('skill:')) sum.set(e.key, (sum.get(e.key) ?? 0) + e.value);
  }
  let equiv = 0;
  for (const [k, v] of sum) equiv += v / (UNIT[k] ?? 1);
  return {
    points: chart.length, equiv: Math.round(equiv * 10) / 10, chart,
    main: sum.get(`attr:${MAIN[cls]}`) ?? 0, offense: sum.get(isCaster(cls) ? 'matkPct' : 'atkPct') ?? 0, hp: sum.get('hpPct') ?? 0,
  };
}

/** 掃參數後最接近基準的候選：交界加點、職業區路徑拉長，插入的星點無效果 */
const CANDIDATE_A: StarBoardOptions = {
  outerBridgeExtra: 4, midBridgeExtra: 2, innerRingExtra: 1, stretch: 2, constellationScale: 1, connectorEffect: 'none',
};

type NumericOption = Exclude<keyof StarBoardOptions, 'connectorEffect'>;
const SLIDERS: { key: NumericOption; label: string; min: number; max: number; step: number }[] = [
  { key: 'outerBridgeExtra', label: '外側交界每側加點', min: 0, max: 4, step: 1 },
  { key: 'midBridgeExtra', label: '中環交界兩端加點', min: 0, max: 4, step: 1 },
  { key: 'innerRingExtra', label: '內環間隔加點', min: 0, max: 3, step: 1 },
  { key: 'stretch', label: '職業區路徑每段加點', min: 0, max: 3, step: 1 },
  { key: 'constellationScale', label: '星座數值倍率', min: 0.5, max: 1, step: 0.5 },
];

function Diff({ base, value }: { base: number; value: number }) {
  if (base === 0) return <>{value}</>;
  const pct = Math.round(((value - base) / base) * 1000) / 10;
  return <>{value} <span className={pct > 0 ? 'demo-up' : pct < 0 ? 'demo-down' : ''}>({pct > 0 ? '+' : ''}{pct}%)</span></>;
}

function StarBalanceDemo() {
  const [opts, setOpts] = useState<StarBoardOptions>(CANDIDATE_A);
  const [level, setLevel] = useState(100);
  const [picked, setPicked] = useState<{ cls: ClassName; policy: StarPolicy }>({ cls: 'knight', policy: 'attack-first' });
  const board = useMemo(() => buildStarChart(opts), [opts]);
  const rows = useMemo(() => STAR_CLASS_ORDER.flatMap(cls => POLICIES.map(policy => ({
    cls, policy,
    base: allocate(SEASON1, cls, level, Math.max(0, level - 29), policy),
    next: allocate(board, cls, level, level, policy),
  }))), [board, level]);
  const pickedRow = rows.find(r => r.cls === picked.cls && r.policy === picked.policy)!;
  const exported = JSON.stringify(opts);

  return (
    <>
      <h1 className="demo-title">星盤平衡調校（1.0.0）</h1>
      <p className="demo-note">
        基準：Season 1 凍結盤面，Lv N 共 N − 29 點。候選：Lv N 共 N 點（Lv1 起點自動）。配點用模擬腳本的貪婪配點：技能優先＝先點滿本職業 7 條技能線；純數值＝只點數值。<br />
        星點當量：屬性 1、百分比 1%、迴避值 50 各算 1；命星不計入配點。點表格列切換盤面上顯示的配點。
      </p>
      <div className="demo-layout">
        <div className="demo-side">
          <h2 className="demo-h">盤面參數</h2>
          <div className="demo-controls">
            {SLIDERS.map(s => (
              <label key={s.key} style={{ display: 'contents' }}>
                <span>{s.label}</span>
                <input
                  type="range" min={s.min} max={s.max} step={s.step} value={opts[s.key]}
                  onChange={e => setOpts(o => ({ ...o, [s.key]: Number(e.target.value) }))}
                />
                <strong>{opts[s.key]}</strong>
              </label>
            ))}
            <label style={{ display: 'contents' }}>
              <span>插入的星點</span>
              <select value={opts.connectorEffect} onChange={e => setOpts(o => ({ ...o, connectorEffect: e.target.value as StarBoardOptions['connectorEffect'] }))}>
                <option value="none">無效果（過路星點）</option>
                <option value="utility">HP%／MP%／防禦% 輪替</option>
              </select>
              <span />
            </label>
            <label style={{ display: 'contents' }}>
              <span>角色等級</span>
              <input type="range" min={30} max={120} step={10} value={level} onChange={e => setLevel(Number(e.target.value))} />
              <strong>{level}</strong>
            </label>
          </div>
          <p className="demo-note" style={{ marginTop: 8 }}>
            節點數：Season 1 {SEASON1.nodes.length} → 候選 {board.nodes.length}
          </p>
          <div className="demo-actions">
            <button className="btn-secondary" onClick={() => setOpts(CANDIDATE_A)}>候選 A</button>
            <button className="btn-secondary" onClick={() => setOpts(DEFAULT_STAR_BOARD_OPTIONS)}>遊戲現行盤面</button>
            <button className="btn-secondary" onClick={() => void navigator.clipboard?.writeText(exported)}>匯出參數</button>
          </div>
          <textarea className="demo-export" readOnly rows={2} value={exported} />

          <h2 className="demo-h">Lv{level} 星盤加總（Season 1 → 候選）</h2>
          <table className="demo-table">
            <thead>
              <tr><th>職業／配法</th><th>點數</th><th>星點當量</th><th>主屬性</th><th>輸出%</th><th>HP%</th></tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr
                  key={`${r.cls}-${r.policy}`}
                  className={`demo-row-btn${r.cls === picked.cls && r.policy === picked.policy ? ' is-picked' : ''}`}
                  onClick={() => setPicked({ cls: r.cls, policy: r.policy })}
                >
                  <td>{CLASS_NAMES_ZH[r.cls]}・{POLICY_LABEL[r.policy]}</td>
                  <td>{r.base.points} → {r.next.points}</td>
                  <td>{r.base.equiv} → <Diff base={r.base.equiv} value={r.next.equiv} /></td>
                  <td>{r.base.main} → <Diff base={r.base.main} value={r.next.main} /></td>
                  <td>{r.base.offense} → <Diff base={r.base.offense} value={r.next.offense} /></td>
                  <td>{r.base.hp} → <Diff base={r.base.hp} value={r.next.hp} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="demo-board">
          <StarChartBoard
            board={board}
            locked
            classId={picked.cls}
            allocated={new Set(pickedRow.next.chart.length > 0 ? pickedRow.next.chart : [starStartNodeId(picked.cls)])}
            remaining={0}
            costPerPoint={0}
            onActivate={() => {}}
          />
        </div>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><StarBalanceDemo /></StrictMode>);
