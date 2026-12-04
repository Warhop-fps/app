<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 친구 목록(docs/SOCIAL_PLAN.md 5절 S2)을 실서버에서 켜는 절차(SOP). 마이그레이션 0009_friends.sql을 0008(칭호) 다음에 SQL Editor에서 실행하고 확인한다.
           용어 풀이, 값 지도, 단계별 명령과 성공 모습, 실패 표, 비상 끄기, 삭제 요청 처리, 개발 중에 확인한 것.
-->
# 친구 목록 켜기 (SOP)

친구 탭, 받은 요청 점, [같이 하기]는 게임 코드에 이미 들어 있다. **서버에 0009를 실행하기 전에는** 친구 탭이 "친구 기능이 아직 열리지 않았어요."만 보이고 다른 화면은 그대로다.
소유자가 할 일은 **SQL 한 파일을 실행하고 확인 SQL 두 개를 보는 것**뿐이다. Worker, 중계 서버는 다시 배포하지 않는다.

## 0. 한눈에

| 순서 | 할 일 | 누가 |
|---|---|---|
| 1 | 이 PR을 main에 합친다(#89 프로필 마이페이지, #90 파티 초대 링크, #95 랭킹은 이미 합쳐졌다. 대기실의 초대 띠는 #90의 초대 링크와 복사를 그대로 쓴다) | 소유자 |
| 2 | 0008(칭호, #97로 main에 들어왔다)이 실서버에 들어갔는지 본다. 아직이면 0008을 먼저 실행한다 | 소유자 |
| 3 | SQL Editor에서 `supabase/migrations/0009_friends.sql`을 실행한다 | 소유자 |
| 4 | 확인 SQL(3-4)과 게임 화면(3-5)으로 확인한다 | 소유자 |
| 5 | 개인정보처리방침의 친구 줄 문구를 확인하고 시행일을 바꾼다(3-6) | 소유자 |

## 1. 용어 풀이

| 말 | 뜻 |
|---|---|
| 마이그레이션 | DB 구조를 바꾸는 SQL 파일 하나. 번호 순서대로 한 번씩 실행한다(`docs/DB_MIGRATION_SOP.md`) |
| 0008 칭호 | main에 있는 `0008_titles.sql`(#97). 특별 훈장 칸(`honors`)과 `fps_get_profile`을 바꾼다. 실행 절차는 `docs/TITLES.md` 5-3절 1단계 |
| 0009 친구 | 이 PR의 `0009_friends.sql`. 친구 코드 표, 친구 관계 표, 친구 함수 6개, 마지막 접속 칸(`last_seen_at`)을 더한다 |
| 친구 코드 | 사람마다 하나씩 생기는 `WH-7K3Q-9P` 모양 코드. 닉네임은 바뀌므로 코드로 친구를 찾는다. 헷갈리는 0, O, 1, I, L은 쓰지 않는다 |
| RPC 함수 | 게임이 부르는 DB 함수. 친구 기능은 `fps_friend_code`, `fps_friend_request`, `fps_friend_respond`, `fps_friend_remove`, `fps_friend_block`, `fps_friend_list` 여섯 개만 부른다 |
| security definer | 함수가 소유자 권한으로 표를 읽고 쓰는 방식. 표 자체는 아무에게도 열지 않고(RLS 켬, 권한 회수) 함수 안의 규칙으로만 쓴다 |
| 기기 토큰 | 브라우저가 가진 무작위 값. 함수는 이것으로 "부른 사람이 누구인지"만 찾는다. 남의 목록을 읽을 인자가 없다 |
| 차단 숨김 | A가 B를 차단하면 B의 화면에는 A가 어디에도 보이지 않고, B가 A의 코드로 요청하면 "그런 코드가 없어요"와 같은 답이 간다(차단을 알리지 않는다) |
| 빈 줄(none) | 거절, 친구 삭제, 요청 취소, 차단 풀기를 하면 관계 줄을 지우지 않고 비운다(상태 `none`, 요청한 사람 칸 비움). 마이그레이션에 delete 문을 쓰지 않는 저장소 규칙 때문이다. 빈 줄은 어느 목록에도 나오지 않고, 같은 두 사람의 다음 요청이 다시 쓴다 |
| 최근 접속 | 친구 목록을 읽을 때(메뉴가 5분에 한 번까지 읽는다) 적는 시각. 친구에게는 5분, 1시간, 1일 단위로 뭉갠 값만 보인다 |
| 404(닫힘) | 0009를 실행하기 전 서버는 친구 함수를 몰라 404로 답한다. 게임은 이것을 "아직 열리지 않았어요"로 보이고 5분에 한 번만 다시 묻는다 |
| `notify pgrst` | Supabase API가 새 함수를 바로 알아보게 하는 문장. 0009 파일 끝에 들어 있다 |

## 2. 값 지도

| 무엇 | 값 / 자리 |
|---|---|
| 실서버 Supabase 주소 | `js/config.js`의 `supabase.url` (`https://zqlsrkxxibfnsfahkogn.supabase.co`) |
| 실행할 파일 | `supabase/migrations/0009_friends.sql` (그 전에 0008 `0008_titles.sql`) |
| 먼저 있어야 하는 것 | 0001(기기 토큰 함수, 요청 상한 표, pgcrypto). 실서버에는 이미 있다 |
| 확인 SQL | 3-4절. 버전 목록에 `8 titles`, `9 friends`가 있어야 한다 |
| 한도 | 친구 100명, 받은 요청 대기 50개, 보낸 요청 대기 50개, 차단 200명 |
| 요청 상한 | 한 사람이 1분에 6번, 하루 40번, 같은 IP에서 한 시간 200번(틀린 코드로 찾아보는 것도 센다). 차단은 1분에 20번 |
| 개인정보처리방침 | `privacy.html` 1번 표의 "친구 목록" 줄(그 위의 주석이 "소유자 확인 필요") |
| 게임에서 보는 곳 | 메뉴 프로필(이름 단추) → 요원 기록부 → **친구** 탭. 받은 요청이 있으면 프로필 단추 옆에 숫자 점 |

## 3. 순서

> **0008 → 0009 → 확인.** 0009는 0008의 내용에 기대지 않고 겹치는 것도 없다(0008: `honors` 칸, `fps_get_profile`, 운영자 훈장 함수 / 0009: `last_seen_at` 칸, 친구 표와 함수). 그래도 번호 순서대로 한다.
> 0009는 `fps_get_profile`을 다시 정의하지 않는다. 그래서 0008을 0009보다 늦게 실행해도 칭호가 지워지지 않는다.
> 0010(랭킹, #95)은 0009와 서로 기대지 않는다. 랭킹이 먼저 머지돼 실서버에 0010을 먼저 실행했어도 그 뒤에 0009를 실행하면 된다(버전 목록에 8, 10이 있고 9만 빠진 상태가 정상이다).

### 3-1. 최신 main 받기

```powershell
cd E:\jobFolder\skala-data\team-project\fps
git checkout main
git pull
```

성공 모습: `supabase\migrations` 폴더에 `0009_friends.sql`이 보인다.

### 3-2. 0008이 들어갔는지 보기

Supabase 대시보드 → 게임 프로젝트(주소가 값 지도와 같은지 확인) → **SQL Editor** → **New query**:

```sql
select version, name from public.fps_schema_migrations order by version;
```

- `8 titles`가 있으면 3-3으로.
- 없으면 `0008_titles.sql`을 먼저 실행한다(`docs/TITLES.md` 5-3절 1단계: SQL Editor에 파일 내용을 통째로 붙여 넣고 Run).
  급하게 친구를 먼저 켜야 하면 0009를 먼저 실행해도 망가지지는 않는다. 그때는 버전 목록에 8이 빠져 있으니 0008을 나중에 꼭 실행한다.

### 3-3. 0009 실행

1. SQL Editor → **New query**.
2. `supabase/migrations/0009_friends.sql`을 메모장 등으로 열어 **전체** 복사 → 붙여 넣기 → **Run**.
3. 성공 모습: 아래에 `Success. No rows returned`.
   - 두 번 실행해도 괜찮다(표와 칸은 없을 때만 만들고, 함수는 같은 내용으로 바꾼다. 데이터는 지우지 않는다).

### 3-4. 확인 SQL

새 query에 아래를 붙여 넣고 **Run**. 결과 줄이 여럿이면 SQL Editor 아래의 결과 탭을 차례로 본다.

```sql
-- 1) 번호 기록: 9 friends가 있어야 한다
select version, name from public.fps_schema_migrations where version >= 8 order by version;

-- 2) 표: 두 표 모두 있고 RLS가 켜져 있어야 한다(rls = true)
select c.relname as table_name, c.relrowsecurity as rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('fps_friend_codes', 'fps_friends') order by 1;

-- 3) 권한: 게임(anon)은 함수 여섯 개만 부르고, 표와 내부 함수는 못 쓴다
select
  has_function_privilege('anon', 'public.fps_friend_list(text)', 'execute')          as anon_list,      -- true
  has_function_privilege('anon', 'public.fps_friend_request(text, text)', 'execute') as anon_request,   -- true
  has_function_privilege('anon', 'public.fps_friend_code_of(bigint)', 'execute')     as anon_internal,  -- false
  has_table_privilege('anon', 'public.fps_friends', 'select')                        as anon_table;     -- false

-- 4) 함수 수: 브라우저 함수 6개는 security definer(true), 내부 함수 8개는 false
select p.prosecdef as definer, count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'fps_friend%' group by 1 order by 1;
```

성공 모습:

| 결과 | 기대 |
|---|---|
| 1) | `9 friends` 한 줄(0008을 했으면 `8 titles`도) |
| 2) | `fps_friend_codes true`, `fps_friends true` |
| 3) | `anon_list true`, `anon_request true`, `anon_internal false`, `anon_table false` |
| 4) | `false 8`, `true 6` |

### 3-5. 게임에서 확인

1. 평소 쓰는 브라우저로 배포된 게임 주소를 **새로 고침**한다(0009 전의 404를 기억한 탭은 5분 동안 다시 묻지 않는다).
2. 메뉴 → 프로필(이름 단추) → **친구** 탭.
3. 성공 모습: 위에 **내 친구 코드**(`WH-XXXX-XX`)가 보이고, 친구 추가 칸과 "아직 친구가 없어요. 친구 코드를 주고받아 보세요." 빈 목록이 보인다. 기록 탭의 닉네임 칸 아래에도 같은 코드가 보인다.
4. (선택) 다른 브라우저(시크릿 창 등)에서 다른 닉네임으로 들어가 첫 브라우저의 코드로 요청을 보낸다. 첫 브라우저 메뉴의 프로필 단추 옆에 숫자 `1`이 뜨고(늦으면 새로 고침), 친구 탭에서 수락하면 서로의 친구 목록에 보인다.

### 3-6. 개인정보처리방침 문구 확인

`privacy.html` 1번 표의 "친구 목록" 줄은 초안이다. 문구를 읽어 보고 고칠 곳이 있으면 고친 뒤, 바로 위의 주석 줄(`소유자 확인 필요`)을 지우고 맨 위 **시행일**을 0009를 실행한 날로 바꾼다.

## 4. 실패 시

| 보이는 것 | 뜻 | 할 일 |
|---|---|---|
| 친구 탭에 "친구 기능이 아직 열리지 않았어요." | 0009를 안 했거나, API가 새 함수를 아직 모르거나, 탭이 옛 404를 기억한다 | 3-4의 1)로 실행 확인 → SQL Editor에서 `notify pgrst, 'reload schema';` 실행 → 게임 새로 고침 |
| 0009 실행 중 `function public.fps_token_hash(text) does not exist` 또는 `relation "public.fps_rate" does not exist` | 0001이 없는 프로젝트에 실행했다 | 프로젝트 주소 확인. 맞는 프로젝트면 `docs/DB_MIGRATION_SOP.md`대로 0001부터 |
| 0009 실행 중 `function gen_random_bytes(integer) does not exist` | pgcrypto 확장이 없다 | `create extension if not exists pgcrypto with schema extensions;` 실행 뒤 0009를 다시 실행 |
| 3-4의 1)에 9가 없다 | 0009가 끝까지 실행되지 않았다(붙여 넣기가 잘렸을 수 있다) | 파일 **전체**를 다시 붙여 넣고 Run |
| 3-4의 1)에 9는 있고 8이 없다 | 0009를 먼저 실행했다 | 망가진 것은 없다. 0008을 실행한다 |
| 3-4의 3)에서 `anon_internal` 또는 `anon_table`이 true | 누군가 권한을 따로 열었다 | 0009를 다시 실행하면 회수 문장이 다시 돈다. 그래도면 개발자에게 알린다 |
| 친구 탭이 "친구 목록을 불러오지 못했어요." | 네트워크 문제나 서버 오류 | [다시 시도]. 계속되면 Supabase 대시보드의 Logs → API에서 `fps_friend_list` 오류를 본다 |
| 요청할 때 "요청이 너무 잦아요" | 요청 상한(1분 6번, 하루 40번)에 걸렸다 | 정상 동작. 1분(하루 한도면 다음 날) 뒤 다시 |
| 요청할 때 "그 코드의 대원을 찾지 못했어요." | 코드가 틀렸거나, 상대가 나를 차단했다(차단은 알리지 않는다) | 코드를 다시 확인한다 |
| [같이 하기]를 눌렀는데 "만든 방이 목록에 없어요" | 친구가 방을 만들지 않았거나 방장이 아니다 | 정상 동작. 내가 방을 만들면 대기실 위에 초대 링크 복사 띠가 뜬다 |
| 초대 링크를 받은 친구가 같은 방에 안 들어간다 | 링크를 연 친구의 게임이 옛 버전이거나(새로고침 전), 그 사이 방이 꽉 찼거나 경기가 시작됐거나 닫혔다 | 친구에게 새로고침 뒤 링크를 다시 열게 한다. 방이 없어졌으면 새 방을 만들어 링크를 다시 보낸다 |

## 5. 비상 끄기와 되돌리기

친구 기능에 문제가 생겨 급히 끄려면 함수 여섯 개만 지운다. **표와 데이터는 그대로 남는다.** 게임은 404를 받아 "아직 열리지 않았어요"로 돌아간다.

```sql
drop function if exists public.fps_friend_code(text);
drop function if exists public.fps_friend_request(text, text);
drop function if exists public.fps_friend_respond(text, text, boolean);
drop function if exists public.fps_friend_remove(text, text);
drop function if exists public.fps_friend_block(text, text);
drop function if exists public.fps_friend_list(text);
notify pgrst, 'reload schema';
```

다시 켜려면 3-3처럼 0009 파일 전체를 다시 실행한다(지운 함수가 다시 생기고, 쌓인 친구 관계는 그대로 이어진다).

## 6. 삭제 요청 처리

개인정보 삭제 요청으로 `fps_players`의 한 사람을 지우면 그 사람의 친구 코드와 친구 관계 줄은 함께 지워진다(`on delete cascade`). 친구 정보만 지워 달라는 요청이면:

```sql
-- '닉네임'을 요청한 사람의 닉네임으로 바꾼다
delete from public.fps_friends
where a_id = (select id from public.fps_players where name_key = lower('닉네임'))
   or b_id = (select id from public.fps_players where name_key = lower('닉네임'));
update public.fps_players set last_seen_at = null where name_key = lower('닉네임');
```

친구 코드는 남겨도 된다(다른 정보와 이어지지 않는 무작위 값이다). 함께 지우려면 `delete from public.fps_friend_codes where player_id = (select id from public.fps_players where name_key = lower('닉네임'));`.

(선택) 끝난 관계의 빈 줄은 두 사람의 내부 번호와 시각만 가진다. 오래된 빈 줄을 정리하려면 가끔 아래를 실행한다(다시 요청하면 새 줄이 생기므로 게임에는 영향이 없다):

```sql
delete from public.fps_friends where status = 'none' and updated_at < now() - interval '90 days';
```

## 7. 개발 중에 확인한 것

- 실제 Postgres(PGlite)에서 0001~0010(0008 칭호, 0010 랭킹 포함)을 차례로 두 번 실행하고, 게임과 같은 `anon` 역할로 함수를 불러 137개 확인이 모두 통과했다:
  권한(표와 내부 함수를 못 씀), 친구 코드 모양과 맞추기, 요청과 수락, 서로 요청하면 바로 친구, 거절과 삭제(줄을 비우고 다음 요청이 다시 씀), 차단 숨김(차단당한 쪽은 요청도 목록도 없음),
  서로 차단 뒤 한쪽만 풀기, 요청 상한과 한도, 최근 접속 뭉갬과 5분 간격, 로그아웃한 토큰,
  0009와 0010 뒤에도 `fps_get_profile`이 0008의 것(`honors`를 돌려줌)이고 최근 접속은 내보내지 않음, 0009를 0008보다 먼저 실행한 뒤 0008을 실행해도 둘 다 동작함(3-2의 급할 때),
  0010을 0009보다 먼저 실행해도(0001~0008, 0010, 0009) 친구와 랭킹 함수가 모두 동작하고 버전 1~10이 한 번씩 남음.
  (이 확인 도구는 PGlite가 저장소 의존성이 아니라서 저장소에 넣지 않았다.)
- 저장소 시험: `tests/friends-sql.test.mjs`(SQL 글자 검사: 권한, 돌려주는 칸, 차단 숨김, 한도와 브라우저 상수 일치), `tests/friends.test.mjs`(브라우저 쪽 상태 흐름과 가짜 서버 계약).
- 화면 시험: `npm run qa:hidden -- --only friends`(받은 요청 점, 수락, 코드로 요청, 차단, 기록 탭 코드, 같이 하기, 초대 링크 띠, 0009 전 서버).
