import { Fragment } from 'react';
import { formatMagicAttack, getWeaponRange, isRangedWeapon, SLOT_NAMES } from '../models/equipment';
import type { EquipmentInstance, EquipmentTemplate } from '../models/equipment';
import { isAffixVoidFor, formatAffixDisplay, formatAffixDisplayParts, getAffixDetail, getAffixCategoryOf, getWeaponBaseDamage, isSpecialAffixType, isTierlessAffixType, shouldBoldAffix, AFFIX_SOCKETS, getAffixSockets, countSocketedAffixes, type Affix, type DisplayPart } from '../models/affix';
import { formatUniqueAffixDisplay, UNIQUE_AFFIX_DETAIL } from '../models/uniqueAffix';
import { formatAbilityDisplayParts, ABILITY_DETAIL } from '../models/ability';
import { ATTRIBUTE_NAMES_ZH } from '../models/attributes';
import { useGameStore } from '../stores/gameStore';
import { CLASS_NAMES_ZH } from '../models/character';
import { useTooltipKeyMode } from '../hooks/useTooltipKeyMode';
import { getEffectiveGearArray, getUnmetAttributes, isAbilitySuppressed, isUniqueAffixSuppressed } from '../systems/gear';
import { AttributeRequirement } from './AttributeRequirement';
import { GameIcon } from './GameIcon';
import { getEquipIcon } from '../models/iconMap';
import { getEquipmentTierColor, getEquipmentInstanceTierColor, getEquipmentTierLevel, getEquipmentInstanceTierLevel } from '../models/equipmentTier';
import { SkillTagText } from './SkillTagList';
import { equipmentStatRows, getClassDisplay, MATERIAL_NAMES } from '../models/equipmentDetail';
import { GearName } from './common/GearName';




/**
 * 素質需求還沒達標的屬性（`06-equipment.md` § 6A.8.8）。
 * 沒有角色時（角色選擇畫面、Wiki）一律當作達標 —— 那裡沒有可比對的屬性。
 */
function useUnmetAttributes(item: EquipmentInstance): (keyof typeof ATTRIBUTE_NAMES_ZH)[] {
  const character = useGameStore(s => s.character);
  const equippedGear = useGameStore(s => s.equippedGear);
  const activeEffects = useGameStore(s => s.activeEffects);
  if (!item.requiredAttributes || !character) return [];
  const gear = getEffectiveGearArray(character, activeEffects, equippedGear);
  return getUnmetAttributes(character, activeEffects, gear, item);
}

/**
 * 本角色的職業是否不在該件的 `requiredClass` 內（`06-equipment.md` § 6.6）。
 * 沒有角色時（角色選擇畫面、Wiki）一律當作符合。
 */
function useClassMismatch(requiredClass?: string[]): boolean {
  const className = useGameStore(s => s.character?.className);
  if (!requiredClass?.length || !className) return false;
  return !requiredClass.includes(className);
}

/** 這件已裝備的 T7 獨有詞綴是否因同類去重未生效（§ 7T.3）。沒有角色時一律 false */
function useUniqueAffixSuppressed(item: EquipmentInstance): boolean {
  const character = useGameStore(s => s.character);
  const equippedGear = useGameStore(s => s.equippedGear);
  const activeEffects = useGameStore(s => s.activeEffects);
  if (!item.uniqueAffix || !character) return false;
  return isUniqueAffixSuppressed(character, activeEffects, equippedGear, item);
}

/** 這件已裝備的隨機技能是否因同種類多件只取一件而未生效（`07-affix-ability.md` § 7S.3）。沒有角色時一律 false */
function useAbilitySuppressed(item: EquipmentInstance): boolean {
  const character = useGameStore(s => s.character);
  const equippedGear = useGameStore(s => s.equippedGear);
  const activeEffects = useGameStore(s => s.activeEffects);
  if (!item.ability || !character) return false;
  return isAbilitySuppressed(character, activeEffects, equippedGear, item);
}

/** 按住 Ctrl+Alt 時詞綴下方的敘述（`34-ui-guidelines.md` § 34.2「Ctrl+Alt 顯示詞綴敘述」） */
function AffixDetailLine({ text }: { text: string | undefined }) {
  return text ? <div className="equip-detail-affix-detail">{text}</div> : null;
}

/** 顯示片段；區間（`.stat-range`）只在按住 Alt 時印出（`34-ui-guidelines.md` § 34.2） */
function DisplayParts({ parts, showRange }: { parts: DisplayPart[]; showRange: boolean }) {
  if (!showRange) return <SkillTagText text={parts.filter(p => !p.range).map(p => p.text).join('')} />;
  return (
    <>
      {parts.map((p, i) => p.range
        ? <span key={i}>{' '}<span className="stat-range">{p.text}</span></span>
        : <span key={i}><SkillTagText text={p.text} /></span>)}
    </>
  );
}

/** 在第一個「；」之後切成前後兩段；沒有「；」或其後無內容時後段為空 */
function splitAtSemicolon(parts: DisplayPart[]): [DisplayPart[], DisplayPart[]] {
  const i = parts.findIndex(p => !p.range && p.text.includes('；'));
  if (i < 0) return [parts, []];
  const cut = parts[i].text.indexOf('；') + 1;
  const rest = parts[i].text.slice(cut);
  const tail = [...(rest ? [{ text: rest }] : []), ...parts.slice(i + 1)];
  if (tail.length === 0) return [parts, []];
  return [[...parts.slice(0, i), { text: parts[i].text.slice(0, cut) }], tail];
}

/** 隨機技能／T7 獨有詞綴列：「；」之後整段放得下才接在同一行（§ 34.2 第 20 點） */
function SemicolonParts({ parts, showRange }: { parts: DisplayPart[]; showRange: boolean }) {
  const [head, tail] = splitAtSemicolon(parts);
  return (
    <>
      <DisplayParts parts={head} showRange={showRange} />
      {tail.length > 0 && (
        <span className="equip-detail-affix-tail"><DisplayParts parts={tail} showRange={showRange} /></span>
      )}
    </>
  );
}

interface EquipmentDetailProps {
  item: EquipmentInstance;
  hint?: string;
  compact?: boolean;
  templates?: EquipmentTemplate[];
}

export function EquipmentDetail({ item, hint, compact, templates }: EquipmentDetailProps) {
  const isWeapon = !!(item.smallMonsterDamage || item.largeMonsterDamage);
  const enhancement = item.enhancement ?? 0;
  const tierColor = templates ? getEquipmentInstanceTierColor(item, templates) : '#FFFFFF';
  // 「裝備Tier」與「詞綴 Tier」同為 1~7 但意義不同，標籤必須寫清楚（`06-equipment-acquire.md` § 6A.1）
  const tierLevel = templates ? getEquipmentInstanceTierLevel(item, templates) : 0;
  const unmet = useUnmetAttributes(item);
  const viewerClass = useGameStore(s => s.character?.className);
  const frozen = unmet.length > 0;
  const classMismatch = useClassMismatch(item.requiredClass);
  const uniqueSuppressed = useUniqueAffixSuppressed(item);
  const abilitySuppressed = useAbilitySuppressed(item);
  const keyMode = useTooltipKeyMode();
  const showRange = keyMode === 'range';
  const showDetail = keyMode === 'detail';
  const weaponBaseDamage = isWeapon ? getWeaponBaseDamage(item) : undefined;
  const affixCategory = getAffixCategoryOf(item);
  // § 7.1 詞綴洞：新手裝沒有詞綴也不開洞，不列空洞
  const affixCount = item.affixes?.length ?? 0;
  const emptySockets = item.isStarterGear ? 0 : Math.max(0, getAffixSockets(item) - countSocketedAffixes(item.affixes));
  // § 7.11.1 封印詞綴不佔洞，排在洞的下面
  const socketed = (item.affixes ?? []).filter(a => !a.sealed);
  const sealedAffixes = (item.affixes ?? []).filter(a => a.sealed);
  const renderAffix = (affix: Affix, key: string) => (
    <Fragment key={key}>
      {renderAffixRow(affix)}
      {showDetail && <AffixDetailLine text={getAffixDetail(affix.type)} />}
    </Fragment>
  );
  const renderAffixRow = (affix: Affix) => (
    // § 7.10.5 特殊詞綴：金色顯示、標記 [特殊]、無 Tier，且不吃品質加成
    isSpecialAffixType(affix.type) ? (
      <div className={`equip-detail-affix special${affix.sealed ? ' sealed' : ''}`} title="特殊詞綴，無法強化">
        {formatAffixDisplay(affix)}
      </div>
    ) : (
      // § 7.3.2 滾到該 Tier 上限的詞綴以粗體標示；額外屬性無 Tier，一律粗體
      <div
        className={`equip-detail-affix tier-${affix.tier}${shouldBoldAffix(affix, affixCategory) ? ' max-roll' : ''}${affix.sealed ? ' sealed' : ''}${isAffixVoidFor(affix.type, viewerClass) ? ' void' : ''}`}
        title={isTierlessAffixType(affix.type) ? '印記只能重骰，不能升階' : undefined}
      >
        <DisplayParts parts={formatAffixDisplayParts(affix, item.quality, weaponBaseDamage, affixCategory)} showRange={showRange} />
        {isAffixVoidFor(affix.type, viewerClass) && `（${CLASS_NAMES_ZH[viewerClass!]}無效）`}
      </div>
    )
  );
  const brokenSockets = item.isStarterGear ? 0 : AFFIX_SOCKETS - getAffixSockets(item);

  return (
    <div className="equip-detail">
      <div className="equip-detail-name" style={{ display: 'flex', alignItems: 'center', gap: 4, color: tierColor }}>
        <GameIcon name={getEquipIcon(item.type === 'armor' ? item.slot : item.type)} size={16} color={tierColor} />
        <GearName item={item} showEnhancement={false} /> {enhancement > 0 ? `+${enhancement}` : ''}
      </div>
      {!compact && <div className="equip-detail-slot">{SLOT_NAMES[item.slot]}{item.isTwoHanded ? '（雙手）' : ''}</div>}
      {!compact && tierLevel > 0 && (
        <div className="equip-detail-tier" style={{ color: tierColor }}>裝備Tier: {tierLevel}</div>
      )}
      {equipmentStatRows(item, compact).map(row => (
        <div key={row.key} className="equip-detail-stat">
          {row.parts.map((part, i) => (part.maxRoll || part.title
            ? <span key={i} className={part.maxRoll ? 'equip-detail-maxroll' : undefined} title={part.title}>{part.text}</span>
            : part.text))}
        </div>
      ))}
      {/* 詞綴只在完整模式顯示：裝備欄十二個欄位各印四條詞綴會把面板灌爆，改由 hover tooltip 呈現 */}
      {/* 魔導書／臂甲有素質需求也仍有職業限制（§ 6.6），不能因為有素質需求就略過這列 */}
      {!compact && (!item.requiredAttributes || (item.requiredClass?.length ?? 0) > 0) && (
        <div className={`equip-detail-class${classMismatch ? ' equip-detail-unmet' : ''}`}>
          可用職業: {getClassDisplay(item.requiredClass)}
        </div>
      )}
      {/* § 6A.8.8 素質需求。未達標的屬性標紅，該件的詞綴全部凍結 */}
      <AttributeRequirement requirement={item.requiredAttributes} exclude={item} />
      {!compact && frozen && (
        <div className="equip-detail-frozen">素質不足 · 詞綴未生效</div>
      )}
      {/* § 7S.7 隨機技能：所有詞綴最上面、淺綠色 */}
      {!compact && item.ability && (
        <div className={`equip-detail-affixes equip-detail-ability${frozen ? ' is-frozen' : ''}`}>
          <div
            className={`equip-detail-affix ability${abilitySuppressed ? ' suppressed' : ''}`}
            title={abilitySuppressed ? '同種類已由其他裝備生效' : '印記無法變更'}
          >
            <SemicolonParts parts={formatAbilityDisplayParts(item.ability, item)} showRange={showRange} />
          </div>
          {showDetail && <AffixDetailLine text={ABILITY_DETAIL} />}
        </div>
      )}
      {/* § 7T.7 T7 獨有詞綴：紫色、下方分隔線；同類去重落敗時劃線 */}
      {!compact && item.uniqueAffix && (
        <div className={`equip-detail-affixes equip-detail-unique${frozen ? ' is-frozen' : ''}`}>
          <div
            className={`equip-detail-affix unique${uniqueSuppressed ? ' suppressed' : ''}`}
            title={uniqueSuppressed ? '同類已由其他裝備生效' : '印記無法變更'}
          >
            <SemicolonParts parts={[{ text: formatUniqueAffixDisplay(item.uniqueAffix) }]} showRange={false} />
          </div>
          {showDetail && <AffixDetailLine text={UNIQUE_AFFIX_DETAIL} />}
        </div>
      )}
      {!compact && (affixCount > 0 || emptySockets > 0 || brokenSockets > 0) && (
        <div className={`equip-detail-affixes${frozen ? ' is-frozen' : ''}`}>
          {socketed.map((affix, i) => renderAffix(affix, `affix-${i}`))}
          {Array.from({ length: emptySockets }, (_, i) => (
            <div key={`empty-${i}`} className="equip-detail-affix empty-socket" title="可用新增印記補一條">
              空洞
            </div>
          ))}
          {Array.from({ length: brokenSockets }, (_, i) => (
            <div key={`broken-${i}`} className="equip-detail-affix broken-socket" title="已毀壞，無法使用">
              已毀壞
            </div>
          ))}
          {sealedAffixes.map((affix, i) => renderAffix(affix, `sealed-${i}`))}
        </div>
      )}
      {hint && <div className="equip-detail-hint">{hint}</div>}
    </div>
  );
}

interface EquipmentTemplateDetailProps {
  template: EquipmentTemplate;
  hint?: string;
}

export function EquipmentTemplateDetail({ template, hint }: EquipmentTemplateDetailProps) {
  const isWeapon = !!(template.smallMonsterDamage || template.largeMonsterDamage);
  const templateClassMismatch = useClassMismatch(template.requiredClass);
  const baseAttackSuccess = template.attackSuccess ?? 0;
  const baseExtraAttack = template.extraAttack ?? 0;
  const tierColor = getEquipmentTierColor(template);
  const templateTier = getEquipmentTierLevel(template);

  return (
    <div className="equip-detail">
      <div className="equip-detail-name" style={{ display: 'flex', alignItems: 'center', gap: 4, color: tierColor }}>
        <GameIcon name={getEquipIcon(template.type === 'armor' ? template.slot : template.type)} size={16} color={tierColor} />
        {template.name}
      </div>
      <div className="equip-detail-slot">{SLOT_NAMES[template.slot]}{template.isTwoHanded ? '（雙手）' : ''}</div>
      {templateTier > 0 && (
        <div className="equip-detail-tier" style={{ color: tierColor }}>裝備Tier: {templateTier}</div>
      )}
      {isWeapon && (
        <div className="equip-detail-stat">攻擊: {template.smallMonsterDamage}/{template.largeMonsterDamage}</div>
      )}
      {!isWeapon && template.defense != null && template.defense > 0 && (
        <div className="equip-detail-stat">防禦: {template.defense}</div>
      )}
      {(template.blockRate ?? 0) > 0 && (
        <div className="equip-detail-stat">格擋率: {template.blockRate}%</div>
      )}
      {isWeapon && isRangedWeapon(template.type) && (
        <div className="equip-detail-stat">射程: {getWeaponRange(template.type)} 格</div>
      )}
      {isWeapon && baseAttackSuccess > 0 && (
        <div className="equip-detail-stat">攻擊成功: +{baseAttackSuccess}</div>
      )}
      {isWeapon && baseExtraAttack > 0 && (
        <div className="equip-detail-stat">額外攻擊: +{baseExtraAttack}</div>
      )}
      {(template.magicAttack ?? 0) > 0 && (
        <div className="equip-detail-stat">魔法攻擊: +{formatMagicAttack(template.magicAttack!)}</div>
      )}
      {(template.healEffect ?? 0) > 0 && (
        <div className="equip-detail-stat">補血效果+{template.healEffect}%</div>
      )}
      {(template.bonusHp ?? 0) > 0 && (
        <div className="equip-detail-stat">HP+{template.bonusHp}</div>
      )}
      {(template.bonusMp ?? 0) > 0 && (
        <div className="equip-detail-stat">MP+{template.bonusMp}</div>
      )}
      {(template.hpRegen ?? 0) > 0 && (
        <div className="equip-detail-stat">回血+{template.hpRegen}</div>
      )}
      {(template.mpRegen ?? 0) > 0 && (
        <div className="equip-detail-stat">回魔+{template.mpRegen}</div>
      )}
      {(template.bonusBagSlots ?? 0) > 0 && (
        <div className="equip-detail-stat">背包格子+{template.bonusBagSlots}</div>
      )}
      {/* 腰帶的負重加成（`35-inventory-constraints.md` § 35.2.1），拉高負重上限而非物品重量 */}
      {(template.bonusWeight ?? 0) > 0 && (
        <div className="equip-detail-stat">負重+{template.bonusWeight}</div>
      )}
      {template.bonusStats && (
        <div className="equip-detail-stat">{template.bonusStats}</div>
      )}
      {isWeapon && template.material && (
        <div className="equip-detail-stat">材質: {MATERIAL_NAMES[template.material] ?? template.material}</div>
      )}
      {(template.weight ?? 0) > 0 && (
        <div className="equip-detail-stat">重量: {template.weight}</div>
      )}
      <div className={`equip-detail-class${templateClassMismatch ? ' equip-detail-unmet' : ''}`}>
        可用職業: {getClassDisplay(template.requiredClass)}
      </div>
      {/* § 6A.8.8 素質需求：買下去之前就要看得到穿不穿得動 */}
      <AttributeRequirement requirement={template.requiredAttributes} />
      {hint && <div className="equip-detail-hint">{hint}</div>}
    </div>
  );
}
