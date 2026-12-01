/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: Blender로 만든 무기 1인칭 모형과 상점 그림(assets/models/weapons)을 시험한다. 목록과 파일이 맞는지(해시 이름·크기·삼각형 수·그림 크기),
 *          디코더가 필요 없는 확장만 쓰는지, 게임이 찾는 노드(body·부품·muzzle)가 있는지, 만드는 스크립트와 자산 장부 줄이 있는지 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { WEAPON_ART } from '../js/weapons/weapon-art-manifest.js';

const DIR = new URL('../assets/models/weapons/', import.meta.url);
const VIEWMODEL_SRC = readFileSync(new URL('../js/weapons/viewmodel.js', import.meta.url), 'utf8');
const ASSETS_DOC = readFileSync(new URL('../docs/ASSETS.md', import.meta.url), 'utf8');
const SHOP_SRC = readFileSync(new URL('../js/ui/shop.js', import.meta.url), 'utf8');
const MODELS_SRC = readFileSync(new URL('../js/weapons/models.js', import.meta.url), 'utf8');
const CSS_SRC = readFileSync(new URL('../css/fps.css', import.meta.url), 'utf8');
/** 게임이 디코더 없이 읽는 확장(CSP에 wasm 허용이 없어 Draco·meshopt·KTX2는 못 쓴다) */
const ALLOWED_EXT = ['EXT_texture_webp', 'KHR_materials_emissive_strength', 'KHR_mesh_quantization', 'KHR_texture_transform'];
/** 상점 그림 한 장의 상한 */
const MAX_THUMB_BYTES = 40 * 1024;
/** 무기 하나의 상한 */
const MAX_BYTES = 1024 * 1024, MAX_TRIS = 18000;   // 긴 총(지정사수·저격·LN-3)까지 들어가는 상한. 보통 소총 700 KB·1.3만, 권총 400 KB·6천

/** 1인칭 모형(glb)이 있는 무기. 상점 그림만 있는 무기(shopOnly)는 뺀다 */
const MODELS = Object.entries(WEAPON_ART).filter(([, e]) => !e.shopOnly);

function readGlb(buf) {
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'glTF 매직');
  assert.equal(buf.readUInt32LE(4), 2, 'glTF 2.0');
  const len = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, 'JSON 덩어리');
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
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

test('자산 장부에 무기 모형 줄이 있다', () => {
  assert.match(ASSETS_DOC, /assets\/models\/weapons\//);
});
