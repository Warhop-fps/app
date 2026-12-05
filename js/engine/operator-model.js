/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 GLB를 한 번 불러와 대원 × 팀 몸 지오메트리를 굽고, 아바타마다 뼈대를 복제해 움직인다(OperatorBody).
 *          이동·서 있기·앉아 걷기는 절차 걸음(engine/gait.js)으로 골반·다리·발을 놓고(쓰러짐만 모델의 동작 클립),
 *          조준(상체 위아래)·총 든 팔·이모트·칼 휘두르기·반동·재장전·투척은 뼈를 직접 돌린다.
 */
/*
 *   await loadOperators()                 // 처음 한 번만 받는다. 실패하면 같은 오류로 계속 거부(OPERATOR_MODEL_URL을 알려 준다)
 *   operatorsReady() → 템플릿 | null       // 다 받았으면 템플릿
 *   const body = new OperatorBody(tpl, avatarId, team)
 *   scene.add(body.root)                  // root = 아바타 공간(발바닥 원점, 정면 -Z). 위치·yaw는 부르는 쪽이 root에 넣는다
 *   body.update(dt, { moveX, moveZ, crouch, pitch, emote })   // moveX·moveZ = 로컬 속도(m/s, -Z = 앞), crouch 0..1, emote = 번호(0 = 없음)
 *     걸음은 root가 월드에서 실제로 간 거리·돈 각으로 발을 땅에 붙여 옮긴다(발이 미끄러지지 않는다). root가 한자리에 서 있는
 *     몸(데모·무대)만 moveX·moveZ를 러닝머신처럼 쓴다. 한 번에 2.5 m 넘게 옮기면 순간이동으로 보고 서 있는 자세로 다시 시작한다
 *   body.setLook(id, team) / setHeldKey(key) / setHeld(obj) / setAiGlasses(on)
 *   body.setVoxel(VOXEL_KIT | null)       // 좀비 모드의 블록 대원(engine/operator-voxel.js). 같은 뼈대에 지오메트리·재질만 바꾼다
 *   body.swing(kind) / recoil() / reload(sec) / throwNade() / kill(dirLocal) / revive() / resetMotion()(걷지 않고 옮겼을 때)
 *
 * 좌표: GLB 원본은 +Z를 보고 1.85 m다. 모델 묶음(model)을 Y축으로 π 돌리고 MODEL_SCALE배 해서 아바타 공간에 맞춘다
 *   → 머리 중심 약 1.636 m(히트박스 머리 구 1.62), 키 약 1.75 m(정수리). 굽는 지오메트리는 이 아바타 공간의 바인드 자세(T자)다.
 * 뼈 돌리기: 아바타 공간 회전 R(엉뚱한 뼈 축을 몰라도 되게)을 쓴다. 뼈의 아바타 공간 회전 = R × A × 쉬는 회전.
 *   A는 T자 팔을 아래로 내린 자세로 맞추는 회전이고(다리·몸통은 거의 단위), R은 emoteanim 리그와 같은 약속
 *   (단위 = 팔·다리가 아래로 늘어지고 정면 -Z, 팔꿈치·무릎 경첩 = 로컬 X)이다. 그래서 이모트 포즈를 그대로 옮길 수 있다.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { EMOTE_BLEND } from '../core/consts.js';
import { lookOf, lookKeyOf, partsOf, bodyOf, meshBuildOf, colorOf, teamLookOf, heightOf, wholeBodyOf, TEAM_LOOK, OPERATOR_IDS } from './operator-look.js';
import { gearOf, heldGeometry, glassesGeometry, propGeometry, HEAD_CENTER, merge } from './operator-gear.js';
import { FX } from './operator-prims.js';
import { morphPositions } from './operator-build.js';
import { hairOf } from './operator-hair.js';
import { measureBody } from './operator-fit.js';
import { solveTwoBone } from './limb-ik.js';
import { Gait, gaitRig } from './gait.js';
import { sampleEmote, fk, sideRot, emoteEvents, emoteProp } from './emoteanim.js';

import { paintFragDecl, PAINT_FRAG_COLOR, paintTexture, hasPaint, usePaintThree } from './operator-paint.js';
import { useOperatorTexThree, operatorTextures, onOperatorTex, operatorTexReady, SKIN_REF, SLOT_TX } from './operator-tex.js';
import { OPERATOR_MODEL_HASHES } from './operator-model-hashes.js';
usePaintThree(THREE);   // 무늬 텍스처는 이 모듈과 같은 three로 만든다(operator-paint.js는 three를 직접 들이지 않는다)
useOperatorTexThree(THREE);
/** 모형 자산은 1년 immutable 캐시라 주소에 내용 해시를 붙인다(같은 이름으로 덮어도 새로 받게. tools/models/operators/hash-models.mjs) */
const modelUrl = (path) => new URL('../../assets/models/operators/' + path + (OPERATOR_MODEL_HASHES[path] ? '?v=' + OPERATOR_MODEL_HASHES[path] : ''), import.meta.url).href;
export const OPERATOR_MODEL_URL = modelUrl('operators.glb');
export const MODEL_SCALE = 0.96;
/**
 * 모델 공간 → 아바타 공간: 뒤(+Z)로 이만큼 민다. 원본 몸통 가운데가 발 원점보다 앞에 있어서, 밀어야 몸통·머리가
 * 히트박스(몸통 상자 z 0 중심, 머리 구 z 0)와 겹친다. 지오메트리·장비·IK 목표는 모두 밀기 전의 '모델 공간'에서 계산한다.
 */
export const MODEL_SHIFT_Z = 0.065;
/** 모델 안의 동작 이름(tools/models/operators/build-operators.mjs KEEP_CLIPS) */
const CLIPS = Object.freeze({ idle: 'Idle', walk: 'Walk', run: 'Run', back: 'Run_Back', left: 'Run_Left', right: 'Run_Right', death: 'Death' });

/** animPose에서 뼈 하나가 차지하는 칸(위치 3 · 회전 4 · 크기 3) */
const POSE_STRIDE = 10;

/* ---------------- 총 든 자세(아바타 공간, 서 있고 조준 0) ----------------
 * 오른손은 총 손잡이, 왼손은 총몸 아래를 받친다. 예전 몸(어깨~손목 0.40 m)에 맞춘 자리라 손이 몸에 가깝다. 지금 몸은 0.51 m라 팔꿈치가 조금 더 굽는다.
 */
const HOLD_R = Object.freeze([0.13, 1.22, -0.33]);
const HOLD_L = Object.freeze([0.055, 1.21, -0.43]);
/** 손바닥 쥐는 점 ← 손목(손 틀 H 기준: 손가락 = -Y, 오른손 손바닥 = -X) */
const PALM_IN_HAND = 0.085, PALM_INSET = 0.02;
const STANCE_TWIST = -0.12;   // 상체를 조금 오른쪽으로(왼 어깨가 앞으로 나와 왼손이 총몸에 닿게)
/** 앉기: 골반을 내리는 높이·뒤로 빼는 거리(걸음이 쓴다), 가슴을 숙이는 각 */
const SQUAT_DROP = 0.43, SQUAT_BACK = 0.11, SQUAT_LEAN = 0.38;
/** 한 갱신에 몸이 이보다 멀리 옮겨지면(부활·순간이동) 걷지 않고 서 있는 자세로 다시 시작한다(m) */
const TELEPORT = 2.5;
/** root가 이만큼(s) 한자리에 있으면 넘겨받은 속도(moveX·moveZ)로 러닝머신처럼 걷는다(데모·무대 몸) */
const TREADMILL_AFTER = 0.6;
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
/** 손가락 한 개의 마디별 굽힘(라디안, 뿌리 → 끝) */
const CURL = Object.freeze({ fist: [0.25, 1.25, 1.2], grip: [0.2, 1.05, 1.1], hold: [0.1, 0.6, 0.7], flat: [0.03, 0.06, 0.05], relax: [0.12, 0.42, 0.36] });
/** 손 모양 → [검지, 중지, 약지, 새끼의 굽힘 이름, 엄지(+ 감기 · - 바깥으로 펴기)]. 이모트 포즈의 shapeR·shapeL과 총 든 손이 쓴다 */
const HAND_SHAPES = Object.freeze({
  fist: ['fist', 'fist', 'fist', 'fist', 0.5], grip: ['grip', 'grip', 'grip', 'grip', 0.5], hold: ['hold', 'hold', 'hold', 'hold', 0.5],
  flat: ['flat', 'flat', 'flat', 'flat', 0], open: ['relax', 'relax', 'relax', 'relax', -0.2],
  L: ['flat', 'fist', 'fist', 'fist', -0.6], point: ['flat', 'fist', 'fist', 'fist', 0.5], peace: ['flat', 'flat', 'fist', 'fist', 0.5],
  thumb: ['fist', 'fist', 'fist', 'fist', -0.9], horns: ['flat', 'fist', 'fist', 'flat', 0.5]
});
export const HAND_SHAPE_IDS = Object.freeze(Object.keys(HAND_SHAPES));
/** 한 번에 쌓아 둘 이모트 효과 사건 수(아무도 가져가지 않아도 늘지 않게) */
const FX_QUEUE = 16;

const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------------- 대원 재질 ----------------
 * 정점색 Lambert에 셰이더 조각을 얹는다. 무늬(텍스처) 없이 표면 종류(정점 속성 fx, engine/operator-prims.js FX)만으로 재질을 가른다.
 *   - 테두리 빛: 시선과 비스듬한 면을 밝혀 어두운 배경·그늘에서도 윤곽이 읽힌다(하늘 쪽이 더 밝다). 바닥 밝기도 둬서 검게 뭉개지지 않는다.
 *   - 전투복 천(CLOTH): 바인드 자세 위치로 만든 얼룩 무늬(직접 만든 무늬, 팀 색의 명암만 바꾼다)와 천 결. 몸에 붙어 움직인다.
 *   - 장비 천(WEAVE)·머리카락(HAIR): 결. 유리(GLOSS)·금속(METAL)·머리카락: 하이라이트. 살(SKIN): 따뜻한 테두리. 발광(GLOW): 조명과 상관없이 밝다.
 * 손에 든 무기·안경처럼 fx 속성이 없는 메시는 0(무광)으로 읽혀 테두리 빛만 받는다.
 */
const OP_VERT_DECL = 'attribute float fx;\nattribute float tm;\nattribute float tx;\nattribute vec2 opUv;\nvarying float vFx;\nvarying vec3 vBind;\nvarying vec3 vBindN;\nvarying float vTm;\nvarying float vTx;\nvarying vec2 vOpUv;';
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const SKIN_REF_LIN = SKIN_REF.map(lin).map((x) => x.toFixed(4)).join(', ');
const OP_FRAG_DECL = [
  'varying float vFx;',
  'varying vec3 vBind;',
  'float opHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
  'float opNoise(vec3 x) {',
  '  vec3 i = floor(x), f = fract(x);',
  '  f = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(mix(opHash(i), opHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(opHash(i + vec3(0.0, 1.0, 0.0)), opHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),',
  '             mix(mix(opHash(i + vec3(0.0, 0.0, 1.0)), opHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(opHash(i + vec3(0.0, 1.0, 1.0)), opHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);',
  '}',
  // 몸 무늬(operator-tex.js): 살·옷·머리카락 세 장. 무늬 법선은 화면 미분으로 접선 틀을 만들어 얹는다(접선 속성 없이)
  'uniform sampler2D opSkin;',
  'uniform sampler2D opCloth;',
  'uniform sampler2D opHair;',
  'uniform float opTexOn;',
  'varying float vTx;',
  'varying vec2 vOpUv;',
  'vec3 opPerturb(vec3 eyePos, vec3 n, vec3 mapN, vec2 uv, float fd) {',
  '  vec3 q0 = dFdx(eyePos), q1 = dFdy(eyePos);',
  '  vec2 st0 = dFdx(uv), st1 = dFdy(uv);',
  '  vec3 q1p = cross(q1, n), q0p = cross(n, q0);',
  '  vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;',
  '  float det = max(dot(T, T), dot(B, B));',
  '  float sc = det == 0.0 ? 0.0 : fd * inversesqrt(det);',
  '  return normalize(T * (mapN.x * sc) + B * (mapN.y * sc) + n * mapN.z);',
  '}'
].join('\n');
const OP_FRAG_COLOR = [
  'float opFx = floor(vFx + 0.5);',
  'float opTx = floor(vTx + 0.5);',
  'vec3 opMapN = vec3(0.0, 0.0, 1.0);',
  'bool opTextured = opTexOn > 0.5 && opTx > 0.5;',
  // 무늬가 오기 전에는 머리카락·눈썹·속눈썹 카드를 그리지 않는다(정점색 판으로 보이면 이상하다)
  'if (opTexOn < 0.5 && (opTx == 3.0 || opTx == 5.0)) discard;',
  // 눈썹 카드(tx 5): 설정화 얼굴을 덧칠한 대원은 무늬 속 눈썹을 쓴다
  'if (opTx == 5.0 && opPaintOn > 0.5 && opVoxel < 0.5) discard;',
  'vec3 opVc = (mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.7) * 1.12);',
  'if (opTexOn > 0.5) {',   // 재질 단위(유니폼) 분기라 밉맵 무늬 읽기가 안전하다. 세 장을 다 읽고 정점의 tx로 고른다
  '  vec4 opS = texture2D(opSkin, vOpUv), opC = texture2D(opCloth, vOpUv), opH = texture2D(opHair, vOpUv);',
  '  if (opTx == 1.0) diffuseColor.rgb *= pow(opS.rgb, vec3(2.2)) / vec3(' + SKIN_REF_LIN + ');',
  // 살은 선형 공간에서 채도가 세게 나와 주황으로 읽힌다: 밝기 쪽으로 조금 당긴다
  '  if (opTx == 1.0) diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.7) * 1.12;',
  '  else if (opTx == 2.0) { diffuseColor.rgb *= opC.a * 2.0; opMapN = opC.rgb * 2.0 - 1.0; }',
  '  else if (opTx == 3.0 || opTx == 5.0) { if (opH.a < 0.5) discard; diffuseColor.rgb *= opH.r * 2.0; }',
  '  else if (opTx == 4.0) diffuseColor.rgb = pow(opH.rgb, vec3(2.2));',
  '}',
  PAINT_FRAG_COLOR,
  // 덧칠·몸 무늬가 있는 조각은 무늬에 천 결·얼룩이 이미 있다. 셰이더 무늬는 무늬 없는 조각(직접 만든 장비, 팀 표식 등)에만 준다
  'if (opPainted || opTextured) {',
  '} else if (opFx == 1.0) {',
  '  float opA = smoothstep(0.55, 0.585, opNoise(vBind * vec3(10.0, 7.5, 10.0)));',
  '  float opB = smoothstep(0.6, 0.635, opNoise(vBind * vec3(17.0, 13.0, 17.0) + 31.7)) * (1.0 - opA);',
  '  diffuseColor.rgb *= (1.0 - 0.24 * opA + 0.2 * opB) * (0.95 + 0.1 * opNoise(vBind * 85.0));',
  '} else if (opFx == 7.0) {',
  '  diffuseColor.rgb *= 0.92 + 0.16 * opNoise(vBind * 100.0);',
  '} else if (opFx == 5.0) {',
  '  diffuseColor.rgb *= 0.82 + 0.36 * opNoise(vec3(vBind.x * 130.0, vBind.y * 8.0, vBind.z * 130.0));',
  '}'
].join('\n');
/** 표면마다 거칠기·금속성(MeshStandardMaterial). 장비 천은 고운 결로 법선을 조금 흔들어 플라스틱처럼 매끈해 보이지 않게 한다 */
const OP_FRAG_ROUGH = [
  'roughnessFactor = opTx == 1.0 ? 0.52 : opTx >= 5.0 || opTx == 3.0 ? 0.48 : opTx == 4.0 ? 0.12 : opFx == 6.0 ? 0.38 : opFx == 2.0 ? 0.15 : opFx == 5.0 ? 0.5 : 0.86;',
  'metalnessFactor = opFx == 6.0 ? 0.45 : 0.0;'
].join('\n');
const OP_FRAG_NORMAL = [
  'if (opTextured && opTx == 2.0) normal = opPerturb(-vViewPosition, normal, opMapN, vOpUv, faceDirection);',
  'else if (!opTextured && (opFx == 7.0 || opFx == 1.0)) {',
  '  vec3 opG = vec3(opNoise(vBind * 210.0), opNoise(vBind * 210.0 + 17.3), opNoise(vBind * 210.0 + 41.9)) - 0.5;',
  '  normal = normalize(normal + opG * 0.22);',
  '}'
].join('\n');
const OP_FRAG_LIGHT = [
  'vec3 opV = normalize(vViewPosition);',
  'float opRim = pow(1.0 - clamp(dot(normal, opV), 0.0, 1.0), 3.0);',
  'float opUp = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)) * 0.5 + 0.5;',
  'vec3 opBase = diffuseColor.rgb;',
  'outgoingLight = max(outgoingLight, opBase * 0.3);',
  // 살은 테두리 빛을 살색으로(푸른 테가 얼굴을 잿빛으로 만든다), 살 속으로 번지는 따뜻한 빛을 조금 더한다. 눈은 그늘에서도 흰자가 보이게
  'if (opTx == 1.0) outgoingLight += opBase * (vec3(0.06, 0.03, 0.025) + opRim * (0.15 + 0.35 * opUp));',
  'else outgoingLight += (opBase * 0.7 + vec3(0.1, 0.12, 0.15)) * opRim * (0.2 + 0.55 * opUp);',
  'if (opTx == 4.0) outgoingLight = max(outgoingLight, opBase * 0.55);',
  'float opSpec = max(dot(normal, normalize(normalize(vec3(-0.35, 0.75, 0.55)) + opV)), 0.0);',
  'if (opFx == 2.0) outgoingLight += vec3(0.85) * pow(opSpec, 42.0) + vec3(0.3, 0.4, 0.5) * opRim * 0.6;',
  'else if (opFx == 6.0) outgoingLight += (opBase + vec3(0.22)) * pow(opSpec, 16.0) * 0.9;',
  'else if (opFx == 5.0) outgoingLight += (opBase + vec3(0.14)) * pow(opSpec, 9.0) * 0.4;',
  'else if (opFx == 4.0) outgoingLight += vec3(0.24, 0.08, 0.05) * opRim * 0.4;',
  'else if (opFx == 3.0) outgoingLight = opBase * 1.9 + vec3(opRim * 0.35);'
].join('\n');

/** 덧칠 무늬가 없을 때 묶는 1×1 무늬(셰이더는 opPaintOn이 0이면 읽지 않는다) */
let blankPaint = null;
function blankTexture() {
  if (!blankPaint) { blankPaint = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blankPaint.needsUpdate = true; }
  return blankPaint;
}

/**
 * 대원 재질. paintId가 없으면 모든 대원·팀·든 무기가 함께 쓰는 기본 재질이고, 있으면 그 대원의 덧칠 무늬(operator-paint.js)를 투영한다.
 * voxel이면 같은 무늬의 블록 대원 칸(좀비 모드)을 쓴다. 셰이더 프로그램은 하나라(같은 캐시 키) 대원마다 재질이 달라도 컴파일은 한 번이다.
 * 무늬를 받기 전에는 정점색으로 그린다.
 */
/** 몸 무늬 유니폼(모든 대원 재질이 같은 객체를 쓴다. 무늬가 오면 한 번에 켜진다) */
let texUniforms = null;
function operatorTexUniforms() {
  if (texUniforms) return texUniforms;
  const blank = blankTexture();
  texUniforms = { opSkin: { value: blank }, opCloth: { value: blank }, opHair: { value: blank }, opTexOn: { value: 0 } };
  const tex = operatorTextures();
  if (tex) {
    texUniforms.opSkin.value = tex.skin; texUniforms.opCloth.value = tex.cloth; texUniforms.opHair.value = tex.hair;
    onOperatorTex(() => { texUniforms.opTexOn.value = 1; });
  }
  return texUniforms;
}

/** 몸 무늬를 다 받았는가(초상을 다시 그릴 때 본다) */
export { operatorTexReady, onOperatorTex };

export function operatorMaterial(paintId = null, voxel = false) {
  // 몸 무늬(살·옷·머리카락)를 쓰는 PBR 재질. 머리카락 카드는 뒷면도 보여야 해서 양면으로 그린다
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const uniforms = { opPaint: { value: blankTexture() }, opPaintOn: { value: 0 }, opVoxel: { value: voxel ? 1 : 0 }, ...operatorTexUniforms() };
  m.userData.paint = uniforms;
  if (paintId) paintTexture(paintId, (t) => { uniforms.opPaint.value = t; uniforms.opPaintOn.value = 1; });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + OP_VERT_DECL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFx = fx;\nvTm = tm;\nvTx = tx;\nvOpUv = opUv;\nvBind = position;\nvBindN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + OP_FRAG_DECL + '\n' + paintFragDecl())
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + OP_FRAG_COLOR)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + OP_FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + OP_FRAG_NORMAL)
      .replace('#include <opaque_fragment>', OP_FRAG_LIGHT + '\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'operator-v4';
  return m;
}

/* ---------------- 불러오기 ---------------- */

let loadPromise = null;
let template = null;

/** 대원 모델을 한 번만 받는다. 실패하면 이유를 담은 Error로 거부한다(다시 부르면 새로 시도) */
export function loadOperators(url = OPERATOR_MODEL_URL) {
  if (template) return Promise.resolve(template);
  if (!loadPromise) {
    loadPromise = new GLTFLoader().loadAsync(url)
      .then((gltf) => (template = buildTemplate(gltf)))
      .catch((err) => {
        loadPromise = null;
        const e = new Error(`대원 모델을 불러오지 못했어요(${url}): ${(err && err.message) || err}`); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
        e.cause = err;
        throw e;
      });
  }
  return loadPromise;
}
export function operatorsReady() { return template; }

/* ---------------- 템플릿: 뼈대·쉬는 자세·지오메트리 ---------------- */

const tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3();

function buildTemplate(gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const prims = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) prims.push(o); });
  if (!prims.length) throw new Error('뼈대가 있는 메시가 없어요'); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  const skeleton = prims[0].skeleton;
  for (const p of prims) if (p.skeleton.bones.length !== skeleton.bones.length) throw new Error('메시마다 뼈대가 달라요'); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  skeleton.pose();
  scene.updateMatrixWorld(true);
  const armature = skeleton.bones[0].parent;   // CharacterArmature
  const M = new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion().setFromAxisAngle(UP, Math.PI), new THREE.Vector3(MODEL_SCALE, MODEL_SCALE, MODEL_SCALE));

  // 쉬는(바인드) 자세: 뼈마다 아바타 공간 위치·회전·행렬과 로컬 값
  const rest = new Map();
  const boneIndex = new Map();
  skeleton.bones.forEach((b, i) => {
    boneIndex.set(b.name, i);
    const av = new THREE.Matrix4().multiplyMatrices(M, b.matrixWorld);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    av.decompose(pos, q, s);
    rest.set(b.name, { av, pos, q, scale: s.x, lpos: b.position.clone(), lq: b.quaternion.clone(), lscale: b.scale.clone() });
  });
  const R = (n) => { const r = rest.get(n); if (!r) throw new Error('뼈가 없어요: ' + n); return r; }; // i18n-ok: 개발자용 오류(화면에 나오지 않는다)

  // 아바타 공간 몸 부품(재질 이름별)
  const parts = new Map();
  const nmat = new THREE.Matrix3();
  for (const p of prims) {
    const base = p.name.replace(/_\d+$/, '');
    const key = base + '/' + p.material.name;
    const g = p.geometry;
    const n = g.attributes.position.count;
    const toAv = new THREE.Matrix4().multiplyMatrices(M, p.matrixWorld);
    nmat.getNormalMatrix(toAv);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      tmpV.fromBufferAttribute(g.attributes.position, i).applyMatrix4(toAv);
      pos[i * 3] = tmpV.x; pos[i * 3 + 1] = tmpV.y; pos[i * 3 + 2] = tmpV.z;
      tmpV.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nmat).normalize();
      nor[i * 3] = tmpV.x; nor[i * 3 + 1] = tmpV.y; nor[i * 3 + 2] = tmpV.z;
      let sum = 0;
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = g.attributes.skinIndex.getComponent(i, k); sw[i * 4 + k] = g.attributes.skinWeight.getComponent(i, k); sum += sw[i * 4 + k]; }
      if (sum > 0) for (let k = 0; k < 4; k++) sw[i * 4 + k] /= sum;
    }
    // UV(무늬 자리, 왼쪽 위 원점). 양자화된 값이면 three가 정규화해 읽는다
    const uv = new Float32Array(n * 2);
    if (g.attributes.uv) for (let i = 0; i < n; i++) { uv[i * 2] = g.attributes.uv.getX(i); uv[i * 2 + 1] = g.attributes.uv.getY(i); }
    parts.set(key, { pos, nor, si, sw, uv, index: Array.from(g.index.array), count: n });
  }

  // 공유 재질 하나(정점색). 손에 든 무기·안경도 같은 재질을 쓴다(뼈대가 없는 메시는 three가 다른 셰이더로 컴파일)
  const material = operatorMaterial();

  // 복제용 뼈대 묶음: rigRoot(아바타 공간) ─ space(모델 공간, 뒤로 MODEL_SHIFT_Z) ─ model(π 회전·축소) ─ armature ─ 뼈
  //                                                                          └ 몸 메시(바인드 행렬 = 단위)
  const rigRoot = new THREE.Group();
  rigRoot.name = 'operator';
  const space = new THREE.Group();
  space.name = 'operator:space';
  space.position.z = MODEL_SHIFT_Z;
  rigRoot.add(space);
  const model = new THREE.Group();
  model.name = 'operator:model';
  model.quaternion.setFromAxisAngle(UP, Math.PI);
  model.scale.setScalar(MODEL_SCALE);
  // 원래 부모(장면 → RootNode)의 변환을 품은 채로 옮긴다
  armature.matrixWorld.decompose(armature.position, armature.quaternion, armature.scale);
  armature.removeFromParent();
  model.add(armature);
  space.add(model);
  // 뼈 역행렬은 모델 공간 기준(정점도 모델 공간). 밀기·위치는 뼈 월드 행렬에 들어 있어 따로 더하지 않는다
  const inverses = skeleton.bones.map((b) => R(b.name).av.clone().invert());
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
  mesh.name = 'operator:body';
  space.add(mesh);
  rigRoot.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(skeleton.bones, inverses), new THREE.Matrix4());
  // 화면 밖 판정용 구(아바타 공간). 비우면 three가 정점마다 뼈 변환을 돌려 계산하므로 미리 넣는다(쓰러져 누운 몸까지 덮는다)
  const cullSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.0);
  mesh.boundingSphere = cullSphere.clone();

  // 팔·다리를 리그 약속(아래로 늘어진 자세)으로 맞추는 회전 A
  const dirOf = (a, b) => new THREE.Vector3().subVectors(R(b).pos, R(a).pos).normalize();
  const align = {
    R: new THREE.Quaternion().setFromUnitVectors(dirOf('UpperArmR', 'LowerArmR'), DOWN),
    L: new THREE.Quaternion().setFromUnitVectors(dirOf('UpperArmL', 'LowerArmL'), DOWN),
    legR: new THREE.Quaternion().setFromUnitVectors(dirOf('UpperLegR', 'LowerLegR'), DOWN),
    legL: new THREE.Quaternion().setFromUnitVectors(dirOf('UpperLegL', 'LowerLegL'), DOWN)
  };
  const len = (a, b) => R(a).pos.distanceTo(R(b).pos);
  const limbs = {
    upperArm: len('UpperArmR', 'LowerArmR'), foreArm: len('LowerArmR', 'WristR'),
    thigh: len('UpperLegR', 'LowerLegR'), shin: len('LowerLegR', 'FootR')
  };

  const clips = {};
  for (const [k, name] of Object.entries(CLIPS)) {
    const clip = gltf.animations.find((a) => a.name === name);
    if (!clip) throw new Error('동작이 없어요: ' + name); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    clips[k] = clip;
  }
  // 클립이 움직이는 뼈 이름(트랙 이름 '뼈.quaternion' 등의 앞부분)
  const driven = new Set();
  for (const clip of Object.values(clips)) for (const tr of clip.tracks) driven.add(THREE.PropertyBinding.parseTrackName(tr.name).nodeName);

  const tpl = {
    rigRoot, material, rest, boneIndex, parts, align, limbs, clips, driven, M,
    geometry: null, speeds: null, deathAngle: 0, sockets: null,
    cullSphere,
    shapes: new Map(), geos: new Map(),
    // 무늬 자리(build-operators.mjs가 장면 extras에 둔 값): 남성 수염 판까지의 UV 거리
    texInfo: (gltf.scene.userData && gltf.scene.userData.operatorTex) || (gltf.scenes && gltf.scenes[0] && gltf.scenes[0].userData.operatorTex) || null
  };
  tpl.geometry = (id, team) => geometryOf(tpl, id, team);
  tpl.shape = (id) => shapeOf(tpl, id);
  tpl.paintMaterials = new Map();
  mesh.geometry = tpl.geometry(OPERATOR_IDS[0], 'owner');
  tpl.sockets = socketsOf(tpl);
  measureClips(tpl);
  return tpl;
}

/** 무기 소켓(오른손목)·등 소켓(가슴)·안경(머리)의 뼈 로컬 행렬 */
function socketsOf(tpl) {
  const { rest, align } = tpl;
  const local = (bone, worldAv) => {
    const r = rest.get(bone);
    return new THREE.Matrix4().copy(r.av).invert().multiply(worldAv);
  };
  // 총 든 오른손: 손 틀 H = Rx(π/2)(손가락이 앞). 손목을 원점에 둔 아바타 공간 행렬로 계산한다
  const H = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const wr = rest.get('WristR');
  const wristAv = new THREE.Matrix4().compose(new THREE.Vector3(), H.clone().multiply(align.R).multiply(wr.q), new THREE.Vector3(wr.scale, wr.scale, wr.scale));
  const palm = new THREE.Vector3(-PALM_INSET, -PALM_IN_HAND, 0).applyQuaternion(H);
  const gunLocal = new THREE.Matrix4().copy(wristAv).invert().multiply(new THREE.Matrix4().makeTranslation(palm.x, palm.y, palm.z));
  // 이모트 중 등에 비스듬히 멘 총(예전 리그와 같은 각도)
  const backAv = new THREE.Matrix4().makeRotationZ(0.75).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).setPosition(0, 1.27, 0.13);
  return { gun: gunLocal, back: local('Chest', backAv), glasses: local('Head', new THREE.Matrix4()) };
}

/** 이동 클립의 원래 속도(발이 땅을 미는 거리로 잰다)와 쓰러짐 방향 */
function measureClips(tpl) {
  const rig = cloneRig(tpl.rigRoot);
  const space = rig.getObjectByName('operator:space');
  const mixer = new THREE.AnimationMixer(rig.getObjectByName('operator:model'));
  const foot = rig.getObjectByName('FootL'), head = rig.getObjectByName('Head');
  const v = new THREE.Vector3();
  const speeds = {};
  for (const [k, axis] of [['walk', 'z'], ['run', 'z'], ['back', 'z'], ['left', 'x'], ['right', 'x']]) {
    const clip = tpl.clips[k];
    const act = mixer.clipAction(clip).play();
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= 24; i++) {
      act.time = (clip.duration * i) / 24; mixer.update(0);
      rig.updateMatrixWorld(true);
      foot.getWorldPosition(v);
      lo = Math.min(lo, v[axis]); hi = Math.max(hi, v[axis]);
    }
    act.stop();
    // 한 주기에 발이 두 번 디딘다(디딘 동안 땅을 미는 거리 ≈ 앞뒤 폭). 너무 작으면 기본값
    speeds[k] = Math.max(0.8, (2 * (hi - lo)) / clip.duration);
  }
  const death = mixer.clipAction(tpl.clips.death).play();
  death.time = tpl.clips.death.duration; mixer.update(0);
  rig.updateMatrixWorld(true);
  space.worldToLocal(head.getWorldPosition(v));
  tpl.deathAngle = Math.atan2(v.x, v.z);   // 쓰러진 머리 방향(모델 공간)
  death.stop();
  tpl.speeds = speeds;
}

/* ---------------- 대원 × 팀 지오메트리 ---------------- */

const ACCENT_KEY = 0xff00fe;   // 장비를 만들 때 쓰는 팀 강조색 자리표시(팀마다 바꿔 칠한다)
const UNIFORM_KEY = 0xfe01ff;
const STROBE_KEY = 0xfe00fd;   // 적외선 표시등: 팀 강조색을 흰색 쪽으로 밝힌 색(멀리서 반짝이는 점)

/** GLB 몸 부품의 색 칸 → 표면 종류(engine/operator-prims.js FX). 두피(hair)는 살과 같다(머리카락은 머리 모양 껍질이 그린다) */
const SLOT_FX = Object.freeze({
  uniform: FX.CLOTH, accent: FX.WEAVE, gear: FX.WEAVE, hat: FX.WEAVE, mask: FX.WEAVE, balaclava: FX.WEAVE, skin: FX.SKIN,
  visor: FX.GLOSS, eye: FX.GLOSS, helmet: FX.PLAIN, boot: FX.PLAIN, glove: FX.WEAVE, brow: FX.PLAIN, shell: FX.METAL,
  sclera: FX.GLOSS, hair: FX.SKIN, hand: FX.SKIN, hairmesh: FX.HAIR, lash: FX.PLAIN
});

/** 몸 메시의 살 부품(옷·신발·손·맨머리 살) 칸 */
const FIT_SLOTS = new Set(['uniform', 'boot', 'glove', 'hand', 'skin']);
/**
 * 몸 단면 표(engine/operator-fit.js measureBody). 장비가 이 표로 실제 몸에 맞춰 옮겨진다. 몸 종류(남·여)와 체형 보정마다 한 번 잰다(수십 ms).
 */
function bodyFitOf(tpl, look) {
  const meshBuild = meshBuildOf(look), key = bodyOf(look) + ':' + (meshBuild || '');
  if (!tpl.fits) tpl.fits = new Map();
  if (tpl.fits.has(key)) return tpl.fits.get(key);
  let n = 0;
  const parts = partsOf(look).filter(([, , slot]) => FIT_SLOTS.has(slot)).map(([base, mat]) => tpl.parts.get(base + '/' + mat)).filter(Boolean);
  for (const p of parts) n += Math.floor(p.index.length / 3);
  const tris = new Float32Array(n * 9);
  let o = 0;
  for (const p of parts) {
    const P = morphPositions(meshBuild, p.pos), I = p.index;
    for (let i = 0; i + 2 < I.length; i += 3) for (let k = 0; k < 3; k++) { const v = I[i + k] * 3; tris[o++] = P[v]; tris[o++] = P[v + 1]; tris[o++] = P[v + 2]; }
  }
  const joints = {};
  for (const b of ['UpperArmR', 'LowerArmR', 'WristR', 'UpperLegR', 'LowerLegR', 'FootR']) joints[b] = tpl.rest.get(b).pos.toArray();
  const fit = measureBody(tris, joints);
  tpl.fits.set(key, fit);
  return fit;
}

/* ---------------- 다리 장비의 뼈 무게(몸 겉면에서 옮겨 받기) ---------------- */

/** 몸 겉면의 뼈 무게를 받는 장비 뼈와, 그 장비가 받을 수 있는 뼈(다리 사슬. 팔·가슴 무게는 버린다) */
const SKIN_GEAR = new Map([
  ['Hips', ['Body', 'Hips', 'Abdomen', 'UpperLegR', 'UpperLegL']],
  ['UpperLegR', ['Body', 'Hips', 'UpperLegR', 'LowerLegR']], ['UpperLegL', ['Body', 'Hips', 'UpperLegL', 'LowerLegL']],
  ['LowerLegR', ['UpperLegR', 'LowerLegR', 'FootR']], ['LowerLegL', ['UpperLegL', 'LowerLegL', 'FootL']]
]);
const SKIN_CELL = 0.04, SKIN_R = 0.07;

/** 몸 부품 정점(위치·뼈·무게)을 4 cm 칸으로 나눈 표 */
function bodySkinOf(parts) {
  const cells = new Map(), list = [];
  for (const c of parts) {
    for (let i = 0; i < c.count; i++) {
      const x = c.pos[i * 3], y = c.pos[i * 3 + 1], z = c.pos[i * 3 + 2];
      const key = `${Math.floor(x / SKIN_CELL)},${Math.floor(y / SKIN_CELL)},${Math.floor(z / SKIN_CELL)}`;
      let a = cells.get(key);
      if (!a) cells.set(key, (a = []));
      a.push(list.length);
      list.push({ x, y, z, si: c.si.slice(i * 4, i * 4 + 4), sw: c.sw.slice(i * 4, i * 4 + 4) });
    }
  }
  return { cells, list };
}

/**
 * 장비 정점마다 가까운 몸 정점(7 cm 안, 받을 수 있는 뼈에 주로 붙은 것, 가까울수록 크게)의 뼈 무게를 섞어 받는다. 받을 수 있는 뼈(SKIN_GEAR)만 남기고 큰 넷을 1로 맞춘다.
 * 가까운 몸 정점이 없으면 붙인 뼈 하나 그대로 둔다. 그래서 장비가 바로 밑 살과 같이 굽고 늘어나 어떤 자세에서도 살에 붙어 있다
 */
function skinLikeBody(tpl, body, bone, pos, si, sw) {
  const allow = new Set(SKIN_GEAR.get(bone).map((b) => tpl.boneIndex.get(b)).filter((b) => b !== undefined));
  const acc = new Map(), r = Math.ceil(SKIN_R / SKIN_CELL);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const cx = Math.floor(x / SKIN_CELL), cy = Math.floor(y / SKIN_CELL), cz = Math.floor(z / SKIN_CELL);
    // 가장 가까운 몸 정점까지 거리 → 그보다 2 cm 먼 것까지만 섞는다(살 한 겹만)
    let near = Infinity;
    const found = [];
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
      const cell = body.cells.get(`${cx + a},${cy + b},${cz + c}`);
      if (!cell) continue;
      for (const j of cell) {
        const v = body.list[j], d = Math.hypot(v.x - x, v.y - y, v.z - z);
        if (d > SKIN_R) continue;
        // 받을 수 있는 뼈에 반 넘게 붙은 몸 정점만(손·맞은편 다리는 가까워도 건너뛴다)
        let own = 0;
        for (let k = 0; k < 4; k++) if (allow.has(v.si[k])) own += v.sw[k];
        if (own < 0.5) continue;
        found.push(j, d);
        if (d < near) near = d;
      }
    }
    if (!found.length) continue;
    acc.clear();
    let total = 0;
    for (let f = 0; f < found.length; f += 2) {
      const d = found[f + 1];
      if (d > near + 0.02) continue;
      const v = body.list[found[f]], wd = 1 / (d - near + 0.005) ** 2;
      for (let k = 0; k < 4; k++) {
        const b = v.si[k], w = v.sw[k] * wd;
        if (!(w > 0) || !allow.has(b)) continue;
        acc.set(b, (acc.get(b) || 0) + w);
        total += w;
      }
    }
    if (!(total > 0)) continue;
    const top = [...acc].sort((p, q) => q[1] - p[1]).slice(0, 4);
    const sum = top.reduce((t, [, w]) => t + w, 0);
    for (let k = 0; k < 4; k++) {
      si[i * 4 + k] = top[k] ? top[k][0] : 0;
      sw[i * 4 + k] = top[k] ? top[k][1] / sum : 0;
    }
  }
}

/** 대원 모양(팀과 상관없는 부분): 위치·법선·뼈 + 정점마다 기본 색·표면 종류와 팀 색 칸(0 = 기본, 1 = 강조, 2 = 전투복, 3 = 표시등) */
function shapeOf(tpl, id) {
  const look = lookOf(id);
  const key = lookKeyOf(id);
  if (tpl.shapes.has(key)) return tpl.shapes.get(key);
  const chunks = [];
  const solid = (hex) => new THREE.Color(hex);
  const meshBuild = meshBuildOf(look);   // 여성 몸 GLB는 이미 여성 체형이라 보정하지 않는다
  // 전투복 표면: 기본은 얼룩 무늬 천, suit가 'metal'이면 칠한 장갑, 'sleek'이면 무늬 없는 매끈한 옷
  const suitFx = look.suit === 'metal' ? FX.METAL : look.suit === 'sleek' ? FX.PLAIN : FX.CLOTH;
  for (const [base, mat, slot] of partsOf(look)) {
    const p = tpl.parts.get(base + '/' + mat);
    if (!p) throw new Error(`모델에 부품이 없어요: ${base}/${mat}`); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    const team = slot === 'accent' ? 1 : slot === 'uniform' ? 2 : 0;
    const color = new Float32Array(p.count * 3);
    const c = solid(colorOf(look, 'owner', slot));
    const skin = solid(colorOf(look, 'owner', 'skin'));
    // 맨손 대원(look.bareHands)의 손은 살 표면이다
    const fx = new Float32Array(p.count).fill(slot === 'uniform' ? suitFx : slot === 'glove' && look.bareHands ? FX.SKIN : SLOT_FX[slot] || FX.PLAIN);
    // 몸 무늬 자리: 수염 대원(look.beard)의 얼굴 살은 수염 자국을 칠한 판(같은 크기, 옆자리)을 읽는다
    const tx = SLOT_TX[slot] || 0;
    let uv = p.uv;
    const shift = slot === 'skin' && look.beard && tpl.texInfo && tpl.texInfo.skinVariants.Male && tpl.texInfo.skinVariants.Male.beard;
    if (shift && bodyOf(look) === 'm') { uv = Float32Array.from(p.uv); for (let i = 0; i < p.count; i++) { uv[i * 2] += shift[0]; uv[i * 2 + 1] += shift[1]; } }
    for (let i = 0; i < p.count; i++) {
      // 복면: 눈 둘레(앞쪽, 눈높이 띠)만 살색
      const eye = slot === 'balaclava' && p.pos[i * 3 + 2] < -0.1 && p.pos[i * 3 + 1] > 1.6 && p.pos[i * 3 + 1] < 1.665;
      const cc = eye ? skin : c;
      if (eye) fx[i] = FX.SKIN;
      color[i * 3] = cc.r; color[i * 3 + 1] = cc.g; color[i * 3 + 2] = cc.b;
    }
    chunks.push({ pos: morphPositions(meshBuild, p.pos), nor: p.nor, si: p.si, sw: p.sw, uv, tx: new Float32Array(p.count).fill(tx), index: p.index, count: p.count, color, fx, team: new Uint8Array(p.count).fill(team) });
  }
  // 직접 만든 장비·머리 모양: 팀 색 자리표시로 만들고 정점색으로 칸을 찾는다. 장비는 몸 단면 표로 실제 몸에 맞춰 옮겨 붙는다
  const accentC = solid(ACCENT_KEY), uniformC = solid(UNIFORM_KEY), strobeC = solid(STROBE_KEY);
  const colors = { accent: ACCENT_KEY, uniform: UNIFORM_KEY, strobe: STROBE_KEY, gear: new THREE.Color(colorOf(look, 'owner', 'gear')).getHex() };
  // 맨머리 살·머리 밑동(두피) 부품(머리카락·수염·헤드셋이 이 겉면을 재서 붙는다)
  const head = partsOf(look).filter(([, , slot]) => slot === 'skin' || slot === 'hair').map(([base, mat]) => tpl.parts.get(base + '/' + mat));
  const nBody = chunks.length;
  let bodySkin = null;
  // 머리카락: 실제 머리카락 메시(look.hairMesh, 바짝 민 머리는 null)를 쓰는 대원은 직접 만든 머리 모양 껍질을 붙이지 않는다
  const hair = 'hairMesh' in look ? [] : hairOf(look, colors, head);
  const gear = [...gearOf(look.kit, colors, look, head, bodyFitOf(tpl, look)), ...hair];
  const gearC = solid(colors.gear), gearDarkC = solid(solid(colors.gear).lerp(solid(0x000000), 0.35).getHex());   // gearOf의 gearDark와 같은 값(8비트로 반올림)
  for (const [bone, geo] of gear) {
    const bi = tpl.boneIndex.get(bone);
    if (bi === undefined) throw new Error('장비를 붙일 뼈가 없어요: ' + bone); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    const n = geo.attributes.position.count;
    const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), team = new Uint8Array(n);
    const col = geo.attributes.color.array;
    const fx = geo.attributes.fx ? new Float32Array(geo.attributes.fx.array) : new Float32Array(n);
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
    // 다리·허리 장비는 바로 밑 몸 겉면의 뼈 무게를 받는다(한 뼈에 통째로 붙이면 무릎·엉덩이가 굽을 때 살과 따로 놀아 떠 보인다)
    if (SKIN_GEAR.has(bone)) skinLikeBody(tpl, bodySkin || (bodySkin = bodySkinOf(chunks.slice(0, nBody))), bone, geo.attributes.position.array, si, sw);
    for (let i = 0; i < n; i++) {
      const near = (c) => Math.abs(col[i * 3] - c.r) + Math.abs(col[i * 3 + 1] - c.g) + Math.abs(col[i * 3 + 2] - c.b) < 1e-3;
      team[i] = near(accentC) ? 1 : near(uniformC) ? 2 : near(strobeC) ? 3 : 0;
      if (team[i] === 3) fx[i] = FX.GLOW;
      else if (fx[i] !== FX.PLAIN) continue;
      else if (team[i] === 2) fx[i] = suitFx;
      else if (team[i] === 1 || near(gearC) || near(gearDarkC)) fx[i] = FX.WEAVE;   // 팀 표식 천과 장비 색 천에는 결을 준다
    }
    chunks.push({ pos: geo.attributes.position.array, nor: geo.attributes.normal.array, si, sw, uv: new Float32Array(n * 2), tx: new Float32Array(n), index: Array.from(geo.index.array), count: n, color: col, fx, team });
  }
  let vc = 0, ic = 0;
  const gearFrom = chunks.slice(0, nBody).reduce((n, c) => n + c.count, 0);
  for (const c of chunks) { vc += c.count; ic += c.index.length; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), si = new Uint8Array(vc * 4), sw = new Float32Array(vc * 4);
  const color = new Float32Array(vc * 3), fx = new Float32Array(vc), team = new Uint8Array(vc), index = vc < 65536 ? new Uint16Array(ic) : new Uint32Array(ic);
  const uv = new Float32Array(vc * 2), tx = new Float32Array(vc);
  let vo = 0, io = 0;
  for (const c of chunks) {
    pos.set(c.pos, vo * 3); nor.set(c.nor, vo * 3); si.set(c.si, vo * 4); sw.set(c.sw, vo * 4); color.set(c.color, vo * 3); fx.set(c.fx, vo); team.set(c.team, vo);
    uv.set(c.uv, vo * 2); tx.set(c.tx, vo);
    for (const x of c.index) index[io++] = x + vo;
    vo += c.count;
  }
  const shape = {
    position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 3),
    skinIndex: new THREE.BufferAttribute(si, 4), skinWeight: new THREE.BufferAttribute(sw, 4), fx: new THREE.BufferAttribute(fx, 1),
    index: new THREE.BufferAttribute(index, 1), color, team, tm: new THREE.BufferAttribute(Float32Array.from(team), 1), triangles: ic / 3,
    opUv: new THREE.BufferAttribute(uv, 2), tx: new THREE.BufferAttribute(tx, 1),
    gearFrom
  };
  tpl.shapes.set(key, shape);
  return shape;
}

/** 대원 × 팀 → SkinnedMesh 지오메트리. 위치·법선·뼈 속성은 두 팀이 같이 쓰고 색만 다르다 */
function geometryOf(tpl, id, team) {
  const t = TEAM_LOOK[team] ? team : 'owner';
  const look = lookOf(id);
  const k = lookKeyOf(id) + ':' + t;
  if (tpl.geos.has(k)) return tpl.geos.get(k);
  const shape = shapeOf(tpl, id);
  const T = teamLookOf(t);
  // 전투복 칸: 대원별 전투복 색에 팀 전투복 색을 섞은 색(operator-look.js colorOf)
  const accent = new THREE.Color(T.accent), uniform = new THREE.Color(colorOf(look, t, 'uniform')), strobe = new THREE.Color(T.accent).lerp(new THREE.Color(0xffffff), 0.55);
  const color = new Float32Array(shape.color);
  for (let i = 0; i < shape.team.length; i++) {
    const c = shape.team[i] === 1 ? accent : shape.team[i] === 2 ? uniform : shape.team[i] === 3 ? strobe : null;
    if (c) { color[i * 3] = c.r; color[i * 3 + 1] = c.g; color[i * 3 + 2] = c.b; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', shape.position);
  g.setAttribute('normal', shape.normal);
  g.setAttribute('skinIndex', shape.skinIndex);
  g.setAttribute('skinWeight', shape.skinWeight);
  g.setAttribute('opUv', shape.opUv);
  g.setAttribute('tx', shape.tx);
  g.setAttribute('fx', shape.fx);
  g.setAttribute('tm', shape.tm);
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setIndex(shape.index);
  g.boundingSphere = tpl.cullSphere.clone();
  g.userData.triangles = shape.triangles;
  g.userData.gearFrom = shape.gearFrom;   // 이 번호부터는 직접 만든 장비·머리 모양 정점(앞은 몸 메시)
  tpl.geos.set(k, g);
  return g;
}

/** 캐릭터 id → 칠할 덧칠 무늬의 대원 id(모양이 같은 첫 대원). 무늬가 없거나 꺼져 있거나 받지 못했으면 null */
export function paintIdOf(id) {
  const key = lookKeyOf(id);
  return key && hasPaint(key) ? key : null;
}

/** 내 캐릭터처럼 곧 보일 대원의 무늬를 미리 받기 시작한다(이미 받았거나 무늬가 없으면 아무 일도 없다). 받기 시작했으면 true */
export function prefetchPaint(id) {
  const key = paintIdOf(id);
  return !!(key && paintTexture(key));
}

/** 대원 몸 재질: 덧칠 무늬가 있는 대원은 대원마다 하나(두 팀이 함께 쓴다), 없으면 공용 재질 */
function paintMaterialOf(tpl, id) {
  const key = paintIdOf(id);
  if (!key) return tpl.material;
  let m = tpl.paintMaterials.get(key);
  if (!m) { m = operatorMaterial(key); tpl.paintMaterials.set(key, m); }
  return m;
}

/* ---------------- 통째 몸 모형(operator-look.js WHOLE_BODY) ----------------
 * 같은 62관절 뼈대에 붙인 실사 몸 GLB 한 벌. 정점은 operators.glb와 같은 월드 좌표라 같은 M으로 아바타 공간에 옮기고,
 * 뼈 번호는 이름으로 템플릿 뼈대 번호에 다시 맞춘다. 그래서 같은 SkinnedMesh에 지오메트리·재질만 바꿔 끼우면 걸음·조준·이모트가 그대로 움직인다.
 * 무늬는 모형에 든 색·법선 그림(MeshStandardMaterial)이다. 모형마다 파란 완장(팀 표식)이 그려져 있어 블루 팀은 그대로 쓰고,
 * 레드 팀은 셰이더에서 파란 기가 센 곳(완장·파란 천)만 빨강으로 바꾼다(무늬를 따로 만들지 않는다). 뼈 쉬는 자리가 operators.glb와 1 cm 넘게 다르면 쓰지 않는다.
 * 모형은 그 대원이 처음 보일 때(setLook) 받는다. 대원 전체를 한 번에 받지 않는다.
 */
const WHOLE_URL = modelUrl;
/** 경로 → { state: 'loading' | 'ready' | 'failed', geometry, material, red, waiting: Set<OperatorBody> } */
const wholeBodies = new Map();

function wholeBodyGeometry(tpl, gltf) {
  gltf.scene.updateMatrixWorld(true);
  let sk = null;
  gltf.scene.traverse((o) => { if (!sk && o.isSkinnedMesh) sk = o; });
  if (!sk) throw new Error('뼈대가 있는 메시가 없어요'); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
  const remap = sk.skeleton.bones.map((b) => {
    const i = tpl.boneIndex.get(b.name);
    if (i === undefined) throw new Error('모르는 뼈: ' + b.name); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    const r = tpl.rest.get(b.name);
    tmpV.setFromMatrixPosition(b.matrixWorld).applyMatrix4(tpl.M);
    if (tmpV.distanceTo(r.pos) > 0.01) throw new Error('뼈 쉬는 자리가 달라요: ' + b.name); // i18n-ok: 개발자용 오류(화면에 나오지 않는다)
    return i;
  });
  const g = sk.geometry, n = g.attributes.position.count;
  // glTF 스키닝 메시의 노드 변환은 쓰이지 않는다: 쉬는 자세의 정점 월드 = 뼈 월드 × 역바인드 × 정점(쉬는 자세에서는 뼈마다 같다)
  const bind = new THREE.Matrix4().multiplyMatrices(sk.skeleton.bones[0].matrixWorld, sk.skeleton.boneInverses[0]);
  const toAv = new THREE.Matrix4().multiplyMatrices(tpl.M, bind);
  const nmat = new THREE.Matrix3().getNormalMatrix(toAv);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    tmpV.fromBufferAttribute(g.attributes.position, i).applyMatrix4(toAv).toArray(pos, i * 3);
    tmpV.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nmat).normalize().toArray(nor, i * 3);
    let sum = 0;
    for (let k = 0; k < 4; k++) { si[i * 4 + k] = remap[g.attributes.skinIndex.getComponent(i, k)]; sw[i * 4 + k] = g.attributes.skinWeight.getComponent(i, k); sum += sw[i * 4 + k]; }
    if (sum > 0) for (let k = 0; k < 4; k++) sw[i * 4 + k] /= sum;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', g.attributes.uv);
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  out.setIndex(g.index);
  out.boundingSphere = tpl.cullSphere.clone();
  out.userData.triangles = g.index.count / 3;
  out.userData.gearFrom = n;
  const material = sk.material;
  material.side = THREE.FrontSide;
  return { geometry: out, material, red: redTeamMaterial(material) };
}

/**
 * 레드 팀 재질: 같은 무늬를 쓰고, 무늬 색에서 파랑이 빨강·초록보다 뚜렷이 센 곳만 빨강 쪽으로 바꾼다(밝기는 비슷하게).
 * 회색·검정·흰색·살색은 파랑이 앞서지 않아 그대로다
 */
function redTeamMaterial(base) {
  const m = base.clone();
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', [
      '#include <map_fragment>',
      '{',
      '  vec3 c = diffuseColor.rgb;',
      '  float blue = smoothstep(0.04, 0.14, c.b - max(c.r, c.g));',
      '  float lo = min(c.r, c.g);',
      '  diffuseColor.rgb = mix(c, vec3(c.b * 1.1 + lo * 0.2, lo * 0.35, lo * 0.4), blue);',
      '}'
    ].join('\n'));
  };
  m.customProgramCacheKey = () => 'whole-body-red';
  return m;
}

/** 대원의 통째 몸 { geometry, material }. 아직 받는 중이거나 실패했거나 없는 대원이면 null(받기를 시작하고, 받으면 body.setLook을 다시 부른다) */
function wholeBodyFor(tpl, id, body) {
  const path = wholeBodyOf(id);
  if (!path) return null;
  let e = wholeBodies.get(path);
  if (!e) {
    e = { state: 'loading', geometry: null, material: null, waiting: new Set() };
    wholeBodies.set(path, e);
    const url = WHOLE_URL(path);
    new GLTFLoader().loadAsync(url)
      .then((gltf) => { Object.assign(e, wholeBodyGeometry(tpl, gltf)); e.state = 'ready'; })
      .catch((err) => { e.state = 'failed'; console.warn('[operators] 통째 몸 모형을 쓰지 못해 예전 몸으로 그려요', url, (err && err.message) || err); }) // i18n-ok: 개발자용 로그
      .then(() => {
        const list = [...e.waiting];
        e.waiting.clear();
        for (const b of list) b.setLook(b.avatarId, b.team);
      });
  }
  if (e.state === 'ready') return e;   // { geometry, material(블루), red(레드) }
  if (e.state === 'loading' && body) e.waiting.add(body);
  return null;
}

/* ---------------- 회전 도우미 ---------------- */

const EUL = new THREE.Euler();
/** three.js Euler 'XYZ' → 쿼터니언(out) */
const qe = (x, y, z, out = new THREE.Quaternion()) => out.setFromEuler(EUL.set(x, y, z, 'XYZ'));
const BX = new THREE.Vector3(), BY = new THREE.Vector3(), BZ = new THREE.Vector3(), BM = new THREE.Matrix4();
/** 마디 방향 dir(위 → 아래)과 경첩 축 hinge로 리그 약속의 회전을 만든다: 로컬 -Y = dir, 로컬 X = hinge */
function segQuat(dir, hinge, out) {
  BY.copy(dir).negate().normalize();
  BX.copy(hinge).addScaledVector(BY, -hinge.dot(BY));
  if (BX.lengthSq() < 1e-8) BX.set(1, 0, 0).addScaledVector(BY, -BY.x);
  BX.normalize();
  BZ.crossVectors(BX, BY);
  return out.setFromRotationMatrix(BM.makeBasis(BX, BY, BZ));
}
const wrapAngle = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));

/* ---------------- 걸음 틀(템플릿마다 한 번) ---------------- */

const GAIT_RIGS = new WeakMap();
/**
 * 쉬는 자세의 뼈 위치와 발 정점으로 걸음 틀(engine/gait.js gaitRig)을 만든다. 몸 메시를 바꿔도(뼈 이름이 같으면) 따라간다.
 *   발 길이: 발 뼈에 반 넘게 붙은 정점이 발목보다 앞(발끝)·뒤(뒤꿈치)로 나간 거리(이상한 값이면 다리 길이 비율).
 *   다리 맞춤 회전 A는 마디마다 따로: 쉬는 자세 무릎이 조금 굽어 있어 넓적다리 A를 정강이에 쓰면 정강이가 IK 방향에서 8°쯤 비껴 선다.
 */
function gaitRigOf(tpl) {
  let g = GAIT_RIGS.get(tpl);
  if (g) return g;
  const P = (n) => tpl.rest.get(n).pos;
  const at = (n) => P(n).toArray();
  const L = P('UpperLegR').distanceTo(P('LowerLegR')) + P('LowerLegR').distanceTo(P('FootR'));
  let toe = 0, heel = 0;
  for (const s of ['R', 'L']) {
    const bi = tpl.boneIndex.get('Foot' + s), az = P('Foot' + s).z;
    for (const p of tpl.parts.values()) {
      for (let i = 0; i < p.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (p.si[i * 4 + k] === bi) w += p.sw[i * 4 + k];
        if (w <= 0.5) continue;
        const dz = p.pos[i * 3 + 2] - az;
        toe = Math.max(toe, -dz);
        heel = Math.max(heel, dz);
      }
    }
  }
  const foot = { toe: toe > 0.08 * L && toe < 0.4 * L ? toe : 0, heel: heel > 0.02 * L && heel < 0.15 * L ? heel : 0 };
  const rig = gaitRig({
    hipR: at('UpperLegR'), hipL: at('UpperLegL'), kneeR: at('LowerLegR'), kneeL: at('LowerLegL'),
    ankleR: at('FootR'), ankleL: at('FootL'), pelvis: at('Body')
  }, foot);
  const segA = (a, b) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3().subVectors(P(b), P(a)).normalize(), DOWN);
  g = { rig, thigh: [segA('UpperLegR', 'LowerLegR'), segA('UpperLegL', 'LowerLegL')], shin: [segA('LowerLegR', 'FootR'), segA('LowerLegL', 'FootL')] };
  GAIT_RIGS.set(tpl, g);
  return g;
}

/* ---------------- 아바타 하나의 몸 ---------------- */

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();

export class OperatorBody {
  constructor(tpl, avatarId, team, voxel = null) {
    this.tpl = tpl;
    this.root = cloneRig(tpl.rigRoot);
    this.space = this.root.getObjectByName('operator:space');
    this.model = this.space.getObjectByName('operator:model');
    this.mesh = this.space.children.find((o) => o.isSkinnedMesh);
    this.mesh.castShadow = true;
    this.bones = {};
    this.model.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    // 뼈 되돌리기 목록. 클립이 움직이는 뼈는 지난 갱신의 '클립 자세'(덮어쓰기 전)로, 나머지는 쉬는 자세로 되돌린다(restorePose)
    this.restBones = [];
    this.animBones = [];
    for (const name in this.bones) {
      const b = this.bones[name], r = tpl.rest.get(name);
      if (tpl.driven.has(name)) this.animBones.push(b); else this.restBones.push({ b, r });
    }
    this.animPose = new Float32Array(this.animBones.length * POSE_STRIDE);   // 뼈마다 위치 3 · 회전 4 · 크기 3
    this.restAnimPose();
    this.avatarId = null; this.team = null;
    this.voxel = voxel || null;   // 블록 대원 묶음(setVoxel). null이면 보통 몸. 처음부터 블록이면 쓰지 않을 실사 무늬를 받지 않는다
    this.setLook(avatarId, team);

    // 동작 클립은 쓰러짐만. 쓰러질 때(kill) 틀기 시작해서, 그 순간의 자세에서 쓰러짐으로 섞인다(믹서가 그때 자세를 원래 값으로 잡는다)
    this.mixer = new THREE.AnimationMixer(this.model);
    const death = this.mixer.clipAction(tpl.clips.death);
    death.setLoop(THREE.LoopOnce, 1); death.clampWhenFinished = true;
    this.act = { death };
    // 걸음(engine/gait.js): 골반·다리·발. idleT = 서 있는 숨쉬기·무게 옮기기 시계(초상은 정해 둔 값으로 그린다)
    this.gaitRig = gaitRigOf(tpl);
    this.gait = new Gait(this.gaitRig.rig, { crouchDrop: SQUAT_DROP, crouchBack: SQUAT_BACK });
    this.idleT = 0;
    this.lastSpace = [0, 0, 0, 0]; this.hasLast = false; this.still = 0;   // 지난 갱신의 몸 위치·yaw(월드), root가 서 있던 시간
    this.mdx = 0; this.mdz = 0; this.mdyaw = 0;                         // 이번 갱신에 몸이 간 거리·돈 각(몸 공간)
    this.toRoot = new THREE.Matrix4();
    this.steady = new THREE.Vector3();

    // 손 소켓(오른손목)·등 소켓(가슴)
    this.socket = new THREE.Group(); this.socket.name = 'operator:hand';
    this.tpl.sockets.gun.decompose(this.socket.position, this.socket.quaternion, this.socket.scale);
    this.bones.WristR.add(this.socket);
    this.backSocket = new THREE.Group(); this.backSocket.name = 'operator:back';
    this.tpl.sockets.back.decompose(this.backSocket.position, this.backSocket.quaternion, this.backSocket.scale);
    this.bones.Chest.add(this.backSocket);
    this.heldKey = 'gun';
    this.heldMesh = new THREE.Mesh(heldGeometry('gun'), tpl.material);
    this.heldMesh.castShadow = true;
    this.socket.add(this.heldMesh);
    this.custom = null;       // 무기 담당이 넘긴 3인칭 모형(setHeld)
    this.glasses = null;

    // 상태
    this.emote = 0; this.lastEmote = 0; this.emoteT = 0; this.emoteW = 0;
    this.swingT = -1; this.swingStab = false; this.swingDir = -1;
    this.recoilT = -1; this.reloadT = -1; this.reloadDur = 2; this.throwT = -1;
    this.dead = false; this.deathW = 0;
    this.pose = null;
    // 이모트 소품·효과
    this.propId = null; this.propTeam = null; this.propMesh = null; this.propAxis = new THREE.Vector3(0, 1, 0);
    this.fxPending = []; this.fxOut = []; this.lastDt = 0;
    // 계산용
    this.v = Array.from({ length: 12 }, V);
    this.q = Array.from({ length: 12 }, Q);
  }

  /**
   * 대원·팀 모양 바꾸기(지오메트리만 바꾼다. 뼈·동작은 그대로).
   * 보이는 키(operator-look.js height)는 'operator:space'를 발바닥 기준으로 똑같이 키우거나 줄여 낸다. 몸, 장비, 든 무기, 소품, 쓰러진 몸이 모두 따라간다.
   * 뼈 계산(IK, 발 붙이기, 소품 놓기)은 모두 space 안쪽 좌표라 그대로다. 판정 히트박스는 이 값과 상관없다.
   */
  setLook(avatarId, team) {
    const v = this.voxel;
    // 통째 몸 모형이 있는 대원(operator-look.js WHOLE_BODY): 받았으면 그 모형, 받는 중·실패면 예전 몸. 블록 대원(좀비 모드)은 늘 블록이다
    const whole = v ? null : wholeBodyFor(this.tpl, avatarId, this);
    const geo = whole ? whole.geometry : v ? v.geometry(this.tpl, avatarId, team) : this.tpl.geometry(avatarId, team);
    if (this.mesh.geometry !== geo) this.mesh.geometry = geo;
    const mat = whole ? (team === 'charterer' ? whole.red : whole.material) : v ? v.material(this.tpl, avatarId) : paintMaterialOf(this.tpl, avatarId);
    if (this.mesh.material !== mat) this.mesh.material = mat;
    const h = heightOf(avatarId);
    if (this.space.scale.x !== h) this.space.scale.setScalar(h);
    this.avatarId = avatarId; this.team = team;
  }
  /**
   * 블록 대원(좀비 모드)으로 바꾸기. kit = engine/operator-voxel.js VOXEL_KIT({ geometry(tpl, id, team), material(tpl, id) }), null이면 보통 몸.
   * 지오메트리·재질만 바꾼다. 뼈대·동작·조준 자세·이모트·히트박스는 그대로다
   */
  setVoxel(kit) {
    if ((kit || null) === this.voxel) return;
    this.voxel = kit || null;
    this.setLook(this.avatarId, this.team);
  }

  /** 기본 든 무기(heldGeometry 이름: gun·knife·katana·…) */
  setHeldKey(key) {
    if (key === this.heldKey) return;
    this.heldKey = key;
    this.heldMesh.geometry = heldGeometry(key);
  }
  /** 무기 담당의 3인칭 모형(소켓 기준, 총구 = -Z). null이면 기본 모양 */
  setHeld(obj) {
    if (this.custom) this.custom.removeFromParent();
    this.custom = obj || null;
    this.heldMesh.visible = !this.custom;
    if (this.custom) this.heldMesh.parent.add(this.custom);
  }
  setAiGlasses(on) {
    if (!!on === !!this.glasses) return;
    if (on) {
      this.glasses = new THREE.Mesh(glassesGeometry(this.avatarId), this.tpl.material);
      this.tpl.sockets.glasses.decompose(this.glasses.position, this.glasses.quaternion, this.glasses.scale);
      this.bones.Head.add(this.glasses);
    } else {
      this.glasses.removeFromParent();
      this.glasses = null;
    }
  }

  swing(kind) {
    this.swingStab = kind === 'stab';
    if (!this.swingStab) this.swingDir = -this.swingDir;
    this.swingT = 0;
  }
  recoil() { this.recoilT = 0; }
  reload(sec = 2) { this.reloadT = 0; this.reloadDur = Math.max(0.4, +sec || 2); }
  throwNade() { this.throwT = 0; }

  /** 쓰러짐. dirLocal = 아바타 공간에서 쓰러질 방향 [x, z] */
  kill(dirLocal) {
    if (this.dead) return;
    this.dead = true;
    const want = dirLocal ? Math.atan2(dirLocal[0], dirLocal[1]) : 0;
    this.model.rotation.y = Math.PI + (dirLocal ? want - this.tpl.deathAngle : 0);
    const d = this.act.death;
    d.reset(); d.setLoop(THREE.LoopOnce, 1); d.clampWhenFinished = true; d.timeScale = 1; d.play();
    this.swingT = this.recoilT = this.reloadT = this.throwT = -1;
  }
  revive() {
    this.dead = false;
    this.deathW = 0;
    this.act.death.stop();
    this.model.rotation.y = Math.PI;
    this.emote = 0; this.emoteW = 0;
    // 쓰러진 자세가 남지 않게 클립 자세 기록을 쉬는 자세로, 걸음은 서 있는 자세로 새로(부활 자리로 옮겨 온 거리는 걷지 않는다)
    this.restAnimPose();
    this.gait.reset();
    this.hasLast = false;
  }

  /** 걷지 않고 옮겼을 때(순간이동·데모 되돌리기): 걸음을 서 있는 자세로 새로 시작하고 다음 갱신의 자리를 기준으로 삼는다 */
  resetMotion() {
    this.gait.reset(this.gait.crouch);
    this.hasLast = false;
  }

  /** 클립 자세 기록(restorePose가 쓴다)을 쉬는 자세로 */
  restAnimPose() {
    this.animBones.forEach((b, i) => {
      const r = this.tpl.rest.get(b.name), o = i * POSE_STRIDE;
      r.lpos.toArray(this.animPose, o); r.lq.toArray(this.animPose, o + 3); r.lscale.toArray(this.animPose, o + 7);
    });
  }

  /** 지금 들고 있는 것을 등(이모트)·손 중 어디에 둘지, 투척 중이면 잠깐 숨긴다 */
  placeHeld() {
    const held = this.custom || this.heldMesh;
    const target = this.emoteW > 0.5 ? this.backSocket : this.socket;
    if (held.parent !== target) target.add(held);
    held.visible = !(this.throwT > 0.04 && this.throwT < 0.85);
  }

  /* ---- 뼈 공간 도우미 ---- */

  /** 물체의 아바타 공간 회전(model부터 위로 곱한다) */
  avQ(obj, out) {
    out.identity();
    for (let o = obj; o && o !== this.space; o = o.parent) out.premultiply(o.quaternion);
    return out;
  }
  /** 뼈의 아바타 공간 위치(행렬이 갱신돼 있어야 한다) */
  avPos(bone, out) {
    bone.getWorldPosition(out);
    return this.space.worldToLocal(out);
  }
  /** 뼈를 아바타 공간 회전 q로(무게 w로 섞음) */
  setAv(bone, q, w) {
    const parentQ = this.avQ(bone.parent, this.q[11]);
    const local = parentQ.invert().multiply(q);
    if (w >= 0.999) bone.quaternion.copy(local);
    else if (w > 0) bone.quaternion.slerp(local, w);
  }
  /** R × (A) × 쉬는 회전 */
  restRot(name, R, A, out) {
    out.copy(R);
    if (A) out.multiply(A);
    return out.multiply(this.tpl.rest.get(name).q);
  }

  /* ---- 매 갱신 ---- */

  update(dt, inp = {}) {
    this.root.updateMatrixWorld(true);
    const ck = this.dead ? 0 : Math.min(1, Math.max(0, inp.crouch || 0));
    this.lastDt = dt;
    this.stepTimers(dt, inp);
    const we = this.emoteW * this.emoteW * (3 - 2 * this.emoteW);
    this.deathW = this.dead ? Math.min(1, this.deathW + dt / 0.18) : 0;
    const live = 1 - this.deathW;

    // 걸음: 이번 갱신에 몸이 간 만큼 디딘 발을 땅에 붙여 둔 채 다음 걸음을 정한다
    this.measureMove(dt, inp);
    if (!this.dead) {
      const g = this.gait;
      g.t = this.idleT;
      g.update(dt, this.mdx, this.mdz, this.mdyaw, ck);
      this.idleT = g.t;
    }
    this.restorePose();
    if (this.dead) {
      this.act.death.setEffectiveWeight(this.deathW);
      this.mixer.update(dt);
      this.saveAnimPose();
    }

    if (live > 0.001) {
      if (we < 0.999) this.applyGait(live);
      const ow = live * (1 - we);
      if (ow > 0.001) this.poseAim(inp, ck, ow);
      if (we > 0.001) this.poseEmote(we * live);
    }
    if (we <= 0.001 || live <= 0.001) { if (this.propMesh) this.propMesh.visible = false; this.fxPending.length = 0; }
    this.placeHeld();
  }

  /**
   * 덮어쓰기(조준·앉기·이모트) 전의 자세로 뼈를 되돌린다. 클립이 움직이는 뼈는 지난 갱신의 클립 자세(saveAnimPose), 나머지는 쉬는 자세.
   * AnimationMixer는 섞은 값이 지난 갱신과 같으면 뼈에 쓰지 않는다. 그래서 쉬는 자세(T자)로 되돌리면 값이 멈춘 클립 —
   * 끝에서 멈춘 쓰러짐 동작(clampWhenFinished) — 은 다시 쓰이지 않고 T자로 서 있게 된다(쓰러진 몸이 서 있던 버그).
   * 지난 클립 자세로 되돌리면 믹서가 건너뛴 값도 이미 뼈에 있다.
   */
  restorePose() {
    for (const { b, r } of this.restBones) { b.position.copy(r.lpos); b.quaternion.copy(r.lq); b.scale.copy(r.lscale); }
    const P = this.animPose, list = this.animBones;
    for (let i = 0; i < list.length; i++) {
      const b = list[i], o = i * POSE_STRIDE;
      b.position.fromArray(P, o); b.quaternion.fromArray(P, o + 3); b.scale.fromArray(P, o + 7);
    }
  }
  /** mixer.update 직후, 덮어쓰기 전의 클립 자세를 적어 둔다(다음 갱신의 restorePose가 쓴다) */
  saveAnimPose() {
    const P = this.animPose, list = this.animBones;
    for (let i = 0; i < list.length; i++) {
      const b = list[i], o = i * POSE_STRIDE;
      b.position.toArray(P, o); b.quaternion.toArray(P, o + 3); b.scale.toArray(P, o + 7);
    }
  }

  /**
   * 지난 갱신부터 몸(operator:space)이 월드에서 간 거리·돈 각을 몸 공간으로 → mdx·mdz·mdyaw.
   * 남의 대원은 보간한 위치라 조금 흔들려도 그대로 쓴다(디딘 발이 월드에 정확히 붙는다. 걸음 크기는 gait가 속도를 걸러 정한다).
   * root가 한동안 서 있는데 속도를 받으면(데모·무대) 그 속도로 러닝머신처럼 걷는다. 멀리 옮겨지면 서 있는 자세로 다시 시작한다
   */
  measureMove(dt, inp) {
    const m = this.space.matrixWorld.elements, last = this.lastSpace;
    const sc = Math.hypot(m[8], m[9], m[10]) || 1, yaw = Math.atan2(m[8], m[10]);
    let dx = 0, dz = 0, dyaw = 0;
    if (this.hasLast) {
      const wx = m[12] - last[0], wz = m[14] - last[2], dist = Math.hypot(wx, wz);
      if (dist > TELEPORT) this.gait.reset(this.gait.crouch);
      else {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        dx = (wx * c - wz * s) / sc; dz = (wx * s + wz * c) / sc;
        dyaw = wrapAngle(yaw - last[3]);
      }
      this.still = dist > 1e-5 ? 0 : this.still + dt;
      if (this.still > TREADMILL_AFTER) { dx = ((inp.moveX || 0) * dt) / sc; dz = ((inp.moveZ || 0) * dt) / sc; }
    }
    last[0] = m[12]; last[2] = m[14]; last[3] = yaw; this.hasLast = true;
    this.mdx = dx; this.mdz = dz; this.mdyaw = dyaw;
  }

  /**
   * 걸음 결과를 뼈에 놓는다(무게 w로 섞음): 골반 = Body 뼈 위치·회전, 넓적다리·정강이 = 두 마디 IK(무릎은 늘 앞으로),
   * 발 = 발목 위치와 땅 위 방향·앞뒤 기울기(뒤꿈치 디딤 → 발바닥 → 발끝 떼기). Body와 발 뼈는 Root 바로 아래라 위치도 넣는다
   */
  applyGait(w) {
    const B = this.bones, rest = this.tpl.rest, g = this.gait, gr = this.gaitRig, P = g.pelvis;
    const [v0, v1, v2, v3, v4, v5] = this.v, [q0, q1] = this.q;
    B.Root.updateWorldMatrix(true, false);
    this.toRoot.copy(B.Root.matrixWorld).invert().multiply(this.space.matrixWorld);   // 몸 공간 → Root 로컬
    // 골반: 쉬는 회전 위에 방향·숙임·옆 기울기(YXZ)
    q0.setFromEuler(EUL.set(P.pitch, P.yaw, P.roll, 'YXZ'));
    this.setAv(B.Body, q1.copy(q0).multiply(rest.get('Body').q), w);
    this.putBone(B.Body, v0.set(P.x, P.y, P.z), w);
    for (let i = 0; i < 2; i++) {
      const s = i ? 'L' : 'R', F = g.feet[i];
      const hip = v0.fromArray(F.hip), knee = v1.fromArray(F.knee), ankle = v2.fromArray(F.ankle);
      const u = v3.subVectors(knee, hip).normalize(), f = v4.subVectors(ankle, knee).normalize();
      // 무릎 경첩 = 정강이 × 넓적다리(무릎이 앞으로 굽으면 다리 기준 +X). 다리가 곧으면 발 방향으로
      const hinge = v5.crossVectors(f, u);
      if (hinge.lengthSq() < 1e-10) hinge.set(Math.cos(F.yaw), 0, -Math.sin(F.yaw));
      this.setAv(B['UpperLeg' + s], this.restRot('UpperLeg' + s, segQuat(u, hinge, q0), gr.thigh[i], q1), w);
      this.setAv(B['LowerLeg' + s], this.restRot('LowerLeg' + s, segQuat(f, hinge, q0), gr.shin[i], q1), w);
      const fb = B['Foot' + s];
      q0.setFromEuler(EUL.set(F.pitch, F.yaw, 0, 'YXZ'));
      this.setAv(fb, q1.copy(q0).multiply(rest.get('Foot' + s).q), w);
      this.putBone(fb, ankle, w);
    }
  }
  /** 몸 공간 점 p를 Root 바로 아래 뼈의 위치로(무게 w). p는 바뀐다 */
  putBone(bone, p, w) {
    p.applyMatrix4(this.toRoot);
    if (w >= 0.999) bone.position.copy(p); else bone.position.lerp(p, w);
  }

  stepTimers(dt, inp) {
    const code = this.dead ? 0 : inp.emote | 0;
    if (code !== this.emote) {
      if (code) { this.emoteT = 0; this.lastEmote = code; }
      this.emote = code;
    }
    if (this.emote || this.emoteW > 0) {
      const t0 = this.emoteT;
      this.emoteT += dt;
      // 효과 사건: 이모트를 막 시작한 갱신은 0초부터 본다
      if (this.emote) for (const e of emoteEvents(this.emote, t0 === 0 ? -1e-6 : t0, this.emoteT)) this.fxPending.push(e);
    }
    const target = this.emote ? 1 : 0, step = dt / EMOTE_BLEND;
    this.emoteW = this.emoteW < target ? Math.min(target, this.emoteW + step) : Math.max(target, this.emoteW - step);
    if (this.dead) this.emoteW = 0;
    if (this.swingT >= 0) { this.swingT += dt / (this.swingStab ? 0.46 : 0.34); if (this.swingT >= 1 || this.emote) this.swingT = -1; }
    if (this.recoilT >= 0) { this.recoilT += dt / 0.14; if (this.recoilT >= 1) this.recoilT = -1; }
    if (this.reloadT >= 0) { this.reloadT += dt / this.reloadDur; if (this.reloadT >= 1 || this.emote) this.reloadT = -1; }
    if (this.throwT >= 0) { this.throwT += dt / 0.62; if (this.throwT >= 1 || this.emote) this.throwT = -1; }
  }

  /** 상체 조준 + 총 든 두 팔(IK). 칼 휘두르기·반동·재장전·투척을 손 목표에 더한다 */
  poseAim(inp, ck, w) {
    const B = this.bones, tpl = this.tpl, [v0, v1, v2, v3, v4, v5, v6] = this.v, [q0, q1, q2, q3, q4, q5] = this.q;
    const aim = Math.max(-1.1, Math.min(1.1, inp.pitch || 0));
    // 칼 휘두르기 곡선(뒤로 뺀 뒤 빠르게 지나가고 천천히 돌아온다)
    let swRx = 0, swRy = 0, swRz = 0, swZ = 0, swTwist = 0;
    if (this.swingT >= 0) {
      const t = this.swingT;
      const ease = (a, b) => smooth(a, b, t);
      if (this.swingStab) {
        const back = ease(0, 0.26) * (1 - ease(0.26, 0.38)), thrust = ease(0.26, 0.42) * (1 - ease(0.58, 1));
        swZ = 0.08 * back - 0.16 * thrust; swRx = 0.28 * back - 0.12 * thrust; swTwist = 0.32 * (thrust - back);
      } else {
        const wind = ease(0, 0.2) * (1 - ease(0.2, 0.36)), cut = ease(0.2, 0.46) * (1 - ease(0.56, 1)), d = this.swingDir;
        swRy = d * (1.05 * cut - 0.75 * wind);
        swRx = d > 0 ? 0.42 * wind - 0.34 * cut : -0.2 * wind + 0.3 * cut;
        swRz = d * 0.25 * cut; swTwist = d * 0.34 * (cut - wind);
      }
    }
    const kick = this.recoilT >= 0 ? Math.sin(Math.PI * Math.min(1, this.recoilT * 1.6)) * (1 - this.recoilT) : 0;
    const lean = -SQUAT_LEAN * ck;

    // 몸통: 엉덩이(걸음이 돌린 골반) 회전에서 가슴 목표 회전으로 나눠 굽힌다. 가슴은 걸음의 숙임·숨쉬기·어깨 맞비틀림을 더한다
    const Rh = this.avQ(B.Hips, q0).multiply(q1.copy(tpl.rest.get('Hips').q).invert());
    const Rc = qe(aim * 0.35 + lean + this.gait.chest.pitch, STANCE_TWIST + swTwist + this.gait.chest.yaw, 0, q1);
    this.setAv(B.Abdomen, this.restRot('Abdomen', q2.copy(Rh).slerp(Rc, 0.35), null, q3), w);
    this.setAv(B.Torso, this.restRot('Torso', q2.copy(Rh).slerp(Rc, 0.7), null, q3), w);
    this.setAv(B.Chest, this.restRot('Chest', Rc, null, q3), w);
    const Rhd = qe(aim * 0.85, 0, 0, q4);
    this.setAv(B.Neck, this.restRot('Neck', q2.copy(Rc).slerp(Rhd, 0.5), null, q3), w);
    this.setAv(B.Head, this.restRot('Head', Rhd, null, q3), w);
    this.setAv(B.ShoulderR, this.restRot('ShoulderR', Rc, null, q3), w);
    this.setAv(B.ShoulderL, this.restRot('ShoulderL', Rc, null, q3), w);
    this.model.updateMatrixWorld(true);

    // 총 든 틀 G: 앞을 보고 조준만큼 위아래(칼 휘두르기는 어깨 피벗 회전처럼 더한다)
    const G = qe(aim + 0.09 * kick, 0, 0, q5);
    const S = qe(swRx, swRy, swRz, q0);
    const chest = this.avPos(B.Chest, v0);
    const restChest = tpl.rest.get('Chest').pos;
    // 총은 가슴을 따라가되 걸음의 위아래·옆 출렁임 반은 팔이 받는다(총구가 몸통만큼 흔들리지 않게)
    const steady = this.steady.fromArray(this.gait.steady);
    const palm = (hold, out) => out.set(hold[0] - restChest.x, hold[1] - restChest.y, hold[2] - restChest.z + swZ + 0.035 * kick).applyQuaternion(S).applyQuaternion(G).add(chest).sub(steady);
    const palmR = palm(HOLD_R, v1), palmL = palm(HOLD_L, v2);
    let gripR = 'grip', gripL = 'hold';
    // 손 틀(손가락이 앞): 오른손 손바닥 = 안쪽(-X), 왼손은 총몸을 받치게 조금 위로 돌린다
    const HR = q2.copy(G).multiply(S).multiply(qe(Math.PI / 2, 0, 0, q3));
    const HL = q4.copy(G).multiply(S).multiply(qe(Math.PI / 2, 0, -0.5, q3));
    // 재장전: 왼손이 허리 탄창 주머니로 갔다 오고, 총이 옆으로 기운다
    if (this.reloadT >= 0) {
      const t = this.reloadT, out = smooth(0.05, 0.3, t) * (1 - smooth(0.62, 0.9, t)), tilt = smooth(0, 0.15, t) * (1 - smooth(0.85, 1, t));
      v3.set(-0.12, 1.0, -0.12).sub(restChest).add(chest);
      palmL.lerp(v3, out);
      HR.multiply(qe(0, -0.5 * tilt, 0, q3));
      gripL = out > 0.5 ? 'fist' : 'hold';
    }
    // 던지기: 오른손을 머리 뒤로 젖혔다가 앞으로 뿌린다. 왼손은 앞을 가리킨다
    if (this.throwT >= 0) {
      const t = this.throwT, wind = smooth(0, 0.35, t) * (1 - smooth(0.35, 0.55, t)), rel = smooth(0.35, 0.55, t) * (1 - smooth(0.7, 1, t));
      v3.set(0.24, 1.66, 0.1).sub(restChest).add(chest);
      v4.set(0.16, 1.5, -0.42).sub(restChest).add(chest);
      palmR.lerp(v3, wind).lerp(v4, rel);
      v5.set(-0.02, 1.42, -0.4).sub(restChest).add(chest);
      palmL.lerp(v5, Math.max(wind, rel));
      HR.multiply(qe(-1.6 * wind + 0.4 * rel, 0, 0, q3));
      gripR = 'fist';
    }
    this.poseArm('R', palmR, HR, gripR, G, w, v6);
    this.poseArm('L', palmL, HL, gripL, G, w, v6);
  }

  /** 손바닥 목표·손 틀로 팔 한쪽을 IK로 놓는다 */
  poseArm(s, palm, H, shape, G, w, tmp) {
    const B = this.bones, L = this.tpl.limbs, A = this.tpl.align[s];
    const sign = s === 'R' ? 1 : -1;
    const shoulder = this.avPos(B['UpperArm' + s], this.v[7]);
    // 손바닥 → 손목: 손 틀에서 손가락 반대쪽으로, 손바닥 반대쪽으로 조금
    const wrist = this.v[8].set(sign * PALM_INSET, PALM_IN_HAND, 0).applyQuaternion(H).add(palm);
    const pole = this.v[9].set(sign * 0.4, -0.9, 0.15).applyQuaternion(G);
    const ik = solveTwoBone(shoulder.toArray(), wrist.toArray(), L.upperArm, L.foreArm, pole.toArray());
    this.setArm(s, ik.mid, ik.end, shoulder, H, shape, w, tmp);
  }

  /** 어깨·팔꿈치·손목 위치와 손 틀로 팔 뼈를 돌린다 */
  setArm(s, mid, end, shoulder, H, shape, w, tmp) {
    const B = this.bones, A = this.tpl.align[s];
    const u = this.v[10].set(mid[0], mid[1], mid[2]).sub(shoulder).normalize();
    const f = tmp.set(end[0] - mid[0], end[1] - mid[1], end[2] - mid[2]).normalize();
    const hinge = this.v[11].crossVectors(u, f);
    if (hinge.lengthSq() < 1e-6) hinge.set(1, 0, 0).applyQuaternion(H);
    const qa = this.q[6], qf = this.q[7], out = this.q[8];
    segQuat(u, hinge, qa);
    segQuat(f, hinge, qf);
    this.setAv(B['UpperArm' + s], this.restRot('UpperArm' + s, qa, A, out), w);
    this.setAv(B['LowerArm' + s], this.restRot('LowerArm' + s, qf, A, out), w);
    this.setAv(B['Wrist' + s], this.restRot('Wrist' + s, H, A, out), w);
    this.setFingers(s, H, shape, w);
  }

  /** 손가락 굽히기(손 틀 Z축 둘레, 손바닥 쪽으로) */
  setFingers(s, H, shape, w) {
    const B = this.bones, A = this.tpl.align[s];
    const sign = s === 'R' ? -1 : 1;
    const hs = HAND_SHAPES[shape] || HAND_SHAPES.fist;
    const R = this.q[9], c = this.q[10], out = this.q[8];
    for (let fi = 0; fi < FINGERS.length; fi++) {
      const name = FINGERS[fi], curl = CURL[hs[fi]];
      let acc = 0;
      for (let i = 1; i <= 3; i++) {
        acc += curl[i - 1];
        R.copy(H).multiply(qe(0, 0, sign * acc, c));
        this.setAv(B[name + i + s], this.restRot(name + i + s, R, A, out), w);
      }
    }
    // 엄지: 음수면 바깥으로 펴고(엄지 척·L), 양수면 조금 감는다
    const thumb = hs[4];
    R.copy(H).multiply(qe(0, 0, sign * thumb * 0.5, c));
    this.setAv(B['Thumb2' + s], this.restRot('Thumb2' + s, R, A, out), w);
  }

  /** 이모트 포즈(emoteanim, 리그 약속) → 온몸 뼈. 손이 머리·다른 손에 닿는 자세는 이 모델 몸에 맞게 손목 목표를 고쳐 IK로 놓는다 */
  poseEmote(w) {
    const code = this.emote || this.lastEmote;
    const p = this.pose = sampleEmote(code, this.emoteT, this.pose || undefined);
    if (!p) return;
    const B = this.bones, tpl = this.tpl, rest = tpl.rest;
    const [q0, q1, q2, q3, q4, q5] = this.q;
    const Mh = qe(p.rx, p.ry, p.rz, q0);
    const Mt = q1.copy(Mh).multiply(qe(p.torso[0], p.torso[1], p.torso[2], q5));
    const Mhd = q2.copy(Mt).multiply(qe(p.head[0], p.head[1], p.head[2], q5));
    const legs = {};
    for (const [s, k] of [[1, 'R'], [-1, 'L']]) {
      const l = sideRot(p['leg' + k], s);
      const Ml = Q().copy(Mh).multiply(qe(l[0], l[1], l[2], q5));
      const Mk = Q().copy(Ml).multiply(qe(-p['knee' + k], 0, 0, q5));
      legs[k] = { Ml, Mk };
    }
    // 발 붙이기: 이 모델 다리 길이로 발바닥 높이를 계산해 엉덩이를 올리고 내린다
    const body = this.v[0].copy(rest.get('Body').pos);
    body.x += p.x; body.z += p.z;
    const sole = {};
    let low = Infinity;
    for (const k of ['R', 'L']) {
      const A = tpl.align['leg' + k];
      const hip = V().copy(rest.get('UpperLeg' + k).pos).sub(rest.get('Body').pos).applyQuaternion(Mh).add(body);
      const knee = V().copy(rest.get('LowerLeg' + k).pos).sub(rest.get('UpperLeg' + k).pos).applyQuaternion(A).applyQuaternion(legs[k].Ml).add(hip);
      const foot = V().copy(rest.get('Foot' + k).pos).sub(rest.get('LowerLeg' + k).pos).applyQuaternion(A).applyQuaternion(legs[k].Mk).add(knee);
      sole[k] = foot;
      low = Math.min(low, foot.y);
    }
    const lift = rest.get('FootR').pos.y - low + p.air;
    body.y += lift;
    sole.R.y += lift; sole.L.y += lift;

    // 몸통·머리
    const slerp = (a, b, t) => q3.copy(a).slerp(b, t);
    const rootQ = this.avQ(B.Root, q4);
    this.setEmoteBone(B.Body, this.restRot('Body', Mh, null, q5), rootQ, w);
    const rootInv = q4.invert();
    const lp = this.v[1].copy(body).sub(this.avPos(B.Root, this.v[2])).applyQuaternion(rootInv).divideScalar(rest.get('Root').scale);
    B.Body.position.lerp(lp, w);
    B.Hips.position.lerp(rest.get('Hips').lpos, w);
    this.setAv(B.Hips, this.restRot('Hips', Mh, null, q5), w);
    this.setAv(B.Abdomen, this.restRot('Abdomen', slerp(Mh, Mt, 1 / 3), null, q5), w);
    this.setAv(B.Torso, this.restRot('Torso', slerp(Mh, Mt, 2 / 3), null, q5), w);
    this.setAv(B.Chest, this.restRot('Chest', Mt, null, q5), w);
    this.setAv(B.Neck, this.restRot('Neck', slerp(Mt, Mhd, 0.5), null, q5), w);
    this.setAv(B.Head, this.restRot('Head', Mhd, null, q5), w);
    this.setAv(B.ShoulderR, this.restRot('ShoulderR', Mt, null, q5), w);
    this.setAv(B.ShoulderL, this.restRot('ShoulderL', Mt, null, q5), w);

    // 다리·발
    for (const k of ['R', 'L']) {
      const A = tpl.align['leg' + k];
      this.setAv(B['UpperLeg' + k], this.restRot('UpperLeg' + k, legs[k].Ml, A, q5), w);
      this.setAv(B['LowerLeg' + k], this.restRot('LowerLeg' + k, legs[k].Mk, A, q5), w);
      const fb = B['Foot' + k];
      this.setAv(fb, this.restRot('Foot' + k, legs[k].Mk, null, q5), w);
      const fp = this.v[3].copy(sole[k]);
      this.space.localToWorld(fp);
      fb.parent.worldToLocal(fp);
      fb.position.lerp(fp, w);
    }
    this.model.updateMatrixWorld(true);

    // 팔: 각도를 그대로 옮긴 손목 위치에서 시작해, 리그에서 손이 머리·다른 손에 닿아 있으면 이 몸의 머리·두 손 가운데로 끌어온다
    const rig = fk(p);
    const head = this.v[4].fromArray(HEAD_CENTER).sub(rest.get('Head').pos).applyQuaternion(Mhd).add(this.avPos(B.Head, this.v[5]));
    const sR = this.avPos(B.UpperArmR, V()), sL = this.avPos(B.UpperArmL, V());
    const rigMid = [(rig.wristR[0] + rig.wristL[0]) / 2, (rig.wristR[1] + rig.wristL[1]) / 2, (rig.wristR[2] + rig.wristL[2]) / 2];
    const rigSh = [(rig.shoulderR[0] + rig.shoulderL[0]) / 2, (rig.shoulderR[1] + rig.shoulderL[1]) / 2, (rig.shoulderR[2] + rig.shoulderL[2]) / 2];
    const dHands = Math.hypot(rig.wristR[0] - rig.wristL[0], rig.wristR[1] - rig.wristL[1], rig.wristR[2] - rig.wristL[2]);
    const cHands = smooth(0.32, 0.14, dHands);
    const myMid = V().addVectors(sR, sL).multiplyScalar(0.5).add(V().set(rigMid[0] - rigSh[0], rigMid[1] - rigSh[1], rigMid[2] - rigSh[2]).multiplyScalar(0.72));
    for (const [s, k] of [[1, 'R'], [-1, 'L']]) {
      const A = tpl.align[k];
      const a = sideRot(p['arm' + k], s), h = sideRot(p['hand' + k], s);
      const Ma = Q().copy(Mt).multiply(qe(a[0], a[1], a[2], q5));
      const Mf = Q().copy(Ma).multiply(qe(p['fore' + k], 0, 0, q5));
      const Mw = Q().copy(Mf).multiply(qe(h[0], h[1], h[2], q5));
      const sh = k === 'R' ? sR : sL;
      const upperV = V().copy(rest.get('LowerArm' + k).pos).sub(rest.get('UpperArm' + k).pos).applyQuaternion(A);
      const foreV = V().copy(rest.get('Wrist' + k).pos).sub(rest.get('LowerArm' + k).pos).applyQuaternion(A);
      const elbow = V().copy(upperV).applyQuaternion(Ma).add(sh);
      const wrist = V().copy(foreV).applyQuaternion(Mf).add(elbow);
      const rw = rig['wrist' + k];
      const dHead = Math.hypot(rw[0] - rig.head[0], rw[1] - rig.head[1], rw[2] - rig.head[2]);
      const cHead = smooth(0.34, 0.2, dHead);
      if (cHead > 0.001 || cHands > 0.001) {
        const t = V().copy(wrist);
        if (cHands > 0.001) t.lerp(V().set(rw[0] - rigMid[0], rw[1] - rigMid[1], rw[2] - rigMid[2]).add(myMid), cHands);
        if (cHead > 0.001) t.lerp(V().set(rw[0] - rig.head[0], rw[1] - rig.head[1], rw[2] - rig.head[2]).add(head), cHead);
        const pole = V().subVectors(elbow, sh).addScaledVector(V().subVectors(wrist, sh).normalize(), -0.5);
        const ik = solveTwoBone(sh.toArray(), t.toArray(), tpl.limbs.upperArm, tpl.limbs.foreArm, pole.toArray());
        // 각도로 구한 마디 방향을 IK 방향으로 돌리는 최소 회전만 더한다(비틀림·손 모양은 그대로)
        const u0 = V().subVectors(elbow, sh).normalize(), f0 = V().subVectors(wrist, elbow).normalize();
        const u1 = V().fromArray(ik.mid).sub(sh).normalize(), f1 = V().fromArray(ik.end).sub(V().fromArray(ik.mid)).normalize();
        const handRel = Q().copy(Mf).invert().multiply(Mw);
        Ma.premultiply(Q().setFromUnitVectors(u0, u1));
        Mf.premultiply(Q().setFromUnitVectors(f0, f1));
        Mw.copy(Mf).multiply(handRel);
      }
      this.setAv(B['UpperArm' + k], this.restRot('UpperArm' + k, Ma, A, q5), w);
      this.setAv(B['LowerArm' + k], this.restRot('LowerArm' + k, Mf, A, q5), w);
      this.setAv(B['Wrist' + k], this.restRot('Wrist' + k, Mw, A, q5), w);
      this.setFingers(k, Mw, HAND_SHAPES[p['shape' + k]] ? p['shape' + k] : 'fist', w);
    }
    this.poseProp(code, w);
    this.flushFx();
  }

  /** 손바닥 가운데(손목과 손가락 뿌리 사이)의 아바타 공간 위치 */
  palmPos(s, out) {
    const a = this.avPos(this.bones['Wrist' + s], out), b = this.avPos(this.bones['Middle1' + s], this.v[9]);
    return a.lerp(b, 0.6);
  }

  /**
   * 이모트 소품(emoteanim의 prop)을 손에 맞춰 놓는다. 포즈는 소품 없이 만든 것이라 손 방향을 믿지 않고 두 손의 위치로 놓는다.
   *   flag: 깃대가 두 손바닥을 지난다(두 손이 떨어지면 깃대를 세우고 아래 끝을 땅에 둔다).
   *   binoculars: 두 손이 얼굴 앞에 모이면 눈앞에, 내리면 가슴에 건다.
   */
  poseProp(code, w) {
    const id = emoteProp(code);
    if (id !== this.propId || (this.propMesh && this.propTeam !== this.team)) {
      if (this.propMesh) this.propMesh.removeFromParent();
      this.propId = id; this.propTeam = this.team;
      this.propMesh = id ? new THREE.Mesh(propGeometry(id, this.team), this.tpl.material) : null;
      if (this.propMesh) { this.propMesh.castShadow = true; this.propMesh.frustumCulled = false; this.space.add(this.propMesh); this.propAxis.set(0, 1, 0); }
    }
    const m = this.propMesh;
    if (!m) return;
    m.visible = w > 0.5;
    this.model.updateMatrixWorld(true);
    const B = this.bones;
    const pr = this.palmPos('R', this.v[0]), pl = this.palmPos('L', this.v[1]);
    const k = Math.min(1, (this.lastDt || 0.016) * 14);
    if (id === 'flag') {
      const d = this.v[2].subVectors(pr, pl);
      const gap = d.length();
      const two = smooth(0.62, 0.42, gap) * smooth(0.05, 0.12, gap);   // 두 손이 깃대를 함께 쥐었나
      if (d.y < 0) d.negate();
      d.normalize().lerp(UP, 1 - two).normalize();
      this.propAxis.lerp(d, k).normalize();
      const low = pr.y < pl.y ? pr : pl, hold = two > 0.5 ? low : pl;      // 한 손만 쥘 때는 왼손이 깃대를 잡는다
      const planted = this.propAxis.y > 0.3 ? hold.y / this.propAxis.y : 0.6;
      const grip = 0.5 * two + Math.min(1.3, Math.max(0.3, planted)) * (1 - two);
      m.position.copy(hold).addScaledVector(this.propAxis, -grip);
      m.quaternion.setFromUnitVectors(UP, this.propAxis);
    } else {
      const head = this.avPos(B.Head, this.v[2]).add(this.v[3].set(0, 0.125, -0.03));
      const mid = this.v[4].addVectors(pr, pl).multiplyScalar(0.5);
      const up = smooth(0.34, 0.2, mid.distanceTo(head)) * smooth(0.3, 0.16, pr.distanceTo(pl));
      const hq = this.avQ(B.Head, this.q[0]).multiply(this.q[1].copy(this.tpl.rest.get('Head').q).invert());
      const cq = this.avQ(B.Chest, this.q[2]).multiply(this.q[1].copy(this.tpl.rest.get('Chest').q).invert());
      const eye = this.v[5].set(0, 0.012, -0.15).applyQuaternion(hq).add(head);
      const hang = this.v[6].set(0, -0.11, -0.16).applyQuaternion(cq).add(this.avPos(B.Chest, this.v[7]));
      this.propAxis.x += (up - this.propAxis.x) * k;                       // 소품마다 뜻이 다른 보간 값: 여기서는 눈앞(1)·가슴(0)
      const u = this.propAxis.x;
      m.position.copy(hang).lerp(eye, u);
      m.quaternion.copy(cq).multiply(this.q[1].setFromAxisAngle(this.v[8].set(1, 0, 0), -1.1)).slerp(hq, u);
    }
  }

  /** 이번 갱신에 지나간 이모트 효과 사건을 월드 위치와 함께 fxOut에 쌓는다. 그리는 쪽(engine/emote-fx.js를 든 avatars)이 가져가 비운다 */
  flushFx() {
    if (!this.fxPending.length) return;
    const B = this.bones, p = this.v[0];
    for (const e of this.fxPending) {
      if (e.at === 'handR') B.WristR.getWorldPosition(p);
      else if (e.at === 'handL') B.WristL.getWorldPosition(p);
      else if (e.at === 'hands') B.WristR.getWorldPosition(p).add(B.WristL.getWorldPosition(this.v[1])).multiplyScalar(0.5);
      else if (e.at === 'head') { B.Head.getWorldPosition(p); p.y += 0.3; }
      else this.root.getWorldPosition(p);
      if (this.fxOut.length < FX_QUEUE) this.fxOut.push({ kind: e.kind, n: e.n | 0, pos: [p.x, p.y, p.z], team: this.team });
    }
    this.fxPending.length = 0;
  }

  /** Root 바로 아래 뼈(Body)를 아바타 공간 회전으로(부모 회전을 이미 알 때) */
  setEmoteBone(bone, q, parentQ, w) {
    const local = this.q[11].copy(parentQ).invert().multiply(q);
    if (w >= 0.999) bone.quaternion.copy(local); else bone.quaternion.slerp(local, w);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    // 복제한 뼈대는 몸마다 따로라 뼈 텍스처(boneTexture)를 여기서 지운다. 지오메트리·재질은 템플릿과 함께 쓰므로 두고 간다
    if (this.propMesh) this.propMesh.removeFromParent();
    this.mesh.skeleton.dispose();
    this.root.removeFromParent();
  }
}
