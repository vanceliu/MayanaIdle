import { useTalentStore, uninstalledSlots } from '../stores/talentStore';
import { useGameStore } from '../stores/gameStore';
import { FUSE_INPUT_COUNT, type TalentSlotTier } from '../models/talent';

/**
 * 天賦合成分頁（`51-auto-talent.md` § 51.5.2、§ 51.10）。
 *
 * **這是系統唯一的合成。** 條件與動作一律內建（§ 51.4.1），
 * 沒有升級、定向兌換或降階 —— 那三條路徑隨鑲材一併廢除。
 *
 * 不需要 NPC、不限地點、不收金幣，且**必定成功**：純換算、產物確定。
 */
export function TalentFusion() {
  const records = useTalentStore(s => s.records);
  const fuseSlots = useTalentStore(s => s.fuseSlots);
  const templates = useGameStore(s => s.scriptTemplates);
  // 合成只吃每份配置都沒安裝的（§ 51.5.2）
  const spare = uninstalledSlots(records, templates.map(t => t.id));

  return (
    <div className="talent-fusion">
      <section className="fusion-section">
        <h4 className="fusion-heading">
          天賦格
          <span className="fusion-sub">低階 ×2 → 高階 ×1・必定成功</span>
        </h4>
        <div className="fusion-slot-grid">
          {([1, 2, 3] as TalentSlotTier[]).map(tier => {
            const count = spare.filter(s => s.tier === tier).length;
            const can = count >= FUSE_INPUT_COUNT;
            return (
              <div key={tier} className={`fusion-slot-card${can ? '' : ' is-short'}`}>
                <div className="fusion-slot-line">
                  <span className="fusion-chip">T{tier}</span>
                  <span className="fusion-count">×{count}</span>
                  <span className="fusion-arrow">→</span>
                  <span className="fusion-chip is-out">T{tier + 1}</span>
                </div>
                <button className="fusion-go" disabled={!can} onClick={() => fuseSlots(tier)}>
                  合成
                </button>
              </div>
            );
          })}
        </div>
        <p className="fusion-note">
          只使用每份天賦配置都沒安裝的天賦格。
        </p>
      </section>
    </div>
  );
}
