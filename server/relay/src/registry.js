/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영자 방 목록(지금 열린 방). 방 허브마다 자기 정보(hub.js roomInfo)를 올리고, 비면 지운다. 오래 소식이 없는 방은 지운다.
 *          운영자만 본다: 중계 서버 GET /admin/rooms가 관전 표(scope 'rooms')를 확인한 뒤에만 돌려준다(worker.js·node.js).
 *          플랫폼 API를 쓰지 않는다. Durable Object(worker.js RelayRegistry)와 Node 어댑터·시험이 같이 쓴다.
 */
/*
 * 한 줄 = { hub, players, members, locked, since, meta, seen }
 *   hub = 방 허브 전체 이름(비밀번호 방이면 비밀 값까지. 운영자가 이 이름으로 관전한다. 비밀번호는 아니다)
 *   seen = 마지막으로 소식을 받은 시각(서버 시계). 방 허브는 연결이 있는 동안 1분마다 다시 알린다(worker.js 알람)
 */
const ROOM_HUB_RE = /^skalafps:room:[A-Za-z0-9_-]{1,40}(?::[0-9a-f]{24})?$/;

export const REGISTRY_LIMITS = Object.freeze({
  staleMs: 150000,   // 이만큼 소식이 없으면 목록에서 뺀다(알림 1분 간격의 2.5배)
  maxRooms: 500
});

const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || 0));
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n) : '');

/** 올라온 한 줄(믿지 않는다) → 정리한 한 줄(seen 빼고) 또는 null */
export function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.hub !== 'string' || !ROOM_HUB_RE.test(raw.hub)) return null;
  const m = raw.meta && typeof raw.meta === 'object' ? raw.meta : null;
  return {
    hub: raw.hub,
    players: int(raw.players, 0, 64),
    members: int(raw.members, 0, 64),
    locked: /:[0-9a-f]{24}$/.test(raw.hub),
    since: Number.isFinite(+raw.since) && +raw.since > 0 ? Math.round(+raw.since) : 0,
    meta: m ? {
      name: str(m.name, 32),
      mode: str(m.mode, 8),
      mapId: str(m.mapId, 32),
      ruleset: str(m.ruleset, 16),
      status: m.status === 'playing' ? 'playing' : 'waiting',
      max: int(m.max, 0, 16)
    } : null
  };
}

const sameEntry = (a, b) => !!a && !!b && JSON.stringify({ ...a, seen: 0 }) === JSON.stringify({ ...b, seen: 0 });

export class RoomRegistry {
  /** @param {{ now?: () => number, limits?: object }} [opts] */
  constructor({ now = () => Date.now(), limits = REGISTRY_LIMITS } = {}) {
    this.now = now;
    this.limits = limits;
    this.rooms = new Map();   // hub -> 한 줄
  }

  get size() { return this.rooms.size; }

  /** 저장해 둔 줄들을 다시 올린다(깨어난 뒤). seen은 지금으로 둔다: 살아 있는 방은 1분 안에 다시 알린다 */
  load(entries) {
    const t = this.now();
    for (const raw of entries || []) {
      const e = cleanEntry(raw);
      if (e && this.rooms.size < this.limits.maxRooms) this.rooms.set(e.hub, { ...e, seen: t });
    }
  }

  /**
   * 방 하나의 소식. → { entry, changed } 또는 null(모양이 틀림·목록이 가득 참)
   * changed = 저장할 값(seen 말고)이 바뀌었다(Durable Object는 이때만 저장소에 쓴다)
   */
  report(raw) {
    const e = cleanEntry(raw);
    if (!e) return null;
    const old = this.rooms.get(e.hub);
    if (!old && this.rooms.size >= this.limits.maxRooms) { this.prune(); if (this.rooms.size >= this.limits.maxRooms) return null; }
    const entry = { ...e, seen: this.now() };
    this.rooms.set(e.hub, entry);
    return { entry, changed: !sameEntry(old, entry) };
  }

  /** 방이 비었다. → 지웠으면 true */
  remove(hub) {
    return this.rooms.delete(String(hub));
  }

  /** 오래 소식이 없는 방을 뺀다. → 뺀 허브 이름들 */
  prune() {
    const t = this.now();
    const gone = [];
    for (const [hub, e] of this.rooms) if (t - e.seen > this.limits.staleMs) { this.rooms.delete(hub); gone.push(hub); }
    return gone;
  }

  /** 지금 열린 방(오래된 방은 먼저 뺀다). 오래 열린 방이 위 */
  list() {
    this.prune();
    return [...this.rooms.values()].map((e) => ({ ...e, meta: e.meta ? { ...e.meta } : null })).sort((a, b) => (a.since - b.since) || (a.hub < b.hub ? -1 : 1));
  }
}
