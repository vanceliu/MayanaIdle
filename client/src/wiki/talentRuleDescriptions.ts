import { COMBAT_CONDITION_HINTS, DEFAULT_NEAR_SELF_RADIUS, FOLLOW_LEADER_STOP_DISTANCE, SCRIPT_DEBUFF_LABELS, TARGET_CONDITION_TYPES, FIELD_CONDITION_TYPES } from '../models/scriptEngine';
import type { TalentRuleDef } from '../models/talent';

/**
 * 條件與動作的功能說明（`43-wiki-system.md` § 4.12）。鍵是 `ruleId`。
 */

/** 隊伍條件（§ 51.4.5）：戰鬥與常駐同一份說明 */
const PARTY_CONDITION_DESC: Record<string, string> = {
  party_target_hp_below: '同地圖存活隊友中，任一位的當前目標 HP 百分比低於指定值（不含自己的目標）。沒有隊伍時不成立',
  party_target_hp_above: '同地圖存活隊友中，任一位的當前目標 HP 百分比高於指定值（不含自己的目標）。沒有隊伍時不成立',
  leader_distance_gt: '與隊長的距離超過指定格數。自己是隊長、沒有隊伍、隊長不在同一張地圖或已死亡時不成立',
};

const FOLLOW_LEADER_DESC = `走回隊長 ${FOLLOW_LEADER_STOP_DISTANCE} 格內，到了才恢復一般打怪。純跟隨：途中不出手；邊走邊打：射程內有怪就打，但不追怪、不偏離路線。隊長離開地圖或死亡時停止`;

export const COMBAT_CONDITION_DESC: Record<string, string> = {
  ...PARTY_CONDITION_DESC,
  field_has_race: '場上有活著的怪符合指定種族或元素',
  field_avg_hp_below: '場上所有活著的怪，HP 百分比的平均值',
  buff_not_active: '指定 buff 效果不存在或已過期。可選 buff 技能或藥水（增益藥水、加速藥水）',
  speed_not_active: '沒有任何加速效果（藥水與加速術互斥，共用同一格）',
  debuff_active: '身上有指定狀態異常',
  always: '無條件觸發',
  monster_count_gte: COMBAT_CONDITION_HINTS.monster_count_gte!,
  monsters_near_self_gte: `${COMBAT_CONDITION_HINTS.monsters_near_self_gte!}（未指定時 ${DEFAULT_NEAR_SELF_RADIUS} 格）`,
  aoe_hit_count_gte: COMBAT_CONDITION_HINTS.aoe_hit_count_gte!,
  monster_hp_below: '當前目標的 HP 百分比。未選定目標時看距離最近的一隻',
  monster_hp_above: '當前目標的 HP 百分比。未選定目標時看距離最近的一隻',
  mp_above: '角色 MP 百分比',
  mp_below: '角色 MP 百分比',
  rage_above: '戰士的怒氣點數（上限含詞綴）；其他職業視為 0',
  rage_below: '戰士的怒氣點數（上限含詞綴）；其他職業視為 0',
  skill_ready: '指定攻擊技能冷卻完成、MP（戰士為怒氣）足夠、武器符合需求',
  hp_below: '自身 HP 百分比',
  hp_above: '自身 HP 百分比',
  weapon_type_is: '手持武器的類型。換武器時不必重寫整份配置',
  area_dwell_gte: '在本區停留的分鐘數。怪物隨停留時間增加，這是「該撤了」的判斷依據',
  weight_over: '負重百分比。超重無法攻擊或施法',
  self_shielded: '身上有無敵效果，或護盾還有剩餘吸收量',
  ability_meter: '飾品隨機技能的堅毅或平靜數值（0~100）；沒帶該技能時視為 0',
  current_area_is: '目前所在的區域或地區',
  target_distance: '與當前目標的距離（格）。遠程職業拉開距離的依據',
  target_attack_type: '近戰／遠程物理／遠程魔法',
  target_race: '一般／不死／惡魔／龍',
  target_element: '火／冰／風／地／光／闇／無',
  target_size: '小怪／大怪。武器對兩者的基礎傷害不同',
  target_is_boss: '當前目標是不是 Boss（不含獨特魔物）',
  target_is_unique: '當前目標是不是獨特魔物',
  target_defense: '當前目標的防禦力',
  target_level_diff: '目標等級減去自身等級。正數＝目標比較高',
  target_range_gt: '當前目標的攻擊射程（格）',
  hp_dropped_recently: '指定秒數內 HP 掉了幾個百分點。用來偵測爆發傷害',
  target_has_debuff: '當前目標身上有指定的 debuff（依 tag 比對）',
  target_lacks_debuff: '當前目標身上沒有指定的 debuff。避免 DoT 與控場技重複覆蓋',
  target_has_affix: '當前目標帶有指定的強化詞綴',
  target_lacks_affix: '當前目標沒有指定的強化詞綴',
  target_cc_immune: '當前目標處於控場免疫窗內。這時放控場技是純浪費 MP',
  target_shielded: '當前目標有無敵效果或還有護盾量',
  target_casting: '當前目標正在讀條施法。詠唱不可打斷，走出射程或擋住視線才會中止',
};

export const COMBAT_ACTION_DESC: Record<string, string> = {
  skill: '對當前目標施放攻擊技能。取代該次普通攻擊，不是額外動作',
  normal_attack: '物理攻擊當前目標',
  wait: '這次攻擊機會跳過，角色原地等待',
  skill_class_only: '只放該職業的職業魔法，不含基礎魔法',
  switch_target_lowest_hp: '改打場上血量百分比最低的一隻。補刀用。消耗這次出手機會',
  switch_target_highest_hp: '改打血量百分比最高的一隻。消耗這次出手機會',
  switch_target_farthest: '改打距離最遠的一隻。消耗這次出手機會',
  switch_target_by_kind: '改打指定種族或元素的一隻，同類取最近的。消耗這次出手機會',
  switch_target_by_debuff: '改打帶著（或沒有）指定 debuff 的一隻。消耗這次出手機會',
  switch_target_by_affix: '改打帶著（或沒有）指定強化詞綴的一隻。消耗這次出手機會',
  lock_target: '釘住當前目標，牠死掉、離場或走不到之前不再改挑最近的。消耗這次出手機會',
  keep_distance: '退到指定距離外。留空時退到武器射程邊緣',
  close_in: '貼近目標到指定距離',
  follow_leader: FOLLOW_LEADER_DESC,
};

/** 常駐的目標條件（§ 51.4.6）：只看交戰中的當前目標，不取最近的一隻 */
const NO_TARGET_NOTE = '。沒有交戰中的當前目標時不成立';

export const PERSISTENT_CONDITION_DESC: Record<string, string> = {
  ...Object.fromEntries(TARGET_CONDITION_TYPES.map(t => [t, COMBAT_CONDITION_DESC[t] + NO_TARGET_NOTE])),
  ...Object.fromEntries(FIELD_CONDITION_TYPES.map(t => [t, COMBAT_CONDITION_DESC[t]])),
  monster_hp_below: `當前目標的 HP 百分比${NO_TARGET_NOTE}`,
  monster_hp_above: `當前目標的 HP 百分比${NO_TARGET_NOTE}`,
  always: '無條件觸發',
  hp_below: '自身 HP 百分比',
  hp_above: '自身 HP 百分比',
  mp_below: '自身 MP 百分比',
  mp_above: '自身 MP 百分比',
  rage_below: '自身怒氣點數（戰士）',
  rage_above: '自身怒氣點數（戰士）',
  buff_not_active: '指定 buff 效果不存在或已過期。可選 buff 技能或藥水（增益藥水、加速藥水）',
  speed_not_active: '沒有任何加速效果（藥水與加速術互斥，共用同一格）',
  skill_ready: '指定技能冷卻完成且 MP（戰士為怒氣）足夠',
  debuff_active: `身上有指定狀態：${Object.values(SCRIPT_DEBUFF_LABELS).join('／')}。暈眩不列入，暈眩中無法使用任何道具`,
  monsters_near_self_gte: COMBAT_CONDITION_DESC.monsters_near_self_gte,
  weapon_type_is: '手持武器的類型',
  area_dwell_gte: '在本區停留的分鐘數',
  weight_over: '負重百分比。超重無法攻擊或施法',
  self_shielded: '身上有無敵效果，或護盾還有剩餘吸收量',
  ability_meter: '飾品隨機技能的堅毅或平靜數值（0~100）；沒帶該技能時視為 0',
  current_area_is: '目前所在的區域或地區',
  item_count_below: '指定道具的持有量。藥水快見底時可改用低階的',
  buff_remaining_below: '指定 buff 的剩餘秒數，可選 buff 技能或藥水。用來提前續，而不是等它掉光',
  potion_cooldown_ready: '指定藥水的冷卻已經走完',
  party_hp_below: '同地圖存活隊友中，至少 N 位 HP 低於指定百分比（不含自己）。沒有隊伍時不成立',
  ...PARTY_CONDITION_DESC,
  hp_dropped_recently: '指定秒數內 HP 掉了幾個百分點。用來偵測爆發傷害',
};

export const PERSISTENT_ACTION_DESC: Record<string, string> = {
  keep_distance: '退到指定距離外。留空時退到武器射程邊緣',
  close_in: '貼近目標到指定距離',
  follow_leader: FOLLOW_LEADER_DESC,
  use_town_scroll: '使用背包裡的回城卷軸傳送回城鎮，辦完事會被送回掛機點',
  use_consumable: '使用指定的消耗品。依道具種類走各自的使用路徑',
  refill_to_percent: '每次判定喝一瓶，直到 HP 達到指定百分比。受藥水冷卻限制',
  refill_all_buffs: '依序檢查最多三個 buff，放出第一個還沒生效的',
  potion: '紅／橙／白，受各自的藥水冷卻限制',
  speed_potion: '綠色／強化綠色藥水',
  buff_skill: '施放輔助型技能（魔法盔甲、祝福武器等）',
  heal_skill: '施放回復型技能。HP 全滿時不會觸發',
  cure_item: '解毒藥水／止血繃帶／淨化藥水。沒有對應狀態時不會使用',
};

export const VILLAGE_CONDITION_DESC: Record<string, string> = {
  current_area_is: '目前所在的區域或地區',
  always: '無條件觸發',
  bag_slots_used_gte: '背包已用格數（含裝備佔格）',
  item_count_below: '指定道具的持有量',
  gold_below: '身上金幣（實際金額）',
  gold_above: '身上金幣（實際金額）',
  in_town: '角色現在站在城鎮還是野外',
  bag_free_slots_lte: '背包剩餘格數。取東西前該看的是剩餘，不是已用',
  has_hunt_location: '有沒有可以走回去的地點。每次進入野外都會更新，只在城鎮待過的新角色沒有',
  weight_over: '負重百分比。快滿了就是該回村的時候',
  warehouse_gold_gte: '帳號倉庫的金幣餘額',
  warehouse_item_gte: '倉庫裡指定道具的存量',
};

export const VILLAGE_ACTION_DESC: Record<string, string> = {
  return_town: '消耗回城卷軸。只有在野外才成立，辦完事會被送回掛機點',
  use_inn: '恢復 HP／MP 並解除異常狀態。HP／MP 全滿又沒有異常狀態時不會觸發',
  sell_materials: '依顏色等級批量販售，可選擇保留進得了配方的素材',
  sell_equipment: '依顏色等級批量販售，可設保留條件',
  buy_item: '補到目標數量。買不起就只買買得起的量',
  deposit_materials: '依顏色等級存進帳號或個人倉庫',
  deposit_equipment: '把命中篩選條件的裝備存進倉庫。沒設條件就不存',
  deposit_items: '指定道具存進帳號或個人倉庫，身上留下設定的數量。最多 3 組',
  dismantle_equipment: '在城鎮把 Tier 門檻以下的裝備拆成材料與技能結晶。可設保留條件，掉落品與製作品要另外開啟',
  discard_equipment: '把 Tier 門檻以下的裝備直接丟掉，無法復原。可選賣不掉的、賣得掉的或都丟，可設保留條件；野外也會執行',
  withdraw_item: '從倉庫補到目標數量，受倉庫存量與背包格數限制',
  deposit_gold: '身上留下指定金額，其餘存進帳號倉庫',
  withdraw_gold: '從帳號倉庫領到目標金額',
  return_to_hunt: '回到最後待過的野外地點。只有被自動回城帶進城時才會觸發，玩家自己走回城鎮不會被傳走。需要通行卷軸的區域一樣要有卷軸',
};

/**
 * 只列**真的選得到的**（§ 51.4.3.2）。
 *
 * 標籤表是判定引擎的，裡面有不存在對應定義的項目 —— 例如「永遠」：
 * 天賦系統的條件槽留空就是永遠（§ 51.3.1），不需要也沒有這一筆。
 * 沒接上引擎的（`blocked`）同樣不列，它們現在選不到。
 */

/** 依 `ruleId` 查說明。三種類型的鍵不重疊，合起來查即可 */
const ALL_DESC: Record<string, string> = {
  ...COMBAT_CONDITION_DESC,
  ...COMBAT_ACTION_DESC,
  ...PERSISTENT_CONDITION_DESC,
  ...PERSISTENT_ACTION_DESC,
  ...VILLAGE_CONDITION_DESC,
  ...VILLAGE_ACTION_DESC,
};

/** 尚未接上判定引擎的說明（`talentSeeds.ts` 的 `PENDING_RULE_LABELS`） */
const PENDING_DESC: Record<string, string> = {
  can_kill_target: '本招的預期傷害足以擊殺當前目標',
  can_kill_count_gte: '本招的預期傷害足以擊殺 N 隻以上',
  switch_target_summoner: '把目標切到召喚出這批小怪的本體',
};

export function ruleDescription(def: TalentRuleDef): string {
  return ALL_DESC[def.ruleId] ?? PENDING_DESC[def.ruleId] ?? '';
}
