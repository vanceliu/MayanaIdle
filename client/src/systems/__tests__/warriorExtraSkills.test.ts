/**
 * 戰士 8～10 級職業魔法：震地猛擊、飛斧投擲、不屈（`23-class-magic.md` § 23.9、`56-star-chart.md` § 56.5）。
 */
import { describe, it, expect } from 'vitest';
import { CLASS_SKILLS } from '../../models/classSkills';
import { resolveSkill } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { normalizeStarAllocation } from '../../models/starChart';
import { RAGE_HIT_GAIN_BONUS_STAT, resolveRageOnSelfCast } from '../../models/rage';
import { isInCone, resolveActionTargets } from '../targeting';
import { calculateMonsterAttack, getBuffMagicDamageReduction } from '../combat';
import type { Character } from '../../models/character';
import { CLASS_BASE_ATTRIBUTES } from '../../models/character';
import type { MonsterInstance } from '../../models/monster';
import type { ActiveEffect } from '../../models/effect';
import type { Skill } from '../../models/skill';

const zero = { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 };
const line = (i: number, kind: 'o' | 'branch' | 'rage') => kind === 'o'
  ? [`warrior-m${i}-learn`, `warrior-m${i}-o1`, `warrior-m${i}-o2`, `warrior-m${i}-boost`]
  : [`warrior-m${i}-learn`, `warrior-m${i}-${kind}`, `warrior-m${i}-${kind}1`, `warrior-m${i}-${kind}2`];
function char(starChart: string[], level = 70): Character {
  return {
    name: 'W', className: 'warrior', level, exp: 0, expToNext: 100, hp: 1000, mp: 0, rage: 0,
    baseAttributes: { ...CLASS_BASE_ATTRIBUTES.warrior }, bonusAttributes: { ...zero }, starChart: ['warrior-start', ...starChart],
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
    currentFloor: null, skills: [], areaEnteredAt: 0, createdAt: 0, userId: 1,
  };
}
const resolved = (id: string, starChart: string[]) => resolveSkill({ ...instantiateFromTemplate(id)!, lastUsedAt: 0 }, [], char(starChart));
const mod = (s: Skill, stat: string) => s.buffModifiers?.find(m => m.stat === stat)?.value;
const def = (id: string) => CLASS_SKILLS.find(s => s.id === id)!;

describe('定義', () => {
  it('戰士 10 招；8～10 級學習等級 Lv50／60／70', () => {
    expect(CLASS_SKILLS.filter(s => s.className === 'warrior')).toHaveLength(10);
    expect(['ground-slam', 'axe-throw', 'unyielding'].map(id => [def(id).classLevel, def(id).requiredLevel])).toEqual([[8, 50], [9, 60], [10, 70]]);
  });

  it('震地猛擊：45 ＋ 物理、怒氣 25、冷卻 8 秒、45° 扇形長 3 格最多 6 隻、減速攻速 −30% 6 秒', () => {
    expect(def('ground-slam').skill).toMatchObject({
      power: 45, physicalSnapshot: true, rageCost: 25, cooldown: 8000, aoeCenter: 'self', aoeRadius: 3, aoeAngle: 45, maxTargets: 6,
      applyDebuff: { category: 'slow', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }] },
    });
  });

  it('飛斧投擲：40 ＋ 物理、命中怒氣 +15、冷卻 6 秒、射程 6；不限武器', () => {
    expect(def('axe-throw').skill).toMatchObject({ power: 40, physicalSnapshot: true, rageGain: 15, cooldown: 6000, range: 6 });
    expect(def('axe-throw').skill.requiredWeaponType).toBeUndefined();
  });

  it('不屈：怒氣 30、冷卻 45 秒、減傷 30% 持續 10 秒', () => {
    const s = def('unyielding').skill;
    expect(s).toMatchObject({ type: 'buff', rageCost: 30, cooldown: 45000, buffDuration: 10000 });
    expect(mod(s as Skill, 'damageReduction')).toBe(30);
  });
});

describe('扇形判定（`41-arpg-combat.md` § 3.4）', () => {
  const at = (x: number, y: number) => ({ x, y });

  it('張角一半以內、長度以內才算', () => {
    expect(isInCone(at(0, 0), at(2, 0), at(3, 0), 3, 45)).toBe(true);
    expect(isInCone(at(0, 0), at(2, 0), at(2, 0.8), 3, 45)).toBe(true);
    expect(isInCone(at(0, 0), at(2, 0), at(2, 1), 3, 45)).toBe(false);
    expect(isInCone(at(0, 0), at(2, 0), at(3.5, 0), 3, 45)).toBe(false);
    expect(isInCone(at(0, 0), at(2, 0), at(-1, 0), 3, 45)).toBe(false);
  });

  it('主目標一定在第一個；扇形外的不打；最多 6 隻', () => {
    const candidates = [
      { id: 'main', position: at(2, 0) }, { id: 'front', position: at(1, 0) }, { id: 'side', position: at(0, 2) },
      { id: 'behind', position: at(-1, 0) },
    ];
    const ids = resolveActionTargets({
      candidates, playerPos: at(0, 0), primaryTargetId: 'main', action: { type: 'skill', skillId: 'ground-slam' },
      skills: [{ ...def('ground-slam').skill, lastUsedAt: 0 }], maxRange: 3,
    });
    expect(ids).toEqual(['main', 'front']);

    const crowd = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, position: at(1 + i * 0.2, 0) }));
    const capped = resolveActionTargets({
      candidates: crowd, playerPos: at(0, 0), primaryTargetId: 'm0', action: { type: 'skill', skillId: 'ground-slam' },
      skills: [{ ...def('ground-slam').skill, lastUsedAt: 0 }], maxRange: 3,
    });
    expect(capped).toHaveLength(6);
    expect(capped[0]).toBe('m0');
  });
});

describe('星盤三條線（等級 III）', () => {
  it('震地猛擊：原支長度 3 → 4；智力改魔法公式；怒氣每命中 1 隻 +3', () => {
    const boost = resolved('ground-slam', line(7, 'o'));
    expect([boost.aoeRadius, boost.range]).toEqual([4, 4]);
    expect(resolved('ground-slam', line(7, 'branch')).physicalSnapshot).toBe(false);
    expect(resolved('ground-slam', line(7, 'rage')).rageGainPerTarget).toBe(3);
  });

  it('飛斧投擲：原支技能攻擊力 ×1.2；智力改魔法公式且仍獲得怒氣；怒氣命中 +25', () => {
    expect(resolved('axe-throw', line(8, 'o')).power).toBe(48);
    const magic = resolved('axe-throw', line(8, 'branch'));
    expect([magic.physicalSnapshot, magic.rageGain]).toEqual([false, 15]);
    expect(resolved('axe-throw', line(8, 'rage')).rageGain).toBe(25);
  });

  it('不屈：原支減傷 40%、持續 13 秒；智力改只減魔法 40%；怒氣不消耗、被命中怒氣 ×2', () => {
    const boost = resolved('unyielding', line(9, 'o'));
    expect([mod(boost, 'damageReduction'), boost.buffDuration]).toEqual([40, 13000]);
    const magic = resolved('unyielding', line(9, 'branch'));
    expect([mod(magic, 'damageReduction'), mod(magic, 'magicDamageReduction')]).toEqual([undefined, 40]);
    const rage = resolved('unyielding', line(9, 'rage'));
    expect(rage.rageCost).toBeUndefined();
    expect(resolveRageOnSelfCast(rage, 0).modifiers).toContainEqual({ stat: RAGE_HIT_GAIN_BONUS_STAT, value: 100, isPercent: true });
  });
});

describe('同學習等級的兩招都能學（`23-class-magic.md` § 23.1）', () => {
  it('Lv50 可同時學破甲與震地猛擊；Lv49 都不行', () => {
    const wanted = ['warrior-start', 'warrior-m4-learn', 'warrior-m7-learn'];
    expect(normalizeStarAllocation(wanted, 'warrior', 50)).toEqual(expect.arrayContaining(wanted));
    expect(normalizeStarAllocation(wanted, 'warrior', 49)).toEqual(['warrior-start']);
  });
});

describe('只減魔法傷害（不屈智力分支）', () => {
  const effect = (stat: string, value: number): ActiveEffect => ({
    id: stat, sourceSkillId: stat, sourceSkillName: stat, category: stat, type: 'buff', target: 'player',
    modifiers: [{ stat, value, isPercent: true }], startTime: 0, duration: Number.MAX_SAFE_INTEGER, tags: [], name: stat, description: '',
  });
  const monster = (attackType: 'melee' | 'magic') => ({
    templateId: 1, name: '怪', level: 1, currentHp: 100, maxHp: 100, attackMin: 1000, attackMax: 1000, defense: 0, exp: 0,
    race: 'normal', size: 'small', element: 'none', isBoss: false, attackType, attackRange: 1.5, attackInterval: 1000, accuracy: 9999,
  }) as unknown as MonsterInstance;

  it('合計只算 magicDamageReduction', () => {
    expect(getBuffMagicDamageReduction([effect('magicDamageReduction', 40), effect('damageReduction', 30)])).toBe(40);
  });

  it('魔法攻擊受到的傷害降低，物理攻擊不變', () => {
    const c = char([]);
    const run = (type: 'melee' | 'magic', effects: ActiveEffect[]) => {
      for (let i = 0; i < 50; i++) {
        const r = calculateMonsterAttack(monster(type), c, [], effects);
        if (r.hit && !r.dodged && !r.log.message.startsWith('格擋')) return r.damage;
      }
      throw new Error('一直沒命中');
    };
    const shield = [effect('magicDamageReduction', 40)];
    expect(run('magic', shield)).toBeLessThan(run('magic', []));
    expect(run('melee', shield)).toBe(run('melee', []));
  });
});

describe('怒氣分支的每點加成隨技能等級成長（`56-star-chart.md` § 56.5）', () => {
  const rageLine = (i: number, nodes: number) => line(i, 'rage').slice(0, nodes);

  it('嗜血怒氣分支：每點普攻回血 I 0.075%／II 0.15%／III 0.25%，說明文字同步', () => {
    const at = (n: number) => resolved('bloodthirst', rageLine(3, n));
    expect([at(2).rageBonusPerPoint, at(3).rageBonusPerPoint, at(4).rageBonusPerPoint]).toEqual([0.075, 0.15, 0.25]);
    expect(at(2).buffEffect).toContain('+0.075%');
    expect(at(4).buffEffect).toContain('+0.25%');
  });

  it('狂暴怒氣分支：期間獲得的怒氣 I +30%／II +60%／III +100%；每點攻擊力不打折', () => {
    const at = (n: number) => resolved('berserk', rageLine(6, n));
    expect([at(2).rageGainBonusPercent, at(3).rageGainBonusPercent, at(4).rageGainBonusPercent]).toEqual([30, 60, 100]);
    expect([at(2).rageBonusPerPoint, at(4).rageBonusPerPoint]).toEqual([0.5, 0.5]);
    expect(at(2).buffEffect).toContain('×1.3');
    expect(at(4).buffEffect).toContain('×2');
  });

  it('狂暴原支的每點攻擊力也不打折', () => {
    expect(resolved('berserk', ['warrior-m6-learn']).rageBonusPerPoint).toBe(0.5);
  });
});
