import { getWeaponRange, isRangedWeapon } from '../models/equipment';
import type { Position, MapData } from '../models/mapControl';
import { hasLineOfSight, getDistance, isWithinAttackRange } from './lineOfSight';
import { FOLLOW_LEADER_STOP_DISTANCE, type FollowMode } from '../models/scriptEngine';

export type PlayerCombatState = 'idle' | 'chasing' | 'attacking';

/** 走位意圖（`51-auto-talent.md` § 51.4.9）。由天賦動作設定，FSM 在下一幀消費 */
export interface MoveIntent {
  kind: 'keep_distance' | 'close_in' | 'follow_leader';
  /** 目標距離（格）。未帶時用武器射程 */
  distance?: number;
  /** `follow_leader` 用。未帶＝純跟隨 */
  followMode?: FollowMode;
}

export interface PlayerCombatContext {
  state: PlayerCombatState;
  targetMonsterId: string | null;
  attackCooldown: number;
  attackTimer: number;
  /**
   * 鎖定目標（§ 51.4.9 的 `lock_target`）。非 null 時 FSM 不改挑最近的一隻，
   * 直到那隻死掉或離場。
   */
  lockedTargetId: string | null;
  /** 走位意圖。設了之後由 FSM 消費一次就清掉 */
  moveIntent: MoveIntent | null;
  /** 走不到的怪 → 排除到期的遊戲時間（`41-arpg-combat.md` § 4.3）。FSM 選目標時跳過 */
  unreachableUntil: Map<string, number>;
  /** 追擊卡住的計時起點（§ 4.3）：追擊的目標、當時的位置與時間。沒在追擊為 null */
  chaseAnchor: { targetId: string; position: Position; since: number } | null;
  /** 跟隨隊長中的模式（§ 51.4.9）：走到隊長 `FOLLOW_LEADER_STOP_DISTANCE` 格內、或沒有隊長可跟才解除；沒在跟隨為 null */
  following: FollowMode | null;
  /** 隊長當下位置，每 tick 由呼叫端更新；沒有可跟的隊長為 null */
  leaderPosition: Position | null;
}

/** 走不到的怪排除多久（`41-arpg-combat.md` § 4.3） */
export const UNREACHABLE_TARGET_EXCLUDE_MS = 5000;

/** 追擊中連續這麼久移動不到 `CHASE_STALL_DISTANCE`，視同走不到（§ 4.3） */
export const CHASE_STALL_MS = 2000;
export const CHASE_STALL_DISTANCE = 0.5;

export function createPlayerCombatContext(): PlayerCombatContext {
  return {
    state: 'idle',
    targetMonsterId: null,
    attackCooldown: 1200,
    attackTimer: 0,
    lockedTargetId: null,
    moveIntent: null,
    unreachableUntil: new Map(),
    chaseAnchor: null,
    following: null,
    leaderPosition: null,
  };
}

export interface MonsterInfo {
  id: string;
  index: number;
  position: Position;
  alive: boolean;
}

export interface AttackConfig {
  attackType: 'melee' | 'ranged';
  /**
   * **出手判定**：當下這一擊打不打得到。等於腳本此刻選中的動作自己的射程
   * （技能用 `skill.range`，普通攻擊用武器射程）。
   */
  range: number;
  /**
   * **追擊距離**：要走多近才停。等於腳本啟用規則會用到的最遠射程。
   *
   * 與 `range` 分開：技能全在冷卻時 `range` 會塌回武器射程，**不可拿它當追擊目標**
   * （`41-arpg-combat.md` § 3.1）。省略時視同 `range`。
   */
  chaseRange?: number;
  /** `range` 是突進技能的射程：追擊落腳格改用突進判定（`41-arpg-combat.md` § 3.6） */
  dash?: boolean;
}

export function getWeaponAttackConfig(weaponType: string | undefined): AttackConfig {
  return {
    attackType: isRangedWeapon(weaponType) ? 'ranged' : 'melee',
    range: getWeaponRange(weaponType),
  };
}

/**
 * 腳本啟用的規則實際會用到的最遠射程 —— 這才是角色該站的位置。
 *
 * **停用的規則不計入**：武器射程不是無條件起點。
 * 一條啟用的攻擊規則都沒有時才退回武器射程。
 */
export function getScriptChaseRange(
  rules: { enabled: boolean; action: { type: string; skillId?: string } }[],
  skills: { id: string; type: string; range?: number }[],
  weaponRange: number,
): number {
  let max = 0;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.action.type === 'normal_attack') {
      max = Math.max(max, weaponRange);
      continue;
    }
    if (rule.action.type !== 'skill' || !rule.action.skillId) continue;
    const skill = skills.find(s => s.id === rule.action.skillId);
    // 只看攻擊技能：buff／heal 的 range 0 是「對自己」，不是站位依據
    if (skill?.type === 'attack' && skill.range) max = Math.max(max, skill.range);
  }
  return max > 0 ? max : weaponRange;
}

export interface PlayerTickResult {
  action: 'none' | 'move_to' | 'attack';
  moveTarget?: Position;
  moveRange?: number;
  /** `moveTarget` 是落腳格本身，不是攻擊對象；`findAttackPosition` 必定排除該格，不可用它解析 */
  moveExact?: boolean;
  /** 依突進判定找落腳格（`AttackConfig.dash`） */
  moveDash?: boolean;
  /** `moveTarget` 是隊長位置（跟隨隊長），不是攻擊對象 */
  moveFollow?: boolean;
  attackTargetIdx?: number;
}

/**
 * 追擊中最多能累積到冷卻的幾成。
 * 1 = 走路時間全算（密集怪群下 DPS 會超過攻速面板）、0 = 全部抹掉（走路白走）。
 */
const CHASE_COOLDOWN_CARRY = 0.5;

export function tickPlayerCombat(
  ctx: PlayerCombatContext,
  playerPos: Position,
  monsters: MonsterInfo[],
  attackConfig: AttackConfig,
  map: MapData,
  deltaMs: number,
  isStunned: boolean = false,
  /**
   * 腳本此刻是否有可執行的動作。false 代表技能都在冷卻（或條件不成立），
   * 此時**不可用 `range` 當追擊目標**，改用 `chaseRange` 原地等。
   */
  hasExecutableAction: boolean = true,
): PlayerTickResult {
  // 暈眩：攻擊計時器暫停、無法行動（§ 24.5.1）
  if (isStunned) return { action: 'none' };

  const follow = tickFollowLeader(ctx, playerPos, deltaMs);
  if (follow) {
    return ctx.following === 'fight'
      ? strikeWhileFollowing(ctx, playerPos, monsters, attackConfig, map, deltaMs, hasExecutableAction) ?? follow
      : follow;
  }

  const aliveMonsters = monsters.filter(m => m.alive);

  // No enemies → idle
  if (aliveMonsters.length === 0) {
    ctx.state = 'idle';
    ctx.targetMonsterId = null;
    return { action: 'none' };
  }

  // Select target if none or current target dead
  const currentTarget = ctx.targetMonsterId
    ? monsters.find(m => m.id === ctx.targetMonsterId)
    : null;

  if (!currentTarget || !currentTarget.alive || ctx.unreachableUntil.has(currentTarget.id)) {
    /**
     * 鎖定的目標死掉或離場就自動解鎖（`51-auto-talent.md` § 51.4.9）——
     * 不清的話 FSM 會一直卡在一個不存在的 id 上，等於角色停手。
     */
    if (ctx.lockedTargetId && ctx.lockedTargetId === ctx.targetMonsterId) {
      ctx.lockedTargetId = null;
    }
    const nearest = findNearestMonster(playerPos, aliveMonsters.filter(m => !ctx.unreachableUntil.has(m.id)));
    if (!nearest) {
      ctx.state = 'idle';
      ctx.targetMonsterId = null;
      return { action: 'none' };
    }
    ctx.targetMonsterId = nearest.id;
  }

  const target = monsters.find(m => m.id === ctx.targetMonsterId)!;

  /**
   * 走位意圖（§ 51.4.9）。**消費一次就清掉** —— 它是「這個 tick 要移動」的指令，
   * 留著會變成角色永遠在退，連攻擊都不做。
   */
  if (ctx.moveIntent) {
    const intent = ctx.moveIntent;
    ctx.moveIntent = null;
    const move = resolveMoveIntent(intent, playerPos, target, attackConfig);
    if (move) {
      ctx.state = 'chasing';
      // 走位期間攻擊計時器照走：走路的時間本來就過去了
      ctx.attackTimer = Math.min(ctx.attackTimer + deltaMs, ctx.attackCooldown);
      return move;
    }
  }
  const inRange = isWithinAttackRange(playerPos, target.position, attackConfig.range);
  const hasLos = hasLineOfSight(playerPos, target.position, map);

  // Can attack?
  if (inRange && hasLos) {
    ctx.state = 'attacking';
    ctx.attackTimer += deltaMs;

    // 腳本此刻沒有可執行動作 → **不出手**（玩家關掉普通攻擊就代表不打算平A）。
    // 計時器夾在上限而不是歸零，冷卻一結束就能立刻出手，不必再等一個完整攻擊間隔。
    if (!hasExecutableAction) {
      if (ctx.attackTimer >= ctx.attackCooldown) ctx.attackTimer = ctx.attackCooldown;
      return { action: 'none' };
    }

    if (ctx.attackTimer >= ctx.attackCooldown) {
      ctx.attackTimer = 0;
      return { action: 'attack', attackTargetIdx: target.index };
    }
    return { action: 'none' };
  }

  // 沒有可執行動作時，只走到「腳本會用到的最遠射程」為止，不追到武器射程
  const moveRange = hasExecutableAction
    ? attackConfig.range
    : attackConfig.chaseRange ?? attackConfig.range;

  // 已經在該站的位置、視線也通 → 原地等冷卻，不要再往前蹭
  if (isWithinAttackRange(playerPos, target.position, moveRange) && hasLos) {
    ctx.state = 'attacking';
    // 計時器照走，冷卻一結束就能立刻出手，不必再等一個完整攻擊間隔
    ctx.attackTimer += deltaMs;
    if (ctx.attackTimer >= ctx.attackCooldown) ctx.attackTimer = ctx.attackCooldown;
    return { action: 'none' };
  }

  // Need to get closer
  ctx.state = 'chasing';
  /**
   * 追擊中計時器**照走，但只累積到冷卻的一半**（`41-arpg-combat.md` § 3.1）。
   *
   * **不可歸零，也不可整段照算**，一律折半。
   * 已經超過一半的不倒扣。
   */
  const carried = ctx.attackCooldown * CHASE_COOLDOWN_CARRY;
  if (ctx.attackTimer < carried) {
    ctx.attackTimer = Math.min(ctx.attackTimer + deltaMs, carried);
  }
  return {
    action: 'move_to', moveTarget: target.position, moveRange,
    ...(hasExecutableAction && attackConfig.dash ? { moveDash: true } : {}),
  };
}

/**
 * 跟隨隊長（§ 51.4.9）：意圖進來就進入跟隨，走到隊長停止距離內才回到一般打怪。
 * 純跟隨期間不出手，攻擊計時器照追擊折半累積；邊走邊打另見 `strikeWhileFollowing`。
 */
function tickFollowLeader(ctx: PlayerCombatContext, playerPos: Position, deltaMs: number): PlayerTickResult | null {
  if (ctx.moveIntent?.kind === 'follow_leader') {
    ctx.following = ctx.moveIntent.followMode ?? 'pure';
    ctx.moveIntent = null;
  }
  if (!ctx.following) return null;
  const leader = ctx.leaderPosition;
  if (!leader || getDistance(playerPos, leader) <= FOLLOW_LEADER_STOP_DISTANCE) {
    ctx.following = null;
    return null;
  }
  ctx.state = 'chasing';
  if (ctx.following === 'pure') {
    const carried = ctx.attackCooldown * CHASE_COOLDOWN_CARRY;
    if (ctx.attackTimer < carried) ctx.attackTimer = Math.min(ctx.attackTimer + deltaMs, carried);
  }
  return { action: 'move_to', moveTarget: leader, moveRange: FOLLOW_LEADER_STOP_DISTANCE, moveFollow: true };
}

/**
 * 邊走邊打：射程內有視線的怪，冷卻到了就出手，否則繼續走向隊長；不為了打怪偏離路線。
 * 目標優先沿用當前目標，不在射程內才改挑射程內最近的一隻。攻擊計時器照常累積。
 */
function strikeWhileFollowing(
  ctx: PlayerCombatContext,
  playerPos: Position,
  monsters: MonsterInfo[],
  attackConfig: AttackConfig,
  map: MapData,
  deltaMs: number,
  hasExecutableAction: boolean,
): PlayerTickResult | null {
  ctx.attackTimer = Math.min(ctx.attackTimer + deltaMs, ctx.attackCooldown);
  const strikable = (m: MonsterInfo) => m.alive && !ctx.unreachableUntil.has(m.id)
    && isWithinAttackRange(playerPos, m.position, attackConfig.range) && hasLineOfSight(playerPos, m.position, map);
  const current = monsters.find(m => m.id === ctx.targetMonsterId);
  const target = current && strikable(current) ? current : findNearestMonster(playerPos, monsters.filter(strikable));
  if (!target) return null;
  ctx.targetMonsterId = target.id;
  if (!hasExecutableAction || ctx.attackTimer < ctx.attackCooldown) return null;
  ctx.attackTimer = 0;
  ctx.state = 'attacking';
  return { action: 'attack', attackTargetIdx: target.index };
}

/** 追擊找不到攻擊位置：該怪排除 `UNREACHABLE_TARGET_EXCLUDE_MS`，清目標回 IDLE（§ 4.3） */
export function markTargetUnreachable(ctx: PlayerCombatContext, now: number): void {
  if (ctx.targetMonsterId) {
    ctx.unreachableUntil.set(ctx.targetMonsterId, now + UNREACHABLE_TARGET_EXCLUDE_MS);
    if (ctx.lockedTargetId === ctx.targetMonsterId) ctx.lockedTargetId = null;
  }
  ctx.targetMonsterId = null;
  ctx.state = 'idle';
  ctx.chaseAnchor = null;
}

/**
 * 追擊卡住偵測（§ 4.3）：這個 tick 有在追擊才呼叫。回傳 true ＝ 已卡住 `CHASE_STALL_MS`，
 * 由呼叫端照走不到處理。換目標或移動滿 `CHASE_STALL_DISTANCE` 重新計時。
 */
export function trackChaseStall(ctx: PlayerCombatContext, playerPos: Position, now: number): boolean {
  const targetId = ctx.targetMonsterId;
  if (!targetId) {
    ctx.chaseAnchor = null;
    return false;
  }
  const anchor = ctx.chaseAnchor;
  if (!anchor || anchor.targetId !== targetId || getDistance(anchor.position, playerPos) >= CHASE_STALL_DISTANCE) {
    ctx.chaseAnchor = { targetId, position: { ...playerPos }, since: now };
    return false;
  }
  return now - anchor.since >= CHASE_STALL_MS;
}

/** 移除已到期的排除 */
export function pruneUnreachable(ctx: PlayerCombatContext, now: number): void {
  for (const [id, until] of ctx.unreachableUntil) {
    if (until <= now) ctx.unreachableUntil.delete(id);
  }
}

function findNearestMonster(
  playerPos: Position,
  monsters: MonsterInfo[]
): MonsterInfo | null {
  let nearest: MonsterInfo | null = null;
  let minDist = Infinity;

  for (const m of monsters) {
    const d = getDistance(playerPos, m.position);
    if (d < minDist) {
      minDist = d;
      nearest = m;
    }
  }
  return nearest;
}

/**
 * 走位意圖 → 移動指令。回 null 代表不必動（已經在該站的位置）。
 *
 * 三種意圖的共同點是「相對於某個東西的距離」：
 * 保持距離與進逼看**當前目標**，脫離看**最近的怪**。
 */
function resolveMoveIntent(
  intent: MoveIntent,
  playerPos: Position,
  target: MonsterInfo,
  attackConfig: AttackConfig,
): PlayerTickResult | null {
  const want = intent.distance ?? attackConfig.range;
  const dist = getDistance(playerPos, target.position);

  if (intent.kind === 'close_in') {
    if (dist <= want) return null;
    return { action: 'move_to', moveTarget: target.position, moveRange: want };
  }

  if (dist >= want) return null;

  // 沿著「怪 → 玩家」的方向退到目標距離
  const dx = playerPos.x - target.position.x;
  const dy = playerPos.y - target.position.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    action: 'move_to',
    moveTarget: {
      x: Math.round(target.position.x + (dx / len) * want),
      y: Math.round(target.position.y + (dy / len) * want),
    },
    moveRange: 0,
    moveExact: true,
  };
}
