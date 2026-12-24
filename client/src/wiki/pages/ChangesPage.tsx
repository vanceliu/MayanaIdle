import { Link, Navigate, useParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import '../components/WikiTable.css';
import { WikiBackLink } from '../components/WikiBackLink';
import { KEYSTONE_CAP, STAR_CHART_UNLOCK_LEVEL, STAR_SKILL_LEVEL_CAP, starPoints, starRefundCostPerPoint } from '../../models/starChart';
import { RAGE_DECAY_DELAY_MS, RAGE_DECAY_PER_SECOND, RAGE_MAX } from '../../models/rage';
import { EQUIP_ATTACH_GOLD_COST } from '../../models/equipAttach';
import { ABILITY_CRYSTAL_COST_PER_TIER } from '../../models/abilityCrystal';
import { DESTROYED_GEAR_SELL_PRICE } from '../../models/equipment';
import { CRAFT_SIGIL_UNIT_VALUE, SIGIL_QUEST_EXCHANGE_RATE } from '../../models/adventurerQuest';
import { resolveSkill, skillAtStarLevel } from '../../models/skillStar';
import { instantiateFromTemplate } from '../../models/skillTemplate';
import { ABILITY_DEFINITIONS, type AbilityType } from '../../models/ability';
import { CLASS_SKILLS } from '../../models/classSkills';
import { EQUIPMENT_SEEDS } from '../../db/seed/equipmentSeeds';
import { FOLLOW_LEADER_STOP_DISTANCE, FOLLOW_MODE_LABELS } from '../../models/scriptEngine';
import { LUCKY_DROP_MULTIPLIER, LUCKY_POTION_DURATION_MS, LUCKY_POTION_ITEM_ID } from '../../models/luckyPotion';
import { ACCOUNT_REWARDS } from '../../db/seed/accountRewards';
import { CHAT_BUFFER, CHAT_RETENTION_MS } from '../../stores/chatStore';
import { CLASS_SKILL_LEVEL_SCALE } from '../../models/skillStar';
import { UPDATE_RELOAD_SECONDS } from '../../components/TitleScreen';
import { TIMED_UNIQUE_SPAWN_BASE_CHANCE } from '../../systems/globalRates';
import { TIMED_UNIQUE_SLOT_MINUTES } from '../../systems/uniqueSpawn';
import { DUAL_STRIKE_DAMAGE_PERCENT, DUAL_WIELD_ATTACK_SPEED_PERCENT, SHIELD_EDGE_BLOCK_PENALTY, SHIELD_EDGE_DEFENSE_PERCENT } from '../../systems/combat';

const SECTION_TITLE = { color: 'var(--accent-gold)', fontFamily: 'var(--font-display)', marginBottom: 12 } as const;
const CARD = { background: 'var(--bg-card)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 } as const;
const CARD_TEXT = { color: 'var(--text-primary)', fontSize: 'var(--fs-sm)', lineHeight: 2 } as const;
const WRAP_TEXT = { whiteSpace: 'normal', textAlign: 'left' } as const;

/** Season 1 星盤開放等級（Lv N 共 N − 29 點） */
const SEASON1_STAR_UNLOCK_LEVEL = 30;
/** Season 1 洗點費用：每點＝等級 × 此值 */
const SEASON1_STAR_REFUND_PER_LEVEL = 1000;
/** Season 2 新增的隨機技能（`07-affix-ability.md` § 7S.5） */
const NEW_ABILITIES: AbilityType[] = ['momentum', 'crit_frenzy', 'executioner', 'kill_heal', 'riposte'];
const ROMAN = ['I', 'II', 'III'];

/** 改版資訊列表，新版本加在最前面（`43-wiki-system.md` § 4.15） */
interface ChangeLog { version: string; category: string; summary: string }
const CHANGE_LOGS: ChangeLog[] = [
  { version: '1.0.9', category: 'Season 2', summary: '聖誕節活動的指定地圖改為每 6 小時（0／6／12／18 點）輪換，地圖增加為 T4 2 張、T5 3～4 張、T6 1 張' },
  { version: '1.0.8', category: 'Season 2', summary: '聖誕節活動（12/24～12/31 12:59）：每天指定地圖的怪物掉 T4～T6 聖誕襪，10 個換同階裝備、30 個換同階武器，背包使用可開禮物；Wiki 新增活動頁、技能頁新增狀態種類' },
  { version: '1.0.7', category: 'Season 2', summary: '星盤旋風斬怒氣分支改為血量分支：每下對範圍內每隻造成當下 HP 5.5% 的傷害（滿血時最高；必定命中、不爆擊、無視防禦減傷），持續改回 5 秒、怒氣消耗改回 30' },
  { version: '1.0.6', category: 'Season 2', summary: '星盤旋風斬怒氣分支怒氣消耗 30 → 15、5 下改在 4 秒內打完、命中不再獲得怒氣，狂戰（星座）受到傷害 +8% → +5%，貪婪之星攻擊力、魔法攻擊 −12% → −8%' },
  { version: '1.0.5', category: 'Season 2', summary: '戰士詞綴「怒氣跑速」改為怒氣過半起越滿越快、Wiki 獨特材料與 Boss 素材的掉落列出出沒地圖、Wiki 地圖頁註明 Boss 與獨特魔物的出現方式與機率、改版資訊每一版都可以點進去看詳細內容' },
  { version: '1.0.4', category: 'Season 2', summary: '定時出現的獨特魔物改為必定出現（每 10 分鐘 1 隻；龍谷地間 3~4F、遠古地監 3~4F 每 15 分鐘一群）、星盤雙持／雙刃之星／盾鋒之星等說明寫出實際數值、雙刃精通改名雙刀精通、Wiki 戰士雙持說明更正' },
  { version: '1.0.3', category: 'Season 2', summary: '盜賊拿遠程武器時不能穿臂甲、換上不能搭配的武器時自動卸下臂甲、伺服器重啟後自動回到原角色' },
  { version: '1.0.2', category: 'Season 2', summary: '物理職業技能 I／II 級的技能攻擊力也隨等級打折（與物理段同為 ×0.3／×0.6）、旋風斬打完範圍內的怪後持續到 5 秒結束、版本更新時倒數 5 秒自動重新整理並回到原角色' },
  { version: '1.0.1', category: 'Season 2', summary: '起點攻擊路星座加強、嗜血與狂暴怒氣分支隨等級成長、交付印記任務改為只在 S 分頁並可交稀有印記、依序補滿多個 buff 可跳過空格' },
  { version: '1.0.0', category: 'Season 2', summary: '新職業戰士、星盤全面改版、職業魔法改由星盤取得、隨機技能改版、裝備附著、印記與掉落調整、拍賣場開放、自動天賦跟隨隊長、戰士與騎士 10 招、Season 1 回流獎勵（幸運藥水）' },
];

export function ChangesPage() {
  return (
    <div>
      <h2 className="wiki-page-title">改版資訊</h2>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead><tr><th>版本</th><th>分類</th><th>摘要</th></tr></thead>
          <tbody>
            {CHANGE_LOGS.map(log => (
              <tr key={log.version}>
                <td>{log.version in CHANGE_LOG_DETAILS ? <Link className="wiki-link" to={`/wiki/changes/${log.version}`}>{log.version}</Link> : log.version}</td>
                <td>{log.category}</td>
                <td style={WRAP_TEXT}>{log.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginBottom: 32 }}>
      <h3 style={SECTION_TITLE}>{title}</h3>
      <div style={CARD}><div style={CARD_TEXT}>{children}</div></div>
    </section>
  );
}

const wikiLink = (to: string, label: string) => <Link className="wiki-link" to={to}>{label}</Link>;

interface ChangeSection { title: string; items: ReactNode[]; see?: [string, string][] }

/** Season 1（0.9.18）→ Season 2（1.0.0）；S1 數值為歷史紀錄，S2 數值盡量讀常數 */
function season2Sections(): ChangeSection[] {
  const abilities = ABILITY_DEFINITIONS.filter(d => NEW_ABILITIES.includes(d.type));
  const s1Points = (lv: number) => lv - (SEASON1_STAR_UNLOCK_LEVEL - 1);
  const shoutScale = Math.round((CLASS_SKILLS.find(s => s.id === 'battle-shout')!.skill.partyScale ?? 1) * 100);
  const maceHeal = EQUIPMENT_SEEDS.filter(e => e.type === 'mace').map(e => e.healEffect ?? 0);
  const executeRange = CLASS_SKILLS.find(s => s.id === 'execute')!.skill.range;
  const returnReward = ACCOUNT_REWARDS.find(r => r.id === 'season1-return')!;
  const luckyAmount = returnReward.items.find(i => i.itemId === LUCKY_POTION_ITEM_ID)?.amount ?? 0;
  return [
    { title: '換季', items: [
      'Season 1 的角色封存為遺產，可查看當時的角色，並新增查看當時的星盤（唯讀）',
      '清空：角色、個人／帳號倉庫、公會、信箱、競技場、統計與排行榜、拍賣上架物品；帳號保留，角色名可重新使用',
    ] },
    { title: '回流獎勵', see: [['/wiki/items', '道具']], items: [
      `有 Season 1 角色的帳號，進入 Season 2 時信箱收到「${returnReward.title}」：幸運藥水 ×${luckyAmount}`,
      `幸運藥水：掉寶倍率 ×${LUCKY_DROP_MULTIPLIER}，每瓶上線時間 ${LUCKY_POTION_DURATION_MS / 3_600_000} 小時（離線不扣），效果中再喝會累加；可存個人／帳號倉庫，不可交易、拍賣、販售`,
    ] },
    { title: '新職業：戰士', see: [['/wiki/classes', '職業'], ['/wiki/skills', '技能']], items: [
      '職業 5 → 6，新增戰士；裝備範圍同騎士，可持盾',
      `沒有 MP，改用怒氣（上限 ${RAGE_MAX}）：被命中依實際傷害佔最大 HP 的比例得怒氣（每 1% 得 3 點），${RAGE_DECAY_DELAY_MS / 1000} 秒沒有獲得怒氣就每秒 −${RAGE_DECAY_PER_SECOND}`,
      '不能學基礎魔法；職業魔法 10 招：戰吼、怒擊、旋風斬、嗜血、破甲、斬殺、狂暴、震地猛擊、飛斧投擲、不屈',
      '震地猛擊（Lv50）、飛斧投擲（Lv60）、不屈（Lv70）與破甲、斬殺、狂暴同等級，可以同時學',
      '震地猛擊：朝前方 45° 扇形（長 3 格）最多 6 隻造成傷害並減速；飛斧投擲：射程 6 格的遠程物理攻擊，命中獲得怒氣；不屈：受到傷害 −30%，持續 10 秒',
      `斬殺：射程 ${executeRange} 格，躍至目標相鄰格後斬擊（已在相鄰格則原地斬）`,
      '怒擊、旋風斬、破甲的星盤怒氣分支改走普攻公式（吃武器元素與普攻加成，可能 MISS）；旋風斬怒氣分支每下隨機打範圍內 1 隻',
      '職業盤 Lv30 開放雙持（左右手輪流出手、攻速 +10%）',
      `戰吼為全隊技能：同地圖的隊友拿到施放者版本（含星盤強化與分支）${shoutScale}% 的效果，多個戰吼以最後施放的為準`,
      '戰士專屬詞綴：減少怒氣消耗、怒氣攻擊、怒氣上限、迴避怒氣、怒氣跑速；戰士取得的裝備不會帶 MP 類詞綴與低魔回復',
      '自動天賦新增條件「怒氣低於／高於 N」',
    ] },
    { title: '星盤', see: [['/wiki/star-chart', '星盤']], items: [
      `開放等級 Lv${SEASON1_STAR_UNLOCK_LEVEL} → Lv${STAR_CHART_UNLOCK_LEVEL}；Lv100 共 ${s1Points(100)} → ${starPoints(100)} 點；點數只有升級取得`,
      '一張盤 → 共通盤＋職業盤（兩個分頁），兩盤共用點數',
      '近戰側新增最大 MP 主題「鬥志」（戰士正前方外圈）：星點最大 MP／怒氣獲得 +1%，星座體質 +2、最大 MP／怒氣獲得 +3%',
      `洗點費用每點：等級 × ${SEASON1_STAR_REFUND_PER_LEVEL.toLocaleString()} → 等級 × ${starRefundCostPerPoint(1).toLocaleString()} 金幣`,
      '職業起點不再給主屬性，改為攻擊路、防禦路兩條路線',
      '新增節點數值：攻速、爆擊率、爆擊傷害、治癒量、護盾吸收量、格擋率',
      '新增條件型節點：持某類武器、對帶某減益的目標、對 Boss、對某元素怪、元素傷害、普攻／技能／持續傷害',
      '星座改為主題式（武器專精、震懾、放血、屠王者等），新增 5 個爆擊觸發星座',
      '技能線：學會後走「原支」（等級 +1、等級 +1、強化效果）或「分支」（分支效果、等級 +1、等級 +1），同一招只能走一條；戰士多一條「怒氣分支」',
      `職業技能 ${ROMAN.slice(0, STAR_SKILL_LEVEL_CAP).join('／')} 級，冷卻依等級（I 最長、III 為表列）；元素師冷卻縮減改為 10%／20%／30%，盜賊閃避反擊傷害改為 ×0.3／×0.6／×1`,
      '命星降為星座：狂戰、孤注、疾風之星（改名疾風之心）、碎玉，及各職業命星不屈、影刃、鷹隼、奧能、聖誓，數值下修',
      `新增命星：元素超載、精準一擊、必然爆擊，戰士雙刃之星、盾鋒之星；命星同時最多 ${KEYSTONE_CAP} 顆（兩盤合計）`,
    ] },
    { title: '職業技能', see: [['/wiki/skills', '技能']], items: [
      '職業技能書全部移除，不再掉落；魔法學院只教基礎魔法',
      '冒險者工會的「職業任務」移除，任務素材一併移除',
      '職業魔法改在星盤職業盤點取，退回節點就失去；1～7 級需 Lv 級數×10',
      '騎士新增 3 招（與衝鋒突進、血濺咒殺、復仇之刃同等級，可同時學）：橫掃（Lv50，前方 90° 扇形範圍攻擊）、守護誓言（Lv60，全隊受到傷害 −10%）、戰場復甦（Lv70，回復最大 HP 15%）',
      '盜賊閃避反擊只在手持近戰武器時觸發',
    ] },
    { title: '隨機技能', see: [['/wiki/crafting', '鐵匠鋪'], ['/wiki/affixes', '詞綴']], items: [
      '移除職業專屬的隨機技能池（33 種），效果移到星盤技能延伸；武器／飾品組內均等抽取',
      <>新增 {abilities.length} 種：{abilities.map(d => `${d.name}（${d.group === 'weapon' ? '武器' : '飾品'}）`).join('、')}</>,
      '飾品技能「怒氣」改名「堅毅」，效果不變',
      '技能結晶不再限制只能套到該職業可裝備的裝備',
    ] },
    { title: '裝備', see: [['/wiki/weapons', '武器'], ['/wiki/armor', '防具']], items: [
      '單手法杖 T4～T6 改為全職業可用（T7 仍限元素師／牧師）；騎士、妖精、盜賊的法杖階級上限 T3 → T6',
      '單手法杖物理攻擊下修（例：秘紋權杖 14 → 7、奧術權杖 12 → 5）',
      '臂甲開放妖精，戴臂甲時右手只能是雙刀或空手',
      `單手鈍器本體新增補血效果 +${Math.min(...maceHeal)}%～+${Math.max(...maceHeal)}%（依階級），與補血效果詞綴相加，不受強化影響`,
    ] },
    { title: '自動天賦', see: [['/wiki/talents', '自動天賦']], items: [
      '新增隊伍條件：任一隊友的目標 HP 低於／高於 X%、與隊長距離大於 N 格（戰鬥與常駐天賦都能用）',
      `新增走位動作「跟隨隊長」：走回隊長 ${FOLLOW_LEADER_STOP_DISTANCE} 格內才恢復打怪，途中可選「${FOLLOW_MODE_LABELS.pure}」或「${FOLLOW_MODE_LABELS.fight}」`,
    ] },
    { title: '介面', see: [['/wiki/affixes', '詞綴'], ['/wiki/classes', '職業']], items: [
      '裝備說明框按住 Ctrl+Alt（Mac 為 Control+Option），每條詞綴下方顯示詞綴敘述',
      '技能說明的冷卻改顯示扣掉冷卻縮減後的實際冷卻',
      '訊息欄預設分頁：戰鬥紀錄 → 聊天',
      `聊天紀錄改存在自己的瀏覽器：每隻角色最多 ${CHAT_BUFFER} 則、保留 ${CHAT_RETENTION_MS / 86_400_000} 天，重新進遊戲會讀回`,
      'Wiki 新增「職業」頁（總覽與各職業分頁）與「改版資訊」頁；詞綴頁的效果欄加上詞綴敘述',
    ] },
    { title: '鐵匠鋪', see: [['/wiki/crafting', '鐵匠鋪']], items: [
      `新增「裝備附著」（${EQUIP_ATTACH_GOLD_COST.toLocaleString()}G）：用同階、同類、剛好 4 條詞綴的裝備當材料，抽詞綴補進目標的空洞（有幾個空洞抽幾條），Tier 與數值原樣帶過去，材料銷毀`,
      '不可附著：腐化裝備、製作品、擬態品、商店裝、新手裝、T7，以及帶隨機技能或封印詞綴的材料',
      `隨機技能更換費用（× 裝備階級）每階 500,000 → ${ABILITY_CRYSTAL_COST_PER_TIER.toLocaleString()}`,
    ] },
    { title: '掉落', see: [['/wiki/monsters', '怪物']], items: [
      '一般怪裝備掉率加倍：T2／T3 0.05～0.5% → 0.1～1%、T4／T5 0.02～0.1% → 0.04～0.2%、T6 0.02～0.05% → 0.04～0.1%',
      'Boss 裝備：T4／T5 0.5% → 1%、T6 0.1% → 0.2%（T7 不變）；獨特魔物裝備加倍',
      '抽到右手武器時，50% 改從取得者職業的主力武器類型重抽',
      '印記掉率下修：工藝／精鍊 2～2.8% → 0.5%；混沌／重刻／新增／封印 一般 0.5% → 0.1%、Boss 2% → 0.5%；突破 一般 0.5% → 0.05%、Boss 1% → 0.25%；獨特魔物同比例下修',
      '新的刪除、腐化印記掉率同混沌印記（一般 0.1%、Boss 0.5%），只在 Lv.31+ 區域掉落',
    ] },
    { title: '印記', see: [['/wiki/items', '道具'], ['/wiki/affixes', '詞綴']], items: [
      '刺針印記停用：不再掉落，也不能使用',
      '新增刪除印記：隨機刪一條詞綴（封印詞綴除外），洞空出來',
      `新增腐化印記：六種結果隨機（數值極值、品質重抽、詞綴增減、Tier 變 T7／T1、混沌、損毀），腐化後不能再用任何印記，損毀的裝備只能賣店、一律 ${DESTROYED_GEAR_SELL_PRICE.toLocaleString()}G`,
      '腐化印記可用在製作品 (鍛)／(獨)、擬態品 (擬) 與 T7 裝備（其他印記都不行）',
      '印記兌換：可兌換 6 → 7 種，手續費 50 → 10 個，可一次換多個',
      '工藝／精鍊印記售價 50G → 100G（交付印記任務的金幣報酬隨售價提高）',
    ] },
    { title: '任務', see: [['/wiki/quests', '任務系統']], items: [
      '獎勵依等階調整：F～C 只給金幣與藥水；B 不給印記；A 只給工藝／精鍊；詞綴印記只在 S～US',
      `工藝／精鍊印記獎勵的換算價格 1,000 → ${CRAFT_SIGIL_UNIT_VALUE.toLocaleString()} 金／個`,
      '印記獎勵上限：工藝、精鍊 50 → 5，詞綴印記 50 → 2；詞綴印記池改為混沌、重刻、新增、封印、腐化、刪除',
      '交付印記任務 B／A 分頁改給金幣（售價 × 數量 × 5）；S 分頁換突破印記 45～60 個換 1 個 → 10～15 個換 1 個',
      '新增獎勵：增益藥水（B 等階以上），以及目標是獨特魔物時的獨特材料（1～5 個）',
      '金幣獎勵上限 100,000 → 50,000',
    ] },
    { title: '城鎮', see: [['/wiki/start', '新手指南']], items: [
      '拍賣場開放',
      '冒險者工會分頁 3 → 2（冒險任務／懸賞）',
    ] },
  ];
}

/** 戰士某招走滿怒氣分支（等級 III）的技能 */
function warriorRageBranch(skillId: string) {
  const index = CLASS_SKILLS.filter(s => s.className === 'warrior').sort((a, b) => a.classLevel - b.classLevel).findIndex(s => s.id === skillId);
  const line = ['learn', 'rage', 'rage1', 'rage2'].map(n => `warrior-m${index}-${n}`);
  return resolveSkill({ ...instantiateFromTemplate(skillId)!, lastUsedAt: 0 }, [], { className: 'warrior', starChart: ['warrior-start', ...line] });
}

/** 1.0.0 → 1.0.1；數值盡量讀常數 */
function v101Sections(): ChangeSection[] {
  const BLOODTHIRST_RAGE = warriorRageBranch('bloodthirst');
  const BERSERK_RAGE = warriorRageBranch('berserk');
  const affixRate = SIGIL_QUEST_EXCHANGE_RATE.affix;
  const commonRate = SIGIL_QUEST_EXCHANGE_RATE.common;
  const lucky = (level: 1 | 2 | 3) => `+${skillAtStarLevel(BLOODTHIRST_RAGE, level).rageBonusPerPoint}%`;
  const berserkGain = (level: 1 | 2 | 3) => `+${skillAtStarLevel(BERSERK_RAGE, level).rageGainBonusPercent}%`;
  return [
    { title: '星盤', see: [['/wiki/star-chart', '星盤']], items: [
      '起點攻擊路星座：戰意（騎士）、怒鋒（戰士）、迅捷（盜賊）攻擊力 +1% → 攻擊力 +2%、命中 +2',
      '鷹目（妖精）命中 +2 → 攻擊力 +2%、命中 +2',
      '奧識（元素師）、聖輝（牧師）魔法攻擊 +1% → +4%（屬性 +1 不變）',
      `嗜血・怒氣分支：每消耗 1 點怒氣的普攻回血改為隨技能等級成長，I／II／III ＝ ${lucky(1)}／${lucky(2)}／${lucky(3)}（原本各級都是 ${lucky(3)}）`,
      `狂暴・怒氣分支：期間獲得的怒氣改為隨技能等級成長，I／II／III ＝ ${berserkGain(1)}／${berserkGain(2)}／${berserkGain(3)}（原本各級都是 ${berserkGain(3)}）`,
    ] },
    { title: '任務', see: [['/wiki/quests', '任務系統']], items: [
      '交付印記任務只在 S 分頁出現；D～A 分頁不再出現（原本交印記換金幣）',
      `S 分頁換突破印記：精鍊／工藝 ${commonRate.min}～${commonRate.max} 個換 1 個（不變），另可交混沌、重刻、新增、封印、刪除、腐化印記，${affixRate.min}～${affixRate.max} 個換 1 個`,
    ] },
    { title: '自動天賦', see: [['/wiki/talents', '自動天賦']], items: [
      '常駐天賦「依序補滿多個 buff」：三格都可以留空，沒選的格子跳過、看下一格（原本 Buff 1 一定要選），至少選一個',
    ] },
  ];
}

/** 1.0.1 → 1.0.2 */
function v102Sections(): ChangeSection[] {
  const [scale1, scale2] = CLASS_SKILL_LEVEL_SCALE.map(n => `×${n}`);
  const whirlwind = CLASS_SKILLS.find(s => s.id === 'whirlwind')!.skill;
  const whirlwindSeconds = ((whirlwind.channelTicks ?? 0) * (whirlwind.channelIntervalMs ?? 0)) / 1000;
  return [
    { title: '星盤', see: [['/wiki/star-chart', '星盤'], ['/wiki/skills', '技能']], items: [
      `物理職業技能（怒擊、旋風斬等技能攻擊力＋物理的招式）I／II 級：只有物理段 ${scale1}／${scale2} → 技能攻擊力與物理段一起 ${scale1}／${scale2}；III 級不變`,
    ] },
    { title: '技能', see: [['/wiki/skills', '技能']], items: [
      `旋風斬：範圍內的怪打完就停止 → 刃光與武器轉圈持續到 ${whirlwindSeconds} 秒結束`,
    ] },
    { title: '系統', items: [
      `版本更新：停在起始畫面、要手動重新整理 → 倒數 ${UPDATE_RELOAD_SECONDS} 秒自動重新整理，並回到原本的角色`,
    ] },
  ];
}

/** 1.0.2 → 1.0.3 */
function v103Sections(): ChangeSection[] {
  return [
    { title: '裝備', see: [['/wiki/armor', '防具']], items: [
      '盜賊：任何武器都能搭配臂甲 → 拿遠程武器（弓）時不能穿臂甲',
      '換上不能搭配臂甲的武器時（盜賊拿弓、妖精不是雙刀），臂甲自動卸下回背包；穿著臂甲時無法換上這類武器 → 可以換，臂甲自動卸下',
      '登入時身上已是不能搭配的組合，臂甲自動卸下',
    ] },
    { title: '系統', items: [
      '伺服器重啟後：回到選角畫面 → 自動重新連線並回到原本的角色',
    ] },
  ];
}

/** 1.0.3 → 1.0.4；舊值為 1.0.3 的設定 */
function v104Sections(): ChangeSection[] {
  const chance = `${Math.round(TIMED_UNIQUE_SPAWN_BASE_CHANCE * 100)}%`;
  const every = TIMED_UNIQUE_SLOT_MINUTES.every10min;
  const group = TIMED_UNIQUE_SLOT_MINUTES.quarterHourGroup;
  return [
    { title: '獨特魔物', see: [['/wiki/maps', '地圖'], ['/wiki/monsters', '怪物']], items: [
      `象牙塔 3F／4F、妖魔祭壇、碎鏡深林、龍之谷（地表）、遠古地監 1~2F：每 ${every} 分鐘判定機率 50% → ${chance}（必定出現其中 1 隻）`,
      `龍谷地間 3~4F、遠古地監 3~4F：每個整點與半點判定 50% → 每 ${group} 分鐘（:00、:15、:30、:45）${chance}，名單全部同時出現`,
    ] },
    { title: '星盤說明', see: [['/wiki/star-chart', '星盤']], items: [
      `雙持：寫出規則與數值（右手拿單手武器時左手可再拿一把；普攻與物理技能左右手輪流出手，每次一把、傷害 100%；攻速 +${DUAL_WIELD_ATTACK_SPEED_PERCENT}%）`,
      `雙刃之星：代價「每把傷害降低」→ 寫出數值（沒有雙持的攻速 +${DUAL_WIELD_ATTACK_SPEED_PERCENT}%；每把武器傷害 ×${DUAL_STRIKE_DAMAGE_PERCENT}%，兩把合計 ${DUAL_STRIKE_DAMAGE_PERCENT * 2}%）`,
      `盾鋒之星：「盾牌防禦力的一部分轉為額外攻擊力、格擋率降低」→「盾牌防禦力（含強化）的 ${SHIELD_EDGE_DEFENSE_PERCENT}% 轉為額外攻擊力；格擋率 −${SHIELD_EDGE_BLOCK_PENALTY}（百分點）」`,
      '堅忍之星：迴避率 −25% → 迴避率 ×75%（效果不變，原本就是乘在迴避率上）',
      '爆擊回血／回魔：「有效最大 HP／MP 1%」→「最大 HP／MP 的 1%」；屠王者：「對Boss／獨特魔物目標傷害」→「對 Boss、獨特魔物傷害」',
      '共通盤「雙刃精通」改名為「雙刀精通」（效果不變，已點的不受影響）',
      '以上只改說明文字，數值與效果都沒有變',
    ] },
    { title: 'Wiki', see: [['/wiki/skills', '技能'], ['/wiki/combat', '戰鬥公式']], items: [
      '戰士雙持：「物理段另加副手」→「左右手輪流出手，物理段用這次輪到的那把武器」（與實際行為一致）',
    ] },
  ];
}

/** 1.0.4 → 1.0.5 */
function v105Sections(): ChangeSection[] {
  return [
    { title: '詞綴', see: [['/wiki/affixes', '詞綴']], items: [
      '戰士專屬「怒氣跑速」：怒氣滿時才 +X% → 怒氣超過上限一半起線性增加，一半時 +0%、滿怒時 +X%（怒氣上限詞綴提高的上限照算）',
    ] },
    { title: 'Wiki', see: [['/wiki/items', '道具'], ['/wiki/maps', '地圖'], ['/wiki/skills', '技能'], ['/wiki/changes', '改版資訊']], items: [
      '道具頁的取得方式：Boss、獨特魔物掉落另列一張表（只有怪物名）→ 併進「怪物掉落」表，每個出沒地圖一列、區域可點，括號註明「Boss：名稱」或「獨特魔物：名稱」',
      '地圖頁：「獨特魔物可能有不同的出現時機」→ 有 Boss 或獨特魔物的地圖，在怪物表下條列出現方式與機率',
      '改版資訊：只有部分版本可點 → 每一版都可以點進去看詳細內容',
      '技能頁戰士說明、詞綴「減少怒氣消耗」：沒寫例外 → 註明消耗全部怒氣的招式（狂暴，以及嗜血、斬殺的怒氣分支）不吃狂暴與詞綴的怒氣消耗減免（規則本來就是這樣，只補說明）',
    ] },
  ];
}

/** 1.0.5 → 1.0.6；舊值為 1.0.5 的設定。旋風斬怒氣分支 1.0.7 起改為血量分支，這裡寫 1.0.6 當時的數值 */
function v106Sections(): ChangeSection[] {
  return [
    { title: '星盤', see: [['/wiki/star-chart', '星盤'], ['/wiki/skills', '技能']], items: [
      '旋風斬・怒氣分支：怒氣消耗 30 → 15；5 下持續 5 秒（每 1 秒一下）→ 持續 4 秒（每 0.8 秒一下）；每下命中怒氣 +2 → 命中不獲得怒氣（隨機打範圍內 1 隻、走普攻公式不變）',
      '狂戰（星座）：受到傷害 +8% → +5%（攻擊力 +3% 不變）',
      '貪婪之星：攻擊力、魔法攻擊 −12% → −8%（掉寶率、金幣 +20% 不變）',
    ] },
  ];
}

/** 1.0.6 → 1.0.7；舊值為 1.0.6 的設定 */
function v107Sections(): ChangeSection[] {
  return [
    { title: '星盤', see: [['/wiki/star-chart', '星盤'], ['/wiki/skills', '技能']], items: [
      '旋風斬・怒氣分支 → 改名「旋風斬・血量分支」（已點的節點不受影響）',
      '傷害：每下隨機打範圍內 1 隻、走普攻公式 → 每下對範圍內每隻（最多 6 隻）造成當下 HP × 5.5% 的傷害，滿血時最高（技能等級 I／II 為 1.65%／3.3%）',
      '判定：各自判定命中與爆擊、吃防禦，屬普攻類 → 必定命中、不會爆擊、無視防禦減傷，屬技能類（吃技能回血、隨機技能加成、命中與擊殺觸發；不吃攻擊力%、元素傷害等傷害公式內的加成）',
      '持續 4 秒（每 0.8 秒一下）→ 持續 5 秒（每 1 秒一下），共 5 下不變',
      '怒氣消耗 15 → 30；命中不獲得怒氣不變',
    ] },
  ];
}

/** 1.0.7 → 1.0.8 */
function v108Sections(): ChangeSection[] {
  return [
    { title: '聖誕節活動', see: [['/wiki/events', '活動'], ['/wiki/quests', '任務系統']], items: [
      '新增「聖誕節活動」：2026/12/24 00:00 ～ 12/31 12:59（UTC+8），活動期間冒險者工會多一個活動分頁',
      '每天 00:00 從 T4、T5、T6 的地圖各抽一張、各 2～3 隻怪；擊殺 10% 掉 1 隻同階聖誕襪（不吃掉寶率、Pressure、幸運藥水；組隊時每人各自判定）',
      '兌換：10 隻換同階裝備（防具、副手、腰帶、飾品隨機一件）、30 隻換同階武器，產生方式同該階一般怪掉落，次數不限',
      '開禮物：背包點聖誕襪兩下消耗 1 隻，開出金幣、藥水、特殊藥水、強化卷軸或印記其中一項；背包「機率」按鈕再點聖誕襪可看各項機率',
      '聖誕襪佔背包格、重量 0，不可交易、拍賣、存倉、販售；活動結束後從背包移除',
      '任務追蹤：活動期間顯示 [活動] 列（今日地圖、指定怪、聖誕襪持有數），可取消追蹤',
    ] },
    { title: 'Wiki', see: [['/wiki/events', '活動'], ['/wiki/skills', '技能']], items: [
      '新增「活動」頁：活動期間、今日掉落、可能抽到的地圖、兌換表、禮物機率、活動時程',
      '技能頁新增「狀態種類」：列出同類會互相覆蓋的技能與道具（加速術與綠色藥水、各種減速、魔法盔甲與鋼鐵護盾、裂傷斬與爆擊撕裂的流血等）',
    ] },
  ];
}

/** 1.0.8 → 1.0.9；舊值為 1.0.8 的設定 */
function v109Sections(): ChangeSection[] {
  return [
    { title: '聖誕節活動', see: [['/wiki/events', '活動']], items: [
      '指定地圖輪換：每天 00:00 → 每 6 小時（0／6／12／18 點，UTC+8）',
      '指定地圖數：T4、T5、T6 各 1 張 → T4 2 張、T5 3～4 張、T6 1 張（同階不重複），每張地圖各 2～3 隻怪不變',
      '工會活動分頁：「今日掉落」→「目前掉落」，每張地圖一列，並顯示下次輪換時間；任務追蹤的活動列同樣每張地圖一行',
    ] },
    { title: 'Wiki', see: [['/wiki/events', '活動']], items: [
      '活動頁：「今日掉落」→「目前掉落」，說明改為每 6 小時輪換與各階地圖數',
    ] },
  ];
}

function ChangeSectionList({ sections }: { sections: ChangeSection[] }) {
  return (
    <>
      {sections.map(sec => (
        <Section key={sec.title} title={sec.title}>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {sec.items.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
          {sec.see && <>詳見 {sec.see.map(([to, label], i) => <span key={to}>{i > 0 && '、'}{wikiLink(to, label)}</span>)}。</>}
        </Section>
      ))}
    </>
  );
}

function Season2ChangesPage() {
  return (
    <div>
      <WikiBackLink listPath="/wiki/changes" listLabel="改版資訊" />
      <h2 className="wiki-page-title">Season 2（1.0.0）</h2>
      <p style={{ ...CARD_TEXT, color: 'var(--text-dim)', marginBottom: 16 }}>與 Season 1（0.9.18）相比的改動；箭頭左邊為 Season 1、右邊為 Season 2。</p>
      <ChangeSectionList sections={season2Sections()} />
    </div>
  );
}

/** 一般版本的詳細頁：與上一版相比 */
function VersionChangesPage({ version, previous, sections }: { version: string; previous: string; sections: ChangeSection[] }) {
  return (
    <div>
      <WikiBackLink listPath="/wiki/changes" listLabel="改版資訊" />
      <h2 className="wiki-page-title">{version}</h2>
      <p style={{ ...CARD_TEXT, color: 'var(--text-dim)', marginBottom: 16 }}>與 {previous} 相比的改動；箭頭左邊為 {previous}、右邊為 {version}。</p>
      <ChangeSectionList sections={sections} />
    </div>
  );
}

/** 每個版本的詳細頁；列表上的版本都必須在此（`43-wiki-system.md` § 4.15） */
const CHANGE_LOG_DETAILS: Record<string, () => ReactNode> = {
  '1.0.0': Season2ChangesPage,
  '1.0.1': () => <VersionChangesPage version="1.0.1" previous="1.0.0" sections={v101Sections()} />,
  '1.0.2': () => <VersionChangesPage version="1.0.2" previous="1.0.1" sections={v102Sections()} />,
  '1.0.3': () => <VersionChangesPage version="1.0.3" previous="1.0.2" sections={v103Sections()} />,
  '1.0.4': () => <VersionChangesPage version="1.0.4" previous="1.0.3" sections={v104Sections()} />,
  '1.0.5': () => <VersionChangesPage version="1.0.5" previous="1.0.4" sections={v105Sections()} />,
  '1.0.6': () => <VersionChangesPage version="1.0.6" previous="1.0.5" sections={v106Sections()} />,
  '1.0.7': () => <VersionChangesPage version="1.0.7" previous="1.0.6" sections={v107Sections()} />,
  '1.0.8': () => <VersionChangesPage version="1.0.8" previous="1.0.7" sections={v108Sections()} />,
  '1.0.9': () => <VersionChangesPage version="1.0.9" previous="1.0.8" sections={v109Sections()} />,
};

/** 舊網址 → 版本號 */
const LEGACY_VERSION_PATHS: Record<string, string> = { season2: '1.0.0' };

/** 版本詳細頁（`/wiki/changes/:version`）；舊網址導向版本號網址，未知版本回列表 */
export function ChangeLogPage() {
  const { version } = useParams();
  const Detail = version ? CHANGE_LOG_DETAILS[version] : undefined;
  if (Detail) return <Detail />;
  const legacy = version && LEGACY_VERSION_PATHS[version];
  if (legacy) return <Navigate to={`/wiki/changes/${legacy}`} replace />;
  return <Navigate to="/wiki/changes" replace />;
}
