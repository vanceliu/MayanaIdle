import { describe, it, expect, beforeEach } from 'vitest';
// 安裝時驗證天賦配置存在，需要 game store 掛上 session
import { useGameStore } from '../gameStore';
import { db } from '../../testing/testDb';
import {
  useTalentStore,
  canPlaceRule,
  uninstalledSlots,
  availableSlots,
} from '../talentStore';
import {
  STARTING_SLOT_COUNT,
  emptyConditions,
  isSlotInstalled,
  slotView,
  type TalentSlot,
  type TalentSlotTier,
  type TalentType,
} from '../../models/talent';
import { STARTING_LAYOUT } from '../../db/seed/talentSeeds';
import { createDefaultTemplate, createScriptTemplate } from '../../models/scriptTemplate';

const CHAR = 1;

async function addSlot(
  tier: TalentSlotTier,
  installed: boolean | TalentType = false,
  templateId = 'default',
): Promise<number> {
  const type = installed === false ? null : (installed === true ? 'combat' : installed);
  return await db.talentSlots.add({
    characterId: CHAR,
    tier,
    configs: type === null ? {} : {
      [templateId]: { assignedType: type, order: 0, enabled: true, conditions: emptyConditions(tier), action: null },
    },
  }) as number;
}

const load = () => useTalentStore.getState().load(CHAR);
const recordById = (id: number) => useTalentStore.getState().records.find(r => r.id === id)!;
const slotById = (id: number, templateId = 'default') => slotView(recordById(id), templateId);

function useTemplates(...ids: string[]) {
  useGameStore.setState({
    scriptTemplates: [createDefaultTemplate(), ...ids.map(id => createScriptTemplate(id, id))],
    activeTemplateId: 'default',
  });
}

describe('talentStore（`51-auto-talent.md`）', () => {
  beforeEach(async () => {
    await db.talentSlots.clear();
    useTalentStore.setState({ characterId: null, records: [], slots: [] });
    useTemplates();
  });

  describe('起始配置（§ 51.3.3、§ 51.7）', () => {
    it('給 5 個 T1 格，且全部直接安裝好', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      const { slots } = useTalentStore.getState();

      expect(slots).toHaveLength(STARTING_SLOT_COUNT);
      expect(slots.every(s => s.tier === 1)).toBe(true);
      expect(slots.every(isSlotInstalled)).toBe(true);
    });

    it('預設配置用滿 5 格：戰鬥 4、常駐 1', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      const { slots } = useTalentStore.getState();

      expect(slots.filter(s => s.assignedType === 'combat')).toHaveLength(4);
      expect(slots.filter(s => s.assignedType === 'persistent')).toHaveLength(1);
    });

    /* 普通攻擊排最後：規則由上往下取第一個成立者，排前面就沒人放技能了 */
    it('戰鬥起始有 3 條施放技能，普通攻擊排在最後保底', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      const combat = useTalentStore.getState().slots
        .filter(s => s.assignedType === 'combat')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      expect(combat.filter(s => s.action?.ruleId === 'skill')).toHaveLength(3);
      expect(combat[combat.length - 1].action?.ruleId).toBe('normal_attack');
    });

    /* 創角時有三個職業一招都沒有，硬綁一個技能會指向沒學會的招（§ 51.7） */
    it('起始的施放技能未選定技能', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      const skills = useTalentStore.getState().slots.filter(s => s.action?.ruleId === 'skill');

      expect(skills).toHaveLength(3);
      expect(skills.every(s => s.action?.params === null)).toBe(true);
    });

    it('常駐那一格帶著 HP 低於 30% → 使用紅藥', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      const persistent = useTalentStore.getState().slots.find(s => s.assignedType === 'persistent')!;

      expect(persistent.conditions[0]).toEqual({ ruleId: 'hp_below', params: { value: 30 } });
      expect(persistent.action).toEqual({ ruleId: 'potion', params: { potionType: 'red' } });
    });

    it('起始配置的筆數與 seed 對得起來', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      expect(useTalentStore.getState().slots).toHaveLength(STARTING_LAYOUT.length);
    });

    it('重複呼叫不重發', async () => {
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      await useTalentStore.getState().grantStartingIfEmpty(CHAR);
      expect(useTalentStore.getState().slots).toHaveLength(STARTING_SLOT_COUNT);
    });
  });

  /* 條件與動作不是實體，同一個可以出現在任意多格（§ 51.5.1） */
  describe('可無限重複使用（§ 51.5.1）', () => {
    it('同一個條件可以同時放在兩個天賦格', async () => {
      const a = await addSlot(1, true);
      const b = await addSlot(1, true);
      await load();

      await useTalentStore.getState().setEntry(a, 0, 'hp_below');
      await useTalentStore.getState().setEntry(b, 0, 'hp_below');

      expect(slotById(a).conditions[0]?.ruleId).toBe('hp_below');
      expect(slotById(b).conditions[0]?.ruleId).toBe('hp_below');
    });

    it('放到別格不會清掉原本那格', async () => {
      const a = await addSlot(1, true);
      const b = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(a, null, 'normal_attack');

      await useTalentStore.getState().setEntry(b, null, 'normal_attack');

      expect(slotById(a).action?.ruleId).toBe('normal_attack');
    });

    it('各格的參數互不影響', async () => {
      const a = await addSlot(1, true);
      const b = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(a, 0, 'hp_below');
      await useTalentStore.getState().setEntry(b, 0, 'hp_below');

      await useTalentStore.getState().setEntryParams(a, 0, { value: 70 });

      expect(slotById(a).conditions[0]?.params).toEqual({ value: 70 });
      expect(slotById(b).conditions[0]?.params).toEqual({ value: 30 });
    });

    it('設定同一個槽位會覆蓋，不是疊上去', async () => {
      const id = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(id, null, 'normal_attack');

      await useTalentStore.getState().setEntry(id, null, 'wait');

      expect(slotById(id).action?.ruleId).toBe('wait');
    });

    it('傳 null 就是清空', async () => {
      const id = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(id, null, 'normal_attack');

      await useTalentStore.getState().setEntry(id, null, null);

      expect(slotById(id).action).toBeNull();
    });
  });

  describe('放置檢查（§ 51.2.1、§ 51.4.3.2）', () => {
    function slot(type: TalentType | null, tier: TalentSlotTier = 1): TalentSlot {
      return {
        id: 1, characterId: CHAR, tier,
        assignedType: type,
        templateId: type === null ? null : 'default',
        order: type === null ? null : 0,
        enabled: true,
        conditions: emptyConditions(tier),
        action: null,
      };
    }

    it('戰鬥專屬的放不進常駐格', () => {
      expect(canPlaceRule('monster_count_gte', slot('persistent'), 0)).toBe(false);
      expect(canPlaceRule('monster_count_gte', slot('combat'), 0)).toBe(true);
    });

    it('目標條件兩種格子都放得進去', () => {
      expect(canPlaceRule('target_casting', slot('persistent'), 0)).toBe(true);
      expect(canPlaceRule('target_is_boss', slot('persistent'), 0)).toBe(true);
      expect(canPlaceRule('monster_hp_below', slot('persistent'), 0)).toBe(true);
    });

    it('共用的兩種格子都放得進去', () => {
      expect(canPlaceRule('hp_below', slot('combat'), 0)).toBe(true);
      expect(canPlaceRule('hp_below', slot('persistent'), 0)).toBe(true);
    });

    it('條件放不進動作槽，動作放不進條件槽', () => {
      expect(canPlaceRule('hp_below', slot('combat'), null)).toBe(false);
      expect(canPlaceRule('normal_attack', slot('combat'), 0)).toBe(false);
    });

    it('條件槽 index 不可超過天賦格 tier', () => {
      expect(canPlaceRule('hp_below', slot('combat', 2), 1)).toBe(true);
      expect(canPlaceRule('hp_below', slot('combat', 2), 2)).toBe(false);
    });

    /* 沒接上引擎的選得上去卻永遠不觸發，玩家只會覺得規則寫錯了 */
    it('blocked 的不可放入', () => {
      expect(canPlaceRule('can_kill_target', slot('combat'), 0)).toBe(false);
    });

    it('不存在的 ruleId 不可放入', () => {
      expect(canPlaceRule('nonsense', slot('combat'), 0)).toBe(false);
    });

    it('未安裝的天賦格放不了東西', () => {
      expect(canPlaceRule('hp_below', slot(null), 0)).toBe(false);
    });

    it('store 也擋得住 —— 不是只有 UI 在檢查', async () => {
      const id = await addSlot(1, 'persistent');
      await load();

      await useTalentStore.getState().setEntry(id, 0, 'monster_count_gte');

      expect(slotById(id).conditions[0]).toBeNull();
    });
  });

  describe('安裝與拆下（§ 51.3.4）', () => {
    /* 條件與動作不是實體，沒有東西要退回背包 —— 設定原樣留在格上 */
    it('拆下天賦格時設定原樣保留，裝回同類型即復原', async () => {
      const id = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(id, null, 'normal_attack');
      await useTalentStore.getState().setEntry(id, 0, 'hp_below');

      await useTalentStore.getState().uninstallSlot(id);
      expect(isSlotInstalled(slotById(id))).toBe(false);
      expect(slotById(id).action?.ruleId).toBe('normal_attack');

      await useTalentStore.getState().installSlot(id, 'combat', 'default');
      expect(slotById(id).action?.ruleId).toBe('normal_attack');
      expect(slotById(id).conditions[0]?.ruleId).toBe('hp_below');
    });

    it('換到讀不懂這個動作的類型時，該槽位清空', async () => {
      const id = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(id, null, 'normal_attack');

      await useTalentStore.getState().uninstallSlot(id);
      await useTalentStore.getState().installSlot(id, 'supply', 'default');

      expect(slotById(id).action).toBeNull();
    });

    it('適用新類型的設定跟著走', async () => {
      const id = await addSlot(1, true);
      await load();
      await useTalentStore.getState().setEntry(id, 0, 'hp_below');

      await useTalentStore.getState().uninstallSlot(id);
      await useTalentStore.getState().installSlot(id, 'persistent', 'default');

      expect(slotById(id).conditions[0]?.ruleId).toBe('hp_below');
    });
  });

  describe('天賦格合成（§ 51.5.2：必定成功）', () => {
    it('T1 ×2 → T2 ×1', async () => {
      await addSlot(1);
      await addSlot(1);
      await load();

      const produced = await useTalentStore.getState().fuseSlots(1);

      expect(produced?.tier).toBe(2);
      const { records } = useTalentStore.getState();
      expect(records).toHaveLength(1);
      expect(records[0].tier).toBe(2);
      expect(slotView(records[0], 'default').conditions).toHaveLength(2);
    });

    it('已安裝的格子不能拿去合成', async () => {
      await addSlot(1, true);
      await addSlot(1);
      await load();

      expect(await useTalentStore.getState().fuseSlots(1)).toBeNull();
      expect(useTalentStore.getState().records).toHaveLength(2);
    });

    it('T4 是上限，不再合成', async () => {
      await addSlot(4);
      await addSlot(4);
      await load();

      expect(await useTalentStore.getState().fuseSlots(4)).toBeNull();
    });

    it('份數不足擋下', async () => {
      await addSlot(2);
      await load();

      expect(await useTalentStore.getState().fuseSlots(2)).toBeNull();
    });
  });

  describe('設定槽位時塞預設參數（§ 51.4.1）', () => {
    /* 沒有預設值的話規則是「HP 低於 ??」，判定拿不到門檻 */
    it('數值型會補上預設值', async () => {
      const id = await addSlot(1, true);
      await load();

      await useTalentStore.getState().setEntry(id, 0, 'hp_below');

      expect(slotById(id).conditions[0]?.params).toEqual({ value: 30 });
    });

    it('沒有參數的不會被塞空物件以外的東西', async () => {
      const id = await addSlot(1, true);
      await load();

      await useTalentStore.getState().setEntry(id, null, 'normal_attack');

      expect(slotById(id).action?.params).toBeNull();
    });

    it('技能欄位不給預設 —— 那要看角色學了什麼', async () => {
      const id = await addSlot(1, true);
      await load();

      await useTalentStore.getState().setEntry(id, null, 'skill');

      expect(slotById(id).action?.params).toEqual({});
    });
  });

  describe('重排與啟用停用（§ 51.3.1）', () => {
    let ids: number[];

    beforeEach(async () => {
      ids = [];
      for (let i = 0; i < 3; i++) {
        const id = await db.talentSlots.add({
          characterId: CHAR, tier: 1,
          configs: { default: { assignedType: 'combat', order: i, enabled: true, conditions: [null], action: null } },
        }) as number;
        ids.push(id);
      }
      await load();
    });

    const orderOf = () => useTalentStore.getState().slots
      .filter(s => s.assignedType === 'combat')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map(s => s.id);

    it('往前搬 —— 順序決定判定優先權，補刀要排在普攻前面才有用', async () => {
      await useTalentStore.getState().reorderSlot(ids[2], 0);
      expect(orderOf()).toEqual([ids[2], ids[0], ids[1]]);
    });

    it('往後搬到最尾端', async () => {
      await useTalentStore.getState().reorderSlot(ids[0], 2);
      expect(orderOf()).toEqual([ids[1], ids[2], ids[0]]);
    });

    it('order 重排後是連續的 0,1,2 —— 留洞會讓下次插入落錯位置', async () => {
      await useTalentStore.getState().reorderSlot(ids[2], 0);
      const orders = useTalentStore.getState().slots.map(s => s.order).sort();
      expect(orders).toEqual([0, 1, 2]);
    });

    it('只重排同類型同配置的 —— 不會把常駐的順序也一起洗掉', async () => {
      const p = await addSlot(1, 'persistent');
      await load();

      await useTalentStore.getState().reorderSlot(ids[2], 0);

      expect(slotById(p).order).toBe(0);
    });

    it('未安裝的天賦格不能重排', async () => {
      const spare = await addSlot(1);
      await load();

      await useTalentStore.getState().reorderSlot(spare, 0);

      expect(slotById(spare).order).toBeNull();
    });

    it('啟用／停用可來回切', async () => {
      await useTalentStore.getState().toggleSlot(ids[0]);
      expect(slotById(ids[0]).enabled).toBe(false);
      await useTalentStore.getState().toggleSlot(ids[0]);
      expect(slotById(ids[0]).enabled).toBe(true);
    });
  });

  describe('多個動作（§ 51.3.0）', () => {
    const store = () => useTalentStore.getState();

    it('T3／T4 的戰鬥與常駐格可以把條件槽改成動作槽，條件至少保留 1 格', async () => {
      const id = await addSlot(3, 'combat');
      await load();

      await store().addActionSlot(id);
      await store().addActionSlot(id);
      expect(slotById(id).conditions).toHaveLength(1);
      expect(slotById(id).extraActions).toEqual([null, null]);

      await store().addActionSlot(id);
      expect(slotById(id).conditions).toHaveLength(1);
      expect(slotById(id).extraActions).toHaveLength(2);
    });

    it('T1／T2 與補給格不能加動作槽', async () => {
      const t2 = await addSlot(2, 'combat');
      const supply = await addSlot(4, 'supply');
      await load();

      await store().addActionSlot(t2);
      await store().addActionSlot(supply);

      expect(slotById(t2).extraActions ?? []).toEqual([]);
      expect(slotById(supply).extraActions ?? []).toEqual([]);
      expect(slotById(supply).conditions).toHaveLength(4);
    });

    it('改成動作槽時清除最後一個條件槽的內容；改回條件槽時清除該動作並補在條件列最後', async () => {
      const id = await addSlot(4, 'persistent');
      await load();
      await store().setEntry(id, 0, 'hp_below');
      await store().setEntry(id, 3, 'mp_below');

      await store().addActionSlot(id);
      expect(slotById(id).conditions.map(c => c?.ruleId ?? null)).toEqual(['hp_below', null, null]);

      await store().addActionSlot(id);
      await store().setEntry(id, { action: 1 }, 'potion');
      await store().setEntry(id, { action: 2 }, 'buff_skill');
      await store().removeActionSlot(id, 1);

      expect(slotById(id).extraActions?.map(a => a?.ruleId ?? null)).toEqual(['buff_skill']);
      expect(slotById(id).conditions.map(c => c?.ruleId ?? null)).toEqual(['hp_below', null, null]);
    });

    it('第 1 個動作槽不能移除，動作至少 1 格', async () => {
      const id = await addSlot(3, 'combat');
      await load();
      await store().addActionSlot(id);

      await store().removeActionSlot(id, 0);
      await store().removeActionSlot(id, 2);
      expect(slotById(id).extraActions).toHaveLength(1);

      await store().removeActionSlot(id, 1);
      expect(slotById(id).extraActions).toEqual([]);
      expect(slotById(id).conditions).toHaveLength(3);
    });

    it('多出來的動作槽可以設定與改參數，只收動作', async () => {
      const id = await addSlot(3, 'combat');
      await load();
      await store().addActionSlot(id);

      await store().setEntry(id, { action: 1 }, 'hp_below');
      expect(slotById(id).extraActions?.[0]).toBeNull();

      await store().setEntry(id, { action: 1 }, 'skill');
      await store().setEntryParams(id, { action: 1 }, { skillId: 'fireball' });
      expect(slotById(id).extraActions?.[0]).toEqual({ ruleId: 'skill', params: { skillId: 'fireball' } });
      expect(canPlaceRule('skill', slotById(id), { action: 2 })).toBe(false);
      expect(canPlaceRule('hp_below', slotById(id), 2)).toBe(false);
    });

    it('格位參數格式不對一律拒絕', async () => {
      const id = await addSlot(3, 'combat');
      await load();
      await store().addActionSlot(id);

      for (const bad of [{ action: -1 }, { action: 1.5 }, { action: 1, extra: 1 }, 'action', -1]) {
        await store().setEntry(id, bad as never, 'skill');
      }
      expect(slotById(id).extraActions).toEqual([null]);
      expect(slotById(id).action).toBeNull();
    });

    it('改裝到補給時多出來的動作清空，恢復預設分配；改裝到常駐則保留', async () => {
      const id = await addSlot(3, 'combat');
      await load();
      await store().setEntry(id, 0, 'hp_below');
      await store().addActionSlot(id);
      await store().setEntry(id, { action: 1 }, 'normal_attack');

      await store().uninstallSlot(id);
      await store().installSlot(id, 'persistent', 'default');
      expect(slotById(id).extraActions).toEqual([null]);
      expect(slotById(id).conditions).toHaveLength(2);

      await store().setEntry(id, { action: 1 }, 'potion');
      await store().uninstallSlot(id);
      await store().installSlot(id, 'supply', 'default');
      expect(slotById(id).extraActions).toEqual([]);
      expect(slotById(id).conditions).toHaveLength(3);
    });
  });

  describe('天賦配置是設定切換（§ 51.3.2）', () => {
    beforeEach(() => useTemplates('other'));

    it('新配置裝天賦格，預設配置不少格', async () => {
      const ids = [await addSlot(1, 'combat'), await addSlot(1, 'combat')];
      await load();

      for (const id of ids) await useTalentStore.getState().installSlot(id, 'persistent', 'other');

      const { slots } = useTalentStore.getState();
      expect(slots.filter(s => s.templateId === 'default')).toHaveLength(2);
      expect(slots.filter(s => s.templateId === 'other')).toHaveLength(2);
      expect(slotById(ids[0], 'default').assignedType).toBe('combat');
      expect(slotById(ids[0], 'other').assignedType).toBe('persistent');
    });

    it('新配置第一次裝的格子從空白開始，不帶其他配置的設定', async () => {
      const id = await addSlot(1, 'combat');
      await load();
      await useTalentStore.getState().setEntry(id, null, 'normal_attack');

      await useTalentStore.getState().installSlot(id, 'combat', 'other');

      expect(slotById(id, 'other').action).toBeNull();
      expect(slotById(id, 'default').action?.ruleId).toBe('normal_attack');
    });

    it('編輯只作用在使用中的配置', async () => {
      const id = await addSlot(1, 'combat');
      await load();
      await useTalentStore.getState().installSlot(id, 'combat', 'other');
      useGameStore.setState({ activeTemplateId: 'other' });

      await useTalentStore.getState().setEntry(id, null, 'wait');
      await useTalentStore.getState().uninstallSlot(id);

      expect(isSlotInstalled(slotById(id, 'other'))).toBe(false);
      expect(slotById(id, 'other').action?.ruleId).toBe('wait');
      expect(isSlotInstalled(slotById(id, 'default'))).toBe(true);
      expect(slotById(id, 'default').action).toBeNull();
    });

    it('這份配置已裝的不能再裝一次', async () => {
      const id = await addSlot(1, 'combat');
      await load();

      await useTalentStore.getState().installSlot(id, 'persistent', 'default');

      expect(slotById(id).assignedType).toBe('combat');
    });

    it('背包列出這份配置沒裝的；已裝在其他配置的排前面，每份都沒裝的留給合成', async () => {
      const here = await addSlot(1, 'combat', 'default');
      const idle = await addSlot(1);
      const there = await addSlot(1, 'combat', 'other');
      await load();

      const ids = availableSlots(useTalentStore.getState().records, 'default').map(r => r.id);

      expect(ids).toEqual([there, idle]);
      expect(ids).not.toContain(here);
    });

    it('合成只吃每份配置都沒安裝的；裝在任一份就不算材料', async () => {
      await addSlot(1, 'combat', 'default');
      await addSlot(1, 'combat', 'default');
      await load();

      useGameStore.setState({ activeTemplateId: 'other' });
      expect(uninstalledSlots(useTalentStore.getState().records, ['default', 'other'])).toHaveLength(0);
      expect(await useTalentStore.getState().fuseSlots(1)).toBeNull();
      expect(useTalentStore.getState().records).toHaveLength(2);
    });

    it('同 tier 未安裝的不足 2 個不能合成', async () => {
      await addSlot(1, 'combat', 'other');
      await addSlot(1);
      await load();

      expect(await useTalentStore.getState().fuseSlots(1)).toBeNull();
    });

    it('已刪除配置上的舊設定不擋合成', async () => {
      await addSlot(1, 'combat', 'gone');
      await addSlot(1, 'combat', 'gone');
      await load();

      expect((await useTalentStore.getState().fuseSlots(1))?.tier).toBe(2);
    });

    it('複製配置連同天賦格設定一起複製', async () => {
      const id = await addSlot(1, 'combat');
      await load();
      await useTalentStore.getState().setEntry(id, null, 'normal_attack');

      await useTalentStore.getState().copyTemplate('default', 'other');

      expect(slotById(id, 'other').assignedType).toBe('combat');
      expect(slotById(id, 'other').action?.ruleId).toBe('normal_attack');
    });

    it('刪除配置時該配置的設定一併刪除，其他配置不動', async () => {
      const id = await addSlot(1, 'combat');
      await load();
      await useTalentStore.getState().installSlot(id, 'supply', 'other');

      await useTalentStore.getState().dropTemplate('other');

      expect(recordById(id).configs.other).toBeUndefined();
      expect(slotById(id).assignedType).toBe('combat');
    });
  });

  it('reset 清空持有資料', async () => {
    await addSlot(1);
    await load();

    useTalentStore.getState().reset();

    expect(useTalentStore.getState().records).toEqual([]);
    expect(useTalentStore.getState().slots).toEqual([]);
    expect(useTalentStore.getState().characterId).toBeNull();
  });
});

describe('舊角色遷移（`51-auto-talent.md` § 51.9）', () => {
  beforeEach(async () => {
    await db.talentSlots.clear();
    useTalentStore.setState({ characterId: null, records: [], slots: [] });
  });

  it('沒有天賦資料的舊角色，載入時直接拿到預設配置', async () => {
    await useTalentStore.getState().load(CHAR);
    expect(useTalentStore.getState().slots).toEqual([]);

    await useTalentStore.getState().grantStartingIfEmpty(CHAR);

    expect(useTalentStore.getState().slots).toHaveLength(STARTING_SLOT_COUNT);
  });

  it('已經有天賦資料的角色不會被重置', async () => {
    await db.talentSlots.add({ characterId: CHAR, tier: 3, configs: {} });

    await useTalentStore.getState().grantStartingIfEmpty(CHAR);

    // 早退時不重載 store，所以直接看 DB：原本那一格還在，沒被起始配置蓋掉
    const rows = await db.talentSlots.where('characterId').equals(CHAR).toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].tier).toBe(3);
  });
});
