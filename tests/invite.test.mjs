/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 초대 링크(파티 S1, docs/SOCIAL_PLAN.md 3절)를 시험한다. join 값 거르기(../, 41자, 한글), 링크 만들기·주소에서 지우기,
 *          플랫폼 창구가 웹·포털 초대 값을 방 번호 모양으로만 받는지, itch가 링크를 숨기는지, 로비 목록으로 들어갈 수 있는지 정하는 규칙,
 *          복사 대체 경로, 그리고 닉네임 → 로비 → 확인 창 → 참가 흐름(js/ui/invite.js)을 작은 DOM 대역으로 끝까지 돌린다.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ROOM_ID_RE, JOIN_PARAM, cleanRoomId, readJoinParam, buildInviteLink, stripJoinParam, createWebPlatform
} from '../js/platform/web.js';
import { createItchPlatform } from '../js/platform/itch.js';
import { createPlatform, cleanRoomId as cleanFromIndex } from '../js/platform/index.js';
import {
  findInvitedRoom, inviteVerdict, copyText, createInvite, OPEN_WAIT_MS, MISSING_GRACE_MS, FIND_LIMIT_MS, NOTICE_MS
} from '../js/ui/invite.js';
import { t } from '../js/core/i18n.js';
import { VERSION } from '../js/core/consts.js';

const ROOT = new URL('../', import.meta.url);
const BAD_VALUES = ['../', '..%2F', '..\\', 'a'.repeat(41), '한글', '방123', '', ' ', 'a b', 'a/b', 'abc?x=1', '<script>', 'ab12#cd'];

describe('join 값 거르기', () => {
  test('방 번호 규칙은 net/room.js의 ROOM_ID_RE와 같다(바꾸면 둘 다 바꾼다)', () => {
    const src = readFileSync(new URL('js/net/room.js', ROOT), 'utf8');
    const m = /const ROOM_ID_RE = (\/.+\/[a-z]*);/.exec(src);
    assert.ok(m, 'net/room.js에 ROOM_ID_RE가 있다');
    assert.equal(String(ROOM_ID_RE), m[1]);
    assert.equal(cleanFromIndex, cleanRoomId, '플랫폼 창구도 같은 함수로 거른다');
  });

  test('방 번호 모양만 받고 ../, 41자, 한글, 빈 값, 문자열이 아닌 값은 버린다', () => {
    for (const ok of ['ab12cd34', 'AB12cd34', 'a', 'x_y-z', 'a'.repeat(40)]) assert.equal(cleanRoomId(ok), ok, ok);
    for (const bad of [...BAD_VALUES, null, undefined, 12345678, {}, ['ab12']]) assert.equal(cleanRoomId(bad), null, String(bad));
  });

  test('주소의 ?join=은 풀어서(%2F → /) 다시 거른다', () => {
    assert.equal(JOIN_PARAM, 'join');
    assert.equal(readJoinParam('?join=ab12cd34'), 'ab12cd34');
    assert.equal(readJoinParam('?debug=1&join=ab12cd34'), 'ab12cd34');
    assert.equal(readJoinParam('?join=ab12&join=zz99'), 'ab12', '여러 개면 첫 값');
    assert.equal(readJoinParam('?join=..%2F'), null);
    assert.equal(readJoinParam('?join=%2E%2E%2F'), null);
    assert.equal(readJoinParam(`?join=${'a'.repeat(41)}`), null);
    assert.equal(readJoinParam('?join=%ED%95%9C%EA%B8%80'), null, '한글');
    assert.equal(readJoinParam('?join='), null);
    assert.equal(readJoinParam('?roomId=ab12cd34'), null, '다른 이름은 읽지 않는다');
    assert.equal(readJoinParam(''), null);
    assert.equal(readJoinParam(undefined), null);
  });
});

describe('웹 초대 링크', () => {
  test('링크는 이 페이지 주소 + ?join=<방 번호> 하나뿐이다(다른 인자·조각·닉네임·비밀번호 없음)', () => {
    assert.equal(buildInviteLink('https://warhop.example/?debug=1&nick=me#top', 'ab12cd34'), 'https://warhop.example/?join=ab12cd34');
    assert.equal(buildInviteLink('http://127.0.0.1:5173/index.html?x=1', 'zz_9'), 'http://127.0.0.1:5173/index.html?join=zz_9');
    const link = buildInviteLink('https://warhop.example/game/?password=secret&token=t', 'ab12cd34');
    const url = new URL(link);
    assert.deepEqual([...url.searchParams.keys()], ['join']);
    assert.ok(!/secret|token|password/.test(link));
    for (const bad of BAD_VALUES) assert.equal(buildInviteLink('https://warhop.example/', bad), null, bad);
    assert.equal(buildInviteLink('not a url', 'ab12'), null);
    assert.equal(buildInviteLink('javascript:alert(1)', 'ab12'), null);
    assert.equal(buildInviteLink('file:///C:/game/index.html', 'ab12'), null);
  });

  test('주소에서 join만 지운다(다른 인자·조각은 그대로, join이 없으면 null)', () => {
    assert.equal(stripJoinParam('https://warhop.example/?join=ab12'), '/');
    assert.equal(stripJoinParam('https://x.example/play/?debug=1&join=ab12#frag'), '/play/?debug=1#frag');
    assert.equal(stripJoinParam('https://x.example/?join=..%2F&debug=1'), '/?debug=1', '모양이 틀린 값도 지운다');
    assert.equal(stripJoinParam('https://x.example/?debug=1'), null);
    assert.equal(stripJoinParam('nope'), null);
  });

  test('웹 구현: 링크를 만들고, join을 읽고, replaceState로 지운다. 브라우저가 아니면 null', () => {
    const calls = [];
    const env = {
      location: { href: 'https://warhop.example/?join=ab12cd34&debug=1', search: '?join=ab12cd34&debug=1' },
      history: { state: { k: 1 }, replaceState: (...a) => calls.push(a) }
    };
    const web = createWebPlatform(env);
    assert.equal(web.inviteLink({ roomId: 'zz99' }), 'https://warhop.example/?join=zz99');
    assert.equal(web.inviteParam('roomId'), 'ab12cd34');
    assert.equal(web.inviteParam('other'), null);
    web.clearInvite();
    assert.deepEqual(calls, [[{ k: 1 }, '', '/?debug=1']], '방문 기록을 늘리지 않고 주소만 바꾼다');
    const bare = createWebPlatform({});
    assert.equal(bare.inviteLink({ roomId: 'zz99' }), null);
    assert.equal(bare.inviteParam('roomId'), null);
    assert.doesNotThrow(() => bare.clearInvite());
    const broken = createWebPlatform({ location: env.location, history: { replaceState() { throw new Error('SecurityError'); } } });
    assert.doesNotThrow(() => broken.clearInvite(), '지우지 못해도 던지지 않는다');
  });

  test('itch: iframe이라 링크를 만들지도 읽지도 않는다(대기실 링크 단추가 숨는다)', () => {
    const itch = createItchPlatform();
    assert.equal(itch.id, 'itch');
    assert.equal(itch.isPortal, true);
    assert.equal(itch.inviteLink({ roomId: 'ab12' }), null);
    assert.equal(itch.inviteParam('roomId'), null);
    assert.doesNotThrow(() => itch.clearInvite());
    assert.equal(createPlatform(itch, { blocker: { show() {}, hide() {} } }).inviteLink('ab12'), null);
  });
});

/** 초대 값을 주는 가짜 포털 구현 */
function portalImpl({ param = null, link = (p) => `https://portal.example/game?roomId=${p.roomId}` } = {}) {
  const joinFns = new Set();
  const settingsFns = new Set();
  return {
    id: 'crazygames', isPortal: true, ready: true, chatAllowed: true, muted: false, adsEnabled: false, adblock: false,
    async init() { return true; },
    loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {},
    async requestAd() { return { ok: false, code: 'unavailable' }; },
    inviteLink: link, inviteParam: (name) => (name === 'roomId' ? param : null), updateRoom() {}, leftRoom() {},
    onSettings(fn) { settingsFns.add(fn); return () => settingsFns.delete(fn); },
    onJoinRoom(fn) { joinFns.add(fn); return () => joinFns.delete(fn); },
    fireJoin: (p) => { for (const fn of [...joinFns]) fn(p); },
    fireSettings: () => { for (const fn of [...settingsFns]) fn({}); },
    joinCount: () => joinFns.size
  };
}
const noBlock = { show() {}, hide() {} };

describe('플랫폼 창구의 초대', () => {
  test('포털 초대 인자도 방 번호 모양만 받는다', () => {
    assert.equal(createPlatform(portalImpl({ param: 'ab12cd34' }), { blocker: noBlock }).inviteRoomId(), 'ab12cd34');
    for (const bad of [...BAD_VALUES, 42, null]) assert.equal(createPlatform(portalImpl({ param: bad }), { blocker: noBlock }).inviteRoomId(), null, String(bad));
  });

  test('켜져 있을 때 온 초대(onJoinRoom)는 { roomId }만 넘기고 모양이 틀리면 버린다', () => {
    const impl = portalImpl();
    const p = createPlatform(impl, { blocker: noBlock });
    const got = [];
    const off = p.onJoinRoom((x) => got.push(x));
    impl.fireJoin({ roomId: 'ab12cd34', extra: 'x' });
    impl.fireJoin({ roomId: '../etc' });
    impl.fireJoin(null);
    impl.fireJoin({ roomId: 'z'.repeat(41) });
    assert.deepEqual(got, [{ roomId: 'ab12cd34' }]);
    off();
    assert.equal(impl.joinCount(), 0, '풀면 SDK 듣기도 풀린다');
  });

  test('inviteLink는 틀린 방 번호와 문자열이 아닌 결과를 null로 바꾸고, clearInvite가 없는 구현도 괜찮다', () => {
    const p = createPlatform(portalImpl(), { blocker: noBlock });
    assert.match(p.inviteLink('ab12cd34'), /roomId=ab12cd34$/);
    assert.equal(p.inviteLink('../x'), null);
    assert.equal(p.inviteLink(null), null);
    assert.equal(createPlatform(portalImpl({ link: () => undefined }), { blocker: noBlock }).inviteLink('ab12'), null);
    assert.doesNotThrow(() => p.clearInvite());
  });
});

describe('로비 목록으로 정하는 규칙', () => {
  const rooms = [
    { roomId: 'aa11', players: 2, max: 8, status: 'waiting', mode: 'team' },
    { roomId: 'BB22', players: 8, max: 8, status: 'waiting', mode: 'team' }
  ];
  test('방 번호로 찾되 대소문자는 가리지 않고, 틀린 번호는 찾지 않는다', () => {
    assert.equal(findInvitedRoom(rooms, 'aa11'), rooms[0]);
    assert.equal(findInvitedRoom(rooms, 'bb22'), rooms[1]);
    assert.equal(findInvitedRoom(rooms, 'cc33'), null);
    assert.equal(findInvitedRoom(rooms, '../'), null);
    assert.equal(findInvitedRoom(null, 'aa11'), null);
    assert.equal(findInvitedRoom([null, { roomId: 5 }], 'aa11'), null);
  });

  test('목록의 참가 단추와 같다: 꽉 참, 팀전·폭파 미션 경기 중은 못 들어가고 개인전·좀비 방은 경기 중에도 묻는다', () => {
    assert.equal(inviteVerdict(null), 'missing');
    assert.equal(inviteVerdict({ players: 8, max: 8, status: 'waiting', mode: 'team' }), 'full');
    assert.equal(inviteVerdict({ players: [1, 2, 3, 4], max: 4, status: 'waiting', mode: 'zombie' }), 'full', '명단 배열도 센다');
    assert.equal(inviteVerdict({ players: 2, max: 8, status: 'playing', mode: 'team' }), 'playing');
    assert.equal(inviteVerdict({ players: 2, max: 8, status: 'playing', mode: 'bomb' }), 'playing');
    assert.equal(inviteVerdict({ players: 2, max: 8, status: 'playing', mode: 'ffa' }), 'ask');
    assert.equal(inviteVerdict({ players: 2, max: 4, status: 'playing', mode: 'zombie' }), 'ask');
    assert.equal(inviteVerdict({ players: 1, max: 8, status: 'waiting', mode: 'team', locked: true }), 'ask');
  });
});

describe('복사', () => {
  test('클립보드 API가 되면 그것으로, 막히면 숨긴 입력칸 + execCommand로, 둘 다 안 되면 false', async () => {
    const wrote = [];
    assert.equal(await copyText('https://x/?join=ab12', { nav: { clipboard: { writeText: async (s) => { wrote.push(s); } } }, doc: null }), true);
    assert.deepEqual(wrote, ['https://x/?join=ab12']);

    const made = [];
    const doc = {
      activeElement: { focus() { made.push('refocus'); } },
      body: { append: (el) => made.push('append:' + el.value) },
      createElement: () => ({ style: {}, setAttribute() {}, select() { made.push('select'); }, remove() { made.push('remove'); } }),
      execCommand: (c) => { made.push(c); return true; }
    };
    const denied = { clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } } };
    assert.equal(await copyText('link', { nav: denied, doc }), true);
    assert.deepEqual(made, ['append:link', 'select', 'copy', 'remove', 'refocus']);
    assert.equal(await copyText('link', { nav: denied, doc: { ...doc, execCommand: () => false } }), false);
    assert.equal(await copyText('link', { nav: {}, doc: null }), false);
    assert.equal(await copyText('', { nav: { clipboard: { writeText: async () => {} } } }), false);
  });
});

/* ───────────── 흐름: 작은 DOM 대역 위에서 createInvite를 돌린다 ───────────── */

class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.kids = [];
    this.parent = null;
    this.attrs = {};
    this.dataset = {};
    this.hidden = false;
    this.value = '';
    this.className = '';
    this.own = '';
    this.listeners = {};
    this.style = { cssText: '', setProperty() {} };
  }
  get textContent() { return this.own + this.kids.map((k) => (k instanceof FakeEl ? k.textContent : String(k))).join(''); }
  set textContent(v) { this.own = String(v); this.kids = []; }
  set innerHTML(v) { FakeEl.html.push(String(v)); }
  append(...list) {
    for (const k of list) {
      if (k instanceof FakeEl) { k.remove(); k.parent = this; }
      this.kids.push(k);
    }
  }
  replaceChildren(...list) {
    for (const k of this.kids) if (k instanceof FakeEl) k.parent = null;
    this.kids = [];
    this.own = '';
    this.append(...list);
  }
  remove() {
    if (!this.parent) return;
    this.parent.kids = this.parent.kids.filter((k) => k !== this);
    this.parent = null;
  }
  get isConnected() { return !!this.parent; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener() {}
  focus() { FakeEl.active = this; }
  fire(type, e = {}) { for (const fn of this.listeners[type] || []) fn({ preventDefault() {}, stopPropagation() {}, target: this, ...e }); }
  all() { return this.kids.filter((k) => k instanceof FakeEl).flatMap((k) => [k, ...k.all()]); }
  querySelector(sel) {
    const m = /^\[([\w-]+)\]$/.exec(sel);
    return m ? this.all().find((el) => el.getAttribute(m[1]) !== null) || null : null;
  }
  find(cls) { return this.all().find((el) => el.className.split(/\s+/).includes(cls)) || null; }
}
FakeEl.html = [];
FakeEl.active = null;

describe('초대 흐름(js/ui/invite.js)', () => {
  const saved = {};
  before(() => {
    saved.document = globalThis.document;
    saved.Node = globalThis.Node;
    globalThis.Node = FakeNode;
    globalThis.document = {
      createElement: (tag) => new FakeEl(tag),
      createElementNS: (_, tag) => new FakeEl(tag),
      get activeElement() { return FakeEl.active; }
    };
  });
  after(() => {
    globalThis.document = saved.document;
    globalThis.Node = saved.Node;
  });

  /** 화면·타이머·이벤트를 흉내 낸 판. tick()은 기다리는 동안의 점검 한 번, advance(ms)는 시계를 앞으로 */
  function rig({ param = 'ab12cd34', nicknameNeeded = false, remote = true, platformImpl = null } = {}) {
    let clock = 1000;
    let seq = 0;
    const every = new Map();
    const later = new Map();
    const emitted = [];
    const screens = {
      menu: { visible: true },
      nickname: { visible: nicknameNeeded, needed: () => screens.nickname.visible },
      lobby: { visible: false, props: {}, el: new FakeEl('section'), update(p) { this.props = { ...this.props, ...p }; } },
      room: { visible: false, props: {} }
    };
    const ctx = {
      emit: (action, payload) => emitted.push([action, payload]),
      every: (fn) => { const id = ++seq; every.set(id, fn); return id; },
      later: (fn, ms) => { const id = ++seq; later.set(id, { fn, at: clock + ms }); return id; },
      cancel: (id) => { every.delete(id); later.delete(id); },
      account: { remoteEnabled: remote },
      maps: new Map(),
      hooks: {}
    };
    const impl = platformImpl || portalImpl({ param });
    const pf = createPlatform(impl, { blocker: noBlock });
    let cleared = 0;
    pf.clearInvite = () => { cleared++; };
    const dispose = createInvite(ctx, screens, { platform: pf, now: () => clock });
    const r = {
      screens, ctx, emitted, impl, pf, dispose,
      get cleared() { return cleared; },
      get ticking() { return every.size > 0; },
      tick() { for (const fn of [...every.values()]) fn(); },
      advance(ms) {
        clock += ms;
        for (const [id, x] of [...later]) if (x.at <= clock) { later.delete(id); x.fn(); }
        r.tick();
      },
      /** 세션이 로비를 띄운 것처럼 */
      showLobby(props) { screens.menu.visible = false; screens.lobby.visible = true; screens.lobby.props = { ...props }; },
      get sheet() { const m = screens.lobby.el.find('sk-modal'); return m && !m.hidden ? m.find('sk-invite-sheet') : null; },
      joins: () => emitted.filter(([a]) => a === 'lobby:join').map(([, p]) => p),
      opens: () => emitted.filter(([a]) => a === 'menu:multi').length
    };
    return r;
  }
  const ROOM = Object.freeze({ roomId: 'ab12cd34', name: 'QA 방', hostName: '방장', hostId: 'p1', players: 1, max: 8, status: 'waiting', mode: 'team', ruleset: 'classic', mapId: 'jetty' });
  const submit = (r) => r.sheet.find('sk-invite-form').fire('submit');

  test('닉네임이 먼저다: 게이트가 닫히면 로비를 열고, 목록에서 방을 찾으면 확인 창 → [들어가기] → lobby:join', () => {
    const r = rig({ nicknameNeeded: true });
    assert.equal(r.cleared, 1, '켤 때 읽은 초대 값을 주소에서 지운다');
    r.tick();
    assert.equal(r.opens(), 0, '닉네임 게이트가 떠 있으면 로비를 열지 않는다');
    r.screens.nickname.visible = false;
    r.tick();
    assert.equal(r.opens(), 1, '닉네임을 정하면 로비를 연다(menu:multi)');
    r.tick();
    assert.equal(r.opens(), 1, '한 번만 연다');
    r.showLobby({ loading: true, rooms: [] });
    r.tick();
    assert.equal(r.screens.lobby.props.notice, t('room.invite.finding'), '목록을 받는 동안 찾는 중이라고 알린다');
    assert.equal(r.sheet, null);
    r.screens.lobby.update({ loading: false, rooms: [{ ...ROOM, hostName: '<b>방장</b>', name: '<img src=x onerror=alert(1)>' }] });
    r.tick();
    assert.ok(r.sheet, '확인 창이 뜬다');
    assert.equal(r.screens.lobby.props.notice, null, '찾는 중 알림은 거둔다');
    assert.equal(r.joins().length, 0, '자동으로 바로 넣지 않는다');
    const text = r.sheet.textContent;
    assert.ok(text.includes(t('room.invite.ask', { host: '<b>방장</b>' })), text);
    assert.ok(text.includes('<img src=x onerror=alert(1)>'), '방 이름은 글자 그대로 보인다');
    assert.deepEqual(FakeEl.html, [], 'innerHTML을 쓰지 않는다');
    assert.equal(r.sheet.find('sk-invite-pw'), null, '공개 방에는 비밀번호 칸이 없다');
    submit(r);
    assert.deepEqual(r.joins(), [{ roomId: 'ab12cd34' }]);
    assert.equal(r.sheet, null, '창이 닫힌다');
    assert.ok(!r.ticking, '초대를 마쳤다');
    r.dispose();
  });

  test('[취소]나 Esc면 들어가지 않고 로비에 남는다', () => {
    for (const how of ['cancel', 'escape']) {
      const r = rig();
      r.tick();
      r.showLobby({ loading: false, rooms: [ROOM] });
      r.tick();
      assert.ok(r.sheet);
      if (how === 'cancel') r.sheet.find('sk-invite-cancel').fire('click');
      else r.screens.lobby.el.find('sk-modal').fire('keydown', { key: 'Escape' });
      assert.equal(r.sheet, null, how);
      r.advance(1000);
      assert.deepEqual(r.joins(), [], how);
      assert.ok(!r.ticking, `${how}: 초대를 버린다`);
      assert.ok(r.screens.lobby.visible, `${how}: 로비에 남는다`);
      r.dispose();
    }
  });

  test('비밀번호 방: 링크에는 비밀번호가 없으니 비밀번호 칸을 띄우고, 비어 있으면 들어가지 않는다', () => {
    const r = rig();
    r.tick();
    r.showLobby({ loading: false, rooms: [{ ...ROOM, locked: true }] });
    r.tick();
    const input = r.sheet.find('sk-invite-pw');
    assert.ok(input, '비밀번호 칸');
    assert.equal(input.getAttribute('data-autofocus'), '', '비밀번호 칸에 먼저 포커스');
    assert.ok(r.sheet.textContent.includes(t('room.invite.passwordNote')), '비밀번호는 따로 물어보라고 적는다');
    submit(r);
    assert.deepEqual(r.joins(), [], '빈 비밀번호로는 들어가지 않는다');
    assert.ok(r.sheet.textContent.includes(t('room.invite.passwordEmpty')));
    input.value = '  1234  ';
    submit(r);
    assert.deepEqual(r.joins(), [{ roomId: 'ab12cd34', password: '1234' }]);
    r.dispose();
  });

  test('목록을 받고도 방이 없으면 잠깐 더 기다린 뒤 "찾지 못했어요"를 짧게 알리고 로비에 남는다', () => {
    const r = rig();
    r.tick();
    r.showLobby({ loading: false, rooms: [{ ...ROOM, roomId: 'other1' }] });
    r.tick();
    assert.equal(r.screens.lobby.props.notice, t('room.invite.finding'));
    r.advance(MISSING_GRACE_MS - 500);
    assert.equal(r.screens.lobby.props.notice, t('room.invite.finding'), '목록이 늦게 찰 수 있어 바로 포기하지 않는다');
    r.advance(600);
    assert.equal(r.screens.lobby.props.notice, t('room.invite.missing'));
    assert.deepEqual(r.joins(), []);
    assert.equal(r.sheet, null);
    r.advance(NOTICE_MS + 10);
    assert.equal(r.screens.lobby.props.notice, null, '안내는 잠깐만 띄운다');
    r.dispose();
  });

  test('늦게 나타난 방은 기다리는 동안 찾는다', () => {
    const r = rig();
    r.tick();
    r.showLobby({ loading: false, rooms: [] });
    r.advance(MISSING_GRACE_MS / 2);
    r.screens.lobby.props = { ...r.screens.lobby.props, rooms: [ROOM] };
    r.tick();
    assert.ok(r.sheet);
    r.dispose();
  });

  test('꽉 찬 방, 경기 중인 팀전·폭파 미션 방은 확인 창 대신 안내. 개인전은 경기 중에도 묻는다', () => {
    const cases = [
      [{ ...ROOM, players: 8 }, t('room.invite.full')],
      [{ ...ROOM, status: 'playing' }, t('room.invite.playing')],
      [{ ...ROOM, status: 'playing', mode: 'bomb' }, t('room.invite.playing')]
    ];
    for (const [room, want] of cases) {
      const r = rig();
      r.tick();
      r.showLobby({ loading: false, rooms: [room] });
      r.tick();
      assert.equal(r.sheet, null, want);
      assert.equal(r.screens.lobby.props.notice, want);
      assert.deepEqual(r.joins(), []);
      r.dispose();
    }
    const r = rig();
    r.tick();
    r.showLobby({ loading: false, rooms: [{ ...ROOM, status: 'playing', mode: 'ffa' }] });
    r.tick();
    assert.ok(r.sheet && r.sheet.textContent.includes(t('room.invite.midMatch')), '경기 중이라고 알리며 묻는다');
    // 창을 띄운 사이에 꽉 찼으면 들어가지 않고 알린다
    r.screens.lobby.props = { ...r.screens.lobby.props, rooms: [{ ...ROOM, status: 'playing', mode: 'ffa', players: 8 }] };
    submit(r);
    assert.deepEqual(r.joins(), []);
    assert.equal(r.screens.lobby.props.notice, t('room.invite.full'));
    r.dispose();
  });

  test('주소창의 틀린 값(../, 41자, 한글)은 무시하고 메뉴에 남는다. 값은 지운다', () => {
    for (const bad of ['../', 'a'.repeat(41), '한글']) {
      const r = rig({ param: bad });
      assert.equal(r.cleared, 1, `${bad}: 주소에서 지운다`);
      r.advance(OPEN_WAIT_MS);
      assert.equal(r.opens(), 0, `${bad}: 로비를 열지 않는다`);
      assert.ok(!r.ticking);
      r.dispose();
    }
  });

  test('포털: 켜져 있을 때 온 초대(onJoinRoom)도 같은 길. 로비에 있으면 로비를 다시 열지 않는다', () => {
    const r = rig({ param: null });
    assert.ok(!r.ticking, '켤 때 초대가 없으면 아무것도 하지 않는다');
    r.showLobby({ loading: false, rooms: [ROOM] });
    r.impl.fireJoin({ roomId: 'ab12cd34' });
    assert.ok(r.sheet, '바로 확인 창');
    assert.equal(r.opens(), 0);
    submit(r);
    assert.deepEqual(r.joins(), [{ roomId: 'ab12cd34' }]);
    r.impl.fireJoin({ roomId: '../../x' });
    assert.ok(!r.ticking, '틀린 값은 버린다');
    r.dispose();
    assert.equal(r.impl.joinCount(), 0, '정리하면 듣기를 푼다');
    assert.equal(r.screens.lobby.el.find('sk-modal'), null, '정리하면 창 자리를 뗀다');
  });

  test('포털 SDK가 늦게 준비되면 준비된 뒤(onChange)에 초대 값을 읽는다', () => {
    const impl = portalImpl({ param: 'ab12cd34' });
    impl.ready = false;
    const r = rig({ platformImpl: impl });
    assert.equal(r.cleared, 0, '준비 전에는 읽지 않는다');
    impl.ready = true;
    impl.fireSettings();
    assert.equal(r.cleared, 1);
    r.tick();
    assert.equal(r.opens(), 1, '준비된 뒤 초대를 이어 간다');
    impl.fireSettings();
    assert.equal(r.cleared, 1, '한 번만 읽는다');
    r.dispose();
  });

  test('경기·대기실 중에 온 초대는 메뉴나 로비로 올 때까지 둔다. 이미 그 방이면 무시한다', () => {
    const r = rig({ param: null });
    r.screens.menu.visible = false;
    r.screens.room.visible = true;
    r.screens.room.props = { roomId: 'AB12CD34' };
    r.impl.fireJoin({ roomId: 'ab12cd34' });
    assert.ok(!r.ticking, '이미 그 방 대기실에 있다');
    r.impl.fireJoin({ roomId: 'zz99' });
    r.advance(OPEN_WAIT_MS * 2);
    assert.equal(r.opens(), 0, '대기실에 있는 동안은 로비를 열지 않는다');
    assert.ok(r.ticking, '초대는 남아 있다');
    r.screens.room.visible = false;
    r.showLobby({ loading: false, rooms: [{ ...ROOM, roomId: 'zz99' }] });
    r.tick();
    assert.ok(r.sheet, '방에서 나와 로비로 오면 이어 간다');
    r.dispose();
  });

  test('멀티플레이를 쓸 수 없으면 버리고, 로비가 열리지 않으면 기다리다 버린다', () => {
    const off = rig({ remote: false });
    off.tick();
    assert.equal(off.opens(), 0);
    assert.ok(!off.ticking);
    off.dispose();

    const r = rig();
    r.tick();
    assert.equal(r.opens(), 1);
    r.screens.menu.visible = false;   // 세션을 불러오는 중
    r.advance(OPEN_WAIT_MS - 100);
    assert.ok(r.ticking);
    r.advance(200);
    assert.ok(!r.ticking, '로비가 끝내 뜨지 않으면 버린다');
    r.dispose();
  });

  test('닉네임 재등록이 거절돼 게이트가 다시 열리면 닉네임을 정한 뒤 다시 연다', () => {
    const r = rig();
    r.tick();
    assert.equal(r.opens(), 1);
    r.screens.nickname.visible = true;
    r.tick();
    r.tick();
    assert.equal(r.opens(), 1);
    r.screens.nickname.visible = false;
    r.tick();
    assert.equal(r.opens(), 2);
    r.dispose();
  });

  test('연결 실패로 목록이 끝내 오지 않으면 실패 안내(다시 시도)를 그대로 두고 초대를 버린다', () => {
    const r = rig();
    r.tick();
    r.showLobby({ loading: false, error: '서버 연결이 끊겼어요.', rooms: [] });
    r.tick();
    r.advance(FIND_LIMIT_MS - 100);
    assert.ok(r.ticking, '연결을 다시 시도하는 동안은 기다린다');
    r.advance(200);
    assert.ok(!r.ticking);
    assert.equal(r.screens.lobby.props.notice, undefined, '연결 실패 안내 위에 다른 알림을 얹지 않는다');
    assert.deepEqual(r.joins(), []);
    r.dispose();
  });

  test('찾는 사이 목록에서 다른 방을 직접 누르거나 로비를 나가면 초대를 버린다', () => {
    const r = rig();
    r.tick();
    r.showLobby({ loading: true, rooms: [] });
    r.tick();
    r.screens.lobby.props = { ...r.screens.lobby.props, joining: 'other1' };
    r.tick();
    assert.ok(!r.ticking);
    r.dispose();

    const r2 = rig();
    r2.tick();
    r2.showLobby({ loading: false, rooms: [ROOM] });
    r2.tick();
    assert.ok(r2.sheet);
    r2.screens.lobby.visible = false;
    r2.screens.menu.visible = true;
    r2.tick();
    assert.ok(!r2.ticking);
    assert.equal(r2.screens.lobby.el.find('sk-modal').hidden, true, '창을 닫는다');
    r2.dispose();
  });

  test('파티 따라가기(S1.5): 확인한 공개 방은 다시 묻지 않고 들어가고, 들어가기 직전에 inviteJoin으로 알린다', () => {
    const r = rig({ param: null });
    const calls = [];
    r.ctx.hooks.inviteJoin = (id, src) => calls.push([id, src]);
    assert.equal(typeof r.ctx.hooks.inviteOffer, 'function', '따라가기가 쓰는 창구');
    r.ctx.hooks.inviteOffer('zz99yy88', 'party', { confirmed: true });
    r.tick();
    assert.equal(r.opens(), 1, '메뉴에서는 로비부터 연다');
    r.showLobby({ loading: false, rooms: [{ ...ROOM, roomId: 'zz99yy88' }] });
    r.tick();
    assert.equal(r.sheet, null, '확인 창을 다시 띄우지 않는다');
    assert.deepEqual(r.joins(), [{ roomId: 'zz99yy88' }]);
    assert.deepEqual(calls, [['zz99yy88', 'party']]);
    assert.ok(!r.ticking);
    r.dispose();
    assert.equal(r.ctx.hooks.inviteOffer, undefined, '정리하면 창구를 뗀다');
  });

  test('파티 따라가기: 비밀번호 방은 비밀번호 칸이 있는 확인 창, 꽉 찬 방은 알리기만, 틀린 방 번호는 버린다', () => {
    const r = rig({ param: null });
    r.showLobby({ loading: false, rooms: [{ ...ROOM, roomId: 'zz99yy88', locked: true }] });
    r.ctx.hooks.inviteOffer('zz99yy88', 'party', { confirmed: true });
    r.tick();
    assert.ok(r.sheet && r.sheet.find('sk-invite-pw'), '비밀번호 칸');
    assert.deepEqual(r.joins(), []);
    r.dispose();

    const full = rig({ param: null });
    full.showLobby({ loading: false, rooms: [{ ...ROOM, roomId: 'zz99yy88', players: 8 }] });
    full.ctx.hooks.inviteOffer('zz99yy88', 'party', { confirmed: true });
    full.tick();
    assert.deepEqual(full.joins(), []);
    assert.equal(full.screens.lobby.props.notice, t('room.invite.full'));
    assert.equal(full.ctx.hooks.inviteOffer('../x', 'party', { confirmed: true }), false, '방 번호 거르기');
    full.dispose();
  });

  test('보통 초대도 [들어가기] 직전에 inviteJoin으로 어디서 온 초대인지 알린다', () => {
    const r = rig();
    const calls = [];
    r.ctx.hooks.inviteJoin = (id, src) => calls.push([id, src]);
    r.tick();
    r.showLobby({ loading: false, rooms: [ROOM] });
    r.tick();
    submit(r);
    assert.deepEqual(r.joins(), [{ roomId: 'ab12cd34' }]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'ab12cd34');
    assert.notEqual(calls[0][1], 'party', '따라가기가 아니다');
    r.dispose();
  });

  test('방장과 게임 버전이 다르면 확인 창에 알린다(막지 않는다). 같거나 모르면 알리지 않는다', () => {
    for (const [ver, shown] of [['0.0.1', true], [VERSION, false], [undefined, false]]) {
      const r = rig();
      r.tick();
      r.showLobby({ loading: false, rooms: [{ ...ROOM, ...(ver ? { ver } : {}) }] });
      r.tick();
      assert.ok(r.sheet);
      assert.equal(!!r.sheet.find('sk-invite-ver'), shown, String(ver));
      if (shown) assert.ok(r.sheet.textContent.includes(t('room.invite.version', { mine: VERSION, theirs: ver })));
      submit(r);
      assert.deepEqual(r.joins(), [{ roomId: 'ab12cd34' }], '버전이 달라도 들어갈 수 있다');
      r.dispose();
    }
  });
});
