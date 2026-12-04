/**
 * 星盤 1.0.0 草案 A 版快照（屬性依權重分配＋全盤校正），供 demo 與 B 版比較。
 * 星盤 1.0.0 草案盤面（`docs/design/56a-star-chart-1.0.0-draft.md`）：
 * 共通盤六職業、依主屬性分區（力量／敏捷／智力各兩職業），職業技能線畫在各職業的小盤；兩盤共用同一份點數。
 * 目前只供 `demo/star-board-v2.html` 檢視，遊戲仍用 `starChart.ts` 的 `STAR_NODES`。
 * 數值皆為草案提案；條件型效果只有顯示，尚未接戰鬥判定。
 */
import type { Attributes } from '../src/models/attributes';
import { ATTRIBUTE_NAMES_ZH } from '../src/models/attributes';
import { CLASS_NAMES_ZH, type ClassName } from '../src/models/character';
import { CLASS_SKILLS } from '../src/models/classSkills';
import type { StarEffect, StarFlag, StarNode, StarNodeKind } from '../src/models/starChart';

type AttrKey = keyof Attributes;
type Board = { nodes: StarNode[]; edges: [string, string][] };

/** 草案職業：遊戲五職業＋戰士（戰士尚未進遊戲，`ClassName` 不含） */
export type StarV2Class = ClassName | 'warrior';
/** 起點相鄰順序（順時針） */
export const STAR_V2_CLASSES: StarV2Class[] = ['warrior', 'thief', 'elf', 'elementalist', 'priest', 'knight'];
export const STAR_V2_CLASS_NAMES_ZH: Record<StarV2Class, string> = { ...CLASS_NAMES_ZH, warrior: '戰士' };
export const starV2StartId = (cls: StarV2Class): string => `${cls}-start`;
/** 星盤開放等級（同職業魔法第 1 級）；Lv N 共 N − 9 點（含起點），共通盤與職業小盤共用 */
export const STAR_V2_UNLOCK_LEVEL = 10;
export const starV2Points = (level: number): number => Math.max(0, level - STAR_V2_UNLOCK_LEVEL + 1);
const classIdOf = (cls: StarV2Class) => cls as ClassName;

const eff = (key: string, label: string, value: number, unit: StarEffect['unit'] = ''): StarEffect => ({ key, label, value, unit });
/** 機制型效果：只顯示文字 */
const rule = (key: string, text: string): StarEffect => ({ key, label: text, value: 0, unit: '', text });
const attr = (a: AttrKey, n = 1) => eff(`attr:${a}`, ATTRIBUTE_NAMES_ZH[a], n);
const hp = (n = 1) => eff('hpPct', '最大 HP', n, '%');
/** 最大 MP%／怒氣獲得% 合併節點：有 MP 的職業得最大 MP%，戰士得怒氣獲得%（`56a-star-chart-1.0.0-draft.md` § 1） */
const mp = (n = 1) => eff('mpPct', '最大 MP／怒氣獲得', n, '%');
const def = (n = 1) => eff('defPct', '防禦力', n, '%');
const hit = (n = 1) => eff('hit', '命中', n);
const eva = (n = 50) => eff('evasion', '迴避值', n);
const atk = (n = 1) => eff('atkPct', '攻擊力', n, '%');
const matk = (n = 1) => eff('matkPct', '魔法攻擊', n, '%');
const cdr = (n = 1) => eff('cdrPct', '冷卻縮減', n, '%');
const aspd = (n = 1) => eff('attackSpeedPct', '攻速', n, '%');
const crit = (n = 1) => eff('critPct', '爆擊率', n, '%');
const critDmg = (n = 3) => eff('critDmgPct', '爆擊傷害', n, '%');
const regenMp = (n: number) => eff('mpRegen', '回魔', n);
const heal = (n = 2) => eff('healPct', '治癒量', n, '%');
const shieldPct = (n = 2) => eff('shieldPct', '護盾吸收量', n, '%');
const taken = (n: number) => eff('damageTakenPct', '受到傷害', n, '%');
const weaponPower = (weapon: string, caster: boolean, n = 2) =>
  eff(`weapon:${weapon}:${caster ? 'matk' : 'atk'}`, `手持${weapon}時${caster ? '魔法攻擊' : '攻擊力'}`, n, '%');
const vs = (state: string, n = 2) => eff(`vs:${state}`, `對${state}目標傷害`, n, '%');
const element = (name: string, n = 2) => eff(`element:${name}`, `${name}屬性傷害`, n, '%');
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

/** 過路點屬性分攤：各區自己的兩項起點屬性合佔 2/5、其餘三項合佔 3/5；全盤五屬性總量相同（`distributeTravel`） */
const TRAVEL_ATTRS = ['STR', 'AGI', 'VIT', 'SPI', 'INT'] as const;
const HOME_SHARE = 0.4;

/** 過路點輸出%分配（`56a-star-chart-1.0.0-draft.md` § 1）：每種輸出% 的過路點數，主職業區 2/5、其他區 3/5，換掉基本數值過路點 */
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
  knight: { attack: { name: '戰意', effects: [atk(1)] }, defense: { name: '鐵壁', effects: [def(6), hp(2)] } },
  thief: { attack: { name: '迅捷', effects: [atk(1)] }, defense: { name: '身法', effects: [eva(150), hp(3)] } },
  elf: { attack: { name: '鷹目', effects: [hit(2)] }, defense: { name: '林影', effects: [eva(150), mp(4)] } },
  elementalist: { attack: { name: '奧識', effects: [matk(1), attr('INT', 1)] }, defense: { name: '靈壁', effects: [mp(6), def(3)] } },
  priest: { attack: { name: '聖輝', effects: [matk(1), attr('SPI', 1)] }, defense: { name: '庇佑', effects: [hp(4), def(3)] } },
  warrior: { attack: { name: '戰吼', effects: [atk(1)] }, defense: { name: '蠻骨', effects: [def(6), hp(2)] } },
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
  { deg: 293, band: 'A', name: '盾衛', point: eff('shield:block', '持盾時格擋率', 1, '%'), effects: [eff('shield:block', '持盾時格擋率', 4, '%'), eff('shield:def', '持盾時防禦力', 6, '%')] },
  { deg: 293, band: 'B', name: '鈍器精通', point: weaponPower('鈍器', false), effects: [eff('weapon:鈍器:power', '手持鈍器時攻擊力、魔法攻擊', 8, '%'), vs('暈眩', 10)] },
  { deg: 293, band: 'C', name: '聖光', point: element('光'), effects: [element('光', 12)] },
  { deg: 318, band: 'A', name: '劍術精通', point: weaponPower('劍', false), effects: [weaponPower('劍', false, 8), hit(3)] },
  { deg: 318, band: 'B', name: '震懾', point: vs('暈眩'), effects: [vs('暈眩', 12)] },
  { deg: 318, band: 'C', name: '堅韌', point: hp(), effects: [hp(6), taken(-2)] },
  { deg: 343, band: 'A', name: '斧術精通', point: weaponPower('斧', false), effects: [weaponPower('斧', false, 8), critDmg(10)] },
  { deg: 343, band: 'B', name: '放血', point: vs('流血'), effects: [vs('流血', 12), eff('bleedPct', '流血傷害', 10, '%')] },
  { deg: 343, band: 'C', name: '屠王者', point: vs('Boss／獨特魔物'), effects: [vs('Boss／獨特魔物', 10)] },
  { deg: 8, band: 'A', name: '巨兵', point: weaponPower('雙手武器', false), effects: [weaponPower('雙手武器', false, 8), hp(3)] },
  { deg: 8, band: 'B', name: '物理爆擊', point: critDmg(), effects: [critDmg(12), atk(3)] },
  // 敏捷區（30°～150°）
  { deg: 33, band: 'A', name: '雙刃精通', point: weaponPower('雙刀', false), effects: [weaponPower('雙刀', false, 8), aspd(3)] },
  { deg: 33, band: 'B', name: '致命', point: crit(), effects: [crit(4), critDmg(10)] },
  {
    deg: 33, band: 'C', name: '爆擊回血', point: crit(), effects: [rule('onCrit:hp', '爆擊時回復有效最大 HP 1%')],
    extra: [
      { name: '爆擊撕裂', effects: [rule('onCrit:bleed', '爆擊時使目標流血 3 秒，每秒基礎物理傷害 20%')] },
      { name: '爆擊縮冷', effects: [rule('onCrit:cd', '爆擊時冷卻中技能剩餘冷卻 −0.5 秒')] },
      { name: '爆擊疾速', effects: [rule('onCrit:aspd', '爆擊後 4 秒內攻速 +8%')] },
      { name: '爆擊回魔', effects: [rule('onCrit:mp', '爆擊時回復有效最大 MP 1%')] },
    ],
  },
  { deg: 67, band: 'A', name: '弓術精通', point: weaponPower('弓', false), effects: [weaponPower('弓', false, 8), eff('rangedAtk', '遠程攻擊力', 2)] },
  { deg: 67, band: 'B', name: '狩獵', point: vs('定身'), effects: [vs('定身', 12)] },
  { deg: 67, band: 'C', name: '連射', point: tag('普攻', 2), effects: [tag('普攻', 8), aspd(3)] },
  { deg: 50, band: 'A', name: '精準', point: hit(), effects: [hit(4), crit(1)] },
  { deg: 100, band: 'A', name: '閃身', point: eva(), effects: [eva(200), hp(3)] },
  { deg: 100, band: 'B', name: '毒蝕', point: vs('中毒'), effects: [vs('中毒', 12)] },
  { deg: 100, band: 'C', name: '凍傷', point: vs('凍傷'), effects: [vs('凍傷', 12)] },
  { deg: 133, band: 'A', name: '鋼爪精通', point: weaponPower('鋼爪', false), effects: [weaponPower('鋼爪', false, 8), crit(3)] },
  { deg: 133, band: 'B', name: '蔓延', point: tag('持續傷害', 3), effects: [tag('持續傷害', 15)] },
  { deg: 133, band: 'C', name: '元素箭', point: eff('attackElementPct', '【普攻】帶元素時該元素傷害', 2, '%'), effects: [eff('attackElementPct', '【普攻】帶元素時該元素傷害', 10, '%')] },
  // 智力區（150°～270°）
  { deg: 167, band: 'A', name: '杖術', point: weaponPower('單手法杖', true), effects: [weaponPower('單手法杖', true, 8), cdr(2)] },
  { deg: 167, band: 'B', name: '烈焰', point: element('火'), effects: [element('火', 12)] },
  { deg: 167, band: 'C', name: '寒冰', point: element('冰'), effects: [element('冰', 12)] },
  { deg: 200, band: 'A', name: '長杖術', point: weaponPower('雙手法杖', true), effects: [weaponPower('雙手法杖', true, 10)] },
  { deg: 200, band: 'B', name: '疾風', point: element('風'), effects: [element('風', 12)] },
  { deg: 200, band: 'C', name: '大地', point: element('地'), effects: [element('地', 12)] },
  { deg: 233, band: 'A', name: '典籍', point: eff('book:matk', '持魔導書時魔法攻擊', 1, '%'), effects: [eff('book:matk', '持魔導書時魔法攻擊', 4, '%'), cdr(3)] },
  { deg: 233, band: 'B', name: '法術專注', point: tag('技能', 2), effects: [tag('技能', 8), cdr(3)] },
  { deg: 233, band: 'C', name: '魔泉', point: mp(), effects: [regenMp(3), mp(4)] },
  { deg: 217, band: 'A', name: '心靈', point: mp(), effects: [attr('SPI', 2), mp(3)] },
  { deg: 267, band: 'A', name: '慈悲', point: heal(), effects: [heal(12)] },
  { deg: 267, band: 'B', name: '守護', point: shieldPct(), effects: [shieldPct(12)] },
  { deg: 267, band: 'C', name: '淨化', point: eff('vsElement:闇', '對闇屬性怪傷害', 2, '%'), effects: [eff('vsElement:闇', '對闇屬性怪傷害', 12, '%')] },
];

/** 外緣的星座與命星：降級的命星為星座，改規則的為命星（§ 6） */
const OUTER_ENDS: { deg: number; kind: 'constellation' | 'keystone'; name: string; effects: StarEffect[]; flags?: StarFlag[] }[] = [
  { deg: 340, kind: 'constellation', name: '狂戰', effects: [atk(3), taken(8)] },
  { deg: 15, kind: 'keystone', name: '貪婪之星', effects: [eff('dropPct', '掉寶率', 20, '%'), eff('goldPct', '金幣', 20, '%'), atk(-12), matk(-12)] },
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
const SKILL_EXTENSIONS: Record<string, [string, string]> = {
  'shield-bash': ['盾擊強化：暈眩時間 ×1.25', '震盪盾擊：暈眩改套主目標 3 格內所有怪，暈眩時間 ×0.5'],
  rend: ['裂傷斬強化：流血每秒傷害 ×1.2', '撕裂：流血改套主目標 3 格內所有怪'],
  'iron-shield': ['鋼鐵護盾強化：減傷提高 15%', '反擊之壁：被命中時反彈實際受到傷害 30%；減傷 ×0.75'],
  taunt: ['挑釁降攻 +10%、持續 +5 秒', '挑釁怒吼擴散：挑釁套到主目標 3 格內所有怪'],
  charge: ['射程 +2 格、技能攻擊力 ×1.2', '衝鋒震地：落點 3 格內其他怪受本次傷害 50% 並減速 3 秒'],
  'blood-curse': ['血濺咒殺強化：打擊次數 +2', '血濺斬擊：改走物理普攻公式'],
  vengeance: ['攻擊力加成上限 +20%、持續 +5 秒', '復仇之刃強化：固定攻擊力 +15%，不依已損失血量'],
  'precise-shot': ['命中 +3', '破甲射擊：不加命中，改為普攻無視目標 20% 防禦'],
  'fire-arrow': ['弓額外火傷 +10', '火矢附魔強化：非弓也附加火屬性傷害 +15'],
  'triple-shot': ['三連射強化：箭數 +1', '散射：主目標與 3 格內各射 1 箭（最多 3 隻）'],
  'hawk-eye': ['鷹眼強化：遠程攻擊力再 +2', '鷹眼凝視：改為爆擊傷害 +15%（不限弓）'],
  'binding-arrow': ['束縛箭強化：冷卻 −1.5 秒、定身 +2 秒', '束縛網：定身改套主目標 3 格內所有怪，時間 ×0.5'],
  'leap-shot': ['後躍射擊強化：冷卻 −2 秒', '煙幕後躍：後退後迴避值 +200，持續 4 秒'],
  'arrow-rain': ['最多目標 +2、無視防禦 +10%', '穿透箭雨強化：改走物理普攻公式、受火矢附魔影響'],
  'cd-reduce': ['冷卻縮減 +10%', '時間扭曲：施放瞬間所有冷卻中技能剩餘冷卻 −30%'],
  'mana-drain': ['魔力奪取強化：傷害 ×1.2', '魔力爆裂：打主目標 3 格內最多 3 隻，回魔為總傷害 50%'],
  'element-boost': ['元素增幅強化：冷卻 −5 秒', '元素精通：改為被動，元素技能傷害常駐 +12%'],
  'greater-cd-reduce': ['魔法節約強化：持續時間改為 180 秒', '法力循環：施放技能回復該次 MP 消耗 30%'],
  'mana-shield': ['魔力護盾強化：另有 buff 減傷 10%', '魔力屏障：受到傷害的 30% 由 MP 扣抵'],
  'mana-spring': ['魔力湧泉強化：回魔加成 ×1.05、扣 HP ×0.95', '生命湧泉：不扣 HP，改為每次回血另加有效最大 HP 5%'],
  'element-storm': ['元素風暴強化：MP 消耗 −10、傷害 ×1.1', '冰之風暴：改冰屬性，減速 3 秒，技能攻擊力 ×0.9'],
  'holy-shield': ['聖光護盾強化：吸收量固定值 +55、持續 +3 秒', '聖光反擊：護盾破裂時對 3 格內怪造成光屬性傷害'],
  'high-heal': ['回魔加成 +3%、冷卻減免 +5%', '精神匯聚強化：下一次攻擊技能傷害 ×1.1'],
  'group-heal': ['群體治癒強化：MP 消耗 −10、技能攻擊力 ×1.3', '持續治癒：改為 5 秒內每秒回復，總量 ×1.3'],
  'holy-judgment': ['聖光審判強化：目標數 +1、技能攻擊力 ×1.2', '單體審判：只打主目標，技能攻擊力 ×1.6'],
  'blood-mana': ['血魔轉換強化：扣 HP 改為 5%', '魔血轉換：扣有效最大 MP 20%，回復有效最大 HP 15%'],
  'holy-smite': ['回血比例 +5%、技能攻擊力 ×1.15', '神聖懲擊強化：突進至相鄰格並暈眩 2 秒'],
  'holy-domain': ['神聖領域強化：MP 消耗 −10、冷卻 −10 秒', '神聖光環：不免疫負面狀態，改為每秒回復全隊 HP 2%'],
  envenom: ['淬毒強化：毒傷害 ×1.65', '劇毒技藝：毒改由技能命中施加，毒傷害 ×1.3'],
  'deadly-strike': ['技能攻擊力 ×1.2、冷卻 −2 秒', '致命一擊強化：施放後爆傷 +50%，持續 4 秒'],
  'smoke-bomb': ['煙霧彈強化：絕對迴避 +1 次', '煙幕：自身 4 格內的怪命中 −20%，持續 8 秒'],
  'precision-strike': ['精準打擊強化：防禦 +3、爆擊率再 +5%', '致命節奏：不加命中，改為爆擊傷害 +20%'],
  backstab: ['背刺強化：增益持續 +3 秒', '暗影步：增益改為迴避值 +200；突進後下一次普攻必定爆擊'],
  'poison-mist': ['減速 +10%、範圍 +1 格', '冰霧強化：改為施放當下一次打出凍傷傷害'],
  'dodge-counter': ['閃避反擊強化：7% 機率再追加 1 次普攻', '影返：迴避成功時不反擊，改為下一次攻擊必定爆擊'],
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

/**
 * 過路點屬性分配：各區攻擊側只放攻擊屬性、防禦側只放體質與精神（比例見 `sideWeights`），其餘留給基本數值（加入 `basic`）；
 * 同一區內相鄰節點盡量不同屬性；最後全盤校正為 1:1:1:1:1（`balanceAttrTotals`）。結果寫回 `nodes`。
 */
function distributeTravel(nodes: StarNode[], edges: [string, string][], travel: ReadonlySet<string>, basic: Set<string>): void {
  const areas = Object.keys(STAR_V2_START_ANGLE) as StarV2Class[];
  const pool = nodes.filter(n => travel.has(n.id));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const adj = new Map<string, string[]>(nodes.map(n => [n.id, []]));
  for (const [a, c] of edges) { adj.get(a)!.push(c); adj.get(c)!.push(a); }
  const keys = [...TRAVEL_ATTRS, GENERIC] as const;
  for (const area of areas) for (const side of ['attack', 'defense'] as const) {
    const members = pool.filter(n => starAreaOf(n.x, n.y) === area && starSideOf(n.x, n.y) === side)
      .sort((a, z) => Math.hypot(a.x, a.y) - Math.hypot(z.x, z.y) || a.id.localeCompare(z.id));
    const weights = sideWeights(area, side);
    const left = new Map(apportion(members.length, keys.map(a => weights[a])).map((v, i) => [keys[i] as string, v]));
    for (const n of members) {
      const near = new Set((adj.get(n.id) ?? []).flatMap(id => byId.get(id)!.effects.map(e => e.key)));
      const pick = [...left].filter(([, v]) => v > 0)
        .sort(([ka, va], [kz, vz]) => Number(near.has(`attr:${ka}`)) - Number(near.has(`attr:${kz}`)) || vz - va || ka.localeCompare(kz))[0][0];
      left.set(pick, left.get(pick)! - 1);
      n.effects = pick === GENERIC ? [] : [attr(pick as AttrKey)];
      n.name = pointName(n.effects);
      if (pick === GENERIC) basic.add(n.id);
    }
  }
  balanceAttrTotals(nodes, pool, basic, adj);
}

/** 攻擊側（攻擊路那一半）／防禦側：節點相對所在職業角度的偏向 */
function starSideOf(x: number, y: number): 'attack' | 'defense' {
  const deg = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  const offset = ((deg - STAR_V2_START_ANGLE[starAreaOf(x, y)] + 540) % 360) - 180;
  return offset < 0 ? 'attack' : 'defense';
}
export let STAR_V2_OFF_SHARE = { caster: 0.5, melee: 0.45 };
export const setStarV2OffShare = (v: typeof STAR_V2_OFF_SHARE) => { STAR_V2_OFF_SHARE = v; };
const GENERIC = 'GEN';
/** 基本數值過路點：攻擊側每 `STAR_V2_SIDE_OFFENSE_EVERY` 點一個輸出%（法系區魔法攻擊%、其他區攻擊力%），其餘命中；防禦側防禦力%、迴避值（法系區最大 MP%）、最大 HP% 輪替 */
export let STAR_V2_SIDE_OFFENSE_EVERY = 10;
export const setStarV2SideOffenseEvery = (n: number) => { STAR_V2_SIDE_OFFENSE_EVERY = n; };
function sideStat(area: StarV2Class, side: 'attack' | 'defense', i: number): StarEffect {
  if (side === 'attack') return i % STAR_V2_SIDE_OFFENSE_EVERY === 0 ? (isCasterClass(area) ? matk() : atk()) : hit();
  return [def, isCasterClass(area) ? mp : eva, hp][i % 3]();
}
/** 基本數值過路點依所在職業區、側分配，各區各側依離職業起點的距離輪替（`sideStat`） */
function distributeBasic(nodes: StarNode[], basic: ReadonlySet<string>): void {
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const area of Object.keys(STAR_V2_START_ANGLE) as StarV2Class[]) for (const side of ['attack', 'defense'] as const) {
    const start = byId.get(starV2StartId(area))!;
    nodes.filter(n => basic.has(n.id) && starAreaOf(n.x, n.y) === area && starSideOf(n.x, n.y) === side)
      .sort((a, z) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(z.x - start.x, z.y - start.y) || a.id.localeCompare(z.id))
      .forEach((n, i) => { n.effects = [sideStat(area, side, i)]; n.name = pointName(n.effects); });
  }
}
type TravelKey = (typeof TRAVEL_ATTRS)[number] | typeof GENERIC;
/** 過路點比例（相對權重）：攻擊側主屬性、副路線屬性（`STAR_V2_OFF_SHARE`）、基本數值、騎士與戰士區的敏捷；防禦側第一、第二防禦屬性、該區主屬性、基本數值 */
export let STAR_V2_SIDE_WEIGHTS = { attack: { main: 0.3, generic: 0.5, meleeAgi: 0.1 }, defense: { d1: 0.45, d2: 0.35, main: 0.1, generic: 0.35 } };
export const setStarV2SideWeights = (v: typeof STAR_V2_SIDE_WEIGHTS) => { STAR_V2_SIDE_WEIGHTS = v; };
/** 各職業區主屬性權重倍率（攻擊側、防禦側都套用；未列為 1） */
export let STAR_V2_MAIN_SCALE: Partial<Record<StarV2Class, number>> = { elf: 0.5 };
export const setStarV2MainScale = (v: typeof STAR_V2_MAIN_SCALE) => { STAR_V2_MAIN_SCALE = v; };
function sideWeights(area: StarV2Class, side: 'attack' | 'defense'): Record<TravelKey, number> {
  const main = START_ATTRS[area][0];
  const [d1, d2] = DEFENSE_ATTRS[area];
  const off = OFF_ROUTE_ROAD[area];
  const offShare = isCasterClass(area) ? STAR_V2_OFF_SHARE.caster : STAR_V2_OFF_SHARE.melee;
  const { attack: wa, defense: wd } = STAR_V2_SIDE_WEIGHTS;
  const w = { [GENERIC]: side === 'attack' ? wa.generic : wd.generic } as Record<TravelKey, number>;
  for (const a of TRAVEL_ATTRS) {
    w[a] = side === 'attack'
      ? (a === main ? wa.main * (STAR_V2_MAIN_SCALE[area] ?? 1) : a === off ? offShare : a === 'AGI' && OFF_ROUTE_ROAD[area] === 'INT' ? wa.meleeAgi : 0)
      : (a === d1 ? wd.d1 : a === d2 ? wd.d2 : a === main ? wd.main * (STAR_V2_MAIN_SCALE[area] ?? 1) : 0);
  }
  return w;
}

/** 全盤屬性總量校正為 1:1:1:1:1：超量屬性的過路點改成該點所在區、側可放（`sideWeights` > 0）且不足的屬性，沒有則改成基本數值；優先改相鄰點沒有該屬性、離起點最遠的點 */
function balanceAttrTotals(nodes: StarNode[], pool: StarNode[], basic: Set<string>, adj: ReadonlyMap<string, string[]>): void {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const nearHas = (n: StarNode, a: string) => (adj.get(n.id) ?? []).some(id => byId.get(id)!.effects.some(e => e.key === `attr:${a}`));
  const totals = new Map<string, number>(TRAVEL_ATTRS.map(a => [a, 0]));
  for (const n of nodes) for (const e of n.effects) if (e.key.startsWith('attr:') && totals.has(e.key.slice(5))) totals.set(e.key.slice(5), totals.get(e.key.slice(5))! + e.value);
  const startOf = new Map(nodes.filter(n => n.kind === 'start').map(n => [n.id, n]));
  const far = (n: StarNode) => { const st = startOf.get(starV2StartId(starAreaOf(n.x, n.y)))!; return Math.hypot(n.x - st.x, n.y - st.y); };
  for (;;) {
    const min = Math.min(...totals.values());
    const over = TRAVEL_ATTRS.filter(a => totals.get(a)! > min).sort((a, z) => totals.get(z)! - totals.get(a)!)[0];
    if (!over) return;
    const candidates = pool.filter(n => n.effects[0]?.key === `attr:${over}`).sort((a, z) => far(z) - far(a) || a.id.localeCompare(z.id));
    if (!candidates.length) return;
    const underAt = (n: StarNode) => {
      const w = sideWeights(starAreaOf(n.x, n.y), starSideOf(n.x, n.y));
      return TRAVEL_ATTRS.filter(a => w[a] > 0 && totals.get(a)! < totals.get(over)! - 1).sort((a, z) => totals.get(a)! - totals.get(z)!)[0];
    };
    const swap = candidates.find(n => { const u = underAt(n); return u && !nearHas(n, u); }) ?? candidates.find(n => underAt(n));
    const pick = swap ?? candidates[0];
    const under = swap ? underAt(swap)! : undefined;
    pick.effects = under ? [attr(under)] : [];
    pick.name = pointName(pick.effects);
    if (!under) basic.add(pick.id);
    totals.set(over, totals.get(over)! - 1);
    if (under) totals.set(under, totals.get(under)! + 1);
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
    const members = nodes.filter(n => utility.has(n.id) && starAreaOf(n.x, n.y) === area)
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
export function buildCommonStarBoard(): Board {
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
    const crossing = !opts.fixed && starAreaOf(a.x, a.y) !== starAreaOf(c.x, c.y) && Math.hypot(a.x, a.y) > R.mid && Math.hypot(c.x, c.y) > R.mid;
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
    addPolar(starV2StartId(cls), STAR_V2_CLASS_NAMES_ZH[cls], 'start', R.start, deg, [], { classId: classIdOf(cls) });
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

  distributeTravel(b.nodes, b.edges, travel, utilityIds);
  distributeBasic(b.nodes, utilityIds);
  distributeOffense(b.nodes, utilityIds);
  relaxLayout(b.nodes, b.edges, id => /^[ABC]\d+-/.exec(id)?.[0] ?? null,
    n => n.kind !== 'point' && !/^[ABC]\d+-/.test(n.id) || /^(ring|mid\d|outer|junc|bridge|center)/.test(n.id));
  return { nodes: b.nodes, edges: b.edges };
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

/** 職業小盤（§ 5）：根 → 7 條技能線（生效 → 原支：等級、等級、強化／分支：分支效果、等級、等級）；戰士另有雙持線。點數與共通盤共用 */
export function buildClassStarBoard(cls: StarV2Class): Board {
  const b = boardBuilder();
  const classId = classIdOf(cls);
  const root = b.add(starV2StartId(cls), '職業', 'start', 0, 700, [], { classId });
  const fan = (dist: number, deg: number) => ({ x: Math.round(dist * Math.sin((deg * Math.PI) / 180)), y: Math.round(700 - dist * Math.cos((deg * Math.PI) / 180)) });
  CLASS_SKILLS.filter(s => s.className === cls).sort((a, c) => a.classLevel - c.classLevel).forEach((skill, i) => {
    const deg = -60 + i * 20;
    const [boostText, branchText] = SKILL_EXTENSIONS[skill.id] ?? ['—', '—'];
    const at = (dist: number, d: number) => fan(dist, d);
    const lvl = (id: string, dist: number, d: number) => {
      const p = at(dist, d);
      return b.add(id, `${skill.name} 等級 +1`, 'point', p.x, p.y, [{ ...eff(`skill:${skill.id}:level`, `${skill.name} 等級`, 1), text: `${skill.name} 等級 +1` }], { classId });
    };
    const lp = at(300, deg);
    const learn = b.add(`${cls}-m${i}-learn`, skill.name, 'point', lp.x, lp.y,
      [{ ...eff(`skill:${skill.id}:learn`, `${skill.name} 生效`, 1), text: `學會 ${skill.name}` }],
      { classId, requiredLevel: skill.requiredLevel, showLabel: true });
    b.link(root, learn);
    const o1 = lvl(`${cls}-m${i}-o1`, 520, deg - 5);
    const o2 = lvl(`${cls}-m${i}-o2`, 740, deg - 5);
    const bp = at(960, deg - 5);
    const boost = b.add(`${cls}-m${i}-boost`, `${skill.name}・強化`, 'constellation', bp.x, bp.y, [rule(`skill:${skill.id}:boost`, boostText)], { classId });
    b.link(learn, o1); b.link(o1, o2); b.link(o2, boost);
    const brp = at(520, deg + 5);
    const branch = b.add(`${cls}-m${i}-branch`, `${skill.name}・分支`, 'constellation', brp.x, brp.y, [rule(`skill:${skill.id}:branch`, branchText)], { classId });
    const b1 = lvl(`${cls}-m${i}-b1`, 740, deg + 5);
    const b2 = lvl(`${cls}-m${i}-b2`, 960, deg + 5);
    b.link(learn, branch); b.link(branch, b1); b.link(b1, b2);
  });
  if (cls === 'warrior') {
    const dual = b.add('warrior-dual', '雙持', 'point', 0, 400, [rule('dualWield', '左手可裝備單手武器（雙持）')], { classId, requiredLevel: 30, showLabel: true });
    b.link(root, dual);
    b.link(dual, b.add('warrior-dual-bonus', '雙持精通', 'constellation', 0, 180, [eff('weapon:雙持:atk', '雙持時攻擊力', 8, '%'), eff('weapon:雙持:aspd', '雙持時攻速', 3, '%')], { classId }));
  }
  return { nodes: b.nodes, edges: b.edges };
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
