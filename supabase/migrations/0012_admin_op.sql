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
