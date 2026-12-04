/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔(admin/)이 부르는 관리자 주소. POST /admin/notice: 관리자의 Supabase 로그인 토큰을 확인하고 기록을 남긴 뒤,
 *          Worker secret NOTICE_PRIVATE_KEY로 전체 공지 줄을 서명해 돌려준다. 비밀 열쇠는 브라우저로 나가지 않는다.
 *          서명은 게임과 같은 파일(js/net/notice-sign.js)로 해서 지금 게임 화면이 그대로 받아들인다. 콘솔은 받은 줄을 중계 서버에 올린다.
 *          POST /admin/spectate: 같은 확인·기록 뒤 몰래 관전 표(js/net/spectate-ticket.js)를 같은 열쇠로 서명해 돌려준다(10분).
 */
/*
 * 확인 순서(앞에서 걸리면 서명하지 않는다)
 *   1) Origin: ADMIN_ORIGINS(운영 콘솔 주소)에 있어야 한다. Origin이 없는 요청(서버·curl)도 받지 않는다.
 *   2) NOTICE_PRIVATE_KEY, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY가 있어야 한다(없으면 503 NOT_CONFIGURED).
 *   3) 토큰 모양: JWT 세 덩어리, role=authenticated, aal=aal1 또는 aal2, exp가 지나지 않음. aal1(비밀번호만)을 받을지는 4)의 DB가 정한다
 *      (마이그레이션 0011의 2단계 인증 스위치. 켜져 있으면 aal1은 4)에서 403 FORBIDDEN).
 *      여기서는 서명을 보지 않는다(빠르게 걸러 낼 뿐이다). 진짜 확인은 4)에서 Supabase가 한다.
 *   4) 그 토큰 그대로 Supabase RPC fps_admin_audit_add를 부른다. Supabase가 토큰 서명·만료를 확인하고, 함수가 관리자 표와 aal2(스위치가 켜져 있을 때)를 확인한 뒤
 *      기록(fps_admin_audit)을 한 줄 넣는다. 통과하지 못하면 403. 이 Worker는 Supabase 비밀 키를 이 주소에 쓰지 않는다.
 *   5) 서명해 돌려준다. 시각(at)은 Worker 시계로 정한다.
 *
 * POST /admin/notice   요청 { accessToken, kind:'n'|'x', text?, ttl?, id? }
 *   kind 'n' 새 공지(text 필요, ttl 5~3600초), kind 'x' 내리기(id 필요)
 * 응답 { ok:true, line } | { ok:false, error }
 *   error: ORIGIN(403) NOT_CONFIGURED(503) NO_TOKEN(401) EXPIRED(401) AAL2_REQUIRED(403) FORBIDDEN(403) BAD_REQUEST(400) DB_UNAVAILABLE(502)
 * POST /admin/spectate 요청 { accessToken, hub?, op? }
 *   hub 없음 = 방 목록 표(scope 'rooms', 기록 'spectate.rooms'), hub = 그 방 관전 표(scope 'watch', 기록 'spectate.watch', 대상은 비밀 값을 지운 허브 이름)
 *   hub와 op: true = 그 방 운영자 표(scope 'op', 기록 'op.enter', 대상은 같다. docs/ADMIN_INGAME_PLAN.md 7.1). op: true인데 hub가 없으면 400
 * 응답 { ok:true, ticket, scope, exp(ms) } | { ok:false, error } (오류는 공지와 같다)
 */
import { NOTICE, NOTICE_ID_RE, cleanNoticeText, clampNoticeTtl, importNoticePrivateKey, noticeId, signNotice } from '../../../js/net/notice-sign.js';
import { SPECTATE_HUB_RE, maskSpectateHub, signSpectateTicket } from '../../../js/net/spectate-ticket.js';
import { json, originAllowed } from './http.js';

export const ADMIN_BODY_LIMIT = 16384;   // 액세스 토큰(최대 수 KB) + 공지 200자
const TOKEN_MAX = 8192;
const DB_TIMEOUT_MS = 8000;

/** Origin이 운영 콘솔 주소인가. 일반 originAllowed와 달리 Origin이 없으면 거절한다 */
export function adminOriginAllowed(origin, list) {
  return !!origin && !!String(list || '').trim() && originAllowed(origin, list);
}

function b64urlText(s) {
  const std = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

/**
 * 토큰 모양만 본다(서명은 Supabase가 확인한다). → { ok:true, claims } | { ok:false, error, status }
 * @param {string} token
 * @param {number} nowMs
 */
export function precheckToken(token, nowMs) {
  if (typeof token !== 'string' || !token || token.length > TOKEN_MAX) return { ok: false, error: 'NO_TOKEN', status: 401 };
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return { ok: false, error: 'NO_TOKEN', status: 401 };
  let claims;
  try { claims = JSON.parse(b64urlText(parts[1])); } catch (_) { return { ok: false, error: 'NO_TOKEN', status: 401 }; }
  if (!claims || typeof claims !== 'object' || claims.role !== 'authenticated' || typeof claims.sub !== 'string') return { ok: false, error: 'NO_TOKEN', status: 401 };
  if (!(Number(claims.exp) * 1000 > nowMs)) return { ok: false, error: 'EXPIRED', status: 401 };
  if (claims.aal !== 'aal2' && claims.aal !== 'aal1') return { ok: false, error: 'AAL2_REQUIRED', status: 403 };
  return { ok: true, claims };
}

/** 요청 본문 → 서명할 값 { kind, text, ttl, id } | null */
export function noticeRequest(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.kind === 'x') {
    if (typeof body.id !== 'string' || !NOTICE_ID_RE.test(body.id)) return null;
    return { kind: 'x', text: '', ttl: NOTICE.RETRACT_TTL, id: body.id };
  }
  if (body.kind !== 'n' || typeof body.text !== 'string' || body.text.length > NOTICE.MAX_TEXT * 4) return null;
  const text = cleanNoticeText(body.text);
  if (!text) return null;
  const ttl = Number(body.ttl);
  if (!Number.isFinite(ttl) || ttl < NOTICE.MIN_TTL || ttl > NOTICE.MAX_TTL) return null;
  return { kind: 'n', text, ttl: clampNoticeTtl(ttl), id: noticeId(10) };
}

/** Supabase RPC를 관리자의 토큰으로 부른다(공개 키 + 사용자 JWT). → { status, body } | { status:0 } */
async function rpcAsUser(env, fetchImpl, fn, args, token) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DB_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(args),
      signal: controller.signal
    });
    let body = null;
    try { body = await res.json(); } catch (_) { body = null; }
    return { status: res.status, body };
  } catch (_) {
    return { status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

let keyCache = { text: '', key: null };

async function privateKeyOf(env) {
  const text = String(env.NOTICE_PRIVATE_KEY || '').replace(/\s+/g, '');
  if (keyCache.key && keyCache.text === text) return keyCache.key;
  const key = await importNoticePrivateKey(text);
  keyCache = { text, key };
  return key;
}

/** 시험용: 열쇠 캐시를 비운다 */
export function resetAdminKeyCache() {
  keyCache = { text: '', key: null };
}

export function adminConfigured(env) {
  return !!(String(env.NOTICE_PRIVATE_KEY || '').trim() && String(env.SUPABASE_URL || '').trim() && String(env.SUPABASE_PUBLISHABLE_KEY || '').trim());
}

/**
 * 관리자 확인(Origin·설정·토큰 모양)과 기록 한 줄. 통과하면 { claims }, 아니면 { res }(돌려줄 응답).
 * makeAudit(body) → { action, target, detail } | null(요청 모양이 틀림 → BAD_REQUEST)
 */
async function adminAudit(body, ctx, origin, makeAudit, tag) {
  const { env } = ctx;
  if (!adminOriginAllowed(origin, env.ADMIN_ORIGINS)) return { res: json({ ok: false, error: 'ORIGIN' }, 403) };
  if (!adminConfigured(env)) return { res: json({ ok: false, error: 'NOT_CONFIGURED' }, 503) };
  if (!body) return { res: json({ ok: false, error: 'BAD_REQUEST' }, 400) };
  const pre = precheckToken(body.accessToken, ctx.now());
  if (!pre.ok) return { res: json({ ok: false, error: pre.error }, pre.status) };
  const audit = makeAudit(body);
  if (!audit) return { res: json({ ok: false, error: 'BAD_REQUEST' }, 400) };
  // 관리자 확인과 기록을 한 번에(관리자의 토큰 그대로). 기록이 남아야 서명한다
  const r = await rpcAsUser(env, ctx.fetch, 'fps_admin_audit_add', { p_action: audit.action, p_target: audit.target, p_detail: audit.detail }, body.accessToken);
  if (r.status === 401) return { res: json({ ok: false, error: 'EXPIRED' }, 401) };
  if (r.status === 403) return { res: json({ ok: false, error: 'FORBIDDEN' }, 403) };
  if (r.status !== 200 || !r.body || r.body.ok !== true) {
    ctx.log({ t: tag + '_db', status: r.status, error: r.body && typeof r.body.error === 'string' ? r.body.error.slice(0, 40) : null });
    return { res: json({ ok: false, error: 'DB_UNAVAILABLE' }, 502) };
  }
  return { claims: pre.claims, audit };
}

async function signingKey(ctx, tag) {
  try { return { key: await privateKeyOf(ctx.env) }; } catch (_) {
    ctx.log({ t: tag + '_key', message: 'NOTICE_PRIVATE_KEY를 읽을 수 없습니다' });
    return { res: json({ ok: false, error: 'NOT_CONFIGURED' }, 503) };
  }
}

/**
 * POST /admin/notice. body는 이미 읽은 JSON(크기 제한 ADMIN_BODY_LIMIT), origin은 요청의 Origin
 * @param {object|null} body
 * @param {{ env, fetch, now, log }} ctx
 */
export async function notice(body, ctx, origin) {
  let req = null;
  const gate = await adminAudit(body, ctx, origin, (b) => {
    req = noticeRequest(b);
    if (!req) return null;
    return {
      action: req.kind === 'x' ? 'notice.retract' : 'notice.send',
      target: `notice:${req.id}`,
      detail: req.kind === 'x' ? {} : { text: req.text, ttl: req.ttl }
    };
  }, 'admin_notice');
  if (gate.res) return gate.res;
  const k = await signingKey(ctx, 'admin_notice');
  if (k.res) return k.res;
  const line = await signNotice(k.key, { kind: req.kind, text: req.text, ttl: req.ttl, id: req.id, at: ctx.now() });
  ctx.log({ t: 'admin_notice', kind: req.kind, id: req.id, sub: gate.claims.sub.slice(0, 8) });
  return json({ ok: true, line });
}

/** 관전 요청 본문 → { scope, hub } | null. hub가 있으면 방 허브 이름이어야 한다. op: true면 운영자 표(hub 필수) */
export function spectateRequest(body) {
  if (!body || typeof body !== 'object') return null;
  const op = body.op === true;
  if (op) {
    if (typeof body.hub !== 'string' || !SPECTATE_HUB_RE.test(body.hub)) return null;
    return { scope: 'op', hub: body.hub };
  }
  if (body.hub === undefined || body.hub === null || body.hub === '') return { scope: 'rooms', hub: null };
  if (typeof body.hub !== 'string' || !SPECTATE_HUB_RE.test(body.hub)) return null;
  return { scope: 'watch', hub: body.hub };
}

/**
 * POST /admin/spectate. 방 목록 표, 방 하나의 관전 표 또는 운영자 표를 돌려준다. 비밀번호는 다루지 않는다:
 * 관전 표는 중계 서버가 이미 아는 방 허브 이름(목록에서 받은 값)에 묶인다
 */
export async function spectate(body, ctx, origin) {
  let req = null;
  const gate = await adminAudit(body, ctx, origin, (b) => {
    req = spectateRequest(b);
    if (!req) return null;
    if (req.scope === 'rooms') return { action: 'spectate.rooms', target: 'rooms', detail: {} };
    const masked = maskSpectateHub(req.hub);
    if (req.scope === 'op') return { action: 'op.enter', target: masked.slice(0, 120), detail: { locked: masked !== req.hub } };
    return { action: 'spectate.watch', target: masked.slice(0, 120), detail: { locked: masked !== req.hub } };
  }, 'admin_spectate');
  if (gate.res) return gate.res;
  const k = await signingKey(ctx, 'admin_spectate');
  if (k.res) return k.res;
  const t = await signSpectateTicket(k.key, { scope: req.scope, hub: req.hub || undefined, sub: gate.claims.sub, now: ctx.now() });
  ctx.log({ t: 'admin_spectate', scope: req.scope, hub: req.hub ? maskSpectateHub(req.hub) : null, sub: gate.claims.sub.slice(0, 8) });
  return json({ ok: true, ticket: t.ticket, scope: req.scope, exp: t.exp });
}
