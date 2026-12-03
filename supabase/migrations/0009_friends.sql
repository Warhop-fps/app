-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0009. 친구 목록(docs/SOCIAL_PLAN.md 5절 S2). 친구 코드 표(fps_friend_codes), 친구 관계 표(fps_friends: 요청, 친구, 차단),
--          브라우저가 부르는 함수 6개(fps_friend_code, fps_friend_request, fps_friend_respond, fps_friend_remove, fps_friend_block, fps_friend_list),
--          최근 접속 시각(fps_players.last_seen_at)을 더한다.
--          표는 RLS를 켜고 권한을 모두 회수해 함수(security definer)로만 쓴다. 함수는 기기 토큰으로 본인을 찾는다(다른 RPC와 같은 fps_player_id).
--          목록이 돌려주는 칸은 닉네임, 대표 캐릭터, 최근 접속(뭉갠 분), 친구 코드뿐이다. 토큰, 포인트, 계정 연결 정보, 내부 번호는 내보내지 않는다.
--          상대는 친구 코드로 가리킨다(p_code, p_id 모두 친구 코드). 차단당한 쪽에는 차단을 알리지 않는다(코드가 없는 것처럼 답한다).
--          최근 접속은 친구 목록을 읽을 때(fps_friend_list, 메뉴가 5분에 한 번까지 부른다) 5분에 한 번까지 적는다.
--          fps_get_profile은 다시 정의하지 않는다: 0008(칭호, 훈장)이 그 함수를 다시 정의하므로 여기서 또 정의하면 뒤에 실행한 쪽이 앞의 것을 지운다.
--          0001을 먼저 실행해야 한다. 번호 순서대로 0008(칭호) 다음에 실행한다(이 파일은 0008의 내용에 기대지 않는다).
--          여러 번 실행해도 안전하다(docs/FRIENDS_SOP.md, docs/DB_MIGRATION_SOP.md).

-- ───────────── 최근 접속 ─────────────

-- 마지막으로 접속한 시각(친구 목록을 읽은 때, fps_friend_list). 5분에 한 번까지만 적는다. 친구 목록은 이 값을 뭉개 친구에게만 보인다(fps_friend_seen_min)
alter table public.fps_players add column if not exists last_seen_at timestamptz;

-- ───────────── 표 ─────────────

-- 친구 코드: 사람마다 하나이고 바뀌지 않는다(닉네임은 바뀌므로 코드로 찾는다). 처음 필요할 때(fps_friend_code, fps_friend_list, 요청) 만든다.
-- 모양은 WH-XXXX-XX. 글자는 헷갈리는 0, O, 1, I, L을 뺀 31자다(js/account/friends.js CODE_CHARS와 같다)
create table if not exists public.fps_friend_codes (
  player_id bigint primary key references public.fps_players(id) on delete cascade,
  code text not null unique check (code ~ '^WH-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{2}$'),
  created_at timestamptz not null default now()
);
alter table public.fps_friend_codes enable row level security;
revoke all on public.fps_friend_codes from public, anon, authenticated;

-- 친구 관계 한 줄 = 두 사람(a_id < b_id). 한 줄이 두 방향을 모두 나타낸다.
--   pending  : requested_by가 보낸 요청. 받은 쪽만 수락, 거절한다
--   accepted : 친구. requested_by는 처음 요청한 사람으로 남는다
--   blocked  : requested_by가 상대를 차단했다. null이면 둘이 서로 차단했다. 차단당한 쪽 목록에는 아무것도 보이지 않는다
--   none     : 관계가 끝났다(거절, 삭제, 요청 취소, 차단 풀기). requested_by는 null이고 어느 목록에도 나오지 않는다.
--              줄을 지우지 않고 비워 둔다(마이그레이션에는 delete 문을 쓰지 않는 저장소 규칙). 두 사람 사이의 다음 요청이나 차단이 이 줄을 다시 쓴다
create table if not exists public.fps_friends (
  a_id bigint not null references public.fps_players(id) on delete cascade,
  b_id bigint not null references public.fps_players(id) on delete cascade,
  status text not null check (status in ('none', 'pending', 'accepted', 'blocked')),
  requested_by bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (a_id, b_id),
  check (a_id < b_id),
  check ((requested_by is not null and requested_by in (a_id, b_id) and status <> 'none')
      or (requested_by is null and status in ('blocked', 'none')))
);
create index if not exists fps_friends_b_idx on public.fps_friends (b_id, a_id);
alter table public.fps_friends enable row level security;
revoke all on public.fps_friends from public, anon, authenticated;

-- ───────────── 내부 함수 (외부 호출 불가) ─────────────

-- 새 친구 코드 하나(겹치는지는 넣을 때 unique가 본다)
create or replace function public.fps_friend_new_code() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  v_chars constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_bytes bytea := gen_random_bytes(6);
  v_out text := '';
  i int;
begin
  for i in 0..5 loop
    v_out := v_out || substr(v_chars, (get_byte(v_bytes, i) % 31) + 1, 1);
  end loop;
  return 'WH-' || substr(v_out, 1, 4) || '-' || substr(v_out, 5, 2);
end $$;

-- 이 사람의 친구 코드. 없으면 만든다. 같은 사람의 코드를 다른 요청이 먼저 만들었으면 그것을 돌려준다
create or replace function public.fps_friend_code_of(p_player bigint) returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  v_code text;
  i int;
begin
  select c.code into v_code from public.fps_friend_codes c where c.player_id = p_player;
  if v_code is not null then return v_code; end if;
  for i in 1..8 loop
    insert into public.fps_friend_codes (player_id, code) values (p_player, public.fps_friend_new_code())
    on conflict do nothing
    returning code into v_code;
    if v_code is not null then return v_code; end if;
    select c.code into v_code from public.fps_friend_codes c where c.player_id = p_player;
    if v_code is not null then return v_code; end if;
  end loop;
  raise exception 'friend code: no free code';
end $$;

-- 사람이 친 코드 → WH-XXXX-XX 또는 null. 대소문자, 공백, 붙임표를 가리지 않고 앞의 WH는 있어도 없어도 된다.
-- 앞 40자에서 영문, 숫자만 남긴 뒤 대문자로 바꾸고, 글자 6개가 코드 글자(31자)여야 한다.
-- js/account/friends.js normalizeFriendCode와 같다(tests/friends.test.mjs가 대조한다)
create or replace function public.fps_friend_norm_code(p_code text) returns text
language sql immutable set search_path = public, extensions as $$
  select case when s.c ~ '^[2-9A-HJKMNP-Z]{6}$' then 'WH-' || substr(s.c, 1, 4) || '-' || substr(s.c, 5, 2) end
  from (
    select case when char_length(r.raw) = 8 and left(r.raw, 2) = 'WH' then substr(r.raw, 3) else r.raw end as c
    from (select upper(regexp_replace(left(coalesce(p_code, ''), 40), '[^0-9A-Za-z]', '', 'g')) as raw) r
  ) s
$$;

-- 한 사람(받은 열쇠)의 요청 수. fps_rate_ok와 같지만 IP 대신 받은 열쇠로 센다. 한도 안이면 한 번 세고 true
create or replace function public.fps_friend_rate_ok(p_bucket text, p_limit int, p_window interval) returns boolean
language plpgsql volatile set search_path = public, extensions as $$
declare
  v_hits int;
begin
  insert into public.fps_rate as r (bucket, window_start, hits)
  values (p_bucket, now(), 1)
  on conflict (bucket) do update
    set hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;

-- 최근 접속 → 지난 분(뭉갠 값). 한 시간 안은 5분 단위, 하루 안은 1시간 단위, 그 뒤는 하루 단위이고 30일(43200분)에서 멈춘다. 적힌 적이 없으면 null
create or replace function public.fps_friend_seen_min(p_at timestamptz) returns int
language sql stable set search_path = public, extensions as $$
  select case
    when p_at is null then null
    when x.m < 60 then (x.m / 5) * 5
    when x.m < 1440 then (x.m / 60) * 60
    else least((x.m / 1440) * 1440, 43200)
  end
  from (select greatest(0, floor(extract(epoch from (now() - coalesce(p_at, now()))) / 60))::int as m) x
$$;

-- 대표 캐릭터 = 장비(loadout)의 캐릭터 id. 모양이 틀리면 기본 캐릭터
create or replace function public.fps_friend_avatar(p_loadout jsonb) returns text
language sql immutable set search_path = public, extensions as $$
  select case when jsonb_typeof(p_loadout -> 'avatar') = 'string' and (p_loadout ->> 'avatar') ~ '^av_[a-z0-9_]{1,24}$'
              then p_loadout ->> 'avatar' else 'av_trooper' end
$$;

-- 이 사람의 친구 수(accepted)
create or replace function public.fps_friend_count(p_player bigint) returns int
language sql stable set search_path = public, extensions as $$
  select count(*)::int from public.fps_friends f
  where (f.a_id = p_player or f.b_id = p_player) and f.status = 'accepted'
$$;

-- 두 사람의 행을 번호 순서로 잠근다(두 사람이 서로에게 동시에 요청해도 교착이 나지 않게). 친구 수 한도를 정확히 센다.
-- plpgsql의 perform은 두 줄을 끝까지 읽어 둘 다 잠근다(sql 함수는 첫 줄만 읽고 멈출 수 있다)
create or replace function public.fps_friend_lock(p_a bigint, p_b bigint) returns void
language plpgsql volatile set search_path = public, extensions as $$
begin
  perform 1 from public.fps_players p where p.id in (p_a, p_b) order by p.id for update;
end $$;

-- ───────────── 사용자 함수 (RPC) ─────────────
-- 결과 모양: { ok: true, ... } 또는 { ok: false, error: 코드 }
-- 코드: TOKEN_INVALID, NOT_FOUND(내 닉네임이 서버에 없음), CODE_INVALID, CODE_NOT_FOUND, SELF, ALREADY_FRIENDS, ALREADY_REQUESTED,
--       BLOCKED(내가 차단한 사람), FRIENDS_FULL(내 친구 100명), TARGET_FULL(상대 친구 100명 또는 받은 요청 50개), OUTGOING_FULL(보낸 요청 50개),
--       BLOCK_FULL(차단 200명), REQUEST_NOT_FOUND, FRIEND_NOT_FOUND, INVALID, RETRY, RATE_LIMITED
-- 한도: 친구 100명, 받은 요청 대기 50개, 보낸 요청 대기 50개, 차단 200명.
--       요청은 한 사람이 1분에 6번, 하루 40번, 같은 IP에서 한 시간 200번(틀린 코드로 찾아보는 것도 센다). 차단은 한 사람이 1분에 20번.

-- 내 친구 코드(없으면 만든다). 결과: { ok, code }
create or replace function public.fps_friend_code(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_me bigint;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_me := public.fps_player_id(v_hash);
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'code', public.fps_friend_code_of(v_me));
end $$;

-- 코드로 친구 요청을 보낸다. 상대가 먼저 보낸 요청이 있으면 수락한 것으로 본다.
-- 결과: { ok:true, status:'pending' | 'accepted' } 또는 { ok:false, error }.
-- 상대가 나를 차단했으면 CODE_NOT_FOUND(차단을 알리지 않는다). 내가 상대를 차단했으면 BLOCKED(차단을 풀고 다시 보낸다)
create or replace function public.fps_friend_request(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_code text := public.fps_friend_norm_code(p_code);
  v_me bigint;
  v_them bigint;
  v_a bigint;
  v_b bigint;
  v_row public.fps_friends%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_me := public.fps_player_id(v_hash);
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v_code is null then return jsonb_build_object('ok', false, 'error', 'CODE_INVALID'); end if;
  -- 한도는 모양이 맞는 코드부터 센다(없는 코드로 찾아보는 것도 센다). 차례로 물어 앞에서 막히면 뒤 통은 세지 않는다
  if not public.fps_friend_rate_ok('friend_req_min:' || v_me, 6, interval '1 minute') then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  if not public.fps_friend_rate_ok('friend_req_day:' || v_me, 40, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  if not public.fps_rate_ok('friend_req', 200, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  select c.player_id into v_them from public.fps_friend_codes c where c.code = v_code;
  if v_them is null then return jsonb_build_object('ok', false, 'error', 'CODE_NOT_FOUND'); end if;
  if v_them = v_me then return jsonb_build_object('ok', false, 'error', 'SELF'); end if;
  v_a := least(v_me, v_them);
  v_b := greatest(v_me, v_them);
  perform public.fps_friend_lock(v_a, v_b);
  select * into v_row from public.fps_friends f where f.a_id = v_a and f.b_id = v_b for update;
  if found and v_row.status <> 'none' then
    if v_row.status = 'blocked' then
      if v_row.requested_by is null or v_row.requested_by = v_me then
        return jsonb_build_object('ok', false, 'error', 'BLOCKED');
      end if;
      return jsonb_build_object('ok', false, 'error', 'CODE_NOT_FOUND');
    end if;
    if v_row.status = 'accepted' then return jsonb_build_object('ok', false, 'error', 'ALREADY_FRIENDS'); end if;
    if v_row.requested_by = v_me then return jsonb_build_object('ok', false, 'error', 'ALREADY_REQUESTED'); end if;
    -- 상대가 먼저 보낸 요청: 수락한 것으로 본다
    if public.fps_friend_count(v_me) >= 100 then return jsonb_build_object('ok', false, 'error', 'FRIENDS_FULL'); end if;
    if public.fps_friend_count(v_them) >= 100 then return jsonb_build_object('ok', false, 'error', 'TARGET_FULL'); end if;
    update public.fps_friends set status = 'accepted', updated_at = now() where a_id = v_a and b_id = v_b;
    return jsonb_build_object('ok', true, 'status', 'accepted');
  end if;
  -- 새 요청(줄이 없거나 끝난 관계의 빈 줄)
  if public.fps_friend_count(v_me) >= 100 then return jsonb_build_object('ok', false, 'error', 'FRIENDS_FULL'); end if;
  if (select count(*) from public.fps_friends f
      where (f.a_id = v_me or f.b_id = v_me) and f.status = 'pending' and f.requested_by = v_me) >= 50 then
    return jsonb_build_object('ok', false, 'error', 'OUTGOING_FULL');
  end if;
  if public.fps_friend_count(v_them) >= 100
     or (select count(*) from public.fps_friends f
         where (f.a_id = v_them or f.b_id = v_them) and f.status = 'pending' and f.requested_by <> v_them) >= 50 then
    return jsonb_build_object('ok', false, 'error', 'TARGET_FULL');
  end if;
  perform public.fps_friend_code_of(v_me);   -- 받는 쪽 목록에 보낸 사람의 코드가 있어야 수락, 차단할 수 있다
  insert into public.fps_friends (a_id, b_id, status, requested_by) values (v_a, v_b, 'pending', v_me)
  on conflict (a_id, b_id) do update set status = 'pending', requested_by = v_me, created_at = now(), updated_at = now()
    where public.fps_friends.status = 'none';
  if not found then return jsonb_build_object('ok', false, 'error', 'RETRY'); end if;
  return jsonb_build_object('ok', true, 'status', 'pending');
end $$;

-- 받은 요청에 답한다. p_id = 요청한 사람의 친구 코드, p_accept = true(수락) | false(거절, 줄을 비운다: none).
-- 결과: { ok:true, status:'accepted' | 'none' } 또는 { ok:false, error }
create or replace function public.fps_friend_respond(p_token text, p_id text, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_me bigint;
  v_them bigint;
  v_a bigint;
  v_b bigint;
  v_row public.fps_friends%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_me := public.fps_player_id(v_hash);
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if p_accept is null then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  select c.player_id into v_them from public.fps_friend_codes c where c.code = public.fps_friend_norm_code(p_id);
  if v_them is null or v_them = v_me then return jsonb_build_object('ok', false, 'error', 'REQUEST_NOT_FOUND'); end if;
  v_a := least(v_me, v_them);
  v_b := greatest(v_me, v_them);
  perform public.fps_friend_lock(v_a, v_b);
  select * into v_row from public.fps_friends f where f.a_id = v_a and f.b_id = v_b for update;
  if not found or v_row.status <> 'pending' or v_row.requested_by is distinct from v_them then
    return jsonb_build_object('ok', false, 'error', 'REQUEST_NOT_FOUND');
  end if;
  if p_accept then
    if public.fps_friend_count(v_me) >= 100 then return jsonb_build_object('ok', false, 'error', 'FRIENDS_FULL'); end if;
    if public.fps_friend_count(v_them) >= 100 then return jsonb_build_object('ok', false, 'error', 'TARGET_FULL'); end if;
    update public.fps_friends set status = 'accepted', updated_at = now() where a_id = v_a and b_id = v_b;
    return jsonb_build_object('ok', true, 'status', 'accepted');
  end if;
  update public.fps_friends set status = 'none', requested_by = null, updated_at = now() where a_id = v_a and b_id = v_b;
  return jsonb_build_object('ok', true, 'status', 'none');
end $$;

-- 친구 삭제, 보낸 요청 취소, 받은 요청 거절, 내 차단 풀기. p_id = 상대의 친구 코드. 줄은 비운다(none).
-- 상대가 나를 차단한 줄은 없는 것처럼 FRIEND_NOT_FOUND다. 서로 차단이면 내 차단만 풀린다(상대의 차단은 남는다).
-- 결과: { ok:true, status:'none' } 또는 { ok:false, error }
create or replace function public.fps_friend_remove(p_token text, p_id text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_me bigint;
  v_them bigint;
  v_a bigint;
  v_b bigint;
  v_row public.fps_friends%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_me := public.fps_player_id(v_hash);
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  select c.player_id into v_them from public.fps_friend_codes c where c.code = public.fps_friend_norm_code(p_id);
  if v_them is null or v_them = v_me then return jsonb_build_object('ok', false, 'error', 'FRIEND_NOT_FOUND'); end if;
  v_a := least(v_me, v_them);
  v_b := greatest(v_me, v_them);
  perform public.fps_friend_lock(v_a, v_b);
  select * into v_row from public.fps_friends f where f.a_id = v_a and f.b_id = v_b for update;
  if not found or v_row.status = 'none' then return jsonb_build_object('ok', false, 'error', 'FRIEND_NOT_FOUND'); end if;
  if v_row.status = 'blocked' then
    if v_row.requested_by is null then
      update public.fps_friends set requested_by = v_them, updated_at = now() where a_id = v_a and b_id = v_b;
      return jsonb_build_object('ok', true, 'status', 'none');
    end if;
    if v_row.requested_by <> v_me then return jsonb_build_object('ok', false, 'error', 'FRIEND_NOT_FOUND'); end if;
  end if;
  update public.fps_friends set status = 'none', requested_by = null, updated_at = now() where a_id = v_a and b_id = v_b;
  return jsonb_build_object('ok', true, 'status', 'none');
end $$;

-- 차단. p_id = 상대의 친구 코드. 친구, 요청은 끝나고(같은 줄이 차단 줄로 바뀐다) 상대의 요청을 더 받지 않는다. 상대에게는 알리지 않는다.
-- 결과: { ok:true, status:'blocked' } 또는 { ok:false, error }
create or replace function public.fps_friend_block(p_token text, p_id text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_code text := public.fps_friend_norm_code(p_id);
  v_me bigint;
  v_them bigint;
  v_a bigint;
  v_b bigint;
  v_row public.fps_friends%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_me := public.fps_player_id(v_hash);
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v_code is null then return jsonb_build_object('ok', false, 'error', 'CODE_INVALID'); end if;
  if not public.fps_friend_rate_ok('friend_block_min:' || v_me, 20, interval '1 minute') then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  select c.player_id into v_them from public.fps_friend_codes c where c.code = v_code;
  if v_them is null then return jsonb_build_object('ok', false, 'error', 'CODE_NOT_FOUND'); end if;
  if v_them = v_me then return jsonb_build_object('ok', false, 'error', 'SELF'); end if;
  v_a := least(v_me, v_them);
  v_b := greatest(v_me, v_them);
  perform public.fps_friend_lock(v_a, v_b);
  select * into v_row from public.fps_friends f where f.a_id = v_a and f.b_id = v_b for update;
  -- 이미 내가 막았거나 서로 막았으면 그대로
  if found and v_row.status = 'blocked' and (v_row.requested_by is null or v_row.requested_by = v_me) then
    return jsonb_build_object('ok', true, 'status', 'blocked');
  end if;
  -- 새로 막는 것은 모두 한도를 센다(상대만 나를 막은 줄, 친구, 요청, 빈 줄, 줄 없음)
  if (select count(*) from public.fps_friends f
      where (f.a_id = v_me or f.b_id = v_me) and f.status = 'blocked' and (f.requested_by is null or f.requested_by = v_me)) >= 200 then
    return jsonb_build_object('ok', false, 'error', 'BLOCK_FULL');
  end if;
  if found and v_row.status = 'blocked' then
    -- 상대만 나를 막았다: 서로 차단(null)으로
    update public.fps_friends set requested_by = null, updated_at = now() where a_id = v_a and b_id = v_b;
    return jsonb_build_object('ok', true, 'status', 'blocked');
  end if;
  if found then
    -- 친구, 요청, 끝난 관계의 빈 줄: 내가 막은 줄로 바꾼다
    update public.fps_friends set status = 'blocked', requested_by = v_me, updated_at = now() where a_id = v_a and b_id = v_b;
    return jsonb_build_object('ok', true, 'status', 'blocked');
  end if;
  insert into public.fps_friends (a_id, b_id, status, requested_by) values (v_a, v_b, 'blocked', v_me)
  on conflict (a_id, b_id) do nothing;
  if not found then return jsonb_build_object('ok', false, 'error', 'RETRY'); end if;
  return jsonb_build_object('ok', true, 'status', 'blocked');
end $$;

-- 내 친구 목록. 결과: { ok, code, friends, incoming, outgoing, blocked }
--   friends  [{ code, name, avatar, seenMin }]  친구. 최근 접속이 가까운 순(seenMin은 fps_friend_seen_min, 적힌 적 없으면 null)
--   incoming [{ code, name, avatar }]           받은 요청(새것 먼저)
--   outgoing [{ code, name, avatar }]           보낸 요청(새것 먼저)
--   blocked  [{ code, name }]                   내가 차단한 사람(새것 먼저). 최근 접속은 보이지 않는다
-- 나를 차단한 사람은 어디에도 나오지 않는다. 토큰, 포인트, 계정 연결 정보, 내부 번호는 돌려주지 않는다
-- 부른 사람의 최근 접속(last_seen_at)을 5분에 한 번까지 적는다(메뉴가 5분에 한 번까지 부른다). 쓰기를 하므로 stable이 아니다.
-- points를 바꾸지 않으므로 운영자 조정 기록 트리거(fps_points_adjust_track)는 돌지 않고 updated_at도 그대로다
create or replace function public.fps_friend_list(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_me bigint;
  v_code text;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_me := public.fps_player_id(v_hash);
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  update public.fps_players set last_seen_at = now()
   where id = v_me and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
  v_code := public.fps_friend_code_of(v_me);
  return jsonb_build_object(
    'ok', true,
    'code', v_code,
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'avatar', x.avatar, 'seenMin', x.seen)
                       order by x.seen asc nulls last, x.name_key)
      from (
        select c.code, p.name, p.name_key, public.fps_friend_avatar(p.loadout) as avatar, public.fps_friend_seen_min(p.last_seen_at) as seen
        from public.fps_friends f
        join public.fps_players p on p.id = case when f.a_id = v_me then f.b_id else f.a_id end
        join public.fps_friend_codes c on c.player_id = p.id
        where (f.a_id = v_me or f.b_id = v_me) and f.status = 'accepted'
      ) x), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'avatar', x.avatar) order by x.at desc, x.name_key)
      from (
        select c.code, p.name, p.name_key, public.fps_friend_avatar(p.loadout) as avatar, f.created_at as at
        from public.fps_friends f
        join public.fps_players p on p.id = f.requested_by
        join public.fps_friend_codes c on c.player_id = p.id
        where (f.a_id = v_me or f.b_id = v_me) and f.status = 'pending' and f.requested_by <> v_me
      ) x), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'avatar', x.avatar) order by x.at desc, x.name_key)
      from (
        select c.code, p.name, p.name_key, public.fps_friend_avatar(p.loadout) as avatar, f.created_at as at
        from public.fps_friends f
        join public.fps_players p on p.id = case when f.a_id = v_me then f.b_id else f.a_id end
        join public.fps_friend_codes c on c.player_id = p.id
        where (f.a_id = v_me or f.b_id = v_me) and f.status = 'pending' and f.requested_by = v_me
      ) x), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name) order by x.at desc, x.name_key)
      from (
        select c.code, p.name, p.name_key, f.updated_at as at
        from public.fps_friends f
        join public.fps_players p on p.id = case when f.a_id = v_me then f.b_id else f.a_id end
        join public.fps_friend_codes c on c.player_id = p.id
        where (f.a_id = v_me or f.b_id = v_me) and f.status = 'blocked' and (f.requested_by is null or f.requested_by = v_me)
      ) x), '[]'::jsonb)
  );
end $$;

-- ───────────── 실행 권한 ─────────────

revoke all on function public.fps_friend_new_code() from public, anon, authenticated;
revoke all on function public.fps_friend_code_of(bigint) from public, anon, authenticated;
revoke all on function public.fps_friend_norm_code(text) from public, anon, authenticated;
revoke all on function public.fps_friend_rate_ok(text, int, interval) from public, anon, authenticated;
revoke all on function public.fps_friend_seen_min(timestamptz) from public, anon, authenticated;
revoke all on function public.fps_friend_avatar(jsonb) from public, anon, authenticated;
revoke all on function public.fps_friend_count(bigint) from public, anon, authenticated;
revoke all on function public.fps_friend_lock(bigint, bigint) from public, anon, authenticated;

revoke all on function public.fps_friend_code(text) from public;
revoke all on function public.fps_friend_request(text, text) from public;
revoke all on function public.fps_friend_respond(text, text, boolean) from public;
revoke all on function public.fps_friend_remove(text, text) from public;
revoke all on function public.fps_friend_block(text, text) from public;
revoke all on function public.fps_friend_list(text) from public;

grant execute on function public.fps_friend_code(text) to anon, authenticated;
grant execute on function public.fps_friend_request(text, text) to anon, authenticated;
grant execute on function public.fps_friend_respond(text, text, boolean) to anon, authenticated;
grant execute on function public.fps_friend_remove(text, text) to anon, authenticated;
grant execute on function public.fps_friend_block(text, text) to anon, authenticated;
grant execute on function public.fps_friend_list(text) to anon, authenticated;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (9, 'friends') on conflict (version) do nothing;
