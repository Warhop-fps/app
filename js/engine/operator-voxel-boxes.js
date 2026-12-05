/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드 대원 모양(순수 데이터). 모든 대원이 SKALA 시절(2026-11-21 이전)의 옛 기본 캐릭터(보병) 하나로 그려진다:
 *          상자로 만든 몸, 팀 색 전투복(블루 남색 / 레드 빨강), 전술 헬멧, 방탄 조끼와 탄창 주머니, 밝은 팀 색 표식, 장갑·군화, 코와 눈만 있는 맨얼굴.
 *          부품은 대원 뼈대(62관절)의 뼈 하나에 통째로 붙여 걷기·조준·이모트를 그대로 쓴다. three.js에 의존하지 않아 node 시험에서 바로 잰다.
 */
/*
 *   voxelBoxes(id, joints)                 → [{ bone, p, n, i, col, fx, tm, min, max }]   (바인드 자세 부품 목록, p·n = [x, y, z] 목록, i = 삼각형 색인)
 *   voxelArrays(id, joints, boneIndex)     → { position, normal, color, fx, tm, skinIndex, skinWeight, index, parts, triangles, list, teamColors }
 *   voxelTeamColors(arrays, team)          → 그 팀 색으로 칠한 color 배열(선형 RGB). team = 'owner' | 'charterer' | 'neutral'
 *   voxelKeyOf(id)                         → 모든 대원이 같은 몸이라 늘 VOXEL_KEY(기본 대원)
 *
 * 옛 모양(engine/avatars.js, f0befd4 이전)은 부품을 네 틀에서 만들었다. 그 수치를 그대로 옮기고, 틀마다 바인드 공간(아바타 공간·발바닥 원점·정면 -Z·T자세)으로 놓는다.
 *   머리 틀: 목 피벗(1.50 m) 기준, 위로 +Y. 머리 상자 0.22×0.25×0.24, 가운데 1.62 m = 히트박스 머리 구 중심.
 *   몸통 틀: 엉덩이 피벗(0.95 m) 기준. 몸통 0.5×0.56×0.3. 뼈 경계(배 1.015 m, 가슴 1.19 m)에서 상자를 잘라 골반·배·가슴 뼈에 나눠 붙인다.
 *            대원 뼈대의 어깨(0.188 m)가 옛 어깨(0.31 m)보다 안쪽이라 몸통 틀은 가로만 TORSO_KX배로 줄인다(팔을 내렸을 때 몸통에 덜 묻힌다).
 *   팔: T자세로 눕힌 위팔·아래팔·장갑 상자를 위팔·아래팔·손목 뼈에 붙인다(옛 굵기 0.13·0.12).
 *   다리: 허벅지·정강이·군화 상자를 엉덩이 0.926 → 무릎 0.512 → 군화 0.13 m 뼈 길이에 맞춘다(옛 굵기 0.17×0.2, 군화 0.28 m).
 * 색: 고정 색은 sRGB hex. 팀 색 칸은 표시(SUIT·ACCENT)로 두고 팀마다 따로 칠한다. 배열의 color는 선형 RGB다(three.js Color와 같은 변환).
 * tm(팀 칸): 0 = 고정 색, 1 = 밝은 팀 색(헬멧 줄·가슴 표식), 2 = 전투복(팀 색). 팀을 바꿀 때 이 칸만 다시 칠한다.
 */

/** 표면 종류(engine/operator-prims.js FX와 같은 값. 그 파일은 three.js를 불러서 여기서 다시 적는다. 시험이 둘을 대조한다) */
export const VOXEL_FX = Object.freeze({ PLAIN: 0, CLOTH: 1, GLOSS: 2, GLOW: 3, SKIN: 4, HAIR: 5, METAL: 6, WEAVE: 7 });
/** 팀 칸 */
export const VOXEL_TM = Object.freeze({ NONE: 0, MARK: 1, UNIFORM: 2 });
/** 옛 맨얼굴 머리 상자: 크기 [가로, 높이, 깊이](m)와 가운데(아바타 공간). AI 안경이 이 앞면에 붙는다 */
export const VOXEL_HEAD = Object.freeze({ size: Object.freeze([0.22, 0.25, 0.24]), center: Object.freeze([0, 1.62, -0.055]) });
/** 대원 한 명의 삼각형 상한 */
export const VOXEL_TRIANGLE_BUDGET = 1500;
/** 팀 색 칸을 찍을 때 쓰는 중립 색(dev/operator-paint.html 기준 사진과 같은 값). 그림 도구가 팀 색을 무늬에 그려 넣지 않게 한다 */
export const VOXEL_NEUTRAL = Object.freeze({ 1: 0x77705e, 2: 0x5b6064 });
/** 옛 팀 색(SKALA 시절 core/consts.js TEAMS): 전투복 color와 표식 light */
export const VOXEL_TEAM = Object.freeze({
  owner: Object.freeze({ suit: 0x22407a, accent: 0x5b82d6 }),
  charterer: Object.freeze({ suit: 0xc8323c, accent: 0xff7b84 })
});
/** 좀비 모드 몸을 묶는 열쇠(모든 대원이 이 하나를 같이 쓴다) */
export const VOXEL_KEY = 'av_trooper';
const { PLAIN, SKIN: SKIN_FX } = VOXEL_FX;
const TAU = Math.PI * 2;
const hexOf = (s) => (typeof s === 'number' ? s : parseInt(String(s).replace('#', ''), 16));
const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
/** sRGB hex → 선형 [r, g, b] */
export function linearOf(hex) {
  const h = hexOf(hex);
  return [toLinear(((h >> 16) & 255) / 255), toLinear(((h >> 8) & 255) / 255), toLinear((h & 255) / 255)];
}

/* ---------------- 팀 색 표시 ---------------- */

const SUIT = Object.freeze({ slot: 'suit' });
const ACCENT = Object.freeze({ slot: 'accent' });
const tmOf = (col) => (typeof col === 'number' ? 0 : col.slot === 'accent' ? 1 : 2);

/** 팔레트(팀) → 그 색 표시의 선형 RGB */
function resolve(col, pal) {
  if (typeof col === 'number') return linearOf(col);
  return linearOf(col.slot === 'suit' ? pal.suit : pal.accent);
}
const PALETTES = {
  owner: VOXEL_TEAM.owner,
  charterer: VOXEL_TEAM.charterer,
  neutral: { suit: VOXEL_NEUTRAL[2], accent: VOXEL_NEUTRAL[1] }
};

/* ---------------- 저폴리 부품(상자와, three.js SphereGeometry와 같은 매개변수의 헬멧 껍질) ----------------
 * 부품 = { p: [[x,y,z]…], n: [[x,y,z]…], i: [삼각형 색인…], col, aabb }. aabb는 상자에만 있다(몸통을 뼈 경계에서 자를 때 쓴다).
 */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 면마다 [법선 축, 부호]. 면 하나 = 정점 넷(면마다 따로라 모서리가 각지게 빛난다) + 삼각형 둘 */
const FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
function boxMesh(lo, hi, col) {
  const p = [], n = [], i = [];
  for (const [axis, sign] of FACES) {
    // 면의 두 축 u·v는 u × v = 법선이 되게 고른다(바깥에서 볼 때 반시계)
    const nn = [0, 0, 0]; nn[axis] = sign;
    const vv = axis === 1 ? [0, 0, -sign] : [0, 1, 0];
    const uu = cross(vv, nn);
    const o = p.length;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const q = [0, 0, 0];
      for (let d = 0; d < 3; d++) {
        const s = d === axis ? sign : uu[d] * su + vv[d] * sv;
        q[d] = s > 0 ? hi[d] : lo[d];
      }
      p.push(q); n.push(nn.slice());
    }
    i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return { p, n, i, col, aabb: [lo.slice(), hi.slice()] };
}
/** 가운데 (x, y, z)에 놓은 상자 w×h×d */
function box(w, h, d, x, y, z, col) {
  return boxMesh([x - w / 2, y - h / 2, z - d / 2], [x + w / 2, y + h / 2, z + d / 2], col);
}
/** 삼각형 감는 방향을 정점 법선에 맞추고, 넓이가 없는 삼각형(극점)은 버린다 */
function orient(m) {
  const out = [];
  for (let t = 0; t < m.i.length; t += 3) {
    let [a, b, c] = [m.i[t], m.i[t + 1], m.i[t + 2]];
    const cr = cross(sub(m.p[b], m.p[a]), sub(m.p[c], m.p[a]));
    if (Math.hypot(cr[0], cr[1], cr[2]) < 1e-10) continue;
    const nn = [0, 1, 2].map((d) => m.n[a][d] + m.n[b][d] + m.n[c][d]);
    if (dot(cr, nn) < 0) [b, c] = [c, b];
    out.push(a, b, c);
  }
  m.i = out;
  return m;
}
/** three.js SphereGeometry(r, ws, hs, φ0, φl, θ0, θl) (φ: 0 = 왼쪽 -X, π/2 = 뒤, π = 오른쪽, 3π/2 = 앞 / θ: 0 = 꼭대기) */
function sphereMesh(r, ws, hs, p0, pl, t0, tl, col) {
  const p = [], n = [], i = [], grid = [];
  for (let iy = 0; iy <= hs; iy++) {
    const th = t0 + (iy / hs) * tl, row = [];
    for (let ix = 0; ix <= ws; ix++) {
      const ph = p0 + (ix / ws) * pl;
      const q = [-r * Math.cos(ph) * Math.sin(th), r * Math.cos(th), r * Math.sin(ph) * Math.sin(th)];
      row.push(p.length); p.push(q); n.push(unit(q));
    }
    grid.push(row);
  }
  for (let iy = 0; iy < hs; iy++) for (let ix = 0; ix < ws; ix++) {
    const a = grid[iy][ix + 1], b = grid[iy][ix], c = grid[iy + 1][ix], d = grid[iy + 1][ix + 1];
    i.push(a, b, d, b, c, d);
  }
  return orient({ p, n, i, col, aabb: null });
}
const translate = (g, x, y, z) => {
  g.p = g.p.map((v) => [v[0] + x, v[1] + y, v[2] + z]);
  if (g.aabb) g.aabb = g.aabb.map((v) => [v[0] + x, v[1] + y, v[2] + z]);
  return g;
};
const scale = (g, sx, sy, sz) => {
  g.p = g.p.map((v) => [v[0] * sx, v[1] * sy, v[2] * sz]);
  g.n = g.n.map((v) => unit([v[0] / sx, v[1] / sy, v[2] / sz]));
  if (g.aabb) g.aabb = g.aabb.map((v) => [v[0] * sx, v[1] * sy, v[2] * sz]);
  return g;
};
/** 구의 일부를 늘리고 옮긴다(옛 헬멧) */
const shell = (r, ws, hs, p0, pl, t0, tl, sx, sy, sz, x, y, z, col) => translate(scale(sphereMesh(r, ws, hs, p0, pl, t0, tl, col), sx, sy, sz), x, y, z);

/* ---------------- 옛 기본 캐릭터(보병) 부품(engine/avatars.js STYLES.av_trooper, f0befd4 이전의 수치 그대로) ----------------
 * c: { suit(팀 전투복), accent(밝은 팀 색), glove, boot, neck }
 */
const SKIN = 0xd9a77e, NOSE = 0xc28f6a, BOOT = 0x2b2622, GLOVE = 0x3a3a36, TAPE = 0x33363a, BELT = 0x25211d, EYES = 0x1c1a18;
const HELMET = 0x3c4038, HELMET_DK = 0x24262a, VEST = 0x2f322e, POUCH = 0x3b3e38;
/** 색 → 표면 종류: 살은 살, 나머지는 옛 모양처럼 무늬 없는 면 */
const FX_OF = new Map([[SKIN, SKIN_FX], [NOSE, SKIN_FX]]);

/** 맨얼굴 머리(코·눈 둘) */
function face() {
  return [
    box(0.22, 0.25, 0.24, 0, 0.12, 0, SKIN),                 // 머리(가운데 1.62 m = 히트박스 머리 구 중심)
    box(0.05, 0.04, 0.03, 0, 0.07, -0.13, NOSE),             // 코
    box(0.04, 0.018, 0.012, -0.05, 0.125, -0.122, EYES),     // 눈
    box(0.04, 0.018, 0.012, 0.05, 0.125, -0.122, EYES)
  ];
}
/** 옛 기본 캐릭터: 전술 헬멧 + 방탄 조끼 */
const TROOPER = {
  head: (c) => [
    ...face(),
    shell(0.15, 14, 8, 0, TAU, 0, Math.PI * 0.56, 1, 0.84, 1.1, 0, 0.175, 0.006, HELMET),   // 헬멧(무채색)
    box(0.022, 0.05, 0.17, 0.149, 0.145, 0.006, HELMET_DK),     // 옆 레일
    box(0.022, 0.05, 0.17, -0.149, 0.145, 0.006, HELMET_DK),
    box(0.012, 0.022, 0.1, 0.161, 0.145, 0.006, c.accent),      // 팀 색 줄
    box(0.012, 0.022, 0.1, -0.161, 0.145, 0.006, c.accent),
    box(0.09, 0.045, 0.024, 0, 0.222, -0.158, HELMET_DK),       // 앞쪽 장착대
    box(0.2, 0.014, 0.012, 0, 0.012, -0.112, HELMET_DK)         // 턱끈
  ],
  torso: (c) => [
    box(0.42, 0.36, 0.33, 0, 0.31, 0, VEST),                    // 방탄 조끼
    box(0.11, 0.11, 0.03, -0.12, 0.2, -0.17, POUCH),            // 탄창 주머니
    box(0.11, 0.11, 0.03, 0.12, 0.2, -0.17, POUCH),
    box(0.1, 0.06, 0.02, -0.11, 0.42, -0.17, c.accent),         // 가슴 팀 표식
    box(0.16, 0.16, 0.06, 0.12, 0.08, 0.18, 0x3b3b3b)           // 허리 주머니(뒤)
  ]
};

/** 팀 칸은 표시로 남긴 색 묶음 */
const COLORS = Object.freeze({ suit: SUIT, accent: ACCENT, glove: GLOVE, boot: BOOT, neck: SKIN });

/* ---------------- 옛 틀 → 대원 뼈대 ---------------- */

/** 몸통 가로 배율(대원 뼈대 어깨가 옛 어깨보다 안쪽이다) */
const TORSO_KX = 0.88;
/** 몸통·머리의 앞뒤 가운데(아바타 공간 z) */
const BODY_Z = -0.055;
/** 몸통 뼈 경계(아래부터 골반 | 배 | 가슴). 잘린 상자끼리 이음매가 벌어지지 않게 OVERLAP만큼 겹친다 */
const TORSO_CUTS = [1.015, 1.19], TORSO_BONES = ['Hips', 'Torso', 'Chest'], OVERLAP = 0.008;
/** 팔 상자 가운데를 뼈 선보다 조금 위로: 팔을 내리면 바깥으로 나와 몸통에 덜 묻힌다 */
const ARM_LIFT = 0.035;

const boundsOf = (g) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of g.p) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], v[d]); hi[d] = Math.max(hi[d], v[d]); }
  return [lo, hi];
};
const centerOf = (g) => { const [lo, hi] = boundsOf(g); return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; };

/** 부품을 목록에 넣는다(색 → 표면 종류·팀 칸) */
function push(list, bone, g) {
  const [min, max] = boundsOf(g);
  const fx = typeof g.col === 'number' ? FX_OF.get(g.col) ?? PLAIN : PLAIN;
  list.push({ bone, p: g.p, n: g.n, i: g.i, col: g.col, fx, tm: tmOf(g.col), min, max });
}

/** 몸통 틀(엉덩이 피벗 0.95 m) 부품 → 골반·배·가슴. 돌리지 않은 상자는 뼈 경계에서 자르고, 나머지는 가운데 높이로 뼈를 고른다 */
function placeTorso(list, g) {
  scale(g, TORSO_KX, 1, 1);
  translate(g, 0, 0.95, BODY_Z);
  if (g.aabb) {
    const [lo, hi] = g.aabb;
    const edges = [-Infinity, ...TORSO_CUTS, Infinity];
    for (let k = 0; k < TORSO_BONES.length; k++) {
      const y0 = Math.max(lo[1], edges[k] - OVERLAP), y1 = Math.min(hi[1], edges[k + 1] + OVERLAP);
      if (y1 - y0 <= 1e-6) continue;
      // 경계에 겨우 걸친(겹침 폭만큼) 조각은 만들지 않는다
      if (y1 - y0 <= OVERLAP * 1.01 && (lo[1] < edges[k] || hi[1] > edges[k + 1])) continue;
      const a = lo.slice(), b = hi.slice(); a[1] = y0; b[1] = y1;
      push(list, TORSO_BONES[k], boxMesh(a, b, g.col));
    }
    return;
  }
  const y = centerOf(g)[1];
  push(list, y < TORSO_CUTS[0] ? 'Hips' : y < TORSO_CUTS[1] ? 'Torso' : 'Chest', g);
}

/** 머리 틀(목 피벗 1.50 m) 부품 → 머리 뼈 */
function placeHead(list, g) { push(list, 'Head', translate(g, 0, 1.5, BODY_Z)); }

/** 옛 기본 캐릭터의 몸(몸통·목·팔·다리)과 헬멧·조끼를 대원 뼈대에 놓는다 */
function buildTrooper(J) {
  const c = COLORS, st = TROOPER;
  const list = [];
  // 몸통 0.95~1.51 m, 벨트, 목(목 뼈), 조끼·탄창 주머니·가슴 표식
  placeTorso(list, box(0.5, 0.56, 0.3, 0, 0.27, 0, c.suit));
  placeTorso(list, box(0.52, 0.07, 0.32, 0, 0.02, 0, BELT));
  push(list, 'Neck', translate(box(0.13, 0.06, 0.14, 0, 0.58, 0, c.neck), 0, 0.95, BODY_Z));
  for (const g of st.torso(c)) placeTorso(list, g);
  for (const g of st.head(c)) placeHead(list, g);
  for (const s of [1, -1]) {
    const side = s > 0 ? 'R' : 'L';
    // 팔: 위팔·아래팔(전투복), 팔꿈치 아래 테이프, 장갑(손목 뼈)
    const sh = Math.abs(J['UpperArm' + side][0]), el = Math.abs(J['LowerArm' + side][0]), wr = Math.abs(J['Wrist' + side][0]);
    const armY = J['UpperArm' + side][1] + ARM_LIFT, armZ = J['UpperArm' + side][2];
    const along = (x0, x1, h, d, col) => (s > 0 ? boxMesh([x0, armY - h / 2, armZ - d / 2], [x1, armY + h / 2, armZ + d / 2], col) : boxMesh([-x1, armY - h / 2, armZ - d / 2], [-x0, armY + h / 2, armZ + d / 2], col));
    push(list, 'UpperArm' + side, along(sh, el + 0.01, 0.13, 0.14, c.suit));
    push(list, 'LowerArm' + side, along(el, wr, 0.12, 0.13, c.suit));
    push(list, 'LowerArm' + side, along(el + 0.025, el + 0.065, 0.125, 0.135, TAPE));
    push(list, 'Wrist' + side, along(wr - 0.005, wr + 0.12, 0.11, 0.12, c.glove));
    // 다리: 허벅지·정강이(전투복), 무릎 아래 테이프, 군화(목은 정강이, 발은 발 뼈)
    const x = J['UpperLeg' + side][0], hipY = J['UpperLeg' + side][1], kneeY = J['LowerLeg' + side][1];
    const legZ = (J['UpperLeg' + side][2] + J['LowerLeg' + side][2]) / 2;
    const leg = (y0, y1, w, d, col, dz = 0) => boxMesh([x - w / 2, y0, legZ + dz - d / 2], [x + w / 2, y1, legZ + dz + d / 2], col);
    push(list, 'UpperLeg' + side, leg(kneeY - 0.01, hipY + 0.03, 0.17, 0.2, c.suit));
    push(list, 'LowerLeg' + side, leg(0.125, kneeY + 0.01, 0.17, 0.2, c.suit));
    push(list, 'LowerLeg' + side, leg(kneeY - 0.075, kneeY - 0.03, 0.175, 0.205, TAPE));
    push(list, 'LowerLeg' + side, leg(0.085, 0.13, 0.17, 0.28, c.boot, -0.035));
    push(list, 'Foot' + side, leg(0, 0.085, 0.17, 0.28, c.boot, -0.035));
  }
  return list;
}

/** 대원 id → 바인드 자세 부품 목록. 좀비 모드는 모든 대원이 같은 옛 기본 캐릭터라 id와 상관없다(대원 × 팀 수만큼 만들지 않게 voxelKeyOf가 하나로 묶는다) */
export function voxelBoxes(id, joints) {
  return buildTrooper(joints);
}

/* ---------------- 정점 배열 ---------------- */

/** 부품 목록을 그 팀 팔레트로 칠한 color 배열(선형) */
function colorArray(list, nv, pal) {
  const color = new Float32Array(nv * 3);
  let v = 0;
  for (const b of list) {
    const rgb = resolve(b.col, pal);
    for (let k = 0; k < b.p.length; k++, v++) { color[v * 3] = rgb[0]; color[v * 3 + 1] = rgb[1]; color[v * 3 + 2] = rgb[2]; }
  }
  return color;
}

/**
 * 부품 목록 → 정점 배열. boneIndex = Map(뼈 이름 → 뼈 번호) 또는 { 이름: 번호 }.
 * 돌려줌: position·normal·color(선형, 블루 팀)·fx·tm(Float32Array), skinIndex(Uint8Array, 4칸)·skinWeight(Float32Array, 4칸),
 *         index(Uint16Array), parts(부품 수), triangles, list(부품 목록), teamColors({ owner, charterer, neutral } 팀별 color 배열)
 */
export function voxelArrays(id, joints, boneIndex) {
  const list = voxelBoxes(id, joints);
  const bi = (n) => (boneIndex instanceof Map ? boneIndex.get(n) : boneIndex[n]);
  let nv = 0, ni = 0;
  for (const b of list) { nv += b.p.length; ni += b.i.length; }
  const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3);
  const fx = new Float32Array(nv), tm = new Float32Array(nv);
  const skinIndex = new Uint8Array(nv * 4), skinWeight = new Float32Array(nv * 4);
  const index = new Uint16Array(ni);
  let v = 0, k = 0;
  for (const b of list) {
    const bone = bi(b.bone);
    if (bone === undefined) throw new Error('블록 대원: 뼈가 없어요 ' + b.bone); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    const o = v;
    for (let q = 0; q < b.p.length; q++, v++) {
      for (let d = 0; d < 3; d++) { position[v * 3 + d] = b.p[q][d]; normal[v * 3 + d] = b.n[q][d]; }
      fx[v] = b.fx; tm[v] = b.tm;
      skinIndex[v * 4] = bone; skinWeight[v * 4] = 1;
    }
    for (const t of b.i) index[k++] = o + t;
  }
  const teamColors = Object.fromEntries(Object.entries(PALETTES).map(([team, pal]) => [team, colorArray(list, nv, pal)]));
  return { position, normal, color: teamColors.owner, fx, tm, skinIndex, skinWeight, index, parts: list.length, triangles: ni / 3, list, teamColors };
}

/** 그 팀의 색으로 칠한 color 배열(새 배열). 'neutral'은 기준 사진용 중립 색, 모르는 팀은 블루 팀 색 */
export function voxelTeamColors(arrays, team) {
  return new Float32Array(arrays.teamColors[team] || arrays.teamColors.owner);
}

/** 모양이 같은 대원끼리 묶는 열쇠: 좀비 모드는 모두 같은 몸이라 늘 기본 대원 하나다 */
export function voxelKeyOf() {
  return VOXEL_KEY;
}
