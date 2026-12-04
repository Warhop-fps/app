/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 몸에 붙는 직접 만든 장비(판 조끼·주머니·헤드셋·무전기·어깨 장갑 등)와 손에 드는 무기·떨어진 총 모형의 지오메트리를 만든다.
 *          모든 좌표는 아바타 공간(발바닥 원점, 정면 -Z, 오른쪽 +X, 미터)의 바인드 자세(T자)다. 장비는 뼈 하나에 통째로 붙는다.
 */
/*
 *   gearOf(kit, colors, look, head, body) → [[뼈 이름, BufferGeometry(position·normal·color, 색 = 정점색)], ...]
 *   heldGeometry(key) → 손 소켓 기준 무기 지오메트리(소켓 원점 = 오른손 손바닥 쥐는 점, -Z = 총구, +Y = 위)
 *   propGeometry(id, team) → 이모트 소품('flag' 깃발 · 'binoculars' 쌍안경) 지오메트리. 놓는 법은 engine/operator-model.js poseProp
 *   glassesGeometry(avatarId) → 좀비 증강 AI 안경(Head 뼈 기준이 아니라 아바타 공간. 붙이는 쪽이 뼈 공간으로 옮긴다)
 *   HEAD_CENTER: 머리 중심(아바타 공간). BODY: 기준 몸 치수(장비 자리)
 *
 * 모든 대원은 맨머리다(헬멧·후드·복면·모자 없음). 머리에 쓰는 헤드셋은 머리 도우미(engine/operator-hair.js headOf)가
 * 맨머리 살 메시를 재서 귀 자리와 머리카락 위에 앉힌다. 그래서 머리 메시나 머리 모양을 바꿔도 따라 맞는다. 안경은 맨머리 얼굴을 잰 자리에 둔다.
 * 몸 장비는 기준 몸(처음 장비를 만든 몸)의 BODY 표(가슴 앞면·등 뒷면·어깨 위·목 단면)와 뼈 자리에서 자리를 잡고, gearOf가 실제 몸 단면 표(body,
 * engine/operator-fit.js measureBody)로 옮겨 붙인다. 그래서 몸 메시(남·여)를 바꿔도 조끼·주머니·띠가 살에 붙어 따라간다.
 * 묶음은 [뼈, 지오메트리, 옮기는 법]처럼 세 번째 칸으로 옮기는 법을 바꿀 수 있다('neck' = 목을 따라 앞뒤로만, null = 옮기지 않음).
 * 팔 장비는 바인드 자세(T자, 팔이 ±X로 뻗음)에서 만든다. 기준 몸 오른팔 위팔 중심선: y 1.388, z -0.05, x 0.147~0.321.
 */
import * as THREE from 'three';
import { TAU, FX, paint, gloss, metal, weave, colored, box, slab, merge, place, rbox, group, cyl, cylX, cylZ, shell, ball, flipped, aimGeo, rod, mix, tube, lathe, sheet, wrapX, wrapY } from './operator-prims.js';
import { makeEliteKits } from './operator-kits.js';
import { teamLookOf, lookOf, bodyOf } from './operator-look.js';
import { headOf } from './operator-hair.js';
import { refitPositions, fitModeOf } from './operator-fit.js';

export { merge };

/** 머리 중심(남성 머리 1.634, 여성 1.640의 가운데. 히트박스 머리 구 1.62 근처). 이모트 IK·블록 머리가 이 점을 쓴다 */
export const HEAD_CENTER = Object.freeze([0, 1.636, -0.087]);

/* ---------------- 몸 기준 치수 ----------------
 * 기준 몸(engine/operator-fit.js FIT_REF를 잰 몸, 바인드 자세 T자)에서 잰 값이다. 장비는 이 표와 뼈 자리에서 자리를 잡는다.
 * 몸 메시를 바꿔도 이 표는 그대로 두고 gearOf가 실제 몸에 맞춰 옮긴다(장비 좌표를 새 몸 기준으로 다시 적을 때만 이 표와 FIT_REF를 함께 다시 잰다).
 *   가슴 앞면 z -0.178(가운데, y 1.3) · 등 뒷면 z 0.05 · 몸통 옆면 x 0.12~0.135(y 1.0~1.25) · 어깨 위 y 1.48(x 0.1)
 *   목 단면(y 1.49): 가운데 z -0.025, 반지름 좌우 0.056 · 앞뒤 0.057 / 허리(y 0.96): 좌우 0.14, 앞뒤 z -0.163~0.058
 */
export const BODY = Object.freeze({ front: -0.178, back: 0.05, side: 0.13, plateY: 1.235, shoulderY: 1.48, strapX: 0.09, neckY: 1.49, neckZ: -0.025 });

/* ---------------- 모든 대원 공통: 팀 강조(완장·어깨 패치·소매 끝·허벅지·허리띠·가슴·등 표식·무릎 줄) ----------------
 * 팀은 팀 색을 섞은 전투복(GLB 전투복 재질 = uniform, operator-look.js UNIFORM_TEAM_MIX)과 밝은 표식으로 읽힌다
 * (보이는 면적 10~18%, PRODUCT_PLAN.md 4.3. 2026-12-04 시안 반영 뒤 잰 값: 시안을 받은 14명 10.1~13.7%).
 * 표식은 모두 몸에 붙는다: 띠는 그 자리 팔·다리·허리 단면(바인드 자세에서 잰 타원)보다 1.2 cm 큰 얇은 고리, 어깨 패치는 위팔 곡면을 따라 휜 판,
 * 가슴·등 표식은 조끼 위의 얇은 판이다. 무릎에는 작은 팀 색 줄 하나를 두고, 무릎 보호대(kneePads)를 찬 대원은 그 보호대 앞면에 붙인다.
 * 단면(T자, 모델 공간): 위팔 중심 y 1.387·z -0.05, 반지름 위아래 0.058·앞뒤 0.055 / 아래팔 y 1.374·z -0.069, 0.056·0.055 /
 *                       허벅지(y 0.86) x ±0.105·z -0.048, 좌우 0.053·앞뒤 0.092 / 허리(y 0.96) z -0.0525, 좌우 0.14·앞뒤 0.11.
 */
const ARM_Y = 1.387, ARM_Z = -0.05, ARM_RY = 0.058, ARM_RZ = 0.055, PROUD = 0.012;
/**
 * arm: false = 어깨 갑옷이 위팔을 다 덮어 완장·어깨 패치가 안 보이는 대원. 그 대원은 어깨 갑옷에 팀 색을 넣는다(operator-kits.js 백호·타이탄, 중장갑병은 갑옷 아래 완장을 따로 둔다).
 * kneeZ = 무릎 팀 색 줄의 앞뒤 자리(무릎 보호대 kneePads를 찬 대원은 KNEE_PAD_Z로 보호대 앞면에 붙인다)
 */
function teamMarks(c, { chest = true, back = true, arm = true, chestZ = -0.19, backZ = 0.06, chestY = 1.28, kneeZ = -0.165 } = {}) {
  const out = [];
  const ry = ARM_RY + PROUD, rz = ARM_RZ + PROUD;
  for (const s of [1, -1]) {
    if (arm) out.push([s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
      wrapX(s * 0.25, ARM_Y, ARM_Z, ry, rz, 0.1, c.accent),                                           // 완장(위팔 가운데를 넓게)
      wrapX(s * 0.172, ARM_Y, ARM_Z, ry + 0.002, rz + 0.002, 0.05, c.accent, Math.PI * 1.5 - 1.2, 2.4)  // 어깨 패치(바깥쪽 곡면)
    ])]);
    // 아래팔 소매 끝 얇은 띠(아래팔 단면: 중심 y 1.374, z -0.069, 반지름 0.056·0.055)
    out.push([s > 0 ? 'LowerArmR' : 'LowerArmL', merge([wrapX(s * 0.5, 1.374, -0.069, 0.056 + PROUD, 0.055 + PROUD, 0.05, c.accent)])]);
    // 허벅지 띠(단면: 중심 x ±0.105, z -0.048, 반지름 좌우 0.053·앞뒤 0.092, 주머니 위)
    out.push([s > 0 ? 'UpperLegR' : 'UpperLegL', merge([wrapY(s * 0.105, 0.86, -0.048, 0.053 + PROUD, 0.092 + PROUD, 0.06, c.accent)])]);
    // 무릎 앞의 작은 팀 색 줄(무릎 보호대를 찬 대원은 그 앞면)
    out.push([s > 0 ? 'LowerLegR' : 'LowerLegL', merge([box(0.08, 0.02, 0.006, s * 0.11, 0.515, kneeZ, c.accent)])]);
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
  // 앞판·뒤판은 높이로 나눈 판(slab): 몸에 맞춰 옮길 때 몸 굴곡을 따라 휘어 판 위 주머니·표식이 묻히지 않는다
  const parts = [
    slab(w, h, d, 0, y, fz, hex),
    ...straps(dark, { front: fz, back: back ? bz : BODY.back + 0.012 }),
    ...[1, -1].map((s) => box(0.026, 0.12, bz - fz - 0.02, s * (BODY.side + 0.017), y - 0.08, (fz + bz) / 2, dark))   // 옆구리 띠
  ];
  if (back) parts.push(slab(w - 0.01, h - 0.02, d, 0, y - 0.01, bz, hex));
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
function headset(H, { cup, band = cup, r = 0.037, d = 0.03, mic = 0, mark = null }) {
  const out = [], top = {};
  for (const s of [1, -1]) {
    // 귀덮개 안쪽 쿠션이 귓바퀴 바깥 끝을 4 mm 감싼다
    const e = H.ear(s), cx = e.p[0] + s * (d / 2 - 0.004), cy = e.p[1] + 0.004, cz = e.p[2] + 0.004;
    out.push(cylX(r, d, 14, cx, cy, cz, cup));
    if (mark) out.push(cylX(r * 0.62, 0.006, 12, cx + s * (d / 2 + 0.002), cy, cz, mark));
    top[s] = [cx - s * 0.004, cy + r * 0.82, cz];
    if (s === mic) {
      const a = [cx - s * 0.004, cy - r * 0.45, cz - r * 0.7], tip = H.at(s * 34, -33, 0.02).p;   // 입꼬리(yaw 13.5, pitch -33) 바깥 볼 옆
      const mid = [(a[0] + tip[0]) / 2 + s * 0.012, (a[1] + tip[1]) / 2 - 0.006, (a[2] + tip[2]) / 2];
      out.push(tube([a, mid, tip], 0.0042, 5, band), ball(0.009, 0.009, 0.012, tip[0], tip[1], tip[2], 0x1a1c1f, 6, 5));
    }
  }
  // 띠는 앞뒤로 넓고(2.2 cm) 머리 쪽으로 얇다
  const arc = (s) => [24, 44, 62, 77].map((p) => H.over(s * 90, p, 0.0035).p);
  out.push(tube([top[1], ...arc(1), H.over(0, 90, 0.0035).p, ...arc(-1).reverse(), top[-1]], 0.011, 6, band, 0.3, [0, 0, 1]));
  return out;
}

/** 목 둘레 천(넥 게이터·스카프): 목 단면보다 조금 큰 고리 */
function neckWrap(hex, { r = 0.074, y0 = 1.468, y1 = 1.52, lump = 0.006 } = {}) {
  return lathe([[r - 0.004, y0], [r + lump, (y0 * 2 + y1) / 3], [r + lump * 0.6, (y0 + y1 * 2) / 3], [r - 0.006, y1]], 12, 0, 0, BODY.neckZ - 0.006, hex, 1, 0.98);
}

/**
 * 목에 건 헤드셋·귀마개: 쇄골 위에서 앞을 보는 귀덮개 둘과 목 뒤로 넘어가는 띠. 'neck'으로 옮긴다(목을 따라 앞뒤로만).
 * o = { r 반지름, d 두께, x·y·z 오른쪽 귀덮개 자리(왼쪽은 거울), mark 귀덮개 바깥 원판 색(없으면 없음) }
 */
function neckHeadset(cup, band, { r = 0.038, d = 0.03, x = 0.078, y = 1.425, z = -0.14, mark = null } = {}) {
  const out = [1, -1].flatMap((s) => [
    place(cylX(r, d, 14, 0, 0, 0, cup), s * x, y, z, 0, s * 0.85, 0),
    ...(mark === null ? [] : [place(cylX(r * 0.68, 0.006, 12, 0, 0, 0, mark), s * (x + 0.012), y, z - 0.013, 0, s * 0.85, 0)])
  ]);
  const half = [[x - 0.006, y + 0.025, z + 0.015], [x + 0.007, y + 0.065, z + 0.07], [x - 0.008, y + 0.08, z + 0.14]];
  out.push(tube([...half, [0, y + 0.085, z + 0.188], ...half.map(([a, b, cc]) => [-a, b, cc]).reverse()], 0.011, 6, band, 0.3, [0, 1, 0]));
  return out;
}

/**
 * 안경테(맨머리 남성 얼굴, Head 뼈·아바타 공간): 두 눈 앞의 네모난 테, 콧등 다리, 경첩과 귀까지 가는 다리. 렌즈는 비워 눈이 보인다.
 * 남성 맨머리를 잰 자리: 눈 가운데 x ±0.032 · y 1.641, 테 앞면 z -0.197, 눈높이 머리 옆면 x ±0.077
 */
function eyeglasses(hex, { y = 1.641, z = -0.197 } = {}) {
  const out = [box(0.016, 0.004, 0.004, 0, y + 0.006, z, hex, 0)];   // 콧등 다리
  for (const s of [1, -1]) {
    const cx = s * 0.032;
    out.push(
      box(0.05, 0.004, 0.004, cx, y + 0.0145, z, hex, 0), box(0.046, 0.0035, 0.004, cx, y - 0.0145, z, hex, 0),   // 테 위·아래
      box(0.004, 0.025, 0.004, cx + 0.023, y, z, hex, 0), box(0.004, 0.025, 0.004, cx - 0.023, y, z, hex, 0),     // 테 옆
      box(0.022, 0.004, 0.004, s * 0.0685, y + 0.005, z + 0.001, hex, 0),                                         // 경첩
      box(0.003, 0.004, 0.1, s * 0.0785, y + 0.005, z + 0.055, hex, 0)                                            // 귀까지 가는 다리
    );
  }
  return out;
}

/** 외눈 야간 투시경(앞 -Z = 대물렌즈, +Z = 접안부). 가슴에 걸어 둔다 */
function monoParts() {
  return [
    cylZ(0.02, 0.075, 10, 0, 0, 0, NVG), cylZ(0.016, 0.006, 10, 0, 0, -0.04, NVG_LENS),
    cylZ(0.015, 0.022, 10, 0, 0, 0.047, 0x1b1e21), box(0.03, 0.02, 0.034, 0, 0.022, 0.006, NVG, 0)
  ];
}

/** 무릎 보호대(정강이 뼈에 붙는 둥근 모서리 판, 위가 조금 앞으로 기운다). 앞면이 z -0.1825라 팀 색 줄은 teamMarks({ kneeZ: KNEE_PAD_Z })로 그 앞 2 mm에 붙인다 */
const KNEE_PAD_Z = -0.1875;
const kneePads = (hex) => [1, -1].map((s) => [s > 0 ? 'LowerLegR' : 'LowerLegL', merge([rbox(0.1, 0.12, 0.035, s * 0.11, 0.515, -0.165, -0.06, 0, 0, hex)])]);

/** 정강이 보호판(무릎 아래, 장비 색) */
const shinGuards = (hex, mark = null) => [1, -1].map((s) => [s > 0 ? 'LowerLegR' : 'LowerLegL', merge([
  box(0.11, 0.14, 0.035, s * 0.116, 0.36, -0.15, hex),
  ...(mark === null ? [] : [box(0.094, 0.022, 0.006, s * 0.116, 0.4, -0.1705, mark, 0)])   // 보호대 윗단 팀 색 줄(갑옷이 다른 표식을 가리는 대원)
])]);

/* ---------------- 대원별 장비 ----------------
 * 머리에는 쓰개를 씌우지 않는다(헬멧·후드·복면·모자·가리개 없음). 머리 실루엣은 머리 모양(operator-hair.js)이 맡고,
 * 머리 장비는 맨머리 위에 쓰는 헤드셋과 얼굴 앞의 안경뿐이다(귀마개·비행 헤드셋은 목에 건다). 빛나는 부분은 작은 팀 색 표시등(strobe) 하나 정도로 줄인다.
 */
const ANTENNA = 0x161819, BINO = 0x232628, LENS_DK = gloss(0x34505e);
const SHEMAGH = weave(0xc9b089), SHEMAGH_DK = weave(0x8a6d48), SHADES = gloss(0x14171a), CANTEEN = weave(0x9c8a68), CANTEEN_DK = 0x2b2a26;
const NVG = 0x2c3035, NVG_LENS = gloss(0x2e5a46);
const LEATHER = 0x6b4a32, LEATHER_DK = 0x4a3324, HIVIS = 0xd9a520, REFLECT = gloss(0xc9ced2), BUCKLE = metal(0x8c9196);

/*
 * 앞의 7명은 소유자 시안(앞뒤 전신 그림)의 장비 윤곽과 색 덩어리를 따른다. 팀 완장·띠는 시안과 달리 양쪽 모두 두르고,
 * 배낭이 등 표식을 가리면 배낭에 팀 색 띠를 둔다(팀 색 면적 10~18%).
 */
const KITS = Object.freeze({
  /* 보병: 검은 판 조끼(앞 탄창 주머니 셋)와 왼쪽 가슴 무전기·짧은 안테나, 오른쪽 마이크가 달린 올리브 헤드셋, 오른 허벅지 권총집, 왼쪽 허리·허리 뒤 주머니 */
  trooper: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark);
    const pc = carrier({ hex: cloth, dark });
    return [
      ['Head', merge(headset(H, { cup: 0x3b3f36, band: 0x24262a, mic: 1 }))],
      ['Chest', merge([
        ...pc.parts,
        ...pouches([-0.07, 0, 0.07], 1.14, pc.frontZ, dark, cloth),
        box(0.05, 0.1, 0.03, -0.1, 1.33, pc.frontZ - 0.012, dark),                                   // 무전기(왼쪽 가슴)
        rod([-0.108, 1.38, pc.frontZ - 0.014], [-0.118, 1.47, pc.frontZ - 0.022], 0.005, ANTENNA)    // 짧은 안테나
      ])],
      ['Hips', merge([
        box(0.1, 0.1, 0.05, -0.08, 0.95, 0.095, dark),                                               // 허리 뒤 왼쪽 주머니
        box(0.06, 0.09, 0.07, -0.165, 0.93, -0.07, cloth)                                            // 왼쪽 허리 주머니
      ])],
      ['UpperLegR', merge([
        box(0.05, 0.14, 0.09, 0.2, 0.8, -0.06, dark), box(0.054, 0.035, 0.07, 0.2, 0.86, -0.075, cloth),   // 오른 허벅지 권총집
        wrapY(0.1, 0.77, -0.055, 0.092, 0.098, 0.02, dark)                                           // 허벅지 끈
      ])],
      ...kneePads(c.gearDark),
      ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004, kneeZ: KNEE_PAD_Z })
    ];
  },

  /* 정찰병: 연한 카키 가슴 장비(가운데 쌍안경 주머니에 세워 꽂은 쌍안경, 양옆 주머니), 가는 등 물주머니와 오른 어깨로 넘어온 빨대, 왼쪽 허리 주머니 */
  scout: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark), rz = BODY.front - 0.018;
    return [
      ['Chest', merge([
        box(0.24, 0.09, 0.026, 0, 1.18, rz, cloth),                                                  // 가슴 장비 판(가슴 높이)
        box(0.12, 0.1, 0.05, 0, 1.21, rz - 0.035, cloth), box(0.124, 0.016, 0.054, 0, 1.254, rz - 0.036, dark),   // 가운데 쌍안경 주머니와 덮개
        cyl(0.019, 0.019, 0.07, 10, -0.025, 1.285, rz - 0.04, BINO), cyl(0.019, 0.019, 0.07, 10, 0.025, 1.285, rz - 0.04, BINO),   // 세워 꽂은 쌍안경
        cyl(0.015, 0.015, 0.008, 10, -0.025, 1.322, rz - 0.04, LENS_DK), cyl(0.015, 0.015, 0.008, 10, 0.025, 1.322, rz - 0.04, LENS_DK),
        ...pouches([-0.105, 0.105], 1.175, rz - 0.013, cloth, dark, { w: 0.05, h: 0.075, d: 0.03 }),   // 양옆 주머니
        box(0.2, 0.016, 0.012, 0, 1.35, rz - 0.004, dark, 0),                                        // 가슴 끈
        ...straps(dark, { front: rz, back: BODY.back + 0.012, y0: 1.22, w: 0.034 }),
        slab(0.17, 0.3, 0.04, 0, 1.25, BODY.back + 0.032, cloth),                                    // 가는 물주머니
        box(0.174, 0.045, 0.044, 0, 1.12, BODY.back + 0.032, c.accent),                              // 물주머니 아래·위 팀 색 띠(등 표식 대신)
        box(0.174, 0.03, 0.044, 0, 1.385, BODY.back + 0.032, c.accent),
        tube([[0.07, 1.36, BODY.back + 0.04], [0.1, 1.49, 0.0], [0.105, 1.507, -0.08], [0.1, 1.41, rz - 0.02], [0.085, 1.33, rz - 0.03]], 0.0055, 5, 0x2f3330)   // 빨대
      ])],
      ['Hips', merge([box(0.06, 0.09, 0.07, -0.165, 0.93, -0.07, dark)])],                           // 왼쪽 허리 주머니
      ...teamMarks(c, { back: false, chest: false })
    ];
  },

  /* 공병: 조끼 없는 코요테 작업복(왼쪽 가슴 주머니의 반사띠), 목에 건 귀마개, 가죽 공구 벨트(앞 주머니 둘·줄자·오른 허리에 건 노란 장갑), 허리 뒤 주머니. 맨손 */
  sapper: (c, look, H) => {
    return [
      ['Chest', merge(neckHeadset(0x2a2c2f, 0x2a2c2f, { r: 0.042, d: 0.034, x: 0.085, y: 1.43, z: -0.15 })), 'neck'],   // 목에 건 귀마개
      ['Chest', merge([
        box(0.085, 0.08, 0.012, -0.075, 1.29, BODY.front - 0.004, c.uniform),                        // 왼쪽 가슴 주머니(작업복 천)
        box(0.07, 0.016, 0.004, -0.075, 1.33, BODY.front - 0.012, REFLECT, 0),                       // 주머니 위 반사띠
        box(0.085, 0.08, 0.012, 0.075, 1.29, BODY.front - 0.004, c.uniform)                          // 오른쪽 가슴 주머니
      ])],
      ['Hips', merge([
        wrapY(0, 0.915, -0.048, 0.155, 0.121, 0.045, LEATHER_DK),                                    // 가죽 공구 벨트
        ...[1, -1].flatMap((s) => [
          box(0.075, 0.1, 0.045, s * 0.12, 0.865, -0.155, LEATHER),                                  // 앞 공구 주머니
          box(0.012, 0.05, 0.012, s * 0.105, 0.93, -0.165, s > 0 ? 0x9aa3ad : 0x2b2c2e, 0)           // 주머니에 꽂은 공구 손잡이
        ]),
        box(0.09, 0.1, 0.05, -0.08, 0.88, 0.09, LEATHER),                                            // 허리 뒤 왼쪽 주머니
        box(0.05, 0.05, 0.03, 0.06, 0.9, -0.18, HIVIS),                                              // 줄자
        box(0.05, 0.12, 0.022, 0.185, 0.82, -0.07, HIVIS), box(0.012, 0.03, 0.012, 0.185, 0.89, -0.07, BUCKLE, 0)   // 오른 허리에 건 장갑과 고리
      ])],
      ...kneePads(0x1e1f21),                                                                       // 검은 무릎 보호대
      ...teamMarks(c, { chest: false, kneeZ: KNEE_PAD_Z })                                       // 등에는 작업복 위 팀 색 표식
    ];
  },

  /* 통신병: 왼쪽 마이크가 달린 올리브 헤드셋과 안경, H자 멜빵과 가슴 끈, 등에 멘 올리브 무전기 배낭(곧게 선 긴 안테나), 허리 양쪽 주머니 */
  signal: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark), b = BODY.back + 0.05;
    return [
      ['Head', merge([...headset(H, { cup: 0x3a3f33, band: 0x23262a, mic: -1 }), ...eyeglasses(0x1d1f22)])],
      ['Chest', merge([
        ...straps(dark, { front: BODY.front - 0.012, back: BODY.back + 0.012, y0: 1.08, w: 0.04 }),    // H자 멜빵
        box(0.2, 0.022, 0.012, 0, 1.33, BODY.front - 0.02, dark, 0), box(0.03, 0.03, 0.014, 0, 1.33, BODY.front - 0.028, BUCKLE, 0),   // 가슴 끈과 버클
        slab(0.21, 0.32, 0.085, 0, 1.23, b, cloth),                                                  // 무전기 배낭
        box(0.216, 0.07, 0.09, 0, 1.115, b, c.accent),                                               // 배낭 아래 팀 색 띠(등 표식 대신)
        ...[1.31, 1.27, 1.23, 1.19].map((y) => box(0.18, 0.01, 0.006, 0, y, b + 0.045, dark, 0)),    // 배낭 겉 끈 줄
        box(0.12, 0.06, 0.03, 0, 1.36, b + 0.05, dark),                                              // 배낭 위 주머니
        box(0.028, 0.03, 0.028, 0.08, 1.4, b + 0.02, dark),                                          // 안테나 받침(오른쪽 위)
        tube([[0.08, 1.41, b + 0.02], [0.086, 1.62, b + 0.03], [0.094, 1.84, b + 0.042]], 0.0045, 5, ANTENNA)   // 곧게 선 긴 안테나
      ])],
      ['Hips', merge([1, -1].map((s) => box(0.06, 0.09, 0.07, s * 0.165, 0.93, -0.07, dark)))],     // 허리 양쪽 주머니
      ...teamMarks(c, { back: false, chest: false })
    ];
  },

  /* 사막 레인저: 목에 두른 모래색 스카프와 앞 자락, 모래색 가슴 장비(주머니 넷)에 건 선글라스, 등의 H자 멜빵(팀 색 가로 띠), 허리 양쪽 수통. 배낭 없음 */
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
        ...straps(dark, { front: rz, back: BODY.back + 0.014, y0: 1.08 }),
        box(0.22, 0.05, 0.01, 0, 1.25, BODY.back + 0.022, c.accent, 0),                              // 등 H자 멜빵의 가로 띠(팀 색, 등 표식 대신)
        rbox(0.05, 0.022, 0.01, 0.06, 1.345, -0.17, 0.5, 0.2, 0.1, SHADES, 0), rbox(0.05, 0.022, 0.01, 0.06, 1.322, -0.176, 0.5, 0.2, 0.1, SHADES, 0)   // 조끼에 건 선글라스
      ])],
      ['Hips', merge([1, -1].flatMap((s) => [cyl(0.045, 0.045, 0.13, 12, s * 0.18, 0.93, 0.02, CANTEEN), cyl(0.018, 0.018, 0.03, 8, s * 0.18, 1.01, 0.02, CANTEEN_DK)]))],   // 수통 둘
      ...teamMarks(c, { back: false, chestY: 1.2, chestZ: rz - 0.045 })
    ];
  },

  /* 야간 작전병: 온통 검은 차림, 겉 끈 줄만 있는 민 판 조끼, 왼쪽 가슴 위에 걸어 둔 외눈 투시경, 정강이 보호판 */
  night: (c, look, H) => {
    const cloth = weave(c.gear), dark = weave(c.gearDark);
    const pc = carrier({ hex: cloth, dark, h: 0.28, d: 0.04 });
    return [
      ['Chest', merge([
        ...pc.parts,
        ...[1.19, 1.22, 1.25, 1.28].map((y) => box(0.24, 0.01, 0.006, 0, y, pc.frontZ - 0.003, dark, 0)),   // 겉 끈 줄
        place(merge(monoParts()), -0.07, 1.31, pc.frontZ - 0.03, -(Math.PI / 2 - 0.3), 0, 0)          // 왼쪽 가슴 위 외눈 투시경(대물렌즈가 아래)
      ])],
      ...kneePads(c.gearDark),
      ...shinGuards(c.gearDark),
      ...teamMarks(c, { chestY: 1.13, chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004, kneeZ: KNEE_PAD_Z })
    ];
  },

  /* 중장갑병: 앞이 평평한 두꺼운 판 조끼(옆판·배 덮개), 세운 방탄 깃(얼굴은 드러난다), 둥근 어깨 장갑 아래로 보이는 완장, 정강이 판 */
  heavy: (c, look, H) => {
    // 시안처럼 광택 없는 천 덮개 판과 무광 플라스틱 어깨 장갑(금속 반사로 밝게 뜨지 않게)
    const plate = weave(c.gear), shellC = paint(mix(c.gear, '#ffffff', 0.06)), dark = paint(mix(c.gear, '#000000', 0.3)), pad = weave(c.gearDark), light = weave(mix(c.gear, '#ffffff', 0.1));
    const pc = carrier({ hex: plate, dark: pad, w: 0.27, h: 0.32, d: 0.06, lift: 0.004 });
    const pads = [1, -1].flatMap((s) => [
      [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
        place(shell(1, 10, 4, 0, TAU, 0, Math.PI * 0.5, 0.1, 0.07, 0.105, 0, 0, 0, shellC), s * 0.2, 1.432, -0.05, 0, 0, -s * 0.14),              // 둥근 어깨 장갑
        place(lathe([[0, 0], [1, 0]], 10, 0, 0, 0, 0x1c1e21, 0.098, 0.103), s * 0.2, 1.432, -0.05, 0, 0, -s * 0.14),                          // 밑을 막는 안판
        place(shell(1, 10, 2, 0, TAU, Math.PI * 0.3, Math.PI * 0.2, 0.103, 0.072, 0.108, 0, 0, 0, c.accent), s * 0.2, 1.432, -0.05, 0, 0, -s * 0.14)   // 가장자리 팀 색 테
      ])],
      // 어깨 장갑 아래로 보이는 완장(완장은 따로 두어 팔을 따라 옮긴다)
      [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([wrapX(s * 0.29, 1.383, -0.052, 0.06, 0.059, 0.07, c.accent)])]
    ]);
    return [
      ['Chest', merge([
        ...pc.parts,
        ...[1, -1].map((s) => box(0.03, 0.16, 0.15, s * (BODY.side + 0.012), 1.16, -0.06, plate)),   // 옆판
        box(0.25, 0.024, 0.01, 0, 1.372, pc.frontZ - 0.004, c.accent, 0)                               // 앞판 윗단 팀 색 띠
      ])],
      ['Chest', merge([
        lathe([[0.135, 1.425], [0.128, 1.47], [0.11, 1.505]], 16, 0, 0, -0.035, light, 1, 0.92, Math.PI + 0.85, TAU - 1.7),   // 세운 방탄 깃(앞은 트임, 목을 따라 옮긴다)
        flipped(lathe([[0.129, 1.425], [0.122, 1.47], [0.104, 1.505]], 16, 0, 0, -0.035, 0x1c1e21, 1, 0.92, Math.PI + 0.85, TAU - 1.7))
      ]), 'neck'],
      ['Hips', merge([rbox(0.24, 0.1, 0.028, 0, 1.03, -0.205, 0.12, 0, 0, plate)])],                 // 배 덮개
      ...pads,
      ...kneePads(dark),
      ...shinGuards(dark),
      ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004, arm: false, kneeZ: KNEE_PAD_Z })
    ];
  },

  // 정예·특수·코인 전용 대원 10명(engine/operator-kits.js)
  ...makeEliteKits({ BODY, teamMarks, shinGuards, kneePads, KNEE_PAD_Z, straps, carrier, pouches, headset, neckWrap, neckHeadset })
});

export const GEAR_KITS = Object.freeze(Object.keys(KITS));

/**
 * 장비 묶음 → [[뼈 이름, 지오메트리], ...]. colors = { uniform, accent, strobe(적외선 표시등, 밝은 팀 색), gear } (hex 숫자), look = 대원 모양(operator-look.js),
 * head = 맨머리 살 부품 목록(헤드셋이 머리 겉면을 재서 앉는다. 없으면 근사 머리)
 */
export function gearOf(kit, colors, look = null, head = null, body = null) {
  const make = KITS[kit];
  if (!make) throw new Error('모르는 장비 묶음: ' + kit); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  const c = { ...colors, gearDark: mix(colors.gear, '#000000', 0.35) };
  return make(c, look, headOf(look || {}, head)).map(([bone, geo, mode]) => [bone, fitTo(geo, body, mode === undefined ? fitModeOf(bone) : mode)]);
}

/** 기준 몸 좌표로 만든 장비를 몸 단면 표(body)에 맞춰 옮긴다(engine/operator-fit.js). 머리 장비와 몸 표가 없을 때는 그대로 */
function fitTo(geo, body, mode) {
  if (!body || !mode) return geo;
  const n = geo.attributes.normal;
  const { pos, nor } = refitPositions(body, mode, geo.attributes.position.array, n ? n.array : null);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (nor) geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return geo;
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

const glassesGeo = new Map();
/**
 * 좀비 증강 AI 안경(아바타 공간, 눈 앞). 맨머리 메시를 잰 자리: 눈 높이 y 1.639, 콧등 앞면 z -0.192(남) · -0.184(여), 눈높이 머리 옆면 x ±0.075 · ±0.071.
 * avatarId의 몸 종류(남·여 머리)에 맞춘 모양을 돌려준다(없으면 남성 머리)
 */
export function glassesGeometry(avatarId = null) {
  const f = avatarId ? bodyOf(lookOf(avatarId)) === 'f' : false, k = f ? 'f' : 'm';
  if (!glassesGeo.has(k)) {
    const z = f ? -0.19 : -0.198, side = f ? 0.072 : 0.076, y = 1.641, LENS = 0x35eaff, FRAME = 0x132a35;
    glassesGeo.set(k, merge([
      box(0.056, 0.032, 0.01, -0.032, y, z - 0.005, LENS), box(0.056, 0.032, 0.01, 0.032, y, z - 0.005, LENS),   // 렌즈
      box(0.014, 0.008, 0.012, 0, y + 0.006, z - 0.006, FRAME),                                                    // 콧등 다리
      ...[1, -1].flatMap((s) => [
        box(side - 0.058, 0.01, 0.012, s * (side + 0.058) / 2, y + 0.006, z - 0.004, FRAME),                      // 경첩(렌즈 바깥 → 옆머리)
        box(0.008, 0.01, 0.13, s * (side + 0.004), y + 0.006, z + 0.063, FRAME)                                    // 다리(귀 쪽으로)
      ])
    ]));
  }
  return glassesGeo.get(k);
}
