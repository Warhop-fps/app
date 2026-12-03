<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: Warhop 빠른 출시 순서(SOP). CrazyGames 기본 출시와 우리 도메인의 AWS(CloudFront+S3) 이전을 먼저 하고, 3-tier 마이그레이션은 출시 뒤 단계별로 한다. 단계마다 시간, 클릭·명령, 성공 확인, 실패 표, 되돌리기.
-->
# Warhop 빠른 출시 → 단계별 마이그레이션 (SOP)

위에서 아래로 따라 한다. ☐는 소유자가 하는 일, ⚙는 개발 쪽이 하는 일이다.

## 0. 지금 상태 (2026-12-01)

| 항목 | 상태 |
|---|---|
| AWS 로그인 | ✅ Identity Center 사용자 `minkyu`, AdministratorAccess, CLI 프로필 `minkyu` |
| 게임 주소 | ✅ `https://warhop.minkyulabs.com/` (Cloudflare Pages) |
| API·중계 | ✅ `warhop-api.minkyulabs.com`, `warhop-relay.minkyulabs.com`. CrazyGames 주소(`*.game-files.crazygames.com`) 허용 확인됨 |
| CrazyGames 연동 코드 | ✅ main에 있음 (SDK, 광고 규칙, 외부 로그인·결제 숨김, 영어). 자세한 규칙은 `docs/PORTAL.md` |
| 이름 | ⚙ `Warhop`으로 바꿈, 시험 통과, **PR 전** |

## 1. 전체 순서와 시간

| # | 할 일 | 누가 | 시간 |
|---|---|---|---|
| 1 | AWS 크레딧·MFA 확인, 예산 경보 | ☐ | 15분 |
| 2 | PR 머지: `chore/warhop-org` → `feature/minkyulabs-domain`(Warhop 이름 포함) | ⚙ PR / ☐ 머지 | 20분 |
| 3 | CrazyGames 가입, zip 올리기, 미리보기 한 판 | ☐ (⚙ zip 빌드) | 1시간 |
| 4 | 표지 3장, 영상 2개, 영어 설명 | ☐ (⚙ 스크린샷 후보) | 반나절~하루 |
| 5 | 기본 출시(Basic Launch) 제출 | ☐ | 10분 |
| 6 | GitHub 조직 보안 | ☐ | 10분 |
| 7 | PR 머지: `feature/ops-foundation` → `feature/aws-static-hosting` | ⚙ PR / ☐ 머지 | 40분 |
| 8 | 우리 도메인을 CloudFront + S3로 | ☐ | 1.5~2시간 |
| 9 | 3-tier 마이그레이션 M0~M6 (출시 뒤) | 함께 | 2~4주, 단계마다 따로 |

3~5(CrazyGames)와 6~8(AWS)은 서로 상관없다. 어느 쪽을 먼저 해도 된다. CrazyGames는 우리 파일을 **자기 CDN에 올려** 서비스하므로 AWS가 필요 없다.

## 2. 매번 터미널을 열면 (1분)

```powershell
cd E:\jobFolder\skala-data\team-project\fps
```

```powershell
aws sso login --profile minkyu
```

```powershell
$env:AWS_PROFILE = 'minkyu'; aws sts get-caller-identity
```

성공: `"Arn"`에 `AWSReservedSSO_AdministratorAccess`와 `/minkyu`. 브라우저의 "botocore-client-warhop … 허용?"은 **내가 방금 친 명령일 때만** 허용한다. AWS 명령을 안 쓰는 단계(3~5)에서는 필요 없다.

---

## 3. ☐ 1단계: 크레딧·MFA·예산 (15분)

1. **루트 MFA**: 루트로 `https://console.aws.amazon.com/` → 오른쪽 위 계정 이름 → **보안 자격 증명** → "멀티 팩터 인증(MFA)"에 기기가 있으면 OK. 없으면 `docs/AWS_SETUP_SOP.md` 2절.
2. **가입 이메일 2단계 인증**이 켜져 있는지 본다(루트 비밀번호는 메일로 재설정된다).
3. **크레딧**: 계정 이름 → **결제 및 비용 관리** → 왼쪽 **크레딧**. 금액·**만료일**·적용 서비스를 맨 아래 10절 "기록"에 적는다. `minkyu`로 "권한 없음"이면 이 화면만 루트로.
4. **예산 경보**: 같은 화면 왼쪽 **예산** → **예산 생성** → **템플릿 사용** → **월별 비용 예산** → 이름 `warhop-monthly`, 금액 `40`, 이메일 → **예산 생성**.
   - 의미: 이번 달 비용이 $40의 85%·100%를 넘으면 메일. **상한이 아니라 경보**. 나중에 게임 서버 terraform이 같은 경보를 만들면 이것은 지운다.

## 4. ⚙☐ 2단계: PR 두 개 머지 (20분)

개발 쪽이 PR 링크를 하나씩 준다. 소유자는 PR마다:

1. 링크를 열고 **Files changed** 탭을 훑어본다(모르는 줄은 묻는다).
2. 아래 **Checks**가 모두 초록 체크인지. 노란 점이면 기다리고, 빨간 X면 머지하지 말고 알린다.
3. **Merge pull request** → **Confirm merge**. "Delete branch"는 누르지 않는다.
4. 앞의 것이 머지된 뒤에 다음 링크를 받는다(**한 번에 하나**).

순서: `chore/warhop-org`(저장소 주소 정리) → `feature/minkyulabs-domain`(새 주소 + Warhop 이름 + 이 SOP).

**우리 도메인에 새 이름 반영(선택, 5분)**: 머지 뒤 터미널에서

```powershell
git switch main
```

```powershell
git pull
```

```powershell
node tools/build-site.mjs
```

```powershell
npx wrangler pages deploy dist --project-name warhop --branch main
```

성공: 마지막 줄에 `https://xxxx.warhop.pages.dev`. `https://warhop.minkyulabs.com/` 탭 제목이 `Warhop`이면 끝. (8단계에서 AWS로 옮기면 이 일은 GitHub Actions가 대신한다.)

## 5. ☐ 3단계: CrazyGames에 올리기 (1시간)

자세한 단계·확인표·실패 표는 **`docs/CRAZYGAMES_SOP.md`**(소유자용), 요건별 준비 상태는 `docs/CRAZYGAMES_READINESS.md`. 아래는 요약이다.

**A. 제출 파일 만들기** (⚙가 해도 된다)

처음 한 번(묶기 도구 esbuild와 three.js 사본 설치):

```powershell
npm ci
```

```powershell
npm run build:crazygames
```

성공: 저장소 폴더에 `dist-crazygames.zip`(약 15MB, 파일 약 257개)이 생기고, 출력에 `묶음 js/b/: 조각 …` 줄이 있다. 게임 코드와 three.js가 묶음에 들어가 CDN을 쓰지 않는다. 광고는 꺼진 빌드다(기본 출시 규칙).

**B. 개발자 포털**

1. `https://developer.crazygames.com/` → 가입(구글 계정 가능) → 개발자 약관 동의. 정산 정보는 수익이 생긴 뒤 넣어도 된다.
2. 새 게임 추가(**Add game** / **Submit a game**) → 이름 `Warhop`.
3. 파일 방식은 **HTML5 → zip 업로드**를 고르고 `dist-crazygames.zip`을 올린다. (iframe 방식은 쓰지 않는다.)
4. **Preview**(미리보기)를 연다. 메뉴 이름이 정확히 다르면 그 화면에서 Ctrl+F로 "Preview"·"Upload"를 찾는다.

**C. 미리보기에서 확인할 것 (15분)**

| 확인 | 성공 기준 |
|---|---|
| 첫 화면 | 진행 막대(LOADING %)가 오르고 영어로 뜬다. 이름 `Warhop` |
| 연습장 한 판 | 조작, 소리, 일시정지(Esc) 정상 |
| 멀티 | 방 만들기 → 다른 기기(휴대폰)에서 같은 방 입장 → 채팅 한 줄 |
| 없어야 하는 것 | 구글·카카오 로그인, 코인 충전(토스), 게임 안 전체 화면 단추, 다른 사이트 링크 |
| 브라우저 콘솔(F12 → Console) | 빨간 줄에 `origin_not_allowed`, `Content Security Policy`가 없어야 한다 |
| SDK 이벤트 | `loadingStart`→`loadingStop` 한 번씩, 경기 중 `gameplayStart`, 일시정지·결과·메뉴에서 `gameplayStop`, 이긴 판에 `happytime` |

전체 확인표(14줄)는 `docs/CRAZYGAMES_SOP.md` 4절. 문제가 있으면 화면과 콘솔을 캡처해서 보낸다.

## 6. ☐ 4단계: 표지·영상·설명 (반나절~하루)

규칙 원문은 `docs/PORTAL.md` 5절, 제출 양식 칸별로 넣을 글은 `docs/CRAZYGAMES_SOP.md` 6절(그쪽이 최신).

| 자료 | 규격 | 금지 |
|---|---|---|
| 표지 3장 | 가로 1920×1080, 세로 800×1200, 정사각 800×800 | 테두리, "NEW"·"PLAY" 글자, 아이콘·스토어 로고. **게임 이름만** |
| 영상 2개 | 가로 1080p(16:9), 세로 1080p(2:3). 15~20초, 50MB 이하, **소리 없음** | 검은 화면, 로고 전환, 마우스 커서, 홍보 문구. 첫 장면은 표지와 같게 |

- 표지는 `brand/` 폴더의 로고 위에 게임 장면을 얹어 만든다. 장면 스크린샷 후보는 ⚙가 숨김 QA로 뽑아 줄 수 있다.
- 영상은 Windows **Win + Alt + R**(Xbox Game Bar)로 녹화 → 사진 앱/Clipchamp에서 자르기 → 소리 끄기. 세로 영상은 Clipchamp에서 9:16 대신 **2:3** 비율로 자른다.

**영어 설명 (그대로 붙여 넣고 다듬는다)**

> Warhop is a fast browser FPS with no download. Jump into 16-player team deathmatch, free-for-all, bomb defusal or co-op zombie holdout across 21 original maps. Unlock weapons, operators and emotes with points earned in every match.
>
> Controls: WASD move · Mouse look · Left click shoot · Right click zoom · Space jump · Ctrl/C crouch · Shift walk · R reload · 1–4 / wheel switch weapons (4 = grenade) · E plant/defuse · G drop weapon · B emotes · Tab scoreboard · Enter chat · Esc pause. Mobile: drag left to move, drag right to look, on-screen buttons.

- 방 인원 최대 16명, 화면 방향 가로, 연령 PEGI 12.

## 7. ☐ 5단계: 기본 출시 제출 (10분)

1. 포털의 게임 화면에서 표지·영상·설명·조작법을 넣는다.
2. 출시 단계 **Basic Launch**를 고르고 제출한다.
3. 의미: 7~21일 동안 소수 이용자에게 광고 없이 공개 → 500회 플레이·7일 뒤 지표(평균 플레이 시간, 재방문, 진입률)로 정식 출시 여부를 판정한다.
4. **이 기간 규칙**: 올린 zip은 다시 제출하기 전까지 그대로 돈다. 그래서 API·DB를 바꿀 때 **옛 길을 바로 닫지 않는다**(9절).

---

## 8. 우리 도메인을 AWS로 (6~8단계)

### 8.1 ☐ GitHub 조직 보안 (10분)

`https://github.com/organizations/Warhop-fps/settings` (부계정):

1. **먼저 내 계정 2단계 인증**: 프로필 → Settings → Password and authentication → Two-factor authentication 켜짐 확인. **안 켜고 2번을 하면 조직에서 빠진다.**
2. **Authentication security** → "Require two-factor authentication" → Save.
3. **Member privileges** → Base permissions **Read**.
4. 저장소 app → **Settings → Rules → Rulesets → New ruleset → New branch ruleset** → 이름 `main 보호`, Enforcement **Active**, Target **Include default branch**, "Require a pull request before merging"(승인 수 0), "Block force pushes" → **Create**.
5. 저장소 app → **Settings → Actions → General** → Workflow permissions **Read repository contents and packages permissions** → Save.

### 8.2 ⚙☐ PR 두 개 머지 (40분)

4절과 같은 방법으로 `feature/ops-foundation` → `feature/aws-static-hosting`. ⚙는 올리기 전에 terraform의 저장소 기본값을 `Warhop-fps/app`으로 고친다(안 고치면 자동 배포가 AWS에서 거절된다).

12-03: `feature/ops-foundation`은 이미 main에 있다. `feature/aws-static-hosting`은 ⚙가 최신 main에 합쳐 `feature/aws-static-hosting-v2` PR 하나로 올렸다(저장소 `Warhop-fps/app`, 이름 앞부분 `warhop`, Pages와 같은 묶음 빌드). 그 PR만 머지한다. 머지해도 사이트는 그대로다(AWS 변수가 없어 AWS 배포는 건너뛴다).

### 8.3 ☐ 사이트 만들기 (40분)

2절로 로그인한 터미널에서:

```powershell
git switch main
```

```powershell
git pull
```

```powershell
terraform -chdir=infra/aws/static init
```

성공: `Terraform has been successfully initialized!`

```powershell
terraform -chdir=infra/aws/static plan "-out=static.tfplan"
```

성공: 끝 줄 `Plan: 15 to add, 0 to change, 0 to destroy.` 숫자가 조금 달라도 **destroy 0**이면 된다.

```powershell
terraform -chdir=infra/aws/static apply static.tfplan
```

성공: `Apply complete!`(5~10분). 의미: 비공개 S3(파일 창고), CloudFront(배달), 보안 헤더, GitHub가 비밀 키 없이 배포하는 역할이 생겼다.

```powershell
terraform -chdir=infra/aws/static output github_variables
```

4줄을 메모장에 복사(비밀 아님). `infra/aws/static/terraform.tfstate`는 개인 백업 폴더에 복사한다(저장소에 올리지 않는다).

이 apply가 GitHub OIDC 공급자(GitHub가 비밀 키 없이 AWS에 들어오는 입구)도 만든다. 계정에 하나만 만들 수 있으므로, 나중에 게임 서버(`docs/GAME_SERVER_LAUNCH_SOP.md` D-2)의 `github_oidc_provider_arn`에는 이 ARN을 넣는다:

```powershell
aws iam list-open-id-connect-providers --query "OpenIDConnectProviderList[].Arn" --output text
```

### 8.4 ☐ GitHub 변수와 첫 배포 (15분)

1. `https://github.com/Warhop-fps/app/settings/variables/actions` → **Variables** 탭 → **New repository variable**로 넷: `AWS_STATIC_BUCKET`, `AWS_STATIC_DISTRIBUTION_ID`, `AWS_DEPLOY_ROLE_ARN`, `AWS_STATIC_REGION`(값은 8.3 출력 그대로).
2. 같은 화면에 `CLOUDFLARE_PAGES_PROJECT`가 있으면 지운다(둘 다 있으면 두 배포가 일부러 실패한다).
3. `https://github.com/Warhop-fps/app/actions` → **Deploy AWS static site** → **Run workflow**(브랜치 `main`).
4. 성공: 모든 단계 초록. 확인:

```powershell
terraform -chdir=infra/aws/static output site_url
```

나온 `https://dxxxx.cloudfront.net/`을 시크릿 창으로 열어 메뉴가 뜨면 성공(이 주소에서는 구글 로그인이 안 되는 게 정상).

### 8.5 ☐ `warhop.minkyulabs.com`을 CloudFront로 (30분 + 인증서 대기)

**A. 인증서 신청**: 메모장으로 `infra/aws/static/terraform.tfvars`를 만들고 저장

```hcl
site_domain = "warhop.minkyulabs.com"
```

```powershell
terraform -chdir=infra/aws/static plan "-out=static.tfplan"
```

```powershell
terraform -chdir=infra/aws/static apply static.tfplan
```

```powershell
terraform -chdir=infra/aws/static output certificate_validation_records
```

**B. Cloudflare에 확인용 기록**: `https://dash.cloudflare.com/` → **minkyulabs.com → DNS → Records → Add record** → Type `CNAME`, Name = 출력의 `name`, Target = `content`, **DNS only(회색 구름)** → Save. 5~30분 뒤:

```powershell
aws acm list-certificates --region us-east-1 --query "CertificateSummaryList[].[DomainName,Status]" --output table
```

`ISSUED`면 다음.

**C. CloudFront에 주소 붙이기**: `terraform.tfvars`를 두 줄로

```hcl
site_domain        = "warhop.minkyulabs.com"
attach_site_domain = true
```

```powershell
terraform -chdir=infra/aws/static plan "-out=static.tfplan"
```

```powershell
terraform -chdir=infra/aws/static apply static.tfplan
```

**D. 주소 돌리기 (사람 적은 시간에, 몇 분 끊길 수 있음)**

1. Cloudflare **Workers & Pages → warhop(Pages) → Custom domains** → `warhop.minkyulabs.com` **⋯ → Remove**.
2. **minkyulabs.com → DNS → Records**: `warhop` 기록을 **Edit**(없으면 Add) → Type `CNAME`, Name `warhop`, Target `dxxxx.cloudfront.net`, **DNS only** → Save.
3. 5분 뒤:

```powershell
curl.exe -sI https://warhop.minkyulabs.com/
```

성공: `200`, 그리고 `via:`·`x-cache:` 줄에 **cloudfront**. `server: cloudflare`면 조금 더 기다린다.

4. 시크릿 창에서 구글 로그인 → 상점 → 한 판. 주소가 같아서 구글·카카오·토스 설정은 그대로다.

**8절 끝.** 이후 main 머지마다 GitHub Actions가 AWS로 자동 배포한다.

---

## 9. 출시 뒤: 3-tier 마이그레이션 (M0~M6)

목표 구조:

```
[프론트] CloudFront + S3 (게임)
   │ HTTPS                    │ WebSocket
[API 서버] 새로 ◀── 경기 결과(서명) ── [게임 서버] Node
   │ (DB에 쓰는 것은 API 서버뿐)
[DB] Postgres (Supabase로 시작, 선택: RDS)
```

| 단계 | 옮기는 것 | 지금 어디서 하나 |
|---|---|---|
| M0 | API 서버 뼈대: `/v1`, 인증, 로그·지표, EC2 배포 | — |
| M1 | 읽기: 가격표, 랭킹, 기능 켜짐 | 브라우저 → DB 함수 `fps_price_table`·`fps_top_players`·`fps_features` |
| M2 | 건의함, 닉네임 | `fps_send_feedback`·`fps_claim_nickname` 등 |
| M3 | 프로필·포인트 저장 (트랜잭션, 멱등성) | `fps_save_profile` |
| M4 | 게임 서버 경기 결과 → API 서버가 점수 지급 | 밤샘 브랜치 `signed-results`·`game-server` |
| M5 | 로그인·결제 | Worker `skala-api` |
| M6 | 브라우저의 DB 직접 권한 회수 → 3-tier 완성, (선택) RDS 이전 | — |

**단계마다 같은 순서** (옛 CrazyGames 빌드가 깨지지 않게):

1. 새 API를 추가한다(옛 길은 그대로).
2. 새 빌드가 새 API를 쓰게 하고, `/features` 스위치로 일부 사용자부터 켠다.
3. 지표(오류율, 응답 시간)를 본다.
4. 새 빌드를 우리 도메인에 배포하고 **CrazyGames에도 다시 제출**한다.
5. 옛 빌드 사용자가 빠진 뒤에야 옛 길을 닫는다.

시작 전에 정할 것: API 서버 언어(지원 공고가 Java면 Spring Boot, 아니면 Go). 각 단계의 상세 SOP는 그 단계를 시작할 때 따로 쓴다.

---

## 10. 실패 표

| 증상 | 원인 | 할 일 |
|---|---|---|
| `ExpiredToken`, `Unable to locate credentials` | 로그인 8시간 지남 / 새 창 | 2절 다시 |
| PR Checks에 빨간 X / "has conflicts" | 검사 실패 / 앞 PR과 겹침 | 머지하지 말고 링크를 보낸다 |
| CrazyGames 미리보기에서 방 접속 실패, 콘솔 `origin_not_allowed` | 중계 Worker가 옛 허용 목록 | `cd server/relay; npx wrangler deploy; cd ../..` 후 다시 |
| 미리보기 콘솔에 `Content Security Policy` | 빌드가 옛 브랜치 | main을 `git pull` 뒤 `npm run build:crazygames` 다시 |
| zip 업로드 거절 | 파일 수·크기 | `docs/PORTAL.md` 1절 기준(1500개, 250MB). 보통 걸리지 않는다(약 257개, 15MB) |
| `npm run build:crazygames`가 `esbuild가 없습니다` | `npm ci`를 안 함 | 5절 A의 `npm ci` |
| plan에 `to destroy` 1 이상 | 폴더·tfvars 오타 | **apply하지 않고** 묻는다 |
| `EntityAlreadyExists ... token.actions.githubusercontent.com` | OIDC 공급자가 이미 있음 | IAM → 자격 증명 공급자의 ARN을 `terraform.tfvars`에 `github_oidc_provider_arn = "arn:..."`로 넣고 다시 plan |
| Actions `Not authorized to perform sts:AssumeRoleWithWebIdentity` | 저장소 이름 / main 아닌 브랜치 | plan 출력의 저장소가 `Warhop-fps/app`인지, Run workflow 브랜치가 `main`인지 |
| 인증서 계속 `PENDING_VALIDATION` | 검증 CNAME 없음·주황 구름 | 8.5 B 다시, **회색 구름** |
| 새 주소 `ERR_SSL`·`421` | C 단계 전이거나 주황 구름 | C의 apply 확인, 회색 구름 |

## 11. 되돌리기

| 상황 | 방법 | 시간 |
|---|---|---|
| 8.5 D 뒤 사이트 이상 | DNS `warhop` CNAME 삭제 → Pages **warhop → Custom domains**에 `warhop.minkyulabs.com` 다시 추가 | 5~10분 |
| 잘못된 배포 | main에서 그 커밋을 되돌리는 PR 머지 → 자동 재배포 | 10분 |
| CrazyGames 빌드 문제 | 포털에서 이전 버전으로 되돌리거나 고친 zip 재업로드 | 10분 |
| AWS 사이트 접기 | `docs/AWS_STATIC_SOP.md` 10절 | 20분 |

## 12. 기록 (소유자)

| 항목 | 값 |
|---|---|
| 크레딧 금액 / 만료일 | |
| 크레딧 적용 서비스 (EC2·CloudFront·S3) | |
| CrazyGames 게임 페이지 주소 | |
| 기본 출시 제출일 | |
| CloudFront 주소 | |
| 도메인 전환 날짜·시각 | |
