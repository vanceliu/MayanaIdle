import { describe, it, expect } from 'vitest';
import {
  evaluateCombatScript, evaluatePersistentScript,
  type CombatScriptContext, type PartyScriptView, type PersistentScriptContext,
} from '../scriptRunner';
import { createPlayerCombatContext, tickPlayerCombat, type AttackConfig, type MonsterInfo } from '../playerCombatFSM';
import { partyScriptView, leaderPosition } from '../partySupport';
import { FOLLOW_LEADER_STOP_DISTANCE, type CombatRule, type PersistentCondition, type PersistentRule } from '../../models/scriptEngine';
import { TALENT_RULE_DEFS } from '../../db/seed/talentSeeds';
import { defaultParams } from '../../models/talentParams';
import type { MapData } from '../../models/mapControl';
import type { Session } from '../../stores/session';
import type { MapInstance } from '../mapInstance';

/** 隊伍條件（`51-auto-talent.md` § 51.4.5）與跟隨隊長（§ 51.4.9） */

const party = (over: Partial<PartyScriptView> = {}): PartyScriptView =>
  ({ teammateTargetHpPercents: [], leaderDistance: null, ...over });

function persistentCtx(over: Partial<PersistentScriptContext> = {}): PersistentScriptContext {
  return {
    character: { hp: 100, mp: 500, level: 30 } as never,
    effectiveMaxHp: 100,
    effectiveMaxMp: 500,
    bagItems: [],
    skills: [],
    activeEffects: [],
    lastPotionUsedAt: 0,
    now: 100000,
    ...over,
  } as PersistentScriptContext;
}

const followRule = (conditions: PersistentCondition[]): PersistentRule =>
  ({ id: 'r', enabled: true, conditions, action: { type: 'follow_leader' } });

describe('隊伍條件與跟隨隊長的定義', () => {
  it('三個隊伍條件與跟隨隊長都是戰鬥 ∪ 常駐', () => {
    for (const ruleId of ['party_target_hp_below', 'party_target_hp_above', 'leader_distance_gt']) {
      expect(TALENT_RULE_DEFS.find(d => d.ruleId === ruleId)).toMatchObject({
        kind: 'condition', appliesTo: ['combat', 'persistent'], group: 'party',
      });
    }
    expect(TALENT_RULE_DEFS.find(d => d.ruleId === 'follow_leader')).toMatchObject({
      kind: 'action', appliesTo: ['combat', 'persistent'], group: 'movement',
    });
  });
});

describe('任一隊友的目標 HP', () => {
  const below = (value: number): PersistentCondition => ({ type: 'party_target_hp_below', value });
  const above = (value: number): PersistentCondition => ({ type: 'party_target_hp_above', value });
  const leaderFar = party({ leaderDistance: 10 });

  it('任一位隊友的目標低於門檻就成立，與自己的 HP 無關', () => {
    const view = { ...leaderFar, teammateTargetHpPercents: [80, 25] };
    expect(evaluatePersistentScript([followRule([below(30)])], persistentCtx({ party: view }))?.type).toBe('follow_leader');
    expect(evaluatePersistentScript([followRule([below(20)])], persistentCtx({ party: view }))).toBeNull();
  });

  it('高於門檻同理', () => {
    const view = { ...leaderFar, teammateTargetHpPercents: [80, 25] };
    expect(evaluatePersistentScript([followRule([above(70)])], persistentCtx({ party: view }))?.type).toBe('follow_leader');
    expect(evaluatePersistentScript([followRule([above(90)])], persistentCtx({ party: view }))).toBeNull();
  });

  it('沒有隊伍、或隊友都沒有目標時不成立', () => {
    expect(evaluatePersistentScript([followRule([below(100)])], persistentCtx())).toBeNull();
    expect(evaluatePersistentScript([followRule([below(100)])], persistentCtx({ party: leaderFar }))).toBeNull();
  });
});

describe('與隊長距離與跟隨隊長的可執行條件', () => {
  const far = (value: number): PersistentCondition => ({ type: 'leader_distance_gt', value });

  it('距離超過 N 格才成立', () => {
    expect(evaluatePersistentScript([followRule([far(8)])], persistentCtx({ party: party({ leaderDistance: 9 }) }))?.type).toBe('follow_leader');
    expect(evaluatePersistentScript([followRule([far(8)])], persistentCtx({ party: party({ leaderDistance: 8 }) }))).toBeNull();
  });

  it('沒有可跟的隊長時條件與動作都不成立', () => {
    expect(evaluatePersistentScript([followRule([far(1)])], persistentCtx({ party: party() }))).toBeNull();
    expect(evaluatePersistentScript([followRule([])], persistentCtx({ party: party() }))).toBeNull();
    expect(evaluatePersistentScript([followRule([])], persistentCtx())).toBeNull();
  });

  it('已在停止距離內時不執行；常駐不需要在戰鬥中', () => {
    const near = persistentCtx({ party: party({ leaderDistance: FOLLOW_LEADER_STOP_DISTANCE }), inCombat: false });
    expect(evaluatePersistentScript([followRule([])], near)).toBeNull();
    const away = persistentCtx({ party: party({ leaderDistance: FOLLOW_LEADER_STOP_DISTANCE + 1 }), inCombat: false });
    expect(evaluatePersistentScript([followRule([])], away)?.type).toBe('follow_leader');
  });

  it('戰鬥天賦同樣判定', () => {
    const rules: CombatRule[] = [
      { id: 'f', enabled: true, conditions: [{ type: 'leader_distance_gt', value: 5 }], action: { type: 'follow_leader' } },
      { id: 'a', enabled: true, conditions: [], action: { type: 'normal_attack' } },
    ];
    const ctx = (leaderDistance: number | null): CombatScriptContext => ({
      character: { hp: 100, mp: 100, level: 30 } as never,
      monsters: [{ id: 'm1', instance: { currentHp: 50, maxHp: 100 } as never, position: { x: 1, y: 0 } }],
      skills: [], now: 0, playerPos: { x: 0, y: 0 }, primaryTargetId: 'm1', weaponRange: 1.5,
      party: party({ leaderDistance }),
    });
    expect(evaluateCombatScript(rules, ctx(6))?.type).toBe('follow_leader');
    expect(evaluateCombatScript(rules, ctx(4))?.type).toBe('normal_attack');
    expect(evaluateCombatScript(rules, ctx(null))?.type).toBe('normal_attack');
  });
});

describe('FSM 的跟隨隊長', () => {
  const openMap: MapData = {
    id: 'open', name: 'Open', width: 40, height: 20, spawnPoint: { x: 0, y: 0 },
    tiles: Array(20).fill(null).map(() => Array(40).fill(0)),
  };
  const melee: AttackConfig = { attackType: 'melee', range: 1.5 };
  const monsters: MonsterInfo[] = [{ id: 'm1', index: 0, position: { x: 1, y: 0 }, alive: true }];

  it('模式預設純跟隨', () => {
    expect(defaultParams('follow_leader')).toEqual({ followMode: 'pure' });
  });

  it('純跟隨：意圖進來後持續走向隊長，途中不出手；到 2 格內才恢復打怪', () => {
    const ctx = createPlayerCombatContext();
    ctx.attackTimer = ctx.attackCooldown;
    ctx.leaderPosition = { x: 20, y: 0 };
    ctx.moveIntent = { kind: 'follow_leader' };

    const first = tickPlayerCombat(ctx, { x: 0, y: 0 }, monsters, melee, openMap, 16);
    expect(first).toMatchObject({ action: 'move_to', moveTarget: { x: 20, y: 0 }, moveRange: FOLLOW_LEADER_STOP_DISTANCE, moveFollow: true });

    // 意圖已消費，跟隨仍持續（怪就在旁邊也不打）
    const second = tickPlayerCombat(ctx, { x: 5, y: 0 }, monsters, melee, openMap, 16);
    expect(second.moveFollow).toBe(true);

    const arrived = tickPlayerCombat(ctx, { x: 19, y: 0 }, monsters, melee, openMap, 16);
    expect(arrived.moveFollow).toBeUndefined();
    expect(ctx.following).toBeNull();
  });

  it('邊走邊打：射程內的怪冷卻到了就打，否則繼續走向隊長', () => {
    const ctx = createPlayerCombatContext();
    ctx.attackTimer = ctx.attackCooldown;
    ctx.leaderPosition = { x: 20, y: 0 };
    ctx.moveIntent = { kind: 'follow_leader', followMode: 'fight' };

    const strike = tickPlayerCombat(ctx, { x: 0, y: 0 }, monsters, melee, openMap, 16);
    expect(strike).toMatchObject({ action: 'attack', attackTargetIdx: 0 });
    expect(ctx.following).toBe('fight');

    // 剛出手、冷卻未到：繼續走
    expect(tickPlayerCombat(ctx, { x: 0, y: 0 }, monsters, melee, openMap, 16).moveFollow).toBe(true);
  });

  it('邊走邊打：不追射程外的怪', () => {
    const ctx = createPlayerCombatContext();
    ctx.attackTimer = ctx.attackCooldown;
    ctx.leaderPosition = { x: 20, y: 0 };
    ctx.moveIntent = { kind: 'follow_leader', followMode: 'fight' };
    const far: MonsterInfo[] = [{ id: 'm2', index: 0, position: { x: 0, y: 10 }, alive: true }];
    expect(tickPlayerCombat(ctx, { x: 0, y: 0 }, far, melee, openMap, 16).moveFollow).toBe(true);
  });

  it('邊走邊打：腳本此刻沒有可執行動作就不出手', () => {
    const ctx = createPlayerCombatContext();
    ctx.attackTimer = ctx.attackCooldown;
    ctx.leaderPosition = { x: 20, y: 0 };
    ctx.moveIntent = { kind: 'follow_leader', followMode: 'fight' };
    expect(tickPlayerCombat(ctx, { x: 0, y: 0 }, monsters, melee, openMap, 16, false, false).moveFollow).toBe(true);
  });

  it('沒有怪也會跟', () => {
    const ctx = createPlayerCombatContext();
    ctx.leaderPosition = { x: 20, y: 0 };
    ctx.moveIntent = { kind: 'follow_leader' };
    expect(tickPlayerCombat(ctx, { x: 0, y: 0 }, [], melee, openMap, 16).moveFollow).toBe(true);
  });

  it('隊長消失就停止跟隨', () => {
    const ctx = createPlayerCombatContext();
    ctx.leaderPosition = { x: 20, y: 0 };
    ctx.moveIntent = { kind: 'follow_leader' };
    tickPlayerCombat(ctx, { x: 0, y: 0 }, [], melee, openMap, 16);
    ctx.leaderPosition = null;
    expect(tickPlayerCombat(ctx, { x: 0, y: 0 }, [], melee, openMap, 16).moveFollow).toBeUndefined();
    expect(ctx.following).toBeNull();
  });
});

describe('隊伍資料讀取', () => {
  /** 最小的成員 session：角色、位置、當前目標 */
  function member(id: number, pos: { x: number; y: number }, targetId: string | null, hp = 100): Session {
    return {
      game: { getState: () => ({ character: { id, hp } }) },
      mapControl: { getState: () => ({ playerPosition: pos, currentMap: {} }) },
      combat: { engine: { playerCtx: { targetMonsterId: targetId } } },
    } as unknown as Session;
  }
  function instance(members: Session[], leaderId: number | null): MapInstance {
    const inst = {
      members,
      monsterInstances: new Map([
        ['m1', { currentHp: 20, maxHp: 100 }],
        ['dead', { currentHp: 0, maxHp: 100 }],
      ]),
      party: { dropMode: () => 'participants', onlineMembers: () => members, leaderId: () => leaderId },
    } as unknown as MapInstance;
    for (const m of members) (m as { instance?: MapInstance }).instance = inst;
    return inst;
  }

  it('列出隊友目標的 HP%，跳過自己、沒目標與已死的目標；距離以隊長位置計', () => {
    const self = member(1, { x: 0, y: 0 }, 'm1');
    const leader = member(2, { x: 3, y: 4 }, 'm1');
    const idle = member(3, { x: 9, y: 9 }, null);
    const onDead = member(4, { x: 9, y: 9 }, 'dead');
    instance([self, leader, idle, onDead], 2);
    expect(partyScriptView(self)).toEqual({ teammateTargetHpPercents: [20], leaderDistance: 5 });
    expect(leaderPosition(self)).toEqual({ x: 3, y: 4 });
  });

  it('自己是隊長、隊長已死或沒有隊伍時沒有可跟的隊長', () => {
    const self = member(1, { x: 0, y: 0 }, null);
    const other = member(2, { x: 3, y: 4 }, null);
    instance([self, other], 1);
    expect(partyScriptView(self)?.leaderDistance).toBeNull();

    const deadLeader = member(2, { x: 3, y: 4 }, null, 0);
    const self2 = member(1, { x: 0, y: 0 }, null);
    instance([self2, deadLeader], 2);
    expect(leaderPosition(self2)).toBeNull();

    const solo = member(1, { x: 0, y: 0 }, null);
    (solo as { instance?: MapInstance }).instance = { members: [solo], party: null } as unknown as MapInstance;
    expect(partyScriptView(solo)).toBeUndefined();
  });
});
