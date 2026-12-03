/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 칭호가 네트워크와 화면에 실리는 길을 보는 시험. presence ttl 정리(모르는 id는 버린다), 게임 서버 join의 ttl과 'match' 메시지의 ttl 칸,
 *          좀비 방(브라우저 방장 director·게임 서버 좀비 방)에서 칭호 보너스(+10%)가 '모든 피해'에 더해지는지, 화면의 피해 숫자 미리 보기가 같은 값을 쓰는지,
 *          그리고 '[칭호] 이름' 글자를 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../js/net/room.js';
import { decodeClient } from '../server/core/protocol.js';
import { createRoom } from '../server/core/room.js';
import { createHordeServerRoom } from '../server/core/horde-room.js';
import { createHorde, applyHordeSnapshot, restoreHorde, zombieHitDamage, nadeDamage } from '../js/game/horde/director.js';
import { createHordeClient } from '../js/game/horde/client.js';
import { computePerks, playerPerks, perkSummary } from '../js/game/horde/cards.js';
import { equippedTitle, titleZombieDmg } from '../js/account/titles.js';
import { titleLabel, titledName, isSpecialTitle } from '../js/ui/title-tag.js';
import { tagText, tagParts } from '../js/engine/nametag.js';
import { PROTOCOL } from '../js/net/gameproto.js';

const enc = (o) => JSON.stringify(o);

describe('presence ttl (js/net/room.js)', () => {
  test('updateMe는 칭호 id를 정리한다: 아는 id만, 모르는 값은 "" (칭호 없음)', () => {
    const fake = { _closed: false, _spectator: false, _tracked: false, _my: { id: 'me', name: 'n', v: 1 }, _refreshPlayers() {} };
    Room.prototype.updateMe.call(fake, { ttl: 'endless120' });
    assert.equal(fake._my.ttl, 'endless120');
    Room.prototype.updateMe.call(fake, { ttl: '<b>왕</b>' });
    assert.equal(fake._my.ttl, '');
    Room.prototype.updateMe.call(fake, { ttl: 'x'.repeat(200) });
    assert.equal(fake._my.ttl, '');
  });

  test('받은 presence의 ttl도 아는 id만 남긴다. 옛 클라이언트(칸 없음)는 칸이 없다', () => {
    const self = { _pingTable: {}, _meId: 'me', _myPing: null, _hostId: null };
    const view = (p) => Room.prototype._view.call(self, { id: 'b', name: '구름', joinedAt: 1, v: 3, ...p });
    assert.equal(view({ ttl: 'recruit' }).ttl, 'recruit');
    assert.equal('ttl' in view({ ttl: 'hacker' }), false);
    assert.equal('ttl' in view({ ttl: 42 }), false);
    assert.equal('ttl' in view({}), false);
    assert.equal(view({ ttl: 'recruit' }).name, '구름', '이름은 그대로');
  });
});

describe('게임 서버 join ttl (server/core)', () => {
  test('join은 아는 칭호 id만 받고, 모르는 값·없는 값은 ""', () => {
    const join = (ttl) => decodeClient(enc({ t: 'join', v: PROTOCOL, name: '하늘', ...(ttl !== undefined ? { ttl } : {}) })).msg;
    assert.equal(join('endless120').ttl, 'endless120');
    assert.equal(join('hacker').ttl, '');
    assert.equal(join(7).ttl, '');
    assert.equal(join(undefined).ttl, '', '옛 클라이언트');
    assert.equal(join('endless120').name, '하늘', '이름에 칭호를 붙이지 않는다');
  });

  test("방은 칭호를 'match' 메시지의 ttl 칸으로 모두에게 알리고, 칭호가 없으면 칸을 뺀다", () => {
    const inbox = new Map();
    const make = () => createRoom({ send: (pid, text) => { (inbox.get(pid) || inbox.set(pid, []).get(pid)).push(text); }, rttOf: () => 10, id: 't', map: 'arena', rng: () => 0.5 });
    const lastMatch = (pid) => (inbox.get(pid) || []).filter((x) => x.startsWith('{"t":"match"')).map((x) => JSON.parse(x)).at(-1);

    const plain = make();
    plain.join('p1', { name: 'a', team: 'owner' });
    plain.join('p2', { name: 'b', team: 'charterer' });
    for (let i = 0; i < 20; i++) plain.tick();
    assert.ok(lastMatch('p1'), 'match 메시지가 온다');
    assert.equal('ttl' in lastMatch('p1'), false, '칭호가 없으면 옛 모양 그대로');
    plain.dispose?.();

    inbox.clear();
    const room = make();
    room.join('p1', { name: 'a', team: 'owner', ttl: 'endless120' });
    room.join('p2', { name: 'b', team: 'charterer', ttl: 'hacker' });
    for (let i = 0; i < 20; i++) room.tick();
    assert.deepEqual(lastMatch('p2').ttl, { p1: 'endless120' });
    room.leave('p1');
    for (let i = 0; i < 20; i++) room.tick();
    assert.equal('ttl' in lastMatch('p2'), false, '나간 사람의 칭호는 지운다');
  });
});

/** 칭호 둘(불멸의 생존자, 신병)을 단 두 사람의 좀비 판 */
function hordeWithTitles() {
  return createHorde({
    players: [{ id: 'p1', name: '하늘', ttl: 'endless120' }, { id: 'p2', name: '구름', ttl: 'recruit' }, { id: 'p3', name: '바람', ttl: 'hacker' }],
    world: null, nav: null, spawns: { owner: [{ x: 0, z: 0 }], charterer: [{ x: 400, z: 0 }] }, seed: 3, getPositions: () => ({})
  });
}

describe('좀비 칭호 보너스', () => {
  test('불멸의 생존자는 모든 피해 +10%, 보조 효과 없는 칭호·모르는 칭호는 0', () => {
    assert.equal(titleZombieDmg('endless120'), 0.1);
    const d = hordeWithTitles();
    const P = (id) => d.internals.players.get(id);
    assert.equal(P('p1').ttl, 'endless120');
    assert.equal(P('p3').ttl, '', '모르는 칭호는 버린다');
    assert.ok(Math.abs(P('p1').perks.dmg - 0.1) < 1e-9);
    assert.equal(P('p2').perks.dmg, 0);
    assert.equal(P('p3').perks.dmg, 0);
    // 총·칼·수류탄 피해 모두 1.1배
    const shot = { weaponId: 'ar_std', part: 'body', dist: 5, kind: 'shot', count: 1 };
    const z = { boss: false, hpFrac: 1 };
    const ctx = { myHpFrac: 1, nth: 0, air: false };
    const a = zombieHitDamage(shot, P('p1').perks, z, ctx).dmg, b = zombieHitDamage(shot, P('p2').perks, z, ctx).dmg;
    assert.ok(Math.abs(a / b - 1.1) < 1e-9, `${a} / ${b}`);
    assert.ok(Math.abs(nadeDamage(100, P('p1').perks) / nadeDamage(100, P('p2').perks) - 1.1) < 1e-9);
  });

  test('카드를 고른 뒤에도(refreshStats) 칭호 보너스가 남고, 요약에 칭호 줄이 붙는다', () => {
    const k = playerPerks([], 'endless120');
    assert.ok(Math.abs(k.dmg - 0.1) < 1e-9 && k.titleDmg === 0.1);
    const withCards = computePerks(['hunter']);
    const titled = playerPerks(['hunter'], 'endless120');
    assert.ok(Math.abs(titled.dmg - (withCards.dmg + 0.1)) < 1e-9, '카드 피해에 더한다');
    assert.ok(perkSummary(titled).some((r) => r.value === '+10%' && /칭호|Title/.test(r.label)));
    assert.ok(!perkSummary(withCards).some((r) => /칭호|Title/.test(r.label)));
  });

  test('스냅샷에 칭호가 실려 방장 이전과 화면의 피해 숫자 미리 보기가 같은 보너스를 쓴다', () => {
    const d = hordeWithTitles();
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const view = applyHordeSnapshot(snap);
    assert.deepEqual(view.players.map((p) => [p.id, p.ttl]), [['p1', 'endless120'], ['p2', 'recruit'], ['p3', '']]);
    // 옛 스냅샷(칭호 칸 없음)도 그대로 풀린다
    const old = JSON.parse(JSON.stringify(snap));
    for (const r of old.p) r.length = 31;
    assert.deepEqual(applyHordeSnapshot(old).players.map((p) => p.ttl), ['', '', '']);
    // 방장 이전: 이어받은 판도 칭호 보너스가 남는다
    const moved = restoreHorde(snap, { players: [], world: null, nav: null, spawns: { owner: [{ x: 0, z: 0 }], charterer: [{ x: 400, z: 0 }] }, getPositions: () => ({}) });
    assert.ok(Math.abs(moved.internals.players.get('p1').perks.dmg - 0.1) < 1e-9);
    // 화면: 내 능력치(피해 숫자)는 방장과 같은 값
    for (const [me, want] of [['p1', 0.1], ['p2', 0]]) {
      const client = createHordeClient({ world: {}, ui: null, meId: me });
      client.apply(view, []);
      assert.ok(Math.abs(client.perks.dmg - want) < 1e-9, `${me}: ${client.perks.dmg}`);
      assert.ok(Math.abs(client.perks.dmg - d.internals.players.get(me).perks.dmg) < 1e-9);
      client.dispose();
    }
  });

  test('게임 서버 좀비 방: join의 ttl이 판 시뮬레이션에 들어가고 스냅샷·대기실 명단에 실린다', () => {
    const got = new Map();
    const room = createHordeServerRoom({ send: (pid, text) => { const l = got.get(pid) || []; l.push(JSON.parse(text)); got.set(pid, l); }, id: 'zt', map: 'restarea', seed: 5, rules: { prepMs: 1000 } });
    const msgs = (pid, t) => (got.get(pid) || []).filter((m) => m.t === t);
    assert.equal(room.join('p1', { name: 'A', ttl: 'endless120' }).ok, true);
    assert.equal(room.join('p2', { name: 'B', ttl: 'hacker' }).ok, true);
    room.tick();
    assert.deepEqual(msgs('p2', 'zlobby').at(-1).players, [{ id: 'p1', name: 'A', ttl: 'endless120' }, { id: 'p2', name: 'B' }]);
    room.input('p1', decodeClient(enc({ t: 'start' })).msg);
    for (let i = 0; i < 12; i++) room.tick();
    const view = applyHordeSnapshot(msgs('p1', 'zsnap').at(-1).s);
    assert.deepEqual(view.players.map((p) => [p.id, p.ttl]), [['p1', 'endless120'], ['p2', '']]);
    // 늦게 온 사람도
    assert.equal(room.join('p3', { name: 'C', ttl: 'endless120' }).ok, true);
    for (let i = 0; i < 6; i++) room.tick();
    const v2 = applyHordeSnapshot(msgs('p1', 'zsnap').at(-1).s);
    assert.equal(v2.players.find((p) => p.id === 'p3').ttl, 'endless120');
    room.dispose?.();
  });
});

describe("화면 글자 '[칭호] 이름'", () => {
  test('글자 도우미: 지금 언어의 칭호, 모르는 id는 이름만', () => {
    assert.equal(titledName('하늘', 'endless120', false), '[불멸의 생존자] 하늘');
    assert.equal(titledName('Sky', 'endless120', true), '[Undying] Sky');
    assert.equal(titledName('하늘', 'hacker', false), '하늘');
    assert.equal(titledName('하늘', '', false), '하늘');
    assert.equal(titleLabel('recruit', false), '[신병]');
    assert.equal(isSpecialTitle('endless120'), true);
    assert.equal(isSpecialTitle('recruit'), false);
  });

  test('머리 위 이름표: 이름이 보이는 아군에게만 칭호를 붙인다(적은 상태 표시만)', () => {
    assert.equal(tagText('하늘', '', true, '[불멸의 생존자]'), '[불멸의 생존자] 하늘');
    assert.equal(tagText('하늘', '💣', true, '[신병]'), '💣 [신병] 하늘');
    assert.equal(tagText('하늘', '', false, '[불멸의 생존자]'), '', '적에게는 이름도 칭호도 없다');
    assert.equal(tagText('하늘', '🛡', false, '[불멸의 생존자]'), '🛡');
    assert.equal(tagText('하늘', '', true), '하늘', '칭호 없는 옛 호출');
    assert.deepEqual(tagParts('', '', true, '[신병]'), { badge: '', title: '', name: '' }, '이름 없이 칭호만 뜨지 않는다');
  });

  test('계정의 장착 칭호 읽기', () => {
    assert.equal(equippedTitle({ profile: { loadout: { title: 'endless120' } } }), 'endless120');
    assert.equal(equippedTitle({ profile: { loadout: { title: 'hacker' } } }), '');
    assert.equal(equippedTitle(null), '');
  });
});
