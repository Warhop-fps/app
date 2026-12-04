/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 몸 무늬 세 장(살·옷·머리카락, assets/models/operators/tex/*.webp)을 한 번만 받아 모든 대원·팀이 같이 쓴다.
 *          무늬가 오기 전(또는 받지 못하면) 대원은 정점색으로 그려지고, 머리카락·눈썹·속눈썹 카드는 그리지 않는다(operator-model.js 셰이더).
 */
/**
 * 무늬 약속(tools/models/operators/build_textures.py가 만든다. UV 원점은 왼쪽 위라 flipY를 끈다):
 *   skin  — sRGB 색. 셰이더가 직접 선형으로 푼다. 대원 살색 ÷ SKIN_REF를 곱한다
 *   cloth — RGB = 접선 공간 법선, A = 밝기 결(평균 0.5)
 *   hair  — 머리카락·눈썹·속눈썹: RGB = 밝기 결, A = 가림. 눈: sRGB 색
 * three는 직접 들이지 않는다(operator-paint.js와 같은 까닭). operator-model.js가 useOperatorTexThree로 넘긴다.
 */
let THREE = null;
export function useOperatorTexThree(ns) { THREE = ns || null; }

/** 무늬 이름(파일 이름) */
export const OPERATOR_TEX_NAMES = Object.freeze(['skin', 'cloth', 'hair']);
/** 살 무늬의 평균색(sRGB 0..1). build_textures.py SKIN_REF와 같아야 한다 */
export const SKIN_REF = Object.freeze([0.79, 0.62, 0.53]);
/**
 * 무늬 판(版). 이미 배포한 무늬를 다시 만들어 같은 이름으로 덮으면 1 올린다(모델 자산은 1년 immutable 캐시라 주소가 바뀌어야 새로 받는다)
 */
export const OPERATOR_TEX_REV = 2;

export function operatorTexUrl(name) {
  return new URL(`../../assets/models/operators/tex/${name}.webp?r=${OPERATOR_TEX_REV}`, import.meta.url).href;
}

/** 무늬 한 변의 최대 픽셀(낮은 품질·휴대폰은 1024로 줄여 올린다. GPU 메모리 장당 약 22 MB → 5.5 MB) */
let maxSize = 2048;
export function setOperatorTexMaxSize(px) { maxSize = px >= 2048 ? 2048 : 1024; }

const state = { tex: null, loaded: 0, failed: false, waiters: new Set() };

/** 세 장이 모두 왔는가 */
export function operatorTexReady() { return state.loaded === OPERATOR_TEX_NAMES.length; }

/** 다 받으면 부를 함수를 건다(이미 다 받았으면 바로 부른다). 돌려주는 함수로 끊는다 */
export function onOperatorTex(fn) {
  if (operatorTexReady()) { try { fn(); } catch (err) { /* 듣는 쪽 오류가 다른 갱신을 막지 않게 */ } return () => {}; }
  state.waiters.add(fn);
  return () => state.waiters.delete(fn);
}

/**
 * 무늬 세 장 { skin, cloth, hair }(THREE.Texture)을 한 번만 받기 시작해 돌려준다. three를 받기 전이면 null.
 * 받는 동안에도 텍스처 객체를 돌려준다(셰이더는 opTexOn이 1이 된 뒤에만 읽는다)
 */
export function operatorTextures() {
  if (state.tex) return state.tex;
  if (!THREE) return null;
  const tex = {};
  for (const name of OPERATOR_TEX_NAMES) {
    const t = new THREE.Texture();
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;   // 살·눈은 셰이더가 직접 선형으로 푼다(한 장에 색과 결이 섞여 있다)
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    tex[name] = t;
    if (typeof Image === 'undefined') continue;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      t.image = shrink(img); t.needsUpdate = true;
      state.loaded++;
      if (operatorTexReady()) {
        for (const fn of [...state.waiters]) { try { fn(); } catch (err) { /* 듣는 쪽 오류가 다른 갱신을 막지 않게 */ } }
        state.waiters.clear();
      }
    };
    img.onerror = () => { state.failed = true; };
    img.src = operatorTexUrl(name);
  }
  state.tex = tex;
  return tex;
}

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

/**
 * GLB 부품 색 칸 → 무늬 종류(정점 속성 tx). 0 = 무늬 없음(정점색), 1 = 살, 2 = 옷(결·법선), 3 = 머리카락·속눈썹(결·가림), 4 = 눈(색), 5 = 눈썹(3과 같은 무늬, 얼굴을 덧칠한 대원은 그리지 않는다)
 */
export const SLOT_TX = Object.freeze({ skin: 1, hand: 1, uniform: 2, boot: 2, glove: 2, hairmesh: 3, brow: 5, lash: 3, eye: 4 });
