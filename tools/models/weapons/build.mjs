#!/usr/bin/env node
/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형을 Blender(화면 없이)로 만들어 assets/models/weapons/<id>-<해시 8자>.glb로 두고
 *          js/weapons/weapon-art-manifest.js(게임이 읽는 목록)를 새로 쓴다. 파일 이름에 해시를 넣는 이유:
 *          _headers가 /assets/models/*를 1년 동안 바꾸지 않는 캐시로 내보내서, 같은 이름으로 고치면 사용자가 옛 모형을 본다.
 *
 *   node tools/models/weapons/build.mjs                 모든 무기(tools/models/weapons/<id>.py)
 *   node tools/models/weapons/build.mjs ar_std pt_std   고른 무기만
 *   BLENDER=경로 node ...                               blender가 PATH에 없을 때
 */
import { spawnSync } from 'node:child_process';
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
const NOT_WEAPONS = new Set(['kit', 'preview', 'rifle']);   // 공용 모듈(무기가 아님)

const all = readdirSync(SRC).filter((f) => f.endsWith('.py')).map((f) => f.slice(0, -3)).filter((id) => !NOT_WEAPONS.has(id)).sort();
const pick = process.argv.slice(2);
for (const id of pick) if (!all.includes(id)) throw new Error(`스크립트가 없는 무기: ${id} (tools/models/weapons/${id}.py)`);
const ids = pick.length ? pick : all;

/** 지금 목록(고르지 않은 무기는 그대로 둔다) */
function readManifest() {
  if (!existsSync(MANIFEST)) return {};
  const m = readFileSync(MANIFEST, 'utf8').match(/\/\* DATA \*\/([\s\S]*?)\/\* END \*\//);
  if (!m) throw new Error('js/weapons/weapon-art-manifest.js에 DATA/END 표시가 없어요. 고르지 않은 무기가 목록에서 빠지지 않게 멈춥니다');
  return JSON.parse(m[1]);
}

const manifest = readManifest();
mkdirSync(OUT, { recursive: true });
// 순서: 새 파일을 모두 만든 뒤 목록을 쓰고, 옛 파일은 맨 마지막에 지운다(중간에 실패해도 목록이 없는 파일을 가리키지 않게)
const stale = [];
for (const id of ids) {
  const tmp = mkdtempSync(join(tmpdir(), `weapon-${id}-`));
  try {
    const t0 = Date.now();
    const r = spawnSync(BLENDER, ['-b', '--factory-startup', '-P', join(SRC, `${id}.py`), '--', tmp], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 << 20 });
    const log = `${r.stdout || ''}\n${r.stderr || ''}`;
    const done = log.match(/^\[done\] .* (\d+) bytes, (\d+) tris$/m);
    const parts = log.match(/^\[parts\] (.*)$/m);
    if (r.status !== 0 || !done) {
      console.error(log.split('\n').filter((l) => /Error|Traceback|^\s+File|\[/.test(l)).slice(-30).join('\n'));
      throw new Error(`${id}: Blender가 모형을 만들지 못했어요(종료 코드 ${r.status})`);
    }
    const buf = readFileSync(join(tmp, `${id}.glb`));
    const hash = createHash('sha256').update(buf).digest('hex').slice(0, 8);
    const file = `${id}-${hash}.glb`;
    for (const f of readdirSync(OUT)) if (f.startsWith(`${id}-`) && f.endsWith('.glb') && f !== file) stale.push(f);
    copyFileSync(join(tmp, `${id}.glb`), join(OUT, file));
    manifest[id] = { file, parts: parts ? JSON.parse(parts[1]) : [], bytes: buf.length, tris: Number(done[2]) };
    console.log(`${id}: ${file} ${(buf.length / 1024).toFixed(0)} KB, 삼각형 ${done[2]}개, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
writeFileSync(MANIFEST, `/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형 파일 목록. tools/models/weapons/build.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/weapons/ 안의 파일 이름(해시 포함), parts = glb에서 따로 움직이는 부품 이름.
 */
export const WEAPON_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */${JSON.stringify(sorted, null, 2)}/* END */)));
`);
for (const f of stale) unlinkSync(join(OUT, f));
console.log(`목록: ${Object.keys(sorted).length}개 → js/weapons/weapon-art-manifest.js${stale.length ? `, 옛 파일 ${stale.length}개 지움` : ''}`);
