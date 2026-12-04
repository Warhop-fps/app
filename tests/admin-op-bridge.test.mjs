/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 콘솔 탭 다리(admin/src/op-bridge.js, docs/ADMIN_INGAME_PLAN.md 7.4)를 가짜 창과 가짜 api로 시험한다.
 *          게임 origin이 아니거나 콘솔이 연 운영자 탭이 아니면 답하지 않는지, 모르는 명령은 UNKNOWN, 기록 이름은 허용 목록만,
 *          인자는 잘라 넣는지(개수·글자), 로그아웃 상태는 SIGNED_OUT, 로그인이 끝나면 EXPIRED와 로그아웃 흐름, 결과에 토큰 같은 칸이 없는지 본다.
 *          운영자 표 받기(api.opTicket)가 op:true를 보내고 오류를 관전과 같게 바꾸는지도 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { OP_AUDIT_ACTIONS, OP_BRIDGE, clampCount, cleanDetail, createOpBridge, gameOriginOf } from '../admin/src/op-bridge.js';
import { createConsoleApi } from '../admin/src/api.js';

const GAME = 'https://warhop.minkyulabs.com';

/** 가짜 탭: postMessage로 받은 답을 모은다 */
function fakeTab() {
  const tab = { closed: false, sent: [], postMessage(msg, origin) { tab.sent.push({ msg, origin }); } };
  return tab;
}

/** 가짜 window: addEventListener만 */
function fakeWin() {
  const ls = new Set();
  return { addEventListener: (t, fn) => { if (t === 'message') ls.add(fn); }, removeEventListener: (t, fn) => ls.delete(fn), count: () => ls.size };
}

/** 가짜 api: 부른 RPC를 적고, 정해 둔 답을 준다 */
function fakeApi({ signedIn = true, results = {} } = {}) {
  const calls = [];
  const api = {
    signedIn,
    config: { gameUrl: `${GAME}/` },
    state: () => (api.signedIn ? { signedIn: true, email: 'owner@example.com', step: 'ready' } : { signedIn: false, email: '', step: 'none' }),
    async rpc(fn, args) {
      calls.push({ fn, args });
      const r = results[fn];
      if (typeof r === 'function') return r(args);
      return r || { ok: true, data: { ok: true } };
    },
    async listRooms() {
      calls.push({ fn: 'listRooms' });
      return results.listRooms || { ok: true, rooms: [], now: 1 };
    }
  };
  return { api, calls };
}

function setup(opts = {}) {
  const { api, calls } = fakeApi(opts);
  const lost = [];
  const active = [];
  const connected = [];
  const bridge = createOpBridge({ api, win: fakeWin(), onActivity: () => active.push(1), onAuthLost: () => lost.push(1), onConnect: () => connected.push(1), now: () => 1234 });
  bridge.start();
  const tab = fakeTab();
  bridge.register(tab);
  let n = 0;
  const ask = async (cmd, args, { source = tab, origin = GAME, extra = {} } = {}) => {
    const id = `r${++n}`;
    const handled = await bridge.handle({ origin, source, data: { wh: 'op', v: 1, id, cmd, args, ...extra } });
    const reply = source.sent ? source.sent.find((x) => x.msg.id === id) : null;
    return { handled, reply: reply ? reply.msg : null, origin: reply ? reply.origin : null };
  };
  return { api, calls, bridge, tab, ask, lost, active, connected };
}

describe('콘솔 탭 다리(op-bridge.js)', () => {
  test('게임 origin 아님, 등록하지 않은 창, 모양이 틀린 메시지는 답하지 않는다', async () => {
    const s = setup();
    let r = await s.ask('ping', {}, { origin: 'https://evil.example' });
    assert.equal(r.handled, false);
    assert.equal(s.tab.sent.length, 0);
    const stranger = fakeTab();
    r = await s.ask('ping', {}, { source: stranger });
    assert.equal(r.handled, false);
    assert.equal(stranger.sent.length, 0, '등록하지 않은 창에는 답하지 않는다');
    for (const bad of [{ wh: 'x' }, { v: 2 }, { id: 'x'.repeat(41) }, { id: 7 }, { id: '' }]) {
      const h = await s.bridge.handle({ origin: GAME, source: s.tab, data: { wh: 'op', v: 1, id: 'ok', cmd: 'ping', ...bad } });
      assert.equal(h, false, JSON.stringify(bad));
    }
    assert.equal(await s.bridge.handle({ origin: GAME, source: s.tab, data: 'ping' }), false);
    assert.equal(s.tab.sent.length, 0);
    assert.equal(s.calls.length, 0);
    assert.equal(s.active.length, 0, '받지 않은 메시지는 자리 비움 시계를 늦추지 않는다');
    // 닫힌 탭은 목록에서 빠진다
    s.tab.closed = true;
    assert.equal((await s.ask('ping')).handled, false);
    assert.equal(s.bridge.tabCount(), 0);
  });

  test('ping: 이메일과 시각, 답은 게임 origin으로만, 첫 연결은 한 번만 알린다', async () => {
    const s = setup();
    const r = await s.ask('ping');
    assert.deepEqual(r.reply, { wh: 'op', v: 1, id: 'r1', ok: true, data: { email: 'owner@example.com', at: 1234 } });
    assert.equal(r.origin, GAME);
    await s.ask('ping');
    assert.equal(s.connected.length, 1);
    assert.equal(s.active.length, 2, '받은 요청마다 콘솔을 쓰는 일로 센다');
  });

  test('모르는 명령은 UNKNOWN(서버를 부르지 않는다)', async () => {
    const s = setup();
    for (const cmd of ['kick', 'eval', '__proto__', 'constructor', '', 7]) {
      const r = await s.ask(cmd, {});
      assert.equal(r.reply.ok, false);
      assert.equal(r.reply.error, 'UNKNOWN', String(cmd));
    }
    assert.equal(s.calls.length, 0);
  });

  test('audit: 허용한 이름만, 대상 120자, detail은 작은 평범한 객체', async () => {
    const s = setup({ results: { fps_admin_audit_add: { ok: true, data: { ok: true, id: 9, at: '2026-12-04T01:02:03.456789+00:00' } } } });
    for (const action of OP_AUDIT_ACTIONS) {
      const r = await s.ask('audit', { action, target: 'k1', detail: { name: '손님', reason: '욕설' } });
      assert.equal(r.reply.ok, true, action);
    }
    assert.deepEqual(s.calls[0], { fn: 'fps_admin_audit_add', args: { p_action: 'op.kick', p_target: 'k1', p_detail: { name: '손님', reason: '욕설' } } });
    const last = await s.ask('audit', { action: 'op.say' });
    assert.deepEqual(last.reply.data, { id: 9, at: Date.parse('2026-12-04T01:02:03.456Z') });
    const before = s.calls.length;
    for (const action of ['op.enter', 'auth.login', 'notice.send', 'OP.KICK', '', null]) {
      const r = await s.ask('audit', { action, target: 'x' });
      assert.equal(r.reply.error, 'BAD_ARGS', String(action));
    }
    for (const detail of [[], 'x', { a: { deep: 1 } }, { a: [1] }, { 'bad key': 1 }, Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`k${i}`, i]))]) {
      const r = await s.ask('audit', { action: 'op.kick', target: 'k', detail });
      assert.equal(r.reply.error, 'BAD_ARGS', JSON.stringify(detail));
    }
    assert.equal((await s.ask('audit', { action: 'op.kick', target: 5 })).reply.error, 'BAD_ARGS');
    assert.equal(s.calls.length, before, '틀린 인자는 서버를 부르지 않는다');
    await s.ask('audit', { action: 'op.say', target: 'x'.repeat(500), detail: { text: `a\u0001b${'y'.repeat(400)}` } });
    const sent = s.calls.at(-1).args;
    assert.equal(sent.p_target.length, OP_BRIDGE.TARGET_MAX);
    assert.equal(sent.p_detail.text.length, OP_BRIDGE.DETAIL_TEXT);
    assert.ok(!/\u0001/.test(sent.p_detail.text), '제어 문자는 지운다');
  });

  test('개수 인자는 잘라 넣는다(inbox 20, audit_list 30), 조회 인자 확인', async () => {
    const s = setup();
    await s.ask('inbox', { n: 999 });
    assert.deepEqual(s.calls.at(-1), { fn: 'fps_admin_feedback_list', args: { p_status: 'new', p_kind: null, p_query: null, p_offset: 0, p_limit: 20 } });
    await s.ask('inbox', {});
    assert.equal(s.calls.at(-1).args.p_limit, OP_BRIDGE.INBOX_DEFAULT);
    await s.ask('inbox', { n: -5 });
    assert.equal(s.calls.at(-1).args.p_limit, 1);
    await s.ask('audit_list', { n: '1e9' });
    assert.deepEqual(s.calls.at(-1), { fn: 'fps_admin_audit_list', args: { p_action: null, p_offset: 0, p_limit: 30 } });
    await s.ask('audit_list', { n: 'abc' });
    assert.equal(s.calls.at(-1).args.p_limit, OP_BRIDGE.AUDIT_DEFAULT);
    await s.ask('lookup', { q: '  손님  ' });
    assert.deepEqual(s.calls.at(-1), { fn: 'fps_admin_players_search', args: { p_query: '손님', p_limit: 30 } });
    await s.ask('player', { id: '#42' });
    assert.deepEqual(s.calls.at(-1), { fn: 'fps_admin_player_detail', args: { p_id: 42 } });
    await s.ask('honor', { name: '손님', honor: 'endless120', on: false });
    assert.deepEqual(s.calls.at(-1), { fn: 'fps_admin_set_honor', args: { p_name: '손님', p_honor: 'endless120', p_on: false } });
    await s.ask('honor', { name: '손님', honor: 'endless120' });
    assert.equal(s.calls.at(-1).args.p_on, true);
    const n = s.calls.length;
    for (const [cmd, args] of [['lookup', {}], ['lookup', { q: 'x'.repeat(25) }], ['lookup', { q: '   ' }], ['player', { id: 0 }], ['player', { id: 1.5 }], ['player', { id: 'abc' }],
      ['honor', { name: 'a', honor: 'endless120' }], ['honor', { name: '손님', honor: 'Bad Id' }], ['honor', { name: '손님', honor: 'endless120', on: 'yes' }]]) {
      assert.equal((await s.ask(cmd, args)).reply.error, 'BAD_ARGS', `${cmd} ${JSON.stringify(args)}`);
    }
    assert.equal(s.calls.length, n);
  });

  test('로그아웃 상태는 SIGNED_OUT, 로그인이 끝나면 EXPIRED와 로그아웃 흐름', async () => {
    const s = setup({ results: { fps_admin_overview: { ok: false, reason: 'expired' }, fps_admin_player_detail: { ok: false, reason: 'notFound' } } });
    let r = await s.ask('overview');
    assert.equal(r.reply.error, 'EXPIRED');
    assert.equal(s.lost.length, 1);
    r = await s.ask('player', { id: 3 });
    assert.equal(r.reply.error, 'NOT_FOUND');
    s.bridge.stop();
    r = await s.ask('ping');
    assert.equal(r.reply.error, 'SIGNED_OUT', '멈춘 다리는 열린 탭에 로그아웃을 알린다');
    s.bridge.start();
    s.api.signedIn = false;
    const n = s.calls.length;
    r = await s.ask('lookup', { q: '손님' });
    assert.equal(r.reply.error, 'SIGNED_OUT');
    assert.equal(s.calls.length, n, '로그아웃 상태에서는 서버를 부르지 않는다');
  });

  test('결과는 고른 칸만(토큰, 허브 비밀 값, 진단 정보 없음)', async () => {
    const s = setup({
      results: {
        fps_admin_players_search: { ok: true, data: { ok: true, items: [{ id: 5, name: '손님', points: 10, coins: 2, createdAt: '2026-12-01T00:00:00Z', providers: ['google'], token: 'secret' }, { id: 'x' }] } },
        fps_admin_player_detail: { ok: true, data: { ok: true, player: { id: 5, name: '손님', points: 1, coins: 0, owned: ['a', 'b'], loadout: { x: 1 }, stats: { kills: 3, bad: 'x' }, feedbackBlocked: false, createdAt: null, updatedAt: null, providers: [] }, pointsLog: [{ at: '2026-12-01T00:00:00Z', type: 'match', delta: 5, before: 0, after: 5, mode: 'ffa', map: 'alley' }], orders: [], coinLedger: [{ x: 1 }] } },
        fps_admin_feedback_list: { ok: true, data: { ok: true, items: [{ id: 1, playerId: 5, name: '손님', kind: 'bug', status: 'new', body: 'b'.repeat(500), info: { br: 'x' }, reply: null, createdAt: '2026-12-01T00:00:00Z' }], total: 1, counts: { new: 1 } } },
        listRooms: { ok: true, now: 99, rooms: [{ hub: 'skalafps:room:abc:0123456789abcdef01234567', locked: true, players: 2, since: 5, meta: { name: '비밀 방', mode: 'ffa', mapId: 'alley', max: 8, status: 'playing' } }] }
      }
    });
    const lookup = (await s.ask('lookup', { q: '손님' })).reply.data;
    assert.deepEqual(lookup, { items: [{ id: 5, name: '손님', points: 10, coins: 2, createdAt: Date.parse('2026-12-01T00:00:00Z'), providers: ['google'] }] });
    const p = (await s.ask('player', { id: 5 })).reply.data;
    assert.deepEqual(Object.keys(p).sort(), ['orders', 'player', 'pointsLog']);
    assert.equal(p.player.ownedCount, 2);
    assert.deepEqual(p.player.stats, { kills: 3 });
    assert.ok(!('loadout' in p.player) && !('owned' in p.player));
    const ib = (await s.ask('inbox', { n: 5 })).reply.data;
    assert.equal(ib.items[0].body.length, OP_BRIDGE.BODY_MAX);
    assert.ok(!('info' in ib.items[0]));
    assert.equal(ib.items[0].replied, false);
    const rooms = (await s.ask('rooms')).reply.data;
    assert.deepEqual(rooms, { now: 99, rooms: [{ id: 'abc', name: '비밀 방', mode: '개인전', map: 'alley', players: 2, max: 8, status: '경기 중', locked: true, since: 5 }] });
    assert.ok(!JSON.stringify(rooms).includes('0123456789abcdef'), '비밀번호 방의 허브 비밀 값은 보내지 않는다');
    const failing = setup({ results: { listRooms: { ok: false, reason: 'spectateRelay' } } });
    assert.equal((await failing.ask('rooms')).reply.error, 'ROOMS_RELAY');
  });

  test('도우미: 게임 origin, 개수 자르기, detail 정리', () => {
    assert.equal(gameOriginOf('https://warhop.minkyulabs.com/play?x=1'), GAME);
    assert.equal(gameOriginOf(''), '');
    assert.equal(gameOriginOf('javascript:alert(1)'), '');
    assert.equal(clampCount(undefined, 10, 20), 10);
    assert.equal(clampCount(3.9, 10, 20), 3);
    assert.equal(clampCount(Infinity, 10, 20), 10);
    assert.deepEqual(cleanDetail(null), {});
    assert.deepEqual(cleanDetail({ a: 1, b: true, c: null, d: 's' }), { a: 1, b: true, c: null, d: 's' });
    assert.throws(() => cleanDetail({ n: NaN }));
    const noGame = createOpBridge({ api: { config: { gameUrl: '' }, state: () => ({ signedIn: true, step: 'ready' }) }, win: fakeWin() });
    noGame.start();
    const t = fakeTab();
    noGame.register(t);
    return noGame.handle({ origin: GAME, source: t, data: { wh: 'op', v: 1, id: 'a', cmd: 'ping' } }).then((h) => assert.equal(h, false, '게임 주소가 없으면 아무것도 받지 않는다'));
  });

  test('start는 리스너를 한 번만 달고 dispose가 뗀다', () => {
    const win = fakeWin();
    const b = createOpBridge({ api: fakeApi().api, win });
    b.start(); b.stop(); b.start();
    assert.equal(win.count(), 1);
    b.dispose();
    assert.equal(win.count(), 0);
  });
});

describe('운영자 표 받기(api.opTicket)', () => {
  const jwt = (p) => `h.${Buffer.from(JSON.stringify(p)).toString('base64url')}.s`;
  async function signedInApi(reply) {
    const sent = [];
    const fetch = async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : null;
      sent.push({ url: String(url), body });
      if (String(url).includes('/auth/v1/token')) {
        return new Response(JSON.stringify({ access_token: jwt({ sub: 'u1', aal: 'aal2', exp: 9e9 }), refresh_token: 'r', expires_in: 3600, user: { id: 'u1', email: 'a@b.c', factors: [] } }), { status: 200 });
      }
      const r = reply(body);
      return new Response(JSON.stringify(r.json), { status: r.status });
    };
    const api = createConsoleApi({ fetch, storage: { getItem: () => null, setItem() {}, removeItem() {} }, config: { supabase: { url: 'https://x.supabase.co', anonKey: 'k' }, transport: 'relay', relay: { url: 'https://relay.example' }, api: { url: 'https://api.example' } } });
    assert.equal((await api.signIn('a@b.c', 'pw')).ok, true);
    return { api, sent };
  }

  test('op:true를 보내고 표를 돌려준다', async () => {
    const { api, sent } = await signedInApi(() => ({ status: 200, json: { ok: true, ticket: 'T', scope: 'op', exp: 77 } }));
    const r = await api.opTicket('skalafps:room:abc');
    assert.deepEqual(r, { ok: true, ticket: 'T', exp: 77 });
    const last = sent.at(-1);
    assert.equal(last.url, 'https://api.example/admin/spectate');
    assert.equal(last.body.op, true);
    assert.equal(last.body.hub, 'skalafps:room:abc');
  });

  test('오류는 관전 표와 같이 바꾸고, 기록 실패는 0012 안내', async () => {
    let next = { status: 500, json: { ok: false, error: 'DB_UNAVAILABLE' } };
    const { api } = await signedInApi(() => next);
    assert.equal((await api.opTicket('skalafps:room:abc')).reason, 'opDb');
    next = { status: 503, json: { ok: false, error: 'NOT_CONFIGURED' } };
    assert.equal((await api.opTicket('skalafps:room:abc')).reason, 'spectateOff');
    next = { status: 403, json: { ok: false, error: 'FORBIDDEN' } };
    assert.equal((await api.opTicket('skalafps:room:abc')).reason, 'denied');
    assert.equal((await api.opTicket('')).reason, 'invalid');
  });
});
