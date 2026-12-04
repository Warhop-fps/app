/**
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드 휴게소 탈것(승용차·버스) 시험. 총에 체력 절반을 잃으면 불이 붙어(스냅샷 bf) vehicleFuseMs 뒤 터지고, 폭발이 곁의 사람·좀비·이웃 탈것을 깎으며,
 *          터진 탈것은 충돌체를 둔 잿더미로 남아 더 맞지 않고, 방장 이전이 불붙은 차와 잿더미를 잇는지 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCollision, breakableList, vehicleKind } from '../js/maps/collision.js';
import { raycastWorld } from '../js/engine/physics.js';
import { createHorde, applyHordeSnapshot, restoreHorde } from '../js/game/horde/director.js';
import { HORDE } from '../js/game/horde/rules.js';

const { default: RESTAREA } = await import('../js/maps/restarea.js');

const SPAWNS = Object.freeze({ owner: [{ x: 13, z: -1.5 }], charterer: [{ x: 400, z: 0 }, { x: -400, z: 0 }] });
const IDS = breakableList(buildCollision(RESTAREA).world.colliders).map((b) => b.id);
const CAR3 = IDS.indexOf('car3'), CAR4 = IDS.indexOf('car4');   // 주차장 앞줄 (11.5, 7)·(14.7, 7), 남북으로 섬
const CAR7 = IDS.indexOf('car7'), BUS = IDS.indexOf('bus1');    // 주차장 뒷줄 (13.2, 13.4) 바로 북쪽에 관광버스(x 8.5~21, z 16.9~19.3)
const CAR = HORDE.vehicles.car;

/** car3 북쪽 앞 범퍼에서 1.3 m(차 가운데에서 3.4 m)에 p1을 세우고 첫 스테이지까지 돌린다 */
function makeLot() {
  const world = buildCollision(RESTAREA).world;
  const pos = { p1: [11.5, 0, 3.6] };
  const d = createHorde({ players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, seed: 11, getPositions: () => pos, rules: { prepMs: 100, stageMs: 600000, cardMs: 600000 } });
  d.start();
  for (let t = 0; t < 3000 && d.phase !== 'wave'; t += 100) d.tick(100);
  return { d, pos, world };
}
let shotSeq = 0;
const shoot = (d, i, o = {}) => d.claimHit({ attackerId: 'p1', victimId: 'b' + i, weaponId: 'ar_std', part: 'body', dist: 1.3, kind: 'shot', count: 1, shotId: ++shotSeq, ...o });
const carRay = (world, x) => raycastWorld(world, [x, 0.7, 3.6], [0, 0, 1], 3);

describe('불붙고 터지는 탈것(휴게소)', () => {
  test('휴게소 승용차 아홉 대와 관광버스 한 대가 탈것으로 부술 수 있는 물건이다', () => {
    assert.equal(IDS.filter((id) => vehicleKind(id) === 'car').length, 9);
    assert.deepEqual(IDS.filter((id) => vehicleKind(id) === 'bus'), ['bus1']);
    assert.ok(!vehicleKind('vendE') && !vehicleKind('carX'));
  });

  test('체력 절반 밑이면 불이 붙고(carFire · 스냅샷 bf), vehicleFuseMs 뒤 저절로 터져 곁의 사람이 쓰러진다', () => {
    const { d } = makeLot();
    const ev = [];
    let n = 0;
    while (n < 200 && !ev.some((e) => e.type === 'carFire')) { ev.push(...shoot(d, CAR3)); n++; }
    assert.equal(n, Math.ceil((CAR.hp * (1 - HORDE.vehicleIgniteFrac)) / 24), 'ar_std 몸통 24씩, 절반을 깎으면 불이 붙는다');
    assert.equal(ev.find((e) => e.type === 'carFire').i, CAR3);
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.equal(v.burning.length, 1);
    assert.equal(v.burning[0][0], CAR3);
    assert.ok(v.burning[0][1] > HORDE.vehicleFuseMs - 200, `남은 시간 ${v.burning[0][1]}`);
    const P = d.internals.players.get('p1');
    const boom = [];
    for (let t = 0; t < HORDE.vehicleFuseMs - 300; t += 100) boom.push(...d.tick(100));
    assert.ok(!d.internals.props[CAR3].broken, '터지기 전');
    for (let t = 0; t < 600; t += 100) boom.push(...d.tick(100));
    assert.ok(d.internals.props[CAR3].broken, '불붙은 뒤 vehicleFuseMs가 지나면 터진다');
    assert.ok(boom.some((e) => e.type === 'carBoom' && e.i === CAR3 && e.kind === 'car'));
    assert.ok(d.internals.fxList.some((f) => f.kind === 'car'), '폭발 연출 fx car');
    assert.equal(P.alive, false, '1000 피해: 곁에 있던 사람은 쓰러진다');
  });

  test('체력이 다하면 바로 터진다: 좀비도 쓰러지고, 이웃 차는 그 절반 피해만 받고, 잿더미는 충돌체를 둔 채 더 맞지 않는다', () => {
    const { d, world, pos } = makeLot();
    pos.p1 = [11.5, 0, -6];   // 폭발 반경 밖(사람이 쓰러져 판이 끝나면 연쇄 폭발을 볼 수 없다)
    const props = d.internals.props;
    props[CAR3].hp = 24;
    const Z = d.internals.spawn({ type: 'walker' }, [8.5, 0, 7]);
    const ev = shoot(d, CAR3);
    assert.ok(ev.some((e) => e.type === 'carBoom' && e.i === CAR3 && e.by === 'p1'));
    assert.equal(Z.state, 'dead', '반경 안의 좀비도 폭발 피해로 쓰러진다');
    const gap = props[CAR4].b.minX - props[CAR3].b.maxX;
    const chain = CAR.blastDmg * (1 - 0.6 * gap / CAR.blastR) * HORDE.vehicleChainMul;
    assert.ok(Math.abs(props[CAR4].hp - (CAR.hp - chain)) < 1e-6, `이웃 차 체력 ${props[CAR4].hp}`);
    assert.ok(!props[CAR4].boomAt && !props[CAR4].broken, '승용차 한 대의 폭발로는 이웃 차에 불이 붙지 않는다');
    assert.equal(carRay(world, 11.5)?.collider.breakable, 'car3', '잿더미는 충돌체가 그대로라 계속 막는다');
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.ok(v.broken.includes(CAR3) && !v.broken.includes(CAR4));
    assert.deepEqual(shoot(d, CAR3), [{ type: 'reject', reason: 'unknown_prop' }], '잿더미는 더 맞지 않는다');
  });

  test('버스: 체력 1만, 터지면 겉면 곁의 좀비를 쓰러뜨리고 바로 남쪽 승용차에 불을 붙인다', () => {
    const { d, pos } = makeLot();
    pos.p1 = [11.5, 0, -6];
    const props = d.internals.props;
    assert.equal(props[BUS].max, 10000);
    props[BUS].hp = props[BUS].max * HORDE.vehicleIgniteFrac + 10;
    const fire = shoot(d, BUS, { dist: 20 });
    assert.ok(fire.some((e) => e.type === 'carFire' && e.i === BUS && e.kind === 'bus'), '버스도 절반 밑이면 불이 붙는다');
    props[BUS].hp = 24;
    const Z = d.internals.spawn({ type: 'walker' }, [9.5, 0, 16]);   // 버스 앞쪽 옆구리 바로 남쪽(버스 한가운데에서는 5.7 m)
    const ev = shoot(d, BUS, { dist: 20 });
    assert.ok(ev.some((e) => e.type === 'carBoom' && e.i === BUS && e.kind === 'bus'));
    assert.equal(Z.state, 'dead', '2000 피해: 버스 겉면 곁의 좀비는 쓰러진다(버스 몸이 시선을 가리지 않는다)');
    assert.ok(props[CAR7].boomAt > 0 && !props[CAR7].broken, '버스 폭발은 바로 남쪽 승용차에 불을 붙인다');
    assert.ok(!props[CAR3].boomAt && props[CAR3].hp === CAR.hp, '반경 밖 앞줄 차는 멀쩡하다');
  });

  test('방장 이전은 불붙은 차의 남은 시간과 잿더미를 잇는다(잿더미 충돌체는 켠 채)', () => {
    const { d, world, pos } = makeLot();
    pos.p1 = [21, 0, 3.6];   // car5(21, 7) 앞(이 시험은 시간을 흘리지 않아 연쇄 폭발은 아직 일어나지 않는다)
    const props = d.internals.props;
    // car4를 바로 터뜨리고(car3은 연쇄로 체력이 다해 곧 터진다), 연쇄를 막으려고 car3 체력을 되돌려 불만 붙인 채 둔다
    props[CAR4].hp = 24;
    shoot(d, CAR4, { dist: 5 });
    props[CAR3].boomAt = 0;
    props[CAR3].hp = CAR.hp * HORDE.vehicleIgniteFrac + 10;
    shoot(d, CAR3, { dist: 5 });
    assert.ok(props[CAR3].boomAt > 0 && !props[CAR3].broken);
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const d2 = restoreHorde(snap, { players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, getPositions: () => pos });
    const s2 = d2.snapshot();
    assert.ok(s2.bk.includes(CAR4));
    assert.ok(s2.bf.some((r) => r[0] === CAR3), '불붙은 car3은 남은 시간과 함께 이어진다');
    assert.equal(carRay(world, 14.7)?.collider.breakable, 'car4', '잿더미 car4는 방장 이전 뒤에도 막는다');
  });
});
