/**
 * 隨機技能模型（`07-affix-ability.md`）：適用部位、技能組、各管道數值、顯示。
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import {
  ABILITY_DEFINITIONS,
  ABILITY_CHANCE,
  isAbilitySlot,
  getAbilityCommonPool,
  getCraftAbilityOptions,
  getAbilityWeaponValue,
  resolveParamRange,
  rollAbility,
  formatAbilityDisplay,
  formatAbilityRange,
  getAbilityDefinition,
  isAbilityType,
  type Ability,
} from '../ability';

afterEach(() => { vi.restoreAllMocks(); });

const T5_SWORD = { slot: 'rightHand', tier: 5, smallMonsterDamage: 15, largeMonsterDamage: 12 };
const KNIGHT_ONLY = { ...T5_SWORD, requiredClass: ['knight'] };
const typesOf = (group = 'weapon') => ABILITY_DEFINITIONS.filter(d => d.group === group).map(d => d.type);
const T5_RING = { slot: 'ring1', tier: 5 };

describe('適用部位與階級（§ 7S.1）', () => {
  it('T3 以上的右手武器、項鍊、戒指才有池；項鍊與戒指共用飾品組', () => {
    expect(isAbilitySlot({ slot: 'rightHand', tier: 3 })).toBe(true);
    expect(isAbilitySlot({ slot: 'rightHand', tier: 2 })).toBe(false);
    expect(isAbilitySlot({ slot: 'leftHand', tier: 5 })).toBe(false);
    expect(isAbilitySlot({ slot: 'helmet', tier: 5 })).toBe(false);
    expect(getAbilityCommonPool({ slot: 'necklace', tier: 6 })).toEqual(typesOf('accessory'));
    expect(getAbilityCommonPool(T5_RING)).toEqual(typesOf('accessory'));
  });

  it('武器組 10 種、飾品組 9 種，不分職業（§ 7S.5）', () => {
    expect(typesOf()).toEqual([
      'bonus_damage', 'skill_splash', 'combo_strike', 'focus_strike', 'corpse_explosion', 'kill_cooldown', 'freezing_strike',
      'momentum', 'crit_frenzy', 'executioner',
    ]);
    expect(typesOf('accessory')).toEqual(['low_hp_regen', 'low_mp_regen', 'thorns', 'rage', 'calm', 'dodge_heal', 'adversity', 'kill_heal', 'riposte']);
  });

  it('可指定的技能：該部位的技能組；戰士排除低魔回復', () => {
    expect(getCraftAbilityOptions(T5_RING, 'elf')).toEqual(typesOf('accessory'));
    expect(getCraftAbilityOptions(T5_RING, 'warrior')).toEqual(typesOf('accessory').filter(t => t !== 'low_mp_regen'));
    expect(getCraftAbilityOptions(KNIGHT_ONLY, 'thief')).toEqual(typesOf());
  });
});

describe('抽取（§ 7S.2）', () => {
  it('商店／掉落：30% 才出', () => {
    vi.spyOn(Math, 'random').mockReturnValue(ABILITY_CHANCE / 100);
    expect(rollAbility(T5_SWORD, { channel: 'drop', className: 'knight' })).toBeUndefined();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(rollAbility(T5_SWORD, { channel: 'drop', className: 'knight' })).toBeDefined();
  });

  it('均等抽該組的技能，不分職業', () => {
    const seq = (values: number[]) => { let i = 0; vi.spyOn(Math, 'random').mockImplementation(() => values[i++] ?? 0); };
    seq([0, 0.95]);
    expect(rollAbility(T5_SWORD, { channel: 'drop', className: 'knight' })!.type).toBe('executioner');
    seq([0, 0.95]);
    expect(rollAbility(KNIGHT_ONLY, { channel: 'drop', className: 'elf' })!.type).toBe('executioner');
  });

  it('掉落：參數在區間內，秒數依 0.1 秒單位', () => {
    for (let i = 0; i < 200; i++) {
      const a = rollAbility(T5_SWORD, { channel: 'drop', className: 'elf' });
      if (!a) continue;
      const def = getAbilityDefinition(a.type)!;
      for (const p of def.params) {
        const [, max] = resolveParamRange(p, T5_SWORD);
        expect(a.params[p.key]).toBeGreaterThanOrEqual(p.min);
        expect(a.params[p.key]).toBeLessThanOrEqual(max);
        expect((a.params[p.key] - p.min) % (p.step ?? 1)).toBe(0);
      }
    }
  });

  it('商店：每個參數取最弱值（↓ 取上限）', () => {
    const seq = (values: number[]) => { let i = 0; vi.spyOn(Math, 'random').mockImplementation(() => values[i++] ?? 0); };
    // 武器組第 3 條＝追打傷害（N ↓）
    seq([0, 0.25]);
    expect(rollAbility(T5_SWORD, { channel: 'shop', className: 'knight' })).toEqual({ type: 'combo_strike', params: { every: 10, bonus: 10 } });
  });

  it('製作：必定帶指定技能、數值最弱；不在可選範圍則不給', () => {
    expect(rollAbility(KNIGHT_ONLY, { channel: 'craft', className: 'knight', chosen: 'bonus_damage' }))
      .toEqual({ type: 'bonus_damage', params: { chance: 5, damage: 5 } });
    expect(rollAbility(KNIGHT_ONLY, { channel: 'craft', className: 'knight', chosen: 'crit_frenzy' }))
      .toEqual({ type: 'crit_frenzy', params: { critDamage: 10, duration: 3000 } });
    expect(rollAbility(KNIGHT_ONLY, { channel: 'craft', className: 'knight', chosen: 'riposte' })).toBeUndefined();
    expect(rollAbility(KNIGHT_ONLY, { channel: 'craft', className: 'knight' })).toBeUndefined();
    expect(getCraftAbilityOptions(KNIGHT_ONLY, 'knight')).toEqual(typesOf());
  });

  it('追加傷害上限為武器值×1.5 四捨五入；上限 ≤ 5 時固定 5', () => {
    const range = (t: object) =>
      resolveParamRange(getAbilityDefinition('bonus_damage')!.params.find(p => p.key === 'damage')!, { slot: 'rightHand', tier: 3, ...t });
    expect(getAbilityWeaponValue(T5_SWORD)).toBe(14);
    expect(range(T5_SWORD)).toEqual([5, 21]);
    expect(range({ smallMonsterDamage: 18, largeMonsterDamage: 16 })).toEqual([5, 26]);
    expect(range({ smallMonsterDamage: 4, largeMonsterDamage: 3 })).toEqual([5, 6]);
    expect(range({ smallMonsterDamage: 3, largeMonsterDamage: 3 })).toEqual([5, 5]);
  });

  it('seed 中所有 T3+ 右手武器都有共通池', () => {
    for (const t of EQUIPMENT_SEEDS.filter(t => t.slot === 'rightHand' && (t.tier ?? 0) >= 3)) {
      expect(getAbilityCommonPool(t).length, t.name).toBe(10);
    }
  });
});

describe('同技能多件（§ 7S.3）', () => {
  it('同種類只有一件生效：數值取最大、堅毅衰減取最小', async () => {
    const { maxAbilityParam, minAbilityParam } = await import('../ability');
    const gear: { slot: string; ability: Ability }[] = [
      { slot: 'ring1', ability: { type: 'thorns', params: { percent: 30 } } },
      { slot: 'ring2', ability: { type: 'thorns', params: { percent: 40 } } },
      { slot: 'necklace', ability: { type: 'calm', params: { rate: 7 } } },
      { slot: 'ring1', ability: { type: 'rage', params: { decay: 12 } } },
      { slot: 'ring2', ability: { type: 'rage', params: { decay: 6 } } },
    ];
    expect(maxAbilityParam(gear, 'thorns', 'percent')).toBe(40);
    expect(maxAbilityParam(gear, 'calm', 'rate')).toBe(7);
    expect(minAbilityParam(gear, 'rage', 'decay')).toBe(6);
  });
});

describe('顯示（§ 7S.7）', () => {
  it('名稱：效果，參數代入', () => {
    expect(formatAbilityDisplay({ type: 'focus_strike', params: { percent: 12 } }))
      .toBe('專注打擊：對同一隻怪每命中 1 下，之後對牠的傷害 +1.2%（上限 +100%）');
    expect(formatAbilityDisplay({ type: 'bonus_damage', params: { chance: 8, damage: 12 } })).toBe('追加傷害：命中 8% 機率追加 12 傷害');
    expect(formatAbilityDisplay({ type: 'momentum', params: { percent: 20 } }))
      .toBe('蓄勢：施放輔助類技能後，下一次攻擊類技能的傷害 +20%（不疊加）');
    expect(formatAbilityDisplay({ type: 'crit_frenzy', params: { critDamage: 15, duration: 3500 } }))
      .toBe('爆擊亢奮：爆擊時爆擊傷害 +15%，持續 3.5 秒（再次爆擊重新計時，不疊加）');
    expect(formatAbilityDisplay({ type: 'executioner', params: { threshold: 25, bonus: 20 } })).toBe('處決：對 HP 低於 25% 的怪，直接傷害 +20%');
    expect(formatAbilityDisplay({ type: 'kill_heal', params: { heal: 30 } })).toBe('擊殺回復：擊殺時回復 30 HP');
    expect(formatAbilityDisplay({ type: 'riposte', params: { chance: 10 } }))
      .toBe('還擊：迴避成功時 10% 機率反擊 1 次普攻（閃避反擊已反擊的那次不觸發）');
  });

  it('Wiki 數值欄', () => {
    expect(formatAbilityRange(getAbilityDefinition('bonus_damage')!)).toBe('5~15%、5~武器值×1.5');
    expect(formatAbilityRange(getAbilityDefinition('focus_strike')!)).toBe('0.5~1.5%');
    expect(formatAbilityRange(getAbilityDefinition('crit_frenzy')!)).toBe('10~30%、3.0~5.0 秒');
  });

  it('型別判定', () => {
    expect(isAbilityType('executioner')).toBe(true);
    expect(isAbilityType('rend_boost')).toBe(false);
    expect(isAbilityType('hit_stun')).toBe(false);
  });
});

describe('Wiki 效果敘述', () => {
  it('參數以區間代入，越小越好的參數加註', async () => {
    const { formatAbilityTemplate } = await import('../ability');
    expect(formatAbilityTemplate(getAbilityDefinition('bonus_damage')!)).toBe('命中 5~15% 機率追加 5~武器值×1.5 傷害');
    expect(formatAbilityTemplate(getAbilityDefinition('focus_strike')!)).toBe('對同一隻怪每命中 1 下，之後對牠的傷害 +0.5~1.5%（上限 +100%）');
    expect(formatAbilityTemplate(getAbilityDefinition('combo_strike')!)).toBe('每第 5~10（越小越好） 次出手傷害 +10~50%');
    expect(formatAbilityTemplate(getAbilityDefinition('crit_frenzy')!)).toBe('爆擊時爆擊傷害 +10~30%，持續 3.0~5.0 秒（再次爆擊重新計時，不疊加）');
  });
});

describe('Wiki 數值區間標示', () => {
  it('區間片段標 range，其餘為一般文字', async () => {
    const { formatAbilityTemplateParts } = await import('../ability');
    expect(formatAbilityTemplateParts(getAbilityDefinition('rage')!).filter(p => p.range).map(p => p.text)).toEqual(['5~15']);
    expect(formatAbilityTemplateParts(getAbilityDefinition('bonus_damage')!)).toEqual([
      { text: '命中 ' }, { text: '5~15%', range: true }, { text: ' 機率追加 ' }, { text: '5~武器值×1.5', range: true }, { text: ' 傷害' },
    ]);
  });
});

describe('tooltip Alt 數值區間（34-ui-guidelines § 34.2）', () => {
  it('每個參數值後接區間；武器值上限依該件模板', async () => {
    const { formatAbilityDisplayParts } = await import('../ability');
    const ability: Ability = { type: 'bonus_damage', params: { chance: 8, damage: 12 } };
    expect(formatAbilityDisplayParts(ability, T5_SWORD)).toEqual([
      { text: '追加傷害：' }, { text: '命中 ' }, { text: '8%' }, { text: '(5 ~ 15%)', range: true },
      { text: ' 機率追加 ' }, { text: '12' }, { text: '(5 ~ 21)', range: true }, { text: ' 傷害' },
    ]);
  });

  it('秒數參數只在上限帶單位', async () => {
    const { formatAbilityDisplayParts } = await import('../ability');
    const ranges = formatAbilityDisplayParts({ type: 'crit_frenzy', params: { critDamage: 15, duration: 3500 } }, T5_SWORD)
      .filter(p => p.range).map(p => p.text);
    expect(ranges).toEqual(['(10 ~ 30%)', '(3.0 ~ 5.0 秒)']);
  });

  it('非區間片段串起來等於 formatAbilityDisplay', async () => {
    const { formatAbilityDisplayParts } = await import('../ability');
    for (const def of ABILITY_DEFINITIONS) {
      const ability: Ability = { type: def.type, params: Object.fromEntries(def.params.map(p => [p.key, p.min])) };
      const text = formatAbilityDisplayParts(ability, T5_SWORD).filter(p => !p.range).map(p => p.text).join('');
      expect(text).toBe(formatAbilityDisplay(ability));
    }
  });
});
