/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 랭킹 마이그레이션(supabase/migrations/0010_ranking.sql)의 약속을 글자로 검사한다(RPC 계약 시험).
 *          읽기 함수 둘(fps_rank_top, fps_rank_me)만 플레이어(anon, authenticated)에게 열리고, 콘솔 함수 둘은 관리자 확인을 맨 먼저 하고 authenticated에게만,
 *          안에서 쓰는 함수는 아무에게도 열리지 않는가, 표 셋과 보기는 RLS를 켜고 직접 권한이 없는가, 순위표가 등수, 닉네임, 점수, 판 수만 내보내는가,
 *          서명한 결과(fps_match_results)만 세고 브라우저 전적(stats)을 읽지 않는가, 랭킹 오류가 결과 저장을 막지 않는가, 숫자 규칙, 번호 10을 본다.
 *          지우는 문장이 없는가(되돌리기는 'none' 표시), 처음부터 다시 세는 SQL은 파일이 아니라 docs/RANKING_SOP.md에만 있는가도 본다.
 *          실제 Postgres 17(PGlite)에서 0001~0010을 돌려 본 결과는 docs/RANKING_PLAN.md 6절과 docs/RANKING_SOP.md에 적었다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RESERVED, recordLine } from '../tools/check-migrations.mjs';

const SQL = readFileSync(new URL('../supabase/migrations/0010_ranking.sql', import.meta.url), 'utf8');
const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const code = SQL.replace(/--[^\n]*/g, '');

/** create or replace function public.<name>(...) ... $$ 본문 $$ → [{ name, args, head, body }] */
function functions(text) {
  const out = [];
  const re = /create or replace function public\.([a-z_]+)\(([^)]*(?:\([^)]*\)[^)]*)*)\)([\s\S]*?)\$\$([\s\S]*?)\$\$/g;
  let m;
  while ((m = re.exec(text))) out.push({ name: m[1], args: m[2], head: m[3], body: m[4] });
  return out;
}
const FNS = functions(code);
const byName = (n) => FNS.find((f) => f.name === n);
/** 플레이어(브라우저, 공개 키)가 부르는 읽기 함수 */
const PLAYER_RPC = ['fps_rank_top', 'fps_rank_me'];
/** 운영 콘솔(로그인한 관리자)이 부르는 함수 */
const ADMIN_RPC = ['fps_admin_rank_list', 'fps_admin_rank_mark'];
/** 안에서만 쓰는 함수(트리거 포함). 처음부터 다시 세기는 함수가 아니라 docs/RANKING_SOP.md의 SQL이다 */
const INTERNAL = ['fps_rank_rules', 'fps_rank_board', 'fps_rank_int', 'fps_rank_ms', 'fps_rank_period', 'fps_rank_add', 'fps_rank_ingest',
  'fps_rank_on_result'];
const TABLES = ['fps_rank_entries', 'fps_rank_scores', 'fps_rank_marks'];
const grantsTo = (name) => [...code.matchAll(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to ([a-z_, ]+);`, 'g'))].map((m) => m[1].trim());
const revokedFrom = (name) => {
  const m = new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from ([a-z_, ]+);`).exec(code);
  return m ? m[1].split(',').map((s) => s.trim()).sort() : [];
};

describe('0010_ranking.sql: 함수와 권한', () => {
  test('함수 목록이 예상과 같다(새 함수가 생기면 이 시험도 고친다)', () => {
    assert.deepEqual(FNS.map((f) => f.name).sort(), [...PLAYER_RPC, ...ADMIN_RPC, ...INTERNAL].sort());
  });

  test('읽기 둘은 플레이어(anon, authenticated)에게, 콘솔 둘은 authenticated에게만, 나머지는 아무에게도 열리지 않는다', () => {
    for (const name of PLAYER_RPC) {
      assert.deepEqual(revokedFrom(name), ['public'], `${name}: 먼저 public을 닫는다`);
      assert.deepEqual(grantsTo(name), ['anon, authenticated'], name);
    }
    for (const name of ADMIN_RPC) {
      assert.deepEqual(revokedFrom(name), ['anon', 'authenticated', 'public'], name);
      assert.deepEqual(grantsTo(name), ['authenticated'], name);
    }
    for (const name of INTERNAL) {
      assert.deepEqual(revokedFrom(name), ['anon', 'authenticated', 'public'], `${name}: 닫힘`);
      assert.deepEqual(grantsTo(name), [], `${name}: 열지 않는다`);
    }
  });

  test('콘솔 함수는 첫 줄에서 관리자 확인(0005의 fps_admin_guard: 관리자 표 + aal2)을 한다', () => {
    for (const name of ADMIN_RPC) assert.match(byName(name).body, /^\s*declare\s+v_uid uuid := public\.fps_admin_guard\(\);/, name);
  });

  test('security definer는 플레이어, 콘솔 함수뿐이고 모두 search_path를 고정한다. 모든 함수가 search_path를 고정한다', () => {
    const definers = FNS.filter((f) => /security definer/.test(f.head)).map((f) => f.name).sort();
    assert.deepEqual(definers, [...PLAYER_RPC, ...ADMIN_RPC].sort());
    for (const f of FNS) assert.match(f.head, /set search_path = public, extensions/, f.name);
  });

  test('순위표(fps_rank_top)는 등수, 닉네임, 점수, 판 수만 내보낸다', () => {
    const body = byName('fps_rank_top').body;
    const rows = [...body.matchAll(/jsonb_build_object\('rank'[^)]*\)/g)].map((m) => m[0]);
    assert.deepEqual(rows, ["jsonb_build_object('rank', t.rank, 'name', t.name, 'score', t.score, 'score2', t.score2, 'matches', t.matches)"]);
    assert.ok(!/token|'playerId'|'linked'|points|email|provider|subject/i.test(body), '토큰, 회원 번호, 연결, 포인트, 이메일 없음');
    assert.match(body, /where v\.period = p_period and v\.period_key = v_key and v\.board = p_board and v\.shown/, '보이는 줄만');
    assert.match(body, /limit v_limit/, '위에서 N줄만 읽는다');
  });

  test('내 순위(fps_rank_me)는 내 기기 토큰으로만 묻고 남의 이름이나 번호를 내보내지 않는다', () => {
    const f = byName('fps_rank_me');
    assert.match(f.args, /^p_token text, p_board text, p_period text default 'week'$/);
    assert.match(f.body, /v_hash text := public\.fps_token_hash\(p_token\);/);
    assert.match(f.body, /if v_hash is null then return jsonb_build_object\('ok', false, 'error', 'TOKEN_INVALID'\)/);
    const last = f.body.slice(f.body.lastIndexOf('return jsonb_build_object('));
    assert.deepEqual([...last.matchAll(/'(\w+)', /g)].map((m) => m[1]),
      ['ok', 'status', 'linked', 'board', 'period', 'key', 'minMatches', 'rank', 'need', 'score', 'score2', 'matches', 'wins', 'kills', 'bestStage'], '내보내는 칸');
    assert.ok(!/'name'|'playerId'|'points'/.test(f.body), '이름, 회원 번호, 포인트를 내보내지 않는다');
  });

  test('서명한 결과(fps_match_results)만 센다: 브라우저 전적(stats)이나 포인트를 읽지 않는다', () => {
    const ingest = byName('fps_rank_ingest').body;
    assert.match(ingest, /from public\.fps_match_results m where m\.result_id = p_result_id/);
    assert.ok(!/\bstats\b|\.points\b|fps_save_profile/.test(code), '전적, 포인트를 쓰지 않는다');
    assert.match(code, /create or replace trigger fps_rank_on_result after insert on public\.fps_match_results\s+for each row execute function public\.fps_rank_on_result\(\);/);
  });

  test('랭킹 오류는 결과 저장을 막지 않는다(트리거가 삼키고 경고만), 같은 결과는 한 번만 센다', () => {
    const trg = byName('fps_rank_on_result').body;
    assert.match(trg, /begin\s+perform public\.fps_rank_ingest\(new\.result_id\);\s+exception when others then\s+raise warning/);
    assert.match(trg, /return null;/);
    assert.match(code, /primary key \(result_id, player_id\)/);
    assert.match(byName('fps_rank_ingest').body, /on conflict \(result_id, player_id\) do nothing;\s+if not found or v_skip is not null then continue; end if;/);
  });

  test('부정 방지 규칙 숫자(회원 2명, 60초, 하루 30판, 주간 3판, 시즌 10판, 빠른 킬 15킬 1분 10킬)', () => {
    const rules = byName('fps_rank_rules').body;
    for (const want of ["'minMatches', jsonb_build_object('week', 3, 'season', 10)", "'dailyMatches', 30", "'minPlayers', 2", "'minSeconds', 60",
      "'fastKills', 15", "'fastPerMinute', 10", "'seasonStart', '2026-11-30T00:00:00+09:00'", "'seasonDays', 42", "'maxLimit', 100"]) {
      assert.ok(rules.includes(want), want);
    }
    const ingest = byName('fps_rank_ingest').body;
    assert.match(ingest, /count\(distinct public\.fps_player_id\(x\.e ->> 'tokenHash'\)\)/, '회원 수는 결과에 든 회원(겹치지 않게)으로 센다');
    assert.match(ingest, /e\.day_kst = v_day and e\.skip is null\) >= \(v_rules ->> 'dailyMatches'\)::int/, '하루 상한은 그날 센 판으로');
    assert.match(code, /not exists \(select 1 from public\.fps_rank_marks k where k\.player_id = s\.player_id and k\.state = 'excluded'\)\) as shown/, '운영자가 뺀 사람은 보이지 않는다');
    assert.match(code, /exists \(select 1 from public\.fps_identities i where i\.player_id = s\.player_id\)\s+and not exists/, '로그인(구글, 카카오 연결)한 회원만 보인다');
  });

  test('종목: 개인전, 팀전(팀전과 폭파 미션), 좀비만. 나머지 모드는 넣지 않는다', () => {
    assert.match(byName('fps_rank_board').body, /when p_mode = 'ffa' then 'ffa' when p_mode in \('team', 'bomb'\) then 'team' when p_mode = 'zombie' then 'zombie' end/);
  });

  test('되돌리기는 줄을 지우지 않고 none으로 표시한다. 순위와 콘솔의 표시 목록은 none을 표시 없음으로 본다', () => {
    const mark = byName('fps_admin_rank_mark').body;
    assert.match(mark, /update public\.fps_rank_marks k set state = 'none', reason = null, by_uid = v_uid, by_email = v_email, updated_at = now\(\)\s+where k\.player_id = p_player_id and k\.state <> 'none';/);
    assert.match(code, /state text not null check \(state in \('excluded', 'trusted', 'none'\)\)/);
    assert.match(code, /\(select k\.state from public\.fps_rank_marks k where k\.player_id = s\.player_id and k\.state <> 'none'\) as mark/);
    assert.match(byName('fps_admin_rank_list').body, /from public\.fps_rank_marks where state <> 'none' order by updated_at desc limit 100/);
  });

  test('기간 함수는 returns record를 적는다(OUT 칸만 있으면 다른 시험의 함수 읽기가 다음 함수 본문까지 읽는다)', () => {
    assert.match(code, /out period_key text, out starts_at timestamptz, out ends_at timestamptz\) returns record\s+language plpgsql stable/);
    assert.ok(!/insert into|update public\./.test(byName('fps_rank_period').body), 'stable 함수는 쓰지 않는다');
  });
});

describe('0010_ranking.sql: 표', () => {
  test('표 셋은 RLS를 켜고 모든 직접 권한을 닫는다. 보기도 닫는다. 정책과 grant는 없다(함수로만 연다)', () => {
    for (const t of TABLES) {
      assert.match(code, new RegExp(`alter table public\\.${t} enable row level security;`), t);
      assert.match(code, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated;`), t);
      assert.ok(!new RegExp(`grant [^;]* on (table )?public\\.${t}\\b`).test(code), `${t}: grant 없음`);
    }
    assert.match(code, /create or replace view public\.fps_rank_rows with \(security_invoker = true\)/);
    assert.match(code, /revoke all on public\.fps_rank_rows from public, anon, authenticated;/);
    assert.ok(!/create policy/i.test(code), '정책 없음');
  });

  test('순위 순서 인덱스가 읽는 순서와 같다(무거운 집계 없이 위에서 N줄)', () => {
    assert.match(code, /create index if not exists fps_rank_scores_order_idx on public\.fps_rank_scores \(period, period_key, board, score desc, score2 desc, reached_at, player_id\);/);
    assert.match(byName('fps_rank_top').body, /order by v\.score desc, v\.score2 desc, v\.reached_at, v\.player_id\s+limit v_limit/);
  });

  test('여러 번 실행해도 안전하다(if not exists, create or replace, 채우기는 이미 센 결과를 건너뜀)', () => {
    for (const m of code.matchAll(/create (table|index) (?!if not exists)/g)) assert.fail(`if not exists 없음: ${m[0]}`);
    assert.ok(!/\bdrop (table|view|function)\b/.test(code), '지우는 문장이 없다');
    assert.ok(!/\b(truncate|delete from)\b/i.test(code), '표를 비우거나 줄을 지우는 문장이 없다(되돌리기도 표시만 바꾼다)');
    assert.match(code, /do \$\$\s+declare\s+v_id text;\s+begin\s+for v_id in select m\.result_id from public\.fps_match_results m order by m\.ended_at, m\.result_id loop\s+perform public\.fps_rank_ingest\(v_id\);/, '다시 실행하면 놓친 결과를 끝난 순서대로 센다');
  });
});

describe('0010_ranking.sql: 번호', () => {
  test('맨 끝에 번호 10을 남기고 schema.sql에 그대로 들어 있다', () => {
    assert.ok(SQL.trimEnd().endsWith(recordLine(10, 'ranking')));
    assert.ok(SCHEMA.includes('create or replace function public.fps_rank_top(p_board text'));
    assert.ok(SCHEMA.includes(recordLine(10, 'ranking')));
  });

  test('0008(칭호)과 0009(친구)가 main에 들어와 예약이 없고, schema.sql 사본은 0008, 0009, 0010 순서다', () => {
    assert.ok(!(8 in RESERVED) && !(9 in RESERVED), '0008_titles.sql, 0009_friends.sql이 있으니 예약을 지웠다');
    const at8 = SCHEMA.indexOf(recordLine(8, 'titles'));
    const at9 = SCHEMA.indexOf(recordLine(9, 'friends'));
    const at10 = SCHEMA.indexOf(recordLine(10, 'ranking'));
    assert.ok(at8 > 0 && at9 > at8 && at10 > at9, '0008 다음에 0009, 그 다음에 0010');
  });
});
