import { SkillTagText } from '../../components/SkillTagList';
import { ABILITY_DEFINITIONS, ABILITY_CHANCE, ABILITY_MIN_TIER, formatAbilityTemplateParts, type AbilityGroup } from '../../models/ability';
import './WikiTable.css';

const GROUP_LABELS: Record<AbilityGroup, string> = { weapon: '武器', accessory: '飾品（項鍊、戒指）' };

/** 一組技能：技能／效果（數值以區間代入） */
export function AbilityPoolTable({ group }: { group: AbilityGroup }) {
  const rows = ABILITY_DEFINITIONS.filter(d => d.group === group);
  return (
    <div className="wiki-table-wrap">
      <table className="wiki-table">
        <thead>
          <tr>
            <th>技能</th>
            <th>效果</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(d => (
            <tr key={d.type}>
              <td>{d.name}</td>
              <td>
                {formatAbilityTemplateParts(d).map((p, i) => (p.range
                  ? <span key={i} className="wiki-range">{p.text}</span>
                  : <SkillTagText key={i} text={p.text} />))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 隨機技能整節（`43-wiki-system.md`）：取得規則 + 各組技能。詞綴頁列兩組，武器頁列武器組，防具頁列飾品組 */
export function AbilitySection({ groups }: { groups: AbilityGroup[] }) {
  return (
    <section className="wiki-section">
      <h3 className="wiki-section-title">隨機技能</h3>
      <ul className="wiki-section-note" style={{ marginTop: 0, paddingLeft: 20 }}>
        <li>T{ABILITY_MIN_TIER} 以上的武器、項鍊、戒指可帶 <strong>1 條隨機技能</strong>，取得當下決定。武器是攻擊類，項鍊與戒指共用防禦類。</li>
        <li>商店購買 {ABILITY_CHANCE}%、數值最弱；怪物與 Boss 掉落 {ABILITY_CHANCE}%、數值隨機；鐵匠鋪製作必定帶，由玩家指定、數值最弱。</li>
        <li>從該組的技能中均等抽一種；戰士不會抽到低魔回復。</li>
        <li>不吃品質；腐化印記以外的印記都無法變更（腐化的「數值極值」會把參數推到最好或最差），也能在鐵匠鋪用技能結晶更換；素質需求未滿足時一併凍結。</li>
        <li>項鍊與戒指帶到同一種技能時只有一件生效、不加總：比第一個參數（越小越好的取小），同值依 項鍊 → 戒指 1 → 戒指 2；未生效的那件在裝備說明劃線。</li>
      </ul>
      {groups.map(group => (
        <div key={group}>
          <h4 className="wiki-section-subtitle">{GROUP_LABELS[group]}</h4>
          <AbilityPoolTable group={group} />
        </div>
      ))}
    </section>
  );
}
