import { describe, it, expect } from 'vitest';
import { scalePartyBuff, shareBuffWithParty } from '../partySupport';
import { CLASS_SKILLS } from '../../models/classSkills';
import { applyStarExtension } from '../../models/abilitySkill';
import { getClassTraits } from '../../wiki/data/classGuide';
import type { ActiveEffect } from '../../models/effect';
import type { Skill } from '../../models/skill';
import type { Session } from '../../stores/session';
import type { MapInstance } from '../mapInstance';

/** 戰吼分給隊友，隊友效果 80%（`23-class-magic.md` § 23.9） */

const shout: Skill = { ...CLASS_SKILLS.find(s => s.id === 'battle-shout')!.skill, lastUsedAt: 0 };

const shoutBuff = (modifiers: ActiveEffect['modifiers'], description = '施放時怒氣 +30，攻擊力 +10%，回血 +30'): ActiveEffect => ({
  id: 'buff-battle-shout-1', sourceSkillId: 'battle-shout', sourceSkillName: '戰吼', category: 'battle-shout',
  type: 'buff', target: 'player', modifiers, startTime: 0, duration: 20000, tags: [], name: '戰吼', description,
});

describe('戰吼是全隊技能，隊友效果 80%', () => {
  it('技能資料', () => {
    expect(shout).toMatchObject({ party: true, partyScale: 0.8 });
  });

  it('數值打 8 折，說明改寫成隊友拿到的數值', () => {
    const scaled = scalePartyBuff(shoutBuff(shout.buffModifiers), 0.8);
    expect(scaled.modifiers).toEqual([
      { stat: 'attack_power', value: 8, isPercent: true },
      { stat: 'hp_regen', value: 24, isPercent: false },
    ]);
    expect(scaled.description).toBe('攻擊力 +8%，回血 +24（隊友效果 80%）');
    expect(scaled.category).toBe('battle-shout');
  });

  it('星盤版本照施放者的數值打折', () => {
    const boosted = { stat: 'attack_power', value: 15, isPercent: true };
    expect(scalePartyBuff(shoutBuff([boosted]), 0.8).modifiers).toEqual([{ ...boosted, value: 12 }]);
    const rage = scalePartyBuff(shoutBuff([
      { stat: 'defense', value: 10, isPercent: false }, { stat: 'rage_per_second', value: 2, isPercent: false },
    ]), 0.8);
    expect(rage.modifiers?.map(m => m.value)).toEqual([8, 1.6]);
    expect(rage.description).toBe('防禦 +8，每秒怒氣 +1.6（隊友效果 80%）');
  });

  it('Wiki 戰士職業特色列出全隊戰吼', () => {
    expect(getClassTraits('warrior')).toContain('戰吼同時作用於同地圖的隊友，隊友效果 80%');
  });
});

describe('分給隊友', () => {
  function member(id: number, effects: ActiveEffect[] = []) {
    let state = { character: { id, hp: 100, name: `P${id}` }, activeEffects: effects, combatLogs: [] as { text: string }[] };
    const session = {
      game: { getState: () => state, setState: (p: object) => { state = { ...state, ...p }; } },
      mapControl: { getState: () => ({ playerPosition: { x: 0, y: 0 }, currentMap: {} }) },
    } as unknown as Session;
    return { session, state: () => state };
  }

  it('隊友收到打折的 buff 與戰鬥紀錄；同 category 後施放的覆蓋先前的', () => {
    const caster = member(1);
    const older = shoutBuff([{ stat: 'attack_power', value: 12, isPercent: true }]);
    const mate = member(2, [{ ...older, id: 'old-shout' }]);
    const inst = { members: [caster.session, mate.session] } as unknown as MapInstance;
    for (const m of inst.members) (m as { instance?: MapInstance }).instance = inst;

    shareBuffWithParty(caster.session, shout, shoutBuff(shout.buffModifiers));

    const shouts = mate.state().activeEffects.filter(e => e.category === 'battle-shout');
    expect(shouts).toHaveLength(1);
    expect(shouts[0].modifiers?.[0].value).toBe(8);
    expect(mate.state().combatLogs.at(-1)?.text).toBe('P1 對你施放 戰吼');
  });

  it('星盤分支照施放者的版本分給隊友', () => {
    const magic = applyStarExtension(shout, { type: 'shout_magic', params: { matk: 10 } });
    const caster = member(1);
    const mate = member(2);
    const inst = { members: [caster.session, mate.session] } as unknown as MapInstance;
    for (const m of inst.members) (m as { instance?: MapInstance }).instance = inst;

    shareBuffWithParty(caster.session, magic, shoutBuff(magic.buffModifiers, magic.buffEffect));

    expect(mate.state().activeEffects[0].modifiers).toEqual([{ stat: 'magic_attack_pct', value: 8, isPercent: true }]);
  });
});
