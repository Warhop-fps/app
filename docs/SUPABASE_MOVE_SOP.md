<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 게임 DB를 옛 Supabase 프로젝트(정지된 GitHub 계정 소유)에서 새 계정의 warhop 프로젝트로 바꾸는 날의 절차(SOP). 용어와 값 지도, 미리 끝낸 것, 당일 순서, 확인, 되돌리기, 실패 표.
-->
# Supabase 새 프로젝트로 바꾸는 날 (SOP)

옛 Supabase 계정은 정지된 GitHub 계정으로만 로그인되어 대시보드에 들어갈 수 없다. 그래서 게임 DB를 **새 계정(이메일 로그인)의 `warhop` 프로젝트**로 옮긴다. 이 문서는 "바꾸는 날" 무엇을 어떤 순서로 하는지만 적는다.

| 항목 | 내용 |
|---|---|
| 옛 프로젝트 | `skala-fps`, ref `tvsoacvbjvggqdgnzijc`(서울). 이 PC의 Supabase CLI 로그인으로 **읽기만** 된다. 퀴즈 사이트가 계속 쓴다 |
| 새 프로젝트 | `warhop`, ref `zqlsrkxxibfnsfahkogn`(도쿄), 조직 `bro`. 이메일로 로그인 |
| 미리 끝낸 것(12-02) | 표·함수(`schema.sql`, 옛 DB와 함수 38개·컬럼 71개 동일), 데이터 리허설(표 9개 행 단위 동일), 건의 메일 함수·비밀 3개·웹훅 |
| 플레이어 영향 | 기기 토큰 해시까지 옮기므로 **다시 가입하지 않는다**. 바꾸는 몇 분 동안 번 포인트는 옛 DB에 남아 사라질 수 있다 → 사람이 적은 시각에 한다 |
| 걸리는 시간 | 30분 |
| 되돌리기 | 6절. 옛 프로젝트는 그대로 살아 있으니 주소만 되돌리면 된다 |

- **키·토큰·비밀번호는 채팅·커밋·스크린샷에 붙이지 않는다.**
- 이 PC에서 **`supabase login`을 치지 않는다.** 옛 DB를 읽는 유일한 통로(저장된 옛 로그인)가 새 계정으로 덮어써진다. 새 계정은 토큰 파일로만 쓴다.

## 0. 먼저 알아 둘 말

| 말 | 뜻 |
|---|---|
| 프로젝트 ref | Supabase 프로젝트의 20글자 이름. 주소 `https://<ref>.supabase.co`의 앞부분 |
| Publishable key | 브라우저에 공개되는 키(`sb_publishable_…`). `js/config.js`에 이미 새 값이 들어 있다 |
| Secret key | 서버만 쓰는 전체 권한 키(`sb_secret_…`). 로그인·결제 Worker(`server/api`)가 쓴다. **절대 공개 금지** |
| Access token | CLI가 내 계정으로 일하게 하는 토큰. 데이터를 옮길 때만 하루짜리로 만들고 끝나면 지운다 |
| 컷오버 | 게임이 옛 DB 대신 새 DB를 보게 바꾸는 순간 |

### 값 지도

| 값 | 어디서 얻나 | 어디에 넣나 |
|---|---|---|
| 새 Access token | 새 계정 대시보드 → Account preferences → Access Tokens(만료 1일, 프로젝트 `warhop`만) | 1절 명령으로 `.secrets/supabase-new-token.txt` |
| 새 Secret key | 새 프로젝트 → Settings → API Keys → Secret keys | 3절 `wrangler secret put SUPABASE_SECRET_KEY` |
| 새 주소·Publishable key | 이미 코드에 있다(PR `chore/supabase-warhop-project`) | — |

## 체크리스트

- [ ] 1. 하루짜리 Access token 만들어 파일로 저장
- [ ] 2. 최종 복사(옛 DB → 새 DB)와 대조
- [ ] 3. Worker 비밀 키 바꾸고 Worker 배포
- [ ] 4. PR 머지 → 게임 배포
- [ ] 5. 확인(플레이·상점·건의 메일)
- [ ] 6. (문제 있을 때만) 되돌리기
- [ ] 7. 토큰 지우기, 기록

## 1. Access token (3분)

1. 새 계정 대시보드 → 오른쪽 위 프로필 → **Account preferences → Access Tokens → Generate new token**.
2. Organization `bro`, Projects는 **`warhop`만**, Preset Full(가능하면 Account and organization은 No access), 만료 **1일**.
3. 토큰을 복사하고 PowerShell에서 아래를 실행해 붙여 넣는다.

```powershell
$t = Read-Host "새 계정 Access token"; Set-Content -NoNewline -Path "E:\jobFolder\skala-data\team-project\fps\.secrets\supabase-new-token.txt" -Value $t; Remove-Variable t
```

## 2. 최종 복사와 대조 (5분)

**이 순간부터 4절이 끝날 때까지 쉬지 않고 이어서 한다.** 그 사이 플레이어가 번 포인트는 옛 DB에만 남는다.

```powershell
cd E:\jobFolder\skala-data\team-project\fps
node tools/supabase-move.mjs
```

✅ 마지막 줄이 `완료: 모든 표가 같다.`이면 3절로. `실패`면 멈추고 10절을 본다. 받은 백업은 `.secrets/supabase-final-<시각>/`에 남는다.

## 3. Worker 비밀 키와 배포 (5분)

```powershell
cd E:\jobFolder\skala-data\team-project\fps\server\api
npx wrangler secret put SUPABASE_SECRET_KEY
```

물으면 새 프로젝트의 **Secret key**(`sb_secret_…`)를 붙여 넣고 Enter. 이어서 새 주소(`wrangler.toml`의 `SUPABASE_URL`)로 Worker를 배포한다. **PR 브랜치의 `server/api` 폴더**에서 실행해야 새 주소가 올라간다(머지 뒤 main이면 어디서든 된다).

```powershell
npx wrangler deploy
```

✅ 확인: 브라우저로 `https://warhop-api.minkyulabs.com/features`를 열어 `db`가 `true`인지 본다.

## 4. PR 머지 → 게임 배포 (5분)

1. GitHub `Warhop-fps/app`의 PR `chore/supabase-warhop-project`를 **Merge**한다.
2. main에 들어가면 `Deploy Pages` 워크플로가 Cloudflare Pages에 배포한다. Actions 탭에서 초록 체크를 기다린다(2~3분).

## 5. 확인 (5분)

1. `https://warhop.minkyulabs.com/`을 **강력 새로고침**(Ctrl+F5)한다.
2. 내 닉네임·포인트·가진 아이템이 그대로인지 본다(다시 가입하라고 하면 실패).
3. 랭킹 화면이 뜨는지 본다.
4. 건의함에 "이전 시험"이라고 한 줄 보내고, 몇 초 안에 메일이 오는지 본다.
5. 이미 게임 창을 열어 둔 플레이어는 새로고침 전까지 옛 DB에 저장한다. 공지(`dev/notice.html`)로 "새로고침해 주세요"를 띄우면 좋다.

## 6. 되돌리기 (문제 있을 때만, 5분)

옛 프로젝트는 살아 있으니 주소만 되돌린다.

1. GitHub에서 4절의 머지 커밋을 **Revert** → 다시 배포된다.
2. Worker: 옛 Secret key는 옛 대시보드에서 다시 볼 수 없으므로, **바꾸기 전 Worker 버전으로 되돌린다.** Cloudflare 대시보드 → Workers & Pages → `skala-api` → Deployments → 바로 전 배포 → **Rollback**. (Cloudflare는 비밀 값도 배포 버전과 함께 기억한다. Rollback이 막히면 새 Secret key 대신 바로 앞 단계로 돌아가 원인을 고친 뒤 다시 한다.)
3. 되돌린 사이 새 DB에 쌓인 기록은 옛 DB로 옮겨지지 않는다. 원인을 고친 뒤 2절부터 다시 한다.

## 7. 토큰 지우기와 기록

1. 새 계정 → Access Tokens에서 1절 토큰을 **Delete**.
2. PowerShell: `Remove-Item E:\jobFolder\skala-data\team-project\fps\.secrets\supabase-new-token.txt`
3. 아래 기록 칸을 채운다.

| 항목 | 값 |
|---|---|
| 바꾼 날짜·시각 | |
| 2절 플레이어 수 | |
| 건의 메일 도착 | 예 / 아니오 |
| 되돌림 여부 | |

## 10. 실패 표

| 증상 | 이유 | 할 일 |
|---|---|---|
| 2절 `supabase db query 실패 … Unauthorized`(옛 DB 단계) | 이 PC의 옛 로그인이 막혔다 | 그날 받은 백업이 없으면 최신 백업은 `.secrets/supabase-backup-20261202/`뿐이다. 그 뒤에 생긴 플레이어는 잃는다. 개발 쪽과 상의 |
| 2절 새 DB 단계에서 `Unauthorized` | 토큰이 틀렸거나 만료, `warhop` 프로젝트를 안 골랐다 | 1절을 다시 한다 |
| 2절 `실패: 다른 표가 있다` | 복사 중 옛 DB에 새 기록이 들어왔다 | 2절을 한 번 더 돌린다 |
| 3절 `/features`가 `db:false` | Secret key가 틀렸거나 Worker가 옛 주소로 배포됐다 | `secret put`을 다시, `wrangler.toml`의 `SUPABASE_URL`이 `zqlsrkxxibfnsfahkogn`인지 보고 `npx wrangler deploy` |
| 5절에서 다시 가입하라고 한다 | 게임이 새 DB를 보는데 데이터가 없다 | 2절 결과가 `완료`였는지 본다. 아니면 6절 |
| 5절 콘솔에 CSP 오류(`connect-src`) | `index.html`·`_headers`의 주소가 안 바뀌었다 | PR이 머지·배포됐는지 본다 |
| 건의 메일이 안 온다 | Resend 키·`OWNER_EMAIL`·웹훅 | 새 대시보드 → Edge Functions → `notify-feedback` → Logs. 게임은 정상이니 급하지 않다([FEEDBACK_EMAIL_SOP.md](FEEDBACK_EMAIL_SOP.md) 문제 해결) |
