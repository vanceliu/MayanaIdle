# 43 — In-App Wiki 系統

## 1. 概述

遊戲內建 Wiki 系統，提供玩家查閱所有遊戲資料（怪物、武器、防具、道具、技能、地圖、製作等）。
資料來源為 seed 資料與 models 常數，**非後端 API**，頁面以 React 元件直接讀取靜態資料渲染。

路由前綴：`/wiki`

## 2. 架構

```
client/src/wiki/
├── components/
│   ├── WikiLayout.tsx    — 整體版面（header + sidebar nav + <Outlet>）
│   ├── WikiLayout.css
│   ├── WikiBackLink.tsx  — 詳細頁返回連結（§ 4「詳細頁返回連結」）
│   └── WikiTable.css     — 共用表格樣式、分頁切換按鈕（`.wiki-chip`）
├── data/
│   ├── assetCredits.ts   — 第三方素材標注資料（非遊戲資料，故不放 hooks）
│   └── classGuide.ts     — 職業定位、主屬性與職業特性文字（開始頁與職業頁共用）
├── hooks/
│   └── useWikiData.ts    — 資料存取 hook（直接 import seed/model）
├── pages/
│   ├── WikiHome.tsx      — 首頁（分類卡片導覽）
│   ├── WikiHome.css
│   ├── StartPage.tsx     — 新手開始（依遊玩順序的教學）
│   ├── ClassesPage.tsx   — 職業（總覽＋各職業詳細）
│   ├── WeaponsPage.tsx   — 武器列表 + 單件詳細
│   ├── ArmorPage.tsx     — 防具列表 + 單件詳細
│   ├── AffixesPage.tsx   — 詞綴適用部位、階級數值、掉落機率
│   ├── MonstersPage.tsx  — 怪物列表 + 單隻詳細（含掉落）
│   ├── MapsPage.tsx      — 地圖/區域結構
│   ├── ItemsPage.tsx     — 道具列表 + 單件詳細
│   ├── SkillsPage.tsx    — 通用魔法 + 職業專屬技能
│   ├── StarChartPage.tsx — 星盤規則、節點數值、命星、配點模擬
│   ├── CraftingPage.tsx  — 鐵匠鋪配方
│   ├── ExpTablePage.tsx  — 等級經驗表
│   ├── AttributesPage.tsx— 屬性公式說明
│   ├── CombatPage.tsx    — 戰鬥計算公式
│   ├── QuestsPage.tsx    — 任務系統
│   ├── TalentsPage.tsx   — 自動天賦（三種類型的條件／動作、天賦格與合成）
│   └── CreditsPage.tsx   — 第三方素材來源與授權
```

## 3. 資料來源

| Wiki 頁面 | 資料來源 |
|-----------|---------|
| 改版資訊 | 改動條列為硬編碼文字；Season 2 的星盤點數、命星上限、技能等級數、怒氣、裝備附著費用、新隨機技能名稱讀 model 常數 |
| 新手開始 | `CLASS_BASE_ATTRIBUTES`／`getAvailablePoints`（`models/character`）、`getRegionsByZone`／`ZONES`（`models/mapData`）、預設天賦（`models/scriptEngine`）等 model 常數；說明文字硬編碼 |
| 職業 | `CLASS_BASE_ATTRIBUTES`、`CLASS_HP_MP_FORMULA`、`CLASS_BASE_DODGE`、`CLASS_MAGIC_RESTRICTIONS`／`getBasicMagicLearnText`、`CLASS_SKILLS`、`EQUIPMENT_SEEDS`；定位與特性文字在 `data/classGuide.ts` |
| 武器 | `EQUIPMENT_SEEDS`（`isWeaponEquipment(slot, type)`） |
| 防具 | `EQUIPMENT_SEEDS`（`isArmorEquipment(slot, type)`，含盾牌／魔導書／臂甲） |
| 戰鬥計算 | `BASE_CHARACTER_DEFENSE`、`DAMAGE_REDUCTION_CAP`、`MAGIC_DEFENSE_CAP`、`MAGIC_DEFENSE_PER_PERCENT`、`MAGIC_DEFENSE_CONTRIBUTION_CAP`（`systems/combat`）、`ACCESSORY_MAGIC_RESIST_PER_LEVEL`（`systems/enhancement`） |
| 詞綴 | `AFFIX_DEFINITIONS`、`SPECIAL_AFFIX_DEFINITIONS`、`AFFIX_TIERS`、`AFFIX_TIER_OVERRIDES`、`getTierWeights`／`getBossTierWeights`、`getSpecialAffixChance`（`models/affix`） |
| 怪物 | `MONSTER_SEEDS` |
| 地圖 | `ZONES`、`REGIONS`（`models/mapData`） |
| 道具 | `ITEM_DEFINITIONS` |
| 技能 | `SKILL_CATALOG`、`CLASS_SKILLS`、`CLASS_MAGIC_RESTRICTIONS` |
| 製作 | `CRAFTING_RECIPES`（`db/seed`） |
| 經驗表 | `getExpToNextLevel()`（`systems/levelUp`）—— 公式定義見 `04-character.md` § 4.9 |
| 屬性公式 | 硬編碼文字（對應 `systems/combat.ts` 計算） |
| 掉落 | `DROP_TABLE_SEEDS`、`BOSS_DROP_TABLE_SEEDS` |
| 任務 | `QUEST_TEMPLATES`、guild 相關 seed |
| 自動天賦 | `COMBAT_*` / `PERSISTENT_*` / `SCRIPT_DEBUFF_LABELS`（`models/scriptEngine`）、`VILLAGE_*_LABELS`（`models/villageScript`）—— 條件與動作名稱與編輯器共用同一份常數，判定頻率為硬編碼文字（規格見 `03-combat.md` § 3.12~3.14、`49-village-script.md`；天賦格見 `51-auto-talent.md`） |
| 素材來源 | `ASSET_CREDITS`（`client/src/wiki/data/assetCredits.ts`），與 `client/src/assets/CREDITS.md` 同步維護 |

### useWikiData.ts 提供的 hook

- `useMonsterList()` / `useMonstersByArea(area)`
- `useWeaponList()` / `useArmorList()`
- `useEquipmentByName(name)` / `useEquipmentById(id)`
- `useDropTableByArea(area)` / `useBossDropTableByName(bossName)`
- `useDropSourceForItem(itemName)` / `useDropSourceForItemId(id)`
- `useZones()` / `useRegions()` / `useRegionById(id)`
- `getDropRate(dropValue)` — 將 dropValue 換算為百分比字串
- `getDropItemName(drop)` — 從 drop entry 取得顯示名稱
- `getAreaDisplayName(areaId)` — 區域 ID 轉中文名
- `getWikiEquipmentPath(name)` — 裝備名稱轉詳細頁路徑（防具走 `/wiki/armor`，武器走 `/wiki/weapons`）。
  跨頁連到裝備詳細頁一律用這個，不可自行判斷 `type === 'armor'`（會把副手防具連錯頁）

## 4. 頁面功能

**詳細頁返回連結**（道具、怪物、地圖詳細頁，`WikiBackLink`）：放在頁面最上方。
站內點進來時為「← 返回上一頁」，回到來源頁；直接開啟（網址、書籤，無站內上一頁）時為連到列表頁的「← 返回道具總表」／「← 返回怪物列表」／「← 返回地圖總覽」。

### 4.0 新手開始 (StartPage)
- 左側選單排在「首頁」之後，標籤「開始」；Wiki 首頁有「新手開始」卡片
- 一頁到底，頂端章節目錄（按鈕捲動到該章）
- 章節依序：建立角色與選擇職業、薄暮村與新手指導員、第一次出城、遊戲機制、任務、裝備成長、鐵匠鋪製作、換地圖、技能與自動天賦、之後可以玩什麼
- 新手推薦職業：**妖精**（職業表標「（推薦）」）
- 每章只講做什麼與為什麼，細節以連結導到對應 Wiki 頁；數值取 model 常數，不寫死
- 與遊戲內新手指引（`13-town.md` § 13.11 `STARTER_TIPS`）各自獨立，不互相引用
- 只介紹已實作的系統；`15-excluded.md` 的排除項目不出現
- 「技能與自動天賦」章註明魔法書與製作素材可放在背包或兩種倉庫（`06-equipment-acquire.md` § 6A.3）；職業魔法由星盤學會（`23-class-magic.md` § 23.1）
- 「之後可以玩什麼」章的拍賣場列：`AUCTION_ENABLED` 為 false 時不列（`57-auction.md` § 57.0）；只在開放世界、上架費與筆數上限讀 `models/auction.ts` 常數、成交經信箱交付（`57-auction.md`）
- 「遊戲機制」章介紹回鍋加倍（讀 `systems/restedExp.ts` 常數，`04-character.md` § 4.11）；離線收益只在 `OFFLINE_GOLD_ENABLED` 為 true 時介紹（`04-character.md` § 4.12「開關」），關閉時「上線才會進行」寫明沒有離線收益；介紹時以粗體強調只有金幣（離線不得經驗與掉落物），只寫取得方式（離線滿門檻後上線、信箱領取）與「金額依最近一次登入期間所做的事情決定」，不寫計算方式

### 4.0.1 職業 (ClassesPage)
- 左側選單排在「開始」之後，標籤「職業」；Wiki 首頁有「職業」卡片；開始頁職業表下方連到本頁
- 總覽表：職業、定位、主屬性、HP 比值／加成、MP 比值／加成、基礎迴避、基礎魔法上限（最高級／最多個數）
- 各職業以分頁按鈕（`.wiki-chip`）切換，依序：摘要（定位、HP／MP 公式、基礎迴避、基礎魔法學習條件）、職業特性、初始屬性與可分配點數、可用武器、職業魔法
- 職業特性：`04-character.md` § 4.4～§ 4.8、§ 4.13「特色」中有數值的規則；數值讀常數與技能定義（`getClassTraits()`），沒有則顯示「無」
- 可用武器：各武器類型該職業可裝備的最高 Tier，由武器模板 `requiredClass` 算出；無 `requiredClass` 視為全職業
- 職業魔法：級數、名稱、開放等級；效果連到技能頁
- 基礎魔法學習條件文字與技能頁共用 `getBasicMagicLearnText()`
- 戰士的職業特性列：怒氣取代 MP、不能學基礎魔法、MP 類詞綴重抽、雙持（`04-character.md` § 4.13）

### 4.1 武器頁 (WeaponsPage)
- 列表模式：名稱、類型、對小怪／對大怪、**射程**、命中、額攻、材質、安定值、雙手、附加效果、職業限制、取得方式
- 詳細模式：`/wiki/weapons/:name`，含完整屬性、強化資訊
- 列表下方附〈T7 獨有詞綴〉節：武器池（`UniqueAffixSection`，`wiki/components/UniqueAffixTable.tsx`）
- 列表下方附〈隨機技能〉節：武器組（`07-affix-ability.md`）
- 篩選：武器類型、材質、裝備階級、關鍵字
- 排序：名稱、類型、對小怪、對大怪
- **不含盾牌／魔導書／臂甲**：三者分類是防具（`06-equipment.md` § 副手裝備），列在防具頁

- 取得方式（武器頁與防具頁共用，`wiki/acquireLabel.ts`）：`starter`「新手裝」、`shop`「商店／掉落」、`craft`「製作／掉落」、其餘「掉落」；商店裝與製作裝也依階級進掉落池（`06-equipment-acquire.md` § 6A.1）

### 4.2 防具頁 (ArmorPage)
- 列表模式：名稱、部位、防禦力、格擋率、**魔攻**、**材質**、安定值、附加屬性、職業限制、素質需求、取得方式
- 詳細模式：`/wiki/armor/:name`
- 列表下方附〈T7 獨有詞綴〉節：各防具分類池、飾品池、腰帶／左手指定表（`07-affix-tier7.md` § 7T.5）
- 列表下方附〈隨機技能〉節：飾品組（`07-affix-ability.md`）
- 篩選：部位、裝備階級、關鍵字
- 防禦力與安定值：模板未定安定值的件顯示實例生成的區間（隨機額外防禦 `DEFENSE_BONUS_MIN`～`MAX`；安定值商店固定 `ARMOR_STABILITY_MIN`，其餘 `MIN`～`MAX`）
- 含左手三種副手防具；「部位」欄對副手不顯示 `leftHand`，而是分成盾牌／魔導書／臂甲三類，
  篩選與排序同樣以此三類為單位

### 4.2.1 詞綴頁 (AffixesPage)

版面原則：〈詞綴一覽〉以**分類**（`07-affix.md` § 7.5）為單位，一次顯示一個分類能抽到的全部內容；
階級與掉落機率是與詞綴種類無關的維度，各自獨立成節。分類名稱一律用部位名稱，不用代號。

七個區塊：

1. **基本規則**：詞綴洞數與各管道的詞綴條數（掉落 1~4 條）、空洞／毀壞的洞、封印詞綴、同件不可重複、品質放大公式、強化上限（`DEFAULT_MAX_AFFIX_TIER`）、
   商店硬上限（`SHOP_MAX_AFFIX_TIER`）、`(鍛)` 製作品的詞綴範圍與 T6 機率（`CRAFT_AFFIX_TIER_RANGE`、`CRAFT_AFFIX_T6_RATE`）與不可使用印記、特殊詞綴佔插槽、舊詞綴（§ 7.11.2）。數字一律 import 常數，不寫死。
2. **詞綴一覽**：分頁按鈕依序為 武器／頭盔·胸甲／上衣·斗篷／手套／鞋子／腰帶／副手／項鍊／戒指／總覽，預設武器。
   - **分類分頁**：
     - 摘要框：分類名稱（副手加註「盾牌、魔導書、臂甲」）；一般詞綴 N 種（武器以外加註專屬 n・共用 8）、免疫詞綴會／不會出現、T7 獨有詞綴「N 選 1」或「依裝備指定」、隨機技能「T3 以上可帶」或「不會帶」
     - 一般詞綴依 § 7.4 的分類小標分組（攻擊類／防禦類／補給類／掉落類／移動類），每組一張 3 欄表：詞綴／效果／數值區間（T1~T7）；效果欄為效果短句，下方灰色小字接詞綴敘述（`07-affix.md` § 7.4「敘述」欄）；共用詞綴名稱後標「共用」
     - 點詞綴列展開該詞綴在此分類的 T1~T7 各階數值（Tier 色標籤）；表上方「展開各階數值／收合各階數值」切換全部
     - 會出免疫詞綴的分類另列免疫詞綴表：詞綴／效果／出現條件（「固定效果 · Lv.N+ 掉落」）；效果欄下方同樣接詞綴敘述（§ 7.10.1）
     - T7 獨有詞綴表：名稱（指定制寫裝備名）／效果／數值，標題註明「均等抽 1 條」或「依裝備指定」，資料 import `UNIQUE_AFFIX_DEFINITIONS`
     - 可帶隨機技能的分類在節末註明清單見〈隨機技能〉
   - **總覽分頁**：詞綴 × 分類矩陣，格內為 T7 上限（黃色），滑過顯示完整區間，空格為「—」；末兩列為免疫詞綴、種類數；點欄位標題切到該分類分頁
   - 效果敘述與分類小標存在 `AFFIX_DEFINITIONS` 的 `description`／`group` 欄位，**不在 Wiki 端另寫一份**；
     詞綴池與階級表一律讀 model，數值區間黃色標示（`.wiki-range`），單位同 `formatAffixValue`；節末註明迴避值換算
3. **階級數值**：每張階級表一列、T1~T7 七欄（Tier 色標籤，百分比帶一位小數），不放表名欄；滑過一列顯示使用該表的詞綴。
   節末說明 T1~T5／T6／T7 的取得方式、同種詞綴在不同分類可能用不同表，以及滿值粗體顯示（§ 7.3.2）：判定看未加品質的原始數值、特殊詞綴一律粗體
4. **掉落機率**：Tier 機率（一般怪物／Boss 對照；T6／T7 為整件至少一條的機率，T1~T5 為其餘條的階級比例，`07-affix.md` § 7.7）與特殊詞綴出現機率（含 Boss ×2）
5. **T7 獨有詞綴**：只放通用規則與同類去重說明（`07-affix-tier7.md` § 7T.2／§ 7T.3）；各分類清單在〈詞綴一覽〉
6. **隨機技能**：依武器、飾品（項鍊與戒指共用）兩組列出；效果欄的數值區間黃色標示名稱、效果、數值，節首附各管道出現機率、抽取規則與鐵匠鋪指定規則（`07-affix-ability.md`）；定義一律 import，不在 Wiki 端另寫
7. **印記**：十種印記的作用與限制（`46-sigil.md`），節末說明混沌填滿洞與 T6 機率（import `CHAOS_SIGIL_T6_RATE`）、新增補空洞、封印的成功率與失敗代價、刪除印記（§ 46.14）、印記兌換（§ 46.13，數量 import 兌換常數）。表格一律 import `SIGIL_DEFINITIONS`
   - **腐化印記**小節（§ 46.15）：效果類別表（機率 import `CORRUPTION_WEIGHTS`，各類數字 import `models/corruption.ts` 常數）、腐化裝備 `[腐]` 的限制、損毀裝備（回收價 import `DESTROYED_GEAR_SELL_PRICE`）
   與 `ENHANCE_SIGIL_RATES`（`models/sigil.ts`），不在 Wiki 端重寫規則或機率。
   印記本身的重量／賣價／掉落率走道具頁（§ 4.5）與掉落頁，不在此重列

> 全頁不另存一份資料，一律從 `models/affix.ts` 讀取並即時計算，確保與實作同步。
> 新增或移除詞綴時本頁自動反映，無須改動頁面程式。

### 4.3 怪物頁 (MonstersPage)
- 列表：名稱、等級、HP、攻擊、防禦、經驗、屬性、種族、體型、Boss／獨特魔物標記、出沒區域
- 詳細頁：`/wiki/monsters/:name`，含掉落表（一般區域掉落 / Boss 與獨特魔物專屬掉落 /
  **天賦格掉落**）
- **天賦格不走掉落表**（`51-auto-talent.md` § 51.6）：Boss 與獨特魔物會掉（`27-drop-table.md` § 27.9），掉率固定，
  可掉階級只看區域等級。
  階級連到自動天賦頁（§ 4.12）
- 掉落表下方一行說明武器的職業偏向（`27-drop-table.md` § 27.1），機率讀 `models/classMainWeapon.ts`
- 篩選：區域、屬性、種族、關鍵字
- 排序：等級、HP、防禦、經驗
- 列表下方「怪物強化詞綴」：詞綴數機率表、詞綴效果表、規則（`25-monster-system.md` § 25.12），
  數值一律讀 `models/monsterAffix.ts`

### 4.4 地圖頁 (MapsPage)
- 區域列表：Zone → Region 層級結構
- 詳細頁：`/wiki/maps/:areaId`，含怪物分佈、掉落總覽、樓層資訊
- 怪物分佈列出獨特魔物（`25-monster-system.md` § 25.13）；有 Boss 或獨特魔物的地圖（樓層）在怪物表下條列出現方式與機率（`wiki/spawnNotes.ts`，數字讀常數）：Boss 與隨機出現各一條，定時出現的同一種合併一條（`26-spawn-pressure.md` § 26.4、§ 26.4.1）；怪物詳細頁不顯示出現方式

### 4.5 道具頁 (ItemsPage)
- 列表欄位：名稱、類型（藥水/卷軸/**印記**/材料/副本道具/魔法書）、說明、**用途**、重量、**購買價格**、**售價**
- 篩選：類型、用途（全部／僅有用途素材／僅純販售素材）、名稱關鍵字
- **「印記」是顯示層的虛擬類型**：印記在 seed 裡歸 `scroll`（`30-items.md` § 30.2），
  但玩家要查印記時不會想到去翻卷軸。`ItemDefinition.category` **不可為了 Wiki 的分類而改** ——
  那份 category 還被背包分類、批量販售的素材篩選吃著。
  Wiki 端以 `isSigilItemId()` 覆寫顯示與篩選，選「卷軸」時不會再看到印記
- 詳細頁：`/wiki/items/:name`，同樣列出購買價格與售價，並附取得方式（商店/掉落/Boss）
- 取得方式的「怪物掉落」表：區域掉落與 Boss／獨特魔物專屬掉落（`27-drop-table.md` § 27.6、§ 27.10）同一張表，欄位為區域、掉落機率、數量；專屬掉落每個出沒地圖一列，區域後註明「（Boss：名稱）」或「（獨特魔物：名稱）」
- 價格一律取自 `ITEM_DEFINITIONS`：
  - 購買價格 = `buyPrice`，無值顯示 `—`
  - 售價 = `sellPrice`；`noSell: true` 顯示「不可販售」，與「沒填價格」明確區分
  - **素材只有 `sellPrice` 沒有 `buyPrice`**，售價欄不可省略
- 圖示與顏色一律經由 `resolveItemIcon()`（`models/iconMap.ts`）取自 seed：
  `icon` / `iconColor` → `iconType` / `iconTier` → 類別預設值。
  **不可在 Wiki 端用道具名稱猜測圖示** —— 該作法會讓同一道具在背包與 Wiki 顯示成兩種樣子
  （曾導致解毒藥水／止血繃帶／淨化藥水在 Wiki 全部顯示為紅藥水圖）。
- 素材顏色圖例語意依 `39-batch-sell.md` § 39.3 的 iconTier 1~7 定義，色碼取自 `MATERIAL_TIER_COLORS`
- 「用途」欄取自 `systems/craftMaterialUsage.ts` 的 `formatMaterialUsage()`
  （`30-items.md` § 製作用途標記）。這是與顏色**互相獨立**的維度：
  顏色講稀有度、用途講這個道具拿去做什麼，不可合併成同一個欄位。
  用途不等於「進得了裝備配方」—— 印記（印記師加工）、Boss 專屬素材與獨特材料（獨特製作）、
  魔法書材料（魔法學院合成）都有用途但不在配方裡，所以詳細頁的裝備清單是選擇性的
- 詳細頁在有用途時列出「用途」區塊，並把配方素材連到對應的武器／防具詳細頁

### 4.6 技能頁 (SkillsPage)
- 通用魔法列表：等級、類型、屬性、目標、**射程**、威力、MP、冷卻、**持續**
- 職業魔法學習限制表
- 職業專屬技能（按職業分組）：含需求武器；效果欄含自身增益（`formatSelfBuff()`）
- 騎士表下方詳細規則：物理系技能傷害組成、暈眩效果、衝鋒突進施放條件、血濺咒殺 HP 消耗與隨機多擊、復仇之刃加成公式與作用範圍（`23-class-magic.md` § 23.1.1／§ 23.3）
- 妖精表下方詳細規則：三連射命中判定、束縛箭／後躍射擊的傷害組成、定身規則、後退落點（§ 23.1.1／§ 23.4）
- 戰士表下方詳細規則：怒氣欄、物理系技能傷害組成、旋風斬引導、戰吼全隊、狂暴與詞綴的怒氣消耗減免（消耗全部怒氣的招式不作用，`56-star-chart.md` § 56.5）、雙持與雙刃之星（§ 23.9）
- 元素師／牧師／盜賊表下方詳細規則：魔力護盾、魔力湧泉、精神匯聚、血魔轉換、冰霧、閃避反擊的完整條件（§ 23.5～§ 23.7）
- 範圍欄：隨機多擊技能顯示「隨機 N 下」
- 狀態種類（職業專屬技能之後）：同 category 互蓋規則說明；表格列兩個以上來源共用的 category（`wiki/data/statusGroups.ts` 由基礎魔法、職業技能含星盤強化／分支、加速藥水、凍結打擊、爆擊撕裂產生），一個來源一列，種類與規則合併儲存格，效果欄為職業技能等級 III 數值（`24-buff-debuff.md` § 24.3）
- 星盤等級（`56-star-chart.md` § 56.5）：職業技能的威力、持續、效果欄列出等級 I／II／III 的實際數值（只差數字時以「／」併在同一處，持續各級不同時以秒顯示），冷卻列出等級 I／II／III，變動數字黃色；基礎魔法沒有等級

### 4.6.1 星盤 (StarChartPage)
- 概要：共通盤與職業盤、主屬性分區、點數、開放等級、跨職業、草稿確認與洗點費（`56-star-chart.md` § 56.1、§ 56.2、§ 56.7）
- 節點：星點／星座／命星、起點兩路、過路點、節點顏色；星點數值表（讀 `models/starBoardV2.ts` 的 `STAR_POINT_VALUE`，§ 56.6）
- 職業盤與技能等級：技能線（生效 → 原支／分支）、戰士兩條分支與雙持線、技能等級倍率與冷卻（§ 56.5）
- 命星表：名稱、位置（中心／外緣（所在職業區）／職業盤）、效果與代價，讀 `models/starChart.ts`；註明兩盤合計最多同時點 3 顆
- 配點模擬：`StarChartPlanner`（任選職業與等級，不存檔；與 `demo/star-chart.html` 同一元件）；共通盤／職業盤分頁與盤面篩選同遊戲（`56-star-chart.md` § 56.7）

### 4.7 鐵匠鋪 (CraftingPage)
- 配方表上方切換「一般製作／獨特製作」（`.wiki-chip`）；模式、階級、搜尋字記在網址參數（`?mode=unique&tier=&q=`），從詳細頁返回時保留
- 一般製作：成品、製作費（`craftGold`）、前置武器、所需材料與數量（`craftMaterials`）
- 獨特製作（`06-equipment-acquire.md` § 6A.3.1）：成品名後標 `(獨)`、製作費、前置裝備（該裝備本身 ×1，不帶 `(獨)`）、獨特材料與數量（`uniqueCraftMaterials`）
- 階級篩選只列有配方的階級：一般製作依 `acquireType: 'craft'` 模板的 `tier`，獨特製作依 `UNIQUE_CRAFT_TIERS`
- 材料連到道具詳細頁
- 表頭說明：製作品名稱加 `(鍛)`、詞綴範圍與 T6 機率（`formatCraftAffixTierRanges()`、`formatCraftAffixTierWeights()`）、不可使用任何印記（`06-equipment-acquire.md` § 6A.6）；拆解退還比例、製作費不退（`06-equipment-acquire.md` § 6A.3「拆解」）；取用倉庫的範圍與扣除順序（§ 6A.3「取用來源」）；獨特製作的前置、材料來源、`(獨)` 詞綴 Tier（`formatUniqueCraftAffixTiers()`）、隨機技能與印記限制（§ 6A.3.1、§ 6A.6）；裝備附著（§ 6A.3.2，費用與條數 import `EQUIP_ATTACH_GOLD_COST`、`EQUIP_ATTACH_MATERIAL_AFFIXES`）

### 4.8 經驗表 (ExpTablePage)
- Lv.1～119 升級所需經驗、累計經驗；等級上限讀 `LEVEL_CAP`（`04-character.md` § 4.9）
- 回鍋加倍的累積比例與上限（讀 `systems/restedExp.ts` 常數，`04-character.md` § 4.11）

### 4.9 屬性公式 (AttributesPage)
- 六屬性各自的效果公式文字說明
- 最大 HP／MP 公式與各職業比值、加成（讀 `systems/maxHpMp.ts` 的 `CLASS_HP_MP_FORMULA`，`20-attributes.md` § 20.4、§ 20.5）

### 4.10 戰鬥計算 (CombatPage)

分區列出各項公式：物理攻擊、技能攻擊（魔法）、命中率、玩家防禦減傷、魔法抗性、
迴避率、爆擊、格擋、攻擊速度、元素克制關係。

- **各項上限直接 import `systems/combat.ts` 的常數**（`DAMAGE_REDUCTION_CAP`、
  `MAGIC_DEFENSE_CAP`、`MAGIC_DEFENSE_PER_PERCENT`、`MAGIC_DEFENSE_CONTRIBUTION_CAP` 等），不再寫死數字
- 物理與魔法減傷並列，明確標示裝備防禦對魔法每 10 點只給 1%（貢獻上限 10%）
- 魔法抗性獨立成一節，說明「加進魔法減傷率」與「降低詛咒／虛弱／減速／沉默機率」兩個用途
- 迴避率一節列出迴避詞綴與迴避 buff，標明迴避值 ÷ 100 換算（`21-combat-formula.md` § 21.6）；註明詳細狀態括號值的意義與命中下降加在上限之後
- 公式敘述本身仍為文字，變更公式時需人工同步（有測試檢查關鍵常數與區塊是否存在）

### 4.11 任務 (QuestsPage)
- 冒險者工會等階、任務類型、獎勵
- 懸賞契約：價格級距、效果、裝備比較條件（`53-bounty-contract.md`）

### 4.12 自動天賦 (TalentsPage)
- **天賦格**：階級對應的總格數與條件／動作分配、取得管道（創角／每 5 級信箱／Boss 與獨特魔物掉落／合成）、
  合成鏈與掉落階級的區域分帶（來源：`51-auto-talent.md`、`27-drop-table.md` § 27.9）
- 三種類型的判定時機與優先順序、各自的條件／動作對照表
- **天賦格是換裝不是複製，條件與動作是複製不是換裝**（`51-auto-talent.md` § 51.3.2）——
  沒寫清楚玩家會以為切配置能複製一整套天賦格
- **條件與動作一律內建，沒有取得管道可查**（`51-auto-talent.md` § 51.4.1）。
  對照表只講「這個條件什麼時候成立」「這個動作做什麼」，**不設取得欄**
- **多個動作**（`51-auto-talent.md` § 51.3.0）：哪些天賦格可用（T3／T4 的戰鬥與常駐）、
  「依序取第一個可執行的、每次只做一件事」、未選定的動作只跳過自己、排不到的動作、
  怎麼調整分配（含改裝到補給時清空），附戰鬥與常駐各一個範例
- 可照抄的範例配置
- 條件與動作名稱由 `models` 的標籤常數渲染，與編輯器共用同一份 ——
  面板改名 Wiki 會跟著動。判定頻率等數字為硬編碼文字
- 條件／動作對照表**不列** `always`（條件槽留空即恆真）與 `blocked` 的
  （`51-auto-talent.md` § 51.3.1、§ 51.4.3.2）
- **未開放的項目另立一區**，照 `blockedReason` 說明原因（`monster`／`pending`），
  不與可用的混列

### 4.12.1 競技場 (ArenaPage)
- 段位（等級、一般怪、王的出場順序、入場金幣）、組隊數量、強化詞綴數、票券場、離場規則、排行榜位置、兌換箱與 (擬) 規則（來源：`55-arena.md`）
- 數值取 `models/arena.ts`、`systems/arenaBox.ts` 常數；規則敘述為硬編碼文字
- 入場金幣由隊長支付，取自身上金幣與帳號倉庫金幣合計、先扣身上（`55-arena.md` § 55.1）

### 4.12.2 活動 (EventsPage)
- 左側選單排在「競技場」之後，標籤「活動」；首頁卡片同順序
- 顯示進行中的活動；沒有時顯示最近一次開始過的活動並標「已結束」；都沒有時顯示「目前沒有活動」（來源：`58-seasonal-event.md`）
- 區塊依序：活動名稱與狀態（期間、玩法）、今日掉落（活動外改為一行說明）、可能抽到的地圖（各階全部候選地圖與可能的指定怪）、兌換、開禮物（每階一張表：類別機率、各項內容與機率）、活動時程（全部活動，新的在前）
- 名單與數值取 `SEASONAL_EVENTS` 與 `models/seasonalEvent.ts`；機率格式同背包禮物機率視窗（§ 58.8）；規則敘述為硬編碼文字
- 道具連到道具詳細頁、地圖連到地圖頁、怪物連到怪物頁

### 4.15 改版資訊 (ChangesPage)
- Wiki 首頁第一張卡片；左側選單排在「首頁」之後，標籤「改版資訊」
- **每次發版**加一列，全部保留、不刪舊版；起始畫面的更新公告是同一版的精簡版（`52-mailbox.md` § 52.6）
- **每一版都有詳細頁**，列表的版本號一律連結；發版時列表列與詳細頁一起寫
- 列表頁 `/wiki/changes`：版本、分類（賽季，如 Season 2；不連結）、摘要，新版本加在最前面；點版本號進 `/wiki/changes/:version`（`:version` 為版本號，如 `1.0.0`），不在列表上的版本回列表
- 詳細頁：與上一版相比的玩家可見改動（規則、數值、系統），依分類條列，寫「舊值 → 新值」，各分類附對應 Wiki 頁連結；換季版本與上一季最後一版相比
- 1.0.0（Season 2）：與 Season 1 最後版本 0.9.18 相比；設計需求與實作不一致時以實作為準。舊網址 `/wiki/changes/season2` 導向 `/wiki/changes/1.0.0`
- 1.0.1 起：與上一版相比

### 4.14 素材來源 (CreditsPage)
- 列出版庫中收錄的**第三方素材**：用途、素材名稱、作者、授權、來源 URL、版庫路徑
- 授權與來源皆為可點擊外部連結（`target="_blank"` + `rel="noopener noreferrer"`）
- 呈現 CC BY 3.0 要求的標注文字原文
- 資料來源為 `client/src/wiki/data/assetCredits.ts` 的 `ASSET_CREDITS`；**新增第三方素材時必須同步更新**此常數與對應的 `client/src/assets/CREDITS.md`
- 資料與元件分檔的原因：同一檔案同時匯出元件與常數會違反 `react-refresh/only-export-components`

## 5. 共用元件與樣式

- **WikiLayout** — 左側 sidebar 導覽列（NavLink），右側 `<Outlet>` 內容區
- **WikiTable.css** — 統一深色主題表格樣式（排序 header、數值靠右、badge、filter 控件）
- **GameIcon** — 裝備/道具圖示元件（SVG icon + 顏色）

## 6. 路由配置

Wiki 路由掛載於主應用 Router 下：

```
/wiki              → WikiHome
/wiki/changes      → ChangesPage (list)
/wiki/changes/:version → ChangeLogPage (detail)
/wiki/start        → StartPage
/wiki/weapons      → WeaponsPage (list)
/wiki/weapons/:name → WeaponsPage (detail)
/wiki/armor        → ArmorPage (list)
/wiki/armor/:name  → ArmorPage (detail)
/wiki/affixes      → AffixesPage
/wiki/monsters     → MonstersPage (list)
/wiki/monsters/:monsterName → MonstersPage (detail)
/wiki/maps         → MapsPage (list)
/wiki/maps/:areaId → MapsPage (detail)
/wiki/items        → ItemsPage (list)
/wiki/items/:name  → ItemsPage (detail)
/wiki/skills       → SkillsPage
/wiki/star-chart   → StarChartPage
/wiki/crafting     → CraftingPage
/wiki/exp-table    → ExpTablePage
/wiki/attributes   → AttributesPage
/wiki/combat       → CombatPage
/wiki/quests       → QuestsPage
/wiki/talents      → TalentsPage
/wiki/arena        → ArenaPage
/wiki/events       → EventsPage
/wiki/scripts      → 轉址至 /wiki/talents（改名前的舊路徑）
/wiki/credits      → CreditsPage
```

## 7. 資料正確性保證

Wiki 頁面直接 import seed 常數與 model 定義，**不存在複製資料**的問題。
只要 seed 資料更新，Wiki 自動反映最新內容。

硬編碼文字頁面（屬性公式、戰鬥計算）需人工維護與 `systems/combat.ts` 同步。

## 8. 已知差異與待修正

以下為 Wiki 頁面中的硬編碼文字，若底層公式變更需手動同步：

| 頁面 | 硬編碼內容 | 對應實作 |
|------|-----------|---------|
| ChangesPage | 各版本改動條列、上一季數值 | 各版本對應的設計文件 |
| ClassesPage | 職業特性句型（數值讀常數） | `wiki/data/classGuide.ts`、`04-character.md` § 4.4～§ 4.8、§ 4.13 |
| StartPage | 職業定位與主屬性、屬性作用、負面狀態解法、裝備階級來源、各章說明文字 | `04-character.md`、`20-attributes.md`、`24-buff-debuff.md`、`06-equipment-acquire.md` |
| AttributesPage | 屬性效果公式描述、初始屬性表 | `models/character.ts`、`systems/combat.ts` |
| CombatPage | 公式敘述文字（各項上限已改為 import 常數） | `systems/combat.ts` |
| SkillsPage | 職業學習條件文字 | `models/skillRestrictions.ts` |
| QuestsPage | 整頁硬編碼（任務類型、Boss 列表等） | 部分為未實作的設計前瞻內容 |
| ScriptsPage | 判定頻率、優先順序、各條件的說明文字（名稱本身走常數） | `systems/scriptRunner.ts`、`systems/villageScriptRunner.ts`、`stores/gameStore.ts` |

### 已修正項目

- AttributesPage 職業初始屬性已對齊 `models/character.ts` 的 `CLASS_BASE_ATTRIBUTES`
- CombatPage 的「防禦上限 65」已修正為 `DAMAGE_REDUCTION_CAP`（75），並補上魔法傷害與魔法抗性
- 屬性上限說明已修正為兩段式：建角上限 18、Lv.51+ 上限 35

## 9. 擴充指引

新增 Wiki 頁面步驟：
1. 在 `client/src/wiki/pages/` 新增頁面元件
2. 在 `client/src/wiki/components/WikiLayout.tsx` 的 `NAV_ITEMS` 加入導覽項目
3. 在 `client/src/wiki/pages/WikiHome.tsx` 的 `CATEGORIES` 加入卡片
4. 在主路由設定加入對應 route
5. 若需新資料 hook，加入 `client/src/wiki/hooks/useWikiData.ts`
