/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 캐릭터(아바타) 목록. id·이름·가격·등급·특전·설명과 상점 순서를 정한다. 모양은 engine/avatars.js가 이 id로 그리고, three.js에 의존하지 않아 node에서도 불러올 수 있다.
 */
/**
 * 캐릭터는 모두 직접 설계한 역할형 대원이다(상용 게임 캐릭터의 이름·외형을 따르지 않는다. DESIGN.md 1절).
 * 히트박스(consts HITBOX)는 모두 같다. 머리 장비·조끼·부착물과 체형 보정(히트박스 안쪽에서만)이 다르다. 전투복은 팀 색이라 어느 캐릭터든 팀이 잘 보인다.
 * 보이는 키(engine/operator-look.js height, 돌풍 0.93 / 타이탄 1.05)도 그림만 바꾼다. 판정 히트박스와 1인칭 눈높이는 모두 같다.
 *
 * price: 상점 가격(0 = 기본 지급). 정본은 이 표이고 서버 가격표(supabase/schema.sql fps_item_price)와 같아야 한다(tests/account.test.mjs가 대조한다).
 * tier: 등급. 'standard'(기본 대원) · 'elite'(정예 대원) · 'special'(특수 대원) · 'premium'(코인 전용 대원). 상점 표시와 묶음 순서에 쓴다.
 * intel: true면 전투 분석 장비를 쓴다. 맞힌 적의 남은 체력과 입힌 피해가 화면에 보인다(game/world.js feedbackDamage, docs/BALANCE.md).
 * coinOnly: true면 코인으로만 산다. 포인트로는 살 수 없고(account buy가 막고 서버 fps_save_profile도 막는다), 코인 가격은 다른 꾸미기처럼 price / 10이다.
 * id는 'av_'로 시작한다. 서버는 이 머리글자로 장비 칸(loadout.avatar)을 검사한다.
 * 계정 장비 loadout.avatar에 고른 id를 두고, 방 presence의 av 칸으로 다른 사람에게 알린다. 모르는 id는 늘 기본 캐릭터로 읽는다.
 */
const A = (o) => Object.freeze({ tier: 'standard', intel: false, coinOnly: false, ...o });
export const AVATARS = Object.freeze([
  A({ id: 'av_trooper', name: '보병', nameEn: 'Trooper', icon: '🪖', price: 0, desc: '전술 헬멧과 방탄 조끼. 처음부터 함께하는 기본 대원', descEn: 'Tactical helmet and body armor. Your default operator' }),
  A({ id: 'av_scout', name: '정찰병', nameEn: 'Scout', icon: '🔭', price: 300, desc: '후드와 이마에 올린 고글, 가벼운 가슴 조끼와 쌍안경', descEn: 'Hood, goggles up, light chest rig and binoculars' }),
  A({ id: 'av_sapper', name: '공병', nameEn: 'Sapper', icon: '🛠️', price: 600, desc: '흰 안전모와 귀마개, 헤드램프, 공구 벨트와 무릎 보호대', descEn: 'White hard hat, ear muffs, headlamp, tool belt and knee pads' }),
  A({ id: 'av_signal', name: '통신병', nameEn: 'Signalman', icon: '📻', price: 800, desc: '정찰모와 헤드셋, 등에 멘 무전기와 긴 안테나', descEn: 'Patrol cap, headset and a backpack radio with a long antenna' }),
  A({ id: 'av_ranger', name: '사막 레인저', nameEn: 'Desert Ranger', icon: '🌵', price: 1000, desc: '챙 넓은 모자와 선글라스, 목에 두른 스카프와 수통', descEn: 'Wide-brim hat, sunglasses, neck scarf and canteen' }),
  A({ id: 'av_night', name: '야간 작전병', nameEn: 'Night Ops', icon: '🌙', price: 1400, desc: '검은 복면과 이마에 올린 야간 투시경, 검은 판 조끼', descEn: 'Black balaclava, NVGs up, black plate carrier' }),
  A({ id: 'av_heavy', name: '중장갑병', nameEn: 'Juggernaut', icon: '🛡️', price: 2000, desc: '얼굴 가리개 헬멧과 두꺼운 판 갑옷, 어깨, 무릎 보호대', descEn: 'Visored helmet, heavy plate armor, shoulder and knee guards' }),
  // 정예 대원(여성 체형): 전투 분석 장비
  A({ id: 'av_medic', tier: 'elite', intel: true, name: '의무병', nameEn: 'Combat Medic', icon: '🩹', price: 2400, desc: '베레모와 낮게 묶은 머리, 등에 멘 구급 배낭과 허벅지 구급 주머니', descEn: 'Beret, low ponytail, a med pack on her back and a thigh aid pouch' }),
  A({ id: 'av_marksman', tier: 'elite', intel: true, name: '저격수', nameEn: 'Marksman', icon: '🎯', price: 2800, desc: '야구 모자 뒤로 뺀 긴 포니테일, 어깨에 두른 위장 망토와 거리 측정기', descEn: 'Long ponytail through a ball cap, a camo shoulder cape and a rangefinder' }),
  A({ id: 'av_pilot', tier: 'elite', intel: true, name: '파일럿', nameEn: 'Pilot', icon: '🚁', price: 3200, desc: '바이저를 올린 비행 헬멧과 마이크, 털 깃 재킷과 가슴 하네스', descEn: 'Flight helmet with the visor up, boom mic, fur-collar jacket and chest harness' }),
  // 특수 대원: 전투 분석 장비
  A({ id: 'av_specter', tier: 'special', intel: true, name: '스펙터', nameEn: 'Specter', icon: '👁️', price: 4000, desc: '빛나는 한 줄 바이저의 매끈한 가면과 후드, 몸을 따라 흐르는 발광 선', descEn: 'Smooth mask with a single glowing visor line, hood and light strips along the body' }),
  A({ id: 'av_mech', tier: 'special', intel: true, name: '기계병', nameEn: 'Machine Trooper', icon: '🤖', price: 4500, desc: '외눈 센서 머리와 안테나, 장갑판 몸통과 드러난 관절', descEn: 'One-eyed sensor head with an antenna, armored torso and exposed joints' }),
  // 코인 전용 대원: 전투 분석 장비
  A({ id: 'av_nova', tier: 'premium', intel: true, coinOnly: true, name: '노바', nameEn: 'Nova', icon: '💠', price: 4900, desc: '빛나는 가닥이 섞인 비대칭 단발과 한쪽 눈 홀로 바이저, 발광 테두리 슈트', descEn: 'Asymmetric bob with a glowing streak, a holo visor over one eye and a light-trimmed suit' }),
  A({ id: 'av_gust', tier: 'premium', intel: true, coinOnly: true, name: '돌풍', nameEn: 'Gust', icon: '💨', price: 5200, desc: '팀 색 머리띠에 올린 고글과 뒤로 날린 짧은 머리, 나부끼는 스카프. 키가 작은 날쌘 대원', descEn: 'Goggles up on a team-color headband, windswept short hair and a trailing scarf. A small, quick operator' }),
  A({ id: 'av_vector', tier: 'premium', intel: true, coinOnly: true, name: '벡터', nameEn: 'Vector', icon: '🎧', price: 5400, desc: '짧게 친 머리에 헤드셋과 보안경, 얇은 판 조끼와 비스듬히 멘 허리 가방', descEn: 'Cropped hair, headset and shooting glasses, a low-profile plate carrier and a slung hip bag' }),
  A({ id: 'av_baekho', tier: 'premium', intel: true, coinOnly: true, name: '백호', nameEn: 'White Tiger', icon: '🐯', price: 5900, desc: '호랑이 귀 투구와 줄무늬 흰 갑옷, 금빛 테두리와 허리 망토', descEn: 'Tiger-eared helm, striped white armor, gold trim and a waist cape' }),
  A({ id: 'av_titan', tier: 'premium', intel: true, coinOnly: true, name: '타이탄', nameEn: 'Titan', icon: '⛰️', price: 6400, desc: '아래턱 가리개를 단 큰 방탄 헬멧과 두꺼운 판 갑옷, 겹친 어깨 갑옷. 키가 큰 거구', descEn: 'Big ballistic helmet with a mandible guard, heavy plate armor and layered pauldrons. A towering build' })
]);
export const AVATAR_IDS = Object.freeze(AVATARS.map((a) => a.id));
/** 처음부터 장착한 캐릭터(price 0) */
export const DEFAULT_AVATAR = 'av_trooper';

/** id → 캐릭터(없으면 null) */
export function avatarById(id) {
  return typeof id === 'string' ? AVATARS.find((a) => a.id === id) || null : null;
}

/** 아는 캐릭터 id인가 */
export function isAvatarId(id) {
  return typeof id === 'string' && AVATAR_IDS.includes(id);
}

/** 받은 값(저장소·네트워크·봇 설정) → 그릴 캐릭터 id. 모르는 값은 기본 캐릭터 */
export function avatarIdOf(id) {
  return isAvatarId(id) ? id : DEFAULT_AVATAR;
}

/** 전투 분석 장비(맞힌 적의 남은 체력·입힌 피해 표시)를 쓰는 캐릭터인가. 모르는 id는 기본 캐릭터로 본다 */
export function avatarHasIntel(id) {
  const a = avatarById(avatarIdOf(id));
  return !!(a && a.intel);
}

/** 코인으로만 사는 캐릭터인가 */
export function isCoinOnlyAvatar(id) {
  const a = avatarById(id);
  return !!(a && a.coinOnly);
}
