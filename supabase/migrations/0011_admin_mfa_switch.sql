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
