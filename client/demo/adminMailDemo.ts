/**
 * 信箱補償 demo（`admin-mail.html`）：管理介面「信箱補償」分頁改為可發送道具。
 * 一封信可帶多個附件（`52-mailbox.md` § 52.3）：每列選類型（道具／天賦格），道具從全部道具搜尋挑選並指定數量。
 * 發送對象：全部角色（每隻一封）／全部帳號、指定帳號（每個帳號只領一次，寄給該帳號下次進遊戲的角色，同 § 52.2.5）／指定角色。
 * 下方「過往發送歷史」：每次發送一筆（時間、補償代號、標題、對象、附件、結果），「帶入」把該筆填回表單沿用原代號補發。
 * 寫法同 `server/src/adminPage.ts`（純字串 HTML ＋ window 事件），整合時直接搬進去。
 */
import { adminPage } from '../../server/src/adminPage';
import { ITEM_DEFINITIONS } from '../src/db/seed';

const style = adminPage('Demo', '0').match(/<style>([\s\S]*?)<\/style>/)![1];
document.head.insertAdjacentHTML('beforeend', `<style>${style}
.att { display: grid; grid-template-columns: 90px minmax(0, 1fr) 110px auto; gap: 8px; align-items: start; padding: 8px 0; border-bottom: 1px solid #262665; }
.att-pick { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.att-pick select { width: 100%; }
.att-amt { display: flex; flex-direction: column; gap: 4px; }
.att-amt input { width: 100%; }
.summary { margin: 10px 0; padding: 8px 10px; background: var(--bg-inset); border-radius: var(--radius-sm); }
@media (max-width: 640px) { .att { grid-template-columns: 1fr 1fr; } .att-pick { grid-column: 1 / -1; order: 3; } }
</style>`);

const CATEGORY_LABELS: Record<string, string> = {
  potion: '藥水', scroll: '卷軸', material: '材料', dungeon: '副本道具', spellbook: '魔法書', other: '其他',
};
const ITEMS = ITEM_DEFINITIONS.map(i => ({ id: i.id, name: i.name, category: i.category }));
const ACCOUNTS = [{ id: 11, username: 'maya' }, { id: 12, username: 'ironwall' }, { id: 13, username: 'shadow' }];
const CHARACTERS = [
  { id: 1, name: '瑪雅射手', userId: 11 }, { id: 2, name: '鐵壁', userId: 12 }, { id: 3, name: '星火', userId: 11 },
  { id: 4, name: '影刃', userId: 13 }, { id: 5, name: '小祭司', userId: 13 },
];
const usernameOf = (userId: number) => ACCOUNTS.find(a => a.id === userId)?.username ?? '?';

type TargetMode = 'all' | 'allAccounts' | 'account' | 'character';
const TARGET_HINTS: Record<TargetMode, string> = {
  all: '目前所有角色各寄一封。',
  allAccounts: '目前所有帳號各領一次：寄給各帳號下次進遊戲的角色（在線就寄給目前的角色），同帳號其他角色不再發。',
  account: '整個帳號只領一次：寄給該帳號下次進遊戲的角色（在線就寄給目前的角色），同帳號其他角色不再發。',
  character: '只寄給這一隻角色。',
};

interface Attachment { type: 'item' | 'talent_slot'; q: string; cat: string; itemId: number | null; amount: number; tier: number }
interface HistoryEntry { at: number; sourceKey: string; title: string; mode: TargetMode; targetId: string; atts: Attachment[]; result: string }
const S: { atts: Attachment[]; msg: string; mode: TargetMode; targetId: string; history: HistoryEntry[] } = {
  atts: [newAtt()], msg: '', mode: 'all', targetId: '',
  history: [
    { at: Date.parse('2026-12-21T22:10:00+08:00'), sourceKey: 'compensation-2026-12-21', title: '12/21 維修延長補償', mode: 'all', targetId: '',
      atts: [{ ...newAtt(), itemId: 133, amount: 10 }], result: '寄出 5 封' },
    { at: Date.parse('2026-12-23T15:02:00+08:00'), sourceKey: 'bug-auction-1223', title: '拍賣場交付異常補償', mode: 'character', targetId: '4',
      atts: [{ ...newAtt(), type: 'talent_slot', tier: 3 }, { ...newAtt(), itemId: 3, amount: 50 }], result: '寄出 1 封' },
  ],
};

function newAtt(): Attachment {
  return { type: 'item', q: '', cat: '', itemId: null, amount: 1, tier: 1 };
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const itemName = (id: number | null) => ITEMS.find(i => i.id === id)?.name ?? '';

function matches(a: Attachment) {
  const q = a.q.trim().toLowerCase();
  return ITEMS.filter(i => (!a.cat || i.category === a.cat) && (!q || i.name.toLowerCase().includes(q) || String(i.id) === q));
}

function attRow(a: Attachment, k: number): string {
  const typeSel = `<select onchange="setAtt(${k}, 'type', this.value)">` +
    `<option value="item"${a.type === 'item' ? ' selected' : ''}>道具</option>` +
    `<option value="talent_slot"${a.type === 'talent_slot' ? ' selected' : ''}>天賦格</option></select>`;
  const remove = `<button class="danger" onclick="removeAtt(${k})"${S.atts.length === 1 ? ' disabled' : ''}>移除</button>`;
  if (a.type === 'talent_slot') {
    return `<div class="att">${typeSel}<div class="att-pick"><select onchange="setAtt(${k}, 'tier', this.value)">` +
      [1, 2, 3, 4].map(t => `<option value="${t}"${a.tier === t ? ' selected' : ''}>T${t} 天賦格</option>`).join('') +
      `</select></div><div class="att-amt"><span class="hint">數量固定 1</span></div>${remove}</div>`;
  }
  const list = matches(a);
  const options = list.map(i => `<option value="${i.id}"${a.itemId === i.id ? ' selected' : ''}>${esc(i.name)}　#${i.id}（${CATEGORY_LABELS[i.category] ?? i.category}）</option>`).join('');
  const picked = a.itemId !== null && !list.some(i => i.id === a.itemId)
    ? `<option value="${a.itemId}" selected>${esc(itemName(a.itemId))}　#${a.itemId}（不在篩選結果）</option>` : '';
  return `<div class="att">${typeSel}<div class="att-pick">` +
    `<div class="row" style="margin:0"><select onchange="setAtt(${k}, 'cat', this.value)"><option value="">全部分類</option>` +
    Object.entries(CATEGORY_LABELS).map(([v, l]) => `<option value="${v}"${a.cat === v ? ' selected' : ''}>${l}</option>`).join('') + '</select>' +
    `<input id="q${k}" style="flex:1;min-width:120px" placeholder="搜尋名稱或 id" value="${esc(a.q)}" oninput="setAtt(${k}, 'q', this.value)"></div>` +
    `<select size="6" onchange="setAtt(${k}, 'itemId', this.value)">${picked}${options}</select>` +
    `<span class="hint">符合 ${list.length} / ${ITEMS.length} 項${a.itemId !== null ? '，已選：' + esc(itemName(a.itemId)) : '，尚未選擇'}</span></div>` +
    `<div class="att-amt"><input type="number" min="1" step="1" value="${a.amount}" oninput="setAtt(${k}, 'amount', this.value)"><span class="hint">數量</span></div>${remove}</div>`;
}

function targetSelect(): string {
  if (S.mode === 'all' || S.mode === 'allAccounts') return '';
  const list = S.mode === 'account'
    ? ACCOUNTS.map(a => [String(a.id), `${a.username}（#${a.id}，角色：${CHARACTERS.filter(c => c.userId === a.id).map(c => c.name).join('、')}）`])
    : CHARACTERS.map(c => [String(c.id), `${c.name}（#${c.id}，帳號 ${usernameOf(c.userId)}）`]);
  return `<select onchange="setTargetId(this.value)"><option value="">請選擇</option>` +
    list.map(([v, l]) => `<option value="${v}"${S.targetId === v ? ' selected' : ''}>${esc(l)}</option>`).join('') + '</select>';
}

function targetLabel(mode: TargetMode, targetId: string): string {
  if (mode === 'all') return '全部角色';
  if (mode === 'allAccounts') return '全部帳號';
  if (mode === 'account') return `帳號 ${usernameOf(Number(targetId))}`;
  return `角色 ${CHARACTERS.find(c => String(c.id) === targetId)?.name ?? '?'}（#${targetId}）`;
}

const attText = (atts: Attachment[]) => atts.map(a => (a.type === 'talent_slot' ? `T${a.tier} 天賦格` : `${itemName(a.itemId)} ×${a.amount}`)).join('、');
const timeText = (ms: number) => new Date(ms).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function historyPanel(): string {
  return '<h2>過往發送歷史</h2><div class="panel">' +
    (S.history.length === 0 ? '<div class="hint">尚無發送紀錄</div>'
      : '<table><tr><th>時間</th><th>補償代號</th><th>標題</th><th>對象</th><th>附件</th><th>結果</th><th></th></tr>' +
        [...S.history].reverse().map(h => `<tr><td>${timeText(h.at)}</td><td>${esc(h.sourceKey)}</td><td>${esc(h.title)}</td>` +
          `<td>${esc(targetLabel(h.mode, h.targetId))}</td><td>${esc(attText(h.atts))}</td><td>${esc(h.result)}</td>` +
          `<td><button onclick="reuseHistory(${S.history.indexOf(h)})">帶入</button></td></tr>`).join('') + '</table>') +
    '<div class="hint" style="margin-top:6px">「帶入」把這筆的標題、代號、對象、附件填回上方表單；沿用同一代號補發時，已收到的對象自動跳過。</div></div>';
}

function summary(): string {
  const parts = S.atts.map(a => (a.type === 'talent_slot' ? `T${a.tier} 天賦格` : a.itemId === null ? '（未選道具）' : `${esc(itemName(a.itemId))} ×${a.amount}`));
  return `附件：${parts.join('、')}`;
}

function render(focus?: string) {
  const app = document.getElementById('app')!;
  app.innerHTML = '<div class="tabs"><button class="tab">線上玩家</button><button class="tab">帳號</button><button class="tab">角色查詢</button>' +
    '<button class="tab active">信箱補償</button><button class="tab">備份</button><button class="tab">設定</button></div>' +
    '<div class="panel">' +
    '<div class="hint">同一個補償代號，每個角色（指定帳號、全部帳號時為每個帳號）只會收到一次；信刪掉也不會重發。一封信可帶多個附件；道具領取時查背包容量，放不下整封擋下（52-mailbox.md § 52.4）。</div>' +
    '<div class="row" style="margin-top:8px"><input id="mtitle" placeholder="信件標題" style="flex:1;min-width:200px"></div>' +
    '<div class="row"><input id="mkey" placeholder="補償代號（例：compensation-2026-12）" style="flex:1;min-width:200px"></div>' +
    '<div class="row"><span>發送對象</span><select onchange="setTarget(this.value)">' +
    ([['all', '全部角色'], ['allAccounts', '全部帳號'], ['account', '指定帳號'], ['character', '指定角色']] as const)
      .map(([v, l]) => `<option value="${v}"${S.mode === v ? ' selected' : ''}>${l}</option>`).join('') + '</select>' +
    targetSelect() + `<span class="hint">${TARGET_HINTS[S.mode]}</span></div>` +
    '<h2>附件</h2>' + S.atts.map(attRow).join('') +
    '<div class="row" style="margin-top:8px"><button onclick="addAtt()">＋ 新增附件</button></div>' +
    `<div class="summary">${summary()}</div>` +
    '<button onclick="doSendMail()">發送</button>' +
    (S.msg ? `<div class="msg${S.msg.startsWith('✗') ? ' err' : ''}">${S.msg}</div>` : '') + '</div>' +
    historyPanel();
  if (focus) {
    const input = document.getElementById(focus) as HTMLInputElement | null;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }
}

const w = window as unknown as Record<string, unknown>;
w.setAtt = (k: number, key: keyof Attachment, value: string) => {
  const a = S.atts[k];
  if (key === 'type') a.type = value as Attachment['type'];
  else if (key === 'q') a.q = value;
  else if (key === 'cat') a.cat = value;
  else if (key === 'itemId') a.itemId = Number(value);
  else if (key === 'amount') a.amount = Math.max(0, Math.floor(Number(value) || 0));
  else if (key === 'tier') a.tier = Number(value);
  if (key === 'amount') { document.querySelector('.summary')!.innerHTML = summary(); return; }
  keepInputs(() => render(key === 'q' ? `q${k}` : undefined));
};
w.setTarget = (mode: TargetMode) => { S.mode = mode; S.targetId = ''; keepInputs(render); };
w.setTargetId = (id: string) => { S.targetId = id; };
w.addAtt = () => { S.atts.push(newAtt()); keepInputs(render); };
w.removeAtt = (k: number) => { S.atts.splice(k, 1); keepInputs(render); };
w.doSendMail = () => {
  const title = (document.getElementById('mtitle') as HTMLInputElement).value.trim();
  const sourceKey = (document.getElementById('mkey') as HTMLInputElement).value.trim();
  const bad = !title ? '標題不可為空' : !sourceKey ? '補償代號不可為空'
    : (S.mode === 'account' || S.mode === 'character') && !S.targetId ? '請選擇發送對象'
    : S.atts.some(a => a.type === 'item' && a.itemId === null) ? '有附件尚未選擇道具'
      : S.atts.some(a => a.type === 'item' && a.amount < 1) ? '數量至少 1' : '';
  if (bad) { S.msg = '✗ ' + bad; keepInputs(render); return; }
  const items = S.atts.map(a => (a.type === 'talent_slot' ? { type: 'talent_slot', slotTier: a.tier } : { type: 'item', itemId: a.itemId, amount: a.amount }));
  const target = S.mode === 'all' || S.mode === 'allAccounts' ? { kind: S.mode } : { kind: S.mode, id: Number(S.targetId) };
  const result = S.mode === 'allAccounts'
    ? `已登記 ${ACCOUNTS.length} 個帳號，各帳號下次進遊戲的角色收到（同一個代號每個帳號只發一次）`
    : S.mode === 'account'
    ? `帳號 ${usernameOf(Number(S.targetId))}：已登記，該帳號下次進遊戲的角色收到（同一個代號每個帳號只發一次）`
    : `已發送 ${S.mode === 'all' ? CHARACTERS.length : 1} 封（已收過這個代號的自動跳過）`;
  S.msg = `（demo）會送出：${esc(JSON.stringify({ title, sourceKey, target, items }))}<br>${result}`;
  S.history.push({ at: Date.now(), sourceKey, title, mode: S.mode, targetId: S.targetId, atts: S.atts.map(a => ({ ...a })),
    result: S.mode === 'allAccounts' ? `登記 ${ACCOUNTS.length} 個帳號` : S.mode === 'account' ? '登記 1 個帳號' : `寄出 ${S.mode === 'all' ? CHARACTERS.length : 1} 封` });
  keepInputs(render);
};
w.reuseHistory = (i: number) => {
  const h = S.history[i];
  S.mode = h.mode; S.targetId = h.targetId; S.atts = h.atts.map(a => ({ ...a })); S.msg = '';
  render();
  (document.getElementById('mtitle') as HTMLInputElement).value = h.title;
  (document.getElementById('mkey') as HTMLInputElement).value = h.sourceKey;
  window.scrollTo(0, 0);
};

/** 重繪時保留標題與補償代號輸入 */
function keepInputs(fn: () => void) {
  const title = (document.getElementById('mtitle') as HTMLInputElement | null)?.value ?? '';
  const key = (document.getElementById('mkey') as HTMLInputElement | null)?.value ?? '';
  fn();
  (document.getElementById('mtitle') as HTMLInputElement).value = title;
  (document.getElementById('mkey') as HTMLInputElement).value = key;
}

render();
