/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 마이그레이션(supabase/migrations/0005_admin_console.sql)의 권한 규칙을 글자로 검사한다.
 *          콘솔이 부르는 함수는 모두 관리자 확인(fps_admin_guard: 관리자 표 + aal2)을 맨 먼저 하고, authenticated에게만 열리고 anon에게는 닫혀 있는가,
 *          내부 함수는 아무에게도 열리지 않는가, 관리 기록 표는 넣기만 되고(고치기·지우기 트리거로 막음) 직접 읽기·쓰기 권한·정책이 없는가,
 *          예약 번호 0004를 건너뛰어도 검사가 통과하는가를 본다. 실제 Postgres에서 돌려 본 결과는 docs/ADMIN_CONSOLE_SOP.md에 적었다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { RESERVED, checkMigrationFiles, recordLine } from '../tools/check-migrations.mjs';

const SQL = readFileSync(new URL('../supabase/migrations/0005_admin_console.sql', import.meta.url), 'utf8');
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
/** 콘솔(브라우저·Worker)이 직접 부르는 함수 */
const PUBLIC_RPC = ['fps_admin_audit_add', 'fps_admin_whoami', 'fps_admin_overview', 'fps_admin_feedback_list', 'fps_admin_feedback_reply', 'fps_admin_feedback_status', 'fps_admin_players_search', 'fps_admin_player_detail', 'fps_admin_audit_list'];
/** 함수 안에서만 쓰는 것 */
const INTERNAL = ['fps_admin_guard', 'fps_admin_log', 'fps_admin_feedback_json', 'fps_admin_audit_lock'];
const grantsTo = (name) => [...code.matchAll(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to ([a-z_, ]+);`, 'g'))].map((m) => m[1].trim());
const revoked = (name) => new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`).test(code);

describe('0005_admin_console.sql: 함수 권한', () => {
  test('함수 목록이 예상과 같다(새 함수가 생기면 이 시험도 고친다)', () => {
    assert.deepEqual(FNS.map((f) => f.name).sort(), [...PUBLIC_RPC, ...INTERNAL, 'fps_is_admin'].sort());
  });

  test('콘솔 함수는 모두 첫 줄에서 관리자 확인(fps_admin_guard)을 한다', () => {
    for (const name of PUBLIC_RPC) {
      const f = byName(name);
      assert.ok(f, name);
      assert.match(f.body, /^\s*declare\s+v_uid uuid := public\.fps_admin_guard\(\);/, `${name}: declare 첫 줄에서 guard`);
    }
  });

  test('콘솔 함수는 authenticated에게만 열리고(anon·public은 닫힘), 내부 함수는 아무에게도 열리지 않는다', () => {
    for (const name of PUBLIC_RPC) {
      assert.ok(revoked(name), `${name}: 먼저 모두 닫는다`);
      assert.deepEqual(grantsTo(name), ['authenticated'], name);
    }
    for (const name of INTERNAL) {
      assert.ok(revoked(name), `${name}: 닫힘`);
      assert.deepEqual(grantsTo(name), [], `${name}: 열지 않는다`);
    }
    assert.deepEqual(grantsTo('fps_is_admin'), ['authenticated']);
    assert.ok(!/grant[^;]*\banon\b/.test(code), 'anon에게 주는 권한이 없다');
  });

  test('관리자 판단 = aal2(2단계 인증) + 관리자 표', () => {
    const f = byName('fps_is_admin');
    assert.match(f.body, /auth\.jwt\(\) ->> 'aal', ''\) = 'aal2'/);
    assert.match(f.body, /from public\.fps_admins a where a\.user_id = auth\.uid\(\)/);
    assert.match(f.body, /coalesce\(auth\.jwt\(\) ->> 'aal', ''\) = 'aal2'\s+and exists/, 'aal2와 관리자 표를 둘 다 본다(or가 아님)');
    const g = byName('fps_admin_guard');
    assert.match(g.body, /if not public\.fps_is_admin\(\) then\s+raise exception 'admin only' using errcode = '42501'/);
  });

  test('security definer 함수는 모두 search_path를 고정한다', () => {
    for (const f of FNS) {
      if (/security definer/.test(f.head)) assert.match(f.head, /set search_path = public, extensions/, f.name);
    }
    for (const name of [...PUBLIC_RPC, 'fps_is_admin', 'fps_admin_guard', 'fps_admin_log']) assert.match(byName(name).head, /security definer/, name);
  });

  test('브라우저가 스스로 남길 수 있는 기록은 로그인·로그아웃·공지뿐이다(건의·회원 기록은 서버 함수가 남긴다)', () => {
    const f = byName('fps_admin_audit_add');
    assert.match(f.body, /p_action not in \('auth\.login', 'auth\.logout', 'notice\.send', 'notice\.retract'\)/);
    for (const [fn, action] of [['fps_admin_feedback_reply', 'feedback.reply'], ['fps_admin_feedback_status', 'feedback.status'], ['fps_admin_player_detail', 'player.view']]) {
      assert.match(byName(fn).body, new RegExp(`public\\.fps_admin_log\\(v_uid, '${action.replace('.', '\\.')}'`), fn);
    }
  });

  test('회원 자세히는 기기 토큰·비밀 칸을 내보내지 않는다', () => {
    const f = byName('fps_admin_player_detail');
    assert.ok(!/\btoken\b|secret|password|payment_key/i.test(f.body), '민감한 칸 없음');
    assert.ok(!/to_jsonb\(v\)|row_to_json/.test(f.body), '행 전체를 그대로 내보내지 않는다');
  });

  test('검색 글자의 like 특수 문자(\\ % _)는 글자 그대로 찾는다', () => {
    for (const name of ['fps_admin_feedback_list', 'fps_admin_players_search']) {
      const body = byName(name).body;
      assert.ok(body.includes("replace(replace(replace(v_query, E'") && body.includes("'%', E'") && body.includes("'_', E'"), name);
    }
  });
});

describe('0005_admin_console.sql: 표', () => {
  test('관리자 표·기록 표는 RLS를 켜고 모든 직접 권한을 닫는다. 정책은 없다(함수로만 연다)', () => {
    for (const t of ['fps_admins', 'fps_admin_audit']) {
      assert.match(code, new RegExp(`alter table public\\.${t} enable row level security;`));
      assert.match(code, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated;`));
      assert.ok(!new RegExp(`grant [^;]* on (table )?public\\.${t}\\b`).test(code), `${t}: grant 없음`);
    }
    assert.match(code, /revoke all on sequence public\.fps_admin_audit_id_seq from public, anon, authenticated;/);
    assert.ok(!/create policy/i.test(code), '정책 없음');
  });

  test('관리 기록은 넣기만 된다: 고치기·지우기는 트리거가 막는다', () => {
    assert.match(code, /create or replace trigger fps_admin_audit_lock before update or delete on public\.fps_admin_audit/);
    assert.match(byName('fps_admin_audit_lock').body, /raise exception '[^']*' using errcode = '42501'/);
    assert.ok(!/(update|delete from) public\.fps_admin_audit\b/.test(code), '기록을 고치거나 지우는 함수가 없다');
    assert.match(code, /action text not null check \(action in \('auth\.login', 'auth\.logout', 'notice\.send', 'notice\.retract', 'feedback\.reply', 'feedback\.status', 'player\.view'\)\)/);
  });

  test('관리자 표는 Auth 사용자와 묶이고, 사용자를 지우면 같이 지워진다', () => {
    assert.match(code, /user_id uuid primary key references auth\.users \(id\) on delete cascade/);
  });

  test('schema.sql에 그대로 들어 있고 마지막에 번호 5를 남긴다', () => {
    assert.ok(SCHEMA.includes('create or replace function public.fps_admin_guard()'));
    assert.ok(SQL.trimEnd().endsWith(recordLine(5, 'admin_console')));
  });
});

describe('예약 번호', () => {
  const HEAD = '-- Date: 06NOV2026\n-- Author: Minkyu Jung\n-- Purpose: 시험\n\n';
  const TABLE = 'create table if not exists public.fps_schema_migrations (\n  version int primary key\n);\n';
  const mig = (n, name) => ({ file: `${String(n).padStart(4, '0')}_${name}.sql`, text: `${HEAD}${n === 1 ? TABLE : ''}${recordLine(n, name)}\n` });

  test('예약한 번호는 비어도 통과하고, 예약이 아닌 빈 번호는 막는다', () => {
    // 예약은 아직 파일이 없는 번호만 둔다(그 브랜치가 합쳐져 파일이 들어오면 예약을 지운다). 예약 동작은 인자로 시험한다
    const present = new Set(readdirSync(new URL('../supabase/migrations/', import.meta.url)).map((f) => Number(f.slice(0, 4))));
    for (const n of Object.keys(RESERVED)) assert.ok(!present.has(Number(n)), `예약 번호 ${n}에 이미 파일이 있다: RESERVED에서 지운다`);
    const files = [mig(1, 'a'), mig(2, 'b'), mig(3, 'c'), mig(5, 'admin')];
    assert.deepEqual(checkMigrationFiles(files, { 4: 'chars' }).errors, []);
    assert.match(checkMigrationFiles(files).errors.join('\n'), /0004번이 와야/);
    assert.match(checkMigrationFiles([mig(1, 'a'), mig(2, 'b'), mig(3, 'c'), mig(6, 'x')], { 4: 'chars' }).errors.join('\n'), /0005번이 와야/);
    assert.deepEqual(checkMigrationFiles([...files.slice(0, 3), mig(4, 'chars'), mig(5, 'admin')]).errors, [], '0004가 들어와도 그대로 통과');
  });
});

describe('0011_admin_mfa_switch.sql: 2단계 인증 스위치', () => {
  const M11 = readFileSync(new URL('../supabase/migrations/0011_admin_mfa_switch.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const code11 = M11.replace(/--[^\n]*/g, '');
  const f11 = functions(code11);
  const one = (n) => f11.find((f) => f.name === n);

  test('관리자 판단 = (aal2 또는 스위치 꺼짐) + 관리자 표(and)', () => {
    const f = one('fps_is_admin');
    assert.ok(f);
    assert.match(f.body, /\(coalesce\(auth\.jwt\(\) ->> 'aal', ''\) = 'aal2' or not public\.fps_admin_mfa_required\(\)\)\s+and exists \(select 1 from public\.fps_admins a where a\.user_id = auth\.uid\(\)\)/);
  });

  test('스위치 줄이 없으면 켜진 것(true)으로 본다. 표는 아무에게도 열지 않는다', () => {
    assert.match(one('fps_admin_mfa_required').body, /coalesce\([\s\S]*, true\)/);
    assert.match(code11, /revoke all on table public\.fps_admin_settings from public, anon, authenticated;/);
    assert.match(code11, /alter table public\.fps_admin_settings enable row level security;/);
    assert.ok(!/grant[^;]*\banon\b/.test(code11), 'anon에게 주는 권한이 없다');
    for (const n of ['fps_admin_mfa_required', 'fps_is_admin']) {
      assert.ok(code11.includes(`revoke all on function public.${n}() from public, anon, authenticated;\ngrant execute on function public.${n}() to authenticated;`), n);
    }
  });

  test('처음 실행만 꺼진 상태로 넣고, 다시 실행해도 값을 바꾸지 않는다. 마지막에 번호 11', () => {
    assert.match(code11, /insert into public\.fps_admin_settings \(one, mfa_required\) values \(true, false\) on conflict \(one\) do nothing;/);
    assert.ok(!/update public\.fps_admin_settings/.test(code11));
    assert.ok(M11.trimEnd().endsWith(recordLine(11, 'admin_mfa_switch')));
  });
});
