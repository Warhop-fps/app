/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: itch.io에 올린 HTML5 제출본의 플랫폼. itch는 SDK·광고가 없어 모든 호출이 기본 구현(web.js)처럼 아무것도 하지 않지만,
 *          포털로 표시해(isPortal) 결제·코인·외부 로그인과 게임 안 전체 화면 단추를 숨긴다(itch 페이지의 전체 화면 단추를 쓴다).
 *          게임이 itch 페이지 안의 iframe이라 itch 주소의 인자를 읽을 수 없어 초대 링크를 만들지도 읽지도 않는다(대기실의 링크 단추가 숨는다).
 */
import { createWebPlatform } from './web.js';

/** @returns {import('./index.js').PlatformImpl} */
export function createItchPlatform() {
  return Object.assign(createWebPlatform(), {
    id: 'itch', isPortal: true, noPay: true,
    inviteLink() { return null; },
    inviteParam() { return null; },
    clearInvite() {}
  });
}
