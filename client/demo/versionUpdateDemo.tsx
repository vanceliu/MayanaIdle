/**
 * 版本更新倒數（`version-update.html`）：版本不符時倒數 N 秒自動重新整理。
 * 外框用起始畫面的 class；面板內容為候選樣式，定案後寫進 `TitleScreen.tsx` 與 App.css。
 */
import { StrictMode, useCallback, useEffect, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { BuildLabel } from '../src/components/BuildLabel';
import { PATCH_NOTES } from '../src/db/seed/patchNotes';

type Style = 'text' | 'bar' | 'number';
type Phase = 'countdown' | 'fallback';
type Mismatch = 'release' | 'protocol';

const STYLES: { key: Style; label: string }[] = [
  { key: 'text', label: 'A 文字倒數' },
  { key: 'bar', label: 'B 文字＋進度條' },
  { key: 'number', label: 'C 大字秒數' },
];

const COLORS = [
  { label: '主色', value: 'var(--accent-primary)' },
  { label: '綠', value: 'var(--accent-success)' },
  { label: '次要文字', value: 'var(--text-secondary)' },
  { label: '紅（現行）', value: 'var(--accent-danger)' },
];

const TICK_MS = 100;

function useLog(): [string[], (line: string) => void] {
  const [lines, setLines] = useState<string[]>([]);
  const push = useCallback((line: string) => setLines(prev => [`${new Date().toLocaleTimeString()}  ${line}`, ...prev].slice(0, 200)), []);
  return [lines, push];
}

function headline(mismatch: Mismatch, version: string): string {
  return mismatch === 'release' ? `發現新版本 ${version}` : '連線協定已更新';
}

function PanelBody({ style, phase, mismatch, version, seconds, remainingMs, onReload }: {
  style: Style; phase: Phase; mismatch: Mismatch; version: string; seconds: number; remainingMs: number; onReload: () => void;
}) {
  if (phase === 'fallback') {
    return (
      <>
        <p className="title-status title-status-error">
          {mismatch === 'release'
            ? `自動更新沒有成功：server 是 ${version}，請手動重新整理`
            : '自動更新沒有成功，請手動重新整理'}
        </p>
        <button className="btn-primary title-enter" onClick={onReload}>重新整理</button>
      </>
    );
  }
  const left = Math.max(0, Math.ceil(remainingMs / 1000));
  const button = <button className="btn-primary title-enter" onClick={onReload}>立即重新整理</button>;
  switch (style) {
    case 'text':
      return (
        <>
          <p className="title-status update-status">{headline(mismatch, version)}，{left} 秒後自動重新整理</p>
          {button}
        </>
      );
    case 'bar':
      return (
        <>
          <p className="title-status update-status">{headline(mismatch, version)}，{left} 秒後自動重新整理</p>
          <div className="update-countdown-bar">
            <span style={{ width: `${(remainingMs / (seconds * 1000)) * 100}%` }} />
          </div>
          {button}
        </>
      );
    case 'number':
      return (
        <>
          <p className="title-status update-status">{headline(mismatch, version)}</p>
          <p className="update-countdown-number">{left}</p>
          <p className="update-hint">秒後自動重新整理</p>
          {button}
        </>
      );
  }
}

function Demo() {
  const [style, setStyle] = useState<Style>('text');
  const [color, setColor] = useState(COLORS[0].value);
  const [phase, setPhase] = useState<Phase>('countdown');
  const [mismatch, setMismatch] = useState<Mismatch>('release');
  const [version, setVersion] = useState('1.0.3');
  const [seconds, setSeconds] = useState(5);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [done, setDone] = useState(false);
  const [log, push] = useLog();

  const restart = () => {
    setElapsedMs(0);
    setDone(false);
  };
  const remainingMs = done ? 0 : Math.max(0, seconds * 1000 - elapsedMs);

  useEffect(() => {
    if (phase !== 'countdown' || done) return;
    const id = window.setTimeout(() => {
      if (elapsedMs + TICK_MS >= seconds * 1000) {
        setDone(true);
        push('倒數結束 → 自動重新整理');
      } else {
        setElapsedMs(elapsedMs + TICK_MS);
      }
    }, TICK_MS);
    return () => window.clearTimeout(id);
  }, [phase, done, elapsedMs, seconds, push]);

  const reload = () => {
    push(phase === 'countdown' ? '立即重新整理（提前）' : '手動重新整理');
    if (phase === 'countdown') setDone(true);
  };
  const pick = <T,>(set: (v: T) => void) => (v: T) => { set(v); restart(); };

  return (
    <>
      <div className="demo-controls">
        {STYLES.map(s => (
          <button key={s.key} className={s.key === style ? 'is-active' : ''} onClick={() => pick(setStyle)(s.key)}>{s.label}</button>
        ))}
      </div>
      <div className="demo-controls">
        <label>
          顏色
          <select value={color} onChange={e => setColor(e.target.value)}>
            {COLORS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <label>
          秒數 {seconds}
          <input type="range" min={3} max={10} value={seconds} onChange={e => pick(setSeconds)(Number(e.target.value))} />
        </label>
        <label>
          不符類型
          <select value={mismatch} onChange={e => pick(setMismatch)(e.target.value as Mismatch)}>
            <option value="release">發布版本</option>
            <option value="protocol">協定版本</option>
          </select>
        </label>
        <label>
          server 版本
          <input value={version} size={8} onChange={e => setVersion(e.target.value)} />
        </label>
      </div>
      <div className="demo-controls">
        <button className={phase === 'countdown' ? 'is-active' : ''} onClick={() => pick(setPhase)('countdown')}>倒數中</button>
        <button className={phase === 'fallback' ? 'is-active' : ''} onClick={() => pick(setPhase)('fallback')}>自動更新沒成功</button>
        <button onClick={restart}>重新倒數</button>
      </div>
      <div className="demo-row">
        <div className="demo-frame" style={{ '--update-color': color } as CSSProperties}>
          <div className="app title-screen">
            <div className="title-layout">
              <div className="title-main">
                <header className="title-hero">
                  <h1>瑪雅那 Idle</h1>
                  <p className="title-tagline">放置型 ARPG</p>
                  <p className="title-server">瑪雅那官方服</p>
                </header>
                <section className="title-panel">
                  <PanelBody
                    style={style} phase={phase} mismatch={mismatch} version={version}
                    seconds={seconds} remainingMs={remainingMs} onReload={reload}
                  />
                </section>
              </div>
              <aside className="title-notes" aria-label="改版資訊">
                <h2>改版資訊</h2>
                {PATCH_NOTES.slice(0, 2).map(note => (
                  <article key={note.version} className="title-note">
                    <h3>
                      <span className="title-note-version">v{note.version}</span>
                      <time className="title-note-date" dateTime={note.date}>{note.date}</time>
                    </h3>
                    <ul>{note.changes.map((line, i) => <li key={i}>{line}</li>)}</ul>
                  </article>
                ))}
              </aside>
            </div>
            <BuildLabel />
          </div>
        </div>
        <pre className="demo-log">{log.join('\n') || '（動作紀錄）'}</pre>
      </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
