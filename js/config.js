/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 배포 환경 설정. 새 Supabase 프로젝트의 URL과 Publishable key를 여기에 넣는다(docs/SUPABASE_SETUP.md).
 *          값이 비어 있으면 게임은 오프라인으로 동작한다: 연습장은 정상, 멀티플레이와 전역 닉네임 중복 검사만 꺼진다.
 *          Publishable(anon) key는 브라우저에 공개되는 키다. service_role key는 절대 넣지 않는다.
 *          transport는 멀티 메시지를 누가 중계하는지다: 'supabase'(Supabase Realtime) 또는 'relay'(server/relay의 Cloudflare 중계 서버).
 *          'relay'로 바꾸면 relay.url에 Worker 주소를 넣고 index.html CSP의 connect-src에 같은 주소(https·wss)를 더한다(server/relay/README.md).
 *          계정(닉네임·포인트)은 어느 쪽이든 Supabase를 쓴다.
 *          notice.key는 전체 공지(js/net/notice.js)의 서명을 확인하는 공개 열쇠다. 공개해도 되는 값이고, 짝이 되는 비밀 열쇠는 운영자만 가진다
 *          (tools/make-notice-key.mjs, docs/NOTICE.md). 비우면 공지 기능이 꺼진다. 공지는 transport가 'relay'일 때만 오간다.
 *          api.url은 로그인 연결·테스트 결제 API(server/api Worker) 주소다. 비우면 구글·카카오 로그인과 코인 탭이 보이지 않는다.
 *          채우면 index.html CSP의 connect-src에도 같은 https 주소를 더한다(server/api/README.md). 비밀 키는 여기가 아니라 Worker secret에 둔다.
 *          gameServer.url은 서버가 판정하는 게임 서버(server/, docs/SERVER.md) 주소다. 비어 있으면 꺼진다(지금 값).
 *          채워도 transport를 'server'로 바꾸거나 주소에 ?server=1을 붙인 탭에서만 쓴다(js/net/gameserver.js). 로비·방 목록은 그때도 중계 서버(relay.url)로 오간다.
 *          admin.url은 운영 콘솔(admin/) 주소다. 게임 속 운영자 탭(js/game/op-bridge.js)이 자기를 연 콘솔 탭과 postMessage로 주고받을 때
 *          이 주소의 origin으로만 보내고 이 origin에서 온 답만 받는다. 비우면 운영자 콘솔의 계정 조회와 기록이 꺼진다(명령은 거절된다).
 */
window.SKALA_CONFIG = {
  supabase: {
    url: 'https://zqlsrkxxibfnsfahkogn.supabase.co',
    anonKey: 'sb_publishable_-kUKebJoy_YT3QU-uVBpbw_nnajzrC_'
  },
  transport: 'relay',
  relay: { url: 'https://warhop-relay.minkyulabs.com', hz: 20 },
  notice: { key: 'BNK5OrvWuP8gFyH0iyGnJUpzQceucA1qDLnpzzJMRoN1x4xwJyR2OSWMGiBZZ1yg4K12I9Pg6xeoQyAqvS1tsko' },
  api: { url: 'https://warhop-api.minkyulabs.com' },
  gameServer: { url: '' },
  admin: { url: 'https://warhop-admin.minkyulabs.com' }
};
