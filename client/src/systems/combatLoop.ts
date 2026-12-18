/**
 * ARPG 戰鬥模擬的每 tick 入口（`41-arpg-combat.md`、`97-selfhosted-server.md` § 97.6、§ 97.7.1）。
 *
 * 只做判定與 store 更新，不碰 Pixi；演出需求以 `CombatVisual` 回傳，由 client 渲染層消費。
 * 兩層結構：
 * - 每實例：`tickInstanceCombat`（怪物實例建立、目標選擇、怪物 FSM）與 `applyMonsterAttacks`
 * - 每玩家：`tickMemberCombat`（手動指令、玩家 FSM 與腳本、出手結算、DoT）
 *
 * `tickCombat` 是本機（一人實例）的組合入口；server 由 `systems/worldTick.ts` 逐層呼叫。
 */
import { isPartySharedAffixDebuff } from '../models/affix';
import type { Position } from '../models/mapControl';
import type { MonsterInstance, MonsterAttackType, MonsterWeapon, ElementType } from '../models/monster';
import { isRangedAttackType, monsterRank, monsterRangedWeapon } from '../models/monster';
import type { EquipmentInstance } from '../models/equipment';
import type { Character } from '../models/character';
import type { ActiveEffect } from '../models/effect';
import type { Skill } from '../models/skill';
import type { CombatLog } from '../stores/gameStore';
import { getWeightPercent, getWeightStatus } from './weight';
import { isPlayerStunned } from './playerDebuffSystem';
import { getWeaponRange, isRangedWeapon } from '../models/equipment';
import { getEffectiveMaxHp, getEffectiveMaxMp, processMonsterDeath, waitForPendingDrops, type GameState, type MonsterDeathOptions } from '../stores/gameStore';
import { talentCombatRules } from '../stores/talentStore';
import { useTrainingGroundStore } from '../stores/trainingGroundStore';
import { defaultSession, type Session } from '../stores/session';
import { getNearestTown, getRegion, resolveDropAreaId } from '../models/mapData';
import { leaveArenaRun } from './arenaRun';
import { isBountyTarget } from '../models/bounty';
import type { MonsterTemplate } from '../models/monster';
import { getDistance, hasProjectilePath, isWithinAttackRange } from './lineOfSight';
import { leaderPosition, partyScriptView } from './partySupport';
import { consumeDotTick } from './gameLoop';
import { findAttackPosition, findNearestWalkable, isAttackPosition } from './pathfinding';
import { findDashPosition, planDash } from './dash';
import { markTargetUnreachable, trackChaseStall } from './playerCombatFSM';
import {
  tickArpgEngine, applyManualTarget, queueManualSkill, syncMonsterContexts, tickMonsterEngines, isMonsterStunned,
  type MonsterAttackEvent, type PlayerAttackEvent,
} from './arpgEngine';
import {
  processPlayerAttack, processMonsterAttack, applyUniqueAffixRestore, applyCorpseExplosion, applyKillAbilities, killInfoOf,
  type DamageResult, type KillInfo, type PlayerAttackResult,
} from './arpgEventHandler';
import { sumUniqueAffix } from '../models/uniqueAffix';
import {
  getEquippedWeapon, getPlayerAttackInterval, isPlayerInvincible, absorbWithShield, reduceWithManaShield, getMonsterDebuffModifierById,
  calculateThornsDamage,
} from './combat';
import { createMonsterFromTemplate } from './monsterSpawn';
import {
  applyDamageToMonster, GALE_SPEED_MULTIPLIER, hasMonsterAffix, monsterLogName, thornsReflectBase, tickMonsterRegen,
} from '../models/monsterAffix';
import { getEffectiveGearArray } from './gear';
import { gameNow } from '../core/clock';
import { pick, random } from '../core/rng';
import { applyStarLevel, resolveSkill, resolveSkills } from '../models/skillStar';
import { NEXT_CRIT_CATEGORY, NEXT_CRIT_STAT } from '../models/abilitySkill';
import { UNTIMED_EFFECT_MS } from '../models/effect';
import { syncCalmEffect } from './abilityCombat';
import { maxAbilityParam } from '../models/ability';
import { starExtensionAbility } from '../models/starExtension';
import { starTotalsOf } from '../models/starChart';
import { abortCast } from './monsterCombatFSM';
import {
  createCombatState, ensureInstance, findMember, leaveInstance, memberIdOf, memberPosition, presentMembers,
  resetPlayerCombat, type MapInstance,
} from './mapInstance';
import { createMonsterTargetState, recordMonsterDamage, resolveMonsterTarget, type MemberCandidate } from './monsterTargeting';
import { playerOccupantId } from '../models/unit';
import { getMonsterTemplates } from '../models/monsterTemplates';

export { createCombatState };

/**
 * 演出事件。`memberId` 指出是哪位成員的事（單機為 0）：
 * 隊友的出手、被打、DoT、治癒都要在隊友的剪影上演（§ 97.7.1 只渲染自己與隊友）。
 */
export type CombatVisual =
  | { kind: 'face'; memberId: number; target: Position }
  /** 突進／後退位移（`48-vfx.md` § 48.7.8）：判定已在 `to`，畫面從 `from` 演過去 */
  | { kind: 'dash'; memberId: number; from: Position; to: Position; leap?: boolean }
  | {
      kind: 'player_attack';
      memberId: number;
      result: PlayerAttackResult;
      ranged: boolean;
      weapon: EquipmentInstance | null | undefined;
      playerPos: Position;
      /**
       * 每個被打到的目標在**判定當下**的位置。
       *
       * 渲染端不可回頭去 store 查：致命的那一擊在判定的同一個 tick 就把怪從 store 拿掉了，
       * 查不到就整段演出（武器揮擊、投射物、傷害數字、白閃、屍體保留）全部跳過。
       */
      targetPositions: Record<string, Position>;
      attackIntervalMs: number;
      /** 引導技第 2 下以後（`23-class-magic.md` § 23.9 旋風斬）；第 1 下為 undefined */
      channelTick?: boolean;
    }
  /** 引導技這一下沒有目標：刃光續演、武器轉圈（§ 23.9 旋風斬） */
  | { kind: 'channel_pulse'; memberId: number; weapon: EquipmentInstance | null | undefined; attackIntervalMs: number }
  | {
      kind: 'monster_attack';
      monsterId: string;
      /** 被打的成員 */
      memberId: number;
      /** 攻擊者在判定當下的位置；投射物由此射出。同一 tick 死掉也還畫得出來 */
      attackerPos: Position | null;
      /** 被打的成員在判定當下的位置 */
      victimPos: Position;
      attackType: MonsterAttackType;
      /** 有視線才演投射物；沒有視線就退回近戰演出（傷害照樣結算） */
      ranged: boolean;
      /** 遠程攻擊演的武器（`48-vfx.md` § 48.6.5）；材質依 `level`、演出長度依 `attackIntervalMs` */
      weapon?: MonsterWeapon | null;
      level?: number;
      attackIntervalMs?: number;
      damage: number;
      isDodged: boolean;
      crit: boolean;
      hasDebuff: boolean;
      projectileSpeed?: number;
      element?: ElementType;
    }
  | { kind: 'dot'; memberId: number; target: 'player' | 'monster'; monsterId?: string; damage: number; tags: readonly string[]; position: Position }
  | { kind: 'heal'; memberId: number; amount: number }
  /** 常駐天賦的自身施法（`48-vfx.md` § 48.8.5） */
  | { kind: 'self_cast'; memberId: number; skillId: string; healed: number };

const MAX_LOGS = 200;

defaultSession.combat = createCombatState();
ensureInstance(defaultSession);

function appendLogs(session: Session, logs: CombatLog[]): void {
  if (logs.length === 0) return;
  const existing = session.game.getState().combatLogs;
  session.game.setState({ combatLogs: [...existing.slice(-(MAX_LOGS - logs.length)), ...logs] });
}

/** 換地圖：玩家 FSM 歸零並離開實例（一人實例清空後沿用） */
export function resetCombat(session: Session = defaultSession): void {
  ensureInstance(session);
  resetPlayerCombat(session);
  leaveInstance(session);
}

/** 載入該區域的怪物模板到實例；先清空，換區時不可沿用上一區的模板 */
export function loadAreaTemplates(areaId: string, session: Session = defaultSession): void {
  const target = ensureInstance(session).areaTemplates;
  target.length = 0;
  target.push(...getMonsterTemplates(areaId));
}

/** 本機入口：一人實例的整個戰鬥層 */
export function tickCombat(deltaMs: number, session: Session = defaultSession): CombatVisual[] {
  const instance = ensureInstance(session);
  const attacks = tickInstanceCombat(deltaMs, instance);
  const visuals = tickMemberCombat(deltaMs, session);
  visuals.push(...applyMonsterAttacks(instance, attacks));
  return visuals;
}

/** 懸賞契約只在一人隊伍時生效（`53-bounty-contract.md` § 53.5.1）；回傳生成時的對象判定 */
function bountyTargetPredicate(instance: MapInstance, members: Session[]): ((t: MonsterTemplate) => boolean) | undefined {
  if (instance.party || members.length !== 1) return undefined;
  const { character, bountyContracts } = members[0].game.getState();
  if (!character || bountyContracts.length === 0) return undefined;
  const areaId = resolveDropAreaId(character.currentRegion, character.currentFloor, character.currentArea);
  return t => bountyContracts.some(c => isBountyTarget(c, areaId, t.name, monsterRank(t)));
}

/** 這隻怪的目標選擇狀態；沒有就建 */
function targetingOf(instance: MapInstance, monsterId: string) {
  let state = instance.targeting.get(monsterId);
  if (!state) {
    state = createMonsterTargetState();
    instance.targeting.set(monsterId, state);
  }
  return state;
}

/**
 * 實例層：怪物實例建立、FSM context 同步、目標選擇（§ 97.7.1）、怪物 FSM 推進。
 * 回傳的攻擊事件由 `applyMonsterAttacks` 在成員出手之後結算。
 */
export function tickInstanceCombat(deltaMs: number, instance: MapInstance): MonsterAttackEvent[] {
  const members = presentMembers(instance);
  if (members.length === 0) return [];
  const map = members[0].mapControl.getState().currentMap!;
  const monsterStore = instance.mapMonster.getState();
  const { monsterInstances, areaTemplates, engineMonsters, targeting } = instance;

  // Ensure monster instances exist
  const bountyTarget = bountyTargetPredicate(instance, members);
  for (const mm of monsterStore.monsters) {
    if (!monsterInstances.has(mm.id)) {
      const inst = createMonsterFromTemplate(mm, areaTemplates, undefined, bountyTarget);
      // 模板未載入 → 這個 tick 先不建實例，下一個 tick 再試（不生假怪）
      if (!inst) continue;
      monsterInstances.set(mm.id, inst);
      // 射程回填到 MapMonster，移動邏輯才停得在射程上（`41-arpg-combat.md` § 5.2）
      if (mm.attackRange !== inst.attackRange) {
        monsterStore.setMonsterAttackRange(mm.id, inst.attackRange);
      }
      if (hasMonsterAffix(inst, 'gale')) monsterStore.setMonsterSpeed(mm.id, mm.speed * GALE_SPEED_MULTIPLIER);
    }
  }
  // 再生詞綴（`25-monster-system.md` § 25.12.3）
  for (const inst of monsterInstances.values()) tickMonsterRegen(inst, deltaMs);
  const activeIds = new Set(monsterStore.monsters.map(m => m.id));
  for (const id of monsterInstances.keys()) {
    if (!activeIds.has(id)) monsterInstances.delete(id);
  }
  for (const id of targeting.keys()) {
    if (!activeIds.has(id)) targeting.delete(id);
  }

  syncMonsterContexts({ monsters: engineMonsters }, instance.mapMonster.getState().monsters, monsterInstances);

  // 目標選擇：候選為在場且活著的成員
  const now = gameNow();
  const candidates: MemberCandidate[] = [];
  for (const m of members) {
    const ch = m.game.getState().character;
    if (ch && ch.hp > 0) candidates.push({ id: memberIdOf(m), position: memberPosition(m) });
  }
  for (const [id, am] of engineMonsters) {
    if (am.instance.currentHp <= 0 || am.instance.isTrainingDummy) continue;
    const state = targetingOf(instance, id);
    const previous = state.targetId;
    const engaged = am.combatCtx.state !== 'roaming';
    const next = resolveMonsterTarget(state, am.mapMonster.position, candidates, engaged, am.combatCtx.leashRange, now);
    // 詠唱中目標死亡或離線：中止，不出手，重選目標後重新讀條（§ 25.11.1）
    const lost = previous !== null && !candidates.some(c => c.id === previous);
    if (lost && next !== previous && am.combatCtx.state === 'casting') abortCast(am.combatCtx, 'chasing');
  }

  return tickMonsterEngines({ monsters: engineMonsters }, map, deltaMs, id => {
    const targetId = targeting.get(id)?.targetId ?? null;
    if (targetId === null) return null;
    const member = findMember(instance, targetId);
    if (!member || !member.mapControl.getState().currentMap) return null;
    // 控場來自任一成員的效果
    let stunned = false;
    let slowPercent = 0;
    for (const m of members) {
      const effects = m.game.getState().activeEffects;
      if (isMonsterStunned(effects, id)) stunned = true;
      slowPercent = Math.min(slowPercent, getMonsterDebuffModifierById(effects, id, 'attack_speed'));
    }
    return { memberId: targetId, position: memberPosition(member), stunned, slowPercent };
  });
}

/** 同地圖隊友施加在怪物身上的命中下降／防禦下降／元素下降（`07-affix.md` § 7.9 全隊共用） */
function collectPartyAffixDebuffs(instance: MapInstance, self: Session): ActiveEffect[] {
  const out: ActiveEffect[] = [];
  for (const m of presentMembers(instance)) {
    if (m === self) continue;
    for (const e of m.game.getState().activeEffects) {
      if (e.target === 'monster' && isPartySharedAffixDebuff(e.category)) out.push(e);
    }
  }
  return out;
}

/** 怪物攻擊結算：對目標成員的 session 判定，演出給實例全體 */
export function applyMonsterAttacks(instance: MapInstance, events: MonsterAttackEvent[]): CombatVisual[] {
  const visuals: CombatVisual[] = [];
  for (const event of events) {
    const session = event.targetMemberId === undefined ? presentMembers(instance)[0] : findMember(instance, event.targetMemberId);
    if (!session) continue;
    const gameState = session.game.getState();
    const mapStore = session.mapControl.getState();
    const monsterStore = session.mapMonster.getState();
    if (!gameState.character || !mapStore.currentMap) continue;
    const playerPos = mapStore.playerPosition;
    const currentMap = mapStore.currentMap;
    const monsterInstances = instance.monsterInstances;
    const allGear = getEffectiveGearArray(gameState.character, gameState.activeEffects, gameState.equippedGear);

    if (isRangedAttackType(event.attackType)) {
      const attacker = monsterStore.monsters.find(monster => monster.id === event.monsterId);
      if (!attacker || !hasProjectilePath(attacker.position, playerPos, currentMap)) continue;
    }
    const result = processMonsterAttack(event, {
      session,
      character: gameState.character,
      equippedGear: allGear,
      activeEffects: gameState.activeEffects,
      skills: gameState.skills,
      monsterInstances,
      mapMonsters: monsterStore.monsters,
      partyAffixDebuffs: collectPartyAffixDebuffs(instance, session),
    });
    if (!result) continue;

    const logs: CombatLog[] = [result.log];
    if (result.shieldLog) logs.push(result.shieldLog);
    if (result.debuffLog) logs.push(result.debuffLog);
    if (result.restoreLogs) logs.push(...result.restoreLogs);
    appendLogs(session, logs);

    const monster = monsterStore.monsters.find(m => m.id === event.monsterId);
    const attackerInstance = monsterInstances.get(event.monsterId);
    visuals.push({
      kind: 'monster_attack',
      monsterId: event.monsterId,
      memberId: memberIdOf(session),
      attackerPos: monster ? { ...monster.position } : null,
      victimPos: { ...playerPos },
      attackType: event.attackType ?? 'melee',
      ranged: isRangedAttackType(event.attackType)
        && !!monster
        && hasProjectilePath(monster.position, playerPos, currentMap),
      damage: result.isDodged ? 0 : result.damage,
      isDodged: result.isDodged,
      crit: (event.damageMultiplier ?? 1) > 1,
      hasDebuff: !!result.debuffLog,
      projectileSpeed: event.projectileSpeed,
      element: attackerInstance?.element,
      weapon: attackerInstance ? monsterRangedWeapon(attackerInstance) : null,
      level: attackerInstance?.level,
      attackIntervalMs: attackerInstance?.attackInterval,
    });

    if (result.isDodged && !tryDodgeCounter(session, instance, event, visuals)) tryRiposte(session, instance, event, visuals);

    // § 7S.5 荊棘反彈的擊殺照常結算
    if (result.thorns?.killed) {
      const inst = monsterInstances.get(event.monsterId);
      if (inst) handleMonsterDeath(inst, event.monsterId, session);
      removeMonster(session, event.monsterId);
    }
    settleExplosionDamages(session, result.explosionDamages ?? [], visuals);

    const updatedChar = session.game.getState().character;
    if (updatedChar && updatedChar.hp <= 0) {
      handlePlayerDeath(session);
    }
  }
  return visuals;
}

/**
 * 閃避反擊（`23-class-magic.md` § 23.7）：學會被動、近戰怪的攻擊 MISS、
 * 該怪在武器射程內時，立刻對牠打一次普攻。不佔用也不重置自己的攻擊計時器。
 * 暈眩或超重時不能出手，也就不反擊（`24-buff-debuff.md` § 24.5.1、`20-attributes.md` § 20.7）。
 */
function tryDodgeCounter(session: Session, instance: MapInstance, event: MonsterAttackEvent, visuals: CombatVisual[]): boolean {
  const gs = session.game.getState();
  const character = gs.character;
  if (!character || character.hp <= 0) return false;
  const learned = gs.skills.find(s => s.counterOnDodge);
  if (!learned) return false;
  const allGear = getEffectiveGearArray(character, gs.activeEffects, gs.equippedGear);
  const counter = resolveSkill(learned, allGear, character, gs.activeEffects);
  // 星盤影返：迴避成功（不限攻擊類型與武器）時不反擊，改為取得「下一次攻擊必定爆擊」
  if (counter.dodgeGrantsCrit) {
    const now = gameNow();
    session.game.setState({
      activeEffects: [...gs.activeEffects.filter(e => !(e.target === 'player' && e.category === NEXT_CRIT_CATEGORY)), {
        id: `buff-${NEXT_CRIT_CATEGORY}-${now}`, sourceSkillId: counter.id, sourceSkillName: '影返', category: NEXT_CRIT_CATEGORY,
        type: 'buff', target: 'player', modifiers: [{ stat: NEXT_CRIT_STAT, value: 1, isPercent: false }],
        startTime: now, duration: UNTIMED_EFFECT_MS, tags: [], name: '影返', description: '下一次攻擊必定爆擊（命中即消失）',
      }],
    });
    appendLogs(session, [{ text: '影返：下一次攻擊必定爆擊', type: 'player' }]);
    return false;
  }
  if (!counter.counterOnDodge) return false;
  if ((event.attackType ?? 'melee') !== 'melee') return false;
  const target = counterTarget(session, instance, event, character, allGear);
  if (!target) return false;
  const { inst, weaponType, playerPos } = target;
  // 閃避反擊限手持近戰武器（`56-star-chart.md` § 56.5「技能延伸」）
  if (isRangedWeapon(weaponType)) return false;

  const logs: CombatLog[] = [{ text: '閃避反擊！', type: 'player' }];
  // 反擊普攻傷害依星盤等級（`56-star-chart.md` § 56.5）
  const damageScale = applyStarLevel(counter, character).counterDamageScale ?? 1;
  resolvePlayerStrike({
    session, instance,
    event: {
      type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: [event.monsterId],
      attackType: weaponType === 'bow' ? 'ranged' : 'melee', damageScale,
    },
    attackerPos: playerPos, character, allGear, activeEffects: gs.activeEffects, skills: gs.skills,
    visuals, logs, now: gameNow(),
  });

  // 星盤閃避反擊強化：X% 機率再追加 1 次普攻
  const extra = starExtensionAbility(starTotalsOf(character.starChart, character.className).totals, 'dodge-counter');
  const after = session.game.getState();
  if (extra?.params.chance && inst.currentHp > 0 && after.character && after.character.hp > 0 && random() * 100 < extra.params.chance) {
    logs.push({ text: '閃避反擊追加！', type: 'player' });
    resolvePlayerStrike({
      session, instance,
      event: {
        type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: [event.monsterId],
        attackType: weaponType === 'bow' ? 'ranged' : 'melee', damageScale,
      },
      attackerPos: playerPos, character: after.character, allGear, activeEffects: after.activeEffects, skills: after.skills,
      visuals, logs, now: gameNow(),
    });
  }
  appendLogs(session, logs);
  return true;
}

/** 反擊的對象：攻擊者活著、在武器射程內，且角色沒有暈眩、超重；不符時回 null */
function counterTarget(
  session: Session, instance: MapInstance, event: MonsterAttackEvent, character: Character, allGear: (EquipmentInstance | null)[],
): { inst: MonsterInstance; weaponType: string | undefined; playerPos: Position } | null {
  const gs = session.game.getState();
  if (isPlayerStunned(gs.activeEffects)) return null;
  const monster = session.mapMonster.getState().monsters.find(m => m.id === event.monsterId);
  const inst = instance.monsterInstances.get(event.monsterId);
  if (!monster || !inst || inst.currentHp <= 0) return null;
  const weapon = getEquippedWeapon(allGear);
  const weaponType = weapon?.type !== 'armor' ? weapon?.type : undefined;
  const playerPos = session.mapControl.getState().playerPosition;
  if (!isWithinAttackRange(playerPos, monster.position, getWeaponRange(weaponType))) return null;
  if (getWeightStatus(character, allGear, gs.bagItems, gs.activeEffects).overweight) return null;
  return { inst, weaponType, playerPos };
}

/**
 * 隨機技能還擊（`07-affix-ability.md` § 7S.5）：迴避成功時 A% 機率對攻擊者打一次普攻；
 * 不限攻擊類型與武器，條件同閃避反擊的射程、暈眩、超重；閃避反擊已反擊的那次不觸發
 */
function tryRiposte(session: Session, instance: MapInstance, event: MonsterAttackEvent, visuals: CombatVisual[]): void {
  const gs = session.game.getState();
  const character = gs.character;
  if (!character || character.hp <= 0) return;
  const allGear = getEffectiveGearArray(character, gs.activeEffects, gs.equippedGear);
  const chance = maxAbilityParam(allGear, 'riposte', 'chance');
  if (chance <= 0 || random() * 100 >= chance) return;
  const target = counterTarget(session, instance, event, character, allGear);
  if (!target) return;
  const logs: CombatLog[] = [{ text: '還擊！', type: 'player' }];
  resolvePlayerStrike({
    session, instance,
    event: {
      type: 'player_attack', action: { type: 'normal_attack' }, targetMonsterIds: [event.monsterId],
      attackType: isRangedWeapon(target.weaponType) ? 'ranged' : 'melee',
    },
    attackerPos: target.playerPos, character, allGear, activeEffects: gs.activeEffects, skills: gs.skills,
    visuals, logs, now: gameNow(),
  });
  appendLogs(session, logs);
}

/**
 * 一次玩家出手的結算與演出：轉向、傷害、演出事件、仇恨、擊殺。
 * 主動出手與閃避反擊（`23-class-magic.md` § 23.7）共用。
 */
function resolvePlayerStrike(o: {
  session: Session;
  instance: MapInstance;
  event: PlayerAttackEvent;
  attackerPos: Position;
  character: Character;
  allGear: (EquipmentInstance | null)[];
  activeEffects: ActiveEffect[];
  skills: Skill[];
  visuals: CombatVisual[];
  logs: CombatLog[];
  now: number;
}): void {
  const { session, instance, event, attackerPos, character, allGear, activeEffects, skills, visuals, logs, now } = o;
  const memberId = memberIdOf(session);
  const monsterStore = session.mapMonster.getState();
  const monsterInstances = instance.monsterInstances;

  // 轉向被打的那隻：攻擊方向與角色朝向必須一致。多目標時以第一個為準。
  const facingTarget = monsterStore.monsters.find(
    m => m.id === event.targetMonsterIds[0],
  );
  /**
   * 武器一律用 `getEquippedWeapon()` 取（`99-ai-constraints.md` § 99.1 第 5 條）——
   * `equippedGear` 是插入順序不是部位順序，用索引會靜默取到防具。
   */
  const held = getEquippedWeapon(allGear);

  // 轉向要在演出之前、而且不管這一招碰不碰武器都要轉（§ 48.6.1）
  if (facingTarget) visuals.push({ kind: 'face', memberId, target: facingTarget.position });

  const partyAffixDebuffs = collectPartyAffixDebuffs(instance, session);

  const result = processPlayerAttack(event, {
    session,
    character: character,
    equippedGear: allGear,
    activeEffects: activeEffects,
    skills: skills,
    monsterInstances,
    mapMonsters: monsterStore.monsters,
    partyAffixDebuffs,
  });
  logs.push(...result.logs);

  /* 座標要在**移除死怪之前**抄下來，這是致命一擊唯一還查得到位置的時機 */
  const targetPositions: Record<string, Position> = {};
  for (const dmg of result.damages) {
    const target = monsterStore.monsters.find(m => m.id === dmg.targetId);
    if (target) targetPositions[dmg.targetId] = { ...target.position };
  }

  visuals.push({
    kind: 'player_attack',
    memberId,
    result,
    ranged: isRangedAttackType(event.attackType),
    weapon: held,
    playerPos: attackerPos,
    targetPositions,
    attackIntervalMs: getPlayerAttackInterval(allGear, activeEffects, character),
    ...(event.channelTick ? { channelTick: true } : {}),
  });

  for (const heal of result.partyHeals ?? []) visuals.push({ kind: 'heal', memberId: heal.memberId, amount: heal.healed });

  for (const dmg of result.damages) {
    const inst = monsterInstances.get(dmg.targetId);
    if (inst && !dmg.isMiss && !dmg.splash) applyThorns(session, inst, dmg, logs, visuals);
  }

  for (const dmg of result.damages) {
    recordTrainingHits(monsterInstances.get(dmg.targetId), dmg);
    if (!dmg.isMiss) recordMonsterDamage(targetingOf(instance, dmg.targetId), memberId, dmg.damage, now);
    if (dmg.killed) {
      const inst = monsterInstances.get(dmg.targetId);
      if (inst) handleMonsterDeath(inst, dmg.targetId, session);
      removeMonster(session, dmg.targetId);
    }
  }
  stopTrainingIfNoDummiesLeft(session);

  const after = session.game.getState().character;
  if (after && after.hp <= 0) handlePlayerDeath(session);
}

/**
 * 荊棘反彈（`25-monster-system.md` § 25.12.3）：每下命中各反彈一次；
 * 物理減傷後先扣聖光護盾、再分攤魔力護盾，可致死（死亡由呼叫端在擊殺結算後處理）。
 */
function applyThorns(session: Session, inst: MonsterInstance, dmg: DamageResult, logs: CombatLog[], visuals: CombatVisual[]): void {
  const bases = dmg.hits.filter(h => !h.isMiss).map(h => thornsReflectBase(inst, h.damage)).filter(b => b > 0);
  if (bases.length === 0) return;

  const now = gameNow();
  let total = 0;
  for (const base of bases) {
    const gs = session.game.getState();
    const character = gs.character;
    if (!character || character.hp <= 0) break;
    const allGear = getEffectiveGearArray(character, gs.activeEffects, gs.equippedGear);
    const reduced = calculateThornsDamage(base, allGear, gs.activeEffects, character);
    if (reduced <= 0) continue;
    const shield = absorbWithShield(reduced, gs.activeEffects, now);
    const mana = reduceWithManaShield(shield.damage, character.mp, getEffectiveMaxMp(character, gs.equippedGear, shield.effects), shield.effects, now);
    session.game.setState({
      activeEffects: shield.effects,
      character: { ...character, hp: Math.max(0, character.hp - mana.damage), mp: character.mp - mana.mpSpent },
    });
    total += mana.damage;
  }
  if (total <= 0) return;
  logs.push({ text: `${monsterLogName(inst)} 反彈 ${total} 點傷害`, type: 'monster' });
  visuals.push({
    kind: 'dot', memberId: memberIdOf(session), target: 'player', damage: total, tags: [],
    position: { ...session.mapControl.getState().playerPosition },
  });
}

/** 玩家層：手動指令、玩家 FSM 與腳本、出手結算、追擊走位、DoT */
/**
 * 突進落地（`41-arpg-combat.md` § 3.6）：佔位表換格、清掉走到一半的路徑，
 * 前一 tick 位置一併設成落點，畫面不做內插（演出由 `dash` 視覺負責）。
 */
function applyDash(session: Session, memberId: number, to: Position): void {
  const from = session.mapControl.getState().playerPosition;
  const occupation = session.loop.occupation;
  occupation.unregister({ x: Math.round(from.x), y: Math.round(from.y) });
  occupation.register({ x: Math.round(to.x), y: Math.round(to.y) }, 'player', playerOccupantId(memberId));
  session.mapControl.setState({
    playerPosition: { ...to },
    prevPlayerPosition: { ...to },
    currentPath: [],
    pathIndex: 0,
    isMoving: false,
  });
}

export function tickMemberCombat(deltaMs: number, session: Session): CombatVisual[] {
  const visuals: CombatVisual[] = [];
  const instance = ensureInstance(session);
  const { engine, monsterInstances } = session.combat;
  const gameState = session.game.getState();
  const mapStore = session.mapControl.getState();
  const monsterStore = session.mapMonster.getState();

  if (!gameState.character || !mapStore.currentMap) return visuals;

  const memberId = memberIdOf(session);
  const playerPos = mapStore.playerPosition;
  const currentMap = mapStore.currentMap;
  const allGear = getEffectiveGearArray(gameState.character!, gameState.activeEffects, gameState.equippedGear);
  // 星盤等級與技能延伸：引擎與天賦判定看改寫後的冷卻、MP、突進
  const skills = resolveSkills(gameState.skills, allGear, gameState.character, gameState.activeEffects);
  // § 7S.5 平靜的狀態列 buff：只在需要變動時寫入
  const calmEffects = syncCalmEffect(session.loop, allGear, gameState.activeEffects, gameState.character.areaEnteredAt, gameNow());
  if (calmEffects) session.game.setState({ activeEffects: calmEffects });

  /*
   * 手動介入指令（§ 3.6）。**必須在 `tickArpgEngine` 之前消費**：
   * 引擎在同一個 tick 內就會用掉它們，晚一步等於玩家的操作永遠慢一幀。
   *
   * 也必須在實例層的怪物同步之後 —— `applyManualTarget` 查的是 `engine.monsters`，
   * 剛進場的怪還沒同步進去就會被當成「不在場上」而作廢。
   */
  const commands = session.combatCommand.getState();
  const manualTargetId = commands.consumeTarget();
  if (manualTargetId) applyManualTarget(engine, manualTargetId);
  const manualSkillId = commands.consumeSkill();
  if (manualSkillId) queueManualSkill(engine, manualSkillId);
  // 常駐天賦的走位（§ 51.4.9 T5）：只設意圖，實際移動由 FSM 下一 tick 處理
  const pendingMove = commands.consumeMove();
  if (pendingMove) engine.playerCtx.moveIntent = pendingMove;
  // 跟隨隊長（§ 51.4.9）每 tick 追隊長的最新位置
  engine.playerCtx.leaderPosition = leaderPosition(session);

  const events = tickArpgEngine(engine, {
    playerPos,
    character: gameState.character,
    skills,
    activeEffects: gameState.activeEffects,
    equippedGear: allGear,
    // 規則來自天賦格（`51-auto-talent.md`），不再讀 template 的規則陣列
    combatRules: talentCombatRules(gameState.activeTemplateId, session.talent.getState().slots),
    effectiveMaxHp: getEffectiveMaxHp(gameState.character, gameState.equippedGear, gameState.activeEffects),
    effectiveMaxMp: getEffectiveMaxMp(gameState.character, gameState.equippedGear, gameState.activeEffects),
    // 共用條件（§ 51.4.5）與常駐天賦吃同一份來源
    weightPercent: getWeightPercent(gameState.character, allGear, gameState.bagItems, gameState.activeEffects),
    hpHistory: session.loop.hpSamples,
    mapMonsters: monsterStore.monsters,
    monsterInstances,
    map: mapStore.currentMap,
    bagItems: gameState.bagItems,
    deltaMs,
    // 怪物 FSM 由實例層推進（§ 97.7.1）
    skipMonsters: true,
    // 只有學了突進／後退技能才需要佔位表（§ 3.6）
    occupied: skills.some(s => s.dash || s.retreat)
      ? session.loop.occupation.getOccupiedSet(playerOccupantId(memberId))
      : undefined,
    party: partyScriptView(session),
  });

  // If player FSM is idle and autoMove (not paused), find next target
  if (engine.playerCtx.state === 'idle' && mapStore.autoMove && !mapStore.isMoving && !mapStore.paused) {
    session.mapControl.getState().pickRandomTarget();
  }

  const logs: CombatLog[] = [];
  const now = gameNow();
  // 這個 tick 有沒有在追擊；沒有就重設卡住計時（§ 4.3）
  let chased = false;

  for (const event of events) {
    switch (event.type) {
      case 'overweight_blocked': {
        // 每次出手判定都顯示一次（§ 20.7）
        logs.push({ text: event.message, type: 'system' });
        break;
      }
      case 'channel_pulse': {
        visuals.push({
          kind: 'channel_pulse', memberId, weapon: getEquippedWeapon(allGear),
          attackIntervalMs: getPlayerAttackInterval(allGear, gameState.activeEffects, gameState.character!),
        });
        break;
      }
      case 'player_attack': {
        // Stop after reaching the current tile waypoint
        const mapCtrl2 = session.mapControl.getState();
        if (mapCtrl2.isMoving && mapCtrl2.currentPath.length > 0) {
          const nextIdx = mapCtrl2.pathIndex;
          // Keep only the next waypoint so player finishes stepping onto it, then stops
          if (nextIdx < mapCtrl2.currentPath.length) {
            session.mapControl.setState({
              currentPath: mapCtrl2.currentPath.slice(0, nextIdx + 1),
            });
          } else {
            session.mapControl.setState({ isMoving: false, currentPath: [], pathIndex: 0 });
          }
        }
        const attackEvent = isRangedAttackType(event.attackType)
          ? {
              ...event,
              targetMonsterIds: event.targetMonsterIds.filter(targetId => {
                const target = monsterStore.monsters.find(monster => monster.id === targetId);
                return target && hasProjectilePath(playerPos, target.position, currentMap);
              }),
            }
          : event;
        if (isRangedAttackType(event.attackType) && event.targetMonsterIds.length > 0 && attackEvent.targetMonsterIds.length === 0) break;

        // 突進／後退：先落地再結算（`41-arpg-combat.md` § 3.6）
        let attackerPos = playerPos;
        if (event.dashTo) {
          applyDash(session, memberId, event.dashTo);
          visuals.push({ kind: 'dash', memberId, from: playerPos, to: event.dashTo, ...(event.skill?.dashLeap ? { leap: true } : {}) });
          attackerPos = event.dashTo;
        }

        resolvePlayerStrike({
          session, instance, event: attackEvent, attackerPos,
          character: gameState.character, allGear, activeEffects: gameState.activeEffects, skills,
          visuals, logs, now,
        });
        stopTrainingIfNoDummiesLeft(session);
        break;
      }

      case 'monster_attack':
        // 由實例層的 `applyMonsterAttacks` 結算；`skipMonsters` 下不會出現
        break;

      case 'move_to': {
        // FSM wants player to chase a target
        if (mapStore.paused) break;
        const mapCtrl = session.mapControl.getState();
        if (mapCtrl.autoMove) {
          const map = mapCtrl.currentMap;
          if (map) {
            /*
             * 距離一律對**雙方的真實座標**算，不可用四捨五入後的格子 ——
             * 兩者最多差 0.7 格，用格子算會挑到「尋路說在射程內、FSM 說在射程外」的位置，
             * 角色站在那裡不動也不出手。
             *
             * 佔位表讓目的地與路徑都繞開別的怪，否則角色會走進死路、停在擋路的怪前面不動。
             */
            const playerPos = mapCtrl.playerPosition;
            const occupied = session.loop.occupation.getOccupiedSet(playerOccupantId(memberId));

            // 跟隨隊長：走到隊長停止距離內的格子；走不到就留在原地，不動目標
            if (event.follow) {
              const currentDest = mapCtrl.currentPath[mapCtrl.currentPath.length - 1];
              if (mapCtrl.isMoving && currentDest && getDistance(currentDest, event.target) <= event.range) break;
              const dest = findAttackPosition(map, event.target, playerPos, event.range, occupied)
                ?? findNearestWalkable(map, event.target, playerPos);
              if (dest) session.mapControl.getState().moveToTarget(dest, occupied);
              break;
            }

            // 後退：`event.target` 就是落腳格，走不到就留在原地，不清目標
            if (event.exact) {
              const dest = findNearestWalkable(map, event.target, playerPos);
              if (dest) session.mapControl.getState().moveToTarget(dest, occupied);
              break;
            }

            // 追擊卡住（例如被別的怪擋在路上）視同走不到（§ 4.3）
            chased = true;
            if (trackChaseStall(engine.playerCtx, playerPos, now)) {
              markTargetUnreachable(engine.playerCtx, now);
              break;
            }

            const currentDest = mapCtrl.currentPath[mapCtrl.currentPath.length - 1];
            const keepCurrent = mapCtrl.isMoving && currentDest && (event.dash
              ? planDash(map, currentDest, event.target, event.range, occupied) !== null
              : isAttackPosition(map, currentDest, event.target, event.range, occupied));
            if (keepCurrent) break;

            // 突進：先找突進得了的落腳格，沒有才退回一般追擊（§ 3.6）
            const attackPosition = (event.dash
              ? findDashPosition(map, event.target, playerPos, event.range, occupied)
              : null)
              ?? findAttackPosition(map, event.target, playerPos, event.range, occupied)
              ?? findAttackPosition(map, event.target, playerPos, event.range);
            if (attackPosition) {
              session.mapControl.getState().moveToTarget(attackPosition, occupied);
            } else {
              markTargetUnreachable(engine.playerCtx, now);
            }
          }
        }
        break;
      }
    }
  }

  if (!chased) engine.playerCtx.chaseAnchor = null;

  appendLogs(session, logs);

  // === DoT tick (every 1000ms) ===
  if (consumeDotTick(session)) {
    processDotTick(session, visuals);
    processPlayerDotTick(session, visuals);
    processPlayerHotTick(session, visuals);
  }

  return visuals;
}

/** 從實例移除一隻怪（死亡） */
function removeMonster(session: Session, monsterId: string): void {
  session.combat.monsterInstances.delete(monsterId);
  const currentMonsters = session.mapMonster.getState().monsters;
  session.mapMonster.setState({ monsters: currentMonsters.filter(m => m.id !== monsterId) });
}

/**
 * 角色持續回復結算（聖域每秒回血 20）
 * 與 DoT 共用 1000ms tick；回復不超過有效最大 HP，死亡狀態不回復。
 */
function processPlayerHotTick(session: Session, visuals: CombatVisual[]) {
  const gs = session.game.getState();
  const now = gameNow();
  const hotEffects = gs.activeEffects.filter(
    e => e.type === 'buff' && e.target === 'player' && e.hot && now < e.startTime + e.duration
  );
  if (hotEffects.length === 0) return;

  const char = gs.character;
  if (!char || char.hp <= 0) return;

  const effMaxHp = getEffectiveMaxHp(char, gs.equippedGear, gs.activeEffects);
  if (char.hp >= effMaxHp) return;

  const total = hotEffects.reduce((sum, e) => sum + (e.hot?.amount ?? 0), 0);
  const healed = Math.min(effMaxHp - char.hp, total);
  if (healed <= 0) return;

  session.game.setState({ character: { ...char, hp: char.hp + healed } });
  appendLogs(session, [{ text: `${hotEffects.map(e => e.name).join('、')} 回復 ${healed} HP`, type: 'system' }]);
  visuals.push({ kind: 'heal', memberId: memberIdOf(session), amount: healed });
}

/**
 * 角色 DoT 結算（中毒 / 流血）
 * § 24.4.4：無視防禦、不觸發爆擊、可致死
 */
function processPlayerDotTick(session: Session, visuals: CombatVisual[]) {
  const gs = session.game.getState();
  const now = gameNow();
  const dotEffects = gs.activeEffects.filter(
    e => e.type === 'debuff' && e.target === 'player' && e.dot && now < e.startTime + e.duration
  );
  if (dotEffects.length === 0) return;

  const char = gs.character;
  if (!char || char.hp <= 0) return;
  // 無敵期間免疫所有傷害，含 DoT
  if (isPlayerInvincible(gs.activeEffects, now)) return;

  const logs: CombatLog[] = [];
  let hp = char.hp;
  let mp = char.mp;
  let effects = gs.activeEffects;
  const memberId = memberIdOf(session);
  for (const effect of dotEffects) {
    if (!effect.dot) continue;
    // 護盾同樣吸收 DoT 傷害（§ 24.4.9）
    const shield = absorbWithShield(effect.dot.damage, effects, now);
    effects = shield.effects;
    if (shield.absorbed > 0) {
      logs.push({ text: `聖光護盾吸收 ${shield.absorbed} 傷害${shield.broken ? '後破裂' : ''}`, type: 'system' });
    }
    // 魔力護盾同樣對 DoT 減傷（`23-class-magic.md` § 23.5）
    const mana = reduceWithManaShield(shield.damage, mp, getEffectiveMaxMp(char, gs.equippedGear, effects), effects, now);
    mp -= mana.mpSpent;
    const dmg = mana.damage;
    if (dmg <= 0) continue;
    hp = Math.max(0, hp - dmg);
    logs.push({ text: `${effect.name} 造成 ${dmg} 傷害`, type: 'debuff-self' });
    visuals.push({ kind: 'dot', memberId, target: 'player', damage: dmg, tags: effect.tags ?? [], position: { ...session.mapControl.getState().playerPosition } });
    if (hp <= 0) break;
  }

  session.game.setState({
    character: { ...session.game.getState().character!, hp, mp },
    activeEffects: effects,
  });
  appendLogs(session, logs);

  if (hp <= 0) handlePlayerDeath(session);
}

function processDotTick(session: Session, visuals: CombatVisual[]) {
  const gs = session.game.getState();
  const instance = ensureInstance(session);
  const monsterInstances = session.combat.monsterInstances;
  const now = gameNow();
  const dotEffects = gs.activeEffects.filter(
    e => e.type === 'debuff' && e.target === 'monster' && e.dot && now < e.startTime + e.duration
  );

  if (dotEffects.length === 0) return;

  const logs: CombatLog[] = [];
  const memberId = memberIdOf(session);
  let kills = 0;
  const killInfos: KillInfo[] = [];

  for (const effect of dotEffects) {
    if (!effect.dot) continue;
    // Use targetMonsterId for reliable lookup
    const monsterId = effect.targetMonsterId;
    if (!monsterId) continue;

    const inst = monsterInstances.get(monsterId);
    if (!inst || inst.currentHp <= 0) continue;

    applyDamageToMonster(inst, effect.dot.damage);
    const dotTarget = session.mapMonster.getState().monsters.find(m => m.id === monsterId);
    recordMonsterDamage(targetingOf(instance, monsterId), memberId, effect.dot.damage, now);
    // DoT 不判定命中，所以只累加傷害、不動命中率的分子分母（§ 50.5.2）
    if (inst.isTrainingDummy) {
      useTrainingGroundStore.getState().recordDamage(effect.dot.damage, 0, 0);
    }
    logs.push({ text: `${effect.name} 對 ${monsterLogName(inst)} 造成 ${effect.dot.damage} 傷害`, type: 'debuff-enemy' });
    visuals.push({
      kind: 'dot', memberId, target: 'monster', monsterId, damage: effect.dot.damage, tags: effect.tags ?? [],
      position: dotTarget ? { ...dotTarget.position } : session.mapControl.getState().playerPosition,
    });

    if (inst.currentHp <= 0) {
      kills++;
      const info = killInfoOf(monsterId, inst, session.mapMonster.getState().monsters);
      if (info) killInfos.push(info);
      handleMonsterDeath(inst, monsterId, session);
      removeMonster(session, monsterId);
      stopTrainingIfNoDummiesLeft(session);
    }
  }

  // § 7T.4 T7 擊殺回血：自己施加的 DoT 擊殺同樣判定
  // § 7S.5 屍爆、擊殺縮冷：DoT 擊殺同樣觸發
  if (kills > 0) {
    const s = session.game.getState();
    if (s.character) {
      const gear = getEffectiveGearArray(s.character, s.activeEffects, s.equippedGear);
      logs.push(...applyUniqueAffixRestore(session, kills * sumUniqueAffix(gear, 'kill_heal'), 0));
      const explosion = applyCorpseExplosion(gear, monsterInstances, session.mapMonster.getState().monsters, killInfos);
      logs.push(...explosion.logs);
      settleExplosionDamages(session, explosion.damages, visuals);
      logs.push(...applyKillAbilities(session, gear, kills + explosion.damages.filter(d => d.killed).length, now));
    }
  }

  appendLogs(session, logs);
}

/** 攻擊結算以外的屍爆傷害（荊棘、DoT 擊殺引發）：浮動數字、仇恨與擊殺結算 */
function settleExplosionDamages(session: Session, damages: DamageResult[], visuals: CombatVisual[]): void {
  if (damages.length === 0) return;
  const instance = ensureInstance(session);
  const memberId = memberIdOf(session);
  const now = gameNow();
  for (const dmg of damages) {
    const inst = instance.monsterInstances.get(dmg.targetId);
    const target = session.mapMonster.getState().monsters.find(m => m.id === dmg.targetId);
    visuals.push({
      kind: 'dot', memberId, target: 'monster', monsterId: dmg.targetId, damage: dmg.damage, tags: [],
      position: target ? { ...target.position } : session.mapControl.getState().playerPosition,
    });
    recordMonsterDamage(targetingOf(instance, dmg.targetId), memberId, dmg.damage, now);
    if (dmg.killed) {
      if (inst) handleMonsterDeath(inst, dmg.targetId, session);
      removeMonster(session, dmg.targetId);
    }
  }
  stopTrainingIfNoDummiesLeft(session);
}

/**
 * 把一次攻擊結果記進試驗場的量測（`50-training-ground.md` § 50.5.2）。
 *
 * 只記木樁 —— 場地雖然不生怪，但這支被主戰鬥迴圈共用，
 * 不看旗標的話任何地圖的傷害都會被算進去。
 *
 * 命中率的分母走 `hits[]` 而不是「這次出手」：雙刀與鋼爪一次攻擊打兩下，
 * 每下獨立判定命中（`21-combat-formula.md` § 21.2），多段技能同理。
 */
function recordTrainingHits(inst: MonsterInstance | undefined, dmg: DamageResult): void {
  if (!inst?.isTrainingDummy) return;
  const hits = dmg.hits.length > 0 ? dmg.hits : [{ damage: dmg.damage, isCrit: dmg.isCrit, isMiss: dmg.isMiss }];
  let damage = 0;
  let landed = 0;
  for (const h of hits) {
    if (h.isMiss) continue;
    damage += h.damage;
    landed++;
  }
  useTrainingGroundStore.getState().recordDamage(damage, hits.length, landed);
}

/** 木樁全滅＝量測結束（§ 50.5.1）。沒在量測時 `stopIfRunning` 自己會忽略 */
function stopTrainingIfNoDummiesLeft(session: Session): void {
  const store = useTrainingGroundStore.getState();
  if (!store.measurement.running) return;
  if (session.mapMonster.getState().monsters.some(m => m.dummy)) return;
  store.stop();
}

/**
 * 掉落接收者（§ 97.7.1）：隊長模式「全隊」＝全隊在線成員不限地圖，「僅參與者」＝在場參與者；
 * 隨機分配給一人。沒有隊伍就是擊殺者本人。
 */
function pickDropReceiver(instance: MapInstance, participants: Session[], killer: Session): Session {
  const hook = instance.party;
  if (!hook) return killer;
  const pool = hook.dropMode() === 'all' ? hook.onlineMembers() : participants;
  if (pool.length === 0) return killer;
  return pick(pool);
}

/**
 * 怪物死亡的隊伍結算（§ 97.7.1）：參與者＝死亡時在線且在同一實例、活著的成員，不看傷害貢獻。
 * 經驗只在參與者之間平分；掉落隨機給一人。試驗場木樁零產出（`50-training-ground.md` § 50.4）。
 */
export function handleMonsterDeath(monster: MonsterInstance, monsterId: string, session: Session = defaultSession) {
  const instance = ensureInstance(session);
  const killer = session.game.getState().character;
  if (!killer) return;

  const alive = presentMembers(instance).filter(m => (m.game.getState().character?.hp ?? 0) > 0);
  const participants = alive.length > 0 ? alive : [session];
  const kills = monster.isTrainingDummy ? instance.kills : ++instance.kills;
  const receiver = pickDropReceiver(instance, participants, session);
  const killArea = { regionId: killer.currentRegion, floor: killer.currentFloor, areaId: killer.currentArea };

  for (const p of participants) {
    settleMemberKill(p, monster, monsterId, {
      expDivisor: participants.length,
      // 競技場無掉落（`55-arena.md` § 55.3）
      withDrops: p === receiver && !instance.arena,
      instanceKills: kills,
      killArea,
      bountyActive: instance.party === null,
    });
  }
}

function settleMemberKill(
  session: Session,
  monster: MonsterInstance,
  monsterId: string,
  options: MonsterDeathOptions,
) {
  const get = session.game.getState;
  const set = (s: Partial<GameState>) => session.game.setState(s);
  const gs = get();
  if (!gs.character) return;

  const allGear = getEffectiveGearArray(gs.character, gs.activeEffects, gs.equippedGear);
  const monsters = [monster];

  const result = processMonsterDeath(get, set, monsters, 0, { ...gs.character }, [...gs.combatLogs], allGear, session, options);

  set({
    character: result.char,
    combatLogs: result.logs.slice(-MAX_LOGS),
  });

  // 清除這隻怪身上的 debuff（以怪物 id 對應，`24-buff-debuff.md`）
  const effects = get().activeEffects;
  const cleaned = effects.filter(e => e.target !== 'monster' || e.targetMonsterId !== monsterId);
  if (cleaned.length !== effects.length) {
    set({ activeEffects: cleaned });
  }

  // 木樁沒有任何產出可存（§ 50.4.1）。debuff 清理仍要跑完，所以擋在這裡而不是提早 return
  if (monster.isTrainingDummy) return;

  // Auto-save after kill：掉落與任務進度在 processMonsterDeath 的 async 佇列裡才寫入 store，
  // 必須等佇列結算完再存。
  void waitForPendingDrops(session).then(() => {
    session.game.getState().saveState();
  });
}

export function handlePlayerDeath(session: Session = defaultSession) {
  const gs = session.game.getState();
  const char = gs.character;
  if (!char) return;

  // 競技場內死亡（`55-arena.md` § 55.5）：收回一半票券、回進場前的城鎮、不計 deathCount
  if (getRegion(char.currentRegion)?.type === 'arena') {
    const effMaxHp = getEffectiveMaxHp(char, gs.equippedGear, gs.activeEffects);
    session.game.setState({ character: { ...char, hp: Math.floor(effMaxHp * 0.5) } });
    ensureInstance(session);
    leaveArenaRun(session, 'death');
    const town = getRegion(session.game.getState().character!.currentRegion);
    session.game.getState().pushSystemLog(`你在競技場倒下了...傳送至${town?.name ?? '城鎮'}`);
    resetPlayerCombat(session);
    leaveInstance(session);
    void session.game.getState().flushSaveNow();
    return;
  }

  const nearestTown = getNearestTown(char.currentRegion);

  // § 13.8：HP 恢復至「有效最大 HP」的 50%（含裝備 bonusHp 與最大HP%詞綴）
  const effMaxHp = getEffectiveMaxHp(char, gs.equippedGear, gs.activeEffects);

  const updatedChar = {
    ...char,
    hp: Math.floor(effMaxHp * 0.5),
    currentArea: nearestTown.id,
    currentRegion: nearestTown.id,
    currentFloor: null,
    currentZone: nearestTown.zoneId,
    areaEnteredAt: gameNow(),
    mapPositionX: undefined,
    mapPositionY: undefined,
  };

  const stats = { ...gs.statistics, deathCount: gs.statistics.deathCount + 1 };

  session.game.setState({
    character: updatedChar,
    combatLogs: [
      ...gs.combatLogs.slice(-(MAX_LOGS - 1)),
      { text: `你倒下了...傳送至${nearestTown.name}`, type: 'system' },
    ],
    statistics: stats,
  });

  // 死亡即離開實例（§ 97.7.1）；一人實例隨之清空，隊伍實例續存
  ensureInstance(session);
  resetPlayerCombat(session);
  leaveInstance(session);
  // 死亡會傳送並改統計，強制落地（§ 97.4）
  void session.game.getState().flushSaveNow();
}
