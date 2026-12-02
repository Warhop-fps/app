/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵 코스 규칙(순수 모듈, three.js·DOM 없음). 맵의 jump 칸을 읽어 출발·체크포인트·도착 상자로 바꾸고,
 *          한 번의 달리기(시계, 체크포인트, 낙하, 완주)를 틱마다 판정한다. 최고 기록은 이 기기의 저장소에 남긴다.
 */
/**
 * Warhop — 점프맵 코스 (docs/MODES.md 16절 · docs/MAP_GUIDE.md 15절)
 *
 *   const course = normalizeCourse(mapData);        // null이면 점프맵이 아니다
 *   const run = createCourseRun(course);
 *   const evs = run.update(player.state.pos, player.state.onGround, dtMs);
 *     → [{ type: 'start' } | { type: 'checkpoint', index, total, name } | { type: 'fall', spawn } | { type: 'finish', timeMs, falls }]
 *   run.spawnPoint()                                 // 지금 되돌아갈 자리(마지막 체크포인트, 없으면 출발 자리)
 *
 * 맵 데이터:
 *   jump: {
 *     difficulty: 'easy' | 'medium' | 'hard',
 *     killY,                                        // 발이 이 높이보다 낮아지면 떨어진 것으로 친다
 *     start: { x, y, z, rotY },                     // 출발 자리(발 위치)
 *     checkpoints: [{ id, name, nameEn, x, y, z, w, d, h?, rotY, killY? }],   // 바닥 가운데·바닥 높이·크기. 되돌아오면 가운데에 rotY를 보고 선다
 *     finish: { x, y, z, w, d, h? },
 *     route: [[x, y, z] | { p: [x, y, z], pad: true }, ...],   // 출발부터 도착까지 차례로 서는 자리(자동 주행 검증·문서용)
 *     par                                           // 목표 시간(초, 선택)
 *   }
 * 시계는 출발 자리에서 START_RADIUS m 넘게 벗어나거나 땅을 떠날 때 흐르기 시작한다. 체크포인트는 그 상자 안에 내려섰을 때 잡히고,
 * 뒤 번호를 먼저 밟으면 앞 번호는 건너뛴 것으로 친다(숨은 지름길). 도착 상자에 내려서면 시계가 멈춘다.
 */

export const JUMP = Object.freeze({
  START_RADIUS: 1.2,        // 출발 자리에서 이만큼 벗어나면 시계가 흐른다(m)
  ZONE_H: 3,                // 체크포인트·도착 상자의 기본 높이(m)
  ZONE_BELOW: 0.6,          // 상자 바닥보다 이만큼 아래까지 안으로 친다(m, 폭파 구역과 같다)
  RULESET: 'knife',         // 점프맵은 칼만 든다(모두 같은 칼이라 걷는 속도가 같다)
  LOADOUT: 'ml_knife',
  STORE_KEY: 'skalafps.jump.v1'
});

const isNum = (v) => v !== null && v !== '' && v !== undefined && typeof v !== 'boolean' && Number.isFinite(+v);
const num = (v, d) => (isNum(v) ? +v : d);

function pointOf(p) {
  if (!p || typeof p !== 'object' || !isNum(p.x) || !isNum(p.y) || !isNum(p.z)) return null;
  return { x: +p.x, y: +p.y, z: +p.z, rotY: num(p.rotY, 0) };
}

function zoneOf(z) {
  const p = pointOf(z);
  if (!p || !(num(z.w, 0) > 0) || !(num(z.d, 0) > 0)) return null;
  const w = +z.w, d = +z.d, h = num(z.h, 0) > 0 ? +z.h : JUMP.ZONE_H;
  return { ...p, w, d, h, minX: p.x - w / 2, maxX: p.x + w / 2, minZ: p.z - d / 2, maxZ: p.z + d / 2, minY: p.y - JUMP.ZONE_BELOW, maxY: p.y + h };
}

function routePoint(r) {
  const src = r && !Array.isArray(r) && typeof r === 'object' && r.p ? r.p : r;
  const a = Array.isArray(src) ? src : src && typeof src === 'object' ? [src.x, src.y, src.z] : null;
  if (!a || !isNum(a[0]) || !isNum(a[1]) || !isNum(a[2])) return null;
  return Object.freeze({ x: +a[0], y: +a[1], z: +a[2], pad: !!(r && !Array.isArray(r) && r.pad) });
}

/** 발 위치(pos = [x, y, z])가 상자 안인가 */
export function zoneContains(zone, pos) {
  return !!zone && !!pos && pos[0] >= zone.minX && pos[0] <= zone.maxX && pos[2] >= zone.minZ && pos[2] <= zone.maxZ && pos[1] >= zone.minY && pos[1] <= zone.maxY;
}

/**
 * 맵 데이터 → 코스. jump 칸이 없거나 출발·도착을 읽을 수 없으면 null(대체 맵 포함).
 * @returns {null | { mapId, difficulty, killY, start, checkpoints, finish, route, parMs }}
 */
export function normalizeCourse(data) {
  const j = data && !data.fallback ? data.jump : null;
  if (!j || typeof j !== 'object') return null;
  const start = pointOf(j.start), finish = zoneOf(j.finish);
  if (!start || !finish) return null;
  const killY = num(j.killY, start.y - 8);
  const checkpoints = (Array.isArray(j.checkpoints) ? j.checkpoints : []).map((c, i) => {
    const z = zoneOf(c);
    if (!z) return null;
    return Object.freeze({
      ...z, index: 0, id: c.id != null ? String(c.id) : `cp${i + 1}`, name: c.name ? String(c.name) : '', nameEn: c.nameEn ? String(c.nameEn) : '',
      killY: isNum(c.killY) ? +c.killY : null
    });
  }).filter(Boolean).map((c, i) => Object.freeze({ ...c, index: i }));
  const route = (Array.isArray(j.route) ? j.route : []).map(routePoint).filter(Boolean);
  return Object.freeze({
    mapId: data.id ? String(data.id) : '',
    difficulty: ['easy', 'medium', 'hard'].includes(j.difficulty) ? j.difficulty : 'easy',
    killY, start: Object.freeze(start), checkpoints: Object.freeze(checkpoints), finish: Object.freeze(finish),
    route: Object.freeze(route), parMs: num(j.par, 0) > 0 ? Math.round(+j.par * 1000) : 0
  });
}

/**
 * 한 번의 달리기. update를 틱마다 부르고, 'fall'이 나오면 부른 쪽이 spawnPoint()에 다시 세운다(시계는 계속 흐른다).
 * 'finish' 뒤에는 reset()을 부를 때까지 아무것도 내지 않는다.
 */
export function createCourseRun(course) {
  let started = false, finished = false, timeMs = 0, cp = -1, falls = 0;
  const total = course.checkpoints.length;
  const spawnPoint = () => {
    const c = cp >= 0 ? course.checkpoints[cp] : null;
    return c ? { x: c.x, y: c.y, z: c.z, rotY: c.rotY } : { x: course.start.x, y: course.start.y, z: course.start.z, rotY: course.start.rotY };
  };
  const killY = () => (cp >= 0 && course.checkpoints[cp].killY != null ? course.checkpoints[cp].killY : course.killY);
  return {
    course,
    get started() { return started; },
    get finished() { return finished; },
    get timeMs() { return timeMs; },
    get checkpoint() { return cp; },
    get total() { return total; },
    get falls() { return falls; },
    spawnPoint, killY,
    /** 출발 자리에서 처음부터 다시 */
    reset() { started = false; finished = false; timeMs = 0; cp = -1; falls = 0; },
    /** 틱마다: pos = 발 위치 [x, y, z], onGround = 땅 위인가, dtMs = 틱 길이 → 이번 틱의 이벤트 */
    update(pos, onGround, dtMs) {
      const evs = [];
      if (finished || !pos) return evs;
      if (!started) {
        const off = Math.hypot(pos[0] - course.start.x, pos[2] - course.start.z);
        if (off > JUMP.START_RADIUS || !onGround) { started = true; evs.push({ type: 'start' }); }
      }
      if (started) timeMs += Math.max(0, +dtMs || 0);
      if (pos[1] < killY()) {
        falls++;
        evs.push({ type: 'fall', falls, spawn: spawnPoint() });
        return evs;
      }
      if (!onGround) return evs;
      for (let i = total - 1; i > cp; i--) {
        if (!zoneContains(course.checkpoints[i], pos)) continue;
        cp = i;
        evs.push({ type: 'checkpoint', index: i, total, name: course.checkpoints[i].name, nameEn: course.checkpoints[i].nameEn });
        break;
      }
      if (started && zoneContains(course.finish, pos)) {
        finished = true;
        evs.push({ type: 'finish', timeMs: Math.round(timeMs), falls, checkpoint: cp });
      }
      return evs;
    }
  };
}

/* ---------------- 기록 ---------------- */

function storageOf(storage) {
  if (storage) return storage;
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
}

/** 저장된 기록 전체 { mapId: { bestMs, clears, lastMs } } (없거나 깨졌으면 빈 객체) */
export function loadRecords(storage) {
  const st = storageOf(storage);
  let o = null;
  try { o = st ? JSON.parse(st.getItem(JUMP.STORE_KEY) || 'null') : null; } catch (e) { o = null; }
  const out = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) {
    for (const k of Object.keys(o)) {
      const r = o[k];
      if (!r || typeof r !== 'object' || !(num(r.bestMs, 0) > 0)) continue;
      out[k] = { bestMs: Math.round(+r.bestMs), clears: Math.max(1, Math.round(num(r.clears, 1))), lastMs: Math.round(num(r.lastMs, r.bestMs)) };
    }
  }
  return out;
}

/** 이 맵의 최고 기록(ms). 없으면 0 */
export function bestOf(mapId, storage) {
  const r = Object.prototype.hasOwnProperty.call(loadRecords(storage), String(mapId)) ? loadRecords(storage)[String(mapId)] : null;
  return r ? r.bestMs : 0;
}

/**
 * 완주 기록을 남긴다. → { bestMs, prevBestMs(없었으면 0), newBest, clears }
 * 저장소를 쓸 수 없어도(사생활 보호 모드) 값은 돌려준다
 */
export function recordFinish(mapId, timeMs, storage) {
  const id = String(mapId || '');
  const ms = Math.max(1, Math.round(+timeMs || 0));
  const all = loadRecords(storage);
  const prev = Object.prototype.hasOwnProperty.call(all, id) ? all[id] : null;
  const prevBestMs = prev ? prev.bestMs : 0;
  const newBest = !prev || ms < prev.bestMs;
  const rec = { bestMs: newBest ? ms : prev.bestMs, clears: (prev ? prev.clears : 0) + 1, lastMs: ms };
  if (id) {
    all[id] = rec;
    const st = storageOf(storage);
    try { if (st) st.setItem(JUMP.STORE_KEY, JSON.stringify(all)); } catch (e) { /* 저장소 없음 */ }
  }
  return { bestMs: rec.bestMs, prevBestMs, newBest, clears: rec.clears };
}

/** 83450 → '1:23.45', 9120 → '0:09.12'. 숫자가 아니거나 0 이하면 '-:--.--' */
export function fmtRunTime(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v <= 0) return '-:--.--';
  const cs = Math.floor(v / 10);
  const m = Math.floor(cs / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}
