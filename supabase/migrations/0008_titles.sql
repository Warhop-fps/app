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
