import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pickDropTemplate, rollBossDrops } from '../drops';
import { CLASS_MAIN_WEAPON_TYPES } from '../../models/classMainWeapon';
import { CLASS_NAMES_ZH, type ClassName } from '../../models/character';
import type { WeaponType } from '../../models/equipment';
import { createSeededSource, reseed, setRandomSource } from '../../core/rng';
import { db } from '../../testing/testDb';

/** 武器掉落的職業偏向（`27-drop-table.md` § 27.1、`06-equipment.md` § 6.7） */

type T = { name: string; slot: string; type: string };
const BOW: T = { name: '弓', slot: 'rightHand', type: 'bow' };
const STAFF: T = { name: '杖', slot: 'rightHand', type: 'staff' };
const TWO_HAND_STAFF: T = { name: '雙手杖', slot: 'rightHand', type: 'twoHandStaff' };
const BOOK: T = { name: '魔導書', slot: 'leftHand', type: 'magicBook' };

/** 依序回傳指定擲值 */
function sequence(...values: number[]) {
  let i = 0;
  setRandomSource(() => values[i++] ?? 0);
}

afterEach(() => reseed(1));

describe('主力武器類型對照 § 6.7 表', () => {
  const doc = readFileSync(resolve(__dirname, '../../../../docs/design/06-equipment.md'), 'utf-8');
  const table = doc.split('### 職業武器類型偏好')[1].split('- 「主力」')[0];
  const rows = table.split('\n').filter(l => l.startsWith('|') && !/^\|\s*-/.test(l))
    .map(l => l.split('|').slice(1, -1).map(c => c.trim()));
  const header = rows[0];
  const TYPE: Record<string, WeaponType> = {
    單手劍: 'sword', 單手斧: 'axe', 單手鈍器: 'mace', 法杖: 'staff', 雙手劍: 'twoHandSword', 雙手斧: 'twoHandAxe',
    弓: 'bow', 雙手法杖: 'twoHandStaff', 雙刀: 'dualBlade', 鋼爪: 'claw',
  };

  for (const [cls, zh] of Object.entries(CLASS_NAMES_ZH) as [ClassName, string][]) {
    it(`${zh}：表上標「主力」的右手武器類型`, () => {
      const col = header.indexOf(zh);
      expect(col, `§ 6.7 表缺 ${zh} 欄`).toBeGreaterThan(0);
      const main = rows.slice(1).filter(r => TYPE[r[0]] && r[col].startsWith('主力')).map(r => TYPE[r[0]]);
      expect([...CLASS_MAIN_WEAPON_TYPES[cls]].sort()).toEqual(main.sort());
    });
  }
});

describe('pickDropTemplate', () => {
  const pool = [BOW, STAFF, TWO_HAND_STAFF, BOOK];

  it('抽到右手武器且擲中 50%：改從主力類型重抽', () => {
    sequence(0, 0.49, 0.6); // 先抽到弓 → 重抽 → 主力池 [杖, 雙手杖] 的第 2 件
    expect(pickDropTemplate(pool, 'elementalist')).toBe(TWO_HAND_STAFF);
  });

  it('沒擲中 50%：維持原本抽到的', () => {
    sequence(0, 0.5);
    expect(pickDropTemplate(pool, 'elementalist')).toBe(BOW);
  });

  it('副手不重抽', () => {
    sequence(0.99, 0);
    expect(pickDropTemplate(pool, 'elementalist')).toBe(BOOK);
  });

  it('不知道取得者職業：均勻抽', () => {
    sequence(0, 0);
    expect(pickDropTemplate(pool)).toBe(BOW);
  });

  it('候選內沒有主力類型：維持原本抽到的', () => {
    sequence(0, 0, 0);
    expect(pickDropTemplate([BOW, BOOK], 'priest')).toBe(BOW);
  });

  it('元素師抽到杖類的比例高於弓（固定種子 4000 次）', () => {
    setRandomSource(createSeededSource(42));
    const pool2 = [BOW, BOW, BOW, STAFF, TWO_HAND_STAFF];
    let staves = 0;
    let bows = 0;
    for (let i = 0; i < 4000; i++) {
      const t = pickDropTemplate(pool2, 'elementalist');
      if (t.type === 'bow') bows++;
      else staves++;
    }
    // 均勻抽時弓 60%、杖類 40%；偏向後弓 30%、杖類 70%
    expect(staves).toBeGreaterThan(bows);
  });
});

describe('Boss 掉落套用職業偏向（§ 27.6）', () => {
  beforeEach(async () => {
    await db.bossDropTables.clear();
    await db.equipmentTemplates.clear();
    await db.equipmentInstances.clear();
  });

  it('元素師擊殺：抽到弓後 50% 改成杖', async () => {
    await db.bossDropTables.bulkAdd([
      { bossName: 'W', equipmentPool: 'weapon', tier: 5, dropValue: 1000, itemType: 'equipment' },
    ] as never[]);
    await db.equipmentTemplates.bulkAdd([
      { name: 'W-弓', type: 'bow', slot: 'rightHand', tier: 5, acquireType: 'craft' },
      { name: 'W-杖', type: 'staff', slot: 'rightHand', tier: 5, acquireType: 'craft' },
    ] as never[]);
    const rest = createSeededSource(3);
    // 命中、選武器、抽到弓（index 0）、重抽擲中、主力池第 1 件
    const head = [0, 0, 0, 0.1, 0];
    let i = 0;
    setRandomSource(() => (i < head.length ? head[i++] : rest()));
    const result = await rollBossDrops('W', 1, 55, undefined, undefined, undefined, 'elementalist');
    expect(result.items.filter(it => it.type === 'equipment').map(it => it.name)).toEqual(['W-杖']);
  });
});
