/**
 * 技能特效的形狀（`48-vfx.md` § 48.7.7）。數字在 `geometry.ts`。
 *
 * ── 每幀重建幾何 ──
 * `34-ui-guidelines.md` § 34.9.1 的「狀態沒變就不重建」只適用常駐物件。
 * 代價由同時存在的實例上限壓住（`SkillFxManager.MAX_ACTIVE`）。
 * **不可改用 scale 動畫**：描邊寬度會跟著放大。
 *
 * ── 一律 Graphics，不用 filter ──
 * § 48.2：掛 filter 的容器每個都是一個額外 render pass。
 *
 * **所有函式都在局部座標作畫**，原點＝該次演出的錨點（腳下或命中點）；
 * 位置由呼叫端設在 `Graphics` 的 transform 上。
 */
import type { Graphics } from 'pixi.js';
import type { ProjectileShape } from '../projectileStyle';
import { WEAPON_HANDLE_COLOR } from '../../entities/pawn/weaponGeometry';
import {
  clamp01, easeOutCubic, easeOutQuad, fadeAfter, lighten, tilesToGroundRadius,
  MARK_COLORS, EMBLEM_COLORS, STAT_LABEL_TEXT,
  type AuraParams, type BoltParams, type BurstParams, type CastParams,
  type CrackParams, type DotTickParams, type PillarParams,
  type DropParams, type EmblemKind, type EmblemParams, type HealParams,
  type ImpactParams, type MarkKind, type MarkParams, type NovaParams,
  type ShieldKind, type ShieldParams, type TravelParams, type WhirlParams, type ConeParams,
} from './geometry';
import { TILE_W, TILE_H } from '../../utils/isometric';

/** 地面上的圈一律 2:1 橢圓（§ 48.7.5） */
function groundRing(
  g: Graphics, cx: number, cy: number, tiles: number, width: number, color: number, alpha: number,
): void {
  if (alpha <= 0 || tiles <= 0) return;
  const { rx, ry } = tilesToGroundRadius(tiles);
  g.ellipse(cx, cy, rx, ry).stroke({ width, color, alpha });
}

/** 飛斧的柄色，與武器剪影的握把同色 */
const AXE_HANDLE_COLOR = Number.parseInt(WEAPON_HANDLE_COLOR.slice(1), 16);

/**
 * 投射物的頭部 —— 與 `Projectile.ts` 的外型規則同一套（§ 42.4）：
 * 箭矢給物理與弓技，彈丸給其他遠程技能。
 */
export function drawProjectileHead(
  g: Graphics, x: number, y: number, shape: ProjectileShape,
  color: number, size: number, angle: number, alpha = 1,
): void {
  if (shape === 'lance') {
    /*
     * 長槍：比箭長、比箭粗，槍頭是細長的菱形。
     * 與箭的差別必須夠明顯 —— 兩者在 20px 下都是「一根往前的東西」，
     * 只差幾 px 的話玩家分不出冰槍與火焰箭。
     */
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const w = size * 0.16;
    const q = (lx: number, ly: number) => ({ x: x + lx * cos - ly * sin, y: y + lx * sin + ly * cos });
    g.poly([q(size, 0), q(size * 0.45, -w * 1.9), q(size * 0.62, 0), q(size * 0.45, w * 1.9)])
      .fill({ color, alpha });
    g.poly([q(size * 0.55, -w), q(-size, -w), q(-size, w), q(size * 0.55, w)])
      .fill({ color, alpha });
    return;
  }

  if (shape === 'axe') {
    /* 斧頭朝 angle 方向：柄沿軸線、單刃在 +y 側；color 是斧刃，柄固定木色 */
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const p = (lx: number, ly: number) => ({ x: x + lx * cos - ly * sin, y: y + lx * sin + ly * cos });
    const shaftW = size * 0.09;
    g.poly([p(-size * 0.5, -shaftW), p(size * 0.5, -shaftW), p(size * 0.5, shaftW), p(-size * 0.5, shaftW)])
      .fill({ color: AXE_HANDLE_COLOR, alpha });
    g.poly([p(size * 0.48, 0), p(size * 0.62, size * 0.42), p(size * 0.18, size * 0.46), p(size * 0.24, 0)])
      .fill({ color, alpha });
    return;
  }

  if (shape === 'arrow') {
    const headW = size * 0.35;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    /* 箭是有方向的，所以每個頂點都要自己轉 —— 圓形彈丸不需要 */
    const p = (lx: number, ly: number) => ({ x: x + lx * cos - ly * sin, y: y + lx * sin + ly * cos });
    g.poly([
      p(size, 0), p(size * 0.4, -headW), p(size * 0.5, 0), p(size * 0.4, headW),
    ]).fill({ color, alpha });
    const a = p(-size * 0.9, -headW * 0.15);
    const b = p(size * 0.5, -headW * 0.15);
    const c = p(size * 0.5, headW * 0.15);
    const d = p(-size * 0.9, headW * 0.15);
    g.poly([a, b, c, d]).fill({ color, alpha });
  } else {
    g.circle(x, y, size).fill({ color, alpha });
  }
}

/* ═══════════════════════════════════════════════════════════
   § 48.7 技能特效
   ═══════════════════════════════════════════════════════════ */

/** 起手：地面環向內收，帶幾條上升短線 */
export function drawCast(g: Graphics, p: CastParams, color: number, t: number): void {
  const k = easeOutQuad(t);
  const a = p.alpha * fadeAfter(t, 0.55);
  const r = p.r0 + (p.r1 - p.r0) * k;
  groundRing(g, 0, 0, r, p.lineW, color, a);
  /* 同色系的亮版壓在環上 —— 單一純色的環讀起來是一條膠帶，有亮部才有厚度 */
  groundRing(g, 0, 0, r, p.lineW * 0.4, lighten(color, p.light), a * 0.9);

  for (let i = 0; i < p.spokes; i++) {
    const ang = (i / p.spokes) * Math.PI * 2 + Math.PI / p.spokes;
    const { rx, ry } = tilesToGroundRadius(p.r0 * (1 - k * 0.5));
    const x = Math.cos(ang) * rx;
    const y = Math.sin(ang) * ry - k * p.spokeRise;
    g.moveTo(x, y).lineTo(x, y - p.spokeLen * (1 - k * 0.6))
      .stroke({ width: p.lineW, color, alpha: a * 0.8, cap: 'round' });
  }
}

/**
 * 飛行段。錨點＝發射點，`dx/dy` 是到目標的位移。
 * 拖尾是同一條直線上往回退的幾個點，不另外記錄歷史位置。
 */
export function drawTravel(
  g: Graphics, p: TravelParams, color: number, t: number,
  dx: number, dy: number, shape: ProjectileShape, arc = 0,
): void {
  const size = shape === 'arrow' ? p.arrowLen : shape === 'axe' ? p.axeLen : p.headSize;
  /* 飛斧依飛行距離自轉，往右飛順時針、往左逆時針；其餘指向目標 */
  const angle = shape === 'axe'
    ? (dx >= 0 ? 1 : -1) * (t * Math.hypot(dx, dy) / p.axeSpinPx) * Math.PI * 2 - Math.PI / 2
    : Math.atan2(dy, dx);
  /* 拱起：兩端貼齊，中段抬最高。一律往畫面上方，不隨方向翻 */
  const at = (u: number) => ({ x: dx * u, y: dy * u - arc * Math.sin(u * Math.PI) });

  /* 飛斧不拖尾：自轉已經交代了動向 */
  for (let i = shape === 'axe' ? 0 : p.trail; i >= 1; i--) {
    const tt = t - i * p.trailGap;
    if (tt <= 0) continue;
    const f = 1 - i / (p.trail + 1);
    const q = at(tt);
    /* 尾巴一律畫成點 —— 一整排小箭矢讀起來是一群箭，不是一支箭的殘影 */
    g.circle(q.x, q.y, Math.max(0.6, p.headSize * (p.trailShrink + (1 - p.trailShrink) * f)))
      .fill({ color, alpha: p.trailAlpha * f });
  }

  const head = at(t);
  drawProjectileHead(g, head.x, head.y, shape, color, size, angle);
  if (shape === 'axe') return;
  /* 亮核：沒有它彈丸是一顆平的圓點，分不出「中心」 */
  g.circle(head.x, head.y, p.headSize * 0.45).fill({ color: lighten(color, p.light), alpha: 0.95 });
}

/**
 * 電弧：兩點之間的一段鋸齒（§ 48.7.3 的連鎖）。
 * 錨點＝起點，`dx/dy` 是到終點的位移。
 *
 * **整條一次出現**，不是從頭長到尾 —— 電就是一瞬間的事；
 * 慢慢長出去讀起來是雷射，那是另一回事。
 */
export function drawBolt(
  g: Graphics, p: BoltParams, color: number, t: number, dx: number, dy: number,
): void {
  const len = Math.hypot(dx, dy) || 1;
  /* 垂直於連線的方向，鋸齒往這兩邊歪 */
  const nx = -dy / len;
  const ny = dx / len;
  /* 中途換一次形狀 */
  const phase = t < p.crackleAt ? 0 : 1;
  const alpha = 1 - t;

  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= p.segments; i++) {
    const f = i / p.segments;
    /* 兩端要對準目標，所以歪的幅度在中段最大、兩頭收斂到 0 */
    const taper = Math.sin(f * Math.PI);
    /* 決定性的鋸齒：低差異序列，不用亂數（每次重播要一樣） */
    const seed = (i + 1) * 0.6180339887 + phase * 0.3183098862;
    const j = ((seed - Math.floor(seed)) * 2 - 1) * p.jitter * taper;
    pts.push({ x: dx * f + nx * j, y: dy * f + ny * j });
  }

  const stroke = (width: number, c: number, a: number) => {
    if (a <= 0) return;
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke({ width, color: c, alpha: a, cap: 'round', join: 'round' });
  };

  /* 由外而內：光暈 → 本體 → 中間那條更亮更細的芯 */
  for (let i = p.glow; i >= 1; i--) {
    stroke(p.lineW * (1 + i * (p.glowWidthMul - 1)), color,
      alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow)));
  }
  stroke(p.lineW, color, alpha);
  stroke(p.lineW * 0.4, lighten(color, p.light), alpha);
}

/**
 * 地裂：從施法者往目標裂開的地縫（地裂術）。
 * 錨點＝施法者，`dx/dy` 是到目標的位移。**跟著投射物一起長**。
 */
export function drawCrack(
  g: Graphics, p: CrackParams, color: number, t: number, dx: number, dy: number,
): void {
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const grow = clamp01(t / p.fadeAt);
  const alpha = fadeAfter(t, p.fadeAt);
  if (alpha <= 0) return;

  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= p.segments; i++) {
    const f = (i / p.segments) * grow;
    /* 決定性的歪斜，與電弧同一個做法（低差異序列，不用亂數） */
    const seed = (i + 1) * 0.6180339887;
    const j = ((seed - Math.floor(seed)) * 2 - 1) * p.jitter;
    /* 地縫是貼在地上的，垂直方向要壓扁成等距的 2:1 */
    pts.push({ x: dx * f + nx * j, y: dy * f + ny * j * 0.5 });
  }

  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.stroke({ width: p.lineW, color, alpha, cap: 'round', join: 'round' });

  /* 沿路噴起的碎石 —— 只有一條線讀起來是畫在地上的，不是裂開的 */
  for (let i = 0; i < p.chips; i++) {
    const f = ((i + 0.5) / p.chips) * grow;
    if (f <= 0) continue;
    const seed = (i + 3) * 0.7548776662;
    const side = (seed - Math.floor(seed)) * 2 - 1;
    g.circle(dx * f + nx * side * p.jitter * 1.6,
      dy * f + ny * side * p.jitter * 0.8 - p.chipR * 2,
      p.chipR).fill({ color: lighten(color, p.light), alpha });
  }
}

/**
 * 火柱：命中之後從地上竄起的柱子（炎柱）。
 * **竄起快、消失慢** —— 慢慢升起讀起來是電梯。
 */
export function drawPillar(
  g: Graphics, p: PillarParams, color: number, t: number,
): void {
  const rise = clamp01(t / p.riseT);
  const h = p.height * easeOutCubic(rise);
  const alpha = fadeAfter(t, p.riseT + (1 - p.riseT) * 0.25);
  if (alpha <= 0 || h <= 0) return;

  const wBot = p.width / 2;
  const wTop = wBot * (1 - p.taper);

  /* 柱身：下寬上窄的梯形。垂直的長方形讀起來是一塊板子 */
  g.poly([
    { x: -wBot, y: 0 },
    { x: wBot, y: 0 },
    { x: wTop, y: -h },
    { x: -wTop, y: -h },
  ]).fill({ color, alpha: alpha * 0.85 });
  /* 內焰：中間一道更亮更窄的，少了它整根是一塊平的色塊 */
  g.poly([
    { x: -wBot * 0.42, y: 0 },
    { x: wBot * 0.42, y: 0 },
    { x: wTop * 0.42, y: -h * 0.92 },
    { x: -wTop * 0.42, y: -h * 0.92 },
  ]).fill({ color: lighten(color, p.light), alpha });

  /* 腳下一圈，柱子才像從地上長出來而不是浮著 */
  groundRing(g, 0, 0, p.baseR, p.baseW, lighten(color, p.light * 0.6), alpha);
}

/** 命中點：中心閃點＋放射火花＋擴散環 */
export function drawImpact(
  g: Graphics, p: ImpactParams, color: number, t: number, crit: boolean,
  accent: number | null = null, minimal = false,
): void {
  const s = (crit ? p.critScale : 1) * (minimal ? p.normalScale : 1);
  /*
   * 暴擊的整段比較長，但**元素色的部分照原本的絕對時間收掉**。
   * 留下來的尾巴只給暴擊專屬的衝擊環與星芒。
   */
  const bt = crit ? clamp01(t * p.critDurationMul) : t;
  const k = easeOutCubic(bt);
  const a = fadeAfter(bt, 0.35);

  const lit = lighten(color, p.light);
  /* 中心是最亮的地方 */
  g.circle(0, 0, p.flashR * s * (1 - k * 0.7)).fill({ color, alpha: a });
  g.circle(0, 0, p.flashR * s * (1 - k * 0.7) * 0.55).fill({ color: lit, alpha: a });

  const rr = (p.ringR0 + (p.ringR1 - p.ringR0) * k) * s;
  g.circle(0, 0, rr).stroke({ width: p.ringW, color, alpha: a * 0.85 });
  g.circle(0, 0, rr).stroke({ width: p.ringW * 0.4, color: lit, alpha: a * 0.8 });

  /* 帶 debuff 時，隔一根換成點綴色 —— 全換掉會讓玩家以為技能屬性變了 */
  const accentEvery = accent !== null && p.accentRatio > 0
    ? Math.max(1, Math.round(1 / p.accentRatio))
    : 0;

  for (let i = 0; i < p.sparks; i++) {
    const ang = (i / p.sparks) * Math.PI * 2;
    const near = (p.ringR0 + p.sparkLen * 0.3) * s * k;
    const far = near + p.sparkLen * s * (1 - k * 0.5);
    const c = accentEvery && i % accentEvery === 0 ? accent! : color;
    g.moveTo(Math.cos(ang) * near, Math.sin(ang) * near * 0.7)
      .lineTo(Math.cos(ang) * far, Math.sin(ang) * far * 0.7)
      .stroke({ width: p.sparkW, color: c, alpha: a, cap: 'round' });
    /* 火花尖端點一下亮版 —— 讀起來才是「飛出去的火星」而不是一根短線 */
    g.circle(Math.cos(ang) * far, Math.sin(ang) * far * 0.7, p.sparkW * 0.6)
      .fill({ color: lighten(c, p.light), alpha: a });
  }

  /*
   * 點綴色的小點：飛得比火花慢、掉得比較低 ——
   * 流血讀起來就是這幾顆濺出去的東西，跟著火花一起直線飛出去就不像了。
   */
  if (accent !== null) {
    for (let i = 0; i < p.accentFlecks; i++) {
      const ang = (i / p.accentFlecks) * Math.PI * 2 + 0.5;
      const d = p.ringR1 * s * k * 0.7;
      g.circle(Math.cos(ang) * d, Math.sin(ang) * d * 0.6 + k * p.accentFleckR * 3, p.accentFleckR)
        .fill({ color: accent, alpha: a });
    }
  }

  /* 暴擊的衝擊環（§ 48.7.6）—— 顏色不動，數字那邊已經黃了（§ 42.3） */
  if (crit && t < p.critRingT) {
    const ck = easeOutCubic(t / p.critRingT);
    g.circle(0, 0, p.ringR1 * s * 1.5 * ck)
      .stroke({ width: p.critRingW, color: 0xffffff, alpha: (1 - ck) * 0.8 });
  }

  /*
   * 暴擊的星芒：四根又長又尖的白刺，一瞬間張開再收掉。
   *
   * 星芒是白色細長三角，與圓環、元素色短火花三者形狀互不重複。
   * **畫三角形，不可用圓頭線段。**
   */
  if (crit && t < p.critSpikeT) {
    const sk = easeOutCubic(t / p.critSpikeT);
    const a = (1 - sk) * 0.95;
    const len = p.critSpikeLen * s * sk;
    const half = p.critSpikeW * s * (1 - sk * 0.7) / 2;
    for (let i = 0; i < p.critSpikes; i++) {
      const ang = (i / p.critSpikes) * Math.PI * 2 + Math.PI / p.critSpikes;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      g.poly([
        { x: cos * len, y: sin * len * 0.75 },
        { x: -sin * half, y: cos * half * 0.75 },
        { x: sin * half, y: -cos * half * 0.75 },
      ]).fill({ color: 0xffffff, alpha: a });
    }
  }
}

/** 範圍爆：地面環擴到 `aoeRadius` 格 */
export function drawBurst(
  g: Graphics, p: BurstParams, color: number, t: number, radiusTiles: number,
): void {
  const maxR = radiusTiles * p.radiusMul;

  for (let i = 0; i < p.rings; i++) {
    const tt = (t - i * p.ringDelay) / (1 - i * p.ringDelay);
    if (tt <= 0) continue;
    const k = easeOutCubic(tt);
    const ra = fadeAfter(tt, 0.25) * (1 - i * 0.25);
    groundRing(g, 0, 0, maxR * k, p.ringW, color, ra);
    groundRing(g, 0, 0, maxR * k, p.ringW * 0.35, lighten(color, p.light), ra * 0.9);
  }

  const fa = fadeAfter(t, 0.15);
  g.circle(0, 0, p.flashR * (1 - easeOutCubic(t) * 0.6)).fill({ color, alpha: fa });

  /* 碎片沿地面的橢圓飛出去，不是往四面八方 —— 往上飛的碎片讀起來是爆炸不是範圍 */
  for (let i = 0; i < p.shards; i++) {
    const ang = (i / p.shards) * Math.PI * 2 + 0.2;
    const k = easeOutCubic(t);
    const { rx, ry } = tilesToGroundRadius(maxR * 0.75 * k);
    const x = Math.cos(ang) * rx;
    const y = Math.sin(ang) * ry;
    const len = p.shardLen * (1 - k * 0.5);
    g.moveTo(x, y).lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len * 0.5)
      .stroke({ width: p.shardW, color, alpha: fadeAfter(t, 0.3) * 0.9, cap: 'round' });
  }
}

/** 自身中心爆：只有環，沒有碎片 —— 半徑 10 格的碎片會鋪滿整個畫面 */
export function drawNova(
  g: Graphics, p: NovaParams, color: number, t: number, radiusTiles: number,
): void {
  const maxR = radiusTiles * p.radiusMul;
  for (let i = 0; i < p.rings; i++) {
    const tt = (t - i * p.ringDelay) / (1 - i * p.ringDelay);
    if (tt <= 0) continue;
    const k = easeOutCubic(tt);
    const ra = fadeAfter(tt, 0.2) * (1 - i * 0.22);
    groundRing(g, 0, 0, maxR * k, p.ringW, color, ra);
    groundRing(g, 0, 0, maxR * k, p.ringW * 0.35, lighten(color, p.light), ra * 0.9);
  }
  g.circle(0, 0, p.flashR * (1 - easeOutCubic(t) * 0.8)).fill({ color, alpha: fadeAfter(t, 0.1) });
}

/** 扇形弧線切成幾段 */
const CONE_SEGMENTS = 16;

/** 世界格位移 → 螢幕位移（等距投影） */
const worldToScreenDelta = (wx: number, wy: number) => ({ x: (wx - wy) * (TILE_W / 2), y: (wx + wy) * (TILE_H / 2) });

/**
 * 扇形範圍。錨點＝施法者腳下；`dx/dy` 為往目標的螢幕位移，扇形在世界格座標展開再投影回螢幕。
 * 底色扇形往外長、弧線依序推出、邊線與碎石點出範圍。
 */
export function drawCone(
  g: Graphics, p: ConeParams, color: number, t: number,
  lengthTiles: number, angleDeg: number, dx: number, dy: number,
): void {
  /* 螢幕位移 → 世界方向 */
  const wx = (dx / (TILE_W / 2) + dy / (TILE_H / 2)) / 2;
  const wy = (dy / (TILE_H / 2) - dx / (TILE_W / 2)) / 2;
  const dir = Math.atan2(wy, wx);
  const half = (angleDeg * Math.PI) / 360;
  const len = lengthTiles * p.radiusMul;
  const light = lighten(color, p.light);
  const at = (r: number, a: number) => worldToScreenDelta(Math.cos(a) * r, Math.sin(a) * r);
  const arcPoints = (r: number) => Array.from({ length: CONE_SEGMENTS + 1 }, (_, i) => at(r, dir - half + (2 * half * i) / CONE_SEGMENTS));

  const grow = easeOutCubic(clamp01(t / 0.35));
  const fade = fadeAfter(t, 0.45);
  if (grow > 0 && fade > 0) {
    const pts = arcPoints(len * grow);
    g.poly([{ x: 0, y: 0 }, ...pts]).fill({ color, alpha: p.fillAlpha * fade });
    const l = at(len * grow, dir - half);
    const r = at(len * grow, dir + half);
    g.moveTo(0, 0).lineTo(l.x, l.y).stroke({ width: p.edgeW, color: light, alpha: 0.8 * fade });
    g.moveTo(0, 0).lineTo(r.x, r.y).stroke({ width: p.edgeW, color: light, alpha: 0.8 * fade });
  }

  for (let i = 0; i < p.arcs; i++) {
    const tt = (t - i * p.arcDelay) / (1 - i * p.arcDelay);
    if (tt <= 0) continue;
    const pts = arcPoints(len * easeOutCubic(tt));
    const a = fadeAfter(tt, 0.3) * (1 - i * 0.22);
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({ width: p.arcW, color, alpha: a });
    g.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
    g.stroke({ width: p.arcW * 0.35, color: light, alpha: a * 0.9 });
  }

  /* 碎石：固定分布在扇形內，往上彈起再落下 */
  for (let i = 0; i < p.chips; i++) {
    const u = (i + 0.5) / p.chips;
    const r = len * (0.35 + 0.6 * ((i * 7) % p.chips) / p.chips);
    const q = at(r * grow, dir - half + 2 * half * u);
    const hop = Math.sin(clamp01(t / 0.7) * Math.PI) * 10;
    g.circle(q.x, q.y - hop, p.chipR).fill({ color: light, alpha: fade });
  }
}

/** 刃光切成幾段畫：段數少會看得出折線，多了只是多畫 */
const WHIRL_BLADE_SEGMENTS = 14;

/** 引導旋轉斬的總長：最後一下的時點加上收尾 */
export function whirlDurationMs(p: WhirlParams, ticks: number, tickMs: number): number {
  return Math.max(0, ticks - 1) * tickMs + Math.max(p.tailMs, p.pulseMs, p.fadeMs);
}

/**
 * 引導旋轉斬。錨點＝角色腳下。
 *
 * 三層：判定範圍的地面環、繞著角色轉的刃光（外圈＋內圈）、每一下命中的衝擊波。
 * 刃光順時針轉，頭亮尾淡；最後一下之後再轉 `fadeMs` 才收掉。
 */
export function drawWhirl(
  g: Graphics, p: WhirlParams, color: number, t: number,
  radiusTiles: number, ticks: number, tickMs: number,
): void {
  const totalMs = whirlDurationMs(p, ticks, tickMs);
  const ms = t * totalMs;
  const spinEnd = Math.max(0, ticks - 1) * tickMs + p.fadeMs;
  const env = clamp01(ms / p.fadeMs) * (ms < spinEnd ? 1 : 1 - clamp01((ms - spinEnd) / p.fadeMs));
  const light = lighten(color, p.light);

  if (p.floorAlpha > 0) groundRing(g, 0, 0, radiusTiles, p.floorW, color, p.floorAlpha * env);

  if (env > 0) {
    const outer = tilesToGroundRadius(radiusTiles * p.radiusMul);
    const head = (ms / 1000) * p.rps * Math.PI * 2;
    const arc = (p.arcDeg * Math.PI) / 180;
    const rings = p.innerRatio > 0 ? [1, p.innerRatio] : [1];
    rings.forEach((scale, ring) => {
      const rx = outer.rx * scale;
      const ry = outer.ry * scale;
      /* 內圈錯開半個間隔，兩圈的刃光才不會疊在同一個角度 */
      const offset = ring === 0 ? 0 : Math.PI / Math.max(1, p.blades);
      const ringAlpha = p.bladeAlpha * env * (ring === 0 ? 1 : 0.7);
      for (let b = 0; b < p.blades; b++) {
        const a0 = head + offset + (b * Math.PI * 2) / p.blades;
        for (let i = 0; i < WHIRL_BLADE_SEGMENTS; i++) {
          const u0 = i / WHIRL_BLADE_SEGMENTS;
          const u1 = (i + 1) / WHIRL_BLADE_SEGMENTS;
          const x0 = Math.cos(a0 - arc * u0) * rx;
          const y0 = Math.sin(a0 - arc * u0) * ry - p.lift;
          const x1 = Math.cos(a0 - arc * u1) * rx;
          const y1 = Math.sin(a0 - arc * u1) * ry - p.lift;
          const fade = 1 - u0;
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({
            width: Math.max(0.6, p.bladeW * scale * fade),
            color: i < 2 ? light : color,
            alpha: ringAlpha * fade,
            cap: 'round',
          });
        }
      }
    });
  }

  for (let k = 0; k < ticks; k++) {
    const u = (ms - k * tickMs) / p.pulseMs;
    if (u <= 0 || u >= 1) continue;
    const maxR = radiusTiles * p.pulseRadiusMul;
    for (let i = 0; i < p.pulseRings; i++) {
      const tt = (u - i * p.pulseRingDelay) / (1 - i * p.pulseRingDelay);
      if (tt <= 0) continue;
      const ra = fadeAfter(tt, 0.2) * (1 - i * 0.22);
      groundRing(g, 0, 0, maxR * easeOutCubic(tt), p.pulseW, color, ra);
      groundRing(g, 0, 0, maxR * easeOutCubic(tt), p.pulseW * 0.35, light, ra * 0.9);
    }
    g.circle(0, -p.lift, p.pulseFlashR * (1 - easeOutCubic(u) * 0.8)).fill({ color: light, alpha: fadeAfter(u, 0.1) });
  }
}

/**
 * 落下型。錨點＝落點。
 * 預示環全程都在，落下的東西還沒到就先讓玩家知道會落在哪。
 */
export function drawDrop(
  g: Graphics, p: DropParams, color: number, t: number,
  shape: ProjectileShape = 'circle',
): void {
  groundRing(g, 0, 0, p.telegraphR, p.telegraphW, color, 0.3 + 0.5 * t);

  /* 斜著落下（`fallTiltX`）—— 垂直落下讀起來像從天花板掉，不是飛過來砸下去 */
  const at = (u: number) => {
    const k = u * u; // 加速落下
    return { x: p.fallTiltX * (1 - k), y: p.fallFromY * (1 - k) };
  };

  for (let i = p.trail; i >= 1; i--) {
    const tt = t - i * p.trailGap;
    if (tt <= 0) continue;
    const f = 1 - i / (p.trail + 1);
    const q = at(tt);
    g.circle(q.x, q.y, Math.max(0.6, p.headSize * f)).fill({ color, alpha: 0.45 * f });
  }

  const head = at(clamp01(t));
  if (shape === 'circle') {
    g.circle(head.x, head.y, p.headSize).fill({ color, alpha: 1 });
  } else {
    /*
     * 箭與長槍要**指著落點**，不是指著飛行方向的反向 ——
     * 落下的東西頭朝下，尾巴在上面。角度由起點到落點算。
     */
    const angle = Math.atan2(-p.fallFromY, -p.fallTiltX);
    drawProjectileHead(g, head.x, head.y, shape, color, p.headSize * 2.6, angle);
  }
}

/** 治癒：光點上升 */
export function drawHeal(g: Graphics, p: HealParams, color: number, t: number): void {
  const a = fadeAfter(t, 0.6);
  groundRing(g, 0, 0, p.ringR, p.ringW, color, a * 0.7 * (1 - t * 0.5));

  for (let i = 0; i < p.motes; i++) {
    /* 每顆光點錯開起飛時間 */
    const tt = clamp01((t - (i / p.motes) * 0.35) / 0.65);
    if (tt <= 0) continue;
    const ang = (i / p.motes) * Math.PI * 2;
    const x = Math.cos(ang) * p.spread * (0.4 + tt * 0.6);
    const y = -tt * p.rise;
    const mr = p.moteR * (1 - tt * 0.4);
    g.circle(x, y, mr).fill({ color, alpha: (1 - tt) * a });
    g.circle(x, y, mr * 0.5).fill({ color: lighten(color, p.light), alpha: (1 - tt) * a });
  }
}

/* ═══════════════════════════════════════════════════════════
   § 48.8 Buff／Debuff 場上特效
   ═══════════════════════════════════════════════════════════ */

/**
 * 施加的那一下：腳下環往上擴一次。
 * 顏色只有藍（buff）與紅（debuff）兩種，由呼叫端決定（§ 48.8.1）。
 */
export function drawAura(g: Graphics, p: AuraParams, color: number, t: number): void {
  const k = easeOutCubic(t);
  const a = fadeAfter(t, 0.45);
  groundRing(g, 0, -p.rise * k, p.r0 + (p.r1 - p.r0) * k, p.lineW, color, a);

  for (let i = 0; i < p.motes; i++) {
    const ang = (i / p.motes) * Math.PI * 2 + 0.4;
    const { rx, ry } = tilesToGroundRadius(p.r1 * 0.7);
    const mx = Math.cos(ang) * rx * k;
    const my = Math.sin(ang) * ry * k - p.rise * k * 1.3;
    g.circle(mx, my, p.moteR).fill({ color, alpha: a * 0.9 });
    g.circle(mx, my, p.moteR * 0.5).fill({ color: lighten(color, p.light), alpha: a * 0.9 });
  }
}

/**
 * Buff 徽記：頭上浮一個符號，升一小段後消失（§ 48.8.1）。
 *
 * 三拍與護盾球同一個節奏（浮出 → 停 → 淡掉），但**停的那一拍長得多** ——
 * 環只要讀出「有東西上身」，符號要讀出「上的是哪一類」，後者需要時間。
 *
 * 顏色由呼叫端給（buff 一律藍，§ 48.8.1），不吃技能元素。
 */
export function drawEmblem(
  g: Graphics, p: EmblemParams, kind: EmblemKind, color: number, t: number,
): void {
  const formEnd = p.formT;
  const holdEnd = p.formT + p.holdT;

  let scale: number;
  let alpha: number;
  let progress: number;
  /** 畫到幾成 —— 依筆畫顯示的符號靠它一筆一筆長出來 */
  let drawT: number;

  if (t < formEnd) {
    const k = easeOutCubic(t / formEnd);
    scale = p.fromScale + (1 - p.fromScale) * k;
    alpha = k;
    progress = k * 0.25;
    drawT = t / formEnd;
  } else if (t < holdEnd) {
    scale = 1;
    alpha = 1;
    progress = 0.25 + ((t - formEnd) / p.holdT) * 0.4;
    drawT = 1;
  } else {
    const k = easeOutCubic((t - holdEnd) / (1 - holdEnd));
    scale = 1;
    alpha = 1 - k;
    progress = 0.65 + k * 0.35;
    drawT = 1;
  }

  /*
   * 整段緩緩往上飄 —— 停在原地的符號讀起來像 UI，飄起來才像特效。
   * **水滴相反：從高處加速落下來**，往上飄的水滴就不是水滴了。
   */
  const cy = kind === 'poison'
    ? p.y - p.poisonFall * (1 - progress * progress)
    : p.y - p.rise * progress;
  const c = EMBLEM_COLORS[kind] ?? color;

  switch (kind) {
    case 'sword': drawSwordGlyph(g, p, c, cy, scale, alpha); break;
    case 'haste': drawHasteGlyph(g, p, c, cy, scale, alpha); break;
    case 'poison': drawPoisonGlyph(g, p, c, cy, scale, alpha); break;
    case 'crit': drawCritGlyph(g, p, c, cy, scale, alpha, drawT); break;
    case 'flame': drawFlameGlyph(g, p, c, cy, scale, alpha, t); break;
    case 'statAgi':
    case 'statStr': drawStatGlyph(g, p, kind, c, cy, scale, alpha); break;
  }
}

/**
 * 假發光的一條線：由外而內疊幾層愈來愈細、愈來愈實的描邊。
 *
 * 由外往內畫是必要的 —— 反過來的話寬的那層會蓋掉本體，只剩一團糊。
 */
function glowLine(
  g: Graphics, p: EmblemParams, color: number, alpha: number, width: number,
  from: { x: number; y: number }, to: { x: number; y: number },
): void {
  for (let i = p.glow; i >= 0; i--) {
    const w = width * (1 + i * (p.glowWidthMul - 1));
    const a = i === 0 ? alpha : alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow));
    if (a <= 0) continue;
    g.moveTo(from.x, from.y).lineTo(to.x, to.y)
      .stroke({ width: w, color, alpha: a, cap: 'round' });
  }
}

/** 淬毒：頭上一滴綠色水滴（`23-class-magic.md` § 23.7 的淬毒） */
function drawPoisonGlyph(
  g: Graphics, p: EmblemParams, color: number,
  cy: number, scale: number, alpha: number,
): void {
  if (alpha <= 0) return;

  const h = p.size * scale;
  const r = h * 0.3;
  const tipY = cy - h * 0.5;
  const bulbY = cy + h * 0.22;

  /* 光暈：同一顆水滴放大幾圈疊在後面 */
  for (let i = p.glow; i >= 1; i--) {
    g.circle(0, bulbY, r * (1 + i * 0.22))
      .fill({ color, alpha: alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow)) });
  }

  /* 水滴＝下面一顆圓 ＋ 上面收成尖的三角。尖端在上，讀起來才是「正要滴下去」 */
  g.circle(0, bulbY, r).fill({ color, alpha });
  g.poly([
    { x: 0, y: tipY },
    { x: r * 0.92, y: bulbY + r * 0.1 },
    { x: -r * 0.92, y: bulbY + r * 0.1 },
  ]).fill({ color, alpha });
  /* 高光：偏一側的小白點 */
  g.circle(-r * 0.32, bulbY - r * 0.28, r * 0.24).fill({ color: 0xffffff, alpha: alpha * 0.5 });
}

/**
 * 致命一擊：頭上一個 X，**兩筆依序畫出來**（`23-class-magic.md` § 23.7）。
 *
 */
function drawCritGlyph(
  g: Graphics, p: EmblemParams, color: number,
  cy: number, scale: number, alpha: number, drawT: number,
): void {
  if (alpha <= 0) return;

  const h = p.size * scale;
  const arm = h * 0.42;
  const w = Math.max(1, p.lineW * scale * 1.6);

  /* 第一筆走前半段，第二筆走後半段 —— 中間不留空檔，連著畫才像一筆接一筆 */
  const strokes: [{ x: number; y: number }, { x: number; y: number }][] = [
    [{ x: -arm, y: cy - arm }, { x: arm, y: cy + arm }],
    [{ x: arm, y: cy - arm }, { x: -arm, y: cy + arm }],
  ];

  strokes.forEach(([a, b], i) => {
    const t = clamp01(drawT * 2 - i);
    if (t <= 0) return;
    glowLine(g, p, color, alpha, w, a, {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  });
}

/**
 * 劍的符號。**不是 § 48.6 的武器剪影** ——
 * 那份要在 20px 下分出十種武器類型，這裡只要讀出「跟武器有關」，
 * 而且必須是 Pixi `Graphics`（剪影是 Canvas 2D 烘成的貼圖）。
 */
function drawSwordGlyph(
  g: Graphics, p: EmblemParams, color: number,
  cy: number, scale: number, alpha: number,
): void {
  if (alpha <= 0) return;

  const h = p.size * scale;
  const w = h * 0.13;
  const top = cy - h * 0.62;
  const guardY = cy + h * 0.16;
  const gripBot = cy + h * 0.38;
  const lit = lighten(color, p.light);

  const blade = (k: number) => [
    { x: 0, y: cy - h * 0.62 * k - (1 - k) * 0 },
    { x: w * k, y: top + h * 0.22 },
    { x: w * k, y: guardY },
    { x: -w * k, y: guardY },
    { x: -w * k, y: top + h * 0.22 },
  ];

  /* 發光：同一片刀身放大幾圈疊在後面（不用 filter，§ 48.2） */
  for (let i = p.glow; i >= 1; i--) {
    g.poly(blade(1 + i * 0.5))
      .fill({ color, alpha: alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow)) });
  }

  /* 劍身：兩側平行、尖端收成三角。整把朝上 —— 朝下讀起來是「插劍」＝死亡 */
  g.poly(blade(1)).fill({ color, alpha });
  /* 中間一道亮脊：純色的刀身讀起來是一片紙 */
  g.rect(-w * 0.34, top + h * 0.1, w * 0.68, guardY - top - h * 0.1)
    .fill({ color: lit, alpha: alpha * 0.9 });

  /* 護手：橫過去的一條，沒有它就只是一根釘子 */
  g.rect(-h * 0.3, guardY, h * 0.6, Math.max(1, p.lineW * scale))
    .fill({ color: lit, alpha });

  g.rect(-w * 0.7, guardY, w * 1.4, gripBot - guardY).fill({ color, alpha: alpha * 0.85 });
  g.circle(0, gripBot + w * 0.6, w * 0.9).fill({ color: lit, alpha: alpha * 0.9 });
}

/**
 * 加速的符號：往上疊的幾層人字（加速術／強化加速術）。
 *
 * **必須是疊起來的多層人字，不可用單一箭頭。** 最上層最亮，方向感靠亮度遞減帶出來。
 */
function drawHasteGlyph(
  g: Graphics, p: EmblemParams, color: number,
  cy: number, scale: number, alpha: number,
): void {
  if (alpha <= 0) return;

  const h = p.size * scale;
  const halfW = h * 0.34;
  const rise = h * 0.26;
  const gap = h * 0.3;
  const w = Math.max(1, p.lineW * scale * 1.4);

  const lit = lighten(color, p.light);

  for (let i = 0; i < p.chevrons; i++) {
    /* 由上往下畫，愈下面愈淡 —— 上亮下暗讀起來是往上竄 */
    const y = cy - h * 0.4 + i * gap;
    const a = alpha * (1 - i * 0.25);
    const stroke = (width: number, c: number, al: number) =>
      g.moveTo(-halfW, y + rise).lineTo(0, y).lineTo(halfW, y + rise)
        .stroke({ width, color: c, alpha: al, cap: 'round', join: 'round' });

    /* 發光由外而內 —— 反過來寬的那層會蓋掉本體 */
    for (let L = p.glow; L >= 1; L--) {
      stroke(w * (1 + L * (p.glowWidthMul - 1)), color,
        a * p.glowAlpha * (1 - (L - 1) / Math.max(1, p.glow)));
    }
    stroke(w, color, a);
    /* 最上面那道疊亮版，方向感更強 */
    if (i === 0) stroke(w * 0.45, lit, a);
  }
}

/**
 * 火矢附魔：頭上一團會抖的火（`23-class-magic.md` § 23.4）。
 *
 * **不抖的火讀起來是一片橘色的葉子** —— 火焰的辨識度有一半在「它在動」。
 * 形狀刻意做成**左右不對稱**：對稱的火焰讀起來是水滴，
 * 而水滴那個位置已經被淬毒占走了（§ 48.8.1）。
 */
function drawFlameGlyph(
  g: Graphics, p: EmblemParams, color: number,
  cy: number, scale: number, alpha: number, t: number,
): void {
  if (alpha <= 0) return;

  const wob = Math.sin(t * Math.PI * 2 * p.flameWobbles);
  const h = p.size * scale * (1 - p.flameFlicker * 0.5 * wob);
  const w = p.size * scale * 0.3 * (1 + p.flameFlicker * wob);

  /* 由下往上一圈，左右刻意不對稱 —— 右側鼓、左側收 */
  const body = (k: number): { x: number; y: number }[] => [
    { x: 0, y: cy + h * 0.42 * k },
    { x: w * k, y: cy + h * 0.16 * k },
    { x: w * 0.72 * k, y: cy - h * 0.08 * k },
    { x: w * 0.95 * k, y: cy - h * 0.3 * k },
    { x: 0, y: cy - h * 0.58 * k },
    { x: -w * 0.6 * k, y: cy - h * 0.22 * k },
    { x: -w * 0.88 * k, y: cy + h * 0.04 * k },
    { x: -w * k, y: cy + h * 0.2 * k },
  ];

  for (let i = p.glow; i >= 1; i--) {
    g.poly(body(1 + i * 0.18))
      .fill({ color, alpha: alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow)) });
  }
  g.poly(body(1)).fill({ color, alpha });
  /* 內焰：中間那撮比較亮 */
  g.poly(body(0.5)).fill({ color: 0xffdd66, alpha: alpha * 0.85 });
}

/**
 * 六個字母的**筆畫描邊字型**（A G I S T R），只夠寫 `AGI` 與 `STR`。
 *
 * 座標在 −0.5 ~ 0.5 的方框內，由呼叫端縮放。用描邊而不是 `Text` 物件：
 * 為了兩個字串讓特效層多支援一種節點（外加字型載入與貼圖）不划算，
 * 而且描邊在任何縮放下都不會糊。
 */
const LETTER_STROKES: Record<string, number[][][]> = {
  A: [[[-0.5, 0.5], [0, -0.5], [0.5, 0.5]], [[-0.26, 0.12], [0.26, 0.12]]],
  G: [[
    [0.5, -0.28], [0.22, -0.5], [-0.2, -0.5], [-0.5, -0.24],
    [-0.5, 0.24], [-0.2, 0.5], [0.22, 0.5], [0.5, 0.26], [0.5, 0.05], [0.1, 0.05],
  ]],
  I: [[[0, -0.5], [0, 0.5]], [[-0.24, -0.5], [0.24, -0.5]], [[-0.24, 0.5], [0.24, 0.5]]],
  S: [[
    [0.46, -0.32], [0.14, -0.5], [-0.2, -0.5], [-0.46, -0.3],
    [-0.4, -0.04], [0.36, 0.08], [0.46, 0.3], [0.14, 0.5], [-0.2, 0.5], [-0.46, 0.32],
  ]],
  T: [[[-0.5, -0.5], [0.5, -0.5]], [[0, -0.5], [0, 0.5]]],
  R: [
    [[-0.4, 0.5], [-0.4, -0.5], [0.18, -0.5], [0.44, -0.3], [0.18, -0.06], [-0.4, -0.06]],
    [[-0.02, -0.06], [0.44, 0.5]],
  ],
};

/**
 * 屬性提升：頭上寫 `AGI ↑` / `STR ↑`，整組往上飄（§ 48.8.1）。
 *
 * **文字比抽象符號直接** —— 玩家不用學「藍色的粉＝敏捷」，看字就知道。
 * 箭頭放在右邊而不是把整組再往上推：方向感靠箭頭講，位移講的是「這是特效」。
 */
function drawStatGlyph(
  g: Graphics, p: EmblemParams, kind: EmblemKind, color: number,
  cy: number, scale: number, alpha: number,
): void {
  if (alpha <= 0) return;

  const text = STAT_LABEL_TEXT[kind] ?? '';
  const h = p.labelH * scale;
  const w = p.labelW * scale;
  const gap = p.labelGap * scale;
  const aw = p.arrowW * scale;
  const ah = p.arrowH * scale;
  const agap = p.arrowGap * scale;
  const sw = Math.max(1, p.labelStrokeW * scale);
  const lit = lighten(color, p.light);

  /* 文字加箭頭一起置中 —— 只置中文字的話整組看起來偏左 */
  const textW = text.length * w + (text.length - 1) * gap;
  const totalW = textW + agap + aw;
  let x = -totalW / 2;

  const stroke = (pts: number[][], sx: number, width: number, c: number, a: number) => {
    g.moveTo(sx + pts[0][0] * w, cy + pts[0][1] * h);
    for (let i = 1; i < pts.length; i++) g.lineTo(sx + pts[i][0] * w, cy + pts[i][1] * h);
    g.stroke({ width, color: c, alpha: a, cap: 'round', join: 'round' });
  };

  for (const ch of text) {
    const paths = LETTER_STROKES[ch];
    if (paths) {
      const cx = x + w / 2;
      for (const pts of paths) {
        /* 光暈先畫，本體壓在上面 */
        for (let i = p.glow; i >= 1; i--) {
          stroke(pts, cx, sw * (1 + i * (p.glowWidthMul - 1)), color,
            alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow)));
        }
        stroke(pts, cx, sw, lit, alpha);
      }
    }
    x += w + gap;
  }

  /* 往上的箭頭：一根桿加一個頭 */
  const ax = x + agap + aw / 2;
  const top = cy - ah / 2;
  const bot = cy + ah / 2;
  for (let i = p.glow; i >= 1; i--) {
    const a = alpha * p.glowAlpha * (1 - (i - 1) / Math.max(1, p.glow));
    g.moveTo(ax, bot).lineTo(ax, top)
      .stroke({ width: sw * (1 + i * (p.glowWidthMul - 1)), color, alpha: a, cap: 'round' });
  }
  g.moveTo(ax, bot).lineTo(ax, top).stroke({ width: sw, color: lit, alpha, cap: 'round' });
  g.poly([
    { x: ax, y: top - ah * 0.16 },
    { x: ax - aw / 2, y: top + ah * 0.2 },
    { x: ax + aw / 2, y: top + ah * 0.2 },
  ]).fill({ color: lit, alpha });
}

/**
 * 暈眩的頭頂星星（§ 48.8.3）。`t` 是循環相位（0~1），不是進度。
 * 只有暈眩有頭頂標記 —— 十隻怪各掛三個小圖形，讀不出任何東西。
 */
export function drawMark(g: Graphics, p: MarkParams, kind: MarkKind, t: number): void {
  const color = MARK_COLORS[kind];
  if (kind === 'root') {
    drawRootMark(g, p, color, t);
    return;
  }
  for (let i = 0; i < p.stars; i++) {
    const ang = t * Math.PI * 2 + (i / p.stars) * Math.PI * 2;
    /* 星星繞的是橢圓，不是正圓 */
    g.star(Math.cos(ang) * p.orbitR, p.starY + Math.sin(ang) * p.orbitR * 0.4, 4, p.starR, p.starR * 0.4)
      .fill({ color, alpha: 0.75 + 0.25 * Math.sin(ang) });
  }
}

/**
 * 定身的腳下藤蔓（§ 48.8.3）：貼地的 2:1 環，環上長出幾根往內收的藤蔓纏住腳。
 * 原點是腳底。高度每個循環（`orbitMs`）微微起伏一次，讀起來是「還纏著」而不是一張貼圖。
 */
function drawRootMark(g: Graphics, p: MarkParams, color: number, t: number): void {
  const pulse = 1 + p.rootPulse * Math.sin(t * Math.PI * 2);
  const rx = p.rootRingR;
  const ry = rx * 0.5;
  g.ellipse(0, 0, rx, ry).stroke({ width: p.rootLineW, color, alpha: p.rootAlpha * 0.7 });

  const h = p.rootVineH * pulse;
  for (let i = 0; i < p.rootVines; i++) {
    const ang = (i / p.rootVines) * Math.PI * 2 + Math.PI / p.rootVines;
    const bx = Math.cos(ang) * rx;
    const by = Math.sin(ang) * ry;
    const tx = bx * (1 - p.rootCurl);
    const ty = by * (1 - p.rootCurl) - h;
    /* 控制點往外推，藤蔓先向外鼓再收進來 —— 直線讀起來是柵欄 */
    g.moveTo(bx, by)
      .quadraticCurveTo(bx * 1.25, by - h * 0.55, tx, ty)
      .stroke({ width: p.rootLineW, color, alpha: p.rootAlpha, cap: 'round' });
    g.circle(tx, ty, p.rootLineW * 0.9).fill({ color, alpha: p.rootAlpha });
  }
}

/**
 * 球形罩的三個構件。護盾與破裂共用同一份。
 *
 * 圓外框 ＋ 2:1 的赤道 ＋ 貼地的底環，三者缺一不可。
 */
function shieldSphere(
  g: Graphics, p: ShieldParams, color: number, r: number, alphaMul: number,
): void {
  const cy = p.cy;

  /* 發光先畫 —— 疊在本體上面會把球糊掉 */
  for (let i = p.glow; i >= 1; i--) {
    const a = p.glowAlpha * alphaMul * (1 - (i - 1) / Math.max(1, p.glow));
    if (a <= 0) continue;
    g.circle(0, cy, r).stroke({
      width: p.lineW * (1 + i * (p.glowWidthMul - 1)), color, alpha: a,
    });
  }

  if (p.fillAlpha > 0) g.circle(0, cy, r).fill({ color, alpha: p.fillAlpha * alphaMul });
  g.circle(0, cy, r).stroke({ width: p.lineW, color, alpha: p.rimAlpha * alphaMul });
  /* 白色鑲邊貼在外緣，讓球有厚度 —— 純色的圓讀起來是一張剪出來的色紙 */
  if (p.inlayW > 0) {
    g.circle(0, cy, r + p.lineW * 0.55)
      .stroke({ width: p.inlayW, color: 0xffffff, alpha: p.inlayAlpha * alphaMul });
  }
  /* 赤道：球中央的水平切面，等距下是 2:1 */
  g.ellipse(0, cy, r, r * 0.5).stroke({ width: p.lineW * 0.8, color, alpha: p.equatorAlpha * alphaMul });
  /* 底環：球與地面相接的那一圈，讓球站得住而不是浮著 */
  g.ellipse(0, 0, r * 0.82, r * 0.41).stroke({ width: p.lineW * 0.8, color, alpha: p.equatorAlpha * alphaMul });
}

/**
 * 護盾／無敵掛上去的那一下（§ 48.8.3）。**一次性，三拍演完就沒了**：
 * 球長出來 → 停一下 → 撐大淡掉。
 *
 * **不留常駐的球**：護盾還在不在由 icon 表達（§ 24.8.1），場上只演「罩上來了」。
 * 收掉時撐大但**不變亮**。
 */
export function drawShield(g: Graphics, p: ShieldParams, kind: ShieldKind, t: number): void {
  const color = MARK_COLORS[kind];
  const formEnd = p.formT;
  const holdEnd = p.formT + p.holdT;

  if (t < formEnd) {
    /* 長出來：由小變大並淡入 */
    const k = easeOutCubic(t / formEnd);
    shieldSphere(g, p, color, p.r * (p.fromScale + (1 - p.fromScale) * k), k);
    return;
  }

  if (t < holdEnd) {
    shieldSphere(g, p, color, p.r, 1);
    return;
  }

  const k = easeOutCubic((t - holdEnd) / (1 - holdEnd));
  const a = 1 - k;
  shieldSphere(g, { ...p, fillAlpha: p.fillAlpha * a }, color, p.r * (1 + (p.expand - 1) * k), a);
}

/** DoT 每跳的小粒子。傷害數字顏色不歸這裡（§ 42.3 一律粉紅） */
export function drawDotTick(g: Graphics, p: DotTickParams, color: number, t: number): void {
  for (let i = 0; i < p.motes; i++) {
    const tt = clamp01((t - (i / p.motes) * 0.3) / 0.7);
    if (tt <= 0) continue;
    const ang = (i / p.motes) * Math.PI * 2 + 0.7;
    g.circle(Math.cos(ang) * p.spread * tt, -tt * p.rise, p.moteR * (1 - tt * 0.5))
      .fill({ color, alpha: (1 - tt) * 0.95 });
  }
}
