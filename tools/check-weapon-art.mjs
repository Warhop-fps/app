/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 아트 빠짐 검사기(npm run check:art). 무기 정의(js/weapons/defs.js)의 id를 하나씩 돌며 그 무기만의 1인칭 모형(glb)과 그림(webp)이
 *          있는지 본다: 목록(weapon-art-manifest.js) 항목, 파일, 크기 1 MB 이하, 삼각형 18,000개 이하, 만드는 스크립트, 1인칭 빌더.
 *          다른 무기의 모형을 빌려 쓰거나 그림만 있는 무기는 통과하지 못한다. 하나라도 빠지면 종료 코드 1.
 *          1인칭 팔 모형(js/weapons/arms-art-manifest.js)도 본다: 파일, 1 MB·삼각형 18,000개(팔 전체), 손·아래팔·팀 색 띠 노드, 손 모양 변형, 만드는 스크립트.
 *          사용법: node tools/check-weapon-art.mjs [--json]. tests/weapon-art.test.mjs가 같은 함수를 불러 npm test(npm run check)에서도 걸린다.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WEAPON_IDS, WEAPONS } from '../js/weapons/defs.js';
import { WEAPON_ART } from '../js/weapons/weapon-art-manifest.js';
import { ARMS_ART } from '../js/weapons/arms-art-manifest.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** 무기 하나의 상한(tests/weapon-art.test.mjs와 같다) */
export const MAX_GLB_BYTES = 1024 * 1024;
export const MAX_TRIS = 18000;

/** glb의 JSON 덩어리. 읽지 못하면 null */
function glbJson(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(16) !== 0x4e4f534a) return null;
  return JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
}

/** glb의 삼각형 수(색인 수 / 3). 읽지 못하면 -1 */
function countTris(buf) {
  const j = glbJson(buf);
  if (!j) return -1;
  let tris = 0;
  for (const mesh of j.meshes || []) {
    for (const p of mesh.primitives || []) tris += (p.indices != null ? j.accessors[p.indices].count : j.accessors[p.attributes.POSITION].count) / 3;
  }
  return tris;
}

/**
 * 무기 정의의 모든 id를 검사한다.
 * @param {object} [o]
 * @param {string} [o.root] 저장소 맨 위(시험용)
 * @param {string[]} [o.ids] 검사할 id(기본: 무기 정의 전부)
 * @param {object} [o.art] 목록(기본: weapon-art-manifest.js)
 * @returns {{ ok: boolean, rows: { id: string, name: string, file: string|null, bytes: number, tris: number, thumb: string|null, thumbBytes: number, problems: string[] }[] }}
 */
export function checkWeaponArt({ root = ROOT, ids = WEAPON_IDS, art = WEAPON_ART } = {}) {
  const dir = join(root, 'assets', 'models', 'weapons');
  const vmPath = join(root, 'js', 'weapons', 'viewmodel.js');
  const vm = existsSync(vmPath) ? readFileSync(vmPath, 'utf8') : '';
  const table = vm.match(/const BUILDERS = \{([\s\S]*?)\n {2}\};/);
  const builders = table ? table[1] : '';
  const owner = new Map();        // 모형 파일 → 그 파일을 쓰는 첫 무기(두 무기가 한 파일을 나눠 쓰면 빌린 모형이다)
  const rows = ids.map((id) => {
    const e = Object.prototype.hasOwnProperty.call(art, id) ? art[id] : null;
    const row = { id, name: (WEAPONS[id] && WEAPONS[id].name) || id, file: (e && e.file) || null, bytes: 0, tris: 0, thumb: (e && e.thumb) || null, thumbBytes: 0, problems: [] };
    const bad = (text) => row.problems.push(text);
    if (!e) { bad('목록에 없다'); return row; }
    if (e.shopOnly || !e.file) bad('1인칭 모형이 없다(그림만 있다)');
    if (e.file) {
      if (!new RegExp(`^${id}-[0-9a-f]{8}\\.glb$`).test(e.file)) bad(`모형 파일 이름이 이 무기의 것이 아니다: ${e.file}`);
      if (owner.has(e.file)) bad(`${owner.get(e.file)}와 같은 모형 파일을 쓴다`); else owner.set(e.file, id);
      const path = join(dir, e.file);
      if (!existsSync(path)) bad(`모형 파일이 없다: ${e.file}`);
      else {
        const buf = readFileSync(path);
        row.bytes = buf.length;
        row.tris = countTris(buf);
        if (row.tris < 0) bad('glb를 읽지 못했다');
        if (row.bytes > MAX_GLB_BYTES) bad(`모형이 1 MB를 넘는다: ${row.bytes} bytes`);
        if (row.tris > MAX_TRIS) bad(`삼각형이 18,000개를 넘는다: ${row.tris}`);
        if (e.bytes !== row.bytes || e.tris !== row.tris) bad(`목록의 크기·삼각형 수(${e.bytes}, ${e.tris})가 파일(${row.bytes}, ${row.tris})과 다르다`);
      }
    }
    if (!e.thumb) bad('그림이 없다');
    else {
      if (!new RegExp(`^${id}-[0-9a-f]{8}\\.webp$`).test(e.thumb)) bad(`그림 파일 이름이 이 무기의 것이 아니다: ${e.thumb}`);
      const path = join(dir, e.thumb);
      if (!existsSync(path)) bad(`그림 파일이 없다: ${e.thumb}`); else row.thumbBytes = statSync(path).size;
    }
    if (!existsSync(join(root, 'tools', 'models', 'weapons', `${id}.py`))) bad(`만드는 스크립트가 없다: tools/models/weapons/${id}.py`);
    if (!new RegExp(`^\\s{4}${id}:`, 'm').test(builders)) bad('1인칭 빌더가 없다(닮은 무기의 모형을 빌려 그린다)');
    return row;
  });
  return { ok: rows.length > 0 && rows.every((r) => !r.problems.length), rows };
}

/**
 * 1인칭 팔 모형을 검사한다. 팔은 무기마다가 아니라 파일 하나다(손 + 아래팔 + 팀 색 띠). 예산은 팔 전체에 무기 하나와 같은 상한을 쓴다.
 * @param {object} [o]
 * @param {string} [o.root] 저장소 맨 위(시험용)
 * @param {object} [o.art] 목록(기본: arms-art-manifest.js)
 * @returns {{ ok: boolean, file: string|null, bytes: number, tris: number, problems: string[] }}
 */
export function checkArmsArt({ root = ROOT, art = ARMS_ART } = {}) {
  const row = { ok: false, file: (art && art.file) || null, bytes: 0, tris: 0, problems: [] };
  const bad = (text) => row.problems.push(text);
  const dir = join(root, 'assets', 'models', 'arms');
  if (!art || !art.file) { bad('팔 모형이 목록에 없다'); return row; }
  if (!/^arms-[0-9a-f]{8}\.glb$/.test(art.file)) bad(`팔 모형 파일 이름이 다르다: ${art.file}`);
  const path = join(dir, art.file);
  if (!existsSync(path)) bad(`팔 모형 파일이 없다: ${art.file}`);
  else {
    const buf = readFileSync(path);
    const j = glbJson(buf);
    row.bytes = buf.length;
    row.tris = countTris(buf);
    if (!j) bad('glb를 읽지 못했다');
    if (row.bytes > MAX_GLB_BYTES) bad(`팔 모형이 1 MB를 넘는다: ${row.bytes} bytes`);
    if (row.tris > MAX_TRIS) bad(`팔의 삼각형이 18,000개를 넘는다: ${row.tris}`);
    if (art.bytes !== row.bytes || art.tris !== row.tris) bad(`목록의 크기·삼각형 수(${art.bytes}, ${art.tris})가 파일(${row.bytes}, ${row.tris})과 다르다`);
    if (j) {
      const names = j.nodes.map((n) => n.name);
      for (const n of [...(art.parts || []), art.band]) if (!names.includes(n)) bad(`노드가 없다: ${n}`);
      for (const n of ['hand', 'forearm']) if (!(art.parts || []).includes(n)) bad(`부품 목록에 ${n}이 없다`);
      const handNode = j.nodes.find((n) => n.name === 'hand');
      const hand = handNode && handNode.mesh != null ? j.meshes[handNode.mesh] : null;
      const targets = (hand && hand.extras && hand.extras.targetNames) || [];
      if (!hand || !(hand.primitives[0].targets || []).length || !targets.includes(art.morph)) bad(`손에 모양 변형 ${art.morph}이 없다`);
    }
    for (const f of readdirSync(dir)) if (f !== art.file) bad(`목록에 없는 파일이 남아 있다: assets/models/arms/${f}`);
  }
  if (!Array.isArray(art.grip) || art.grip.length !== 2 || !(art.grip[0] > 0 && art.grip[1] > art.grip[0])) bad(`잡는 굵기 범위가 잘못됐다: ${JSON.stringify(art.grip)}`);
  if (!existsSync(join(root, 'tools', 'models', 'weapons', 'arms.py'))) bad('만드는 스크립트가 없다: tools/models/weapons/arms.py');
  row.ok = !row.problems.length;
  return row;
}

function main() {
  const res = checkWeaponArt();
  const arms = checkArmsArt();
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ...res, ok: res.ok && arms.ok, arms }, null, 2));
  else {
    const pad = (s, n) => String(s) + ' '.repeat(Math.max(0, n - String(s).length));
    console.log(`${pad('id', 13)}${pad('glb KB', 9)}${pad('tris', 8)}${pad('webp KB', 9)}result`);
    for (const r of res.rows) {
      console.log(`${pad(r.id, 13)}${pad(r.bytes ? (r.bytes / 1024).toFixed(0) : '-', 9)}${pad(r.tris > 0 ? r.tris : '-', 8)}${pad(r.thumbBytes ? (r.thumbBytes / 1024).toFixed(0) : '-', 9)}${r.problems.length ? 'FAIL ' + r.problems.join(' / ') : 'ok'}`);
    }
    const gaps = res.rows.filter((r) => r.problems.length);
    console.log(`${pad('arms', 13)}${pad(arms.bytes ? (arms.bytes / 1024).toFixed(0) : '-', 9)}${pad(arms.tris > 0 ? arms.tris : '-', 8)}${pad('-', 9)}${arms.ok ? 'ok' : 'FAIL ' + arms.problems.join(' / ')}`);
    console.log(`\n${res.rows.length} weapon(s), ${res.rows.length - gaps.length} ok, ${gaps.length} gap(s)${gaps.length ? ': ' + gaps.map((r) => r.id).join(', ') : ''}; arms ${arms.ok ? 'ok' : 'FAIL'}`);
  }
  process.exitCode = res.ok && arms.ok ? 0 : 1;
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase();
if (isMain) main();
