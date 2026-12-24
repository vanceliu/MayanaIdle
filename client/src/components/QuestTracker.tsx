import { useEffect } from 'react';
import { useGameStore } from '../stores/gameStore';
import { usePanelWindowStore, panelButtonA11y } from '../stores/panelWindowStore';
import { useIsMobile } from '../hooks/useViewport';
import { PanelDockFace } from './PanelDockFace';
import { getAreaDisplayName } from '../wiki/hooks/useWikiData';
import type { CraftQuest } from '../models/craftQuest';
import { evaluateCraftRequirements, getCraftQuestKind, getCraftSources, isRecipeCraftable } from '../systems/craftQuestSystem';
import { UNIQUE_CRAFTED_GEAR_SUFFIX } from '../models/equipment';
import { useEquipmentTemplates } from '../hooks/useEquipmentTemplates';
import { getItemById } from '../models/items';
import type { AdventurerQuest } from '../models/adventurerQuest';
import { isDeliverQuestType } from '../models/adventurerQuest';
import { isDeliverQuestSatisfied } from '../systems/adventurerQuestSystem';
import type { BagItem } from '../models/bagItem';
import { getBagItemAmount } from '../models/bagItem';
import { getBountyAreaName } from '../models/bounty';
import { usePartyStore } from '../stores/partyStore';
import { useEventTrackerStore } from '../stores/eventTrackerStore';
import { useEventTrackerVisible, useSeasonalEvent } from '../hooks/useSeasonalEvent';
import { EQUIPMENT_TIER_COLORS } from '../models/equipmentTier';
import type { EventDailyTarget, SeasonalEventDef } from '../models/seasonalEvent';
import { EventCurrencyIcon } from './town/SeasonalEventTab';

/**
 * 任務追蹤（§ 36.10.3）
 *
 * 按鈕位於底部 `PanelDock`，與其他面板按鈕並列（額外帶任務數量 badge）；
 * 點擊後開啟可拖曳的半透明浮動視窗，預設落在 stage 右上角。
 */
export function QuestTrackerButton() {
  const character = useGameStore(s => s.character);
  const adventurerQuests = useGameStore(s => s.adventurerQuests);
  const craftQuests = useGameStore(s => s.craftQuests);
  const bountyContracts = useGameStore(s => s.bountyContracts);
  const isOpen = usePanelWindowStore(s => s.open.quest);
  const toggle = usePanelWindowStore(s => s.toggle);
  const isMobile = useIsMobile();
  const { event } = useSeasonalEvent();
  const eventVisible = useEventTrackerVisible(event);

  if (!character) return null;

  const totalQuests = adventurerQuests.length + craftQuests.length + bountyContracts.length + (eventVisible ? 1 : 0);

  return (
    <button
      className={`panel-dock-btn quest-tracker-btn ${isOpen ? 'active' : ''}`}
      aria-pressed={isOpen}
      onClick={() => toggle('quest', isMobile)}
      {...panelButtonA11y('quest')}
    >
      {/* 圖示與文字兩者都畫，由 CSS 決定顯示哪一個（`47-mobile.md`） */}
      <PanelDockFace panelKey="quest" />
      {totalQuests > 0 && (
        <span className="quest-count-badge">{totalQuests}</span>
      )}
    </button>
  );
}

/**
 * 製作任務的單張卡片（§ 36.13.4）
 *
 * 需求沒有累積進度，每次 render 都由當下的背包、倉庫與金幣重算 ——
 * 賣掉素材、前置裝備或花掉金幣，「可製作」就會即時消失。
 */
function CraftQuestItem({ quest }: { quest: CraftQuest }) {
  const bagItems = useGameStore(s => s.bagItems);
  const inventory = useGameStore(s => s.inventory);
  const personalStoredMaterials = useGameStore(s => s.personalStoredMaterials);
  const personalStoredEquipment = useGameStore(s => s.personalStoredEquipment);
  const storedMaterials = useGameStore(s => s.storedMaterials);
  const storedEquipment = useGameStore(s => s.storedEquipment);
  const gold = useGameStore(s => s.character?.gold ?? 0);
  const abandonCraftQuest = useGameStore(s => s.abandonCraftQuest);
  const templates = useEquipmentTemplates();

  // 裝備名稱一律由 id 反查 seed，不在任務資料內固化（§ 99.1 第 3 條）
  const kind = getCraftQuestKind(quest);
  const found = templates.find(t => t.id === quest.templateId);
  const recipe = found && isRecipeCraftable(found, kind) ? found : undefined;
  // 配方已不存在：模板載入後移除這筆追蹤（`36-quest-system.md` § 36.13.5）
  const stale = templates.length > 0 && !recipe;
  useEffect(() => {
    if (stale) abandonCraftQuest(quest.id);
  }, [stale, abandonCraftQuest, quest.id]);
  if (!recipe) return null;

  const sources = getCraftSources({
    bagItems, inventory, personalStoredMaterials, personalStoredEquipment, storedMaterials, storedEquipment,
  });
  const status = evaluateCraftRequirements(recipe, sources, gold, kind);
  const prereqName = status.prerequisite
    ? templates.find(t => t.id === status.prerequisite!.templateId)?.name ?? `#${status.prerequisite.templateId}`
    : null;

  return (
    <div className={`quest-tracker-item ${status.ready ? 'completable' : ''}`}>
      <div className="tracker-title">
        <span className="tracker-source">[製作]</span>
        {recipe.name}{kind === 'unique' ? UNIQUE_CRAFTED_GEAR_SUFFIX : ''}
      </div>
      <div className="tracker-craft-reqs">
        <span className={`tracker-craft-req ${status.gold.enough ? '' : 'lacking'}`}>
          金幣 <strong>{status.gold.have.toLocaleString()}/{status.gold.need.toLocaleString()}</strong>
        </span>
        {status.prerequisite && (
          <span className={`tracker-craft-req ${status.prerequisite.enough ? '' : 'lacking'}`}>
            {prereqName} <strong>{status.prerequisite.have}/{status.prerequisite.need}</strong>
          </span>
        )}
        {status.materials.map(mat => (
          <span key={mat.itemId} className={`tracker-craft-req ${mat.enough ? '' : 'lacking'}`}>
            {getItemById(mat.itemId)?.name ?? `#${mat.itemId}`} <strong>{mat.have}/{mat.need}</strong>
          </span>
        ))}
      </div>
      <div className="tracker-actions">
        {status.ready && <span className="quest-highlight">可製作</span>}
        {/* § 36.13.5：取消製作任務無代價 */}
        <button className="btn-danger tracker-cancel" onClick={() => abandonCraftQuest(quest.id)}>
          取消
        </button>
      </div>
    </div>
  );
}

/** 交付型看背包、其餘看累積進度（§ 36.11） */
function isAdventurerQuestDone(quest: AdventurerQuest, bagItems: BagItem[]): boolean {
  return isDeliverQuestType(quest.type)
    ? isDeliverQuestSatisfied(quest, bagItems)
    : quest.status === 'completable';
}

function AdventurerQuestProgress({ quest, bagItems }: { quest: AdventurerQuest; bagItems: BagItem[] }) {
  if (isDeliverQuestType(quest.type) && quest.targetItemId != null) {
    const have = getBagItemAmount(bagItems, quest.targetItemId);
    const name = getItemById(quest.targetItemId)?.name ?? '未知道具';
    return (
      <>
        {name}：<strong className={have >= quest.targetCount ? '' : 'lacking'}>
          {have}/{quest.targetCount}
        </strong>
      </>
    );
  }
  if (quest.type === 'multierrand' && quest.subTargets) {
    return (
      <>
        {quest.subTargets.map(sub => (
          <span key={sub.monster} className="quest-subtarget">
            {sub.monster} <strong>{sub.currentCount}/{sub.targetCount}</strong>
          </span>
        ))}
      </>
    );
  }
  return <>進度：<strong>{quest.currentCount}/{quest.targetCount}</strong></>;
}

/** 季節活動列（`58-seasonal-event.md` § 58.6）：今日目標與各階貨幣持有數 */
function SeasonalEventItem({ event, targets, bagItems }: { event: SeasonalEventDef; targets: EventDailyTarget[]; bagItems: BagItem[] }) {
  const characterId = useGameStore(s => s.character?.id);
  const setHidden = useEventTrackerStore(s => s.setHidden);
  return (
    <div className="quest-tracker-item">
      <div className="tracker-title">
        <span className="tracker-source">[活動]</span>
        {event.name}
      </div>
      {targets.map(t => (
        <div key={`${t.tier}-${t.areaId}`} className="event-tracker-target">
          <span style={{ color: EQUIPMENT_TIER_COLORS[t.tier] }}>T{t.tier}</span> {getAreaDisplayName(t.areaId)}：{t.monsters.join('、')}
        </div>
      ))}
      <div className="event-tracker-socks">
        {[...new Set(targets.map(t => t.currencyItemId))].map(id => (
          <span key={id} className="event-sock">
            <EventCurrencyIcon itemId={id} size={14} />{getBagItemAmount(bagItems, id)}
          </span>
        ))}
      </div>
      {characterId != null && (
        <div className="tracker-actions">
          <button className="btn-danger tracker-cancel" onClick={() => setHidden(event.id, characterId, true)}>取消追蹤</button>
        </div>
      )}
    </div>
  );
}

/** 任務內容（由 `PanelWindows` 包在 FloatingWindow 內渲染） */
export function QuestTrackerContent() {
  const character = useGameStore(s => s.character);
  const adventurerQuests = useGameStore(s => s.adventurerQuests);
  const craftQuests = useGameStore(s => s.craftQuests);
  const bountyContracts = useGameStore(s => s.bountyContracts);
  const abandonAdventurerQuest = useGameStore(s => s.abandonAdventurerQuest);
  const abandonBounty = useGameStore(s => s.abandonBounty);
  const bagItems = useGameStore(s => s.bagItems);
  const bountyPaused = usePartyStore(s => s.party !== null);
  const { event, targets } = useSeasonalEvent();
  const eventVisible = useEventTrackerVisible(event);

  if (!character) return null;

  const totalQuests = adventurerQuests.length + craftQuests.length + bountyContracts.length + (eventVisible ? 1 : 0);

  return (
    <div className="quest-tracker-content">
      {totalQuests === 0 && (
        <p className="empty-text">目前無進行中的任務</p>
      )}

      {adventurerQuests.map(quest => (
        <div key={quest.id} className={`quest-tracker-item ${isAdventurerQuestDone(quest, bagItems) ? 'completable' : ''}`}>
          <div className="tracker-title">
            <span className="tracker-source">[冒險]</span>
            {quest.title}
          </div>
          {/* 交付型不看區域，寫了會被讀成必須去那裡（§ 36.10.2） */}
          {!isDeliverQuestType(quest.type) && (
            <div className="tracker-area">
              {getAreaDisplayName(quest.targetArea)}
              {quest.targetMonster && ` — ${quest.targetMonster}`}
            </div>
          )}
          <div className="tracker-progress">
            <AdventurerQuestProgress quest={quest} bagItems={bagItems} />
            {isAdventurerQuestDone(quest, bagItems) && <span className="quest-highlight"> — 可交付</span>}
          </div>
          <div className="tracker-actions">
            {/* § 36.10.3：追蹤視窗直接退出，代價與冒險者工會面板相同（扣等量貢獻） */}
            <button
              className="btn-danger tracker-cancel"
              onClick={() => abandonAdventurerQuest(quest.id)}
            >
              退出（-{quest.contributionPoints} 貢獻）
            </button>
          </div>
        </div>
      ))}

      {craftQuests.map(quest => (
        <CraftQuestItem key={quest.id} quest={quest} />
      ))}

      {/* 懸賞契約（`53-bounty-contract.md` § 53.7）：放棄不退款 */}
      {bountyContracts.map(contract => (
        <div key={contract.id} className="quest-tracker-item">
          <div className="tracker-title">
            <span className="tracker-source">[懸賞]</span>
            {contract.monsterName}
            {contract.takeBetter && <span className="bounty-addon-tag">掉兩次取較好</span>}
            {bountyPaused && <span className="bounty-paused-tag">暫停</span>}
          </div>
          <div className="tracker-area">{contract.kind === 'boss' ? 'BOSS' : getBountyAreaName(contract.areaId)}</div>
          <div className="tracker-progress">擊殺：<strong>{contract.kills}/{contract.targetKills}</strong></div>
          <div className="tracker-actions">
            <button className="btn-danger tracker-cancel" onClick={() => abandonBounty(contract.id)}>放棄</button>
          </div>
        </div>
      ))}

      {eventVisible && event && <SeasonalEventItem event={event} targets={targets} bagItems={bagItems} />}
    </div>
  );
}
