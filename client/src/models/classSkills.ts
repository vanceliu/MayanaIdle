import type { Skill } from './skill';
import type { ClassName } from './character';
import { ARMOR_BREAK_CATEGORY } from './affix';
import { RAGE_COST_REDUCTION_STAT } from './rage';

export interface ClassSkillDef {
  id: string;
  name: string;
  className: ClassName;
  classLevel: number;
  requiredLevel: number;
  skill: Omit<Skill, 'lastUsedAt'>;
}

export const CLASS_SKILLS: ClassSkillDef[] = [
  { id: 'shield-bash', name: '盾擊', className: 'knight', classLevel: 1, requiredLevel: 10,
    skill: { id: 'shield-bash', name: '盾擊', level: 1, element: 'none', type: 'attack', target: 'single', power: 32, physicalSnapshot: true, mpCost: 15, cooldown: 10000, range: 1.5, applyDebuff: { category: 'stun', name: '暈眩', description: '無法行動', duration: 1500, shieldDuration: 3000, stun: true, tags: ['stunned'] } } },
  { id: 'rend', name: '裂傷斬', className: 'knight', classLevel: 2, requiredLevel: 20,
    skill: { id: 'rend', name: '裂傷斬', level: 2, element: 'none', type: 'attack', target: 'single', power: 50, physicalSnapshot: true, mpCost: 20, cooldown: 8000, range: 1.5, applyDebuff: { category: 'bleeding', name: '流血', description: '每秒 70% 物理傷害（雙手武器 85%）', dotDamagePercent: 0.7, twoHandedDotDamagePercent: 0.85, dotInterval: 1000, dotDuration: 5000, dotElement: 'none', tags: ['bleeding'] } } },
  { id: 'iron-shield', name: '鋼鐵護盾', className: 'knight', classLevel: 3, requiredLevel: 30,
    skill: { id: 'iron-shield', name: '鋼鐵護盾', level: 3, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 30, cooldown: 30000, range: 0, buffEffect: '減傷40%', buffDuration: 15000, buffModifiers: [{ stat: 'damageReduction', value: 40, isPercent: true }], buffCategory: 'defense-buff' } },
  { id: 'taunt', name: '挑釁怒吼', className: 'knight', classLevel: 4, requiredLevel: 40,
    skill: { id: 'taunt', name: '挑釁怒吼', level: 4, element: 'none', type: 'attack', target: 'single', power: 65, physicalSnapshot: true, mpCost: 25, cooldown: 20000, range: 3, applyDebuff: { category: 'atk-down', name: '挑釁', description: '攻擊力降低20%', duration: 10000, modifiers: [{ stat: 'attack', value: -20, isPercent: true }], tags: ['taunt'] } } },
  { id: 'charge', name: '衝鋒突進', className: 'knight', classLevel: 5, requiredLevel: 50,
    skill: { id: 'charge', name: '衝鋒突進', level: 5, element: 'none', type: 'attack', target: 'single', power: 40, physicalSnapshot: true, mpCost: 15, cooldown: 10000, range: 8, dash: true,
      description: '突進至目標相鄰格後造成物理傷害' } },
  { id: 'blood-curse', name: '血濺咒殺', className: 'knight', classLevel: 6, requiredLevel: 60,
    skill: { id: 'blood-curse', name: '血濺咒殺', level: 6, element: 'dark', type: 'attack', target: 'aoe', power: 40, mpCost: 0, cooldown: 12000, range: 4,
      aoeCenter: 'self', aoeRadius: 4, randomHits: 4, selfHpCostPercent: 15,
      description: '扣自身最大 HP 15%，對 4 格內隨機打 4 下（可重複命中）',
      applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低10%', duration: 5000, modifiers: [{ stat: 'attack_speed', value: -10, isPercent: true }], tags: ['slowed'] } } },
  { id: 'vengeance', name: '復仇之刃', className: 'knight', classLevel: 7, requiredLevel: 70,
    skill: { id: 'vengeance', name: '復仇之刃', level: 7, element: 'none', type: 'attack', target: 'single', power: 36, physicalSnapshot: true, mpCost: 50, cooldown: 25000, range: 1.5,
      selfBuff: { category: 'vengeance', name: '復仇', description: '依已損失血量提升攻擊力，最高 +50%',
        duration: 10000, scaleByMissingHp: { stat: 'attack_power', maxPercent: 50 } } } },
  /* 騎士 8～10 級：與 5～7 級同學習等級、不同級數，可同時學（`23-class-magic.md` § 23.1） */
  { id: 'sweep', name: '橫掃', className: 'knight', classLevel: 8, requiredLevel: 50,
    skill: { id: 'sweep', name: '橫掃', level: 8, element: 'none', type: 'attack', target: 'aoe', power: 40, physicalSnapshot: true, mpCost: 20, cooldown: 8000, range: 2,
      aoeCenter: 'self', aoeRadius: 2, aoeAngle: 90, maxTargets: 5,
      description: '朝前方扇形（90°、長 2 格）最多 5 隻造成物理傷害' } },
  { id: 'guardian-oath', name: '守護誓言', className: 'knight', classLevel: 9, requiredLevel: 60,
    skill: { id: 'guardian-oath', name: '守護誓言', level: 9, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 40, cooldown: 60000, range: 0,
      buffEffect: '全隊減傷10%', buffDuration: 15000, buffModifiers: [{ stat: 'damageReduction', value: 10, isPercent: true }], buffCategory: 'guardian-oath', party: true, partyScale: 0.8 } },
  { id: 'battle-revival', name: '戰場復甦', className: 'knight', classLevel: 10, requiredLevel: 70,
    skill: { id: 'battle-revival', name: '戰場復甦', level: 10, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 30, cooldown: 120000, range: 0,
      hpRestorePercent: 15, description: '回復最大 HP 15%' } },

  { id: 'precise-shot', name: '精準射擊', className: 'elf', classLevel: 1, requiredLevel: 10,
    skill: { id: 'precise-shot', name: '精準射擊', level: 1, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 15, cooldown: 3000, range: 0, buffEffect: '命中+3', buffDuration: 300000, buffModifiers: [{ stat: 'hit', value: 3, isPercent: false }], buffCategory: 'accuracy' } },
  { id: 'fire-arrow', name: '火矢附魔', className: 'elf', classLevel: 2, requiredLevel: 20,
    skill: { id: 'fire-arrow', name: '火矢附魔', level: 2, element: 'fire', type: 'buff', target: 'single', power: 0, mpCost: 20, cooldown: 3000, range: 0, buffEffect: '攻擊附加火屬性，弓額外 +15 火傷害', buffDuration: 300000, buffModifiers: [{ stat: 'fire_damage', value: 15, isPercent: false }], buffCategory: 'fire-enchant' } },
  { id: 'triple-shot', name: '三連射', className: 'elf', classLevel: 3, requiredLevel: 30,
    skill: { id: 'triple-shot', name: '三連射', level: 3, element: 'none', type: 'attack', target: 'single', power: 0, mpCost: 25, cooldown: 10000, range: 10, hits: 3, requiredWeaponType: 'bow', description: '每箭各自判定命中，傷害同普攻' } },
  { id: 'hawk-eye', name: '鷹眼', className: 'elf', classLevel: 4, requiredLevel: 40,
    skill: { id: 'hawk-eye', name: '鷹眼', level: 4, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 30, cooldown: 3000, range: 0, buffEffect: '命中+5,遠攻+3', buffDuration: 300000, buffModifiers: [{ stat: 'hit', value: 5, isPercent: false }, { stat: 'ranged_attack', value: 3, isPercent: false }], buffCategory: 'accuracy' } },
  { id: 'binding-arrow', name: '束縛箭', className: 'elf', classLevel: 5, requiredLevel: 50,
    skill: { id: 'binding-arrow', name: '束縛箭', level: 5, element: 'none', type: 'attack', target: 'single', power: 20, physicalSnapshot: true, mpCost: 20, cooldown: 10000, range: 10, requiredWeaponType: 'bow',
      applyDebuff: { category: 'root', name: '定身', description: '無法移動', duration: 5000, root: true, tags: ['rooted'] } } },
  { id: 'leap-shot', name: '後躍射擊', className: 'elf', classLevel: 6, requiredLevel: 60,
    skill: { id: 'leap-shot', name: '後躍射擊', level: 6, element: 'none', type: 'attack', target: 'single', power: 40, physicalSnapshot: true, mpCost: 30, cooldown: 12000, range: 8, requiredWeaponType: 'bow', retreat: 2,
      description: '後退 2 格再射擊' } },
  { id: 'arrow-rain', name: '穿透箭雨', className: 'elf', classLevel: 7, requiredLevel: 70,
    skill: { id: 'arrow-rain', name: '穿透箭雨', level: 7, element: 'none', type: 'attack', target: 'aoe', power: 37, mpCost: 55, cooldown: 15000, range: 10, aoeCenter: 'target', aoeRadius: 6, maxTargets: 6, requiredWeaponType: 'bow', ignoreDefensePercent: 50, description: '無視目標 50% 防禦' } },

  { id: 'cd-reduce', name: '冷卻縮減', className: 'elementalist', classLevel: 1, requiredLevel: 10,
    skill: { id: 'cd-reduce', name: '冷卻縮減', level: 1, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 20, cooldown: 60000, range: 0, buffEffect: '冷卻-30%', buffDuration: 30000, buffModifiers: [{ stat: 'cooldown_reduction', value: 30, isPercent: true }], buffCategory: 'cd-reduction' } },
  { id: 'mana-drain', name: '魔力奪取', className: 'elementalist', classLevel: 2, requiredLevel: 20,
    skill: { id: 'mana-drain', name: '魔力奪取', level: 2, element: 'none', type: 'attack', target: 'single', power: 30, mpDrainRatio: 1, mpCost: 0, cooldown: 6000, range: 8, description: '造成傷害，回復等同傷害的 MP' } },
  { id: 'element-boost', name: '元素增幅', className: 'elementalist', classLevel: 3, requiredLevel: 30,
    skill: { id: 'element-boost', name: '元素增幅', level: 3, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 35, cooldown: 60000, range: 0, buffEffect: '元素傷害+25%', buffDuration: 30000, buffModifiers: [{ stat: 'skill_elemental', value: 25, isPercent: true }], buffCategory: 'element-boost' } },
  { id: 'greater-cd-reduce', name: '魔法節約', className: 'elementalist', classLevel: 4, requiredLevel: 40,
    skill: { id: 'greater-cd-reduce', name: '魔法節約', level: 4, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 40, cooldown: 60000, range: 0, buffEffect: '魔法消耗-30%', buffDuration: 30000, buffModifiers: [{ stat: 'mp_cost_reduction', value: 30, isPercent: true }], buffCategory: 'mana-saving' } },
  { id: 'mana-shield', name: '魔力護盾', className: 'elementalist', classLevel: 5, requiredLevel: 50,
    skill: { id: 'mana-shield', name: '魔力護盾', level: 5, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, cooldown: 30000, range: 0,
      buffEffect: '減傷最高 20%，依目前 MP 比例', buffDuration: 20000,
      buffModifiers: [{ stat: 'mana_shield', value: 20, isPercent: true }], buffCategory: 'mana-shield' } },
  { id: 'mana-spring', name: '魔力湧泉', className: 'elementalist', classLevel: 6, requiredLevel: 60,
    skill: { id: 'mana-spring', name: '魔力湧泉', level: 6, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, selfHpCostPercent: 10, cooldown: 30000, range: 0,
      buffEffect: '每次回魔另加最大 MP 8%，施放扣最大 HP 10%', buffDuration: 60000,
      buffModifiers: [{ stat: 'mp_regen_max_percent', value: 8, isPercent: true }], buffCategory: 'mana-spring' } },
  { id: 'element-storm', name: '元素風暴', className: 'elementalist', classLevel: 7, requiredLevel: 70,
    skill: { id: 'element-storm', name: '元素風暴', level: 7, element: 'fire', type: 'attack', target: 'aoe', power: 55, mpCost: 80, cooldown: 20000, range: 12, aoeCenter: 'target', aoeRadius: 10, maxTargets: 10 } },

  { id: 'holy-shield', name: '聖光護盾', className: 'priest', classLevel: 1, requiredLevel: 10,
    skill: { id: 'holy-shield', name: '聖光護盾', level: 1, element: 'light', type: 'buff', target: 'single', power: 0, mpCost: 25, cooldown: 30000, range: 0, buffEffect: '吸收 100＋技能攻擊力 10 的傷害', buffDuration: 20000, buffModifiers: [{ stat: 'shield_absorb', value: 100, isPercent: false }], shieldPower: 10, buffCategory: 'holy-shield', party: true } },
  // 內部 id 沿用取代前的 `high-heal`：已學會者、快捷列自動轉為精神匯聚（`23-class-magic.md` § 23.6）
  { id: 'high-heal', name: '精神匯聚', className: 'priest', classLevel: 2, requiredLevel: 20,
    skill: { id: 'high-heal', name: '精神匯聚', level: 2, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 10, cooldown: 60000, range: 0,
      buffEffect: '每次回魔另加最大 MP 5%，冷卻 -20%', buffDuration: 300000,
      buffModifiers: [{ stat: 'mp_regen_max_percent', value: 5, isPercent: true }, { stat: 'cooldown_reduction', value: 20, isPercent: true }], buffCategory: 'spirit-gathering' } },
  { id: 'group-heal', name: '群體治癒', className: 'priest', classLevel: 3, requiredLevel: 30,
    skill: { id: 'group-heal', name: '群體治癒', level: 3, element: 'none', type: 'heal', target: 'aoe', power: 53, mpCost: 60, cooldown: 15000, range: 0, party: true } },
  { id: 'holy-judgment', name: '聖光審判', className: 'priest', classLevel: 4, requiredLevel: 40,
    skill: { id: 'holy-judgment', name: '聖光審判', level: 4, element: 'light', type: 'attack', target: 'aoe', power: 45, mpCost: 60, cooldown: 15000, range: 10, aoeCenter: 'target', aoeRadius: 6, maxTargets: 6 } },
  { id: 'blood-mana', name: '血魔轉換', className: 'priest', classLevel: 5, requiredLevel: 50,
    skill: { id: 'blood-mana', name: '血魔轉換', level: 5, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, cooldown: 10000, range: 0,
      selfHpCostPercent: 20, mpRestorePercent: 20,
      description: '扣最大 HP 20%，回復最大 MP 20%' } },
  { id: 'holy-smite', name: '神聖懲擊', className: 'priest', classLevel: 6, requiredLevel: 60,
    skill: { id: 'holy-smite', name: '神聖懲擊', level: 6, element: 'light', type: 'attack', target: 'single', power: 53, mpCost: 30, cooldown: 10000, range: 10,
      lifestealPercent: 10, description: '光屬性傷害，回復傷害 10% 的 HP' } },
  { id: 'holy-domain', name: '神聖領域', className: 'priest', classLevel: 7, requiredLevel: 70,
    skill: { id: 'holy-domain', name: '神聖領域', level: 7, element: 'light', type: 'buff', target: 'aoe', power: 0, mpCost: 90, cooldown: 90000, range: 0, buffEffect: '減傷30%+免疫負面', buffDuration: 10000, buffModifiers: [{ stat: 'damageReduction', value: 30, isPercent: true }], buffCategory: 'sanctuary', immuneDebuff: true, party: true } },

  { id: 'envenom', name: '淬毒', className: 'thief', classLevel: 1, requiredLevel: 10,
    skill: { id: 'envenom', name: '淬毒', level: 1, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 15, cooldown: 3000, range: 0, buffEffect: '普攻附毒，物理傷害30%每秒持續5s', buffDuration: 300000, buffCategory: 'poison-enchant', onHitDebuff: { category: 'poisoned', name: '中毒', description: '每秒 30% 物理傷害', dotDamagePercent: 0.3, dotInterval: 1000, dotDuration: 5000, dotElement: 'none', tags: ['poisoned'] } } },
  { id: 'deadly-strike', name: '致命一擊', className: 'thief', classLevel: 2, requiredLevel: 20,
    skill: { id: 'deadly-strike', name: '致命一擊', level: 2, element: 'none', type: 'attack', target: 'single', power: 50, physicalSnapshot: true, guaranteedCrit: true, mpCost: 20, cooldown: 10000, description: '必定爆擊' } },
  { id: 'smoke-bomb', name: '煙霧彈', className: 'thief', classLevel: 3, requiredLevel: 30,
    skill: { id: 'smoke-bomb', name: '煙霧彈', level: 3, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 20, cooldown: 20000, range: 0, buffEffect: '絕對迴避怪物攻擊 1 次', buffDuration: 10000, evadeCharges: 1, buffCategory: 'evasion' } },
  { id: 'precision-strike', name: '精準打擊', className: 'thief', classLevel: 4, requiredLevel: 40,
    skill: { id: 'precision-strike', name: '精準打擊', level: 4, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 25, cooldown: 3000, range: 0, buffEffect: '命中+10,爆擊+10%', buffDuration: 300000, buffModifiers: [{ stat: 'hit', value: 10, isPercent: false }, { stat: 'crit_rate', value: 10, isPercent: true }], buffCategory: 'accuracy' } },
  { id: 'backstab', name: '背刺', className: 'thief', classLevel: 5, requiredLevel: 50,
    skill: { id: 'backstab', name: '背刺', level: 5, element: 'none', type: 'attack', target: 'single', power: 69, physicalSnapshot: true, mpCost: 50, cooldown: 20000, range: 8, dash: true,
      selfBuff: { category: 'backstab', name: '背刺', description: '攻擊力 +50%',
        duration: 5000, modifiers: [{ stat: 'attack_power', value: 50, isPercent: true }] } } },
  { id: 'poison-mist', name: '冰霧', className: 'thief', classLevel: 6, requiredLevel: 60,
    skill: { id: 'poison-mist', name: '冰霧', level: 6, element: 'ice', type: 'attack', target: 'aoe', power: 0, mpCost: 30, cooldown: 30000, range: 5,
      aoeCenter: 'self', aoeRadius: 5, dotOnly: true, description: '自身 5 格內的怪物凍傷',
      applyDebuff: { category: 'frostbite', name: '凍傷', description: '攻速 -30%，每秒 70% 物理傷害', dotDamagePercent: 0.7, dotInterval: 1000, dotDuration: 10000, dotElement: 'ice', modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['frostbite', 'slowed'] } } },
  { id: 'dodge-counter', name: '閃避反擊', className: 'thief', classLevel: 7, requiredLevel: 70,
    skill: { id: 'dodge-counter', name: '閃避反擊', level: 7, element: 'none', type: 'passive', target: 'single', power: 0, mpCost: 0, cooldown: 0, range: 0,
      counterOnDodge: true, description: '閃避近戰攻擊時，若在武器射程內反擊一次普攻' } },

  // 戰士：消耗怒氣、不消耗 MP（`23-class-magic.md` § 23.9）
  { id: 'battle-shout', name: '戰吼', className: 'warrior', classLevel: 1, requiredLevel: 10,
    skill: { id: 'battle-shout', name: '戰吼', level: 1, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, rageGain: 30, cooldown: 20000, range: 0,
      buffEffect: '施放時怒氣 +30，攻擊力 +10%，回血 +30', buffDuration: 20000, buffModifiers: [{ stat: 'attack_power', value: 10, isPercent: true }, { stat: 'hp_regen', value: 30, isPercent: false }], buffCategory: 'battle-shout', party: true, partyScale: 0.8 } },
  { id: 'rage-strike', name: '怒擊', className: 'warrior', classLevel: 2, requiredLevel: 20,
    skill: { id: 'rage-strike', name: '怒擊', level: 2, element: 'none', type: 'attack', target: 'single', power: 30, physicalSnapshot: true, mpCost: 0, rageGain: 20, cooldown: 5000, range: 1.5,
      description: '命中時怒氣 +20' } },
  { id: 'whirlwind', name: '旋風斬', className: 'warrior', classLevel: 3, requiredLevel: 30,
    skill: { id: 'whirlwind', name: '旋風斬', level: 3, element: 'none', type: 'attack', target: 'aoe', power: 30, physicalSnapshot: true, mpCost: 0, rageCost: 30, cooldown: 12000, range: 3,
      aoeCenter: 'self', aoeRadius: 3, maxTargets: 6, channelTicks: 5, channelIntervalMs: 1000, description: '持續 5 秒，每秒對自身 3 格內最多 6 隻造成傷害；期間不能普攻與施放其他技能' } },
  { id: 'bloodthirst', name: '嗜血', className: 'warrior', classLevel: 4, requiredLevel: 40,
    skill: { id: 'bloodthirst', name: '嗜血', level: 4, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, rageCost: 40, cooldown: 30000, range: 0,
      buffEffect: '普攻回血 +10%', buffDuration: 15000, buffModifiers: [{ stat: 'attack_lifesteal', value: 10, isPercent: true }], buffCategory: 'bloodthirst' } },
  { id: 'sunder', name: '破甲', className: 'warrior', classLevel: 5, requiredLevel: 50,
    skill: { id: 'sunder', name: '破甲', level: 5, element: 'none', type: 'attack', target: 'single', power: 45, physicalSnapshot: true, mpCost: 0, rageCost: 25, cooldown: 10000, range: 1.5,
      applyDebuff: { category: ARMOR_BREAK_CATEGORY, name: '破甲', description: '防禦 -20%', duration: 8000, modifiers: [{ stat: 'defense', value: -20, isPercent: true }], tags: [] } } },
  { id: 'execute', name: '斬殺', className: 'warrior', classLevel: 6, requiredLevel: 60,
    skill: { id: 'execute', name: '斬殺', level: 6, element: 'none', type: 'attack', target: 'single', power: 50, physicalSnapshot: true, mpCost: 0, rageCost: 30, cooldown: 6500, range: 8, dash: true, dashLeap: true,
      executeBelowHpPercent: 30, executeMultiplier: 2, description: '躍至目標相鄰格後斬擊；目標 HP 低於 30% 時傷害 ×2' } },
  { id: 'berserk', name: '狂暴', className: 'warrior', classLevel: 7, requiredLevel: 70,
    skill: { id: 'berserk', name: '狂暴', level: 7, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, rageCostAll: true, rageMin: 50, rageBonusPerPoint: 0.5, cooldown: 60000, range: 0,
      buffEffect: '每消耗 1 點怒氣攻擊力 +0.5%；職業魔法怒氣消耗減半', buffDuration: 15000, buffModifiers: [{ stat: RAGE_COST_REDUCTION_STAT, value: 50, isPercent: true }], buffCategory: 'berserk' } },
  /* 戰士 8～10 級：與 5～7 級同學習等級、不同級數，可同時學（`23-class-magic.md` § 23.1） */
  { id: 'ground-slam', name: '震地猛擊', className: 'warrior', classLevel: 8, requiredLevel: 50,
    skill: { id: 'ground-slam', name: '震地猛擊', level: 8, element: 'none', type: 'attack', target: 'aoe', power: 45, physicalSnapshot: true, mpCost: 0, rageCost: 25, cooldown: 8000, range: 3,
      aoeCenter: 'self', aoeRadius: 3, aoeAngle: 45, maxTargets: 6,
      applyDebuff: { category: 'slow', name: '減速', description: '攻擊速度降低30%', duration: 6000, modifiers: [{ stat: 'attack_speed', value: -30, isPercent: true }], tags: ['slowed'] },
      description: '朝前方扇形（45°、長 3 格）最多 6 隻造成傷害並減速' } },
  { id: 'axe-throw', name: '飛斧投擲', className: 'warrior', classLevel: 9, requiredLevel: 60,
    skill: { id: 'axe-throw', name: '飛斧投擲', level: 9, element: 'none', type: 'attack', target: 'single', power: 40, physicalSnapshot: true, mpCost: 0, rageGain: 15, cooldown: 6000, range: 6,
      description: '擲出斧頭造成物理傷害；命中時怒氣 +15' } },
  { id: 'unyielding', name: '不屈', className: 'warrior', classLevel: 10, requiredLevel: 70,
    skill: { id: 'unyielding', name: '不屈', level: 10, element: 'none', type: 'buff', target: 'single', power: 0, mpCost: 0, rageCost: 30, cooldown: 45000, range: 0,
      buffEffect: '減傷30%', buffDuration: 10000, buffModifiers: [{ stat: 'damageReduction', value: 30, isPercent: true }], buffCategory: 'unyielding' } },
];

const CLASS_SKILL_IDS = new Set(CLASS_SKILLS.map(s => s.id));

/** 這個技能 id 是不是職業魔法（`23-class-magic.md`）。基礎魔法一律 false */
export function isClassMagic(skillId: string | undefined): boolean {
  return !!skillId && CLASS_SKILL_IDS.has(skillId);
}

/**
 * 同職業同級數已學會的職業魔法（`23-class-magic.md` § 23.1 每級限學 1 個）。回 null ＝ 不衝突。
 * 只比對 `CLASS_SKILLS`，基礎魔法不在此限。
 */
export function findLearnedSameTierClassSkill(
  def: ClassSkillDef,
  learnedSkillIds: readonly string[],
  defs: readonly ClassSkillDef[] = CLASS_SKILLS,
): ClassSkillDef | null {
  return defs.find(d => d.id !== def.id
    && d.className === def.className
    && d.classLevel === def.classLevel
    && learnedSkillIds.includes(d.id)) ?? null;
}
