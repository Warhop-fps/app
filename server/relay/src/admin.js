/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 중계 서버의 운영자 몰래 관전 확인. 관전 표(js/net/spectate-ticket.js, API Worker가 서명)를 공개 열쇠로 확인한다.
 *          WebSocket 하위 프로토콜의 표(scope 'watch' 또는 'op', 그 허브)와 GET /admin/rooms의 Authorization 표(scope 'rooms')를 본다.
 *          Worker(worker.js)와 Node 어댑터(node.js)가 같이 쓴다. 공개 열쇠는 wrangler.toml [vars] SPECTATE_PUBLIC_KEY(js/config.js notice.key와 같은 값).
 */
import { importNoticePublicKey } from '../../../js/net/notice-sign.js';
import { SPECTATE, readSpectateProtocols, verifySpectateTicket } from '../../../js/net/spectate-ticket.js';

export { SPECTATE };

/**
 * Worker가 Durable Object로 넘기는 요청에 붙이는 표시(관전 표를 확인했다). 클라이언트가 보낸 같은 이름의 헤더는 Worker가 늘 지운다
 */
export const SPECTATOR_HEADER = 'x-warhop-spectator';

/**
 * Worker가 Durable Object로 넘기는 요청에 붙이는 운영자 표시(표 범위가 'op'). SPECTATOR_HEADER와 함께만 뜻이 있다.
 * 클라이언트가 보낸 같은 이름의 헤더도 Worker가 늘 지운다
 */
export const OPERATOR_HEADER = 'x-warhop-op';

let keyCache = { text: '', key: null };

/** 공개 열쇠 글자 → CryptoKey(같은 글자면 한 번만 읽는다). 비었거나 틀리면 null */
export async function spectateKey(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (keyCache.key && keyCache.text === t) return keyCache.key;
  try {
    const key = await importNoticePublicKey(t);
    keyCache = { text: t, key };
    return key;
  } catch (_) {
    return null;
  }
}

/**
 * WebSocket 요청의 관전 표 확인. → { asked:false } | { asked:true, ok:true, op:boolean } | { asked:true, ok:false, reason }
 * op = 운영자 표(scope 'op')다. 운영자 명령을 보낼 수 있다
 * asked = 관전 표시가 있다. 표시가 있으면 표가 맞아야만 받는다(일반 참가자로 바꿔 받지 않는다)
 * @param {string|null} protocolHeader Sec-WebSocket-Protocol
 * @param {string} hubName 요청한 허브 이름(rules.parseHub를 통과한 값)
 * @param {string} keyText 공개 열쇠 글자
 */
export async function checkWatch(protocolHeader, hubName, keyText, now = Date.now()) {
  const p = readSpectateProtocols(protocolHeader);
  if (!p.asked) return { asked: false };
  const key = await spectateKey(keyText);
  if (!key) return { asked: true, ok: false, reason: 'not_configured' };
  if (!p.ticket) return { asked: true, ok: false, reason: 'format' };
  const v = await verifySpectateTicket(key, p.ticket, { scope: ['watch', 'op'], hub: hubName, now });
  return v.ok ? { asked: true, ok: true, op: v.claims.s === 'op' } : { asked: true, ok: false, reason: v.reason };
}

/** GET /admin/rooms의 Authorization: Bearer <표> 확인. → { ok:true } | { ok:false, reason } */
export async function checkRoomsAuth(authHeader, keyText, now = Date.now()) {
  const m = /^Bearer ([A-Za-z0-9_.-]{1,600})$/.exec(String(authHeader || '').trim());
  if (!m) return { ok: false, reason: 'no_ticket' };
  const key = await spectateKey(keyText);
  if (!key) return { ok: false, reason: 'not_configured' };
  const v = await verifySpectateTicket(key, m[1], { scope: 'rooms', now });
  return v.ok ? { ok: true } : { ok: false, reason: v.reason };
}

/** 운영자 방 목록 응답에 붙는 CORS 헤더. Origin이 허용 목록에 있을 때만 그 Origin을 돌려준다 */
export function adminCors(origin, allowed) {
  if (!origin || !allowed) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'authorization',
    'access-control-max-age': '600',
    vary: 'Origin'
  };
}
