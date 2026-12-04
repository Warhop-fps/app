/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔이 연 몰래 관전 탭의 주소 조각(#spectate=<허브>&t=<관전 표>, 운영자 탭은 &op=1)을 읽는다. 조각(#)은 서버로 가지 않아 로그에 남지 않는다.
 *          읽은 뒤 주소창과 방문 기록에서 바로 지운다(표가 화면 공유·북마크로 새지 않게). js/game/index.js가 부팅 때 한 번 부른다.
 */
const HUB_RE = /^skalafps:room:[A-Za-z0-9_-]{1,40}(?::[0-9a-f]{24})?$/;
const TICKET_RE = /^[A-Za-z0-9_-]{20,500}\.[A-Za-z0-9_-]{86}$/;

/** '#spectate=…&t=…[&op=1]' → { hub, ticket, op? } | null. 모양이 틀리면 null. op=1이면 op:true(게임 속 운영자 콘솔을 켠다) */
export function parseSpectateHash(hash) {
  const h = String(hash == null ? '' : hash).replace(/^#/, '');
  if (!h.startsWith('spectate=')) return null;
  let params;
  try { params = new URLSearchParams(h); } catch (_) { return null; }
  const hub = params.get('spectate') || '';
  const ticket = params.get('t') || '';
  if (!HUB_RE.test(hub) || !TICKET_RE.test(ticket)) return null;
  // 운영자 콘솔은 표 범위가 'op'일 때만 실제로 쓸 수 있다(중계 서버가 명령을 거절한다). 이 표시는 화면만 켠다
  return params.get('op') === '1' ? { hub, ticket, op: true } : { hub, ticket };
}

/** 운영 콘솔이 쓰는 쪽: 관전 탭 주소(게임 주소 + 조각). op가 참이면 운영자 탭(&op=1) */
export function spectateUrl(gameUrl, hub, ticket, op = false) {
  const base = String(gameUrl || '').replace(/#.*$/, '');
  return `${base}#spectate=${encodeURIComponent(hub)}&t=${encodeURIComponent(ticket)}${op ? '&op=1' : ''}`;
}

/** 지금 주소의 관전 조각을 읽고 지운다. → { hub, ticket, op? } | null */
export function takeSpectateLink(win = globalThis.window) {
  const loc = win && win.location;
  if (!loc || typeof loc.hash !== 'string' || !loc.hash.startsWith('#spectate=')) return null;
  const req = parseSpectateHash(loc.hash);
  try {
    if (win.history && typeof win.history.replaceState === 'function') win.history.replaceState(null, '', loc.pathname + loc.search);
    else loc.hash = '';
  } catch (_) { /* 지우지 못해도 관전은 한다 */ }
  return req;
}
