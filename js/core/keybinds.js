/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 키 배치(바꿀 수 있는 키). 동작마다 기본 키와 고정 보조 키를 정하고, 설정에 저장된 배치를 다듬고, 키를 바꿀 때 겹치면 두 동작의 키를 맞바꾼다.
 *          three.js·DOM에 의존하지 않아 node 시험에서도 불러올 수 있다. 입력(engine/input.js)·안내 글자(core/i18n.js)·설정 화면이 같이 읽는다.
 */
/**
 * 사용법
 *   import { normalizeBindings, rebind, codeMap, keyLabel, actionKey, setActiveBindings } from './keybinds.js';
 *   const b = normalizeBindings(settings.get('keys'));   // 저장 값(바뀐 것만) → 모든 동작의 키 { forward:'KeyW', ... }
 *   const r = rebind(b, 'quickTurn', 'KeyQ');            // → { ok, bindings, swapped:'다른 동작'|null, reason? }
 *   codeMap(b).get('KeyQ')                                // → 'quickTurn' (보조 키 ArrowUp → 'forward' 포함)
 *   actionKey('interact')                                 // 지금 배치의 키 이름 'E' (안내 글자용, i18n의 {key_interact})
 *   actionOf('KeyF')                                      // 지금 배치에서 그 키의 동작 'quickTurn' | null
 *
 * 저장: 설정 'keys'에 기본과 다른 동작만 { action: code }로 둔다(storedBindings). 기본이 바뀌어도 사용자가 바꾼 키만 남는다.
 * 겹침: 이미 다른 동작이 쓰는 키로 바꾸면 그 동작은 내 옛 키를 받는다(맞바꾸기). 그래서 어떤 배치든 키 하나에 동작 하나다.
 * 보조 키(화살표·Ctrl·오른쪽 Shift·숫자 패드)는 바꿀 수 없고, 다른 동작의 주 키가 되면 그 동작 몫이 된다.
 * Esc·F11·디버그 키(F3·F4·F6·F10)·Windows 키는 고를 수 없다.
 */

/** 동작 목록(설정 화면 순서). group = 설정 화면의 묶음, alt = 바꿀 수 없는 보조 키 */
export const BIND_ACTIONS = Object.freeze([
  { id: 'forward', def: 'KeyW', alt: ['ArrowUp'], group: 'move' },
  { id: 'back', def: 'KeyS', alt: ['ArrowDown'], group: 'move' },
  { id: 'left', def: 'KeyA', alt: ['ArrowLeft'], group: 'move' },
  { id: 'right', def: 'KeyD', alt: ['ArrowRight'], group: 'move' },
  { id: 'jump', def: 'Space', alt: [], group: 'move' },
  { id: 'crouch', def: 'KeyC', alt: ['ControlLeft', 'ControlRight'], group: 'move' },
  { id: 'walk', def: 'ShiftLeft', alt: ['ShiftRight'], group: 'move' },
  { id: 'quickTurn', def: 'KeyF', alt: [], group: 'move' },
  { id: 'reload', def: 'KeyR', alt: [], group: 'action' },
  { id: 'interact', def: 'KeyE', alt: [], group: 'action' },
  { id: 'inspect', def: 'KeyV', alt: [], group: 'action' },
  { id: 'drop', def: 'KeyG', alt: [], group: 'action' },
  { id: 'swap', def: 'KeyN', alt: [], group: 'action' },
  { id: 'emote', def: 'KeyB', alt: [], group: 'action' },
  { id: 'slot1', def: 'Digit1', alt: ['Numpad1'], group: 'weapon' },
  { id: 'slot2', def: 'Digit2', alt: ['Numpad2'], group: 'weapon' },
  { id: 'slot3', def: 'Digit3', alt: ['Numpad3'], group: 'weapon' },
  { id: 'slot4', def: 'Digit4', alt: ['Numpad4'], group: 'weapon' },
  { id: 'slot5', def: 'Digit5', alt: ['Numpad5'], group: 'weapon' },
  { id: 'scoreboard', def: 'Tab', alt: [], group: 'ui' },
  { id: 'chat', def: 'Enter', alt: ['NumpadEnter'], group: 'ui' },
]);
export const ACTION_IDS = Object.freeze(BIND_ACTIONS.map((a) => a.id));
const BY_ID = new Map(BIND_ACTIONS.map((a) => [a.id, a]));

/** 고를 수 없는 키: 일시정지(Esc)·전체 화면(F11)·디버그 패널(F3·F4·F6·F10)·운영체제 키 */
export const RESERVED_CODES = Object.freeze(['Escape', 'F11', 'F3', 'F4', 'F6', 'F10', 'MetaLeft', 'MetaRight', 'ContextMenu', 'OSLeft', 'OSRight']);
const RESERVED = new Set(RESERVED_CODES);
const BINDABLE = /^(Key[A-Z]|Digit\d|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Enter)|F([1-9]|1[0-2])|Arrow(Up|Down|Left|Right)|Space|Tab|Enter|Backspace|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|CapsLock|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|Insert|Delete|Home|End|PageUp|PageDown|IntlBackslash|IntlRo|IntlYen)$/;

/** 이 키를 동작에 줄 수 있는가 */
export function isBindableCode(code) {
  return typeof code === 'string' && !RESERVED.has(code) && BINDABLE.test(code);
}

/** 기본 배치 { action: code } */
export function defaultBindings() {
  const out = {};
  for (const a of BIND_ACTIONS) out[a.id] = a.def;
  return out;
}

/**
 * 키를 바꾼다. bindings는 바꾸지 않고 새 객체를 돌려준다.
 * → { ok:true, bindings, swapped: 내 옛 키를 받은 동작 | null } | { ok:false, bindings(그대로), reason:'action'|'code' }
 */
export function rebind(bindings, action, code) {
  const base = Object.assign(defaultBindings(), bindings || null);
  if (!BY_ID.has(action)) return { ok: false, bindings: base, swapped: null, reason: 'action' };
  if (!isBindableCode(code)) return { ok: false, bindings: base, swapped: null, reason: 'code' };
  const old = base[action];
  if (old === code) return { ok: true, bindings: base, swapped: null };
  let swapped = null;
  for (const id of ACTION_IDS) {
    if (id !== action && base[id] === code) { base[id] = old; swapped = id; break; }
  }
  base[action] = code;
  return { ok: true, bindings: base, swapped };
}

/**
 * 저장 값 → 모든 동작의 배치. 모르는 동작·고를 수 없는 키는 버리고, 겹치는 키는 맞바꾸기로 풀어서
 * 언제나 키 하나에 동작 하나인 배치를 돌려준다. 저장 값이 없거나 망가졌으면 기본 배치.
 */
export function normalizeBindings(raw) {
  let out = defaultBindings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of ACTION_IDS) {
    if (!Object.prototype.hasOwnProperty.call(raw, id)) continue;
    const r = rebind(out, id, raw[id]);
    if (r.ok) out = r.bindings;
  }
  return out;
}

/** 배치 → 저장할 값(기본과 다른 동작만) */
export function storedBindings(bindings) {
  const b = normalizeBindings(bindings);
  const out = {};
  for (const a of BIND_ACTIONS) if (b[a.id] !== a.def) out[a.id] = b[a.id];
  return out;
}

/** 배치 → Map(code → action). 주 키가 먼저이고, 보조 키는 다른 동작의 주 키가 아닐 때만 들어간다 */
export function codeMap(bindings) {
  const b = normalizeBindings(bindings);
  const map = new Map();
  for (const id of ACTION_IDS) map.set(b[id], id);
  for (const a of BIND_ACTIONS) for (const c of a.alt) if (!map.has(c)) map.set(c, a.id);
  return map;
}

/** 이 동작에 쓰이는 모든 키(주 키 + 남아 있는 보조 키) */
export function codesFor(action, bindings) {
  const out = [];
  for (const [c, id] of codeMap(bindings)) if (id === action) out.push(c);
  return out;
}

const NAMED = {
  Space: 'Space', Tab: 'Tab', Enter: 'Enter', NumpadEnter: 'Num Enter', Backspace: 'Backspace', CapsLock: 'Caps',
  ShiftLeft: 'Shift', ShiftRight: 'R Shift', ControlLeft: 'Ctrl', ControlRight: 'R Ctrl', AltLeft: 'Alt', AltRight: 'R Alt',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[',
  BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Insert: 'Ins', Delete: 'Del',
  Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /', NumpadDecimal: 'Num .', IntlBackslash: '\\', IntlRo: 'Ro', IntlYen: '¥', Escape: 'Esc',
};
/** 키 코드 → 화면에 적을 이름('KeyF' → 'F', 'Digit1' → '1', 'ShiftLeft' → 'Shift') */
export function keyLabel(code) {
  if (typeof code !== 'string' || !code) return '?';
  if (NAMED[code]) return NAMED[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1];
  m = /^Numpad(\d)$/.exec(code);
  if (m) return 'Num ' + m[1];
  return code;
}

/* ---------- 지금 쓰는 배치(설정 저장소가 읽고 바꿀 때 알려 준다) ---------- */
let active = defaultBindings();
let activeMap = null;          // codeMap(active), 처음 물을 때 만든다
const listeners = new Set();
/** 지금 배치를 바꾼다(core/settings.js가 불러올 때와 'keys'를 바꿀 때 부른다) */
export function setActiveBindings(raw) {
  active = normalizeBindings(raw);
  activeMap = null;
  for (const fn of listeners) { try { fn(active); } catch (e) { /* 듣는 쪽 오류는 무시 */ } }
  return active;
}
/** 지금 배치(복사본) */
export const getActiveBindings = () => Object.assign({}, active);
/** 배치가 바뀔 때 부른다 → 끄는 함수 */
export function onBindingsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** 지금 배치에서 이 키가 맡은 동작(없으면 null). 게임 밖 화면(무기 교체 목록·증강 카드)이 키를 읽을 때 쓴다 */
export function actionOf(code) {
  if (!activeMap) activeMap = codeMap(active);
  return activeMap.get(code) || null;
}
/** 동작의 지금 키 이름(안내 글자용). 모르는 동작이면 '' */
export function actionKey(action, bindings) {
  const b = bindings ? normalizeBindings(bindings) : active;
  return BY_ID.has(action) ? keyLabel(b[action]) : '';
}
