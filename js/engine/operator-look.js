/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모델의 색과 부품 표(순수 데이터). 팀 색 층(전투복·강조), 대원별 장비 색·체형·머리 모양·수염·살색, 대원마다 쓸 GLB 부품을 정한다.
 *          three.js에 의존하지 않아 node 테스트에서 아트 바이블(PRODUCT_PLAN.md 4.3·4.4) 값과 맞는지 바로 확인한다.
 */
/*
 * 부품 = [GLB 메시 이름, 재질 이름, 색 칸]. 메시 이름은 tools/models/operators/build-operators.mjs가 만든 operators.glb의 이름이다.
 * 색 칸은 colorOf(look, team, slot)가 실제 색으로 바꾼다. 팀 색 칸은 uniform(대원 전투복 색에 팀 전투복 색을 섞은 색)과 accent(밝은 팀 색) 두 개뿐이다.
 */
import { DEFAULT_AVATAR, avatarIdOf } from '../core/avatar-defs.js';

/** 팀 색 층(PRODUCT_PLAN.md 4.3). owner = 블루, charterer = 레드 */
export const TEAM_LOOK = Object.freeze({
  owner: Object.freeze({ uniform: '#2B3A55', accent: '#3F8CFF' }),
  charterer: Object.freeze({ uniform: '#5A2A2E', accent: '#FF4F5E' })
});

/**
 * 대원별 전투복 색(look.uniform)에 팀 전투복 색의 색조를 섞는 비율. 소유자 시안의 전투복 색(올리브·코요테·모래색 …)과 밝기를 살리면서
 * 같은 대원이라도 블루 팀은 푸른 기, 레드 팀은 붉은 기가 돌게 한다(tintHex: 팀 색을 전투복 밝기로 맞춘 뒤 섞어 밝기는 그대로다).
 * 팀을 가르는 주된 표시는 밝은 팀 색 표식(완장·띠, 보이는 면적 10~18%)이다
 */
export const UNIFORM_TEAM_MIX = 0.2;

/** 장비 색(대원마다 하나). 검정·코요테·올리브·모래·짙은 회색, 새 대원용 세이지·흑연·강철·흰색, 키가 다른 대원용 황갈색·청회색, 정찰병 조끼의 연한 카키 */
export const GEAR_COLORS = Object.freeze({
  black: '#1F2125',
  coyote: '#7B6449',
  olive: '#4C5338',
  sand: '#A48D62',
  darkGray: '#3B4045',
  sage: '#5F6B52',
  graphite: '#2A2E36',
  steel: '#6C7480',
  white: '#C8CDD2',
  tan: '#8C7B5E',
  slate: '#46505A',
  khaki: '#A8A28A'
});

/** 팀·대원과 상관없는 색 */
export const FIXED_COLORS = Object.freeze({
  skin: '#C99272', brow: '#3A2A20', eye: '#16130F', visor: '#1B2A36', boot: '#24221F', glove: '#2A2B2D',
  sclera: '#D8D2C8', hair: '#2A211C'   // 흰자, 짧게 깎은 머리(머리카락 색이 없는 대원)
});

/** 머리카락 색(직접 만든 머리 모양·수염, engine/operator-hair.js). 실제 사람 머리 색 범위 안에서 고른다(물들인 색은 백금색 하나) */
export const HAIR_COLORS = Object.freeze({
  black: '#26201D', brown: '#4A3021', auburn: '#7A3B22', platinum: '#D9D4C8', ash: '#6E655C',
  jet: '#1C1816', darkBrown: '#2E2019', lightBrown: '#6E4D33', ginger: '#8A4524', dirtyBlond: '#97784F'
});

/** '#RRGGBB' 두 색 섞기(k = 0이면 a). 이 파일은 three.js 없이 쓰므로 직접 계산한다 */
function mixHex(a, b, k) {
  const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round(((A >> s) & 255) * (1 - k) + ((B >> s) & 255) * k) << s;
  return '#' + out.toString(16).padStart(6, '0').toUpperCase();
}

/** '#RRGGBB'의 밝기(sRGB 값의 가중 합, 0~255) */
function lumOf(hex) {
  const v = parseInt(hex.slice(1), 16);
  return 0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255);
}

/** base에 tint의 색조만 k만큼 섞는다. tint를 base 밝기로 맞춘 뒤(넘치는 칸은 255) 섞어서 어두운 팀 색이 밝은 전투복을 어둡게 만들지 않는다 */
export function tintHex(base, tint, k) {
  const s = lumOf(base) / Math.max(1, lumOf(tint)), T = parseInt(tint.slice(1), 16);
  const scaled = '#' + [16, 8, 0].map((sh) => Math.min(255, Math.round(((T >> sh) & 255) * s)).toString(16).padStart(2, '0')).join('');
  return mixHex(base, scaled, k);
}

/** 눈썹 색: 모양 표의 brow, 없으면 머리카락 색을 조금 어둡게, 머리카락 색도 없으면 기본 */
export function browColorOf(look) {
  if (look.brow) return look.brow;
  const h = HAIR_COLORS[look.hairColor];
  return h ? mixHex(h, '#1A1412', 0.3) : FIXED_COLORS.brow;
}

/**
 * 몸 부품 묶음(실제 비율 사람 몸, MakeHuman CC0). 'f' = 여성 몸(체형 'f'인 대원), 'm' = 남성 몸(나머지).
 * 전투복(셔츠·바지 한 벌)·신발·손. 손은 glove 칸이라 장갑 색이 없으면 기본 장갑 색이고, 맨손 대원(bareHands)은 살색이다
 */
export const BODY_PARTS = Object.freeze({
  m: Object.freeze([['Male_Body', 'Male_Uniform', 'uniform'], ['Male_Body', 'Male_Boot', 'boot'], ['Male_Body', 'Male_Hand', 'glove']]),
  f: Object.freeze([['Female_Body', 'Female_Uniform', 'uniform'], ['Female_Body', 'Female_Boot', 'boot'], ['Female_Body', 'Female_Hand', 'glove']])
});

/** 얼굴을 드러낸 머리: 살·짧게 깎은 머리·눈썹·눈동자·흰자 */
const face = (who) => Object.freeze([
  [who + '_Head', who + '_Skin', 'skin'], [who + '_Head', who + '_Scalp', 'hair'], [who + '_Head', who + '_Brow', 'brow'],
  [who + '_Head', who + '_Eye', 'eye'], [who + '_Head', who + '_Sclera', 'sclera']
]);

/** 머리 부품 묶음. 남녀 머리는 같은 자리·거의 같은 크기라(여성이 조금 작다) 모자·머리 장비 하나가 둘 다 맞는다 */
export const HEAD_PARTS = Object.freeze({
  // 예전 헬멧·복면 머리(swat)는 헬멧 없이 얼굴을 드러낸 남성 머리로 바뀌었다
  swat: face('Male'),
  bare: face('Male'),
  // 복면: 머리 전체를 장비 색으로 칠하고 눈 둘레만 살색으로 둔다(눈썹은 복면 안이라 뺀다)
  balaclava: Object.freeze([
    ['Male_Head', 'Male_Skin', 'balaclava'], ['Male_Head', 'Male_Scalp', 'balaclava'], ['Male_Head', 'Male_Eye', 'eye'], ['Male_Head', 'Male_Sclera', 'sclera']
  ]),
  bareF: face('Female'),
  // 머리 없음: 기계 머리처럼 장비가 머리를 통째로 대신한다
  none: Object.freeze([])
});

/** 모자 부품 묶음(같은 팩의 다른 인물에서 가져와 새 머리 크기에 맞춘 것). 남녀 머리 둘 다에 맞는다 */
export const HAT_PARTS = Object.freeze({
  hardhat: Object.freeze([['Hardhat', 'Hardhat_Worker_Yellow', 'hat']]),
  brim: Object.freeze([['Brim_Hat', 'Brim_Hat_Beige', 'hat'], ['Brim_Hat', 'Brim_Hat_Red', 'accent']])
});

/**
 * 대원 17명(PRODUCT_PLAN.md 4.4). 모두 맨얼굴이다: head는 맨머리('bare' 남성 · 'bareF' 여성 얼굴), hat은 없다(null).
 * 헬멧·모자·후드·복면·가면·얼굴 가리개를 씌우지 않는다(2026-12-04 소유자 결정). 대원은 머리 모양·머리카락 색·수염·살색과 몸 장비로 가른다.
 * gear = 장비 색, kit = engine/operator-gear.js·operator-kits.js의 직접 만든 장비 묶음 이름.
 * build = 체형(engine/operator-build.js, 없으면 원본), hair = 머리 모양·hairColor = 머리카락 색·beard = 수염(engine/operator-hair.js), brow = 눈썹 색(없으면 머리카락 색에서),
 * skin = 살색(없으면 기본), glove = 장갑(손) 색, bareHands = 맨손(장갑 대신 살색), boot = 신발 색(없으면 기본 검정),
 * uniform = 대원별 전투복 색(소유자 시안에서 딴 색). 그리는 색은 팀 전투복 색의 색조를 UNIFORM_TEAM_MIX만큼 섞은 색이다(colorOf·tintHex). 없으면 팀 전투복 색 그대로.
 * suit = 전투복 표면('metal' 칠한 장갑 · 'sleek' 무늬 없는 옷 · 없으면 얼룩 무늬 천).
 * height = 보이는 키 배율(없으면 1). 그려지는 몸 전체(장비, 든 무기 포함)를 발바닥 기준으로 똑같이 키우거나 줄인다(operator-model.js OperatorBody.setLook).
 *   보이는 모습만 바뀐다. 판정은 모두 같은 히트박스(core/consts.js HITBOX)라 키 작은 대원을 사도 맞는 넓이는 그대로다.
 *   그래서 배율은 보이는 머리 중심이 히트박스 머리 구 안에 남는 0.93~1.05 사이로 둔다(tests/operators.test.mjs).
 * 앞의 14명은 소유자 시안(앞뒤 전신 그림)의 장비 윤곽·머리 모양·수염·전투복과 장비 색을 따른다. 벡터·백호·타이탄은 시안이 오기 전 설계 그대로다.
 */
export const OPERATOR_LOOK = Object.freeze({
  av_trooper: Object.freeze({ head: 'bare', hat: null, gear: 'black', kit: 'trooper', hair: 'highTight', hairColor: 'black', skin: '#D6AD92', uniform: '#232838' }),
  av_scout: Object.freeze({ head: 'bare', hat: null, gear: 'khaki', kit: 'scout', hair: 'sidePart', hairColor: 'darkBrown', skin: '#DDB59A', uniform: '#626350', glove: '#56553F', boot: '#4A3A2A' }),
  av_sapper: Object.freeze({ head: 'bare', hat: null, gear: 'coyote', kit: 'sapper', hair: 'buzz', hairColor: 'black', beard: 'short', skin: '#D2A78C', uniform: '#6A5338', bareHands: true, boot: '#4A3A2C' }),
  av_signal: Object.freeze({ head: 'bare', hat: null, gear: 'olive', kit: 'signal', hair: 'sidePart', hairColor: 'black', skin: '#D2A98E', uniform: '#5A5843', glove: '#4F4D3B' }),
  av_ranger: Object.freeze({ head: 'bare', hat: null, gear: 'sand', kit: 'ranger', hair: 'textured', hairColor: 'black', beard: 'short', skin: '#A87656', uniform: '#978873', glove: '#9C8466', boot: '#8C7A5E' }),
  av_night: Object.freeze({ head: 'bare', hat: null, gear: 'black', kit: 'night', hair: 'slickBack', hairColor: 'jet', skin: '#D9B29A', uniform: '#202221' }),
  av_heavy: Object.freeze({ head: 'bare', hat: null, gear: 'darkGray', kit: 'heavy', hair: 'shaved', hairColor: 'black', beard: 'short', skin: '#B7896C', uniform: '#38393A' }),
  av_medic: Object.freeze({ head: 'bareF', hat: null, gear: 'sage', kit: 'medic', build: 'f', hair: 'lowBun', hairColor: 'brown', skin: '#E0B9A0', uniform: '#6E7766', glove: '#5E6A55' }),
  av_marksman: Object.freeze({ head: 'bareF', hat: null, gear: 'olive', kit: 'marksman', build: 'f', hair: 'ponytail', hairColor: 'auburn', skin: '#DDB298', uniform: '#4F4D35', glove: '#4A4934', boot: '#5A4430' }),
  av_pilot: Object.freeze({ head: 'bareF', hat: null, gear: 'coyote', kit: 'pilot', build: 'f', hair: 'highBun', hairColor: 'black', skin: '#DDB79E', uniform: '#6E5C42', bareHands: true, boot: '#5A4634' }),
  av_specter: Object.freeze({ head: 'bare', hat: null, gear: 'graphite', kit: 'specter', suit: 'sleek', hair: 'undercut', hairColor: 'jet', skin: '#DCB49C', uniform: '#404547' }),
  av_mech: Object.freeze({ head: 'bare', hat: null, gear: 'steel', kit: 'mech', hair: 'buzz', hairColor: 'black', beard: 'stubble', skin: '#C99E82', uniform: '#5F6669', glove: '#3A3F47' }),
  av_nova: Object.freeze({ head: 'bareF', hat: null, gear: 'white', kit: 'nova', build: 'f', suit: 'sleek', hair: 'bob', hairColor: 'platinum', brow: '#6A5E52', skin: '#E3C1AA', uniform: '#C3C7CC', glove: '#E4E7EA', boot: '#D5DAE0' }),
  av_gust: Object.freeze({ head: 'bareF', hat: null, gear: 'tan', kit: 'gust', build: 'f', hair: 'pixie', hairColor: 'ash', skin: '#D0A68A', uniform: '#937F68', glove: '#8E7A5E', boot: '#9A8A70', height: 0.93 }),
  av_vector: Object.freeze({ head: 'bare', hat: null, gear: 'slate', kit: 'vector', hair: 'crop', hairColor: 'black', skin: '#B98364', glove: '#1E2226', height: 1 }),
  av_baekho: Object.freeze({ head: 'bare', hat: null, gear: 'white', kit: 'baekho', hair: 'striped', hairColor: 'platinum', brow: '#2A211C', skin: '#D9A882', glove: '#22242A' }),
  av_titan: Object.freeze({ head: 'bare', hat: null, gear: 'olive', kit: 'titan', hair: 'topKnot', hairColor: 'black', beard: 'full', skin: '#8D5A3E', height: 1.05 })
});

export const OPERATOR_IDS = Object.freeze(Object.keys(OPERATOR_LOOK));

/** 대원 id → 모양(모르는 id는 기본 대원) */
export function lookOf(id) { return OPERATOR_LOOK[avatarIdOf(id)] || OPERATOR_LOOK[DEFAULT_AVATAR]; }

/** 대원 id → 보이는 키 배율(모르는 id는 기본 대원 = 1). 판정 히트박스와 1인칭 눈높이는 바꾸지 않는다 */
export function heightOf(id) { return lookOf(id).height || 1; }

/** 팀 id → 팀 색 층(모르는 팀은 블루) */
export function teamLookOf(team) { return TEAM_LOOK[team] || TEAM_LOOK.owner; }

/** 대원이 입는 GLB 몸: 체형 'f'는 여성 몸, 나머지는 남성 몸 */
export function bodyOf(look) { return look.build === 'f' ? 'f' : 'm'; }

/**
 * GLB 몸·머리에 줄 체형 보정(engine/operator-build.js) 이름. 여성 몸은 이미 여성 체형이라 보정하지 않는다(두 번 좁아지지 않게).
 * 장비·머리 모양(operator-gear.js·operator-kits.js·operator-hair.js)은 예전 남성 몸에 맞춰 만든 것이라 그대로 look.build로 보정한다
 */
export function meshBuildOf(look) { return bodyOf(look) === 'f' ? null : look.build || null; }

/** 대원 모양이 쓰는 GLB 부품 목록 */
export function partsOf(look) {
  return [...BODY_PARTS[bodyOf(look)], ...HEAD_PARTS[look.head], ...(look.hat ? HAT_PARTS[look.hat] : [])];
}

/**
 * 색 칸 → '#RRGGBB'. balaclava는 장비 색(검정)이고 눈 둘레는 그리는 쪽이 skin으로 칠한다. brow(맨머리 눈썹)는 머리카락 색을 따른다.
 * uniform은 대원별 전투복 색에 팀 전투복 색의 색조를 섞은 색, glove는 맨손 대원이면 살색이다
 */
export function colorOf(look, team, slot) {
  const T = teamLookOf(team);
  switch (slot) {
    case 'uniform': return look.uniform ? tintHex(look.uniform, T.uniform, UNIFORM_TEAM_MIX) : T.uniform;
    case 'accent': return T.accent;
    case 'gear': case 'balaclava': return GEAR_COLORS[look.gear];
    case 'hat': return look.hatColor || GEAR_COLORS[look.gear];
    case 'mask': return look.mask || GEAR_COLORS[look.gear];
    case 'helmet': return look.helmet || GEAR_COLORS[look.gear];
    case 'skin': return look.skin || FIXED_COLORS.skin;
    case 'brow': return browColorOf(look);
    case 'glove': return look.bareHands ? look.skin || FIXED_COLORS.skin : look.glove || FIXED_COLORS.glove;
    case 'boot': return look.boot || FIXED_COLORS.boot;
    // 두피(머리카락이 나는 살): 살색. 두피 칸은 귀 뒤·목덜미로 머리 모양 선보다 낮게 내려와, 칠하면 머리카락 아래로 얼룩이 비친다.
    // 머리카락과 바짝 민 옆머리의 색은 머리 모양 껍질(engine/operator-hair.js)이 낸다
    case 'hair': return look.skin || FIXED_COLORS.skin;
    default: return FIXED_COLORS[slot] || GEAR_COLORS[look.gear];
  }
}
