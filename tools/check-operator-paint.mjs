/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 덧칠 무늬 검사기(npm run check:paint). 덧칠 목록(js/engine/operator-paint.js PAINTED)과 무늬 폴더(assets/models/operators/paint)가
 *          맞는지(있는 대원 id인가, 파일이 있는가, 목록에 없는 파일은 없는가, 2048×2048 webp인가, 900 KB 이하인가), 투영 약속(기준 사진 칸 배치·무늬 칸)과
 *          셰이더 조각이 성한지 본다. 아직 칠하지 않은 대원은 알리기만 하고 통과한다(--strict면 실패).
 *          옛 모양으로 구워 게임이 쓰지 않는 무늬(PAINT_STALE)는 폴더에 남아 있어도 된다. 그 id가 캐릭터 목록에 있고 파일이 있으며 PAINTED에 함께 들지 않았는지만 본다.
 *          사용법: node tools/check-operator-paint.mjs [--strict] [--json]. tests/operator-paint.test.mjs가 같은 함수를 불러 npm test에서도 걸린다.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AVATAR_IDS } from '../js/core/avatar-defs.js';
import { lookOf } from '../js/engine/operator-look.js';
import { ATLAS, PAINT_FRAG_COLOR, PAINT_SHEET, PAINTED, PAINT_STALE, VIEW_NAMES, paintFragDecl, sheetLayout } from '../js/engine/operator-paint.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** 무늬 폴더(저장소 기준) */
export const PAINT_DIR = 'assets/models/operators/paint';
/** 무늬 한 장 상한(바이트) */
export const MAX_PAINT_BYTES = 900 * 1024;

/**
 * webp 머리(RIFF … WEBP)에서 가로·세로를 읽는다. VP8(손실)·VP8L(무손실)·VP8X(확장) 모두. 읽지 못하면 null
 * @param {Buffer} buf
 * @returns {{ width: number, height: number, format: string }|null}
 */
export function webpSize(buf) {
  if (!buf || buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const fourcc = buf.toString('ascii', 12, 16);
  const d = 20;   // 첫 덩어리의 내용 시작
  if (fourcc === 'VP8 ') {
    // 프레임 머리 3바이트 뒤에 시작 표시 9d 01 2a, 그다음 14비트 가로·세로(위 2비트는 확대 비율)
    if (buf[d + 3] !== 0x9d || buf[d + 4] !== 0x01 || buf[d + 5] !== 0x2a) return null;
    return { width: buf.readUInt16LE(d + 6) & 0x3fff, height: buf.readUInt16LE(d + 8) & 0x3fff, format: 'VP8' };
  }
  if (fourcc === 'VP8L') {
    if (buf[d] !== 0x2f) return null;
    const bits = buf.readUInt32LE(d + 1);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, format: 'VP8L' };
  }
  if (fourcc === 'VP8X') {
    const u24 = (o) => buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16);
    return { width: u24(d + 4) + 1, height: u24(d + 7) + 1, format: 'VP8X' };
  }
  return null;
}

/** 사각형 [x, y, w, h] 두 개가 겹치는가(변만 맞닿으면 겹치지 않음) */
function overlaps(a, b) {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}

/**
 * 투영 약속 검사: 기준 사진의 칸이 겹치지 않고 사진(여백 포함) 안에 있으며 오른쪽 아래 워터마크 자리를 비우는지,
 * 무늬 칸이 겹치지 않고 무늬 안에 있으며 블록 대원 칸(반 크기)도 무늬 안에서 실사 칸과 겹치지 않는지.
 * @returns {string[]} 문제(없으면 빈 배열)
 */
export function checkPaintLayout(layout = sheetLayout(), sheet = PAINT_SHEET, atlas = ATLAS) {
  const out = [];
  const W = sheet.width, H = sheet.height, pad = sheet.padPx;
  const names = layout.views.map((v) => v.name);
  if (names.join() !== VIEW_NAMES.join()) out.push(`기준 사진 칸 이름·순서가 VIEW_NAMES와 다르다: ${names.join(', ')}`);
  // 워터마크 자리: 오른쪽 끝 reserveRightPx 폭(위아래 전체)을 칸이 쓰지 않는다. 그림 도구가 오른쪽 아래 구석에 표시를 찍는다
  const reserved = [W - sheet.reserveRightPx, 0, sheet.reserveRightPx, H];
  for (const v of layout.views) {
    const [x, y, w, h] = v.px;
    if (!(w > 0 && h > 0)) out.push(`기준 사진 칸 ${v.name}의 크기가 0이다`);
    if (x < pad || y < pad || x + w > W - pad || y + h > H - pad) out.push(`기준 사진 칸 ${v.name}이 사진 여백(${pad}px) 밖으로 나간다: ${v.px}`);
    if (overlaps(v.px, reserved)) out.push(`기준 사진 칸 ${v.name}이 오른쪽 워터마크 자리(${sheet.reserveRightPx}px)를 쓴다: ${v.px}`);
    if (!(v.u1 > v.u0 && v.v1 > v.v0)) out.push(`칸 ${v.name}의 범위가 거꾸로다`);
  }
  for (let i = 0; i < layout.views.length; i++) {
    for (let j = i + 1; j < layout.views.length; j++) {
      const a = layout.views[i], b = layout.views[j];
      if (overlaps(a.px, b.px)) out.push(`기준 사진 칸 ${a.name}과 ${b.name}이 겹친다`);
    }
  }
  // 무늬 칸
  const A = atlas.size;
  const cellNames = Object.keys(atlas.cells);
  if (cellNames.sort().join() !== [...VIEW_NAMES].sort().join()) out.push(`무늬 칸 이름이 VIEW_NAMES와 다르다: ${cellNames.join(', ')}`);
  const real = Object.entries(atlas.cells).map(([name, c]) => ({ name, r: c }));
  const { origin: [ox, oy], scale: s } = atlas.voxel;
  const vox = real.map(({ name, r }) => ({ name: name + '(블록)', r: [ox + r[0] * s, oy + r[1] * s, r[2] * s, r[3] * s] }));
  for (const { name, r } of [...real, ...vox]) {
    if (!(r[2] > 0 && r[3] > 0)) out.push(`무늬 칸 ${name}의 크기가 0이다`);
    if (r[0] < 0 || r[1] < 0 || r[0] + r[2] > A || r[1] + r[3] > A) out.push(`무늬 칸 ${name}이 무늬(${A}px) 밖으로 나간다: ${r}`);
  }
  const all = [...real, ...vox];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) if (overlaps(all[i].r, all[j].r)) out.push(`무늬 칸 ${all[i].name}과 ${all[j].name}이 겹친다`);
  }
  if (!(s > 0 && s <= 1)) out.push(`블록 대원 칸 축척이 0..1 밖이다: ${s}`);
  return out;
}

/** 괄호 짝 */
function balanced(src) {
  const pairs = { ')': '(', '}': '{', ']': '[' };
  const stack = [];
  for (const ch of src) {
    if (ch === '(' || ch === '{' || ch === '[') stack.push(ch);
    else if (pairs[ch]) { if (stack.pop() !== pairs[ch]) return false; }
  }
  return stack.length === 0;
}

/**
 * 셰이더 조각 검사(컴파일러 없이 볼 수 있는 것): 무늬·켜짐·블록 유니폼과 투영 함수가 있고, 색 조각이 그 함수를 부르며,
 * 괄호 짝이 맞고, 상수에 NaN·undefined·Infinity가 섞이지 않았는지.
 * @returns {string[]} 문제
 */
export function checkPaintShader(decl = paintFragDecl(), color = PAINT_FRAG_COLOR) {
  const out = [];
  for (const need of ['uniform sampler2D opPaint;', 'uniform float opPaintOn;', 'uniform float opVoxel;', 'varying vec3 vBindN;', 'varying float vTm;', 'vec3 opPaintColor(vec3 p, vec3 n)', 'vec2 opCell(']) {
    if (!decl.includes(need)) out.push(`선언부에 ${need}가 없다`);
  }
  for (const need of ['opPaintColor(vBind, vBindN)', 'opPaintOn', 'bool opPainted']) if (!color.includes(need)) out.push(`색 조각에 ${need}가 없다`);
  for (const [name, src] of [['선언부', decl], ['색 조각', color]]) {
    if (!balanced(src)) out.push(`${name}의 괄호 짝이 맞지 않는다`);
    const bad = src.match(/\b(NaN|undefined|Infinity|null)\b/);
    if (bad) out.push(`${name}에 ${bad[1]}가 들어 있다`);
  }
  return out;
}

/**
 * 덧칠 목록·무늬 폴더·약속을 모두 검사한다.
 * @param {object} [o]
 * @param {string} [o.root] 저장소 맨 위(시험용)
 * @param {Iterable<string>} [o.painted] 덧칠 목록(기본: PAINTED)
 * @param {Iterable<string>} [o.stale] 옛 모양으로 구워 쓰지 않는 무늬 목록(기본: PAINT_STALE). 이 파일들은 폴더에 남아 있어도 된다
 * @param {string[]} [o.ids] 캐릭터 id(기본: AVATAR_IDS)
 * @param {boolean} [o.strict] 칠하지 않은 대원이 있으면 실패
 * @returns {{ ok: boolean, strict: boolean, rows: { id: string, bytes: number, width: number, height: number, format: string, problems: string[] }[],
 *   strays: string[], stale: string[], unpainted: string[], layout: string[], shader: string[], problems: string[] }}
 */
export function checkOperatorPaint({ root = ROOT, painted = PAINTED, stale = PAINT_STALE, ids = AVATAR_IDS, strict = false } = {}) {
  const dir = join(root, ...PAINT_DIR.split('/'));
  const list = [...painted];
  const set = new Set(list);
  const problems = [];
  // 모양이 같은 캐릭터는 첫 캐릭터의 무늬를 쓴다(operator-model.js paintIdOf). 무늬 이름은 그 첫 캐릭터 id다
  const keyOf = (id) => ids.find((k) => lookOf(k) === lookOf(id));
  const rows = list.map((id) => {
    const row = { id, bytes: 0, width: 0, height: 0, format: '', problems: [] };
    const bad = (text) => row.problems.push(text);
    if (!ids.includes(id)) bad('캐릭터 목록(js/core/avatar-defs.js)에 없는 id다');
    else if (keyOf(id) !== id) bad(`${keyOf(id)}와 모양이 같아 이 무늬는 쓰이지 않는다(${keyOf(id)}.webp로 굽는다)`);
    const path = join(dir, id + '.webp');
    if (!existsSync(path)) { bad(`무늬 파일이 없다: ${PAINT_DIR}/${id}.webp`); return row; }
    const buf = readFileSync(path);
    row.bytes = buf.length;
    const size = webpSize(buf);
    if (!size) { bad('webp로 읽히지 않는다'); return row; }
    Object.assign(row, size);
    if (size.width !== ATLAS.size || size.height !== ATLAS.size) bad(`크기가 ${ATLAS.size}×${ATLAS.size}가 아니다: ${size.width}×${size.height}`);
    if (row.bytes > MAX_PAINT_BYTES) bad(`900 KB를 넘는다: ${row.bytes} bytes`);
    return row;
  });
  if (list.length !== set.size) problems.push('덧칠 목록에 같은 id가 두 번 있다');
  // 옛 모양으로 구운 무늬: 게임은 쓰지 않지만 파일은 남는다. 있는 대원이고 파일이 있으며 덧칠 목록에 함께 들지 않아야 한다
  const staleList = [...stale];
  const staleSet = new Set(staleList);
  for (const id of staleList) {
    if (!ids.includes(id)) problems.push(`옛 무늬 목록(PAINT_STALE)의 ${id}가 캐릭터 목록에 없다`);
    if (set.has(id)) problems.push(`${id}가 PAINTED와 PAINT_STALE에 함께 있다(다시 구웠으면 PAINT_STALE에서 뺀다)`);
    if (!existsSync(join(dir, id + '.webp'))) problems.push(`옛 무늬 목록(PAINT_STALE)의 파일이 없다: ${PAINT_DIR}/${id}.webp(지웠으면 목록에서도 뺀다)`);
  }
  // 폴더에는 목록(PAINTED, PAINT_STALE)에 있는 대원의 webp만 둔다(덧칠 원본·기준 사진은 .paint-work/에)
  const strays = existsSync(dir) ? readdirSync(dir).filter((f) => {
    const full = join(dir, f);
    if (statSync(full).isDirectory()) return true;
    const m = /^(.+)\.webp$/.exec(f);
    return !m || !(set.has(m[1]) || staleSet.has(m[1]));
  }) : [];
  for (const f of strays) problems.push(`목록(PAINTED)에 없는 파일이 무늬 폴더에 있다: ${PAINT_DIR}/${f}`);
  const keys = [...new Set(ids.map(keyOf))];
  const unpainted = keys.filter((id) => !set.has(id));
  if (strict && unpainted.length) problems.push(`아직 칠하지 않은 대원이 있다(--strict): ${unpainted.join(', ')}`);
  const layout = checkPaintLayout();
  const shader = checkPaintShader();
  const ok = rows.every((r) => !r.problems.length) && !problems.length && !layout.length && !shader.length;
  return { ok, strict, rows, strays, stale: staleList, unpainted, layout, shader, problems };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const r = checkOperatorPaint({ strict: args.includes('--strict') });
  if (args.includes('--json')) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    for (const row of r.rows) {
      const kb = (row.bytes / 1024).toFixed(0);
      console.log(`${row.problems.length ? '실패' : '통과'}  ${row.id.padEnd(12)} ${row.width}×${row.height} ${row.format.padEnd(4)} ${kb.padStart(4)} KB${row.problems.length ? '  ' + row.problems.join(' / ') : ''}`);
    }
    for (const p of [...r.problems, ...r.layout.map((x) => '약속: ' + x), ...r.shader.map((x) => '셰이더: ' + x)]) console.log('실패  ' + p);
    console.log(`덧칠한 대원 ${r.rows.length}명, 아직 칠하지 않은 대원 ${r.unpainted.length}명${r.unpainted.length ? ': ' + r.unpainted.join(', ') : ''}`);
    if (r.stale.length) console.log(`옛 모양으로 구워 쓰지 않는 무늬 ${r.stale.length}개(PAINT_STALE): ${r.stale.join(', ')}`);
    console.log(r.ok ? `대원 덧칠 무늬 검사 통과${r.strict ? '(--strict)' : ''}` : '대원 덧칠 무늬 검사 실패');
  }
  process.exit(r.ok ? 0 : 1);
}
