/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 속 운영자 모드의 서버 쪽을 시험한다(docs/ADMIN_INGAME_PLAN.md 7절). 운영자 표(범위 'op') 서명·확인, 중계 서버가 운영자 표를 받는 것,
 *          운영자 명령(강퇴·채팅 금지·풀기·안내·방 닫기)과 그 프레임 모양, 일반 클라이언트의 위조 막기('op' 메시지, '_op' 메시지 이름·presence 키),
 *          운영자가 아닌 숨은 관전자의 명령 거절, 잠들었다 깨어난 뒤의 운영자·채팅 금지, API POST /admin/spectate op, 0012 마이그레이션.
 */
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPECTATE, isHubScope, readSpectateTicket, signSpectateTicket, verifySpectateTicket } from '../js/net/spectate-ticket.js';
import { generateNoticeKeys, importNoticePrivateKey, importNoticePublicKey } from '../js/net/notice-sign.js';
import { EV } from '../js/game/protocol.js';
import { Hub, OP } from '../server/relay/src/hub.js';
import * as R from '../server/relay/src/rules.js';
import { checkWatch } from '../server/relay/src/admin.js';
import { startRelay } from '../server/relay/src/node.js';
import { route } from '../server/api/src/worker.js';
import { resetAdminKeyCache, spectateRequest } from '../server/api/src/admin.js';

const keys = await generateNoticeKeys();
const PRIV = await importNoticePrivateKey(keys.privateKey);
const PUB = await importNoticePublicKey(keys.publicKey);
const NOW = Date.UTC(2026, 11, 4, 3, 0, 0);
const ROOM = 'skalafps:room:abc123';
const LOCKED = 'skalafps:room:abc123:0123456789abcdef01234567';
const TOPIC = 'realtime:' + ROOM;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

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
const opText = (payload, ref = '30') => msg('op', payload, ref, '1');
/** 연결이 받은 운영자 프레임 [[event, payload]]들 */
const opFrames = (c) => c.of('broadcast').map((x) => x.payload.payload).filter((f) => f.f === '_op').map((f) => f.m[0]);
/** ref로 고른 답 */
const replyOf = (c, ref) => c.of('phx_reply').find((x) => x.ref === ref);

/** 방: alice·bob(보이는 사람), op(운영자), w(운영자가 아닌 숨은 관전자) */
function room({ now = () => NOW } = {}) {
  const hub = new Hub(ROOM, { now });
  const a = fakeConn(), b = fakeConn(), op = fakeConn(), w = fakeConn();
  hub.attach(a); hub.receive(a, joinText('alice')); hub.receive(a, trackText({ id: 'alice', name: 'A' }));
  hub.attach(b); hub.receive(b, joinText('bob')); hub.receive(b, trackText({ id: 'bob', name: 'B' }));
  hub.attach(op, null, { hidden: true, op: true }); hub.receive(op, joinText('admin-op1'));
  hub.attach(w, null, { hidden: true }); hub.receive(w, joinText('watcher'));
  for (const c of [a, b, op, w]) c.take();
  return { hub, a, b, op, w };
}

/* ---------------- 운영자 표 ---------------- */

describe('운영자 표(범위 op)', () => {
  test('서명·확인. 글자 범위는 그 범위만, 배열 범위는 그 안의 것 아무것이나', async () => {
    const o = await signSpectateTicket(PRIV, { scope: 'op', hub: LOCKED, sub: 'user-123456789', now: NOW });
    const c = readSpectateTicket(o.ticket).claims;
    assert.deepEqual([c.s, c.h, c.a, c.exp - c.iat], ['op', LOCKED, 'user-123', SPECTATE.TTL_SEC]);
    assert.ok((await verifySpectateTicket(PUB, o.ticket, { scope: 'op', hub: LOCKED, now: NOW })).ok);
    assert.deepEqual(await verifySpectateTicket(PUB, o.ticket, { scope: 'watch', hub: LOCKED, now: NOW }), { ok: false, reason: 'scope' }, '관전만 받는 곳은 운영자 표를 받지 않는다');
    assert.deepEqual(await verifySpectateTicket(PUB, o.ticket, { scope: 'rooms', now: NOW }), { ok: false, reason: 'scope' });
    assert.ok((await verifySpectateTicket(PUB, o.ticket, { scope: ['watch', 'op'], hub: LOCKED, now: NOW })).ok);
    assert.equal((await verifySpectateTicket(PUB, o.ticket, { scope: ['watch', 'op'], hub: ROOM, now: NOW })).reason, 'hub', '다른 방');
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: LOCKED, now: NOW });
    assert.deepEqual(await verifySpectateTicket(PUB, w.ticket, { scope: 'op', hub: LOCKED, now: NOW }), { ok: false, reason: 'scope' }, '관전 표는 운영자 표가 아니다');
    await assert.rejects(signSpectateTicket(PRIV, { scope: 'op', now: NOW }), '운영자 표는 허브가 있어야 한다');
    await assert.rejects(signSpectateTicket(PRIV, { scope: 'op', hub: R.LOBBY_HUB, now: NOW }));
    // 허브 없는 op 표는 모양부터 거절(서명과 상관없이)
    const [, sig] = o.ticket.split('.');
    const noHub = { ...c }; delete noHub.h;
    assert.equal(readSpectateTicket(Buffer.from(JSON.stringify(noHub)).toString('base64url') + '.' + sig), null);
    // 범위를 바꿔치기하면 서명이 맞지 않는다
    const w2 = { ...readSpectateTicket(w.ticket).claims, s: 'op' };
    const forged = Buffer.from(JSON.stringify(w2)).toString('base64url') + '.' + w.ticket.split('.')[1];
    assert.equal((await verifySpectateTicket(PUB, forged, { scope: 'op', hub: LOCKED, now: NOW })).reason, 'signature');
    assert.deepEqual(['rooms', 'watch', 'op'].map(isHubScope), [false, true, true]);
  });

  test('중계 서버 확인(checkWatch)은 관전·운영자 표를 받고 운영자인지 알려 준다', async () => {
    const o = await signSpectateTicket(PRIV, { scope: 'op', hub: LOCKED, now: NOW });
    const w = await signSpectateTicket(PRIV, { scope: 'watch', hub: LOCKED, now: NOW });
    const r = await signSpectateTicket(PRIV, { scope: 'rooms', now: NOW });
    const hdr = (t) => `${SPECTATE.PROTOCOL}, ${t}`;
    assert.deepEqual(await checkWatch(hdr(o.ticket), LOCKED, keys.publicKey, NOW), { asked: true, ok: true, op: true });
    assert.deepEqual(await checkWatch(hdr(w.ticket), LOCKED, keys.publicKey, NOW), { asked: true, ok: true, op: false });
    assert.equal((await checkWatch(hdr(o.ticket), ROOM, keys.publicKey, NOW)).reason, 'hub');
    assert.equal((await checkWatch(hdr(r.ticket), LOCKED, keys.publicKey, NOW)).reason, 'scope');
  });
});

/* ---------------- 위조 막기 ---------------- */

describe('위조 막기(rules.js)', () => {
  test("'_op'로 시작하는 메시지 이름과 presence 키는 일반 클라이언트가 쓸 수 없다", () => {
    assert.equal(R.checkFrame({ f: 'alice', t: 1, m: [['_opsay', { text: 'x' }]] }, 'alice').error, 'reserved_event');
    assert.equal(R.checkFrame({ f: 'alice', t: 1, m: [['snap', {}], ['_op', {}]] }, 'alice').error, 'reserved_event');
    assert.equal(R.checkFrame({ f: '_op', t: 1, m: [] }, 'alice').error, 'sender_mismatch');
    assert.ok(R.checkFrame({ f: 'alice', t: 1, m: [['op', {}], ['x_op', {}]] }, 'alice').frame, "앞이 '_op'가 아니면 된다");
    assert.equal(R.joinConfig({ config: { presence: { key: '_op' } } }).error, 'reserved_key');
    assert.equal(R.joinConfig({ config: { presence: { key: '_opx' } } }).error, 'reserved_key');
    assert.equal(R.joinConfig({ config: { presence: { key: 'a_op' } } }).key, 'a_op');
  });

  test('채팅 메시지 이름은 게임 protocol.js와 같다, 운영자 글 정리', () => {
    assert.ok(R.isChatEvent(EV.chat), EV.chat);
    assert.ok(R.isChatEvent('chat'));
    for (const x of [EV.state, EV.fire, EV.match, '_meta', 'g2cc', 'gc', null]) assert.equal(R.isChatEvent(x), false, String(x));
    assert.equal(R.cleanOpText('  a' + String.fromCharCode(0, 10, 0x1b, 0x202e) + 'b  ', 40), 'ab');
    assert.equal(R.cleanOpText('가'.repeat(200), OP.SAY_CHARS).length, 120);
    assert.equal(R.cleanOpText(5, 40), '');
  });

  test("일반 참가자는 'op'를 보낼 수 없고 '_op' 메시지·키는 거절된다", () => {
    const { hub, a, b } = room();
    hub.receive(a, opText({ cmd: 'kick', key: 'bob' }));
    assert.deepEqual(replyOf(a, '30').payload, { status: 'error', response: { reason: 'unknown_event' } });
    assert.equal(b.closed, null);
    hub.receive(a, frameText('alice', [['_opkick', { reason: 'x' }, 'bob']]));
    assert.deepEqual(b.sent, [], '위조 프레임은 아무에게도 가지 않는다');
    assert.equal(a.of('system')[0].payload.message, 'reserved_event');
    const c = fakeConn();
    hub.attach(c); hub.receive(c, joinText('_op'));
    assert.deepEqual(c.of('phx_reply')[0].payload, { status: 'error', response: { reason: 'reserved_key' } });
  });

  test('운영자가 아닌 숨은 관전자는 명령을 보내도 아무 일도 없다(답도 없다)', () => {
    const { hub, a, b, w } = room();
    hub.receive(w, opText({ cmd: 'kick', key: 'bob' }));
    hub.receive(w, opText({ cmd: 'say', text: 'hi' }, '31'));
    assert.equal(b.closed, null);
    assert.deepEqual([a.sent, b.sent, w.sent], [[], [], []]);
    assert.equal(hub.stats.op, 0);
    assert.equal(hub.stats.hiddenDropped, 2);
  });
});

/* ---------------- 운영자 명령 ---------------- */

describe('운영자 명령(hub.js)', () => {
  test('kick: 대상에게 _opkick을 먼저 보내고 4010으로 끊는다', () => {
    const { hub, a, b, op } = room();
    hub.receive(op, opText({ cmd: 'kick', key: 'bob', reason: '욕설' + String.fromCharCode(7) + ' 반복' }));
    assert.deepEqual(replyOf(op, '30').payload, { status: 'ok', response: { n: 1 } });
    const last = b.sent[b.sent.length - 1];
    assert.equal(last.event, 'broadcast');
    assert.deepEqual(last.payload.payload.f, '_op');
    assert.equal(last.payload.payload.t, NOW);
    assert.deepEqual(last.payload.payload.m, [['_opkick', { reason: '욕설 반복' }]]);
    assert.deepEqual(b.closed, { code: 4010, reason: 'op_kick' });
    assert.deepEqual(opFrames(a), [], '다른 사람에게는 강퇴 프레임이 가지 않는다');
    assert.ok(a.of('presence_diff').some((d) => d.payload.leaves.bob), '나간 것은 presence로 안다');
    assert.equal(hub.counts().members, 1);
    assert.equal(hub.stats.op, 1);
    // 없는 사람, 틀린 키, 숨은 사람(운영자·관전자)은 대상이 아니다
    hub.receive(op, opText({ cmd: 'kick', key: 'bob' }, '31'));
    assert.deepEqual(replyOf(op, '31').payload.response, { reason: 'no_target' });
    hub.receive(op, opText({ cmd: 'kick', key: 'watcher' }, '32'));
    assert.deepEqual(replyOf(op, '32').payload.response, { reason: 'no_target' });
    hub.receive(op, opText({ cmd: 'kick', key: '__proto__' }, '33'));
    assert.deepEqual(replyOf(op, '33').payload.response, { reason: 'bad_key' });
    hub.receive(op, opText({ cmd: 'ban', key: 'alice' }, '34'));
    assert.deepEqual(replyOf(op, '34').payload.response, { reason: 'bad_op' });
    assert.equal(a.closed, null);
  });

  test('mute: 채팅만 지우고 나머지는 보낸다, unmute로 풀린다, 다시 들어와도 금지는 이어진다', () => {
    const { hub, a, b, op } = room();
    hub.receive(op, opText({ cmd: 'mute', key: 'bob' }));
    assert.deepEqual(replyOf(op, '30').payload, { status: 'ok', response: { n: 1 } });
    assert.deepEqual(opFrames(b), [['_opmute', { on: true }]]);
    assert.deepEqual(opFrames(a), [], '알림은 그 키에게만');
    assert.equal(b.saved.mu, 1);
    a.take(); op.take();
    hub.receive(b, frameText('bob', [['snap', { n: 1 }], [EV.chat, { text: '욕' }], ['chat', { text: 'x' }]]));
    assert.deepEqual(a.of('broadcast')[0].payload.payload.m, [['snap', { n: 1 }]], '채팅만 빠진다');
    assert.deepEqual(op.of('broadcast')[0].payload.payload.m, [['snap', { n: 1 }]], '운영자도 같은 것을 본다');
    a.take();
    hub.receive(b, frameText('bob', [[EV.chat, { text: '욕' }]]));
    assert.deepEqual(a.of('broadcast')[0].payload.payload.m, [], '채팅만 있던 프레임은 빈 m으로 간다');
    assert.equal(hub.stats.mutedChat, 3);
    a.take();
    hub.receive(a, frameText('alice', [[EV.chat, { text: '안녕' }]]));
    assert.deepEqual(b.of('broadcast').at(-1).payload.payload.m, [[EV.chat, { text: '안녕' }]], '다른 사람 채팅은 그대로');

    // 잠들었다 깨어나도 금지가 이어진다(연결 상태 mu)
    const woke = new Hub(ROOM, { now: () => NOW });
    const a2 = fakeConn(), b2 = fakeConn(), op2 = fakeConn();
    assert.ok(woke.attach(a2, a.saved) && woke.attach(b2, b.saved) && woke.attach(op2, op.saved));
    assert.ok(woke.muted.has('bob'));
    woke.receive(b2, frameText('bob', [[EV.chat, { text: '욕' }]]));
    assert.deepEqual(a2.of('broadcast')[0].payload.payload.m, []);
    // 나갔다 같은 키로 다시 들어와도 금지
    hub.detach(b);
    const b3 = fakeConn();
    hub.attach(b3); hub.receive(b3, joinText('bob'));
    assert.equal(b3.saved.mu, 1);
    assert.deepEqual(opFrames(b3), [['_opmute', { on: true }]], '다시 들어오면 채팅 금지를 다시 알린다');
    a.take();
    hub.receive(b3, frameText('bob', [[EV.chat, { text: '욕' }]]));
    assert.deepEqual(a.of('broadcast')[0].payload.payload.m, []);

    hub.receive(op, opText({ cmd: 'unmute', key: 'bob' }, '31'));
    assert.deepEqual(replyOf(op, '31').payload, { status: 'ok', response: { n: 1 } });
    assert.deepEqual(opFrames(b3).at(-1), ['_opmute', { on: false }]);
    assert.equal(b3.saved.mu, undefined);
    a.take();
    hub.receive(b3, frameText('bob', [[EV.chat, { text: '미안' }]]));
    assert.deepEqual(a.of('broadcast')[0].payload.payload.m, [[EV.chat, { text: '미안' }]]);
    // 없는 사람은 금지할 수 없다. 나간 사람의 금지는 풀 수 있다
    hub.receive(op, opText({ cmd: 'mute', key: 'nobody' }, '32'));
    assert.deepEqual(replyOf(op, '32').payload.response, { reason: 'no_target' });
    hub.receive(op, opText({ cmd: 'mute', key: 'alice' }, '33'));
    hub.detach(a);
    hub.receive(op, opText({ cmd: 'unmute', key: 'alice' }, '34'));
    assert.deepEqual(replyOf(op, '34').payload, { status: 'ok', response: { n: 0 } });
    assert.equal(hub.muted.size, 0);
  });

  test('say: 숨은 연결까지 방 전원에게, 빈 글은 거절', () => {
    const { hub, a, b, op, w } = room();
    hub.receive(op, opText({ cmd: 'say', text: '  곧 점검합니다' + String.fromCharCode(0) + '. ' + 'x'.repeat(200) }));
    assert.deepEqual(replyOf(op, '30').payload, { status: 'ok', response: { n: 4 } });
    const want = ['_opsay', { text: ('곧 점검합니다. ' + 'x'.repeat(200)).slice(0, 120) }];
    for (const c of [a, b, op, w]) assert.deepEqual(opFrames(c), [want]);
    hub.receive(op, opText({ cmd: 'say', text: String.fromCharCode(1, 2) + '   ' }, '31'));
    assert.deepEqual(replyOf(op, '31').payload.response, { reason: 'bad_text' });
    hub.receive(op, opText({ cmd: 'say', text: { x: 1 } }, '32'));
    assert.deepEqual(replyOf(op, '32').payload.response, { reason: 'bad_text' });
  });

  test('close: 보이는 연결을 _opclose 뒤 4011로 끊고 10분 동안 새로 받지 않는다', () => {
    let t = NOW;
    const { hub, a, b, op, w } = room({ now: () => t });
    hub.receive(op, opText({ cmd: 'close', reason: '점검' }));
    assert.deepEqual(replyOf(op, '30').payload, { status: 'ok', response: { n: 2 } });
    for (const c of [a, b]) {
      assert.deepEqual(c.sent.at(-1).payload.payload.m, [['_opclose', { reason: '점검' }]]);
      assert.deepEqual(c.closed, { code: 4011, reason: 'op_close' });
    }
    assert.deepEqual([op.closed, w.closed], [null, null], '숨은 연결은 남는다');
    assert.equal(hub.roomInfo(), null);
    assert.equal(hub.isClosed(), true);
    assert.equal(hub.canAccept(), false);
    assert.equal(hub.canAccept({ hidden: true }), true, '운영자·관전자는 붙을 수 있다');
    // 이미 붙은 연결이 새로 참가해도 거절
    const c = fakeConn();
    hub.attach(c); hub.receive(c, joinText('carol'));
    assert.deepEqual(c.of('phx_reply')[0].payload, { status: 'error', response: { reason: 'room_closed' } });
    const s = fakeConn();
    hub.attach(s, null, { hidden: true }); hub.receive(s, joinText('watcher2'));
    assert.equal(s.of('phx_reply')[0].payload.status, 'ok');
    t = NOW + OP.CLOSE_MS + 1;
    assert.equal(hub.canAccept(), true, '10분 뒤에는 다시 받는다');
    hub.receive(c, joinText('carol', '5'));
    assert.equal(replyOf(c, '5').payload.status, 'ok');
  });

  test('참가 전 명령, 지난 참가의 명령은 거절. 운영자는 깨어나도 운영자다', () => {
    const hub = new Hub(ROOM, { now: () => NOW });
    const a = fakeConn(), op = fakeConn();
    hub.attach(a); hub.receive(a, joinText('alice'));
    hub.attach(op, null, { hidden: true, op: true });
    hub.receive(op, opText({ cmd: 'kick', key: 'alice' }));
    assert.deepEqual(replyOf(op, '30').payload.response, { reason: 'not_joined' });
    hub.receive(op, joinText('admin-op1', '7'));
    hub.receive(op, msg('op', { cmd: 'say', text: 'x' }, '31', '1'));
    assert.deepEqual(replyOf(op, '31').payload.response, { reason: 'stale_join' });
    assert.deepEqual([op.saved.h, op.saved.o], [1, 1]);
    const woke = new Hub(ROOM, { now: () => NOW });
    const a2 = fakeConn(), op2 = fakeConn();
    woke.attach(a2, a.saved); woke.attach(op2, op.saved);
    woke.receive(op2, msg('op', { cmd: 'kick', key: 'alice' }, '32', '7'));
    assert.deepEqual(replyOf(op2, '32').payload, { status: 'ok', response: { n: 1 } });
    assert.equal(a2.closed.code, 4010);
    // 남긴 상태에 o만 끼워 넣어도(h 없이) 운영자가 되지 않는다
    const woke2 = new Hub(ROOM, { now: () => NOW });
    const x = fakeConn(), y = fakeConn();
    woke2.attach(y, { ...a.saved, id: 'y' });
    woke2.attach(x, { ...a.saved, id: 'x', o: 1, m: { ...a.saved.m, key: 'mallory' } });
    woke2.receive(x, msg('op', { cmd: 'kick', key: 'alice' }, '33', '1'));
    assert.deepEqual(replyOf(x, '33').payload.response, { reason: 'unknown_event' });
    assert.equal(y.closed, null);
  });
});

/* ---------------- Node 어댑터 ---------------- */

/** 원시 WebSocket 하나 → { ws, got:[메시지], closed:Promise<{code, reason}>, send(o) } */
async function wsOpen(url, protocols) {
  const ws = new WebSocket(url, protocols);
  const got = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  const closed = new Promise((res) => ws.addEventListener('close', (e) => res({ code: e.code, reason: e.reason })));
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  return { ws, got, closed, send: (o) => ws.send(typeof o === 'string' ? o : JSON.stringify(o)) };
}
async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(20); }
  throw new Error('시간 초과');
}

describe('Node 어댑터에서 운영자 연결', () => {
  test('운영자 표로 붙어 강퇴·방 닫기. 관전 표로는 명령이 듣지 않는다', { timeout: 30000 }, async () => {
    const relay = await startRelay({ port: 0, spectateKey: keys.publicKey });
    const socks = [];
    const wsUrl = relay.url.replace(/^http/, 'ws') + '/ws?hub=' + encodeURIComponent(ROOM);
    const open = async (protocols) => { const s = await wsOpen(wsUrl, protocols); socks.push(s); return s; };
    try {
      const player = async (key) => {
        const s = await open();
        s.send(joinText(key));
        await until(() => s.got.find((m) => m.event === 'phx_reply' && m.ref === '1'));
        return s;
      };
      const a = await player('alice');
      const b = await player('bob');
      const ot = await signSpectateTicket(PRIV, { scope: 'op', hub: ROOM, now: Date.now() });
      const wt = await signSpectateTicket(PRIV, { scope: 'watch', hub: ROOM, now: Date.now() });
      const op = await open([SPECTATE.PROTOCOL, ot.ticket]);
      assert.equal(op.ws.protocol, SPECTATE.PROTOCOL);
      const w = await open([SPECTATE.PROTOCOL, wt.ticket]);
      for (const s of [op, w]) { s.send(joinText('admin-op1')); await until(() => s.got.find((m) => m.event === 'phx_reply' && m.ref === '1')); }
      assert.equal(relay.stats.operators, 1);
      assert.equal(relay.stats.spectators, 2);
      // 다른 방의 운영자 표는 거절
      const other = await signSpectateTicket(PRIV, { scope: 'op', hub: LOCKED, now: Date.now() });
      await assert.rejects(wsOpen(wsUrl, [SPECTATE.PROTOCOL, other.ticket]));

      // 관전 표로는 명령이 듣지 않는다(답도 없다)
      w.send(opText({ cmd: 'kick', key: 'bob' }, '40'));
      // 운영자 강퇴
      op.send(opText({ cmd: 'kick', key: 'bob', reason: '테스트' }, '41'));
      const r = await until(() => op.got.find((m) => m.ref === '41'));
      assert.deepEqual(r.payload, { status: 'ok', response: { n: 1 } });
      const bc = await b.closed;
      assert.deepEqual(bc, { code: 4010, reason: 'op_kick' });
      assert.deepEqual(b.got.filter((m) => m.event === 'broadcast').at(-1).payload.payload.m, [['_opkick', { reason: '테스트' }]]);
      assert.equal(w.got.find((m) => m.ref === '40'), undefined);

      // 방 닫기: 보이는 사람은 끊기고 새 보이는 연결은 503
      op.send(opText({ cmd: 'close', reason: '' }, '42'));
      assert.deepEqual((await a.closed), { code: 4011, reason: 'op_close' });
      await assert.rejects(wsOpen(wsUrl));
      const again = await open([SPECTATE.PROTOCOL, ot.ticket]);
      assert.equal(again.ws.readyState, WebSocket.OPEN, '운영자는 다시 붙을 수 있다');
    } finally {
      for (const s of socks) try { s.ws.close(); } catch (_) { /* 이미 닫힘 */ }
      await relay.close();
    }
  });
});

/* ---------------- API ---------------- */

const ADMIN = 'https://admin.test';
const ENV = Object.freeze({
  ALLOWED_ORIGINS: `https://game.test,${ADMIN}`, ADMIN_ORIGINS: ADMIN,
  SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', NOTICE_PRIVATE_KEY: keys.privateKey
});
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = () => `${b64({ alg: 'ES256' })}.${b64({ sub: 'user-1abcdefgh', role: 'authenticated', aal: 'aal1', exp: Math.floor(NOW / 1000) + 600 })}.c2ln`;
function fakeSupabase({ invalid = false } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    if (invalid) return new Response(JSON.stringify({ ok: false, error: 'INVALID' }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, id: 1 }), { status: 200 });
  };
  return { fetch, calls };
}
async function spectateCall(body, db = fakeSupabase()) {
  const res = await route(new Request('https://api.test/admin/spectate', { method: 'POST', headers: { 'content-type': 'application/json', origin: ADMIN }, body: JSON.stringify(body) }),
    ENV, { fetch: db.fetch, now: () => NOW, log: () => {} });
  return { status: res.status, body: await res.json(), db };
}

describe('POST /admin/spectate op', () => {
  beforeEach(() => resetAdminKeyCache());

  test('op: true와 방 허브 → 운영자 표, 기록 op.enter(비밀 값 지움)', async () => {
    assert.deepEqual(spectateRequest({ hub: LOCKED, op: true }), { scope: 'op', hub: LOCKED });
    assert.equal(spectateRequest({ op: true }), null);
    assert.equal(spectateRequest({ hub: R.LOBBY_HUB, op: true }), null);
    assert.deepEqual(spectateRequest({ hub: LOCKED, op: 'yes' }), { scope: 'watch', hub: LOCKED }, 'true만 운영자');
    const r = await spectateCall({ accessToken: jwt(), hub: LOCKED, op: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.scope, 'op');
    assert.ok((await verifySpectateTicket(PUB, r.body.ticket, { scope: 'op', hub: LOCKED, now: NOW })).ok);
    assert.deepEqual(r.db.calls[0].body, { p_action: 'op.enter', p_target: 'skalafps:room:abc123:***', p_detail: { locked: true } });
    const bad = await spectateCall({ accessToken: jwt(), op: true });
    assert.deepEqual([bad.status, bad.body], [400, { ok: false, error: 'BAD_REQUEST' }]);
    assert.equal(bad.db.calls.length, 0);
    // 0012를 실행하기 전(DB가 op.enter를 모른다)에는 표를 주지 않는다
    const before = await spectateCall({ accessToken: jwt(), hub: ROOM, op: true }, fakeSupabase({ invalid: true }));
    assert.deepEqual([before.status, before.body], [502, { ok: false, error: 'DB_UNAVAILABLE' }]);
  });

  test('0012 마이그레이션: 앞서 받던 일을 모두 두고 op.* 6개와 묶음 op를 더한다', () => {
    const sql = readFileSync(new URL('../supabase/migrations/0012_admin_op.sql', import.meta.url), 'utf8');
    const ops = ['op.enter', 'op.kick', 'op.mute', 'op.unmute', 'op.say', 'op.close'];
    const all = ['auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view', 'spectate.rooms', 'spectate.watch', 'player.honor', ...ops];
    const list = (re) => { const m = re.exec(sql); assert.ok(m, String(re)); return [...m[1].matchAll(/'([a-z.]+)'/g)].map((x) => x[1]); };
    assert.deepEqual(list(/check \(action in \(([^)]*)\)\)/), all, '기록 표 검사');
    assert.deepEqual(list(/p_action not in \(([^)]*)\)/), ['auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'spectate.rooms', 'spectate.watch', ...ops], 'audit_add');
    assert.deepEqual(list(/v_action not in \(([^)]*)\)/), all, 'audit_list 정확한 이름');
    assert.deepEqual(list(/v_group boolean := coalesce\(v_action in \(([^)]*)\)/), ['auth', 'notice', 'feedback', 'player', 'spectate', 'op']);
    // 앞 마이그레이션의 기록 표 검사에 있던 일은 모두 남아 있다
    for (const f of ['0005_admin_console.sql', '0007_spectate_audit.sql', '0008_titles.sql']) {
      const old = readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8');
      const m = /check \(action in \(([^)]*)\)\)/.exec(old);
      for (const x of [...m[1].matchAll(/'([a-z.]+)'/g)].map((y) => y[1])) assert.ok(all.includes(x), f + ' ' + x);
    }
    assert.match(sql, /grant execute on function public\.fps_admin_audit_add\(text, text, jsonb\) to authenticated;/);
    assert.match(sql, /insert into public\.fps_schema_migrations \(version, name\) values \(12, 'admin_op'\)/);
    const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
    assert.ok(schema.includes("'op.enter'"), 'schema.sql 사본에도 들어 있다');
  });
});

test('운영자 연결은 연결한 때부터 1시간까지만 명령을 보낸다(열어 둔 탭이 끝없이 힘을 갖지 않게)', () => {
  let now = NOW;
  const hub = new Hub(ROOM, { now: () => now });
  const a = fakeConn(), op = fakeConn();
  hub.attach(a); hub.receive(a, joinText('alice'));
  hub.attach(op, null, { hidden: true, op: true }); hub.receive(op, joinText('op1'));
  hub.receive(op, opText({ cmd: 'say', text: '안내' }, '50'));
  assert.equal(replyOf(op, '50').payload.status, 'ok');
  now += OP.SESSION_MS + 1000;
  hub.receive(op, opText({ cmd: 'kick', key: 'alice' }, '51'));
  assert.deepEqual(replyOf(op, '51').payload, { status: 'error', response: { reason: 'op_expired' } });
  assert.ok(hub.conns.has(a), '손님은 그대로');
});
