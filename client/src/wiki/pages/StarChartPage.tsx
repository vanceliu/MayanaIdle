/**
 * Wiki 星盤頁（`43-wiki-system.md`、`56-star-chart.md`）：規則、節點數值、技能等級、命星與配點模擬。
 * 數值一律讀 model 常數。
 */
import { Link } from 'react-router-dom';
import '../components/WikiTable.css';
import {
  KEYSTONE_CAP, STAR_CHART_UNLOCK_LEVEL, STAR_CLASS_ORDER, STAR_FLAG_LABEL, STAR_NODES,
  starPoints, starRefundCostPerPoint, type StarNode,
} from '../../models/starChart';
import { STAR_POINT_VALUE, starAreaOf } from '../../models/starBoardV2';
import { CLASS_SKILL_LEVEL_SCALE } from '../../models/skillStar';
import { CLASS_NAMES_ZH } from '../../models/character';
import { LEVEL_CAP } from '../../systems/levelUp';
import { COOLDOWN_REDUCTION_CAP } from '../../systems/combat';
import { StarChartPlanner } from '../../components/StarChartPlanner';
import { starEffectDisplay } from '../../models/starDisplay';

const SECTION_TITLE = { color: 'var(--accent-gold)', fontFamily: 'var(--font-display)', marginBottom: 12 } as const;
const CARD = { background: 'var(--bg-card)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 } as const;
const CARD_TEXT = { color: 'var(--text-primary)', fontSize: 'var(--fs-sm)', lineHeight: 2 } as const;
const NORMAL_CAP = 100;
/** 中心命星的半徑上限（盤面座標）；以外為外緣 */
const CENTER_RADIUS = 400;

const V = STAR_POINT_VALUE;
const POINT_ROWS: [string, string][] = [
  ['屬性', `+${V.attr}`],
  ['攻擊力／魔法攻擊', `+${V.atkPct}%`],
  ['防禦力', `+${V.defPct}%`],
  ['最大 HP %', `+${V.hpPct}%`],
  ['最大 MP %（戰士為怒氣獲得 %）', `+${V.mpPct}%`],
  ['命中', `+${V.hit}`],
  ['迴避值', `+${V.evasion}（100 迴避值＝1% 迴避率）`],
  ['冷卻縮減', `+${V.cdrPct}%（與詞綴、buff、智力合計上限 ${COOLDOWN_REDUCTION_CAP}%）`],
  ['手持某類武器時攻擊力／魔法攻擊', `+${V.weapon}%`],
  ['條件傷害（對帶某減益的目標、對 Boss 等）', `+${V.conditional}%`],
  ['攻速', `+${V.attackSpeedPct}%`],
  ['爆擊率', `+${V.critPct}%`],
  ['爆擊傷害', `+${V.critDmgPct}%`],
  ['元素傷害（該元素）', `+${V.element}%`],
  ['治癒量／護盾吸收量', `+${V.healPct}%`],
];

/** 命星位置：職業盤、中心，或外緣所在職業區 */
function keystoneArea(n: StarNode): string {
  if (n.classId) return `${CLASS_NAMES_ZH[n.classId]}職業盤`;
  if (Math.hypot(n.x, n.y) < CENTER_RADIUS) return '中心';
  return `外緣（${CLASS_NAMES_ZH[starAreaOf(n.x, n.y)]}區）`;
}

const scales = (s: readonly number[]) => s.map(v => `${Math.round(v * 100)}%`).join('／');
const classOrderText = STAR_CLASS_ORDER.map(c => CLASS_NAMES_ZH[c]).join('、');

export function StarChartPage() {
  const keystones = STAR_NODES.filter(n => n.kind === 'keystone');
  return (
    <div>
      <h2 className="wiki-page-title">星盤</h2>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>概要</h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>
            星盤分兩盤：六職業共用的<b>共通盤</b>，與各職業自己的<b>職業盤</b>（職業技能線）；兩盤共用同一份點數，視窗上方分頁切換。<br />
            共通盤依主屬性分三區：力量區（戰士、騎士）、敏捷區（盜賊、妖精）、智力區（元素師、牧師），起點順時針為 {classOrderText}。
            從職業起點出發沿連線點亮節點；可以跨進其他職業的區域，代價是路上的點數。<br />
            Lv.{STAR_CHART_UNLOCK_LEVEL} 開放，起點自動點上；之後每升一級得 1 點，Lv.N 共 N − {STAR_CHART_UNLOCK_LEVEL - 1} 點
            （Lv.{NORMAL_CAP} 為 {starPoints(NORMAL_CAP)} 點，硬上限 Lv.{LEVEL_CAP} 為 {starPoints(LEVEL_CAP)} 點）。<br />
            點節點與取消節點都先是草稿，按「確認」才生效；退回已確認的節點要付洗點費：每點＝角色等級 × {starRefundCostPerPoint(1).toLocaleString()} 金幣。
          </p>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>節點</h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>
            星點：單一效果。星座：主題效果（手持某類武器時、對某狀態的目標、某元素傷害等）。命星：改變規則的效果，必帶代價；兩盤合計最多同時點 {KEYSTONE_CAP} 顆；命星是終點，不能經命星走到其他節點。<br />
            職業起點沒有效果，分兩路：攻擊路（主屬性、輸出%）與防禦路（體質或精神、防禦），各 4 星點接 1 個星座。
            過路的星點為屬性與基本數值（HP%、防禦力%、命中、迴避值等）交錯；跨進其他職業區的路段只有基本數值，且多 1 點。<br />
            節點顏色：力量紅、敏捷綠、智力藍、精神淺藍、體質粉紅，兩種屬性左右各半，其餘白色。
          </p>
        </div>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead><tr><th>星點效果</th><th>數值</th></tr></thead>
            <tbody>{POINT_ROWS.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>職業盤與技能等級</h3>
        <div style={CARD}>
          <p style={CARD_TEXT}>
            職業技能由職業盤學會：每招一條技能線，點「生效」節點即學會（等級 I），之後分岔只能走一條：
            原支「等級 +1 → 等級 +1 → 強化效果」，或分支「分支效果 → 等級 +1 → 等級 +1」；兩條都能升到 III（技能名稱後顯示，例如盾擊(II)）。
            戰士每招有兩條分支（智力分支、怒氣分支；旋風斬的怒氣分支名為血量分支），另有雙持線（Lv.30）。<br />
            生效節點有等級門檻：n 級職業技能需 Lv.n×10；同職業同級的職業技能只能學一個。<br />
            職業技能的傷害、治癒、護盾與輔助效果：I／II／III 為 III 數值的 {scales(CLASS_SKILL_LEVEL_SCALE)}；
            冷卻 I 為表列 ÷ 0.8，II 再 −10%，III 回到表列。<br />
            逐招例外：盾擊暈眩、鋼鐵護盾減傷、復仇之刃攻擊力上限、火矢附魔火傷、束縛箭定身、穿透箭雨無視防禦有專屬的 I／II／III 數值；
            精準射擊、火矢附魔、鷹眼的持續時間 100／200／300 秒；血濺咒殺的技能攻擊力不打折，改以隨機打擊次數與 HP 消耗區分（1 下／25%、2 下／20%、4 下／15%）；
            閃避反擊的反擊普攻傷害 ×0.3／×0.6／×1；冷卻縮減 −10%／−20%／−30%；
            裂傷斬、血濺咒殺、精準射擊、火矢附魔、鷹眼的冷卻 I／II／III 逐招指定。<br />
            基礎魔法沒有等級，星盤不強化；技能說明的分類為基礎攻擊魔法、基礎回復魔法、基礎護盾增益魔法。<br />
            各技能每一級的實際數值見 <Link className="wiki-link" to="/wiki/skills">技能頁</Link>。
          </p>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>命星</h3>
        <div className="wiki-table-wrap">
          <table className="wiki-table">
            <thead><tr><th>命星</th><th>位置</th><th>效果與代價</th></tr></thead>
            <tbody>
              {keystones.map(k => (
                <tr key={k.id}>
                  <td>{k.name}</td>
                  <td>{keystoneArea(k)}</td>
                  <td style={{ textAlign: 'left' }}>
                    {[...(k.flags ?? []).map(f => STAR_FLAG_LABEL[f]), ...k.effects.map(e => starEffectDisplay(e))].join('；')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h3 style={SECTION_TITLE}>配點模擬</h3>
        <p style={{ ...CARD_TEXT, color: 'var(--text-secondary)' }}>
          選職業與等級試點，上方分頁切換共通盤與職業盤，滑鼠移到節點上看內容；這裡的配點不會存進角色。左上篩選欄輸入文字（如 HP、體質、命星）會標出符合的節點。
        </p>
        <StarChartPlanner />
      </section>
    </div>
  );
}
