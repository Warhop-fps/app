/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 속 운영자 콘솔 화면(docs/ADMIN_INGAME_PLAN.md 7.3). 왼쪽 아래 터미널 모양 창: 흘러가는 기록과 입력 한 줄.
 *          운영자 탭(#spectate=…&op=1)에서만 세션이 붙인다. ` 키로 열고 닫고, Esc로 닫고, 위/아래로 지난 명령, Tab으로 명령 이름을 채운다.
 *          닫혀 있으면 키와 포인터 잠금을 건드리지 않는다. 열려 있으면 입력칸이 키를 가져가 게임 키가 눌리지 않는다.
 */
/**
 *   const con = createOpConsole({ run, complete, title });
 *   // run(line) → Promise<{ lines:[{ text, tone }], clear?, exit? }>   (js/game/op-commands.js createOpRunner)
 *   // complete(prefix) → { done, matches }                          (completeCommand)
 *   con.print('글', 'ok') · con.open() · con.close() · con.toggle() · con.isOpen() · con.dispose()
 *   o.onExit() = exit 명령. o.onToggle(open) = 열고 닫을 때
 */
import { t } from '../core/i18n.js';

export const OP_CONSOLE_UI = Object.freeze({
  keep: 400,        // 남겨 두는 기록 줄
  history: 50,      // 지난 명령 수
  key: 'Backquote'  // 열고 닫는 키
});

const TONES = new Set(['info', 'ok', 'err', 'dim', 'head', 'cmd']);

export function createOpConsole(o = {}) {
  const doc = o.doc || globalThis.document;
  const win = o.win || globalThis.window;
  const run = typeof o.run === 'function' ? o.run : async () => ({ lines: [] });
  const complete = typeof o.complete === 'function' ? o.complete : null;
  let opened = false, busy = false, disposed = false;
  const history = [];
  let hIdx = -1, draft = '';

  const el = doc.createElement('section');
  el.className = 'sk-opc';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('room.op.title'));
  const head = doc.createElement('div');
  head.className = 'sk-opc-head';
  const ttl = doc.createElement('span');
  ttl.className = 'sk-opc-title';
  ttl.textContent = o.title || t('room.op.title');
  const keys = doc.createElement('span');
  keys.className = 'sk-opc-keys';
  keys.textContent = t('room.op.keys');
  head.append(ttl, keys);
  const log = doc.createElement('div');
  log.className = 'sk-opc-log';
  log.setAttribute('aria-live', 'polite');
  const form = doc.createElement('form');
  form.className = 'sk-opc-form';
  const prompt = doc.createElement('span');
  prompt.className = 'sk-opc-prompt';
  prompt.textContent = '>';
  const field = doc.createElement('input');
  field.className = 'sk-opc-input';
  field.type = 'text';
  field.maxLength = 200;
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.placeholder = t('room.op.placeholder');
  field.setAttribute('aria-label', t('room.op.placeholder'));
  form.append(prompt, field);
  el.append(head, log, form);
  (doc.body || doc.documentElement).appendChild(el);

  function print(text, tone) {
    if (disposed) return;
    const row = doc.createElement('div');
    row.className = 'sk-opc-line' + (TONES.has(tone) ? ' is-' + tone : '');
    row.textContent = String(text == null ? '' : text);
    log.appendChild(row);
    while (log.childNodes.length > OP_CONSOLE_UI.keep) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }
  function clear() { while (log.firstChild) log.removeChild(log.firstChild); }

  function open() {
    if (disposed || opened) return;
    opened = true;
    el.hidden = false;
    if (typeof o.onToggle === 'function') o.onToggle(true);
    try { field.focus({ preventScroll: true }); } catch (_) { field.focus(); }
    log.scrollTop = log.scrollHeight;
  }
  function close() {
    if (disposed || !opened) return;
    opened = false;
    el.hidden = true;
    try { field.blur(); } catch (_) { /* noop */ }
    if (typeof o.onToggle === 'function') o.onToggle(false);
  }
  function toggle() { if (opened) close(); else open(); }

  async function submit() {
    const line = field.value.trim();
    if (!line) return;
    if (busy) { print(t('room.op.busy'), 'dim'); return; }
    field.value = '';
    if (history[history.length - 1] !== line) history.push(line);
    if (history.length > OP_CONSOLE_UI.history) history.shift();
    hIdx = -1; draft = '';
    print('> ' + line, 'cmd');
    busy = true;
    el.classList.add('is-busy');
    let out;
    try { out = await run(line); } catch (e) { out = { lines: [{ text: t('room.op.failed', { reason: (e && e.message) || 'error' }), tone: 'err' }] }; }
    busy = false;
    if (disposed) return;
    el.classList.remove('is-busy');
    if (out && out.clear) clear();
    for (const l of (out && out.lines) || []) print(l.text, l.tone);
    if (out && out.exit && typeof o.onExit === 'function') o.onExit();
  }

  function recall(dir) {
    if (!history.length) return;
    if (hIdx < 0) { if (dir > 0) return; draft = field.value; hIdx = history.length; }
    hIdx += dir;
    if (hIdx >= history.length) { hIdx = -1; field.value = draft; return; }
    hIdx = Math.max(0, hIdx);
    field.value = history[hIdx];
    try { field.setSelectionRange(field.value.length, field.value.length); } catch (_) { /* noop */ }
  }

  function tabComplete() {
    if (!complete) return;
    const v = field.value;
    if (/\s/.test(v.trimStart())) return;   // 명령 이름까지만 채운다
    const r = complete(v.trim());
    if (r.matches.length > 1) print(r.matches.join('  '), 'dim');
    field.value = r.done;
  }

  // 입력칸의 키: 엔진·다른 화면으로 새지 않게 여기서 멈춘다(엔진도 입력칸 키는 버린다, engine/input.js isTyping)
  function onFieldKey(e) {
    e.stopPropagation();
    if (e.type !== 'keydown') return;
    if (e.code === OP_CONSOLE_UI.key) { e.preventDefault(); if (!e.repeat) close(); return; }
    switch (e.key) {
      case 'Escape': e.preventDefault(); close(); return;
      case 'ArrowUp': e.preventDefault(); recall(-1); return;
      case 'ArrowDown': e.preventDefault(); recall(1); return;
      case 'Tab': e.preventDefault(); tabComplete(); return;
      default:
    }
  }
  for (const type of ['keydown', 'keyup', 'keypress']) field.addEventListener(type, onFieldKey);
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });

  // 창 전체에서는 `만 본다. 다른 입력칸(채팅 등)에 치는 중이면 건드리지 않는다
  function isOtherField(target) {
    if (!target || target === field) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable;
  }
  function onWinKey(e) {
    if (disposed || e.code !== OP_CONSOLE_UI.key || e.target === field) return;
    if (isOtherField(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) toggle();   // 열린 채 입력칸 밖(캔버스 등)에 포커스가 있으면 닫는다
  }
  if (win && typeof win.addEventListener === 'function') win.addEventListener('keydown', onWinKey, true);

  function dispose() {
    if (disposed) return;
    close();
    disposed = true;
    if (win && typeof win.removeEventListener === 'function') win.removeEventListener('keydown', onWinKey, true);
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  return { el, print, clear, open, close, toggle, isOpen: () => opened, dispose };
}
