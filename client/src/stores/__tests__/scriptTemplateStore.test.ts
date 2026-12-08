import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useGameStore, selectEmergencyRetreat, selectActiveTemplate } from '../gameStore';
import { useTalentStore } from '../talentStore';
import { db } from '../../testing/testDb';
import { createDefaultTemplate, DEFAULT_TEMPLATE_ID } from '../../models/scriptTemplate';
import { DEFAULT_EMERGENCY_RETREAT } from '../../models/scriptEngine';
import type { EmergencyRetreat } from '../../models/scriptEngine';

const RETREAT_AT_HALF: EmergencyRetreat = { ...DEFAULT_EMERGENCY_RETREAT, enabled: true, hpThreshold: 50 };

describe('腳本 template：store 行為', () => {
  beforeEach(() => {
    useGameStore.setState({
      character: null,
      scriptTemplates: [createDefaultTemplate()],
      activeTemplateId: DEFAULT_TEMPLATE_ID,
    });
  });

  it('編輯緊急撤退寫進使用中的那一頁，不會外溢到其他頁', () => {
    useGameStore.getState().addScriptTemplate();
    const newId = useGameStore.getState().activeTemplateId;
    useGameStore.getState().setEmergencyRetreat(RETREAT_AT_HALF);

    expect(selectEmergencyRetreat(useGameStore.getState())).toEqual(RETREAT_AT_HALF);

    useGameStore.getState().setActiveTemplate(DEFAULT_TEMPLATE_ID);
    expect(selectEmergencyRetreat(useGameStore.getState())).toEqual(DEFAULT_EMERGENCY_RETREAT);

    useGameStore.getState().setActiveTemplate(newId);
    expect(selectEmergencyRetreat(useGameStore.getState())).toEqual(RETREAT_AT_HALF);
  });

  it('新增分頁會立刻切過去，名稱不重複', () => {
    useGameStore.getState().addScriptTemplate();
    useGameStore.getState().addScriptTemplate();
    const { scriptTemplates, activeTemplateId } = useGameStore.getState();

    expect(scriptTemplates).toHaveLength(3);
    expect(activeTemplateId).toBe(scriptTemplates[2].id);
    expect(new Set(scriptTemplates.map(t => t.name)).size).toBe(3);
  });

  it('複製分頁會帶走內容但拿到新 id', () => {
    useGameStore.getState().setEmergencyRetreat(RETREAT_AT_HALF);
    useGameStore.getState().duplicateScriptTemplate(DEFAULT_TEMPLATE_ID);

    const copy = selectActiveTemplate(useGameStore.getState());
    expect(copy.id).not.toBe(DEFAULT_TEMPLATE_ID);
    expect(copy.emergencyRetreat).toEqual(RETREAT_AT_HALF);
    // 來源沒有被動到
    useGameStore.getState().setActiveTemplate(DEFAULT_TEMPLATE_ID);
    expect(selectEmergencyRetreat(useGameStore.getState())).toEqual(RETREAT_AT_HALF);
  });

  it('預設分頁不可刪除', () => {
    useGameStore.getState().removeScriptTemplate(DEFAULT_TEMPLATE_ID);
    expect(useGameStore.getState().scriptTemplates).toHaveLength(1);
    expect(useGameStore.getState().scriptTemplates[0].id).toBe(DEFAULT_TEMPLATE_ID);
  });

  it('刪掉使用中的分頁會退回第一頁', () => {
    useGameStore.getState().addScriptTemplate();
    const newId = useGameStore.getState().activeTemplateId;

    useGameStore.getState().removeScriptTemplate(newId);

    expect(useGameStore.getState().scriptTemplates).toHaveLength(1);
    expect(useGameStore.getState().activeTemplateId).toBe(DEFAULT_TEMPLATE_ID);
  });

  it('更名會去頭尾空白，空字串不生效', () => {
    useGameStore.getState().renameScriptTemplate(DEFAULT_TEMPLATE_ID, '  清怪  ');
    expect(selectActiveTemplate(useGameStore.getState()).name).toBe('清怪');

    useGameStore.getState().renameScriptTemplate(DEFAULT_TEMPLATE_ID, '   ');
    expect(selectActiveTemplate(useGameStore.getState()).name).toBe('清怪');
  });

  it('切到不存在的 id 不動作（避免面板指向空白頁）', () => {
    useGameStore.getState().setActiveTemplate('ghost');
    expect(useGameStore.getState().activeTemplateId).toBe(DEFAULT_TEMPLATE_ID);
    expect(selectActiveTemplate(useGameStore.getState()).id).toBe(DEFAULT_TEMPLATE_ID);
  });

  describe('天賦格設定跟著分頁（`51-auto-talent.md` § 51.3.2）', () => {
    const CHAR = 1;
    let slotId: number;

    beforeEach(async () => {
      await db.talentSlots.clear();
      slotId = await db.talentSlots.add({
        characterId: CHAR, tier: 1,
        configs: { [DEFAULT_TEMPLATE_ID]: { assignedType: 'combat', order: 0, enabled: true, conditions: [null], action: { ruleId: 'normal_attack', params: null } } },
      }) as number;
      await useTalentStore.getState().load(CHAR);
    });

    const configsOf = () => useTalentStore.getState().records.find(r => r.id === slotId)!.configs;

    it('新增分頁是空白的，預設分頁的天賦格不動', () => {
      useGameStore.getState().addScriptTemplate();
      const newId = useGameStore.getState().activeTemplateId;

      expect(configsOf()[newId]).toBeUndefined();
      expect(configsOf()[DEFAULT_TEMPLATE_ID].assignedType).toBe('combat');
    });

    it('複製分頁連同天賦格設定一起複製', async () => {
      useGameStore.getState().duplicateScriptTemplate(DEFAULT_TEMPLATE_ID);
      const copyId = useGameStore.getState().activeTemplateId;

      await vi.waitFor(() => expect(configsOf()[copyId]).toEqual(configsOf()[DEFAULT_TEMPLATE_ID]));
    });

    it('刪除分頁時該分頁的天賦格設定一併刪除', async () => {
      useGameStore.getState().duplicateScriptTemplate(DEFAULT_TEMPLATE_ID);
      const copyId = useGameStore.getState().activeTemplateId;
      await vi.waitFor(() => expect(configsOf()[copyId]).toBeDefined());

      useGameStore.getState().removeScriptTemplate(copyId);

      await vi.waitFor(() => expect(configsOf()[copyId]).toBeUndefined());
      expect(configsOf()[DEFAULT_TEMPLATE_ID]).toBeDefined();
    });
  });
});
