/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 지금 CrazyGames 안에서 열렸는가를 정한다. 플랫폼 창구(platform/index.js)와 언어(core/i18n.js)가 같이 쓴다.
 *          i18n은 플랫폼 창구보다 먼저 평가되므로(순환 import 방지) 이 파일은 아무것도 import하지 않는다.
 */

/**
 * 포털 판별: ?portal=crazygames · SKALA_CONFIG.portal.id = 'crazygames'(제출 빌드) · 주소가 crazygames.com 또는 그 하위 도메인.
 * @param {{hostname?:string, search?:string, config?:object}} where
 * @returns {''|'crazygames'}
 */
export function detectPortal({ hostname = '', search = '', config = null } = {}) {
  const q = new URLSearchParams(search || '');
  if (q.get('portal') === 'crazygames') return 'crazygames';
  if (config && config.portal && config.portal.id === 'crazygames') return 'crazygames';
  const host = String(hostname || '').toLowerCase();
  if (host === 'crazygames.com' || host.endsWith('.crazygames.com')) return 'crazygames';
  return '';
}

/** 이 페이지의 포털('' = 우리 도메인). 브라우저가 아니면 '' */
export function currentPortal() {
  if (typeof window === 'undefined' || typeof location === 'undefined') return '';
  return detectPortal({ hostname: location.hostname, search: location.search, config: window.SKALA_CONFIG || null });
}
