/**
 * 引導旋轉斬的刃光（`48-vfx.md` § 48.7.9）：每位施法者一個 `whirl` 實例，
 * 每幀跟著施法者移動；超過一個間隔半沒有收到下一下（被暈眩打斷）就收掉。
 */
import type { SkillFxManager } from './SkillFxManager';

/** 等下一下的寬限：間隔 × 此倍率內沒來就當作引導中斷 */
const INTERRUPT_GRACE = 1.5;

interface Channel {
  handle: number;
  tickMs: number;
  lastTickAt: number;
}

export class WhirlTracker {
  private channels = new Map<number, Channel>();

  /** 第 1 下：起動刃光。同一人還有上一段沒收的先收掉 */
  start(fx: SkillFxManager, memberId: number, handle: number, tickMs: number, now: number): void {
    const prev = this.channels.get(memberId);
    if (prev) fx.stop(prev.handle);
    this.channels.set(memberId, { handle, tickMs, lastTickAt: now });
  }

  /** 第 2 下以後：記下收到的時間 */
  tick(memberId: number, now: number): void {
    const ch = this.channels.get(memberId);
    if (ch) ch.lastTickAt = now;
  }

  /** 每幀：跟著施法者（`posOf` 回傳螢幕座標，`null` ＝ 人不在了）、中斷或演完就移除 */
  sync(fx: SkillFxManager, now: number, posOf: (memberId: number) => { x: number; y: number } | null): void {
    for (const [memberId, ch] of this.channels) {
      const pos = posOf(memberId);
      const interrupted = now - ch.lastTickAt > ch.tickMs * INTERRUPT_GRACE;
      if (!fx.isActive(ch.handle) || !pos || interrupted) {
        fx.stop(ch.handle);
        this.channels.delete(memberId);
        continue;
      }
      fx.move(ch.handle, pos.x, pos.y);
    }
  }

  clear(fx: SkillFxManager): void {
    for (const ch of this.channels.values()) fx.stop(ch.handle);
    this.channels.clear();
  }
}
