/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 데이터 → three.js 메시. 충돌은 maps/collision.js에 맡기고 여기서는 그리기만 한다.
 *          solids를 재질별로 합치고 바닥·바깥 경치·장식·발판·포털·움직이는 지형을 만든다.
 */
/**
 * Warhop — 맵 빌더
 *
 *   const map = buildMap(data, scene);
 *   map.colliders / map.world (physics) / map.spawns / map.bounds / map.theme
 *   map.pads / map.portals / map.secrets / map.props (맵 데이터 그대로, 없으면 빈 배열) · map.world.triggers (판정 표)
 *   map.getGroundY(x, z[, fromY]) / map.raycastWorld(o, d, max) / map.traceShot(o, d, max, targets)
 *   map.update(dt, t, alpha)  // 장식·발판·포털 애니메이션, 움직이는 지형 메시 자리(alpha = 틱 사이 보간 비율)
 *   map.movers / map.tickMovers(dt) / map.setMoverClock(fn)  // 움직이는 지형(engine/movers.js). tickMovers는 틱마다 몸보다 먼저 부른다
 *   map.setMoverBodies(fn)    // 문이 볼 사람들(살아 있는 사람의 발 위치 목록을 돌려주는 함수). 문이 없는 맵에서는 부르지 않는다
 *   map.breakables / map.setBroken(numbers) / map.breakableIndexOf(collider)  // 부술 수 있는 물건(solids의 breakable, 좀비 모드 자판기)
 *   map.setTrain(state, since?)   // 열차 충돌체(solids의 train)를 좀비 모드 열차 단계(since = 그 단계에 들어간 뒤 ms, 떠나는 열차의 객실 자리)에 맞춘다(그림은 game/horde/view.js)
 *   map.setCracks(list)       // 금 간 유리(breakable, mat 'glass') [[번호, 단계 1~3]]대로 금 무늬를 보인다(스냅샷마다 부른다)
 *   map.dispose()
 *
 * 렌더: solids는 재질별로 한 메시에 합친다(드로우콜 ≈ 재질 수). 바닥(y=0)은 플레이 영역을 덮는 슬래브로 만들고,
 *       윗면이 y≤0.05인 '바닥 높이/가라앉은' box(물 웅덩이·구덩이)는 그 자리를 바닥에서 도려낸다.
 * 충돌: solids + 바닥 슬래브 + 보이지 않는 외곽 벽(noRay — 총알은 통과, 사람·수류탄은 막음). maps/collision.js 참고.
 *
 * theme 확장(선택): ground: 바닥 mat 이름(기본 'asphalt', 'none'이면 바닥 없음) · waterLevel: 바다 높이(기본 -0.8)
 *                  sunIntensity: 태양 세기 배율
 */
import * as THREE from 'three';
import { getGroundY as physGroundY, findFloor, raycastWorld, traceShot, sphereSweep, lineOfSight, disableCollider, enableCollider } from '../engine/physics.js';
import { GeoBatch } from '../engine/geom.js';
import { getMaterial, getGroundMaterial, matScale, hasMat, setWaterColor, animateMaterials } from '../engine/materials.js';
import { buildDecor, buildTriggerVisuals } from '../engine/decor.js';
import { buildCollision, normalizeTheme, validateMap, breakableList, vehicleKind, trainSolids, setTrainSolids, hordeTrain } from './collision.js';
import { stepMovers } from '../engine/movers.js';
import { createDress } from '../engine/dress.js';
import { setSurfaceLevel } from '../engine/surface.js';
import { dressFor } from './dress/index.js';
import { CRACK_TILE, crackTextures } from '../engine/cracks.js';

export { normalizeTheme, validateMap };

const NO_SHADOW_MATS = new Set(['glass', 'water', 'neon_cyan', 'neon_pink']);
const listOf = (v) => (Array.isArray(v) ? v : []);
const BORDER_H = 14;     // 맵 끝 표시 벽 높이(m)
const BORDER_TILE = 2;   // 빗금 무늬 한 칸(m)

/** 맵 끝 표시 무늬: 투명 바탕에 대각선 빗금. 캔버스가 없는 곳(node 도구)에서는 null(단색 반투명) */
function borderTexture() {
  if (typeof document === 'undefined') return null;
  const n = 64, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.clearRect(0, 0, n, n);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 9;
  // 칸 경계에서 이어지게 같은 기울기 선 셋(왼쪽 아래 → 오른쪽 위)
  for (const o of [-n, 0, n]) { g.beginPath(); g.moveTo(o, n); g.lineTo(o + n, 0); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * @param {object} data 맵 데이터 (ARCHITECTURE 4절 + DESIGN 5절 형식)
 * @param {THREE.Scene|THREE.Object3D} scene 추가할 부모
 * @param {{ onWarn?: (msg:string)=>void, dress?: boolean, low?: boolean, lite?: boolean }} [opts] dress:false면 꾸밈(engine/dress.js)을 뺀 옛 모습, low면 저사양(꾸밈을 줄이고 표면 보정을 끈다), lite면 표면 보정만 끈다(중간 품질)
 */
export function buildMap(data, scene, opts = {}) {
  const check = validateMap(data);
  if (!check.ok) throw new Error('invalid map: ' + check.errors.join('; '));
  const warnings = check.warnings.slice();
  const warn = (m) => { warnings.push(m); if (opts.onWarn) opts.onWarn(m); };
  const id = String(data.id || 'map');
  const solids = data.solids || [];

  // --- 충돌 ---
  const col = buildCollision(data);
  const { world, theme, bounds, holes, waterCols, seaLevel, spawns } = col;

  // --- 렌더: 재질별 배치 ---
  const group = new THREE.Group();
  group.name = 'map:' + id;
  const batches = new Map();
  const batch = (mat) => {
    if (!hasMat(mat)) mat = 'concrete';
    let b = batches.get(mat);
    if (!b) { b = new GeoBatch(); b.scale = matScale(mat); batches.set(mat, b); }
    return b;
  };
  // 꾸밈(보기만 하는 것): 그늘·데칼·소품·먼 경치. 분위기 색도 여기서 고친다. 충돌에는 손대지 않는다
  const dress = createDress(opts.dress === false ? null : dressFor(data), col, { id, group, batch, decor: data.decor, low: !!opts.low, warn });
  dress.theme(theme);
  setSurfaceLevel(dress.on && !opts.low && !opts.lite ? 'full' : 'off');
  // 부술 수 있는 물건(breakable)은 합치지 않고 물건마다 따로 그린다(부서지면 그 물건만 감춘다)
  const bkBatches = new Map();   // 이름 → Map(재질 → GeoBatch)
  for (const c of col.solidColliders) {
    if (c.mat === 'invisible' || c.train) continue;   // clip 막이는 그리지 않는다. 열차 객실은 좀비 화면(horde/view.js)이 열차와 함께 그린다
    if (c.breakable) {
      let m = bkBatches.get(c.breakable);
      if (!m) { m = new Map(); bkBatches.set(c.breakable, m); }
      const mat = hasMat(c.mat) ? c.mat : 'concrete';
      let b = m.get(mat);
      if (!b) { b = new GeoBatch(); b.scale = matScale(mat); m.set(mat, b); }
      if (c.kind === 'box') b.addBox(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, b.scale, { skipBottom: c.minY <= 0.001 });
      else if (c.kind === 'ramp') b.addRamp(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, c.dir, b.scale, { skipBottom: c.minY <= 0.001 });
      else b.addCylinder(c.x, c.minY, c.z, c.r, c.maxY - c.minY, b.scale, { skipBottom: c.minY <= 0.001 });
      continue;
    }
    const b = batch(c.mat);
    const v0 = b.vcount;
    const skipBottom = c.minY <= 0.001;
    const skin = c.kind === 'box' ? dress.skin(c.mat) : null;   // 벽면에만 입히는 꾸밈 재질(윗면은 그대로)
    if (skin) {
      const sb = batch(skin), s0 = sb.vcount;
      sb.addBox(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, sb.scale, { skipTop: true, skipBottom: true });
      dress.tag(sb, s0, c);
      b.addBox(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, b.scale, { skipBottom, skip: { px: 1, nx: 1, pz: 1, nz: 1 } });
    } else if (c.kind === 'box') b.addBox(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, b.scale, { skipBottom });
    else if (c.kind === 'ramp') b.addRamp(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ, c.dir, b.scale, { skipBottom });
    else b.addCylinder(c.x, c.minY, c.z, c.r, c.maxY - c.minY, b.scale, { skipBottom });
    dress.tag(b, v0, c);
  }

  // --- 바닥 슬래브 (플레이 영역 − 구멍) ---
  const disposables = [];
  if (theme.ground !== 'none') {
    const gb = new GeoBatch();
    const gs = matScale(theme.ground);
    for (const r of col.groundRects) gb.addBox(r.minX, -col.groundDepth, r.minZ, r.maxX, 0, r.maxZ, gs, { skipBottom: true });
    if (!gb.empty) {
      const geo = gb.build();
      const mesh = new THREE.Mesh(geo, getGroundMaterial(theme.ground));
      mesh.receiveShadow = true;
      mesh.name = 'ground';
      group.add(mesh);
      disposables.push(geo);
    }
  }

  // --- 바깥 경치: 바다 또는 연장 지면 (충돌 없음) ---
  {
    const FAR = 1200;
    if (theme.water) {
      setWaterColor(theme.water);
      const geo = new THREE.PlaneGeometry(FAR * 2, FAR * 2);
      geo.rotateX(-Math.PI / 2);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (FAR * 2) / matScale('water'), uv.getY(i) * (FAR * 2) / matScale('water'));
      const sea = new THREE.Mesh(geo, getMaterial('water'));
      sea.position.y = seaLevel;
      sea.receiveShadow = true;
      sea.name = 'sea';
      group.add(sea);
      disposables.push(geo);
    } else if (theme.ground !== 'none') {
      // 플레이 영역 둘레 4장(구멍 아래가 비치지 않게 가운데는 비움)
      const ob = new GeoBatch();
      const s = matScale(theme.ground), y = -0.04;
      const q = (x0, z0, x1, z1) => ob.quad([x0, y, z1, x0, -z1], [x1, y, z1, x1, -z1], [x1, y, z0, x1, -z0], [x0, y, z0, x0, -z0], [0, 1, 0], s);
      q(-FAR, -FAR, FAR, bounds.minZ); q(-FAR, bounds.maxZ, FAR, FAR);
      q(-FAR, bounds.minZ, bounds.minX, bounds.maxZ); q(bounds.maxX, bounds.minZ, FAR, bounds.maxZ);
      const geo = ob.build();
      const mesh = new THREE.Mesh(geo, getGroundMaterial(theme.ground));
      mesh.receiveShadow = true;
      mesh.name = 'outskirts';
      group.add(mesh);
      disposables.push(geo);
    }
  }

  // --- 맵 끝 표시: 플레이 영역 둘레에 대각선 빗금이 그려진 반투명 벽(충돌은 collision.js의 보이지 않는 외곽 벽) ---
  // 맵 안에서 막힌 문간(data.curtains: [{ x0, z0, x1, z1, y0, y1 }] 세로 판, x0 = x1 또는 z0 = z1)도 같은 빗금 장막으로 그린다.
  // 장막은 맵 끝 표시와 달리 멀리서도 보인다(가까이 갔을 때만 보이는 fadeBorder를 걸지 않는다). 막는 충돌체(clip)는 맵이 solids에 따로 둔다.
  // 열차 굴 입구 장막(막이가 solids의 train: 'curtain')은 따로 한 메시씩 그려 그 막이가 꺼진 동안 감춘다(setTrain)
  const trainCurtains = [];   // [{ mesh, col }] 열차 굴 입구 장막 그림과 그 막이
  {
    const H = BORDER_H, s = BORDER_TILE;
    const bb = new GeoBatch(), cb = new GeoBatch(), trainCurtainCols = world.colliders.filter((c) => c.train === 'curtain');
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } = bounds;
    // 벽마다 u = 벽을 따라간 거리(m), v = 높이(m). 빗금이 벽 사이에서 끊기지 않게 둘레 길이를 이어 붙인다
    const wx = x1 - x0, wz = z1 - z0;
    bb.quad([x0, 0, z0, 0, 0], [x1, 0, z0, wx, 0], [x1, H, z0, wx, H], [x0, H, z0, 0, H], [0, 0, 1], s);
    bb.quad([x1, 0, z0, wx, 0], [x1, 0, z1, wx + wz, 0], [x1, H, z1, wx + wz, H], [x1, H, z0, wx, H], [-1, 0, 0], s);
    bb.quad([x1, 0, z1, wx + wz, 0], [x0, 0, z1, 2 * wx + wz, 0], [x0, H, z1, 2 * wx + wz, H], [x1, H, z1, wx + wz, H], [0, 0, -1], s);
    bb.quad([x0, 0, z1, 2 * wx + wz, 0], [x0, 0, z0, 2 * (wx + wz), 0], [x0, H, z0, 2 * (wx + wz), H], [x0, H, z1, 2 * wx + wz, H], [1, 0, 0], s);
    for (const c of listOf(data.curtains)) {
      const cx0 = +c.x0, cz0 = +c.z0, cx1 = +c.x1, cz1 = +c.z1, y0 = +c.y0, y1 = +c.y1;
      if (![cx0, cz0, cx1, cz1, y0, y1].every(Number.isFinite) || !(y1 > y0) || (cx0 !== cx1 && cz0 !== cz1)) { warn('curtain needs a vertical rect (x0 = x1 or z0 = z1) and y0 < y1'); continue; }
      const w = Math.hypot(cx1 - cx0, cz1 - cz0);
      const tc = trainCurtainCols.find((k) => (cx0 + cx1) / 2 >= k.minX - 0.05 && (cx0 + cx1) / 2 <= k.maxX + 0.05 && (cz0 + cz1) / 2 >= k.minZ - 0.05 && (cz0 + cz1) / 2 <= k.maxZ + 0.05);
      const b = tc ? new GeoBatch() : cb;
      b.quad([cx0, y0, cz0, 0, y0], [cx1, y0, cz1, w, y0], [cx1, y1, cz1, w, y1], [cx0, y1, cz0, 0, y1], cx0 === cx1 ? [1, 0, 0] : [0, 0, 1], s);
      if (tc) trainCurtains.push({ b, col: tc });
    }
    const tex = borderTexture();
    const matOf = () => new THREE.MeshBasicMaterial({ color: 0x8fe6ff, map: tex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const add = (b, name, mat) => {
      const geo = b.build();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.renderOrder = 5;
      group.add(mesh);
      disposables.push(geo, mat);
      return mesh;
    };
    const mat = matOf();
    dress.fadeBorder(mat);
    add(bb, 'map-border', mat);
    if (!cb.empty) add(cb, 'map-curtains', matOf());
    for (const tc of trainCurtains) { tc.mesh = add(tc.b, 'train-curtain', matOf()); delete tc.b; }
    if (tex) disposables.push(tex);
  }

  // --- 장식 ---
  const inRect = (c, x, z) => x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ;
  const waterY = (x, z) => {
    let best = -Infinity;
    for (const c of waterCols) if (inRect(c, x, z)) best = Math.max(best, c.maxY);
    if (best > -Infinity) return best;
    const outside = x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ;
    if (theme.water && (outside || holes.some((h) => inRect(h, x, z)))) return seaLevel;
    return physGroundY(world, x, z);
  };
  const decor = buildDecor(data.decor || [], { batch, material: getMaterial, group, waterY, warn });
  const dressed = dress.build();

  // --- 발판·포털 (실제 조명 없음) ---
  const triggerFx = buildTriggerVisuals(col.triggers, { group });

  // --- 배치 → 메시 ---
  let triangles = 0, drawCalls = 0;
  for (const [mat, b] of batches) {
    if (b.empty) continue;
    const geo = b.build();
    dress.attach(b, geo);
    const mesh = new THREE.Mesh(geo, getMaterial(mat));
    mesh.name = 'solids:' + mat;
    mesh.castShadow = !NO_SHADOW_MATS.has(mat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (mat === 'glass') mesh.renderOrder = 2;
    group.add(mesh);
    disposables.push(geo);
    triangles += geo.index.count / 3;
    drawCalls++;
  }

  // --- 부술 수 있는 물건: 물건마다 그룹 하나(재질마다 메시 하나). 부서지면 그룹을 감추고 충돌체를 끈다(setBroken).
  //     탈것(승용차·버스)은 감추지 않고 불탄 잿더미(유리는 깨져 없고 나머지는 char 재질)로 바꾸며 충돌체도 그대로 둔다 ---
  const breakables = breakableList(world.colliders).map((b, index) => {
    const g = new THREE.Group();
    g.name = 'breakable:' + b.id;
    for (const [mat, bb] of bkBatches.get(b.id) || []) {
      if (bb.empty) continue;
      const geo = bb.build();
      const mesh = new THREE.Mesh(geo, getMaterial(mat));
      mesh.castShadow = !NO_SHADOW_MATS.has(mat);
      mesh.receiveShadow = true;
      mesh.userData.mat = mat;
      if (mat === 'glass') mesh.renderOrder = 2;
      g.add(mesh);
      disposables.push(geo);
      triangles += geo.index.count / 3;
      drawCalls++;
    }
    group.add(g);
    return { ...b, index, group: g, broken: false, vehicle: vehicleKind(b.id) };
  });
  /** 탈것을 불탄 잿더미로(on) 또는 처음 모습으로 */
  function charVehicle(b, on) {
    for (const m of b.group.children) {
      const mat = m.userData.mat;
      if (!mat) continue;
      if (mat === 'glass') m.visible = !on;
      else m.material = getMaterial(on ? 'char' : mat);
    }
  }
  const bkIndex = new Map();
  for (const b of breakables) for (const c of b.colliders) bkIndex.set(c, b.index);
  // 금 무늬(유리 breakable): 유리 충돌체마다 판 가운데에 양면 판 하나를 두고, 단계마다 무늬 재질을 바꿔 끼운다(setCracks). 처음엔 숨긴다
  const crackTex = breakables.some((b) => !b.vehicle && b.colliders.some((c) => c.mat === 'glass' && !c.train)) ? crackTextures(THREE) : null;
  const crackMats = crackTex ? crackTex.map((tex) => (tex ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }) : null)) : null;
  if (crackMats) for (const m of crackMats) if (m) disposables.push(m, m.map);
  for (const b of breakables) {
    b.crack = 0;
    b.crackMeshes = [];
    if (!crackMats || b.vehicle) continue;   // 탈것 유리는 금이 가지 않는다(불붙어 터진다)
    for (const c of b.colliders) {
      if (c.mat !== 'glass' || c.kind !== 'box' || c.train) continue;   // 열차 쪽 유리(스크린 도어 문짝)는 움직이므로 좀비 화면(horde/view.js)이 문짝에 금을 그린다
      const y0 = c.disabled ? c.disabled.minY : c.minY, y1 = c.disabled ? c.disabled.maxY : c.maxY;
      const alongX = c.maxX - c.minX >= c.maxZ - c.minZ, w = alongX ? c.maxX - c.minX : c.maxZ - c.minZ, h = y1 - y0;
      const geo = new THREE.PlaneGeometry(w, h);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / CRACK_TILE), uv.getY(i) * (h / CRACK_TILE));
      const mesh = new THREE.Mesh(geo, crackMats[1]);
      mesh.position.set((c.minX + c.maxX) / 2, (y0 + y1) / 2, (c.minZ + c.maxZ) / 2);
      if (!alongX) mesh.rotation.y = Math.PI / 2;
      mesh.renderOrder = 3;
      mesh.visible = false;
      b.group.add(mesh);
      b.crackMeshes.push(mesh);
      disposables.push(geo);
    }
  }
  // 열차 충돌체(좀비 모드 지하철): 그리지 않고, 열차 단계에 맞춰 켜고 끈다(setTrain)
  const trainParts = trainSolids(world.colliders);
  const trainCfg = hordeTrain(data);

  // --- 움직이는 지형(문 포함): 하나마다 메시 하나(원점 기준 상자). 움직이는 것임을 알아보게 위아래에 띠를 두른다 ---
  const moverMeshes = [];
  for (const m of world.movers.list) {
    const s = m.spec;
    const gb = new GeoBatch();
    gb.addBox(-s.w / 2, 0, -s.d / 2, s.w / 2, s.h, s.d / 2, matScale(s.mat));
    const geo = gb.build();
    const mesh = new THREE.Mesh(geo, getMaterial(s.mat));
    mesh.name = 'mover:' + s.id;
    mesh.castShadow = !NO_SHADOW_MATS.has(s.mat);
    mesh.receiveShadow = true;
    mesh.position.set(s.x, s.y, s.z);
    // 오가는 지형은 노란 띠로 조심하라고 알리고, 문은 위아래에 문틀 같은 어두운 띠를 두른다
    const trimMat = s.door ? (s.mat === 'wood_dark' ? 'metal_dark' : 'wood_dark') : (s.mat === 'yellow' ? 'metal_dark' : 'yellow');
    const tb = new GeoBatch();
    const edge = 0.02, ts = matScale(trimMat);
    const band = (y0, y1) => tb.addBox(-s.w / 2 - edge, y0, -s.d / 2 - edge, s.w / 2 + edge, y1, s.d / 2 + edge, ts, { skipTop: true, skipBottom: true });
    band(Math.max(0, s.h - 0.24), s.h - 0.1);
    if (s.h >= 0.9) band(0.1, 0.24);
    const trimGeo = tb.build();
    const trim = new THREE.Mesh(trimGeo, getMaterial(trimMat));
    trim.receiveShadow = true;
    mesh.add(trim);
    group.add(mesh);
    disposables.push(geo, trimGeo);
    moverMeshes.push({ m, mesh });
    triangles += (geo.index.count + trimGeo.index.count) / 3;
    drawCalls += 2;
  }
  /** 메시를 직전 틱과 이번 틱 자리 사이에 놓는다(플레이어 보간과 같은 비율이라 위에 탄 몸과 어긋나지 않는다) */
  function placeMovers(alpha) {
    for (const { m, mesh } of moverMeshes) {
      const s = m.spec, off = m.prevOff + (m.off - m.prevOff) * alpha;
      mesh.position.set(s.x + (s.axis === 'x' ? off : 0), s.y + (s.axis === 'y' ? off : 0), s.z + (s.axis === 'z' ? off : 0));
    }
  }
  let moverClock = null, moverTime = 0, moverBodies = null;

  if (scene) scene.add(group);

  let disposed = false;
  return {
    id,
    data,
    name: data.name || id,
    theme,
    group,
    world,
    colliders: world.colliders,
    spawns,
    bounds,
    seaLevel,
    warnings,
    pads: listOf(data.pads),
    portals: listOf(data.portals),
    secrets: listOf(data.secrets),
    props: listOf(data.props),
    movers: world.movers,
    breakables,
    /** 이 충돌체가 아직 부서지지 않은 부술 수 있는 물건의 것이면 그 번호, 아니면 -1(잿더미가 된 탈것은 맞혀도 주장하지 않는다) */
    breakableIndexOf: (c) => (c && bkIndex.has(c) && !breakables[bkIndex.get(c)].broken ? bkIndex.get(c) : -1),
    /**
     * 부서진 물건 번호 목록대로 맞춘다: 목록에 있으면 감추고 충돌체를 끄고, 없으면 다시 보이고 켠다(스냅샷마다 부른다. 새 판·방장 이전도 맞춰진다).
     * 탈것은 감추지 않고 잿더미로 바꾼다(충돌체는 그대로)
     */
    setBroken(list) {
      const arr = Array.isArray(list) ? list : null;
      for (const b of breakables) {
        const broken = !!arr && arr.includes(b.index);
        if (broken === b.broken) continue;
        b.broken = broken;
        if (b.vehicle) { charVehicle(b, broken); continue; }
        b.group.visible = !broken;
        for (const c of b.colliders) { c.broken = broken; (broken ? disableCollider : enableCollider)(c); }   // broken: 열차 단계가 깨진 스크린 도어 문짝을 다시 켜지 않게(setTrainSolids)
      }
    },
    /** 금 간 유리 [[번호, 단계 1~3]]대로 금 무늬를 보인다. 목록에 없으면 성한 유리(무늬를 감춘다). 스냅샷마다 부른다 */
    setCracks(list) {
      const lv = new Map(Array.isArray(list) ? list : []);
      for (const b of breakables) {
        if (!b.crackMeshes.length) continue;
        const k = Math.max(0, Math.min(3, lv.get(b.index) | 0));
        if (k === b.crack) continue;
        b.crack = k;
        for (const m of b.crackMeshes) { m.visible = k > 0; if (k > 0) m.material = crackMats[k]; }
      }
    },
    /** 열차 충돌체(solids의 train)를 열차 단계('gone'·'arrive'·'open'·'close'·'depart')와 그 단계에 들어간 뒤 ms에 맞춘다(틱마다 부른다. 떠나는 열차의 객실이 함께 옮겨진다).
     *  막이가 꺼진 굴 입구 장막은 그림도 감춘다 */
    setTrain(state, since = 0) {
      setTrainSolids(trainParts, state, trainCfg, since);
      for (const tc of trainCurtains) tc.mesh.visible = !tc.col.disabled;
    },
    stats: { solids: solids.length, colliders: world.colliders.length, drawCalls: drawCalls + decor.lightCount + triggerFx.drawCalls + dressed.stats.drawCalls, triangles: Math.round(triangles) + dressed.stats.triangles, decor: decor.counts, lights: decor.lightCount, movers: moverMeshes.length, dress: dressed.stats },
    getGroundY: (x, z, fromY) => physGroundY(world, x, z, fromY),
    findFloor: (x, z, o) => findFloor(world, x, z, o),
    raycastWorld: (o, d, max, op) => raycastWorld(world, o, d, max, op),
    traceShot: (o, d, max, targets, op) => traceShot(world, o, d, max, targets, op),
    sphereSweep: (body, dt, op) => sphereSweep(world, body, dt, op),
    lineOfSight: (a, b) => lineOfSight(world, a, b),
    /** 움직이는 지형의 시계: 초를 돌려주는 함수(멀티는 방장 시계). null이거나 숫자가 아니면 맵을 불러온 뒤 흐른 틱 시간을 쓴다 */
    setMoverClock(fn) { moverClock = typeof fn === 'function' ? fn : null; },
    /** 문(가까이 오면 열리는 움직이는 지형)이 볼 사람들: 살아 있는 사람의 발 위치 목록([x, y, z] 또는 { x, y, z })을 돌려주는 함수. null이면 문은 닫힌 채다 */
    setMoverBodies(fn) { moverBodies = typeof fn === 'function' ? fn : null; },
    /** 틱마다 한 번, 몸을 움직이기 전에 부른다. 충돌체를 이번 틱의 자리로 옮긴다 */
    tickMovers(dt) {
      if (world.movers.empty) return;
      moverTime += dt;
      const t = moverClock ? moverClock() : NaN;
      stepMovers(world, Number.isFinite(t) ? t : moverTime, world.movers.doors && moverBodies ? moverBodies() : null);
    },
    update(dt, t, alpha = 1) {
      animateMaterials(dt);
      if (decor.animated) decor.update(dt, t);
      if (dressed.animated) dressed.update(dt, t);
      triggerFx.update(dt, t);
      if (moverMeshes.length) placeMovers(alpha);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (group.parent) group.parent.remove(group);
      for (const d of disposables) d.dispose();
      decor.dispose();
      dressed.dispose();
      triggerFx.dispose();
    }
  };
}
