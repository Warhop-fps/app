/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 장비를 실제 몸에 맞추는 계산(engine/operator-fit.js)을 시험한다. 상자로 만든 몸을 재면 상자 치수가 나오는지,
 *          기준 몸에 맞추면 그대로인지, 다른 몸에 맞춰도 접히거나 면이 뒤집히지 않는지, 살 밖으로 띄운 거리가 남는지,
 *          팔 장비가 팔 길이 방향으로 늘지 않고 통째로 옮겨지는지 본다(three.js 없이).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureBody, FIT_REF, fitModeOf, refitPoint, refitPositions } from '../js/engine/operator-fit.js';

/* ---- 상자 메시(면마다 정점 4개, 바깥 법선, 반시계 감기) ---- */
function boxMesh(cx, cy, cz, w, h, d) {
  const pos = [], nor = [], idx = [];
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]
  ];
  const half = [w / 2, h / 2, d / 2];
  for (const [n, u, v] of faces) {
    const v0 = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 1, 2].map((k) => n[k] * half[k] + u[k] * a * half[k] + v[k] * b * half[k]);
      pos.push(cx + p[0], cy + p[1], cz + p[2]);
      nor.push(...n);
    }
    idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx };
}
/** 메시 → 삼각형 꼭짓점 9개씩 이은 배열 */
function trisOf(...meshes) {
  const out = [];
  for (const m of meshes) for (const i of m.idx) out.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]);
  return new Float32Array(out);
}

/* ---- 상자 몸: 몸통·목·팔·다리(좌우) ---- */
const BOX_BODY = [
  boxMesh(0, 1.0, -0.06, 0.3, 0.9, 0.22),        // 몸통 x ±0.15, y 0.55~1.45, z -0.17~0.05
  boxMesh(0, 1.525, -0.03, 0.1, 0.15, 0.1),      // 목 x ±0.05, y 1.45~1.6, z -0.08~0.02
  boxMesh(0.45, 1.4, -0.05, 0.6, 0.1, 0.1),      // 오른팔 x 0.15~0.75, y 1.35~1.45, z -0.1~0
  boxMesh(-0.45, 1.4, -0.05, 0.6, 0.1, 0.1),
  boxMesh(0.115, 0.275, -0.045, 0.13, 0.55, 0.15), // 오른다리 x 0.05~0.18, y 0~0.55, z -0.12~0.03
  boxMesh(-0.115, 0.275, -0.045, 0.13, 0.55, 0.15)
];
const BOX_JOINTS = {
  UpperArmR: [0.18, 1.4, -0.05], LowerArmR: [0.45, 1.4, -0.05], WristR: [0.7, 1.4, -0.05],
  UpperLegR: [0.115, 0.93, -0.04], LowerLegR: [0.115, 0.51, -0.045], FootR: [0.115, 0.02, -0.045]
};

/* ---- 기준 몸에서 조금씩 바꾼 몸(새 몸처럼 몸통이 넓고 깊고 팔이 길다) ---- */
const WIDE = {
  joints: { ...FIT_REF.joints, UpperArmR: [0.186, 1.4032, -0.0565], LowerArmR: [0.4443, 1.4032, -0.0565], WristR: [0.6964, 1.4032, -0.0565] },
  torso: FIT_REF.torso.map(([y, f, b, s]) => [y, f - 0.015, b + 0.02, s * 1.12]),
  top: FIT_REF.top.map(([x, y]) => [x, y + 0.012]),
  neck: FIT_REF.neck.map(([y, f, b]) => [y, f - 0.01, b - 0.005]),
  arm: FIT_REF.arm.map(([u, x, t, bo, f, bk]) => [u, x * 1.3, t + 0.02, bo - 0.01, f - 0.015, bk + 0.012]),
  leg: FIT_REF.leg.map(([y, i, o, f, b]) => [y, i, o + 0.01, f - 0.01, b + 0.01])
};

/** 모드마다 시험할 점 범위(바인드 자세 아바타 공간) */
const RANGES = {
  torso: { x: [-0.26, 0.26], y: [0.6, 1.56], z: [-0.3, 0.2] },
  arm: { x: [0.1, 0.72], y: [1.26, 1.56], z: [-0.22, 0.12] },
  leg: { x: [0.02, 0.26], y: [0.04, 0.96], z: [-0.26, 0.12] },
  neck: { x: [-0.12, 0.12], y: [1.38, 1.56], z: [-0.18, 0.1] }
};
function* grid({ x, y, z }, n = 7) {
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    yield [x[0] + ((x[1] - x[0]) * i) / (n - 1), y[0] + ((y[1] - y[0]) * j) / (n - 1), z[0] + ((z[1] - z[0]) * k) / (n - 1)];
  }
}

test('몸 재기: 상자로 만든 몸을 재면 상자 치수가 나온다(몸통 앞뒤·옆, 어깨 위, 목, 팔·다리 단면)', () => {
  const B = measureBody(trisOf(...BOX_BODY), BOX_JOINTS);
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} vs ${b}`);
  for (const [y, front, back, side] of B.torso) {
    near(front, -0.17, `몸통 앞면 y ${y}`);
    near(back, 0.05, `몸통 뒷면 y ${y}`);
    near(side, 0.15, `몸통 옆면 y ${y}`);
  }
  for (const [x, top] of B.top) near(top, 1.45, `어깨 위 x ${x}`);
  const neck = B.neck.find((r) => r[0] === 1.5);
  near(neck[1], -0.08, '목 앞면'); near(neck[2], 0.02, '목 뒷면');
  for (const [u, , top, bottom, front, back] of B.arm) {
    near(top, 1.45, `팔 위 u ${u}`); near(bottom, 1.35, `팔 아래 u ${u}`);
    near(front, -0.1, `팔 앞 u ${u}`); near(back, 0, `팔 뒤 u ${u}`);
  }
  for (const [y, inner, outer, front, back] of B.leg.filter((r) => r[0] <= 0.5)) {
    near(inner, 0.05, `다리 안 y ${y}`); near(outer, 0.18, `다리 밖 y ${y}`);
    near(front, -0.12, `다리 앞 y ${y}`); near(back, 0.03, `다리 뒤 y ${y}`);
  }
  assert.deepEqual(B.joints.WristR, [0.7, 1.4, -0.05]);
});

test('뼈 → 옮기는 법: 머리는 옮기지 않고 목·팔·다리·몸통을 가른다', () => {
  assert.equal(fitModeOf('Head'), null);
  assert.equal(fitModeOf(null), null);
  assert.equal(fitModeOf('Neck'), 'neck');
  for (const b of ['UpperArmL', 'LowerArmR', 'WristL']) assert.equal(fitModeOf(b), 'arm', b);
  for (const b of ['UpperLegR', 'LowerLegL', 'FootR']) assert.equal(fitModeOf(b), 'leg', b);
  for (const b of ['Chest', 'Torso', 'Hips']) assert.equal(fitModeOf(b), 'torso', b);
});

test('기준 몸에 맞추면 장비가 제자리다(모든 옮기는 법, 팔 장비 통째 옮기기 포함)', () => {
  for (const [mode, R] of Object.entries(RANGES)) {
    for (const [x, y, z] of grid(R)) {
      const p = refitPoint(FIT_REF, mode, x, y, z);
      assert.ok(Math.hypot(p[0] - x, p[1] - y, p[2] - z) < 1e-9, `${mode} ${x},${y},${z} → ${p}`);
    }
  }
  const m = boxMesh(0.25, 1.39, -0.05, 0.1, 0.13, 0.13);
  const { pos } = refitPositions(FIT_REF, 'arm', m.pos, m.nor);
  for (let i = 0; i < pos.length; i++) assert.ok(Math.abs(pos[i] - m.pos[i]) < 1e-6);
  // 몸 표나 옮기는 법이 없으면 받은 배열을 그대로 돌려준다
  assert.equal(refitPositions(null, 'torso', m.pos, m.nor).pos, m.pos);
  assert.equal(refitPositions(WIDE, null, m.pos, m.nor).pos, m.pos);
});

test('다른 몸에 맞춰도 접히지 않는다(옮김의 야코비안 행렬식이 늘 양수)', () => {
  const h = 0.002;
  for (const [mode, R] of Object.entries(RANGES)) {
    for (const [x, y, z] of grid(R, 9)) {
      const f = (a, b, c) => refitPoint(WIDE, mode, a, b, c);
      const d = (u, v) => u.map((q, k) => q - v[k]);
      const c0 = d(f(x + h, y, z), f(x - h, y, z)), c1 = d(f(x, y + h, z), f(x, y - h, z)), c2 = d(f(x, y, z + h), f(x, y, z - h));
      const det = c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) - c1[0] * (c0[1] * c2[2] - c0[2] * c2[1]) + c2[0] * (c0[1] * c1[2] - c0[2] * c1[1]);
      assert.ok(det > 0, `${mode} ${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}: ${det}`);
    }
  }
});

test('옮긴 상자도 면 방향(감는 순서)과 법선이 맞는다', () => {
  const cases = [
    ['torso', boxMesh(0, 1.25, -0.2, 0.27, 0.3, 0.044)], ['torso', boxMesh(0.16, 1.4, -0.05, 0.12, 0.1, 0.2)],
    ['arm', boxMesh(0.25, 1.39, -0.05, 0.16, 0.06, 0.16)], ['arm', boxMesh(0.43, 1.37, -0.07, 0.13, 0.14, 0.14)],
    ['leg', boxMesh(0.17, 0.78, -0.05, 0.05, 0.13, 0.1)], ['neck', boxMesh(0, 1.47, -0.03, 0.15, 0.05, 0.15)]
  ];
  for (const [mode, m] of cases) {
    const { pos, nor } = refitPositions(WIDE, mode, m.pos, m.nor);
    for (let t = 0; t < m.idx.length; t += 3) {
      const [a, b, c] = [m.idx[t] * 3, m.idx[t + 1] * 3, m.idx[t + 2] * 3];
      const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
      const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const n = [nor[a] + nor[b] + nor[c], nor[a + 1] + nor[b + 1] + nor[c + 1], nor[a + 2] + nor[b + 2] + nor[c + 2]];
      assert.ok(g[0] * n[0] + g[1] * n[1] + g[2] * n[2] > 0, `${mode} 삼각형 ${t / 3}`);
    }
    for (let i = 0; i < nor.length; i += 3) assert.ok(Math.abs(Math.hypot(nor[i], nor[i + 1], nor[i + 2]) - 1) < 1e-5, '법선 길이 1');
  }
});

test('살 밖으로 띄운 거리는 그대로 남고, 살 안쪽은 새 몸 단면에 비례한다', () => {
  for (const y of [1.0, 1.2, 1.28]) {
    const r = FIT_REF.torso.find((row) => Math.abs(row[0] - y) < 1e-9), n = WIDE.torso.find((row) => Math.abs(row[0] - y) < 1e-9);
    // 앞면 1.2 cm 밖(조끼 표식) → 새 앞면 1.2 cm 밖, 등 2 cm 밖 → 새 등 2 cm 밖
    assert.ok(Math.abs(refitPoint(WIDE, 'torso', 0, y, r[1] - 0.012)[2] - (n[1] - 0.012)) < 1e-9);
    assert.ok(Math.abs(refitPoint(WIDE, 'torso', 0, y, r[2] + 0.02)[2] - (n[2] + 0.02)) < 1e-9);
    // 앞뒤 가운데는 가운데로
    assert.ok(Math.abs(refitPoint(WIDE, 'torso', 0, y, (r[1] + r[2]) / 2)[2] - (n[1] + n[2]) / 2) < 1e-9);
  }
  // 다리: 바깥 면 1 cm 밖 → 새 바깥 면 1 cm 밖
  const r = FIT_REF.leg[3], n = WIDE.leg[3];
  assert.ok(Math.abs(refitPoint(WIDE, 'leg', r[2] + 0.01, r[0], -0.05)[0] - (n[2] + 0.01)) < 1e-9);
});

test('팔 장비는 팔 길이 방향으로 늘지 않고 통째로 옮겨진다(가운데는 관절 사이 비례 자리)', () => {
  const span = (p) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return [lo, hi]; };
  for (const s of [1, -1]) {
    // 위팔 가운데 완장 폭 10 cm(기준 몸 위팔 0.146~0.321)
    const m = boxMesh(s * 0.25, 1.388, -0.05, 0.1, 0.14, 0.13);
    const { pos } = refitPositions(WIDE, 'arm', m.pos, m.nor);
    const [a0, a1] = span(m.pos), [b0, b1] = span(pos);
    assert.ok(Math.abs((b1 - b0) - (a1 - a0)) < 1e-6, `폭 ${b1 - b0} vs ${a1 - a0}`);
    const R = FIT_REF.joints, B = WIDE.joints;
    const k = (0.25 - R.UpperArmR[0]) / (R.LowerArmR[0] - R.UpperArmR[0]);
    const want = B.UpperArmR[0] + k * (B.LowerArmR[0] - B.UpperArmR[0]);
    assert.ok(Math.abs(Math.abs((b0 + b1) / 2) - want) < 1e-6, `가운데 ${(b0 + b1) / 2} vs ${s * want}`);
    assert.ok(Math.sign(b0 + b1) === s, '같은 쪽 팔');
  }
});
