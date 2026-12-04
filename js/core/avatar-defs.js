/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 캐릭터(아바타) 목록. id·이름·가격·등급·특전·설명과 상점 순서를 정한다. 모양은 engine/avatars.js가 이 id로 그리고, three.js에 의존하지 않아 node에서도 불러올 수 있다.
 */
/**
 * 캐릭터는 모두 직접 설계한 역할형 대원이다(상용 게임 캐릭터의 이름·외형을 따르지 않는다. DESIGN.md 1절).
 * 히트박스(consts HITBOX)는 모두 같다. 모두 얼굴을 드러낸 맨머리이고(헬멧·모자·복면 없음) 머리 모양·수염·조끼·부착물과 체형 보정(히트박스 안쪽에서만)이 다르다. 전투복은 팀 색이라 어느 캐릭터든 팀이 잘 보인다.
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
  A({ id: 'av_trooper', name: '보병', nameEn: 'Trooper', icon: '🎖️', price: 0, desc: '짧게 친 머리, 방탄 판 조끼와 탄창 주머니, 가슴 무전기. 처음부터 함께하는 기본 대원', descEn: 'High-and-tight haircut, plate carrier, mag pouches and a chest radio. Your default operator' }),
  A({ id: 'av_scout', name: '정찰병', nameEn: 'Scout', icon: '🔭', price: 300, desc: '부스스한 금발과 짧은 수염, 가벼운 가슴 조끼와 쌍안경, 물 배낭', descEn: 'Tousled blond hair and stubble, a light chest rig, binoculars and a hydration pack' }),
  A({ id: 'av_sapper', name: '공병', nameEn: 'Sapper', icon: '🛠️', price: 600, desc: '짧게 민 붉은 머리와 턱수염, 큰 귀마개, 등에 멘 폭약과 공구 주머니, 정강이 보호대', descEn: 'Ginger buzz cut and beard, big ear defenders, a demo charge on the back, tool pouches and shin guards' }),
  A({ id: 'av_signal', name: '통신병', nameEn: 'Signalman', icon: '📻', price: 800, desc: '옆 가르마 머리에 헤드셋과 마이크, 등에 멘 무전기와 휜 안테나', descEn: 'Side-parted hair, a headset with a boom mic and a backpack radio with a bent whip antenna' }),
  A({ id: 'av_ranger', name: '사막 레인저', nameEn: 'Desert Ranger', icon: '🌵', price: 1000, desc: '뒤로 넘긴 머리와 콧수염, 목에 두른 스카프와 옷깃에 건 선글라스, 수통과 침낭을 묶은 배낭', descEn: 'Slicked-back hair and a mustache, a neck scarf, sunglasses on the collar, a canteen and a rucksack with a bedroll' }),
  A({ id: 'av_night', name: '야간 작전병', nameEn: 'Night Ops', icon: '🌙', price: 1400, desc: '옆을 바짝 친 곱슬머리와 턱선 수염, 검은 판 조끼, 가슴에 건 야간 투시경과 귓속 무전기', descEn: 'Curly top with a skin fade and a chinstrap beard, a black plate carrier, NVGs hung on the chest and an earpiece' }),
  A({ id: 'av_heavy', name: '중장갑병', nameEn: 'Juggernaut', icon: '🛡️', price: 2000, desc: '민머리와 둥근 턱수염, 목을 감싸는 방탄 깃과 두꺼운 판 갑옷, 어깨와 정강이 보호대', descEn: 'Shaved head and a circle beard, a ballistic collar, heavy plate armor, shoulder and shin guards' }),
  // 정예 대원(여성 체형): 전투 분석 장비
  A({ id: 'av_medic', tier: 'elite', intel: true, name: '의무병', nameEn: 'Combat Medic', icon: '🩹', price: 2400, desc: '낮게 묶은 머리, 흰 띠를 두른 구급 주머니와 지혈대, 등에 멘 구급 배낭과 허벅지 구급 주머니', descEn: 'Low bun, white-banded med pouches and tourniquets, a med pack on her back and a thigh aid pouch' }),
  A({ id: 'av_marksman', tier: 'elite', intel: true, name: '저격수', nameEn: 'Marksman', icon: '🎯', price: 2800, desc: '붉은 갈색 땋은 머리, 어깨에 두른 위장 망토와 거리 측정기, 탄약 고리', descEn: 'Auburn braid, a camo shoulder cape, a rangefinder and cartridge loops' }),
  A({ id: 'av_pilot', tier: 'elite', intel: true, name: '파일럿', nameEn: 'Pilot', icon: '🚁', price: 3200, desc: '높이 묶은 올림머리, 목에 건 비행 헤드셋, 가슴 하네스와 낙하산 가방, 무릎 메모판', descEn: 'High bun, a flight headset around the neck, a chest harness, a parachute pack and a knee board' }),
  // 특수 대원: 전투 분석 장비
  A({ id: 'av_specter', tier: 'special', intel: true, name: '스펙터', nameEn: 'Specter', icon: '👁️', price: 4000, desc: '옆을 쳐 올린 검은 머리, 깃을 세운 매끈한 전투 재킷과 갈라진 자락, 가슴 칼과 귓속 무전기', descEn: 'Black undercut, a sleek high-collar combat jacket with split tails, a chest knife and an earpiece' }),
  A({ id: 'av_mech', tier: 'special', intel: true, name: '기계병', nameEn: 'Machine Trooper', icon: '⚙️', price: 4500, desc: '가운데만 세운 머리와 짧은 수염, 등 동력 팩과 팔다리 지지대를 단 외골격, 장갑 가슴판', descEn: 'Faux hawk and stubble, an exoskeleton with a back power pack and limb struts, an armored chest plate' }),
  // 코인 전용 대원: 전투 분석 장비
  A({ id: 'av_nova', tier: 'premium', intel: true, coinOnly: true, name: '노바', nameEn: 'Nova', icon: '💠', price: 4900, desc: '팀 색 가닥이 섞인 은빛 비대칭 단발, 깃을 세운 흰 전투복과 귀에 단 통신기', descEn: 'Platinum asymmetric bob with a team-color streak, a white high-collar suit and an ear comm' }),
  A({ id: 'av_gust', tier: 'premium', intel: true, coinOnly: true, name: '돌풍', nameEn: 'Gust', icon: '💨', price: 5200, desc: '짧은 잿빛 머리와 팀 색 줄이 든 나부끼는 스카프, 가벼운 조끼와 허벅지 권총집. 키가 작은 날쌘 대원', descEn: 'Ash pixie cut, a trailing scarf with a team-color stripe, a light vest and a thigh holster. A small, quick operator' }),
  A({ id: 'av_vector', tier: 'premium', intel: true, coinOnly: true, name: '벡터', nameEn: 'Vector', icon: '🎧', price: 5400, desc: '짧게 친 머리에 헤드셋, 얇은 판 조끼와 비스듬히 멘 가방, 손목 단말기', descEn: 'Cropped hair and a headset, a low-profile plate carrier, a crossbody bag and a wrist terminal' }),
  A({ id: 'av_baekho', tier: 'premium', intel: true, coinOnly: true, name: '백호', nameEn: 'White Tiger', icon: '🐯', price: 5900, desc: '검은 줄무늬를 넣은 은빛 머리, 줄무늬 흰 갑옷과 청동 테두리, 겹친 어깨 갑옷과 줄무늬 목도리', descEn: 'Platinum hair with black stripes, striped white armor with bronze trim, layered shoulder armor and a striped scarf' }),
  A({ id: 'av_titan', tier: 'premium', intel: true, coinOnly: true, name: '타이탄', nameEn: 'Titan', icon: '⛰️', price: 6400, desc: '높이 묶은 상투와 덥수룩한 수염, 목을 감싸는 방탄 깃과 두꺼운 판 갑옷, 둥근 어깨 갑옷. 키가 큰 거구', descEn: 'Top knot and a full beard, a ballistic collar, heavy plate armor and rounded pauldrons. A towering build' })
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
