import {
  BASE_CHARACTER_DEFENSE,
  CLASS_BASE_DODGE,
  DAMAGE_REDUCTION_CAP,
  ELEMENT_COUNTER,
  ELEMENT_COUNTER_BONUS,
  INT_SKILL_DAMAGE_PERCENT_PER_2,
  MAGIC_ATTACK_PERCENT_PER_POINT,
  MAGIC_DEFENSE_CAP,
  MAGIC_DEFENSE_PER_PERCENT,
  MAGIC_DEFENSE_CONTRIBUTION_CAP,
} from '../../systems/combat';
import { ACCESSORY_MAGIC_RESIST_PER_LEVEL } from '../../systems/enhancement';
import { EVASION_POINTS_PER_PERCENT } from '../../models/affix';
import '../components/WikiTable.css';
import { ELEMENT_LABELS, type ElementType } from '../../models/monster';

/** 減傷／迴避等上限直接引用 `systems/combat.ts` 的常數，避免與實作 drift。 */
const MONSTER_DEFENSE_CAP = DAMAGE_REDUCTION_CAP;
const CRIT_RATE_CAP = 75;
const DODGE_CAP = 35;
const BLOCK_RATE_CAP = 50;
const BASE_ATTACK_INTERVAL_MS = 1200;
const MIN_ATTACK_INTERVAL_MS = 300;


/** 克制／被克制關係由 `ELEMENT_COUNTER` 反推；光闇互克不算被克制。 */
const ELEMENT_COUNTER_ROWS = Object.entries(ELEMENT_COUNTER).map(([attack, beats]) => ({
  attack,
  beats,
  beatenBy: Object.keys(ELEMENT_COUNTER).find(
    other => ELEMENT_COUNTER[other] === attack && other !== beats,
  ),
}));

function ElementBadge({ element }: { element: string }) {
  return <span className={`wiki-badge wiki-badge-${element}`}>{ELEMENT_LABELS[element as ElementType]}</span>;
}

const sectionStyle = { marginBottom: 32 } as const;
const headingStyle = {
  color: 'var(--accent-gold)',
  fontFamily: 'var(--font-display)',
  marginBottom: 12,
} as const;
const boxStyle = {
  background: 'var(--bg-card)',
  padding: 16,
  borderRadius: 'var(--radius-md)',
  marginBottom: 12,
} as const;
const formulaStyle = {
  color: 'var(--text-primary)',
  fontFamily: 'var(--font-mono)',
  fontSize: 'var(--fs-sm)',
  lineHeight: 2,
} as const;
const noteStyle = {
  color: 'var(--text-secondary)',
  fontSize: 'var(--fs-sm)',
  lineHeight: 1.7,
} as const;

function Section({
  title,
  formula,
  note,
}: {
  title: string;
  formula: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <section style={sectionStyle}>
      <h3 style={headingStyle}>{title}</h3>
      <div style={boxStyle}>
        <p style={formulaStyle}>{formula}</p>
      </div>
      {note && <p style={noteStyle}>{note}</p>}
    </section>
  );
}

export function CombatPage() {
  return (
    <div>
      <h2 className="wiki-page-title">戰鬥計算</h2>

      <Section
        title="物理攻擊（普通攻擊）"
        formula={
          <>
            武器傷害 = 隨機 floor(W/2) ~ W，W = 白字(依怪物體型) + 強化等級　※ 每下各擲一次
            <br />
            基礎傷害 = 武器傷害 + 屬性加成(近戰 有效STR/2、弓 有效AGI/2) + 額外攻擊
            <br />
            　　　　　+ 材質種族克制 + 元素克制 + 火矢附魔(弓；帶火矢附魔強化時任何武器)
            <br />
            傷害 = floor(基礎傷害 × (1 + 攻擊力%/100))
            <br />
            傷害 = floor(傷害 × (1 + (普攻元素% + 目標元素下降%)/100))　※ 武器有元素或火矢附魔時
            <br />
            傷害 = floor(傷害 × (2.0 + 爆擊傷害%/100))　※ 爆擊時
            <br />
            傷害 = max(1, floor(傷害 × (100 - 怪物減傷) / 100))
            <br />
            最終傷害 = 虛弱中則再 × 0.8
          </>
        }
        note={
          <>
            怪物減傷 = min(怪物防禦, {MONSTER_DEFENSE_CAP})，防禦下降類 debuff 會先降低怪物防禦。
            虛弱 debuff 作用於<strong>最終傷害</strong>，在所有乘區與防禦減傷之後才套用。
          </>
        }
      />

      <Section
        title="技能攻擊（魔法）"
        formula={
          <>
            INT加成 = floor(技能攻擊力 × (有效INT / 2 × {INT_SKILL_DAMAGE_PERCENT_PER_2 / 100}))
            <br />
            基礎傷害 = floor(技能攻擊力 × (1 + 裝備魔法攻擊 × {MAGIC_ATTACK_PERCENT_PER_POINT}/100)) + INT加成 + 元素克制
            <br />
            傷害 = floor(基礎傷害 × (1 + (技能元素% + 目標元素下降%)/100))　※ 技能有元素時
            <br />
            最終傷害 = max(1, floor(傷害 × (100 - 怪物減傷) / 100))
          </>
        }
        note={
          <>
            技能<strong>必定命中</strong>，不做命中判定。魔法技能<strong>不會爆擊</strong>（物理快照技能見下一節）。裝備魔法攻擊是<strong>乘在技能攻擊力上的乘區</strong>（每 1 點 +{MAGIC_ATTACK_PERCENT_PER_POINT}%，魔攻 39 → ×{1 + 39 * MAGIC_ATTACK_PERCENT_PER_POINT / 100}）；法杖是魔攻的主要來源，不進 INT 倍率；
            攻擊力%與元素刻印%詞綴不影響魔法傷害。
            技能傷害不受虛弱影響（虛弱只作用於依物理公式計算的傷害）。
          </>
        }
      />

      <Section
        title="技能攻擊（物理快照）"
        formula={
          <>
            基礎傷害 = floor(技能攻擊力 × (1 + 裝備魔法攻擊 × {MAGIC_ATTACK_PERCENT_PER_POINT}/100)) + INT加成 + 元素克制　※ 與上一節相同
            <br />
            武器傷害 = 隨機 floor(W/2) ~ W，W = floor((小怪傷害 + 大怪傷害) / 2) + 強化　※ 每次施放擲一次
            <br />
            基礎物理傷害 = floor((武器傷害 + 額外攻擊 + 屬性加成) × (1 + 攻擊力%/100))
            <br />
            傷害 = 基礎傷害 + 基礎物理傷害
            <br />
            傷害 = floor(傷害 × (2.0 + 爆擊傷害%/100))　※ 爆擊時
            <br />
            最終傷害 = max(1, floor(傷害 × (100 - 怪物減傷) / 100))
          </>
        }
        note={
          <>
            適用技能：<strong>盾擊、裂傷斬、挑釁怒吼、衝鋒突進、復仇之刃</strong>（騎士）、<strong>束縛箭、後躍射擊</strong>（妖精）、<strong>背刺</strong>（盜賊）。
            <br />
            <strong>不吃</strong>：元素刻印%、武器材質種族克制。
            與魔法技能相同<strong>必定命中</strong>；與魔法技能不同，<strong>會爆擊</strong>（整招套用爆擊倍率），之後套用怪物防禦減傷。
            虛弱 debuff 只作用於基礎物理傷害那一段。
          </>
        }
      />

      <Section
        title="命中率"
        formula={
          <>
            命中率 = 80 + AGI加成(有效AGI/3) + 武器攻擊成功 + 等級差(玩家Lv - 怪物Lv)
            <br />
            　　　　+ 種族命中buff + 命中buff - 怪物迴避(固定 5)
            <br />
            武器攻擊成功 = 武器基礎值 + floor(強化等級 / 2)
            <br />
            命中率上限：95%　下限：5%
          </>
        }
      />

      <Section
        title="玩家防禦減傷"
        formula={
          <>
            最終防禦 = max(0, floor((裝備防禦合計 + buff 防禦) × (1 + 防禦力%/100) × (1 - 詛咒%/100)) + {BASE_CHARACTER_DEFENSE})
            <br />
            <br />
            物理減傷率 = min(最終防禦, {DAMAGE_REDUCTION_CAP})
            <br />
            魔法減傷率 = min( min(最終防禦, {MAGIC_DEFENSE_CAP}) ÷ {MAGIC_DEFENSE_PER_PERCENT} +
            魔法抗性, {DAMAGE_REDUCTION_CAP} )
            <br />
            <br />
            傷害 = max(1, floor(怪物傷害 × (100 - 減傷率) / 100))
            <br />
            傷害 = max(1, floor(傷害 × (100 - buff減傷%) / 100))　※ 與防禦減傷為乘算
          </>
        }
        note={
          <>
            <strong>裝備防禦對魔法每 {MAGIC_DEFENSE_PER_PERCENT} 點只給 1%</strong>，防禦 {MAGIC_DEFENSE_CAP} 封頂、最多貢獻 {MAGIC_DEFENSE_CONTRIBUTION_CAP}%，
            不足的部分要靠魔法抗性補。物理與魔法的總減傷上限相同，都是 {DAMAGE_REDUCTION_CAP}%。
            <br />
            <strong>角色初始防禦為 {BASE_CHARACTER_DEFENSE}</strong>，前 {Math.abs(BASE_CHARACTER_DEFENSE)} 點裝備防禦形同填坑。
            它在百分比加成之後才扣，所以防禦力%詞綴不會放大這個負值；最終防禦夾底於 0，
            裸裝也不會承受超過 100% 的傷害。
          </>
        }
      />

      <Section
        title="魔法抗性"
        formula={
          <>
            魔法抗性 = floor(有效SPI / 2)　　　　　　　※ 精神每 2 點 +1%
            <br />
            　　　　　+ 飾品強化等級 × {ACCESSORY_MAGIC_RESIST_PER_LEVEL}　※ 項鍊／戒指，每 +1 給 {ACCESSORY_MAGIC_RESIST_PER_LEVEL}%
            <br />
            　　　　　+ 魔法抗性詞綴　　　　　　　　　※ 項鍊／戒指／上衣／斗篷／副手
          </>
        }
        note={
          <>
            魔法抗性有兩個用途：一是加進上面的<strong>魔法減傷率</strong>；
            二是降低怪物對你施加 <strong>詛咒／虛弱／減速／沉默</strong> 的機率
            —— 怪物的基礎觸發率命中後，再以 min(魔法抗性, 100)% 判定是否抵抗。
            <br />
            中毒／流血／暈眩不受魔法抗性影響，只能靠免疫或抵抗詞綴。
          </>
        }
      />

      <Section
        title="迴避率"
        formula={
          <>
            基礎迴避 = 盜賊 {CLASS_BASE_DODGE.thief}% / 其他職業 {CLASS_BASE_DODGE.knight}%
            <br />
            AGI迴避 = 有效AGI / 3
            <br />
            防禦溢出迴避 = (總防禦 - {DAMAGE_REDUCTION_CAP}) / 5　※ 總防禦 &gt; {DAMAGE_REDUCTION_CAP} 時
            <br />
            迴避詞綴 = 迴避值合計 / {EVASION_POINTS_PER_PERCENT}　※ {EVASION_POINTS_PER_PERCENT} 迴避值 = 1%
            <br />
            迴避率 = 基礎迴避 + AGI迴避 + 防禦溢出迴避 + 迴避詞綴 + 迴避 buff
            <br />
            迴避率上限：{DODGE_CAP}%
          </>
        }
        note={
          <>
            物理與魔法攻擊都可以迴避，成功迴避時傷害為 0。
            詳細狀態的迴避率超過上限時，括號內為未封頂的實際值，超出的部分沒有效果，可把迴避詞綴換成其他詞綴。
            武器的命中下降詞綴另加在上限之後，只對被施加的怪物有效。
          </>
        }
      />

      <Section
        title="爆擊"
        formula={
          <>
            爆擊率 = min({CRIT_RATE_CAP}, 5 + 爆擊率詞綴 + buff)
            <br />
            爆擊倍率 = 2.0 + 爆擊傷害% / 100
          </>
        }
        note={<>爆擊在防禦減傷「之前」套用。會爆擊的有：普攻、三連射、物理快照技能（盾擊、裂傷斬、挑釁怒吼、衝鋒突進、復仇之刃、束縛箭、後躍射擊、背刺），共用同一組爆擊數值；其餘魔法技能不爆擊。</>}
      />

      <Section
        title="格擋"
        formula={
          <>
            格擋率 = min({BLOCK_RATE_CAP}, 副手基礎格擋 + 格擋率詞綴 + 格擋 buff)
            <br />
            格擋時傷害減半
          </>
        }
        note={<>副手基礎格擋來自盾牌與臂甲。格擋在防禦減傷「之後」才判定。</>}
      />

      <Section
        title="攻擊速度"
        formula={
          <>
            基礎攻速間隔 = {BASE_ATTACK_INTERVAL_MS}ms
            <br />
            實際間隔 = floor({BASE_ATTACK_INTERVAL_MS} / (1 + 攻速%/100))
            <br />
            最低間隔：{MIN_ATTACK_INTERVAL_MS}ms
          </>
        }
        note={<>加速 buff 與減速 debuff 的百分比先相加，再一次換算成間隔。</>}
      />

      <section>
        <h3 style={headingStyle}>元素克制關係</h3>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead>
              <tr>
                <th>攻擊屬性</th>
                <th>克制（+{ELEMENT_COUNTER_BONUS.advantage}）</th>
                <th>被克制（+{ELEMENT_COUNTER_BONUS.disadvantage}）</th>
              </tr>
            </thead>
            <tbody>
              {ELEMENT_COUNTER_ROWS.map(row => (
                <tr key={row.attack}>
                  <td><ElementBadge element={row.attack} /></td>
                  <td><ElementBadge element={row.beats} /></td>
                  <td>{row.beatenBy ? <ElementBadge element={row.beatenBy} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ ...noteStyle, marginTop: 10 }}>
          元素克制是固定的額外攻擊，加算至基礎傷害：克制 +{ELEMENT_COUNTER_BONUS.advantage}、
          被克制 +{ELEMENT_COUNTER_BONUS.disadvantage}，其餘組合（同屬性、目標無屬性、無克制關係）
          +{ELEMENT_COUNTER_BONUS.neutral}。攻擊方無屬性時一律 +0。
        </p>
      </section>
    </div>
  );
}
