import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { TownBlacksmith } from '../town/TownBlacksmith';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import { useGameStore } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { loadTemplateCache } from '../../systems/templateSync';
import { bagItemById } from '../../testing/bagFixtures';
import { ATTRIBUTE_NAMES_ZH } from '../../models/attributes';
import { CRAFTED_GEAR_SUFFIX } from '../../models/equipment';

/**
 * @vitest-environment jsdom
 */

/**
 * 配方名稱在畫面上可能出現兩次：配方標題，以及其他配方的「前置武器」需求。
 * 這裡只取配方標題。
 */
async function findRecipeTitle(name: string): Promise<HTMLElement> {
  const matches = await screen.findAllByText(name);
  const title = matches.find(el => el.closest('.shop-item-name'));
  if (!title) throw new Error(`找不到配方標題: ${name}`);
  return title;
}

/** 每張武器配方都指定共通池的追加傷害（§ 7S.6：未指定不可製作） */
function pickAllAbilities(type = 'bonus_damage') {
  for (const select of screen.queryAllByRole('combobox', { name: '隨機技能' })) {
    fireEvent.change(select, { target: { value: type } });
  }
}

/** 指定前置裝備（§ 6A.3「取用來源」）：開該配方卡片的挑選視窗，點第 index 件 */
async function pickPrereq(recipeName: string, index = 0) {
  const card = (await findRecipeTitle(recipeName)).closest('.shop-item') as HTMLElement;
  fireEvent.click(within(card).getByRole('button', { name: '選擇' }));
  const dialog = screen.getByRole('dialog', { name: '選擇前置裝備' });
  fireEvent.click(within(dialog).getAllByRole('radio')[index]);
}

/** 鋼心劍的配方是測試的固定對象；材料由 seed 決定，不寫死在測試裡（§ 6A.3 會重新分配） */
const RECIPE = EQUIPMENT_SEEDS.find(t => t.name === '鋼心劍')!;
/** 實例一律以 templateId 比對（§ 99.1 第 7 條）；製作品顯示名稱帶 `(鍛)` */
const tid = (name: string) => EQUIPMENT_SEEDS.find(t => t.name === name)!.id!;
const recipeBagFor = (name: string, amount: number) =>
  EQUIPMENT_SEEDS.find(t => t.name === name)!.craftMaterials!
    .map(m => bagItemById(m.itemId, amount));
const recipeBag = (amount: number) =>
  RECIPE.craftMaterials!.map(m => bagItemById(m.itemId, amount));

/**
 * 背包裡的一件裝備實例。**`templateId` 一律由 seed 反查**，不可寫死或填 0 ——
 * 前置武器判定已改成比對 `templateId`（§ 99.1 第 3 條），填 0 的 fixture
 * 會讓所有前置需求都不成立。名稱只是 fixture 的可讀性，不參與判定。
 */
function equipFixture(
  name: string,
  id: number,
  extra: Partial<Record<string, unknown>> = {},
) {
  const tmpl = EQUIPMENT_SEEDS.find(t => t.name === name)!;
  return {
    id,
    templateId: tmpl.id!,
    name: tmpl.name,
    type: tmpl.type,
    slot: tmpl.slot,
    isTwoHanded: tmpl.isTwoHanded,
    quality: 0,
    enhancement: 0,
    stability: tmpl.stability,
    affixes: [],
    ownerId: 1,
    equipped: false,
    ...extra,
  } as never;
}

describe('TownBlacksmith - Crafting', () => {
  beforeEach(async () => {
    resetTestDb();
    await loadTemplateCache();

    useGameStore.setState({
      character: {
        name: 'TestHero',
        className: 'knight',
        level: 30,
        exp: 0,
        expToNext: 5000,
        hp: 200,
        mp: 50,
        baseAttributes: { STR: 18, AGI: 14, VIT: 16, SPI: 10, INT: 10, CHA: 12 },
        bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
        gold: 500000,
        currentArea: 'neutral-town',
        currentZone: 'newbie-neutral',
        currentRegion: 'neutral-town',
        currentFloor: null,
        skills: [],
        areaEnteredAt: Date.now(),
        createdAt: Date.now(),
        userId: 1,
      },
      equippedGear: {},
      inventory: [],
      bagItems: recipeBag(10),
      personalStoredMaterials: [],
      personalStoredEquipment: [],
      storedMaterials: [],
      storedEquipment: [],
      craftQuests: [],
    });
  });

  // 強化已搬到背包（`35-inventory-constraints.md` § 35.5.5），鐵匠鋪只剩製作，沒有分頁
  /**
   * § 6A.8.8：素質需求要在製作前就看得到 —— 做得出來不等於穿得動，
   * 需求沒滿足時該件的四條詞綴全部凍結。未達標的屬性逐項標紅。
   */
  it('配方列出素質需求，未達標的屬性標紅', async () => {
    // 需求由 seed 決定，測試不寫死數字（§ 99.1 第 3 條：一律由 id／seed 反查）
    const armor = EQUIPMENT_SEEDS.find(
      t => t.acquireType === 'craft' && t.type === 'armor' && t.slot === 'chest' && t.requiredAttributes,
    )!;
    const [attr, need] = Object.entries(armor.requiredAttributes!)[0] as [string, number];
    const label = ATTRIBUTE_NAMES_ZH[attr as keyof typeof ATTRIBUTE_NAMES_ZH];

    const char = useGameStore.getState().character!;
    useGameStore.setState({
      character: { ...char, baseAttributes: { ...char.baseAttributes, [attr]: need - 1 } },
    });

    render(<TownBlacksmith />);
    fireEvent.click(await screen.findByText('胸甲'));

    const title = await findRecipeTitle(armor.name);
    const row = title.closest('.shop-item')!;
    const line = row.querySelector('.equip-detail-stat')!;
    expect(line.textContent).toContain(`素質需求`);
    expect(line.textContent).toContain(`${label} ${need}`);
    expect(line.className).toContain('equip-detail-unmet');
    expect(line.querySelector('.equip-detail-unmet-attr')!.textContent).toContain(`${label} ${need}`);
  });

  it('素質達標時不標紅', async () => {
    const armor = EQUIPMENT_SEEDS.find(
      t => t.acquireType === 'craft' && t.type === 'armor' && t.slot === 'chest' && t.requiredAttributes,
    )!;
    const char = useGameStore.getState().character!;
    const boosted = { ...char.baseAttributes };
    for (const [attr, need] of Object.entries(armor.requiredAttributes!)) {
      boosted[attr as keyof typeof boosted] = need as number;
    }
    useGameStore.setState({ character: { ...char, baseAttributes: boosted } });

    render(<TownBlacksmith />);
    fireEvent.click(await screen.findByText('胸甲'));

    const row = (await findRecipeTitle(armor.name)).closest('.shop-item')!;
    const line = row.querySelector('.equip-detail-stat')!;
    expect(line.className).not.toContain('equip-detail-unmet');
    expect(line.querySelector('.equip-detail-unmet-attr')).toBeNull();
  });

  it('shows recipe list', async () => {
    render(<TownBlacksmith />);
    expect(await findRecipeTitle('鋼心劍')).toBeDefined();
    expect(await findRecipeTitle('霜紋劍')).toBeDefined();
  });

  /** 每個有製作配方的防具部位都必須有分類按鈕，否則配方永遠沒有入口（§ 6A.7） */
  it('每個可製作的防具部位都有分類按鈕', async () => {
    const SLOT_LABELS: Record<string, string> = {
      helmet: '頭盔', chest: '胸甲', shirt: '上衣', cloak: '斗篷',
      gloves: '手套', boots: '鞋子', belt: '腰帶', necklace: '項鍊', ring1: '戒指',
    };
    const craftableSlots = new Set(
      EQUIPMENT_SEEDS
        .filter(t => t.type === 'armor' && t.acquireType === 'craft' && t.slot)
        .map(t => t.slot as string),
    );
    expect(craftableSlots.size).toBeGreaterThan(0);

    render(<TownBlacksmith />);
    for (const slot of craftableSlots) {
      expect(await screen.findByText(SLOT_LABELS[slot]), slot).toBeDefined();
    }
  });

  it('腰帶分類列出 T4／T5 製作配方（§ 6A.7）', async () => {
    render(<TownBlacksmith />);
    fireEvent.click(await screen.findByText('腰帶'));
    expect(await findRecipeTitle('銀扣腰帶')).toBeDefined();
    expect(await findRecipeTitle('力之腰帶')).toBeDefined();
  });

  it('shows recipe detail when selected', async () => {
    render(<TownBlacksmith />);
    fireEvent.click(await findRecipeTitle('鋼心劍'));
    pickAllAbilities();
    // 需求只有素材與前置，配方卡片不顯示金幣（§ 6A.3）
    for (const m of RECIPE.craftMaterials!) {
      expect(screen.getAllByText(`10/${m.amount}`).length).toBeGreaterThan(0);
    }
  });

  it('武器未指定隨機技能時製作鈕停用；指定後顯示最弱值效果（§ 7S.6）', async () => {
    render(<TownBlacksmith />);
    const row = (await findRecipeTitle('鋼心劍')).closest('.shop-item') as HTMLElement;
    fireEvent.click(row);
    const button = within(row).getByText('製作') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(row.querySelector('.bs-ability-row')!.classList.contains('lacking')).toBe(true);

    fireEvent.change(within(row).getByRole('combobox', { name: '隨機技能' }), { target: { value: 'bonus_damage' } });
    expect(button.disabled).toBe(false);
    expect(within(row).getByText('命中 5% 機率追加 5 傷害')).toBeDefined();
  });

  it('選單列出該組的技能，不分職業（§ 7S.6）', async () => {
    render(<TownBlacksmith />);
    const row = (await findRecipeTitle('鋼心劍')).closest('.shop-item') as HTMLElement;
    const select = within(row).getByRole('combobox', { name: '隨機技能' });
    expect(select.querySelectorAll('optgroup')).toHaveLength(0);
    expect(select.querySelectorAll('option')).toHaveLength(11);
    expect(within(select).getByText('追打傷害')).toBeDefined();
    expect(within(select).getByText('蓄勢')).toBeDefined();
  });

  it('crafts item successfully when materials available', async () => {
    render(<TownBlacksmith />);
    fireEvent.click(await findRecipeTitle('鋼心劍'));
    pickAllAbilities();
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    const state = useGameStore.getState();
    // 製作費依 seed 扣款（§ 6A.3）
    expect(state.character!.gold).toBe(500000 - RECIPE.craftGold!);
    expect(state.inventory.some(i => i.templateId === tid('鋼心劍'))).toBe(true);
    for (const m of RECIPE.craftMaterials!) {
      expect(state.bagItems.find(b => b.itemId === m.itemId)?.amount, String(m.itemId)).toBe(10 - m.amount);
    }
  });

  it('crafted item has correct stats', async () => {
    render(<TownBlacksmith />);
    fireEvent.click(await findRecipeTitle('鋼心劍'));
    pickAllAbilities();
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    const state = useGameStore.getState();
    const crafted = state.inventory.find(i => i.templateId === tid('鋼心劍'))!;
    // 素質對照 seed 而非寫死數字 —— 寫死會讓每次數值調整都要改測試，
    // 而這個測試要驗的是「製作出來的實例有正確繼承模板」，不是特定數值
    const template = EQUIPMENT_SEEDS.find(t => t.name === '鋼心劍')!;
    expect(crafted.smallMonsterDamage).toBe(template.smallMonsterDamage);
    expect(crafted.largeMonsterDamage).toBe(template.largeMonsterDamage);
    expect(crafted.extraAttack).toBe(template.extraAttack);
    expect(crafted.type).toBe('sword');
    expect(crafted.slot).toBe('rightHand');
    expect(crafted.quality).toBe(0);
    expect(crafted.enhancement).toBe(0);
    expect(crafted.stability).toBe(6);
    expect(Array.isArray(crafted.affixes)).toBe(true);
  });

  it('金幣不足製作費時製作鈕停用，金幣需求標為缺料（§ 6A.3）', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: RECIPE.craftGold! - 1 },
    });
    render(<TownBlacksmith />);
    const row = (await findRecipeTitle('鋼心劍')).closest('.shop-item') as HTMLElement;
    fireEvent.click(row);

    expect((within(row).getByText('製作') as HTMLButtonElement).disabled).toBe(true);
    const goldChip = within(row).getByText('金幣').closest('.bs-craft-mat')!;
    expect(goldChip.classList.contains('lacking')).toBe(true);
    expect(goldChip.textContent).toContain(`${(RECIPE.craftGold! - 1).toLocaleString()}/${RECIPE.craftGold!.toLocaleString()}`);
  });

  it('金幣不足時 store 拒絕製作且不扣素材', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: RECIPE.craftGold! - 1 },
    });
    const before = useGameStore.getState().bagItems;
    const result = await useGameStore.getState().craftEquipment(tid('鋼心劍'));

    expect(result).toEqual({ ok: false, message: '金幣不足' });
    const state = useGameStore.getState();
    expect(state.character!.gold).toBe(RECIPE.craftGold! - 1);
    expect(state.bagItems).toEqual(before);
    expect(state.inventory.some(i => i.templateId === tid('鋼心劍'))).toBe(false);
  });

  it('disables craft button when not enough materials', async () => {
    useGameStore.setState({
      bagItems: recipeBag(1),
    });
    render(<TownBlacksmith />);
    fireEvent.click(await findRecipeTitle('鋼心劍'));
    pickAllAbilities();

    const craftBtns = screen.getAllByText('製作');
    expect(craftBtns.every(btn => (btn as HTMLButtonElement).disabled)).toBe(true);
  });

  it('shows success message after crafting', async () => {
    render(<TownBlacksmith />);
    fireEvent.click(await findRecipeTitle('鋼心劍'));
    pickAllAbilities();
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    expect(screen.getByText(`製作成功！獲得 鋼心劍${CRAFTED_GEAR_SUFFIX}`)).toBeDefined();
  });

  it('製作品的安定值繼承自模板', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: 2000000 },
      bagItems: [
        ...recipeBagFor('碎星劍', 30),
      ],
      inventory: [
        equipFixture('鋼心劍', 9001),
      ],
    });
    render(<TownBlacksmith />);
    fireEvent.click((await screen.findAllByText('碎星劍'))[0]);
    pickAllAbilities();
    await pickPrereq('碎星劍');
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    await waitFor(() => {
      const state = useGameStore.getState();
      const crafted = state.inventory.find(i => i.templateId === tid('碎星劍'))!;
      // 安定值已統一（武器 6／副手 4），不再有頂級 = 0 的特例；對照模板而非寫死
      const template = EQUIPMENT_SEEDS.find(t => t.name === '碎星劍')!;
      expect(crafted.stability).toBe(template.stability);
    });
  });

  it('disables craft button when prerequisite weapon is missing', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: 2000000 },
      bagItems: [
        ...recipeBagFor('碎星劍', 30),
      ],
      inventory: [],
    });
    render(<TownBlacksmith />);
    fireEvent.click((await screen.findAllByText('碎星劍'))[0]);
    pickAllAbilities();

    const craftBtns = screen.getAllByText('製作');
    expect(craftBtns.every(btn => (btn as HTMLButtonElement).disabled)).toBe(true);
  });

  it('prerequisite weapon with enhancement/affixes can still be used as material', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: 2000000 },
      bagItems: [
        ...recipeBagFor('碎星劍', 30),
      ],
      inventory: [
        equipFixture('鋼心劍', 9002, { quality: 15, enhancement: 6, affixes: [{ id: 'atk1', tier: 2, value: 5 }] }),
      ],
    });
    render(<TownBlacksmith />);
    fireEvent.click((await screen.findAllByText('碎星劍'))[0]);
    pickAllAbilities();
    await pickPrereq('碎星劍');
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    await waitFor(() => {
      const state = useGameStore.getState();
      const crafted = state.inventory.find(i => i.templateId === tid('碎星劍'));
      expect(crafted).toBeDefined();
      expect(state.inventory.find(i => i.templateId === tid('霜紋劍'))).toBeUndefined();
    });
  });

  /**
   * § 99.1 第 3 條的回歸測試：判定的依據是 `templateId` 而不是名稱。
   * 名稱對、templateId 不對的實例（seed 換過 id 之後留在玩家 IndexedDB 的舊列）
   * 不可以被當成前置武器 —— 一旦採信，製作流程會刪掉一件不是配方要的裝備。
   */
  it('名稱相符但 templateId 不符的裝備不算前置武器', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: 2000000 },
      bagItems: [...recipeBagFor('碎星劍', 30)],
      inventory: [
        // 名字是「鋼心劍」，templateId 卻指向別的模板
        { ...equipFixture('鋼心劍', 9005) as object, templateId: 999999 } as never,
      ],
    });
    render(<TownBlacksmith />);
    fireEvent.click((await screen.findAllByText('碎星劍'))[0]);
    pickAllAbilities();

    const craftBtns = screen.getAllByText('製作');
    expect(craftBtns.every(btn => (btn as HTMLButtonElement).disabled)).toBe(true);
    // 那件同名裝備必須原封不動留著
    expect(useGameStore.getState().inventory).toHaveLength(1);
  });

  /**
   * 反向：templateId 相符時，即使實例上的名稱是舊名（裝備改名前存下的），
   * 仍然算數。這是改用 id 換來的好處，不是副作用。
   */
  it('templateId 相符時，實例名稱過期仍算前置武器', async () => {
    const prereqId = EQUIPMENT_SEEDS.find(t => t.name === '碎星劍')!.craftPrerequisiteWeapon!.templateId;
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: 2000000 },
      bagItems: [...recipeBagFor('碎星劍', 30)],
      inventory: [
        { ...equipFixture('鋼心劍', 9006) as object, templateId: prereqId, name: '鋼心劍（舊名）' } as never,
      ],
    });
    render(<TownBlacksmith />);
    fireEvent.click((await screen.findAllByText('碎星劍'))[0]);
    pickAllAbilities();
    await pickPrereq('碎星劍');
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    await waitFor(() => {
      const state = useGameStore.getState();
      expect(state.inventory.find(i => i.templateId === tid('碎星劍'))).toBeDefined();
      expect(state.inventory.find(i => i.id === 9006)).toBeUndefined();
    });
  });

  it('dual blade craft consumes prerequisite T4 dual blade', async () => {
    useGameStore.setState({
      character: { ...useGameStore.getState().character!, gold: 500000, className: 'thief' },
      bagItems: recipeBagFor('月牙雙刀', 10),
      inventory: [
        equipFixture('烈風連刃', 9003),
        equipFixture('烈風連刃', 9004),
      ],
    });
    render(<TownBlacksmith />);
    fireEvent.click(await screen.findByText('雙刀'));
    fireEvent.click((await screen.findAllByText('月牙雙刀'))[0]);
    pickAllAbilities();
    await pickPrereq('月牙雙刀');
    const craftBtns = screen.getAllByText('製作');
    const enabledBtn = craftBtns.find(btn => !(btn as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledBtn);

    await waitFor(() => {
      const state = useGameStore.getState();
      expect(state.inventory.find(i => i.templateId === tid('月牙雙刀'))).toBeDefined();
      expect(state.inventory.filter(i => i.templateId === tid('烈風連刃')).length).toBe(1);
    });
  });

  describe('取用倉庫（§ 6A.3「取用來源」）', () => {
    it('未指定前置裝備時製作鈕停用，指定後才可製作', async () => {
      useGameStore.setState({
        character: { ...useGameStore.getState().character!, gold: 2000000 },
        bagItems: recipeBagFor('碎星劍', 30),
        inventory: [equipFixture('鋼心劍', 9101)],
      });
      render(<TownBlacksmith />);
      fireEvent.click(await findRecipeTitle('碎星劍'));
      pickAllAbilities();
      const card = (await findRecipeTitle('碎星劍')).closest('.shop-item') as HTMLElement;
      const craftBtn = within(card).getByRole('button', { name: '製作' }) as HTMLButtonElement;
      expect(craftBtn.disabled).toBe(true);

      await pickPrereq('碎星劍');
      expect(craftBtn.disabled).toBe(false);
      expect(screen.queryByRole('dialog', { name: '選擇前置裝備' })).toBeNull();
    });

    it('挑選視窗列出背包與兩個倉庫的前置裝備，選帳號倉庫那件製作後從帳號倉庫消失', async () => {
      useGameStore.setState({
        character: { ...useGameStore.getState().character!, gold: 2000000 },
        bagItems: recipeBagFor('碎星劍', 30),
        inventory: [equipFixture('鋼心劍', 9101, { enhancement: 7 })],
        personalStoredEquipment: [equipFixture('鋼心劍', 9102, { inStorage: true, storageType: 'personal' })],
        storedEquipment: [equipFixture('鋼心劍', 9103, { inStorage: true, storageType: 'shared' })],
      });
      render(<TownBlacksmith />);
      fireEvent.click(await findRecipeTitle('碎星劍'));
      pickAllAbilities();
      const card = (await findRecipeTitle('碎星劍')).closest('.shop-item') as HTMLElement;
      fireEvent.click(within(card).getByRole('button', { name: '選擇' }));
      const dialog = screen.getByRole('dialog', { name: '選擇前置裝備' });
      const options = within(dialog).getAllByRole('radio');
      expect(options.map(o => o.textContent)).toEqual([
        expect.stringContaining('背包'), expect.stringContaining('個人倉庫'), expect.stringContaining('帳號倉庫'),
      ]);
      fireEvent.click(options[2]);
      expect(within(card).getByText('帳號倉庫')).toBeTruthy();
      fireEvent.click(within(card).getByRole('button', { name: '製作' }));

      await waitFor(() => {
        const state = useGameStore.getState();
        expect(state.inventory.find(i => i.templateId === tid('碎星劍'))).toBeDefined();
        expect(state.storedEquipment).toEqual([]);
        expect(state.inventory.map(i => i.id)).toContain(9101);
        expect(state.personalStoredEquipment.map(i => i.id)).toEqual([9102]);
      });
    });

    it('素材數量為三處合計，hover 顯示各處存量', async () => {
      const [first] = RECIPE.craftMaterials!;
      useGameStore.setState({
        bagItems: [bagItemById(first.itemId, 1)],
        personalStoredMaterials: [bagItemById(first.itemId, 2)],
        storedMaterials: [bagItemById(first.itemId, 10)],
      });
      render(<TownBlacksmith />);
      const card = (await findRecipeTitle('鋼心劍')).closest('.shop-item') as HTMLElement;
      const count = within(card).getByText(`13/${first.amount}`);
      fireEvent.mouseEnter(count.closest('.tooltip-trigger')!);

      expect(await screen.findByText('背包 1')).toBeTruthy();
      expect(screen.getByText('個人倉庫 2')).toBeTruthy();
      expect(screen.getByText('帳號倉庫 10')).toBeTruthy();
    });
  });

  /** 製作追蹤（`36-quest-system.md` § 36.13） */
  describe('製作追蹤', () => {
    it('加入追蹤後任務只存 templateId，按鈕改為取消追蹤', async () => {
      render(<TownBlacksmith />);
      fireEvent.click(await findRecipeTitle('鋼心劍'));
      pickAllAbilities();

      fireEvent.click(screen.getAllByText('製作追蹤')[0]);

      const quests = useGameStore.getState().craftQuests;
      expect(quests).toHaveLength(1);
      expect(quests[0].templateId).toBe(RECIPE.id);
      expect(await screen.findByText('取消追蹤')).toBeTruthy();
    });

    it('滿 3 個後製作追蹤按鈕全部 disabled（§ 36.13.2）', async () => {
      useGameStore.setState({
        craftQuests: [
          { id: 'craft-1', templateId: 1 },
          { id: 'craft-2', templateId: 2 },
          { id: 'craft-3', templateId: 3 },
        ],
      });
      render(<TownBlacksmith />);
      await findRecipeTitle('鋼心劍');

      const btns = screen.getAllByText('製作追蹤');
      expect(btns.every(b => (b as HTMLButtonElement).disabled)).toBe(true);
    });

    it('取消追蹤移除任務', async () => {
      useGameStore.setState({ craftQuests: [{ id: `craft-${RECIPE.id}`, templateId: RECIPE.id! }] });
      render(<TownBlacksmith />);
      await findRecipeTitle('鋼心劍');

      fireEvent.click(screen.getByText('取消追蹤'));

      expect(useGameStore.getState().craftQuests).toHaveLength(0);
    });

    it('製作成功後自動移除同配方的任務（§ 36.13.5）', async () => {
      useGameStore.setState({ craftQuests: [{ id: `craft-${RECIPE.id}`, templateId: RECIPE.id! }] });
      render(<TownBlacksmith />);
      fireEvent.click(await findRecipeTitle('鋼心劍'));
      pickAllAbilities();
      const enabledBtn = screen.getAllByText('製作').find(btn => !(btn as HTMLButtonElement).disabled)!;
      fireEvent.click(enabledBtn);

      await waitFor(() => {
        expect(useGameStore.getState().inventory.some(i => i.templateId === tid('鋼心劍'))).toBe(true);
      });
      expect(useGameStore.getState().craftQuests).toHaveLength(0);
    });

    it('沒加進追蹤就直接製作時不影響其他任務', async () => {
      useGameStore.setState({ craftQuests: [{ id: 'craft-999', templateId: 999 }] });
      render(<TownBlacksmith />);
      fireEvent.click(await findRecipeTitle('鋼心劍'));
      pickAllAbilities();
      const enabledBtn = screen.getAllByText('製作').find(btn => !(btn as HTMLButtonElement).disabled)!;
      fireEvent.click(enabledBtn);

      await waitFor(() => {
        expect(useGameStore.getState().inventory.some(i => i.templateId === tid('鋼心劍'))).toBe(true);
      });
      expect(useGameStore.getState().craftQuests).toEqual([{ id: 'craft-999', templateId: 999 }]);
    });
  });
});
