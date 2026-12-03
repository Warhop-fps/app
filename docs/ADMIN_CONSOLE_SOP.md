<!--
Date: 06NOV2026
Author: Minkyu Jung
Purpose: 운영 콘솔(admin/) 켜기 절차. 용어 풀이 → 값 지도 → 따라 하는 단계(PowerShell) → 실패 표 → 되돌리기 순서다.
-->
# 운영 콘솔 켜기 (따라 하기)

운영 콘솔은 게임과 **따로** 배포하는 관리자 전용 사이트다. 개요(숫자·가입 그래프·최근 활동), 건의함(읽기·답·상태), 공지(미리 보기·보내기·내리기), 회원(읽기만), 관리 기록을 한 화면에서 본다.
옛 공개 페이지 `dev/notice.html`·`dev/inbox.html`은 없앴다. 공지 비밀 열쇠는 이제 브라우저가 아니라 API Worker의 비밀 값에만 둔다.

## 1. 용어 풀이

| 말 | 뜻 |
|---|---|
| 마이그레이션 0005 | DB에 콘솔용 표·함수를 만드는 SQL 파일(`supabase/migrations/0005_admin_console.sql`). 0004는 다른 브랜치(대원 캐릭터) 몫으로 비워 두었다 |
| 관리자 표 `fps_admins` | 콘솔에 들어올 수 있는 계정 목록. 여기에 없는 계정은 로그인해도 아무것도 못 본다 |
| 2단계 인증(TOTP) | 휴대폰 인증 앱(Google Authenticator 등)의 6자리 숫자. **반드시** 거쳐야 데이터가 보인다(토큰이 `aal2`가 됨) |
| 관리 기록 `fps_admin_audit` | 누가 언제 무엇을 했는지 남는 표. 넣기만 되고 아무도 고치거나 지울 수 없다 |
| Worker secret | Cloudflare Worker에만 숨겨 두는 값. 저장소·브라우저에는 없다. 여기서는 `NOTICE_PRIVATE_KEY`(공지 서명 열쇠) |
| Pages 프로젝트 | Cloudflare가 정적 사이트를 올려 주는 곳. 콘솔은 게임(`warhop`)과 다른 프로젝트 `warhop-admin`에 올린다 |
| Cloudflare Access | 콘솔 주소 앞에 세우는 문지기. 허락한 이메일만 로그인 화면까지 갈 수 있다(권장) |

## 2. 값 지도

| 값 | 어디서 보나 | 어디에 쓰나 |
|---|---|---|
| 콘솔 주소 `https://warhop-admin.minkyulabs.com` | 정한 값 | Pages 맞춤 도메인, `server/api/wrangler.toml`의 `ADMIN_ORIGINS`·`ALLOWED_ORIGINS`, `server/relay`의 허용 목록 |
| Supabase 주소·Publishable key | `js/config.js` (공개 값) | 콘솔 빌드가 자동으로 가져간다, Worker의 `SUPABASE_PUBLISHABLE_KEY` |
| 공지 비밀 열쇠 | 메인 폴더 `.secrets/notice-private-key.txt`의 **마지막 줄** | `wrangler secret put NOTICE_PRIVATE_KEY`에 붙여 넣기(화면·채팅에 올리지 말 것) |
| 관리자 이메일 | 소유자가 정함 | Supabase Authentication → Users, Cloudflare Access 허용 목록 |

## 3. 단계

모든 명령은 PowerShell에서 저장소 폴더(`E:\jobFolder\skala-data\team-project\fps`)에서 한다.

1. **DB 준비(마이그레이션 0005)**: Supabase 대시보드 → SQL Editor → New query → `supabase/migrations/0005_admin_console.sql` 내용을 모두 붙여 넣고 Run.
   기대: `Success. No rows returned`. 두 번 실행해도 괜찮다. 확인: `select version from fps_schema_migrations order by 1;`에 `5`가 보인다.
2. **관리자 계정 만들기**: Authentication → Users → Add user → Create new user. 이메일·긴 비밀번호(16자 이상)를 넣고 **Auto Confirm User**를 켠다.
   만든 사용자의 `UID`를 복사해 SQL Editor에서 실행:
   ```sql
   insert into public.fps_admins (user_id, note) values ('<복사한 UID>', '소유자') on conflict do nothing;
   ```
3. **새 가입 끄기**: Authentication → Sign In / Providers → **Allow new users to sign up** 끄기 → Save. (콘솔에는 가입 화면이 없다. 끄면 낯선 계정이 생기지 않는다)
4. **Worker에 서명 열쇠 넣고 배포**:
   ```powershell
   cd server/api
   npx wrangler secret put NOTICE_PRIVATE_KEY   # 물으면 열쇠 파일의 마지막 줄을 붙여 넣고 Enter
   npx wrangler deploy
   cd ../relay
   npx wrangler deploy                          # 중계 서버가 콘솔 주소를 받아들이게(허용 목록에 콘솔 주소를 더했다)
   cd ../..
   ```
   기대: `Success! Uploaded secret NOTICE_PRIVATE_KEY`, 배포 끝에 `Deployed skala-api`·`skala-relay`.
5. **콘솔 빌드·올리기**:
   ```powershell
   npm run build:admin
   npx wrangler pages project create warhop-admin --production-branch main   # 처음 한 번만
   npx wrangler pages deploy dist-admin --project-name warhop-admin
   ```
   기대: `운영 콘솔 빌드 완료`, 업로드 끝에 `https://<무엇>.warhop-admin.pages.dev` 주소.
   Cloudflare 대시보드 → Workers & Pages → warhop-admin → Custom domains → `warhop-admin.minkyulabs.com` 추가.
6. **Cloudflare Access(권장)**: Zero Trust → Access → Applications → Add → Self-hosted. 도메인 `warhop-admin.minkyulabs.com`, 정책 Allow · Include · Emails = 관리자 이메일.
   왜: 처음 로그인할 때 인증 앱을 등록하므로, 비밀번호가 새면 남이 먼저 등록할 수 있다. Access가 그 앞을 막는다. `*.pages.dev` 주소도 같은 방법으로 막거나 Pages 설정에서 미리 보기 주소 접근을 제한한다.
7. **첫 로그인**: 콘솔 주소 → 이메일·비밀번호 → "인증 앱 등록" 화면에서 QR을 찍고 6자리 입력 → 개요가 열린다.
   확인: 관리 기록 쪽에 "로그인" 한 줄. 공지 쪽에서 짧은 공지(10초)를 보내 게임 화면에 뜨는지 본다.

## 4. 실패 표

| 보이는 것 | 까닭 | 할 일 |
|---|---|---|
| 1단계에서 `relation "public.fps_schema_migrations" does not exist` | DB를 `schema.sql`로 만들어 번호 기록 표가 없음(12-03 warhop에서 겪음) | `0001_baseline.sql`의 `create table if not exists public.fps_schema_migrations …` 세 문장을 먼저 실행하고 0005를 다시 Run |
| "서버에 콘솔 기능이 아직 없어요" | 0005를 실행하지 않음 | 1단계 |
| 코드까지 넣었는데 "이 계정으로는 들어갈 수 없어요" | `fps_admins`에 UID가 없음 | 2단계의 insert(UID 확인) |
| "공지 서명 서버가 아직 준비되지 않았어요" | `NOTICE_PRIVATE_KEY` 없음·잘못된 값 | 4단계 다시. 열쇠 파일의 마지막 줄만 넣는다 |
| 공지를 보내도 게임에 안 뜸 | 서명 열쇠와 `js/config.js`의 `notice.key`가 짝이 아님 | `node tools/make-notice-key.mjs`로 만든 같은 짝인지 확인 |
| 공지 쪽 "연결 중"에서 안 넘어감 | 중계 서버를 다시 배포하지 않음 | 4단계의 relay 배포 |
| 공지 보내기에서 권한 오류 | API Worker 재배포 전(콘솔 주소 허용 안 됨) | 4단계의 api 배포 |
| 인증 앱을 잃어버림 | — | Authentication → Users → 그 사용자 → MFA factors 삭제 → 다시 로그인해 등록 |
| 30분 뒤 로그인 화면 | 자리 비움 자동 로그아웃(정상) | 다시 로그인 |

## 5. 되돌리기

- 콘솔만 끄기: Pages → warhop-admin → Settings → Delete project(또는 맞춤 도메인 제거). 게임에는 영향 없다.
- 관리자 빼기: `delete from public.fps_admins where user_id = '<UID>';`(관리 기록은 남는다).
- 공지 서명 끄기: `npx wrangler secret delete NOTICE_PRIVATE_KEY`(server/api에서). `/admin/notice`가 503을 돌려준다.
- DB 표·함수는 남겨 둬도 아무에게도 열리지 않는다(관리자 표가 비면 모든 함수가 거절).
