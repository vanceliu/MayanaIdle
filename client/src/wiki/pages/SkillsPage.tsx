import { formatSkillRange, formatBuffDuration, formatDebuffDuration, formatSelfBuff } from '../../models/skill';
import { useMemo, useState, type ReactNode } from 'react';
import { SKILL_CATALOG } from '../../models/skill';
import { CLASS_MAGIC_RESTRICTIONS, getBasicMagicLearnText } from '../../models/skillRestrictions';
import { CLASS_SKILLS } from '../../models/classSkills';
import '../components/WikiTable.css';
import { WEAPON_TYPE_LABELS } from '../../models/skill';
import { hasStarCooldown, skillAtStarLevel, starCooldownSteps } from '../../models/skillStar';
import type { Skill } from '../../models/skill';
import { ELEMENT_LABELS } from '../../models/monster';
import { CLASS_NAMES_ZH } from '../../models/character';
import { WIKI_CLASS_ORDER } from '../data/classGuide';
import { rageCostText, usesRageCost } from '../../models/skillTooltipText';
import { usesRage } from '../../models/rage';
import { DUAL_STRIKE_DAMAGE_PERCENT, DUAL_WIELD_ATTACK_SPEED_PERCENT } from '../../systems/combat';
import { sharedStatusGroups } from '../data/statusGroups';

const STAR_LEVELS = [1, 2, 3] as const;

/** 隨星盤等級變動的數值（`56-star-chart.md` § 56.5）：相同時照印，不同時以「／」列出並標黃 */
function LevelValues({ values, sep = '／' }: { values: (string | number)[]; sep?: string }) {
  if (values.every(v => v === values[0])) return <>{values[0]}</>;
  return <span className="stat-changed">{values.join(sep)}</span>;
}

/** 等級 I／II／III 的技能攻擊力 */
const powersByLevel = (s: Skill) => STAR_LEVELS.map(l => skillAtStarLevel(s, l).power);

/** 等級 I／II／III 的冷卻（秒） */
const cooldownsByLevel = (s: Skill) => starCooldownSteps(s).map(ms => (ms / 1000).toFixed(1));

/** 各等級的文字：相同照印；只差數字時同一處以「／」列出並標黃，否則整段以「／」並列 */
function LevelText({ texts }: { texts: string[] }) {
  if (texts.every(t => t === texts[0])) return <>{texts[0] || '-'}</>;
  const parts = texts.map(t => t.split(/(\d+(?:\.\d+)?)/));
  const sameShape = parts.every(p => p.length === parts[0].length && p.every((seg, i) => i % 2 === 1 || seg === parts[0][i]));
  if (!sameShape) return <span className="stat-changed">{texts.join('／')}</span>;
  return <>{parts[0].map((seg, i) => (i % 2 === 0 ? seg : <LevelValues key={i} values={parts.map(p => p[i])} />))}</>;
}

/** 等級 I／II／III 的技能 */
const skillsByLevel = (s: Skill) => STAR_LEVELS.map(l => skillAtStarLevel(s, l));

/** 等級 I／II／III 的增益持續；各級不同時一律以秒顯示 */
const buffDurationsByLevel = (s: Skill) => {
  const texts = skillsByLevel(s).map(formatBuffDuration);
  return texts.every(t => t === texts[0]) ? texts : skillsByLevel(s).map(l => `${(l.buffDuration ?? 0) / 1000} 秒`);
};

/** 職業技能的目標欄；全隊技能（`23-class-magic.md` § 23.6）不論 target 一律寫全隊 */
const classTargetText = (s: Skill) => (s.party || (s.target === 'aoe' && s.aoeRadius === undefined) ? '全隊'
  : s.target === 'aoe' ? `範圍(半徑${s.aoeRadius}格/${s.randomHits ? `隨機${s.randomHits}下` : s.maxTargets ? `最多${s.maxTargets}隻` : '無上限'})`
  : '單體');


const TYPE_LABELS: Record<string, string> = {
  attack: '攻擊', heal: '治療', buff: '增益', move: '移動', passive: '被動',
};

const CLASS_LABELS: Record<string, string> = CLASS_NAMES_ZH;

/** 職業技能表下方的詳細規則（`23-class-magic.md` § 23.1.1／§ 23.3） */
const CLASS_SKILL_NOTES: Partial<Record<string, ReactNode>> = {
  knight: (
    <>
      <strong>盾擊、裂傷斬、挑釁怒吼、衝鋒突進、復仇之刃</strong>：傷害 = 技能威力（吃智力與魔攻）＋當下基礎物理傷害（吃武器、力量、攻擊力%），必定命中、可爆擊。
      <br />
      <strong>暈眩</strong>：無法行動，攻擊計時器暫停。
      <br />
      <strong>衝鋒突進</strong>：目標在 8 格內、有視線且直線走得過去（不跨越水池／岩漿）時，瞬間突進到目標旁邊離自己最近的空格再出手；
      目標已在旁邊時只出手不移動，找不到落點就不施放。
      <br />
      <strong>血濺咒殺</strong>：闇屬性魔法傷害（不爆擊）。先扣自身最大 HP 的 15%（最低留 1，穿透所有減傷與護盾，扣到撤退門檻會觸發撤退），
      再對自身 4 格內隨機打 4 下（同一隻可被打多下），每下附加減速 10%（5 秒，與其他減速後施放覆蓋）。
      4 格內沒有怪物或 HP 只剩 1 時不可施放。
      <br />
      <strong>復仇之刃</strong>：傷害同上（技能威力＋當下基礎物理傷害），必定命中、可爆擊。
      施放時依當下血量給自身「復仇」增益：攻擊力 +floor(min(50, (1 − 當前HP ÷ 最大HP) × 100))%，持續 10 秒；
      血量剩一半以下即達 +50%，滿血不給增益，重複施放以新值覆蓋。
      <br />
      復仇增益與攻擊力詞綴加算，強化<strong>之後</strong>的普通攻擊、盾擊／裂傷斬／挑釁怒吼／衝鋒突進的物理段、增益期間施放的裂傷斬流血；
      <strong>不影響</strong>這次的復仇之刃本身、血濺咒殺與基礎魔法。
    </>
  ),
  elf: (
    <>
      <strong>三連射</strong>：每箭獨立判定命中，傷害走物理普攻公式。
      <br />
      <strong>束縛箭、後躍射擊</strong>：傷害 = 技能威力（吃智力與魔攻）＋當下基礎物理傷害（吃武器、敏捷、攻擊力%），必定命中、可爆擊；不受火矢附魔影響、不吃元素刻印，鷹眼的遠攻 +3 算進物理段。
      <br />
      <strong>束縛箭</strong>：目標定身 5 秒 —— 無法移動，但已在攻擊範圍內仍會攻擊。定身期間不能再上；Boss 與獨特魔物被控場後 10 秒內免疫控場。
      <br />
      <strong>後躍射擊</strong>：射程以施放前的位置判定。先往目標反方向後退 2 格（走不過去、被佔用或落點看不到目標就改退 1 格），
      兩者都不行就原地射擊。
    </>
  ),
  elementalist: (
    <>
      <strong>魔力護盾</strong>：持續 20 秒、冷卻 30 秒、不耗 MP；減傷最高 20%，依目前 MP 比例（MP 滿 20%、半滿 10%、0 時無效），不扣 MP、不會提前解除。
      <br />
      <strong>魔力湧泉</strong>：扣自身最大 HP 10%（最低留 1），持續期間每次回魔另加最大 MP 8%，戰鬥中不減半。
      <br />
      <strong>魔法節約</strong>：持續 30 秒，所有技能 MP 消耗 -30%（無條件捨去），可與冷卻縮減同時生效。
    </>
  ),
  priest: (
    <>
      <strong>精神匯聚</strong>：每次回魔另加最大 MP 5%，戰鬥中不減半；冷卻 -20%（與其他冷卻縮減合計上限 50%）。
      <br />
      <strong>血魔轉換</strong>：扣最大 HP 20%（最低留 1），瞬間回復最大 MP 20%。
      <br />
      <strong>神聖懲擊</strong>：回復本次最終傷害 10% 的 HP。
    </>
  ),
  thief: (
    <>
      <strong>致命一擊</strong>：武器射程的單體物理攻擊，必定爆擊。
      <br />
      <strong>冰霧</strong>：只上凍傷（冰屬性 DoT＋攻速 -30%），不造成直接傷害；與淬毒的中毒可同時存在。
      <br />
      <strong>閃避反擊</strong>（被動）：手持近戰武器時，近戰怪物的攻擊 MISS 且在武器射程內，立刻反擊一次普攻；
      反擊傷害依等級 ×0.3／×0.6／×1（每下無條件捨去，最低 1）。
    </>
  ),
  warrior: (
    <>
      沒有 MP，職業魔法改用<strong>怒氣</strong>施放（怒氣欄：消耗；「獲得」為施放或命中時得到的怒氣）。
      <br />
      <strong>怒擊、旋風斬、破甲、斬殺</strong>：傷害 = 技能威力（吃智力與魔攻）＋當下基礎物理傷害（吃武器、力量、攻擊力%），必定命中、可爆擊；
      雙持時物理段用這次輪到的那把武器。
      <br />
      <strong>旋風斬</strong>：引導技，期間不能普攻與施放其他技能，可以移動；暈眩會中斷；冷卻與怒氣在第 1 下時計算。
      <br />
      <strong>戰吼</strong>：全隊技能，隊友拿到施放者版本 80% 的效果；施放時的怒氣只給施放者。
      <br />
      <strong>狂暴</strong>：怒氣不足下限不能施放；期間職業魔法怒氣消耗減半，與詞綴「減少怒氣消耗」相加，上限 100%。
      消耗全部怒氣的招式（狂暴，以及嗜血、斬殺的怒氣分支）不吃狂暴與詞綴的減免：照樣扣光全部怒氣，最低消耗也不降低。
      <br />
      <strong>雙持</strong>（職業盤 Lv30）：右手拿單手武器時，左手可以再拿一把單手武器；普攻與物理技能左右手輪流出手（每次用一把、傷害 100%），攻速 +{DUAL_WIELD_ATTACK_SPEED_PERCENT}%。
      點了<strong>雙刃之星</strong>改成兩把武器同時出手、各打一下，每把傷害 ×{DUAL_STRIKE_DAMAGE_PERCENT}%（兩把合計 {DUAL_STRIKE_DAMAGE_PERCENT * 2}%），且沒有雙持的攻速 +{DUAL_WIELD_ATTACK_SPEED_PERCENT}%。
    </>
  ),
};

export function SkillsPage() {
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    let list = [...SKILL_CATALOG];
    if (levelFilter !== 'all') list = list.filter(s => s.level === Number(levelFilter));
    if (typeFilter !== 'all') list = list.filter(s => s.type === typeFilter);
    return list.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [levelFilter, typeFilter]);

  return (
    <div>
      <h2 className="wiki-page-title">技能列表</h2>

      <div className="wiki-filters">
        <select className="wiki-filter-select" value={levelFilter} onChange={e => setLevelFilter(e.target.value)}>
          <option value="all">全部等級</option>
          {Array.from({ length: 10 }, (_, i) => (
            <option key={i + 1} value={i + 1}>Lv.{i + 1}</option>
          ))}
        </select>
        <select className="wiki-filter-select" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
          <option value="all">全部類型</option>
          {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <p style={{ color: 'var(--text-secondary)', margin: '0 0 8px', fontSize: 'var(--fs-sm)' }}>
        基礎魔法沒有星盤等級，數值照表列；技能說明以基礎攻擊魔法、基礎回復魔法、基礎護盾增益魔法分類。
      </p>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead>
            <tr>
              <th>名稱</th>
              <th>魔法等級</th>
              <th>類型</th>
              <th>屬性</th>
              <th>目標</th>
              <th>射程</th>
              <th>威力</th>
              <th>MP 消耗</th>
              <th>冷卻(秒)</th>
              <th>持續</th>
              <th>效果</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(s => (
              <tr key={s.id}>
                <td><strong>{s.name}</strong></td>
                <td className="cell-number">{s.level}</td>
                <td>{TYPE_LABELS[s.type]}</td>
                <td><span className={`wiki-badge wiki-badge-${s.element}`}>{ELEMENT_LABELS[s.element]}</span></td>
                <td>{s.target === 'aoe' ? `範圍(半徑${s.aoeRadius ?? '?'}格/${s.maxTargets ? `最多${s.maxTargets}隻` : '無上限'})` : '單體'}</td>
                <td>{formatSkillRange(s) || '-'}</td>
                <td className="cell-number">{s.power ? <LevelValues values={powersByLevel({ ...s, lastUsedAt: 0 })} /> : '-'}</td>
                <td className="cell-number">{s.mpCost}</td>
                <td className="cell-number">{(s.cooldown / 1000).toFixed(1)}</td>
                <td>{formatBuffDuration(s) || '-'}</td>
                <td>
                  {s.description || s.buffEffect || (s.hits ? `${s.hits}連擊` : '') || (s.applyDebuff ? `附加${s.applyDebuff.name}(${s.applyDebuff.description}, ${formatDebuffDuration(s.applyDebuff)})` : '') || '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ color: 'var(--text-primary)', margin: '32px 0 12px', fontFamily: 'var(--font-display)' }}>
        基礎魔法學習限制
      </h3>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead>
            <tr>
              <th>職業</th>
              <th>最高魔法等級</th>
              <th>最多可學技能數</th>
              <th>學習條件</th>
            </tr>
          </thead>
          <tbody>
            {WIKI_CLASS_ORDER.map(cls => {
              const r = CLASS_MAGIC_RESTRICTIONS[cls];
              const none = r.maxSkills === 0;
              return (
                <tr key={cls}>
                  <td>{CLASS_LABELS[cls]}</td>
                  <td className="cell-number">{none ? '—' : r.maxLevel}</td>
                  <td className="cell-number">{none ? '—' : r.maxSkills}</td>
                  <td>{getBasicMagicLearnText(cls)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 style={{ color: 'var(--text-primary)', margin: '32px 0 12px', fontFamily: 'var(--font-display)' }}>
        職業專屬技能
      </h3>
      <p style={{ color: 'var(--text-secondary)', margin: '0 0 12px', fontSize: 'var(--fs-sm)' }}>
        技能等級由星盤的「等級 +1」節點決定：學會為 I，最高 III（威力、持續、冷卻、效果欄黃色數字依序為 I／II／III）。
        冷卻依等級：III 為表列冷卻，I＝III ÷ 0.8，II＝I 再少 10%；裂傷斬、血濺咒殺、精準射擊、火矢附魔、鷹眼逐招指定。
        閃避反擊的反擊傷害、冷卻縮減的效果也依等級變化（見下方說明與效果欄）。
      </p>
      {WIKI_CLASS_ORDER.map(cls => {
        const skills = CLASS_SKILLS.filter(s => s.className === cls);
        return (
          <div key={cls} style={{ marginBottom: 24 }}>
            <h4 style={{ color: 'var(--accent-gold)', marginBottom: 8 }}>{CLASS_LABELS[cls]}</h4>
            <div className="wiki-table-wrap">
              <table className="wiki-table">
                <thead>
                  <tr>
                    <th>名稱</th>
                    <th>階級</th>
                    <th>需求等級</th>
                    <th>類型</th>
                    <th>屬性</th>
                    <th>目標</th>
                    <th>射程</th>
                    <th>威力</th>
                    <th>{usesRage(cls) ? '怒氣' : 'MP'}</th>
                    <th>冷卻(秒)</th>
                    <th>持續</th>
                    <th>效果</th>
                  </tr>
                </thead>
                <tbody>
                  {skills.map(s => (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong></td>
                      <td className="cell-number">{s.classLevel}</td>
                      <td className="cell-number">{s.requiredLevel}</td>
                      <td>{TYPE_LABELS[s.skill.type]}</td>
                      <td><span className={`wiki-badge wiki-badge-${s.skill.element}`}>{ELEMENT_LABELS[s.skill.element]}</span></td>
                      <td><LevelText texts={skillsByLevel({ ...s.skill, lastUsedAt: 0 }).map(classTargetText)} /></td>
                      <td>{formatSkillRange(s.skill) || '-'}</td>
                      <td className="cell-number">
                        {s.skill.physicalSnapshot
                          ? <><LevelValues values={powersByLevel({ ...s.skill, lastUsedAt: 0 })} /> + 物理傷害</>
                          : s.skill.power
                            ? <LevelValues values={powersByLevel({ ...s.skill, lastUsedAt: 0 })} />
                            : s.skill.hits ? <>同普攻</> : '-'}
                      </td>
                      <td className="cell-number">{usesRageCost(s.skill) ? rageCostText(s.skill) : s.skill.mpCost}</td>
                      <td className="cell-number">
                        {hasStarCooldown(s.skill)
                          ? <LevelValues values={cooldownsByLevel({ ...s.skill, lastUsedAt: 0 })} />
                          : (s.skill.cooldown / 1000).toFixed(1)}
                      </td>
                      <td><LevelText texts={buffDurationsByLevel({ ...s.skill, lastUsedAt: 0 })} /></td>
                      <td><LevelText texts={skillsByLevel({ ...s.skill, lastUsedAt: 0 }).map(getClassSkillEffect)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {CLASS_SKILL_NOTES[cls] && <div className="wiki-section-note">{CLASS_SKILL_NOTES[cls]}</div>}
          </div>
        );
      })}

      <StatusGroupsSection />
    </div>
  );
}

/** 狀態種類：共用同一種狀態的技能／道具（`24-buff-debuff.md` § 24.3） */
function StatusGroupsSection() {
  const groups = useMemo(() => sharedStatusGroups(), []);
  return (
    <>
      <h3 style={{ color: 'var(--text-primary)', margin: '32px 0 12px', fontFamily: 'var(--font-display)' }}>
        狀態種類
      </h3>
      <p style={{ color: 'var(--text-secondary)', margin: '0 0 12px', fontSize: 'var(--fs-sm)' }}>
        同一種狀態同時只會有一個：後施放的覆蓋前者，數值與持續時間都換成後者的（例：強化加速術之後再開加速術，攻速從 +40% 變回 +33%），隊友施放的全隊增益也一樣。
        暈眩這類控場、流血這類持續傷害例外：效果還在時同類施放不上去。
        不同種類的狀態可以同時存在；下表以外的技能狀態各自一類，不會互蓋。職業技能的效果為等級 III 的數值。
      </p>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead>
            <tr>
              <th>狀態種類</th>
              <th>規則</th>
              <th>技能／道具</th>
              <th>來源</th>
              <th>效果</th>
            </tr>
          </thead>
          <tbody>
            {groups.flatMap(g => g.sources.map((s, i) => (
              <tr key={`${g.target}:${g.category}:${s.name}`} data-status-category={g.category}>
                {i === 0 && <td rowSpan={g.sources.length}><strong>{g.label}</strong><br />（{g.target === 'self' ? '自身' : '怪物'}）</td>}
                {i === 0 && <td rowSpan={g.sources.length}>{g.refreshable ? '後施放覆蓋' : '效果中不能再施加'}</td>}
                <td>{s.name}</td>
                <td>{s.owner}</td>
                <td>{s.effect}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function getClassSkillEffect(skill: Skill): string {
  const parts: string[] = [];
  if (skill.requiredWeaponType) {
    parts.push(`【需${WEAPON_TYPE_LABELS[skill.requiredWeaponType] ?? skill.requiredWeaponType}】`);
  }
  if (skill.description) {
    parts.push(skill.description);
  }
  if (skill.buffEffect) {
    parts.push(skill.buffEffect);
  } else if (skill.hits) {
    parts.push(`${skill.hits}連擊`);
  }
  if (skill.applyDebuff) {
    parts.push(`附加${skill.applyDebuff.name}(${skill.applyDebuff.description}, ${formatDebuffDuration(skill.applyDebuff)})`);
  }
  if (skill.selfBuff) {
    parts.push(`自身增益：${formatSelfBuff(skill)}`);
  }
  return parts.join(' ');
}
