/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 파티(S1.5, docs/PARTY_PLAN.md)를 시험한다. 파티 허브 이름이 중계 서버 규칙을 통과하는지, 파티표와 presence 줄 거르기,
 *          파티장 줄 서명(맞는 줄, 고친 줄, 다른 열쇠, 옛 순번), 두뇌 둘을 가짜 방과 가짜 허브로 이어 맺기 → 따라가기 제안 → 거절 → 위조 무시 → 끝,
 *          팀 자동 배정, 함께한 판 기록, 이름표 색, 로비 줄 버전 칸, 그리고 진짜 중계 서버(server/relay)에 붙은 두뇌 둘의 같은 흐름.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARTY, PARTY_ROOM_RE, beaconBytes, cleanPartyText, createPartyLink, importLeaderKey, makeLeaderKeys, newMemberKey, newPartyId,
  newPartySecret, partyRoomId, partySocketOptions, partyTopic, readBeacon, readMember, readTicket, signBeacon, ticketMessage, verifyBeacon
} from '../js/net/party.js';
import { createPartyCore, PARTY_EVENT, PARTY_TIMING } from '../js/game/party.js';
import { readPartyStats, addPartyStats, PARTY_STATS_KEY } from '../js/ui/party-stats.js';
import { tagBarColor, PARTY_TAG_COLOR } from '../js/engine/nametag.js';
import { packRoomKind, unpackRoomKind, lobbyEntry, readLobbyEntry } from '../js/net/lobby.js';
import { ROOM_ID_RE } from '../js/platform/web.js';
import { hubOf } from '../js/net/hubsocket.js';
import { VERSION } from '../js/core/consts.js';
import * as R from '../server/relay/src/rules.js';
import { startRelay } from '../server/relay/src/node.js';
import { toBase64Url, fromBase64Url } from '../js/net/notice-sign.js';

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
async function until(fn, ms = 4000, label = '조건') {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`시간 안에 되지 않았다: ${label}`);
    await sleep(5);
  }
}

/* ---------------- 대역: 방(js/net/room.js의 겉모양), 파티 허브(js/net/party.js createPartyLink의 겉모양), 시계 ---------------- */

function roomWorld() {
  const rooms = new Map();
  function join(id, pid, { name = pid, team = null, meta = {} } = {}) {
    let RM = rooms.get(id);
    if (!RM) { RM = { members: new Map(), hostId: pid, meta: { name: `방 ${id}`, locked: false, ...meta } }; rooms.set(id, RM); }
    const handlers = new Map();
    const m = { pid, name, team, handlers };
    RM.members.set(pid, m);
    const sent = [];
    return {
      id,
      me: { id: pid, name },
      get meta() { return { ...RM.meta, hostId: RM.hostId }; },
      hostId: () => RM.hostId,
      isHost: () => RM.hostId === pid,
      players: () => [...RM.members.values()].map((x) => ({ id: x.pid, name: x.name, team: x.team })),
      handle(event, fn) {
        let s = handlers.get(event);
        if (!s) handlers.set(event, (s = new Set()));
        s.add(fn);
        return () => s.delete(fn);
      },
      sendTo(to, event, payload) {
        sent.push([to, event, payload]);
        const target = RM.members.get(to);
        if (!target) return false;
        const copy = JSON.parse(JSON.stringify(payload));
        const msg = { from: pid, event, payload: copy, to, t: Date.now(), fromHost: pid === RM.hostId };
        queueMicrotask(() => { for (const fn of target.handlers.get(event) || []) fn(copy, msg); });
        return true;
      },
      /** 시험용: 남이 보낸 것처럼 이 사람에게 넣는다 */
      inject(from, event, payload, to = pid) {
        const msg = { from, event, payload, to, t: Date.now(), fromHost: from === RM.hostId };
        for (const fn of handlers.get(event) || []) fn(payload, msg);
      },
      setTeam(team) { m.team = team; },
      leave() {
        RM.members.delete(pid);
        if (RM.hostId === pid) RM.hostId = RM.members.keys().next().value || null;
        if (!RM.members.size) rooms.delete(id);
      },
      sent
    };
  }
  return { join, rooms };
}

function hubWorld() {
  const topics = new Map();
  let seq = 0;
  const made = [];
  function link(topic, key) {
    const id = ++seq;
    if (!topics.has(topic)) topics.set(topic, new Map());
    const conns = topics.get(topic);
    const fns = { change: new Set(), state: new Set() };
    let started = false, closed = false, tracks = 0;
    const notify = () => queueMicrotask(() => { for (const c of [...conns.values()]) for (const fn of [...c.fns.change]) fn(); });
    const self = {
      topic, key,
      start() {
        if (started || closed) return;
        started = true;
        conns.set(id, { key, meta: null, fns });
        for (const fn of fns.state) fn(true);
        notify();
      },
      track(meta) {
        if (closed) return Promise.resolve('closed');
        tracks++;
        const c = conns.get(id);
        if (c) { c.meta = JSON.parse(JSON.stringify(meta)); notify(); }
        return Promise.resolve('ok');
      },
      members() {
        const by = new Map();
        for (const c of conns.values()) {
          if (!c.meta) continue;
          if (!by.has(c.key)) by.set(c.key, []);
          by.get(c.key).push(c.meta);
        }
        return [...by].map(([k, metas]) => ({ key: k, metas }));
      },
      on(ev, fn) { fns[ev].add(fn); return () => fns[ev].delete(fn); },
      get connected() { return started && !closed; },
      get closed() { return closed; },
      /** 이 연결이 presence를 올린 횟수 */
      get tracks() { return tracks; },
      close() { if (closed) return; closed = true; conns.delete(id); notify(); }
    };
    made.push(self);
    return self;
  }
  return { link, topics, made };
}

/** 손으로 돌리는 시계. advance(ms)는 그 사이 예약된 일을 시각 순서로 부른다 */
function manualClock(start = 1_000_000) {
  let now = start, seq = 0;
  const q = new Map();
  return {
    now: () => now,
    later: (fn, ms) => { const id = ++seq; q.set(id, { fn, at: now + ms }); return id; },
    cancel: (id) => { q.delete(id); },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let best = null;
        for (const [id, x] of q) if (x.at <= end && (!best || x.at < best[1].at)) best = [id, x];
        if (!best) break;
        q.delete(best[0]);
        now = best[1].at;
        best[1].fn();
        await sleep(1);
      }
      now = end;
    },
    pending: () => q.size
  };
}

function makeCore(name, hubs, clock, extra = {}) {
  const events = [];
  const records = [];
  const core = createPartyCore({
    name: () => name,
    emit: (ev, data) => events.push([ev, data]),
    record: (r) => records.push(r),
    link: hubs.link,
    now: clock.now, later: clock.later, cancel: clock.cancel,
    ...extra
  });
  return {
    core, events, records,
    toasts: () => events.filter(([e]) => e === 'toast').map(([, d]) => d.key),
    follows: () => events.filter(([e]) => e === 'follow').map(([, d]) => d)
  };
}

/** A가 방 r1의 방장이고, B가 초대 링크로 들어와 파티가 된 상태까지 */
async function formParty({ hubs = hubWorld(), rooms = roomWorld(), clock = manualClock() } = {}) {
  const A = makeCore('하늘', hubs, clock);
  const B = makeCore('바다', hubs, clock);
  const aR1 = rooms.join('r1aaaaaa', 'pA', { name: '하늘', team: 'charterer' });
  A.core.attach(aR1, { me: 'pA' });
  B.core.inviteJoin('r1aaaaaa', 'web');
  const bR1 = rooms.join('r1aaaaaa', 'pB', { name: '바다', team: 'owner' });
  B.core.attach(bR1, { me: 'pB' });
  await until(() => A.core.view() && B.core.view() && A.core.view().size === 2 && B.core.view().size === 2 && B.core.debug().seenQ >= 1, 4000, '파티가 맺어진다');
  return { hubs, rooms, clock, A, B, aR1, bR1 };
}

/* ---------------- 통신 규약 ---------------- */

describe('파티 허브와 파티표(js/net/party.js)', () => {
  test('파티 허브 이름은 중계 서버가 받는 숨은 방 허브 모양이고, 방 번호 모양은 게임과 같다', () => {
    for (let i = 0; i < 20; i++) {
      const topic = partyTopic(newPartyId(), newPartySecret());
      const hub = R.parseHub(topic);
      assert.ok(hub && hub.kind === 'room', topic);
      assert.equal(hubOf(topic), topic, '허브 소켓이 같은 허브로 보낸다');
      assert.match(topic, /^skalafps:room:pty-[a-z0-9]{10}:[0-9a-f]{24}$/);
    }
    assert.equal(String(PARTY_ROOM_RE), String(ROOM_ID_RE));
    assert.match(newMemberKey(), /^m[a-z0-9]{11}$/);
    assert.notEqual(newPartySecret(), newPartySecret());
  });

  test('설정에 맞는 연결 옵션: 중계 서버면 그 허브 주소, Supabase면 url과 열쇠, 모자라면 null', () => {
    const topic = partyTopic('abcdefghij', '0123456789abcdef01234567');
    const relay = partySocketOptions(topic, { transport: 'relay', relay: { url: 'https://relay.example.dev/' } });
    assert.equal(relay.endpoint, 'wss://relay.example.dev/ws?hub=' + encodeURIComponent(topic));
    assert.equal(partySocketOptions(topic, { transport: 'server', relay: { url: 'http://127.0.0.1:8788' } }).endpoint.startsWith('ws://127.0.0.1:8788/ws?hub='), true);
    assert.deepEqual(partySocketOptions(topic, { supabase: { url: 'https://x.supabase.co', anonKey: 'k' } }), { url: 'https://x.supabase.co', key: 'k' });
    assert.equal(partySocketOptions(topic, { transport: 'relay', relay: {} }), null);
    assert.equal(partySocketOptions(topic, {}), null);
  });

  test('파티표: 맞는 모양만 받고 이름은 정리한다', async () => {
    const keys = await makeLeaderKeys();
    const base = { pid: 'abcdefghij', sec: '0123456789abcdef01234567', lk: 'm' + 'a'.repeat(11), pub: keys.pub, ln: '  하늘\n\u0000' };
    const msg = ticketMessage(base);
    assert.equal(msg.k, 'offer');
    const tk = readTicket(JSON.parse(JSON.stringify(msg)));
    assert.deepEqual(tk, { pid: base.pid, sec: base.sec, lk: base.lk, pub: keys.pub, ln: '하늘' });
    const raw = fromBase64Url(keys.pub);
    // 마지막 글자의 남는 비트(맨 아래 2비트)만 켠 다른 표기: 같은 바이트로 읽히지만 받지 않는다
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const flipped = new Uint8Array(raw); flipped[0] = 3;
    const bad = [
      { ...msg, pv: 2 }, { ...msg, pid: 'ABCDEFGHIJ' }, { ...msg, pid: 'abc' }, { ...msg, sec: '0123456789ABCDEF01234567' }, { ...msg, sec: 'zz' },
      { ...msg, lk: 'x' + 'a'.repeat(11) }, { ...msg, lk: 'pA' }, { ...msg, pub: keys.pub.slice(0, 86) }, { ...msg, pub: toBase64Url(flipped) },
      { ...msg, pub: keys.pub.slice(0, 86) + B64[B64.indexOf(keys.pub[86]) ^ 1] }, null, 'x', { ...msg, pid: { toString: () => 'x' } }
    ];
    for (const b of bad) assert.equal(readTicket(b), null, JSON.stringify(b));
    await assert.rejects(importLeaderKey('abc'));
    assert.ok(await importLeaderKey(keys.pub));
  });

  test('파티원 줄: 방 번호와 플레이어 id 모양을 보고, 이름은 정리한다', () => {
    assert.deepEqual(readMember({ n: ' 바다 ', r: 'R1aaaaaa', p: 'pB', j: 5 }), { n: '바다', r: 'R1aaaaaa', p: 'pB', j: 5 });
    assert.deepEqual(readMember({ n: 'x', r: '', p: '', j: 1 }), { n: 'x', r: '', p: '', j: 1 });
    for (const bad of [{ n: 'x', r: '../x', p: '', j: 1 }, { n: 'x', r: '', p: 'a b', j: 1 }, { n: 'x', r: '', p: '', j: 0 }, { n: 1, r: '', p: '', j: 1 }, { r: '', p: '', j: 1 }, null]) {
      assert.equal(readMember(bad), null, JSON.stringify(bad));
    }
    assert.equal(cleanPartyText('a' + String.fromCharCode(0x2028) + 'b   c', 24), 'a b c');
    assert.equal(partyRoomId('ab12'), 'ab12');
    assert.equal(partyRoomId('a/b'), '');
  });

  test('파티장 줄 서명: 맞는 줄만 통하고, 고친 줄, 다른 파티, 다른 자리, 다른 열쇠, 다른 표기의 서명은 통하지 않는다', async () => {
    const keys = await makeLeaderKeys();
    const other = await makeLeaderKeys();
    const pid = 'abcdefghij', lk = 'maaaaaaaaaaa';
    const verify = await importLeaderKey(keys.pub);
    const line = await signBeacon(keys.privateKey, pid, lk, { q: 3, r: 'r2bbbbbb', nm: '  두 번째 방 ', f: PARTY.FLAG_LOCKED, at: 123456 });
    assert.equal(line.nm, '두 번째 방');
    assert.match(line.sig, /^[A-Za-z0-9_-]{86}$/);
    assert.deepEqual(readBeacon(line), line);
    assert.deepEqual(await verifyBeacon(verify, pid, lk, line), { q: 3, r: 'r2bbbbbb', nm: '두 번째 방', f: 1, at: 123456 });
    assert.equal(await verifyBeacon(verify, pid, lk, { ...line, r: 'evilroom' }), null, '방 번호를 고친 줄');
    assert.equal(await verifyBeacon(verify, pid, lk, { ...line, q: 4 }), null, '순번을 고친 줄');
    assert.equal(await verifyBeacon(verify, pid, lk, { ...line, f: 0 }), null, '표시를 고친 줄');
    assert.equal(await verifyBeacon(verify, 'zzzzzzzzzz', lk, line), null, '다른 파티');
    assert.equal(await verifyBeacon(verify, pid, 'mbbbbbbbbbbb', line), null, '다른 자리');
    const forged = await signBeacon(other.privateKey, pid, lk, { q: 9, r: 'evilroom', nm: '', f: 0, at: 1 });
    assert.equal(await verifyBeacon(verify, pid, lk, forged), null, '다른 열쇠로 서명한 줄');
    const bytes = fromBase64Url(line.sig);
    const last = line.sig[85];
    const alt = line.sig.slice(0, 85) + String.fromCharCode(last.charCodeAt(0) + 1);
    if (toBase64Url(fromBase64Url(alt) || []) !== alt) assert.equal(readBeacon({ ...line, sig: alt }), null, '같은 바이트의 다른 표기는 받지 않는다');
    assert.equal(bytes.length, 64);
    for (const bad of [{ ...line, q: 0 }, { ...line, r: 'a b' }, { ...line, nm: ' x' }, { ...line, f: 4 }, { ...line, at: -1 }, { ...line, sig: 'x' }]) {
      assert.equal(readBeacon(bad), null, JSON.stringify(bad));
    }
    assert.ok(beaconBytes(pid, lk, line) instanceof Uint8Array);
  });
});

/* ---------------- 두뇌 ---------------- */

describe('파티 두뇌(js/game/party.js)', () => {
  test('초대로 들어오면 방장에게 묻고 파티가 된다. 든 때의 파티장 위치로는 묻지 않는다', async () => {
    const { A, B, aR1, bR1 } = await formParty();
    assert.deepEqual(bR1.sent.map(([to, ev, p]) => [to, ev, p.k]), [['pA', PARTY_EVENT, 'ask']]);
    assert.deepEqual(aR1.sent.map(([to, ev, p]) => [to, ev, p.k]), [['pB', PARTY_EVENT, 'offer']]);
    assert.equal(A.core.view().leader, true);
    assert.equal(B.core.view().leader, false);
    assert.equal(B.core.view().leaderName, '하늘');
    assert.deepEqual(B.core.view().members.map((m) => [m.name, m.leader, m.me, m.here]), [['하늘', true, false, true], ['바다', false, true, true]]);
    await until(() => A.core.has('pB') && B.core.has('pA'), 2000, '같은 방 파티원');
    assert.equal(A.core.has('pA'), true, '파티원이 함께 있으면 나도 파티 표시');
    assert.equal(A.core.has('pX'), false);
    assert.equal(B.core.follow, null, '같은 방에 있으니 따라갈 곳이 없다');
    assert.deepEqual(B.follows().filter(Boolean), []);
    assert.ok(A.toasts().includes('room.party.formed') && B.toasts().includes('room.party.formed'));
    assert.equal(B.core.debug().handledQ, B.core.debug().seenQ, '든 때의 상태는 이동이 아니다');
  });

  test('파티장이 다른 방으로 옮기면 따라가기를 제안하고, 따라가면 파티장의 팀으로 자동 배정한다', async () => {
    const { A, B, aR1, bR1, rooms } = await formParty();
    A.core.detach(); aR1.leave();
    const aR2 = rooms.join('r2bbbbbb', 'pA', { name: '하늘', team: 'charterer', meta: { name: '두 번째 방' } });
    A.core.attach(aR2, { me: 'pA' });
    await until(() => B.core.follow, 3000, '따라가기 제안');
    const f = B.core.follow;
    assert.deepEqual([f.roomId, f.roomName, f.locked, f.leaderName], ['r2bbbbbb', '두 번째 방', false, '하늘']);
    assert.equal(B.core.decide(f.q - 1, true), null, '다른 제안의 답은 받지 않는다');
    const dest = B.core.decide(f.q, true);
    assert.deepEqual(dest, { roomId: 'r2bbbbbb', locked: false });
    assert.equal(B.core.follow, null);
    // B가 따라간다: 방에서 나와 r2에 들어간다
    B.core.detach(); bR1.leave();
    const bR2 = rooms.join('r2bbbbbb', 'pB', { name: '바다' });
    B.core.attach(bR2, { me: 'pB' });
    assert.equal(B.core.teamFor(bR2.players(), 'pB', 4), 'charterer', '파티장이 있는 팀');
    assert.equal(B.core.teamFor(bR2.players(), 'pB', 1), null, '그 팀에 자리가 없으면 원래 규칙');
    assert.equal(bR2.sent.length, 0, '따라온 방에서는 다시 묻지 않는다');
    await until(() => A.core.has('pB'), 2000, '파티장 쪽에서도 같은 방 파티원');
    assert.equal(B.core.follow, null);
  });

  test('방을 옮기면(나오자마자 다른 방에 붙으면) presence를 한 번만 올리고, 방에서 나와 머물면 조금 뒤에 올린다', async () => {
    const { A, B, aR1, rooms, hubs, clock } = await formParty();
    const linkA = hubs.made.find((l) => l.key === A.core.debug().myKey && !l.closed);
    const before = linkA.tracks;
    A.core.detach(); aR1.leave();
    A.core.attach(rooms.join('r2bbbbbb', 'pA'), { me: 'pA' });
    await until(() => B.core.follow, 3000, '따라가기 제안');
    await clock.advance(PARTY_TIMING.DETACH_PUBLISH_MS + 10);
    await sleep(20);
    assert.equal(linkA.tracks - before, 1, '나오기와 붙기를 한 번에 올린다(presence는 31초에 4번까지)');
    // 방에서 나와 로비에 머문다: 바로는 올리지 않고, 조금 뒤 '방 없음'을 올린다
    A.core.detach();
    await sleep(20);
    assert.equal((B.core.leaderRoom() || {}).roomId, 'r2bbbbbb', '나오자마자는 올리지 않는다');
    await clock.advance(PARTY_TIMING.DETACH_PUBLISH_MS + 10);
    await until(() => !B.core.leaderRoom(), 2000, '파티장이 방에서 나온 것이 보인다');
    assert.equal(B.core.follow, null, '갈 방이 없으면 따라가기 제안도 거둔다');
    assert.equal(linkA.tracks - before, 2);
  });

  test('거절하면 그 이동은 다시 묻지 않고, 다음 이동은 다시 묻는다. 위조한 줄과 옛 줄은 무시한다', async () => {
    const { A, B, aR1, rooms, hubs, clock } = await formParty();
    A.core.detach(); aR1.leave();
    A.core.attach(rooms.join('r2bbbbbb', 'pA'), { me: 'pA' });
    const f = await until(() => B.core.follow, 3000, '첫 제안');
    assert.equal(B.core.decide(f.q, false), null, '여기 있기');
    assert.equal(B.core.follow, null);
    const seen = B.core.debug().seenQ;
    // 같은 자리 이름으로 붙은 남이 다른 열쇠로 서명한 줄을 올린다
    const tk = A.core.debug();
    const topic = [...hubs.topics.keys()][0];
    const evil = hubs.link(topic, tk.lk);
    evil.start();
    const other = await makeLeaderKeys();
    const forged = await signBeacon(other.privateKey, tk.pid, tk.lk, { q: seen + 50, r: 'evilroom', nm: '여기로', f: 0, at: clock.now() });
    await evil.track({ n: '하늘', r: '', p: '', j: 1, ...forged });
    await sleep(30);
    assert.equal(B.core.follow, null, '위조한 줄로는 묻지 않는다');
    assert.equal(B.core.debug().seenQ, seen);
    // 옛 줄을 그대로 다시 올린다
    const old = await signBeacon(other.privateKey, tk.pid, tk.lk, { q: 1, r: 'r1aaaaaa', nm: '', f: 0, at: 1 });
    await evil.track({ n: '하늘', r: '', p: '', j: 1, ...old });
    await sleep(30);
    assert.equal(B.core.follow, null);
    evil.close();
    // 진짜 다음 이동은 다시 묻는다
    A.core.detach();
    A.core.attach(rooms.join('r3cccccc', 'pA'), { me: 'pA' });
    const g = await until(() => B.core.follow, 3000, '다음 제안');
    assert.equal(g.roomId, 'r3cccccc');
    assert.ok(g.q > f.q);
  });

  test('방 채널: 명단에 없는 사람의 ask, 묻지 않은 offer, 방장이 아닌 사람의 offer는 무시한다', async () => {
    const hubs = hubWorld(), rooms = roomWorld(), clock = manualClock();
    const A = makeCore('하늘', hubs, clock);
    const B = makeCore('바다', hubs, clock);
    const aR = rooms.join('r1aaaaaa', 'pA');
    A.core.attach(aR, { me: 'pA' });
    aR.inject('pZ', PARTY_EVENT, { k: 'ask', pv: PARTY.VERSION });
    await sleep(20);
    assert.equal(A.core.view(), null, '명단에 없는 사람에게는 파티를 만들지 않는다');
    const bR = rooms.join('r1aaaaaa', 'pB');
    B.core.attach(bR, { me: 'pB' });   // 초대로 오지 않았다
    assert.equal(bR.sent.length, 0, '목록에서 그냥 들어온 사람은 묻지 않는다');
    const keys = await makeLeaderKeys();
    const ticket = ticketMessage({ pid: 'abcdefghij', sec: '0123456789abcdef01234567', lk: 'maaaaaaaaaaa', pub: keys.pub, ln: '가짜' });
    bR.inject('pA', PARTY_EVENT, ticket);
    await sleep(20);
    assert.equal(B.core.view(), null, '묻지 않았는데 온 파티표는 버린다');
    // 이번에는 초대로 들어와 물었지만, 방장이 아닌 사람이 파티표를 보낸다
    B.core.detach();
    B.core.inviteJoin('r1aaaaaa', 'web');
    const cR = rooms.join('r1aaaaaa', 'pC');
    const bR2 = rooms.join('r1aaaaaa', 'pB');
    B.core.attach(bR2, { me: 'pB' });
    bR2.inject('pC', PARTY_EVENT, ticket);
    assert.ok(cR);
    await until(() => B.core.view() && B.core.view().size === 2, 3000, '진짜 방장과는 파티가 된다');
    assert.notEqual(B.core.debug().pid, 'abcdefghij', '방장이 아닌 사람의 파티표로는 들지 않는다');
    assert.equal(B.core.debug().pid, A.core.debug().pid);
  });

  test('같은 사람의 ask는 잠깐 동안 한 번만, 파티가 꽉 차면 full로 답한다', async () => {
    const hubs = hubWorld(), rooms = roomWorld(), clock = manualClock();
    const A = makeCore('하늘', hubs, clock);
    const aR = rooms.join('r1aaaaaa', 'pA');
    A.core.attach(aR, { me: 'pA' });
    rooms.join('r1aaaaaa', 'pB');
    aR.inject('pB', PARTY_EVENT, { k: 'ask', pv: PARTY.VERSION });
    aR.inject('pB', PARTY_EVENT, { k: 'ask', pv: PARTY.VERSION });
    await until(() => aR.sent.length === 1, 2000, '파티표 한 번');
    await clock.advance(PARTY_TIMING.ASK_GAP_MS + 1);
    aR.inject('pB', PARTY_EVENT, { k: 'ask', pv: PARTY.VERSION });
    await until(() => aR.sent.length === 2, 2000, '시간이 지나면 다시 답한다');
    // 파티원 여덟을 허브에 채운다(같은 파티표로 붙은 사람들)
    const topic = [...hubs.topics.keys()][0];
    for (let i = 0; i < PARTY.MAX - 1; i++) { const l = hubs.link(topic, newMemberKey()); l.start(); l.track({ n: 'x' + i, r: '', p: '', j: 10 + i }); }
    await until(() => A.core.view().size === PARTY.MAX, 2000, '꽉 참');
    rooms.join('r1aaaaaa', 'pD');
    aR.inject('pD', PARTY_EVENT, { k: 'ask', pv: PARTY.VERSION });
    await until(() => aR.sent.some(([to, , p]) => to === 'pD' && p.k === 'full'), 2000, 'full');
  });

  test('파티장이 끝내면 끝 표시가 서명돼 가고, 파티원도 끝난다', async () => {
    const { A, B, clock } = await formParty();
    A.core.leave();
    assert.equal(A.core.view(), null);
    await until(() => B.core.view() === null, 3000, '파티원 쪽도 끝난다');
    assert.ok(B.toasts().includes('room.party.ended'));
    await clock.advance(PARTY_TIMING.END_FLUSH_MS * 4);
  });

  test('파티원이 나가면 파티장에게 알리고, 파티장이 혼자 오래 있으면 파티를 끝낸다', async () => {
    const { A, B, clock } = await formParty();
    B.core.leave();
    await until(() => A.core.view() && A.core.view().size === 1, 2000, '파티장 혼자');
    assert.ok(A.toasts().includes('room.party.left'));
    await clock.advance(PARTY_TIMING.ALONE_MS + 10);
    assert.equal(A.core.view(), null);
    assert.ok(A.toasts().includes('room.party.alone'));
  });

  test('파티장이 사라지면(탭 닫기) 잠깐 기다렸다가 파티를 끝낸다. 그 안에 돌아오면 이어 간다', async () => {
    const { A, B, hubs, clock } = await formParty();
    const leaderLink = hubs.made.find((l) => l.key === A.core.debug().lk);
    leaderLink.close();
    await sleep(20);
    await clock.advance(PARTY_TIMING.LEADER_GONE_MS - 1000);
    assert.ok(B.core.view(), '아직 기다린다');
    await clock.advance(2000);
    assert.equal(B.core.view(), null);
    assert.ok(B.toasts().includes('room.party.leaderGone'));
  });

  test('함께한 판과 같이 이긴 판: 팀전은 같은 팀 파티원과 이겼을 때만, 개인전은 이긴 판 없음, 좀비는 깼을 때', async () => {
    const { A, B } = await formParty();
    await until(() => B.core.has('pA'), 2000);
    const players = [{ id: 'pA', team: 'charterer' }, { id: 'pB', team: 'charterer' }, { id: 'pX', team: 'owner' }];
    assert.deepEqual(B.core.noteMatch({ mode: 'team', win: true, team: 'charterer', me: 'pB', players }), { games: 1, wins: 1 });
    assert.deepEqual(B.core.noteMatch({ mode: 'bomb', win: true, team: 'charterer', me: 'pB', players: [{ id: 'pA', team: 'owner' }, { id: 'pB', team: 'charterer' }] }), { games: 1, wins: 0 }, '상대 팀이었다');
    assert.deepEqual(B.core.noteMatch({ mode: 'team', win: false, team: 'charterer', me: 'pB', players }), { games: 1, wins: 0 });
    assert.deepEqual(B.core.noteMatch({ mode: 'ffa', win: true, me: 'pB', players }), { games: 1, wins: 0 });
    assert.deepEqual(B.core.noteMatch({ mode: 'zombie', win: true, me: 'pB', players: [{ id: 'pA' }, { id: 'pB' }] }), { games: 1, wins: 1 });
    assert.equal(B.core.noteMatch({ mode: 'team', win: true, team: 'owner', me: 'pB', players: [{ id: 'pB', team: 'owner' }, { id: 'pX', team: 'owner' }] }), null, '파티원이 없던 판');
    assert.equal(B.records.length, 5);
    assert.equal(A.core.noteMatch(null), null);
  });

  test('WebCrypto를 못 쓰면 파티를 만들지도 받지도 않는다', async () => {
    const hubs = hubWorld(), rooms = roomWorld(), clock = manualClock();
    const A = makeCore('하늘', hubs, clock, { crypto: false });
    const B = makeCore('바다', hubs, clock, { crypto: false });
    const aR = rooms.join('r1aaaaaa', 'pA');
    A.core.attach(aR, { me: 'pA' });
    B.core.inviteJoin('r1aaaaaa', 'web');
    const bR = rooms.join('r1aaaaaa', 'pB');
    B.core.attach(bR, { me: 'pB' });
    aR.inject('pB', PARTY_EVENT, { k: 'ask', pv: PARTY.VERSION });
    await sleep(30);
    assert.equal(bR.sent.length, 0);
    assert.equal(aR.sent.length, 0);
    assert.equal(A.core.view(), null);
    assert.equal(A.core.teamFor(aR.players(), 'pA', 4), null);
  });
});

/* ---------------- 기록, 이름표, 로비 줄 ---------------- */

describe('파티 기록, 이름표 색, 로비 줄 버전 칸', () => {
  function memStore() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, raw: m };
  }

  test('파티 기록은 계정마다 따로 세고, 이긴 판은 함께한 판보다 많을 수 없다', () => {
    const store = memStore();
    const me = { createdAt: 111 };
    assert.deepEqual(readPartyStats(me, store), { games: 0, wins: 0 });
    addPartyStats(me, { games: 1, wins: 1 }, store);
    addPartyStats(me, { games: 1, wins: 0 }, store);
    assert.deepEqual(readPartyStats(me, store), { games: 2, wins: 1 });
    assert.deepEqual(readPartyStats({ createdAt: 222 }, store), { games: 0, wins: 0 }, '다른 계정');
    addPartyStats({ createdAt: 222 }, { games: 1, wins: 0 }, store);
    assert.deepEqual(readPartyStats(me, store), { games: 0, wins: 0 }, '계정이 바뀌면 새로 센다');
    store.setItem(PARTY_STATS_KEY, JSON.stringify({ v: 1, who: '111', games: 2, wins: 9 }));
    assert.deepEqual(readPartyStats(me, store), { games: 2, wins: 2 });
    store.setItem(PARTY_STATS_KEY, '{bad json');
    assert.deepEqual(readPartyStats(me, store), { games: 0, wins: 0 });
    assert.deepEqual(addPartyStats(null, { games: 1 }, store), { games: 0, wins: 0 }, '계정이 없으면 세지 않는다');
  });

  test('이름표 밑줄: 파티원 아군만 파티 색이다(적 파티원은 팀 색)', () => {
    assert.equal(tagBarColor('#3f8cff', true, true), PARTY_TAG_COLOR);
    assert.equal(tagBarColor('#3f8cff', true, false), '#3f8cff');
    assert.equal(tagBarColor('#3f8cff', false, true), '#3f8cff');
  });

  test('로비 줄 mode 다섯째 칸에 방장 버전을 싣고, 넷째 칸까지만 읽던 클라이언트도 그대로 읽는다', () => {
    assert.equal(packRoomKind('team', 'classic', false, undefined, '2.19.1'), 'team:classic:::2.19.1');
    assert.equal(packRoomKind('ffa', 'knife', true, 5, '2.19.1'), 'ffa:knife:p:5:2.19.1');
    assert.equal(packRoomKind('team', 'classic', false, undefined, 'x.y'), 'team', '모양이 틀린 버전은 싣지 않는다');
    assert.deepEqual(unpackRoomKind('ffa:knife:p:5:2.19.1'), { mode: 'ffa', ruleset: 'knife', locked: true, killTarget: 5, ver: '2.19.1' });
    assert.deepEqual(unpackRoomKind('team:classic:::2.19.1'), { mode: 'team', ruleset: 'classic', locked: false, ver: '2.19.1' });
    assert.deepEqual(unpackRoomKind('team:classic:::<b>'), { mode: 'team', ruleset: 'classic', locked: false });
    // 예전 unpackRoomKind(넷째 칸까지)
    const oldUnpack = (v) => { const [m, rs, flag, k] = v.split(':'); return { m, rs, locked: flag === 'p', k }; };
    assert.deepEqual(oldUnpack('ffa:knife:p:5:2.19.1'), { m: 'ffa', rs: 'knife', locked: true, k: '5' });
    assert.deepEqual(oldUnpack('team:classic:::2.19.1'), { m: 'team', rs: 'classic', locked: false, k: '' });
    const entry = lobbyEntry({ name: '방', mapId: 'dojo', max: 6, status: 'waiting', mode: 'team', ruleset: 'classic' }, { roomId: 'r1', hostId: 'h', hostName: 'x', players: 1, term: 1 });
    assert.ok(Object.keys(entry).length <= 10);
    assert.equal(readLobbyEntry(JSON.parse(JSON.stringify(entry))).ver, VERSION);
  });
});

/* ---------------- 진짜 중계 서버 ---------------- */

test('진짜 중계 서버(server/relay)에서: 파티가 맺어지고, 파티장이 옮기면 파티원에게 따라가기를 묻는다', async () => {
  const relay = await startRelay({ port: 0 });
  const config = { transport: 'relay', relay: { url: relay.url } };
  const link = (topic, key) => createPartyLink({ topic, key, config });
  const rooms = roomWorld();
  const mk = (name) => {
    const events = [];
    const core = createPartyCore({ name: () => name, emit: (ev, d) => events.push([ev, d]), link });
    return { core, events };
  };
  const A = mk('하늘'), B = mk('바다');
  try {
    const aR1 = rooms.join('r1aaaaaa', 'pA', { team: 'owner' });
    A.core.attach(aR1, { me: 'pA' });
    B.core.inviteJoin('r1aaaaaa', 'web');
    const bR1 = rooms.join('r1aaaaaa', 'pB', { team: 'charterer' });
    B.core.attach(bR1, { me: 'pB' });
    await until(() => A.core.view() && B.core.view() && A.core.view().size === 2 && B.core.view().size === 2, 8000, '중계 서버로 파티가 맺어진다');
    await until(() => B.core.has('pA') && A.core.has('pB'), 4000, '같은 방 파티원');
    assert.equal(B.core.follow, null);
    A.core.detach(); aR1.leave();
    A.core.attach(rooms.join('r2bbbbbb', 'pA', { team: 'owner', meta: { name: '둘째 방', locked: true } }), { me: 'pA' });
    const f = await until(() => B.core.follow, 8000, '따라가기 제안');
    assert.deepEqual([f.roomId, f.roomName, f.locked], ['r2bbbbbb', '둘째 방', true]);
    A.core.leave();
    await until(() => B.core.view() === null, 8000, '파티 끝');
  } finally {
    A.core.dispose(); B.core.dispose();
    await sleep(50);
    await relay.close();
  }
});
