/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵(코스 규칙·기록·자동 주행)과 점프맵 셋(hopdock·hopsteel·hopneon)을 검증한다. 코스마다 실제 플레이어 이동 코드로
 *          출발부터 도착까지 떨어지지 않고 갈 수 있는지, 뛰는 폭과 높이가 물리 한계 안인지, 맵 목록에서 점프맵에만 나오는지 본다.
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER } from '../js/core/consts.js';
import { normalizeCourse, createCourseRun, zoneContains, recordFinish, bestOf, loadRecords, fmtRunTime, JUMP } from '../js/game/jump/course.js';
import { simulateCourse, jumpSpeedScale, flatJumpReach } from '../js/game/jump/sim.js';
import { createAutopilot } from '../js/game/jump/autopilot.js';
import { buildCollision, isJumpMap, hasJumpData, validateMap } from '../js/maps/collision.js';
import { getGroundY, overlapsCapsule } from '../js/engine/physics.js';
import { rulesetOf } from '../js/game/modes.js';
import { getDef } from '../js/weapons/defs.js';
import { checkMap } from '../tools/check-maps.mjs';
import { box } from '../js/maps/kit.js';
import hopdock from '../js/maps/hopdock.js';
import hopsteel from '../js/maps/hopsteel.js';
import hopneon from '../js/maps/hopneon.js';

const COURSES = [['hopdock', hopdock, 'easy'], ['hopsteel', hopsteel, 'medium'], ['hopneon', hopneon, 'hard']];
/** 기록 저장소 흉내 */
function memoryStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, map: m };
}

/** 발판 셋(출발 0 m, 2.5 m 건너, 다시 2.5 m 건너 0.5 m 위)의 작은 코스 */
function tinyCourse(over = {}) {
  const slab = (x0, x1, top) => box((x0 + x1) / 2, top - 0.4, 0, x1 - x0, 0.4, 4, 'concrete');
  return {
    id: 'tiny', name: '시험 코스', nameEn: 'Tiny', size: { x: 40, z: 20 }, rulesets: ['knife'], modes: ['jump'],
    theme: { ground: 'none' },
    spawns: { owner: [{ x: -8, y: 3, z: 0 }], charterer: [{ x: -8, y: 3, z: 0 }], ffa: [] },
    solids: [slab(-10, -4, 3), slab(-1.5, 2.5, 3), slab(5, 10, 3.5)],
    jump: {
      difficulty: 'easy', killY: 1.5,
      start: { x: -8, y: 3, z: 0, rotY: -Math.PI / 2 },
      checkpoints: [{ id: 'mid', name: '가운데', nameEn: 'Middle', x: 0.5, y: 3, z: 0, w: 3.6, d: 3.6, rotY: -Math.PI / 2 }],
      finish: { x: 7.5, y: 3.5, z: 0, w: 4.6, d: 3.6 },
      route: [[-8, 3, 0], [-5, 3, 0], [0.5, 3, 0], [7.5, 3.5, 0]],
      ...over
    }
  };
}

describe('코스 규칙(course.js)', () => {
  test('jump 칸을 출발·체크포인트·도착 상자로 읽고, 없으면 null이다', () => {
    const c = normalizeCourse(tinyCourse());
    assert.equal(c.difficulty, 'easy');
    assert.equal(c.checkpoints.length, 1);
    assert.equal(c.checkpoints[0].index, 0);
    assert.equal(c.route.length, 4);
    assert.ok(zoneContains(c.finish, [7.5, 3.5, 0]));
    assert.ok(!zoneContains(c.finish, [7.5, 1.0, 0]), '상자 아래는 밖이다');
    assert.equal(normalizeCourse({ solids: [] }), null);
    assert.equal(normalizeCourse({ ...tinyCourse(), fallback: true }), null, '대체 맵은 점프맵이 아니다');
    assert.equal(normalizeCourse({ jump: { start: { x: 0, z: 0 }, finish: { x: 1, y: 0, z: 0, w: 1, d: 1 } } }), null, '출발 높이가 없다');
  });

  test('시계는 출발 자리를 벗어나야 흐르고, 체크포인트·낙하·완주를 차례로 낸다', () => {
    const run = createCourseRun(normalizeCourse(tinyCourse()));
    const types = (evs) => evs.map((e) => e.type);
    assert.deepEqual(types(run.update([-8, 3, 0], true, 16)), []);
    assert.equal(run.timeMs, 0, '출발 자리에 서 있는 동안은 멈춰 있다');
    assert.deepEqual(types(run.update([-6.5, 3, 0], true, 16)), ['start']);
    assert.ok(run.started && run.timeMs === 16);
    // 공중에서는 체크포인트가 잡히지 않는다(내려서야 한다)
    assert.deepEqual(types(run.update([0.5, 3.4, 0], false, 16)), []);
    const cp = run.update([0.5, 3, 0], true, 16);
    assert.deepEqual(types(cp), ['checkpoint']);
    assert.deepEqual([cp[0].index, cp[0].total, cp[0].name], [0, 1, '가운데']);
    assert.deepEqual(types(run.update([0.6, 3, 0], true, 16)), [], '같은 체크포인트는 한 번만');
    // 떨어지면 마지막 체크포인트로(시계는 계속 흐른다)
    const fall = run.update([3.8, 1.2, 0], false, 16);
    assert.deepEqual(types(fall), ['fall']);
    assert.deepEqual([fall[0].spawn.x, fall[0].spawn.y, fall[0].falls], [0.5, 3, 1]);
    assert.deepEqual(run.spawnPoint(), { x: 0.5, y: 3, z: 0, rotY: -Math.PI / 2 });
    const before = run.timeMs;
    const fin = run.update([7.5, 3.5, 0], true, 16);
    assert.deepEqual(types(fin), ['finish']);
    assert.equal(fin[0].timeMs, before + 16);
    assert.equal(fin[0].falls, 1);
    assert.deepEqual(run.update([7.5, 3.5, 0], true, 16), [], '완주 뒤에는 조용하다');
    run.reset();
    assert.deepEqual([run.started, run.finished, run.timeMs, run.checkpoint, run.falls], [false, false, 0, -1, 0]);
    assert.equal(run.spawnPoint().x, -8);
  });

  test('땅을 떠나도(제자리 점프) 시계가 흐른다', () => {
    const run = createCourseRun(normalizeCourse(tinyCourse()));
    assert.deepEqual(run.update([-8, 3.3, 0], false, 16).map((e) => e.type), ['start']);
  });

  test('뒤 체크포인트를 먼저 밟으면 앞 번호는 건너뛴 것으로 친다(지름길)', () => {
    const data = tinyCourse();
    data.jump.checkpoints.push({ id: 'far', x: 7.5, y: 3.5, z: -1.5, w: 4.6, d: 0.6, rotY: 0, killY: 2.6 });
    const run = createCourseRun(normalizeCourse(data));
    run.update([-6, 3, 0], true, 16);
    assert.equal(run.killY(), 1.5);
    const evs = run.update([7.5, 3.5, -1.5], true, 16);
    assert.equal(evs[0].type, 'checkpoint');
    assert.equal(evs[0].index, 1);
    assert.equal(run.checkpoint, 1);
    assert.equal(run.killY(), 2.6, '체크포인트의 낙하 높이를 쓴다');
    assert.deepEqual(run.update([0.5, 3, 0], true, 16), [], '되돌아가도 앞 번호로 내려가지 않는다');
  });

  test('기록: 더 빠를 때만 최고 기록이 바뀌고 완주 횟수를 센다', () => {
    const st = memoryStore();
    assert.equal(bestOf('hopdock', st), 0);
    assert.deepEqual(recordFinish('hopdock', 42310, st), { bestMs: 42310, prevBestMs: 0, newBest: true, clears: 1 });
    assert.deepEqual(recordFinish('hopdock', 50000, st), { bestMs: 42310, prevBestMs: 42310, newBest: false, clears: 2 });
    assert.deepEqual(recordFinish('hopdock', 40000.4, st), { bestMs: 40000, prevBestMs: 42310, newBest: true, clears: 3 });
    assert.equal(bestOf('hopdock', st), 40000);
    assert.equal(bestOf('hopneon', st), 0);
    assert.deepEqual(Object.keys(loadRecords(st)), ['hopdock']);
    // 깨진 저장 값은 빈 기록으로 읽는다
    st.setItem(JUMP.STORE_KEY, '{oops');
    assert.deepEqual(loadRecords(st), {});
    st.setItem(JUMP.STORE_KEY, JSON.stringify({ __proto__: { bestMs: 1 }, a: { bestMs: -5 }, b: 'x' }));
    assert.deepEqual(loadRecords(st), {});
    // 저장소를 못 써도 값은 돌려준다
    const broken = { getItem: () => null, setItem: () => { throw new Error('full'); } };
    assert.equal(recordFinish('hopdock', 1234, broken).newBest, true);
  });

  test('시간 표시는 분:초.100분의 1초', () => {
    assert.equal(fmtRunTime(83450), '1:23.45');
    assert.equal(fmtRunTime(9120), '0:09.12');
    assert.equal(fmtRunTime(600000), '10:00.00');
    assert.equal(fmtRunTime(0), '-:--.--');
    assert.equal(fmtRunTime(NaN), '-:--.--');
  });
});

describe('자동 주행(autopilot.js · sim.js)', () => {
  test('작은 코스를 떨어지지 않고 완주한다', () => {
    const r = simulateCourse(tinyCourse());
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.falls, 0);
    assert.equal(r.checkpoints, 1);
    assert.equal(r.jumps, 2);
    assert.ok(r.seconds > 1 && r.seconds < 6, `${r.seconds} s`);
  });

  test('건널 수 없는 틈(6 m)은 떨어졌다고 알린다', () => {
    const data = tinyCourse();
    data.solids[2] = box(11.5, 3.1, 0, 5, 0.4, 4, 'concrete');   // 가장자리 사이 6.5 m
    data.jump.finish = { x: 11.5, y: 3.5, z: 0, w: 4.6, d: 3.6 };
    data.jump.route[3] = [11.5, 3.5, 0];
    const r = simulateCourse(data);
    assert.equal(r.ok, false);
    assert.equal(r.falls, 1);
    assert.match(r.reason, /fell on the way to route\[3\]/);
  });

  test('너무 높은 턱(2.4 m)은 오르지 못해 시간 안에 끝내지 못한다', () => {
    const data = tinyCourse();
    data.solids[2] = box(4.5, 0, 0, 4, 5.4, 4, 'concrete');   // 가운데 발판에 붙은 2.4 m 벽
    data.jump.finish = { x: 4.5, y: 5.4, z: 0, w: 3.6, d: 3.6 };
    data.jump.route[3] = [4.5, 5.4, 0];
    const r = simulateCourse(data, { maxSeconds: 8 });
    assert.equal(r.ok, false);
    assert.match(r.reason, /did not finish/);
  });

  test('1.9 m 턱은 앞으로 가며 뛰어 오른다(턱 오르기)', () => {
    const data = tinyCourse();
    data.solids[2] = box(4.5, 0, 0, 4, 4.9, 4, 'concrete');   // 가운데 발판에 붙은 1.9 m 벽
    data.jump.finish = { x: 4.5, y: 4.9, z: 0, w: 3.6, d: 3.6 };
    data.jump.route[3] = [4.5, 4.9, 0];
    const r = simulateCourse(data);
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.mantles, 1);
  });

  test('되돌아간 자리에서 가장 가까운 길 점부터 다시 간다', () => {
    const course = normalizeCourse(tinyCourse());
    const pilot = createAutopilot(course, () => null);
    assert.equal(pilot.index, 1);
    pilot.resync([0.5, 3, 0]);
    assert.equal(pilot.index, 3);
    pilot.reset();
    assert.equal(pilot.index, 1);
    assert.equal(pilot.step({ pos: [-8, 3, 0], vel: [0, 0, 0], onGround: true, yaw: 0 }).idle, true, '월드가 없으면 가만히 있는다');
  });

  test('점프맵은 기본 칼을 들고, 그 칼의 속도로 평지 4.5 m를 건넌다', () => {
    assert.equal(JUMP.RULESET, 'knife');
    assert.ok(rulesetOf(JUMP.RULESET).slots.includes(getDef(JUMP.LOADOUT).slot));
    assert.equal(getDef(JUMP.LOADOUT).price, 0, '누구나 가진 칼이다');
    assert.equal(jumpSpeedScale(), getDef(JUMP.LOADOUT).moveMul);
    const air = (2 * PLAYER.JUMP_V) / Math.abs(PLAYER.GRAVITY);
    assert.ok(Math.abs(flatJumpReach() - PLAYER.WALK * jumpSpeedScale() * air) < 0.01);
    assert.ok(flatJumpReach(1) > 4 && flatJumpReach(1) < 4.2, '배율 1.0이면 약 4.1 m');
  });
});

describe('점프맵 셋', () => {
  for (const [id, data, difficulty] of COURSES) {
    test(`${id}: 형식이 맞고 점프맵 전용이며 난이도는 ${difficulty}`, () => {
      const v = validateMap(data);
      assert.deepEqual(v.errors, []);
      assert.deepEqual(v.warnings, []);
      assert.equal(data.id, id);
      assert.ok(isJumpMap(data) && hasJumpData(data));
      assert.deepEqual(data.modes, ['jump']);
      assert.deepEqual(data.rulesets, ['knife']);
      assert.equal(data.jump.difficulty, difficulty);
      assert.ok(data.nameEn && data.descEn && data.tagEn);
      const c = normalizeCourse(data);
      assert.ok(c.checkpoints.length >= 3, `체크포인트 ${c.checkpoints.length}`);
      assert.equal(new Set(c.checkpoints.map((p) => p.id)).size, c.checkpoints.length);
      for (const p of c.checkpoints) assert.ok(p.name && p.nameEn, `${p.id} 이름`);
      assert.ok(Array.isArray(data.jump.shortcuts) && data.jump.shortcuts.length >= 1, '숨은 지름길');
      for (const s of data.jump.shortcuts) assert.ok(s.id && s.name && s.nameEn && s.desc && s.descEn, `지름길 ${s.id}`);
      assert.equal(data.secrets.length, 0);
      assert.equal(data.movers.length, 0);
    });

    test(`${id}: 출발·체크포인트·도착 자리에 설 수 있고 낙하 높이보다 위다`, () => {
      const col = buildCollision(data);
      const c = normalizeCourse(data);
      const stand = (p, what) => {
        assert.ok(Math.abs(getGroundY(col.world, p.x, p.z, p.y + 0.3, 0.2) - p.y) < 0.06, `${what} 바닥 (${p.x}, ${p.y}, ${p.z})`);
        assert.ok(!overlapsCapsule(col.world, p.x, p.y + 0.05, p.z, 0.33, 1.75), `${what} 몸이 들어간다`);
      };
      stand(c.start, '출발');
      assert.ok(c.start.y > c.killY + 0.5);
      let kill = c.killY;
      for (const p of c.checkpoints) {
        stand(p, `체크포인트 ${p.id}`);
        assert.ok(p.y > kill, `${p.id} 높이 ${p.y} > 낙하 높이 ${kill}`);
        if (p.killY != null) { assert.ok(p.killY < p.y - 0.5, `${p.id}: 되돌아온 자리에서 바로 떨어진 것으로 치지 않는다`); kill = p.killY; }
      }
      stand(c.finish, '도착');
      // 출발 발판 위 스폰 넷(검사기의 팀 스폰 칸)
      assert.equal(col.spawns.owner.length, 4);
      for (const s of col.spawns.owner) assert.ok(Math.abs(s.y - c.start.y) < 0.06, `스폰 높이 ${s.y}`);
    });

    test(`${id}: 자동 주행이 칼의 속도와 배율 1.0 모두로 떨어지지 않고 완주한다`, () => {
      const col = buildCollision(data);
      const c = normalizeCourse(data);
      const fast = simulateCourse(data, { col });
      assert.equal(fast.ok, true, fast.reason);
      assert.equal(fast.falls, 0);
      assert.equal(fast.checkpoints, c.checkpoints.length, '모든 체크포인트를 밟는다');
      assert.equal(fast.routeIndex, c.route.length - 1, '길의 마지막 점(도착 상자 안)을 향해 가다 완주한다');
      const slow = simulateCourse(data, { col, speedScale: 1 });
      assert.equal(slow.ok, true, slow.reason);
      assert.ok(slow.timeMs >= fast.timeMs, '느리면 더 걸린다');
      // 목표 시간은 자동 주행보다 넉넉하다(사람이 깰 수 있는 값)
      assert.ok(c.parMs >= fast.timeMs * 1.5, `목표 ${c.parMs} ms vs 자동 주행 ${fast.timeMs} ms`);
      // 버니합 없이 가는 길이다: 걷는 속도(칼 배율)의 1.4배를 넘지 않는다(발판 비행은 순간 속도가 더 높아 발판 없는 코스만 본다)
      if (!data.pads.length) assert.ok(fast.maxSpeed <= PLAYER.WALK * jumpSpeedScale() * 1.4, `최고 속력 ${fast.maxSpeed}`);
    });

    test(`${id}: 맵 검사기가 오류·경고 없이 통과하고 코스 줄을 낸다`, () => {
      const r = checkMap(id, data);
      assert.deepEqual(r.errors, []);
      assert.deepEqual(r.warnings, []);
      assert.equal(r.strict, true);
      assert.equal(r.jump.difficulty, difficulty);
      assert.ok(r.jump.seconds > 10 && r.jump.slowSeconds >= r.jump.seconds);
      assert.ok(r.jump.jumps >= 10, `점프 ${r.jump.jumps}`);
      assert.equal(r.counts.crowd, null, '16인방 보조 자리를 보지 않는다');
    });
  }

  test('난이도 순서: 뛰는 폭과 발판이 쉬움 < 보통 < 어려움으로 어려워진다', () => {
    const stats = COURSES.map(([, data]) => simulateCourse(data));
    // 한 번에 건너는 가장 먼 거리(낙하 포함)
    assert.ok(stats[0].longest < stats[1].longest && stats[1].longest < stats[2].longest, stats.map((s) => s.longest).join(' < '));
    // 쉬움은 평지 한계(4.5 m)보다 0.4 m 넘게 여유가 있다
    assert.ok(stats[0].longest <= flatJumpReach() - 0.4, `쉬움 가장 먼 점프 ${stats[0].longest}`);
    assert.ok(stats[0].highest <= 0.7 && stats[1].highest <= 1.1 && stats[2].highest <= 1.1);
    // 보통·어려움에는 턱 오르기와 점프 발판이 있다
    assert.ok(stats[1].mantles >= 1 && stats[1].pads >= 1);
    assert.ok(stats[2].mantles >= 2 && stats[2].pads >= 1);
    assert.equal(normalizeCourse(hopneon).checkpoints.length, 4);
  });

  test('검사기는 길이 끊긴 코스와 순서가 틀린 체크포인트를 잡는다', () => {
    const broken = tinyCourse();
    broken.solids[2] = box(11.5, 3.1, 0, 5, 0.4, 4, 'concrete');
    broken.jump.finish = { x: 11.5, y: 3.5, z: 0, w: 4.6, d: 3.6 };
    broken.jump.route[3] = [11.5, 3.5, 0];
    broken.spawns.owner = broken.spawns.charterer = [[0, 0], [0, 1.2], [0, -1.2], [-1.2, 0]].map(([dx, dz]) => ({ x: -8 + dx, y: 3, z: dz }));
    const r = checkMap('tiny', broken);
    assert.match(r.errors.join('\n'), /autopilot run fell on the way to route\[3\]/);
    const order = tinyCourse();
    order.spawns = broken.spawns;
    order.jump.route = [[-8, 3, 0], [-5, 3, 0], [7.5, 3.5, 0]];
    assert.match(checkMap('tiny', order).errors.join('\n'), /never enters checkpoint 1 \(mid\)/);
  });

  test('validateMap은 빠진 칸을 알린다', () => {
    const has = (over, re) => assert.match(validateMap(tinyCourse(over)).warnings.join('\n'), re);
    has({ difficulty: 'insane' }, /jump\.difficulty "insane"/);
    has({ killY: null }, /jump\.killY must be a number/);
    has({ checkpoints: [] }, /checkpoints must be a non-empty array/);
    has({ route: [[0, 0, 0]] }, /jump\.route needs two or more points/);
    has({ finish: { x: 7.5, y: 3.5, z: 0 } }, /jump\.finish w must be > 0/);
    has({ start: { x: -8, y: 1, z: 0 } }, /not above killY/);
    assert.match(validateMap({ ...tinyCourse(), modes: ['team'] }).warnings.join('\n'), /needs 'jump' in modes/);
  });
});

describe('맵 목록', () => {
  test('점프맵 전용 맵은 점프맵에만 나오고, 첫 맵은 쉬움 코스다', async () => {
    const realWarn = console.warn;
    console.warn = () => {};
    const { MAP_IDS, MAP_LIST, MAP_STATUS, mapsForMode, mapsForRuleset } = await import('../js/maps/index.js').finally(() => { console.warn = realWarn; });
    const { mapsForMode: lobbyMaps, mapsForRule } = await import('../js/ui/lobby.js');
    const ids = COURSES.map(([id]) => id);
    assert.deepEqual(MAP_IDS.slice(-3), ids, '목록 끝에 쉬움 → 어려움 순서');
    for (const [id, data] of COURSES) {
      assert.equal(MAP_STATUS[id].ok, true, `${id}: ${MAP_STATUS[id].error}`);
      const e = MAP_LIST.find((m) => m.id === id);
      assert.deepEqual([e.name, e.nameEn, e.tag, e.tagEn], [data.name, data.nameEn, data.tag, data.tagEn]);
      assert.deepEqual([e.jump, e.fallback, e.mission, e.zombie, e.br], [true, false, false, false, false]);
    }
    assert.deepEqual(mapsForMode('jump').map((m) => m.id), ids);
    assert.ok(MAP_LIST.filter((m) => !ids.includes(m.id)).every((m) => m.jump === false));
    for (const rs of ['classic', 'knife', 'sniper']) {
      assert.ok(!mapsForRuleset(rs).some((m) => m.jump), `${rs} 목록에 점프맵이 없다`);
      assert.ok(!mapsForRule(MAP_LIST, rs).some((m) => m.jump), `멀티 방 ${rs} 목록에 점프맵이 없다`);
    }
    for (const mode of ['team', 'ffa', 'bomb', 'zombie', 'br']) assert.ok(!mapsForMode(mode, 'knife').some((m) => m.jump), mode);
    for (const mode of ['team', 'ffa', 'bomb', 'zombie']) assert.ok(!lobbyMaps(MAP_LIST, mode, 'knife').some((m) => m.jump), `멀티 ${mode}`);
    // 칼전의 기본 맵(처음 나오는 맵)은 그대로 빨랫줄 옥상이다
    assert.equal(mapsForRuleset('knife')[0].id, 'rooftop');
  });
});
