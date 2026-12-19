/**
 * 武器與臂甲的職業限制（`06-equipment.md` § 6.5、§ 6.6）：單手法杖 T6 以下全職業可用、T7 限法系；妖精的臂甲只能搭雙刀，盜賊的臂甲不能搭遠程武器，換上不符的武器時自動卸下臂甲。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { repo, resetTestDb } from '../../testing/testDb';
import { useGameStore } from '../gameStore';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import type { Character, ClassName } from '../../models/character';
import type { EquipmentInstance, EquipmentTemplate } from '../../models/equipment';

let nextId = 1;
function instanceOf(name: string): EquipmentInstance {
  const t = EQUIPMENT_SEEDS.find(e => e.name === name)! as EquipmentTemplate;
  return { ...t, id: nextId++, templateId: t.id!, ownerId: 1, equipped: false, quality: 0, enhancement: 0, affixes: [] } as unknown as EquipmentInstance;
}

function setup(className: ClassName, inventory: EquipmentInstance[]) {
  const character = {
    id: 1, userId: 1, name: '測試', className, level: 70, exp: 0, expToNext: 100, hp: 100, mp: 100,
    baseAttributes: { STR: 30, AGI: 30, VIT: 30, SPI: 30, INT: 30, CHA: 10 },
    bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
    gold: 0, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town', currentFloor: null,
    skills: [], areaEnteredAt: 0, createdAt: 0,
  } as Character;
  useGameStore.setState({ character, inventory, equippedGear: {}, bagItems: [], activeEffects: [], combatLogs: [] } as never);
}
const equip = (item: EquipmentInstance) => useGameStore.getState().equipItem(item);
const gear = () => useGameStore.getState().equippedGear;

beforeEach(() => resetTestDb());

describe('單手法杖 T6 以下全職業可用，T7 限法系', () => {
  it('騎士、妖精、盜賊能裝 T6 單手法杖、不能裝 T7；雙手法杖維持職業限制', () => {
    for (const cls of ['knight', 'elf', 'thief'] as const) {
      const staff = instanceOf('秘紋權杖');
      const t7 = instanceOf('創世權杖');
      const twoHand = instanceOf('永恆長杖');
      setup(cls, [staff, t7, twoHand]);
      equip(staff);
      expect(gear().rightHand?.id, cls).toBe(staff.id);
      equip(t7);
      expect(gear().rightHand?.id, cls).toBe(staff.id);
      equip(twoHand);
      expect(gear().rightHand?.id, cls).toBe(staff.id);
    }
  });

  it('元素師、牧師能裝 T7 單手法杖', () => {
    for (const cls of ['elementalist', 'priest'] as const) {
      const t7 = instanceOf('創世權杖');
      setup(cls, [t7]);
      equip(t7);
      expect(gear().rightHand?.id, cls).toBe(t7.id);
    }
  });
});

describe('妖精的臂甲只能搭雙刀', () => {
  it('持雙刀可裝臂甲；之後換弓會自動卸下臂甲', () => {
    const blades = instanceOf('疾風雙刀');
    const guard = instanceOf('皮革護腕');
    const bow = instanceOf('獵人短弓');
    setup('elf', [blades, guard, bow]);
    equip(blades);
    equip(guard);
    expect(gear().leftHand?.id).toBe(guard.id);
    equip(bow);
    expect(gear().rightHand?.id).toBe(bow.id);
    expect(gear().leftHand).toBeNull();
    expect(useGameStore.getState().inventory.map(i => i.id)).toContain(guard.id);
    expect(useGameStore.getState().combatLogs.at(-1)?.text).toBe('已卸下 皮革護腕：妖精須手持雙刀才能裝備臂甲');
  });

  it('持弓時裝不上臂甲', () => {
    const guard = instanceOf('皮革護腕');
    const bow = instanceOf('獵人短弓');
    setup('elf', [guard, bow]);
    equip(bow);
    equip(guard);
    expect(gear().leftHand).toBeUndefined();
    expect(useGameStore.getState().combatLogs.at(-1)?.text).toContain('妖精須手持雙刀才能裝備臂甲');
  });

});

describe('盜賊的臂甲不能搭遠程武器', () => {
  it('持弓時裝不上臂甲', () => {
    const guard = instanceOf('皮革護腕');
    const bow = instanceOf('獵人短弓');
    setup('thief', [guard, bow]);
    equip(bow);
    equip(guard);
    expect(gear().leftHand).toBeUndefined();
    expect(useGameStore.getState().combatLogs.at(-1)?.text).toContain('盜賊手持遠程武器時不能裝備臂甲');
  });

  it('持雙刀可裝臂甲；之後換弓會自動卸下臂甲', () => {
    const blades = instanceOf('疾風雙刀');
    const guard = instanceOf('皮革護腕');
    const bow = instanceOf('獵人短弓');
    setup('thief', [blades, guard, bow]);
    equip(blades);
    equip(guard);
    expect(gear().leftHand?.id).toBe(guard.id);
    equip(bow);
    expect(gear().rightHand?.id).toBe(bow.id);
    expect(gear().leftHand).toBeNull();
    expect(useGameStore.getState().inventory.map(i => i.id)).toContain(guard.id);
    expect(useGameStore.getState().combatLogs.at(-1)?.text).toBe('已卸下 皮革護腕：盜賊手持遠程武器時不能裝備臂甲');
  });

  it('戴著臂甲換鋼爪照常，不卸臂甲', () => {
    const blades = instanceOf('疾風雙刀');
    const guard = instanceOf('皮革護腕');
    const claw = EQUIPMENT_SEEDS.find(e => e.type === 'claw')!;
    const clawItem = instanceOf(claw.name);
    setup('thief', [blades, guard, clawItem]);
    equip(blades);
    equip(guard);
    equip(clawItem);
    expect(gear().rightHand?.id).toBe(clawItem.id);
    expect(gear().leftHand?.id).toBe(guard.id);
  });
});

describe('進入遊戲時修正不符的臂甲搭配', () => {
  it('存檔裡盜賊「弓＋臂甲」：載入時卸下臂甲並提示', async () => {
    await useGameStore.getState().initUser();
    await useGameStore.getState().createCharacter('弓賊', 'thief', { STR: 0, AGI: 4, VIT: 0, SPI: 0, INT: 0, CHA: 0 });
    useGameStore.getState().stopPersistentLoop();
    const charId = useGameStore.getState().character!.id!;
    const add = (name: string, slot: 'rightHand' | 'leftHand') => {
      const t = EQUIPMENT_SEEDS.find(e => e.name === name)!;
      return repo.addEquipment({ templateId: t.id!, name: t.name, type: t.type, slot, quality: 0, enhancement: 0, affixes: [], ownerId: charId, equipped: true } as Partial<EquipmentInstance>);
    };
    await add('獵人短弓', 'rightHand');
    const guardId = await add('皮革護腕', 'leftHand');

    await useGameStore.getState().selectCharacter(charId);
    useGameStore.getState().stopPersistentLoop();

    expect(gear().rightHand?.name).toBe('獵人短弓');
    expect(gear().leftHand).toBeNull();
    expect(useGameStore.getState().inventory.map(i => i.id)).toContain(guardId);
    expect((await repo.listEquipmentByOwner(charId)).find(e => e.id === guardId)?.equipped).toBe(false);
    expect(useGameStore.getState().combatLogs.at(-1)?.text).toBe('已卸下 皮革護腕：盜賊手持遠程武器時不能裝備臂甲');
  });
});
