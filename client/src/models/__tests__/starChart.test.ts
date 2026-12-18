/**
 * 星盤點數、配點／退點與效果加總（`56-star-chart.md`）；盤面結構見 `starBoardV2.test.ts`。
 */
import { describe, it, expect } from 'vitest';
import {
  STAR_CLASS_BOARDS, STAR_CLASS_ORDER, STAR_COMMON_BOARD, STAR_NODES, STAR_NODE_BY_ID,
  KEYSTONE_CAP, exceedsKeystoneCap, normalizeStarAllocation, planStarChart, starNeighbors, starPathTo, starPoints,
  starLearnedClassSkillIds, starRefundCostPerPoint, starSkillLevel, starStartNodeId, sumStarEffects, unspentStarPoints,
} from '../starChart';
import { CLASS_SKILLS } from '../classSkills';
import type { ClassName } from '../character';

describe('整份盤面（§ 56.6）', () => {
  it('整份盤面＝共通盤＋六職業小盤；各職業起點兩盤共用一個節點', () => {
    const classNodes = STAR_CLASS_ORDER.reduce((n, c) => n + STAR_CLASS_BOARDS[c].nodes.length, 0);
    expect(STAR_NODES).toHaveLength(STAR_COMMON_BOARD.nodes.length + classNodes - STAR_CLASS_ORDER.length);
    expect(STAR_NODE_BY_ID.size).toBe(STAR_NODES.length);
  });

  it('從任一職業起點都能到達所有節點', () => {
    for (const cls of STAR_CLASS_ORDER) {
      for (const n of STAR_NODES) expect(starPathTo(n.id, new Set([starStartNodeId(cls)])), `${cls} → ${n.id}`).not.toBeNull();
    }
  });

  it('命星是終點：不能經命星走到其他節點', () => {
    for (const n of STAR_NODES.filter(x => x.kind === 'keystone')) expect(starNeighbors(n.id)).toEqual([]);
  });

  it('每招職業技能：生效（等級門檻＝學習等級）→ 原支與分支各兩個等級節點', () => {
    for (const s of CLASS_SKILLS) {
      const nodes = STAR_NODES.filter(n => n.effects.some(e => e.key === `skill:${s.id}:learn` || e.key === `skill:${s.id}:level`));
      const learn = nodes.filter(n => n.effects[0].key.endsWith(':learn'));
      expect(learn, s.id).toHaveLength(1);
      expect(learn[0].requiredLevel, s.id).toBe(s.requiredLevel);
      const branches = s.className === 'warrior' ? 2 : 1;
      expect(nodes.length - 1, s.id).toBe(2 * (1 + branches));
      expect(nodes.filter(n => n !== learn[0]).every(n => n.requiredLevel === undefined), s.id).toBe(true);
    }
  });

  it('技能線節點文字：生效顯示學會；等級含冷卻（逐招指定的顯示秒數變化）', () => {
    const texts = (i: number, line = 'o') => ['learn', `${line}1`, `${line}2`].map(k => STAR_NODE_BY_ID.get(`knight-m${i}-${k}`)!.effects[0].text);
    expect(texts(1)).toEqual(['學會 裂傷斬', '裂傷斬 等級 +1、冷卻 20s → 14s', '裂傷斬 等級 +1、冷卻 14s → 8s']);
    expect(texts(1, 'branch')).toEqual(texts(1));
    expect(texts(5)[2]).toBe('血濺咒殺 等級 +1、冷卻 16s → 12s');
    expect(texts(0)).toEqual(['學會 盾擊', '盾擊 等級 +1、冷卻 −10%', '盾擊 等級 +1、冷卻 −10%']);
    expect(STAR_NODE_BY_ID.get('thief-m6-o1')!.effects[0].text).toBe('閃避反擊 等級 +1');
  });
});

describe('點數（§ 56.1）', () => {
  it('Lv10 開放，Lv N 共 N − 9 點', () => {
    expect(starPoints(9)).toBe(0);
    expect(starPoints(10)).toBe(1);
    expect(starPoints(75)).toBe(66);
    expect(starPoints(120)).toBe(111);
  });

  it('洗點每點＝等級 × 1000', () => {
    expect(starRefundCostPerPoint(75)).toBe(15000);
  });

  it('未點點數：未滿 Lv10 為 0；起點算已點', () => {
    expect(unspentStarPoints({ level: 9 })).toBe(0);
    expect(unspentStarPoints({ level: 10, starChart: [starStartNodeId('elf')] })).toBe(0);
    expect(unspentStarPoints({ level: 13, starChart: [starStartNodeId('elf')] })).toBe(3);
    expect(unspentStarPoints({ level: 13, starChart: [] })).toBe(4);
  });
});

describe('存檔整理', () => {
  it('丟掉不存在與不相連的節點', () => {
    expect(normalizeStarAllocation(['knight-start', 'knight-attack-p1', 'nope', 'elf-attack-p1'], 'knight', 50))
      .toEqual(['knight-start', 'knight-attack-p1']);
  });

  it('經由後點的節點仍相連者保留', () => {
    const chain = ['knight-attack-p3', 'knight-attack-p2', 'knight-attack-p1'];
    expect(new Set(normalizeStarAllocation(chain, 'knight', 50))).toEqual(new Set(['knight-start', ...chain]));
  });

  it('未開放為空；超出點數依 BFS 順序截斷且仍相連', () => {
    expect(normalizeStarAllocation(['knight-start'], 'knight', 9)).toEqual([]);
    const a = normalizeStarAllocation(['knight-attack-p1', 'knight-attack-p2', 'knight-attack-p3'], 'knight', 11);
    expect(a).toEqual(['knight-start', 'knight-attack-p1']);
  });
});

describe('效果加總（§ 56.4、§ 56.5）', () => {
  it('同 key 相加；起點沒有效果', () => {
    expect(STAR_NODE_BY_ID.get('knight-start')!.effects).toEqual([]);
    const { totals } = sumStarEffects(['knight-start', 'knight-attack-p1', 'knight-defense-p1', 'warrior-defense-p1'], 'knight');
    expect(totals.get('attr:STR')).toBe(1);
    expect(totals.get('attr:VIT')).toBe(2);
  });

  it('他職業的職業技能節點不生效', () => {
    const lv = STAR_NODES.find(n => n.id === 'thief-m4-o1')!;
    expect(sumStarEffects([lv.id], 'knight').totals.size).toBe(0);
    expect(starSkillLevel(sumStarEffects([lv.id], 'thief').totals, 'backstab')).toBe(2);
  });

  it('技能等級上限 III', () => {
    const ids = ['knight-m0-o1', 'knight-m0-o2', 'knight-m0-branch1', 'knight-m0-branch2'];
    expect(starSkillLevel(sumStarEffects(ids, 'knight').totals, 'shield-bash')).toBe(3);
    expect(starSkillLevel(new Map(), 'shield-bash')).toBe(1);
  });

  it('中心命星規則；盤面沒有基礎魔法節點', () => {
    const { totals, flags } = sumStarEffects(['center30'], 'elf');
    expect(flags.has('bloodPact')).toBe(true);
    expect(totals.get('mpPct')).toBe(-50);
    expect(STAR_NODES.some(n => n.effects.some(e => e.key.startsWith('magic:')))).toBe(false);
  });
});

describe('套用整份配點（§ 56.7）', () => {
  it('合法目標回傳整理後配點與要付費的退回點數', () => {
    const r = planStarChart(['knight-start', 'knight-attack-p1', 'knight-attack-p2'], ['knight-start', 'knight-defense-p1'], 'knight', 40);
    expect(r).toEqual({ allocated: ['knight-start', 'knight-defense-p1'], refunded: 2 });
  });

  it('斷開、缺起點、超出點數、型別錯誤一律拒絕', () => {
    expect(planStarChart([], ['knight-start', 'knight-attack-p2'], 'knight', 40)).toEqual({ error: 'invalid' });
    expect(planStarChart([], ['knight-attack-p1'], 'knight', 40)).toEqual({ error: 'invalid' });
    expect(planStarChart([], ['knight-start', 'knight-attack-p1', 'knight-attack-p2'], 'knight', 11)).toEqual({ error: 'points' });
    expect(planStarChart([], 'knight-start', 'knight', 40)).toEqual({ error: 'shape' });
    expect(planStarChart([], [1], 'knight', 40)).toEqual({ error: 'shape' });
  });
});

describe('命星上限（§ 56.6）', () => {
  const keystoneIds = STAR_COMMON_BOARD.nodes.filter(n => n.kind === 'keystone').map(n => n.id);
  /** 從騎士起點點到前 n 顆命星的整條路徑 */
  const pathToKeystones = (n: number) => {
    const allocated = new Set([starStartNodeId('knight')]);
    for (const id of keystoneIds.slice(0, n)) starPathTo(id, allocated)!.forEach(x => allocated.add(x));
    return [...allocated];
  };

  it(`最多 ${KEYSTONE_CAP} 顆（共通盤與職業小盤合計）：第 4 顆的路徑會被擋，整份配點不合法，存檔整理只留 3 顆`, () => {
    const three = pathToKeystones(3);
    const fourthPath = starPathTo(keystoneIds[3], new Set(three))!;
    expect(exceedsKeystoneCap(fourthPath, new Set(three))).toBe(true);
    const four = [...three, ...fourthPath];
    expect(planStarChart([], four, 'knight', 120)).toEqual({ error: 'keystones' });
    expect(normalizeStarAllocation(four, 'knight', 120).filter(id => keystoneIds.includes(id))).toHaveLength(3);
    expect(planStarChart([], three, 'knight', 120)).toMatchObject({ refunded: 0 });
    const classKeystonePath = starPathTo('warrior-dual-strike', new Set([starStartNodeId('warrior')]))!;
    expect(exceedsKeystoneCap(classKeystonePath, new Set(three))).toBe(true);
  });
});

describe('職業技能生效節點（§ 56.4、§ 56.5）', () => {
  const line = (cls: ClassName, i: number) => [`${cls}-m${i}-learn`, `${cls}-m${i}-o1`, `${cls}-m${i}-o2`];
  const withLine = (cls: ClassName, i: number) => [starStartNodeId(cls), ...line(cls, i)];

  it('等級未達生效節點門檻：整理時丟掉該節點與其後節點；路徑不經過', () => {
    expect(normalizeStarAllocation(withLine('thief', 4), 'thief', 49)).not.toContain('thief-m4-learn');
    expect(normalizeStarAllocation(withLine('thief', 4), 'thief', 50)).toEqual(expect.arrayContaining(line('thief', 4)));
    const atStart = new Set([starStartNodeId('thief')]);
    expect(starPathTo('thief-m4-o2', atStart, 49)).toBeNull();
    expect(starPathTo('thief-m4-o2', atStart, 50)).toHaveLength(3);
  });

  it('生效節點學會本職業技能；他職業的不算', () => {
    expect(starLearnedClassSkillIds(withLine('thief', 4), 'thief')).toEqual(['backstab']);
    expect(starLearnedClassSkillIds(line('thief', 4), 'knight')).toEqual([]);
  });

  it('同職業同級的生效節點只能點一個（`23-class-magic.md` § 23.1）', () => {
    const backstab = CLASS_SKILLS.find(d => d.id === 'backstab')!;
    const sameTier = { ...backstab, id: 'test-same-tier' };
    CLASS_SKILLS.push(sameTier);
    try {
      const fakeLearn = STAR_NODE_BY_ID.get('thief-m3-learn')!;
      const original = fakeLearn.effects[0];
      fakeLearn.effects[0] = { ...original, key: 'skill:test-same-tier:learn' };
      try {
        const both = [...withLine('thief', 4), ...line('thief', 3)];
        const kept = normalizeStarAllocation(both, 'thief', 120);
        expect(kept.filter(id => id === 'thief-m4-learn' || id === 'thief-m3-learn')).toHaveLength(1);
      } finally {
        fakeLearn.effects[0] = original;
      }
    } finally {
      CLASS_SKILLS.splice(CLASS_SKILLS.indexOf(sameTier), 1);
    }
  });
});
