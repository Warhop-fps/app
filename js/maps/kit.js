/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 제작 도우미(순수 함수). 맵 파일을 짧고 대칭으로 쓰게 도형 생성과 좌우·앞뒤·180° 뒤집기를 제공한다.
 */
/**
 * Warhop — 맵 제작 도우미. 사용법은 docs/MAP_GUIDE.md.
 *
 * 하나를 돌려주는 함수: box, ramp, cyl, wall, pillar
 * 배열을 돌려주는 함수: stairs, platform, doorwayWall, clipAbove, mirrorX, mirrorZ, rotate180, trainCars, vendingMachine
 * solids에는 평평한 배열을 넣어야 한다: solids: [box(...), stairs(...), ...].flat()
 * 잘못된 도형(대각선 벽, 문이 벽 밖으로 나감 등)은 바로 오류를 던져 맵을 쓰는 중에 알아차리게 한다.
 */
import { PLAYER, toRad } from '../core/consts.js';

/** 자동 계단의 단 높이(m). 걸어서 오르는 한계 PLAYER.STEP보다 낮다 */
const AUTO_STEP = 0.3;
/** 사람이 지나가는 문의 최소 크기(m) */
const MIN_DOOR_W = 0.8;
const MIN_DOOR_TOP = PLAYER.HEIGHT + 0.05;

/* ---------------- 도형 ---------------- */

/** 상자. x,z = 바닥 중심, y = 바닥 높이 */
export function box(x, y, z, w, h, d, mat = 'concrete') {
  return { type: 'box', x, y, z, w, h, d, mat };
}

/** 경사로. 위치·크기는 box와 같고 dir('+x'|'-x'|'+z'|'-z') 쪽으로 올라간다 */
export function ramp(x, y, z, w, h, d, dir = '+x', mat = 'concrete') {
  return { type: 'ramp', x, y, z, w, h, d, dir, mat };
}

/** 세로 원통 */
export function cyl(x, y, z, r, h, mat = 'concrete') {
  return { type: 'cyl', x, y, z, r, h, mat };
}

/** 열차(horde.train) 칸 사이 틈의 반(m). 칸 사이 연결 막(주름)이 이 틈을 덮는다 */
const CAR_GAP = 0.2;
/** 선 열차(x0~x1)를 n칸으로 나눈 칸마다의 x 구간 → [{ a, b }]. 칸 사이는 0.4 m 띄운다(맵 충돌체·방장·화면이 같은 칸을 쓴다) */
export function trainCars(x0, x1, n = 3) {
  const L = (x1 - x0) / n;
  return Array.from({ length: n }, (_, k) => ({ a: x0 + k * L + (k ? CAR_GAP : 0), b: x0 + (k + 1) * L - (k < n - 1 ? CAR_GAP : 0) }));
}

/**
 * 음료 자판기 한 대(폭 x0~x1, 뒤 zBack · 앞면 zFront, 높이 1.9). 앞면은 zBack → zFront 쪽을 보고, 결제 판은 앞에서 봐서 오른쪽에 온다.
 * 일본식 음료 자판기를 본떴다(https://www.dydo.co.jp/vendingmachine-guide/en 의 앞모습): 위 절반은 유리 진열창(병 네 개씩 세 줄,
 * 줄마다 아래 파란 버튼 띠), 진열창 오른쪽 둥근 색 띠, 오른쪽 세로 판에 열쇠 구멍·가격 표시창·지폐 투입구·동전 판(노란 반환 레버),
 * 아래 넓은 꺼내는 칸(검은 칸에 연기 빛 덮개)과 오른쪽 아래 거스름돈 컵, 위 빛나는 이름판, 밑받침.
 * 앞면 decor(상표 판·통풍 격자)는 두지 않는다(부서진 뒤 허공에 남지 않게).
 * o = { body, sign, accent, id }: 몸통·이름판·진열창 띠 재질. id를 주면 모든 조각에 breakable = id(좀비 모드에서 부술 수 있고, 부서지면 무적의 방패가 떨어진다)
 */
export function vendingMachine(x0, x1, zBack, zFront, o = {}) {
  const { body = 'paint_red', sign = 'neon_pink', accent = 'white', id = null } = o;
  const s = zFront > zBack ? 1 : -1;
  const W = x1 - x0, P = W - 0.22;                                       // P = 오른쪽 결제 판의 왼쪽 끝(앞에서 봐서 왼쪽 끝부터 잰 거리)
  const xr = (a, b) => (s > 0 ? [x0 + a, x0 + b] : [x1 - b, x1 - a]);    // 앞에서 봐서 왼쪽 끝부터 a~b
  const zr = (a, b) => (s > 0 ? [zFront + a, zFront + b] : [zFront - b, zFront - a]);   // 앞면에서 바깥으로 a~b
  const zAll = (e) => [Math.min(zBack, zFront) - e, Math.max(zBack, zFront) + e];
  const r = ([xa, xb], [za, zb], ya, yb, mat) => box((xa + xb) / 2, ya, (za + zb) / 2, xb - xa, yb - ya, zb - za, mat);
  const out = [
    r(xr(-0.03, W + 0.03), zAll(0.03), 0, 0.08, 'metal_dark'),          // 밑받침
    r(xr(0, W), zAll(0), 0.08, 1.9, body),                                // 몸통
    r(xr(0.03, W - 0.03), zr(0, 0.03), 1.76, 1.88, sign),                 // 이름판(빛남)
    // 진열창: 짙은 바탕, 유리, 오른쪽 둥근 색 띠
    r(xr(0.05, P - 0.04), zr(0, 0.02), 0.9, 1.72, 'metal_dark'),
    r(xr(0.05, P - 0.04), zr(0.06, 0.08), 0.9, 1.72, 'glass'),
    r(xr(P - 0.04, P - 0.01), zr(0, 0.05), 0.9, 1.72, accent),
    // 결제 판: 열쇠 구멍, 가격 표시창, 지폐 투입구, 동전 판과 반환 레버
    r(xr(P + 0.06, P + 0.11), zr(0, 0.03), 1.5, 1.62, 'steel'),
    r(xr(P + 0.02, P + 0.17), zr(0, 0.02), 1.28, 1.36, 'neon_pink'),
    r(xr(P + 0.03, P + 0.16), zr(0, 0.04), 1.08, 1.2, 'metal_dark'),
    r(xr(P + 0.01, P + 0.18), zr(0, 0.03), 0.9, 1.02, 'metal_dark'),
    r(xr(P + 0.04, P + 0.12), zr(0.03, 0.05), 0.93, 0.97, 'yellow'),
    // 꺼내는 칸(검은 칸 위에 연기 빛 덮개)과 거스름돈 컵
    r(xr(0.08, P - 0.02), zr(0, 0.03), 0.22, 0.48, 'metal_dark'),
    r(xr(0.1, P - 0.04), zr(0.03, 0.05), 0.3, 0.46, 'glass'),
    r(xr(P + 0.04, P + 0.15), zr(0, 0.06), 0.22, 0.34, 'yellow')
  ];
  // 진열창 안 음료 세 줄(병 네 개씩, 색이 제각각인 몸통과 흰 병목·뚜껑)과 줄마다 아래 파란 버튼 띠
  const drinks = ['container_red', 'yellow', 'neon_cyan', 'white', 'neon_pink', 'paint_silver', 'yellow', 'container_red', 'white', 'neon_cyan', 'paint_silver', 'neon_pink'];
  const bw = (P - 0.04 - 0.08) / 4;
  [1.5, 1.24, 0.98].forEach((y, row) => {
    for (let k = 0; k < 4; k++) {
      const a = 0.08 + k * bw;
      out.push(r(xr(a + 0.015, a + bw - 0.015), zr(0.02, 0.05), y, y + 0.15, drinks[row * 4 + k]));
      out.push(r(xr(a + bw * 0.36, a + bw * 0.64), zr(0.025, 0.045), y + 0.15, y + 0.2, 'paper'));
    }
    out.push(r(xr(0.07, P - 0.05), zr(0.02, 0.06), y - 0.06, y - 0.025, 'neon_cyan'));
  });
  return id ? out.map((b) => ({ ...b, breakable: id })) : out;
}

function wallAxis(x0, z0, x1, z1, fn) {
  const alongX = z0 === z1, alongZ = x0 === x1;
  if (alongX === alongZ) throw new Error(`${fn}: (${x0},${z0})→(${x1},${z1}) must be axis-aligned and have length`);
  return alongX;
}

/** 축에 나란한 벽 한 칸. (x0,z0)→(x1,z1)이 벽 중심선이고 t가 두께다 */
export function wall(x0, z0, x1, z1, h, t = 0.4, mat = 'concrete', y = 0) {
  return wallAxis(x0, z0, x1, z1, 'wall')
    ? box((x0 + x1) / 2, y, z0, Math.abs(x1 - x0), h, t, mat)
    : box(x0, y, (z0 + z1) / 2, t, h, Math.abs(z1 - z0), mat);
}

/** 네모 기둥 */
export function pillar(x, z, h, s = 0.6, mat = 'concrete', y = 0) {
  return box(x, y, z, s, h, s, mat);
}

/**
 * 속이 찬 계단. 위치·크기는 ramp와 같아서 서로 바꿔 쓸 수 있다.
 * @param {number} [steps] 단 수. 생략하면 단 높이가 0.3 m 이하가 되게 정한다
 */
export function stairs(x, y, z, w, h, d, dir = '+x', mat = 'concrete', steps = 0) {
  const n = steps > 0 ? Math.round(steps) : Math.ceil(h / AUTO_STEP - 1e-9);
  const rise = h / n;
  if (rise > PLAYER.STEP) throw new Error(`stairs: step ${rise.toFixed(2)} m is higher than PLAYER.STEP ${PLAYER.STEP}; use more steps`);
  const alongX = dir === '+x' || dir === '-x';
  const sign = dir === '+x' || dir === '+z' ? 1 : -1;
  const run = (alongX ? w : d) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const off = sign * (run * (i + 0.5) - (alongX ? w : d) / 2);
    const top = rise * (i + 1);
    out.push(alongX ? box(x + off, y, z, run, top, d, mat) : box(x, y, z + off, w, top, run, mat));
  }
  return out;
}

/**
 * 판 + 네 귀 다리. 윗면 높이를 top으로 정한다.
 * @param {{t?:number, legs?:boolean, legMat?:string, leg?:number, base?:number}} [opt]
 *   t 판 두께(0.3) · legs 다리 여부(true) · legMat 다리 재질(판과 같음) · leg 다리 굵기(0.3) · base 다리 밑 높이(0)
 */
export function platform(x, top, z, w, d, mat = 'concrete', opt = {}) {
  const t = opt.t ?? 0.3, base = opt.base ?? 0, leg = opt.leg ?? 0.3, legMat = opt.legMat ?? mat;
  const out = [box(x, top - t, z, w, t, d, mat)];
  const legH = top - t - base;
  if (opt.legs !== false && legH > 0.05) {
    const lx = w / 2 - leg / 2, lz = d / 2 - leg / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(x + sx * lx, base, z + sz * lz, leg, legH, leg, legMat));
  }
  return out;
}

/**
 * 문이나 창이 뚫린 벽. 벽 중심선과 h·t는 wall과 같다.
 * @param {{at?:number|number[], w?:number, top?:number, sill?:number, y?:number}} [door]
 *   at 구멍 중심(벽 방향의 월드 좌표, 여러 개면 배열, 생략하면 벽 가운데)
 *   w 구멍 폭(1.8, 봇 내비 칸이 1 m라서 이보다 좁으면 봇이 못 지나갈 수 있다)
 *   top 구멍 윗변 높이(벽 밑 기준, 2.4) · sill 구멍 아랫변 높이(0이면 문, 0보다 크면 창) · y 벽 밑 높이(0)
 */
export function doorwayWall(x0, z0, x1, z1, h, t = 0.4, mat = 'concrete', door = {}) {
  const alongX = wallAxis(x0, z0, x1, z1, 'doorwayWall');
  const a = alongX ? Math.min(x0, x1) : Math.min(z0, z1), b = alongX ? Math.max(x0, x1) : Math.max(z0, z1);
  const fixed = alongX ? z0 : x0;
  const w = door.w ?? 1.8, top = door.top ?? 2.4, sill = door.sill ?? 0, y = door.y ?? 0;
  const centers = (Array.isArray(door.at) ? door.at : [door.at ?? (a + b) / 2]).slice().sort((p, q) => p - q);
  if (sill === 0 && (w < MIN_DOOR_W || top < MIN_DOOR_TOP)) throw new Error(`doorwayWall: a door needs w >= ${MIN_DOOR_W} and top >= ${MIN_DOOR_TOP}; got w=${w}, top=${top}`);
  if (top > h || sill >= top) throw new Error(`doorwayWall: opening ${sill}..${top} does not fit a wall of height ${h}`);
  const seg = (p, q, y0, hh) => (alongX
    ? box((p + q) / 2, y0, fixed, q - p, hh, t, mat)
    : box(fixed, y0, (p + q) / 2, t, hh, q - p, mat));
  const out = [];
  let cur = a;
  for (const c of centers) {
    const p = c - w / 2, q = c + w / 2;
    if (p < cur - 1e-9 || q > b + 1e-9) throw new Error(`doorwayWall: opening at ${c} (width ${w}) overlaps another opening or leaves the wall ${a}..${b}`);
    if (p - cur > 1e-6) out.push(seg(cur, p, y, h));
    if (top < h) out.push(seg(p, q, y + top, h - top));
    if (sill > 0) out.push(seg(p, q, y, sill));
    cur = q;
  }
  if (b - cur > 1e-6) out.push(seg(cur, b, y, h));
  return out;
}

const flatten = (list) => (Array.isArray(list) ? list.flat(Infinity) : [list]);

/**
 * 도형 바로 위에 보이지 않는 막이를 올린다. 사람은 막고 총알·시야는 통과한다(mat 'clip').
 * 낮은 벽을 넘어 물이나 맵 밖으로 나가지 못하게 할 때 쓴다. 경사로는 높은 끝을 기준으로 막는다.
 * @param {object|object[]} solids 도형 하나 또는 배열
 * @param {number} [h] 막이 높이(m)
 */
export function clipAbove(solids, h = 8) {
  return flatten(solids).map((s) => (s.type === 'cyl'
    ? cyl(s.x, s.y + s.h, s.z, s.r, h, 'clip')
    : box(s.x, s.y + s.h, s.z, s.w, h, s.d, 'clip')));
}

/* ---------------- 대칭 ---------------- */

const FLIP_DIR = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' };
/** rotY가 없어도 방향이 있는 장식(0으로 친다) */
const FACING_TYPES = new Set(['sign', 'banner', 'vent', 'loadingArm', 'crateStack']);
const noNegZero = (v) => (v === 0 ? 0 : v);

/** 스폰처럼 {x,z[,y,rotY]}만 있는 점 */
const isBarePoint = (o) => o.type === undefined && o.w === undefined && o.target === undefined && o.vel === undefined && o.to === undefined && o.id === undefined && o.axis === undefined;

function flipYaw(rotY, sx, sz) {
  const a = toRad(rotY || 0);
  const out = Math.atan2(sx * Math.sin(a), sz * Math.cos(a));
  return out <= -Math.PI + 1e-9 ? Math.PI : noNegZero(out);
}

function flipVec(v, sx, sz) {
  return Array.isArray(v) ? [noNegZero(v[0] * sx), v[1], noNegZero(v[2] * sz)] : v;
}

function flipOne(o, sx, sz, suffix) {
  if (!o || typeof o !== 'object') return o;
  const c = { ...o };
  if (typeof c.x === 'number') c.x = noNegZero(c.x * sx);
  if (typeof c.z === 'number') c.z = noNegZero(c.z * sz);
  if (typeof c.dir === 'string' && FLIP_DIR[c.dir]) {
    const onX = c.dir.endsWith('x');
    if ((onX && sx < 0) || (!onX && sz < 0)) c.dir = FLIP_DIR[c.dir];
  }
  for (const key of ['from', 'target', 'vel']) if (c[key]) c[key] = flipVec(c[key], sx, sz);
  if (Array.isArray(c.to)) c.to = flipVec(c.to, sx, sz);
  else if (c.to && typeof c.to === 'object') {
    c.to = { ...c.to, x: noNegZero(c.to.x * sx), z: noNegZero(c.to.z * sz) };
    if (c.to.rotY !== undefined) c.to.rotY = flipYaw(c.to.rotY, sx, sz);
  }
  if (c.rotY !== undefined || FACING_TYPES.has(c.type) || isBarePoint(c)) c.rotY = flipYaw(c.rotY, sx, sz);
  // 움직이는 지형(movers): 뒤집힌 축으로 움직이면 가는 방향도 뒤집는다
  if (typeof c.dist === 'number' && ((c.axis === 'x' && sx < 0) || (c.axis === 'z' && sz < 0))) c.dist = noNegZero(-c.dist);
  if (c.id !== undefined && c.id !== null) c.id = `${c.id}${suffix}`;
  return c;
}

const flipList = (list, sx, sz, suffix) => flatten(list).map((o) => flipOne(o, sx, sz, suffix));

/** x → -x로 뒤집은 복사본 (원본은 포함하지 않는다) */
export function mirrorX(list) { return flipList(list, -1, 1, '_mx'); }

/** z → -z로 뒤집은 복사본 (원본은 포함하지 않는다) */
export function mirrorZ(list) { return flipList(list, 1, -1, '_mz'); }

/**
 * 원점을 중심으로 180° 돌린 복사본 (원본은 포함하지 않는다). 양 팀이 공정한 맵의 기본 대칭이다.
 * solids·decor·pads·portals·secrets·props·spawns를 모두 받는다. 경사로 방향·rotY·target·vel·to를 함께 뒤집고,
 * 비밀 스팟 id에는 꼬리표(_mx·_mz·_r)를 붙여 겹치지 않게 한다.
 */
export function rotate180(list) { return flipList(list, -1, -1, '_r'); }
