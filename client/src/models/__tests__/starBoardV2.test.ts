import { describe, expect, it } from 'vitest';
import { STAR_V2_CLASSES, buildClassStarBoard, buildStarBoardV2, starV2StartId } from '../starBoardV2';
import {
  activeStarBoard, normalizeStarAllocation, planStarChart, starNodeById, starPathTo, starRefundSet,
} from '../starChart';
import { CLASS_SKILLS } from '../classSkills';
import { starEffectText, starTextForClass, summarizeStarChart } from '../starDisplay';
import { DUAL_STRIKE_DAMAGE_PERCENT, DUAL_WIELD_ATTACK_SPEED_PERCENT, SHIELD_EDGE_BLOCK_PENALTY, SHIELD_EDGE_DEFENSE_PERCENT } from '../../systems/combat';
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

describe('遊戲盤面（整份盤面）', () => {
  it('配點判定、路徑、退點讀整份盤面', () => {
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
    expect(own.rules).toEqual(['右手拿單手武器時，左手可以再拿一把單手武器；普攻與物理技能左右手輪流出手（每次用一把、傷害 100%），攻速 +10%；左手武器的詞綴、強化、隨機技能都生效', '戰吼・怒氣：不加攻擊力，改為持續期間每秒獲得怒氣']);
    expect(own.keystones).toEqual([{ name: '雙刃之星', flags: ['雙持時普攻與物理技能改成兩把武器同時出手，各打一下（原本是左右手輪流）', '沒有雙持的攻速 +10%；每把武器傷害 ×40%（兩把合計 80%）'] }]);
    expect(own.stats.every(r => r.value !== 0)).toBe(true);
    expect(summarizeStarChart(['warrior-m0-rage'], 'knight').rules).toEqual(['戰吼・怒氣：不加攻擊力，改為持續期間每秒獲得怒氣（不生效）']);
  });

  it('雙持線文字的數字與戰鬥常數一致', () => {
    const text = (id: string) => starNodeById(id)!.effects.map(e => e.text ?? '').join('；');
    expect(text('warrior-dual')).toContain(`攻速 +${DUAL_WIELD_ATTACK_SPEED_PERCENT}%`);
    expect(text('warrior-dual-strike')).toContain(`攻速 +${DUAL_WIELD_ATTACK_SPEED_PERCENT}%`);
    expect(text('warrior-dual-strike')).toContain(`×${DUAL_STRIKE_DAMAGE_PERCENT}%（兩把合計 ${DUAL_STRIKE_DAMAGE_PERCENT * 2}%）`);
  });
});

describe('星盤說明文字', () => {
  const byName = (name: string) => buildStarBoardV2().nodes.find(n => n.name === name)!;
  const lines = (name: string, classId?: ClassName) => byName(name).effects.map(e => starEffectText(e, classId));

  it('最大 MP／怒氣獲得依職業只顯示一邊；不給職業時原樣', () => {
    expect(lines('鐵壁', 'warrior')).toContain('怒氣獲得 +4%');
    expect(lines('鐵壁', 'knight')).toContain('最大 MP +4%');
    expect(lines('鐵壁')).toContain('最大 MP／怒氣獲得 +4%');
    const mpPoint = buildStarBoardV2().nodes.find(n => n.kind === 'point' && n.effects[0]?.key === 'mpPct')!;
    expect(starTextForClass(mpPoint.name, 'warrior')).not.toContain('MP');
    const id = buildStarBoardV2().nodes.find(n => n.name === '鐵壁')!.id;
    expect(summarizeStarChart([id], 'warrior').stats.map(r => r.label)).toContain('怒氣獲得');
    expect(summarizeStarChart([id], 'priest').stats.map(r => r.label)).toContain('最大 MP');
  });

  it('堅忍之星的迴避率顯示為比例', () => {
    expect(lines('堅忍之星')).toContain('迴避率 ×75%');
  });

  it('盾鋒之星寫出與戰鬥常數一致的數字', () => {
    expect(lines('盾鋒之星')).toEqual([
      `持盾時，盾牌防禦力（含強化）的 ${SHIELD_EDGE_DEFENSE_PERCENT}% 轉為額外攻擊力`,
      `格擋率 −${SHIELD_EDGE_BLOCK_PENALTY}（百分點）`,
    ]);
  });

  it('屠王者、爆擊回復、雙刀精通', () => {
    expect(lines('屠王者')).toEqual(['對 Boss、獨特魔物傷害 +10%']);
    expect(lines('爆擊回血')).toEqual(['爆擊時回復最大 HP 的 1%']);
    expect(lines('爆擊回魔')).toEqual(['爆擊時回復最大 MP 的 1%']);
    expect(byName('雙刀精通').effects.map(e => e.key)).toEqual(['weapon:雙刀:atkPct', 'weapon:雙刀:attackSpeedPct']);
  });
});
