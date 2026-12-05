/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 절차 걸음(engine/gait.js)을 시험한다. 8방향에서 디딘 발이 몸이 간 만큼 정확히 반대로 움직이는지(땅에 고정),
 *          걷기·뛰기에서 디딘 발이 3 cm 넘게 미끄러지지 않는지, 무릎이 늘 엉덩이–발목 선보다 앞에 있는지, 옆걸음에서 두 발이
 *          엇갈리지 않는지, 멈추면 서 있는 자세로 돌아오는지, 제자리에서 돌 때 발이 땅에 붙어 있는지 본다.
 *          쉬는 자세 뼈 위치는 대원 GLB의 노드 표에서 직접 계산한다(three.js 없이). three.js를 불러올 수 있으면(npm ci)
 *          실제 OperatorBody에서 다리 뼈가 걸음 관절(무릎·발목)을 그대로 따르는지, 다리 장비가 살에 붙어 따라가는지도 본다.
 *          사람 걸음 기준: 걷기 디딤 가운데·뒤꿈치 디딤 무릎은 거의 편 다리, 든 다리 50~75°, 뛰기 디딤 30~70°, 무릎은 다 펴지지 않는다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Gait, gaitRig } from '../js/engine/gait.js';

/* ---- GLB 뼈대 → 아바타 공간 쉬는 자세 뼈 위치(operator-voxel.test.mjs와 같은 계산) ---- */
const mul = (a, b) => {   // 4×4 열 우선
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
function trs(n) {
  if (n.matrix) return n.matrix.slice();
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1
  ];
}
/** 아핀 4×4 행렬의 역행렬 위치(-A⁻¹ t) */
function invPos(m) {
  const a = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]], t = [m[12], m[13], m[14]];
  const det = a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const inv = [
    [(a[1][1] * a[2][2] - a[1][2] * a[2][1]) / det, (a[0][2] * a[2][1] - a[0][1] * a[2][2]) / det, (a[0][1] * a[1][2] - a[0][2] * a[1][1]) / det],
    [(a[1][2] * a[2][0] - a[1][0] * a[2][2]) / det, (a[0][0] * a[2][2] - a[0][2] * a[2][0]) / det, (a[0][2] * a[1][0] - a[0][0] * a[1][2]) / det],
    [(a[1][0] * a[2][1] - a[1][1] * a[2][0]) / det, (a[0][1] * a[2][0] - a[0][0] * a[2][1]) / det, (a[0][0] * a[1][1] - a[0][1] * a[1][0]) / det]
  ];
  return inv.map((r) => -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2]));
}
function restJoints() {
  const buf = readFileSync(new URL('../assets/models/operators/operators.glb', import.meta.url));
  const jsonLen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const parent = new Map();
  j.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const world = (i) => (parent.has(i) ? mul(world(parent.get(i)), trs(j.nodes[i])) : trs(j.nodes[i]));
  const skin = j.skins[0];
  const armature = world(parent.get(skin.joints[0]));
  const acc = j.accessors[skin.inverseBindMatrices], view = j.bufferViews[acc.bufferView];
  const base = 20 + jsonLen + 8 + (view.byteOffset || 0) + (acc.byteOffset || 0);
  const joints = {};
  skin.joints.forEach((ni, bi) => {
    const ibm = Array.from({ length: 16 }, (_, k) => buf.readFloatLE(base + (bi * 16 + k) * 4));
    const p = invPos(ibm);
    const w = [0, 1, 2].map((r) => armature[r] * p[0] + armature[4 + r] * p[1] + armature[8 + r] * p[2] + armature[12 + r]);
    joints[j.nodes[ni].name.replace(/[\[\]\.:\/]/g, '')] = [-0.96 * w[0], 0.96 * w[1], -0.96 * w[2]];
  });
  return joints;
}

const J = restJoints();
const RIG = gaitRig({ hipR: J.UpperLegR, hipL: J.UpperLegL, kneeR: J.LowerLegR, kneeL: J.LowerLegL, ankleR: J.FootR, ankleL: J.FootL, pelvis: J.Body });

/* ---- 몸을 움직이며 걸음 돌리기 ----
 * (vx, vz) = 몸 공간 속도(m/s, 정면 -Z·오른쪽 +X), spin = 도는 빠르기(rad/s, + = 왼쪽). 몸의 세계 자리(bx, bz)·방향 by를 같이 쌓는다.
 * Gait.update의 약속대로 이번 이동(dx, dz)은 돈 뒤의 몸 공간이다. 처음 warm초(출발)는 넘기고 매 프레임 each(g, world, f)를 부른다.
 */
const S = Math.SQRT1_2;
const DIRS = Object.freeze([['앞', 0, -1], ['앞오른쪽', S, -S], ['오른쪽', 1, 0], ['뒤오른쪽', S, S], ['뒤', 0, 1], ['뒤왼쪽', -S, S], ['왼쪽', -1, 0], ['앞왼쪽', -S, -S]]);
/** 게임 속도: 보통 5.2 m/s(모든 방향), Shift 걷기 2.4, 앉아 걷기 2.6 */
const PACES = Object.freeze([['걷기', 2.4, 0], ['뛰기', 5.2, 0], ['앉아 걷기', 2.6, 1]]);

function drive({ vx = 0, vz = 0, spin = 0, crouch = 0, sec = 4, warm = 1.2, dt = 1 / 60, noise = 0, g = new Gait(RIG) }, each) {
  let bx = 0, bz = 0, by = 0, seed = 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  /** 몸 공간 점 → 세계(x, z) */
  const world = (x, z) => [bx + x * Math.cos(by) + z * Math.sin(by), bz - x * Math.sin(by) + z * Math.cos(by)];
  const n = Math.round(sec / dt);
  for (let f = 0; f < n; f++) {
    const j = noise ? 1 + noise * rnd() : 1;
    const dx = vx * dt * j, dz = vz * dt * j, dyaw = spin * dt;
    g.update(dt, dx, dz, dyaw, crouch);
    by += dyaw;
    bx += dx * Math.cos(by) + dz * Math.sin(by);
    bz += -dx * Math.sin(by) + dz * Math.cos(by);
    if (f * dt >= warm) each(g, world, f);
  }
  return g;
}

/** 디딘 발마다 세계에 고정된 자리에서 얼마나 벗어났나(디딤 하나 = 땅에 닿아 있는 동안) */
function stanceTracker() {
  const plant = [null, null], tmp = [0, 0, 0];
  const st = { slide: 0, exact: 0, stances: [0, 0], reach: 0 };
  st.step = (g, world) => {
    for (let i = 0; i < 2; i++) {
      const F = g.feet[i];
      if (F.swing) { plant[i] = null; continue; }
      // 디딘 자리(발을 평평히 놓았을 때 발목 아래 땅)의 세계 위치: 디딤 동안 꼭 같아야 한다
      const w = world(F.px, F.pz);
      // 그려지는 발목이 디딘 자리·발 각에서 나온 발목과 다르면(다리가 닿지 않아 IK가 고침) 그만큼 미끄러져 보인다
      g.ankleAt(F.px, F.pz, F.yaw, F.pitch, tmp);
      const fix = Math.hypot(F.ankle[0] - tmp[0], F.ankle[1] - tmp[1], F.ankle[2] - tmp[2]);
      st.reach = Math.max(st.reach, fix);
      if (!plant[i]) { plant[i] = w; st.stances[i]++; continue; }
      const d = Math.hypot(w[0] - plant[i][0], w[1] - plant[i][1]);
      st.exact = Math.max(st.exact, d);
      st.slide = Math.max(st.slide, d + fix);
    }
  };
  return st;
}

/** 무릎이 엉덩이–발목 선에서 골반 정면 쪽으로 나간 거리(m, - = 뒤로 꺾임) */
function kneeAhead(g, i) {
  const F = g.feet[i], h = F.hip, a = F.ankle, k = F.knee, P = g.pelvis;
  const nx = a[0] - h[0], ny = a[1] - h[1], nz = a[2] - h[2], nl = Math.hypot(nx, ny, nz);
  const kx = k[0] - h[0], ky = k[1] - h[1], kz = k[2] - h[2];
  const t = (kx * nx + ky * ny + kz * nz) / (nl * nl);
  const ox = kx - nx * t, oz = kz - nz * t;
  return -ox * Math.sin(P.yaw) - oz * Math.cos(P.yaw);
}

/** 골반 틀 가로(+ = 오른쪽)로 본 오른발 − 왼발 거리(발목·무릎) */
function apart(g, joint) {
  const c = Math.cos(g.heading), s = Math.sin(g.heading);
  const x = (p) => p[0] * c - p[2] * s;
  return x(g.feet[0][joint]) - x(g.feet[1][joint]);
}

const finite = (g) => [g.pelvis.x, g.pelvis.y, g.pelvis.z, g.pelvis.yaw, ...g.feet.flatMap((F) => [...F.hip, ...F.knee, ...F.ankle, F.pitch, F.yaw])].every(Number.isFinite);

test('쉬는 자세 치수: 다리 길이·발목 높이·골반이 대원 GLB에서 나온다', () => {
  assert.ok(RIG.L > 0.8 && RIG.L < 1.05, `다리 길이 ${RIG.L}`);
  assert.ok(RIG.thigh > 0.3 && RIG.shin > 0.3, '허벅지·정강이');
  assert.ok(RIG.ankleY > 0 && RIG.ankleY < 0.12, `발목 높이 ${RIG.ankleY}`);
  assert.ok(RIG.hipOff[0][0] > 0.05 && RIG.hipOff[1][0] < -0.05, '오른쪽 엉덩이는 +X, 왼쪽은 -X');
  assert.ok(RIG.toe > RIG.heel && RIG.heel > 0, '발끝이 뒤꿈치보다 멀다');
});

test('8방향 걷기·뛰기·앉아 걷기: 디딘 발은 몸이 간 만큼 정확히 반대로 움직인다(땅에 고정)', () => {
  for (const [pace, v, crouch] of PACES) {
    for (const [name, x, z] of DIRS) {
      const st = stanceTracker();
      const g = drive({ vx: v * x, vz: v * z, crouch }, (g, world) => st.step(g, world));
      assert.ok(st.exact < 1e-6, `${pace} ${name}: 디딘 자리가 ${(st.exact * 1000).toFixed(3)} mm 움직였다`);
      assert.ok(st.stances[0] >= 3 && st.stances[1] >= 3, `${pace} ${name}: 발을 번갈아 딛는다(${st.stances})`);
      assert.ok(finite(g), `${pace} ${name}: 숫자가 아닌 값`);
    }
  }
});

test('걷기·뛰기: 디딘 발이 한 디딤 동안 3 cm 넘게 미끄러지지 않는다(다리가 닿지 않아 IK가 고치는 몫 포함)', () => {
  const cases = [['천천히 걷기', 0, -1.4, 0], ['Shift 걷기', 0, -2.4, 0], ['뛰기', 0, -5.2, 0], ['뒷걸음 뛰기', 0, 5.2, 0],
    ['옆으로 뛰기', 5.2, 0, 0], ['대각선 뛰기', -3.68, -3.68, 0], ['앉아 걷기', 0, -2.6, 1], ['앉아 옆걸음', -2.6, 0, 1]];
  for (const [name, vx, vz, crouch] of cases) {
    const st = stanceTracker();
    drive({ vx, vz, crouch }, (g, world) => st.step(g, world));
    assert.ok(st.slide < 0.03, `${name}: 미끄러짐 ${(st.slide * 100).toFixed(2)} cm`);
    assert.ok(st.reach < 0.01, `${name}: 다리가 디딘 발에 닿지 않는다(${(st.reach * 100).toFixed(2)} cm)`);
  }
});

test('무릎은 늘 앞으로 굽는다: 앞으로 걷고 뛸 때 엉덩이–발목 선보다 2 cm 넘게 앞, 8방향 어디서도 뒤로 꺾이지 않는다', () => {
  for (const [pace, v, crouch] of PACES) {
    for (const [name, x, z] of DIRS) {
      let min = Infinity;
      drive({ vx: v * x, vz: v * z, crouch }, (g) => { min = Math.min(min, kneeAhead(g, 0), kneeAhead(g, 1)); });
      const need = name === '앞' ? 0.02 : 0.005;
      assert.ok(min > need, `${pace} ${name}: 무릎이 선에서 ${(min * 100).toFixed(1)} cm(정면 쪽 +)`);
    }
  }
  let still = Infinity;
  drive({ sec: 3, warm: 0 }, (g) => { still = Math.min(still, kneeAhead(g, 0), kneeAhead(g, 1)); });
  assert.ok(still > 0, '서 있을 때도 무릎이 앞으로 살짝 굽는다');
});

test('옆걸음·대각선: 두 발(발목·무릎)이 골반 틀 가로로 엇갈리지 않는다', () => {
  const cases = [['오른쪽 걷기', 2.4, 0, 0, 0.08], ['왼쪽 걷기', -2.4, 0, 0, 0.08], ['오른쪽 뛰기', 5.2, 0, 0, 0.08], ['왼쪽 뛰기', -5.2, 0, 0, 0.08],
    ['앉아 오른쪽', 2.6, 0, 1, 0.08], ['앉아 왼쪽', -2.6, 0, 1, 0.08],
    ['앞오른쪽 뛰기', 3.68, -3.68, 0, 0.04], ['뒤왼쪽 뛰기', -3.68, 3.68, 0, 0.04]];
  for (const [name, vx, vz, crouch, gap] of cases) {
    let ankles = Infinity, knees = Infinity;
    drive({ vx, vz, crouch }, (g) => { ankles = Math.min(ankles, apart(g, 'ankle')); knees = Math.min(knees, apart(g, 'knee')); });
    assert.ok(ankles > gap, `${name}: 발목 사이 ${(ankles * 100).toFixed(1)} cm`);
    assert.ok(knees > 0.02, `${name}: 무릎 사이 ${(knees * 100).toFixed(1)} cm`);
  }
});

/** 무릎 굽힘(라디안, 0 = 곧은 다리): 넓적다리와 정강이 방향 사이 각 */
function kneeFlex(F) {
  const u = [F.knee[0] - F.hip[0], F.knee[1] - F.hip[1], F.knee[2] - F.hip[2]], v = [F.ankle[0] - F.knee[0], F.ankle[1] - F.knee[1], F.ankle[2] - F.knee[2]];
  const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / Math.hypot(...u) / Math.hypot(...v);
  return Math.acos(Math.max(-1, Math.min(1, d)));
}
const DEG = 180 / Math.PI;

test('사람 걸음의 무릎: 걷기는 디딤 가운데·뒤꿈치 디딤에서 거의 편 다리, 든 다리에서 50~75°, 뛰기는 디딤에서 30~70°, 서 있으면 거의 편 다리', () => {
  for (const vz of [-1.4, -2.4]) {
    let mid = 0, strike = 0, swing = 0;
    drive({ vz }, (g) => {
      for (const F of g.feet) {
        const a = kneeFlex(F) * DEG;
        if (F.swing) swing = Math.max(swing, a);
        else if (F.sigma > 0.3 && F.sigma < 0.6) mid = Math.max(mid, a);
        else if (F.sigma < 0.03) strike = Math.max(strike, a);
      }
    });
    assert.ok(mid < 25, `걷기 ${-vz} m/s: 디딤 가운데 무릎 ${mid.toFixed(0)}°(25° 아래, 쪼그린 걸음이 아니다)`);
    assert.ok(strike < 22, `걷기 ${-vz} m/s: 뒤꿈치 디딤 무릎 ${strike.toFixed(0)}°`);
    assert.ok(swing > 45 && swing < 80, `걷기 ${-vz} m/s: 든 다리 무릎 최대 ${swing.toFixed(0)}°`);
  }
  let runMid = 0;
  drive({ vz: -5.2 }, (g) => { for (const F of g.feet) if (!F.swing && F.sigma > 0.3 && F.sigma < 0.7) runMid = Math.max(runMid, kneeFlex(F) * DEG); });
  assert.ok(runMid > 30 && runMid < 70, `뛰기: 디딤 무릎 ${runMid.toFixed(0)}°`);
  let idle = 0;
  drive({ sec: 3, warm: 0.5 }, (g) => { for (const F of g.feet) idle = Math.max(idle, kneeFlex(F) * DEG); });
  assert.ok(idle < 18, `서 있기: 무릎 ${idle.toFixed(0)}°(18° 아래)`);
});

test('무릎은 다 펴지거나 뒤로 꺾이지 않는다(8방향·모든 빠르기에서 7° 넘게 굽어 있다)', () => {
  for (const [pace, v, crouch] of PACES) {
    for (const [name, x, z] of DIRS) {
      let min = Infinity;
      drive({ vx: v * x, vz: v * z, crouch }, (g) => { for (const F of g.feet) min = Math.min(min, kneeFlex(F) * DEG); });
      assert.ok(min > 7, `${pace} ${name}: 무릎 ${min.toFixed(1)}°`);
    }
  }
});

test('걸을 때 골반은 디딘 다리 위를 넘으며 오르내린다(2~9 cm, 가장 높은 곳은 한 발 디딤)', () => {
  let lo = Infinity, hi = -Infinity, hiSingle = false;
  drive({ vz: -2.4 }, (g) => {
    const y = g.pelvis.y;
    if (y < lo) lo = y;
    if (y > hi) { hi = y; hiSingle = g.feet[0].swing !== g.feet[1].swing; }
  });
  assert.ok(hi - lo > 0.02 && hi - lo < 0.09, `골반 오르내림 ${((hi - lo) * 100).toFixed(1)} cm`);
  assert.ok(hiSingle, '가장 높을 때 한 발로 디딘다');
  const idle = new Gait(RIG);
  assert.ok(RIG.pelvis[1] - hi < 0.02, `걸을 때 골반 최고 ${hi.toFixed(3)} / 쉬는 자세 ${RIG.pelvis[1].toFixed(3)}(쪼그려 걷지 않는다)`);
  assert.ok(RIG.pelvis[1] - idle.pelvis.y < 0.012, `서 있을 때 골반 ${idle.pelvis.y.toFixed(3)}`);
});

test('발을 드는 높이는 걷기 약 8 cm, 뛰기 약 18 cm를 넘지 않는다(만화처럼 튀지 않게)', () => {
  const lift = (vz) => {
    let m = 0;
    drive({ vz }, (g) => { for (const F of g.feet) if (F.swing) m = Math.max(m, F.ankle[1] - g.clearance(F.pitch)); });
    return m;
  };
  const walk = lift(-1.4), run = lift(-5.2);
  assert.ok(walk > 0.03 && walk < 0.1, `걷기 ${(walk * 100).toFixed(1)} cm`);
  assert.ok(run > 0.1 && run < 0.22, `뛰기 ${(run * 100).toFixed(1)} cm`);
});

test('멈추면 남은 걸음으로 서 있는 자리에 발을 모으고 시계를 멈춘다(멈추는 동안에도 미끄러지지 않는다)', () => {
  const g = drive({ vz: -2.4, sec: 2, warm: 2 }, () => {});
  const st = stanceTracker();
  let stoppedAt = -1;
  drive({ g, sec: 2.5, warm: 0 }, (g, world, f) => {
    st.step(g, world);
    if (stoppedAt < 0 && !g.clock && !g.feet[0].swing && !g.feet[1].swing) stoppedAt = f / 60;
  });
  assert.ok(stoppedAt >= 0 && stoppedAt < 1.8, `멈춘 뒤 ${stoppedAt.toFixed(2)}초에 섰다`);
  assert.ok(st.slide < 0.03, `멈추며 미끄러짐 ${(st.slide * 100).toFixed(2)} cm`);
  const spot = [0, 0, 0];
  for (let i = 0; i < 2; i++) {
    g.idleSpot(i, 0, spot);
    const d = Math.hypot(g.feet[i].px - spot[0], g.feet[i].pz - spot[2]);
    assert.ok(d < 0.05, `${i ? '왼발' : '오른발'}이 서 있는 자리에서 ${(d * 100).toFixed(1)} cm`);
  }
  const idle = new Gait(RIG);
  assert.ok(Math.abs(g.pelvis.y - idle.pelvis.y) < 0.015, `골반 높이 ${g.pelvis.y.toFixed(3)} / 서 있기 ${idle.pelvis.y.toFixed(3)}`);
});

test('제자리에서 돌면 디딘 발은 땅에 붙어 있다가 많이 틀어지면 옮겨 딛는다', () => {
  const st = stanceTracker();
  let twist = 0;
  drive({ spin: 2.2, sec: 4, warm: 0.3 }, (g, world) => {
    st.step(g, world);
    for (const F of g.feet) if (!F.swing) twist = Math.max(twist, Math.abs(Math.atan2(Math.sin(F.yaw - g.heading), Math.cos(F.yaw - g.heading))));
  });
  assert.ok(st.exact < 1e-6, `돌 때 디딘 자리가 ${(st.exact * 1000).toFixed(3)} mm 움직였다`);
  assert.ok(st.stances[0] >= 3 && st.stances[1] >= 3, `발을 옮겨 딛는다(${st.stances})`);
  assert.ok(twist < 1.0 + 1e-6, `디딘 발이 골반에서 ${twist.toFixed(2)} rad 틀어졌다`);
});

test('남의 대원처럼 속도가 흔들려도(±40%) 발이 미끄러지지 않고 값이 튀지 않는다', () => {
  for (const [vx, vz] of [[0, -5.2], [5.2, 0], [0, 2.4]]) {
    const st = stanceTracker();
    let pop = 0, prev = null;
    const g = drive({ vx, vz, noise: 0.8 }, (g, world) => {
      st.step(g, world);
      const y = g.pelvis.y;
      if (prev !== null) pop = Math.max(pop, Math.abs(y - prev));
      prev = y;
    });
    assert.ok(finite(g), '숫자가 아닌 값');
    assert.ok(st.exact < 1e-6 && st.slide < 0.03, `(${vx}, ${vz}) 미끄러짐 ${(st.slide * 100).toFixed(2)} cm`);
    assert.ok(pop < 0.02, `(${vx}, ${vz}) 골반이 한 프레임에 ${(pop * 100).toFixed(1)} cm 움직였다`);
  }
});

test('긴 갱신(먼 대원 LOD·창 내림)과 큰 순간이동은 서 있는 자세로 다시 시작한다', () => {
  const g = drive({ vz: -5.2, sec: 2, warm: 2 }, () => {});
  g.update(0.2, 0, -5.2 * 0.2, 0, 0);   // 0.2초 한 번: 잘라 여러 번 돈다
  assert.ok(finite(g));
  g.update(1, 0, -5.2, 0, 0);            // 1초 넘게 멈췄다 옴
  assert.equal(g.clock, false);
  assert.ok(!g.feet[0].swing && !g.feet[1].swing, '두 발 다 디딘다');
  g.update(1 / 60, 0, -3, 0, 0);         // 한 프레임에 3 m(순간이동)
  assert.equal(g.clock, false);
});

/* ---- 실제 대원 몸(three.js가 있을 때만: npm ci) ---- */
const THREE = await import('three').catch(() => null);
const needsThree = THREE ? false : 'three를 불러올 수 없어 건너뜀(npm ci)';

test('OperatorBody: 다리 뼈가 걸음 관절을 따른다(정강이 끝 = 발목, 무릎 = 걸음 무릎), 무릎은 앞, 디딘 발은 세계에 고정', { skip: needsThree }, async () => {
  globalThis.ProgressEvent ??= class extends Event { constructor(type, o = {}) { super(type); Object.assign(this, o); } };
  const M = await import('../js/engine/operator-model.js');
  const glb = readFileSync(new URL('../assets/models/operators/operators.glb', import.meta.url));
  const tpl = await M.loadOperators('data:model/gltf-binary;base64,' + glb.toString('base64'));
  const scene = new THREE.Scene();
  const body = new M.OperatorBody(tpl, 'av_trooper', 'owner');
  scene.add(body.root);
  const B = body.bones, v = new THREE.Vector3(), inv = new THREE.Matrix4(), m = new THREE.Matrix4();
  const shinEnd = ['R', 'L'].map((s) => tpl.rest.get('Foot' + s).pos.clone().applyMatrix4(new THREE.Matrix4().copy(tpl.rest.get('LowerLeg' + s).av).invert()));
  const yaw0 = 0.7, dt = 1 / 60;
  for (const [name, mx, mz] of [['뛰기', 0, -5.2], ['옆으로', 5.2, 0], ['뒷걸음', 0, 2.4]]) {
    body.revive();
    body.root.position.set(0, 0, 0); body.root.rotation.y = yaw0;
    const plant = [null, null];
    let slide = 0, bone = 0, knee = Infinity;
    for (let f = 0; f < 240; f++) {
      body.root.position.x += (mx * Math.cos(yaw0) + mz * Math.sin(yaw0)) * dt;
      body.root.position.z += (-mx * Math.sin(yaw0) + mz * Math.cos(yaw0)) * dt;
      body.update(dt, { moveX: mx, moveZ: mz, crouch: 0, pitch: 0, emote: 0 });
      scene.updateMatrixWorld(true);
      if (f < 90) continue;
      inv.copy(body.space.matrixWorld).invert();
      for (let i = 0; i < 2; i++) {
        const s = i ? 'L' : 'R', F = body.gait.feet[i];
        // 정강이 뼈 끝(쉬는 자세의 발 뼈 자리)이 발 뼈(= 걸음 발목)에 닿는다
        m.multiplyMatrices(inv, B['LowerLeg' + s].matrixWorld);
        const end = shinEnd[i].clone().applyMatrix4(m);
        bone = Math.max(bone, end.distanceTo(v.fromArray(F.ankle)));
        // 무릎 뼈 = 걸음 무릎
        v.setFromMatrixPosition(B['LowerLeg' + s].matrixWorld).applyMatrix4(inv);
        bone = Math.max(bone, v.distanceTo(new THREE.Vector3().fromArray(F.knee)));
        knee = Math.min(knee, kneeAhead(body.gait, i));
        if (!F.swing) {
          const w = new THREE.Vector3(F.px, 0, F.pz);
          body.space.localToWorld(w);
          if (!plant[i]) plant[i] = w; else slide = Math.max(slide, Math.hypot(w.x - plant[i].x, w.z - plant[i].z));
        } else plant[i] = null;
      }
    }
    assert.ok(bone < 0.002, `${name}: 다리 뼈가 걸음 관절에서 ${(bone * 1000).toFixed(2)} mm 벗어났다`);
    assert.ok(slide < 0.03, `${name}: 세계에서 디딘 발 미끄러짐 ${(slide * 100).toFixed(2)} cm`);
    assert.ok(knee > 0.005, `${name}: 무릎 ${(knee * 100).toFixed(1)} cm`);
  }
});

test('다리·허리 장비(권총집·무릎 보호대·허벅지 띠)는 걷고 뛰고 앉아 걸을 때 바로 밑 살에 붙어 따라간다', { skip: needsThree }, async () => {
  globalThis.ProgressEvent ??= class extends Event { constructor(type, o = {}) { super(type); Object.assign(this, o); } };
  const M = await import('../js/engine/operator-model.js');
  const glb = readFileSync(new URL('../assets/models/operators/operators.glb', import.meta.url));
  const tpl = await M.loadOperators('data:model/gltf-binary;base64,' + glb.toString('base64'));
  for (const id of ['av_trooper', 'av_heavy']) {
    const body = new M.OperatorBody(tpl, id, 'owner');
    const scene = new THREE.Scene();
    scene.add(body.root);
    const mesh = body.mesh, geo = mesh.geometry, from = geo.userData.gearFrom, n = geo.attributes.position.count;
    const si = geo.attributes.skinIndex, bones = mesh.skeleton.bones, P0 = geo.attributes.position.array;
    assert.ok(from > 0 && from < n, '몸 정점 다음에 장비 정점이 온다');
    const bn = (i) => bones[si.getX(i)].name;
    // 장비 정점마다 바인드 자세에서 가장 가까운 같은 쪽 다리(또는 허리) 살 정점(7 cm 안)을 짝으로 삼는다
    const LEG = /^(Hips|Body|UpperLeg[RL]|LowerLeg[RL])$/;
    const pairs = [];
    for (let i = from; i < n; i++) {
      const own = bn(i);
      if (!LEG.test(own)) continue;
      const side = /Leg[RL]$/.test(own) ? own.slice(-1) : '';
      const ok = side ? new RegExp(`^(Hips|Body|UpperLeg${side}|LowerLeg${side}|Foot${side})$`) : /^(Hips|Body|Abdomen|UpperLeg[RL])$/;
      let best = 0.07 ** 2, bj = -1;
      for (let j = 0; j < from; j++) {
        if (!ok.test(bn(j))) continue;
        const d = (P0[j * 3] - P0[i * 3]) ** 2 + (P0[j * 3 + 1] - P0[i * 3 + 1]) ** 2 + (P0[j * 3 + 2] - P0[i * 3 + 2]) ** 2;
        if (d < best) { best = d; bj = j; }
      }
      if (bj >= 0) pairs.push([i, bj, Math.sqrt(best), /^LowerLeg/.test(own)]);
    }
    assert.ok(pairs.length > 50, `${id}: 다리 장비 정점 ${pairs.length}`);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const [mode, mz, crouch, lim] of [['걷기', -2.4, 0, 0.035], ['뛰기', -5.2, 0, 0.035], ['앉아 걷기', -2.6, 1, 0.07]]) {
      body.revive(); body.root.position.set(0, 0, 0);
      let worst = 0, knee = 0;
      for (let f = 0; f < 150; f++) {
        body.root.position.z += mz / 60;
        body.update(1 / 60, { moveX: 0, moveZ: mz, crouch, pitch: 0, emote: 0 });
        scene.updateMatrixWorld(true);
        if (f < 90 || f % 6) continue;
        for (const [i, j, d0, low] of pairs) {
          const d = mesh.getVertexPosition(i, a).distanceTo(mesh.getVertexPosition(j, b)) - d0;
          if (low) knee = Math.max(knee, d); else worst = Math.max(worst, d);
        }
      }
      assert.ok(knee < 0.015, `${id} ${mode}: 정강이 장비(무릎 보호대 등)가 살에서 ${(knee * 100).toFixed(1)} cm 떠났다`);
      assert.ok(worst < lim, `${id} ${mode}: 허벅지·허리 장비가 살에서 ${(worst * 100).toFixed(1)} cm 떠났다`);
    }
  }
});
