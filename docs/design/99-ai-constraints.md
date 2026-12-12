# 99. AI 生成內容時的總限制

## 99.1 限制清單

**這裡只放設計文件裡查不到的規則。** 所有能在設計文件讀到的規格（數值、公式、機制）
一律去該文件看，不在此重述 —— 重述必然與來源不同步。功能對應哪份文件見 `INDEX.md`。

1. 陣營只有艾爾薩斯王國與瓦爾登聯邦兩個，**不可新增第三陣營**（陣營規則見 `10-faction.md`）
2. **不可設計等級突破或覺醒系統**（等級無硬上限，見 `04-character.md` § 4.9）
3. 裝備模板一律**用 id 查表，不可用名字查**（禁用 `db.equipmentTemplates.where('name')`）——
   seed 換過 id 的品項會在玩家 IndexedDB 留下同名舊列，名字查表會撈到舊數值。
   孤兒模板由 `client/src/db/seed/purgeStaleTemplates.ts` 在每次 seed 後清除
4. 新手裝名單**只有 seed 一個來源**：`acquireType: 'starter'` + `requiredClass`
   （無 `requiredClass` = 全職業共用）。不可在程式碼另立硬編名單
5. 傳進戰鬥系統的 `equippedGear` 是**陣列，順序＝instance id 插入順序，不是部位順序**。
   取手持武器一律用 `systems/combat.ts` 的 `getEquippedWeapon()`，**禁用 `equippedGear[0]`** ——
   換掉新手武器後會靜默取到防具，武器基傷／額外攻擊／材質克制全部失效且不報錯
6. 技能的 `requiredWeaponType`（如三連射的【弓】標籤）是**實際限制**，
   由 `scriptRunner.ts` 的 `meetsWeaponRequirement()` 在腳本選招時擋下，
   不可退化成只在 tooltip／Wiki 顯示的裝飾字
7. 背包／倉庫一律**用道具 id 查，不可用名字查**（禁用 `characterBag.where({ name })`、
   `bagItems.find(b => b.name === ...)`）—— 道具改名後舊名對不上，玩家存量等於消失。
   `BagItem.name` 與 `type` 是由 `itemId` 反查 seed 產生的顯示快取，一律經
   `models/bagItem.ts` 的 `makeBagItem()` 產生，不可手寫。
   同理，**設定表指涉道具或裝備一律存 id**（卷軸、狀態解除道具、印記、
   `craftMaterials`、`craftPrerequisiteWeapon`、任務獎勵、快捷鍵設定），名稱只用於顯示。
   共用倉庫的**金幣不是物品**，存在獨立的 `warehouseGold` 表，不混進倉庫物品表。
   唯一例外是 `getRequiredScrollItemId()` 依樓層區段組出卷軸名再換 id，
   換算只發生在該函式內，且由 `itemIdIntegrity.test.ts` 全段掃過

## 99.2 進行中的分階段計畫（完成後刪除）

跨多次對話的實作**開工前**先在這裡寫下定案規格與分階段清單（見 `CLAUDE.md`）：
中斷後靠它接續，全部完成並經使用者確認後刪除。

### 天賦格多動作

定案規格：`51-auto-talent.md` § 51.3、§ 51.3.0

- [x] M1 文件：51 § 51.3／§ 51.3.0／§ 51.3.1／§ 51.3.2／§ 51.10、18 § 18.9、03 § 3.12、INDEX
- [x] M2 demo 定案（方案 B，`client/demo/talent-multi-action.html`）；51 § 51.10、43 § 4.12、97 § 97.8
- [x] M3 資料與判定：`extraActions`、分配上下限、改裝補給時清空、規則展開、未選定動作個別跳過＋測試
- [x] M4 天賦編輯器、後台天賦檢視＋測試
- [x] M5 Wiki：Tier 表與多動作說明（含範例）＋測試
- [ ] M6 使用者確認後刪除本節

### 1.0.0 換季（Season 2，分支 `season2`）

範圍：`17-mvp-priority.md`「下一賽季」

- [x] S1 拍賣場開放：`AUCTION_ENABLED = true`，文件狀態同步
- [x] S2 換季封存（定案規格：`45-legacy-archive.md` § 45.1～§ 45.3）
  - [x] L1 文件：45、18、19、97、INDEX
  - [x] L2 凍結 Season 1 盤面 `server/src/db/starBoards/season1.json`（凍結時與當時盤面一致；S4 起盤面已變動，檔案不可再改）
  - [x] L3 換季遷移通用化（季數參數）、封存 Season 1＋寫入 Season 1 盤面、遷移前備份；`CURRENT_SEASON = 2`，建角寫 `seasonId`
  - [x] L4 ws 依季數取封存盤面
  - [x] L5 `StarChartBoard` 可傳入盤面；遺產頁顯示唯讀盤面
- [x] S3 星盤點數：Lv10 開放、起點自動點上、Lv N 共 N − 9 點（`56a-star-chart-1.0.0-draft.md` § 1、`56-star-chart.md` § 56.1）
- [x] S4 職業魔法改由星盤取得（定案規格：`56-star-chart.md` § 56.4、§ 56.5，`23-class-magic.md` § 23.1）
- [x] S5 移除職業技能書與職業任務
- [ ] S6 星盤全面改版（草案待審：`56a-star-chart-1.0.0-draft.md`；平衡調校頁 `client/demo/star-balance.html`）
  - [x] I1 文件：56a § 1／§ 9／§ 10（職業池舊資料不處理）、56 § 56.1／§ 56.7（Lv10）、S3
  - [x] I2a 盤面邏輯：配點判定、路徑、退點、加成合計改讀使用中盤面（`activeStarBoard`／`setActiveStarBoard`）；`buildStarBoardV2`；戰士小盤三條線、雙持線往下接雙刃之星與盾鋒之星；技能延伸文字同步 56a § 5＋測試
  - [ ] I2b 遊戲改用 `buildStarBoardV2`：server 配點判定、Wiki、後台檢視、遺產盤面不受影響；56a § 4 併入 56 § 56.2～§ 56.6
  - [ ] I3 星盤效果：武器專精、條件傷害、新命星（必中、必爆、永不爆擊、元素超載、雙刃、盾鋒）；數值先模擬提案、使用者確認
  - [ ] I4 技能延伸：分支節點改寫技能（`abilitySkill.ts`）、原支／分支互斥併入配點判定、戰士三條線；數值先模擬提案、使用者確認；56a § 5 併入 56
  - [ ] I5 隨機技能：選池、鐵匠鋪指定、結晶移除職業池，共通池新增 5 種；閃避反擊限近戰武器；07 § 7S.5～§ 7S.8、23 § 23.7 同步
  - [ ] I6 星盤介面：demo `client/demo/star-window-v2.html`（A 分頁／B 彈出職業盤）待使用者選定後改遊戲星盤視窗；加成合計已加「效果」（機制型效果文字）
  - [ ] I7 平衡重測：Lv50～60 法系 Boss TTK、多怪場景怒氣、六職業死神；完成後刪除 56a
- [x] S7 單手法杖全職業可用；臂甲開放妖精、限搭雙刀

### 離線金幣開關

定案規格：`04-character.md` § 4.12「開關」

- [x] F1 文件：04 § 4.12、14 § 14.2、15 § 15.1、43 § 4.0、52 § 52.1／§ 52.2、INDEX
- [x] F2 `OFFLINE_GOLD_ENABLED`＋`settleOfflineGold` 關閉時不寄信＋測試
- [x] F3 Wiki 開始頁隨開關＋測試；0.9.8 patchNotes 刪離線金幣、信箱改只寫道具
- [ ] F4 使用者確認後刪除本節
