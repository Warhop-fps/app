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
