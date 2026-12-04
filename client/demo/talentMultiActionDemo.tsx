/**
 * 天賦格多動作（`talent-multi-action.html`）：T3／T4 戰鬥與常駐格的條件槽／動作槽分配。
 * 名稱與圖示取自正式的定義表；參數只是顯示用的文字。
 */
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { GameIcon } from '../src/components/GameIcon';
import { getTalentAffixIcon } from '../src/models/iconMap';
import { ruleLabel } from '../src/models/talentLabels';
import { getTalentRuleDef } from '../src/db/seed/talentSeeds';
import { NON_ATTACK_ACTIONS } from '../src/models/scriptEngine';
import { TALENT_TYPE_LABELS, type TalentSlotTier, type TalentType } from '../src/models/talent';

interface Entry { ruleId: string; param?: string }
interface DemoSlot {
  id: number;
  tier: TalentSlotTier;
  type: TalentType;
  conditions: (Entry | null)[];
  actions: (Entry | null)[];
}
type Variant = 'inline' | 'split';

/** 一定能執行的戰鬥動作：排在它後面的永遠輪不到 */
const ALWAYS_EXECUTABLE = new Set<string>(['normal_attack', ...NON_ATTACK_ACTIONS]);

const INITIAL: DemoSlot[] = [
  {
    id: 1, tier: 1, type: 'combat',
    conditions: [{ ruleId: 'monster_hp_below', param: '30%' }],
    actions: [{ ruleId: 'skill', param: '火球術' }],
  },
  {
    id: 2, tier: 3, type: 'combat',
    conditions: [{ ruleId: 'monster_count_gte', param: '3' }, { ruleId: 'mp_above', param: '30%' }],
    actions: [{ ruleId: 'skill', param: '暴風雪' }, { ruleId: 'skill', param: '火球術' }],
  },
  {
    id: 3, tier: 4, type: 'combat',
    conditions: [{ ruleId: 'target_is_boss' }, null],
    actions: [{ ruleId: 'skill', param: '隕石術' }, { ruleId: 'normal_attack' }, { ruleId: 'skill', param: '冰箭' }],
  },
  {
    id: 4, tier: 3, type: 'persistent',
    conditions: [{ ruleId: 'target_casting' }],
    actions: [{ ruleId: 'buff_skill', param: '魔法護盾' }, { ruleId: 'potion', param: '白色藥水' }, null],
  },
  {
    id: 5, tier: 4, type: 'persistent',
    conditions: [{ ruleId: 'hp_below', param: '50%' }, null, null, null],
    actions: [{ ruleId: 'potion', param: '紅色藥水' }],
  },
  {
    id: 6, tier: 3, type: 'supply',
    conditions: [{ ruleId: 'bag_slots_used_gte', param: '40' }, null, null],
    actions: [{ ruleId: 'return_town' }],
  },
];

function canSplit(slot: DemoSlot): boolean {
  return slot.tier >= 3 && slot.type !== 'supply';
}

function describe(e: Entry): string {
  return ruleLabel(e.ruleId) + (e.param ? ` ${e.param}` : '');
}

function Cell({ entry, kind, dim, onClear, extra }: {
  entry: Entry | null;
  kind: 'condition' | 'action';
  dim?: boolean;
  onClear: () => void;
  extra?: ReactNode;
}) {
  if (!entry) {
    return (
      <>
        <button className="talent-slot is-empty" title="demo 不提供選單">
          {kind === 'action' ? '＋ 動作' : '＋ 條件'}
        </button>
        {extra}
      </>
    );
  }
  const def = getTalentRuleDef(entry.ruleId);
  return (
    <div className={`talent-slot is-filled${dim ? ' demo-unreachable' : ''}`}>
      {def && <GameIcon name={getTalentAffixIcon(def.ruleId, def.kind)} size={18} />}
      <span className="talent-slot-name">{ruleLabel(entry.ruleId)}</span>
      {entry.param && <span className="talent-param"><b style={{ color: 'var(--accent-gold)' }}>{entry.param}</b></span>}
      <button className="talent-slot-remove" onClick={onClear} title="清空" aria-label="清空">✕</button>
      {extra}
    </div>
  );
}

function Row({ slot, order, variant, update, log }: {
  slot: DemoSlot;
  order: number;
  variant: Variant;
  update: (next: DemoSlot) => void;
  log: (text: string) => void;
}) {
  const split = canSplit(slot);
  const total = slot.tier + 1;

  /** 最後一個條件槽 → 動作槽 */
  function addAction() {
    if (slot.conditions.length <= 1) return;
    const last = slot.conditions[slot.conditions.length - 1];
    if (last && !confirm(`最後一個條件槽「${describe(last)}」會被清除，確定改成動作槽？`)) return;
    update({ ...slot, conditions: slot.conditions.slice(0, -1), actions: [...slot.actions, null] });
    log(`第 ${order + 1} 列：條件 ${slot.conditions.length - 1}・動作 ${slot.actions.length + 1}`);
  }

  /** 指定的動作槽 → 條件槽（補在條件列最後） */
  function removeAction(index: number) {
    if (slot.actions.length <= 1) return;
    const entry = slot.actions[index];
    if (entry && !confirm(`動作槽「${describe(entry)}」會被清除，確定改回條件槽？`)) return;
    update({
      ...slot,
      conditions: [...slot.conditions, null],
      actions: slot.actions.filter((_, i) => i !== index),
    });
    log(`第 ${order + 1} 列：條件 ${slot.conditions.length + 1}・動作 ${slot.actions.length - 1}`);
  }

  const clearCondition = (i: number) =>
    update({ ...slot, conditions: slot.conditions.map((c, j) => (j === i ? null : c)) });
  const clearAction = (i: number) =>
    update({ ...slot, actions: slot.actions.map((a, j) => (j === i ? null : a)) });

  // 第一個「一定能執行」的動作之後，全部排不到（只看戰鬥）
  const blocker = slot.type === 'combat'
    ? slot.actions.findIndex(a => a !== null && ALWAYS_EXECUTABLE.has(a.ruleId))
    : -1;
  const allEmpty = slot.actions.every(a => a === null);

  return (
    <li className="talent-row">
      <span className="talent-row-handle">⠿</span>
      <span className="talent-row-order">{order + 1}</span>
      {allEmpty && <span className="talent-row-skip" title="未設定動作，不執行">⚠</span>}
      <label className="talent-row-enable"><input type="checkbox" defaultChecked /></label>
      <span className="demo-tier">
        <b>T{slot.tier}</b>
        {split ? `${slot.conditions.length}＋${slot.actions.length}` : '固定'}
      </span>
      <div className="talent-row-slots">
        <div className="talent-row-conds">
          {slot.conditions.map((c, i) => (
            <Cell key={i} entry={c} kind="condition" onClear={() => clearCondition(i)} />
          ))}
        </div>
        <div className="talent-row-act">
          <span className="talent-row-arrow">→</span>
          {slot.actions.map((a, i) => {
            const unreachable = blocker >= 0 && i > blocker;
            const minus = variant === 'inline' && split && i > 0 ? (
              <button
                className="talent-slot-remove"
                title="改回條件槽"
                aria-label="改回條件槽"
                onClick={() => removeAction(i)}
              >
                −
              </button>
            ) : null;
            return (
              <span key={i} style={{ display: 'contents' }}>
                {i > 0 && <span className="demo-else">否則</span>}
                {unreachable && (
                  <span className="demo-unreachable-mark" title="前面的動作一定能執行，這個永遠輪不到">⚠</span>
                )}
                <Cell entry={a} kind="action" dim={unreachable} onClear={() => clearAction(i)} extra={minus} />
              </span>
            );
          })}
          {variant === 'inline' && split && (
            <button
              className="demo-slot-btn"
              disabled={slot.conditions.length <= 1}
              title={slot.conditions.length <= 1 ? '條件至少保留 1 格' : '把最後一個條件槽改成動作槽'}
              onClick={addAction}
            >
              ＋ 動作槽
            </button>
          )}
        </div>
        {!split && slot.tier >= 3 && (
          <span className="demo-fixed">補給天賦不開放多動作</span>
        )}
      </div>
      {variant === 'split' && split && (
        <div className="demo-split" title={`共 ${total} 格，條件與動作各至少 1 格`}>
          <button disabled={slot.conditions.length <= 1} onClick={addAction}>動作 ＋1</button>
          <button
            disabled={slot.actions.length <= 1}
            onClick={() => removeAction(slot.actions.length - 1)}
          >
            條件 ＋1
          </button>
        </div>
      )}
      <button className="talent-row-uninstall">拆下</button>
    </li>
  );
}

function App() {
  const [slots, setSlots] = useState(INITIAL);
  const [variant, setVariant] = useState<Variant>('inline');
  const [message, setMessage] = useState('');
  const update = (next: DemoSlot) => setSlots(list => list.map(s => (s.id === next.id ? next : s)));
  const types: TalentType[] = ['combat', 'persistent', 'supply'];

  return (
    <>
      <div className="demo-bar">
        <label>
          <input type="radio" checked={variant === 'inline'} onChange={() => setVariant('inline')} />
          方案 B：動作列尾端「＋ 動作槽」，多出來的動作槽上有「−」
        </label>
        <label>
          <input type="radio" checked={variant === 'split'} onChange={() => setVariant('split')} />
          方案 A：列尾「動作 ＋1／條件 ＋1」切換鈕
        </label>
        <button onClick={() => { setSlots(INITIAL); setMessage(''); }}>重設</button>
      </div>
      <section className="demo-card">
        {types.map(type => (
          <div key={type}>
            <h3 className="demo-type">{TALENT_TYPE_LABELS[type]}天賦</h3>
            <ul className="talent-list">
              {slots.filter(s => s.type === type).map((slot, i) => (
                <Row key={slot.id} slot={slot} order={i} variant={variant} update={update} log={setMessage} />
              ))}
            </ul>
          </div>
        ))}
        <div className="demo-log">{message}</div>
      </section>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
