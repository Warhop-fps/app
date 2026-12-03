/**
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드의 부술 수 있는 자판기 시험. 총·칼로만 부서지고(폭발·검기는 닿지 않는다), 부서지면 충돌체가 꺼지고
 *          스냅샷에 실리며, 그 자리에 떨어진 무적의 방패를 주우면 10초 동안 무적인지 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCollision, breakableList } from '../js/maps/collision.js';
import { raycastWorld } from '../js/engine/physics.js';
import { createHorde, applyHordeSnapshot, restoreHorde } from '../js/game/horde/director.js';
import { HORDE } from '../js/game/horde/rules.js';

const { default: RESTAREA } = await import('../js/maps/restarea.js');
const { default: SUBWAY } = await import('../js/maps/subway.js');

const SPAWNS = Object.freeze({ owner: [{ x: 13, z: -1.5 }], charterer: [{ x: 400, z: 0 }, { x: -400, z: 0 }] });
/** 휴게소 월드에서 동쪽 자판기(vendE, 번호 2) 앞 1.5 m에 p1을 세우고 첫 스테이지까지 돌린다 */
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
  test('휴게소 자판기 셋, 지하철 자판기 하나가 부술 수 있는 물건이다', () => {
    assert.deepEqual(breakableList(buildCollision(RESTAREA).world.colliders).map((b) => b.id), ['vendW1', 'vendW2', 'vendE']);
    assert.deepEqual(breakableList(buildCollision(SUBWAY).world.colliders).map((b) => b.id), ['vend']);
  });

  test('총으로 체력만큼 쏘면 부서지고, 충돌체가 꺼지고, 스냅샷에 실리고, 무적의 방패가 떨어진다', () => {
    const { d, world } = makeRest();
    assert.equal(d.snapshot().bk, undefined, '부서진 것이 없으면 bk를 싣지 않는다');
    const ray = () => raycastWorld(world, [12.95, 1, -1.9], [0, 0, -1], 3);
    assert.equal(ray().collider.breakable, 'vendE');
    const [n, ev] = shootDown(d, 2);
    assert.equal(n, Math.ceil(HORDE.propHp / 24), 'ar_std 몸통 24씩');
    const br = ev.find((e) => e.type === 'propBreak');
    assert.equal(br.i, 2);
    assert.equal(br.by, 'p1');
    assert.equal(br.mat, 'container_red');
    assert.ok(!ray() || ray().collider.breakable !== 'vendE', '부서진 자판기는 총알을 막지 않는다');
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.deepEqual(v.broken, [2]);
    const shield = v.loot.find((L) => L.kind === 'shield');
    assert.ok(shield, '무적의 방패가 떨어졌다');
    assert.ok(Math.abs(shield.pos[0] - 12.95) < 0.1 && Math.abs(shield.pos[2] + 4) < 0.1, '자판기가 섰던 자리');
    assert.deepEqual(shoot(d, 2), [{ type: 'reject', reason: 'unknown_prop' }], '부서진 자판기는 더 맞지 않는다');
  });

  test('칼은 닿는 거리에서만, 폭발·검기·어느 검사의 검은 자판기를 깎지 않는다', () => {
    const { d, pos } = makeRest();
    // 폭발: 피해 목록에 자판기를 넣어도 무시된다
    d.claimExplosion({ attackerId: 'p1', center: [12.95, 1, -4], kind: 'gl', victims: [{ id: 'b2', dmg: 100000 }] });
    assert.equal(shoot(d, 2, { kind: 'waveStab', weaponId: 'ml_knife' })[0].reason, 'bad_kind');
    assert.equal(shoot(d, 2, { kind: 'wave', weaponId: 'ml_knife' })[0].reason, 'bad_kind');
    assert.equal(shoot(d, 2, { kind: 'slash', weaponId: 'ml_yasuo' })[0].reason, 'bad_weapon');
    const [n] = shootDown(d, 2);
    assert.equal(n, Math.ceil(HORDE.propHp / 24), '폭발·검기는 체력을 깎지 않았다');
    // 칼: 멀면 거절, 가까우면 찌르기 100씩
    pos.p1 = [-13.95, 0, 2];
    assert.equal(shoot(d, 0, { kind: 'stab', weaponId: 'ml_knife' })[0].reason, 'out_of_range');
    pos.p1 = [-13.95, 0, -2.9];
    const [m] = shootDown(d, 0, { kind: 'stab', weaponId: 'ml_knife' });
    assert.equal(m, Math.ceil(HORDE.propHp / 100));
  });

  test('무적의 방패를 주우면 10초 동안 무적이다', () => {
    const { d, pos } = makeRest();
    shootDown(d, 2);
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
    shootDown(d, 1);
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const d2 = restoreHorde(snap, { players: [{ id: 'p1', name: 'P1' }], world, spawns: SPAWNS, getPositions: () => ({ p1: [-12.95, 0, -2] }) });
    assert.deepEqual(d2.snapshot().bk, [1]);
    const d3 = makeRest(world).d;
    assert.equal(d3.snapshot().bk, undefined);
    assert.equal(raycastWorld(world, [-12.95, 1, -1.9], [0, 0, -1], 3).collider.breakable, 'vendW2', '새 판은 충돌체를 다시 켠다');
  });
});
