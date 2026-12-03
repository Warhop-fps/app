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
