/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 모드의 블록 대원. 상자 모양 표(engine/operator-voxel-boxes.js)를 대원 뼈대에 붙는 지오메트리로 감싸고,
 *          OperatorBody.setVoxel에 넘기는 묶음(VOXEL_KIT)과 블록 얼굴에 맞춘 AI 안경 모양을 준다.
 */
/*
 *   voxelBindGeometry(tpl, id, team = 'neutral')   // 바인드 자세 지오메트리(기준 사진용, tools/paint/capture.mjs --voxel). 팀 칸은 중립 색
 *   voxelGeometry(tpl, id, team)                   // 게임용(SkinnedMesh). 대원 × 팀마다 한 번 만들어 둔다. 위치·법선·뼈 속성은 두 팀이 같이 쓴다
 *   voxelMaterialOf(tpl, id)                       // 블록 칸까지 덧칠한 대원(PAINTED와 VOXEL_PAINTED 둘 다)은 무늬의 블록 칸을 쓰는 재질
 *                                                  // (operatorMaterial(id, true)), 아니면 공용 재질(정점색)
 *   body.setVoxel(VOXEL_KIT) / body.setVoxel(null) // 블록 대원으로 바꾸기 · 되돌리기(뼈대·동작·히트박스는 그대로)
 *   voxelGlassesGeometry()                         // 블록 머리 앞에 맞춘 AI 안경(아바타 공간, 머리 소켓 기준)
 */
import * as THREE from 'three';
import { operatorMaterial } from './operator-model.js';
import { PAINTED, hasPaint } from './operator-paint.js';
import { TEAM_LOOK } from './operator-look.js';
import { voxelArrays, voxelTeamColors, voxelKeyOf, VOXEL_HEAD } from './operator-voxel-boxes.js';

/** 템플릿마다 캐시: 뼈 위치, 대원별 정점 배열·공용 속성, 대원 × 팀 지오메트리, 덧칠 재질 */
const caches = new WeakMap();
function cacheOf(tpl) {
  let c = caches.get(tpl);
  if (!c) {
    const joints = {};
    for (const [name, r] of tpl.rest) joints[name] = [r.pos.x, r.pos.y, r.pos.z];
    c = { joints, shapes: new Map(), geos: new Map(), mats: new Map() };
    caches.set(tpl, c);
  }
  return c;
}

/** 대원 모양(팀과 상관없는 부분): 정점 배열과 두 팀이 같이 쓰는 three 속성 */
function shapeOf(tpl, id) {
  const c = cacheOf(tpl), key = voxelKeyOf(id);
  let s = c.shapes.get(key);
  if (!s) {
    const a = voxelArrays(key, c.joints, tpl.boneIndex);
    s = {
      arrays: a,
      position: new THREE.BufferAttribute(a.position, 3), normal: new THREE.BufferAttribute(a.normal, 3),
      skinIndex: new THREE.BufferAttribute(a.skinIndex, 4), skinWeight: new THREE.BufferAttribute(a.skinWeight, 4),
      fx: new THREE.BufferAttribute(a.fx, 1), tm: new THREE.BufferAttribute(a.tm, 1), index: new THREE.BufferAttribute(a.index, 1)
    };
    c.shapes.set(key, s);
  }
  return s;
}

function assemble(s, colors) {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'skinIndex', 'skinWeight', 'fx', 'tm']) g.setAttribute(k, s[k]);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(s.index);
  g.userData.triangles = s.arrays.triangles;
  g.userData.voxel = true;
  return g;
}

/**
 * 바인드 자세 블록 대원(operator-model.js shapeOf와 같은 공간: 아바타 공간·발바닥 원점·정면 -Z·T자세).
 * 속성: position, normal, color, fx, tm, skinIndex, skinWeight + index. team = 'neutral'(기준 사진용 중립 색) | 'owner' | 'charterer'.
 * 부를 때마다 새 지오메트리(색 배열만 새로 만들고 나머지는 캐시를 같이 쓴다)라 다 쓰면 dispose해도 된다.
 */
export function voxelBindGeometry(tpl, id, team = 'neutral') {
  const s = shapeOf(tpl, id);
  const g = assemble(s, voxelTeamColors(s.arrays, team));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** 게임용 블록 대원 지오메트리(대원 × 팀 캐시). 화면 밖 판정 구는 대원 몸과 같다(쓰러져 누운 몸까지 덮는다) */
export function voxelGeometry(tpl, id, team) {
  const t = TEAM_LOOK[team] ? team : 'owner';
  const c = cacheOf(tpl), k = voxelKeyOf(id) + ':' + t;
  let g = c.geos.get(k);
  if (!g) {
    const s = shapeOf(tpl, id);
    g = assemble(s, voxelTeamColors(s.arrays, t));
    g.boundingSphere = tpl.cullSphere.clone();
    c.geos.set(k, g);
  }
  return g;
}

/**
 * 블록 칸(무늬의 아래 오른쪽, ATLAS.voxel)까지 덧칠해 구운 대원(tools/paint/bake.py --voxel). PAINTED에 들어 있어도 여기 없으면 정점색으로 그린다.
 * 실사 칸만 구운 무늬는 블록 칸이 빈 회색이라, 그대로 쓰면 블록 대원이 회색 한 덩어리가 된다(2026-12-02 의무병 무늬가 그렇다).
 */
export const VOXEL_PAINTED = new Set(['av_medic', 'av_trooper', 'av_scout', 'av_signal', 'av_sapper', 'av_ranger', 'av_night', 'av_heavy', 'av_marksman', 'av_pilot', 'av_specter', 'av_nova', 'av_baekho', 'av_gust', 'av_vector', 'av_titan', 'av_mech']);

/** 블록 대원 재질: 블록 칸까지 덧칠한 대원은 무늬의 블록 칸을 쓰는 재질(operatorMaterial(id, true), 대원마다 하나), 없으면 공용 재질 */
export function voxelMaterialOf(tpl, id) {
  const key = voxelKeyOf(id);
  if (!VOXEL_PAINTED.has(key) || !hasPaint(key)) return tpl.material;   // 받기가 꺼진 동안(품질 낮음)은 캐시하지 않고 공용 재질
  const c = cacheOf(tpl);
  let m = c.mats.get(key);
  if (!m) { m = operatorMaterial(key, true); c.mats.set(key, m); }
  return m;
}

/** OperatorBody.setVoxel에 넘기는 묶음 */
export const VOXEL_KIT = Object.freeze({ geometry: voxelGeometry, material: voxelMaterialOf });

let glassesGeo = null;
/** AI 안경(좀비 증강)을 블록 머리 앞면에 맞춘 모양. 머리 소켓은 아바타 공간 그대로라 좌표도 아바타 공간이다 */
export function voxelGlassesGeometry() {
  if (glassesGeo) return glassesGeo;
  const [cx, cy, cz] = VOXEL_HEAD.center, s = VOXEL_HEAD.size / 2;
  const fz = cz - s, y = cy + 0.005;
  const parts = [
    [0.11, 0.06, 0.02, -0.075, y, fz - 0.02, 0x35eaff], [0.11, 0.06, 0.02, 0.075, y, fz - 0.02, 0x35eaff],
    [0.04, 0.016, 0.02, 0, y + 0.01, fz - 0.02, 0x132a35],
    [0.02, 0.018, s * 2 + 0.04, -(s + 0.012), y + 0.01, cz, 0x132a35], [0.02, 0.018, s * 2 + 0.04, s + 0.012, y + 0.01, cz, 0x132a35]
  ];
  const geos = parts.map(([w, h, d, x, py, z, hex]) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x + cx, py, z);
    const n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(hex);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  });
  // 합치기(색·위치·법선만)
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  glassesGeo = new THREE.BufferGeometry();
  glassesGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  glassesGeo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  glassesGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return glassesGeo;
}
