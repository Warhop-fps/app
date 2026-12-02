/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원의 머리카락과 얼굴 꾸밈(가는 눈썹·속눈썹·입술)을 직접 만든 지오메트리로 붙인다. 머리 모양은 대원 모양 표(operator-look.js)의 hair가 고른다.
 */
/*
 *   hairOf(look, colors) → [[뼈 이름, BufferGeometry], …]   (없으면 빈 배열)
 * 좌표는 원본 체형의 바인드 자세다(머리 중심 0, 1.632, -0.058 / 머리 꼭대기 1.755 / 뒤통수 z 0.06 / 코끝 z -0.168 / 폭 ±0.103).
 * 붙인 뒤 몸과 같은 체형 보정(operator-build.js)을 거치므로 여성 체형의 작은 머리에도 그대로 맞는다.
 * 머리카락은 머리뼈에 통째로 붙는다(흔들림 계산 없음, 그리기 호출을 늘리지 않는다). 결과 윤기는 대원 재질의 HAIR 표면이 낸다.
 */
import * as THREE from 'three';
import { TAU, FX, paint, colored, box, merge, rbox, cyl, ball, tube } from './operator-prims.js';
import { HAIR_COLORS, FIXED_COLORS } from './operator-look.js';

const HX = 0, HY = 1.636, HZ = -0.054;

/** 머리를 덮는 머리카락 덮개: 타원 반구를 뒤로 기울여 이마선은 올리고 뒤통수는 내린다 */
function scalp(hex, { rx = 0.109, ry = 0.127, rz = 0.119, tilt = 0.6, theta = 0.5, y = HY, z = HZ } = {}) {
  const g = new THREE.SphereGeometry(1, 16, 7, 0, TAU, 0, Math.PI * theta);
  g.scale(rx, ry, rz);
  g.rotateX(tilt);
  g.translate(HX, y, z);
  return colored(g, hex);
}

/** 뒤와 옆을 두르는 머리 자락(y0~y1). open = 얼굴 쪽 트임 반각, taper = 아래가 안으로 말리는 양 */
function curtain(hex, y0, y1, open, taper = 0.008, r = 0.113) {
  return cyl(r, r - taper, y1 - y0, 14, HX, (y0 + y1) / 2, HZ + 0.004, hex, true, Math.PI + open, TAU - 2 * open);
}

/** 이마를 덮는 앞머리: 머리 덮개보다 조금 큰 타원 껍질의 앞쪽 띠(phi 시작·길이, theta 시작·길이는 π 배수) */
function fringe(hex, p0, pl, t0, tl) {
  const g = new THREE.SphereGeometry(1, 8, 3, p0, pl, Math.PI * t0, Math.PI * tl);
  g.scale(0.113, 0.134, 0.125);
  g.translate(HX, HY, HZ);
  return colored(g, hex);
}

/** 귀 앞으로 내려온 옆머리(s = 1 오른쪽, -1 왼쪽) */
const sideLock = (hex, s, y1 = 1.56, r = 0.015) => tube([[s * 0.094, 1.7, -0.118], [s * 0.103, 1.65, -0.122], [s * 0.102, 1.6, -0.112], [s * 0.096, y1, -0.1]], [r * 0.8, r, r, r * 0.5], 6, hex, 0.6);

const STYLES = {
  /** 낮게 묶은 머리: 덮개 + 옆머리 + 목덜미에서 등으로 내려오는 묶음 */
  lowTail: (h, c) => [
    scalp(h),
    sideLock(h, 1), sideLock(h, -1),
    curtain(h, 1.575, 1.65, 1.35),
    tube([[0, 1.6, 0.04], [0, 1.575, 0.082], [0, 1.51, 0.094], [0, 1.44, 0.088], [0, 1.385, 0.08]], [0.03, 0.034, 0.031, 0.024, 0.008], 8, h),
    cyl(0.03, 0.03, 0.014, 8, 0, 1.578, 0.079, c.accent)
  ],
  /** 모자 뒤로 뺀 긴 포니테일: 모자 아래로 보이는 뒷머리 + 높이 묶어 길게 늘어뜨린 묶음 */
  capTail: (h, c) => [
    curtain(h, 1.56, 1.67, 1.2),
    sideLock(h, 1, 1.585), sideLock(h, -1, 1.585),
    tube([[0, 1.695, 0.045], [0, 1.712, 0.1], [0, 1.685, 0.148], [0, 1.61, 0.172], [0, 1.51, 0.168], [0, 1.42, 0.152], [0, 1.345, 0.138]], [0.024, 0.033, 0.036, 0.033, 0.028, 0.02, 0.007], 8, h),
    cyl(0.027, 0.027, 0.014, 8, 0, 1.708, 0.092, c.accent)
  ],
  /** 헬멧 안으로 넣은 머리: 목덜미의 작은 쪽머리만 보인다 */
  tucked: (h) => [
    ball(0.04, 0.034, 0.034, 0, 1.558, 0.046, h, 8, 6),
    sideLock(h, 1, 1.6, 0.011), sideLock(h, -1, 1.6, 0.011)
  ],
  /** 비대칭 단발: 한쪽으로 쓸어 넘긴 앞머리, 왼쪽은 턱선·오른쪽은 더 길게, 빛나는 가닥 하나(팀 강조색) */
  bob: (h, c) => [
    scalp(h, { ry: 0.131, tilt: 0.52 }),
    curtain(h, 1.535, 1.665, 1.18, 0.012, 0.116),
    // 쓸어 넘긴 앞머리(이마를 덮고 오른쪽으로 더 내려온다)
    fringe(h, Math.PI * 1.5 - 1.05, 1.5, 0.2, 0.2),
    fringe(h, Math.PI * 1.5 - 1.05, 0.7, 0.36, 0.1),
    // 오른쪽 긴 옆머리와 왼쪽 짧은 옆머리
    tube([[0.09, 1.71, -0.125], [0.106, 1.64, -0.128], [0.104, 1.56, -0.124], [0.092, 1.495, -0.118]], [0.016, 0.022, 0.02, 0.008], 6, h, 0.55),
    tube([[-0.092, 1.7, -0.12], [-0.105, 1.64, -0.118], [-0.1, 1.575, -0.108]], [0.014, 0.018, 0.008], 6, h, 0.55),
    // 빛나는 가닥
    tube([[0.07, 1.735, -0.138], [0.108, 1.665, -0.14], [0.112, 1.58, -0.136], [0.099, 1.5, -0.128]], [0.006, 0.008, 0.008, 0.004], 5, paint(c.strobe, FX.GLOW))
  ],
  /** 뒤로 날린 짧은 머리(돌풍): 머리띠 위 정수리에서 뒤로 뻗어 뒤통수 밖으로 흩날리는 가닥, 짧은 옆머리와 목덜미 */
  swept: (h) => [
    scalp(h, { ry: 0.125, tilt: 0.5 }),
    ...[[-0.062, 0.11], [-0.024, 0.135], [0.016, 0.13], [0.056, 0.105]].map(([x, back]) =>
      tube([[x * 0.8, 1.748, -0.045], [x, 1.754, 0.02], [x * 1.15, 1.738, 0.08], [x * 1.3, 1.728, back]], [0.026, 0.028, 0.017, 0.004], 6, h, 0.55)),
    tube([[-0.072, 1.69, -0.15], [-0.097, 1.655, -0.14], [-0.1, 1.615, -0.126]], [0.009, 0.01, 0.004], 5, h, 0.6),   // 왼쪽 관자놀이로 내려온 앞머리
    sideLock(h, 1, 1.605, 0.009),
    curtain(h, 1.595, 1.655, 1.4, 0.01)
  ],
  /** 짧게 친 머리(벡터): 머리에 붙은 짧은 덮개, 이마선은 높고 옆은 짧다 */
  crop: (h) => [
    scalp(h, { rx: 0.107, ry: 0.127, rz: 0.118, tilt: 0.42, theta: 0.47 })
  ]
};

export const HAIR_STYLES = Object.freeze(Object.keys(STYLES));

/** 여성 얼굴 꾸밈: 가는 눈썹, 속눈썹, 입술 */
function faceF(look) {
  const brow = new THREE.Color(HAIR_COLORS[look.hairColor] || FIXED_COLORS.brow).lerp(new THREE.Color(0x1a1412), 0.35).getHex();
  const lip = new THREE.Color(look.skin || FIXED_COLORS.skin).lerp(new THREE.Color(0xa23a3a), 0.42).getHex();
  const out = [box(0.03, 0.007, 0.01, 0, 1.541, -0.149, lip, 0), box(0.022, 0.005, 0.01, 0, 1.534, -0.147, lip, 0)];
  for (const s of [1, -1]) {
    out.push(rbox(0.042, 0.0055, 0.008, s * 0.037, 1.653, -0.161, 0, s * -0.32, s * -0.16, brow, 0));
    out.push(rbox(0.032, 0.005, 0.008, s * 0.036, 1.6425, -0.152, 0, s * -0.3, s * -0.06, 0x120f0e, 0));
  }
  return out;
}

/**
 * 대원 모양 → 머리카락·얼굴 꾸밈 [[뼈 이름, 지오메트리], …]. colors = gearOf와 같은 색 묶음(accent·strobe는 팀 색 자리표시).
 */
export function hairOf(look, colors) {
  const parts = [];
  const style = look.hair && STYLES[look.hair];
  if (look.hair && !style) throw new Error('모르는 머리 모양: ' + look.hair); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  if (style) parts.push(...style(paint(HAIR_COLORS[look.hairColor] || HAIR_COLORS.black, FX.HAIR), colors));
  if (look.head === 'bareF') parts.push(...faceF(look));
  return parts.length ? [['Head', merge(parts)]] : [];
}
