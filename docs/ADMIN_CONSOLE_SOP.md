<!--
Date: 06NOV2026
Author: Minkyu Jung
Purpose: 운영 콘솔(admin/) 켜기 절차. 용어 풀이 → 값 지도 → 따라 하는 단계(PowerShell) → 실패 표 → 되돌리기 순서다.
-->
# 운영 콘솔 켜기 (따라 하기)

운영 콘솔은 게임과 **따로** 배포하는 관리자 전용 사이트다. 개요(숫자·가입 그래프·최근 활동), 건의함(읽기·답·상태), 공지(미리 보기·보내기·내리기), 회원(읽기만), 방(몰래 관전), 관리 기록을 한 화면에서 본다.
몰래 관전을 켜는 절차는 6절이다(이미 콘솔을 켰다면 6절만 하면 된다).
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
| 몰래 관전 | 콘솔 "방" 쪽에서 [관전]을 누르면 새 탭에서 그 방 경기를 본다. 방 사람들 목록·인원에 나오지 않고 아무것도 보내지 않는다. 비밀번호 방도 된다(비밀번호는 몰라도 된다) |
| 관전 표 | API Worker가 공지와 같은 비밀 열쇠로 서명해 주는 10분짜리 표. 중계 서버가 공개 열쇠로 확인한다. 표를 받을 때마다 관리 기록에 한 줄 남는다 |
| `SPECTATE_PUBLIC_KEY` | 중계 서버(`server/relay/wrangler.toml` `[vars]`)에 적는 공개 열쇠. `js/config.js`의 `notice.key`와 **같은 값**(이미 적혀 있다) |
| 방 목록 객체 `RelayRegistry` | 중계 서버가 지금 열린 방을 적어 두는 Durable Object. 배포할 때 wrangler가 저절로 만든다(migration `v2`) |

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
- 몰래 관전만 끄기: `server/relay/wrangler.toml`의 `SPECTATE_PUBLIC_KEY`를 `""`로 비우고 `server/relay`에서 `npx wrangler deploy`. 관전 접속과 방 목록이 거절된다(일반 플레이는 그대로).

## 6. 몰래 관전 켜기

무엇이 바뀌나: API Worker에 `POST /admin/spectate`(관전 표), 중계 서버에 숨은 관전자 접속과 `GET /admin/rooms`(방 목록), 게임에 관전 모드(`#spectate=` 주소), 콘솔에 "방" 쪽.
비밀번호는 어디에도 보내거나 저장하지 않는다. 중계 서버가 이미 아는 방 이름으로 붙는다.

순서가 중요하다: **DB → API → 중계 서버 → 게임(Pages) → 콘솔(Pages)**. 앞 단계가 없으면 뒤 단계가 "준비되지 않았어요"를 띄울 뿐 게임은 그대로 돈다.

1. **DB(마이그레이션 0007)**: Supabase 대시보드 → SQL Editor → New query → `supabase/migrations/0007_spectate_audit.sql` 내용을 모두 붙여 넣고 Run.
   기대: `Success. No rows returned`. 확인: `select version from fps_schema_migrations order by 1;`에 `7`이 보인다. 0005를 먼저 실행했어야 한다.
2. **API Worker 배포**(관전 표 주소가 생긴다. 비밀 값은 새로 넣지 않는다, 공지 열쇠를 같이 쓴다):
   ```powershell
   cd server/api
   npx wrangler deploy
   cd ../..
   ```
   기대: 배포 끝에 `Deployed skala-api`.
3. **중계 서버 배포**(숨은 관전자·방 목록. `SPECTATE_PUBLIC_KEY`는 `wrangler.toml`에 이미 있다):
   ```powershell
   cd server/relay
   npx wrangler deploy
   cd ../..
   ```
   기대: 배포 끝에 `Deployed skala-relay`, 중간에 `RelayRegistry`를 만든다는 줄(migration v2). 지금 방에 있던 사람은 연결이 한 번 끊겼다 저절로 다시 붙는다.
4. **게임 올리기 확인**(관전 모드가 든 게임): PR을 `main`에 합치면 GitHub Actions(`deploy-pages`)가 게임을 올린다(docs/MIGRATION.md). 올라가지 않았으면 docs/DOMAIN_SOP.md의 `npx wrangler pages deploy dist --project-name warhop --branch main` 절차로 올린다. 관전 탭은 이 새 게임 파일을 쓴다.
5. **콘솔 다시 빌드·올리기**:
   ```powershell
   npm run build:admin
   npx wrangler pages deploy dist-admin --project-name warhop-admin
   ```
6. **확인**: 다른 브라우저(또는 휴대폰)로 게임에서 방을 하나 만든다(비밀번호 방이면 더 좋다). 콘솔 → 방 → 그 방 줄에 🔒(비밀번호 방)·인원이 보인다 → [관전].
   새 탭에 게임이 열리고 "운영자 관전 모드" 안내가 뜬다. 방 쪽 화면의 인원·명단에는 아무 변화가 없어야 한다. 경기를 시작하면 관전 탭이 따라 들어가고 왼쪽 클릭으로 다음 사람을 본다.
   관리 기록 → 관전 묶음에 "방 목록 봄"·"방 관전" 줄이 남는다.

### 6-1. 몰래 관전 실패 표

| 보이는 것 | 까닭 | 할 일 |
|---|---|---|
| 방 쪽 "관리 기록을 남기지 못해 관전 표를 받지 못했어요" | 0007을 실행하지 않음 | 6절 1단계 |
| 방 쪽 "관전 서버가 아직 준비되지 않았어요" | API 또는 중계 서버를 다시 배포하지 않음, 또는 `SPECTATE_PUBLIC_KEY`가 비었음 | 6절 2·3단계 |
| 방 쪽 "중계 서버가 관전 표를 받지 않았어요" | 중계 서버의 `SPECTATE_PUBLIC_KEY`가 공지 공개 열쇠와 다름, 중계 서버 `ALLOWED_ORIGINS`에 콘솔 주소가 없음, 또는 이 컴퓨터 시계가 1분 넘게 틀림(로그아웃되지 않는다) | `server/relay/wrangler.toml` 두 값을 확인하고 3단계 다시 배포, 시계 맞추기 |
| 방 목록이 늘 비어 있음 | 중계 서버 배포 전부터 열려 있던 방(배포하면 연결이 다시 붙으며 1분 안에 나타난다), 또는 정말 방이 없음 | 1분 기다려 새로고침 |
| 관전 탭에 "관전 표가 거절됐어요"(관전 중에 나와도 같다) | 표는 10분만 쓴다(관전 중 중계 서버가 재배포되면 끊긴 뒤 20초 안에 이 화면으로 돌아온다). 또는 중계 서버의 공개 열쇠와 API의 비밀 열쇠가 짝이 아님 | 콘솔에서 [관전]을 다시 누른다. 계속되면 `SPECTATE_PUBLIC_KEY` = `js/config.js` `notice.key`인지 확인 |
| 관전 탭에 "방을 찾을 수 없어요" | 그사이 방이 닫힘 | 목록 새로고침 |
| 새 탭이 안 열림 | 브라우저 팝업 차단 | 주소창 오른쪽의 팝업 차단 표시에서 콘솔 주소를 허용 |
| "게임 서버 판정 경기는 아직 관전할 수 없어요" | 그 방이 게임 서버(EC2) 판정 경기를 함 | 지금은 볼 수 없다(대기실·다음 판은 보인다) |

## 7. 2단계 인증(인증 앱) 끄고 켜기

12-04 소유자 결정: 팀원 계정을 쓰는 동안 **임시로 끈다**. 꺼져 있으면 관리자 표(`fps_admins`)에 있는 계정은 이메일·비밀번호만으로 콘솔에 들어온다. 비밀번호가 새면 회원 정보·공지·몰래 관전이 모두 열리므로, 다 쓰면 다시 켠다.

| 용어 | 뜻 |
|---|---|
| 스위치 | DB 표 `fps_admin_settings`의 한 줄, 칸 `mfa_required`. `true` = 인증 앱 필요, `false` = 비밀번호만 |
| 0011 | 이 스위치를 만드는 마이그레이션 `supabase/migrations/0011_admin_mfa_switch.sql`. 처음 실행하면 **꺼진 상태**로 들어간다 |

### 7-1. 처음 끄기(한 번만)

1. **DB**: Supabase 대시보드 → SQL Editor → New query → `supabase/migrations/0011_admin_mfa_switch.sql` 내용을 모두 붙여 넣고 Run.
   기대: `Success. No rows returned`. 확인: `select mfa_required from public.fps_admin_settings;` → `false`.
2. **API Worker 배포**(공지·몰래 관전이 비밀번호 로그인도 받게):
   ```powershell
   cd server/api
   npx wrangler deploy
   cd ../..
   ```
   기대: 끝에 `Deployed skala-api`.
3. **콘솔 빌드·올리기**:
   ```powershell
   npm run build:admin
   npx wrangler pages deploy dist-admin --project-name warhop-admin
   ```
4. **확인**: 콘솔 주소 → 이메일·비밀번호 → 인증 앱 화면 없이 개요가 열린다.

### 7-2. 다시 켜기 / 다시 끄기

배포는 다시 하지 않는다. SQL Editor에서 한 줄:
```sql
update public.fps_admin_settings set mfa_required = true,  updated_at = now();  -- 켜기(인증 앱 필요)
update public.fps_admin_settings set mfa_required = false, updated_at = now();  -- 끄기
```
켜면 이미 비밀번호만으로 들어와 있던 사람도 다음 데이터 요청부터 거절되고(로그아웃), 다시 로그인하면 인증 앱 등록·코드 화면이 나온다.

### 7-3. 실패 표

| 보이는 것 | 까닭 | 할 일 |
|---|---|---|
| 꺼 두었는데 아직 인증 앱 화면이 나옴 | 0011 실행 전, 또는 콘솔을 다시 올리지 않음 | 7-1의 1·3단계. 확인 SQL이 `false`인지 |
| 콘솔은 열리는데 공지·관전에서 "이 계정으로는 들어갈 수 없어요" 또는 "권한" 오류 | API Worker를 다시 배포하지 않음 | 7-1의 2단계 |
| `relation "public.fps_admin_settings" does not exist` | 0011 실행 전 | 7-1의 1단계 |

## 8. 아이디로 로그인하는 계정(이메일 없이)

콘솔 로그인 칸에 `@`가 없는 값(예: `1000Pro`)을 넣으면 콘솔이 뒤에 `@id.minkyulabs.com`을 붙여 Supabase에 보낸다. 대소문자는 가리지 않는다(모두 소문자로 바꾼다).
이 주소로는 메일이 가지 않으므로 반드시 **Auto Confirm User**로 만든다. 비밀번호 찾기 메일도 오지 않는다(잊으면 소유자가 대시보드에서 바꾼다).

1. Authentication → Users → Add user → Create new user. 이메일 칸에 `<아이디 소문자>@id.minkyulabs.com`(예: `1000pro@id.minkyulabs.com`), 비밀번호, **Auto Confirm User** 켜기.
2. 3절 2단계처럼 UID를 `fps_admins`에 넣는다.
3. Cloudflare Access를 켜 두었다면 이 주소로는 Access 일회용 코드 메일을 받을 수 없다. 그 사람의 진짜 메일을 Access 허용 목록에 넣는다.
4. 계정 이메일을 바꾸는 대신 옛 계정을 지우고(Authentication → Users → Delete user, `fps_admins` 줄도 같이 지워진다) 새로 만든다.

## 9. 게임 속 운영자 모드 켜기 (12-04)

무엇: 콘솔 방 탭의 `운영자` 단추 → 게임 탭에서 명령 콘솔(docs/ADMIN_GUIDE.md 4.3, 설계는 docs/ADMIN_INGAME_PLAN.md 7절).
순서가 중요하다: **SQL → API Worker → 중계 Worker → 게임(머지하면 자동) → 콘솔 Pages**. 중간에 멈춰도 게임은 그대로 돈다(운영자 표만 안 나온다).

1. **SQL 0012** (Supabase SQL Editor, warhop 프로젝트): `supabase/migrations/0012_admin_op.sql` 전체를 붙여 넣고 Run.
   확인: `select version from public.fps_schema_migrations order by version desc limit 1;` → `12`
2. **API Worker** (`server/api`에서): `npx wrangler deploy`
3. **중계 Worker** (`server/relay`에서): `npx wrangler deploy`
4. **게임**: PR을 main에 합치면 GitHub Actions가 올린다.
5. **콘솔**: 저장소 맨 위에서 `npm run build:admin` → `npx wrangler pages deploy dist-admin --project-name warhop-admin --branch main`
6. **확인**: 콘솔 → 방 → `운영자` → 새 탭에서 `` ` `` → `status`가 "콘솔 탭 연결됨, 중계 서버 연결됨"이면 끝.

| 증상 | 원인 | 할 일 |
|---|---|---|
| `운영자`를 누르면 "0012를 실행해 주세요" | SQL 0012 안 함 | 1단계 |
| 게임 탭이 "관전 표가 거절됐어요" | 중계 Worker가 옛 버전(표 범위 op를 모름) | 3단계 |
| 콘솔에서 `status`가 콘솔 탭 없음 | 콘솔 Pages가 옛 버전(COOP가 연결을 끊음), 또는 콘솔 탭을 닫음/로그아웃 | 5단계, 콘솔 탭을 열어 둔 채로 |
| `kick`이 no_target | 그 사람이 이미 나감 | `players`로 다시 확인 |

되돌리기: 콘솔 Pages를 이전 배포로(Cloudflare 대시보드 → warhop-admin → Deployments → 이전 것 Rollback). 중계 Worker는 `npx wrangler rollback`(server/relay).
