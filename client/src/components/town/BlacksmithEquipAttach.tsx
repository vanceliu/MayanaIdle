import { useState } from 'react';
import { useGameStore, type CraftResult } from '../../stores/gameStore';
import { SLOT_ORDER, type EquipmentInstance, type EquipmentTemplate } from '../../models/equipment';
import { EQUIPMENT_TIER_NAMES, getEquipmentInstanceTierColor } from '../../models/equipmentTier';
import { getEquipIcon } from '../../models/iconMap';
import {
  AFFIX_SOCKETS, countSocketedAffixes, formatAffixName, formatAffixValue, isSpecialAffixType, isTierlessAffixType, type Affix,
} from '../../models/affix';
import {
  EQUIP_ATTACH_BLOCK_TEXT,
  EQUIP_ATTACH_GOLD_COST,
  checkEquipAttach,
  getEquipAttachTargetBlock,
} from '../../models/equipAttach';
import type { CraftSourceKind } from '../../systems/craftQuestSystem';
import { GameIcon } from '../GameIcon';
import { Tooltip } from '../Tooltip';
import { EquipmentDetail } from '../EquipmentInfo';
import { CRAFT_SOURCE_LABEL } from './BlacksmithPrereqPicker';
import { GearName } from '../common/GearName';

type Where = 'equipped' | CraftSourceKind;
interface Entry { item: EquipmentInstance; template: EquipmentTemplate; where: Where }

const SOURCES: CraftSourceKind[] = ['bag', 'personal', 'shared'];

function affixLabel(a: Affix): string {
  const name = formatAffixName(a);
  return isTierlessAffixType(a.type) ? name : `${name} T${a.tier}`;
}

function emptySockets(item: EquipmentInstance): number {
  return (item.affixSlots ?? AFFIX_SOCKETS) - countSocketedAffixes(item.affixes);
}

function AffixTag({ affix }: { affix: Affix }) {
  return (
    <span className={isSpecialAffixType(affix.type) ? 'affix-tag special' : `affix-tag tier-${affix.tier}`}>
      {affixLabel(affix)}<span className="bs-attach-value">{formatAffixValue(affix)}</span>
    </span>
  );
}

/** 鐵匠鋪「裝備附著」分頁（`06-equipment-acquire.md` § 6A.3.2、`13-town.md` § 13.5） */
export function BlacksmithEquipAttach({ templates }: { templates: EquipmentTemplate[] }) {
  const char = useGameStore(s => s.character);
  const equippedGear = useGameStore(s => s.equippedGear);
  const inventory = useGameStore(s => s.inventory);
  const personalStoredEquipment = useGameStore(s => s.personalStoredEquipment);
  const storedEquipment = useGameStore(s => s.storedEquipment);
  const [targetId, setTargetId] = useState<number | null>(null);
  const [source, setSource] = useState<CraftSourceKind>('bag');
  const [materialId, setMaterialId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (!char) return null;

  const templateOf = (item: EquipmentInstance) => templates.find(t => t.id === item.templateId);
  const entries = (items: EquipmentInstance[], where: Where): Entry[] => items
    .map(item => ({ item, template: templateOf(item)!, where }))
    .filter(e => e.template && e.item.id != null);

  // 目標：身上與背包中有空洞的；材料：背包、個人倉庫、帳號倉庫（§ 6A.3「取用來源」）
  const targets = [
    ...entries(SLOT_ORDER.map(s => equippedGear[s]).filter((i): i is EquipmentInstance => i != null), 'equipped'),
    ...entries(inventory, 'bag'),
  ].filter(e => emptySockets(e.item) > 0);
  const target = targets.find(e => e.item.id === targetId) ?? targets[0];
  const targetBlock = target ? getEquipAttachTargetBlock(target.item, target.template) : null;
  const sourceItems: Record<CraftSourceKind, EquipmentInstance[]> = {
    bag: inventory, personal: personalStoredEquipment, shared: storedEquipment,
  };
  const usableOf = (s: CraftSourceKind): Entry[] => (!target || targetBlock ? [] : entries(sourceItems[s], s)
    .filter(e => checkEquipAttach(target.item, target.template, e.item, e.template).ok));
  const materials = usableOf(source);
  const material = materials.find(e => e.item.id === materialId) ?? null;
  const check = target && material ? checkEquipAttach(target.item, target.template, material.item, material.template) : null;
  const enough = char.gold >= EQUIP_ATTACH_GOLD_COST;
  const blocked = !target ? '沒有可附著的目標裝備'
    : targetBlock ? EQUIP_ATTACH_BLOCK_TEXT[targetBlock]
    : !material ? '選一件材料裝備'
    : !check!.ok ? check!.reason
    : !enough ? '金幣不足' : null;

  function name(item: EquipmentInstance): string {
    return `${item.name}${item.enhancement > 0 ? ` +${item.enhancement}` : ''}`;
  }

  async function handleAttach() {
    if (!target || !material || !check?.ok) return;
    const ok = window.confirm(
      `用「${name(material.item)}」（${CRAFT_SOURCE_LABEL[source]}）附著到「${name(target.item)}」？\n\n`
      + `從以下 ${check.candidates.length} 條隨機抽 ${check.drawCount} 條補進空洞：\n${check.candidates.map(a => `・${affixLabel(a)}`).join('\n')}\n\n`
      + `材料裝備會銷毀，無法復原；收 ${EQUIP_ATTACH_GOLD_COST.toLocaleString()}G。`,
    );
    if (!ok) return;
    const result: CraftResult = await useGameStore.getState().attachEquipment(target.item.id!, material.item.id!);
    setMessage(result.message);
    if (result.ok) setMaterialId(null);
  }

  function renderName(entry: Entry) {
    const color = getEquipmentInstanceTierColor(entry.item, templates);
    return (
      <Tooltip position="right" content={<EquipmentDetail item={entry.item} templates={templates} />}>
        <span className="shop-item-name" style={{ display: 'flex', alignItems: 'center', gap: 4, color }}>
          <GameIcon name={getEquipIcon(entry.item.type === 'armor' ? entry.item.slot : entry.item.type)} size={16} color={color} />
          <GearName item={entry.item} />
        </span>
      </Tooltip>
    );
  }

  const tierName = (t: EquipmentTemplate) => EQUIPMENT_TIER_NAMES[(t.tier ?? 0) as keyof typeof EQUIPMENT_TIER_NAMES];

  return (
    <>
      <div className="panel-scroll">
        <p className="shop-item-desc">
          左邊選要補詞綴的目標（有空洞），右邊選同階級、同部位（武器同種類）的材料裝備，可切換背包與倉庫。
          目標有幾個空洞，就從材料的 4 條詞綴中抽幾條目標沒有的，原樣補進空洞；材料會銷毀。每次 {EQUIP_ATTACH_GOLD_COST.toLocaleString()}G。
        </p>
        <div className="bs-attach-grid">
          <div>
            <p className="sigil-section-title">目標裝備</p>
            <div className="shop-items">
              {targets.length === 0 && <p className="shop-item-desc">身上與背包沒有帶空洞的裝備</p>}
              {targets.map(e => {
                const block = getEquipAttachTargetBlock(e.item, e.template);
                return (
                  <div key={e.item.id} role="button" tabIndex={0}
                    aria-label={`目標 ${name(e.item)}`}
                    className={`shop-item bs-shop-item ${e === target ? 'selected' : ''} ${block ? 'disabled-look' : ''}`}
                    onClick={() => { setTargetId(e.item.id!); setMaterialId(null); setMessage(null); }}>
                    <div className="shop-item-info">
                      {renderName(e)}
                      <span className="shop-item-desc">
                        {tierName(e.template)} · {e.where === 'equipped' ? '裝備中' : '背包'} · 空洞 {emptySockets(e.item)}
                      </span>
                      {block && <span className="shop-item-desc bs-block-reason">{EQUIP_ATTACH_BLOCK_TEXT[block]}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="sigil-section-title">材料裝備</p>
            <div className="shop-tabs bs-attach-source-tabs">
              {SOURCES.map(s => (
                <button key={s} type="button" className={s === source ? 'active' : ''}
                  onClick={() => { setSource(s); setMaterialId(null); setMessage(null); }}>
                  {CRAFT_SOURCE_LABEL[s]}（{usableOf(s).length}）
                </button>
              ))}
            </div>
            <div className="shop-items">
              {target && !targetBlock && materials.length === 0 && (
                <p className="shop-item-desc">{CRAFT_SOURCE_LABEL[source]}沒有可用的材料裝備</p>
              )}
              {materials.map(e => (
                <div key={e.item.id} role="button" tabIndex={0}
                  aria-label={`材料 ${name(e.item)}`}
                  className={`shop-item bs-shop-item ${e === material ? 'selected' : ''}`}
                  onClick={() => { setMaterialId(e.item.id!); setMessage(null); }}>
                  <div className="shop-item-info">
                    {renderName(e)}
                    <span className="shop-item-desc">{tierName(e.template)} · 詞綴 {e.item.affixes.length} 條</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {target && (
          <div className="bs-attach-preview">
            <div>
              <p className="sigil-section-title">{target.item.name}（目前）</p>
              <div className="bs-attach-tags">
                {target.item.affixes.map((a, i) => <AffixTag key={i} affix={a} />)}
                {Array.from({ length: emptySockets(target.item) }, (_, i) => (
                  <span key={`empty-${i}`} className="affix-tag bs-attach-empty">空洞</span>
                ))}
              </div>
            </div>
            {material && check?.ok && (
              <div>
                <p className="sigil-section-title">可能附著的詞綴（{material.item.name}，抽 {check.drawCount} 條）</p>
                <div className="bs-attach-tags" data-testid="attach-candidates">
                  {material.item.affixes.map((a, i) => {
                    const candidate = check.candidates.some(c => c.type === a.type);
                    return (
                      <span key={i} className={candidate ? 'bs-attach-candidate' : 'bs-attach-owned'} title={candidate ? undefined : '目標已有這種詞綴'}>
                        <AffixTag affix={a} />{!candidate && '（已有）'}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="sigil-footer">
        <span className={`sigil-footer-msg${blocked && !message ? ' is-error' : ''}`}>{message ?? blocked ?? ''}</span>
        <span className={`bs-craft-mat ${enough ? '' : 'lacking'}`}>
          <GameIcon name="items/cut-diamond" size={14} color="var(--accent-gold)" />
          <span className="bs-craft-mat-name" style={enough ? { color: 'var(--accent-gold)' } : undefined}>金幣</span>
          <span className="bs-craft-mat-count">{char.gold.toLocaleString()}/{EQUIP_ATTACH_GOLD_COST.toLocaleString()}</span>
        </span>
        <button className="sigil-apply" onClick={handleAttach} disabled={blocked != null}>附著</button>
      </div>
    </>
  );
}
