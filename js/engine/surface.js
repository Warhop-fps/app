/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 재질의 표면 보정. 같은 텍스처가 바둑판처럼 되풀이되어 보이지 않게 넓은 얼룩을 섞고,
 *          벽 밑동의 때와 벽 위에서 흘러내린 빗물 자국을 셰이더에서 더한다. 그리기 호출과 겹쳐 그리기를 늘리지 않는다.
 */
/**
 * Warhop — 표면 보정 (engine/materials.js가 재질을 만들 때 한 번 부른다)
 *
 *   patchSurface(material, 'brick')   재질 셰이더에 보정을 끼운다(같은 재질에 두 번 부르면 한 번만 한다)
 *   setSurfaceLevel('full'|'off')     'off'면 보정을 뺀 옛 셰이더로 다시 컴파일한다(자동 품질이 한 단계라도 내려갔을 때, 저사양, ?dress=0)
 *   dressAttribute(count)             정점마다 [밑에서 높이(m), 꼭대기까지 깊이(m), 깃발]을 담는 aDress 배열
 *
 * 벽 밑동의 때와 빗물 자국은 도형마다 다르므로 정점 속성 aDress로 받는다(engine/dress.js가 채운다).
 * 속성이 없는 메시(파이프·소품)는 값이 0이라 넓은 얼룩만 받는다.
 *   aDress.x  도형 밑면에서 잰 높이(m)       aDress.y  도형 윗면까지 남은 깊이(m)
 *   aDress.z  깃발의 합: 1 = 바닥에 닿음(밑동의 때와 그늘), 2 = 위가 하늘로 열림(빗물 자국), 4 = 위가 덮임(처마 밑 그늘), 0 = 없음
 */
import * as THREE from 'three';

/** 재질마다: macro 넓은 얼룩의 세기, dirt 군데군데 때의 세기, base 밑동 때, streak 빗물 자국, tint 때의 빛깔(곱) */
const DEFAULT_LOOK = { macro: 0.13, dirt: 0.3, base: 0.5, streak: 0.4, tint: [0.66, 0.62, 0.56] };
const LOOK = {
  concrete:      { macro: 0.15, dirt: 0.38, base: 0.55, streak: 0.5, tint: [0.62, 0.59, 0.53] },
  asphalt:       { macro: 0.16, dirt: 0.3, base: 0.3, streak: 0.1, tint: [0.7, 0.68, 0.66] },
  stone:         { macro: 0.16, dirt: 0.36, base: 0.5, streak: 0.42, tint: [0.6, 0.6, 0.52] },
  brick:         { macro: 0.14, dirt: 0.34, base: 0.55, streak: 0.5, tint: [0.56, 0.52, 0.5] },
  plaster:       { macro: 0.1, dirt: 0.42, base: 0.62, streak: 0.62, tint: [0.66, 0.6, 0.5] },
  white:         { macro: 0.08, dirt: 0.34, base: 0.5, streak: 0.5, tint: [0.68, 0.64, 0.56] },
  tile:          { macro: 0.1, dirt: 0.26, base: 0.3, streak: 0.2, tint: [0.7, 0.7, 0.66] },
  sand:          { macro: 0.12, dirt: 0.2, base: 0.25, streak: 0, tint: [0.78, 0.72, 0.62] },
  sandstone:     { macro: 0.16, dirt: 0.34, base: 0.4, streak: 0.55, tint: [0.66, 0.54, 0.44] },
  grass:         { macro: 0.2, dirt: 0.3, base: 0, streak: 0, tint: [0.72, 0.7, 0.5] },
  moss:          { macro: 0.18, dirt: 0.25, base: 0, streak: 0, tint: [0.7, 0.72, 0.56] },
  wood:          { macro: 0.12, dirt: 0.3, base: 0.45, streak: 0.25, tint: [0.6, 0.55, 0.48] },
  wood_dark:     { macro: 0.1, dirt: 0.2, base: 0.3, streak: 0.15, tint: [0.7, 0.66, 0.6] },
  steel:         { macro: 0.1, dirt: 0.28, base: 0.4, streak: 0.5, tint: [0.7, 0.56, 0.44] },
  rust:          { macro: 0.14, dirt: 0.3, base: 0.4, streak: 0.3, tint: [0.62, 0.52, 0.46] },
  deck:          { macro: 0.14, dirt: 0.34, base: 0.35, streak: 0.2, tint: [0.66, 0.6, 0.5] },
  tank:          { macro: 0.07, dirt: 0.3, base: 0.5, streak: 0.6, tint: [0.72, 0.6, 0.46] },
  container_red: { macro: 0.1, dirt: 0.3, base: 0.45, streak: 0.5, tint: [0.62, 0.52, 0.46] },
  yellow:        { macro: 0.1, dirt: 0.34, base: 0.45, streak: 0.4, tint: [0.62, 0.56, 0.48] },
  metal_dark:    { macro: 0.1, dirt: 0.2, base: 0.3, streak: 0.3, tint: [0.72, 0.62, 0.52] },
  pipe:          { macro: 0.08, dirt: 0.2, base: 0, streak: 0, tint: [0.7, 0.6, 0.5] },
  bamboo:        { macro: 0.1, dirt: 0.15, base: 0.25, streak: 0.1, tint: [0.7, 0.68, 0.56] }
};
/** 보정하지 않는 재질: 비치는 것, 빛나는 것 */
const SKIP = new Set(['glass', 'water', 'neon_cyan', 'neon_pink', 'paper']);

const patched = new Set();
let level = 'full';
let noiseTex = null;
const shared = { uDrNoise: { value: null } };

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 이음매 없는 값 노이즈(여러 옥타브). cells가 한 변의 칸 수라 어느 쪽으로 이어 붙여도 이어진다 */
function tileNoise(S, rand, octaves, stretchY = 1) {
  const out = new Float32Array(S * S);
  let total = 0;
  for (const [cells, amp] of octaves) {
    const cx = cells, cy = Math.max(1, Math.round(cells / stretchY));
    const g = new Float32Array(cx * cy);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    total += amp;
    for (let y = 0; y < S; y++) {
      const fy = (y / S) * cy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cy) * cx, r1 = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < S; x++) {
        const fx = (x / S) * cx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % cx, c1 = (x0 + 1) % cx;
        const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx;
        const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
        out[y * S + x] += (a + (b - a) * sy) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** 대비를 넓힌다: 값 노이즈는 가운데로 몰리므로 0.5를 중심으로 늘린다 */
const spread = (v, k) => Math.max(0, Math.min(1, (v - 0.5) * k + 0.5));

/**
 * 보정용 노이즈 한 장(128², 채널마다 다른 무늬). 캔버스가 없는 곳(node)에서는 1×1 회색.
 *   r 넓은 얼룩 · g 다른 넓은 얼룩 · b 고운 알갱이 · a 세로로 길게 늘인 줄무늬(빗물 자국용)
 */
function getNoise() {
  if (noiseTex) return noiseTex;
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  const rand = mulberry(90210);
  const r = tileNoise(S, rand, [[3, 0.5], [7, 0.3], [16, 0.2]]);
  const g = tileNoise(S, rand, [[4, 0.45], [9, 0.35], [22, 0.2]]);
  const b = tileNoise(S, rand, [[24, 0.5], [48, 0.5]]);
  const a = tileNoise(S, rand, [[32, 0.6], [64, 0.4]], 16);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = spread(r[i], 2.4) * 255;
    data[i * 4 + 1] = spread(g[i], 2.4) * 255;
    data[i * 4 + 2] = spread(b[i], 2.2) * 255;
    data[i * 4 + 3] = spread(a[i], 2.6) * 255;
  }
  noiseTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.name = 'dress:noise';
  noiseTex.needsUpdate = true;
  shared.uDrNoise.value = noiseTex;
  return noiseTex;
}

const VERT_HEAD = `
#ifdef DRESS_SURFACE
attribute vec3 aDress;
varying vec3 vDrW;
varying vec3 vDrN;
varying vec3 vDrA;
#endif
`;
const VERT_BODY = `
#ifdef DRESS_SURFACE
  {
    mat4 drM = modelMatrix;
    #ifdef USE_INSTANCING
      drM = modelMatrix * instanceMatrix;
    #endif
    vDrW = (drM * vec4(transformed, 1.0)).xyz;
    vDrN = normalize(mat3(drM) * objectNormal);
    vDrA = aDress;
  }
#endif
`;
const FRAG_HEAD = `
#ifdef DRESS_SURFACE
uniform sampler2D uDrNoise;
uniform vec4 uDrAmt;
uniform vec3 uDrTint;
varying vec3 vDrW;
varying vec3 vDrN;
varying vec3 vDrA;
#endif
`;
// 텍스처 읽기는 두 번뿐이다. 벽은 (가로, 높이), 바닥은 (x, z)로 읽고, 둘째 읽기는 벽에서 세로로 길게 늘여 물때 줄무늬가 된다.
// 깃발은 보간하다 4.0이 3.9999로 흔들릴 수 있어 반올림한 뒤 푼다(안 그러면 점무늬가 생긴다).
// 셰이더 글 안의 주석은 영어로 적는다(문자열 안의 한글은 번역 검사에 걸린다): 세로 물때 → 밑동의 때와 그늘 → 꼭대기의 빗물 자국·처마 밑 그늘 순서다
const FRAG_BODY = `
#ifdef DRESS_SURFACE
  {
    vec3 drAn = abs(vDrN);
    float drFloor = step(0.5, drAn.y);
    float drWall = 1.0 - drFloor;
    vec2 drQ = drFloor > 0.5 ? vDrW.xz : (drAn.x > drAn.z ? vDrW.zy : vDrW.xy);
    vec4 drA = texture2D(uDrNoise, drQ * 0.047);
    vec4 drB = texture2D(uDrNoise, drFloor > 0.5 ? drQ * 0.0113 + 0.37 : vec2(drQ.x * 0.17, drQ.y * 0.013) + 0.37);
    float drMacro = drA.r * 0.55 + drB.g * 0.45;
    vec3 drCol = diffuseColor.rgb * (1.0 + uDrAmt.x * (drMacro * 2.0 - 1.0));
    float drDirt = smoothstep(0.5, 0.82, drB.r * 0.55 + drA.g * 0.45);
    drCol = mix(drCol, drCol * uDrTint, drDirt * uDrAmt.y);
    float drFlag = floor(vDrA.z + 0.5);
    float drHasBase = step(0.5, mod(drFlag, 2.0));
    float drHasTop = step(0.5, mod(floor(drFlag * 0.5), 2.0));
    float drHasEave = step(3.5, drFlag);
    // faint vertical water runs on every wall
    float drRun = smoothstep(0.4, 0.9, drB.a);
    drCol = mix(drCol, drCol * uDrTint, drWall * drRun * (0.25 + 0.5 * drA.g) * uDrAmt.w * 0.55);
    // base: splashed dirt plus shade rising from the floor
    float drBase = drHasBase * drWall * (1.0 - smoothstep(0.02, 0.25 + 0.85 * drA.g, vDrA.x));
    drCol = mix(drCol, drCol * uDrTint * 0.74, drBase * uDrAmt.z);
    drCol *= 1.0 - 0.2 * drHasBase * drWall * (1.0 - smoothstep(0.0, 1.5, vDrA.x));
    // top: rain streaks where open to the sky, shade under eaves where covered
    float drTop = drHasTop * drWall * (1.0 - smoothstep(0.0, 0.25 + 2.6 * drRun, vDrA.y)) * (0.35 + 0.65 * drRun);
    drCol = mix(drCol, drCol * uDrTint * 0.8, drTop * uDrAmt.w);
    drCol *= 1.0 - 0.3 * drHasEave * drWall * (1.0 - smoothstep(0.0, 0.9, vDrA.y));
    diffuseColor.rgb = drCol;
  }
#endif
`;

/**
 * 재질에 표면 보정을 끼운다. Lambert·Phong 재질만 받는다.
 * @param {THREE.Material} material
 * @param {string} name 재질 이름(consts.MATS)
 * @returns {THREE.Material} 받은 재질 그대로
 */
export function patchSurface(material, name) {
  if (!material || patched.has(material) || SKIP.has(name)) return material;
  if (!material.isMeshLambertMaterial && !material.isMeshPhongMaterial) return material;
  const look = LOOK[name] || DEFAULT_LOOK;
  const uniforms = {
    uDrNoise: shared.uDrNoise,
    uDrAmt: { value: new THREE.Vector4(look.macro, look.dirt, look.base, look.streak) },
    uDrTint: { value: new THREE.Vector3(look.tint[0], look.tint[1], look.tint[2]) }
  };
  material.defines = material.defines || {};
  if (level !== 'off') material.defines.DRESS_SURFACE = 1;
  material.onBeforeCompile = (shader) => {
    getNoise();
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>' + VERT_HEAD)
      .replace('#include <project_vertex>', '#include <project_vertex>' + VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>' + FRAG_HEAD)
      .replace('#include <map_fragment>', '#include <map_fragment>' + FRAG_BODY);
  };
  material.customProgramCacheKey = () => 'dress-surface-5';
  material.userData.extraTextures = [getNoise()];
  patched.add(material);
  return material;
}

/**
 * 보정 단계를 바꾼다. 재질 셰이더를 다시 컴파일하므로 잠깐 멈춰도 되는 때(품질 변경, 맵 불러오기 전)에만 부른다.
 * @param {'full'|'off'} next
 */
export function setSurfaceLevel(next) {
  const want = next === 'off' ? 'off' : 'full';
  if (want === level) return;
  level = want;
  for (const m of patched) {
    if (want === 'off') delete m.defines.DRESS_SURFACE; else m.defines.DRESS_SURFACE = 1;
    m.needsUpdate = true;
  }
}

export function surfaceLevel() { return level; }

/** aDress 속성 배열(정점마다 3칸, 모두 0) */
export function dressAttribute(count) { return new Float32Array(count * 3); }

export function disposeSurface() {
  if (noiseTex) { noiseTex.dispose(); noiseTex = null; shared.uDrNoise.value = null; }
  patched.clear();
}
