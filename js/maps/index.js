/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 목록과 모든 맵 데이터(노드·서버·시험·도구용). MAP_IDS에 적힌 파일을 모두 기다려 불러오고, 없거나 깨진 맵은 테스트 맵으로 대신한다.
 *          브라우저는 첫 화면을 빨리 띄우려고 이 모듈 대신 maps/store.js(목록은 catalog.js, 데이터는 필요할 때)를 쓴다.
 */
/**
 * Warhop — 맵 목록
 *
 *   const { MAPS, MAP_LIST, getMap, mapsForRuleset, mapsForMode } = await import('./maps/index.js');
 *   MAPS[id]                → 맵 데이터 (불러오기 실패 시 TEST_MAP 복제본, fallback:true)
 *   MAP_LIST                → [{ id, name, nameEn, desc, ok, fallback, rulesets, tag, mission, zombie, br, brOnly, jump, maintenance, test? }] 메뉴용. 마지막이 테스트 맵
 *   mapsForRuleset('knife') → 그 규칙을 고를 수 있는 MAP_LIST 항목(테스트 맵·좀비 전용 맵·배틀로얄 전용 맵·점프맵 전용 맵 제외)
 *   mapsForMode('bomb', r)  → 그 모드로 고를 수 있는 MAP_LIST 항목(maps/registry.js pickForMode)
 *
 * (이 모듈은 top-level await를 쓰므로 import 하는 쪽은 맵 로딩을 기다린다.)
 */
import { MAP_IDS, TEST_MAP, loadMapFile, listEntry, testEntry, pickForRuleset, pickForMode } from './registry.js';

export { MAP_IDS, MAINTENANCE_MAP_IDS, TEST_MAP } from './registry.js';

const loaded = await Promise.all(MAP_IDS.map(loadMapFile));

/** 맵 데이터 (실패한 맵은 TEST_MAP 복제본) */
export const MAPS = Object.freeze(Object.fromEntries(MAP_IDS.map((id, i) => [id, loaded[i].data])));

/** 불러오기 상태 { id: { ok, error } } */
export const MAP_STATUS = Object.freeze(Object.fromEntries(MAP_IDS.map((id, i) => [id, { ok: loaded[i].ok, error: loaded[i].error }])));

/** 메뉴용 목록 (+ 테스트 맵) */
export const MAP_LIST = Object.freeze([...MAP_IDS.map((id, i) => listEntry(id, loaded[i].data, loaded[i].ok)), testEntry()]);

/** 이 규칙을 고를 수 있는 맵(MAP_LIST 항목). 모르는 규칙이면 클래식 기준 */
export function mapsForRuleset(id) {
  return pickForRuleset(MAP_LIST, id);
}

/** 이 모드·규칙으로 고를 수 있는 맵(MAP_LIST 항목) */
export function mapsForMode(mode, ruleset) {
  return pickForMode(MAP_LIST, mode, ruleset);
}

/** id → 맵 데이터 (없으면 null). 'testyard'는 TEST_MAP */
export function getMap(id) {
  if (id === TEST_MAP.id) return TEST_MAP;
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(MAPS, id) ? MAPS[id] : null;   // id는 방장이 보낸 값일 수 있다
}
