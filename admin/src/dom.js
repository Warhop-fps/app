/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 화면 부품. 요소 만들기(h, 글자는 늘 textContent로만), 선 아이콘(SVG), 알림(토스트), 확인 창(dialog),
 *          불러오는 중 뼈대·빈 상태·오류 상태(다시 시도)를 만든다. innerHTML을 쓰지 않는다(CSP의 Trusted Types와 맞춘다).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 요소를 만든다. props: { class, text, attrs:{}, data:{}, on:{ click: fn }, hidden, ...다른 속성(id, type, href 등) }
 * children: 노드·글자·배열·null(건너뜀)
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props);
  append(el, children);
  return el;
}

function applyProps(el, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'attrs') for (const [a, av] of Object.entries(v)) { if (av != null && av !== false) el.setAttribute(a, av === true ? '' : String(av)); }
    else if (k === 'data') for (const [a, av] of Object.entries(v)) { if (av != null) el.dataset[a] = String(av); }
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'hidden') el.hidden = !!v;
    else if (k in el && typeof el[k] !== 'function' && k !== 'style') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** SVG 요소(속성은 그대로 setAttribute) */
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const c of children.flat(Infinity)) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

/* ------------------------------------------------------------------ 아이콘 (24 격자 선 아이콘) */

const ICONS = Object.freeze({
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  inbox: ['M3 13l3-8h12l3 8', 'M3 13v6h18v-6', 'M3 13h5l1 3h6l1-3h5'],
  megaphone: ['M3 10v4l11 5V5L3 10z', 'M14 9h2a3 3 0 0 1 0 6h-2', 'M6 14l1 5h3l-1-4'],
  users: ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M2 21v-1a6 6 0 0 1 12 0v1', 'M16 3.5a4 4 0 0 1 0 7', 'M18 14.5a6 6 0 0 1 4 5.5v1'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z', 'M9 12l2 2 4-4'],
  trophy: ['M7 3.5h10V9a5 5 0 0 1-10 0z', 'M12 14v4', 'M8 21h8', 'M7 5.5H3.5v2A3.5 3.5 0 0 0 7 11', 'M17 5.5h3.5v2A3.5 3.5 0 0 1 17 11'],
  'user-plus': ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M2 21v-1a6 6 0 0 1 12 0v1', 'M19 8v6', 'M16 11h6'],
  card: ['M3 6h18v12H3z', 'M3 10h18', 'M7 15h4'],
  logout: ['M10 4H5v16h5', 'M15 8l4 4-4 4', 'M9 12h10'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
  alert: ['M12 3l10 18H2L12 3z', 'M12 10v5', 'M12 18v.01'],
  check: ['M5 12l5 5 9-10'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  copy: ['M8 8h12v12H8z', 'M4 16V4h12'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  empty: ['M4 7l8-4 8 4-8 4-8-4z', 'M4 7v10l8 4 8-4V7', 'M12 11v10'],
  lock: ['M6 11h12v10H6z', 'M8 11V7a4 4 0 0 1 8 0v4'],
  terminal: ['M3 5h18v14H3z', 'M7 10l3 2-3 2', 'M12 15h5'],
  eye: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  arrow: ['M5 12h14', 'M13 6l6 6-6 6'],
  back: ['M19 12H5', 'M11 6l-6 6 6 6']
});

export function icon(name, { size = 20, label = '' } = {}) {
  const el = s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ic', 'aria-hidden': label ? null : 'true', role: label ? 'img' : null, 'aria-label': label || null, focusable: 'false' });
  for (const d of ICONS[name] || ICONS.empty) el.append(s('path', { d }));
  return el;
}

/* ------------------------------------------------------------------ 상태 표시 */

/** 불러오는 중: 회색 막대 n줄 */
export function skeleton(lines = 3, { kind = 'lines' } = {}) {
  const wrap = h('div', { class: ['skel-wrap', `skel-${kind}`], attrs: { 'aria-busy': 'true', 'aria-label': '불러오는 중' } });
  for (let i = 0; i < lines; i++) wrap.append(h('div', { class: 'skel', data: { w: String((i * 37) % 3) } }));
  return wrap;
}

export function emptyState(title, text = '', action = null) {
  return h('div', { class: 'state state-empty', attrs: { role: 'status' } },
    h('div', { class: 'state-ic' }, icon('empty', { size: 28 })),
    h('p', { class: 'state-title', text: title }),
    text ? h('p', { class: 'state-text', text }) : null,
    action);
}

/** 오류 상태. retry가 있으면 '다시 시도' 단추 */
export function errorState(message, retry = null) {
  return h('div', { class: 'state state-error', attrs: { role: 'alert' } },
    h('div', { class: 'state-ic' }, icon('alert', { size: 28 })),
    h('p', { class: 'state-title', text: '불러오지 못했어요' }),
    h('p', { class: 'state-text', text: message }),
    retry ? h('button', { type: 'button', class: 'btn btn-secondary', on: { click: retry } }, icon('refresh', { size: 16 }), '다시 시도') : null);
}

export function badge(text, tone = '') {
  return h('span', { class: ['badge', tone ? `badge-${tone}` : ''], text });
}

/* ------------------------------------------------------------------ 알림(토스트) */

let toastRegion = null;

/** 화면 오른쪽 아래 알림. tone: 'ok' | 'error' | 'info'. 5초 뒤 사라진다(오류는 8초) */
export function toast(message, tone = 'info', { action = null, timeoutMs = null } = {}) {
  if (!toastRegion) toastRegion = document.getElementById('toasts');
  if (!toastRegion) return () => {};
  const close = () => { el.classList.add('is-out'); setTimeout(() => el.remove(), 180); };
  const el = h('div', { class: ['toast', `toast-${tone}`], attrs: { role: tone === 'error' ? 'alert' : 'status' } },
    icon(tone === 'ok' ? 'check' : tone === 'error' ? 'alert' : 'clock', { size: 18 }),
    h('p', { class: 'toast-text', text: message }),
    action ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', on: { click: () => { action.run(); close(); } } }, action.label) : null,
    h('button', { type: 'button', class: 'icon-btn', attrs: { 'aria-label': '알림 닫기' }, on: { click: close } }, icon('x', { size: 16 })));
  toastRegion.append(el);
  // 한 번에 셋까지만 보인다(오래된 것부터 닫는다). 화면을 덮지 않게 한다
  const shown = [...toastRegion.querySelectorAll('.toast:not(.is-out)')];
  for (const old of shown.slice(0, Math.max(0, shown.length - 3))) old.querySelector('.icon-btn').click();
  const ms = timeoutMs ?? (tone === 'error' ? 8000 : 5000);
  if (ms > 0) setTimeout(close, ms);
  return close;
}

/* ------------------------------------------------------------------ 확인 창 */

/**
 * 확인 창(<dialog>, 포커스는 브라우저가 창 안에 가둔다). → Promise<boolean>
 * @param {{ title, body?: Node|string, confirm?: string, cancel?: string, danger?: boolean }} o
 */
export function confirmDialog({ title, body = '', confirm = '확인', cancel = '취소', danger = false }) {
  return new Promise((resolve) => {
    const titleId = `dlg-${Math.random().toString(36).slice(2, 8)}`;
    const ok = h('button', { type: 'button', class: ['btn', danger ? 'btn-danger' : 'btn-primary'], text: confirm });
    const no = h('button', { type: 'button', class: 'btn btn-secondary', text: cancel });
    const dlg = h('dialog', { class: 'dialog', attrs: { 'aria-labelledby': titleId } },
      h('h2', { class: 'dialog-title', id: titleId, text: title }),
      h('div', { class: 'dialog-body' }, body),
      h('div', { class: 'dialog-actions' }, no, ok));
    let done = false;
    const finish = (v) => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
    ok.addEventListener('click', () => finish(true));
    no.addEventListener('click', () => finish(false));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    document.body.append(dlg);
    dlg.showModal();
    no.focus();
  });
}
