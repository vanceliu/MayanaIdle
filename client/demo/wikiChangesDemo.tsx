/**
 * Wiki 改版資訊（`wiki-changes.html`）：首頁卡片 → 版本列表 → Season 2 改動。數值取自 model 常數。
 */
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { WikiLayout } from '../src/wiki/components/WikiLayout';
import { WikiBackLink } from '../src/wiki/components/WikiBackLink';
import { KEYSTONE_CAP, STAR_CHART_UNLOCK_LEVEL, STAR_SKILL_LEVEL_CAP, starPoints } from '../src/models/starChart';
import { RAGE_DECAY_DELAY_MS, RAGE_DECAY_PER_SECOND, RAGE_MAX } from '../src/models/rage';
import { EQUIP_ATTACH_GOLD_COST } from '../src/models/equipAttach';
import { ABILITY_DEFINITIONS, type AbilityType } from '../src/models/ability';
import '../src/wiki/pages/WikiHome.css';

const SECTION_TITLE = { color: 'var(--accent-gold)', fontFamily: 'var(--font-display)', marginBottom: 12 } as const;
const CARD = { background: 'var(--bg-card)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 } as const;
const CARD_TEXT = { color: 'var(--text-primary)', fontSize: 'var(--fs-sm)', lineHeight: 2 } as const;
const WRAP_TEXT = { whiteSpace: 'normal', textAlign: 'left' } as const;

const SEASON1_STAR_UNLOCK_LEVEL = 30;
const NEW_ABILITIES: AbilityType[] = ['momentum', 'crit_frenzy', 'executioner', 'kill_heal', 'riposte'];
const ROMAN = ['I', 'II', 'III'];

interface ChangeLog { path: string; version: string; title: string; summary: string }
const CHANGE_LOGS: ChangeLog[] = [
  { path: '/wiki/changes/season2', version: '1.0.0', title: 'Season 2', summary: '新職業戰士、星盤全面改版、職業魔法改由星盤取得、隨機技能改版、裝備附著、印記與掉落調整、拍賣場開放' },
];

function Home() {
  const navigate = useNavigate();
  const cards = [
    { path: '/wiki/changes', label: '改版資訊', desc: '各版本（換季）的改動內容' },
    { path: '/wiki/start', label: '新手開始', desc: '選職業、出城、任務、製作、換地圖與遊戲機制，依遊玩順序介紹' },
    { path: '/wiki/classes', label: '職業', desc: '各職業定位、HP／MP、基礎迴避、基礎魔法、可用武器與職業特性' },
    { path: '/wiki/star-chart', label: '星盤', desc: '點數、節點數值、技能等級、命星、配點模擬' },
  ];
  return (
    <div className="wiki-home">
      <h2 className="wiki-home-title">瑪雅那 Wiki</h2>
      <p className="wiki-home-desc">遊戲資料查詢，點擊分類開始瀏覽。（demo 只列前幾張卡片）</p>
      <div className="wiki-home-grid">
        {cards.map(c => (
          <div key={c.path} className="wiki-category-card" onClick={() => navigate(c.path)}>
            <h3 className="wiki-category-label">{c.label}</h3>
            <p className="wiki-category-desc">{c.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChangesList() {
  return (
    <div>
      <h2 className="wiki-page-title">改版資訊</h2>
      <div className="wiki-table-wrap">
        <table className="wiki-table">
          <thead><tr><th>版本</th><th>名稱</th><th>摘要</th></tr></thead>
          <tbody>
            {CHANGE_LOGS.map(log => (
              <tr key={log.path}>
                <td>{log.version}</td>
                <td><Link className="wiki-link" to={log.path}>{log.title}</Link></td>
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
  return [
    { title: '換季', items: [
      'Season 1 的角色封存為遺產，可查看當時的角色與星盤；遺產頁可切換季別',
      '清空：角色、個人／帳號倉庫、公會、信箱、競技場、統計與排行榜、拍賣上架物品；帳號保留，角色名可重新使用',
    ] },
    { title: '新職業：戰士', see: [['/wiki/classes', '職業'], ['/wiki/skills', '技能']], items: [
      '職業 5 → 6，新增戰士；裝備範圍同騎士，可持盾',
      `沒有 MP，改用怒氣（上限 ${RAGE_MAX}）：被命中依實際傷害佔最大 HP 的比例得怒氣（每 1% 得 3 點），脫離戰鬥 ${RAGE_DECAY_DELAY_MS / 1000} 秒後每秒 −${RAGE_DECAY_PER_SECOND}`,
      '不能學基礎魔法；職業魔法 7 招：戰吼、怒擊、旋風斬、嗜血、破甲、斬殺、狂暴',
      '職業盤 Lv30 開放雙持（左右手輪流出手、攻速 +10%）',
      '戰士專屬詞綴：減少怒氣消耗、怒氣攻擊、怒氣上限、迴避怒氣、怒氣跑速；戰士取得的裝備不會帶 MP 類詞綴與低魔回復',
      '自動天賦新增條件「怒氣低於／高於 N」',
    ] },
    { title: '星盤', see: [['/wiki/star-chart', '星盤']], items: [
      `開放等級 Lv${SEASON1_STAR_UNLOCK_LEVEL} → Lv${STAR_CHART_UNLOCK_LEVEL}；Lv100 共 ${s1Points(100)} → ${starPoints(100)} 點；點數只有升級取得`,
      '一張盤 → 共通盤＋職業盤（兩個分頁），兩盤共用點數',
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
      '職業魔法改在星盤職業盤點取，退回節點就失去；n 級需 Lv n×10',
      '盜賊閃避反擊只在手持近戰武器時觸發',
    ] },
    { title: '隨機技能', see: [['/wiki/crafting', '鐵匠鋪']], items: [
      '移除職業專屬的隨機技能池（34 種），效果移到星盤技能延伸；武器／飾品組內均等抽取',
      <>新增 {abilities.length} 種：{abilities.map(d => `${d.name}（${d.group === 'weapon' ? '武器' : '飾品'}）`).join('、')}</>,
      '飾品技能「怒氣」改名「堅毅」，效果不變',
      '技能結晶不再限制只能套到該職業可裝備的裝備',
      '技能說明的冷卻改顯示扣掉冷卻縮減後的實際冷卻',
    ] },
    { title: '裝備', see: [['/wiki/weapons', '武器'], ['/wiki/armor', '防具']], items: [
      '單手法杖 T4～T6 改為全職業可用（T7 仍限元素師／牧師）；騎士、妖精、盜賊的法杖階級上限 T3 → T6',
      '單手法杖物理攻擊下修（例：秘紋權杖 14 → 7、奧術權杖 12 → 5）',
      '臂甲開放妖精，戴臂甲時右手只能是雙刀或空手',
    ] },
    { title: '鐵匠鋪', see: [['/wiki/crafting', '鐵匠鋪']], items: [
      `新增「裝備附著」（${EQUIP_ATTACH_GOLD_COST.toLocaleString()}G）：用同階、同類、剛好 4 條詞綴的裝備當材料，抽詞綴補進目標的空洞（有幾個空洞抽幾條），Tier 與數值原樣帶過去，材料銷毀`,
      '不可附著：腐化裝備、製作品、擬態品、商店裝、新手裝、T7，以及帶隨機技能或封印詞綴的材料',
    ] },
    { title: '掉落', see: [['/wiki/monsters', '怪物']], items: [
      '一般怪裝備掉率加倍：T2／T3 0.05～0.5% → 0.1～1%、T4／T5 0.02～0.1% → 0.04～0.2%、T6 0.02～0.05% → 0.04～0.1%',
      'Boss 裝備：T4／T5 0.5% → 1%、T6 0.1% → 0.2%（T7 不變）；獨特魔物裝備加倍',
      '抽到右手武器時，50% 改從取得者職業的主力武器類型重抽',
      '印記掉率下修：工藝／精鍊 2% → 0.5%；混沌／重刻／新增／封印 一般 0.5% → 0.1%、Boss 2% → 0.5%；突破 一般 0.5% → 0.05%、Boss 1% → 0.25%；獨特魔物同比例下修',
    ] },
    { title: '印記', see: [['/wiki/items', '道具']], items: [
      '刺針印記刪除',
      '新增刪除印記：隨機刪一條詞綴（封印詞綴除外），洞空出來',
      '新增腐化印記：六種結果隨機（數值極值、品質重抽、詞綴增減、Tier 變 T7／T1、混沌、損毀），腐化後不能再用任何印記，損毀的裝備只能賣店',
      '印記兌換：可兌換 6 → 7 種，手續費 50 → 10 個，可一次換多個',
      '工藝／精鍊印記售價 50G → 100G（交付印記任務的金幣報酬隨售價提高）',
    ] },
    { title: '任務', see: [['/wiki/quests', '任務系統']], items: [
      '獎勵依等階調整：F～C 只給金幣與藥水；B 不給印記；A 只給工藝／精鍊；詞綴印記只在 S～US',
      '印記獎勵上限：工藝、精鍊 50 → 5，詞綴印記 50 → 2；詞綴印記池改為混沌、重刻、新增、封印、腐化、刪除',
      '交付印記任務 B／A 分頁改給金幣（售價 × 數量 × 5）；S 分頁換突破印記 45～60 個換 1 個 → 10～15 個換 1 個',
      '新增獎勵：增益藥水（B 等階以上），以及目標是獨特魔物時的獨特材料（1～5 個）',
      '金幣獎勵上限 100,000 → 50,000',
    ] },
    { title: '城鎮', items: [
      '拍賣場開放',
      '冒險者工會分頁 3 → 2（冒險任務／懸賞）',
    ] },
  ];
}

function Season2() {
  return (
    <div>
      <WikiBackLink listPath="/wiki/changes" listLabel="改版資訊" />
      <h2 className="wiki-page-title">Season 2（1.0.0）</h2>
      <p style={{ ...CARD_TEXT, color: 'var(--text-dim)', marginBottom: 16 }}>與 Season 1（0.9.18）相比的改動；箭頭左邊為 Season 1、右邊為 Season 2。</p>
      {season2Sections().map(sec => (
        <Section key={sec.title} title={sec.title}>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {sec.items.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
          {sec.see && <>詳見 {sec.see.map(([to, label], i) => <span key={to}>{i > 0 && '、'}{wikiLink(to, label)}</span>)}。</>}
        </Section>
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MemoryRouter initialEntries={['/wiki']}>
      <Routes>
        <Route path="/wiki" element={<WikiLayout />}>
          <Route index element={<Home />} />
          <Route path="changes" element={<ChangesList />} />
          <Route path="changes/season2" element={<Season2 />} />
          <Route path="*" element={<p style={CARD_TEXT}>demo 只做改版資訊相關頁面。</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  </StrictMode>,
);
