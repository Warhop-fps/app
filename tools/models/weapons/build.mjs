#!/usr/bin/env node
/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형을 Blender(화면 없이)로 만들어 assets/models/weapons/<id>-<해시 8자>.glb와 상점 그림 <id>-<해시 8자>.webp로 두고
 *          js/weapons/weapon-art-manifest.js(게임이 읽는 목록)를 새로 쓴다. 파일 이름에 해시를 넣는 이유:
 *          _headers가 /assets/models/*를 1년 동안 바꾸지 않는 캐시로 내보내서, 같은 이름으로 고치면 사용자가 옛 모형을 본다.
 *
 *   node tools/models/weapons/build.mjs                 모든 무기(tools/models/weapons/<id>.py, id = 두 글자_이름)
 *   node tools/models/weapons/build.mjs ar_std pt_std   고른 무기만
 *   node tools/models/weapons/build.mjs --jobs 3        한 번에 3개씩(굽기는 CPU만 쓴다. 기본 2)
 *   BLENDER=경로 node ...                               blender가 PATH에 없을 때
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const SRC = join(ROOT, 'tools', 'models', 'weapons');
const OUT = join(ROOT, 'assets', 'models', 'weapons');
const MANIFEST = join(ROOT, 'js', 'weapons', 'weapon-art-manifest.js');
const BLENDER = process.env.BLENDER || 'blender';
/** 무기 스크립트 = 무기 id 모양의 이름(ar_std.py). 그 밖의 .py(kit, gunparts, rifle …)는 공용 모듈이다 */
const WEAPON_SCRIPT = /^[a-z]{2}_[a-z0-9_]+\.py$/;

const all = readdirSync(SRC).filter((f) => WEAPON_SCRIPT.test(f)).map((f) => f.slice(0, -3)).sort();
const argv = process.argv.slice(2);
let jobs = 2;
const pick = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--jobs') jobs = Math.max(1, Math.min(6, Number(argv[++i]) || 1));
  else pick.push(argv[i]);
}
for (const id of pick) if (!all.includes(id)) throw new Error(`스크립트가 없는 무기: ${id} (tools/models/weapons/${id}.py)`);
const ids = pick.length ? pick : all;

/** 지금 목록(고르지 않은 무기는 그대로 둔다) */
function readManifest() {
  if (!existsSync(MANIFEST)) return {};
  const m = readFileSync(MANIFEST, 'utf8').match(/\/\* DATA \*\/([\s\S]*?)\/\* END \*\//);
  if (!m) throw new Error('js/weapons/weapon-art-manifest.js에 DATA/END 표시가 없어요. 고르지 않은 무기가 목록에서 빠지지 않게 멈춥니다');
  return JSON.parse(m[1]);
}

function runBlender(id, tmp) {
  return new Promise((done) => {
    const child = spawn(BLENDER, ['-b', '--factory-startup', '-P', join(SRC, `${id}.py`), '--', tmp], { windowsHide: true });
    let log = '';
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    child.on('error', (err) => done({ status: -1, log: `${log}\n${err.message}` }));
    child.on('close', (status) => done({ status, log }));
  });
}

const hashOf = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 8);
const manifest = readManifest();
mkdirSync(OUT, { recursive: true });
// 순서: 새 파일을 모두 만든 뒤 목록을 쓰고, 옛 파일은 맨 마지막에 지운다(중간에 실패해도 목록이 없는 파일을 가리키지 않게)
const stale = new Set();
const failed = [];

async function buildOne(id) {
  const tmp = mkdtempSync(join(tmpdir(), `weapon-${id}-`));
  try {
    const t0 = Date.now();
    const r = await runBlender(id, tmp);
    const done = r.log.match(/^\[done\] .* (\d+) bytes, (\d+) tris\r?$/m);
    const parts = r.log.match(/^\[parts\] (.*?)\r?$/m);
    const thumbOnly = /^\[thumb-only\] /m.test(r.log);       // 상점 그림만 만드는 무기(1인칭은 코드 도형)
    if (r.status !== 0 || (!done && !thumbOnly) || !existsSync(join(tmp, `${id}.webp`))) {
      console.error(r.log.split('\n').filter((l) => /Error|Traceback|^\s+File|\[/.test(l)).slice(-30).join('\n'));
      failed.push(id);
      console.error(`${id}: Blender가 모형을 만들지 못했어요(종료 코드 ${r.status})`);
      return;
    }
    const pic = readFileSync(join(tmp, `${id}.webp`));
    const thumb = `${id}-${hashOf(pic)}.webp`;
    const buf = thumbOnly ? null : readFileSync(join(tmp, `${id}.glb`));
    const file = buf ? `${id}-${hashOf(buf)}.glb` : null;
    for (const f of readdirSync(OUT)) if (f.startsWith(`${id}-`) && /\.(glb|webp)$/.test(f) && f !== file && f !== thumb) stale.add(f);
    copyFileSync(join(tmp, `${id}.webp`), join(OUT, thumb));
    if (buf) {
      copyFileSync(join(tmp, `${id}.glb`), join(OUT, file));
      manifest[id] = { file, thumb, parts: parts ? JSON.parse(parts[1]) : [], bytes: buf.length, tris: Number(done[2]) };
      console.log(`${id}: ${file} ${(buf.length / 1024).toFixed(0)} KB, 삼각형 ${done[2]}개, 그림 ${(pic.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
    } else {
      manifest[id] = { thumb, shopOnly: true };
      console.log(`${id}: 상점 그림만 ${thumb} ${(pic.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const queue = [...ids];
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
  for (let id = queue.shift(); id; id = queue.shift()) await buildOne(id);
}));

const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
writeFileSync(MANIFEST, `/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형 파일 목록. tools/models/weapons/build.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/weapons/ 안의 모형 파일 이름(해시 포함), thumb = 같은 폴더의 상점 그림, parts = glb에서 따로 움직이는 부품 이름.
 *          shopOnly = 상점 그림만 있는 무기(1인칭은 코드 도형).
 */
export const WEAPON_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */${JSON.stringify(sorted, null, 2)}/* END */)));
`);
const keep = new Set(Object.values(sorted).flatMap((e) => [e.file, e.thumb]).filter(Boolean));
let removed = 0;
for (const f of stale) if (!keep.has(f)) { unlinkSync(join(OUT, f)); removed++; }
console.log(`목록: ${Object.keys(sorted).length}개 → js/weapons/weapon-art-manifest.js${removed ? `, 옛 파일 ${removed}개 지움` : ''}`);
if (failed.length) { console.error(`실패: ${failed.join(', ')}`); process.exitCode = 1; }
