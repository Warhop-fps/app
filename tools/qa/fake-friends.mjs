/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 가짜 Supabase(tools/qa/fake-supabase.mjs)의 친구 함수 흉내. supabase/migrations/0009_friends.sql의 fps_friend_*와 같은 답(모양, 오류 코드, 차단 숨김)을 준다.
 *          한도는 친구 수와 대기 수만 본다. 요청 속도 상한과 차단 수 상한, 권한은 tests/friends-sql.test.mjs와 데이터베이스 검사가 본다.
 *          사람은 가짜 서버의 players(기기 토큰 → 프로필)로 찾는다. 시나리오가 친구 요청을 보내는 쪽을 직접 움직일 때 call과 codeOf를 쓴다.
 */
import { FRIEND_LIMITS, normalizeFriendCode } from '../../js/account/friends.js';

/** 친구 함수 이름(가짜 서버가 친구를 끈 서버처럼 404를 줄 때 쓴다) */
export const FRIEND_FNS = Object.freeze(new Set([
  'fps_friend_code', 'fps_friend_request', 'fps_friend_respond', 'fps_friend_remove', 'fps_friend_block', 'fps_friend_list'
]));
const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const AVATAR_RE = /^av_[a-z0-9_]{1,24}$/;
/** 최근 접속을 다시 적는 간격(0009와 같은 5분) */
const SEEN_WRITE_MS = 5 * 60 * 1000;

const fail = (error) => ({ ok: false, error });

/** 최근 접속 → 지난 분(0009 fps_friend_seen_min과 같은 뭉갬). 적힌 적이 없으면 null */
export function seenMinOf(at, now = Date.now()) {
  if (!Number.isFinite(at)) return null;
  const m = Math.max(0, Math.floor((now - at) / 60000));
  if (m < 60) return Math.floor(m / 5) * 5;
  if (m < 1440) return Math.floor(m / 60) * 60;
  return Math.min(Math.floor(m / 1440) * 1440, 43200);
}

/**
 * @param {Map<string, object>} players 가짜 서버의 기기 토큰 → 프로필({ name, loadout, seenAt? }). seenAt은 친구 목록을 읽을 때 적는다
 * @param {{ random?: () => number, now?: () => number }} [o]
 */
export function createFakeFriends(players, { random = Math.random, now = () => Date.now() } = {}) {
  const codes = new Map();   // 토큰 → 친구 코드
  const rows = new Map();    // 'a|b'(정렬한 두 토큰) → { a, b, status, by, at }. 끝난 관계는 0009처럼 지우지 않고 status 'none', by null로 비운다
  let clock = 0;

  const pairKey = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`);
  function codeOf(token) {
    if (!players.has(token)) return null;
    let c = codes.get(token);
    while (!c) {
      let s = '';
      for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
      const cand = `WH-${s.slice(0, 4)}-${s.slice(4)}`;
      if (![...codes.values()].includes(cand)) { c = cand; codes.set(token, c); }
    }
    return c;
  }
  function tokenOfCode(input) {
    const code = normalizeFriendCode(input);
    if (!code) return null;
    for (const [tk, c] of codes) if (c === code) return tk;
    return null;
  }
  const other = (r, tk) => (r.a === tk ? r.b : r.a);
  const mine = (tk) => [...rows.values()].filter((r) => r.a === tk || r.b === tk);
  const friendCount = (tk) => mine(tk).filter((r) => r.status === 'accepted').length;
  const avatarOf = (p) => (p && p.loadout && typeof p.loadout.avatar === 'string' && AVATAR_RE.test(p.loadout.avatar) ? p.loadout.avatar : 'av_trooper');
  const nameKey = (p) => String((p && p.name) || '').toLowerCase();

  function list(tk) {
    // 부른 사람의 최근 접속을 5분에 한 번까지 적는다(0009 fps_friend_list와 같다)
    const self = players.get(tk);
    if (!Number.isFinite(self.seenAt) || now() - self.seenAt >= SEEN_WRITE_MS) self.seenAt = now();
    const entry = (r) => {
      const ot = other(r, tk);
      const p = players.get(ot);
      return p ? { r, p, code: codeOf(ot) } : null;
    };
    const all = mine(tk).map(entry).filter(Boolean);
    const newest = (x, y) => y.r.at - x.r.at || nameKey(x.p).localeCompare(nameKey(y.p));
    const friends = all.filter((x) => x.r.status === 'accepted')
      .map((x) => ({ ...x, seen: seenMinOf(x.p.seenAt, now()) }))
      .sort((x, y) => (x.seen === null) - (y.seen === null) || (x.seen ?? 0) - (y.seen ?? 0) || nameKey(x.p).localeCompare(nameKey(y.p)))
      .map((x) => ({ code: x.code, name: x.p.name, avatar: avatarOf(x.p), seenMin: x.seen }));
    const pending = (byMe) => all.filter((x) => x.r.status === 'pending' && (x.r.by === tk) === byMe).sort(newest)
      .map((x) => ({ code: x.code, name: x.p.name, avatar: avatarOf(x.p) }));
    const blocked = all.filter((x) => x.r.status === 'blocked' && (x.r.by === null || x.r.by === tk)).sort(newest)
      .map((x) => ({ code: x.code, name: x.p.name }));
    return { ok: true, code: codeOf(tk), friends, incoming: pending(false), outgoing: pending(true), blocked };
  }

  function request(tk, a) {
    if (!normalizeFriendCode(a.p_code)) return fail('CODE_INVALID');
    const them = tokenOfCode(a.p_code);
    if (!them) return fail('CODE_NOT_FOUND');
    if (them === tk) return fail('SELF');
    const key = pairKey(tk, them);
    const r = rows.get(key);
    if (r && r.status !== 'none') {
      // 상대가 나를 막았으면 코드가 없는 것처럼 답한다(차단을 알리지 않는다)
      if (r.status === 'blocked') return r.by === null || r.by === tk ? fail('BLOCKED') : fail('CODE_NOT_FOUND');
      if (r.status === 'accepted') return fail('ALREADY_FRIENDS');
      if (r.by === tk) return fail('ALREADY_REQUESTED');
      if (friendCount(tk) >= FRIEND_LIMITS.friends) return fail('FRIENDS_FULL');
      if (friendCount(them) >= FRIEND_LIMITS.friends) return fail('TARGET_FULL');
      r.status = 'accepted';
      r.at = ++clock;
      return { ok: true, status: 'accepted' };
    }
    if (friendCount(tk) >= FRIEND_LIMITS.friends) return fail('FRIENDS_FULL');
    if (mine(tk).filter((x) => x.status === 'pending' && x.by === tk).length >= FRIEND_LIMITS.outgoing) return fail('OUTGOING_FULL');
    if (friendCount(them) >= FRIEND_LIMITS.friends
      || mine(them).filter((x) => x.status === 'pending' && x.by !== them).length >= FRIEND_LIMITS.incoming) return fail('TARGET_FULL');
    codeOf(tk);
    rows.set(key, { a: tk < them ? tk : them, b: tk < them ? them : tk, status: 'pending', by: tk, at: ++clock });   // 빈 줄(none)이면 다시 쓴다
    return { ok: true, status: 'pending' };
  }
  /** 관계가 끝났다: 줄을 비운다(0009의 status = 'none', requested_by = null) */
  function empty(r) {
    r.status = 'none';
    r.by = null;
    r.at = ++clock;
  }

  function respond(tk, a) {
    if (typeof a.p_accept !== 'boolean') return fail('INVALID');
    const them = tokenOfCode(a.p_id);
    if (!them || them === tk) return fail('REQUEST_NOT_FOUND');
    const key = pairKey(tk, them);
    const r = rows.get(key);
    if (!r || r.status !== 'pending' || r.by !== them) return fail('REQUEST_NOT_FOUND');
    if (a.p_accept) {
      if (friendCount(tk) >= FRIEND_LIMITS.friends) return fail('FRIENDS_FULL');
      if (friendCount(them) >= FRIEND_LIMITS.friends) return fail('TARGET_FULL');
      r.status = 'accepted';
      r.at = ++clock;
      return { ok: true, status: 'accepted' };
    }
    empty(r);
    return { ok: true, status: 'none' };
  }

  function remove(tk, a) {
    const them = tokenOfCode(a.p_id);
    if (!them || them === tk) return fail('FRIEND_NOT_FOUND');
    const key = pairKey(tk, them);
    const r = rows.get(key);
    if (!r || r.status === 'none') return fail('FRIEND_NOT_FOUND');
    if (r.status === 'blocked') {
      if (r.by === null) { r.by = them; r.at = ++clock; return { ok: true, status: 'none' }; }   // 내 차단만 푼다. 상대의 차단은 남는다
      if (r.by !== tk) return fail('FRIEND_NOT_FOUND');
    }
    empty(r);
    return { ok: true, status: 'none' };
  }

  function block(tk, a) {
    if (!normalizeFriendCode(a.p_id)) return fail('CODE_INVALID');
    const them = tokenOfCode(a.p_id);
    if (!them) return fail('CODE_NOT_FOUND');
    if (them === tk) return fail('SELF');
    const key = pairKey(tk, them);
    const r = rows.get(key);
    // 이미 내가 막았거나 서로 막았으면 그대로. 새로 막는 것은 모두 한도를 센다(0009와 같은 순서)
    if (r && r.status === 'blocked' && (r.by === null || r.by === tk)) return { ok: true, status: 'blocked' };
    if (mine(tk).filter((x) => x.status === 'blocked' && (x.by === null || x.by === tk)).length >= FRIEND_LIMITS.blocked) return fail('BLOCK_FULL');
    if (r && r.status === 'blocked') { r.by = null; r.at = ++clock; return { ok: true, status: 'blocked' }; }   // 상대만 나를 막았다: 서로 차단
    if (r) { r.status = 'blocked'; r.by = tk; r.at = ++clock; return { ok: true, status: 'blocked' }; }
    rows.set(key, { a: tk < them ? tk : them, b: tk < them ? them : tk, status: 'blocked', by: tk, at: ++clock });
    return { ok: true, status: 'blocked' };
  }

  /** 친구 함수 하나를 부른다(브라우저가 부르는 것과 같은 인자) */
  function call(fn, a = {}) {
    const tk = typeof a.p_token === 'string' && players.has(a.p_token) ? a.p_token : null;
    if (!tk) return fail('NOT_FOUND');
    switch (fn) {
      case 'fps_friend_code': return { ok: true, code: codeOf(tk) };
      case 'fps_friend_list': return list(tk);
      case 'fps_friend_request': return request(tk, a);
      case 'fps_friend_respond': return respond(tk, a);
      case 'fps_friend_remove': return remove(tk, a);
      case 'fps_friend_block': return block(tk, a);
      default: return fail('UNKNOWN');
    }
  }

  return {
    handles: (fn) => FRIEND_FNS.has(fn),
    call,
    codeOf,
    /** 두 사람 사이 줄(없으면 null). 시나리오가 서버 상태를 본다 */
    rowOf: (x, y) => rows.get(pairKey(x, y)) || null,
    rows
  };
}
