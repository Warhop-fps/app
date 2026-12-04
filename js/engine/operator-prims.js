/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 장비·머리 모양·소품을 만드는 정점색 지오메트리 도우미. 모서리를 깎은 상자, 원기둥, 구 껍질, 길을 따라가는 관,
 *          돌려 만든 모양과 그것들을 한 덩어리로 합치는 merge를 준다. 정점마다 색과 표면 종류(fx)를 싣는다.
 */
/*
 * 좌표는 모두 아바타 공간(발바닥 원점, 정면 -Z, 오른쪽 +X, 미터)의 바인드 자세(T자)다.
 * 색 칸(hex)에는 숫자·'#RRGGBB' 또는 paint(hex, FX.…)가 준 { c, fx }를 넣는다. fx는 대원 재질(engine/operator-model.js)이 읽는 표면 종류다.
 *   FX.PLAIN 0 무광 / CLOTH 1 전투복 천(직접 만든 얼룩 무늬 + 결) / GLOSS 2 유리·렌즈(하이라이트) / GLOW 3 스스로 빛남 /
 *   SKIN 4 살 / HAIR 5 머리카락(결 따라 흐르는 윤기) / METAL 6 금속(강한 하이라이트) / WEAVE 7 장비 천(결만)
 */
import * as THREE from 'three';

export const TAU = Math.PI * 2;

export const FX = Object.freeze({ PLAIN: 0, CLOTH: 1, GLOSS: 2, GLOW: 3, SKIN: 4, HAIR: 5, METAL: 6, WEAVE: 7 });

/** 색 + 표면 종류 */
export const paint = (hex, fx = FX.PLAIN) => ({ c: hex && hex.c !== undefined ? hex.c : hex, fx });
export const glow = (hex) => paint(hex, FX.GLOW);
export const gloss = (hex) => paint(hex, FX.GLOSS);
export const metal = (hex) => paint(hex, FX.METAL);
export const weave = (hex) => paint(hex, FX.WEAVE);
export const hair = (hex) => paint(hex, FX.HAIR);

/** 지오메트리의 모든 정점에 색과 표면 종류를 칠한다 */
export function colored(geo, hex) {
  const fx = hex && hex.c !== undefined ? hex.fx : FX.PLAIN;
  const c = new THREE.Color(hex && hex.c !== undefined ? hex.c : hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3), fa = new Float32Array(n);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; fa[i] = fx; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  geo.setAttribute('fx', new THREE.BufferAttribute(fa, 1));
  return geo;
}

/** 모서리를 깎지 않는 가장 얇은 치수(m). 이보다 얇은 판·줄은 그냥 상자로 둔다 */
const BEVEL_MIN = 0.016, BEVEL_MAX = 0.011;

/**
 * 모서리를 깎은 상자(가운데 원점). 면 6 + 모서리 12 + 꼭짓점 8, 면마다 법선이 따로라 깎은 모서리가 빛을 받는다.
 * 깎는 폭은 가장 얇은 치수의 22%(최대 1.1 cm). 날 선 상자가 장난감처럼 보이는 것을 막는다.
 */
export function chamferBox(w, h, d, bevel) {
  const thin = Math.min(w, h, d);
  if (thin < BEVEL_MIN || bevel === 0) return new THREE.BoxGeometry(w, h, d);
  const b = bevel || Math.min(BEVEL_MAX, thin * 0.22);
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const pos = [];
  const P = (sx, sy, sz, axis) => axis === 0 ? [sx * hx, sy * (hy - b), sz * (hz - b)] : axis === 1 ? [sx * (hx - b), sy * hy, sz * (hz - b)] : [sx * (hx - b), sy * (hy - b), sz * hz];
  // 볼록한 다각형(점들이 한 평면)을 바깥을 보게 부채꼴로 나눠 넣는다
  const face = (pts) => {
    const [a, c, e] = pts;
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const out = nx * cx + ny * cy + nz * cz >= 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const tri = out ? [pts[0], pts[i], pts[i + 1]] : [pts[0], pts[i + 1], pts[i]];
      for (const p of tri) pos.push(p[0], p[1], p[2]);
    }
  };
  const S = [1, -1];
  // 면: 축마다 ±면(네 꼭짓점을 돌아가는 순서로)
  for (const s of S) {
    face([P(s, 1, 1, 0), P(s, 1, -1, 0), P(s, -1, -1, 0), P(s, -1, 1, 0)]);
    face([P(1, s, 1, 1), P(1, s, -1, 1), P(-1, s, -1, 1), P(-1, s, 1, 1)]);
    face([P(1, 1, s, 2), P(1, -1, s, 2), P(-1, -1, s, 2), P(-1, 1, s, 2)]);
  }
  // 모서리: X·Y·Z 방향 모서리마다 두 면 사이의 띠
  for (const a of S) for (const c of S) {
    face([P(-1, a, c, 1), P(1, a, c, 1), P(1, a, c, 2), P(-1, a, c, 2)]);
    face([P(a, -1, c, 0), P(a, 1, c, 0), P(a, 1, c, 2), P(a, -1, c, 2)]);
    face([P(a, c, -1, 0), P(a, c, 1, 0), P(a, c, 1, 1), P(a, c, -1, 1)]);
  }
  // 꼭짓점: 세 면이 만나는 작은 삼각형
  for (const sx of S) for (const sy of S) for (const sz of S) face([P(sx, sy, sz, 0), P(sx, sy, sz, 1), P(sx, sy, sz, 2)]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();   // 색인이 없어 면마다 평평한 법선이 된다
  return g;
}

/** 모서리를 깎은 상자를 (x, y, z)에 놓는다 */
export function box(w, h, d, x, y, z, hex, bevel) {
  const g = chamferBox(w, h, d, bevel);
  g.translate(x, y, z);
  return colored(g, hex);
}

/**
 * 높이를 hs칸(기본 5 cm마다)으로 나눈 상자(모서리는 깎지 않는다). 조끼 판·배낭처럼 큰 판에 쓴다.
 * 장비를 실제 몸에 맞춰 옮길 때(engine/operator-fit.js) 높이마다 앞뒤로 다르게 밀리는데, 나눈 판은 그 굴곡을 따라 휘어
 * 판 위의 띠·주머니가 판 속으로 묻히거나 떠 보이지 않는다
 */
export function slab(w, h, d, x, y, z, hex, hs = Math.max(1, Math.round(h / 0.05))) {
  const g = new THREE.BoxGeometry(w, h, d, 1, hs, 1);
  g.translate(x, y, z);
  return colored(g, hex);
}

/** 정점색 지오메트리 여러 개 → 색인 지오메트리 하나(원본은 버린다). 색·표면 종류(fx)가 없는 것은 0으로 채운다 */
export function merge(geos) {
  let vc = 0, ic = 0;
  for (const g of geos) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), col = new Float32Array(vc * 3), fx = new Float32Array(vc), idx = new Uint32Array(ic);
  let vo = 0, io = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, vo * 3);
    if (g.attributes.fx) fx.set(g.attributes.fx.array, vo);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo;
    else for (let i = 0; i < n; i++) idx[io++] = i + vo;
    vo += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('fx', new THREE.BufferAttribute(fx, 1));
  out.setIndex(new THREE.BufferAttribute(vc < 65536 ? new Uint16Array(idx) : idx, 1));
  out.computeBoundingSphere();
  return out;
}

export const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
};
/** 돌린 상자: (x,y,z)에 놓고 자기 중심으로 rx·ry·rz만큼 돌린다 */
export const rbox = (w, h, d, x, y, z, rx, ry, rz, hex, bevel) => place(box(w, h, d, 0, 0, 0, hex, bevel), x, y, z, rx, ry, rz);
/** 부품 묶음을 한 덩어리로 놓는다(묶음 원점 기준 회전) */
export const group = (parts, x, y, z, rx = 0, ry = 0, rz = 0) => place(merge(parts), x, y, z, rx, ry, rz);
/** 세운 원기둥. t0·tl로 일부만 두르면 그 사이가 트인다(0 = 뒤 +Z, π = 앞 -Z) */
export function cyl(rTop, rBot, h, seg, x, y, z, hex, open = false, t0 = 0, tl = TAU) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open, t0, tl);
  g.translate(x, y, z);
  return colored(g, hex);
}
/** 좌우(X축)로 누운 원기둥 */
export function cylX(r, len, seg, x, y, z, hex) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return colored(g, hex);
}
/** 앞뒤(Z축)로 누운 원기둥. r1을 주면 앞(-Z) 반지름이 r, 뒤가 r1인 원뿔대 */
export function cylZ(r, len, seg, x, y, z, hex, r1 = r) {
  const g = new THREE.CylinderGeometry(r1, r, len, seg);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return colored(g, hex);
}
/** 구의 일부(φ: 0 = 왼쪽 -X, π/2 = 뒤, π = 오른쪽, 3π/2 = 앞 / θ: 0 = 꼭대기)를 늘리고 옮긴다 */
export function shell(r, ws, hs, p0, pl, t0, tl, sx, sy, sz, x, y, z, hex) {
  const g = new THREE.SphereGeometry(r, ws, hs, p0, pl, t0, tl);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return colored(g, hex);
}
/** 타원체(반지름 rx·ry·rz) */
export const ball = (rx, ry, rz, x, y, z, hex, ws = 10, hs = 7) => shell(1, ws, hs, 0, TAU, 0, Math.PI, rx, ry, rz, x, y, z, hex);
/** 안쪽 면(감는 순서·법선 뒤집기). 트인 후드 안감처럼 안에서 보이는 면에 쓴다 */
export function flipped(g) {
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const n = g.attributes.normal.array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return g;
}
/** 지오메트리의 -Z를 D로, -Y를 E로 돌려 pos에 놓는다 */
export function aimGeo(geo, pos, D, E) {
  const d = new THREE.Vector3(D[0], D[1], D[2]).normalize();
  const e = new THREE.Vector3(E[0], E[1], E[2]);
  e.addScaledVector(d, -e.dot(d)).normalize();
  const z = d.clone().negate(), y = e.clone().negate(), x = new THREE.Vector3().crossVectors(y, z);
  geo.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos[0], pos[1], pos[2]));
  return geo;
}
/** a에서 b까지 이어진 가는 막대(안테나·마이크 대). X축과 나란한 막대에는 쓰지 말 것 */
export function rod(a, b, t, hex) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return aimGeo(box(t, t, len, 0, 0, 0, hex, 0), mid, d, [1, 0, 0]);
}
/** 색을 섞는다(k = 0이면 a, 1이면 b) */
export const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();

/**
 * 길(points)을 따라가는 관. radii = 점마다 반지름(숫자 하나면 모두 같다), flat = 단면의 위아래 눌림 비율(1 = 원).
 * n0 = 첫 단면의 넓은 쪽 방향(기본 +X). flat으로 누른 납작한 띠(헤드셋 띠·끈)가 어느 쪽으로 넓을지 정한다.
 * 포니테일·땋은 머리·케이블·끈·망토 자락에 쓴다. 양 끝은 막는다.
 */
export function tube(points, radii, seg, hex, flat = 1, n0 = null) {
  const n = points.length;
  const R = (i) => (Array.isArray(radii) ? radii[Math.min(i, radii.length - 1)] : radii);
  const P = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const pos = [], idx = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), prevN = n0 ? new THREE.Vector3(n0[0], n0[1], n0[2]) : new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < n; i++) {
    T.subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]).normalize();
    // 앞 단면의 법선을 접선에 수직이 되게 눕혀 이어 간다(꼬이지 않게)
    N.copy(prevN).addScaledVector(T, -prevN.dot(T));
    if (N.lengthSq() < 1e-6) N.set(0, 0, 1).addScaledVector(T, -T.z);
    N.normalize();
    B.crossVectors(T, N);
    prevN.copy(N);
    const r = R(i);
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * TAU, c = Math.cos(a) * r, s = Math.sin(a) * r * flat;
      pos.push(P[i].x + N.x * c + B.x * s, P[i].y + N.y * c + B.y * s, P[i].z + N.z * c + B.z * s);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * seg + k, b = i * seg + (k + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  // 끝 막기
  const cap = (i, flip) => {
    const c = pos.length / 3;
    pos.push(P[i].x, P[i].y, P[i].z);
    for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + (k + 1) % seg; if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  };
  cap(0, true); cap(n - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return colored(g, hex);
}

/** Y축으로 돌려 만든 모양. profile = [[반지름, 높이], …] 아래에서 위로. sx·sz로 납작하게 늘릴 수 있다 */
export function lathe(profile, seg, x, y, z, hex, sx = 1, sz = 1, p0 = 0, pl = TAU) {
  const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg, p0, pl);
  g.scale(sx, 1, sz);
  g.translate(x, y, z);
  return colored(g, hex);
}

/**
 * 휜 판(천 자락·망토·견장). 가로 w, 세로 h의 판을 cols×rows로 나누고 fn(u, v) → [dx, dy, dz]만큼 밀어 모양을 낸다(u·v = -0.5..0.5).
 * 양면이 보이게 앞뒤 면을 모두 만든다.
 */
export function sheet(w, h, cols, rows, fn, hex) {
  const g = new THREE.PlaneGeometry(w, h, cols, rows);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w, v = p.getY(i) / h;
    const d = fn(u, v);
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  g.computeVertexNormals();
  const back = g.clone();
  flipped(back);
  return colored(merge([colored(g, 0), colored(back, 0)]), hex);
}

/**
 * 얼룩 칠(위장 천·잎 뭉치): 정점마다 그 자리로 정한 의사 난수로 hexes의 이웃한 두 색 사이를 고른다. 표면 종류(fx)는 그대로 둔다.
 * 같은 자리는 같은 색이라 양면 판의 앞뒤가 같은 얼룩이 된다.
 */
export function mottled(geo, hexes) {
  const cs = hexes.map((h) => new THREE.Color(h && h.c !== undefined ? h.c : h)), t = new THREE.Color();
  const p = geo.attributes.position, col = geo.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const v = Math.sin(Math.round(p.getX(i) * 1000) * 12.9898 + Math.round(p.getY(i) * 1000) * 78.233 + Math.round(p.getZ(i) * 1000) * 37.719) * 43758.5453;
    const r = (v - Math.floor(v)) * (cs.length - 1), k = Math.min(cs.length - 2, Math.floor(r));
    t.copy(cs[k]).lerp(cs[k + 1], r - k);
    col.setXYZ(i, t.r, t.g, t.b);
  }
  col.needsUpdate = true;
  return geo;
}

/** X축(T자 팔)을 감싸는 얇은 띠. 단면은 타원(ry 위아래, rz 앞뒤). t0·tl로 일부만 두르면 휜 판이 된다(t0 = 3π/2 근처가 T자 위 = 팔을 내리면 바깥) */
export function wrapX(cx, cy, cz, ry, rz, len, hex, t0 = 0, tl = TAU) {
  const g = new THREE.CylinderGeometry(1, 1, len, 18, 1, true, t0, tl);
  g.rotateZ(-Math.PI / 2);   // 높이 축 Y → X. 원래 x = sinθ → -y, z = cosθ
  g.scale(1, ry, rz);
  g.translate(cx, cy, cz);
  return colored(g, hex);
}
/** Y축(머리·허리·다리)을 감싸는 얇은 띠. rx 좌우, rz 앞뒤. t0·tl로 일부만 두른다(0 = 뒤 +Z, π = 앞 -Z) */
export function wrapY(cx, cy, cz, rx, rz, h, hex, t0 = 0, tl = TAU) {
  const g = new THREE.CylinderGeometry(1, 1, h, 24, 1, true, t0, tl);
  g.scale(rx, 1, rz);
  g.translate(cx, cy, cz);
  return colored(g, hex);
}
