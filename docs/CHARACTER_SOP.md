<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 새 캐릭터 7종과 새 이모트 4종(0004), 키가 다른 코인 전용 캐릭터 3종(0006), 무대 차림 코인 전용 캐릭터 2종(0013)을 실서버 상점에서 여는 절차(SOP). 무엇이 바뀌었나, 용어와 값 지도, 마이그레이션 0004, 0006, 0013 실행, 확인(SQL, 게임 화면), 코인 전용 캐릭터 시험, 문제 해결.
-->
# 새 캐릭터·이모트 상점에서 열기 (SOP)

소유자가 할 일: **실서버 Supabase의 SQL Editor에서 `supabase/migrations/0004_characters.sql`(아직 안 했다면), `0006_height_characters.sql`(아직 안 했다면), `0013_idol_characters.sql`을 차례로 실행한다.** 0013은 바로 아래 00절, 0006은 0절, 0004는 1~4절. 0005(관리자 콘솔)와 0012(게임 속 운영자 모드)는 이것들과 서로 기대지 않는다. 합쳐서 약 15분.
DB를 바꾸는 방법 전체(번호 파일, 어디까지 실행했는지 보는 법)는 `docs/DB_MIGRATION_SOP.md`에 있다.
실행하기 전에도 망가지는 것은 없다. 새 물건이 상점에 "구매 준비 중"으로 닫혀 있을 뿐이고 포인트·코인은 줄지 않는다.

## 00. 새로 할 일 (2026-12-04): 마이그레이션 0013 실행 (에이스, 아리아)

무대 차림 코인 전용 캐릭터 2종을 상점에서 여는 일이다. **SQL Editor에서 `supabase/migrations/0013_idol_characters.sql` 파일 하나를 실행한다.** 약 3분.
0012(게임 속 운영자 모드, main에 있음)와 서로 기대지 않는다. 0012를 아직 안 했어도 0013을 먼저 해도 된다. 다만 0004와 0006은 먼저 해 두어야 한다(아래 0절, 3-1절).

| 물건 | id | 값 | 사는 방법 |
|---|---|---|---|
| 에이스 (코인 전용, 남성) | `av_idol_m` | 코인 690개 | **코인으로만** |
| 아리아 (코인 전용, 여성) | `av_idol_f` | 코인 690개 | **코인으로만** |

- 둘 다 **전투 분석 장비**(맞힌 적의 남은 체력과 입힌 피해 표시)를 쓴다. 키와 판정(히트박스)은 다른 대원과 같다.
- 서버에서 바뀌는 것(모두 0013 파일 안, 표와 데이터는 건드리지 않는다): 가격표 `fps_price_table`에 2개 추가, 코인 전용 목록 `fps_coin_only`에 2개 추가, **가진 물건 목록 상한 `fps_owned_ok`를 64에서 96으로** 올림(상점 물건이 65개가 되어 64를 넘기 때문). 코인 값 함수와 API 서버(`skala-api`)는 그대로라 다시 배포하지 않는다.
- 실행하기 전에도 망가지는 것은 없다. 두 카드에 "코인으로만 살 수 있어요. 서버 업데이트 뒤에 열려요."가 보일 뿐이고 포인트와 코인은 줄지 않는다. 게임 배포와 SQL 실행은 어느 쪽이 먼저여도 안전하다.
- 상한을 올리기 전(0013 전)에는 물건을 64개 넘게 가진 계정이 저장에 실패할 수 있다. 지금은 아무도 65개를 가질 수 없어서(새 두 캐릭터가 아직 팔리지 않으니까) 문제가 생기지 않는다. 그래도 0013은 게임 배포와 같은 날 해 두는 것이 좋다.

### 00-1. 실행

1. Supabase 대시보드 → 실서버 프로젝트 → **SQL Editor** → 새 쿼리에서 실행한 번호 목록을 본다.

```sql
select version from public.fps_schema_migrations order by version;
```

   - 목록에 `4`와 `6`이 있으면 다음 단계로 간다.
   - `4`가 없으면 3-1절(0004)부터, `6`이 없으면 0절(0006)부터 하고 돌아온다.
   - 목록에 이미 `13`이 있으면 한 것이다. 00-2로 간다(여러 번 실행해도 안전하니 다시 해도 된다).
2. 저장소의 `supabase/migrations/0013_idol_characters.sql` 전체를 복사한다(이 브랜치가 main에 들어간 뒤의 것).
3. 새 쿼리에 붙여 넣고 **Run**. 아래쪽에 `Success. No rows returned`가 나오면 된 것이다.
4. 1번의 SQL을 다시 실행한다. 목록에 `13`이 보여야 한다.

### 00-2. SQL로 확인

```sql
select public.fps_features() -> 'prices' ->> 'av_idol_m' as ace,
       public.fps_features() -> 'prices' ->> 'av_idol_f' as aria,
       (select count(*) from jsonb_object_keys(public.fps_features() -> 'prices')) as items,
       public.fps_coin_only('av_idol_m')  as ace_coin_only,
       public.fps_coin_only('av_idol_f')  as aria_coin_only,
       public.fps_coin_price('av_idol_m') as ace_coins,
       public.fps_coin_price('av_idol_f') as aria_coins;
```

| 칸 | 나와야 하는 값 |
|---|---|
| `ace` | `6900` |
| `aria` | `6900` |
| `items` | `65` |
| `ace_coin_only` | `true` |
| `aria_coin_only` | `true` |
| `ace_coins` | `690` |
| `aria_coins` | `690` |

### 00-3. 게임 화면으로 확인

1. 게임을 새로고침한다.
2. 무기고 → **캐릭터** 탭. 타이탄 다음에 에이스, 아리아가 있고 둘 다 `코인 전용` 표시와 "전투 분석 장비" 줄이 있다.
3. 두 카드에는 포인트 값과 포인트 구매 버튼이 없고, 값 칸에 "코인 690개"가 보인다.
4. (선택) 코인으로 하나를 사 보는 방법은 3-4절과 같다. SQL의 `av_nova`를 `av_idol_m`이나 `av_idol_f`로 바꿔 본다.

### 00-4. 문제 해결

| 보이는 것 | 왜 | 할 일 |
|---|---|---|
| 두 카드에 "코인으로만 살 수 있어요. 서버 업데이트 뒤에 열려요." | 0013을 아직 안 했거나 옛 탭이다 | 00-1, 새로고침 |
| 00-2의 `items`가 `63` | 0013 전이다(0006까지만 했다) | 00-1 |
| 00-2의 `items`가 `60`이나 `49` | 0006이나 0004도 안 했다 | 3-1, 0-1을 차례로 한 뒤 00-1 |
| 새 캐릭터 모습이 기본 대원(보병)과 똑같다 | 게임 쪽 모양 작업이 아직 배포되지 않았다. 서버와는 관계없다 | 게임 배포를 기다린다(산 기록은 그대로 남는다) |

## 0. 마이그레이션 0006 실행 (2026-12-03)

키가 다른 코인 전용 캐릭터 3종을 상점에서 여는 일이다. **SQL Editor에서 `supabase/migrations/0006_height_characters.sql` 파일 하나를 실행한다.** 약 3분.
이 파일은 처음에 `0005_height_characters.sql`이라는 이름이었다(관리자 콘솔이 0005를 먼저 써서 0006으로 옮겼다). 옛 이름 파일을 이미 실행했어도 0006을 한 번 더 실행한다. 내용은 같고 여러 번 실행해도 안전하며, 번호 기록 6이 남는다.
0004(아래 1절부터의 일)를 아직 안 했다면 0004를 먼저 하고 이어서 0006을 한다. 번호 파일은 늘 작은 번호부터 차례로 실행한다.

| 물건 | id | 값 | 사는 방법 | 보이는 키 |
|---|---|---|---|---|
| 돌풍 (코인 전용) | `av_gust` | 코인 520개 | **코인으로만** | 작다(0.93배) |
| 벡터 (코인 전용) | `av_vector` | 코인 540개 | **코인으로만** | 보통(1배) |
| 타이탄 (코인 전용) | `av_titan` | 코인 640개 | **코인으로만** | 크다(1.05배) |

- **키는 보이는 모습만 다르다.** 맞는 판정(히트박스)은 모든 캐릭터가 같아서, 작은 캐릭터를 사도 덜 맞지 않는다. 그래서 서버에서 키를 다룰 것은 없다.
- 서버에서 바뀌는 것(모두 0006 파일 안, 표와 데이터는 건드리지 않는다): 가격표 `fps_price_table`에 3개 추가, 코인 전용 목록 `fps_coin_only`에 3개 추가. 코인 값 함수와 API 서버(`skala-api`)는 그대로라 다시 배포하지 않는다.
- 실행하기 전에도 망가지는 것은 없다. 세 카드에 "코인으로만 살 수 있어요. 서버 업데이트 뒤에 열려요."가 보일 뿐이고 포인트와 코인은 줄지 않는다. 게임 배포와 SQL 실행은 어느 쪽이 먼저여도 안전하다.

### 0-1. 실행

1. Supabase 대시보드 → 실서버 프로젝트 → **SQL Editor** → 새 쿼리에서 지금 번호를 본다.

```sql
select max(version) from public.fps_schema_migrations;
```

   - `4`면 그대로 다음 단계로 간다.
   - `3` 이하면 0004부터 한다(3-1절). 그 뒤 여기로 돌아온다.
   - `5`면 이미 한 것이다. 0-2로 간다.
2. 저장소의 `supabase/migrations/0006_height_characters.sql` 전체를 복사한다(이 브랜치가 main에 들어간 뒤의 것).
3. 새 쿼리에 붙여 넣고 **Run**. 아래쪽에 `Success. No rows returned`가 나오면 된 것이다.
4. 번호를 다시 본다. `5`가 나와야 한다.

### 0-2. SQL로 확인

```sql
select public.fps_features() -> 'prices' ->> 'av_gust'  as gust,
       public.fps_features() -> 'prices' ->> 'av_titan' as titan,
       (select count(*) from jsonb_object_keys(public.fps_features() -> 'prices')) as items,
       public.fps_coin_only('av_vector') as vector_coin_only,
       public.fps_coin_only('av_medic')  as medic_coin_only,
       public.fps_coin_price('av_gust')  as gust_coins,
       public.fps_coin_price('av_titan') as titan_coins;
```

| 칸 | 나와야 하는 값 |
|---|---|
| `gust` | `5200` |
| `titan` | `6400` |
| `items` | `63` |
| `vector_coin_only` | `true` |
| `medic_coin_only` | `false` |
| `gust_coins` | `520` |
| `titan_coins` | `640` |

### 0-3. 게임 화면으로 확인

1. 게임을 새로고침한다.
2. 무기고 → **캐릭터** 탭. 노바 다음에 돌풍, 벡터가, 백호 다음에 타이탄이 있고 셋 모두 `코인 전용` 표시와 "전투 분석 장비" 줄이 있다.
3. 세 카드에는 포인트 값과 포인트 구매 버튼이 없고, 값 칸에 "코인 520개", "코인 540개", "코인 640개"가 보인다.
4. (선택) 코인으로 하나를 사 보는 방법은 3-4절과 같다. 노바 대신 `av_gust`처럼 새 id로 SQL을 바꿔 본다.

### 0-4. 문제 해결

| 보이는 것 | 왜 | 할 일 |
|---|---|---|
| 세 카드에 "코인으로만 살 수 있어요. 서버 업데이트 뒤에 열려요." | 0006을 아직 안 했거나 옛 탭이다 | 0-1, 새로고침 |
| 0-2의 `items`가 `60` | 0006 전이다(0004까지만 했다) | 0-1 |
| 0-2의 `items`가 `49` | 0004도 안 했다 | 3-1부터, 그다음 0-1 |
| 0-1에서 번호가 `4`가 아니라 `3` | 0004를 아직 안 했다 | 3-1 먼저 |
| 타이탄이 크게 보이는데 머리 꼭대기를 쏴도 안 맞는다는 건의 | 정상이다. 판정은 모든 캐릭터가 같은 크기라 높이 묶은 상투 끝은 판정 밖이다(작은 돌풍은 반대로 머리 위 빈 곳도 머리 판정) | 없음. 공정하게 하려고 일부러 그렇게 했다(`docs/art/CHARACTER_ART.md` 5.1절) |

## 1. 무엇이 바뀌었나 (0004)

| 물건 | id | 값 | 사는 방법 |
|---|---|---|---|
| 의무병 · 저격수 · 파일럿 (정예) | `av_medic` · `av_marksman` · `av_pilot` | 2,400 · 2,800 · 3,200 P | 포인트 또는 코인(240 · 280 · 320) |
| 스펙터 · 기계병 (특수) | `av_specter` · `av_mech` | 4,000 · 4,500 P | 포인트 또는 코인(400 · 450) |
| 노바 · 백호 (**코인 전용**) | `av_nova` · `av_baekho` | 코인 490 · 590 | **코인으로만.** 포인트로는 살 수 없다 |
| 하트 날리기 · 잠깐 휴식 · 에어 기타 · 승전 스텝 (이모트) | `heartPop` · `sitDown` · `airGuitar` · `shuffle` | 500 · 700 · 900 · 1,200 P | 포인트 또는 코인(50 · 70 · 90 · 120) |

- 새 캐릭터 7종은 **전투 분석 장비**를 쓴다: 맞힌 적의 남은 체력과 입힌 피해가 화면에 보인다(`docs/BALANCE.md` 8절). 이 기능은 서버 작업 없이 게임 코드만으로 돈다. 캐릭터를 가진 사람에게만 보이므로, 아래 SQL을 실행해 캐릭터를 팔기 시작해야 쓰는 사람이 생긴다.
- 서버에서 바뀌는 것(모두 `supabase/migrations/0004_characters.sql` 안, 표와 데이터는 건드리지 않는다): 가격표 `fps_price_table`에 11개 추가, 코인 값 함수 `fps_coin_price`의 이모트 목록에 4개 추가, 새 함수 `fps_coin_only`(코인 전용 판별), 저장 함수 `fps_save_profile`이 코인 전용 물건을 포인트로 사는 길에서 버림.
- API 서버(Cloudflare Worker `skala-api`)는 **다시 배포하지 않는다.** 코인 구매 함수(`fps_api_buy_with_coins`)와 Worker 코드는 그대로다.

## 2. 용어와 값 지도

| 말 | 뜻 |
|---|---|
| 실서버 | 게임이 실제로 쓰는 Supabase 프로젝트. 주소는 `js/config.js`의 `supabase.url` |
| API 서버 | 로그인 연결과 코인을 맡는 Cloudflare Worker(`skala-api`). 주소는 `js/config.js`의 `api.url`. 이번에는 건드리지 않는다 |
| SQL Editor | Supabase 대시보드 왼쪽 메뉴의 SQL Editor. 여기서 실행한 SQL은 소유자 권한으로 바로 실서버에 들어간다 |
| 번호 파일(마이그레이션) | `supabase/migrations/` 안의 `0001_…`, `0002_…` 파일. 실서버에는 **아직 실행하지 않은 번호만** 순서대로 실행한다. 이번 것은 `0004_characters.sql` |
| `fps_schema_migrations` | 어느 번호까지 실행했는지 적히는 표. `select max(version) from public.fps_schema_migrations;`로 본다 |
| `supabase/schema.sql` | 번호 파일을 모두 이어 붙인 자동 사본. 새 Supabase 프로젝트를 처음 만들 때만 쓴다. 실서버에는 번호 파일을 쓴다 |
| 가격표 (`fps_price_table`) | 서버가 아는 물건과 값. 게임은 시작할 때 `fps_features`로 이 표를 받아, **여기에 같은 값으로 있는 물건만** 판다 |
| "구매 준비 중" | 게임 코드에는 있는데 실서버 가격표에는 아직 없는 물건의 버튼 글자. 눌러도 아무것도 줄지 않는다 |
| 코인 | 테스트 결제(토스)로 충전하는 잔액. `fps_players.coins`에 있고 서버만 바꾼다. 코인 값 = 포인트 값 ÷ 10(올림) |
| 코인 전용 (`fps_coin_only`) | 포인트로는 못 사고 코인으로만 사는 물건. 0004 뒤에는 `av_nova`, `av_baekho` 둘, 0006 뒤에는 `av_gust`, `av_vector`, `av_titan`까지 다섯, 0013 뒤에는 `av_idol_m`, `av_idol_f`까지 일곱 |

## 3. 순서

> 게임 코드(이 브랜치)가 main에 들어가 배포되는 것과 SQL 실행은 어느 쪽이 먼저여도 안전하다.
> 코드가 먼저면 새 물건이 "구매 준비 중"으로 닫혀 있고, SQL이 먼저면 옛 화면은 새 물건을 모를 뿐이다.

### 3-1. 마이그레이션 0004 실행 (필수)

1. Supabase 대시보드 → 실서버 프로젝트 → **SQL Editor** → 새 쿼리에서 지금 번호를 본다.

```sql
select max(version) from public.fps_schema_migrations;
```

   - `3`이면 그대로 다음 단계로 간다.
   - `3`보다 작거나 표가 없다는 오류면, 빠진 번호부터 먼저 실행한다(`docs/DB_MIGRATION_SOP.md` 3-2).
   - `4`면 이미 한 것이다. 3-2로 간다.
2. 저장소의 `supabase/migrations/0004_characters.sql` 전체를 복사한다(이 브랜치가 main에 들어간 뒤의 것).
3. 새 쿼리에 붙여 넣고 **Run**. 아래쪽에 `Success. No rows returned`가 나오면 된 것이다.
4. 번호를 다시 본다. `4`가 나와야 한다.

### 3-2. SQL로 확인

SQL Editor에서(번호 확인에 더해, 값이 실제로 들어갔는지 본다):

```sql
select public.fps_features() -> 'prices' ->> 'av_medic'  as medic,
       public.fps_features() -> 'prices' ->> 'av_baekho' as baekho,
       public.fps_features() -> 'prices' ->> 'shuffle'   as shuffle,
       (select count(*) from jsonb_object_keys(public.fps_features() -> 'prices')) as items,
       public.fps_coin_only('av_nova')   as nova_coin_only,
       public.fps_coin_only('av_medic')  as medic_coin_only,
       public.fps_coin_price('av_nova')  as nova_coins,
       public.fps_coin_price('shuffle')  as shuffle_coins;
```

| 칸 | 나와야 하는 값 |
|---|---|
| `medic` | `2400` |
| `baekho` | `5900` |
| `shuffle` | `1200` |
| `items` | `60`(0006까지 했으면 `63`) |
| `nova_coin_only` | `true` |
| `medic_coin_only` | `false` |
| `nova_coins` | `490` |
| `shuffle_coins` | `120` |

### 3-3. 게임 화면으로 확인

1. 게임을 새로고침한다(열려 있던 탭은 시작할 때 받은 옛 가격표를 들고 있다).
2. 무기고 → **캐릭터** 탭.
   - 의무병·저격수·파일럿에 `정예`, 스펙터·기계병에 `특수`, 노바·백호에 `코인 전용` 표시가 붙어 있다.
   - 새 캐릭터 7종에 "전투 분석 장비: 맞힌 적의 남은 체력과 입힌 피해를 본다" 줄이 있다.
   - 의무병 버튼이 "구매 준비 중"이 아니라 **"구매 2,400 P"**다(포인트가 모자라면 버튼은 꺼져 있고 "… 더 필요해요"가 보인다).
   - 노바·백호 카드에는 포인트 값과 포인트 구매 버튼이 없고, 값 칸에 "코인 490개" · "코인 590개"가 보인다.
3. 무기고 → **이모트** 탭: 새 이모트 4종 버튼이 "구매 500 P"처럼 값으로 보인다.

### 3-4. (선택) 코인 전용 캐릭터를 실제로 사 보기

1. 닉네임이 서버에 등록된 계정으로 무기고 → **코인** 탭에서 코인을 충전한다(테스트 결제라 실제 돈은 나가지 않는다). 노바는 490개가 필요하다.
2. 캐릭터 탭 → 노바 카드의 **"코인 490개로 사기"**를 누른다.
3. 버튼이 "장착"으로 바뀌면 눌러서 입는다. 포인트는 그대로여야 한다.
4. SQL로 보기(닉네임은 대소문자 무시):

```sql
select name, points, coins, owned ? 'av_nova' as has_nova, loadout ->> 'avatar' as avatar
from public.fps_players where name_key = lower('내닉네임');
```

`has_nova`가 `true`, `avatar`가 `av_nova`(장착했다면)이고 `points`가 사기 전과 같으면 끝. 코인을 쓴 기록은 `fps_coin_ledger`에 `reason = 'spend'`, `item = 'av_nova'`로 남는다.

## 4. 문제 해결

| 보이는 것 | 왜 | 할 일 |
|---|---|---|
| 새 캐릭터·이모트가 전부 "구매 준비 중" | 3-1(0004 실행)을 아직 안 했다. 포인트·코인은 안전하다 | 3-1 |
| 3-1을 했는데도 "구매 준비 중" | 옛 탭이다(시작할 때 받은 가격표를 들고 있다) | 새로고침 |
| 3-2에서 `fps_coin_only` 함수가 없다는 오류 | 0004를 아직 실행하지 않았다(`max(version)`이 3 이하) | 3-1 |
| 3-1에서 `fps_schema_migrations` 표가 없다는 오류 | 번호 파일 방식(0001)부터 아직 안 했다 | `docs/DB_MIGRATION_SOP.md` 3-2를 처음부터 |
| 3-2의 `items`가 `49` | 가격표가 옛 것이다(0004 전) | 3-1 |
| 노바·백호 카드에 "코인으로만 살 수 있어요. 서버 업데이트 뒤에 열려요." | 3-1 전이거나 옛 탭 | 3-1, 새로고침 |
| 노바·백호 카드에 "… 지금은 코인을 쓸 수 없어요(서버 연결이 필요해요)." | 오프라인이거나 API 서버(`skala-api`)에 닿지 못했다. 또는 코인 기능이 꺼져 있다 | 네트워크 확인 뒤 새로고침. 계속되면 브라우저에서 API 서버 주소(`js/config.js`의 `api.url`) 뒤에 `/features`를 붙여 열어 `"ok":true`와 `"coins":{"enabled":true}`가 보이는지 본다 |
| 노바·백호 카드에 "… 닉네임이 서버에 등록된 뒤에 코인을 쓸 수 있어요." | 닉네임을 아직 서버에 등록하지 못한 계정이다 | 마이페이지에서 닉네임을 정하고 다시 연다 |
| "코인 490개로 사기"가 꺼져 있고 "코인이 N개 모자라요" | 코인이 모자란다 | 코인 탭에서 충전 |
| 코인으로 샀는데 캐릭터가 안 보인다 | 화면이 서버 값을 아직 못 받았다 | 새로고침. 3-4의 SQL로 `has_nova`를 본다. `false`면 코인도 안 빠졌는지 `coins`를 같이 본다 |
| 누가 노바를 포인트로 샀다고 한다 | 그럴 수 없다. 게임과 서버가 모두 막는다(서버는 저장할 때 버린다) | 3-4의 SQL로 `has_nova`와 `fps_coin_ledger`를 본다 |

## 5. 앞으로 캐릭터·이모트를 더 넣을 때

1. `js/core/avatar-defs.js`(캐릭터) 또는 `js/core/consts.js` `EMOTES`(이모트)에 id와 `price`를 넣는다.
2. `supabase/migrations/`에 다음 번호 파일(예: `0007_…sql`)을 만들어 `fps_price_table`을 새 id와 값까지 넣어 다시 정의한다(`0004_characters.sql`을 본보기로). 이모트면 `fps_coin_price`의 이모트 목록에도 같은 순서로, 코인 전용이면 `fps_coin_only`의 목록에도 넣는다. 그다음 `node tools/check-migrations.mjs --write`로 `schema.sql` 사본을 다시 만든다(`npm test`가 서로 다르면 떨어진다). `schema.sql`을 직접 고치지 않는다.
3. 상점 물건 수가 `fps_owned_ok`의 상한을 넘으면 같은 번호 파일에서 상한부터 올린다. 0013이 상한을 96으로 올렸고 지금은 65개라 31개가 남는다.
4. main에 들어간 뒤 소유자가 그 번호 파일 하나를 3절처럼 실행한다.

## 덧붙임: 배포 직후 옛 화면이 남아 있을 때

새 캐릭터를 장착한 사람이 캐시에 남은 옛 게임 화면(새 캐릭터를 모르는 버전)으로 들어오면, 그 화면은 모르는 캐릭터를 기본 캐릭터(보병)로 읽어 그대로 저장한다. 산 기록(가진 물건)은 서버가 줄이지 않으므로 사라지지 않고, 장착만 보병으로 돌아간다. 새 화면에서 다시 장착하면 된다. 배포한 뒤 한동안 "장착이 풀렸다"는 건의가 오면 이 경우다(강력 새로고침 안내).
