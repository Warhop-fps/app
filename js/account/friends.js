/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 친구 목록(docs/SOCIAL_PLAN.md 5절 S2)의 계정 쪽. 친구 코드 모양 맞추기, 서버 목록 거르기, 최근 접속 글자, 요청, 수락, 거절, 삭제, 차단 RPC 부르기.
 *          서버 함수는 supabase/migrations/0009_friends.sql(fps_friend_*). 어떤 실패도 예외를 던지지 않고 { ok:false, reason, message }로 돌려준다.
 *          서버가 친구 함수를 아직 모르면(0009 실행 전이라 404) 상태가 'closed'다. account/index.js가 만들어 account.friends로 내보낸다.
 */
/**
 * account.friends
 *   .state            { status, busy, netError, code, friends, incoming, outgoing, blocked } 읽기 전용(얼린 값)
 *                     status: 'off'(서버 설정 없음) | 'closed'(서버가 친구 함수를 모름) | 'noname'(닉네임이 서버에 없음)
 *                             | 'idle'(아직 안 읽음) | 'loading' | 'ready' | 'error'(네트워크, 받은 목록 없음)
 *                     friends [{ code, name, avatar, seenMin }], incoming, outgoing [{ code, name, avatar }], blocked [{ code, name }]
 *   .incomingCount    받은 요청 수(메뉴 프로필의 점)
 *   .refresh({ force?, maxAgeMs? })   목록을 다시 읽는다. maxAgeMs 안에 읽었으면 묻지 않는다(기본 LIST_MIN_MS)
 *   .request(code)    친구 코드로 요청. 결과 { ok, status?, reason?, message }
 *   .respond(code, accept) / .remove(code) / .block(code)   code = 목록이 준 상대의 친구 코드
 * 계정이 바뀌면(로그인, 로그아웃으로 기기 토큰이 바뀜) 받은 목록을 버리고 처음부터 읽는다.
 */
import { t } from '../core/i18n.js';

/** 친구 코드 글자: 헷갈리는 0, O, 1, I, L을 뺀 31자. 0009_friends.sql의 fps_friend_new_code와 같다 */
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const FRIEND_CODE_RE = /^WH-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{2}$/;
/** 서버 한도(0009_friends.sql과 같다): 친구 100명, 받은 요청 대기 50개, 보낸 요청 대기 50개, 차단 200명 */
export const FRIEND_LIMITS = Object.freeze({ friends: 100, incoming: 50, outgoing: 50, blocked: 200 });
/** 목록을 다시 읽는 최소 간격(탭을 열 때마다 묻지 않게) */
export const LIST_MIN_MS = 15000;
/** 메뉴가 받은 요청 점을 위해 다시 읽는 간격 */
export const LIST_POLL_MS = 5 * 60 * 1000;
/** 최근 접속 뭉갠 값의 상한(30일). 서버 fps_friend_seen_min과 같다 */
export const SEEN_CAP_MIN = 43200;

const DEFAULT_AVATAR = 'av_trooper';
const AVATAR_RE = /^av_[a-z0-9_]{1,24}$/;
const NAME_MAX = 24;
const CODE_ALPHABET_RE = /^[2-9A-HJKMNP-Z]{6}$/;

/**
 * 사람이 친 코드 → 'WH-XXXX-XX' 또는 null. 앞 40자에서 영문, 숫자만 남기고 대문자로 바꾼다. 앞의 WH는 있어도 없어도 된다.
 * 서버 fps_friend_norm_code와 같은 순서다(tests/friends.test.mjs가 대조한다)
 */
export function normalizeFriendCode(input) {
  const head = Array.from(String(input == null ? '' : input)).slice(0, 40).join('');
  const raw = head.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const c = raw.length === 8 && raw.startsWith('WH') ? raw.slice(2) : raw;
  return CODE_ALPHABET_RE.test(c) ? `WH-${c.slice(0, 4)}-${c.slice(4)}` : null;
}

/** 이름 칸: 문자열만, 제어 글자를 빼고 앞뒤 공백을 자른다. 비면 null */
function cleanName(v) {
  if (typeof v !== 'string') return null;
  const s = Array.from(v.replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, NAME_MAX).join('');
  return s || null;
}

const seenOf = (v) => (Number.isInteger(v) && v >= 0 ? Math.min(v, SEEN_CAP_MIN) : null);

/** 서버 목록의 한 줄(믿을 수 없는 값) → 화면에 쓸 줄. 코드나 이름이 틀리면 null(버린다) */
function readEntry(e, kind) {
  if (!e || typeof e !== 'object') return null;
  const code = typeof e.code === 'string' && FRIEND_CODE_RE.test(e.code) ? e.code : null;
  const name = cleanName(e.name);
  if (!code || !name) return null;
  if (kind === 'blocked') return Object.freeze({ code, name });
  const avatar = typeof e.avatar === 'string' && AVATAR_RE.test(e.avatar) ? e.avatar : DEFAULT_AVATAR;
  return Object.freeze(kind === 'friends' ? { code, name, avatar, seenMin: seenOf(e.seenMin) } : { code, name, avatar });
}

function readList(v, kind, max) {
  const out = [];
  const seen = new Set();
  for (const e of Array.isArray(v) ? v : []) {
    const row = readEntry(e, kind);
    if (!row || seen.has(row.code)) continue;
    seen.add(row.code);
    out.push(row);
    if (out.length >= max) break;
  }
  return Object.freeze(out);
}

export const EMPTY_LIST = Object.freeze({
  code: null, friends: Object.freeze([]), incoming: Object.freeze([]), outgoing: Object.freeze([]), blocked: Object.freeze([])
});

/** fps_friend_list 답 → { code, friends, incoming, outgoing, blocked }. 모르는 칸은 버리고 한도만큼만 남긴다 */
export function normalizeFriendList(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return Object.freeze({
    code: typeof r.code === 'string' && FRIEND_CODE_RE.test(r.code) ? r.code : null,
    friends: readList(r.friends, 'friends', FRIEND_LIMITS.friends),
    incoming: readList(r.incoming, 'incoming', FRIEND_LIMITS.incoming),
    outgoing: readList(r.outgoing, 'outgoing', FRIEND_LIMITS.outgoing),
    blocked: readList(r.blocked, 'blocked', FRIEND_LIMITS.blocked)
  });
}

/** 최근 접속(지난 분, 뭉갠 값) → 화면 글자. null이면 '기록 없음' */
export function seenText(min) {
  const m = seenOf(min);
  if (m === null) return t('friends.seenNever');
  if (m < 5) return t('friends.seenNow');
  if (m < 60) return t('friends.seenMin', { n: Math.floor(m / 5) * 5 });
  if (m < 1440) return t('friends.seenHour', { n: Math.floor(m / 60) });
  if (m >= SEEN_CAP_MIN) return t('friends.seenLong');
  return t('friends.seenDay', { n: Math.floor(m / 1440) });
}

/** 서버 오류 코드 → 화면에 알릴 이유(friends.err.<이유>). 여기 없는 실패는 network */
export const FRIEND_ERRORS = Object.freeze({
  TOKEN_INVALID: 'nickname', NOT_FOUND: 'nickname', CODE_INVALID: 'code', CODE_NOT_FOUND: 'notFound', SELF: 'self',
  ALREADY_FRIENDS: 'already', ALREADY_REQUESTED: 'requested', BLOCKED: 'blocked', FRIENDS_FULL: 'full', TARGET_FULL: 'targetFull',
  OUTGOING_FULL: 'outgoingFull', BLOCK_FULL: 'blockFull', REQUEST_NOT_FOUND: 'gone', FRIEND_NOT_FOUND: 'gone', INVALID: 'invalid',
  RETRY: 'retry', RATE_LIMITED: 'rate'
});
const REASON_TEXT = Object.freeze({
  nickname: 'friends.err.nickname', code: 'friends.err.code', notFound: 'friends.err.notFound', self: 'friends.err.self',
  already: 'friends.err.already', requested: 'friends.err.requested', blocked: 'friends.err.blocked', full: 'friends.err.full',
  targetFull: 'friends.err.targetFull', outgoingFull: 'friends.err.outgoingFull', blockFull: 'friends.err.blockFull', gone: 'friends.err.gone',
  invalid: 'friends.err.invalid', retry: 'friends.err.retry', rate: 'friends.err.rate', closed: 'friends.err.closed', offline: 'friends.err.offline',
  busy: 'friends.err.busy', network: 'friends.err.network'
});

/** 실패 결과. message는 화면에 그대로 보여 줘도 된다 */
export function friendFail(reason) {
  const r = Object.prototype.hasOwnProperty.call(REASON_TEXT, reason) ? reason : 'network';
  return { ok: false, reason: r, message: t(REASON_TEXT[r]) };
}

/** RPC 답 → { ok:true, status } 또는 friendFail. 404(서버가 함수를 모름)는 closed */
export function friendResult(r) {
  if (r && r.ok === true) return { ok: true, status: typeof r.status === 'string' ? r.status : 'none' };
  if (r && r.status === 404) return friendFail('closed');
  const reason = r && typeof r.error === 'string' && Object.prototype.hasOwnProperty.call(FRIEND_ERRORS, r.error) ? FRIEND_ERRORS[r.error] : 'network';
  return friendFail(reason);
}

/** 성공 글자: 무엇을 했는가(kind)와 서버가 준 상태 */
function doneText(kind, status) {
  if (kind === 'request') return t(status === 'accepted' ? 'friends.done.accepted' : 'friends.done.requested');
  if (kind === 'respond') return t(status === 'accepted' ? 'friends.done.accepted' : 'friends.done.declined');
  if (kind === 'block') return t('friends.done.blocked');
  if (kind === 'unblock') return t('friends.done.unblocked');
  if (kind === 'cancel') return t('friends.done.canceled');
  return t('friends.done.removed');
}

/**
 * @param {{ remote: { enabled:boolean, call(fn, args, opts):Promise<object> }, token: () => string, registered: () => boolean,
 *           onChange?: () => void, now?: () => number }} o
 *   registered: 닉네임이 서버에 등록됐는가(등록 전에는 서버가 NOT_FOUND라 묻지 않는다). onChange는 상태가 바뀌면 다음 마이크로태스크에 한 번 부른다
 */
export function createFriends({ remote, token, registered, onChange = () => {}, now = () => Date.now() } = {}) {
  const enabled = !!(remote && remote.enabled);
  let status = enabled ? 'idle' : 'off';
  let data = EMPTY_LIST;
  let netError = false;
  let loadedAt = -Infinity;    // 마지막으로 답을 받은 때(목록이든 404든)
  let loading = null;
  let busy = '';
  let owner = null;            // 목록을 받은 기기 토큰
  let gen = 0;                 // 계정이 바뀐 횟수. 늦게 온 답을 버린다
  let notifyQueued = false;
  let disposed = false;

  function notify() {
    if (notifyQueued || disposed) return;
    notifyQueued = true;
    queueMicrotask(() => {
      notifyQueued = false;
      if (!disposed) {
        try { onChange(); } catch (err) { console.error('[friends] 알림 처리 실패', err); }
      }
    });
  }
  function setStatus(next) {
    if (next === status) return;
    status = next;
    notify();
  }

  /** 기기 토큰이 바뀌었으면(다른 계정) 받은 것을 모두 버린다 */
  function syncOwner() {
    const tk = typeof token === 'function' ? token() : null;
    if (tk === owner) return;
    owner = tk;
    gen += 1;
    data = EMPTY_LIST;
    netError = false;
    loadedAt = -Infinity;
    loading = null;
    busy = '';
    if (status !== 'off') status = 'idle';
  }

  const isRegistered = () => { try { return !!registered(); } catch (_) { return false; } };

  /** 목록을 다시 읽는다. → Promise<boolean> 목록을 받았으면 true */
  function refresh({ force = false, maxAgeMs = LIST_MIN_MS } = {}) {
    syncOwner();
    if (disposed || status === 'off') return Promise.resolve(false);
    if (!isRegistered()) {
      setStatus('noname');
      return Promise.resolve(false);
    }
    if (loading) return loading;
    const age = now() - loadedAt;
    if (!force) {
      // 0009를 실행하기 전의 서버(404)는 5분에 한 번만 다시 묻는다(그 사이 소유자가 실행했을 수 있다)
      if (status === 'closed' && age < LIST_POLL_MS) return Promise.resolve(false);
      // 최근에 답을 받았으면(목록, 네트워크 실패) 다시 묻지 않는다. 메뉴가 그릴 때마다 묻지 않게
      if (age < maxAgeMs) return Promise.resolve(status === 'ready');
    }
    const g = gen;
    // 'noname'에서 다시 물을 때는 상태를 그대로 둔다: 같은 답(NOT_FOUND)이 오면 바뀐 것이 없어 알림도, 다시 그리기도, 다시 묻기도 없다
    if (status !== 'ready' && status !== 'noname') setStatus('loading');
    loading = Promise.resolve(remote.call('fps_friend_list', { p_token: owner }, { quiet: true }))
      .catch(() => ({ ok: false, reason: 'network' }))
      .then((r) => {
        if (g !== gen || disposed) return false;
        loading = null;
        loadedAt = now();
        if (r && r.ok === true) {
          data = normalizeFriendList(r);
          netError = false;
          status = 'ready';
          notify();
          return true;
        }
        if (r && r.status === 404) {
          data = EMPTY_LIST;
          setStatus('closed');
          return false;
        }
        if (r && (r.error === 'NOT_FOUND' || r.error === 'TOKEN_INVALID')) {
          // 서버가 이 기기를 아직 모른다(닉네임 등록이 끝나기 전에 물었다). 쉬는 시간을 두지 않는다:
          // 등록이 끝나 화면을 다시 그릴 때 곧바로 다시 묻는다(같은 답이면 상태가 그대로라 알림이 없어 되풀이되지 않는다)
          data = EMPTY_LIST;
          loadedAt = -Infinity;
          setStatus('noname');
          return false;
        }
        netError = true;
        status = data === EMPTY_LIST ? 'error' : 'ready';
        notify();
        return false;
      });
    return loading;
  }

  /** 요청, 답, 삭제, 차단 한 가지. 끝나면 목록을 다시 읽는다 */
  async function act(kind, fn, args) {
    syncOwner();
    if (disposed || status === 'off') return friendFail('offline');
    if (status === 'closed') return friendFail('closed');
    if (!isRegistered()) return friendFail('nickname');
    if (busy) return friendFail('busy');
    const g = gen;
    busy = kind;
    notify();
    let r;
    try {
      r = await remote.call(fn, { p_token: owner, ...args }, { quiet: true });
    } catch (_) {
      r = { ok: false, reason: 'network' };
    }
    if (g !== gen || disposed) return friendFail('gone');
    busy = '';
    const out = friendResult(r);
    if (out.ok) out.message = doneText(kind, out.status);
    if (out.reason === 'closed') {
      data = EMPTY_LIST;
      status = 'closed';
      loadedAt = now();
    }
    notify();
    if (out.ok || out.reason === 'gone' || out.reason === 'already' || out.reason === 'requested') refresh({ force: true });
    return out;
  }

  /** 목록에 있는 상대 코드인가(답, 삭제, 차단은 목록이 준 코드만 받는다) */
  const inList = (code) => ['friends', 'incoming', 'outgoing', 'blocked'].some((k) => data[k].some((e) => e.code === code));

  function request(input) {
    const code = normalizeFriendCode(input);
    if (!code) return Promise.resolve(friendFail('code'));
    syncOwner();
    if (data.code && code === data.code) return Promise.resolve(friendFail('self'));
    return act('request', 'fps_friend_request', { p_code: code });
  }

  function listed(kind, input, fn, extra) {
    const code = normalizeFriendCode(input);
    syncOwner();
    if (!code || !inList(code)) return Promise.resolve(friendFail('gone'));
    return act(kind, fn, { p_id: code, ...extra });
  }

  const api = Object.freeze({
    get state() {
      syncOwner();
      return Object.freeze({
        status, busy, netError,
        code: data.code, friends: data.friends, incoming: data.incoming, outgoing: data.outgoing, blocked: data.blocked
      });
    },
    get incomingCount() {
      syncOwner();
      return status === 'ready' ? data.incoming.length : 0;
    },
    refresh,
    request,
    respond: (code, accept) => listed('respond', code, 'fps_friend_respond', { p_accept: accept === true }),
    /** 친구 삭제, 보낸 요청 취소(cancel), 차단 풀기(unblock)는 서버에서 같은 함수다. kind는 성공 글자만 바꾼다 */
    remove: (code, kind = 'remove') => listed(kind === 'cancel' || kind === 'unblock' ? kind : 'remove', code, 'fps_friend_remove'),
    block: (code) => listed('block', code, 'fps_friend_block')
  });

  return {
    api,
    dispose() { disposed = true; loading = null; }
  };
}
