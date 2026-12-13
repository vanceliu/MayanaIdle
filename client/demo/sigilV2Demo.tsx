/**
 * 印記調整 demo（`sigil-v2.html`）：印記選單（刺針停用、刪除印記、腐化印記）、刪除與腐化的確認訊息、
 * 腐化裝備 [腐] 與損毀的顯示、兌換數量。判定、刪除、腐化、兌換一律呼叫正式 model；名稱與顏色由 `sigilDisplay` 反查 seed。
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  SIGIL_EXCHANGE_FEE_COUNT,
  SIGIL_EXCHANGE_FEE_TYPES,
  SIGIL_EXCHANGE_INPUT_COUNT,
  SIGIL_EXCHANGE_TYPES,
  applyDeleteSigil,
  canUseSigil,
  checkSigilExchange,
  getDefaultSigilExchangeFee,
  getDeletableAffixIndexes,
  getSigilDefinition,
  isSigilObtainable,
  type SigilContext,
  type SigilCounts,
  type SigilType,
} from '../src/models/sigil';
import { CORRUPTION_WEIGHTS, applyCorruption, type CorruptionKind } from '../src/models/corruption';
import { CORRUPTED_GEAR_SUFFIX, DESTROYED_GEAR_SELL_PRICE } from '../src/models/equipment';
import { formatAffixName, formatAffixValue, isSpecialAffixType, isTierlessAffixType, type Affix } from '../src/models/affix';
import { sigilDisplay } from '../src/components/town/sigilDisplay';
import { setRandomSource } from '../src/core/rng';

const ITEM_NAME = '秘紋襯衣';
interface DemoItem { affixes: Affix[]; quality: number; isCorrupted?: boolean; isDestroyed?: boolean }
const START_ITEM: DemoItem = {
  quality: 6,
  affixes: [
    { type: 'immune_poison', tier: 0, value: 0 },
    { type: 'max_hp', tier: 4, value: 55 },
    { type: 'drop_rate', tier: 2, value: 5 },
    { type: 'bonus_attribute', tier: 0, value: 1, attribute: 'STR' },
    { type: 'max_mp', tier: 5, value: 30, sealed: true },
  ],
};
const SOCKETS = 4;
const CTX: SigilContext = { category: 'shirtCloak', charLevel: 60, quality: 0, affixSlots: SOCKETS };

const START_HELD: Record<SigilType, number> = {
  chaos: 40, sting: 0, recarve: 12, temper: 130, enhance: 3, polish: 45, add: 8, seal: 6, delete: 7, corrupt: 9,
};

/** 提案的面板順序：精鍊／突破、重刻／混沌、工藝／新增、封印／刪除、腐化 */
const PANEL_ORDER: SigilType[] = ['temper', 'enhance', 'recarve', 'chaos', 'polish', 'add', 'seal', 'delete', 'corrupt'];
const RISKY: ReadonlySet<SigilType> = new Set(['enhance', 'seal', 'delete', 'corrupt']);
/** 這頁可實際執行的印記 */
const PLAYABLE: ReadonlySet<SigilType> = new Set(['delete', 'corrupt']);

const KIND_NAMES: Record<CorruptionKind, string> = {
  extreme: '數值極值', quality: '品質重抽', affixCount: '詞綴增減', tier: 'Tier 變更', chaos: '混沌', destroy: '損毀',
};
/** demo 指定腐化類別用：權重依序累加後的區間中點 */
const KIND_ROLLS: Record<CorruptionKind, number> = (() => {
  const entries = Object.entries(CORRUPTION_WEIGHTS) as [CorruptionKind, number][];
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let acc = 0;
  return Object.fromEntries(entries.map(([k, w]) => { const mid = (acc + w / 2) / total; acc += w; return [k, mid]; })) as Record<CorruptionKind, number>;
})();

function affixLabel(affix: Affix): string {
  const name = formatAffixName(affix);
  return isTierlessAffixType(affix.type) ? name : `${name} T${affix.tier}`;
}

function colorStyle(type: SigilType): React.CSSProperties | undefined {
  const { color } = sigilDisplay(type);
  return color ? ({ '--sigil-color': color } as React.CSSProperties) : undefined;
}

function total(counts: SigilCounts): number {
  return Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
}

/** 裝備名稱：腐化裝備接紅色 [腐]，損毀另加標記 */
function GearName({ item }: { item: DemoItem }) {
  return (
    <>
      {ITEM_NAME}
      {item.isCorrupted && <span className="gear-corrupted-suffix">{CORRUPTED_GEAR_SUFFIX}</span>}
      {item.isDestroyed && <span className="gear-destroyed-tag">損毀</span>}
    </>
  );
}

function UsePanel({ held, setHeld }: {
  held: Record<SigilType, number>;
  setHeld: (next: Record<SigilType, number>) => void;
}) {
  const [item, setItem] = useState<DemoItem>(START_ITEM);
  const [sigil, setSigil] = useState<SigilType>('corrupt');
  const [forced, setForced] = useState<CorruptionKind | 'random'>('random');
  const [message, setMessage] = useState<string | null>(null);

  const { affixes } = item;
  const order = PANEL_ORDER.filter(isSigilObtainable);
  const def = getSigilDefinition(sigil);
  const display = sigilDisplay(sigil);
  const deletable = new Set(getDeletableAffixIndexes(affixes));
  const socketed = affixes.filter(a => !a.sealed).length;
  const check = canUseSigil(sigil, affixes, undefined, { ...CTX, isCorrupted: item.isCorrupted });
  const blocked = !check.ok ? check.reason ?? '無法使用'
    : !PLAYABLE.has(sigil) ? '這頁只示範刪除與腐化印記'
    : held[sigil] <= 0 ? `背包裡沒有${display.name}` : null;

  function rowClass(i: number): string {
    if (sigil !== 'delete' || item.isCorrupted) return 'sigil-affix-row';
    return `sigil-affix-row${deletable.has(i) ? ' demo-candidate' : ' is-disabled'}`;
  }

  function rowTitle(i: number): string | undefined {
    return sigil === 'delete' && !deletable.has(i) ? '封印詞綴不會被刪除' : undefined;
  }

  function applyDelete() {
    const candidates = getDeletableAffixIndexes(affixes).map(i => `・${affixLabel(affixes[i])}`);
    const ok = window.confirm(
      `對「${ITEM_NAME}」使用刪除印記？\n\n`
      + `從以下 ${candidates.length} 條隨機刪除 1 條：\n${candidates.join('\n')}\n\n`
      + '刪除後詞綴洞會空出來，無法復原，印記照樣消耗。',
    );
    if (!ok) return;
    const result = applyDeleteSigil(affixes);
    setItem({ ...item, affixes: result.affixes });
    setHeld({ ...held, delete: held.delete - 1 });
    setMessage(`${ITEM_NAME}｜${result.message}`);
  }

  function applyCorrupt() {
    const ok = window.confirm(
      `對「${ITEM_NAME}」使用腐化印記？\n\n`
      + '腐化後不能再使用任何印記，無法復原；損毀的裝備無法裝備，只能賣給商店。',
    );
    if (!ok) return;
    if (forced !== 'random') {
      let first = true;
      setRandomSource(() => (first ? ((first = false), KIND_ROLLS[forced]) : Math.random()));
    } else {
      setRandomSource(Math.random);
    }
    const result = applyCorruption(item, CTX);
    setRandomSource(Math.random);
    setItem({ ...item, ...result.patch } as DemoItem);
    setHeld({ ...held, corrupt: held.corrupt - 1 });
    setMessage(`${ITEM_NAME}｜${result.message}${result.patch.isDestroyed ? '（已卸下）' : ''}`);
  }

  return (
    <section className="demo-card">
      <h2>使用印記</h2>
      <p className="demo-desc">
        刺針印記已停用，選單上不顯示。刪除、腐化印記名稱前加 ⚠。
        腐化後名稱接紅色 [腐]，所有印記都不能再用；損毀的另標「損毀」。
      </p>
      <label className="demo-force">
        腐化結果：
        <select value={forced} onChange={e => setForced(e.target.value as CorruptionKind | 'random')}>
          <option value="random">隨機（照機率）</option>
          {(Object.keys(KIND_NAMES) as CorruptionKind[]).map(k => <option key={k} value={k}>指定：{KIND_NAMES[k]}</option>)}
        </select>
      </label>
      <div className="shop-panel sigil-panel demo-panel">
        <div className="sigil-summary">
          <div className="sigil-summary-main">
            <span><GearName item={item} /></span>
            <span className="sigil-summary-slot">{item.isDestroyed ? '背包' : '裝備中 · 上衣'}</span>
          </div>
          <div className="sigil-summary-sub">
            <span>品質 {item.quality}%</span>
            <span>詞綴 {socketed} / {SOCKETS} 洞</span>
            {affixes.some(a => a.sealed) && <span>＋封印 1 條</span>}
            {item.isDestroyed && <span className="gear-destroyed-note">無法裝備，只能賣商店 {DESTROYED_GEAR_SELL_PRICE}G</span>}
          </div>
        </div>

        <p className="sigil-section-title">選擇詞綴</p>
        <div className={`sigil-affixes${def.target === 'item' ? ' is-item-target' : ''}`}>
          {affixes.map((a, i) => (a.sealed ? null : (
            <div key={i} className={rowClass(i)} title={rowTitle(i)}>
              <span className={isSpecialAffixType(a.type) ? 'affix-tag special' : `affix-tag tier-${a.tier}`}>{affixLabel(a)}</span>
              <span className="sigil-affix-value">{formatAffixValue(a)}</span>
            </div>
          )))}
          {Array.from({ length: Math.max(0, SOCKETS - socketed) }, (_, i) => (
            <div key={`empty-${i}`} className="sigil-affix-row sigil-socket-empty" title="可用新增印記補一條">
              <span className="affix-tag">空洞</span>
            </div>
          ))}
          {affixes.map((a, i) => (a.sealed ? (
            <div key={i} className={rowClass(i)} title={rowTitle(i)}>
              <span className={`affix-tag tier-${a.tier}`}>{affixLabel(a)}</span>
              <span className="sigil-affix-value">{formatAffixValue(a)}</span>
            </div>
          ) : null))}
        </div>

        <p className="sigil-section-title">選擇印記</p>
        <div className="sigil-choices">
          {order.map(type => (
            <button
              key={type}
              type="button"
              className={`sigil-choice${type === sigil ? ' is-selected' : ''}${held[type] <= 0 || item.isCorrupted ? ' is-empty' : ''}`}
              style={colorStyle(type)}
              onClick={() => { setSigil(type); setMessage(null); }}
            >
              <span className="sigil-choice-dot" />
              {RISKY.has(type) ? '⚠ ' : ''}{sigilDisplay(type).name}
              <span className="sigil-choice-count">×{held[type]}</span>
            </button>
          ))}
        </div>
        <p className="sigil-desc">{def.description}</p>

        <div className="sigil-footer">
          {/* 腐化後按鈕旁不放任何文字 */}
          <span className={`sigil-footer-msg${blocked && !message ? ' is-error' : ''}`}>
            {item.isCorrupted ? '' : message ?? blocked ?? ''}
          </span>
          <button className="sigil-apply" onClick={sigil === 'corrupt' ? applyCorrupt : applyDelete} disabled={blocked != null}>
            使用{display.name}
          </button>
        </div>
      </div>
      <button type="button" className="demo-reset" onClick={() => { setItem(START_ITEM); setMessage(null); }}>還原裝備</button>
    </section>
  );
}

type Step = { label: string; delta: number | 'fill' };
/** 材料與手續費同一組：−10／−／數量／＋／＋10／填滿（材料列採 B） */
const FULL_STEPS: Step[] = [
  { label: '−10', delta: -10 }, { label: '−', delta: -1 },
  { label: '＋', delta: 1 }, { label: '＋10', delta: 10 }, { label: '填滿', delta: 'fill' },
];

function ExchangePanel({ held, setHeld }: {
  held: Record<SigilType, number>;
  setHeld: (next: Record<SigilType, number>) => void;
}) {
  const [target, setTarget] = useState<SigilType>(SIGIL_EXCHANGE_TYPES[0]);
  const [quantity, setQuantity] = useState(1);
  const [inputs, setInputs] = useState<SigilCounts>({});
  const [fee, setFee] = useState<SigilCounts>(() => getDefaultSigilExchangeFee(START_HELD, 1));
  const [message, setMessage] = useState<string | null>(null);

  const inputRequired = SIGIL_EXCHANGE_INPUT_COUNT * quantity;
  const feeRequired = SIGIL_EXCHANGE_FEE_COUNT * quantity;
  const materialHeld = SIGIL_EXCHANGE_TYPES.reduce((a, t) => a + held[t], 0);
  const feeHeld = SIGIL_EXCHANGE_FEE_TYPES.reduce((a, t) => a + held[t], 0);
  const maxQuantity = Math.max(1, Math.min(
    Math.floor(materialHeld / SIGIL_EXCHANGE_INPUT_COUNT),
    Math.floor(feeHeld / SIGIL_EXCHANGE_FEE_COUNT),
  ));
  const check = checkSigilExchange(target, inputs, fee, held, quantity);

  function changeQuantity(next: number) {
    const q = Math.max(1, Math.min(next, maxQuantity));
    setQuantity(q);
    setFee(getDefaultSigilExchangeFee(held, q));
    setMessage(null);
  }

  function handleExchange() {
    if (!check.ok) return;
    const next = { ...held };
    for (const [type, n] of Object.entries(check.cost) as [SigilType, number][]) next[type] -= n;
    next[check.target] += check.quantity;
    setHeld(next);
    setInputs({});
    setFee(getDefaultSigilExchangeFee(next, quantity));
    setMessage(`兌換成功，獲得 ${sigilDisplay(check.target).name} ×${check.quantity}`);
  }

  function renderGroup(
    title: string, types: readonly SigilType[], counts: SigilCounts,
    setCounts: (next: SigilCounts) => void, required: number, steps: Step[],
  ) {
    const sum = total(counts);
    return (
      <>
        <p className="sigil-section-title">{title}（已選 {sum} / {required}）</p>
        <div className="sigil-exchange-counts is-full-row">
          {types.map(type => {
            const n = counts[type] ?? 0;
            const ceiling = Math.min(held[type], n + (required - sum));
            const to = (s: Step) => (s.delta === 'fill' ? ceiling : Math.max(0, Math.min(n + s.delta, ceiling)));
            const button = (s: Step) => (
              <button
                key={s.label} type="button" className={s.label.length > 1 ? 'is-wide' : undefined}
                disabled={to(s) === n}
                onClick={() => { setCounts({ ...counts, [type]: to(s) }); setMessage(null); }}
              >{s.label}</button>
            );
            return (
              <div key={type} className="sigil-exchange-row" style={colorStyle(type)}>
                <span className="sigil-choice-dot" />
                <span className="sigil-exchange-name">{sigilDisplay(type).name}</span>
                <span className="sigil-choice-count">持有 {held[type]}</span>
                {steps.filter(s => s.delta !== 'fill' && s.delta < 0).map(button)}
                <span className="sigil-exchange-amount">{n}</span>
                {steps.filter(s => s.delta === 'fill' || s.delta > 0).map(button)}
              </div>
            );
          })}
        </div>
      </>
    );
  }

  const qtySteps: { label: string; to: number }[] = [
    { label: '−10', to: quantity - 10 }, { label: '−', to: quantity - 1 },
    { label: '＋', to: quantity + 1 }, { label: '＋10', to: quantity + 10 }, { label: '最大', to: maxQuantity },
  ];

  return (
    <section className="demo-card">
      <h2>兌換印記</h2>
      <p className="demo-desc">
        目標下面新增「兌換數量」：材料要 5 × 數量、手續費要 10 × 數量，改數量時手續費會重新自動填好。
        「最大」是依持有材料與手續費算出能換的最多個數。刺針印記已停用，不列入兌換。
      </p>
      <div className="shop-panel sigil-panel demo-panel">
        <div className="sigil-exchange-body">
          <p className="sigil-section-title">兌換目標</p>
          <div className="sigil-choices">
            {SIGIL_EXCHANGE_TYPES.map(type => (
              <button
                key={type} type="button" style={colorStyle(type)}
                className={`sigil-choice${type === target ? ' is-selected' : ''}`}
                onClick={() => { setTarget(type); setMessage(null); }}
              >
                <span className="sigil-choice-dot" />
                {sigilDisplay(type).name}
                <span className="sigil-choice-count">×{held[type]}</span>
              </button>
            ))}
          </div>

          <p className="sigil-section-title">兌換數量（最多 {maxQuantity}）</p>
          <div className="sigil-exchange-row demo-qty-row">
            <span className="sigil-exchange-name">{sigilDisplay(target).name}</span>
            {qtySteps.slice(0, 2).map(s => (
              <button key={s.label} type="button" className={s.label.length > 1 ? 'is-wide' : undefined}
                disabled={Math.max(1, Math.min(s.to, maxQuantity)) === quantity} onClick={() => changeQuantity(s.to)}>{s.label}</button>
            ))}
            <span className="sigil-exchange-amount">{quantity}</span>
            {qtySteps.slice(2).map(s => (
              <button key={s.label} type="button" className={s.label.length > 1 ? 'is-wide' : undefined}
                disabled={Math.max(1, Math.min(s.to, maxQuantity)) === quantity} onClick={() => changeQuantity(s.to)}>{s.label}</button>
            ))}
          </div>

          {renderGroup('材料', SIGIL_EXCHANGE_TYPES, inputs, setInputs, inputRequired, FULL_STEPS)}
          {renderGroup('手續費', SIGIL_EXCHANGE_FEE_TYPES, fee, setFee, feeRequired, FULL_STEPS)}

          <p className="sigil-cost">
            消耗：材料 ×{inputRequired} ＋ 手續費 ×{feeRequired}　獲得：{sigilDisplay(target).name} ×{quantity}
          </p>
        </div>
        <div className="sigil-footer">
          <span className={`sigil-footer-msg${(message == null && !check.ok) ? ' is-error' : ''}`}>
            {message ?? (check.ok ? '' : check.reason)}
          </span>
          <button className="sigil-apply" onClick={handleExchange} disabled={!check.ok}>兌換</button>
        </div>
      </div>
    </section>
  );
}

function Demo() {
  const [held, setHeld] = useState<Record<SigilType, number>>(START_HELD);
  return (
    <>
      <div className="demo-bar">
        <button type="button" onClick={() => setHeld(START_HELD)}>還原持有數</button>
      </div>
      <div className="demo-grid">
        <UsePanel held={held} setHeld={setHeld} />
        <ExchangePanel held={held} setHeld={setHeld} />
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
