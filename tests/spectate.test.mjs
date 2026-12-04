/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영자 몰래 관전을 시험한다. 관전 표(서명·확인·만료·범위·접두사, 공지 서명과 서로 바꿔 쓸 수 없음), 중계 서버 방 목록(registry.js),
 *          숨은 관전자(presence·인원에 없고, 보내지 못하고, 잠들었다 깨도 숨은 채), API POST /admin/spectate 거절과 기록,
 *          Node 어댑터에 실제 클라이언트(js/net)를 붙인 관전(비밀번호 방, 방 목록 표, 틀린 표 거절)과 주소 조각 읽기.
 */
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECTATE, SPECTATE_HUB_RE, maskSpectateHub, readSpectateProtocols, readSpectateTicket, signSpectateTicket, spectateBytes, verifySpectateTicket } from '../js/net/spectate-ticket.js';
import { generateNoticeKeys, importNoticePrivateKey, importNoticePublicKey, signNotice, toBase64Url, verifyNotice } from '../js/net/notice-sign.js';
import { HUB_SPECTATE_PROTOCOL } from '../js/net/hubsocket.js';
import { connect } from '../js/net/index.js';
import { roomSecret } from '../js/net/secret.js';
import { Hub } from '../server/relay/src/hub.js';
import * as R from '../server/relay/src/rules.js';
import { RoomRegistry, cleanEntry } from '../server/relay/src/registry.js';
import { checkRoomsAuth, checkWatch } from '../server/relay/src/admin.js';
import { startRelay } from '../server/relay/src/node.js';
import { route } from '../server/api/src/worker.js';
import { resetAdminKeyCache, spectateRequest } from '../server/api/src/admin.js';
import { parseSpectateHash, spectateUrl, takeSpectateLink } from '../js/game/spectate-link.js';

const keys = await generateNoticeKeys();
const other = await generateNoticeKeys();
const PRIV = await importNoticePrivateKey(keys.privateKey);
const PUB = await importNoticePublicKey(keys.publicKey);
const OTHER_PRIV = await importNoticePrivateKey(other.privateKey);
const NOW = Date.UTC(2026, 11, 3, 3, 0, 0);
const ROOM = 'skalafps:room:abc123';
const LOCKED = 'skalafps:room:abc123:0123456789abcdef01234567';
const TOPIC = 'realtime:' + ROOM;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/* ---------------- 관전 표 ---------------- */

describe('관전 표', () => {
  test('서명한 표는 같은 범위·허브·시간 안에서만 통과한다', async () => {
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: LOCKED, sub: 'user-123456789', now: NOW });
    assert.equal(w.exp, NOW - (NOW % 1000) + SPECTATE.TTL_SEC * 1000);
    assert.ok((await verifySpectateTicket(PUB, w.ticket, { scope: 'watch', hub: LOCKED, now: NOW })).ok);
    assert.deepEqual(await verifySpectateTicket(PUB, w.ticket, { scope: 'watch', hub: ROOM, now: NOW }), { ok: false, reason: 'hub' }, '다른 허브');
    assert.deepEqual(await verifySpectateTicket(PUB, w.ticket, { scope: 'rooms', now: NOW }), { ok: false, reason: 'scope' }, '관전 표로 방 목록을 볼 수 없다');
    const r = await signSpectateTicket(PRIV, { scope: 'rooms', now: NOW });
    assert.ok((await verifySpectateTicket(PUB, r.ticket, { scope: 'rooms', now: NOW })).ok);
    assert.deepEqual(await verifySpectateTicket(PUB, r.ticket, { scope: 'watch', hub: ROOM, now: NOW }), { ok: false, reason: 'scope' }, '방 목록 표로 관전할 수 없다');
    assert.equal(readSpectateTicket(r.ticket).claims.a, '', '관리자 id가 없으면 빈 글자');
    assert.equal(readSpectateTicket(w.ticket).claims.a, 'user-123', '관리자 id는 앞 8자만');
  });

  test('만료·미래 표, 다른 열쇠, 고친 내용은 거절한다', async () => {
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: ROOM, now: NOW });
    const at = (ms) => verifySpectateTicket(PUB, w.ticket, { scope: 'watch', hub: ROOM, now: ms });
    assert.ok((await at(NOW + (SPECTATE.TTL_SEC + SPECTATE.SKEW_SEC - 2) * 1000)).ok, '시계 차이만큼 봐준다');
    assert.equal((await at(NOW + (SPECTATE.TTL_SEC + SPECTATE.SKEW_SEC + 1) * 1000)).reason, 'expired');
    assert.equal((await at(NOW - (SPECTATE.SKEW_SEC + 5) * 1000)).reason, 'future');
    const o = await signSpectateTicket(OTHER_PRIV, { scope: 'watch', hub: ROOM, now: NOW });
    assert.equal((await verifySpectateTicket(PUB, o.ticket, { scope: 'watch', hub: ROOM, now: NOW })).reason, 'signature');
    // 내용만 바꿔치기(다른 허브)
    const [, sig] = w.ticket.split('.');
    const claims = { ...readSpectateTicket(w.ticket).claims, h: LOCKED };
    const forged = Buffer.from(JSON.stringify(claims)).toString('base64url') + '.' + sig;
    assert.equal((await verifySpectateTicket(PUB, forged, { scope: 'watch', hub: LOCKED, now: NOW })).reason, 'signature');
    // 10분보다 긴 표는 모양부터 거절
    const long = { ...readSpectateTicket(w.ticket).claims, exp: readSpectateTicket(w.ticket).claims.iat + SPECTATE.TTL_SEC + 1 };
    assert.equal(readSpectateTicket(Buffer.from(JSON.stringify(long)).toString('base64url') + '.' + sig), null);
    for (const bad of ['', 'x', 'a.b', w.ticket + 'x', w.ticket.replace('.', '..')]) {
      assert.equal((await verifySpectateTicket(PUB, bad, { scope: 'watch', hub: ROOM, now: NOW })).reason, 'format', bad);
    }
  });

  test('접두사가 없는 서명, 공지 서명은 표가 아니고 표 서명은 공지가 아니다', async () => {
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: ROOM, now: NOW });
    const [body] = w.ticket.split('.');
    // 같은 내용을 접두사 없이 서명
    const plain = toBase64Url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, PRIV, new TextEncoder().encode(body)));
    assert.equal((await verifySpectateTicket(PUB, body + '.' + plain, { scope: 'watch', hub: ROOM, now: NOW })).reason, 'signature');
    // 다른 접두사
    const wrong = toBase64Url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, PRIV, new TextEncoder().encode('warhop-spectate-v2:' + body)));
    assert.equal((await verifySpectateTicket(PUB, body + '.' + wrong, { scope: 'watch', hub: ROOM, now: NOW })).reason, 'signature');
    // 공지 서명을 표에 붙여도 통과하지 않는다
    const line = await signNotice(PRIV, { text: '안녕', ttl: 30, at: NOW });
    assert.equal((await verifySpectateTicket(PUB, body + '.' + line.sig, { scope: 'watch', hub: ROOM, now: NOW })).reason, 'signature');
    // 표 서명을 공지 줄에 붙여도 통과하지 않는다
    const [, tsig] = w.ticket.split('.');
    assert.equal((await verifyNotice(PUB, { ...line, sig: tsig }, NOW)).reason, 'signature');
    assert.ok((await verifyNotice(PUB, line, NOW)).ok, '원래 공지는 그대로 통과');
    assert.ok(new TextDecoder().decode(spectateBytes('x')).startsWith('warhop-spectate-v1:'));
  });

  test('브라우저·중계 서버·API가 같은 값을 쓴다', () => {
    assert.equal(HUB_SPECTATE_PROTOCOL, SPECTATE.PROTOCOL);
    for (const name of [ROOM, LOCKED, 'skalafps:lobby', 'skalafps:room:', 'skalafps:room:a:XYZ', 'skalafps:room:abc:0123456789abcdef0123456']) {
      assert.equal(SPECTATE_HUB_RE.test(name), !!R.parseHub(name) && R.parseHub(name).kind === 'room', name);
    }
    assert.equal(maskSpectateHub(LOCKED), 'skalafps:room:abc123:***');
    assert.equal(maskSpectateHub(LOCKED), R.maskHub(LOCKED));
    assert.deepEqual(readSpectateProtocols(''), { asked: false, ticket: null });
    assert.deepEqual(readSpectateProtocols('chat, x'), { asked: false, ticket: null });
    assert.deepEqual(readSpectateProtocols(SPECTATE.PROTOCOL), { asked: true, ticket: null });
  });

  test('중계 서버의 확인(checkWatch·checkRoomsAuth)', async () => {
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: LOCKED, now: NOW });
    const r = await signSpectateTicket(PRIV, { scope: 'rooms', now: NOW });
    const hdr = (t) => `${SPECTATE.PROTOCOL}, ${t}`;
    assert.deepEqual(await checkWatch(null, LOCKED, keys.publicKey, NOW), { asked: false });
    assert.deepEqual(await checkWatch(hdr(w.ticket), LOCKED, keys.publicKey, NOW), { asked: true, ok: true, op: false });
    assert.equal((await checkWatch(hdr(w.ticket), ROOM, keys.publicKey, NOW)).reason, 'hub');
    assert.equal((await checkWatch(hdr(r.ticket), LOCKED, keys.publicKey, NOW)).reason, 'scope');
    assert.equal((await checkWatch(SPECTATE.PROTOCOL, LOCKED, keys.publicKey, NOW)).reason, 'format');
    assert.equal((await checkWatch(hdr(w.ticket), LOCKED, '', NOW)).reason, 'not_configured');
    assert.equal((await checkWatch(hdr(w.ticket), LOCKED, other.publicKey, NOW)).reason, 'signature');
    assert.deepEqual(await checkRoomsAuth(`Bearer ${r.ticket}`, keys.publicKey, NOW), { ok: true });
    assert.equal((await checkRoomsAuth(`Bearer ${w.ticket}`, keys.publicKey, NOW)).reason, 'scope');
    assert.equal((await checkRoomsAuth('', keys.publicKey, NOW)).reason, 'no_ticket');
    assert.equal((await checkRoomsAuth(`Bearer ${r.ticket}`, '', NOW)).reason, 'not_configured');
  });
});

/* ---------------- 방 목록 ---------------- */

describe('중계 서버 방 목록(registry.js)', () => {
  const clock = (start = 1000) => { let t = start; const now = () => t; now.add = (ms) => { t += ms; }; return now; };

  test('알리기·바뀜 표시·지우기·오래된 방 빼기', () => {
    const now = clock();
    const reg = new RoomRegistry({ now });
    const info = { hub: LOCKED, players: 3, members: 3, since: 900, meta: { name: '<b>방</b>\u0000', mode: 'ffa', mapId: 'alley', max: 8, status: 'playing', evil: 1 } };
    const a = reg.report(info);
    assert.equal(a.changed, true);
    assert.equal(a.entry.locked, true);
    assert.deepEqual(a.entry.meta, { name: '<b>방</b>', mode: 'ffa', mapId: 'alley', ruleset: '', status: 'playing', max: 8 });
    now.add(1000);
    assert.equal(reg.report(info).changed, false, '같은 값이면 저장하지 않는다(seen만)');
    assert.equal(reg.report({ ...info, players: 4 }).changed, true);
    reg.report({ hub: ROOM, players: 1, members: 1, since: 500, meta: null });
    assert.deepEqual(reg.list().map((x) => x.hub), [ROOM, LOCKED], '오래 열린 방이 위');
    assert.equal(reg.remove(ROOM), true);
    now.add(149000);
    assert.equal(reg.list().length, 1);
    now.add(2000);
    assert.deepEqual(reg.list(), [], '2.5분 넘게 소식이 없으면 뺀다');
  });

  test('모양이 틀린 줄은 받지 않고 상한을 지킨다', () => {
    for (const bad of [null, {}, { hub: 'skalafps:lobby' }, { hub: 'skalafps:room:a b' }, { hub: ROOM + ':zz' }]) assert.equal(cleanEntry(bad), null);
    const reg = new RoomRegistry({ limits: { staleMs: 1000, maxRooms: 2 } });
    assert.ok(reg.report({ hub: 'skalafps:room:a' }));
    assert.ok(reg.report({ hub: 'skalafps:room:b' }));
    assert.equal(reg.report({ hub: 'skalafps:room:c' }), null);
    assert.ok(reg.report({ hub: 'skalafps:room:a', players: 2 }), '있던 방은 고칠 수 있다');
    reg.load([{ hub: 'skalafps:room:z', players: 1 }]);
    assert.equal(reg.size, 2, '불러올 때도 상한');
  });
});

/* ---------------- 숨은 관전자 ---------------- */

function fakeConn() {
  return {
    sent: [], closed: null, saved: null,
    send(text) { if (this.closed) throw new Error('closed'); this.sent.push(JSON.parse(text)); },
    close(code, reason) { this.closed = { code, reason }; },
    save(st) { this.saved = structuredClone(st); },
    take() { const s = this.sent; this.sent = []; return s; },
    of(event) { return this.sent.filter((m) => m.event === event); }
  };
}
const msg = (event, payload, ref = null, joinRef = null, topic = TOPIC) => JSON.stringify({ topic, event, payload, ref, join_ref: joinRef });
const joinText = (key, ref = '1') => msg('phx_join', { config: { broadcast: { self: false }, presence: { key, enabled: true } } }, ref, ref);
const trackText = (meta) => msg('presence', { type: 'presence', event: 'track', payload: meta }, '2', '1');
const frameText = (f, m) => msg('broadcast', { type: 'broadcast', event: 'f', payload: { f, t: 5, m } }, '9', '1');

describe('숨은 관전자(hub.js)', () => {
  function room() {
    const hub = new Hub(ROOM, { limits: { ...R.LIMITS, room: { maxConns: 2, maxMembers: 2 } } });
    const a = fakeConn(), b = fakeConn();
    hub.attach(a); hub.receive(a, joinText('alice')); hub.receive(a, trackText({ id: 'alice', name: 'A' }));
    hub.attach(b); hub.receive(b, joinText('bob')); hub.receive(b, trackText({ id: 'bob', name: 'B' }));
    a.take(); b.take();
    return { hub, a, b };
  }

  test('presence·인원에 없고 다른 사람은 아무 신호도 받지 않는다', () => {
    const { hub, a, b } = room();
    assert.equal(hub.canAccept(), false, '보이는 자리는 꽉 찼다');
    assert.equal(hub.canAccept({ hidden: true }), true, '관전 자리는 따로');
    const s = fakeConn();
    hub.attach(s, null, { hidden: true });
    hub.receive(s, joinText('watcher'));
    const state = s.of('presence_state')[0].payload;
    assert.deepEqual(Object.keys(state).sort(), ['alice', 'bob'], '관전자는 방 사람을 본다');
    assert.equal(s.of('phx_reply')[0].payload.status, 'ok');
    assert.deepEqual([a.sent, b.sent], [[], []], '참가해도 다른 사람에게 아무것도 가지 않는다');
    assert.deepEqual(hub.counts(), { conns: 2, members: 2, tracked: 2, hidden: 1 });
    assert.equal(hub.roomInfo().players, 2);
    // 보내려는 것은 모두 답 없이 버린다(경고도 없다)
    hub.receive(s, trackText({ id: 'watcher', name: '운영자' }));
    hub.receive(s, frameText('watcher', [['chat', { text: 'hi' }]]));
    hub.receive(s, msg('presence', { type: 'presence', event: 'untrack' }, '5', '1'));
    hub.receive(s, msg('whatever', {}, '6', '1'));
    assert.deepEqual([a.sent, b.sent], [[], []], '관전자가 보낸 것은 아무에게도 가지 않는다');
    assert.deepEqual(s.take().filter((m) => m.event !== 'presence_state' && !(m.event === 'phx_reply' && m.ref === '1')), [], '관전자에게도 답·경고가 없다');
    assert.equal(hub.stats.hiddenDropped, 4);
    assert.equal(s.closed, null);
    // 새로 들어온 사람의 presence_state에도 없다
    const c = fakeConn();
    hub.attach(c);
    hub.receive(c, joinText('carol'));
    assert.equal(c.of('phx_reply')[0].payload.status, 'error', '보이는 인원은 꽉 찼다(관전자는 세지 않는다)');
    // 나가도 다른 사람에게 아무것도 가지 않는다
    a.take(); b.take();
    hub.detach(s);
    assert.deepEqual([a.sent, b.sent], [[], []]);
    assert.equal(hub.counts().hidden, 0);
  });

  test('대상 없는 프레임·presence는 받고, 다른 사람에게 가는 메시지는 받지 않는다', () => {
    const { hub, a, b } = room();
    const s = fakeConn();
    hub.attach(s, null, { hidden: true });
    hub.receive(s, joinText('bob'));   // 키가 누군가와 같아도
    s.take();
    hub.receive(a, frameText('alice', [['snap', { n: 1 }], ['secret', { x: 1 }, 'bob'], ['_meta', { meta: { name: '내 방', mode: 'bomb', mapId: 'depot', max: 10, status: 'playing' } }]]));
    const got = s.of('broadcast').map((x) => x.payload.payload);
    assert.deepEqual(got.map((f) => f.m.map((x) => x[0])), [['snap', '_meta']], '대상 메시지는 빠진다');
    assert.deepEqual(b.of('broadcast')[0].payload.payload.m.map((x) => x[0]), ['snap', 'secret', '_meta']);
    assert.deepEqual(hub.roomInfo().meta, { name: '내 방', mode: 'bomb', mapId: 'depot', ruleset: '', status: 'playing', max: 10 });
    hub.receive(b, msg('presence', { type: 'presence', event: 'untrack' }, '7', '1'));
    assert.equal(s.of('presence_diff').length, 1, '관전자도 presence 변화를 본다');
  });

  test('잠들었다 깨어나도 숨은 관전자로 다시 붙는다', () => {
    const { hub, a } = room();
    const s = fakeConn();
    hub.attach(s, null, { hidden: true });
    hub.receive(s, joinText('watcher'));
    assert.equal(s.saved.h, 1, '연결 상태에 남긴다');
    const woke = new Hub(ROOM, { limits: hub.limits });
    const a2 = fakeConn(), s2 = fakeConn();
    assert.ok(woke.attach(a2, a.saved));
    assert.ok(woke.attach(s2, s.saved));
    assert.deepEqual(woke.counts(), { conns: 1, members: 1, tracked: 1, hidden: 1 });
    // 남긴 상태에 presence 줄을 끼워 넣어도 관전자는 presence에 오르지 않는다
    const tampered = { ...s.saved, m: { ...s.saved.m, meta: { id: 'x' }, ref: 'r' } };
    const woke2 = new Hub(ROOM);
    const s3 = fakeConn(), c = fakeConn();
    woke2.attach(s3, tampered);
    woke2.attach(c); woke2.receive(c, joinText('carol'));
    assert.deepEqual(c.of('presence_state')[0].payload, {});
    woke.receive(s2, frameText('watcher', [['chat', {}]]));
    assert.deepEqual(a2.sent, [], '깨어난 뒤에도 보내지 못한다');
  });

  test('관전 자리 상한, 로비에는 관전자가 없다, 보이는 사람이 없으면 방 정보가 없다', () => {
    const hub = new Hub(ROOM);
    for (let i = 0; i < R.LIMITS.maxHidden; i++) { assert.equal(hub.canAccept({ hidden: true }), true); hub.attach(fakeConn(), null, { hidden: true }); }
    assert.equal(hub.canAccept({ hidden: true }), false);
    assert.equal(hub.roomInfo(), null);
    assert.equal(new Hub(R.LOBBY_HUB).canAccept({ hidden: true }), false);
  });
});

/* ---------------- API POST /admin/spectate ---------------- */

const ADMIN = 'https://admin.test';
const GAME = 'https://game.test';
const ENV = Object.freeze({
  ALLOWED_ORIGINS: `${GAME},${ADMIN}`, ADMIN_ORIGINS: ADMIN,
  SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', NOTICE_PRIVATE_KEY: keys.privateKey
});
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims = {}) => `${b64({ alg: 'ES256' })}.${b64({ sub: 'user-1abcdefgh', role: 'authenticated', aal: 'aal2', exp: Math.floor(NOW / 1000) + 600, ...claims })}.c2ln`;

function fakeSupabase({ admin = true, status = null, invalid = false } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), headers: { ...init.headers }, body: JSON.parse(init.body) });
    if (status) return new Response('{}', { status });
    if (!admin) return new Response(JSON.stringify({ code: '42501' }), { status: 403 });
    if (invalid) return new Response(JSON.stringify({ ok: false, error: 'INVALID' }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, id: 1 }), { status: 200 });
  };
  return { fetch, calls };
}
async function spectateCall(body, { origin = ADMIN, env = ENV, db = fakeSupabase() } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  const res = await route(new Request('https://api.test/admin/spectate', { method: 'POST', headers, body: JSON.stringify(body) }), env, { fetch: db.fetch, now: () => NOW, log: () => {} });
  return { status: res.status, body: await res.json(), db };
}

describe('POST /admin/spectate', () => {
  beforeEach(() => resetAdminKeyCache());

  test('콘솔 주소·토큰·aal2·관리자·기록이 모두 맞아야 표를 준다', async () => {
    const cases = [
      [{ accessToken: jwt() }, { origin: GAME }, 403, 'ORIGIN'],
      [{ accessToken: jwt() }, { origin: null }, 403, 'ORIGIN'],
      [{}, {}, 401, 'NO_TOKEN'],
      [{ accessToken: 'abc' }, {}, 401, 'NO_TOKEN'],
      [{ accessToken: jwt({ aal: undefined }) }, {}, 403, 'AAL2_REQUIRED'],
      [{ accessToken: jwt({ aal: 'aal1' }) }, { db: fakeSupabase({ admin: false }) }, 403, 'FORBIDDEN'],
      [{ accessToken: jwt({ exp: Math.floor(NOW / 1000) - 1 }) }, {}, 401, 'EXPIRED'],
      [{ accessToken: jwt(), hub: 'skalafps:lobby' }, {}, 400, 'BAD_REQUEST'],
      [{ accessToken: jwt(), hub: 12 }, {}, 400, 'BAD_REQUEST'],
      [{ accessToken: jwt() }, { db: fakeSupabase({ admin: false }) }, 403, 'FORBIDDEN'],
      [{ accessToken: jwt() }, { db: fakeSupabase({ invalid: true }) }, 502, 'DB_UNAVAILABLE'],
      [{ accessToken: jwt() }, { db: fakeSupabase({ status: 500 }) }, 502, 'DB_UNAVAILABLE'],
      [{ accessToken: jwt() }, { env: { ...ENV, NOTICE_PRIVATE_KEY: '' } }, 503, 'NOT_CONFIGURED']
    ];
    for (const [body, opts, status, error] of cases) {
      const r = await spectateCall(body, opts);
      assert.deepEqual([r.status, r.body], [status, { ok: false, error }], JSON.stringify([body, error]));
      if (['ORIGIN', 'NO_TOKEN', 'AAL2_REQUIRED', 'EXPIRED', 'BAD_REQUEST', 'NOT_CONFIGURED'].includes(error)) assert.equal(r.db.calls.length, 0, `${error}: Supabase를 부르지 않는다`);
    }
  });

  test('방 목록 표와 방 하나의 관전 표. 기록에는 비밀 값을 남기지 않는다', async () => {
    const list = await spectateCall({ accessToken: jwt() });
    assert.equal(list.status, 200);
    assert.equal(list.body.scope, 'rooms');
    assert.ok((await verifySpectateTicket(PUB, list.body.ticket, { scope: 'rooms', now: NOW })).ok);
    assert.deepEqual(list.db.calls[0].body, { p_action: 'spectate.rooms', p_target: 'rooms', p_detail: {} });
    assert.equal(list.db.calls[0].headers.authorization, `Bearer ${jwt()}`, '관리자 토큰 그대로 Supabase가 확인');
    const watch = await spectateCall({ accessToken: jwt(), hub: LOCKED });
    assert.equal(watch.body.scope, 'watch');
    assert.equal(watch.body.exp, readSpectateTicket(watch.body.ticket).claims.exp * 1000);
    assert.ok((await verifySpectateTicket(PUB, watch.body.ticket, { scope: 'watch', hub: LOCKED, now: NOW })).ok);
    assert.deepEqual(watch.db.calls[0].body, { p_action: 'spectate.watch', p_target: 'skalafps:room:abc123:***', p_detail: { locked: true } });
    assert.ok(!JSON.stringify(watch.db.calls[0].body).includes('0123456789abcdef'), '비밀 값은 기록에 없다');
    assert.deepEqual(spectateRequest({ hub: '' }), { scope: 'rooms', hub: null });
  });

  test('0007 마이그레이션이 두 일을 기록에 받는다', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('../supabase/migrations/0007_spectate_audit.sql', import.meta.url), 'utf8');
    assert.match(sql, /p_action not in \('auth\.login', 'auth\.logout', 'notice\.send', 'notice\.retract', 'spectate\.rooms', 'spectate\.watch'\)/);
    assert.match(sql, /v_action in \('auth', 'notice', 'feedback', 'player', 'spectate'\)/);
    assert.match(sql, /check \(action in \([^)]*'spectate\.rooms', 'spectate\.watch'\)\)/);
    assert.match(sql, /declare\s+v_uid uuid := public\.fps_admin_guard\(\);/);
    assert.match(sql, /grant execute on function public\.fps_admin_audit_add\(text, text, jsonb\) to authenticated;/);
    assert.ok(!/\banon\b[^;]*grant|grant[^;]*\banon\b/.test(sql));
  });
});

/* ---------------- 주소 조각 ---------------- */

describe('관전 탭 주소(spectate-link.js)', () => {
  test('조각을 읽고 주소에서 지운다', async () => {
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: LOCKED, now: NOW });
    const url = spectateUrl('https://game.test/?x=1#old', LOCKED, w.ticket);
    assert.ok(url.startsWith('https://game.test/?x=1#spectate=skalafps%3Aroom%3Aabc123%3A'));
    const u = new URL(url);
    assert.deepEqual(parseSpectateHash(u.hash), { hub: LOCKED, ticket: w.ticket });
    let replaced = null;
    const win = { location: { hash: u.hash, pathname: '/', search: '?x=1' }, history: { replaceState: (_s, _t, to) => { replaced = to; } } };
    assert.deepEqual(takeSpectateLink(win), { hub: LOCKED, ticket: w.ticket });
    assert.equal(replaced, '/?x=1', '표가 주소창·방문 기록에 남지 않는다');
    for (const bad of ['', '#skala-pay=done', '#spectate=skalafps%3Alobby&t=' + w.ticket, '#spectate=' + encodeURIComponent(ROOM) + '&t=abc']) assert.equal(parseSpectateHash(bad), null, bad);
    assert.equal(takeSpectateLink({ location: { hash: '#skala-pay=1' } }), null, '다른 조각은 건드리지 않는다');
  });
});

/* ---------------- Node 어댑터 + 실제 클라이언트 ---------------- */

describe('Node 어댑터에서 실제 클라이언트로 몰래 관전', () => {
  test('비밀번호 방을 관전: 방 사람에게 보이지 않고, 듣기만 하고, 목록은 표가 있어야 본다', { timeout: 60000 }, async () => {
    const relay = await startRelay({ port: 0, spectateKey: keys.publicKey });
    const nets = [];
    const open = async (id, name) => { const n = await connect({ transport: 'relay', relayUrl: relay.url, playerId: id, name, socket: { backoff: { base: 100, max: 200 } } }); nets.push(n); return n; };
    try {
      const hostNet = await open('host1', '방장');
      const guestNet = await open('guest1', '손님');
      const room = await hostNet.createRoom({ name: '비밀 방', mapId: 'alley', max: 4, password: '1234' });
      const guestRoom = await guestNet.joinRoom(room.id, { password: '1234' });
      const hub = room.topic;
      assert.equal(hub, `skalafps:room:${room.id}:${await roomSecret(room.id, '1234')}`);

      // 방 목록: 표 없이는 403, 방 목록 표로는 비밀번호 방까지 보인다
      const noTicket = await fetch(relay.url + '/admin/rooms');
      assert.equal(noTicket.status, 403);
      const wt = await signSpectateTicket(PRIV, { scope: 'watch', hub, now: Date.now() });
      assert.equal((await fetch(relay.url + '/admin/rooms', { headers: { authorization: `Bearer ${wt.ticket}` } })).status, 403, '관전 표로는 목록을 못 본다');
      const rt = await signSpectateTicket(PRIV, { scope: 'rooms', now: Date.now() });
      let rooms = [];
      const until = Date.now() + 5000;
      while (Date.now() < until) {
        const res = await fetch(relay.url + '/admin/rooms', { headers: { authorization: `Bearer ${rt.ticket}`, origin: 'http://localhost:5173' } });
        assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
        rooms = (await res.json()).rooms;
        if (rooms.length && rooms[0].players === 2 && rooms[0].meta) break;
        await sleep(50);
      }
      assert.equal(rooms.length, 1);
      assert.equal(rooms[0].hub, hub);
      assert.equal(rooms[0].locked, true);
      assert.equal(rooms[0].players, 2);
      assert.equal(rooms[0].meta.name, '비밀 방');

      // 틀린 표(다른 방)는 거절 → 참가 시간 초과
      const badNet = await open('admin0', '운영자');
      const otherTicket = await signSpectateTicket(PRIV, { scope: 'watch', hub: 'skalafps:room:zzz', now: Date.now() });
      badNet.opts.room = { ...badNet.opts.room, helloTimeoutMs: 500, spectateJoinMs: 1500 };
      await assert.rejects(Promise.race([badNet.spectateRoom(hub, otherTicket.ticket), sleep(12000).then(() => { throw new Error('too slow'); })]), (e) => e && e.code === 'JOIN_TIMEOUT');
      assert.ok(relay.stats.rejected >= 1);
      assert.equal(relay.stats.spectators, 0);

      // 맞는 표로 관전
      const hostPlayers = [];
      room.on('players', (list) => hostPlayers.push(list.map((p) => p.id)));
      const adminNet = await open('admin1', '운영자');
      const watch = await adminNet.spectateRoom(hub, wt.ticket);
      assert.equal(watch.spectator, true);
      assert.equal(relay.stats.spectators, 1);
      assert.deepEqual(watch.players().map((p) => p.id).sort(), ['guest1', 'host1'], '관전자는 방 사람을 본다');
      assert.equal(watch.hostId(), 'host1');
      assert.equal(watch.isHost(), false);
      const heard = [];
      watch.on('message', (m) => heard.push([m.from, m.event]));
      const hostHeard = [], guestHeard = [];
      room.on('message', (m) => hostHeard.push([m.from, m.event]));
      guestRoom.on('message', (m) => guestHeard.push([m.from, m.event]));

      room.send('hello', { n: 1 });
      room.sendTo('guest1', 'private', { n: 2 });
      await sleep(400);
      assert.deepEqual(heard, [['host1', 'hello']], '방 전체 메시지만 듣고 남의 귓속말은 못 듣는다');
      assert.deepEqual(guestHeard, [['host1', 'hello'], ['host1', 'private']]);

      // 관전자가 보내려 해도 아무에게도 가지 않는다
      watch.send('chat', { text: '나 여기 있다' });
      watch.updateMe({ name: '보이나' });
      watch.ch.sendJson('f', JSON.stringify({ f: 'admin1', t: 1, m: [['chat', { text: '직접' }]] }));
      await sleep(400);
      assert.deepEqual(hostHeard, []);
      assert.ok(!guestHeard.some((x) => x[0] === 'admin1'));
      assert.deepEqual(room.players().map((p) => p.id).sort(), ['guest1', 'host1'], '방장 명단에 관전자가 없다');
      assert.deepEqual(guestRoom.players().map((p) => p.id).sort(), ['guest1', 'host1']);
      assert.ok(hostPlayers.every((ids) => !ids.includes('admin1')));
      const relayHub = relay.hubs.get(hub);
      assert.deepEqual(relayHub.counts(), { conns: 2, members: 2, tracked: 2, hidden: 1 });
      assert.ok(relayHub.stats.hiddenDropped >= 1, "직접 보낸 프레임은 중계 서버가 버린다(send·updateMe는 클라이언트가 먼저 버린다)");

      // 관전자가 나가도 방에는 아무 일도 없다. 방 목록은 그대로 2명
      const before = room.players().length;
      await watch.leave();
      await sleep(300);
      assert.equal(room.players().length, before);
      assert.equal(relay.registry.list()[0].players, 2);
      // 방이 비면 목록에서 빠진다
      await guestRoom.leave();
      await room.leave();
      const end = Date.now() + 5000;
      while (relay.registry.size && Date.now() < end) await sleep(50);
      assert.equal(relay.registry.size, 0);
    } finally {
      for (const n of nets) { try { await n.close(); } catch (_) { /* noop */ } }
      await relay.close();
    }
  });
});

/* ---------------- 소켓이 관전 표를 잊는다 ---------------- */

describe('HubSocket.watch·unwatch', () => {
  test('관전을 마치면 표를 실은 연결을 다시 쓰지 않고, 같은 방에 일반 참가는 새 연결로', async () => {
    const opened = [];
    class FakeWS {
      constructor(url, protocols) { this.url = url; this.protocols = protocols || null; this.readyState = 0; this.closed = false; opened.push(this); }
      send() {}
      close() { this.closed = true; }
    }
    const { HubSocket } = await import('../js/net/hubsocket.js');
    const s = new HubSocket({ url: 'http://127.0.0.1:1', WebSocket: FakeWS, linkIdleMs: 10, warmIdleMs: 10 });
    const { ticket } = await signSpectateTicket(PRIV, { scope: 'watch', hub: ROOM, now: NOW });
    assert.throws(() => s.watch(ROOM, 'nope'), (e) => e.code === 'BAD_TICKET');
    s.watch(ROOM, ticket);
    const ch = s.channel(ROOM, { presence: true, presenceKey: 'admin' });
    assert.deepEqual(opened.at(-1).protocols, [SPECTATE.PROTOCOL, ticket], '표는 하위 프로토콜로만 간다');
    assert.ok(!opened.at(-1).url.includes(ticket), '주소에는 표가 없다');
    assert.throws(() => s.watch(ROOM, ticket), /이미 쓰는 허브/, '쓰는 중인 허브는 바꾸지 않는다');
    const watched = opened.at(-1);
    s.unwatch(ROOM);
    // 관전 연결이 아직 살아 있어도(채널이 남음) 다음 일반 연결은 표 없이 새로 연다
    ch.emit('left');
    const normal = s.channel(ROOM, { presence: true, presenceKey: 'p1' });
    assert.equal(opened.at(-1).protocols, null, '관전을 마친 뒤 같은 방은 일반 참가자로');
    assert.notEqual(opened.at(-1), watched);
    assert.equal(watched.closed, true, '표를 실은 연결은 닫는다');
    // 잠깐 남은 일반 연결 위로 다시 관전하면 그 연결을 버리고 표를 실어 새로 연다
    normal.emit('left');
    s.watch(ROOM, ticket);
    s.channel(ROOM, { presence: true, presenceKey: 'admin' });
    assert.deepEqual(opened.at(-1).protocols, [SPECTATE.PROTOCOL, ticket]);
    s.close();
  });
});

/* ---------------- Node 어댑터 + 실제 클라이언트: 운영자 명령(docs/ADMIN_INGAME_PLAN.md 7.2) ---------------- */

describe('Node 어댑터에서 실제 클라이언트로 운영자 명령', () => {
  test('운영자 표로 붙어 안내·채팅 금지·강퇴·방 닫기를 하고, 관전 표로는 못 한다', { timeout: 60000 }, async () => {
    const relay = await startRelay({ port: 0, spectateKey: keys.publicKey });
    const nets = [];
    const open = async (id, name) => { const n = await connect({ transport: 'relay', relayUrl: relay.url, playerId: id, name, socket: { backoff: { base: 100, max: 200 } } }); nets.push(n); return n; };
    const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await sleep(30); return fn(); };
    try {
      const hostNet = await open('host2', '방장');
      const guestNet = await open('guest2', '손님');
      const room = await hostNet.createRoom({ name: '운영 방', mapId: 'alley', max: 4 });
      const guestRoom = await guestNet.joinRoom(room.id);
      const hub = room.topic;

      // 관전 표(watch)로 붙은 연결은 명령을 보내도 아무 일이 없다(답도 없다)
      const watchNet = await open('watch2', '관전');
      const wt = await signSpectateTicket(PRIV, { scope: 'watch', hub, now: Date.now() });
      const watch = await watchNet.spectateRoom(hub, wt.ticket);
      const denied = await watch.opCommand('say', { text: '안 돼야 함' }, 800);
      assert.equal(denied.ok, false);

      const opNet = await open('op2', '운영자');
      const ot = await signSpectateTicket(PRIV, { scope: 'op', hub, now: Date.now() });
      const op = await opNet.spectateRoom(hub, ot.ticket);
      assert.deepEqual(op.players().map((p) => p.id).sort(), ['guest2', 'host2'], '운영자는 숨어 있다');

      const notes = [], mutes = [], closed = { host: null, guest: null };
      guestRoom.on('opnote', (x) => notes.push(x.text));
      guestRoom.on('opmute', (x) => mutes.push(x.on));
      guestRoom.on('closed', (x) => { closed.guest = x.reason; });
      room.on('closed', (x) => { closed.host = x.reason; });

      const say = await op.opCommand('say', { text: '운영자 안내입니다' });
      assert.equal(say.ok, true);
      assert.ok(await waitFor(() => notes.length === 1));
      assert.equal(notes[0], '운영자 안내입니다');

      assert.equal((await op.opCommand('mute', { key: 'guest2' })).ok, true);
      assert.ok(await waitFor(() => mutes.length === 1));
      assert.deepEqual(mutes, [true]);
      assert.equal((await op.opCommand('kick', { key: 'nobody' })).reason, 'no_target');

      const kick = await op.opCommand('kick', { key: 'guest2', reason: '시험' });
      assert.deepEqual(kick, { ok: true, n: 1 });
      assert.ok(await waitFor(() => closed.guest === 'kicked:op'), '강퇴된 손님은 운영자 강퇴로 방을 나간다');
      assert.ok(await waitFor(() => room.players().length === 1), '방장 명단에서 손님이 빠진다');

      const close = await op.opCommand('close', { reason: '점검' });
      assert.equal(close.ok, true);
      assert.ok(await waitFor(() => closed.host === 'closed:op'), '방장도 방 닫힘으로 나간다');
      await op.leave();
      await watch.leave();
    } finally {
      for (const n of nets) { try { await n.close(); } catch (_) { /* noop */ } }
      await relay.close();
    }
  });
});
