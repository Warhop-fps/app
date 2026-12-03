/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 브라우저용 맵 목록과 맵 데이터 창고. 목록은 catalog.js로 바로 만들고(맵 파일을 받지 않는다), 맵 데이터는 필요할 때 받는다.
 *          첫 화면을 맵 파일 26개를 기다리지 않고 띄우고, 메뉴가 뜬 뒤 prefetchMaps로 뒤에서 받아 둔다.
 */
/**
 * maps/index.js와 같은 이름에 '받기'를 더했다(main.js가 ctx.maps로 넘긴다).
 *   MAP_LIST · mapsForRuleset(r) · mapsForMode(mode, r) · MAP_IDS · TEST_MAP   바로 쓸 수 있다
 *   MAPS[id] · getMap(id)       받아 둔 맵 데이터 | null(아직 안 받음). 받으면 같은 MAPS 객체에 채워진다
 *   ensureMap(id)               → Promise<data|null>. 한 번만 받는다. 파일을 못 받으면 테스트 맵 복제본(fallback:true)을 주고, 다음 호출 때 다시 받아 본다
 *   mapReady(id)                받아 둔 정상 데이터가 있는가
 *   prefetchMaps(ids?, n?)      → Promise. 뒤에서 n개씩 받는다(기본: 모든 맵, 2개씩)
 *   onMapLoaded(fn)             fn({ id, data, ok })를 맵을 받을 때마다 부른다 → 끊는 함수
 */
import { MAP_IDS, MAINTENANCE_MAP_IDS, TEST_MAP, loadMapFile, testEntry, pickForRuleset, pickForMode } from './registry.js';
import { MAP_CATALOG } from './catalog.js';

export { MAP_IDS, MAINTENANCE_MAP_IDS, TEST_MAP };

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const known = new Set(MAP_IDS);

/** 메뉴용 목록(+ 테스트 맵). 목록표에 없는 맵은 넣지 않는다(목록표를 다시 만들어야 한다: tools/build-map-catalog.mjs) */
export const MAP_LIST = Object.freeze([
  ...MAP_CATALOG.filter((e) => known.has(e.id)).map((e) => {
    const { secrets, ...rest } = e;
    return { ...rest, ok: true, fallback: false, maintenance: MAINTENANCE_MAP_IDS.includes(e.id) };
  }),
  testEntry()
]);

/** 맵 id → 비밀 스팟 수(이스터 에그 제외). 데이터를 받기 전에도 쓸 수 있다 */
export const SECRET_COUNTS = Object.freeze(Object.fromEntries(MAP_CATALOG.map((e) => [e.id, e.secrets | 0])));

/** 받아 둔 맵 데이터(받을 때마다 채워진다) */
export const MAPS = {};
/** 불러오기 상태 { id: { ok, error } } (받은 맵만) */
export const MAP_STATUS = {};

const pending = new Map();
const listeners = new Set();

export function mapsForRuleset(id) {
  return pickForRuleset(MAP_LIST, id);
}

export function mapsForMode(mode, ruleset) {
  return pickForMode(MAP_LIST, mode, ruleset);
}

/** id → 받아 둔 맵 데이터 | null. 'testyard'는 TEST_MAP */
export function getMap(id) {
  if (id === TEST_MAP.id) return TEST_MAP;
  return typeof id === 'string' && hasOwn(MAPS, id) ? MAPS[id] : null;   // id는 방장이 보낸 값일 수 있다
}

export function mapReady(id) {
  return id === TEST_MAP.id || (typeof id === 'string' && hasOwn(MAP_STATUS, id) && MAP_STATUS[id].ok === true);
}

/** 맵 데이터를 받는다. 모르는 id면 null */
export function ensureMap(id) {
  if (id === TEST_MAP.id) return Promise.resolve(TEST_MAP);
  if (typeof id !== 'string' || !known.has(id)) return Promise.resolve(null);
  if (mapReady(id)) return Promise.resolve(MAPS[id]);
  if (!pending.has(id)) {
    pending.set(id, loadMapFile(id).then((r) => {
      pending.delete(id);   // 실패했으면 다음 호출 때 다시 받아 본다(그동안은 테스트 맵 복제본)
      if (r.ok || !mapReady(id)) { MAPS[id] = r.data; MAP_STATUS[id] = { ok: r.ok, error: r.error }; }
      for (const fn of [...listeners]) {
        try { fn({ id, data: MAPS[id], ok: r.ok }); } catch (err) { console.error('[maps] onMapLoaded', err); }
      }
      return MAPS[id];
    }));
  }
  return pending.get(id);
}

/** 맵들을 뒤에서 n개씩 받는다. 하나가 실패해도 나머지를 받는다 */
export async function prefetchMaps(ids = MAP_IDS, n = 2) {
  const queue = ids.filter((id) => !mapReady(id));
  const worker = async () => { while (queue.length) await ensureMap(queue.shift()); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, queue.length)) }, worker));
}

export function onMapLoaded(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
