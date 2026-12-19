import { describe, it, expect } from 'vitest';
import { buildStarView } from '../adminStarView';
import { KEYSTONE_CAP, STAR_NODES, starNeighbors, starPoints, starStartNodeId } from '../../../client/src/models/starChart';

const start = starStartNodeId('knight');
const neighbor = starNeighbors(start)[0];
const knightSkillNode = STAR_NODES.find(n => n.id === 'knight-m0-learn')!;
const keystone = STAR_NODES.find(n => n.kind === 'keystone' && n.flags?.length)!;
const indexOf = (id: string) => STAR_NODES.findIndex(n => n.id === id);

describe('管理介面角色查詢的星盤（`97-selfhosted-server.md` § 97.8）', () => {
  it('未滿開放等級：未開放、0 點', () => {
    expect(buildStarView({ className: 'knight', level: 7 })).toMatchObject({ unlocked: false, used: 0, total: 0, keystones: 0, summary: [] });
  });

  it('點數、命星數；共通盤與本職業小盤各一張，已點節點分別標出', () => {
    const view = buildStarView({ className: 'knight', level: 40, starChart: [start, neighbor, keystone.id, knightSkillNode.id] });
    expect(view).toMatchObject({ unlocked: true, used: 4, total: starPoints(40), keystones: 1, keystoneCap: KEYSTONE_CAP });
    const [common, cls] = view.boards;
    expect(view.boards.map(b => b.title)).toEqual(['共通盤', '騎士職業盤']);
    expect(common.svg.match(/class="star-node [^"]*is-allocated/g)).toHaveLength(3);
    expect(common.svg.match(/class="star-edge is-allocated"/g)).toHaveLength(1);
    expect(cls.svg.match(/class="star-node [^"]*is-allocated/g)).toHaveLength(2);
    expect(common.svg).toContain(`data-n="${indexOf(start)}"`);
    expect(cls.svg).toContain(`data-n="${indexOf(knightSkillNode.id)}"`);
    expect(view.tips).toHaveLength(STAR_NODES.length);
    expect(view.tips[indexOf(start)]).toMatchObject({ name: '騎士起點', kind: '起點', status: '已點' });
    expect(view.tips[indexOf('knight-m1-learn')].status).toBeUndefined();
  });

  it('加成合計分組；命星列出規則文字', () => {
    const { summary } = buildStarView({ className: 'knight', level: 40, starChart: [start, neighbor, keystone.id] });
    expect(summary.map(g => g.title)).toEqual(['屬性', '數值', '命星']);
    expect(summary[0].lines.every(l => l.value?.startsWith('+') && !l.inert)).toBe(true);
    expect(summary[2].lines).toEqual([{ text: expect.stringMatching(new RegExp(`^${keystone.name}：.+`)) }]);
  });

  it('機制型效果列在「效果」', () => {
    const { summary } = buildStarView({ className: 'warrior', level: 40, starChart: [starStartNodeId('warrior'), 'warrior-dual'] });
    expect(summary.find(g => g.title === '效果')?.lines).toEqual([{ text: '右手拿單手武器時，左手可以再拿一把單手武器；普攻與物理技能左右手輪流出手（每次用一把、傷害 100%），攻速 +10%；左手武器的詞綴、強化、隨機技能都生效' }]);
  });

  it('其他職業的職業魔法節點標為不生效（合計與 tooltip）', () => {
    const view = buildStarView({ className: 'elf', level: 40, starChart: [knightSkillNode.id] });
    const skills = view.summary.find(g => g.title === '技能')!;
    expect(skills.lines.every(l => l.inert)).toBe(true);
    expect(view.tips[indexOf(knightSkillNode.id)].lines.some(l => l.inert)).toBe(true);
    expect(buildStarView({ className: 'knight', level: 40, starChart: [knightSkillNode.id] }).summary.find(g => g.title === '技能')!.lines.every(l => !l.inert)).toBe(true);
  });
});
