/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 속 운영자 모드의 게임 쪽을 시험한다. 명령 한 줄 나누기, 대상 찾기(번호·닉네임 앞부분·presence 키), 고정폭 표, Tab 채우기,
 *          주소 조각의 op=1, 방(net/room.js)의 운영자 제어 프레임(중계 서버 방에서만)과 opCommand, 채널 push(phx_reply 기다리기),
 *          콘솔 탭 다리(op-bridge.js)의 origin·보낸 창 검사와 시간 초과, 기록이 먼저 성공해야 중계 서버에 보내는 실행기.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLine, resolveTarget, formatTable, completeCommand, textWidth, clip, findCommand, createOpRunner, renderData, renderPlayer,
  ticketExpMs, ticketScope, cleanArg, cellText, OP_NAMES
} from '../js/game/op-commands.js';
import { createOpBridge, adminOrigin, isBridgeReply, OP_BRIDGE } from '../js/game/op-bridge.js';
import { parseSpectateHash, spectateUrl } from '../js/game/spectate-link.js';
import { Room, OP_SENDER } from '../js/net/room.js';
import { Channel, Emitter } from '../js/net/realtime.js';

const HUB = 'skalafps:room:abc123';
const TICKET = 'eyJ2IjoxLCJzIjoib3AiLCJleHAiOjE3MDAwMDAwMDB9.' + 'A'.repeat(86);

describe('명령 한 줄 나누기', () => {
  test('명령은 소문자, 큰따옴표는 한 말, rest는 원문', () => {
    assert.deepEqual(parseLine('  KICK "big boss" 욕설 도배 '), { cmd: 'kick', args: ['big boss', '욕설', '도배'], rest: '"big boss" 욕설 도배' });
    assert.deepEqual(parseLine(''), { cmd: '', args: [], rest: '' });
    assert.equal(parseLine('say   안녕   하세요').rest, '안녕   하세요');
  });
  test('별칭과 모르는 명령', () => {
    assert.equal(findCommand('who').name, 'players');
    assert.equal(findCommand('LS').name, 'players');
    assert.equal(findCommand('nope'), null);
  });
  test('제어 문자는 지우고 길이를 자른다', () => {
    assert.equal(cleanArg('a' + String.fromCharCode(0) + 'b' + String.fromCharCode(10) + 'c', 40), 'a b c');
    assert.equal(cleanArg('x'.repeat(50), 40).length, 40);
  });
});

describe('대상 찾기', () => {
  const list = [{ key: 'p1', name: 'Alpha' }, { key: 'p2', name: 'alpine' }, { key: 'p3', name: '블루팀장' }, { key: 'p4', name: 'Bravo' }];
  test('번호, 키, 닉네임(대소문자 무시)', () => {
    assert.equal(resolveTarget(list, '2').row.key, 'p2');
    assert.equal(resolveTarget(list, 'p4').row.name, 'Bravo');
    assert.equal(resolveTarget(list, 'ALPHA').row.key, 'p1');   // 정확히 맞는 것이 앞부분 여럿보다 먼저
    assert.equal(resolveTarget(list, 'br').row.key, 'p4');
    assert.equal(resolveTarget(list, '블루').row.key, 'p3');
  });
  test('여럿·없음·빈 값', () => {
    const many = resolveTarget(list, 'al');
    assert.equal(many.ok, false);
    assert.equal(many.reason, 'many');
    assert.equal(many.matches.length, 2);
    assert.equal(resolveTarget(list, 'zzz').reason, 'none');
    assert.equal(resolveTarget(list, ' ').reason, 'empty');
    assert.equal(resolveTarget(list, '9').reason, 'none');
  });
});

describe('표와 채우기', () => {
  test('한글은 두 칸으로 세어 줄을 맞춘다', () => {
    assert.equal(textWidth('ab한글'), 6);
    const lines = formatTable(['No', '이름', 'K/D'], [[1, '가나다', '3/1'], [12, 'bob', '10/0']], { align: ['r', 'l', 'r'] });
    assert.equal(lines.length, 4);
    assert.match(lines[1], /^-+ {2}-+ {2}-+$/);
    const widths = lines.map((l) => textWidth(l));
    assert.equal(new Set(widths).size, 1, '모든 줄의 너비가 같다: ' + JSON.stringify(lines));
    assert.equal(lines[3].startsWith('12'), true);
  });
  test('긴 칸은 자르고 빈 칸은 -', () => {
    assert.equal(clip('abcdefghij', 5), 'abcd~');
    assert.match(formatTable(['a', 'b'], [['', 'x']])[2], /^- {2}x$/);
  });
  test('Tab 채우기', () => {
    assert.equal(completeCommand('ki').done, 'kick ');
    const r = completeCommand('m');
    assert.equal(r.done, 'mute ');
    const u = completeCommand('u');
    assert.equal(u.done, 'unmute ');
    const p = completeCommand('pl');
    assert.equal(p.done, 'player');
    assert.deepEqual(p.matches, ['players', 'player']);
    assert.ok(OP_NAMES.includes('who'));
  });
  test('콘솔 탭 데이터: 목록은 표, 시각 ms는 날짜, 나머지 숫자는 한 줄', () => {
    const out = renderData({ items: [{ id: 3, name: 'kim', points: 10, coins: 0, createdAt: Date.UTC(2026, 10, 1), providers: ['google'] }], total: 1 }, ['id', 'name', 'points', 'coins', 'createdAt', 'providers']);
    assert.equal(out.length, 4);
    assert.match(out[2].text, /kim/);
    assert.match(out[2].text, /2026-11-0[12]/);
    assert.match(out[2].text, /google/);
    assert.equal(out[3].text, 'total 1');
    assert.equal(renderData({ items: [] })[0].tone, 'dim');
    const ov = renderData({ now: 1, players: { total: 5, new24h: 1 }, lastNotice: null }).map((l) => l.text);
    assert.ok(ov.some((l) => /^players\.total\s+5$/.test(l)));
    assert.equal(cellText(true), 'Y');
  });
  test('player 답은 계정, 전적, 포인트 기록, 주문을 나눠 보인다', () => {
    const out = renderPlayer({ player: { id: 42, name: 'kim', stats: { kills: 3 } }, pointsLog: [{ at: Date.now(), type: 'match', delta: 5 }], orders: [] }).map((l) => l.text);
    assert.ok(out.some((l) => /^id\s+42$/.test(l)));
    assert.ok(out.includes('kills 3'));
    assert.ok(out.includes('pointsLog'));
    assert.ok(!out.includes('orders'));
  });
  test('표의 끝나는 시각(초 → ms), 못 읽으면 0', () => {
    assert.equal(ticketExpMs(TICKET), 1700000000000);
    assert.equal(ticketExpMs('nope'), 0);
  });
  test('표 범위: 운영자 표면 op, 관전 표면 watch(화면 안내용), 못 읽으면 빈 글자', () => {
    assert.equal(ticketScope(TICKET), 'op');
    assert.equal(ticketScope(Buffer.from(JSON.stringify({ v: 1, s: 'watch', exp: 1 })).toString('base64url') + '.' + 'A'.repeat(86)), 'watch');
    assert.equal(ticketScope('nope'), '');
  });
});

describe('주소 조각 op=1', () => {
  test('op=1이면 op:true, 없으면 예전 모양 그대로', () => {
    assert.deepEqual(parseSpectateHash(`#spectate=${HUB}&t=${TICKET}&op=1`), { hub: HUB, ticket: TICKET, op: true });
    assert.deepEqual(parseSpectateHash(`#spectate=${HUB}&t=${TICKET}`), { hub: HUB, ticket: TICKET });
    assert.deepEqual(parseSpectateHash(`#spectate=${HUB}&t=${TICKET}&op=yes`), { hub: HUB, ticket: TICKET });
    const url = spectateUrl('https://game.example/#x', HUB, TICKET, true);
    assert.ok(url.endsWith('&op=1'));
    assert.deepEqual(parseSpectateHash(url.slice(url.indexOf('#'))), { hub: HUB, ticket: TICKET, op: true });
  });
});

/** Room이 쓰는 만큼만 흉내 낸 net·채널 */
function fakeNet(transport, reply) {
  const ch = new Emitter();
  ch.state = 'joined';
  ch.pushed = [];
  ch.sent = [];
  ch.push = async (event, payload, ms) => { ch.pushed.push({ event, payload, ms }); return reply || { status: 'ok', response: { n: 2 } }; };
  ch.sendJson = (ev, json) => { ch.sent.push([ev, json]); return true; };
  ch.leave = async () => {};
  const net = {
    transport,
    me: { id: 'pme', name: 'op' },
    opts: {},
    socket: { channel: () => ch },
    lobby: Object.assign(new Emitter(), { _setHosted() {}, _clearHosted() {}, rooms: () => [] })
  };
  return { net, ch };
}
function frame(ch, p) { ch.emit('broadcast', 'f', p); }
const closedOf = (room) => new Promise((res) => room.on('closed', (e) => res(e.reason)));

describe('방의 운영자 제어 프레임', () => {
  test('중계 서버 방: _opsay → opnote, _opmute → opmute, _opkick → kicked:op', async () => {
    const { net, ch } = fakeNet('relay');
    const room = new Room(net, 'abc123', {});
    const notes = [], mutes = [];
    room.on('opnote', (e) => notes.push(e.text));
    room.on('opmute', (e) => mutes.push(e.on));
    frame(ch, { f: OP_SENDER, t: 1, m: [['_opsay', { text: '  점검  안내 ' }], ['_opmute', { on: true }], ['_opmute', { on: false }]] });
    assert.deepEqual(notes, ['점검 안내']);
    assert.deepEqual(mutes, [true, false]);
    assert.equal(room._heard.has(OP_SENDER), false, '운영자 프레임은 수신 기록에 남지 않는다');
    const closed = closedOf(room);
    frame(ch, { f: OP_SENDER, t: 2, m: [['_opkick', { reason: 'spam' }]] });
    assert.equal(await closed, 'kicked:op');
  });
  test('_opclose → closed:op', async () => {
    const { net, ch } = fakeNet('relay');
    const room = new Room(net, 'abc123', {});
    const closed = closedOf(room);
    frame(ch, { f: OP_SENDER, t: 2, m: [['_opclose', { reason: 'x' }]] });
    assert.equal(await closed, 'closed:op');
  });
  test('Supabase 방은 f:_op를 버리고, 일반 사람이 보낸 _op 메시지도 아무 일 없다', async () => {
    const { net, ch } = fakeNet('supabase');
    const room = new Room(net, 'abc123', {});
    let fired = 0;
    room.on('opnote', () => fired++);
    room.on('closed', () => fired++);
    frame(ch, { f: OP_SENDER, t: 1, m: [['_opsay', { text: 'fake' }], ['_opkick', {}]] });
    frame(ch, { f: 'p2', t: 1, m: [['_opsay', { text: 'fake' }], ['_opkick', {}]] });
    frame(ch, { f: 'p2', t: 1, r: [[OP_SENDER, 1, [['_opkick', {}]]]] });
    assert.equal(fired, 0);
    assert.equal(room.closed, false);
    assert.equal(room._heard.has(OP_SENDER), false);
    await room.leave();
    // 중계 서버 방이라도 보낸 사람이 사람 키면 _opkick은 내부 이벤트로 버려진다
    const relay = fakeNet('relay');
    const r2 = new Room(relay.net, 'abc123', {});
    frame(relay.ch, { f: 'p2', t: 1, m: [['_opkick', {}], ['_opclose', {}]] });
    assert.equal(r2.closed, false);
    await r2.leave();
  });
  test('opCommand: 운영자 관전 연결만, payload는 cmd + 문자열 칸', async () => {
    const { net, ch } = fakeNet('relay');
    const room = new Room(net, 'abc123', { spectate: true, hub: HUB });
    assert.deepEqual(await room.opCommand('kick', { key: 'p2', reason: '도배', n: 5 }), { ok: true, n: 2 });
    assert.deepEqual(ch.pushed[0].event, 'op');
    assert.deepEqual(ch.pushed[0].payload, { cmd: 'kick', key: 'p2', reason: '도배' });
    await room.leave();
    const bad = fakeNet('relay', { status: 'error', response: { reason: 'no_target' } });
    const r2 = new Room(bad.net, 'abc123', { spectate: true, hub: HUB });
    assert.deepEqual(await r2.opCommand('kick', { key: 'zz' }), { ok: false, reason: 'no_target' });
    await r2.leave();
    const to = fakeNet('relay', { status: 'timeout', response: {} });
    const r3 = new Room(to.net, 'abc123', { spectate: true, hub: HUB });
    assert.deepEqual(await r3.opCommand('say', { text: 'x' }), { ok: false, reason: 'timeout' });
    await r3.leave();
    // 일반 연결, Supabase 방은 보내지 않는다
    const plain = fakeNet('relay');
    const r4 = new Room(plain.net, 'abc123', {});
    assert.deepEqual(await r4.opCommand('kick', { key: 'p2' }), { ok: false, reason: 'not_op' });
    assert.equal(plain.ch.pushed.length, 0);
    await r4.leave();
    const sb = fakeNet('supabase');
    const r5 = new Room(sb.net, 'abc123', { spectate: true, hub: HUB });
    assert.deepEqual(await r5.opCommand('kick', { key: 'p2' }), { ok: false, reason: 'not_op' });
    await r5.leave();
  });
});

describe('채널 push', () => {
  test('참가한 채널은 join_ref를 붙여 socket.request로 보내고, 참가 전이면 disconnected', async () => {
    const reqs = [];
    const socket = { timeoutMs: 1000, isOpen: () => true, request: async (msg, ms) => { reqs.push([msg, ms]); return { status: 'ok', response: { n: 1 } }; } };
    const ch = new Channel(socket, HUB, {});
    assert.deepEqual(await ch.push('op', { cmd: 'say' }), { status: 'disconnected', response: {} });
    ch.state = 'joined';
    ch.joinRef = '7';
    assert.deepEqual(await ch.push('op', { cmd: 'say', text: 'hi' }, 500), { status: 'ok', response: { n: 1 } });
    assert.deepEqual(reqs[0], [{ topic: 'realtime:' + HUB, event: 'op', payload: { cmd: 'say', text: 'hi' }, join_ref: '7' }, 500]);
  });
});

/** 다리 시험용 창: message 듣는 곳과 opener */
function fakeWin(opener) {
  const ls = new Set();
  return {
    opener,
    addEventListener: (type, fn) => { if (type === 'message') ls.add(fn); },
    removeEventListener: (type, fn) => ls.delete(fn),
    deliver: (e) => { for (const fn of [...ls]) fn(e); },
    listeners: ls
  };
}
const ADMIN = { admin: { url: 'https://admin.example.com/console' } };

describe('콘솔 탭 다리', () => {
  test('origin은 admin.url에서, 빈 값이나 이상한 주소는 꺼짐', () => {
    assert.equal(adminOrigin(ADMIN), 'https://admin.example.com');
    assert.equal(adminOrigin({ admin: { url: '' } }), '');
    assert.equal(adminOrigin({ admin: { url: 'javascript:alert(1)' } }), '');
    assert.equal(adminOrigin({}), '');
  });
  test('그 origin과 opener에서 온 답만 받는다', async () => {
    const sent = [];
    const opener = { closed: false, postMessage: (m, o) => sent.push([m, o]) };
    const win = fakeWin(opener);
    const bridge = createOpBridge({ win, config: ADMIN, timeoutMs: 200 });
    const p = bridge.request('lookup', { q: 'kim' });
    assert.equal(sent.length, 1);
    const [msg, origin] = sent[0];
    assert.equal(origin, 'https://admin.example.com');
    assert.deepEqual({ ...msg, id: 'x' }, { wh: 'op', v: 1, id: 'x', cmd: 'lookup', args: { q: 'kim' } });
    const reply = { wh: 'op', v: OP_BRIDGE.version, id: msg.id, ok: true, data: { items: [] } };
    win.deliver({ origin: 'https://evil.example', source: opener, data: reply });          // 다른 origin
    win.deliver({ origin: 'https://admin.example.com', source: {}, data: reply });         // 다른 창
    win.deliver({ origin: 'https://admin.example.com', source: opener, data: { ...reply, wh: 'x' } });
    win.deliver({ origin: 'https://admin.example.com', source: opener, data: reply });
    assert.deepEqual(await p, { ok: true, data: { items: [] } });
    assert.equal(isBridgeReply({ origin: 'https://admin.example.com', source: opener, data: reply }, 'https://admin.example.com', null), false);
    bridge.dispose();
    assert.equal(win.listeners.size, 0);
  });
  test('opener가 없거나 닫혔거나 답이 없으면 NO_CONSOLE, 오류 답은 error로', async () => {
    assert.deepEqual(await createOpBridge({ win: fakeWin(null), config: ADMIN }).request('ping'), { ok: false, error: 'NO_CONSOLE' });
    assert.deepEqual(await createOpBridge({ win: fakeWin({ closed: true, postMessage() {} }), config: ADMIN }).request('ping'), { ok: false, error: 'NO_CONSOLE' });
    assert.deepEqual(await createOpBridge({ win: fakeWin({ closed: false, postMessage() {} }), config: {} }).request('ping'), { ok: false, error: 'NO_CONSOLE' });
    const silent = createOpBridge({ win: fakeWin({ closed: false, postMessage() {} }), config: ADMIN, timeoutMs: 30 });
    assert.deepEqual(await silent.request('ping'), { ok: false, error: 'NO_CONSOLE' });
    const opener = { closed: false, postMessage: (m) => queueMicrotask(() => win.deliver({ origin: 'https://admin.example.com', source: opener, data: { wh: 'op', v: 1, id: m.id, ok: false, error: 'SIGNED_OUT' } })) };
    const win = fakeWin(opener);
    assert.deepEqual(await createOpBridge({ win, config: ADMIN }).request('audit', {}), { ok: false, error: 'SIGNED_OUT' });
  });
});

describe('실행기: 기록 먼저', () => {
  function env(bridgeReply = { ok: true, data: { id: 1 } }) {
    const calls = [];
    return {
      calls,
      roomInfo: () => ({ name: '방1', mode: 'team', map: 'jetty', status: 'waiting', count: 2, max: 8, host: 'Alpha', transport: 'relay', hub: HUB }),
      players: () => [{ key: 'p1', name: 'Alpha', title: '', team: 'Blue', kills: 1, deaths: 0 }, { key: 'p2', name: 'Bravo', title: '', team: 'Red', kills: null, deaths: null }],
      opCommand: async (cmd, args) => { calls.push(['relay', cmd, args]); return { ok: true, n: 1 }; },
      bridge: { request: async (cmd, args) => { calls.push(['bridge', cmd, args]); return typeof bridgeReply === 'function' ? bridgeReply(cmd) : bridgeReply; } },
      status: () => ({ conn: 'connected', ticketExp: Date.now() + 65000 })
    };
  }
  test('kick: audit → 중계 서버 순서, 대상과 사유를 싣는다', async () => {
    const e = env();
    const out = await createOpRunner(e)('kick bra 욕설 도배');
    assert.deepEqual(e.calls, [
      ['bridge', 'audit', { action: 'op.kick', target: 'skalafps:room:abc123 방1 Bravo', detail: { reason: '욕설 도배', key: 'p2', name: 'Bravo' } }],
      ['relay', 'kick', { key: 'p2', reason: '욕설 도배' }]
    ]);
    assert.equal(out.lines[0].tone, 'ok');
  });
  test('콘솔 탭이 없으면 아무것도 보내지 않는다', async () => {
    const e = env({ ok: false, error: 'NO_CONSOLE' });
    const run = createOpRunner(e);
    for (const line of ['kick 1', 'mute 1', 'unmute 1', 'say 안녕', 'closeroom confirm 점검']) {
      const out = await run(line);
      assert.equal(out.lines[0].tone, 'err', line);
    }
    assert.equal(e.calls.filter((c) => c[0] === 'relay').length, 0);
  });
  test('closeroom은 confirm이 있어야 하고, close로 보낸다', async () => {
    const e = env();
    const run = createOpRunner(e);
    await run('closeroom');
    assert.equal(e.calls.length, 0);
    await run('closeroom confirm 점검 중');
    assert.deepEqual(e.calls[1], ['relay', 'close', { reason: '점검 중' }]);
    assert.equal(e.calls[0][2].action, 'op.close');
  });
  test('mute/say의 action과 내용', async () => {
    const e = env();
    const run = createOpRunner(e);
    await run('mute alpha');
    await run('unmute p1');
    await run('say   곧 점검해요  ');
    assert.deepEqual(e.calls.filter((c) => c[0] === 'bridge').map((c) => c[2].action), ['op.mute', 'op.unmute', 'op.say']);
    assert.deepEqual(e.calls.filter((c) => c[0] === 'relay').map((c) => [c[1], c[2]]), [['mute', { key: 'p1' }], ['unmute', { key: 'p1' }], ['say', { text: '곧 점검해요' }]]);
  });
  test('대상을 못 찾으면 기록도 하지 않는다', async () => {
    const e = env();
    const out = await createOpRunner(e)('kick zed');
    assert.equal(out.lines[0].tone, 'err');
    assert.equal(e.calls.length, 0);
  });
  test('게임 명령: players 표, room, help, clear, exit, 모르는 명령', async () => {
    const run = createOpRunner(env());
    const pl = (await run('who')).lines.map((l) => l.text);
    assert.equal(pl.length, 4);
    assert.match(pl[2], /^ *1 {2}Alpha/);
    assert.match(pl[2], /1\/0/);
    assert.match(pl[3], /p2$/);
    assert.ok((await run('room')).lines.some((l) => l.text.includes('relay')));
    assert.ok((await run('help')).lines.length > 15);
    assert.equal((await run('help kick')).lines[0].text, 'kick <target> [reason]');
    assert.equal((await run('clear')).clear, true);
    assert.equal((await run('exit')).exit, true);
    assert.equal((await run('frobnicate')).lines[0].tone, 'err');
  });
  test('조회 명령은 콘솔 탭에 cmd와 인자를 그대로 부탁한다', async () => {
    const e = env({ ok: true, data: { items: [] } });
    const run = createOpRunner(e);
    await run('lookup kim');
    await run('player #42');
    await run('honor kim founder off');
    await run('inbox 99');
    await run('audit');
    await run('rooms');
    await run('overview');
    assert.deepEqual(e.calls.map((c) => [c[1], c[2]]), [
      ['lookup', { q: 'kim' }], ['player', { id: 42 }], ['honor', { name: 'kim', honor: 'founder', on: false }],
      ['inbox', { n: 20 }], ['audit_list', { n: 10 }], ['rooms', {}], ['overview', {}]
    ]);
  });
  test('status는 콘솔 탭 ping과 표 남은 시간을 보인다', async () => {
    const run = createOpRunner(env({ ok: true, data: { email: 'a@b.c', at: 1 } }));
    const text = (await run('status')).lines.map((l) => l.text).join('\n');
    assert.match(text, /a@b\.c/);
    assert.match(text, /1/);
  });
});
