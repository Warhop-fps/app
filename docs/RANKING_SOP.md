<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 랭킹(순위표) 켜기 절차(SOP). 실서버 Supabase에서 마이그레이션 0010을 실행하는 법, 0008(칭호), 0009(친구)와의 실행 순서,
           확인 SQL과 기대 결과, 게임과 운영 콘솔에서 확인하는 법, 평소 운영(빼기, 확인함, 되돌리기), 필요할 때만 하는 정비, 끄는 법, 실패 표.
           계획과 규칙은 docs/RANKING_PLAN.md. 이 문서의 SQL 블록은 실제 Postgres 17(PGlite)에서 그대로 돌려 확인했다(9절).
-->
# 랭킹 켜기 (따라 하기)

랭킹은 **게임 서버가 서명한 경기 결과**만으로 순위를 센다. 브라우저가 저장하는 전적은 쓰지 않는다.
이 문서대로 하면 실서버 DB에 순위 표와 함수가 생기고, 게임 메뉴의 [랭킹] 창과 운영 콘솔의 [순위] 쪽이 열린다.

- 소유자가 할 일은 **SQL Editor에서 파일 하나 실행(4절)** 이 전부다. Worker, 중계 서버, 게임 서버는 다시 배포하지 않는다.
- 운영 콘솔의 [순위] 쪽은 콘솔을 다시 빌드해 올려야 보인다(4-5).
- 실행하는 데 5분이면 된다. 여러 번 실행해도 안전하다(지우는 문장이 없다).

## 1. 용어 풀이

| 말 | 뜻 |
|---|---|
| 실서버 | 게임이 실제로 쓰는 Supabase 프로젝트 `warhop`. 주소는 `js/config.js`의 `supabase.url` |
| SQL Editor | Supabase 대시보드 왼쪽 메뉴의 SQL Editor. 여기서 실행한 SQL은 소유자 권한으로 바로 실서버에 들어간다 |
| 마이그레이션 0010 | `supabase/migrations/0010_ranking.sql` 파일 하나. 순위 표 셋, 순위 함수, 결과가 들어올 때 순위를 더하는 트리거를 만든다 |
| 번호 기록 표 | `fps_schema_migrations`. 어느 번호 파일까지 실행했는지 DB가 스스로 적는 표(`docs/DB_MIGRATION_SOP.md`) |
| 서명한 경기 결과 | 게임 서버(EC2)가 열쇠로 서명해 API Worker로 보낸 결과. DB의 `fps_match_results` 표에 한 판이 한 줄로 들어간다(0003). P2P 방(방장 브라우저가 판정하는 방)의 결과는 여기에 없으므로 순위에 들어가지 않는다 |
| 트리거 | 표에 줄이 들어올 때 DB가 저절로 부르는 함수. 0010은 `fps_match_results`에 결과가 들어오면 `fps_rank_on_result`가 순위를 더하게 한다. 순위 쪽이 실패해도 결과와 포인트는 그대로 들어간다 |
| 주간, 시즌 | 주간은 한국 시간 월요일 0시부터 7일. 시즌은 2026-11-30부터 42일(6주)씩, 시즌 1은 2027-01-10까지 |
| 종목 | 개인전 킬(`ffa`), 팀전 승리(`team`, 폭파 미션 포함), 좀비 최고 스테이지(`zombie`) |
| 보류 | 개인전 한 판에 킬이 15 이상이고 1분에 10킬보다 빠르면 그 사람을 순위표에서 잠시 숨긴다. 운영자가 [확인함]을 누르면 풀린다 |
| 운영자 표시 | 운영 콘솔의 [순위에서 빼기](모든 순위표에서 숨김), [확인함](보류를 풀고 다시 보류하지 않음), [되돌리기]. `fps_rank_marks` 표에 누가 언제 바꿨는지 남는다 |
| 로그인 | 구글이나 카카오 연결. 순위표에는 로그인한 회원만 보인다. 로그인하지 않은 회원의 기록도 쌓이고, 로그인하면 그 기간 기록이 그대로 보인다 |

## 2. 값 지도

| 무엇 | 값 / 자리 |
|---|---|
| 실서버 Supabase 주소 | `js/config.js`의 `supabase.url` (`https://zqlsrkxxibfnsfahkogn.supabase.co`, 프로젝트 이름 `warhop`) |
| 실행할 파일 | `supabase/migrations/0010_ranking.sql` 하나 |
| 먼저 있어야 하는 번호 | 1(기준선), 3(경기 결과), 5(운영 콘솔). 12-03 기준 실서버에 있다 |
| 실행 뒤 번호 기록 | `fps_schema_migrations`에 `10 | ranking` 한 줄 |
| 게임에서 보는 곳 | 메뉴 왼쪽 아래 작은 단추 줄, [도감] 옆의 [랭킹](트로피) |
| 운영 콘솔에서 보는 곳 | 왼쪽 메뉴 [순위] (콘솔을 다시 올린 뒤, `docs/ADMIN_CONSOLE_SOP.md` 3절 5단계) |
| 숫자 규칙 | 0010의 `fps_rank_rules()` 한곳(최소 판 수 주간 3, 시즌 10, 하루 30판, 회원 2명, 60초 등) |
| 계획 문서 | `docs/RANKING_PLAN.md` |

## 3. 실행 순서 (0008, 0009, 0010)

| 번호 | 내용 | 만든 브랜치 | 0010과의 관계 |
|---|---|---|---|
| 0008 | 칭호, 훈장 | main(PR #97) | 서로 기대지 않는다 |
| 0009 | 친구 | `feature/friends` | 서로 기대지 않는다 |
| 0010 | 랭킹(이 문서) | `feature/ranking` | 1, 3, 5만 필요하다 |

- **기본 순서는 0008 → 0009 → 0010** 이다. 셋 다 머지할 준비가 됐으면 이 순서로 하나씩 실행한다.
- 0008은 main에 들어왔다. 실서버에 아직 0008을 실행하지 않았다면 `docs/TITLES.md`대로 0008을 먼저 실행하는 것이 기본이다.
- 0009가 아직 머지 전이면(또는 0008을 아직 못 했으면) **0010만 먼저 실행해도 된다.** 나중에 0008, 0009를 실행할 때 0010을 다시 실행할 필요는 없다.
- `schema.sql` 전체나 `0001_baseline.sql`을 다시 실행하지 않는다. 0001을 통째로 다시 돌리면 나중에 바뀐 함수를 옛 것으로 덮을 수 있다. **번호 파일 하나만** 실행한다.
- 칭호를 순위표에 붙이는 일은 나중에 새 번호 파일로 한다(`docs/RANKING_PLAN.md` 7절, 8절). 0010에는 칭호가 없다.

## 4. 단계

### 4-1. 실행 전 확인 (1분)

1. Supabase 대시보드 → 프로젝트 `warhop`(주소가 값 지도와 같은지 확인) → **SQL Editor** → **New query**.
2. 아래를 붙여 넣고 **Run**:

```sql
select version, name from public.fps_schema_migrations order by version;
```

기대: `1`, `3`, `5`가 보인다(2, 4, 6, 7, 8, 9는 있어도 없어도 된다). `10`이 이미 있으면 실행한 적이 있다는 뜻이므로 4-3 확인으로 간다.

### 4-2. 0010 실행 (2분)

1. 파일 전체를 복사한다. 둘 중 편한 쪽:
   - GitHub: 이 PR → **Files changed** → `supabase/migrations/0010_ranking.sql` 오른쪽 **…** → **View file** → **Raw** → `Ctrl+A`, `Ctrl+C`.
   - 머지한 뒤라면 저장소 폴더의 `supabase\migrations\0010_ranking.sql`을 메모장으로 열어 `Ctrl+A`, `Ctrl+C`.
2. SQL Editor → **New query** → 붙여 넣기 → **Run**.
   - 실행 전에 "Potential issue detected" 같은 확인 창이 뜨면 **Run this query**를 눌러도 된다. 이 파일은 표를 만들고 바로 보호(RLS)를 켜며, 지우는 문장이 없다.
3. 기대: 아래에 `Success. No rows returned`.

### 4-3. 확인 SQL (1분)

새 query에 붙여 넣고 **Run**(한 줄로 답이 나온다):

```sql
-- [확인] 0010이 들어갔는가
select
  (select count(*) from public.fps_schema_migrations where version = 10) as migration_10,
  (select tgenabled from pg_trigger where tgname = 'fps_rank_on_result') as trigger_on,
  public.fps_rank_top('ffa', 'week', 5) ->> 'ok' as top_ok;
```

기대: `migration_10`이 `1`, `trigger_on`이 `O`(켜져 있음), `top_ok`가 `true`인 한 줄.

### 4-4. 게임에서 확인 (이 PR이 머지되고 게임이 배포된 뒤)

1. 배포된 게임 주소를 연다 → 닉네임을 정한 상태로 메뉴 → 왼쪽 아래 작은 단추 줄의 **[랭킹]**(트로피, [도감] 옆).
2. 기대: 창이 열리고 "이 종목은 아직 서버 판정 경기가 없어요. 서버 판정 방이 열리면 여기에 쌓여요."가 보인다. 게임 서버가 아직 결과를 보내지 않으므로 정상이다.
3. 아래 "내 순위" 칸에 "이번 기간 기록이 없어요. 서버 판정 방에서 한 판 해 보세요."가 보인다. 구글이나 카카오로 로그인하지 않았으면 뒤에 "로그인해야 순위에 보여요."와 [로그인하기] 단추가 붙는다.
4. "순위표를 준비하고 있어요. 곧 열려요."가 보이면 0010이 아직 실서버에 없다는 뜻이다(8절).

### 4-5. 운영 콘솔에서 확인 (선택, 콘솔을 다시 올린 뒤)

1. 콘솔을 다시 빌드해 올린다: `docs/ADMIN_CONSOLE_SOP.md` 3절 5단계(`npm run build:admin` → `npx wrangler pages deploy dist-admin --project-name warhop-admin`).
2. 콘솔에 로그인 → 왼쪽 **[순위]**. 기대: "아직 이 기간의 기록이 없어요"(결과가 없을 때). 종목과 기간을 바꿔도 같은 모양이다.
3. "서버에 순위 기능이 아직 없어요…"가 보이면 0010을 아직 실행하지 않았다(4-2).

## 5. 평소 운영

운영 콘솔 [순위] 쪽에서 종목과 기간을 고르면, 남에게 안 보이는 줄(보류, 로그인 안 함, 판 수 부족, 뺀 회원)까지 같은 순서로 보인다.

| 단추 | 하는 일 | 언제 |
|---|---|---|
| [순위에서 빼기] | 그 회원을 모든 종목, 모든 기간의 순위표에서 숨긴다. 기록은 계속 쌓인다. 본인 화면에는 "이 계정은 순위표에서 빠졌어요"가 보인다 | 부계정, 신고가 확인된 사람 |
| [확인함] | 빠른 킬 보류를 풀고 앞으로 보류하지 않는다 | 보류 줄의 "빠른 킬" 칸(예: 22킬 / 1분 50초)을 보고 문제없다고 판단했을 때 |
| [되돌리기] | 표시를 없앤다. 줄을 지우지 않고 '되돌림'으로 남겨 누가 언제 되돌렸는지 DB에 남는다 | 잘못 뺐을 때 |

까닭 칸에 적은 글(200자까지)과 바꾼 사람의 이메일이 아래 '운영자 표시' 표에 남는다.

콘솔을 쓸 수 없을 때만 SQL Editor에서 직접 뺀다(닉네임을 실제 값으로 바꿔서):

```sql
-- [빼기] 닉네임으로 회원 번호를 찾아 모든 순위표에서 뺀다
insert into public.fps_rank_marks (player_id, state, reason)
select p.id, 'excluded', 'SQL Editor에서 뺌' from public.fps_players p where p.name = '닉네임'
on conflict (player_id) do update set state = excluded.state, reason = excluded.reason, updated_at = now();
```

```sql
-- [되돌리기] 뺀 것을 되돌린다(줄은 남기고 표시만 없앤다)
update public.fps_rank_marks k set state = 'none', reason = null, updated_at = now()
from public.fps_players p where p.id = k.player_id and p.name = '닉네임';
```

기대: 오류 없이 끝난다. 맞게 바뀌었는지는 아래로 본다(닉네임이 틀렸으면 그 이름이 목록에 없다). 게임의 순위표는 다음에 창을 열 때 바뀐다.

```sql
-- [표시 보기] 최근에 바꾼 운영자 표시 10줄(none = 되돌림)
select p.name, k.state, k.reason, k.by_email, k.updated_at
from public.fps_rank_marks k join public.fps_players p on p.id = k.player_id
order by k.updated_at desc limit 10;
```

## 6. 정비 (필요할 때만)

평소에는 할 일이 없다. 아래는 개발자가 하라고 할 때나 표에 적힌 증상이 있을 때만 한다.

### 6-1. 트리거가 놓친 결과 다시 세기

순위 쪽 오류로 결과가 순위에 안 들어갔다면(결과와 포인트는 들어감), **0010 파일을 다시 실행**한다(4-2와 같다). 맨 아래 '이미 있는 결과 채우기'가 아직 안 센 결과만 센다. 이미 센 결과는 두 번 더하지 않는다.

### 6-2. 처음부터 다시 세기

숫자 규칙(`fps_rank_rules`)을 바꾼 새 번호 파일을 실행했거나, 결과를 손으로 지운 뒤에만 한다. 순위 합계와 장부를 비우고, 서명한 결과를 끝난 순서대로 다시 센다. 운영자 표시(빼기, 확인함)는 그대로 남는다.
지우는 문장이 있어서 실행 전에 Supabase가 "destructive operation" 확인 창을 띄운다. 이 블록이 맞으면 **Run this query**.

```sql
-- [다시 세기] 순위 합계와 장부를 비우고 서명한 결과를 끝난 순서대로 다시 센다. 운영자 표시(fps_rank_marks)는 그대로 둔다
begin;
delete from public.fps_rank_scores;
delete from public.fps_rank_entries;
do $$
declare
  v_id text;
begin
  for v_id in select m.result_id from public.fps_match_results m order by m.ended_at, m.result_id loop
    perform public.fps_rank_ingest(v_id);
  end loop;
end $$;
commit;
```

기대: `Success. No rows returned`. 결과가 많으면 오래 걸린다(개발 PC의 WASM Postgres로 3,060판에 6~39초, PC가 바쁠수록 길다. 실서버는 보통 더 빠르다). 중간에 오류나 시간 초과가 나면 아무것도 바뀌지 않는다(한 묶음으로 실행). 그때는 개발자에게 알린다.

### 6-3. 오래된 장부 줄 정리 (1년 뒤쯤, 선택)

장부(`fps_rank_entries`)는 한 판에 사람 수만큼 줄이 쌓인다. 순위 합계에는 영향이 없으므로 오래된 줄은 지워도 된다. 아주 많아졌을 때만 한다.

```sql
-- [장부 정리] 120일보다 오래된 장부 줄을 지운다. 순위 합계는 그대로다
delete from public.fps_rank_entries where ended_at < now() - interval '120 days';
```

### 6-4. 순위 세기를 잠깐 멈추기

결과와 포인트는 그대로 받고 순위만 멈춘다. 순위표는 멈춘 때의 모습으로 보인다.

```sql
-- [멈추기]
alter table public.fps_match_results disable trigger fps_rank_on_result;
```

```sql
-- [다시 켜기] 멈춘 동안 들어온 결과는 6-1(0010 다시 실행)로 센다
alter table public.fps_match_results enable trigger fps_rank_on_result;
```

## 7. 되돌리기 (랭킹 끄기)

게임의 [랭킹] 창을 "순위표를 준비하고 있어요"로 되돌리고 순위 세기를 멈춘다. 표와 기록은 남는다.

```sql
-- [끄기] 순위 읽기 함수 둘과 트리거를 없앤다. 표와 기록은 그대로 남는다
drop trigger if exists fps_rank_on_result on public.fps_match_results;
drop function if exists public.fps_rank_top(text, text, int);
drop function if exists public.fps_rank_me(text, text, text);
notify pgrst, 'reload schema';
```

다시 켜려면 0010을 다시 실행한다(4-2). 끈 동안 들어온 결과도 그때 센다.
게임 화면의 [랭킹] 단추까지 없애려면 코드 되돌리기(PR revert)가 필요하다.

## 8. 실패 표

| 보이는 것 | 뜻 | 할 일 |
|---|---|---|
| 4-2에서 `relation "public.fps_match_results" does not exist` | 0003(경기 결과)을 아직 안 했다 | `docs/DB_MIGRATION_SOP.md` 3-2의 4번(0003) 뒤에 0010을 다시 실행 |
| 4-2에서 `relation "public.fps_players" does not exist` 또는 `fps_identities` | 다른 프로젝트에 실행했다 | 대시보드의 프로젝트 이름과 주소(값 지도)를 확인하고 다시 |
| 4-2에서 `relation "public.fps_schema_migrations" does not exist` | 번호 기록 표가 없다 | `docs/ADMIN_CONSOLE_SOP.md` 4절 첫 줄대로 기록 표를 먼저 만들고 다시 |
| 4-2에서 다른 오류 | 붙여 넣기가 잘렸다 | 파일 **전체**를 다시 복사해 처음부터. 여러 번 실행해도 안전하다 |
| 게임 [랭킹] 창이 "순위표를 준비하고 있어요. 곧 열려요." | 실서버에 0010이 없거나 API가 새 함수를 아직 모른다 | 4-1로 10이 있는지 본다. 없으면 4-2. 있으면 SQL Editor에서 `notify pgrst, 'reload schema';` 실행 뒤 1분 기다려 게임을 새로고침 |
| 게임 [랭킹] 창이 "서버에 연결하지 못했어요" | 인터넷이나 Supabase가 잠깐 안 된다 | [다시 시도]. 계속되면 Supabase 상태 페이지 확인 |
| 창은 열리는데 늘 "서버 판정 경기가 없어요" | 게임 서버가 아직 결과를 보내지 않는다(P2P 방은 세지 않는다) | 정상. 게임 서버 절차(`docs/GAME_SERVER_LAUNCH_SOP.md`)가 끝나면 쌓인다 |
| 게임 서버 결과는 들어오는데(`select count(*) from public.fps_match_results;`가 늘어남) 순위가 그대로 | 트리거가 꺼졌거나 순위 쪽 오류 | 4-3의 둘째 줄로 트리거가 `O`인지 본다. 아니면 6-4의 [다시 켜기]. 그 다음 6-1 |
| 내가 순위표에 없다 | "내 순위" 칸이 까닭을 알려 준다(판 수 부족, 로그인 필요, 기록 확인 중, 빠짐) | 그 안내대로. 최소 판 수는 주간 3판, 시즌 10판이고 회원 2명 이상, 60초 이상인 판만 센다 |
| 운영 콘솔에 [순위] 메뉴가 없다 | 콘솔을 다시 올리지 않았다 | 4-5의 1번 |
| 콘솔 [순위] 쪽이 "서버에 순위 기능이 아직 없어요…" | 0010을 실행하지 않았다 | 4-2 |
| 6-2에서 "destructive operation" 확인 창 | 지우는 문장이 있어서 Supabase가 묻는다 | 6-2 블록이 맞으면 Run this query |

## 9. 검증 기록

- 개발 PC에서 Postgres 17(PGlite)에 `schema.sql`(0001~0010)을 실행하고, 순위 함수 전체를 실제로 불러 확인했다: 회원 2명 미만, 60초 미만, 하루 30판을 넘는 판은 세지 않음, 같은 결과 두 번 넣어도 한 번만 셈, 최소 판 수, 빠른 킬 보류와 [확인함], [순위에서 빼기]와 [되돌리기](줄은 'none'으로 남음), 같은 점수면 먼저 닿은 사람이 위, 주간과 시즌 경계(한국 시간), 공개 키(anon)로는 표를 못 읽고 함수 둘만 부름, 순위 쪽이 실패해도 결과와 포인트는 들어감, 0010 다시 실행이 안전하고 놓친 결과를 셈, 회원 2만 명에서 상위 100줄과 내 순위가 빠름.
- 이 문서의 SQL 블록(4-3 확인, 5절 빼기와 되돌리기, 6-2 다시 세기, 6-3 장부 정리, 6-4 멈추기와 다시 켜기, 7절 끄기)도 같은 DB에서 그대로 실행해 확인했다.
- 저장소 시험: `tests/ranking-sql.test.mjs`(함수와 권한 약속), `tests/ranking.test.mjs`(브라우저 쪽), `npm run qa:hidden -- --only ranking,admin`(게임 화면과 콘솔).
