/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 우리 도메인에서 쓰는 기본 플랫폼. 포털 SDK가 없으니 광고·신호 호출은 아무것도 하지 않는다.
 *          CrazyGames 구현(crazygames.js)과 같은 모양이라 게임 코드는 어느 쪽인지 몰라도 된다(platform/index.js).
 *          초대 링크는 이 페이지 주소에 ?join=<방 번호>만 붙여 만들고, 들어온 링크의 join 값을 읽고, 읽은 뒤 주소에서 지운다(새로 고침해도 다시 들어가지 않게).
 */

/** 초대 링크의 주소 인자 이름. https://warhop.minkyulabs.com/?join=<방 번호> */
export const JOIN_PARAM = 'join';

/**
 * 방 번호 모양. js/net/room.js의 ROOM_ID_RE와 같다(바꾸면 둘 다 바꾼다. tests/invite.test.mjs가 같은지 본다).
 * 주소창·포털 SDK로 들어온 값은 믿지 않고 이것으로 먼저 거른다.
 */
export const ROOM_ID_RE = /^[a-z0-9_-]{1,40}$/i;

/** 방 번호로 쓸 수 있는 값이면 그 문자열, 아니면 null(../, 41자, 한글, 빈 값, 문자열 아님) */
export function cleanRoomId(v) {
  return typeof v === 'string' && ROOM_ID_RE.test(v) ? v : null;
}

/** 주소의 검색 부분(?a=1&join=x)에서 join 값을 읽는다. 없거나 모양이 틀리면 null */
export function readJoinParam(search) {
  let q;
  try { q = new URLSearchParams(typeof search === 'string' ? search : ''); } catch (_) { return null; }
  return cleanRoomId(q.get(JOIN_PARAM));
}

/**
 * 이 페이지 주소로 초대 링크를 만든다. 다른 인자(?debug=1 등)와 조각(#)은 떼고 join 하나만 붙인다.
 * 닉네임·토큰·비밀번호는 절대 넣지 않는다. 방 번호가 틀리거나 주소를 읽을 수 없으면 null
 */
export function buildInviteLink(href, roomId) {
  const id = cleanRoomId(roomId);
  if (!id) return null;
  let url;
  try { url = new URL(String(href || '')); } catch (_) { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return `${url.origin}${url.pathname}?${JOIN_PARAM}=${encodeURIComponent(id)}`;
}

/** 주소에서 join 인자만 뗀다. 다른 인자와 조각은 그대로 둔다. join이 없으면 null(바꿀 것이 없다) */
export function stripJoinParam(href) {
  let url;
  try { url = new URL(String(href || '')); } catch (_) { return null; }
  if (!url.searchParams.has(JOIN_PARAM)) return null;
  url.searchParams.delete(JOIN_PARAM);
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? '?' + search : ''}${url.hash}`;
}

/**
 * @param {{ location?: Location, history?: History }} [env] 시험에서 가짜 주소·방문 기록을 넣는다(기본은 브라우저 전역)
 * @returns {import('./index.js').PlatformImpl}
 */
export function createWebPlatform(env = globalThis) {
  const loc = () => (env && env.location && typeof env.location.href === 'string' ? env.location : null);
  return {
    id: 'web',
    isPortal: false,
    async init() { return false; },
    get ready() { return false; },
    get chatAllowed() { return true; },
    get muted() { return false; },
    get adsEnabled() { return false; },
    get adblock() { return false; },
    get systemInfo() { return null; },
    loadingStart() {},
    loadingStop() {},
    gameplayStart() {},
    gameplayStop() {},
    /** 광고가 없으니 바로 끝난다 */
    async requestAd() { return { ok: false, code: 'unavailable' }; },
    /** 이 사이트의 초대 링크(주소 + ?join=<방 번호>). 브라우저가 아니면 null */
    inviteLink(params) {
      const l = loc();
      return l ? buildInviteLink(l.href, params && params.roomId) : null;
    },
    /** 들어온 초대 링크의 값. 'roomId'만 안다(주소의 join) */
    inviteParam(name) {
      const l = loc();
      return l && name === 'roomId' ? readJoinParam(l.search) : null;
    },
    /** 주소에서 join을 지운다(방문 기록을 늘리지 않게 replaceState). 지울 것이 없으면 아무것도 하지 않는다 */
    clearInvite() {
      const l = loc();
      const next = l ? stripJoinParam(l.href) : null;
      if (next === null) return;
      try { if (env.history && typeof env.history.replaceState === 'function') env.history.replaceState(env.history.state, '', next); }
      catch (_) { /* 지우지 못해도 초대는 한 번만 처리한다(ui/invite.js) */ }
    },
    updateRoom() {},
    leftRoom() {},
    happytime() {},
    onSettings() { return () => {}; },
    onJoinRoom() { return () => {}; }
  };
}
