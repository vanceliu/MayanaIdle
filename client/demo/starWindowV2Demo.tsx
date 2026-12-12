/**
 * 星盤視窗 1.0.0 demo（`star-window-v2.html`）：遊戲星盤視窗改用 season2 盤面（共通盤＋職業小盤，共用點數）。
 * 兩種排法：A＝分頁切換共通盤／職業盤；B＝共通盤為主，職業盤由按鈕彈出。配點只存在本頁。
 */
import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StarChartBoard, type StarBoardData } from '../src/components/StarChartBoard';
import { StarChartSummary } from '../src/components/StarChartPanel';
import {
  KEYSTONE_CAP, exceedsKeystoneCap, normalizeStarAllocation, setActiveStarBoard, starNodeById, starPathTo, starRefundCostPerPoint, starRefundSet,
} from '../src/models/starChart';
import {
  STAR_V2_CLASSES, STAR_V2_CLASS_NAMES_ZH, STAR_V2_UNLOCK_LEVEL, buildClassStarBoard, buildCommonStarBoard, buildStarBoardV2, starV2Points, starV2StartId,
} from '../src/models/starBoardV2';
import type { ClassName } from '../src/models/character';

setActiveStarBoard(buildStarBoardV2());
const COMMON: StarBoardData = buildCommonStarBoard();
const CLASS_BOARDS = Object.fromEntries(STAR_V2_CLASSES.map(c => [c, buildClassStarBoard(c)])) as Record<ClassName, StarBoardData>;
const CLASS_IDS = Object.fromEntries(STAR_V2_CLASSES.map(c => [c, new Set(CLASS_BOARDS[c].nodes.map(n => n.id))])) as Record<ClassName, Set<string>>;

type Layout = 'A' | 'B';
type Tab = 'common' | 'class';
const LEVELS = [10, 30, 50, 70, 100, 120];

function StarWindowDemo() {
  const [layout, setLayout] = useState<Layout>('A');
  const [classId, setClassId] = useState<ClassName>('warrior');
  const [level, setLevel] = useState(70);
  const [committedList, setCommittedList] = useState<string[]>([starV2StartId('warrior')]);
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [tab, setTab] = useState<Tab>('common');
  const [popup, setPopup] = useState(false);
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);

  const committed = useMemo(() => new Set(normalizeStarAllocation(committedList, classId, level)), [committedList, classId, level]);
  const allocated = draft ?? committed;
  const points = starV2Points(level);
  const remaining = points - allocated.size;
  const costPerPoint = starRefundCostPerPoint(level);
  const added = [...allocated].filter(id => !committed.has(id)).length;
  const removed = [...committed].filter(id => !allocated.has(id)).length;
  const dirty = added > 0 || removed > 0;
  const classCount = [...allocated].filter(id => CLASS_IDS[classId].has(id) && id !== starV2StartId(classId)).length;
  const commonCount = allocated.size - classCount;

  function switchClass(c: ClassName) {
    setClassId(c);
    setCommittedList([starV2StartId(c)]);
    setDraft(null);
    setMessage('');
  }

  function activate(nodeId: string, action: 'allocate' | 'refund') {
    setMessage('');
    if (action === 'refund') {
      const drop = new Set(starRefundSet(nodeId, allocated, classId));
      setDraft(new Set([...allocated].filter(id => !drop.has(id))));
      return;
    }
    const required = starNodeById(nodeId)?.requiredLevel ?? 0;
    if (required > level) return setMessage(`需要等級 ${required}`);
    const path = starPathTo(nodeId, allocated, level);
    if (!path) return setMessage('無法到達');
    if (path.length > remaining) return setMessage(`需要 ${path.length} 點，剩餘 ${Math.max(0, remaining)} 點`);
    if (exceedsKeystoneCap(path, allocated)) return setMessage(`命星最多 ${KEYSTONE_CAP} 顆`);
    setDraft(new Set([...allocated, ...path]));
  }

  function submit() {
    setConfirming(false);
    setCommittedList([...allocated]);
    setDraft(null);
    setMessage(removed > 0 ? `已套用，洗點花費 ${(removed * costPerPoint).toLocaleString()} 金幣` : '已套用');
  }

  const board = (data: StarBoardData, key: string) => (
    <StarChartBoard
      key={`${key}-${classId}`}
      board={data}
      classId={classId}
      allocated={allocated}
      committed={committed}
      remaining={remaining}
      costPerPoint={costPerPoint}
      level={level}
      onActivate={activate}
    />
  );

  const classLabel = `${STAR_V2_CLASS_NAMES_ZH[classId]}職業盤`;

  return (
    <>
      <h1 className="demo-title">星盤視窗 1.0.0 demo</h1>
      <p className="demo-note">
        遊戲星盤視窗改用 season2 盤面：共通盤（六職業、主屬性分區）＋各職業的職業盤（7 條技能線；戰士另有雙持線），兩盤共用同一份點數，加成合計為兩盤合計。
        配點規則同現行視窗：點節點先成為草稿，「確認」才送出；退回已確認節點時收洗點費。數值皆為提案；條件型、機制型效果只有顯示。
      </p>
      <div className="demo-controls-row">
        <span className="demo-label">排法</span>
        {(['A', 'B'] as Layout[]).map(l => (
          <button key={l} className={layout === l ? 'btn-primary' : 'btn-secondary'} onClick={() => { setLayout(l); setPopup(false); }}>
            {l === 'A' ? 'A：分頁切換' : 'B：彈出職業盤'}
          </button>
        ))}
        <span className="demo-label">職業</span>
        {STAR_V2_CLASSES.map(c => (
          <button key={c} className={c === classId ? 'btn-primary' : 'btn-secondary'} onClick={() => switchClass(c as ClassName)}>{STAR_V2_CLASS_NAMES_ZH[c]}</button>
        ))}
        <span className="demo-label">等級</span>
        {LEVELS.map(lv => (
          <button key={lv} className={lv === level ? 'btn-primary' : 'btn-secondary'} onClick={() => { setLevel(lv); setDraft(null); }}>Lv{lv}</button>
        ))}
      </div>

      <div className="floating-window demo-window">
        <div className="floating-window-header"><span className="floating-window-title">星盤</span></div>
        <div className="floating-window-body">
          <div className="star-panel">
            <div className="star-panel-bar">
              <span>星點 <strong>{allocated.size}</strong> / {points}</span>
              <span className="star-panel-dim">共通盤 {commonCount}・職業盤 {classCount}</span>
              {dirty
                ? <span className="star-draft-note">未確認：新增 {added} 點{removed > 0 ? `，退回 ${removed} 點（洗點 ${(removed * costPerPoint).toLocaleString()} 金幣）` : ''}</span>
                : <span className="star-panel-dim">洗點每點 {costPerPoint.toLocaleString()} 金幣</span>}
              <span className="star-panel-actions">
                <button className="btn-secondary" disabled={allocated.size <= 1} onClick={() => setDraft(new Set([starV2StartId(classId)]))}>全部重置</button>
                <button className="btn-secondary" disabled={!dirty} onClick={() => setDraft(null)}>還原</button>
                <button className="btn-primary" disabled={!dirty} onClick={() => (removed > 0 ? setConfirming(true) : submit())}>確認</button>
              </span>
              {message && <span className="star-msg">{message}</span>}
            </div>

            {layout === 'A' && (
              <div className="demo-tabs">
                <button className={tab === 'common' ? 'is-active' : ''} onClick={() => setTab('common')}>共通盤（{commonCount}）</button>
                <button className={tab === 'class' ? 'is-active' : ''} onClick={() => setTab('class')}>{classLabel}（{classCount}）</button>
              </div>
            )}

            <div className="star-panel-body">
              <div className="demo-board-wrap">
                {layout === 'A'
                  ? board(tab === 'common' ? COMMON : CLASS_BOARDS[classId], tab)
                  : board(COMMON, 'common')}
                {layout === 'B' && (
                  <button className="btn-primary demo-class-btn" onClick={() => setPopup(true)}>{classLabel}（{classCount}）</button>
                )}
                {layout === 'B' && popup && (
                  <div className="demo-popup">
                    <div className="demo-popup-head">
                      <span>{classLabel}</span>
                      <button className="btn-secondary" onClick={() => setPopup(false)}>關閉</button>
                    </div>
                    <div className="demo-popup-body">{board(CLASS_BOARDS[classId], 'class')}</div>
                  </div>
                )}
              </div>
              <StarChartSummary classId={classId} allocated={allocated} />
            </div>
          </div>
        </div>
      </div>

      {confirming && (
        <div className="modal-overlay" onClick={() => setConfirming(false)}>
          <div className="modal-content star-confirm" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><span className="modal-title">確認洗點</span></div>
            <p>退回 <strong>{removed}</strong> 點{added > 0 ? `、新增 ${added} 點` : ''}，花費 <strong>{(removed * costPerPoint).toLocaleString()}</strong> 金幣。</p>
            <div className="star-confirm-actions">
              <button className="btn-secondary" onClick={() => setConfirming(false)}>取消</button>
              <button className="btn-danger" onClick={submit}>確認</button>
            </div>
          </div>
        </div>
      )}
      <p className="demo-note" style={{ marginTop: 12 }}>Lv{STAR_V2_UNLOCK_LEVEL} 開放，Lv N 共 N − 9 點（含起點）；切換職業會清空配點。</p>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><StarWindowDemo /></StrictMode>);
