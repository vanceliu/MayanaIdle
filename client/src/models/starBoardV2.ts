/**
 * 星盤盤面（`56-star-chart.md` § 56.6）：共通盤六職業、依主屬性分區（力量／敏捷／智力各兩職業），職業技能線畫在各職業的小盤；兩盤共用同一份點數。
 * 整份盤面＝共通盤＋六職業小盤，職業小盤的根與共通盤起點同 id（`starChart.ts` 的 `STAR_NODES`）。
 * 條件型效果見 § 56.4，技能延伸見 § 56.5「技能延伸」。
 */
import type { Attributes } from './attributes';
import { ATTRIBUTE_NAMES_ZH } from './attributes';
import type { ClassName } from './character';
import { CLASS_SKILLS } from './classSkills';
import { skillLineEffect, type StarEffect, type StarFlag, type StarNode, type StarNodeKind } from './starNode';
import { STAR_COMMON_LAYOUT } from './starBoardLayout.generated';

type AttrKey = keyof Attributes;
type Board = { nodes: StarNode[]; edges: [string, string][] };

export type StarV2Class = ClassName;
/** 起點相鄰順序（順時針） */
export const STAR_V2_CLASSES: StarV2Class[] = ['warrior', 'thief', 'elf', 'elementalist', 'priest', 'knight'];
export const starV2StartId = (cls: StarV2Class): string => `${cls}-start`;
/** 星盤開放等級（同職業魔法第 1 級）；Lv N 共 N − 9 點（含起點），共通盤與職業小盤共用 */
export const STAR_V2_UNLOCK_LEVEL = 10;
export const starV2Points = (level: number): number => Math.max(0, level - STAR_V2_UNLOCK_LEVEL + 1);
const classIdOf = (cls: StarV2Class) => cls as ClassName;

/** 星點單一效果的數值（§ 56.6）；星座另列 */
export const STAR_POINT_VALUE = {
  attr: 1, hpPct: 1, mpPct: 1, defPct: 1, atkPct: 1, matkPct: 1, cdrPct: 1, hit: 1, evasion: 50,
  weapon: 2, conditional: 2, attackSpeedPct: 1, critPct: 1, critDmgPct: 3, element: 2, healPct: 2, shieldPct: 2,
} as const;
const V = STAR_POINT_VALUE;

const eff = (key: string, label: string, value: number, unit: StarEffect['unit'] = ''): StarEffect => ({ key, label, value, unit });
/** 機制型效果：只顯示文字 */
const rule = (key: string, text: string): StarEffect => ({ key, label: text, value: 0, unit: '', text });
const attr = (a: AttrKey, n: number = V.attr) => eff(`attr:${a}`, ATTRIBUTE_NAMES_ZH[a], n);
const hp = (n: number = V.hpPct) => eff('hpPct', '最大 HP', n, '%');
/** 最大 MP%／怒氣獲得% 合併節點：有 MP 的職業得最大 MP%，戰士得怒氣獲得%（`56-star-chart.md` § 56.4） */
const mp = (n: number = V.mpPct) => eff('mpPct', '最大 MP／怒氣獲得', n, '%');
const def = (n: number = V.defPct) => eff('defPct', '防禦力', n, '%');
const hit = (n: number = V.hit) => eff('hit', '命中', n);
const eva = (n: number = V.evasion) => eff('evasion', '迴避值', n);
const atk = (n: number = V.atkPct) => eff('atkPct', '攻擊力', n, '%');
const matk = (n: number = V.matkPct) => eff('matkPct', '魔法攻擊', n, '%');
const cdr = (n: number = V.cdrPct) => eff('cdrPct', '冷卻縮減', n, '%');
const aspd = (n: number = V.attackSpeedPct) => eff('attackSpeedPct', '攻速', n, '%');
const crit = (n: number = V.critPct) => eff('critPct', '爆擊率', n, '%');
const critDmg = (n: number = V.critDmgPct) => eff('critDmgPct', '爆擊傷害', n, '%');
const regenMp = (n: number) => eff('mpRegen', '回魔', n);
const heal = (n: number = V.healPct) => eff('healPct', '治癒量', n, '%');
const shieldPct = (n: number = V.shieldPct) => eff('shieldPct', '護盾吸收量', n, '%');
const taken = (n: number) => eff('damageTakenPct', '受到傷害', n, '%');
const block = (n: number) => eff('blockPct', '格擋率', n, '%');
/** 手持某類武器（含副手盾、魔導書）時才生效：key 為 `weapon:{武器}:{效果 key}`（`power`＝攻擊力與魔法攻擊） */
const held = (weapon: string, e: StarEffect): StarEffect => ({ ...e, key: `weapon:${weapon}:${e.key}`, label: `手持${weapon}時${e.label}` });
const weaponPower = (weapon: string, caster: boolean, n: number = V.weapon) => held(weapon, caster ? matk(n) : atk(n));
const vs = (state: string, n: number = V.conditional, label = `對${state}目標傷害`) => eff(`vs:${state}`, label, n, '%');
const BOSS_DAMAGE_LABEL = '對 Boss、獨特魔物傷害';
const element = (name: string, n: number = V.element) => eff(`element:${name}`, `${name}屬性傷害`, n, '%');
const tag = (name: string, n: number) => eff(`tag:${name}`, `【${name}】傷害`, n, '%');

/** 主屬性區：力量 270°～30°（騎士、戰士）、敏捷 30°～150°（盜賊、妖精）、智力 150°～270°（元素師、牧師）；體質、精神為副屬性 */
type Region = 'STR' | 'AGI' | 'INT';
const regionOf = (deg: number): Region => {
  const d = ((deg % 360) + 360) % 360;
  return d < 30 || d >= 270 ? 'STR' : d < 150 ? 'AGI' : 'INT';
};
/** 星座群環上星點附帶的基本數值（依所在主屬性區輪替） */
const RING_BASIC: Record<Region, [() => StarEffect, () => StarEffect]> = {
  STR: [() => hp(), () => def()], AGI: [() => hit(), () => eva()], INT: [() => matk(), () => matk()],
};
const BASIC_KEYS = /^(attr:|hpPct$|mpPct$|defPct$|hit$|evasion$|atkPct$|matkPct$|cdrPct$)/;

const HOME_SHARE = 0.4;

/** 過路點輸出%分配（`56-star-chart.md` § 56.6）：每種輸出% 的過路點數，主職業區 2/5、其他區 3/5，換掉基本數值過路點 */
export let STAR_V2_TRAVEL_OFFENSE = 0;
export const setStarV2TravelOffense = (n: number) => { STAR_V2_TRAVEL_OFFENSE = n; };
const OFFENSE_HOME: Record<'atkPct' | 'matkPct', StarV2Class[]> = {
  atkPct: ['knight', 'warrior', 'thief', 'elf'], matkPct: ['elementalist', 'priest'],
};

/** 起點角度：六職業平均分布（每 60°） */
export const STAR_V2_START_ANGLE: Record<StarV2Class, number> = { warrior: 0, thief: 60, elf: 120, elementalist: 180, priest: 240, knight: 300 };
const START_ATTRS: Record<StarV2Class, [AttrKey, AttrKey]> = {
  knight: ['STR', 'VIT'], thief: ['AGI', 'STR'], elf: ['AGI', 'VIT'], elementalist: ['INT', 'SPI'], priest: ['INT', 'SPI'], warrior: ['STR', 'VIT'],
};

/** 起點兩路（§ 4.3）：攻擊路 4 星點 → 星座；防禦路 4 星點 → 星座（星點見 `roadPoints`）；起點只接這兩路 */
const START_ROADS: Record<StarV2Class, { attack: { name: string; effects: StarEffect[] }; defense: { name: string; effects: StarEffect[] } }> = {
  knight: { attack: { name: '戰意', effects: [atk(2), hit(2)] }, defense: { name: '鐵壁', effects: [def(4), mp(4)] } },
  thief: { attack: { name: '迅捷', effects: [atk(2), hit(2)] }, defense: { name: '身法', effects: [eva(150), hp(3)] } },
  elf: { attack: { name: '鷹目', effects: [atk(2), hit(2)] }, defense: { name: '林影', effects: [eva(150), mp(4)] } },
  elementalist: { attack: { name: '奧識', effects: [matk(4), attr('INT', 1)] }, defense: { name: '靈壁', effects: [mp(6), def(3)] } },
  priest: { attack: { name: '聖輝', effects: [matk(4), attr('SPI', 1)] }, defense: { name: '庇佑', effects: [hp(4), def(3)] } },
  warrior: { attack: { name: '怒鋒', effects: [atk(2), hit(2)] }, defense: { name: '蠻骨', effects: [hp(4), mp(4)] } },
};
/** 兩路 4 星點：攻擊路＝主屬性、主路線輸出%、副路線屬性、副路線輸出%；防禦路＝防禦屬性、防禦力%（騎士、妖精為迴避值）、另一項防禦屬性、同第 2 點 */
const OFF_ROUTE_ROAD: Record<StarV2Class, AttrKey> = { knight: 'INT', warrior: 'INT', thief: 'STR', elf: 'STR', elementalist: 'STR', priest: 'STR' };
const DEFENSE_ATTRS: Record<StarV2Class, [AttrKey, AttrKey]> = {
  knight: ['VIT', 'SPI'], warrior: ['VIT', 'SPI'], thief: ['VIT', 'SPI'], elf: ['VIT', 'SPI'], elementalist: ['SPI', 'VIT'], priest: ['SPI', 'VIT'],
};
const roadPoints = (cls: StarV2Class) => {
  const offense = isCasterClass(cls) ? matk : atk;
  const offRouteOffense = OFF_ROUTE_ROAD[cls] === 'INT' ? matk : atk;
  const guard = cls === 'knight' || cls === 'elf' ? () => eva() : () => def();
  const [d1, d2] = DEFENSE_ATTRS[cls];
  return {
    attack: [[attr(START_ATTRS[cls][0])], [offense()], [attr(OFF_ROUTE_ROAD[cls])], [offRouteOffense()]],
    defense: [[attr(d1)], [guard()], [attr(d2)], [guard()]],
  };
};
/** 副路線輸出%：該區離職業起點最近的基本數值過路點放此輸出%，共 `STAR_V2_OFF_OFFENSE_NEAR` 個 */
export let OFF_ROUTE_OFFENSE: Partial<Record<StarV2Class, 'atkPct' | 'matkPct'>> = { elementalist: 'atkPct', priest: 'atkPct' };
export const setStarV2OffRouteOffense = (v: typeof OFF_ROUTE_OFFENSE) => { OFF_ROUTE_OFFENSE = v; };
export let STAR_V2_OFF_OFFENSE_NEAR = 5;
export const setStarV2OffOffenseNear = (n: number) => { STAR_V2_OFF_OFFENSE_NEAR = n; };
const isCasterClass = (cls: StarV2Class) => cls === 'elementalist' || cls === 'priest';

interface ClusterDef { deg: number; band: 'A' | 'B' | 'C'; name: string; point: StarEffect; effects: StarEffect[]; extra?: { name: string; effects: StarEffect[] }[] }

/** 共通盤星座群：角度為所在主屬性區內的位置，A 內圈、B 中圈、C 外圈（實際位置取最近的空位） */
const CLUSTERS: ClusterDef[] = [
  // 力量區（270°～30°）
  { deg: 293, band: 'A', name: '盾衛', point: held('盾', block(1)), effects: [held('盾', block(4)), held('盾', def(6))] },
  { deg: 293, band: 'B', name: '鈍器精通', point: weaponPower('鈍器', false), effects: [eff('weapon:鈍器:power', '手持鈍器時攻擊力、魔法攻擊', 8, '%'), held('鈍器', vs('暈眩', 10))] },
  { deg: 293, band: 'C', name: '聖光', point: element('光'), effects: [element('光', 12)] },
  { deg: 318, band: 'A', name: '劍術精通', point: weaponPower('劍', false), effects: [weaponPower('劍', false, 8), held('劍', hit(3))] },
  { deg: 318, band: 'B', name: '震懾', point: vs('暈眩'), effects: [vs('暈眩', 12)] },
  { deg: 318, band: 'C', name: '堅韌', point: hp(), effects: [hp(6), taken(-2)] },
  { deg: 343, band: 'A', name: '斧術精通', point: weaponPower('斧', false), effects: [weaponPower('斧', false, 8), held('斧', critDmg(10))] },
  { deg: 343, band: 'B', name: '放血', point: vs('流血'), effects: [vs('流血', 12), eff('bleedPct', '流血傷害', 10, '%')] },
  { deg: 343, band: 'C', name: '屠王者', point: vs('Boss／獨特魔物', V.conditional, BOSS_DAMAGE_LABEL), effects: [vs('Boss／獨特魔物', 10, BOSS_DAMAGE_LABEL)] },
  { deg: 8, band: 'A', name: '巨兵', point: weaponPower('雙手武器', false), effects: [weaponPower('雙手武器', false, 8), held('雙手武器', hp(3))] },
  { deg: 8, band: 'B', name: '物理爆擊', point: critDmg(), effects: [critDmg(12), atk(3)] },
  // 敏捷區（30°～150°）
  { deg: 33, band: 'A', name: '雙刀精通', point: weaponPower('雙刀', false), effects: [weaponPower('雙刀', false, 8), held('雙刀', aspd(3))] },
  { deg: 33, band: 'B', name: '致命', point: crit(), effects: [crit(4), critDmg(10)] },
  {
    deg: 33, band: 'C', name: '爆擊回血', point: crit(), effects: [rule('onCrit:hp', '爆擊時回復最大 HP 的 1%')],
    extra: [
      { name: '爆擊撕裂', effects: [rule('onCrit:bleed', '爆擊時使目標流血 3 秒，每秒基礎物理傷害 20%')] },
      { name: '爆擊縮冷', effects: [rule('onCrit:cd', '爆擊時冷卻中技能剩餘冷卻 −0.5 秒')] },
      { name: '爆擊疾速', effects: [rule('onCrit:aspd', '爆擊後 4 秒內攻速 +8%')] },
      { name: '爆擊回魔', effects: [rule('onCrit:mp', '爆擊時回復最大 MP 的 1%')] },
    ],
  },
  { deg: 67, band: 'A', name: '弓術精通', point: weaponPower('弓', false), effects: [weaponPower('弓', false, 8), held('弓', eff('rangedAtk', '遠程攻擊力', 2))] },
  { deg: 67, band: 'B', name: '狩獵', point: vs('定身'), effects: [vs('定身', 12)] },
  { deg: 67, band: 'C', name: '連射', point: tag('普攻', 2), effects: [tag('普攻', 8), aspd(3)] },
  { deg: 50, band: 'A', name: '精準', point: hit(), effects: [hit(4), crit(1)] },
  { deg: 100, band: 'A', name: '閃身', point: eva(), effects: [eva(200), hp(3)] },
  { deg: 100, band: 'B', name: '毒蝕', point: vs('中毒'), effects: [vs('中毒', 12)] },
  { deg: 100, band: 'C', name: '凍傷', point: vs('凍傷'), effects: [vs('凍傷', 12)] },
  { deg: 133, band: 'A', name: '鋼爪精通', point: weaponPower('鋼爪', false), effects: [weaponPower('鋼爪', false, 8), held('鋼爪', crit(3))] },
  { deg: 133, band: 'B', name: '蔓延', point: tag('持續傷害', 3), effects: [tag('持續傷害', 15)] },
  { deg: 133, band: 'C', name: '元素箭', point: eff('attackElementPct', '【普攻】帶元素時該元素傷害', 2, '%'), effects: [eff('attackElementPct', '【普攻】帶元素時該元素傷害', 10, '%')] },
  // 智力區（150°～270°）
  { deg: 167, band: 'A', name: '杖術', point: weaponPower('單手法杖', true), effects: [weaponPower('單手法杖', true, 8), held('單手法杖', cdr(2))] },
  { deg: 167, band: 'B', name: '烈焰', point: element('火'), effects: [element('火', 12)] },
  { deg: 167, band: 'C', name: '寒冰', point: element('冰'), effects: [element('冰', 12)] },
  { deg: 200, band: 'A', name: '長杖術', point: weaponPower('雙手法杖', true), effects: [weaponPower('雙手法杖', true, 10)] },
  { deg: 200, band: 'B', name: '疾風', point: element('風'), effects: [element('風', 12)] },
  { deg: 200, band: 'C', name: '大地', point: element('地'), effects: [element('地', 12)] },
  { deg: 233, band: 'A', name: '典籍', point: held('魔導書', matk(1)), effects: [held('魔導書', matk(4)), held('魔導書', cdr(3))] },
  { deg: 233, band: 'B', name: '法術專注', point: tag('技能', 2), effects: [tag('技能', 8), cdr(3)] },
  { deg: 233, band: 'C', name: '魔泉', point: mp(), effects: [regenMp(3), mp(4)] },
  { deg: 217, band: 'A', name: '心靈', point: mp(), effects: [attr('SPI', 2), mp(3)] },
  { deg: 267, band: 'A', name: '慈悲', point: heal(), effects: [heal(12)] },
  { deg: 267, band: 'B', name: '守護', point: shieldPct(), effects: [shieldPct(12)] },
  { deg: 267, band: 'C', name: '淨化', point: eff('vsElement:闇', '對闇屬性怪傷害', 2, '%'), effects: [eff('vsElement:闇', '對闇屬性怪傷害', 12, '%')] },
  // 近戰側的 MP 主題（放最後：既有星座的位置不受影響）
  { deg: 8, band: 'C', name: '鬥志', point: mp(), effects: [attr('VIT', 2), mp(3)] },
];

/** 外緣的星座與命星：降級的命星為星座，改規則的為命星（§ 6） */
const OUTER_ENDS: { deg: number; kind: 'constellation' | 'keystone'; name: string; effects: StarEffect[]; flags?: StarFlag[] }[] = [
  { deg: 340, kind: 'constellation', name: '狂戰', effects: [atk(3), taken(5)] },
  { deg: 15, kind: 'keystone', name: '貪婪之星', effects: [eff('dropPct', '掉寶率', 20, '%'), eff('goldPct', '金幣', 20, '%'), atk(-8), matk(-8)] },
  { deg: 75, kind: 'constellation', name: '孤注', effects: [critDmg(20), def(-8)] },
  { deg: 100, kind: 'keystone', name: '獨行之星', effects: [eff('soloDmgPct', '未組隊時造成傷害', 15, '%'), eff('partyDmgPct', '組隊時造成傷害', -10, '%')] },
  { deg: 140, kind: 'constellation', name: '疾風之心', effects: [aspd(8), hp(-8)] },
  { deg: 160, kind: 'keystone', name: '元素超載', effects: [rule('elementalOverload', '爆擊後 8 秒內元素傷害 +40%'), rule('elementalOverload:cost', '爆擊傷害不再加成')] },
  { deg: 195, kind: 'constellation', name: '碎玉', effects: [matk(3), hp(-10)] },
  { deg: 225, kind: 'keystone', name: '燃魔之星', effects: [eff('skillDmgPct', '技能造成傷害', 15, '%')], flags: ['manaBurn'] },
  { deg: 255, kind: 'keystone', name: '嗜血之星', effects: [eff('attackLifestealPct', '普攻回血', 5, '%'), eff('skillLifestealPct', '技能回血', 5, '%'), eff('potionPct', '補藥效果', -20, '%')] },
  { deg: 320, kind: 'keystone', name: '背水之星', effects: [eff('lowHpPowerPct', 'HP 低於 50% 時攻擊力、魔法攻擊', 30, '%'), hp(-10)] },
];

/** 原中央命星（§ 6），分散到外緣 */
const SPREAD_KEYSTONES: { deg: number; name: string; effects: StarEffect[]; flags?: StarFlag[] }[] = [
  { deg: 280, name: '精準一擊', effects: [rule('alwaysHit', '必定命中'), rule('neverCrit', '永不爆擊')] },
  { deg: 45, name: '必然爆擊', effects: [rule('alwaysCrit', '必定爆擊'), rule('noCritDmg', '爆擊傷害 −100%（爆擊只觸發爆擊時效果）')] },
];


/** 中心命星（同 Season 1 中央）：內環相鄰兩個路口與內圈路口共接 1 個過路點 → 前置星點 → 命星，位於兩職業正中 */
const CENTER_ENDS: { deg: number; kind: 'constellation' | 'keystone'; name: string; pre: () => StarEffect; effects: StarEffect[]; flags?: StarFlag[] }[] = [
  { deg: 30, kind: 'keystone', name: '血契之星', pre: () => hp(), effects: [mp(-50)], flags: ['bloodPact'] },
  { deg: 150, kind: 'keystone', name: '均衡之星', pre: () => mp(), effects: [...(['STR', 'AGI', 'VIT', 'SPI', 'INT', 'CHA'] as const).map(a => attr(a, 2)), hp(-5), mp(-5)] },
  { deg: 270, kind: 'keystone', name: '堅忍之星', pre: () => def(), effects: [hp(12), eff('evasionRatePct', '迴避率', -25, '%'), def(-10)] },
];

function polar(r: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: Math.round(r * Math.sin(rad)), y: Math.round(-r * Math.cos(rad)) };
}
const pointName = (effects: StarEffect[]) => effects.map(e => e.text ?? e.label).join('、');

function boardBuilder() {
  const nodes: StarNode[] = [];
  const edges: [string, string][] = [];
  const add = (id: string, name: string, kind: StarNodeKind, x: number, y: number, effects: StarEffect[], extra: Partial<StarNode> = {}) => {
    nodes.push({ id, name, kind, x, y, effects, ...extra });
    return id;
  };
  const addPolar = (id: string, name: string, kind: StarNodeKind, r: number, deg: number, effects: StarEffect[], extra: Partial<StarNode> = {}) =>
    add(id, name, kind, polar(r, deg).x, polar(r, deg).y, effects, extra);
  const point = (id: string, r: number, deg: number, e: StarEffect) => addPolar(id, pointName([e]), 'point', r, deg, [e]);
  const link = (a: string, b: string) => edges.push([a, b]);
  return { nodes, edges, add, addPolar, point, link };
}

/** 職業小盤的強化效果、分支效果（§ 5，依 `CLASS_SKILLS` 的 id） */
const SKILL_EXTENSIONS: Record<string, string[]> = {
  'shield-bash': ['盾擊強化：暈眩時間延長', '震盪盾擊：暈眩改套主目標周圍所有怪，暈眩時間縮短'],
  rend: ['裂傷斬強化：流血每秒傷害提高', '撕裂：流血改套主目標周圍所有怪；直接傷害仍只打主目標'],
  'iron-shield': ['鋼鐵護盾強化：減傷提高', '反擊之壁：生效期間被命中時反彈受到的傷害；減傷降低'],
  taunt: ['挑釁怒吼強化：降攻提高、持續延長', '挑釁怒吼擴散：挑釁套到主目標 3 格內所有怪'],
  charge: ['衝鋒突進強化：射程增加、技能攻擊力提高', '衝鋒震地：改走魔法公式（吃智力、魔攻%）；落點周圍其他怪受部分傷害並減速'],
  'blood-curse': ['血濺咒殺強化：打擊次數增加', '血濺斬擊：改走物理普攻公式'],
  vengeance: ['復仇之刃強化：攻擊力加成上限提高、持續延長', '不滅戰意：固定攻擊力，不依已損失血量'],
  'precise-shot': ['精準射擊強化：命中提高', '破甲射擊：不加命中，改為普攻無視目標部分防禦'],
  'fire-arrow': ['火矢附魔強化：弓額外火傷提高', '炎刃附魔：非弓也附加火屬性傷害'],
  'triple-shot': ['三連射強化：箭數增加', '三連斬：需近戰武器；改為近戰連擊，每下照普攻公式'],
  'hawk-eye': ['鷹眼強化：遠程攻擊力提高', '獵手直覺：需近戰武器；不加遠程攻擊力，改為加近戰攻擊力'],
  'binding-arrow': ['束縛箭強化：冷卻縮短、定身延長', '束縛網：定身改套主目標周圍所有怪，定身時間縮短'],
  'leap-shot': ['後躍射擊強化：冷卻縮短', '突進斬：需近戰武器；不後退，改為突進至目標旁攻擊'],
  'arrow-rain': ['穿透箭雨強化：最多目標增加、無視防禦提高', '烈焰箭雨：改走物理普攻公式、受火矢附魔影響'],
  'cd-reduce': ['冷卻縮減強化：冷卻縮減提高', '時間扭曲：不再有持續效果，改為施放瞬間冷卻中技能剩餘冷卻縮短'],
  'mana-drain': ['魔力奪取強化：傷害提高', '魔力斬：需近戰武器；改走物理普攻公式，回魔照舊'],
  'element-boost': ['元素增幅強化：冷卻縮短', '元素精通：改為被動（不可施放），元素技能傷害常駐提高'],
  'greater-cd-reduce': ['魔法節約強化：持續時間延長', '法力循環：不減 MP 消耗，改為施放技能回復部分 MP'],
  'mana-shield': ['魔力護盾強化：另有 buff 減傷', '魔力屏障：不依 MP 比例減傷，改為受到傷害的一部分由 MP 扣抵'],
  'mana-spring': ['魔力湧泉強化：回魔加成提高、扣 HP 降低', '生命湧泉：不扣 HP，改為每次回血另加最大 HP 比例（不加回魔）'],
  'element-storm': ['元素風暴強化：MP 消耗降低、傷害提高', '冰之風暴：改冰屬性，命中的怪減速，技能攻擊力降低'],
  'holy-shield': ['聖光護盾強化：吸收量固定值提高、持續延長', '聖光反擊：護盾被打破時對自身周圍的怪造成光屬性傷害'],
  'high-heal': ['精神匯聚強化：回魔加成、冷卻減免提高', '聚神一擊：下一次攻擊技能傷害提高'],
  'group-heal': ['群體治癒強化：MP 消耗降低、技能攻擊力提高', '持續治癒：改為數秒內每秒回復，總量提高'],
  'holy-judgment': ['聖光審判強化：目標數增加、技能攻擊力提高', '審判之錘：需近戰武器；改走物理普攻公式，維持光屬性'],
  'blood-mana': ['血魔轉換強化：扣 HP 降低', '魔血轉換：反向，扣最大 MP 比例，回復最大 HP 比例'],
  'holy-smite': ['神聖懲擊強化：回血比例提高', '聖光突擊：突進至相鄰格並暈眩'],
  'holy-domain': ['神聖領域強化：MP 消耗降低、冷卻縮短', '神聖武裝：不免疫負面狀態，改為近戰普攻附加光屬性傷害'],
  envenom: ['淬毒強化：毒傷害提高', '劇毒技藝：毒改由技能命中施加（普攻不再附毒），毒傷害提高'],
  'deadly-strike': ['致命一擊強化：技能攻擊力提高、冷卻縮短', '致命餘韻：施放後自身爆擊傷害提高'],
  'smoke-bomb': ['煙霧彈強化：絕對迴避次數增加', '煙幕後撤：不再絕對迴避，改為遠離最近的怪物後退'],
  'precision-strike': ['精準打擊強化：另加防禦、爆擊率再提高', '致命節奏：不加命中，改為爆擊傷害提高'],
  backstab: ['背刺強化：增益持續延長', '影射：需弓；不突進，改為遠程射擊，增益照舊'],
  'poison-mist': ['冰霧強化：減速提高、範圍擴大', '急凍：改為施放當下一次打出凍傷傷害'],
  'battle-shout': ['戰吼強化：攻擊力加成、施放怒氣提高', '戰吼・智力：攻擊力加成改為魔法攻擊加成', '戰吼・怒氣：不加攻擊力，改為持續期間每秒獲得怒氣'],
  'rage-strike': ['怒擊強化：技能攻擊力提高', '怒擊・智力：改走魔法公式；命中仍獲得怒氣', '怒擊・怒氣：改走普攻公式（1 次普攻），命中怒氣提高、冷卻縮短'],
  whirlwind: ['旋風斬強化：範圍擴大', '旋風斬・智力：改走魔法公式（每下）', '旋風斬・血量：每下改為造成當下 HP 一定比例的傷害（滿血時最高；必定命中、不會爆擊、無視防禦減傷）'],
  bloodthirst: ['嗜血強化：普攻回血提高、持續延長', '嗜血・智力：普攻回血改為技能傷害回血', '嗜血・怒氣：改為消耗全部怒氣，回血比例依消耗量提高'],
  sunder: ['破甲強化：防禦下降提高、持續延長', '破甲・智力：改走魔法公式；防禦下降照舊', '破甲・怒氣：改走普攻公式（1 次普攻），不消耗怒氣，改為命中獲得怒氣'],
  execute: ['斬殺強化：HP 門檻提高', '斬殺・智力：改走魔法公式', '斬殺・怒氣：改為消耗全部怒氣，傷害依消耗量提高，不再看目標 HP'],
  berserk: ['狂暴強化：每點怒氣攻擊力提高、持續延長', '狂暴・智力：每點怒氣改為加魔法攻擊', '狂暴・怒氣：期間怒氣消耗減半改為期間獲得的怒氣加倍'],
  sweep: ['橫掃強化：張角擴大、目標增加', '橫掃・普攻：改走普攻公式（扇形內每隻 1 次普攻），冷卻延長'],
  'guardian-oath': ['守護誓言強化：減傷提高、持續延長', '反擊誓言：生效期間被近戰命中時反彈受到的傷害'],
  'battle-revival': ['戰場復甦強化：回復提高、冷卻縮短', '鮮血復甦：回復降低、冷卻大幅縮短，施放後短時間普攻回血'],
  'ground-slam': ['震地猛擊強化：扇形長度增加', '震地猛擊・智力：改走魔法公式；減速照舊', '震地猛擊・怒氣：每命中 1 隻獲得怒氣'],
  'axe-throw': ['飛斧投擲強化：技能攻擊力提高', '飛斧投擲・智力：改走魔法公式；命中仍獲得怒氣', '飛斧投擲・怒氣：命中怒氣提高'],
  unyielding: ['不屈強化：減傷提高、持續延長', '不屈・智力：減傷改為只減魔法傷害，幅度提高', '不屈・怒氣：不消耗怒氣，期間被命中獲得的怒氣加倍'],
  'dodge-counter': ['閃避反擊強化：有機率再追加 1 次普攻', '影返：不限武器；迴避成功時不反擊，改為下一次攻擊必定爆擊'],
};

const NODE_RADIUS: Record<StarNodeKind, number> = { point: 7, constellation: 12, keystone: 16, start: 16 };

/**
 * 間距平均化（力導向，固定步數、無亂數）：節點互斥（星座、命星、起點含標籤空間）、連線彈簧、
 * 節點遠離不相連的線、輕拉回原位；同一星座群內的連線保持原長。結果寫回 `nodes`。
 */
function relaxLayout(nodes: StarNode[], edges: [string, string][], clusterOf: (id: string) => string | null, pinned: (node: StarNode) => boolean = () => false): void {
  const n = nodes.length;
  const idx = new Map(nodes.map((node, i) => [node.id, i]));
  const x = nodes.map(node => node.x);
  const y = nodes.map(node => node.y);
  const ox = [...x];
  const oy = [...y];
  const rad = nodes.map(node => NODE_RADIUS[node.kind]);
  const labeled = nodes.map(node => node.kind !== 'point' || node.showLabel === true);
  const fixed = nodes.map(pinned);
  const springs = edges.map(([a, c]) => {
    const i = idx.get(a)!;
    const j = idx.get(c)!;
    const inCluster = clusterOf(a) !== null && clusterOf(a) === clusterOf(c);
    const len = Math.hypot(x[i] - x[j], y[i] - y[j]);
    return { i, j, rest: len, k: inCluster ? 0.4 : 0.06 };
  });
  const ITER = 400;
  for (let it = 0; it < ITER; it++) {
    const step = 0.6 * (1 - it / ITER) + 0.1;
    const fx = new Array<number>(n).fill(0);
    const fy = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const want = rad[i] + rad[j] + (labeled[i] || labeled[j] ? 48 : 30);
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= want) continue;
        const f = ((want - d) / d) * 0.35;
        fx[i] -= dx * f; fy[i] -= dy * f;
        fx[j] += dx * f; fy[j] += dy * f;
      }
    }
    for (const sp of springs) {
      const dx = x[sp.j] - x[sp.i];
      const dy = y[sp.j] - y[sp.i];
      const d = Math.hypot(dx, dy) || 0.01;
      const f = ((d - sp.rest) / d) * sp.k;
      fx[sp.i] += dx * f; fy[sp.i] += dy * f;
      fx[sp.j] -= dx * f; fy[sp.j] -= dy * f;
    }
    if (it % 4 === 0) {
      for (const sp of springs) {
        const ax = x[sp.i]; const ay = y[sp.i];
        const ex = x[sp.j] - ax; const ey = y[sp.j] - ay;
        const len2 = ex * ex + ey * ey || 1;
        for (let k = 0; k < n; k++) {
          if (k === sp.i || k === sp.j) continue;
          const t = Math.max(0, Math.min(1, ((x[k] - ax) * ex + (y[k] - ay) * ey) / len2));
          const px = ax + t * ex; const py = ay + t * ey;
          const dx = x[k] - px; const dy = y[k] - py;
          const d = Math.hypot(dx, dy) || 0.01;
          const want = rad[k] + 18;
          if (d >= want) continue;
          const f = ((want - d) / d) * 0.8;
          fx[k] += dx * f; fy[k] += dy * f;
          fx[sp.i] -= dx * f * 0.25; fy[sp.i] -= dy * f * 0.25;
          fx[sp.j] -= dx * f * 0.25; fy[sp.j] -= dy * f * 0.25;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      fx[i] += (ox[i] - x[i]) * 0.015;
      fy[i] += (oy[i] - y[i]) * 0.015;
      x[i] += fx[i] * step;
      y[i] += fy[i] * step;
      const r = Math.hypot(x[i], y[i]);
      if (r > 1400) { x[i] *= 1400 / r; y[i] *= 1400 / r; }
    }
  }
  nodes.forEach((node, i) => { node.x = Math.round(x[i]); node.y = Math.round(y[i]); });
}

/** 節點所屬職業區：角度最接近的起點方向 */
export function starAreaOf(x: number, y: number): StarV2Class {
  const deg = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  const gap = (a: number) => Math.abs(((deg - a + 540) % 360) - 180);
  return (Object.entries(STAR_V2_START_ANGLE) as [StarV2Class, number][]).reduce((best, cur) => (gap(cur[1]) < gap(best[1]) ? cur : best))[0];
}

/** 最大餘數法：依權重把 total 分成整數 */
function apportion(total: number, weights: number[]): number[] {
  if (total <= 0) return weights.map(() => 0);
  const sum = weights.reduce((a, w) => a + w, 0);
  const w = sum > 0 ? weights : weights.map(() => 1);
  const raw = w.map(v => (total * v) / (sum > 0 ? sum : w.length));
  const out = raw.map(Math.floor);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, z) => z.frac - a.frac || a.i - z.i);
  const rest = total - out.reduce((a, v) => a + v, 0);
  for (let k = 0; k < rest; k++) out[order[k % order.length].i]++;
  return out;
}

/** 節點所在職業扇區（職業角度 −30°～+30°，正好 +30° 歸下一職業）、側（攻擊側為負角度）、扇區內相對角度（取到 0.5°） */
function sectorOf(x: number, y: number): { cls: StarV2Class; side: 'attack' | 'defense'; offset: number } {
  const deg = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  for (const [cls, t] of Object.entries(STAR_V2_START_ANGLE) as [StarV2Class, number][]) {
    const offset = Math.round((((deg - t + 540) % 360) - 180) * 2) / 2;
    if (offset >= -30 && offset < 30) return { cls, side: offset < 0 ? 'attack' : 'defense', offset };
  }
  throw new Error(`扇區判定失敗：${x}, ${y}`);
}

/** 各扇區、各側的節點，依離該職業起點的距離（取整）、相對角度排序；六個扇區結構相同，排序結果一致 */
function sectorSlots(nodes: StarNode[], ids: ReadonlySet<string>): Map<string, StarNode[]> {
  const start = new Map(nodes.filter(n => n.kind === 'start').map(n => [n.id, n]));
  const groups = new Map<string, { n: StarNode; d: number; o: number }[]>();
  for (const n of nodes) {
    if (!ids.has(n.id)) continue;
    const { cls, side, offset } = sectorOf(n.x, n.y);
    const st = start.get(starV2StartId(cls))!;
    const key = `${cls}:${side}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ n, d: Math.round(Math.hypot(n.x - st.x, n.y - st.y)), o: offset });
  }
  return new Map([...groups].map(([k, v]) => [k, v.sort((a, z) => a.d - z.d || a.o - z.o).map(e => e.n)]));
}

/** 平滑加權輪替：依權重把 n 個位置分給各角色，同一角色盡量分散 */
function interleave<K extends string>(n: number, weights: Record<K, number>): K[] {
  const keys = Object.keys(weights) as K[];
  const total = keys.reduce((t, k) => t + weights[k], 0);
  const cur = Object.fromEntries(keys.map(k => [k, 0])) as Record<K, number>;
  const out: K[] = [];
  for (let i = 0; i < n; i++) {
    for (const k of keys) cur[k] += weights[k];
    const pick = keys.reduce((best, k) => (cur[k] > cur[best] ? k : best), keys[0]);
    cur[pick] -= total;
    out.push(pick);
  }
  return out;
}

type SideRole = 'main' | 'off' | 'agi' | 'd1' | 'd2' | 'basic';
/**
 * 過路點屬性模板（每職業扇區、每側的屬性點數）：攻擊側主屬性、副路線屬性、敏捷（騎士、戰士）；防禦側第一、第二防禦屬性、該區主屬性；
 * 其餘為基本數值。六個扇區結構相同，屬性總量由這張表直接決定。
 */
export let STAR_V2_ROLES: Record<StarV2Class, { attack: { main: number; off: number; agi: number }; defense: { d1: number; d2: number; main: number } }> = {
  knight: { attack: { main: 2, off: 2, agi: 3 }, defense: { d1: 2, d2: 1, main: 0 } },
  warrior: { attack: { main: 2, off: 5, agi: 2 }, defense: { d1: 2, d2: 1, main: 0 } },
  thief: { attack: { main: 6, off: 3, agi: 0 }, defense: { d1: 2, d2: 1, main: 2 } },
  elf: { attack: { main: 5, off: 3, agi: 0 }, defense: { d1: 2, d2: 1, main: 1 } },
  elementalist: { attack: { main: 2, off: 2, agi: 0 }, defense: { d1: 4, d2: 3, main: 1 } },
  priest: { attack: { main: 5, off: 2, agi: 0 }, defense: { d1: 4, d2: 3, main: 1 } },
};
export const setStarV2Roles = (v: typeof STAR_V2_ROLES) => { STAR_V2_ROLES = v; };

/** 過路點屬性分配（`STAR_V2_ROLES`）：各扇區各側依排序輪替放屬性，其餘加入 `basic`。結果寫回 `nodes` */
function distributeTravel(nodes: StarNode[], travel: ReadonlySet<string>, basic: Set<string>): void {
  for (const [key, members] of sectorSlots(nodes, travel)) {
    const [cls, side] = key.split(':') as [StarV2Class, 'attack' | 'defense'];
    const r = STAR_V2_ROLES[cls];
    const counts: Partial<Record<SideRole, number>> = side === 'attack' ? { main: r.attack.main, off: r.attack.off, agi: r.attack.agi } : { d1: r.defense.d1, d2: r.defense.d2, main: r.defense.main };
    const used = Object.values(counts).reduce((t, v) => t + (v ?? 0), 0);
    if (used > members.length) throw new Error(`${key} 屬性點數 ${used} 超過過路點 ${members.length}`);
    const roles = interleave(members.length, { ...counts, basic: members.length - used } as Record<SideRole, number>);
    const attrOf: Record<Exclude<SideRole, 'basic'>, AttrKey> = { main: START_ATTRS[cls][0], off: OFF_ROUTE_ROAD[cls], agi: 'AGI', d1: DEFENSE_ATTRS[cls][0], d2: DEFENSE_ATTRS[cls][1] };
    members.forEach((n, i) => {
      const role = roles[i];
      n.effects = role === 'basic' ? [] : [attr(attrOf[role])];
      n.name = pointName(n.effects);
      if (role === 'basic') basic.add(n.id);
    });
  }
}

/** 基本數值過路點：攻擊側每 `STAR_V2_SIDE_OFFENSE_EVERY` 點一個輸出%（法系區魔法攻擊%、其他區攻擊力%），其餘命中；防禦側防禦力%、迴避值（法系區最大 MP%）、最大 HP% 輪替 */
export let STAR_V2_SIDE_OFFENSE_EVERY = 10;
export const setStarV2SideOffenseEvery = (n: number) => { STAR_V2_SIDE_OFFENSE_EVERY = n; };
function sideStat(cls: StarV2Class, side: 'attack' | 'defense', i: number): StarEffect {
  if (side === 'attack') return i % STAR_V2_SIDE_OFFENSE_EVERY === 0 ? (isCasterClass(cls) ? matk() : atk()) : hit();
  return [def, isCasterClass(cls) ? mp : eva, hp][i % 3]();
}
/** 基本數值過路點依扇區、側、排序輪替（`sideStat`） */
function distributeBasic(nodes: StarNode[], basic: ReadonlySet<string>): void {
  for (const [key, members] of sectorSlots(nodes, basic)) {
    const [cls, side] = key.split(':') as [StarV2Class, 'attack' | 'defense'];
    members.forEach((n, i) => { n.effects = [sideStat(cls, side, i)]; n.name = pointName(n.effects); });
  }
}

/** 過路點輸出%分配：各區先放副路線輸出%，再依 `OFFENSE_HOME` 取配額，換掉該區離職業起點最近的基本數值過路點，兩種輸出交錯 */
function distributeOffense(nodes: StarNode[], utility: ReadonlySet<string>): void {
  const areas = Object.keys(STAR_V2_START_ANGLE) as StarV2Class[];
  const quota = (Object.entries(OFFENSE_HOME) as ['atkPct' | 'matkPct', StarV2Class[]][]).map(([key, home]) => {
    const share = areas.map(a => (home.includes(a) ? HOME_SHARE / home.length : (1 - HOME_SHARE) / (areas.length - home.length)));
    return { key, counts: apportion(STAR_V2_TRAVEL_OFFENSE, share) };
  });
  const byId = new Map(nodes.map(n => [n.id, n]));
  areas.forEach((area, k) => {
    const start = byId.get(starV2StartId(area))!;
    const members = nodes.filter(n => utility.has(n.id) && sectorOf(n.x, n.y).cls === area)
      .sort((a, z) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(z.x - start.x, z.y - start.y) || a.id.localeCompare(z.id));
    const left = quota.map(q => ({ key: q.key, n: q.counts[k] }));
    const order: ('atkPct' | 'matkPct')[] = [];
    while (left.some(l => l.n > 0)) for (const l of [...left].sort((a, z) => z.n - a.n)) if (l.n > 0) { order.push(l.key); l.n--; }
    const offKey = OFF_ROUTE_OFFENSE[area];
    if (offKey) order.unshift(...Array.from({ length: STAR_V2_OFF_OFFENSE_NEAR }, () => offKey));
    if (order.length > members.length) throw new Error(`${area} 基本數值過路點不足`);
    order.forEach((key, i) => {
      members[i].effects = [key === 'atkPct' ? atk() : matk()];
      members[i].name = pointName(members[i].effects);
    });
  });
}

/**
 * 共通盤（§ 4.0）：Season 1 外型（同心分層、職業扇區），六職業每 60°。
 * 中心命星 ← 內環 ← 中環（職業路口、交界雙屬性星座）← 起點兩路星座 → 外側橋接 → 職業扇區（職業星座、PoE 式星座群）／交界命星線；
 * 星座群掛在各層之間的空位，接最近的幹道節點。過路點屬性最後統一分配（`distributeTravel`）。
 */
function commonStarBoardSkeleton(): Board {
  const b = boardBuilder();
  const byId = new Map<string, StarNode>();
  const add = (id: string, name: string, kind: StarNodeKind, x: number, y: number, effects: StarEffect[], extra: Partial<StarNode> = {}) => {
    b.add(id, name, kind, x, y, effects, extra);
    byId.set(id, b.nodes[b.nodes.length - 1]);
    return id;
  };
  const addPolar = (id: string, name: string, kind: StarNodeKind, r: number, deg: number, effects: StarEffect[], extra: Partial<StarNode> = {}) =>
    add(id, name, kind, polar(r, deg).x, polar(r, deg).y, effects, extra);
  const travel = new Set<string>();
  const utilityIds = new Set<string>();
  const R = STAR_V2_RADII;
  const STEP = 120;
  const ring = (Object.entries(STAR_V2_START_ANGLE) as [StarV2Class, number][]).sort((x, y) => x[1] - y[1]);
  const half = 180 / ring.length;
  const hub = (id: string, r: number, deg: number) => { travel.add(addPolar(id, '', 'point', r, deg, [])); return id; };
  const degOf = (n: { x: number; y: number }) => ((Math.atan2(n.x, -n.y) * 180) / Math.PI + 360) % 360;

  // 兩節點之間插過路點：環上走圓弧、其餘走直線；屬性與基本數值隔點交錯，跨職業區的段落全為基本數值且多 1 點（§ 1 交界）
  let mid = 0;
  const path = (aId: string, cId: string, opts: { arc?: number; fixed?: { prefix: string; effects: StarEffect[][] } } = {}) => {
    const a = byId.get(aId)!;
    const c = byId.get(cId)!;
    const da = ((degOf(c) - degOf(a) + 540) % 360) - 180;
    const len = opts.arc ? (opts.arc * Math.abs(da) * Math.PI) / 180 : Math.hypot(c.x - a.x, c.y - a.y);
    const crossing = !opts.fixed && sectorOf(a.x, a.y).cls !== sectorOf(c.x, c.y).cls && Math.hypot(a.x, a.y) > R.mid && Math.hypot(c.x, c.y) > R.mid;
    const count = opts.fixed ? opts.fixed.effects.length : Math.max(1, Math.round(len / STEP) - 1) + (crossing ? 1 : 0);
    let prev = aId;
    for (let k = 1; k <= count; k++) {
      const f = k / (count + 1);
      const p = opts.arc ? polar(opts.arc, degOf(a) + da * f) : { x: Math.round(a.x + (c.x - a.x) * f), y: Math.round(a.y + (c.y - a.y) * f) };
      const utility = !opts.fixed && (crossing || k % 2 === 0);
      const id = opts.fixed
        ? add(`${opts.fixed.prefix}${k}`, pointName(opts.fixed.effects[k - 1]), 'point', p.x, p.y, opts.fixed.effects[k - 1])
        : add(`m${mid++}`, '', 'point', p.x, p.y, []);
      if (!opts.fixed) (utility ? utilityIds : travel).add(id);
      b.link(prev, id);
      prev = id;
    }
    b.link(prev, cId);
  };

  // 內環：職業之間的路口，相鄰路口以圓弧相連；中心命星（血契、均衡、堅忍）由路口往內 前置星點 → 命星，其餘路口往內 2 個基本數值過路點（死路）
  ring.forEach(([, deg], i) => hub(`ring${i}`, R.inner, deg + half));
  ring.forEach((_, i) => path(`ring${i}`, `ring${(i + 1) % ring.length}`, { arc: R.inner }));
  ring.forEach(([, deg], i) => {
    const c = CENTER_ENDS.find(e => e.deg === deg + half);
    const pre = addPolar(`center${i}-p`, '', 'point', R.centerPre, deg + half, c ? [c.pre()] : []);
    byId.get(pre)!.name = pointName(byId.get(pre)!.effects);
    if (!c) utilityIds.add(pre);
    b.link(`ring${i}`, pre);
    if (c) b.link(pre, addPolar(`center${deg + half}`, c.name, c.kind, R.center, deg + half, c.effects, c.flags ? { flags: c.flags } : {}));
    else { const tip = addPolar(`center${i}-q`, '', 'point', R.center, deg + half, []); utilityIds.add(tip); b.link(pre, tip); }
  });

  // 中環：職業路口（職業角度），往內斜接兩側內環路口，相鄰職業路口以圓弧相連
  ring.forEach(([, deg], i) => {
    hub(`mid${i}`, R.mid, deg);
    path(`mid${i}`, `ring${i}`);
    path(`mid${i}`, `ring${(i + ring.length - 1) % ring.length}`);
  });
  ring.forEach((_, i) => path(`mid${i}`, `mid${(i + 1) % ring.length}`, { arc: R.mid }));

  // 起點：只接攻擊路、防禦路（各 4 星點 → 星座）；兩路星座往內接中環職業路口，並共接兩路之間的職業星座
  ring.forEach(([cls, deg], i) => {
    addPolar(starV2StartId(cls), '起點', 'start', R.start, deg, [], { classId: classIdOf(cls) });
    const road = roadPoints(cls);
    addPolar(`${cls}-star`, CLASS_OUTER[cls].name, 'constellation', R.classStar, deg, CLASS_OUTER[cls].effects, { classId: classIdOf(cls) });
    for (const [kind, off] of [['attack', -ROAD_SPREAD], ['defense', ROAD_SPREAD]] as const) {
      addPolar(`${cls}-${kind}`, START_ROADS[cls][kind].name, 'constellation', R.road, deg + off, START_ROADS[cls][kind].effects, { classId: classIdOf(cls) });
      path(starV2StartId(cls), `${cls}-${kind}`, { fixed: { prefix: `${cls}-${kind}-p`, effects: road[kind] } });
      path(`${cls}-${kind}`, `mid${i}`);
      path(`${cls}-${kind}`, `${cls}-star`);
    }
  });

  // 外圈：路口在職業角度 ±15° 與職業之間（交界路口），依序以圓弧相連；攻擊路星座接左側、防禦路星座接右側路口；
  // 外側橋接：防禦路星座 → 橋接路口 → 相鄰職業攻擊路星座，橋接路口往外接交界路口
  ring.forEach(([cls, deg], i) => {
    hub(`outer${i}-l`, R.outer, deg - OUTER_HUB_DEG);
    hub(`outer${i}-r`, R.outer, deg + OUTER_HUB_DEG);
    hub(`junc${i}`, R.outer, deg + half);
    path(`${cls}-attack`, `outer${i}-l`);
    path(`${cls}-defense`, `outer${i}-r`);
  });
  ring.forEach(([cls, deg], i) => {
    const next = ring[(i + 1) % ring.length][0];
    path(`outer${i}-l`, `outer${i}-r`, { arc: R.outer });
    path(`outer${i}-r`, `junc${i}`, { arc: R.outer });
    path(`junc${i}`, `outer${(i + 1) % ring.length}-l`, { arc: R.outer });
    hub(`bridge${i}-o`, R.outerBridge, deg + half);
    path(`${cls}-defense`, `bridge${i}-o`);
    path(`bridge${i}-o`, `${next}-attack`);
    path(`bridge${i}-o`, `junc${i}`);
  });

  // 交界命星：外緣星座、命星依角度歸到最近的交界路口，往外分岔
  const ends = [
    ...OUTER_ENDS.map(e => ({ id: `end${e.deg}`, deg: e.deg, name: e.name, kind: e.kind, effects: e.effects, flags: e.flags })),
    ...SPREAD_KEYSTONES.map(k => ({ id: `keystone-${k.deg}`, deg: k.deg, name: k.name, kind: 'keystone' as const, effects: k.effects, flags: k.flags })),
  ];
  const offsetOf = (deg: number, from: number) => ((deg - from + 540) % 360) - 180;
  const nearestJunction = (deg: number) => ring.reduce((best, [, d], i) => (Math.abs(offsetOf(deg, d + half)) < Math.abs(offsetOf(deg, ring[best][1] + half)) ? i : best), 0);
  ring.forEach(([, deg], i) => {
    const mine = ends.filter(e => nearestJunction(e.deg) === i).sort((a, z) => offsetOf(a.deg, deg + half) - offsetOf(z.deg, deg + half));
    mine.forEach((e, k) => {
      addPolar(e.id, e.name, e.kind, R.end, deg + half + (k - (mine.length - 1) / 2) * END_FORK_DEG, e.effects, e.flags ? { flags: e.flags } : {});
      path(`junc${i}`, e.id);
    });
  });

  // 星座群（PoE 式小輪）：A 帶在內環與中環之間（職業角度 ±13°、職業之間），B、C 帶在外圈外側；依 (帶, 角度) 取最近的空位，接最近的幹道節點
  const slots = [
    ...ring.flatMap(([, deg]) => [-CLUSTER_INNER_DEG, CLUSTER_INNER_DEG, half].map(o => ({ band: 'A', r: R.clusterA, deg: deg + o }))),
    ...ring.flatMap(([, deg]) => CLUSTER_OUTER_DEGS.map(o => ({ band: 'BC', r: R.clusterOuter, deg: deg + o }))),
  ].map(sl => ({ ...sl, ...polar(sl.r, sl.deg), used: false }));
  const trunk = () => b.nodes.filter(n => n.kind === 'point' && /^(m\d|mid|ring|outer|junc)/.test(n.id));
  for (const cl of CLUSTERS) {
    const band = cl.band === 'A' ? 'A' : 'BC';
    const want = polar(band === 'A' ? R.clusterA : R.clusterOuter, cl.deg);
    const slot = slots.filter(sl => !sl.used && sl.band === band).reduce((best, sl) => (Math.hypot(sl.x - want.x, sl.y - want.y) < Math.hypot(best.x - want.x, best.y - want.y) ? sl : best));
    slot.used = true;
    const parent = trunk().reduce((best, n) => (Math.hypot(n.x - slot.x, n.y - slot.y) < Math.hypot(best.x - slot.x, best.y - slot.y) ? n : best));
    const toward = Math.atan2(parent.x - slot.x, parent.y - slot.y);
    const at = (dist: number, angle: number) => ({ x: Math.round(slot.x + dist * Math.sin(angle)), y: Math.round(slot.y + dist * Math.cos(angle)) });
    const id = `${cl.band}${cl.deg}`;
    const basic = BASIC_KEYS.test(cl.point.key) ? null : RING_BASIC[regionOf(cl.deg)];
    const effectsAt = (k: number) => (basic && (k === 1 || k === 2) ? [basic[k - 1]()] : [{ ...cl.point }]);
    const ringR = cl.extra ? 80 : 38;
    // 小輪：入口 → 環上 4 點 → 星座（環上靠星座的兩點換成基本數值）
    const entryPos = at(ringR + 20, toward);
    const entry = add(`${id}-e`, pointName([cl.point]), 'point', entryPos.x, entryPos.y, [{ ...cl.point }]);
    b.link(parent.id, entry);
    const ringPts = [-45, -135, 135, 45].map((offset, k) => {
      const pos = at(ringR, toward + (offset * Math.PI) / 180);
      const extra = cl.extra?.[k];
      const effects = effectsAt(k);
      return extra
        ? add(`${id}-r${k}`, extra.name, 'constellation', pos.x, pos.y, extra.effects)
        : add(`${id}-r${k}`, pointName(effects), 'point', pos.x, pos.y, effects);
    });
    b.link(entry, ringPts[0]); b.link(entry, ringPts[3]);
    b.link(ringPts[0], ringPts[1]); b.link(ringPts[3], ringPts[2]);
    const notable = add(`${id}-s`, cl.name, 'constellation', slot.x, slot.y, cl.effects);
    b.link(ringPts[1], notable); b.link(ringPts[2], notable);
  }

  distributeTravel(b.nodes, travel, utilityIds);
  distributeBasic(b.nodes, utilityIds);
  distributeOffense(b.nodes, utilityIds);
  return { nodes: b.nodes, edges: b.edges };
}

/**
 * 共通盤排版的輸入指紋：節點順序、id、種類、標籤、排版前座標與連線；`relaxLayout()` 演算法改動時 `STAR_LAYOUT_VERSION` +1。
 * 與 `starBoardLayout.generated.ts` 的 `key` 相同時直接套用存好的座標。
 */
const STAR_LAYOUT_VERSION = 1;

export function starLayoutKey(board: Board): string {
  let h = 0x811c9dc5;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  };
  feed(`v${STAR_LAYOUT_VERSION}|`);
  for (const n of board.nodes) feed(`${n.id},${n.kind},${n.x},${n.y},${n.showLabel ? 1 : 0}|`);
  for (const [a, c] of board.edges) feed(`${a}-${c}|`);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 存好的排版是否仍對應目前的共通盤（星盤改版後須重新產生：`npx vite-node scripts/generateStarLayout.mts`） */
export function isCommonStarLayoutCurrent(): boolean {
  return STAR_COMMON_LAYOUT.key === starLayoutKey(commonStarBoardSkeleton());
}

function relaxCommonStarBoard(board: Board): void {
  relaxLayout(board.nodes, board.edges, id => /^[ABC]\d+-/.exec(id)?.[0] ?? null,
    n => n.kind !== 'point' && !/^[ABC]\d+-/.test(n.id) || /^(ring|mid\d|outer|junc|bridge|center)/.test(n.id));
}

/** 重新排版共通盤，回傳指紋與座標（產生 `starBoardLayout.generated.ts` 用） */
export function computeCommonStarLayout(): { key: string; positions: number[] } {
  const board = commonStarBoardSkeleton();
  const key = starLayoutKey(board);
  relaxCommonStarBoard(board);
  return { key, positions: board.nodes.flatMap(n => [n.x, n.y]) };
}

/** 共通盤：指紋相符時套用存好的座標，否則重新排版 */
export function buildCommonStarBoard(): Board {
  const board = commonStarBoardSkeleton();
  if (STAR_COMMON_LAYOUT.key === starLayoutKey(board)) {
    board.nodes.forEach((node, i) => { node.x = STAR_COMMON_LAYOUT.positions[i * 2]; node.y = STAR_COMMON_LAYOUT.positions[i * 2 + 1]; });
  } else {
    relaxCommonStarBoard(board);
  }
  return board;
}

/** 共通盤各層半徑 */
const STAR_V2_RADII = {
  center: 130, centerPre: 195, inner: 260, clusterA: 340, mid: 440, start: 590, road: 600, outerBridge: 660,
  classStar: 720, outer: 820, clusterOuter: 970, end: 1080,
};
/** 兩路星座、外圈路口、星座群空位、交界命星分岔的角度偏移 */
const ROAD_SPREAD = 22;
const OUTER_HUB_DEG = 15;
const CLUSTER_INNER_DEG = 13;
const CLUSTER_OUTER_DEGS = [-18, -6, 6, 18];
const END_FORK_DEG = 8;

/** 職業小盤：技能線（戰士另加雙持線）以根為中心整圈平均排開，0° 朝上；同一招的線距（依分支數）與各層半徑（生效、第 1～3 點） */
const CLASS_LINE_SPREAD: Record<number, number> = { 1: 16, 2: 13 };
const CLASS_LINE_RADII = [340, 620, 900, 1180] as const;

/** 技能延伸的分支線名稱：戰士兩條分支（智力、怒氣，§ 5），其他職業一條 */
const BRANCH_LINES: Record<'default' | 'warrior', { id: string; name: string }[]> = {
  default: [{ id: 'branch', name: '分支' }],
  warrior: [{ id: 'branch', name: '智力分支' }, { id: 'rage', name: '怒氣分支' }],
};
/** 技能強化／分支效果的名稱（說明文字「：」前段，例：`冰之風暴`）；沒有說明回傳 undefined */
export function starExtensionTitle(skillId: string, node: 'boost' | 'branch' | 'rage'): string | undefined {
  const text = SKILL_EXTENSIONS[skillId]?.[{ boost: 0, branch: 1, rage: 2 }[node]];
  return text ? text.split('：')[0] : undefined;
}
/** 逐招改名的分支線（技能 id → 線 id → 名稱）；節點 id 不變 */
const BRANCH_LINE_NAMES: Record<string, Record<string, string>> = {
  whirlwind: { rage: '血量分支' },
};

/**
 * 職業小盤（§ 5）：根 → 7 條技能線（生效 → 原支：等級、等級、強化／分支：分支效果、等級、等級；戰士兩條分支）；
 * 戰士另有雙持線（雙持 → 雙持精通 → 雙刃之星、盾鋒之星，§ 6）。點數與共通盤共用
 */
export function buildClassStarBoard(cls: StarV2Class): Board {
  const b = boardBuilder();
  const classId = classIdOf(cls);
  const root = b.add(starV2StartId(cls), '起點', 'start', 0, 0, [], { classId });
  const fan = (dist: number, deg: number) => ({ x: Math.round(dist * Math.sin((deg * Math.PI) / 180)), y: Math.round(-dist * Math.cos((deg * Math.PI) / 180)) });
  const branches = BRANCH_LINES[cls === 'warrior' ? 'warrior' : 'default'];
  /** 同一招各線以該招角度為中心排開：原支在最左，分支依序往右 */
  const lineDeg = (deg: number, line: number) => deg + (line - branches.length / 2) * CLASS_LINE_SPREAD[branches.length];
  const [learnR, r1, r2, r3] = CLASS_LINE_RADII;
  const skills = CLASS_SKILLS.filter(s => s.className === cls).sort((a, c) => a.classLevel - c.classLevel);
  const armDeg = 360 / (skills.length + (cls === 'warrior' ? 1 : 0));
  skills.forEach((skill, i) => {
    const deg = i * armDeg;
    const [boostText, ...branchTexts] = SKILL_EXTENSIONS[skill.id] ?? ['—', ...branches.map(() => '—')];
    const lvl = (id: string, dist: number, d: number, k: 1 | 2) => {
      const p = fan(dist, d);
      return b.add(id, `${skill.name} 等級 +1`, 'point', p.x, p.y, [skillLineEffect(skill, k)], { classId });
    };
    const lp = fan(learnR, deg);
    const learn = b.add(`${cls}-m${i}-learn`, skill.name, 'point', lp.x, lp.y,
      [skillLineEffect(skill, 0)],
      { classId, requiredLevel: skill.requiredLevel, showLabel: true });
    b.link(root, learn);
    const boostDeg = lineDeg(deg, 0);
    const o1 = lvl(`${cls}-m${i}-o1`, r1, boostDeg, 1);
    const o2 = lvl(`${cls}-m${i}-o2`, r2, boostDeg, 2);
    const bp = fan(r3, boostDeg);
    const boost = b.add(`${cls}-m${i}-boost`, `${skill.name}・強化`, 'constellation', bp.x, bp.y, [rule(`skill:${skill.id}:boost`, boostText)], { classId });
    b.link(learn, o1); b.link(o1, o2); b.link(o2, boost);
    branches.forEach((line, k) => {
      const d = lineDeg(deg, k + 1);
      const p = fan(r1, d);
      const head = b.add(`${cls}-m${i}-${line.id}`, `${skill.name}・${BRANCH_LINE_NAMES[skill.id]?.[line.id] ?? line.name}`, 'constellation', p.x, p.y, [rule(`skill:${skill.id}:${line.id}`, branchTexts[k] ?? '—')], { classId });
      const l1 = lvl(`${cls}-m${i}-${line.id}1`, r2, d, 1);
      const l2 = lvl(`${cls}-m${i}-${line.id}2`, r3, d, 2);
      b.link(learn, head); b.link(head, l1); b.link(l1, l2);
    });
  });
  if (cls === 'warrior') {
    const deg = skills.length * armDeg;
    const at = (dist: number, d = deg) => fan(dist, d);
    const dp = at(learnR);
    const dual = b.add('warrior-dual', '雙持', 'point', dp.x, dp.y, [rule('dualWield', '右手拿單手武器時，左手可以再拿一把單手武器；普攻與物理技能左右手輪流出手（每次用一把、傷害 100%），攻速 +10%；左手武器的詞綴、強化、隨機技能都生效')], { classId, requiredLevel: 30, showLabel: true });
    b.link(root, dual);
    const mp = at(r1);
    const mastery = b.add('warrior-dual-bonus', '雙持精通', 'constellation', mp.x, mp.y, [eff('weapon:雙持:atkPct', '雙持時攻擊力', 8, '%'), eff('weapon:雙持:attackSpeedPct', '雙持時攻速', 3, '%')], { classId });
    b.link(dual, mastery);
    const sp = at(r2, deg - CLASS_LINE_SPREAD[1] / 2);
    b.link(mastery, b.add('warrior-dual-strike', '雙刃之星', 'keystone', sp.x, sp.y,
      [rule('dualStrike', '雙持時普攻與物理技能改成兩把武器同時出手，各打一下（原本是左右手輪流）'), rule('dualStrike:cost', '沒有雙持的攻速 +10%；每把武器傷害 ×40%（兩把合計 80%）')], { classId }));
    const ep = at(r2, deg + CLASS_LINE_SPREAD[1] / 2);
    b.link(mastery, b.add('warrior-shield-edge', '盾鋒之星', 'keystone', ep.x, ep.y,
      [rule('shieldEdge', '持盾時，盾牌防禦力（含強化）的 50% 轉為額外攻擊力'), rule('shieldEdge:cost', '格擋率 −8（百分點）')], { classId }));
  }
  return { nodes: b.nodes, edges: b.edges };
}


/** 合併盤面：同 id 節點只留第一份（各職業起點：共通盤與職業小盤共用） */
export function mergeStarBoards(boards: readonly { nodes: readonly StarNode[]; edges: readonly (readonly [string, string])[] }[]): Board {
  const nodes = new Map(boards.flatMap(b => b.nodes).map(n => [n.id, n]));
  return { nodes: [...nodes.values()], edges: boards.flatMap(b => b.edges.map(([a, c]) => [a, c] as [string, string])) };
}

/** 整份盤面：共通盤＋六職業小盤 */
export function buildStarBoardV2(): Board {
  return mergeStarBoards([buildCommonStarBoard(), ...STAR_V2_CLASSES.map(buildClassStarBoard)]);
}

/** 原職業命星降為星座，放在共通盤本職業起點附近（§ 6） */
/** 職業星座接在哪一路 */
const CLASS_OUTER: Record<StarV2Class, { name: string; effects: StarEffect[] }> = {
  knight: { name: '不屈', effects: [taken(-3), eff('moveSpeedPct', '跑速', -3, '%')] },
  thief: { name: '影刃', effects: [crit(3), hp(-4)] },
  elf: { name: '鷹隼', effects: [eff('rangedAtkPct', '遠程攻擊力', 4, '%'), def(-5)] },
  elementalist: { name: '奧能', effects: [matk(3), hp(-5)] },
  priest: { name: '聖誓', effects: [heal(6), matk(-4)] },
  warrior: { name: '鬥魂', effects: [taken(-3), eff('moveSpeedPct', '跑速', -3, '%')] },
};
