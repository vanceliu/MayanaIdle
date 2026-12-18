/** 近戰側的 MP 主題「鬥志」（`56-star-chart.md` § 56.4 力量區） */
import { describe, it, expect } from 'vitest';
import { STAR_NODES, starNeighbors, starStartNodeId } from '../starChart';

const node = (id: string) => STAR_NODES.find(n => n.id === id)!;
const effect = (id: string, key: string) => node(id).effects.find(e => e.key === key)?.value;
const steps = (from: string, to: string) => {
  const dist = new Map([[from, 0]]);
  const q = [from];
  while (q.length) {
    const id = q.shift()!;
    for (const nb of starNeighbors(id)) if (!dist.has(nb)) { dist.set(nb, dist.get(id)! + 1); q.push(nb); }
  }
  return dist.get(to);
};

describe('鬥志', () => {
  it('星座體質 +2、最大 MP／怒氣獲得 +3%；5 個星點各 +1%', () => {
    expect(node('C8-s').name).toBe('鬥志');
    expect([effect('C8-s', 'attr:VIT'), effect('C8-s', 'mpPct')]).toEqual([2, 3]);
    for (const id of ['C8-e', 'C8-r0', 'C8-r1', 'C8-r2', 'C8-r3']) expect(effect(id, 'mpPct')).toBe(1);
  });

  it('近戰側：盜賊、戰士比法系職業近', () => {
    const toTheme = (cls: Parameters<typeof starStartNodeId>[0]) => steps(starStartNodeId(cls), 'C8-e')!;
    expect(toTheme('thief')).toBeLessThan(toTheme('elementalist'));
    expect(toTheme('warrior')).toBeLessThan(toTheme('priest'));
  });
});

describe('騎士鐵壁、戰士蠻骨', () => {
  it('鐵壁防禦力 +4%、蠻骨最大 HP +4%；兩者都加最大 MP／怒氣獲得 +4%', () => {
    const effects = (name: string) => Object.fromEntries(STAR_NODES.find(x => x.name === name)!.effects.map(e => [e.key, e.value]));
    expect(effects('鐵壁')).toEqual({ defPct: 4, mpPct: 4 });
    expect(effects('蠻骨')).toEqual({ hpPct: 4, mpPct: 4 });
  });
});

describe('起點攻擊路星座', () => {
  const effects = (name: string) => Object.fromEntries(STAR_NODES.find(x => x.name === name)!.effects.map(e => [e.key, e.value]));

  it('騎士、戰士、盜賊、妖精：攻擊力 +2%、命中 +2', () => {
    for (const name of ['戰意', '怒鋒', '迅捷', '鷹目']) expect(effects(name)).toEqual({ atkPct: 2, hit: 2 });
  });

  it('元素師、牧師：魔法攻擊 +4%、主屬性 +1', () => {
    expect(effects('奧識')).toEqual({ matkPct: 4, 'attr:INT': 1 });
    expect(effects('聖輝')).toEqual({ matkPct: 4, 'attr:SPI': 1 });
  });
});
