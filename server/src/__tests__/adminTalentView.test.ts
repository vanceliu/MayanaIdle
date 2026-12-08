import { describe, it, expect } from 'vitest';
import { buildTalentView } from '../adminTalentView';
import { normalizeTalentSlotRecord, type TalentSlot, type TalentSlotRecord } from '../../../client/src/models/talent';
import { DEFAULT_AFTER_COMBAT_THRESHOLDS } from '../../../client/src/models/scriptEngine';
import { ALL_TOWN_SCROLLS } from '../../../client/src/models/townScroll';

/** 單一配置的天賦格，寫法同檢視；轉成實體 */
const slot = (over: Partial<TalentSlot>): TalentSlotRecord => normalizeTalentSlotRecord({
  characterId: 1, tier: 1, assignedType: 'combat', templateId: 'default', order: 0, enabled: true, conditions: [null], action: null, ...over,
}, 'default');
const retreat = { enabled: true, hpThreshold: 15, action: 'flee_town' as const };

describe('管理介面角色查詢的天賦配置（`97-selfhosted-server.md` § 97.8）', () => {
  it('沒有存過配置：只有使用中的「預設」，戰鬥後等待用預設門檻', () => {
    const view = buildTalentView([], {});
    expect(view.templates).toHaveLength(1);
    expect(view.templates[0]).toMatchObject({ name: '預設', active: true });
    expect(view.templates[0].types.map(t => t.type)).toEqual(['常駐', '戰鬥', '補給']);
    expect(view.afterCombat[0]).toBe(`HP ≤ ${DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatHpThreshold}%、MP ≤ ${DEFAULT_AFTER_COMBAT_THRESHOLDS.afterCombatMpThreshold}% 時停下休息`);
  });

  it('天賦格依配置與類型分開、依順序排列；未安裝的另計', () => {
    const view = buildTalentView([
      slot({ order: 1, action: { ruleId: 'normal_attack', params: null } }),
      slot({ order: 0, action: { ruleId: 'skill', params: { skillId: 'shield-bash' } } }),
      slot({ templateId: 'boss', assignedType: 'persistent' }),
      slot({ assignedType: null, templateId: null, order: null }),
    ], {
      scriptTemplates: [{ id: 'default', name: '預設', emergencyRetreat: retreat }, { id: 'boss', name: '打王', emergencyRetreat: retreat }],
      activeTemplateId: 'boss',
    });
    const [main, boss] = view.templates;
    expect([main.active, boss.active]).toEqual([false, true]);
    expect(main.types[1].slots.map(s => s.actions[0]?.name)).toEqual(['施放攻擊技能', '普通攻擊']);
    expect(main.types[1].slots[0].actions[0]?.params).toEqual(['盾擊']);
    expect(main.types[0].slots).toEqual([]);
    expect(boss.types[0].slots).toHaveLength(1);
    expect(view.uninstalled).toBe(1);
  });

  it('同一格裝在兩份配置：兩份各列一次；未安裝只算每份配置都沒裝的', () => {
    const conf = { order: 0, enabled: true, conditions: [null], action: null };
    const view = buildTalentView([
      { characterId: 1, tier: 1, configs: { default: { ...conf, assignedType: 'combat' }, boss: { ...conf, assignedType: 'persistent' } } },
      { characterId: 1, tier: 1, configs: { gone: { ...conf, assignedType: 'combat' } } },
    ], {
      scriptTemplates: [{ id: 'default', name: '預設', emergencyRetreat: retreat }, { id: 'boss', name: '打王', emergencyRetreat: retreat }],
    });
    const [main, boss] = view.templates;
    expect(main.types[1].slots).toHaveLength(1);
    expect(boss.types[0].slots).toHaveLength(1);
    expect(view.uninstalled).toBe(1);
  });

  it('參數：單一參數只列值，多個參數加欄位名稱，未選與預設值照遊戲', () => {
    const [entry] = buildTalentView([slot({
      tier: 2,
      conditions: [
        { ruleId: 'hp_below', params: { value: 30 } },
        { ruleId: 'hp_dropped_recently', params: { value: 40 } },
      ],
      action: { ruleId: 'skill', params: null },
    })], {}).templates[0].types[1].slots;
    expect(entry.conditions).toEqual([
      { name: 'HP 低於', params: ['30%'] },
      { name: expect.any(String), params: ['下降超過 40%', '在 3秒內'] },
    ]);
    expect(entry.actions).toEqual([{ name: '施放攻擊技能', params: ['未選擇'] }]);
  });

  it('多個動作依判定順序列出，空槽為 null', () => {
    const [entry] = buildTalentView([slot({
      tier: 3,
      conditions: [null, null],
      action: { ruleId: 'skill', params: { skillId: 'shield-bash' } },
      extraActions: [null],
    })], {}).templates[0].types[1].slots;
    expect(entry.conditions).toEqual([null, null]);
    expect(entry.actions).toEqual([{ name: '施放攻擊技能', params: ['盾擊'] }, null]);
  });

  it('緊急撤退：關閉、任意卷軸、指定城鎮', () => {
    const town = ALL_TOWN_SCROLLS[0];
    const [off, any, picked] = buildTalentView([], {
      scriptTemplates: [
        { id: 'a', name: 'A', emergencyRetreat: { ...retreat, enabled: false } },
        { id: 'b', name: 'B', emergencyRetreat: retreat },
        { id: 'c', name: 'C', emergencyRetreat: { ...retreat, hpThreshold: 40, scrollTownId: town.townId } },
      ],
    }).templates;
    expect(off.retreat).toBe('關閉');
    expect(any.retreat).toBe('HP 低於 15% → 回城（任意卷軸）');
    expect(picked.retreat).toBe(`HP 低於 40% → 回城（${town.townName}）`);
  });
});
