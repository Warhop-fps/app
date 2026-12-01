<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 방장 판정을 AWS EC2 서버 판정으로 바꾸는 전체 순서(SOP). 트래픽이 오가는 길, 용어, 값 지도, 브랜치 합치기부터 EC2 생성·DNS·비밀 값·연결·비율 켜기·측정까지 단계별 클릭·명령·성공 확인, 실패 표, 되돌리기. 단계별 세부는 원본 SOP로 안내한다.
-->
# 게임 서버를 AWS로: 방장 판정 → 서버 판정 (SOP)

위에서 아래로 따라 한다. ☐는 소유자, ⚙는 개발 쪽 일이다. 각 단계의 세부 설명이 필요하면 "원본"에 적힌 문서를 연다.

## 0. 한눈에

| 항목 | 내용 |
|---|---|
| 왜 | 지금은 **방장 브라우저**가 명중·킬·승패를 판정하고, 포인트도 브라우저가 DB에 직접 적립한다. 방장 코드를 고치면 결과를 조작할 수 있다 |
| 바뀌는 것 | 브라우저는 **입력만** 보내고, 서울 EC2의 게임 서버가 초당 30번 판정한다. 경기가 끝나면 서버가 결과에 **서명**해 API로 보내고, API가 포인트를 준다 |
| 서버 판정 모드 | 1차: **개인전**(좀비는 G2 브랜치 머지 뒤). 팀전·폭파·거점·인식표는 다음 작업 |
| 그대로인 것 | 로비·방 목록(중계 Worker), 로그인·결제(API Worker), DB(Supabase), DNS(Cloudflare) |
| 코드 | 이미 작성·시험됨(브랜치 8개). **terraform과 EC2는 실제로 한 번도 실행해 본 적이 없다** → 첫 실행에서 고칠 일이 생길 수 있다 |
| 시간 | 손 작업 약 6~8시간 + 비율 올리며 지켜보기 2~3일 |
| 비용 | 월 약 $20부터(EC2 $15, 고정 IP $3.65, 디스크 $1). 송신량에 따라 늘어난다(`docs/ORG_AWS_SOP.md` 7절) |
| 먼저 끝낼 것 | `docs/AWS_LAUNCH_SOP.md`의 1단계(크레딧·MFA·예산)와 8.1(GitHub 조직 보안). 사이트의 AWS 이전(8.3~8.5)은 같이 해도 되고 나중에 해도 된다 |

## 1. 트래픽이 오가는 길

```
① 이름 묻기   브라우저 ── "warhop-game.minkyulabs.com?" ──▶ Cloudflare DNS (전화번호부)
              브라우저 ◀── "EC2 고정 IP" ─────────────────

② 경기        브라우저 ══ wss://warhop-game.minkyulabs.com/room/<방> ══▶ EC2 서울
                 보냄: 입력(이동 키, 조준, 발사)                         ├ 보안 그룹: 80·443만 열림 (22번 닫힘)
                 받음: 초당 30번 판 상태                                ├ Caddy: HTTPS 인증서 자동, 443 → Node
                                                                       └ Node 게임 서버 2개(CPU 수만큼): 판정

③ 결과        EC2 ── 서명한 경기 결과 ──▶ API Worker /v1/match-result ──▶ DB: 결과 장부 + 포인트

④ 측정        EC2 ── 60초마다 방·사람·틱 시간 ──▶ CloudWatch ── 경보 ──▶ 메일
```

로비(방 목록·방 만들기)는 지금처럼 중계 Worker로 가고, **방에 들어가 경기를 하는 동안만** EC2로 간다.

## 2. 용어

| 말 | 뜻 |
|---|---|
| 서버 판정(권위 서버) | 맞았는지·죽었는지를 서버가 정하는 방식. 브라우저가 거짓말해도 소용없다 |
| EC2 | AWS의 가상 컴퓨터. 서울 `t4g.small`(CPU 2개, 메모리 2GB) 한 대 |
| 고정 IP(EIP) | 서버를 껐다 켜도 바뀌지 않는 주소. DNS가 이것을 가리킨다 |
| 보안 그룹 | EC2 앞의 방화벽. 80(인증서 확인)·443(게임)만 연다 |
| Caddy | 서버 앞 문지기. HTTPS 인증서를 알아서 받고 바깥 접속을 Node로 넘긴다 |
| SSM Session Manager | 22번 포트 없이 브라우저/터미널로 서버에 들어가는 AWS 기능 |
| SSM Parameter Store | AWS의 비밀 값 보관함. 서버가 켜질 때 여기서 비밀을 읽는다 |
| 서명 비밀 `GAME_RESULT_SECRET` | 게임 서버와 API만 아는 열쇠. 결과에 이 열쇠로 도장을 찍어, API가 "진짜 우리 서버가 보낸 결과"인지 확인한다 |
| 마이그레이션(번호 SQL) | DB 표를 바꾸는 SQL을 `0001`, `0002` 순서대로 적용하는 방식. 어디까지 적용했는지 기록이 남는다 |
| 비율(rollout) | 새 방 중 몇 %를 서버 판정으로 보낼지. `/etc/fps/rollout.json`, 서버가 5초마다 다시 읽는다 |
| 끄는 스위치 | 비율 파일의 `"accepting": false`. 새 방은 모두 방장 판정으로 돌아간다(진행 중 경기는 끝까지) |
| 태그 배포 | `game-server-v1.0.1` 같은 이름표를 올리면 GitHub Actions가 서버의 프로그램을 끊김 없이 새 버전으로 바꾼다 |
| CloudWatch | AWS의 지표·경보. 틱 p95(판정 한 번에 걸린 시간 중 느린 5%)가 33ms를 넘으면 메일 |

## 3. 값 지도

| 값 | 값 / 어디서 | 어디에 쓰나 | 비밀? |
|---|---|---|---|
| 게임 서버 주소 | `warhop-game.minkyulabs.com` | terraform `game_server_host`, DNS A 기록, `js/config.js` `gameServer.url` | 아님 |
| 사이트 주소(허용 Origin) | `https://warhop.minkyulabs.com`, CrazyGames `https://*.game-files.crazygames.com` | terraform `allowed_origins` | 아님 |
| AWS 프로필 | `minkyu` | 터미널 | 아님 |
| 서명 비밀 | D단계에서 직접 생성(64글자) | SSM `/skala-fps/game/GAME_RESULT_SECRET`, API Worker secret | **비밀**: 화면·채팅·파일에 남기지 않는다 |
| 경보 메일 | 소유자 메일 | terraform `budget_email` | 아님(저장소에 쓰지 않는다) |
| 첫 배포 태그 | `game-server-v1.0.0` | terraform `repo_ref` | 아님 |
| OIDC 공급자 ARN | IAM → 자격 증명 공급자 (사이트 terraform을 먼저 했으면 있음) | terraform `github_oidc_provider_arn` | 아님 |
| `public_ip`·`instance_id`·`deploy_role_arn`·`deploy_document_name` | `terraform -chdir=infra/aws output` | DNS, GitHub 변수 | 아님 |

## 4. 순서와 시간

| # | 단계 | 누가 | 시간 |
|---|---|---|---|
| A | 브랜치 8개 PR 머지 | ⚙ PR / ☐ 머지 | 2~3시간 |
| B | DB 마이그레이션 0001~0003 | ☐ | 30분 |
| C | 서명 비밀 만들기 → SSM·Worker에 넣기 → Worker 재배포 | ☐ | 20분 |
| D | terraform으로 EC2 만들기 | ☐ | 40분 |
| E | DNS `warhop-game` 기록, 경보 메일 확인 | ☐ | 10분 + 전파 대기 |
| F | 서버 안 확인, 바깥 `/healthz` | ☐ | 15분 |
| G | GitHub 변수, 태그 배포 시험 | ☐ | 20분 |
| H | 봇 부하 시험 | ⚙ | 30분 |
| I | 게임 화면에 서버 주소 연결 → 사이트 배포 | ⚙ PR / ☐ 머지·배포 | 30분 |
| J | 비율 0 → 시험 → 10% → 50% → 100% | ☐ | 2~3일 지켜보기 |

---

## A. ⚙☐ 브랜치 8개 머지 (2~3시간)

⚙가 각 브랜치를 최신 main에 맞추고, 저장소 이름(`Warhop-fps/app`)·주소 값을 고치고, `npm run check`를 통과시킨 뒤 PR을 **하나씩** 올린다. ☐는 `docs/AWS_LAUNCH_SOP.md` 4절의 방법(Files changed 훑기 → Checks 초록 → Merge → Confirm)으로 머지한다.

| 순서 | 브랜치 | 들어오는 것 |
|---|---|---|
| 1 | `feature/ops-foundation` | PR 자동 검사, 번호 마이그레이션 0001·0002, 이벤트 API |
| 2 | `feature/aws-static-hosting` | 사이트 terraform(CloudFront+S3) |
| 3 | `feature/signed-results` | 서명 결과 API `/v1/match-result`, 마이그레이션 0003 |
| 4 | `feature/game-server` | 게임 서버 `server/`(판정, 지연 보정, 부하 도구) |
| 5 | `feature/server-rollout` | 게임 화면이 서버에 붙는 코드, 비율·끄는 스위치 |
| 6 | `feature/game-server-deploy` | EC2 terraform, 무중단 배포, CloudWatch |
| 7 | `feature/horde-headless` | 좀비 모드를 화면 없이 돌리는 부분 |
| 8 | `feature/horde-server` | 좀비 방 서버 판정 |

머지만으로는 **게임이 바뀌지 않는다**(서버 주소가 비어 있어 모두 방장 판정 그대로).

⚙가 4번(`feature/game-server`)을 올릴 때 함께 고치는 것: 게임 서버의 Origin 검사가 지금은 **글자가 똑같은 주소만** 받는다. CrazyGames 주소(`https://*.game-files.crazygames.com`)를 받도록 중계 서버와 같은 하위 도메인 규칙(`://*.`)을 넣는다.

## B. ☐ DB 마이그레이션 (30분)

원본: `docs/DB_MIGRATION_SOP.md` (A-1 머지 뒤 main에 있다).

1. Supabase 대시보드 → 게임 프로젝트 → 왼쪽 **SQL Editor**.
2. 원본 SOP 순서대로 `supabase/migrations/0001_baseline.sql` → `0002_events.sql` → `0003_match_results.sql`을 하나씩 붙여 넣고 **Run**. (0001은 지금 DB를 "기준점"으로 기록하는 것이라 기존 데이터를 지우지 않는다. 원본 SOP의 확인 쿼리로 먼저 본다.)
3. 확인:

```sql
select result_id, players, points_total, received_at from public.fps_match_results order by received_at desc limit 5;
```

성공: 오류 없이 빈 표(0줄)가 나온다.

## C. ☐ 서명 비밀 (20분)

원본: `docs/GAME_RESULT_SECRET_SOP.md`. 같은 값을 **두 곳**(AWS SSM, API Worker)에 넣는다.

1. 터미널(로그인은 `docs/AWS_LAUNCH_SOP.md` 2절):

```powershell
$secret = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

화면에 아무것도 안 나오면 정상(값은 변수에만 있다).

2. AWS에 넣기:

```powershell
aws ssm put-parameter --region ap-northeast-2 --name /skala-fps/game/GAME_RESULT_SECRET --type SecureString --value $secret
```

성공: `{"Version": 1, "Tier": "Standard"}`.

3. API Worker에 넣기:

```powershell
cd server/api; $secret | npx wrangler secret put GAME_RESULT_SECRET; cd ../..
```

성공: `Success! Uploaded secret GAME_RESULT_SECRET`.

4. 변수 지우기:

```powershell
Remove-Variable secret
```

5. API Worker 재배포(새 `/v1/match-result` 주소가 켜진다):

```powershell
cd server/api; npx wrangler deploy; cd ../..
```

6. 확인: 원본 SOP의 확인 명령이 `BAD_REQUEST`를 주면 정상(서명 없는 요청을 거절한다는 뜻).

## D. ☐ EC2 만들기 (40분)

원본: `infra/aws/README.md`, `docs/GAME_SERVER_DEPLOY_SOP.md` 4.2.

1. 첫 배포 태그:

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

Actions의 **Deploy game server**가 "skipped" 안내와 함께 초록으로 끝나면 정상(아직 변수가 없다).

2. 값 파일: 메모장으로 `infra/aws/terraform.tfvars`를 만들어 저장(저장소에 안 올라간다). `<…>`는 실제 값으로.

```hcl
domain                   = "warhop.minkyulabs.com"
game_server_host         = "warhop-game.minkyulabs.com"
allowed_origins          = "https://warhop.minkyulabs.com,https://*.game-files.crazygames.com"
budget_email             = "<경보 받을 메일>"
repo_ref                 = "game-server-v1.0.0"
github_oidc_provider_arn = "<IAM → 자격 증명 공급자의 token.actions.githubusercontent.com ARN, 없으면 빈 문자열 \"\">"
```

3. 만들기:

```powershell
terraform -chdir=infra/aws init
```

```powershell
terraform -chdir=infra/aws plan -out=launch.tfplan
```

성공: 끝 줄 `Plan: N to add, 0 to change, 0 to destroy.` **destroy 0 확인.** 목록에 `aws_instance.game`, `aws_eip.game`, `aws_budgets_budget.monthly`, 경보들이 보인다.

```powershell
terraform -chdir=infra/aws apply launch.tfplan
```

```powershell
terraform -chdir=infra/aws output
```

`public_ip`, `instance_id`, `deploy_role_arn`, `deploy_document_name`, `game_server_url`을 `docs/AWS_LAUNCH_SOP.md` 12절 "기록"에 적는다(비밀 아님). `infra/aws/terraform.tfstate`는 개인 백업 폴더에 복사.

4. **임시 예산 지우기**: 결제 → 예산 → `warhop-monthly` → 삭제 (terraform이 같은 $40 경보를 만들었다).

## E. ☐ DNS와 메일 (10분)

1. Cloudflare → **minkyulabs.com → DNS → Records → Add record** → Type `A`, Name `warhop-game`, IPv4 = `public_ip`, **DNS only(회색 구름)** → Save. (주황 구름이면 Cloudflare 인증서와 Caddy 인증서가 겹쳐 접속이 깨진다.)
2. 메일함의 AWS SNS 구독 메일 → **Confirm subscription** (경보가 이 메일로 온다).

## F. ☐ 서버 확인 (15분)

1. 서버에 들어가기:

```powershell
aws ssm start-session --target <instance_id> --region ap-northeast-2
```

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

| 성공 모습 | |
|---|---|
| cloud-init | `status: done` (첫 부팅 5~10분) |
| `fps-game@a1`, `fps-game@a2`, `caddy` | `active (running)` |
| `/healthz` | `{"ok":true,...}` |

3. `exit`로 나와서 바깥에서:

```powershell
curl.exe -s https://warhop-game.minkyulabs.com/healthz
```

`{"ok":true,...}`면 HTTPS까지 된다. 인증서 오류면 DNS 전파를 몇 분 기다린 뒤 다시.

## G. ☐ 자동 배포 연결 (20분)

원본: `docs/GAME_SERVER_DEPLOY_SOP.md` 4.5~4.6.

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

시험 배포:

```powershell
git tag -a game-server-v1.0.1 -m "game server 1.0.1"
```

```powershell
git push origin game-server-v1.0.1
```

```powershell
gh run watch --repo Warhop-fps/app
```

성공: 검사 → OIDC → SSM 배포(`[deploy] 완료`) → 바깥 `/healthz`가 모두 초록. 의미: 이제 서버 코드를 바꾸면 **태그 하나로** 무중단 배포된다.

## H. ⚙ 봇 부하 시험 (30분)

⚙가 이 PC에서 가짜 플레이어를 실제 서버에 붙여 개인전 방 여러 개를 3분 돌린다. 볼 것: 틱 p95(목표 15ms 아래), CPU(70% 아래), 한 사람당 송신량. 결과를 ☐에게 보고한다. 이 시험 동안 비율은 0이라 실제 사용자에게 영향이 없다.

## I. ⚙☐ 게임 화면에 서버 주소 연결 (30분)

1. ⚙: `node tools/set-domain.mjs --game-server warhop-game.minkyulabs.com` → `js/config.js`의 `gameServer.url`과 CSP(`index.html`, `_headers`)가 함께 바뀐다 → 시험 → PR.
2. ☐: 머지.
3. ☐: 사이트 배포
   - 사이트를 AWS로 옮겼다면: 머지하면 자동 배포된다. **단, `_headers`가 바뀌므로 머지 전에** `docs/AWS_STATIC_SOP.md` 7절(사이트 terraform plan → apply)을 먼저 한다.
   - 아직 Cloudflare Pages라면: `docs/AWS_LAUNCH_SOP.md` 4절의 Pages 배포 명령.
4. 이 시점에도 비율이 0이라 **아무도 서버로 가지 않는다**(J단계에서 켠다).

## J. ☐ 비율 올리기 (2~3일)

원본: `docs/SERVER_ROLLOUT_SOP.md`. 서버 안 명령은 F의 방법으로 들어가서 한다.

| 단계 | 서버에서 | 확인 | 다음으로 가는 기준 |
|---|---|---|---|
| J1 비율 0 | `echo '{"ratio":0,"accepting":true}' \| sudo tee /etc/fps/rollout.json` | 사이트 주소 뒤에 `?server=1`을 붙여 두 기기로 개인전 한 판 | 정상 플레이, 경기 뒤 포인트 들어옴, DB `fps_match_results`에 한 줄 |
| J2 10% | `ratio`를 `0.1`로 | CloudWatch `Players`·`TickP95Ms`, 건의함·디스코드 | 하루 동안 경보 없음 |
| J3 50% | `0.5` | 같음 | 하루 동안 경보 없음 |
| J4 100% | `1` | 같음 | — |

**문제가 생기면 즉시 (끄는 스위치):**

```sh
echo '{"ratio":0,"accepting":false}' | sudo tee /etc/fps/rollout.json
```

5초 안에 새 방은 모두 방장 판정으로 돌아간다. 진행 중 경기는 끝까지 간다.

**측정은 어디서 보나:**

| 무엇 | 어디 |
|---|---|
| 방 수·접속자·틱 p95·건강 | AWS 콘솔 → CloudWatch → 지표 → `SkalaFps/GameServer` |
| 경보 상태 | CloudWatch → 경보 (`skala-fps-game-healthz`, `-tick-p95`, CPU, 상태 검사) |
| 나가는 트래픽(비용) | CloudWatch → EC2 지표 `NetworkOut`, 결제 → 비용 탐색기 |
| API 호출 수 | Cloudflare 대시보드 → Workers → `skala-api` → Metrics |
| 경기 결과 장부 | Supabase SQL Editor: B단계의 확인 쿼리 |

## K. 그다음 (이 SOP 밖)

1. 서버 판정 모드의 포인트는 **서버 결과로만** 주고, 브라우저 적립 길(`fps_save_profile`의 증가분)을 그 모드에서 닫는다. CrazyGames에 낸 옛 빌드가 있으면 **새 빌드를 다시 낸 뒤** 닫는다.
2. 팀전·폭파·거점·인식표를 서버 판정으로 옮긴다(개발).
3. 나머지 DB 직접 호출을 API 서버로(`docs/AWS_LAUNCH_SOP.md` 9절 M0~M6).

---

## 실패 표

| 증상 | 원인 | 할 일 |
|---|---|---|
| `ExpiredToken` | 로그인 8시간 지남 | `aws sso login --profile minkyu`, `$env:AWS_PROFILE = 'minkyu'` |
| plan에 `destroy` 1 이상 | 폴더·값 오타 | **apply하지 않고** 묻는다 |
| `EntityAlreadyExists ... oidc-provider` | OIDC 공급자가 이미 있음 | ARN을 `terraform.tfvars`의 `github_oidc_provider_arn`에 넣고 다시 plan |
| apply 중 오류(권한·이름·AMI 등) | 첫 실행 | 오류 전체를 복사해 ⚙에게. 이미 만들어진 것은 다시 apply하면 이어서 만든다 |
| cloud-init이 `error` | 첫 부팅 스크립트 실패 | 서버 안 `sudo tail -n 80 /var/log/cloud-init-output.log`를 ⚙에게 |
| 로그에 `비밀 값을 읽지 못했습니다` | C단계 안 함·이름 오타 | C-2 다시, 이름 `/skala-fps/game/GAME_RESULT_SECRET` 확인 |
| 바깥 `/healthz`만 실패 | DNS 미전파·주황 구름·인증서 대기 | E 다시 확인, 서버 안 `sudo systemctl restart caddy` |
| `?server=1`인데 방장 판정 | 사이트에 I단계가 아직 안 올라감 / 서버 `accepting:false` | 사이트의 `js/config.js`에 서버 주소가 있는지, 서버 안 `curl -s http://127.0.0.1:8801/rollout` |
| 브라우저 콘솔 `origin_not_allowed` | 사이트 주소가 `allowed_origins`에 없음 | D-2 값 확인 → plan/apply (**서버가 새로 만들어진다**: 사람 적은 시간에, 그 뒤 G의 `GAME_SERVER_INSTANCE_ID` 다시 넣기) |
| 경기 뒤 포인트가 안 들어옴, 서버 로그 `match results disabled` | 서명 비밀 없음 | C단계 |
| 결과가 `401`/`BAD_SIGNATURE` | SSM과 Worker의 비밀 값이 다름 | C를 처음부터 다시(새 값으로 두 곳 모두), 태그 재배포 |
| `tick-p95` 경보 | 방·사람이 몰림 | 비율을 낮추고 ⚙와 인스턴스 크기·방 수 제한 검토 |

## 되돌리기

| 상황 | 방법 | 시간 |
|---|---|---|
| 서버 판정이 이상함 | 끄는 스위치(J). 새 방은 모두 방장 판정 | 5초 |
| 새 서버 버전이 이상함 | 이전 태그 재배포: `gh workflow run deploy-game-server.yml --repo Warhop-fps/app --ref game-server-v1.0.0` | 5분 |
| 게임 화면 연결(I)을 빼고 싶음 | `set-domain --game-server off` PR 머지 → 사이트 배포 | 30분 |
| 서버를 아예 접기 | 끄는 스위치 → `terraform -chdir=infra/aws plan -destroy` 확인 → `terraform -chdir=infra/aws destroy` → DNS `warhop-game` 삭제 → 임시 예산을 다시 만든다(사이트만 남으면) | 20분 |

서버를 접어도 사이트·로그인·DB·포인트는 그대로다(방장 판정으로 돌아갈 뿐).
