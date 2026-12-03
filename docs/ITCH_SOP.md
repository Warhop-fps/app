# itch.io 올리기 SOP (소유자용)

이 문서는 소유자가 직접 하는 일만 적는다. 게임 안 연동 설명은 `docs/PORTAL.md`, CrazyGames 제출은 `docs/CRAZYGAMES_SOP.md`에 있다.
itch.io 규칙은 바뀔 수 있으니 올리기 전에 https://itch.io/docs/creators/html5 를 한 번 연다.

## 0. 먼저 알아 둘 말

| 말 | 뜻 |
|---|---|
| 포털 제출본 | itch.io·CrazyGames에 올리는 게임 파일 묶음. **결제(토스)·코인·코인 전용 물건이 없다**(`noPay`). 포인트로 사는 물건은 그대로 있다 |
| zip | 게임 파일을 하나로 묶은 압축 파일. `npm run build:itch`가 저장소 폴더에 `dist-itch.zip`으로 만든다 |
| Worker | Cloudflare에서 도는 우리 서버(멀티플레이 중계 `skala-relay`, 로그인·건의 API `skala-api`). itch 주소를 허락하도록 **다시 배포해야** 멀티플레이가 된다 |
| html.itch.zone | itch.io가 올린 HTML5 게임을 실제로 여는 주소. Worker 허용 목록에 `https://html.itch.zone`, `https://html-classic.itch.zone`이 들어 있다 |

## 1. Worker 다시 배포(한 번만)

itch 주소를 허락하는 설정이 `server/relay/wrangler.toml`, `server/api/wrangler.toml`에 들어갔다. 배포하기 전에는 itch에서 멀티플레이·건의가 막힌다(혼자 하기는 된다).

12-03 확인: 배포된 중계 Worker는 아직 itch 주소를 거절한다(`origin_not_allowed`). API Worker는 이미 허락한다. 그래서 2번(relay)만 하면 된다. 확인 명령은 `curl.exe -s -H "Origin: https://html.itch.zone" -H "Upgrade: websocket" -H "Connection: Upgrade" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" https://warhop-relay.minkyulabs.com/ws` → `bad_hub`이면 허락된 것, `origin_not_allowed`면 아직이다.

1. PowerShell에서 저장소 폴더로 간다.
2. `cd server/relay` → `npx wrangler deploy` → 끝에 `https://skala-relay.skala-fps.workers.dev`가 보이면 된다.
3. `cd ../api` → `npx wrangler deploy` → 끝에 `https://skala-api.skala-fps.workers.dev`가 보이면 된다.
4. 자세한 로그인·실패 대처는 `docs/CLOUDFLARE_SOP.md`.

## 2. zip 만들기

1. 저장소 폴더에서 `npm ci`(처음 한 번, 또는 `package.json`이 바뀌었을 때).
2. `npm run build:itch`
3. 이런 줄이 나오면 된다:
   ```
   dist-itch/: 파일 270개, 22.54 MB (한도 1000개 · 500 MB · 파일 하나 200 MB)
   결제·코인 없음(noPay) · zip: ...\dist-itch.zip
   ```
4. 저장소 폴더의 `dist-itch.zip`(약 15 MB)을 올린다. zip을 풀면 맨 위에 `index.html`이 바로 보여야 한다(폴더 안에 들어 있으면 안 된다). 빌드가 그렇게 만든다.

## 3. itch.io에 올리기

1. https://itch.io 에 로그인 → 오른쪽 위 계정 메뉴 → **Upload new project**.
2. **Title**: `Warhop`. **Project URL**은 자동으로 채워진다.
3. **Kind of project**: **HTML** 을 고른다(기본값 Downloadable이 아님).
4. **Uploads** → **Upload files** → `dist-itch.zip`을 고른다.
5. 올라간 파일 줄에서 **This file will be played in the browser** 에 체크한다.
6. **Embed options**(아래로 내리면 있다):
   - **Viewport dimensions**: `1280` × `720`.
   - **Mobile friendly**: 켠다. Orientation은 **Landscape**.
   - **Fullscreen button**: 켠다(게임 안의 전체 화면 단추는 포털 판에서 숨겨 두었다).
   - **Automatically start on page load**: 꺼 둔다(클릭해서 시작).
   - **SharedArrayBuffer support**: **끈다**(이 게임은 쓰지 않고, 켜면 다른 사이트 연결이 막힐 수 있다).
   - **Scrollbars**: 끈다.
7. **Description**: 짧은 영어 설명과 조작법(WASD 이동, 마우스 조준·사격, R 장전, Esc 일시정지).
8. **Genre**: Shooter. **Tags**: fps, multiplayer, browser, 3d.
9. **Pricing**: **No payments**(무료). 이 판에는 결제가 없다.
10. **Visibility & access**: 처음에는 **Draft**로 저장 → 페이지를 열어 직접 해 본다 → 문제가 없으면 **Public**으로 바꿔 다시 저장.

## 4. 올린 뒤 확인

| # | 할 일 | 보여야 하는 것 |
|---|---|---|
| 1 | 게임 페이지에서 **Run game** | 로딩 막대 → 메뉴. 처음엔 영어(설정에서 한국어로 바꿀 수 있다) |
| 2 | 무기고(상점)를 연다 | 탭이 무기·이모트·캐릭터뿐. **코인 탭·코인 단추·결제 문구가 없다** |
| 3 | 마이페이지·닉네임 화면 | 구글·카카오 로그인 줄이 없다 |
| 4 | 게임 주소 끝의 `index.html`을 `privacy.html`로 바꿔 연다 | 개인정보 처리방침 2절이 "유료 상품: 돈을 내고 사는 상품이 없습니다" |
| 5 | 멀티플레이 방을 만든다 | 방이 열린다(1절의 Worker 배포가 끝났을 때) |
| 6 | 오른쪽 아래 itch 전체 화면 단추 | 전체 화면으로 커진다 |

## 5. 막혔을 때

| 증상 | 원인 | 고치는 법 |
|---|---|---|
| 페이지에 `index.html`을 찾을 수 없다는 글 | zip 안에 폴더가 한 겹 더 있다 | 손으로 다시 압축하지 말고 `npm run build:itch`가 만든 `dist-itch.zip`을 그대로 올린다 |
| 게임 대신 파일 내려받기 단추만 보인다 | Kind of project가 Downloadable이거나 체크를 안 했다 | 3절 3번(HTML)과 5번(played in the browser)을 다시 한다 |
| 멀티플레이 방이 안 열리고 "연결 실패" | Worker를 다시 배포하지 않았다 | 1절. 배포 뒤 게임 페이지를 새로 고친다 |
| 건의 보내기가 실패한다 | API Worker를 다시 배포하지 않았다 | 1절 3번 |
| 화면이 잘리거나 너무 작다 | Viewport 값이 다르다 | 3절 6번의 1280 × 720으로 맞춘다 |
| 검은 화면에 "WebGL" 안내 | 그 브라우저·기기가 3D를 못 쓴다 | 다른 브라우저(크롬·엣지)에서 연다. 게임 문제가 아니다 |
| 빌드가 `결제 글자가 남았습니다` | 사람이 읽는 파일에 결제 문구가 들어갔다 | 그 파일을 고치고(개인정보 처리방침은 `<!-- pay -->` 표시 안에 넣는다) 다시 빌드 |
| 빌드가 `esbuild가 없습니다` | `npm ci`를 안 했다 | 2절 1번 |
| 업로드가 거절된다(파일 수·크기) | itch 한도(파일 1000개, 풀었을 때 500 MB, 파일 하나 200 MB)를 넘었다 | 빌드가 먼저 막는다. 막히지 않았는데 거절되면 itch 문서의 한도를 다시 본다 |
