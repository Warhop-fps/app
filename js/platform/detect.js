/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 지금 포털(CrazyGames·itch.io) 안에서 열렸는가, 결제를 숨기는 판(noPay)인가를 정한다. 플랫폼 창구(platform/index.js)·언어(core/i18n.js)·계정(account/online.js)이 같이 쓴다.
 *          i18n은 플랫폼 창구보다 먼저 평가되므로(순환 import 방지) 이 파일은 아무것도 import하지 않는다.
 */

/** 아는 포털 이름 */
export const PORTAL_IDS = Object.freeze(['crazygames', 'itch']);

/**
 * 포털 판별: ?portal=crazygames|itch · SKALA_CONFIG.portal.id(제출 빌드, tools/build-site.mjs --portal) ·
 *   주소가 crazygames.com 또는 그 하위 도메인 · itch.io가 HTML5 게임을 여는 *.itch.zone.
 * @param {{hostname?:string, search?:string, config?:object}} where
 * @returns {''|'crazygames'|'itch'}
 */
export function detectPortal({ hostname = '', search = '', config = null } = {}) {
  const q = new URLSearchParams(search || '');
  const asked = q.get('portal');
  if (PORTAL_IDS.includes(asked)) return asked;
  const built = config && config.portal && config.portal.id;
  if (PORTAL_IDS.includes(built)) return built;
  const host = String(hostname || '').toLowerCase();
  if (host === 'crazygames.com' || host.endsWith('.crazygames.com')) return 'crazygames';
  if (host.endsWith('.itch.zone')) return 'itch';
  return '';
}

/**
 * 결제·코인을 숨기는 판인가. 포털 안이면 언제나 그렇고, 빌드 설정 portal.noPay가 true여도 그렇다.
 * @param {{hostname?:string, search?:string, config?:object}} where
 */
export function noPayWanted(where = {}) {
  const config = where.config;
  if (config && config.portal && config.portal.noPay === true) return true;
  return detectPortal(where) !== '';
}

function where() {
  return { hostname: location.hostname, search: location.search, config: window.SKALA_CONFIG || null };
}

/** 이 페이지의 포털('' = 우리 도메인). 브라우저가 아니면 '' */
export function currentPortal() {
  if (typeof window === 'undefined' || typeof location === 'undefined') return '';
  return detectPortal(where());
}

/** 이 페이지가 결제를 숨기는 판인가. 브라우저가 아니면 false */
export function currentNoPay() {
  if (typeof window === 'undefined' || typeof location === 'undefined') return false;
  return noPayWanted(where());
}
