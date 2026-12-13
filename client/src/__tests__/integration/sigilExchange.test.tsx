// @vitest-environment jsdom
/**
 * 印記兌換（`46-sigil.md` § 46.13、`13-town.md` § 13.13.2）——
 * 判定函式、store 扣除與加入、不受理不扣、兌換分頁操作。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useGameStore } from '../../stores/gameStore';
import { resetTestDb } from '../../testing/testDb';
import { bagItemById } from '../../testing/bagFixtures';
import { getBagItemAmount } from '../../models/bagItem';
import {
  SIGIL_DEFINITIONS,
  SIGIL_EXCHANGE_FEE_COUNT,
  SIGIL_EXCHANGE_FEE_TYPES,
  SIGIL_EXCHANGE_INPUT_COUNT,
  SIGIL_EXCHANGE_TYPES,
  checkSigilExchange,
  getDefaultSigilExchangeFee,
  getSigilDefinition,
  type SigilType,
} from '../../models/sigil';
import { SigilMaster } from '../../components/town/SigilMaster';

vi.mock('../../components/GameIcon', () => ({
  GameIcon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`}>icon</span>,
}));

vi.mock('../../hooks/useEquipmentTemplates', () => ({
  useEquipmentTemplates: () => [],
}));

const id = (type: SigilType) => getSigilDefinition(type).itemId;
const amount = (type: SigilType) => getBagItemAmount(useGameStore.getState().bagItems, id(type));

function heldAll(n: number): Record<SigilType, number> {
  return Object.fromEntries(SIGIL_DEFINITIONS.map(d => [d.type, n])) as Record<SigilType, number>;
}

const character = () => ({
  name: 'T', className: 'knight', level: 60, exp: 0, expToNext: 1, hp: 1, maxHp: 1, mp: 1, maxMp: 1,
  baseAttributes: { STR: 1, AGI: 1, VIT: 1, SPI: 1, INT: 1, CHA: 1 },
  bonusAttributes: { STR: 0, AGI: 0, VIT: 0, SPI: 0, INT: 0, CHA: 0 },
  gold: 1234, currentArea: 'neutral-town', currentZone: 'newbie-neutral', currentRegion: 'neutral-town',
  currentFloor: null, skills: [], unspentAttributePoints: 0, areaEnteredAt: 0, createdAt: 0, userId: 1,
}) as never;

function setup(bag: [SigilType, number][]) {
  useGameStore.setState({
    character: character(),
    inventory: [],
    equippedGear: {},
    bagItems: bag.map(([type, n]) => bagItemById(id(type), n)),
  });
}

beforeEach(() => {
  resetTestDb();
});

describe('§ 46.13 兌換範圍', () => {
  it('可兌換七種（停用的刺針除外），精鍊與工藝只當手續費', () => {
    expect([...SIGIL_EXCHANGE_TYPES].sort()).toEqual(['add', 'chaos', 'corrupt', 'delete', 'enhance', 'recarve', 'seal']);
    expect([...SIGIL_EXCHANGE_FEE_TYPES].sort()).toEqual(['polish', 'temper']);
    expect(SIGIL_EXCHANGE_INPUT_COUNT).toBe(5);
    expect(SIGIL_EXCHANGE_FEE_COUNT).toBe(10);
  });
});

describe('checkSigilExchange', () => {
  const fee = { temper: 6, polish: 4 };

  it('混搭材料、含目標同種、手續費混合：受理並回傳合併的消耗', () => {
    const check = checkSigilExchange('chaos', { chaos: 1, delete: 2, seal: 2 }, fee, heldAll(99));
    expect(check).toEqual({ ok: true, target: 'chaos', quantity: 1, cost: { chaos: 1, delete: 2, seal: 2, temper: 6, polish: 4 } });
  });

  it('單一種手續費湊滿 10 也受理', () => {
    expect(checkSigilExchange('enhance', { seal: 5 }, { polish: 10 }, heldAll(99)).ok).toBe(true);
  });

  it('一次換 N 個：材料 5N、手續費 10N', () => {
    const check = checkSigilExchange('corrupt', { chaos: 30, seal: 30 }, { temper: 90, polish: 30 }, heldAll(99), 12);
    expect(check).toEqual({ ok: true, target: 'corrupt', quantity: 12, cost: { chaos: 30, seal: 30, temper: 90, polish: 30 } });
    expect(checkSigilExchange('corrupt', { seal: 10 }, { temper: 10 }, heldAll(99), 2))
      .toEqual({ ok: false, reason: '手續費需剛好 20 個（目前 10）' });
  });

  it.each([
    ['目標為精鍊', 'temper', { seal: 5 }, fee, 1, '不能兌換這種印記'],
    ['目標為工藝', 'polish', { seal: 5 }, fee, 1, '不能兌換這種印記'],
    ['目標為停用的刺針', 'sting', { seal: 5 }, fee, 1, '不能兌換這種印記'],
    ['材料含停用的刺針', 'chaos', { seal: 4, sting: 1 }, fee, 1, '材料不正確'],
    ['材料含精鍊', 'chaos', { seal: 4, temper: 1 }, fee, 1, '材料不正確'],
    ['手續費含稀有印記', 'chaos', { seal: 5 }, { temper: 9, chaos: 1 }, 1, '手續費不正確'],
    ['材料 4 個', 'chaos', { seal: 4 }, fee, 1, '材料需剛好 5 個（目前 4）'],
    ['材料 6 個', 'chaos', { seal: 6 }, fee, 1, '材料需剛好 5 個（目前 6）'],
    ['手續費 9 個', 'chaos', { seal: 5 }, { temper: 9 }, 1, '手續費需剛好 10 個（目前 9）'],
    ['數量 0', 'chaos', { seal: 5 }, fee, 0, '兌換數量不正確'],
    ['數量非整數', 'chaos', { seal: 5 }, fee, 1.5, '兌換數量不正確'],
    ['數量非數字', 'chaos', { seal: 5 }, fee, '1', '兌換數量不正確'],
  ])('%s：不受理', (_label, target, inputs, feeArg, quantity, reason) => {
    expect(checkSigilExchange(target, inputs, feeArg, heldAll(99), quantity)).toEqual({ ok: false, reason });
  });

  it('持有不足：寫出是哪一種', () => {
    const held = { ...heldAll(99), seal: 4 };
    expect(checkSigilExchange('chaos', { seal: 5 }, fee, held)).toEqual({ ok: false, reason: '封印印記不足' });
  });
});

describe('getDefaultSigilExchangeFee（§ 13.13.2）', () => {
  it('先填精鍊、不足再填工藝，合計 10 × 數量', () => {
    expect(getDefaultSigilExchangeFee({ temper: 1104, polish: 1092 })).toEqual({ temper: 10 });
    expect(getDefaultSigilExchangeFee({ temper: 6, polish: 40 })).toEqual({ temper: 6, polish: 4 });
    expect(getDefaultSigilExchangeFee({ temper: 25, polish: 40 }, 3)).toEqual({ temper: 25, polish: 5 });
  });

  it('兩者不足時全填', () => {
    expect(getDefaultSigilExchangeFee({ temper: 3, polish: 5 })).toEqual({ temper: 3, polish: 5 });
    expect(getDefaultSigilExchangeFee({})).toEqual({});
  });
});

describe('exchangeSigils（store）', () => {
  it('扣材料與手續費、加 1 個目標', async () => {
    setup([['seal', 3], ['delete', 2], ['temper', 8], ['polish', 15]]);
    const result = await useGameStore.getState().exchangeSigils('enhance', { seal: 3, delete: 2 }, { temper: 7, polish: 3 });

    expect(result.ok).toBe(true);
    expect([amount('seal'), amount('delete'), amount('temper'), amount('polish'), amount('enhance')]).toEqual([0, 0, 1, 12, 1]);
    expect(useGameStore.getState().character!.gold).toBe(1234);
  });

  it('一次換 12 個：扣 60 材料與 120 手續費、加 12 個', async () => {
    setup([['chaos', 60], ['temper', 130]]);
    const result = await useGameStore.getState().exchangeSigils('delete', { chaos: 60 }, { temper: 120 }, 12);
    expect(result).toEqual({ ok: true, message: '兌換成功，獲得 刪除印記 ×12', name: '刪除印記' });
    expect([amount('chaos'), amount('temper'), amount('delete')]).toEqual([0, 10, 12]);
  });

  it('材料含目標同種：淨減 4 個', async () => {
    setup([['chaos', 5], ['temper', 10]]);
    await useGameStore.getState().exchangeSigils('chaos', { chaos: 5 }, { temper: 10 });
    expect([amount('chaos'), amount('temper')]).toEqual([1, 0]);
  });

  it('持有不足：不受理、不扣任何印記', async () => {
    setup([['seal', 5], ['temper', 6], ['polish', 3]]);
    const result = await useGameStore.getState().exchangeSigils('chaos', { seal: 5 }, { temper: 6, polish: 4 });

    expect(result).toEqual({ ok: false, message: '工藝印記不足' });
    expect([amount('seal'), amount('temper'), amount('polish'), amount('chaos')]).toEqual([5, 6, 3, 0]);
  });
});

describe('兌換分頁', () => {
  const plus = (name: string) => fireEvent.click(screen.getByRole('button', { name: `增加${name}` }));
  const exchangeBtn = () => screen.getByRole('button', { name: '兌換' }) as HTMLButtonElement;

  function openTab() {
    render(<SigilMaster />);
    fireEvent.click(screen.getByRole('button', { name: '兌換印記' }));
  }

  it('預設在「使用印記」分頁', () => {
    setup([]);
    render(<SigilMaster />);
    expect(screen.getByRole('button', { name: '使用印記' }).className).toContain('active');
    expect(screen.queryByRole('button', { name: '兌換' })).toBeNull();
  });

  const feeAmount = (type: SigilType) =>
    screen.getByTestId(`sigil-exchange-row-${type}`).querySelector('.sigil-exchange-amount')!.textContent;

  it('手續費預設填好；湊滿材料後兌換：背包更新、材料清零、手續費重新填好', async () => {
    setup([['seal', 5], ['temper', 14], ['polish', 40]]);
    openTab();
    fireEvent.click(screen.getByRole('button', { name: /^突破印記/ }));
    expect(screen.getByText('手續費（已選 10 / 10）')).toBeTruthy();
    expect([feeAmount('temper'), feeAmount('polish')]).toEqual(['10', '0']);
    expect(screen.getByText('材料需剛好 5 個（目前 0）')).toBeTruthy();

    for (let i = 0; i < 5; i++) plus('封印印記');
    expect(exchangeBtn().disabled).toBe(false);
    fireEvent.click(exchangeBtn());

    await waitFor(() => expect(screen.getByText('兌換成功，獲得 突破印記 ×1')).toBeTruthy());
    expect([amount('seal'), amount('temper'), amount('polish'), amount('enhance')]).toEqual([0, 4, 40, 1]);
    expect(screen.getByText('材料（已選 0 / 5）')).toBeTruthy();
    // 剩精鍊 4：先填 4、工藝補 6
    expect([feeAmount('temper'), feeAmount('polish')]).toEqual(['4', '6']);
  });

  it('手續費 ±10 夾在 0 與上限之間，填滿補到合計 10，按鈕有 tooltip', () => {
    setup([['temper', 70], ['polish', 3]]);
    openTab();
    const btn = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

    fireEvent.click(btn('減少 10 個精鍊印記'));
    expect(feeAmount('temper')).toBe('0');
    fireEvent.click(btn('用工藝印記填滿'));
    expect(feeAmount('polish')).toBe('3'); // 持有只有 3
    fireEvent.click(btn('用精鍊印記填滿'));
    expect([feeAmount('temper'), feeAmount('polish')]).toEqual(['7', '3']);
    expect(btn('增加 10 個精鍊印記').disabled).toBe(true);

    fireEvent.click(btn('減少 10 個精鍊印記'));
    expect(feeAmount('temper')).toBe('0');
    expect(btn('減少 10 個精鍊印記').disabled).toBe(true);

    expect(btn('用精鍊印記填滿').title).toBe('用精鍊印記補到合計 10 個');
    expect(btn('增加 10 個精鍊印記').title).toBe('精鍊印記 +10');
  });

  it('材料區也有 ±10 與填滿，填滿補到合計 5 × 數量', () => {
    setup([['seal', 9], ['temper', 30]]);
    openTab();
    fireEvent.click(screen.getByRole('button', { name: '用封印印記填滿' }));
    expect(screen.getByText('材料（已選 5 / 5）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '減少 10 個封印印記' }));
    expect(screen.getByText('材料（已選 0 / 5）')).toBeTruthy();
  });

  it('兌換數量：最多依持有計算，改數量時材料與手續費的合計跟著倍增、手續費重新填好', async () => {
    setup([['seal', 9], ['chaos', 6], ['temper', 25], ['polish', 3]]);
    openTab();
    const qty = () => screen.getByTestId('sigil-exchange-quantity').textContent;
    expect(screen.getByText('兌換數量（最多 2）')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '兌換數量最大' }));
    expect(qty()).toBe('2');
    expect((screen.getByRole('button', { name: '兌換數量增加' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('手續費（已選 20 / 20）')).toBeTruthy();
    expect(screen.getByText('材料（已選 0 / 10）')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '用封印印記填滿' }));
    fireEvent.click(screen.getByRole('button', { name: '用混沌印記填滿' }));
    fireEvent.click(screen.getByRole('button', { name: /^突破印記/ }));
    fireEvent.click(screen.getByRole('button', { name: '兌換' }));
    await waitFor(() => expect(screen.getByText('兌換成功，獲得 突破印記 ×2')).toBeTruthy());
    expect([amount('seal'), amount('chaos'), amount('temper'), amount('enhance')]).toEqual([0, 5, 5, 2]);
  });

  it('＋ 在持有用完或合計已滿時停用', () => {
    setup([['seal', 2], ['delete', 9], ['temper', 10]]);
    openTab();
    plus('封印印記');
    plus('封印印記');
    expect((screen.getByRole('button', { name: '增加封印印記' }) as HTMLButtonElement).disabled).toBe(true);

    for (let i = 0; i < 3; i++) plus('刪除印記');
    expect((screen.getByRole('button', { name: '增加刪除印記' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('目標選單沒有精鍊與工藝', () => {
    setup([]);
    openTab();
    const targets = screen.getAllByRole('button').filter(b => b.className.includes('sigil-choice'));
    expect(targets.map(b => b.textContent?.replace(/×\d+$/, ''))).toEqual(
      SIGIL_EXCHANGE_TYPES.map(t => getSigilDefinition(t).name),
    );
  });
});
