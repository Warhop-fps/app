/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 옛 Supabase 프로젝트의 fps_ 표를 새 프로젝트로 그대로 복사하고 행 단위로 대조한다(docs/SUPABASE_MOVE_SOP.md).
 *          옛 프로젝트는 이 PC에 저장된 Supabase CLI 로그인으로 읽기 전용으로만 읽는다.
 *          새 프로젝트는 .secrets/supabase-new-token.txt의 토큰으로 쓴다. 새 쪽 fps_ 표는 비우고 다시 채우므로 여러 번 돌려도 같은 결과다.
 *          백업과 넣기 SQL은 .secrets/supabase-final-<시각>/에 남는다(커밋되지 않는 폴더). 토큰과 데이터는 화면에 찍지 않는다.
 *          사용: node tools/supabase-move.mjs            (복사 + 대조)
 *                node tools/supabase-move.mjs --dry-run  (옛 DB 백업과 SQL 만들기까지만, 새 DB는 건드리지 않음)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OLD_REF = 'tvsoacvbjvggqdgnzijc';
const NEW_REF = 'zqlsrkxxibfnsfahkogn';
// 외래 키 순서(부모 먼저)
const TABLES = ['fps_players', 'fps_orders', 'fps_coin_ledger', 'fps_tokens', 'fps_identities',
  'fps_feedback', 'fps_points_log', 'fps_auth_used', 'fps_rate'];
const IDENTITY = ['fps_players', 'fps_coin_ledger', 'fps_feedback', 'fps_points_log'];
const dryRun = process.argv.includes('--dry-run');

// 이 PC의 .secrets는 메인 체크아웃에 있다(워크트리에서 돌려도 같은 곳을 쓴다)
function secretsDir() {
  for (let dir = ROOT, i = 0; i < 6; i++, dir = join(dir, '..')) {
    if (existsSync(join(dir, '.secrets'))) return join(dir, '.secrets');
  }
  throw new Error('.secrets 폴더를 찾지 못했다');
}

function cli(args, token) {
  const env = { ...process.env };
  delete env.SUPABASE_ACCESS_TOKEN;
  if (token) env.SUPABASE_ACCESS_TOKEN = token;
  const r = spawnSync('npx', ['--yes', 'supabase', ...args], {
    cwd: ROOT, env, encoding: 'utf8', shell: true, windowsHide: true, maxBuffer: 256 * 1024 * 1024
  });
  if (r.status !== 0) throw new Error(`supabase ${args[0]} ${args[1]} 실패: ${(r.stderr || r.stdout || '').slice(0, 400)}`);
  return r.stdout;
}

function rowsOf(stdout) {
  const start = stdout.indexOf('{');
  const json = JSON.parse(stdout.slice(start));
  const row = json.rows[0];
  return typeof row.rows === 'string' ? JSON.parse(row.rows) : row.rows;
}

function dump(ref, token, table, sqlFile) {
  writeFileSync(sqlFile, `select coalesce(json_agg(x), '[]'::json) as rows from public."${table}" x;\n`);
  return rowsOf(cli(['db', 'query', `--remote=${ref}`, '--read-only', '-o', 'json', '-f', `"${sqlFile}"`], token));
}

const canon = rows => rows.map(o => JSON.stringify(Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {}))).sort();

const secrets = secretsDir();
const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13);
const out = join(secrets, `supabase-final-${stamp}`);
mkdirSync(out, { recursive: true });
const tmpSql = join(out, 'q.sql');

console.log(`1) 옛 DB(${OLD_REF})에서 읽기 전용으로 받기`);
const data = {};
for (const t of TABLES) {
  data[t] = dump(OLD_REF, null, t, tmpSql);
  writeFileSync(join(out, `${t}.json`), JSON.stringify(data[t]));
  console.log(`   ${t.padEnd(16)} ${data[t].length}행`);
}

const lines = ['begin;',
  'alter table public.fps_players disable trigger user;',
  'alter table public.fps_feedback disable trigger user;',
  'truncate ' + [...TABLES].reverse().map(t => 'public.' + t).join(', ') + ' restart identity;'];
for (const t of TABLES) {
  if (!data[t].length) continue;
  const text = JSON.stringify(data[t]);
  let tag = 'j';
  while (text.includes('$' + tag + '$')) tag += 'x';
  lines.push(`insert into public.${t} overriding system value select * from json_populate_recordset(null::public.${t}, $${tag}$${text}$${tag}$::json);`);
}
for (const t of IDENTITY) {
  lines.push(`select setval(pg_get_serial_sequence('public.${t}', 'id'), greatest(coalesce((select max(id) from public.${t}), 0), 1), (select count(*) > 0 from public.${t}));`);
}
lines.push('alter table public.fps_players enable trigger user;', 'alter table public.fps_feedback enable trigger user;', 'commit;');
const importFile = join(out, 'import.sql');
writeFileSync(importFile, lines.join('\n') + '\n');
console.log(`2) 넣기 SQL 만듦: ${importFile}`);

if (dryRun) {
  console.log('--dry-run: 새 DB는 건드리지 않았다.');
  process.exit(0);
}

const tokenFile = join(secrets, 'supabase-new-token.txt');
if (!existsSync(tokenFile)) throw new Error(`새 계정 토큰 파일이 없다: ${tokenFile}`);
const token = readFileSync(tokenFile, 'utf8').trim();

console.log(`3) 새 DB(${NEW_REF})에 넣기 (fps_ 표를 비우고 다시 채움)`);
cli(['db', 'query', `--remote=${NEW_REF}`, '--yes', '-o', 'json', '-f', `"${importFile}"`], token);

console.log('4) 행 단위 대조');
let ok = true;
for (const t of TABLES) {
  const a = canon(data[t]);
  const b = canon(dump(NEW_REF, token, t, tmpSql));
  const same = a.length === b.length && a.every((x, i) => x === b[i]);
  if (!same) ok = false;
  console.log(`   ${t.padEnd(16)} 옛 ${String(a.length).padStart(4)}  새 ${String(b.length).padStart(4)}  ${same ? '같음' : '다름!'}`);
}
console.log(ok ? '완료: 모든 표가 같다.' : '실패: 다른 표가 있다. 배포하지 말고 확인한다.');
process.exit(ok ? 0 : 1);
