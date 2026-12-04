<!--
Date: 06NOV2026
Author: Minkyu Jung
Purpose: 운영자(관리자) 안내. 운영 콘솔에 들어가는 법, 전체 공지 쓰는 법, 비밀번호 방을 다루는 법(비밀번호는 아무도 알 수 없다), 숨은 관전.
         켜는 절차의 자세한 명령은 docs/ADMIN_CONSOLE_SOP.md, 공지의 원리는 docs/NOTICE.md.
-->
# 운영자 안내 (운영 콘솔 · 공지 · 방 · 관전)

## 0. 한눈에

| 하고 싶은 일 | 어디서 | 상태(2026-12-03) |
|---|---|---|
| 콘솔 들어가기 | `https://warhop-admin.minkyulabs.com` | ❌ 아직 안 열림. 2절의 남은 단계를 하면 열린다 |
| 전체 공지 보내기 | 콘솔 → **공지** | ❌ 서명 열쇠가 Worker에 없음(`NOT_CONFIGURED`). 2절 A |
| 건의 읽기·답하기, 회원 보기, 관리 기록 | 콘솔 → 건의함 · 회원 · 관리 기록 | 콘솔이 열리면 바로 |
| 비밀번호 방의 비밀번호 보기 | — | **만들 수 없다(설계상).** 3절 |
| 아무 방이나 몰래 관전 | 콘솔 → **방** → 관전 | 코드 완료(PR #86, 12-03 머지). 켜려면 DB 0007 + Worker 두 개 + 콘솔 재배포. 4절 |

## 1. 용어

| 말 | 뜻 |
|---|---|
| 운영 콘솔 | 게임과 따로 올리는 관리자 전용 사이트(`admin/`). 관리자 표 `fps_admins`에 있는 계정만 데이터를 본다 |
| 2단계 인증(인증 앱) | 휴대폰 앱(Google Authenticator 등)의 6자리 숫자. 비밀번호만으로는 아무것도 안 보인다 |
| 관리 기록 | 누가 언제 공지·관전 같은 일을 했는지 남는 표(`fps_admin_audit`). 아무도 고치거나 지울 수 없다 |
| 중계 서버(relay) | 로비와 방 메시지를 전달하는 Cloudflare Worker. 공지와 관전도 이 길로 간다 |
| 서명 열쇠 | 공지·관전 표가 진짜 운영자 것인지 증명하는 비밀 열쇠. API Worker 안에만 둔다(`NOTICE_PRIVATE_KEY`) |

## 2. 콘솔 들어가기

이미 된 것: DB 마이그레이션 0005, 관리자 계정 등록(`docs/ADMIN_CONSOLE_SOP.md` 1·2단계). 남은 것은 아래 A~D다. 모든 명령은 PowerShell, 저장소 폴더에서.

```powershell
cd E:\jobFolder\skala-data\team-project\fps
```

### A. 서명 열쇠 넣고 Worker 두 개 배포 (10분)

```powershell
cd server\api
```

```powershell
npx wrangler secret put NOTICE_PRIVATE_KEY
```

물으면 메인 폴더 `.secrets\notice-private-key.txt`의 **마지막 줄**을 붙여 넣고 Enter. 화면 캡처·채팅에 올리지 않는다.
예상: `Success! Uploaded secret NOTICE_PRIVATE_KEY`

```powershell
npx wrangler deploy
```

예상: 끝에 `Deployed skala-api`

```powershell
cd ..\relay
```

```powershell
npx wrangler deploy
```

예상: 끝에 `Deployed skala-relay`

```powershell
cd ..\..
```

확인(관리자 토큰이 없으니 거절되는 것이 정상이다. **`NOT_CONFIGURED`가 아니면** 열쇠가 들어간 것):

```powershell
curl.exe -s -X POST -H "Origin: https://warhop-admin.minkyulabs.com" -H "content-type: application/json" -d "{}" https://warhop-api.minkyulabs.com/admin/notice
```

### B. 콘솔 사이트 만들고 올리기 (10분)

```powershell
npm run build:admin
```

예상: `운영 콘솔 빌드 완료`

```powershell
npx wrangler pages project create warhop-admin --production-branch main
```

(처음 한 번만. 이미 있다는 오류가 나오면 건너뛴다)

```powershell
npx wrangler pages deploy dist-admin --project-name warhop-admin
```

예상: 끝에 `https://<무엇>.warhop-admin.pages.dev`

Cloudflare 대시보드 → **Workers & Pages** → `warhop-admin` → **Custom domains** → `warhop-admin.minkyulabs.com` 추가 → 몇 분 뒤 활성.

### C. 문지기(Cloudflare Access) 세우기 (10분, 강력 권장)

Zero Trust → Access → Applications → **Add an application** → Self-hosted.
도메인 `warhop-admin.minkyulabs.com`, 정책 Allow · Include · **Emails** = 관리자 이메일.
왜: 콘솔 비밀번호가 새도 허락한 메일함이 없으면 로그인 화면까지 못 온다. `*.warhop-admin.pages.dev` 주소도 같은 방법으로 막는다.

### D. 첫 로그인

1. `https://warhop-admin.minkyulabs.com` → (Access 메일 코드) → 콘솔 이메일·비밀번호
2. "인증 앱 등록" 화면의 QR을 휴대폰 인증 앱으로 찍고 6자리 입력
3. 개요 화면이 열리고, **관리 기록**에 "로그인" 한 줄이 생기면 성공

30분 동안 아무것도 안 하면 자동으로 로그아웃된다(정상). 막히면 `docs/ADMIN_CONSOLE_SOP.md` 4절 실패 표.

## 3. 공지 쓰기

1. 왼쪽 메뉴 **공지**
2. **내용**: 200자까지. 아래 "게임 화면 미리 보기"가 바로 바뀐다. 글자만 간다(링크·그림 없음)
3. **떠 있는 시간**: 10초 · 30초(기본) · 1분 · 3분 · 10분 · 30분 · 1시간
4. **공지 보내기** → 확인 창에서 받는 화면 수와 시간을 보고 **보내기**
5. 오른쪽 "지금 떠 있는 공지"에 남은 시간과 **공지 내리기**가 보인다

알아 둘 것:
- 게임을 열어 둔 **모든 화면**(메뉴·로비·대기실·경기 중)의 맨 위에 뜬다.
- 콘솔 탭을 닫거나 로그아웃하면, 이미 받은 화면에는 남은 시간 동안 보이고 그 뒤에 들어온 사람에게는 가지 않는다. 오래 띄울 공지는 탭을 열어 둔다.
- 보낼 때마다 관리 기록에 남는다. 내용은 한 글자도 바꿔서 다시 쓸 수 없다(서명).
- 원리와 열쇠를 새로 만드는 법: `docs/NOTICE.md`.

## 4. 비밀번호 방

### 4.1 비밀번호는 아무도 알 수 없다 (운영자 포함)

비밀번호는 **어디에도 보내지 않는다.** 방에 들어가는 사람의 브라우저가 "방 번호 + 비밀번호"를 10만 번 섞어(PBKDF2) 숨은 채널 이름을 만들고, 같은 비밀번호를 친 사람끼리만 같은 채널에서 만난다(`js/net/secret.js`).
그래서 서버·DB·운영 콘솔 어디에도 비밀번호가 없고, 알아내는 기능은 만들지 않는다. 비밀번호를 서버로 모으면 그 저장소가 새는 순간 모든 방이 열리고, 사람들이 다른 곳에 같이 쓰는 비밀번호까지 위험해지기 때문이다.

**필요 없다**: 운영자가 방을 보는 목적(핵 확인)은 4.2의 숨은 관전으로 이룬다. 관전은 비밀번호 대신 서버가 아는 "지금 열린 방의 채널 이름"을 쓴다.

### 4.2 숨은 관전 (PR #86, 12-03 머지)

목적: 핵(치트)이 의심되는 방을 플레이어 모르게 지켜본다.

| 약속 | 내용 |
|---|---|
| 모든 방 | 공개 방·비밀번호 방 모두. 콘솔 **방** 쪽에 지금 열린 방(모드·인원·잠금·시간)이 보인다 |
| 숨음 | 참가자 목록·인원 수·채팅 어디에도 운영자가 안 보이고, "관전 중" 안내도 없다 |
| 인원 | 방 정원(SLOTS)에 들어가지 않는다. 꽉 찬 방도 볼 수 있다 |
| 보기만 | 운영자 화면은 아무것도 보내지 않는다(움직임·사격·채팅 없음). 경기에 영향이 없다 |
| 기록 | 관전 표를 받을 때마다 관리 기록에 남는다. 표는 약 10분 뒤 만료된다 |

쓰는 법(배포 뒤): 콘솔 → **방** → 보고 싶은 방의 **관전** → 새 탭에 게임이 관전 모드로 열린다 → 선수 사이를 오가며 본다.
개인정보처리방침에 "부정행위 확인을 위해 운영자가 경기를 볼 수 있다"는 문장이 들어간다(문구는 소유자가 확인).

켜는 순서(직접): **DB 마이그레이션 0007 → API Worker 배포 → 중계 서버 배포 → 게임(main 머지로 자동) → 콘솔 다시 빌드·올리기**. 명령·기대 결과·실패 표는 [ADMIN_CONSOLE_SOP.md](ADMIN_CONSOLE_SOP.md) 6절. 아직 콘솔을 안 켰다면 2절 A~D와 함께 한 번에 하면 된다(2절 A의 Worker 배포가 6절 2·3단계를 겸한다).

한계: 게임 서버(EC2) 판정 경기는 아직 관전할 수 없다(대기실·다음 판은 보인다). 관전 탭 자신의 화면에만 "운영자 관전 모드" 안내가 뜨고, 방 사람에게는 아무것도 안 보인다.

### 4.3 게임 속 운영자 모드 (명령 콘솔)

콘솔 **방** 탭에서 방 줄의 `운영자`를 누르면 새 탭에서 게임이 숨은 관전으로 열리고, 왼쪽 아래에 **운영자 콘솔**이 뜬다. 방 사람에게는 보이지 않는다.

- `` ` `` 키로 열고 닫는다. Esc 닫기, 위/아래 지난 명령, Tab 명령 이름 채우기. `help`로 전체 목록.
- 방 안: `room`, `players`, `kick <대상> [사유]`, `mute <대상>`, `unmute <대상>`, `say <글>`, `closeroom confirm [사유]`
- 계정·운영: `lookup <닉네임>`, `player <회원번호>`, `honor <닉네임> <훈장 id> [off]`, `rooms`, `overview`, `inbox [n]`, `audit [n]`, `status`, `exit`
- `<대상>`은 `players`의 번호, 닉네임 앞부분, 또는 키.
- **운영 콘솔 탭을 닫지 말 것.** 강퇴·채팅 금지·안내·방 닫기는 콘솔 탭이 관리 기록에 먼저 남긴 뒤에만 하고, 계정 조회도 콘솔 탭이 대신 한다. 콘솔 탭이 없으면 "기록할 수 없어요"로 거절한다.
- 강퇴된 사람은 "운영자가 방에서 내보냈어요"를 보고 로비로 간다. 다시 들어오는 것은 아직 막지 않는다(docs/ADMIN_INGAME_PLAN.md 8절).
- Supabase 방(중계 서버가 아닌 방)과 서버 판정 매치에서는 쓸 수 없다.
- 켜는 절차: docs/ADMIN_CONSOLE_SOP.md 9절.

## 5. 실패 표

| 보이는 것 | 까닭 | 할 일 |
|---|---|---|
| 콘솔 주소가 안 열림 | 2절 B의 맞춤 도메인 전 | B 다시, Custom domains가 Active인지 |
| "이 계정으로는 들어갈 수 없어요" | `fps_admins`에 없는 계정 | `docs/ADMIN_CONSOLE_SOP.md` 3절 2단계 |
| 공지 쪽 "공지 서명 서버가 아직 준비되지 않았어요" | 서명 열쇠 없음 | 2절 A |
| 공지 쪽 "연결 중"에서 안 넘어감 | 중계 서버 재배포 전 | 2절 A의 relay 배포 |
| 공지가 게임에 안 뜸 | 열쇠 짝이 다름 | `docs/NOTICE.md` 2절 |
| 인증 앱을 잃어버림 | — | Supabase → Authentication → Users → 그 사용자 → MFA factors 삭제 → 다시 등록 |
