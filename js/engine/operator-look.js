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
 * 몸 부품 묶음(실제 사람 몸, MakeHuman CC0 자산, UV와 무늬가 있다). 'f' = 여성 몸(체형 'f'인 대원), 'm' = 남성 몸(나머지).
 * 윗옷(야전 상의·셔츠)과 건빵 바지는 둘 다 전투복(uniform) 칸이고, 군화는 boot 칸이다. 손은 장갑(glove) 아니면 맨손(hand, 살) 하나를 고른다(handPartOf)
 */
export const BODY_PARTS = Object.freeze({
  m: Object.freeze([['Male_Body', 'Male_Top', 'uniform'], ['Male_Body', 'Male_Pants', 'uniform'], ['Male_Body', 'Male_Boot', 'boot']]),
  f: Object.freeze([['Female_Body', 'Female_Top', 'uniform'], ['Female_Body', 'Female_Pants', 'uniform'], ['Female_Body', 'Female_Boot', 'boot']])
});

/** 장갑 낀 손 또는 맨손(look.bareHands) */
export function handPartOf(look) {
  const who = bodyOf(look) === 'f' ? 'Female' : 'Male';
  return look.bareHands ? [who + '_Body', who + '_Hand', 'hand'] : [who + '_Body', who + '_Glove', 'glove'];
}

/**
 * 얼굴(tools/models/operators/build_humans.py FACES). 모두 같은 자리·크기의 머리라 머리카락·머리 장비 하나가 다 맞는다.
 * M1 각진 얼굴, M2 갸름한 얼굴, M3 굵은 30대 얼굴, MI 무대 차림(잘생긴 젊은 남성), F1 부드러운 얼굴, F2 광대가 선 얼굴, F3 둥근 얼굴, FI 무대 차림(아름다운 젊은 여성).
 * 실제 인물을 본뜨지 않은 조절값 조합이다
 */
export const FACES = Object.freeze({ m: Object.freeze(['M1', 'M2', 'M3', 'MI']), f: Object.freeze(['F1', 'F2', 'F3', 'FI']) });

/** 얼굴 부품: 살(머리·목, 짧은 머리 자국을 칠한 무늬)·눈·눈썹·속눈썹 */
export function facePartsOf(face) {
  return [[face + '_Head', face + '_Skin', 'skin'], [face + '_Head', face + '_Eye', 'eye'], [face + '_Head', face + '_Brow', 'brow'], [face + '_Head', face + '_Lash', 'lash']];
}

/** 머리카락 메시(MakeHuman CC0, 몸마다 그 몸 머리에 맞췄다). hairMesh가 null이면 바짝 민 머리(살 무늬의 짧은 머리 자국만) */
export const HAIR_MESHES = Object.freeze({ m: Object.freeze(['short01', 'short02', 'short04']), f: Object.freeze(['ponytail01', 'bob02', 'long01', 'short03']) });

/** 예전 머리 부품 이름(모양 표의 head). 얼굴을 드러낸 남녀 맨머리뿐이다. 실제 부품은 face가 정한다 */
export const HEAD_PARTS = Object.freeze({ bare: 'm', bareF: 'f' });

/**
 * 대원 17명 + 무대 차림 2명(PRODUCT_PLAN.md 4.4). 모두 맨얼굴이다: head는 맨머리('bare' 남성 · 'bareF' 여성), hat은 없다(null).
 * 헬멧·모자·후드·복면·가면·얼굴 가리개를 씌우지 않는다(2026-12-04 소유자 결정). 대원은 얼굴·머리카락·살색·수염과 몸 장비로 가른다.
 * face = 얼굴(FACES), hairMesh = 머리카락 메시(HAIR_MESHES, null = 바짝 민 머리), hairColor = 머리카락 색, beard = 수염(있으면 얼굴 살에 수염 자국 판을 쓴다).
 * hair = 코드로 쌓는 머리 모양 이름(실사 몸은 hairMesh를 쓴다. 좀비 모드는 모든 대원이 옛 기본 캐릭터라 쓰지 않는다, engine/operator-voxel-boxes.js).
 * gear = 장비 색, kit = engine/operator-gear.js·operator-kits.js의 직접 만든 장비 묶음 이름.
 * build = 체형('f' = 여성 몸), brow = 눈썹 색(없으면 머리카락 색에서),
 * skin = 살색(없으면 기본), glove = 장갑 색, bareHands = 맨손, boot = 군화 색(없으면 기본 검정),
 * uniform = 대원별 전투복 색(소유자 시안에서 딴 색). 그리는 색은 팀 전투복 색의 색조를 UNIFORM_TEAM_MIX만큼 섞은 색이다(colorOf·tintHex). 없으면 팀 전투복 색 그대로.
 *   옷 무늬(주름·솔기·주머니)는 이 색에 곱한다.
 * suit = 직접 만든 전투복 조각의 표면('metal' 칠한 장갑 · 'sleek' 무늬 없는 옷 · 없으면 얼룩 무늬 천).
 * height = 보이는 키 배율(없으면 1). 그려지는 몸 전체(장비, 든 무기 포함)를 발바닥 기준으로 똑같이 키우거나 줄인다(operator-model.js OperatorBody.setLook).
 *   보이는 모습만 바뀐다. 판정은 모두 같은 히트박스(core/consts.js HITBOX)라 키 작은 대원을 사도 맞는 넓이는 그대로다.
 *   그래서 배율은 보이는 머리 중심이 히트박스 머리 구 안에 남는 0.93~1.05 사이로 둔다(tests/operators.test.mjs).
 * 앞의 14명은 소유자 시안(앞뒤 전신 그림)의 얼굴 인상·머리 모양·수염·전투복과 장비 색을 따른다.
 */
export const OPERATOR_LOOK = Object.freeze({
  av_trooper: Object.freeze({ head: 'bare', hat: null, face: 'M1', hairMesh: 'short04', gear: 'black', kit: 'trooper', hair: 'highTight', hairColor: 'black', skin: '#D6AD92', uniform: '#232838' }),
  av_scout: Object.freeze({ head: 'bare', hat: null, face: 'M2', hairMesh: 'short02', gear: 'khaki', kit: 'scout', hair: 'sidePart', hairColor: 'darkBrown', skin: '#DDB59A', uniform: '#626350', glove: '#56553F', boot: '#4A3A2A' }),
  av_sapper: Object.freeze({ head: 'bare', hat: null, face: 'M3', hairMesh: null, gear: 'coyote', kit: 'sapper', hair: 'buzz', hairColor: 'black', beard: 'short', skin: '#D2A78C', uniform: '#6A5338', bareHands: true, boot: '#4A3A2C' }),
  av_signal: Object.freeze({ head: 'bare', hat: null, face: 'M1', hairMesh: 'short04', gear: 'olive', kit: 'signal', hair: 'sidePart', hairColor: 'black', skin: '#D2A98E', uniform: '#5A5843', glove: '#4F4D3B' }),
  av_ranger: Object.freeze({ head: 'bare', hat: null, face: 'M3', hairMesh: 'short02', gear: 'sand', kit: 'ranger', hair: 'textured', hairColor: 'black', beard: 'short', skin: '#A87656', uniform: '#978873', glove: '#9C8466', boot: '#8C7A5E' }),
  av_night: Object.freeze({ head: 'bare', hat: null, face: 'M2', hairMesh: 'short04', gear: 'black', kit: 'night', hair: 'slickBack', hairColor: 'jet', skin: '#D9B29A', uniform: '#202221' }),
  av_heavy: Object.freeze({ head: 'bare', hat: null, face: 'M1', hairMesh: null, gear: 'darkGray', kit: 'heavy', hair: 'shaved', hairColor: 'black', beard: 'short', skin: '#CFA488', uniform: '#38393A' }),
  av_medic: Object.freeze({ head: 'bareF', hat: null, face: 'F1', hairMesh: 'ponytail01', gear: 'sage', kit: 'medic', build: 'f', hair: 'lowBun', hairColor: 'brown', skin: '#E0B9A0', uniform: '#6E7766', glove: '#5E6A55' }),
  av_marksman: Object.freeze({ head: 'bareF', hat: null, face: 'F2', hairMesh: 'ponytail01', gear: 'olive', kit: 'marksman', build: 'f', hair: 'ponytail', hairColor: 'auburn', skin: '#DDB298', uniform: '#4F4D35', glove: '#4A4934', boot: '#5A4430' }),
  av_pilot: Object.freeze({ head: 'bareF', hat: null, face: 'F3', hairMesh: 'ponytail01', gear: 'coyote', kit: 'pilot', build: 'f', hair: 'highBun', hairColor: 'black', skin: '#DDB79E', uniform: '#6E5C42', bareHands: true, boot: '#5A4634' }),
  av_specter: Object.freeze({ head: 'bare', hat: null, face: 'M3', hairMesh: 'short04', gear: 'graphite', kit: 'specter', suit: 'sleek', hair: 'undercut', hairColor: 'jet', skin: '#DCB49C', uniform: '#404547' }),
  av_mech: Object.freeze({ head: 'bare', hat: null, face: 'M2', hairMesh: null, gear: 'steel', kit: 'mech', hair: 'buzz', hairColor: 'black', beard: 'stubble', skin: '#C99E82', uniform: '#5F6669', glove: '#3A3F47' }),
  av_nova: Object.freeze({ head: 'bareF', hat: null, face: 'F3', hairMesh: 'bob02', gear: 'white', kit: 'nova', build: 'f', suit: 'sleek', hair: 'bob', hairColor: 'platinum', brow: '#6A5E52', skin: '#E3C1AA', uniform: '#C3C7CC', glove: '#E4E7EA', boot: '#D5DAE0' }),
  av_gust: Object.freeze({ head: 'bareF', hat: null, face: 'F2', hairMesh: 'short03', gear: 'tan', kit: 'gust', build: 'f', hair: 'pixie', hairColor: 'ash', skin: '#D0A68A', uniform: '#937F68', glove: '#8E7A5E', boot: '#9A8A70', height: 0.93 }),
  av_vector: Object.freeze({ head: 'bare', hat: null, face: 'M1', hairMesh: 'short02', gear: 'slate', kit: 'vector', hair: 'crop', hairColor: 'black', skin: '#B98364', glove: '#1E2226', height: 1 }),
  av_baekho: Object.freeze({ head: 'bare', hat: null, face: 'M2', hairMesh: 'short02', gear: 'white', kit: 'baekho', hair: 'striped', hairColor: 'platinum', brow: '#2A211C', skin: '#D9A882', glove: '#22242A' }),
  av_titan: Object.freeze({ head: 'bare', hat: null, face: 'M1', hairMesh: 'short04', gear: 'olive', kit: 'titan', hair: 'topKnot', hairColor: 'black', beard: 'full', skin: '#8D5A3E', height: 1.05 }),
  // 무대 차림(코인 전용): 결이 가지런한 앞머리를 내린 젊은 남성, 윤기 나는 긴 머리의 젊은 여성. 몸에 맞는 무대풍 전투복, 얇은 판 조끼, 작은 이어피스
  av_idol_m: Object.freeze({ head: 'bare', hat: null, face: 'MI', hairMesh: 'short02', gear: 'graphite', kit: 'idol', hair: 'crop', hairColor: 'jet', brow: '#1E1714', skin: '#E2BBA2', uniform: '#2E3440', glove: '#1C1E22', boot: '#1C1E22' }),
  av_idol_f: Object.freeze({ head: 'bareF', hat: null, face: 'FI', hairMesh: 'long01', gear: 'graphite', kit: 'idol', build: 'f', hair: 'braid', hairColor: 'jet', brow: '#1E1714', skin: '#E6C3AC', uniform: '#1E2024', glove: '#1C1E22', boot: '#1C1E22' })
});

export const OPERATOR_IDS = Object.freeze(Object.keys(OPERATOR_LOOK));

/**
 * 통째 몸 모형을 쓰는 대원: 대원 id → assets/models/operators/ 아래 GLB 경로(같은 62관절 뼈대에 붙인 실사 몸 한 벌,
 * tools/models/operators/meshy_to_operator.py가 만든다). 이 대원은 MakeHuman 몸·덧칠·직접 만든 장비 대신 그 모형을 그린다.
 * 모형을 받는 동안이나 받지 못하면 예전 몸(부품 + 덧칠)으로 그린다(engine/operator-model.js)
 */
export const WHOLE_BODY = Object.freeze(Object.fromEntries(OPERATOR_IDS.map((id) => [id, `meshy/${id}.glb`])));

/** 대원 id → 통째 몸 모형 경로(없으면 null) */
export function wholeBodyOf(id) { return WHOLE_BODY[lookKeyOf(id)] || null; }

/** 대원 id → 모양(모르는 id는 기본 대원) */
export function lookOf(id) { return OPERATOR_LOOK[id] || OPERATOR_LOOK[avatarIdOf(id)] || OPERATOR_LOOK[DEFAULT_AVATAR]; }

/** 대원 id → 모양 표의 열쇠(모양이 같은 대원끼리 같은 지오메트리를 쓴다) */
export function lookKeyOf(id) {
  const look = lookOf(id);
  return OPERATOR_IDS.find((k) => OPERATOR_LOOK[k] === look);
}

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

/** 대원 모양이 쓰는 GLB 부품 목록: 몸(옷·군화) + 손 + 얼굴 + 머리카락 메시 */
export function partsOf(look) {
  const g = bodyOf(look), who = g === 'f' ? 'Female' : 'Male';
  const face = look.face || FACES[g][0];
  const hair = look.hairMesh ? [[who + '_Hair', who + '_Hair_' + look.hairMesh, 'hairmesh']] : [];
  return [...BODY_PARTS[g], handPartOf(look), ...facePartsOf(face), ...hair];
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
    case 'skin': case 'hand': return look.skin || FIXED_COLORS.skin;
    case 'hairmesh': return HAIR_COLORS[look.hairColor] || FIXED_COLORS.hair;
    case 'lash': return '#17110E';
    case 'eye': return '#FFFFFF';   // 눈은 무늬 색을 그대로 쓴다(무늬가 오기 전에는 흰자 색)
    case 'brow': return browColorOf(look);
    case 'glove': return look.bareHands ? look.skin || FIXED_COLORS.skin : look.glove || FIXED_COLORS.glove;
    case 'boot': return look.boot || FIXED_COLORS.boot;
    // 두피(머리카락이 나는 살): 살색. 두피 칸은 귀 뒤·목덜미로 머리 모양 선보다 낮게 내려와, 칠하면 머리카락 아래로 얼룩이 비친다.
    // 머리카락과 바짝 민 옆머리의 색은 머리 모양 껍질(engine/operator-hair.js)이 낸다
    case 'hair': return look.skin || FIXED_COLORS.skin;
    default: return FIXED_COLORS[slot] || GEAR_COLORS[look.gear];
  }
}
