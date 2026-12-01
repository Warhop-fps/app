/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 체형 보정(순수 계산). 같은 뼈대·같은 원본 몸을 바인드 자세에서 부드럽게 밀고 당겨 여성 체형·기계 체형을 만든다.
 *          three.js에 의존하지 않아 node 테스트에서 히트박스 안쪽에만 머무는지 바로 확인한다.
 */
/*
 * 원본 몸(남성 체형, SWAT)은 하나뿐이다. 체형은 공간을 휘는 함수 하나라서 몸·머리와 그 위에 붙는 장비·머리카락이 함께 움직인다
 * (조끼가 뜨거나 몸을 파고들지 않는다). 키·머리 높이는 바꾸지 않고, 바깥으로 늘리는 곳은 없다(엉덩이·가슴의 작은 부풀림도 원본 장비 폭 안쪽).
 * 그래서 히트박스(core/consts.js HITBOX)는 모든 체형이 같다.
 *
 * 좌표: 아바타 공간의 바인드 자세(T자, 팔이 ±X). 몸통 중심선 z ≈ -0.05, 팔 중심선 y ≈ 1.385·z ≈ -0.055, 다리 중심선 x ≈ ±0.105·z ≈ -0.048.
 *   BUILDS[이름] = {
 *     torsoX: [[높이, 좌우 배율], …]  몸통·목·머리의 좌우 폭(높이별, 사이는 곧게 잇는다)
 *     torsoZ: [[높이, 앞뒤 배율], …]  몸통의 앞뒤 두께
 *     arm:    [[어깨에서 손끝 쪽 |x|, 굵기 배율], …]
 *     leg:    [[높이, 굵기 배율], …]
 *     head:   머리 크기 배율, jaw: 턱 폭을 줄이는 양(0..0.2), bust: 가슴 앞 부풀림(m), foot: 발 길이 배율
 *   }
 */

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 종 모양(가운데 c에서 1, 폭 w 밖은 0) */
const bump = (x, c, w) => { const t = Math.abs(x - c) / w; return t >= 1 ? 0 : (1 - t * t) * (1 - t * t); };

/** 표 [[t, 값], …](t 오름차순)에서 t의 값. 표 밖은 끝값 */
export function profile(table, t) {
  if (t <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (t <= table[i][0]) {
      const [t0, v0] = table[i - 1], [t1, v1] = table[i];
      const k = (t - t0) / (t1 - t0);
      return lerp(v0, v1, k * k * (3 - 2 * k));
    }
  }
  return table[table.length - 1][1];
}

/** 몸통과 팔이 갈리는 곳(어깨 관절 x). 이보다 바깥은 팔이라 몸통 폭 배율 대신 그만큼 통째로 안으로 옮긴다 */
const SHOULDER_X = 0.15;
const ARM_Y = 1.385, ARM_Z = -0.055, TORSO_Z = -0.05, LEG_X = 0.105, LEG_Z = -0.048;
const HEAD_C = Object.freeze([0, 1.632, -0.058]);

export const BUILDS = Object.freeze({
  /** 원본 그대로 */
  m: null,
  /** 여성 체형: 좁은 어깨·잘록한 허리·가는 팔다리·작은 턱. 골반과 가슴은 원본 조끼 폭 안에서만 조금 부풀린다 */
  f: Object.freeze({
    torsoX: [[0.78, 1.0], [0.86, 1.03], [0.96, 0.95], [1.08, 0.84], [1.2, 0.87], [1.3, 0.9], [1.4, 0.89], [1.47, 0.88], [1.52, 0.84]],
    torsoZ: [[0.8, 0.98], [0.96, 0.92], [1.08, 0.86], [1.22, 0.92], [1.34, 0.94], [1.47, 0.9]],
    arm: [[0.15, 0.9], [0.24, 0.82], [0.34, 0.84], [0.5, 0.82], [0.62, 0.86], [0.8, 0.9]],
    leg: [[0.0, 0.94], [0.14, 0.92], [0.3, 0.88], [0.5, 0.9], [0.7, 0.93], [0.86, 1.0], [0.96, 1.0]],
    head: 0.965, jaw: 0.12, bust: 0.02, foot: 0.93
  }),
  /** 기계 체형: 관절(팔꿈치·무릎·허리·목)이 가늘게 드러나고 마디 가운데가 굵다 */
  mech: Object.freeze({
    torsoX: [[0.78, 0.96], [0.9, 0.9], [1.0, 0.7], [1.08, 0.62], [1.16, 0.84], [1.28, 1.0], [1.44, 1.0], [1.5, 0.7]],
    torsoZ: [[0.8, 0.94], [1.0, 0.72], [1.08, 0.66], [1.18, 0.9], [1.3, 1.0], [1.47, 0.94]],
    arm: [[0.15, 1.0], [0.22, 0.98], [0.3, 0.66], [0.345, 0.6], [0.4, 0.9], [0.52, 0.92], [0.6, 0.62], [0.66, 0.86], [0.8, 0.9]],
    leg: [[0.0, 1.0], [0.16, 0.96], [0.3, 0.9], [0.44, 0.66], [0.52, 0.62], [0.6, 0.9], [0.78, 0.96], [0.88, 0.8], [0.96, 1.0]],
    head: 1, jaw: 0, bust: 0, foot: 1
  })
});

export const BUILD_IDS = Object.freeze(Object.keys(BUILDS));

/**
 * 바인드 자세의 점 하나를 체형에 맞게 옮긴다. p·out = [x, y, z] 배열(o·oo부터 3칸). 원본 체형이면 그대로 복사한다.
 * @param {string|null} name BUILDS의 이름
 */
export function morphPoint(name, p, o = 0, out = p, oo = o) {
  const B = BUILDS[name];
  let x = p[o], y = p[o + 1], z = p[o + 2];
  if (!B) { out[oo] = x; out[oo + 1] = y; out[oo + 2] = z; return out; }
  const ax = Math.abs(x), sx = x < 0 ? -1 : 1;

  if (y >= 0.96) {
    // 몸통(과 T자로 뻗은 팔): 좌우는 몸통 폭 배율, 팔은 그만큼 안으로
    const x0 = x, y0 = y, z0 = z;
    const armK = smooth(1.2, 1.3, y) * smooth(SHOULDER_X - 0.01, SHOULDER_X + 0.05, ax);
    const s = profile(B.torsoX, y);
    x += sx * Math.min(ax, SHOULDER_X) * (s - 1);
    const sz = lerp(profile(B.torsoZ, y), 1, armK);
    z = TORSO_Z + (z - TORSO_Z) * sz;
    if (B.bust && z < TORSO_Z) z -= B.bust * bump(y, 1.275, 0.085) * bump(ax, 0.07, 0.075) * (1 - armK);
    if (armK > 0) {
      // 팔 굵기: 팔 중심선 둘레로
      const r = lerp(1, profile(B.arm, ax), armK);
      y = ARM_Y + (y - ARM_Y) * r;
      z = ARM_Z + (z - ARM_Z) * r;
    }
    // 머리: 크기 배율(머리 중심 기준) + 턱을 좁힌다(귀 아래부터 턱 끝으로 갈수록). 목(1.47~1.53)에서 몸통 쪽 값과 서서히 섞인다
    const hk = ax < 0.3 ? smooth(1.47, 1.53, y0) : 0;
    if (hk > 0) {
      const k = B.head;
      let hx = HEAD_C[0] + (x0 - HEAD_C[0]) * k;
      const hy = HEAD_C[1] + (y0 - HEAD_C[1]) * k - (1 - k) * 0.02;   // 목에서 뜨지 않게 조금 내린다
      const hz = HEAD_C[2] + (z0 - HEAD_C[2]) * k;
      if (B.jaw) hx *= 1 - B.jaw * (1 - smooth(1.5, 1.61, hy)) * smooth(-0.02, -0.1, hz);
      x = lerp(x, hx, hk); y = lerp(y, hy, hk); z = lerp(z, hz, hk);
    }
  } else {
    // 다리·발: 다리 중심선 둘레로 굵기, 골반 높이에서는 몸통 폭 배율로 이어진다
    const r = profile(B.leg, y);
    const hip = smooth(0.78, 0.96, y);
    const sT = profile(B.torsoX, y), zT = profile(B.torsoZ, y);
    // 두 다리 사이 가운데 선(x = 0)에서는 좌우로 당기지 않는다(왼쪽·오른쪽이 서로 반대로 당겨져 벌어지지 않게). 5 cm 밖부터 온전히 다리 중심선 쪽으로
    const lx = lerp(x, sx * LEG_X + (x - sx * LEG_X) * r, smooth(0, 0.05, ax)), lz = LEG_Z + (z - LEG_Z) * r;
    x = lx + sx * Math.min(Math.abs(lx), SHOULDER_X) * (sT - 1) * hip;   // 몸통과 같은 식(먼 점은 통째로 옮긴다)
    z = lerp(lz, TORSO_Z + (lz - TORSO_Z) * zT, hip);
    if (B.foot !== 1) z = lerp(z, -0.1 + (z + 0.1) * B.foot, smooth(0.22, 0.1, y));   // 발 길이(발목 위로는 서서히 풀린다)
  }
  out[oo] = x; out[oo + 1] = y; out[oo + 2] = z;
  return out;
}

/** 위치 배열(3칸씩)을 체형에 맞게 옮긴 새 배열. 원본 체형이면 받은 배열을 그대로 돌려준다 */
export function morphPositions(name, pos) {
  if (!BUILDS[name]) return pos;
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) morphPoint(name, pos, i, out, i);
  return out;
}
