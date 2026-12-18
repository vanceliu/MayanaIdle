/**
 * 全隊技能套用到隊友（`23-class-magic.md` § 23.6 全隊技能規則）。
 *
 * 對象＝同一隊伍實例的在場存活隊友，不含施放者；數值由施放者算好傳入。
 * 戰鬥天賦（`processPlayerAttack`）與常駐／快捷格（`castSelfSkill`）兩條施放路徑共用。
 */
import type { Session } from '../stores/session';
import type { Skill } from '../models/skill';
import type { ActiveEffect } from '../models/effect';
import type { CombatLog } from '../stores/gameStore';
import { getEffectiveMaxHp } from '../stores/gameStore';
import type { Position } from '../models/mapControl';
import { memberIdOf, memberPosition, presentMembers } from './mapInstance';
import { applyPlayerBuff } from './playerDebuffSystem';
import { getDistance } from './lineOfSight';
import type { PartyScriptView } from './scriptRunner';
import type { StatModifier } from '../models/effect';
import { MAGIC_ATTACK_PCT_STAT, STAR_MELEE_THORNS_STAT } from '../models/abilitySkill';
import { RAGE_PER_SECOND_STAT } from '../models/rage';

const MAX_LOGS = 200;

export interface PartyHeal {
  memberId: number;
  healed: number;
}

export function partyRecipients(caster: Session): Session[] {
  const instance = caster.instance;
  if (!instance) return [];
  return presentMembers(instance).filter(m => m !== caster && (m.game.getState().character?.hp ?? 0) > 0);
}

/** 隊友 HP 百分比（`51-auto-talent.md` § 51.4.7 隊友 HP） */
export function teammateHpPercents(caster: Session): number[] {
  return partyRecipients(caster).map(m => {
    const gs = m.game.getState();
    const char = gs.character!;
    const max = getEffectiveMaxHp(char, gs.equippedGear, gs.activeEffects);
    return max > 0 ? (char.hp / max) * 100 : 100;
  });
}

/** 同實例的存活隊長；自己是隊長、沒有隊伍、隊長不在同一實例或已死亡時為 null */
function presentLeader(session: Session): Session | null {
  const leaderId = session.instance?.party?.leaderId() ?? null;
  if (leaderId === null || leaderId === memberIdOf(session)) return null;
  return partyRecipients(session).find(m => memberIdOf(m) === leaderId) ?? null;
}

/** 跟隨隊長的目的地；沒有可跟的隊長為 null */
export function leaderPosition(session: Session): Position | null {
  const leader = presentLeader(session);
  return leader ? memberPosition(leader) : null;
}

/** 隊伍條件與跟隨隊長的判定輸入（`51-auto-talent.md` § 51.4.5）。沒有隊伍為 undefined */
export function partyScriptView(session: Session): PartyScriptView | undefined {
  const instance = session.instance;
  if (!instance?.party) return undefined;
  const teammateTargetHpPercents: number[] = [];
  for (const member of partyRecipients(session)) {
    const targetId = member.combat?.engine.playerCtx.targetMonsterId;
    const target = targetId ? instance.monsterInstances.get(targetId) : undefined;
    if (!target || target.currentHp <= 0) continue;
    teammateTargetHpPercents.push(target.maxHp > 0 ? (target.currentHp / target.maxHp) * 100 : 0);
  }
  const leader = leaderPosition(session);
  return {
    teammateTargetHpPercents,
    leaderDistance: leader ? getDistance(memberPosition(session), leader) : null,
  };
}

function casterName(caster: Session): string {
  return caster.game.getState().character?.name ?? '';
}

function appendLog(session: Session, log: CombatLog): void {
  const existing = session.game.getState().combatLogs;
  session.game.setState({ combatLogs: [...existing.slice(-(MAX_LOGS - 1)), log] });
}

/** 每位隊友回復 `amount`，各自夾在有效最大 HP 之內；回復 0 的不列入結果 */
export function shareHealWithParty(caster: Session, skill: Skill, amount: number): PartyHeal[] {
  if (!skill.party || amount <= 0) return [];
  const name = casterName(caster);
  const heals: PartyHeal[] = [];
  for (const member of partyRecipients(caster)) {
    const gs = member.game.getState();
    const char = gs.character!;
    const healed = Math.min(getEffectiveMaxHp(char, gs.equippedGear, gs.activeEffects) - char.hp, amount);
    if (healed <= 0) continue;
    member.game.setState({ character: { ...char, hp: char.hp + healed } });
    appendLog(member, { text: `${name} 的 ${skill.name} 回復 ${healed} HP`, type: 'player' });
    heals.push({ memberId: memberIdOf(member), healed });
  }
  return heals;
}

/** 打折後的 buff 說明用的數值名稱（`partyScale` 的技能會帶到的 stat） */
const SCALED_STAT_LABELS: Record<string, string> = {
  attack_power: '攻擊力',
  hp_regen: '回血',
  [MAGIC_ATTACK_PCT_STAT]: '魔法攻擊',
  defense: '防禦',
  [RAGE_PER_SECOND_STAT]: '每秒怒氣',
  damageReduction: '減傷',
  [STAR_MELEE_THORNS_STAT]: '近戰反彈',
};

const scaleValue = (value: number, scale: number) => Math.round(value * scale * 10) / 10;

/** 隊友拿到的 buff：數值乘 `scale`，說明改寫成打折後的數值（`23-class-magic.md` § 23.9 戰吼） */
export function scalePartyBuff(buff: ActiveEffect, scale: number): ActiveEffect {
  const modifiers: StatModifier[] | undefined = buff.modifiers?.map(m => ({ ...m, value: scaleValue(m.value, scale) }));
  const description = (modifiers ?? [])
    .filter(m => SCALED_STAT_LABELS[m.stat])
    .map(m => `${SCALED_STAT_LABELS[m.stat]} +${m.value}${m.isPercent ? '%' : ''}`)
    .join('，');
  return {
    ...buff,
    modifiers,
    ...(buff.hot && { hot: { ...buff.hot, amount: scaleValue(buff.hot.amount, scale) } }),
    ...(buff.shieldRemaining !== undefined && { shieldRemaining: scaleValue(buff.shieldRemaining, scale) }),
    description: `${description}（隊友效果 ${Math.round(scale * 100)}%）`,
  };
}

/**
 * 每位隊友各拿一份 `buff` 的複本（護盾吸收量各自獨立）；同 category 以最後施放的為準。
 * 技能帶 `partyScale` 時，隊友的複本數值打折。
 */
export function shareBuffWithParty(caster: Session, skill: Skill, buff: ActiveEffect): void {
  if (!skill.party) return;
  const name = casterName(caster);
  const shared = skill.partyScale !== undefined ? scalePartyBuff(buff, skill.partyScale) : buff;
  for (const member of partyRecipients(caster)) {
    const copy: ActiveEffect = { ...shared, id: `${buff.id}-${memberIdOf(member)}` };
    const applied = applyPlayerBuff(member.game.getState().activeEffects, copy);
    member.game.setState({ activeEffects: applied.effects });
    appendLog(member, { text: `${name} 對你施放 ${skill.name}`, type: 'player' });
  }
}
