/**
 * 旋風斬的旋轉刃光與武器轉圈（`48-vfx.md` § 48.7.9）。
 */
import { describe, it, expect } from 'vitest';
import { SKILL_FX_ART } from '../geometry';
import { SkillFxManager } from '../SkillFxManager';
import { whirlDurationMs } from '../drawSkillFx';
import { WhirlTracker } from '../whirlTracker';
import { playSkillFx } from '../playSkillFx';
import { resolveSkillFxPlan } from '../skillFxStyle';
import { CLASS_SKILLS } from '../../../../models/classSkills';
import { spinWeaponMotion, weaponAxis, weaponPose, WEAPON_ART } from '../../../entities/pawn/weaponGeometry';

const WHIRLWIND = CLASS_SKILLS.find(s => s.id === 'whirlwind')!.skill;

function run(fx: SkillFxManager, ms: number): void {
  for (let t = 0; t < ms; t += 16) fx.update(16);
}

describe('旋轉刃光', () => {
  it('長度＝最後一下的時點＋收尾；演完自己收掉', () => {
    const art = SKILL_FX_ART.whirl;
    const total = whirlDurationMs(art, 5, 1000);
    expect(total).toBe(4000 + Math.max(art.tailMs, art.pulseMs, art.fadeMs));

    const fx = new SkillFxManager();
    const handle = fx.spawn({ prototype: 'whirl', x: 0, y: 0, radiusTiles: 3, ticks: 5, tickMs: 1000 });
    run(fx, total - 100);
    expect(fx.isActive(handle)).toBe(true);
    run(fx, 200);
    expect(fx.isActive(handle)).toBe(false);
  });

  it('每一下：範圍內每個目標一個命中、武器轉圈；刃光不在這裡起動', () => {
    const fx = new SkillFxManager();
    const actions: string[] = [];
    const landed: number[] = [];
    playSkillFx(fx, {
      plan: resolveSkillFxPlan(WHIRLWIND),
      fromX: 0, fromY: 0, toX: 10, toY: 0,
      targets: [{ x: 10, y: 0, onLand: () => landed.push(0) }, { x: -10, y: 0, onLand: () => landed.push(1) }],
      onWeaponAction: kind => actions.push(kind),
    });
    expect(actions).toEqual(['spin']);
    expect(fx.activeCount).toBe(2);
    run(fx, 16);
    expect([...landed].sort()).toEqual([0, 1]);
  });
});

describe('WhirlTracker', () => {
  it('每幀跟著施法者；超過一個間隔半沒有下一下就收掉', () => {
    const fx = new SkillFxManager();
    const tracker = new WhirlTracker();
    const handle = fx.spawn({ prototype: 'whirl', x: 0, y: 0, radiusTiles: 3, ticks: 5, tickMs: 1000 });
    tracker.start(fx, 7, handle, 1000, 0);

    tracker.sync(fx, 500, () => ({ x: 40, y: 20 }));
    const g = fx.container.children.find(c => c.visible)!;
    expect([g.x, g.y]).toEqual([40, 20]);

    tracker.tick(7, 1000);
    tracker.sync(fx, 2400, () => ({ x: 40, y: 20 }));
    expect(fx.isActive(handle)).toBe(true);
    tracker.sync(fx, 2600, () => ({ x: 40, y: 20 }));
    expect(fx.isActive(handle)).toBe(false);
  });

  it('施法者不在了就收掉；同一人重新起動會先收掉上一段', () => {
    const fx = new SkillFxManager();
    const tracker = new WhirlTracker();
    const first = fx.spawn({ prototype: 'whirl', x: 0, y: 0, radiusTiles: 3, ticks: 5, tickMs: 1000 });
    tracker.start(fx, 7, first, 1000, 0);
    const second = fx.spawn({ prototype: 'whirl', x: 0, y: 0, radiusTiles: 3, ticks: 5, tickMs: 1000 });
    tracker.start(fx, 7, second, 1000, 0);
    expect(fx.isActive(first)).toBe(false);

    tracker.sync(fx, 100, () => null);
    expect(fx.isActive(second)).toBe(false);
  });
});

describe('武器轉圈', () => {
  const sword = WEAPON_ART.sword;
  const spin = spinWeaponMotion(sword.motion, 1, 600);

  it('沿用武器造型，弧線改成整圈、等速', () => {
    expect(spin).toMatchObject({ motion: 'swing', durationMs: 600, arcFrom: 0, arcTo: -360, steady: true, followDepth: true });
    const angleAt = (t: number) => weaponPose(spin, sword.geom, t, 0, 90).angle;
    const quarter = angleAt(spin.tWindup + (spin.tStrike - spin.tWindup) * 0.25) - angleAt(spin.tWindup);
    const half = angleAt(spin.tWindup + (spin.tStrike - spin.tWindup) * 0.5) - angleAt(spin.tWindup);
    expect(Math.abs(half)).toBeCloseTo(Math.abs(quarter) * 2, 5);
  });

  it('轉一圈會經過角色後方與前方（深度跟著當下角度換）', () => {
    const seen = new Set<boolean>();
    for (let t = spin.tWindup; t <= spin.tStrike; t += 0.02) {
      seen.add(weaponAxis(weaponPose(spin, sword.geom, t, 0, 90).angle - spin.tilt).behind);
    }
    expect(seen).toEqual(new Set([true, false]));
  });
});
