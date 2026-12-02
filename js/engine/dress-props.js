/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 꾸밈 소품의 모양(충돌 없음). 상자·원통 몇 개로 만든 낮은 폴리곤 모형을 정점색과 함께 한 배치에 합친다.
 *          소품이 몇 개든 맵 하나에 메시 하나(그리기 호출 하나)다.
 */
/**
 * Warhop — 꾸밈 소품 모양
 *
 *   const kit = createPropKit(batch);          // batch = new GeoBatch({ colors: true })
 *   kit.add({ type: 'car', x, y, z, rotY, color })   모르는 type이면 false
 *   PROP_TYPES                                  쓸 수 있는 이름 목록
 *
 * 규약: x·z = 바닥 중심, y = 바닥 높이, rotY = three.js rotation.y(0이면 앞면이 +z). 벽에 붙는 소품은 뒷면이 원점이고 +z로 튀어나온다.
 * 충돌이 없으므로 사람이 지나다니는 자리에는 몸을 가릴 만큼 큰 소품을 두지 않는다(docs/MAP_GUIDE.md 14절).
 */
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4(), mParent = new THREE.Matrix4();
const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
const cBase = new THREE.Color(), cTmp = new THREE.Color();

function seeded(x, z, salt = 0) {
  let a = (Math.round(x * 64) * 73856093) ^ (Math.round(z * 64) * 19349663) ^ (salt * 83492791);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {import('./geom.js').GeoBatch} batch 정점색 배치
 */
export function createPropKit(batch) {
  let count = 0;

  /** 조각 하나: 아래쪽 정점을 어둡게 칠해(shade) 조명이 없어도 덩어리감이 난다 */
  function piece(geo, color, shade = 0.74) {
    const p = geo.attributes.position;
    geo.computeBoundingBox();
    const y0 = geo.boundingBox.min.y, span = Math.max(1e-6, geo.boundingBox.max.y - y0);
    const col = new Float32Array(p.count * 3);
    cBase.set(color);
    for (let i = 0; i < p.count; i++) {
      const k = shade + (1 - shade) * ((p.getY(i) - y0) / span);
      col[i * 3] = cBase.r * k; col[i * 3 + 1] = cBase.g * k; col[i * 3 + 2] = cBase.b * k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    batch.addGeometry(geo, m4);
    geo.dispose();
  }
  const place = (lx, ly, lz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    m4.compose(v.set(lx, ly, lz), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz)).premultiply(mParent);
  };
  /** 상자: (lx, ly, lz) = 바닥 중심 */
  const box = (lx, ly, lz, w, h, d, color, ry = 0, shade) => { place(lx, ly + h / 2, lz, 0, ry, 0); piece(new THREE.BoxGeometry(w, h, d), color, shade); };
  /** 세로 원통: 바닥 중심 */
  const cyl = (lx, ly, lz, r, h, color, seg = 10, rTop = r, shade) => { place(lx, ly + h / 2, lz); piece(new THREE.CylinderGeometry(rTop, r, h, seg), color, shade); };
  /** x축으로 누운 원통(바퀴): 중심 */
  const wheel = (lx, ly, lz, r, w, color) => { place(lx, ly, lz, 0, 0, Math.PI / 2); piece(new THREE.CylinderGeometry(r, r, w, 10), color, 0.6); };
  /** 두 점 사이 막대 */
  const rod = (a, b, r, color) => {
    const dir = v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = dir.length() || 0.001;
    q.setFromUnitVectors(UP, dir.clone().divideScalar(len));
    m4.compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, s.set(1, 1, 1)).premultiply(mParent);
    piece(new THREE.CylinderGeometry(r, r, len, 5), color, 0.9);
  };
  /** 울퉁불퉁한 덩어리(나무 잎, 자루) */
  const blob = (lx, ly, lz, rx, ry, rz, color, shade = 0.6) => { place(lx, ly, lz, 0, 0, 0, rx, ry, rz); piece(new THREE.IcosahedronGeometry(1, 1), color, shade); };

  const TYPES = {
    /** 실외기: 벽에 붙는다 */
    acUnit(o) {
      box(0, 0, 0.18, 0.86, 0.6, 0.32, '#c9c6bc');
      box(-0.1, 0.08, 0.345, 0.5, 0.44, 0.012, '#3a3d40', 0, 0.9);
      box(0.3, 0.08, 0.345, 0.14, 0.44, 0.012, '#8e8c84', 0, 0.9);
      box(-0.3, -0.06, 0.16, 0.05, 0.06, 0.34, '#5a5d60');
      box(0.3, -0.06, 0.16, 0.05, 0.06, 0.34, '#5a5d60');
      rod([0.36, 0.2, 0.04], [0.36, -(o.drop ?? 1.2), 0.04], 0.018, '#2c2c2c');
    },
    /** 분전함과 전선관 */
    junction(o) {
      box(0, 0, 0.06, 0.42, 0.56, 0.12, '#7d8288');
      box(0, 0.06, 0.125, 0.3, 0.4, 0.008, '#6a6f75', 0, 0.9);
      rod([0, 0.56, 0.04], [0, 0.56 + (o.up ?? 1.4), 0.04], 0.022, '#6d7175');
      rod([-0.12, 0, 0.04], [-0.12, -(o.down ?? 0.6), 0.04], 0.018, '#6d7175');
    },
    /** 가스 계량기 */
    meter() {
      box(0, 0, 0.1, 0.3, 0.34, 0.16, '#a9a48f');
      rod([-0.1, 0.34, 0.08], [-0.1, 0.7, 0.08], 0.02, '#b8a23a');
      rod([0.1, 0.34, 0.08], [0.1, 0.9, 0.08], 0.02, '#b8a23a');
      rod([0.1, 0.9, 0.08], [0.1, 0.9, 0], 0.02, '#b8a23a');
    },
    /** 방범 카메라 */
    camera() {
      rod([0, 0, 0], [0, -0.06, 0.26], 0.018, '#d8d8d2');
      place(0, -0.1, 0.34, 0.35, 0, 0); piece(new THREE.BoxGeometry(0.12, 0.11, 0.26), '#e2e2dc');
      place(0, -0.145, 0.46, 0.35, 0, 0); piece(new THREE.BoxGeometry(0.08, 0.07, 0.02), '#1a1c1e', 0.9);
    },
    /** 벽등(불빛 없음) */
    lamp() {
      rod([0, 0, 0], [0, 0.05, 0.3], 0.016, '#2e2f31');
      cyl(0, -0.12, 0.3, 0.16, 0.14, '#3a3c3e', 8, 0.05);
      cyl(0, -0.15, 0.3, 0.07, 0.04, '#ffe7b0', 6, 0.07, 1);
    },
    /** 낮은 팰릿 */
    pallet() {
      for (const z of [-0.42, 0, 0.42]) box(0, 0, z, 1.2, 0.09, 0.1, '#8b6f47');
      for (let i = 0; i < 5; i++) box(-0.5 + i * 0.25, 0.09, 0, 0.16, 0.025, 1.0, i % 2 ? '#9a7b4f' : '#86683f', 0, 0.9);
    },
    /** 쓰레기 자루 더미 */
    bags(o) {
      const R = seeded(o.x, o.z, 5), n = o.n ?? 3;
      for (let i = 0; i < n; i++) {
        const a = R() * 6.28, d = i ? 0.22 + R() * 0.2 : 0;
        blob(Math.cos(a) * d, 0.17 + (i === n - 1 && n > 2 ? 0.16 : 0), Math.sin(a) * d, 0.24 + R() * 0.06, 0.2 + R() * 0.05, 0.24 + R() * 0.06, R() < 0.7 ? '#23262a' : '#3b5a7a');
      }
    },
    /** 접어 쌓은 종이 상자 */
    cardboard(o) {
      const R = seeded(o.x, o.z, 6);
      for (let i = 0; i < (o.n ?? 3); i++) box((R() - 0.5) * 0.12, i * 0.045, (R() - 0.5) * 0.12, 0.7 + R() * 0.2, 0.04, 0.5 + R() * 0.15, i % 2 ? '#a98556' : '#b8935f', (R() - 0.5) * 0.5, 0.9);
    },
    /** 눕힌 타이어 */
    tire() { cyl(0, 0, 0, 0.33, 0.2, '#1c1c1e', 12, 0.33, 0.7); cyl(0, 0.18, 0, 0.19, 0.03, '#0c0c0d', 10, 0.19, 1); },
    /** 승용차 */
    car(o) {
      const c = o.color || '#7c8894';
      box(0, 0.28, 0, 1.76, 0.55, 4.2, c);
      box(0, 0.83, -0.15, 1.6, 0.5, 2.1, c);
      box(0, 0.87, -0.15, 1.62, 0.36, 1.7, '#1c2630', 0, 0.9);
      box(0, 0.87, -0.15, 1.5, 0.37, 2.12, '#1c2630', 0, 0.9);
      box(0, 0.3, 2.105, 1.5, 0.16, 0.02, '#e8e2cc', 0, 0.95);
      box(0, 0.42, -2.105, 1.5, 0.12, 0.02, '#8a1f1a', 0, 0.95);
      for (const sx of [-0.84, 0.84]) for (const sz of [-1.32, 1.32]) wheel(sx, 0.32, sz, 0.32, 0.22, '#141416');
    },
    /** 1톤 트럭 */
    truck(o) {
      const c = o.color || '#e9e9e4';
      box(0, 0.45, 1.75, 1.8, 1.35, 1.5, c);
      box(0, 1.1, 1.85, 1.82, 0.5, 1.2, '#1c2630', 0, 0.9);
      box(0, 0.55, -0.75, 1.86, 0.14, 3.4, '#3a3c40');
      box(0, 0.69, -0.75, 1.9, o.box ? 1.7 : 0.38, 3.4, o.box ? (o.cargo || '#d7d2c4') : '#4a6a8a');
      for (const sx of [-0.88, 0.88]) for (const sz of [-1.7, 1.6]) wheel(sx, 0.36, sz, 0.36, 0.26, '#141416');
    },
    /** 전봇대: 완금, 애자, 변압기 */
    pole(o) {
      const h = o.h ?? 8.5;
      cyl(0, 0, 0, 0.13, h, '#6b6660', 8, 0.09);
      box(0, h - 0.9, 0, 2.2, 0.1, 0.1, '#55504a');
      box(0, h - 1.7, 0, 1.6, 0.1, 0.1, '#55504a');
      for (const x of [-1, -0.4, 0.4, 1]) cyl(x, h - 0.8, 0, 0.04, 0.14, '#d8d4c8', 5);
      if (o.transformer !== false) cyl(0.32, h - 3, 0, 0.26, 0.8, '#7f858a', 8);
    },
    /** 가로등(불빛 없음) */
    streetlight(o) {
      const h = o.h ?? 6;
      cyl(0, 0, 0, 0.09, h, '#4a4d50', 6, 0.06);
      rod([0, h, 0], [0, h + 0.25, 1.1], 0.04, '#4a4d50');
      box(0, h + 0.16, 1.2, 0.26, 0.09, 0.56, '#3a3d40');
      box(0, h + 0.15, 1.2, 0.18, 0.02, 0.42, '#ffeec0', 0, 1);
    },
    /** 옥상 안테나 */
    antenna(o) {
      const h = o.h ?? 3;
      cyl(0, 0, 0, 0.03, h, '#8a8d90', 5);
      for (let i = 0; i < 4; i++) rod([-0.5 + i * 0.07, h - 0.3 - i * 0.28, 0], [0.5 - i * 0.07, h - 0.3 - i * 0.28, 0], 0.012, '#9a9da0');
    },
    /** 위성 접시 */
    dish() {
      cyl(0, 0, 0, 0.03, 0.5, '#8a8d90', 5);
      place(0, 0.62, 0.08, -0.9, 0, 0); piece(new THREE.CylinderGeometry(0.42, 0.1, 0.12, 12), '#d9d9d4', 0.8);
      rod([0, 0.62, 0.08], [0, 0.86, 0.42], 0.012, '#8a8d90');
    },
    /** 옥상 물탱크 */
    tank(o) {
      const r = o.r ?? 0.9, h = o.h ?? 1.5, c = o.color || '#d9c56a';
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(sx * r * 0.6, 0, sz * r * 0.6, 0.08, 0.5, 0.08, '#5a5d60');
      cyl(0, 0.5, 0, r, h, c, 14);
      cyl(0, 0.5 + h, 0, r * 0.98, 0.16, c, 14, r * 0.3);
      cyl(0, 0.5 + h * 0.5, 0, r * 1.012, 0.05, '#8a7d44', 14);
    },
    /** 굴뚝·환기통 */
    stack(o) {
      const h = o.h ?? 1.2;
      cyl(0, 0, 0, 0.16, h, '#7a7d80', 8);
      cyl(0, h, 0, 0.26, 0.1, '#5e6164', 8, 0.08);
    },
    /** 넓은잎나무 */
    tree(o) {
      const h = o.h ?? 6, R = seeded(o.x, o.z, 8), c = o.color || (R() < 0.5 ? '#3f6a34' : '#4c7a3a');
      cyl(0, 0, 0, 0.16 + h * 0.012, h * 0.5, '#4a3a2a', 6, 0.1);
      blob(0, h * 0.68, 0, h * 0.3, h * 0.3, h * 0.3, c);
      blob(h * 0.16, h * 0.58, h * 0.1, h * 0.2, h * 0.19, h * 0.2, c);
      blob(-h * 0.15, h * 0.6, -h * 0.08, h * 0.19, h * 0.17, h * 0.19, cTmp.set(c).multiplyScalar(0.9).getStyle());
    },
    /** 덤불 */
    bush(o) { const r = o.r ?? 0.7; blob(0, r * 0.6, 0, r, r * 0.7, r, o.color || '#44683a'); },
    /** 드럼통 */
    drum(o) {
      const c = o.color || '#2f5f8a';
      cyl(0, 0, 0, 0.3, 0.88, c, 10);
      cyl(0, 0.28, 0, 0.31, 0.03, '#22272c', 10); cyl(0, 0.58, 0, 0.31, 0.03, '#22272c', 10);
    },
    /** 컨테이너 한 칸(먼 야적장용) */
    container(o) {
      const c = o.color || '#9b3a2e', L = o.long === false ? 6.06 : 12.2;
      box(0, 0, 0, 2.44, 2.6, L, c, 0, 0.8);
      for (const sx of [-1.2, 1.2]) for (const sz of [-L / 2 + 0.06, L / 2 - 0.06]) box(sx, 0, sz, 0.1, 2.62, 0.14, '#2b2d30');
    },
    /** 두 점 사이 울타리: to = [dx, dz] (자리 기준) */
    fence(o) {
      const [dx, dz] = o.to || [4, 0], len = Math.hypot(dx, dz), h = o.h ?? 1.8, n = Math.max(1, Math.round(len / 2.4));
      for (let i = 0; i <= n; i++) cyl((dx * i) / n, 0, (dz * i) / n, 0.035, h, '#6d7175', 5);
      for (const y of [h - 0.05, h * 0.5, 0.15]) rod([0, y, 0], [dx, y, dz], 0.018, '#7d8185');
    },
    /** 광고탑 */
    billboard(o) {
      const w = o.w ?? 6, h = o.h ?? 3, y = o.lift ?? 5;
      for (const x of [-w * 0.3, w * 0.3]) cyl(x, 0, 0, 0.12, y, '#4a4d50', 6);
      box(0, y, 0, w, h, 0.2, '#2e3136');
      box(0, y + 0.15, 0.11, w - 0.3, h - 0.3, 0.01, o.color || '#c9b98a', 0, 0.96);
    },
    /** 작은 배 */
    boat(o) {
      const c = o.color || '#31506a';
      box(0, 0, 0, 2.2, 0.9, 6.4, c);
      box(0, 0.9, -1.2, 1.6, 1.5, 2, '#d9d4c4');
      box(0, 1.5, -1.2, 1.62, 0.5, 1.7, '#1c2630', 0, 0.9);
      cyl(0, 2.4, -1.2, 0.04, 2.2, '#5a4a3a', 5);
    }
  };

  return {
    /** @returns {boolean} 그렸으면 true */
    add(o) {
      const fn = o && TYPES[o.type];
      if (!fn) return false;
      const sc = +o.scale > 0 ? +o.scale : 1;
      mParent.compose(new THREE.Vector3(+o.x || 0, +o.y || 0, +o.z || 0), new THREE.Quaternion().setFromAxisAngle(UP, +o.rotY || 0), new THREE.Vector3(sc, sc, sc));
      fn(o);
      count++;
      return true;
    },
    get count() { return count; }
  };
}

export const PROP_TYPES = Object.freeze(['acUnit', 'junction', 'meter', 'camera', 'lamp', 'pallet', 'bags', 'cardboard', 'tire', 'car', 'truck', 'pole', 'streetlight',
  'antenna', 'dish', 'tank', 'stack', 'tree', 'bush', 'drum', 'container', 'fence', 'billboard', 'boat']);
/** 벽에 붙는 소품(뒷면이 원점) */
export const WALL_PROPS = Object.freeze(['acUnit', 'junction', 'meter', 'camera', 'lamp']);
