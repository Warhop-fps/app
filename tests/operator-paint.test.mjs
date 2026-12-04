/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 덧칠 무늬를 시험한다. 검사기(tools/check-operator-paint.mjs)가 저장소에서 통과하고 잘못된 목록·파일·크기·약속을 잡는지,
 *          webp 머리 읽기, 무늬 받기 상태(낮은 품질이면 받지 않음, 주소의 판 번호), 초상 칸이 같은 캐릭터라도 새 그림을 받으면 바꾸는지,
 *          배포 묶음에 무늬 폴더가 들어가고 1년 캐시 규칙을 받는지, npm 스크립트가 연결됐는지 본다.
 *          옛 모양으로 구워 끈 무늬(PAINT_STALE)는 폴더에 남아도 되고, 덧칠 목록과 겹치거나 파일이 없으면 잡는지도 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_PAINT_BYTES, PAINT_DIR, checkOperatorPaint, checkPaintLayout, checkPaintShader, webpSize } from '../tools/check-operator-paint.mjs';
import { ATLAS, PAINT_REV, PAINTED, PAINT_STALE, PAINT_SHEET, paintEnabled, paintFragDecl, paintState, paintTexture, paintUrl, setPaintEnabled, sheetLayout, usePaintThree } from '../js/engine/operator-paint.js';
import { SHIPPED } from '../tools/build-site.mjs';
import { avatarArtEl } from '../js/ui/parts.js';
import { AVATARS } from '../js/core/avatar-defs.js';

const ROOT = new URL('..', import.meta.url);
const MEDIC = new URL(`../${PAINT_DIR}/av_medic.webp`, import.meta.url);

/** 가짜 webp 머리(크기 확인용, 그림 내용 없음) */
function fakeWebp(kind, w, h, bytes = 64) {
  const b = Buffer.alloc(Math.max(bytes, 40));
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(b.length - 8, 4); b.write('WEBP', 8, 'ascii');
  b.write(kind, 12, 'ascii'); b.writeUInt32LE(b.length - 20, 16);
  if (kind === 'VP8 ') { b[23] = 0x9d; b[24] = 0x01; b[25] = 0x2a; b.writeUInt16LE(w, 26); b.writeUInt16LE(h, 28); }
  if (kind === 'VP8L') { b[20] = 0x2f; b.writeUInt32LE(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), 21); }
  if (kind === 'VP8X') { b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); }
  return b;
}

/** 검사기 시험용 저장소 사본(무늬 폴더만) */
function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'op-paint-'));
  mkdirSync(join(root, ...PAINT_DIR.split('/')), { recursive: true });
  return root;
}

test('검사기: 저장소의 덧칠 목록과 무늬 폴더가 맞는다(칠하지 않은 대원은 알리기만 한다)', () => {
  const r = checkOperatorPaint();
  assert.ok(r.ok, JSON.stringify({ rows: r.rows.filter((x) => x.problems.length), problems: r.problems, layout: r.layout, shader: r.shader }));
  assert.equal(r.rows.length, PAINTED.size);
  for (const row of r.rows) {
    assert.equal(row.width, ATLAS.size); assert.equal(row.height, ATLAS.size);
    assert.ok(row.bytes > 0 && row.bytes <= MAX_PAINT_BYTES);
  }
  // --strict는 모든 대원이 칠해졌을 때만 통과한다
  assert.equal(checkOperatorPaint({ strict: true }).ok, r.unpainted.length === 0);
});

test('검사기: 옛 무늬(PAINT_STALE)는 폴더에 남아도 되고, 덧칠 목록과 겹치거나 파일이 없거나 없는 id면 잡는다', () => {
  for (const id of PAINT_STALE) assert.ok(!PAINTED.has(id), `${id}: 두 목록에 함께 있다`);
  const root = tempRoot();
  const dir = join(root, ...PAINT_DIR.split('/'));
  try {
    copyFileSync(MEDIC, join(dir, 'av_medic.webp'));
    copyFileSync(MEDIC, join(dir, 'av_scout.webp'));
    // 옛 무늬 파일은 목록에 없는 파일로 보지 않는다
    let r = checkOperatorPaint({ root, painted: ['av_medic'], stale: ['av_scout'] });
    assert.ok(r.ok, JSON.stringify(r.problems));
    assert.deepEqual(r.strays, []);
    assert.deepEqual(r.stale, ['av_scout']);
    // 덧칠 목록이 비어도(모두 옛 무늬) 통과한다
    assert.ok(checkOperatorPaint({ root, painted: [], stale: ['av_medic', 'av_scout'] }).ok);
    // 두 목록에 함께 있으면 실패
    r = checkOperatorPaint({ root, painted: ['av_medic'], stale: ['av_medic', 'av_scout'] });
    assert.ok(!r.ok && r.problems.some((p) => p.includes('함께')));
    // 옛 무늬 목록인데 파일이 없거나 없는 id면 실패
    assert.ok(!checkOperatorPaint({ root, painted: ['av_medic'], stale: ['av_scout', 'av_signal'] }).ok);
    assert.ok(!checkOperatorPaint({ root, painted: ['av_medic'], stale: ['av_scout', 'av_ghost'] }).ok);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('webp 머리: 손실·무손실·확장 세 형식의 가로·세로를 읽고, webp가 아니면 null', () => {
  assert.deepEqual(webpSize(readFileSync(MEDIC)), { width: 2048, height: 2048, format: 'VP8' });
  assert.deepEqual(webpSize(fakeWebp('VP8 ', 640, 480)), { width: 640, height: 480, format: 'VP8' });
  assert.deepEqual(webpSize(fakeWebp('VP8L', 2048, 1024)), { width: 2048, height: 1024, format: 'VP8L' });
  assert.deepEqual(webpSize(fakeWebp('VP8X', 2048, 2048)), { width: 2048, height: 2048, format: 'VP8X' });
  assert.equal(webpSize(Buffer.from('not a webp file at all, just some text bytes')), null);
  assert.equal(webpSize(Buffer.alloc(4)), null);
});

test('검사기: 빠진 파일, 목록에 없는 파일, 틀린 크기, 너무 큰 파일, 없는 id, 칠하지 않은 대원(--strict)을 잡는다', () => {
  const root = tempRoot();
  const dir = join(root, ...PAINT_DIR.split('/'));
  try {
    copyFileSync(MEDIC, join(dir, 'av_medic.webp'));
    assert.ok(checkOperatorPaint({ root, stale: [], painted: ['av_medic'] }).ok, '진짜 무늬 하나면 통과');
    // 목록에는 있는데 파일이 없다
    let r = checkOperatorPaint({ root, stale: [], painted: ['av_medic', 'av_scout'] });
    assert.ok(!r.ok && r.rows.find((x) => x.id === 'av_scout').problems.some((p) => p.includes('파일이 없다')));
    // 파일은 있는데 목록에 없다(원본 png도 두지 않는다)
    writeFileSync(join(dir, 'av_scout.webp'), fakeWebp('VP8 ', 2048, 2048));
    writeFileSync(join(dir, 'av_medic.raw.png'), 'x');
    r = checkOperatorPaint({ root, stale: [], painted: ['av_medic'] });
    assert.ok(!r.ok);
    assert.deepEqual(r.strays.sort(), ['av_medic.raw.png', 'av_scout.webp']);
    rmSync(join(dir, 'av_medic.raw.png'));
    // 크기가 틀리다
    writeFileSync(join(dir, 'av_scout.webp'), fakeWebp('VP8L', 1024, 1024));
    r = checkOperatorPaint({ root, stale: [], painted: ['av_medic', 'av_scout'] });
    assert.ok(!r.ok && r.rows.find((x) => x.id === 'av_scout').problems.some((p) => p.includes('2048×2048')));
    // 너무 크다
    writeFileSync(join(dir, 'av_scout.webp'), fakeWebp('VP8X', 2048, 2048, MAX_PAINT_BYTES + 1));
    r = checkOperatorPaint({ root, stale: [], painted: ['av_medic', 'av_scout'] });
    assert.ok(!r.ok && r.rows.find((x) => x.id === 'av_scout').problems.some((p) => p.includes('900 KB')));
    rmSync(join(dir, 'av_scout.webp'));
    // 캐릭터 목록에 없는 id
    writeFileSync(join(dir, 'av_ghost.webp'), fakeWebp('VP8 ', 2048, 2048));
    r = checkOperatorPaint({ root, stale: [], painted: ['av_medic', 'av_ghost'] });
    assert.ok(!r.ok && r.rows.find((x) => x.id === 'av_ghost').problems.some((p) => p.includes('캐릭터 목록')));
    rmSync(join(dir, 'av_ghost.webp'));
    // 칠하지 않은 대원: 보통은 알리기만, --strict면 실패
    r = checkOperatorPaint({ root, stale: [], painted: ['av_medic'] });
    assert.ok(r.ok && r.unpainted.length === AVATARS.length - 1 && !r.unpainted.includes('av_medic'));
    assert.ok(!checkOperatorPaint({ root, stale: [], painted: ['av_medic'], strict: true }).ok);
    assert.ok(checkOperatorPaint({ root, stale: [], painted: ['av_medic'], ids: ['av_medic'], strict: true }).ok, '모두 칠하면 --strict도 통과');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('투영 약속: 기준 사진 칸이 겹치지 않고 여백·워터마크 자리를 비우며, 무늬 칸과 블록 대원 칸이 무늬 안에서 겹치지 않는다', () => {
  assert.deepEqual(checkPaintLayout(), []);
  const L = sheetLayout();
  // 기준 사진 칸이 오른쪽 워터마크 자리까지 넓어지면 잡는다
  const wide = { ...L, views: L.views.map((v, i) => (i === 3 ? { ...v, px: [v.px[0], v.px[1], PAINT_SHEET.width - v.px[0] - 10, v.px[3]] } : v)) };
  assert.ok(checkPaintLayout(wide).some((p) => p.includes('워터마크')));
  // 칸 둘이 겹치면 잡는다
  const lap = { ...L, views: L.views.map((v, i) => (i === 1 ? { ...v, px: [L.views[0].px[0] + 10, v.px[1], v.px[2], v.px[3]] } : v)) };
  assert.ok(checkPaintLayout(lap).some((p) => p.includes('겹친다')));
  // 블록 대원 칸이 무늬 밖으로 나가면 잡는다
  const out = { ...ATLAS, voxel: { origin: [1400, 1024], scale: 0.5 } };
  assert.ok(checkPaintLayout(L, PAINT_SHEET, out).some((p) => p.includes('밖으로')));
  // 블록 대원 칸이 실사 칸 위에 오면 잡는다
  const onTop = { ...ATLAS, voxel: { origin: [0, 0], scale: 0.5 } };
  assert.ok(checkPaintLayout(L, PAINT_SHEET, onTop).some((p) => p.includes('겹친다')));
});

test('셰이더 조각: 유니폼과 투영 함수가 있고 괄호 짝이 맞으며, 깨진 조각은 잡는다', () => {
  assert.deepEqual(checkPaintShader(), []);
  const decl = paintFragDecl();
  assert.ok(checkPaintShader(decl.replace('uniform float opPaintOn;', '')).some((p) => p.includes('opPaintOn')));
  assert.ok(checkPaintShader(decl.replace('return c / sum;', 'return c / sum;)')).some((p) => p.includes('괄호')));
  assert.ok(checkPaintShader(decl + '\nfloat x = NaN;').some((p) => p.includes('NaN')));
});

test('무늬 받기: 목록에 없는 대원은 null, 낮은 품질이면 새로 받지 않고, 주소에 판 번호가 붙는다', () => {
  assert.equal(paintState('av_nobody'), 'none');
  assert.equal(paintTexture('av_nobody'), null);
  assert.ok(paintUrl('av_medic').endsWith(`/assets/models/operators/paint/av_medic.webp?r=${PAINT_REV}`));
  // 덧칠 목록이 비어 있으면(2026-12-04 맨얼굴로 다시 만들어 옛 무늬를 모두 껐다) 받기 경로를 시험하려고 잠깐 하나 넣는다
  const borrowed = PAINTED.size === 0;
  const id = borrowed ? 'av_medic' : [...PAINTED][0];
  if (borrowed) PAINTED.add(id);
  try {
    assert.equal(paintState(id), 'idle');
    setPaintEnabled(false);
    try {
      assert.equal(paintEnabled(), false);
      assert.equal(paintState(id), 'none');
      assert.equal(paintTexture(id), null, '끄면 받지 않는다');
    } finally { setPaintEnabled(true); }
    // three는 operator-model.js가 넘긴다(이 모듈은 three 없이 읽힌다). 넘기기 전에는 만들지 않는다
    assert.equal(paintTexture(id), null, 'three를 받기 전에는 null');
    assert.equal(paintState(id), 'idle');
    usePaintThree({ Texture: class { constructor() { this.isTexture = true; this.flipY = true; } }, NoColorSpace: '', LinearMipmapLinearFilter: 1008, LinearFilter: 1006 });
    const tex = paintTexture(id, () => { throw new Error('node에는 그림이 없어 부르지 않는다'); });
    assert.ok(tex && tex.isTexture && tex.flipY === false);
    assert.equal(paintTexture(id), tex, '한 번만 만든다');
    assert.equal(paintState(id), 'loading');
    setPaintEnabled(false);
    try { assert.equal(paintTexture(id), tex, '이미 받기 시작한 무늬는 꺼도 그대로 쓴다'); } finally { setPaintEnabled(true); }
  } finally {
    if (borrowed) PAINTED.delete(id);
  }
});

/** 초상 칸 시험용 아주 작은 DOM 대역 */
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.kids = []; this.attrs = {}; this.dataset = {}; this.hidden = false; this.src = '';
    const cls = new Set();
    this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) };
    this.style = { setProperty() {} };
  }
  append(...list) { this.kids.push(...list); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener() {}
}

test('초상 칸: 같은 캐릭터·팀이어도 공급자가 새 그림(덧칠 무늬로 다시 그림)을 주면 바꾸고, 같으면 건드리지 않는다', () => {
  const saved = { document: globalThis.document, Node: globalThis.Node };
  globalThis.Node = FakeNode;
  globalThis.document = { createElement: (tag) => new FakeEl(tag), createElementNS: (_, tag) => new FakeEl(tag) };
  try {
    const cell = avatarArtEl(AVATARS[0]);
    const img = cell.el.kids[0];
    let url = 'data:image/png;old';
    let calls = 0;
    const art = () => { calls++; return url; };
    cell.paint(art, 'owner');
    assert.equal(img.src, 'data:image/png;old');
    img.src = 'touched';
    cell.paint(art, 'owner');
    assert.equal(img.src, 'touched', '같은 그림이면 칸을 다시 쓰지 않는다');
    url = 'data:image/png;painted';
    cell.paint(art, 'owner');
    assert.equal(img.src, 'data:image/png;painted');
    assert.equal(calls, 3);
    url = null;
    cell.paint(art, 'owner');
    assert.ok(img.hidden && !cell.el.classList.contains('has-art'), '그림이 없으면 아이콘');
  } finally {
    globalThis.document = saved.document;
    globalThis.Node = saved.Node;
  }
});

test('연결: 초상·미리 보기·부팅·배포·검사 스크립트가 무늬를 다룬다', () => {
  const src = (p) => readFileSync(new URL(p, ROOT), 'utf8');
  // 초상은 무늬를 기다렸다가 다시 그리고, 게임은 그때 상점·마이페이지를 새로 그린다
  assert.ok(/paintTexture\(pid, \(\) => \{ waiting\.delete\(key\); cache\.delete\(key\); notify\(\); \}\)/.test(src('js/engine/avatars.js')));
  const game = src('js/game/index.js');
  assert.ok(game.includes('portraits.onChange(() => ui.setAvatarArt(art))'));
  // 내 캐릭터 무늬는 메뉴가 뜬 뒤 한가할 때 미리 받고, 품질 '낮음'이면 새로 받지 않는다
  assert.ok(game.includes('whenIdle(prefetchMyPaint)'));
  assert.ok(game.includes("setPaintEnabled(q !== 'low')") && game.includes('applyPaintQuality(ctx.renderer && ctx.renderer.quality)'));
  // 모델 재질은 무늬가 있고 받을 수 있을 때만 대원 전용 재질을 만든다
  assert.ok(/const key = paintIdOf\(id\);\s+if \(!key\) return tpl\.material;/.test(src('js/engine/operator-model.js')));
  // 배포: assets 폴더째 복사하고, 모델 폴더 아래는 1년 캐시(판 번호로 새로 받게 한다)
  assert.ok(SHIPPED.includes('assets'));
  assert.ok(src('_headers').replace(/\r\n/g, '\n').includes('/assets/models/*\n  Cache-Control: public, max-age=31536000, immutable'));
  assert.ok(src('.gitignore').includes('.paint-work/'));
  const pkg = JSON.parse(src('package.json'));
  assert.equal(pkg.scripts['check:paint'], 'node tools/check-operator-paint.mjs');
  assert.ok(pkg.scripts.check.includes('npm run check:paint'));
});


test('operator-paint.js는 three를 직접 들이지 않고, operator-model.js가 three를 넘긴다(검사기가 npm ci 없이 돈다)', () => {
  const paint = readFileSync(new URL('../js/engine/operator-paint.js', import.meta.url), 'utf8');
  assert.ok(!/^import .* from 'three';/m.test(paint));
  assert.ok(/^usePaintThree\(THREE\);/m.test(readFileSync(new URL('../js/engine/operator-model.js', import.meta.url), 'utf8')));
});
