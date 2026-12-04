/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 몸에 붙는 직접 만든 장비(판 조끼·주머니·헤드셋·무전기·어깨 장갑 등)와 손에 드는 무기·떨어진 총 모형의 지오메트리를 만든다.
 *          모든 좌표는 아바타 공간(발바닥 원점, 정면 -Z, 오른쪽 +X, 미터)의 바인드 자세(T자)다. 장비는 뼈 하나에 통째로 붙는다.
 */
/*
 *   gearOf(kit, colors, look, head) → [[뼈 이름, BufferGeometry(position·normal·color, 색 = 정점색)], ...]
 *   heldGeometry(key) → 손 소켓 기준 무기 지오메트리(소켓 원점 = 오른손 손바닥 쥐는 점, -Z = 총구, +Y = 위)
 *   propGeometry(id, team) → 이모트 소품('flag' 깃발 · 'binoculars' 쌍안경) 지오메트리. 놓는 법은 engine/operator-model.js poseProp
 *   glassesGeometry() → 좀비 증강 AI 안경(Head 뼈 기준이 아니라 아바타 공간. 붙이는 쪽이 뼈 공간으로 옮긴다)
 *   HEAD_CENTER, HEAD_ORIGIN: 머리 기준점(아바타 공간). BODY: 몸 기준 치수(장비 자리)
 *
 * 모든 대원은 맨머리다(헬멧·후드·복면·모자 없음). 머리 장비(헤드셋·귀마개·귓속 무전기)는 머리 도우미(engine/operator-hair.js headOf)가
 * 맨머리 살 메시를 재서 귀 자리와 머리카락 위에 앉힌다. 그래서 머리 메시나 머리 모양을 바꿔도 따라 맞는다.
 * 몸 장비는 BODY 표(가슴 앞면·등 뒷면·어깨 위·목 단면)와 뼈 자리에서 자리를 잡는다.
 * 팔 장비는 바인드 자세(T자, 팔이 ±X로 뻗음)에서 만든다. 오른팔 위팔 중심선: y 1.388, z -0.05, x 0.147~0.321.
 */
import * as THREE from 'three';
import { TAU, FX, paint, glow, gloss, metal, weave, colored, box, merge, place, rbox, group, cyl, cylX, cylZ, shell, ball, flipped, aimGeo, rod, mix, tube, lathe, sheet, wrapX, wrapY } from './operator-prims.js';
import { makeEliteKits } from './operator-kits.js';
import { teamLookOf } from './operator-look.js';
import { headOf } from './operator-hair.js';

export { merge };

/** 머리 중심(히트박스 머리 구 1.62 근처)과 머리 장비 기준점 */
export const HEAD_CENTER = Object.freeze([0, 1.632, -0.058]);
export const HEAD_ORIGIN = Object.freeze([0, 1.512, -0.058]);

/** 예전 목 피벗 좌표(머리 중심 = +0.12)로 만든 머리 소품(좀비 증강 안경)을 머리 자리로 옮긴다 */
const atHead = (geos) => geos.map((g) => g.translate(HEAD_ORIGIN[0], HEAD_ORIGIN[1], HEAD_ORIGIN[2]));

/* ---------------- 몸 기준 치수 ----------------
 * 원본 몸(바인드 자세, T자)에서 잰 값이다. 장비는 이 표와 뼈 자리에서 자리를 잡는다. 같은 뼈대의 새 몸으로 바꾸면 이 표를 다시 잰다.
 *   가슴 앞면 z -0.178(가운데, y 1.3) · 등 뒷면 z 0.05 · 몸통 옆면 x 0.12~0.135(y 1.0~1.25) · 어깨 위 y 1.48(x 0.1)
 *   목 단면(y 1.49): 가운데 z -0.025, 반지름 좌우 0.056 · 앞뒤 0.057 / 허리(y 0.96): 좌우 0.14, 앞뒤 z -0.163~0.058
 */
export const BODY = Object.freeze({ front: -0.178, back: 0.05, side: 0.13, plateY: 1.235, shoulderY: 1.48, strapX: 0.09, neckY: 1.49, neckZ: -0.025 });

/* ---------------- 모든 대원 공통: 팀 강조(완장·어깨 패치·소매 끝·허벅지·허리띠·가슴·등 표식·무릎 줄) ----------------
 * 팀은 어두운 팀 색 전투복(GLB 'Swat' 재질 = uniform)과 밝은 표식으로 읽힌다(보이는 면적 10~18%, PRODUCT_PLAN.md 4.3. 잰 값 10.2~11.5%).
 * 표식은 모두 몸에 붙는다: 띠는 그 자리 팔·다리·허리 단면(바인드 자세에서 잰 타원)보다 1.2 cm 큰 얇은 고리, 어깨 패치는 위팔 곡면을 따라 휜 판,
 * 가슴·등 표식은 조끼 위의 얇은 판이다. 무릎 보호대는 GLB 몸에 있는 것(장비 색)을 쓰고 팀 색은 그 위의 작은 줄 하나뿐이다.
 * 단면(T자, 모델 공간): 위팔 중심 y 1.387·z -0.05, 반지름 위아래 0.058·앞뒤 0.055 / 아래팔 y 1.374·z -0.069, 0.056·0.055 /
 *                       허벅지(y 0.86) x ±0.105·z -0.048, 좌우 0.053·앞뒤 0.092 / 허리(y 0.96) z -0.0525, 좌우 0.14·앞뒤 0.11.
 */
const ARM_Y = 1.387, ARM_Z = -0.05, ARM_RY = 0.058, ARM_RZ = 0.055, PROUD = 0.012;
function teamMarks(c, { chest = true, back = true, chestZ = -0.19, backZ = 0.06, chestY = 1.28 } = {}) {
  const out = [];
  const ry = ARM_RY + PROUD, rz = ARM_RZ + PROUD;
  for (const s of [1, -1]) {
    out.push([s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
      wrapX(s * 0.25, ARM_Y, ARM_Z, ry, rz, 0.1, c.accent),                                           // 완장(위팔 가운데를 넓게)
      wrapX(s * 0.172, ARM_Y, ARM_Z, ry + 0.002, rz + 0.002, 0.05, c.accent, Math.PI * 1.5 - 1.2, 2.4)  // 어깨 패치(바깥쪽 곡면)
    ])]);
    // 아래팔 소매 끝 얇은 띠(아래팔 단면: 중심 y 1.374, z -0.069, 반지름 0.056·0.055)
    out.push([s > 0 ? 'LowerArmR' : 'LowerArmL', merge([wrapX(s * 0.5, 1.374, -0.069, 0.056 + PROUD, 0.055 + PROUD, 0.05, c.accent)])]);
    // 허벅지 띠(단면: 중심 x ±0.105, z -0.048, 반지름 좌우 0.053·앞뒤 0.092, 주머니 위)
    out.push([s > 0 ? 'UpperLegR' : 'UpperLegL', merge([wrapY(s * 0.105, 0.86, -0.048, 0.053 + PROUD, 0.092 + PROUD, 0.06, c.accent)])]);
    // 무릎 보호대(GLB, 장비 색) 위의 작은 팀 색 줄
    out.push([s > 0 ? 'LowerLegR' : 'LowerLegL', merge([box(0.08, 0.02, 0.006, s * 0.11, 0.515, -0.165, c.accent)])]);
  }
  const torso = [];
  if (chest) torso.push(box(0.18, 0.07, 0.008, 0, chestY, chestZ, c.accent));    // 가슴 표식(조끼판이 있으면 그 앞)
  if (back) torso.push(box(0.2, 0.12, 0.008, 0, 1.27, backZ, c.accent));         // 등 표식(등판이 있으면 그 뒤)
  // 허리띠(팀 색): 허리 단면(모델 y 0.96: 좌우 ±0.14, 앞뒤 z -0.163~0.058)을 1.2 cm 띄워 두른다
  out.push(['Hips', merge([wrapY(0, 0.96, -0.0525, 0.14 + PROUD, 0.11 + PROUD, 0.04, c.accent)])]);
  if (torso.length) out.push(['Chest', merge(torso)]);
  return out;
}

/* ---------------- 장비 도우미(모든 묶음이 함께 쓴다) ---------------- */

/** 어깨 끈 둘: 앞(가슴판 위) → 어깨 위 → 등. 납작한 관이라 어깨 곡면을 따라 휜다 */
function straps(hex, { x = BODY.strapX, front = -0.2, back = 0.074, w = 0.04, y0 = 1.37 } = {}) {
  const top = BODY.shoulderY;
  return [1, -1].map((s) => tube([
    [s * x, y0, front], [s * x, top - 0.05, front + 0.032], [s * (x + 0.003), top + 0.013, -0.1],
    [s * (x + 0.005), top + 0.016, -0.04], [s * (x + 0.003), top - 0.035, back - 0.032], [s * x, y0, back]
  ], w / 2, 6, hex, 0.3));
}

/**
 * 판 조끼(플레이트 캐리어): 앞판·뒤판, 어깨 끈, 옆구리 띠. Chest 뼈에 붙인다.
 * o = { hex 겉감, dark 끈·띠, w 너비, h 높이, d 두께, y 가운데 높이, back(false면 뒤판 없이 끈만), lift 앞뒤로 더 띄우기 }
 * → { parts, frontZ(앞판 겉면), backZ(뒤판 겉면) }
 */
function carrier({ hex, dark, w = 0.27, h = 0.3, d = 0.044, y = BODY.plateY, back = true, lift = 0 }) {
  const fz = BODY.front - d / 2 - 0.003 - lift, bz = BODY.back + d / 2 + 0.003 + lift;
  const parts = [
    box(w, h, d, 0, y, fz, hex),
    ...straps(dark, { front: fz, back: back ? bz : BODY.back + 0.012 }),
    ...[1, -1].map((s) => box(0.026, 0.12, bz - fz - 0.02, s * (BODY.side + 0.017), y - 0.08, (fz + bz) / 2, dark))   // 옆구리 띠
  ];
  if (back) parts.push(box(w - 0.01, h - 0.02, d, 0, y - 0.01, bz, hex));
  return { parts, frontZ: fz - d / 2, backZ: back ? bz + d / 2 : BODY.back };
}

/** 주머니 줄: xs 자리마다 주머니와 덮개. z = 붙는 면(주머니는 그 앞 -Z로 나온다) */
function pouches(xs, y, z, hex, flap, { w = 0.062, h = 0.09, d = 0.034 } = {}) {
  return xs.flatMap((x) => [box(w, h, d, x, y, z - d / 2, hex), box(w + 0.004, 0.014, d + 0.006, x, y + h / 2 - 0.004, z - d / 2 - 0.001, flap)]);
}

/**
 * 머리에 쓰는 헤드셋·귀마개: 귀덮개 둘과 머리카락 위로 넘어가는 띠, mic 쪽(1 오른쪽, -1 왼쪽) 입꼬리 옆으로 오는 마이크.
 * H = 머리 도우미(engine/operator-hair.js headOf). 마이크 끝은 얼굴을 가리지 않게 입꼬리 바깥(볼 옆)에 둔다.
 * o = { cup 귀덮개 색, band 띠 색, r 반지름, d 두께, mic, mark 귀덮개 바깥 원판 색(팀 색) }
 */
function headset(H, { cup, band = cup, r = 0.04, d = 0.032, mic = 0, mark = null }) {
  const out = [], top = {};
  for (const s of [1, -1]) {
    const e = H.ear(s), cx = e.p[0] + s * (d / 2 + 0.004), cy = e.p[1] + 0.006, cz = e.p[2] + 0.004;
    out.push(cylX(r, d, 14, cx, cy, cz, cup));
    if (mark) out.push(cylX(r * 0.62, 0.006, 12, cx + s * (d / 2 + 0.002), cy, cz, mark));
    top[s] = [cx - s * 0.004, cy + r * 0.82, cz];
    if (s === mic) {
      const a = [cx - s * 0.004, cy - r * 0.45, cz - r * 0.7], tip = H.at(s * 40, -43, 0.026).p;
      const mid = [(a[0] + tip[0]) / 2 + s * 0.012, (a[1] + tip[1]) / 2 - 0.006, (a[2] + tip[2]) / 2];
      out.push(tube([a, mid, tip], 0.0042, 5, band), ball(0.009, 0.009, 0.012, tip[0], tip[1], tip[2], 0x1a1c1f, 6, 5));
    }
  }
  // 띠는 앞뒤로 넓고(2.2 cm) 머리 쪽으로 얇다
  const arc = (s) => [24, 44, 62, 77].map((p) => H.over(s * 90, p, 0.0035).p);
  out.push(tube([top[1], ...arc(1), H.over(0, 90, 0.0035).p, ...arc(-1).reverse(), top[-1]], 0.011, 6, band, 0.3, [0, 0, 1]));
  return out;
}

/** 귓속 무전기(s쪽 귀)와 옷깃으로 내려가는 투명한 줄 */
function earpiece(H, s, hex = 0x23272b) {
  const e = H.ear(s), p = [e.p[0] - s * 0.003, e.p[1] + 0.004, e.p[2] + 0.004];
  return [
    ball(0.01, 0.013, 0.01, p[0], p[1], p[2], hex, 6, 5),
    tube([[p[0], p[1] - 0.008, p[2] + 0.008], [p[0] + s * 0.004, p[1] - 0.05, p[2] + 0.03], [p[0] - s * 0.012, BODY.neckY + 0.012, p[2] + 0.05]], 0.0022, 4, gloss(0x8a9399))
  ];
}

/** 목 둘레 천(넥 게이터·스카프): 목 단면보다 조금 큰 고리 */
function neckWrap(hex, { r = 0.074, y0 = 1.468, y1 = 1.52, lump = 0.006 } = {}) {
  return lathe([[r - 0.004, y0], [r + lump, (y0 * 2 + y1) / 3], [r + lump * 0.6, (y0 + y1 * 2) / 3], [r - 0.006, y1]], 12, 0, 0, BODY.neckZ - 0.006, hex, 1, 0.98);
}

/** 정강이 보호판(무릎 아래, 장비 색). 무릎 보호대는 GLB 몸에 있다 */
const shinGuards = (hex) => [1, -1].map((s) => [s > 0 ? 'LowerLegR' : 'LowerLegL', merge([box(0.11, 0.14, 0.035, s * 0.116, 0.36, -0.15, hex)])]);

/* ---------------- 대원별 장비 ----------------
 * 머리에는 쓰개를 씌우지 않는다(헬멧·후드·복면·모자·가리개 없음). 머리 실루엣은 머리 모양(operator-hair.js)이 맡고,
 * 머리 장비는 맨머리 위에 쓰는 헤드셋·귀마개·귓속 무전기뿐이다. 빛나는 부분은 작은 팀 색 표시등(strobe) 하나 정도로 줄인다.
 */
const ANTENNA = 0x161819, KNOB = metal(0x8c9196), LED = glow(0x6ef08a), BINO = 0x232628, LENS_DK = gloss(0x34505e);
const TOOL = metal(0x9aa3ad), CUTTER = 0x8f2f28, DET = 0x5f6a4e, TAPE = 0x2b2c2e;
const SHEMAGH = weave(0xc9b089), SHEMAGH_DK = weave(0x8a6d48), SHADES = gloss(0x14171a), CANTEEN = 0x5c6650, CANTEEN_DK = 0x2e332a, ROLL = weave(0x6b6a52);
const NVG = 0x2c3035, NVG_LENS = gloss(0x2e5a46);

/** 야간 투시경(쌍안, 앞 -Z = 대물렌즈). 헬멧이 없어 가슴 주머니 위에 걸어 둔다 */
function nvgParts() {
  return [
    cylZ(0.019, 0.075, 10, -0.03, 0, 0, NVG), cylZ(0.019, 0.075, 10, 0.03, 0, 0, NVG),
    cylZ(0.015, 0.006, 10, -0.03, 0, -0.04, NVG_LENS), cylZ(0.015, 0.006, 10, 0.03, 0, -0.04, NVG_LENS),
    box(0.046, 0.026, 0.045, 0, 0.004, 0.012, NVG, 0)
  ];
}

const KITS = Object.freeze({
  /* 보병: 기본 판 조끼(앞 탄창 주머니 셋), 왼쪽 가슴 무전기와 짧은 안테나, 허리 뒤 덤프 주머니. 머리 장비 없이 하이 앤 타이트 */
  trooper: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark);
    const pc = carrier({ hex: cloth, dark });
    return [
      ['Chest', merge([
        ...pc.parts,
        ...pouches([-0.07, 0, 0.07], 1.14, pc.frontZ, dark, cloth),
        box(0.05, 0.1, 0.03, -0.12, 1.33, pc.frontZ - 0.012, dark),                                  // 무전기(왼쪽 가슴)
        rod([-0.128, 1.38, pc.frontZ - 0.014], [-0.15, 1.56, pc.frontZ - 0.03], 0.006, ANTENNA)      // 짧은 안테나
      ])],
      ['Hips', merge([box(0.13, 0.12, 0.055, 0.07, 0.95, 0.098, dark), box(0.08, 0.09, 0.04, -0.08, 0.965, 0.092, cloth)])],   // 덤프·구급 주머니
      ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004 })
    ];
  },

  /* 정찰병: 판 없는 가벼운 가슴 장비(배 위 탄창 주머니 넷), 가슴에 건 쌍안경, 등 물주머니와 어깨로 넘어온 빨대, 목에 내린 넥 게이터 */
  scout: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark), rz = BODY.front - 0.018;
    return [
      ['Chest', merge([
        box(0.27, 0.12, 0.026, 0, 1.13, rz, cloth),                                                  // 가슴 장비 판
        box(0.272, 0.02, 0.028, 0, 1.2, rz, c.accent, 0),                                            // 판 윗단 팀 색 띠
        ...pouches([-0.096, -0.032, 0.032, 0.096], 1.125, rz - 0.013, dark, cloth, { w: 0.058, h: 0.082, d: 0.03 }),
        ...straps(dark, { front: rz, back: BODY.back + 0.03, y0: 1.19, w: 0.034 }),
        cylZ(0.024, 0.07, 10, -0.03, 1.3, rz - 0.022, BINO), cylZ(0.024, 0.07, 10, 0.03, 1.3, rz - 0.022, BINO),   // 쌍안경
        cylZ(0.019, 0.006, 10, -0.03, 1.3, rz - 0.058, LENS_DK), cylZ(0.019, 0.006, 10, 0.03, 1.3, rz - 0.058, LENS_DK),
        box(0.18, 0.27, 0.045, 0, 1.24, BODY.back + 0.035, cloth),                                   // 물주머니
        box(0.184, 0.05, 0.049, 0, 1.3, BODY.back + 0.035, c.accent),                                // 물주머니 팀 색 띠(등 표식 대신)
        tube([[0.07, 1.36, BODY.back + 0.04], [0.1, 1.49, 0.0], [0.105, 1.507, -0.08], [0.1, 1.41, rz - 0.02], [0.085, 1.33, rz - 0.03]], 0.0055, 5, 0x2f3330)   // 빨대
      ])],
      ['Neck', merge([neckWrap(cloth)])],                                                            // 목에 내린 넥 게이터
      ...teamMarks(c, { back: false, chest: false })
    ];
  },

  /* 공병: 큰 귀마개(맨머리 위 띠), 판 조끼의 절단기 주머니와 탄창 주머니, 등에 붙인 폭약 상자, 허리 양쪽 공구 주머니·렌치, 정강이 보호판 */
  sapper: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark);
    const pc = carrier({ hex: cloth, dark });
    return [
      ['Head', merge(headset(H, { cup: c.gearDark, band: c.gearDark, r: 0.048, d: 0.042, mark: c.accent }))],
      ['Chest', merge([
        ...pc.parts,
        ...pouches([-0.07, 0.0], 1.14, pc.frontZ, dark, cloth),
        box(0.05, 0.12, 0.03, 0.08, 1.13, pc.frontZ - 0.015, dark),                                  // 절단기 주머니
        box(0.018, 0.05, 0.014, 0.07, 1.215, pc.frontZ - 0.02, CUTTER, 0), box(0.018, 0.05, 0.014, 0.09, 1.215, pc.frontZ - 0.02, CUTTER, 0),   // 절단기 손잡이
        box(0.2, 0.11, 0.06, 0, 1.13, pc.backZ + 0.03, DET),                                         // 폭약 상자(뒤판 아래쪽)
        box(0.204, 0.014, 0.064, 0, 1.16, pc.backZ + 0.03, TAPE, 0)
      ])],
      ['Hips', merge([
        box(0.075, 0.12, 0.1, 0.172, 0.92, -0.06, dark), box(0.075, 0.12, 0.1, -0.172, 0.92, -0.06, dark),   // 공구 주머니
        box(0.012, 0.15, 0.024, 0.214, 0.89, -0.07, TOOL), box(0.016, 0.032, 0.056, 0.214, 0.975, -0.07, TOOL)   // 렌치
      ])],
      ...shinGuards(c.gearDark),
      ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004, chestY: 1.3 })
    ];
  },

  /* 통신병: 왼쪽 마이크가 달린 헤드셋, 등에 멘 무전기와 뒤로 휜 긴 안테나, 어깨끈의 송수화기, 가벼운 가슴 장비 */
  signal: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark), rz = BODY.front - 0.018;
    return [
      ['Head', merge(headset(H, { cup: 0x1f2226, band: 0x1f2226, mic: -1, mark: c.accent }))],
      ['Chest', merge([
        box(0.25, 0.11, 0.026, 0, 1.13, rz, cloth),                                                  // 가슴 장비 판
        ...pouches([-0.07, 0, 0.07], 1.125, rz - 0.013, dark, cloth, { w: 0.06, h: 0.08, d: 0.03 }),
        ...straps(dark, { front: rz, back: BODY.back + 0.05, y0: 1.19 }),
        box(0.21, 0.29, 0.085, 0, 1.24, BODY.back + 0.05, cloth),                                    // 등에 멘 무전기
        box(0.216, 0.06, 0.09, 0, 1.18, BODY.back + 0.05, c.accent),                                 // 무전기 팀 색 띠(등 표식 대신)
        box(0.12, 0.07, 0.012, 0.035, 1.32, BODY.back + 0.096, dark),                                // 무전기 앞판
        cylZ(0.014, 0.02, 8, -0.06, 1.34, BODY.back + 0.1, KNOB), cylZ(0.014, 0.02, 8, -0.06, 1.29, BODY.back + 0.1, KNOB),
        box(0.012, 0.012, 0.006, 0.08, 1.355, BODY.back + 0.101, LED, 0),
        box(0.028, 0.04, 0.028, -0.08, 1.405, BODY.back + 0.07, dark),                               // 안테나 받침
        tube([[-0.08, 1.42, BODY.back + 0.07], [-0.085, 1.62, BODY.back + 0.1], [-0.095, 1.8, BODY.back + 0.17]], 0.0055, 5, ANTENNA),   // 휜 안테나
        box(0.03, 0.1, 0.026, -0.09, 1.36, rz - 0.035, 0x1f2226),                                    // 송수화기(왼쪽 어깨끈)
        tube([[-0.09, 1.31, rz - 0.03], [-0.13, 1.25, rz + 0.01], [-0.14, 1.28, BODY.back]], 0.004, 4, 0x1f2226)   // 송수화기 줄
      ])],
      ...teamMarks(c, { back: false, chestY: 1.2, chestZ: rz - 0.045 })
    ];
  },

  /* 사막 레인저: 목에 두른 모래색 스카프와 앞 자락, 조끼 깃에 건 선글라스, 가슴 장비, 침낭을 얹은 배낭, 허리 수통 */
  ranger: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark), rz = BODY.front - 0.018;
    return [
      ['Neck', merge([
        neckWrap(SHEMAGH, { r: 0.08, lump: 0.012 }),                                                 // 목에 두른 스카프
        rbox(0.09, 0.12, 0.018, -0.035, 1.43, -0.125, 0.25, 0, 0.18, SHEMAGH_DK)                     // 앞으로 늘어진 끝
      ])],
      ['Chest', merge([
        box(0.26, 0.12, 0.026, 0, 1.13, rz, cloth),
        ...pouches([-0.09, -0.03, 0.03, 0.09], 1.125, rz - 0.013, dark, cloth, { w: 0.056, h: 0.08, d: 0.03 }),
        ...straps(dark, { front: rz, back: BODY.back + 0.06, y0: 1.19 }),
        rbox(0.05, 0.022, 0.01, 0.06, 1.345, -0.17, 0.5, 0.2, 0.1, SHADES, 0), rbox(0.05, 0.022, 0.01, 0.06, 1.322, -0.176, 0.5, 0.2, 0.1, SHADES, 0),   // 깃에 건 선글라스
        box(0.25, 0.3, 0.11, 0, 1.23, BODY.back + 0.06, cloth),                                      // 배낭
        box(0.256, 0.05, 0.114, 0, 1.29, BODY.back + 0.06, c.accent),                                // 배낭 팀 색 띠(등 표식 대신)
        box(0.17, 0.12, 0.03, 0, 1.17, BODY.back + 0.13, dark),                                      // 배낭 앞주머니
        cylX(0.05, 0.3, 12, 0, 1.43, BODY.back + 0.07, ROLL), cylX(0.051, 0.012, 12, 0.1, 1.43, BODY.back + 0.07, dark), cylX(0.051, 0.012, 12, -0.1, 1.43, BODY.back + 0.07, dark)   // 침낭과 묶은 끈
      ])],
      ['Hips', merge([cyl(0.045, 0.045, 0.13, 12, -0.17, 0.93, 0.02, CANTEEN), cyl(0.018, 0.018, 0.03, 8, -0.17, 1.01, 0.02, CANTEEN_DK)])],   // 수통
      ...teamMarks(c, { back: false, chestY: 1.2, chestZ: rz - 0.045 })
    ];
  },

  /* 야간 작전병: 검은 낮은 판 조끼, 가슴에 걸어 둔 쌍안 투시경, 오른쪽 귓속 무전기, 어깨의 작은 적외선 표시등, 왼쪽 가슴 칼, 정강이 보호판 */
  night: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark);
    const pc = carrier({ hex: cloth, dark, h: 0.28, d: 0.04 });
    return [
      ['Head', merge(earpiece(H, 1))],
      ['Chest', merge([
        ...pc.parts,
        ...pouches([-0.07, 0, 0.07], 1.13, pc.frontZ, dark, cloth, { w: 0.06, h: 0.08, d: 0.03 }),
        place(merge(nvgParts()), 0.055, 1.23, pc.frontZ - 0.024, 0.1, 0, 0),                          // 가슴에 걸어 둔 투시경
        rbox(0.022, 0.12, 0.016, -0.1, 1.29, pc.frontZ - 0.01, 0, 0, -0.35, 0x1b1d20, 0),             // 칼 손잡이·칼집
        box(0.022, 0.022, 0.022, -0.092, BODY.shoulderY + 0.03, -0.06, c.strobe)                      // 적외선 표시등(밝은 팀 색)
      ])],
      ...shinGuards(c.gearDark),
      ...teamMarks(c, { chestY: 1.33, chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004 })
    ];
  },

  /* 중장갑병: 두꺼운 판 조끼(큰 탄약 주머니 둘), 세운 방탄 깃(얼굴은 드러난다), 겹친 어깨 장갑, 사타구니 덮개, 정강이 판 */
  heavy: (c, look, H) => {
    const plate = metal(c.gear), dark = metal(c.gearDark), pad = weave(c.gearDark), light = metal(mix(c.gear, '#ffffff', 0.12));
    const pc = carrier({ hex: plate, dark: pad, w: 0.31, h: 0.32, d: 0.06, lift: 0.004 });
    const pads = [1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
      rbox(0.16, 0.06, 0.16, s * 0.205, 1.468, -0.05, 0, 0, -s * 0.14, plate),                        // 어깨 장갑(T자에서 위팔 위)
      rbox(0.162, 0.012, 0.162, s * 0.205, 1.444, -0.05, 0, 0, -s * 0.14, c.accent, 0),
      rbox(0.12, 0.045, 0.14, s * 0.292, 1.438, -0.05, 0, 0, -s * 0.32, dark)
    ])]);
    return [
      ['Chest', merge([
        ...pc.parts,
        box(0.1, 0.11, 0.05, -0.075, 1.14, pc.frontZ - 0.025, pad), box(0.1, 0.11, 0.05, 0.075, 1.14, pc.frontZ - 0.025, pad),   // 큰 탄약 주머니
        lathe([[0.135, 1.425], [0.128, 1.47], [0.11, 1.505]], 16, 0, 0, -0.035, light, 1, 0.92, Math.PI + 0.85, TAU - 1.7),   // 세운 방탄 깃(앞은 트임)
        flipped(lathe([[0.129, 1.425], [0.122, 1.47], [0.104, 1.505]], 16, 0, 0, -0.035, 0x1c1e21, 1, 0.92, Math.PI + 0.85, TAU - 1.7))
      ])],
      ['Hips', merge([rbox(0.16, 0.13, 0.03, 0, 0.88, -0.175, 0.12, 0, 0, plate)])],                // 사타구니 덮개
      ...pads,
      ...shinGuards(dark),
      ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004 })
    ];
  },

  // 정예·특수·코인 전용 대원 10명(engine/operator-kits.js)
  ...makeEliteKits({ BODY, teamMarks, shinGuards, straps, carrier, pouches, headset, earpiece, neckWrap })
});

export const GEAR_KITS = Object.freeze(Object.keys(KITS));

/**
 * 장비 묶음 → [[뼈 이름, 지오메트리], ...]. colors = { uniform, accent, strobe(적외선 표시등, 밝은 팀 색), gear } (hex 숫자), look = 대원 모양(operator-look.js),
 * head = 맨머리 살 부품 목록(헤드셋이 머리 겉면을 재서 앉는다. 없으면 근사 머리)
 */
export function gearOf(kit, colors, look = null, head = null) {
  const make = KITS[kit];
  if (!make) throw new Error('모르는 장비 묶음: ' + kit); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  const c = { ...colors, gearDark: mix(colors.gear, '#000000', 0.35) };
  return make(c, look, headOf(look || {}, head));
}

/* ---------------- 손에 드는 무기(손 소켓 기준) ----------------
 * 소켓 = 오른손 손바닥이 쥐는 점. 총을 든 자세에서 아바타와 같은 방향(-Z = 앞)이다. 무기 담당이 setHeld로 넘기는 모형도 이 기준이다.
 */
const GUN = 0x2c3034, HELMET_DK = 0x24262a, STEEL = 0xc9d2da, STEEL_DK = 0x6f7884, WRAP = 0x4a1525, BRASS = 0x8f7038;

/**
 * 기본 소지 무기(총 원점 기준, 총구 = -Z). 손잡이 = (0, -0.1, -0.05).
 * 무기 담당의 3인칭 모형(setHeld)이 없을 때와 상점 초상·바닥에 떨어진 총에 쓴다. 특정 총을 닮지 않은 일반 소총 모양이다:
 * 몸통, 총열 덮개, 총열과 소염기, 기울어진 탄창, 손잡이, 개머리판, 윗레일과 조준기.
 */
function gunGeo() {
  const DK = 0x1b1e21, POLY = 0x3a4046;
  return merge([
    box(0.05, 0.075, 0.3, 0, 0, -0.05, GUN),                                  // 몸통
    box(0.046, 0.06, 0.24, 0, 0.002, -0.31, POLY),                            // 총열 덮개
    cylZ(0.012, 0.16, 8, 0, 0.008, -0.5, metal(0x24272a)),                    // 총열
    cylZ(0.017, 0.05, 8, 0, 0.008, -0.595, DK),                               // 소염기
    rbox(0.04, 0.13, 0.05, 0, -0.096, -0.04, 0.26, 0, 0, DK),                 // 손잡이
    rbox(0.036, 0.16, 0.06, 0, -0.108, -0.165, -0.2, 0, 0, POLY),             // 탄창
    box(0.038, 0.066, 0.2, 0, -0.006, 0.2, GUN),                              // 개머리판
    box(0.044, 0.112, 0.035, 0, -0.022, 0.305, DK),                           // 어깨받이
    box(0.034, 0.02, 0.22, 0, 0.047, -0.07, DK, 0),                           // 윗레일
    box(0.03, 0.042, 0.066, 0, 0.078, -0.05, DK),                             // 조준기
    cylZ(0.013, 0.004, 8, 0, 0.082, -0.085, gloss(0x6a2b2b)),                 // 조준기 렌즈
    box(0.012, 0.03, 0.012, 0, 0.052, -0.41, DK, 0)                           // 가늠쇠
  ]);
}
/** 저폴리 칼날(원점 = 밑동, -Z = 칼끝, +Y = 등, -Y = 날). 면마다 정점을 따로 둬 각이 살아 있다 */
function bladeGeo(L, sag, W0, W1, T, hexHi, hexLo) {
  const Rc = sag > 0 ? (L * L) / (8 * sag) + sag / 2 : 0;
  const rings = 7, tipStart = 0.9;
  const ring = (u) => {
    const s = u * L, th = Rc ? s / Rc : 0;
    const cy = Rc ? Rc * (1 - Math.cos(th)) : 0, cz = Rc ? -Rc * Math.sin(th) : -s, ny = Math.cos(th), nz = Math.sin(th);
    const q = u > tipStart ? (u - tipStart) / (1 - tipStart) : 0;
    const W = W0 + (W1 - W0) * Math.min(u / tipStart, 1), t = T * (1 - q * q);
    const a = 0.38 * W, r0 = 0.08 * W, r = r0 + (a - r0) * q, e = -0.62 * W + W * Math.pow(q, 2.2);
    const P = (x, n) => [x, cy + n * ny, cz + n * nz];
    return { back: P(0, a), rp: P(t / 2, r), rn: P(-t / 2, r), edge: P(0, e) };
  };
  const faces = [['back', 'rp', hexHi], ['rp', 'edge', hexLo], ['rn', 'back', hexHi], ['edge', 'rn', hexLo]];
  return merge(faces.map(([A, B, hex]) => {
    const pos = [], idx = [];
    for (let i = 0; i <= rings; i++) { const R = ring(i / rings); pos.push(...R[A], ...R[B]); }
    for (let i = 0; i < rings; i++) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return colored(g, hex);
  }));
}
/** 코등이 타원판(z 위치) */
function discGeo(rx, ry, th, z, hex) {
  const d = new THREE.CylinderGeometry(1, 1, th, 10);
  d.rotateX(Math.PI / 2);
  d.scale(rx, ry, 1);
  d.translate(0, 0, z);
  return colored(d, hex);
}
/** 카타나(칼끝 = -Z, 등 = +Y). 긴 곡선 날, 코등이, 끈 감은 손잡이 */
function katanaGeo() {
  const blade = bladeGeo(0.98, 0.05, 0.036, 0.027, 0.009, STEEL_DK, STEEL);
  blade.translate(0, 0, -0.05);
  return merge([
    blade,
    discGeo(0.04, 0.046, 0.007, -0.048, HELMET_DK),
    box(0.026, 0.034, 0.25, 0, 0, 0.08, WRAP),
    box(0.0275, 0.014, 0.022, 0, 0, 0.13, 0xd8d4c8),
    box(0.0275, 0.014, 0.022, 0, 0, 0.17, 0xd8d4c8),
    box(0.03, 0.038, 0.02, 0, 0, 0.21, BRASS)
  ]);
}
/** 나이프. 짧은 날 + 작은 코등이 */
function knifeGeo() {
  const blade = bladeGeo(0.2, 0, 0.032, 0.028, 0.007, 0x2d3036, STEEL);
  blade.translate(0, 0, -0.05);
  return merge([
    blade,
    box(0.014, 0.058, 0.012, 0, -0.004, -0.048, HELMET_DK),
    box(0.024, 0.032, 0.11, 0, 0, 0.005, 0x1d2024),
    box(0.027, 0.035, 0.018, 0, 0, 0.066, HELMET_DK)
  ]);
}
/** 구르카 나이프. 곧은 뿌리에서 앞쪽 날이 아래로 꺾인다 */
function gurkhaGeo() {
  const root = bladeGeo(0.13, 0, 0.034, 0.04, 0.008, 0x8a8f96, STEEL);
  root.translate(0, 0, -0.05);
  const head = bladeGeo(0.2, 0, 0.056, 0.032, 0.008, 0x8a8f96, STEEL);
  head.rotateX(-0.38);
  head.translate(0, -0.008, -0.17);
  return merge([
    root, head,
    box(0.016, 0.05, 0.012, 0, -0.002, -0.048, BRASS),
    box(0.026, 0.034, 0.11, 0, -0.004, 0.005, 0x5b3a1e),
    box(0.03, 0.038, 0.016, 0, -0.008, 0.066, BRASS)
  ]);
}
/** BC-7 서류 가방: 손잡이(z축)를 쥐고 아래(-Y)로 늘어뜨린 서류 가방 */
function caseGeo() {
  const parts = [
    box(0.024, 0.024, 0.12, 0, 0, 0, 0x1c1c20),
    box(0.02, 0.05, 0.02, 0, -0.035, 0.05, HELMET_DK),
    box(0.02, 0.05, 0.02, 0, -0.035, -0.05, HELMET_DK),
    box(0.1, 0.32, 0.46, 0, -0.22, 0, 0x3b3b44),
    box(0.106, 0.03, 0.04, 0, -0.085, 0.13, BRASS),
    box(0.106, 0.03, 0.04, 0, -0.085, -0.13, BRASS)
  ];
  for (const sy of [1, -1]) for (const sz of [1, -1]) parts.push(box(0.106, 0.04, 0.04, 0, -0.22 + sy * 0.145, sz * 0.215, STEEL));
  return merge(parts);
}
/** 전기톱(소켓 = 뒤 손잡이). 노란 엔진 몸통, 위 손잡이, -Z로 뻗은 안내판과 체인 */
function sawGeo() {
  const DARK = 0x24272b, CHAIN = 0x2a2d31;
  return merge([
    box(0.03, 0.03, 0.14, 0, 0, 0.04, DARK),
    box(0.11, 0.16, 0.24, 0, -0.02, -0.15, 0xe8a317),
    box(0.09, 0.03, 0.2, 0, 0.07, -0.15, DARK),
    box(0.02, 0.05, 0.02, -0.05, 0.085, -0.2, DARK),
    box(0.12, 0.022, 0.022, 0, 0.11, -0.2, DARK),
    box(0.012, 0.07, 0.4, 0, -0.06, -0.47, STEEL_DK),
    box(0.016, 0.012, 0.4, 0, -0.022, -0.47, CHAIN),
    box(0.016, 0.012, 0.4, 0, -0.098, -0.47, CHAIN),
    cylX(0.035, 0.012, 10, 0, -0.06, -0.67, STEEL_DK)
  ]);
}

/** 총을 손 소켓에 맞춘다: 손잡이 윗부분(0, -0.06, -0.05)이 소켓 원점에 오게 */
const GUN_IN_HAND = [0, 0.06, 0.05];
const heldCache = new Map();
const HELD = {
  gun: () => gunGeo().translate(GUN_IN_HAND[0], GUN_IN_HAND[1], GUN_IN_HAND[2]),
  katana: () => aimGeo(katanaGeo(), [0, 0, 0], [-0.14, 0.56, -0.82], [0.0, -0.82, -0.56]),
  knife: () => aimGeo(knifeGeo(), [0, 0, 0], [-0.1, 0.24, -0.96], [0.0, -0.96, -0.24]),
  gurkha: () => aimGeo(gurkhaGeo(), [0, 0, 0], [-0.1, 0.34, -0.93], [0.0, -0.93, -0.34]),
  case: () => aimGeo(caseGeo(), [0, 0, 0], [-0.1, 0, -1], [0, -1, 0]),
  saw: () => aimGeo(sawGeo(), [0, 0, 0], [-0.06, 0.08, -1], [0, -1, 0.08])
};
export const HELD_KEYS = Object.freeze(Object.keys(HELD));

/** 든 무기 이름 → 소켓 기준 지오메트리(한 번 만들어 나눠 쓴다. 지우지 말 것) */
export function heldGeometry(key) {
  const k = HELD[key] ? key : 'gun';
  if (!heldCache.has(k)) heldCache.set(k, HELD[k]());
  return heldCache.get(k);
}

/** 칼 무기 id → 든 무기 이름 */
const MELEE_HELD = Object.freeze({ ml_katana: 'katana', ml_gurkha: 'gurkha', ml_case: 'case', ml_saw: 'saw' });
/** 슬롯·무기 id → 든 무기 이름. 칼만 바꾸고 나머지(수류탄 포함)는 기본 총 */
export function heldKeyOf(slot, weaponId) {
  const s = Number(slot);
  const melee = s === 3 || (!(s > 0) && typeof weaponId === 'string' && weaponId.startsWith('ml_'));
  if (!melee) return 'gun';
  return MELEE_HELD[weaponId] || 'knife';
}

let droppedGeo = null;
/** 바닥에 떨어진 총 모형 지오메트리(손에 든 총과 같은 모양, 총 원점 기준, 총구 = -Z) */
export function droppedGunGeometry() {
  if (!droppedGeo) droppedGeo = gunGeo();
  return droppedGeo;
}

/* ---------------- 이모트 소품 ----------------
 * 이모트 동안만 손에 들린다(engine/emoteanim.js의 prop, 놓는 쪽은 operator-model.js poseProp). 팀 색이 들어가는 소품은 팀마다 따로 만든다.
 */
const PROPS = {
  // 깃발: 원점 = 깃대 아래 끝, +Y = 깃대. 깃대 1.75 m, 위쪽에 팀 색 깃발(바람에 휜 모양으로 굳혀 둔다)
  flag: (T) => {
    const wave = (u) => [0, -0.12 * (u + 0.5) * (u + 0.5), 0.07 * Math.sin((u + 0.5) * 7.5) * (u + 0.5)];
    const cloth = (y, hex) => place(sheet(0.66, 0.2, 8, 2, wave, weave(hex)), 0.344, y, 0, 0, 0, 0);
    return merge([
      cyl(0.014, 0.016, 1.75, 8, 0, 0.875, 0, 0x4a3b2c),
      ball(0.026, 0.03, 0.026, 0, 1.77, 0, metal(0xc9a24b), 8, 6),
      cyl(0.02, 0.02, 0.03, 8, 0, 0.015, 0, metal(0x8c9196)),
      cloth(1.62, T.accent), cloth(1.42, mix(T.accent, '#ffffff', 0.42)),
      box(0.012, 0.42, 0.012, 0.016, 1.52, 0, 0x1f2226, 0)
    ]);
  },
  // 쌍안경: 원점 = 가운데, -Z = 대물렌즈(앞)
  binoculars: () => merge([
    cylZ(0.03, 0.05, 10, -0.034, 0, -0.04, 0x4b5257), cylZ(0.03, 0.05, 10, 0.034, 0, -0.04, 0x4b5257),
    cylZ(0.022, 0.07, 10, -0.034, 0, 0.02, 0x5d656b), cylZ(0.022, 0.07, 10, 0.034, 0, 0.02, 0x5d656b),
    cylZ(0.026, 0.006, 10, -0.034, 0, -0.067, gloss(0x4f7f9c)), cylZ(0.026, 0.006, 10, 0.034, 0, -0.067, gloss(0x4f7f9c)),
    box(0.04, 0.022, 0.04, 0, 0.006, 0.0, 0x1b1d20), cylZ(0.008, 0.03, 6, 0, 0.022, 0.0, metal(0x8c9196))
  ])
};
export const PROP_IDS = Object.freeze(Object.keys(PROPS));
const propCache = new Map();
/** 이모트 소품 지오메트리(소품 × 팀마다 한 번 만들어 나눠 쓴다. 지우지 말 것). 모르는 소품은 null */
export function propGeometry(id, team) {
  if (!PROPS[id]) return null;
  const T = teamLookOf(team);
  const key = id + ':' + T.accent;
  if (!propCache.has(key)) propCache.set(key, PROPS[id](T));
  return propCache.get(key);
}

let glassesGeo = null;
/** 좀비 증강 AI 안경(아바타 공간, 눈 앞) */
export function glassesGeometry() {
  if (!glassesGeo) glassesGeo = merge(atHead([
    box(0.092, 0.046, 0.018, -0.054, 0.12, -0.13, 0x35eaff),
    box(0.092, 0.046, 0.018, 0.054, 0.12, -0.13, 0x35eaff),
    box(0.026, 0.012, 0.024, 0, 0.125, -0.132, 0x132a35),
    box(0.018, 0.012, 0.145, -0.112, 0.125, -0.05, 0x132a35),
    box(0.018, 0.012, 0.145, 0.112, 0.125, -0.05, 0x132a35)
  ]));
  return glassesGeo;
}
