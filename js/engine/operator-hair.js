/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원의 머리카락·수염·얼굴 꾸밈(입술)을 직접 만든 지오메트리로 붙인다. 맨머리 살·두피 메시에 광선을 쏴 머리 겉면을 재고(headFit),
 *          그 겉면을 따라 두께와 색을 준 껍질(머리 덮개·옆머리·수염)과 묶음(쪽머리·땋은 머리)을 만든다. 머리 모양은 대원 모양 표(operator-look.js)의 hair·beard가 고른다.
 */
/*
 *   hairOf(look, colors, head) → [[뼈 이름, BufferGeometry], …]   (없으면 빈 배열)
 *   headFit(head)              → 머리 겉면 재기. F.at(yaw, pitch, lift) → { p, n } (살 위의 점과 바깥 법선)
 *   headOf(look, head)         → 장비용 머리 도우미 { at, over, ear } (헤드셋 띠·귀덮개가 머리카락 위에 앉게)
 *   HAIR_STYLES, BEARD_STYLES  → 아는 머리 모양·수염 이름
 * head = 맨머리 살·두피 부품 목록 [{ pos, index }](operator-model.js shapeOf가 넘긴다). 없으면 잰 치수로 만든 타원체로 대신한다(시험·도구용).
 * 맨머리 살 메시는 옷 속 목·어깨까지 이어지므로 머리 중심에서 16.5 cm 안쪽 면만 머리로 잰다.
 * 방향은 머리 중심(HEAD_FIT_CENTER = engine/operator-gear.js HEAD_CENTER)에서 본 각도(도)다:
 *   yaw 0 = 앞(-Z), 90 = 오른쪽(+X), 180 = 뒤 / pitch 90 = 위, 0 = 수평, -90 = 아래.
 * 좌표는 바인드 자세의 아바타 공간이다. 남성·여성 머리 메시(살과 두피)를 저마다 재므로 체형 보정 없이 그 머리에 바로 맞는다.
 * 머리 겉면을 그때그때 재므로 머리 메시를 바꿔도(같은 뼈대의 새 몸) 머리카락·수염·헤드셋이 따라 맞는다. 머리카락은 머리뼈에 통째로 붙는다(흔들림 없음).
 * 짧은 머리의 결(옆을 바짝 친 페이드, 가르마)은 두께와 색(살색 ↔ 머리카락 색)을 정점마다 바꿔 낸다. 윤기와 가닥 결은 대원 재질의 HAIR 표면이 그린다.
 */
import * as THREE from 'three';
import { FX, paint, colored, merge, tube, ball, cyl } from './operator-prims.js';
import { HAIR_COLORS, FIXED_COLORS } from './operator-look.js';

/** 머리 재기 기준점(머리 안쪽, 남성 머리 1.634와 여성 머리 1.640의 가운데). 여기서 모든 방향으로 광선을 쏜다 */
export const HEAD_FIT_CENTER = Object.freeze([0, 1.636, -0.087]);
const [CX, CY, CZ] = HEAD_FIT_CENTER;
const D2R = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapYaw = (y) => ((((y + 180) % 360) + 360) % 360) - 180;

/** 방향(도) → 단위 벡터 */
export function dirOf(yaw, pitch) {
  const cp = Math.cos(pitch * D2R);
  return [Math.sin(yaw * D2R) * cp, Math.sin(pitch * D2R), -Math.cos(yaw * D2R) * cp];
}

/** 표 [[x, 값], …](x 오름차순)를 곧게 잇는다. 표 밖은 끝값 */
function table(T, x) {
  if (x <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) {
    if (x <= T[i][0]) { const [x0, y0] = T[i - 1], [x1, y1] = T[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  }
  return T[T.length - 1][1];
}
/** 좌우 대칭 선: yaw의 절댓값으로 표를 읽는다 */
const sym = (T) => (yaw) => table(T, Math.abs(yaw));
/** 좌우가 다른 선(오른쪽 표, 왼쪽 표) */
const asym = (R, L) => (yaw) => table(yaw >= 0 ? R : L, Math.abs(yaw));

/** 점 (yaw, pitch)에서 꺾은선(도 단위)까지 거리 */
function polyDist(yaw, pitch, poly) {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = clamp(((yaw - ax) * dx + (pitch - ay) * dy) / L, 0, 1);
    best = Math.min(best, Math.hypot(yaw - ax - dx * t, pitch - ay - dy * t));
  }
  return best;
}

/* ---------------- 잡음(값 잡음, 결정적) ---------------- */
function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** 3차원 값 잡음 -1..1 */
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  const n = L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
  return n * 2 - 1;
}

/* ---------------- 머리 겉면 재기 ----------------
 * 머리 중심에서 3도 간격(가로 120 × 세로 61)으로 광선을 쏴 살 메시의 가장 바깥 면까지 거리를 표로 만든다.
 * 삼각형은 10도 칸에 미리 나눠 담아 광선마다 그 칸의 삼각형만 본다(머리 하나에 몇 ms). 목 아래처럼 뚫린 곳은 가까운 값으로 채운다.
 * 법선은 표면 표를 이웃 점으로 미분해 얻는다(삼각형 면 법선보다 매끈하다).
 */
const FIT_STEP = 3, FIT_NY = 120, FIT_NP = 61;
/** 이보다 먼 면은 머리가 아니다(맨머리 살 메시는 옷 속 목·어깨까지 이어진다). 목 안쪽으로 내려가는 광선은 비워 두고 가까운 값으로 채운다 */
const FIT_MAX_R = 0.165;
const fitCache = new WeakMap();
let fallbackFit = null;

/** 머리 메시가 없을 때 쓰는 근사 머리(남성 맨머리를 잰 치수: 옆 ±0.078, 정수리 1.751, 턱 1.517, 얼굴 앞 -0.192, 뒤통수 +0.017): 방향 → 중심에서 거리 */
function ellipsoidR(d) {
  const ry = d[1] > 0 ? 0.115 : 0.12, rz = d[2] < 0 ? 0.105 : 0.104;
  return 1 / Math.hypot(d[0] / 0.078, d[1] / ry, d[2] / rz);
}

/** 중심에서 d로 쏜 광선이 삼각형(T[o..o+8])에 닿는 거리. 없으면 -1 */
function rayTri(d, T, o) {
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const e1x = T[o + 3] - ax, e1y = T[o + 4] - ay, e1z = T[o + 5] - az, e2x = T[o + 6] - ax, e2y = T[o + 7] - ay, e2z = T[o + 8] - az;
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, sx = CX - ax, sy = CY - ay, sz = CZ - az;
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

function castGrid(parts, R) {
  let nt = 0;
  for (const p of parts) nt += Math.floor(p.index.length / 3);
  const T = new Float64Array(nt * 9);
  let o = 0;
  for (const p of parts) {
    const P = p.pos, I = p.index;
    for (let i = 0; i + 2 < I.length; i += 3) for (let k = 0; k < 3; k++) { const v = I[i + k] * 3; T[o++] = P[v]; T[o++] = P[v + 1]; T[o++] = P[v + 2]; }
  }
  const BY = 36, BP = 18, bins = Array.from({ length: BY * BP }, () => []);
  for (let t = 0; t < nt; t++) {
    const ys = [], ps = [];
    let axis = false;
    for (let k = 0; k < 3; k++) {
      const x = T[t * 9 + k * 3] - CX, y = T[t * 9 + k * 3 + 1] - CY, z = T[t * 9 + k * 3 + 2] - CZ, h = Math.hypot(x, z);
      if (h < 0.012) axis = true;
      ys.push(Math.atan2(x, -z) / D2R); ps.push(Math.atan2(y, h) / D2R);
    }
    const p0 = Math.min(...ps), p1 = Math.max(...ps);
    let y0 = -180, y1 = 180;
    if (!axis && p1 < 80 && p0 > -80) {
      ys.sort((a, b) => a - b);
      if (ys[2] - ys[0] > 180) { for (let k = 0; k < 3; k++) if (ys[k] < 0) ys[k] += 360; ys.sort((a, b) => a - b); }
      y0 = ys[0]; y1 = ys[2];
    }
    const full = y1 - y0 >= 300;
    const b0 = full ? 0 : Math.floor((y0 + 180) / 10) - 1, b1 = full ? BY - 1 : Math.floor((y1 + 180) / 10) + 1;
    const q0 = Math.max(0, Math.floor((p0 + 90) / 10) - 1), q1 = Math.min(BP - 1, Math.floor((p1 + 90) / 10) + 1);
    for (let b = b0; b <= b1; b++) for (let q = q0; q <= q1; q++) bins[(((b % BY) + BY) % BY) * BP + q].push(t);
  }
  for (let i = 0; i < FIT_NY; i++) {
    for (let j = 0; j < FIT_NP; j++) {
      const yaw = -180 + i * FIT_STEP, pitch = -90 + j * FIT_STEP, d = dirOf(yaw, pitch);
      const b = Math.min(BY - 1, Math.floor((yaw + 180) / 10)), q = Math.min(BP - 1, Math.floor((pitch + 90) / 10));
      let best = -1;
      for (const t of bins[b * BP + q]) { const h = rayTri(d, T, t * 9); if (h > best && h < FIT_MAX_R) best = h; }
      R[i * FIT_NP + j] = best > 0 ? best : NaN;
    }
  }
}

function makeFit(parts) {
  const R = new Float32Array(FIT_NY * FIT_NP);
  if (parts) castGrid(parts, R);
  else for (let i = 0; i < FIT_NY; i++) for (let j = 0; j < FIT_NP; j++) R[i * FIT_NP + j] = ellipsoidR(dirOf(-180 + i * FIT_STEP, -90 + j * FIT_STEP));
  // 빈 칸(광선이 뚫린 곳으로 나감): 같은 세로줄의 가장 가까운 값, 줄 전체가 비면 타원체
  for (let i = 0; i < FIT_NY; i++) {
    for (let j = 0; j < FIT_NP; j++) {
      if (!Number.isNaN(R[i * FIT_NP + j])) continue;
      let v = NaN;
      for (let s = 1; s < FIT_NP && Number.isNaN(v); s++) {
        for (const jj of [j + s, j - s]) if (jj >= 0 && jj < FIT_NP && !Number.isNaN(R[i * FIT_NP + jj])) { v = R[i * FIT_NP + jj]; break; }
      }
      R[i * FIT_NP + j] = Number.isNaN(v) ? ellipsoidR(dirOf(-180 + i * FIT_STEP, -90 + j * FIT_STEP)) : v;
    }
  }
  const radius = (yaw, pitch) => {
    if (pitch > 90) { yaw += 180; pitch = 180 - pitch; } else if (pitch < -90) { yaw += 180; pitch = -180 - pitch; }
    const fy = (wrapYaw(yaw) + 180) / FIT_STEP, fp = clamp((pitch + 90) / FIT_STEP, 0, FIT_NP - 1);
    const i0 = Math.floor(fy) % FIT_NY, i1 = (i0 + 1) % FIT_NY, j0 = Math.min(FIT_NP - 2, Math.floor(fp));
    const ty = fy - Math.floor(fy), tp = fp - j0;
    const r = (i, j) => R[i * FIT_NP + j];
    return lerp(lerp(r(i0, j0), r(i1, j0), ty), lerp(r(i0, j0 + 1), r(i1, j0 + 1), ty), tp);
  };
  const point = (yaw, pitch) => {
    const d = dirOf(yaw, pitch), r = radius(yaw, pitch);
    return [CX + d[0] * r, CY + d[1] * r, CZ + d[2] * r];
  };
  /** 살 위의 점(+ 법선 방향 lift m)과 바깥 법선 */
  const at = (yaw, pitch, lift = 0) => {
    if (pitch > 90) { yaw += 180; pitch = 180 - pitch; }
    const p = point(yaw, pitch);
    let n;
    if (Math.abs(pitch) > 86) n = dirOf(yaw, pitch);
    else {
      const e = 1.5, ey = e / Math.max(0.2, Math.cos(pitch * D2R));
      const a = point(yaw, pitch + e), b = point(yaw, pitch - e), c = point(yaw + ey, pitch), d = point(yaw - ey, pitch);
      const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], w = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const L = Math.hypot(n[0], n[1], n[2]) || 1, dr = dirOf(yaw, pitch);
      const s = n[0] * dr[0] + n[1] * dr[1] + n[2] * dr[2] < 0 ? -1 / L : 1 / L;
      n = [n[0] * s, n[1] * s, n[2] * s];
    }
    return { p: [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift], n };
  };
  return { at, radius, point };
}

/** 머리 겉면 재기(머리 메시마다 한 번). head = [{ pos, index }] 또는 없음(근사 타원체) */
export function headFit(head) {
  const parts = (head || []).filter((p) => p && p.pos && p.index && p.index.length);
  if (!parts.length) return fallbackFit || (fallbackFit = makeFit(null));
  let F = fitCache.get(parts[0]);
  if (!F) { F = makeFit(parts); fitCache.set(parts[0], F); }
  return F;
}

/* ---------------- 껍질 만들기 ---------------- */

/** 살에서 띄우는 최소 거리(m). 이보다 가까우면 살과 깜빡인다 */
const GAP = 0.0007;

/**
 * 머리 겉면을 따라가는 껍질 하나. 열(yaw 목록) × 줄(0 = 아래 가장자리 low(yaw), 1 = 위 가장자리 high(yaw)) 격자다.
 * o = { cols, wrap(열이 한 바퀴 이어짐), low(yaw), high(yaw)(없으면 꼭대기 90도에서 한 점으로 닫는다), rows,
 *       map(열 값, 줄 값) → [yaw, pitch](없으면 열 값 = yaw, 줄 값 = pitch. 정수리를 넘어가는 띠처럼 다른 각도 틀을 쓸 때),
 *       field(yaw, pitch, v, S, n) → { t 두께(m), k 머리카락 비율(0 = 살색, 1 = 머리카락 색), hex 색 덮어쓰기, cull 그리지 않음, d 밀기, p 위치 덮어쓰기 },
 *       skirt(아래 가장자리를 살까지 막는 벽), hair, skin }
 * 정점이 모두 cull인 삼각형은 버린다(수염처럼 일부만 덮는 껍질).
 */
function shell(F, o) {
  const cols = o.cols, nc = cols.length, rows = o.rows, nr = rows.length;
  const pos = [], col = [], fxs = [], cull = [], base = [], nrm = [], free = [];
  const hex = (v) => (v && v.c !== undefined ? v.c : v);
  const hairC = new THREE.Color(hex(o.hair)), skinC = new THREE.Color(hex(o.skin)), tmp = new THREE.Color();
  const put = (cv, rv, v) => {
    const [yaw, pitch] = o.map ? o.map(cv, rv) : [cv, rv];
    const { p: S, n } = F.at(yaw, pitch);
    const f = o.field(yaw, pitch, v, S, n, cv, rv) || {};
    nrm.push(n[0], n[1], n[2]); free.push(!f.p);
    let x, y, z;
    if (f.p) [x, y, z] = f.p;
    else { const L = GAP + Math.max(0, f.t || 0); x = S[0] + n[0] * L; y = S[1] + n[1] * L; z = S[2] + n[2] * L; }
    if (f.d) { x += f.d[0]; y += f.d[1]; z += f.d[2]; }
    pos.push(x, y, z);
    if (f.hex !== undefined) tmp.set(f.hex); else tmp.copy(skinC).lerp(hairC, clamp(f.k ?? 1, 0, 1));
    col.push(tmp.r, tmp.g, tmp.b);
    fxs.push(f.fx ?? FX.HAIR);
    cull.push(!!f.cull);
    base.push(S[0] + n[0] * GAP * 0.6, S[1] + n[1] * GAP * 0.6, S[2] + n[2] * GAP * 0.6);
  };
  for (let c = 0; c < nc; c++) {
    const yaw = cols[c], lo = o.low(yaw), hi = o.high ? o.high(yaw) : 90;
    for (let r = 0; r < nr; r++) put(yaw, lo + (hi - lo) * rows[r], rows[r]);
  }
  const idx = [];
  const tri = (a, b, d) => { if (!(cull[a] && cull[b] && cull[d])) idx.push(a, b, d); };
  const nq = o.wrap ? nc : nc - 1;
  for (let c = 0; c < nq; c++) {
    const c2 = (c + 1) % nc;
    for (let r = 0; r < nr - 1; r++) {
      const a = c * nr + r, b = c2 * nr + r, d = a + 1, e = b + 1;
      tri(a, d, b); tri(b, d, e);
    }
  }
  if (!o.high) {
    // 꼭대기 한 점으로 닫는다
    const P = pos.length / 3;
    put(0, 90, 1);
    for (let c = 0; c < nq; c++) tri(c * nr + nr - 1, P, ((c + 1) % nc) * nr + nr - 1);
  }
  liftAbove(F, pos, nrm, free, idx);
  if (o.skirt) {
    // 아래 가장자리 벽: 가장자리 정점과 그 밑 살 위의 점을 잇는다(어둡게)
    const s0 = pos.length / 3;
    for (let c = 0; c < nc; c++) {
      const a = c * nr;
      pos.push(base[a * 3], base[a * 3 + 1], base[a * 3 + 2]);
      col.push(col[a * 3] * 0.7, col[a * 3 + 1] * 0.7, col[a * 3 + 2] * 0.7);
      fxs.push(fxs[a]); cull.push(cull[a]);
    }
    for (let c = 0; c < nq; c++) {
      const c2 = (c + 1) % nc, s = s0 + c, s2 = s0 + c2, a = c * nr, b = c2 * nr;
      if (cull[a] && cull[b]) continue;
      idx.push(s, a, s2, s2, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('fx', new THREE.Float32BufferAttribute(fxs, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 삼각형 안 표본점(무게중심 좌표, 한 변을 넷으로 나눈 격자) */
const LIFT_SAMPLES = (() => {
  const out = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4 - i; j++) out.push([i / 4, j / 4]);
  return out;
})();
const LIFT_MARGIN = 0.0005;
/**
 * 껍질 들어 올리기: 머리 메시는 모가 난 다면체라 납작한 껍질 삼각형 안쪽으로 모서리가 1 mm쯤 솟는다(얇은 층에 살색 얼룩).
 * 삼각형마다 안쪽 점들의 머리 겉면 거리를 재 파고든 만큼 그 꼭짓점을 법선 쪽으로 올린다.
 */
function liftAbove(F, pos, nrm, free, idx) {
  const nv = pos.length / 3, need = new Float32Array(nv);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
    let worst = 0;
    for (const [u, v] of LIFT_SAMPLES) {
      const w = 1 - u - v;
      const x = pos[a] * w + pos[b] * u + pos[d] * v - CX, y = pos[a + 1] * w + pos[b + 1] * u + pos[d + 1] * v - CY, z = pos[a + 2] * w + pos[b + 2] * u + pos[d + 2] * v - CZ;
      const h = Math.hypot(x, z), gap = F.radius(Math.atan2(x, -z) / D2R, Math.atan2(y, h) / D2R) + LIFT_MARGIN - Math.hypot(h, y);
      if (gap > worst) worst = gap;
    }
    if (worst > 0) for (const k of [idx[t], idx[t + 1], idx[t + 2]]) if (worst > need[k]) need[k] = worst;
  }
  for (let k = 0; k < nv; k++) {
    if (!need[k] || !free[k]) continue;
    const x = pos[k * 3] - CX, y = pos[k * 3 + 1] - CY, z = pos[k * 3 + 2] - CZ, r = Math.hypot(x, y, z) || 1;
    const L = need[k] / Math.max(0.5, (nrm[k * 3] * x + nrm[k * 3 + 1] * y + nrm[k * 3 + 2] * z) / r);
    pos[k * 3] += nrm[k * 3] * L; pos[k * 3 + 1] += nrm[k * 3 + 1] * L; pos[k * 3 + 2] += nrm[k * 3 + 2] * L;
  }
}

/** 머리 덮개 열(오른쪽 반을 거울로): 앞·관자놀이·귀 위·귀 뒤에 촘촘하다 */
const HALF_COLS = [0, 10, 20, 30, 40, 49, 57, 64, 71, 78, 85, 93, 101, 109, 117, 126, 136, 148, 162];
const CAP_COLS = Object.freeze([...HALF_COLS.slice(1).reverse().map((y) => -y), ...HALF_COLS, 180]);
/** 줄: 가장자리 쪽이 촘촘하다(가늘어지는 가장자리와 페이드가 부드럽게) */
const CAP_ROWS = Object.freeze([0, 0.04, 0.1, 0.18, 0.28, 0.4, 0.54, 0.7, 0.86]);
const RING_ROWS = Object.freeze([0, 0.22, 0.48, 0.75, 1]);

/** 귀 위를 지나 목덜미로 내려가는 선(남성 머리 모양 공통 뒷부분). 귀(yaw 84~102, pitch +4 아래)보다 1 cm쯤 위를 지나 귀 뒤에서 내려간다 */
const EAR_TAIL = [[72, 20], [80, 17], [86, 13], [92, 11], [98, 11], [104, 9], [110, 2], [116, -12], [124, -26], [134, -35], [148, -41], [165, -44], [180, -45]];
/** 남성 이마선·옆머리·목덜미 선(아래 가장자리, |yaw| → pitch) */
const LINE_M = [[0, 45], [18, 44], [32, 41], [42, 37], [52, 31], [62, 24], ...EAR_TAIL];
/** 여성 선: 관자놀이가 둥글고 귀 앞(yaw 77~81)으로 잔머리가 조금 내려온다 */
const LINE_F = [[0, 46], [18, 45], [32, 42], [44, 37], [55, 30], [64, 22], [72, 12], [77, 3], [81, 2], [84, 9], [90, 13], [98, 13], [104, 10], [110, 3], [116, -10], [124, -28], [134, -37], [148, -42], [165, -45], [180, -46]];

/** 앞·위·옆·뒤 무게(합 1). 두께·색을 부위마다 다르게 줄 때 섞는다 */
function zones(yaw, pitch) {
  const a = Math.abs(yaw), top = sstep(28, 74, pitch);
  const f = (1 - top) * sstep(78, 28, a), b = (1 - top) * sstep(102, 158, a);
  return { top, front: f, back: b, side: Math.max(0, 1 - top - f - b) };
}
const zmix = (z, v) => (typeof v === 'number' ? v : z.top * v.top + z.front * v.front + z.side * v.side + z.back * v.back);

/**
 * 머리카락 두께·색 마당(짧은 머리 대부분).
 * P = { t: 두께(숫자 또는 { top, front, side, back }), k: 머리카락 비율(같은 꼴, 없으면 1),
 *       fade: [p0, p1] 옆·뒤를 p0에서 p1까지 바짝 친다(fadeT 두께, fadeK 비율), taper: 가장자리에서 두께가 차오르는 폭(도), taperF: 이마 쪽 폭, edgeK: 가장자리 비율, fx: 표면 종류,
 *       part: { yaw, w } 가르마(얕은 골과 살짝 밝은 줄), shape(yaw, pitch, z) → 두께 배수, noise: 잡음 높이(m), noiseF: 잡음 촘촘함(1/m), noise2: 잔 잡음 높이,
 *       kNoise: 색 얼룩 세기, sweep(yaw, pitch, z) → 밀기 [dx, dy, dz], tMin: 가장 얇은 두께(밑에 깐 옆머리 띠보다 늘 위에 뜨게) }
 */
function hairField(P, low) {
  return (yaw, pitch, v, S) => {
    const z = zones(yaw, pitch);
    let t = zmix(z, P.t), k = P.k === undefined ? 1 : zmix(z, P.k);
    if (P.fade) {
      const f = (1 - sstep(70, 35, Math.abs(yaw))) * (1 - sstep(P.fade[0], P.fade[1], pitch));
      t = lerp(t, P.fadeT ?? 0.0005, f); k = lerp(k, P.fadeK ?? 0.3, f);
    }
    const e = pitch - low(yaw);
    if (P.taper) {
      // 이마 쪽은 taperF만큼 천천히 차오른다(앞머리 뿌리에서 솟는 볼륨. 두꺼운 벽이면 모자 챙처럼 보인다)
      const w = P.taperF ? lerp(P.taper, P.taperF, sstep(60, 20, Math.abs(yaw))) : P.taper;
      const a = sstep(0, w, e); t *= a; k = lerp(k * (P.edgeK ?? 0.55), k, a);
    }
    if (P.shape) t *= P.shape(yaw, pitch, z);
    if (P.part) {
      const g = (1 - sstep(0, P.part.w, Math.abs(wrapYaw(yaw - P.part.yaw)))) * sstep(44, 52, pitch) * (1 - sstep(72, 82, pitch));
      t *= 1 - 0.45 * g; k = lerp(k, 0.74, g * 0.85);
    }
    if (P.noise) t = Math.max(0, t + P.noise * noise3(S[0] * P.noiseF, S[1] * P.noiseF, S[2] * P.noiseF) * sstep(0, 6, e));
    if (P.noise2) t = Math.max(0, t + P.noise2 * noise3(S[0] * 140 + 7, S[1] * 140, S[2] * 140) * sstep(0, 6, e));
    if (P.kNoise) k *= 1 - P.kNoise * (0.5 + 0.5 * noise3(S[0] * 60 + 3, S[1] * 60, S[2] * 60));
    if (P.tMin) t = Math.max(t, P.tMin);
    const out = { t, k };
    if (P.fx !== undefined) out.fx = P.fx;
    if (P.sweep) out.d = P.sweep(yaw, pitch, z);
    return out;
  };
}

/** 머리 덮개(꼭대기까지): low 선에서 위로 */
function cap(F, h, skin, P, { low, rows = CAP_ROWS, skirt = false } = {}) {
  return shell(F, { cols: CAP_COLS, wrap: true, low, rows, field: hairField(P, low), skirt, hair: h, skin });
}
/** 띠(아래 low 선 ~ 위 high 선): 바짝 친 옆·뒤머리처럼 위 덮개 밑으로 들어가는 층 */
function ring(F, h, skin, P, { low, high, rows = RING_ROWS } = {}) {
  return shell(F, { cols: CAP_COLS, wrap: true, low, high, rows, field: hairField(P, low), hair: h, skin });
}
/** 구레나룻(귀 앞, 양쪽: 귀 앞 가장자리 yaw 84 바로 앞). 위쪽은 머리 덮개 가장자리 밑으로 들어간다 */
function burns(F, h, skin, { t = 0.0022, k = 0.9, bottom = -15 } = {}) {
  const out = [];
  for (const s of [1, -1]) {
    const yaws = [71, 75, 79, 83].map((y) => s * y).sort((a, b) => a - b);
    out.push(shell(F, {
      cols: yaws, wrap: false, low: () => bottom, high: () => 30, rows: [0, 0.12, 0.3, 0.5, 0.75, 1], hair: h, skin,
      field: (yaw, pitch) => {
        const a = Math.abs(yaw), edge = Math.min(a - 71, 83 - a);
        const w = sstep(0, 3.5, pitch - bottom) * lerp(0.35, 1, sstep(0, 3, edge));
        return { t: t * w, k: lerp(k * 0.45, k, w) };
      }
    }));
  }
  return out;
}

/** 껍질 g의 겉면: 머리 중심에서 (yaw, pitch)로 쏜 광선이 g에 닿는 가장 먼 거리(닿지 않으면 살 겉면) */
function outerOf(F, g) {
  const P = g.attributes.position.array, I = g.index.array, T = new Float64Array(I.length * 3);
  for (let i = 0; i < I.length; i++) for (let k = 0; k < 3; k++) T[i * 3 + k] = P[I[i] * 3 + k];
  return (yaw, pitch) => {
    const d = dirOf(yaw, pitch);
    let best = -1;
    for (let o = 0; o < T.length; o += 9) { const h = rayTri(d, T, o); if (h > best) best = h; }
    return best > 0 ? best : F.radius(yaw, pitch);
  };
}

/**
 * 물들인 줄무늬: 머리카락 껍질 g의 겉면에서 0.8 mm 뜬 얇은 띠. stripes = [{ poly: [[|yaw|, pitch], …](도), w 반폭(도), hex }],
 * 오른쪽에 놓고 왼쪽에 거울로 하나 더 놓는다. 양 끝은 가늘어지고 가장자리는 머리카락 색 쪽으로 조금 풀린다(붓으로 그은 줄처럼).
 * 껍질 겉면을 직접 재서 얹으므로 머리카락 잡음이 높은 곳에서도 띠가 묻히지 않는다.
 */
function ribbons(F, g, stripes, hairHex) {
  const outer = outerOf(F, g);
  const pos = [], col = [], idx = [];
  const ink = new THREE.Color(), soft = new THREE.Color(), base = new THREE.Color(hairHex);
  for (const { poly, w, hex } of stripes) {
    ink.set(hex); soft.copy(ink).lerp(base, 0.35);
    const pts = [];
    for (let i = 0; i + 1 < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2.5));
      for (let j = 0; j < n; j++) pts.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
    }
    pts.push(poly[poly.length - 1]);
    for (const s of [1, -1]) {
      const v0 = pos.length / 3;
      pts.forEach(([y, p], i) => {
        const [ya, pa] = pts[Math.max(0, i - 1)], [yb, pb] = pts[Math.min(pts.length - 1, i + 1)];
        const cp = Math.max(0.2, Math.cos(p * D2R));   // yaw 1도는 cos(pitch)만큼 짧다
        let ty = (yb - ya) * cp, tp = pb - pa;
        const L = Math.hypot(ty, tp) || 1;
        ty /= L; tp /= L;
        const u = i / (pts.length - 1), half = w * (0.25 + 0.75 * sstep(0, 0.25, u) * sstep(1, 0.7, u));
        for (const k of [-1, 0, 1]) {
          const yy = s * (y - (k * half * tp) / cp), pp = p + k * half * ty;
          const d = dirOf(yy, pp), r = outer(yy, pp) + 0.0008;
          pos.push(CX + d[0] * r, CY + d[1] * r, CZ + d[2] * r);
          const c = k ? soft : ink;
          col.push(c.r, c.g, c.b);
        }
      });
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = v0 + i * 3, b = a + 3;
        idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      }
    }
  }
  // 바깥(머리 중심 반대쪽)을 보게 감는 방향을 맞춘다
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * (pos[a] - CX) + ny * (pos[a + 1] - CY) + nz * (pos[a + 2] - CZ) < 0) { const k = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = k; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('fx', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(FX.HAIR), 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/* ---------------- 수염 ----------------
 * 얼굴 아래쪽 한 장(yaw ±104)에 수염 모양 마당을 칠한다. 볼 선(CHEEK)과 턱 밑 선(UNDER) 사이를 덮는 수염은 껍질의 위아래 가장자리를
 * 그 두 선에 맞춰(follow) 볼 가장자리가 칸 모양 계단 없이 매끄럽다. 입은 칸을 비운다.
 * 얼굴 기준(남녀 맨머리를 머리 중심 HEAD_FIT_CENTER에서 잰 각도. 두 머리가 거의 같다): 코 밑 pitch -24, 입술 |yaw| 13.5 · pitch -28 ~ -38.5(입술 사이 -33),
 * 턱 끝 앞 -45 ~ -51, 턱 밑 -55 ~ -70, 귀 yaw 84~100 · pitch +4 ~ -32, 구레나룻 끝 yaw 71~83 · pitch -15.
 * 수염 자국(짧게 자란 수염)은 살과 같은 표면(SKIN)으로 칠해 머리카락 결 무늬가 얼룩으로 보이지 않게 한다.
 */
const NOSE = -24.5;
const CHEEK = [[0, -25], [8, -24.6], [14, -23], [22, -20], [32, -16], [44, -12.5], [56, -10], [66, -8.5], [74, -8.5], [80, -11], [84, -19], [88, -32], [93, -40], [98, -45], [104, -50]];
const UNDER = [[0, -66], [30, -66], [50, -64.5], [70, -62], [85, -58.5], [95, -55], [104, -51]];
const MOUTH = { yaw: 13.5, top: -28, bottom: -38.5 };
const BEARD_YAW = 104;
const inMouth = (a, p, grow = 0) => a < MOUTH.yaw + grow && p < MOUTH.top + grow && p > MOUTH.bottom - grow;
/** 수염 열: 입 둘레(가운데)는 촘촘하고, 귀 앞에서 턱 모서리로 꺾이는 곳도 촘촘하다 */
const BEARD_HALF = [0, 4, 8, 12, 16, 20, 25, 31, 38, 46, 55, 64, 72, 79, 85, 90, 95, 100, 104];
const BEARD_COLS = Object.freeze([...BEARD_HALF.slice(1).reverse().map((y) => -y), ...BEARD_HALF]);
/** 수염 줄(0 = 아래 가장자리, 1 = 위): 콧수염·입 둘레가 있는 위쪽이 촘촘하다 */
const BEARD_ROWS = Object.freeze([0, 0.1, 0.2, 0.3, 0.4, 0.49, 0.57, 0.64, 0.71, 0.77, 0.82, 0.865, 0.905, 0.94, 0.97, 1]);
/** follow 껍질의 가장자리가 선 밖으로 나가는 폭(도). 가장자리 정점은 거의 투명한 색이라 선이 부드럽게 풀린다 */
const BEARD_EDGE = 1.2;

/** 수염 칸 마당 → 껍질. follow면 위·아래 가장자리가 볼 선·턱 밑 선을 따라간다(아니면 lo ~ hi 높이의 띠) */
function beardShell(F, h, skin, field, { lo = -70, hi = -5, follow = false } = {}) {
  const low = follow ? (yaw) => table(UNDER, Math.abs(yaw)) - BEARD_EDGE : () => lo;
  const high = follow ? (yaw) => table(CHEEK, Math.abs(yaw)) + BEARD_EDGE : () => hi;
  return shell(F, { cols: BEARD_COLS, wrap: false, low, high, rows: BEARD_ROWS, field, hair: h, skin });
}
/** 얼굴 아래(볼 선 아래 ~ 턱 밑 선 위) 안에서 가장자리까지 거리(도, 음수면 밖) */
function beardInside(a, p) {
  if (a > BEARD_YAW) return -1;
  return Math.min(table(CHEEK, a) - p, p - table(UNDER, a), (BEARD_YAW - a) * 0.6);
}

const BEARDS = {
  /** 짧게 자란 수염 자국(얼굴 아래 전체, 살 위 0.3 mm, 살색이 비친다. 살과 같은 표면) */
  stubble: (F, h, skin, k = 0.32) => beardShell(F, h, skin, (yaw, pitch) => {
    const a = Math.abs(yaw), e = beardInside(a, pitch);
    if (inMouth(a, pitch, -0.5)) return { cull: true, k: 0, t: 0 };
    const w = sstep(-BEARD_EDGE, 4, e);
    return { t: 0.0003, k: k * w * (inMouth(a, pitch, 2.5) ? 0.4 : 1), fx: FX.SKIN };
  }, { follow: true }),
  /** 짧게 다듬은 턱수염(볼·턱·콧수염, 입은 비운다) */
  short: (F, h, skin) => beardShell(F, h, skin, (yaw, pitch) => {
    const a = Math.abs(yaw), e = beardInside(a, pitch);
    if (inMouth(a, pitch, -0.3)) return { cull: true, k: 0, t: 0 };
    const lip = inMouth(a, pitch, 2.2);
    const w = sstep(-BEARD_EDGE, 5, e) * (lip ? 0.4 : 1);
    const chin = sstep(-42, -54, pitch);
    return { t: (0.003 + 0.002 * chin) * w, k: sstep(-BEARD_EDGE, 2.5, e) * (lip ? 0.75 : 1) };
  }, { follow: true }),
  /** 길고 숱 많은 턱수염: 턱 밑으로 2.5 cm 내려온다(덩치 큰 대원) */
  full: (F, h, skin) => beardShell(F, h, skin, (yaw, pitch) => {
    const a = Math.abs(yaw), e = beardInside(a, pitch);
    if (inMouth(a, pitch, -0.6)) return { cull: true, k: 0, t: 0 };
    const w = sstep(-BEARD_EDGE, 6, e) * (inMouth(a, pitch, 2) ? 0.45 : 1);
    const chin = sstep(-40, -56, pitch) * (1 - sstep(25, 75, a));
    return { t: (0.005 + 0.01 * chin) * w, k: sstep(-BEARD_EDGE, 2.5, e), d: [0, -0.016 * chin * w, -0.005 * chin * w] };
  }, { follow: true }),
  /** 콧수염과 턱수염을 입 둘레로 이은 둥근 수염(볼은 깨끗하다) */
  circle: (F, h, skin) => beardShell(F, h, skin, (yaw, pitch) => {
    const a = Math.abs(yaw);
    if (inMouth(a, pitch, -0.3)) return { cull: true, k: 0, t: 0 };
    const mus = Math.min(pitch - (MOUTH.top - 0.5), NOSE - pitch, 19 - a);
    const chin = Math.min(MOUTH.bottom - 1.5 - pitch, pitch + 62, 24 - a);
    const side = Math.min(21 - a, a - (MOUTH.yaw - 1.5), NOSE - 1 - pitch, pitch + 50);
    const e = Math.max(mus, chin, side);
    if (e < -1.5) return { cull: true, k: 0, t: 0 };
    const w = sstep(-1.5, 3, e);
    return { t: 0.0038 * w, k: lerp(0.3, 1, w) };
  }, { lo: -66, hi: -20 }),
  /** 굵은 콧수염 + 얼굴 아래 수염 자국 */
  mustache: (F, h, skin) => beardShell(F, h, skin, (yaw, pitch) => {
    const a = Math.abs(yaw), e = beardInside(a, pitch);
    if (inMouth(a, pitch, -0.5)) return { cull: true, k: 0, t: 0 };
    const droop = sstep(10, 18, a) * 4;   // 입꼬리 쪽으로 조금 처진다
    const m = Math.min(pitch - (MOUTH.top - 1 - droop), NOSE - 0.1 - pitch, 19.5 - a);
    const w = sstep(-1.2, 2.2, m);
    const st = sstep(-BEARD_EDGE, 4, e) * 0.3;
    // 콧수염은 머리카락 결, 둘레의 수염 자국은 살과 같은 표면
    return { t: 0.0003 + 0.004 * w, k: Math.max(st, w), d: [0, -0.0012 * w, -0.0012 * w], fx: w > 0.3 ? FX.HAIR : FX.SKIN };
  }, { follow: true }),
  /** 턱선을 따라가는 가는 띠 수염(구레나룻에서 귀 앞을 지나 턱 모서리, 턱 끝까지) */
  chinstrap: (F, h, skin) => beardShell(F, h, skin, (yaw, pitch) => {
    const a = Math.abs(yaw);
    const e = 3.2 - polyDist(a, pitch, [[80, -12], [86, -26], [92, -42], [88, -52], [70, -58], [46, -60], [22, -58], [0, -56]]);
    if (e < -1.5) return { cull: true, k: 0, t: 0 };
    const w = sstep(-1.5, 2, e);
    return { t: 0.0022 * w, k: lerp(0.3, 1, w) };
  })
};
export const BEARD_STYLES = Object.freeze(Object.keys(BEARDS));

/* ---------------- 묶음 머리 도우미 ---------------- */

/** 가운데 선 틀: lat = 옆으로 기운 각, lon = 앞(0)에서 위(90)를 지나 뒤(180)로 도는 각 → (yaw, pitch). 정수리를 넘어가는 띠에 쓴다 */
function midline(lat, lon) {
  const cl = Math.cos(lat * D2R), x = Math.sin(lat * D2R), y = cl * Math.sin(lon * D2R), z = -cl * Math.cos(lon * D2R);
  return [Math.atan2(x, -z) / D2R, Math.atan2(y, Math.hypot(x, z)) / D2R];
}

/** 머리 겉면 (yaw, pitch)에서 바깥으로 lift만큼 뜬 점 */
const off = (F, yaw, pitch, lift) => F.at(yaw, pitch, lift).p;
/** 머리에 붙은 쪽머리: (yaw, pitch) 자리에 반지름 r의 납작한 공 + 묶은 끈 */
function bun(F, h, yaw, pitch, lift, [rx, ry, rz], tie) {
  const { p, n } = F.at(yaw, pitch, lift);
  const c = [p[0] + n[0] * rz * 0.7, p[1] + n[1] * rz * 0.7, p[2] + n[2] * rz * 0.7];
  const g = ball(rx, ry, rz, 0, 0, 0, h, 12, 8);
  // 쪽머리 앞뒤 축(z)을 법선에 맞춘다
  g.applyMatrix4(new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(n[0], n[1], n[2]), new THREE.Vector3(0, 1, 0)));
  g.translate(c[0], c[1], c[2]);
  const t = cyl(rx * 0.62, rx * 0.62, 0.012, 10, 0, 0, 0, tie);
  t.rotateX(Math.PI / 2);
  t.applyMatrix4(new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(n[0], n[1], n[2]), new THREE.Vector3(0, 1, 0)));
  t.translate(p[0] + n[0] * 0.004, p[1] + n[1] * 0.004, p[2] + n[2] * 0.004);
  return [g, t];
}

const TIE = 0x1d1e21;

/* ---------------- 머리 모양 ----------------
 * (h, c, F, look) → 지오메트리 목록. h = 머리카락 칠(HAIR), c = 색 묶음(accent·strobe = 팀 색 자리표시), F = 머리 겉면, look.skin = 살색.
 * 남성 머리 열둘은 실루엣(꼭대기 윤곽)이 서로 다르게 고른다: 위가 평평한 짧은 머리, 앞으로 쓸어내린 앞머리, 가르마, 뒤로 넘긴 머리,
 * 곱슬 윗머리, 민머리, 옆을 민 긴 윗머리, 가운데가 솟은 머리, 일자 앞머리, 물들인 짧은 머리, 묶은 상투.
 */
const skinOf = (look) => look.skin || FIXED_COLORS.skin;
const M = sym(LINE_M), FL = sym(LINE_F);

const STYLES = {
  /** 하이 앤 타이트: 옆·뒤를 살이 비칠 만큼 바짝 밀고 윗머리만 짧게 남긴다(위가 평평한 실루엣). 윗머리 가장자리는 민 자리로 천천히 풀린다 */
  highTight: (h, c, F, look) => {
    const skin = skinOf(look), top = sym([[0, 45], [25, 46], [50, 52], [80, 56], [110, 54], [140, 47], [180, 42]]);
    return [
      ring(F, h, skin, { t: 0.0006, k: 0.66, fade: [-30, 34], fadeT: 0.0004, fadeK: 0.42, taper: 3, edgeK: 0.6 }, { low: M, high: (y) => top(y) + 8 }),
      cap(F, h, skin, { t: { top: 0.009, front: 0.008, side: 0.005, back: 0.005 }, tMin: 0.0013, taper: 8, edgeK: 0.55 }, { low: top }),
      ...burns(F, h, skin, { t: 0.0006, k: 0.5 })
    ];
  },
  /** 손으로 흐트러뜨린 짧은 윗머리: 이마로 쓸어내린 들쭉날쭉한 앞머리, 옆은 가위로 짧게 */
  textured: (h, c, F, look) => {
    const skin = skinOf(look);
    const low = (yaw) => table([[0, 38], [20, 39], [40, 37], [52, 31], [62, 24], ...EAR_TAIL], Math.abs(yaw)) + 2.5 * noise3(yaw * 0.11, 3.1, 0.7);
    return [
      cap(F, h, skin, {
        t: { top: 0.024, front: 0.017, side: 0.005, back: 0.007 }, k: { top: 1, front: 1, side: 0.92, back: 0.92 },
        fade: [-10, 22], fadeT: 0.0016, fadeK: 0.75, taper: 3.5, edgeK: 0.85, noise: 0.0045, noiseF: 70,
        sweep: (yaw, pitch, z) => [0, -0.006 * z.front, -0.01 * z.front]
      }, { low, skirt: true }),
      ...burns(F, h, skin, { t: 0.0014, k: 0.8 })
    ];
  },
  /** 아주 짧게 깎은 머리(4 mm): 머리 모양 그대로, 살이 조금 비친다 */
  buzz: (h, c, F, look) => {
    const skin = skinOf(look);
    return [cap(F, h, skin, { t: 0.0022, k: 0.78, taper: 2.5, edgeK: 0.55, fade: [-20, 10], fadeT: 0.0012, fadeK: 0.62 }, { low: M }), ...burns(F, h, skin, { t: 0.0015, k: 0.7 })];
  },
  /** 옆 가르마: 왼쪽에 가르마를 타고 위를 오른쪽으로 빗어 넘긴 단정한 머리, 옆은 짧게 */
  sidePart: (h, c, F, look) => {
    const skin = skinOf(look);
    return [
      cap(F, h, skin, {
        t: { top: 0.017, front: 0.015, side: 0.006, back: 0.007 }, fade: [-25, 25], fadeT: 0.0015, fadeK: 0.72, taper: 3, edgeK: 0.7,
        part: { yaw: -38, w: 2.2 },
        // 가르마 왼쪽(작은 쪽)은 납작하게 빗어 내리고, 오른쪽(큰 쪽)은 가르마에서 솟아 넘어간다
        shape: (yaw, pitch, z) => (z.side + z.back > 0.8 ? 1 : yaw < -38 ? lerp(1, 0.62, z.top + z.front) : lerp(0.8, 1, sstep(-38, -24, yaw))),
        sweep: (yaw, pitch, z) => { const r = sstep(-38, 30, yaw) * z.top; return [0.005 * r, 0.003 * r, 0]; }
      }, { low: M, skirt: true }),
      ...burns(F, h, skin, { t: 0.0016, k: 0.85 })
    ];
  },
  /** 뒤로 넘긴 머리: 이마에서 부풀어 뒤로 빗어 넘긴 긴 윗머리, 옆도 귀를 덮지 않게 넘기고 목덜미에서 끝난다 */
  slickBack: (h, c, F, look) => {
    const skin = skinOf(look);
    return [
      cap(F, h, skin, {
        t: { top: 0.02, front: 0.024, side: 0.009, back: 0.012 }, taper: 4, taperF: 11, edgeK: 0.75,
        sweep: (yaw, pitch, z) => [0, 0.002 * z.front, 0.006 * (z.top + z.front)]
      }, { low: M, skirt: true }),
      ...burns(F, h, skin, { t: 0.0024, k: 0.95 })
    ];
  },
  /** 곱슬 윗머리 + 살까지 바짝 민 옆머리(스킨 페이드)와 또렷한 이마선 */
  curlyTop: (h, c, F, look) => {
    const skin = skinOf(look), top = sym([[0, 43.5], [20, 43], [38, 40], [55, 37], [80, 38], [110, 34], [140, 26], [180, 22]]);
    return [
      ring(F, h, skin, { t: 0.0006, k: 0.78, fade: [-30, 38], fadeT: 0.0004, fadeK: 0.3 }, { low: M, high: (y) => top(y) + 8 }),
      cap(F, h, skin, {
        t: { top: 0.018, front: 0.015, side: 0.008, back: 0.008 }, tMin: 0.0012, taper: 7, edgeK: 0.8, noise: 0.005, noiseF: 28, noise2: 0.0022, kNoise: 0.32, fx: FX.WEAVE
      }, { low: top }),
      ...burns(F, h, skin, { t: 0.0004, k: 0.45 })
    ];
  },
  /** 옆을 민 긴 윗머리(언더컷): 옆·뒤는 살이 보이게 밀고, 긴 윗머리는 뒤로 넘겨 민 자리 위로 덮는다. 윗머리 끝은 가닥마다 길이가 달라 들쭉날쭉하다 */
  undercut: (h, c, F, look) => {
    const skin = skinOf(look), top = sym([[0, 45], [20, 44], [40, 42], [60, 41], [90, 42], [120, 37], [150, 30], [180, 28]]);
    const low = (yaw) => top(yaw) - 2.4 * sstep(30, 70, Math.abs(yaw)) * (0.5 + 0.5 * noise3(yaw * 0.21, 5.3, 1.9));
    return [
      ring(F, h, skin, { t: 0.0005, k: 0.7, fade: [-30, 30], fadeK: 0.45 }, { low: M, high: (y) => top(y) + 7 }),
      cap(F, h, skin, {
        t: { top: 0.018, front: 0.024, side: 0.0065, back: 0.006 }, tMin: 0.0011, taper: 7, taperF: 15, edgeK: 0.75, noise: 0.0025, noiseF: 75,
        sweep: (yaw, pitch, z) => [0, 0.003 * z.front, 0.009 * (z.top + z.front)]
      }, { low }),
      ...burns(F, h, skin, { t: 0.0004, k: 0.3, bottom: -8 })
    ];
  },
  /** 가운데가 솟은 머리(포 호크): 옆은 짧게 페이드, 가운데 띠만 길게 세운다 */
  fauxHawk: (h, c, F, look) => {
    const skin = skinOf(look);
    return [
      cap(F, h, skin, { t: { top: 0.004, front: 0.004, side: 0.003, back: 0.0035 }, k: 0.85, fade: [-20, 32], fadeT: 0.0008, fadeK: 0.45, taper: 3, edgeK: 0.7 }, { low: M }),
      // 이마에서 정수리 너머까지 가운데 띠(가로 각 lat, 앞에서 뒤로 도는 각 lon). 앞쪽이 가장 높고 뒤로 갈수록 낮아진다
      shell(F, {
        cols: [-15, -11, -7, -3.5, 0, 3.5, 7, 11, 15], wrap: false, low: () => 44, high: () => 128, rows: [0, 0.06, 0.15, 0.27, 0.4, 0.54, 0.68, 0.84, 1], hair: h, skin,
        map: midline,
        field: (yaw, pitch, v, S, n, lat, lon) => {
          const side = 1 - sstep(4, 15, Math.abs(lat)), along = sstep(44, 50, lon) * (1 - sstep(112, 128, lon));
          const hgt = 0.03 * side * along * lerp(1, 0.5, sstep(70, 120, lon));
          return { t: 0.0035 + hgt + 0.004 * noise3(S[0] * 90, S[1] * 90, S[2] * 90) * side * along, k: lerp(0.85, 1, side), d: [0, 0.004 * side * along, -0.003 * side * along] };
        }
      }),
      ...burns(F, h, skin, { t: 0.0008, k: 0.55 })
    ];
  },
  /** 크롭: 짧은 윗머리와 이마에 반듯하게 자른 일자 앞머리, 옆은 낮게 페이드 */
  crop: (h, c, F, look) => {
    const skin = skinOf(look);
    const low = sym([[0, 39], [18, 39.5], [32, 39], [44, 35], [54, 30], [62, 24], ...EAR_TAIL]);
    return [
      cap(F, h, skin, {
        t: { top: 0.014, front: 0.011, side: 0.004, back: 0.005 }, fade: [-25, 18], fadeT: 0.001, fadeK: 0.55, taper: 1.2, edgeK: 0.95, noise: 0.002, noiseF: 90,
        sweep: (yaw, pitch, z) => [0, -0.003 * z.front, -0.006 * z.front]
      }, { low, skirt: true }),
      ...burns(F, h, skin, { t: 0.001, k: 0.6 })
    ];
  },
  /** 하얗게 물들인 짧은 머리: 옆에 검게 물들인 줄무늬 셋씩(백호, 머리카락 위에 얹은 띠), 윗머리는 짧고 결이 있다 */
  striped: (h, c, F, look) => {
    const skin = skinOf(look), INK = 0x17181b;
    const stripes = [
      { poly: [[72, 30], [92, 22], [112, 14], [124, 3]], w: 2.6, hex: INK },
      { poly: [[80, 44], [100, 36], [122, 26], [138, 12]], w: 2.3, hex: INK },
      { poly: [[96, 56], [118, 49], [140, 38], [156, 24]], w: 2, hex: INK }
    ];
    const g = cap(F, h, skin, {
      t: { top: 0.016, front: 0.012, side: 0.0035, back: 0.004 }, fade: [-25, 20], fadeT: 0.0014, fadeK: 0.85, taper: 3, edgeK: 0.75, noise: 0.003, noiseF: 80
    }, { low: M, skirt: true });
    return [g, ribbons(F, g, stripes, h.c), ...burns(F, h, skin, { t: 0.0012, k: 0.8 })];
  },
  /** 상투(맨 번): 옆을 짧게 밀고 긴 윗머리를 뒤로 모아 정수리 뒤에 묶는다 */
  topKnot: (h, c, F, look) => {
    const skin = skinOf(look), top = sym([[0, 45], [25, 45], [55, 46], [85, 46], [120, 41], [150, 36], [180, 34]]);
    return [
      ring(F, h, skin, { t: 0.0006, k: 0.5 }, { low: M, high: (y) => top(y) + 6 }),
      cap(F, h, skin, { t: { top: 0.01, front: 0.011, side: 0.008, back: 0.009 }, tMin: 0.0012, taper: 3, edgeK: 0.8, sweep: (yaw, pitch, z) => [0, 0, 0.003 * z.top] }, { low: top, skirt: true }),
      ...bun(F, h, 180, 50, 0.008, [0.04, 0.036, 0.038], TIE),
      ...burns(F, h, skin, { t: 0.0006, k: 0.45 })
    ];
  },
  /** 민머리: 머리카락 없이 살이 드러난다(면도 자국은 수염 쪽이 낸다) */
  shaved: (h, c, F, look) => {
    const skin = skinOf(look);
    const field = hairField({ t: 0.0002, k: { top: 0.05, front: 0.08, side: 0.2, back: 0.2 }, taper: 4, edgeK: 0.3 }, M);
    return [shell(F, { cols: CAP_COLS, wrap: true, low: M, rows: [0, 0.08, 0.2, 0.38, 0.6, 0.82], hair: h, skin, field: (...a) => ({ ...field(...a), fx: FX.SKIN }) })];
  },
  /* ---- 여성 ---- */
  /** 낮게 묶은 쪽머리: 가운데 가르마, 뒤로 단정하게 넘겨 목덜미 위에 둥글게 묶는다. 관자놀이에 잔머리 */
  lowBun: (h, c, F, look) => {
    const skin = skinOf(look);
    return [
      cap(F, h, skin, { t: { top: 0.009, front: 0.01, side: 0.007, back: 0.008 }, taper: 3, edgeK: 0.7, part: { yaw: 0, w: 3 } }, { low: FL }),
      ...bun(F, h, 180, -22, 0.006, [0.048, 0.04, 0.034], TIE),
      ...[1, -1].map((s) => tube([off(F, s * 68, 26, 0.004), off(F, s * 74, 12, 0.005), off(F, s * 77, -2, 0.004), off(F, s * 76, -12, 0.003)], [0.003, 0.0035, 0.003, 0.0012], 5, h, 0.6))
    ];
  },
  /** 땋아 내린 머리: 오른쪽 가르마, 뒤통수에서 등까지 한 갈래로 땋는다 */
  braid: (h, c, F, look) => {
    const skin = skinOf(look);
    const pts = [], rad = [];
    const start = off(F, 180, -14, 0.012);
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      pts.push([start[0] + 0.004 * Math.sin(u * 9), start[1] - 0.2 * u, start[2] + 0.022 * Math.sin(u * 2.2) + 0.008 * u]);
      rad.push((i % 2 ? 0.0135 : 0.018) * (1 - 0.35 * u));
    }
    return [
      cap(F, h, skin, { t: { top: 0.011, front: 0.012, side: 0.008, back: 0.009 }, taper: 3, edgeK: 0.7, part: { yaw: 32, w: 3 }, sweep: (yaw, pitch, z) => [-0.003 * z.top, 0, 0] }, { low: FL }),
      tube(pts, rad, 8, h, 0.85),
      cyl(0.008, 0.008, 0.014, 8, pts[12][0], pts[12][1] - 0.004, pts[12][2], TIE),
      tube([pts[12], [pts[12][0], pts[12][1] - 0.035, pts[12][2] + 0.004]], [0.009, 0.004], 6, h)
    ];
  },
  /** 높이 묶은 꽁지머리: 오른쪽 가르마, 뒤로 빗어 뒤통수 높이 묶고 꼬리는 목덜미를 지나 어깨뼈 사이까지 늘어진다(망토 위로 지나간다) */
  ponytail: (h, c, F, look) => {
    const skin = skinOf(look);
    const tie = off(F, 180, 34, 0.012);
    const pts = [tie, [0, tie[1] - 0.016, tie[2] + 0.014], [0, 1.645, 0.06], [0, 1.58, 0.068], [0, 1.51, 0.08], [0, 1.45, 0.1], [0.002, 1.39, 0.122], [0.004, 1.345, 0.135]];
    const along = (k) => pts[0].map((v, i) => v + (pts[1][i] - v) * k);
    return [
      cap(F, h, skin, { t: { top: 0.01, front: 0.011, side: 0.008, back: 0.009 }, taper: 3, edgeK: 0.7, part: { yaw: 32, w: 3 }, sweep: (yaw, pitch, z) => [0, 0.002 * z.back, 0.002 * z.top] }, { low: FL }),
      tube(pts, [0.017, 0.02, 0.022, 0.021, 0.019, 0.016, 0.011, 0.005], 8, h, 0.85),
      tube([along(0.15), along(0.7)], 0.021, 8, TIE)
    ];
  },
  /** 높이 묶은 쪽머리: 머리를 위로 빗어 정수리 뒤에 단단히 묶는다(헤드셋 띠가 그 앞을 지난다) */
  highBun: (h, c, F, look) => {
    const skin = skinOf(look);
    return [
      cap(F, h, skin, { t: { top: 0.008, front: 0.009, side: 0.007, back: 0.008 }, taper: 3, edgeK: 0.7, sweep: (yaw, pitch, z) => [0, 0.002 * z.back, 0] }, { low: FL }),
      ...bun(F, h, 180, 36, 0.006, [0.042, 0.04, 0.036], TIE)
    ];
  },
  /** 비대칭 단발: 오른쪽 가르마, 왼쪽은 턱 아래까지·오른쪽은 턱선까지, 이마를 비스듬히 덮는 앞머리. 왼쪽 앞에 팀 색으로 물들인 가닥 */
  bob: (h, c, F, look) => {
    const skin = skinOf(look);
    const base = asym(
      [[0, 34], [14, 38], [26, 42], [40, 38], [52, 31], [58, 25], [64, -20], [90, -24], [130, -30], [180, -33]],
      [[0, 31], [20, 28.5], [40, 27], [52, 24], [58, 20], [64, -32], [90, -36], [130, -35], [180, -33]]);
    // 앞머리 끝은 가닥마다 길이가 조금씩 다르다
    const low = (yaw) => base(yaw) - 2.2 * (1 - sstep(40, 56, Math.abs(yaw))) * (0.5 + 0.5 * noise3(yaw * 0.32, 1.7, 4.1));
    const HANG = 16;   // 이 높이 아래는 머리카락이 곧게 내려온다
    const field = hairField({
      t: { top: 0.014, front: 0.011, side: 0.012, back: 0.013 }, taper: 4, edgeK: 0.9, part: { yaw: 32, w: 2.4 }, noise: 0.0016, noiseF: 90,
      sweep: (yaw, pitch, z) => [-0.004 * z.front * (yaw < 32 ? 1 : 0), 0, -0.002 * z.front]
    }, low);
    return [shell(F, {
      cols: CAP_COLS, wrap: true, low, rows: [0, 0.03, 0.07, 0.12, 0.18, 0.25, 0.33, 0.42, 0.52, 0.63, 0.75, 0.87], skirt: true, hair: h, skin,
      field: (yaw, pitch, v, S, n) => {
        const f = field(yaw, pitch, v, S, n);
        if (Math.abs(yaw) > 52 && Math.abs(yaw) < 70 && pitch < 26 && yaw < 0) f.hex = c.accent;   // 물들인 가닥(팀 색)
        if (pitch >= HANG || Math.abs(yaw) < 56) return f;
        // 곧게 내려오는 자락: 가로 반지름은 HANG 높이의 머리카락 겉면 이상, 끝은 조금 안으로 만다
        const top = F.at(yaw, HANG, GAP + f.t).p, hx = top[0] - CX, hz = top[2] - CZ, R = Math.hypot(hx, hz);
        const sx = S[0] + n[0] * (GAP + f.t) - CX, sz = S[2] + n[2] * (GAP + f.t) - CZ, r = Math.hypot(sx, sz);
        const curl = 1 - 0.05 * sstep(low(yaw) + 14, low(yaw), pitch);
        const k = Math.max(R * curl, r) / (r || 1);
        f.p = [CX + sx * k, S[1] + n[1] * (GAP + f.t), CZ + sz * k];
        return f;
      }
    })];
  },
  /** 짧은 픽시: 옆은 짧고 윗머리는 바람에 날린 듯 뒤로, 앞머리는 오른쪽으로 비스듬히 */
  pixie: (h, c, F, look) => {
    const skin = skinOf(look);
    const back = [[84, 9], [90, 12], [98, 13], [104, 10], [110, 3], [116, -10], [124, -24], [146, -35], [180, -40]];
    const low = asym([[0, 38], [20, 35], [40, 31], [55, 26], [66, 18], [74, 8], [79, 2], [82, 4], ...back],
      [[0, 41], [20, 42], [36, 39], [48, 34], [58, 26], [68, 14], [75, 5], [80, 2], ...back]);
    return [cap(F, h, skin, {
      t: { top: 0.02, front: 0.016, side: 0.006, back: 0.008 }, taper: 2.5, edgeK: 0.85, noise: 0.004, noiseF: 75,
      sweep: (yaw, pitch, z) => [0.004 * z.front, 0.004 * z.top, 0.01 * z.top]
    }, { low, skirt: true })];
  }
};

export const HAIR_STYLES = Object.freeze(Object.keys(STYLES));

/* ---------------- 얼굴 꾸밈 ---------------- */

/**
 * 입술(남녀): 얼굴 겉면을 따라 붙인 얇은 판. 윗입술·아랫입술과 그 사이의 어두운 선. 여성은 조금 더 붉고 또렷하다.
 * 눈썹·눈은 맨머리 메시(남녀 따로)에 있다. 입술 자리는 수염 표의 MOUTH(pitch -28 ~ -38.5, 입술 사이 -33)와 같다
 */
function lips(F, look, female) {
  const skin = look.skin || FIXED_COLORS.skin;
  const lip = new THREE.Color(skin).lerp(new THREE.Color(0xa23a3a), female ? 0.4 : 0.2).getHex();
  const line = new THREE.Color(skin).lerp(new THREE.Color(0x3a1d18), female ? 0.55 : 0.5).getHex();
  const half = female ? 12.5 : 13.5;
  return shell(F, {
    cols: [-half - 1.5, -half * 0.66, -half * 0.33, 0, half * 0.33, half * 0.66, half + 1.5], wrap: false, low: () => MOUTH.bottom, high: () => MOUTH.top,
    rows: [0, 0.14, 0.32, 0.46, 0.54, 0.68, 0.86, 1], hair: lip, skin,
    field: (yaw, pitch, v) => {
      const a = Math.abs(yaw), w = sstep(half + 1.5, half - 3, a) * sstep(0, 0.14, v) * sstep(1, 0.86, v);
      const seam = v > 0.42 && v < 0.58;
      return { t: 0.0004 + 0.0006 * w, k: w, hex: seam && w > 0.5 ? line : undefined, fx: FX.SKIN, cull: w <= 0 };
    }
  });
}

/**
 * 대원 모양 → 머리카락·수염·얼굴 꾸밈 [[뼈 이름, 지오메트리], …]. colors = gearOf와 같은 색 묶음(accent·strobe는 팀 색 자리표시),
 * head = 맨머리 살 부품 목록(없으면 근사 머리).
 */
export function hairOf(look, colors, head = null) {
  const F = headFit(head);
  const parts = [];
  const style = look.hair && STYLES[look.hair];
  if (look.hair && !style) throw new Error('모르는 머리 모양: ' + look.hair); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  const beard = look.beard && BEARDS[look.beard];
  if (look.beard && !beard) throw new Error('모르는 수염: ' + look.beard); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  const hex = HAIR_COLORS[look.hairColor] || HAIR_COLORS.black;
  const h = paint(hex, FX.HAIR);
  if (style) parts.push(...style(h, colors, F, look));
  if (beard) parts.push(beard(F, hex, skinOf(look)));
  if (look.head === 'bareF' || look.head === 'bare') parts.push(lips(F, look, look.head === 'bareF'));
  return parts.length ? [['Head', merge(parts.map(ensure))]] : [];
}

/** shell이 만든 지오메트리에도 merge가 읽는 속성(법선·색·fx)이 다 있게 한다 */
function ensure(g) {
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.color) colored(g, 0x808080);
  return g;
}

/* ---------------- 장비용 머리 도우미 ----------------
 * 헤드셋 띠·귀덮개·이어피스를 머리카락 위·귀 자리에 놓는다. 머리 모양마다 대강의 두께(HAIR_DEPTH)를 더해 띠가 머리카락을 파고들지 않게 한다.
 */
const HAIR_DEPTH = {
  highTight: { top: 0.012, front: 0.009, side: 0.002, back: 0.002 }, textured: { top: 0.026, front: 0.018, side: 0.005, back: 0.007 },
  buzz: { top: 0.003, front: 0.003, side: 0.003, back: 0.003 }, sidePart: { top: 0.019, front: 0.015, side: 0.006, back: 0.007 },
  slickBack: { top: 0.022, front: 0.025, side: 0.01, back: 0.013 }, curlyTop: { top: 0.032, front: 0.024, side: 0.002, back: 0.002 },
  undercut: { top: 0.024, front: 0.027, side: 0.002, back: 0.002 }, fauxHawk: { top: 0.028, front: 0.03, side: 0.004, back: 0.004 },
  crop: { top: 0.015, front: 0.012, side: 0.004, back: 0.005 }, striped: { top: 0.018, front: 0.013, side: 0.004, back: 0.004 },
  topKnot: { top: 0.011, front: 0.011, side: 0.002, back: 0.009 }, shaved: { top: 0, front: 0, side: 0, back: 0 },
  lowBun: { top: 0.01, front: 0.01, side: 0.008, back: 0.009 }, braid: { top: 0.012, front: 0.012, side: 0.009, back: 0.01 },
  ponytail: { top: 0.011, front: 0.012, side: 0.009, back: 0.01 },
  highBun: { top: 0.009, front: 0.009, side: 0.008, back: 0.009 }, bob: { top: 0.018, front: 0.016, side: 0.016, back: 0.016 },
  pixie: { top: 0.024, front: 0.018, side: 0.007, back: 0.009 }
};

/**
 * 장비용 머리 도우미. at(yaw, pitch, lift) = 살 위의 점, over(yaw, pitch, lift) = 머리카락 위의 점(머리 모양 두께만큼 더 뜬다),
 * ear(s) = 귀 자리(s = 1 오른쪽, -1 왼쪽: 귀에서 가장 바깥 점 p와 바깥 방향 n). 모두 { p, n }.
 */
export function headOf(look, head = null) {
  const F = headFit(head);
  const D = HAIR_DEPTH[look.hair] || HAIR_DEPTH.shaved;
  const depth = (yaw, pitch) => zmix(zones(yaw, pitch), D);
  const over = (yaw, pitch, lift = 0) => F.at(yaw, pitch, depth(yaw, pitch) + GAP + lift);
  const ear = (s) => {
    // 귀: yaw 75~115 · pitch -22~12에서 중심에서 가장 먼 점(귀가 머리 옆으로 튀어나온 곳)
    let best = null, br = -1;
    for (let y = 75; y <= 115; y += 3) for (let p = -22; p <= 12; p += 3) { const r = F.radius(s * y, p); if (r > br) { br = r; best = [s * y, p]; } }
    const { p } = F.at(best[0], best[1]);
    return { p, n: [s, 0, 0], yaw: best[0], pitch: best[1] };
  };
  return { at: F.at, over, ear, depth, fit: F };
}
