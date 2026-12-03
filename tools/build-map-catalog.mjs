/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 목록표(js/maps/catalog.js)를 맵 데이터에서 만든다. 브라우저 첫 화면은 이 표로 맵 목록을 그리고 맵 데이터는 나중에 받는다(js/maps/store.js).
 *          맵을 더하거나 이름·설명·태그·규칙·모드 칸을 바꾸면 다시 만든다: node tools/build-map-catalog.mjs (tests/map-catalog.test.mjs가 어긋남을 잡는다)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CATALOG_PATH = fileURLToPath(new URL('../js/maps/catalog.js', import.meta.url));

/** 목록표 한 줄: 메뉴 항목(maps/registry.js listEntry)에서 불러오기 상태·점검 표시를 빼고, 비밀 스팟 수(이스터 에그 제외)를 더한다 */
export function catalogEntry(entry, data) {
  const { ok, fallback, maintenance, ...rest } = entry;
  const secrets = Array.isArray(data && data.secrets) ? data.secrets.filter((s) => !(s && s.egg)).length : 0;
  return { ...rest, secrets };
}

/** 지금 맵 데이터로 만든 catalog.js 내용. 불러오지 못한 맵이 있으면 던진다(테스트 맵 복제본을 목록표에 넣지 않는다) */
export async function catalogSource() {
  const { MAP_IDS, MAP_LIST, MAP_STATUS, MAPS } = await import('../js/maps/index.js');
  const broken = MAP_IDS.filter((id) => !MAP_STATUS[id].ok);
  if (broken.length) throw new Error('불러오지 못한 맵: ' + broken.map((id) => `${id}(${MAP_STATUS[id].error})`).join(', '));
  const rows = MAP_IDS.map((id) => catalogEntry(MAP_LIST.find((m) => m.id === id), MAPS[id]));
  return [
    '/*',
    ' * Date: 06NOV2026',
    ' * Author: Minkyu Jung',
    ' * Purpose: 맵 목록표(만든 파일, 손으로 고치지 않는다). tools/build-map-catalog.mjs가 맵 데이터에서 만든다. 브라우저는 이 표로 맵 목록을 그리고 데이터는 필요할 때 받는다.',
    ' */',
    '/** MAP_IDS 순서. 칸은 maps/registry.js listEntry와 같고(ok·fallback·maintenance 제외) secrets = 비밀 스팟 수(이스터 에그 제외) */',
    'export const MAP_CATALOG = Object.freeze([',
    ...rows.map((r) => '  ' + JSON.stringify(r) + ','),
    ']);',
    ''
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(CATALOG_PATH, await catalogSource());
  console.log('만듦:', CATALOG_PATH);
}
