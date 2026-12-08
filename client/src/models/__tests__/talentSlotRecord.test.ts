import { describe, it, expect } from 'vitest';
import {
  installedViews,
  isInstalledInAny,
  normalizeTalentSlotRecord,
  slotView,
  type TalentSlot,
  type TalentSlotRecord,
} from '../talent';

const legacy = (over: Partial<TalentSlot>): TalentSlot => ({
  id: 7, characterId: 1, tier: 2, assignedType: null, templateId: null, order: null,
  enabled: true, conditions: [null, null], action: null, ...over,
});

describe('天賦格依配置分開存（`18-data-schema.md` § 18.9）', () => {
  describe('舊資料轉換', () => {
    it('已安裝的放在原配置的鍵', () => {
      const record = normalizeTalentSlotRecord(
        legacy({ assignedType: 'combat', templateId: 'boss', order: 3, action: { ruleId: 'normal_attack', params: null } }),
        'default',
      );
      expect(Object.keys(record.configs)).toEqual(['boss']);
      expect(record.configs.boss).toMatchObject({ assignedType: 'combat', order: 3, action: { ruleId: 'normal_attack' } });
    });

    it('全新未安裝的沒有任何配置', () => {
      expect(normalizeTalentSlotRecord(legacy({}), 'default').configs).toEqual({});
    });

    it('未安裝但有設定的放在預設配置、未安裝', () => {
      const record = normalizeTalentSlotRecord(legacy({ action: { ruleId: 'wait', params: null } }), 'default');
      expect(record.configs.default).toMatchObject({ assignedType: null, order: null, action: { ruleId: 'wait' } });
    });

    it('已是新格式的原樣保留，不帶舊欄位', () => {
      const record: TalentSlotRecord = { id: 1, characterId: 1, tier: 1, configs: {} };
      expect(normalizeTalentSlotRecord(record, 'default')).toEqual(record);
    });
  });

  it('沒裝過的配置看到的是空白設定（預設分配）', () => {
    const view = slotView({ id: 1, characterId: 1, tier: 3, configs: {} }, 'other');
    expect(view).toMatchObject({ assignedType: null, templateId: null, action: null, extraActions: [] });
    expect(view.conditions).toEqual([null, null, null]);
  });

  it('同一格裝在兩份配置，各出一筆檢視', () => {
    const conf = { order: 0, enabled: true, conditions: [null], action: null };
    const record: TalentSlotRecord = {
      id: 1, characterId: 1, tier: 1,
      configs: { default: { ...conf, assignedType: 'combat' }, boss: { ...conf, assignedType: 'supply' }, off: { ...conf, assignedType: null } },
    };
    expect(installedViews([record]).map(v => [v.templateId, v.assignedType])).toEqual([['default', 'combat'], ['boss', 'supply']]);
    expect(isInstalledInAny(record, ['off'])).toBe(false);
    expect(isInstalledInAny(record, ['off', 'boss'])).toBe(true);
  });
});
