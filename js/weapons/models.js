/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형 파일(glb) 내려받기. Blender로 만든 모형이 있는 무기는 weapon-art-manifest.js에 있다.
 *          모형이 없거나 받기에 실패한 무기는 viewmodel.js가 지금까지처럼 코드 도형으로 그린다.
 *          1인칭 팔(장갑 낀 손 + 아래팔) 모형도 여기서 받는다. 팔은 무기마다가 아니라 한 번만 받고, 받지 못하면 코드 도형 팔을 그대로 쓴다.
 */

/*
 * 사용법
 *   import { WEAPON_MODELS, loadWeaponModel, weaponModelReady } from './models.js';
 *   loadWeaponModel('ar_std').then((scene) => ...)   // 한 번만 받는다. 실패하면 null로 끝난다(던지지 않음)
 *   weaponModelReady('ar_std')                        // 받아 둔 장면 | null
 *   weaponThumbUrl('ar_std')                          // 무기 그림 주소(상점 카드·무기 선택·마이페이지) | null (three.js를 부르지 않는다)
 *   loadArmsModel().then((scene) => ...)              // 팔 모형. 한 번만 받는다. 실패하면 null로 끝난다
 *   armsModelReady()                                  // 받아 둔 팔 장면 | null
 *
 * 파일 규칙(tools/models/weapons/README.md)
 *  - assets/models/weapons/<id>-<해시>.glb, 좌표는 viewmodel.js 빌더와 같은 모형 좌표(원점 = 손잡이 근처, -z = 총구).
 *  - 노드 이름: body(움직이지 않는 몸통), parts에 적은 부품(빌더의 parts 이름과 같다), 표시점 muzzle(총구)·sight(조준점)·hand_r·hand_l(손 자리, 선택).
 *  - 재질은 무기마다 하나(밑색·금속성/거칠기·법선·홈 그늘 텍스처). 유리·빛나는 점만 따로.
 *  - 이름이 fx_unlit_·fx_add_로 시작하는 재질은 viewmodel.js가 조명 없는 재질·가산 혼합 재질로 바꿔 그린다(번개의 심·빛 껍질).
 */
import { WEAPON_ART } from './weapon-art-manifest.js';
import { ARMS_ART } from './arms-art-manifest.js';

/** id → { file, thumb(상점 그림), parts: 빌더의 parts 중 glb 노드로 바꾸는 이름들, bytes, tris } | { thumb, shopOnly: true }(상점 그림만, 1인칭은 코드 도형. 지금은 그런 무기가 없다) */
export const WEAPON_MODELS = WEAPON_ART;

export const weaponModelUrl = (id) => new URL(`../../assets/models/weapons/${WEAPON_MODELS[id].file}`, import.meta.url).href;
/** 상점 카드·무기 선택·마이페이지에 넣는 옆모습 그림(투명 배경 WebP, 10 KB 안팎). 그림이 없는 무기는 null → 선 아이콘을 쓴다 */
export const weaponThumbUrl = (id) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(WEAPON_MODELS, id) && WEAPON_MODELS[id].thumb
  ? new URL(`../../assets/models/weapons/${WEAPON_MODELS[id].thumb}`, import.meta.url).href : null);

const ready = new Map();      // id → THREE.Object3D
const pending = new Map();    // id → Promise
const failed = new Set();
let loaderPromise = null;

function getLoader() {
  if (!loaderPromise) {
    loaderPromise = import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader());
  }
  return loaderPromise;
}

export function hasWeaponModel(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(WEAPON_MODELS, id) && !!WEAPON_MODELS[id].file && !failed.has(id);
}

export function weaponModelReady(id) {
  return ready.get(id) || null;
}

/** 모형을 한 번만 받는다. 성공하면 장면, 실패하면 null(코드 도형으로 그리면 된다) */
export function loadWeaponModel(id) {
  if (!hasWeaponModel(id)) return Promise.resolve(null);
  if (ready.has(id)) return Promise.resolve(ready.get(id));
  if (!pending.has(id)) {
    pending.set(id, getLoader()
      .then((loader) => loader.loadAsync(weaponModelUrl(id)))
      .then((gltf) => {
        const scene = gltf.scene;
        // 텍스처가 빠진 채 읽히면(예: 보안 정책이 막음) 흰 총이 된다 → 실패로 보고 코드 도형으로 그린다
        let baked = 0, broken = 0;
        scene.traverse((o) => {
          if (!o.isMesh || !o.material || !/_mat$/.test(o.material.name || '')) return;
          baked++;
          if (!o.material.map || !o.material.normalMap || !o.material.map.image) broken++;
        });
        if (!baked || broken) throw new Error(`텍스처가 없는 재질 ${broken}/${baked}`); // i18n-ok: 개발자용 기록
        if (!WEAPON_MODELS[id].parts.every((p) => scene.getObjectByName(p))) throw new Error('부품 노드가 빠졌어요'); // i18n-ok: 개발자용 기록
        scene.updateMatrixWorld(true);
        ready.set(id, scene);
        return scene;
      })
      .catch((err) => {
        failed.add(id);
        console.warn(`[weapons] ${id} 모형을 받지 못해 코드 도형으로 그립니다:`, (err && err.message) || err); // i18n-ok: 개발자용 기록
        return null;
      })
      .finally(() => pending.delete(id)));
  }
  return pending.get(id);
}

/**
 * 1인칭 팔 모형(tools/models/weapons/arms.py): { file, parts: ['hand', 'forearm'], band(팀 색 띠 노드), morph(손 모양 변형 이름), grip: [r0, r1], bytes, tris }.
 * 손(hand)은 잡는 반지름 r0 모양이고 변형 값 1이면 r1 모양이다. 좌표는 viewmodel.js makeArm의 손 좌표(감싸는 축 = z, 손등 = +x)와 아래팔 좌표(+z = 팔꿈치)다.
 */
export const ARMS_MODEL = ARMS_ART;
export const armsModelUrl = () => new URL(`../../assets/models/arms/${ARMS_MODEL.file}`, import.meta.url).href;

let armsScene = null;
let armsPending = null;
let armsFailed = false;

export function hasArmsModel() {
  return !!(ARMS_MODEL && ARMS_MODEL.file) && !armsFailed;
}

export function armsModelReady() {
  return armsScene;
}

/** 팔 모형을 한 번만 받는다(무기마다 받지 않는다). 성공하면 장면, 실패하면 null(코드 도형 팔을 그대로 그리면 된다) */
export function loadArmsModel() {
  if (!hasArmsModel()) return Promise.resolve(null);
  if (armsScene) return Promise.resolve(armsScene);
  if (!armsPending) {
    armsPending = getLoader()
      .then((loader) => loader.loadAsync(armsModelUrl()))
      .then((gltf) => {
        const scene = gltf.scene;
        for (const name of [...ARMS_MODEL.parts, ARMS_MODEL.band]) {
          const o = scene.getObjectByName(name);
          if (!o || !o.isMesh) throw new Error(`노드 ${name}이 빠졌어요`); // i18n-ok: 개발자용 기록
        }
        for (const name of ARMS_MODEL.parts) {
          const m = scene.getObjectByName(name).material;
          if (!m || !m.map || !m.normalMap || !m.map.image) throw new Error('텍스처가 없는 재질'); // i18n-ok: 개발자용 기록
        }
        const dict = scene.getObjectByName('hand').morphTargetDictionary;
        if (!dict || !(ARMS_MODEL.morph in dict)) throw new Error('손 모양 변형이 빠졌어요'); // i18n-ok: 개발자용 기록
        scene.updateMatrixWorld(true);
        armsScene = scene;
        return scene;
      })
      .catch((err) => {
        armsFailed = true;
        console.warn('[weapons] 팔 모형을 받지 못해 코드 도형으로 그립니다:', (err && err.message) || err); // i18n-ok: 개발자용 기록
        return null;
      })
      .finally(() => { armsPending = null; });
  }
  return armsPending;
}
