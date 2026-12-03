# CrazyGames 제출 SOP (소유자용)

이 문서는 소유자가 직접 하는 일만 적는다. 무엇이 준비됐고 무엇이 남았는지는 `docs/CRAZYGAMES_READINESS.md`, 게임 안 연동 설명은 `docs/PORTAL.md`에 있다.
근거 문서는 2026-12-02에 다시 읽었다. 제출 직전에 아래 링크를 한 번 더 연다(규칙이 바뀔 수 있다).

- 요건 전체: https://docs.crazygames.com/requirements/intro/
- 기술 요건: https://docs.crazygames.com/requirements/technical/
- 게임플레이 요건: https://docs.crazygames.com/requirements/gameplay/
- 광고 요건: https://docs.crazygames.com/requirements/ads/
- 표지·영상: https://docs.crazygames.com/requirements/game-covers/
- 계정 연동: https://docs.crazygames.com/requirements/account-integration/
- 멀티플레이: https://docs.crazygames.com/requirements/multiplayer/
- 권장 품질 지침: https://docs.crazygames.com/requirements/quality/

## 0. 용어 풀이

| 말 | 뜻 |
|---|---|
| 개발자 포털(Developer Portal) | `https://developer.crazygames.com/`. 게임을 등록하고 파일·표지·설명을 올리는 관리 화면 |
| 제출본(zip) | 우리 게임 파일을 하나로 묶은 압축 파일. `npm run build:crazygames`가 만든다 |
| 묶음(bundle) | 게임 코드 약 170개 파일과 three.js를 몇 개 조각(`js/b/`)으로 합친 것. 받는 횟수가 줄어 빨리 뜬다 |
| SDK | CrazyGames가 주는 스크립트. 로딩·게임 중 신호, 광고, 음소거 설정을 주고받는다. 우리 코드는 `js/platform/` |
| 미리보기(Preview / QA Tool) | 포털 안에서 CrazyGames 사이트와 똑같은 환경으로 게임을 띄워 보는 도구. `crazygames.com/preview` |
| 기본 출시(Basic Launch) | 처음 단계. 광고 없음, 7~21일 동안 소수 이용자에게 공개, 지표로 다음 단계를 정한다 |
| 정식 출시(Full Launch) | 지표가 좋으면 CrazyGames가 요청한다. 광고 켬, 계정 연동·1클릭 진입 등 요건이 늘어난다 |
| happytime | 큰 성취(경기 승리 등) 때 사이트가 축하 효과를 내게 하는 신호. 우리는 5분에 한 번까지만 보낸다 |

## 1. 값 지도

| 값 | 어디서 | 지금 값 |
|---|---|---|
| 게임 이름 | `js/core/brand.js`의 `nameEn` | `Warhop` |
| 제출 파일 | 저장소 폴더의 `dist-crazygames.zip` | 약 15 MB, 파일 약 257개(한도 1500개·250 MB) |
| 광고 | 기본 출시 = 끔(`npm run build:crazygames`), 정식 출시 = 켬(`--ads`) | 끔 |
| 방 최대 인원(lobby size) | 게임 규칙 | 16 |
| 화면 방향 | 게임 | 가로(Landscape). 세로로 들면 게임이 "가로로 돌려 주세요" 안내를 띄운다 |
| 지원 기기 | 게임 | 데스크톱(필수) + 휴대폰·태블릿(터치 조작) |
| 연령 | CrazyGames 기준 | PEGI 12 |
| 서버 허용 주소 | `server/relay`·`server/api`의 `ALLOWED_ORIGINS` | `https://*.game-files.crazygames.com` 포함(배포는 `docs/PORTAL.md` 4절) |

## 2. ☐ 제출 파일 만들기 (5분)

처음 한 번만(이 PC에 esbuild·three.js 사본이 없으면):

```powershell
npm ci
```

성공: `added N packages` 줄. 실패하면 3절 실패 표.

제출 파일 만들기:

```powershell
npm run build:crazygames
```

성공 기준(세 줄이 나온다):

```
dist-crazygames/: 파일 257개, 22.29 MB (한도 1500개 · 250 MB, ...)
묶음 js/b/: 조각 64개 2708 KB · 처음 받는 조각 30개 2163 KB · three·cannon-es는 importmap integrity와 같은지 확인함(5개)
광고: 끔(기본 출시 제출본) · zip: ...\dist-crazygames.zip
```

숫자는 조금 달라도 된다. **`묶음 js/b/` 줄이 꼭 있어야 한다**(없으면 묶지 않은 옛 방식이다).

제출 전 자동 확인(선택, 약 5분, 화면을 가져가지 않는다):

```powershell
npm run qa:hidden -- --only crazygames
```

성공: 마지막 줄 `통과: 1/1`.

## 3. ☐ 포털에 올리기 (20분)

1. `https://developer.crazygames.com/` → 로그인(구글 계정 가능) → 개발자 약관 동의. 정산 정보는 수익이 생긴 뒤 넣어도 된다.
2. **Add game**(또는 **Submit a game**) → 이름 `Warhop`.
3. 파일 방식: **HTML5 → Upload files(zip)**. `dist-crazygames.zip`을 끌어다 놓는다. iframe(주소) 방식은 쓰지 않는다.
4. 업로드가 끝나면 **Preview** 단추로 미리보기를 연다.

## 4. ☐ 미리보기 확인표 (20분)

브라우저 개발자 도구(F12) → **Console** 탭을 연 채로 본다. 문제가 있으면 화면과 콘솔을 캡처한다.

| # | 할 일 | 성공 기준 |
|---|---|---|
| 1 | 미리보기를 연다 | 진행 막대(LOADING 0%→100%)가 오르고 메뉴가 뜬다. 글자가 영어다 |
| 2 | 콘솔 첫 줄들 | `[platform] CrazyGames SDK ready crazygames`가 있다. 빨간 줄이 없다(특히 `Content Security Policy`, `origin_not_allowed`, `404`) |
| 3 | 미리보기 도구의 SDK 이벤트 칸 | `loadingStart` → `loadingStop`이 한 번씩 |
| 4 | 연습장 한 판(Practice → Deploy) | 경기가 시작되면 `gameplayStart`. Esc → 일시정지 메뉴 + `gameplayStop`. **Resume** 클릭 → 마우스가 다시 잠기고 `gameplayStart` |
| 5 | 게임 밖(페이지 빈 곳)을 클릭 | 마우스 잠금이 풀리고 일시정지 메뉴. 다시 Resume으로 이어 한다 |
| 6 | 판이 끝남 | 결과 화면 + `gameplayStop`. 이겼으면 `happytime`(5분에 한 번까지) |
| 7 | 결과 화면 **Play again / Back to Room** | 기본 출시 빌드는 광고가 꺼져 있어 바로 다음 판. 광고 켠 빌드(`--ads`)면 `requestAd midgame`이 판 사이에서만 나온다 |
| 8 | 미리보기 설정에서 음소거(mute) | 게임 소리가 꺼진다. 게임 설정의 볼륨을 올려도 켜지지 않는다 |
| 9 | 미리보기 설정에서 채팅 끄기(disableChat) | 멀티 방의 채팅 칸 대신 안내 한 줄 |
| 10 | 멀티(Multiplayer) | 방 만들기 → 휴대폰으로 같은 방 들어가기 → 한 판 |
| 11 | 없어야 하는 것 | 구글·카카오 로그인, 코인 충전(토스), 게임 안 전체 화면 단추, 다른 사이트로 가는 링크·새 창 |
| 12 | 크기 바꾸기 | 미리보기 창 크기 907×510, 1280×720, 1920×1080에서 글자가 읽히고 잘리지 않는다 |
| 13 | 휴대폰(미리보기 주소를 휴대폰에서) | 터치 단추가 보이고 영어다. 세로로 들면 "Rotate" 안내, 가로로 돌리면 사라진다 |
| 14 | 광고 차단기를 켠 브라우저 | 끝까지 정상 플레이 |

## 5. ☐ 표지·영상 만들기 (반나절~하루)

규격(https://docs.crazygames.com/requirements/game-covers/):

| 자료 | 크기 | 규칙 |
|---|---|---|
| 표지 가로 | 1920×1080 (16:9) | 세 장 모두 같은 그림체. 글자는 **게임 이름만**("NEW"·"PLAY"·"UPDATED" 금지) |
| 표지 세로 | 800×1200 (2:3) | 테두리·아이콘·스토어 로고 금지, 흐리거나 깨진 그림 금지 |
| 표지 정사각 | 800×800 (1:1) | 권리가 없는 그림 금지 |
| 영상 가로 | 1080p (16:9) 전체 화면 | 15~20초(넘으면 20초에서 잘림), 50 MB 이하, **소리 없음**, 빨리 감기 금지 |
| 영상 세로 | 1080p (2:3) 전체 화면 | 첫 장면 = 표지. 검은 화면·로고 전환·위아래 검은 띠·마우스 커서·"Play Now" 같은 문구·SNS 아이콘 금지 |

만드는 법:
- 표지: `brand/`의 소유자 원본 WARHOP 스텐실 대표 이미지를 바탕으로 쓴다(새 로고를 그리지 않는다). 게임 장면이 필요하면 숨김 QA 스크린샷을 요청한다.
- 영상: Windows **Win + Alt + R**(Xbox Game Bar)로 녹화 → Clipchamp에서 15~20초로 자르기 → 소리 끄기 → 세로본은 **2:3**으로 자르기. 녹화 전 마우스 커서가 안 보이게 경기 화면(포인터 잠금 상태)에서만 찍는다.

## 6. ☐ 제출 양식 (10분)

포털의 칸 이름은 바뀔 수 있다. 비슷한 칸에 아래 글을 넣는다.

| 칸 | 넣을 것 |
|---|---|
| Game name | `Warhop` |
| Short description | `Fast, original browser FPS: team battles, free-for-all, bomb missions and co-op zombie holdout. No download.` |
| Description | 아래 영어 설명 |
| Controls | 아래 조작법 |
| Category / Tags | Shooting(FPS) · Multiplayer · 3D · Action. 태그 예: fps, shooter, multiplayer, 3d, zombie, team |
| Orientation | Landscape |
| Platforms | Desktop + Mobile(터치 지원) |
| Lobby size / Max players | 16 |
| Multiplayer | Yes (online rooms). 혼자 하기(봇 연습장·좀비)도 있다 |
| Age rating | PEGI 12 |
| Launch type | **Basic Launch** |
| Covers / Videos | 5절의 다섯 파일 |
| Privacy policy | 계정·건의를 서버에 저장하므로 `privacy.html`의 공개 주소를 넣는다(`https://warhop.minkyulabs.com/privacy`. Cloudflare Pages가 `.html`을 떼는 주소로 돌려보내므로 처음부터 이 주소를 넣는다) |

**Description (영어, 연령에 맞게 피·잔혹 표현 없이 썼다)**

> Warhop is a fast, original first-person shooter that runs right in your browser. Team up in squad battles, go solo in free-for-all, plant or defuse the charge in bomb missions, or hold the line together against waves of zombies. Practice against bots any time, then jump into online rooms with up to 16 players.
>
> Earn points every match to unlock new weapons, operators and emotes. Tune your loadout, pick a map and play — no download, no sign-up needed.

**Controls**

> Desktop: WASD move · Mouse look · Left click fire · Right click aim · Space jump · Ctrl or C crouch · Shift walk · R reload · 1–4 or mouse wheel switch weapon (4 = grenade) · E plant/defuse/use · F revive (zombie co-op) · G drop weapon · N change weapon (when allowed) · B emote wheel · Tab scoreboard · Enter chat · Esc pause.
> Mobile: left thumb moves, right thumb looks, on-screen buttons fire, aim, jump, crouch and reload.

## 7. ☐ 제출 뒤

1. 기본 출시는 7~21일, 500회 플레이 뒤 지표(평균 플레이 시간, 재방문, 진입률)로 판정된다.
2. 올린 zip은 다시 올리기 전까지 그대로 돈다. API·DB를 바꿀 때 옛 길을 바로 닫지 않는다(`docs/AWS_LAUNCH_SOP.md` 9절).
3. 정식 출시 요청이 오면 `docs/CRAZYGAMES_READINESS.md`의 "정식 출시 전에 할 일"을 먼저 끝낸다.

## 8. 실패 표

| 증상 | 원인 | 할 일 |
|---|---|---|
| `npm ci`가 `ENOSPC` | C: 드라이브가 가득 참 | 캐시 경로가 E:인지 확인(`npm config get cache`). E:로 바꾸고 다시 |
| 빌드가 `esbuild가 없습니다` | `npm ci`를 안 함 | 2절의 `npm ci` |
| 빌드가 `importmap의 integrity와 다릅니다` | `package.json`의 three 버전과 `index.html` importmap이 어긋남 | 두 곳 버전을 같게(지금 three 0.170.0, cannon-es 0.20.0) 하고 `npm ci` |
| 빌드가 `묶음에 외부 모듈 주소가 남았습니다` | 새 코드가 CDN 주소를 직접 import | 그 import를 `three`나 상대 경로로 바꾼다(개발자에게 링크와 함께 전달) |
| 미리보기가 검은 화면, 콘솔 `Failed to load module script` | 묶지 않은 옛 zip | 2절을 다시 하고 `묶음 js/b/` 줄을 확인한 뒤 새 zip을 올린다 |
| 콘솔 `origin_not_allowed` | 중계·API Worker가 옛 허용 목록 | `docs/PORTAL.md` 4절의 `wrangler deploy` 두 번 |
| 콘솔 `Content Security Policy` | 옛 빌드 | main을 받은 뒤 2절 다시 |
| zip 업로드 거절 | 파일 수·크기 | 한도 1500개·250 MB. 지금 약 257개·15 MB라 보통 걸리지 않는다 |
| "3D graphics are not available" 화면 | 그 PC·브라우저에 WebGL이 없음(게임 문제 아님) | 하드웨어 가속을 켜고 다시. 안내 화면이 뜨는 것 자체가 정상 동작이다 |
