/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: supabase/schema.sql의 로그인 연결·테스트 결제 절과 server/api Worker의 약속을 글자로 대조한다(실제 Postgres 없이).
 *          fps_api_* 함수는 SECURITY DEFINER이고 service_role만 부를 수 있다, 새 표는 RLS를 켜고 권한을 없앤다, 토큰을 읽는 RPC는 fps_player_id를 쓴다,
 *          Worker가 부르는 함수 이름·인자가 SQL과 같다, 코인 가격·주문 번호·상품 범위가 SQL 제약과 같다.
 *          코인 전용 캐릭터(fps_coin_only)가 avatar-defs와 같고, 코인 구매는 받고 포인트 저장은 버리는지도 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { COIN_DIVISOR, coinPriceOf, priceOf } from '../js/account/economy.js';
import { EMOTE_IDS } from '../js/core/consts.js';
import { AVATARS } from '../js/core/avatar-defs.js';
import { ORDER_RE, PRODUCT_LIST } from '../server/api/src/pay.js';
import { effectiveSql, redefined } from './sql-effective.mjs';

// 뒤 번호 마이그레이션이 다시 정의한 함수는 마지막 정의만 본다(실서버에 남는 것)
const sql = effectiveSql(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
const code = sql.split(/\r?\n/).filter((line) => !line.trimStart().startsWith('--')).join('\n');

/** 함수 이름 → { args: [이름], types: '...', head, body } */
function functions() {
  const out = new Map();
  const re = /create or replace function public\.(\w+)\(([\s\S]*?)\)\s*returns[\s\S]*?\$\$([\s\S]*?)\$\$;/g;
  for (const m of code.matchAll(re)) {
    const params = m[2].split(',').map((p) => p.trim()).filter(Boolean);
    out.set(m[1], {
      args: params.map((p) => p.split(/\s+/)[0]),
      types: params.map((p) => p.split(/\s+/).slice(1).join(' ').replace(/\s+default.*$/, '')).join(', '),
      head: m[0].slice(0, m[0].indexOf('$$')),
      body: m[3]
    });
  }
  return out;
}

const FNS = functions();
const API_FNS = [...FNS.keys()].filter((n) => n.startsWith('fps_api_'));

describe('schema.sql 로그인 연결·테스트 결제 절', () => {
  test('fps_api_* 함수는 SECURITY DEFINER이고 service_role만 부른다', () => {
    assert.ok(API_FNS.length >= 16, API_FNS.join());
    for (const name of API_FNS) {
      const f = FNS.get(name);
      assert.ok(f.head.includes('security definer set search_path = public, extensions'), name);
      assert.ok(code.includes(`revoke all on function public.${name}(${f.types}) from public, anon, authenticated;`), `${name} revoke`);
      assert.ok(code.includes(`grant execute on function public.${name}(${f.types}) to service_role;`), `${name} grant`);
      assert.ok(!new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to [^;]*\\b(anon|authenticated)\\b`).test(code), `${name}는 브라우저가 못 부른다`);
    }
  });

  test('새 내부 함수는 외부에서 부를 수 없다', () => {
    for (const [name, types] of [['fps_player_id', 'text'], ['fps_coin_price', 'text'], ['fps_coin_only', 'text'], ['fps_ticket_once', 'text']]) {
      const f = FNS.get(name);
      assert.ok(f, name);
      assert.ok(!f.head.includes('security definer'), name);
      assert.ok(code.includes(`revoke all on function public.${name}(${types}) from public, anon, authenticated;`), name);
      assert.ok(!code.includes(`grant execute on function public.${name}`), name);
    }
  });

  test('새 표는 RLS를 켜고 직접 권한을 없앤다. 원장 번호도 막는다', () => {
    for (const t of ['fps_tokens', 'fps_identities', 'fps_auth_used', 'fps_orders', 'fps_coin_ledger']) {
      assert.match(code, new RegExp(`create table if not exists public\\.${t} \\(`), t);
      assert.match(code, new RegExp(`alter table public\\.${t} enable row level security;`), t);
      assert.match(code, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated;`), t);
    }
    assert.match(code, /revoke all on sequence public\.fps_coin_ledger_id_seq from public, anon, authenticated;/);
    assert.match(code, /create unique index if not exists fps_coin_ledger_purchase_once on public\.fps_coin_ledger \(order_id\) where reason = 'purchase';/,
      '같은 주문으로 코인을 두 번 넣지 않는다');
  });

  test('토큰으로 사람을 찾는 RPC는 로그인으로 더한 기기 토큰도 본다(fps_player_id)', () => {
    for (const name of ['fps_get_profile', 'fps_save_profile', 'fps_send_feedback', 'fps_my_feedback', 'fps_claim_nickname']) {
      const f = FNS.get(name);
      assert.ok(f.body.includes('public.fps_player_id(v_hash)'), name);
      assert.ok(!/token_hash = v_hash/.test(f.body), `${name}에 예전 찾기가 남아 있다`);
    }
    assert.ok(FNS.get('fps_player_id').body.includes('t.revoked_at is null'), '로그아웃한 토큰은 쓰지 못한다');
  });

  test('코인 가격 규칙이 economy.js와 같다: 캐릭터(av_)와 모든 이모트, 포인트 가격의 10분의 1 올림', () => {
    const body = FNS.get('fps_coin_price').body;
    const listed = (body.match(/p_id in \(([^)]*)\)/) || [])[1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''));
    assert.deepEqual(listed, [...EMOTE_IDS]);
    assert.equal(listed.length, 15, '이모트 15종(새 4종 포함)');
    assert.ok(body.includes("left(p_id, 3) = 'av_'"));
    assert.ok(body.includes(`/ ${COIN_DIVISOR}.0)`));
    assert.ok(body.includes('ceil('));
  });

  test('코인 전용 캐릭터: fps_coin_only는 avatar-defs의 coinOnly와 같고, 코인 구매만 받는다', () => {
    const f = FNS.get('fps_coin_only');
    assert.ok(f, 'fps_coin_only 정의');
    assert.deepEqual(f.args, ['p_id']);
    assert.equal(f.types, 'text');
    assert.match(f.head, /returns boolean\s+language sql immutable set search_path = public, extensions as/);
    const listed = (f.body.match(/p_id in \(([^)]*)\)/) || [])[1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''));
    const coinOnly = AVATARS.filter((a) => a.coinOnly).map((a) => a.id);
    assert.deepEqual(listed, coinOnly);
    assert.deepEqual(listed, ['av_nova', 'av_gust', 'av_vector', 'av_baekho', 'av_titan', 'av_idol_m', 'av_idol_f']);
    assert.ok(f.body.includes('coalesce('), 'null id에도 false를 준다(null이면 저장의 or 검사가 흐려진다)');
    // 권한은 fps_coin_price와 같은 꼴: 모두에게서 거두고 아무에게도 주지 않는다(SECURITY DEFINER 함수 안에서만 쓴다)
    assert.ok(code.includes('revoke all on function public.fps_coin_only(text) from public, anon, authenticated;'));
    assert.ok(!code.includes('grant execute on function public.fps_coin_only'));
    // 포인트로 사는 길(저장)은 버리고, 코인으로 사는 길은 값만 본다
    assert.ok(FNS.get('fps_save_profile').body.includes('if v_price is null or public.fps_coin_only(v_item) then v_clamped := true; continue; end if;'));
    const buy = FNS.get('fps_api_buy_with_coins');
    assert.ok(!buy.body.includes('fps_coin_only'), '코인 구매는 코인 전용을 막지 않는다');
    assert.ok(buy.head.includes('v_price int := public.fps_coin_price(p_item);') || buy.body.includes('public.fps_coin_price(p_item)'));
    // 코인 값: 서버 가격표의 값 ÷ 10 올림 = economy.js coinPriceOf
    const table = JSON.parse(FNS.get('fps_price_table').body.match(/select '(\{[\s\S]*?\})'::jsonb/)[1]);
    for (const id of coinOnly) {
      assert.equal(table[id], priceOf(id), id);
      assert.equal(Math.ceil(table[id] / COIN_DIVISOR), coinPriceOf(id), id);
    }
    assert.equal(coinPriceOf('av_nova'), 490);
    assert.equal(coinPriceOf('av_baekho'), 590);
    assert.equal(coinPriceOf('av_gust'), 520);
    assert.equal(coinPriceOf('av_vector'), 540);
    assert.equal(coinPriceOf('av_titan'), 640);
    assert.equal(coinPriceOf('av_idol_m'), 690);
    assert.equal(coinPriceOf('av_idol_f'), 690);
  });

  test('주문 번호·상품이 SQL 제약 안이다', () => {
    const check = code.match(/order_id text primary key check \(order_id ~ '([^']+)'\)/)[1];
    assert.equal(check, ORDER_RE.source, 'Worker와 SQL의 주문 번호 모양이 같다');
    assert.ok(ORDER_RE.test(`skala_${'ab'.repeat(16)}`));
    for (const p of PRODUCT_LIST) {
      assert.ok(p.coins >= 1 && p.coins <= 100000, p.id);
      assert.ok(p.amount >= 100 && p.amount <= 1000000, p.id);
      assert.ok(p.id.length <= 32, p.id);
    }
  });

  test('로그아웃·만료는 지우지 않고 표시한다(다시 실행해도 안전한 파일 규칙)', () => {
    assert.ok(!/\b(delete from|truncate)\b/i.test(code));
    assert.ok(FNS.get('fps_api_logout').body.includes('set revoked_at = now()'));
    assert.ok(FNS.get('fps_api_login').body.includes('limit 10'), '한 사람의 로그인 기기 토큰은 10개까지');
  });

  test('stable 함수는 쓰지 않는다(PostgREST는 읽기 전용 트랜잭션으로 부른다)', () => {
    for (const [name, f] of FNS) {
      if (!/\bstable\b|\bimmutable\b/.test(f.head)) continue;
      assert.ok(!/\b(insert into|update public\.)/.test(f.body), name);
    }
  });
});

describe('Worker ↔ schema.sql', () => {
  const dir = new URL('../server/api/src/', import.meta.url);
  const sources = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  const calls = [...sources.matchAll(/db\.call\('(\w+)',\s*\{([^}]*)\}/g)].map((m) => ({
    fn: m[1],
    args: [...m[2].matchAll(/\b(p_\w+)\s*:/g)].map((a) => a[1])
  }));

  test('Worker가 부르는 함수가 모두 있고 인자 이름이 같다', () => {
    assert.ok(calls.length >= 15, `찾은 호출 ${calls.length}개`);
    for (const c of calls) {
      const f = FNS.get(c.fn);
      assert.ok(f, `${c.fn} 정의가 없다`);
      assert.ok(c.fn.startsWith('fps_api_'), `${c.fn}: Worker는 fps_api_* 만 부른다`);
      assert.deepEqual([...c.args].sort(), [...f.args].sort(), c.fn);
    }
  });

  test('SQL의 fps_api_* 함수는 모두 Worker가 쓴다', () => {
    const used = new Set(calls.map((c) => c.fn));
    for (const name of API_FNS) assert.ok(used.has(name), `${name}을(를) 부르는 곳이 없다`);
  });
});

describe('마이그레이션 0004(캐릭터·이모트)', () => {
  const raw = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  const m1 = readFileSync(new URL('../supabase/migrations/0001_baseline.sql', import.meta.url), 'utf8');
  const m4 = readFileSync(new URL('../supabase/migrations/0004_characters.sql', import.meta.url), 'utf8');
  /** 그 파일 안의 함수 정의(첫 줄부터 '$$;'로 끝나는 줄까지) */
  const fn = (text, name) => {
    const lines = text.split(/\r?\n/);
    const from = lines.findIndex((l) => l.startsWith('create or replace function public.' + name + '('));
    assert.ok(from >= 0, name);
    let to = from;
    while (!/\$\$;\s*$/.test(lines[to])) to++;
    return lines.slice(from, to + 1);
  };
  const flat = (lines) => lines.join('\n').replace(/\s+/g, ' ');

  test('다시 정의하는 함수는 가격표·코인 값·프로필 저장 셋뿐이고, 새 함수는 fps_coin_only 하나다', () => {
    // 사본(schema.sql)에서 두 번 넘게 정의된 함수에는 앞 번호가 다시 정의한 것도 섞여 있다. 0004의 몫은 아래 made로 정확히 본다
    for (const name of ['fps_coin_price', 'fps_price_table', 'fps_save_profile']) assert.ok(redefined(raw).includes(name), name);
    // fps_coin_only는 0004가 처음 만들고 0006, 0013이 목록을 늘려 다시 정의한다
    assert.equal(raw.split('create or replace function public.fps_coin_only(').length - 1, 3, '0004에서 만들고 0006, 0013에서 다시 정의한다');
    const made = [...m4.matchAll(/^create or replace function public\.(\w+)\(/gm)].map((m) => m[1]).sort();
    assert.deepEqual(made, ['fps_coin_only', 'fps_coin_price', 'fps_price_table', 'fps_save_profile']);
    const body = m4.split(/\r?\n/).filter((l) => !l.trimStart().startsWith('--')).join('\n');
    assert.ok(!/\b(drop|truncate|delete from|alter table|create table)\b/i.test(body), '표와 데이터는 건드리지 않는다');
  });

  test('프로필 저장은 0001과 한 줄만 다르다: 코인 전용 물건을 모르는 물건처럼 버린다', () => {
    const before = fn(m1, 'fps_save_profile'), after = fn(m4, 'fps_save_profile');
    assert.equal(after.length, before.length, '줄 수가 같다');
    const changed = before.map((l, i) => [l, after[i]]).filter(([a, b]) => a !== b);
    assert.equal(changed.length, 1, JSON.stringify(changed));
    assert.equal(changed[0][0].trim(), 'if v_price is null then v_clamped := true; continue; end if;');
    assert.equal(changed[0][1].trim(), 'if v_price is null or public.fps_coin_only(v_item) then v_clamped := true; continue; end if;');
  });

  test('코인 값 함수는 이모트 목록만 늘었고, 가격표는 옛 값을 하나도 바꾸지 않았다', () => {
    const cb = flat(fn(m1, 'fps_coin_price')), ca = flat(fn(m4, 'fps_coin_price'));
    assert.equal(ca.replace(", 'heartPop', 'sitDown', 'airGuitar', 'shuffle'", ''), cb);
    const table = (text) => { const t = flat(fn(text, 'fps_price_table')); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); };
    const before = table(m1), after = table(m4);
    for (const [id, price] of Object.entries(before)) assert.equal(after[id], price, id);
    assert.deepEqual(Object.keys(after).filter((id) => !(id in before)).sort(),
      ['airGuitar', 'av_baekho', 'av_marksman', 'av_mech', 'av_medic', 'av_nova', 'av_pilot', 'av_specter', 'heartPop', 'shuffle', 'sitDown']);
  });

  test('fps_coin_only는 브라우저가 부를 수 없다', () => {
    assert.match(m4, /revoke all on function public\.fps_coin_only\(text\) from public, anon, authenticated;/);
    assert.ok(!/grant execute on function public\.fps_coin_only/.test(m4));
  });
});

describe('마이그레이션 0006(키가 다른 코인 전용 캐릭터)', () => {
  const m4 = readFileSync(new URL('../supabase/migrations/0004_characters.sql', import.meta.url), 'utf8');
  const m5 = readFileSync(new URL('../supabase/migrations/0006_height_characters.sql', import.meta.url), 'utf8');
  const body = (text) => text.split(/\r?\n/).filter((l) => !l.trimStart().startsWith('--')).join('\n');
  /** 그 파일 안의 함수 정의 한 개(공백을 한 칸으로 줄인 글) */
  const fnFlat = (text, name) => {
    const code = body(text);
    const from = code.indexOf(`create or replace function public.${name}(`);
    assert.ok(from >= 0, name);
    return code.slice(from, code.indexOf('$$;', code.indexOf('$$', from) + 2) + 3).replace(/\s+/g, ' ');
  };
  const table = (text) => { const t = fnFlat(text, 'fps_price_table'); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); };
  const coinOnly = (text) => fnFlat(text, 'fps_coin_only').match(/p_id in \(([^)]*)\)/)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));

  test('다시 정의하는 함수는 가격표와 코인 전용 목록 둘뿐이고, 표와 데이터는 건드리지 않는다', () => {
    const made = [...m5.matchAll(/^create or replace function public\.(\w+)\(/gm)].map((m) => m[1]).sort();
    assert.deepEqual(made, ['fps_coin_only', 'fps_price_table']);
    assert.ok(!/\b(drop|truncate|delete from|alter table|create table|update public)\b/i.test(body(m5)), '표와 데이터는 건드리지 않는다');
    assert.match(m5, /revoke all on function public\.fps_coin_only\(text\) from public, anon, authenticated;/);
    assert.ok(!/grant execute/.test(body(m5)), '권한을 새로 주지 않는다');
  });

  test('가격표는 새 캐릭터 3종만 늘었고 옛 값은 하나도 바꾸지 않았다. 값은 avatar-defs와 같다', () => {
    const before = table(m4), after = table(m5);
    for (const [id, price] of Object.entries(before)) assert.equal(after[id], price, id);
    assert.deepEqual(Object.keys(after).filter((id) => !(id in before)), ['av_gust', 'av_vector', 'av_titan']);
    for (const id of ['av_gust', 'av_vector', 'av_titan']) assert.equal(after[id], priceOf(id), id);
    assert.deepEqual([after.av_gust, after.av_vector, after.av_titan], [5200, 5400, 6400]);
  });

  test('코인 전용 목록은 옛 둘에 새 셋을 avatar-defs 순서대로 더한 것이다', () => {
    assert.deepEqual(coinOnly(m4), ['av_nova', 'av_baekho']);
    assert.deepEqual(coinOnly(m5), ['av_nova', 'av_gust', 'av_vector', 'av_baekho', 'av_titan']);
    assert.deepEqual(coinOnly(m5), AVATARS.filter((a) => a.coinOnly).map((a) => a.id).filter((id) => !id.startsWith('av_idol_')));
    assert.deepEqual(coinOnly(m5).filter((id) => !coinOnly(m4).includes(id)), ['av_gust', 'av_vector', 'av_titan']);
    // 머리 부분(인자, 반환형, 언어)은 0004와 같다
    const head = (text) => fnFlat(text, 'fps_coin_only').split('$$')[0];
    assert.equal(head(m5), head(m4));
  });
});

describe('마이그레이션 0013(무대 차림 코인 전용 캐릭터)', () => {
  const m6 = readFileSync(new URL('../supabase/migrations/0006_height_characters.sql', import.meta.url), 'utf8');
  const m13 = readFileSync(new URL('../supabase/migrations/0013_idol_characters.sql', import.meta.url), 'utf8');
  const m1 = readFileSync(new URL('../supabase/migrations/0001_baseline.sql', import.meta.url), 'utf8');
  const body = (text) => text.split(/\r?\n/).filter((l) => !l.trimStart().startsWith('--')).join('\n');
  const fnFlat = (text, name) => {
    const code = body(text);
    const from = code.indexOf(`create or replace function public.${name}(`);
    assert.ok(from >= 0, name);
    return code.slice(from, code.indexOf('$$;', code.indexOf('$$', from) + 2) + 3).replace(/\s+/g, ' ');
  };
  const table = (text) => { const t = fnFlat(text, 'fps_price_table'); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); };
  const coinOnly = (text) => fnFlat(text, 'fps_coin_only').match(/p_id in \(([^)]*)\)/)[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
  const NEW = ['av_idol_m', 'av_idol_f'];

  test('다시 정의하는 함수는 가격표, 코인 전용 목록, 가진 물건 상한 셋뿐이고 표와 데이터는 건드리지 않는다', () => {
    const made = [...m13.matchAll(/^create or replace function public\.(\w+)\(/gm)].map((m) => m[1]).sort();
    assert.deepEqual(made, ['fps_coin_only', 'fps_owned_ok', 'fps_price_table']);
    assert.ok(!/\b(drop|truncate|delete from|alter table|create table|update public)\b/i.test(body(m13)), '표와 데이터는 건드리지 않는다');
    assert.match(m13, /revoke all on function public\.fps_coin_only\(text\) from public, anon, authenticated;/);
    assert.match(m13, /revoke all on function public\.fps_owned_ok\(jsonb\) from public, anon, authenticated;/);
    assert.ok(!/grant execute/.test(body(m13)), '권한을 새로 주지 않는다');
  });

  test('가격표는 새 캐릭터 2종만 늘었고 옛 값은 하나도 바꾸지 않았다. 값은 avatar-defs와 같다', () => {
    const before = table(m6), after = table(m13);
    for (const [id, price] of Object.entries(before)) assert.equal(after[id], price, id);
    assert.deepEqual(Object.keys(after).filter((id) => !(id in before)), NEW);
    for (const id of NEW) assert.equal(after[id], priceOf(id), id);
    assert.deepEqual(NEW.map((id) => after[id]), [6900, 6900]);
  });

  test('코인 전용 목록은 0006의 다섯에 새 둘을 avatar-defs 순서대로 더한 것이다', () => {
    assert.deepEqual(coinOnly(m13), AVATARS.filter((a) => a.coinOnly).map((a) => a.id));
    assert.deepEqual(coinOnly(m13), [...coinOnly(m6), ...NEW]);
    const head = (text) => fnFlat(text, 'fps_coin_only').split('$$')[0];
    assert.equal(head(m13), head(m6));
  });

  test('가진 물건 상한은 0001과 숫자 하나(64 → 96)만 다르다', () => {
    assert.equal(fnFlat(m13, 'fps_owned_ok').replace('> 96 then', '> 64 then'), fnFlat(m1, 'fps_owned_ok'));
    assert.match(m13, /insert into public\.fps_schema_migrations \(version, name\) values \(13, 'idol_characters'\) on conflict \(version\) do nothing;\s*$/);
  });
});
