/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 직접 만든 장비를 실제 몸 메시에 맞춘다(순수 계산, three.js 없음). 장비 좌표는 기준 몸(처음 장비를 만든 몸, 바인드 자세)에 맞춰 적어 두고,
 *          붙일 몸을 광선으로 재서(measureBody) 몸통·목·팔·다리 단면마다 기준 몸의 같은 자리로 옮긴다(refitPositions). 몸 메시를 바꿔도 장비가 따라 맞는다.
 */
/*
 *   measureBody(tris, joints) → 몸 단면 표(FIT_REF와 같은 꼴). tris = 삼각형 꼭짓점 좌표를 9개씩 이은 배열(아바타 공간),
 *                               joints = { UpperArmR, LowerArmR, WristR, UpperLegR, LowerLegR, FootR: [x, y, z] }
 *   FIT_REF                   → 기준 몸 단면 표(장비 좌표를 적은 몸을 이 파일의 measureBody로 잰 값)
 *   fitModeOf(bone)           → 'torso' | 'neck' | 'arm' | 'leg' | null(머리: 머리 겉면을 따로 재서 붙으니 옮기지 않는다)
 *   refitPoint(body, mode, x, y, z)       → [x, y, z]
 *   refitPositions(body, mode, pos, nor)  → { pos, nor } 새 배열(법선은 옮김의 야코비안으로 돌린다). body가 없으면 받은 배열 그대로
 *
 * 옮기는 법(모두 좌우 대칭, 단면마다 '살 안쪽은 비례, 바깥은 띄운 거리 그대로' → 장비 두께와 살과의 틈이 남는다):
 *   몸통: 높이별 좌우 배율(옆구리 폭 비, 어깨 높이부터는 어깨 관절 x 비), 앞뒤는 그 높이에서 가장 튀어나온 앞면·뒷면
 *         (가운데 ±12 cm, 어깨 높이부터는 목을 뺀 어깨 띠라 판이 휘지 않는다), 어깨 위는 어깨 꼭대기 높이 차만큼 올리고 내린다.
 *         어깨 밖(|x| 0.12~0.17 넘게, 가슴 높이 위)은 팔 옮김을 따른다(망토 자락처럼 팔 위로 나간 곳).
 *   팔: 어깨·팔꿈치·손목 관절 x를 잇는 꺾은선으로 x를, 그 자리 단면(위·아래·앞·뒤)으로 y·z를 옮긴다. 위팔 앞쪽 절반은 겨드랑이가 섞여 가운데 단면을 쓴다.
 *       팔 뼈에 붙는 묶음은 통째로 옮겨(가운데가 옮겨 갈 만큼) 팔 길이 방향으로는 늘이지 않는다(어깨 갑옷·완장·보호대의 폭이 그대로).
 *   다리: 높이별 단면(안·밖·앞·뒤, 사타구니 위는 안쪽 = 가운데 선). 목: 그 높이 목 가운데가 옮겨 간 만큼 앞뒤로 민다(목에 두른 천·세운 깃).
 */

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const r4 = (v) => Math.round(v * 10000) / 10000;

/* ---------------- 축을 따라가는 광선 ---------------- */

/**
 * 축에 나란한 광선(o에서 axis 축 방향 sign쪽으로)이 처음 닿는 표면의 그 축 좌표. maxT보다 멀거나 없으면 null.
 * 삼각형마다 나머지 두 축의 범위로 먼저 거르고 2차원 무게중심 좌표로 닿는 점을 찾는다.
 */
function hitAxis(T, o, axis, sign, maxT = 3) {
  const b = (axis + 1) % 3, c = (axis + 2) % 3, pb = o[b], pc = o[c];
  let best = Infinity;
  for (let t = 0; t + 8 < T.length; t += 9) {
    const b0 = T[t + b], b1 = T[t + 3 + b], b2 = T[t + 6 + b];
    if ((pb < b0 && pb < b1 && pb < b2) || (pb > b0 && pb > b1 && pb > b2)) continue;
    const c0 = T[t + c], c1 = T[t + 3 + c], c2 = T[t + 6 + c];
    if ((pc < c0 && pc < c1 && pc < c2) || (pc > c0 && pc > c1 && pc > c2)) continue;
    const d = (b1 - b0) * (c2 - c0) - (b2 - b0) * (c1 - c0);
    if (Math.abs(d) < 1e-14) continue;
    const u = ((pb - b0) * (c2 - c0) - (b2 - b0) * (pc - c0)) / d;
    const v = ((b1 - b0) * (pc - c0) - (pb - b0) * (c1 - c0)) / d;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const a0 = T[t + axis], h = a0 + u * (T[t + 3 + axis] - a0) + v * (T[t + 6 + axis] - a0);
    const dist = (h - o[axis]) * sign;
    if (dist > 1e-6 && dist < best && dist <= maxT) best = dist;
  }
  return best === Infinity ? null : o[axis] + best * sign;
}

/** 여러 출발점 중 가장 바깥(pick = Math.min 또는 Math.max) 값. 모두 빗나가면 null */
function envelope(T, origins, axis, sign, pick, maxT) {
  let out = null;
  for (const o of origins) {
    const h = hitAxis(T, o, axis, sign, maxT);
    if (h !== null) out = out === null ? h : pick(out, h);
  }
  return out;
}

/** 표의 빈 칸(null)을 위아래 가장 가까운 줄의 값으로 채운다 */
function fill(rows) {
  const n = rows.length, w = rows[0].length;
  for (let k = 1; k < w; k++) {
    for (let i = 0; i < n; i++) {
      if (rows[i][k] !== null) continue;
      for (let s = 1; s < n; s++) {
        const a = rows[i - s], b = rows[i + s];
        if (a && a[k] !== null) { rows[i][k] = a[k]; break; }
        if (b && b[k] !== null) { rows[i][k] = b[k]; break; }
      }
      if (rows[i][k] === null) rows[i][k] = 0;
    }
  }
  return rows.map((r) => Object.freeze(r.map(r4)));
}

/* ---------------- 몸 재기 ---------------- */

const TORSO_Y = Object.freeze(Array.from({ length: 22 }, (_, i) => r4(0.6 + i * 0.04)));   // 0.60 ~ 1.44(그 위 어깨 꼭대기는 광선이 스쳐 가니 1.44 줄을 그대로 쓴다)
const TOP_X = Object.freeze([0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.22, 0.24]);
const NECK_Y = Object.freeze([1.4, 1.44, 1.47, 1.5]);
const ARM_T = Object.freeze([0.5, 0.7, 0.9, 1.1, 1.3, 1.5, 1.7, 1.9]);   // 0~1 위팔(어깨→팔꿈치), 1~2 아래팔(팔꿈치→손목)
const LEG_Y = Object.freeze([0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.78, 0.86, 0.92]);
/** 몸통 옆면을 재는 가장 높은 곳(그 위는 T자로 뻗은 팔에 막힌다) */
const SIDE_TOP = 1.24;

/**
 * 몸 단면 표. tris = 몸(옷·신발·손)과 맨머리 살(목)의 삼각형, joints = 바인드 자세 관절 자리.
 * → { joints, torso: [[y, 앞면 z, 뒷면 z, 옆면 x], …], top: [[x, 어깨 꼭대기 y], …], neck: [[y, 앞면 z, 뒷면 z], …],
 *     arm: [[u, x, 위 y, 아래 y, 앞 z, 뒤 z], …], leg: [[y, 안 x, 밖 x, 앞 z, 뒤 z], …] }
 */
export function measureBody(tris, joints) {
  const T = tris, J = (n) => joints[n];
  const torso = TORSO_Y.map((y) => {
    const xs = y <= 1.4 ? [0, 0.04, 0.08, 0.12] : [0.08, 0.1, 0.12];
    const front = envelope(T, xs.map((x) => [x, y, -1]), 2, 1, Math.min);
    const back = envelope(T, xs.map((x) => [x, y, 1]), 2, -1, Math.max);
    const side = y <= SIDE_TOP + 1e-6 ? envelope(T, [-0.1, -0.05, 0].map((z) => [1, y, z]), 0, -1, Math.max) : null;
    return [y, front, back, side];
  });
  // 옆면은 잔주름이 많아 이웃 줄과 고르게 편다(높이마다 좌우 배율이 들쭉날쭉하지 않게)
  const raw = torso.map((r) => r[3]);
  for (let i = 0; i < torso.length; i++) {
    const a = raw[i - 1] ?? null, b = raw[i], c = raw[i + 1] ?? null;
    if (b === null) continue;
    torso[i][3] = a !== null && c !== null ? (a + 2 * b + c) / 4 : b;
  }
  const top = TOP_X.map((x) => [x, envelope(T, [-0.06, -0.02].map((z) => [x, 1.52, z]), 1, -1, Math.max, 0.3)]);
  const neck = NECK_Y.map((y) => [y, hitAxis(T, [0, y, -1], 2, 1), hitAxis(T, [0, y, 1], 2, -1)]);
  const sh = J('UpperArmR'), el = J('LowerArmR'), wr = J('WristR');
  const arm = ARM_T.map((u) => {
    const [a, b, t] = u < 1 ? [sh, el, u] : [el, wr, u - 1];
    const x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t), z = lerp(a[2], b[2], t);
    const zs = [z - 0.02, z, z + 0.02], ys = [y - 0.02, y, y + 0.02];
    return [u, x,
      envelope(T, zs.map((zz) => [x, y + 0.15, zz]), 1, -1, Math.max, 0.2), envelope(T, zs.map((zz) => [x, y - 0.15, zz]), 1, 1, Math.min, 0.2),
      envelope(T, ys.map((yy) => [x, yy, z - 0.15]), 2, 1, Math.min, 0.2), envelope(T, ys.map((yy) => [x, yy, z + 0.15]), 2, -1, Math.max, 0.2)];
  });
  const hip = J('UpperLegR'), knee = J('LowerLegR'), foot = J('FootR');
  const leg = LEG_Y.map((y) => {
    const [a, b] = y > knee[1] ? [knee, hip] : [foot, knee];
    const t = clamp((y - a[1]) / (b[1] - a[1]), 0, 1), cx = lerp(a[0], b[0], t), cz = lerp(a[2], b[2], t);
    const zs = [cz - 0.03, cz, cz + 0.03], xs = [cx - 0.03, cx, cx + 0.03];
    const inner = y < 0.82 ? envelope(T, zs.map((z) => [0, y, z]), 0, 1, Math.min, cx) : 0;
    return [y, inner === null ? 0 : inner, envelope(T, zs.map((z) => [cx + 0.25, y, z]), 0, -1, Math.max),
      envelope(T, xs.map((x) => [x, y, cz - 0.3]), 2, 1, Math.min), envelope(T, xs.map((x) => [x, y, cz + 0.3]), 2, -1, Math.max)];
  });
  const jt = {};
  for (const n of ['UpperArmR', 'LowerArmR', 'WristR', 'UpperLegR', 'LowerLegR', 'FootR']) jt[n] = Object.freeze(J(n).map(r4));
  return Object.freeze({
    joints: Object.freeze(jt), torso: Object.freeze(fill(torso)), top: Object.freeze(fill(top)), neck: Object.freeze(fill(neck)),
    arm: Object.freeze(fill(arm)), leg: Object.freeze(fill(leg))
  });
}

/* ---------------- 기준 몸 ----------------
 * 장비 좌표를 적은 몸(처음 들인 SWAT 몸 + 맨머리, 바인드 자세)을 위 measureBody로 잰 값. 장비 좌표를 새 몸 기준으로 다시 적으면 이 표도 다시 잰다.
 */
const deep = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deep); Object.freeze(o); } return o; };
export const FIT_REF = deep({
  joints: { UpperArmR: [0.1464, 1.3748, -0.0574], LowerArmR: [0.321, 1.3748, -0.0538], WristR: [0.5451, 1.3748, -0.0821], UpperLegR: [0.1158, 0.9256, -0.0433], LowerLegR: [0.1158, 0.5119, -0.0839], FootR: [0.1158, 0.0218, -0.0596] },
  torso: [
    [0.6, -0.154, 0.0265, 0.1703], [0.64, -0.1577, 0.0234, 0.1728], [0.68, -0.1575, 0.0253, 0.178], [0.72, -0.1589, 0.0282, 0.1803], [0.76, -0.1478, 0.0262, 0.176],
    [0.8, -0.145, 0.0289, 0.1655], [0.84, -0.1368, 0.0385, 0.1559], [0.88, -0.1439, 0.057, 0.1491], [0.92, -0.1561, 0.0597, 0.1416], [0.96, -0.1591, 0.0536, 0.1367],
    [1, -0.1631, 0.0441, 0.1342], [1.04, -0.1784, 0.0506, 0.1309], [1.08, -0.1715, 0.033, 0.1297], [1.12, -0.1692, 0.0323, 0.1266], [1.16, -0.1685, 0.0323, 0.1208],
    [1.2, -0.1708, 0.0352, 0.1206], [1.24, -0.1743, 0.0382, 0.1244], [1.28, -0.1811, 0.0455, 0.1244], [1.32, -0.1759, 0.053, 0.1244], [1.36, -0.1674, 0.0572, 0.1244],
    [1.4, -0.151, 0.0554, 0.1244], [1.44, -0.1117, 0.0292, 0.1244]
  ],
  top: [[0.08, 1.4759], [0.1, 1.4801], [0.12, 1.472], [0.14, 1.4557], [0.16, 1.4525], [0.18, 1.4425], [0.2, 1.4387], [0.22, 1.4414], [0.24, 1.4346]],
  neck: [[1.4, -0.1491, 0.0554], [1.44, -0.1126, 0.0454], [1.47, -0.0878, 0.0339], [1.5, -0.0832, 0.0313]],
  arm: [
    [0.5, 0.2337, 1.4389, 1.3331, -0.0999, -0.0015], [0.7, 0.2687, 1.4325, 1.3362, -0.0979, -0.0043], [0.9, 0.3036, 1.4298, 1.3335, -0.0984, -0.0055],
    [1.1, 0.3434, 1.4253, 1.3291, -0.099, -0.0056], [1.3, 0.3883, 1.426, 1.3222, -0.1054, -0.0006], [1.5, 0.4331, 1.4321, 1.3077, -0.1212, -0.0024],
    [1.7, 0.4779, 1.4228, 1.3198, -0.1208, -0.0157], [1.9, 0.5227, 1.4219, 1.3248, -0.1283, -0.0221]
  ],
  leg: [
    [0.12, 0.0802, 0.1573, -0.0999, -0.0071], [0.2, 0.0809, 0.1574, -0.0893, -0.0091], [0.3, 0.0599, 0.1761, -0.1185, 0.0172], [0.4, 0.0493, 0.1904, -0.1226, 0.0235],
    [0.5, 0.0373, 0.1792, -0.1542, 0.0246], [0.6, 0.0316, 0.1706, -0.1537, 0.0262], [0.7, 0.0236, 0.1804, -0.1611, 0.0294], [0.78, 0.0155, 0.1783, -0.1433, 0.0293],
    [0.86, 0, 0.1524, -0.1325, 0.037], [0.92, 0, 0.1414, -0.1375, 0.0474]
  ]
});

/* ---------------- 옮기기 ---------------- */

/** 표 [[열쇠, 값…], …](열쇠 오름차순)에서 열쇠 k의 줄(사이는 곧게 잇고, 밖은 끝 줄) */
function rowAt(rows, k) {
  if (k <= rows[0][0]) return rows[0];
  const n = rows.length;
  if (k >= rows[n - 1][0]) return rows[n - 1];
  let i = 1;
  while (rows[i][0] < k) i++;
  const a = rows[i - 1], b = rows[i], t = (k - a[0]) / (b[0] - a[0]);
  return a.map((v, j) => v + (b[j] - v) * t);
}

/** 구간 [a0, a1] 안은 비례로 [b0, b1]에, 밖은 가까운 끝에서 떨어진 거리 그대로 */
function span(v, a0, a1, b0, b1) {
  if (v <= a0) return b0 + (v - a0);
  if (v >= a1) return b1 + (v - a1);
  return b0 + ((v - a0) * (b1 - b0)) / (a1 - a0);
}

/** 꺾은선(기준 마디 ka → 새 마디 kb). 마지막 마디 밖은 기울기 1 */
function knots(v, ka, kb) {
  for (let i = 1; i < ka.length; i++) if (v <= ka[i]) return kb[i - 1] + ((v - ka[i - 1]) * (kb[i] - kb[i - 1])) / (ka[i] - ka[i - 1]);
  return kb[kb.length - 1] + (v - ka[ka.length - 1]);
}

/** 몸통 높이별 좌우 배율: 옆구리 폭 비(어깨 높이 위로는 어깨 관절 x 비로 넘어간다) */
function sideScale(R, B, y) {
  const S = B.joints.UpperArmR[0] / R.joints.UpperArmR[0];
  const k = smooth(SIDE_TOP, 1.36, y);
  const yy = Math.min(y, SIDE_TOP);
  return lerp(rowAt(B.torso, yy)[3] / rowAt(R.torso, yy)[3], S, k);
}

function armMap(R, B, x, y, z) {
  const s = x < 0 ? -1 : 1, ax = Math.abs(x);
  const ka = [0, R.joints.UpperArmR[0], R.joints.LowerArmR[0], R.joints.WristR[0]];
  const kb = [0, B.joints.UpperArmR[0], B.joints.LowerArmR[0], B.joints.WristR[0]];
  const u = ax < ka[2] ? (ax - ka[1]) / (ka[2] - ka[1]) : 1 + (ax - ka[2]) / (ka[3] - ka[2]);
  const r = rowAt(R.arm, u), n = rowAt(B.arm, u);
  return [s * knots(ax, ka, kb), span(y, r[3], r[2], n[3], n[2]), span(z, r[4], r[5], n[4], n[5])];
}

function torsoMap(R, B, x, y, z) {
  const ax = Math.abs(x), sx = sideScale(R, B, y);
  const r = rowAt(R.torso, y), n = rowAt(B.torso, y);
  const w = smooth(1.36, 1.44, y) * smooth(0.04, 0.08, ax);
  const dy = w > 0 ? w * (rowAt(B.top, ax * sx)[1] - rowAt(R.top, ax)[1]) : 0;
  const out = [x * sx, y + dy, span(z, r[1], r[2], n[1], n[2])];
  const wa = smooth(0.12, 0.17, ax) * smooth(1.22, 1.3, y);
  if (wa > 0) {
    const a = armMap(R, B, x, y, z);
    for (let k = 0; k < 3; k++) out[k] = lerp(out[k], a[k], wa);
  }
  return out;
}

function legMap(R, B, x, y, z) {
  const s = x < 0 ? -1 : 1, ax = Math.abs(x);
  const r = rowAt(R.leg, y), n = rowAt(B.leg, y);
  return [s * span(ax, r[1], r[2], n[1], n[2]), y, span(z, r[3], r[4], n[3], n[4])];
}

function neckMap(R, B, x, y, z) {
  const r = rowAt(R.neck, y), n = rowAt(B.neck, y);
  return [x, y, z + (n[1] + n[2]) / 2 - (r[1] + r[2]) / 2];
}

/** 팔 장비도 몸통 옮김을 쓴다: 어깨 밖은 팔 옮김을 따르고, 어깨 안쪽(어깨 갑옷의 목 쪽 끝 등)은 몸통·어깨 꼭대기를 따라 몸통 장비와 어긋나지 않는다 */
const MAPS = { torso: torsoMap, arm: torsoMap, leg: legMap, neck: neckMap };

/** 장비가 붙는 뼈 → 옮기는 법 */
export function fitModeOf(bone) {
  if (!bone || bone === 'Head') return null;
  if (bone === 'Neck') return 'neck';
  if (/Arm|Wrist|Hand|Shoulder|Finger|Thumb/.test(bone)) return 'arm';
  if (/Leg|Foot|Toe/.test(bone)) return 'leg';
  return 'torso';
}

/** 기준 몸 좌표의 점 하나를 몸 body에 맞춘 자리. mode = fitModeOf 값(없으면 그대로) */
export function refitPoint(body, mode, x, y, z, ref = FIT_REF) {
  const f = MAPS[mode];
  return f && body && ref ? f(ref, body, x, y, z) : [x, y, z];
}

/**
 * 팔 장비는 팔 길이 방향(x)으로 늘이지 않는다. 새 몸은 팔이 기준 몸보다 길어(위팔 1.5배) 비례로 옮기면 어깨 갑옷·완장·팔 보호대가 길게 늘어난다.
 * 그래서 묶음 하나를 통째로(가운데 |x| = anchor가 옮겨 갈 만큼) x로 밀고, 위아래·앞뒤만 그 자리 팔 단면에 맞춘다.
 */
function rigidAlongArm(f, anchor) {
  return (R, B, x, y, z) => {
    const p = f(R, B, x, y, z), s = x < 0 ? -1 : 1, a = f(R, B, s * anchor, y, z);
    p[0] = x + (a[0] - s * anchor);
    return p;
  };
}

/**
 * 위치(3칸씩)·법선 배열을 몸 body에 맞춘 새 배열. 법선은 옮김의 야코비안(중앙 차분)의 여인수 행렬로 돌려 면이 휘어도 빛이 맞는다.
 * mode가 없거나 몸이 없으면 받은 배열 그대로 돌려준다. 'arm'은 배열 전체를 한 덩어리로 보고 팔 길이 방향으로는 늘이지 않는다(rigidAlongArm).
 */
export function refitPositions(body, mode, pos, nor = null, ref = FIT_REF) {
  let f = MAPS[mode];
  if (!f || !body || !ref) return { pos, nor };
  const n = pos.length / 3, P = new Float32Array(pos.length), N = nor ? new Float32Array(nor.length) : null, h = 0.002;
  if (mode === 'arm' && n) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const ax = Math.abs(pos[i * 3]); if (ax < lo) lo = ax; if (ax > hi) hi = ax; }
    f = rigidAlongArm(f, (lo + hi) / 2);
  }
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const p = f(ref, body, x, y, z);
    P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2];
    if (!N) continue;
    const ax = f(ref, body, x + h, y, z), bx = f(ref, body, x - h, y, z);
    const ay = f(ref, body, x, y + h, z), by = f(ref, body, x, y - h, z);
    const az = f(ref, body, x, y, z + h), bz = f(ref, body, x, y, z - h);
    // 야코비안 열: dx, dy, dz 방향으로 옮긴 차이
    const c0 = [ax[0] - bx[0], ax[1] - bx[1], ax[2] - bx[2]], c1 = [ay[0] - by[0], ay[1] - by[1], ay[2] - by[2]], c2 = [az[0] - bz[0], az[1] - bz[1], az[2] - bz[2]];
    // 여인수 행렬(= det·J^-T)의 열은 다른 두 열의 외적
    const k0 = [c1[1] * c2[2] - c1[2] * c2[1], c1[2] * c2[0] - c1[0] * c2[2], c1[0] * c2[1] - c1[1] * c2[0]];
    const k1 = [c2[1] * c0[2] - c2[2] * c0[1], c2[2] * c0[0] - c2[0] * c0[2], c2[0] * c0[1] - c2[1] * c0[0]];
    const k2 = [c0[1] * c1[2] - c0[2] * c1[1], c0[2] * c1[0] - c0[0] * c1[2], c0[0] * c1[1] - c0[1] * c1[0]];
    const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
    let qx = k0[0] * nx + k1[0] * ny + k2[0] * nz, qy = k0[1] * nx + k1[1] * ny + k2[1] * nz, qz = k0[2] * nx + k1[2] * ny + k2[2] * nz;
    const det = c0[0] * k0[0] + c0[1] * k0[1] + c0[2] * k0[2];
    const L = Math.hypot(qx, qy, qz) * (det < 0 ? -1 : 1);
    if (Math.abs(L) > 1e-12) { qx /= L; qy /= L; qz /= L; } else { qx = nx; qy = ny; qz = nz; }
    N[i * 3] = qx; N[i * 3 + 1] = qy; N[i * 3 + 2] = qz;
  }
  return { pos: P, nor: N };
}
