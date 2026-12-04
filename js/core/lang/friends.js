/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 친구 목록 글자(마이페이지 친구 탭 ui/friends.js, 메뉴 프로필의 받은 요청 점, 친구 방 찾기와 대기실 초대 띠, 결과 글자 account/friends.js).
 *          한 줄에 'key': ['한국어', 'English'] 하나(core/i18n.js).
 */
export default {
  'friends.tab': ['친구', 'Friends'],
  'friends.tabCount': ['받은 요청 {n}개', '{n} requests'],
  'friends.dotAria': ['받은 친구 요청 {n}개', '{n} friend requests'],

  // 내 친구 코드
  'friends.codeTitle': ['내 친구 코드', 'My friend code'],
  'friends.codeLabel': ['친구 코드', 'Friend code'],
  'friends.codeHint': ['친구에게 이 코드를 알려 주세요. 닉네임을 바꿔도 코드는 그대로예요.', 'Share this code with friends. It stays the same even if you change your nickname.'],
  'friends.codeWait': ['준비 중', 'Getting ready'],
  'friends.copy': ['복사', 'Copy'],
  'friends.copyAria': ['친구 코드 복사', 'Copy friend code'],
  'friends.copied': ['복사했어요.', 'Copied.'],
  'friends.copyFail': ['복사하지 못했어요. 코드를 직접 적어 주세요.', "Couldn't copy. Please write the code down."],
  'friends.guestHint': ['게스트 계정은 이 기기에만 있어요. 구글이나 카카오를 연결하면 기기를 바꿔도 친구 목록이 유지돼요.', 'Guest accounts live on this device. Link Google or Kakao to keep your friends when you switch devices.'],
  'friends.linkGo': ['계정 연결하러 가기', 'Link an account'],

  // 친구 추가
  'friends.addTitle': ['친구 추가', 'Add a friend'],
  'friends.send': ['요청 보내기', 'Send request'],

  // 목록
  'friends.refresh': ['새로 고침', 'Refresh'],
  'friends.incomingTitle': ['받은 요청 {n}', 'Requests {n}'],
  'friends.incomingEmpty': ['받은 요청이 없어요.', 'No requests.'],
  'friends.accept': ['수락', 'Accept'],
  'friends.decline': ['거절', 'Decline'],
  'friends.block': ['차단', 'Block'],
  'friends.listTitle': ['친구 {n}/{max}', 'Friends {n}/{max}'],
  'friends.listEmpty': ['아직 친구가 없어요. 친구 코드를 주고받아 보세요.', 'No friends yet. Trade friend codes to add some.'],
  'friends.play': ['같이 하기', 'Play together'],
  'friends.playJoin': ['같은 방 가기', 'Join their room'],
  'friends.playHint': ['로비에서 {name}님이 만든 방을 찾아요. 없으면 방을 만들고 초대 링크를 보내세요.', 'Looks for a room {name} hosts in the lobby. If there is none, make a room and send the invite link.'],
  'friends.playOff': ['온라인 서버가 없어 같이 할 수 없어요.', 'Playing together needs the online server.'],
  'friends.remove': ['삭제', 'Remove'],
  'friends.removeAsk': ['{name}님을 친구에서 뺄까요?', 'Remove {name} from friends?'],
  'friends.removeYes': ['빼기', 'Remove'],
  'friends.blockAsk': ['{name}님을 차단할까요? 서로 친구 요청을 보낼 수 없어요. 상대에게는 알리지 않아요.', "Block {name}? Neither of you can send friend requests. They won't be told."],
  'friends.blockYes': ['차단하기', 'Block'],
  'friends.keep': ['그대로 두기', 'Keep'],
  'friends.outgoingTitle': ['보낸 요청 {n}', 'Sent {n}'],
  'friends.outgoingWait': ['수락을 기다리는 중', 'Waiting for a reply'],
  'friends.cancelReq': ['요청 취소', 'Cancel request'],
  'friends.blockedTitle': ['차단 {n}', 'Blocked {n}'],
  'friends.unblock': ['차단 풀기', 'Unblock'],

  // 최근 접속(서버가 뭉갠 분 값, account/friends.js seenText)
  'friends.seenNever': ['접속 기록 없음', 'No visits yet'],
  'friends.seenNow': ['최근 접속: 5분 안', 'Last seen: within 5 min'],
  'friends.seenMin': ['최근 접속: {n}분 전', 'Last seen: {n} min ago'],
  'friends.seenHour': ['최근 접속: {n}시간 전', 'Last seen: {n} h ago'],
  'friends.seenDay': ['최근 접속: {n}일 전', 'Last seen: {n} days ago'],
  'friends.seenLong': ['최근 접속: 30일 넘음', 'Last seen: over 30 days ago'],

  // 탭 전체 상태
  'friends.state.off': ['온라인 서버에 연결하지 않아 친구를 쓸 수 없어요.', 'Friends need the online server.'],
  'friends.state.closed': ['친구 기능이 아직 열리지 않았어요.', "Friends aren't open yet."],
  'friends.state.noname': ['닉네임을 서버에 등록하면 친구를 쓸 수 있어요.', 'Register your nickname on the server to use friends.'],
  'friends.state.loading': ['친구 목록을 불러오는 중이에요.', 'Loading your friends.'],
  'friends.state.error': ['친구 목록을 불러오지 못했어요.', "Couldn't load your friends."],
  'friends.state.stale': ['목록이 최신이 아닐 수 있어요.', 'This list may be out of date.'],
  'friends.retry': ['다시 시도', 'Retry'],

  // 한 일의 결과(account/friends.js doneText)
  'friends.done.accepted': ['친구가 됐어요.', 'You are now friends.'],
  'friends.done.requested': ['요청을 보냈어요.', 'Request sent.'],
  'friends.done.declined': ['요청을 거절했어요.', 'Request declined.'],
  'friends.done.blocked': ['차단했어요.', 'Blocked.'],
  'friends.done.unblocked': ['차단을 풀었어요.', 'Unblocked.'],
  'friends.done.canceled': ['요청을 취소했어요.', 'Request canceled.'],
  'friends.done.removed': ['친구에서 뺐어요.', 'Removed from friends.'],

  // 실패 이유(account/friends.js REASON_TEXT)
  'friends.err.nickname': ['닉네임을 서버에 등록한 뒤에 쓸 수 있어요.', 'Register your nickname on the server first.'],
  'friends.err.code': ['친구 코드 모양이 아니에요. 예: WH-7K3Q-9P', "That isn't a friend code. Example: WH-7K3Q-9P"],
  'friends.err.notFound': ['그 코드의 대원을 찾지 못했어요.', 'No operator has that code.'],
  'friends.err.self': ['내 친구 코드예요.', "That's your own code."],
  'friends.err.already': ['이미 친구예요.', 'You are already friends.'],
  'friends.err.requested': ['이미 요청을 보냈어요. 상대가 수락하기를 기다려 주세요.', 'Request already sent. Wait for them to accept.'],
  'friends.err.blocked': ['차단한 대원이에요. 차단을 풀어야 요청할 수 있어요.', 'You blocked this operator. Unblock them first.'],
  'friends.err.full': ['친구가 100명으로 가득 찼어요.', 'Your friend list is full (100).'],
  'friends.err.targetFull': ['상대의 친구 목록이나 받은 요청이 가득 찼어요.', 'Their friend list or request inbox is full.'],
  'friends.err.outgoingFull': ['보낸 요청이 50개로 가득 찼어요. 오래된 요청을 취소해 주세요.', 'You have 50 pending requests. Cancel some first.'],
  'friends.err.blockFull': ['차단 목록이 가득 찼어요(200명).', 'Your block list is full (200).'],
  'friends.err.gone': ['목록이 바뀌었어요. 다시 확인해 주세요.', 'The list changed. Please check again.'],
  'friends.err.invalid': ['잘못된 요청이에요.', 'Invalid request.'],
  'friends.err.retry': ['잠시 뒤 다시 해 주세요.', 'Please try again in a moment.'],
  'friends.err.rate': ['요청이 너무 잦아요. 잠시 뒤 다시 해 주세요.', 'Too many requests. Try again later.'],
  'friends.err.closed': ['친구 기능이 아직 열리지 않았어요.', "Friends aren't open yet."],
  'friends.err.offline': ['온라인 서버가 없어 친구를 쓸 수 없어요.', 'Friends need the online server.'],
  'friends.err.busy': ['앞의 요청을 처리하는 중이에요.', 'Still working on the last request.'],
  'friends.err.network': ['서버에 닿지 못했어요. 잠시 뒤 다시 해 주세요.', "Couldn't reach the server. Try again later."],

  // 친구 방 찾기(로비 알림 줄, ui/friends.js createFriendPlay)
  'friends.find.finding': ['{name}님의 방을 찾는 중이에요.', "Looking for {name}'s room."],
  'friends.find.missing': ['{name}님이 만든 방이 목록에 없어요. 방을 만들면 대기실에서 초대 링크를 복사할 수 있어요.', "{name} isn't hosting a room. Make one, then copy the invite link in the waiting room."],
  'friends.find.full': ['{name}님의 방이 꽉 찼어요.', "{name}'s room is full."],
  'friends.find.playing': ['{name}님의 방은 경기 중이라 지금 들어갈 수 없어요. 경기가 끝나면 다시 해 보세요.', "{name}'s room is mid-match. Try again after it ends."],
  'friends.find.password': ['{name}님의 방은 비밀번호 방이에요. 비밀번호는 친구에게 물어보세요.', "{name}'s room has a password. Ask them for it."],

  // 대기실 초대 띠
  'friends.invite.title': ['{name}님에게 이 방 초대 링크를 보내세요.', 'Send {name} an invite link to this room.'],
  'friends.invite.copy': ['초대 링크 복사', 'Copy invite link'],
  'friends.invite.copied': ['복사했어요. 메신저로 보내 주세요.', 'Copied. Send it over chat.'],
  'friends.invite.fail': ['복사하지 못했어요. 방 번호: {id}', "Couldn't copy. Room ID: {id}"],
  'friends.invite.roomId': ['방 번호를 알려 주세요: {id}', 'Share the room ID: {id}'],
  'friends.invite.close': ['초대 안내 닫기', 'Close invite tip']
};
