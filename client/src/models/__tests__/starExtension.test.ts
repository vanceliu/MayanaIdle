/**
 * 星盤技能延伸（`56-star-chart.md` § 56.5「技能延伸」）：同一招只能走一條線；強化／分支節點改寫技能；未接戰鬥的效果標示。
 */
import { describe, it, expect } from 'vitest';
import { CLASS_SKILLS } from '../classSkills';
import { STAR_NODES, normalizeStarAllocation, planStarChart, starPathTo, starStartNodeId } from '../starChart';
import { STAR_EXTENSION_ABILITIES, isStarEffectPending, starLineConflicts, starSkillLineOf } from '../starExtension';
import { resolveSkill } from '../skillStar';
import { instantiateFromTemplate } from '../skillTemplate';
import { summarizeStarChart } from '../starDisplay';
import type { ClassName } from '../character';

const K = (s: string) => `knight-m6-${s}`;
const vengeanceO = [K('learn'), K('o1'), K('o2'), K('boost')];
const vengeanceBranch = [K('learn'), K('branch'), K('branch1'), K('branch2')];

describe('同一招只能走一條線', () => {
  it('節點所在線：原支（含強化）、分支、怒氣分支', () => {
    expect(starSkillLineOf(K('boost'))).toEqual({ skill: 'knight-m6', line: 'o' });
    expect(starSkillLineOf(K('branch2'))).toEqual({ skill: 'knight-m6', line: 'branch' });
    expect(starSkillLineOf('warrior-m1-rage')).toEqual({ skill: 'warrior-m1', line: 'rage' });
    expect(starSkillLineOf(K('learn'))).toBeNull();
  });

  it('已走原支：分支不可點、路徑不經過；別招不受影響', () => {
    const allocated = new Set([starStartNodeId('knight'), K('learn'), K('o1')]);
    expect(starLineConflicts(K('branch'), allocated)).toBe(true);
    expect(starLineConflicts(K('o2'), allocated)).toBe(false);
    expect(starLineConflicts('knight-m5-branch', allocated)).toBe(false);
    expect(starPathTo(K('branch2'), allocated, 120)).toBeNull();
    expect(starPathTo(K('boost'), allocated, 120)).toEqual([K('o2'), K('boost')]);
  });

  it('整份配點含兩條線：存檔整理只留先走到的一條，套用不合法', () => {
    const both = [starStartNodeId('knight'), ...vengeanceO, ...vengeanceBranch.slice(1)];
    const kept = normalizeStarAllocation(both, 'knight', 120);
    const lines = new Set(kept.map(starSkillLineOf).filter(Boolean).map(l => l!.line));
    expect(lines.size).toBe(1);
    expect(planStarChart([], both, 'knight', 120)).toEqual({ error: 'invalid' });
    expect(planStarChart([], [starStartNodeId('knight'), ...vengeanceBranch], 'knight', 120)).toMatchObject({ refunded: 0 });
  });

  it('戰士三條線互斥', () => {
    const allocated = new Set([starStartNodeId('warrior'), 'warrior-m1-learn', 'warrior-m1-rage']);
    expect(starLineConflicts('warrior-m1-branch', allocated)).toBe(true);
    expect(starLineConflicts('warrior-m1-o1', allocated)).toBe(true);
    expect(starLineConflicts('warrior-m1-rage1', allocated)).toBe(false);
  });
});

describe('強化／分支節點改寫技能', () => {
  const vengeance = () => instantiateFromTemplate('vengeance')!;
  const owner = (starChart: string[]) => ({ className: 'knight' as ClassName, starChart: [starStartNodeId('knight'), ...starChart] });

  it('復仇之刃分支：增益改為固定攻擊力 +15%，不依已損失血量；等級節點照分支算', () => {
    const s = resolveSkill(vengeance(), [], owner(vengeanceBranch));
    expect(s.selfBuff?.scaleByMissingHp).toBeUndefined();
    expect(s.selfBuff?.modifiers).toEqual([{ stat: 'attack_power', value: 15, isPercent: true }]);
    expect(resolveSkill(vengeance(), [], owner(vengeanceO.slice(0, 3))).selfBuff?.scaleByMissingHp).toBeDefined();
  });

  it('血濺咒殺：原支強化打擊次數 +2，分支改走普攻公式', () => {
    const curse = () => instantiateFromTemplate('blood-curse')!;
    const base = resolveSkill(curse(), [], owner(['knight-m5-learn', 'knight-m5-o1', 'knight-m5-o2'])).randomHits!;
    expect(resolveSkill(curse(), [], owner(['knight-m5-learn', 'knight-m5-o1', 'knight-m5-o2', 'knight-m5-boost'])).randomHits).toBe(base + 2);
    expect(resolveSkill(curse(), [], owner(['knight-m5-learn', 'knight-m5-branch'])).power).toBe(0);
  });

  it('他職業點了不生效', () => {
    const s = resolveSkill(vengeance(), [], { className: 'elf', starChart: vengeanceBranch });
    expect(s.selfBuff?.scaleByMissingHp).toBeDefined();
  });

  it('對應表：每招的改寫都能套用（技能有變動）', () => {
    for (const [skillId, nodes] of Object.entries(STAR_EXTENSION_ABILITIES)) {
      expect(CLASS_SKILLS.some(d => d.id === skillId), skillId).toBe(true);
      for (const node of Object.keys(nodes)) {
        const cls = CLASS_SKILLS.find(d => d.id === skillId)!.className;
        const i = CLASS_SKILLS.filter(d => d.className === cls).sort((a, b) => a.classLevel - b.classLevel).findIndex(d => d.id === skillId);
        const plain = resolveSkill(instantiateFromTemplate(skillId)!, [], { className: cls, starChart: [`${cls}-m${i}-learn`] });
        const changed = resolveSkill(instantiateFromTemplate(skillId)!, [], { className: cls, starChart: [`${cls}-m${i}-learn`, `${cls}-m${i}-${node}`] });
        expect(JSON.stringify(changed), `${skillId} ${node}`).not.toBe(JSON.stringify(plain));
      }
    }
  });
});

describe('未接戰鬥的效果標「尚未生效」', () => {
  it('有對應改寫的強化／分支、條件型、爆擊類、命星規則與怒氣獲得% 生效', () => {
    expect(isStarEffectPending({ key: 'skill:vengeance:branch' })).toBe(false);
    expect(isStarEffectPending({ key: 'skill:vengeance:boost' })).toBe(false);
    expect(isStarEffectPending({ key: 'skill:battle-shout:boost' })).toBe(false);
    expect(isStarEffectPending({ key: 'weapon:劍:atkPct' })).toBe(false);
    expect(isStarEffectPending({ key: 'weapon:鈍器:vs:暈眩' })).toBe(false);
    expect(isStarEffectPending({ key: 'vs:流血' })).toBe(false);
    expect(isStarEffectPending({ key: 'onCrit:hp' })).toBe(false);
    expect(isStarEffectPending({ key: 'alwaysHit' })).toBe(false);
    expect(isStarEffectPending({ key: 'dualStrike' })).toBe(false);
    expect(isStarEffectPending({ key: 'shieldEdge:cost' })).toBe(false);
    expect(isStarEffectPending({ key: 'atkPct' })).toBe(false);
    expect(isStarEffectPending({ key: 'mpPct' })).toBe(false);
  });

  it('盤上所有節點的效果都已接進戰鬥', () => {
    expect(STAR_NODES.flatMap(n => n.effects.filter(e => isStarEffectPending(e)).map(e => `${n.id} ${e.key}`))).toEqual([]);
  });

  it('加成合計：尚未生效的列標出', () => {
    const sword = STAR_NODES.find(n => n.effects.some(e => e.key.startsWith('weapon:劍')))!;
    const sum = summarizeStarChart([sword.id, K('learn'), K('o1'), K('o2'), K('boost')], 'knight');
    expect(sum.stats.find(r => r.key.startsWith('weapon:劍'))?.pending).toBe(false);
    expect(sum.rules).toEqual(['復仇之刃強化：攻擊力加成上限提高、持續延長']);
    expect(summarizeStarChart(['warrior-m0-learn', 'warrior-m0-o1', 'warrior-m0-o2', 'warrior-m0-boost'], 'warrior').rules).toEqual(['戰吼強化：攻擊力加成、施放怒氣提高']);
    expect(summarizeStarChart([K('learn'), K('branch')], 'knight').rules).toEqual(['不滅戰意：固定攻擊力，不依已損失血量']);
  });
});
