/**
 * 裝備附著 demo（`equip-attach.html`，`06-equipment-acquire.md` § 6A.3.2）。
 * 判定、抽取呼叫正式 model `equipAttach.ts`；模板、圖示、Tier 顏色、裝備 tooltip 讀正式 seed 與元件，實例資料寫死。
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EQUIPMENT_SEEDS } from '../src/db/seed/equipmentSeeds';
import type { EquipmentInstance, EquipmentTemplate } from '../src/models/equipment';
import { EQUIPMENT_TIER_NAMES, getEquipmentInstanceTierColor } from '../src/models/equipmentTier';
import { getEquipIcon } from '../src/models/iconMap';
import { GameIcon } from '../src/components/GameIcon';
import { Tooltip } from '../src/components/Tooltip';
import { EquipmentDetail } from '../src/components/EquipmentInfo';
import type { CraftSourceKind } from '../src/systems/craftQuestSystem';
import {
  EQUIP_ATTACH_BLOCK_TEXT,
  EQUIP_ATTACH_GOLD_COST,
  applyEquipAttach,
  checkEquipAttach,
  getEquipAttachTargetBlock,
} from '../src/models/equipAttach';
import {
  AFFIX_SOCKETS, countSocketedAffixes, formatAffixName, formatAffixValue, isSpecialAffixType, isTierlessAffixType, type Affix,
} from '../src/models/affix';

const templates = EQUIPMENT_SEEDS as EquipmentTemplate[];
const pick = (fn: (t: EquipmentTemplate) => boolean): EquipmentTemplate => templates.find(fn)!;
const GLOVES5 = pick(t => t.slot === 'gloves' && t.tier === 5);
const GLOVES5_B = pick(t => t.slot === 'gloves' && t.tier === 5 && t.id !== GLOVES5.id);
const CHEST5 = pick(t => t.slot === 'chest' && t.tier === 5);
const BOOTS5 = pick(t => t.slot === 'boots' && t.tier === 5);
const GLOVES3_SHOP = pick(t => t.slot === 'gloves' && t.tier === 3 && t.acquireType === 'shop');
const GLOVES7 = pick(t => t.slot === 'gloves' && t.tier === 7);

type Where = 'equipped' | CraftSourceKind;
interface DemoGear { item: EquipmentInstance; template: EquipmentTemplate; where: Where }

function g(id: number, template: EquipmentTemplate, where: Where, affixes: Affix[], over: Partial<EquipmentInstance> = {}): DemoGear {
  const { id: _t, acquireType: _a, craftMaterials: _m, craftPrerequisiteWeapon: _p, craftGold: _g, buyPrice: _b, tier: _tier, ...base } = template;
  return {
    template, where,
    item: {
      ...base, id, templateId: template.id!, name: `${template.name}${over.isCraftedGear ? '(鍛)' : ''}`,
      quality: 0, enhancement: 0, affixes, affixSlots: 4, ownerId: 1, equipped: where === 'equipped',
      inStorage: where === 'personal' || where === 'shared', ...over,
    } as EquipmentInstance,
  };
}

const START: DemoGear[] = [
  g(1, GLOVES5, 'equipped', [{ type: 'crit_rate', tier: 4, value: 9.5 }, { type: 'max_hp', tier: 3, value: 40 }], { enhancement: 3 }),
  g(2, CHEST5, 'bag', [{ type: 'defense', tier: 5, value: 2.3 }, { type: 'max_hp', tier: 4, value: 52 }, { type: 'max_mp', tier: 2, value: 18 }]),
  g(3, GLOVES3_SHOP, 'bag', [{ type: 'max_hp', tier: 2, value: 30 }], { maxAffixTier: 3 }),
  g(4, GLOVES7, 'bag', [{ type: 'crit_rate', tier: 7, value: 18 }, { type: 'attack_speed', tier: 6, value: 3.5 }, { type: 'max_hp', tier: 6, value: 70 }]),
  g(11, GLOVES5_B, 'bag', [
    { type: 'crit_rate', tier: 6, value: 13 }, { type: 'attack_speed', tier: 5, value: 3 },
    { type: 'max_mp', tier: 4, value: 26 }, { type: 'bonus_attribute', tier: 0, value: 1, attribute: 'AGI' },
  ], { enhancement: 2 }),
  g(12, GLOVES5, 'bag', [
    { type: 'crit_rate', tier: 3, value: 7 }, { type: 'attack_speed', tier: 3, value: 2 },
    { type: 'max_mp', tier: 2, value: 18 }, { type: 'evasion', tier: 4, value: 5 },
  ], { ability: { type: 'bonus_damage', params: { chance: 5, damage: 5 } } }),
  g(13, GLOVES5, 'personal', [
    { type: 'max_hp', tier: 5, value: 60 }, { type: 'attack_speed', tier: 2, value: 1.2 },
    { type: 'evasion', tier: 3, value: 4 }, { type: 'max_mp', tier: 5, value: 30 },
  ]),
  g(14, GLOVES5, 'shared', [
    { type: 'crit_rate', tier: 5, value: 11 }, { type: 'attack_speed', tier: 6, value: 3.4 },
    { type: 'evasion', tier: 5, value: 6 }, { type: 'max_mp', tier: 3, value: 22 },
  ]),
  g(15, GLOVES5, 'shared', [
    { type: 'crit_rate', tier: 5, value: 11 }, { type: 'attack_speed', tier: 5, value: 3 },
    { type: 'max_hp', tier: 5, value: 60 }, { type: 'evasion', tier: 5, value: 6 },
  ], { isCraftedGear: true }),
  g(16, CHEST5, 'personal', [
    { type: 'defense', tier: 6, value: 3.2 }, { type: 'max_hp', tier: 5, value: 64 },
    { type: 'gold_rate', tier: 4, value: 9 }, { type: 'immune_poison', tier: 0, value: 0 },
  ]),
  g(17, BOOTS5, 'bag', [
    { type: 'max_hp', tier: 5, value: 60 }, { type: 'evasion', tier: 4, value: 5 },
    { type: 'max_mp', tier: 3, value: 22 }, { type: 'gold_rate', tier: 3, value: 7 },
  ]),
];

const SOURCES: CraftSourceKind[] = ['bag', 'personal', 'shared'];
/** 同 `BlacksmithPrereqPicker` 的 `CRAFT_SOURCE_LABEL` */
const CRAFT_SOURCE_LABEL: Record<CraftSourceKind, string> = { bag: '背包', personal: '個人倉庫', shared: '帳號倉庫' };

function label(a: Affix): string {
  const name = formatAffixName(a);
  return isTierlessAffixType(a.type) ? name : `${name} T${a.tier}`;
}

function AffixTag({ affix }: { affix: Affix }) {
  return (
    <span className={isSpecialAffixType(affix.type) ? 'affix-tag special' : `affix-tag tier-${affix.tier}`}>
      {label(affix)}<span className="demo-affix-value">{formatAffixValue(affix)}</span>
    </span>
  );
}

function GearName({ gear }: { gear: DemoGear }) {
  const { item } = gear;
  const color = getEquipmentInstanceTierColor(item, templates);
  return (
    <Tooltip position="right" content={<EquipmentDetail item={item} templates={templates} />}>
      <span className="shop-item-name" style={{ display: 'flex', alignItems: 'center', gap: 4, color }}>
        <GameIcon name={getEquipIcon(item.type === 'armor' ? item.slot : item.type)} size={16} color={color} />
        {item.name}{item.enhancement > 0 ? ` +${item.enhancement}` : ''}
      </span>
    </Tooltip>
  );
}

const empty = (x: DemoGear) => (x.item.affixSlots ?? AFFIX_SOCKETS) - countSocketedAffixes(x.item.affixes);
const whereText = (w: Where) => (w === 'equipped' ? '裝備中' : CRAFT_SOURCE_LABEL[w]);
const tierName = (t: EquipmentTemplate) => EQUIPMENT_TIER_NAMES[(t.tier ?? 0) as keyof typeof EQUIPMENT_TIER_NAMES];

function Demo() {
  const [gear, setGear] = useState<DemoGear[]>(START);
  const [gold, setGold] = useState(12_000);
  const [targetId, setTargetId] = useState(1);
  const [source, setSource] = useState<CraftSourceKind>('bag');
  const [materialId, setMaterialId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const target = gear.find(x => x.item.id === targetId) ?? gear[0];
  // 目標清單：身上與背包中有空洞的；材料只列這個目標能用的
  const targets = gear.filter(x => (x.where === 'equipped' || x.where === 'bag') && empty(x) > 0);
  const usableOf = (w: CraftSourceKind) => gear.filter(x => x.where === w && x.item.id !== target.item.id
    && checkEquipAttach(target.item, target.template, x.item, x.template).ok);
  const materials = usableOf(source);
  const material = materials.find(x => x.item.id === materialId) ?? null;
  const check = material ? checkEquipAttach(target.item, target.template, material.item, material.template) : null;
  const targetBlock = getEquipAttachTargetBlock(target.item, target.template);
  const blocked = targetBlock ? EQUIP_ATTACH_BLOCK_TEXT[targetBlock]
    : !material ? '選一件材料裝備'
    : !check!.ok ? check!.reason
    : gold < EQUIP_ATTACH_GOLD_COST ? '金幣不足' : null;
  const enough = gold >= EQUIP_ATTACH_GOLD_COST;

  function handleAttach() {
    if (!material || !check?.ok) return;
    const m = material.item;
    const ok = window.confirm(
      `用「${m.name}${m.enhancement > 0 ? ` +${m.enhancement}` : ''}」（${whereText(material.where)}）附著到「${target.item.name}」？\n\n`
      + `從以下 ${check.candidates.length} 條隨機抽 ${check.drawCount} 條補進空洞：\n${check.candidates.map(a => `・${label(a)}`).join('\n')}\n\n`
      + `材料裝備會銷毀，無法復原；收 ${EQUIP_ATTACH_GOLD_COST.toLocaleString()}G。`,
    );
    if (!ok) return;
    const { affixes, attached } = applyEquipAttach(target.item.affixes, check.candidates, check.drawCount);
    setGear(gear.filter(x => x.item.id !== m.id)
      .map(x => (x.item.id === target.item.id ? { ...x, item: { ...x.item, affixes } } : x)));
    setGold(gold - EQUIP_ATTACH_GOLD_COST);
    setMaterialId(null);
    setMessage(`${target.item.name}｜附著 ${attached.map(label).join('、')}，${m.name} 已銷毀`);
  }

  return (
    <div className="shop-panel demo-panel">
      <div className="shop-tabs">
        {['裝備製作', '獨特製作', '裝備拆解', '技能更換'].map(t => <button key={t} type="button" disabled>{t}</button>)}
        <button type="button" className="active">裝備附著</button>
      </div>
      <div className="panel-scroll">
        <p className="shop-item-desc">
          左邊選要補詞綴的目標（有空洞），右邊選同階級、同部位（武器同種類）的材料裝備，可切換背包與倉庫。
          目標有幾個空洞，就從材料的 4 條詞綴中抽幾條目標沒有的，原樣補進空洞；材料會銷毀。每次 {EQUIP_ATTACH_GOLD_COST.toLocaleString()}G。
        </p>
        <div className="demo-attach-grid">
          <div>
            <p className="sigil-section-title">目標裝備</p>
            <div className="shop-items">
              {targets.map(x => {
                const block = getEquipAttachTargetBlock(x.item, x.template);
                return (
                  <div key={x.item.id} role="button" tabIndex={0}
                    className={`shop-item bs-shop-item ${x.item.id === target.item.id ? 'selected' : ''} ${block ? 'disabled-look' : ''}`}
                    onClick={() => { setTargetId(x.item.id!); setMaterialId(null); setMessage(null); }}>
                    <div className="shop-item-info">
                      <GearName gear={x} />
                      <span className="shop-item-desc">{tierName(x.template)} · {whereText(x.where)} · 空洞 {empty(x)}</span>
                      {block && <span className="shop-item-desc bs-block-reason">{EQUIP_ATTACH_BLOCK_TEXT[block]}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="sigil-section-title">材料裝備</p>
            <div className="shop-tabs demo-source-tabs">
              {SOURCES.map(s => (
                <button key={s} type="button" className={s === source ? 'active' : ''}
                  onClick={() => { setSource(s); setMaterialId(null); setMessage(null); }}>
                  {CRAFT_SOURCE_LABEL[s]}（{targetBlock ? 0 : usableOf(s).length}）
                </button>
              ))}
            </div>
            <div className="shop-items">
              {(targetBlock || materials.length === 0) && (
                <p className="shop-item-desc">{targetBlock ? '目標不能附著' : `${CRAFT_SOURCE_LABEL[source]}沒有可用的材料裝備`}</p>
              )}
              {!targetBlock && materials.map(x => (
                <div key={x.item.id} role="button" tabIndex={0}
                  className={`shop-item bs-shop-item ${x.item.id === materialId ? 'selected' : ''}`}
                  onClick={() => { setMaterialId(x.item.id!); setMessage(null); }}>
                  <div className="shop-item-info">
                    <GearName gear={x} />
                    <span className="shop-item-desc">{tierName(x.template)} · 詞綴 {x.item.affixes.length} 條</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="demo-preview">
          <div>
            <p className="sigil-section-title">{target.item.name}（目前）</p>
            <div className="demo-tags">
              {target.item.affixes.map((a, i) => <AffixTag key={i} affix={a} />)}
              {Array.from({ length: empty(target) }, (_, i) => <span key={`e${i}`} className="affix-tag demo-empty">空洞</span>)}
            </div>
          </div>
          {material && check?.ok && (
            <div>
              <p className="sigil-section-title">可能附著的詞綴（{material.item.name}）</p>
              <div className="demo-tags">
                {material.item.affixes.map((a, i) => {
                  const candidate = check.candidates.some(c => c.type === a.type);
                  return (
                    <span key={i} className={candidate ? 'demo-candidate' : 'demo-owned'} title={candidate ? undefined : '目標已有這種詞綴'}>
                      <AffixTag affix={a} />{!candidate && '（已有）'}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="sigil-footer">
        <span className={`sigil-footer-msg${blocked && !message ? ' is-error' : ''}`}>{message ?? blocked ?? ''}</span>
        <span className={`bs-craft-mat ${enough ? '' : 'lacking'}`}>
          <GameIcon name="items/cut-diamond" size={14} color="var(--accent-gold)" />
          <span className="bs-craft-mat-name" style={enough ? { color: 'var(--accent-gold)' } : undefined}>金幣</span>
          <span className="bs-craft-mat-count">{gold.toLocaleString()}/{EQUIP_ATTACH_GOLD_COST.toLocaleString()}</span>
        </span>
        <button className="sigil-apply" onClick={handleAttach} disabled={blocked != null}>附著</button>
      </div>
      <button type="button" className="demo-reset"
        onClick={() => { setGear(START); setGold(12_000); setMaterialId(null); setMessage(null); }}>還原</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
