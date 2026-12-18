/** 戰士怒氣（`23-class-magic.md` § 23.9） */
import { describe, it, expect } from 'vitest';
import {
  RAGE_DECAY_DELAY_MS, RAGE_DECAY_PER_SECOND, RAGE_MAX, markRageGain, RAGE_PER_HP_PERCENT, applyRageCostReduction, hasSkillRage, rageFromDamageTaken,
  resolveRageAfterAttack, resolveRageOnSelfCast, tickRageDecay, usesRage,
} from '../rage';
import { CLASS_SKILLS } from '../classSkills';
import type { ActiveEffect } from '../effect';
import type { Skill } from '../skill';

const skill = (id: string): Skill => ({ ...CLASS_SKILLS.find(s => s.id === id)!.skill, lastUsedAt: 0 });

describe('怒氣', () => {
  it('只有戰士使用怒氣', () => {
    expect(usesRage('warrior')).toBe(true);
    expect(usesRage('knight')).toBe(false);
  });

  it('被命中：每受到有效最大 HP 1% 的傷害得固定點數', () => {
    expect(rageFromDamageTaken(100, 1000)).toBe(10 * RAGE_PER_HP_PERCENT);
    expect(rageFromDamageTaken(0, 1000)).toBe(0);
  });

  it('戰吼：施放時怒氣 +30，上限 100', () => {
    expect(resolveRageOnSelfCast(skill('battle-shout'), 0).rage).toBe(30);
    expect(resolveRageOnSelfCast(skill('battle-shout'), 90).rage).toBe(RAGE_MAX);
  });

  it('怒擊：命中才得怒氣；旋風斬扣 30', () => {
    expect(resolveRageAfterAttack(skill('rage-strike'), 10, true)).toBe(30);
    expect(resolveRageAfterAttack(skill('rage-strike'), 10, false)).toBe(10);
    expect(resolveRageAfterAttack(skill('whirlwind'), 50, true)).toBe(20);
  });

  it('怒氣不足不能施放；狂暴需達 50', () => {
    expect(hasSkillRage(skill('whirlwind'), 29)).toBe(false);
    expect(hasSkillRage(skill('whirlwind'), 30)).toBe(true);
    expect(hasSkillRage(skill('berserk'), 49)).toBe(false);
    expect(hasSkillRage(skill('berserk'), 50)).toBe(true);
    expect(hasSkillRage(skill('rage-strike'), 0)).toBe(true);
  });

  it('狂暴：消耗全部怒氣，每點攻擊力 +0.5%，並帶怒氣消耗減半', () => {
    const { rage, modifiers } = resolveRageOnSelfCast(skill('berserk'), 80);
    expect(rage).toBe(0);
    expect(modifiers).toContainEqual({ stat: 'attack_power', value: 40, isPercent: true });
    expect(modifiers).toContainEqual({ stat: 'rage_cost_reduction', value: 50, isPercent: true });
  });

  it('狂暴期間職業魔法怒氣消耗減半', () => {
    const buff = { type: 'buff', target: 'player', startTime: 0, duration: Number.MAX_SAFE_INTEGER, modifiers: [{ stat: 'rage_cost_reduction', value: 50, isPercent: true }] } as ActiveEffect;
    expect(applyRageCostReduction(skill('whirlwind'), [buff]).rageCost).toBe(15);
    expect(applyRageCostReduction(skill('whirlwind'), []).rageCost).toBe(30);
  });

  it('減少：本 tick 有獲得怒氣不減並重置計時；距上次獲得 1.5 秒後每秒 5', () => {
    expect(RAGE_DECAY_DELAY_MS).toBe(1500);
    expect(RAGE_DECAY_PER_SECOND).toBe(5);
    expect(tickRageDecay(50, 3000, 1000, true)).toEqual({ rage: 50, idleMs: 0 });
    expect(tickRageDecay(50, 0, RAGE_DECAY_DELAY_MS, false).rage).toBe(50);
    expect(tickRageDecay(50, RAGE_DECAY_DELAY_MS, 1000, false).rage).toBe(45);
    expect(tickRageDecay(50, 1000, 1000, false).rage).toBe(47.5);
    expect(tickRageDecay(3, RAGE_DECAY_DELAY_MS, 1000, false).rage).toBe(0);
  });

  it('記一次獲得：計時歸零', () => {
    const loop = { rageIdleMs: 5000 };
    markRageGain(loop);
    expect(loop.rageIdleMs).toBe(0);
  });
});
