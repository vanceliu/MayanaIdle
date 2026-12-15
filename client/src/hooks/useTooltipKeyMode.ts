import { useSyncExternalStore } from 'react';

/**
 * 裝備 tooltip 的按鍵模式（`34-ui-guidelines.md` § 34.2）：
 * 不按＝一般；按住 Alt（Mac 為 Option）＝數值區間；按住 Ctrl+Alt（Mac 為 Control+Option）＝詞綴敘述。
 *
 * - 全域監聽在第一次訂閱時掛上、不再移除：tooltip 開啟前就按住的鍵也要算到
 * - Alt 單鍵的預設行為一律擋掉：Windows 瀏覽器／Electron 會把焦點移到選單列
 * - `pointermove` 以 `altKey`／`ctrlKey` 校正；視窗失焦一律視為放開（Alt+Tab 切走收不到 keyup）
 */
export type TooltipKeyMode = 'none' | 'range' | 'detail';

let mode: TooltipKeyMode = 'none';
let installed = false;
const listeners = new Set<() => void>();

function setMode(next: TooltipKeyMode): void {
  if (next === mode) return;
  mode = next;
  for (const l of listeners) l();
}

const modeOf = (e: { altKey: boolean; ctrlKey: boolean }): TooltipKeyMode =>
  (e.altKey ? (e.ctrlKey ? 'detail' : 'range') : 'none');

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Alt' && e.key !== 'Control') return;
  if (e.key === 'Alt') e.preventDefault();
  setMode(modeOf(e));
}

function onPointerMove(e: PointerEvent): void {
  setMode(modeOf(e));
}

function onBlur(): void {
  setMode('none');
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('blur', onBlur);
}

function subscribe(onChange: () => void): () => void {
  install();
  listeners.add(onChange);
  return () => { listeners.delete(onChange); };
}

export function useTooltipKeyMode(): TooltipKeyMode {
  return useSyncExternalStore(subscribe, () => mode, () => 'none');
}

/** 測試用：回到不按 */
export function resetTooltipKeyMode(): void {
  mode = 'none';
}
