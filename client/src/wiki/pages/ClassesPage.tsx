import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../components/WikiTable.css';
import { CLASS_BASE_ATTRIBUTES, CLASS_NAMES_ZH, getAvailablePoints, type ClassName } from '../../models/character';
import { ATTRIBUTE_KEYS } from '../../models/attributes';
import { CLASS_HP_MP_FORMULA } from '../../systems/maxHpMp';
import { CLASS_MAGIC_RESTRICTIONS, getBasicMagicLearnText } from '../../models/skillRestrictions';
import { CLASS_SKILLS } from '../../models/classSkills';
import { CLASS_BASE_DODGE } from '../../systems/combat';
import type { WeaponType } from '../../models/equipment';
import { useWeaponList } from '../hooks/useWikiData';
import { CLASS_GUIDE, WIKI_CLASS_ORDER, getClassTraits } from '../data/classGuide';
import { usesRage } from '../../models/rage';

/** 職業（`43-wiki-system.md` § 4.0.1）：總覽表＋各職業詳細；數值取 model 常數與 seed */

export const CLASS_PAGE_ORDER: ClassName[] = WIKI_CLASS_ORDER;

const WEAPON_TYPES: { type: WeaponType; label: string }[] = [
  { type: 'sword', label: '單手劍' }, { type: 'axe', label: '單手斧' }, { type: 'mace', label: '鈍器' },
  { type: 'staff', label: '法杖' }, { type: 'bow', label: '弓' },
  { type: 'twoHandSword', label: '雙手劍' }, { type: 'twoHandAxe', label: '雙手斧' }, { type: 'twoHandStaff', label: '雙手法杖' },
  { type: 'dualBlade', label: '雙刀' }, { type: 'claw', label: '鋼爪' },
];

const SECTION_TITLE = { color: 'var(--accent-gold)', fontFamily: 'var(--font-display)', margin: '24px 0 10px' } as const;
const CARD = { background: 'var(--bg-card)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 } as const;
const CARD_TEXT = { color: 'var(--text-primary)', fontSize: 'var(--fs-sm)', lineHeight: 2 } as const;
const WRAP_TEXT = { whiteSpace: 'normal', textAlign: 'left' } as const;

export function ClassesPage() {
  const weapons = useWeaponList();
  const [cls, setCls] = useState<ClassName>(CLASS_PAGE_ORDER[0]);

  /** 無職業限制的武器全職業可用 */
  const maxTier = (c: ClassName, type: WeaponType) => {
    const tiers = weapons.filter(w => w.type === type && (!w.requiredClass || w.requiredClass.includes(c))).map(w => w.tier ?? 0);
    return tiers.length ? Math.max(...tiers) : 0;
  };
  const traits = getClassTraits(cls);
  const hpMp = CLASS_HP_MP_FORMULA[cls];
  const restriction = CLASS_MAGIC_RESTRICTIONS[cls];
  const magic = CLASS_SKILLS.filter(s => s.className === cls).sort((a, b) => a.classLevel - b.classLevel);

  return (
    <div>
      <h2 className="wiki-page-title">職業</h2>

      <h3 style={SECTION_TITLE}>總覽</h3>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead>
            <tr>
              <th>職業</th><th>定位</th><th>主屬性</th>
              <th>HP 比值</th><th>HP 加成</th><th>MP 比值</th><th>MP 加成</th><th>基礎迴避</th><th>基礎魔法上限</th>
            </tr>
          </thead>
          <tbody>
            {CLASS_PAGE_ORDER.map(c => {
              const f = CLASS_HP_MP_FORMULA[c];
              const r = CLASS_MAGIC_RESTRICTIONS[c];
              return (
                <tr key={c}>
                  <td>{CLASS_NAMES_ZH[c]}</td>
                  <td style={WRAP_TEXT}>{CLASS_GUIDE[c].role}</td>
                  <td>{CLASS_GUIDE[c].main}</td>
                  <td className="cell-number">{f.hpRatio}</td>
                  <td className="cell-number">{f.hpBonus}</td>
                  <td className="cell-number">{usesRage(c) ? '—' : f.mpRatio}</td>
                  <td className="cell-number">{usesRage(c) ? '—' : f.mpBonus}</td>
                  <td className="cell-number">{CLASS_BASE_DODGE[c]}%</td>
                  <td className="cell-number">{r.maxSkills === 0 ? '不可學習' : `${r.maxLevel} 級／${r.maxSkills} 個`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="wiki-section-note">
        最大 HP ＝ 等級 × 體質 × HP 比值 ＋ HP 加成 ＋ 裝備 HP，再乘星盤最大 HP%；MP 同理用精神（見 <Link className="wiki-link" to="/wiki/attributes">屬性公式</Link>）。
      </p>

      <h3 style={SECTION_TITLE}>各職業</h3>
      <div className="wiki-chips" role="tablist" aria-label="職業">
        {CLASS_PAGE_ORDER.map(c => (
          <button key={c} type="button" role="tab" aria-selected={c === cls} className={`wiki-chip${c === cls ? ' active' : ''}`} onClick={() => setCls(c)}>
            {CLASS_NAMES_ZH[c]}
          </button>
        ))}
      </div>

      <div style={CARD}>
        <div style={CARD_TEXT}>
          <strong>{CLASS_NAMES_ZH[cls]}</strong>：{CLASS_GUIDE[cls].role}（主屬性：{CLASS_GUIDE[cls].main}）<br />
          HP：等級 × 體質 × {hpMp.hpRatio} ＋ {hpMp.hpBonus}；{usesRage(cls) ? '沒有 MP，以怒氣施放職業魔法' : <>MP：等級 × 精神 × {hpMp.mpRatio} ＋ {hpMp.mpBonus}</>}<br />
          基礎迴避 {CLASS_BASE_DODGE[cls]}%<br />
          基礎魔法：{getBasicMagicLearnText(cls)}{restriction.maxSkills > 0 && `；最高 ${restriction.maxLevel} 級、最多 ${restriction.maxSkills} 個`}
        </div>
      </div>

      <h4 className="wiki-section-subtitle">職業特性</h4>
      <div style={CARD}>
        <div style={CARD_TEXT}>
          {traits.length ? <ul style={{ margin: 0, paddingLeft: 20 }}>{traits.map(t => <li key={t}>{t}</li>)}</ul> : '無'}
        </div>
      </div>

      <h4 className="wiki-section-subtitle">初始屬性</h4>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead><tr>{ATTRIBUTE_KEYS.map(k => <th key={k}>{k}</th>)}<th>可分配</th></tr></thead>
          <tbody>
            <tr>
              {ATTRIBUTE_KEYS.map(k => <td key={k} className="cell-number">{CLASS_BASE_ATTRIBUTES[cls][k]}</td>)}
              <td className="cell-number">{getAvailablePoints(cls)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 className="wiki-section-subtitle">可用武器（最高 Tier）</h4>
      <div className="wiki-table-wrap">
        <table className="wiki-table" aria-label="可用武器">
          <thead><tr>{WEAPON_TYPES.map(w => <th key={w.type}>{w.label}</th>)}</tr></thead>
          <tbody>
            <tr>
              {WEAPON_TYPES.map(w => {
                const t = maxTier(cls, w.type);
                return <td key={w.type} className="cell-center">{t ? `T${t}` : '—'}</td>;
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <h4 className="wiki-section-subtitle">職業魔法</h4>
      <div className="wiki-table-wrap">
        <table className="wiki-table" aria-label="職業魔法">
          <thead><tr><th>級數</th><th>名稱</th><th>開放等級</th></tr></thead>
          <tbody>
            {magic.map(s => (
              <tr key={s.id}>
                <td className="cell-number">{s.classLevel}</td>
                <td>{s.name}</td>
                <td className="cell-number">Lv{s.requiredLevel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wiki-section-note">
        職業魔法由星盤學會；效果與數值見 <Link className="wiki-link" to="/wiki/skills">技能</Link>。
      </p>
    </div>
  );
}
