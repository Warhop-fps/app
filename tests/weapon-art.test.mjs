/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: Blender로 만든 무기 1인칭 모형과 상점 그림(assets/models/weapons)을 시험한다. 목록과 파일이 맞는지(해시 이름·크기·삼각형 수·그림 크기),
 *          디코더가 필요 없는 확장만 쓰는지, 게임이 찾는 노드(body·부품·muzzle)가 있는지, 만드는 스크립트와 자산 장부 줄이 있는지 본다.
 *          모든 무기에 모형과 그림이 있는지, 긴 칼의 칼날 UV 띠가 게임 코드의 값과 맞는지, 빛나는 면의 재질 이름 규칙,
 *          무기 선택·마이페이지의 무기 그림 칸(그림이 없거나 받지 못하면 선 아이콘)도 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { WEAPON_ART } from '../js/weapons/weapon-art-manifest.js';
import { WEAPON_IDS } from '../js/weapons/defs.js';
import { paintWeaponArt, weaponArt } from '../js/ui/parts.js';
import { ARMS_ART } from '../js/weapons/arms-art-manifest.js';
import { MAX_GLB_BYTES, MAX_TRIS, checkArmsArt, checkWeaponArt } from '../tools/check-weapon-art.mjs';

const DIR = new URL('../assets/models/weapons/', import.meta.url);
const VIEWMODEL_SRC = readFileSync(new URL('../js/weapons/viewmodel.js', import.meta.url), 'utf8');
const ASSETS_DOC = readFileSync(new URL('../docs/ASSETS.md', import.meta.url), 'utf8');
const SHOP_SRC = readFileSync(new URL('../js/ui/shop.js', import.meta.url), 'utf8');
const MODELS_SRC = readFileSync(new URL('../js/weapons/models.js', import.meta.url), 'utf8');
const CSS_SRC = readFileSync(new URL('../css/fps.css', import.meta.url), 'utf8');
const LOADOUT_SRC = readFileSync(new URL('../js/ui/loadout.js', import.meta.url), 'utf8');
const MYPAGE_SRC = readFileSync(new URL('../js/ui/mypage.js', import.meta.url), 'utf8');
/** 게임이 디코더 없이 읽는 확장(CSP에 wasm 허용이 없어 Draco·meshopt·KTX2는 못 쓴다) */
const ALLOWED_EXT = ['EXT_texture_webp', 'KHR_materials_emissive_strength', 'KHR_mesh_quantization', 'KHR_texture_transform'];
/** 상점 그림 한 장의 상한 */
const MAX_THUMB_BYTES = 40 * 1024;
/** 무기 하나의 상한 */
const MAX_BYTES = MAX_GLB_BYTES;   // 1 MB·삼각형 18,000개(tools/check-weapon-art.mjs): 긴 총(지정사수·저격·LN-3)까지 들어가는 상한. 보통 소총 700 KB·1.3만, 권총 400 KB·6천

/** 1인칭 모형(glb)이 있는 무기. 상점 그림만 있는 무기(shopOnly)는 뺀다 */
const MODELS = Object.entries(WEAPON_ART).filter(([, e]) => !e.shopOnly);

function readGlb(buf) {
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'glTF 매직');
  assert.equal(buf.readUInt32LE(4), 2, 'glTF 2.0');
  const len = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, 'JSON 덩어리');
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

/** glb의 JSON과 이진 덩어리. floats(접근자 번호) = 그 접근자의 실수를 한 줄로 편 배열 */
function openGlb(buf) {
  const json = readGlb(buf);
  const at = 20 + buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(at + 4), 0x004e4942, 'BIN 덩어리');
  const bin = buf.subarray(at + 8, at + 8 + buf.readUInt32LE(at));
  const floats = (index) => {
    const a = json.accessors[index], view = json.bufferViews[a.bufferView];
    assert.equal(a.componentType, 5126, '실수 접근자');
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], stride = view.byteStride || n * 4, start = (view.byteOffset || 0) + (a.byteOffset || 0);
    const out = [];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out.push(bin.readFloatLE(start + i * stride + k * 4));
    return out;
  };
  return { json, floats };
}

function viewmodelIds() {
  const m = VIEWMODEL_SRC.match(/export const VIEWMODEL_IDS = Object\.freeze\(\[([\s\S]*?)\]\)/);
  return [...m[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
}

test('목록의 무기는 모두 1인칭 모형이 있는 무기이고, 만드는 스크립트가 있다', () => {
  const ids = viewmodelIds();
  for (const [id, e] of Object.entries(WEAPON_ART)) {
    assert.ok(ids.includes(id), `VIEWMODEL_IDS에 없는 id: ${id}`);
    assert.ok(existsSync(new URL(`../tools/models/weapons/${id}.py`, import.meta.url)), `${id}.py`);
    assert.ok(e.shopOnly ? !e.file : !!e.file, `${id}: 모형 파일이 있거나 상점 그림만(shopOnly)이거나`);
  }
});

test('파일 이름의 해시가 내용과 맞고, 목록에 없는 파일이 남아 있지 않다', () => {
  const listed = new Set(Object.values(WEAPON_ART).flatMap((e) => [e.file, e.thumb]).filter(Boolean));
  for (const f of readdirSync(DIR)) assert.ok(listed.has(f), `목록에 없는 파일: ${f}`);
  for (const [id, e] of MODELS) {
    assert.match(e.file, new RegExp(`^${id}-[0-9a-f]{8}\\.glb$`));
    const buf = readFileSync(new URL(e.file, DIR));
    assert.equal(createHash('sha256').update(buf).digest('hex').slice(0, 8), e.file.slice(id.length + 1, -4), `${id}: 해시`);
    assert.equal(buf.length, e.bytes, `${id}: 크기`);
  }
});

test('상점 그림: 무기마다 해시 이름의 WebP 한 장(640×256, 투명 배경, 40 KB 이하)', () => {
  for (const [id, e] of Object.entries(WEAPON_ART)) {
    assert.match(e.thumb || '', new RegExp(`^${id}-[0-9a-f]{8}\\.webp$`), `${id}: 그림 이름`);
    const buf = readFileSync(new URL(e.thumb, DIR));
    assert.equal(createHash('sha256').update(buf).digest('hex').slice(0, 8), e.thumb.slice(id.length + 1, -5), `${id}: 그림 해시`);
    assert.ok(buf.length <= MAX_THUMB_BYTES, `${id}: 그림 ${buf.length} bytes`);
    assert.equal(buf.toString('latin1', 0, 4), 'RIFF');
    assert.equal(buf.toString('latin1', 8, 12), 'WEBP');
    // 확장 형식(VP8X): 알파 표시와 캔버스 크기
    assert.equal(buf.toString('latin1', 12, 16), 'VP8X', `${id}: 투명 배경(알파)이 있는 WebP`);
    assert.ok(buf[20] & 0x10, `${id}: 알파 표시`);
    assert.equal(1 + buf.readUIntLE(24, 3), 640, `${id}: 너비`);
    assert.equal(1 + buf.readUIntLE(27, 3), 256, `${id}: 높이`);
  }
});

test('상점 카드는 모형이 있는 무기의 그림을 늦게 불러오고(loading=lazy), 없는 무기는 선 아이콘을 쓴다', () => {
  assert.ok(SHOP_SRC.includes('weaponThumbUrl(w.id)'));
  assert.ok(SHOP_SRC.includes("class: 'sk-shop-art-img', src: thumb, alt: '', loading: 'lazy'"));
  assert.ok(MODELS_SRC.includes('export const weaponThumbUrl'));
  assert.ok(CSS_SRC.includes('.sk-shop-art {'));
});

test('무기 glb: 크기·삼각형 상한, 디코더 없는 확장, 필요한 노드, 한쪽 면 재질', () => {
  for (const [id, e] of MODELS) {
    const buf = readFileSync(new URL(e.file, DIR));
    assert.ok(buf.length <= MAX_BYTES, `${id}: ${buf.length} bytes`);
    const j = readGlb(buf);
    for (const x of [...(j.extensionsUsed || []), ...(j.extensionsRequired || [])]) assert.ok(ALLOWED_EXT.includes(x), `${id}: 디코더가 필요한 확장 ${x}`);
    const names = j.nodes.map((n) => n.name);
    assert.equal(new Set(names).size, names.length, `${id}: 노드 이름이 겹친다`);
    // 몸통(body)은 통째로 움직이는 무기(쌍발 기관단총·수류탄)에는 없다. 그런 무기는 부품이 몸통이다
    for (const n of ['muzzle', ...e.parts]) assert.ok(names.includes(n), `${id}: 노드 ${n}`);
    assert.ok(names.includes('body') || e.parts.length > 0, `${id}: 몸통도 부품도 없다`);
    // 삼각형 수(색인 수 / 3)
    let tris = 0;
    for (const mesh of j.meshes) for (const p of mesh.primitives) tris += (p.indices != null ? j.accessors[p.indices].count : j.accessors[p.attributes.POSITION].count) / 3;
    assert.ok(tris <= MAX_TRIS, `${id}: 삼각형 ${tris}`);
    assert.equal(tris, e.tris, `${id}: 목록의 삼각형 수`);
    // 굽은 재질(텍스처 셋)은 한쪽 면만 그린다
    const baked = j.materials.filter((m) => m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture);
    assert.equal(baked.length, 1, `${id}: 굽은 재질은 하나`);
    assert.ok(!baked[0].doubleSided, `${id}: 한쪽 면`);
    assert.ok(baked[0].normalTexture && baked[0].pbrMetallicRoughness.metallicRoughnessTexture, `${id}: 법선·금속성/거칠기 텍스처`);
  }
});

test('자산 장부에 무기 모형 줄과 팔 모형 줄이 있다', () => {
  assert.match(ASSETS_DOC, /assets\/models\/weapons\//);
  assert.match(ASSETS_DOC, /assets\/models\/arms\//);
});

test('1인칭 팔 모형: 파일이 있고 팔 전체가 1 MB·삼각형 18,000개 안이며, 손·아래팔·팀 색 띠 노드와 손 모양 변형이 있다', () => {
  const res = checkArmsArt();
  assert.deepEqual(res.problems, [], '팔 모형 문제');
  assert.ok(res.ok && res.bytes > 0 && res.bytes <= MAX_GLB_BYTES && res.tris > 0 && res.tris <= MAX_TRIS, `${res.bytes} bytes, 삼각형 ${res.tris}`);
  const buf = readFileSync(new URL(`../assets/models/arms/${ARMS_ART.file}`, import.meta.url));
  assert.equal(createHash('sha256').update(buf).digest('hex').slice(0, 8), ARMS_ART.file.slice(5, -4), '파일 이름의 해시');
  const { json } = openGlb(buf);
  for (const x of [...(json.extensionsUsed || []), ...(json.extensionsRequired || [])]) assert.ok(ALLOWED_EXT.includes(x), `디코더가 필요한 확장 ${x}`);
  const baked = json.materials.filter((m) => m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture);
  assert.equal(baked.length, 1, '굽은 재질은 하나');
  assert.ok(json.materials.some((m) => m.name === 'team_band' && !(m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture)), '팀 색 띠는 굽지 않는 재질(게임이 팀 색을 입힌다)');
  // 노드에 자리·회전이 없어야 게임의 손 좌표(makeArm)에 그대로 들어간다
  for (const n of json.nodes) assert.ok(!n.translation && !n.rotation && !n.scale, `${n.name}: 노드 변환이 없어야 한다`);
});

test('팔 빠짐 검사기는 없는 파일, 예산 초과, 빠진 노드·변형, 잘못된 굵기 범위를 잡아낸다', () => {
  assert.match(checkArmsArt({ art: null }).problems.join(' / '), /목록에 없다/);
  assert.match(checkArmsArt({ art: { ...ARMS_ART, file: 'arms-00000000.glb' } }).problems.join(' / '), /팔 모형 파일이 없다/);
  assert.match(checkArmsArt({ art: { ...ARMS_ART, tris: 1 } }).problems.join(' / '), /목록의 크기·삼각형 수/);
  assert.match(checkArmsArt({ art: { ...ARMS_ART, band: 'no_band' } }).problems.join(' / '), /노드가 없다: no_band/);
  assert.match(checkArmsArt({ art: { ...ARMS_ART, morph: 'no_morph' } }).problems.join(' / '), /모양 변형 no_morph/);
  assert.match(checkArmsArt({ art: { ...ARMS_ART, grip: [0.03, 0.01] } }).problems.join(' / '), /잡는 굵기 범위/);
  assert.equal(checkArmsArt({ art: { ...ARMS_ART, parts: ['hand'] } }).ok, false);
});

test('모든 무기의 잡는 굵기가 팔 모형의 범위 안이고, 게임이 팔 모형을 한 번만 받아 코드 도형 대신 쓴다(받지 못하면 코드 도형 그대로)', () => {
  const [r0, r1] = ARMS_ART.grip;
  const calls = [...VIEWMODEL_SRC.matchAll(/makeArm\('([RL])', \[[^\]]*\], \[[^\]]*\], \[[^\]]*\](?:, ([0-9.]+))?\)/g)];
  assert.ok(calls.length >= 50, `makeArm 호출 ${calls.length}곳`);
  const def = Number((VIEWMODEL_SRC.match(/function makeArm\(side, pos, axis, back, r = ([0-9.]+)\)/) || [])[1]);
  assert.ok(def >= r0 && def <= r1, `기본 굵기 ${def}`);
  for (const c of calls) {
    const r = c[2] ? Number(c[2]) : def;
    assert.ok(r >= r0 - 1e-9 && r <= r1 + 1e-9, `잡는 굵기 ${r}가 팔 모형의 범위 ${r0}~${r1} 밖이다: ${c[0]}`);
  }
  assert.ok(MODELS_SRC.includes('export function loadArmsModel()') && MODELS_SRC.includes('if (armsScene) return Promise.resolve(armsScene);'), '한 번만 받는다');
  assert.ok(VIEWMODEL_SRC.includes('if (!dressArm(g)) {'), '모형이 없으면 코드 도형 팔을 만든다');
  assert.ok(VIEWMODEL_SRC.includes("put('arm_band', bandSrc.geometry, M.band, u.fore);"), '팀 색 띠는 팀 색 재질을 쓴다');
});

test('무기 정의의 모든 무기(지금 39종)에 그 무기만의 1인칭 모형과 그림이 있다: 목록·파일·1 MB·삼각형 18,000개(빠진 무기가 하나라도 있으면 실패)', () => {
  assert.ok(WEAPON_IDS.length >= 39, `무기 정의가 줄었다(${WEAPON_IDS.length}종): 39종이 모두 모형과 그림을 가진 뒤로는 줄지 않아야 한다`);
  const res = checkWeaponArt();
  assert.deepEqual(res.rows.map((r) => r.id), [...WEAPON_IDS], '무기 정의의 id를 빠짐없이 돌았다');
  const gaps = res.rows.filter((r) => r.problems.length).map((r) => `${r.id}: ${r.problems.join(' / ')}`);
  assert.deepEqual(gaps, [], '빠진 무기');
  assert.ok(res.ok);
  for (const r of res.rows) {
    assert.ok(r.bytes > 0 && r.bytes <= MAX_GLB_BYTES, `${r.id}: 모형 ${r.bytes} bytes`);
    assert.ok(r.tris > 0 && r.tris <= MAX_TRIS, `${r.id}: 삼각형 ${r.tris}`);
    assert.ok(r.thumbBytes > 0, `${r.id}: 그림`);
  }
  assert.deepEqual([MAX_GLB_BYTES, MAX_TRIS], [1024 * 1024, 18000], '예산: 1 MB, 삼각형 18,000개');
});

test('빠짐 검사기는 목록에 없는 무기, 그림만 있는 무기, 남의 모형을 빌린 무기, 없는 파일을 잡아낸다', () => {
  const problemsOf = (art, ids = ['ar_std', 'pt_std']) => Object.fromEntries(checkWeaponArt({ art, ids }).rows.map((r) => [r.id, r.problems.join(' / ')]));
  assert.deepEqual(problemsOf(WEAPON_ART), { ar_std: '', pt_std: '' });
  assert.match(problemsOf({ ar_std: WEAPON_ART.ar_std }).pt_std, /목록에 없다/);
  assert.match(problemsOf({ ...WEAPON_ART, pt_std: { thumb: WEAPON_ART.pt_std.thumb, shopOnly: true } }).pt_std, /1인칭 모형이 없다/);
  assert.match(problemsOf({ ...WEAPON_ART, pt_std: { ...WEAPON_ART.pt_std, file: WEAPON_ART.ar_std.file } }).pt_std, /이 무기의 것이 아니다.*같은 모형 파일을 쓴다/);
  assert.match(problemsOf({ ...WEAPON_ART, pt_std: { ...WEAPON_ART.pt_std, file: 'pt_std-00000000.glb' } }).pt_std, /모형 파일이 없다/);
  assert.match(problemsOf({ ...WEAPON_ART, pt_std: { ...WEAPON_ART.pt_std, thumb: null } }).pt_std, /그림이 없다/);
  assert.match(problemsOf({ ...WEAPON_ART, pt_std: { ...WEAPON_ART.pt_std, tris: 1 } }).pt_std, /목록의 크기·삼각형 수/);
  // 무기 정의에 새 id가 생겼는데 빌더·스크립트·모형이 없으면(닮은 무기 모형을 빌려 그리던 예전 방식) 걸린다
  const fresh = checkWeaponArt({ art: WEAPON_ART, ids: ['zz_new'] });
  assert.equal(fresh.ok, false);
  assert.match(fresh.rows[0].problems.join(' / '), /목록에 없다/);
  assert.equal(checkWeaponArt({ ids: [] }).ok, false, '검사할 무기가 없으면 통과가 아니다');
});

test('긴 칼(카타나·질풍검): 칼날·칼집 노드가 있고, 칼날 UV가 게임 코드의 띠(BLADE_UV) 안에 길이 방향 그대로 펼쳐져 있다', () => {
  const m = VIEWMODEL_SRC.match(/const BLADE_UV = \{ v0: ([\d.]+), h: ([\d.]+) \};/);
  assert.ok(m, 'viewmodel.js의 BLADE_UV');
  const v0 = Number(m[1]), h = Number(m[2]);
  for (const id of ['ml_katana', 'ml_yasuo']) {
    assert.deepEqual(WEAPON_ART[id].parts, ['blade', 'saya'], `${id}: 부품`);
    const { json, floats } = openGlb(readFileSync(new URL(WEAPON_ART[id].file, DIR)));
    const uvOf = (name) => {
      const node = json.nodes.find((n) => n.name === name);
      assert.ok(node && node.mesh != null, `${id}: ${name} 메시`);
      const flat = floats(json.meshes[node.mesh].primitives[0].attributes.TEXCOORD_0);
      const u = flat.filter((_, i) => i % 2 === 0), v = flat.filter((_, i) => i % 2 === 1);
      return { u: [Math.min(...u), Math.max(...u)], v: [Math.min(...v), Math.max(...v)] };
    };
    const blade = uvOf('blade');
    const near = (a, b) => Math.abs(a - b) < 2e-3;
    assert.ok(near(blade.u[0], 0) && near(blade.u[1], 1), `${id}: 칼날 u = 길이 0..1 (${blade.u})`);
    assert.ok(near(blade.v[0], v0) && near(blade.v[1], v0 + h), `${id}: 칼날 v = 띠 ${v0}..${v0 + h} (${blade.v})`);
    // 다른 부품의 UV는 그 띠 밖에 있어야 칼날 무늬에 섞이지 않는다
    for (const name of ['body', 'saya']) assert.ok(uvOf(name).v[0] > v0 + h + 0.005, `${id}: ${name}의 UV가 칼날 띠와 겹친다 (${uvOf(name).v})`);
  }
});

test('빛나는 면: 번개의 흰 심과 빛 껍질은 재질 이름(fx_unlit_·fx_add_)으로 알리고, 게임이 그 이름을 읽는다', () => {
  const { json } = openGlb(readFileSync(new URL(WEAPON_ART.zs_bolt.file, DIR)));
  const names = json.materials.map((x) => x.name);
  assert.ok(names.includes('fx_unlit_core') && names.includes('fx_add_glow'), `zs_bolt 재질: ${names}`);
  assert.equal(json.materials.find((x) => x.name === 'fx_add_glow').alphaMode, 'BLEND');
  assert.ok(VIEWMODEL_SRC.includes('/^fx_(add|unlit)_/'));
  assert.ok(openGlb(readFileSync(new URL(WEAPON_ART.gv_gun.file, DIR))).json.materials.some((x) => x.name === 'fx_add_halo'));
});

/** 아주 작은 DOM 대역: 무기 그림 칸이 만드는 요소만 흉내 낸다 */
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.kids = [];
    this.attrs = {};
    this.handlers = {};
    this.className = '';
    const extra = new Set();
    this.classList = { add: (c) => extra.add(c), remove: (c) => extra.delete(c), contains: (c) => extra.has(c) || this.className.split(/\s+/).includes(c) };
  }
  append(...list) { this.kids.push(...list); }
  replaceChildren(...list) { this.kids = list; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
  fire(type) { for (const fn of this.handlers[type] || []) fn({ target: this }); }
}

test('무기 그림 칸: 그림이 있으면 늦게 불러오는 그림, 없거나 받지 못하면 선 아이콘', () => {
  const saved = { document: globalThis.document, Node: globalThis.Node };
  globalThis.Node = FakeNode;
  globalThis.document = { createElement: (tag) => new FakeEl(tag), createElementNS: (_, tag) => new FakeEl(tag) };
  try {
    const cell = weaponArt('ar_std', 1, 'sk-lo-ico');
    assert.ok(cell.classList.contains('sk-lo-ico') && cell.classList.contains('has-art'));
    const img = cell.kids[0];
    assert.equal(img.tagName, 'IMG');
    assert.ok(img.attrs.src.endsWith(`/assets/models/weapons/${WEAPON_ART.ar_std.thumb}`), img.attrs.src);
    assert.equal(img.attrs.loading, 'lazy');
    assert.equal(img.attrs.alt, '');
    // 받지 못하면 선 아이콘으로 바꾼다
    img.fire('error');
    assert.ok(!cell.classList.contains('has-art'));
    assert.equal(cell.kids.length, 1);
    assert.equal(cell.kids[0].tagName, 'SVG');
    // 그림이 없는 무기(목록에 없는 id)는 처음부터 선 아이콘
    const none = paintWeaponArt(new FakeEl('span'), 'zz_none', 'rifle');
    assert.ok(!none.classList.contains('has-art'));
    assert.equal(none.kids[0].tagName, 'SVG');
  } finally {
    globalThis.document = saved.document;
    globalThis.Node = saved.Node;
  }
});

test('무기 선택 화면과 마이페이지는 아이콘 칸에 무기 그림을 넣는다(선 아이콘은 대체용으로 남는다)', () => {
  assert.ok(LOADOUT_SRC.includes("weaponArt(w.id, w.slot, 'sk-lo-ico')"), '무기 선택 카드');
  assert.ok(LOADOUT_SRC.includes("weaponArt(w.id, w.slot, 'sk-lc-ico')"), '부활 대기 패널');
  assert.ok(/glyph: weaponGlyph\(w\.id, w\.slot\), art: w\.id/.test(LOADOUT_SRC), '빠른 교체 줄');
  assert.ok(/glyph: weaponGlyph\(w\.id, w\.slot\), art: w\.id/.test(MYPAGE_SRC), '마이페이지 장비 칸');
  assert.ok(CSS_SRC.includes('.sk-lo-ico.has-art, .sk-lc-ico.has-art, .sk-choice-ico.has-art {'));
});
