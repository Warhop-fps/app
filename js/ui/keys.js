/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 설정 시트의 '키 배치' 칸. 동작마다 지금 키를 보여 주고, 누른 뒤 새 키를 누르면 바꾼다(겹치면 맞바꾸고 알려 준다).
 *          배치 규칙은 core/keybinds.js가 정하고, 저장은 설정 'keys'(바뀐 동작만)로 한다. PC에서만 보인다(휴대폰은 화면 버튼).
 */
import { h, btn, setText } from './dom.js';
import { t } from '../core/i18n.js';
import { BIND_ACTIONS, isBindableCode, keyLabel, normalizeBindings, rebind, storedBindings } from '../core/keybinds.js';

const GROUPS = ['move', 'action', 'weapon', 'ui'];

/**
 * ctx = UI 문맥(getSettings · setSetting · listen). → { row, sync(settings) } (settings.js의 다른 줄과 같은 모양)
 * 키를 기다리는 동안은 창의 keydown을 가장 먼저(capture) 받아 게임·시트가 그 키를 받지 않게 한다. Esc는 취소, 밖을 누르면 취소.
 */
export function keyBindRow(ctx) {
  const buttons = new Map();   // action → 키 단추
  const note = h('p', { class: 'sk-set-hint sk-keys-note', role: 'status', 'aria-live': 'polite' });
  let listening = null;        // 키를 기다리는 동작 id
  let swallowUp = null;        // 방금 받은 키의 뗌: 단추가 Space·Enter 뗌을 '누름'으로 받아 다시 기다리지 않게 버린다
  const label = (id) => t('settings.keys.' + id);
  const current = () => normalizeBindings(ctx.getSettings().keys);

  function paint() {
    const b = current();
    for (const [id, el] of buttons) {
      el.classList.toggle('is-listening', id === listening);
      setText(el, id === listening ? t('settings.keys.listen') : keyLabel(b[id]));
      el.setAttribute('aria-pressed', id === listening ? 'true' : 'false');
      el.dataset.code = b[id];
    }
  }
  function stop() {
    listening = null;
    paint();
  }
  function start(id) {
    listening = listening === id ? null : id;
    setText(note, '');
    paint();
  }
  /** 새 키를 받는다. 다른 동작이 쓰던 키면 맞바꾸고 알린다 */
  function assign(code) {
    const id = listening;
    if (!id) return;
    if (!isBindableCode(code)) { setText(note, t('settings.keys.reserved', { key: keyLabel(code) })); stop(); return; }
    const before = current();
    const r = rebind(before, id, code);
    if (r.ok) ctx.setSetting('keys', storedBindings(r.bindings));
    setText(note, r.swapped ? t('settings.keys.swapped', { key: keyLabel(code), other: label(r.swapped), old: keyLabel(before[id]) }) : '');
    stop();
  }
  // 시험(node)에는 창이나 ctx.listen이 없을 수 있다: 키를 받을 일도 없으니 그때는 듣지 않는다
  const listen = (target, type, fn, opts) => { if (target && typeof ctx.listen === 'function') ctx.listen(target, type, fn, opts); };
  const win = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : null;
  listen(win, 'keydown', (e) => {
    if (!listening) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    swallowUp = e.code;
    if (e.code === 'Escape') { stop(); return; }
    assign(e.code);
  }, true);
  listen(win, 'keyup', (e) => {
    if (!listening && e.code !== swallowUp) return;
    if (e.code === swallowUp) swallowUp = null;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  listen(doc, 'pointerdown', (e) => {
    if (listening && !(e.target && e.target.closest && e.target.closest('.sk-keybind'))) stop();
  }, true);

  const groups = GROUPS.map((g) => h('div', { class: 'sk-keys-group' },
    h('h4', { class: 'sk-keys-group-title', text: t('settings.keys.group.' + g) }),
    BIND_ACTIONS.filter((a) => a.group === g).map((a) => {
      const b = btn('', () => start(a.id), 'sk-btn--sm sk-keybind', { 'data-action': a.id, 'aria-label': label(a.id) });
      buttons.set(a.id, b);
      return h('div', { class: 'sk-keys-bind' }, h('span', { class: 'sk-keys-bind-name', text: label(a.id) }), b);
    })));
  const reset = btn(t('settings.keys.reset'), () => {
    listening = null;
    ctx.setSetting('keys', {});
    setText(note, t('settings.keys.resetDone'));
    paint();
  }, 'sk-btn--ghost sk-btn--sm sk-keys-reset');
  const body = h('div', { class: 'sk-keys-body' }, h('p', { class: 'sk-set-hint', text: t('settings.keys.hint') }), groups, note, reset);
  const details = h('details', { class: 'sk-set-row sk-keys-set' },
    h('summary', { class: 'sk-set-label', text: t('settings.keys.title') }),
    body);
  details.addEventListener('toggle', () => { if (!details.open) stop(); });
  return {
    row: details,
    sync() { listening = null; setText(note, ''); paint(); },
  };
}
