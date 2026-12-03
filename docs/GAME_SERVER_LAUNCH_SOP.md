<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 방장 판정을 AWS EC2 서버 판정으로 바꾸는 전체 순서(SOP). 소유자가 위에서 아래로 따라 하면 서버가 켜지게, 단계마다 무엇을 왜 하는지,
           모든 명령, 모든 값과 그 값이 어디서 오는지, 끝난 뒤 확인할 것, 실패하면 할 일을 적는다. 클라우드 용어는 처음 나올 때 한 줄로 풀이한다.
           계획·결정 이유는 docs/SERVER_AUTHORITY_PLAN.md.
-->
# 게임 서버 켜기: 방장 판정 → 서버 판정 (따라 하기)

**읽는 법**

- 위에서 아래로 한 단계씩. 단계마다 ① 무엇을 왜 ② 필요한 값 ③ 명령(한 줄씩 복사해 붙여 넣기) ④ **확인**(이렇게 보이면 성공) ⑤ 안 되면(표) 순서다.
- ☐ = 소유자가 할 일, ⚙ = 개발 쪽(이 저장소 작업자)이 할 일.
- 명령은 **PowerShell**(윈도우 시작 → "PowerShell")에 붙여 넣는다. `sh`라고 적힌 칸만 서버 안에서 친다(F단계에서 들어가는 법을 적었다).
- 명령 안의 `<…>`는 표에 적힌 실제 값으로 바꾼다. `<`와 `>`도 지운다.
- **비밀 값**(🔒 표시)은 화면 캡처·채팅·메모·저장소 어디에도 남기지 않는다.
- 막히면 그 단계에서 멈추고 실패 표(맨 아래)를 본다. 다음 단계로 건너뛰지 않는다.
- 이 SOP의 어떤 단계도 지금 게임을 멈추지 않는다. 마지막 J단계에서 비율을 올리기 전까지 모든 사람은 지금처럼 방장 판정으로 논다.

## 0. 한눈에

| 항목 | 내용 |
|---|---|
| 왜 | 지금은 **방장 브라우저**가 명중·킬·승패를 판정하고 포인트도 브라우저가 적는다. 방장 코드를 고치면 결과를 바꿀 수 있다 |
| 바뀌는 것 | 브라우저는 **입력만** 보내고, 서울의 게임 서버가 초당 30번 판정한다. 경기가 끝나면 서버가 결과에 **서명**해 API로 보내고 API가 포인트를 준다 |
| 서버가 판정하는 모드 | 1차: **개인전**. 좀비·팀전·폭파·거점·인식표는 지금처럼 방장 판정(다음 작업) |
| 그대로인 것 | 사이트(Cloudflare Pages), 로비·방 목록(중계 Worker), 로그인·결제(API Worker), DB(Supabase), DNS(Cloudflare) |
| 코드 | `feature/server-authority-ready` 브랜치에 모두 합쳐 시험함. **terraform과 EC2는 실제로 한 번도 실행해 본 적이 없다** → 첫 실행에서 고칠 일이 생길 수 있다(그때 오류 전체를 ⚙에게) |
| 시간 | 손 작업 약 4~6시간 + 비율 올리며 지켜보기 4~5일 |
| 비용 | 월 약 $20부터(서버 $15, 고정 IP $3.65, 디스크 $1) + 송신량. 지금 사용자 수면 약 $21. AWS 지원금에서 먼저 빠진다 |

## 1. 트래픽이 오가는 길

```
① 이름 묻기   브라우저 ── "warhop-game.minkyulabs.com 어디야?" ──▶ Cloudflare DNS (전화번호부)
              브라우저 ◀── "EC2 고정 IP" ────────────────────────

② 경기        브라우저 ══ wss://warhop-game.minkyulabs.com/room/<방> ══▶ EC2 서울
                 보냄: 입력(이동 키, 조준, 발사)                       ├ 보안 그룹: 80·443만 열림 (22번 닫힘)
                 받음: 초당 30번 판 상태                              ├ Caddy: HTTPS 인증서 자동, 443 → Node
                                                                     └ Node 게임 서버 2개(CPU 수만큼): 판정

③ 결과        EC2 ── 서명한 경기 결과 ──▶ API Worker /v1/match-result ──▶ DB: 결과 장부 + 포인트

④ 측정        EC2 ── 60초마다 방·사람·틱 시간 ──▶ CloudWatch ── 경보 ──▶ 메일
```

로비(방 목록·방 만들기)는 지금처럼 중계 Worker로 가고, **방에 들어가 경기를 하는 동안만** EC2로 간다.

## 2. 용어 (처음 보는 말은 여기서)

| 말 | 한 줄 뜻 |
|---|---|
| 서버 판정(권위 서버) | 맞았는지·죽었는지를 서버가 정하는 방식. 브라우저가 거짓말해도 소용없다 |
| AWS | 아마존의 클라우드. 컴퓨터·저장소를 빌려 쓰고 쓴 만큼 낸다 |
| 리전 | AWS 데이터센터가 있는 지역. 우리는 서울 `ap-northeast-2` |
| IAM Identity Center / SSO 프로필 | AWS에 비밀 키 없이 브라우저 로그인으로 들어가는 방법. 이 PC의 프로필 이름은 `minkyu` |
| EC2 | AWS의 가상 컴퓨터. 서울 `t4g.small`(CPU 2개, 메모리 2 GB) 한 대 |
| 고정 IP(EIP) | 서버를 껐다 켜도 바뀌지 않는 인터넷 주소. DNS가 이것을 가리킨다 |
| 보안 그룹 | EC2 앞의 방화벽. 80(인증서 확인)·443(게임)만 연다 |
| Caddy | 서버 앞 문지기 프로그램. HTTPS 인증서를 알아서 받고 바깥 접속을 Node로 넘긴다 |
| terraform | "서버·방화벽·경보를 이렇게 만들어라"를 적은 파일(`infra/aws/*.tf`)대로 AWS에 실제로 만들어 주는 도구. `plan`은 미리 보기, `apply`는 실행 |
| tfvars | terraform에 넣는 값 파일(`infra/aws/terraform.tfvars`). 내 메일 같은 값이 있어 저장소에 올리지 않는다 |
| tfstate | terraform이 "무엇을 만들었는지" 기억하는 파일. 잃어버리면 나중에 지우기 어렵다 → 백업 |
| SSM Session Manager | 22번 포트(SSH) 없이 터미널로 서버에 들어가는 AWS 기능 |
| SSM Parameter Store | AWS의 비밀 값 보관함. 서버가 켜질 때 여기서 비밀을 읽는다 |
| 서명 비밀 `GAME_RESULT_SECRET` 🔒 | 게임 서버와 API만 아는 열쇠. 결과에 도장을 찍어 API가 "진짜 우리 서버가 보낸 결과"인지 안다 |
| Worker / wrangler | Cloudflare에서 도는 작은 서버(`skala-api`, `skala-relay`)와 그것을 올리는 명령 도구 |
| 마이그레이션(번호 SQL) | DB 표를 바꾸는 SQL을 `0001`, `0002` 순서대로 한 번씩 적용하는 방식. 어디까지 했는지 DB에 기록이 남는다 |
| Origin(출처) | 브라우저가 "나는 이 사이트에서 왔다"고 밝히는 주소. 서버는 우리 사이트·CrazyGames에서 온 접속만 받는다 |
| 비율(rollout) | 새 방 중 몇 %를 서버 판정으로 보낼지. 서버 안 `/etc/fps/rollout.json`, 서버가 5초마다 다시 읽는다 |
| 끄는 스위치 | 비율 파일의 `"accepting": false`. 새 방은 모두 방장 판정으로 돌아간다(진행 중 경기는 끝까지) |
| GitHub Actions / 태그 배포 | GitHub가 대신 돌려 주는 작업. `game-server-v1.0.1` 같은 이름표(태그)를 올리면 서버 프로그램을 끊김 없이 새 버전으로 바꾼다 |
| OIDC | GitHub Actions가 비밀 키 없이 "이 저장소에서 왔다"는 증명으로 AWS에 들어가는 방식 |
| CloudWatch | AWS의 지표·경보. 틱 p95(판정 한 번에 걸린 시간 중 느린 5%)가 33 ms를 넘으면 메일 |
| SNS | AWS가 경보 메일을 보내는 우체국. 처음 한 번 "구독 확인" 메일을 눌러야 한다 |
| 송신(egress) | AWS에서 인터넷으로 나가는 데이터. 게임 서버 비용의 대부분 |

## 3. 값 지도 (모든 값과 어디서 오는지)

| 값 | 실제 값 / 어디서 얻나 | 어디에 쓰나 | 비밀? |
|---|---|---|---|
| 저장소 | `Warhop-fps/app` (GitHub 조직) | `gh` 명령, terraform `github_repository`(기본값) | 아님 |
| 사이트 주소 | `https://warhop.minkyulabs.com` (지금 운영 주소) | terraform `domain`, `allowed_origins` | 아님 |
| 게임 서버 주소 | `warhop-game.minkyulabs.com` (새로 만든다. 다른 이름을 원하면 이 표부터 바꾼다) | terraform `game_server_host`, DNS A 기록, `js/config.js` `gameServer.url` | 아님 |
| CrazyGames 출처 | 한 단어 `crazygames` → 서버가 `https://*.game-files.crazygames.com`, `https://www.crazygames.com`, `https://crazygames.com`으로 펼친다 | terraform `allowed_origins` | 아님 |
| AWS 프로필 | `minkyu` (`docs/AWS_SETUP_SOP.md`에서 만든 것) | 모든 `aws`·`terraform` 명령 앞 `$env:AWS_PROFILE` | 아님 |
| AWS 리전 | `ap-northeast-2` (서울) | 명령의 `--region` | 아님 |
| 서명 비밀 🔒 | C단계에서 이 PC가 무작위로 만든다(64글자) | SSM `/warhop/game/GAME_RESULT_SECRET` + API Worker secret | **비밀** |
| 경보 메일 | 소유자 메일 주소 | terraform `budget_email` | 저장소에 쓰지 않는다 |
| 첫 배포 태그 | `game-server-v1.0.0` (D-1에서 만든다) | terraform `repo_ref` | 아님 |
| OIDC 공급자 ARN | AWS 콘솔 → IAM → 자격 증명 공급자 → `token.actions.githubusercontent.com` 줄의 ARN. **없으면 빈 칸 `""`**(terraform이 만든다) | terraform `github_oidc_provider_arn` | 아님 |
| `public_ip`, `instance_id`, `deploy_role_arn`, `deploy_document_name`, `game_server_url` | D-4의 `terraform output`이 찍어 준다 | E(DNS), F(접속), G(GitHub 변수) | 아님 |
| 결과 받는 주소 | `https://warhop-api.minkyulabs.com/v1/match-result` (terraform 기본값, 바꿀 필요 없음) | 게임 서버 | 아님 |
| Supabase 게임 프로젝트 | 대시보드에서 `js/config.js`의 `supabase.url`과 같은 프로젝트 | B단계 SQL | 아님 |

## 4. 순서와 시간

| # | 단계 | 누가 | 시간 |
|---|---|---|---|
| 0 | 준비물 확인 | ☐ | 15분 |
| A | 브랜치 하나 PR 머지 | ⚙ PR / ☐ 머지 | 30분 |
| B | DB 마이그레이션 0001~0003 | ☐ | 30분 |
| C | 서명 비밀 만들기 → AWS·Worker에 넣기 → Worker 재배포 | ☐ | 20분 |
| D | terraform으로 EC2 만들기 | ☐ | 40분 |
| E | DNS 기록, 경보 메일 구독 | ☐ | 10분 + 전파 대기 |
| F | 서버 안·바깥 확인 | ☐ | 15분 |
| G | GitHub 변수, 태그 배포 시험 | ☐ | 20분 |
| H | 봇 부하 시험 | ⚙ | 30분 |
| I | 게임 화면에 서버 주소 연결 → 사이트 배포 | ⚙ PR / ☐ 머지·배포 | 30분 |
| J | 비율 0(그림자) → 10% → 50% → 100% | ☐ | 4~5일 지켜보기 |

---

## 0. ☐ 준비물 확인 (15분)

**무엇을 왜**: 명령 도구 네 개와 AWS 로그인이 되어 있어야 한다. 설치는 `docs/AWS_SETUP_SOP.md`(winget으로 공식 설치).

```powershell
aws --version
```

```powershell
terraform -version
```

```powershell
gh --version
```

```powershell
node --version
```

**확인**: 네 줄 모두 버전 숫자가 나온다(node는 `v20` 이상). "인식되지 않습니다"가 나오면 `docs/AWS_SETUP_SOP.md`의 설치 절을 한다.

AWS 로그인(8시간마다 다시):

```powershell
aws sso login --profile minkyu
```

```powershell
$env:AWS_PROFILE = 'minkyu'
```

```powershell
aws sts get-caller-identity
```

**확인**: `"Account": "12자리 숫자"`가 나온다. PowerShell 창을 새로 열 때마다 `$env:AWS_PROFILE = 'minkyu'`를 다시 친다.

`docs/AWS_LAUNCH_SOP.md`의 1단계(지원금 확인·루트 MFA·예산 경보)를 아직 안 했다면 먼저 한다.

## A. ⚙☐ 브랜치 하나 머지 (30분)

**무엇을 왜**: 예전에는 브랜치 8개를 차례로 머지하는 계획이었다. 지금은 ⚙가 최신 main 위에 한 브랜치로 합쳐 시험을 끝냈다.

| 들어 있는 것 | 예전 브랜치 |
|---|---|
| PR 자동 검사, 번호 마이그레이션 0001·0002, 사용 기록 API | `feature/ops-foundation` |
| 서명 결과 API `/v1/match-result`, 마이그레이션 0003 | `feature/signed-results` |
| 게임 서버 `server/`(판정, 지연 보정, 부하 도구) | `feature/game-server` |
| 게임 화면이 서버에 붙는 코드, 비율·끄는 스위치 | `feature/server-rollout` |
| EC2 terraform, 무중단 배포, CloudWatch | `feature/game-server-deploy` |
| 좀비 화면 없이 돌리기, 게임 서버 좀비 방 | `feature/horde-headless`, `feature/horde-server` |
| CrazyGames 출처 허용, 치트 시험, 가짜 판정 프레임 막기 | 이 브랜치에서 더함 |

사이트는 Cloudflare Pages를 그대로 쓴다(2026-12-03 확정). CloudFront 이전 코드는 한때 main에 들어왔다가 지웠다(`docs/PRODUCT_PLAN.md` 6절).

1. ⚙: `feature/server-authority-ready`를 올리고 PR을 연다.
2. ☐: GitHub → `Warhop-fps/app` → **Pull requests** → 그 PR → **Files changed**를 훑고 → **Checks**가 모두 초록인지 → **Merge pull request** → **Confirm merge**.

**확인**: 머지 뒤 사이트 자동 배포가 끝나면 게임이 **지금과 똑같이** 돈다(서버 주소가 비어 있어 모두 방장 판정). 개인전 한 판을 해 본다.

## B. ☐ DB 마이그레이션 (30분)

**무엇을 왜**: 경기 결과 장부 표와 "결과를 받으면 포인트를 넣는 함수"를 DB에 만든다. 자세한 설명: `docs/DB_MIGRATION_SOP.md`.

**값**: Supabase 게임 프로젝트(값 지도). SQL 파일은 저장소의 `supabase/migrations/`.

1. 최신 main 받기:

```powershell
cd E:\jobFolder\skala-data\team-project\fps
```

```powershell
git switch main
```

```powershell
git pull --ff-only
```

2. Supabase 대시보드 → 게임 프로젝트(warhop, 주소 `zqlsrkxxibfnsfahkogn`) → 왼쪽 **SQL Editor** → **New query**.
3. 먼저 **무엇이 이미 들어 있는지** 본다(읽기만 한다):

```sql
select
  (select string_agg(version::text, ',' order by version) from public.fps_schema_migrations) as "기록된 번호",
  to_regclass('public.fps_players') is not null        as "0001 기준선",
  to_regclass('public.fps_events') is not null         as "0002 사용기록",
  to_regclass('public.fps_match_results') is not null  as "0003 경기결과",
  to_regclass('public.fps_admins') is not null         as "0005 관리콘솔";
```

| 결과 | 뜻 | 할 일 |
|---|---|---|
| `fps_schema_migrations` 표가 없다는 오류 | DB를 번호 체계 이전 `schema.sql`로 만들었다 | `0001_baseline.sql`의 `create table if not exists public.fps_schema_migrations …` 세 문장만 먼저 실행하고 3을 다시 |
| "0001 기준선" `true`인데 기록에 1이 없다 | 내용은 있고 기록만 빠졌다(warhop이 이 경우, 12-03) | 4-가 |
| "0001 기준선" `false` | 빈 DB | 4-나 |

4-가. **0001 파일 전체는 실행하지 않는다.** 0001은 포인트 저장·가격표 함수를 11-23 버전으로 다시 쓰므로, 뒤에 바뀐 함수(예: 0004 대원)가 있으면 되돌아간다. 기록 한 줄만 넣는다:

```sql
insert into public.fps_schema_migrations (version, name) values (1, 'baseline') on conflict (version) do nothing;
```

4-나. `supabase\migrations\0001_baseline.sql`을 메모장으로 열어 **전체** 복사 → 붙여 넣기 → **Run**.

5. **New query**로 `0002_events.sql` 전체 → **Run**. (기록에 2가 이미 있으면 건너뛴다.)
6. **New query**로 `0003_match_results.sql` 전체 → **Run**. (기록에 3이 이미 있으면 건너뛴다.)

**확인**: 모두 `Success. No rows returned`. 이어서:

```sql
select version, name from public.fps_schema_migrations order by version;
```

`1 baseline`, `2 events`, `3 match_results`가 있으면 성공. `5 admin_console`이 함께 있어도 정상이고, 4는 비어 있어도 된다(대원 꾸미기 브랜치가 머지될 때 그 파일만 실행). warhop은 12-03에 1·2·3·5 네 줄로 끝냈다.

```sql
select count(*) from public.fps_match_results;
```

`0`이면 성공(아직 경기 결과가 없다).

## C. ☐ 서명 비밀 (20분)

**무엇을 왜**: 게임 서버와 API Worker가 같은 비밀을 나눠 가진다. 같은 값을 **두 곳**(AWS SSM, API Worker)에 넣는다. 자세한 설명: `docs/GAME_RESULT_SECRET_SOP.md`.

1. 비밀 만들기(화면에 안 보이게 변수에만):

```powershell
$secret = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**확인**: 아무것도 안 나오면 정상.

2. AWS 보관함에 넣기:

```powershell
aws ssm put-parameter --region ap-northeast-2 --name /warhop/game/GAME_RESULT_SECRET --type SecureString --value $secret
```

**확인**: `"Version": 1`이 보인다.

3. API Worker에 넣기(이 PC는 wrangler 로그인이 되어 있다):

```powershell
cd E:\jobFolder\skala-data\team-project\fps\server\api
```

```powershell
npm ci
```

```powershell
$secret | npx wrangler secret put GAME_RESULT_SECRET
```

**확인**: `Success! Uploaded secret GAME_RESULT_SECRET`.

4. 변수 지우기(화면 기록에 남지 않게):

```powershell
Remove-Variable secret
```

5. API Worker 다시 배포(`/v1/match-result`가 켜진다):

```powershell
npx wrangler deploy
```

```powershell
cd E:\jobFolder\skala-data\team-project\fps
```

**확인**: 배포 끝에 `warhop-api.minkyulabs.com`이 보인다. 이어서 서명 없는 요청을 보내 본다:

```powershell
curl.exe -s -X POST https://warhop-api.minkyulabs.com/v1/match-result -H "content-type: application/json" -d "{}"
```

`BAD_REQUEST`가 들어 있으면 정상(서명 없는 결과를 거절한다). `not_found`면 5번 배포가 안 된 것.

## D. ☐ EC2 만들기 (40분)

**무엇을 왜**: terraform이 서버 한 대, 고정 IP, 방화벽, 비밀을 읽을 권한, 경보, 예산 알림, 배포용 역할을 만든다. 자세한 설명: `infra/aws/README.md`, `docs/GAME_SERVER_DEPLOY_SOP.md`.

1. 첫 배포 태그(서버가 처음 켜질 때 이 버전의 코드를 받는다):

```powershell
git switch main
```

```powershell
git pull --ff-only
```

```powershell
git tag -a game-server-v1.0.0 -m "game server 1.0.0"
```

```powershell
git push origin game-server-v1.0.0
```

**확인**: GitHub → Actions → **Deploy game server**가 "변수가 없어 건너뜀" 안내와 함께 초록으로 끝난다(아직 서버가 없으니 정상).

2. 값 파일: 메모장으로 `E:\jobFolder\skala-data\team-project\fps\infra\aws\terraform.tfvars`를 새로 만들어 아래를 붙여 넣고 `<…>`를 바꾼 뒤 저장한다. (이 파일은 `.gitignore`에 있어 저장소에 올라가지 않는다.)

```hcl
domain                   = "warhop.minkyulabs.com"
game_server_host         = "warhop-game.minkyulabs.com"
allowed_origins          = "https://warhop.minkyulabs.com,crazygames"
budget_email             = "<경보 받을 메일>"
repo_ref                 = "game-server-v1.0.0"
github_oidc_provider_arn = "<값 지도의 OIDC 공급자 ARN. 없으면 빈 따옴표 두 개>"
```

| 줄 | 값이 어디서 | 왜 |
|---|---|---|
| `domain` | 지금 사이트 주소 | 이름표·기본값 계산용 |
| `game_server_host` | 값 지도 | Caddy가 이 이름으로 HTTPS 인증서를 받는다 |
| `allowed_origins` | 사이트 주소 + `crazygames` | 이 출처에서 온 브라우저만 받는다. `*` 한 글자는 terraform이 거절한다 |
| `budget_email` | 소유자 메일 | 예산·경보 메일 |
| `repo_ref` | D-1의 태그 | 서버가 받을 코드 버전 |
| `github_oidc_provider_arn` | IAM 콘솔 | 이미 있으면 같은 것을 두 번 만들지 않게 |

3. 미리 보기:

```powershell
terraform -chdir=infra/aws init
```

**확인**: `Terraform has been successfully initialized!`

```powershell
terraform -chdir=infra/aws plan "-out=launch.tfplan"
```

**확인**: 끝 줄 `Plan: N to add, 0 to change, 0 to destroy.` → **destroy가 0인지 꼭 본다.** 목록에 `aws_instance.game`, `aws_eip.game`, `aws_budgets_budget.monthly`, 경보들이 보인다. destroy가 1 이상이면 **멈추고** ⚙에게.

4. 실행 바로 전에 **손으로 만든 예산 지우기**: terraform이 같은 이름 `warhop-monthly`(이름 앞부분 `project` = `warhop`)로 $40 예산을 만든다. 이름이 겹치면 apply가 `DuplicateRecordException`으로 멈추므로, `docs/AWS_LAUNCH_SOP.md`에서 손으로 만든 `warhop-monthly`가 있으면 AWS 콘솔 → **결제 및 비용 관리** → **예산** → `warhop-monthly` → **삭제**. 몇 분 뒤 terraform이 같은 경보를 다시 만든다.

```powershell
aws budgets describe-budgets --account-id (aws sts get-caller-identity --query Account --output text) --query "Budgets[].BudgetName" --output text
```

**확인**: 아무것도 안 나오면 지워진 것이다. 이어서 실행:

```powershell
terraform -chdir=infra/aws apply launch.tfplan
```

**확인**: `Apply complete! Resources: N added, 0 changed, 0 destroyed.`

```powershell
terraform -chdir=infra/aws output
```

**확인**: `public_ip`, `instance_id`, `deploy_role_arn`, `deploy_document_name`, `game_server_url`이 찍힌다. 메모장에 적는다(비밀 아님). `infra\aws\terraform.tfstate` 파일은 개인 백업 폴더(예: `E:\backup\warhop\`)에 복사한다.

5. 예산 다시 확인: 4의 `aws budgets describe-budgets` 명령을 한 번 더 → `warhop-monthly`가 보이면 terraform이 만든 예산이다. 같은 이름의 메일 구독 확인은 E단계에서 한다.

## E. ☐ DNS와 메일 (10분)

**무엇을 왜**: `warhop-game.minkyulabs.com`이 서버 고정 IP를 가리키게 하고, 경보 메일을 받겠다고 확인한다.

1. Cloudflare 대시보드 → **minkyulabs.com** → **DNS** → **Records** → **Add record**:
   - Type `A`, Name `warhop-game`, IPv4 address = D-4의 `public_ip`
   - Proxy status: **DNS only(회색 구름)** ← 주황 구름이면 Cloudflare 인증서와 Caddy 인증서가 겹쳐 접속이 깨진다
   - **Save**
2. 메일함에서 "AWS Notification - Subscription Confirmation" 메일 → **Confirm subscription**.

**확인**:

```powershell
nslookup warhop-game.minkyulabs.com 1.1.1.1
```

`Address:` 줄이 `public_ip`와 같으면 성공(몇 분 걸릴 수 있다).

## F. ☐ 서버 확인 (15분)

**무엇을 왜**: 서버가 켜지면서 코드를 받고, 비밀을 읽고, 게임 서버 두 개와 Caddy를 띄웠는지 본다.

1. 서버에 들어가기(SSM, 22번 포트 없이):

```powershell
aws ssm start-session --target <instance_id> --region ap-northeast-2
```

**확인**: `Starting session with SessionId…` 뒤 `sh-5.2$` 같은 줄이 나온다. (`SessionManagerPlugin is not found`면 `docs/AWS_SETUP_SOP.md`의 Session Manager 플러그인 설치.)

2. 안에서 한 줄씩:

```sh
sudo cloud-init status --wait
```

```sh
systemctl status caddy fps-secrets 'fps-game@*' --no-pager
```

```sh
curl -s http://127.0.0.1:8801/healthz
```

```sh
cat /etc/fps/rollout.json
```

| 확인 | 성공 모습 |
|---|---|
| cloud-init | `status: done` (첫 부팅 5~10분) |
| `fps-game@a1`, `fps-game@a2`, `caddy` | `active (running)` |
| `/healthz` | `{"ok":true,...}` |
| 비율 파일 | `{"ratio":0,"accepting":true}` ← 처음에는 0%(아무도 안 온다) |

3. `exit`로 나와서 바깥에서:

```powershell
curl.exe -s https://warhop-game.minkyulabs.com/healthz
```

```powershell
curl.exe -s https://warhop-game.minkyulabs.com/rollout
```

**확인**: `/healthz`는 `{"ok":true,...}`, `/rollout`은 `"accepting":false,"ratio":0,"why":"off"`(비율 0이라 받지 않음 = 정상). 인증서 오류면 DNS 전파를 몇 분 기다린 뒤 다시.

## G. ☐ 자동 배포 연결 (20분)

**무엇을 왜**: 이후 서버 코드를 바꾸면 태그 하나로 끊김 없이 배포되게 GitHub에 서버 정보를 알려 준다. 자세한 설명: `docs/GAME_SERVER_DEPLOY_SOP.md` 4.5~4.6.

```powershell
gh variable set AWS_GAME_DEPLOY_ROLE_ARN --repo Warhop-fps/app --body "<deploy_role_arn>"
```

```powershell
gh variable set GAME_SERVER_INSTANCE_ID --repo Warhop-fps/app --body "<instance_id>"
```

```powershell
gh variable set GAME_SERVER_DEPLOY_DOCUMENT --repo Warhop-fps/app --body "<deploy_document_name>"
```

```powershell
gh variable set GAME_SERVER_URL --repo Warhop-fps/app --body "https://warhop-game.minkyulabs.com"
```

**확인**:

```powershell
gh variable list --repo Warhop-fps/app
```

네 줄이 보인다. 시험 배포:

```powershell
git tag -a game-server-v1.0.1 -m "game server 1.0.1"
```

```powershell
git push origin game-server-v1.0.1
```

```powershell
gh run watch --repo Warhop-fps/app
```

**확인**: 검사 → OIDC → SSM 배포(`[deploy] 완료`) → 바깥 `/healthz`가 모두 초록. 이제 서버 코드를 바꾸면 **태그 하나로** 무중단 배포된다.

## H. ⚙ 봇 부하 시험 (30분)

**무엇을 왜**: 사람이 오기 전에 가짜 플레이어로 서버 한 대가 몇 명까지 버티는지 잰다. 비율이 0이라 실제 사용자 영향이 없다. 사람 적은 시간에 한다.

⚙가 이 PC에서:

```powershell
npm run server:install
```

```powershell
npm run server:ramp -- --url wss://warhop-game.minkyulabs.com --steps 1,2,4 --seconds 90
```

**확인**: 표의 틱 p95가 15 ms 아래, CPU 70% 아래. 마지막 줄의 "운영 상한"을 ☐에게 알린다.

서버는 한 IP에서 동시 접속 32개·열린 방 4개까지만 받는다(기본값). 그래서 이 PC 하나로는 4방 × 8명 = 32명까지 잴 수 있다(위 명령이 그 범위). 더 크게 재려면 ⚙가 시험하는 동안만 `--max-per-ip`·`--max-rooms-per-ip`를 올린 설정으로 배포하고, 끝나면 되돌린다. 계획과 통과 기준: `docs/SERVER_AUTHORITY_PLAN.md` 7절.

## I. ⚙☐ 게임 화면에 서버 주소 연결 (30분)

**무엇을 왜**: 사이트의 `js/config.js`에 서버 주소를 넣고, 브라우저 보안 규칙(CSP)이 그 주소로 접속을 허락하게 한다.

1. ⚙:

```powershell
node tools/set-domain.mjs --game-server warhop-game.minkyulabs.com
```

`js/config.js`의 `gameServer.url`과 `index.html`·`_headers`의 `connect-src`가 함께 바뀐다 → `npm run check` → PR.

2. ☐: PR 머지 → 사이트 자동 배포(Cloudflare Pages, `docs/AWS_LAUNCH_SOP.md` 4절).
3. CrazyGames 빌드도 같은 주소를 쓰려면 ⚙가 `npm run build:crazygames`로 새 묶음을 만들고 ☐가 CrazyGames 개발자 포털에 올린다(`docs/PORTAL.md`).

**확인**: 배포된 사이트 주소 뒤에 `?server=1`을 붙여 연다 → 멀티 → 개인전 방 → 다른 기기(또는 시크릿 창)로 참가 → 시작. 경기가 되고, 채팅에 "방장이 판정" 안내가 **없으면** 서버 판정이다. 이 시점에도 비율이 0이라 `?server=1`이 없는 사람은 아무도 서버로 가지 않는다.

## J. ☐ 비율 올리기 (4~5일)

**무엇을 왜**: 조금씩 사람을 서버 판정으로 보내며 지켜본다. 자세한 설명: `docs/SERVER_ROLLOUT_SOP.md`, 기준: `docs/SERVER_AUTHORITY_PLAN.md` 5절.

비율 바꾸기는 F-1처럼 서버에 들어가서 한 줄:

```sh
echo '{"ratio":0.1,"accepting":true}' | sudo tee /etc/fps/rollout.json
```

(`0.1` 자리만 바꾼다.) **확인**: 5초 뒤 바깥에서 `curl.exe -s https://warhop-game.minkyulabs.com/rollout` → `"ratio":0.1,"accepting":true`.

| 단계 | 비율 | 확인 | 다음으로 가는 기준 |
|---|---|---|---|
| J1 그림자 | `0` | `?server=1`로 소유자·팀원이 개인전 10판 이상 | 화면 결과 = DB 결과 장부, 경기 뒤 포인트 들어옴, 경보 없음 |
| J2 | `0.1` | CloudWatch `Players`·`TickP95Ms`, 건의함 | 하루 동안 경보·불만 없음 |
| J3 | `0.5` | 같음 | 하루 동안 경보·불만 없음 |
| J4 | `1` | 같음 | 일주일 |

DB 결과 장부 보기(Supabase SQL Editor):

```sql
select result_id, mode, map, jsonb_array_length(players) as n, received_at from public.fps_match_results order by received_at desc limit 10;
```

**문제가 생기면 즉시 (끄는 스위치):**

```sh
echo '{"ratio":0,"accepting":false}' | sudo tee /etc/fps/rollout.json
```

5초 안에 새 방은 모두 방장 판정으로 돌아간다. 진행 중 경기는 끝까지 간다.

**지표는 어디서 보나:**

| 무엇 | 어디 |
|---|---|
| 방 수·접속자·틱 p95·건강 | AWS 콘솔 → CloudWatch → 지표 → `Warhop/GameServer` |
| 경보 상태 | CloudWatch → 경보 (`warhop-game-healthz`, `-tick-p95`, CPU, 상태 검사) |
| 결과 전송 수 | `curl.exe -s https://warhop-game.minkyulabs.com/healthz`의 `results`(posted·retry·rejected·gaveUp) |
| 나가는 트래픽(비용) | CloudWatch → EC2 지표 `NetworkOut`, 결제 → 비용 탐색기 |
| API 호출 수 | Cloudflare 대시보드 → Workers → `skala-api` → Metrics |

## K. 그다음 (이 SOP 밖)

1. 개인전 포인트를 **서버 결과로만** 받게 적립 RPC를 닫는다(CrazyGames 새 빌드가 올라간 뒤, `docs/SERVER_AUTHORITY_PLAN.md` 5.5절).
2. 좀비 서버 방을 화면에 붙이고, 팀전·폭파·거점·인식표를 서버 판정으로(개발).
3. 나머지 DB 직접 호출을 API 뒤로(`docs/AWS_LAUNCH_SOP.md` 9절 M0~M6).

---

## 실패 표

| 증상 | 원인 | 할 일 |
|---|---|---|
| `aws`·`terraform`·`gh`가 "인식되지 않습니다" | 설치 안 됨 / 창을 새로 안 엶 | `docs/AWS_SETUP_SOP.md` 설치 → PowerShell 새 창 |
| `ExpiredToken`, `The SSO session ... has expired` | 로그인 8시간 지남 | `aws sso login --profile minkyu`, `$env:AWS_PROFILE = 'minkyu'` |
| B에서 `relation ... already exists` 오류 | 같은 파일을 두 번 실행(대부분 무해) / 다른 프로젝트 | 프로젝트 주소가 `js/config.js`와 같은지, `fps_schema_migrations` 확인 쿼리 결과를 ⚙에게 |
| C-3 `Not logged in` | wrangler 로그인 풀림 | `npx wrangler login` → 다시 |
| C 확인에서 `not_found` | Worker 재배포(C-5) 안 됨 | C-5 다시 |
| plan에 `destroy` 1 이상 | 폴더·값 오타 / 예전 state | **apply하지 않고** 화면 전체를 ⚙에게 |
| apply 중 `DuplicateRecordException` … `warhop-monthly` | 손으로 만든 예산이 남아 있다 | D-4의 예산 삭제 → `terraform -chdir=infra/aws plan "-out=launch.tfplan"` → apply 다시(이미 만든 것은 이어서 만든다) |
| `EntityAlreadyExists ... oidc-provider` | OIDC 공급자가 이미 있음 | ARN을 `terraform.tfvars`의 `github_oidc_provider_arn`에 넣고 D-3 다시 |
| `allowed_origins는 쉼표로 구분한 주소 목록` 오류 | tfvars의 출처 값에 공백·`*` 한 글자 | D-2의 값을 그대로 복사 |
| apply 중 오류(권한·이름·AMI 등) | 첫 실행 | 오류 전체를 복사해 ⚙에게. 이미 만들어진 것은 다시 apply하면 이어서 만든다 |
| `start-session`에서 `TargetNotConnected` | 서버가 막 켜짐 | 5분 뒤 다시 |
| cloud-init이 `error` | 첫 부팅 스크립트 실패 | 서버 안 `sudo tail -n 80 /var/log/cloud-init-output.log`를 ⚙에게 |
| 서버 로그에 `비밀 값을 읽지 못했습니다` | C-2 안 함·이름 오타 | C-2 다시, 이름 `/warhop/game/GAME_RESULT_SECRET` 확인 → 서버 안 `sudo systemctl restart fps-secrets 'fps-game@*'` |
| 서버가 시작하자마자 꺼짐, 로그 `허용 Origin:` | 출처 값이 너무 넓거나 형식 오류 | tfvars `allowed_origins` 확인(D-2) → plan/apply |
| 바깥 `/healthz`만 실패 | DNS 미전파·주황 구름·인증서 대기 | E 다시 확인, 서버 안 `sudo systemctl restart caddy` |
| `?server=1`인데 방장 판정 안내가 뜸 | I가 사이트에 아직 안 올라감 / 서버 `accepting:false` / CSP | 사이트 `js/config.js`에 서버 주소가 있는지, `/rollout` 값, 브라우저 콘솔(F12)의 빨간 줄을 ⚙에게 |
| 브라우저 콘솔 `403`·`origin` | 사이트 주소가 `allowed_origins`에 없음(예: `www.` 붙은 주소) | D-2 값에 그 주소 추가 → plan/apply(**서버가 새로 만들어질 수 있다**: 사람 적은 시간에, 그 뒤 G의 `GAME_SERVER_INSTANCE_ID`를 새 값으로) |
| CrazyGames에서만 서버에 못 붙음 | 출처가 `game-files.crazygames.com`이 아닌 다른 주소 | 브라우저 콘솔의 Origin 값을 ⚙에게(⚙가 `server/core/origins.js`의 목록에 정확한 주소를 더한다) |
| 경기 뒤 포인트가 안 들어옴, 서버 로그 `match results disabled` | 서명 비밀 없음 | C단계 |
| 결과가 `401`/`BAD_SIGNATURE` | SSM과 Worker의 비밀 값이 다름 | C를 처음부터 다시(새 값으로 두 곳 모두) → G 태그 재배포 |
| `tick-p95` 경보 | 방·사람이 몰림 | 비율을 낮추고 ⚙와 인스턴스 크기·방 수 제한 검토 |
| 예산 경보 메일 | 송신량 증가 | 비율을 낮추고 `docs/SERVER_AUTHORITY_PLAN.md` 6.2절(Lightsail) 검토 |

## 되돌리기

| 상황 | 방법 | 시간 |
|---|---|---|
| 서버 판정이 이상함 | 끄는 스위치(J). 새 방은 모두 방장 판정 | 5초 |
| 새 서버 버전이 이상함 | 이전 태그 재배포: `gh workflow run deploy-game-server.yml --repo Warhop-fps/app --ref game-server-v1.0.0` | 5분 |
| 게임 화면 연결(I)을 빼고 싶음 | `node tools/set-domain.mjs --game-server off` PR 머지 → 사이트 배포 | 30분 |
| 서버를 아예 접기 | 끄는 스위치 → `terraform -chdir=infra/aws plan -destroy` 확인 → `terraform -chdir=infra/aws destroy` → DNS `warhop-game` 삭제 → (사이트만 남으면) 임시 예산을 다시 만든다 | 20분 |

서버를 접어도 사이트·로그인·DB·포인트는 그대로다(방장 판정으로 돌아갈 뿐).
