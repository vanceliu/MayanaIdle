import { Container } from 'pixi.js';
import { worldToScreen, getEntityDepth } from '../utils/isometric';
import type { Position } from '../../models/mapControl';
import type { Appearance } from '../../models/appearance';
import { createDefaultAppearance, normalizeAppearance } from '../../models/appearance';
import { PawnSprite } from './pawn/PawnSprite';
import { toPawnLook } from './pawn/drawPawn';
import { weaponAimFromDelta, type WeaponAttack } from './pawn/weaponGeometry';
import { HitReaction } from './hitReaction';
import { DASH_ART, LEAP_DASH_ART, dashAfterimages, dashOffset, dashTotalMs, type DashArt } from '../ui/skillFx';

/** 地面標記沿用原本圓點的藍 —— 剪影本身沒有敵我資訊，那個區分不能消失 */
const PLAYER_MARKER = 0x4dabf7;
/** 隊友的地面標記（§ 97.7.1 只渲染自己與隊友）：綠色，與自己的藍區分 */
export const TEAMMATE_MARKER = 0x51cf66;

/**
 * 玩家：RimWorld 式無腳剪影（`04-character.md` § 4.10）。
 * 朝向由位移推算，不另存狀態（`40-pixijs-migration.md` § 10）。
 */
export class PlayerEntity {
  public container: Container;
  private pawn: PawnSprite;
  /** 被打到時往後彈（§ 48.7.6）。位置每幀重設，所以偏移疊在 `updatePosition()` 裡 */
  private readonly hitReaction = new HitReaction();
  /** 突進演出走到第幾毫秒（§ 48.7.8）。`Infinity` ＝ 沒在演 */
  private dashElapsed = Infinity;
  /** 起點減落點的螢幕位移 */
  private dashFromX = 0;
  private dashFromY = 0;
  /** 突進途中收到的出手，到點才揮 */
  private pendingAttack: WeaponAttack | null = null;

  constructor(appearance: Appearance = createDefaultAppearance(), marker: number = PLAYER_MARKER) {
    this.container = new Container();
    /* 舊角色的 appearance 可能少欄位，一律收乾淨再用 —— 缺欄位會畫成 undefined 色 */
    this.pawn = new PawnSprite(toPawnLook(normalizeAppearance(appearance)), marker);
    this.container.addChild(this.pawn.container);
  }

  /** 角色換人或改外觀時呼叫。同造型不會重烘貼圖 */
  setAppearance(appearance: Appearance): void {
    this.pawn.setLook(toPawnLook(normalizeAppearance(appearance)));
  }

  /**
   * 出手時轉向目標（攻擊方向與角色朝向要一致）。
   * 這一幀稍後的 `updatePosition()` 會把它套上去，並壓過移動方向。
   */
  faceToward(from: Position, to: Position): void {
    this.pawn.faceToward(from.x, from.y, to.x, to.y);
  }

  /**
   * 出手：轉向目標並演出武器（`48-vfx.md` § 48.6）。
   *
   * 沒有裝武器（或裝的是副手類）時退回只轉向 —— 空手不畫武器。
   */
  playAttack(from: Position, to: Position, weapon: Omit<WeaponAttack, 'aim'> | null): void {
    const aim = weaponAimFromDelta(to.x - from.x, to.y - from.y);
    if (aim === null) return;
    if (!weapon) {
      this.faceToward(from, to);
      return;
    }
    if (this.dashing) {
      this.faceToward(from, to);
      this.pendingAttack = { ...weapon, aim };
      return;
    }
    this.pawn.attack({ ...weapon, aim });
  }

  /**
   * 突進（`48-vfx.md` § 48.7.8）。判定已在落點，畫面從起點演過去。
   * `fromSx/fromSy` ＝ 起點減落點的螢幕位移。
   */
  playDash(fromSx: number, fromSy: number, leap = false): void {
    this.dashFromX = fromSx;
    this.dashFromY = fromSy;
    this.dashElapsed = 0;
    this.dashArt = leap ? LEAP_DASH_ART : DASH_ART;
  }

  /** 這次位移用哪一組演出：突進或躍擊 */
  private dashArt: DashArt = DASH_ART;

  private get dashing(): boolean {
    return this.dashElapsed < dashTotalMs(this.dashArt);
  }

  /** Debuff 染色（§ 48.8.2）。`null` ＝ 恢復原色 */
  setTint(tint: number | null): void {
    this.pawn.setTint(tint);
  }

  /**
   * 被打到（§ 48.7.6）。方向是**從攻擊者指向自己**，被打飛才是那個方向。
   */
  hit(dirX: number, dirY: number): void {
    this.hitReaction.hit(dirX, dirY);
  }

  /** 每幀推進武器演出與受擊反應 */
  update(deltaMs: number): void {
    if (this.dashElapsed !== Infinity) {
      this.dashElapsed += deltaMs;
      if (!this.dashing) {
        this.dashElapsed = Infinity;
        if (this.pendingAttack) this.pawn.attack(this.pendingAttack);
        this.pendingAttack = null;
      }
    }
    this.pawn.update(deltaMs);
    this.hitReaction.update(deltaMs);
    this.pawn.setFlash(this.hitReaction.flashAlpha);
  }

  updatePosition(pos: Position, elevation = 0): void {
    const { sx, sy } = worldToScreen(pos.x, pos.y, elevation);
    const dash = this.dashElapsed === Infinity
      ? { x: 0, y: 0 }
      : dashOffset(this.dashElapsed, this.dashFromX, this.dashFromY, this.dashArt);
    this.container.x = sx + this.hitReaction.offsetX + dash.x;
    this.container.y = sy + this.hitReaction.offsetY + dash.y;
    this.pawn.setGhosts(this.dashElapsed === Infinity ? [] : dashAfterimages(this.dashElapsed, this.dashArt).map(g => {
      const o = dashOffset(g.elapsedMs, this.dashFromX, this.dashFromY, this.dashArt);
      return { x: o.x - dash.x, y: o.y - dash.y, alpha: g.alpha };
    }));
    this.container.zIndex = getEntityDepth(pos, elevation);
    this.pawn.updateFacingFrom(pos.x, pos.y);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
