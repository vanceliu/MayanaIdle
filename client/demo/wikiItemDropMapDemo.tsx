/**
 * Wiki 道具頁「Boss、獨特魔物掉落」加出沒地圖（`wiki-item-drop-map.html`）。資料取自 seed。
 * 「一般素材」為現行「怪物掉落」表，作為對照；其餘為 Boss／獨特魔物來源的候選排法，C 為併進同一張「怪物掉落」表。
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ITEM_DEFINITIONS, DROP_TABLE_SEEDS, BOSS_DROP_TABLE_SEEDS, MONSTER_SEEDS } from '../src/db/seed';
import { getAreaDisplayName, getAreaDropRateText, getDropRate } from '../src/wiki/hooks/useWikiData';
import { monsterRank } from '../src/models/monster';
import { MONSTER_RANK_LABEL } from '../src/wiki/monsterRankMark';

type Layout = 'merged' | 'current' | 'column' | 'below';

const LAYOUTS: { key: Layout; label: string }[] = [
  { key: 'merged', label: 'C 併進「怪物掉落」表（同一般素材）' },
  { key: 'current', label: '現行（沒有地圖）' },
  { key: 'column', label: 'A 加一欄「出沒地圖」' },
  { key: 'below', label: 'B 地圖寫在怪物名底下' },
];

const SAMPLE_ITEMS = ['血祭聖杯', '獄卒長之鑰', '女王毒牙', '雪地之主的凍心', '高等妖魔角'];

const SECTION = { color: 'var(--text-primary)', margin: '16px 0 8px', fontFamily: 'var(--font-display)' } as const;
const NOTE = { color: 'var(--text-secondary)', marginBottom: 8 } as const;

/** C 的來源註記：`獨特魔物：名稱`／`Boss：名稱` */
function sourceTag(name: string): string {
  const monster = MONSTER_SEEDS.find(m => m.name === name);
  return `${monster && monsterRank(monster) === 'unique' ? MONSTER_RANK_LABEL.unique : 'Boss'}：${name}`;
}

function bossSourceLabel(name: string): string {
  const monster = MONSTER_SEEDS.find(m => m.name === name);
  return monster && monsterRank(monster) === 'unique' ? `${name}（${MONSTER_RANK_LABEL.unique}）` : name;
}

/** 同名怪物的所有出沒地圖（多樓層各一筆 seed） */
function monsterAreas(name: string): string[] {
  return [...new Set(MONSTER_SEEDS.filter(m => m.name === name).map(m => m.area))];
}

function AreaLinks({ name }: { name: string }) {
  const areas = monsterAreas(name);
  if (areas.length === 0) return <>—</>;
  return (
    <>
      {areas.map((area, i) => (
        <span key={area}>
          {i > 0 && '、'}
          <a className="wiki-link" href={`#/wiki/maps/${area}`}>{getAreaDisplayName(area)}</a>
        </span>
      ))}
    </>
  );
}

const amountText = (d: { minAmount?: number; maxAmount?: number }) => (d.minAmount && d.maxAmount ? `${d.minAmount}~${d.maxAmount}` : '1');

function AreaDropTable({ itemId }: { itemId: number }) {
  const rows = DROP_TABLE_SEEDS.filter(d => d.itemTemplateId === itemId);
  if (rows.length === 0) return null;
  return (
    <>
      <p style={NOTE}>怪物掉落：</p>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead><tr><th>區域</th><th>掉落機率</th><th>數量</th></tr></thead>
          <tbody>
            {rows.map((d, i) => (
              <tr key={`${d.area}-${i}`}>
                <td><a className="wiki-link" href={`#/wiki/maps/${d.area}`}>{getAreaDisplayName(d.area)}</a></td>
                <td className="cell-number">{getAreaDropRateText(d)}</td>
                <td className="cell-number">{amountText(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** C：Boss／獨特魔物來源展開成每個出沒地圖一列，與區域掉落同一張表 */
function MergedDropTable({ itemId }: { itemId: number }) {
  const areaRows = DROP_TABLE_SEEDS.filter(d => d.itemTemplateId === itemId)
    .map(d => ({ key: `a-${d.area}`, area: d.area, source: null as string | null, rate: getAreaDropRateText(d), amount: amountText(d) }));
  const bossRows = BOSS_DROP_TABLE_SEEDS.filter(d => d.itemTemplateId === itemId)
    .flatMap(d => monsterAreas(d.bossName).map(area => ({ key: `b-${d.bossName}-${area}`, area, source: sourceTag(d.bossName), rate: getDropRate(d.dropValue), amount: amountText(d) })));
  const rows = [...areaRows, ...bossRows];
  if (rows.length === 0) return null;
  return (
    <>
      <p style={NOTE}>怪物掉落：</p>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead><tr><th>區域</th><th>掉落機率</th><th>數量</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td>
                  <a className="wiki-link" href={`#/wiki/maps/${r.area}`}>{getAreaDisplayName(r.area)}</a>
                  {r.source && <>（{r.source}）</>}
                </td>
                <td className="cell-number">{r.rate}</td>
                <td className="cell-number">{r.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function BossDropTable({ itemId, layout }: { itemId: number; layout: Layout }) {
  const rows = BOSS_DROP_TABLE_SEEDS.filter(d => d.itemTemplateId === itemId);
  if (rows.length === 0) return null;
  return (
    <>
      <p style={{ ...NOTE, marginTop: 12 }}>Boss、獨特魔物掉落：</p>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead>
            <tr>
              <th>怪物</th>
              {layout === 'column' && <th>出沒地圖</th>}
              <th>掉落機率</th>
              <th>數量</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d, i) => (
              <tr key={`${d.bossName}-${i}`}>
                <td>
                  {bossSourceLabel(d.bossName)}
                  {layout === 'below' && (
                    <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-dim)', marginTop: 2 }}>
                      出沒：<AreaLinks name={d.bossName} />
                    </div>
                  )}
                </td>
                {layout === 'column' && <td><AreaLinks name={d.bossName} /></td>}
                <td className="cell-number">{getDropRate(d.dropValue)}</td>
                <td className="cell-number">{amountText(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Demo() {
  const [layout, setLayout] = useState<Layout>('merged');
  const [itemName, setItemName] = useState(SAMPLE_ITEMS[0]);
  const item = ITEM_DEFINITIONS.find(i => i.name === itemName);

  return (
    <>
      <div className="demo-bar">
        {LAYOUTS.map(l => (
          <button key={l.key} type="button" className={`affix-cat-chip${l.key === layout ? ' active' : ''}`} onClick={() => setLayout(l.key)}>
            {l.label}
          </button>
        ))}
      </div>
      <div className="demo-bar">
        道具：
        {SAMPLE_ITEMS.map(name => (
          <button key={name} type="button" className={`affix-cat-chip${name === itemName ? ' active' : ''}`} onClick={() => setItemName(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="demo-page">
        <h2 className="wiki-page-title">{itemName}</h2>
        <h3 style={SECTION}>取得方式</h3>
        {item ? (
          <>
            {layout === 'merged' ? <MergedDropTable itemId={item.id} /> : (
              <>
                <AreaDropTable itemId={item.id} />
                <BossDropTable itemId={item.id} layout={layout} />
              </>
            )}
          </>
        ) : <p className="wiki-empty">找不到道具：{itemName}</p>}
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
