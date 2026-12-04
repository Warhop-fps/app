/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드의 블록 대원(상자로 쌓은 대원) 모양 표와 정점 배열(순수 데이터). 대원마다 큰 살색 정육면체 머리(얼굴이 드러난 맨머리), 몸통, 팔다리 상자에
 *          머리카락·수염·헤드셋 상자와 등 장비 상자를 얹고, 팀 표식(완장·허리띠·허벅지 띠)은 팀 색 칸으로 남긴다.
 *          three.js에 의존하지 않아 node 시험에서 바로 잰다. 지오메트리로 감싸는 일은 engine/operator-voxel.js가 한다.
 */
/*
 *   voxelBoxes(id, joints)                 → [{ bone, min:[x,y,z], max:[x,y,z], hex, fx, tm }]   (바인드 자세 상자 목록)
 *   voxelArrays(id, joints, boneIndex)     → { position, normal, color, fx, tm, skinIndex, skinWeight, index, boxes, triangles }
 *   voxelTeamColors(arrays, team)          → 그 팀 색으로 칠한 color 배열(선형 RGB). team = 'owner' | 'charterer' | 'neutral'
 *
 * 좌표: 대원 모양(operator-model.js shapeOf)과 같은 바인드 공간이다. 아바타 공간(밀기 전), 발바닥 y 0, 정면 -Z, T자세.
 *   joints = { 뼈 이름: [x, y, z] } 쉬는 자세의 뼈 위치(tpl.rest의 pos). 팔·다리 상자를 뼈 자리에 맞춰 놓는 데 쓴다.
 * 상자 하나는 뼈 하나에 통째로 붙는다(무게 1). 그래서 같은 뼈대·동작 클립·조준 자세·이모트를 그대로 쓴다.
 * 색: hex는 sRGB이고 배열의 color는 선형 RGB다(three.js Color가 hex를 읽을 때와 같은 변환).
 * tm(팀 칸): 0 = 고정 색, 1 = 팀 강조색 표식, 2 = 전투복(어두운 팀 색), 3 = 표시등(강조색을 밝힌 색). 팀을 바꿀 때 이 칸만 다시 칠한다.
 */
import { lookOf, OPERATOR_IDS, colorOf, teamLookOf, FIXED_COLORS, HAIR_COLORS } from './operator-look.js';

/** 표면 종류(engine/operator-prims.js FX와 같은 값. 그 파일은 three.js를 불러서 여기서 다시 적는다. 시험이 둘을 대조한다) */
export const VOXEL_FX = Object.freeze({ PLAIN: 0, CLOTH: 1, GLOSS: 2, GLOW: 3, SKIN: 4, HAIR: 5, METAL: 6, WEAVE: 7 });
/** 팀 칸 */
export const VOXEL_TM = Object.freeze({ NONE: 0, MARK: 1, UNIFORM: 2, STROBE: 3 });
/** 블록 머리: 한 변(m)과 가운데(engine/operator-gear.js HEAD_CENTER와 같은 자리). 히트박스 머리 구(1.62 m, 반지름 0.14)를 덮는다 */
export const VOXEL_HEAD = Object.freeze({ size: 0.36, center: Object.freeze([0, 1.632, -0.058]) });
/** 대원 한 명의 삼각형 상한 */
export const VOXEL_TRIANGLE_BUDGET = 1500;
/** 팀 색 칸을 찍을 때 쓰는 중립 색(dev/operator-paint.html 기준 사진과 같은 값). 그림 도구가 팀 색을 무늬에 그려 넣지 않게 한다 */
export const VOXEL_NEUTRAL = Object.freeze({ 1: 0x77705e, 2: 0x5b6064, 3: 0xd8d8d0 });

const { PLAIN, CLOTH, GLOSS, GLOW, SKIN, HAIR, METAL, WEAVE } = VOXEL_FX;
const hexOf = (s) => (typeof s === 'number' ? s : parseInt(String(s).replace('#', ''), 16));
/** 두 색 섞기(sRGB 값 그대로, 모양 표에서 어두운 장비 색 등을 만들 때만 쓴다) */
function mixHex(a, b, k) {
  const A = hexOf(a), B = hexOf(b);
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round(((A >> s) & 255) * (1 - k) + ((B >> s) & 255) * k) << s;
  return out;
}
const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
/** sRGB hex → 선형 [r, g, b] */
export function linearOf(hex) {
  const h = hexOf(hex);
  return [toLinear(((h >> 16) & 255) / 255), toLinear(((h >> 8) & 255) / 255), toLinear((h & 255) / 255)];
}

/* ---------------- 상자 쌓기 ---------------- */

/**
 * 상자 목록을 모으는 도구. add(뼈, x0, x1, y0, y1, z0, z1, hex, fx, tm)으로 한 개, sym(오른쪽 뼈, 왼쪽 뼈, …)으로
 * 오른쪽(+X)에 하나 놓고 왼쪽(-X)에 거울로 하나 더 놓는다(x0·x1은 오른쪽 기준).
 */
function stack() {
  const list = [];
  const add = (bone, x0, x1, y0, y1, z0, z1, hex, fx = PLAIN, tm = 0) => {
    list.push({ bone, min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], hex: hexOf(hex), fx, tm });
  };
  const sym = (boneR, boneL, x0, x1, y0, y1, z0, z1, hex, fx, tm) => {
    add(boneR, x0, x1, y0, y1, z0, z1, hex, fx, tm);
    add(boneL, -x1, -x0, y0, y1, z0, z1, hex, fx, tm);
  };
  return { list, add, sym };
}

/** 모든 대원의 기본 몸: 몸통 셋, 팔(위·아래·손), 다리(허벅지·정강이·군화 목·발), 팀 표식, 조끼 판 */
function bodyBoxes(S, look, J, c) {
  const { add, sym } = S;
  const f = look.build === 'f', mech = look.build === 'mech';
  const w = f ? 0.9 : 1;                         // 여성 체형: 어깨·허리를 조금 좁힌다
  const t = f ? 0.92 : 1;                        // 팔다리 굵기
  const armY = J.UpperArmR[1] + 0.03;            // 팔 상자 가운데를 뼈 선보다 조금 위로: 팔을 내리면 바깥으로 나와 몸통에 덜 묻힌다
  const armZ = J.UpperArmR[2];
  const sh = J.UpperArmR[0], el = J.LowerArmR[0], wr = J.WristR[0];
  const hipX = J.UpperLegR[0], hipY = J.UpperLegR[1], kneeY = J.LowerLegR[1];
  const legZ = (J.UpperLegR[2] + J.LowerLegR[2]) / 2;
  const footZ = J.FootR[2];
  const U = c.uniform, UFX = c.suitFx;
  // 몸통: 골반(Hips) · 배(Torso) · 가슴(Chest). 이음매가 벌어지지 않게 조금씩 겹친다
  add('Hips', -0.185 * w, 0.185 * w, 0.83, 1.03, -0.17, 0.06, U, UFX, 2);
  add('Torso', -0.18 * w, 0.18 * w, 1.0, 1.2, -0.165, 0.055, U, UFX, 2);
  add('Chest', -0.2 * w, 0.2 * w, 1.18, 1.46, -0.18, 0.07, U, UFX, 2);
  // 조끼 판(앞·뒤): 장비 색
  if (!mech) {
    add('Chest', -0.15 * w, 0.15 * w, 1.16, 1.42, -0.198, -0.178, c.gear, WEAVE);
    add('Chest', -0.15 * w, 0.15 * w, 1.16, 1.42, 0.068, 0.084, c.gear, WEAVE);
  }
  // 허리띠(팀 색)와 버클
  add('Hips', -0.195 * w, 0.195 * w, 0.985, 1.035, -0.18, 0.07, c.accent, WEAVE, 1);
  add('Hips', -0.035, 0.035, 0.99, 1.03, -0.188, -0.18, 0x8a8f94, METAL);
  // 팔: 위팔·아래팔(전투복), 완장(팀 색), 손(장갑)
  const a = 0.065 * t, b = 0.058 * t;
  sym('UpperArmR', 'UpperArmL', sh + 0.01, el + 0.01, armY - a, armY + a, armZ - a, armZ + a, U, UFX, 2);
  sym('UpperArmR', 'UpperArmL', sh + 0.1, sh + 0.14, armY - a - 0.008, armY + a + 0.008, armZ - a - 0.008, armZ + a + 0.008, c.accent, WEAVE, 1);
  sym('LowerArmR', 'LowerArmL', el, wr + 0.005, armY - b, armY + b, armZ - b - 0.01, armZ + b - 0.01, U, UFX, 2);
  sym('WristR', 'WristL', wr, wr + 0.1, armY - 0.055 * t, armY + 0.055 * t, armZ - 0.075, armZ + 0.035, c.glove, WEAVE);
  // 다리: 허벅지·정강이(전투복), 허벅지 띠(팀 색), 군화 목과 발
  const g = 0.09 * t, h = 0.082 * t;
  sym('UpperLegR', 'UpperLegL', hipX - g, hipX + g, kneeY - 0.01, hipY + 0.03, legZ - 0.1, legZ + 0.1, U, UFX, 2);
  sym('UpperLegR', 'UpperLegL', hipX - g - 0.008, hipX + g + 0.008, 0.7, 0.74, legZ - 0.108, legZ + 0.108, c.accent, WEAVE, 1);
  sym('LowerLegR', 'LowerLegL', hipX - h, hipX + h, 0.19, kneeY + 0.02, legZ - 0.088, legZ + 0.088, U, UFX, 2);
  sym('LowerLegR', 'LowerLegL', hipX - h - 0.008, hipX + h + 0.008, 0.075, 0.2, legZ - 0.096, legZ + 0.096, c.boot, PLAIN);
  sym('FootR', 'FootL', hipX - 0.088, hipX + 0.088, 0, 0.085, footZ - 0.17, footZ + 0.1, c.boot, PLAIN);
}

/** 머리 상자의 범위(머리 칸 x0..x1, y0..y1, z0(얼굴)..z1(뒤통수)) */
function headBox() {
  const s = VOXEL_HEAD.size / 2, [cx, cy, cz] = VOXEL_HEAD.center;
  return { x0: cx - s, x1: cx + s, y0: cy - s, y1: cy + s, z0: cz - s, z1: cz + s, cy };
}

/** 얼굴: 눈 둘, 눈썹, 입. kind = 'bare' | 'female' | 'masked'(복면: 눈 둘레만 살색) | 'none' */
function face(S, c, kind) {
  const { add, sym } = S;
  const H = headBox(), fz = H.z0, ey = H.cy + 0.005;
  if (kind === 'none') return;
  if (kind === 'masked') add('Head', -0.13, 0.13, ey - 0.035, ey + 0.045, fz - 0.006, fz + 0.01, c.skin, SKIN);
  const ez = kind === 'masked' ? fz - 0.012 : fz - 0.006;
  sym('Head', 'Head', 0.035, 0.085, ey - 0.02, ey + 0.025, ez, ez + 0.012, FIXED_COLORS.eye, GLOSS);
  sym('Head', 'Head', 0.05, 0.075, ey - 0.012, ey + 0.012, ez - 0.004, ez + 0.004, 0xe9ecef, GLOSS);   // 눈 반짝임
  if (kind === 'bare') sym('Head', 'Head', 0.03, 0.095, ey + 0.04, ey + 0.055, fz - 0.007, fz + 0.01, FIXED_COLORS.brow, PLAIN);
  if (kind === 'female') sym('Head', 'Head', 0.035, 0.09, ey + 0.042, ey + 0.05, fz - 0.006, fz + 0.01, FIXED_COLORS.brow, PLAIN);
  if (kind !== 'masked') add('Head', -0.045, 0.045, H.y0 + 0.07, H.y0 + 0.085, fz - 0.005, fz + 0.01, kind === 'female' ? 0xa4544e : mixHex(c.skin, 0x000000, 0.35), SKIN);
}

/* ---------------- 블록 머리카락·수염·헤드셋 ----------------
 * 블록 머리는 살색 정육면체(맨머리)다. 머리카락·수염·헤드셋을 그 위에 상자로 얹어 대원마다 머리 윤곽을 다르게 한다(헬멧·모자·복면 없음).
 * 얼굴(눈·눈썹·입)은 가리지 않는다: 앞머리는 눈썹 위(BROW)까지, 수염은 입 둘레를 비우고 붙인다.
 * H = headBox(): x0..x1 = ±0.18, y0..y1 = 1.452..1.812, z0 = 얼굴 면 -0.238, z1 = 뒤통수 0.122. 입은 y0 + 0.07 ~ 0.085, |x| < 0.045.
 */
const BROW = 0.065;          // 눈 높이(cy + 0.005)에서 눈썹 위까지
const MOUTH = { x: 0.045, y0: 0.07, y1: 0.085 };

/** 머리 모양 이름 → 블록 머리카락 */
function hairVoxels(S, c, H, look) {
  const { add, sym } = S;
  const h = c.hair, fade = mixHex(c.hair, c.skin, 0.55), buzz = mixHex(c.hair, c.skin, 0.25), F = HAIR;
  const brow = H.cy + BROW;
  /** 정수리 판: 두께 t, 앞·뒤·옆을 안으로 줄이거나(양수) 밖으로 늘인다(음수) */
  const top = (t, { inset = 0, front = 0, back = 0, x0 = H.x0 - 0.008 + inset, x1 = H.x1 + 0.008 - inset, hex = h } = {}) => add('Head', x0, x1, H.y1, H.y1 + t, H.z0 - 0.008 + front, H.z1 + 0.008 - back, hex, F);
  /** 앞머리: 이마 앞 두께 d, yLow까지 내려온다 */
  const fringe = (yLow, d = 0.012, x0 = H.x0 - 0.008, x1 = H.x1 + 0.008, hex = h) => add('Head', x0, x1, Math.max(brow, yLow), H.y1, H.z0 - d, H.z0, hex, F);
  /** 옆머리(양쪽): yLow까지, 앞 끝 zFront */
  const sides = (yLow, d = 0.01, hex = h, zFront = H.z0 + 0.09) => sym('Head', 'Head', H.x1, H.x1 + d, yLow, H.y1, zFront, H.z1 + d, hex, F);
  /** 뒷머리 */
  const nape = (yLow, d = 0.01, hex = h) => add('Head', H.x0 - d, H.x1 + d, yLow, H.y1, H.z1, H.z1 + d, hex, F);
  switch (look.hair) {
    case 'highTight':   // 옆·뒤는 살이 비치게, 위만 평평하게 남긴다
      top(0.028, { inset: 0.03, front: 0.03, back: 0.04 }); fringe(H.y1 - 0.025, 0.008); sides(H.cy + 0.01, 0.006, fade); nape(H.cy - 0.02, 0.006, fade); break;
    case 'textured':    // 들쭉날쭉한 앞머리
      top(0.045, { front: -0.01 }); fringe(H.y1 - 0.06, 0.02, H.x0 - 0.008, -0.05); fringe(H.y1 - 0.08, 0.02, -0.05, 0.06); fringe(H.y1 - 0.05, 0.02, 0.06, H.x1 + 0.008);
      sides(H.cy, 0.014); nape(H.cy - 0.03, 0.014); break;
    case 'buzz':        // 4 mm로 깎은 머리
      top(0.012, { hex: buzz }); fringe(H.y1 - 0.035, 0.008, H.x0 - 0.008, H.x1 + 0.008, buzz); sides(H.cy - 0.01, 0.008, buzz); nape(H.y0 + 0.08, 0.008, buzz); break;
    case 'sidePart':    // 왼쪽 가르마: 왼쪽은 낮게, 오른쪽은 솟게
      top(0.036, { x0: -0.07 }); top(0.02, { x1: -0.07 }); fringe(H.y1 - 0.045, 0.016); sides(H.cy, 0.012); nape(H.cy - 0.02, 0.012); break;
    case 'slickBack':   // 이마에서 부풀어 뒤로 넘긴 머리
      top(0.035, { back: -0.03 }); add('Head', H.x0 + 0.02, H.x1 - 0.02, H.y1, H.y1 + 0.06, H.z0 - 0.014, H.z0 + 0.08, h, F);
      sides(H.cy - 0.01, 0.014); nape(H.y0 + 0.05, 0.02); break;
    case 'curlyTop':    // 높고 둥근 곱슬 윗머리 + 살까지 민 옆머리, 또렷한 이마선
      add('Head', H.x0 - 0.01, H.x1 + 0.01, H.y1, H.y1 + 0.07, H.z0 - 0.01, H.z1 + 0.004, h, WEAVE);
      sym('Head', 'Head', 0.03, 0.1, H.y1 + 0.07, H.y1 + 0.088, H.z0 + 0.05, H.z1 - 0.06, h, WEAVE);
      fringe(H.y1 - 0.02, 0.012); sides(H.cy + 0.03, 0.005, fade); nape(H.cy, 0.005, fade); break;
    case 'shaved':      // 민머리(살 그대로)
      break;
    case 'undercut':    // 옆은 밀고 긴 윗머리를 뒤로 넘겨 처마처럼 덮는다
      add('Head', H.x0 + 0.015, H.x1 - 0.015, H.y1, H.y1 + 0.05, H.z0 - 0.012, H.z1 + 0.035, h, F);
      fringe(H.y1 - 0.02, 0.012, H.x0 + 0.015, H.x1 - 0.015); sides(H.cy, 0.005, fade); nape(H.cy - 0.03, 0.005, fade); break;
    case 'fauxHawk':    // 가운데 띠만 높이 세운다
      add('Head', -0.045, 0.045, H.y1, H.y1 + 0.085, H.z0 - 0.012, H.z1 - 0.02, h, F); top(0.01, { hex: buzz });
      sides(H.cy, 0.006, fade); nape(H.cy - 0.02, 0.006, fade); break;
    case 'crop':        // 이마에 반듯한 일자 앞머리
      top(0.03); fringe(H.y1 - 0.055, 0.022); sides(H.cy - 0.005, 0.008, buzz); nape(H.cy - 0.03, 0.008, buzz); break;
    case 'striped':     // 하얗게 물들인 짧은 머리 + 옆의 검은 줄
      top(0.032); fringe(H.y1 - 0.04, 0.014); sides(H.cy, 0.01); nape(H.cy - 0.02, 0.01);
      sym('Head', 'Head', H.x1 + 0.01, H.x1 + 0.014, H.y1 - 0.07, H.y1 - 0.05, H.z0 + 0.14, H.z1 - 0.01, 0x17181b, PLAIN);
      sym('Head', 'Head', H.x1 + 0.01, H.x1 + 0.014, H.y1 - 0.12, H.y1 - 0.1, H.z0 + 0.17, H.z1 - 0.02, 0x17181b, PLAIN); break;
    case 'topKnot':     // 짧은 옆머리 + 정수리 뒤 상투
      top(0.02, { inset: 0.01 }); add('Head', -0.045, 0.045, H.y1 + 0.02, H.y1 + 0.1, H.z1 - 0.1, H.z1 - 0.01, h, F);
      add('Head', -0.03, 0.03, H.y1 + 0.016, H.y1 + 0.03, H.z1 - 0.085, H.z1 - 0.025, 0x1d1e21, PLAIN);
      fringe(H.y1 - 0.02, 0.01); sides(H.cy, 0.006, fade); nape(H.cy - 0.02, 0.008, fade); break;
    case 'lowBun':      // 가운데 가르마, 목덜미 위 쪽머리
      top(0.022); fringe(H.y1 - 0.05, 0.014, H.x0 - 0.008, -0.012); fringe(H.y1 - 0.05, 0.014, 0.012, H.x1 + 0.008);
      sides(H.y0 + 0.08, 0.012, h, H.z0 + 0.06); nape(H.y0 + 0.05, 0.014);
      add('Head', -0.06, 0.06, H.y0 + 0.02, H.y0 + 0.11, H.z1 + 0.014, H.z1 + 0.08, h, F); break;
    case 'braid':       // 등으로 내려온 땋은 머리
      top(0.024); fringe(H.y1 - 0.05, 0.014, H.x0 - 0.008, 0.06); fringe(H.y1 - 0.03, 0.014, 0.06, H.x1 + 0.008);
      sides(H.y0 + 0.07, 0.012, h, H.z0 + 0.06); nape(H.y0 + 0.04, 0.014);
      add('Head', -0.035, 0.035, H.y0 - 0.2, H.y0 + 0.06, H.z1 + 0.014, H.z1 + 0.06, h, F);
      add('Head', -0.03, 0.03, H.y0 - 0.21, H.y0 - 0.19, H.z1 + 0.012, H.z1 + 0.062, 0x1d1e21, PLAIN); break;
    case 'highBun':     // 정수리 뒤 높이 묶은 쪽머리
      top(0.02); fringe(H.y1 - 0.03, 0.012); sides(H.cy - 0.03, 0.012, h, H.z0 + 0.07); nape(H.y0 + 0.07, 0.012);
      add('Head', -0.055, 0.055, H.y1, H.y1 + 0.09, H.z1 - 0.07, H.z1 + 0.04, h, F); break;
    case 'bob': {       // 비대칭 단발: 왼쪽이 길고 앞머리가 비스듬하다. 왼쪽 앞의 물들인 가닥은 팀 색
      top(0.03); fringe(H.y1 - 0.08, 0.016, H.x0 - 0.008, 0.02); fringe(H.y1 - 0.05, 0.016, 0.02, H.x1 + 0.008);
      add('Head', H.x1, H.x1 + 0.025, H.y0 + 0.04, H.y1, H.z0 + 0.05, H.z1 + 0.025, h, F);
      add('Head', H.x0 - 0.025, H.x0, H.y0 + 0.0, H.y1, H.z0 + 0.04, H.z1 + 0.025, h, F);
      nape(H.y0 + 0.03, 0.025);
      add('Head', H.x0 - 0.03, H.x0 - 0.025, H.y0 + 0.02, H.cy, H.z0 + 0.05, H.z0 + 0.09, c.accent, WEAVE, 1);
      break;
    }
    case 'pixie':       // 옆으로 쓸어 넘긴 짧은 앞머리
      top(0.035, { back: -0.02 }); fringe(H.y1 - 0.065, 0.018, H.x0 - 0.008, 0.06); fringe(H.y1 - 0.03, 0.018, 0.06, H.x1 + 0.008);
      sides(H.cy, 0.012); nape(H.cy - 0.02, 0.012); break;
    default:
      break;
  }
}

/** 수염 이름 → 블록 수염(입 둘레는 비운다) */
function beardVoxels(S, c, H, look) {
  const { add, sym } = S;
  if (!look.beard) return;
  const my0 = H.y0 + MOUTH.y0, my1 = H.y0 + MOUTH.y1, mx = MOUTH.x;
  const z = H.z0;
  const block = (d, hex, chinLow = H.y0, under = 0) => {
    sym('Head', 'Head', mx, H.x1 + (under ? 0.006 : 0), chinLow, my1 + 0.03, z - d, z + under, hex, HAIR);      // 볼·턱(양쪽)
    add('Head', -mx, mx, chinLow, my0 - 0.002, z - d, z + under, hex, HAIR);              // 턱 끝(입 아래)
    add('Head', -mx, mx, my1 + 0.002, my1 + 0.02, z - d, z, hex, HAIR);                   // 콧수염(입 위)
  };
  switch (look.beard) {
    case 'stubble': block(0.005, mixHex(c.skin, c.hair, 0.38)); break;
    case 'short': block(0.014, c.hair); break;
    case 'full': block(0.026, c.hair, H.y0 - 0.06, 0.1); break;
    case 'circle':
      add('Head', -0.065, 0.065, my1 + 0.002, my1 + 0.022, z - 0.014, z, c.hair, HAIR);
      add('Head', -0.065, 0.065, H.y0 + 0.006, my0 - 0.002, z - 0.014, z, c.hair, HAIR);
      sym('Head', 'Head', mx + 0.002, 0.065, my0 - 0.002, my1 + 0.002, z - 0.014, z, c.hair, HAIR); break;
    case 'mustache':
      add('Head', -0.07, 0.07, my1 + 0.002, my1 + 0.026, z - 0.016, z, c.hair, HAIR);
      sym('Head', 'Head', mx + 0.004, 0.07, my0 - 0.01, my1 + 0.002, z - 0.012, z, c.hair, HAIR);
      add('Head', -mx, mx, H.y0, my0 - 0.002, z - 0.004, z, mixHex(c.skin, c.hair, 0.3), HAIR); break;
    case 'chinstrap':
      sym('Head', 'Head', H.x1 - 0.03, H.x1 + 0.006, H.y0, H.cy - 0.03, z - 0.008, z + 0.12, c.hair, HAIR);
      add('Head', H.x0, H.x1, H.y0, H.y0 + 0.02, z - 0.008, z, c.hair, HAIR); break;
    default: break;
  }
}

/** 머리에 쓴 헤드셋·귀마개: 귀덮개(머리카락 밖), 머리 위 띠, mic 쪽 입꼬리 옆 마이크. 띠는 머리카락 위 높이 topY를 지난다 */
function headsetVoxels(S, H, topY, { cup, r = 0.05, mark = null, mic = 0 }) {
  const { add, sym } = S;
  const x0 = H.x1 + 0.026, x1 = H.x1 + 0.026 + r * 0.8;
  sym('Head', 'Head', x0, x1, H.cy - r - 0.01, H.cy + r - 0.01, H.z0 + 0.18 - r, H.z0 + 0.18 + r, cup, PLAIN);
  if (mark !== null) sym('Head', 'Head', x1, x1 + 0.006, H.cy - r * 0.6 - 0.01, H.cy + r * 0.6 - 0.01, H.z0 + 0.18 - r * 0.6, H.z0 + 0.18 + r * 0.6, mark, WEAVE, 1);
  sym('Head', 'Head', H.x1 + 0.03, H.x1 + 0.045, H.cy + r - 0.01, topY + 0.012, H.z0 + 0.162, H.z0 + 0.198, cup, PLAIN);
  add('Head', -(H.x1 + 0.044), H.x1 + 0.044, topY, topY + 0.014, H.z0 + 0.16, H.z0 + 0.2, cup, PLAIN);
  if (mic) {
    const xa = mic > 0 ? 0.08 : -(H.x1 + 0.03), xb = mic > 0 ? H.x1 + 0.03 : -0.08;
    add('Head', xa, xb, H.y0 + 0.06, H.y0 + 0.078, H.z0 - 0.02, H.z0 + 0.12, cup, PLAIN);
  }
}

/** 지금까지 쌓은 머리 상자의 가장 높은 곳 */
const headTop = (S, H) => Math.max(H.y1, ...S.list.filter((b) => b.bone === 'Head').map((b) => b.max[1]));

/* ---------------- 대원별 등·몸 장비 ----------------
 * 머리는 위의 머리카락·수염이 맡는다(docs/art/CHARACTER_ART.md 2절 1번). 여기서는 헤드셋과 몸 장비(배낭·무전기·갑옷)를 얹는다.
 * 빛나는 부분은 표시등 칸(tm 3)만 쓴다. 등을 가리는 배낭에는 팀 색 띠(tm 1)를 둔다.
 */
const KITS = {
  trooper(S, c, H) {
    const { add } = S;
    add('Chest', -0.15, -0.1, 1.28, 1.38, -0.215, -0.198, c.gearDark, WEAVE);                                                   // 무전기(왼쪽 가슴)
    add('Chest', -0.135, -0.125, 1.38, 1.56, -0.215, -0.205, 0x161819, PLAIN);                                                  // 짧은 안테나
    add('Hips', -0.09, 0.09, 0.88, 1.0, 0.06, 0.12, c.gear, WEAVE);                                                             // 허리 뒤 주머니
  },
  scout(S, c, H) {
    const { add } = S;
    add('Chest', -0.12, 0.12, 1.12, 1.4, 0.07, 0.15, c.gear, WEAVE);                                                            // 물주머니
    add('Chest', -0.122, 0.122, 1.28, 1.32, 0.068, 0.155, c.accent, WEAVE, 1);
    add('Chest', -0.06, 0.06, 1.26, 1.32, -0.24, -0.195, 0x232628, PLAIN);                                                      // 쌍안경
    add('Chest', -0.2, 0.2, 1.44, 1.5, -0.16, 0.08, c.gear, WEAVE);                                                             // 목에 내린 넥 게이터
  },
  sapper(S, c, H) {
    const { add, sym } = S;
    headsetVoxels(S, H, headTop(S, H), { cup: c.gearDark, r: 0.06, mark: c.accent });                                         // 큰 귀마개
    sym('Hips', 'Hips', 0.14, 0.23, 0.82, 0.97, -0.12, 0.02, c.gear, WEAVE);                                                   // 공구 주머니
    sym('LowerLegR', 'LowerLegL', 0.05, 0.18, 0.24, 0.48, -0.2, -0.172, c.gearDark, WEAVE);                                     // 정강이 보호판
    add('Chest', -0.1, 0.1, 1.08, 1.18, 0.084, 0.14, 0x5f6a4e, PLAIN);                                                         // 폭약 상자
  },
  signal(S, c, H) {
    const { add, sym } = S;
    headsetVoxels(S, H, headTop(S, H), { cup: 0x1f2226, r: 0.045, mark: c.accent, mic: -1 });                                 // 헤드셋과 왼쪽 마이크
    add('Chest', -0.13, 0.13, 1.08, 1.4, 0.07, 0.2, c.gear, WEAVE);                                                             // 등 무전기
    add('Chest', -0.132, 0.132, 1.1, 1.14, 0.068, 0.205, c.accent, WEAVE, 1);
    add('Chest', 0.04, 0.09, 1.36, 1.4, 0.2, 0.21, 0x6ef08a, GLOW);                                                             // 무전기 표시등
    add('Chest', -0.105, -0.085, 1.4, 1.85, 0.14, 0.16, 0x161819, PLAIN);                                                       // 긴 안테나
    sym('Chest', 'Chest', 0.07, 0.11, 1.15, 1.462, -0.205, 0.075, c.gearDark, WEAVE);                                          // 멜빵
  },
  ranger(S, c, H) {
    const { add } = S;
    add('Chest', -0.21, 0.21, 1.4, 1.5, -0.2, 0.085, mixHex(0xc9b089, c.gear, 0.2), WEAVE);                                    // 목에 두른 스카프
    add('Chest', 0.03, 0.09, 1.31, 1.35, -0.22, -0.205, 0x14171a, GLOSS);                                                      // 깃에 건 선글라스
    add('Chest', -0.14, 0.14, 1.06, 1.4, 0.07, 0.19, c.gear, WEAVE);                                                            // 배낭
    add('Chest', -0.142, 0.142, 1.28, 1.32, 0.068, 0.194, c.accent, WEAVE, 1);
    add('Chest', -0.16, 0.16, 1.4, 1.48, 0.08, 0.17, 0x6b6a52, WEAVE);                                                          // 침낭
    add('Hips', 0.16, 0.24, 0.84, 0.98, -0.02, 0.08, 0x4c5338, PLAIN);                                                          // 수통
  },
  night(S, c, H) {
    const { add, sym } = S;
    add('Chest', -0.17, 0.17, 1.12, 1.44, -0.215, -0.18, c.gearDark, WEAVE);                                                   // 가슴판
    add('Chest', -0.17, 0.17, 1.12, 1.44, 0.07, 0.1, c.gearDark, WEAVE);                                                       // 등판
    add('Chest', -0.06, 0.06, 1.3, 1.36, 0.1, 0.106, c.accent, WEAVE, 1);                                                      // 등 표식
    add('Chest', 0.0, 0.11, 1.2, 1.26, -0.26, -0.215, 0x2c3035, PLAIN);                                                        // 가슴에 건 투시경
    add('Chest', -0.11, -0.08, 1.46, 1.49, -0.08, -0.05, 0, GLOW, 3);                                                          // 어깨 적외선 표시등
    sym('LowerLegR', 'LowerLegL', 0.05, 0.18, 0.24, 0.48, -0.2, -0.172, c.gearDark, WEAVE);
  },
  heavy(S, c, H) {
    const { add, sym } = S;
    add('Chest', -0.21, 0.21, 1.42, 1.52, -0.16, 0.09, c.gearDark, METAL);                                                      // 세운 방탄 깃
    add('Chest', -0.18, 0.18, 1.12, 1.44, -0.22, -0.18, c.gear, METAL);                                                         // 가슴판
    add('Chest', -0.18, 0.18, 1.12, 1.44, 0.07, 0.11, c.gear, METAL);                                                           // 등판
    add('Chest', -0.07, 0.07, 1.3, 1.37, 0.11, 0.116, c.accent, WEAVE, 1);
    sym('UpperArmR', 'UpperArmL', 0.15, 0.31, 1.36, 1.5, -0.14, 0.03, c.gear, METAL);                                          // 어깨 장갑
    sym('LowerLegR', 'LowerLegL', 0.05, 0.18, 0.24, 0.5, -0.2, -0.172, c.gear, METAL);                                          // 정강이 보호판
  },
  medic(S, c, H) {
    const { add } = S;
    add('Chest', -0.14, 0.14, 1.06, 1.4, 0.07, 0.18, c.gear, WEAVE);                                                            // 구급 배낭
    add('Chest', -0.142, 0.142, 1.3, 1.35, 0.068, 0.184, 0xe6e9eb, PLAIN);                                                     //   흰 띠
    add('Chest', -0.142, 0.142, 1.07, 1.11, 0.068, 0.184, c.accent, WEAVE, 1);                                                 //   팀 색 띠
    add('Chest', -0.07, 0.07, 1.18, 1.21, 0.18, 0.188, 0xe6e9eb, PLAIN);                                                       //   맥박선
    add('Chest', -0.03, 0.0, 1.21, 1.25, 0.18, 0.188, 0xe6e9eb, PLAIN);
    add('UpperLegR', 0.18, 0.24, 0.66, 0.82, -0.1, 0.0, c.gearDark, WEAVE);                                                    // 허벅지 구급 주머니
  },
  marksman(S, c, H) {
    const { add } = S;
    add('Chest', -0.25, 0.25, 1.24, 1.46, 0.07, 0.11, mixHex(c.gear, 0x8a8f6a, 0.35), WEAVE);                                   // 짧은 위장 망토
    add('Chest', -0.252, 0.252, 1.24, 1.27, 0.068, 0.114, c.accent, WEAVE, 1);
    add('Chest', 0.06, 0.15, 1.3, 1.38, -0.24, -0.195, 0x232628, PLAIN);                                                       // 거리 측정기
  },
  pilot(S, c, H) {
    const { add, sym } = S;
    sym('Chest', 'Chest', 0.05, 0.11, 1.4, 1.47, -0.2, -0.13, 0x2a2d31, PLAIN);                                                // 목에 건 헤드셋 귀덮개
    add('Chest', -0.11, 0.11, 1.47, 1.5, -0.13, 0.08, 0x17191c, PLAIN);                                                         //   목 뒤 띠
    add('Chest', -0.16, 0.16, 0.98, 1.4, 0.07, 0.2, c.gear, WEAVE);                                                             // 낙하산 팩
    add('Chest', -0.162, 0.162, 1.0, 1.04, 0.068, 0.204, c.accent, WEAVE, 1);
    add('Chest', 0.04, 0.1, 1.14, 1.18, 0.2, 0.21, 0xc0453a, PLAIN);                                                            //   당김 손잡이
    add('UpperLegR', 0.07, 0.17, 0.7, 0.84, -0.17, -0.14, c.gearDark, WEAVE);                                                   // 무릎판
  },
  specter(S, c, H) {
    const { add } = S;
    add('Chest', -0.2, 0.2, 1.44, 1.52, -0.15, 0.09, c.gear, WEAVE);                                                            // 세운 재킷 깃
    add('Hips', -0.17, -0.01, 0.56, 0.98, 0.06, 0.09, c.gear, WEAVE);                                                           // 갈라진 재킷 자락
    add('Hips', 0.01, 0.17, 0.6, 0.98, 0.06, 0.09, c.gear, WEAVE);
    add('Hips', -0.172, 0.172, 0.95, 0.98, 0.058, 0.094, c.accent, WEAVE, 1);
  },
  mech(S, c, H) {
    const { add, sym } = S;
    add('Chest', -0.17, 0.17, 1.14, 1.44, -0.215, -0.18, c.gearDark, METAL);                                                   // 가슴 장갑판
    add('Chest', -0.15, 0.15, 1.1, 1.42, 0.07, 0.19, c.gear, METAL);                                                            // 등 동력 팩
    add('Chest', -0.152, 0.152, 1.12, 1.16, 0.068, 0.194, c.accent, WEAVE, 1);
    add('Chest', 0.06, 0.1, 1.33, 1.36, 0.19, 0.196, 0, GLOW, 3);                                                               //   작은 상태등
    add('Chest', -0.2, 0.2, 1.43, 1.47, -0.15, 0.08, c.gearDark, METAL);                                                        // 목 아래 고리
    sym('UpperArmR', 'UpperArmL', 0.13, 0.22, 1.33, 1.47, -0.11, 0.0, c.gearDark, METAL);                                      // 어깨 축
    sym('LowerArmR', 'LowerArmL', 0.3, 0.35, 1.34, 1.44, -0.1, -0.0, c.gearDark, METAL);                                       // 팔꿈치 축
    sym('LowerLegR', 'LowerLegL', 0.04, 0.19, 0.47, 0.56, -0.16, 0.03, c.gearDark, METAL);                                     // 무릎 축
    sym('UpperLegR', 'UpperLegL', 0.19, 0.21, 0.56, 0.9, -0.08, -0.02, c.gearDark, METAL);                                     // 허벅지 지지대
  },
  nova(S, c, H) {
    const { add } = S;
    add('Head', H.x1 + 0.025, H.x1 + 0.04, H.cy - 0.03, H.cy + 0.03, H.z0 + 0.15, H.z0 + 0.21, c.gear, METAL);                // 오른쪽 귀 통신 모듈
    add('Chest', -0.2, 0.2, 1.44, 1.51, -0.15, 0.09, c.gear, METAL);                                                            // 높은 깃
    add('Chest', -0.17, 0.17, 1.16, 1.42, -0.21, -0.18, c.gear, METAL);                                                         // 얇은 판 조끼
    add('Chest', -0.1, 0.1, 1.2, 1.22, -0.215, -0.21, c.accent, WEAVE, 1);
    add('Chest', -0.09, 0.09, 1.14, 1.38, 0.07, 0.12, c.gear, METAL);                                                           // 등 팩
    add('Chest', -0.092, 0.092, 1.14, 1.17, 0.068, 0.124, c.accent, WEAVE, 1);
    add('Chest', 0.04, 0.07, 1.32, 1.34, 0.12, 0.125, 0, GLOW, 3);                                                              //   작은 표시등
    add('Hips', -0.2, -0.08, 0.6, 1.0, -0.17, 0.07, mixHex(c.gear, 0xffffff, 0.25), WEAVE);                                     // 왼쪽 허리 자락
  },
  baekho(S, c, H) {
    const { add, sym } = S;
    add('Chest', -0.2, 0.2, 1.44, 1.5, -0.15, 0.08, mixHex(c.gear, 0xffffff, 0.3), WEAVE);                                      // 흰 스카프
    add('Chest', -0.18, 0.18, 1.14, 1.44, -0.22, -0.18, c.gear, METAL);                                                         // 흉갑
    for (const y of [1.36, 1.3, 1.24]) sym('Chest', 'Chest', 0.05, 0.15, y, y + 0.02, -0.226, -0.22, 0x17181b, PLAIN);           //   호랑이 줄무늬
    add('Chest', -0.18, 0.18, 1.42, 1.44, -0.226, -0.22, 0x8c6a3f, METAL);                                                      //   청동 테
    add('Chest', -0.18, 0.18, 1.14, 1.44, 0.07, 0.11, c.gear, METAL);                                                           // 등판
    sym('UpperArmR', 'UpperArmL', 0.15, 0.3, 1.38, 1.5, -0.14, 0.04, c.gear, METAL);                                           // 겹친 어깨 갑옷
    sym('UpperArmR', 'UpperArmL', 0.16, 0.31, 1.34, 1.38, -0.15, 0.05, 0x8c6a3f, METAL);
  },
  gust(S, c, H) {
    const { add } = S;
    add('Chest', -0.2, 0.2, 1.44, 1.5, -0.15, 0.08, 0x474c52, WEAVE);                                                           // 목 스카프
    add('Chest', -0.202, 0.202, 1.46, 1.48, -0.152, 0.082, c.accent, WEAVE, 1);                                                 //   팀 색 줄
    add('Chest', 0.04, 0.2, 1.3, 1.46, 0.085, 0.1, 0x474c52, WEAVE);                                                            //   나부끼는 끝
    add('Chest', -0.15, 0.15, 1.12, 1.24, -0.205, -0.18, c.gear, WEAVE);                                                        // 가벼운 조끼(낮게)
    add('UpperLegR', 0.18, 0.24, 0.68, 0.84, -0.08, 0.02, c.gearDark, WEAVE);                                                  // 허벅지 권총집
  },
  vector(S, c, H) {
    const { add } = S;
    headsetVoxels(S, H, headTop(S, H), { cup: 0x1f2226, r: 0.045, mark: c.accent, mic: 1 });                                  // 헤드셋과 오른쪽 마이크
    add('Chest', -0.17, 0.17, 1.14, 1.42, -0.205, -0.18, c.gear, WEAVE);                                                        // 얇은 판 조끼
    add('Chest', -0.17, 0.17, 1.14, 1.42, 0.07, 0.09, c.gear, WEAVE);
    add('Chest', -0.2, 0.2, 1.2, 1.24, 0.09, 0.1, c.gearDark, WEAVE);                                                           // 등 끈
    add('Hips', 0.08, 0.22, 0.86, 0.98, 0.05, 0.12, c.gearDark, WEAVE);                                                        // 허리 가방
  },
  titan(S, c, H) {
    const { add, sym } = S;
    add('Chest', -0.22, 0.22, 1.42, 1.52, -0.16, 0.1, c.gearDark, METAL);                                                       // 세운 방탄 깃
    add('Chest', -0.21, 0.21, 1.1, 1.46, -0.23, -0.18, c.gear, METAL);                                                          // 두꺼운 가슴판
    add('Chest', -0.21, 0.21, 1.1, 1.46, 0.07, 0.12, c.gear, METAL);                                                            // 등판
    add('Chest', -0.07, 0.07, 1.3, 1.37, 0.12, 0.126, c.accent, WEAVE, 1);
    add('Chest', -0.11, 0.11, 1.06, 1.2, 0.12, 0.19, c.gearDark, METAL);                                                        // 등의 탄약 상자
    sym('UpperArmR', 'UpperArmL', 0.14, 0.32, 1.35, 1.52, -0.15, 0.05, c.gear, METAL);                                         // 둥근 어깨 갑옷
    sym('UpperArmR', 'UpperArmL', 0.15, 0.33, 1.33, 1.36, -0.16, 0.06, c.accent, WEAVE, 1);                                    //   가장자리 팀 색
    sym('LowerArmR', 'LowerArmL', 0.4, 0.56, 1.36, 1.46, -0.07, 0.03, c.gearDark, METAL);                                      // 팔 보호대
  }
};

/** 머리 상자 색·표면과 얼굴 종류. 모든 대원이 맨머리다(여성 체형은 여성 얼굴). 모양 표에 머리가 없으면(시험·도구용) 장비 색 통 */
function headLook(look, c) {
  if (look.head === 'bare' || look.head === 'bareF') return { hex: c.skin, fx: SKIN, face: look.head === 'bareF' ? 'female' : 'bare' };
  return { hex: c.gear, fx: METAL, face: 'none' };
}

/** 모양 표의 색 묶음(owner 팀 기준. 팀 칸은 voxelTeamColors가 다시 칠한다) */
function colorsOf(look) {
  const C = (slot) => hexOf(colorOf(look, 'owner', slot));
  const gear = C('gear');
  return {
    uniform: C('uniform'), accent: C('accent'), gear, gearDark: mixHex(gear, 0x000000, 0.35),
    skin: C('skin'), glove: C('glove'), boot: hexOf(FIXED_COLORS.boot),
    hair: hexOf(HAIR_COLORS[look.hairColor] || HAIR_COLORS.brown),
    suitFx: look.suit === 'metal' ? METAL : look.suit === 'sleek' ? PLAIN : CLOTH
  };
}

/** 대원 id → 바인드 자세 상자 목록 */
export function voxelBoxes(id, joints) {
  const look = lookOf(id);
  const c = colorsOf(look);
  const S = stack();
  bodyBoxes(S, look, joints, c);
  const H = headBox();
  const hl = headLook(look, c);
  S.add('Head', H.x0, H.x1, H.y0, H.y1, H.z0, H.z1, hl.hex, hl.fx);
  face(S, c, hl.face);
  hairVoxels(S, c, H, look);
  beardVoxels(S, c, H, look);
  const kit = KITS[look.kit];
  if (kit) kit(S, c, H);
  return S.list;
}

/* ---------------- 정점 배열 ---------------- */

/** 면마다 [법선 축, 부호]. 면 하나 = 정점 넷(면마다 따로라 모서리가 각지게 빛난다) + 삼각형 둘 */
const FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];

/**
 * 상자 목록 → 정점 배열. boneIndex = Map(뼈 이름 → 뼈 번호) 또는 { 이름: 번호 }.
 * 돌려줌: position·normal·color(선형, owner 팀)·fx·tm(Float32Array), skinIndex(Uint8Array, 4칸)·skinWeight(Float32Array, 4칸),
 *         index(Uint16Array), boxes(상자 수), triangles, list(상자 목록)
 */
export function voxelArrays(id, joints, boneIndex) {
  const list = voxelBoxes(id, joints);
  const bi = (n) => (boneIndex instanceof Map ? boneIndex.get(n) : boneIndex[n]);
  const nv = list.length * 24, ni = list.length * 36;
  const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), color = new Float32Array(nv * 3);
  const fx = new Float32Array(nv), tm = new Float32Array(nv);
  const skinIndex = new Uint8Array(nv * 4), skinWeight = new Float32Array(nv * 4);
  const index = new Uint16Array(ni);
  let v = 0, k = 0;
  for (const b of list) {
    const bone = bi(b.bone);
    if (bone === undefined) throw new Error('블록 대원: 뼈가 없어요 ' + b.bone); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    const rgb = linearOf(b.hex);
    const lo = b.min, hi = b.max;
    for (const [axis, sign] of FACES) {
      // 면의 두 축 u·v는 u × v = 법선이 되게 고른다(바깥에서 볼 때 반시계)
      const n = [0, 0, 0]; n[axis] = sign;
      const vv = axis === 1 ? [0, 0, -sign] : [0, 1, 0];
      const uu = [vv[1] * n[2] - vv[2] * n[1], vv[2] * n[0] - vv[0] * n[2], vv[0] * n[1] - vv[1] * n[0]];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let d = 0; d < 3; d++) {
          // 면 위의 점: 법선 축은 그 면의 값, 나머지 두 축은 u·v 부호로 고른 끝
          const s = d === axis ? sign : uu[d] * su + vv[d] * sv;
          position[v * 3 + d] = s > 0 ? hi[d] : lo[d];
          normal[v * 3 + d] = n[d];
          color[v * 3 + d] = rgb[d];
        }
        fx[v] = b.fx; tm[v] = b.tm;
        skinIndex[v * 4] = bone; skinWeight[v * 4] = 1;
        v++;
      }
      const o = v - 4;
      index[k++] = o; index[k++] = o + 1; index[k++] = o + 2;
      index[k++] = o; index[k++] = o + 2; index[k++] = o + 3;
    }
  }
  // 기본 색은 블루 팀(표시등처럼 모양 표에 색이 없는 칸도 여기서 채운다)
  return { position, normal, color: voxelTeamColors({ color, tm }, 'owner'), fx, tm, skinIndex, skinWeight, index, boxes: list.length, triangles: ni / 3, list };
}

/** 그 팀의 색으로 칠한 color 배열. 팀 칸이 0인 정점은 그대로 둔다. 'neutral'은 기준 사진용 중립 색 */
export function voxelTeamColors(arrays, team) {
  const out = new Float32Array(arrays.color);
  let slots;
  if (team === 'neutral') slots = { 1: linearOf(VOXEL_NEUTRAL[1]), 2: linearOf(VOXEL_NEUTRAL[2]), 3: linearOf(VOXEL_NEUTRAL[3]) };
  else {
    const T = teamLookOf(team);
    const accent = linearOf(T.accent);
    // 표시등: 강조색을 흰색 쪽으로 55% 밝힌 색(선형 공간, operator-model.js geometryOf와 같다)
    slots = { 1: accent, 2: linearOf(T.uniform), 3: accent.map((x) => x + (1 - x) * 0.55) };
  }
  const tm = arrays.tm;
  for (let i = 0; i < tm.length; i++) {
    const c = slots[tm[i]];
    if (c) { out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2]; }
  }
  return out;
}

/** 모양이 같은 대원끼리 묶는 열쇠(operator-model.js와 같은 규칙: 같은 모양 표를 쓰는 첫 id) */
export function voxelKeyOf(id) {
  const look = lookOf(id);
  return OPERATOR_IDS.find((k) => lookOf(k) === look);
}
