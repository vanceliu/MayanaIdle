import type { Position, MapData } from '../models/mapControl';
import type { MonsterInstance } from '../models/monster';
import type { Character } from '../models/character';
import type { Skill } from '../models/skill';
import type { ActiveEffect } from '../models/effect';
import type { CombatAction, CombatRule } from '../models/scriptEngine';
import type { EquipmentInstance } from '../models/equipment';
import type { MapMonster } from '../stores/mapMonsterStore';
import type { MonsterInfo } from './playerCombatFSM';
import type { MonsterAttackConfig } from './monsterCombatFSM';
import { getWeightStatus, getOverweightMessage, type BagItemLike } from './weight';
import {
  type PlayerCombatContext,
  createPlayerCombatContext,
  tickPlayerCombat,
  getWeaponAttackConfig,
  getScriptChaseRange,
  pruneUnreachable,
} from './playerCombatFSM';
import {
  type MonsterCombatContext,
  createMonsterCombatContext,
  tickMonsterCombat,
} from './monsterCombatFSM';
import { resolveActionTargets } from './targeting';
import type { MonsterAttackType } from '../models/monster';
import { evaluateCombatScript, isDashExecutable, skillMeetsWeaponRequirement, type CombatScriptContext, type ScriptMonsterView, type HpSample, type PartyScriptView } from './scriptRunner';
import { pickTargetBy, type TargetPickCandidate, type TargetStrategy } from './targeting';
import { isNonAttackAction } from '../models/scriptEngine';
import { canUseSkill, isSkillHpBlocked } from '../models/skill';
import { planDash, planRetreat } from './dash';
import { getPlayerAttackInterval, getSkillCooldownReduction, getMonsterDebuffModifierById, getEquippedWeapon } from './combat';
import { isPlayerSilenced, isPlayerStunned } from './playerDebuffSystem';
import { gameNow } from '../core/clock';

export interface ArpgMonster {
  instance: MonsterInstance;
  mapMonster: MapMonster;
  combatCtx: MonsterCombatContext;
  attackConfig: MonsterAttackConfig;
}

export interface ArpgEngineState {
  playerCtx: PlayerCombatContext;
  monsters: Map<string, ArpgMonster>;
  active: boolean;
  /**
   * 玩家從快捷格指定、要在下一個攻擊 tick 施放的**攻擊技能**（`03-combat.md` § 3.6.2）。
   *
   * 放在引擎狀態而不是每 tick 的 input：指令下達與攻擊 tick 之間隔著不定幀數
   * （要等冷卻、等走進射程），每 tick 傳一次的話呼叫端無從得知哪一幀真的用掉了它。
   */
  manualSkillId: string | null;
  /** 引導中的技能（`23-class-magic.md` § 23.9 旋風斬）：剩餘下數與下一下的時間 */
  channel: { skill: Skill; ticksLeft: number; nextTickAt: number } | null;
}

export function createArpgEngine(): ArpgEngineState {
  return {
    playerCtx: createPlayerCombatContext(),
    monsters: new Map(),
    active: false,
    manualSkillId: null,
    channel: null,
  };
}

/**
 * 玩家點怪指定目標（§ 3.6.1）。回傳是否採納。
 *
 * 屍體與不在場上的怪一律不採納，維持原目標 —— 指令作廢比清空目標安全，
 * 後者會讓角色站著發呆一個 tick。
 */
export function applyManualTarget(engine: ArpgEngineState, monsterId: string): boolean {
  const target = engine.monsters.get(monsterId);
  if (!target || target.instance.currentHp <= 0) return false;
  engine.playerCtx.targetMonsterId = monsterId;
  // 手動點選解除「走不到」排除，重新嘗試（`41-arpg-combat.md` § 4.3）
  engine.playerCtx.unreachableUntil.delete(monsterId);
  return true;
}

/** 玩家從快捷格指定攻擊技能。重複指定只保留最後一次（§ 3.6.2） */
export function queueManualSkill(engine: ArpgEngineState, skillId: string): void {
  engine.manualSkillId = skillId;
}

/**
 * 手動指定的技能此刻能不能出。查不到、不是攻擊技能、CD／MP／武器不符一律回 null。
 *
 * 按下的當下已經擋過一次（`gameStore.useQuickSlot`），這裡是第二道 ——
 * 指令排到出手之間可能隔了好幾秒，MP 早就被腳本用掉了。
 */
function resolveManualAttackSkill(
  skillId: string | null,
  skills: Skill[],
  mp: number,
  hp: number,
  now: number,
  cooldownReduction: number,
  weaponType: string | undefined,
  rage: number,
): Skill | null {
  if (!skillId) return null;
  const skill = skills.find(s => s.id === skillId);
  if (!skill || skill.type !== 'attack') return null;
  if (!skillMeetsWeaponRequirement(skill, weaponType)) return null;
  if (isSkillHpBlocked(skill, hp)) return null;
  return canUseSkill(skill, mp, now, cooldownReduction, undefined, rage) ? skill : null;
}

export interface ArpgTickInput {
  playerPos: Position;
  character: Character;
  skills: Skill[];
  activeEffects: ActiveEffect[];
  equippedGear: (EquipmentInstance | null)[];
  combatRules: CombatRule[];
  mapMonsters: MapMonster[];
  monsterInstances: Map<string, MonsterInstance>;
  map: MapData;
  deltaMs: number;
  /** 背包內容，用於負重判定（§ 20.7）。未提供時視為不超重 */
  bagItems?: BagItemLike[];
  /** 共用條件用（`51-auto-talent.md` § 51.4.5）。未提供時對應條件一律不成立 */
  effectiveMaxHp?: number;
  effectiveMaxMp?: number;
  weightPercent?: number;
  hpHistory?: HpSample[];
  /** 多人實例：怪物 FSM 由實例層以 `tickMonsterEngines` 推進，這裡只跑玩家 */
  skipMonsters?: boolean;
  /** 排除自己之後的佔位表（`x,y`），突進落點用（`41-arpg-combat.md` § 3.6） */
  occupied?: Set<string>;
  /** 隊伍條件與跟隨隊長用（`51-auto-talent.md` § 51.4.5）。未提供＝沒有隊伍 */
  party?: PartyScriptView;
}

export interface PlayerAttackEvent {
  type: 'player_attack';
  action: CombatAction;
  targetMonsterIds: string[];
  skill?: Skill;
  attackType?: MonsterAttackType;
  /** 突進落點（`41-arpg-combat.md` § 3.6）。目標已在相鄰格時不帶 */
  dashTo?: Position;
  /** 普攻每下傷害倍率，無條件捨去（閃避反擊的等級，`56-star-chart.md` § 56.5）；省略為 1 */
  damageScale?: number;
  /** 引導的後續下數：不扣消耗、不重置冷卻（§ 23.9 旋風斬） */
  channelTick?: boolean;
}

export interface MonsterAttackEvent {
  type: 'monster_attack';
  monsterId: string;
  /** 被攻擊的成員（`97-selfhosted-server.md` § 97.7.1）；省略＝單機的唯一玩家 */
  targetMemberId?: number;
  attackType?: MonsterAttackType;
  projectileSpeed?: number;
  /** 詠唱攻擊的傷害倍率（`25-monster-system.md` § 25.11）。瞬發攻擊不帶 */
  damageMultiplier?: number;
}

export interface MoveToEvent {
  type: 'move_to';
  target: Position;
  range: number;
  /** true ＝ `target` 是落腳格本身（後退），不是要繞到射程內的攻擊對象 */
  exact?: boolean;
  /** true ＝ 依突進判定找落腳格（§ 3.6） */
  dash?: boolean;
  /** true ＝ `target` 是隊長位置（跟隨隊長），不是攻擊對象 */
  follow?: boolean;
}

/**
 * 超重擋下了這次出手（§ 20.7）。每次出手判定都會發一次。
 */
export interface OverweightBlockedEvent {
  type: 'overweight_blocked';
  message: string;
}

/** 引導技這一下範圍內沒有目標（§ 23.9 旋風斬）：照樣計時，只送演出（刃光續演、武器轉圈） */
export interface ChannelPulseEvent {
  type: 'channel_pulse';
  skill: Skill;
}

export type ArpgEvent = PlayerAttackEvent | MonsterAttackEvent | MoveToEvent | OverweightBlockedEvent | ChannelPulseEvent;

export function tickArpgEngine(
  engine: ArpgEngineState,
  input: ArpgTickInput,
): ArpgEvent[] {
  const events: ArpgEvent[] = [];
  const {
    playerPos, character, skills, activeEffects, equippedGear,
    combatRules, mapMonsters, monsterInstances, map, deltaMs,
    effectiveMaxHp, effectiveMaxMp, weightPercent, hpHistory,
  } = input;

  // Sync monster combat contexts
  syncMonsterContexts(engine, mapMonsters, monsterInstances);

  // Determine weapon type for attack config
  const weapon = getEquippedWeapon(equippedGear);
  const weaponType = weapon?.type !== 'armor' ? weapon?.type : undefined;
  const attackConfig = getWeaponAttackConfig(weaponType);
  // attackConfig.range 之後會被技能撐開，普通攻擊的判定要用武器原值
  const weaponRange = attackConfig.range;

  // Pre-evaluate script to determine effective attack range
  // If script would use a ranged skill, extend the range
  const aliveForScript = buildScriptMonsters(engine);

  // 追擊距離看「腳本啟用的規則會用到什麼」，與此刻剛好選中哪一招無關。
  // 少了這一條，技能全在冷卻時射程會塌回武器射程，遠程職業就會往怪身上蹭（§ 3.1）
  attackConfig.chaseRange = getScriptChaseRange(combatRules, skills, attackConfig.range);

  const cooldownReduction = getSkillCooldownReduction(character, equippedGear, activeEffects);

  /*
   * 手動指定的技能優先於腳本（§ 3.6.3），因此追擊距離與「有沒有事可做」都要先看它 ——
   * 少了這一步，玩家指定一招射程比腳本更遠的技能時，角色會照腳本的射程走位，
   * 走到定位才發現要放的是另一招。
   */
  // 沉默中無法施展技能（`24-buff-debuff.md` § 24.5.1a）
  let manualSkill = isPlayerSilenced(activeEffects) ? null : resolveManualAttackSkill(
    engine.manualSkillId, skills, character.mp, character.hp, gameNow(), cooldownReduction, weaponType, character.rage ?? 0,
  );

  let hasExecutableAction = true;
  if (aliveForScript.length > 0) {
    const scriptCtx: CombatScriptContext = {
      character,
      monsters: aliveForScript,
      skills,
      now: gameNow(),
      cooldownReduction,
      weaponType,
      playerPos,
      primaryTargetId: engine.playerCtx.targetMonsterId ?? null,
      weaponRange,
      // 目標身上的 debuff／護盾條件要靠它（`51-auto-talent.md` § 51.4.10 的「接線」項）
      activeEffects,
      effectiveMaxHp,
      effectiveMaxMp,
      weightPercent,
      hpHistory,
      map,
      occupied: input.occupied,
      party: input.party,
    };
    // 突進可施放判定與天賦選招共用（§ 3.6）：射程內沒有落點就視同不可用，交給天賦
    if (manualSkill?.dash && !isDashExecutable(manualSkill, scriptCtx)) manualSkill = null;
    const nextAction: CombatAction | null = manualSkill
      ? { type: 'skill', skillId: manualSkill.id }
      : evaluateCombatScript(combatRules, scriptCtx);
    hasExecutableAction = nextAction !== null;
    if (nextAction?.type === 'skill' && nextAction.skillId) {
      const skill = skills.find(s => s.id === nextAction.skillId);
      if (skill && skill.type === 'attack' && skill.range && skill.range > attackConfig.range) {
        attackConfig.range = skill.range;
        // 突進是走過去打，不是遠程（§ 3.6）
        if (skill.dash) attackConfig.dash = true;
        else attackConfig.attackType = 'ranged';
      }
    }
  }

  // Update player attack cooldown from gear
  engine.playerCtx.attackCooldown = getPlayerAttackInterval(equippedGear, activeEffects, character);

  // Build monster info for player FSM
  const monsterInfos: MonsterInfo[] = [];
  for (const [id, arpgMonster] of engine.monsters) {
    monsterInfos.push({
      id,
      index: monsterInfos.length,
      position: arpgMonster.mapMonster.position,
      alive: arpgMonster.instance.currentHp > 0,
    });
  }

  // Tick player combat FSM（暈眩中暫停攻擊計時器）
  const playerStunned = isPlayerStunned(activeEffects);

  // 引導（§ 23.9 旋風斬）：每隔一段時間自動打一下；暈眩中斷；期間不做出手判定
  const now = gameNow();
  const channel = engine.channel;
  if (channel && playerStunned) engine.channel = null;
  else if (channel && now >= channel.nextTickAt) {
    const targetIds = resolveTargets(engine, { type: 'skill', skillId: channel.skill.id }, skills, playerPos, channel.skill.range ?? weaponRange);
    if (targetIds.length > 0) {
      events.push({ type: 'player_attack', action: { type: 'skill', skillId: channel.skill.id }, targetMonsterIds: targetIds, skill: channel.skill, attackType: attackConfig.attackType, channelTick: true });
    } else {
      events.push({ type: 'channel_pulse', skill: channel.skill });
    }
    channel.ticksLeft--;
    channel.nextTickAt += channel.skill.channelIntervalMs ?? 0;
    if (channel.ticksLeft <= 0) engine.channel = null;
  }
  const channeling = !!engine.channel;
  pruneUnreachable(engine.playerCtx, gameNow());
  const playerResult = tickPlayerCombat(
    engine.playerCtx,
    playerPos,
    monsterInfos,
    attackConfig,
    map,
    deltaMs,
    playerStunned,
    hasExecutableAction,
  );

  if (playerResult.action === 'move_to' && playerResult.moveTarget && playerResult.moveRange !== undefined) {
    events.push({
      type: 'move_to',
      target: playerResult.moveTarget,
      range: playerResult.moveRange,
      exact: playerResult.moveExact,
      dash: playerResult.moveDash,
      follow: playerResult.moveFollow,
    });
  }

  if (playerResult.action === 'attack' && !channeling) {
    // Use combat script to decide attack action
    const scriptCtx: CombatScriptContext = {
      character,
      monsters: buildScriptMonsters(engine),
      skills,
      now: gameNow(),
      cooldownReduction,
      weaponType,
      playerPos,
      primaryTargetId: engine.playerCtx.targetMonsterId ?? null,
      weaponRange,
      // 目標身上的 debuff／護盾條件要靠它（`51-auto-talent.md` § 51.4.10 的「接線」項）
      activeEffects,
      effectiveMaxHp,
      effectiveMaxMp,
      weightPercent,
      hpHistory,
      map,
      occupied: input.occupied,
      party: input.party,
    };

    /*
     * 手動指定只對**這一個**攻擊 tick 有效（§ 3.6.2），因此無論用不用得成都先清掉。
     * 留著會變成「按一次放兩次」：指令等在那裡，下一個 tick 又被撿起來。
     */
    const manualId = engine.manualSkillId;
    engine.manualSkillId = null;

    /**
     * 腳本評估不出動作就**不出手**，不可退回普通攻擊。
     *
     * 退回普攻會直接無視玩家的設定：關掉普通攻擊規則的人，只要怪走進武器射程
     * 就會被迫貼身平A（`41-arpg-combat.md`：「玩家關掉普通攻擊就代表不打算貼身」）。
     * 新角色的預設腳本本來就內建一條啟用的普通攻擊（`DEFAULT_COMBAT_SCRIPT`），
     * 不需要在引擎裡再補一層看不見的退路。
     *
     * 正常情況下這裡不會是 null —— `tickPlayerCombat` 在 `hasExecutableAction === false`
     * 時就不會發 `attack` 了；只有「評估兩次之間剛好有技能轉好／條件變動」的極短競態會落到這裡。
     */
    // § 3.6.3 優先權：手動指定的技能 → 戰鬥腳本 → 不動作
    const action: CombatAction | null =
      manualId && manualSkill && manualSkill.id === manualId
        ? { type: 'skill', skillId: manualId }
        : evaluateCombatScript(combatRules, scriptCtx);

    // 超重時無法攻擊也無法施放魔法（§ 20.7）。攻擊冷卻照樣走完才判定，
    // 所以訊息的頻率等同出手頻率，不會每個 frame 洗版。
    const weight = getWeightStatus(character, equippedGear, input.bagItems ?? [], activeEffects);
    if (action && isNonAttackAction(action.type) && action.type !== 'wait') {
      /*
       * 切換目標與走位（§ 51.4.9）。**消耗這次出手機會**，與「不動作」同性質 ——
       * 一個天賦格只有一個實作槽，先切目標再打就是兩格兩個 tick。
       * 超重不擋這些：走位與改打誰不是攻擊，超重的人更需要跑。
       */
      applyNonAttackAction(engine, action, scriptCtx, playerPos, activeEffects);
    } else if (!action) {
      // 沒有可執行動作：原地待命，什麼事都不做
    } else if (weight.overweight) {
      events.push({ type: 'overweight_blocked', message: getOverweightMessage(weight) });
    } else if (action.type === 'skill' && action.skillId) {
      const skill = skills.find(s => s.id === action.skillId);
      if (skill && (skill.type === 'buff' || skill.type === 'heal')) {
        // 星盤煙幕後撤：遠離最近的存活怪物後退；落點找不到就原地施放
        const nearest = skill.retreat ? nearestAliveMonster(engine, playerPos) : undefined;
        const retreatTo = skill.retreat && nearest ? planRetreat(map, playerPos, nearest, skill.retreat, input.occupied) : null;
        events.push({
          type: 'player_attack',
          action,
          targetMonsterIds: [],
          skill,
          attackType: attackConfig.attackType,
          ...(retreatTo ? { dashTo: retreatTo } : {}),
        });
      } else if (skill?.dash) {
        const event = resolveDashAttack(engine, action, skills, skill, playerPos, map, input.occupied);
        if (event) events.push(event);
      } else {
        const targetIds = resolveTargets(engine, action, skills, playerPos, skill?.range ?? weaponRange);
        if (targetIds.length > 0) {
          // 後退：射程與視線已用施放前的位置判定，落點找不到就原地出手（§ 3.6）
          const target = skill?.retreat ? engine.monsters.get(targetIds[0]) : undefined;
          const retreatTo = skill?.retreat && target
            ? planRetreat(map, playerPos, target.mapMonster.position, skill.retreat, input.occupied)
            : null;
          events.push({
            type: 'player_attack',
            action,
            targetMonsterIds: targetIds,
            skill,
            attackType: attackConfig.attackType,
            ...(retreatTo ? { dashTo: retreatTo } : {}),
          });
          // 引導技：這一下是第 1 下，之後由引擎每隔一段時間自動補打
          if (skill?.channelTicks && skill.channelTicks > 1) {
            engine.channel = { skill, ticksLeft: skill.channelTicks - 1, nextTickAt: gameNow() + (skill.channelIntervalMs ?? 0) };
          }
        }
      }
    } else {
      // 普通攻擊只有武器射程 —— resolveTargets 若不看距離，
      // 遠程站位下會變成「12 格外平A」
      const targetIds = resolveTargets(engine, action, skills, playerPos, weaponRange);
      if (targetIds.length > 0) {
        events.push({
          type: 'player_attack',
          action,
          targetMonsterIds: targetIds,
          attackType: attackConfig.attackType,
        });
      }
    }
  }

  if (input.skipMonsters) return events;

  // 單機：所有怪的目標都是這一位玩家
  events.push(...tickMonsterEngines(engine, map, deltaMs, id => ({
    memberId: 0,
    position: playerPos,
    stunned: isMonsterStunned(activeEffects, id),
    slowPercent: getMonsterDebuffModifierById(activeEffects, id, 'attack_speed'),
  })));

  return events;
}

/** 怪物這個 tick 的目標與身上的控場（多人時由實例層彙整全體成員的效果） */
export interface MonsterTargetInfo {
  memberId: number;
  position: Position;
  stunned: boolean;
  /** 攻速 debuff 百分比（負值減速） */
  slowPercent: number;
}

export function isMonsterStunned(activeEffects: ActiveEffect[], monsterId: string): boolean {
  return activeEffects.some(
    e => e.type === 'debuff' && e.target === 'monster' && e.stun && e.targetMonsterId === monsterId,
  );
}

/** 怪物這一 tick 不能移動：暈眩或定身（`24-buff-debuff.md` § 24.5.1／§ 24.5.1b） */
export function isMonsterImmobile(activeEffects: ActiveEffect[], monsterId: string): boolean {
  return activeEffects.some(
    e => e.type === 'debuff' && e.target === 'monster' && (e.stun || e.root) && e.targetMonsterId === monsterId,
  );
}

/**
 * 逐隻推進怪物 FSM，每隻對自己的目標成員判定（§ 97.7.1）。
 * `targetOf` 回 null ＝ 沒有可攻擊的對象，這隻怪本 tick 不動。
 */
export function tickMonsterEngines(
  engine: Pick<ArpgEngineState, 'monsters'>,
  map: MapData,
  deltaMs: number,
  targetOf: (monsterId: string, monster: ArpgMonster) => MonsterTargetInfo | null,
): MonsterAttackEvent[] {
  const events: MonsterAttackEvent[] = [];
  for (const [id, arpgMonster] of engine.monsters) {
    if (arpgMonster.instance.currentHp <= 0) continue;
    /*
     * 木樁不還手（`50-training-ground.md` § 50.4.1）。整個 FSM 都跳過而不是只丟掉
     * attack 事件 —— 跑 FSM 會讓它進入 chase 狀態並累積攻擊計時器，
     * 哪天有人把「木樁反擊模式」接回來時會突然一次噴出一整排攻擊。
     */
    if (arpgMonster.instance.isTrainingDummy) continue;

    const target = targetOf(id, arpgMonster);
    if (!target) continue;

    // 減速 debuff：攻速百分比換算為攻擊間隔（冰系魔法）
    const attackConfigForTick = target.slowPercent !== 0
      ? {
          ...arpgMonster.attackConfig,
          attackInterval: Math.floor(
            arpgMonster.attackConfig.attackInterval / Math.max(0.1, 1 + target.slowPercent / 100)
          ),
        }
      : arpgMonster.attackConfig;

    const result = tickMonsterCombat(
      arpgMonster.combatCtx,
      arpgMonster.mapMonster.position,
      target.position,
      attackConfigForTick,
      map,
      deltaMs,
      target.stunned,
    );

    if (result.action === 'attack') {
      events.push({
        type: 'monster_attack',
        monsterId: id,
        targetMemberId: target.memberId,
        attackType: arpgMonster.attackConfig.attackType,
        projectileSpeed: arpgMonster.instance.projectileSpeed,
        damageMultiplier: result.damageMultiplier,
      });
    }
  }
  return events;
}

export function syncMonsterContexts(
  engine: Pick<ArpgEngineState, 'monsters'>,
  mapMonsters: MapMonster[],
  monsterInstances: Map<string, MonsterInstance>,
): void {
  const currentIds = new Set(mapMonsters.map(m => m.id));

  // Remove despawned
  for (const id of engine.monsters.keys()) {
    if (!currentIds.has(id)) {
      engine.monsters.delete(id);
    }
  }

  // Add new
  for (const mm of mapMonsters) {
    if (!engine.monsters.has(mm.id)) {
      const instance = monsterInstances.get(mm.id);
      if (!instance) continue;

      engine.monsters.set(mm.id, {
        instance,
        mapMonster: mm,
        combatCtx: createMonsterCombatContext(),
        attackConfig: {
          attackType: instance.attackType,
          attackRange: instance.attackRange,
          attackInterval: instance.attackInterval,
        },
      });
    } else {
      // Update position reference
      const existing = engine.monsters.get(mm.id)!;
      existing.mapMonster = mm;
      const inst = monsterInstances.get(mm.id);
      if (inst) existing.instance = inst;
    }
  }
}

function toScriptMonster(id: string, m: ArpgMonster): ScriptMonsterView {
  return {
    id,
    instance: m.instance,
    position: m.mapMonster.position,
    casting: m.combatCtx.state === 'casting',
  };
}

/** 引擎狀態 → 天賦判定看到的怪（只留活怪，帶 id 與位置） */
export function buildScriptMonsters(engine: ArpgEngineState): ScriptMonsterView[] {
  const views: ScriptMonsterView[] = [];
  for (const [id, m] of engine.monsters) {
    if (m.instance.currentHp > 0) views.push(toScriptMonster(id, m));
  }
  return views;
}

/** FSM 當前目標（常駐天賦的目標條件用，`51-auto-talent.md` § 51.4.6）。沒有或已死亡時為 undefined */
export function getCurrentTargetView(engine: ArpgEngineState): ScriptMonsterView | undefined {
  const id = engine.playerCtx.targetMonsterId;
  const m = id ? engine.monsters.get(id) : undefined;
  if (!id || !m || m.instance.currentHp <= 0) return undefined;
  return toScriptMonster(id, m);
}

function resolveTargets(
  engine: ArpgEngineState,
  action: CombatAction,
  skills: Skill[],
  playerPos: Position,
  /** 這個動作自己的射程。主目標超出就不出手，不可沿用 FSM 被技能撐開的值 */
  maxRange: number,
): string[] {
  return resolveActionTargets({
    candidates: buildScriptMonsters(engine).map(m => ({ id: m.id, position: m.position })),
    playerPos,
    primaryTargetId: engine.playerCtx.targetMonsterId ?? null,
    action,
    skills,
    maxRange,
  });
}

/** 離玩家最近的存活怪物位置（煙幕後撤的後退方向） */
export function nearestAliveMonster(engine: ArpgEngineState, playerPos: Position): Position | undefined {
  let best: Position | undefined;
  let bestDist = Infinity;
  for (const m of engine.monsters.values()) {
    if (m.instance.currentHp <= 0) continue;
    const p = m.mapMonster.position;
    const d = Math.hypot(p.x - playerPos.x, p.y - playerPos.y);
    if (d < bestDist) { bestDist = d; best = p; }
  }
  return best;
}

/**
 * 突進出手（`41-arpg-combat.md` § 3.6）：主目標 ＋ 落點。沒有落點就不出手。
 */
function resolveDashAttack(
  engine: ArpgEngineState,
  action: CombatAction,
  skills: Skill[],
  skill: Skill,
  playerPos: Position,
  map: MapData,
  occupied: Set<string> | undefined,
): PlayerAttackEvent | null {
  const range = skill.range ?? 0;
  const [targetId] = resolveTargets(engine, action, skills, playerPos, range);
  const target = targetId ? engine.monsters.get(targetId) : undefined;
  if (!targetId || !target) return null;
  const plan = planDash(map, playerPos, target.mapMonster.position, range, occupied);
  // 找不到落點：可選突進的技能原地施放（`07-affix-ability.md` § 7S.5 神聖懲擊強化）
  if (!plan && !skill.dashOptional) return null;
  return {
    type: 'player_attack',
    action,
    targetMonsterIds: [targetId],
    skill,
    attackType: 'melee',
    ...(plan?.moves ? { dashTo: plan.landing } : {}),
  };
}

/** 切換目標／走位動作的實際效果（`51-auto-talent.md` § 51.4.9） */
function applyNonAttackAction(
  engine: ArpgEngineState,
  action: CombatAction,
  ctx: CombatScriptContext,
  playerPos: Position,
  activeEffects: ActiveEffect[],
): void {
  const now = gameNow();

  if (action.type === 'lock_target') {
    // 鎖定：把當下的目標釘住，FSM 不再改挑最近的一隻
    engine.playerCtx.lockedTargetId = engine.playerCtx.targetMonsterId ?? null;
    return;
  }

  const strategy = TARGET_STRATEGY_OF[action.type];
  if (strategy) {
    const candidates: TargetPickCandidate[] = ctx.monsters.map(m => ({
      id: m.id,
      position: m.position,
      hpPercent: m.instance.maxHp > 0 ? (m.instance.currentHp / m.instance.maxHp) * 100 : 0,
      race: m.instance.race,
      element: m.instance.element,
      debuffTags: activeEffects
        .filter(e => e.target === 'monster' && e.targetMonsterId === m.id && now - e.startTime < e.duration)
        .flatMap(e => e.tags),
      affixes: m.instance.affixes ?? [],
    }));
    const resolved: TargetStrategy = !action.invert
      ? strategy
      : strategy === 'by_debuff' ? 'by_lacking_debuff'
        : strategy === 'by_affix' ? 'by_lacking_affix'
          : strategy;
    const picked = pickTargetBy(resolved, candidates, playerPos, action.match);
    // 挑不到就維持原目標 —— 切不成不該讓角色變成沒有目標
    if (picked) {
      engine.playerCtx.targetMonsterId = picked;
      engine.playerCtx.lockedTargetId = null;
    }
    return;
  }

  // 走位：只設意圖，實際移動由 FSM 在下一幀處理
  if (action.type === 'keep_distance' || action.type === 'close_in' || action.type === 'follow_leader') {
    engine.playerCtx.moveIntent = { kind: action.type, distance: action.distance, followMode: action.followMode };
  }
}

const TARGET_STRATEGY_OF: Partial<Record<string, TargetStrategy>> = {
  switch_target_lowest_hp: 'lowest_hp',
  switch_target_highest_hp: 'highest_hp',
  switch_target_farthest: 'farthest',
  switch_target_by_kind: 'by_kind',
  // `invert` 決定切到「帶著的」還是「沒有的」（§ 51.4.9 T6）
  switch_target_by_debuff: 'by_debuff',
  switch_target_by_affix: 'by_affix',
};
