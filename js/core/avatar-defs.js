/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 캐릭터(아바타) 목록. id·이름·가격·등급·특전·설명과 상점 순서를 정한다. 모양은 engine/avatars.js가 이 id로 그리고, three.js에 의존하지 않아 node에서도 불러올 수 있다.
 */
/**
 * 캐릭터는 모두 직접 설계한 역할형 대원이다(상용 게임 캐릭터의 이름·외형을 따르지 않는다. DESIGN.md 1절).
 * 히트박스(consts HITBOX)는 모두 같다. 모두 얼굴을 드러낸 맨머리이고(헬멧·모자·복면 없음) 머리 모양·수염·조끼·부착물과 체형 보정(히트박스 안쪽에서만)이 다르다.
 * 겉모습은 소유자 시안(대원별 앞뒤 전신 그림)을 따른다. 전투복은 대원마다 다른 색에 팀 전투복 색을 조금 섞고 밝은 팀 표식(완장·띠)을 둘러 어느 캐릭터든 팀이 잘 보인다.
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
  A({ id: 'av_trooper', name: '보병', nameEn: 'Trooper', icon: '🎖️', price: 0, desc: '짧게 친 검은 머리에 헤드셋, 검은 판 조끼와 탄창 주머니, 가슴 무전기와 허벅지 권총집. 처음부터 함께하는 기본 대원', descEn: 'High-and-tight black hair and a headset, a black plate carrier with mag pouches, a chest radio and a thigh holster. Your default operator' }),
  A({ id: 'av_scout', name: '정찰병', nameEn: 'Scout', icon: '🔭', price: 300, desc: '옆 가르마 갈색 머리, 쌍안경을 꽂은 연한 카키 가슴 조끼와 등에 멘 가는 물 배낭', descEn: 'Side-parted brown hair, a light khaki chest rig with binoculars and a slim hydration pack' }),
  A({ id: 'av_sapper', name: '공병', nameEn: 'Sapper', icon: '🛠️', price: 600, desc: '짧게 민 머리와 턱수염, 코요테색 작업복과 목에 건 귀마개, 가죽 공구 벨트와 노란 작업 장갑, 검은 무릎 보호대', descEn: 'Buzz cut and a beard, coyote work clothes, ear defenders around the neck, a leather tool belt, yellow work gloves and black knee pads' }),
  A({ id: 'av_signal', name: '통신병', nameEn: 'Signalman', icon: '📻', price: 800, desc: '옆 가르마 검은 머리에 안경과 헤드셋, 등에 멘 무전기 배낭과 곧게 선 긴 안테나', descEn: 'Side-parted black hair, glasses and a headset, and a backpack radio with a tall whip antenna' }),
  A({ id: 'av_ranger', name: '사막 레인저', nameEn: 'Desert Ranger', icon: '🌵', price: 1000, desc: '흐트러진 검은 머리와 짧은 수염, 목에 두른 모래색 스카프와 가슴 조끼에 건 선글라스, 허리 양쪽 수통', descEn: 'Messy black hair and a short beard, a sand-colored neck scarf, sunglasses on the chest rig and canteens on both hips' }),
  A({ id: 'av_night', name: '야간 작전병', nameEn: 'Night Ops', icon: '🌙', price: 1400, desc: '뒤로 넘긴 검은 머리, 온통 검은 차림과 판 조끼, 가슴에 건 외눈 야간 투시경, 무릎과 정강이 보호대', descEn: 'Slicked-back black hair, all-black kit with a plate carrier, a monocular NVG on the chest, knee pads and shin guards' }),
  A({ id: 'av_heavy', name: '중장갑병', nameEn: 'Juggernaut', icon: '🛡️', price: 2000, desc: '민머리와 짧은 턱수염, 목을 감싸는 방탄 깃과 두꺼운 판 조끼, 둥근 어깨 갑옷, 무릎과 정강이 보호대', descEn: 'Shaved head and a short beard, a ballistic collar, a heavy plate carrier, round pauldrons, knee pads and shin guards' }),
  // 정예 대원(여성 체형): 전투 분석 장비
  A({ id: 'av_medic', tier: 'elite', intel: true, name: '의무병', nameEn: 'Combat Medic', icon: '🩹', price: 2400, desc: '낮게 묶은 갈색 머리, 세이지색 가슴 조끼와 겹 주머니, 흰 띠를 두른 구급 배낭과 허벅지 구급 주머니', descEn: 'Low brown bun, a sage chest rig with double pouches, a med pack with a white band and a thigh aid pouch' }),
  A({ id: 'av_marksman', tier: 'elite', intel: true, name: '저격수', nameEn: 'Marksman', icon: '🎯', price: 2800, desc: '붉은 갈색 긴 꽁지머리, 어깨와 등을 덮는 잎 뭉치 위장 숄, 탄약 고리를 단 가슴 장비', descEn: 'Long auburn ponytail, a leafy ghillie shawl over the shoulders and back, and a chest rig with cartridge loops' }),
  A({ id: 'av_pilot', tier: 'elite', intel: true, name: '파일럿', nameEn: 'Pilot', icon: '🚁', price: 3200, desc: '높이 묶은 검은 머리, 털 깃 비행복과 목에 건 헤드셋, 낙하산 하네스와 등 가방, 허벅지 메모판', descEn: 'High black bun, a fur-collared flight suit, a headset around the neck, a parachute harness, a back pack and a kneeboard' }),
  // 특수 대원: 전투 분석 장비
  A({ id: 'av_specter', tier: 'special', intel: true, name: '스펙터', nameEn: 'Specter', icon: '👁️', price: 4000, desc: '옆을 쳐 올린 검은 머리, 깃을 세운 흑연색 전투복과 짧은 판 조끼, 왼 어깨에 걸친 어두운 망토', descEn: 'Black undercut, a graphite high-collar suit, a short plate carrier and a dark cape over the left shoulder' }),
  A({ id: 'av_mech', tier: 'special', intel: true, name: '기계병', nameEn: 'Machine Trooper', icon: '⚙️', price: 4500, desc: '짧게 민 머리와 거뭇한 수염, 등의 동력 팩에서 팔다리로 이어진 은색 외골격, 어두운 장갑 가슴판', descEn: 'Buzz cut and stubble, a silver exoskeleton running from a back power pack to the limbs, and a dark armored chest plate' }),
  // 코인 전용 대원: 전투 분석 장비
  A({ id: 'av_nova', tier: 'premium', intel: true, coinOnly: true, name: '노바', nameEn: 'Nova', icon: '💠', price: 4900, desc: '은빛 단발과 왼 눈의 HUD 외알 안경, 깃을 세운 흰 전투복과 흰 가슴판, 둥근 어깨 덮개', descEn: 'Platinum bob and a HUD monocle over the left eye, a white high-collar suit, a white chest plate and round shoulder caps' }),
  A({ id: 'av_gust', tier: 'premium', intel: true, coinOnly: true, name: '돌풍', nameEn: 'Gust', icon: '💨', price: 5200, desc: '짧은 잿빛 머리에 팀 색 머리띠와 고글, 바람에 날리는 긴 스카프, 가벼운 가슴 조끼와 허벅지 권총집. 키가 작은 날쌘 대원', descEn: 'Ash pixie cut with a team-color headband and goggles, a long trailing scarf, a light chest rig and a thigh holster. A small, quick operator' }),
  A({ id: 'av_vector', tier: 'premium', intel: true, coinOnly: true, name: '벡터', nameEn: 'Vector', icon: '🎧', price: 5400, desc: '짧게 친 머리에 헤드셋, 얇은 판 조끼와 비스듬히 멘 가방, 손목 단말기', descEn: 'Cropped hair and a headset, a low-profile plate carrier, a crossbody bag and a wrist terminal' }),
  A({ id: 'av_baekho', tier: 'premium', intel: true, coinOnly: true, name: '백호', nameEn: 'White Tiger', icon: '🐯', price: 5900, desc: '검은 줄무늬를 넣은 은빛 머리, 줄무늬 흰 갑옷과 청동 테두리, 겹친 어깨 갑옷과 줄무늬 목도리', descEn: 'Platinum hair with black stripes, striped white armor with bronze trim, layered shoulder armor and a striped scarf' }),
  A({ id: 'av_titan', tier: 'premium', intel: true, coinOnly: true, name: '타이탄', nameEn: 'Titan', icon: '⛰️', price: 6400, desc: '높이 묶은 상투와 덥수룩한 수염, 목을 감싸는 방탄 깃과 두꺼운 판 갑옷, 둥근 어깨 갑옷. 키가 큰 거구', descEn: 'Top knot and a full beard, a ballistic collar, heavy plate armor and rounded pauldrons. A towering build' }),
  // 무대 차림 코인 전용 대원(아이돌풍, 실존 인물과 무관한 창작 대원). 모양은 engine/operator-look.js
  A({ id: 'av_idol_m', tier: 'premium', intel: true, coinOnly: true, name: '에이스', nameEn: 'Ace', icon: '🌟', price: 6900, desc: '앞머리를 내린 부드러운 머리와 맑은 얼굴, 몸에 꼭 맞춘 무대풍 전투복과 얇은 판 조끼, 귀에 건 작은 무선 이어셋. 어디서든 시선을 모으는 대원', descEn: 'Soft hair with swept bangs and a clean face, a fitted stage-style combat suit, a slim plate carrier and a small wireless earpiece. An operator who draws every eye' }),
  A({ id: 'av_idol_f', tier: 'premium', intel: true, coinOnly: true, name: '아리아', nameEn: 'Aria', icon: '🎤', price: 6900, desc: '윤기 나는 긴 머리와 또렷한 눈매, 몸에 꼭 맞춘 무대풍 전투복과 얇은 판 조끼, 귀에 건 작은 무선 이어셋. 전장도 무대처럼 누비는 대원', descEn: 'Long glossy hair and bright eyes, a fitted stage-style combat suit, a slim plate carrier and a small wireless earpiece. She works the battlefield like a stage' })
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
