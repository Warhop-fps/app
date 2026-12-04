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
