/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 데이터 → 물리 월드(three.js 없음). 브라우저 빌더와 node 도구가 똑같은 충돌체를 쓰도록
 *          충돌체 구성(움직이는 지형 포함), 테마 정규화, 스폰 배치, 맵 데이터 검사를 이 파일에 모았다.
 */
import { createWorld, solidToCollider, makeBox, rectSubtract, getGroundY, findFloor, overlapsCapsule, lineOfSight, raycastWorld, disableCollider, enableCollider } from '../engine/physics.js';
import { buildTriggers, padVelocity, vec3 } from '../engine/triggers.js';
import {
  createMovers, normalizeMover, moverPeakSpeed, moverSweep, doorPassable,
  MOVER_AXES, MOVER_MAX_SPEED, MOVER_MIN_TRAVEL, DOOR_LIMITS, DOOR_CLEARANCE, DOOR_SILL, DOOR_STUB
} from '../engine/movers.js';
import { trainCars } from './kit.js';
import { toRad, LIMITS, TEAM_IDS, MATS, MOVE, PLAYER } from '../core/consts.js';

/** 맵이 rulesets를 안 적었을 때 쓰는 값(DESIGN 5절) */
export const DEFAULT_RULESETS = Object.freeze(['classic', 'sniper']);
/** game/modes.js의 RULESET_IDS와 같다. 맵 쪽이 무기 정의까지 끌어오지 않게 이름만 둔다 */
export const RULESET_NAMES = Object.freeze(['classic', 'knife', 'sniper']);
export const DECOR_TYPES = Object.freeze([
  'pipe', 'sign', 'light', 'loadingArm', 'flare', 'buoy',
  'tree', 'bamboo', 'lantern', 'banner', 'rope', 'vent', 'crateStack', 'razorWire'
]);
export const PROP_TYPES = Object.freeze(['crate', 'barrel']);
/** 맵의 modes 칸이 적을 수 있는 모드(ui/dom.js MODE_IDS + 배틀로얄 'br' + 점프맵 'jump'). 안 적으면 좀비 물량 막기·배틀로얄·점프맵을 뺀 모든 모드 */
export const MAP_MODE_NAMES = Object.freeze(['team', 'ffa', 'bomb', 'zombie', 'br', 'jump']);
/** 좀비 전용 맵이 가져야 하는 좀비 문 수(= spawns.charterer) */
export const MIN_HORDE_GATES = 4;

/**
 * 좀비 물량 막기 전용 맵인가: modes가 'zombie' 하나뿐이고 horde.gates(좀비 문)가 있다.
 * 이런 맵은 좀비 물량 막기에서만 고를 수 있고, 좀비는 spawns.charterer(= 좀비 문)에서만 나온다(docs/MAP_GUIDE.md 12절)
 */
export function isZombieMap(data) {
  return !!(data && !data.fallback && Array.isArray(data.modes) && data.modes.length === 1 && data.modes[0] === 'zombie'
    && data.horde && Array.isArray(data.horde.gates) && data.horde.gates.length > 0);
}

/**
 * 좀비 물량 막기 맵의 가시 철조망 자리(horde.wire): 그 상자 안에 있는 사람은 계속 피해를 받는다(game/horde/director.js wireTick).
 * 상자 { x0, x1, z0, z1, y0, y1, dps }(발 위치 기준, dps = 초당 기본 피해). 잘못 적힌 상자는 뺀다
 */
export function hordeWire(data) {
  const list = data && data.horde && Array.isArray(data.horde.wire) ? data.horde.wire : [];
  return list.filter(wireBoxOk).map((b) => ({ x0: +b.x0, x1: +b.x1, z0: +b.z0, z1: +b.z1, y0: +b.y0, y1: +b.y1, dps: +b.dps }));
}
function wireBoxOk(b) {
  return !!b && ['x0', 'x1', 'z0', 'z1', 'y0', 'y1', 'dps'].every((k) => isNum(b[k]))
    && +b.x1 > +b.x0 && +b.z1 > +b.z0 && +b.y1 > +b.y0 && +b.dps > 0;
}

/** 열차 단계 시간(ms) 이름. horde.train에 모두 양수로 적는다 */
const TRAIN_MS = Object.freeze(['arriveMs', 'openMs', 'waitMs', 'closeMs', 'departMs']);
/** horde.train에서 안 적어도 되는 값: 칸 수, 차체 반폭(m), 객실 바닥 윗면 y, 들어오기 전·떠난 뒤 서는 자리에서 떨어진 거리(m) */
const TRAIN_DEF = Object.freeze({ cars: 3, hw: 1.45, floor: 0.08, travel: 95 });
/**
 * 좀비 물량 막기 맵의 열차(horde.train, 지하철): 스테이지마다 열차가 들어와 문이 열리고 좀비가 열차 안(좀비 문)에서 걸어 나오며,
 * 다 나오면 문이 닫히고 떠난다(game/horde/director.js 열차 단계, 그림은 game/horde/view.js).
 * { tracks: [{ z, dir: ±1 }], edge, doors: [x…], doorW, doorH, x0, x1, y, cars?, hw?, floor?, travel?, mouth?, arriveMs, openMs, waitMs, closeMs, departMs }
 * mouth = 역사 양 끝 굴 입구(장막 선)의 |x|. 있으면 떠나는 열차가 탄 사람·좀비를 싣고 장막을 지나가고, 장막 너머 선로에 들어선 사람은 쓰러져 승강장으로 돌아온다(trainOut·trainReturnAt)
 * → 같은 모양(숫자로, cars는 칸마다의 x 구간 [{ a, b }], mouth는 없으면 null) 또는 없으면 null
 */
export function hordeTrain(data) {
  return normalizeTrain(data && data.horde && data.horde.train);
}
/** 열차 한 개(맵에 적힌 모양이나 이미 정규화한 모양) → 정규화한 모양 또는 null. 방장은 시험이 준 날것도 이것으로 맞춘다 */
export function normalizeTrain(t) {
  if (!trainOk(t)) return null;
  const n = Array.isArray(t.cars) ? t.cars.length : t.cars !== undefined ? Math.max(1, Math.round(+t.cars)) : TRAIN_DEF.cars;
  return {
    tracks: t.tracks.map((k) => ({ z: +k.z, dir: +k.dir < 0 ? -1 : 1 })),
    edge: +t.edge, doors: t.doors.map(Number), doorW: +t.doorW, doorH: +t.doorH, x0: +t.x0, x1: +t.x1, y: +t.y,
    cars: trainCars(+t.x0, +t.x1, n),
    hw: t.hw !== undefined ? +t.hw : TRAIN_DEF.hw,
    floor: t.floor !== undefined ? +t.floor : TRAIN_DEF.floor,
    travel: t.travel !== undefined ? +t.travel : TRAIN_DEF.travel,
    mouth: t.mouth !== undefined ? +t.mouth : null,
    ...Object.fromEntries(TRAIN_MS.map((k) => [k, +t[k]]))
  };
}
function trainOk(t) {
  return !!t && typeof t === 'object' && Array.isArray(t.tracks) && t.tracks.length > 0 && t.tracks.every((k) => k && isNum(k.z) && isNum(k.dir))
    && Array.isArray(t.doors) && t.doors.length > 0 && t.doors.every(isNum)
    && ['edge', 'doorW', 'doorH', 'x0', 'x1', 'y'].every((k) => isNum(t[k])) && +t.x1 > +t.x0 && +t.doorW > 0 && +t.doorH > 0
    && (t.cars === undefined || (Array.isArray(t.cars) && t.cars.length > 0) || isPos(t.cars))
    && ['hw', 'travel'].every((k) => t[k] === undefined || isPos(t[k])) && (t.floor === undefined || isNum(t.floor))
    && (t.mouth === undefined || isPos(t.mouth))
    && TRAIN_MS.every((k) => isNum(t[k]) && +t[k] > 0);
}

/**
 * 열차 충돌체(solids의 train): 'car' = 선 열차의 객실(바닥·벽·천장·의자·문턱, 열차가 서 있는 동안만 켠다. 그림은 horde/view.js),
 * 'door' = 스크린 도어 문간의 막이(문이 열려 있는 동안만 끈다), 'curtain' = 굴 입구 장막의 막이(떠나는 열차가 그 입구를 지나가는 동안만 꺼서 탄 사람이 실려 나간다).
 * → { car: [], door: [], curtain: [] }
 */
export function trainSolids(colliders) {
  const out = { car: [], door: [], curtain: [] };
  for (const c of Array.isArray(colliders) ? colliders : []) if (c && out[c.train]) out[c.train].push(c);
  return out;
}
/**
 * 열차 단계(game/horde/wire.js TRAIN_STATES)에 맞춰 열차 충돌체를 켜고 끈다. 방장 시뮬레이션과 화면(builder.js setTrain)이 같은 규칙을 쓴다.
 * 객실은 서 있는 동안(open·close) 제자리에 켜고, 떠나는 동안(depart, cfg·since를 주면)은 꼬리가 굴 입구를 지날 때까지(trainRideM) 열차와 함께 옮겨 켠다(그 밖에는 끈다).
 * 굴 입구 장막의 막이는 떠나는 열차가 나가는 쪽 입구만 그동안 끈다(꼬리가 지나면 다시 켠다. 객실이 입구를 채우고 있어 걸어서는 들어가지 못한다). cfg가 없으면 떠나는 동안 모두 끈다.
 * 객실 충돌체는 움직이므로 격자에 넣지 않는다(physics.js solidToCollider가 dynamic으로 둔다). 깨진 스크린 도어 문짝(breakable로 부서져 c.broken)은 문이 닫혀도 다시 켜지 않는다
 */
export function setTrainSolids(parts, state, cfg = null, since = 0) {
  if (!parts) return;
  const stand = state === 'open' || state === 'close';
  const shift = (tk) => {
    const off = trainShift(cfg, tk, state, since);
    return Math.abs(off) < trainRideM(cfg, tk) ? off : NaN;
  };
  for (const c of parts.car) {
    if (!c.baseX) c.baseX = [c.minX, c.maxX];
    let on = stand, off = 0;
    if (cfg && state === 'depart') { off = shift(trackOfCollider(cfg, c)); on = !Number.isNaN(off); }
    c.minX = c.baseX[0] + (on ? off : 0); c.maxX = c.baseX[1] + (on ? off : 0);
    (on ? enableCollider : disableCollider)(c);
  }
  for (const c of parts.door) (state === 'open' || c.broken ? disableCollider : enableCollider)(c);
  for (const c of parts.curtain) {
    let open = state === 'depart';
    if (open && cfg) {
      const tk = trackOfCollider(cfg, c);
      open = Math.sign(c.minX + c.maxX) === tk.dir && !Number.isNaN(shift(tk));
    }
    (open ? disableCollider : enableCollider)(c);
  }
}
function trackOfCollider(cfg, c) {
  const z = (c.minZ + c.maxZ) / 2;
  let best = cfg.tracks[0];
  for (const tk of cfg.tracks) if (Math.abs(tk.z - z) < Math.abs(best.z - z)) best = tk;
  return best;
}
/** 선로 tk의 열차가 서는 자리에서 x로 옮겨 간 거리(m): 들어오는 중(arrive)은 −dir 쪽에서 다가오고, 떠나는 중(depart)은 dir 쪽으로 빨라지며 간다(그림 horde/view.js와 같다) */
export function trainShift(cfg, tk, state, since) {
  if (state === 'arrive') { const u = Math.min(1, Math.max(0, since / cfg.arriveMs)); return -tk.dir * cfg.travel * (1 - u) * (1 - u); }
  if (state === 'depart') { const u = Math.min(1, Math.max(0, since / cfg.departMs)); return tk.dir * cfg.travel * u * u; }
  return 0;
}
/** 떠나는 열차가 탄 몸을 싣고 가는 거리(m): 꼬리가 굴 입구(mouth)를 지날 때까지. mouth가 없으면 0(싣지 않고 바로 꺼진다) */
export function trainRideM(cfg, tk) {
  return cfg.mouth ? Math.max(0, cfg.mouth - (tk.dir > 0 ? cfg.x0 : -cfg.x1)) : 0;
}
/** 발 위치 p가 선로 tk의 열차(서는 자리에서 off만큼 옮겨 간)의 객실 안인가 */
export function inTrainCar(cfg, tk, off, p) {
  return !!p && Math.abs(p[2] - tk.z) < cfg.hw && p[0] > cfg.x0 + off && p[0] < cfg.x1 + off && p[1] > cfg.floor - 0.5 && p[1] < cfg.floor + 2.4;
}
/** 발 위치 p가 굴 입구 장막 너머(|x| > mouth)의 선로(굴 속)에 있는가 → 그 선로 또는 null. mouth가 없으면 늘 null */
export function trainOut(cfg, p) {
  if (!cfg || !cfg.mouth || !p || Math.abs(p[0]) <= cfg.mouth || p[1] > cfg.floor + 3.4) return null;
  return cfg.tracks.find((tk) => Math.abs(p[2] - tk.z) < cfg.hw + 0.8) || null;
}
/** 굴 속에 들어가 쓰러진 사람이 돌아오는 승강장 자리: 그 선로 열차가 나가는 쪽 끝 문 바로 앞(스크린 도어 안쪽 0.8 m). 높이는 객실 바닥 */
export function trainReturnAt(cfg, tk) {
  const x = tk.dir > 0 ? Math.max(...cfg.doors) : Math.min(...cfg.doors);
  return [x, cfg.floor, Math.sign(tk.z) * (cfg.edge - 0.8)];
}

/**
 * 좀비 물량 막기 맵의 하늘 입구(horde.sky, 지하철 2층의 무너진 천장): 가장 높은 사람의 발이 floor 높이(−0.5 m) 이상이면
 * 하늘을 나는 적(비행 좀비·자폭 새·나는 보스)은 좀비 문 대신 holes 가운데 한 곳(넓이에 비례해 고른다) 위 y 높이에서 나온다(game/horde/director.js skyPoint).
 * { y, floor, holes: [{ x0, z0, x1, z1 }] } → 같은 모양(숫자로) 또는 없으면 null
 */
export function hordeSky(data) {
  const s = data && data.horde && data.horde.sky;
  return skyOk(s) ? { y: +s.y, floor: +s.floor, holes: s.holes.map((h) => ({ x0: +h.x0, z0: +h.z0, x1: +h.x1, z1: +h.z1 })) } : null;
}
function skyOk(s) {
  return !!s && typeof s === 'object' && isNum(s.y) && isNum(s.floor) && +s.y > +s.floor && Array.isArray(s.holes) && s.holes.length > 0
    && s.holes.every((h) => h && ['x0', 'z0', 'x1', 'z1'].every((k) => isNum(h[k])) && +h.x1 > +h.x0 && +h.z1 > +h.z0);
}

/**
 * 부술 수 있는 물건(solids의 breakable 이름, 좀비 모드 자판기): 충돌체 목록에서 이름마다 한 덩어리로 모은다. 처음 나온 차례가 번호다(방장과 화면이 같은 맵이면 같은 번호).
 * → [{ id, colliders, minX, minY, minZ, maxX, maxY, maxZ, mat }] (mat = 가장 큰 충돌체의 재질, 꺼진 충돌체는 원래 높이로 잰다)
 */
export function breakableList(colliders) {
  const by = new Map(), out = [];
  for (const c of Array.isArray(colliders) ? colliders : []) {
    if (!c || !c.breakable) continue;
    let b = by.get(c.breakable);
    if (!b) {
      b = { id: c.breakable, colliders: [], minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity, mat: c.mat, vol: 0 };
      by.set(c.breakable, b);
      out.push(b);
    }
    const y0 = c.disabled ? c.disabled.minY : c.minY, y1 = c.disabled ? c.disabled.maxY : c.maxY;
    b.colliders.push(c);
    b.minX = Math.min(b.minX, c.minX); b.maxX = Math.max(b.maxX, c.maxX);
    b.minZ = Math.min(b.minZ, c.minZ); b.maxZ = Math.max(b.maxZ, c.maxZ);
    b.minY = Math.min(b.minY, y0); b.maxY = Math.max(b.maxY, y1);
    const vol = (c.maxX - c.minX) * (y1 - y0) * (c.maxZ - c.minZ);
    if (vol > b.vol) { b.vol = vol; b.mat = c.mat; }
  }
  return out;
}

/** 이 부술 수 있는 물건이 탈것인가 → 종류('car' 승용차 · 'bus' 버스, 이름 = 종류 + 번호) 또는 null. 탈것은 부서지면(폭발) 사라지지 않고 불탄 잿더미로 남는다(충돌체도 그대로) */
export const vehicleKind = (id) => { const m = typeof id === 'string' ? /^(car|bus)\d+$/.exec(id) : null; return m ? m[1] : null; };

/**
 * 배틀로얄 칸(docs/MAP_GUIDE.md 13절) 규칙. 격자는 GRID×GRID 칸(A~H × 1~8)이고, 전리품 자리와 시작 자리는 이보다 적으면 안 된다
 */
export const BR_RULES = Object.freeze({ GRID: 8, MIN_LOOT: 100, MIN_SPAWNS: 24, TIERS: Object.freeze(['common', 'rare']) });

/** 배틀로얄 칸이 있는가: 대체 맵이 아니고 br.grid와 비지 않은 br.loot·br.spawns가 있다(자세한 형식 검사는 validateMap과 check-maps가 한다) */
export function hasBrData(data) {
  const b = data && !data.fallback ? data.br : null;
  return !!(b && typeof b === 'object' && b.grid && typeof b.grid === 'object'
    && Array.isArray(b.loot) && b.loot.length > 0 && Array.isArray(b.spawns) && b.spawns.length > 0);
}

/** 배틀로얄 전용 맵인가: modes가 'br' 하나뿐이고 br 칸이 있다. 이런 맵은 배틀로얄에서만 고를 수 있다 */
export function isBrMap(data) {
  return hasBrData(data) && Array.isArray(data.modes) && data.modes.length === 1 && data.modes[0] === 'br';
}

/** 점프맵 코스 난이도(쉬움 · 보통 · 어려움) */
export const JUMP_DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard']);

/** 점프맵 칸이 있는가: 대체 맵이 아니고 jump.start와 jump.finish가 있다(자세한 형식 검사는 validateMap과 check-maps가 한다) */
export function hasJumpData(data) {
  const j = data && !data.fallback ? data.jump : null;
  return !!(j && typeof j === 'object' && j.start && typeof j.start === 'object' && j.finish && typeof j.finish === 'object');
}

/** 점프맵 전용 맵인가: modes가 'jump' 하나뿐이고 jump 칸이 있다. 이런 맵은 점프맵에서만 고를 수 있다(docs/MAP_GUIDE.md 15절) */
export function isJumpMap(data) {
  return hasJumpData(data) && Array.isArray(data.modes) && data.modes.length === 1 && data.modes[0] === 'jump';
}

/** 보이지 않는 막이. 충돌만 있고 총알·시야는 통과한다 */
const CLIP_MAT = 'clip';
const RAMP_DIRS = ['+x', '-x', '+z', '-z'];
const MAX_PORTALS = LIMITS.PADS;
const PAD_SPEED_LIMIT = MOVE.MAX_SPEED * 2;

const DEFAULT_THEME = Object.freeze({
  sky: '#a9cde8', skyTop: '#3f78b5', fog: [60, 240], sunDir: [-0.45, 0.8, -0.35],
  sunColor: '#fff1d8', ambient: 0.5, water: null
});

const isNum = (v) => v !== null && v !== '' && v !== undefined && typeof v !== 'boolean' && Number.isFinite(+v);
const isPos = (v) => isNum(v) && +v > 0;
const isHex = (v) => typeof v === 'string' && /^#?[0-9a-f]{3,8}$/i.test(v.trim());

function hexOr(v, d) {
  return isHex(v) ? v.trim() : d;
}

/** theme 정규화 (빠진 값은 기본값) */
export function normalizeTheme(t) {
  t = t && typeof t === 'object' ? t : {};
  const fog = Array.isArray(t.fog) ? t.fog : DEFAULT_THEME.fog;
  let near = Number(fog[0]), far = Number(fog[1]);
  if (!Number.isFinite(near)) near = DEFAULT_THEME.fog[0];
  if (!Number.isFinite(far) || far <= near) far = Math.max(near + 40, DEFAULT_THEME.fog[1]);
  const sd = Array.isArray(t.sunDir) && t.sunDir.length === 3 && t.sunDir.every(Number.isFinite) ? t.sunDir : DEFAULT_THEME.sunDir;
  const sl = Math.hypot(sd[0], sd[1], sd[2]) || 1;
  const ground = t.ground ?? t.floor;
  return {
    sky: hexOr(t.sky, DEFAULT_THEME.sky),
    skyTop: hexOr(t.skyTop, DEFAULT_THEME.skyTop),
    fog: [near, far],
    sunDir: [sd[0] / sl, sd[1] / sl, sd[2] / sl],
    sunColor: hexOr(t.sunColor, DEFAULT_THEME.sunColor),
    sunIntensity: Number.isFinite(+t.sunIntensity) && t.sunIntensity !== null ? +t.sunIntensity : 1,
    ambient: Number.isFinite(+t.ambient) ? Math.max(0, Math.min(2, +t.ambient)) : DEFAULT_THEME.ambient,
    water: t.water ? hexOr(t.water, null) : null,
    waterLevel: Number.isFinite(+t.waterLevel) && t.waterLevel !== null ? +t.waterLevel : null,
    ground: ground === 'none' ? 'none' : MATS.includes(ground) ? ground : 'asphalt'
  };
}

/* ---------------- 검사 ---------------- */

const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

function outOfBounds(size, x, z) {
  return !!size && (Math.abs(+x) > size.x / 2 || Math.abs(+z) > size.z / 2);
}

function checkCount(name, value, limit, errors) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) { errors.push(`${name} must be an array`); return []; }
  if (value.length > limit) errors.push(`${name} ${value.length} > limit ${limit}`);
  return value;
}

function checkSolids(solids, warnings) {
  solids.forEach((s, i) => {
    const tag = `solids[${i}]`;
    if (Array.isArray(s)) { warnings.push(`${tag} is a nested array; flatten the list (kit helpers like stairs return arrays)`); return; }
    if (!solidToCollider(s, i)) { warnings.push(`${tag} invalid (${s && s.type}): needs type box|ramp|cyl and sizes > 0`); return; }
    if (s.type === 'ramp' && !RAMP_DIRS.includes(s.dir)) warnings.push(`${tag} ramp dir "${s.dir}" → +x`);
    const mat = typeof s.mat === 'string' ? s.mat : 'concrete';
    if (mat !== CLIP_MAT && !MATS.includes(mat)) warnings.push(`${tag} unknown mat "${mat}" → concrete`);
  });
}

function checkDecor(decor, warnings) {
  decor.forEach((d, i) => {
    const tag = `decor[${i}]`;
    if (Array.isArray(d)) { warnings.push(`${tag} is a nested array; flatten the list`); return; }
    if (!d || typeof d !== 'object') { warnings.push(`${tag} is not an object`); return; }
    if (!DECOR_TYPES.includes(d.type)) { warnings.push(`${tag} unknown decor type "${d.type}"`); return; }
    if (d.type === 'pipe' || d.type === 'rope' || d.type === 'razorWire') {
      if (!vec3(d.from) || !vec3(d.to)) warnings.push(`${tag} ${d.type} needs from and to [x,y,z]`);
    } else if (!isNum(d.x) || !isNum(d.z)) warnings.push(`${tag} ${d.type} needs x and z`);
    if (d.type === 'banner' && !d.text && !d.emblem) warnings.push(`${tag} banner needs text or emblem`);
    if (d.mat !== undefined && !MATS.includes(d.mat)) warnings.push(`${tag} unknown mat "${d.mat}" → concrete`);
  });
}

function checkPads(pads, size, warnings) {
  pads.forEach((p, i) => {
    const tag = `pads[${i}]`;
    if (!p || typeof p !== 'object') { warnings.push(`${tag} is not an object`); return; }
    for (const k of ['x', 'y', 'z']) if (!isNum(p[k])) warnings.push(`${tag} ${k} must be a number`);
    for (const k of ['w', 'd']) if (!isPos(p[k])) warnings.push(`${tag} ${k} must be > 0`);
    const target = vec3(p.target), vel = vec3(p.vel);
    if (!target && !vel) warnings.push(`${tag} needs target [x,y,z] or vel [vx,vy,vz]; ignored without one`);
    if (target && vel) warnings.push(`${tag} has both target and vel; target wins`);
    if (outOfBounds(size, p.x, p.z)) warnings.push(`${tag} is outside size`);
    if (target && outOfBounds(size, target[0], target[2])) warnings.push(`${tag} target is outside size`);
    if (p.apex !== undefined && !isPos(p.apex)) warnings.push(`${tag} apex must be > 0`);
    if (p.color !== undefined && !isHex(p.color)) warnings.push(`${tag} color "${p.color}" is not #rrggbb`);
    if (isNum(p.x) && isNum(p.y) && isNum(p.z) && (target || vel)) {
      // 이동 코드가 발판 속도를 깎지는 않지만, 이보다 빠르면 날아가는 모습이 어색하다
      const v = target ? padVelocity([+p.x, +p.y, +p.z], target, p.apex) : vel;
      const hs = Math.hypot(v[0], v[2]);
      if (hs > PAD_SPEED_LIMIT) warnings.push(`${tag} horizontal speed ${round(hs)} m/s > ${PAD_SPEED_LIMIT}; raise apex so the flight lasts longer`);
    }
  });
}

function checkPortals(portals, size, warnings) {
  portals.forEach((p, i) => {
    const tag = `portals[${i}]`;
    if (!p || typeof p !== 'object') { warnings.push(`${tag} is not an object`); return; }
    for (const k of ['x', 'y', 'z']) if (!isNum(p[k])) warnings.push(`${tag} ${k} must be a number`);
    for (const k of ['w', 'h', 'd']) if (!isPos(p[k])) warnings.push(`${tag} ${k} must be > 0`);
    const to = vec3(p.to);
    if (!to) warnings.push(`${tag} needs to {x,y,z,rotY}; ignored without it`);
    else if (outOfBounds(size, to[0], to[2])) warnings.push(`${tag} destination is outside size`);
    if (outOfBounds(size, p.x, p.z)) warnings.push(`${tag} is outside size`);
    if (p.color !== undefined && !isHex(p.color)) warnings.push(`${tag} color "${p.color}" is not #rrggbb`);
  });
}

function checkSecrets(secrets, size, warnings) {
  const seen = new Set();
  secrets.forEach((s, i) => {
    const tag = `secrets[${i}]`;
    if (!s || typeof s !== 'object') { warnings.push(`${tag} is not an object`); return; }
    if (!s.id) warnings.push(`${tag} needs id (account rewards are keyed by it)`);
    else if (seen.has(String(s.id))) warnings.push(`${tag} duplicate id "${s.id}"`);
    else seen.add(String(s.id));
    if (!s.name) warnings.push(`${tag} needs name (shown in the banner)`);
    for (const k of ['x', 'y', 'z']) if (!isNum(s[k])) warnings.push(`${tag} ${k} must be a number`);
    for (const k of ['w', 'h', 'd']) if (!isPos(s[k])) warnings.push(`${tag} ${k} must be > 0`);
    if (s.points !== undefined && !(isNum(s.points) && +s.points >= 0)) warnings.push(`${tag} points must be >= 0`);
    if (s.reach !== undefined && s.reach !== 'jump' && s.reach !== 'crouch') warnings.push(`${tag} reach "${s.reach}" unknown (only 'jump' or 'crouch')`);
    if (outOfBounds(size, s.x, s.z)) warnings.push(`${tag} is outside size`);
  });
}

function checkProps(props, size, warnings) {
  props.forEach((p, i) => {
    const tag = `props[${i}]`;
    if (!p || typeof p !== 'object') { warnings.push(`${tag} is not an object`); return; }
    if (!PROP_TYPES.includes(p.type)) warnings.push(`${tag} type "${p.type}" must be crate or barrel`);
    for (const k of ['x', 'y', 'z']) if (!isNum(p[k])) warnings.push(`${tag} ${k} must be a number`);
    for (const k of ['size', 'mass']) if (p[k] !== undefined && !isPos(p[k])) warnings.push(`${tag} ${k} must be > 0`);
    if (outOfBounds(size, p.x, p.z)) warnings.push(`${tag} is outside size`);
  });
}

/** 문(가까이 오면 열리는 움직이는 지형)의 door 칸 검사. 값의 범위는 engine/movers.js DOOR_LIMITS */
function checkDoor(m, tag, warnings) {
  const d = m.door;
  if (d !== true && !(d && typeof d === 'object')) { warnings.push(`${tag} door must be true or { range, open, close, linger }`); return; }
  if (d === true) return;
  const L = DOOR_LIMITS;
  const within = (key, lo, hi, unit) => {
    if (d[key] === undefined) return;
    if (!isNum(d[key]) || +d[key] < lo || +d[key] > hi) warnings.push(`${tag} door.${key} must be ${lo}..${hi} ${unit}`);
  };
  within('range', L.minRange, L.maxRange, 'm');
  within('open', L.minTime, L.maxTime, 's');
  within('close', L.minTime, L.maxTime, 's');
  within('linger', 0, L.maxLinger, 's');
}

function checkMovers(movers, size, warnings) {
  const seen = new Set();
  movers.forEach((m, i) => {
    const tag = `movers[${i}]`;
    if (!m || typeof m !== 'object') { warnings.push(`${tag} is not an object`); return; }
    const isDoor = m.door !== undefined && m.door !== null && m.door !== false;
    for (const k of ['x', 'y', 'z']) if (!isNum(m[k])) warnings.push(`${tag} ${k} must be a number`);
    for (const k of ['w', 'h', 'd']) if (!isPos(m[k])) warnings.push(`${tag} ${k} must be > 0`);
    if (!MOVER_AXES.includes(m.axis)) warnings.push(`${tag} axis "${m.axis}" must be x, y or z`);
    if (!isNum(m.dist) || +m.dist === 0) warnings.push(`${tag} dist must be a non-zero number`);
    if (isDoor) checkDoor(m, tag, warnings);
    else {
      if (!isPos(m.period)) warnings.push(`${tag} period must be > 0`);
      if (m.hold !== undefined && !(isNum(m.hold) && +m.hold >= 0)) warnings.push(`${tag} hold must be >= 0`);
      if (m.phase !== undefined && !isNum(m.phase)) warnings.push(`${tag} phase must be a number (0..1)`);
    }
    if (m.mat !== undefined && !MATS.includes(m.mat)) warnings.push(`${tag} unknown mat "${m.mat}" → steel`);
    if (m.id !== undefined && m.id !== null) {
      if (seen.has(String(m.id))) warnings.push(`${tag} duplicate id "${m.id}"`);
      seen.add(String(m.id));
    }
    const spec = normalizeMover(m, i);
    if (!spec) {
      warnings.push(isDoor
        ? `${tag} is ignored: a door needs x, z, w, h, d, axis and a non-zero dist`
        : `${tag} is ignored: it needs x, z, w, h, d, axis, dist, period and period/2 > hold`);
      return;
    }
    if (spec.door) {
      // 문은 사람이 가까이 있으면 닫히지 않으므로 속도 한도를 두지 않는다. 대신 다 열렸을 때 지나갈 수 있어야 한다
      if (!doorPassable(spec)) {
        const len = spec.axis === 'x' ? spec.w : spec.d;
        warnings.push(spec.axis !== 'y'
          ? `${tag} door slides ${round(Math.abs(spec.dist))} m but is ${round(len)} m long; it must clear its doorway (dist >= ${round(len - DOOR_STUB)})`
          : spec.dist > 0
            ? `${tag} door rises only ${round(spec.dist)} m (< ${DOOR_CLEARANCE}); a standing player cannot pass under it`
            : `${tag} door sinks ${round(-spec.dist)} m but is ${round(spec.h)} m tall; ${round(spec.h + spec.dist)} m stays above the floor (> ${DOOR_SILL})`);
      }
    } else {
      if (spec.travel < MOVER_MIN_TRAVEL) warnings.push(`${tag} travels one way in ${round(spec.travel)} s (< ${MOVER_MIN_TRAVEL}); raise period or lower hold`);
      const speed = moverPeakSpeed(spec);
      if (speed > MOVER_MAX_SPEED) warnings.push(`${tag} peak speed ${round(speed)} m/s > ${MOVER_MAX_SPEED}; raise period or shorten dist`);
    }
    const sweep = moverSweep(spec);
    if (size && (sweep.minX < -size.x / 2 || sweep.maxX > size.x / 2 || sweep.minZ < -size.z / 2 || sweep.maxZ > size.z / 2)) warnings.push(`${tag} leaves size while moving`);
  });
}

function checkSpawns(data, size, warnings) {
  for (const team of TEAM_IDS) {
    const sp = data.spawns && data.spawns[team];
    if (!Array.isArray(sp) || !sp.length) warnings.push(`spawns.${team} missing`);
    else if (sp.length < 4) warnings.push(`spawns.${team}: ${sp.length} < 4`);
  }
  for (const team of [...TEAM_IDS, 'ffa']) {
    const sp = data.spawns && data.spawns[team];
    if (sp === undefined) continue;
    if (!Array.isArray(sp)) { warnings.push(`spawns.${team} must be an array`); continue; }
    sp.forEach((p, i) => {
      const tag = `spawns.${team}[${i}]`;
      if (!p || !isNum(p.x) || !isNum(p.z)) warnings.push(`${tag} needs x and z`);
      else if (outOfBounds(size, p.x, p.z)) warnings.push(`${tag} is outside size (pulled back in)`);
    });
  }
}

/** 좀비 문: horde.gates가 맵 안의 자리이고, spawns.charterer와 같은 자리·같은 수다(좀비는 레드 쪽 스폰 자리에서 나온다) */
function checkHorde(data, size, warnings) {
  const gates = data.horde && data.horde.gates;
  if (!Array.isArray(gates) || !gates.length) { warnings.push('horde.gates must be a non-empty array'); return; }
  if (gates.length < MIN_HORDE_GATES) warnings.push(`horde.gates: ${gates.length} < ${MIN_HORDE_GATES}`);
  if (!(Array.isArray(data.modes) && data.modes.includes('zombie'))) warnings.push("horde: a map with zombie gates needs modes: ['zombie']");
  const red = (data.spawns && Array.isArray(data.spawns.charterer)) ? data.spawns.charterer : [];
  if (red.length !== gates.length) warnings.push(`horde.gates (${gates.length}) and spawns.charterer (${red.length}) must list the same places`);
  const ids = new Set();
  gates.forEach((g, i) => {
    const tag = `horde.gates[${i}]`;
    if (!g || !isNum(g.x) || !isNum(g.z)) { warnings.push(`${tag} needs x and z`); return; }
    if (outOfBounds(size, g.x, g.z)) warnings.push(`${tag} is outside size`);
    if (g.id != null) { if (ids.has(g.id)) warnings.push(`${tag}: id "${g.id}" is used twice`); ids.add(g.id); }
    const r = red[i];
    if (r && (Math.abs(+r.x - g.x) > 0.01 || Math.abs(+r.z - g.z) > 0.01)) warnings.push(`${tag} is not at spawns.charterer[${i}]`);
  });
  const wire = data.horde.wire;
  if (wire !== undefined && !Array.isArray(wire)) warnings.push('horde.wire must be an array');
  else if (wire) wire.forEach((b, i) => { if (!wireBoxOk(b)) warnings.push(`horde.wire[${i}] needs x0<x1, z0<z1, y0<y1 and dps > 0`); });
  if (data.horde.train !== undefined && !trainOk(data.horde.train)) warnings.push(`horde.train needs tracks [{ z, dir }], doors [x…], edge, doorW, doorH, x0 < x1, y, positive ${TRAIN_MS.join(', ')} and (if given) positive cars, hw, travel and numeric floor`);
  if (data.horde.sky !== undefined && !skyOk(data.horde.sky)) warnings.push('horde.sky needs y > floor and holes [{ x0 < x1, z0 < z1 }]');
}

const vec2 = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);

/**
 * 배틀로얄 칸: 격자(origin = 가장 작은 x,z 모서리, cell m, cols×rows = BR_RULES.GRID)가 플레이 영역을 덮고(빈 띠 2 m까지, 직사각형 맵이면 한쪽 축은 한 칸 안에서 넘쳐도 된다),
 * 전리품 자리({ pos:[x,y,z], tier })와 시작 자리([x,y,z])가 격자 안이며 수가 모자라지 않는다. 바닥·길 검사는 check-maps가 한다
 */
function checkBr(data, size, warnings) {
  const b = data.br;
  if (!b || typeof b !== 'object') { warnings.push('br must be an object { grid, loot, spawns }'); return; }
  if (!(Array.isArray(data.modes) && data.modes.includes('br'))) warnings.push("br: a map with a br block needs 'br' in modes");
  const g = b.grid;
  let gx0 = -Infinity, gz0 = -Infinity, gx1 = Infinity, gz1 = Infinity;
  if (!g || typeof g !== 'object' || !vec2(g.origin) || !isPos(g.cell)) warnings.push('br.grid needs origin [x, z] and cell > 0');
  else if (+g.cols !== BR_RULES.GRID || +g.rows !== BR_RULES.GRID) warnings.push(`br.grid must be ${BR_RULES.GRID}x${BR_RULES.GRID} (got ${g.cols}x${g.rows})`);
  else {
    gx0 = +g.origin[0]; gz0 = +g.origin[1];
    gx1 = gx0 + g.cell * g.cols; gz1 = gz0 + g.cell * g.rows;
    if (size) {
      const gap = 2;   // 격자가 덮지 않아도 되는 가장자리 띠(m)
      const uncovered = Math.max(gx0 + size.x / 2, size.x / 2 - gx1, gz0 + size.z / 2, size.z / 2 - gz1);
      const overhang = Math.max(-size.x / 2 - gx0, gx1 - size.x / 2, -size.z / 2 - gz0, gz1 - size.z / 2);
      if (uncovered > gap) warnings.push(`br.grid (${gx0}..${gx1}, ${gz0}..${gz1}) leaves ${round(uncovered)} m of the map uncovered (max ${gap})`);
      if (overhang > +g.cell) warnings.push(`br.grid (${gx0}..${gx1}, ${gz0}..${gz1}) reaches ${round(overhang)} m past the map edge (max one cell)`);
    }
  }
  const inGrid = (x, z) => x >= gx0 && x <= gx1 && z >= gz0 && z <= gz1 && !outOfBounds(size, x, z);
  const loot = Array.isArray(b.loot) ? b.loot : [];
  if (!Array.isArray(b.loot)) warnings.push('br.loot must be an array');
  else if (loot.length < BR_RULES.MIN_LOOT) warnings.push(`br.loot: ${loot.length} < ${BR_RULES.MIN_LOOT}`);
  loot.forEach((l, i) => {
    const tag = `br.loot[${i}]`;
    if (!l || !vec3(l.pos)) { warnings.push(`${tag} needs pos [x, y, z]`); return; }
    if (!BR_RULES.TIERS.includes(l.tier)) warnings.push(`${tag} tier "${l.tier}" must be ${BR_RULES.TIERS.join(' | ')}`);
    if (!inGrid(+l.pos[0], +l.pos[2])) warnings.push(`${tag} is outside br.grid or the map size`);
  });
  const spawns = Array.isArray(b.spawns) ? b.spawns : [];
  if (!Array.isArray(b.spawns)) warnings.push('br.spawns must be an array');
  else if (spawns.length < BR_RULES.MIN_SPAWNS) warnings.push(`br.spawns: ${spawns.length} < ${BR_RULES.MIN_SPAWNS}`);
  spawns.forEach((p, i) => {
    if (!vec3(p)) warnings.push(`br.spawns[${i}] must be [x, y, z]`);
    else if (!inGrid(+p[0], +p[2])) warnings.push(`br.spawns[${i}] is outside br.grid or the map size`);
  });
}

/**
 * 점프맵 칸(docs/MAP_GUIDE.md 15절): 출발 자리, 차례로 밟는 체크포인트 상자, 도착 상자, 떨어진 것으로 치는 높이(killY), 길(route: 차례로 서는 자리)이
 * 숫자로 적혀 있고 맵 크기 안이다. 실제로 끝까지 갈 수 있는지는 check-maps가 플레이어 이동 코드로 달려 본다
 */
function checkJump(data, size, warnings) {
  const j = data.jump;
  if (!j || typeof j !== 'object') { warnings.push('jump must be an object { difficulty, killY, start, checkpoints, finish, route }'); return; }
  if (!(Array.isArray(data.modes) && data.modes.includes('jump'))) warnings.push("jump: a map with a jump block needs 'jump' in modes");
  if (!JUMP_DIFFICULTIES.includes(j.difficulty)) warnings.push(`jump.difficulty "${j.difficulty}" must be ${JUMP_DIFFICULTIES.join(' | ')}`);
  if (!isNum(j.killY)) warnings.push('jump.killY must be a number (feet below it count as a fall)');
  const point = (p, tag) => {
    if (!p || typeof p !== 'object' || !['x', 'y', 'z'].every((k) => isNum(p[k]))) { warnings.push(`${tag} needs x, y and z`); return false; }
    if (outOfBounds(size, p.x, p.z)) warnings.push(`${tag} is outside size`);
    if (isNum(j.killY) && +p.y <= +j.killY) warnings.push(`${tag} stands at y ${p.y}, not above killY ${j.killY}`);
    return true;
  };
  const zone = (z, tag) => {
    if (!point(z, tag)) return;
    for (const k of ['w', 'd']) if (!isPos(z[k])) warnings.push(`${tag} ${k} must be > 0`);
    if (z.h !== undefined && !isPos(z.h)) warnings.push(`${tag} h must be > 0`);
  };
  point(j.start, 'jump.start');
  zone(j.finish, 'jump.finish');
  if (!Array.isArray(j.checkpoints) || !j.checkpoints.length) warnings.push('jump.checkpoints must be a non-empty array');
  else {
    const ids = new Set();
    j.checkpoints.forEach((c, i) => {
      zone(c, `jump.checkpoints[${i}]`);
      if (c && c.id != null) { if (ids.has(String(c.id))) warnings.push(`jump.checkpoints[${i}]: id "${c.id}" is used twice`); ids.add(String(c.id)); }
      if (c && c.killY !== undefined && !isNum(c.killY)) warnings.push(`jump.checkpoints[${i}] killY must be a number`);
    });
  }
  if (!Array.isArray(j.route) || j.route.length < 2) warnings.push('jump.route needs two or more points [x, y, z] from start to finish');
  else j.route.forEach((p, i) => {
    const v = vec3(p && !Array.isArray(p) && p.p ? p.p : p);
    if (!v) warnings.push(`jump.route[${i}] must be [x, y, z] or { p: [x, y, z], pad }`);
    else if (outOfBounds(size, v[0], v[2])) warnings.push(`jump.route[${i}] is outside size`);
  });
  if (j.par !== undefined && !isPos(j.par)) warnings.push('jump.par must be > 0 (seconds)');
}

/**
 * 맵 데이터 검사. 치명적이면 errors(한도 초과 포함), 고칠 수 있으면 warnings.
 * @returns {{ ok:boolean, errors:string[], warnings:string[] }}
 */
export function validateMap(data) {
  const errors = [], warnings = [];
  if (!data || typeof data !== 'object') return { ok: false, errors: ['map data is not an object'], warnings };
  if (!data.id) warnings.push('id missing');
  if (!Array.isArray(data.solids)) errors.push('solids must be an array');
  const hasSize = data.size && +data.size.x > 0 && +data.size.z > 0;
  if (!hasSize) warnings.push('size {x,z} missing → computed');
  const size = hasSize ? { x: +data.size.x, z: +data.size.z } : null;

  const solids = checkCount('solids', Array.isArray(data.solids) ? data.solids : undefined, LIMITS.SOLIDS, errors);
  const decor = checkCount('decor', data.decor, LIMITS.DECOR, errors);
  const pads = checkCount('pads', data.pads, LIMITS.PADS, errors);
  const portals = checkCount('portals', data.portals, MAX_PORTALS, errors);
  const secrets = checkCount('secrets', data.secrets, LIMITS.SECRETS, errors);
  const props = checkCount('props', data.props, LIMITS.PROPS, errors);
  const movers = checkCount('movers', data.movers, LIMITS.MOVERS, errors);

  checkSpawns(data, size, warnings);
  checkSolids(solids, warnings);
  checkDecor(decor, warnings);
  checkPads(pads, size, warnings);
  checkPortals(portals, size, warnings);
  checkSecrets(secrets, size, warnings);
  checkProps(props, size, warnings);
  checkMovers(movers, size, warnings);

  if (data.rulesets !== undefined) {
    if (!Array.isArray(data.rulesets) || !data.rulesets.length) warnings.push('rulesets must be a non-empty array');
    else for (const r of data.rulesets) if (!RULESET_NAMES.includes(r)) warnings.push(`rulesets: unknown "${r}"`);
  }
  if (data.tag !== undefined && typeof data.tag !== 'string') warnings.push('tag must be a string');
  if (data.modes !== undefined) {
    if (!Array.isArray(data.modes) || !data.modes.length) warnings.push('modes must be a non-empty array');
    else for (const m of data.modes) if (!MAP_MODE_NAMES.includes(m)) warnings.push(`modes: unknown "${m}"`);
  }
  if (data.horde !== undefined) checkHorde(data, size, warnings);
  if (data.br !== undefined || (Array.isArray(data.modes) && data.modes.includes('br'))) checkBr(data, size, warnings);
  if (data.jump !== undefined || (Array.isArray(data.modes) && data.modes.includes('jump'))) checkJump(data, size, warnings);
  const ground = data.theme && (data.theme.ground ?? data.theme.floor);
  if (ground !== undefined && ground !== null && ground !== 'none' && !MATS.includes(ground)) warnings.push(`theme.ground unknown "${ground}" → asphalt`);

  return { ok: errors.length === 0, errors, warnings };
}

/* ---------------- 충돌 ---------------- */

const pullIn = (v, a, b) => Math.min(b - 0.5, Math.max(a + 0.5, v));

/** 스폰 1곳 → 실제 위치. y를 적으면 그 높이 근처의 바닥을, 안 적으면 아래부터 첫 빈 바닥을 쓴다 */
function placeSpawn(world, bounds, p) {
  const x = pullIn(+p.x, bounds.minX, bounds.maxX), z = pullIn(+p.z, bounds.minZ, bounds.maxZ);
  const opt = isNum(p.y) ? { fromY: getGroundY(world, x, z, +p.y + 0.5, 0.3) } : undefined;
  return { x, y: findFloor(world, x, z, opt), z, rotY: toRad(p.rotY || 0) };
}

const validSpawns = (list) => (Array.isArray(list) ? list : []).filter((p) => p && Number.isFinite(+p.x) && Number.isFinite(+p.z));

/**
 * 16인방(팀당 8명·개인전 16명)처럼 사람이 맵 스폰보다 많을 때 쓰는 보조 자리. 경기(match.js)는 스폰을 다 쓴 뒤에만 이 자리를 쓴다.
 * 원래 스폰 둘레 RINGS 고리의 8방향(옆 → 뒤 → 앞 순서)을 스폰마다 돌아가며 보고, 사람이 설 수 있는 곳만 고른다.
 */
export const CROWD = Object.freeze({
  TEAM: 8,                 // 팀(폭파 미션은 진영)마다 스폰 + 보조 자리
  FFA: 16,                 // 개인전 후보(팀 스폰 + 개인전 스폰 + 보조 자리)
  RINGS: Object.freeze([1.3, 2.4]),
  GAP: 1.1,                // 다른 스폰·보조 자리와 이만큼은 떨어진다(m)
  FLOOR_TOL: 0.3,          // 발밑 바닥이 원래 스폰과 이만큼 안에서 같은 높이(m)
  EDGE: 0.6                // 맵 가장자리에서 이만큼 안쪽(m)
});
/** 정면 기준 각도(도): 옆 → 뒤 → 뒤 대각선 → 앞 대각선 → 앞. 같은 팀이 나란히 서고 앞을 덜 가린다 */
const CROWD_DIRS = Object.freeze([90, -90, 180, 135, -135, 45, -45, 0]);

/**
 * 원래 스폰 list(바닥 높이 y 포함)는 그대로 두고, 모자란 want − list.length곳을 그 둘레에서 찾는다.
 * 조건: 몸이 벽·낮은 천장·턱에 걸리지 않고, 발밑 바닥이 원래 스폰과 같은 높이이며 물이 아니고, 원래 스폰에서 허리 높이로 보이고
 * (투명 막이 포함 — 벽 너머가 아님), 맵 가장자리 안쪽이고, 다른 스폰·보조 자리와 GAP 넘게 떨어져 있고, avoid 상자(움직이는 지형이
 * 지나가는 부피·폭파 구역)에 몸이 닿지 않는다. 방향(rotY)은 원래 스폰 것을 쓴다. → [{ x, y, z, rotY, extra: true }] (못 찾으면 그만큼 적게)
 */
export function crowdSpots(world, bounds, list, want, avoid = []) {
  const base = (Array.isArray(list) ? list : []).filter((p) => p && isNum(p.x) && isNum(p.z) && isNum(p.y));
  const need = Math.max(0, Math.floor(Number(want) || 0) - base.length);
  const out = [];
  if (!need || !base.length || !world) return out;
  const R = PLAYER.RADIUS, H = PLAYER.HEIGHT, STEP = PLAYER.STEP;
  const taken = base.map((p) => ({ x: +p.x, y: +p.y, z: +p.z }));
  const boxes = (Array.isArray(avoid) ? avoid : []).filter(Boolean);
  const inBounds = (x, z) => !bounds || (x >= bounds.minX + CROWD.EDGE && x <= bounds.maxX - CROWD.EDGE && z >= bounds.minZ + CROWD.EDGE && z <= bounds.maxZ - CROWD.EDGE);
  const roomy = (x, y, z) => taken.every((q) => Math.abs(q.y - y) > H || Math.hypot(q.x - x, q.z - z) >= CROWD.GAP);
  const clearOf = (x, y, z) => boxes.every((b) => x + R <= b.minX || x - R >= b.maxX || z + R <= b.minZ || z - R >= b.maxZ || y + H <= b.minY || y >= b.maxY);
  const tryAt = (p, dist, deg) => {
    const yaw = (+p.rotY || 0) + (deg * Math.PI) / 180;
    const x = Math.round((+p.x - Math.sin(yaw) * dist) * 100) / 100;   // 정면 = −Z(yaw 0) 기준 방향
    const z = Math.round((+p.z - Math.cos(yaw) * dist) * 100) / 100;
    if (!inBounds(x, z)) return null;
    const y = getGroundY(world, x, z, +p.y + STEP, 0.05);
    if (!Number.isFinite(y) || Math.abs(y - p.y) > CROWD.FLOOR_TOL) return null;
    if (overlapsCapsule(world, x, y, z, R - 0.02, H)) return null;
    const below = raycastWorld(world, [x, y + 0.3, z], [0, -1, 0], 0.8, { includeHidden: true });
    if (below && below.mat === 'water') return null;
    if (!lineOfSight(world, [+p.x, +p.y + 1, +p.z], [x, y + 1, z], { includeHidden: true })) return null;
    if (!roomy(x, y, z) || !clearOf(x, y, z)) return null;
    return { x, y: Math.round(y * 100) / 100, z, rotY: +p.rotY || 0, extra: true };
  };
  for (const dist of CROWD.RINGS) {
    for (const deg of CROWD_DIRS) {
      for (const p of base) {
        const s = tryAt(p, dist, deg);
        if (!s) continue;
        out.push(s);
        taken.push(s);
        if (out.length >= need) return out;
      }
    }
  }
  return out;
}

/** 움직이는 지형이 지나가는 부피(보조 자리가 피할 상자) */
function moverAvoid(movers) {
  return movers && !movers.empty ? movers.list.map((m) => moverSweep(m.spec)) : [];
}

/**
 * 폭파 미션 진영 스폰(game/mission.js placeMission 결과)에 16인방 보조 자리를 붙인다 → { ...mission, extra: { attack, defense } }.
 * 구역(sites) 안과 움직이는 지형의 길(world.movers)은 피한다. 미션이 없으면 그대로 돌려준다
 */
export function missionCrowd(mission, world, bounds) {
  if (!mission || !world || !Array.isArray(mission.attack) || !Array.isArray(mission.defense)) return mission || null;
  const avoid = [...(Array.isArray(mission.sites) ? mission.sites : []), ...moverAvoid(world.movers)];
  return Object.freeze({
    ...mission,
    extra: Object.freeze({
      attack: crowdSpots(world, bounds, mission.attack, CROWD.TEAM, avoid),
      defense: crowdSpots(world, bounds, mission.defense, CROWD.TEAM, avoid)
    })
  });
}

function buildSpawns(data, world, bounds, sx, avoid = []) {
  if (!world) return null;
  const spawns = {};
  for (const team of TEAM_IDS) {
    let list = validSpawns(data.spawns && data.spawns[team]);
    if (!list.length) {
      const other = data.spawns && data.spawns[team === 'owner' ? 'charterer' : 'owner'];
      list = Array.isArray(other) && other.length
        ? other.map((p) => ({ x: -p.x, y: p.y, z: -p.z, rotY: (toRad(p.rotY || 0) + Math.PI) }))
        : [0, 1, 2, 3].map((i) => ({ x: (team === 'owner' ? -1 : 1) * (sx / 2 - 4), z: (i - 1.5) * 3, rotY: team === 'owner' ? -Math.PI / 2 : Math.PI / 2 }));
    }
    spawns[team] = list.map((p) => placeSpawn(world, bounds, p));
  }
  spawns.ffa = validSpawns(data.spawns && data.spawns.ffa).map((p) => placeSpawn(world, bounds, p));
  // 16인방 보조 자리(CROWD): 팀은 팀 스폰 옆, 개인전은 모든 스폰 옆. 경기는 스폰을 다 쓴 뒤에만 쓴다
  spawns.extra = {
    owner: crowdSpots(world, bounds, spawns.owner, CROWD.TEAM, avoid),
    charterer: crowdSpots(world, bounds, spawns.charterer, CROWD.TEAM, avoid),
    ffa: crowdSpots(world, bounds, [...spawns.owner, ...spawns.charterer, ...spawns.ffa], CROWD.FFA, avoid)
  };
  return spawns;
}

/**
 * 맵 데이터 → 물리 월드. buildMap과 도구가 함께 쓴다.
 * 잘못된 solids는 빼고 모르는 mat은 concrete로 친다(이유는 validateMap이 알려 준다).
 * @returns {{
 *   world:object, colliders:object[], solidColliders:object[], holes:object[], waterCols:object[],
 *   bounds:object, size:{x:number,z:number}, theme:object, seaLevel:number, groundDepth:number,
 *   groundRects:object[], spawns:object, triggers:object, movers:object
 * }} solidColliders = solids에서 온 충돌체(그릴 대상), groundRects = 바닥 슬래브 사각형, 그 외 colliders에는 바닥·외곽 벽도 들어 있다.
 *    movers = 움직이는 지형 상태(engine/movers.js). 그 충돌체는 쉬는 자리로 colliders에 들어 있고 world.movers로도 닿는다.
 *    스폰은 움직이는 지형이 없는 월드에서 놓는다(쉬는 자리에 놓인 상자 위로 스폰이 올라가지 않게). 길 찾기도 solidColliders만 본다
 */
export function buildCollision(data) {
  const theme = normalizeTheme(data && data.theme);
  const solids = data && Array.isArray(data.solids) ? data.solids : [];

  const solidColliders = [], holes = [], waterCols = [];
  const ext = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  solids.forEach((s, i) => {
    const c = solidToCollider(s, i);
    if (!c) return;
    if (c.mat === CLIP_MAT) {
      c.mat = 'invisible'; c.noRay = true; c.tag = CLIP_MAT;
      solidColliders.push(c);
      return;
    }
    if (!MATS.includes(c.mat)) c.mat = 'concrete';
    solidColliders.push(c);
    ext.minX = Math.min(ext.minX, c.minX); ext.maxX = Math.max(ext.maxX, c.maxX);
    ext.minZ = Math.min(ext.minZ, c.minZ); ext.maxZ = Math.max(ext.maxZ, c.maxZ);
    if (c.kind === 'box' && c.maxY <= 0.05 && c.minY < -0.001) holes.push(c);
    if (c.mat === 'water') waterCols.push(c);
  });

  const size = data && data.size;
  const sx = +(size && size.x) > 0 ? +size.x : (Number.isFinite(ext.minX) ? Math.max(Math.abs(ext.minX), Math.abs(ext.maxX)) * 2 + 4 : 60);
  const sz = +(size && size.z) > 0 ? +size.z : (Number.isFinite(ext.minZ) ? Math.max(Math.abs(ext.minZ), Math.abs(ext.maxZ)) * 2 + 4 : 60);
  const bounds = { minX: -sx / 2, maxX: sx / 2, minZ: -sz / 2, maxZ: sz / 2 };

  let seaLevel = theme.waterLevel;
  if (seaLevel == null) {
    const tops = waterCols.filter((c) => c.maxY <= 0.05).map((c) => c.maxY);
    seaLevel = tops.length ? Math.max(...tops) : -0.8;
  }

  const colliders = solidColliders.slice();

  // 바닥 슬래브: 플레이 영역 − 구멍
  const groundDepth = theme.water ? Math.max(1.2, -seaLevel + 0.8) : 2.5;
  let groundRects = [];
  if (theme.ground !== 'none') {
    groundRects = [{ minX: bounds.minX, minZ: bounds.minZ, maxX: bounds.maxX, maxZ: bounds.maxZ }];
    for (const h of holes) {
      const next = [];
      for (const r of groundRects) next.push(...rectSubtract(r, h));
      groundRects = next;
    }
    for (const r of groundRects) colliders.push(makeBox(r.minX, -groundDepth, r.minZ, r.maxX, 0, r.maxZ, theme.ground, { tag: 'ground' }));
  }

  // 보이지 않는 외곽 벽: 사람·수류탄은 막고 총알은 통과
  const T = 2, Y0 = -20, Y1 = 80;
  colliders.push(
    makeBox(bounds.minX - T, Y0, bounds.minZ - T, bounds.maxX + T, Y1, bounds.minZ, 'invisible', { noRay: true, tag: 'bounds' }),
    makeBox(bounds.minX - T, Y0, bounds.maxZ, bounds.maxX + T, Y1, bounds.maxZ + T, 'invisible', { noRay: true, tag: 'bounds' }),
    makeBox(bounds.minX - T, Y0, bounds.minZ, bounds.minX, Y1, bounds.maxZ, 'invisible', { noRay: true, tag: 'bounds' }),
    makeBox(bounds.maxX, Y0, bounds.minZ, bounds.maxX + T, Y1, bounds.maxZ, 'invisible', { noRay: true, tag: 'bounds' })
  );

  const worldOpts = { bounds, groundMat: theme.ground === 'none' ? 'concrete' : theme.ground, floorY: theme.ground === 'none' ? 0 : null };
  const movers = createMovers(data && data.movers);
  // 스폰 높이는 움직이는 지형을 뺀 월드에서 찾는다. createWorld가 충돌체에 id를 매기므로 스폰용 월드를 먼저 만들고 버린다
  const spawns = buildSpawns(data || {}, movers.empty ? null : createWorld(colliders.slice(), worldOpts), bounds, sx, moverAvoid(movers));
  for (const m of movers.list) colliders.push(m.collider);
  const world = createWorld(colliders, worldOpts);
  const triggers = buildTriggers(data);
  world.triggers = triggers;
  world.movers = movers;

  return {
    world,
    colliders: world.colliders,
    solidColliders,
    holes,
    waterCols,
    bounds,
    size: { x: sx, z: sz },
    theme,
    seaLevel,
    groundDepth,
    groundRects,
    spawns: movers.empty ? buildSpawns(data || {}, world, bounds, sx) : spawns,
    triggers,
    movers
  };
}
