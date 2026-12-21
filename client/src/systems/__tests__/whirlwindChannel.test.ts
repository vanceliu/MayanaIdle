/** 旋風斬引導（`23-class-magic.md` § 23.9）：持續 5 秒、每秒一下，期間不做其他出手；範圍內沒怪也轉滿 5 秒；血量分支（節點 id 仍為 rage）同樣 5 下 5 秒（`56-star-chart.md` § 56.5） */
import { describe, it, expect, afterEach } from 'vitest';
import type { Character } from '../../models/character';
import type { MapData } from '../../models/mapControl';
import type { MonsterInstance } from '../../models/monster';
import type { MapMonster } from '../../stores/mapMonsterStore';
import type { Skill } from '../../models/skill';
import { CLASS_SKILLS } from '../../models/classSkills';
import { resolveSkill } from '../../models/skillStar';
import { setClockSource, gameNow } from '../../core/clock';
import { createArpgEngine, tickArpgEngine, type ArpgEvent, type ArpgTickInput, type PlayerAttackEvent } from '../arpgEngine';

const map: MapData = {
  id: 'test', name: 'Test', width: 10, height: 10,
  tiles: Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => 0)),
  spawnPoint: { x: 0, y: 0 },
};

const whirlwind = (): Skill => ({ ...CLASS_SKILLS.find(s => s.id === 'whirlwind')!.skill, lastUsedAt: 0 });

function warrior(): Character {
  return {
    userId: 1, name: '戰士', className: 'warrior', level: 40, exp: 0, expToNext: 100,
    hp: 500, mp: 0, rage: 100,
    baseAttributes: { STR: 16, AGI: 14, VIT: 16, SPI: 10, INT: 8, CHA: 10 },
    bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
    gold: 0, currentArea: 'dawn-plains', currentZone: 'newbie-neutral', currentRegion: 'dawn-plains', currentFloor: null,
    skills: [], areaEnteredAt: 0, createdAt: 0,
  };
}

function dummy(): MonsterInstance {
  return {
    templateId: 1, name: '木樁', level: 40, currentHp: 999999, maxHp: 999999,
    attackMin: 1, attackMax: 1, defense: 0, exp: 0,
    race: 'normal', size: 'small', element: 'none', isBoss: false,
    attackType: 'melee', attackRange: 1.5, attackInterval: 999999,
  };
}

function input(skill: Skill = whirlwind()): ArpgTickInput {
  const position = { x: 1, y: 0 };
  const mapMonster: MapMonster = {
    id: 'm1', position, targetPosition: { ...position }, speed: 0, path: [], pathIndex: 0,
    pathRecalcTimer: 0, moveTimer: 0, lastPathPlayerPos: { x: 0, y: 0 }, isBoss: false,
  };
  return {
    playerPos: { x: 0, y: 0 },
    character: warrior(),
    skills: [skill],
    activeEffects: [],
    equippedGear: [],
    combatRules: [{ id: 'r1', enabled: true, conditions: [], action: { type: 'skill', skillId: 'whirlwind' } }],
    mapMonsters: [mapMonster],
    monsterInstances: new Map([['m1', dummy()]]),
    map,
    deltaMs: 100,
    skipMonsters: true,
  };
}

afterEach(() => setClockSource(null));

describe('旋風斬引導', () => {
  it('施放後共打 5 下、每秒一下；後續下數標記為引導，期間不做其他出手', () => {
    let t = 100_000;
    setClockSource(() => t);
    const engine = createArpgEngine();
    const tickInput = input();
    const attacks: { at: number; event: PlayerAttackEvent }[] = [];
    for (let i = 0; i < 60; i++) {
      for (const e of tickArpgEngine(engine, tickInput)) {
        if (e.type === 'player_attack') attacks.push({ at: gameNow(), event: e });
      }
      t += 100;
    }
    const first = attacks.findIndex(a => !a.event.channelTick);
    const channel = attacks.slice(first, first + 5);
    expect(channel.map(a => !!a.event.channelTick)).toEqual([false, true, true, true, true]);
    expect(channel.slice(1).map((a, i) => a.at - channel[i].at)).toEqual([1000, 1000, 1000, 1000]);
    // 引導期間（第 1 下到第 5 下之間）沒有其他出手
    expect(attacks.filter(a => a.at > channel[0].at && a.at < channel[4].at && !a.event.channelTick)).toEqual([]);
  });

  it('第 1 下後範圍內沒怪：其餘 4 下改送引導中事件，仍每秒一下到 5 秒結束', () => {
    let t = 100_000;
    setClockSource(() => t);
    const engine = createArpgEngine();
    const tickInput = input();
    const events: { at: number; event: ArpgEvent }[] = [];
    for (let i = 0; i < 60; i++) {
      for (const e of tickArpgEngine(engine, tickInput)) {
        events.push({ at: gameNow(), event: e });
        if (e.type === 'player_attack' && !e.channelTick) tickInput.mapMonsters = [];
      }
      t += 100;
    }
    const start = events.find(e => e.event.type === 'player_attack')!;
    const pulses = events.filter(e => e.event.type === 'channel_pulse');
    expect(pulses.map(p => p.at - start.at)).toEqual([1000, 2000, 3000, 4000]);
    expect(events.filter(e => e.event.type === 'player_attack' && e.event.channelTick)).toEqual([]);
  });

  it('血量分支：沒有技能攻擊力也照樣引導，5 下每秒一下', () => {
    let t = 100_000;
    setClockSource(() => t);
    const rageLine = ['warrior-start', 'warrior-m2-learn', 'warrior-m2-rage', 'warrior-m2-rage1', 'warrior-m2-rage2'];
    const skill = resolveSkill(whirlwind(), [], { ...warrior(), starChart: rageLine });
    const engine = createArpgEngine();
    const tickInput = { ...input(skill), character: { ...warrior(), starChart: rageLine } };
    const attacks: { at: number; event: PlayerAttackEvent }[] = [];
    for (let i = 0; i < 60; i++) {
      for (const e of tickArpgEngine(engine, tickInput)) {
        if (e.type === 'player_attack') attacks.push({ at: gameNow(), event: e });
      }
      t += 100;
    }
    const first = attacks.findIndex(a => !a.event.channelTick);
    expect(first).toBeGreaterThanOrEqual(0);
    const channel = attacks.slice(first, first + 5);
    expect(channel.map(a => !!a.event.channelTick)).toEqual([false, true, true, true, true]);
    expect(channel.slice(1).map((a, i) => a.at - channel[i].at)).toEqual([1000, 1000, 1000, 1000]);
  });
});
