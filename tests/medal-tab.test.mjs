/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기고 훈장 탭 시험. 작은 DOM 대역으로 탭이 캐릭터 뒤·코인 앞에 있는지, 잠긴·열린 훈장 카드, 칭호 장착·떼기(account.equipTitle),
 *          대표 훈장 3개 상한과 가득 찼을 때의 이유 한 줄, 특별 훈장 무리의 안내, 그림을 못 읽을 때의 대신 자리, 진행 글자(천 단위·시간)를 본다.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createShop } from '../js/ui/shop.js';
import { MEDAL_TAB, medalProgressText, medalThumb } from '../js/ui/medals.js';
import { WEAPONS } from '../js/weapons/defs.js';
import { createAccount } from '../js/account/index.js';
import { PROFILE_KEY, PROFILE_VERSION } from '../js/account/store.js';
import { MEDALS, SHOWCASE_MAX, medalById, medalProgress } from '../js/account/titles.js';

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.kids = [];
    this.attrs = {};
    this.own = '';
    this.handlers = {};
    this.className = '';
    this.dataset = {};
    this.hidden = false;
    this.disabled = false;
    this.scrollTop = 0;
    this.style = { setProperty() {} };
    const extra = new Set();
    this.classList = {
      toggle: (c, on) => { if (on === undefined ? !extra.has(c) : on) extra.add(c); else extra.delete(c); },
      add: (c) => extra.add(c),
      remove: (c) => extra.delete(c),
      contains: (c) => extra.has(c) || this.className.split(/\s+/).includes(c)
    };
  }
  get textContent() { return this.own + this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
  set textContent(v) { this.own = String(v); this.kids = []; }
  get children() { return this.kids.filter((k) => typeof k !== 'string'); }
  append(...list) { this.kids.push(...list); }
  prepend(...list) { this.kids.unshift(...list); }
  replaceChildren(...list) { this.kids = list; this.own = ''; }
  contains(node) { return node === this || this.children.some((k) => k.contains(node)); }
  remove() {}
  focus() {}
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
  removeEventListener() {}
  querySelectorAll(tag) { return this.all((k) => k.tagName === String(tag).toUpperCase()); }
  fire(type, e = {}) { for (const fn of this.handlers[type] || []) fn({ target: this, preventDefault() {}, stopPropagation() {}, ...e }); }
  all(pred, out = []) {
    for (const k of this.children) {
      if (pred(k)) out.push(k);
      k.all(pred, out);
    }
    return out;
  }
}

function memStorage(profile) {
  const map = new Map([[PROFILE_KEY, JSON.stringify({ v: PROFILE_VERSION, profile })]]);
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

/** 전투 훈장 넷(recruit·fighter·victor·blade)과 veteran(경기 100판)이 열린 전적 */
const STATS = { matches: 120, kills: 150, wins: 12, knifeKills: 30, headshots: 40, zombieKills: 2500, secondsPlayed: 5400 };

describe('무기고 훈장 탭', () => {
  const saved = {};
  const NAMES = ['document', 'Node', 'window'];
  before(() => {
    for (const n of NAMES) saved[n] = globalThis[n];
    globalThis.Node = FakeNode;
    globalThis.window = globalThis;
    globalThis.document = { activeElement: null, createElement: (tag) => new FakeEl(tag), createElementNS: (_ns, tag) => new FakeEl(tag) };
  });
  after(() => {
    for (const n of NAMES) { if (saved[n] === undefined) delete globalThis[n]; else globalThis[n] = saved[n]; }
  });

  function setup(t, over = {}, wrap = (a) => a) {
    const real = createAccount({ storage: memStorage({ nickname: '김요원', stats: STATS, createdAt: 1, ...over }), target: null, config: { url: '', anonKey: '' } });
    t.after(() => real.dispose());
    const account = wrap(real);
    const weapons = new Map(Object.keys(WEAPONS).map((k) => [k, { id: k, ...WEAPONS[k] }]));
    const shop = createShop({ account, weapons, emit() {}, listen() {}, avatarArt: null });
    shop.show({ tab: MEDAL_TAB });
    const find = (pred) => shop.el.all(pred);
    const has = (cls) => (k) => k.classList.contains(cls);
    const card = (id) => find((k) => has('sk-medal-card')(k) && k.attrs['data-medal'] === id)[0];
    const part = (el, cls) => el.all(has(cls))[0];
    return {
      account, shop, card, part,
      onTab: () => find((k) => has('sk-tab')(k) && k.classList.contains('is-on')).map((k) => k.textContent)[0],
      tabs: () => find(has('sk-tab')).map((k) => k.textContent),
      one: (cls) => find(has(cls))[0],
      all: (cls) => find(has(cls)),
      note: () => find(has('sk-shop-note'))[0].textContent
    };
  }

  test('훈장 탭은 캐릭터 뒤·코인 앞에 있고 mypage:shop {tab:medal}로 바로 열린다', (t) => {
    const s = setup(t);
    const tabs = s.tabs();
    assert.equal(tabs.indexOf('훈장'), tabs.indexOf('캐릭터') + 1);
    assert.equal(s.onTab(), '훈장');
    assert.equal(s.all('sk-medal-card').length, MEDALS.length);
    const earned = medalProgress(STATS, []).filter((r) => r.unlocked).length;
    assert.equal(s.one('sk-medal-count').textContent, `획득 ${earned} / ${MEDALS.length}`);
    // 무리 머리: 특별 → 전투 → 좀비 → 복무
    assert.deepEqual(s.all('sk-medal-grouphead').map((k) => k.attrs['data-group']), ['special', 'battle', 'zombie', 'service']);
  });

  test('잠긴 카드는 동작 단추가 없고 진행 막대, 열린 카드는 칭호 장착·대표 훈장 단추', (t) => {
    const s = setup(t);
    const locked = s.card('elite');
    assert.ok(locked.classList.contains('is-locked'));
    assert.ok(s.part(locked, 'sk-medal-actions').hidden);
    assert.equal(s.part(locked, 'sk-shop-state').textContent, '잠김');
    assert.equal(s.part(locked, 'sk-medal-progtext').textContent, '150 / 1,000', '천 단위 묶음');
    assert.equal(s.part(locked, 'sk-medal-fill').style.width, '15%');
    assert.match(s.part(locked, 'sk-medal-title').textContent, /\[정예 요원\]/);
    const open = s.card('fighter');
    assert.ok(!open.classList.contains('is-locked'));
    assert.equal(s.part(open, 'sk-medal-actions').hidden, false);
    assert.equal(s.part(open, 'sk-medal-equip').textContent, '칭호 장착');
    assert.equal(s.part(open, 'sk-medal-pin').textContent, '대표 훈장 걸기');
    assert.equal(s.part(s.card('regular'), 'sk-medal-progtext').textContent, '1.5 / 10시간', '플레이 시간은 시간으로');
  });

  test('칭호 장착은 equipTitle을 부르고 이름 칸이 [칭호] 닉네임이 된다. 떼기로 돌아온다', (t) => {
    const calls = [];
    // 계정 객체는 얼어 있어 equipTitle만 바꾼 대역을 앞에 둔다(나머지는 원래 계정을 그대로 읽는다)
    const s = setup(t, {}, (a) => Object.create(a, { equipTitle: { value: (id) => { calls.push(id); return a.equipTitle(id); } } }));
    assert.equal(s.one('sk-medal-nameplate').textContent, '김요원');
    assert.ok(s.one('sk-medal-unequip').disabled, '칭호가 없으면 떼기 꺼짐');
    s.part(s.card('fighter'), 'sk-medal-equip').fire('click');
    assert.deepEqual(calls, ['fighter']);
    assert.equal(s.account.profile.loadout.title, 'fighter');
    assert.equal(s.one('sk-medal-nameplate').textContent, '[전투원] 김요원');
    const eq = s.part(s.card('fighter'), 'sk-medal-equip');
    assert.equal(eq.textContent, '장착 중');
    assert.ok(eq.disabled);
    assert.ok(s.card('fighter').classList.contains('is-equipped'));
    s.one('sk-medal-unequip').fire('click');
    assert.deepEqual(calls, ['fighter', '']);
    assert.equal(s.account.profile.loadout.title, '');
    assert.equal(s.one('sk-medal-nameplate').textContent, '김요원');
  });

  test('대표 훈장은 3개까지: 넷째는 걸리지 않고 이유를 보이며, 자리를 누르면 빠진다', (t) => {
    const s = setup(t);
    for (const id of ['recruit', 'veteran', 'fighter']) s.part(s.card(id), 'sk-medal-pin').fire('click');
    assert.deepEqual(s.account.profile.loadout.medals, ['recruit', 'veteran', 'fighter']);
    assert.equal(SHOWCASE_MAX, 3);
    const pin = s.part(s.card('victor'), 'sk-medal-pin');
    assert.ok(pin.classList.contains('is-full'));
    pin.fire('click');
    assert.deepEqual(s.account.profile.loadout.medals, ['recruit', 'veteran', 'fighter'], '넷째는 걸리지 않는다');
    assert.match(s.note(), /3개까지/);
    assert.match(s.part(s.card('victor'), 'sk-medal-why').textContent, /3개까지/);
    const slots = s.all('sk-medal-slot');
    assert.equal(slots.length, 3);
    assert.match(slots[1].textContent, /백전 훈장/);
    slots[1].fire('click');
    assert.deepEqual(s.account.profile.loadout.medals, ['recruit', 'fighter']);
    assert.equal(s.part(s.card('victor'), 'sk-medal-why').textContent, '', '자리가 나면 이유가 사라진다');
    assert.ok(s.all('sk-medal-slot')[2].classList.contains('is-empty'));
    // 걸린 카드의 단추는 빼기
    const on = s.part(s.card('recruit'), 'sk-medal-pin');
    assert.equal(on.textContent, '대표 훈장 빼기');
    on.fire('click');
    assert.deepEqual(s.account.profile.loadout.medals, ['fighter']);
  });

  test('특별 훈장: 없으면 카드는 숨기고 안내 한 줄, 받으면 카드와 효과 글자', (t) => {
    const none = setup(t);
    assert.ok(none.card('endless120').hidden);
    assert.equal(none.one('sk-medal-hint').hidden, false);
    const got = setup(t, { honors: ['endless120'] });
    const c = got.card('endless120');
    assert.equal(c.hidden, false);
    assert.ok(got.one('sk-medal-hint').hidden);
    assert.match(got.part(c, 'sk-medal-effect').textContent, /10%/);
    assert.ok(got.part(c, 'sk-medal-effect').classList.contains('is-special'));
    got.part(c, 'sk-medal-equip').fire('click');
    assert.equal(got.account.profile.loadout.title, 'endless120');
  });

  test('그림을 못 읽으면 등급 색 원(is-noimg)으로 바뀐다', () => {
    const th = medalThumb(medalById('zhunter'));
    assert.equal(th.attrs['data-tier'], 'bronze');
    const img = th.all((k) => k.tagName === 'IMG')[0];
    assert.equal(img.attrs.src, 'assets/medals/zhunter.webp');
    img.fire('error');
    assert.ok(img.hidden);
    assert.ok(th.classList.contains('is-noimg'));
  });

  test('진행 글자: 운영자 훈장은 빈 글자', () => {
    const rows = medalProgress({ zombieKills: 12345 }, []);
    assert.equal(medalProgressText(rows.find((r) => r.medal.id === 'endless120')), '');
    assert.equal(medalProgressText(rows.find((r) => r.medal.id === 'zslayer')), '10,000 / 10,000');
  });
});
