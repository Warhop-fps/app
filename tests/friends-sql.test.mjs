/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 친구 마이그레이션(supabase/migrations/0009_friends.sql)의 계약을 글자로 검사한다.
 *          표는 RLS를 켜고 권한을 모두 회수했는가, 브라우저가 부르는 함수 6개만 anon, authenticated에게 열리고 security definer와 search_path를 갖는가,
 *          모든 함수가 기기 토큰으로 본인을 먼저 찾는가(남의 목록을 읽을 길이 없다), 돌려주는 칸이 닉네임, 캐릭터, 뭉갠 최근 접속, 친구 코드뿐인가,
 *          차단당한 쪽은 요청할 수 없고 차단을 알 수 없는가, 요청 상한과 한도가 브라우저 상수와 같은가, 0008(칭호)의 fps_get_profile을 덮어쓰지 않는가를 본다.
 *          같은 답을 내는 가짜 서버(tools/qa/fake-friends.mjs)의 동작은 tests/friends.test.mjs가 본다. 실제 Postgres에서 돌린 결과는 docs/FRIENDS_SOP.md에 적었다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CODE_CHARS, FRIEND_CODE_RE, FRIEND_LIMITS, SEEN_CAP_MIN } from '../js/account/friends.js';
import { recordLine } from '../tools/check-migrations.mjs';

const SQL = readFileSync(new URL('../supabase/migrations/0009_friends.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const code = SQL.replace(/--[^\n]*/g, '');

/** create or replace function public.<name>(...) ... $$ 본문 $$ → [{ name, args, head, body }] */
function functions(text) {
  const out = [];
  const re = /create or replace function public\.([a-z_]+)\(([^)]*)\)([\s\S]*?)\$\$([\s\S]*?)\$\$/g;
  let m;
  while ((m = re.exec(text))) out.push({ name: m[1], args: m[2], head: m[3], body: m[4] });
  return out;
}
const FNS = functions(code);
const byName = (n) => FNS.find((f) => f.name === n);
/** 브라우저(anon 키)가 부르는 함수와 인자 타입 */
const RPC = {
  fps_friend_code: 'text',
  fps_friend_request: 'text, text',
  fps_friend_respond: 'text, text, boolean',
  fps_friend_remove: 'text, text',
  fps_friend_block: 'text, text',
  fps_friend_list: 'text'
};
/** 함수 안에서만 쓰는 것 */
const INTERNAL = {
  fps_friend_new_code: '',
  fps_friend_code_of: 'bigint',
  fps_friend_norm_code: 'text',
  fps_friend_rate_ok: 'text, int, interval',
  fps_friend_seen_min: 'timestamptz',
  fps_friend_avatar: 'jsonb',
  fps_friend_count: 'bigint',
  fps_friend_lock: 'bigint, bigint'
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const grants = (name) => [...code.matchAll(new RegExp(`grant execute on function public\\.${name}\\(([^)]*)\\) to ([a-z_, ]+);`, 'g'))];
const revokes = (name) => [...code.matchAll(new RegExp(`revoke all on function public\\.${name}\\(([^)]*)\\) from ([a-z_, ]+);`, 'g'))];

/** jsonb_build_object( ... ) 호출마다 키(짝수 번째 인자) 목록. 괄호와 따옴표 안의 쉼표는 나누지 않는다 */
function objectKeys(text) {
  const out = [];
  const re = /jsonb_build_object\(/g;
  let m;
  while ((m = re.exec(text))) {
    const args = [];
    let depth = 0, quote = false, cur = '';
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const ch = text[i];
      if (quote) { cur += ch; if (ch === "'") quote = false; continue; }
      if (ch === "'") { quote = true; cur += ch; continue; }
      if (ch === '(') depth++;
      if (ch === ')') { if (depth === 0) { args.push(cur.trim()); break; } depth--; }
      if (ch === ',' && depth === 0) { args.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    out.push(args.filter((_, i) => i % 2 === 0));
  }
  return out;
}

describe('0009_friends.sql: 표', () => {
  test('두 표 모두 RLS를 켜고 모든 권한을 회수한다. 정책도, 표 권한을 주는 문장도 없다', () => {
    for (const table of ['fps_friend_codes', 'fps_friends']) {
      assert.match(code, new RegExp(`alter table public\\.${table} enable row level security;`), table);
      assert.match(code, new RegExp(`revoke all on public\\.${table} from public, anon, authenticated;`), table);
    }
    assert.doesNotMatch(code, /create policy/i);
    assert.doesNotMatch(code, /grant\s+(select|insert|update|delete|all)[^;]*\son\s+(table\s+)?public\.fps_friend/i);
  });

  test('친구 코드 모양은 표 검사, 서버 코드 만들기, 브라우저 정규식이 모두 같다(헷갈리는 0, O, 1, I, L 없음)', () => {
    const check = /code text not null unique check \(code ~ '([^']+)'\)/.exec(code);
    assert.ok(check, '표 검사');
    assert.equal(check[1], FRIEND_CODE_RE.source);
    assert.match(byName('fps_friend_new_code').body, new RegExp(`v_chars constant text := '${CODE_CHARS}';`));
    assert.match(byName('fps_friend_new_code').body, /% 31\) \+ 1/);
    assert.equal(CODE_CHARS.length, 31);
    assert.doesNotMatch(CODE_CHARS, /[01OIL]/);
  });

  test('fps_players에는 최근 접속 칸 하나만 더한다', () => {
    const alters = [...code.matchAll(/alter table public\.fps_players ([^;]+);/g)].map((m) => m[1]);
    assert.deepEqual(alters, ['add column if not exists last_seen_at timestamptz']);
  });
});

describe('0009_friends.sql: 함수와 권한', () => {
  test('함수 목록이 예상과 같다(새 함수가 생기면 이 시험도 고친다)', () => {
    assert.deepEqual(FNS.map((f) => f.name).sort(), [...Object.keys(RPC), ...Object.keys(INTERNAL)].sort());
  });

  test('0008(칭호, 훈장)이 다시 정의하는 fps_get_profile을 건드리지 않는다', () => {
    assert.doesNotMatch(code, /fps_get_profile/);
  });

  test('브라우저 함수는 security definer, search_path를 갖고 public에서 회수한 뒤 anon, authenticated에게만 연다', () => {
    for (const [name, args] of Object.entries(RPC)) {
      const f = byName(name);
      assert.match(f.head, /language plpgsql security definer set search_path = public, extensions as $/, name);
      assert.deepEqual(revokes(name).map((m) => [m[1], m[2]]), [[args, 'public']], name);
      assert.deepEqual(grants(name).map((m) => [m[1], m[2]]), [[args, 'anon, authenticated']], name);
    }
  });

  test('내부 함수는 security definer가 아니고 누구에게도 열리지 않는다', () => {
    for (const [name, args] of Object.entries(INTERNAL)) {
      const f = byName(name);
      assert.doesNotMatch(f.head, /security definer/, name);
      assert.match(f.head, /set search_path = public, extensions as $/, name);
      assert.deepEqual(revokes(name).map((m) => [m[1], m[2]]), [[args, 'public, anon, authenticated']], name);
      assert.equal(grants(name).length, 0, name);
    }
  });

  test('모든 브라우저 함수는 기기 토큰으로 본인을 먼저 찾는다(남을 가리키는 인자는 친구 코드뿐)', () => {
    for (const name of Object.keys(RPC)) {
      const f = byName(name);
      assert.match(f.args, /^p_token text\b/, `${name}: 첫 인자는 기기 토큰`);
      assert.doesNotMatch(f.args, /bigint|p_player|p_name/, `${name}: 내부 번호나 닉네임으로 남을 가리키지 않는다`);
      assert.match(f.body, /v_hash text := public\.fps_token_hash\(p_token\);/, name);
      const tokenAt = f.body.indexOf("if v_hash is null then return jsonb_build_object('ok', false, 'error', 'TOKEN_INVALID'); end if;");
      const meAt = f.body.indexOf('v_me := public.fps_player_id(v_hash);');
      const nfAt = f.body.indexOf("if v_me is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); end if;");
      assert.ok(tokenAt >= 0 && meAt > tokenAt && nfAt > meAt, `${name}: 토큰 → 본인 → 없으면 NOT_FOUND 순서`);
      // 본인을 찾기 전에는 표를 읽거나 쓰지 않는다
      const before = f.body.slice(0, nfAt);
      assert.doesNotMatch(before, /\b(insert|update|delete)\b|from public\.fps_friend/, `${name}: 본인 확인 전에 표를 건드리지 않는다`);
    }
  });
});

describe('0009_friends.sql: 돌려주는 칸', () => {
  test('어느 함수도 토큰, 포인트, 계정 연결, 내부 번호를 돌려주지 않는다(jsonb 키 전체가 허용 목록 안)', () => {
    const allowed = new Set(["'ok'", "'error'", "'status'", "'code'", "'friends'", "'incoming'", "'outgoing'", "'blocked'", "'name'", "'avatar'", "'seenMin'"]);
    const keys = objectKeys(code).flat();
    assert.ok(keys.length > 20);
    for (const k of keys) assert.ok(allowed.has(k), `허용하지 않은 키: ${k}`);
  });

  test('목록 줄의 칸: 친구 넷, 받은 요청과 보낸 요청 셋, 차단 둘', () => {
    const list = byName('fps_friend_list').body;
    const shapes = objectKeys(list).map((ks) => ks.join(','));
    assert.deepEqual(shapes, [
      "'ok','error'", "'ok','error'",
      "'ok','code','friends','incoming','outgoing','blocked'",
      "'code','name','avatar','seenMin'",
      "'code','name','avatar'",
      "'code','name','avatar'",
      "'code','name'"
    ]);
    // 안쪽 질의가 고르는 칸: 친구 코드, 닉네임(정렬 키 포함), 캐릭터, 뭉갠 최근 접속, 정렬용 시각뿐
    const picks = [...list.matchAll(/select (c\.code, [^\n]+)\n\s+from public\.fps_friends f/g)].map((m) => m[1]);
    assert.deepEqual(picks, [
      'c.code, p.name, p.name_key, public.fps_friend_avatar(p.loadout) as avatar, public.fps_friend_seen_min(p.last_seen_at) as seen',
      'c.code, p.name, p.name_key, public.fps_friend_avatar(p.loadout) as avatar, f.created_at as at',
      'c.code, p.name, p.name_key, public.fps_friend_avatar(p.loadout) as avatar, f.created_at as at',
      'c.code, p.name, p.name_key, f.updated_at as at'
    ]);
    assert.doesNotMatch(list, /p\.(points|token_hash|owned|stats|secrets|provider|email)\b/, '목록 질의가 민감한 칸을 읽지 않는다');
  });

  test('목록은 내 줄만 읽고, 나를 차단한 사람은 어디에도 넣지 않는다', () => {
    const list = byName('fps_friend_list').body;
    const wheres = [...list.matchAll(/where \(f\.a_id = v_me or f\.b_id = v_me\) and ([^\n]+)/g)].map((m) => m[1].trim());
    assert.deepEqual(wheres, [
      "f.status = 'accepted'",
      "f.status = 'pending' and f.requested_by <> v_me",
      "f.status = 'pending' and f.requested_by = v_me",
      "f.status = 'blocked' and (f.requested_by is null or f.requested_by = v_me)"
    ]);
  });

  test('최근 접속은 목록을 읽을 때 5분에 한 번까지 적고, 30일에서 멈춘다', () => {
    const list = byName('fps_friend_list').body;
    assert.match(list, /update public\.fps_players set last_seen_at = now\(\)\s+where id = v_me and \(last_seen_at is null or last_seen_at < now\(\) - interval '5 minutes'\);/);
    assert.equal((code.match(/set last_seen_at/g) || []).length, 1, '다른 함수는 최근 접속을 적지 않는다');
    assert.match(byName('fps_friend_seen_min').body, new RegExp(`least\\(\\(x\\.m / 1440\\) \\* 1440, ${SEEN_CAP_MIN}\\)`));
  });
});

describe('0009_friends.sql: 차단과 한도', () => {
  test('요청: 내가 막았으면 BLOCKED, 상대가 나를 막았으면 코드가 없는 것처럼 CODE_NOT_FOUND', () => {
    assert.match(byName('fps_friend_request').body, new RegExp(esc(
      "if v_row.status = 'blocked' then\n" +
      "      if v_row.requested_by is null or v_row.requested_by = v_me then\n" +
      "        return jsonb_build_object('ok', false, 'error', 'BLOCKED');\n" +
      '      end if;\n' +
      "      return jsonb_build_object('ok', false, 'error', 'CODE_NOT_FOUND');\n" +
      '    end if;')));
  });

  test('차단당한 쪽은 차단 줄을 지울 수 없다(풀기는 차단한 사람만, 서로 차단이면 내 몫만)', () => {
    const body = byName('fps_friend_remove').body;
    assert.match(body, /if v_row\.requested_by is null then\s+update public\.fps_friends set requested_by = v_them/);
    assert.match(body, /if v_row\.requested_by <> v_me then return jsonb_build_object\('ok', false, 'error', 'FRIEND_NOT_FOUND'\); end if;/);
  });

  test('받은 요청에 답하는 것은 받은 사람만(보낸 사람이 상대여야 한다)', () => {
    assert.match(byName('fps_friend_respond').body, /v_row\.status <> 'pending' or v_row\.requested_by is distinct from v_them then\s+return jsonb_build_object\('ok', false, 'error', 'REQUEST_NOT_FOUND'\);/);
  });

  test('요청 상한(1분 6번, 하루 40번, IP 한 시간 200번)은 코드를 찾기 전에 센다. 차단은 1분 20번', () => {
    const req = byName('fps_friend_request').body;
    const lookup = req.indexOf('select c.player_id into v_them');
    const limits = [
      "public.fps_friend_rate_ok('friend_req_min:' || v_me, 6, interval '1 minute')",
      "public.fps_friend_rate_ok('friend_req_day:' || v_me, 40, interval '1 day')",
      "public.fps_rate_ok('friend_req', 200, interval '1 hour')"
    ];
    let last = -1;
    for (const l of limits) {
      const at = req.indexOf(l);
      assert.ok(at > last && at < lookup, l);
      last = at;
    }
    const blk = byName('fps_friend_block').body;
    const at = blk.indexOf("public.fps_friend_rate_ok('friend_block_min:' || v_me, 20, interval '1 minute')");
    assert.ok(at > 0 && at < blk.indexOf('select c.player_id into v_them'));
  });

  test('한도 숫자가 브라우저 상수(FRIEND_LIMITS)와 같다', () => {
    const req = byName('fps_friend_request').body;
    // 상대 요청을 수락으로 볼 때 두 번(나, 상대), 새 요청일 때 두 번(나, 상대)
    assert.equal((req.match(new RegExp(`fps_friend_count\\(v_(me|them)\\) >= ${FRIEND_LIMITS.friends}\\b`, 'g')) || []).length, 4);
    assert.match(req, new RegExp(`f\\.requested_by = v_me\\) >= ${FRIEND_LIMITS.outgoing} then\\s+return jsonb_build_object\\('ok', false, 'error', 'OUTGOING_FULL'\\)`));
    assert.match(req, new RegExp(`f\\.requested_by <> v_them\\) >= ${FRIEND_LIMITS.incoming} then\\s+return jsonb_build_object\\('ok', false, 'error', 'TARGET_FULL'\\)`));
    assert.match(byName('fps_friend_respond').body, new RegExp(`fps_friend_count\\(v_me\\) >= ${FRIEND_LIMITS.friends}`));
    assert.match(byName('fps_friend_block').body, new RegExp(`\\) >= ${FRIEND_LIMITS.blocked} then\\s+return jsonb_build_object\\('ok', false, 'error', 'BLOCK_FULL'\\)`));
  });

  test('끝난 관계는 지우지 않고 비운다(none). 빈 줄은 없는 줄과 같고 다음 요청과 차단이 다시 쓴다', () => {
    assert.doesNotMatch(code, /\b(delete from|truncate)\b/i, '마이그레이션에는 delete 문을 쓰지 않는다');
    assert.match(code, /status text not null check \(status in \('none', 'pending', 'accepted', 'blocked'\)\)/);
    const emptied = /update public\.fps_friends set status = 'none', requested_by = null, updated_at = now\(\) where a_id = v_a and b_id = v_b;/;
    assert.match(byName('fps_friend_respond').body, emptied, '거절');
    assert.match(byName('fps_friend_remove').body, emptied, '삭제, 취소, 풀기');
    assert.match(byName('fps_friend_remove').body, /if not found or v_row\.status = 'none' then return jsonb_build_object\('ok', false, 'error', 'FRIEND_NOT_FOUND'\);/);
    assert.match(byName('fps_friend_request').body, /if found and v_row\.status <> 'none' then/);
    assert.match(byName('fps_friend_request').body, /on conflict \(a_id, b_id\) do update set status = 'pending', requested_by = v_me, created_at = now\(\), updated_at = now\(\)\s+where public\.fps_friends\.status = 'none';/);
    const blk = byName('fps_friend_block').body;
    const full = blk.indexOf("'BLOCK_FULL'");
    assert.ok(blk.indexOf("set requested_by = null") > full && blk.indexOf("set status = 'blocked', requested_by = v_me") > full, '새로 막는 모든 경우가 한도 뒤에 있다');
  });

  test('두 사람의 줄은 번호 순서로 잠근 뒤 고친다(동시에 서로 요청해도 한 줄)', () => {
    for (const name of ['fps_friend_request', 'fps_friend_respond', 'fps_friend_remove', 'fps_friend_block']) {
      const body = byName(name).body;
      const lock = body.indexOf('perform public.fps_friend_lock(v_a, v_b);');
      const read = body.indexOf('select * into v_row from public.fps_friends f where f.a_id = v_a and f.b_id = v_b for update;');
      assert.ok(lock > 0 && read > lock, name);
    }
    assert.match(code, /check \(a_id < b_id\)/);
  });
});

describe('0009_friends.sql: 번호와 사본', () => {
  test('맨 끝 문장이 9번 기록이고, 저장소에 있는 0008(칭호) 다음에 실행한다', () => {
    const lines = SQL.trim().split('\n');
    assert.equal(lines[lines.length - 1], recordLine(9, 'friends'));
    assert.ok(existsSync(new URL('../supabase/migrations/0008_titles.sql', import.meta.url)), '0008_titles.sql이 있다');
    assert.match(SQL, /0008\(칭호\) 다음에 실행한다/);
  });

  test('schema.sql 사본에 0009가 0008 뒤에 들어 있고, 마지막 fps_get_profile은 0008의 것(honors)이다', () => {
    assert.ok(SCHEMA.includes('create or replace function public.fps_friend_list(p_token text) returns jsonb'));
    const at8 = SCHEMA.indexOf(recordLine(8, 'titles'));
    const at9 = SCHEMA.indexOf(recordLine(9, 'friends'));
    assert.ok(at8 > 0 && at9 > at8, '0008 기록 줄 뒤에 0009 기록 줄');
    const last = SCHEMA.lastIndexOf('create or replace function public.fps_get_profile(');
    assert.ok(last > 0 && last < at8, '마지막 fps_get_profile 정의는 0008 안에 있다(0009는 다시 정의하지 않는다)');
    assert.match(SCHEMA.slice(last, SCHEMA.indexOf('$$;', last)), /'honors', v\.honors/);
  });
});
