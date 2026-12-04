-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0010. 랭킹(순위표). 게임 서버가 서명해 넣은 경기 결과(fps_match_results, 0003)만으로 주간, 시즌 순위를 쌓고,
--          브라우저는 읽기 함수 두 개(fps_rank_top 상위 N, fps_rank_me 내 순위)로만 본다. 브라우저가 저장하는 전적(fps_players.stats)은 쓰지 않는다.
--          결과 한 줄이 들어오면 트리거가 사람마다 장부 줄(fps_rank_entries)을 넣고 기간별 합계(fps_rank_scores)를 더한다. 읽을 때 무거운 집계를 하지 않는다.
--          부정 방지: 회원 2명 이상이고 60초 이상인 판만, 한 사람 한 종목 하루 30판까지, 최소 판 수(주간 3, 시즌 10), 너무 빠른 킬은 보류,
--          운영자 제외와 확인(fps_rank_marks, 운영 콘솔의 단추). 순위표에는 등수, 닉네임, 점수, 판 수만 내보낸다.
--          구글이나 카카오를 연결한 회원만 순위표에 보인다(연결 안 한 회원의 기록도 쌓이고, 연결하면 그 기간 기록이 그대로 보인다).
--          랭킹이 실패해도 경기 결과와 포인트는 그대로 들어간다(트리거가 오류를 삼키고 경고만 남긴다). 0003이 먼저 있어야 한다.
--          운영 콘솔 함수는 0005의 관리자 확인(fps_admin_guard)을 쓴다. 0008(칭호, 훈장)은 main에 먼저 들어왔고 0009(친구)는 다른 브랜치 번호다. 둘 다 이 파일과 서로 기대지 않는다.
--          여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md). 계획은 docs/RANKING_PLAN.md, 실행 절차는 docs/RANKING_SOP.md.

-- ───────────── 표 ─────────────

-- 한 줄 = 서명한 경기 결과 하나에서 회원 한 사람의 몫(장부). 같은 결과를 두 번 넣어도 한 줄뿐이라 두 번 더해지지 않는다.
-- skip: 세지 않은 까닭(solo 결과에 든 회원이 2명 미만, short 60초 미만, daily 그날 30판을 넘음). null이면 합계에 더한 판이다.
-- flag: fast_kills = 너무 빠른 킬로 보류한 판. 결과나 회원이 지워지면 같이 지워진다.
create table if not exists public.fps_rank_entries (
  result_id text not null references public.fps_match_results (result_id) on delete cascade,
  player_id bigint not null references public.fps_players (id) on delete cascade,
  board text not null check (board in ('ffa', 'team', 'zombie')),
  ended_at timestamptz not null,
  day_kst date not null,
  week_key text not null check (week_key ~ '^[0-9]{4}-W[0-9]{2}$'),
  season_key text not null check (season_key ~ '^S[0-9]{1,4}$'),
  kills int not null check (kills between 0 and 10000),
  deaths int not null check (deaths between 0 and 10000),
  placement int check (placement between 1 and 32),
  won boolean not null,
  stage int check (stage between 0 and 10000),
  skip text check (skip in ('solo', 'short', 'daily')),
  flag text check (flag in ('fast_kills')),
  created_at timestamptz not null default now(),
  primary key (result_id, player_id)
);
create index if not exists fps_rank_entries_day_idx on public.fps_rank_entries (player_id, board, day_kst);
create index if not exists fps_rank_entries_board_idx on public.fps_rank_entries (board, ended_at desc);
alter table public.fps_rank_entries enable row level security;
revoke all on public.fps_rank_entries from public, anon, authenticated;

-- 한 줄 = 한 기간(주간 '2026-W49', 시즌 'S1')의 한 종목에서 회원 한 사람의 합계. 순위는 이 표를 아래 순서로 읽는다.
--   점수(score) 큰 순 → 둘째 점수(score2) 큰 순 → 그 점수에 먼저 닿은 순(reached_at) → 회원 번호 작은 순
--   ffa  개인전 킬: score = 킬 합, score2 = 1등 횟수
--   team 팀전 승리: score = 이긴 판, score2 = 킬 합
--   zombie 좀비 최고 스테이지: score = 가장 높이 간 스테이지, score2 = 0
-- held: 너무 빠른 킬로 보류. 합계는 쌓이지만 운영자가 확인하기 전까지 순위표에 보이지 않는다.
create table if not exists public.fps_rank_scores (
  period text not null check (period in ('week', 'season')),
  period_key text not null check (period_key ~ '^([0-9]{4}-W[0-9]{2}|S[0-9]{1,4})$'),
  board text not null check (board in ('ffa', 'team', 'zombie')),
  player_id bigint not null references public.fps_players (id) on delete cascade,
  score int not null default 0 check (score >= 0),
  score2 int not null default 0 check (score2 >= 0),
  matches int not null default 0 check (matches >= 0),
  wins int not null default 0 check (wins >= 0),
  kills int not null default 0 check (kills >= 0),
  deaths int not null default 0 check (deaths >= 0),
  best_stage int not null default 0 check (best_stage >= 0),
  reached_at timestamptz not null,
  held boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (period, period_key, board, player_id)
);
create index if not exists fps_rank_scores_order_idx on public.fps_rank_scores (period, period_key, board, score desc, score2 desc, reached_at, player_id);
create index if not exists fps_rank_scores_player_idx on public.fps_rank_scores (player_id);
alter table public.fps_rank_scores enable row level security;
revoke all on public.fps_rank_scores from public, anon, authenticated;

-- 한 줄 = 운영자가 정한 회원 한 사람의 상태. excluded = 모든 순위표에서 뺀다, trusted = 확인했다(빠른 킬로 보류하지 않는다),
-- none = 되돌렸다(줄을 지우지 않고 남겨 누가 언제 되돌렸는지 보인다. 순위에는 표시가 없는 것과 같다).
-- 운영 콘솔의 [순위에서 빼기], [확인함], [되돌리기]가 fps_admin_rank_mark로 바꾼다. SQL Editor에서 직접 바꿔도 된다(docs/RANKING_SOP.md).
create table if not exists public.fps_rank_marks (
  player_id bigint primary key references public.fps_players (id) on delete cascade,
  state text not null check (state in ('excluded', 'trusted', 'none')),
  reason text check (reason is null or char_length(reason) <= 200),
  by_uid uuid,
  by_email text check (by_email is null or char_length(by_email) <= 320),
  updated_at timestamptz not null default now()
);
alter table public.fps_rank_marks enable row level security;
revoke all on public.fps_rank_marks from public, anon, authenticated;

-- ───────────── 규칙과 기간 ─────────────

-- 숫자 규칙 한곳. 바꿀 때는 이 함수를 고친 새 번호 파일을 만들고, 이미 쌓인 합계에도 적용하려면 docs/RANKING_SOP.md의 '처음부터 다시 세기'를 따른다.
-- 브라우저는 fps_rank_top의 minMatches, dailyMatches로 안내 글을 만든다.
create or replace function public.fps_rank_rules() returns jsonb
language sql immutable set search_path = public, extensions as $$
  select jsonb_build_object(
    'minMatches', jsonb_build_object('week', 3, 'season', 10),
    'dailyMatches', 30,
    'minPlayers', 2,
    'minSeconds', 60,
    'fastKills', 15,
    'fastPerMinute', 10,
    'seasonStart', '2026-11-30T00:00:00+09:00',
    'seasonDays', 42,
    'maxLimit', 100)
$$;

-- 경기 모드 id → 종목. 순위에 넣지 않는 모드(br, jump 등)는 null.
create or replace function public.fps_rank_board(p_mode text) returns text
language sql immutable set search_path = public, extensions as $$
  select case when p_mode = 'ffa' then 'ffa' when p_mode in ('team', 'bomb') then 'team' when p_mode = 'zombie' then 'zombie' end
$$;

-- JSON 값이 0 이상 정수면 그 값(p_max를 넘으면 p_max), 아니면 null. 결과 원문의 숫자 칸을 읽는다
create or replace function public.fps_rank_int(p_v jsonb, p_max int) returns int
language sql immutable set search_path = public, extensions as $$
  select case when jsonb_typeof(p_v) = 'number' and (p_v #>> '{}') ~ '^[0-9]{1,9}$' then least((p_v #>> '{}')::int, p_max) end
$$;

-- 시각 → 밀리초(브라우저가 읽는 값)
create or replace function public.fps_rank_ms(p_at timestamptz) returns bigint
language sql immutable set search_path = public, extensions as $$
  select (extract(epoch from p_at) * 1000)::bigint
$$;

-- 그 시각이 든 기간. 한국 시간 기준.
--   week   월요일 00:00 ~ 다음 월요일 00:00, 이름은 ISO 주 번호('2026-W49')
--   season seasonStart부터 seasonDays(42일 = 6주)씩. 시즌 1 = 2026-11-30 ~ 2027-01-11 00:00, 이름은 'S1', 'S2' …
create or replace function public.fps_rank_period(p_period text, p_at timestamptz,
  out period_key text, out starts_at timestamptz, out ends_at timestamptz) returns record
language plpgsql stable set search_path = public, extensions as $$
declare
  v_rules jsonb := public.fps_rank_rules();
  v_start timestamptz := (v_rules ->> 'seasonStart')::timestamptz;
  v_days int := (v_rules ->> 'seasonDays')::int;
  v_local timestamp := p_at at time zone 'Asia/Seoul';
  v_n int;
begin
  if p_period = 'week' then
    starts_at := date_trunc('week', v_local) at time zone 'Asia/Seoul';
    ends_at := starts_at + interval '7 days';
    period_key := to_char(v_local, 'IYYY"-W"IW');
  elsif p_period = 'season' then
    v_n := greatest(1, floor(extract(epoch from (p_at - v_start)) / (v_days * 86400.0))::int + 1);
    starts_at := v_start + (v_n - 1) * v_days * interval '1 day';
    ends_at := starts_at + v_days * interval '1 day';
    period_key := 'S' || v_n;
  end if;
end $$;

-- 순위표가 읽는 줄. shown = 남에게 보이는가(점수 1 이상, 보류 아님, 그 기간 최소 판 수 이상, 계정 연결함, 운영자가 빼지 않음).
-- 이 조건을 여기 한곳에만 둔다(상위 N, 내 순위, 운영 콘솔이 같은 뜻으로 센다). security_invoker라 표의 RLS를 그대로 따르고,
-- 권한을 모두 없애 API로는 읽을 수 없다. 아래 SECURITY DEFINER 함수만 읽는다.
create or replace view public.fps_rank_rows with (security_invoker = true) as
  select s.period, s.period_key, s.board, s.player_id, p.name, s.score, s.score2, s.matches, s.wins, s.kills, s.deaths,
         s.best_stage, s.reached_at, s.held,
         exists (select 1 from public.fps_identities i where i.player_id = s.player_id) as linked,
         (select k.state from public.fps_rank_marks k where k.player_id = s.player_id and k.state <> 'none') as mark,
         (s.score > 0 and not s.held
          and s.matches >= (public.fps_rank_rules() -> 'minMatches' ->> s.period)::int
          and exists (select 1 from public.fps_identities i where i.player_id = s.player_id)
          and not exists (select 1 from public.fps_rank_marks k where k.player_id = s.player_id and k.state = 'excluded')) as shown
  from public.fps_rank_scores s
  join public.fps_players p on p.id = s.player_id;
revoke all on public.fps_rank_rows from public, anon, authenticated;

-- ───────────── 넣기 (결과가 들어올 때) ─────────────

-- 센 판 하나를 한 기간 합계에 더한다. 줄이 없으면 만든다. 동시에 와도 줄을 잠그고 더하므로 빠지지 않는다.
create or replace function public.fps_rank_add(p_period text, p_key text, p_board text, p_pid bigint,
  p_kills int, p_deaths int, p_won boolean, p_stage int, p_at timestamptz, p_hold boolean) returns void
language plpgsql volatile set search_path = public, extensions as $$
declare
  v public.fps_rank_scores%rowtype;
  v_wins int;
  v_kills int;
  v_best int;
  v_score int;
  v_score2 int;
begin
  insert into public.fps_rank_scores (period, period_key, board, player_id, reached_at)
  values (p_period, p_key, p_board, p_pid, p_at)
  on conflict (period, period_key, board, player_id) do nothing;
  select * into v from public.fps_rank_scores s
   where s.period = p_period and s.period_key = p_key and s.board = p_board and s.player_id = p_pid
   for update;
  v_wins := v.wins + case when p_won then 1 else 0 end;
  v_kills := least(v.kills::bigint + p_kills, 1000000000)::int;
  v_best := greatest(v.best_stage, coalesce(p_stage, 0));
  v_score := case p_board when 'ffa' then v_kills when 'team' then v_wins else v_best end;
  v_score2 := case p_board when 'ffa' then v_wins when 'team' then v_kills else 0 end;
  update public.fps_rank_scores s set
    matches = v.matches + 1,
    wins = v_wins,
    kills = v_kills,
    deaths = least(v.deaths::bigint + p_deaths, 1000000000)::int,
    best_stage = v_best,
    score = v_score,
    score2 = v_score2,
    reached_at = case when (v_score, v_score2) > (v.score, v.score2) then p_at else v.reached_at end,
    held = v.held or p_hold,
    updated_at = now()
  where s.period = p_period and s.period_key = p_key and s.board = p_board and s.player_id = p_pid;
end $$;

-- 결과 한 줄 → 회원마다 장부 줄과 합계(주간, 시즌). 이미 넣은 줄은 건너뛰므로 여러 번 불러도 한 번만 더한다. 결과: 더한 사람 수.
-- 사람은 결과의 기기 토큰 해시로 찾는다(fps_api_apply_match_result와 같은 fps_player_id). 회원이 아니면 건너뛰고,
-- 같은 회원의 기기 토큰이 둘이면 앞의 것 하나만 센다. 숫자 칸은 Worker가 이미 검사했지만 여기서도 다시 읽어 넘치지 않게 자른다.
-- 좀비 결과의 stage는 약속 protocol 1에 아직 없다. 서명한 결과에 정수 stage가 생기면 그때부터 좀비 순위가 저절로 쌓인다(docs/RANKING_PLAN.md 3절).
create or replace function public.fps_rank_ingest(p_result_id text) returns int
language plpgsql volatile set search_path = public, extensions as $$
declare
  r public.fps_match_results%rowtype;
  v_rules jsonb := public.fps_rank_rules();
  v_board text;
  v_secs numeric;
  v_members int;
  v_skip0 text;
  v_skip text;
  v_stage int;
  v_day date;
  v_week text;
  v_season text;
  v_e jsonb;
  v_pid bigint;
  v_seen bigint[] := array[]::bigint[];
  v_kills int;
  v_deaths int;
  v_place int;
  v_won boolean;
  v_hold boolean;
  v_n int := 0;
begin
  select * into r from public.fps_match_results m where m.result_id = p_result_id;
  if not found then return 0; end if;
  v_board := public.fps_rank_board(r.mode);
  if v_board is null or jsonb_typeof(r.raw -> 'players') is distinct from 'array' then return 0; end if;
  v_secs := extract(epoch from (r.ended_at - r.started_at));
  -- 결과에 든 사람 가운데 회원(닉네임을 등록한 기기 토큰)만 센다. 혼자서 지어낸 해시를 하나 더 넣어도 2명이 되지 않는다
  select count(distinct public.fps_player_id(x.e ->> 'tokenHash'))::int into v_members
    from jsonb_array_elements(r.raw -> 'players') as x(e)
   where jsonb_typeof(x.e) = 'object' and jsonb_typeof(x.e -> 'tokenHash') = 'string';
  v_skip0 := case when v_members < (v_rules ->> 'minPlayers')::int then 'solo'
                  when v_secs < (v_rules ->> 'minSeconds')::int then 'short' end;
  v_stage := case when v_board = 'zombie' then public.fps_rank_int(r.raw -> 'stage', 10000) end;
  v_day := (r.ended_at at time zone 'Asia/Seoul')::date;
  select p.period_key into v_week from public.fps_rank_period('week', r.ended_at) p;
  select p.period_key into v_season from public.fps_rank_period('season', r.ended_at) p;

  for v_e in select x.e from jsonb_array_elements(r.raw -> 'players') with ordinality as x(e, i) order by x.i loop
    if jsonb_typeof(v_e) is distinct from 'object' or jsonb_typeof(v_e -> 'tokenHash') is distinct from 'string' then continue; end if;
    v_pid := public.fps_player_id(v_e ->> 'tokenHash');
    if v_pid is null or v_pid = any(v_seen) then continue; end if;
    v_seen := v_seen || v_pid;
    v_kills := coalesce(public.fps_rank_int(v_e -> 'kills', 10000), 0);
    v_deaths := coalesce(public.fps_rank_int(v_e -> 'deaths', 10000), 0);
    v_place := public.fps_rank_int(v_e -> 'placement', 32);
    if v_place = 0 then v_place := null; end if;
    v_won := v_board in ('ffa', 'team') and coalesce(v_place, 0) = 1;
    -- 하루 상한: 그날(한국 시간) 이 종목에서 이미 센 판이 dailyMatches 이상이면 장부에만 남긴다
    v_skip := v_skip0;
    if v_skip is null and (select count(*) from public.fps_rank_entries e
        where e.player_id = v_pid and e.board = v_board and e.day_kst = v_day and e.skip is null) >= (v_rules ->> 'dailyMatches')::int then
      v_skip := 'daily';
    end if;
    -- 이상치: 개인전 한 판에 킬이 fastKills 이상이고 1분당 fastPerMinute를 넘으면 보류(운영자가 확인한 회원은 보류하지 않는다)
    v_hold := v_skip is null and v_board = 'ffa' and v_kills >= (v_rules ->> 'fastKills')::int
      and v_kills * 60.0 > (v_rules ->> 'fastPerMinute')::int * v_secs
      and not exists (select 1 from public.fps_rank_marks k where k.player_id = v_pid and k.state = 'trusted');
    insert into public.fps_rank_entries (result_id, player_id, board, ended_at, day_kst, week_key, season_key,
      kills, deaths, placement, won, stage, skip, flag)
    values (r.result_id, v_pid, v_board, r.ended_at, v_day, v_week, v_season,
      v_kills, v_deaths, v_place, v_won, v_stage, v_skip, case when v_hold then 'fast_kills' end)
    on conflict (result_id, player_id) do nothing;
    if not found or v_skip is not null then continue; end if;
    perform public.fps_rank_add('week', v_week, v_board, v_pid, v_kills, v_deaths, v_won, v_stage, r.ended_at, v_hold);
    perform public.fps_rank_add('season', v_season, v_board, v_pid, v_kills, v_deaths, v_won, v_stage, r.ended_at, v_hold);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- 경기 결과가 들어오면(fps_api_apply_match_result의 insert) 랭킹에도 넣는다. 랭킹 쪽 오류는 삼키고 경고만 남겨
-- 결과 장부와 포인트가 막히지 않게 한다(같은 트랜잭션 안의 저장점까지만 되돌린다). 놓친 결과는 이 파일을 다시 실행하면 맨 아래에서 센다.
create or replace function public.fps_rank_on_result() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  begin
    perform public.fps_rank_ingest(new.result_id);
  exception when others then
    raise warning 'fps_rank_ingest(%) failed: % %', new.result_id, sqlstate, sqlerrm;
  end;
  return null;
end $$;

create or replace trigger fps_rank_on_result after insert on public.fps_match_results
  for each row execute function public.fps_rank_on_result();

-- ───────────── 읽기 (브라우저, 공개 키) ─────────────
-- 결과 모양: { ok: true, ... } 또는 { ok: false, error: 코드 }. 코드: INVALID, TOKEN_INVALID
-- 내보내는 것은 등수, 닉네임, 점수, 판 수뿐이다. 회원 번호, 기기 토큰, 계정 연결 정보, 포인트는 내보내지 않는다.

-- 상위 N(1~100, 기본 50). p_board: ffa | team | zombie, p_period: week | season.
-- 칭호 칸 자리: 칭호(0008)가 실서버에 들어간 뒤 rows에 'title' = 장착한 칭호 id(fps_players.loadout ->> 'title')를 더할 수 있다.
-- 칭호 id만 내보내고 이름과 그림은 브라우저(js/account/titles.js)가 그린다. 이 파일은 칭호를 넣지 않는다(새 번호 파일에서).
-- 결과: { ok, board, period, key, starts, ends, now(밀리초), minMatches, dailyMatches, live(이 종목에 서버 결과가 한 번이라도 들어왔나),
--         rows:[{ rank, name, score, score2, matches }] }. 등수는 1부터 겹치지 않는다(같은 점수면 먼저 닿은 사람이 위).
create or replace function public.fps_rank_top(p_board text, p_period text default 'week', p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_rules jsonb := public.fps_rank_rules();
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), (v_rules ->> 'maxLimit')::int);
  v_key text;
  v_starts timestamptz;
  v_ends timestamptz;
begin
  if p_board is null or p_board not in ('ffa', 'team', 'zombie') or p_period is null or p_period not in ('week', 'season') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select p.period_key, p.starts_at, p.ends_at into v_key, v_starts, v_ends from public.fps_rank_period(p_period, now()) p;
  return jsonb_build_object(
    'ok', true, 'board', p_board, 'period', p_period, 'key', v_key,
    'starts', public.fps_rank_ms(v_starts), 'ends', public.fps_rank_ms(v_ends), 'now', public.fps_rank_ms(now()),
    'minMatches', (v_rules -> 'minMatches' ->> p_period)::int,
    'dailyMatches', (v_rules ->> 'dailyMatches')::int,
    'live', exists (select 1 from public.fps_rank_entries e where e.board = p_board),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('rank', t.rank, 'name', t.name, 'score', t.score, 'score2', t.score2, 'matches', t.matches) order by t.rank)
      from (
        select row_number() over (order by x.score desc, x.score2 desc, x.reached_at, x.player_id) as rank, x.name, x.score, x.score2, x.matches
        from (
          select v.name, v.score, v.score2, v.matches, v.reached_at, v.player_id
          from public.fps_rank_rows v
          where v.period = p_period and v.period_key = v_key and v.board = p_board and v.shown
          order by v.score desc, v.score2 desc, v.reached_at, v.player_id
          limit v_limit
        ) x
      ) t), '[]'::jsonb));
end $$;

-- 내 순위(내 기기 토큰으로만 묻는다). 결과: { ok, status, linked, board, period, key, minMatches, rank, need, score, score2, matches, wins, kills, bestStage }
--   status: guest     닉네임을 등록한 회원이 아니다
--           excluded  운영자가 순위에서 뺐다
--           none      이 기간 이 종목에서 센 판이 없다
--           review    너무 빠른 킬로 보류(운영자 확인 전)
--           few       최소 판 수가 모자라다(need = 더 해야 할 판 수)
--           zero      점수가 0이다
--           ranked    순위표에 있다(rank)
--           unlinked  기록은 순위에 들 만하지만 계정을 연결하지 않아 안 보인다(rank = 연결하면 오를 자리)
--   linked: 구글이나 카카오를 연결했는가(본인에게만 알린다)
create or replace function public.fps_rank_me(p_token text, p_board text, p_period text default 'week') returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_rules jsonb := public.fps_rank_rules();
  v_pid bigint;
  v_key text;
  v_min int;
  v public.fps_rank_rows%rowtype;
  v_has boolean;
  v_linked boolean;
  v_mark text;
  v_rank int;
  v_status text;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if p_board is null or p_board not in ('ffa', 'team', 'zombie') or p_period is null or p_period not in ('week', 'season') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  v_pid := public.fps_player_id(v_hash);
  if v_pid is null then
    return jsonb_build_object('ok', true, 'status', 'guest', 'linked', false, 'board', p_board, 'period', p_period);
  end if;
  select p.period_key into v_key from public.fps_rank_period(p_period, now()) p;
  v_min := (v_rules -> 'minMatches' ->> p_period)::int;
  v_linked := exists (select 1 from public.fps_identities i where i.player_id = v_pid);
  select k.state into v_mark from public.fps_rank_marks k where k.player_id = v_pid;
  select * into v from public.fps_rank_rows r
   where r.period = p_period and r.period_key = v_key and r.board = p_board and r.player_id = v_pid;
  v_has := found;
  if v_mark = 'excluded' then v_status := 'excluded';
  elsif not v_has then v_status := 'none';
  elsif v.held then v_status := 'review';
  elsif v.matches < v_min then v_status := 'few';
  elsif v.score <= 0 then v_status := 'zero';
  else
    -- 나보다 위인 보이는 줄 수 + 1. 연결하지 않았으면 연결했을 때의 자리다
    select count(*)::int + 1 into v_rank from public.fps_rank_rows r
     where r.period = p_period and r.period_key = v_key and r.board = p_board and r.shown and r.player_id <> v_pid
       and r.score >= v.score
       and (r.score > v.score or r.score2 > v.score2
            or (r.score2 = v.score2 and (r.reached_at < v.reached_at or (r.reached_at = v.reached_at and r.player_id < v.player_id))));
    v_status := case when v_linked then 'ranked' else 'unlinked' end;
  end if;
  return jsonb_build_object(
    'ok', true, 'status', v_status, 'linked', v_linked, 'board', p_board, 'period', p_period, 'key', v_key, 'minMatches', v_min,
    'rank', v_rank, 'need', case when v_status = 'few' then v_min - v.matches end,
    'score', coalesce(v.score, 0), 'score2', coalesce(v.score2, 0), 'matches', coalesce(v.matches, 0),
    'wins', coalesce(v.wins, 0), 'kills', coalesce(v.kills, 0), 'bestStage', coalesce(v.best_stage, 0));
end $$;

-- ───────────── 운영 콘솔 (관리자, 0005의 fps_admin_guard) ─────────────

-- 한 종목 한 기간의 위에서부터 p_limit줄(1~200, 기본 100). 남에게 안 보이는 줄(보류, 연결 안 함, 판 수 부족, 뺀 회원)도 같은 순서로 넣는다.
-- 결과: { ok, board, period, key, starts, ends, minMatches,
--         rows:[{ playerId, name, rank(보이는 줄만, 공개 등수), shown, held, linked, mark, score, score2, matches, wins, kills, deaths, bestStage,
--                 flag:{ resultId, kills, seconds, at } | null (가장 최근 보류 판) }],
--         marks:[{ playerId, name, state, reason, byEmail, at }] (지금 표시가 있는 회원, 최근 100명. 되돌린 줄은 넣지 않는다) }
create or replace function public.fps_admin_rank_list(p_board text default 'ffa', p_period text default 'week', p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_rules jsonb := public.fps_rank_rules();
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_key text;
  v_starts timestamptz;
  v_ends timestamptz;
begin
  if p_board is null or p_board not in ('ffa', 'team', 'zombie') or p_period is null or p_period not in ('week', 'season') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select p.period_key, p.starts_at, p.ends_at into v_key, v_starts, v_ends from public.fps_rank_period(p_period, now()) p;
  return jsonb_build_object(
    'ok', true, 'board', p_board, 'period', p_period, 'key', v_key,
    'starts', public.fps_rank_ms(v_starts), 'ends', public.fps_rank_ms(v_ends),
    'minMatches', (v_rules -> 'minMatches' ->> p_period)::int,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'playerId', t.player_id, 'name', t.name, 'rank', case when t.shown then t.pub end, 'shown', t.shown, 'held', t.held,
        'linked', t.linked, 'mark', t.mark, 'score', t.score, 'score2', t.score2, 'matches', t.matches, 'wins', t.wins,
        'kills', t.kills, 'deaths', t.deaths, 'bestStage', t.best_stage,
        'flag', (select jsonb_build_object('resultId', e.result_id, 'kills', e.kills,
                   'seconds', (select extract(epoch from (m.ended_at - m.started_at))::int from public.fps_match_results m where m.result_id = e.result_id),
                   'at', public.fps_rank_ms(e.ended_at))
                 from public.fps_rank_entries e
                 where e.player_id = t.player_id and e.board = p_board and e.flag is not null
                   and (case when p_period = 'week' then e.week_key else e.season_key end) = v_key
                 order by e.ended_at desc limit 1)
      ) order by t.ord)
      from (
        select x.*, row_number() over (order by x.score desc, x.score2 desc, x.reached_at, x.player_id) as ord,
               count(*) filter (where x.shown) over (order by x.score desc, x.score2 desc, x.reached_at, x.player_id) as pub
        from (
          select v.* from public.fps_rank_rows v
          where v.period = p_period and v.period_key = v_key and v.board = p_board
          order by v.score desc, v.score2 desc, v.reached_at, v.player_id
          limit v_limit
        ) x
      ) t), '[]'::jsonb),
    'marks', coalesce((
      select jsonb_agg(jsonb_build_object('playerId', k.player_id, 'name', p.name, 'state', k.state, 'reason', k.reason,
        'byEmail', k.by_email, 'at', k.updated_at) order by k.updated_at desc)
      from (select * from public.fps_rank_marks where state <> 'none' order by updated_at desc limit 100) k
      join public.fps_players p on p.id = k.player_id), '[]'::jsonb));
end $$;

-- 회원 한 사람의 순위 상태를 바꾼다. p_state: excluded(순위에서 빼기) | trusted(확인함: 보류를 풀고 다시 보류하지 않음) | none(되돌리기).
-- 되돌리기는 줄을 지우지 않고 state = 'none'으로 바꾼다(누가 언제 되돌렸는지 남는다). 표시가 없던 회원이면 아무것도 바꾸지 않는다.
-- p_reason은 200자까지(선택). 결과: { ok:true, playerId, state } | { ok:false, error:'INVALID' | 'NOT_FOUND' }. 관리자가 아니면 42501
create or replace function public.fps_admin_rank_mark(p_player_id bigint, p_state text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_email text := nullif(left(coalesce(auth.jwt() ->> 'email', ''), 320), '');
begin
  if p_player_id is null or p_state is null or p_state not in ('excluded', 'trusted', 'none')
     or (v_reason is not null and char_length(v_reason) > 200) then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if not exists (select 1 from public.fps_players p where p.id = p_player_id) then
    return jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;
  if p_state = 'none' then
    update public.fps_rank_marks k set state = 'none', reason = null, by_uid = v_uid, by_email = v_email, updated_at = now()
     where k.player_id = p_player_id and k.state <> 'none';
  else
    insert into public.fps_rank_marks as k (player_id, state, reason, by_uid, by_email, updated_at)
    values (p_player_id, p_state, v_reason, v_uid, v_email, now())
    on conflict (player_id) do update
      set state = excluded.state, reason = excluded.reason, by_uid = excluded.by_uid, by_email = excluded.by_email, updated_at = now();
  end if;
  if p_state = 'trusted' then
    update public.fps_rank_scores set held = false, updated_at = now() where player_id = p_player_id and held;
  end if;
  return jsonb_build_object('ok', true, 'playerId', p_player_id, 'state', p_state);
end $$;

-- ───────────── 정비 ─────────────
-- 이 파일에는 표를 비우거나 줄을 지우는 문장이 없다(다시 실행해도 안전한 파일 규칙, docs/DB_MIGRATION_SOP.md).
-- 트리거가 놓친 결과는 이 파일을 다시 실행하면 맨 아래 '이미 있는 결과 채우기'가 센다(이미 센 결과는 건너뛴다).
-- 규칙 숫자를 바꿔 처음부터 다시 세야 할 때만 docs/RANKING_SOP.md의 '처음부터 다시 세기' SQL을 소유자가 SQL Editor에서 실행한다.

-- ───────────── 실행 권한 ─────────────
-- 안에서만 쓰는 함수는 아무에게도 열지 않는다. 읽기 둘은 플레이어(anon)에게, 콘솔 둘은 로그인한 관리자(authenticated)에게만 연다.
revoke all on function public.fps_rank_rules() from public, anon, authenticated;
revoke all on function public.fps_rank_board(text) from public, anon, authenticated;
revoke all on function public.fps_rank_int(jsonb, int) from public, anon, authenticated;
revoke all on function public.fps_rank_ms(timestamptz) from public, anon, authenticated;
revoke all on function public.fps_rank_period(text, timestamptz) from public, anon, authenticated;
revoke all on function public.fps_rank_add(text, text, text, bigint, int, int, boolean, int, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.fps_rank_ingest(text) from public, anon, authenticated;
revoke all on function public.fps_rank_on_result() from public, anon, authenticated;

revoke all on function public.fps_rank_top(text, text, int) from public;
revoke all on function public.fps_rank_me(text, text, text) from public;
grant execute on function public.fps_rank_top(text, text, int) to anon, authenticated;
grant execute on function public.fps_rank_me(text, text, text) to anon, authenticated;

revoke all on function public.fps_admin_rank_list(text, text, int) from public, anon, authenticated;
revoke all on function public.fps_admin_rank_mark(bigint, text, text) from public, anon, authenticated;
grant execute on function public.fps_admin_rank_list(text, text, int) to authenticated;
grant execute on function public.fps_admin_rank_mark(bigint, text, text) to authenticated;

-- ───────────── 이미 있는 결과 채우기 ─────────────
-- 이 파일을 실행하기 전에 들어온 서명한 결과도 센다(끝난 순서대로). 이미 센 결과는 건너뛰므로 다시 실행해도 두 번 더하지 않는다.
do $$
declare
  v_id text;
begin
  for v_id in select m.result_id from public.fps_match_results m order by m.ended_at, m.result_id loop
    perform public.fps_rank_ingest(v_id);
  end loop;
end $$;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (10, 'ranking') on conflict (version) do nothing;
