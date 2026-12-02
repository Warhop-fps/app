# CrazyGames 제출 준비 점검표

2026-12-02, 브랜치 `feature/crazygames-quality` 기준. CrazyGames 공개 개발자 문서를 다시 읽고 제출본(`npm run build:crazygames`)을 요건 하나하나에 맞춰 보았다.
소유자가 할 일(올리기·미리보기·표지·제출 양식)은 `docs/CRAZYGAMES_SOP.md`, 게임 안 연동 구조는 `docs/PORTAL.md`.

표시: ✅ 맞음 · ⚠️ 일부만 맞거나 소유자 확인·결정이 필요 · ❌ 아직 안 됨. "바꾼 것"이 비어 있으면 이번에 고칠 것이 없었다.

## 0. 읽은 문서

| 문서 | 주소 |
|---|---|
| 요건 전체(기본·정식 출시 표, 검토 절차) | https://docs.crazygames.com/requirements/intro/ |
| 기술 요건(크기·파일 수·로딩·기기·SDK) | https://docs.crazygames.com/requirements/technical/ |
| 게임플레이 요건(영어·PEGI 12·링크·전체 화면·1클릭) | https://docs.crazygames.com/requirements/gameplay/ |
| 광고 요건 | https://docs.crazygames.com/requirements/ads/ |
| 계정 연동 | https://docs.crazygames.com/requirements/account-integration/ |
| 멀티플레이 | https://docs.crazygames.com/requirements/multiplayer/ |
| 표지·영상 | https://docs.crazygames.com/requirements/game-covers/ |
| 권장 품질 지침(선택) | https://docs.crazygames.com/requirements/quality/ |
| SDK 소개(환경·로컬 시험·미리보기 도구) | https://docs.crazygames.com/sdk/intro/ |
| SDK game 모듈(loading·gameplay·happytime·settings·방) | https://docs.crazygames.com/sdk/game/ |
| SDK user 모듈(systemInfo·로그인) | https://docs.crazygames.com/sdk/user/ |

문서에서 우리에게 걸리는 것 요약:
- 기본 출시: 처음 받는 크기 50 MB 이하(모바일 홈 20 MB), 전체 250 MB, 파일 1500개, 상대 경로만, PEGI 12, 외부 광고·외부 로그인 없음. SDK를 넣으면 `gameplayStart`가 처음 받는 크기를 재는 끝점이다.
- 정식 출시: `gameplayStart/Stop`, SDK 음소거 설정, 광고는 SDK로만(광고 차단기에서도 플레이), 바로 게임에 들어가기(최대 1클릭), CrazyGames 계정 자동 로그인·이름·아바타, 멀티 방 정보·즉시 멀티·판 사이 같은 방 유지·`disableChat`.
- 외부에서 받는 파일이 있으면 게임플레이까지 20초 이하. 문서가 CDN 사용을 따로 금지하지는 않는다. 그래도 three.js를 jsDelivr에서 받으면 그 20초 기준과 jsDelivr 장애에 같이 묶이므로 제출본에 넣었다(2.1).

## 1. 기술 요건

| # | 요건 | 상태 | 근거(이번에 잰 값) | 바꾼 것 |
|---|---|---|---|---|
| 1.1 | 전체 250 MB 이하, 파일 1500개 이하 | ✅ | 제출본 257개, 22.3 MB, zip 15.4 MB. 묶기 전에는 374개, 23.9 MB, zip 16.0 MB | 묶음으로 JS 파일 174개 → 66개 |
| 1.2 | 처음 받는 크기(첫 `gameplayStart`까지) 50 MB, 모바일 홈 20 MB 이하 | ✅ | QA `crazygames` timing: 연습장 첫 `gameplayStart`까지 받은 양 2.2~3.4 MB(gzip 전송 기준). 묶음 JS는 압축 전 2.7 MB, gzip 0.9 MB | 묶음, 처음 받는 조각 미리 받기 |
| 1.3 | 상대 경로만 | ✅ | 모든 경로가 상대 경로. 묶음은 `js/b/`에 두어 `new URL('../../assets/…', import.meta.url)`이 그대로 맞는다. QA가 같은 출처와 SDK 말고 요청이 없음을 확인 | — |
| 1.4 | 외부에서 받는 파일이 있으면 게임플레이까지 20초 이하 | ✅ | 제출본은 외부에서 받는 파일이 SDK 스크립트뿐이다(three.js·cannon-es를 묶음에 넣음) | jsDelivr importmap 제거 |
| 1.5 | SDK: 부팅 초기에 `init`, 환경 확인 | ✅ | `js/platform/crazygames.js`: 정적 태그 + `await SDK.init()`, `disabled` 환경이면 쓰지 않음, 8초 넘으면 SDK 없이 진행. 부팅은 SDK를 3초까지만 기다린다 | 늦게 준비된 SDK에 그동안의 상태를 다시 보낸다 |
| 1.6 | `loadingStart` / `loadingStop` | ✅ | QA: `init` → `loadingStart` → `loadingStop` → `gameplayStart`, 로딩 신호는 한 번씩. WebGL이 없을 때도 짝이 맞음 | 보낸 적 없는 `loadingStop`은 보내지 않음 |
| 1.7 | `gameplayStart` / `gameplayStop`(일시정지·메뉴·판 끝, 탭 전환에는 보내지 않음) | ✅ | QA: 일시정지 → Stop, Resume → Start, 결과 → Stop, 다음 판 → Start, 메뉴 → Stop. 판정은 `js/platform/wire.js`(0.25초마다 상태를 보고 바뀔 때만) | — |
| 1.8 | Chrome·Edge에서 동작 | ✅ | QA는 Edge(헤드리스)로 돈다 | — |
| 1.9 | Safari에서 잘 안 되면 Safari에서 꺼짐 | ⚠️ | Safari는 이 PC에서 시험할 수 없다. iOS 소리 규칙(아래 1.13)은 맞췄다 | — |
| 1.10 | 크롬북 4 GB RAM에서 부드럽게 | ⚠️ | 잴 수 없음. 품질 '자동'이 느린 프레임(24 ms 넘게 3초)에서 단계적으로 낮춘다(`js/engine/renderer.js`), 휴대폰은 저사양으로 시작 | — |
| 1.11 | 휴대폰 조작은 터치 감지 대신 SDK `systemInfo` | ✅ | QA: 마우스 화면인데 SDK가 `device.type = mobile`이면 터치 조작이 켜지고 저사양으로 시작 | `main.js`가 포털에서 `platform.deviceType`을 따른다(`?touch=`가 앞선다) |
| 1.12 | `body`에 `user-select: none` | ✅ | `index.html` 기본 스타일 | — |
| 1.13 | iOS: 멈춘 AudioContext는 사용자 입력 안에서 `resume()` | ✅ | 첫 입력에서 언락하고, 화면이 다시 보이거나 광고가 끝나면 다음 입력 한 번에서 `resume()` | `audio.resume()`, `world.js`(visibilitychange), `platform/wire.js`(광고 뒤) |
| 1.14 | 휴대폰 앱 전체 화면의 안전 영역 | ✅ | `css/touch.css`가 `env(safe-area-inset-*)`를 쓴다 | — |
| 1.15 | 화면 방향은 제출 때 정하고 사이트가 지킨다 | ✅ | 가로로 제출. 세로로 들면 게임이 가로 안내를 띄우고, 돌리면 사라진다(QA) | — |
| 1.16 | 개인 정보를 모으면 새 이용자에게 개인정보 처리방침 안내 | ⚠️ | 닉네임·전적·건의를 우리 서버에 저장한다. `privacy.html`이 제출본에 들어 있지만 게임 안에서 그리로 가는 안내가 없고, 내용이 한국어뿐이다 | 소유자 결정(6절 1) |
| 1.17 | 사이트 잠금(sitelock) | ✅ | 쓰지 않는다(선택 사항) | — |

## 2. 묶음(빌드 크기·로딩)

| # | 항목 | 상태 | 근거 | 바꾼 것 |
|---|---|---|---|---|
| 2.1 | three.js·cannon-es를 CDN 없이 | ✅ | `package.json` devDependencies에 버전 고정(three 0.170.0, cannon-es 0.20.0). 묶기 전에 `index.html` importmap의 sha384 integrity와 같은지 확인한다(5개 파일 일치). 묶은 `index.html`에는 importmap·jsDelivr·importmap 해시가 없다 | `tools/bundle.mjs` |
| 2.2 | 약 170개 모듈 → 몇 개 조각, 동적 import는 따로 | ✅ | esbuild(devDependency)로 `js/main.js`를 묶고 splitting. 조각 64개(맵 하나하나가 필요할 때 받는 조각), 처음 받는 조각 30개 2.1 MB(gzip 약 0.9 MB 전체 중) | `npm run build:crazygames`가 언제나 묶는다(`--no-bundle`로 끔) |
| 2.3 | 우리 도메인 배포에도 선택 적용 | ✅ | `node tools/build-site.mjs --bundle`. 기본 배포(`deploy-pages.yml`)는 그대로 묶지 않는다(CI에 `npm ci`가 없어서) | — |
| 2.4 | 부팅 시간(느린 4G: 왕복 150 ms, 1.6 Mbps, 캐시 없음, 두 쪽 모두 gzip) | ✅ | 아래 표. 메뉴까지 44~64% 줄었고(세 번), 첫 `gameplayStart`는 5~44% 줄었다. 남은 시간은 무기·대원 모델(GLB 약 1.9 MB)이 대부분이다 | — |

| QA 실행 | 묶기 전 메뉴 | 묶은 뒤 메뉴 | 묶기 전 첫 gameplayStart | 묶은 뒤 첫 gameplayStart | JS 요청 | 받은 양 |
|---|---|---|---|---|---|---|
| 1회차 | 13.4초 | 7.5초 | 16.2초 | 15.4초 | 169 → 59 | 2.44 → 2.23 MB |
| 2회차(다른 QA와 CPU를 나눠 씀) | 31.3초 | 11.4초 | 39.1초 | 21.7초 | 171 → 59 | 4.12 → 3.35 MB |
| 3회차 | 21.2초 | 10.9초 | 27.1초 | 16.6초 | 170 → 58 | 2.99 → 1.80 MB |

재는 법: `npm run qa:hidden -- --only crazygames --filter timing`. "묶기 전"은 저장소 그대로(`?portal=crazygames`, three.js는 jsDelivr), "묶은 뒤"는 제출본. 같은 PC에서 다른 에이전트의 QA가 같이 돌아 회차마다 차이가 크다. 큰 파일 순서: `operators.glb` 654 KB, `ar_std.glb` 630 KB, `pt_std.glb` 339 KB, `arms.glb` 290 KB, 그다음이 묶음 조각(173 KB·164 KB).

## 3. 게임플레이·품질

| # | 요건 | 상태 | 근거 | 바꾼 것 |
|---|---|---|---|---|
| 3.1 | 영어 지원, SDK `systemInfo.locale`, 없으면 영어 | ✅ | QA: locale `ko-KR` → 한국어, `en-US` → 영어, `de-DE` → 영어. 설정에서 고른 언어가 앞선다. 포털에서는 불러올 때 만드는 글자(터치 단추)도 영어로 시작 | `adoptLocale`, 포털 첫 언어 = 지난 SDK 언어 또는 영어 |
| 3.2 | PEGI 12 | ⚠️ | 피 표현·좀비 수위는 소유자 판단(`docs/PORTAL.md` 7절). 채팅 욕설 거르기 있음. **닉네임에는 욕설 거르기가 없다**(서버 규칙과 같아야 해서 이번에 바꾸지 않음) | 소유자 결정(6절 2) |
| 3.3 | 다른 게임·플랫폼 홍보, 앱 스토어 링크 없음 | ✅ | QA: 경기·메뉴 화면에 외부 `a[href]` 없음, `window.open`·페이지 이동 없음 | — |
| 3.4 | 게임 안 전체 화면 단추 금지 | ✅ | 포털이면 설정·일시정지의 전체 화면 단추와 자동 전체 화면을 끈다(`main.js` `wireFullscreen`, `ui/pause.js`, `ui/settings.js`) | — |
| 3.5 | 빨리 뜨고 오류 없이 | ✅ | QA `crazygames` 전 구역에서 콘솔 오류·예외 0. 로딩 화면이 받은 바이트와 부팅 단계로 0→100% 오른다 | 진행 막대(`js/boot.js`) |
| 3.6 | 새 이용자를 바로 게임에, 최대 1클릭 | ❌ | 지금 첫 방문은 닉네임 → 메뉴 → 연습장 시트 → 출격. 정식 출시 요건이고 기본 출시에는 "기본 시각 QA"만 본다 | 소유자 결정(6절 3) |
| 3.7 | 907×510·1280×720·1920×1080·800×450에서 글자가 읽힘(DPR 1) | ⚠️ | QA 창은 960×540까지다. 기존 `mobile-menus`·`robust` 시나리오가 작은 화면을 본다. 미리보기에서 한 번 더 본다(SOP 4절 12) | — |
| 3.8 | 주사율이 달라도 같은 물리 | ✅ | 고정 틱 60 Hz(`js/core/consts.js` `TICK_RATE`), 화면은 보간 | — |
| 3.9 | 키: Esc는 전체 화면을 닫음, Ctrl+W는 탭을 닫음, AZERTY | ✅ | 키는 `e.code` 기준이라 AZERTY에서도 같은 자리(ZQSD). 게임 화면에서 나가기 전에 확인(`beforeunload`)해 앉기(Ctrl)+W로 탭이 닫히지 않게 한다. Esc는 일시정지 | — |
| 3.10 | iframe에서 포인터 잠금이 풀렸다 돌아올 때 | ✅ | QA: 진짜 클릭으로 잠금 → 잠금 해제(=iframe 밖 클릭) → 일시정지 메뉴, Resume에 포커스 → Resume 클릭으로 다시 잠금, `gameplayStop`/`Start` | — |
| 3.11 | WebGL이 없을 때 | ✅ | QA(`?nowebgl=1`): 스택 대신 "3D graphics are not available" 안내, 할 일 3가지, Try again 단추. 게임은 시작하지 않고 로딩 신호는 짝이 맞음 | `webglAvailable()`, `webglUnavailable()` |
| 3.12 | 휴대폰 가로·세로 | ✅ | QA: 844×390 터치 경기, 390×540 세로 안내, 다시 가로 | — |
| 3.13 | 저사양 기기에서 안정된 프레임 | ✅ | 품질 '자동'(high → medium → low, 그림자 바꾸기는 안전한 때로 미룸), 휴대폰은 low로 시작, 고해상도 화면은 MSAA 대신 pixelRatio 제한 | — |
| 3.14 | 표지·영상·설명 | ⚠️ | 규격·제출 글은 SOP 5·6절. 그림·영상은 소유자가 만든다 | 영어 설명 다시 씀(피·잔혹 표현 없음) |

## 4. 광고

| # | 요건 | 상태 | 근거 | 바꾼 것 |
|---|---|---|---|---|
| 4.1 | 기본 출시는 광고 꺼짐 | ✅ | `npm run build:crazygames` = 광고 끔(중간 광고 요청도 보상 단추도 없음). `--ads`로 켬 | — |
| 4.2 | 중간 광고는 판 사이에만, 게임 중·이동 단추 금지 | ✅ | QA(광고 켠 빌드): 결과의 "다시 하기"에서만 요청, 요청 앞에 `gameplayStart` 없음, 메뉴·로비 단추에는 광고 없음 | — |
| 4.3 | 3분 간격 | ✅ | QA: 두 번째 다시 하기에는 광고 요청 없음(`MIDGAME_GAP_MS`) | — |
| 4.4 | 광고 중 화면 막기, 실제로 시작될 때 음소거, 끝나면 되돌림 | ✅ | QA: 광고 중 `.pf-ad-block`, `adStarted` 뒤 볼륨 0, `adFinished` 뒤 원래 볼륨, 다음 판 `gameplayStart`는 광고 끝 뒤 | — |
| 4.5 | `adError`면 게임은 계속, 보상 없음 | ✅ | `tests/platform.test.mjs` | — |
| 4.6 | 보상 광고는 선택·자주 내밀지 않음·이어 붙이지 않음·차단기면 누를 수 없음 | ✅ | 결과 화면의 "광고 보고 포인트 2배", 판마다 한 번, 광고 켠 빌드에서만(기본 출시에는 없음), 보상 직후 중간 광고 없음, 차단기면 안내 글만 | — |
| 4.7 | 광고 차단기에서도 플레이 | ✅ | 광고는 판 사이 선택 기능이라 막는 것이 없다 | — |
| 4.8 | 배너 | ✅ | 쓰지 않는다 | — |

## 5. SDK 그 밖, 계정, 멀티

| # | 요건 | 상태 | 근거 | 바꾼 것 |
|---|---|---|---|---|
| 5.1 | `muteAudio`가 게임 볼륨보다 앞선다 | ✅ | QA: 가짜 SDK가 `muteAudio: true`를 보내면 볼륨 0, 풀면 되돌림 | — |
| 5.2 | `happytime`: 큰 성취에만, 드물게 | ✅ | 팀 승리·개인전 1위·배틀로얄 우승·좀비 새 최고 기록일 때만, 결과 화면 한 번에 한 번, 5분에 한 번까지, 광고 중에는 안 보냄. QA: 진 판에는 없음, 이긴 결과를 두 번 그려도 한 번 | `resultIsWin`, `HAPPYTIME_GAP_MS` |
| 5.3 | 외부 로그인 없음(기본 출시) | ✅ | 포털이면 닉네임 화면의 "다른 기기에서 불러오기"와 마이페이지 구글·카카오 연결을 숨긴다. QA가 그 줄이 없음을 확인 | — |
| 5.4 | 외부 결제 없음 | ✅ | 포털이면 상점의 코인 충전·코인 구매를 숨긴다(`ui/shop.js`) | — |
| 5.5 | CrazyGames 계정 자동 로그인·이름·아바타(정식 출시) | ❌ | 지금은 기기 계정. `user.getUserToken()`을 API Worker에서 검증하는 서버 작업이 필요하다 | 소유자 결정(6절 4) |
| 5.6 | 채팅 `disableChat`, 욕설 거르기 | ✅ | `docs/PORTAL.md` 2절, `tests/platform.test.mjs` | — |
| 5.7 | 초대 링크 | ✅ | 방 화면의 "초대 링크 복사"(`inviteLink`) | — |
| 5.8 | 방 정보 `updateRoom`·`leftRoom`, 초대로 들어오면 그 방으로, 즉시 멀티(정식 출시) | ❌ | 창구(`platform.updateRoom` 등)는 있지만 방 들어가기·나오기에 아직 잇지 않았다. 멀티·방 코드는 다른 작업 범위 | 소유자 결정(6절 4) |
| 5.9 | 판 사이 같은 방 유지 | ✅ | 결과 → "방으로 돌아가기"가 같은 방으로 간다 | — |

## 6. 소유자 결정이 필요한 것

1. **개인정보 안내(1.16)**: 첫 화면(닉네임)에 "닉네임과 전적은 서버에 저장됩니다 · Privacy" 한 줄과 `privacy.html` 링크(새 탭, 허용되는 링크)를 넣을지, `privacy.html`에 영어 본문을 더할지. 법적 문구라 소유자가 정한다.
2. **닉네임 욕설 거르기(3.2)**: 다른 사람에게 보이는 글자다. `js/account/nickname.js`와 `supabase/schema.sql`의 `fps_name_error`를 함께 바꿔야 하고, 서버 SQL은 소유자가 실행한다.
3. **1클릭 진입(3.6, 정식 출시)**: 포털에서는 닉네임 화면 없이 손님 이름(예: `Guest4821`, 정식 출시 뒤에는 CrazyGames 이름)으로 시작하고, 메뉴의 첫 단추를 "Play"(지난 연습장 설정으로 바로 출격)로 둘지. 메뉴 화면은 다른 작업과 겹친다.
4. **정식 출시 연동(5.5, 5.8)**: CrazyGames 계정(토큰 서버 검증 → `userId`로 계정), 방 정보·즉시 멀티. 기본 출시 지표가 나온 뒤에 시작해도 된다.
5. **모델 파일 크기**: 첫 게임플레이까지 받는 양의 절반 이상이 GLB(대원·무기·팔)다. 압축(meshopt/Draco)이나 첫 판에 쓰는 모델만 먼저 받기는 무기 아트 작업과 함께 정한다.
6. **우리 도메인도 묶을지(2.3)**: 묶으면 메뉴까지 빨라진다. 배포 워크플로에 `npm ci`와 `--bundle`을 더하면 된다. 묶음은 축소된 코드라 브라우저에서 문제를 찾기 어려워진다.

## 7. 이번에 바꾼 것(파일)

| 파일 | 내용 |
|---|---|
| `tools/bundle.mjs`(새) | esbuild 묶기, three·cannon-es integrity 확인, 묶음용 `index.html` 고치기, 부팅 크기 |
| `tools/build-site.mjs` | 포털 빌드는 언제나 묶음(`--no-bundle`로 끔), 우리 도메인은 `--bundle`일 때만. 출력 위치를 고를 수 있다(QA용) |
| `package.json`·`package-lock.json` | devDependencies: esbuild, three 0.170.0, cannon-es 0.20.0 |
| `index.html`, `js/boot.js`(새) | 로딩 화면의 진행 막대(받은 바이트 → 부팅 단계) |
| `js/main.js` | 부팅 단계 알림, WebGL 확인·안내, 포털에서 SDK locale·기기 종류 따르기 |
| `js/platform/*` | `happytime` 간격, 늦게 준비된 SDK에 상태 다시 보내기, `locale`·`deviceType`, 포털 판별을 `detect.js`로 |
| `js/core/i18n.js`, `js/core/lang/common.js` | `adoptLocale`, 포털 첫 언어, WebGL 안내 글자 |
| `js/ui/results.js` | 이긴 결과에서 `happytime` 한 번(`resultIsWin`) |
| `js/fx/audio.js`, `js/game/world.js`, `js/platform/wire.js` | 멈춘 소리를 다시 보일 때·광고 뒤 다음 입력에서 켜기(iOS) |
| `tools/qa/scenarios/crazygames.mjs`(새), `tools/qa/server.mjs` | 가짜 SDK QA, 부팅 시간 재기용 gzip |
| `tests/crazygames.test.mjs`(새) | 신호·승리 판정·묶음 `index.html`·integrity 시험 |
| `tools/check-headers.mjs` | 빌드 산출물 폴더(`dist`, `dist-crazygames`)는 머리말 검사에서 뺀다 |
