import { useState } from 'react';
import { useGameStore, type SigilApplyResult } from '../../stores/gameStore';
import { SLOT_NAMES, SLOT_ORDER, type EquipmentInstance, type EquipSlot } from '../../models/equipment';
import {
  DEFAULT_MAX_AFFIX_TIER,
  AFFIX_SOCKETS,
  getAffixSockets,
  countSocketedAffixes,
  isSpecialAffixType,
  isMaxRollAffix,
  isTierlessAffixType,
  formatAffixName,
  formatAffixValue,
  formatAffixDescription,
  formatAffixBound,
  getAffixTierRange,
  getAffixCategoryOf,
  getAffixCategoryName,
  getAffixPoolForSlot,
  isAffixInPool,
  formatAffixTierSpan,
  SHOP_MAX_AFFIX_TIER,
  SPECIAL_AFFIX_DEFINITIONS,
  type Affix,
  type AffixCategory,
} from '../../models/affix';
import {
  POLISH_SIGIL_GOLD_COST,
  POLISH_SIGIL_QUALITY_MAX,
  SEAL_SIGIL_SUCCESS_RATE,
  SIGIL_DEFINITIONS,
  SIGIL_PANEL_ORDER,
  DEFAULT_PANEL_SIGIL,
  canUseSigil,
  CRAFTED_GEAR_SIGIL_REASON, UNIQUE_CRAFTED_GEAR_SIGIL_REASON, MIMIC_GEAR_SIGIL_REASON, CORRUPTED_GEAR_SIGIL_REASON,
  getDeletableAffixIndexes,
  getEnhanceSigilRate,
  getSigilDefinition,
  getUpgradeSigilFor,
  isShopGear,
  CHAOS_SIGIL_MAX_TIER,
  CHAOS_SIGIL_BONUS_TIER,
  CHAOS_SIGIL_T6_RATE,
  CHAOS_SIGIL_T6_MIN_LEVEL,
  STING_SPECIAL_REPLACEMENT_TIER,
  type SigilType,
} from '../../models/sigil';
import { getBagItemAmount } from '../../models/bagItem';
import { getEquipIcon } from '../../models/iconMap';
import { getEquipmentInstanceTierColor } from '../../models/equipmentTier';
import { GameIcon } from '../GameIcon';
import { useEquipmentTemplates } from '../../hooks/useEquipmentTemplates';
import { useOneShotFx, FX_DURATION_MS } from './useOneShotFx';
import { sigilDisplay } from './sigilDisplay';
import { SigilExchange } from './SigilExchange';
import { GearName } from '../common/GearName';

type Entry = { item: EquipmentInstance; source: 'equipped' | 'bag'; slot?: EquipSlot };
/** 面板頂端分頁（`13-town.md` § 13.13.1） */
type SigilTab = 'use' | 'exchange';

/**
 * 印記演出的總長度（`48-vfx.md` § 48.5）。
 * 最長的一段是突破的浮字：stagger 0.32s + 1.1s。
 */
export const SIGIL_FX_DURATION_MS = FX_DURATION_MS;

/** 詞綴 Tier 色階（`34-ui-guidelines.md` § 34.2）。突破的爆閃走新 Tier 的顏色 */
const TIER_COLOR: Record<number, string> = {
  1: '#6B7280', 2: '#9CA3AF', 3: '#4ADE80', 4: '#FACC15', 5: '#FB923C', 6: '#EF4444', 7: '#A855F7',
};

/** 必定生效的印記各自的掃光色（§ 48.5）。突破不在此列，它走 Tier 色 */
const SWEEP_COLOR: Partial<Record<SigilType, string>> = {
  temper: 'var(--accent-info)',
  recarve: 'var(--accent-info)',
  sting: 'var(--accent-primary)',
  chaos: 'var(--accent-primary)',
  polish: 'var(--accent-gold)',
  add: 'var(--accent-info)',
  seal: 'var(--accent-primary)',
};

/** 不可逆、使用前跳確認的印記；選單上加 ⚠ */
const IRREVERSIBLE_SIGILS: ReadonlySet<SigilType> = new Set(['enhance', 'seal', 'delete', 'corrupt']);

type SigilFxMode = 'sweep' | 'chaos' | 'polish' | 'break-ok' | 'break-fail';

interface SigilFx {
  mode: SigilFxMode;
  /** 演在哪一條詞綴。`polish`／`chaos` 不指定單條 */
  affixIndex?: number;
  color?: string;
  /** 突破的浮字：成功 `T6`、失敗 `T1` */
  label?: string;
}

/** 詞綴列 tooltip（§ 13.13.1）：說明的數值與列上一致（不吃品質）；不能選時下一行接原因 */
function affixRowTitle(affix: Affix, reason?: string): string {
  const description = formatAffixDescription(affix);
  return reason ? `${description}\n${reason}` : description;
}

/** 名稱與 Tier。名稱走 `formatAffixName`，無 Tier 的（特殊、額外屬性）不接 T 標 */
function affixLabel(affix: Affix): string {
  const name = formatAffixName(affix);
  return isTierlessAffixType(affix.type) ? name : `${name} T${affix.tier}`;
}

/** § 13.13.1 Tier 區間位置條：左右端為該 Tier 上下限，填色 = 未吃品質的數值在區間中的位置 */
function renderTierRangeBar(affix: Affix, category: AffixCategory) {
  const range = getAffixTierRange(affix, category);
  if (!range) return null;
  const ratio = range.max === range.min ? 1 : (affix.value - range.min) / (range.max - range.min);
  const percent = Math.round(Math.min(100, Math.max(0, ratio * 100)) * 10) / 10;
  return (
    <span className={`sigil-range-bar tier-${affix.tier}`}>
      <span className="sigil-range-bound">{formatAffixBound(affix.type, range.min)}</span>
      <span className="sigil-range-track">
        <span className="sigil-range-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="sigil-range-bound">{formatAffixBound(affix.type, range.max)}</span>
    </span>
  );
}

export function SigilMaster() {
  const char = useGameStore(s => s.character);
  const equippedGear = useGameStore(s => s.equippedGear);
  const inventory = useGameStore(s => s.inventory);
  const bagItems = useGameStore(s => s.bagItems);
  const allTemplates = useEquipmentTemplates();

  const [tab, setTab] = useState<SigilTab>('use');
  /** 選裝備 → 選詞綴 → 選印記 → 右下角一顆按鈕執行（`13-town.md` § 13.13） */
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [affixIndex, setAffixIndex] = useState<number | null>(null);
  const [sigilType, setSigilType] = useState<SigilType>(DEFAULT_PANEL_SIGIL);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const { fx, play: playFx } = useOneShotFx<SigilFx>();

  if (!char) return null;

  const sigilCounts = Object.fromEntries(
    SIGIL_DEFINITIONS.map(d => [d.type, getBagItemAmount(bagItems, d.itemId)]),
  ) as Record<SigilType, number>;

  // 身上與背包是同一份清單，只是分兩組顯示 —— 印記兩邊都能用（§ 46.9）
  const equippedEntries: Entry[] = SLOT_ORDER
    .map(slot => ({ slot, item: equippedGear[slot] }))
    .filter((e): e is { slot: EquipSlot; item: EquipmentInstance } => e.item != null)
    .map(e => ({ item: e.item, source: 'equipped' as const, slot: e.slot }));
  const bagEntries: Entry[] = inventory.map(item => ({ item, source: 'bag' as const }));
  const allEntries = [...equippedEntries, ...bagEntries];

  // 選中的裝備可能被別處換掉（換裝、賣掉），失效就退回第一件
  const entry = allEntries.find(e => e.item.id === selectedItemId) ?? allEntries[0];
  const item = entry?.item;
  /** § 7.5 選中裝備的詞綴分類 */
  const category = item ? getAffixCategoryOf(item) : null;

  const def = getSigilDefinition(sigilType);
  const display = sigilDisplay(sigilType);
  const affixes = item?.affixes ?? [];
  /** § 7.1 詞綴洞：可用洞數、空洞、被封印印記毀壞的洞 */
  const sockets = item ? getAffixSockets(item) : AFFIX_SOCKETS;
  const emptySockets = Math.max(0, sockets - countSocketedAffixes(affixes));
  const brokenSockets = AFFIX_SOCKETS - sockets;

  /** 新手裝名單只有 seed 一個來源（`99-ai-constraints.md` 第 4 條） */
  function isStarterGear(it: EquipmentInstance): boolean {
    return allTemplates.find(t => t.id === it.templateId)?.acquireType === 'starter';
  }

  /**
   * 這件裝備對目前選到的印記一律不受理，清單上直接標出來。
   * 腐化裝備什麼印記都不受理；製作品與擬態品只受理腐化印記（`46-sigil.md` § 46.15）
   */
  function inertReason(it: EquipmentInstance): string | null {
    if (isStarterGear(it)) return '新手裝';
    if (it.isCorrupted) return '腐化';
    if (sigilType === 'corrupt') return null;
    if (it.isCraftedGear || it.isUniqueCraftedGear) return '製作品';
    if (it.isMimicGear) return '擬態品';
    // 沒有詞綴但還有空洞的，新增印記照樣能用（§ 46.11）
    if ((it.affixes?.length ?? 0) === 0 && getAffixSockets(it) === 0) return '無詞綴';
    return null;
  }

  /** 這一條詞綴能不能被目前選到的印記受理。判定只有 `canUseSigil()` 一個來源 */
  function checkAffix(idx: number) {
    if (!item) return { ok: false as const, reason: '沒有裝備' };
    return canUseSigil(sigilType, affixes, idx, {
      category: category!,
      isStarterGear: isStarterGear(item),
      isCraftedGear: item.isCraftedGear,
      isUniqueCraftedGear: item.isUniqueCraftedGear,
      isMimicGear: item.isMimicGear,
      isCorrupted: item.isCorrupted,
      maxAffixTier: item.maxAffixTier,
      quality: item.quality ?? 0,
      affixSlots: item.affixSlots,
    });
  }

  /**
   * 突破印記的確認訊息（§ 46.7）：成功率與失敗代價都寫在裡面，
   * 成功率一律由 `getUpgradeSigilFor()` 取得，不在 UI 另寫一份數字。
   */
  function confirmBreakthrough(idx: number): boolean {
    const affix = affixes[idx];
    const rate = getUpgradeSigilFor(affix, item!.maxAffixTier)?.rate ?? 0;
    return window.confirm(
      `對「${item!.name}」的 ${affixLabel(affix)} 使用突破印記？\n\n`
      + `成功率 ${Math.round(rate * 100)}%（T${affix.tier} → T${affix.tier + 1}）\n`
      + `失敗掉回 T1，印記照樣消耗。`,
    );
  }

  /** 封印印記的確認訊息（§ 46.12）：失敗會連同詞綴洞一起毀壞，不可逆 */
  function confirmSeal(idx: number): boolean {
    const affix = affixes[idx];
    const success = Math.round(SEAL_SIGIL_SUCCESS_RATE * 100);
    return window.confirm(
      `對「${item!.name}」的 ${affixLabel(affix)} 使用封印印記？\n\n`
      + `成功 ${success}%：變成 (封)，空出一個洞\n`
      + `失敗 ${100 - success}%：連同詞綴洞毀壞（剩 ${sockets - 1} 洞）`,
    );
  }

  /** 刪除印記的確認訊息（§ 46.14）：列出可能被刪的詞綴 */
  function confirmDelete(): boolean {
    const candidates = getDeletableAffixIndexes(affixes).map(i => `・${affixLabel(affixes[i])}`);
    return window.confirm(
      `對「${item!.name}」使用刪除印記？\n\n`
      + `從以下 ${candidates.length} 條隨機刪除 1 條：\n${candidates.join('\n')}\n\n`
      + '刪除後詞綴洞會空出來，無法復原，印記照樣消耗。',
    );
  }

  /** 腐化印記的確認訊息（§ 46.15）：不列各類機率（寫在 Wiki） */
  function confirmCorrupt(): boolean {
    return window.confirm(
      `對「${item!.name}」使用腐化印記？\n\n`
      + '腐化後不能再使用任何印記，無法復原；損毀的裝備無法裝備，只能賣給商店。',
    );
  }

  /* 演出只掛在畫面上，不參與判定（`48-vfx.md` § 48.1） */

  async function handleApply() {
    if (!item) return;
    if (def.target === 'affix' && affixIndex == null) return setResultMsg('請先選一條詞綴');
    // 突破、封印、刪除、腐化都不可逆（§ 46.7、§ 46.12、§ 46.14、§ 46.15），動手前先問一次
    if (sigilType === 'enhance' && !confirmBreakthrough(affixIndex!)) return;
    if (sigilType === 'seal' && !confirmSeal(affixIndex!)) return;
    if (sigilType === 'delete' && !confirmDelete()) return;
    if (sigilType === 'corrupt' && !confirmCorrupt()) return;

    // 判定與消耗在 store action（單機同步、線上模式回 Promise）；這裡只負責訊息與演出
    const settled = useGameStore.getState().applySigil(item.id!, sigilType, affixIndex);
    const result: SigilApplyResult = settled && typeof (settled as Promise<unknown>).then === 'function'
      ? await (settled as Promise<SigilApplyResult>)
      : settled as SigilApplyResult;
    setResultMsg(result.message);
    if (!result.ok) return;

    if (sigilType === 'polish') {
      playFx({ mode: 'polish', color: SWEEP_COLOR.polish });
    } else if (sigilType === 'enhance') {
      // 突破：兩拍，時間軸與強化共用，只有顏色與浮字換掉（§ 48.5）
      const newTier = result.affixes?.[affixIndex!]?.tier ?? 1;
      playFx({
        mode: result.success ? 'break-ok' : 'break-fail',
        affixIndex: affixIndex!,
        color: result.success ? TIER_COLOR[newTier] : 'var(--accent-danger)',
        label: `T${newTier}`,
      });
    } else if (sigilType === 'chaos') {
      playFx({ mode: 'chaos', color: SWEEP_COLOR.chaos });
    } else if (sigilType === 'add') {
      // 新增的那條排在最後
      playFx({ mode: 'sweep', affixIndex: (result.affixes?.length ?? 1) - 1, color: SWEEP_COLOR.add });
    } else if (sigilType === 'seal') {
      // 成功時那條移到最後（洞的下面）；失敗時已經不在了。原本的選取都不再指向它
      if (result.success) playFx({ mode: 'sweep', affixIndex: (result.affixes?.length ?? 1) - 1, color: SWEEP_COLOR.seal });
      setAffixIndex(null);
    } else if (sigilType === 'delete' || sigilType === 'corrupt') {
      setAffixIndex(null);
    } else {
      playFx({ mode: 'sweep', affixIndex: affixIndex!, color: SWEEP_COLOR[sigilType] });
    }
  }

  /**
   * 消耗與成功率（動作鈕不重複寫，按鈕只留「使用{印記名}」）。
   * 突破印記的成功率跟著**目前選到的那條詞綴**走，沒選就把兩段都列出來。
   */
  function renderCost() {
    // 金幣接在印記後面當同一句（「工藝印記 ×1 ＋ 5,000G」），不另起一段
    const cost = sigilType === 'polish'
      ? `${display.name} ×1 ＋ ${POLISH_SIGIL_GOLD_COST.toLocaleString()}G`
      : `${display.name} ×1`;
    const parts: string[] = [`消耗：${cost}`];
    if (def.target === 'item') parts.push('對象是整件裝備');
    if (sigilType === 'temper' || sigilType === 'add') parts.push('必定成功');
    if (sigilType === 'add') parts.push(`空洞 ${emptySockets}`);

    if (sigilType === 'seal') {
      const success = Math.round(SEAL_SIGIL_SUCCESS_RATE * 100);
      parts.push(`成功率 ${success}%`);
      return (
        <>
          {parts.join('　')}
          <span className="sigil-cost-warn">　失敗（{100 - success}%）連同詞綴洞毀壞</span>
        </>
      );
    }

    if (sigilType !== 'enhance') return <>{parts.join('　')}</>;

    const tier = affixIndex != null ? affixes[affixIndex]?.tier : undefined;
    const rate = tier != null ? getEnhanceSigilRate(tier) : undefined;
    parts.push(rate != null
      ? `成功率 ${Math.round(rate * 100)}%（T${tier} → T${tier! + 1}）`
      : '成功率 T5→T6 10%、T6→T7 2%');
    return (
      <>
        {parts.join('　')}
        <span className="sigil-cost-warn">　失敗掉回 T1</span>
      </>
    );
  }

  /** 動作鈕停不下來的原因。判定順序＝玩家會先撞到的先講 */
  function blockReason(): string | null {
    if (!item) return '沒有裝備';
    const inert = inertReason(item);
    if (inert === '新手裝') return '新手裝不可使用印記';
    if (inert === '腐化') return CORRUPTED_GEAR_SIGIL_REASON;
    if (inert === '製作品') return item.isUniqueCraftedGear ? UNIQUE_CRAFTED_GEAR_SIGIL_REASON : CRAFTED_GEAR_SIGIL_REASON;
    if (inert === '擬態品') return MIMIC_GEAR_SIGIL_REASON;
    if (inert) return '沒有詞綴也沒有詞綴洞';
    if (sigilCounts[sigilType] <= 0) return `背包裡沒有${display.name}`;
    if (def.target === 'affix' && affixIndex == null) return '請先選一條詞綴';
    const check = canUseSigil(sigilType, affixes, affixIndex ?? undefined, {
      category: category!,
      isStarterGear: false,
      isCraftedGear: item.isCraftedGear,
      isUniqueCraftedGear: item.isUniqueCraftedGear,
      isMimicGear: item.isMimicGear,
      maxAffixTier: item.maxAffixTier,
      quality: item.quality ?? 0,
      affixSlots: item.affixSlots,
    });
    if (!check.ok) return check.reason ?? '無法使用';
    if (sigilType === 'polish' && char!.gold < POLISH_SIGIL_GOLD_COST) return '金幣不足';
    return null;
  }

  function selectItem(id: number | undefined) {
    if (id == null) return;
    setSelectedItemId(id);
    // 換裝備就清掉詞綴選取；印記選擇保留（玩家通常是拿同一種印記掃好幾件）
    setAffixIndex(null);
    setResultMsg(null);
  }

  function renderPickerGroup(label: string, rows: Entry[]) {
    return (
      <>
        <div className="sigil-picker-group">── {label} ({rows.length}) ──</div>
        {rows.map(e => {
          const inert = inertReason(e.item);
          /*
           * 圖示與 Tier 色與背包／裝備欄同源（防具用部位、武器用類型；色取
           * `getEquipmentInstanceTierColor`），同一件裝備在三個地方不會長成三種樣子。
           * 印記不受理的（新手裝／(鍛)、(獨) 製作品／無詞綴）維持灰階不上色（`13-town.md` § 13.13）——
           * 上了 Tier 色就跟能操作的列看起來一樣了。
           */
          const tierColor = inert ? undefined : getEquipmentInstanceTierColor(e.item, allTemplates);
          return (
            <button
              key={e.item.id}
              type="button"
              className={`sigil-picker-row${e.item.id === item?.id ? ' is-selected' : ''}${inert ? ' is-inert' : ''}`}
              onClick={() => selectItem(e.item.id)}
            >
              <span className="sigil-picker-icon">
                <GameIcon
                  name={getEquipIcon(e.item.type === 'armor' ? e.item.slot : e.item.type)}
                  size={16}
                  color={tierColor}
                />
              </span>
              <span className="sigil-picker-name" style={tierColor ? { color: tierColor } : undefined}>
                <GearName item={e.item} />
              </span>
              <span className="sigil-picker-tag">
                {inert ?? (e.slot ? SLOT_NAMES[e.slot] : '背包')}
              </span>
            </button>
          );
        })}
      </>
    );
  }

  /**
   * 詞綴列的演出。
   *
   * 面板在 commit 之後就顯示**新的**詞綴了，所以演的一律是「新值登場」——
   * 不做舊值退場（那需要把舊值多留一份在畫面上，代價不成比例）。
   */
  function fxForRow(i: number): (SigilFx & { token: number }) | null {
    if (!fx) return null;
    if (fx.mode === 'chaos') return fx;
    return fx.affixIndex === i ? fx : null;
  }

  function tagFxClass(rowFx: (SigilFx & { token: number }) | null): string {
    if (!rowFx) return '';
    if (rowFx.mode === 'chaos') return ' sig-chaos';
    if (rowFx.mode === 'break-ok') return ' enh-pop';
    if (rowFx.mode === 'break-fail') return ' sig-tier-down';
    return ' sig-tier-up';
  }

  function valueFxClass(rowFx: (SigilFx & { token: number }) | null): string {
    if (!rowFx) return '';
    if (rowFx.mode === 'chaos') return ' sig-chaos';
    if (rowFx.mode === 'sweep') return ' sig-reroll';
    return '';
  }

  function renderFxLayer(active: SigilFx & { token: number }) {
    const style = active.color
      ? ({ '--sig-color': active.color, '--fx-burst-color': active.color } as React.CSSProperties)
      : undefined;
    return (
      /* key 帶 token：連點時若沿用同一個 DOM 節點，CSS 動畫不會重跑（演出等於沒播） */
      <span key={active.token} className="sig-fx-layer" style={style} data-testid={`sigil-fx-${active.mode}`}>
        {active.mode === 'break-ok' && (
          <>
            <span className="enh-flash-gold" />
            <span className="enh-ring" />
            <span className="enh-ring delay" />
            <span className="enh-float">{active.label}</span>
            <span className="enh-flash-soft" />
          </>
        )}
        {active.mode === 'break-fail' && (
          <>
            <span className="enh-flash-red" />
            <span className="enh-float is-down">{active.label}</span>
            <span className="enh-flash-soft" />
          </>
        )}
        {(active.mode === 'sweep' || active.mode === 'chaos' || active.mode === 'polish') && (
          <span className="sig-sweep" />
        )}
      </span>
    );
  }

  /**
   * 可抽到的詞綴（§ 13.13.1）：選中裝備所屬分類的詞綴池，內容依選到的印記。
   * 刺針／新增扣掉同件已有的種類；刺針選了詞綴時只列該 Tier 的區間。
   */
  function renderPool() {
    if (!item || !category || inertReason(item) === '新手裝') return null;
    const shop = isShopGear(item.maxAffixTier);
    const rollCap = shop ? Math.min(item.maxAffixTier ?? SHOP_MAX_AFFIX_TIER, CHAOS_SIGIL_MAX_TIER) : CHAOS_SIGIL_MAX_TIER;
    const t6Note = shop
      ? null
      : `每條約 ${(CHAOS_SIGIL_T6_RATE * 100).toFixed(2)}% 為 T${CHAOS_SIGIL_BONUS_TIER}（角色 Lv.${CHAOS_SIGIL_T6_MIN_LEVEL}+）`;
    const owned = new Set(affixes.map(a => a.type));
    const selected = affixIndex != null ? affixes[affixIndex] : undefined;

    let title = '可抽到的詞綴';
    let from = 1;
    let to = 7;
    let excludeOwned = false;
    let markOwned = false;
    let note: string | null = null;
    let open = true;
    if (sigilType === 'sting') {
      excludeOwned = true;
      if (selected) {
        const tierless = isTierlessAffixType(selected.type);
        from = to = tierless
          ? Math.min(STING_SPECIAL_REPLACEMENT_TIER, item.maxAffixTier ?? DEFAULT_MAX_AFFIX_TIER)
          : selected.tier;
        title = tierless ? `刺針可換成（T${from}）` : `刺針可換成（T${from}，Tier 不變）`;
      } else {
        to = rollCap;
        title = '刺針可換成';
        note = '選一條詞綴後顯示該 Tier 的區間';
      }
    } else if (sigilType === 'add') {
      excludeOwned = true;
      to = rollCap;
      title = '新增可抽到';
      note = t6Note;
    } else if (sigilType === 'chaos') {
      to = rollCap;
      title = '混沌重抽範圍';
      note = [t6Note, '同一件不重複'].filter(Boolean).join('；');
    } else {
      markOwned = true;
      open = false;
    }

    const rows = [
      ...getAffixPoolForSlot(category, char?.className)
        .filter(d => !excludeOwned || !owned.has(d.type))
        .map(d => ({ key: d.type, name: d.name, description: d.description, range: formatAffixTierSpan(d.type, category, from, to) })),
      // 特殊詞綴：商店裝不會出現（§ 6A.6）
      ...(shop ? [] : SPECIAL_AFFIX_DEFINITIONS)
        .filter(d => d.category.includes(category) && (!excludeOwned || !owned.has(d.type)))
        .map(d => ({ key: d.type, name: d.name, description: d.description, range: `Lv.${d.minAreaLevel}+` })),
    ];

    return (
      <details key={`${sigilType}-${item.id}`} className="sigil-pool" open={open}>
        <summary>{title} · <strong>{getAffixCategoryName(category)}</strong> {rows.length} 種</summary>
        <div className="sigil-pool-list">
          {rows.map(r => (
            <div key={r.key} style={{ display: 'contents' }}>
              <span className={markOwned && owned.has(r.key) ? 'is-owned' : undefined} title={r.description}>
                {r.name}{markOwned && owned.has(r.key) ? '（已有）' : ''}
              </span>
              <span className="sigil-pool-range">{r.range}</span>
            </div>
          ))}
          {note && <span className="sigil-pool-note">{note}</span>}
        </div>
      </details>
    );
  }

  /** 一條詞綴的列。`i` 是 `affixes` 的原始索引，印記一律以它指定 */
  function renderAffixRow(affix: Affix, i: number) {
    // § 46.14 刪除印記：可能被刪的加框，封印詞綴不會被刪
    const deleteCheck = sigilType === 'delete' && !item?.isCorrupted
      ? (affix.sealed ? { ok: false as const, reason: '封印詞綴不會被刪除' } : null)
      : null;
    const check = deleteCheck ?? checkAffix(i);
    const deleteCandidate = sigilType === 'delete' && !deleteCheck && check.ok;
    const rowFx = fxForRow(i);
    const cat = category!;
    // § 7.11.2 不在所屬分類詞綴池的舊詞綴
    const legacyNote = isAffixInPool(affix.type, cat) ? undefined : `已不在${getAffixCategoryName(cat)}的詞綴池`;
    return (
      <button
        key={i}
        type="button"
        className={
          `sigil-affix-row${affixIndex === i ? ' is-selected' : ''}`
          + `${check.ok ? '' : ' is-disabled'}`
          + `${deleteCandidate ? ' is-delete-candidate' : ''}`
          + `${rowFx?.mode === 'break-fail' ? ' enh-shake' : ''}`
        }
        aria-disabled={!check.ok}
        title={affixRowTitle(affix, check.ok ? legacyNote : check.reason)}
        onClick={() => { if (check.ok) { setAffixIndex(i); setResultMsg(null); } }}
      >
        <span
          key={`tag-${rowFx?.token ?? 0}`}
          className={
            (isSpecialAffixType(affix.type)
              ? 'affix-tag special'
              : `affix-tag tier-${affix.tier}${isMaxRollAffix(affix, cat) ? ' max-roll' : ''}`)
            + tagFxClass(rowFx)
          }
          style={fx?.mode === 'chaos' ? ({ '--i': i } as React.CSSProperties) : undefined}
        >
          {affixLabel(affix)}
        </span>
        {legacyNote && <span className="sigil-affix-legacy">舊</span>}
        {/*
          * 滿值詞綴整條變粗，與背包 tooltip 一致（`34-ui-guidelines.md` § 34.2）——
          * 這裡把名稱與數值拆成兩個元素，只粗體標籤的話同一條詞綴會一半粗一半不粗。
          */}
        <span
          key={`value-${rowFx?.token ?? 0}`}
          className={
            `sigil-affix-value${isMaxRollAffix(affix, cat) ? ' max-roll' : ''}${valueFxClass(rowFx)}`
          }
        >
          {formatAffixValue(affix)}
        </span>
        {/* 列上只放區間位置條；不能選的原因在 tooltip，消耗與成功率是整次操作共通的，收在下方 */}
        {renderTierRangeBar(affix, cat)}
        {rowFx && renderFxLayer(rowFx)}
      </button>
    );
  }

  const blocked = blockReason();
  const maxAffixTier = item?.maxAffixTier ?? DEFAULT_MAX_AFFIX_TIER;

  return (
    <div className="shop-panel sigil-panel">
      <div className="sigil-head">
        <p className="sigil-greeting">
          「詞綴不合意？印記能重新刻過。」
        </p>
        <span className="sigil-gold">金幣 {char.gold.toLocaleString()}G</span>
      </div>

      <div className="shop-tabs sigil-tabs">
        <button className={tab === 'use' ? 'active' : ''} onClick={() => setTab('use')}>使用印記</button>
        <button className={tab === 'exchange' ? 'active' : ''} onClick={() => setTab('exchange')}>兌換印記</button>
      </div>

      {tab === 'exchange' && <SigilExchange />}

      {tab === 'use' && (<>
      <div className="sigil-body">
        {/* 左欄：裝備清單。身上與背包同一份，用分組標題分開 */}
        <div className="sigil-col">
          <p className="sigil-section-title">裝備</p>
          <div className="sigil-picker">
            {allEntries.length === 0 && <p className="empty-text">沒有裝備</p>}
            {equippedEntries.length > 0 && renderPickerGroup('裝備中', equippedEntries)}
            {bagEntries.length > 0 && renderPickerGroup('背包', bagEntries)}
          </div>
        </div>

        {/* 右欄：裝備摘要 → 詞綴 → 印記 → 可抽到的詞綴 */}
        <div className="sigil-col sigil-col-detail">
          {item && (
            <div className="sigil-summary">
              {fx?.mode === 'polish' && renderFxLayer(fx)}
              <div className="sigil-summary-main">
                {/* 強化等級跟著名稱走，與左欄清單、背包、裝備欄一致 */}
                <GearName item={item} />
                <span className="sigil-summary-slot">
                  {entry?.source === 'equipped' && entry.slot
                    ? `裝備中 · ${SLOT_NAMES[entry.slot]}`
                    : '背包'}
                </span>
              </div>
              <div className="sigil-summary-sub">
                <span className={(item.quality ?? 0) >= POLISH_SIGIL_QUALITY_MAX ? 'sigil-summary-cap' : ''}>
                  品質 <span
                    key={`quality-${fx?.mode === 'polish' ? fx.token : 0}`}
                    className={fx?.mode === 'polish' ? 'sig-quality-pop' : undefined}
                  >
                    {item.quality ?? 0}
                  </span>% / {POLISH_SIGIL_QUALITY_MAX}%
                </span>
                {/*
                  寫「精鍊上限」不是「詞綴上限」——`maxAffixTier` 是取得管道上限（§ 6A.6），
                  管的是掉落／製作／商店給的詞綴與精鍊印記推得到哪一階；突破印記「不看取得管道」
                  （§ 46.7），所以精鍊上限 T5 的裝備照樣可能帶 T6/T7。
                */}
                <span>
                  精鍊上限 T{maxAffixTier}
                  {maxAffixTier < DEFAULT_MAX_AFFIX_TIER ? '（商店裝）' : ''}
                </span>
                <span>
                  詞綴 {countSocketedAffixes(affixes)} / {sockets} 洞{brokenSockets > 0 ? `（毀壞 ${brokenSockets}）` : ''}
                  {affixes.length > countSocketedAffixes(affixes) ? '＋封印 1 條' : ''}
                </span>
                {category && inertReason(item) !== '新手裝' && (
                  <span>詞綴池 {getAffixCategoryName(category)} {getAffixPoolForSlot(category, char?.className).length} 種</span>
                )}
              </div>
            </div>
          )}

          <p className="sigil-section-title">選擇詞綴</p>
          <div className={`sigil-affixes${def.target === 'item' ? ' is-item-target' : ''}`}>
            {affixes.length === 0 && item && inertReason(item) === '新手裝' && (
              <p className="empty-text">新手裝沒有詞綴</p>
            )}
            {affixes.map((affix, i) => (affix.sealed ? null : renderAffixRow(affix, i)))}
            {/* § 7.1 空洞與毀壞的洞各佔一列，不可選 */}
            {item && inertReason(item) !== '新手裝' && Array.from({ length: emptySockets }, (_, i) => (
              <div key={`empty-${i}`} className="sigil-affix-row sigil-socket-empty" aria-disabled="true" title="可用新增印記補一條">
                <span className="affix-tag">空洞</span>
              </div>
            ))}
            {item && inertReason(item) !== '新手裝' && Array.from({ length: brokenSockets }, (_, i) => (
              <div key={`broken-${i}`} className="sigil-affix-row sigil-socket-broken" aria-disabled="true">
                <span className="affix-tag">已毀壞</span>
              </div>
            ))}
            {/* § 7.11.1 封印詞綴不佔洞，排在洞的下面 */}
            {affixes.map((affix, i) => (affix.sealed ? renderAffixRow(affix, i) : null))}
          </div>

          <p className="sigil-section-title">選擇印記</p>
          <div className="sigil-choices">
            {SIGIL_PANEL_ORDER.map(getSigilDefinition).map(d => {
              const owned = sigilCounts[d.type];
              const info = sigilDisplay(d.type);
              return (
                <button
                  key={d.type}
                  type="button"
                  className={`sigil-choice${d.type === sigilType ? ' is-selected' : ''}${owned <= 0 ? ' is-empty' : ''}`}
                  style={info.color ? ({ '--sigil-color': info.color } as React.CSSProperties) : undefined}
                  onClick={() => { setSigilType(d.type); setResultMsg(null); }}
                >
                  <span className="sigil-choice-dot" />
                  {/* 突破、封印、刪除、腐化不可逆，選單上就先標一個記號 */}
                  {IRREVERSIBLE_SIGILS.has(d.type) ? '⚠ ' : ''}{info.name}
                  <span className="sigil-choice-count">×{owned}</span>
                </button>
              );
            })}
          </div>
          <p className="sigil-desc">{def.description}</p>
          <p className="sigil-cost">{renderCost()}</p>
          {renderPool()}
        </div>
      </div>

      <div className="sigil-footer">
        {/* 腐化裝備：按鈕旁不放任何文字（§ 46.15） */}
        <span className={`sigil-footer-msg${blocked ? ' is-error' : ''}`}>
          {item?.isCorrupted ? '' : blocked ?? resultMsg ?? ''}
        </span>
        <button className="sigil-apply" onClick={handleApply} disabled={blocked != null}>
          使用{display.name}
        </button>
      </div>
      </>)}
    </div>
  );
}
