/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영자 몰래 관전 표(공용). API Worker(server/api/src/admin.js)가 서명하고 중계 서버(server/relay)가 확인한다.
 *          공지와 같은 열쇠 한 쌍(NOTICE_PRIVATE_KEY, 공개 열쇠는 js/config.js notice.key)을 쓰지만 서명 대상 앞에 'warhop-spectate-v1:'을 붙여
 *          공지 서명을 관전 표로, 관전 표 서명을 공지로 쓸 수 없게 나눈다(공지 서명 대상은 '['로 시작하는 JSON 배열이다, notice-sign.js).
 *          notice-sign.js만 import 한다(브라우저·Node·Workers에서 그대로 돈다).
 */
/*
 * 표 = '<내용 base64url>.<서명 base64url>'
 *   내용 = JSON { v:1, s:'rooms'|'watch'|'op', h?:허브 이름(watch·op일 때), iat, exp(초), n:무작위, a:관리자 id 앞 8자 }
 *   서명 대상 = UTF-8('warhop-spectate-v1:' + 내용 base64url), ECDSA P-256 + SHA-256, 서명 64바이트
 *   rooms = 중계 서버의 방 목록(GET /admin/rooms)만 볼 수 있다. watch = 그 허브 하나에 숨은 관전자로 붙을 수 있다
 *   op = watch처럼 숨은 관전자로 붙고, 그 방에 운영자 명령(강퇴·채팅 금지·안내·방 닫기)도 보낼 수 있다(docs/ADMIN_INGAME_PLAN.md 7절)
 * 브라우저는 표를 WebSocket 하위 프로토콜로 보낸다: new WebSocket(주소, ['warhop.spectate.v1', 표]). 주소(로그에 남는다)에는 넣지 않는다.
 * 비밀번호는 여기 어디에도 없다. 운영자는 중계 서버가 이미 아는 방 허브 이름(비밀 값 포함)으로 붙는다.
 */
import { fromBase64Url, toBase64Url } from './notice-sign.js';

export const SPECTATE = Object.freeze({
  VERSION: 1,
  PREFIX: 'warhop-spectate-v1:',
  PROTOCOL: 'warhop.spectate.v1',   // WebSocket 하위 프로토콜 표시. 서버는 이 값을 골라 답한다
  TTL_SEC: 600,                     // 표가 살아 있는 시간(10분). 이미 붙은 연결은 끊지 않는다
  SKEW_SEC: 60,                     // 서명한 Worker와 확인하는 중계 서버의 시계 차이를 이만큼 봐준다
  MAX_CHARS: 600
});

/** 방 허브 이름. server/relay/src/rules.js의 ROOM_HUB_RE와 같다(tests/spectate.test.mjs가 대조한다) */
export const SPECTATE_HUB_RE = /^skalafps:room:[A-Za-z0-9_-]{1,40}(?::[0-9a-f]{24})?$/;
const TICKET_RE = /^[A-Za-z0-9_-]{20,500}\.[A-Za-z0-9_-]{86}$/;
const SIGN = Object.freeze({ name: 'ECDSA', hash: 'SHA-256' });
const SCOPES = new Set(['rooms', 'watch', 'op']);
/** 허브 하나에 묶이는 범위(h가 반드시 있다) */
const HUB_SCOPES = new Set(['watch', 'op']);

/** 허브 하나에 묶이는 범위인가(watch·op) */
export function isHubScope(scope) {
  return HUB_SCOPES.has(scope);
}

const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || null;

/** 기록에 남길 허브 이름: 비밀 값을 지운다 */
export function maskSpectateHub(hub) {
  return String(hub == null ? '' : hub).replace(/:[0-9a-f]{24}$/, ':***');
}

/** 서명 대상 바이트 */
export function spectateBytes(body) {
  return new TextEncoder().encode(SPECTATE.PREFIX + body);
}

function nonce() {
  const b = new Uint8Array(9);
  globalThis.crypto.getRandomValues(b);
  return toBase64Url(b);
}

/**
 * 표를 만든다.
 * @param {CryptoKey} privateKey importNoticePrivateKey로 읽은 비밀 열쇠
 * @param {{ scope:'rooms'|'watch'|'op', hub?:string, sub?:string, now?:number, ttlSec?:number }} o
 * @returns {Promise<{ ticket:string, exp:number }>} exp = 끝나는 시각(ms)
 */
export async function signSpectateTicket(privateKey, o = {}) {
  const s = subtle();
  if (!s) throw new Error('WebCrypto 없음'); // i18n-ok: 서버 쪽 오류(화면에 나오지 않음)
  if (!SCOPES.has(o.scope)) throw new Error('관전 표 범위가 틀립니다'); // i18n-ok: 서버 쪽 오류
  if (HUB_SCOPES.has(o.scope) && !SPECTATE_HUB_RE.test(String(o.hub || ''))) throw new Error('관전할 허브 이름이 틀립니다'); // i18n-ok: 서버 쪽 오류
  const now = Number.isFinite(o.now) ? o.now : Date.now();
  const iat = Math.floor(now / 1000);
  const ttl = Math.max(30, Math.min(SPECTATE.TTL_SEC, Math.round(Number(o.ttlSec) || SPECTATE.TTL_SEC)));
  const claims = { v: SPECTATE.VERSION, s: o.scope, iat, exp: iat + ttl, n: nonce(), a: String(o.sub || '').slice(0, 8) };
  if (HUB_SCOPES.has(o.scope)) claims.h = String(o.hub);
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(claims)));
  const sig = toBase64Url(await s.sign(SIGN, privateKey, spectateBytes(body)));
  return { ticket: body + '.' + sig, exp: claims.exp * 1000 };
}

/** 표 글자(믿을 수 없는 값) → { body, sig, claims } | null. 모양만 본다 */
export function readSpectateTicket(ticket) {
  if (typeof ticket !== 'string' || ticket.length > SPECTATE.MAX_CHARS || !TICKET_RE.test(ticket)) return null;
  const [body, sig] = ticket.split('.');
  const sigBytes = fromBase64Url(sig);
  if (!sigBytes || sigBytes.length !== 64 || toBase64Url(sigBytes) !== sig) return null;
  const raw = fromBase64Url(body);
  if (!raw) return null;
  let claims;
  try { claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch (_) { return null; }
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return null;
  if (claims.v !== SPECTATE.VERSION || !SCOPES.has(claims.s)) return null;
  if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) || claims.exp <= claims.iat) return null;
  if (claims.exp - claims.iat > SPECTATE.TTL_SEC) return null;
  if (HUB_SCOPES.has(claims.s) ? !SPECTATE_HUB_RE.test(String(claims.h || '')) : claims.h !== undefined) return null;
  return { body, sig: sigBytes, claims };
}

/**
 * 표를 확인한다: 모양, 범위, 허브, 시간, 서명.
 * @param {CryptoKey} publicKey importNoticePublicKey로 읽은 공개 열쇠
 * @param {string} ticket
 * @param {{ scope:'rooms'|'watch'|'op'|Array<'rooms'|'watch'|'op'>, hub?:string, now?:number }} want
 *   scope가 배열이면 그 안의 범위 아무것이나 받는다(중계 서버는 ['watch','op']). 글자 하나면 그 범위만 받는다
 * @returns {Promise<{ ok:true, claims:object } | { ok:false, reason:'format'|'scope'|'hub'|'future'|'expired'|'signature' }>}
 */
export async function verifySpectateTicket(publicKey, ticket, want = {}) {
  const t = readSpectateTicket(ticket);
  if (!t) return { ok: false, reason: 'format' };
  const c = t.claims;
  const okScope = Array.isArray(want.scope) ? want.scope.includes(c.s) : c.s === want.scope;
  if (!okScope) return { ok: false, reason: 'scope' };
  if (HUB_SCOPES.has(c.s) && c.h !== want.hub) return { ok: false, reason: 'hub' };
  const nowSec = (Number.isFinite(want.now) ? want.now : Date.now()) / 1000;
  if (c.iat > nowSec + SPECTATE.SKEW_SEC) return { ok: false, reason: 'future' };
  if (nowSec >= c.exp + SPECTATE.SKEW_SEC) return { ok: false, reason: 'expired' };
  const s = subtle();
  let good = false;
  try { good = !!s && !!publicKey && await s.verify(SIGN, publicKey, t.sig, spectateBytes(t.body)); } catch (_) { good = false; }
  if (!good) return { ok: false, reason: 'signature' };
  return { ok: true, claims: c };
}

/** WebSocket 하위 프로토콜 목록(브라우저가 보낼 값) */
export function spectateProtocols(ticket) {
  return [SPECTATE.PROTOCOL, String(ticket)];
}

/**
 * Sec-WebSocket-Protocol 헤더 → { asked:boolean, ticket:string|null }.
 * asked = 관전 표시가 있다(그러면 표가 맞아야만 붙는다). 표 모양이 아닌 값은 ticket이 null이다
 */
export function readSpectateProtocols(header) {
  const list = String(header == null ? '' : header).split(',').map((x) => x.trim()).filter(Boolean);
  if (!list.includes(SPECTATE.PROTOCOL)) return { asked: false, ticket: null };
  const ticket = list.find((x) => x !== SPECTATE.PROTOCOL && TICKET_RE.test(x)) || null;
  return { asked: true, ticket };
}
