/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵마다 꾸밈 설정(보기만 하는 것). 분위기에 맞는 먼 경치·구름·얼룩·벽 설비·맵 밖 경치를 고른다.
 *          맵 파일(충돌·스폰)과 떼어 두어 꾸밈을 바꿔도 플레이가 달라지지 않는다. 쓰는 곳은 maps/builder.js → engine/dress.js.
 */
/**
 * Warhop — 맵 꾸밈 설정. 자세한 칸 설명은 docs/MAP_GUIDE.md 14절.
 *
 *   dressFor(data) → 설정 객체 또는 null(꾸밈 없음)
 *     순서: BASE ← STYLE[맵의 style] ← DRESS[data.id] ← data.dress(맵 파일에 직접 적은 것)
 *     data.dress === false면 그 맵은 꾸미지 않는다. 여기에 없는 맵(새 맵)은 BASE + 'urban'을 쓴다.
 *
 * 칸(모두 생략 가능)
 *   style       'urban' | 'harbor' | 'industrial' | 'desert' | 'garden' | 'indoor'
 *   night       true면 먼 건물 창에 불이 켜진다
 *   contact     벽과 바닥이 만나는 그늘의 세기(0이면 없음, 기본 1)
 *   borderFade  false면 맵 끝 표시 벽이 멀리서도 보인다(기본은 2~7 m 안에서만 보인다. borderNear·borderFar로 고친다)
 *   skin        { sand: 'sandstone' }처럼 그 재질 상자의 옆면에만 다른 재질을 입힌다(윗면과 충돌 재질은 그대로)
 *   ground      { density(100 m²당 개수), stains, cracks, puddles, litter, manholes, tires, moss }  바닥 데칼의 비중
 *   walls       { density, leaks, damp, cracks, posters, tags, peel, holes, moss }                  벽 데칼의 비중
 *   fixtures    { density, ac, junction, lamp, camera, meter }                                      벽 설비(실외기·분전함…)
 *   debris      { density, kinds: ['bags', 'cardboard', 'pallet', 'tire'] }                         벽 밑 잡동사니(낮은 것만)
 *   trim        { crates: false, coping: false }                                                    상자 테두리, 담 갓돌 끄기
 *   backdrop    { kind: 'city'|'harbor'|'hills'|'mesa'|'forest'|'plant'|'none', dark, dist, scale, turn }
 *   clouds      { cover(0~1), stars, opacity, height, speed } 또는 false
 *   outskirts   { sides: { n, s, e, w: 'city'|'trees'|'yard'|'lot'|'none' }, gap, depth, tall, mats }   맵 밖 경치(북 = -z)
 *   theme       { sky, skyTop, sunColor, sunDir, sunIntensity, ambient, fogNear }  분위기 색 고침(안개 끝 거리는 못 바꾼다: 봇 시야와 묶여 있다)
 *   props       [{ type, x, y, z, rotY, ... }]  손으로 놓는 소품(engine/dress-props.js PROP_TYPES). 충돌이 없다
 *   decals      [{ kind, x, y, z, face: 'up'|'+x'|'-x'|'+z'|'-z', w, h, rotY, alpha }]  손으로 붙이는 데칼
 */

const BASE = Object.freeze({
  style: 'urban',
  contact: 1,
  borderFade: true,
  clouds: { cover: 0.45 },
  backdrop: { kind: 'hills' }
});

const STYLE = Object.freeze({
  urban: {
    ground: { density: 5, stains: 1, cracks: 0.7, puddles: 0.4, litter: 0.6, manholes: 0.15 },
    walls: { density: 9, leaks: 1.2, damp: 0.7, cracks: 0.4, posters: 0.4, tags: 0.2, peel: 0.4, holes: 0.1, moss: 0.2 },
    fixtures: { density: 2.6, ac: 0.6, junction: 0.5, lamp: 0.25, camera: 0.1, meter: 0.25 },
    backdrop: { kind: 'city' }
  },
  harbor: {
    ground: { density: 5, stains: 1.1, cracks: 0.6, puddles: 0.7, litter: 0.4, manholes: 0.1 },
    walls: { density: 9, leaks: 1.4, damp: 1, cracks: 0.4, posters: 0.2, tags: 0.1, peel: 0.5, holes: 0.05, moss: 0.5 },
    fixtures: { density: 2.2, ac: 0.4, junction: 0.5, lamp: 0.3, camera: 0.05, meter: 0.3 },
    backdrop: { kind: 'harbor' }
  },
  industrial: {
    ground: { density: 5, stains: 1.3, cracks: 0.8, puddles: 0.4, litter: 0.3, manholes: 0.2, tires: 0.3 },
    walls: { density: 8, leaks: 1.5, damp: 0.6, cracks: 0.5, posters: 0.1, tags: 0.1, peel: 0, holes: 0.1, moss: 0.1 },
    fixtures: { density: 1.6, ac: 0.2, junction: 0.8, lamp: 0.3, camera: 0.25, meter: 0.1 },
    backdrop: { kind: 'plant' }
  },
  desert: {
    ground: { density: 3, stains: 0.6, cracks: 0.2, puddles: 0, litter: 0.2, manholes: 0, tires: 0.3 },
    walls: { density: 5, leaks: 0.5, damp: 0.3, cracks: 0.9, posters: 0, tags: 0, peel: 0.2, holes: 0.2, moss: 0 },
    fixtures: { density: 0.6, ac: 0.2, junction: 0.6, lamp: 0.2, camera: 0.1, meter: 0 },
    debris: { density: 0.5, kinds: ['tire', 'pallet', 'cardboard'] },
    backdrop: { kind: 'mesa' },
    clouds: { cover: 0.22 }
  },
  garden: {
    ground: { density: 4, stains: 0.6, cracks: 0.4, puddles: 0.3, litter: 0.7, manholes: 0, moss: 0.6 },
    walls: { density: 6, leaks: 0.9, damp: 0.8, cracks: 0.3, posters: 0, tags: 0, peel: 0.3, holes: 0, moss: 0.9 },
    fixtures: { density: 0 },
    debris: { density: 0 },
    backdrop: { kind: 'forest' }
  },
  indoor: {
    ground: { density: 4, stains: 0.9, cracks: 0.4, puddles: 0.1, litter: 0.5, manholes: 0 },
    walls: { density: 6, leaks: 0.2, damp: 0.5, cracks: 0.4, posters: 0.6, tags: 0.1, peel: 0.3, holes: 0.1, moss: 0 },
    fixtures: { density: 1, ac: 0, junction: 0.8, lamp: 0, camera: 0.4, meter: 0 },
    backdrop: { kind: 'none' },
    clouds: false
  }
});

/** 맵마다 고친 값. 여기에 없는 칸은 style 값을 쓴다 */
export const DRESS = Object.freeze({
  // 해 질 녘 항구 뒷골목. 사방이 바다라 맵 밖 경치는 먼 항구 띠뿐이다
  alley: {
    style: 'harbor',
    backdrop: { kind: 'harbor', dark: '#2b2438', dist: 190 },
    clouds: { cover: 0.5 },
    theme: { ambient: 0.5, sunIntensity: 1.1 },
    // 숨은 브랜드 스텐실: 부둣가 서쪽 끝 창고 벽(docs/MAP_SECRETS.md)
    decals: [{ kind: 'warhop', face: '+x', x: -15, y: 1.55, z: 15.7, w: 1.9, h: 0.48, alpha: 0.6 }]
  },
  // 밤의 아파트 옥상. 둘레 건물은 맵 파일에 이미 있다
  rooftop: {
    style: 'urban', night: true,
    backdrop: { kind: 'city', dark: '#141a2c', dist: 150, scale: 1.2 },
    clouds: { cover: 0.28, stars: true, opacity: 0.8 },
    ground: { density: 6, stains: 1, cracks: 0.6, puddles: 0.8, litter: 0.4, manholes: 0 },
    fixtures: { density: 1.2, ac: 0.4, junction: 0.5, lamp: 0.1, camera: 0, meter: 0.2 }
  },
  glasshouse: { style: 'garden', backdrop: { kind: 'forest', dark: '#2c4030' }, clouds: { cover: 0.35 } },
  cqb: {
    style: 'industrial',
    backdrop: { kind: 'plant', dark: '#3a4046' },
    clouds: { cover: 0.85, opacity: 0.95 },
    outskirts: { sides: { n: 'trees', s: 'lot', e: 'trees', w: 'yard' }, gap: 4 }
  },
  sorthub: { style: 'industrial', night: true, backdrop: { kind: 'city', dark: '#10151f' }, clouds: { cover: 0.3, stars: true } },
  lot: {
    style: 'urban',
    backdrop: { kind: 'city', dark: '#4a4450' },
    outskirts: { sides: { n: 'city', s: 'city', e: 'city', w: 'city' }, gap: 5, tall: 3 },
    walls: { density: 9, leaks: 1.2, damp: 0.8, cracks: 0.8, posters: 0.5, tags: 0.5, peel: 0.5, holes: 0.1, moss: 0.3 },
    fixtures: { density: 0.4, ac: 0, junction: 0.6, lamp: 0, camera: 0, meter: 0.2 },
    // 숨은 브랜드 스텐실: 암거 굴 안쪽 벽. 굴에 들어가야만 보인다(docs/MAP_SECRETS.md)
    decals: [{ kind: 'warhop', face: '+z', x: -7, y: 0.74, z: -12.58, w: 1.5, h: 0.38, alpha: 0.85 }, { kind: 'litter', face: 'up', x: -7.2, y: 0, z: -11.95, w: 0.9, alpha: 0.9 }]
  },
  schoolyard: {
    style: 'urban',
    backdrop: { kind: 'city', dark: '#44506a' },
    clouds: { cover: 0.35 },
    outskirts: { sides: { n: 'trees', s: 'city', e: 'trees', w: 'city' }, gap: 5 },
    walls: { density: 6, leaks: 1, damp: 0.6, cracks: 0.4, posters: 0.1, tags: 0, peel: 0.3, holes: 0, moss: 0.3 }
  },
  karaoke: { style: 'indoor' },
  hanok: {
    style: 'garden',
    backdrop: { kind: 'forest', dark: '#33463a' },
    outskirts: { sides: { n: 'trees', s: 'trees', e: 'trees', w: 'trees' }, gap: 4, depth: 30 }
  },
  // 해 질 녘 사암 협곡. 벼랑이 사방을 막고 있어 먼 바위산만 넘겨다보인다
  longshot: {
    style: 'desert',
    backdrop: { kind: 'mesa', dark: '#6a3f2e', dist: 260, scale: 1.3 },
    clouds: { cover: 0.3 },
    skin: { sand: 'sandstone' },
    fixtures: { density: 0 },
    debris: { density: 0 },
    trim: { coping: false },
    theme: { ambient: 0.62 }
  },
  dojo: {
    style: 'garden',
    backdrop: { kind: 'forest', dark: '#3a2a4a', dist: 150 },
    clouds: { cover: 0.5 },
    outskirts: { sides: { n: 'trees', s: 'trees', e: 'trees', w: 'trees' }, gap: 5, depth: 34, treeColor: '#5a4a6a' }
  },
  nexus: { style: 'industrial', night: true, backdrop: { kind: 'city', dark: '#0e1424' }, clouds: { cover: 0.25, stars: true, opacity: 0.8 } },
  jetty: { style: 'harbor', backdrop: { kind: 'harbor', dark: '#2a3440', dist: 260 }, walls: { density: 6, leaks: 1.5, damp: 0.5, cracks: 0.2, posters: 0, tags: 0, peel: 0, holes: 0, moss: 0.2 } },
  tankfarm: { style: 'industrial', backdrop: { kind: 'plant', dark: '#4a4640', dist: 220 } },
  vlcc: { style: 'harbor', backdrop: { kind: 'harbor', dark: '#2c3e50', dist: 420, scale: 0.7 }, fixtures: { density: 0.4, ac: 0, junction: 1, lamp: 0.3, camera: 0, meter: 0 }, walls: { density: 6, leaks: 1.6, damp: 0.3, cracks: 0, posters: 0, tags: 0, peel: 0, holes: 0, moss: 0 } },
  // 구름 위 산꼭대기 중계 기지: 둘레는 먼 산줄기뿐이다
  relay: {
    style: 'industrial',
    backdrop: { kind: 'hills', dark: '#44566e', dist: 300, scale: 1.1 },
    clouds: { cover: 0.4, height: 320 },
    walls: { density: 8, leaks: 1.6, damp: 0.5, cracks: 0.6, posters: 0, tags: 0, peel: 0, holes: 0.1, moss: 0.1 },
    theme: { ambient: 0.5 },
    // 숨은 브랜드 스텐실: 위층 컨테이너 옆면. 컨테이너 지붕(비밀 스팟)에 오르면 눈앞에 있다(docs/MAP_SECRETS.md)
    decals: [{ kind: 'warhop', face: '+z', x: -34.5, y: 3.9, z: -13.56, w: 3.2, h: 0.8, alpha: 0.7 }],
    props: [{ type: 'cardboard', x: -36.6, y: 2.6, z: -12, rotY: 0.4, n: 2 }, { type: 'tire', x: -32.6, y: 2.6, z: -11.6 }]
  },
  railyard: {
    style: 'industrial',
    backdrop: { kind: 'plant', dark: '#3c4650', dist: 200 },
    clouds: { cover: 0.7 },
    outskirts: { sides: { n: 'yard', s: 'yard', e: 'trees', w: 'trees' }, gap: 5 }
  },
  observatory: { style: 'desert', backdrop: { kind: 'mesa', dark: '#70503a', dist: 240 }, clouds: { cover: 0.18 } },
  // 밤의 고속도로 휴게소(좀비 맵, 메뉴 배경). 둘레는 숲과 주차장
  restarea: {
    style: 'urban', night: true,
    backdrop: { kind: 'forest', dark: '#0d1420', dist: 150 },
    clouds: { cover: 0.3, stars: true, opacity: 0.75 },
    outskirts: { sides: { n: 'trees', s: 'trees', e: 'trees', w: 'trees' }, gap: 5, depth: 34, treeColor: '#22332a' },
    ground: { density: 5, stains: 1.3, cracks: 0.8, puddles: 0.5, litter: 0.6, manholes: 0.1, tires: 0.6 },
    walls: { density: 7, leaks: 1.2, damp: 0.6, cracks: 0.4, posters: 0.3, tags: 0.2, peel: 0.2, holes: 0.2, moss: 0.2 },
    theme: { ambient: 0.9, sunIntensity: 0.62 }
  },
  subway: { style: 'indoor', walls: { density: 7, leaks: 0.5, damp: 0.8, cracks: 0.5, posters: 0.8, tags: 0.3, peel: 0.2, holes: 0.1, moss: 0 } },
  harbortown: {
    style: 'harbor',
    backdrop: { kind: 'harbor', dark: '#2e3e4a', dist: 330, scale: 0.9 },
    ground: { density: 0.5, stains: 1, cracks: 0.8, puddles: 0.5, litter: 0.4, manholes: 0.3, tires: 0.3 },
    walls: { density: 1.6, leaks: 1.4, damp: 0.8, cracks: 0.4, posters: 0.3, tags: 0.2, peel: 0.4, holes: 0, moss: 0.3 },
    fixtures: { density: 0.3, ac: 0.6, junction: 0.4, lamp: 0.2, camera: 0.1, meter: 0.2 }
  }
});

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** 얕게 덮되, 객체 칸(ground·walls·backdrop…)은 한 겹 더 합친다. false는 그 칸을 끈다 */
function merge(...layers) {
  const out = {};
  for (const layer of layers) {
    if (!isObj(layer)) continue;
    for (const [k, v] of Object.entries(layer)) out[k] = isObj(v) && isObj(out[k]) ? { ...out[k], ...v } : v;
  }
  return out;
}

/**
 * 이 맵의 꾸밈 설정.
 * @param {object} data 맵 데이터
 * @returns {object|null} null이면 꾸미지 않는다
 */
export function dressFor(data) {
  if (!data || data.dress === false) return null;
  const mine = (data.id && Object.prototype.hasOwnProperty.call(DRESS, data.id) ? DRESS[data.id] : null) || {};
  const own = isObj(data.dress) ? data.dress : {};
  const style = STYLE[own.style || mine.style || BASE.style] || STYLE.urban;
  const cfg = merge(BASE, style, mine, own);
  // 소품과 데칼은 이어 붙인다(맵 파일에 적은 것 + 여기 적은 것)
  cfg.props = [...(mine.props || []), ...(own.props || [])];
  cfg.decals = [...(mine.decals || []), ...(own.decals || [])];
  return cfg;
}
