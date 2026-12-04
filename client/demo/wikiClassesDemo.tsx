/**
 * Wiki 職業頁（`wiki-classes.html`）：總覽表＋各職業詳細。資料取自 model 常數與 seed。
 */
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { CLASS_BASE_ATTRIBUTES, CLASS_NAMES_ZH, getAvailablePoints, type ClassName } from '../src/models/character';
import { ATTRIBUTE_KEYS } from '../src/models/attributes';
import { CLASS_HP_MP_FORMULA } from '../src/systems/maxHpMp';
import { CLASS_MAGIC_RESTRICTIONS } from '../src/models/skillRestrictions';
import { CLASS_SKILLS } from '../src/models/classSkills';
import { DUAL_STRIKE_CHANCE } from '../src/systems/combat';
import { MELEE_WEAPON_RANGE, WEAPON_RANGE, type WeaponType } from '../src/models/equipment';
import { useWeaponList } from '../src/wiki/hooks/useWikiData';

const CLASS_ORDER: ClassName[] = ['knight', 'elf', 'thief', 'elementalist', 'priest'];

/** 同 StartPage 的 CLASS_GUIDE（正式版抽成共用） */
const CLASS_GUIDE: Record<ClassName, { role: string; main: string }> = {
  knight: { role: '近戰、防禦型，可用盾，HP 高', main: '力量、體質' },
  elf: { role: '遠程輸出，用弓從遠處攻擊', main: '敏捷' },
  elementalist: { role: '魔法輸出，靠 MP，爆發強但較脆弱', main: '精神、智力' },
  priest: { role: '治療與輔助', main: '智力' },
  thief: { role: '近戰敏捷型，基礎迴避較高', main: '敏捷、力量' },
};

/** 正式版抽成 `combat.ts` 常數 */
const BASE_DODGE: Record<ClassName, number> = { knight: 5, elf: 5, elementalist: 5, priest: 5, thief: 10 };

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

const skillOf = (id: string) => CLASS_SKILLS.find(s => s.id === id)!.skill;
const seconds = (ms: number) => `${ms / 1000} 秒`;
const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** 基礎魔法學習：第一次可學 1 級的角色等級；每 N 級升 1 級時 N 即此值 */
function basicMagicText(cls: ClassName): string {
  const r = CLASS_MAGIC_RESTRICTIONS[cls];
  let first = 1;
  while (r.levelRequirement(first) < 1) first++;
  const cadence = r.maxLevel === 1 ? `Lv${first} 起可學 1 級` : `每 ${first} 級可學習或提升 1 級`;
  return `${cadence}；最高 ${r.maxLevel} 級、最多 ${r.maxSkills} 個`;
}

function classTraits(cls: ClassName): ReactNode[] {
  switch (cls) {
    case 'knight': {
      const stun = skillOf('shield-bash').applyDebuff!;
      const bleed = skillOf('rend').applyDebuff!;
      return [
        `盾擊：左手裝備盾牌時暈眩 ${seconds(stun.shieldDuration!)}，否則 ${seconds(stun.duration)}`,
        `裂傷斬：流血每秒 ${percent(bleed.dotDamagePercent!)} 物理傷害，手持雙手武器時 ${percent(bleed.twoHandedDotDamagePercent!)}`,
      ];
    }
    case 'elf':
      return [`弓的射程 ${WEAPON_RANGE.bow} 格（近戰武器 ${MELEE_WEAPON_RANGE} 格），能在怪物靠近前出手`];
    case 'thief':
      return [
        `基礎迴避 ${BASE_DODGE.thief}%（其他職業 ${BASE_DODGE.knight}%）`,
        `雙刀、鋼爪每次普攻 ${DUAL_STRIKE_CHANCE}% 機率打兩下，兩下各自判定命中與爆擊`,
      ];
    case 'priest': {
      const party = CLASS_SKILLS.filter(s => s.className === 'priest' && s.skill.party).map(s => s.name);
      return [`${party.join('、')}同時作用於同地圖的隊友`];
    }
    case 'elementalist':
      return [];
  }
}

function ClassesPagePreview() {
  const weapons = useWeaponList();
  const [cls, setCls] = useState<ClassName>('knight');

  const maxTier = (c: ClassName, type: WeaponType) => {
    const tiers = weapons.filter(w => w.type === type && (!w.requiredClass || w.requiredClass.includes(c))).map(w => w.tier ?? 0);
    return tiers.length ? Math.max(...tiers) : 0;
  };
  const traits = classTraits(cls);
  const hpMp = CLASS_HP_MP_FORMULA[cls];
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
            {CLASS_ORDER.map(c => {
              const f = CLASS_HP_MP_FORMULA[c];
              const r = CLASS_MAGIC_RESTRICTIONS[c];
              return (
                <tr key={c}>
                  <td>{CLASS_NAMES_ZH[c]}</td>
                  <td style={WRAP_TEXT}>{CLASS_GUIDE[c].role}</td>
                  <td>{CLASS_GUIDE[c].main}</td>
                  <td className="cell-number">{f.hpRatio}</td>
                  <td className="cell-number">{f.hpBonus}</td>
                  <td className="cell-number">{f.mpRatio}</td>
                  <td className="cell-number">{f.mpBonus}</td>
                  <td className="cell-number">{BASE_DODGE[c]}%</td>
                  <td className="cell-number">{r.maxLevel} 級／{r.maxSkills} 個</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="wiki-section-note">
        最大 HP ＝ 等級 × 體質 × HP 比值 ＋ HP 加成 ＋ 裝備 HP，再乘星盤最大 HP%；MP 同理用精神（詳見屬性公式頁）。
      </p>

      <h3 style={SECTION_TITLE}>各職業</h3>
      <div className="wiki-chips" role="tablist" aria-label="職業">
        {CLASS_ORDER.map(c => (
          <button key={c} type="button" role="tab" aria-selected={c === cls} className={`wiki-chip${c === cls ? ' active' : ''}`} onClick={() => setCls(c)}>
            {CLASS_NAMES_ZH[c]}
          </button>
        ))}
      </div>

      <div style={CARD}>
        <div style={CARD_TEXT}>
          <strong>{CLASS_NAMES_ZH[cls]}</strong>：{CLASS_GUIDE[cls].role}（主屬性：{CLASS_GUIDE[cls].main}）<br />
          HP：等級 × 體質 × {hpMp.hpRatio} ＋ {hpMp.hpBonus}；MP：等級 × 精神 × {hpMp.mpRatio} ＋ {hpMp.mpBonus}<br />
          基礎迴避 {BASE_DODGE[cls]}%<br />
          基礎魔法：{basicMagicText(cls)}
        </div>
      </div>

      <h4 className="wiki-section-subtitle">職業特性</h4>
      <div style={CARD}>
        <div style={CARD_TEXT}>
          {traits.length ? <ul style={{ margin: 0, paddingLeft: 20 }}>{traits.map((t, i) => <li key={i}>{t}</li>)}</ul> : '無'}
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
        <table className="wiki-table">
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
        <table className="wiki-table">
          <thead><tr><th>級數</th><th>名稱</th><th>開放等級</th></tr></thead>
          <tbody>
            {magic.map(s => (
              <tr key={s.id}>
                <td className="cell-number">{s.classLevel}</td>
                <td><span className="wiki-link">{s.name}</span></td>
                <td className="cell-number">Lv{s.requiredLevel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wiki-section-note">名稱連到技能頁該職業分組；職業魔法由星盤學會。</p>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><MemoryRouter><ClassesPagePreview /></MemoryRouter></StrictMode>,
);
