-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 자동으로 만든 전체 스키마 사본. 직접 고치지 않는다. supabase/migrations/의 번호 파일을 순서대로 이어 붙였다.
--          바꿀 때는 migrations/에 다음 번호 파일을 더하고 node tools/check-migrations.mjs --write 로 이 파일을 다시 만든다.
--          이미 쓰는 서버에는 아직 실행하지 않은 번호 파일만 SQL Editor에서 실행한다(docs/DB_MIGRATION_SOP.md).
--          새 Supabase 프로젝트는 이 파일 하나를 처음부터 끝까지 실행해도 된다. 여러 번 실행해도 안전하고 번호도 모두 적힌다.

-- ════════════════ supabase/migrations/0001_baseline.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0001(기준선). 2026-11-23까지의 supabase/schema.sql 전체에 번호 기록 표(fps_schema_migrations)를 더했다.
--          실서버에는 이미 이 내용이 있으므로 다시 실행해도 바뀌는 것은 없고 번호 1만 적힌다(docs/DB_MIGRATION_SOP.md).
--          Warhop 전용 Supabase 프로젝트의 계정 스키마. SQL Editor에서 처음부터 끝까지 실행하며, 여러 번 실행해도 안전하다.
--          테이블은 직접 접근을 막고 fps_* RPC(SECURITY DEFINER)로만 쓴다. 기기 토큰은 원문 대신 sha256만 저장한다.
--          닉네임 규칙은 js/account/nickname.js와 글자 단위로 같아야 한다(tests/account.test.mjs가 대조한다).
--          포인트와 전적은 클라이언트가 계산해 보내지만, 서버가 늘어나는 속도(통으로 채우는 한도)와 새로 산 무기의 가격을 확인해
--          한도를 넘는 만큼은 버린다. 닉네임 등록은 같은 IP에서 한 시간에 60번까지다. 경기 판정은 방장 브라우저가 한다(js/game/anticheat.js).
--          멀티 채널(skalafps:lobby, skalafps:room:<id>)은 Realtime Broadcast·Presence만 쓰므로 테이블이 필요 없다.
--          건의함(fps_feedback)은 등록된 닉네임만 fps_send_feedback으로 보내고, 소유자만 대시보드에서 읽는다(docs/FEEDBACK.md).
--          로그인 연결·테스트 결제(fps_tokens·fps_identities·fps_orders·fps_coin_ledger)는 fps_api_* 함수로만 바뀐다. 이 함수는
--          server/api Worker가 Supabase 비밀 키로만 부르고 브라우저(공개 키)는 부를 수 없다(server/api/README.md).

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ───────────── 마이그레이션 번호 ─────────────

-- 실행한 supabase/migrations/NNNN_*.sql의 번호. 파일마다 맨 끝에서 자기 번호를 한 줄 넣는다(두 번 실행해도 한 줄).
-- 어디까지 실행했는지는 SQL Editor에서 select max(version) from public.fps_schema_migrations; 로 본다.
create table if not exists public.fps_schema_migrations (
  version int primary key,
  name text not null,
  applied_at timestamptz not null default now()
);
alter table public.fps_schema_migrations enable row level security;
revoke all on public.fps_schema_migrations from public, anon, authenticated;

-- ───────────── 테이블 ─────────────
-- 토큰 하나에 한 행. 이름을 바꾸면 같은 행의 name_key가 바뀌므로 이전 이름은 저절로 풀린다.
create table if not exists public.fps_players (
  id bigint generated always as identity primary key,
  token_hash text not null unique,
  name text not null check (char_length(name) between 2 and 12),
  name_key text not null unique,
  points int not null default 500 check (points between 0 and 10000000),
  owned jsonb not null default '[]'::jsonb check (jsonb_typeof(owned) = 'array'),
  loadout jsonb not null default '{}'::jsonb check (jsonb_typeof(loadout) = 'object'),
  stats jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  secrets jsonb not null default '{}'::jsonb check (jsonb_typeof(secrets) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (name_key = lower(name))
);

-- 정책을 만들지 않는다. RLS를 켠 채 권한까지 없애 API로는 행을 직접 읽거나 쓸 수 없다.
alter table public.fps_players enable row level security;
revoke all on public.fps_players from public, anon, authenticated;
revoke all on sequence public.fps_players_id_seq from public, anon, authenticated;

-- 치트 대비(2026-11-08): 늘어나는 양을 제한하는 통. 처음 실행하면 기존 행에도 기본값이 채워진다.
alter table public.fps_players add column if not exists earn_bucket double precision not null default 5000;   -- 지금 더 벌 수 있는 포인트
alter table public.fps_players add column if not exists kill_bucket double precision not null default 300;    -- 지금 더 올릴 수 있는 킬
alter table public.fps_players add column if not exists win_bucket double precision not null default 10;      -- 지금 더 올릴 수 있는 승리
alter table public.fps_players add column if not exists bucket_at timestamptz not null default now();         -- 통을 마지막으로 채운 시각
alter table public.fps_players add column if not exists day_key date not null default current_date;           -- 하루 한도의 날짜
alter table public.fps_players add column if not exists day_gain int not null default 0;                      -- 그날 번 포인트

-- 운영자 포인트 조정(2026-11-20). 클라이언트는 '서버에 있는 줄 아는 포인트'를 기준으로 번 만큼·쓴 만큼을 계산해 보낸다.
-- 소유자가 Table Editor·SQL로 points를 바꾸면 그 기준이 어긋나, 다음 저장이 조정을 되돌렸다(넣어 준 포인트가 사라지고 0으로 만든 포인트가 돌아왔다).
-- 그래서 저장(fps_save_profile) 밖에서 points가 바뀌면 바뀐 양을 points_adjust에 쌓아 두고, 다음 저장이 그만큼을 기준에서 빼고 0으로 비운다.
alter table public.fps_players add column if not exists points_adjust int not null default 0;                 -- 클라이언트가 아직 모르는 운영자 조정량

-- 2026-11-20 둘째 고침: 새 클라이언트는 포인트 합계 대신 '변화량'(p_delta)을 보내고 서버는 '저장된 포인트 + 변화량'으로 계산한다.
-- 그래서 운영자가 바꾼 값은 늘 그대로 남고 그 위에 더해질 뿐이다. points_adjust는 변화량을 보내지 않는 옛 클라이언트(새로고침하지 않은 탭)용이다.
-- 운영자 조정은 fps_points_log에 한 줄씩 남는다(언제, 누가, 얼마에서 얼마로). API로는 읽을 수 없고 SQL Editor·Table Editor로만 본다.
create table if not exists public.fps_points_log (
  id bigint generated always as identity primary key,
  player_id bigint not null references public.fps_players (id) on delete cascade,
  before_points int not null,
  after_points int not null,
  actor text not null default current_user,
  created_at timestamptz not null default now()
);
alter table public.fps_points_log enable row level security;
revoke all on public.fps_points_log from public, anon, authenticated;
create index if not exists fps_points_log_player_idx on public.fps_points_log (player_id, created_at desc);

create or replace function public.fps_points_adjust_track() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if new.points is distinct from old.points and coalesce(current_setting('fps.saving', true), '') <> 'on' then
    new.points_adjust := old.points_adjust + (new.points - old.points);
    insert into public.fps_points_log (player_id, before_points, after_points) values (old.id, old.points, new.points);
  end if;
  return new;
end $$;

create or replace trigger fps_points_adjust_track before update of points on public.fps_players
  for each row execute function public.fps_points_adjust_track();

-- 같은 IP에서 온 요청 수. IP 원문은 저장하지 않고 해시만 쓴다. 줄은 지우지 않고 창이 지나면 다시 센다.
create table if not exists public.fps_rate (
  bucket text primary key,
  window_start timestamptz not null default now(),
  hits int not null default 0
);
alter table public.fps_rate enable row level security;
revoke all on public.fps_rate from public, anon, authenticated;

-- 로그인으로 더한 기기 토큰(2026-11-16). 구글·카카오로 로그인한 기기는 새 토큰을 여기 받아 같은 행을 쓴다.
-- 처음 닉네임을 등록한 기기의 토큰은 그대로 fps_players.token_hash에 있다. 로그아웃한 토큰은 지우지 않고 revoked_at을 찍는다.
create table if not exists public.fps_tokens (
  token_hash text primary key,
  player_id bigint not null references public.fps_players(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists fps_tokens_player_idx on public.fps_tokens (player_id, created_at desc);
alter table public.fps_tokens enable row level security;
revoke all on public.fps_tokens from public, anon, authenticated;

-- ───────────── 내부 함수 (외부 호출 불가) ─────────────
-- 공백 목록을 직접 적어 Postgres 로캘과 상관없이 JS의 \s와 같게 동작시킨다. 안 보이는 글자는 정규식의 \u로 적어 붙여 넣기에 망가지지 않게 한다.
create or replace function public.fps_clean_name(p_name text) returns text
language sql immutable set search_path = public, extensions as $$
  select btrim(regexp_replace(coalesce(p_name, ''), '[\f\n\r\t\v \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g'), ' ')
$$;

-- 통과하면 null, 아니면 오류 코드. 검사 순서도 nickname.js와 같다.
create or replace function public.fps_name_error(p_name text) returns text
language sql immutable set search_path = public, extensions as $$
  select case
    when char_length(s.clean) not between 2 and 12 then 'NAME_INVALID'
    when s.clean !~ '^[0-9A-Za-zㄱ-ㅎㅏ-ㅣ가-힣 _-]+$' then 'NAME_INVALID'
    when lower(s.clean) in ('admin', '관리자', '운영자', 'system', 'gm', 'null', 'undefined') then 'NAME_RESERVED'
    when right(s.clean, 2) = ' 봇' then 'NAME_RESERVED'
    else null
  end
  from (select public.fps_clean_name(p_name) as clean) s
$$;

-- 형식이 맞는 토큰(256비트 hex)이면 sha256, 아니면 null.
create or replace function public.fps_token_hash(p_token text) returns text
language sql immutable set search_path = public, extensions as $$
  select case when p_token ~ '^[0-9a-f]{64}$' then encode(digest(p_token, 'sha256'), 'hex') end
$$;

-- 토큰 해시 → 행 id. 처음 기기 토큰(fps_players)과 로그인으로 더한 기기 토큰(fps_tokens, 로그아웃하지 않은 것)을 함께 본다. 없으면 null.
create or replace function public.fps_player_id(p_hash text) returns bigint
language sql stable set search_path = public, extensions as $$
  select coalesce(
    (select p.id from public.fps_players p where p.token_hash = p_hash),
    (select t.player_id from public.fps_tokens t where t.token_hash = p_hash and t.revoked_at is null))
$$;

-- 짧은 문자열로만 이루어진 JSON 배열인가. 배열이 아니면 길이 함수가 오류를 내므로 단계를 나눈다.
create or replace function public.fps_owned_ok(p_owned jsonb) returns boolean
language plpgsql immutable set search_path = public, extensions as $$
begin
  if jsonb_typeof(p_owned) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_owned) > 64 then return false; end if;
  return not exists (
    select 1 from jsonb_array_elements(p_owned) as e(item)
    where jsonb_typeof(e.item) <> 'string' or char_length(e.item #>> '{}') > 32
  );
end $$;

-- 서버 가격표. js/weapons/defs.js(무기), js/core/consts.js EMOTES(이모트), js/core/avatar-defs.js AVATARS(캐릭터)의 price와 같아야 한다
-- (tests/account.test.mjs가 대조한다). 모르는 id는 null이라 살 수 없다.
-- 표 하나(fps_price_table)를 fps_item_price(저장할 때 값 매기기)와 fps_features(클라이언트가 팔아도 되는지 묻기)가 같이 쓴다.
-- 새 물건을 defs.js에 넣으면 여기에도 넣고, 소유자가 이 파일을 실서버에서 다시 실행해야 상점이 그 물건을 판다.
create or replace function public.fps_price_table() returns jsonb
language sql immutable set search_path = public, extensions as $$
  select '{
    "ar_std": 0, "ar_rapid": 800, "ar_line": 1200, "ar_burst": 1000, "dm_mark": 1500,
    "sm_vx3": 600, "sg_bx12": 700,
    "sg_pump": 900, "sg_double": 1000, "sg_auto": 1500,
    "sm_uzi_dual": 1100, "mg_minigun": 2800,
    "sr_bolt": 0, "sr_twin": 1500, "sr_swift": 1000, "sr_heavy": 2500,
    "pt_std": 0, "pt_magnum": 500, "sg_shorty": 400,
    "pn_air": 900, "sk_stake": 1000, "th_axe": 800,
    "ml_knife": 0, "ml_tanto": 500, "ml_gurkha": 800, "ml_katana": 1200,
    "ml_case": 700, "ml_saw": 1300,
    "gr_frag": 0, "gr_smoke": 300, "gr_flash": 400,
    "takeL": 0, "veggie": 0, "sideToSide": 0, "crissCross": 0, "tango": 0,
    "salute": 0, "wave": 0, "cheer": 0, "creamCheese": 0,
    "fromYou": 600, "selfie": 400,
    "av_trooper": 0, "av_scout": 300, "av_sapper": 600, "av_signal": 800,
    "av_ranger": 1000, "av_night": 1400, "av_heavy": 2000
  }'::jsonb
$$;

create or replace function public.fps_item_price(p_id text) returns int
language sql immutable set search_path = public, extensions as $$
  select (public.fps_price_table() ->> p_id)::int
$$;

-- 요청을 보낸 IP의 해시. Supabase API 게이트웨이가 넣는 헤더를 읽고 원문은 남기지 않는다. SQL Editor처럼 헤더가 없으면 'unknown'.
create or replace function public.fps_client_key() returns text
language sql stable set search_path = public, extensions as $$
  select encode(digest(coalesce(
    nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip', ''),
    'unknown') || ':skala-fps', 'sha256'), 'hex')
$$;

-- 한도 안이면 한 번 세고 true. 창(p_window)이 지나면 1부터 다시 센다.
create or replace function public.fps_rate_ok(p_action text, p_limit int, p_window interval) returns boolean
language plpgsql volatile set search_path = public, extensions as $$
declare
  v_hits int;
begin
  insert into public.fps_rate as r (bucket, window_start, hits)
  values (p_action || ':' || public.fps_client_key(), now(), 1)
  on conflict (bucket) do update
    set hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;

-- ───────────── 사용자 함수 (RPC) ─────────────
-- 결과 모양: { ok: true, ... } 또는 { ok: false, error: 코드 }
-- 코드: NAME_INVALID, NAME_RESERVED, NAME_TAKEN, TOKEN_INVALID, NOT_FOUND, PROFILE_INVALID, PROFILE_TOO_LARGE, RATE_LIMITED

create or replace function public.fps_check_nickname(p_name text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_name text := public.fps_clean_name(p_name);
  v_err text := public.fps_name_error(p_name);
begin
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  if exists (select 1 from public.fps_players where name_key = lower(v_name)) then
    return jsonb_build_object('ok', false, 'error', 'NAME_TAKEN');
  end if;
  return jsonb_build_object('ok', true, 'name', v_name);
end $$;

-- 동시에 같은 이름을 잡으면 name_key 유일 제약이 한쪽을 막고, 그 쪽은 NAME_TAKEN을 받는다.
-- 이미 행이 있는 토큰(로그인으로 더한 기기 토큰 포함)이면 그 행의 이름만 바꾼다.
create or replace function public.fps_claim_nickname(p_token text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_name text := public.fps_clean_name(p_name);
  v_err text := public.fps_name_error(p_name);
  v_id bigint;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  -- 같은 IP에서 한 시간에 60번까지(교실처럼 여러 명이 한 IP를 써도 넉넉하게). 넘으면 잠시 뒤 다시 시도하게 한다
  if not public.fps_rate_ok('claim', 60, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  v_id := public.fps_player_id(v_hash);
  begin
    if v_id is not null then
      update public.fps_players set name = v_name, name_key = lower(v_name), updated_at = now() where id = v_id;
    else
      insert into public.fps_players (token_hash, name, name_key)
      values (v_hash, v_name, lower(v_name))
      on conflict (token_hash) do update
        set name = excluded.name, name_key = excluded.name_key, updated_at = now();
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'NAME_TAKEN');
  end;
  return jsonb_build_object('ok', true, 'name', v_name);
end $$;

create or replace function public.fps_get_profile(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash);
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'profile', jsonb_build_object(
    'name', v.name,
    'points', v.points,
    'owned', v.owned,
    'loadout', v.loadout,
    'stats', v.stats,
    'secrets', v.secrets,
    'createdAt', (extract(epoch from v.created_at) * 1000)::bigint
  ));
end $$;

-- 행은 fps_claim_nickname이 만든다. 행이 없으면 NOT_FOUND. 이름은 여기서 바꾸지 않는다.
-- 클라이언트가 보낸 포인트·무기·전적을 그대로 믿지 않는다.
--   새 무기는 서버 가격표(fps_item_price)로 값을 매기고 모르는 id는 버린다. 가진 무기는 저장으로 줄지 않는다.
--   포인트가 늘어나는 양은 통(1초에 5점, 최대 5,000점)과 하루 50,000점으로 제한하고 넘는 만큼은 버린다.
--   살 돈이 모자라면 새 무기를 받지 않고 그 값도 쓰지 않은 것으로 본다.
--   킬은 1초에 1번(최대 300), 승리는 30초에 1번(최대 10)씩 차는 통으로, 다른 전적은 한 번에 1,000까지만 늘린다.
--   stats는 숫자 항목만 남기고 0~10억으로 자른다. fps_top_players가 숫자로 읽으므로 잘못된 값이 순위표를 깨뜨리지 못한다.
--   장착한 캐릭터(loadout.avatar)는 가격표에 있는 'av_' 캐릭터이고 기본(가격 0)이거나 가진 것이어야 한다. 아니면 기본 캐릭터 av_trooper로 저장한다.
--   결과에 서버가 저장한 포인트·무기·전적을 돌려준다(clamped면 깎였다). 클라이언트는 이 값을 따른다.
--   p_delta(2026-11-20): 클라이언트가 지난번 서버에서 받은 포인트 뒤로 바꾼 양(번 것 +, 산 것·쓴 것 -). 있으면 p_points는 보지 않는다.
--     서버는 '저장된 포인트 + 변화량'으로 계산하므로 운영자가 바꾼 포인트를 덮어쓰지 않는다. 없으면(옛 클라이언트) 예전처럼 합계로 계산한다.
drop function if exists public.fps_save_profile(text, int, jsonb, jsonb, jsonb, jsonb);
create or replace function public.fps_save_profile(
  p_token text, p_points int, p_owned jsonb, p_loadout jsonb, p_stats jsonb, p_secrets jsonb, p_delta int default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
  v_secs double precision;
  v_earn_bucket double precision;
  v_kill_bucket double precision;
  v_win_bucket double precision;
  v_day int;
  v_item text;
  v_price int;
  v_new jsonb := '[]'::jsonb;
  v_spent int := 0;
  v_allow int;
  v_want bigint;
  v_earn int;
  v_points bigint;
  v_stats jsonb := '{}'::jsonb;
  v_key text;
  v_val numeric;
  v_old numeric;
  v_room numeric;
  v_clamped boolean := false;
  v_loadout jsonb := p_loadout;
  v_avatar text;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if not public.fps_owned_ok(p_owned)
     or jsonb_typeof(p_loadout) is distinct from 'object'
     or jsonb_typeof(p_stats) is distinct from 'object'
     or jsonb_typeof(p_secrets) is distinct from 'object' then
    return jsonb_build_object('ok', false, 'error', 'PROFILE_INVALID');
  end if;
  if octet_length(p_loadout::text) > 512
     or octet_length(p_stats::text) > 2048
     or octet_length(p_secrets::text) > 32768 then
    return jsonb_build_object('ok', false, 'error', 'PROFILE_TOO_LARGE');
  end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;

  -- 통 채우기: 마지막으로 채운 뒤 지난 시간만큼
  v_secs := greatest(0, extract(epoch from (now() - v.bucket_at)));
  v_earn_bucket := least(5000, v.earn_bucket + v_secs * 5);
  v_kill_bucket := least(300, v.kill_bucket + v_secs);
  v_win_bucket := least(10, v.win_bucket + v_secs / 30);
  v_day := case when v.day_key = current_date then v.day_gain else 0 end;

  -- 새로 산 무기
  for v_item in select distinct e.item #>> '{}' from jsonb_array_elements(p_owned) as e(item) loop
    if v.owned ? v_item then continue; end if;
    v_price := public.fps_item_price(v_item);
    if v_price is null then v_clamped := true; continue; end if;
    v_new := v_new || to_jsonb(v_item);
    v_spent := v_spent + v_price;
  end loop;

  -- 포인트: 클라이언트가 주장하는 순수익 = 변화량 + 산 값(변화량에 산 값이 빠져 있으므로 되돌려 순수익만 본다)
  --   옛 클라이언트(p_delta 없음): 보낸 포인트 - 클라이언트가 아는 포인트 + 산 값.
  --   클라이언트가 아는 포인트는 저장된 포인트에서 아직 알리지 않은 운영자 조정(points_adjust)을 뺀 값이다
  v_allow := greatest(0, least(floor(v_earn_bucket), 50000 - v_day))::int;
  if p_delta is not null then
    v_want := p_delta::bigint + v_spent;
  else
    v_want := coalesce(p_points, v.points - v.points_adjust)::bigint - (v.points - v.points_adjust) + v_spent;
  end if;
  v_earn := least(v_want, v_allow)::int;
  if v_want > v_allow then v_clamped := true; end if;
  v_points := v.points::bigint + v_earn - v_spent;
  if v_points < 0 then
    v_new := '[]'::jsonb;
    v_spent := 0;
    v_clamped := true;
    v_points := v.points::bigint + v_earn;
  end if;
  v_points := least(greatest(v_points, 0), 10000000);

  -- 장착한 캐릭터. 칸이 없는 옛 클라이언트의 장비는 그대로 둔다
  if v_loadout ? 'avatar' then
    v_avatar := case when jsonb_typeof(v_loadout -> 'avatar') = 'string' then v_loadout ->> 'avatar' end;
    if v_avatar is null or left(v_avatar, 3) <> 'av_' or public.fps_item_price(v_avatar) is null
       or (public.fps_item_price(v_avatar) > 0 and not ((v.owned || v_new) ? v_avatar)) then
      v_loadout := v_loadout || jsonb_build_object('avatar', 'av_trooper');
      v_clamped := true;
    end if;
  end if;

  -- 전적
  for v_key, v_val in
    select s.key, trunc((s.value #>> '{}')::numeric) from jsonb_each(p_stats) as s where jsonb_typeof(s.value) = 'number'
  loop
    v_val := least(greatest(v_val, 0), 1000000000);
    v_old := case when jsonb_typeof(v.stats -> v_key) = 'number' then (v.stats ->> v_key)::numeric else 0 end;
    v_room := case v_key when 'kills' then floor(v_kill_bucket) when 'wins' then floor(v_win_bucket) else 1000 end;
    if v_val - v_old > v_room then
      v_val := v_old + v_room;
      v_clamped := true;
    end if;
    if v_key = 'kills' and v_val > v_old then v_kill_bucket := v_kill_bucket - (v_val - v_old); end if;
    if v_key = 'wins' and v_val > v_old then v_win_bucket := v_win_bucket - (v_val - v_old); end if;
    v_stats := v_stats || jsonb_build_object(v_key, v_val);
  end loop;

  perform set_config('fps.saving', 'on', true);   -- 이 저장은 운영자 조정이 아니다(fps_points_adjust_track)
  update public.fps_players
     set points = v_points,
         points_adjust = 0,
         owned = v.owned || v_new,
         loadout = v_loadout,
         stats = v_stats,
         secrets = p_secrets,
         earn_bucket = v_earn_bucket - greatest(v_earn, 0),
         kill_bucket = v_kill_bucket,
         win_bucket = v_win_bucket,
         bucket_at = now(),
         day_key = current_date,
         day_gain = v_day + greatest(v_earn, 0),
         updated_at = now()
   where id = v.id;
  perform set_config('fps.saving', '', true);
  return jsonb_build_object('ok', true, 'clamped', v_clamped,
    'profile', jsonb_build_object('points', v_points, 'owned', v.owned || v_new, 'stats', v_stats));
end $$;

-- 이 서버가 아는 기능. 클라이언트는 시작할 때 한 번 묻고, 캐릭터 구매는 avatars가 true일 때만 연다.
-- 이 파일을 다시 실행하기 전의 서버에는 이 함수가 없어(404) 구매가 닫힌 채로 남으므로, 서버가 모르는 캐릭터를 사서 포인트를 잃지 않는다.
-- feedback: 건의함(fps_send_feedback·fps_my_feedback)이 있다. 없으면 화면이 글을 쓰기 전에 '아직 열리지 않았어요'라고 알린다.
-- prices: 서버 가격표. 클라이언트는 여기에 같은 값으로 있는 물건만 판다. 서버가 모르는 무기를 사면 저장이 물건은 버리고
--   줄어든 포인트만 받아들이므로(2026-11-20 팀원이 새 무기를 사다 4,000P를 잃었다), 이 표가 없는 옛 서버에서는 값 있는 물건을 모두 닫는다.
-- delta: fps_save_profile이 p_delta(포인트 변화량)를 받는다. 클라이언트는 이때만 p_delta를 보낸다.
create or replace function public.fps_features() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object('ok', true, 'avatars', true, 'feedback', true, 'prices', public.fps_price_table(), 'delta', true)
$$;

-- ───────────── 건의함 (2026-11-12) ─────────────
-- 플레이어가 게임 안에서 소유자에게 바로 보내는 글. 정책도 권한도 없어 API로는 아무도 표를 읽거나 쓰지 못한다.
-- 소유자는 Supabase 대시보드(Table Editor·SQL Editor)에서 읽고, reply 칸에 답을 적으면 보낸 사람의 건의함에 보인다.
-- 보낸 사람은 닉네임을 등록한 기기 토큰이어야 한다. 이메일·IP 원문은 받지 않는다(IP는 fps_rate의 해시로만 센다).
create table if not exists public.fps_feedback (
  id bigint generated always as identity primary key,
  player_id bigint references public.fps_players(id) on delete set null,
  name text not null,
  kind text not null check (kind in ('bug', 'idea', 'balance', 'other')),
  body text not null check (char_length(body) between 5 and 1000),
  info jsonb not null default '{}'::jsonb check (jsonb_typeof(info) = 'object'),
  status text not null default 'new' check (status in ('new', 'read', 'done', 'hold')),
  reply text check (reply is null or char_length(reply) <= 500),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.fps_feedback enable row level security;
revoke all on public.fps_feedback from public, anon, authenticated;
revoke all on sequence public.fps_feedback_id_seq from public, anon, authenticated;
create index if not exists fps_feedback_player_idx on public.fps_feedback (player_id, created_at desc);
create index if not exists fps_feedback_created_idx on public.fps_feedback (created_at desc);
-- 소유자가 켜면 그 사람은 더는 건의를 보내지 못한다(도배 대비). Table Editor의 fps_players에서 바꾼다
alter table public.fps_players add column if not exists feedback_blocked boolean not null default false;

-- 건의 본문 정리. js/account/feedback.js의 cleanFeedback과 같은 순서다(tests/feedback.test.mjs가 대조한다).
-- 줄바꿈(\n)·탭을 뺀 제어 문자와 안 보이는 글자(폭 없는 공백, 글자 방향 바꾸기)를 지우고, 줄 끝 공백과 세 줄 넘는 빈 줄을 줄인 뒤 앞뒤를 자른다.
create or replace function public.fps_feedback_clean(p_body text) returns text
language sql immutable set search_path = public, extensions as $$
  select btrim(
    regexp_replace(
      regexp_replace(
        regexp_replace(replace(coalesce(p_body, ''), E'\r\n', E'\n'),
          '[\u0001-\u0008\u000b-\u001f\u007f​-‏‪-‮⁠-⁤⁦-⁩﻿]', '', 'g'),
        '[ \t]+\n', E'\n', 'g'),
      '\n{3,}', E'\n\n', 'g'),
    E' \t\n')
$$;

-- 소유자가 reply를 적거나 고치면 답한 시각을 찍는다. 새 글(new)에 답하면 확인함(read)으로 바꾼다. 빈 답은 지운 것으로 본다
create or replace function public.fps_feedback_stamp() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if new.reply is distinct from old.reply then
    new.reply := nullif(btrim(new.reply), '');
    new.replied_at := case when new.reply is null then null else now() end;
    if new.reply is not null and new.status = 'new' then new.status := 'read'; end if;
  end if;
  return new;
end $$;

create or replace trigger fps_feedback_stamp before update on public.fps_feedback
  for each row execute function public.fps_feedback_stamp();

-- 결과: { ok:true, id } 또는 { ok:false, error }. 코드: TOKEN_INVALID, NOT_FOUND, FEEDBACK_INVALID, FEEDBACK_DUPLICATE, FEEDBACK_BLOCKED, RATE_LIMITED
-- 한도: 한 사람이 10분에 3개·하루 15개, 같은 IP에서 한 시간 40개, 모두 합쳐 하루 500개. 같은 사람이 같은 글을 하루 안에 다시 보내면 FEEDBACK_DUPLICATE.
-- p_info(화면 크기·모드·맵·버전 같은 진단 정보)는 짧은 문자열·숫자·참거짓 칸만 12개까지 남기고, 너무 크면 버린다(글은 받는다).
create or replace function public.fps_send_feedback(p_token text, p_kind text, p_body text, p_info jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
  v_body text;
  v_info jsonb := '{}'::jsonb;
  v_id bigint;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if p_kind is null or p_kind not in ('bug', 'idea', 'balance', 'other') or p_body is null or octet_length(p_body) > 8000 then
    return jsonb_build_object('ok', false, 'error', 'FEEDBACK_INVALID');
  end if;
  v_body := public.fps_feedback_clean(p_body);
  if char_length(v_body) not between 5 and 1000 then
    return jsonb_build_object('ok', false, 'error', 'FEEDBACK_INVALID');
  end if;
  -- 같은 사람의 요청을 줄 세워 한도를 정확히 센다
  select * into v from public.fps_players where id = public.fps_player_id(v_hash) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v.feedback_blocked then return jsonb_build_object('ok', false, 'error', 'FEEDBACK_BLOCKED'); end if;
  if exists (select 1 from public.fps_feedback f
             where f.player_id = v.id and f.body = v_body and f.created_at > now() - interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'FEEDBACK_DUPLICATE');
  end if;
  if (select count(*) from public.fps_feedback f where f.player_id = v.id and f.created_at > now() - interval '10 minutes') >= 3
     or (select count(*) from public.fps_feedback f where f.player_id = v.id and f.created_at > now() - interval '1 day') >= 15
     or (select count(*) from public.fps_feedback f where f.created_at > now() - interval '1 day') >= 500 then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  -- IP 한도는 위를 모두 통과한 요청만 센다
  if not public.fps_rate_ok('feedback', 40, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED');
  end if;
  if jsonb_typeof(p_info) = 'object' and octet_length(p_info::text) <= 2048 then
    select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_info
    from (
      select i.key, i.value from jsonb_each(p_info) as i
      where char_length(i.key) <= 24
        and (jsonb_typeof(i.value) in ('number', 'boolean')
             or (jsonb_typeof(i.value) = 'string' and char_length(i.value #>> '{}') <= 80))
      order by i.key
      limit 12
    ) e;
  end if;
  insert into public.fps_feedback (player_id, name, kind, body, info)
  values (v.id, v.name, p_kind, v_body, v_info)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- 보낸 사람은 자기 건의와 답만 본다(최근 10개). 다른 사람의 글·진단 정보는 내보내지 않는다.
create or replace function public.fps_my_feedback(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_id bigint;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_id := public.fps_player_id(v_hash);
  if v_id is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', f.id, 'kind', f.kind, 'body', f.body, 'status', f.status, 'reply', f.reply,
             'at', (extract(epoch from f.created_at) * 1000)::bigint,
             'repliedAt', (extract(epoch from f.replied_at) * 1000)::bigint
           ) order by f.created_at desc, f.id desc)
    from (
      select * from public.fps_feedback
      where player_id = v_id
      order by created_at desc, id desc
      limit 10
    ) f
  ), '[]'::jsonb));
end $$;

-- 순위표에는 이름, 킬, 승리, 포인트만 내보낸다.
create or replace function public.fps_top_players(p_limit int default 20) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object('ok', true, 'players', coalesce(jsonb_agg(
           jsonb_build_object('name', t.name, 'kills', t.kills, 'wins', t.wins, 'points', t.points)
           order by t.kills desc, t.wins desc, t.points desc, t.name_key
         ), '[]'::jsonb))
  from (
    select p.name, p.name_key, p.points,
           coalesce((p.stats ->> 'kills')::numeric::bigint, 0) as kills,
           coalesce((p.stats ->> 'wins')::numeric::bigint, 0) as wins
    from public.fps_players p
    order by kills desc, wins desc, p.points desc, p.name_key
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
  ) t
$$;

-- ───────────── 로그인 연결 · 테스트 결제 (2026-11-16) ─────────────
-- 아래 fps_api_* 함수는 브라우저가 부르지 못한다. server/api(Cloudflare Worker)가 Supabase 비밀 키(service_role)로만 부른다.
-- Worker가 구글·카카오의 ID 토큰을 검증한 뒤 (제공자, 고유 id)를 넘기므로, 여기서는 그 값으로 계정을 잇거나 기기 토큰을 더한다.
-- 코인은 서버만 바꾸는 잔액이다. fps_save_profile은 코인을 건드리지 않으므로 충전한 코인이 클라이언트 저장에 덮이지 않는다.
-- 충전·환불·사용은 fps_coin_ledger에 한 줄씩 남는다. 주문(fps_orders) 상태는 아래 길로만 바뀐다.
--   READY(주문 만듦) → CONFIRMING(토스 인증을 받아 승인 요청 중) → DONE(코인 넣음) → CANCELING(환불 요청 중) → CANCELED
--   READY·CONFIRMING → FAILED(결제 실패·취소) 또는 EXPIRED(한 시간 지남). 토스 기록이 DONE이면 FAILED·EXPIRED도 DONE으로 바로잡는다.
-- 돈은 Worker가 승인 API를 부를 때만 움직인다. 그래서 승인 결과를 모르는 주문은 CONFIRMING·CANCELING뿐이고, Worker의 대사가 토스에 물어 정리한다.

-- 외부 계정 연결. 한 외부 계정은 한 사람에게만, 한 사람은 제공자마다 계정 하나만 잇는다
create table if not exists public.fps_identities (
  provider text not null check (provider in ('google', 'kakao')),
  subject text not null check (char_length(subject) between 1 and 255),
  player_id bigint not null references public.fps_players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (provider, subject),
  unique (player_id, provider)
);
alter table public.fps_identities enable row level security;
revoke all on public.fps_identities from public, anon, authenticated;

-- 한 번 쓴 로그인 표(Worker가 서명한 ticket의 jti). 같은 표로 두 번 로그인하거나 잇지 못한다
create table if not exists public.fps_auth_used (
  jti text primary key check (jti ~ '^[0-9a-f]{32}$'),
  used_at timestamptz not null default now()
);
alter table public.fps_auth_used enable row level security;
revoke all on public.fps_auth_used from public, anon, authenticated;

-- 코인 잔액. 테스트 결제로 충전하고 꾸미기(이모트·캐릭터)를 산다
alter table public.fps_players add column if not exists coins int not null default 0 check (coins between 0 and 10000000);

-- 주문 하나 = 결제 한 번. order_id는 Worker가 만든 무작위 값이고 토스 orderId로 그대로 쓴다(6~64자, 영문·숫자·_)
create table if not exists public.fps_orders (
  order_id text primary key check (order_id ~ '^skala_[0-9a-f]{32}$'),
  player_id bigint not null references public.fps_players(id) on delete restrict,
  product text not null check (char_length(product) between 1 and 32),
  coins int not null check (coins between 1 and 100000),
  amount int not null check (amount between 100 and 1000000),
  status text not null default 'READY' check (status in ('READY', 'CONFIRMING', 'DONE', 'FAILED', 'EXPIRED', 'CANCELING', 'CANCELED')),
  payment_key text unique check (payment_key is null or char_length(payment_key) between 1 and 200),
  method text check (method is null or char_length(method) <= 40),
  fail_code text check (fail_code is null or char_length(fail_code) <= 80),
  return_url text not null check (char_length(return_url) between 1 and 512),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz,
  canceled_at timestamptz
);
create index if not exists fps_orders_player_idx on public.fps_orders (player_id, created_at desc);
create index if not exists fps_orders_open_idx on public.fps_orders (status, updated_at) where status in ('READY', 'CONFIRMING', 'CANCELING');
alter table public.fps_orders enable row level security;
revoke all on public.fps_orders from public, anon, authenticated;

-- 코인 원장. 잔액이 바뀔 때마다 한 줄(바뀐 양, 바뀐 뒤 잔액, 까닭)을 넣고 고치거나 지우지 않는다
create table if not exists public.fps_coin_ledger (
  id bigint generated always as identity primary key,
  player_id bigint not null references public.fps_players(id) on delete restrict,
  delta int not null check (delta <> 0),
  balance int not null check (balance >= 0),
  reason text not null check (reason in ('purchase', 'refund', 'refund_undo', 'spend')),
  order_id text references public.fps_orders(order_id) on delete restrict,
  item text check (item is null or char_length(item) <= 32),
  created_at timestamptz not null default now()
);
create index if not exists fps_coin_ledger_player_idx on public.fps_coin_ledger (player_id, id desc);
-- 같은 주문으로 코인을 두 번 넣지 않는다(승인 응답이 두 번 오거나 웹훅·대사가 겹쳐도)
create unique index if not exists fps_coin_ledger_purchase_once on public.fps_coin_ledger (order_id) where reason = 'purchase';
alter table public.fps_coin_ledger enable row level security;
revoke all on public.fps_coin_ledger from public, anon, authenticated;
revoke all on sequence public.fps_coin_ledger_id_seq from public, anon, authenticated;

-- 코인으로 살 수 있는 물건의 값: 꾸미기(캐릭터 av_*·이모트) 중 포인트 가격이 있는 것만, 포인트 가격의 10분의 1(올림).
-- 무기는 코인으로 팔지 않는다(돈으로 강해지지 않게). js/account/economy.js의 coinPriceOf와 같아야 한다(tests/api-sql.test.mjs).
create or replace function public.fps_coin_price(p_id text) returns int
language sql immutable set search_path = public, extensions as $$
  select case
    when left(p_id, 3) = 'av_'
      or p_id in ('takeL', 'veggie', 'sideToSide', 'crissCross', 'tango', 'salute', 'wave', 'cheer', 'creamCheese', 'fromYou', 'selfie')
      then nullif(ceil(coalesce(public.fps_item_price(p_id), 0) / 10.0)::int, 0)
  end
$$;

-- 로그인 표를 한 번만 쓰게 한다. 처음이면 true, 이미 쓴 표면 false
create or replace function public.fps_ticket_once(p_jti text) returns boolean
language plpgsql volatile set search_path = public, extensions as $$
begin
  if p_jti is null or p_jti !~ '^[0-9a-f]{32}$' then return false; end if;
  insert into public.fps_auth_used (jti) values (p_jti);
  return true;
exception when unique_violation then
  return false;
end $$;

-- Worker가 이 절을 실행한 서버인지 확인한다(없으면 404라 Worker가 로그인·결제를 닫는다)
create or replace function public.fps_api_ping() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object('ok', true, 'v', 1)
$$;

-- 이 기기의 사람: 이름, 코인, 이은 제공자, 최근 주문 10개(결제하지 않은 주문은 뺀다). refundable = 지금 환불할 수 있다
create or replace function public.fps_api_me(p_token text, p_refund_days int) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash);
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'name', v.name, 'coins', v.coins,
    'providers', coalesce((select jsonb_agg(i.provider order by i.provider) from public.fps_identities i where i.player_id = v.id), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
               'orderId', o.order_id, 'product', o.product, 'coins', o.coins, 'amount', o.amount, 'status', o.status,
               'at', (extract(epoch from o.created_at) * 1000)::bigint,
               'refundable', coalesce(o.status = 'DONE' and v.coins >= o.coins
                 and o.done_at > now() - make_interval(days => greatest(coalesce(p_refund_days, 7), 0)), false)
             ) order by o.created_at desc)
      from (
        select * from public.fps_orders
        where player_id = v.id and status in ('DONE', 'CANCELING', 'CANCELED', 'FAILED')
        order by created_at desc
        limit 10
      ) o
    ), '[]'::jsonb));
end $$;

-- 이 외부 계정에 이은 사람의 이름. 없으면 name이 null
create or replace function public.fps_api_identity_owner(p_provider text, p_subject text) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object('ok', true, 'name', (
    select p.name from public.fps_identities i join public.fps_players p on p.id = i.player_id
    where i.provider = p_provider and i.subject = p_subject))
$$;

-- 이 기기의 사람에게 외부 계정을 잇는다. 결과 { ok, name, already? }
-- 코드: TOKEN_INVALID, IDENTITY_INVALID, NOT_FOUND(이 기기는 닉네임을 아직 서버에 등록하지 않았다), IDENTITY_TAKEN(다른 사람에게 이어져 있다, name),
--       PROVIDER_LINKED(이 사람은 같은 제공자의 다른 계정을 이미 이었다), TICKET_USED
create or replace function public.fps_api_link(p_token text, p_provider text, p_subject text, p_jti text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
  v_owner bigint;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if p_provider is null or p_provider not in ('google', 'kakao') or p_subject is null or char_length(p_subject) not between 1 and 255 then
    return jsonb_build_object('ok', false, 'error', 'IDENTITY_INVALID');
  end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  select i.player_id into v_owner from public.fps_identities i where i.provider = p_provider and i.subject = p_subject;
  if found then
    if v_owner = v.id then return jsonb_build_object('ok', true, 'name', v.name, 'already', true); end if;
    return jsonb_build_object('ok', false, 'error', 'IDENTITY_TAKEN', 'name', (select p.name from public.fps_players p where p.id = v_owner));
  end if;
  if exists (select 1 from public.fps_identities i where i.player_id = v.id and i.provider = p_provider) then
    return jsonb_build_object('ok', false, 'error', 'PROVIDER_LINKED');
  end if;
  if not public.fps_ticket_once(p_jti) then return jsonb_build_object('ok', false, 'error', 'TICKET_USED'); end if;
  insert into public.fps_identities (provider, subject, player_id) values (p_provider, p_subject, v.id);
  return jsonb_build_object('ok', true, 'name', v.name);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'IDENTITY_TAKEN');
end $$;

-- 외부 계정에 이은 사람으로 이 기기에 로그인한다: 기기가 새로 만든 토큰(p_new_token)을 그 사람의 토큰으로 더한다.
-- 한 사람의 로그인 기기 토큰은 최근 10개까지 쓰고, 넘으면 오래된 것부터 로그아웃시킨다. 코드: TOKEN_INVALID, NOT_LINKED, TOKEN_TAKEN, TICKET_USED
create or replace function public.fps_api_login(p_provider text, p_subject text, p_new_token text, p_jti text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_new_token);
  v public.fps_players%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  select p.* into v from public.fps_identities i join public.fps_players p on p.id = i.player_id
   where i.provider = p_provider and i.subject = p_subject
   for update of p;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_LINKED'); end if;
  if public.fps_player_id(v_hash) is not null or exists (select 1 from public.fps_tokens t where t.token_hash = v_hash) then
    return jsonb_build_object('ok', false, 'error', 'TOKEN_TAKEN');
  end if;
  if not public.fps_ticket_once(p_jti) then return jsonb_build_object('ok', false, 'error', 'TICKET_USED'); end if;
  insert into public.fps_tokens (token_hash, player_id) values (v_hash, v.id);
  update public.fps_tokens set revoked_at = now()
   where player_id = v.id and revoked_at is null
     and token_hash not in (select t.token_hash from public.fps_tokens t where t.player_id = v.id and t.revoked_at is null
                            order by t.created_at desc limit 10);
  return jsonb_build_object('ok', true, 'name', v.name);
end $$;

-- 이 기기에서 로그아웃한다. 로그인으로 더한 토큰은 revoked_at을 찍고, 처음 기기 토큰은 쓸 수 없는 값으로 바꾼다.
-- 처음 기기 토큰인데 이은 외부 계정이 없으면 이 행을 다시 찾을 길이 없어 거절한다(NOT_LINKED). 이미 없는 토큰은 할 일이 없어 ok다
create or replace function public.fps_api_logout(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_id bigint;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  update public.fps_tokens set revoked_at = now() where token_hash = v_hash and revoked_at is null returning player_id into v_id;
  if found then return jsonb_build_object('ok', true); end if;
  select p.id into v_id from public.fps_players p where p.token_hash = v_hash for update;
  if not found then return jsonb_build_object('ok', true, 'already', true); end if;
  if not exists (select 1 from public.fps_identities i where i.player_id = v_id) then
    return jsonb_build_object('ok', false, 'error', 'NOT_LINKED');
  end if;
  update public.fps_players set token_hash = 'revoked:' || v_id || ':' || encode(gen_random_bytes(16), 'hex'), updated_at = now() where id = v_id;
  return jsonb_build_object('ok', true);
end $$;

-- 테스트 결제 주문을 만든다. 상품·코인·금액은 Worker의 상품표가 정하고, 여기서는 사람과 한도를 확인한다.
-- 한도: 24시간에 결제를 마친 주문 p_daily_limit개, 10분에 주문 10개. 한 시간 넘게 결제하지 않은 주문은 EXPIRED로 바꾼다.
-- 코드: TOKEN_INVALID, ORDER_INVALID, NOT_FOUND, DAILY_LIMIT, RATE_LIMITED, ORDER_DUPLICATE
create or replace function public.fps_api_create_order(p_token text, p_order_id text, p_product text, p_coins int, p_amount int,
  p_return_url text, p_daily_limit int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
  v_limit int := greatest(coalesce(p_daily_limit, 3), 0);
  v_count int;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if p_order_id is null or p_order_id !~ '^skala_[0-9a-f]{32}$' or p_product is null or p_coins is null or p_amount is null or p_return_url is null then
    return jsonb_build_object('ok', false, 'error', 'ORDER_INVALID');
  end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  update public.fps_orders set status = 'EXPIRED', fail_code = 'EXPIRED', updated_at = now()
   where player_id = v.id and status = 'READY' and created_at < now() - interval '1 hour';
  select count(*) into v_count from public.fps_orders
   where player_id = v.id and status in ('CONFIRMING', 'DONE', 'CANCELING') and created_at > now() - interval '1 day';
  if v_count >= v_limit then return jsonb_build_object('ok', false, 'error', 'DAILY_LIMIT', 'limit', v_limit); end if;
  select count(*) into v_count from public.fps_orders where player_id = v.id and created_at > now() - interval '10 minutes';
  if v_count >= 10 then return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED'); end if;
  insert into public.fps_orders (order_id, player_id, product, coins, amount, return_url)
  values (p_order_id, v.id, p_product, p_coins, p_amount, p_return_url);
  return jsonb_build_object('ok', true, 'orderId', p_order_id, 'name', v.name);
exception
  when check_violation then return jsonb_build_object('ok', false, 'error', 'ORDER_INVALID');
  when unique_violation then return jsonb_build_object('ok', false, 'error', 'ORDER_DUPLICATE');
end $$;

-- 주문 하나(결제 페이지·승인용). ageSec = 만든 뒤 지난 초
create or replace function public.fps_api_order(p_order_id text) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'order', jsonb_build_object(
      'orderId', o.order_id, 'product', o.product, 'coins', o.coins, 'amount', o.amount, 'status', o.status,
      'paymentKey', o.payment_key, 'returnUrl', o.return_url, 'name', p.name,
      'ageSec', floor(extract(epoch from now() - o.created_at))::int))
    from public.fps_orders o join public.fps_players p on p.id = o.player_id
    where o.order_id = p_order_id), jsonb_build_object('ok', false, 'error', 'NOT_FOUND'))
$$;

-- 토스가 인증을 마치고 돌려보낸 값(successUrl)을 주문과 맞춰 본다. 금액이 다르면 승인하지 않는다(AMOUNT_MISMATCH).
-- READY → CONFIRMING(paymentKey 기록). 같은 paymentKey로 다시 오면(새로 고침) 그대로 ok.
-- 코드: NOT_FOUND, AMOUNT_MISMATCH, ORDER_EXPIRED, ORDER_STATE, PAYMENT_KEY_TAKEN
create or replace function public.fps_api_mark_confirming(p_order_id text, p_payment_key text, p_amount int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v public.fps_orders%rowtype;
begin
  select * into v from public.fps_orders where order_id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if p_amount is null or v.amount <> p_amount then return jsonb_build_object('ok', false, 'error', 'AMOUNT_MISMATCH'); end if;
  if p_payment_key is null or char_length(p_payment_key) not between 1 and 200 then
    return jsonb_build_object('ok', false, 'error', 'ORDER_STATE', 'status', v.status);
  end if;
  if v.status = 'READY' then
    if v.created_at < now() - interval '1 hour' then
      update public.fps_orders set status = 'EXPIRED', fail_code = 'EXPIRED', updated_at = now() where order_id = v.order_id;
      return jsonb_build_object('ok', false, 'error', 'ORDER_EXPIRED');
    end if;
    update public.fps_orders set status = 'CONFIRMING', payment_key = p_payment_key, updated_at = now() where order_id = v.order_id;
    return jsonb_build_object('ok', true, 'status', 'CONFIRMING');
  end if;
  if v.payment_key = p_payment_key and v.status in ('CONFIRMING', 'DONE') then
    return jsonb_build_object('ok', true, 'status', v.status);
  end if;
  return jsonb_build_object('ok', false, 'error', 'ORDER_STATE', 'status', v.status);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'PAYMENT_KEY_TAKEN');
end $$;

-- 토스 승인(DONE)을 확인한 뒤 코인을 넣는다. 한 주문에 한 번만 넣는다(이미 넣었으면 ok, already).
-- 토스가 DONE이라고 하면 FAILED·EXPIRED로 적은 주문도 DONE으로 바로잡는다(돈이 움직였으므로). 코드: NOT_FOUND, AMOUNT_MISMATCH, ORDER_STATE
create or replace function public.fps_api_complete_order(p_order_id text, p_payment_key text, p_amount int, p_method text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v public.fps_orders%rowtype;
  v_coins int;
begin
  select * into v from public.fps_orders where order_id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if p_amount is null or v.amount <> p_amount then return jsonb_build_object('ok', false, 'error', 'AMOUNT_MISMATCH'); end if;
  if p_payment_key is null or (v.payment_key is not null and v.payment_key <> p_payment_key) then
    return jsonb_build_object('ok', false, 'error', 'ORDER_STATE', 'status', v.status);
  end if;
  if v.status in ('DONE', 'CANCELING', 'CANCELED') then
    return jsonb_build_object('ok', true, 'already', true, 'status', v.status,
      'coins', (select p.coins from public.fps_players p where p.id = v.player_id));
  end if;
  update public.fps_players set coins = coins + v.coins, updated_at = now() where id = v.player_id returning coins into v_coins;
  insert into public.fps_coin_ledger (player_id, delta, balance, reason, order_id) values (v.player_id, v.coins, v_coins, 'purchase', v.order_id);
  update public.fps_orders set status = 'DONE', payment_key = p_payment_key, method = left(p_method, 40), fail_code = null,
         done_at = now(), updated_at = now()
   where order_id = v.order_id;
  return jsonb_build_object('ok', true, 'status', 'DONE', 'coins', v_coins, 'added', v.coins);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'ORDER_STATE');
end $$;

-- 결제 실패·취소·만료를 적는다. READY·CONFIRMING만 바꾸고 DONE 이후는 그대로 둔다(changed:false)
create or replace function public.fps_api_fail_order(p_order_id text, p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  update public.fps_orders
     set status = case when p_code = 'EXPIRED' then 'EXPIRED' else 'FAILED' end,
         fail_code = left(coalesce(p_code, 'UNKNOWN'), 80), updated_at = now()
   where order_id = p_order_id and status in ('READY', 'CONFIRMING');
  return jsonb_build_object('ok', true, 'changed', found);
end $$;

-- 사람이 요청한 환불의 첫 단계: 코인을 먼저 빼고 CANCELING으로 바꾼다(그 사이에 그 코인을 쓰지 못하게). 토스 취소 결과는 fps_api_end_cancel이 적는다.
-- 조건: 내 주문, DONE, 결제한 지 p_refund_days일 이내, 그 코인을 아직 쓰지 않았다(잔액 ≥ 주문 코인).
-- 코드: TOKEN_INVALID, NOT_FOUND, ORDER_STATE, REFUND_EXPIRED, COINS_SPENT
create or replace function public.fps_api_begin_cancel(p_token text, p_order_id text, p_refund_days int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v_id bigint;
  v public.fps_orders%rowtype;
  v_coins int;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  v_id := public.fps_player_id(v_hash);
  select * into v from public.fps_orders where order_id = p_order_id for update;
  if not found or v_id is null or v.player_id <> v_id then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v.status <> 'DONE' then return jsonb_build_object('ok', false, 'error', 'ORDER_STATE', 'status', v.status); end if;
  if v.done_at is null or v.done_at < now() - make_interval(days => greatest(coalesce(p_refund_days, 7), 0)) then
    return jsonb_build_object('ok', false, 'error', 'REFUND_EXPIRED');
  end if;
  select p.coins into v_coins from public.fps_players p where p.id = v_id for update;
  if v_coins < v.coins then return jsonb_build_object('ok', false, 'error', 'COINS_SPENT', 'coins', v_coins); end if;
  update public.fps_players set coins = coins - v.coins, updated_at = now() where id = v_id returning coins into v_coins;
  insert into public.fps_coin_ledger (player_id, delta, balance, reason, order_id) values (v_id, -v.coins, v_coins, 'refund', v.order_id);
  update public.fps_orders set status = 'CANCELING', updated_at = now() where order_id = v.order_id;
  return jsonb_build_object('ok', true, 'paymentKey', v.payment_key, 'amount', v.amount, 'coins', v_coins);
end $$;

-- 환불의 둘째 단계. p_ok = 토스가 취소를 마쳤다 → CANCELED. 아니면 뺀 코인을 돌려놓고 DONE으로 되돌린다
create or replace function public.fps_api_end_cancel(p_order_id text, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v public.fps_orders%rowtype;
  v_coins int;
begin
  select * into v from public.fps_orders where order_id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v.status <> 'CANCELING' then
    if p_ok and v.status = 'CANCELED' then return jsonb_build_object('ok', true, 'already', true); end if;
    return jsonb_build_object('ok', false, 'error', 'ORDER_STATE', 'status', v.status);
  end if;
  if p_ok then
    update public.fps_orders set status = 'CANCELED', canceled_at = now(), updated_at = now() where order_id = v.order_id;
    return jsonb_build_object('ok', true, 'status', 'CANCELED', 'coins', (select p.coins from public.fps_players p where p.id = v.player_id));
  end if;
  update public.fps_players set coins = coins + v.coins, updated_at = now() where id = v.player_id returning coins into v_coins;
  insert into public.fps_coin_ledger (player_id, delta, balance, reason, order_id) values (v.player_id, v.coins, v_coins, 'refund_undo', v.order_id);
  update public.fps_orders set status = 'DONE', updated_at = now() where order_id = v.order_id;
  return jsonb_build_object('ok', true, 'status', 'DONE', 'coins', v_coins);
end $$;

-- 토스 쪽에서 취소된 결제(상점관리자에서 취소한 것, 웹훅·대사로 알게 됨)를 주문에 맞춘다. DONE이면 남은 코인에서 그만큼 빼고
-- (모자라면 있는 만큼, fail_code = COINS_SHORT) CANCELED로 바꾼다. 이미 CANCELED면 그대로 ok
create or replace function public.fps_api_external_cancel(p_order_id text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v public.fps_orders%rowtype;
  v_have int;
  v_take int;
  v_coins int;
begin
  select * into v from public.fps_orders where order_id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v.status = 'CANCELED' then return jsonb_build_object('ok', true, 'already', true, 'status', v.status); end if;
  if v.status = 'CANCELING' then
    update public.fps_orders set status = 'CANCELED', canceled_at = now(), updated_at = now() where order_id = v.order_id;
    return jsonb_build_object('ok', true, 'status', 'CANCELED');
  end if;
  if v.status in ('READY', 'CONFIRMING') then
    update public.fps_orders set status = 'FAILED', fail_code = 'CANCELED', updated_at = now() where order_id = v.order_id;
    return jsonb_build_object('ok', true, 'status', 'FAILED');
  end if;
  if v.status <> 'DONE' then return jsonb_build_object('ok', true, 'status', v.status); end if;
  select p.coins into v_have from public.fps_players p where p.id = v.player_id for update;
  v_take := least(v_have, v.coins);
  if v_take > 0 then
    update public.fps_players set coins = coins - v_take, updated_at = now() where id = v.player_id returning coins into v_coins;
    insert into public.fps_coin_ledger (player_id, delta, balance, reason, order_id) values (v.player_id, -v_take, v_coins, 'refund', v.order_id);
  end if;
  update public.fps_orders set status = 'CANCELED', canceled_at = now(), updated_at = now(),
         fail_code = case when v_take < v.coins then 'COINS_SHORT' end
   where order_id = v.order_id;
  return jsonb_build_object('ok', true, 'status', 'CANCELED', 'taken', v_take);
end $$;

-- 코인으로 꾸미기를 산다(fps_coin_price). 물건을 owned에 바로 넣으므로 클라이언트가 다음에 저장할 때 이미 가진 물건이라 포인트를 내지 않는다.
-- 코드: TOKEN_INVALID, ITEM_INVALID, NOT_FOUND, OWNED, COINS_SHORT
create or replace function public.fps_api_buy_with_coins(p_token text, p_item text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
  v_price int := public.fps_coin_price(p_item);
  v_coins int;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if v_price is null then return jsonb_build_object('ok', false, 'error', 'ITEM_INVALID'); end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if v.owned ? p_item then return jsonb_build_object('ok', false, 'error', 'OWNED', 'owned', v.owned, 'coins', v.coins); end if;
  if v.coins < v_price then return jsonb_build_object('ok', false, 'error', 'COINS_SHORT', 'coins', v.coins, 'price', v_price); end if;
  update public.fps_players set coins = coins - v_price, owned = owned || to_jsonb(p_item), updated_at = now()
   where id = v.id returning coins into v_coins;
  insert into public.fps_coin_ledger (player_id, delta, balance, reason, item) values (v.id, -v_price, v_coins, 'spend', p_item);
  return jsonb_build_object('ok', true, 'coins', v_coins, 'spent', v_price, 'owned', v.owned || to_jsonb(p_item));
end $$;

-- 대사(Worker cron)할 주문. 한 시간 넘게 결제하지 않은 READY는 여기서 EXPIRED로 바꾼다(승인을 부르지 않았으니 돈이 움직이지 않았다).
-- 결과를 모르는 CONFIRMING·CANCELING 중 2분 넘게 그대로인 것을 돌려준다. 만든 날이 아니라 마지막으로 바뀐 때(updated_at)로 7일까지 본다:
-- 환불은 결제하고 며칠 뒤에도 시작할 수 있으므로(REFUND_DAYS), 만든 날로 자르면 늦게 시작한 환불이 CANCELING에 갇혀 코인이 묶인다
create or replace function public.fps_api_open_orders(p_limit int) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  update public.fps_orders set status = 'EXPIRED', fail_code = 'EXPIRED', updated_at = now()
   where status = 'READY' and created_at < now() - interval '1 hour';
  return jsonb_build_object('ok', true, 'orders', coalesce((
    select jsonb_agg(jsonb_build_object(
             'orderId', o.order_id, 'status', o.status, 'paymentKey', o.payment_key, 'amount', o.amount,
             'idleSec', floor(extract(epoch from now() - o.updated_at))::int) order by o.created_at)
    from (
      select * from public.fps_orders
      where status in ('CONFIRMING', 'CANCELING') and updated_at < now() - interval '2 minutes' and updated_at > now() - interval '7 days'
      order by created_at
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) o
  ), '[]'::jsonb));
end $$;

-- ───────────── 실행 권한 ─────────────
grant usage on schema public to anon, authenticated;

revoke all on function public.fps_clean_name(text) from public, anon, authenticated;
revoke all on function public.fps_name_error(text) from public, anon, authenticated;
revoke all on function public.fps_token_hash(text) from public, anon, authenticated;
revoke all on function public.fps_owned_ok(jsonb) from public, anon, authenticated;
revoke all on function public.fps_item_price(text) from public, anon, authenticated;
revoke all on function public.fps_price_table() from public, anon, authenticated;
revoke all on function public.fps_points_adjust_track() from public, anon, authenticated;
revoke all on function public.fps_client_key() from public, anon, authenticated;
revoke all on function public.fps_rate_ok(text, int, interval) from public, anon, authenticated;
revoke all on function public.fps_feedback_clean(text) from public, anon, authenticated;
revoke all on function public.fps_feedback_stamp() from public, anon, authenticated;
revoke all on function public.fps_player_id(text) from public, anon, authenticated;
revoke all on function public.fps_coin_price(text) from public, anon, authenticated;
revoke all on function public.fps_ticket_once(text) from public, anon, authenticated;

revoke all on function public.fps_check_nickname(text) from public;
revoke all on function public.fps_claim_nickname(text, text) from public;
revoke all on function public.fps_get_profile(text) from public;
revoke all on function public.fps_save_profile(text, int, jsonb, jsonb, jsonb, jsonb, int) from public;
revoke all on function public.fps_top_players(int) from public;
revoke all on function public.fps_features() from public;
revoke all on function public.fps_send_feedback(text, text, text, jsonb) from public;
revoke all on function public.fps_my_feedback(text) from public;

grant execute on function public.fps_check_nickname(text) to anon, authenticated;
grant execute on function public.fps_claim_nickname(text, text) to anon, authenticated;
grant execute on function public.fps_get_profile(text) to anon, authenticated;
grant execute on function public.fps_save_profile(text, int, jsonb, jsonb, jsonb, jsonb, int) to anon, authenticated;
grant execute on function public.fps_top_players(int) to anon, authenticated;
grant execute on function public.fps_features() to anon, authenticated;
grant execute on function public.fps_send_feedback(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.fps_my_feedback(text) to anon, authenticated;

-- 로그인 연결·테스트 결제: server/api Worker(Supabase 비밀 키 = service_role)만 부른다
revoke all on function public.fps_api_ping() from public, anon, authenticated;
revoke all on function public.fps_api_me(text, int) from public, anon, authenticated;
revoke all on function public.fps_api_identity_owner(text, text) from public, anon, authenticated;
revoke all on function public.fps_api_link(text, text, text, text) from public, anon, authenticated;
revoke all on function public.fps_api_login(text, text, text, text) from public, anon, authenticated;
revoke all on function public.fps_api_logout(text) from public, anon, authenticated;
revoke all on function public.fps_api_create_order(text, text, text, int, int, text, int) from public, anon, authenticated;
revoke all on function public.fps_api_order(text) from public, anon, authenticated;
revoke all on function public.fps_api_mark_confirming(text, text, int) from public, anon, authenticated;
revoke all on function public.fps_api_complete_order(text, text, int, text) from public, anon, authenticated;
revoke all on function public.fps_api_fail_order(text, text) from public, anon, authenticated;
revoke all on function public.fps_api_begin_cancel(text, text, int) from public, anon, authenticated;
revoke all on function public.fps_api_end_cancel(text, boolean) from public, anon, authenticated;
revoke all on function public.fps_api_external_cancel(text) from public, anon, authenticated;
revoke all on function public.fps_api_buy_with_coins(text, text) from public, anon, authenticated;
revoke all on function public.fps_api_open_orders(int) from public, anon, authenticated;

grant execute on function public.fps_api_ping() to service_role;
grant execute on function public.fps_api_me(text, int) to service_role;
grant execute on function public.fps_api_identity_owner(text, text) to service_role;
grant execute on function public.fps_api_link(text, text, text, text) to service_role;
grant execute on function public.fps_api_login(text, text, text, text) to service_role;
grant execute on function public.fps_api_logout(text) to service_role;
grant execute on function public.fps_api_create_order(text, text, text, int, int, text, int) to service_role;
grant execute on function public.fps_api_order(text) to service_role;
grant execute on function public.fps_api_mark_confirming(text, text, int) to service_role;
grant execute on function public.fps_api_complete_order(text, text, int, text) to service_role;
grant execute on function public.fps_api_fail_order(text, text) to service_role;
grant execute on function public.fps_api_begin_cancel(text, text, int) to service_role;
grant execute on function public.fps_api_end_cancel(text, boolean) to service_role;
grant execute on function public.fps_api_external_cancel(text) to service_role;
grant execute on function public.fps_api_buy_with_coins(text, text) to service_role;
grant execute on function public.fps_api_open_orders(int) to service_role;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (1, 'baseline') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0002_events.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0002. 게임 사용 기록(fps_events)과 그것을 넣는 fps_api_log_events.
--          브라우저(js/net/telemetry.js)가 server/api Worker의 POST /v1/events로 보내고, Worker만 비밀 키로 이 함수를 부른다.
--          개인 정보는 받지 않는다: 이름·이메일·IP·기기 토큰 없이, 브라우저가 만든 무작위 번호(anon_id·session_id)만 쓴다.
--          표는 RLS를 켜고 권한을 모두 없앤다(브라우저가 직접 읽거나 쓰지 못한다). 소유자는 대시보드 SQL Editor에서 읽는다.
--          여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md).

-- ───────────── 표 ─────────────

-- 한 줄 = 사건 하나. name은 정한 6가지만, props는 작은 객체(1 KB 이하)만 받는다.
create table if not exists public.fps_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  anon_id text not null check (anon_id ~ '^[a-f0-9]{32}$'),
  session_id text not null check (session_id ~ '^[a-f0-9]{32}$'),
  name text not null check (name in ('first_visit', 'session_start', 'match_start', 'match_end', 'ping', 'error')),
  mode text check (mode is null or mode ~ '^[a-z0-9_-]{1,24}$'),
  map text check (map is null or map ~ '^[a-z0-9_-]{1,32}$'),
  value numeric check (value is null or abs(value) <= 1000000000),
  props jsonb check (props is null or (jsonb_typeof(props) = 'object' and pg_column_size(props) <= 1024))
);
create index if not exists fps_events_at_idx on public.fps_events (at desc);
create index if not exists fps_events_name_idx on public.fps_events (name, at desc);
alter table public.fps_events enable row level security;
revoke all on public.fps_events from public, anon, authenticated;
revoke all on sequence public.fps_events_id_seq from public, anon, authenticated;

-- ───────────── Worker 함수 ─────────────

-- 사건 묶음(1~20개)을 넣는다. 같은 anon_id는 한 시간에 600개까지(fps_rate에 'events:<anon_id>'로 센다).
-- 모양이 틀린 사건은 버리고 나머지만 넣는다. 시각(at, 밀리초)이 지금과 하루 넘게 다르면 지금 시각으로 바꾼다.
-- 결과: { ok:true, n } 또는 { ok:false, error }. 코드: EVENTS_INVALID, RATE_LIMITED
create or replace function public.fps_api_log_events(p_anon_id text, p_session_id text, p_events jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_count int;
  v_hits int;
  v_n int;
begin
  if p_anon_id is null or p_anon_id !~ '^[a-f0-9]{32}$' or p_session_id is null or p_session_id !~ '^[a-f0-9]{32}$'
     or p_events is null or jsonb_typeof(p_events) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'EVENTS_INVALID');
  end if;
  v_count := jsonb_array_length(p_events);
  if v_count < 1 or v_count > 20 then return jsonb_build_object('ok', false, 'error', 'EVENTS_INVALID'); end if;

  insert into public.fps_rate as r (bucket, window_start, hits)
  values ('events:' || p_anon_id, now(), v_count)
  on conflict (bucket) do update
    set hits = case when r.window_start < now() - interval '1 hour' then v_count else r.hits + v_count end,
        window_start = case when r.window_start < now() - interval '1 hour' then now() else r.window_start end
  returning hits into v_hits;
  if v_hits > 600 then return jsonb_build_object('ok', false, 'error', 'RATE_LIMITED'); end if;

  insert into public.fps_events (at, anon_id, session_id, name, mode, map, value, props)
  select
    -- 숫자인지 먼저 보고 나서 바꾼다(Postgres는 and의 앞쪽을 먼저 계산한다고 약속하지 않는다)
    case when jsonb_typeof(e -> 'at') = 'number' then
      case when abs((e ->> 'at')::numeric - extract(epoch from now())::numeric * 1000) < 86400000
           then to_timestamp((e ->> 'at')::numeric / 1000) else now() end
    else now() end,
    p_anon_id, p_session_id, e ->> 'name',
    case when jsonb_typeof(e -> 'mode') = 'string' and (e ->> 'mode') ~ '^[a-z0-9_-]{1,24}$' then e ->> 'mode' end,
    case when jsonb_typeof(e -> 'map') = 'string' and (e ->> 'map') ~ '^[a-z0-9_-]{1,32}$' then e ->> 'map' end,
    case when jsonb_typeof(e -> 'value') = 'number' then
      case when abs((e ->> 'value')::numeric) <= 1000000000 then (e ->> 'value')::numeric end
    end,
    case when jsonb_typeof(e -> 'props') = 'object' and pg_column_size(e -> 'props') <= 1024 then e -> 'props' end
  from jsonb_array_elements(p_events) as e
  where jsonb_typeof(e) = 'object'
    and e ->> 'name' in ('first_visit', 'session_start', 'match_start', 'match_end', 'ping', 'error');
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'n', v_n);
end $$;

-- ───────────── 실행 권한 ─────────────
revoke all on function public.fps_api_log_events(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fps_api_log_events(text, text, jsonb) to service_role;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (2, 'events') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0003_match_results.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0003. 게임 서버가 서명한 경기 결과(fps_match_results)와 사람마다 더한 포인트 장부(fps_match_points),
--          그리고 한 번만 넣고 포인트를 더하는 fps_api_apply_match_result. 게임 서버(EC2) → API Worker POST /v1/match-result(서명 검증) → 이 함수.
--          약속은 docs/MATCH_RESULT_CONTRACT.md. 한도(32명, 한 사람 한 경기 2,000P)는 server/api/src/result-sign.js와 같다.
--          표는 RLS를 켜고 권한을 모두 없앤다(브라우저가 직접 읽거나 쓰지 못한다). 함수는 service_role만 부른다.
--          여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md).

-- ───────────── 표 ─────────────

-- 한 줄 = 경기 결과 하나. result_id = '<방 번호>:<경기 순번>'. 같은 번호는 한 줄뿐이라 두 번 더해지지 않는다.
create table if not exists public.fps_match_results (
  result_id text primary key check (result_id ~ '^[A-Za-z0-9_-]{1,64}:[0-9]{1,10}$'),
  mode text not null check (mode ~ '^[a-z0-9_-]{1,24}$'),
  map text not null check (map ~ '^[a-z0-9_-]{1,32}$'),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  server_id text not null check (server_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  players int not null check (players between 1 and 32),
  points_total int not null check (points_total between 0 and 64000),
  raw jsonb not null check (jsonb_typeof(raw) = 'object' and pg_column_size(raw) <= 32768),
  received_at timestamptz not null default now()
);
create index if not exists fps_match_results_ended_idx on public.fps_match_results (ended_at desc);
alter table public.fps_match_results enable row level security;
revoke all on public.fps_match_results from public, anon, authenticated;

-- 한 줄 = 한 경기에서 한 사람에게 더한 포인트. 회원이 지워지면 장부 줄도 지운다.
create table if not exists public.fps_match_points (
  result_id text not null references public.fps_match_results (result_id) on delete cascade,
  player_id bigint not null references public.fps_players (id) on delete cascade,
  points int not null check (points between 0 and 2000),
  before_points int not null,
  after_points int not null,
  primary key (result_id, player_id)
);
create index if not exists fps_match_points_player_idx on public.fps_match_points (player_id);
alter table public.fps_match_points enable row level security;
revoke all on public.fps_match_points from public, anon, authenticated;

-- ───────────── 운영자 조정 기록 고침 ─────────────

-- 0001의 같은 함수에서 actor 한 칸만 바꾼다: 경기 결과가 바꾼 포인트는 'match:<결과 번호>'로 남긴다(운영자 조정과 구분).
-- points_adjust는 그대로 쌓는다. 그래야 합계를 보내는 옛 탭이 저장할 때 더해 준 포인트를 되돌리지 못한다(docs/POINTS_SOP.md).
create or replace function public.fps_points_adjust_track() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if new.points is distinct from old.points and coalesce(current_setting('fps.saving', true), '') <> 'on' then
    new.points_adjust := old.points_adjust + (new.points - old.points);
    insert into public.fps_points_log (player_id, before_points, after_points, actor)
    values (old.id, old.points, new.points, coalesce(nullif(current_setting('fps.match_result', true), ''), current_user));
  end if;
  return new;
end $$;

-- ───────────── Worker 함수 ─────────────

-- 서명을 검증한 경기 결과 하나를 넣는다(Worker가 검증하지만 여기서도 모양과 한도를 다시 본다).
-- 같은 result_id가 이미 있으면 아무것도 바꾸지 않는다: signedAt만 다르면 { ok:true, duplicate:true }, 내용이 다르면 RESULT_CONFLICT.
-- 처음이면 한 트랜잭션에서 결과 줄 → 사람마다 포인트 더하기(1,000만 넘지 않게) → 장부 줄. tokenHash로 회원을 못 찾으면 그 사람만 건너뛴다.
-- 결과: { ok:true, duplicate:false, applied, skipped, points } 또는 { ok:true, duplicate:true } 또는 { ok:false, error }.
-- 코드: RESULT_INVALID, RESULT_CONFLICT
create or replace function public.fps_api_apply_match_result(p_result jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_id text;
  v_players jsonb;
  v_count int;
  v_old jsonb;
  v_p jsonb;
  v_pid bigint;
  v_pts int;
  v_before int;
  v_after int;
  v_applied int := 0;
  v_skipped int := 0;
  v_total int := 0;
begin
  -- 모양: 객체, 칸 이름, 번호, 사람 수
  if p_result is null or jsonb_typeof(p_result) <> 'object' or pg_column_size(p_result) > 32768 then
    return jsonb_build_object('ok', false, 'error', 'RESULT_INVALID');
  end if;
  if (select array_agg(k order by k collate "C") from jsonb_object_keys(p_result) as k)
     is distinct from array['endedAt', 'map', 'matchSeq', 'mode', 'players', 'protocol', 'resultId', 'roomId', 'serverId', 'signedAt', 'startedAt'] then
    return jsonb_build_object('ok', false, 'error', 'RESULT_INVALID');
  end if;
  v_id := case when jsonb_typeof(p_result -> 'resultId') = 'string' then p_result ->> 'resultId' end;
  v_players := p_result -> 'players';
  if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,64}:[0-9]{1,10}$'
     or p_result -> 'protocol' is distinct from '1'::jsonb
     or jsonb_typeof(p_result -> 'mode') is distinct from 'string' or (p_result ->> 'mode') !~ '^[a-z0-9_-]{1,24}$'
     or jsonb_typeof(p_result -> 'map') is distinct from 'string' or (p_result ->> 'map') !~ '^[a-z0-9_-]{1,32}$'
     or jsonb_typeof(p_result -> 'serverId') is distinct from 'string' or (p_result ->> 'serverId') !~ '^[A-Za-z0-9_.:-]{1,64}$'
     or jsonb_typeof(p_result -> 'startedAt') is distinct from 'number' or (p_result ->> 'startedAt') !~ '^[0-9]{13,14}$'
     or jsonb_typeof(p_result -> 'endedAt') is distinct from 'number' or (p_result ->> 'endedAt') !~ '^[0-9]{13,14}$'
     or jsonb_typeof(v_players) is distinct from 'array' then
    return jsonb_build_object('ok', false, 'error', 'RESULT_INVALID');
  end if;
  v_count := jsonb_array_length(v_players);
  if v_count < 1 or v_count > 32 then return jsonb_build_object('ok', false, 'error', 'RESULT_INVALID'); end if;

  -- 사람마다: 해시 모양, 포인트는 0~2000 정수. 해시가 겹치면 거절
  if exists (
    select 1 from jsonb_array_elements(v_players) as e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'tokenHash') is distinct from 'string' or (e ->> 'tokenHash') !~ '^[0-9a-f]{64}$'
       or jsonb_typeof(e -> 'points') is distinct from 'number' or (e ->> 'points') !~ '^[0-9]{1,4}$'
  ) then
    return jsonb_build_object('ok', false, 'error', 'RESULT_INVALID');
  end if;
  if exists (select 1 from jsonb_array_elements(v_players) as e where (e ->> 'points')::int > 2000)
     or (select count(distinct e ->> 'tokenHash') from jsonb_array_elements(v_players) as e) <> v_count then
    return jsonb_build_object('ok', false, 'error', 'RESULT_INVALID');
  end if;

  -- 한 번만: 같은 번호가 동시에 오면 뒤의 것은 앞의 트랜잭션이 끝날 때까지 기다렸다가 여기서 걸린다
  insert into public.fps_match_results (result_id, mode, map, started_at, ended_at, server_id, players, points_total, raw)
  values (v_id, p_result ->> 'mode', p_result ->> 'map',
          to_timestamp((p_result ->> 'startedAt')::numeric / 1000), to_timestamp((p_result ->> 'endedAt')::numeric / 1000),
          p_result ->> 'serverId', v_count,
          (select coalesce(sum((e ->> 'points')::int), 0) from jsonb_array_elements(v_players) as e), p_result)
  on conflict (result_id) do nothing;
  if not found then
    select r.raw into v_old from public.fps_match_results r where r.result_id = v_id;
    if (v_old - 'signedAt') = (p_result - 'signedAt') then
      return jsonb_build_object('ok', true, 'duplicate', true);
    end if;
    return jsonb_build_object('ok', false, 'error', 'RESULT_CONFLICT');
  end if;

  perform set_config('fps.match_result', 'match:' || v_id, true);   -- fps_points_adjust_track가 actor로 적는다
  for v_p in select e from jsonb_array_elements(v_players) as e loop
    v_pts := (v_p ->> 'points')::int;
    v_pid := public.fps_player_id(v_p ->> 'tokenHash');
    if v_pid is null then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    -- 기기 토큰 둘이 같은 회원이면 한 번만 더한다
    if exists (select 1 from public.fps_match_points m where m.result_id = v_id and m.player_id = v_pid) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    select p.points into v_before from public.fps_players p where p.id = v_pid for update;
    v_after := least(v_before::bigint + v_pts, 10000000)::int;
    if v_after <> v_before then
      update public.fps_players set points = v_after, updated_at = now() where id = v_pid;
    end if;
    insert into public.fps_match_points (result_id, player_id, points, before_points, after_points)
    values (v_id, v_pid, v_after - v_before, v_before, v_after);
    v_applied := v_applied + 1;
    v_total := v_total + (v_after - v_before);
  end loop;
  perform set_config('fps.match_result', '', true);
  return jsonb_build_object('ok', true, 'duplicate', false, 'applied', v_applied, 'skipped', v_skipped, 'points', v_total);
end $$;

-- ───────────── 실행 권한 ─────────────
revoke all on function public.fps_points_adjust_track() from public, anon, authenticated;
revoke all on function public.fps_api_apply_match_result(jsonb) from public, anon, authenticated;
grant execute on function public.fps_api_apply_match_result(jsonb) to service_role;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (3, 'match_results') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0004_characters.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0004. 캐릭터 7종(av_medic ~ av_baekho)과 이모트 4종(heartPop·sitDown·airGuitar·shuffle)을 가격표에 더하고,
--          코인으로만 사는 물건(fps_coin_only: av_nova·av_baekho)을 포인트로는 살 수 없게 한다.
--          고친 함수: fps_price_table(값 추가), fps_coin_price(이모트 목록에 4종 추가), fps_save_profile(코인 전용 물건을 모르는 물건처럼 버림).
--          새 함수: fps_coin_only. 표·데이터는 건드리지 않는다. 가진 물건·포인트·코인은 그대로다.
--          이 파일을 실행하기 전에는 fps_features의 prices에 새 id가 없어 상점이 '준비 중'으로 닫아 둔다(account.canSell). 그동안 사려 해도 포인트·코인이 줄지 않는다.
--          가진 물건 목록(fps_owned_ok)의 상한 64: 지금 상점 물건(js/account/economy.js ITEM_IDS)은 60개라 4개가 남는다. 물건을 더 넣어 64를 넘기 전에 그 숫자부터 올린다.
--          여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md, 여는 절차는 docs/CHARACTER_SOP.md).

-- ───────────── 가격표 ─────────────

-- 상점 물건 id → 포인트 가격. js/account/economy.js priceTable()과 같아야 한다(tests/account.test.mjs가 대조한다).
-- av_nova·av_baekho는 코인 전용이다(fps_coin_only). 표에는 값이 있지만 그 값은 코인 가격(÷10)과 장착 검사에만 쓰고, 포인트로는 팔지 않는다.
create or replace function public.fps_price_table() returns jsonb
language sql immutable set search_path = public, extensions as $$
  select '{
    "ar_std": 0, "ar_rapid": 800, "ar_line": 1200, "ar_burst": 1000, "dm_mark": 1500,
    "sm_vx3": 600, "sg_bx12": 700,
    "sg_pump": 900, "sg_double": 1000, "sg_auto": 1500,
    "sm_uzi_dual": 1100, "mg_minigun": 2800,
    "sr_bolt": 0, "sr_twin": 1500, "sr_swift": 1000, "sr_heavy": 2500,
    "pt_std": 0, "pt_magnum": 500, "sg_shorty": 400,
    "pn_air": 900, "sk_stake": 1000, "th_axe": 800,
    "ml_knife": 0, "ml_tanto": 500, "ml_gurkha": 800, "ml_katana": 1200,
    "ml_case": 700, "ml_saw": 1300,
    "gr_frag": 0, "gr_smoke": 300, "gr_flash": 400,
    "takeL": 0, "veggie": 0, "sideToSide": 0, "crissCross": 0, "tango": 0,
    "salute": 0, "wave": 0, "cheer": 0, "creamCheese": 0,
    "fromYou": 600, "selfie": 400,
    "heartPop": 500, "sitDown": 700, "airGuitar": 900, "shuffle": 1200,
    "av_trooper": 0, "av_scout": 300, "av_sapper": 600, "av_signal": 800,
    "av_ranger": 1000, "av_night": 1400, "av_heavy": 2000,
    "av_medic": 2400, "av_marksman": 2800, "av_pilot": 3200,
    "av_specter": 4000, "av_mech": 4500,
    "av_nova": 4900, "av_baekho": 5900
  }'::jsonb
$$;

-- ───────────── 코인 전용 물건 ─────────────

-- 코인으로만 사는 물건인가. js/core/avatar-defs.js의 coinOnly와 같아야 한다(tests/account.test.mjs·tests/api-sql.test.mjs가 대조한다).
-- fps_save_profile(포인트로 사는 길)은 이 물건을 모르는 물건처럼 버리고, fps_api_buy_with_coins(코인으로 사는 길)만 owned에 넣는다.
create or replace function public.fps_coin_only(p_id text) returns boolean
language sql immutable set search_path = public, extensions as $$
  select coalesce(p_id in ('av_nova', 'av_baekho'), false)
$$;

-- 코인 가격 = 포인트 가격 ÷ 10(올림). 캐릭터(av_)와 이모트만 판다(무기는 코인으로 팔지 않는다: 돈으로 강해지지 않게).
-- 이모트 목록은 js/core/consts.js EMOTE_IDS와 순서까지 같다(tests/api-sql.test.mjs).
create or replace function public.fps_coin_price(p_id text) returns int
language sql immutable set search_path = public, extensions as $$
  select case
    when left(p_id, 3) = 'av_'
      or p_id in ('takeL', 'veggie', 'sideToSide', 'crissCross', 'tango', 'salute', 'wave', 'cheer', 'creamCheese', 'fromYou', 'selfie',
                  'heartPop', 'sitDown', 'airGuitar', 'shuffle')
      then nullif(ceil(coalesce(public.fps_item_price(p_id), 0) / 10.0)::int, 0)
  end
$$;

-- ───────────── 프로필 저장 ─────────────

-- 0001의 fps_save_profile과 같고 한 줄만 다르다: 새로 가진 물건을 값 매기는 고리에서 코인 전용 물건(fps_coin_only)도 모르는 id처럼 버린다.
-- 코인 구매(fps_api_buy_with_coins)가 owned에 넣은 것은 이미 가진 물건이라 이 고리를 지나지 않는다. 장착 검사도 그대로라 코인으로 산 캐릭터는 장착이 유지된다.
create or replace function public.fps_save_profile(
  p_token text, p_points int, p_owned jsonb, p_loadout jsonb, p_stats jsonb, p_secrets jsonb, p_delta int default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
  v_secs double precision;
  v_earn_bucket double precision;
  v_kill_bucket double precision;
  v_win_bucket double precision;
  v_day int;
  v_item text;
  v_price int;
  v_new jsonb := '[]'::jsonb;
  v_spent int := 0;
  v_allow int;
  v_want bigint;
  v_earn int;
  v_points bigint;
  v_stats jsonb := '{}'::jsonb;
  v_key text;
  v_val numeric;
  v_old numeric;
  v_room numeric;
  v_clamped boolean := false;
  v_loadout jsonb := p_loadout;
  v_avatar text;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  if not public.fps_owned_ok(p_owned)
     or jsonb_typeof(p_loadout) is distinct from 'object'
     or jsonb_typeof(p_stats) is distinct from 'object'
     or jsonb_typeof(p_secrets) is distinct from 'object' then
    return jsonb_build_object('ok', false, 'error', 'PROFILE_INVALID');
  end if;
  if octet_length(p_loadout::text) > 512
     or octet_length(p_stats::text) > 2048
     or octet_length(p_secrets::text) > 32768 then
    return jsonb_build_object('ok', false, 'error', 'PROFILE_TOO_LARGE');
  end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;

  -- 통 채우기: 마지막으로 채운 뒤 지난 시간만큼
  v_secs := greatest(0, extract(epoch from (now() - v.bucket_at)));
  v_earn_bucket := least(5000, v.earn_bucket + v_secs * 5);
  v_kill_bucket := least(300, v.kill_bucket + v_secs);
  v_win_bucket := least(10, v.win_bucket + v_secs / 30);
  v_day := case when v.day_key = current_date then v.day_gain else 0 end;

  -- 새로 산 무기
  for v_item in select distinct e.item #>> '{}' from jsonb_array_elements(p_owned) as e(item) loop
    if v.owned ? v_item then continue; end if;
    v_price := public.fps_item_price(v_item);
    if v_price is null or public.fps_coin_only(v_item) then v_clamped := true; continue; end if;
    v_new := v_new || to_jsonb(v_item);
    v_spent := v_spent + v_price;
  end loop;

  -- 포인트: 클라이언트가 주장하는 순수익 = 변화량 + 산 값(변화량에 산 값이 빠져 있으므로 되돌려 순수익만 본다)
  --   옛 클라이언트(p_delta 없음): 보낸 포인트 - 클라이언트가 아는 포인트 + 산 값.
  --   클라이언트가 아는 포인트는 저장된 포인트에서 아직 알리지 않은 운영자 조정(points_adjust)을 뺀 값이다
  v_allow := greatest(0, least(floor(v_earn_bucket), 50000 - v_day))::int;
  if p_delta is not null then
    v_want := p_delta::bigint + v_spent;
  else
    v_want := coalesce(p_points, v.points - v.points_adjust)::bigint - (v.points - v.points_adjust) + v_spent;
  end if;
  v_earn := least(v_want, v_allow)::int;
  if v_want > v_allow then v_clamped := true; end if;
  v_points := v.points::bigint + v_earn - v_spent;
  if v_points < 0 then
    v_new := '[]'::jsonb;
    v_spent := 0;
    v_clamped := true;
    v_points := v.points::bigint + v_earn;
  end if;
  v_points := least(greatest(v_points, 0), 10000000);

  -- 장착한 캐릭터. 칸이 없는 옛 클라이언트의 장비는 그대로 둔다
  if v_loadout ? 'avatar' then
    v_avatar := case when jsonb_typeof(v_loadout -> 'avatar') = 'string' then v_loadout ->> 'avatar' end;
    if v_avatar is null or left(v_avatar, 3) <> 'av_' or public.fps_item_price(v_avatar) is null
       or (public.fps_item_price(v_avatar) > 0 and not ((v.owned || v_new) ? v_avatar)) then
      v_loadout := v_loadout || jsonb_build_object('avatar', 'av_trooper');
      v_clamped := true;
    end if;
  end if;

  -- 전적
  for v_key, v_val in
    select s.key, trunc((s.value #>> '{}')::numeric) from jsonb_each(p_stats) as s where jsonb_typeof(s.value) = 'number'
  loop
    v_val := least(greatest(v_val, 0), 1000000000);
    v_old := case when jsonb_typeof(v.stats -> v_key) = 'number' then (v.stats ->> v_key)::numeric else 0 end;
    v_room := case v_key when 'kills' then floor(v_kill_bucket) when 'wins' then floor(v_win_bucket) else 1000 end;
    if v_val - v_old > v_room then
      v_val := v_old + v_room;
      v_clamped := true;
    end if;
    if v_key = 'kills' and v_val > v_old then v_kill_bucket := v_kill_bucket - (v_val - v_old); end if;
    if v_key = 'wins' and v_val > v_old then v_win_bucket := v_win_bucket - (v_val - v_old); end if;
    v_stats := v_stats || jsonb_build_object(v_key, v_val);
  end loop;

  perform set_config('fps.saving', 'on', true);   -- 이 저장은 운영자 조정이 아니다(fps_points_adjust_track)
  update public.fps_players
     set points = v_points,
         points_adjust = 0,
         owned = v.owned || v_new,
         loadout = v_loadout,
         stats = v_stats,
         secrets = p_secrets,
         earn_bucket = v_earn_bucket - greatest(v_earn, 0),
         kill_bucket = v_kill_bucket,
         win_bucket = v_win_bucket,
         bucket_at = now(),
         day_key = current_date,
         day_gain = v_day + greatest(v_earn, 0),
         updated_at = now()
   where id = v.id;
  perform set_config('fps.saving', '', true);
  return jsonb_build_object('ok', true, 'clamped', v_clamped,
    'profile', jsonb_build_object('points', v_points, 'owned', v.owned || v_new, 'stats', v_stats));
end $$;

-- ───────────── 실행 권한 ─────────────
-- fps_coin_only는 서버 안에서만 쓴다(브라우저가 부를 수 없다). 나머지 세 함수는 create or replace라 0001의 권한이 그대로 남는다.
revoke all on function public.fps_coin_only(text) from public, anon, authenticated;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (4, 'characters') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0005_admin_console.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0005. 운영 콘솔(admin/, docs/ADMIN_CONSOLE_SOP.md)의 서버 쪽. 관리자 표(fps_admins), 관리자 확인(fps_is_admin),
--          관리 기록(fps_admin_audit, 넣기만 되고 고치거나 지울 수 없다), 콘솔이 부르는 fps_admin_* 함수(SECURITY DEFINER).
--          모든 fps_admin_* 함수는 먼저 "관리자 표에 있고, 인증 앱 코드까지 넣어 로그인한(aal2) 계정인가"를 확인하고 아니면 42501(권한 없음)로 멈춘다.
--          표는 RLS를 켜고 권한을 모두 없앤다(정책 없음). 브라우저는 표를 직접 읽거나 쓰지 못하고 아래 함수로만 본다. 이 저장소의 다른 표와 같은 방식이다.
--          함수는 Supabase Auth로 로그인한 사람(authenticated)만 부를 수 있다. 플레이어(anon)의 권한은 늘리지 않는다.
--          0004번은 다른 브랜치(대원 꾸미기)가 쓰고 있어 비워 두었다(tools/check-migrations.mjs의 RESERVED). 0004와 서로 기대지 않아 어느 쪽을 먼저 실행해도 된다.
--          여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md).

-- ───────────── 관리자 표 ─────────────

-- 한 줄 = 운영 콘솔에 들어갈 수 있는 Supabase Auth 계정 하나. 소유자가 SQL Editor에서 직접 넣는다(이 파일에 uid를 적지 않는다).
-- 계정을 지우면(Authentication → Users) 이 줄도 같이 지워진다.
create table if not exists public.fps_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text check (note is null or char_length(note) <= 80),
  created_at timestamptz not null default now()
);
alter table public.fps_admins enable row level security;
revoke all on public.fps_admins from public, anon, authenticated;

-- ───────────── 관리 기록 ─────────────

-- 한 줄 = 관리자가 한 일 하나(로그인, 공지 보내기·내리기, 건의 답·상태, 회원 보기). 넣기만 하고 고치거나 지우지 않는다.
-- actor는 auth.users를 참조하지 않는다(계정을 지워도 기록은 남는다). 이메일은 그때의 값을 그대로 적는다.
create table if not exists public.fps_admin_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid not null,
  actor_email text check (actor_email is null or char_length(actor_email) <= 320),
  action text not null check (action in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view')),
  target text check (target is null or char_length(target) <= 120),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 4096)
);
create index if not exists fps_admin_audit_at_idx on public.fps_admin_audit (at desc, id desc);
create index if not exists fps_admin_audit_action_idx on public.fps_admin_audit (action, at desc);
alter table public.fps_admin_audit enable row level security;
revoke all on public.fps_admin_audit from public, anon, authenticated;
revoke all on sequence public.fps_admin_audit_id_seq from public, anon, authenticated;

-- 기록은 고치거나 지울 수 없다. 함수의 실수나 SQL Editor의 손 실수로도 바뀌지 않게 트리거가 막는다
create or replace function public.fps_admin_audit_lock() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  raise exception 'fps_admin_audit is append-only' using errcode = '42501';
end $$;
create or replace trigger fps_admin_audit_lock before update or delete on public.fps_admin_audit
  for each row execute function public.fps_admin_audit_lock();
revoke all on function public.fps_admin_audit_lock() from public, anon, authenticated;

-- ───────────── 관리자 확인 ─────────────

-- 지금 요청한 토큰이 관리자인가: 관리자 표에 있고 인증 앱 코드까지 넣은 로그인(aal2)이어야 참이다. 결과는 참·거짓 하나뿐이다.
create or replace function public.fps_is_admin() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    and exists (select 1 from public.fps_admins a where a.user_id = auth.uid())
$$;
revoke all on function public.fps_is_admin() from public, anon, authenticated;
grant execute on function public.fps_is_admin() to authenticated;

-- 함수 안에서만 쓴다: 관리자가 아니면 42501(PostgREST는 403)로 멈추고, 맞으면 uid를 돌려준다
create or replace function public.fps_admin_guard() returns uuid
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public.fps_is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return auth.uid();
end $$;
revoke all on function public.fps_admin_guard() from public, anon, authenticated;

-- 함수 안에서만 쓴다: 기록 한 줄을 넣는다
create or replace function public.fps_admin_log(p_actor uuid, p_action text, p_target text, p_detail jsonb)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id bigint;
begin
  insert into public.fps_admin_audit (actor, actor_email, action, target, detail)
  values (p_actor, nullif(left(coalesce(auth.jwt() ->> 'email', ''), 320), ''), p_action, left(p_target, 120), coalesce(p_detail, '{}'::jsonb))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.fps_admin_log(uuid, text, text, jsonb) from public, anon, authenticated;

-- 콘솔과 API Worker가 남기는 기록. 콘솔은 로그인·로그아웃을, Worker(POST /admin/notice)는 공지를 서명하기 전에 공지 내용을 남긴다.
-- Worker는 관리자의 토큰 그대로 이 함수를 부른다. 그래서 이 함수가 통과해야 서명한다(관리자 확인과 기록이 한 번에 된다).
-- 결과: { ok:true, id, at } | { ok:false, error:'INVALID' }. 관리자가 아니면 42501
create or replace function public.fps_admin_audit_add(p_action text, p_target text default null, p_detail jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_id bigint;
  v_at timestamptz;
begin
  if p_action is null or p_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if p_target is not null and char_length(p_target) > 120 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if p_detail is null or jsonb_typeof(p_detail) <> 'object' or pg_column_size(p_detail) > 2048 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  v_id := public.fps_admin_log(v_uid, p_action, p_target, p_detail);
  select a.at into v_at from public.fps_admin_audit a where a.id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'at', v_at);
end $$;
revoke all on function public.fps_admin_audit_add(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_add(text, text, jsonb) to authenticated;

-- 로그인한 관리자 정보. 결과: { ok, userId, email, note, since }
create or replace function public.fps_admin_whoami() returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v public.fps_admins%rowtype;
begin
  select * into v from public.fps_admins where user_id = v_uid;
  return jsonb_build_object('ok', true, 'userId', v_uid, 'email', auth.jwt() ->> 'email', 'note', v.note, 'since', v.created_at);
end $$;
revoke all on function public.fps_admin_whoami() from public, anon, authenticated;
grant execute on function public.fps_admin_whoami() to authenticated;

-- ───────────── 개요 ─────────────

-- 첫 화면의 숫자들. 날짜는 한국 시간으로 나눈다. 결과:
--   { ok, now, players:{ total, new24h, new7d }, feedback:{ open, hold, total }, orders:{ done7d, amount7d, open },
--     coins:{ purchased7d, spent7d }, lastNotice:{ at, text, by } | null, signups:[{ day:'YYYY-MM-DD', n }] (14일),
--     activity:[{ type:'player'|'feedback'|'order'|'admin', at, ... }] (최근 15개) }
create or replace function public.fps_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
begin
  return jsonb_build_object(
    'ok', true,
    'now', now(),
    'players', (select jsonb_build_object(
        'total', count(*),
        'new24h', count(*) filter (where p.created_at >= now() - interval '24 hours'),
        'new7d', count(*) filter (where p.created_at >= now() - interval '7 days'))
      from public.fps_players p),
    'feedback', (select jsonb_build_object(
        'open', count(*) filter (where f.status = 'new'),
        'hold', count(*) filter (where f.status = 'hold'),
        'total', count(*))
      from public.fps_feedback f),
    'orders', (select jsonb_build_object(
        'done7d', count(*) filter (where o.status = 'DONE' and o.done_at >= now() - interval '7 days'),
        'amount7d', coalesce(sum(o.amount) filter (where o.status = 'DONE' and o.done_at >= now() - interval '7 days'), 0),
        'open', count(*) filter (where o.status in ('READY', 'CONFIRMING', 'CANCELING')))
      from public.fps_orders o),
    'coins', (select jsonb_build_object(
        'purchased7d', coalesce(sum(c.delta) filter (where c.reason = 'purchase'), 0),
        'spent7d', coalesce(-sum(c.delta) filter (where c.reason = 'spend'), 0))
      from public.fps_coin_ledger c where c.created_at >= now() - interval '7 days'),
    'lastNotice', (select jsonb_build_object('at', a.at, 'text', a.detail ->> 'text', 'by', a.actor_email)
      from public.fps_admin_audit a where a.action = 'notice.send' order by a.at desc, a.id desc limit 1),
    'signups', (select coalesce(jsonb_agg(jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'), 'n', coalesce(c.n, 0)) order by d.day), '[]'::jsonb)
      from (select (v_today - g)::date as day from generate_series(0, 13) g) d
      left join (
        select (p.created_at at time zone 'Asia/Seoul')::date as day, count(*) as n
        from public.fps_players p where p.created_at >= now() - interval '15 days' group by 1
      ) c on c.day = d.day),
    'activity', (select coalesce(jsonb_agg(u.j order by u.at desc), '[]'::jsonb) from (
      select s.at, s.j from (
        (select p.created_at as at, jsonb_build_object('type', 'player', 'at', p.created_at, 'id', p.id, 'name', p.name) as j
          from public.fps_players p order by p.created_at desc limit 6)
        union all
        (select f.created_at, jsonb_build_object('type', 'feedback', 'at', f.created_at, 'id', f.id, 'name', f.name, 'kind', f.kind)
          from public.fps_feedback f order by f.created_at desc limit 6)
        union all
        (select coalesce(o.done_at, o.updated_at), jsonb_build_object('type', 'order', 'at', coalesce(o.done_at, o.updated_at), 'status', o.status, 'amount', o.amount, 'coins', o.coins)
          from public.fps_orders o where o.status in ('DONE', 'CANCELED') order by coalesce(o.done_at, o.updated_at) desc limit 6)
        union all
        (select a.at, jsonb_build_object('type', 'admin', 'at', a.at, 'action', a.action, 'by', a.actor_email, 'target', a.target)
          from public.fps_admin_audit a order by a.at desc, a.id desc limit 6)
      ) s order by s.at desc limit 15
    ) u)
  );
end $$;
revoke all on function public.fps_admin_overview() from public, anon, authenticated;
grant execute on function public.fps_admin_overview() to authenticated;

-- ───────────── 건의 받은편지함 ─────────────

-- 함수 안에서만 쓴다: 건의 한 줄 → 화면에 보낼 모양
create or replace function public.fps_admin_feedback_json(f public.fps_feedback) returns jsonb
language sql stable set search_path = public, extensions as $$
  select jsonb_build_object('id', f.id, 'playerId', f.player_id, 'name', f.name, 'kind', f.kind, 'body', f.body, 'info', f.info,
    'status', f.status, 'reply', f.reply, 'repliedAt', f.replied_at, 'createdAt', f.created_at)
$$;
revoke all on function public.fps_admin_feedback_json(public.fps_feedback) from public, anon, authenticated;

-- 목록. p_status·p_kind는 null이면 거르지 않는다. p_query는 본문·이름에 든 글자(대소문자 무시). 새 글이 위.
-- 결과: { ok, items:[…], total, counts:{ new, read, done, hold } } | { ok:false, error:'INVALID' }
create or replace function public.fps_admin_feedback_list(p_status text default null, p_kind text default null, p_query text default null,
  p_offset int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_kind text := nullif(btrim(coalesce(p_kind, '')), '');
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_like text;
  v_offset int := greatest(0, least(coalesce(p_offset, 0), 100000));
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if v_status is not null and v_status not in ('new', 'read', 'done', 'hold') then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if v_kind is not null and v_kind not in ('bug', 'idea', 'balance', 'other') then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if v_query is not null and char_length(v_query) > 40 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  -- like의 특수 글자(\ % _)를 글자 그대로 찾게 바꾼다
  v_like := case when v_query is null then null
    else '%' || replace(replace(replace(v_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' end;
  return jsonb_build_object(
    'ok', true,
    'items', (select coalesce(jsonb_agg(public.fps_admin_feedback_json(x.r) order by x.created_at desc, x.id desc), '[]'::jsonb) from (
      select f as r, f.created_at, f.id from public.fps_feedback f
      where (v_status is null or f.status = v_status) and (v_kind is null or f.kind = v_kind)
        and (v_like is null or f.body ilike v_like or f.name ilike v_like)
      order by f.created_at desc, f.id desc offset v_offset limit v_limit) x),
    'total', (select count(*) from public.fps_feedback f
      where (v_status is null or f.status = v_status) and (v_kind is null or f.kind = v_kind)
        and (v_like is null or f.body ilike v_like or f.name ilike v_like)),
    'counts', (select jsonb_build_object(
        'new', count(*) filter (where f.status = 'new'), 'read', count(*) filter (where f.status = 'read'),
        'done', count(*) filter (where f.status = 'done'), 'hold', count(*) filter (where f.status = 'hold'))
      from public.fps_feedback f)
  );
end $$;
revoke all on function public.fps_admin_feedback_list(text, text, text, int, int) from public, anon, authenticated;
grant execute on function public.fps_admin_feedback_list(text, text, text, int, int) to authenticated;

-- 답 저장. 빈 글이면 답을 지운다. 정리 규칙은 플레이어 본문과 같다(fps_feedback_clean). 답한 시각·상태(new → read)는 트리거 fps_feedback_stamp가 맡는다.
-- 결과: { ok, item } | { ok:false, error:'INVALID'|'REPLY_TOO_LONG'|'NOT_FOUND' }
create or replace function public.fps_admin_feedback_reply(p_id bigint, p_reply text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_reply text;
  v public.fps_feedback%rowtype;
begin
  if p_id is null or p_id <= 0 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if p_reply is not null and octet_length(p_reply) > 8000 then return jsonb_build_object('ok', false, 'error', 'REPLY_TOO_LONG'); end if;
  v_reply := nullif(public.fps_feedback_clean(coalesce(p_reply, '')), '');
  if v_reply is not null and char_length(v_reply) > 500 then return jsonb_build_object('ok', false, 'error', 'REPLY_TOO_LONG'); end if;
  update public.fps_feedback set reply = v_reply where id = p_id returning * into v;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  perform public.fps_admin_log(v_uid, 'feedback.reply', 'feedback:' || p_id,
    jsonb_build_object('length', coalesce(char_length(v_reply), 0), 'cleared', v_reply is null));
  return jsonb_build_object('ok', true, 'item', public.fps_admin_feedback_json(v));
end $$;
revoke all on function public.fps_admin_feedback_reply(bigint, text) from public, anon, authenticated;
grant execute on function public.fps_admin_feedback_reply(bigint, text) to authenticated;

-- 상태 바꾸기(확인함 read · 반영 done · 보류 hold). 결과: { ok, item } | { ok:false, error:'INVALID'|'NOT_FOUND' }
create or replace function public.fps_admin_feedback_status(p_id bigint, p_status text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_before text;
  v public.fps_feedback%rowtype;
begin
  if p_id is null or p_id <= 0 or p_status is null or p_status not in ('read', 'done', 'hold') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select status into v_before from public.fps_feedback where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  update public.fps_feedback set status = p_status where id = p_id returning * into v;
  perform public.fps_admin_log(v_uid, 'feedback.status', 'feedback:' || p_id, jsonb_build_object('from', v_before, 'to', p_status));
  return jsonb_build_object('ok', true, 'item', public.fps_admin_feedback_json(v));
end $$;
revoke all on function public.fps_admin_feedback_status(bigint, text) from public, anon, authenticated;
grant execute on function public.fps_admin_feedback_status(bigint, text) to authenticated;

-- ───────────── 회원 (읽기만) ─────────────

-- 닉네임으로 찾기. 빈 글이면 최근 가입한 순서. '#123'이나 숫자만 넣으면 회원 번호로도 찾는다. 기기 토큰·비밀 칸은 내보내지 않는다.
-- 결과: { ok, items:[{ id, name, points, coins, createdAt, updatedAt, providers }] } | { ok:false, error:'INVALID' }
create or replace function public.fps_admin_players_search(p_query text default null, p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_query text := lower(nullif(btrim(coalesce(p_query, '')), ''));
  v_like text;
  v_id bigint;
  v_limit int := greatest(1, least(coalesce(p_limit, 20), 50));
begin
  if v_query is not null and char_length(v_query) > 24 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if v_query ~ '^#?[0-9]{1,15}$' then v_id := ltrim(v_query, '#')::bigint; end if;
  v_like := case when v_query is null then null
    else '%' || replace(replace(replace(v_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' end;
  return jsonb_build_object('ok', true, 'items', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'points', p.points, 'coins', p.coins, 'createdAt', p.created_at, 'updatedAt', p.updated_at,
      'providers', (select coalesce(jsonb_agg(i.provider order by i.provider), '[]'::jsonb) from public.fps_identities i where i.player_id = p.id)
    ) order by x.rank, p.created_at desc), '[]'::jsonb)
    from (
      select q.id, case when v_id is not null and q.id = v_id then 0 when v_query is not null and q.name_key = v_query then 1
        when v_query is not null and left(q.name_key, char_length(v_query)) = v_query then 2 else 3 end as rank
      from public.fps_players q
      where v_query is null or q.name_key like v_like or (v_id is not null and q.id = v_id)
      order by rank, q.created_at desc limit v_limit
    ) x join public.fps_players p on p.id = x.id));
end $$;
revoke all on function public.fps_admin_players_search(text, int) from public, anon, authenticated;
grant execute on function public.fps_admin_players_search(text, int) to authenticated;

-- 회원 한 명 자세히(읽기만). 보는 일 자체를 기록에 남긴다(player.view).
-- 결과: { ok, player:{ id, name, points, coins, owned, loadout, stats, feedbackBlocked, createdAt, updatedAt, providers },
--         pointsLog:[{ at, type:'adjust'|'match', before, after, delta, actor?, mode?, map? }] (최근 20),
--         orders:[{ at, product, coins, amount, status }] (최근 10), coinLedger:[{ at, delta, balance, reason, item }] (최근 10) }
--       | { ok:false, error:'INVALID'|'NOT_FOUND' }
create or replace function public.fps_admin_player_detail(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v public.fps_players%rowtype;
begin
  if p_id is null or p_id <= 0 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  select * into v from public.fps_players where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  perform public.fps_admin_log(v_uid, 'player.view', 'player:' || p_id, jsonb_build_object('name', v.name));
  return jsonb_build_object(
    'ok', true,
    'player', jsonb_build_object('id', v.id, 'name', v.name, 'points', v.points, 'coins', v.coins, 'owned', v.owned, 'loadout', v.loadout,
      'stats', v.stats, 'feedbackBlocked', v.feedback_blocked, 'createdAt', v.created_at, 'updatedAt', v.updated_at,
      'providers', (select coalesce(jsonb_agg(i.provider order by i.provider), '[]'::jsonb) from public.fps_identities i where i.player_id = v.id)),
    'pointsLog', (select coalesce(jsonb_agg(u.j order by u.at desc), '[]'::jsonb) from (
      select s.at, s.j from (
        (select l.created_at as at, jsonb_build_object('at', l.created_at, 'type', 'adjust', 'before', l.before_points, 'after', l.after_points,
            'delta', l.after_points - l.before_points, 'actor', l.actor) as j
          from public.fps_points_log l where l.player_id = v.id order by l.created_at desc limit 20)
        union all
        (select r.ended_at, jsonb_build_object('at', r.ended_at, 'type', 'match', 'before', m.before_points, 'after', m.after_points,
            'delta', m.points, 'mode', r.mode, 'map', r.map)
          from public.fps_match_points m join public.fps_match_results r on r.result_id = m.result_id
          where m.player_id = v.id order by r.ended_at desc limit 20)
      ) s order by s.at desc limit 20) u),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('at', o.created_at, 'product', o.product, 'coins', o.coins, 'amount', o.amount, 'status', o.status)
        order by o.created_at desc), '[]'::jsonb)
      from (select * from public.fps_orders where player_id = v.id order by created_at desc limit 10) o),
    'coinLedger', (select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'delta', c.delta, 'balance', c.balance, 'reason', c.reason, 'item', c.item)
        order by c.id desc), '[]'::jsonb)
      from (select * from public.fps_coin_ledger where player_id = v.id order by id desc limit 10) c)
  );
end $$;
revoke all on function public.fps_admin_player_detail(bigint) from public, anon, authenticated;
grant execute on function public.fps_admin_player_detail(bigint) to authenticated;

-- ───────────── 관리 기록 보기 ─────────────

-- p_action: null(전체) | 묶음 'auth'·'notice'·'feedback'·'player' | 정확한 이름('notice.send' 등). 새 기록이 위.
-- 결과: { ok, items:[{ id, at, actorEmail, action, target, detail }], total } | { ok:false, error:'INVALID' }
create or replace function public.fps_admin_audit_list(p_action text default null, p_offset int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_group boolean := coalesce(v_action in ('auth', 'notice', 'feedback', 'player'), false);
  v_offset int := greatest(0, least(coalesce(p_offset, 0), 100000));
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if v_action is not null and not v_group
    and v_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  return jsonb_build_object(
    'ok', true,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'actorEmail', a.actor_email, 'action', a.action,
        'target', a.target, 'detail', a.detail) order by a.at desc, a.id desc), '[]'::jsonb)
      from (select * from public.fps_admin_audit x
        where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action)
        order by x.at desc, x.id desc offset v_offset limit v_limit) a),
    'total', (select count(*) from public.fps_admin_audit x
      where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action))
  );
end $$;
revoke all on function public.fps_admin_audit_list(text, int, int) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_list(text, int, int) to authenticated;

insert into public.fps_schema_migrations (version, name) values (5, 'admin_console') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0006_height_characters.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0006(처음엔 0005였는데 관리자 콘솔이 0005를 먼저 써서 옮겼다). 키가 다른 코인 전용 캐릭터 3종(av_gust 돌풍, av_vector 벡터, av_titan 타이탄)을 가격표에 더하고
--          코인 전용 목록(fps_coin_only)에 넣어 포인트로는 살 수 없게 한다.
--          고친 함수: fps_price_table(값 3개 추가), fps_coin_only(목록 3개 추가). 표와 데이터는 건드리지 않는다. 가진 물건, 포인트, 코인은 그대로다.
--          키는 보이는 모습만 다르다(js/engine/operator-look.js height). 판정 히트박스는 모두 같아서 서버에서 바꿀 것이 없다.
--          코인 값 함수(fps_coin_price)는 그대로다: 'av_'로 시작하는 id는 이미 모두 코인으로 판다(값 ÷ 10, 올림).
--          이 파일을 실행하기 전에는 fps_features의 prices에 새 id가 없어 상점이 '서버 업데이트 뒤에 열려요'로 닫아 둔다(account.canSellForCoins).
--          가진 물건 목록(fps_owned_ok)의 상한 64: 지금 상점 물건(js/account/economy.js ITEM_IDS)은 63개라 1개가 남는다. 물건을 하나 더 넣기 전에 그 숫자부터 올린다.
--          여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md, 여는 절차는 docs/CHARACTER_SOP.md).

-- ───────────── 가격표 ─────────────

-- 상점 물건 id → 포인트 가격. js/account/economy.js priceTable()과 같아야 한다(tests/account.test.mjs가 대조한다).
-- 코인 전용(fps_coin_only)은 표에 값이 있지만 그 값은 코인 가격(÷10)과 장착 검사에만 쓰고, 포인트로는 팔지 않는다.
create or replace function public.fps_price_table() returns jsonb
language sql immutable set search_path = public, extensions as $$
  select '{
    "ar_std": 0, "ar_rapid": 800, "ar_line": 1200, "ar_burst": 1000, "dm_mark": 1500,
    "sm_vx3": 600, "sg_bx12": 700,
    "sg_pump": 900, "sg_double": 1000, "sg_auto": 1500,
    "sm_uzi_dual": 1100, "mg_minigun": 2800,
    "sr_bolt": 0, "sr_twin": 1500, "sr_swift": 1000, "sr_heavy": 2500,
    "pt_std": 0, "pt_magnum": 500, "sg_shorty": 400,
    "pn_air": 900, "sk_stake": 1000, "th_axe": 800,
    "ml_knife": 0, "ml_tanto": 500, "ml_gurkha": 800, "ml_katana": 1200,
    "ml_case": 700, "ml_saw": 1300,
    "gr_frag": 0, "gr_smoke": 300, "gr_flash": 400,
    "takeL": 0, "veggie": 0, "sideToSide": 0, "crissCross": 0, "tango": 0,
    "salute": 0, "wave": 0, "cheer": 0, "creamCheese": 0,
    "fromYou": 600, "selfie": 400,
    "heartPop": 500, "sitDown": 700, "airGuitar": 900, "shuffle": 1200,
    "av_trooper": 0, "av_scout": 300, "av_sapper": 600, "av_signal": 800,
    "av_ranger": 1000, "av_night": 1400, "av_heavy": 2000,
    "av_medic": 2400, "av_marksman": 2800, "av_pilot": 3200,
    "av_specter": 4000, "av_mech": 4500,
    "av_nova": 4900, "av_gust": 5200, "av_vector": 5400, "av_baekho": 5900, "av_titan": 6400
  }'::jsonb
$$;

-- ───────────── 코인 전용 물건 ─────────────

-- 코인으로만 사는 물건인가. js/core/avatar-defs.js의 coinOnly와 순서까지 같아야 한다(tests/account.test.mjs, tests/api-sql.test.mjs가 대조한다).
-- fps_save_profile(포인트로 사는 길)은 이 물건을 모르는 물건처럼 버리고, fps_api_buy_with_coins(코인으로 사는 길)만 owned에 넣는다.
create or replace function public.fps_coin_only(p_id text) returns boolean
language sql immutable set search_path = public, extensions as $$
  select coalesce(p_id in ('av_nova', 'av_gust', 'av_vector', 'av_baekho', 'av_titan'), false)
$$;

-- ───────────── 실행 권한 ─────────────
-- 두 함수 모두 create or replace라 0001(fps_price_table), 0004(fps_coin_only)의 권한이 그대로 남는다. 같은 문장을 한 번 더 두어 확실히 한다.
revoke all on function public.fps_coin_only(text) from public, anon, authenticated;

-- API가 새 값을 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (6, 'height_characters') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0007_spectate_audit.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0007. 운영자 몰래 관전(docs/ADMIN_CONSOLE_SOP.md)을 관리 기록에 남길 수 있게 한다.
--          관리 기록(fps_admin_audit)이 받는 일에 'spectate.rooms'(방 목록 보기)와 'spectate.watch'(방 하나 관전)를 더한다.
--          API Worker(POST /admin/spectate)는 관리자의 토큰으로 fps_admin_audit_add를 불러 기록이 남아야만 관전 표를 서명한다.
--          고친 것: fps_admin_audit의 action 검사, fps_admin_audit_add(받는 일 2개 추가), fps_admin_audit_list(묶음 'spectate' 추가).
--          기록은 그대로 둔다(지우거나 고치지 않는다). 이 파일을 실행하기 전에는 관전 표를 받을 수 없다(콘솔에 '기록을 남기지 못했어요').
--          0005를 먼저 실행해야 한다. 여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md).

-- ───────────── 관리 기록이 받는 일 ─────────────

alter table public.fps_admin_audit drop constraint if exists fps_admin_audit_action_check;
alter table public.fps_admin_audit add constraint fps_admin_audit_action_check
  check (action in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view', 'spectate.rooms', 'spectate.watch'));

-- 콘솔과 API Worker가 남기는 기록. 콘솔은 로그인·로그아웃을, Worker는 공지(POST /admin/notice)와 관전 표(POST /admin/spectate)를 서명하기 전에 남긴다.
-- Worker는 관리자의 토큰 그대로 이 함수를 부른다. 그래서 이 함수가 통과해야 서명한다(관리자 확인과 기록이 한 번에 된다).
-- 결과: { ok:true, id, at } | { ok:false, error:'INVALID' }. 관리자가 아니면 42501
create or replace function public.fps_admin_audit_add(p_action text, p_target text default null, p_detail jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_id bigint;
  v_at timestamptz;
begin
  if p_action is null or p_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'spectate.rooms', 'spectate.watch') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if p_target is not null and char_length(p_target) > 120 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if p_detail is null or jsonb_typeof(p_detail) <> 'object' or pg_column_size(p_detail) > 2048 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  v_id := public.fps_admin_log(v_uid, p_action, p_target, p_detail);
  select a.at into v_at from public.fps_admin_audit a where a.id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'at', v_at);
end $$;
revoke all on function public.fps_admin_audit_add(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_add(text, text, jsonb) to authenticated;

-- ───────────── 관리 기록 보기 ─────────────

-- p_action: null(전체) | 묶음 'auth'·'notice'·'feedback'·'player'·'spectate' | 정확한 이름('notice.send' 등). 새 기록이 위.
-- 결과: { ok, items:[{ id, at, actorEmail, action, target, detail }], total } | { ok:false, error:'INVALID' }
create or replace function public.fps_admin_audit_list(p_action text default null, p_offset int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_group boolean := coalesce(v_action in ('auth', 'notice', 'feedback', 'player', 'spectate'), false);
  v_offset int := greatest(0, least(coalesce(p_offset, 0), 100000));
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if v_action is not null and not v_group
    and v_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view', 'spectate.rooms', 'spectate.watch') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  return jsonb_build_object(
    'ok', true,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'actorEmail', a.actor_email, 'action', a.action,
        'target', a.target, 'detail', a.detail) order by a.at desc, a.id desc), '[]'::jsonb)
      from (select * from public.fps_admin_audit x
        where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action)
        order by x.at desc, x.id desc offset v_offset limit v_limit) a),
    'total', (select count(*) from public.fps_admin_audit x
      where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action))
  );
end $$;
revoke all on function public.fps_admin_audit_list(text, int, int) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_list(text, int, int) to authenticated;

-- API가 새 값을 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (7, 'spectate_audit') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0008_titles.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0008. 칭호·훈장(docs/TITLES.md). 운영자가 주는 특별 훈장 목록 fps_players.honors를 더하고,
--          fps_get_profile이 honors를 돌려주게 하며, 운영자가 특별 훈장을 주고 거두는 fps_admin_set_honor를 만든다.
--          전적으로 열리는 훈장은 서버에 따로 저장하지 않는다(전적 stats에서 클라이언트가 계산한다). 장착한 칭호는 loadout.title,
--          대표 훈장은 loadout.medals로 기존 fps_save_profile이 그대로 저장한다(512바이트 한도 안).
--          honors는 fps_save_profile로 바꿀 수 없다(이 파일은 저장 함수를 고치지 않는다). 0005를 먼저 실행해야 한다. 여러 번 실행해도 안전하다.

-- ───────────── 특별 훈장 목록 ─────────────

-- 운영자가 준 특별 훈장 id 배열(js/account/titles.js의 grant:'admin' 훈장). 예: ["endless120"]
alter table public.fps_players add column if not exists honors jsonb not null default '[]'::jsonb;
alter table public.fps_players drop constraint if exists fps_players_honors_check;
alter table public.fps_players add constraint fps_players_honors_check
  check (jsonb_typeof(honors) = 'array' and jsonb_array_length(honors) <= 16);

-- 운영자가 줄 수 있는 특별 훈장 id. 새 특별 훈장을 만들면 js/account/titles.js와 여기를 함께 고친다(tests/titles.test.mjs가 맞춰 본다)
create or replace function public.fps_honor_ok(p_honor text) returns boolean
language sql immutable set search_path = public as $$
  select p_honor in ('endless120')
$$;

-- ───────────── 프로필 읽기: honors를 더한다 ─────────────

create or replace function public.fps_get_profile(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_hash text := public.fps_token_hash(p_token);
  v public.fps_players%rowtype;
begin
  if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;
  select * into v from public.fps_players where id = public.fps_player_id(v_hash);
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'profile', jsonb_build_object(
    'name', v.name,
    'points', v.points,
    'owned', v.owned,
    'loadout', v.loadout,
    'stats', v.stats,
    'secrets', v.secrets,
    'honors', v.honors,
    'createdAt', (extract(epoch from v.created_at) * 1000)::bigint
  ));
end $$;
revoke all on function public.fps_get_profile(text) from public;
grant execute on function public.fps_get_profile(text) to anon, authenticated;

-- ───────────── 관리 기록이 받는 일: 'player.honor' 추가 ─────────────

alter table public.fps_admin_audit drop constraint if exists fps_admin_audit_action_check;
alter table public.fps_admin_audit add constraint fps_admin_audit_action_check
  check (action in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view',
    'spectate.rooms', 'spectate.watch', 'player.honor'));

-- ───────────── 특별 훈장 주기·거두기(운영자) ─────────────

-- 닉네임(대소문자 무시)으로 플레이어를 찾아 특별 훈장을 주거나(p_on true) 거둔다(false). 관리 기록에 'player.honor'로 남는다.
-- 결과: { ok:true, id, name, honors, changed } | { ok:false, error:'INVALID'|'NOT_FOUND' }. 관리자가 아니면 42501(fps_admin_guard)
-- 플레이어 화면에는 다음 프로필 읽기(탭 복귀·1분마다)에 나타난다.
create or replace function public.fps_admin_set_honor(p_name text, p_honor text, p_on boolean default true)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v public.fps_players%rowtype;
  v_next jsonb;
begin
  if p_name is null or char_length(btrim(p_name)) not between 2 and 12 or not public.fps_honor_ok(p_honor) or p_on is null then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  select * into v from public.fps_players where name_key = lower(btrim(p_name)) for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;
  if p_on then
    v_next := case when v.honors ? p_honor then v.honors else v.honors || to_jsonb(p_honor) end;
  else
    v_next := coalesce((select jsonb_agg(e) from jsonb_array_elements(v.honors) e where e <> to_jsonb(p_honor)), '[]'::jsonb);
  end if;
  if v_next <> v.honors then
    update public.fps_players set honors = v_next, updated_at = now() where id = v.id;
  end if;
  perform public.fps_admin_log(v_uid, 'player.honor', 'player:' || v.id,
    jsonb_build_object('name', v.name, 'honor', p_honor, 'on', p_on, 'zombieBest', v.stats -> 'zombieBest'));
  return jsonb_build_object('ok', true, 'id', v.id, 'name', v.name, 'honors', v_next, 'changed', v_next <> v.honors);
end $$;
revoke all on function public.fps_admin_set_honor(text, text, boolean) from public, anon, authenticated;
grant execute on function public.fps_admin_set_honor(text, text, boolean) to authenticated;

-- ───────────── 관리 기록 보기: 'player.honor'를 받는다 ─────────────

create or replace function public.fps_admin_audit_list(p_action text default null, p_offset int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_group boolean := coalesce(v_action in ('auth', 'notice', 'feedback', 'player', 'spectate'), false);
  v_offset int := greatest(0, least(coalesce(p_offset, 0), 100000));
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if v_action is not null and not v_group
    and v_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view',
      'spectate.rooms', 'spectate.watch', 'player.honor') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  return jsonb_build_object(
    'ok', true,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'actorEmail', a.actor_email, 'action', a.action,
        'target', a.target, 'detail', a.detail) order by a.at desc, a.id desc), '[]'::jsonb)
      from (select * from public.fps_admin_audit x
        where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action)
        order by x.at desc, x.id desc offset v_offset limit v_limit) a),
    'total', (select count(*) from public.fps_admin_audit x
      where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action))
  );
end $$;
revoke all on function public.fps_admin_audit_list(text, int, int) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_list(text, int, int) to authenticated;

-- API가 새 값을 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (8, 'titles') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0009_friends.sql ════════════════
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

-- ════════════════ supabase/migrations/0010_ranking.sql ════════════════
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

-- ════════════════ supabase/migrations/0011_admin_mfa_switch.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0011. 운영 콘솔의 2단계 인증(인증 앱 6자리, aal2)을 DB 스위치 하나로 끄고 켤 수 있게 한다.
--          스위치는 fps_admin_settings 한 줄의 mfa_required. 이 파일을 처음 실행하면 꺼진 상태(false)로 들어간다(소유자 결정, 12-04 임시).
--          꺼져 있으면 관리자 표(fps_admins)에 있는 계정은 비밀번호 로그인(aal1)만으로 콘솔 함수를 쓴다. 켜면 0005와 똑같이 aal2를 요구한다.
--          다시 켜기: update public.fps_admin_settings set mfa_required = true;  (콘솔과 Worker는 다시 배포하지 않아도 된다)
--          고친 것: fps_is_admin(스위치를 본다), 새 함수 fps_admin_mfa_required(콘솔이 로그인 직후 인증 앱 단계를 건너뛸지 묻는다).
--          스위치 줄이 없거나 읽지 못하면 켜진 것(true)으로 본다. 0005를 먼저 실행해야 한다. 여러 번 실행해도 안전하고, 다시 실행해도 스위치 값은 바꾸지 않는다.

-- ───────────── 스위치 ─────────────

create table if not exists public.fps_admin_settings (
  one boolean primary key default true check (one),
  mfa_required boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.fps_admin_settings enable row level security;
revoke all on table public.fps_admin_settings from public, anon, authenticated;

-- 처음 한 번만 꺼진 상태로 넣는다. 이미 줄이 있으면 그대로 둔다(켜 둔 것을 되돌리지 않게)
insert into public.fps_admin_settings (one, mfa_required) values (true, false) on conflict (one) do nothing;

-- 지금 2단계 인증을 요구하는가. 줄이 없으면 요구한다. 콘솔이 로그인 직후(aal1) 부르므로 authenticated에게 연다(참·거짓 하나만 알려 준다)
create or replace function public.fps_admin_mfa_required() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select s.mfa_required from public.fps_admin_settings s where s.one), true)
$$;
revoke all on function public.fps_admin_mfa_required() from public, anon, authenticated;
grant execute on function public.fps_admin_mfa_required() to authenticated;

-- ───────────── 관리자 확인 ─────────────

-- 관리자 표에 있고, (2단계 인증을 요구하면) 인증 앱 코드까지 넣은 로그인(aal2)이어야 참이다.
-- 모든 fps_admin_* 함수는 fps_admin_guard()를 거쳐 이 함수를 보므로 이것 하나만 바꾼다.
create or replace function public.fps_is_admin() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select (coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not public.fps_admin_mfa_required())
    and exists (select 1 from public.fps_admins a where a.user_id = auth.uid())
$$;
revoke all on function public.fps_is_admin() from public, anon, authenticated;
grant execute on function public.fps_is_admin() to authenticated;

-- API가 새 함수를 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (11, 'admin_mfa_switch') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0012_admin_op.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0012. 게임 속 운영자 모드(docs/ADMIN_INGAME_PLAN.md 7절)를 관리 기록에 남길 수 있게 한다.
--          관리 기록(fps_admin_audit)이 받는 일에 'op.enter'(운영자 표 받기), 'op.kick'(강퇴), 'op.mute'·'op.unmute'(채팅 금지·풀기),
--          'op.say'(방 안 안내), 'op.close'(방 닫기)를 더한다. API Worker(POST /admin/spectate, op: true)는 'op.enter'가 남아야만 운영자 표를 서명하고,
--          게임 탭은 운영자 명령을 중계 서버에 보내기 전에 콘솔 탭을 통해 나머지 기록을 남긴다(기록 먼저).
--          고친 것: fps_admin_audit의 action 검사, fps_admin_audit_add(받는 일 6개 추가), fps_admin_audit_list(묶음 'op' 추가).
--          받는 일 목록은 0005·0007·0008의 것을 모두 그대로 두고 더한다. 기록은 그대로 둔다(지우거나 고치지 않는다).
--          이 파일을 실행하기 전에는 운영자 표 발급이 '기록을 남기지 못했어요'(DB_UNAVAILABLE)로 거절된다(안전한 쪽).
--          0005·0007·0008을 먼저 실행해야 한다. 여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md).

-- ───────────── 관리 기록이 받는 일 ─────────────

alter table public.fps_admin_audit drop constraint if exists fps_admin_audit_action_check;
alter table public.fps_admin_audit add constraint fps_admin_audit_action_check
  check (action in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view',
    'spectate.rooms', 'spectate.watch', 'player.honor',
    'op.enter', 'op.kick', 'op.mute', 'op.unmute', 'op.say', 'op.close'));

-- 콘솔과 API Worker가 남기는 기록. 콘솔은 로그인·로그아웃과 운영자 명령(게임 탭이 부탁한 것)을, Worker는 공지·관전 표·운영자 표를 서명하기 전에 남긴다.
-- Worker는 관리자의 토큰 그대로 이 함수를 부른다. 그래서 이 함수가 통과해야 서명한다(관리자 확인과 기록이 한 번에 된다).
-- feedback.*·player.*는 그 일을 하는 함수가 직접 남기므로 여기서는 받지 않는다(0005·0008과 같다).
-- 결과: { ok:true, id, at } | { ok:false, error:'INVALID' }. 관리자가 아니면 42501
create or replace function public.fps_admin_audit_add(p_action text, p_target text default null, p_detail jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_id bigint;
  v_at timestamptz;
begin
  if p_action is null or p_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'spectate.rooms', 'spectate.watch',
    'op.enter', 'op.kick', 'op.mute', 'op.unmute', 'op.say', 'op.close') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  if p_target is not null and char_length(p_target) > 120 then return jsonb_build_object('ok', false, 'error', 'INVALID'); end if;
  if p_detail is null or jsonb_typeof(p_detail) <> 'object' or pg_column_size(p_detail) > 2048 then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  v_id := public.fps_admin_log(v_uid, p_action, p_target, p_detail);
  select a.at into v_at from public.fps_admin_audit a where a.id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'at', v_at);
end $$;
revoke all on function public.fps_admin_audit_add(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_add(text, text, jsonb) to authenticated;

-- ───────────── 관리 기록 보기 ─────────────

-- p_action: null(전체) | 묶음 'auth'·'notice'·'feedback'·'player'·'spectate'·'op' | 정확한 이름('notice.send' 등). 새 기록이 위.
-- 결과: { ok, items:[{ id, at, actorEmail, action, target, detail }], total } | { ok:false, error:'INVALID' }
create or replace function public.fps_admin_audit_list(p_action text default null, p_offset int default 0, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_uid uuid := public.fps_admin_guard();
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_group boolean := coalesce(v_action in ('auth', 'notice', 'feedback', 'player', 'spectate', 'op'), false);
  v_offset int := greatest(0, least(coalesce(p_offset, 0), 100000));
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  if v_action is not null and not v_group
    and v_action not in ('auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view',
      'spectate.rooms', 'spectate.watch', 'player.honor',
      'op.enter', 'op.kick', 'op.mute', 'op.unmute', 'op.say', 'op.close') then
    return jsonb_build_object('ok', false, 'error', 'INVALID');
  end if;
  return jsonb_build_object(
    'ok', true,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'actorEmail', a.actor_email, 'action', a.action,
        'target', a.target, 'detail', a.detail) order by a.at desc, a.id desc), '[]'::jsonb)
      from (select * from public.fps_admin_audit x
        where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action)
        order by x.at desc, x.id desc offset v_offset limit v_limit) a),
    'total', (select count(*) from public.fps_admin_audit x
      where v_action is null or (v_group and split_part(x.action, '.', 1) = v_action) or (not v_group and x.action = v_action))
  );
end $$;
revoke all on function public.fps_admin_audit_list(text, int, int) from public, anon, authenticated;
grant execute on function public.fps_admin_audit_list(text, int, int) to authenticated;

-- API가 새 값을 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (12, 'admin_op') on conflict (version) do nothing;

-- ════════════════ supabase/migrations/0013_idol_characters.sql ════════════════
-- Date: 06NOV2026
-- Author: Minkyu Jung
-- Purpose: 마이그레이션 0013. 무대 차림 코인 전용 캐릭터 2종(av_idol_m 에이스, av_idol_f 아리아)을 가격표에 더하고
--          코인 전용 목록(fps_coin_only)에 넣어 포인트로는 살 수 없게 한다. 상점 물건이 65개가 되어 가진 물건 목록 상한(fps_owned_ok)을 64에서 96으로 올린다.
--          고친 함수: fps_price_table(값 2개 추가), fps_coin_only(목록 2개 추가), fps_owned_ok(상한만). 표와 데이터는 건드리지 않는다. 가진 물건, 포인트, 코인은 그대로다.
--          코인 값 함수(fps_coin_price)는 그대로다: 'av_'로 시작하는 id는 이미 모두 코인으로 판다(값 ÷ 10, 올림. 6900 → 690).
--          이 파일을 실행하기 전에는 fps_features의 prices에 새 id가 없어 상점이 '서버 업데이트 뒤에 열려요'로 닫아 둔다(account.canSellForCoins).
--          가진 물건 목록(fps_owned_ok)의 상한 96: 지금 상점 물건(js/account/economy.js ITEM_IDS)은 65개라 31개가 남는다. 물건을 더 넣어 96을 넘기 전에 그 숫자부터 올린다.
--          0012(main의 게임 속 운영자 모드)와 서로 기대지 않는다. 여러 번 실행해도 안전하다(docs/DB_MIGRATION_SOP.md, 여는 절차는 docs/CHARACTER_SOP.md).

-- ───────────── 가격표 ─────────────

-- 상점 물건 id → 포인트 가격. js/account/economy.js priceTable()과 같아야 한다(tests/account.test.mjs가 대조한다).
-- 코인 전용(fps_coin_only)은 표에 값이 있지만 그 값은 코인 가격(÷10)과 장착 검사에만 쓰고, 포인트로는 팔지 않는다.
create or replace function public.fps_price_table() returns jsonb
language sql immutable set search_path = public, extensions as $$
  select '{
    "ar_std": 0, "ar_rapid": 800, "ar_line": 1200, "ar_burst": 1000, "dm_mark": 1500,
    "sm_vx3": 600, "sg_bx12": 700,
    "sg_pump": 900, "sg_double": 1000, "sg_auto": 1500,
    "sm_uzi_dual": 1100, "mg_minigun": 2800,
    "sr_bolt": 0, "sr_twin": 1500, "sr_swift": 1000, "sr_heavy": 2500,
    "pt_std": 0, "pt_magnum": 500, "sg_shorty": 400,
    "pn_air": 900, "sk_stake": 1000, "th_axe": 800,
    "ml_knife": 0, "ml_tanto": 500, "ml_gurkha": 800, "ml_katana": 1200,
    "ml_case": 700, "ml_saw": 1300,
    "gr_frag": 0, "gr_smoke": 300, "gr_flash": 400,
    "takeL": 0, "veggie": 0, "sideToSide": 0, "crissCross": 0, "tango": 0,
    "salute": 0, "wave": 0, "cheer": 0, "creamCheese": 0,
    "fromYou": 600, "selfie": 400,
    "heartPop": 500, "sitDown": 700, "airGuitar": 900, "shuffle": 1200,
    "av_trooper": 0, "av_scout": 300, "av_sapper": 600, "av_signal": 800,
    "av_ranger": 1000, "av_night": 1400, "av_heavy": 2000,
    "av_medic": 2400, "av_marksman": 2800, "av_pilot": 3200,
    "av_specter": 4000, "av_mech": 4500,
    "av_nova": 4900, "av_gust": 5200, "av_vector": 5400, "av_baekho": 5900, "av_titan": 6400,
    "av_idol_m": 6900, "av_idol_f": 6900
  }'::jsonb
$$;

-- ───────────── 코인 전용 물건 ─────────────

-- 코인으로만 사는 물건인가. js/core/avatar-defs.js의 coinOnly와 순서까지 같아야 한다(tests/account.test.mjs, tests/api-sql.test.mjs가 대조한다).
-- fps_save_profile(포인트로 사는 길)은 이 물건을 모르는 물건처럼 버리고, fps_api_buy_with_coins(코인으로 사는 길)만 owned에 넣는다.
create or replace function public.fps_coin_only(p_id text) returns boolean
language sql immutable set search_path = public, extensions as $$
  select coalesce(p_id in ('av_nova', 'av_gust', 'av_vector', 'av_baekho', 'av_titan', 'av_idol_m', 'av_idol_f'), false)
$$;

-- ───────────── 가진 물건 목록 상한 ─────────────

-- 짧은 문자열로만 이루어진 JSON 배열인가. 0001과 같고 상한만 64에서 96으로 올린다(상점 물건이 65개가 되어 64를 넘는다).
create or replace function public.fps_owned_ok(p_owned jsonb) returns boolean
language plpgsql immutable set search_path = public, extensions as $$
begin
  if jsonb_typeof(p_owned) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_owned) > 96 then return false; end if;
  return not exists (
    select 1 from jsonb_array_elements(p_owned) as e(item)
    where jsonb_typeof(e.item) <> 'string' or char_length(e.item #>> '{}') > 32
  );
end $$;

-- ───────────── 실행 권한 ─────────────
-- 세 함수 모두 create or replace라 0001(fps_price_table, fps_owned_ok), 0004(fps_coin_only)의 권한이 그대로 남는다. 같은 문장을 한 번 더 두어 확실히 한다.
revoke all on function public.fps_coin_only(text) from public, anon, authenticated;
revoke all on function public.fps_owned_ok(jsonb) from public, anon, authenticated;

-- API가 새 값을 바로 보도록 스키마 캐시를 다시 읽게 한다.
notify pgrst, 'reload schema';

-- ───────────── 이 파일의 번호 ─────────────
insert into public.fps_schema_migrations (version, name) values (13, 'idol_characters') on conflict (version) do nothing;
