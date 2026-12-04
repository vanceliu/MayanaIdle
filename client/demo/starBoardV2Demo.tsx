/**
 * 星盤 1.0.0 草案檢視頁（`star-board-v2.html`）：共通盤（主屬性分區）、職業小盤、Season 1 對照。
 * 盤面取自 `starBoardV2.ts`，示範配點取自模擬腳本的 `simStarChart()`。
 */
import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StarChartBoard } from '../src/components/StarChartBoard';
import type { StarNode } from '../src/models/starChart';
import {
  STAR_V2_CLASSES, STAR_V2_CLASS_NAMES_ZH, STAR_V2_UNLOCK_LEVEL, buildClassStarBoard, buildCommonStarBoard, starV2Points, starV2StartId, type StarV2Class,
} from '../src/models/starBoardV2';
import { buildCommonStarBoard as buildCommonStarBoardA } from './starBoardV2A';
import type { ClassName } from '../src/models/character';
import { CLASS_SKILLS } from '../src/models/classSkills';
import { simStarChart } from '../scripts/starAllocation.mts';
import SEASON1_STAR_BOARD from '../../server/src/db/starBoards/season1.json';

type Board = { nodes: readonly StarNode[]; edges: readonly (readonly [string, string])[] };
type View = 'common' | 'class' | 'season1';
/** 共通盤版本：A＝屬性依權重分配＋全盤校正（`starBoardV2A.ts` 快照），B＝屬性模板（`STAR_V2_ROLES`） */
type Version = 'A' | 'B';

const COMMONS: Record<Version, Board> = { A: buildCommonStarBoardA(), B: buildCommonStarBoard() };
const CLASS_BOARDS = Object.fromEntries(STAR_V2_CLASSES.map(c => [c, buildClassStarBoard(c)])) as unknown as Record<StarV2Class, Board>;
const SEASON1 = SEASON1_STAR_BOARD as unknown as Board;
const MAIN: Record<ClassName, 'STR' | 'AGI' | 'INT'> = { knight: 'STR', thief: 'STR', elf: 'AGI', elementalist: 'INT', priest: 'INT', warrior: 'STR' };

const SAMPLE_LEVEL = 70;

/** 已開放的職業魔法全部點滿一條線（4 點）的花費；職業小盤與共通盤共用點數 */
const skillLineCost = (cls: ClassName, level: number) => CLASS_SKILLS.filter(s => s.className === cls && s.requiredLevel <= level).length * 4;

/**
 * 示範配點（Lv70，強度目標的比較等級）：只依主屬性、輸出%、HP% 計分，條件型星座不會被選。
 * 共通盤：Lv70 的點數扣掉職業小盤的技能線；Season 1：41 點先點技能線、其餘點數值。
 */
function sampleChart(board: Board, cls: ClassName, season1: boolean): string[] {
  const caster = cls === 'elementalist' || cls === 'priest';
  const base = { className: cls, level: SAMPLE_LEVEL, mainStat: MAIN[cls], offenseKey: caster ? 'matkPct' : 'atkPct', board } as const;
  if (!season1) return simStarChart({ ...base, targets: [], policy: 'stats-first', points: starV2Points(SAMPLE_LEVEL) - skillLineCost(cls, SAMPLE_LEVEL) });
  const targets = CLASS_SKILLS.filter(s => s.className === cls).sort((a, c) => (c.skill.power ?? 0) - (a.skill.power ?? 0))
    .map(s => ({ skill: s.id, group: (s.skill.type === 'attack' ? 'attack' : 'buff') as 'attack' | 'buff' }));
  // Season 1 原本 Lv30 開放（Lv N 共 N − 29 點），作為強度基準
  return simStarChart({ ...base, targets, policy: 'attack-first', points: SAMPLE_LEVEL - 29 });
}

type Route = { stat: 'STR' | 'AGI' | 'INT'; cap?: number };
/** 路線上限（`56a-star-chart-1.0.0-draft.md` § 8）：有 cap 為主路線，無 cap 為副路線 */
const ROUTES: Record<ClassName, Route[]> = {
  knight: [{ stat: 'STR', cap: 18 }, { stat: 'INT' }],
  warrior: [{ stat: 'STR', cap: 20 }, { stat: 'INT' }],
  thief: [{ stat: 'STR', cap: 21 }, { stat: 'AGI', cap: 24 }],
  elf: [{ stat: 'AGI', cap: 20 }, { stat: 'STR' }],
  elementalist: [{ stat: 'INT', cap: 21 }, { stat: 'STR' }],
  priest: [{ stat: 'INT', cap: 21 }, { stat: 'STR' }],
};
const STAT_ZH = { STR: '力量', AGI: '敏捷', INT: '智力' } as const;
const offenseOf = (stat: Route['stat']) => (stat === 'INT' ? 'matkPct' : 'atkPct');

/** 單走一條路線：61 點扣掉技能線後全點輸出（HP% 不計分） */
function routeChart(board: Board, cls: ClassName, stat: Route['stat'], points: number): string[] {
  return simStarChart({ className: cls, level: SAMPLE_LEVEL, mainStat: stat, offenseKey: offenseOf(stat), board, targets: [], policy: 'stats-first', points, hpWeight: 0, restarts: 12 });
}
const routeValue = (board: Board, ids: string[], stat: Route['stat']) => {
  const by = new Map(board.nodes.map(n => [n.id, n]));
  return ids.reduce((t, id) => t + (by.get(id)?.effects ?? []).filter(e => e.key === `attr:${stat}` || e.key === offenseOf(stat)).reduce((v, e) => v + e.value, 0), 0);
};
/** Lv70 各路線強度（§ 8）：單走、主副各半 */
const strengthOf = (board: Board) => (['knight', 'warrior', 'thief', 'elf', 'elementalist', 'priest'] as ClassName[]).map(cls => {
  const points = starV2Points(SAMPLE_LEVEL) - skillLineCost(cls, SAMPLE_LEVEL);
  const [a, b] = ROUTES[cls];
  const solo = [a, b].map(r => routeValue(board, routeChart(board, cls, r.stat, points), r.stat));
  const mix = [...new Set([...routeChart(board, cls, a.stat, Math.ceil(points / 2)), ...routeChart(board, cls, b.stat, Math.floor(points / 2))])];
  return { cls, routes: [a, b], solo, mix: [routeValue(board, mix, a.stat), routeValue(board, mix, b.stat)] };
});
const STRENGTH: Record<Version, ReturnType<typeof strengthOf>> = { A: strengthOf(COMMONS.A), B: strengthOf(COMMONS.B) };

const countKinds = (b: Board) => {
  const k = { start: 0, point: 0, constellation: 0, keystone: 0 };
  for (const n of b.nodes) k[n.kind]++;
  return k;
};

function StarBoardV2Demo() {
  const [view, setView] = useState<View>('common');
  const [cls, setCls] = useState<StarV2Class>('knight');
  const [showSample, setShowSample] = useState(false);
  const [ver, setVer] = useState<Version>('B');
  const COMMON = COMMONS[ver];
  const board = view === 'common' ? COMMON : view === 'class' ? CLASS_BOARDS[cls] : SEASON1;
  const canSample = true;
  const allocated = useMemo(() => {
    if (!showSample || !canSample || view === 'class') return new Set([starV2StartId(cls)]);
    return new Set(sampleChart(board, cls as ClassName, view === 'season1'));
  }, [board, cls, canSample, showSample, view]);
  const counts = { common: countKinds(COMMON), class: countKinds(CLASS_BOARDS[cls]), season1: countKinds(SEASON1) };
  const VIEW_LABEL: Record<View, string> = { common: '共通盤', class: '職業小盤', season1: 'Season 1' };

  return (
    <>
      <h1 className="demo-title">星盤 1.0.0 草案</h1>
      <p className="demo-note">
        共通盤沿用 Season 1 的同心分層：中心命星（血契、均衡、堅忍）→ 內環 → 中環 → 起點兩路 → 外側橋接、職業星座 → 外圈（網狀）→ 交界命星。六職業每 60° 一個，力量區戰士、騎士，敏捷區盜賊、妖精，智力區元素師、牧師；起點無效果，分攻擊路、防禦路（各 4 星點 → 星座）。
        過路點屬性與基本數值隔點交錯（沒有空點）：屬性五項總量相同；攻擊側放主屬性、副路線屬性、命中、攻擊力%（法系區魔法攻擊%），防禦側放體質、精神、該區主屬性、防禦力%、迴避值（法系區 MP%）、最大 HP%。戰士的兩路、職業星座暫用騎士數值；戰士小盤有 7 招技能線與雙持線（Lv30，接雙持精通）。
        星座群（PoE 式小輪）掛在內環與中環之間、外圈外側；跨職業區的段落只放基本數值且多 1 點（拉長路徑）。職業技能線畫在職業小盤，與共通盤共用同一份點數（Lv10 開放，Lv N 共 N − 9 點）。<br />
        數值皆為提案；條件型效果只有顯示。滑鼠移到節點看效果；左上可篩選（例：「HP」「體質」「手持」「爆擊」）。
      </p>
      <div className="demo-layout">
        <div className="demo-side">
          <h2 className="demo-h">顯示</h2>
          <div className="demo-actions" style={{ marginTop: 0, flexWrap: 'wrap' }}>
            {(['common', 'class', 'season1'] as View[]).map(v => (
              <button key={v} className={view === v ? 'btn-primary' : 'btn-secondary'} onClick={() => setView(v)}>{VIEW_LABEL[v]}</button>
            ))}
          </div>
          {view === 'common' && (
            <div className="demo-actions" style={{ flexWrap: 'wrap' }}>
              {(['A', 'B'] as Version[]).map(v => (
                <button key={v} className={ver === v ? 'btn-primary' : 'btn-secondary'} onClick={() => setVer(v)}>{v === 'A' ? 'A 版：權重分配' : 'B 版：屬性模板'}</button>
              ))}
            </div>
          )}
          <div className="demo-actions" style={{ flexWrap: 'wrap' }}>
            {STAR_V2_CLASSES.map(c => (
              <button key={c} className={c === cls ? 'btn-primary' : 'btn-secondary'} onClick={() => setCls(c)}>{STAR_V2_CLASS_NAMES_ZH[c]}</button>
            ))}
          </div>
          {view !== 'class' && (
            <label className="demo-actions">
              <input type="checkbox" checked={showSample} disabled={!canSample} onChange={e => setShowSample(e.target.checked)} />
              顯示 Lv70 示範配點（共通盤：61 點扣掉技能線後全點數值；Season 1：41 點先點技能線）
            </label>
          )}

          <h2 className="demo-h">點數（共通盤與職業小盤共用）</h2>
          <table className="demo-table">
            <thead><tr><th>等級</th><th>總點數</th><th>技能線點滿</th><th>剩餘</th></tr></thead>
            <tbody>
              {[STAR_V2_UNLOCK_LEVEL, 30, 50, 70, 100].map(lv => {
                const total = starV2Points(lv);
                const cost = canSample ? Math.min(total, skillLineCost(cls as ClassName, lv)) : 0;
                return <tr key={lv}><td>Lv{lv}</td><td>{total}</td><td>{canSample ? cost : '—'}</td><td>{canSample ? total - cost : '—'}</td></tr>;
              })}
            </tbody>
          </table>
          <p className="demo-note" style={{ marginTop: 6 }}>Lv10 開放，Lv N 共 N − 9 點（含起點）；技能線點滿＝已開放的職業魔法每招 4 點（生效＋等級 2＋強化或分支），依選取職業計算；強度目標比 Lv70。</p>

          <h2 className="demo-h">Lv70 各路線強度（{ver} 版）</h2>
          <table className="demo-table">
            <thead><tr><th>職業</th><th>路線</th><th>上限</th><th>單走</th><th>主副各半</th></tr></thead>
            <tbody>
              {STRENGTH[ver].flatMap(r => r.routes.map((route, i) => {
                const over = route.cap !== undefined && r.solo[i] > route.cap;
                const ratio = route.cap === undefined ? Math.round((r.solo[i] / r.solo[0]) * 100) : null;
                return (
                  <tr key={`${r.cls}-${route.stat}`}>
                    <td>{i === 0 ? STAR_V2_CLASS_NAMES_ZH[r.cls] : ''}</td>
                    <td>{STAT_ZH[route.stat]}</td>
                    <td>{route.cap ?? '副路線'}</td>
                    <td className={over || (ratio !== null && ratio < 80) ? 'demo-up' : 'demo-down'}>{r.solo[i]}{ratio !== null ? `（${ratio}%）` : ''}</td>
                    <td>{r.mix[i]}</td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
          <p className="demo-note" style={{ marginTop: 6 }}>輸出＝路線屬性＋攻擊力%（力量、敏捷）或魔法攻擊%（智力），條件型效果不計。單走：61 點扣掉技能線後只點該路線；主副各半：兩條各用一半點數。副路線括號為佔主路線比例（目標 80～100%）。紅字＝超過上限或副路線不到 80%。</p>

          <h2 className="demo-h">節點數</h2>
          <table className="demo-table">
            <thead><tr><th>類型</th><th>Season 1</th><th>共通盤</th><th>職業小盤</th></tr></thead>
            <tbody>
              {(['start', 'point', 'constellation', 'keystone'] as const).map(k => (
                <tr key={k}>
                  <td>{{ start: '起點', point: '星點', constellation: '星座', keystone: '命星' }[k]}</td>
                  <td>{counts.season1[k]}</td><td>{counts.common[k]}</td><td>{counts.class[k]}</td>
                </tr>
              ))}
              <tr><td>合計</td><td>{SEASON1.nodes.length}</td><td>{COMMON.nodes.length}</td><td>{CLASS_BOARDS[cls].nodes.length}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="demo-board">
          <StarChartBoard
            key={`${view}-${view === 'class' ? cls : ''}`}
            board={board}
            locked
            classId={cls as ClassName}
            allocated={allocated}
            remaining={0}
            costPerPoint={0}
            onActivate={() => {}}
          />
        </div>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><StarBoardV2Demo /></StrictMode>);
