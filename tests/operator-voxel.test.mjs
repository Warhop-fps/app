/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드 대원(옛 SKALA 기본 캐릭터, engine/operator-voxel-boxes.js)을 시험한다. 정점 속성 크기, 뼈 무게, 삼각형 예산, 덧칠 범위,
 *          히트박스 머리를 덮는 머리·헬멧, 옛 팀 색 칸(표식·전투복)과 팀 바꿔 칠하기, 모든 대원이 같은 몸인지,
 *          맨얼굴의 눈·코 앞을 다른 부품이 가리지 않는지 본다.
 *          뼈 위치는 대원 GLB의 노드 표에서 직접 계산한다(three.js 없이).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HITBOX } from '../js/core/consts.js';
import { OPERATOR_IDS } from '../js/engine/operator-look.js';
import { voxelArrays, voxelBoxes, voxelTeamColors, voxelKeyOf, linearOf, VOXEL_FX, VOXEL_HEAD, VOXEL_KEY, VOXEL_TEAM, VOXEL_TRIANGLE_BUDGET, VOXEL_NEUTRAL } from '../js/engine/operator-voxel-boxes.js';

const src = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

/* ---- GLB 뼈대 → 아바타 공간 쉬는 자세 뼈 위치 ----
 * three.js skeleton.pose()와 같다: 뼈대 맨 위 뼈의 로컬 행렬 = 역바인드 행렬의 역행렬이고, 그 위에 뼈대 부모(CharacterArmature)의
 * 월드 행렬이 곱해진다. 그래서 뼈 위치 = 부모 월드 × (역바인드)⁻¹의 위치. 그 위치를 operator-model.js buildTemplate의 변환
 * (Y축 π 회전 · 0.96배)으로 옮긴다. 노드 이름의 점(.)은 three.js가 지우므로 같이 지운다(PropertyBinding.sanitizeNodeName).
 */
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
  const joints = {}, boneIndex = {};
  skin.joints.forEach((ni, bi) => {
    const ibm = Array.from({ length: 16 }, (_, k) => buf.readFloatLE(base + (bi * 16 + k) * 4));
    const p = invPos(ibm);
    const w = [0, 1, 2].map((r) => armature[r] * p[0] + armature[4 + r] * p[1] + armature[8 + r] * p[2] + armature[12 + r]);
    const name = j.nodes[ni].name.replace(/[\[\]\.:\/]/g, '');
    joints[name] = [-0.96 * w[0], 0.96 * w[1], -0.96 * w[2]];
    boneIndex[name] = bi;
  });
  return { joints, boneIndex, count: skin.joints.length };
}
const { joints, boneIndex, count: BONES } = restJoints();
const shapes = new Map(OPERATOR_IDS.map((id) => [id, voxelArrays(id, joints, boneIndex)]));

/** operator-paint.js의 VIEW_BOUNDS(three.js를 불러서 소스에서 읽는다) */
function viewBounds() {
  const s = src('js/engine/operator-paint.js');
  const pick = (k) => s.match(new RegExp(k + ':\\s*Object\\.freeze\\(\\[(-?[\\d.]+),\\s*(-?[\\d.]+)\\]\\)')).slice(1, 3).map(Number);
  return { wide: pick('wide'), side: pick('side'), height: pick('height') };
}

test('GLB에서 계산한 뼈 위치가 모델의 쉬는 자세와 맞다(머리·손목·발)', () => {
  const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 0.003);
  // 실제 비율 몸(tools/models/operators): 머리 관절은 목 위(머리뼈 아래), 팔은 어깨~손목 0.51 m. 다리 관절은 원본 그대로다
  assert.ok(near(joints.Head, [0, 1.6, -0.085]), JSON.stringify(joints.Head));
  assert.ok(near(joints.WristR, [0.696, 1.403, -0.057]), JSON.stringify(joints.WristR));
  assert.ok(near(joints.FootL, [-0.116, 0.022, -0.06]), JSON.stringify(joints.FootL));
});

test('표면 종류 번호가 operator-prims.js FX와 같다', () => {
  const m = src('js/engine/operator-prims.js').match(/export const FX = Object\.freeze\(\{([^}]+)\}\)/);
  const fx = Object.fromEntries(m[1].split(',').map((p) => p.split(':').map((x) => x.trim())).map(([k, v]) => [k, Number(v)]));
  assert.deepEqual(fx, { ...VOXEL_FX });
});

test('정점 속성: 모두 있고 크기가 맞으며, 색인은 정점 안이다', () => {
  for (const [id, a] of shapes) {
    const n = a.position.length / 3;
    assert.equal(n, a.list.reduce((s, b) => s + b.p.length, 0), id);
    assert.equal(a.normal.length, n * 3, id);
    assert.equal(a.color.length, n * 3, id);
    assert.equal(a.fx.length, n, id);
    assert.equal(a.tm.length, n, id);
    assert.equal(a.skinIndex.length, n * 4, id);
    assert.equal(a.skinWeight.length, n * 4, id);
    assert.equal(a.index.length % 3, 0, id);
    assert.ok(Math.max(...a.index) < n, id);
    for (const v of a.position) assert.ok(Number.isFinite(v), id);
    for (const v of a.color) assert.ok(v >= 0 && v <= 1, id);
    for (const v of a.fx) assert.ok(Object.values(VOXEL_FX).includes(v), id + ' fx ' + v);
    for (const v of a.tm) assert.ok([0, 1, 2, 3].includes(v), id + ' tm ' + v);
    for (let i = 0; i < a.normal.length; i += 3) assert.ok(Math.abs(Math.hypot(a.normal[i], a.normal[i + 1], a.normal[i + 2]) - 1) < 1e-4, id + ' 법선 길이');
  }
});

test('뼈 무게: 정점마다 뼈 하나에 무게 1, 뼈 번호는 뼈대 안이다', () => {
  const names = new Set(Object.keys(joints));
  for (const [id, a] of shapes) {
    for (let i = 0; i < a.position.length / 3; i++) {
      assert.ok(a.skinIndex[i * 4] < BONES, id);
      assert.equal(a.skinWeight[i * 4], 1, id);
      assert.equal(a.skinWeight[i * 4 + 1] + a.skinWeight[i * 4 + 2] + a.skinWeight[i * 4 + 3], 0, id);
    }
    for (const b of a.list) assert.ok(names.has(b.bone), `${id}: ${b.bone}`);
  }
});

test('삼각형 예산과 면 방향(바깥을 보는 법선, 반시계)', () => {
  for (const [id, a] of shapes) {
    assert.ok(a.triangles < VOXEL_TRIANGLE_BUDGET, `${id}: ${a.triangles}`);
    const P = (k, d) => a.position[a.index[k] * 3 + d];
    for (let t = 0; t < a.index.length; t += 3) {
      const e1 = [0, 1, 2].map((d) => P(t + 1, d) - P(t, d)), e2 = [0, 1, 2].map((d) => P(t + 2, d) - P(t, d));
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const n = [0, 1, 2].map((d) => a.normal[a.index[t] * 3 + d]);
      assert.ok(c[0] * n[0] + c[1] * n[1] + c[2] * n[2] > 0, `${id}: 삼각형 ${t / 3}`);
    }
  }
});

test('덧칠 범위(operator-paint.js VIEW_BOUNDS) 안에 든다', () => {
  const B = viewBounds();
  for (const [id, a] of shapes) {
    for (let i = 0; i < a.position.length; i += 3) {
      const [x, y, z] = [a.position[i], a.position[i + 1], a.position[i + 2]];
      assert.ok(x >= B.wide[0] && x <= B.wide[1], `${id}: x ${x}`);
      assert.ok(z >= B.side[0] && z <= B.side[1], `${id}: z ${z}`);
      assert.ok(y >= B.height[0] && y <= B.height[1], `${id}: y ${y}`);
    }
  }
});

test('머리·헬멧이 히트박스 머리 높이를 덮고, 몸이 발바닥에 선다', () => {
  const H = HITBOX.HEAD;
  // 옛 머리 상자 가운데가 히트박스 머리 구 중심이다
  assert.ok(Math.abs(VOXEL_HEAD.center[1] - H.y) < 1e-6, '머리 가운데 높이');
  for (const [id, a] of shapes) {
    const head = a.list.filter((b) => b.bone === 'Head');
    const lo = Math.min(...head.map((b) => b.min[1])), hi = Math.max(...head.map((b) => b.max[1]));
    assert.ok(lo <= H.y - H.r + 0.03 && hi >= H.y + H.r, `${id}: 머리 ${lo}..${hi}`);
    let y0 = Infinity;
    for (let i = 1; i < a.position.length; i += 3) y0 = Math.min(y0, a.position[i]);
    assert.ok(Math.abs(y0) < 1e-6, `${id}: 발바닥 ${y0}`);
  }
});

test('팀 색 칸: 옛 팀 색(블루 남색·레드 빨강)으로 칠하고, 팀을 바꾸면 그 칸만 바뀐다', () => {
  for (const [id, a] of shapes) {
    const tms = new Set(a.tm);
    assert.ok(tms.has(1) && tms.has(2), id);
    const blue = voxelTeamColors(a, 'owner'), red = voxelTeamColors(a, 'charterer'), neutral = voxelTeamColors(a, 'neutral');
    const want = {
      owner: { 1: linearOf(VOXEL_TEAM.owner.accent), 2: linearOf(VOXEL_TEAM.owner.suit) },
      charterer: { 1: linearOf(VOXEL_TEAM.charterer.accent), 2: linearOf(VOXEL_TEAM.charterer.suit) },
      neutral: { 1: linearOf(VOXEL_NEUTRAL[1]), 2: linearOf(VOXEL_NEUTRAL[2]) }
    };
    for (let i = 0; i < a.tm.length; i++) {
      const same = [0, 1, 2].every((d) => blue[i * 3 + d] === red[i * 3 + d]);
      if (a.tm[i] === 0) assert.ok(same, `${id}: 고정 색 정점 ${i}`);
      else {
        assert.ok(!same, `${id}: 팀 칸 정점 ${i}`);
        for (const [team, arr] of [['owner', blue], ['charterer', red], ['neutral', neutral]]) {
          for (let d = 0; d < 3; d++) assert.ok(Math.abs(arr[i * 3 + d] - want[team][a.tm[i]][d]) < 1e-6, `${id}: ${team} 칸 ${a.tm[i]}`);
        }
      }
    }
    // 블루 팀 색이 기본 color 배열이다. 모르는 팀은 블루 팀 색
    assert.deepEqual(Array.from(blue), Array.from(a.color), id);
    assert.deepEqual(Array.from(voxelTeamColors(a, 'nobody')), Array.from(blue), id);
  }
});

test('좀비 모드는 모든 대원이 같은 옛 기본 캐릭터다(지오메트리 하나를 같이 쓴다)', () => {
  const base = shapes.get(OPERATOR_IDS[0]);
  for (const [id, a] of shapes) {
    assert.equal(voxelKeyOf(id), VOXEL_KEY, id);
    assert.deepEqual(Array.from(a.position), Array.from(base.position), id);
  }
  assert.equal(voxelKeyOf('av_unknown'), VOXEL_KEY);
});

test('맨얼굴: 머리 상자는 살색이고, 눈·코 앞을 다른 부품(헬멧·턱끈)이 가리지 않는다', () => {
  const [sx, sy, sz] = VOXEL_HEAD.size, [cx, cy, cz] = VOXEL_HEAD.center, fz = cz - sz / 2, e = 1e-4;
  // 눈 둘과 코가 차지하는 얼굴 앞 칸 [x0, x1, y0, y1]
  const ey = cy + 0.005;
  const spots = [[0.03, 0.07, ey - 0.009, ey + 0.009], [-0.07, -0.03, ey - 0.009, ey + 0.009], [-0.025, 0.025, cy - 0.07, cy - 0.03]];
  const inside = (b, s) => b.min[0] >= s[0] - e && b.max[0] <= s[1] + e && b.min[1] >= s[2] - e && b.max[1] <= s[3] + e;
  const overlaps = (b, s) => b.min[0] < s[1] - e && b.max[0] > s[0] + e && b.min[1] < s[3] - e && b.max[1] > s[2] + e;
  for (const id of OPERATOR_IDS) {
    const head = voxelBoxes(id, joints).filter((b) => b.bone === 'Head');
    const cube = head.find((b) => Math.abs(b.max[0] - b.min[0] - sx) < e && Math.abs(b.max[1] - b.min[1] - sy) < e && Math.abs(b.min[2] - fz) < e);
    assert.ok(cube && cube.fx === VOXEL_FX.SKIN && Math.abs((cube.min[0] + cube.max[0]) / 2 - cx) < e, `${id}: 머리 상자가 맨살(살색)이다`);
    assert.equal(spots.filter((s) => head.some((b) => b.min[2] < fz - e && inside(b, s))).length, 3, `${id}: 눈 둘과 코`);
    for (const b of head) {
      if (b.min[2] >= fz - e) continue;
      for (const s of spots) if (overlaps(b, s)) assert.ok(inside(b, s), `${id}: 얼굴(눈·코)을 가리는 부품 ${JSON.stringify([b.min, b.max])}`);
    }
  }
});

test('뼈대에 걸 자리: 부품은 정해진 뼈에만 붙고 손가락 뼈는 쓰지 않는다', () => {
  for (const [id, a] of shapes) for (const b of a.list) assert.ok(!/Index|Middle|Ring|Pinky|Thumb|PT[LR]/.test(b.bone), `${id}: ${b.bone}`);
});
