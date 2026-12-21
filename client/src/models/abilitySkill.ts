/**
 * 星盤技能延伸對職業技能的改寫（`56-star-chart.md` § 56.5「技能延伸」），數值由 `starExtension.ts` 帶入；
 * 另含隨機技能的「下一次攻擊」類 buff（`07-affix-ability.md` § 7S.5 蓄勢、爆擊亢奮）。
 * 改寫只作用於解析後的技能（`skillStar.ts` 的 `resolveSkill`），存回 store 的仍是原技能。
 */
import type { StarExtensionEffect } from './starExtension';
import { MELEE_WEAPON_REQUIREMENT, type Skill, type SkillDebuffDef } from './skill';
import type { ActiveEffect, StatModifier } from './effect';
import { RAGE_COST_REDUCTION_STAT } from './rage';
import { ABILITY_SPLASH_RADIUS, findAbility, type Ability } from './ability';
import { UNTIMED_EFFECT_MS } from './effect';

type GearLike = { ability?: Ability } | null | undefined;

/** 魔法節約強化：buff 持續 */
const GREATER_CDR_DURATION_MS = 180_000;
/** 炎刃附魔：非弓的附加火傷害 */
const FIRE_ARROW_ANY_WEAPON_BONUS = 15;
/** 致命餘韻：施放後自身爆傷 +X% */
const DEADLY_STRIKE_CRIT_DAMAGE = 50;
/** 急凍：一次打出的秒數 */
const POISON_MIST_INSTANT_TICKS = 10;

/** 火矢附魔強化：非弓也附加 +15（`systems/combat.ts` 的 `fireEnchantApplies()`） */
export const FIRE_ENCHANT_ANY_WEAPON_STAT = 'fire_damage_any_weapon';
/** 精神匯聚強化：下一次攻擊技能傷害加成的 buff（§ 7S.5 牧師） */
export const NEXT_ATTACK_BONUS_CATEGORY = 'ability-next-attack';
export const NEXT_ATTACK_BONUS_STAT = 'next_attack_damage';
/** 淬毒強化：施放淬毒時寫進 buff 的毒傷加成%，命中上毒時讀取 */
export const ENVENOM_DOT_BONUS_STAT = 'envenom_dot_bonus';
/** 星盤劇毒技藝：淬毒改由技能命中施加（buff stat，值 1） */
export const ENVENOM_ON_SKILL_STAT = 'envenom_on_skill';
/** 星盤影返：迴避成功後下一次攻擊必定爆擊（buff category 與 stat） */
export const NEXT_CRIT_CATEGORY = 'star-shadow-return';
export const NEXT_CRIT_STAT = 'next_attack_crit';
/** 星盤魔力屏障：受到傷害的 X% 由 MP 扣抵（buff stat） */
export const MANA_BARRIER_STAT = 'mana_barrier';
/** 星盤法力循環：施放技能回復該次 MP 消耗的 X%（buff stat） */
export const MP_REFUND_STAT = 'mp_refund';
/** 星盤生命湧泉：每次回血另加有效最大 HP X%（buff stat） */
export const HP_REGEN_MAX_PERCENT_STAT = 'hp_regen_max_percent';
/** 冰之風暴的減速（攻擊速度 −X%，同凍結打擊） */
const ICE_STORM_SLOW_CATEGORY = 'slow';
/** 普攻類（普攻與走普攻公式的技能）無視目標防禦 %：buff 的 stat（星盤破甲射擊） */
export const BASIC_IGNORE_DEFENSE_STAT = 'basic_ignore_defense';
/** 走近戰的星盤分支（三連斬）射程（格） */
const MELEE_SKILL_RANGE = 1.5;
/** 星盤反擊之壁：buff 期間被命中時反彈實際受到傷害的 X%（與荊棘反彈相加） */
export const STAR_THORNS_STAT = 'star_thorns';
/** 星盤反擊誓言：buff 期間被近戰命中時反彈實際受到傷害的 X%（與荊棘反彈相加） */
export const STAR_MELEE_THORNS_STAT = 'star_melee_thorns';
/** 魔法攻擊 % 的 buff stat（星盤戰士智力分支），與星盤魔法攻擊% 同格相加 */
export const MAGIC_ATTACK_PCT_STAT = 'magic_attack_pct';
/** 近戰攻擊力（固定值，非遠程武器時生效；星盤獵手直覺） */
export const MELEE_ATTACK_STAT = 'melee_attack';
/** 近戰普攻附加光屬性傷害（固定值；星盤神聖武裝） */
export const HOLY_ARMS_STAT = 'holy_arms_damage';

const scale = (value: number, percent: number) => value * (100 + percent) / 100;
/** 說明文字的數字：整數照印，其餘取一位小數 */
const num = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
const modValue = (s: Skill, stat: string) => s.buffModifiers?.find(m => m.stat === stat)?.value ?? 0;

function scaleDebuff(def: SkillDebuffDef | undefined, patch: (d: SkillDebuffDef) => SkillDebuffDef): SkillDebuffDef | undefined {
  return def ? patch(def) : def;
}

function setModifier(mods: StatModifier[] | undefined, stat: string, value: (prev: number) => number): StatModifier[] {
  const list = [...(mods ?? [])];
  const idx = list.findIndex(m => m.stat === stat);
  if (idx >= 0) list[idx] = { ...list[idx], value: value(list[idx].value) };
  return list;
}

const lessCooldown = (skill: Skill, ms: number) => Math.max(0, skill.cooldown - ms);
const lessMp = (skill: Skill, mp: number) => Math.max(0, skill.mpCost - mp);

type Transform = (skill: Skill, p: Record<string, number>) => Skill;

/** 沿用原職業池的改寫（§ 56.5「技能延伸」未標「新」者） */
const TRANSFORMS: Record<string, Transform> = {
  shield_bash_boost: (s, p) => ({
    ...s,
    applyDebuff: scaleDebuff(s.applyDebuff, d => ({
      ...d,
      ...(d.duration !== undefined ? { duration: Math.floor(scale(d.duration, p.percent)) } : {}),
      ...(d.shieldDuration !== undefined ? { shieldDuration: Math.floor(scale(d.shieldDuration, p.percent)) } : {}),
    })),
  }),
  rend_boost: (s, p) => ({
    ...s,
    applyDebuff: scaleDebuff(s.applyDebuff, d => {
      const one = scale(d.dotDamagePercent ?? 0, p.percent);
      const two = scale(d.twoHandedDotDamagePercent ?? 0, p.percent);
      return {
        ...d,
        dotDamagePercent: one,
        twoHandedDotDamagePercent: two,
        description: `每秒 ${num(one * 100)}% 物理傷害（雙手武器 ${num(two * 100)}%）`,
      };
    }),
  }),
  iron_shield_boost: (s, p) => ({
    ...s,
    buffModifiers: setModifier(s.buffModifiers, 'damageReduction', () => p.reduction),
    buffEffect: `減傷${p.reduction}%`,
  }),
  taunt_spread: s => ({
    ...s,
    debuffSpreadRadius: ABILITY_SPLASH_RADIUS,
    applyDebuff: scaleDebuff(s.applyDebuff, d => ({ ...d, description: `${d.description}，主目標 ${ABILITY_SPLASH_RADIUS} 格內同時套用` })),
  }),
  blood_curse_boost: (s, p) => {
    const hits = (s.randomHits ?? 0) + p.hits;
    return {
      ...s,
      randomHits: hits,
      description: `扣自身最大 HP ${s.selfHpCostPercent}%，對 ${s.aoeRadius} 格內隨機打 ${hits} 下（可重複命中）`,
    };
  },
  /** 走普攻公式：每下一發，獨立判定命中與爆擊，屬性取武器元素（`arpgEventHandler` 的多段物理分支） */
  blood_slash: s => ({
    ...s, hits: 1, power: 0, element: 'none',
    description: `扣自身最大 HP ${s.selfHpCostPercent}%，對 ${s.aoeRadius} 格內隨機打 ${s.randomHits} 下（可重複命中），走普攻公式`,
  }),
  vengeance_boost: (s, p) => (s.selfBuff ? {
    ...s,
    selfBuff: {
      category: s.selfBuff.category, name: s.selfBuff.name, duration: s.selfBuff.duration,
      description: `攻擊力 +${p.percent}%`,
      modifiers: [{ stat: 'attack_power', value: p.percent, isPercent: true }],
    },
  } : s),

  fire_arrow_boost: s => ({
    ...s,
    buffEffect: `攻擊附加火屬性，額外 +${FIRE_ARROW_ANY_WEAPON_BONUS} 火傷害`,
    buffModifiers: [...(s.buffModifiers ?? []), { stat: FIRE_ENCHANT_ANY_WEAPON_STAT, value: FIRE_ARROW_ANY_WEAPON_BONUS, isPercent: false }],
  }),
  triple_shot_boost: (s, p) => ({ ...s, hits: (s.hits ?? 0) + p.arrows }),
  hawk_eye_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'ranged_attack', v => v + p.ranged);
    const shown = { ...s, buffModifiers };
    return { ...shown, buffEffect: `命中+${modValue(shown, 'hit')},遠攻+${modValue(shown, 'ranged_attack')}` };
  },
  binding_arrow_boost: (s, p) => ({
    ...s,
    cooldown: lessCooldown(s, p.cooldown),
    applyDebuff: scaleDebuff(s.applyDebuff, d => ({ ...d, ...(d.duration !== undefined ? { duration: d.duration + p.root } : {}) })),
  }),
  leap_shot_boost: (s, p) => ({ ...s, cooldown: lessCooldown(s, p.cooldown) }),
  /** 走普攻公式：每個目標一發，獨立判定命中與爆擊，吃火矢附魔（`arpgEventHandler` 的多段物理分支） */
  arrow_rain_boost: s => ({
    ...s, hits: 1, power: 0,
    description: `走普攻公式、受火矢附魔影響，無視目標 ${s.ignoreDefensePercent ?? 0}% 防禦`,
  }),

  mana_drain_boost: (s, p) => ({ ...s, abilityDamagePercent: p.percent }),
  element_boost_boost: (s, p) => ({ ...s, cooldown: lessCooldown(s, p.cooldown) }),
  greater_cd_reduce_boost: s => ({ ...s, buffDuration: GREATER_CDR_DURATION_MS }),
  mana_shield_boost: (s, p) => ({
    ...s,
    buffEffect: `${s.buffEffect ?? ''}，減傷 ${p.reduction}%`,
    buffModifiers: [...(s.buffModifiers ?? []), { stat: 'damageReduction', value: p.reduction, isPercent: true }],
  }),
  mana_spring_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'mp_regen_max_percent', v => scale(v, p.regen));
    const hpCost = (s.selfHpCostPercent ?? 0) * (100 - p.hpCost) / 100;
    const regen = modValue({ ...s, buffModifiers }, 'mp_regen_max_percent');
    return {
      ...s,
      buffModifiers,
      selfHpCostPercent: hpCost,
      buffEffect: `每次回魔另加最大 MP ${num(regen)}%，施放扣最大 HP ${num(hpCost)}%`,
    };
  },
  element_storm_boost: (s, p) => ({ ...s, mpCost: lessMp(s, p.mp), abilityDamagePercent: p.damage }),

  holy_shield_boost: (s, p) => ({
    ...s,
    buffModifiers: setModifier(s.buffModifiers, 'shield_absorb', v => v + p.absorb),
    buffEffect: `吸收 ${modValue(s, 'shield_absorb') + p.absorb}＋技能攻擊力 ${s.shieldPower ?? 0} 的傷害`,
    ...(s.buffDuration !== undefined ? { buffDuration: s.buffDuration + p.duration } : {}),
  }),
  spirit_gathering_boost: (s, p) => ({
    ...s,
    nextAttackBonusPercent: p.percent,
    buffEffect: `${s.buffEffect ?? ''}；下一次攻擊技能傷害 +${p.percent}%`,
  }),
  group_heal_boost: (s, p) => ({ ...s, mpCost: lessMp(s, p.mp), power: Math.floor(scale(s.power, p.power)) }),
  holy_judgment_boost: (s, p) => ({
    ...s,
    power: Math.floor(scale(s.power, p.power)),
    ...(s.maxTargets !== undefined ? { maxTargets: s.maxTargets + p.targets } : {}),
  }),
  blood_mana_boost: (s, p) => ({
    ...s,
    selfHpCostPercent: p.hpCost,
    description: `扣最大 HP ${p.hpCost}%，回復最大 MP ${s.mpRestorePercent ?? 0}%`,
  }),
  holy_smite_boost: (s, p) => ({
    ...s,
    dash: true,
    dashOptional: true,
    description: `突進至目標相鄰格，${s.description ?? ''}`,
    applyDebuff: { category: 'stun', name: '暈眩', description: '無法行動', duration: p.stun, stun: true, tags: ['stunned'] },
  }),
  holy_domain_boost: (s, p) => ({ ...s, mpCost: lessMp(s, p.mp), cooldown: lessCooldown(s, p.cooldown) }),

  envenom_boost: (s, p) => ({
    ...s,
    buffEffect: `普攻附毒，物理傷害${num(scale((s.onHitDebuff?.dotDamagePercent ?? 0) * 100, p.percent))}%每秒持續${(s.onHitDebuff?.dotDuration ?? 0) / 1000}s`,
    buffModifiers: [...(s.buffModifiers ?? []), { stat: ENVENOM_DOT_BONUS_STAT, value: p.percent, isPercent: true }],
  }),
  deadly_strike_boost: (s, p) => ({
    ...s,
    selfBuff: {
      category: 'crit-buff', name: '致命一擊', description: `爆傷 +${DEADLY_STRIKE_CRIT_DAMAGE}%`, duration: p.duration,
      modifiers: [{ stat: 'crit_damage', value: DEADLY_STRIKE_CRIT_DAMAGE, isPercent: true }],
    },
  }),
  smoke_bomb_boost: s => {
    const evadeCharges = (s.evadeCharges ?? 0) + 1;
    return { ...s, evadeCharges, buffEffect: `絕對迴避怪物攻擊 ${evadeCharges} 次` };
  },
  precision_strike_boost: (s, p) => ({
    ...s,
    buffModifiers: [
      ...setModifier(s.buffModifiers, 'crit_rate', v => v + p.crit),
      { stat: 'defense', value: p.defense, isPercent: false },
    ],
    buffEffect: `命中+${modValue(s, 'hit')},爆擊+${modValue(s, 'crit_rate') + p.crit}%,防禦+${p.defense}`,
  }),
  backstab_boost: (s, p) => (s.selfBuff ? { ...s, selfBuff: { ...s.selfBuff, duration: s.selfBuff.duration + p.duration } } : s),
  poison_mist_boost: s => ({
    ...s,
    dotOnly: false,
    instantDotTicks: POISON_MIST_INSTANT_TICKS,
    description: `對自身 ${s.aoeRadius} 格內的怪物立即造成 ${POISON_MIST_INSTANT_TICKS} 秒份凍傷傷害（每秒 ${num((s.applyDebuff?.dotDamagePercent ?? 0) * 100)}% 物理傷害）`,
  }),
  dodge_counter_boost: (s, p) => ({ ...s, description: `${s.description ?? ''}，${p.chance}% 機率再追加 1 次` }),
};

/**
 * 星盤技能延伸的新設計效果（`56-star-chart.md` § 56.5「技能延伸」）：數值由 `starExtension.ts` 的參數帶入
 */
const STAR_TRANSFORMS: Record<string, Transform> = {
  /** 震盪盾擊、撕裂、束縛網：技能 debuff 改套主目標 N 格內所有怪（直接傷害仍只打主目標）；`durationScale` 為 debuff 時間倍率 */
  debuff_spread: (s, p) => ({
    ...s,
    debuffSpreadRadius: p.radius,
    applyDebuff: scaleDebuff(s.applyDebuff, d => ({
      ...d,
      ...(p.durationScale && d.duration !== undefined ? { duration: Math.floor(d.duration * p.durationScale) } : {}),
      ...(p.durationScale && d.shieldDuration !== undefined ? { shieldDuration: Math.floor(d.shieldDuration * p.durationScale) } : {}),
      description: `${d.description}，主目標 ${p.radius} 格內同時${d.name}`,
    })),
  }),
  /** 反擊之壁：減傷 ×X；生效期間被命中時反彈實際受到傷害的 Y% */
  counter_wall: (s, p) => {
    const buffModifiers = [
      ...setModifier(s.buffModifiers, 'damageReduction', v => Math.floor(v * p.reductionScale)),
      { stat: STAR_THORNS_STAT, value: p.thorns, isPercent: false },
    ];
    return { ...s, buffModifiers, buffEffect: `減傷${modValue({ ...s, buffModifiers }, 'damageReduction')}%，被命中反彈受到傷害 ${p.thorns}%` };
  },
  /** 挑釁怒吼原支：降攻再 X%、持續 +Y */
  taunt_boost: (s, p) => ({
    ...s,
    applyDebuff: scaleDebuff(s.applyDebuff, d => {
      const modifiers = (d.modifiers ?? []).map(m => (m.stat === 'attack' ? { ...m, value: m.value - p.attackDown } : m));
      const down = -(modifiers.find(m => m.stat === 'attack')?.value ?? 0);
      return { ...d, modifiers, ...(d.duration !== undefined ? { duration: d.duration + p.duration } : {}), description: `攻擊力降低${down}%` };
    }),
  }),
  /** 衝鋒突進原支：射程 +X 格、技能攻擊力 ×(1 + Y%) */
  charge_boost: (s, p) => ({ ...s, range: (s.range ?? 0) + p.range, power: Math.floor(scale(s.power, p.power)) }),
  /** 衝鋒震地：改走魔法公式（基礎魔攻，不加物理段）；落點 N 格內其他怪受本次傷害 X% 並減速 */
  charge_quake: (s, p) => ({
    ...s,
    physicalSnapshot: false,
    landingSplash: { radius: p.radius, percent: p.percent, slowPercent: p.slowPercent, slowMs: p.slowMs },
    description: `突進至目標相鄰格後造成魔法傷害；落點 ${p.radius} 格內其他怪受本次傷害 ${p.percent}% 並減速 ${p.slowMs / 1000} 秒`,
  }),
  /** 精準射擊原支：命中 +X */
  precise_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'hit', v => v + p.hit);
    return { ...s, buffModifiers, buffEffect: `命中+${modValue({ ...s, buffModifiers }, 'hit')}` };
  },
  /** 破甲射擊：不加命中，改為持續期間普攻類無視目標 X% 防禦 */
  armor_piercing_shot: (s, p) => ({
    ...s,
    buffModifiers: [{ stat: BASIC_IGNORE_DEFENSE_STAT, value: p.ignoreDefense, isPercent: false }],
    buffEffect: `普攻無視目標 ${p.ignoreDefense}% 防禦`,
  }),
  /** 火矢附魔原支：弓額外火傷 +X */
  fire_arrow_power: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'fire_damage', v => v + p.fire);
    return { ...s, buffModifiers, buffEffect: `攻擊附加火屬性，弓額外 +${modValue({ ...s, buffModifiers }, 'fire_damage')} 火傷害` };
  },
  /** 三連斬：需近戰武器；近戰連擊 N 下，每下照普攻公式 */
  triple_slash: s => ({ ...s, requiredWeaponType: MELEE_WEAPON_REQUIREMENT, range: MELEE_SKILL_RANGE, description: `近戰連擊 ${s.hits} 下，每下各自判定命中，傷害同普攻` }),
  /** 突進斬：需近戰武器；不後退，改為突進至目標相鄰格後攻擊（同背刺突進） */
  dash_slash: s => ({ ...s, requiredWeaponType: MELEE_WEAPON_REQUIREMENT, retreat: undefined, dash: true, description: '突進至目標相鄰格後造成物理傷害' }),
  /** 穿透箭雨原支：最多目標 +X、無視防禦 +Y% */
  arrow_rain_more: (s, p) => {
    const maxTargets = (s.maxTargets ?? 0) + p.targets;
    const ignore = (s.ignoreDefensePercent ?? 0) + p.ignoreDefense;
    return { ...s, maxTargets, ignoreDefensePercent: ignore, description: `無視目標 ${ignore}% 防禦，最多 ${maxTargets} 隻` };
  },
  /** 冷卻縮減原支：冷卻縮減 +X% */
  cd_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'cooldown_reduction', v => v + p.cdr);
    return { ...s, buffModifiers, buffEffect: `冷卻-${modValue({ ...s, buffModifiers }, 'cooldown_reduction')}%` };
  },
  /** 時間扭曲：不再有持續效果，施放瞬間冷卻中的其他技能剩餘冷卻 −X% */
  time_warp: (s, p) => ({ ...s, buffDuration: 0, buffModifiers: [], cooldownCutPercent: p.percent, buffEffect: `冷卻中的技能剩餘冷卻 −${p.percent}%` }),
  /** 魔力斬：改走物理普攻公式（近戰），回魔照舊 */
  mana_slash: s => ({
    ...s, hits: 1, power: 0, element: 'none', requiredWeaponType: MELEE_WEAPON_REQUIREMENT, range: MELEE_SKILL_RANGE,
    description: '近戰攻擊，走普攻公式，回復等同傷害的 MP',
  }),
  /** 元素精通：改為被動（不可施放），元素技能傷害常駐 +X% */
  element_mastery: (s, p) => ({
    ...s, type: 'passive', mpCost: 0, cooldown: 0, buffDuration: 0,
    buffModifiers: [{ stat: 'skill_elemental', value: p.percent, isPercent: true }],
    buffEffect: `被動：元素技能傷害 +${p.percent}%`,
  }),
  /** 法力循環：不減 MP 消耗，改為持續期間施放技能回復該次 MP 消耗的 X% */
  mana_cycle: (s, p) => ({
    ...s,
    buffModifiers: [{ stat: MP_REFUND_STAT, value: p.percent, isPercent: true }],
    buffEffect: `施放技能回復該次 MP 消耗的 ${p.percent}%`,
  }),
  /** 魔力屏障：不依 MP 比例減傷，改為受到傷害的 X% 由 MP 扣抵 */
  mana_barrier: (s, p) => ({
    ...s,
    buffModifiers: [{ stat: MANA_BARRIER_STAT, value: p.percent, isPercent: true }],
    buffEffect: `受到傷害的 ${p.percent}% 由 MP 扣抵`,
  }),
  /** 生命湧泉：不扣 HP，改為持續期間每次回血另加有效最大 HP X%（不加回魔） */
  life_spring: (s, p) => ({
    ...s,
    selfHpCostPercent: undefined,
    buffModifiers: [{ stat: HP_REGEN_MAX_PERCENT_STAT, value: p.percent, isPercent: true }],
    buffEffect: `每次回血另加最大 HP ${p.percent}%`,
  }),
  /** 冰之風暴：改冰屬性，命中的怪減速，技能攻擊力 ×X */
  ice_storm: (s, p) => ({
    ...s,
    element: 'ice',
    power: Math.floor(s.power * p.powerScale),
    applyDebuff: {
      category: ICE_STORM_SLOW_CATEGORY, name: '減速', description: `攻擊速度降低${p.slowPercent}%`, duration: p.slowMs,
      modifiers: [{ stat: 'attack_speed', value: -p.slowPercent, isPercent: true }], tags: ['slowed'],
    },
  }),
  /** 聖光反擊：護盾被打破時，對自身 N 格內所有怪造成光屬性傷害（技能攻擊力 X） */
  holy_retaliation: (s, p) => ({
    ...s,
    shieldBreakBurst: { power: p.power, radius: p.radius, element: 'light' },
    buffEffect: `${s.buffEffect ?? ''}；護盾破裂時對自身 ${p.radius} 格內造成光屬性傷害`,
  }),
  /** 精神匯聚原支：回魔加成 +X%、冷卻減免 +Y% */
  spirit_boost: (s, p) => {
    const buffModifiers = setModifier(setModifier(s.buffModifiers, 'mp_regen_max_percent', v => v + p.regen), 'cooldown_reduction', v => v + p.cdr);
    const shown = { ...s, buffModifiers };
    return { ...shown, buffEffect: `每次回魔另加最大 MP ${modValue(shown, 'mp_regen_max_percent')}%，冷卻 -${modValue(shown, 'cooldown_reduction')}%` };
  },
  /** 持續治癒：改為 N 秒內每秒回復，總量 ×X */
  heal_over_time: (s, p) => ({ ...s, healOverTime: { ticks: p.ticks, scale: p.scale }, description: `${p.ticks} 秒內每秒回復，總量 ×${p.scale}` }),
  /** 審判之錘：需近戰武器；改走物理普攻公式，維持光屬性 */
  judgment_hammer: s => ({
    ...s, hits: 1, power: 0, requiredWeaponType: MELEE_WEAPON_REQUIREMENT, range: MELEE_SKILL_RANGE, physicalElement: 'light',
    description: '近戰攻擊範圍內目標，走普攻公式，光屬性',
  }),
  /** 魔血轉換：反向，扣有效最大 MP X%，回復有效最大 HP Y% */
  blood_reverse: (s, p) => ({
    ...s, selfHpCostPercent: undefined, mpRestorePercent: undefined, selfMpCostPercent: p.mpCost, hpRestorePercent: p.hpRestore,
    description: `扣最大 MP ${p.mpCost}%，回復最大 HP ${p.hpRestore}%`,
  }),
  /** 神聖懲擊原支：回血比例 +X% */
  smite_boost: (s, p) => {
    const lifestealPercent = (s.lifestealPercent ?? 0) + p.lifesteal;
    return { ...s, lifestealPercent, description: `光屬性傷害，回復傷害 ${lifestealPercent}% 的 HP` };
  },
  /** 劇毒技藝：毒改由技能命中施加（普攻不再附毒），毒傷害 ×(1 + X%) */
  toxic_art: (s, p) => ({
    ...s,
    buffEffect: `技能命中附毒（普攻不附毒），物理傷害${num(scale((s.onHitDebuff?.dotDamagePercent ?? 0) * 100, p.percent))}%每秒持續${(s.onHitDebuff?.dotDuration ?? 0) / 1000}s`,
    buffModifiers: [...(s.buffModifiers ?? []), { stat: ENVENOM_DOT_BONUS_STAT, value: p.percent, isPercent: true }, { stat: ENVENOM_ON_SKILL_STAT, value: 1, isPercent: false }],
  }),
  /** 致命一擊原支：技能攻擊力 ×(1 + X%)、冷卻 −Y */
  deadly_boost: (s, p) => ({ ...s, power: Math.floor(scale(s.power, p.power)), cooldown: lessCooldown(s, p.cooldown) }),
  /** 致命節奏：不加命中，改為爆擊傷害 +X% */
  deadly_rhythm: (s, p) => {
    const buffModifiers = [...(s.buffModifiers ?? []).filter(m => m.stat !== 'hit'), { stat: 'crit_damage', value: p.critDamage, isPercent: true }];
    return { ...s, buffModifiers, buffEffect: `爆擊+${modValue({ ...s, buffModifiers }, 'crit_rate')}%,爆擊傷害+${p.critDamage}%` };
  },
  /** 影射：需弓；不突進，改為遠程射擊，增益照舊 */
  shadow_shot: s => ({ ...s, requiredWeaponType: 'bow', dash: undefined, description: '遠程射擊，造成物理傷害' }),
  /** 冰霧原支：減速再 X%、範圍 +Y 格 */
  mist_boost: (s, p) => ({
    ...s,
    aoeRadius: (s.aoeRadius ?? 0) + p.radius,
    range: (s.range ?? 0) + p.radius,
    description: `自身 ${(s.aoeRadius ?? 0) + p.radius} 格內的怪物凍傷`,
    applyDebuff: scaleDebuff(s.applyDebuff, d => {
      const modifiers = (d.modifiers ?? []).map(m => (m.stat === 'attack_speed' ? { ...m, value: m.value - p.slow } : m));
      const slow = -(modifiers.find(m => m.stat === 'attack_speed')?.value ?? 0);
      return { ...d, modifiers, description: d.description.replace(/攻速 -\d+%/, `攻速 -${slow}%`) };
    }),
  }),
  /** 影返：不限武器；迴避成功時不反擊，改為下一次攻擊必定爆擊 */
  shadow_return: s => ({ ...s, counterOnDodge: false, dodgeGrantsCrit: true, description: '迴避成功時，下一次攻擊必定爆擊' }),
  /** 獵手直覺：需近戰武器；不加遠程攻擊力，改為近戰攻擊力 +X */
  hunter_instinct: (s, p) => {
    const buffModifiers = [...(s.buffModifiers ?? []).filter(m => m.stat !== 'ranged_attack'), { stat: MELEE_ATTACK_STAT, value: p.melee, isPercent: false }];
    return { ...s, requiredWeaponType: MELEE_WEAPON_REQUIREMENT, buffModifiers, buffEffect: `命中+${modValue({ ...s, buffModifiers }, 'hit')},近攻+${p.melee}` };
  },
  /** 神聖武裝：不免疫負面狀態，改為近戰普攻附加光屬性傷害 X */
  holy_arms: (s, p) => ({
    ...s,
    immuneDebuff: undefined,
    buffModifiers: [...(s.buffModifiers ?? []), { stat: HOLY_ARMS_STAT, value: p.damage, isPercent: false }],
    buffEffect: `減傷${modValue(s, 'damageReduction')}%，近戰普攻附加光屬性 +${p.damage} 傷害`,
  }),
  /** 煙幕後撤：不再絕對迴避，改為後退 N 格（同後躍射擊） */
  smoke_retreat: (s, p) => ({ ...s, evadeCharges: undefined, buffDuration: 0, retreat: p.distance, buffEffect: `遠離最近的怪物後退 ${p.distance} 格` }),
  /** 戰吼原支：攻擊力 +X%、施放怒氣 +Y（回血不變） */
  shout_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'attack_power', v => v + p.atk);
    const rageGain = (s.rageGain ?? 0) + p.rage;
    return { ...s, buffModifiers, rageGain, buffEffect: `施放時怒氣 +${rageGain}，攻擊力 +${modValue({ ...s, buffModifiers }, 'attack_power')}%，回血 +${modValue(s, 'hp_regen')}` };
  },
  /** 戰吼智力分支：攻擊力 % 改為魔法攻擊 X%，不回血 */
  shout_magic: (s, p) => ({
    ...s,
    buffModifiers: [...(s.buffModifiers ?? []).filter(m => m.stat !== 'attack_power' && m.stat !== 'hp_regen'), { stat: MAGIC_ATTACK_PCT_STAT, value: p.matk, isPercent: true }],
    buffEffect: `施放時怒氣 +${s.rageGain ?? 0}，魔法攻擊 +${p.matk}%`,
  }),
  /** 戰吼怒氣分支：不加攻擊力、不回血，改為持續期間每秒怒氣 +X、防禦 +Y（固定值） */
  shout_rage: (s, p) => ({
    ...s,
    buffModifiers: [...(s.buffModifiers ?? []).filter(m => m.stat !== 'attack_power' && m.stat !== 'hp_regen'), { stat: 'defense', value: p.defense, isPercent: false }],
    ragePerSecond: p.perSecond,
    buffEffect: `施放時怒氣 +${s.rageGain ?? 0}，持續期間每秒怒氣 +${p.perSecond}，防禦 +${p.defense}`,
  }),
  /** 戰士智力分支（怒擊、旋風斬、破甲、斬殺）：改走魔法公式（技能攻擊力＋智力＋魔攻，不加物理段） */
  warrior_magic: s => ({ ...s, physicalSnapshot: false, description: `魔法傷害${s.description ? `；${s.description}` : ''}` }),
  /** 怒擊原支：技能攻擊力 ×(1 + X%) */
  rage_strike_boost: (s, p) => ({ ...s, power: Math.floor(scale(s.power, p.power)) }),
  /** 怒擊怒氣分支：改走普攻公式（1 次普攻）；命中怒氣改為 X、冷卻 −Y */
  rage_strike_rage: (s, p) => ({
    ...s, hits: 1, power: 0, physicalSnapshot: false, rageGain: p.rage, cooldown: lessCooldown(s, p.cooldown),
    description: `走普攻公式（1 次普攻）；命中時怒氣 +${p.rage}`,
  }),
  /** 旋風斬原支：範圍 +X 格 */
  whirlwind_boost: (s, p) => {
    const radius = (s.aoeRadius ?? 0) + p.radius;
    return { ...s, aoeRadius: radius, range: (s.range ?? 0) + p.radius, description: s.description?.replace(/\d+ 格/, `${radius} 格`) };
  },
  /** 旋風斬怒氣分支：怒氣消耗改為 X；改走普攻公式，每下從範圍內隨機打 1 隻（可重複，同血濺斬擊）；段數不變、總時長改為 Y */
  whirlwind_rage: (s, p) => {
    const ticks = s.channelTicks ?? 1;
    const interval = p.duration / ticks;
    return {
      ...s, hits: 1, randomHits: 1, power: 0, physicalSnapshot: false, rageCost: p.rageCost, channelIntervalMs: interval,
      description: `持續 ${num(p.duration / 1000)} 秒，每 ${num(interval / 1000)} 秒從 ${s.aoeRadius} 格內隨機打 1 隻（可重複），共 ${ticks} 下，走普攻公式；怒氣消耗 ${p.rageCost}`,
    };
  },
  /** 嗜血原支：普攻回血 +X%、持續 +Y */
  bloodthirst_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'attack_lifesteal', v => v + p.lifesteal);
    return { ...s, buffModifiers, buffDuration: (s.buffDuration ?? 0) + p.duration, buffEffect: `普攻回血 +${modValue({ ...s, buffModifiers }, 'attack_lifesteal')}%` };
  },
  /** 嗜血智力分支：普攻回血改為技能傷害回血 X% */
  bloodthirst_magic: (s, p) => ({
    ...s,
    buffModifiers: [...(s.buffModifiers ?? []).filter(m => m.stat !== 'attack_lifesteal'), { stat: 'skill_lifesteal', value: p.lifesteal, isPercent: true }],
    buffEffect: `技能回血 +${p.lifesteal}%`,
  }),
  /** 嗜血怒氣分支：消耗全部怒氣（至少原消耗），普攻回血依消耗量每點 +X% */
  bloodthirst_rage: (s, p) => ({
    ...s,
    rageCost: undefined, rageCostAll: true, rageMin: s.rageCost,
    buffModifiers: (s.buffModifiers ?? []).filter(m => m.stat !== 'attack_lifesteal'),
    rageBonusPerPoint: p.perPoint, rageBonusStat: 'attack_lifesteal',
    buffEffect: `消耗全部怒氣，每消耗 1 點普攻回血 +${p.perPoint}%`,
  }),
  /** 破甲原支：防禦下降再 X%、持續 +Y */
  sunder_boost: (s, p) => ({
    ...s,
    applyDebuff: scaleDebuff(s.applyDebuff, d => {
      const modifiers = (d.modifiers ?? []).map(m => (m.stat === 'defense' ? { ...m, value: m.value - p.defense } : m));
      const down = -(modifiers.find(m => m.stat === 'defense')?.value ?? 0);
      return { ...d, modifiers, ...(d.duration !== undefined ? { duration: d.duration + p.duration } : {}), description: `防禦 -${down}%` };
    }),
  }),
  /** 破甲怒氣分支：不消耗怒氣，改為命中怒氣 +X */
  sunder_rage: (s, p) => ({
    ...s, hits: 1, power: 0, physicalSnapshot: false, rageCost: undefined, rageGain: p.rage,
    description: `走普攻公式（1 次普攻）；目標防禦下降照舊；命中時怒氣 +${p.rage}`,
  }),
  /** 斬殺原支：HP 門檻改為 X% */
  execute_boost: (s, p) => ({ ...s, executeBelowHpPercent: p.threshold, description: `躍至目標相鄰格後斬擊；目標 HP 低於 ${p.threshold}% 時傷害 ×${s.executeMultiplier ?? 1}` }),
  /** 斬殺怒氣分支：改為消耗全部怒氣（至少原消耗），每點傷害 +X%；不再依目標 HP */
  execute_rage: (s, p) => ({
    ...s,
    executeBelowHpPercent: undefined, executeMultiplier: undefined,
    rageCost: undefined, rageCostAll: true, rageMin: s.rageCost, rageDamagePerPoint: p.perPoint,
    description: `躍至目標相鄰格後斬擊；消耗全部怒氣，每消耗 1 點傷害 +${p.perPoint}%`,
  }),
  /** 狂暴原支：每點怒氣攻擊力 +X%、持續 +Y */
  berserk_boost: (s, p) => {
    const perPoint = (s.rageBonusPerPoint ?? 0) + p.perPoint;
    return { ...s, rageBonusPerPoint: perPoint, buffDuration: (s.buffDuration ?? 0) + p.duration, buffEffect: `每消耗 1 點怒氣攻擊力 +${num(perPoint)}%；職業魔法怒氣消耗減半` };
  },
  /** 狂暴智力分支：每點怒氣改為魔法攻擊 +X% */
  berserk_magic: (s, p) => ({
    ...s, rageBonusPerPoint: p.perPoint, rageBonusStat: MAGIC_ATTACK_PCT_STAT,
    buffEffect: `每消耗 1 點怒氣魔法攻擊 +${num(p.perPoint)}%；職業魔法怒氣消耗減半`,
  }),
  /** 狂暴怒氣分支：期間怒氣消耗減半改為期間獲得的怒氣 +X% */
  /** 橫掃原支：張角 +X°、目標 +Y */
  sweep_boost: (s, p) => {
    const angle = (s.aoeAngle ?? 0) + p.angle;
    const targets = (s.maxTargets ?? 0) + p.targets;
    return { ...s, aoeAngle: angle, maxTargets: targets, description: `朝前方扇形（${angle}°、長 ${s.aoeRadius} 格）最多 ${targets} 隻造成物理傷害` };
  },
  /** 橫掃分支：改走普攻公式，扇形內每隻 1 次普攻；冷卻改為 X */
  sweep_basic: (s, p) => ({
    ...s, hits: 1, power: 0, physicalSnapshot: false, cooldown: p.cooldown,
    description: `朝前方扇形（${s.aoeAngle}°、長 ${s.aoeRadius} 格）最多 ${s.maxTargets} 隻各 1 次普攻（走普攻公式）`,
  }),
  /** 守護誓言原支：減傷 +X%、持續 +Y */
  oath_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'damageReduction', v => v + p.reduction);
    return { ...s, buffModifiers, buffDuration: (s.buffDuration ?? 0) + p.duration, buffEffect: `全隊減傷${modValue({ ...s, buffModifiers }, 'damageReduction')}%` };
  },
  /** 反擊誓言：減傷照舊，另加被近戰命中時反彈 X% */
  oath_counter: (s, p) => ({
    ...s,
    buffModifiers: [...(s.buffModifiers ?? []), { stat: STAR_MELEE_THORNS_STAT, value: p.thorns, isPercent: false }],
    buffEffect: `全隊減傷${modValue(s, 'damageReduction')}%，被近戰命中反彈受到傷害 ${p.thorns}%`,
  }),
  /** 戰場復甦原支：回復改為 X%、冷卻 −Y */
  revival_boost: (s, p) => ({ ...s, hpRestorePercent: p.restore, cooldown: lessCooldown(s, p.cooldown), description: `回復最大 HP ${p.restore}%` }),
  /** 鮮血復甦：回復改為 X%、冷卻改為 Y；施放後 Z 秒內普攻回血 +W% */
  revival_blood: (s, p) => ({
    ...s, hpRestorePercent: p.restore, cooldown: p.cooldown,
    buffDuration: p.duration, buffModifiers: [{ stat: 'attack_lifesteal', value: p.lifesteal, isPercent: true }], buffCategory: 'blood-revival',
    buffEffect: `普攻回血 +${p.lifesteal}%`,
    description: `回復最大 HP ${p.restore}%；${p.duration / 1000} 秒內普攻回血 +${p.lifesteal}%`,
  }),
  /** 震地猛擊怒氣分支：每命中 1 隻怒氣 +X */
  ground_slam_rage: (s, p) => ({ ...s, rageGainPerTarget: p.perTarget, description: `${s.description ?? ''}；每命中 1 隻怒氣 +${p.perTarget}` }),
  /** 飛斧投擲怒氣分支：命中怒氣改為 X */
  axe_throw_rage: (s, p) => ({ ...s, rageGain: p.rage, description: `擲出斧頭造成物理傷害；命中時怒氣 +${p.rage}` }),
  /** 不屈原支：減傷 +X%、持續 +Y */
  unyielding_boost: (s, p) => {
    const buffModifiers = setModifier(s.buffModifiers, 'damageReduction', v => v + p.reduction);
    return { ...s, buffModifiers, buffDuration: (s.buffDuration ?? 0) + p.duration, buffEffect: `減傷${modValue({ ...s, buffModifiers }, 'damageReduction')}%` };
  },
  /** 不屈智力分支：受到傷害 −X% 改為受到魔法傷害 −Y% */
  unyielding_magic: (s, p) => ({
    ...s,
    buffModifiers: [...(s.buffModifiers ?? []).filter(m => m.stat !== 'damageReduction'), { stat: 'magicDamageReduction', value: p.reduction, isPercent: true }],
    buffEffect: `受到魔法傷害 −${p.reduction}%`,
  }),
  /** 不屈怒氣分支：不消耗怒氣；期間被命中獲得的怒氣 +X% */
  unyielding_rage: (s, p) => ({
    ...s,
    rageCost: undefined,
    rageHitGainBonusPercent: p.percent,
    buffEffect: `${s.buffEffect ?? ''}；期間被命中獲得的怒氣 ×${num(1 + p.percent / 100)}`,
  }),
  berserk_rage: (s, p) => ({
    ...s,
    buffModifiers: (s.buffModifiers ?? []).filter(m => m.stat !== RAGE_COST_REDUCTION_STAT),
    rageGainBonusPercent: p.percent,
    buffEffect: `每消耗 1 點怒氣攻擊力 +${num(s.rageBonusPerPoint ?? 0)}%；期間獲得的怒氣 ×${num(1 + p.percent / 100)}`,
  }),
  /** 復仇之刃原支：攻擊力加成上限 +X、持續 +Y */
  vengeance_cap: (s, p) => (s.selfBuff?.scaleByMissingHp ? {
    ...s,
    selfBuff: {
      ...s.selfBuff,
      duration: s.selfBuff.duration + p.duration,
      scaleByMissingHp: { ...s.selfBuff.scaleByMissingHp, maxPercent: s.selfBuff.scaleByMissingHp.maxPercent + p.cap },
      description: `依已損失血量提升攻擊力，最高 +${s.selfBuff.scaleByMissingHp.maxPercent + p.cap}%`,
    },
  } : s),
};

/** 單一技能套用星盤強化／分支（`starExtension.ts`）；沒有或無對應改寫時回傳原物件 */
export function applyStarExtension(skill: Skill, effect: StarExtensionEffect | undefined): Skill {
  const transform = effect ? TRANSFORMS[effect.type] ?? STAR_TRANSFORMS[effect.type] : undefined;
  return transform ? transform(skill, effect!.params) : skill;
}

/** 聚神一擊（§ 56.5「技能延伸」）：施放後掛「下一次攻擊技能 +X%」，持續同該技能 buff */
export function withNextAttackBonus(effects: ActiveEffect[], skill: Skill, now: number): ActiveEffect[] {
  if (!skill.nextAttackBonusPercent) return effects;
  const bonus: ActiveEffect = {
    id: `buff-${NEXT_ATTACK_BONUS_CATEGORY}-${now}`,
    sourceSkillId: skill.id,
    sourceSkillName: skill.name,
    category: NEXT_ATTACK_BONUS_CATEGORY,
    type: 'buff',
    target: 'player',
    modifiers: [{ stat: NEXT_ATTACK_BONUS_STAT, value: skill.nextAttackBonusPercent, isPercent: true }],
    startTime: now,
    duration: skill.buffDuration ?? 0,
    tags: [],
    name: '精神匯聚強化',
    description: `下一次攻擊技能傷害 +${skill.nextAttackBonusPercent}%`,
  };
  return [...effects.filter(e => e.category !== NEXT_ATTACK_BONUS_CATEGORY), bonus];
}

/** 隨機技能蓄勢：輔助類技能施放後掛「下一次攻擊類技能傷害 +X%」，不限時、不疊加（`07-affix-ability.md` § 7S.5） */
export const MOMENTUM_CATEGORY = 'ability-momentum';
export const MOMENTUM_STAT = 'momentum_damage';
/** 隨機技能爆擊亢奮的 buff（爆擊傷害 +X%，再次爆擊重新計時） */
export const CRIT_FRENZY_CATEGORY = 'ability-crit-frenzy';

export function withMomentum(effects: ActiveEffect[], gear: readonly GearLike[], skill: Pick<Skill, 'type'>, now: number): ActiveEffect[] {
  const ability = findAbility(gear, 'momentum');
  if (!ability || skill.type !== 'buff') return effects;
  const bonus: ActiveEffect = {
    id: `buff-${MOMENTUM_CATEGORY}-${now}`,
    sourceSkillId: 'momentum',
    sourceSkillName: '蓄勢',
    category: MOMENTUM_CATEGORY,
    type: 'buff',
    target: 'player',
    modifiers: [{ stat: MOMENTUM_STAT, value: ability.params.percent, isPercent: true }],
    startTime: now,
    duration: UNTIMED_EFFECT_MS,
    tags: [],
    name: '蓄勢',
    description: `下一次攻擊類技能傷害 +${ability.params.percent}%`,
  };
  return [...effects.filter(e => e.category !== MOMENTUM_CATEGORY), bonus];
}

/** 爆擊亢奮的 buff；沒有該技能時回 null */
export function critFrenzyEffect(gear: readonly GearLike[], now: number): ActiveEffect | null {
  const ability = findAbility(gear, 'crit_frenzy');
  if (!ability) return null;
  return {
    id: `buff-${CRIT_FRENZY_CATEGORY}-${now}`,
    sourceSkillId: 'crit_frenzy',
    sourceSkillName: '爆擊亢奮',
    category: CRIT_FRENZY_CATEGORY,
    type: 'buff',
    target: 'player',
    modifiers: [{ stat: 'crit_damage', value: ability.params.critDamage, isPercent: true }],
    startTime: now,
    duration: ability.params.duration,
    tags: [],
    name: '爆擊亢奮',
    description: `爆擊傷害 +${ability.params.critDamage}%`,
  };
}
