/**
 * Wiki 地圖頁：Boss 與獨特魔物的出現方式說明（`wiki-map-spawn.html`）。怪物取自 seed，機率與時間讀常數。
 * 怪物表只留名稱、等級、標記三欄，其餘欄位與正式頁相同不影響比較。
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MONSTER_SEEDS } from '../src/db/seed';
import type { MonsterTemplate } from '../src/models/monster';
import { monsterRankMark, UNIQUE_SPAWN_NOTE } from '../src/wiki/monsterRankMark';
import { getAreaDisplayName } from '../src/wiki/hooks/useWikiData';
import { BOSS_SPAWN_MIN_MINUTES } from '../src/stores/mapMonsterStore';
import { getBossSpawnChance, getTimedUniqueSpawnChance } from '../src/systems/globalRates';
import { TIMED_UNIQUE_SLOT_MINUTES } from '../src/systems/uniqueSpawn';

type Layout = 'current' | 'list' | 'table';

const LAYOUTS: { key: Layout; label: string }[] = [
  { key: 'list', label: 'A 表格下條列' },
  { key: 'table', label: 'B 另一張「出現方式」表' },
  { key: 'current', label: '現行（一行通用說明）' },
];

const SAMPLE_AREAS = ['snow-field', 'snow-field-deep', 'demon-altar', 'dragon-valley-3f', 'ancient-dungeon-1f', 'ivory-tower-5f'];

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** 判定時刻列表：:00 起每 N 分鐘，超過 4 個以「…」結尾 */
function slotTimes(minutes: number): string {
  const times = Array.from({ length: 60 / minutes }, (_, i) => `:${String(i * minutes).padStart(2, '0')}`);
  return times.length > 4 ? `${times.slice(0, 3).join('、')}…` : times.join('、');
}

interface SpawnRule {
  names: string[];
  rank: string;
  rule: string;
  chance: string;
}

/** 同一張地圖的出現方式：Boss、隨機獨特魔物各一條；定時的同組合併一條 */
function spawnRules(monsters: readonly MonsterTemplate[]): SpawnRule[] {
  const rules: SpawnRule[] = [];
  const randomRule = `在此地圖待滿 ${BOSS_SPAWN_MIN_MINUTES} 分鐘後，每生一隻怪判定一次，場上最多 1 隻`;
  for (const m of monsters.filter(m => m.isBoss)) {
    rules.push({ names: [m.name], rank: 'Boss', rule: randomRule, chance: `每次 ${pct(getBossSpawnChance())}` });
  }
  for (const m of monsters.filter(m => m.isUnique && (m.spawnMode ?? 'random') === 'random')) {
    rules.push({ names: [m.name], rank: '獨特魔物', rule: randomRule, chance: `每次 ${pct(getBossSpawnChance())}` });
  }
  const every = monsters.filter(m => m.isUnique && m.spawnMode === 'every10min').map(m => m.name);
  if (every.length > 0) {
    const min = TIMED_UNIQUE_SLOT_MINUTES.every10min;
    rules.push({ names: every, rank: '獨特魔物', rule: `台灣時間每 ${min} 分鐘整（${slotTimes(min)}）出現${every.length > 1 ? '其中 1 隻' : ''}`, chance: pct(getTimedUniqueSpawnChance()) });
  }
  const group = monsters.filter(m => m.isUnique && m.spawnMode === 'quarterHourGroup').map(m => m.name);
  if (group.length > 0) {
    const min = TIMED_UNIQUE_SLOT_MINUTES.quarterHourGroup;
    rules.push({ names: group, rank: '獨特魔物', rule: `台灣時間每 ${min} 分鐘整（${slotTimes(min)}）全部同時出現`, chance: pct(getTimedUniqueSpawnChance()) });
  }
  return rules;
}

const NOTE = { color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)', margin: '8px 0 0' } as const;

function SpawnNotes({ monsters, layout }: { monsters: readonly MonsterTemplate[]; layout: Layout }) {
  if (layout === 'current') return monsters.some(m => m.isUnique) ? <p style={NOTE}>{UNIQUE_SPAWN_NOTE}</p> : null;
  const rules = spawnRules(monsters);
  if (rules.length === 0) return null;
  if (layout === 'list') {
    return (
      <ul style={{ ...NOTE, paddingLeft: 20, lineHeight: 1.8 }}>
        {rules.map(r => (
          <li key={r.names.join()}>
            <strong>{r.names.join('、')}</strong>（{r.rank}）：{r.rule}；機率 {r.chance}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <>
      <h4 style={{ color: 'var(--text-primary)', margin: '12px 0 6px', fontFamily: 'var(--font-display)' }}>出現方式</h4>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead><tr><th>怪物</th><th>出現方式</th><th>機率</th></tr></thead>
          <tbody>
            {rules.map(r => (
              <tr key={r.names.join()}>
                <td>{r.names.join('、')}（{r.rank}）</td>
                <td>{r.rule}</td>
                <td className="cell-number">{r.chance}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Demo() {
  const [layout, setLayout] = useState<Layout>('list');
  const [area, setArea] = useState(SAMPLE_AREAS[0]);
  const monsters = MONSTER_SEEDS.filter(m => m.area === area);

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
        地圖：
        {SAMPLE_AREAS.map(a => (
          <button key={a} type="button" className={`affix-cat-chip${a === area ? ' active' : ''}`} onClick={() => setArea(a)}>
            {getAreaDisplayName(a)}
          </button>
        ))}
      </div>
      <div className="demo-page">
        <h2 className="wiki-page-title">{getAreaDisplayName(area)}</h2>
        <h3 style={{ color: 'var(--text-primary)', margin: '16px 0 8px', fontFamily: 'var(--font-display)' }}>出沒怪物</h3>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead><tr><th>名稱</th><th>等級</th><th>Boss／獨特</th></tr></thead>
            <tbody>
              {monsters.map((m, i) => (
                <tr key={`${m.name}-${i}`}>
                  <td><a className="wiki-link" href="#">{m.name}</a></td>
                  <td className="cell-number">{m.level}</td>
                  <td className="cell-center">{monsterRankMark(m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <SpawnNotes monsters={monsters} layout={layout} />
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
