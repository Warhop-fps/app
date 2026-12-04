/**
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드의 부술 수 있는 물건 시험. 자판기는 총·칼·폭발로 부서지고(검기·어느 검사의 검은 닿지 않는다), 부서지면 충돌체가 꺼지고
 *          스냅샷에 실리며, 그 자리에 떨어진 무적의 방패를 주우면 10초 동안 무적인지 본다. 폭발은 승용차도 깎고 유리는 깨지 않는다.
 *          지하철 유리는 금이 세 단계로 번지다 깨지는지 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCollision, breakableList, trainSolids, setTrainSolids } from '../js/maps/collision.js';
import { raycastWorld } from '../js/engine/physics.js';
import { createHorde, applyHordeSnapshot, restoreHorde } from '../js/game/horde/director.js';
import { HORDE } from '../js/game/horde/rules.js';

const { default: RESTAREA } = await import('../js/maps/restarea.js');
const { default: SUBWAY } = await import('../js/maps/subway.js');

const SPAWNS = Object.freeze({ owner: [{ x: 13, z: -1.5 }], charterer: [{ x: 400, z: 0 }, { x: -400, z: 0 }] });
/** 휴게소 부술 수 있는 물건의 번호(맵 파일 차례: 승용차 아홉 다음 자판기 셋) */
const REST_IDS = breakableList(buildCollision(RESTAREA).world.colliders).map((b) => b.id);
const VEND_W1 = REST_IDS.indexOf('vendW1'), VEND_W2 = REST_IDS.indexOf('vendW2'), VEND_E = REST_IDS.indexOf('vendE');
/** 휴게소 월드에서 동쪽 자판기(vendE) 앞 1.5 m에 p1을 세우고 첫 스테이지까지 돌린다 */
function makeRest(world = buildCollision(RESTAREA).world) {
  const pos = { p1: [12.95, 0, -1.9] };
  const d = createHorde({ players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, seed: 11, getPositions: () => pos, rules: { prepMs: 100, stageMs: 600000, cardMs: 600000 } });
  d.start();
  for (let t = 0; t < 3000 && d.phase !== 'wave'; t += 100) d.tick(100);
  return { d, pos, world };
}
let shotSeq = 0;
const shoot = (d, i, o = {}) => d.claimHit({ attackerId: 'p1', victimId: 'b' + i, weaponId: 'ar_std', part: 'body', dist: 1.5, kind: 'shot', count: 1, shotId: ++shotSeq, ...o });
/** 자판기 i가 부서질 때까지 쏜다 → [쏜 수, 모든 이벤트] */
function shootDown(d, i, o) {
  const ev = [];
  let n = 0;
  while (n < 100 && !ev.some((e) => e.type === 'propBreak')) { ev.push(...shoot(d, i, o)); n++; }
  return [n, ev];
}

describe('부술 수 있는 자판기', () => {
  test('휴게소 자판기 셋, 지하철 자판기 셋과 스크린 도어(고정 유리·문짝)·승강로 유리가 부술 수 있는 물건이다', () => {
    assert.deepEqual(REST_IDS, ['car1', 'car2', 'car3', 'car4', 'car5', 'car6', 'car7', 'car8', 'car9', 'bus1', 'vendW1', 'vendW2', 'vendE']);
    // 한 줄: 고정 유리 1, 문짝 1, 고정 유리 2, … 문짝 7, 고정 유리 8
    const sd = (s) => Array.from({ length: 8 }, (_, i) => (i < 7 ? [`sd${s}${i + 1}`, `sdd${s}${i + 1}`] : [`sd${s}${i + 1}`])).flat();
    assert.deepEqual(breakableList(buildCollision(SUBWAY).world.colliders).map((b) => b.id),
      [...sd('s'), ...sd('n'), 'vend1', 'vend2', 'vend3', 'elevW1', 'elevW2', 'elevE1', 'elevE2', 'elevS1', 'elevS2', 'elevN1', 'elevN2']);
  });

  test('총으로 체력만큼 쏘면 부서지고, 충돌체가 꺼지고, 스냅샷에 실리고, 무적의 방패가 떨어진다', () => {
    const { d, world } = makeRest();
    assert.equal(d.snapshot().bk, undefined, '부서진 것이 없으면 bk를 싣지 않는다');
    const ray = () => raycastWorld(world, [12.95, 1, -1.9], [0, 0, -1], 3);
    assert.equal(ray().collider.breakable, 'vendE');
    const [n, ev] = shootDown(d, VEND_E);
    assert.equal(n, Math.ceil(HORDE.propHp / 24), 'ar_std 몸통 24씩');
    const br = ev.find((e) => e.type === 'propBreak');
    assert.equal(br.i, VEND_E);
    assert.equal(br.by, 'p1');
    assert.equal(br.mat, 'paint_red');
    assert.ok(!ray() || ray().collider.breakable !== 'vendE', '부서진 자판기는 총알을 막지 않는다');
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.deepEqual(v.broken, [VEND_E]);
    const shield = v.loot.find((L) => L.kind === 'shield');
    assert.ok(shield, '무적의 방패가 떨어졌다');
    assert.ok(Math.abs(shield.pos[0] - 12.95) < 0.1 && Math.abs(shield.pos[2] + 4) < 0.1, '자판기가 섰던 자리');
    assert.deepEqual(shoot(d, VEND_E), [{ type: 'reject', reason: 'unknown_prop' }], '부서진 자판기는 더 맞지 않는다');
  });

  test('칼은 닿는 거리에서만, 검기·어느 검사의 검은 자판기를 깎지 않는다', () => {
    const { d, pos } = makeRest();
    assert.equal(shoot(d, VEND_E, { kind: 'waveStab', weaponId: 'ml_knife' })[0].reason, 'bad_kind');
    assert.equal(shoot(d, VEND_E, { kind: 'wave', weaponId: 'ml_knife' })[0].reason, 'bad_kind');
    assert.equal(shoot(d, VEND_E, { kind: 'slash', weaponId: 'ml_yasuo' })[0].reason, 'bad_weapon');
    const [n] = shootDown(d, VEND_E);
    assert.equal(n, Math.ceil(HORDE.propHp / 24), '검기는 체력을 깎지 않았다');
    // 칼: 멀면 거절, 가까우면 찌르기 100씩
    pos.p1 = [-13.95, 0, 2];
    assert.equal(shoot(d, VEND_W1, { kind: 'stab', weaponId: 'ml_knife' })[0].reason, 'out_of_range');
    pos.p1 = [-13.95, 0, -2.9];
    const [m] = shootDown(d, VEND_W1, { kind: 'stab', weaponId: 'ml_knife' });
    assert.equal(m, Math.ceil(HORDE.propHp / 100));
  });

  test('무적의 방패를 주우면 10초 동안 무적이다', () => {
    const { d, pos } = makeRest();
    shootDown(d, VEND_E);
    const L = [...d.internals.loot.values()].find((x) => x.kind === 'shield');
    pos.p1 = [L.x, L.y, L.z];
    const P = d.internals.players.get('p1');
    const ev = d.claimLoot('p1', L.id);
    assert.equal(ev[0].kind, 'shield');
    assert.equal(ev[0].invulnMs, HORDE.shieldInvulnMs);
    assert.equal(P.invulnUntil, d.internals.S.clock + 10000);
    const v = applyHordeSnapshot(d.snapshot()).players.find((p) => p.id === 'p1');
    assert.ok(v.invuln && v.invulnMs > 9000, '스냅샷에 남은 무적이 실린다');
  });

  test('방장 이전은 부서진 자판기를 잇고, 새 판은 같은 월드의 자판기를 되살린다', () => {
    const { d, world } = makeRest();
    shootDown(d, VEND_W2);
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const d2 = restoreHorde(snap, { players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, getPositions: () => ({ p1: [-12.95, 0, -2] }) });
    assert.deepEqual(d2.snapshot().bk, [VEND_W2]);
    const d3 = makeRest(world).d;
    assert.equal(d3.snapshot().bk, undefined);
    assert.equal(raycastWorld(world, [-12.95, 1, -1.9], [0, 0, -1], 3).collider.breakable, 'vendW2', '새 판은 충돌체를 다시 켠다');
  });
});

describe('폭발(수류탄·발사체)이 깎는 물건', () => {
  const boom = (d, center, id, dmg, kind) => d.claimExplosion({ attackerId: 'p1', center, kind, victims: [{ id: 'b' + id, dmg }] });

  test('수류탄 한가운데에 맞은 자판기는 부서지고 무적의 방패가 떨어진다. 스테이지 사이에도 깎인다', () => {
    const { d } = makeRest();
    const ev = boom(d, [12.95, 0.2, -3], VEND_E, 100);
    const br = ev.find((e) => e.type === 'propBreak');
    assert.equal(br && br.i, VEND_E, '수류탄 1000(100 × 10) > 자판기 300');
    assert.ok([...d.internals.loot.values()].some((L) => L.kind === 'shield'));
    // 스테이지 사이(prep): 유탄 120씩이면 세 발째에 부서진다
    d.internals.S.phase = 'prep';
    const hits = [0, 1, 2].map(() => boom(d, [-13.95, 0.5, -3], VEND_W1, 100, 'gl'));
    assert.deepEqual(hits.map((e) => e.some((x) => x.type === 'propBreak')), [false, false, true]);
  });

  test('승용차는 폭발에 체력이 깎여 절반 밑이면 불이 붙는다. 멀리서 터진 것·특이점포·유리는 깎지 않는다', () => {
    const { d } = makeRest();
    const CAR1 = REST_IDS.indexOf('car1');
    const car = breakableList(buildCollision(RESTAREA).world.colliders)[CAR1];
    const mid = [(car.minX + car.maxX) / 2, 0.3, (car.minZ + car.maxZ) / 2];
    assert.deepEqual(boom(d, [mid[0] + 40, 0.3, mid[2]], CAR1, 100), [], '폭발 반경 3배보다 먼 폭심');
    assert.deepEqual(boom(d, mid, CAR1, 100, 'gravity'), [], '특이점포는 피해가 없다');
    const ev = boom(d, mid, CAR1, 100);
    assert.equal(ev.find((e) => e.type === 'carFire').i, CAR1, '1500 − 1000 = 500 < 750: 불이 붙는다');
    // 지하철 유리는 폭발에 금이 가지 않는다
    const world = buildCollision(SUBWAY).world;
    const pos = { p1: [-25, 0, 4.5] };
    const s = createHorde({ players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, seed: 11, getPositions: () => pos, rules: { prepMs: 100, stageMs: 600000, cardMs: 600000 } });
    s.start();
    for (let t = 0; t < 3000 && s.phase !== 'wave'; t += 100) s.tick(100);
    assert.deepEqual(boom(s, [-25, 0.5, 5], 0, 100), []);
    assert.equal(s.snapshot().bc, undefined, '금이 가지 않았다');
  });
});

describe('부술 수 있는 유리(지하철)', () => {
  test('총에 맞으면 금이 세 단계로 번지다(스냅샷 bc) 깨지고, 충돌체가 꺼지며 방패는 떨어지지 않는다. 방장 이전은 금을 잇는다', () => {
    const world = buildCollision(SUBWAY).world;
    const pos = { p1: [-25, 0, 4.5] };   // 남쪽 스크린 도어 첫 유리판(x −28 ~ −22, 번호 0) 앞
    const d = createHorde({ players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, seed: 11, getPositions: () => pos, rules: { prepMs: 100, stageMs: 600000, cardMs: 600000 } });
    d.start();
    for (let t = 0; t < 3000 && d.phase !== 'wave'; t += 100) d.tick(100);
    const ray = () => raycastWorld(world, [-25.7, 1.5, 4.5], [0, 0, 1], 3);   // 창살(x −26.5·−25·−23.5) 사이
    assert.equal(ray().collider.breakable, 'sds1');
    const levels = [];
    const ev = [];
    for (let n = 0; n < 20 && !ev.some((e) => e.type === 'propBreak'); n++) {
      const e = shoot(d, 0);
      ev.push(...e);
      const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
      levels.push(v.cracked.length ? v.cracked[0][1] : 0);
    }
    assert.equal(levels.length, Math.ceil(HORDE.glassHp / 24), 'ar_std 몸통 24씩');
    assert.deepEqual(levels.slice(0, -1), [1, 2, 2, 3], '잃은 체력 1/3마다 금이 한 단계 번진다');
    assert.deepEqual(ev.filter((e) => e.type === 'propCrack').map((e) => e.lv), [1, 2, 3], '금 단계가 오를 때만 소리 이벤트');
    assert.equal(ev.find((e) => e.type === 'propBreak').mat, 'glass');
    assert.ok(!ray() || ray().collider.breakable !== 'sds1', '깨진 유리는 막지 않는다');
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.deepEqual([v.broken, v.cracked, v.loot.filter((L) => L.kind === 'shield').length], [[0], [], 0]);
    // 금 간 채로 방장이 바뀌어도 그 단계로 잇는다(번호 2 = 남쪽 고정 유리 2)
    shoot(d, 2); shoot(d, 2);
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    assert.deepEqual(snap.bc, [[2, 2]]);
    const d2 = restoreHorde(snap, { players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, getPositions: () => pos });
    assert.deepEqual(d2.snapshot().bc, [[2, 2]]);
  });

  test('스크린 도어 문짝도 깨지고, 깨진 문간은 문이 닫혀도 다시 막히지 않는다', () => {
    const world = buildCollision(SUBWAY).world;
    const pos = { p1: [-21, 0, 4] };     // 남쪽 1번 문간(x −22 ~ −20, 번호 1) 앞
    const d = createHorde({ players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, seed: 11, getPositions: () => pos, rules: { prepMs: 100, stageMs: 600000, cardMs: 600000 } });
    d.start();
    for (let t = 0; t < 3000 && d.phase !== 'wave'; t += 100) d.tick(100);
    const door = trainSolids(world.colliders).door.find((c) => c.breakable === 'sdds1');
    const ray = () => raycastWorld(world, [-21, 1.5, 4], [0, 0, 1], 3);
    assert.equal(ray().collider, door, '닫힌 문짝은 총알을 막는다');
    const [n, ev] = shootDown(d, 1);
    assert.equal(n, Math.ceil(HORDE.glassHp / 24));
    assert.equal(ev.find((e) => e.type === 'propBreak').mat, 'glass');
    for (const st of ['arrive', 'open', 'close', 'depart', 'gone']) {
      setTrainSolids(trainSolids(world.colliders), st);
      assert.ok(door.disabled, `${st}: 깨진 문간은 열린 채`);
    }
    const other = trainSolids(world.colliders).door.find((c) => c.breakable === 'sdds2');
    assert.ok(!other.disabled, '깨지지 않은 문짝은 문이 닫혀 있으면 막는다');
  });
});
