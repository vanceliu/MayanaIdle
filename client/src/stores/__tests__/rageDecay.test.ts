/**
 * 戰士怒氣減少（`23-class-magic.md` § 23.9）：只看距上次獲得怒氣多久，與附近有沒有怪物無關。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetTestDb } from '../../testing/testDb';
import { useGameStore, talentInitReady } from '../gameStore';
import { defaultSession } from '../session';
import { markRageGain } from '../../models/rage';

if (typeof globalThis.window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = {
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

const rage = () => useGameStore.getState().character!.rage;

describe('戰士怒氣減少', () => {
  beforeEach(async () => {
    resetTestDb();
    useGameStore.setState({ phase: 'title', userId: null, characterList: [], character: null, bagItems: [] });
    await useGameStore.getState().initUser();
    await useGameStore.getState().createCharacter('Rage', 'warrior', { STR: 2, AGI: 0, VIT: 2, SPI: 0, INT: 0, CHA: 0 });
    useGameStore.getState().stopPersistentLoop();
    await talentInitReady();
    useGameStore.setState({ character: { ...useGameStore.getState().character!, rage: 50 }, activeEffects: [] });
    defaultSession.loop.rageIdleMs = 0;
    // 旁邊有怪也照樣減少
    defaultSession.mapControl.setState({ playerPosition: { x: 5, y: 5 } } as never);
    defaultSession.mapMonster.setState({ monsters: [{ id: 'm1', position: { x: 6, y: 5 } }] } as never);
  });

  it('1.5 秒內不減，之後每秒 5', () => {
    useGameStore.getState().tickRegen(1000);
    expect(rage()).toBe(50);
    useGameStore.getState().tickRegen(1000);
    expect(rage()).toBe(47.5);
    useGameStore.getState().tickRegen(1000);
    expect(rage()).toBe(42.5);
  });

  it('獲得怒氣後重新計時', () => {
    useGameStore.getState().tickRegen(2000);
    expect(rage()).toBe(47.5);
    markRageGain(defaultSession.loop);
    useGameStore.getState().tickRegen(1000);
    expect(rage()).toBe(47.5);
    useGameStore.getState().tickRegen(1000);
    expect(rage()).toBe(45);
  });
});
