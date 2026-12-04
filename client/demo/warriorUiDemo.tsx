/**
 * 戰士介面提案（`warrior-ui.html`）：怒氣條、快捷列、技能說明、建角、印記師詞綴池、無效的 MP 詞綴。
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GameIcon } from '../src/components/GameIcon';
import { CLASS_NAMES_ZH, type ClassName } from '../src/models/character';
import { CLASS_SKILLS } from '../src/models/classSkills';
import { getSkillDisplayIcon } from '../src/models/iconMap';
import { AFFIX_DEFINITIONS, MP_AFFIX_TYPES, WARRIOR_AFFIX_TYPES, getAffixPoolForSlot } from '../src/models/affix';
import { RAGE_MAX } from '../src/models/rage';
import { CLASS_GUIDE } from '../src/wiki/data/classGuide';
import type { Skill } from '../src/models/skill';

const skill = (id: string): Skill => ({ ...CLASS_SKILLS.find(s => s.id === id)!.skill, lastUsedAt: 0 });
const CREATE_ORDER: ClassName[] = ['knight', 'elf', 'elementalist', 'priest', 'thief', 'warrior'];

function Bars({ resource }: { resource: 'mp' | 'rage' }) {
  return (
    <div className="status-panel">
      <div className="char-header">
        <span className="char-name">{resource === 'mp' ? '騎士範例' : '戰士範例'}</span>
        <span className="char-class">{resource === 'mp' ? '騎士' : '戰士'}</span>
        <span className="char-level">Lv.40</span>
      </div>
      <div className="bars">
        <div className="bar hp-bar"><div className="bar-fill" style={{ width: '80%' }} /><span>HP 812/1015</span></div>
        {resource === 'mp'
          ? <div className="bar mp-bar"><div className="bar-fill" style={{ width: '60%' }} /><span>MP 132/220</span></div>
          : <div className="bar rage-bar"><div className="bar-fill" style={{ width: `${72 / (RAGE_MAX + 12) * 100}%` }} /><span>怒氣 72/{RAGE_MAX + 12}</span></div>}
        <div className="bar exp-bar"><div className="bar-fill" style={{ width: '35%' }} /><span>EXP 3500/10000</span></div>
      </div>
    </div>
  );
}

function Slot({ id, reason }: { id: string; reason?: string }) {
  return (
    <div>
      <div className={`quick-slot${reason ? ' blocked' : ''}`} aria-disabled={reason ? 'true' : undefined} title={reason}>
        <GameIcon name={getSkillDisplayIcon(skill(id))} size={30} />
      </div>
      <div className="demo-slot-reason">{reason ?? '可施放'}</div>
    </div>
  );
}

/** 技能說明「消耗」列：戰士顯示怒氣，取代「MP: 0」 */
function costText(s: Skill): string {
  if (s.rageCostAll) return `全部（至少 ${s.rageMin}）`;
  const parts = [s.rageCost ? `${s.rageCost}` : '0'];
  if (s.rageGain) parts.push(s.type === 'attack' ? `命中獲得 ${s.rageGain}` : `獲得 ${s.rageGain}`);
  return parts.join('，');
}

function Tooltip({ id }: { id: string }) {
  const s = skill(id);
  return (
    <div className="demo-tooltip">
      <b>{s.name}</b><br />
      {s.power > 0 && <><span className="demo-k">威力：</span>{s.power} ＋ 物理{s.channelTicks ? '（每下）' : ''}<br /></>}
      {s.channelTicks && <><span className="demo-k">引導：</span>{s.channelTicks} 下、每 {(s.channelIntervalMs ?? 0) / 1000} 秒一下，期間不能普攻與施放其他技能<br /></>}
      {s.buffEffect && <><span className="demo-k">效果：</span>{s.buffEffect}<br /></>}
      <span className="demo-k">怒氣：</span>{costText(s)}<br />
      <span className="demo-k">冷卻：</span>{s.cooldown / 1000}s
    </div>
  );
}

function Pool({ cls }: { cls: ClassName }) {
  const types = new Set(getAffixPoolForSlot('helmChest', cls).map(d => d.type));
  const shown = AFFIX_DEFINITIONS.filter(d => types.has(d.type) || (cls === 'warrior' && MP_AFFIX_TYPES.includes(d.type) && d.type in { max_mp: 1, on_hit_mp: 1, mp_regen: 1 }));
  return (
    <div className="demo-pool">
      {shown.map(d => {
        const removed = !types.has(d.type);
        const cls2 = WARRIOR_AFFIX_TYPES.includes(d.type) ? ' is-warrior' : removed ? ' is-removed' : '';
        return <span key={d.type} className={`demo-chip${cls2}`}>{d.name}</span>;
      })}
    </div>
  );
}

function Demo() {
  return (
    <>
      <h2 className="demo-h">1. 狀態列：怒氣條取代 MP 條</h2>
      <p className="demo-note">怒氣條用暗紅轉橘的顏色（新 token <code>--rage-bar</code>），跟 HP 的紅、EXP 的橘分開；上限含詞綴「怒氣上限」（範例 +12）。</p>
      <div className="demo-row">
        <div className="demo-col"><div className="demo-label">騎士（現狀）</div><Bars resource="mp" /></div>
        <div className="demo-col"><div className="demo-label">戰士</div><Bars resource="rage" /></div>
      </div>

      <h2 className="demo-h">2. 快捷列：怒氣不足時變灰</h2>
      <p className="demo-note">沿用現有的「不可用」樣式；滑鼠移上顯示原因（「怒氣不足」與「MP 不足」同一套）。範例：目前怒氣 25。</p>
      <div className="demo-slots">
        <Slot id="rage-strike" />
        <Slot id="whirlwind" reason="怒氣不足" />
        <Slot id="berserk" reason="怒氣不足" />
        <Slot id="battle-shout" />
      </div>

      <h2 className="demo-h">3. 技能說明：「MP」列改成「怒氣」</h2>
      <p className="demo-note">消耗、獲得、消耗全部分開寫；旋風斬多一列引導說明。</p>
      <div className="demo-row">
        {['battle-shout', 'rage-strike', 'whirlwind', 'berserk'].map(id => <div key={id} className="demo-col"><Tooltip id={id} /></div>)}
      </div>

      <h2 className="demo-h">4. 建角：新增戰士</h2>
      <div className="demo-classes">
        {CREATE_ORDER.map(c => (
          <div key={c} className={`demo-class${c === 'warrior' ? ' is-new' : ''}`}>
            {CLASS_NAMES_ZH[c]}<small>{CLASS_GUIDE[c].role}</small><small>主屬性：{CLASS_GUIDE[c].main}</small>
          </div>
        ))}
      </div>

      <h2 className="demo-h">5. 印記師：詞綴池依角色職業（頭盔／胸甲為例）</h2>
      <p className="demo-note">戰士的池去掉 MP 類（刪除線）、多出戰士專屬詞綴（金色）；其他職業不顯示戰士專屬詞綴。</p>
      <div className="demo-row">
        <div className="demo-col"><div className="demo-label">騎士</div><Pool cls="knight" /></div>
        <div className="demo-col"><div className="demo-label">戰士</div><Pool cls="warrior" /></div>
      </div>

      <h2 className="demo-h">6. 裝備說明：對戰士無效的 MP 詞綴顯示灰色</h2>
      <p className="demo-note">經交易取得、帶 MP 類詞綴的裝備仍可裝備；該行灰色並標「戰士無效」。戰士專屬詞綴在其他職業身上同樣處理。</p>
      <div className="demo-tooltip demo-affix">
        <b>天龍頭盔+9</b><br />
        防禦力 +8.4% (T7)<br />
        <span className="is-void">最大 MP +84 (T7)（戰士無效）</span><br />
        補藥效果 +16.8% (T7)<br />
        減少怒氣消耗 +16.8% (T7)
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
