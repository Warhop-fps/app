/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기의 화면 쪽. 방장 스냅샷의 좀비·보스를 시간축으로 보간해 그리고(부위별 InstancedMesh라 수십 마리도 그리기 호출이 몇 개),
 *          기본 좀비(워커) 말고는 종류·보스마다 능력에 맞는 소품·의상(러너 머리띠·운동화, 폭발 좀비 다이너마이트 조끼, 마녀 모자·물약, 보스 갈고리·지팡이 등)을
 *          같은 부위 풀(+원통 풀 하나)에 얹고, 투사체·장판·스킬 예고·폭발·바닥 보급품(탄창·구급 상자·보물 상자)·화염 수류탄 불길·어그로 분신을 보여 주며, 다친 좀비 머리 위 체력바와
 *          내가 준 피해 숫자(머리는 크고 노랗게, 몸은 작게)를 띄운다. 내 사격·칼·수류탄이 맞힌 좀비를 찾는다(World가 부른다). 모형은 상자 몇 개로 직접 만들었다.
 *          칼의 검기(빛나는 초승달)를 날려 내 검기가 지나간 좀비를 알리고, 쓰러진 동료 자리에 고리와 벽 너머로 보이는 이름표를 띄운다.
 */
import { ZF, BOSS_CODE_BASE, FIELD_KINDS } from './wire.js';
import { zombieByCode, HORDE, LOOT_TYPES, isChest } from './rules.js';
import { bossByCode, SKILL_KINDS, HAZARD_KINDS, PROJECTILE_KINDS } from './bosses.js';
import { waveHitT, waveHitPoint, losReach } from './contact.js';
import { crackTextures } from '../../engine/cracks.js';

const MAX_Z = 96;               // 한 번에 그리는 좀비 상한(보스 포함)
const MAX_PROJ = 48;
const MAX_HAZ = 40;            // 바닥 장판 수(rules.js HORDE.maxHazards와 같다: 보스 장판 + 독가스 좀비의 가스)
const MAX_LOOT = HORDE.maxLoot + 4;
const LOOT_BLINK_MS = 5000;     // 사라지기 이만큼 전부터 깜박인다
// 보급품 몸체는 같은 상자/원통 인스턴스 풀에 부품별로 채운다.
const LOOT_RING = Object.freeze({ mag: 0xffd34a, med: 0x45ff83, chest: 0xb66bff, chestRare: 0x4f9bff, chestLegend: 0xffd23a, shield: 0xffd23a });
const LOOT_GRAVITY = 12;        // 떨어지는 보급품의 화면 중력(m/s², director.js GRAVITY와 같은 크기)
const MAX_BARS = 48;            // 한 번에 그리는 체력바(다친 좀비·분신)
const BAR_RANGE = 40;           // 이 거리 안의 다친 좀비만 체력바를 띄운다
const DARK_SEE = 16;            // 검은 안개(암흑 군주) 속에서 체력바·미니맵 표시가 보이는 거리(renderer.js VEILS.dark 안개의 끝과 같다)
const VEIL_IN_S = 1.2, VEIL_OUT_S = 1.5;   // 안개 덮개가 짙어지는·걷히는 시간(초)
const MAX_NUMS = 28;            // 한 번에 떠 있는 피해 숫자
const MAX_DECOYS = 8;
const MAX_FIELDS = 12;
const MAX_WAVES = 16;           // 한 번에 나는 검기 상한(내 것·남의 것)
const MAX_REVIVE = 4;           // 한 번에 띄우는 쓰러진 동료 표시
const MAX_GUARD = 4;            // 한 번에 띄우는 무적(버프) 효과(사람 4명)
const GUARD_COLOR = 0xffd23a;   // 무적 효과 색(무적의 방패 보급품과 같은 금빛)
const CAR_FLAME_MS = 70;        // 불붙은 차에서 불길을 새로 뿜는 간격
// 검기: 속도(m/s)·판정 반지름(m)·검기 하나가 맞히는 좀비 상한(rules.js HORDE)
const WAVE_SPEED = HORDE.waveSpeed || 26;
const WAVE_R = HORDE.waveRadius || 0.7;
const WAVE_HITS = HORDE.waveMaxHits || 6;
const WAVE_FADE_MS = 160;       // 끝까지 갔거나 벽에 막힌 검기가 사라지는 시간
const WAVE_IN_M = 1.4;          // 이만큼 날아갈 때까지 커지며 또렷해진다(내 눈앞을 가리지 않게)
const WAVE_DT_MAX = 0.1;        // 한 프레임에 검기를 움직이는 최대 시간(초). 프레임이 끊겨도 순간이동하지 않는다
const REVIVE_HOLD_MS = HORDE.reviveHoldMs || 3000;
const REVIVE_RING_R = 0.95;     // 쓰러진 자리 고리 반지름(m)
const LABEL_W = 384;            // 쓰러진 동료 이름표 캔버스 폭(높이 64). 긴 닉네임과 '62%'가 한 줄에 들어가게
// 피해 숫자 모양: 머리는 크고 노랗게, 몸은 작게 하양, 다리는 더 작게, 칼은 하늘색, 수류탄은 주황, 치명타는 가장 크게 빨강 + '!'(scale = 화면 높이 기준 크기)
const NUM_STYLE = Object.freeze({
  head: { color: '#ffd23a', scale: 0.085, dur: 950, rise: 0.8 },
  body: { color: '#ffffff', scale: 0.052, dur: 750, rise: 0.55 },
  legs: { color: '#d4dae2', scale: 0.046, dur: 700, rise: 0.5 },
  melee: { color: '#8ff3ff', scale: 0.064, dur: 800, rise: 0.6 },
  nade: { color: '#ff9a3c', scale: 0.066, dur: 900, rise: 0.7 },
  crit: { color: '#ff3d3d', scale: 0.13, dur: 1200, rise: 1.0, mark: '!' }
});
const DELAY_MIN = 45, DELAY_MAX = 260;
const EXTRAP_MS = 140;
const RISE_MS = 650;
const FALL_MS = 520;
const HIT_FLASH_MS = 90;
const GROAN_MIN = 3500, GROAN_SPREAD = 6000;
const SKILL_CODE = Object.freeze(Object.fromEntries(Object.entries(SKILL_KINDS).map(([k, v]) => [v, k])));
const HAZ_COLOR = Object.freeze({ [HAZARD_KINDS.acid]: 0x7dff3a, [HAZARD_KINDS.fire]: 0xff7a1a, [HAZARD_KINDS.web]: 0xe8e2d0, [HAZARD_KINDS.frost]: 0x8fdcff, [HAZARD_KINDS.shock]: 0x6ff0ff, [HAZARD_KINDS.gas]: 0xb4e06a, [HAZARD_KINDS.meteor]: 0xff2a1a });
const PROJ_COLOR = Object.freeze({ [PROJECTILE_KINDS.spit]: 0x9dff4a, [PROJECTILE_KINDS.acid]: 0x6dff2a, [PROJECTILE_KINDS.barrel]: 0x8a4b1c, [PROJECTILE_KINDS.web]: 0xf2ecdc, [PROJECTILE_KINDS.shard]: 0xbfeaff, [PROJECTILE_KINDS.hook]: 0xffd34a, [PROJECTILE_KINDS.curse]: 0xb04cff, [PROJECTILE_KINDS.ice]: 0x8fdcff, [PROJECTILE_KINDS.bolt]: 0x9ff8ff, [PROJECTILE_KINDS.orb]: 0x8fa8ff, [PROJECTILE_KINDS.missile]: 0xff7a2a, [PROJECTILE_KINDS.meteor]: 0xff5a1a, [PROJECTILE_KINDS.ember]: 0xffa53c });
const PROJ_SIZE = Object.freeze({ [PROJECTILE_KINDS.barrel]: 0.34, [PROJECTILE_KINDS.shard]: 0.14, [PROJECTILE_KINDS.hook]: 0.3, [PROJECTILE_KINDS.curse]: 0.24, [PROJECTILE_KINDS.ice]: 0.36, [PROJECTILE_KINDS.bolt]: 0.3, [PROJECTILE_KINDS.orb]: 0.4, [PROJECTILE_KINDS.missile]: 0.3, [PROJECTILE_KINDS.meteor]: 1.3, [PROJECTILE_KINDS.ember]: 0.4 });

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/* ------------------------------------------------------------------ 히트박스(모형 기준, 발 = 0, 정면 = -z) */
/** 서 있는 좀비 */
const HB_STAND = Object.freeze({ head: { y: 1.66, z: -0.03, r: 0.18 }, body: { y0: 0.9, y1: 1.52, hw: 0.28, hd: 0.2 }, legs: { y0: 0, y1: 0.9, hw: 0.25, hd: 0.17 } });
/** 기어 다니는 좀비(크롤러): 낮고 길다 */
const HB_LOW = Object.freeze({ head: { y: 0.55, z: -0.62, r: 0.17 }, body: { y0: 0.18, y1: 0.68, hw: 0.28, hd: 0.5 }, legs: { y0: 0, y1: 0.3, hw: 0.25, hd: 0.25 } });

function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const rx = ox - cx, ry = oy - cy, rz = oz - cz;
  const b = rx * dx + ry * dy + rz * dz;
  const c = rx * rx + ry * ry + rz * rz - r * r;
  if (c <= 0) return 0;
  if (b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  return -b - Math.sqrt(disc);
}
function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let t0 = 0, t1 = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return -1; continue; }
    let a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i];
    if (a > b) { const q = a; a = b; b = q; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return -1;
  }
  return t0;
}

/**
 * 검기 모형: 앞(-z)으로 볼록한 초승달 띠. 가로 ±0.85 m, 가운데 두께 0.34 m에서 양 끝으로 0이 되고 끝이 살짝 위로 휜다(뒤에서 보면 초승달).
 * 정점 색은 가운데 줄이 밝은 하늘색, 위아래 가장자리가 검정이라 더하기 혼합으로 그리면 가장자리가 부드럽게 사라진다
 */
function crescentGeometry(THREE) {
  const N = 18, W = 0.85, TH = Math.PI / 3, H = 0.34, BOW = 0.16;
  const rc = W / Math.sin(TH);
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const u = (i / N) * 2 - 1;
    const th = u * TH;
    const x = rc * Math.sin(th), z = rc * (1 - Math.cos(th));   // 가운데가 가장 앞(z = 0), 끝은 뒤로 처진다
    const taper = Math.cos((u * Math.PI) / 2);
    const h = H * taper, yc = BOW * u * u;
    pos.push(x, yc + h / 2, z, x, yc, z, x, yc - h / 2, z);
    const k = 0.3 + 0.7 * taper;
    col.push(0, 0.04, 0.06, 0.72 * k, 1 * k, 1 * k, 0, 0.04, 0.06);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 3, b = (i + 1) * 3;
    idx.push(a, a + 1, b, b, a + 1, b + 1, a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * @param {{ THREE, scene, fx?, play?(name, opts), shadows?: boolean }} o
 */
export function createHordeView(o) {
  const { THREE, scene } = o;
  const camera = o.camera || null;
  const fx = o.fx || null;
  const play = typeof o.play === 'function' ? o.play : () => null;
  const setVeil = typeof o.setVeil === 'function' ? o.setVeil : () => {};
  // 사람의 지금 화면 위치(무적 효과를 그 몸에 붙인다). me = 나. 모르거나 죽었으면 null
  const playerPos = typeof o.playerPos === 'function' ? o.playerPos : () => null;
  // 부술 수 있는 물건 번호 → 맵의 그 물건 { minX, minY, minZ, maxX, maxY, maxZ, car }(불붙은 자동차 불길·잿더미 연기 자리). 모르면 null
  const breakableAt = typeof o.breakable === 'function' ? o.breakable : () => null;
  // 안개 덮개: 살아 있는 보스 중 veil이 있으면(bosses.js: 암흑 군주 'dark', 핵심 연구원 'poison') 그 종류로 1까지 짙어지고 쓰러지면 걷힌다.
  // 다른 종류로 바뀌어야 하면 지금 것을 다 걷은 뒤 바꾼다
  let veilKind = null, veilK = 0, veilWant = null;
  const inDark = () => veilKind === 'dark' && veilK > 0.5;
  let active = false;

  /* ---------- 모형(부위별 InstancedMesh) ---------- */
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  // 소품·의상(drawGear)도 같은 풀에 크기만 바꿔 채운다: 상자 = arm, 뿔 = pad, 빛나는 조각 = eye, 원통 = rod. 용량은 한 마리가 쓰는 최대 개수 × MAX_Z
  const parts = {
    leg: new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.86, 0.22), mat, MAX_Z * 2),
    torso: new THREE.InstancedMesh(new THREE.BoxGeometry(0.54, 0.64, 0.32), mat, MAX_Z),
    head: new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), mat, MAX_Z),
    arm: new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.14, 0.62), mat, MAX_Z * 10),  // 팔 둘 + 사슬꾼 주먹 둘 + 상자 소품(거미 어미 다리 8개가 가장 많다)
    eye: new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.045, 0.03), eyeMat, MAX_Z * 5), // 눈 둘 + 빛나는 소품(역병 여왕 산성 주머니 3개가 가장 많다)
    pad: new THREE.InstancedMesh(new THREE.ConeGeometry(0.12, 0.34, 5), mat, MAX_Z * 7),        // 보스 어깨 뿔 둘 + 뿔 소품(크롤러 발톱·등뼈, 서리 망령 왕관)
    rod: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), mat, MAX_Z * 4)   // 원통 소품(지름 1·높이 1, 폭발 군주 화약통·테·안전모가 가장 많다)
  };
  for (const [name, m] of Object.entries(parts)) {
    m.name = 'horde:' + name;
    m.frustumCulled = false;         // 인스턴스가 맵 곳곳에 있어 기본 경계 구로 거르면 사라진다
    m.count = 0;
    m.castShadow = name !== 'eye';
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.visible = false;
    scene.add(m);
  }
  // 보스 발밑 고리
  const ringGeo = new THREE.RingGeometry(0.85, 1, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 40);
  discGeo.rotateX(-Math.PI / 2);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);
  planeGeo.translate(0, 0, -0.5);    // 앞(-z)으로 길게
  function decalMat(color, opacity) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  }
  /** 다시 쓰는 장식(고리·원판·직사각형) 묶음 */
  function decalPool(geo, n, color, opacity) {
    const list = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, decalMat(color, opacity));
      m.visible = false; m.renderOrder = 2; m.name = 'horde:decal';
      scene.add(m);
      list.push(m);
    }
    let used = 0;
    return {
      begin() { used = 0; },
      take() { if (used >= list.length) return null; const m = list[used++]; m.visible = true; return m; },
      end() { for (let i = used; i < list.length; i++) list[i].visible = false; },
      dispose() { for (const m of list) { scene.remove(m); m.material.dispose(); } }
    };
  }
  const bossRings = decalPool(ringGeo, 4, 0xff3c3c, 0.6);
  const teleDiscs = decalPool(discGeo, 10, 0xff2a2a, 0.28);
  const teleRings = decalPool(ringGeo, 10, 0xff4a2a, 0.7);
  const teleRects = decalPool(planeGeo, 4, 0xff2a2a, 0.3);
  // 사슬꾼 그랩: 예고 중 겨눈 쪽 바닥 선(노랑)과 날아가는 갈고리에서 손까지 이어지는 사슬
  const hookRects = decalPool(planeGeo, 6, 0xffd34a, 0.3);
  const hookTele = [];               // 이번 프레임에 그릴 그랩 예고 { x, y, z, yaw, len }
  const launchedHooks = new Set();    // 날아가는 동안 사슬꾼의 오른 주먹은 갈고리 자리에 없다
  const chainMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 1), new THREE.MeshBasicMaterial({ color: 0x9c8a62 }), MAX_PROJ);
  chainMesh.frustumCulled = false; chainMesh.count = 0; chainMesh.name = 'horde:hook-chain';
  chainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(chainMesh);
  const CH_A = new THREE.Vector3(), CH_B = new THREE.Vector3(), CH_Z = new THREE.Vector3(0, 0, 1), CH_Q = new THREE.Quaternion(), CH_S = new THREE.Vector3(), CH_D = new THREE.Vector3();
  const hazDiscs = decalPool(discGeo, MAX_HAZ, 0x7dff3a, 0.32);
  const hazRings = decalPool(ringGeo, MAX_HAZ, 0x7dff3a, 0.65);
  // 장판 위로 피어오르는 색 입자. 한 InstancedMesh로 묶어 장판 수만큼 draw call이 늘지 않게 한다.
  const wispGeo = new THREE.CylinderGeometry(0.02, 0.11, 1, 5);
  const wispMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending });
  const wisps = new THREE.InstancedMesh(wispGeo, wispMat, (MAX_HAZ + MAX_FIELDS) * 3);
  wisps.frustumCulled = false; wisps.count = 0; wisps.name = 'horde:field-wisps'; wisps.renderOrder = 3;
  wisps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  wisps.setColorAt(0, new THREE.Color(1, 1, 1));
  wisps.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(wisps);
  // 회오리 기둥 몸통: 위가 넓고 아래가 좁은 반투명 원뿔(열린 옆면만)이 돈다. 고리 6겹(twistRings)이 그 둘레를 감는다
  const MAX_TWISTS = 16;
  const twistGeo = new THREE.CylinderGeometry(0.85, 0.15, 2.6, 10, 1, true);
  const twistMat = new THREE.MeshBasicMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  const twistCones = new THREE.InstancedMesh(twistGeo, twistMat, MAX_TWISTS);
  twistCones.frustumCulled = false; twistCones.count = 0; twistCones.name = 'horde:twisters'; twistCones.renderOrder = 3;
  twistCones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(twistCones);
  let twistCount = 0;
  // 전설의 화룡 화염 숨결: 입(꼭짓점)에서 앞으로 퍼지는 가산 혼합 원뿔 둘(바깥 주황·안쪽 노랑). 꼭짓점이 원점, 밑면이 +z 1 m
  const breathGeo = new THREE.ConeGeometry(1, 1, 16, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
  const breathMats = [0xff6a1a, 0xffd36b].map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  const breathCones = breathMats.map((m, i) => {
    const mesh = new THREE.Mesh(breathGeo, m);
    mesh.name = 'horde:breath' + i; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.rotation.order = 'YXZ';
    scene.add(mesh);
    return mesh;
  });
  let breathOn = false;
  const TW_M = new THREE.Matrix4(), TW_R = new THREE.Matrix4(), TW_S = new THREE.Matrix4();
  // 어느 검사의 검 칼날 폭풍(공중 연타): 보스 둘레에 가늘고 긴 빛 칼날이 원을 그리며 수없이 번쩍인다(가산 혼합, 인스턴스 색으로 밝기)
  const MAX_BLADES = 400;
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 0, 0.08, 0, 1, 0, 0, -1, 0, 0, 1, 0, 0, 0, -0.08, 0], 3));
  bladeGeo.computeBoundingSphere();
  const bladeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, MAX_BLADES);
  blades.frustumCulled = false; blades.count = 0; blades.name = 'horde:blade-storm'; blades.renderOrder = 4;
  blades.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  blades.setColorAt(0, new THREE.Color(1, 1, 1));
  blades.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(blades);
  const bladeQ = new THREE.Quaternion(), bladeE = new THREE.Euler(0, 0, 0, 'YXZ'), bladeP = new THREE.Vector3(), bladeS = new THREE.Vector3(), bladeM = new THREE.Matrix4(), bladeC = new THREE.Color();
  let bladeCount = 0;
  const fxRings = decalPool(ringGeo, 12, 0xffffff, 0.6);
  // 회오리 보스: 날아가는 회오리·몸 둘레를 도는 회오리(고리 6겹 기둥)와 빨려 드는 바람 고리
  const twistRings = decalPool(ringGeo, 84, 0xd8f0ff, 0.7);
  const twisters = [];               // 이번 프레임에 그릴 날아가는 회오리 [x, 바닥 y, z, 씨앗]
  const winds = [];                  // 이번 프레임에 그린 바람 보스 { x, y, z, def } (pullAt·둘레 회오리)
  const PULL = [0, 0];
  // 질풍검 충격파: 바닥을 타고 앞으로 가는 넓은 빛 띠(앞머리 하나 + 흐려지는 꼬리 둘)
  const fxStrips = decalPool(planeGeo, 6, 0xbdeeff, 0.7);
  // 탄약(탄창·탄두), 구급 상자(빛나는 십자·반짝임), 보물 상자(뚜껑·띠·자물쇠)는 공통 부품 풀을 쓴다.
  const lootBoxMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const lootRoundMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const lootTipMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  // 보물 상자 빛기둥: 색은 상자 등급마다(LOOT_TYPES의 beam, 인스턴스 색) 파랑·보라·황금
  const lootBeaconMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending });
  const lootSparkMat = new THREE.MeshBasicMaterial({ color: 0x91ffab, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const lootBoxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lootBoxMat, MAX_LOOT * 10);
  const lootRounds = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), lootRoundMat, MAX_LOOT * 3);
  const lootTips = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 8), lootTipMat, MAX_LOOT * 3);
  const lootBeacon = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.17, 1, 10, 1, true), lootBeaconMat, MAX_LOOT);
  const lootSparkles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lootSparkMat, MAX_LOOT * 4);
  // 무적의 방패: 방패 둘레를 도는 금빛 반짝임과 번쩍이는 별빛
  const lootGoldMat = new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const lootGold = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lootGoldMat, MAX_LOOT * 10);
  const lootMeshes = [lootBoxes, lootRounds, lootTips, lootBeacon, lootSparkles, lootGold];
  for (const m of lootMeshes) {
    m.frustumCulled = false; m.count = 0; m.visible = false; m.name = 'horde:loot';
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (m !== lootSparkles && m !== lootGold) {
      m.setColorAt(0, new THREE.Color(0xffffff));
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      if (m !== lootBeacon) m.castShadow = true;
    }
    scene.add(m);
  }
  const lootRings = decalPool(ringGeo, MAX_LOOT, 0xffffff, 0.6);
  // 화염 수류탄 불길(바닥 원판 두 겹이 일렁인다)과 어그로 분신(푸른 반투명 사람 + 발밑 고리)
  const fireDiscs = decalPool(discGeo, MAX_FIELDS, 0xff5a12, 0.38);
  const fireRings = decalPool(ringGeo, MAX_FIELDS, 0xffc24a, 0.7);
  const decoyRings = decalPool(ringGeo, MAX_DECOYS, 0x5ee8ff, 0.7);
  const decoyMat = new THREE.MeshLambertMaterial({ color: 0x5ee8ff, emissive: 0x1a6f8a, transparent: true, opacity: 0.72, depthWrite: false });
  const decoyBodyGeo = new THREE.CylinderGeometry(0.24, 0.2, 1.3, 10);
  decoyBodyGeo.translate(0, 0.65, 0);
  const decoyHeadGeo = new THREE.SphereGeometry(0.2, 12, 10);
  decoyHeadGeo.translate(0, 1.55, 0);
  const decoyMeshes = [];
  for (let i = 0; i < MAX_DECOYS; i++) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(decoyBodyGeo, decoyMat), new THREE.Mesh(decoyHeadGeo, decoyMat));
    g.visible = false; g.name = 'horde:decoy';
    scene.add(g);
    decoyMeshes.push(g);
  }
  // 체력바: 카메라를 보는 납작한 판 두 겹(바탕·채움) InstancedMesh → 그리기 호출 두 번
  const barGeo = new THREE.PlaneGeometry(1, 1);
  const barBgMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false });
  const barFgMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false });
  const barBg = new THREE.InstancedMesh(barGeo, barBgMat, MAX_BARS);
  const barFg = new THREE.InstancedMesh(barGeo, barFgMat, MAX_BARS);
  for (const m of [barBg, barFg]) {
    m.frustumCulled = false; m.count = 0; m.name = 'horde:hpbar'; m.visible = false; m.renderOrder = 4;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  barFg.setColorAt(0, new THREE.Color(1, 1, 1));
  const bars = [];                   // 이번 프레임에 그릴 체력바 { x, y, z, w, frac, color }
  const BQ = new THREE.Quaternion(), BP = new THREE.Vector3(), BS = new THREE.Vector3(), BR = new THREE.Vector3();
  // 피해 숫자: 캔버스 글자 스프라이트(필요할 때 만들어 다시 쓴다). 화면 크기가 거리와 상관없이 같다
  const nums = [];
  const projMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_PROJ);
  projMesh.frustumCulled = false; projMesh.count = 0; projMesh.name = 'horde:proj'; projMesh.visible = false;
  projMesh.setColorAt(0, new THREE.Color(1, 1, 1));
  scene.add(projMesh);
  // 사신의 낫 칼날: 수평으로 빠르게 도는 보라 원판(빛나는 몸판 + 바깥 톱날 6개)
  const DISC_TEETH = 6;
  const discMat = new THREE.MeshBasicMaterial({ color: 0xb04cff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  const discBody = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 24), discMat, MAX_PROJ);
  const discTeeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.05, 0.16), new THREE.MeshBasicMaterial({ color: 0xe9d2ff }), MAX_PROJ * DISC_TEETH);
  for (const m of [discBody, discTeeth]) {
    m.frustumCulled = false; m.count = 0; m.name = 'horde:disc'; m.visible = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  // 검기: 빛나는 초승달(더하기 혼합, 사라질 때 흐려지게 검기마다 재질 하나). 풀로 다시 쓴다
  const waveGeo = crescentGeometry(THREE);
  const waves = [];
  const candZ = new Array(MAX_Z).fill(null), candT = new Float64Array(MAX_Z);   // 이번 프레임 검기 구간에 닿은 좀비(가까운 순)
  const WC = [0, 0, 0], WP = [0, 0, 0];                                         // 검기 벽 가림 검사의 두 점(다시 쓴다)
  const WX = new THREE.Vector3(), WY = new THREE.Vector3(), WZ = new THREE.Vector3(), WM = new THREE.Matrix4();
  // 쓰러진 동료: 바닥의 빨간 고리(맥박), 살리는 만큼 커지는 초록 원판, 벽 너머로도 보이는 이름표
  const reviveRings = decalPool(ringGeo, MAX_REVIVE, 0xff3c3c, 0.7);
  const reviveDiscs = decalPool(discGeo, MAX_REVIVE, 0x4dff7a, 0.45);
  const reviveLabels = [];
  // 무적 버프(무적의 방패·살아난 직후·증강 고르기): 발밑 금빛 고리와 떠오르는 불티, 동료 몸은 반투명 금빛 막으로 감싼다(내 몸은 카메라가 안에 있어 막을 뺀다)
  const guardRings = decalPool(ringGeo, MAX_GUARD, GUARD_COLOR, 0.7);
  const guardShellGeo = new THREE.SphereGeometry(1, 20, 14);
  const guardShells = [];
  for (let i = 0; i < MAX_GUARD; i++) {
    const m = new THREE.Mesh(guardShellGeo, new THREE.MeshBasicMaterial({ color: GUARD_COLOR, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.visible = false; m.renderOrder = 3; m.name = 'horde:guard';
    scene.add(m);
    guardShells.push(m);
  }

  /* ---------- 상태 ---------- */
  const ents = new Map();            // 좀비 번호 → { hist: [{t, pos, yaw, f, hp}], ... }
  let lastPushAt = 0, interval = 100, delay = 120;
  let bosses = [], bossAt = 0, projectiles = [], projAt = 0, hazards = [], hazAt = 0, loot = [], lootAt = 0, fields = [], fieldAt = 0, decoys = [], decoyAt = 0;
  const lootFall = new Map();   // 보급품 번호 → 화면에 그리는 높이와 낙하 속도 { y, vy }
  let lootDrawAt = 0;
  let wispCount = 0;
  const seenFx = new Set();
  const fxAnims = [];                // { kind, pos, r, at, color }
  const shards = [];                 // 깨져 튀는 갑옷 조각 { x, y, z, vx, vy, vz, tl, yaw, sx, sz, w, h, d, hex, at, floor }
  const rendered = [];               // 이번 프레임에 그린 좀비(사격 판정용)
  let myHits = new Map();            // 좀비 번호 → 마지막 피격 시각(번쩍임)
  let downs = [], downAt = 0;        // 쓰러진 동료 { id, name, pos, progress, by } (마지막으로 받은 뷰, 나는 빼고)
  let guards = [];                   // 무적인 사람 { id, me, n } (마지막으로 받은 뷰. n = 불티 위상용 번호)
  let carsBurning = [], carsAt = 0;  // 불붙은 차 [번호, 터지기까지 ms](carsAt 기준)
  const carFlameAt = new Map();      // 자동차 번호 → 마지막으로 불길을 뿜은 시각

  const M = new THREE.Matrix4(), T = new THREE.Matrix4(), Rm = new THREE.Matrix4(), S = new THREE.Matrix4(), P = new THREE.Matrix4();
  const C = new THREE.Color(), C2 = new THREE.Color(), SKC = new THREE.Color(), CLC = new THREE.Color();
  const DARK = new THREE.Color(0x111111);

  function setActive(on) {
    active = !!on;
    if (!active) clear();
    for (const m of Object.values(parts)) m.visible = active;
    projMesh.visible = active;
    discBody.visible = discTeeth.visible = active;
    chainMesh.visible = active;
    for (const m of lootMeshes) m.visible = active;
    wisps.visible = active;
    twistCones.visible = active;
    if (!active) for (const m of breathCones) m.visible = false;
    blades.visible = active;
    barBg.visible = barFg.visible = active;
    if (trainRoot) trainRoot.visible = active;
    if (!active) for (const m of guardShells) m.visible = false;
  }

  /** 방장 뷰(applyHordeSnapshot) 하나를 받은 시각 t(performance.now 기준)에 넣는다. meId = 내 id(내 쓰러진 자리 표시는 띄우지 않는다) */
  function push(view, t = performance.now(), meId = null) {
    if (!active || !view) return;
    // 쓰러진 동료(접속 중, 나는 빼고): 쓰러진 자리와 살리는 진행도
    const me = meId == null ? null : String(meId);
    downs = [];
    downAt = t;
    for (const p of Array.isArray(view.players) ? view.players : []) {
      if (downs.length >= MAX_REVIVE) break;
      const d = p && !p.alive && p.connected ? p.down : null;
      if (!d || !Array.isArray(d.pos) || String(p.id) === me) continue;
      const pos = [Number(d.pos[0]), Number(d.pos[1]), Number(d.pos[2])];
      if (!Number.isFinite(pos[0] + pos[1] + pos[2])) continue;
      downs.push({ id: String(p.id), name: String(p.name || ''), pos, progress: clamp(Number(d.progress) || 0, 0, 1), by: d.by == null ? null : String(d.by) });
    }
    // 무적인 사람(나 포함): 그 몸 둘레에 효과를 그린다(위치는 frame에서 화면 위치로)
    guards = [];
    for (const p of Array.isArray(view.players) ? view.players : []) {
      if (guards.length >= MAX_GUARD) break;
      if (p && p.alive && p.connected && p.invuln) guards.push({ id: String(p.id), me: String(p.id) === me, n: guards.length + 1 });
    }
    if (lastPushAt) interval = lerp(interval, clamp(t - lastPushAt, 16, 600), 0.2);
    lastPushAt = t;
    delay = clamp(interval * 1.45, DELAY_MIN, DELAY_MAX);
    const seen = new Set();
    for (const z of view.zombies) {
      seen.add(z.id);
      let e = ents.get(z.id);
      if (!e) {
        const boss = z.boss || null, type = z.type || null;
        e = {
          id: z.id, boss, type, s: boss ? boss.scale : type ? type.scale : 1, low: !!(type && type.low), hist: [], firstAt: t, riseAt: (z.flags & ZF.rise) ? t : -1e9,
          deadAt: z.dead ? t - FALL_MS : 0, walk: Math.random() * 6, prev: null, groanAt: t + GROAN_MIN * Math.random(), lastF: z.flags, hp: z.hpFrac, plate: z.plate || 0, flashAt: -1e9,
          fallDir: Math.random() < 0.5 ? 1 : -1
        };
        ents.set(z.id, e);
        if (z.flags & ZF.rise) play('zombie_rise', { pos: z.pos });
        if (boss) play('boss_roar', { pos: z.pos });
      }
      const f = z.flags;
      if ((f & ZF.dead) && !e.deadAt) { e.deadAt = t; play(e.boss ? 'boss_down' : 'zombie_die', { pos: z.pos }); }
      if ((f & ZF.rise) && !(e.lastF & ZF.rise)) e.riseAt = t;
      if ((f & ZF.wind) && !(e.lastF & ZF.wind) && !e.boss) play('zombie_attack', { pos: z.pos });
      if (z.hpFrac < e.hp - 1e-3 || (z.plate || 0) < e.plate - 1e-3) e.flashAt = t;
      e.hp = z.hpFrac;
      e.plate = z.plate || 0;
      // 갑옷(하드)이 깨졌다: 깃발이 막 꺼졌으면 조각이 튀는 효과(쓰러지며 꺼진 것은 빼고)
      if ((e.lastF & ZF.plate) && !(f & ZF.plate) && !(f & ZF.dead)) armorBreak(e, z, t);
      e.lastF = f;
      e.hist.push({ t, pos: z.pos, yaw: z.yaw, f });
      if (e.hist.length > 6) e.hist.shift();
    }
    for (const [id, e] of ents) if (!seen.has(id)) { if (!e.goneAt) e.goneAt = t; }
    bosses = view.bosses || []; bossAt = t;
    const vb = bosses.find((b) => b.def && b.def.veil);
    veilWant = vb ? vb.def.veil : null;
    if (trainCfg) {
      trainLast = view.train || null; trainAt = t;
      // 깬 스크린 도어 문짝(유리를 감춘다)과 금 간 문짝(금 무늬 단계). 번호는 맵의 breakable 번호
      trainBroken = new Set(view.broken || []); trainCracks = new Map(view.cracked || []);
    }
    projectiles = view.projectiles || []; projAt = t;
    hazards = view.hazards || []; hazAt = t;
    loot = view.loot || []; lootAt = t;
    if (lootFall.size) { const ids = new Set(loot.map((L) => L.id)); for (const id of lootFall.keys()) if (!ids.has(id)) lootFall.delete(id); }
    fields = view.fields || []; fieldAt = t;
    decoys = view.decoys || []; decoyAt = t;
    carsBurning = view.burning || []; carsAt = t;
    for (const x of view.fx || []) {
      if (seenFx.has(x.id)) continue;
      seenFx.add(x.id);
      if (x.ago > 400) continue;
      startFx(x);
    }
    if (seenFx.size > 400) { const keep = [...seenFx].slice(-200); seenFx.clear(); for (const k of keep) seenFx.add(k); }
  }

  /** 폭발·내려찍기 같은 한 번짜리 연출 */
  function startFx(x) {
    const p = x.pos;
    switch (x.kind) {
      case 'blast': case 'barrel': case 'bomber':
        if (fx && fx.explosion) fx.explosion(p, { radius: Math.max(2.5, x.r) });
        play('explosion', { pos: p });
        break;
      case 'slam': case 'nova': case 'shock':
        fxAnims.push({ kind: 'ring', pos: p, r: x.r, at: performance.now(), dur: x.kind === 'slam' ? 450 : 900, color: x.kind === 'shock' ? 0x6ff0ff : 0xffb27a });
        play(x.kind === 'shock' ? 'zap' : 'ground_slam', { pos: p });
        break;
      case 'scream': fxAnims.push({ kind: 'ring', pos: p, r: x.r, at: performance.now(), dur: 700, color: 0xdff4ff }); break;
      case 'reap':   // 사신의 회전 베기: 보라 고리 두 겹이 빠르게 퍼진다
        fxAnims.push({ kind: 'ring', pos: [p[0], p[1] - 1.25, p[2]], r: x.r, at: performance.now(), dur: 380, color: 0xd28cff });
        fxAnims.push({ kind: 'ring', pos: [p[0], p[1] - 1.25, p[2]], r: x.r * 1.1, at: performance.now(), dur: 650, color: 0xb04cff });
        play('katana_heavy', { pos: p });
        break;
      case 'summon': fxAnims.push({ kind: 'ring', pos: p, r: x.r + 1, at: performance.now(), dur: 900, color: 0x8a5cff }); break;
      case 'heal': fxAnims.push({ kind: 'ring', pos: p, r: x.r, at: performance.now(), dur: 800, color: 0x5cffb0 }); break;
      case 'blink': fxAnims.push({ kind: 'ring', pos: p, r: 1.4, at: performance.now(), dur: 380, color: 0xb36bff }); break;
      case 'chain': fxAnims.push({ kind: 'ring', pos: p, r: x.r, at: performance.now(), dur: 420, color: 0xffd36b }); if (fx && fx.explosion) fx.explosion(p, { radius: 2 }); break;
      case 'splat': if (fx && fx.impact) fx.impact(p, [0, 1, 0], 'grass'); play('acid_splash', { pos: p }); break;
      case 'decoy': fxAnims.push({ kind: 'ring', pos: p, r: 2.2, at: performance.now(), dur: 600, color: 0x5ee8ff }); break;
      case 'decoyEnd': fxAnims.push({ kind: 'ring', pos: p, r: 1.8, at: performance.now(), dur: 500, color: 0x9ff4ff }); break;
      case 'car': carBoom(p, x.r, performance.now()); break;
      default: break;
    }
  }

  /* ---------- 갑옷 깨짐(하드) ---------- */
  const SHARD_MS = 1100;   // 조각이 보이는 시간
  const SHARD_G = -14;     // 조각이 떨어지는 중력(m/s²)
  const SH_M = new THREE.Matrix4(), SH_Q = new THREE.Quaternion(), SH_E = new THREE.Euler(), SH_P = new THREE.Vector3(), SH_S = new THREE.Vector3();
  /** 갑옷이 깨지는 순간: 가슴판·등판·투구·챙과 작은 강철 조각이 사방으로 튀어 떨어지고, 쇳소리·불똥·강철빛 고리 */
  function armorBreak(e, z, t) {
    const s = e.s, p = z.pos, yaw = z.yaw;
    const fx0 = -Math.sin(yaw), fz0 = -Math.cos(yaw);   // 좀비가 바라보는 쪽(모형의 앞 = -z)
    const add = (fwd, up, vx, vy, vz, w, h, d, hex) => {
      const y0 = p[1] + up * s;
      const vY = vy + Math.random() * 1.5;
      shards.push({
        x: p[0] + fx0 * fwd * s, y: y0, z: p[2] + fz0 * fwd * s, vx: vx + (Math.random() - 0.5) * 2, vy: vY, vz: vz + (Math.random() - 0.5) * 2,
        tl: (vY + Math.sqrt(vY * vY - 2 * SHARD_G * (y0 - p[1]))) / -SHARD_G,   // 바닥(발 높이)에 닿는 시각(s)
        yaw, sx: (Math.random() - 0.5) * 16, sz: (Math.random() - 0.5) * 16, w: w * s, h: h * s, d: d * s, hex, at: t, floor: p[1]
      });
    };
    add(0.18, 1.2, fx0 * 3.2, 3, fz0 * 3.2, 0.6, 0.56, 0.06, 0x8a96a3);     // 가슴판은 앞으로
    add(-0.18, 1.2, -fx0 * 3.2, 3, -fz0 * 3.2, 0.6, 0.56, 0.06, 0x8a96a3);  // 등판은 뒤로
    add(0, 1.81, 0, 5.5, 0, 0.37, 0.1, 0.37, 0xa7b2bd);                      // 투구는 위로
    add(0.27, 1.77, fx0 * 2, 4, fz0 * 2, 0.37, 0.04, 0.08, 0xa7b2bd);         // 챙
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      add(0, 1.1 + Math.random() * 0.5, Math.cos(a) * 4, 2.5, Math.sin(a) * 4, 0.14, 0.1, 0.03, 0x9aa6b2);
    }
    const chest = [p[0], p[1] + 1.3 * s, p[2]];
    if (fx && fx.impact) {
      fx.impact(chest, [fx0, 0.4, fz0], 'steel', { decal: false });
      fx.impact(chest, [-fx0, 0.4, -fz0], 'steel', { decal: false });
    }
    fxAnims.push({ kind: 'ring', pos: [p[0], p[1], p[2]], r: 1.8, at: t, dur: 420, color: 0xbfd6ff });
    play('katana_hit', { pos: chest });
  }
  // 부서지는 자판기의 몸통 색(맵 재질 이름 → 색). 모르는 재질은 쇠붙이 회색
  const PROP_HEX = { container_red: 0xb8322a, white: 0xe9ecef, yellow: 0xe8c23a, steel: 0x8a96a3, paint_red: 0xb3202a, paint_white: 0xe9ebec };
  const PROP_SHARD_MS = 2600;   // 자판기 조각은 갑옷 조각보다 오래 바닥에 남았다가 사라진다
  /**
   * 자판기가 부서지는 순간: 옆판·앞판이 쓰러지듯 튀고, 진열창 유리 조각과 색색 음료 캔이 쏟아진다.
   * 유리 깨지는 소리·쿵 소리, 불똥, 금빛 고리(무적의 방패가 떨어졌다는 신호). ev = { x, y, z, w, h, d, mat }(바닥 가운데·크기)
   */
  function propBreak(ev, t) {
    const x = +ev.x, y = +ev.y, z = +ev.z, w = Math.max(0.3, +ev.w || 1), h = Math.max(0.3, +ev.h || 1.9), d = Math.max(0.3, +ev.d || 1);
    if (![x, y, z].every(Number.isFinite)) return;
    if (ev.mat === 'glass') { glassBreak(x, y, z, +ev.w || 0.1, +ev.h || 2, +ev.d || 0.1, t); return; }
    const body = PROP_HEX[ev.mat] || 0x8a8f96;
    const add = (ox, oy, oz, vx, vy, vz, sw, sh, sd, hex) => {
      const y0 = y + oy, vY = vy + Math.random() * 1.2;
      shards.push({
        x: x + ox, y: y0, z: z + oz, vx: vx + (Math.random() - 0.5) * 1.5, vy: vY, vz: vz + (Math.random() - 0.5) * 1.5,
        tl: (vY + Math.sqrt(vY * vY - 2 * SHARD_G * Math.max(0, y0 - y))) / -SHARD_G,
        yaw: Math.random() * Math.PI * 2, sx: (Math.random() - 0.5) * 9, sz: (Math.random() - 0.5) * 9, w: sw, h: sh, d: sd, hex, at: t, floor: y, life: PROP_SHARD_MS
      });
    };
    // 몸통 판 넷(양옆·앞·뒤)은 무겁게 바깥으로 넘어지고, 위판은 높이 튄다
    add(-w / 2, h * 0.5, 0, -2.2, 1.5, 0, 0.06, h * 0.8, d * 0.9, body);
    add(w / 2, h * 0.5, 0, 2.2, 1.5, 0, 0.06, h * 0.8, d * 0.9, body);
    add(0, h * 0.5, -d / 2, 0, 1.5, -2.2, w * 0.9, h * 0.8, 0.06, body);
    add(0, h * 0.5, d / 2, 0, 1.5, 2.2, w * 0.9, h * 0.8, 0.06, body);
    add(0, h, 0, 0, 4.5, 0, w * 0.9, 0.08, d * 0.9, 0x2c3138);
    // 진열창 유리 조각(옅은 하늘색)과 음료 캔(빨강·노랑·분홍·파랑)이 사방으로 쏟아진다
    const cans = [0xd23a2c, 0xf0c43a, 0xff5ab4, 0x3a8ef0];
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 3;
      add(0, h * (0.45 + Math.random() * 0.4), 0, Math.cos(a) * sp, 2 + Math.random() * 2, Math.sin(a) * sp, 0.12, 0.16, 0.12, cans[i % cans.length]);
    }
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 3;
      add(0, h * (0.5 + Math.random() * 0.4), 0, Math.cos(a) * sp, 2.5 + Math.random() * 2, Math.sin(a) * sp, 0.16 + Math.random() * 0.1, 0.12, 0.02, 0xbfe8ff);
    }
    const mid = [x, y + h * 0.6, z];
    if (fx && fx.impact) {
      fx.impact(mid, [1, 0.4, 0], 'glass', { decal: false });
      fx.impact(mid, [-1, 0.4, 0], 'steel', { decal: false });
      fx.impact(mid, [0, 0.4, 1], 'steel', { decal: false });
    }
    fxAnims.push({ kind: 'ring', pos: [x, y, z], r: 2.2, at: t, dur: 600, color: 0xffd23a });
    play('ice_crack', { pos: mid });
    play('ground_slam', { pos: mid });
  }
  /**
   * 유리판(스크린 도어·승강로)이 깨지는 순간: 판 넓이에 비례한 유리 조각이 판 전체에서 양쪽으로 쏟아져 바닥에 흩어지고, 깨지는 소리가 난다.
   * (x, y, z) = 판 아래 가운데, w·h·d = 판 크기(얇은 쪽이 판 두께)
   */
  function glassBreak(x, y, z, w, h, d, t) {
    const alongX = w >= d, span = alongX ? w : d;
    const n = Math.min(40, Math.max(12, Math.round(span * h * 2.2)));
    for (let i = 0; i < n; i++) {
      const u = (Math.random() - 0.5) * span, v = Math.random() * h, side = Math.random() < 0.5 ? -1 : 1, out = side * (0.4 + Math.random() * 1.6);
      const ox = alongX ? u : 0, oz = alongX ? 0 : u, vx = alongX ? (Math.random() - 0.5) * 0.8 : out, vz = alongX ? out : (Math.random() - 0.5) * 0.8;
      const y0 = y + v, vy = Math.random() * 1.2;
      shards.push({
        x: x + ox, y: y0, z: z + oz, vx, vy, vz,
        tl: (vy + Math.sqrt(vy * vy - 2 * SHARD_G * Math.max(0, y0 - y))) / -SHARD_G,
        yaw: Math.random() * Math.PI * 2, sx: (Math.random() - 0.5) * 12, sz: (Math.random() - 0.5) * 12,
        w: 0.06 + Math.random() * 0.16, h: 0.05 + Math.random() * 0.14, d: 0.012, hex: Math.random() < 0.7 ? 0xcfeeff : 0x9fd4ee, at: t, floor: y, life: PROP_SHARD_MS
      });
    }
    const mid = [x, y + Math.min(h, 2.4) * 0.5, z];
    if (fx && fx.impact) for (const s of [-1, 1]) fx.impact(mid, alongX ? [0, 0.3, s] : [s, 0.3, 0], 'glass', { decal: false });
    play('ice_crack', { pos: mid });
  }
  /**
   * 자동차가 터지는 순간(스냅샷 fx 'car'): 큰 폭발과 두 덩이 불덩이, 주황 충격 고리, 사방으로 튀는 검게 탄 차체 조각, 큰 폭발음.
   * p = 차 가운데(바닥 + 0.6 m), r = 피해 반경
   */
  function carBoom(p, r, t) {
    if (!Array.isArray(p) || !p.every(Number.isFinite)) return;
    const R0 = Math.max(3, +r || 7);
    if (fx && fx.explosion) {
      fx.explosion(p, { radius: R0 });
      fx.explosion([p[0] + 0.9, p[1] + 0.8, p[2] - 0.5], { radius: R0 * 0.5 });
      fx.explosion([p[0] - 0.9, p[1] + 0.6, p[2] + 0.5], { radius: R0 * 0.5 });
    }
    fxAnims.push({ kind: 'ring', pos: [p[0], p[1] - 0.55, p[2]], r: R0, at: t, dur: 700, color: 0xff7a2a });
    const floor = p[1] - 0.6;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 6, y0 = p[1] + Math.random() * 0.8, vy = 4 + Math.random() * 5;
      shards.push({
        x: p[0], y: y0, z: p[2], vx: Math.cos(a) * sp, vy, vz: Math.sin(a) * sp,
        tl: (vy + Math.sqrt(vy * vy - 2 * SHARD_G * Math.max(0, y0 - floor))) / -SHARD_G,
        yaw: Math.random() * Math.PI * 2, sx: (Math.random() - 0.5) * 10, sz: (Math.random() - 0.5) * 10,
        w: 0.18 + Math.random() * 0.4, h: 0.04 + Math.random() * 0.08, d: 0.14 + Math.random() * 0.3,
        hex: Math.random() < 0.75 ? 0x1d1a18 : 0x3a2c22, at: t, floor, life: PROP_SHARD_MS
      });
    }
    play('bomb_explode', { pos: p });
    play('explosion', { pos: p });
  }
  /** 튀는 갑옷·자판기 조각을 좀비 부위 풀(arm 상자)에 그린다. 바닥에 닿으면 멈추고 끝 0.25초 동안 줄어 사라진다 */
  function drawShards(now) {
    for (let i = shards.length - 1; i >= 0; i--) {
      const a = shards[i];
      const ms = now - a.at, life = a.life || SHARD_MS;
      if (ms >= life) { shards.splice(i, 1); continue; }
      if (ms < 0) continue;
      const k = ms / 1000, kk = Math.min(k, a.tl);
      const y = k < a.tl ? a.y + a.vy * k + 0.5 * SHARD_G * k * k : a.floor + 0.03;
      const f = Math.min(1, (life - ms) / 250);
      SH_P.set(a.x + a.vx * kk, y, a.z + a.vz * kk);
      SH_Q.setFromEuler(SH_E.set(a.sx * kk, a.yaw, a.sz * kk, 'YXZ'));
      SH_S.set((a.w / GEAR_UNIT.arm[0]) * f, (a.h / GEAR_UNIT.arm[1]) * f, (a.d / GEAR_UNIT.arm[2]) * f);
      put('arm', SH_M.compose(SH_P, SH_Q, SH_S), C.setHex(a.hex));
    }
  }

  /** 방장 이벤트 중 화면 연출이 필요한 것(스킬 예고 소리·성남·보스 등장) */
  function event(ev) {
    if (!active || !ev) return;
    if (ev.type === 'propBreak') { propBreak(ev, performance.now()); return; }
    if (ev.type === 'propCrack') { play('ice_crack', { pos: [+ev.x, +ev.y, +ev.z], gain: 0.35 + 0.15 * (+ev.lv || 1) }); return; }
    if (ev.type === 'carFire') { play('flame', { pos: [+ev.x, +ev.y, +ev.z] }); return; }
    if (ev.type === 'yasuo' && Array.isArray(ev.pos)) {
      // 어느 검사의 검: 회오리(앞으로 날아가는 고리 기둥), 공중 연타 시작(큰 고리)·착지(작은 고리)
      if (ev.kind === 'tornado') {
        fxAnims.push({ kind: 'tornado', pos: ev.pos, dir: Array.isArray(ev.dir) ? ev.dir : [0, 0, -1], r: 1.2, at: performance.now(), dur: ev.ms || 900, color: 0xbdeeff });
        play('katana_swing', { pos: ev.pos });
      } else {
        fxAnims.push({ kind: 'ring', pos: ev.pos, r: ev.kind === 'ult' ? 2 : 1.2, at: performance.now(), dur: 500, color: 0x9edbff });
        if (ev.kind === 'ult') {
          play('katana_heavy', { pos: ev.pos });
          // 칼날 폭풍: 보스 가슴(ev.at)을 가운데로 공중 연타 동안 칼날이 휘몰아치고, 타격마다 고리가 퍼진다
          const c = Array.isArray(ev.at) ? ev.at : ev.pos;
          fxAnims.push({ kind: 'blades', pos: c.slice(), g: Number.isFinite(ev.g) ? ev.g : c[1] - 1.1, r: ev.r || 6, at: performance.now(), dur: ev.ms || 2000, seed: Math.random() * 1000, done: 0, color: 0xbfe9ff });
        }
      }
      return;
    }
    if (ev.type === 'skill') {
      const e = ents.get(ev.z);
      const pos = e && e.hist.length ? e.hist[e.hist.length - 1].pos : null;
      play(ev.kind === 'chain' ? 'zap' : ev.kind === 'volley' && ev.boss === 'frost' ? 'ice_crack' : 'boss_skill', pos ? { pos } : undefined);
    } else if (ev.type === 'enrage' || ev.type === 'bossFlight') {
      const e = ents.get(ev.z);
      if (e && e.hist.length) play('boss_roar', { pos: e.hist[e.hist.length - 1].pos });
    } else if (ev.type === 'bossSpawn') {
      // 등장 포효는 처음 보는 보스 행에서 낸다(push)
    }
  }

  /** 내 사격이 이 좀비를 맞혔다(방장 확인 전, 번쩍임만) */
  function noteHit(id) { myHits.set(zombieNumber(id), performance.now()); }
  const zombieNumber = (v) => { const s = String(v); return s[0] === 'z' ? Number(s.slice(1)) | 0 : Number(s) | 0; };

  /* ---------- 보간 ---------- */
  function sample(e, rt) {
    const h = e.hist;
    if (!h.length) return null;
    if (rt <= h[0].t) return { pos: h[0].pos.slice(), yaw: h[0].yaw, f: h[0].f };
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1], b = h[i];
      if (rt >= a.t && rt <= b.t) {
        const u = b.t > a.t ? (rt - a.t) / (b.t - a.t) : 1;
        // 순간이동(방장이 다시 내보냄·보스 순간이동)은 보간하지 않는다
        const jump = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]) > 6;
        const k = jump ? (u < 0.5 ? 0 : 1) : u;
        return { pos: [lerp(a.pos[0], b.pos[0], k), lerp(a.pos[1], b.pos[1], k), lerp(a.pos[2], b.pos[2], k)], yaw: lerpAngle(a.yaw, b.yaw, k), f: b.f };
      }
    }
    const last = h[h.length - 1];
    if (h.length >= 2 && !(last.f & ZF.dead)) {
      const prev = h[h.length - 2];
      const span = Math.max(16, last.t - prev.t);
      const ex = Math.min(EXTRAP_MS, rt - last.t) / span;
      if (Math.hypot(last.pos[0] - prev.pos[0], last.pos[2] - prev.pos[2]) < 6) {
        return { pos: [last.pos[0] + (last.pos[0] - prev.pos[0]) * ex, last.pos[1], last.pos[2] + (last.pos[2] - prev.pos[2]) * ex], yaw: last.yaw, f: last.f };
      }
    }
    return { pos: last.pos.slice(), yaw: last.yaw, f: last.f };
  }

  /* ---------- 그리기 ---------- */
  let ni = { leg: 0, torso: 0, head: 0, arm: 0, eye: 0, pad: 0, rod: 0 };
  function put(part, m, color) {
    const mesh = parts[part];
    const i = ni[part]++;
    if (i >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, color);
  }
  function partM(base, x, y, z, rx, ry, rz, offY = 0, offZ = 0) {
    T.makeTranslation(x, y, z);
    Rm.makeRotationFromEuler(tmpE.set(rx, ry, rz, 'YXZ'));
    P.copy(base).multiply(T).multiply(Rm);
    if (offY || offZ) { T.makeTranslation(0, offY, offZ); P.multiply(T); }
    return P;
  }
  const tmpE = new THREE.Euler();

  /* ---------- 소품·의상: 워커 말고 종류·보스마다 능력에 맞게. 부위 풀(arm 상자·pad 뿔·eye 빛·rod 원통)에 크기만 바꿔 얹는다 ---------- */
  const GEAR_UNIT = Object.freeze({ arm: [0.14, 0.14, 0.62], pad: [0.24, 0.34, 0.24], eye: [0.07, 0.045, 0.03], rod: [1, 1, 1] });
  // 이번 좀비의 부위 기준 행렬(부위 가운데). 소품은 이 기준을 따라 걷기·넘어짐·솟아오름·크기를 그대로 받는다
  const HM = new THREE.Matrix4(), TM = new THREE.Matrix4(), LA = new THREE.Matrix4(), RA = new THREE.Matrix4(), LL = new THREE.Matrix4(), RL = new THREE.Matrix4();
  const GM = new THREE.Matrix4(), GM2 = new THREE.Matrix4();
  const HALF_PI = Math.PI / 2;
  let gFrozen = false, gFlash = false, gPlate = false, gAir = false;
  /** frame 기준 (x, y, z)에 회전(rx, ry, rz)·크기(w, h, d m)로 소품 하나. 빛나는 조각(eye 풀)은 얼음·번쩍임 색을 받지 않는다 */
  function gear(part, frame, x, y, z, rx, ry, rz, w, h, d, hex) {
    const u = GEAR_UNIT[part];
    C.setHex(hex);
    if (part !== 'eye') {
      if (gFrozen) C.lerp(C2.setHex(0xa8e6ff), 0.5);
      if (gFlash) C.lerp(C2.setHex(0xffffff), 0.6);
    }
    put(part, partM(frame, x, y, z, rx, ry, rz).multiply(S.makeScale(w / u[0], h / u[1], d / u[2])), C);
  }
  function drawPlate(hasTorso = true) {
    if (!gPlate) return;
    if (hasTorso) {
      gear('arm', TM, 0, 0.02, -0.18, 0, 0, 0, 0.6, 0.56, 0.06, 0x8a96a3);
      gear('arm', TM, 0, 0.02, 0.18, 0, 0, 0, 0.6, 0.56, 0.06, 0x8a96a3);
    }
    gear('arm', HM, 0, 0.14, 0, 0, 0, 0, 0.37, 0.1, 0.37, 0xa7b2bd);
    gear('arm', HM, 0, 0.1, -0.19, 0, 0, 0, 0.37, 0.04, 0.08, 0xa7b2bd);
  }

  /** 기준 행렬(HM 머리·TM 몸통·LA/RA 팔·LL/RL 다리, 크롤러·비행 좀비는 그 자세의 부위)을 채운 뒤 부른다. 쓰러지면 빛나는 조각은 꺼진다 */
  function drawGear(e, now, dead, wind) {
    const id = e.boss ? e.boss.id : e.type ? e.type.id : null;
    const lit = !dead;
    drawPlate();
    switch (id) {
      case 'dragon': {   // 전설의 용: 뒤로 휜 뿔 둘, 앞으로 나온 주둥이(숨결 예고면 입속이 달아오른다), 배 비늘판, 등 가시 넷, 펄럭이는 박쥐 날개 둘, 흔들리는 꼬리 넷 마디
        gear('pad', HM, -0.12, 0.22, 0.1, 0.7, 0, 0.25, 0.08, 0.32, 0.08, 0xe8d8b0);
        gear('pad', HM, 0.12, 0.22, 0.1, 0.7, 0, -0.25, 0.08, 0.32, 0.08, 0xe8d8b0);
        gear('arm', HM, 0, -0.06, -0.27, 0, 0, 0, 0.26, 0.16, 0.26, 0x6a1a12);
        if (lit) gear('eye', HM, 0, -0.1, -0.4, 0, 0, 0, 0.16, 0.05, 0.02, wind || gAir ? (Math.sin(now * 0.04) > 0 ? 0xffe27a : 0xff6a1a) : 0x5a1a0a);
        gear('arm', TM, 0, -0.02, -0.175, 0, 0, 0, 0.42, 0.62, 0.03, 0xd89a4a);
        for (let i = 0; i < 4; i++) gear('pad', TM, 0, 0.3 - i * 0.2, 0.2, 1.1, 0, 0, 0.07, 0.16, 0.07, 0xd8b070);
        // 날아오르면(ZF.air) 날개를 크게 펴고 빠르게 퍼덕인다
        const flap = gAir ? Math.sin(now * 0.012) * 0.6 : Math.sin(now * 0.004) * 0.3, ws = gAir ? 1.4 : 1;
        for (let sd = -1; sd <= 1; sd += 2) {
          gear('arm', TM, sd * 0.6 * ws, 0.3, 0.25, 0, -sd * 0.35, sd * (0.35 + flap), 0.95 * ws, 0.06, 0.06, 0x2a0c08);
          gear('arm', TM, sd * 0.6 * ws, 0.05, 0.27, 0, -sd * 0.35, sd * (0.35 + flap), 0.9 * ws, 0.5 * ws, 0.025, 0x4a1410);
        }
        for (let i = 0; i < 4; i++) {
          const sw = Math.sin(now * 0.003 - i * 0.6) * 0.1 * i;
          gear('arm', TM, sw, -0.38 - i * 0.05, 0.35 + i * 0.3, 0.2, sw, 0, 0.22 - i * 0.04, 0.17 - i * 0.03, 0.34, i === 3 ? 0xd8b070 : 0x7a1e14);
        }
        break;
      }
      case 'cyclone': {  // 회오리 보스: 몸통을 감아 도는 바람 띠 셋, 머리 위에서 도는 소용돌이 뿔
        for (let i = 0; i < 3; i++) {
          const a = now * 0.006 + i * 2.094;
          gear('arm', TM, Math.cos(a) * 0.42, -0.2 + i * 0.25, Math.sin(a) * 0.42, 0, -a, 0, 0.08, 0.06, 0.5, 0xcfefff);
        }
        gear('pad', HM, 0, 0.3, 0, 0, now * 0.01, 0, 0.18, 0.3, 0.18, 0x9fb8d4);
        break;
      }
      case 'jiangshi': { // 강시: 청나라 관모(둥근 챙·꼭지 구슬), 이마에 붙은 노란 부적(붉은 글씨), 남색 관복의 가슴 흉배
        gear('rod', HM, 0, 0.19, 0.01, 0, 0, 0, 0.42, 0.06, 0.42, 0x15151c);
        gear('rod', HM, 0, 0.26, 0.01, 0, 0, 0, 0.28, 0.12, 0.28, 0x15151c);
        gear('arm', HM, 0, 0.36, 0.01, 0, 0, 0, 0.06, 0.06, 0.06, 0xc8281e);
        gear('arm', HM, 0, 0.0, -0.172, -0.08, 0, 0, 0.11, 0.3, 0.012, 0xf2d33a);
        gear('arm', HM, 0, 0.02, -0.18, -0.08, 0, 0, 0.03, 0.2, 0.01, 0xc8281e);
        gear('arm', TM, 0, 0.04, -0.17, 0, 0, 0, 0.26, 0.26, 0.02, 0xc9a23a);
        break;
      }
      case 'stinker': {  // 썩은내 독가스 좀비: 부풀어 오른 연두빛 배, 등에 멘 녹슨 가스통과 새는 관, 머리 둘레로 피어오르는 연두 독기 셋
        gear('arm', TM, 0, -0.12, -0.2, 0.15, 0, 0, 0.46, 0.4, 0.14, 0x8fa64a);
        gear('rod', TM, 0, 0.05, 0.27, 0, 0, 0, 0.26, 0.5, 0.26, 0x6b5a3a);
        gear('rod', TM, 0.12, 0.33, 0.24, 0.6, 0, 0, 0.05, 0.3, 0.05, 0x4a4a42);
        if (lit) {
          for (let i = 0; i < 3; i++) {
            const k = ((now * 0.0006 + i / 3) % 1);
            gear('eye', HM, Math.sin(i * 2.1 + now * 0.002) * 0.22, 0.15 + k * 0.5, Math.cos(i * 2.1) * 0.12, 0, 0, 0, 0.09 + k * 0.12, 0.09 + k * 0.12, 0.09 + k * 0.12, 0xb4e06a);
          }
        }
        break;
      }
      case 'runner': {   // 빨간 땀띠(뒤로 날리는 끈)·트랙 재킷 옆줄·흰 운동화
        gear('arm', HM, 0, 0.09, 0, 0, 0, 0, 0.35, 0.06, 0.35, 0xd8342c);
        gear('arm', HM, 0.05, 0.07, 0.26, 0.45 + Math.sin(now * 0.025 + e.walk) * 0.25, 0, 0, 0.07, 0.03, 0.2, 0xd8342c);
        gear('arm', TM, -0.275, 0, 0, 0, 0, 0, 0.03, 0.62, 0.08, 0xf2f2f2);
        gear('arm', TM, 0.275, 0, 0, 0, 0, 0, 0.03, 0.62, 0.08, 0xf2f2f2);
        gear('arm', LL, 0, -0.38, -0.04, 0, 0, 0, 0.23, 0.11, 0.32, 0xeeeeee);
        gear('arm', RL, 0, -0.38, -0.04, 0, 0, 0, 0.23, 0.11, 0.32, 0xeeeeee);
        break;
      }
      case 'brute': {    // 노란 안전모·쇠 어깨판
        gear('rod', HM, 0, 0.185, -0.02, 0, 0, 0, 0.5, 0.035, 0.5, 0xf2c12e);
        gear('rod', HM, 0, 0.25, 0, 0, 0, 0, 0.36, 0.13, 0.36, 0xf2c12e);
        gear('arm', TM, -0.3, 0.33, 0, 0, 0, 0.35, 0.3, 0.07, 0.4, 0x5d6168);
        gear('arm', TM, 0.3, 0.33, 0, 0, 0, -0.35, 0.3, 0.07, 0.4, 0x5d6168);
        break;
      }
      case 'spitter': {  // 부푼 목 주머니(침 뱉기 예고면 크게 부푼다)·등에 빛나는 고름 혹
        const k = wind ? 1.3 + Math.sin(now * 0.03) * 0.1 : 1 + Math.sin(now * 0.006) * 0.06;
        gear('rod', HM, 0, -0.19, -0.08, 0, 0, 0, 0.26 * k, 0.16 * k, 0.24 * k, 0xb6f04a);
        if (lit) {
          gear('eye', TM, -0.12, 0.1, 0.17, 0.3, 0.4, 0, 0.11 * k, 0.11 * k, 0.06, 0x9dff4a);
          gear('eye', TM, 0.11, -0.1, 0.17, -0.2, -0.3, 0, 0.09 * k, 0.09 * k, 0.06, 0x9dff4a);
        }
        break;
      }
      case 'bomber': {   // 다이너마이트 셋을 묶은 조끼, 가운데 도화선 불꽃이 깜박인다(예고면 빨리)
        gear('rod', TM, -0.15, 0, -0.2, 0, 0, 0, 0.09, 0.38, 0.09, 0xc8281e);
        gear('rod', TM, 0, 0, -0.2, 0, 0, 0, 0.09, 0.38, 0.09, 0xc8281e);
        gear('rod', TM, 0.15, 0, -0.2, 0, 0, 0, 0.09, 0.38, 0.09, 0xc8281e);
        gear('arm', TM, 0, 0.02, -0.03, 0, 0, 0, 0.58, 0.08, 0.46, 0x3a2a1a);
        if (lit) gear('eye', TM, 0, 0.23, -0.2, 0, 0, 0, 0.06, 0.06, 0.06, Math.sin(now * (wind ? 0.045 : 0.012)) > 0 ? 0xff3a1a : 0x5a1a0a);
        break;
      }
      case 'crawler': {  // 손끝 뼈 발톱 둘씩, 위를 보는 등에 뼈 가시 셋
        gear('pad', LA, -0.04, 0, -0.37, -HALF_PI, 0, 0, 0.05, 0.14, 0.05, 0xe8e0c8);
        gear('pad', LA, 0.04, 0, -0.37, -HALF_PI, 0, 0, 0.05, 0.14, 0.05, 0xe8e0c8);
        gear('pad', RA, -0.04, 0, -0.37, -HALF_PI, 0, 0, 0.05, 0.14, 0.05, 0xe8e0c8);
        gear('pad', RA, 0.04, 0, -0.37, -HALF_PI, 0, 0, 0.05, 0.14, 0.05, 0xe8e0c8);
        gear('pad', TM, 0, -0.18, 0.24, HALF_PI, 0, 0, 0.08, 0.16, 0.08, 0xd8ccb0);
        gear('pad', TM, 0, 0, 0.24, HALF_PI, 0, 0, 0.09, 0.19, 0.09, 0xd8ccb0);
        gear('pad', TM, 0, 0.18, 0.24, HALF_PI, 0, 0, 0.08, 0.16, 0.08, 0xd8ccb0);
        break;
      }
      case 'flyer': {    // 이마에 올린 비행 고글, 날개(팔) 뒤로 늘어진 찢어진 막
        gear('arm', HM, 0, 0.13, 0, 0, 0, 0, 0.34, 0.05, 0.34, 0x5a3a22);
        gear('rod', HM, -0.075, 0.13, -0.17, HALF_PI, 0, 0, 0.1, 0.05, 0.1, 0x9fd8ff);
        gear('rod', HM, 0.075, 0.13, -0.17, HALF_PI, 0, 0, 0.1, 0.05, 0.1, 0x9fd8ff);
        gear('arm', LA, -0.2, -0.04, 0.08, 0, 0, 0, 0.3, 0.025, 1.2, 0x2c3050);
        gear('arm', RA, 0.2, -0.04, 0.08, 0, 0, 0, 0.3, 0.025, 1.2, 0x2c3050);
        break;
      }
      case 'grabber': {  // 가슴에 엇갈린 가죽 멜빵, 등에 사슬 감는 윈치 드럼
        gear('arm', TM, 0, 0.02, -0.175, 0, 0, 0.62, 0.08, 0.8, 0.03, 0x2e2620);
        gear('arm', TM, 0, 0.02, -0.182, 0, 0, -0.62, 0.08, 0.8, 0.03, 0x2e2620);
        gear('rod', TM, 0, 0.12, 0.3, 0, 0, HALF_PI, 0.3, 0.46, 0.3, 0x7a6a50);
        break;
      }
      case 'witch': {    // 뾰족 모자, 왼손에 저주 물약 병(던지기 예고면 밝게)
        gear('rod', HM, 0, 0.185, 0, 0, 0, 0, 0.58, 0.03, 0.58, 0x1d1226);
        gear('pad', HM, 0, 0.43, 0.03, 0.25, 0, 0, 0.34, 0.48, 0.34, 0x241730);
        if (lit) {
          gear('eye', LA, 0, -0.12, -0.33, 0, 0, 0, 0.12, 0.13, 0.12, wind ? 0xe080ff : 0xb04cff);
          gear('rod', LA, 0, -0.03, -0.33, 0, 0, 0, 0.05, 0.06, 0.05, 0x8a6a4a);
        }
        break;
      }
      case 'butcher': {  // 피 묻은 앞치마, 오른손에 쇠갈고리
        gear('arm', TM, 0, -0.22, -0.175, 0, 0, 0, 0.46, 0.82, 0.025, 0xc9b9a6);
        gear('arm', TM, 0.08, -0.3, -0.19, 0, 0, 0.3, 0.16, 0.12, 0.01, 0x7a1a14);
        gear('rod', RA, 0, -0.2, -0.31, 0, 0, 0, 0.05, 0.42, 0.05, 0x8a8f96);
        gear('pad', RA, 0, -0.37, -0.38, -0.9, 0, 0, 0.06, 0.18, 0.06, 0x8a8f96);
        break;
      }
      case 'plague': {   // 등에 빛나는 산성 주머니 셋(쓰러지면 어두워진다)
        const k = 1 + Math.sin(now * 0.005) * 0.08, sac = lit ? e.boss.accent : 0x2f4a12;
        gear('eye', TM, -0.14, 0.12, 0.22, 0, 0.3, 0.2, 0.2 * k, 0.2 * k, 0.14 * k, sac);
        gear('eye', TM, 0.15, 0.04, 0.21, 0, -0.3, -0.2, 0.17 * k, 0.17 * k, 0.12 * k, sac);
        gear('eye', TM, 0, -0.16, 0.2, 0, 0, 0, 0.15 * k, 0.15 * k, 0.1 * k, sac);
        break;
      }
      case 'titan': {    // 가슴·등 철판, 투구와 코 가리개
        gear('arm', TM, 0, 0.04, -0.185, 0, 0, 0, 0.6, 0.52, 0.05, 0x8a949e);
        gear('arm', TM, 0, 0.04, 0.185, 0, 0, 0, 0.6, 0.52, 0.05, 0x7a848e);
        gear('arm', HM, 0, 0.15, 0, 0, 0, 0, 0.38, 0.14, 0.38, 0x8a949e);
        gear('arm', HM, 0, -0.01, -0.175, 0, 0, 0, 0.05, 0.14, 0.03, 0x8a949e);
        break;
      }
      case 'stalker': {  // 뾰족한 두건과 뒤로 날리는 망토
        gear('arm', HM, 0, 0.2, 0.02, 0, 0, 0, 0.4, 0.07, 0.4, 0x17121f);
        gear('arm', HM, 0, 0, 0.19, 0, 0, 0, 0.4, 0.44, 0.05, 0x17121f);
        gear('arm', HM, -0.185, 0, 0, 0, 0, 0, 0.04, 0.44, 0.38, 0x17121f);
        gear('arm', HM, 0.185, 0, 0, 0, 0, 0, 0.04, 0.44, 0.38, 0x17121f);
        gear('pad', HM, 0, 0.17, 0.27, 1.2, 0, 0, 0.14, 0.24, 0.14, 0x17121f);
        gear('arm', TM, 0, -0.32, 0.2, -0.12 - Math.abs(Math.sin(e.walk)) * 0.12, 0, 0, 0.58, 1.0, 0.04, 0x1e1728);
        break;
      }
      case 'researcher': {   // 핵심 연구원: 무릎까지 오는 흰 실험복(앞자락 둘·등판·깃), 둥근 안경, 출입증, 오른손의 초록빛 시약병
        gear('arm', TM, -0.16, -0.36, -0.17, 0, 0, 0, 0.24, 1.15, 0.03, 0xeeeeea);
        gear('arm', TM, 0.16, -0.36, -0.17, 0, 0, 0, 0.24, 1.15, 0.03, 0xeeeeea);
        gear('arm', TM, 0, -0.36, 0.17, -0.06 - Math.abs(Math.sin(e.walk)) * 0.08, 0, 0, 0.58, 1.15, 0.03, 0xe4e4df);
        gear('arm', TM, -0.29, -0.36, 0, 0, 0, 0, 0.03, 1.15, 0.33, 0xe4e4df);
        gear('arm', TM, 0.29, -0.36, 0, 0, 0, 0, 0.03, 1.15, 0.33, 0xe4e4df);
        gear('arm', TM, 0, 0.31, -0.1, 0.5, 0, 0, 0.5, 0.06, 0.14, 0xffffff);
        gear('arm', TM, 0.17, 0.12, -0.19, 0, 0, 0, 0.08, 0.1, 0.02, 0x3a7bd5);
        gear('arm', HM, 0, 0.04, -0.17, 0, 0, 0, 0.3, 0.02, 0.02, 0x222222);
        gear('arm', HM, -0.075, 0.04, -0.175, 0, 0, 0, 0.09, 0.07, 0.015, 0x2a2a2a);
        gear('arm', HM, 0.075, 0.04, -0.175, 0, 0, 0, 0.09, 0.07, 0.015, 0x2a2a2a);
        gear('rod', RA, 0, 0, -0.36, HALF_PI, 0, 0, 0.09, 0.16, 0.09, 0xd8f0e0);
        if (lit) gear('eye', RA, 0, 0, -0.36, 0, 0, 0, 0.07, 0.07, 0.1, 0x7dff6a);
        break;
      }
      case 'shade': {    // 암흑 군주: 검은 가시 왕관, 바닥까지 끌리는 넝마 망토, 몸 둘레를 도는 보랏빛 어둠 구슬 셋
        for (let i = 0; i < 5; i++) {
          const a = (i - 2) * 0.42;
          gear('pad', HM, Math.sin(a) * 0.17, 0.24, Math.cos(a) * -0.05, 0, 0, -a * 0.6, 0.09, 0.26 + (i === 2 ? 0.1 : 0), 0.09, 0x0b0910);
        }
        gear('arm', TM, 0, -0.45, 0.2, -0.1 - Math.abs(Math.sin(e.walk)) * 0.1, 0, 0, 0.66, 1.35, 0.04, 0x0d0b14);
        gear('arm', TM, -0.31, -0.4, 0.05, 0, 0, 0.12, 0.05, 1.2, 0.3, 0x0d0b14);
        gear('arm', TM, 0.31, -0.4, 0.05, 0, 0, -0.12, 0.05, 1.2, 0.3, 0x0d0b14);
        if (lit) {
          for (let i = 0; i < 3; i++) {
            const a = now * 0.0025 + i * (Math.PI * 2 / 3);
            gear('eye', TM, Math.cos(a) * 0.65, 0.1 + Math.sin(now * 0.004 + i) * 0.15, Math.sin(a) * 0.65, 0, 0, 0, 0.12, 0.12, 0.12, 0x8a3cff);
          }
        }
        break;
      }
      case 'bombard': {  // 등에 테 두른 화약통(도화선 불꽃), 광부 안전모와 머리등
        gear('rod', TM, 0, 0.06, 0.36, 0, 0, 0, 0.42, 0.52, 0.42, 0x7a4a22);
        gear('rod', TM, 0, -0.13, 0.36, 0, 0, 0, 0.44, 0.04, 0.44, 0x3a3a3a);
        gear('rod', TM, 0, 0.25, 0.36, 0, 0, 0, 0.44, 0.04, 0.44, 0x3a3a3a);
        gear('rod', HM, 0, 0.21, 0, 0, 0, 0, 0.38, 0.1, 0.38, 0xd9a520);
        if (lit) {
          gear('eye', HM, 0, 0.21, -0.19, 0, 0, 0, 0.1, 0.07, 0.03, 0xfff2b0);
          if (Math.sin(now * 0.02) > -0.3) gear('eye', TM, 0, 0.36, 0.36, 0, now * 0.01, 0, 0.06, 0.06, 0.06, e.boss.accent);
        }
        break;
      }
      case 'necro': {    // 오른손에 해골 지팡이(눈구멍이 빛난다)
        gear('rod', RA, 0, 0.1, -0.31, 0, 0, 0, 0.05, 1.7, 0.05, 0x3a2a1e);
        gear('arm', RA, 0, 0.98, -0.31, 0, 0, 0, 0.16, 0.16, 0.18, 0xe8e2d0);
        if (lit) {
          gear('eye', RA, -0.04, 1.0, -0.405, 0, 0, 0, 0.04, 0.03, 0.02, e.boss.accent);
          gear('eye', RA, 0.04, 1.0, -0.405, 0, 0, 0, 0.04, 0.03, 0.02, e.boss.accent);
        }
        break;
      }
      case 'banshee': {  // 머리를 덮고 뒤로 흩날리는 면사포, 끝이 찢어진 두 갈래
        const sway = Math.sin(now * 0.004 + e.walk) * 0.12;
        gear('arm', HM, 0, 0.2, 0.02, 0, 0, 0, 0.38, 0.06, 0.38, 0xe8f2ff);
        gear('arm', HM, 0, -0.18, 0.21, -0.25 - sway, 0, 0, 0.36, 0.72, 0.03, 0xe8f2ff);
        gear('pad', HM, -0.1, -0.62, 0.3, Math.PI - sway, 0, 0, 0.1, 0.2, 0.04, 0xdff4ff);
        gear('pad', HM, 0.1, -0.6, 0.3, Math.PI - sway, 0, 0, 0.1, 0.24, 0.04, 0xdff4ff);
        break;
      }
      case 'brood': {    // 등에서 솟은 거미 다리 넷(두 마디, 걸음에 맞춰 꿈틀), 이마의 작은 눈 둘
        for (let side = -1; side <= 1; side += 2) {
          for (let k = 0; k < 2; k++) {
            GM.copy(partM(TM, -side * 0.2, 0.18 - k * 0.2, 0.12, (k ? 0.55 : -0.55) + Math.sin(e.walk * 1.3 + k * 2 + side) * 0.15, 0, side * 0.8));
            gear('arm', GM, 0, 0.28, 0, 0, 0, 0, 0.07, 0.56, 0.07, 0x2e241a);
            GM2.copy(partM(GM, 0, 0.56, 0, 0, 0, side * 1.7));
            gear('arm', GM2, 0, 0.4, 0, 0, 0, 0, 0.06, 0.8, 0.06, 0x3a2c1e);
          }
        }
        if (lit) {
          gear('eye', HM, -0.05, 0.12, -0.165, 0, 0, 0, 0.045, 0.035, 0.03, e.boss.accent);
          gear('eye', HM, 0.05, 0.12, -0.165, 0, 0, 0, 0.045, 0.035, 0.03, e.boss.accent);
        }
        break;
      }
      case 'volt': {     // 머리에 V자 안테나 둘(끝에서 불꽃이 튄다), 등에 축전지
        for (let side = -1; side <= 1; side += 2) {
          GM.copy(partM(HM, -side * 0.08, 0.17, 0, 0, 0, side * 0.3));
          gear('rod', GM, 0, 0.2, 0, 0, 0, 0, 0.03, 0.4, 0.03, 0x9aa4b0);
          if (lit && Math.sin(now * 0.04 + side * 1.7) > -0.5) gear('eye', GM, 0, 0.42, 0, 0, now * 0.01, 0, 0.07, 0.07, 0.07, Math.sin(now * 0.09 + side) > 0 ? 0xffffff : e.boss.accent);
        }
        gear('rod', TM, 0, 0.05, 0.27, 0, 0, 0, 0.24, 0.44, 0.24, 0x2a3040);
        break;
      }
      case 'frost': {    // 얼음 가시 다섯 개를 세운 왕관(앞이 가장 길다)
        gear('rod', HM, 0, 0.19, 0, 0, 0, 0, 0.36, 0.05, 0.36, 0xdff4ff);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2, sx = Math.sin(a), cz = -Math.cos(a);
          const h = k === 0 ? 0.26 : k % 2 ? 0.16 : 0.2;
          gear('pad', HM, sx * 0.14, 0.21 + h / 2, cz * 0.14, cz * 0.3, 0, -sx * 0.3, 0.07, h, 0.07, 0xbfe8ff);
        }
        break;
      }
      case 'harpy': {    // 부리와 머리 깃 셋, 양 어깨의 미사일 통(쏘기 예고면 통 끝이 빨갛게 빛난다)
        gear('pad', HM, 0, -0.04, -0.24, -HALF_PI, 0, 0, 0.12, 0.24, 0.12, 0xf2b630);
        for (let k = -1; k <= 1; k++) gear('pad', HM, k * 0.08, 0.26, 0.06, -0.5, 0, -k * 0.35, 0.08, 0.28, 0.08, e.boss.accent);
        for (const sx of [-1, 1]) {
          gear('rod', TM, sx * 0.36, 0.3, 0, HALF_PI, 0, 0, 0.16, 0.56, 0.16, 0x5a5f66);
          if (lit) gear('eye', TM, sx * 0.36, 0.3, -0.29, 0, 0, 0, 0.1, 0.1, 0.04, wind ? 0xff2a1a : 0xff9a4a);
        }
        break;
      }
      case 'arcanist': { // 오른손에 빛나는 수정 지팡이, 머리 둘레를 도는 비전 구슬
        gear('rod', RA, 0, 0.15, -0.31, 0, 0, 0, 0.05, 1.6, 0.05, 0x2a2440);
        if (lit) {
          gear('eye', RA, 0, 1.03, -0.31, 0, now * 0.003, 0, 0.1, 0.2, 0.1, wind ? 0xdfe8ff : e.boss.accent);
          const a = now * 0.0021;
          gear('eye', M, Math.cos(a) * 0.6, 1.95 + Math.sin(now * 0.004) * 0.06, Math.sin(a) * 0.6, now * 0.002, now * 0.003, 0, 0.13, 0.13, 0.13, 0xc8d4ff);
        }
        break;
      }
      default: break;   // 워커(기본 좀비)는 소품이 없다
    }
  }
  /* ---------- 사신(최종 보스) ---------- */
  const ID4 = new THREE.Matrix4(), SL = new THREE.Matrix4();
  const GRIP_R = new THREE.Vector3(), GRIP_L = new THREE.Vector3();
  const ROBE_D = new THREE.Color();
  const BONE = 0xd8d0bc, BONE_D = 0xb3a88f, SKULL = 0xc2b8a2, SKULL_D = 0x9e9482;   // 손은 밝게, 두건 그늘 속 해골은 어둡게
  // 낫 자세 [x, y, z, rx, ry, rz](모형 기준): 평소(오른쪽 앞에 비스듬히, 날은 머리 위로) · 예고(어깨 뒤로 치켜듦) · 회전 베기(옆으로 뻗어 날이 앞을 향함)
  const SCYTHE_IDLE = [0.4, 1.3, -0.45, -0.12, 0.35, -0.32];
  const SCYTHE_WIND = [0.36, 1.55, -0.05, 0.75, 0.3, -0.55];
  const SCYTHE_SPIN = [0.9, 1.2, -0.15, -HALF_PI, 0, -HALF_PI];
  const SCY = [0, 0, 0, 0, 0, 0];
  // 낫 날: 자루 끝에서 왼쪽(-X)으로 뻗어 아래로 휘는 마디 [길이, 폭]
  const BLADE = [[0.3, 0.2], [0.28, 0.17], [0.26, 0.14], [0.24, 0.11], [0.2, 0.08]];
  // 자락 끝단 누더기 [둘레 각도(0 = 뒤), 길이]. 앞(낫 쪽)은 비운다
  const RAGS = [[0, 0.5], [0.9, 0.42], [-0.9, 0.45], [1.8, 0.36], [-1.8, 0.38], [2.6, 0.3], [-2.6, 0.32]];
  /** 망토 조각: frame 기준 (x, y, z)를 축으로 돌린 뒤 축 방향으로 offY 옮겨 크기 (w, h, d m)로. 색은 얼음·번쩍임을 이미 받은 Color */
  function cloak(part, frame, x, y, z, rx, ry, rz, w, h, d, color, offY = 0) {
    const u = GEAR_UNIT[part];
    put(part, partM(frame, x, y, z, rx, ry, rz, offY).multiply(S.makeScale(w / u[0], h / u[1], d / u[2])), color);
  }
  /** 어깨 (sx, sy, sz)에서 손잡이 g로 뻗는 팔 기준 행렬(-Z가 손 쪽)을 out에 채우고 어깨~손 길이를 돌려준다 */
  function reach(out, sx, sy, sz, g) {
    const dx = g.x - sx, dy = g.y - sy, dz = g.z - sz;
    const h = Math.hypot(dx, dz);
    out.copy(partM(M, sx, sy, sz, Math.atan2(dy, h), Math.atan2(-dx, -dz), 0));
    return Math.hypot(h, dy);
  }
  /** 손목으로 갈수록 넓어지는 소매와 자루를 감아쥔 뼈 손 */
  function reaperArm(frame, len, robe) {
    const ls = Math.max(0.2, len - 0.12);
    cloak('arm', frame, 0, 0, -ls * 0.3, 0, 0, 0, 0.16, 0.16, ls * 0.6, robe);
    cloak('pad', frame, 0, 0, -ls * 0.7, HALF_PI, 0, 0, 0.3, ls * 0.62, 0.3, robe);
    gear('arm', frame, 0, 0, -len + 0.07, 0, 0, 0, 0.04, 0.04, 0.12, BONE);
    gear('arm', frame, 0, -0.005, -len, 0, 0, 0, 0.1, 0.05, 0.09, BONE);
    for (let k = -1; k <= 1; k++) gear('arm', frame, k * 0.032, -0.035, -len - 0.04, -0.9, 0, 0, 0.022, 0.022, 0.08, BONE_D);
  }
  /**
   * 사신(최종 보스): 다리 없이 망토만 떠다닌다. 아래로 넓어진 자락이 뒤로 끌리는 꼬리 둘로 가늘어지고(빨리 날수록 더 눕는다),
   * 끝단 누더기·등 망토 자락이 나부끼며 끝마다 보랏빛 불씨, 꼬리 끝에서 연기가 흩어지고 영혼 셋이 둘레를 돈다.
   * 깊은 두건 속 검은 어둠에 해골 얼굴(눈구멍 안의 빛나는 눈), 넓은 소매 끝 뼈 손이 큰 낫(마디진 초승달 날 + 빛나는 날끝)의 자루를 실제로 쥔다.
   * 몸통·머리는 서 있는 좀비 히트박스 자리. 낫은 평소 비스듬히 → 예고면 어깨 뒤로 치켜들고 → 회전 베기 중에는 옆으로 뻗어 몸과 함께 돌며, 자세는 부드럽게 바뀐다
   */
  function drawReaper(e, now, dead, wind, f, clothC, dt, speed) {
    const lit = !dead;
    const live = dead ? 0 : 1;
    const tt = now * 0.001;
    const bs = bosses.find((b) => b.id === e.id);
    const skill = bs && bs.skill ? SKILL_CODE[bs.skill] : null;
    const spinning = skill === 'reap' && bs.skillPhase === 2;
    const rage = !!(f & ZF.rage);
    const k = 1 - Math.exp(-Math.max(0, dt) * 12);
    e.rw = (e.rw || 0) + ((wind ? 1 : 0) - (e.rw || 0)) * k;
    e.rs = (e.rs || 0) + ((spinning ? 1 : 0) - (e.rs || 0)) * k;
    e.rt = (e.rt || 0) + (clamp(speed / 9, 0, 1) * live - (e.rt || 0)) * k;
    const trail = e.rt;
    if (!dead) M.multiply(T.makeTranslation(0, Math.sin(now * 0.0025 + e.walk) * 0.06, 0));
    const robe = clothC;
    ROBE_D.copy(clothC).multiplyScalar(0.62);
    const glow = rage ? 0xff2a4a : 0xb04cff;

    // 가슴·어깨 덮개·아래로 넓어지는 자락(다리 대신)
    put('torso', partM(M, 0, 1.22, 0, -0.04, 0, 0).multiply(S.makeScale(1.15, 1, 1.3)), robe);
    cloak('pad', M, 0, 1.4, 0.02, 0, 0, 0, 0.98, 0.44, 0.66, ROBE_D);
    cloak('pad', M, 0, 0.9, 0.02, 0, 0, 0, 0.95, 1.1, 0.78, robe);
    // 자락 아래 뒤로 끌리며 가늘어지는 꼬리 둘
    const t1 = 0.3 + trail * 0.55 + Math.sin(tt * 2.1 + e.walk) * 0.08 * live;
    const s1 = Math.sin(tt * 1.7) * 0.12 * live;
    cloak('pad', M, 0, 0.42, 0.04, Math.PI - t1, 0, s1, 0.86, 0.6, 0.7, robe, 0.3);
    const t2 = t1 + 0.45 + Math.sin(tt * 2.6 + 1.3) * 0.15 * live;
    const y2 = 0.42 - Math.cos(t1) * 0.3, z2 = 0.04 + Math.sin(t1) * 0.3;
    cloak('pad', M, 0, y2, z2, Math.PI - t2, 0, s1 * 1.8, 0.42, 0.5, 0.36, ROBE_D, 0.25);
    // 끝단 누더기(뒤쪽일수록 날 때 더 뒤로 끌린다)
    for (let i = 0; i < RAGS.length; i++) {
      const a = RAGS[i][0], len = RAGS[i][1];
      const sa = Math.sin(a), ca = Math.cos(a);
      const tilt = 0.22 + Math.max(0, ca) * trail * 0.6 + Math.sin(tt * 3 + i * 1.9) * 0.12 * live;
      const px = sa * 0.42, pz = 0.02 + ca * 0.35;
      cloak('pad', M, px, 0.42, pz, Math.PI - tilt, a, Math.sin(tt * 2.3 + i) * 0.1 * live, 0.17, len, 0.06, i % 2 ? ROBE_D : robe, len / 2);
      if (lit && Math.sin(tt * 4 + i * 2.7) > -0.6) {
        const out = Math.sin(tilt) * len;
        gear('eye', M, px + sa * out, 0.42 - Math.cos(tilt) * len, pz + ca * out, 0, tt + i, 0, 0.025, 0.025, 0.025, glow);
      }
    }
    // 등 망토 자락 셋(끝은 찢어진 천)
    for (let i = -1; i <= 1; i++) {
      const len = i ? (i < 0 ? 1.05 : 0.95) : 1.25;
      const tilt = 0.18 + trail * 0.7 + Math.sin(tt * 2.2 + i * 1.4) * 0.1 * live;
      const c = i ? ROBE_D : robe;
      cloak('arm', M, i * 0.15, 1.5, 0.24, -tilt, 0, i * 0.12, 0.27, len, 0.03, c, -len / 2);
      cloak('pad', M, i * 0.15, 1.5 - Math.cos(tilt) * len, 0.24 + Math.sin(tilt) * len, Math.PI - tilt, 0, 0, 0.27, 0.24, 0.03, c, 0.12);
    }

    // 두건: 둥근 지붕과 뒤로 솟은 끝, 앞으로 나온 차양 안쪽은 검은 어둠, 그 속에 그늘진 해골 얼굴
    HM.copy(partM(M, 0, 1.72, 0, -0.08, 0, 0));
    put('head', partM(HM, 0, 0, 0, 0, 0, 0).multiply(S.makeScale(1.45, 1.1, 1.4)), robe);
    cloak('pad', HM, 0, 0.2, 0.04, 0.3, 0, 0, 0.56, 0.32, 0.56, robe);
    cloak('pad', HM, 0, 0.12, 0.2, 1.15, 0, 0, 0.36, 0.46, 0.3, robe);
    cloak('arm', HM, 0, 0.155, -0.29, -0.12, 0, 0, 0.48, 0.09, 0.17, robe);
    cloak('arm', HM, -0.205, -0.03, -0.28, 0, 0.12, 0, 0.07, 0.38, 0.16, robe);
    cloak('arm', HM, 0.205, -0.03, -0.28, 0, -0.12, 0, 0.07, 0.38, 0.16, robe);
    gear('arm', HM, 0, -0.03, -0.228, 0, 0, 0, 0.34, 0.34, 0.01, 0x050308);
    gear('arm', HM, 0, 0.035, -0.256, 0, 0, 0, 0.19, 0.13, 0.06, SKULL);
    gear('arm', HM, 0, -0.04, -0.258, 0, 0, 0, 0.16, 0.05, 0.055, SKULL);
    gear('arm', HM, 0, -0.085, -0.25, 0, 0, 0, 0.11, 0.045, 0.045, SKULL_D);
    gear('arm', HM, 0, -0.068, -0.288, 0, 0, 0, 0.09, 0.008, 0.006, 0x1a1418);
    gear('arm', HM, -0.045, 0.015, -0.287, 0, 0, 0, 0.06, 0.055, 0.006, 0x050308);
    gear('arm', HM, 0.045, 0.015, -0.287, 0, 0, 0, 0.06, 0.055, 0.006, 0x050308);
    gear('arm', HM, 0, -0.03, -0.287, 0, 0, 0.785, 0.024, 0.024, 0.006, 0x050308);
    if (lit) {
      const eyeC = rage ? 0xff2a4a : 0xd27aff, p = 1 + Math.sin(now * 0.006) * 0.15;
      gear('eye', HM, -0.045, 0.012, -0.292, 0, 0, 0, 0.022 * p, 0.018 * p, 0.006, eyeC);
      gear('eye', HM, 0.045, 0.012, -0.292, 0, 0, 0, 0.022 * p, 0.018 * p, 0.006, eyeC);
      // 어두운 밤에도 윤곽이 보이게 두건 테두리·망토 앞섶에 보랏빛 실선
      gear('eye', HM, 0, 0.108, -0.372, -0.12, 0, 0, 0.44, 0.014, 0.01, glow);
      gear('eye', HM, -0.215, -0.03, -0.362, 0, 0.12, 0, 0.012, 0.36, 0.01, glow);
      gear('eye', HM, 0.215, -0.03, -0.362, 0, -0.12, 0, 0.012, 0.36, 0.01, glow);
      gear('eye', M, 0, 1.2, -0.215, -0.04, 0, 0, 0.035, 0.6, 0.012, glow);
    }

    // 낫 자세(평소 → 예고 → 회전 베기)와 두 손잡이 자리
    for (let i = 0; i < 6; i++) SCY[i] = lerp(lerp(SCYTHE_IDLE[i], SCYTHE_WIND[i], e.rw), SCYTHE_SPIN[i], e.rs);
    SCY[1] += Math.sin(now * 0.002) * 0.03 * live;
    SL.copy(partM(ID4, SCY[0], SCY[1], SCY[2], SCY[3], SCY[4], SCY[5]));
    GRIP_R.set(0, -0.1, 0).applyMatrix4(SL);
    GRIP_L.set(0, -0.55, 0).applyMatrix4(SL);
    GM.copy(M).multiply(SL);
    reaperArm(LA, reach(LA, -0.3, 1.42, 0, GRIP_L), robe);
    reaperArm(RA, reach(RA, 0.3, 1.42, 0, GRIP_R), robe);
    // 낫: 쇠테를 두른 자루, 끝의 뾰족 쇠, 날을 무는 쇠 고리와 작은 해골 장식
    gear('rod', GM, 0, 0, 0, 0, 0, 0, 0.065, 2.5, 0.065, 0x2a2030);
    gear('rod', GM, 0, 1.0, 0, 0, 0, 0, 0.09, 0.06, 0.09, 0x57506a);
    gear('rod', GM, 0, -0.95, 0, 0, 0, 0, 0.09, 0.06, 0.09, 0x57506a);
    gear('pad', GM, 0, -1.33, 0, Math.PI, 0, 0, 0.09, 0.2, 0.09, 0x57506a);
    gear('arm', GM, 0, 1.2, 0, 0, 0, 0, 0.12, 0.18, 0.12, 0x57506a);
    gear('arm', GM, 0.1, 1.2, 0, 0, 0, 0, 0.09, 0.09, 0.09, BONE);
    if (lit) gear('eye', GM, 0.147, 1.21, 0, 0, 0, 0, 0.01, 0.025, 0.06, glow);
    // 날: 등줄기를 따라 휘는 마디, 아래 날끝에 빛, 끝은 뾰족하게
    const steel = rage ? 0xc8b4bc : 0xbdb8cc;
    const edge = wind || spinning ? 0xf0d8ff : glow;
    let bx = -0.03, by = 1.24, a = 0.3;
    for (let i = 0; i < BLADE.length; i++) {
      const len = BLADE[i][0], w = BLADE[i][1];
      const dx = -Math.cos(a), dy = Math.sin(a), nx = -Math.sin(a), ny = -Math.cos(a);
      const cx = bx + dx * len / 2, cy = by + dy * len / 2;
      gear('arm', GM, cx + nx * w * 0.5, cy + ny * w * 0.5, 0, 0, 0, -a, len + 0.03, w, 0.035, steel);
      gear('arm', GM, cx, cy, 0, 0, 0, -a, len + 0.03, 0.035, 0.05, 0x3a3446);
      if (lit) gear('eye', GM, cx + nx * w, cy + ny * w, 0, 0, 0, -a, len + 0.02, 0.022, 0.045, edge);
      bx += dx * len; by += dy * len; a -= 0.3;
    }
    gear('pad', GM, bx - Math.cos(a) * 0.11 - Math.sin(a) * 0.04, by + Math.sin(a) * 0.11 - Math.cos(a) * 0.04, 0, 0, 0, HALF_PI - a, 0.08, 0.22, 0.03, steel);

    if (lit) {
      // 꼬리 끝에서 흩어지는 보랏빛 연기(뒤로 떠오르며 작아지고 어두워진다)
      const tipY = y2 - Math.cos(t2) * 0.5, tipZ = z2 + Math.sin(t2) * 0.5;
      for (let i = 0; i < 4; i++) {
        const p = (tt * 0.7 + i / 4) % 1;
        const sz = 0.1 * (1 - p) + 0.02;
        C.setHex(glow).lerp(C2.setHex(0x120a1a), p * 0.85);
        put('eye', partM(M, Math.sin(i * 2.3 + tt) * 0.12 * p, tipY + p * 0.25, tipZ + p * 0.35, p * 3, p * 2, 0).multiply(S.makeScale(sz / 0.07, sz / 0.045, sz / 0.03)), C);
      }
      // 둘레를 도는 영혼 셋
      for (let i = 0; i < 3; i++) {
        const o = tt * 1.3 + i * 2.094;
        gear('eye', M, Math.cos(o) * 0.72, 1.05 + Math.sin(tt * 2 + i * 1.7) * 0.2, Math.sin(o) * 0.72, o, o, 0, 0.06, 0.06, 0.06, rage ? 0xff6a7a : 0xd6b8ff);
      }
    }
  }

  function drawZombie(e, smp, now, dt) {
    const f = smp.f;
    const s = e.s;
    const boss = e.boss, type = e.type;
    const dead = e.deadAt > 0;
    // 걷는 박자: 그린 위치가 움직인 만큼
    let speed = 0;
    if (e.prev) speed = Math.hypot(smp.pos[0] - e.prev[0], smp.pos[2] - e.prev[2]) / Math.max(1e-3, dt);
    e.prev = smp.pos;
    e.prevYaw = smp.yaw;
    if (!dead) e.walk += dt * clamp(speed, 0, 9) * 2.4 / Math.max(0.6, s);
    // 강시(pogo)는 두 다리를 붙이고 뛰므로 걷는 흔들림이 없다
    const swing = type && type.pogo ? 0 : Math.sin(e.walk) * clamp(speed / 2.5, 0, 1) * 0.6;
    const riseK = clamp((now - e.riseAt) / RISE_MS, 0, 1);
    const fallK = dead ? clamp((now - e.deadAt) / FALL_MS, 0, 1) : 0;
    const sink = dead ? clamp((now - e.deadAt - 700) / 700, 0, 1) * 0.9 : 0;
    const wind = !!(f & ZF.wind) && !dead;
    // 몸 기준 행렬
    M.makeTranslation(smp.pos[0], smp.pos[1] - (1 - riseK) * 1.7 * s - sink * s, smp.pos[2]);
    Rm.makeRotationY(smp.yaw);
    M.multiply(Rm);
    S.makeScale(s, s, s);
    M.multiply(S);
    if (dead) {
      // 뒤로(또는 옆으로) 넘어진다
      T.makeTranslation(0, 0.1, 0);
      Rm.makeRotationFromEuler(tmpE.set(fallK * 1.45, 0, fallK * 0.25 * e.fallDir, 'YXZ'));
      M.multiply(Rm);
    }
    // 색
    const skin = boss ? boss.color : type ? type.color : 0x6f8f4e;
    const cloth = boss ? boss.accent : type ? type.cloth : 0x4d4a3e;
    const flash = now - Math.max(e.flashAt, myHits.get(e.id) || -1e9) < HIT_FLASH_MS;
    C.setHex(skin);
    const frozen = !!(f & ZF.frozen) && !dead;
    if (frozen) C.lerp(C2.setHex(0xbfefff), 0.7);
    if (f & ZF.slow) C.lerp(C2.setHex(0x8fdcff), 0.35);
    if (f & ZF.haste) C.lerp(C2.setHex(0xff5a3c), 0.25);
    if (f & ZF.armor) C.lerp(C2.setHex(0xb8c4d0), 0.55);
    if (flash) C.lerp(C2.setHex(0xffffff), 0.7);
    const skinC = SKC.copy(C);
    if (boss) C.setHex(skin).lerp(DARK, 0.35); else C.setHex(cloth);
    if (frozen) C.lerp(C2.setHex(0xa8e6ff), 0.6);
    if (flash) C.lerp(C2.setHex(0xffffff), 0.6);
    const clothC = CLC.copy(C);
    gFrozen = frozen; gFlash = flash; gPlate = !!(f & ZF.plate); gAir = !!(f & ZF.air);
    if (e.low) {
      // 크롤러: 몸을 눕혀 앞으로 기어간다
      put('torso', TM.copy(partM(M, 0, 0.42, -0.1, -1.35, 0, 0)), clothC);
      put('head', HM.copy(partM(M, 0, 0.5, -0.62, -0.2, 0, 0)), skinC);
      put('leg', LL.copy(partM(M, -0.14, 0.25, 0.35, -1.45 + swing * 0.5, 0, 0, -0.35)), clothC);
      put('leg', RL.copy(partM(M, 0.14, 0.25, 0.35, -1.45 - swing * 0.5, 0, 0, -0.35)), clothC);
      put('arm', LA.copy(partM(M, -0.3, 0.32, -0.45, -0.25 - swing * 0.6 + (wind ? 0.9 : 0), 0, 0, 0, -0.25)), skinC);
      put('arm', RA.copy(partM(M, 0.3, 0.32, -0.45, -0.25 + swing * 0.6 + (wind ? 0.9 : 0), 0, 0, 0, -0.25)), skinC);
      C.setHex(wind ? 0xff2a2a : 0xfff27a);
      put('eye', partM(M, -0.07, 0.53, -0.79, 0, 0, 0), C);
      put('eye', partM(M, 0.07, 0.53, -0.79, 0, 0, 0), C);
      drawGear(e, now, dead, wind);
      return;
    }
    if (type && type.id === 'skull') {
      // 해골 유도탄: 몸통 히트박스 높이에 뜬 큰 해골(아래턱), 보랏빛 눈구멍, 뒤로 끌리는 보라 불꽃(쓰러지면 꺼진다)
      C.setHex(0xe8e2d0);
      if (flash) C.lerp(C2.setHex(0xffffff), 0.6);
      if (frozen) C.lerp(C2.setHex(0xa8e6ff), 0.5);
      put('head', HM.copy(partM(M, 0, 1.25, 0, 0, 0, 0)).multiply(S.makeScale(1.7, 1.6, 1.7)), C);
      C.offsetHSL(0, 0, -0.12);
      put('arm', partM(M, 0, 0.98, -0.05, 0, 0, 0).multiply(S.makeScale(2.8, 0.8, 0.6)), C);
      if (!dead) {
        C.setHex(0xd28cff);
        put('eye', partM(M, -0.11, 1.3, -0.28, 0, 0, 0).multiply(S.makeScale(1.8, 2.2, 1)), C);
        put('eye', partM(M, 0.11, 1.3, -0.28, 0, 0, 0).multiply(S.makeScale(1.8, 2.2, 1)), C);
        const fl = 1 + Math.sin(now * 0.04 + e.walk) * 0.2;
        C.setHex(0xb04cff);
        put('eye', partM(M, 0, 1.28, 0.42, 0, 0, 0).multiply(S.makeScale(4 * fl, 4 * fl, 14 * fl)), C);
      }
      drawPlate(false);
      return;
    }
    if (boss && boss.id === 'reaper') { drawReaper(e, now, dead, wind, f, clothC, dt, speed); return; }
    if (type && type.id === 'firebat') {
      // 화염 박쥐(전설의 화룡이 불러낸다): 히트박스 높이의 검붉은 몸통·뾰족 귀 둘, 아주 빠르게 퍼덕이는 막 날개 둘, 주황 눈과 몸을 감싼 불꽃(쓰러지면 꺼진다)
      const flap = dead ? 0 : Math.sin(now * 0.05 + e.walk) * 0.9;
      put('torso', TM.copy(partM(M, 0, 1.22, 0, -HALF_PI, 0, 0)).multiply(S.makeScale(0.6, 0.85, 0.7)), skinC);
      put('head', HM.copy(partM(M, 0, 1.45, -0.22, 0, 0, 0)).multiply(S.makeScale(0.75, 0.7, 0.75)), skinC);
      put('pad', partM(M, -0.09, 1.66, -0.2, 0, 0, 0.3).multiply(S.makeScale(0.35, 0.45, 0.35)), skinC);
      put('pad', partM(M, 0.09, 1.66, -0.2, 0, 0, -0.3).multiply(S.makeScale(0.35, 0.45, 0.35)), skinC);
      C.setHex(0xa8341a);
      if (flash) C.lerp(C2.setHex(0xffffff), 0.6);
      if (frozen) C.lerp(C2.setHex(0xa8e6ff), 0.5);
      put('arm', partM(M, -0.18, 1.3, 0, flap, -HALF_PI, 0, 0, 0.38).multiply(S.makeScale(3.6, 0.2, 1.1)), C);
      put('arm', partM(M, 0.18, 1.3, 0, flap, HALF_PI, 0, 0, 0.38).multiply(S.makeScale(3.6, 0.2, 1.1)), C);
      if (!dead) {
        C.setHex(0xffb03a);
        put('eye', partM(M, -0.07, 1.48, -0.37, 0, 0, 0), C);
        put('eye', partM(M, 0.07, 1.48, -0.37, 0, 0, 0), C);
        const fl = 1 + Math.sin(now * 0.04 + e.walk) * 0.25;
        C.setHex(0xff6a1a);
        put('eye', partM(M, 0, 1.24, 0.3, 0, 0, 0).multiply(S.makeScale(3.5 * fl, 3.5 * fl, 12 * fl)), C);
      }
      drawPlate();
      return;
    }
    if (type && type.kamikaze) {
      // 자폭 새: 누운 몸통 위로 고개를 든 머리와 노란 부리, 빠르게 퍼덕이는 두 날개와 꼬리, 배에 묶은 빨간 폭탄(도화선 불이 깜박인다).
      // 몸통과 머리는 서 있는 좀비 몸통·머리 히트박스 높이에 둔다(크기 배율 그대로라 판정과 맞는다)
      const flap = dead ? 0 : Math.sin(now * 0.032 + e.walk) * 0.75;
      put('torso', TM.copy(partM(M, 0, 1.22, 0.02, -HALF_PI, 0, 0)).multiply(S.makeScale(0.72, 1.15, 0.85)), skinC);
      put('head', HM.copy(partM(M, 0, 1.5, -0.3, 0, 0, 0)).multiply(S.makeScale(0.8, 0.8, 0.85)), skinC);
      C.setHex(0xf2b630);
      if (flash) C.lerp(C2.setHex(0xffffff), 0.6);
      put('pad', partM(M, 0, 1.47, -0.52, -HALF_PI, 0, 0).multiply(S.makeScale(0.7, 0.75, 0.7)), C);
      put('arm', partM(M, -0.18, 1.3, 0.02, flap, -HALF_PI, 0, 0, 0.36).multiply(S.makeScale(3.2, 0.3, 1.15)), clothC);
      put('arm', partM(M, 0.18, 1.3, 0.02, flap, HALF_PI, 0, 0, 0.36).multiply(S.makeScale(3.2, 0.3, 1.15)), clothC);
      put('arm', partM(M, 0, 1.24, 0.5, 0.25, 0, 0).multiply(S.makeScale(1.9, 0.25, 0.55)), clothC);
      C.setHex(0xc8352c);
      if (flash) C.lerp(C2.setHex(0xffffff), 0.6);
      put('rod', partM(M, 0, 0.98, 0.04, HALF_PI, 0, 0).multiply(S.makeScale(0.24, 0.42, 0.24)), C);
      if (!dead) {
        C.setHex(Math.sin(now / 70) > 0 ? 0xfff27a : 0xff3a1a);
        put('eye', partM(M, 0, 1.0, -0.2, 0, 0, 0).multiply(S.makeScale(1.4, 2, 2)), C);
        C.setHex(0xff2a2a);
        put('eye', partM(M, -0.1, 1.55, -0.44, 0, 0, 0), C);
        put('eye', partM(M, 0.1, 1.55, -0.44, 0, 0, 0), C);
      }
      drawPlate();
      return;
    }
    if (boss ? boss.flying : type && type.flying) {
      // Airborne feet are already in the snapshot position. Keep the torso and head
      // on the standing hitboxes, while the legs fold back and the arms form wings.
      put('torso', TM.copy(partM(M, 0, 1.2, 0, -0.12, 0, 0)), clothC);
      put('head', HM.copy(partM(M, 0, 1.67, -0.08, -0.05, 0, 0)), skinC);
      put('leg', LL.copy(partM(M, -0.13, 0.88, 0.12, -1.15, 0, 0, -0.43)), clothC);
      put('leg', RL.copy(partM(M, 0.13, 0.88, 0.12, -1.15, 0, 0, -0.43)), clothC);
      const flap = Math.sin(now * 0.009 + e.walk) * 0.18;
      // 날개 기준(LA/RA)은 늘이기 전 팔 가운데
      LA.copy(partM(M, -0.35, 1.43, -0.04, wind ? 0.4 : 0, 1.35, -0.18 - flap, 0, -0.65));
      put('arm', P.multiply(S.makeScale(1.4, 1.5, 2.2)), clothC);
      RA.copy(partM(M, 0.35, 1.43, -0.04, wind ? 0.4 : 0, -1.35, 0.18 + flap, 0, -0.65));
      put('arm', P.multiply(S.makeScale(1.4, 1.5, 2.2)), clothC);
      C.setHex(boss ? ((f & ZF.rage) ? 0xff1a1a : boss.accent) : wind ? 0xff2a2a : 0xfff27a);
      put('eye', partM(M, -0.075, 1.71, -0.25, 0, 0, 0), C);
      put('eye', partM(M, 0.075, 1.71, -0.25, 0, 0, 0), C);
      drawGear(e, now, dead, wind);
      return;
    }
    const lean = boss ? 0.12 : 0.22;
    put('leg', LL.copy(partM(M, -0.13, 0.88, 0, swing, 0, 0, -0.43)), clothC);
    put('leg', RL.copy(partM(M, 0.13, 0.88, 0, -swing, 0, 0, -0.43)), clothC);
    put('torso', TM.copy(partM(M, 0, 1.2, 0, -lean, 0, Math.sin(e.walk * 0.5) * 0.05)), clothC);
    put('head', HM.copy(partM(M, 0, 1.67, -0.08, -lean * 0.4 + Math.sin(e.walk * 0.7 + 1) * 0.08, Math.sin(e.walk * 0.33) * 0.2, 0.12 * Math.sin(e.walk * 0.21))), skinC);
    // 팔: 앞으로 뻗고(0 = 수평) 걸을 때 흔들, 공격 예고면 위로 들었다가 내리친다
    // 강시는 두 팔을 앞으로 곧게 뻗은 채다
    const armUp = wind ? 1.15 : type && type.pogo ? 0 : -0.08 + Math.sin(e.walk + 0.5) * 0.12;
    // 사슬꾼: 큰 쇠주먹 둘. 그랩 예고면 오른팔을 앞으로 뻗어 당기고 주먹이 노랗게 빛난다(바닥에 겨눈 선). 갈고리가 날아가는 동안 오른 주먹은 없다
    const hook = !!(type && type.grab) && !!(f & ZF.hook) && !dead;
    const rArm = hook ? 0.05 : armUp - swing * 0.2, rOff = hook ? -0.12 : -0.29;
    put('arm', LA.copy(partM(M, -0.34, 1.43, -0.05, armUp + swing * 0.2, 0.08, 0, 0, -0.29)), skinC);
    put('arm', RA.copy(partM(M, 0.34, 1.43, -0.05, rArm, -0.08, 0, 0, rOff)), skinC);
    if (type && type.grab && !dead) {
      C.setHex(0x6a6a72);
      put('arm', partM(M, -0.34, 1.43, -0.05, armUp + swing * 0.2, 0.08, 0, 0, -0.66).multiply(S.makeScale(2.6, 2.6, 0.5)), C);
      if (!launchedHooks.has(e.id)) {
        C.setHex(hook ? (Math.sin(now / 60) > 0 ? 0xffe27a : 0xffb02e) : 0x6a6a72);
        put('arm', partM(M, 0.34, 1.43, -0.05, rArm, -0.08, 0, 0, rOff - 0.37).multiply(S.makeScale(2.6, 2.6, 0.5)), C);
      }
      if (hook) hookTele.push({ x: smp.pos[0], y: smp.pos[1], z: smp.pos[2], yaw: smp.yaw, len: type.grab.range });
    }
    const rage = !!(f & ZF.rage);
    C.setHex(boss ? (rage ? 0xff1a1a : boss.accent) : wind ? 0xff2a2a : 0xfff27a);
    put('eye', partM(M, -0.075, 1.71, -0.25, 0, 0, 0), C);
    put('eye', partM(M, 0.075, 1.71, -0.25, 0, 0, 0), C);
    if (boss) {
      C.setHex(boss.accent);
      if (rage) C.lerp(C2.setHex(0xff2a2a), 0.5);
      put('pad', partM(M, -0.3, 1.58, 0.02, 0, 0, 0.5), C);
      put('pad', partM(M, 0.3, 1.58, 0.02, 0, 0, -0.5), C);
    }
    drawGear(e, now, dead, wind);
  }

  /** 한 프레임 그리기. frozen이면 검기를 멈춰 둔다(시뮬레이션 일시정지: 멈춘 좀비를 맞히지 않게) */
  function frame(dt, now = performance.now(), frozen = false) {
    if (!active) return;
    // 안개 덮개: 바라는 종류(veilWant)로 천천히 짙어지거나 걷힌다
    if (!veilKind && veilWant) veilKind = veilWant;
    const veilTo = veilKind && veilKind === veilWant ? 1 : 0;
    if (veilK !== veilTo) {
      veilK = veilTo > veilK ? Math.min(1, veilK + dt / VEIL_IN_S) : Math.max(0, veilK - dt / VEIL_OUT_S);
      setVeil(veilKind, veilK);
    }
    if (veilK === 0 && veilKind && veilKind !== veilWant) veilKind = null;
    for (const k of Object.keys(ni)) ni[k] = 0;
    launchedHooks.clear();
    for (const p of projectiles) if (p.owner) launchedHooks.add(p.owner);
    rendered.length = 0;
    winds.length = 0;
    bars.length = 0;
    const rt = now - delay;
    const cam = camera ? camera.position : null;
    bossRings.begin();
    for (const [id, e] of ents) {
      // 사라진 지 오래되었거나 쓰러진 뒤 다 가라앉으면 지운다
      if ((e.goneAt && now - e.goneAt > (e.deadAt ? 1500 : delay + 200)) || (e.deadAt && now - e.deadAt > 1500)) { ents.delete(id); myHits.delete(id); continue; }
      const smp = sample(e, rt);
      if (!smp) continue;
      drawZombie(e, smp, now, dt);
      if (!e.deadAt && e.boss && (e.boss.pull || e.boss.aura)) winds.push({ x: smp.pos[0], y: smp.pos[1], z: smp.pos[2], def: e.boss });
      if (!e.deadAt) {
        const riseK = clamp((now - e.riseAt) / RISE_MS, 0, 1);
        rendered.push({ id: e.id, x: smp.pos[0], y: smp.pos[1] - (1 - riseK) * 1.7 * e.s, z: smp.pos[2], yaw: smp.yaw, s: e.s, low: e.low, boss: !!e.boss, rising: riseK < 1 });
        // 다친 좀비는 머리 위 체력바(보스는 화면 위 막대가 따로 있어도 같이 띄운다). 갑옷(하드)을 입은 좀비는 그 위에 갑옷 막대를 늘 띄운다
        if ((e.hp < 0.999 || e.plate > 0) && riseK >= 1 && (!cam || Math.hypot(cam.x - smp.pos[0], cam.z - smp.pos[2]) < (inDark() ? DARK_SEE : BAR_RANGE))) {
          const top = (e.low ? 0.95 : 2.08) * e.s + (e.boss ? 0.2 : 0);
          const w = (e.boss ? 1.5 : 0.78) * Math.min(1.5, e.s);
          bars.push({ x: smp.pos[0], y: smp.pos[1] + top, z: smp.pos[2], w, frac: e.hp, color: e.boss ? 0xff3c6e : e.hp > 0.6 ? 0x6be36b : e.hp > 0.3 ? 0xffd23a : 0xff4a3a });
          if (e.plate > 0) bars.push({ x: smp.pos[0], y: smp.pos[1] + top + 0.14, z: smp.pos[2], w, frac: e.plate, color: 0x9cc8ff });
        }
        if (now >= e.groanAt && !(e.type && e.type.kamikaze)) { e.groanAt = now + GROAN_MIN + Math.random() * GROAN_SPREAD; play('zombie_groan', { pos: [smp.pos[0], smp.pos[1] + 1.5 * e.s, smp.pos[2]], gain: e.boss ? 1 : 0.7 }); }
        if (e.boss && !e.boss.flying) {   // 날아다니는 보스는 발밑이 공중이라 고리를 그리지 않는다
          const r = bossRings.take();
          if (r) {
            r.position.set(smp.pos[0], smp.pos[1] + 0.04, smp.pos[2]);
            r.scale.setScalar(e.s * 0.85);
            r.material.color.setHex(e.boss.accent);
            r.material.opacity = 0.45 + 0.2 * Math.sin(now / 160);
          }
        }
      }
    }
    drawShards(now);
    bossRings.end();
    for (const [k, m] of Object.entries(parts)) {
      m.count = Math.min(ni[k], m.instanceMatrix.count);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    stepWaves(dt, now, frozen);        // 이번 프레임에 그린 좀비로 판정한다(맞히면 피해 숫자가 이 프레임에 뜬다)
    drawTelegraphs(now);
    drawProjectiles(now);
    wispCount = 0;
    drawHazards(now);
    drawFields(now);
    drawGuards(now);
    drawCars(now);
    wisps.count = wispCount;
    wisps.instanceMatrix.needsUpdate = true;
    if (wisps.instanceColor) wisps.instanceColor.needsUpdate = true;
    drawDecoys(now);
    drawLoot(now);
    drawRevives(now);
    drawFx(now);
    drawWinds(now);
    drawTrain(now);
    drawBars();
    drawNumbers(now);
  }

  /** 바닥 장판에서 위로 떠오르는 입자 세 개. 위치·크기·색만 프레임마다 갱신한다. */
  function drawWisps(f, now, color, height) {
    for (let j = 0; j < 3 && wispCount < wisps.instanceMatrix.count; j++) {
      const u = (now * 0.0008 + f.id * 0.17 + j / 3) % 1;
      const a = f.id * 2.4 + j * 2.094 + now * 0.0003;
      const radius = f.r * (0.2 + 0.38 * u);
      M.makeTranslation(f.pos[0] + Math.cos(a) * radius, f.pos[1] + 0.12 + u * height, f.pos[2] + Math.sin(a) * radius);
      const width = 1.8 * (1 - 0.6 * u);
      S.makeScale(width, 0.3 + 0.35 * (1 - u), width);
      wisps.setMatrixAt(wispCount, M.multiply(S));
      wisps.setColorAt(wispCount++, C.setHex(color).multiplyScalar(1 - 0.7 * u));
    }
  }

  /** 화염 수류탄 불길: 주황 원판이 일렁이고 테두리가 빛난다. 꺼지기 0.6초 전부터 흐려진다 */
  function drawFields(now) {
    fireDiscs.begin(); fireRings.begin();
    const dt = now - fieldAt;
    for (const f of fields) {
      if (f.kind !== FIELD_KINDS.fire) continue;
      const left = f.leftMs - dt;
      if (left <= 0) continue;
      const fade = Math.min(1, left / 600);
      drawWisps(f, now, 0xff7a1a, 1.4);
      const d = fireDiscs.take();
      if (d) {
        d.position.set(f.pos[0], f.pos[1] + 0.035, f.pos[2]);
        d.scale.setScalar(f.r * (0.94 + 0.06 * Math.sin(now / 90 + f.id)));
        d.material.opacity = fade * (0.32 + 0.12 * Math.sin(now / 70 + f.id * 3));
      }
      const r = fireRings.take();
      if (r) {
        r.position.set(f.pos[0], f.pos[1] + 0.05, f.pos[2]);
        r.scale.setScalar(f.r);
        r.material.opacity = fade * (0.55 + 0.25 * Math.sin(now / 120 + f.id));
      }
    }
    fireDiscs.end(); fireRings.end();
  }

  /** 어그로 분신: 푸른 반투명 사람과 발밑 고리, 머리 위 체력바 */
  function drawDecoys(now) {
    decoyRings.begin();
    const dt = now - decoyAt;
    let n = 0;
    for (const d of decoys) {
      if (n >= decoyMeshes.length || d.leftMs - dt <= 0) continue;
      const g = decoyMeshes[n++];
      g.visible = true;
      g.position.set(d.pos[0], d.pos[1], d.pos[2]);
      g.rotation.y = now / 900;
      const r = decoyRings.take();
      if (r) {
        r.position.set(d.pos[0], d.pos[1] + 0.04, d.pos[2]);
        r.scale.setScalar(0.9 + 0.15 * Math.sin(now / 160));
        r.material.opacity = 0.5 + 0.25 * Math.sin(now / 140);
      }
      bars.push({ x: d.pos[0], y: d.pos[1] + 2.05, z: d.pos[2], w: 0.9, frac: d.hpFrac, color: 0x5ee8ff });
    }
    for (let i = n; i < decoyMeshes.length; i++) decoyMeshes[i].visible = false;
    decoyRings.end();
  }

  /** 체력바: 카메라 쪽을 보게 돌리고, 채움은 왼쪽에 붙여 남은 체력만큼 늘인다 */
  function drawBars() {
    const n = Math.min(bars.length, MAX_BARS);
    if (camera) BQ.copy(camera.quaternion); else BQ.identity();
    BR.set(1, 0, 0).applyQuaternion(BQ);
    const h = 0.085;
    for (let i = 0; i < n; i++) {
      const b = bars[i];
      BP.set(b.x, b.y, b.z);
      BS.set(b.w + 0.05, h + 0.04, 1);
      M.compose(BP, BQ, BS);
      barBg.setMatrixAt(i, M);
      const fw = Math.max(0.001, b.w * clamp(b.frac, 0, 1));
      BP.set(b.x, b.y, b.z).addScaledVector(BR, -(b.w - fw) / 2);
      BS.set(fw, h, 1);
      M.compose(BP, BQ, BS);
      barFg.setMatrixAt(i, M);
      barFg.setColorAt(i, C.setHex(b.color));
    }
    barBg.count = barFg.count = n;
    barBg.instanceMatrix.needsUpdate = true;
    barFg.instanceMatrix.needsUpdate = true;
    if (barFg.instanceColor) barFg.instanceColor.needsUpdate = true;
  }

  /* ---------- 피해 숫자 ---------- */
  function makeNum() {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 64;
    const tex = new THREE.CanvasTexture(canvas);
    const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false });
    const sp = new THREE.Sprite(sm);
    sp.renderOrder = 12; sp.visible = false; sp.name = 'horde:dmg';
    scene.add(sp);
    return { sp, canvas, g: canvas.getContext('2d'), tex, at: -1e9, dur: 1, alive: false, x: 0, y: 0, z: 0, style: NUM_STYLE.body };
  }
  /** 좀비에게 준 피해 숫자 하나를 pos 위에 띄운다. kind = 'head' | 'body' | 'legs' | 'melee' | 'nade' | 'crit' */
  function damageNumber(pos, amount, kind) {
    if (!active || !pos || typeof document === 'undefined') return;
    const v = Math.max(0, Math.round(Number(amount) || 0));
    if (!v) return;
    const style = NUM_STYLE[kind] || NUM_STYLE.body;
    let n = nums.find((x) => !x.alive);
    if (!n) n = nums.length < MAX_NUMS ? (nums.push(makeNum()), nums[nums.length - 1]) : nums.reduce((a, b) => (a.at < b.at ? a : b));
    const g = n.g;
    const text = String(v) + (style.mark || '');
    g.clearRect(0, 0, 128, 64);
    g.font = '900 44px system-ui, -apple-system, "Segoe UI", sans-serif';
    // 자리 수가 많으면(치명타 '12345!') 캔버스 폭 안에 들어가게 글자를 줄인다
    const w = g.measureText(text).width;
    if (w > 116) g.font = `900 ${Math.floor(44 * 116 / w)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    g.strokeText(text, 64, 34);
    g.fillStyle = style.color;
    g.fillText(text, 64, 34);
    n.tex.needsUpdate = true;
    n.x = pos[0] + (Math.random() - 0.5) * 0.35; n.y = pos[1] + 0.1; n.z = pos[2] + (Math.random() - 0.5) * 0.35;
    n.at = performance.now(); n.dur = style.dur; n.style = style; n.alive = true;
    n.sp.visible = true;
  }
  function drawNumbers(now) {
    for (const n of nums) {
      if (!n.alive) continue;
      const u = (now - n.at) / n.dur;
      if (u >= 1) { n.alive = false; n.sp.visible = false; continue; }
      const pop = u < 0.12 ? 1 + (1 - u / 0.12) * 0.45 : 1;   // 처음에 살짝 크게 튀어나온다
      const s = n.style.scale * pop;
      n.sp.scale.set(s * 2, s, 1);
      n.sp.position.set(n.x, n.y + n.style.rise * (1 - (1 - u) * (1 - u)), n.z);
      n.sp.material.opacity = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
    }
  }

  /** 모든 부품은 재사용하는 단위 기하에 크기·위치만 넣는다. base는 보급품의 회전 행렬. */
  function lootPart(mesh, index, base, x, y, z, sx, sy, sz, color) {
    T.makeTranslation(x, y, z);
    S.makeScale(sx, sy, sz);
    P.copy(base).multiply(T).multiply(S);
    mesh.setMatrixAt(index, P);
    if (color != null) mesh.setColorAt(index, C.setHex(color));
  }

  /**
   * 떨어지는 보급품의 화면 높이. 스냅샷(10~20 Hz) 사이에도 중력으로 매끄럽게 내려가되, 스냅샷 높이보다 아래로는 가지 않는다.
   * 방장이 바닥에 닿게 멈추면 스냅샷 높이도 멈추므로 화면도 거기서 멈춘다
   */
  function lootDrawY(L, dt) {
    let s = lootFall.get(L.id);
    if (!s) { s = { y: L.pos[1], vy: 0 }; lootFall.set(L.id, s); }
    if (s.y > L.pos[1]) { s.vy += LOOT_GRAVITY * dt; s.y = Math.max(L.pos[1], s.y - s.vy * dt); }
    else s.y = L.pos[1];
    return s.y;
  }

  /** 바닥 보급품: 탄환/십자/뚜껑이 서로 다른 실루엣, 소멸 직전에는 모두 깜박인다. */
  function drawLoot(now) {
    const dt = Math.min(0.1, Math.max(0, (now - lootDrawAt) / 1000));
    lootDrawAt = now;
    lootRings.begin();
    let boxes = 0, rounds = 0, tips = 0, beacons = 0, sparks = 0, golds = 0;
    let drawn = 0;
    for (const L of loot) {
      if (drawn >= MAX_LOOT) break;
      const ly = lootDrawY(L, dt);
      const left = L.leftMs - (now - lootAt);
      if (left <= 0 || (left < LOOT_BLINK_MS && Math.floor(now / 180) % 2)) continue;
      drawn++;
      const bob = 0.045 * Math.sin(now / 320 + L.id);
      const y = ly + 0.29 + bob;
      M.makeTranslation(L.pos[0], y, L.pos[2]);
      Rm.makeRotationY(now / 650 + L.id);
      M.multiply(Rm);
      if (L.kind === 'med') {
        M.multiply(S.makeScale(1.45, 1.45, 1.45));
        lootPart(lootBoxes, boxes++, M, 0, 0, 0, 0.43, 0.24, 0.32, 0x174a31);
        // 윗면과 앞면에 밝은 초록 십자: 어느 쪽에서 접근해도 구급품으로 읽힌다.
        lootPart(lootBoxes, boxes++, M, 0, 0.124, 0, 0.08, 0.014, 0.23, 0x76ff9c);
        lootPart(lootBoxes, boxes++, M, 0, 0.125, 0, 0.25, 0.014, 0.075, 0x76ff9c);
        lootPart(lootBoxes, boxes++, M, 0, 0, -0.164, 0.07, 0.17, 0.014, 0x76ff9c);
        lootPart(lootBoxes, boxes++, M, 0, 0, -0.165, 0.20, 0.055, 0.014, 0x76ff9c);
        for (let j = 0; j < 4; j++) {
          const phase = now / 360 + L.id + j * Math.PI / 2;
          const size = 0.026 + 0.016 * (0.5 + 0.5 * Math.sin(phase * 1.7));
          lootPart(lootSparkles, sparks++, M, Math.cos(phase) * 0.32, 0.08 + (phase % 2.6) * 0.14, Math.sin(phase) * 0.25, size, size, size);
        }
      } else if (isChest(L.kind)) {
        // 보물 상자: 뚜껑과 빛기둥 색이 등급(파랑 희귀 이상 · 보라 영웅 이상 · 황금 전설). 황금 상자는 둘레에 금빛 반짝임이 돈다
        const def = LOOT_TYPES[L.kind];
        lootPart(lootBoxes, boxes++, M, 0, -0.045, 0, 0.70, 0.34, 0.48, 0x815126);
        lootPart(lootBoxes, boxes++, M, 0, 0.17, 0, 0.75, 0.13, 0.51, def.color);
        lootPart(lootBoxes, boxes++, M, -0.22, 0.01, 0, 0.07, 0.47, 0.54, 0xe5b857);
        lootPart(lootBoxes, boxes++, M, 0.22, 0.01, 0, 0.07, 0.47, 0.54, 0xe5b857);
        lootPart(lootBoxes, boxes++, M, 0, 0.10, -0.265, 0.12, 0.18, 0.035, 0xffe287);
        if (def.grade === 'legend') {
          for (let j = 0; j < 6; j++) {
            const phase = now / 340 + L.id + j * (Math.PI / 3);
            const size = 0.035 + 0.035 * Math.max(0, Math.sin(phase * 2.1));
            lootPart(lootGold, golds++, M, Math.cos(phase) * 0.55, -0.1 + ((phase * 0.45) % 1.3) * 0.7, Math.sin(phase) * 0.55, size, size, size);
          }
        }
        // 투명한 세로 빛기둥은 상자 위에 고정돼 먼 곳에서도 위치를 알 수 있다(색 = 등급).
        T.makeTranslation(L.pos[0], ly + 3.15, L.pos[2]);
        S.makeScale(1, 6.3, 1);
        P.copy(T).multiply(S);
        lootBeacon.setColorAt(beacons, C.setHex(def.beam));
        lootBeacon.setMatrixAt(beacons++, P);
      } else if (L.kind === 'shield') {
        // 무적의 방패: 선 금빛 방패(테두리·앞판·아래로 좁아지는 끝·흰 금빛 십자), 둘레를 도는 금빛 반짝임과 번쩍이는 별빛
        M.multiply(T.makeTranslation(0, 0.22, 0)).multiply(S.makeScale(1.3, 1.3, 1.3));
        lootPart(lootBoxes, boxes++, M, 0, 0.04, 0, 0.50, 0.50, 0.05, 0xc8901c);
        lootPart(lootBoxes, boxes++, M, 0, -0.26, 0, 0.36, 0.10, 0.05, 0xc8901c);
        lootPart(lootBoxes, boxes++, M, 0, -0.34, 0, 0.18, 0.08, 0.05, 0xc8901c);
        lootPart(lootBoxes, boxes++, M, 0, 0.05, 0, 0.42, 0.44, 0.07, LOOT_TYPES.shield.color);
        lootPart(lootBoxes, boxes++, M, 0, -0.24, 0, 0.28, 0.08, 0.07, LOOT_TYPES.shield.color);
        lootPart(lootBoxes, boxes++, M, 0, 0.02, 0, 0.07, 0.36, 0.09, 0xfff3b8);
        lootPart(lootBoxes, boxes++, M, 0, 0.08, 0, 0.28, 0.07, 0.09, 0xfff3b8);
        for (let j = 0; j < 7; j++) {
          const phase = now / 300 + L.id + j * (Math.PI * 2 / 7);
          const size = 0.03 + 0.03 * Math.max(0, Math.sin(phase * 2.3));
          lootPart(lootGold, golds++, M, Math.cos(phase) * 0.42, -0.3 + ((phase * 0.5) % 1.4) * 0.6, Math.sin(phase) * 0.42, size, size, size);
        }
        // 별빛: 방패 오른쪽 위에서 커졌다 작아지는 십자 빛
        const glint = Math.max(0, Math.sin(now / 260 + L.id * 1.3));
        lootPart(lootGold, golds++, M, 0.17, 0.22, -0.06, 0.03 + 0.22 * glint, 0.025, 0.025);
        lootPart(lootGold, golds++, M, 0.17, 0.22, -0.06, 0.025, 0.03 + 0.22 * glint, 0.025);
      } else {
        lootPart(lootBoxes, boxes++, M, 0, -0.11, 0, 0.34, 0.18, 0.23, 0x39434a);
        lootPart(lootBoxes, boxes++, M, 0, -0.013, 0, 0.36, 0.035, 0.24, 0x121e27);
        for (let j = -1; j <= 1; j++) {
          lootPart(lootRounds, rounds++, M, j * 0.105, 0.11, 0, 0.085, 0.24, 0.085, LOOT_TYPES.mag.color);
          lootPart(lootTips, tips++, M, j * 0.105, 0.275, 0, 0.08, 0.09, 0.08, 0xd48948);
        }
      }
      const r = lootRings.take();
      if (r) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 210 + L.id);
        r.position.set(L.pos[0], ly + 0.03, L.pos[2]);
        r.scale.setScalar(L.kind === 'med' ? 0.39 + 0.16 * pulse : isChest(L.kind) ? 0.52 : L.kind === 'shield' ? 0.5 + 0.12 * pulse : 0.42);
        r.material.color.setHex(LOOT_RING[L.kind] || LOOT_RING.mag);
        r.material.opacity = 0.42 + 0.32 * pulse;
      }
    }
    lootBoxes.count = boxes; lootRounds.count = rounds; lootTips.count = tips;
    lootBeacon.count = beacons; lootSparkles.count = sparks; lootGold.count = golds;
    for (let i = 0; i < lootMeshes.length; i++) {
      const m = lootMeshes[i];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    lootRings.end();
  }

  /** 보스 스킬 예고: 떨어질 자리 원, 돌진 길, 내려찍기·충격파 고리 */
  function drawTelegraphs(now) {
    teleDiscs.begin(); teleRings.begin(); teleRects.begin();
    breathOn = false;
    for (const b of bosses) {
      const e = ents.get(b.id);
      if (!e || !b.skill) continue;
      const kind = SKILL_CODE[b.skill];
      const sk = b.def.skills.find((s) => s.kind === kind) || {};
      const bp = e.prev || (e.hist.length ? e.hist[e.hist.length - 1].pos : null);
      if (!bp) continue;
      const tx = b.target[0], tz = b.target[1];
      const blink = 0.55 + 0.35 * Math.sin(now / 70);
      // 바닥 예고의 높이: 나는 보스(사신)는 발이 바닥 위 약 1.25 m에 떠 있다
      const foot = b.def.flying ? bp[1] - 1.25 : bp[1];
      if (b.skillPhase === 1) {
        if (kind === 'leap' || kind === 'blink') {
          // 도약 착지점·순간이동 자리: 처음 정한 자리에 움직이지 않는 빨간 원(바깥 고리 = 다 찬 크기). 도약은 작게 시작해 예고 동안 점점 커지고, 다 차면 뛴다
          const d = teleDiscs.take();
          const r = teleRings.take();
          const full = kind === 'leap' ? sk.radius || 4 : Math.max(1.2, (b.def.radius || 0.5) * (b.def.scale || 1) * 1.4);
          const wind = Math.max(1, sk.windup || 1000);
          const grow = kind === 'leap' ? clamp(1 - (b.skillLeftMs - (now - bossAt)) / wind, 0, 1) : 1;
          const y = groundNear(bp[1]) + 0.05;
          if (d) { d.position.set(tx, y, tz); d.scale.setScalar(full * (0.15 + 0.85 * grow)); d.material.opacity = 0.2 + 0.18 * blink + 0.15 * grow; }
          if (r) { r.position.set(tx, y + 0.01, tz); r.scale.setScalar(full); r.material.color.setHex(0xff2a2a); r.material.opacity = 0.35 + 0.3 * blink; }
        } else if (kind === 'pool' || kind === 'volley' || kind === 'barrage') {
          const d = teleDiscs.take();
          if (d) {
            const r = kind === 'pool' ? (sk.hazard && sk.hazard.r) || 3 : (sk.pool && sk.pool.r) || (sk.blast && sk.blast.r) || 1.8;
            d.position.set(tx, groundNear(bp[1]) + 0.05, tz);
            d.scale.setScalar(r);
            d.material.opacity = 0.18 + 0.2 * blink;
          }
        } else if (kind === 'breath') {
          // 화염 숨결이 덮을 앞쪽(주황, 사거리 × 부채꼴 너비의 띠). 예고가 끝날 때까지 겨눈 사람을 따라 돈다
          breathRect(bp, foot, tx, tz, sk, 0.16 + 0.22 * blink);
        } else if (kind === 'charge' || kind === 'disc') {
          // 돌진 길(빨강) · 낫 칼날이 날아갈 길(보라, 사거리까지 최대 20 m)
          const rect = teleRects.take();
          if (rect) {
            const dx = tx - bp[0], dz = tz - bp[2], len = Math.max(4, Math.hypot(dx, dz) + 4);
            rect.position.set(bp[0], foot + 0.05, bp[2]);
            rect.rotation.set(0, Math.atan2(-dx, -dz), 0);
            if (kind === 'disc') rect.scale.set(2 * (sk.r || 1), 1, Math.min(len, 20));
            else rect.scale.set(sk.width || 1.6, 1, Math.min(len, (sk.speed || 15) * ((sk.maxMs || 1000) / 1000)));
            rect.material.color.setHex(kind === 'disc' ? 0xb04cff : 0xff2a2a);
            rect.material.opacity = 0.16 + 0.22 * blink;
          }
        } else if (kind === 'slam' || kind === 'nova' || kind === 'scream' || kind === 'summon' || kind === 'heal' || kind === 'reap' || kind === 'skulls') {
          const r = teleRings.take();
          if (r) {
            const rr = kind === 'skulls' ? 2.5 : sk.radius || 5;
            r.position.set(bp[0], foot + 0.06, bp[2]);
            r.scale.setScalar(rr);
            r.material.color.setHex(kind === 'heal' ? 0x5cffb0 : kind === 'summon' ? 0x8a5cff : kind === 'reap' || kind === 'skulls' ? 0xb04cff : 0xff4a2a);
            r.material.opacity = 0.35 + 0.4 * blink;
          }
          // 회전 베기: 벨 자리 전체를 옅게 채운다
          if (kind === 'reap') {
            const d = teleDiscs.take();
            if (d) { d.position.set(bp[0], foot + 0.04, bp[2]); d.scale.setScalar(sk.radius || 5); d.material.opacity = 0.12 + 0.16 * blink; }
          }
        }
      } else if (b.skillPhase === 2 && kind === 'nova') {
        const r = teleRings.take();
        if (r) {
          r.position.set(bp[0], bp[1] + 0.08, bp[2]);
          r.scale.setScalar(Math.max(0.5, b.ringR));
          r.material.color.setHex(sk.shock ? 0x6ff0ff : 0xffb27a);
          r.material.opacity = 0.9;
        }
      } else if (b.skillPhase === 2 && kind === 'breath') {
        // 뿜는 중: 바닥 띠는 옅게, 입에서 불길 끝(스냅샷의 겨눈 자리) 쪽으로 일렁이는 불 원뿔 둘, 그리고 가운데와 양옆으로 불똥(초당 20번).
        // 날아오른 화룡(def.flight, ringR = 겨눈 높이 + 10)은 하늘에서 겨눈 자리로 내리뿜는다(바닥 띠 없음, 원뿔 길이는 겨눈 자리까지 + 3 m, flight.range까지)
        const air = b.ringR > 0 && b.def.flight ? b.def.flight : null;
        if (!air) breathRect(bp, foot, tx, tz, sk, 0.12);
        const fl = air || sk;
        const sc = b.def.scale || 1, dx = tx - bp[0], dz = tz - bp[2], l = Math.hypot(dx, dz) || 1;
        const ux = dx / l, uz = dz / l, mouth = [bp[0] + ux * 0.35 * sc, bp[1] + 1.5 * sc, bp[2] + uz * 0.35 * sc];
        const range = fl.range || 12, drop = mouth[1] - (air ? b.ringR - 10 : foot + 0.8);
        const len = (air ? Math.min(range, Math.hypot(l, drop) + 3) : range) * (0.95 + 0.05 * Math.sin(now * 0.05)), w = len * Math.tan(fl.cone || 0.4);
        const pitch = Math.atan2(drop, air ? l : len), cp = Math.cos(pitch), spn = Math.sin(pitch);
        breathOn = true;
        for (let i = 0; i < 2; i++) {
          const m = breathCones[i];
          m.position.set(mouth[0], mouth[1], mouth[2]);
          m.rotation.set(pitch, Math.atan2(ux, uz), now * 0.01 * (i ? -1 : 1));
          m.scale.set(w * (i ? 0.5 : 1), w * (i ? 0.5 : 1), len * (i ? 0.8 : 1));
          m.material.opacity = (i ? 0.26 : 0.16) + 0.07 * Math.sin(now * 0.04 + i * 2);
        }
        if (fx && fx.flameSpray && now - breathFxAt > 50) {
          breathFxAt = now;
          for (let j = -1; j <= 1; j++) {
            const a = j * (fl.cone || 0.4) * 0.6, c = Math.cos(a), s = Math.sin(a);
            fx.flameSpray(mouth, [mouth[0] + (ux * c - uz * s) * cp * 12, mouth[1] - spn * 12, mouth[2] + (ux * s + uz * c) * cp * 12]);
          }
        }
      } else if (b.skillPhase === 2 && (kind === 'leap' || kind === 'barrage')) {
        // 도약 착지점 · 포격 포탄이 떨어질 자리: 떨어질 때까지 진하게
        const d = teleDiscs.take();
        if (d) { d.position.set(tx, groundNear(bp[1]) + 0.05, tz); d.scale.setScalar(kind === 'leap' ? sk.radius || 4 : (sk.blast && sk.blast.r) || 2); d.material.opacity = 0.42; }
      }
    }
    teleDiscs.end(); teleRings.end(); teleRects.end();
    for (const m of breathCones) m.visible = breathOn;
    // 사슬꾼 그랩 예고: 겨눈 쪽으로 사거리만큼 바닥 선(폭 = 갈고리가 맞히는 폭 1.1 m). 깜박이며 진해진다
    hookRects.begin();
    for (const h of hookTele) {
      const r = hookRects.take();
      if (!r) break;
      r.position.set(h.x, h.y + 0.05, h.z);
      r.rotation.set(0, h.yaw, 0);
      r.scale.set(1.1, 1, h.len);
      r.material.opacity = 0.22 + 0.2 * (0.5 + 0.5 * Math.sin(now / 60));
    }
    hookRects.end();
    hookTele.length = 0;
  }
  let breathFxAt = 0, trailFxAt = 0;
  /** 화염 숨결 바닥 띠: 보스 발에서 (tx, tz) 쪽으로 사거리만큼, 폭 = 사거리 × sin(반각) */
  function breathRect(bp, foot, tx, tz, sk, opacity) {
    const rect = teleRects.take();
    if (!rect) return;
    const range = sk.range || 12;
    rect.position.set(bp[0], foot + 0.05, bp[2]);
    rect.rotation.set(0, Math.atan2(-(tx - bp[0]), -(tz - bp[2])), 0);
    rect.scale.set(range * Math.sin(sk.cone || 0.4), 1, range);
    rect.material.color.setHex(0xff7a1a);
    rect.material.opacity = opacity;
  }
  /** 바닥 높이를 모를 때 쓰는 근사(보스 발 높이) */
  const groundNear = (y) => y;

  function drawProjectiles(now) {
    const dt = (now - projAt) / 1000;
    let n = 0;
    let c = 0;
    let nd = 0, nt = 0;
    twisters.length = 0;
    // 메테오·십자 불덩이의 불꼬리(초당 약 16번, 그때 모든 메테오·불덩이에)
    const trail = !!(fx && fx.flameSpray) && now - trailFxAt > 60;
    if (trail) trailFxAt = now;
    for (const p of projectiles) {
      if (n >= MAX_PROJ) break;
      const t = Math.max(0, Math.min(dt, p.returnMs == null ? 0.6 : p.returnMs / 1000));
      const x = p.pos[0] + p.vel[0] * t, z = p.pos[2] + p.vel[2] * t;
      const y = p.pos[1] + p.vel[1] * t + (p.arc ? 0.5 * -12 * t * t : 0);
      if (p.kind === PROJECTILE_KINDS.twister) { twisters.push([x, y - 1.0, z, p.id]); continue; }   // 회오리: 고리 기둥(drawWinds)
      if (trail && (p.kind === PROJECTILE_KINDS.meteor || p.kind === PROJECTILE_KINDS.ember)) {
        // 메테오는 위로 긴 불꼬리, 불덩이는 뒤로 짧은 불꼬리
        const k = p.kind === PROJECTILE_KINDS.meteor ? 4 : 1.2, l = Math.hypot(p.vel[0], p.vel[1], p.vel[2]) || 1;
        fx.flameSpray([x, y, z], [x - (p.vel[0] / l) * k, y - (p.vel[1] / l) * k, z - (p.vel[2] / l) * k]);
      }
      if (p.kind === PROJECTILE_KINDS.disc) {
        // 낫 칼날: 수평으로 빠르게 돈다(몸판 하나 + 톱날 DISC_TEETH개)
        const spin = now * 0.028 + p.id;
        M.makeTranslation(x, y, z).multiply(Rm.makeRotationY(spin));
        discBody.setMatrixAt(nd++, M);
        for (let k = 0; k < DISC_TEETH; k++) {
          const a = spin + (k / DISC_TEETH) * Math.PI * 2;
          T.makeTranslation(x + Math.cos(a) * 0.8, y, z - Math.sin(a) * 0.8).multiply(Rm.makeRotationY(a + 0.5));
          discTeeth.setMatrixAt(nt++, T);
        }
        continue;
      }
      const sz = PROJ_SIZE[p.kind] || 0.2;
      M.makeTranslation(x, y, z);
      S.makeScale(sz, sz, sz);
      M.multiply(S);
      projMesh.setMatrixAt(n, M);
      projMesh.setColorAt(n, C.setHex(PROJ_COLOR[p.kind] || 0x9dff4a));
      n++;
      // 그랩 갈고리: 던진 사슬꾼의 오른손에서 갈고리까지 사슬
      const o = p.owner ? ents.get(p.owner) : null;
      if (o && o.prev && (!o.deadAt || p.target)) {
        const cy = Math.cos(o.prevYaw), sy = Math.sin(o.prevYaw);
        CH_A.set(o.prev[0] + (0.34 * cy + 0.6 * sy) * o.s, o.prev[1] + 1.43 * o.s, o.prev[2] + (-0.34 * sy - 0.6 * cy) * o.s);
        CH_B.set(x, y, z);
        const len = CH_A.distanceTo(CH_B);
        if (len > 0.05) {
          CH_Q.setFromUnitVectors(CH_Z, CH_D.subVectors(CH_B, CH_A).divideScalar(len));
          M.compose(CH_A.add(CH_B).multiplyScalar(0.5), CH_Q, CH_S.set(1, 1, len));
          chainMesh.setMatrixAt(c++, M);
        }
      }
    }
    discBody.count = nd; discTeeth.count = nt;
    discBody.instanceMatrix.needsUpdate = true; discTeeth.instanceMatrix.needsUpdate = true;
    chainMesh.count = c;
    chainMesh.instanceMatrix.needsUpdate = true;
    projMesh.count = n;
    projMesh.instanceMatrix.needsUpdate = true;
    if (projMesh.instanceColor) projMesh.instanceColor.needsUpdate = true;
  }

  function drawHazards(now) {
    hazDiscs.begin(); hazRings.begin();
    const dt = now - hazAt;
    for (const h of hazards) {
      const left = h.leftMs - dt;
      if (left <= 0) continue;
      const d = hazDiscs.take();
      if (!d) break;
      d.position.set(h.pos[0], h.pos[1] + 0.03, h.pos[2]);
      const color = HAZ_COLOR[h.kind] || 0x7dff3a;
      d.material.color.setHex(color);
      const ring = hazRings.take();
      if (h.kind === HAZARD_KINDS.meteor) {
        // 메테오 낙하 예고: 빨간 원이 작게 시작해 떨어질 때 다 찬다(바깥 고리 = 맞는 반경), 빠르게 깜박인다
        const grow = clamp(1 - left / h.ms, 0, 1), blink = 0.5 + 0.5 * Math.sin(now / 60);
        d.scale.setScalar(h.r * (0.15 + 0.85 * grow));
        d.material.opacity = 0.25 + 0.2 * grow + 0.12 * blink;
        if (ring) { ring.position.set(h.pos[0], h.pos[1] + 0.05, h.pos[2]); ring.scale.setScalar(h.r); ring.material.color.setHex(color); ring.material.opacity = 0.55 + 0.35 * blink; }
        continue;
      }
      d.scale.setScalar(h.r);
      d.material.opacity = Math.min(1, left / 600) * (0.26 + 0.08 * Math.sin(now / 210 + h.id));
      if (ring) {
        ring.position.set(h.pos[0], h.pos[1] + 0.05, h.pos[2]);
        ring.scale.setScalar(h.r);
        ring.material.color.setHex(color);
        ring.material.opacity = Math.min(1, left / 600) * (0.5 + 0.15 * Math.sin(now / 180 + h.id));
      }
      drawWisps(h, now, color, h.kind === HAZARD_KINDS.fire ? 1.4 : h.kind === HAZARD_KINDS.gas ? 1.7 : 0.9);
    }
    hazDiscs.end(); hazRings.end();
  }

  /* ---------- 열차·스크린 도어(지하철 horde.train) ----------
   * 방장의 열차 단계(스냅샷 train: { state, ms })에 맞춰 양쪽 선로의 열차가 들어오고(arrive) 서서 문을 열고(open) 닫고(close) 떠난다(depart).
   * 승강장 쪽 스크린 도어 미닫이 유리와 열차 문도 함께 열린다. 충돌은 맵의 열차 충돌체(solids의 train, builder.js setTrain이 단계에 맞춰 켜고 끈다)가 맡는다.
   * 스크린 도어 문짝 유리는 총·칼로 깰 수 있어(맵 breakable 'sdd…') 금 무늬 단계를 문짝마다 겹쳐 그리고, 깨지면 유리를 감춘다(철 틀은 남는다).
   * 열차는 3칸이고 겉(스테인리스 차체·초록 띠·창·운전실·대차·바퀴·지붕 냉방기)과 객실 안(긴 의자·노약자석·칸막이·기둥·손잡이·선반·천장 조명·광고·문 위 안내 화면·
   * 연결 통로 문)을 함께 만든다. 같은 재질끼리 정점 색으로 한 지오메트리에 합쳐 열차 하나가 그리기 호출 너덧이다(문짝은 InstancedMesh). 선로 침목도 여기서 함께 그린다 */
  let trainCfg = null, trainRoot = null, trainGeos = [], trainMats = [];
  let trains = [], screen = null, trainLast = null, trainAt = 0, trainShown = null;
  let trainBroken = new Set(), trainCracks = new Map();
  const trainM4 = new THREE.Matrix4();
  const ZERO_M4 = new THREE.Matrix4().makeScale(0, 0, 0);
  function disposeTrain() {
    if (trainRoot) scene.remove(trainRoot);
    for (const g of trainGeos) g.dispose();
    for (const m of trainMats) m.dispose();
    trainRoot = null; trainGeos = []; trainMats = []; trains = []; screen = null; trainLast = null; trainShown = null; trainBroken = new Set(); trainCracks = new Map();
  }
  /** 정점 색 지오메트리 합치기: box(x0,y0,z0,x1,y1,z1,색) · cyl(가운데, 반지름, 길이, 축 'x'|'y'|'z', 색) → build() */
  function vcBatch() {
    const pos = [], nor = [], col = [];
    const c = new THREE.Color();
    const add = (g, m, color) => {
      const ng = g.index ? g.toNonIndexed() : g;
      ng.applyMatrix4(m);
      const p = ng.attributes.position.array, n = ng.attributes.normal.array;
      c.set(color);
      for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c.r, c.g, c.b); }
      if (ng !== g) ng.dispose();
      g.dispose();
    };
    return {
      box(x0, y0, z0, x1, y1, z1, color) {
        add(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), trainM4.makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);
      },
      cyl(x, y, z, r, len, axis, color, seg = 14) {
        const g = new THREE.CylinderGeometry(r, r, len, seg);
        if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
        add(g, trainM4.makeTranslation(x, y, z), color);
      },
      build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeBoundingSphere();
        trainGeos.push(g);
        return g;
      }
    };
  }
  /**
   * 열차 한 대(선로 tk)를 선로 좌표에 만든다(p = 승강장 쪽 부호). body = 빛 받는 것(차체·객실), lit = 스스로 빛나는 것(조명·안내 화면·광고·등),
   * glass = 창·칸막이 유리(반투명). 승강장 쪽 문짝은 따로(InstancedMesh). 칸 구간·차체 반폭·객실 바닥은 맵의 horde.train(collision.js hordeTrain)과 같다
   */
  function buildTrainBody(c, tk, p) {
    const body = vcBatch(), lit = vcBatch(), glass = vcBatch();
    const z0 = tk.z, yR = c.y + 0.12, half = c.doorW / 2, HW = c.hw, F = c.floor;
    const IN = HW - 0.08;                                 // 객실 안 벽면 |z − z0|(바깥 스테인리스 0.03 + 안 판 0.05)
    const TOP = 3.05, CEIL = F + 2.54, DOOR_TOP = 2.1;    // 차체 옆벽 윗끝, 객실 천장 밑면, 문간 윗면
    const WIN0 = F + 0.98, WIN1 = F + 1.92;               // 창 아래·위
    const AD0 = F + 1.99, AD1 = F + 2.3;                  // 창 위 광고 틀
    const front = tk.dir > 0 ? c.x1 : c.x0;               // 들어오는 쪽 끝이 앞(전조등), 반대 끝은 미등
    const STEEL = 0xc9cfd5, STEEL_D = 0xaab2b9, GREEN = 0x23a046, DARK = 0x22272c, UNDER = 0x34383d;
    const PANEL = 0xe6e4dc, CEIL_C = 0xdcdad3, FLOOR_C = 0x6c7075, FLOOR_MID = 0x878b90, POLE = 0xd8dde1, RACK = 0xb7bdc3;
    const SEAT = 0x2d68b0, SEAT_BACK = 0x285d9d, SEAT_PRI = 0xd24f3a, SEAT_PRI_BACK = 0xbd4532, YELLOW = 0xf2c230;
    const ADS = [0xf2d0a4, 0xbfe3f0, 0xf4b6c2, 0xd8eab0, 0xffe7a1, 0xc9c2f0, 0xa9e0d2];
    let adN = (tk.z < 0 ? 0 : 3);
    /** 옆벽 한 토막(x0~x1, y0~y1): 바깥 스테인리스 겉판 + 안 판. 안 판은 yIn까지(천장 위는 겉판만) */
    const wallPiece = (s, x0, x1, y0, y1, yIn = y1) => {
      const zo = z0 + s * HW, zi = z0 + s * IN;
      body.box(x0, y0, zo - s * 0.03, x1, y1, zo, STEEL);
      if (yIn > y0) body.box(x0, y0, zi, x1, Math.min(y1, yIn), zo - s * 0.03, PANEL);
    };
    c.cars.forEach(({ a, b }, k) => {
      const ds = c.doors.filter((d) => d > a && d < b);
      const ends = [k === 0, k === c.cars.length - 1];   // 운전실 쪽 끝인가(앞·뒤)
      // 바닥 밑 치마 · 객실 바닥(가운데 밝은 띠) · 천장 · 지붕 두 단
      body.box(a + 0.15, -0.12, z0 - HW + 0.07, b - 0.15, F - 0.04, z0 + HW - 0.07, UNDER);
      body.box(a, F - 0.04, z0 - IN, b, F, z0 + IN, FLOOR_C);
      body.box(a + 0.3, F, z0 - 0.34, b - 0.3, F + 0.004, z0 + 0.34, FLOOR_MID);
      lit.box(a, CEIL, z0 - IN, b, CEIL + 0.05, z0 + IN, CEIL_C);   // 천장 판은 조명에 밝게 비친 색으로(아래를 보는 면이 어두워지지 않게)
      body.box(a + 0.05, TOP, z0 - HW + 0.08, b - 0.05, 3.2, z0 + HW - 0.08, STEEL_D);
      body.box(a + 0.1, 3.2, z0 - HW + 0.32, b - 0.1, 3.32, z0 + HW - 0.32, STEEL_D);
      // 천장: 가운데 냉방 덕트 덮개(송풍구 줄) · 양옆 조명 줄 두 개 · 칸 끝 감시 카메라
      lit.box(a + 0.4, CEIL - 0.06, z0 - 0.3, b - 0.4, CEIL, z0 + 0.3, 0xd3d3cd);
      for (let x = a + 1.2; x < b - 0.8; x += 1.6) lit.box(x - 0.35, CEIL - 0.063, z0 - 0.2, x + 0.35, CEIL - 0.06, z0 + 0.2, 0x8d9094);
      for (const s of [-1, 1]) {
        const zl = z0 + s * 0.68;
        lit.box(a + 0.45, CEIL - 0.03, zl - 0.15, b - 0.45, CEIL, zl + 0.15, 0xc3c6c8);
        lit.box(a + 0.5, CEIL - 0.034, zl - 0.11, b - 0.5, CEIL - 0.03, zl + 0.11, 0xf6f9ff);
      }
      for (const [x, o] of [[a, 1], [b, -1]]) body.box(Math.min(x + o * 0.12, x + o * 0.26), CEIL - 0.16, z0 + 0.5, Math.max(x + o * 0.12, x + o * 0.26), CEIL - 0.02, z0 + 0.7, 0x2a2e33);
      // 바깥 지붕 냉방기 둘
      for (const u of [0.27, 0.73]) {
        const xm = a + (b - a) * u;
        body.box(xm - 1.3, 3.32, z0 - 0.85, xm + 1.3, 3.56, z0 + 0.85, 0xb9c0c6);
        for (let g = -1; g <= 1; g++) body.box(xm - 1.1, 3.56, z0 + g * 0.45 - 0.12, xm + 1.1, 3.58, z0 + g * 0.45 + 0.12, DARK);
      }
      // 대차 둘: 틀 · 바퀴 넷 · 축상자, 바닥 밑 기기 상자(대차 사이)
      for (const bx of [a + 2.7, b - 2.7]) {
        body.box(bx - 1.35, yR + 0.22, z0 - 1.05, bx + 1.35, yR + 0.48, z0 + 1.05, 0x2b2f33);
        // 대차 위 받침(선로가 깊어도 차체 밑면까지 닿는다)
        if (yR + 0.48 < -0.12) body.box(bx - 0.7, yR + 0.48, z0 - 0.9, bx + 0.7, -0.12, z0 + 0.9, 0x2b2f33);
        for (const wx of [-0.95, 0.95]) for (const s of [-1, 1]) {
          body.cyl(bx + wx, yR + 0.3, z0 + s * 0.72, 0.3, 0.12, 'z', 0x3b3e41);
          body.box(bx + wx - 0.16, yR + 0.2, z0 + s * 0.88, bx + wx + 0.16, yR + 0.42, z0 + s * 1.0, 0x55595d);
        }
      }
      // 바닥 밑 기기 상자: 차체 밑면에서 바퀴 윗줄(선로 바닥 + 0.75)까지 내려온다
      const under = Math.min(-0.3, yR + 0.63);
      body.box(a + 4.6, under, z0 - 1.0, a + (b - a) * 0.45, -0.12, z0 + 1.0, UNDER);
      body.box(a + (b - a) * 0.55, under + 0.04, z0 - 0.9, b - 4.6, -0.12, z0 + 0.9, UNDER);

      // 옆벽: 문간(승강장 쪽은 열린 문간, 반대쪽은 닫힌 문)을 뺀 토막마다 아랫단·창 줄·윗단. 창은 문과 문 사이(칸 끝 0.7 m, 문 옆 0.35 m는 기둥)
      const solid = [];
      let cur = a;
      for (const d of ds) { solid.push([cur, d - half]); cur = d + half; }
      solid.push([cur, b]);
      const wins = [];
      const we = [a + 0.7, ...ds.flatMap((d) => [d - half - 0.35, d + half + 0.35]), b - 0.7];
      for (let i = 0; i + 1 < we.length; i += 2) if (we[i + 1] - we[i] >= 0.6) wins.push([we[i], we[i + 1]]);
      for (const s of [-1, 1]) {
        const zo = z0 + s * HW, zi = z0 + s * IN, inward = -s;
        for (const [u0, u1] of solid) {
          wallPiece(s, u0, u1, F, WIN0);
          wallPiece(s, u0, u1, WIN1, TOP, CEIL);
          // 창 줄: 창이 아닌 곳은 기둥 벽
          let x = u0;
          for (const [w0, w1] of wins) {
            if (w1 <= u0 || w0 >= u1) continue;
            if (w0 > x) wallPiece(s, x, w0, WIN0, WIN1);
            x = Math.max(x, w1);
          }
          if (x < u1) wallPiece(s, x, u1, WIN0, WIN1);
          // 초록 띠(바깥 아래)
          body.box(u0, 0.86, zo - s * 0.004, u1, 1.1, zo + s * 0.008, GREEN);
        }
        body.box(a, 2.55, zo - s * 0.004, b, 2.61, zo + s * 0.008, GREEN);
        for (const [w0, w1] of wins) {
          // 창: 유리 · 바깥 검은 고무 틀 · 안 창턱 · 창살
          glass.box(w0, WIN0, zo - s * 0.05, w1, WIN1, zo - s * 0.04, 0x9cc4d4);
          body.box(w0 - 0.05, WIN0 - 0.05, zo, w1 + 0.05, WIN0, zo + s * 0.012, DARK);
          body.box(w0 - 0.05, WIN1, zo, w1 + 0.05, WIN1 + 0.05, zo + s * 0.012, DARK);
          body.box(w0, WIN0 - 0.02, zi + inward * 0.06, w1, WIN0, zi, 0xcfd1cf);
          const panes = Math.max(1, Math.round((w1 - w0) / 1.6));
          for (let q = 1; q < panes; q++) { const xm = w0 + ((w1 - w0) * q) / panes; body.box(xm - 0.04, WIN0, zi, xm + 0.04, WIN1, zo, DARK); }
          // 창 위 광고 틀(안): 틀 + 불 켜진 광고 판
          body.box(w0, AD0, zi + inward * 0.03, w1, AD1, zi, 0xc8c6bf);
          const n = Math.max(1, Math.round((w1 - w0) / 1.25));
          for (let q = 0; q < n; q++) {
            const x0 = w0 + ((w1 - w0) * q) / n + 0.05, x1 = w0 + ((w1 - w0) * (q + 1)) / n - 0.05;
            lit.box(x0, AD0 + 0.04, zi + inward * 0.031, x1, AD1 - 0.04, zi + inward * 0.034, ADS[adN++ % ADS.length]);
          }
        }
        for (const d of ds) {
          // 문 위: 상인방(바깥·안), 바깥 표시등, 안의 노선 안내 화면(검은 틀 · 행선 글줄 · 노선 띠)
          wallPiece(s, d - half, d + half, DOOR_TOP, TOP, CEIL);
          lit.box(d - 0.12, 2.2, zo + s * 0.008, d + 0.12, 2.3, zo + s * 0.03, 0xffb340);
          body.box(d - 0.56, DOOR_TOP + 0.06, zi + inward * 0.07, d + 0.56, DOOR_TOP + 0.36, zi, 0x15181b);
          lit.box(d - 0.5, DOOR_TOP + 0.1, zi + inward * 0.071, d + 0.5, DOOR_TOP + 0.32, zi + inward * 0.073, 0x0d2033);
          lit.box(d - 0.44, DOOR_TOP + 0.24, zi + inward * 0.074, d + 0.12, DOOR_TOP + 0.29, zi + inward * 0.075, 0xffa133);
          lit.box(d - 0.44, DOOR_TOP + 0.14, zi + inward * 0.074, d + 0.44, DOOR_TOP + 0.16, zi + inward * 0.075, 0x2fd06a);
          // 문간 양옆 틀(안쪽으로 접힌 스테인리스)
          for (const t of [-1, 1]) body.box(d + t * half - (t > 0 ? 0 : 0.05), F, zi, d + t * half + (t > 0 ? 0.05 : 0), DOOR_TOP, zo, 0xb8bfc5);
          if (s === p) {
            // 열린 문간: 알루미늄 문턱판 · 노란 발 디딤 띠
            body.box(d - half, F - 0.02, zi, d + half, F + 0.003, zo + s * 0.03, 0x9aa1a7);
            body.box(d - half + 0.1, F, zi + inward * 0.32, d + half - 0.1, F + 0.005, zi, YELLOW);
          } else {
            // 닫힌 문(반대쪽): 문짝 두 장(바깥·안 판) · 가운데 틈 · 어두운 창(굴 벽이 비친다)
            body.box(d - half, F, zo - s * 0.03, d + half, DOOR_TOP, zo, 0xbcc3c9);
            body.box(d - half, F, zi, d + half, DOOR_TOP, zo - s * 0.03, 0xc9ced3);
            for (const side of [zo + s * 0.004, zi + inward * 0.004]) body.box(d - 0.012, F, side - 0.003, d + 0.012, DOOR_TOP, side + 0.003, DARK);
            for (const t of [-1, 1]) for (const side of [zo + s * 0.006, zi + inward * 0.006]) body.box(d + t * half / 2 - 0.28, F + 1.05, side - 0.003, d + t * half / 2 + 0.28, F + 1.85, side + 0.003, 0x1b2228);
          }
        }
      }

      // 긴 의자(문과 문 사이, 양쪽 벽): 스테인리스 받침 · 아래 난방기 · 방석 · 등받이 · 자리 홈. 칸 끝 자리는 노약자석(붉은 방석·노란 손잡이)
      for (let i = 0; i < ds.length + 1; i++) {
        const x0 = i ? ds[i - 1] + half + 0.35 : a + 0.12, x1 = i < ds.length ? ds[i] - half - 0.35 : b - 0.12;
        if (x1 - x0 < 0.8) continue;
        const pri = i === 0 || i === ds.length;
        const cushion = pri ? SEAT_PRI : SEAT, back = pri ? SEAT_PRI_BACK : SEAT_BACK;
        for (const s of [-1, 1]) {
          const zi = z0 + s * IN, inward = -s, zf = zi + inward * 0.5;
          body.box(x0, F + 0.14, zi + inward * 0.44, x1, F + 0.36, zi, 0xa7adb3);
          body.box(x0 + 0.05, F, zi + inward * 0.3, x1 - 0.05, F + 0.14, zi, 0x474c52);
          body.box(x0 + 0.02, F + 0.36, zf, x1 - 0.02, F + 0.45, zi + inward * 0.02, cushion);
          body.box(x0 + 0.02, F + 0.48, zi + inward * 0.09, x1 - 0.02, F + 0.95, zi + inward * 0.01, back);
          const seats = Math.max(1, Math.round((x1 - x0) / 0.46));
          for (let q = 1; q < seats; q++) {
            const xm = x0 + ((x1 - x0) * q) / seats;
            body.box(xm - 0.008, F + 0.45, zf + s * 0.02, xm + 0.008, F + 0.453, zi + inward * 0.03, 0x1d3f6b);
            body.box(xm - 0.008, F + 0.5, zi + inward * 0.092, xm + 0.008, F + 0.93, zi + inward * 0.095, 0x1d3f6b);
          }
          // 의자 끝 칸막이(문 쪽): 유리판 · 위 손잡이 봉 · 바닥에서 천장까지 기둥
          for (const [xe, open] of [[x0, i > 0], [x1, i < ds.length]]) {
            if (!open) continue;
            glass.box(xe - 0.01, F + 0.2, zi + inward * 0.6, xe + 0.01, F + 1.2, zi, 0xbcd6de);
            body.box(xe - 0.018, F + 1.2, zi + inward * 0.62, xe + 0.018, F + 1.24, zi, POLE);
            body.cyl(xe, (F + CEIL) / 2, zi + inward * 0.62, 0.02, CEIL - F, 'y', POLE, 8);
          }
          // 손잡이 봉(의자 앞 위) · 손잡이(끈 + 둥근 손잡이) · 선반(봉 넷 + 받침)
          const zb = zi + inward * 0.52;
          body.cyl((x0 + x1) / 2, 1.9, zb, 0.015, x1 - x0, 'x', POLE, 6);
          const h = pri ? YELLOW : 0xf1f0ea;
          for (let x = x0 + 0.25; x < x1 - 0.15; x += 0.38) {
            body.box(x - 0.014, 1.64, zb - 0.006, x + 0.014, 1.9, zb + 0.006, 0x3a3f45);
            body.box(x - 0.075, 1.5, zb - 0.012, x - 0.055, 1.65, zb + 0.012, h);
            body.box(x + 0.055, 1.5, zb - 0.012, x + 0.075, 1.65, zb + 0.012, h);
            body.box(x - 0.075, 1.48, zb - 0.014, x + 0.075, 1.51, zb + 0.014, h);
          }
          for (const off of [0.06, 0.15, 0.24, 0.33]) body.box(x0, 1.99, zi + inward * off - 0.01, x1, 2.01, zi + inward * off + 0.01, RACK);
          const brackets = Math.max(1, Math.round((x1 - x0) / 1.6));
          for (let q = 0; q <= brackets; q++) { const x = x0 + 0.1 + ((x1 - x0 - 0.2) * q) / brackets; body.box(x - 0.015, 1.96, Math.min(zi, zi + inward * 0.36), x + 0.015, 2.03, Math.max(zi, zi + inward * 0.36), RACK); }
        }
      }

      // 칸 양 끝 벽(안): 판 · 문 위 안내판 · 문 양옆 기둥. 운전실 쪽은 승무원실 문(어두운 창)이 닫혀 있고,
      // 칸 사이 연결 통로 문은 옆으로 밀려 열려 있다(요청 2026-12-03): 문간(폭 0.96 m, 높이 1.98 m)을 비우고 문짝은 문간 옆 판 위에 그린다
      for (const [x, o, cab] of [[a, 1, ends[0]], [b, -1, ends[1]]]) {
        const xi = x + o * 0.06, xd = xi + o * 0.02;
        const xa = Math.min(x, xi), xb = Math.max(x, xi);
        if (cab) body.box(xa, F, z0 - IN, xb, CEIL, z0 + IN, PANEL);
        else {
          body.box(xa, F, z0 - IN, xb, CEIL, z0 - 0.48, PANEL);
          body.box(xa, F, z0 + 0.48, xb, CEIL, z0 + IN, PANEL);
          body.box(xa, F + 1.98, z0 - 0.48, xb, CEIL, z0 + 0.48, PANEL);
        }
        body.box(xa, CEIL, z0 - HW, xb, TOP, z0 + HW, STEEL);
        const dz = cab ? 0 : 0.86;   // 열린 문짝은 문간 옆(+z)으로 밀려 있다
        body.box(Math.min(xi, xd), F, z0 + dz - 0.48, Math.max(xi, xd), F + 1.98, z0 + dz + 0.48, cab ? 0x9aa2a9 : 0xb9c0c6);
        lit.box(Math.min(xd, xd + o * 0.003), F + 1.1, z0 + dz - 0.26, Math.max(xd, xd + o * 0.003), F + 1.78, z0 + dz + 0.26, cab ? 0x2a3138 : 0x9fb8c4);
        if (cab) body.box(Math.min(xd, xd + o * 0.03), F + 0.95, z0 + 0.32, Math.max(xd, xd + o * 0.03), F + 1.1, z0 + 0.4, POLE);
        lit.box(Math.min(xi, xi + o * 0.02), F + 2.05, z0 - 0.42, Math.max(xi, xi + o * 0.02), F + 2.22, z0 + 0.42, cab ? 0x3a3f45 : 0x1a5ea8);
        for (const s of [-1, 1]) body.cyl(x + o * 0.5, (F + CEIL) / 2, z0 + s * 0.75, 0.02, CEIL - F, 'y', POLE, 8);
      }
    });
    // 칸 사이 연결 막(주름): 가운데로 사람이 지나가는 통로(폭 0.96 m, 높이 1.98 m)를 비운다. 바닥판은 객실 바닥과 같은 높이
    for (let k = 0; k + 1 < c.cars.length; k++) {
      const x = (c.cars[k].b + c.cars[k + 1].a) / 2;
      for (const s of [-1, 1]) body.box(x - 0.22, 0.15, Math.min(z0 + s * 0.48, z0 + s * 1.12), x + 0.22, 2.9, Math.max(z0 + s * 0.48, z0 + s * 1.12), 0x2a2e33);
      body.box(x - 0.22, F + 1.98, z0 - 0.48, x + 0.22, 2.9, z0 + 0.48, 0x2a2e33);
      body.box(x - 0.22, 0.15, z0 - 0.48, x + 0.22, F, z0 + 0.48, 0x6b7075);
    }
    // 운전실 두 끝: 앞판 · 앞창 · 행선 표시 · 등 · 연결기
    for (const end of [c.x0, c.x1]) {
      const o = end === c.x1 ? 1 : -1, f = end + o * 0.32;
      const xa = Math.min(end, f), xb = Math.max(end, f);
      body.box(xa, 0.1, z0 - HW + 0.05, xb, 3.0, z0 + HW - 0.05, 0xe2e6e9);
      body.box(xa, 0.86, z0 - HW + 0.04, xb, 1.1, z0 + HW - 0.04, GREEN);
      body.box(f - o * 0.01, 1.45, z0 - 1.15, f + o * 0.01, 2.6, z0 + 1.15, 0x10161b);
      lit.box(f - o * 0.005, 2.68, z0 - 0.8, f + o * 0.015, 2.9, z0 + 0.8, 0xffa733);
      const head = end === front;
      for (const s of [-1, 1]) {
        lit.box(f, 0.5, z0 + s * 0.82, f + o * 0.02, 0.72, z0 + s * 1.12, head ? 0xfff6dc : 0x5a1410);
        lit.box(f, 0.5, z0 + s * 0.55, f + o * 0.02, 0.72, z0 + s * 0.75, head ? 0x5a1410 : 0xff2a1c);
      }
      body.box(Math.min(f, f + o * 0.35), -0.05, z0 - 0.22, Math.max(f, f + o * 0.35), 0.25, z0 + 0.22, DARK);
    }
    return { body: body.build(), lit: lit.build(), glass: glass.build() };
  }
  /**
   * 맵의 열차(maps/collision.js hordeTrain)를 받는다. null이면 지운다.
   * doors = 스크린 도어 문간마다 깰 수 있는 문짝 [{ index(맵 breakable 번호), x, z }](world.js가 맵에서 찾아 준다)
   */
  function setTrain(cfg, doors = []) {
    disposeTrain();
    trainCfg = cfg || null;
    if (!trainCfg) return;
    const mat = (m) => { trainMats.push(m); return m; };
    const bodyMat = mat(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const litMat = mat(new THREE.MeshBasicMaterial({ vertexColors: true }));
    const glassMat = mat(new THREE.MeshBasicMaterial({ color: 0xa8dcff, transparent: true, opacity: 0.26, depthWrite: false }));
    const winMat = mat(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthWrite: false }));
    const c = trainCfg, half = c.doorW / 2;
    trainRoot = new THREE.Group();
    trainRoot.name = 'horde:train';
    trainRoot.visible = active;
    // 열차 문짝: 판 · 창(객실 불빛) · 양쪽 고무 틀
    const leaf = vcBatch();
    leaf.box(-half / 2, -1.01, -0.02, half / 2, 1.01, 0.02, 0xc4cbd1);
    leaf.box(-half / 2 + 0.14, 0.12, 0.02, half / 2 - 0.14, 0.9, 0.028, 0xa9c0c9);
    for (const s of [-1, 1]) leaf.box(s * half / 2 - 0.025, -1.01, -0.025, s * half / 2 + 0.025, 1.01, 0.03, 0x23272b);
    const leafGeo = leaf.build();
    // 스크린 도어 문짝: 철 틀(아래 발판 판) + 유리
    const sd = vcBatch(), H = c.doorH;
    sd.box(-half / 2 + 0.01, 0, -0.03, half / 2 - 0.01, 0.28, 0.03, 0x8e979f);
    sd.box(-half / 2 + 0.01, H - 0.08, -0.03, half / 2 - 0.01, H, 0.03, 0x8e979f);
    for (const s of [-1, 1]) sd.box(s * (half / 2 - 0.01) - 0.03, 0, -0.035, s * (half / 2 - 0.01) + 0.03, H, 0.035, 0x8e979f);
    sd.box(-half / 2 + 0.1, 1.0, -0.035, half / 2 - 0.1, 1.08, 0.035, 0xd23a2a);   // 유리에 붙은 빨간 주의 띠
    const sdGeo = sd.build();
    const sdGlass = new THREE.BoxGeometry(half - 0.08, H - 0.36, 0.02);
    sdGlass.translate(0, 0.28 + (H - 0.36) / 2, 0);
    trainGeos.push(sdGlass);
    // 선로 침목(움직이지 않음): 선 열차 양 끝에서 12 m 더(굴 속까지)
    const bed = vcBatch();
    for (const tk of c.tracks) for (let x = c.x0 - 12; x <= c.x1 + 12; x += 0.65) bed.box(x - 0.12, c.y, tk.z - 1.25, x + 0.12, c.y + 0.07, tk.z + 1.25, 0x5f5a54);
    trainRoot.add(new THREE.Mesh(bed.build(), bodyMat));
    const nLeaves = c.doors.length * 2;
    const sdFrames = new THREE.InstancedMesh(sdGeo, bodyMat, nLeaves * c.tracks.length);
    const sdPanes = new THREE.InstancedMesh(sdGlass, glassMat, nLeaves * c.tracks.length);
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.1, 0.04), mat(new THREE.MeshBasicMaterial({ color: 0xffffff })), c.doors.length * c.tracks.length);
    trainGeos.push(lamps.geometry);
    for (const m of [sdFrames, sdPanes, lamps]) { m.frustumCulled = false; trainRoot.add(m); }
    // 문짝 유리 금 무늬: 단계(1~3)마다 InstancedMesh 하나. 그 단계인 문짝 자리에만 행렬을 두고 나머지는 0 크기
    const crackTex = crackTextures(THREE);
    const cracks = [];
    if (crackTex) {
      const crackGeo = new THREE.PlaneGeometry(half - 0.08, H - 0.36);
      crackGeo.translate(0, 0.28 + (H - 0.36) / 2, 0);
      trainGeos.push(crackGeo);
      for (let k = 1; k <= 3; k++) {
        trainMats.push(crackTex[k]);
        const m = new THREE.InstancedMesh(crackGeo, mat(new THREE.MeshBasicMaterial({ map: crackTex[k], transparent: true, depthWrite: false, side: THREE.DoubleSide })), nLeaves * c.tracks.length);
        m.frustumCulled = false;
        m.renderOrder = 3;
        trainRoot.add(m);
        cracks.push(m);
      }
    }
    screen = { frames: sdFrames, panes: sdPanes, lamps, cracks, slots: [], lampSlots: [] };
    const doorOf = (x, z) => { const f = (Array.isArray(doors) ? doors : []).find((o) => Math.abs(o.x - x) < 0.5 && Math.abs(o.z - z) < 0.5); return f ? f.index : -1; };
    for (const tk of c.tracks) {
      // 승강장은 두 선로 사이에 있으므로 승강장 쪽은 선로 z의 반대 부호 쪽
      const p = tk.z < 0 ? 1 : -1;
      const g = new THREE.Group();
      const parts = buildTrainBody(c, tk, p);
      const win = new THREE.Mesh(parts.glass, winMat);
      win.renderOrder = 2;
      g.add(new THREE.Mesh(parts.body, bodyMat), new THREE.Mesh(parts.lit, litMat), win);
      const leaves = new THREE.InstancedMesh(leafGeo, bodyMat, nLeaves);
      leaves.frustumCulled = false;
      g.add(leaves);
      trainRoot.add(g);
      const slots = [];
      for (const d of c.doors) for (const s of [-1, 1]) slots.push({ x: d + s * half / 2, s });
      trains.push({ g, dir: tk.dir, z: tk.z, p, leaves, slots, leafZ: tk.z + p * (c.hw + 0.03) });
      const ez = -p * c.edge;
      for (const d of c.doors) {
        for (const s of [-1, 1]) screen.slots.push({ x: d + s * half / 2, s, z: ez, bk: doorOf(d, ez) });
        screen.lampSlots.push({ x: d + 0.62, z: ez + p * 0.17 });
      }
    }
    scene.add(trainRoot);
  }
  const trainColor = new THREE.Color();
  /** 열차 그리기: 단계와 그 단계에 들어간 지 지난 시간으로 자리·문 열림을 잰다. 단계가 바뀌면 소리를 낸다 */
  function drawTrain(now) {
    if (!trainCfg || !trainRoot) return;
    const c = trainCfg;
    const st = trainLast ? trainLast.state : 'gone';
    const since = trainLast ? trainLast.ms + (now - trainAt) : 0;
    if (st !== trainShown) {
      if (st === 'arrive' || st === 'depart') for (const t of trains) play('train_rumble', { pos: [0, 1.6, t.z] });
      else if ((st === 'open' || st === 'close') && trainShown) play('door_chime', { pos: [0, 2.2, 0] });
      trainShown = st;
    }
    const k = (ms) => clamp(since / Math.max(1, ms), 0, 1);
    const doorF = st === 'open' ? k(c.openMs) : st === 'close' ? 1 - k(c.closeMs) : 0;
    const ease = doorF * doorF * (3 - 2 * doorF);
    const slide = ease * (c.doorW / 2 - 0.06);
    const doorY = c.floor + 1.01;
    for (const t of trains) {
      let off = 0;
      if (st === 'arrive') { const u = k(c.arriveMs); off = -t.dir * c.travel * (1 - u) * (1 - u); }
      else if (st === 'depart') { const u = k(c.departMs); off = t.dir * c.travel * u * u; }
      t.g.visible = st !== 'gone' && !(st === 'depart' && k(c.departMs) >= 1);
      t.g.position.x = off;
      // 문짝 창(+z 면)이 승강장 쪽을 보게 남쪽 선로는 반 바퀴 돌린다(문짝은 좌우 대칭)
      t.slots.forEach((L, i) => { trainM4.makeRotationY(t.p > 0 ? 0 : Math.PI).setPosition(L.x + L.s * slide, doorY, t.leafZ); t.leaves.setMatrixAt(i, trainM4); });
      t.leaves.instanceMatrix.needsUpdate = true;
    }
    // 스크린 도어 문짝: 철 틀은 늘 그리고, 유리는 깨지면 감추고, 금 간 문짝은 그 단계 무늬만 겹친다
    screen.slots.forEach((L, i) => {
      trainM4.makeTranslation(L.x + L.s * slide, 0, L.z);
      const broken = L.bk >= 0 && trainBroken.has(L.bk), lv = L.bk >= 0 && !broken ? trainCracks.get(L.bk) | 0 : 0;
      screen.frames.setMatrixAt(i, trainM4);
      screen.panes.setMatrixAt(i, broken ? ZERO_M4 : trainM4);
      screen.cracks.forEach((m, k) => m.setMatrixAt(i, lv === k + 1 ? trainM4 : ZERO_M4));
    });
    screen.frames.instanceMatrix.needsUpdate = true;
    screen.panes.instanceMatrix.needsUpdate = true;
    for (const m of screen.cracks) m.instanceMatrix.needsUpdate = true;
    // 문 위 표시등: 열리고 닫히는 동안 주황으로 깜박이고, 열려 있으면 켜져 있다. 그 밖에는 꺼진 빨강
    const moving = (st === 'open' && doorF < 1) || st === 'close';
    const on = moving ? Math.floor(now / 250) % 2 === 0 : st === 'open';
    trainColor.setHex(on ? 0xffb02e : 0x3a1410);
    screen.lampSlots.forEach((L, i) => {
      trainM4.makeTranslation(L.x, c.doorH + 0.22, L.z);
      screen.lamps.setMatrixAt(i, trainM4);
      screen.lamps.setColorAt(i, trainColor);
    });
    screen.lamps.instanceMatrix.needsUpdate = true;
    if (screen.lamps.instanceColor) screen.lamps.instanceColor.needsUpdate = true;
  }
  /** 회오리 기둥 하나: 바닥 y에서 위로 넓어지는 반투명 원뿔이 돌고, 그 둘레를 고리 6겹이 흔들리며 감는다. k = 크기 배율 */
  function twisterColumn(x, y, z, seed, now, k) {
    if (twistCount < MAX_TWISTS) {
      TW_M.makeTranslation(x, y + 1.3 * k, z).multiply(TW_R.makeRotationY(now * 0.012 + seed)).multiply(TW_S.makeScale(k, k, k));
      twistCones.setMatrixAt(twistCount++, TW_M);
    }
    for (let j = 0; j < 6; j++) {
      const r = twistRings.take();
      if (!r) return;
      const a = now * 0.012 + seed + j * 1.1;
      r.position.set(x + Math.sin(a) * 0.15 * k, y + 0.05 + j * 0.42 * k, z + Math.cos(a) * 0.15 * k);
      r.scale.setScalar((0.3 + j * 0.2) * k);
      r.material.opacity = 0.5 + 0.2 * Math.sin(now * 0.03 + j + seed);
    }
  }
  /**
   * 회오리 보스: 날아가는 회오리, 몸 둘레(aura 반경의 70%)를 도는 회오리 n개, 끌어당기는 바람(pull 반경에서 보스 쪽으로 오므라드는 고리 둘).
   * winds·twisters는 이번 프레임의 좀비·투사체 그리기가 채운다
   */
  function drawWinds(now) {
    twistRings.begin();
    twistCount = 0;
    for (const t of twisters) twisterColumn(t[0], t[1], t[2], t[3], now, 1);
    for (const w of winds) {
      const a = w.def.aura;
      if (a) {
        const n = a.n || 3;
        for (let i = 0; i < n; i++) {
          const ang = now * 0.0016 + (i / n) * Math.PI * 2;
          twisterColumn(w.x + Math.cos(ang) * a.r * 0.7, w.y, w.z + Math.sin(ang) * a.r * 0.7, i * 3.1, now, 0.9);
        }
      }
      const pl = w.def.pull;
      if (pl) {
        for (let i = 0; i < 2; i++) {
          const r = twistRings.take();
          if (!r) break;
          const u = (now * 0.0005 + i / 2) % 1;
          r.position.set(w.x, w.y + 0.06, w.z);
          r.scale.setScalar(Math.max(1.5, pl.r * (1 - u)));
          r.material.opacity = 0.35 * Math.sin(u * Math.PI);
        }
      }
    }
    twistRings.end();
    twistCones.count = twistCount;
    twistCones.instanceMatrix.needsUpdate = true;
  }
  /**
   * 내 발 pos에서 받는 끌어당김(engine/player.js setDrift에 넘긴다) → [vx, vz] 또는 null. pull 반경 안이면 보스 쪽으로,
   * 안쪽 절반에서는 speed 그대로, 바깥 절반은 가장자리로 갈수록 약해진다. 보스 몸 바로 옆(1.2 m)과 높이 차이가 큰 곳(6 m)은 끌지 않는다
   */
  function pullAt(pos) {
    if (!active || !pos) return null;
    let vx = 0, vz = 0;
    for (const w of winds) {
      const pl = w.def.pull;
      if (!pl) continue;
      const dx = w.x - pos[0], dz = w.z - pos[2], d = Math.hypot(dx, dz);
      if (d > pl.r || d < 1.2 || Math.abs(w.y - pos[1]) > 6) continue;
      const k = pl.speed * Math.min(1, (pl.r - d) / (pl.r * 0.5));
      vx += (dx / d) * k; vz += (dz / d) * k;
    }
    if (!vx && !vz) return null;
    PULL[0] = vx; PULL[1] = vz;
    return PULL;
  }
  function drawFx(now) {
    fxRings.begin();
    bladeCount = 0;
    for (let i = fxAnims.length - 1; i >= 0; i--) {
      const a = fxAnims[i];
      const u = (now - a.at) / a.dur;
      if (u >= 1) { fxAnims.splice(i, 1); continue; }
      if (a.kind === 'blades') {
        drawBladeStorm(a, u);
        // 공중 연타 다섯 번(방장 타격 간격과 같다): 타격마다 보스 발밑에 고리가 퍼지고 칼 소리가 난다
        const s = Math.min(5, Math.floor(u * 5 + 0.2));
        while (a.done < s) {
          a.done++;
          fxAnims.push({ kind: 'ring', pos: [a.pos[0], a.g, a.pos[2]], r: a.r, at: now, dur: 380, color: a.color });
          play(a.done === 5 ? 'katana_heavy' : 'katana_swing', { pos: a.pos });
        }
      } else if (a.kind === 'tornado') {
        // 회오리: 위로 갈수록 넓어지는 고리 다섯 겹이 돌며 방장 판정처럼 14 m 앞으로 나아간다
        const travel = u * 14;
        for (let j = 0; j < 5; j++) {
          const r = fxRings.take();
          if (!r) break;
          const sway = Math.sin(now * 0.02 + j * 1.3) * 0.18;
          r.position.set(a.pos[0] + a.dir[0] * travel + sway, a.pos[1] + a.dir[1] * travel - 0.6 + j * 0.55, a.pos[2] + a.dir[2] * travel + Math.cos(now * 0.02 + j * 1.3) * 0.18);
          r.scale.setScalar((0.45 + j * 0.28) * (1 - 0.2 * u));
          r.material.color.setHex(a.color);
          r.material.opacity = 0.8 * (1 - u);
        }
      } else {
        const r = fxRings.take();
        if (!r) continue;
        r.position.set(a.pos[0], a.pos[1] + 0.1, a.pos[2]);
        r.scale.setScalar(Math.max(0.3, a.r * (0.25 + 0.75 * u)));
        r.material.color.setHex(a.color);
        r.material.opacity = 0.8 * (1 - u);
      }
    }
    fxRings.end();
    blades.count = bladeCount;
    blades.instanceMatrix.needsUpdate = true;
    if (blades.instanceColor) blades.instanceColor.needsUpdate = true;
  }
  /**
   * 칼날 폭풍 한 프레임: 칼날 200개가 폭풍 시간 동안 차례로 나타나(하나가 폭풍의 25% 동안 산다, 한때 50개쯤) 보스 둘레 반지름 r 안의 원 위를 돌며
   * 제 길이 방향으로 긋고 사라진다. 자리·기울기는 폭풍마다 다른 씨앗으로 정해져 프레임 사이에 튀지 않는다
   */
  function drawBladeStorm(a, u) {
    const N = 200, life = 0.25;
    const h = (k, n) => { const x = Math.sin(a.seed + k * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
    for (let k = 0; k < N && bladeCount < MAX_BLADES; k++) {
      const t = (u - (k / N) * (1 - life)) / life;
      if (t < 0 || t > 1) continue;
      const ang = h(k, 1) * Math.PI * 2 + t * 0.8;
      const rad = 0.6 + Math.sqrt(h(k, 2)) * (a.r - 0.6);
      const slide = (t - 0.5) * 2.2;                        // 칼날이 제 방향으로 긋고 지나간다
      const tx = -Math.sin(ang), tz = Math.cos(ang);
      bladeP.set(a.pos[0] + Math.cos(ang) * rad + tx * slide, a.g + 0.2 + h(k, 3) * 2.8, a.pos[2] + Math.sin(ang) * rad + tz * slide);
      bladeE.set((h(k, 4) - 0.5) * 1.2, -ang - Math.PI / 2, (h(k, 5) - 0.5) * 1.8);   // 길이 축(x)이 원의 접선을 따른다
      const b = Math.sin(Math.PI * t);
      bladeS.set((0.8 + h(k, 6) * 1.1) * (0.5 + 0.5 * b), 1.4 + h(k, 7), 1);
      bladeM.compose(bladeP, bladeQ.setFromEuler(bladeE), bladeS);
      blades.setMatrixAt(bladeCount, bladeM);
      blades.setColorAt(bladeCount++, bladeC.setRGB(0.7 * b, 0.93 * b, b));
    }
  }

  /* ---------- 쓰러진 동료 표시 ---------- */
  function makeReviveLabel() {
    const canvas = document.createElement('canvas');
    canvas.width = LABEL_W; canvas.height = 64;
    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false });
    const sp = new THREE.Sprite(sm);
    sp.renderOrder = 13; sp.visible = false; sp.name = 'horde:revive';
    // 화면 높이 기준 크기(거리와 상관없이 같다). 글자가 몸 피해 숫자만 하게(작은 화면에서도 읽히게)
    sp.scale.set(0.08 * LABEL_W / 64, 0.08, 1);
    scene.add(sp);
    return { sp, canvas, g: canvas.getContext('2d'), tex, text: '' };
  }
  /** 이름표 글자를 다시 그린다(글자가 바뀔 때만). busy = 누군가 살리는 중(초록) */
  function paintReviveLabel(L, text, busy) {
    const g = L.g;
    L.text = text;
    if (!g) return;
    g.clearRect(0, 0, LABEL_W, 64);
    g.font = '800 42px "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif';
    const tw = Math.min(LABEL_W - 8, g.measureText(text).width + 30);
    g.fillStyle = busy ? 'rgba(8, 40, 18, 0.78)' : 'rgba(44, 8, 8, 0.72)';
    g.beginPath();
    if (g.roundRect) g.roundRect((LABEL_W - tw) / 2, 5, tw, 54, 16); else g.rect((LABEL_W - tw) / 2, 5, tw, 54);
    g.fill();
    g.fillStyle = busy ? '#8dffaa' : '#ff9d9d';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, LABEL_W / 2, 33, LABEL_W - 24);
    L.tex.needsUpdate = true;
  }
  /** 쓰러진 동료 자리: 맥박 치는 빨간 고리, 살리는 만큼 커지는 초록 원판(받은 진행도에서 이어서 늘린다), 머리 위 이름표 */
  function drawRevives(now) {
    reviveRings.begin(); reviveDiscs.begin();
    const pulse = 0.5 + 0.5 * Math.sin(now / 170);
    let n = 0;
    for (const d of downs) {
      const r = reviveRings.take();
      if (r) {
        r.position.set(d.pos[0], d.pos[1] + 0.05, d.pos[2]);
        r.scale.setScalar(REVIVE_RING_R * (0.92 + 0.1 * pulse));
        r.material.opacity = 0.4 + 0.45 * pulse;
      }
      let prog = d.progress;
      if (d.by && prog > 0) prog = Math.min(1, prog + Math.min(0.15, Math.max(0, now - downAt) / REVIVE_HOLD_MS));
      if (prog > 0.001) {
        const disc = reviveDiscs.take();
        if (disc) {
          disc.position.set(d.pos[0], d.pos[1] + 0.04, d.pos[2]);
          disc.scale.setScalar(REVIVE_RING_R * 0.88 * prog);
          disc.material.opacity = 0.5;
        }
      }
      if (typeof document === 'undefined') continue;
      if (n >= reviveLabels.length) reviveLabels.push(makeReviveLabel());
      const L = reviveLabels[n++];
      const busy = !!d.by;
      const text = busy ? `✚ ${d.name} ${Math.round(d.progress * 100)}%` : `✚ ${d.name}`;
      if (L.text !== text) paintReviveLabel(L, text, busy);
      L.sp.visible = true;
      L.sp.position.set(d.pos[0], d.pos[1] + 1.1, d.pos[2]);
    }
    for (let i = n; i < reviveLabels.length; i++) reviveLabels[i].sp.visible = false;
    reviveRings.end(); reviveDiscs.end();
  }

  /** 무적 버프 효과: 발밑에서 맥박 치는 금빛 고리와 위로 떠오르는 불티, 동료는 몸을 감싸는 반투명 금빛 막 */
  function drawGuards(now) {
    guardRings.begin();
    const pulse = 0.5 + 0.5 * Math.sin(now / 150);
    let n = 0;
    for (const g of guards) {
      const p = playerPos(g.id, g.me);
      if (!p) continue;
      const r = guardRings.take();
      if (r) {
        r.position.set(p[0], p[1] + 0.05, p[2]);
        r.scale.setScalar(0.62 + 0.08 * pulse);
        r.material.opacity = 0.45 + 0.4 * pulse;
      }
      drawWisps({ id: g.n * 7.3, r: 1.3, pos: p }, now, GUARD_COLOR, 1.9);
      if (g.me || n >= guardShells.length) continue;
      const s = guardShells[n++];
      s.visible = true;
      s.position.set(p[0], p[1] + 0.95, p[2]);
      s.scale.set(0.68 + 0.03 * pulse, 1.08 + 0.04 * pulse, 0.68 + 0.03 * pulse);
      s.material.opacity = 0.1 + 0.08 * pulse;
    }
    for (let i = n; i < guardShells.length; i++) guardShells[i].visible = false;
    guardRings.end();
  }

  /** 불붙은 자동차: 지붕·보닛·트렁크 위로 불길 셋이 계속 솟는다(터지기 1.5초 전부터 더 높고 잦다). 잿더미는 builder.js setBroken이 그린다 */
  function drawCars(now) {
    if (!fx || !fx.flameSpray) return;
    const since = now - carsAt;
    for (const [i, ms] of carsBurning) {
      const b = breakableAt(i);
      if (!b) continue;
      const soon = ms - since < 1500;
      if (now - (carFlameAt.get(i) || 0) < (soon ? CAR_FLAME_MS / 2 : CAR_FLAME_MS)) continue;
      carFlameAt.set(i, now);
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, top = b.maxY;
      const alongX = b.maxX - b.minX >= b.maxZ - b.minZ, half = (alongX ? b.maxX - b.minX : b.maxZ - b.minZ) * 0.28;
      for (const k of [-1, 0, 1]) {
        const from = [cx + (alongX ? k * half : 0), top - 0.3 - (k ? 0.35 : 0), cz + (alongX ? 0 : k * half)];
        const up = (soon ? 1.6 : 1.0) + Math.random() * 0.8;
        fx.flameSpray(from, [from[0] + (Math.random() - 0.5) * 0.6, from[1] + up, from[2] + (Math.random() - 0.5) * 0.6]);
      }
    }
    if (carFlameAt.size > 24) carFlameAt.clear();
  }

  /* ---------- 검기 ---------- */
  function waveSlot() {
    let free = null, oldest = null;
    for (const w of waves) {
      if (!w.on) { free = w; break; }
      if (!oldest || w.age > oldest.age) oldest = w;
    }
    if (free) return free;
    if (waves.length < MAX_WAVES) {
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(waveGeo, mat);
      mesh.name = 'horde:wave'; mesh.visible = false; mesh.renderOrder = 5;
      scene.add(mesh);
      const w = { mesh, mat, on: false, local: false, stab: false, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: -1, range: 0, stop: 0, dist: 0, wait: 0, age: 0, fade: -1, hits: 0, hit: [], exclude: [], onHit: null, seed: 0 };
      waves.push(w);
      return w;
    }
    endWave(oldest);
    return oldest;
  }
  function endWave(w) {
    w.on = false;
    w.onHit = null;
    w.los = null;
    w.hit.length = 0;
    w.mesh.visible = false;
  }

  /**
   * 검기 하나를 날린다. o = { origin:[x,y,z], dir:[x,y,z], range, local, kind:'wave'|'waveStab', exclude:['z12', …]|null, los(a,b), onHit(hit), delayMs? }
   * HORDE.waveSpeed로 날아가 range나 벽(los가 false인 곳)에서 멈춘다. local이면 이번 프레임에 그린 좀비를 한 번씩, HORDE.waveMaxHits마리까지 맞히고
   * onHit({ id:'z12', dist(출발점에서 날아간 거리), point, boss })를 부른다(exclude는 건너뛴다). 남의 검기(local:false)는 보이기만 한다
   * → 날렸으면 true
   */
  function wave(o) {
    if (!active || !o || !o.origin || !o.dir) return false;
    const ox = Number(o.origin[0]), oy = Number(o.origin[1]), oz = Number(o.origin[2]);
    let dx = Number(o.dir[0]), dy = Number(o.dir[1]), dz = Number(o.dir[2]);
    const dl = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(ox + oy + oz) || !(dl > 1e-6)) return false;
    dx /= dl; dy /= dl; dz /= dl;
    const range = clamp(Number(o.range) || 0, 0, 60);
    if (!(range > 0)) return false;
    const w = waveSlot();
    w.on = true;
    w.local = !!o.local;
    w.stab = o.kind === 'waveStab';
    w.ox = ox; w.oy = oy; w.oz = oz; w.dx = dx; w.dy = dy; w.dz = dz;
    w.range = range;
    w.los = typeof o.los === 'function' ? o.los : null;
    w.stop = w.los ? losReach(w.los, [ox, oy, oz], [dx, dy, dz], range) : range;
    w.dist = 0; w.age = 0; w.fade = -1; w.hits = 0; w.hit.length = 0;
    w.wait = Math.max(0, Number(o.delayMs) || 0);
    w.exclude = Array.isArray(o.exclude) ? o.exclude.map(zombieNumber) : [];
    w.onHit = w.local && typeof o.onHit === 'function' ? o.onHit : null;
    w.seed = Math.random() * 100;
    // 방향: 모형의 -z를 진행 방향으로, x를 수평 오른쪽으로. 찌르기는 진행 방향을 축으로 90° 돌려 세운다
    WX.set(-dz, 0, dx);
    if (WX.lengthSq() < 1e-8) WX.set(1, 0, 0); else WX.normalize();
    WY.set(WX.y * dz - WX.z * dy, WX.z * dx - WX.x * dz, WX.x * dy - WX.y * dx);
    WZ.set(-dx, -dy, -dz);
    if (w.stab) { WX.negate(); WM.makeBasis(WY, WX, WZ); } else WM.makeBasis(WX, WY, WZ);
    w.mesh.quaternion.setFromRotationMatrix(WM);
    w.mesh.visible = false;
    return true;
  }

  /** 검기 하나가 이번 프레임에 d0 → d1을 지나며 닿은 좀비(가까운 순, 상한까지)를 알린다 */
  function waveHits(w, d0, d1) {
    let n = 0;
    // 수평 진행 방향(앞뒤 판정용). 거의 수직으로 휘두르면 앞뒤를 가리지 않는다
    const hl = Math.hypot(w.dx, w.dz);
    for (const z of rendered) {
      if (n >= candZ.length) break;
      if (w.exclude.includes(z.id) || w.hit.includes(z.id)) continue;
      // 검기는 앞으로만 날아간다: 출발점보다 뒤(옆 포함)에 선 좀비는 처음 겹쳐 있어도 맞지 않는다
      if (hl > 0.2 && ((z.x - w.ox) * w.dx + (z.z - w.oz) * w.dz) / hl <= 0) continue;
      const t = waveHitT(w.ox, w.oy, w.oz, w.dx, w.dy, w.dz, d0, d1, z, WAVE_R);
      if (t < 0) continue;
      let i = n++;
      while (i > 0 && candT[i - 1] > t) { candZ[i] = candZ[i - 1]; candT[i] = candT[i - 1]; i--; }
      candZ[i] = z; candT[i] = t;
    }
    for (let i = 0; i < n; i++) {
      const z = candZ[i];
      candZ[i] = null;
      if (w.hits >= WAVE_HITS || !w.onHit) continue;
      const point = waveHitPoint(w.ox, w.oy, w.oz, w.dx, w.dy, w.dz, candT[i], z, WAVE_R);
      // 벽 너머: 닿은 순간의 검기 중심에서 좀비 몸이 보여야 맞는다(가려졌으면 다음 프레임에 다시 본다)
      if (w.los) {
        const t = candT[i];
        WC[0] = w.ox + w.dx * t; WC[1] = w.oy + w.dy * t; WC[2] = w.oz + w.dz * t;
        WP[0] = z.x; WP[1] = point[1]; WP[2] = z.z;
        let clear = true;
        try { clear = !!w.los(WC, WP); } catch (e) { clear = false; }
        if (!clear) continue;
      }
      w.hits++;
      w.hit.push(z.id);
      try { w.onHit({ id: 'z' + z.id, dist: candT[i], point, boss: !!z.boss }); } catch (e) { console.error('[horde] 검기', e); }
    }
  }

  /** 검기를 움직이고(frozen이면 그대로) 그린다. 내 검기는 지나간 구간의 좀비를 맞힌다 */
  function stepWaves(dt, now, frozen) {
    const ms = Math.min(Math.max(0, Number(dt) || 0), WAVE_DT_MAX) * 1000;
    for (const w of waves) {
      if (!w.on) continue;
      if (!frozen) {
        if (w.wait > 0) w.wait -= ms;
        else {
          w.age += ms;
          if (w.fade < 0) {
            const d0 = w.dist, d1 = Math.min(w.stop, d0 + WAVE_SPEED * ms / 1000);
            if (w.onHit && w.hits < WAVE_HITS && d1 > d0) waveHits(w, d0, d1);
            w.dist = d1;
            if (d1 >= w.stop - 1e-6) w.fade = 0;
          } else w.fade += ms;
        }
        if (!w.on) continue;               // onHit 안에서 지웠다(clear)
        if (w.fade >= WAVE_FADE_MS) { endWave(w); continue; }
      }
      const m = w.mesh;
      if (w.wait > 0) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(w.ox + w.dx * w.dist, w.oy + w.dy * w.dist, w.oz + w.dz * w.dist);
      const grow = clamp(w.dist / WAVE_IN_M, 0, 1);
      m.scale.setScalar((w.stab ? 0.8 : 1) * (0.55 + 0.45 * grow) * (1 + 0.2 * clamp(w.dist / w.range, 0, 1)));
      const out = w.fade < 0 ? 1 : clamp(1 - w.fade / WAVE_FADE_MS, 0, 1);
      w.mat.opacity = (0.12 + 0.83 * grow) * out * (0.88 + 0.12 * Math.sin(now / 23 + w.seed));
    }
  }

  /* ---------- 판정(내 화면 기준, World가 부른다) ---------- */
  /**
   * 레이에 맞은 좀비들(가까운 순, 최대 n개). maxDist는 벽·사람에 막힌 거리.
   * → [{ id: 'z12', part: 'head'|'body'|'legs', dist, point:[x,y,z] }]
   */
  function ray(origin, dir, maxDist, n = 1) {
    if (!active || !rendered.length) return [];
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / dl, dy = dir[1] / dl, dz = dir[2] / dl;
    const out = [];
    for (const z of rendered) {
      // 넓은 거르기: 세로축까지의 수평 거리
      const rx = origin[0] - z.x, rz = origin[2] - z.z;
      const reach = (z.low ? 0.8 : 0.45) * z.s + 0.2;
      const a2 = dx * dx + dz * dz;
      if (a2 > 1e-9) {
        const tc = -(rx * dx + rz * dz) / a2;
        const cx = rx + dx * Math.max(0, tc), cz = rz + dz * Math.max(0, tc);
        if (cx * cx + cz * cz > reach * reach) continue;
      }
      const hb = z.low ? HB_LOW : HB_STAND;
      // 월드 → 좀비 로컬(회전 yaw의 역, 배율 s의 역)
      const cs = Math.cos(z.yaw), sn = Math.sin(z.yaw);
      const ox = rx * cs - rz * sn, oz = rx * sn + rz * cs, oy = origin[1] - z.y;
      const ldx = dx * cs - dz * sn, ldz = dx * sn + dz * cs;
      const s = z.s;
      let best = Infinity, part = null;
      const th = raySphere(ox, oy, oz, ldx, dy, ldz, 0, hb.head.y * s, hb.head.z * s, hb.head.r * s * (z.boss ? 1.15 : 1));
      if (th >= 0 && th < best) { best = th; part = 'head'; }
      const tb = rayBox(ox, oy, oz, ldx, dy, ldz, -hb.body.hw * s, hb.body.y0 * s, -hb.body.hd * s, hb.body.hw * s, hb.body.y1 * s, hb.body.hd * s);
      if (tb >= 0 && tb < best) { best = tb; part = 'body'; }
      const tl = rayBox(ox, oy, oz, ldx, dy, ldz, -hb.legs.hw * s, hb.legs.y0 * s, -hb.legs.hd * s, hb.legs.hw * s, hb.legs.y1 * s, hb.legs.hd * s);
      if (tl >= 0 && tl < best) { best = tl; part = 'legs'; }
      if (part && best <= maxDist) out.push({ id: 'z' + z.id, part, dist: best, point: [origin[0] + dx * best, origin[1] + dy * best, origin[2] + dz * best], boss: z.boss });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out.slice(0, Math.max(1, n));
  }

  /** AI 안경: 전방 15° 안의 보이는 좀비 몸통 중심을 고른다. 가장 조준점에 가까운 대상, 동률이면 가까운 대상. */
  function autoAim(origin, dir, maxDist, los) {
    if (!active) return null;
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    if (!(len > 0)) return null;
    const dx = dir[0] / len, dy = dir[1] / len, dz = dir[2] / len;
    let best = null, bestDot = Math.cos(15 * Math.PI / 180), bestDist = Infinity;
    for (const z of rendered) {
      if (z.rising) continue;
      const hb = z.low ? HB_LOW : HB_STAND;
      const x = z.x - origin[0], y = z.y + (hb.body.y0 + hb.body.y1) * 0.5 * z.s - origin[1], zz = z.z - origin[2];
      const dist = Math.hypot(x, y, zz);
      if (!(dist > 0) || dist > maxDist) continue;
      const dot = (x * dx + y * dy + zz * dz) / dist;
      if (dot < bestDot || (dot === bestDot && dist >= bestDist)) continue;
      const point = [origin[0] + x, origin[1] + y, origin[2] + zz];
      if (los && !los(origin, point)) continue;
      best = [x / dist, y / dist, zz / dist];
      bestDot = dot;
      bestDist = dist;
    }
    return best;
  }

  /**
   * 칼: 눈 앞 사거리·원뿔 안의 좀비 모두(광역) → [{ id, part, dist, point, boss }] 가까운·정면에 가까운 순. 없으면 [].
   * 조준선이 곧장 닿은 좀비가 맨 앞이고(머리 판정 포함), 나머지는 원뿔 안 몸 판정이다(벽 가림은 los로 본다)
   */
  function meleeHits(eye, fwd, range, arc, los) {
    if (!active) return [];
    const fl = Math.hypot(fwd[0], fwd[1], fwd[2]) || 1;
    const fx0 = fwd[0] / fl, fy0 = fwd[1] / fl, fz0 = fwd[2] / fl;
    const out = [];
    const ray0 = ray(eye, [fx0, fy0, fz0], range + 0.5, 1)[0];
    const first = ray0 && ray0.dist <= range + 0.3 && (!los || los(eye, ray0.point)) ? ray0 : null;
    const scored = [];
    for (const z of rendered) {
      if (first && first.id === 'z' + z.id) continue;
      const r = (z.low ? 0.45 : 0.32) * z.s;
      const top = z.y + (z.low ? 0.7 : 1.5) * z.s, bot = z.y + (z.low ? 0.1 : 0.5) * z.s;
      const cy = clamp(eye[1], bot, top);
      const dx = z.x - eye[0], dy = cy - eye[1], dz = z.z - eye[2];
      const dist = Math.hypot(dx, dy, dz);
      const surf = Math.max(0, dist - r);
      if (surf > range) continue;
      const cos = dist > 1e-6 ? (dx * fx0 + dy * fy0 + dz * fz0) / dist : 1;
      const ang = Math.acos(clamp(cos, -1, 1));
      if (ang > arc + Math.atan2(r, Math.max(r, dist))) continue;
      const pt = [z.x, cy, z.z];
      if (los && !los(eye, pt)) continue;
      scored.push([ang * 2 + surf, { id: 'z' + z.id, part: 'body', dist: Math.round(surf * 100) / 100, point: pt, boss: z.boss }]);
    }
    scored.sort((a, b) => a[0] - b[0]);
    if (first) out.push(first);
    for (const [, h] of scored) out.push(h);
    return out;
  }

  /** 수류탄 피해 대상(발 위치·키). World의 수류탄 시스템이 엄폐와 거리로 피해를 정한다 */
  function blastTargets() {
    return rendered.map((z) => ({ id: 'z' + z.id, pos: [z.x, z.y, z.z], height: (z.low ? 0.8 : 1.8) * z.s }));
  }

  /** 이 점(발사체)이 좀비 몸에 닿았는가(그린 위치 기준). 유탄·로켓은 좀비에 닿으면 바로 터진다 */
  function touching(p, r = 0.5) {
    if (!active || !p) return false;
    for (const z of rendered) {
      const top = z.y + (z.low ? 0.8 : 1.85) * z.s;
      if (p[1] < z.y - 0.1 || p[1] > top + 0.15) continue;
      if (Math.hypot(p[0] - z.x, p[2] - z.z) < (z.low ? 0.5 : 0.32) * z.s + r) return true;
    }
    return false;
  }

  /**
   * touching과 같은 판정으로, 닿은 좀비 중 가장 가까운 것(C4가 붙을 좀비)
   * → { id(번호), x, y, z, yaw, s, low, boss } | null
   */
  function touchingZombie(p, r = 0.5) {
    if (!active || !p) return null;
    let best = null, bestD = Infinity;
    for (const z of rendered) {
      // 땅에서 솟아오르는 중인 좀비는 몸이 바닥 아래에 있어 붙이지 않는다(C4가 바닥 밑으로 들어간다)
      if (z.rising) continue;
      const top = z.y + (z.low ? 0.8 : 1.85) * z.s;
      if (p[1] < z.y - 0.1 || p[1] > top + 0.15) continue;
      const d = Math.hypot(p[0] - z.x, p[2] - z.z);
      if (d < (z.low ? 0.5 : 0.32) * z.s + r && d < bestD) { bestD = d; best = z; }
    }
    return best ? { id: best.id, x: best.x, y: best.y, z: best.z, yaw: best.yaw, s: best.s, low: best.low, boss: best.boss } : null;
  }

  /** touching과 같은 판정으로 닿은 좀비 전부의 id('z12' 꼴). 투척 도끼가 뚫고 지나가며 맞힌 좀비를 고른다(솟아오르는 좀비는 뺀다) */
  function touchingIds(p, r = 0.5) {
    const out = [];
    if (!active || !p) return out;
    for (const z of rendered) {
      if (z.rising) continue;
      const top = z.y + (z.low ? 0.8 : 1.85) * z.s;
      if (p[1] < z.y - 0.1 || p[1] > top + 0.15) continue;
      if (Math.hypot(p[0] - z.x, p[2] - z.z) < (z.low ? 0.5 : 0.32) * z.s + r) out.push('z' + z.id);
    }
    return out;
  }

  /**
   * 이번 프레임에 그린(살아 있는) 좀비 하나 — id는 번호나 'z12'. 쓰러졌거나 사라졌으면 null.
   * 돌려주는 객체는 이번 프레임 목록 그대로라 읽기만 한다 → { id, x, y, z, yaw, s, low, boss } | null
   */
  function zombieAt(id) {
    if (!active || id == null) return null;
    const n = typeof id === 'number' ? id | 0 : zombieNumber(id);
    for (const z of rendered) if (z.id === n) return z;
    return null;
  }

  /** 이 자리(내 발)를 좀비가 붙잡고 있는가: 좀비 몸과 겹치면 느려진다 */
  function grabbed(pos) {
    if (!active) return false;
    for (const z of rendered) {
      const r = HORDE.grabRadius + (z.low ? 0.25 : 0.1) * z.s;
      if (Math.abs(z.y - pos[1]) < 1.5 && Math.hypot(z.x - pos[0], z.z - pos[2]) < r) return true;
    }
    return false;
  }

  /** 화면 밖 좀비 방향 표시용: 내 위치에서 가까운 좀비 몇 마리 */
  function nearest(pos, n = 3) {
    return rendered.map((z) => ({ id: z.id, x: z.x, z: z.z, boss: z.boss, d: Math.hypot(z.x - pos[0], z.z - pos[2]) })).sort((a, b) => a.d - b.d).slice(0, n);
  }

  /** 미니맵용: 이번 프레임에 그린 좀비. 검은 안개 속에서는 DARK_SEE 안의 좀비만 */
  function forEachVisible(cb) {
    const cam = inDark() && camera ? camera.position : null;
    for (const z of rendered) if (!cam || Math.hypot(cam.x - z.x, cam.z - z.z) < DARK_SEE) cb(z);
  }

  function clear() {
    ents.clear();
    myHits.clear();
    rendered.length = 0;
    bosses = []; projectiles = []; hazards = []; loot = []; fields = []; decoys = []; downs = [];
    veilWant = veilKind = null; veilK = 0;
    setVeil(null, 0);
    for (const n of nums) { n.alive = false; n.sp.visible = false; }
    for (const g of decoyMeshes) g.visible = false;
    for (const w of waves) endWave(w);
    for (const L of reviveLabels) L.sp.visible = false;
    carsBurning = []; carFlameAt.clear();
    guards = [];
    for (const m of guardShells) m.visible = false;
    guardRings.begin(); guardRings.end();
    barBg.count = barFg.count = 0;
    fxAnims.length = 0;
    shards.length = 0;
    seenFx.clear();
    lastPushAt = 0;
    for (const m of Object.values(parts)) { m.count = 0; m.instanceMatrix.needsUpdate = true; }
    projMesh.count = 0;
    discBody.count = discTeeth.count = 0;
    chainMesh.count = 0;
    for (const m of lootMeshes) m.count = 0;
    wisps.count = 0;
    twistCones.count = 0;
    for (const m of breathCones) m.visible = false;
    blades.count = 0;
    for (const pool of [bossRings, teleDiscs, teleRings, teleRects, hookRects, hazDiscs, hazRings, fxRings, twistRings, lootRings, fireDiscs, fireRings, decoyRings, reviveRings, reviveDiscs]) { pool.begin(); pool.end(); }
    winds.length = 0; twisters.length = 0;
  }

  function dispose() {
    disposeTrain();
    clear();
    scene.remove(wisps); wispGeo.dispose(); wispMat.dispose();
    scene.remove(twistCones); twistGeo.dispose(); twistMat.dispose();
    for (const m of breathCones) scene.remove(m);
    breathGeo.dispose(); for (const m of breathMats) m.dispose();
    scene.remove(blades); bladeGeo.dispose(); bladeMat.dispose(); blades.dispose();
    for (const m of Object.values(parts)) { scene.remove(m); m.geometry.dispose(); m.dispose && m.dispose(); }
    scene.remove(projMesh); projMesh.geometry.dispose(); projMesh.material.dispose();
    for (const m of [discBody, discTeeth]) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    scene.remove(chainMesh); chainMesh.geometry.dispose(); chainMesh.material.dispose();
    for (const m of lootMeshes) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); if (m.dispose) m.dispose(); }
    mat.dispose(); eyeMat.dispose();
    ringGeo.dispose(); discGeo.dispose(); planeGeo.dispose();
    for (const pool of [bossRings, teleDiscs, teleRings, teleRects, hookRects, hazDiscs, hazRings, fxRings, fxStrips, twistRings, lootRings, fireDiscs, fireRings, decoyRings, reviveRings, reviveDiscs]) pool.dispose();
    for (const g of decoyMeshes) scene.remove(g);
    decoyBodyGeo.dispose(); decoyHeadGeo.dispose(); decoyMat.dispose();
    for (const m of [barBg, barFg]) scene.remove(m);
    barGeo.dispose(); barBgMat.dispose(); barFgMat.dispose();
    for (const n of nums) { scene.remove(n.sp); n.tex.dispose(); n.sp.material.dispose(); }
    nums.length = 0;
    for (const w of waves) { scene.remove(w.mesh); w.mat.dispose(); }
    waves.length = 0;
    waveGeo.dispose();
    for (const L of reviveLabels) { scene.remove(L.sp); L.tex.dispose(); L.sp.material.dispose(); }
    reviveLabels.length = 0;
    guardRings.dispose();
    for (const m of guardShells) { scene.remove(m); m.material.dispose(); }
    guardShellGeo.dispose();
  }

  return {
    setActive, setTrain, push, event, frame, ray, autoAim, meleeHits, blastTargets, grabbed, touching, touchingZombie, touchingIds, zombieAt, wave, nearest, noteHit, damageNumber, forEachVisible, pullAt, clear, dispose,
    /** 시험용: 지금 그린 열차 단계 */
    get trainState() { return trainShown; },
    get active() { return active; },
    get count() { return rendered.length; },
    get delay() { return delay; },
    /** 시험용: 지금 그린 좀비 { id, x, y, z, yaw, s } */
    get rendered() { return rendered.map((z) => ({ ...z })); },
    /** 지금 바닥에 그리는 보급품 { id, kind, pos, leftMs } (마지막으로 받은 뷰 기준) */
    get loot() { return loot.map((L) => ({ ...L, pos: L.pos.slice() })); },
    /** 지금 띄우는 쓰러진 동료 { id, name, pos, progress, by } (마지막으로 받은 뷰 기준, 나는 빼고) */
    get downs() { return downs.map((d) => ({ ...d, pos: d.pos.slice() })); },
    /** 시험용: 이번 프레임 체력바 수, 떠 있는 피해 숫자 수, 분신·불길 수, 날고 있는 검기 수, 쓰러진 동료 표시 수 */
    get stats() {
      return { bars: barBg.count, numbers: nums.filter((n) => n.alive).length, decoys: decoys.length, fields: fields.length, waves: waves.filter((w) => w.on).length, downs: downs.length };
    }
  };
}

export { BOSS_CODE_BASE };
