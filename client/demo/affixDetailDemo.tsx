/**
 * 裝備 tooltip Ctrl+Alt 詞綴說明（`affix-detail.html`）：不按／Alt 區間／Ctrl+Alt 詳細說明三種狀態。
 */
import { StrictMode, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import {
  formatAffixDisplayParts, getAffixTierTable, isDecimalAffixType, isSpecialAffixType, shouldBoldAffix,
  AFFIX_DEFINITIONS, SPECIAL_AFFIX_DEFINITIONS, getAffixDetail,
  type Affix, type AffixCategory, type AffixType, type AnyAffixType, type DisplayPart,
} from '../src/models/affix';
import { formatAbilityDisplayParts, type Ability, type AbilityTemplate } from '../src/models/ability';
import { formatUniqueAffixEffect, type UniqueAffix } from '../src/models/uniqueAffix';

type Mode = 'none' | 'range' | 'detail';

// ── 按鍵狀態：Alt → 區間，Ctrl+Alt → 說明 ─────────────────────────────
let mode: Mode = 'none';
const listeners = new Set<() => void>();
function setMode(next: Mode): void {
  if (next === mode) return;
  mode = next;
  for (const l of listeners) l();
}
const modeOf = (e: { altKey: boolean; ctrlKey: boolean }): Mode => (e.altKey ? (e.ctrlKey ? 'detail' : 'range') : 'none');
function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Alt' && e.key !== 'Control') return;
  e.preventDefault();
  setMode(modeOf(e));
}
window.addEventListener('keydown', onKey);
window.addEventListener('keyup', onKey);
window.addEventListener('pointermove', e => setMode(modeOf(e)));
window.addEventListener('blur', () => setMode('none'));
const useMode = () => useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => mode);

// ── 詞綴敘述：取自詞綴定義（`07-affix.md` § 7.4「敘述」欄） ─────────────
const DESC = (type: AnyAffixType): string | undefined => getAffixDetail(type);

// ── 假資料 ────────────────────────────────────────────────────────────
const mid = (type: AffixType, tier: number, category: AffixCategory): number => {
  const t = getAffixTierTable(type, category)[tier - 1];
  const v = (t.min + t.max) / 2;
  return isDecimalAffixType(type) ? Math.round(v * 10) / 10 : Math.round(v);
};

interface DemoItem {
  name: string;
  color: string;
  quality: number;
  category: AffixCategory;
  template: AbilityTemplate;
  ability?: Ability;
  unique?: UniqueAffix;
  affixes: Affix[];
}

const ITEMS: DemoItem[] = [
  {
    name: '破曉之刃 +6', color: '#EF4444', quality: 10, category: 'weapon',
    template: { slot: 'rightHand', tier: 6, smallMonsterDamage: 24, largeMonsterDamage: 20 },
    ability: { type: 'bonus_damage', params: { chance: 8, damage: 15 } },
    affixes: [
      { type: 'attack_splash', tier: 4, value: mid('attack_splash', 4, 'weapon') },
      { type: 'crit_rate', tier: 6, value: mid('crit_rate', 6, 'weapon') },
      { type: 'hit_down', tier: 3, value: mid('hit_down', 3, 'weapon') },
      { type: 'attack_lifesteal', tier: 2, value: mid('attack_lifesteal', 2, 'weapon'), sealed: true },
    ],
  },
  {
    name: '神諭項鍊', color: '#FACC15', quality: 0, category: 'necklace',
    template: { slot: 'necklace', tier: 7 },
    unique: { type: 'hit_heal', value: 18 },
    affixes: [
      { type: 'heal_effect', tier: 5, value: mid('heal_effect', 5, 'necklace') },
      { type: 'potion_effect', tier: 3, value: mid('potion_effect', 3, 'necklace') },
      { type: 'max_hp', tier: 4, value: mid('max_hp', 4, 'necklace') },
    ],
  },
  {
    name: '守護者斗篷', color: '#FB923C', quality: 5, category: 'shirtCloak',
    template: { slot: 'cloak', tier: 5 },
    affixes: [
      { type: 'on_hit_hp', tier: 3, value: mid('on_hit_hp', 3, 'shirtCloak') },
      { type: 'bonus_attribute', tier: 1, value: 1, attribute: 'STR' },
      { type: 'immune_poison', tier: 1, value: 0 },
    ],
  },
];

// ── 渲染 ──────────────────────────────────────────────────────────────
function Parts({ parts, showRange }: { parts: DisplayPart[]; showRange: boolean }) {
  return (
    <>
      {parts.map((p, i) => p.range
        ? showRange && <span key={i}>{' '}<span className="stat-range">{p.text}</span></span>
        : <span key={i}>{p.text}</span>)}
    </>
  );
}

/** Ctrl+Alt：詞綴行下方的說明 */
function Desc({ text }: { text: string }) {
  return <div className="demo-desc">{text}</div>;
}

function AffixRow({ affix: a, quality, category, mode: m }: { affix: Affix; quality: number; category: AffixCategory; mode: Mode }) {
  const special = isSpecialAffixType(a.type);
  const q = special ? 0 : quality;
  const desc = DESC(a.type);
  const cls = special
    ? `equip-detail-affix special${a.sealed ? ' sealed' : ''}`
    : `equip-detail-affix tier-${a.tier}${shouldBoldAffix(a, category) ? ' max-roll' : ''}${a.sealed ? ' sealed' : ''}`;
  return (
    <>
      <div className={cls}><Parts parts={formatAffixDisplayParts(a, q, undefined, category)} showRange={m === 'range'} /></div>
      {m === 'detail' && desc && <Desc text={desc} />}
    </>
  );
}

function DemoTooltip({ item, mode: m }: { item: DemoItem; mode: Mode }) {
  const abilityParts = item.ability ? formatAbilityDisplayParts(item.ability, item.template) : [];
  return (
    <div className="bag-tooltip">
      <div className="equip-detail">
        <div className="equip-detail-name" style={{ color: item.color }}>{item.name}</div>
        <div className="equip-detail-row">品質: {item.quality}%</div>
        {item.ability && (
          <div className="equip-detail-affixes equip-detail-ability">
            <div className="equip-detail-affix ability"><Parts parts={abilityParts} showRange={m === 'range'} /></div>
            {m === 'detail' && <Desc text="同種類的隨機技能裝備多件時，只有一件生效" />}
          </div>
        )}
        {item.unique && (
          <div className="equip-detail-affixes equip-detail-unique">
            <div className="equip-detail-affix unique">(獨) {formatUniqueAffixEffect(item.unique)}</div>
            {m === 'detail' && <Desc text="同類的 T7 獨有詞綴裝備多件時，只有一件生效" />}
          </div>
        )}
        <div className="equip-detail-affixes">
          {item.affixes.map((a, i) => <AffixRow key={i} affix={a} quality={item.quality} category={item.category} mode={m} />)}
        </div>
      </div>
    </div>
  );
}

/** 全部詞綴的敘述對照（審稿用） */
function DescTable() {
  const rows = [
    ...AFFIX_DEFINITIONS.map(d => ({ type: d.type, group: d.group, name: d.name, current: d.description })),
    ...SPECIAL_AFFIX_DEFINITIONS.map(d => ({ type: d.type, group: '特殊詞綴', name: d.name, current: d.description })),
  ];
  return (
    <table className="demo-table">
      <thead><tr><th>分組</th><th>詞綴</th><th>現行說明（§ 7.4）</th><th>Ctrl+Alt 敘述（提案）</th></tr></thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.type}><td>{r.group}</td><td>{r.name}</td><td>{r.current}</td><td>{DESC(r.type)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const MODE_LABEL: Record<Mode, string> = { none: '不按', range: '按住 Alt', detail: '按住 Ctrl+Alt' };

function App() {
  const held = useMode();
  const [forced, setForced] = useState<Mode | null>(null);
  const live = forced ?? held;
  return (
    <>
      <div className="demo-bar">
        <span>右欄：</span>
        <button className={forced === null ? 'on' : ''} onClick={() => setForced(null)}>跟著鍵盤（{MODE_LABEL[held]}）</button>
        {(['none', 'range', 'detail'] as Mode[]).map(m => (
          <button key={m} className={forced === m ? 'on' : ''} onClick={() => setForced(m)}>{MODE_LABEL[m]}</button>
        ))}
      </div>
      <div className="demo-grid">
        {(['none', 'range', 'detail'] as Mode[]).map(m => (
          <section key={m} className="demo-col">
            <h2>{MODE_LABEL[m]}</h2>
            {ITEMS.map(item => <DemoTooltip key={item.name} item={item} mode={m} />)}
          </section>
        ))}
        <section className="demo-col">
          <h2>右欄（{MODE_LABEL[live]}）</h2>
          {ITEMS.map(item => <DemoTooltip key={item.name} item={item} mode={live} />)}
        </section>
      </div>
      <h2 className="demo-title">全部詞綴敘述（審稿用）</h2>
      <DescTable />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
