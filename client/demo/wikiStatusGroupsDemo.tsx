/**
 * Wiki 技能頁「狀態種類」（`wiki-status-groups.html`）。資料取自 `sharedStatusGroups()`。
 * A 一組一列；B 一個來源一列，同組合併「種類」「規則」儲存格。
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sharedStatusGroups, type StatusGroup } from '../src/wiki/data/statusGroups';

type Layout = 'row' | 'source';

const LAYOUTS: { key: Layout; label: string }[] = [
  { key: 'row', label: 'A 一組一列' },
  { key: 'source', label: 'B 一個來源一列（列出效果）' },
];

const SECTION = { color: 'var(--text-primary)', margin: '16px 0 8px', fontFamily: 'var(--font-display)' } as const;
const NOTE = { color: 'var(--text-secondary)', margin: '0 0 8px', fontSize: 'var(--fs-sm)', lineHeight: 1.8 } as const;

const targetText = (g: StatusGroup) => (g.target === 'self' ? '自身' : '怪物');
const ruleText = (g: StatusGroup) => (g.refreshable ? '後施放覆蓋' : '效果中不能再施加');
const sourceText = (s: StatusGroup['sources'][number]) => (s.owner === '基礎魔法' ? s.name : `${s.name}（${s.owner}）`);

function RowLayout({ groups }: { groups: StatusGroup[] }) {
  return (
    <div className="wiki-table-wrap">
      <table className="wiki-table">
        <thead>
          <tr><th>狀態種類</th><th>對象</th><th>規則</th><th>共用的技能／道具</th></tr>
        </thead>
        <tbody>
          {groups.map(g => (
            <tr key={`${g.target}:${g.category}`}>
              <td><strong>{g.label}</strong></td>
              <td>{targetText(g)}</td>
              <td>{ruleText(g)}</td>
              <td style={{ whiteSpace: 'normal', textAlign: 'left' }}>{g.sources.map(sourceText).join('、')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SourceLayout({ groups }: { groups: StatusGroup[] }) {
  return (
    <div className="wiki-table-wrap">
      <table className="wiki-table">
        <thead>
          <tr><th>狀態種類</th><th>規則</th><th>技能／道具</th><th>來源</th><th>效果</th></tr>
        </thead>
        <tbody>
          {groups.flatMap(g => g.sources.map((s, i) => (
            <tr key={`${g.target}:${g.category}:${s.name}`}>
              {i === 0 && <td rowSpan={g.sources.length}><strong>{g.label}</strong><br />（{targetText(g)}）</td>}
              {i === 0 && <td rowSpan={g.sources.length}>{ruleText(g)}</td>}
              <td>{s.name}</td>
              <td>{s.owner}</td>
              <td>{s.effect}</td>
            </tr>
          )))}
        </tbody>
      </table>
    </div>
  );
}

function Demo() {
  const [layout, setLayout] = useState<Layout>('source');
  const groups = sharedStatusGroups();
  return (
    <div className="demo-page">
      <div className="demo-bar">
        排法：
        {LAYOUTS.map(l => (
          <button key={l.key} type="button" className={`affix-cat-chip${layout === l.key ? ' active' : ''}`} onClick={() => setLayout(l.key)}>{l.label}</button>
        ))}
      </div>

      <h3 style={SECTION}>狀態種類</h3>
      <p style={NOTE}>
        同一種狀態同時只會有一個：後施放的覆蓋前者，數值與持續時間都換成後者的（例：強化加速術之後再開加速術，攻速從 +40% 變回 +33%）。
        隊友施放的全隊增益也一樣。暈眩這類控場、流血這類持續傷害例外：效果還在時同類施放不上去。
        不同種類的狀態可以同時存在；下表以外的技能狀態各自一類，不會互蓋。
      </p>
      {layout === 'row' ? <RowLayout groups={groups} /> : <SourceLayout groups={groups} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
