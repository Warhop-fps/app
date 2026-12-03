/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 목록표(js/maps/catalog.js)와 브라우저용 맵 창고(js/maps/store.js) 시험. 목록표가 맵 데이터와 맞는지, 창고의 목록·고르기가
 *          모든 맵을 받는 maps/index.js와 같은지, 맵 데이터를 필요할 때 받아 채우는지 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogSource, CATALOG_PATH } from '../tools/build-map-catalog.mjs';

const full = await import('../js/maps/index.js');
const store = await import('../js/maps/store.js');

test('목록표가 맵 데이터와 같다(다르면 node tools/build-map-catalog.mjs로 다시 만든다)', async () => {
  assert.equal(readFileSync(CATALOG_PATH, 'utf8'), await catalogSource());
});

test('창고의 목록과 규칙·모드별 고르기가 maps/index.js와 같다', () => {
  assert.deepEqual(store.MAP_LIST, full.MAP_LIST);
  for (const mode of ['team', 'ffa', 'bomb', 'zombie', 'br', 'jump']) {
    for (const r of ['classic', 'knife', 'sniper']) {
      assert.deepEqual(store.mapsForMode(mode, r).map((m) => m.id), full.mapsForMode(mode, r).map((m) => m.id), `${mode}/${r}`);
    }
  }
});

test('맵 데이터는 받기 전에는 없고, ensureMap으로 받으면 채워지고 알린다', async () => {
  const id = 'sorthub';
  assert.equal(store.getMap(id), null);
  assert.equal(store.mapReady(id), false);
  const seen = [];
  const off = store.onMapLoaded((e) => seen.push(e.id));
  const [a, b] = await Promise.all([store.ensureMap(id), store.ensureMap(id)]);
  off();
  assert.equal(a, full.MAPS[id]);
  assert.equal(b, a, '같이 부르면 한 번만 받는다');
  assert.deepEqual(seen, [id]);
  assert.equal(store.getMap(id), a);
  assert.equal(store.mapReady(id), true);
  assert.equal(await store.ensureMap('__proto__'), null, '모르는 id');
  assert.equal(store.getMap('testyard'), full.TEST_MAP);
});

test('비밀 스팟 수는 데이터를 받기 전에도 안다', () => {
  for (const id of full.MAP_IDS) {
    const n = (full.MAPS[id].secrets || []).filter((s) => !(s && s.egg)).length;
    assert.equal(store.SECRET_COUNTS[id], n, id);
  }
});
