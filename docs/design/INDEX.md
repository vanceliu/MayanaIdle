# MayanaIdle 設計文件索引

> **AI 必讀**：實作任何功能前，必須先查閱此索引找到對應文件，閱讀完整規格後再動手。不可憑記憶或假設實作。
>
> **要改版本號或部署前**，先讀 `docs/RELEASE.md`（操作手冊：三種版本號的差異、部署順序、會遇到的問題）。

---

## 快速查找表

### 依功能查找

| 要實作的功能 | 必讀文件 | 章節 |
|---|---|---|
| 核心循環 | `02-core-loop.md` | 全文 |
| 遊戲定位／核心方向 | `00-overview.md` | 全文 |
| 背包系統限制（容量/負重/互動/顯示） | `35-inventory-constraints.md` | 全文 |
| **裝備中的裝備仍留在背包並佔格（基礎 60 格）** | `35-inventory-constraints.md` § 35.1、§ 35.9 | — |
| **印記不佔格也不計重（走底部抽屜）** | `35-inventory-constraints.md` § 35.20、`30-items.md` § 30.2 | — |
| **負重上限與超重懲罰（無法攻擊/施法、停止自然回復）** | `20-attributes.md` § 20.7、`35-inventory-constraints.md` § 35.2 | — |
| 武器強化 | `06-equipment.md` | § 6.9 |
| 防具強化 | `06-equipment.md` | § 6.10 |
| **強化入口（背包點卷軸／指定目標／機率視窗）** | `35-inventory-constraints.md` | § 35.5.5 |
| **背包多選（Shift＋點擊／觸控「多選」）／多重移動／多項丟棄** | `35-inventory-constraints.md` § 35.1.5、§ 35.5.3 | — |
| 裝備部位/左右手規則 | `06-equipment.md` | § 6.2~6.5 |
| **上衣／斗篷（T4 起開放／件數／防禦階梯）** | `06-equipment.md` | § 6A.8.9 |
| **防具路線（布／輕／重）／素質需求／件數** | `06-equipment.md` | § 6A.8.8 |
| **素質需求未滿足＝可裝備但詞綴凍結** | `06-equipment.md` | § 6A.8.8 |
| **需求判定的最小固定點（裝備屬性算不算）** | `06-equipment.md` § 6A.8.8、`20-attributes.md` § 20.10 | — |
| **防禦三段組成（基礎＋隨機 +0~+2＋強化）／全套防禦目標** | `06-equipment.md` | § 6A.8.8 |
| **防具安定值逐件抽 4~6（80／15／5%）** | `06-equipment.md` | § 6.10 |
| 武器類型/職業限制 | `06-equipment.md` | § 6.6~6.7 |
| 武器屬性結構 | `06-equipment.md` | § 6.8 |
| 武器傷害（小怪/大怪） | `06-equipment.md` | § 6.11 |
| 裝備品質提升（印記師） | `08-quality.md` | 全文 |
| 詞綴系統（Tier/數值/pool） | `07-affix.md` | 全文 |
| **百分比詞綴小數規則（0.1% 單位／品質取小數一位／顯示）** | `07-affix.md` | § 7.3 |
| **印記師詞綴列 Tier 區間位置條／可抽到的詞綴／舊詞綴標示** | `13-town.md` | § 13.13.1 |
| **裝備欄詞綴加總（可收合）** | `34-ui-guidelines.md` | 裝備欄 |
| **固定值型詞綴（最大 HP／MP／回血／回魔的 range）** | `07-affix.md` | § 7.3／§ 7.3.1 |
| **最大 HP／MP 詞綴不出現在武器、項鍊、戒指** | `07-affix.md` | § 7.6 |
| **武器、項鍊、戒指上舊 HP／MP 詞綴的階級表** | `07-affix.md` | § 7.3.3 |
| **詞綴分類與部位（武器／頭盔·胸甲／上衣·斗篷／手套／鞋子／腰帶／副手／項鍊／戒指）** | `07-affix.md` | § 7.5 |
| **各分類詞綴池與階級表（等寬表代號、共用詞綴）** | `07-affix.md` | § 7.6、§ 7.3 |
| **舊詞綴（不在所屬分類池：精鍊／突破／重刻不受理、舊階級表）** | `07-affix.md` | § 7.11.2、§ 7.3.3 |
| **普攻擴散／荊棘傷害／跑速詞綴** | `07-affix.md` | § 7.4、§ 7.9 |
| **元素下降詞綴（觸發／疊加／併入元素乘區）** | `07-affix.md` § 7.9、`21-combat-formula.md` § 21.3／§ 21.4、`24-buff-debuff.md` § 24.4.3 | — |
| **普攻回血／技能回血詞綴（逐下逐目標、擴散歸類）** | `07-affix.md` | § 7.9 |
| **額外屬性詞綴（無 Tier、固定 +1、印記不可升階）** | `07-affix.md` § 7.3.1、`46-sigil.md` § 46.9 | — |
| 裝備掉落/詞綴生成 | `07-affix.md` | § 7.3 |
| **裝備掉落抽取流程（武器／防具 1/2、武器職業偏向 50%）** | `27-drop-table.md` | § 27.1；主力類型 `06-equipment.md` § 6.7 |
| 詞綴滿值粗體顯示 | `07-affix.md` | § 7.3.2 |
| 免疫詞綴（特殊詞綴） | `07-affix.md` | § 7.10 |
| **命中下降／防禦下降／迴避詞綴** | `07-affix.md` | § 7.4、§ 7.9（迴避階級表 § 7.3.1） |
| **受擊回血／回魔（回復比例隨觸發率換算）、元素侵蝕每跳傷害** | `07-affix.md` | § 7.9 |
| **迴避值（迴避詞綴單位與換算）** | `07-affix.md` | § 7.3.1 |
| **T7 獨有詞綴（清單／觸發／同類去重／印記不可動）** | `07-affix-tier7.md` | 全文 |
| **隨機技能（T3+ 武器／項鍊／戒指，各管道機率／清單／觸發）** | `07-affix-ability.md` | 全文 |
| **隨機技能分武器組（攻擊）／飾品組（防禦），不分職業；職業技能強化改在星盤技能延伸** | `07-affix-ability.md` § 7S.2、§ 7S.5 | — |
| **飾品隨機技能：低血低魔回復、荊棘反彈、堅毅、平靜** | `07-affix-ability.md` § 7S.5、`29-regen.md`、`51-auto-talent.md` § 51.4.5（堅毅／平靜條件） | — |
| **武器隨機技能的擊殺觸發（屍爆、擊殺縮冷）與凍結打擊減速；擊殺／迴避成功的定義** | `07-affix-ability.md` § 7S.4、§ 7S.5 | — |
| **飾品隨機技能：閃避回復、逆境（依身上 debuff 種類加 buff 減傷）** | `07-affix-ability.md` § 7S.5、`21-combat-formula.md` § 21.5 | — |
| **鐵匠鋪製作指定隨機技能（武器／項鍊／戒指必選、數值最弱）** | `07-affix-ability.md` § 7S.6、`06-equipment-acquire.md` § 6A.3 | — |
| **技能結晶（拆解掉落品保留隨機技能）、鐵匠鋪技能更換** | `07-affix-ability.md` § 7S.8、`06-equipment-acquire.md` § 6A.3「拆解」 | — |
| **詞綴洞／掉落詞綴條數（1~4 條）** | `07-affix.md` | § 7.1 |
| **封印詞綴 `(封)`** | `07-affix.md` § 7.11.1、`46-sigil.md` § 46.12 | — |
| **新增印記／封印印記** | `46-sigil.md` | § 46.11、§ 46.12 |
| **刪除印記／腐化印記** | `46-sigil.md` | § 46.14、§ 46.15 |
| **裝備附著（同階同類材料依空洞數抽詞綴補空洞，10,000G）** | `06-equipment-acquire.md` § 6A.3.2、`13-town.md` § 13.5 | — |
| **印記狀態（刺針停用）** | `46-sigil.md` | § 46.2 |
| **腐化裝備／損毀裝備（效果類別與機率、[腐]、不可用印記、損毀只能賣 100G）** | `46-sigil.md` | § 46.15 |
| **混沌／新增印記的 Tier 與 T6 機率** | `46-sigil.md` | § 46.3、§ 46.11 |
| **印記兌換（5N 換 N＋精鍊／工藝手續費 10N）** | `46-sigil.md` § 46.13、`13-town.md` § 13.13.2 | — |
| **印記（詞綴升階／重骰／品質）** | `46-sigil.md` | 全文 |
| 印記掉落規則與掉率總表（適用區域／Boss／獨特魔物） | `27-drop-table.md` | § 27.8 |
| 印記逐區掉落值 | `27-drop-table.md` | § 27.3 |
| 印記逐 Boss 掉落值 | `27-drop-table.md` | § 27.6 |
| 印記師 NPC | `13-town.md` | § 13.13 |
| 裝備取得（商店/鐵匠製作） | `06-equipment-acquire.md` | 全文 |
| **商店售價（T2~T3 的區間與內插）** | `06-equipment-acquire.md` | § 6A.2 |
| **製作材料分配規則／製作消耗（製作費依階級）** | `06-equipment-acquire.md` | § 6A.3 |
| **製作取用倉庫（背包→個人→帳號倉庫，公會不算；前置裝備玩家指定；魔法學院、獨特製作同規則）** | `06-equipment-acquire.md` | § 6A.3「取用來源」 |
| **裝備拆解（鐵匠鋪，退一半材料；掉落品技能存成結晶）** | `06-equipment-acquire.md` | § 6A.3「拆解」 |
| **製作品 (鍛)（標記／不可使用印記／詞綴 Tier 依階級）** | `06-equipment-acquire.md` § 6A.6、`46-sigil.md` § 46.9 | — |
| **獨特製作（鐵匠鋪分頁：獨特材料＋同模板前置、詞綴 Tier 保證、隨機技能照掉落、拆解全退一般配方）** | `06-equipment-acquire.md` | § 6A.3.1 |
| **製作品 (獨)（標記／不可使用印記／T6 條數）** | `06-equipment-acquire.md` § 6A.6、`46-sigil.md` § 46.9 | — |
| 各管道詞綴 Tier 上限（商店 T3） | `06-equipment-acquire.md` § 6A.6、`07-affix.md` § 7.2 | — |
| **武器規格（各類型各階件數／六職業階梯上限／變體走向／T7 陣容）** | `06-equipment-requirement.md` | 武器規格表 |
| 武器/防具素質曲線（TTK 校準） | `44-dps-prediction.md` | § 44.6 |
| 武器模板清單 | `06-equipment-weapons.md` | 索引頁（連結各子文件） |
| 防具模板清單 | `06-equipment-armor.md` | 全文 |
| **防具逐件防禦與素質需求** | `06-equipment-armor.md` | 逐件清單 |
| 副手（盾牌/魔導書/臂甲）對應路線與防禦 | `06-equipment-armor.md` | 左手區塊 |
| **項鍊/戒指（HP/MP/回復/屬性上限）** | `06-equipment-armor.md` | — |
| **腰帶（格數/屬性/防禦的階梯）** | `06-equipment-armor.md`、`35-inventory-constraints.md` § 35.1 | — |
| 戰鬥系統（自動/手動） | `03-combat.md` | 全文 |
| 戰鬥公式（攻擊/防禦/命中/迴避） | `21-combat-formula.md` | 全文 |
| **技能傷害走哪條公式（魔法／物理快照／物理普攻）** | `21-combat-formula.md` § 21.4 / § 21.4a、`23-class-magic.md` § 23.1.1 | — |
| ARPG 即時戰鬥（LOS／投射物／位移） | `41-arpg-combat.md` | 全文 |
| **近戰判相鄰格、遠程判真實座標（出手與落腳格共用）** | `41-arpg-combat.md` | § 3.1 |
| **武器普攻射程（弓 10 格，其餘近身）** | `41-arpg-combat.md` | § 3.1 |
| **怪物仇恨範圍 10 格／脫離 15 格** | `41-arpg-combat.md` § 5.2、`25-monster-system.md` § 25.8 | — |
| **突進／後退位移（可施放判定／落點／瞬間跳位／追擊落腳格）** | `41-arpg-combat.md` § 3.6、`23-class-magic.md` § 23.3／§ 23.4 | — |
| **走不到的目標（排除 5 秒、改挑下一隻）／追擊卡住（被怪擋路 2 秒）** | `41-arpg-combat.md` | § 4.3 |
| **定身（怪物不移動、仍攻擊；暈眩也不移動）** | `24-buff-debuff.md` § 24.5.1／§ 24.5.1b | — |
| **自身中心隨機多擊（取後放回）** | `41-arpg-combat.md` | § 3.4 |
| 角色屬性（六大屬性/換算） | `20-attributes.md` | 全文 |
| **星盤（點數／節點分層／跨職業／洗點／數值節點與命星的計入位置）** | `56-star-chart.md` | 全文 |
| **共通盤與職業盤（兩盤共用點數、起點共用、主屬性分區）** | `56-star-chart.md` | § 56.2 |
| **共通盤骨架（同心分層、起點兩路、星座群、外緣、中心命星）** | `56-star-chart.md` | § 56.6「共通盤」 |
| **屬性模板（各職業區攻擊側／防禦側屬性點數、全盤屬性 1:1）** | `56-star-chart.md` | § 56.6「共通盤」 |
| **星點數值、星座（武器專精／主題／防禦／交界）** | `56-star-chart.md` | § 56.6 |
| **職業盤（技能線整圈排開、戰士三條線與雙持線）** | `56-star-chart.md` | § 56.6「職業盤」 |
| **命星（降為星座、保留、新增、爆擊觸發星座、上限 3 顆）** | `56-star-chart.md` | § 56.6「命星」 |
| **最大 MP%／怒氣獲得% 合併節點** | `56-star-chart.md` | § 56.4 |
| **技能延伸（原支／分支、戰士智力與怒氣分支）** | `56-star-chart.md` | § 56.5「技能延伸」 |
| **星盤條件型效果（手持武器、對目標狀態、元素與標籤傷害；與攻擊力% 同乘區）** | `56-star-chart.md` | § 56.4 |
| **命星是終點（不能經命星走到其他節點）** | `56-star-chart.md` | § 56.2 |
| **冷卻縮減公式（詞綴＋buff＋星盤＋智力，上限 50%）** | `21-combat-formula.md` | § 21.4b |
| **星盤篩選欄** | `56-star-chart.md` | § 56.7 |
| **技能等級（職業技能弱化與強化冷卻、職業技能倍率、騎士／妖精逐招例外與依節點數冷卻、基礎魔法無等級與分類、羅馬數字後綴、與隨機技能的關係）** | `56-star-chart.md` | § 56.5 |
| **武器基傷擲骰（白字＋強化的 1/2~全值）** | `21-combat-formula.md` | § 21.3（快照技能／DoT 見 § 21.4a） |
| **哪些傷害會爆擊（魔法技能不爆擊、物理系技能例外）** | `21-combat-formula.md` | § 21.8「適用範圍」 |
| **遠程攻擊吃敏捷、近戰吃力量** | `21-combat-formula.md` § 21.3、`20-attributes.md` § 20.3 | — |
| 角色職業/初始屬性 | `04-character.md` | § 4.2 |
| 新手裝（T1，創角直接穿上） | `04-character.md` | § 4.3 |
| **角色外觀（髮型/睫毛/膚色髮色眼色/四朝向）** | `04-character.md` | § 4.10 |
| 創角的外觀步驟 | `19-account-character.md` | § 19.4（規格見 `04-character.md` § 4.10） |
| 外觀存哪／落點 | `18-data-schema.md` | § 18.7 |
| **武器外觀與揮擊演出（揮擊角度/演出長度）** | `48-vfx.md` | § 48.6 |
| **怪物遠程攻擊的武器演出（弓／擲斧／雙手杖、材質依等級、飛斧、寶珠元素色）** | `48-vfx.md` | § 48.6.5 |
| 技能系統規則 | `05-skill.md` | 全文 |
| **技能標籤（詞綴適用對象、【普攻】【單體技能】等、各技能標籤表）** | `05-skill.md` | § 5.5 |
| 基礎魔法（50 個，1~10 級） | `22-basic-magic.md` | 全文 |
| 職業魔法（6 職業各 7 級） | `23-class-magic.md` | 全文 |
| **戰士（無 MP、雙持、MP 類詞綴重抽）** | `04-character.md` | § 4.13 |
| **戰士怒氣（上限、獲得、減少、消耗）與職業魔法** | `23-class-magic.md` | § 23.9 |
| **戰士專屬詞綴（減少怒氣消耗／怒氣攻擊／怒氣上限／迴避怒氣／怒氣跑速）** | `07-affix.md` | § 7.4、§ 7.6 |
| **戰士雙持（左右手輪流出手、攻速加成）** | `21-combat-formula.md` § 21.3、§ 21.4a、`06-equipment.md` § 6.4 | — |
| **牧師全隊技能（對象範圍／數值以施放者為準／隊友端顯示）** | `23-class-magic.md` | § 23.6 全隊技能規則 |
| **戰吼全隊（隊友效果 80%）** | `23-class-magic.md` | § 23.9 |
| **職業魔法每職業每級限學 1 個（基礎魔法不在此限）** | `23-class-magic.md` | § 23.1 |
| **自身 HP 消耗（穿透減傷、最低 1、血量不足）** | `23-class-magic.md` | § 23.3 血濺咒殺 |
| **魔力護盾（依 MP 比例減傷、與聖光護盾的順序）** | `23-class-magic.md` § 23.5、`24-buff-debuff.md` § 24.4.9 | — |
| **回魔 buff（每次回魔另加最大 MP%）** | `23-class-magic.md` § 23.5、`29-regen.md` § 29.2 | — |
| **被動技能（不可施放、不進快捷列與天賦）／閃避反擊** | `23-class-magic.md` | § 23.7 |
| **絕對迴避次數（煙霧彈）** | `23-class-magic.md` § 23.7、`21-combat-formula.md` § 21.6 | — |
| Buff/Debuff 系統（疊加/控場/DoT/UI） | `24-buff-debuff.md` | 全文 |
| **角色 BuffBar 排列（兩欄、換欄界線、`+N`、手機 icon 尺寸）** | `24-buff-debuff.md` | § 24.8.1 |
| 怪物身上效果的對應（以怪物 id，不以清單位置） | `24-buff-debuff.md` | § 24.3 |
| 角色 Debuff（中毒/流血/詛咒/虛弱/減速/暈眩/沉默） | `24-buff-debuff.md` | § 24.4、§ 24.5、§ 24.10 |
| Debuff 解除手段（道具/免疫詞綴） | `24-buff-debuff.md` | § 24.10 |
| **debuff tag 一覽（免疫詞綴／解除道具／控場免疫的查表 key）** | `24-buff-debuff.md` | § 24.4.1 |
| **技能施加於怪物的 debuff（效果與秒數走技能表，只有 tag 共用）** | `24-buff-debuff.md` | § 24.4.1 下半 |
| 狀態解除道具（解毒/止血/淨化） | `30-items.md` | § 狀態解除道具 |
| **自動天賦（原自動腳本）：天賦格／合成／掉落** | `51-auto-talent.md` | 全文 |
| **條件與動作清單（一律內建，無 tier、無取得管道）** | `51-auto-talent.md` | § 51.4.5~51.4.11 |
| **Buff 條件的參數範圍（buff 技能＋藥水 buff）** | `51-auto-talent.md` | § 51.4.5 |
| **隊友 HP 條件／群體治癒在隊友未滿血時可施放** | `51-auto-talent.md` | § 51.4.7、§ 51.4.10 |
| **隊伍條件（任一隊友的目標 HP／與隊長距離）、跟隨隊長** | `51-auto-talent.md` | § 51.4.5、§ 51.4.9 |
| **目標與場上條件（目標 HP／Boss／獨特魔物／debuff／詠唱／距離、場上判定）戰鬥與常駐共用／常駐的目標是哪一隻** | `51-auto-talent.md` | § 51.4.6 |
| **條件與動作為何不是可收集物** | `51-auto-talent.md` | § 51.4.1、§ 51.12 |
| **天賦格多動作（T3／T4 戰鬥與常駐格條件與動作自由分配、依序取第一個可執行的動作）** | `51-auto-talent.md` | § 51.3、§ 51.3.0 |
| **天賦格取得（等級／合成／Boss 掉落）** | `51-auto-talent.md` | § 51.3.3 |
| **天賦格要先安裝（領取→背包→安裝）** | `51-auto-talent.md` | § 51.3.4 |
| **天賦配置是設定切換（每份各自安裝天賦格，互不影響）／條件與動作是複製** | `51-auto-talent.md` | § 51.3.2、§ 51.5.1 |
| 戰鬥天賦 / 常駐天賦的條件與動作規格 | `03-combat.md` | § 3.12、§ 3.13（＋緊急撤退）。天賦格取得見 `51-auto-talent.md` |
| **戰鬥後等待（門檻、橫幅顯示、競技場不觸發）** | `03-combat.md` | § 戰鬥後等待 |
| 天賦配置（原腳本 Template，分頁切換） | `03-combat.md` | § 3.14 |
| 補給天賦（原村莊腳本：自動買賣／返回掛機點） | `49-village-script.md` | 全文 |
| **裝備篩選條件（販售與拆解保留／存入命中）／「本角色穿得起的」判定基準** | `49-village-script.md` | § 49.4 |
| **補給天賦自動拆解裝備（參數與預設）** | `49-village-script.md` | § 49.4.1 |
| **系統信箱／更新公告（發放與領取）** | `52-mailbox.md` | 全文 |
| 起始畫面改版資訊（只留最新 5 版） | `52-mailbox.md` § 52.6 | 版面見 `19-account-character.md` § 19.3 |
| **補償的版本範圍（單版／到某版之前／全版本）** | `52-mailbox.md` | § 52.2.4 |
| **帳號獎勵（每帳號一次；Season 1 回流獎勵）** | `52-mailbox.md` | § 52.2.5 |
| **管理介面信箱補償（道具／天賦格附件、全部角色／全部帳號／指定帳號／指定角色、帳號待寄、發送歷史）** | `52-mailbox.md` § 52.2.6、`97-selfhosted-server.md` § 97.8 | — |
| **補償寄送紀錄記在角色身上** | `52-mailbox.md` | § 52.2.4.2 |
| **新增補償前必須先問使用者範圍** | `52-mailbox.md` | § 52.2.4.3 |
| **防重複發放看角色身上的計數，不看信箱** | `52-mailbox.md` | § 52.2.3 |
| **增益藥水（回魔／爆擊／回血／慎重，雜貨店與 Boss 共通掉落）** | `30-items.md` | § 30.4a |
| **幸運藥水（掉寶 ×2、上線 2 小時／瓶、可累加、不可交易可存倉庫；BuffBar 綠框倒數）** | `30-items.md` § 30.4b、`24-buff-debuff.md` § 24.8.7 | — |
| 怪物種族/體型/元素 | `25-monster-system.md` | 全文 |
| **怪物球大小依體型（地圖顯示）** | `25-monster-system.md` | § 25.2.1 |
| **怪物美術（AI 四方向素材、人形用角色剪影底圖、產圖與打包腳本、外框與外框色、頭頂物件位置、Wiki 正面圖、demo）** | `25-monster-system.md` | § 25.2.2 |
| 怪物攻擊型別（近戰／遠程物理／遠程魔法） | `25-monster-system.md` | § 25.8「攻擊型別」 |
| 怪物 Debuff 能力 | `25-monster-system.md` | § 25.8（能力值）、§ 25.9（原則/規則） |
| **怪物詠唱（前搖攻擊）** | `25-monster-system.md` | § 25.11 |
| **怪物強化詞綴（詞綴數機率／詞綴表／規則／獎勵／顯示）** | `25-monster-system.md` | § 25.12 |
| **怪物強化詞綴名稱顏色** | `34-ui-guidelines.md` | 怪物強化詞綴顏色 |
| **金幣數字一律千分位** | `34-ui-guidelines.md` | § 34.5a |
| **Wiki 怪物強化詞綴說明** | `43-wiki-system.md` | § 4.3 |
| 元素系統（屬性/克制/傷害顏色） | `42-element-system.md` | 全文 |
| 投射物顏色（依元素、不分敵我） | `42-element-system.md` | § 42.4 |
| 怪物生成/Pressure 機制 | `26-spawn-pressure.md` | 全文 |
| **獨特魔物（定義／套用規則／名單）** | `25-monster-system.md` | § 25.13 |
| **獨特魔物生成（隨機／每 10 分鐘／每 15 分鐘群出、地圖組、UTC+8）** | `26-spawn-pressure.md` | § 26.4.1 |
| **Wiki 地圖頁的 Boss／獨特魔物出現方式說明** | `43-wiki-system.md` | § 4.4 |
| **獨特魔物素質（公式／素質表）** | `28-monster-stats.md` | § 28.1、§ 28.10 |
| **獨特魔物掉落（各自掉落表、獨特材料 10%）** | `27-drop-table.md` | § 27.10 |
| **獨特材料（36 種：重量／賣價／來源）** | `30-items.md` | § 30.2「獨特材料」 |
| **獨特魔物卡片配色** | `34-ui-guidelines.md` | 「獨特魔物卡片」 |
| **Pressure 依組隊人數縮放（門檻 × 在場人數、人數變動時擊殺數同比例縮放）** | `26-spawn-pressure.md` § 26.3「人數變動」、`97-selfhosted-server.md` § 97.7.1 | — |
| **探索列 Pressure 顯示（P 值／擊殺數提示）** | `16-tech-frontend-architecture.md` | § 32.3 |
| 怪物素質表 | `28-monster-stats.md` | 全文 |
| 怪物經驗公式與結算倍率 | `28-monster-stats.md` | § 28.1 |
| **怪物攻擊力曲線（一般怪／Boss）／怪物等級上限與百柱死神 Lv.80 例外** | `28-monster-stats.md` | § 28.1 |
| **回鍋經驗加倍（離線存量）** | `04-character.md` | § 4.11 |
| **離線金幣（狩獵速率、10 分鐘門檻、24 小時上限、寄信）** | `04-character.md` | § 4.12 |
| **離線金幣開關（`OFFLINE_GOLD_ENABLED`，目前關閉）** | `04-character.md` | § 4.12「開關」 |
| 怪物掉落表 | `27-drop-table.md` | 全文 |
| **Boss 專屬素材掉率（一律 10%）與用途（獨特製作）** | `27-drop-table.md` | § 27.6、§ 27.7 |
| 道具定義（藥水/卷軸/材料） | `30-items.md` | 全文 |
| **素材圖示顏色（iconTier）定色規則與等級門檻** | `30-items.md` | § 素材 iconTier 對照（色碼見 `39-batch-sell.md` § 39.3） |
| 城鎮設施（雜貨店/鐵匠/旅館等） | `13-town.md` | § 13.3~13.10 |
| 回城卷軸/死亡機制 | `13-town.md` | § 13.8 |
| 新手 NPC（新手裝備/強化/領取限制） | `13-town.md` | § 13.11 |
| 副本系統/地圖結構 | `09-dungeon.md` | 全文 |
| **龍谷地間與遠古地監的產出分工（重疊等級帶）** | `09-dungeon.md` | § 9.10 |
| HP/MP 自然回復 | `29-regen.md` | 全文 |
| 陣營系統（暫不實作，見 `15-excluded.md` § 15.7） | `10-faction.md` | 全文 |
| 公會系統（建立／名稱／人數上限／邀請／解散／顯示） | `11-guild.md` | 全文 |
| **公會人數上限／一個角色只屬一個公會／盟主轉讓** | `11-guild.md` | § 11.5 |
| **公會倉庫（200 格／全員存取／按需同步／解散消失）** | `11-guild.md` | § 11.8 |
| **拍賣場（上架費 5000／每角色 20 筆／金幣或道具標價／一口價／不過期）** | `57-auction.md` | 全文 |
| **拍賣場成交與下架的信件、裝備信件型別** | `57-auction.md` § 57.5、`52-mailbox.md` § 52.3 | — |
| **拍賣場搜尋（裝備／道具切換、部位／類型／職業／階級／名稱／詞綴多選、詞綴選單分組）** | `57-auction.md` | § 57.6 |
| **拍賣場建築位置（與競技場對稱）、快捷列順序** | `13-town.md` | § 13.2.1 |
| **拍賣場開關（`AUCTION_ENABLED`，1.0.0 起開放）** | `57-auction.md` | § 57.0 |
| **分組選單（長清單單選：搜尋＋可收合分組；道具選單依類別）** | `34-ui-guidelines.md` | § 34.15 |
| 寵物系統 | `12-pet.md` | 全文 |
| 成就/排行榜 | `14-endgame.md` | 全文（排行榜規格在 `37-statistics.md` § 37.4） |
| 每日任務系統（冒險者工會「冒險任務」分頁） | `36-quest-system.md` | 全文 |
| **職業魔法取得（星盤生效節點、等級門檻）** | `23-class-magic.md` § 23.1、`56-star-chart.md` § 56.5 | — |
| **公會 NPC 門面（開放世界才放 NPC）** | `13-town.md` | § 13.2.1 |
| **公會面板（社群分頁與公會 NPC 共用、無公會時的差異、解散只在 NPC）** | `11-guild.md` | § 11.7 |
| **製作任務（鐵匠鋪「製作追蹤」）** | `36-quest-system.md` | § 36.13 |
| **懸賞契約（冒險者工會「懸賞」分頁）** | `53-bounty-contract.md` | 全文 |
| **懸賞清單更新時刻（固定 UTC+8）** | `53-bounty-contract.md` | § 53.4 |
| **懸賞價格級距／定價等級** | `53-bounty-contract.md` | § 53.2 |
| **懸賞保證強化詞綴／掉兩次取比較好** | `53-bounty-contract.md` | § 53.5 |
| **懸賞裝備比較條件（偏好詞綴／順序與開關）** | `53-bounty-contract.md` | § 53.6 |
| **競技場（T4～T6 開放、T7 未開放：段位入場費、波次、一般怪池、票券場、結算、排行榜）** | `55-arena.md` | 全文 |
| **競技場票券場重置時刻（固定 UTC+8）** | `55-arena.md` | § 55.4 |
| 任務追蹤視窗／進行中任務取消 | `36-quest-system.md` | § 36.10.3 |
| **季節活動（通用框架、活動期間、冒險者工會活動分頁）** | `58-seasonal-event.md` | 全文 |
| **季節活動掉落目標（每 6 小時重抽、T4 2 張／T5 3～4 張／T6 1 張地圖、每張 2～3 隻怪、不吃掉寶倍率、組隊各自判定）** | `58-seasonal-event.md` | § 58.3 |
| **季節活動貨幣（聖誕襪：佔格、重量 0、綁角色、活動結束移除）** | `58-seasonal-event.md` | § 58.4 |
| **季節活動兌換（10 個換裝備、30 個換武器，比照一般怪掉落）** | `58-seasonal-event.md` | § 58.5 |
| **任務追蹤的活動列（預設顯示、取消追蹤存 localStorage）** | `58-seasonal-event.md` | § 58.6 |
| **季節活動開禮物（使用 1 個貨幣、類別權重、聖誕襪禮物表、背包機率視窗）** | `58-seasonal-event.md` | § 58.8 |
| **Wiki 活動頁（`/wiki/events`）** | `43-wiki-system.md` | § 4.12.2 |
| 角色統計數據（成就計數） | `37-statistics.md` | 全文 |
| 刪除角色 / 清除線上紀錄 | `37-statistics.md` § 37.4.9、`45-legacy-archive.md` § 45.4.1 | — |
| 地圖控制系統（俯瞰視角/移動/紅點生成/環境主題） | `38-map-control.md` | 全文，地形 catalog 見 § 38.4 |
| 地圖設計（主題地形配方/佈局原型/硬性約束） | `38-map-control.md` | § 38.11~§ 38.12 |
| **背景 render 代別（代別切換、第二代外框、地形邊線、第三代 AI 素材接入）** | `38-map-control.md` | § 38.9「背景 render 代別」 |
| **AI 產地圖素材（ComfyUI、產圖清單、地板／物件後處理、池／沙地／地毯烘焙、砌石牆、倒柱）** | `38-map-control.md` | § 38.9「素材來源」 |
| **AI 候選產圖（擴寫 prompt、Z-Image 完整版／turbo、結構控制、機械檢查、看圖逐項評分、網頁介面流程）** | `38-map-control.md` | § 38.9「候選產圖」 |
| **地板格線設定** | `34-ui-guidelines.md` | § 34.6「地板格線」 |
| **畫面版本設定（第二代球體／第三代素材＋怪物圖）** | `34-ui-guidelines.md` | § 34.6「畫面版本」 |
| **設定「回饋」頁籤（Google 表單預填欄位／只限開放形態／桌面版開系統瀏覽器）** | `34-ui-guidelines.md` | § 34.6「回饋」 |
| 批量販售（依等級一鍵販售/裝備顏色等級） | `39-batch-sell.md` | 全文 |
| 平衡模擬 / 職業輸出平衡健檢（配裝規則見 § 44.2） | `44-dps-prediction.md` | 全文（結論見 § 44.8） |
| 實戰模擬（死神會攻擊）/ 職業生存與補血策略 | `44-dps-prediction.md` | § 44.4 |
| 競技場波次模擬 / 各段位能掛多久 | `44-dps-prediction.md` | § 44.5 |
| **試驗場（木樁／DPS 量測）** | `50-training-ground.md` | 全文 |
| 木樁可調參數（防禦/血量/等級/體型/元素/數量） | `50-training-ground.md` | § 50.4.2 |
| 遺產系統（舊角色唯讀封存） | `45-legacy-archive.md` | 全文 |
| **換季封存與清檔（季數、清空範圍、星盤盤面封存）** | `45-legacy-archive.md` | § 45.1、§ 45.2 |
| 帳號與多角色系統（起始畫面/角色選擇/登出/倉庫共用） | `19-account-character.md` | 全文（帳號規則在 `97-selfhosted-server.md` § 97.5） |
| 角色識別（uuid） | `19-account-character.md` | § 19.4 |
| 資料版本與遷移 | `19-account-character.md` § 19.9、`97-selfhosted-server.md` § 97.4 | — |
| **版本更新自動重新整理（倒數 5 秒／回到原角色／同版本只自動一次）** | `97-selfhosted-server.md` § 97.2、`19-account-character.md` § 19.3 | — |
| **全域倍率（金幣／掉落／經驗／Pressure／生成隻數／怪物血量／怪物攻擊力／Boss 生成）** | `19-account-character.md` § 19.9 | 作用位置：`26-spawn-pressure.md` § 26.4.1（獨特魔物）、`27-drop-table.md` § 27.1、`36-quest-system.md` § 36.3、`28-monster-stats.md` § 28.1、`26-spawn-pressure.md` § 26.2~26.4、`04-character.md` § 4.11 |
| 資料結構設計 | `18-data-schema.md` | 全文 |
| 技術方向 | `16-tech.md` | 全文 |
| 前端架構（目錄/狀態/資料流/組件） | `16-tech-frontend-architecture.md` | 全文 |
| **自架私服（單機＝本機 server／開放＝對外 bind）** | `97-selfhosted-server.md` | 全文（定案） |
| **`server.properties`（設定鍵／生效時機／headless）／連線心跳（ping／閒置斷線／latency 訊息）／狀態同步（`frame` 訊息／欄位編碼）／遠端 action 允許清單／client 端呼叫遠端 action（未連線／失敗提示／本機草稿）／試驗場本機沙盒／action 後套用搜尋模式／action 擁有權／價格與內容由 server 決定／參數驗證／天賦與撤退設定驗證／HTTP 安全標頭／桌面啟動器 API 呼叫者限制／機密檔案權限／tick 錯誤隔離／同連線訊息依序處理／錯誤訊息不終止 server（`bad_json`／`bad_message`／HTTP 400／未處理 rejection）** | `97-selfhosted-server.md` | § 97.2 |
| **帳號／host 帳號／session／同帳號重複進場／斷線重連回原角色／救援碼／登入嘗試限制／註冊限制／同 IP 同時在場與放行名單** | `97-selfhosted-server.md` | § 97.5 |
| **決定性要求（seeded PRNG／tick 時間／純函數）** | `97-selfhosted-server.md` | § 97.6 |
| **地圖實例／換區載圖中／隊伍怪物上限／怪物目標／掉落經驗分配** | `97-selfhosted-server.md` | § 97.7.1 |
| **聊天頻道／聊天紀錄存本機（每角色 300 則、7 天）** | `97-selfhosted-server.md` | § 97.7.2 |
| **組隊（邀請／隊長／離線／跨地圖）** | `97-selfhosted-server.md` | § 97.7.3 |
| **社群視窗（隊伍／公會／在線分頁、邀請徽章）** | `97-selfhosted-server.md` | § 97.7.5 |
| **管理介面** | `97-selfhosted-server.md` | § 97.8 |
| server 端資料表 | `18-data-schema.md` | § 18.12 |
| 雲端全域架構（保留備查，不採用） | `98-online-architecture.md` | § 2 tick 對齊、§ 10 頻寬、§ 13 模板 |
| Pixi 渲染（分層／theme palette／RenderTexture） | `40-pixijs-migration.md` | 全文 |
| In-App Wiki 系統（架構／頁面清單／資料來源／路由） | `43-wiki-system.md` | 全文 |
| **Wiki 改版資訊（每次發版加一列；詳細頁每版由使用者決定；分類為賽季）** | `43-wiki-system.md` | § 4.15 |
| **Wiki 新手開始頁（章節、推薦職業）** | `43-wiki-system.md` | § 4.0 |
| **Wiki 職業頁（總覽、職業特性、可用武器）** | `43-wiki-system.md` | § 4.0.1 |
| **Wiki 詳細頁返回連結（站內返回上一頁／直接開啟連列表）** | `43-wiki-system.md` | § 4 |
| **Wiki 鐵匠鋪（一般／獨特製作切換、獨特配方表）** | `43-wiki-system.md` | § 4.7 |
| **Wiki 技能頁狀態種類（同 category 互蓋的技能／道具）** | `43-wiki-system.md` § 4.6、`24-buff-debuff.md` § 24.3.1 | — |
| 城鎮面板 UI 規範 | `34-ui-guidelines.md` | 全文 |
| **商店／倉庫清單列（名稱＋hover tooltip／窄版折行）** | `34-ui-guidelines.md` | § 34.1「清單列」 |
| **各介面的裝備詳情元件（含鐵匠鋪拆解 hover）** | `34-ui-guidelines.md` | § 34.2「使用場景」 |
| **裝備 tooltip 按住 Alt 顯示數值區間（詞綴／隨機技能）** | `34-ui-guidelines.md` | § 34.2「Alt 顯示區間」 |
| **技能 tooltip 冷卻顯示（扣冷卻縮減、一位小數）** | `07-affix-ability.md` | § 7S.7 |
| 技能面板顯示規則（格子全開/暗亮態/依職業裁切） | `34-ui-guidelines.md` | § 34.7（上限數值見 `05-skill.md` § 5.3） |
| 幀率與渲染解析度上限（桌機／手持）、每幀重繪通則（有變化才畫） | `34-ui-guidelines.md` | § 34.9（`47-mobile.md` § 47.8 只留指標） |
| **線條粗細／描邊色／彩度倍率／分區色相／對比預算** | `34-ui-guidelines.md` | § 34.10（地圖色在 `pixi/mapThemes.ts`） |
| **數量徽章（配色／字級／自動天賦只顯示有無／聊天分頁密語徽章）** | `34-ui-guidelines.md` | § 34.10 |
| **面板按鈕分組與順序（PanelDock）** | `34-ui-guidelines.md` | § 34.10（由 `PanelDock.test.tsx` 把守） |
| **文字選取白名單（預設不可選；紀錄／聊天／輸入格／Wiki／救援碼例外）** | `34-ui-guidelines.md` | § 34.14 |
| 行動裝置適配（斷點/觸控互動/指標拖放/手機版面/PWA） | `47-mobile.md` | 全文（模組邊界見 `16-tech-frontend-architecture.md` § 32.17） |
| 右下角 ⚙／連線延遲顯示（ping 值／分級顏色） | `47-mobile.md` | § 47.6 |
| **特效（強化演出／印記師／戰鬥特效／CSS 與 Pixi 分工）** | `48-vfx.md` | 全文 |
| 裝備強化的成功／失敗演出 | `48-vfx.md` | § 48.4（機率與安定值見 `06-equipment.md` § 6.9~6.10） |
| **特殊強化卷軸（＋／－）** | `06-equipment.md` | § 6.12（圖示描邊見 `34-ui-guidelines.md` § 34.13） |
| **技能特效（原型／技能對應／AoE 一發／通用戰鬥特效）** | `48-vfx.md` | § 48.7（元素色見 `42-element-system.md` § 42.4） |
| **旋風斬旋轉刃光（跟著施法者、每下衝擊波、武器轉圈、中斷收掉）** | `48-vfx.md` | § 48.7.9 |
| **震地猛擊扇形特效、飛斧投擲斧頭** | `48-vfx.md` | § 48.7.10 |
| **扇形範圍判定（張角、長度、主目標方向）** | `41-arpg-combat.md` | § 3.4 |
| **戰士、騎士 10 招（8～10 級 Lv50／60／70，與 5～7 級可同時學）** | `23-class-magic.md` | § 23.1、§ 23.3、§ 23.9 |
| **突進與躍擊演出（斬殺離地跳起，其餘貼地）** | `48-vfx.md` | § 48.7.8 |
| **Buff／Debuff 場上特效（施加閃光／染色／頭頂標記／DoT 粒子）** | `48-vfx.md` | § 48.8（規則與 icon 見 `24-buff-debuff.md`） |

### 依限制查找

| 需要確認的限制 | 必讀文件 |
|---|---|
| 設計文件查不到的硬性規則 | `99-ai-constraints.md` § 99.1 |
| 背包系統限制（容量/負重/互動/顯示/禁止） | `35-inventory-constraints.md` |
| 暫不考慮的系統 | `15-excluded.md` |
| MVP 開發順序 | `17-mvp-priority.md` |
| 世界觀禁止方向 | `01-worldview.md` |

---

## 連動關係圖

實作時修改一個系統，必須檢查連動文件。

- `A ←→ B`、`A ↕ B`：雙向連動，改任一邊都要檢查另一邊
- `A → B`／`B ← A`：單向，改 A 要檢查 B，反向不成立
- `✕`：明確不連動

```
【裝備／詞綴／印記】
06-equipment.md ←→ 07-affix.md ←→ 08-quality.md ←→ 13-town.md（鐵匠鋪／印記師）
  § 6.9~6.10 ←→ 35-inventory-constraints.md § 35.5.5（強化入口在背包）
       ↕                    ↕
06-equipment-acquire.md ────┘（§ 6A.6 ←→ § 7.2；§ 6A.3 ←→ 18-data-schema.md § 18.8）
       ↕                     └→ 30-items.md（材料／卷軸）
       ↕
06-equipment-weapons.md / 06-equipment-armor.md ←→ 28-monster-stats.md
       ↕
06-equipment-requirement.md
       ↕
07-affix-tier7.md ←→ 07-affix.md § 7.12
07-affix.md § 7.9（跑速）←→ 38-map-control.md「移動規則」
07-affix.md § 7.9（荊棘傷害）←→ 07-affix-ability.md § 7S.5（荊棘反彈）
07-affix.md § 7.6（格擋率）←→ 21-combat-formula.md § 21.9
07-affix-ability.md ←→ 07-affix.md § 7.13 ←→ 07-affix-tier7.md
  ←→ 05-skill.md § 5.5（技能標籤）←→ 07-affix.md § 7.4／§ 7.9 ←→ 21-combat-formula.md § 21.3／§ 21.4
  ←→ 06-equipment-acquire.md § 6A.3／§ 6A.6 ←→ 13-town.md § 13.5
  ←→ 21-combat-formula.md § 21.4b／§ 21.8 ←→ 23-class-magic.md § 23.3~§ 23.7 ←→ 24-buff-debuff.md § 24.4.3
  ←→ 24-buff-debuff.md § 24.4.9 ←→ 18-data-schema.md § 18.3 ←→ 46-sigil.md § 46.9 ←→ 53-bounty-contract.md
  ←→ 34-ui-guidelines.md ←→ 43-wiki-system.md § 4.1／§ 4.2.1
  ←→ 25-monster-system.md § 25.12.3（荊棘不反彈擴散）
  ←→ 29-regen.md § 29.1／§ 29.2（低血／低魔回復）
  ←→ 24-buff-debuff.md § 24.4.1（凍結打擊減速、挑釁怒吼擴散）←→ 21-combat-formula.md § 21.5（逆境）
  ←→ 97-selfhosted-server.md § 97.4（v12 追加傷害換算、v13 燃燒改專注打擊）
  ←→ 21-combat-formula.md § 21.5／§ 21.6／§ 21.16 ←→ 24-buff-debuff.md § 24.4.3
  ←→ 18-data-schema.md § 18.3 ←→ 97-selfhosted-server.md § 97.4
  ←→ 43-wiki-system.md § 4.1／§ 4.2／§ 4.2.1
       ↕
46-sigil.md
  ←→ 07-affix.md § 7.11
  ←→ 27-drop-table.md § 27.8 ←→ 30-items.md
  ←→ 13-town.md § 13.13 ←→ 43-wiki-system.md
  ←→ 35-inventory-constraints.md § 35.20

【數值校準（來源文件改動後必須重跑）】
06-equipment-requirement.md（武器規格：件數／職業階梯上限／走向）
  ← 04-character.md / 05-skill.md / 20-attributes.md / 21-combat-formula.md
  ← 07-affix.md / 22-basic-magic.md / 23-class-magic.md / 28-monster-stats.md
44-dps-prediction.md（驗算腳本）
  ← 04-character.md / 20-attributes.md / 21-combat-formula.md / 41-arpg-combat.md
  ← 06-equipment.md / 07-affix.md / 07-affix-tier7.md / 07-affix-ability.md / 08-quality.md / 46-sigil.md § 46.12
  ← 22-basic-magic.md / 23-class-magic.md / 28-monster-stats.md
  ← 24-buff-debuff.md § 24.3 / 42-element-system.md § 42.2 / 51-auto-talent.md § 51.3
  ← 25-monster-system.md § 25.12 / 27-drop-table.md § 27.5（競技場模擬）
  ← 06-equipment-requirement.md（法杖魔攻）/ 06-equipment-armor.md（防具路線與素質需求）

【戰鬥／技能／Buff】
03-combat.md ←→ 04-character.md ←→ 05-skill.md ←→ 20-attributes.md
       ↕                                    ↕
21-combat-formula.md                 22-basic-magic.md / 23-class-magic.md
       ↕                                                        ↕
24-buff-debuff.md § 24.4.1 ←→ 25-monster-system.md § 25.8~25.9
24-buff-debuff.md § 24.3.1 ←→ 43-wiki-system.md § 4.6（狀態種類）←→ 22-basic-magic.md / 23-class-magic.md / 56-star-chart.md § 56.5
25-monster-system.md § 25.11 ←→ 48-vfx.md § 48.7a ←→ 51-auto-talent.md § 51.4.6
25-monster-system.md § 25.8（攻擊型別）←→ 48-vfx.md § 48.6.5 ←→ 42-element-system.md § 42.4
25-monster-system.md § 25.2.1（球大小）←→ 03-combat.md § 3.6.1（目標環）/ 48-vfx.md § 48.7a（詠唱條）
25-monster-system.md § 25.2.2（怪物圖外框色）←→ § 25.12.5 ←→ 34-ui-guidelines.md「怪物強化詞綴顏色」
       ↕                                                        ↕
07-affix.md § 7.10 ←→ 30-items.md ←→ 13-town.md ←→ 27-drop-table.md
       ↕
16-tech-frontend-architecture.md（Icon 系統 / BuffBar / 浮動面板視窗 / Tooltip）
56-star-chart.md
  ←→ 20-attributes.md § 20.4／§ 20.5／§ 20.6.2／§ 20.9 ←→ 04-character.md § 4.9
  ←→ 05-skill.md § 5.3 / 22-basic-magic.md / 23-class-magic.md
  ←→ 21-combat-formula.md § 21.3／§ 21.4／§ 21.4a／§ 21.4b／§ 21.4c ←→ 07-affix-ability.md § 7S.5 ←→ 24-buff-debuff.md（聖光護盾）
  ←→ 97-selfhosted-server.md § 97.8（管理介面角色查詢的星盤）

【怪物／元素／掉落】
25-monster-system.md ←→ 26-spawn-pressure.md ←→ 28-monster-stats.md
                ↕
42-element-system.md ←→ 05-skill.md / 22-basic-magic.md / 23-class-magic.md / 40-pixijs-migration.md
                                                        ↕
                                                  27-drop-table.md ←→ 30-items.md
                                                        ↕
                                                  06-equipment-acquire.md
28-monster-stats.md § 28.1 → 04-character.md § 4.9 ←→ 09-dungeon.md
26-spawn-pressure.md § 26.3（掉落倍率）→ 27-drop-table.md
06-equipment.md § 6.7（主力武器類型）→ 27-drop-table.md § 27.1（武器職業偏向）
26-spawn-pressure.md § 26.3（公式）→ 16-tech-frontend-architecture.md § 32.3（探索列 Pressure 顯示）
25-monster-system.md § 25.12（強化詞綴）→ 26 § 26.5 / 27 § 27.1 / 28 § 28.1 / 21 § 21.5、§ 21.11
  / 24 § 24.4.2、§ 24.4.9、§ 24.8.3 / 34「怪物強化詞綴顏色」/ 43 § 4.3 / 51 § 51.4.4、§ 51.4.6、§ 51.4.9
04-character.md § 4.11（回鍋經驗加倍）
  ✕  26-spawn-pressure.md —— 經驗軸與 Pressure 刻意不相接，見 § 4.11 連動注意
  ←→ 18-data-schema.md § 18.11
04-character.md § 4.12（離線金幣）
  ←→ 18-data-schema.md § 18.11
  ←→ 52-mailbox.md § 52.2 / § 52.2.3
  ←  27-drop-table.md § 27.1（狩獵金幣＝實際掉落量）
  ←→ 15-excluded.md § 15.1 / 14-endgame.md § 14.2
  ←→ 43-wiki-system.md § 4.0（開始頁條目隨「開關」）

【角色外觀】
04-character.md § 4.10
  ←→ 48-vfx.md § 48.6
  ←→ 97-selfhosted-server.md § 97.8（管理介面角色查詢的外觀）
  ←→ 19-account-character.md § 19.4 / § 19.9
  ←→ 18-data-schema.md § 18.7
  ←→ 40-pixijs-migration.md
  ←→ 45-legacy-archive.md § 45.2
  ←→ 13-town.md § 13.2.1

【帳號／資料／統計】
19-account-character.md ←→ 04-character.md（§ 4.10）／20-attributes.md § 20.10
       ↕      ←→ 97-selfhosted-server.md § 97.5
18-data-schema.md
       ↕      ←→ 13-town.md
       ↕      ←→ 35-inventory-constraints.md § 帳號倉庫／§ 35.17
       ↕      ←→ 16-tech-frontend-architecture.md
       ↕      ←→ 97-selfhosted-server.md § 97.4（§ 18.12）
37-statistics.md § 37.4 ←→ 97-selfhosted-server.md § 97.4
45-legacy-archive.md ←→ 56-star-chart.md § 56.8（觸發：大改版清檔）／§ 56.2（盤面封存）
       ↕      ←→ 18-data-schema.md § 18.12（seasonId、legacy 表）／17-mvp-priority.md（換季）
45-legacy-archive.md § 45.1（清空範圍）←→ 57-auction.md § 57.9（拍賣掛單）／52-mailbox.md § 52.2.6（管理介面補償紀錄）

【自架私服】
97-selfhosted-server.md
  ←→ 19-account-character.md § 19.1 / § 19.4 / § 19.9
  ←→ 18-data-schema.md § 18.1 / § 18.6 / § 18.7 / § 18.12（§ 97.7.2 聊天不進資料庫）
  ←→ 37-statistics.md § 37.4
  ←→ 26-spawn-pressure.md § 26.2 / § 26.3（§ 97.7.1）
  ←→ 27-drop-table.md § 27.1（§ 97.7.1 掉落分配與掉寶倍率）
  ←→ 30-items.md § 30.4b（§ 97.7.1 幸運藥水只算被抽中的成員）
  ←→ 25-monster-system.md § 25.8 / 41-arpg-combat.md § 5.2（§ 97.7.1）
  ←→ 38-map-control.md § 38.14（§ 97.7.1）
  ←→ 16-tech.md / 16-tech-frontend-architecture.md § 32.5 / § 32.6 / § 32.10
  ←→ 35-inventory-constraints.md § 35.17
  ←→ 56-star-chart.md § 56.7（§ 97.8 角色查詢的星盤）
  ←→ 34-ui-guidelines.md「詳細狀態面板」/ § 34.7（§ 97.8 角色查詢的能力值、技能）
  ←→ 51-auto-talent.md § 51.13 / 03-combat.md § 3.13 / § 3.14（§ 97.8 角色查詢的天賦配置）
  ←→ 13-town.md § 13.8 倉庫 / 57-auction.md § 57.9（§ 97.8 角色查詢的倉庫與拍賣中）
  ←→ 47-mobile.md § 47.6 / § 47.9
  ←→ 52-mailbox.md § 52.2.3 / § 52.2.4
  ←→ 50-training-ground.md § 50.4（§ 97.2 試驗場本機沙盒）
  ←→ 15-excluded.md § 15.8 / 17-mvp-priority.md § 17.5
  ←  19-account-character.md § 19.9 全域倍率（§ 97.2 `server.properties`）
  ←  98-online-architecture.md § 2 / § 10 / § 13
  ←→ 11-guild.md（§ 97.1 單機不畫／§ 97.7.1 在線名單／§ 97.7.2 公會頻道／§ 97.7.5 社群視窗／§ 97.10 徽章）
  ✕  10-faction.md —— 陣營不做（15-excluded.md § 15.7）

【公會】
11-guild.md
  ←→ 13-town.md § 13.2.1 / § 13.3（公會 NPC）
  ←→ 18-data-schema.md § 18.12（`guilds`／`guild_members`）
  ←→ 19-account-character.md § 19.4（名稱字元與比對鍵）
  ←  20-attributes.md（魅力）
  ←→ 34-ui-guidelines.md § 34.10（PanelDock）
  ←→ 13-town.md § 13.8 / 35-inventory-constraints.md § 35.12（公會倉庫，§ 11.8）

【背包／負重】
35-inventory-constraints.md ←→ 20-attributes.md
       ↕                              ↕
30-items.md                    06-equipment.md
       ↕                              ↕
13-town.md                     16-tech-frontend-architecture.md（BagPanel）
       ↕
34-ui-guidelines.md ←→ 18-data-schema.md

【UI／特效／行動裝置】
48-vfx.md
  ←  34-ui-guidelines.md § 34.9
  ←  06-equipment.md § 6.9~6.10
  ←  46-sigil.md
  ←  42-element-system.md § 42.4
  ←  22-basic-magic.md / 23-class-magic.md（§ 48.7.3）
  ←  24-buff-debuff.md § 24.4 / § 24.8
  ←→ 40-pixijs-migration.md（EffectLayer）
       ↕
16-tech-frontend-architecture.md § 32.15.1 / § 32.17
       ↕
47-mobile.md
  ←→ 34-ui-guidelines.md § 34.6 / § 34.9
  ←→ 35-inventory-constraints.md § 35.1.3 / § 35.1.5 / § 35.5.3
  ←→ 24-buff-debuff.md § 24.8.1 / § 24.8.3
       ↕
34-ui-guidelines.md § 34.10 ←→ § 34.1 / § 34.6 / § 34.8
34-ui-guidelines.md § 34.14 ←→ 43-wiki-system.md / 97-selfhosted-server.md § 97.5（選取白名單）

【任務／販售／村莊】
36-quest-system.md ←→ 13-town.md ←→ 30-items.md
       ↕
27-drop-table.md / 28-monster-stats.md ←→ 09-dungeon.md
       ↕
30-items.md § 30.4b（幸運藥水）
  ←→ 27-drop-table.md § 27.1（掉寶倍率因子）
  ←→ 52-mailbox.md § 52.2.5（取得方式）
  ←→ 18-data-schema.md § 18.11（luckyPotionMs）
  ←→ 24-buff-debuff.md § 24.8.7（BuffBar 倒數格）

53-bounty-contract.md
  ←→ 36-quest-system.md § 36.10.3 / § 36.11 / § 36.12
  ←→ 13-town.md § 13.10
  ←→ 25-monster-system.md § 25.12.1
  ←→ 27-drop-table.md § 27.1 / § 27.5
  ←→ 26-spawn-pressure.md § 26.3（第二次判定不乘 Pressure）
  ←  49-village-script.md § 49.4（穿得起的判定）
  ←  13-town.md § 13.13.1（區間位置公式）
  ←→ 18-data-schema.md § 18.6 / 97-selfhosted-server.md § 97.2 / § 97.7.1
  ←→ 43-wiki-system.md § 4.11
       ↕
55-arena.md（T4～T6 已實作）
  ←  27-drop-table.md § 27.5（王名單）
  ←  25-monster-system.md § 25.12（強化詞綴）
  ←→ 13-town.md § 13.2.1（競技場建築）
  ←  03-combat.md § 3.13 / 97-selfhosted-server.md § 97.7.1
  ←→ 37-statistics.md § 37.1 / § 37.5（死亡統計、排行榜）
  ←→ 44-dps-prediction.md § 44.5（波次模擬）
       ↕
25-monster-system.md § 25.13（獨特魔物）
  ←→ 26-spawn-pressure.md § 26.4.1 ←→ 19-account-character.md § 19.9（Boss 生成倍率）
  ←→ 28-monster-stats.md § 28.1 / § 28.10
  ←→ 27-drop-table.md § 27.8 / § 27.9 / § 27.10 ←→ 30-items.md（獨特材料、增益藥水）
  ←→ 24-buff-debuff.md § 24.6（控場免疫）
  ←→ 51-auto-talent.md § 51.3.3 / § 51.4.6（天賦格、目標是獨特魔物）/ 37-statistics.md（擊殺數）
  ←→ 36-quest-system.md § 36.3.2 / § 36.8.2 / § 36.12.5 ←→ 53-bounty-contract.md § 53.1
  ←→ 34-ui-guidelines.md「獨特魔物卡片」/ 43-wiki-system.md § 4.3 / § 4.4
  ←→ 18-data-schema.md（`isUnique`／`spawnMode`／`spawnGroup`）
       ↕
06-equipment-acquire.md § 6A.3.1（獨特製作）
  ←  27-drop-table.md § 27.6 / § 27.10（Boss 專屬素材、獨特材料）
  ←→ 30-items.md § 製作用途標記 / 39-batch-sell.md（素材有用途判定）
  ←→ 07-affix.md § 7.1 / § 7.2 ←→ 07-affix-ability.md § 7S.2 / § 7S.8 ←→ 46-sigil.md § 46.9
  ←→ 13-town.md § 13.5 / 18-data-schema.md § 18.3 / § 18.8
  ←→ 43-wiki-system.md § 4.7（獨特配方表）
       ↕
36-quest-system.md § 36.13 ←→ 13-town.md § 13.5
       ↕                    ←  06-equipment-acquire.md § 6A.3
       ↕                    ←  18-data-schema.md § 18.8
       ↕
39-batch-sell.md ←→ 06-equipment-acquire.md ←→ 30-items.md ←→ 34-ui-guidelines.md
       ↕
49-village-script.md（`systems/shop.ts`）
  ←→ 03-combat.md § 3.14
  ←→ 34-ui-guidelines.md § 34.10
  ←→ 38-map-control.md
  ←→ 35-inventory-constraints.md
  ←→ 13-town.md § 13.8
  ←  06-equipment.md § 6A.8.8（§ 49.4 的素質判定）

【地圖】
38-map-control.md ←→ 03-combat.md / 41-arpg-combat.md
       ↕                    ↕
26-spawn-pressure.md   09-dungeon.md
       ↕                    ↕
40-pixijs-migration.md ←→ 16-tech-frontend-architecture.md
38-map-control.md § 38.9（背景 render 代別）←→ 34-ui-guidelines.md § 34.6（地板格線）/ 25-monster-system.md § 25.2.1（怪物外框）
38-map-control.md § 38.9（素材來源）←→ 25-monster-system.md § 25.2.2（怪物美術，共用 ComfyUI 腳本與後處理）
38-map-control.md § 38.9（候選產圖）←→ 25-monster-system.md § 25.2.2（新怪物先跑候選流程）
04-character.md § 4.10（角色剪影比例）→ 25-monster-system.md § 25.2.2（人形怪物底圖）

【自動天賦／信箱】
51-auto-talent.md
  ←→ 03-combat.md § 3.12~3.14
  ←→ 49-village-script.md
  ←→ 27-drop-table.md § 27.9（只有天賦格）
  ←→ 30-items.md § 天賦格
  ←→ 35-inventory-constraints.md § 35.21
  ←→ 18-data-schema.md § 18.9
  ←→ 13-town.md § 13.8
  ←→ 34-ui-guidelines.md
  ←→ 43-wiki-system.md
  ←→ 16-tech-frontend-architecture.md（scriptRunner / villageScriptRunner）
  ←→ 25-monster-system.md（§ 51.4.4）
  ←  04-character.md § 4.9
       ↕
52-mailbox.md
  ←→ 57-auction.md § 57.5
  ←→ 30-items.md § 30.4b / 45-legacy-archive.md § 45.1 / 18-data-schema.md § 18.12（§ 52.2.5 帳號獎勵、幸運藥水、account_mail_keys）
  ←→ 97-selfhosted-server.md § 97.8 / 18-data-schema.md § 18.12（§ 52.2.6 管理介面補償、pending_account_mail、admin_account_mail_keys、admin_mail_log；換季清空見 45-legacy-archive.md § 45.1）
  ←→ 19-account-character.md § 19.3（§ 52.6 起始畫面改版資訊）
  ←→ 43-wiki-system.md § 4.15（§ 52.6 精簡版 ↔ Wiki 改版資訊，每次發版兩邊都寫）
  ←→ 51-auto-talent.md § 51.3.3~51.3.4
  ←→ 35-inventory-constraints.md § 35.21
  ←→ 19-account-character.md § 19.9
  ←→ 34-ui-guidelines.md § 34.10
  ←→ 18-data-schema.md
  ←→ 30-items.md

【分組選單】
34-ui-guidelines.md § 34.15
  ←→ 51-auto-talent.md § 51.4.10～§ 51.4.11（道具參數）
  ←→ 57-auction.md § 57.2 / § 57.6

【拍賣場】
57-auction.md
  ←→ 43-wiki-system.md（開始頁條目隨 § 57.0 開關）
  ←→ 52-mailbox.md § 52.2 / § 52.3 / § 52.4
  ←→ 13-town.md § 13.2.1 / § 13.3
  ←  06-equipment-acquire.md § 6A.3（取用來源）
  ←→ 97-selfhosted-server.md § 97.1 / § 97.7
  ←→ 18-data-schema.md § 18.10 / § 18.12
  ←→ 35-inventory-constraints.md § 35.3.1
  ←  07-affix.md / 07-affix-tier7.md（詞綴篩選）
  ←→ 34-ui-guidelines.md § 34.15（分組選單）

【季節活動】
58-seasonal-event.md
  ←→ 13-town.md § 13.10 / 36-quest-system.md § 36.10.1 / § 36.10.3
  ←→ 30-items.md § 30.5（貨幣道具）
  ←  13-town.md § 13.4（禮物的雜貨店品項）/ 46-sigil.md（禮物印記）
  ←  27-drop-table.md § 27.1 / § 27.3（候選地圖階級）
  ←  27-drop-table.md § 27.1（兌換比照一般怪掉落）/ 07-affix.md § 7.7 / 06-equipment.md § 6.7
  ←  55-arena.md § 55.1（兌換的詞綴區域等級）
  ←  35-inventory-constraints.md § 35.3.1 / 55-arena.md § 55.8（綁角色）
  ←→ 35-inventory-constraints.md § 35.5.5（機率查詢）
  ←→ 43-wiki-system.md § 4.12.2（Wiki 活動頁）

【試驗場】
50-training-ground.md
  ←→ 13-town.md § 13.2.1 / § 13.3
  ←→ 38-map-control.md § 38.4
  ←→ 21-combat-formula.md
  ←→ 06-equipment.md § 6.11 ←→ 42-element-system.md
  ←→ 29-regen.md § 29.2
  ←→ 44-dps-prediction.md
  ←→ 97-selfhosted-server.md § 97.2（線上模式本機沙盒）
  ✕  27-drop-table.md / 28-monster-stats.md / 37-statistics.md

【新手指引】
13-town.md § 13.11（STARTER_TIPS）
  ← 02-core-loop.md / 03-combat.md / 41-arpg-combat.md
  ← 13-town.md § 13.7~13.8 / § 13.9~13.10
  ← 30-items.md § 30.1~30.2
  ← 06-equipment.md § 6.1 / § 6.8~6.10
  ← 35-inventory-constraints.md § 35.2 / 20-attributes.md § 20.7
  ← 36-quest-system.md / 43-wiki-system.md

【Wiki 新手開始／職業】
43-wiki-system.md § 4.0（StartPage 硬編碼說明）／§ 4.0.1（ClassesPage 職業特性）
  ← 04-character.md § 4.4~4.8 / 20-attributes.md / 24-buff-debuff.md § 24.4.1
  ← 06-equipment-acquire.md § 6A.1 / § 6A.3 / 13-town.md § 13.3 / § 13.11
  ← 36-quest-system.md / 51-auto-talent.md / 15-excluded.md
```
