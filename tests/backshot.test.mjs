/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 백샷 판정과 기록을 시험한다. 각도 규칙(60° 안, 수평으로, 위아래로 쏜 것 제외), 주장 전송(g2h 끝 칸),
 *          방장 판정(match.js)의 damage·kill 이벤트 표시와 백샷 수 기록, 피해 숫자가 그대로인지.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKSHOT_DEG, facingOf, isBackshot, isBackshotFrom } from '../js/game/backshot.js';
import { encodeHit, decodeHit } from '../js/game/protocol.js';
import { createMatch, applySnapshot, standings } from '../js/game/match.js';

const DEG = Math.PI / 180;
/** 수평 방향 각도(°, 0 = -z, 반시계 = yaw와 같은 규칙) → [x, 0, z] */
const dirAt = (deg) => { const f = facingOf(deg * DEG); return [f[0], 0, f[1]]; };

describe('각도 규칙', () => {
  test('맞은 사람이 보는 방향으로 쏘면(등 뒤) 백샷, 마주 보고 쏘면 아니다', () => {
    for (const yaw of [0, 1, -2, Math.PI, 7]) {
      const f = facingOf(yaw);
      assert.equal(isBackshot([f[0], 0, f[1]], yaw), true, `등 뒤 yaw ${yaw}`);
      assert.equal(isBackshot([-f[0], 0, -f[1]], yaw), false, `정면 yaw ${yaw}`);
    }
  });
  test('경계는 60°: 59°까지 백샷, 61°부터 아니다(양쪽 모두)', () => {
    assert.equal(BACKSHOT_DEG, 60);
    for (const yawDeg of [0, 90, -135, 200]) {
      const yaw = yawDeg * DEG;
      for (const side of [1, -1]) {
        assert.equal(isBackshot(dirAt(yawDeg + side * 59), yaw), true, `${yawDeg}° ${side * 59}`);
        assert.equal(isBackshot(dirAt(yawDeg + side * 61), yaw), false, `${yawDeg}° ${side * 61}`);
        assert.equal(isBackshot(dirAt(yawDeg + side * 90), yaw), false, '옆에서 쏜 것은 아니다');
      }
    }
  });
  test('위아래 기울기는 보지 않고 수평으로 본다. 거의 수직으로 쏜 것은 아니다', () => {
    const f = facingOf(0.3);
    assert.equal(isBackshot([f[0], -0.8, f[1]], 0.3), true, '내려다보며 쏴도 등 뒤면 백샷');
    assert.equal(isBackshot([f[0] * 0.1, -1, f[1] * 0.1], 0.3), false, '머리 위에서 수직으로');
    assert.equal(isBackshot([0, 1, 0], 0.3), false);
  });
  test('값이 이상하면 false', () => {
    for (const [d, y] of [[null, 0], [[1, 0, 0], NaN], [[NaN, 0, 1], 0], [[0, 0, 0], 0], [undefined, undefined]]) {
      assert.equal(isBackshot(d, y), false, JSON.stringify([d, y]));
    }
  });
  test('자리로 재기(칼): 등 뒤에 선 사람이 앞으로 베면 백샷', () => {
    // 맞은 사람은 원점에서 -z를 본다(yaw 0). 등 뒤 = +z 쪽
    assert.equal(isBackshotFrom([0, 0, 2], [0, 0, 0], 0), true);
    assert.equal(isBackshotFrom([0, 0, -2], [0, 0, 0], 0), false);
    assert.equal(isBackshotFrom([0, 0, 0], [0, 0, 0], 0), false, '같은 자리');
  });
  test('각도 한계를 바꿔 물을 수 있다', () => {
    assert.equal(isBackshot(dirAt(80), 0, 90), true);
    assert.equal(isBackshot(dirAt(80), 0), false);
  });
});

describe('주장 전송', () => {
  const base = { victimId: 'v1', part: 'body', weaponId: 'ar_std', dist: 12.3, kind: 'shot', shotT: 5000 };
  const wire = (a) => JSON.parse(JSON.stringify(a));
  test('back은 끝 칸 1로 싣고, 없으면 옛 모양 그대로다', () => {
    const plain = encodeHit(1, { ...base, shotId: 9 });
    assert.equal(plain.length, 9);
    assert.equal(decodeHit(wire(plain)).back, undefined);
    const withBack = encodeHit(1, { ...base, shotId: 9, back: true });
    assert.equal(withBack.length, 10);
    assert.equal(withBack[9], 1);
    const d = decodeHit(wire(withBack));
    assert.equal(d.back, true);
    assert.equal(d.shotId, 9);
  });
  test('shotId가 없으면 그 자리를 0으로 채우고, 받는 쪽은 shotId 없음으로 읽는다', () => {
    const a = encodeHit(1, { ...base, back: true });
    assert.deepEqual(a.slice(-2), [0, 1]);
    const d = decodeHit(wire(a));
    assert.equal(d.shotId, null);
    assert.equal(d.back, true);
  });
  test('끝 칸이 1이 아니면 백샷이 아니다', () => {
    const a = encodeHit(1, { ...base, shotId: 3 });
    a.push('1');
    assert.equal(decodeHit(wire(a)).back, undefined);
  });
});

const T0 = 1000000;
function liveDuel() {
  const m = createMatch({
    rules: { loadoutMs: 0 },
    players: [{ id: 'a', name: '갑', team: 'owner' }, { id: 'b', name: '을', team: 'charterer' }],
    seed: 1
  });
  m.start();
  m.tick(1);
  return m;
}
function liveFfa() {
  const m = createMatch({ rules: { mode: 'ffa', loadoutMs: 0, spawnProtectMs: 0, respawnMs: 100 }, players: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }], seed: 2 });
  m.start();
  m.tick(1);
  return m;
}
const first = (evs, type) => evs.find((e) => e.type === type);

describe('방장 판정', () => {
  test('백샷 주장은 damage·kill 이벤트에 back을 달고, 피해 숫자는 그대로다', () => {
    const plain = liveDuel().claimHit({ attackerId: 'a', victimId: 'b', weaponId: 'ar_std', part: 'body', dist: 10, t: T0 });
    const m = liveDuel();
    const back = m.claimHit({ attackerId: 'a', victimId: 'b', weaponId: 'ar_std', part: 'body', dist: 10, t: T0, back: true });
    assert.equal(first(back, 'damage').amount, first(plain, 'damage').amount, '피해는 같다');
    assert.equal(first(back, 'damage').back, true);
    assert.equal(first(plain, 'damage').back, undefined, '백샷이 아니면 칸이 없다');
  });
  test('백샷으로 처치하면 kill에 back, 기록에 백샷 수. 헤드샷과 함께 셀 수 있다', () => {
    const m = liveDuel();
    const evs = m.claimHit({ attackerId: 'a', victimId: 'b', weaponId: 'sr_bolt', part: 'head', dist: 10, t: T0, back: true });
    const kill = first(evs, 'kill');
    assert.ok(kill, '저격총 머리 한 방');
    assert.equal(kill.back, true);
    assert.equal(kill.head, true);
    const a = m.state.players.find((p) => p.id === 'a');
    assert.equal(a.backshots, 1);
    assert.equal(a.headshots, 1);
    const view = applySnapshot(JSON.parse(JSON.stringify(m.snapshot())));
    assert.equal(view.players.find((p) => p.id === 'a').backshots, 1, '스냅샷으로 다른 사람에게도 간다');
    assert.equal(standings(view).stats.find((s) => s.id === 'a').backshots, 1, '결과표에도 있다');
  });
  test('개인전도 같고, 결과 순위표에 백샷 수가 있다', () => {
    const m = liveFfa();
    const evs = m.claimHit({ attackerId: 'a', victimId: 'b', weaponId: 'sr_bolt', part: 'head', dist: 10, t: T0, back: true });
    assert.equal(first(evs, 'kill').back, true);
    const view = applySnapshot(JSON.parse(JSON.stringify(m.snapshot())));
    assert.equal(view.players.find((p) => p.id === 'a').backshots, 1);
    const st = standings(view);
    assert.equal(st.ranking.find((r) => r.id === 'a').backshots, 1);
  });
  test('back 값이 true(또는 1)가 아니면 백샷으로 치지 않는다', () => {
    for (const bad of ['yes', 2, {}, 'true']) {
      const m = liveDuel();
      const evs = m.claimHit({ attackerId: 'a', victimId: 'b', weaponId: 'ar_std', part: 'body', dist: 10, t: T0, back: bad });
      assert.equal(first(evs, 'damage').back, undefined, String(bad));
    }
  });
});
