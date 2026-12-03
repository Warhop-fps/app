<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: Warhop 빠른 출시 순서(SOP). CrazyGames 기본 출시와 GitHub 조직 보안을 먼저 하고(사이트는 Cloudflare Pages 유지, 게임 서버만 AWS), 3-tier 마이그레이션은 출시 뒤 단계별로 한다. 단계마다 시간, 클릭·명령, 성공 확인, 실패 표, 되돌리기.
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
| 7 | ~~사이트 CloudFront 이전~~ → 접음(12-03): 사이트는 Cloudflare Pages 그대로 | — | — |
| 8 | 게임 서버(서버 판정) AWS EC2 | ☐ | `docs/GAME_SERVER_LAUNCH_SOP.md` |
| 9 | 3-tier 마이그레이션 M0~M6 (출시 뒤) | 함께 | 2~4주, 단계마다 따로 |

3~5(CrazyGames)와 6·8(GitHub 보안·게임 서버)은 서로 상관없다. 어느 쪽을 먼저 해도 된다. CrazyGames는 우리 파일을 **자기 CDN에 올려** 서비스하므로 AWS가 필요 없다.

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

## 8. GitHub 보안과 AWS (6~8단계)

### 8.1 ☐ GitHub 조직 보안 (10분)

`https://github.com/organizations/Warhop-fps/settings` (부계정):

1. **먼저 내 계정 2단계 인증**: 프로필 → Settings → Password and authentication → Two-factor authentication 켜짐 확인. **안 켜고 2번을 하면 조직에서 빠진다.**
2. **Authentication security** → "Require two-factor authentication" → Save.
3. **Member privileges** → Base permissions **Read**.
4. 저장소 app → **Settings → Rules → Rulesets → New ruleset → New branch ruleset** → 이름 `main 보호`, Enforcement **Active**, Target **Include default branch**, "Restrict deletions", "Require a pull request before merging"(승인 수 0), "Require status checks to pass"(**Add checks** → GitHub Actions의 `check`), "Block force pushes" → **Create**. 켜지 말 것: linear history(Merge 버튼이 막힘), signed commits(지금 커밋에 서명 없음), 자동 코드 리뷰 요청.
5. 저장소 app → **Settings → Actions → General** → Workflow permissions **Read repository contents and packages permissions** → Save.

### 8.2 사이트는 Cloudflare Pages 그대로 (12-03 확정)

2026-12-03 결정: 사이트(정적 파일)는 **Cloudflare Pages에 그대로** 두고, AWS는 **서버 판정 게임 서버(EC2 서울)만** 쓴다. 11-22의 CloudFront + S3 계획은 접었다. 그 코드(`infra/aws/static`, `deploy-aws-static.yml`, `tools/aws-static.mjs`, `docs/AWS_STATIC_SOP.md`)는 지웠고 git 기록(커밋 `f7a9544`)에 남아 있다. 시험 삼아 만든 AWS 자원도 12-03에 모두 지웠다.

- 까닭: 사이트는 파일을 나눠 주기만 하므로 AWS로 옮겨도 빨라지거나 안전해지지 않는다. 옮기면 인증서·DNS 전환·배포 경로가 늘고, 전환하는 동안 main 머지가 사이트에 안 올라간다. AWS가 꼭 필요한 것은 판정을 맡을 게임 서버뿐이다.
- 12-03에 8.3까지 해 봤다(S3·CloudFront·배포 역할·GitHub OIDC 공급자 15개). 사이트 전환(8.4·8.5) 전에 접고 `terraform destroy`로 모두 지웠다. 그래서 계정에 GitHub OIDC 공급자가 없다 → 게임 서버 D단계 `terraform.tfvars`의 `github_oidc_provider_arn`은 빈 따옴표 `""`(게임 서버 terraform이 새로 만든다).
- 이 PC에 남은 `infra\aws\static\` 폴더(지운 자원의 state·plan)는 지워도 된다. git이 무시하는 파일이라 저장소에는 없다.

### 8.3 ☐ 게임 서버 (서버 판정)

`docs/GAME_SERVER_LAUNCH_SOP.md`를 따른다(12-03: B 마이그레이션·C 서명 비밀까지 끝, 다음은 D EC2 만들기).

---

## 9. 출시 뒤: 3-tier 마이그레이션 (M0~M6)

목표 구조:

```
[프론트] Cloudflare Pages (게임 정적 파일)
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

## 11. 되돌리기

| 상황 | 방법 | 시간 |
|---|---|---|
| 잘못된 배포 | main에서 그 커밋을 되돌리는 PR 머지 → 자동 재배포 | 10분 |
| CrazyGames 빌드 문제 | 포털에서 이전 버전으로 되돌리거나 고친 zip 재업로드 | 10분 |

## 12. 기록 (소유자)

| 항목 | 값 |
|---|---|
| 크레딧 금액 / 만료일 | |
| 크레딧 적용 서비스 (EC2) | |
| CrazyGames 게임 페이지 주소 | |
| 기본 출시 제출일 | |
| 게임 서버 주소·켠 날짜 | |
