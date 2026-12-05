/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 덧칠(실사 무늬). 대원을 T자세로 앞·뒤·양옆에서 찍은 기준 사진(dev/operator-paint.html)을 그림 도구가 덧칠하면,
 *          tools/paint/bake.py가 칸마다 잘라 한 장의 무늬(assets/models/operators/paint/<id>.webp)로 굽는다.
 *          게임은 바인드 자세 위치를 같은 카메라 범위로 그 무늬에 투영해 칠한다(UV 없이). 이 파일이 세 곳이 함께 쓰는 약속(칸·범위)과 셰이더 조각을 가진다.
 */
/**
 * 투영 약속
 * - 좌표: 대원 모양의 바인드 자세 위치(operator-model.js shapeOf의 position, 아바타 공간·발바닥 원점·정면 -Z).
 * - 칸 넷: front(정면, -Z 쪽 면), back(+Z 쪽 면), sideNX(-X 쪽 면), sidePX(+X 쪽 면). 칸마다 직교 카메라가 dir 방향을 보고, 화면 가로축이 right다.
 *   점 p의 칸 안 좌표 = ((p·right - u0) / (u1 - u0), (p.y - v0) / (v1 - v0)).
 * - 범위(VIEW_BOUNDS)는 모든 대원이 같다. 대원마다 기준 사진의 구도가 같아 덧칠·정렬이 쉽고 셰이더 상수가 하나다.
 * - 옆 칸은 |x| < ARM_X 안쪽만 쓴다. T자 팔이 옆에서 몸통을 가리기 때문이다(기준 사진도 팔을 잘라 찍는다). 팔은 앞·뒤 칸으로만 칠한다.
 * - 무늬 한 장(ATLAS 2048²): 위 절반 = 실사 대원(앞·뒤 1024², 옆 512×1024 둘), 아래 절반 오른쪽 = 블록 대원(좀비 모드)이 같은 배치를 반 크기로 쓴다.
 */
// three는 직접 들이지 않는다. 검사기·node 시험이 three 없이(npm ci 전) 이 약속(칸, 셰이더 조각, 목록)을 읽기 때문이다.
// 무늬 텍스처를 만들 three는 operator-model.js가 usePaintThree로 넘긴다
let THREE = null;
/** 무늬 텍스처를 만들 three 이름 공간을 받는다(operator-model.js가 불러올 때 한 번). 받기 전에는 paintTexture가 null이다 */
export function usePaintThree(ns) { THREE = ns || null; }

/** 기준 사진: 그림 도구 출력과 같은 16:9 크기. 바탕은 자홍(키 색), 오른쪽 아래 구석은 워터마크 자리라 비운다 */
export const PAINT_SHEET = Object.freeze({ width: 2752, height: 1536, key: 0xff00ff, armX: 0.25, gapPx: 64, padPx: 48, reserveRightPx: 180 });

/** 칸 이름 순서(기준 사진 왼쪽 → 오른쪽) */
export const VIEW_NAMES = Object.freeze(['front', 'back', 'sideNX', 'sidePX']);

/** 칸마다 카메라 방향·가로축(카메라가 dir을 보고 위가 +Y일 때 화면 오른쪽) */
export const paintViews = Object.freeze({
  front: Object.freeze({ dir: [0, 0, 1], right: [-1, 0, 0], side: false }),
  back: Object.freeze({ dir: [0, 0, -1], right: [1, 0, 0], side: false }),
  sideNX: Object.freeze({ dir: [1, 0, 0], right: [0, 0, 1], side: true }),
  sidePX: Object.freeze({ dir: [-1, 0, 0], right: [0, 0, -1], side: true })
});

/** 모든 대원 공통 범위(m). 가로는 칸의 right 축 값, 세로는 높이 */
export const VIEW_BOUNDS = Object.freeze({
  wide: Object.freeze([-0.88, 0.88]),   // 앞·뒤: T자 손끝까지
  side: Object.freeze([-0.38, 0.38]),   // 옆: 배낭·무전기까지(더 나간 안테나 끝은 가장자리 색을 받는다)
  height: Object.freeze([-0.02, 1.98])  // 발바닥 아래 조금 ~ 모자·헬멧 위(안테나 끝은 잘린다)
});

/** 무늬 한 장의 칸(px, 왼쪽 위 원점). 블록 대원은 같은 배치를 반 크기로 (1024, 1024)에서 시작한다 */
export const ATLAS = Object.freeze({
  size: 2048,
  cells: Object.freeze({ front: [0, 0, 1024, 1024], back: [1024, 0, 1024, 1024], sideNX: [0, 1024, 512, 1024], sidePX: [512, 1024, 512, 1024] }),
  voxel: Object.freeze({ origin: [1024, 1024], scale: 0.5 })
});

/**
 * 얼굴 덧칠(2026-12-05): 설정화로 구운 대원은 앞 칸의 머리 앞쪽이 설정화 얼굴이다(tools/paint/bake_concept.py face_pass).
 * 살(tx 1) 가운데 얼굴 앞쪽(가림)만 그 무늬를 쓰고, 옆·뒤 머리와 눈알은 몸 무늬 그대로다.
 * 무늬 색은 앞 칸 왼쪽 위 구석(refPx²)의 설정화 볼 살색으로 나눠 몸 살색(정점색)에 곱한다: 이음매에 색 차이가 없다.
 * 가림 = 앞을 보는 면 × 높이(턱 아래 ~ 이마 위) × 가운데에서 옆으로(볼 → 귀 쪽) 흐려짐. 눈썹 카드(tx 5)는 얼굴 덧칠이 있으면 그리지 않는다(설정화 눈썹을 쓴다)
 */
export const FACE_PAINT = Object.freeze({
  refPx: 64,                                    // 앞 칸 (0,0) 구석 = 볼 살색, (refPx,0) 옆 구석 = 머리카락(밀어 낸 머리) 색
  y: Object.freeze([1.44, 1.48, 1.70, 1.74]),   // 턱 아래 → 위, 이마 → 머리선
  x: Object.freeze([0.055, 0.088]),             // 볼 → 귀 쪽
  facing: Object.freeze([-0.15, 0.3]),          // 앞을 보는 정도(코 옆면도 앞에서 뜬다)
  hairline: Object.freeze([1.712, 1.575])       // 머리선 높이: 이마(z -0.17) → 뒤통수(z +0.03). 그 위 살은 머리카락 색(짧게 민 머리)
});

/** 칸 하나의 범위와 기준 사진 속 자리 */
function viewBox(name) {
  const v = paintViews[name];
  const [u0, u1] = v.side ? VIEW_BOUNDS.side : VIEW_BOUNDS.wide;
  const [v0, v1] = VIEW_BOUNDS.height;
  return { name, ...v, u0, u1, v0, v1 };
}

/**
 * 기준 사진의 배치: 네 칸을 한 줄로 놓고 같은 축척(px/m)을 쓴다.
 * 돌려줌: { width, height, scale, views: [{ name, dir, right, side, u0, u1, v0, v1, px: [x, y, w, h] }] } (px는 왼쪽 위 원점)
 */
export function sheetLayout() {
  const S = PAINT_SHEET;
  const boxes = VIEW_NAMES.map(viewBox);
  const totalW = boxes.reduce((s, b) => s + (b.u1 - b.u0), 0);
  const availW = S.width - S.padPx * 2 - S.gapPx * (boxes.length - 1) - S.reserveRightPx;
  const availH = S.height - S.padPx * 2;
  const scale = Math.min(availW / totalW, availH / (VIEW_BOUNDS.height[1] - VIEW_BOUNDS.height[0]));
  const h = Math.round((VIEW_BOUNDS.height[1] - VIEW_BOUNDS.height[0]) * scale);
  const y = Math.round((S.height - h) / 2);
  let x = S.padPx;
  const views = boxes.map((b) => {
    const w = Math.round((b.u1 - b.u0) * scale);
    const out = { ...b, px: [x, y, w, h] };
    x += w + S.gapPx;
    return out;
  });
  return { width: S.width, height: S.height, scale, armX: S.armX, key: S.key, views, atlas: ATLAS };
}

/* ---------------- 셰이더 ---------------- */

/**
 * 칸마다 무늬 좌표 변환 vec4: (가로 축 선택 x/z 부호, u0, 1/(u1-u0)) 대신 간단히 계산식에 상수로 넣는다.
 * 무늬 좌표(아래 왼쪽 원점, flipY 끔)로 바꿔 넣는다.
 */
function cellUv(name, voxel) {
  const [cx, cy, cw, ch] = ATLAS.cells[name];
  const s = voxel ? ATLAS.voxel.scale : 1, ox = voxel ? ATLAS.voxel.origin[0] : 0, oy = voxel ? ATLAS.voxel.origin[1] : 0;
  const A = ATLAS.size;
  // 칸의 왼쪽 위(px) → 무늬 좌표(0..1, 위 원점: flipY를 끄고 그림을 위에서부터 올린다)
  return [(ox + cx * s) / A, (oy + cy * s) / A, (cw * s) / A, (ch * s) / A];
}

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const vec4 = (a) => `vec4(${a.map(f).join(', ')})`;

/** 프래그먼트 셰이더 선언부: 무늬, 켜짐, 블록 모드, 투영 함수 */
export function paintFragDecl() {
  const [w0, w1] = VIEW_BOUNDS.wide, [s0, s1] = VIEW_BOUNDS.side, [h0, h1] = VIEW_BOUNDS.height;
  const lines = [
    'uniform sampler2D opPaint;',
    'uniform float opPaintOn;',
    'uniform float opVoxel;',
    'varying vec3 vBindN;',
    'varying float vTm;',
    // 칸 안 좌표(0..1, 아래 원점) → 무늬 좌표(위 원점)
    // 칸 밖 좌표(안테나 끝, 칸보다 큰 장비)는 칸 가장자리 색을 받는다. 옆 칸을 읽지 않게 반 텍셀보다 조금 안쪽에서 자른다
    'vec2 opCell(vec2 q, vec4 c) { q = clamp(q, vec2(0.004), vec2(0.996)); return vec2(c.x + q.x * c.z, c.y + (1.0 - q.y) * c.w); }',
    'vec3 opPaintColor(vec3 p, vec3 n) {',
    `  float qy = (p.y - ${f(h0)}) / ${f(h1 - h0)};`,
    `  vec2 qF = vec2((-p.x - ${f(w0)}) / ${f(w1 - w0)}, qy);`,
    `  vec2 qB = vec2((p.x - ${f(w0)}) / ${f(w1 - w0)}, qy);`,
    `  vec2 qN = vec2((p.z - ${f(s0)}) / ${f(s1 - s0)}, qy);`,
    `  vec2 qP = vec2((-p.z - ${f(s0)}) / ${f(s1 - s0)}, qy);`,
    '  vec3 an = normalize(n);',
    '  float arm = smoothstep(0.21, 0.25, abs(p.x));',
    '  float wF = pow(max(-an.z, 0.0), 2.0) + 0.02, wB = pow(max(an.z, 0.0), 2.0) + 0.02;',
    '  float wN = pow(max(-an.x, 0.0), 2.0) * (1.0 - arm), wP = pow(max(an.x, 0.0), 2.0) * (1.0 - arm);',
    // 팔 윗면·아랫면은 앞·뒤를 반씩
    '  float sum = wF + wB + wN + wP;',
    `  vec4 cF = opVoxel > 0.5 ? ${vec4(cellUv('front', true))} : ${vec4(cellUv('front', false))};`,
    `  vec4 cB = opVoxel > 0.5 ? ${vec4(cellUv('back', true))} : ${vec4(cellUv('back', false))};`,
    `  vec4 cN = opVoxel > 0.5 ? ${vec4(cellUv('sideNX', true))} : ${vec4(cellUv('sideNX', false))};`,
    `  vec4 cP = opVoxel > 0.5 ? ${vec4(cellUv('sidePX', true))} : ${vec4(cellUv('sidePX', false))};`,
    // 넷 다 읽고 가중치로만 섞는다(픽셀마다 갈리는 분기 안에서 밉맵 무늬를 읽으면 일부 GPU에서 경계가 반짝인다)
    '  vec3 c = texture2D(opPaint, opCell(qF, cF)).rgb * wF + texture2D(opPaint, opCell(qB, cB)).rgb * wB;',
    '  c += texture2D(opPaint, opCell(qN, cN)).rgb * wN + texture2D(opPaint, opCell(qP, cP)).rgb * wP;',
    '  return c / sum;',
    '}',
    // 얼굴 덧칠 가림(0..1)과 색(선형, 볼 살색으로 나눈 비)
    'float opFaceMask(vec3 p, vec3 n) {',
    '  vec3 an = normalize(n);',
    `  float fr = smoothstep(${f(FACE_PAINT.facing[0])}, ${f(FACE_PAINT.facing[1])}, -an.z);`,
    `  float fy = smoothstep(${f(FACE_PAINT.y[0])}, ${f(FACE_PAINT.y[1])}, p.y) * (1.0 - smoothstep(${f(FACE_PAINT.y[2])}, ${f(FACE_PAINT.y[3])}, p.y));`,
    // 턱 아래·목은 좁게(설정화 턱선 밖은 옷깃·바탕이다)
    '  float fk = mix(0.65, 1.0, smoothstep(1.48, 1.56, p.y));',
    `  float fx = 1.0 - smoothstep(${f(FACE_PAINT.x[0])} * fk, ${f(FACE_PAINT.x[1])} * fk, abs(p.x));`,
    '  return fr * fy * fx;',
    '}',
    'vec3 opFaceRatio(vec3 p) {',
    `  vec2 q = vec2((-p.x - ${f(w0)}) / ${f(w1 - w0)}, (p.y - ${f(h0)}) / ${f(h1 - h0)});`,
    `  vec3 c = pow(texture2D(opPaint, opCell(q, ${vec4(cellUv('front', false))})).rgb, vec3(2.2));`,
    `  vec3 r = pow(texture2D(opPaint, vec2(${f(FACE_PAINT.refPx / 2 / ATLAS.size)})).rgb, vec3(2.2));`,
    '  return c / max(r, vec3(0.02));',
    '}',
    // 머리선 위 살(맨머리·짧게 민 머리)의 가림: 귀 둘레는 뺀다
    'float opScalp(vec3 p) {',
    `  float hl = mix(${f(FACE_PAINT.hairline[0])}, ${f(FACE_PAINT.hairline[1])}, clamp((p.z + 0.17) / 0.2, 0.0, 1.0));`,
    '  float ear = smoothstep(0.068, 0.082, abs(p.x)) * (1.0 - smoothstep(1.665, 1.685, p.y));',
    '  return smoothstep(hl - 0.006, hl + 0.01, p.y) * (1.0 - ear);',
    '}',
    `vec3 opScalpColor() { return pow(texture2D(opPaint, vec2(${f(FACE_PAINT.refPx * 1.5 / ATLAS.size)}, ${f(FACE_PAINT.refPx / 2 / ATLAS.size)})).rgb, vec3(2.2)); }`
  ];
  return lines.join('\n');
}

/**
 * 색 단계에 넣을 조각. diffuseColor를 무늬 색으로 바꾼다(sRGB 무늬 → 선형).
 * 표시등(tm 3)과 발광(fx 3)은 정점색 그대로 둔다. 팀 표식(tm 1)은 팀 색에 무늬의 밝기만 얹고(천 주름이 보이게),
 * 전투복(tm 2)은 무늬에 팀 색을 조금 섞어 팀이 읽히게 한다.
 * 몸 무늬가 그리는 살·머리카락·눈(정점 속성 tx 1·3·4·5, operator-tex.js)은 덧칠하지 않는다: 덧칠은 옷과 장비만 맡는다.
 * 다만 얼굴 앞쪽 살·눈은 설정화 얼굴을 쓴다(FACE_PAINT).
 */
export const PAINT_FRAG_COLOR = [
  'float opTm = floor(vTm + 0.5);',
  'vec3 opP = vec3(0.5);',
  'if (opPaintOn > 0.5) opP = opPaintColor(vBind, vBindN);',   // 재질 단위(유니폼) 분기라 무늬 읽기가 안전하다
  'float opPTx = floor(vTx + 0.5);',
  'bool opPainted = opPaintOn > 0.5 && opTm != 3.0 && floor(vFx + 0.5) != 3.0 && (opPTx == 0.0 || opPTx == 2.0);',
  // 얼굴 앞쪽 살: 설정화 얼굴(볼 살색 비) × 몸 살색, 머리선 위는 설정화 머리카락 색. opVc = 무늬를 곱하기 전 정점색(operator-model.js)
  // 눈알(tx 4)은 몸 무늬 그대로다: 설정화 눈동자를 눈알에 뜨면 흰자가 아래로 드러나 위를 보는 눈이 된다
  'if (opPaintOn > 0.5 && opVoxel < 0.5 && opPTx == 1.0) {',
  '  diffuseColor.rgb = mix(diffuseColor.rgb, opScalpColor() * (0.75 + 0.5 * opNoise(vBind * 700.0)), opScalp(vBind) * 0.92);',
  '  diffuseColor.rgb = mix(diffuseColor.rgb, opFaceRatio(vBind) * opVc, opFaceMask(vBind, vBindN));',
  '}',
  'if (opPainted) {',
  '  opP = pow(opP, vec3(2.2));',
  '  float opL = dot(opP, vec3(0.299, 0.587, 0.114));',
  '  if (opTm == 1.0) opP = diffuseColor.rgb * clamp(0.45 + 2.6 * opL, 0.45, 1.25);',
  '  else if (opTm == 2.0) opP = mix(opP, diffuseColor.rgb * (0.35 + 2.2 * opL), 0.16);',
  '  diffuseColor.rgb = opP;',
  '}'
].join('\n');

/* ---------------- 무늬 불러오기 ---------------- */

/**
 * 덧칠 무늬가 있는 대원 id. 2026-12-05부터 대원 설정화(앞·뒤 한 장)를 tools/paint/bake_concept.py로 굽는다.
 * 없는 대원은 정점색과 몸 무늬(옷 결)로 그린다
 */
export const PAINTED = new Set(['av_trooper', 'av_scout', 'av_sapper', 'av_signal', 'av_ranger', 'av_night', 'av_heavy', 'av_medic', 'av_marksman', 'av_pilot', 'av_specter', 'av_mech', 'av_nova', 'av_gust', 'av_idol_f']);

/**
 * 옛 모양으로 구운 무늬. 파일은 무늬 폴더에 남아 있지만 게임은 쓰지 않는다(정점색으로 그린다).
 * 2026-12-04 대원 17명을 맨얼굴(헬멧·모자·가면 없음)로 다시 만들어, 헬멧·후드·가면 모양으로 찍고 구운 무늬가 실루엣과 맞지 않는다.
 * 새 모양으로 다시 찍고 구우면(같은 이름으로 덮고 PAINT_REV를 올린다) 그 id를 여기서 빼고 PAINTED에 넣는다.
 * 검사기(tools/check-operator-paint.mjs)는 이 목록의 파일을 '목록에 없는 파일'로 보지 않고, 두 목록에 함께 든 id는 실패로 본다.
 */
export const PAINT_STALE = new Set(['av_baekho', 'av_vector', 'av_titan']);

/**
 * 무늬 판(版). 이미 배포한 대원의 무늬를 다시 구워 같은 이름으로 덮을 때 1 올린다.
 * 모델 자산은 1년 immutable 캐시(_headers /assets/models/*)라 주소가 같으면 옛 그림이 남는다. 주소 끝 ?r=가 바뀌면 새로 받는다
 */
export const PAINT_REV = 6;

/** 무늬 파일 주소 */
export function paintUrl(id) {
  return new URL(`../../assets/models/operators/paint/${id}.webp?r=${PAINT_REV}`, import.meta.url).href;
}

const cache = new Map();
/** 새 무늬를 받아도 되는지. 품질 '낮음'이면 끈다(setPaintEnabled). 이미 받은 무늬는 그대로 쓴다 */
let enabled = true;

/** 새 무늬 받기를 켜고 끈다(낮은 품질이면 끈다). 끄면 아직 받지 않은 대원은 정점색으로 그린다 */
export function setPaintEnabled(on) {
  const was = enabled;
  enabled = !!on;
  if (enabled && !was) for (const fn of enableListeners) { try { fn(); } catch (err) { /* 듣는 쪽 오류가 다른 갱신을 막지 않게 */ } }
}
const enableListeners = new Set();
/** 받기가 꺼졌다 다시 켜질 때(품질 낮음 → 그 위) 부른다. 이미 있는 몸과 초상을 다시 칠하는 데 쓴다. 돌려주는 함수로 끊는다 */
export function onPaintEnabled(fn) { enableListeners.add(fn); return () => enableListeners.delete(fn); }

/** 무늬 한 변의 최대 픽셀. 2048이면 원본 그대로, 1024면 받은 뒤 반으로 줄여 올린다(GPU 메모리 약 22 MB → 5.5 MB). 이미 받은 무늬는 그대로 */
let maxSize = 2048;
export function setPaintMaxSize(px) { maxSize = px >= 2048 ? 2048 : 1024; }
export function paintEnabled() { return enabled; }

/**
 * 대원 무늬 상태: 'none'(목록에 없거나 꺼져 있어 받지 않음) | 'idle'(아직 부르지 않음) | 'loading' | 'ready' | 'failed'(받지 못함 → 정점색)
 */
export function paintState(id) {
  const e = cache.get(id);
  if (e) return e.loaded ? 'ready' : e.failed ? 'failed' : 'loading';
  return PAINTED.has(id) && enabled ? 'idle' : 'none';
}

/** 이 대원을 무늬로 칠할 수 있는가(목록에 있고, 받기가 켜져 있거나 이미 받았고, 받다 실패하지 않았다) */
export function hasPaint(id) {
  const s = paintState(id);
  return s === 'idle' || s === 'loading' || s === 'ready';
}

/**
 * 대원 무늬(THREE.Texture)를 한 번만 받는다. 없는 대원(또는 받기가 꺼져 있고 아직 받지 않은 대원)은 null.
 * 받는 동안에도 텍스처를 돌려주고, 다 받으면 onLoad를 부른다. 받지 못하면 onLoad를 부르지 않고 조용히 정점색으로 남는다(오류를 던지지 않는다).
 * flipY를 꺼서 무늬 좌표가 그림의 위 원점 그대로다(opCell과 맞춘다).
 */
export function paintTexture(id, onLoad) {
  if (!PAINTED.has(id)) return null;
  let e = cache.get(id);
  if (!e) {
    if (!enabled || !THREE) return null;
    const tex = new THREE.Texture();
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    e = { tex, loaded: false, failed: false, waiters: [] };
    cache.set(id, e);
    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        tex.image = shrink(img); tex.needsUpdate = true; e.loaded = true;
        for (const w of e.waiters.splice(0)) {
          try { w(tex); } catch (err) { /* 듣는 쪽 오류가 다른 재질·초상의 갱신을 막지 않게 한다 */ }
        }
      };
      img.onerror = () => { e.failed = true; e.waiters.length = 0; };
      img.src = paintUrl(id);
    }
  }
  if (onLoad && !e.failed) { if (e.loaded) onLoad(e.tex); else e.waiters.push(onLoad); }
  return e.tex;
}

/** maxSize보다 크면 캔버스로 줄인다(한 번, 받을 때만). 줄일 수 없으면 원본 */
function shrink(img) {
  const w = img.naturalWidth || img.width;
  if (!(w > maxSize) || typeof document === 'undefined') return img;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = maxSize;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, maxSize, maxSize);
    return c;
  } catch (err) { return img; }
}

/** 블록 대원(좀비 모드)용으로 같은 무늬를 받는다(아래 오른쪽 칸을 쓴다). 반환값은 paintTexture와 같다 */
export const voxelTexture = paintTexture;
