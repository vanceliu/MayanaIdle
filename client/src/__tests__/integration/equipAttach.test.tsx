// @vitest-environment jsdom
/**
 * 裝備附著（`06-equipment-acquire.md` § 6A.3.2、`13-town.md` § 13.5）——
 * store 扣附著費、材料銷毀、詞綴原樣補進目標空洞；目標在身上也可以；材料可取自倉庫；不受理時什麼都不動；
 * 鐵匠鋪分頁：材料只列可用的、倉庫分頁、確認訊息。
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TownBlacksmith } from '../../components/town/TownBlacksmith';
import { useGameStore } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { loadTemplateCache, resolveEquipment } from '../../systems/templateSync';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import type { EquipmentInstance } from '../../models/equipment';
import type { Affix } from '../../models/affix';
import { EQUIP_ATTACH_BLOCK_TEXT, EQUIP_ATTACH_GOLD_COST } from '../../models/equipAttach';

const START_GOLD = EQUIP_ATTACH_GOLD_COST * 5;

vi.mock('../../components/GameIcon', () => ({
  GameIcon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`}>icon</span>,
}));

const GLOVES = EQUIPMENT_SEEDS.find(t => t.slot === 'gloves' && t.tier === 5)!;
const BOOTS = EQUIPMENT_SEEDS.find(t => t.slot === 'boots' && t.tier === 5)!;

const OWN: Affix = { type: 'max_hp', tier: 2, value: 30 };
const MATERIAL_AFFIXES: Affix[] = [
  { type: 'max_hp', tier: 5, value: 60 },
  { type: 'crit_rate', tier: 6, value: 13 },
  { type: 'attack_speed', tier: 4, value: 2.5 },
  { type: 'bonus_attribute', tier: 0, value: 1, attribute: 'AGI' },
];

const character = (gold: number) => ({
  name: 'T', className: 'knight', level: 60, exp: 0, expToNext: 1, hp: 1, maxHp: 1, mp: 1, maxMp: 1,
  baseAttributes: { STR: 1, AGI: 1, VIT: 1, SPI: 1, INT: 1, CHA: 1 },
  bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
  gold, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
  currentFloor: null, skills: [], unspentAttributePoints: 0, areaEnteredAt: 0, createdAt: 0, userId: 1, id: 1,
}) as never;

function gear(id: number, affixes: Affix[], template = GLOVES, over: Partial<EquipmentInstance> = {}): EquipmentInstance {
  return resolveEquipment({
    id, templateId: template.id!, name: template.name, type: template.type, slot: template.slot,
    isTwoHanded: template.isTwoHanded, quality: 0, enhancement: 0, affixes, affixSlots: 4,
    ownerId: 1, equipped: false, ...over,
  } as EquipmentInstance);
}

const state = () => useGameStore.getState();
const attach = (targetId: number, materialId: number) =>
  state().attachEquipment(targetId, materialId) as { ok: boolean; message: string };

beforeEach(async () => {
  resetTestDb();
  await loadTemplateCache();
});

describe('裝備附著（store）', () => {
  it('材料銷毀、扣附著費、補進一條目標沒有的詞綴（Tier 與數值不變）', () => {
    useGameStore.setState({
      character: character(START_GOLD), equippedGear: {}, bagItems: [],
      inventory: [gear(1, [OWN]), gear(2, MATERIAL_AFFIXES)],
    });
    const res = attach(1, 2);
    expect(res.ok).toBe(true);
    expect(state().character!.gold).toBe(START_GOLD - EQUIP_ATTACH_GOLD_COST);
    expect(state().inventory.map(i => i.id)).toEqual([1]);
    // 目標 3 個空洞、材料可抽 3 條（扣掉已有的最大 HP）→ 全部補上
    const [own, ...added] = state().inventory[0].affixes;
    expect(own).toEqual(OWN);
    expect(added).toHaveLength(3);
    for (const a of added) expect(MATERIAL_AFFIXES.slice(1)).toContainEqual(a);
    expect(res.message).toContain('已銷毀');
  });

  it('材料可取自個人倉庫與帳號倉庫，用掉後從該倉庫移除', () => {
    for (const key of ['personalStoredEquipment', 'storedEquipment'] as const) {
      useGameStore.setState({
        character: character(START_GOLD), equippedGear: {}, bagItems: [],
        inventory: [gear(1, [OWN])], personalStoredEquipment: [], storedEquipment: [],
        [key]: [gear(2, MATERIAL_AFFIXES, GLOVES, { inStorage: true })],
      });
      expect(attach(1, 2).ok, key).toBe(true);
      expect(state()[key], key).toEqual([]);
      expect(state().inventory[0].affixes, key).toHaveLength(4);
    }
  });

  it('目標在身上也可以；身上的裝備不能當材料', () => {
    const worn = gear(1, [OWN], GLOVES, { equipped: true });
    useGameStore.setState({
      character: character(START_GOLD), bagItems: [],
      equippedGear: { gloves: worn }, inventory: [gear(2, MATERIAL_AFFIXES)],
    });
    expect(attach(1, 2).ok).toBe(true);
    expect(state().equippedGear.gloves!.affixes).toHaveLength(4);
    expect(state().inventory).toEqual([]);

    useGameStore.setState({
      character: character(START_GOLD), bagItems: [],
      equippedGear: { gloves: gear(2, MATERIAL_AFFIXES, GLOVES, { equipped: true }) }, inventory: [gear(1, [OWN])],
    });
    expect(attach(1, 2)).toEqual({ ok: false, message: '沒有材料裝備' });
  });

  it.each([
    ['金幣不足', 999, gear(2, MATERIAL_AFFIXES), '金幣不足'],
    ['不同部位', START_GOLD, gear(2, MATERIAL_AFFIXES, BOOTS), EQUIP_ATTACH_BLOCK_TEXT.notSameClass],
    ['材料只有 3 條', START_GOLD, gear(2, MATERIAL_AFFIXES.slice(0, 3)), EQUIP_ATTACH_BLOCK_TEXT.materialAffixCount],
    ['材料腐化', START_GOLD, gear(2, MATERIAL_AFFIXES, GLOVES, { isCorrupted: true }), EQUIP_ATTACH_BLOCK_TEXT.corrupted],
  ])('%s：不受理、不扣金幣、材料與目標不變', (_label, gold, material, message) => {
    useGameStore.setState({ character: character(gold), equippedGear: {}, bagItems: [], inventory: [gear(1, [OWN]), material] });
    expect(attach(1, 2)).toEqual({ ok: false, message });
    expect(state().character!.gold).toBe(gold);
    expect(state().inventory.map(i => i.id)).toEqual([1, 2]);
    expect(state().inventory[0].affixes).toEqual([OWN]);
  });
});

describe('鐵匠鋪「裝備附著」分頁', () => {
  afterEach(() => vi.restoreAllMocks());

  function open(over: Record<string, unknown>) {
    useGameStore.setState({
      character: character(START_GOLD), equippedGear: {}, bagItems: [], craftQuests: [], abilityCrystals: [],
      personalStoredMaterials: [], personalStoredEquipment: [], storedMaterials: [], storedEquipment: [],
      ...over,
    });
    render(<TownBlacksmith />);
    fireEvent.click(screen.getByRole('button', { name: '裝備附著' }));
  }
  const applyBtn = () => screen.getByRole('button', { name: '附著' }) as HTMLButtonElement;
  const sourceTab = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}（`) });

  it('材料只列這個目標能用的，分頁標出可用件數', () => {
    open({
      inventory: [gear(1, [OWN]), gear(2, MATERIAL_AFFIXES), gear(3, MATERIAL_AFFIXES, BOOTS), gear(4, MATERIAL_AFFIXES.slice(0, 3))],
      storedEquipment: [gear(5, MATERIAL_AFFIXES, GLOVES, { inStorage: true })],
    });
    expect(sourceTab('背包').textContent).toBe('背包（1）');
    expect(sourceTab('帳號倉庫').textContent).toBe('帳號倉庫（1）');
    expect(screen.getAllByRole('button', { name: /^材料 / }).map(b => b.getAttribute('aria-label'))).toEqual([`材料 ${GLOVES.name}`]);
    expect(applyBtn().disabled).toBe(true);
  });

  it('選帳號倉庫的材料、確認後附著：預覽標出已有的詞綴，倉庫的材料移除', async () => {
    open({ inventory: [gear(1, [OWN])], storedEquipment: [gear(5, MATERIAL_AFFIXES, GLOVES, { inStorage: true })] });
    fireEvent.click(sourceTab('帳號倉庫'));
    fireEvent.click(screen.getByRole('button', { name: `材料 ${GLOVES.name}` }));
    expect(screen.getByTestId('attach-candidates').textContent).toContain('（已有）');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(applyBtn());
    expect(confirm.mock.calls[0][0]).toContain('（帳號倉庫）');
    expect(confirm.mock.calls[0][0]).toContain('從以下 3 條隨機抽 3 條');
    await waitFor(() => expect(state().storedEquipment).toEqual([]));
    expect(state().inventory[0].affixes).toHaveLength(4);
    expect(state().character!.gold).toBe(START_GOLD - EQUIP_ATTACH_GOLD_COST);
  });

  it('確認訊息按取消：不附著、不扣金幣', () => {
    open({ inventory: [gear(1, [OWN]), gear(2, MATERIAL_AFFIXES)] });
    fireEvent.click(screen.getByRole('button', { name: `材料 ${GLOVES.name}` }));
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(applyBtn());
    expect(state().inventory.map(i => i.id)).toEqual([1, 2]);
    expect(state().character!.gold).toBe(START_GOLD);
  });
});
