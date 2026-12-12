import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAR_V2_CLASSES, buildClassStarBoard, buildStarBoardV2, starV2StartId } from '../starBoardV2';
import {
  STAR_NODES, activeStarBoard, normalizeStarAllocation, planStarChart, setActiveStarBoard, starNodeById, starPathTo, starRefundSet,
} from '../starChart';
import { CLASS_SKILLS } from '../classSkills';
import { summarizeStarChart } from '../starDisplay';
import type { ClassName } from '../character';

const V2 = buildStarBoardV2();

describe('整份盤面（共通盤＋六職業小盤）', () => {
  it('節點 id 不重複、連線兩端都存在', () => {
    const ids = new Set(V2.nodes.map(n => n.id));
    expect(ids.size).toBe(V2.nodes.length);
    for (const [a, b] of V2.edges) {
      expect(ids.has(a)).toBe(true);
      expect(ids.has(b)).toBe(true);
    }
  });

  it('職業小盤的根就是共通盤的職業起點', () => {
    for (const cls of STAR_V2_CLASSES) {
      const start = starV2StartId(cls);
      expect(V2.nodes.filter(n => n.id === start)).toHaveLength(1);
      expect(buildClassStarBoard(cls).nodes.some(n => n.id === start)).toBe(true);
    }
  });

  it('每個職業小盤內沒有座標重疊的節點', () => {
    for (const cls of STAR_V2_CLASSES) {
      const seen = new Map<string, string>();
      for (const n of buildClassStarBoard(cls).nodes) {
        const key = `${n.x},${n.y}`;
        expect(seen.get(key), `${cls}: ${n.id} 與 ${seen.get(key)} 重疊`).toBeUndefined();
        seen.set(key, n.id);
      }
    }
  });
});

describe('職業小盤技能線', () => {
  const lineIds = (cls: string, i: number) => buildClassStarBoard(cls as ClassName).edges
    .filter(([a]) => a === `${cls}-m${i}-learn`).map(([, b]) => b);

  it('一般職業每招兩條線：原支、分支', () => {
    expect(lineIds('knight', 0).sort()).toEqual(['knight-m0-branch', 'knight-m0-o1']);
  });

  it('戰士每招三條線：原支、智力分支、怒氣分支，各升到等級 III', () => {
    const board = buildClassStarBoard('warrior');
    const warriorSkills = CLASS_SKILLS.filter(s => s.className === 'warrior');
    warriorSkills.forEach((_, i) => {
      expect(lineIds('warrior', i).sort()).toEqual([`warrior-m${i}-branch`, `warrior-m${i}-o1`, `warrior-m${i}-rage`]);
      for (const id of [`warrior-m${i}-rage1`, `warrior-m${i}-rage2`, `warrior-m${i}-branch1`, `warrior-m${i}-branch2`]) {
        expect(board.nodes.find(n => n.id === id)?.effects[0].key).toMatch(/:level$/);
      }
    });
    expect(board.nodes.find(n => n.id === 'warrior-m0-rage')?.name).toBe('戰吼・怒氣分支');
    expect(board.nodes.find(n => n.id === 'warrior-m0-branch')?.name).toBe('戰吼・智力分支');
  });

  it('戰士雙持線：雙持 → 雙持精通 → 雙刃之星、盾鋒之星', () => {
    const board = buildClassStarBoard('warrior');
    const next = (id: string) => board.edges.filter(([a]) => a === id).map(([, b]) => b).sort();
    expect(next('warrior-dual')).toEqual(['warrior-dual-bonus']);
    expect(next('warrior-dual-bonus')).toEqual(['warrior-dual-strike', 'warrior-shield-edge']);
    for (const id of ['warrior-dual-strike', 'warrior-shield-edge']) {
      expect(board.nodes.find(n => n.id === id)?.kind).toBe('keystone');
    }
  });
});

describe('使用中盤面切到 season2', () => {
  beforeAll(() => setActiveStarBoard(V2));
  afterAll(() => setActiveStarBoard(null));

  it('配點判定、路徑、退點都讀使用中盤面', () => {
    expect(activeStarBoard().nodes).toHaveLength(V2.nodes.length);
    expect(starNodeById('warrior-dual')?.name).toBe('雙持');
    const start = new Set(['warrior-start']);
    expect(starPathTo('warrior-dual-bonus', start, 30)).toEqual(['warrior-dual', 'warrior-dual-bonus']);
    expect(starPathTo('warrior-dual-bonus', start, 29)).toBeNull();
    const allocated = new Set(['warrior-start', 'warrior-dual', 'warrior-dual-bonus']);
    expect(starRefundSet('warrior-dual', allocated, 'warrior').sort()).toEqual(['warrior-dual', 'warrior-dual-bonus']);
    expect(normalizeStarAllocation(['warrior-start', 'warrior-dual', 'warrior-dual-bonus'], 'warrior', 40))
      .toEqual(['warrior-start', 'warrior-dual', 'warrior-dual-bonus']);
    expect(planStarChart(['warrior-start'], ['warrior-start', 'warrior-dual'], 'warrior', 40)).toEqual({ allocated: ['warrior-start', 'warrior-dual'], refunded: 0 });
  });

  it('加成合計：機制型效果列在「效果」，命星的併入命星；他職業的標不生效', () => {
    const own = summarizeStarChart(['warrior-start', 'warrior-dual', 'warrior-dual-bonus', 'warrior-dual-strike', 'warrior-m0-learn', 'warrior-m0-rage'], 'warrior');
    expect(own.rules).toEqual(['左手可裝備單手武器（雙持）', '不加攻擊力，改為持續期間每秒怒氣 +—']);
    expect(own.keystones).toEqual([{ name: '雙刃之星', flags: ['雙持時每次出手左右手同時攻擊，兩把各結算一次', '取消雙持攻速 +10%；每把傷害 ×—%'] }]);
    expect(own.stats.every(r => r.value !== 0)).toBe(true);
    expect(summarizeStarChart(['warrior-m0-rage'], 'knight').rules).toEqual(['不加攻擊力，改為持續期間每秒怒氣 +—（不生效）']);
  });

  it('切回現行盤面', () => {
    setActiveStarBoard(null);
    expect(activeStarBoard().nodes).toBe(STAR_NODES);
    expect(starNodeById('warrior-dual')).toBeUndefined();
    setActiveStarBoard(V2);
  });
});
