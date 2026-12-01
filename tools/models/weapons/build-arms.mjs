#!/usr/bin/env node
/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 1인칭 팔(장갑 낀 손 + 아래팔 소매) 모형을 Blender(화면 없이)로 만들어 assets/models/arms/arms-<해시 8자>.glb로 두고
 *          js/weapons/arms-art-manifest.js(게임이 읽는 목록)를 새로 쓴다. 모양은 tools/models/weapons/arms.py에서 고친다.
 *          팔은 무기마다 따로 없고 이 파일 하나다. 파일 이름에 해시를 넣는 이유는 무기 모형과 같다(_headers가 /assets/models/*를 1년 캐시로 내보낸다).
 *
 *   node tools/models/weapons/build-arms.mjs
 *   BLENDER=경로 node ...        blender가 PATH에 없을 때
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const SCRIPT = join(ROOT, 'tools', 'models', 'weapons', 'arms.py');
const OUT = join(ROOT, 'assets', 'models', 'arms');
const MANIFEST = join(ROOT, 'js', 'weapons', 'arms-art-manifest.js');
const BLENDER = process.env.BLENDER || 'blender';

const tmp = mkdtempSync(join(tmpdir(), 'arms-'));
try {
  const t0 = Date.now();
  const r = spawnSync(BLENDER, ['-b', '--factory-startup', '-P', SCRIPT, '--', tmp], { windowsHide: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const log = `${r.stdout || ''}\n${r.stderr || ''}`;
  const done = log.match(/^\[done\] .* (\d+) bytes, (\d+) tris\r?$/m);
  const grip = log.match(/^\[grip\] ([\d.]+) ([\d.]+)\r?$/m);
  const parts = log.match(/^\[parts\] (.*?)\r?$/m);
  const morph = log.match(/^\[morph\] (\S+) (\S+) \d+\r?$/m);
  if (r.status !== 0 || !done || !grip || !morph || !existsSync(join(tmp, 'arms.glb'))) {
    console.error(log.split('\n').filter((l) => /Error|Traceback|^\s+File|\[/.test(l)).slice(-30).join('\n'));
    throw new Error(`Blender가 팔 모형을 만들지 못했어요(종료 코드 ${r.status})`);
  }
  const buf = readFileSync(join(tmp, 'arms.glb'));
  const file = `arms-${createHash('sha256').update(buf).digest('hex').slice(0, 8)}.glb`;
  mkdirSync(OUT, { recursive: true });
  const stale = readdirSync(OUT).filter((f) => /^arms-[0-9a-f]{8}\.glb$/.test(f) && f !== file);
  copyFileSync(join(tmp, 'arms.glb'), join(OUT, file));
  const data = { file, parts: parts ? JSON.parse(parts[1]) : [], band: 'team_band', morph: morph[2], grip: [Number(grip[1]), Number(grip[2])], bytes: buf.length, tris: Number(done[2]) };
  writeFileSync(MANIFEST, `/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 1인칭 팔(장갑 낀 손 + 아래팔 소매) 모형 파일. tools/models/weapons/build-arms.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/arms/ 안의 모형 파일 이름(해시 포함), parts = glb의 부품 노드(hand = 손, forearm = 아래팔), band = 팀 색을 입히는 소맷부리 띠 노드,
 *          morph = 손의 모양 변형 이름, grip = [변형 0일 때, 1일 때]의 잡는 반지름(m). 게임이 무기마다의 잡는 굵기에 맞춰 변형 값을 정한다.
 */
export const ARMS_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */${JSON.stringify(data, null, 2)}/* END */)));
`);
  for (const f of stale) unlinkSync(join(OUT, f));
  console.log(`arms: ${file} ${(buf.length / 1024).toFixed(0)} KB, 삼각형 ${done[2]}개, ${((Date.now() - t0) / 1000).toFixed(0)}초${stale.length ? `, 옛 파일 ${stale.length}개 지움` : ''}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
