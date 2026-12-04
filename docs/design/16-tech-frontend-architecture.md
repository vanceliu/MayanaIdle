# 32. 前端架構設計

## 32.1 技術棧

| 層級 | 技術 | 版本 | 用途 |
|---|---|---|---|
| 框架 | React | 19 | UI 渲染 |
| 建置工具 | Vite | 8 | 開發伺服器 + 打包 |
| 語言 | TypeScript | 6 | 型別安全 |
| 狀態管理 | Zustand | 5 | 全域狀態（單一 store） |
| 測試 | Vitest + Testing Library | — | 單元 / 組件測試。`*.test.ts` 跑 node 環境，需要 DOM 的在檔頭標 `// @vitest-environment jsdom`；`*.test.tsx` 跑 jsdom |
| 樣式 | 純 CSS + Design Token | — | 無 Tailwind、無 CSS-in-JS |

---

## 32.2 專案目錄結構

```
client/
├── index.html
├── vite.config.ts
├── package.json
├── src/
│   ├── main.tsx              # 應用入口
│   ├── App.tsx               # 根組件（Phase 路由 + 版面）
│   ├── App.css               # 全域樣式（Design Token + 所有組件樣式）
│   ├── index.css             # 最小 reset
│   ├── stores/
│   │   ├── gameStore.ts      # Zustand 全域 Store
│   │   ├── mapControlStore.ts # 地圖/玩家位置/移動
│   │   ├── mapMonsterStore.ts # 地圖怪物生成與移動
│   │   ├── monsterHudStore.ts # 怪物列表 HUD 唯讀快照（§ 24.8.3）
│   │   └── panelWindowStore.ts # 浮動面板視窗開關 / 位置 / z 順序（§ 32.15）
│   ├── models/               # 資料模型 + 常數 + 純函數
│   │   ├── character.ts      # 角色、職業、屬性
│   │   ├── monster.ts        # 怪物模板 / 實例型別
│   │   ├── equipment.ts      # 裝備模板 / 實例、部位
│   │   ├── affix.ts          # 詞綴定義、Tier、生成邏輯
│   │   ├── skill.ts          # 技能目錄（50 技能 Lv1~10）、冷卻判定
│   │   ├── skillRestrictions.ts # 職業魔法學習限制
│   │   ├── skillTemplate.ts  # 技能模板定義
│   │   ├── classSkills.ts    # 職業技能定義
│   │   ├── scriptEngine.ts   # 天賦格型別 + 預設配置
│   │   ├── area.ts           # Zone / Region / Floor 型別
│   │   ├── mapData.ts        # 地圖常數（6 Zone、全面 area ID 分離）
│   │   ├── crafting.ts       # 製作相關型別（CraftTier, CraftMaterial, CRAFT_TIER_NAMES）
│   │   ├── items.ts          # 道具定義（ItemCategory、重量、getItemWeight）
│   │   ├── iconMap.ts        # Icon 映射（ITEM/EQUIP/EFFECT/SKILL_ICON_MAP）
│   │   ├── effect.ts         # ActiveEffect 型別定義
│   │   ├── quest.ts          # 任務型別定義
│   │   └── townScroll.ts     # 回城卷軸
│   ├── systems/              # 遊戲邏輯（純函數，不依賴 React）
│   │   ├── combat.ts         # 戰鬥計算（命中/迴避/傷害）
│   │   ├── pressure.ts       # Pressure 怪物生成機制
│   │   ├── levelUp.ts        # 經驗值 / 升級
│   │   ├── drops.ts          # 掉落判定 + 裝備生成
│   │   ├── regen.ts          # HP/MP 自然回復
│   │   ├── navigation.ts     # 地圖移動驗證
│   │   ├── scriptRunner.ts   # 天賦引擎（條件 → 動作）
│   │   ├── questSystem.ts    # 任務系統邏輯
│   │   ├── classSkillBookDrop.ts # 職業技能書掉落判定
│   │   └── templateSync.ts   # 裝備模板快取（seed → 記憶體）
│   ├── hooks/                # 跨組件共用的 React hook
│   │   ├── useAutoScrollLog.ts   # 戰鬥日誌自動捲到底
│   │   ├── useEquipmentTemplates.ts # 裝備模板快取
│   │   └── useHudBand.ts     # 量測底部常駐 HUD 帶寬（§ 32.15.1）
│   ├── db/                   # 持久層介面與靜態模板
│   │   ├── repository.ts     # `GameRepository`（實作在 server 的 SQLite）
│   │   ├── memoryDb.ts       # 記憶體資料表（測試用）
│   │   ├── memoryRepository.ts # `GameRepository` 的記憶體實作
│   │   └── seed/             # 靜態模板常數（怪物、裝備、掉落、道具）
│   ├── assets/
│   │   └── icons/            # Game-icons.net SVG 檔案
│   ├── components/           # React UI 組件
│   │   ├── CharacterCreate.tsx
│   │   ├── CharacterSelect.tsx  # 角色選擇畫面
│   │   ├── StatusPanel.tsx
│   │   ├── BuffBar.tsx       # 角色 Buff icon 列
│   │   ├── MonsterListOverlay.tsx # 地圖上方浮動怪物列表（含 debuff icon 列）
│   │   ├── FloatingWindow.tsx # 通用可拖曳浮動視窗（§ 32.15）
│   │   ├── PanelDock.tsx     # 底部面板按鈕列（§ 32.15）
│   │   ├── PanelWindows.tsx  # 浮動視窗容器（五個面板，§ 32.15）
│   │   ├── QuestTracker.tsx  # 任務按鈕（PanelDock）+ 任務內容（浮動視窗，§ 36.10.3）
│   │   ├── CharacterStats.tsx
│   │   ├── BattleView.tsx
│   │   ├── ExploreBar.tsx    # 探索控制列（自動/手動搜尋、Pressure、探索/戰鬥指示、停留時間）
│   │   ├── EquipmentPanel.tsx
│   │   ├── EquipmentInfo.tsx    # 統一裝備資訊顯示元件
│   │   ├── BagPanel.tsx
│   │   ├── SkillPanel.tsx
│   │   ├── CombatScriptEditor.tsx   # 戰鬥天賦編輯
│   │   ├── PersistentScriptEditor.tsx # 常駐天賦編輯
│   │   ├── ScriptEditor.tsx       # 舊版編輯器（legacy）
│   │   ├── ScriptEditorPanel.tsx  # 自動天賦按鈕（PanelDock）+ 內容（浮動視窗，§ 32.16）
│   │   ├── AttributeUpModal.tsx # Lv50+ 屬性配點浮動視窗
│   │   ├── GameIcon.tsx      # 統一 icon 渲染元件
│   │   ├── Tooltip.tsx       # 通用 Tooltip 元件
│   │   ├── MapNavigation.tsx
│   │   ├── TownView.tsx
│   │   ├── QuickSlotBar.tsx
│   │   ├── Inventory.tsx     # 裝備背包列表元件
│   │   └── town/
│   │       ├── GeneralStore.tsx
│   │       ├── WeaponShop.tsx
│   │       ├── ArmorShop.tsx
│   │       ├── Inn.tsx
│   │       ├── MagicAcademy.tsx
│   │       ├── AdventurerGuild.tsx
│   │       ├── ClassQuests.tsx
│   │       ├── BountyTab.tsx       # 冒險者工會「懸賞」分頁（`53-bounty-contract.md`）
│   │       ├── GuildNpc.tsx
│   │       ├── TownBlacksmith.tsx
│   │       └── Storage.tsx
│   ├── wiki/                 # 遊戲內建 Wiki 系統
│   │   ├── components/
│   │   │   └── WikiLayout.tsx
│   │   ├── hooks/
│   │   │   └── useWikiData.ts
│   │   └── pages/
│   │       ├── WikiHome.tsx
│   │       ├── ArmorPage.tsx
│   │       ├── AttributesPage.tsx
│   │       ├── CombatPage.tsx
│   │       ├── CraftingPage.tsx
│   │       ├── ExpTablePage.tsx
│   │       ├── ItemsPage.tsx
│   │       ├── MapsPage.tsx
│   │       ├── MonstersPage.tsx
│   │       ├── SkillsPage.tsx
│   │       └── WeaponsPage.tsx
│   └── __tests__/
│       └── integration/
│           └── gameFlow.test.ts
```

---

## 32.3 應用架構

### Phase 路由

不使用 URL Router，以 `GamePhase` 狀態驅動畫面切換：

```
GamePhase = 'title' | 'characterSelect' | 'create' | 'explore' | 'combat' | 'result' | 'dead'
```

| Phase | 渲染內容 |
|---|---|
| `title` | 起始畫面（`19-account-character.md` § 19.3） |
| `characterSelect` | 角色選擇畫面（最多 4 格位） |
| `create` | 角色建立（職業選擇 + 屬性配點） |
| `explore` / `combat` / `dead` | 單欄全寬遊戲主畫面 |

### 滿版遊戲畫面 + 浮動 HUD

遊戲畫面（`.stage-area`）鋪滿整個視窗，所有 HUD 以絕對定位疊在四角。
版面不再切成「頂部／中間／底部」三條 —— 那會讓地圖被兩條實心列夾住，
而 HUD 疊在畫面上是 ARPG 的通用做法（Diablo／PoE）。

```
┌───────────────────────────────────────────────────────────────────┐
│ ┌ .hud-topleft ────────┐        [怪物卡]        ┌ .hud-topright ┐ │
│ │ AA 元素師 Lv.8       │                        │「目前: 區域 ▼」│ │
│ │ ▓▓▓ HP ▓▓▓▓▓▓▓▓▓▓▓▓ │                        └───────────────┘ │
│ │ ▓▓▓ MP ▓▓▓▓▓▓▓▓▓▓▓▓ │                                          │
│ │ ▓▓▓ EXP ▓▓▓▓▓▓▓▓▓▓▓ │     .stage-area（滿版，inset: 0）        │
│ │ ▓ 負重 ▓  防禦: N    │     BattleView（Pixi canvas）            │
│ │ [⚡][🛡] ← BuffBar    │       城鎮也是一張地圖（§ 99.6）          │
│ └──────────────────────┘                                          │
│                                                                   │
│ ┌ LogDock ─────────────┐                                          │
│ │ 戰鬥紀錄          ⚙ │        ┌ .hud-bottomcenter ┐             │
│ │ 風刃 對 野牛 造成 9  │        │ [自動搜尋][手動搜尋]│             │
│ │ 野牛 被擊敗！    [▲] │        │ [1][2][3]...[0]    │             │
│ └──────────────────────┘        └────────────────────┘             │
│                                          ┌ .hud-bottomright ────┐ │
│                                          │[任務][詳細狀態][裝備]│ │
│                                          │[背包][技能][自動天賦]│ │
│                                          │ v0.0.1 Wiki 匯出 登出│ │
└──────────────────────────────────────────┴──────────────────────┴─┘
        ↓ PanelDock 按鈕開關 → 可拖曳、可多開、無遮罩的浮動視窗
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│ 裝備欄     ✕ │  │ 背包       ✕ │  │ 自動天賦   ✕ │  六個面板一律
│ ...          │  │ ...          │  │ ...          │  走同一套機制
└──────────────┘  └──────────────┘  └──────────────┘  （§ 32.16）
```

**HUD 島（`.hud`）：** 全部 `position: absolute` + `z-index: 20`，貼在四角：

| 島 | 內容 |
|---|---|
| `.hud-topleft` | `StatusPanel`（角色卡）＋ `BuffBar`（接在卡片下方）＋ `PartyHud` ＋ `TrainingGroundView`（試驗場才有）。後兩者接在 buff 下方且**可拖曳**，見下 |
| `.hud-topright` | `MapNavigation`（寬度必須與下拉選單一致，見下） |
| `LogDock` | 左下角，**可拖曳**（見 § 32.3.1） |
| `.hud-bottomcenter` | `ExploreBar` ＋ `QuickSlotBar`（10 格一排） |
| `.hud-bottomright` | `PanelDock`（六顆一列）＋ `GameToolbar`（只剩 ⚙），合起來是一整排（`47-mobile.md` § 47.6） |

**可拖曳的 HUD 小島：** 隊伍 HUD（`PartyHud`）與試驗場的數據卡（`TrainingGroundView`）
和戰鬥紀錄視窗一樣可以拖走。

| 規則 | 內容 |
|---|---|
| 預設 | 不浮動，照原本的流排接在 buff 下方 |
| 拖過之後 | 改為固定座標，buff 再長也推不到它 |
| 位置記憶 | 各自一個 localStorage 鍵，夾在畫面內（`useDraggableIsland`） |
| 拖曳起點 | 按在小島內的按鈕、輸入框、選單、連結、label 上不開始拖曳；小島以 portal 開出的視窗（如木樁設定）不屬於小島，按在裡面也不拖 |
| 手機 | 不可拖（HUD 是一條全寬狀態列，`47-mobile.md`） |
| 重設 | 設定的「重設視窗位置」會廣播，各視窗自己清掉自己的鍵並回到預設位置 |

**小島內的 modal 要 portal 到 `document.body`**：`.hud-*` 是 `z-index: 20` 的堆疊脈絡，
留在裡面的 modal 會被面板視窗（500 起跳）蓋住。試驗場的「木樁設定」即屬此例。

> **HUD 容器不可吃滑鼠事件。**
> 容器一律 `pointer-events: none`，只有裡面的按鈕／面板 `pointer-events: auto`。
> **四個 `.hud-*` 島同樣適用**：島的盒子包含島內元素之間的空隙，以及城鎮那格
> `visibility: hidden` 的 `ExploreBar` 佔位。
> **城鎮設施列同樣適用**：`.town-header`、`.town-npc-bar` 不吃，只有 `.town-npc-btn` 收；
> 設施列換行後盒子含按鈕間空白，城鎮又會被提到視窗堆疊最上層（§ 32.15）。
> `LogDock` 雖然也掛 `.hud`，但它是實體視窗，不在此列。
> 改完要用 `document.elementFromPoint()` 驗命中；不可用 `dispatchEvent` 直接對 canvas 派事件。

**地圖選擇器：** 觸發鈕與下拉選單**必須同寬**（都 340px），選單不可另設 `min-width`。
線上模式的觸發鈕在地圖名後面標本地圖在線人數（`97-selfhosted-server.md` § 97.7.1）。
區域清單中**城鎮排在最上方**，其餘依等級遞增（由 `getRegionsByZone()` 決定順序）。

**城鎮與野外的一致性：** 城鎮沒有探索控制，但 `ExploreBar` 仍包在
`.explore-bar-slot` 內以 `visibility: hidden` 保留位置（`.is-hidden`）。
不可改用「城鎮不渲染 ExploreBar」的寫法。

**停留時間：** 探索控制列最右端顯示待在目前地圖的時間，格式 `5:07`，滿一小時進位為 `1:05:07`。
時鐘基準是 `character.areaEnteredAt`，與一波隻數分布、Boss 生成門檻（`26-spawn-pressure.md` § 26.2／§ 26.4）同源。
該欄位在選角進入遊戲時重設，故顯示的是本次上線後的停留時間。

**Pressure：** 「自動／手動搜尋」右邊顯示 `P{Pressure}`（0 也顯示），滑鼠提示 `累積擊殺數/下一級所需擊殺數`（千分位，例 `1,000/1,100`；組隊時下一級門檻依在場人數）；
全域 Pressure 倍率 0 時提示只顯示累積擊殺數。數值以 `character.areaKills`（組隊時為實例擊殺數）與 game store 的 `pressureRate` 依 `26-spawn-pressure.md` § 26.3 計算；
`pressureRate` 取 server 的全域倍率，倍率即時變更時推給在線 session（`GameServer.refreshPressureRate`）。

#### § 32.3.1 紀錄視窗（LogDock）

常駐日誌是一個獨立的可拖曳視窗，城鎮與野外共用同一份
（`TownView`／`BattleView` 都不自己渲染日誌）。

**戰鬥紀錄與聊天是同一個視窗的兩個分頁**，不是兩個視窗，也不是同一份 log ——
兩者的產生速率差兩個數量級，混成一串等於戰鬥把聊天洗掉。

| 項目 | 規則 |
|---|---|
| 分頁鈕 | 在標題列左側，`⚙` 仍在右側；分頁鈕自己吃掉指標事件（標題列同時是拖曳握把） |
| 外框色相 | 跟著當下的分頁走（`34-ui-guidelines.md` § 34.10）：戰鬥紀錄是戰鬥區、聊天是角色／系統區 |
| 預設分頁 | 戰鬥紀錄；分頁狀態不持久化 |
| 單機形態 | 沒有聊天分頁，不畫分頁列，標題列顯示「戰鬥紀錄」 |
| 緩衝與捲動 | 兩個分頁各自獨立（戰鬥 200 行、聊天 300 則） |
| 未讀 | 聊天分頁沒顯示時累加，切過去歸零。有未讀密語（別人密給自己的，不含自己送出的回顯）時分頁鈕徽章顯示密語則數並呼吸光暈；只有一般頻道未讀時縮成灰點、不給數字（`34-ui-guidelines.md` § 34.10） |
| 位置與透明度 | 整個視窗一份，鍵沿用 `mayana.combatLogPos`／`mayana.combatLogOpacity` |

- **預設停在左下角、下方 HUD 帶之上**（`bottom` 由量測到的 `--hud-band-bottom` 決定）——
  帶子是 z-index 800、永遠壓在視窗上面，貼齊畫面底部會讓聊天的輸入列與 `▲` 被快捷格蓋住。
- 拖曳標題列可移動，位置存在 `localStorage`
  （`mayana.combatLogPos`），雙擊標題列或選單裡的「回到預設位置」可復原。
- 位置會夾在視窗內，至少留 40px 在畫面上 —— 拖到螢幕外就再也抓不回來。
- 標題列右側 `⚙` 展開視窗設定。**之後這個視窗要加的選項一律往 `.log-menu`
  多加一列，不要再往標題列塞控制項。** 目前有「背景透明度」（0~100 對應
  背景 alpha 0~0.95，存 `mayana.combatLogOpacity`）與「回到預設位置」。
- `▲` 循環三段大小：原大小 → 40vh → 70vh，兩個分頁共用同一段高度。視窗釘在左下角，長高就是往上長、
  蓋在遊戲畫面上（這是刻意的，見 § 99 的「日誌浮動是刻意設計」）。
- 讀取透明度時**不可寫成 `Number(getItem(...))`**：沒存過時 `getItem` 回 `null`，
  `Number(null)` 是 0，會被當成「使用者把透明度調到 0」，第一次開遊戲背景會全透明。

#### § 32.3.2 實體懸停名稱

滑鼠移到任何實體球體（玩家／怪物／NPC）上，頭上顯示名稱。

- 自己與隊友有公會時多一行：上行金色、小一號的《公會名》，下行角色名（`11-guild.md` § 11.7，`EntityHoverText`）。

- 名稱**釘在球體上並跟著它移動**，不跟游標跑。
- 命中判定與標籤錨點都必須用**渲染時的小數座標**，不可取整到格子 ——
  玩家與怪物移動中畫在格子之間，取整會讓錨點差到半格（32px），永遠碰不到。
- 只有「名稱文字」進 React state；位置每幀由 ticker 直接寫 `transform`
  （走合成層、不觸發 layout），避免每幀 re-render。

### 背包面板（BagPanel）

固定 5 欄的 grid，格數依腰帶動態變動（基礎 60，最高 80）。**穿在身上的裝備也留在格子上**（青色粗框 +「裝備中」小標，一樣佔格，點兩下卸下，見 `35-inventory-constraints.md` § 35.1）。可拖放自由擺放，位置持久化於本機且不隨角色匯出（見 `35-inventory-constraints.md` § 35.1.3、§ 35.17）。**穿脫裝備不改變格子位置** —— 預設順序與「是否裝備中」無關，一律依裝備實例 id 排。無收合功能，由浮動視窗 body 統一捲動。
- 有物品的格子顯示圖標 + 名稱 + 數量（badge 位於右上角）
- 空格保留邊框（與技能面板風格一致）
- 頂部顯示金幣資訊
- Hover 顯示 tooltip，右鍵可設快捷鍵或丟棄
- 「整理」按鈕：**一次性落位**（非 toggle，無還原）。順序為 裝備中 → 藥水 → 卷軸 → 素材 → 魔法書 → 背包裝備，裝備中依部位順序、其餘同類按名稱排列，空格推到後方。按下時把結果整批寫進 `slotMap`
- **底部「印記」抽屜**：點按鈕由下往上展開、再點收合，覆蓋在背包格上方不推擠版面。印記不佔格也不計重（見 `35-inventory-constraints.md` § 35.20），抽屜內不做拖曳重排與整理。開合狀態不持久化
- Icon 渲染邏輯：potion 走專用路徑（顏色區分）、equipment 走裝備 icon、其餘一律走 `getItemIcon(getItemIconKey(name, type))`（排除法，新增類型無需改渲染代碼）

### 技能面板（SkillPanel）

以行為單位顯示，每行左側標示等級（Lv1~Lv10），每行 5 格。分為兩個獨立區塊：

1. **基礎魔法** — 10 行 × 5 格 = 50 格。每格對應 `SKILL_CATALOG` 的固定位置（按 level 分行，行內按 catalog 順序），已學習顯示內容，未學習顯示空格
2. **職業魔法** — 1 行 × 5 格。已習得的職業技能依序填入

每格顯示：**技能圖示**（`getSkillDisplayIcon()`，見 § 32.12「技能 Icon」）搭配元素配色、
技能名稱（不顯示等級，由列首標示）。Hover 顯示 tooltip（威力/MP/冷卻/效果）。

> 圖示與快捷格走**同一支函式、同一套元素配色**。原本這裡是純元素色點、
> 快捷格是圖示，同一招在兩處長不一樣 —— 而技能正是從這裡拖到快捷格的。

`SKILL_CATALOG` 共 50 個技能（Lv1~10，每級 5 個），定義於 `models/skill.ts`。

### 格子統一樣式

背包與技能面板共用相同的格子視覺風格：
- 背景：`var(--bg-inset)`
- 邊框：`1px solid var(--border-subtle)`
- 最小高度：42px
- 間距：3px
- 空格保留邊框，不隱藏

---

## 32.4 狀態管理

### Store 設計（Zustand）

單一 Store（`gameStore.ts`），無 middleware，狀態結構：

| 類別 | 欄位 | 說明 |
|---|---|---|
| 核心 | `phase`, `character`, `monsters` | 遊戲階段、角色、當前怪物 |
| 使用者 | `userId`, `characterList` | 當前使用者 ID、角色列表（多角色支援） |
| 裝備 | `equippedGear`, `inventory` | 已裝備 / 背包裝備 |
| 背包 | `bagItems: BagItem[]` | 統一管理所有背包物品（藥水/卷軸/素材/魔法書） |
| 技能 | `skills` | 當前已學技能 |
| 效果 | `activeEffects` | 角色 buff + 怪物 debuff（ActiveEffect[]） |
| 戰鬥 | `combatLogs`, `selectedTargetIdx`, `lastDropResult` | 戰鬥日誌 / 目標 / 掉落結果 |
| 計時器 | `gameLoopId`, `hpRegenId`, `mpRegenId`, `persistentLoopId` | 各 interval ID |
| 天賦 | `scriptTemplates`, `activeTemplateId` | 天賦配置分頁；規則本體在 talentStore |
| 藥水 | `lastPotionUsedAt`, `lastPotionCooldown` | 藥水冷卻追蹤 |
| 戰鬥後 | `afterCombatHpThreshold`, `afterCombatMpThreshold`, `afterCombatHpResumeThreshold`, `afterCombatMpResumeThreshold` | 戰鬥後等待/恢復閾值（HP/MP %） |
| 搜尋 | `searchMode` | 自動/手動搜尋模式。**只有模式，沒有「搜尋中」狀態** —— 遭遇由地圖紅點碰撞觸發（`38-map-control.md` § 搜尋模式對應） |
| 快捷 | `quickSlots` | 10 格快捷鍵（鍵盤 1~9 與 0；藥水／狀態解除道具／卷軸／裝備／技能，見 `35-inventory-constraints.md` § 35.7） |
| 倉庫 | `storedEquipment`, `storedMaterials`, `warehouseGold` | 城鎮倉庫（帳號共用） |

### BagItem 型別

```typescript
interface BagItem {
  name: string;
  type: 'material' | 'potion' | 'scroll' | 'spellbook';
  amount: number;
}
```

所有消耗品（藥水、卷軸、素材、魔法書）統一使用 `bagItems` 陣列管理，不再有獨立的 potions 計數器。

### 背包容量

- `BAG_BASE_SLOTS = 60` + `getBagMaxSlots(equippedGear)`（每個 BagItem 佔 1 格，裝備實例各佔 1 格，**裝備中的裝備也佔 1 格**；腰帶擴充見 `35-inventory-constraints.md` § 35.1）
- 掉落時背包已滿且無法堆疊 → 丟棄並顯示戰鬥日誌「背包已滿」
- Helpers：`getBagUsedSlots()`, `isBagFull()`, `getPotionCount()`, `addPotionToBag()`, `consumePotionFromBag()`
- **所有物品進入背包的入口都必須做容量檢查**：
  - 怪物掉落（`gameStore.ts` dropQueue 內）
  - 武器商店購買（`WeaponShop.tsx` `buyWeapon`）
  - 防具商店購買（`ArmorShop.tsx` `buyArmor`）
  - 雜貨店購買（`GeneralStore.tsx` `canAddToBag` + `buyBagItem`）
  - 鐵匠鋪製作裝備（`TownBlacksmith.tsx` `handleCraft`）
  - 魔法學院製作魔法書（`MagicAcademy.tsx`）
  - 倉庫取出（`Storage.tsx` `withdrawEquip` / `withdrawMaterial`）
  - 脫下裝備（`gameStore.ts` `unequipItem`）
  - 職業任務獎勵技能書（`gameStore.ts` `completeQuest`）
- 已有同名消耗品堆疊時不佔新格子，允許直接累加數量

### Store Actions

| Action | 說明 |
|---|---|
| `discardBagItem(name)` | 丟棄背包素材（amount - 1，歸零移除） |
| `discardInventoryItem(id)` | 丟棄背包裝備（從 inventory 移除 + 刪除 DB 記錄） |
| `saveState()` | 統一持久化（呼叫 saveGame + saveLocalPreferences） |

### 戰鬥日誌管理

- 統一使用 `addLog(logs, entry)` helper 新增紀錄
- 上限常數 `MAX_LOGS = 200`
- helper 負責 push + 超限截斷，其他地方不碰截斷邏輯

---

## 32.5 資料流

```
┌──────────────┐   frame / RPC（WebSocket）  ┌──────────────────┐
│ server        │ ←──────────────────────────→│  Zustand Store   │
│ (SQLite＋判定)│                             │  （鏡像）        │
└──────────────┘                             └────────┬─────────┘
                                                      │
                                              useGameStore(selector)
                                                      │
                                                      ▼
                                             ┌────────────────┐
                                             │ React 組件     │
                                             │ (呈現 + 互動)  │
                                             └────────────────┘
```

**寫入時機：**
- 角色建立
- 裝備穿脫
- 區域切換
- 升級（經驗/等級/HP/MP/金幣）
- 所有城鎮操作（購買、出售、製作、學習、休息、倉庫存取）
- 背包丟棄操作
- 戰鬥勝利 / 死亡

**持久化分層：**

| 儲存位置 | 內容 | 時機 |
|---|---|---|
| server SQLite | 角色數值、bagItems、裝備實例、倉庫 | `saveState()` 呼叫時（走 RPC，判定在 server） |
| localStorage | 天賦配置、快捷鍵、戰鬥後等待閾值 | `saveLocalPreferences()` 呼叫時 |

**client 沒有資料庫。** 遊戲資料一律在 server（`97-selfhosted-server.md` § 97.5），
本機只留隨 bundle 發布的靜態模板與少數介面偏好。

`saveState()` 會同時觸發兩者，所有城鎮組件在 setState 後統一呼叫 `useGameStore.getState().saveState()`。

**不寫入的狀態：**
- 戰鬥中的即時 HP/MP 變化（僅勝利或死亡時存檔）
- 戰鬥日誌
- 計時器 ID

### server 模式（目標，`97-selfhosted-server.md`）

```
┌──────────────┐                   ┌───────────────┐
│ React / Pixi │ ←── state ────── │ Zustand Store │
└──────┬───────┘                   └───────┬───────┘
       │ 操作指令                            │ delta 套用
       ▼                                   ▼
┌──────────────┐     WebSocket      ┌──────────────┐
│ transport    │ ←────────────────→ │ Node server  │
│  (client)    │                    │ 遊戲迴圈 300ms│
└──────────────┘                    └──────┬───────┘
                                           ▼
                                    ┌──────────────┐
                                    │   SQLite     │
                                    └──────────────┘
```

| 項目 | 規則 |
|---|---|
| 資料來源 | server 推送的 delta；client 無 IndexedDB |
| 戰鬥、掉落、天賦、藥水、背包操作 | server 判定，client 送指令並套用結果 |
| 計時器 | 全部在 server tick（§ 32.6） |
| 渲染 | client 對 server 位置做插值 |
| 樂觀更新 | 只允許純顯示層（按鈕狀態、開關面板），數值一律等 server |

遷移已完成；規格見 `97-selfhosted-server.md`。

---

## 32.6 計時器架構

所有遊戲時間以 server 的 300ms tick 計數（`97-selfhosted-server.md` § 97.6），client 沒有遊戲計時器。

| 項目 | tick 數 |
|---|---|
| 常駐天賦判定 | 1 |
| 生怪判定（Pressure 0） | 依 `26-spawn-pressure.md` § 26.2 換算，取整數 tick |
| 玩家攻擊間隔 | 4 |
| 怪物攻擊間隔 | 4（offset 2） |
| HP 回復 | 約 17（5000ms → 5100ms） |
| MP 回復 | 20 |

對齊表的來源為 `98-online-architecture.md` § 2。client 端唯一的計時是 Pixi ticker 的渲染插值。

---

## 32.7 天賦引擎

### 架構

天賦分為三層：

```
CombatRule[]     → evaluateCombatScript(rules, context) → CombatAction | null
PersistentRule[] → evaluatePersistentScript(rules, context) → PersistentAction | null
VillageRule[]    → evaluateVillageScript(rules, context) → VillageAction | null
EmergencyRetreat → evaluateEmergencyRetreat(retreat, context) → RetreatAction | null
```

- 規則由上而下逐條評估，第一個條件符合且動作可執行的規則被選中
- 一條規則帶 `conditions: Condition[]`，**全部成立**才觸發（AND）；空陣列＝無條件
- 讀檔一律經 `models/scriptEngine.ts` 的 `normalizeCombatRules()` /
  `normalizePersistentRules()`：**不做欄位轉換**，只要有一條規則不是現行形狀
  （沒有 `conditions` 陣列），整份配置重置成 `DEFAULT_*`。玩家自訂的順序會消失，
  這是刻意接受的代價 —— 不留「一半舊一半新」的混合狀態。
  天賦以外的 prefs（快捷列、統計、公會、任務）不受影響，照常讀回來。
  這道防線不可省略：舊 localStorage 不會過期，少了它會直接炸在 `rule.conditions.every`
- 戰鬥天賦：player attack timer 觸發（攻擊、技能）
- 常駐天賦：persistent loop 觸發（喝水、buff、治癒），任何狀態下生效
- 緊急撤退：獨立判定（HP 低於閾值 → 回城）
- 補給天賦：同一個 persistent loop 帶動，但自帶 1000ms 節流
  （`VILLAGE_TICK_MS`）；順序在常駐天賦與緊急撤退之後，保命動作永遠優先。
  買賣一律走 `systems/shop.ts` 的定價與 store 的 `sellBagItems` /
  `buyBagItems` / `sellEquipmentInstances`，倉庫存取走 `depositToWarehouse` /
  `withdrawFromWarehouse` / `depositWarehouseGold` / `withdrawWarehouseGold`，
  與玩家在商店／倉庫面板的手動操作同一條路徑

### 天賦配置（原腳本 Template）

規格見 `03-combat.md` § 3.14。實作上的關鍵是**唯一真相**：

```ts
// models/scriptTemplate.ts
interface ScriptTemplate {
  id: string; name: string;
  emergencyRetreat: EmergencyRetreat;     // 規則本體在天賦格，見 51-auto-talent.md
}
```

- store 只有 `scriptTemplates` + `activeTemplateId`；`emergencyRetreat` **不是頂層 state**，
  一律經 `selectEmergencyRetreat()` 讀。
  留一份頂層鏡像再同步回 template，遲早會不同步，症狀是「面板顯示 A、實際跑 B」
- 戰鬥／常駐規則不存在 template 上，由 `talentStore` 的天賦格即時組出
  （`talentCombatRules()` / `talentPersistentRules()`）
- `setEmergencyRetreat()` 寫進**使用中的那一頁**，寫完立刻 `saveLocalPreferences`
- 讀檔：`normalizeScriptTemplates()`；還沒有 template 的存檔由
  `wrapLegacyScriptsAsTemplate()` 把既有配置包成 id 為 `default` 的第一頁
  （規則格式相容，只是多一層容器，所以**照包不重置**）
- `DEFAULT_TEMPLATE_ID` 那一頁不可刪（`isDeletableTemplate()`），
  所以清單永遠非空，`resolveActiveTemplate()` 不會回 undefined
- 測試要塞天賦一律用 `testing/scriptFixtures.ts` 的 `setActiveScripts()`，
  直接 `setState({ combatRules })` 已經無效

### 戰鬥天賦條件類型

語意規格見 `03-combat.md` § 3.12，這裡只列型別對應。

| 條件 | 參數 | 對應 |
|---|---|---|
| `always` | — | 永遠成立 |
| `monster_count_gte` | 數量 | 攻擊範圍內怪物數 ≥ N（範圍＝該規則動作自己的射程） |
| `monsters_near_self_gte` | 數量 + `radius` | 自身周圍 R 格內怪物數 ≥ N |
| `aoe_hit_count_gte` | 數量 | 本招實算命中數 ≥ N（走 `targeting.ts`，不套射程 gate） |
| `monster_hp_below` | 閾值 (%) | 當前目標 HP 低於百分比 |
| `monster_hp_above` | 閾值 (%) | 當前目標 HP 高於百分比 |
| `mp_above` | 閾值 (%) | 角色 MP 高於百分比 |
| `mp_below` | 閾值 (%) | 角色 MP 低於百分比 |
| `skill_ready` | skillId | 指定技能冷卻完畢 |

位置相關條件需要 `CombatScriptContext` 帶 `playerPos` / `primaryTargetId` / `weaponRange`
與 `monsters: ScriptMonsterView[]`（`{ id, instance, position }`），由 `arpgEngine` 供給。

### 戰鬥天賦動作類型

| 動作 | 參數 | 說明 |
|---|---|---|
| `skill` | skillId | 施放指定技能（動作本身會檢查 CD／MP／`requiredWeaponType`） |
| `normal_attack` | — | 普通攻擊 |
| `wait` | — | 該 tick 不動作 |

### 常駐天賦條件類型

| 條件 | 參數 | 說明 |
|---|---|---|
| `hp_below` | 閾值 (%) | HP 低於百分比 |
| `hp_above` | 閾值 (%) | HP 高於百分比 |
| `mp_below` | 閾值 (%) | MP 低於百分比 |
| `mp_above` | 閾值 (%) | MP 高於百分比 |
| `buff_not_active` | skillId | 指定 buff 未激活 |
| `speed_not_active` | — | 加速效果未激活 |
| `skill_ready` | skillId | 指定技能冷卻完畢 |
| `debuff_active` | debuffType | 指定狀態生效中（poison / bleed / curse_weaken / slow；curse_weaken 含沉默） |
| `TARGET_CONDITION_TYPES` | 依條件 | 目標條件，與戰鬥共用 `checkTargetCondition`；目標＝`PersistentScriptContext.target`（`arpgEngine.getCurrentTargetView`），未帶時不成立 |
| `FIELD_CONDITION_TYPES` | 依條件 | 場上條件，與戰鬥共用 `checkFieldCondition`；怪物＝`PersistentScriptContext.monsters`（`arpgEngine.buildScriptMonsters`） |

### 常駐天賦動作類型

| 動作 | 參數 | 說明 |
|---|---|---|
| `potion` | potionType | 使用指定藥水（red/orange/white） |
| `speed_potion` | speedPotionType | 使用加速藥水（green/enhanced-green） |
| `heal_skill` | skillId | 施放治癒技能 |
| `buff_skill` | skillId | 施放 buff 技能 |
| `cure_item` | cureItemName | 使用狀態解除道具（解毒藥水/止血繃帶/淨化藥水） |

> 減速無解除道具，以 `speed_potion` 對沖（見 `24-buff-debuff.md` § 24.4.6）

### 緊急撤退

- 啟用開關 + HP 閾值（%）
- 動作：回城（指定卷軸 or 任意卷軸）— 瞬移逃跑已移除
- 僅戰鬥中生效

### 戰鬥後等待

- `afterCombatHpThreshold`（HP ≤ N% 時暫停行動）
- `afterCombatMpThreshold`（MP ≤ N% 時暫停行動）
- `afterCombatHpResumeThreshold`（HP ≥ N% 時恢復行動）
- `afterCombatMpResumeThreshold`（MP ≥ N% 時恢復行動）
- 設定值持久化至 localStorage
- 等待中由 `ExploreBar` 顯示橫幅（`.wait-banner`，規格見 `03-combat.md` § 戰鬥後等待）

---

## 32.8 組件職責

### 核心組件

| 組件 | 職責 |
|---|---|
| `App` | DB 初始化、角色讀取、Phase 路由、版面結構 |
| `CharacterSelect` | 角色選擇畫面（最多 4 格位、建立/刪除/選擇） |
| `CharacterCreate` | 職業選擇、屬性配點、角色命名 |
| `StatusPanel` | 左上角浮動 HUD：角色名/職業/等級一列，HP/MP/EXP/負重＋防禦 四條由上往下堆疊 |
| `BuffBar` | 角色 buff/debuff icon 直向兩欄，浮於 `.stage-area` 左上，每秒刷新倒數，hover tooltip |
| `FloatingWindow` | 通用可拖曳浮動視窗（標題列拖曳、點擊置頂、✕ 關閉、無遮罩） |
| `PanelDock` | 底部面板按鈕列（詳細狀態/裝備欄/背包/技能 + 自動天賦觸發鈕） |
| `PanelWindows` | 依 `panelWindowStore` 渲染六個面板的浮動視窗 |
| `QuestTracker` | `QuestTrackerButton`（PanelDock 內，帶任務數量 badge）+ `QuestTrackerContent`（浮動視窗內容） |
| `CharacterStats` | 六大屬性詳細數值、戰鬥數據（含詞綴 + buff + 裝備 regen 加成） |
| `BattleView` | Pixi 地圖容器、戰鬥日誌（含 log 大小切換） |
| `ExploreBar` | 探索控制（自動/手動搜尋）、Pressure、探索/戰鬥指示、停留時間、死亡橫幅；位於頂部 HUD |
| `MonsterListOverlay` | 地圖 canvas 上方置中浮動怪物列表：每隻怪一張卡片（名稱 + HP 條 + debuff icon 列），Boss 特殊底色，攻擊目標金框高亮（§ 24.8.3） |
| `EquipmentPanel` | 10 格裝備欄位顯示、穿脫操作。**兩欄部位格**（2×5）：格子只印部位名 + 裝備名（Tier 色與背包同源），數值／詞綴／材質／職業一律 hover tooltip；空部位畫虛線框；選取用金色外框，與 `.bag-cell.is-selected` 同一套 |
| `EquipmentInfo` | 統一裝備資訊顯示元件（名稱、攻擊/防禦、材質、品質、詞綴、職業），供商店/倉庫/背包共用 |
| `ItemListRow` | 商店／倉庫清單列：icon＋名稱＋價格＋數量步進器，完整內容走 hover tooltip（`34-ui-guidelines.md` § 34.1「清單列」） |
| `BagPanel` | 背包 grid（無收合），格數 = 60 + 腰帶擴充，支援拖放自由擺放（位置持久化於本機，不隨角色匯出），底部「印記」抽屜，GameIcon + tooltip + 右鍵選單，數量 badge 右上角 |
| `Inventory` | 裝備背包列表元件 |
| `CombatScriptEditor` | 戰鬥天賦格編輯（僅攻擊技能/普攻） |
| `PersistentScriptEditor` | 常駐天賦格編輯（喝水/加速藥水/buff/治癒） |
| `ScriptEditor` | 舊版編輯器（legacy，供遷移保留） |
| `ScriptEditorPanel` | `ScriptEditorButton`（PanelDock 內，帶「有沒有設規則」指示點）+ `ScriptEditorContent`（浮動視窗內容：上排天賦配置分頁、下排常駐/戰鬥/補給/天賦合成四個 tab，§ 32.16） |
| `AttributeUpModal` | Lv50+ 屬性配點浮動視窗，有未分配點數時自動顯示 |
| `GameIcon` | 統一 SVG icon 渲染（name, size, color），支援 Game-icons.net + Lucide |
| `Tooltip` | 通用 hover tooltip，用於 buff/裝備/物品/技能 |
| `MapNavigation` | 頂部 HUD 下拉式地圖選擇器（Zone → Region → Floor） |
| `TownView` | 疊在城鎮地圖上的設施快捷列 + 設施 Modal（地圖上的 NPC 見 § 13.2.1） |
| `QuickSlotBar` | 10 格快捷按鈕，GameIcon + 藥水顏色 + 數量顯示 + 技能 CD 指針（見 `35-inventory-constraints.md` § 35.7） |
| `SkillPanel` | 技能面板：列首標示等級，5×10 基礎魔法（固定位置對應 SKILL_CATALOG）+ 5×1 職業魔法。**已習得的格子同時是快捷格的拖曳來源**（§ 35.7.3） |

### 城鎮設施組件

| 組件 | 職責 |
|---|---|
| `GeneralStore` | 購買/販售藥水、回城卷軸、強化卷軸（買1/買10）。磨刀石已下架，見 `06-equipment.md` § 壞刀機制 |
| `WeaponShop` | 按武器類型分類購買武器（含類型篩選 tab） |
| `ArmorShop` | 按部位購買防具 |
| `Inn` | 休息回復 HP/MP（完全休息/HP/MP 三種選項） |
| `MagicAcademy` | 三個 tab：「學習魔法」（金幣學 1~3 級 / 魔法書學 4~10 級）、「製作魔法書」（碎片 + 材料合成）、「職業技能」（消耗背包中的職業技能書） |
| `AdventurerGuild` | 三個 tab：「冒險任務」（隨機任務與貢獻等階）、「職業任務」（`ClassQuests`，職業技能書任務）、「懸賞」（`53-bounty-contract.md`） |
| `GuildNpc` | 公會建立／解散（`11-guild.md`）；只在開放世界出現，顯示條件在 `models/townNpc.ts` |
| `TownBlacksmith` | 裝備強化 / 製作 |
| `Storage` | 裝備與素材倉庫（帳號共用）；裝備列只印 icon + 名稱，完整內容 hover tooltip |

所有城鎮組件在 setState 後統一呼叫 `useGameStore.getState().saveState()` 確保持久化。

### Wiki 系統組件

| 組件 | 職責 |
|---|---|
| `WikiLayout` | Wiki 頁面共用版面（側邊導航 + 內容區） |
| `WikiHome` | Wiki 首頁（功能總覽） |
| `ArmorPage` | 防具資料查詢（含盾牌／魔導書／臂甲）。列出**素質需求**——武器走職業限制、沒有需求，故 `WeaponsPage` 不列這一欄（`06-equipment.md` § 6A.8） |
| `AttributesPage` | 屬性說明 |
| `CombatPage` | 戰鬥系統說明 |
| `CraftingPage` | 製作系統資料 |
| `ExpTablePage` | 經驗值表 |
| `ItemsPage` | 道具資料查詢 |
| `MapsPage` | 地圖資料查詢 |
| `MonstersPage` | 怪物資料查詢 |
| `SkillsPage` | 技能資料查詢 |
| `WeaponsPage` | 武器資料查詢 |

Hook：`useWikiData` — 從 DB 讀取模板資料供 Wiki 頁面使用。

**MagicAcademy 魔法書製作配方：**

| 魔法書 | 可學等級 | 碎片需求 | 材料需求 |
|---|---|---|---|
| 基礎魔法書 | 4~5 | 3 魔法書碎片 | 5 魔法書材料（基礎） |
| 中階魔法書 | 6~7 | 5 魔法書碎片 | 5 魔法書材料（中階） |
| 高階魔法書 | 8 | 10 魔法書碎片 | 10 魔法書材料（高階） |
| 稀有魔法書（上）| 9 | 20 魔法書碎片 | 20 魔法書材料（稀有） |
| 稀有魔法書（下）| 10 | 40 魔法書碎片 | 40 魔法書材料（稀有） |

---

## 32.9 樣式設計

### Design Token（CSS 自訂屬性）

```css
/* 色彩 */
--color-primary: #7C3AED        /* 主色（深紫） */
--color-bg-dark: #0F0F1A        /* 深色背景 */
--color-hp: #EF4444             /* HP 紅 */
--color-mp: #3B82F6             /* MP 藍 */
--color-exp: #F59E0B            /* EXP 金 */
--color-success: #10B981        /* 成功綠 */
--color-danger: #EF4444         /* 危險紅 */

/* 字型 */
--font-display: 'Chakra Petch'  /* 標題/顯示 */
--font-body: 'Noto Sans TC'    /* 本文/中文 */
--font-mono: 'Fira Code'       /* 等寬/數值 */
```

### 詞綴 Tier 顏色

| Tier | 顏色 | CSS Class |
|---|---|---|
| T1 | 灰色 | `.tier-1` |
| T2 | 亮灰 | `.tier-2` |
| T3 | 綠色 | `.tier-3` |
| T4 | 黃色 | `.tier-4` |
| T5 | 橙色 | `.tier-5` |
| T6 | 紅色 | `.tier-6` |
| T7 | 紫色 + 光暈 | `.tier-7` |

### 命名慣例

- BEM-like 風格：`.monster-card.dead`, `.affix-tag.tier-3`
- 動畫：`fadeIn`, `pulse`, `logFadeIn`, `glowPulse`
- 支援 `prefers-reduced-motion`

---

## 32.10 靜態模板與本機偏好

client 沒有資料庫（`97-selfhosted-server.md` § 97.5 廢止 IndexedDB）。
角色、裝備實例、背包、倉庫全在 server 的 SQLite（`18-data-schema.md` § 18.12）。

| 本機保有 | 內容 |
|---|---|
| bundle 內的 seed 常數 | 怪物、裝備、掉落表、道具模板（`db/seed/`），開機即在記憶體 |
| localStorage | 視窗位置與透明度、介面倍率、天賦背包排列 |

**localStorage 儲存（per character）：**

Key: `mayana_prefs_${characterId}`

| 欄位 | 說明 |
|---|---|
| `combatRules` | 戰鬥天賦格 |
| `persistentRules` | 常駐天賦格 |
| `emergencyRetreat` | 緊急撤退設定 |
| `quickSlots` | 快捷鍵配置 |
| `afterCombatHpThreshold` | 戰鬥後等待 HP 閾值 |
| `afterCombatMpThreshold` | 戰鬥後等待 MP 閾值 |
| `afterCombatHpResumeThreshold` | 戰鬥後恢復行動 HP 閾值 |
| `afterCombatMpResumeThreshold` | 戰鬥後恢復行動 MP 閾值 |

---

## 32.10a 副本地圖結構（mapData.ts）

多層副本使用 Region + `floors[]` 結構，seed area 以 `${regionId}-${floor}f` 格式對應各層。百柱塔維持獨立 Region。

| 副本 | 結構 | Region ID | Seed Area 格式 |
|---|---|---|---|
| 象牙塔 | 5 層 | `ivory-tower` | `ivory-tower-1f` ~ `ivory-tower-5f` |
| 龍谷地間 | 7 層 | `dragon-valley` | `dragon-valley-1f` ~ `dragon-valley-7f` |
| 遠古地監 | 9 層 | `ancient-dungeon` | `ancient-dungeon-1f` ~ `ancient-dungeon-9f` |
| 朦朧洞窟 | 3 層 | `misty-cave` | `misty-cave-1f` ~ `misty-cave-3f` |
| 水下監獄 | 4 層 | `underwater-prison` | `underwater-prison-1f` ~ `underwater-prison-4f` |
| 百柱塔 | 10 段（每 10 層一段） | 獨立 Region | `hundred-pillar-1-10f` ~ `hundred-pillar-91-100f` |

**掉落表分離原則：**
- 每個 area ID 有獨立的 dropTable 記錄
- 同副本不同樓層可掉落不同材料（例：象牙塔 2~3F 掉中階/高階材料，4~5F 掉稀有材料）
- 魔法書碎片掉率：雪原 5%、象牙塔各層 8%

---

## 32.11 設計原則

1. **Phase 驅動而非 URL 路由** — 單畫面遊戲不需要 URL 分頁
2. **單一 Store、無 middleware** — 簡單直觀，適合個人/小團隊
3. **Models 與 Systems 純函數** — 不依賴 React，可獨立測試
4. **內容即程式碼** — 怪物/裝備/配方以 TypeScript 常數定義，server 啟動載入記憶體（`18-data-schema.md` § 18.8）
5. **tick 驅動遊戲循環** — server 300ms tick（§ 32.6），client 無遊戲計時器
6. **戰鬥日誌統一管理** — 所有 log 透過 `addLog` 入口，常數 `MAX_LOGS` 控制上限
7. **server 模式** — 遊戲邏輯只在 server（`97-selfhosted-server.md` § 97.6），client 只做渲染、輸入與插值

---

## 32.12 Icon 系統

### 資源來源

| 素材庫 | 授權 | 用途 |
|---|---|---|
| [Game-icons.net](https://game-icons.net) | CC BY 3.0 | buff/debuff icon、物品 icon、技能 icon |
| [Lucide Icons](https://lucide.dev) | ISC | 通用 UI（按鈕、導航、關閉等） |

### 目錄結構

```
client/src/assets/icons/
├── buffs/          # buff 相關 icon（精準、火焰、護盾…）
├── debuffs/        # debuff 相關 icon（暈眩、流血、毒…）
├── items/          # 物品 icon（藥水、卷軸、素材…）
├── equipment/      # 裝備 icon（武器類型、防具部位）
└── skills/         # 技能 icon
```

### `<GameIcon>` 元件規範

```typescript
interface GameIconProps {
  name: string;       // icon 名稱（對應檔名，不含 .svg）
  size?: number;      // 像素，預設 32
  color?: string;     // CSS color，預設 currentColor
  className?: string; // 額外 CSS class
}
```

- 以 inline SVG 渲染（非 `<img>`），支援 CSS 顏色覆蓋
- SVG 內部 fill/stroke 統一使用 `currentColor`
- 支援 `size` prop 同時設定 width/height

### Icon 映射（iconMap.ts）

```typescript
// buff/debuff category → icon name 映射
const EFFECT_ICON_MAP: Record<string, string> = {
  'accuracy': 'buffs/on-target',
  'fire-enchant': 'buffs/flaming-arrow',
  'defense-buff': 'buffs/shield-reflect',
  'speed': 'buffs/sprint',
  'crit-buff': 'buffs/crosshair',
  'cd-reduction': 'buffs/lightning-helix',
  'mana-saving': 'buffs/lightning-helix',
  'element-boost': 'buffs/embrassed-energy',
  'holy-shield': 'buffs/holy-symbol',
  'evasion': 'buffs/dodging',
  'poison-enchant': 'buffs/vile-fluid',
  'atk-debuff': 'buffs/fire-shield',
  'protect-shield': 'buffs/shield-echoes',
  'weapon-bless': 'buffs/sparkling-sabre',
  'invincible': 'buffs/bubble-field',
  'sanctuary': 'buffs/beams-aura',
  'agility-boost': 'buffs/wingfoot',   // 無 buffCategory，category 退回 skill.id
  'strength-boost': 'buffs/muscle-up', // 同上
  'holy-light': 'buffs/freedom-dove',  // 同上
  'stun': 'debuffs/stoned-skull',
  'bleeding': 'debuffs/bleeding-wound',
  'poisoned': 'debuffs/poison-gas',
  'defense-down': 'debuffs/broken-shield',
};

// 物品 icon 映射
const ITEM_ICON_MAP: Record<string, string> = {
  'red-potion': 'items/standing-potion',
  'orange-potion': 'items/bubbling-flask',
  'white-potion': 'items/potion-ball',
  'scroll': 'items/scroll-unfurled',
  'town-scroll': 'items/tied-scroll',
  'spellbook': 'items/spell-book',
  'stone': 'items/cut-diamond',
  'whetstone': 'items/clay-brick',
  'material': 'items/cut-diamond',
  'key': 'items/three-keys',
};

// 裝備 icon 映射
const EQUIP_ICON_MAP: Record<string, string> = { ... };

// 技能元素 icon 映射（fallback 用）
const SKILL_ICON_MAP: Record<string, string> = { ... };

// 每一招攻擊／治癒技能的專屬 icon
const SKILL_ID_ICON_MAP: Record<string, string> = { ... };
```

**取得函數：**
- `getItemIcon(itemType)` — 物品 icon 路徑
- `getEquipIcon(equipType)` — 裝備 icon 路徑
- `getEffectIcon(category)` — buff/debuff icon 路徑
- `getSkillIcon(element)` — 技能元素 icon 路徑（**fallback 專用**）
- `getSkillDisplayIcon(skill)` — **一招技能該顯示什麼的唯一出處**

### 技能 Icon（唯一出處）

技能面板、快捷格、Wiki 一律走 `getSkillDisplayIcon(skill)`，不可各自組。
查找順序**不可對調**：

| 順位 | 條件 | 來源 |
|---|---|---|
| 1 | `type === 'buff'` | `getEffectIcon(buffCategory)` —— 與 buff bar 同一顆 |
| 2 | 攻擊／治癒技能 | `SKILL_ID_ICON_MAP[skill.id]` 的專屬 icon |
| 3 | 查無 | `getSkillIcon(element)` 依元素退回 |

- **buff 不進 `SKILL_ID_ICON_MAP`**：在那裡另給一顆，同一個 buff 會在狀態列與
  技能面板長不一樣。沒有對應 `buffCategory` 的 buff 落到 `buffs/concentration-orb`，
  這是刻意的通用圖示，不是缺漏
- **攻擊與治癒技能一招一顆，不可重複**：重複就失去分辨的意義，
  由 `skillIconCoverage.test.ts` 擋下
- icon 是**打包進 bundle 的本機 SVG**（`GameIcon` 走 `import.meta.glob`），
  檔案不在只會靜默顯示空白，不報錯也不 404 ——
  因此同一份測試同時驗「對應表有寫」與「素材檔真的在」
- 素材一律取自 game-icons.net（CC BY 3.0），新增時**必須**同步補
  `client/src/assets/icons/CREDITS.md` 的署名列

### 物品 Icon 分類規則（BagPanel）

BagPanel 的 icon 渲染使用排除法：
1. `potionType` 存在 → 藥水專用路徑（帶顏色）
2. `type === 'equipment'` → 裝備 icon 路徑
3. 其他一律 → `getItemIcon(getItemIconKey(name, type))`

`getItemIconKey` 判斷邏輯：

| 條件 | Icon Key | 圖示 |
|------|----------|------|
| `type === 'spellbook'` | `spellbook` | 魔法書 |
| `type === 'scroll'` | `scroll` | 卷軸 |
| 名稱含「磨刀石」 | `whetstone` | 磚塊 |
| 名稱含其他「石」 | `stone` | 鑽石 |
| 其他 material | `material` | 鑽石（預設） |

### 道具重量規則（items.ts）

- `ItemCategory`: `'potion' | 'scroll' | 'material' | 'spellbook'`
- 所有重量 > 1 的道具減半（`Math.floor`），重量 = 1 的不變
- 魔法書重量：10
- `getItemWeight(name)` 函數查詢道具重量

### QuickSlotBar Icon

快捷鍵欄位使用 `<GameIcon>` 搭配藥水顏色渲染，取代純色塊：
- 紅色藥水 → `standing-potion` + `#DC2626`
- 橙色藥水 → `bubbling-flask` + `#F59E0B`
- 白色藥水 → `potion-ball` + `#E2E8F0`
- 技能 → `getSkillDisplayIcon(skill)` + 元素配色（與技能面板**同一支函式、同一套配色**；
  玩家是從技能面板拖過來的，兩邊長不一樣會認不出綁到哪一招）

---

## 32.13 Tooltip 元件

### `<Tooltip>` 通用規範

```typescript
interface TooltipProps {
  content: React.ReactNode;   // tooltip 內容（支援 JSX）
  children: React.ReactNode;  // 觸發元素
  position?: 'top' | 'bottom' | 'left' | 'right';  // 預設 'top'
  delay?: number;             // hover 延遲（ms），預設 200
}
```

- 以 hover 觸發，非 click
- 使用 Portal 渲染至 body，避免 overflow 裁切
- 自動偵測邊界翻轉位置
- 樣式：`var(--bg-card)` 背景、`var(--border)` 邊框、`var(--shadow-card)` 陰影

### Buff Tooltip 內容格式

```
┌──────────────────────┐
│ 🔥 火矢附魔          │  ← 效果名稱 + icon
│ 火屬性傷害 +15       │  ← 效果描述
│ 剩餘: 4:28           │  ← 剩餘時間
│ 來源: 火矢附魔 (Lv3) │  ← 來源技能
└──────────────────────┘
```

---

## 32.14 BuffBar 元件

### 位置

`.stage-area` 左上角絕對定位，直向兩欄（排列、換欄界線、尺寸見 `24-buff-debuff.md` § 24.8.1）。
探索與城鎮共用同一容器，因此兩種情境下 buff 位置一致。
容器 `pointer-events: none` 不擋地圖點擊，icon 自身開啟 hover tooltip。

`.buff-bar` 是 grid：量到每欄格數時寫進 inline `grid-auto-flow: column`＋`grid-template-rows`，量不到時單欄。

### 行為

- 讀取 Zustand store 中的 `activeEffects[]`（`type === 'buff'` 且 `target === 'player'`）
- 每秒（`setInterval(1000)`）重新計算各 buff 剩餘時間
- 過期清除不在 UI 層處理，由戰鬥 tick 統一移除

### 顯示規則

| 條件 | 顯示 |
|---|---|
| 兩欄排得下 | 全部顯示 |
| 兩欄排不下 | 最後一格改成 `+N` 計數 badge（§ 24.8.1） |
| 剩餘 < 5s | icon 閃爍（`animation: blink 0.5s infinite`） |
| 剩餘 ≥ 60s | 格式 `M:SS`（如 `4:58`） |
| 剩餘 < 60s | 格式 `Ns`（如 `42s`） |

### Store 擴充

`gameStore.ts` 新增欄位：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `activeEffects` | `ActiveEffect[]` | 角色 + 怪物的所有活動效果 |

新增 actions：

| Action | 說明 |
|---|---|
| `addEffect(effect)` | 新增效果，同 category buff 互蓋 |
| `removeEffect(id)` | 移除指定效果 |
| `clearExpiredEffects()` | 清除所有已過期效果（戰鬥 tick 呼叫） |

---

## 32.14a MonsterListOverlay 元件

### 位置

地圖 canvas 內、上方置中浮動（`.map-canvas-container` 的絕對定位子節點，與 Pixi canvas 為 sibling）。

完整顯示規格見 `24-buff-debuff.md` § 24.8.3。

### 資料流

怪物實體數值（`MonsterInstance`）由 `PixiGame` 的 ticker 以 ref 持有，React 層讀不到，
因此由 ticker 每 100ms 節流發佈唯讀快照到 `monsterHudStore`：

| 欄位 | 型別 | 說明 |
|---|---|---|
| `entries` | `MonsterHudEntry[]` | id / name / currentHp / maxHp / isBoss，順序同生成順序 |
| `targetId` | `string \| null` | `PlayerCombatContext.targetMonsterId` |

- `publish(entries, targetId)` 內做淺層比對，內容未變則不寫入 store（避免無謂 re-render）
- 換地圖與組件卸載時呼叫 `clear()`
- Debuff 直接讀 `gameStore.activeEffects`（`type === 'debuff' && target === 'monster' && targetMonsterId === id`）

---

## 32.15 浮動面板視窗系統（PanelDock / FloatingWindow）

原本的左側分頁（詳細狀態 / 裝備欄）與右側分頁（背包 / 技能）已取消，
四個面板改為底部 `PanelDock` 按鈕觸發的可拖曳浮動視窗，讓 stage 左右滿版。

### 面板清單

| PanelKey | 標題 | 內容組件 | 預設寬度 |
|---|---|---|---|
| `stats` | 詳細狀態 | `CharacterStats` | 340px |
| `equipment` | 裝備欄 | `EquipmentPanel` | 280px |
| `bag` | 背包 | `BagPanel` | 420px |
| `skill` | 技能 | `SkillPanel` | 420px |
| `quest` | 進行中的任務 | `QuestTrackerContent` | 320px |
| `script` | 自動天賦 | `ScriptEditorContent` | 480px |
| `social` | 社群 | `SocialPanelContent`（隊伍 `PartyPanelContent`／公會 `GuildPanelContent`／在線 `OnMapPanelContent`；`97-selfhosted-server.md` § 97.7.5） | 380px |
| `trade` | 交易 | `TradePanelContent`（無按鈕，有交易或邀請時自動開窗） | 520px |

內容組件本身不變（拖放、右鍵選單、tooltip 行為完全沿用）。

`quest` 與 `script` 與其他四個共用同一套視窗機制（可拖曳、可多開、點擊置頂），差別在：
- 兩者的按鈕要顯示數量 badge，由 `QuestTrackerButton` / `ScriptEditorButton` 自行渲染，
  因此不在 `DOCK_PANEL_KEYS` 內，不走 PanelDock 的泛用按鈕迴圈
- `quest` 視窗加 `.is-translucent` 半透明修飾，預設位置在 stage 右上角（§ 36.10.3）
- `script` 視窗加 `.is-script` 固定高度修飾（§ 32.16）

### 視窗行為

- **可多開**：四個面板彼此獨立，無互斥
- **無遮罩**：不擋住 idle 進行中的畫面，也不擋「背包拖到地圖上＝丟棄」（§ 35.5.3）
- **可拖曳**：僅標題列可拖，位置夾制在 viewport 內；開啟時先把預設座標夾回可視範圍
- **點擊置頂**：z-index 由 `panelWindowStore.order` 決定（`PANEL_Z_BASE = 300`，末端最上層）
- **關閉**：標題列右上 ✕。標題列的 pointer capture 會讓 ✕ 的 `pointerup` 改派到標題列，
  因此 `handleDragStart` 必須在 target 位於 `.floating-window-close` 內時直接 return
- **位置持久化**：拖曳後的座標存 localStorage（`mayana_panel_positions`），全域 key、與角色無關 ——
  那是「這台機器上的使用習慣」而不是角色資料。**開關狀態與 z 順序仍不持久化**
  （每次進遊戲從乾淨畫面開始，與背包格子順序一致）

#### 位置持久化的四個必要細節

| 問題 | 作法 |
|---|---|
| 拖曳時每個 `pointermove` 都呼叫 `setPosition` | 寫入 **debounce 300ms**；另外掛 `pagehide` 立即 flush，關分頁不掉最後一筆 |
| 換到不同大小的瀏覽器視窗 | 存檔一併記下**當時的視窗尺寸**，載入時 `scalePositions()` 等比例換算。<br>只換算左上角，超出邊界交給 `FloatingWindow` 的 clamp 收尾 |
| 存檔壞掉／新增 PanelKey 後缺格 | `restoreLayout()` **逐面板**驗證，壞的那一格退回預設值，<br>不整份丟掉 —— 舊存檔缺新面板是正常升級路徑 |
| **預設座標本身就可能在畫面外** | `DEFAULT_POSITIONS` 是以寬螢幕排出來的錯開座標（任務面板 x=1576），<br>1600 以下的機器直接用會有一半被裁掉。一律經 `clampedDefaults(viewport)`，<br>`resetPositions()` 與載入的 fallback 都走它 |

**`FloatingWindow` 的 clamp 不可只在掛載時跑一次。** 位置也會被外部改掉
（「重設視窗位置」），面板已經開著時就沒有人把關，視窗會有一半停在畫面外 ——
而 `.game-layout` 是 `overflow: hidden`，露出去的部分是被**裁掉**而不是可以捲過去。
改成訂閱 `position` 變化；拖曳中不介入（拖曳自己已經夾過），
`clamp()` 是冪等的所以不會無限迴圈。

存檔格式：

```json
{ "viewport": { "w": 1920, "h": 1080 },
  "positions": { "stats": { "x": 24, "y": 120 }, "...": {} } }
```

沒有 `viewport` 欄位（舊格式）或當下取不到視窗尺寸時，維持絕對座標不換算。
逃生門：顯示設定的「重設視窗位置」→ `resetPositions()`，清存檔並回到預設停靠位置。
它同時廣播給自己記位置的視窗（戰鬥紀錄、隊伍 HUD），由它們各自清掉自己的鍵 ——
只清面板那一份的話，玩家會看到「有些視窗回去了，有些沒有」。

### 狀態（`stores/panelWindowStore.ts`）

| 欄位 / Action | 說明 |
|---|---|
| `open: Record<PanelKey, boolean>` | 各面板開關 |
| `positions: Record<PanelKey, {x,y}>` | 各面板左上角座標 |
| `order: PanelKey[]` | z 順序，末端為最上層 |
| `toggle(key)` | 開 ↔ 關；開啟時同時置頂 |
| `openPanel(key)` / `closePanel(key)` | 明確開 / 關（關閉保留位置） |
| `focusPanel(key)` | 置頂，不改開關狀態 |
| `setPosition(key, pos)` | 更新座標（夾制由 `FloatingWindow` 負責） |
| `closeAll()` | 全部關閉 |
| `resetPositions()` | 回到預設停靠位置並清掉 localStorage 存檔 |

### 結構

```tsx
<PanelDock>              // 底部按鈕列（與 QuickSlotBar 同排）
  <QuestTrackerButton /> + [詳細狀態][裝備欄][背包][技能] + <ScriptEditorButton />
</PanelDock>

<PanelWindows>           // 依 store.open 渲染
  <FloatingWindow panelKey="stats">     <CharacterStats /></FloatingWindow>
  <FloatingWindow panelKey="equipment"> <EquipmentPanel /></FloatingWindow>
  <FloatingWindow panelKey="bag">       <BagPanel /></FloatingWindow>
  <FloatingWindow panelKey="skill">     <SkillPanel /></FloatingWindow>
  <FloatingWindow panelKey="quest"  className="is-translucent"><QuestTrackerContent /></FloatingWindow>
  <FloatingWindow panelKey="script" className="is-script">    <ScriptEditorContent /></FloatingWindow>
</PanelWindows>
```

---

### 32.15.1 視窗層級（windowLayerStore）

畫面上會互相重疊的「視窗」不只浮動面板，還有**戰鬥日誌、城鎮設施視窗、地圖選擇器**。
四者共用 `stores/windowLayerStore.ts` 的同一個堆疊順序：**點到誰誰就到最上層**。

| 層 | z-index | 說明 |
|---|---|---|
| 地圖／角色卡等一般 HUD | 20 | 不參與堆疊 |
| 視窗帶狀區間 | 500 + 順序 | 浮動面板、戰鬥日誌、城鎮設施視窗、地圖選擇器 |
| 常駐 HUD 控制 | 800 | 快捷格、面板按鈕列 —— **永遠壓在視窗之上** |

- 各視窗根元素以 inline `style={{ zIndex }}` 讀取，`onPointerDown` 呼叫 `focusWindow(key)`。
- **不可再靠 CSS 寫死 z-index 決勝負**：`.town-view` 與 `.hud` 都是 20 時只能比 DOM 順序，
  結果戰鬥日誌永遠蓋住城鎮設施視窗（點武器店也蓋不過去）。
- `focusWindow` 對已在頂端的視窗不寫入狀態，避免每次 pointerdown 觸發整批視窗重繪。

**視窗必須主動讓開底部的常駐 HUD 帶。** 常駐 HUD 是 800，永遠贏，所以城鎮設施視窗的
底部動作列（§ 34.1）只要伸進那條帶子就變成「看得到、點不到」。帶寬**不可寫死**：
快捷格會隨視窗寬度換行、整條 HUD 又吃 `--ui-scale`，實測 152~190px 都出現過。

- `hooks/useHudBand.ts` 的 `useHudBandBottom()` 量 `.hud-bottomcenter` 與
  `.hud-bottomright` 的**島內元素**（不是島本身，`visibility: hidden` 的佔位格跳過），
  取最上緣算出帶寬寫進 `--hud-band-bottom`，`.town-modal-overlay` 的 padding 讀它。
- **`zoom` 改變不會觸發 `ResizeObserver`**（版面盒沒變，只有算繪結果被乘上倍率），
  所以 hook 另外訂閱 `settingsStore.uiScale`，靠 effect 重跑重量。

---

**開啟視窗必須同時提到堆疊最上層。** 「點到誰誰就到最上層」是靠 `onPointerDown`
維持的，但**開啟**這個動作發生在別的元件上（底部的面板按鈕），沒人通知堆疊 ——
剛開的面板會被上一個被點過的視窗蓋住。`FloatingWindow` 因此在掛載時
呼叫一次 `focusWindow()`。手機最明顯：面板是滿版 sheet，
城鎮設施列卻整條浮在它上面（`47-mobile.md`）。

## 32.16 自動天賦浮動視窗（ScriptEditorPanel）

> **設計變更（使用者要求）**：原本明定「天賦編輯為設定用途，維持置中 overlay modal、
> 非 `FloatingWindow`」。因 modal 無法移動、且會遮住 idle 進行中的畫面，
> 已改為與其他面板一致的可拖曳浮動視窗。**不可再改回 modal 形式。**

### 觸發

- 底部 `PanelDock` 最右側顯示「自動天賦」按鈕（含「有沒有設規則」指示點，沿用 `.panel-dock-btn` 樣式）
- 點擊按鈕開關 `PanelKey = 'script'` 浮動視窗；`script` 與 `quest` 同理不在 `DOCK_PANEL_KEYS`
  內（按鈕要帶 badge，由 `ScriptEditorButton` 自行渲染）

### 行為

- 完全沿用 § 32.15 的視窗行為：標題列拖曳（位置夾制在 viewport 內）、可多開、
  點擊置頂、右上角 ✕ 關閉、**無遮罩**、開關與位置不持久化
- 視窗寬 480px、高 `82vh`（`.floating-window.is-script`）。
  固定高度是為了讓 tab 列釘在頂端、只有規則清單捲動 ——
  若沿用 `.floating-window-body` 預設的 auto 高度 + `overflow-y`，捲動會發生在 body 上而把 tab 一起帶走
- **捲動發生在分頁內容自己身上**：body 是 `overflow: hidden` 的 flex 容器，
  每個分頁的根元素都必須列進 `.floating-window.is-script` 的
  `flex: 1; min-height: 0; overflow-y: auto` 規則（天賦三頁是 `.talent-editor`、
  合成頁是 `.talent-fusion`）。漏列的分頁會溢出被裁掉且沒有捲軸，
  由 `ScriptPanelScroll.test.tsx` 把守
- 內容為四個 tab：常駐／戰鬥／補給／天賦合成，預設為常駐（tab 選擇為視窗內 local state，關閉即重置）
- 常駐分頁含：天賦格編輯、排序、緊急撤退設定、戰鬥後等待/恢復閾值（HP/MP %）
- 戰鬥後等待閾值修改後自動 saveState 持久化
- 關閉後天賦配置保留（state 存在 Zustand，不隨視窗 unmount 消失）

### 組件

| 匯出 | 說明 |
|---|---|
| `ScriptEditorButton` | PanelDock 內的觸發鈕（帶規則數量 badge） |
| `ScriptEditorContent` | 視窗內容（template 列 + tab 列 + `TalentTypeEditor` / `TalentFusion`），由 `PanelWindows` 包在 `FloatingWindow` 內渲染 |

## 32.17 行動裝置模組邊界

規範見 `47-mobile.md`，這裡只定模組邊界。

| 模組 | 職責 | 邊界 |
|---|---|---|
| `hooks/useViewport.ts` | `isMobile` / `isTouch` / `orientation` 的**唯一真相來源** | 其他元件不得自己 `matchMedia` 或讀 `window.innerWidth` |
| `hooks/useLongPress.ts` | 長按＝右鍵 | 不碰版面，只產生一組 pointer handlers |
| `hooks/useHudBand.ts` | HUD 讓位距離的量測（`47-mobile.md` § 47.5.2） | 帶子成形（手機）時量整條帶子，否則逐一量島內元素 |
| `stores/dragStore.ts` | 指標拖放的狀態與落點命中測試 | 只知道 `data-drop-kind` 這個 DOM 契約，不知道背包／快捷格的語意 |
| `components/DragGhost.tsx` | 拖曳殘影 | 掛在 `GameLayout` 最外層，portal 到 body（來源面板會被 `zoom` 縮放） |
| `components/PanelDockFace.tsx` | 面板按鈕的圖示＋文字 | 三處共用；可及屬性放在 `stores/panelWindowStore.ts`，避免這個檔案同時匯出元件與純函式 |
| `components/GameToolbar.tsx` | 右下角的 `⚙` | 只負責開設定視窗；系統動作全部在 `AccountSettings` 裡 |
| `components/AccountSettings.tsx` | 設定視窗的「帳號」頁 | 匯出入的確認流程（`19-account-character.md` § 19.9）跟著搬過來，一字未改 |
| `components/BuildLabel.tsx` | 建置版本標示 | 從 `App.tsx` 抽出；`App.tsx` 仍轉出同名匯出 |
| `public/sw.js` | Service Worker | **不經過 Vite 處理**，不可用 `import`／`import.meta.env` |
| `src/registerServiceWorker.ts` | SW 註冊入口 | 由 `main.tsx` 在開機時呼叫 |

**行動版的 HUD 島一律 `position: relative`，不可用 `static`：**
`static` 元素的 `z-index` 無效，地圖選擇器的視窗層級（§ 32.15）會失效。
relative 會讓桌機那組貼角座標重新生效，因此 `top/right/bottom/left` 必須一併歸零。

**`.hud-topbar` 不給 `z-index`：** 給了就建立堆疊脈絡，把裡面地圖選擇器的
視窗層級關在那一層裡。

**`.hud-topbar` / `.hud-bottombar` 在桌機是 `display: contents`：**
容器從版面樹上消失，四座島仍各自貼角，§ 32.3 的版面不受影響。
用它而不是條件渲染，是為了不讓兩種版面各長一份 JSX。

## 32.15 環境地圖模組邊界

- `models/mapControl.ts`：MapData、theme、tile catalog、通行/生成/高度 contract。
- `models/mapDataControl.ts`：靜態 JSON lazy load、runtime validation、cache；未知 ID 不 fallback。
- `systems/pathfinding.ts` / `lineOfSight.ts`：只依賴上述純資料 contract，不依賴 React、Zustand 或 Pixi。
- `pixi/mapRenderPlan.ts`：將 MapData 轉成純 draw plan；`mapThemes.ts` 管理視覺色盤。
- JSON 保持靜態內容與單一 numeric tiles grid，便於未來 server/CDN 發佈且避免 gameplay 與 renderer 各自維護 elevation。

---

## 32.18 自動天賦的模組邊界（`51-auto-talent.md`）

| 模組 | 職責 | 不負責 |
|---|---|---|
| `scriptRunner.ts` | 戰鬥／常駐天賦格的判定與選中 | 天賦格的取得、合成、安裝 |
| `villageScriptRunner.ts` | 補給天賦格的判定與選中 | 同上 |
| `ScriptEditorPanel.tsx` | 四個分頁的容器、天賦配置切換、條件與動作的選單 | 未安裝天賦格的清單（在背包） |
| `BagPanel.tsx` | 背包分頁列、天賦分頁的未安裝天賦格清單 | 安裝判定 |
| 新增：天賦格 store | 持有的天賦格、安裝狀態、合成 | 判定 |

**判定與取得必須分開。** `scriptRunner` 只看「這個天賦格設了什麼」，
不查玩家持有幾個天賦格；混在一起會讓每個判定 tick 都要掃天賦格表。

**條件與動作沒有 store。** 它們是 seed 常數，選單直接讀定義表過濾 `appliesTo`
與 `blocked`（`51-auto-talent.md` § 51.4.3.2），沒有「持有」這個狀態要管。

**天賦格實例不進 `characterBag`**（`18-data-schema.md` § 18.9）——
`BagItem` 的形狀放不下條件與動作設定，天賦分頁是顯示層讀獨立表，
不是把天賦格塞進背包資料。
