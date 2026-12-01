/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 키 배치 저장소(core/keybinds.js)를 시험한다. 기본 배치, 키 바꾸기와 겹칠 때 맞바꾸기, 저장 값 다듬기(망가진 값·겹침),
 *          보조 키, 키 이름, 설정 저장소('keys')와 i18n의 {key_동작} 자리 채우기.
 */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION_IDS, BIND_ACTIONS, RESERVED_CODES, actionKey, codeMap, codesFor, defaultBindings, getActiveBindings, isBindableCode,
  keyLabel, normalizeBindings, rebind, setActiveBindings, storedBindings
} from '../js/core/keybinds.js';
import { t } from '../js/core/i18n.js';

afterEach(() => setActiveBindings(null));

/** 키 하나에 동작 하나인가 */
const unique = (b) => new Set(ACTION_IDS.map((id) => b[id])).size === ACTION_IDS.length;

describe('기본 배치', () => {
  test('요구한 동작이 모두 있고 기본 키가 맞다', () => {
    const b = defaultBindings();
    for (const id of ['forward', 'back', 'left', 'right', 'jump', 'crouch', 'walk', 'reload', 'inspect', 'interact', 'quickTurn', 'drop', 'swap', 'slot1', 'slot2', 'slot3', 'slot4', 'scoreboard', 'chat']) {
      assert.ok(ACTION_IDS.includes(id), id);
    }
    assert.equal(b.quickTurn, 'KeyF', '뒤로 돌기는 F');
    assert.equal(b.inspect, 'KeyV', '살펴보기는 V로 옮겼다');
    assert.equal(b.interact, 'KeyE', '상호작용(설치·부활·살리기)은 E');
    assert.equal(b.drop, 'KeyG');
    assert.equal(b.swap, 'KeyN');
    assert.ok(unique(b), '기본 배치에 겹치는 키가 없다');
  });
  test('기본 키와 보조 키는 모두 고를 수 있는 키다', () => {
    for (const a of BIND_ACTIONS) {
      assert.ok(isBindableCode(a.def), a.def);
      for (const c of a.alt) assert.ok(isBindableCode(c), c);
    }
  });
});

describe('키 바꾸기', () => {
  test('빈 키로 바꾸면 그 동작만 바뀐다', () => {
    const r = rebind(defaultBindings(), 'quickTurn', 'KeyQ');
    assert.equal(r.ok, true);
    assert.equal(r.swapped, null);
    assert.equal(r.bindings.quickTurn, 'KeyQ');
    assert.equal(r.bindings.reload, 'KeyR');
  });
  test('이미 쓰는 키로 바꾸면 두 동작의 키를 맞바꾼다', () => {
    const r = rebind(defaultBindings(), 'quickTurn', 'KeyR');
    assert.equal(r.ok, true);
    assert.equal(r.swapped, 'reload');
    assert.equal(r.bindings.quickTurn, 'KeyR');
    assert.equal(r.bindings.reload, 'KeyF', '재장전은 뒤로 돌기의 옛 키를 받는다');
    assert.ok(unique(r.bindings));
  });
  test('같은 키로 바꾸면 아무것도 바뀌지 않는다', () => {
    const r = rebind(defaultBindings(), 'jump', 'Space');
    assert.equal(r.ok, true);
    assert.equal(r.swapped, null);
    assert.deepEqual(r.bindings, defaultBindings());
  });
  test('Esc·F11·디버그 키·모르는 동작은 거절하고 배치를 그대로 둔다', () => {
    for (const code of [...RESERVED_CODES, '', null, 'MouseLeft', 'KeyAA']) {
      const r = rebind(defaultBindings(), 'jump', code);
      assert.equal(r.ok, false, String(code));
      assert.equal(r.reason, 'code');
      assert.deepEqual(r.bindings, defaultBindings());
    }
    assert.equal(rebind(defaultBindings(), 'fly', 'KeyQ').reason, 'action');
  });
  test('원래 배치 객체는 바꾸지 않는다', () => {
    const b = defaultBindings();
    rebind(b, 'jump', 'KeyJ');
    assert.equal(b.jump, 'Space');
  });
  test('여러 번 바꿔도 언제나 키 하나에 동작 하나다', () => {
    let b = defaultBindings();
    const codes = ['KeyW', 'KeyF', 'Space', 'KeyE', 'Digit1', 'Tab', 'KeyQ', 'ShiftLeft', 'KeyV', 'Enter'];
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const id = ACTION_IDS[(i * 7) % ACTION_IDS.length];
      const r = rebind(b, id, codes[(i * 3) % codes.length]);
      b = r.bindings;
      assert.ok(unique(b), `${i}번째`);
      n += r.swapped ? 1 : 0;
    }
    assert.ok(n > 0, '맞바꾸기가 일어났다');
  });
});

describe('저장 값', () => {
  test('바뀐 동작만 저장하고, 다시 읽으면 같은 배치다', () => {
    const r = rebind(rebind(defaultBindings(), 'quickTurn', 'KeyR').bindings, 'jump', 'KeyJ');
    const saved = storedBindings(r.bindings);
    assert.deepEqual(saved, { jump: 'KeyJ', quickTurn: 'KeyR', reload: 'KeyF' });
    assert.deepEqual(normalizeBindings(saved), r.bindings);
    assert.deepEqual(storedBindings(defaultBindings()), {});
  });
  test('망가진 저장 값은 기본 배치, 모르는 동작·나쁜 키는 버린다', () => {
    for (const raw of [null, undefined, 'KeyF', 3, [], ['KeyQ']]) assert.deepEqual(normalizeBindings(raw), defaultBindings(), String(raw));
    const b = normalizeBindings({ fly: 'KeyQ', jump: 'Escape', reload: 42, quickTurn: 'KeyQ', __proto__: { drop: 'KeyZ' } });
    assert.equal(b.jump, 'Space');
    assert.equal(b.reload, 'KeyR');
    assert.equal(b.quickTurn, 'KeyQ');
    assert.equal(b.drop, 'KeyG', '물려받은 칸은 읽지 않는다');
  });
  test('손으로 고친 저장 값에 겹치는 키가 있어도 맞바꾸기로 풀린다', () => {
    const b = normalizeBindings({ jump: 'KeyW', forward: 'KeyW', reload: 'KeyW' });
    assert.ok(unique(b));
    assert.equal(b.reload, 'KeyW', '마지막에 읽은 동작이 키를 가진다');
  });
});

describe('키 찾기와 이름', () => {
  test('보조 키(화살표·Ctrl·숫자 패드)는 다른 동작의 주 키가 아니면 원래 동작이다', () => {
    let m = codeMap(defaultBindings());
    assert.equal(m.get('ArrowUp'), 'forward');
    assert.equal(m.get('ControlLeft'), 'crouch');
    assert.equal(m.get('Numpad3'), 'slot3');
    assert.equal(m.get('NumpadEnter'), 'chat');
    assert.equal(m.get('KeyF'), 'quickTurn');
    m = codeMap(rebind(defaultBindings(), 'jump', 'ArrowUp').bindings);
    assert.equal(m.get('ArrowUp'), 'jump', '주 키가 보조 키보다 먼저다');
    assert.equal(m.get('Space'), undefined, '점프의 옛 키는 비었다(보조 키는 맞바꾸지 않는다)');
    assert.deepEqual(codesFor('crouch', defaultBindings()).sort(), ['ControlLeft', 'ControlRight', 'KeyC']);
  });
  test('키 이름', () => {
    assert.equal(keyLabel('KeyF'), 'F');
    assert.equal(keyLabel('Digit3'), '3');
    assert.equal(keyLabel('Space'), 'Space');
    assert.equal(keyLabel('ShiftLeft'), 'Shift');
    assert.equal(keyLabel('ControlLeft'), 'Ctrl');
    assert.equal(keyLabel('ArrowUp'), '↑');
    assert.equal(keyLabel('Numpad4'), 'Num 4');
    assert.equal(keyLabel('F5'), 'F5');
    assert.equal(keyLabel(''), '?');
  });
  test('지금 배치: 바꾸면 actionKey와 안내 글자({key_동작})가 따라간다', () => {
    assert.equal(actionKey('quickTurn'), 'F');
    assert.equal(actionKey('nope'), '');
    assert.match(t('hud.pressReload'), /^R /);
    let seen = null;
    setActiveBindings({ reload: 'KeyT' });
    seen = getActiveBindings();
    assert.equal(seen.reload, 'KeyT');
    assert.equal(actionKey('reload'), 'T');
    assert.match(t('hud.pressReload'), /^T /);
    assert.equal(t('hud.pressReload', { key_reload: 'X' }).startsWith('X'), true, 'vars가 먼저다');
  });
});

describe('설정 저장소', () => {
  test("'keys'를 저장하고 다시 읽으며, 지금 배치도 맞춘다", async () => {
    const store = new Map();
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, writable: true,
      value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
    });
    try {
      const { createSettings } = await import('../js/core/settings.js');
      const events = [];
      const bus = { emit: (e, d) => events.push([e, d]) };
      const s1 = createSettings(bus);
      assert.deepEqual(s1.get('keys'), {});
      s1.set('keys', rebind(defaultBindings(), 'quickTurn', 'KeyQ').bindings);
      assert.deepEqual(s1.get('keys'), { quickTurn: 'KeyQ' });
      assert.equal(actionKey('quickTurn'), 'Q');
      assert.equal(events.filter(([e, d]) => e === 'settings:change' && d.key === 'keys').length, 1);
      s1.set('keys', { quickTurn: 'KeyQ' });
      assert.equal(events.filter(([e, d]) => e === 'settings:change' && d.key === 'keys').length, 1, '같은 배치면 알리지 않는다');
      setActiveBindings(null);
      const s2 = createSettings(null);
      assert.deepEqual(s2.get('keys'), { quickTurn: 'KeyQ' }, '다시 열어도 남는다');
      assert.equal(actionKey('quickTurn'), 'Q', '불러올 때 지금 배치를 맞춘다');
      s2.reset();
      assert.deepEqual(s2.get('keys'), {});
      assert.equal(actionKey('quickTurn'), 'F', '설정 초기화는 키 배치도 되돌린다');
    } finally {
      if (saved) Object.defineProperty(globalThis, 'localStorage', saved);
      else delete globalThis.localStorage;
    }
  });
});
