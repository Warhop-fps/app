/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 상점 화면 시험. 아주 작은 DOM 대역으로 탭 유지(계정이 바뀌어도 보던 탭·스크롤·버튼이 그대로), 캐릭터 구매·장착, 서버가 캐릭터를 모를 때 구매가 닫히는지 본다.
 *          캐릭터 카드의 등급 표시·전투 분석 장비 한 줄, 코인 전용 캐릭터 카드(포인트 구매 없음, 코인 값·코인 구매 버튼, 코인을 못 쓸 때의 이유 한 줄)도 본다.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createShop, coinOnlyState } from '../js/ui/shop.js';
import { avatarPerkText, avatarTierLabel } from '../js/ui/parts.js';
import { WEAPONS } from '../js/weapons/defs.js';
import { createAccount } from '../js/account/index.js';
import { coinPriceOf, priceTable } from '../js/account/economy.js';
import { AVATARS, DEFAULT_AVATAR } from '../js/core/avatar-defs.js';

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
    this.value = '';
    this.scrollTop = 0;
    this.replaced = 0;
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
  replaceChildren(...list) { this.kids = list; this.own = ''; this.replaced++; }
  contains(node) { return node === this || this.children.some((k) => k.contains(node)); }
  remove() {}
  focus() {}
  select() {}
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

const CONFIG = Object.freeze({ url: 'https://proj.supabase.co', anonKey: 'sb_publishable_test' });

/** 서버 대역. features가 null이면 schema.sql을 다시 실행하기 전의 서버(fps_features 404) */
function fakeFetch({ features = { ok: true, avatars: true, prices: priceTable() } } = {}) {
  return async (url) => {
    const fn = url.split('/rpc/')[1];
    if (fn === 'fps_features' && !features) return { ok: false, status: 404, json: async () => ({ code: 'PGRST202' }) };
    const body = fn === 'fps_features' ? features : { ok: false, error: 'NOT_FOUND' };
    return { ok: true, status: 200, json: async () => body };
  };
}

describe('상점 화면', () => {
  const saved = {};
  const NAMES = ['document', 'Node', 'window'];
  before(() => {
    for (const n of NAMES) saved[n] = globalThis[n];
    globalThis.Node = FakeNode;
    globalThis.window = globalThis;
    globalThis.document = {
      activeElement: null,
      createElement: (tag) => new FakeEl(tag),
      createElementNS: (_ns, tag) => new FakeEl(tag)
    };
  });
  after(() => {
    for (const n of NAMES) { if (saved[n] === undefined) delete globalThis[n]; else globalThis[n] = saved[n]; }
  });

  function makeShop(t, account) {
    const weapons = new Map(Object.keys(WEAPONS).map((k) => [k, { id: k, ...WEAPONS[k] }]));
    const ctx = { account, weapons, emit() {}, listen() {}, avatarArt: null };
    const shop = createShop(ctx);
    const find = (pred) => shop.el.all(pred);
    const grid = find((k) => k.classList.contains('sk-shop-grid'))[0];
    return {
      shop,
      grid,
      onTab: () => find((k) => k.classList.contains('sk-tab') && k.classList.contains('is-on')).map((k) => k.textContent)[0],
      onSub: () => find((k) => k.classList.contains('sk-subtab') && k.classList.contains('is-on')).map((k) => k.textContent)[0],
      tab: (label) => find((k) => k.classList.contains('sk-tab') && k.textContent === label)[0],
      sub: (label) => find((k) => k.classList.contains('sk-subtab') && k.textContent === label)[0],
      subs: () => find((k) => k.classList.contains('sk-subtab')).map((k) => k.textContent),
      card: (name) => find((k) => k.attrs['aria-label'] === name && k.classList.contains('sk-shop-card'))[0],
      action: (card) => card.all((k) => k.classList.contains('sk-shop-action'))[0],
      part: (card, cls) => card.all((k) => k.classList.contains(cls))[0],
      note: () => find((k) => k.classList.contains('sk-av-closed'))[0]
    };
  }
  function offlineAccount(t, points = 3000) {
    const account = createAccount({ storage: null, target: null, config: { url: '', anonKey: '' } });
    t.after(() => account.dispose());
    // 포인트를 바로 넣는 공개 API가 없어 비밀 스팟 보상으로 채운다
    for (let i = 0; account.profile.points < points; i++) account.findSecret('qa', { id: 's' + i, name: 'x', points: 1000 });
    return account;
  }

  test('show의 tab은 열 때만 따른다: 계정이 바뀌어 update해도 보던 탭·스크롤이 그대로다', (t) => {
    const account = offlineAccount(t);
    const s = makeShop(t, account);
    s.shop.show({ tab: 'avatar' });               // 마이페이지 → 캐릭터 상점
    assert.equal(s.onTab(), '캐릭터');
    s.tab('보조무기').fire('click');
    s.sub('권총').fire('click');
    assert.deepEqual([s.onTab(), s.onSub()], ['보조무기', '권총']);
    s.grid.scrollTop = 500;
    const rebuilt = s.grid.replaced;
    assert.ok(account.buy('pt_magnum').ok);
    s.shop.update();                              // ui.refreshAccount()가 하는 일
    assert.deepEqual([s.onTab(), s.onSub()], ['보조무기', '권총'], '캐릭터 탭으로 되돌아가지 않는다');
    assert.equal(s.grid.scrollTop, 500, '스크롤도 그대로');
    assert.equal(s.grid.replaced, rebuilt, '카드를 다시 붙이지 않는다');
    s.shop.show({ tab: null });                   // 메뉴에서 다시 열기
    assert.deepEqual([s.onTab(), s.onSub()], ['보조무기', '권총'], 'tab이 없으면 보던 탭');
    s.shop.show({ tab: 'avatar' });
    assert.equal(s.onTab(), '캐릭터', '새로 열 때 tab을 주면 그 탭');
  });

  test('무기는 큰 탭(주무기·보조무기·근접무기·투척무기) 아래 종류별 작은 탭으로 나뉜다', (t) => {
    const s = makeShop(t, offlineAccount(t));
    s.shop.show({ tab: null });
    const tabs = s.shop.el.all((k) => k.classList.contains('sk-tab')).map((k) => k.textContent);
    assert.deepEqual(tabs, ['주무기', '보조무기', '근접무기', '투척무기', '이모트', '캐릭터', '훈장', '코인']);
    assert.deepEqual([s.onTab(), s.onSub()], ['주무기', '라이플'], '처음에는 주무기 · 라이플');
    assert.deepEqual(s.subs(), ['라이플', '저격', 'SMG', '샷건', '기관총']);
    s.tab('보조무기').fire('click');
    assert.deepEqual(s.subs(), ['권총', '샷건', '좀비 전용']);
    s.sub('샷건').fire('click');
    assert.ok(s.card(WEAPONS.sg_shorty.name), '단축 산탄총은 보조무기 · 샷건');
    assert.equal(s.card(WEAPONS.sg_pump.name), undefined, '주무기 샷건은 보조무기 탭에 없다');
    s.tab('투척무기').fire('click');
    assert.deepEqual(s.subs(), ['수류탄', '좀비 전용']);
    const nade = s.card(WEAPONS.gr_frag.name);
    assert.ok(nade, '수류탄 카드');
    assert.ok(s.action(nade).hidden, '수류탄은 기본 지급이라 사거나 장착하지 않는다');
    s.sub('좀비 전용').fire('click');
    assert.ok(s.card(WEAPONS.th_axe.name), '투척 도끼는 투척무기 · 좀비 전용');
    s.tab('근접무기').fire('click');
    assert.ok(s.card(WEAPONS.ml_saw.name) && s.card(WEAPONS.ml_case.name), '근접무기에 전기톱·BC-7 서류 가방');
    s.shop.show({ tab: 'pistol' });
    assert.deepEqual([s.onTab(), s.onSub()], ['보조무기', '권총'], '예전 종류 이름으로 열어도 그 큰 탭·작은 탭');
  });

  test('투척무기 탭: 연막탄·섬광탄을 사서 장착하면 기본 수류탄 카드에 다시 "장착"이 보인다', (t) => {
    const account = offlineAccount(t);
    const s = makeShop(t, account);
    s.shop.show({ tab: null });
    s.tab('투척무기').fire('click');
    const smoke = s.card(WEAPONS.gr_smoke.name), flash = s.card(WEAPONS.gr_flash.name), frag = s.card(WEAPONS.gr_frag.name);
    assert.ok(smoke && flash, '연막탄·섬광탄 카드');
    assert.equal(s.action(smoke).textContent, `구매 ${WEAPONS.gr_smoke.price} P`);
    assert.equal(s.action(flash).textContent, `구매 ${WEAPONS.gr_flash.price} P`);
    s.action(smoke).fire('click');
    s.shop.update();
    assert.equal(account.isOwned('gr_smoke'), true);
    assert.equal(s.action(smoke).textContent, '장착');
    s.action(smoke).fire('click');
    s.shop.update();
    assert.equal(account.loadout.grenade, 'gr_smoke');
    assert.equal(s.action(smoke).textContent, '장착 중');
    assert.equal(s.action(frag).hidden, false, '기본 수류탄으로 되돌릴 수 있다');
    assert.equal(s.action(frag).textContent, '장착');
    s.action(frag).fire('click');
    s.shop.update();
    assert.equal(account.loadout.grenade, 'gr_frag');
    assert.ok(s.action(frag).hidden);
  });

  test('좀비 전용 무기는 어느 탭에도 구매 카드로 나오지 않는다(상점에서 파는 shop 무기만 좀비 전용 작은 탭에 나온다)', (t) => {
    const zombieOnly = Object.keys(WEAPONS).filter((id) => WEAPONS[id].zombieOnly && !WEAPONS[id].shop);
    const s = makeShop(t, offlineAccount(t));
    s.shop.show({ tab: null });
    const tabs = s.shop.el.all((k) => k.classList.contains('sk-tab')).map((k) => k.textContent);
    // 어느 큰 탭·작은 탭을 열어도 그 무기의 카드는 없다
    for (const label of tabs) {
      s.tab(label).fire('click');
      for (const sub of s.subs().length ? s.subs() : [null]) {
        if (sub) s.sub(sub).fire('click');
        for (const id of zombieOnly) assert.equal(s.card(WEAPONS[id].name), undefined, `${label} ${sub || ''} 탭에 ${id} 카드가 없다`);
      }
    }
    s.tab('보조무기').fire('click');
    s.sub('좀비 전용').fire('click');
    for (const id of ['pn_air', 'sk_stake']) assert.ok(s.card(WEAPONS[id].name), `${id}는 보조무기 · 좀비 전용에서 판다`);
  });

  test('캐릭터 탭에서 사고 입어도 누른 버튼이 그대로 붙어 있다(포커스 유지)', (t) => {
    const account = offlineAccount(t);
    const s = makeShop(t, account);
    s.shop.show({ tab: 'avatar' });
    const scout = AVATARS.find((a) => a.id === 'av_scout');
    const card = s.card(scout.name);
    const btn = s.action(card);
    const rebuilt = s.grid.replaced;
    assert.equal(btn.textContent, `구매 ${scout.price} P`);
    btn.fire('click');
    s.shop.update();
    assert.equal(account.isOwned('av_scout'), true);
    assert.equal(btn.textContent, '장착');
    btn.fire('click');
    s.shop.update();
    assert.equal(account.avatar, 'av_scout');
    assert.equal(btn.textContent, '장착 중');
    assert.equal(btn.disabled, true);
    assert.equal(s.grid.replaced, rebuilt, '카드를 다시 붙이지 않는다');
    assert.ok(s.grid.contains(btn), '누른 버튼이 화면에 남는다');
    assert.equal(s.onTab(), '캐릭터');
  });

  test('서버가 캐릭터를 모르면 캐릭터 구매 버튼이 꺼지고 안내가 보인다. 기본 캐릭터 장착은 된다', async (t) => {
    const account = createAccount({ storage: null, target: null, config: CONFIG, fetch: fakeFetch({ features: null }) });
    t.after(() => account.dispose());
    await account.ready;
    assert.equal(account.avatarShop, 'closed');
    const s = makeShop(t, account);
    s.shop.show({ tab: 'avatar' });
    assert.equal(s.note().hidden, false);
    assert.match(s.note().textContent, /서버 업데이트 뒤에 열려요/);
    for (const a of AVATARS) {
      const btn = s.action(s.card(a.name));
      if (a.id === DEFAULT_AVATAR) assert.equal(btn.textContent, '장착 중');
      else {
        assert.equal(btn.textContent, '구매 준비 중', a.name);
        assert.equal(btn.disabled, true, a.name);
      }
    }
    const points = account.profile.points;
    s.action(s.card(AVATARS[1].name)).fire('click');   // 꺼진 버튼을 눌러도(대역은 막지 않는다) 계정이 막는다
    assert.equal(account.profile.points, points);
    assert.equal(account.isOwned(AVATARS[1].id), false);
  });

  /** 코인을 쓸 수 있는 계정 대역: 진짜 계정 위에 account.online(코인 잔액·구매)과 닉네임 등록 상태만 덮는다 */
  async function coinAccount(t, { coins = 600, coinsEnabled = true, registered = true, features } = {}) {
    const real = createAccount({ storage: null, target: null, config: CONFIG, fetch: fakeFetch(features === undefined ? undefined : { features }) });
    t.after(() => real.dispose());
    await real.ready;
    const bought = new Set();
    const state = { status: 'ready', coinsEnabled, coins, busy: null, message: null, orders: [], pay: { enabled: true, test: true, dailyLimit: 3, refundDays: 7, products: [] } };
    const calls = [];
    const online = {
      get state() { return state; },
      coinPrice: coinPriceOf,
      refresh() {},
      async buyWithCoins(id) {
        calls.push(id);
        const price = coinPriceOf(id);
        if (price == null || state.coins < price) return { ok: false, reason: 'short' };
        state.coins -= price;
        bought.add(id);
        return { ok: true, coins: state.coins, spent: price };
      }
    };
    const account = Object.create(real, {
      online: { value: online },
      hasNickname: { value: () => registered },
      nicknamePending: { value: false },
      isOwned: { value: (id) => bought.has(id) || real.isOwned(id) }
    });
    return { account, real, state, calls, bought };
  }

  test('캐릭터 카드: 등급 표시(정예·특수·코인 전용)와 전투 분석 장비 한 줄', (t) => {
    const s = makeShop(t, offlineAccount(t));
    s.shop.show({ tab: 'avatar' });
    const LABEL = { standard: '', elite: '정예', special: '특수', premium: '코인 전용' };
    for (const a of AVATARS) {
      const card = s.card(a.name);
      assert.equal(card.attrs['data-tier'], a.tier, a.id);
      const badge = s.part(card, 'sk-av-tier');
      assert.equal(avatarTierLabel(a), LABEL[a.tier], a.id);
      if (a.tier === 'standard') assert.equal(badge, undefined, `${a.id}는 기본 등급이라 표시가 없다`);
      else {
        assert.equal(badge.textContent, LABEL[a.tier], a.id);
        assert.equal(badge.dataset.tier, a.tier, a.id);
      }
      const perk = s.part(card, 'sk-av-perk');
      if (a.intel) {
        assert.equal(perk.textContent, '전투 분석 장비: 맞힌 적의 남은 체력과 입힌 피해를 본다', a.id);
        assert.equal(avatarPerkText(a), perk.textContent);
      } else {
        assert.equal(perk, undefined, `${a.id}는 특전 줄이 없다`);
        assert.equal(avatarPerkText(a), '');
      }
    }
    // 카드 순서는 AVATARS 그대로다(등급이 낮은 것부터 이어진다)
    const order = s.grid.all((k) => k.classList.contains('sk-av-card')).map((k) => k.attrs['data-avatar']);
    assert.deepEqual(order, AVATARS.map((a) => a.id));
    assert.equal(avatarTierLabel(null), '');
    assert.equal(avatarTierLabel({ tier: 'nope' }), '');
  });

  test('coinOnlyState: 코인 전용 캐릭터를 지금 살 수 있는가와 못 사는 이유', () => {
    const ready = { status: 'ready', coinsEnabled: true };
    assert.equal(coinOnlyState({ portal: false, online: ready, registered: true, listed: true }), 'ok');
    assert.equal(coinOnlyState({ portal: true, online: ready, registered: true, listed: true }), 'portal');
    assert.equal(coinOnlyState({ portal: false, online: null, registered: true, listed: true }), 'off');
    assert.equal(coinOnlyState({ portal: false, online: { status: 'off', coinsEnabled: false }, registered: true, listed: true }), 'off');
    assert.equal(coinOnlyState({ portal: false, online: { status: 'checking', coinsEnabled: true }, registered: true, listed: true }), 'off');
    assert.equal(coinOnlyState({ portal: false, online: { status: 'ready', coinsEnabled: false }, registered: true, listed: true }), 'off');
    assert.equal(coinOnlyState({ portal: false, online: ready, registered: false, listed: true }), 'nick');
    assert.equal(coinOnlyState({ portal: false, online: ready, registered: true, listed: false }), 'soon');
    assert.equal(coinOnlyState(null), 'off');
  });

  test('코인 전용 캐릭터 카드(오프라인): 포인트 구매 버튼이 없고, 꺼진 버튼 대신 이유 한 줄이 보인다', (t) => {
    const account = offlineAccount(t, 9000);
    const s = makeShop(t, account);
    s.shop.show({ tab: 'avatar' });
    for (const a of AVATARS.filter((x) => x.coinOnly)) {
      const card = s.card(a.name);
      assert.ok(card.classList.contains('is-coinonly'), a.id);
      const btn = s.action(card);
      assert.equal(btn.hidden, true, '포인트 구매 버튼이 없다');
      assert.equal(btn.disabled, true);
      assert.equal(s.part(card, 'sk-shop-state').textContent, `코인 ${coinPriceOf(a.id)}개`, '값 칸에는 코인 값');
      assert.ok(!s.part(card, 'sk-shop-state').textContent.includes(' P'), '포인트 값을 적지 않는다');
      assert.equal(s.part(card, 'sk-shop-need').textContent, '', '포인트가 모자란다는 줄이 없다');
      assert.equal(s.part(card, 'sk-coin-buy').hidden, true, '코인을 쓸 수 없으면 코인 버튼도 없다');
      const note = s.part(card, 'sk-av-coinnote');
      assert.equal(note.hidden, false);
      assert.match(note.textContent, /코인으로만 살 수 있어요\. 지금은 코인을 쓸 수 없어요/);
      // 감춘 버튼을 눌러도(대역은 막지 않는다) 계정이 막고 포인트가 그대로다
      const points = account.profile.points;
      btn.fire('click');
      assert.equal(account.profile.points, points);
      assert.equal(account.isOwned(a.id), false);
    }
    // 코인 전용이 아닌 캐릭터는 예전 그대로 포인트로 산다
    const mech = AVATARS.find((a) => a.id === 'av_mech');
    assert.equal(s.action(s.card(mech.name)).hidden, false);
    assert.equal(s.action(s.card(mech.name)).textContent, `구매 ${mech.price.toLocaleString('ko-KR')} P`);
    assert.equal(s.part(s.card(mech.name), 'sk-av-coinnote'), undefined);
  });

  test('코인 전용 캐릭터 카드(코인 사용 가능): 코인 구매 버튼이 주 버튼이고, 사면 장착 버튼으로 바뀐다', async (t) => {
    const { account, real, state, calls } = await coinAccount(t, { coins: 600 });
    assert.equal(real.canSellForCoins('av_nova'), true);
    const s = makeShop(t, account);
    s.shop.show({ tab: 'avatar' });
    const nova = AVATARS.find((a) => a.id === 'av_nova');
    const baekho = AVATARS.find((a) => a.id === 'av_baekho');
    const card = s.card(nova.name);
    const coinBtn = s.part(card, 'sk-coin-buy');
    assert.equal(s.action(card).hidden, true, '포인트 구매 버튼이 없다');
    assert.equal(s.part(card, 'sk-shop-state').textContent, '코인 490개');
    assert.equal(coinBtn.hidden, false);
    assert.equal(coinBtn.textContent, '코인 490개로 사기');
    assert.equal(coinBtn.disabled, false);
    assert.ok(coinBtn.classList.contains('sk-btn--primary'), '주 버튼으로 강조한다');
    assert.equal(s.part(card, 'sk-av-coinnote').hidden, true, '살 수 있으면 이유 줄이 없다');
    assert.equal(s.part(card, 'sk-shop-need').textContent, '');

    // 백호(590)도 600개로는 살 수 있다. 노바를 사고 나면 110개라 모자란다
    assert.equal(s.part(s.card(baekho.name), 'sk-coin-buy').disabled, false);
    coinBtn.fire('click');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, ['av_nova']);
    assert.equal(state.coins, 110);
    assert.equal(real.profile.points, 500, '포인트는 쓰지 않는다');
    assert.equal(coinBtn.hidden, true, '산 뒤에는 코인 버튼이 사라진다');
    assert.equal(s.action(card).hidden, false);
    assert.equal(s.action(card).textContent, '장착');
    assert.equal(s.part(card, 'sk-shop-state').textContent, '보유');
    const short = s.card(baekho.name);
    assert.equal(s.part(short, 'sk-coin-buy').hidden, false);
    assert.equal(s.part(short, 'sk-coin-buy').disabled, true, '코인이 모자라면 누를 수 없다');
    assert.ok(!s.part(short, 'sk-coin-buy').classList.contains('sk-btn--primary'));
    assert.equal(s.part(short, 'sk-shop-need').textContent, '코인이 480개 모자라요');
  });

  test('코인 전용 캐릭터 카드: 닉네임 미등록·코인 꺼짐·서버가 아직 모름이면 버튼 대신 그 이유를 적는다', async (t) => {
    const nova = AVATARS.find((a) => a.id === 'av_nova');
    const noteOf = async (opts) => {
      const { account } = await coinAccount(t, opts);
      const s = makeShop(t, account);
      s.shop.show({ tab: 'avatar' });
      const card = s.card(nova.name);
      assert.equal(s.part(card, 'sk-coin-buy').hidden, true);
      assert.equal(s.action(card).hidden, true);
      assert.equal(s.part(card, 'sk-av-coinnote').hidden, false);
      return s.part(card, 'sk-av-coinnote').textContent;
    };
    assert.match(await noteOf({ registered: false }), /닉네임이 서버에 등록된 뒤에/);
    assert.match(await noteOf({ coinsEnabled: false }), /지금은 코인을 쓸 수 없어요/);
    // schema.sql을 다시 실행하기 전: 서버 가격표에 새 캐릭터가 없다
    const old = Object.fromEntries(Object.entries(priceTable()).filter(([id]) => !['av_nova', 'av_baekho'].includes(id)));
    assert.match(await noteOf({ features: { ok: true, avatars: true, prices: old } }), /서버 업데이트 뒤에 열려요/);
    assert.match(await noteOf({ features: null }), /서버 업데이트 뒤에 열려요/);
  });

  test('서버가 캐릭터를 알면 구매 버튼이 켜지고 안내가 없다', async (t) => {
    const account = createAccount({ storage: null, target: null, config: CONFIG, fetch: fakeFetch() });
    t.after(() => account.dispose());
    await account.ready;
    assert.equal(account.avatarShop, 'open');
    const s = makeShop(t, account);
    s.shop.show({ tab: 'avatar' });
    assert.equal(s.note().hidden, true);
    const scout = AVATARS.find((a) => a.id === 'av_scout');
    const btn = s.action(s.card(scout.name));
    assert.equal(btn.textContent, `구매 ${scout.price} P`);
    assert.equal(btn.disabled, false, '시작 포인트 500으로 정찰병을 살 수 있다');
  });
});
