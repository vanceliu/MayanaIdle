/**
 * Wiki 技能頁「狀態種類」：依 category 分組，列出兩個以上來源共用同一種狀態的組（`24-buff-debuff.md` § 24.3）。
 * 來源：基礎魔法、職業技能（含星盤強化／分支改寫）、加速藥水、武器隨機技能凍結打擊、星盤星座爆擊撕裂。
 */
import { SKILL_CATALOG, buffCategoryOf, formatBuffDuration, formatDebuffDuration, type Skill, type SkillDebuffDef } from '../../models/skill';
import { CLASS_SKILLS } from '../../models/classSkills';
import { CLASS_NAMES_ZH } from '../../models/character';
import { STAR_EXTENSION_ABILITIES } from '../../models/starExtension';
import { applyStarExtension } from '../../models/abilitySkill';
import { starExtensionTitle } from '../../models/starBoardV2';
import { SPEED_POTION_CONFIG } from '../../stores/gameStore';
import { SPEED_POTION_ATTACK_SPEED_PERCENT } from '../../models/effect';
import { ABILITY_FREEZE_DURATION_MS, ABILITY_FREEZE_SLOW_PERCENT, getAbilityDefinition } from '../../models/ability';
import { STAR_ON_CRIT } from '../../systems/arpgEventHandler';

export type StatusTarget = 'self' | 'monster';

export interface StatusSource {
  /** 技能名；星盤改寫為 `技能・分支名` */
  name: string;
  /** 基礎魔法／職業名／藥水／武器隨機技能／星盤星座 */
  owner: string;
  effect: string;
}

export interface StatusGroup {
  category: string;
  label: string;
  target: StatusTarget;
  /** true：後施放覆蓋前者；false：存續期間不可重新施加（DoT、控場） */
  refreshable: boolean;
  sources: StatusSource[];
}

/** 共用狀態組的顯示名稱（category → 名稱） */
export const STATUS_CATEGORY_LABELS: Record<string, string> = {
  accuracy: '命中提升',
  'defense-buff': '防禦提升',
  'weapon-bless': '武器祝福',
  speed: '加速',
  sanctuary: '聖域',
  slow: '減速',
  'defense-down': '防禦下降',
  stun: '暈眩',
  root: '定身',
  bleeding: '流血',
};

interface Entry extends StatusSource {
  key: string;
  category: string;
  target: StatusTarget;
  refreshable: boolean;
  /** 同一招的星盤改寫視為同一來源 */
  origin: string;
}

const isRefreshableDebuff = (d: SkillDebuffDef) => !d.dotDamage && !d.dotDamagePercent && !d.stun && !d.root;
const seconds = (ms: number) => `${ms / 1000} 秒`;
/** 怪物減益秒數，格式同 `formatDebuffDuration` */
const debuffSeconds = (ms: number) => `${ms / 1000}s`;

function skillEntries(skill: Skill, name: string, owner: string, origin: string): Entry[] {
  const out: Entry[] = [];
  const add = (category: string, target: StatusTarget, refreshable: boolean, effect: string) =>
    out.push({ key: `${target}:${category}`, category, target, refreshable, name, owner, origin, effect });
  if (skill.type === 'buff' && skill.buffDuration) {
    add(buffCategoryOf(skill), 'self', true, `${skill.buffEffect ?? skill.description ?? ''}（${formatBuffDuration(skill)}）`);
  }
  if (skill.selfBuff) add(skill.selfBuff.category, 'self', true, `${skill.selfBuff.description}（${seconds(skill.selfBuff.duration)}）`);
  for (const d of [skill.applyDebuff, skill.onHitDebuff]) {
    if (d) add(d.category, 'monster', isRefreshableDebuff(d), `${d.description}（${formatDebuffDuration(d)}）`);
  }
  if (skill.landingSplash?.slowPercent) {
    add('slow', 'monster', true, `攻擊速度降低${skill.landingSplash.slowPercent}%（${debuffSeconds(skill.landingSplash.slowMs)}）`);
  }
  return out;
}

function allEntries(): Entry[] {
  const entries: Entry[] = [];
  for (const s of SKILL_CATALOG) entries.push(...skillEntries({ ...s, lastUsedAt: 0 }, s.name, '基礎魔法', s.id));
  for (const c of CLASS_SKILLS) {
    const base = { ...c.skill, lastUsedAt: 0 };
    const owner = CLASS_NAMES_ZH[c.className];
    const baseEntries = skillEntries(base, c.name, owner, c.id);
    entries.push(...baseEntries);
    for (const [node, effect] of Object.entries(STAR_EXTENSION_ABILITIES[c.id] ?? {})) {
      const title = starExtensionTitle(c.id, node as 'boost' | 'branch' | 'rage') ?? node;
      const extended = skillEntries(applyStarExtension(base, effect), `${c.name}・${title}`, owner, c.id);
      entries.push(...extended.filter(e => !baseEntries.some(b => b.key === e.key)));
    }
  }
  for (const [type, cfg] of Object.entries(SPEED_POTION_CONFIG)) {
    entries.push({ key: 'self:speed', category: 'speed', target: 'self', refreshable: true, name: cfg.name, owner: '藥水', origin: `potion-${type}`, effect: `攻速+${SPEED_POTION_ATTACK_SPEED_PERCENT}%（${formatBuffDuration({ type: 'buff', buffDuration: cfg.duration })}）` });
  }
  entries.push({
    key: 'monster:slow', category: 'slow', target: 'monster', refreshable: true, name: getAbilityDefinition('freezing_strike')!.name, owner: '武器隨機技能', origin: 'freezing_strike',
    effect: `攻擊速度降低${ABILITY_FREEZE_SLOW_PERCENT}%（${debuffSeconds(ABILITY_FREEZE_DURATION_MS)}）`,
  });
  entries.push({
    key: 'monster:bleeding', category: 'bleeding', target: 'monster', refreshable: false, name: '爆擊撕裂', owner: '星盤星座', origin: 'star-crit-bleed',
    effect: `爆擊時，每秒基礎物理傷害 ${STAR_ON_CRIT.bleedPercent * 100}%（${debuffSeconds(STAR_ON_CRIT.bleedMs)}）`,
  });
  return entries;
}

/** 兩個以上不同來源共用的狀態組，增益在前、怪物減益在後 */
export function sharedStatusGroups(): StatusGroup[] {
  const groups = new Map<string, Entry[]>();
  for (const e of allEntries()) groups.set(e.key, [...(groups.get(e.key) ?? []), e]);
  return [...groups.values()]
    .filter(list => new Set(list.map(e => e.origin)).size >= 2)
    .map(list => ({
      category: list[0].category,
      label: STATUS_CATEGORY_LABELS[list[0].category] ?? list[0].category,
      target: list[0].target,
      refreshable: list[0].refreshable,
      sources: list.map(({ name, owner, effect }) => ({ name, owner, effect })),
    }))
    .sort((a, b) => (a.target === b.target ? 0 : a.target === 'self' ? -1 : 1));
}
