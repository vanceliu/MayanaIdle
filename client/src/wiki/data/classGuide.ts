import type { ClassName } from '../../models/character';
import { CLASS_SKILLS } from '../../models/classSkills';
import { CLASS_BASE_DODGE, DUAL_STRIKE_CHANCE, DUAL_WIELD_ATTACK_SPEED_PERCENT } from '../../systems/combat';
import { MELEE_WEAPON_RANGE, WEAPON_RANGE } from '../../models/equipment';

/** Wiki 列職業的順序（職業頁、技能頁、屬性頁共用）；新增職業時加在這裡 */
export const WIKI_CLASS_ORDER: ClassName[] = ['knight', 'elf', 'thief', 'elementalist', 'priest', 'warrior'];

/** 職業定位（`04-character.md` § 4.4～§ 4.8）與主要屬性（`20-attributes.md` § 20.8） */
export const CLASS_GUIDE: Record<ClassName, { role: string; main: string }> = {
  knight: { role: '近戰、防禦型，可用盾，HP 高', main: '力量、體質' },
  elf: { role: '遠程輸出，用弓從遠處攻擊', main: '敏捷' },
  elementalist: { role: '魔法輸出，靠 MP，爆發強但較脆弱', main: '精神、智力' },
  priest: { role: '治療與輔助', main: '智力' },
  thief: { role: '近戰敏捷型，基礎迴避較高', main: '敏捷、力量' },
  warrior: { role: '近戰輸出，以怒氣施放職業魔法', main: '力量、體質' },
};

const skillOf = (id: string) => CLASS_SKILLS.find(s => s.id === id)!.skill;
const seconds = (ms: number) => `${ms / 1000} 秒`;
const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** 職業特性（`04-character.md` § 4.4～§ 4.8「特色」）；數值讀常數與技能定義 */
export function getClassTraits(cls: ClassName): string[] {
  switch (cls) {
    case 'knight': {
      const stun = skillOf('shield-bash').applyDebuff!;
      const bleed = skillOf('rend').applyDebuff!;
      return [
        `盾擊：左手裝備盾牌時暈眩 ${seconds(stun.shieldDuration!)}，否則 ${seconds(stun.duration!)}`,
        `裂傷斬：流血每秒 ${percent(bleed.dotDamagePercent!)} 物理傷害，手持雙手武器時 ${percent(bleed.twoHandedDotDamagePercent!)}`,
      ];
    }
    case 'elf':
      return [`弓的射程 ${WEAPON_RANGE.bow} 格（近戰武器 ${MELEE_WEAPON_RANGE} 格），能在怪物靠近前出手`];
    case 'thief':
      return [
        `基礎迴避 ${CLASS_BASE_DODGE.thief}%（其他職業 ${CLASS_BASE_DODGE.knight}%）`,
        `雙刀、鋼爪每次普攻 ${DUAL_STRIKE_CHANCE}% 機率打兩下，兩下各自判定命中與爆擊`,
      ];
    case 'priest': {
      const party = CLASS_SKILLS.filter(s => s.className === 'priest' && s.skill.party).map(s => s.name);
      return [`${party.join('、')}同時作用於同地圖的隊友`];
    }
    case 'elementalist':
      return [];
    case 'warrior':
      return [
        '沒有 MP，職業魔法消耗怒氣',
        '不能學基礎魔法',
        '取得的裝備抽到 MP 類詞綴或隨機技能「低魔回復」時重抽；另有戰士專屬詞綴（見詞綴頁）',
        `職業盤 Lv30 開放雙持：左手可再拿一把單手武器，普攻與物理技能左右手輪流出手（每次一把、傷害 100%），攻速 +${DUAL_WIELD_ATTACK_SPEED_PERCENT}%`,
        ...CLASS_SKILLS.filter(s => s.className === 'warrior' && s.skill.party)
          .map(s => `${s.name}同時作用於同地圖的隊友，隊友效果 ${Math.round((s.skill.partyScale ?? 1) * 100)}%`),
      ];
  }
}
