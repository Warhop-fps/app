/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모델의 색과 부품 표(순수 데이터). 팀 색 층(전투복·강조), 대원별 장비 색·체형·머리 모양, 대원마다 쓸 GLB 부품을 정한다.
 *          three.js에 의존하지 않아 node 테스트에서 아트 바이블(PRODUCT_PLAN.md 4.3·4.4) 값과 맞는지 바로 확인한다.
 */
/*
 * 부품 = [GLB 메시 이름, 재질 이름, 색 칸]. 메시 이름은 tools/models/operators/build-operators.mjs가 만든 operators.glb의 이름이다.
 * 색 칸은 colorOf(look, team, slot)가 실제 색으로 바꾼다. 팀 색 칸은 uniform(어두운 팀 색)과 accent(밝은 팀 색) 두 개뿐이다.
 */
import { DEFAULT_AVATAR, avatarIdOf } from '../core/avatar-defs.js';

/** 팀 색 층(PRODUCT_PLAN.md 4.3). owner = 블루, charterer = 레드 */
export const TEAM_LOOK = Object.freeze({
  owner: Object.freeze({ uniform: '#2B3A55', accent: '#3F8CFF' }),
  charterer: Object.freeze({ uniform: '#5A2A2E', accent: '#FF4F5E' })
});

/** 장비 색(대원마다 하나). 검정·코요테·올리브·모래·짙은 회색, 새 대원용 세이지·흑연·강철·흰색, 키가 다른 대원용 황갈색·청회색 */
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
  slate: '#46505A'
});

/** 팀·대원과 상관없는 색 */
export const FIXED_COLORS = Object.freeze({
  skin: '#C99272', brow: '#3A2A20', eye: '#16130F', visor: '#1B2A36', boot: '#24221F', glove: '#2A2B2D',
  sclera: '#D8D2C8', hair: '#2A211C'   // 흰자, 짧게 깎은 머리(머리카락 색이 없는 대원)
});

/** 머리카락 색(직접 만든 머리 모양, engine/operator-hair.js) */
export const HAIR_COLORS = Object.freeze({
  black: '#1B1716', brown: '#4A3021', auburn: '#7A3B22', platinum: '#D9D4C8', ash: '#6E655C'
});

/**
 * 몸 부품 묶음(실제 비율 사람 몸, MakeHuman CC0). 'f' = 여성 몸(체형 'f'인 대원), 'm' = 남성 몸(나머지).
 * 전투복(셔츠·바지 한 벌)·신발·손. 손은 glove 칸이라 장갑 색이 없으면 기본 장갑 색이다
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
 * 대원 17명(PRODUCT_PLAN.md 4.4). head·hat = GLB 부품, gear = 장비 색, kit = engine/operator-gear.js·operator-kits.js의 직접 만든 장비 묶음 이름.
 * hat·mask·helmet 색은 장비 색과 다를 때만 적는다.
 * build = 체형(engine/operator-build.js, 없으면 원본), hair = 머리 모양·hairColor = 머리카락 색(engine/operator-hair.js), skin = 살색(없으면 기본),
 * glove = 장갑(손) 색, suit = 전투복 표면('metal' 칠한 장갑 · 'sleek' 무늬 없는 옷 · 없으면 얼룩 무늬 천).
 * height = 보이는 키 배율(없으면 1). 그려지는 몸 전체(장비, 든 무기 포함)를 발바닥 기준으로 똑같이 키우거나 줄인다(operator-model.js OperatorBody.setLook).
 *   보이는 모습만 바뀐다. 판정은 모두 같은 히트박스(core/consts.js HITBOX)라 키 작은 대원을 사도 맞는 넓이는 그대로다.
 *   그래서 배율은 보이는 머리 중심이 히트박스 머리 구 안에 남는 0.93~1.05 사이로 둔다(tests/operators.test.mjs).
 */
export const OPERATOR_LOOK = Object.freeze({
  av_trooper: Object.freeze({ head: 'swat', hat: null, gear: 'black', kit: 'trooper', mask: '#26292E', helmet: '#2C3036' }),
  av_scout: Object.freeze({ head: 'bare', hat: null, gear: 'olive', kit: 'scout' }),
  av_sapper: Object.freeze({ head: 'bare', hat: 'hardhat', gear: 'coyote', kit: 'sapper', hatColor: '#B9A27C' }),
  av_signal: Object.freeze({ head: 'bare', hat: null, gear: 'olive', kit: 'signal' }),
  av_ranger: Object.freeze({ head: 'bare', hat: 'brim', gear: 'sand', kit: 'ranger', hatColor: '#B49C6E' }),
  av_night: Object.freeze({ head: 'balaclava', hat: null, gear: 'black', kit: 'night' }),
  av_heavy: Object.freeze({ head: 'bare', hat: null, gear: 'darkGray', kit: 'heavy' }),
  av_medic: Object.freeze({ head: 'bareF', hat: null, gear: 'sage', kit: 'medic', build: 'f', hair: 'lowTail', hairColor: 'brown', skin: '#D6A283' }),
  av_marksman: Object.freeze({ head: 'bareF', hat: null, gear: 'olive', kit: 'marksman', build: 'f', hair: 'capTail', hairColor: 'auburn', skin: '#CF9A7B' }),
  av_pilot: Object.freeze({ head: 'bareF', hat: null, gear: 'coyote', kit: 'pilot', build: 'f', hair: 'tucked', hairColor: 'black', skin: '#C48E6C' }),
  av_specter: Object.freeze({ head: 'balaclava', hat: null, gear: 'graphite', kit: 'specter', suit: 'sleek' }),
  av_mech: Object.freeze({ head: 'none', hat: null, gear: 'steel', kit: 'mech', build: 'mech', suit: 'metal', glove: '#3A3F47' }),
  av_nova: Object.freeze({ head: 'bareF', hat: null, gear: 'white', kit: 'nova', build: 'f', suit: 'sleek', hair: 'bob', hairColor: 'platinum', skin: '#DDAE92', glove: '#E4E7EA' }),
  av_gust: Object.freeze({ head: 'bareF', hat: null, gear: 'tan', kit: 'gust', build: 'f', hair: 'swept', hairColor: 'ash', skin: '#D8A88A', height: 0.93 }),
  av_vector: Object.freeze({ head: 'bare', hat: null, gear: 'slate', kit: 'vector', hair: 'crop', hairColor: 'black', skin: '#B98364', glove: '#1E2226', height: 1 }),
  av_baekho: Object.freeze({ head: 'balaclava', hat: null, gear: 'white', kit: 'baekho', glove: '#22242A' }),
  av_titan: Object.freeze({ head: 'balaclava', hat: null, gear: 'olive', kit: 'titan', height: 1.05 })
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

/** 색 칸 → '#RRGGBB'. balaclava는 장비 색(검정)이고 눈 둘레는 그리는 쪽이 skin으로 칠한다 */
export function colorOf(look, team, slot) {
  const T = teamLookOf(team);
  switch (slot) {
    case 'uniform': return T.uniform;
    case 'accent': return T.accent;
    case 'gear': case 'balaclava': return GEAR_COLORS[look.gear];
    case 'hat': return look.hatColor || GEAR_COLORS[look.gear];
    case 'mask': return look.mask || GEAR_COLORS[look.gear];
    case 'helmet': return look.helmet || GEAR_COLORS[look.gear];
    case 'skin': return look.skin || FIXED_COLORS.skin;
    case 'glove': return look.glove || FIXED_COLORS.glove;
    case 'hair': return HAIR_COLORS[look.hairColor] || FIXED_COLORS.hair;
    default: return FIXED_COLORS[slot] || GEAR_COLORS[look.gear];
  }
}
