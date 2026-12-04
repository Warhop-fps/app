/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 서버 연결(DOM에 닿지 않는다). Supabase Auth(이메일·비밀번호 + 인증 앱 TOTP 필수)와 관리자 RPC(fps_admin_*),
 *          API Worker의 공지 서명(POST /admin/notice)을 supabase-js 없이 fetch로 부른다. 처음 만든 곳은 받은편지함(feature/feedback-inbox)의 클라이언트다.
 *          토큰은 메모리와 sessionStorage(이 탭)에만 둔다. 모든 메서드는 예외 없이 { ok:true, … } 또는 { ok:false, reason, message }를 돌려준다.
 */
import { MESSAGES, messageOf } from './model.js';

export const API = Object.freeze({
  STORAGE_KEY: 'warhop.admin.session.v1',
  TIMEOUT_MS: 12000,
  REFRESH_SKEW_MS: 60000,
  ISSUER: 'Warhop 운영 콘솔',
  // 아이디 로그인: '@'가 없는 값은 이 주소를 붙여 Supabase 이메일로 쓴다(메일은 가지 않는다. 계정은 Auto Confirm으로 만든다)
  ID_DOMAIN: 'id.minkyulabs.com'
});

const fail = (reason, extra = {}) => ({ ok: false, reason, message: messageOf(reason), ...extra });
const isText = (v, max = 4096) => typeof v === 'string' && v.length > 0 && v.length <= max;

/** 설정(js/config.js의 window.SKALA_CONFIG) → { url, key, apiUrl, relayUrl, noticeKey, gameUrl, enabled }. gameUrl = 관전 탭이 열 게임 주소(빌드가 site.url에 넣는다) */
export function consoleConfig(cfg) {
  const c = cfg || globalThis.SKALA_CONFIG || {};
  const s = c.supabase || {};
  const clean = (v) => String(v || '').trim().replace(/\/+$/, '');
  const url = clean(s.url);
  const key = String(s.anonKey || '').trim();
  return {
    url, key,
    apiUrl: clean(c.api && c.api.url),
    relayUrl: c.transport === 'relay' ? clean(c.relay && c.relay.url) : '',
    noticeKey: String((c.notice && c.notice.key) || '').trim(),
    gameUrl: /^https?:\/\//.test(String((c.site && c.site.url) || '')) ? String(c.site.url).trim() : '',
    enabled: !!(url && key)
  };
}

const b64urlToText = (s) => {
  const std = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
};

/** JWT 가운데 덩어리. 서명은 보지 않는다(화면 표시용: aal, 만료). 틀리면 null */
export function decodeJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const p = JSON.parse(b64urlToText(parts[1]));
    return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  } catch (_) {
    return null;
  }
}

function totpFactors(user) {
  const list = user && Array.isArray(user.factors) ? user.factors : [];
  return list
    .filter((f) => f && typeof f === 'object' && f.factor_type === 'totp' && isText(f.id, 64))
    .map((f) => ({ id: f.id, status: f.status === 'verified' ? 'verified' : 'unverified' }));
}

/** 토큰 응답 → 세션. 쓸 수 없으면 null. 만료는 expires_in(초)을 내 시계에 더한다 */
export function sessionFromAuthBody(body, now, prev = null) {
  if (!body || typeof body !== 'object' || !isText(body.access_token, 8192) || !isText(body.refresh_token, 1024)) return null;
  const payload = decodeJwtPayload(body.access_token) || {};
  const user = body.user && typeof body.user === 'object' ? body.user : {};
  const id = isText(user.id, 64) ? user.id : isText(payload.sub, 64) ? payload.sub : '';
  if (!id) return null;
  let expiresAt = Number(body.expires_in) > 0 ? now + Number(body.expires_in) * 1000 : Number(payload.exp) > 0 ? Number(payload.exp) * 1000 : 0;
  if (!(expiresAt > now)) expiresAt = now + 5 * 60 * 1000;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt,
    user: { id, email: isText(user.email, 320) ? user.email : prev && prev.user.id === id ? prev.user.email : isText(payload.email, 320) ? payload.email : '' },
    aal: payload.aal === 'aal2' ? 'aal2' : 'aal1',
    factors: Array.isArray(user.factors) ? totpFactors(user) : prev ? prev.factors : []
  };
}

/**
 * 로그인 다음 단계: 'verify'(등록된 인증 앱 코드 넣기) | 'enroll'(인증 앱 처음 등록) | 'ready'(aal2, 또는 서버가 2단계 인증을 끔) | 'none'(로그인 안 함)
 * mfaOff: 서버 스위치(fps_admin_mfa_required, 마이그레이션 0011)가 꺼져 있으면 참. 그때는 비밀번호 로그인(aal1)만으로 들어간다
 */
export function nextStep(session, mfaOff = false) {
  if (!session) return 'none';
  if (session.aal === 'aal2' || mfaOff) return 'ready';
  return session.factors.some((f) => f.status === 'verified') ? 'verify' : 'enroll';
}

function storedSession(text) {
  try {
    const s = JSON.parse(text);
    if (!s || s.v !== 1 || !isText(s.accessToken, 8192) || !isText(s.refreshToken, 1024) || !Number.isFinite(s.expiresAt)) return null;
    if (!s.user || !isText(s.user.id, 64)) return null;
    return {
      accessToken: s.accessToken, refreshToken: s.refreshToken, expiresAt: s.expiresAt,
      user: { id: s.user.id, email: typeof s.user.email === 'string' ? s.user.email : '' },
      aal: s.aal === 'aal2' ? 'aal2' : 'aal1',
      factors: Array.isArray(s.factors) ? s.factors.filter((f) => f && isText(f.id, 64)).map((f) => ({ id: f.id, status: f.status === 'verified' ? 'verified' : 'unverified' })) : []
    };
  } catch (_) {
    return null;
  }
}

/** 로그인 칸의 값 → Supabase 이메일. '1000Pro' → '1000pro@id.minkyulabs.com', 이메일은 그대로(소문자). 아이디 모양이 아니면 그대로 둔다 */
export function loginEmail(input) {
  const v = String(input ?? '').trim().toLowerCase();
  if (!v || v.includes('@')) return v;
  return /^[a-z0-9][a-z0-9._-]{1,31}$/.test(v) ? `${v}@${API.ID_DOMAIN}` : v;
}

/** Supabase Auth 오류 → 이유. 로그인 실패는 이유를 나누지 않는다(credentials 하나) */
export function authFailure(res) {
  const j = res && res.json && typeof res.json === 'object' ? res.json : {};
  const code = String(j.error_code || j.error || '');
  const status = res ? res.status : 0;
  if (status === 429 || /rate_limit/.test(code)) return 'rate';
  if (/^mfa_/.test(code) && code !== 'mfa_factor_name_conflict') return 'mfaCode';
  if (/^(refresh_token_|session_)/.test(code) || code === 'bad_jwt') return 'expired';
  if (status >= 500) return 'server';
  if (status === 401 && code !== 'invalid_credentials') return 'expired';
  return 'credentials';
}

/** PostgREST 오류 → 이유 */
export function restFailure(res) {
  const j = res && res.json && typeof res.json === 'object' ? res.json : {};
  const code = String(j.code || '');
  const status = res ? res.status : 0;
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303') return 'expired';
  if (status === 403 || code === '42501') return 'denied';
  if (status === 404 || code === 'PGRST202' || code === 'PGRST205' || code === '42883') return 'missing';
  if (status === 400) return 'invalid';
  if (status === 429) return 'rate';
  return status >= 500 ? 'server' : 'unknown';
}

/** RPC가 돌려준 { ok:false, error } → 이유 */
export function rpcError(code) {
  if (code === 'NOT_FOUND') return 'notFound';
  if (code === 'REPLY_TOO_LONG') return 'replyLong';
  return 'invalid';
}

/** Worker /admin/spectate 오류 → 이유(공지와 같고, 서명 열쇠·기록 실패는 관전 문구로) */
export function spectateFailure(status, error) {
  if (error === 'NOT_CONFIGURED') return 'spectateOff';
  if (error === 'DB_UNAVAILABLE') return 'spectateDb';
  return workerFailure(status, error);
}

/** Worker /admin/notice 오류 → 이유 */
export function workerFailure(status, error) {
  if (error === 'EXPIRED' || error === 'NO_TOKEN' || status === 401) return 'expired';
  if (error === 'FORBIDDEN' || error === 'AAL2_REQUIRED' || error === 'ORIGIN') return 'denied';
  if (error === 'NOT_CONFIGURED') return 'noticeOff';
  if (error === 'BAD_REQUEST') return 'invalid';
  return status >= 500 || error === 'DB_UNAVAILABLE' ? 'server' : 'unknown';
}

/**
 * @param {{ fetch?, config?, storage?, now?:()=>number, timeoutMs? }} [opts]
 */
export function createConsoleApi({ fetch: fetchImpl, config, storage, now = Date.now, timeoutMs = API.TIMEOUT_MS } = {}) {
  const cfg = consoleConfig(config);
  const send = fetchImpl || ((...a) => globalThis.fetch(...a));
  let session = null;
  let roomsTicket = null;   // 방 목록 표 { ticket, exp }(listRooms)
  let mfaOff = false;       // 서버가 2단계 인증을 껐는가(로그인·되살리기 때 묻는다). 모르면 거짓(인증 앱을 요구한다)
  let refreshing = null;
  const listeners = new Set();

  function store() {
    if (storage) return storage;
    try { return globalThis.sessionStorage || null; } catch (_) { return null; }
  }
  function persist() {
    try {
      const s = store();
      if (!s) return;
      if (!session) s.removeItem(API.STORAGE_KEY);
      else s.setItem(API.STORAGE_KEY, JSON.stringify({ v: 1, ...session }));
    } catch (_) { /* 저장소가 막혀 있어도 메모리로 계속한다 */ }
  }
  function setSession(next) {
    const lost = !!session && !next;
    if (!next) mfaOff = false;
    session = next;
    persist();
    if (lost) for (const fn of listeners) { try { fn(); } catch (_) { /* 듣는 쪽 오류는 무시 */ } }
  }

  async function raw(method, fullUrl, headers, body) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => { if (controller) controller.abort(); resolve({ network: true }); }, timeoutMs); });
    const call = (async () => {
      try {
        const res = await send(fullUrl, {
          method,
          headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller ? controller.signal : undefined,
          credentials: 'omit',
          referrerPolicy: 'no-referrer'
        });
        let json = null;
        try { const t = await res.text(); json = t ? JSON.parse(t) : null; } catch (_) { json = null; }
        return { status: res.status, ok: !!res.ok, json };
      } catch (_) {
        return { network: true };
      }
    })();
    try { return await Promise.race([call, timeout]); } finally { clearTimeout(timer); }
  }

  const anonHeaders = () => ({ apikey: cfg.key });

  async function refresh() {
    if (!session) return fail('expired');
    if (refreshing) return refreshing;
    const mine = session;
    refreshing = (async () => {
      const res = await raw('POST', `${cfg.url}/auth/v1/token?grant_type=refresh_token`, anonHeaders(), { refresh_token: mine.refreshToken });
      if (res.network) return fail('network');
      const next = res.ok ? sessionFromAuthBody(res.json, now(), mine) : null;
      if (!next) { setSession(null); return fail('expired'); }
      setSession(next);
      return { ok: true };
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  /** 곧 끝나는 토큰이면 먼저 새로 받는다 */
  async function fresh() {
    if (!cfg.enabled) return fail('config');
    if (!session) return fail('expired');
    if (session.expiresAt - now() < API.REFRESH_SKEW_MS) {
      const r = await refresh();
      if (!r.ok) return r;
    }
    return { ok: true };
  }

  async function asUser(method, path, { body, retry = true } = {}) {
    const f = await fresh();
    if (!f.ok) return f;
    const res = await raw(method, `${cfg.url}${path}`, { apikey: cfg.key, Authorization: `Bearer ${session.accessToken}` }, body);
    if (res.network) return fail('network');
    if (res.status === 401 && retry) {
      const r = await refresh();
      return r.ok ? asUser(method, path, { body, retry: false }) : r;
    }
    return res;
  }

  const isFail = (r) => !!r && r.ok === false && typeof r.reason === 'string';

  /** 데이터를 불러도 되는 로그인인가: aal2, 또는 서버가 2단계 인증을 끔(서버도 같은 규칙으로 다시 확인한다) */
  const canUse = () => !!session && (session.aal === 'aal2' || mfaOff);

  /** 서버에 2단계 인증 스위치를 묻는다. 함수가 없거나(0011 전) 실패하면 켜진 것으로 본다 */
  async function loadMfaPolicy() {
    mfaOff = false;
    if (!session || session.aal === 'aal2') return;
    const res = await asUser('POST', '/rest/v1/rpc/fps_admin_mfa_required', { body: {} });
    mfaOff = !isFail(res) && !!res.ok && res.json === false;
  }

  async function challengeAndVerify(factorId, code) {
    const digits = String(code ?? '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(digits)) return fail('mfaFormat');
    const id = encodeURIComponent(factorId);
    const ch = await asUser('POST', `/auth/v1/factors/${id}/challenge`, { body: {} });
    if (isFail(ch)) return ch;
    if (!ch.ok || !ch.json || !isText(ch.json.id, 64)) return fail(authFailure(ch));
    const v = await asUser('POST', `/auth/v1/factors/${id}/verify`, { body: { challenge_id: ch.json.id, code: digits } });
    if (isFail(v)) return v;
    if (!v.ok) { const r = authFailure(v); return fail(r === 'credentials' ? 'mfaCode' : r); }
    const next = sessionFromAuthBody(v.json, now(), session);
    if (!next) return fail('unknown');
    setSession(next);
    return { ok: true, aal: next.aal };
  }

  return {
    config: cfg,
    enabled: cfg.enabled,
    /** 세션이 사라질 때(만료·로그아웃) 부른다 */
    onSignedOut(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** 지금 세션의 겉모습(토큰은 내보내지 않는다) */
    state() {
      return session
        ? { signedIn: true, email: session.user.email, userId: session.user.id, aal: session.aal, mfaOff, step: nextStep(session, mfaOff), expiresAt: session.expiresAt }
        : { signedIn: false, email: '', userId: '', aal: null, mfaOff: false, step: 'none', expiresAt: 0 };
    },

    async restore() {
      if (!cfg.enabled) return fail('config');
      let saved = null;
      try { const s = store(); saved = s ? s.getItem(API.STORAGE_KEY) : null; } catch (_) { saved = null; }
      const s = saved ? storedSession(saved) : null;
      if (!s) { if (saved) setSession(null); return { ok: true, restored: false }; }
      session = s;
      if (session.expiresAt - now() < API.REFRESH_SKEW_MS) {
        const r = await refresh();
        if (!r.ok) return r.reason === 'network' ? r : { ok: true, restored: false };
      }
      await loadMfaPolicy();
      if (!session) return { ok: true, restored: false };
      return { ok: true, restored: true, step: nextStep(session, mfaOff) };
    },

    async signIn(email, password) {
      if (!cfg.enabled) return fail('config');
      const e = loginEmail(email);
      const p = String(password ?? '');
      if (!e || !p) return fail('fields');
      const res = await raw('POST', `${cfg.url}/auth/v1/token?grant_type=password`, anonHeaders(), { email: e, password: p });
      if (res.network) return fail('network');
      if (!res.ok) { const r = authFailure(res); return fail(r === 'expired' || r === 'mfaCode' ? 'credentials' : r); }
      const next = sessionFromAuthBody(res.json, now());
      if (!next) return fail('unknown');
      setSession(next);
      await loadMfaPolicy();
      if (!session) return fail('expired');
      return { ok: true, step: nextStep(session, mfaOff) };
    },

    async verifyTotp(code) {
      const f = session && session.factors.find((x) => x.status === 'verified');
      if (!f) return fail('mfaCode');
      return challengeAndVerify(f.id, code);
    },

    /** 인증 앱 등록 시작. 끝내지 못한 옛 등록은 먼저 지운다. → { ok, factorId, secret, uri, qrSvg } */
    async mfaEnroll() {
      if (!session) return fail('expired');
      for (const f of session.factors.filter((x) => x.status !== 'verified')) {
        const d = await asUser('DELETE', `/auth/v1/factors/${encodeURIComponent(f.id)}`);
        if (!isFail(d) && d.ok) setSession({ ...session, factors: session.factors.filter((x) => x.id !== f.id) });
      }
      const friendly = `console-${new Date(now()).toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
      const res = await asUser('POST', '/auth/v1/factors', { body: { factor_type: 'totp', friendly_name: friendly, issuer: API.ISSUER } });
      if (isFail(res)) return res;
      if (!res.ok) return fail(authFailure(res) === 'credentials' ? 'unknown' : authFailure(res));
      const j = res.json || {};
      const t = j.totp || {};
      if (!isText(j.id, 64) || !isText(t.secret, 256)) return fail('unknown');
      setSession({ ...session, factors: [...session.factors, { id: j.id, status: 'unverified' }] });
      const svg = typeof t.qr_code === 'string' && /^\s*<svg[\s>]/.test(t.qr_code) && t.qr_code.length <= 200000 ? t.qr_code.trim() : '';
      return { ok: true, factorId: j.id, secret: t.secret, uri: typeof t.uri === 'string' && t.uri.startsWith('otpauth://') ? t.uri : '', qrSvg: svg };
    },

    async mfaConfirm(factorId, code) {
      if (!isText(factorId, 64)) return fail('mfaCode');
      const r = await challengeAndVerify(factorId, code);
      if (r.ok && session) setSession({ ...session, factors: session.factors.map((f) => (f.id === factorId ? { ...f, status: 'verified' } : f)) });
      return r;
    },

    /** 이 탭의 로그인만 끝낸다. 서버가 실패해도 이 탭의 토큰은 지운다 */
    async signOut() {
      const had = session;
      roomsTicket = null;
      setSession(null);
      if (had && cfg.enabled) await raw('POST', `${cfg.url}/auth/v1/logout?scope=local`, { apikey: cfg.key, Authorization: `Bearer ${had.accessToken}` }, undefined);
      return { ok: true };
    },

    /** 관리자 RPC. aal2가 아니면(서버가 2단계 인증을 끈 때는 빼고) 부르지 않는다(서버도 거절한다). → { ok:true, data } | 실패 */
    async rpc(fn, args = {}) {
      if (!/^fps_admin_[a-z_]+$/.test(fn)) return fail('invalid');
      if (!session) return fail('expired');
      if (!canUse()) return fail('denied');
      const res = await asUser('POST', `/rest/v1/rpc/${fn}`, { body: args });
      if (isFail(res)) return res;
      if (!res.ok) return fail(restFailure(res));
      const data = res.json;
      if (data && typeof data === 'object' && data.ok === false) return fail(rpcError(data.error), { code: String(data.error || '') });
      return { ok: true, data };
    },

    /** API Worker에 공지 서명을 부탁한다. → { ok:true, line } | 실패 */
    async signNotice({ kind, text, ttl, id }) {
      if (!cfg.apiUrl) return fail('noticeOff');
      if (!canUse()) return fail('denied');
      const f = await fresh();
      if (!f.ok) return f;
      const res = await raw('POST', `${cfg.apiUrl}/admin/notice`, {}, { accessToken: session.accessToken, kind, text, ttl, id });
      if (res.network) return fail('network');
      const j = res.json || {};
      if (!res.ok || j.ok !== true || !j.line || typeof j.line !== 'object') return fail(workerFailure(res.status, j.error));
      return { ok: true, line: j.line };
    },

    /**
     * API Worker에 몰래 관전 표를 받는다(관리 기록에 남는다). hub가 없으면 방 목록 표, 있으면 그 방의 관전 표.
     * → { ok:true, ticket, exp } | 실패
     */
    async spectateTicket(hub = null) {
      if (!cfg.apiUrl || !cfg.relayUrl) return fail('spectateOff');
      if (!canUse()) return fail('denied');
      const f = await fresh();
      if (!f.ok) return f;
      const res = await raw('POST', `${cfg.apiUrl}/admin/spectate`, {}, hub ? { accessToken: session.accessToken, hub } : { accessToken: session.accessToken });
      if (res.network) return fail('network');
      const j = res.json || {};
      if (!res.ok || j.ok !== true || typeof j.ticket !== 'string') return fail(spectateFailure(res.status, j.error));
      return { ok: true, ticket: j.ticket, exp: Number(j.exp) || now() + 5 * 60 * 1000 };
    },

    /**
     * API Worker에 운영자 표(범위 op, 방 하나, 10분)를 받는다(관리 기록 op.enter). 오류 문구는 관전 표와 같고,
     * 기록을 못 남긴 경우(DB_UNAVAILABLE)만 마이그레이션 0012 안내로 바꾼다. → { ok:true, ticket, exp } | 실패
     */
    async opTicket(hub) {
      if (!cfg.apiUrl || !cfg.relayUrl) return fail('spectateOff');
      if (typeof hub !== 'string' || !hub) return fail('invalid');
      if (!canUse()) return fail('denied');
      const f = await fresh();
      if (!f.ok) return f;
      const res = await raw('POST', `${cfg.apiUrl}/admin/spectate`, {}, { accessToken: session.accessToken, hub, op: true });
      if (res.network) return fail('network');
      const j = res.json || {};
      if (!res.ok || j.ok !== true || typeof j.ticket !== 'string') {
        const reason = spectateFailure(res.status, j.error);
        return fail(reason === 'spectateDb' ? 'opDb' : reason);
      }
      return { ok: true, ticket: j.ticket, exp: Number(j.exp) || now() + 5 * 60 * 1000 };
    },

    /** 중계 서버의 지금 열린 방. 방 목록 표는 끝나기 1분 전까지 다시 쓴다(새로고침마다 기록이 쌓이지 않게). → { ok:true, rooms, now } | 실패 */
    async listRooms() {
      if (!cfg.relayUrl) return fail('spectateOff');
      if (!roomsTicket || roomsTicket.exp - 60000 <= now()) {
        const t = await this.spectateTicket(null);
        if (!t.ok) return t;
        roomsTicket = t;
      }
      const res = await raw('GET', `${cfg.relayUrl}/admin/rooms`, { Authorization: `Bearer ${roomsTicket.ticket}` }, undefined);
      if (res.network) return fail('network');
      const j = res.json || {};
      // 중계 서버의 403은 로그인 문제가 아니다(공개 열쇠가 짝이 아님·콘솔 주소가 허용 목록에 없음·시계 차이). 로그아웃시키지 않는다
      if (res.status === 403) { roomsTicket = null; return fail('spectateRelay'); }
      if (res.status === 503) return fail('spectateOff');
      if (!res.ok || j.ok !== true || !Array.isArray(j.rooms)) return fail(res.status >= 500 ? 'server' : 'unknown');
      return { ok: true, rooms: j.rooms, now: Number(j.now) || now() };
    }
  };
}

export { MESSAGES };
