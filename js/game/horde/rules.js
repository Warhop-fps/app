/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 모드의 규칙 값(인원·시간·탄약 배율·경험치·보급품·수류탄 효과)과 일반 좀비 6종, 스테이지마다 늘어나는 수·체력·피해·속도 공식을 둔다.
 *          스테이지는 40초씩 시간으로 넘어가고(다 잡으면 남은 1초당 경험치 1을 받고 바로 넘어간다), 팀 경험치가 차면 레벨이 올라 증강을 고른다.
 *          three.js·DOM에 의존하지 않는 순수 모듈이라 방장 시뮬레이션(director.js)과 node 시험이 그대로 쓴다.
 */
import { t } from '../../core/i18n.js';

/** 모드 id. 방 메타·연습장 설정·경기 스냅샷 gm에 같은 값을 쓴다 */
export const HORDE_MODE = 'zombie';

export const HORDE = Object.freeze({
  maxPlayers: 4,          // 최대 4인
  baseHp: 100,            // 시작 최대 체력(카드로 늘어난다)
  reserveMul: 3,          // 재장전 탄창(예비 탄약)은 기존 맵의 3배. 탄창은 스테이지 사이에 채워지지 않고 이어진다
  premiumReserveMags: 2,  // 예비가 무제한인 프리미엄 총도 이 모드에서는 탄창 2개 × 배율만큼만 든다
  prepMs: 12000,          // 첫 스테이지 시작 전 준비 시간(무기는 이때만 고른다)
  stageMs: 40000,         // 스테이지 하나의 시간. 지나면 다음 스테이지가 시작된다(남은 좀비는 그대로 남는다)
  timeXpMs: 1000,         // 시간 안에 다 잡으면 남은 시간 이만큼마다 경험치 1
  xpBase: 10,             // 1레벨 → 2레벨에 필요한 경험치
  xpStep: 10,             // 레벨마다 필요한 경험치가 이만큼 는다(10, 20, 30, …)
  bossXp: 20,             // 보스 처치 경험치(보물 상자는 따로 떨어진다)
  cardMs: 20000,          // 증강 고르기 제한 시간(지나면 제안 중 하나를 무작위로 받는다)
  pauseOnCards: false,    // true(혼자)면 고르는 동안 좀비·스테이지 시간이 멈춘다. 멀티는 멈추지 않고 고르는 사람만 무적이다
  pickInvulnMs: 2000,     // 멀티에서 증강을 고른 직후 무적 시간(혼자는 별도 규칙)
  clearHealFrac: 0.25,    // 시간 안에 스테이지를 깨면 최대 체력의 25%를 회복한다
  reviveHpFrac: 0.5,      // 쓰러진 사람은 다음 스테이지에 최대 체력의 50%로 일어난다
  noAutoReviveStage: 30,  // 노말: 이 스테이지부터는 쓰러진 사람이 스테이지가 넘어가도 자동 부활하지 않는다(동료가 살려야 한다). 이지·하드는 HORDE_DIFFICULTY.autoRevive
  maxAlive: 34,           // 한 번에 맵에 있는 일반 좀비 상한(보스·소환 제외). 넘으면 죽는 만큼 이어서 나온다
  maxAliveBoss: 18,       // 보스 스테이지의 일반 좀비 상한
  bossEvery: 3,           // 3스테이지마다 보스(3, 6, 9, …)
  twoBossFrom: 50,        // 50스테이지가 넘으면 보스 2마리(처음은 51스테이지)
  threeBossFrom: 100,     // 100스테이지가 넘으면 3마리(처음은 102스테이지)
  finalEvery: 50,         // 50스테이지마다(50, 100, 150, …) 일반 보스 대신 최종 보스 사신(bosses.js reaper) 하나가 나온다
  simHz: 30,              // 좀비 이동·판단 고정 간격
  flowMs: 400,            // 흐름장(길찾기)을 다시 만드는 간격
  spawnSafeM: 16,         // 좀비가 나오는 자리는 살아 있는 사람에게서 이만큼 떨어져야 한다
  grabSlow: 0.72,         // 좀비 몸에 붙잡히면 이동 속도 배율(화면마다 자기 몸으로 잰다)
  // 빙결 장판 디버프(발밑 빙결 장판, 하드는 벗어난 뒤 남은 빙결 디버프도): 이동은 느려지지 않고, 무기 교체(꺼내기) 시간 ×3(+200%)과 공격 속도 ×0.5(−50%, 총·칼 모두)
  frostSwapTime: 3,
  frostAttack: 0.5,
  grabRadius: 0.75,
  maxSummons: 16,         // 보스가 불러낸 좀비 상한
  maxProjectiles: 40,
  maxHazards: 40,         // 바닥 장판 상한(보스 장판 + 독가스 좀비가 남긴 가스). 넘으면 가장 오래된 것부터 치운다
  gameOverMs: 6000,       // 전멸 뒤 결과 화면까지
  lootMs: 300000,         // 바닥의 보급품(탄창·구급 상자)이 사라지기까지 5분(요청 2026-11-20: 30초의 10배. 보물 상자는 chestMs)
  chestMs: 90000,         // 보스의 보물 상자가 사라지기까지
  maxLoot: 24,            // 한 번에 바닥에 있는 보급품 상한(넘으면 가장 오래된 것부터 치운다. 보물 상자·무적의 방패는 치우지 않는다)
  propHp: 300,            // 부술 수 있는 자판기의 체력(총·칼로만 깎인다. 폭발은 닿지 않는다)
  glassHp: 120,           // 부술 수 있는 유리(지하철 스크린 도어·엘리베이터 승강로)의 체력. 금이 세 단계로 번지다 깨진다(방패는 떨어지지 않는다)
  // 탈것(breakable 'car' + 번호 · 'bus' + 번호, 휴게소): 총·칼로 깎다가 체력이 vehicleIgniteFrac 밑이면 불이 붙고, vehicleFuseMs 뒤(체력이 다하면 바로) 터진다.
  // 폭발은 탈것 겉면에서 blastR 안의 사람·분신·좀비에 blastDmg × (1 − 0.6 × 거리/반경)(사람·좀비는 벽에 가리면 안 맞는다), 다른 탈것에는 그 vehicleChainMul배. 터진 탈것은 불탄 잿더미로 남는다
  vehicles: Object.freeze({
    car: Object.freeze({ hp: 1500, blastR: 5, blastDmg: 1000 }),   // 승용차(요청 2026-12-03: 체력 1500, 폭발 1000)
    bus: Object.freeze({ hp: 10000, blastR: 6, blastDmg: 2000 })   // 관광버스(요청 2026-12-03: 체력 1만, 폭발 2000). 반경은 몸집에 맞춰 조금 넓다
  }),
  vehicleIgniteFrac: 0.5,
  vehicleFuseMs: 5000,
  vehicleChainMul: 0.5,   // 다른 탈것이 받는 폭발 피해 배율(옆 차는 대개 불이 붙어 vehicleFuseMs 뒤에 터진다. 한꺼번에 다 터지지 않게)
  vehicleChainMs: 300,    // 다른 탈것 폭발로 체력이 다한 탈것은 이만큼 뒤에 터진다(연쇄 폭발이 한꺼번에 터지지 않게)
  shieldInvulnMs: 10000,  // 자판기에서 나온 무적의 방패를 주우면 무적인 시간
  lootPickM: 2.6,         // 방장이 받아 주는 줍기 거리(지연 여유 포함). 화면은 LOOT_TOUCH_M 안에 들어가면 줍는다
  lootTouchM: 1.15,       // 화면에서 줍는 거리(몸 중심과 보급품의 수평 거리)
  medChance: 0.05,        // 좀비가 구급 상자를 떨어뜨릴 확률(증강으로 오른다)
  medHeal: 10,            // 구급 상자 회복량(증강으로 오른다)
  magChance: 0.1,         // 좀비가 탄창(장전 1회분)을 떨어뜨릴 확률(증강으로 오른다)
  fireMs: 5000,           // 화염 수류탄 불길이 타는 시간
  fireR: 3,               // 불길 반지름(m, 폭발 반경 증강을 따라 넓어진다)
  fireDps: 22,            // 불길 초당 피해(스테이지 체력 배율의 제곱근만큼 세진다)
  freezeMs: 2200,         // 빙결 수류탄에 맞은 좀비가 얼어붙는 시간(보스는 절반)
  decoyMs: 9000,          // 어그로 수류탄 분신이 버티는 시간
  decoyPullM: 30,         // 분신이 이 거리 안의 좀비를 끌어모은다
  maxDecoys: 6,           // 한 번에 서 있는 분신 상한(한 사람은 2개)
  maxFields: 10,          // 한 번에 타는 불길 상한
  hitInvulnMs: 100,       // 맞은 뒤 무적(0.1초). 증강 '반사 신경'(iframe, 초)만큼 늘어난다
  frostMs: 1000,          // 냉각탄 증강에 맞은 좀비가 느려지는 시간(냉각 frostStep까지)
  frostStep: 0.25,        // 냉각이 이 비율을 넘으면 넘은 만큼 시간도 늘어난다(50%면 2초)
  knockSpeed: 4.2,        // 좀비에게 맞으면 밀려나는 수평 속도(m/s). 좀비 크기 배율(0.8~1.8)을 곱한다
  knockUp: 2.0,           // 밀려날 때 살짝 뜨는 속도(m/s)
  knockKeepMs: 400,       // 화면은 이보다 오래된 밀려남을 적용하지 않는다(스냅샷에 이 시간 동안 실린다)
  knockResistCap: 0.9,    // 밀려남 감소(증강 '부동자세') 상한
  birdFrom: 10,           // 공중 자폭 새: 이 스테이지부터, birdEvery의 배수 스테이지에만 나온다(10 1마리, 20 2마리, 30 3마리 …). 인원과 상관없다
  birdEvery: 10,          // 새가 나오는 스테이지 간격. 그 사이 스테이지(11~19 등)에는 나오지 않는다
  birdFirstMs: 8000,      // 스테이지가 시작하고 첫 새가 나오기까지
  birdGapMs: 8000,        // 두 마리 넘게 나올 때 사이 간격(스테이지 안에 다 나오도록 birdGapMinMs까지 줄인다)
  birdGapMinMs: 2500,
  birdEndMs: 4000,        // 스테이지가 끝나기 이만큼 전까지만 내보낸다
  reviveHoldMs: 3000,     // 동료가 F를 이만큼 누르고 있으면 쓰러진 사람이 일어난다(멀티)
  reviveTouchM: 1.8,      // 화면이 '살리기' 안내를 띄우는 거리(쓰러진 자리와 내 발의 수평 거리)
  reviveRangeM: 2.8,      // 방장이 받아 주는 거리(지연 여유 포함)
  reviveHp: 10,           // 동료가 살린 사람의 체력
  reviveInvulnMs: 2000,   // 살아난 직후 무적
  reviveKeepMs: 900,      // 이 시간 동안 '살리는 중' 신호가 다시 오지 않으면 끊는다(화면은 0.3초마다 보낸다)
  waveSpeed: 26,          // 검기 속도(m/s)
  waveRadius: 0.7,        // 검기 판정 반지름(m)
  waveMaxHits: 1,         // 검기 하나가 맞히는 좀비 상한(단일 대상)
  waveSlackM: 2.5,        // 방장이 검기 거리를 받아 주는 여유(m)
  difficulty: 'normal'    // 난이도(HORDE_DIFFICULTY). 혼자 하기 브리핑·방장이 고른다
});

/**
 * 좀비 물량 막기 난이도(요청 2026-12-03). normal이 예전 그대로다.
 * zombieHp·zombieSpeed = 일반 좀비(보스 제외) 체력·이동 속도 배율, bossHp = 보스 체력 배율, jump = 좀비 점프 높이 배율(러너 뛰어오르기 높이도),
 * birdDmg = 공중 자폭 새 피해 배율, birdEvery = 새가 이 간격의 배수 스테이지마다 나온다(수는 max(1, 스테이지/10)). 0이면 기본 규칙(HORDE.birdFrom·birdEvery),
 * armorChancePerStage = 스테이지마다 늘어나는 비보스 좀비의 갑옷 등장 확률(최대 100%). armorFrac = 갑옷 체력 / 최대 체력.
 * noAir = 공중 적이 나오지 않는다(자폭 새·비행 좀비·하늘을 나는 보스), noFinal = 최종 보스 사신이 나오지 않는다(그 스테이지는 보통 스테이지가 된다).
 * bossSkillRate = 보스가 스킬·원거리 공격을 쓰는 빈도 배율(쿨타임과 처음 쓰기까지의 시간을 이 값으로 나눈다)
 * autoRevive = 스테이지가 넘어갈 때 쓰러진 사람의 자동 부활(요청 2026-12-03): 'always' 늘(이지), 'stage' HORDE.noAutoReviveStage 전까지(노말), 'never' 늘 안 함(하드)
 * 하드는 노말 이상에서 최종 보스 사신을 잡아야 열린다(이 기기의 도감 기록 u.hard, account.hordeHard)
 * fieldLingerMs = 장판을 밟으면 그 종류의 디버프(0.5초마다 장판 피해·받는 회복 절반·거미줄은 느려짐·빙결은 무기 교체와 공격이 느려짐)가 장판을 벗어난 뒤에도 이어지는 시간
 * (0이면 장판 안에서만, 요청 2026-12-04 하드 10초). 장판 피해 자체는 모든 난이도가 같다(하드 2배는 요청 2026-12-04에 되돌렸다)
 */
export const HORDE_DIFFICULTY = Object.freeze({
  easy: Object.freeze({ zombieHp: 0.7, zombieSpeed: 0.7, bossHp: 0.5, jump: 1, birdDmg: 1, birdEvery: 0, armorChancePerStage: 0, armorFrac: 0, noAir: true, noFinal: true, bossSkillRate: 1, autoRevive: 'always', fieldLingerMs: 0 }),
  normal: Object.freeze({ zombieHp: 1, zombieSpeed: 1, bossHp: 1, jump: 1, birdDmg: 1, birdEvery: 0, armorChancePerStage: 0, armorFrac: 0, noAir: false, noFinal: false, bossSkillRate: 1, autoRevive: 'stage', fieldLingerMs: 0 }),
  // 하드 자폭 새: 5스테이지마다(요청 2026-12-03, 예전에는 모든 스테이지)
  hard: Object.freeze({ zombieHp: 1, zombieSpeed: 1.2, bossHp: 1.5, jump: 1.5, birdDmg: 2, birdEvery: 5, armorChancePerStage: 0.005, armorFrac: 0.5, noAir: false, noFinal: false, bossSkillRate: 1.5, autoRevive: 'never', fieldLingerMs: 10000 })
});
export const HORDE_DIFFICULTY_IDS = Object.freeze(Object.keys(HORDE_DIFFICULTY));
/** 모르는 값은 normal */
export const hordeDifficulty = (v) => (HORDE_DIFFICULTY_IDS.includes(v) ? v : 'normal');
/** 그 난이도의 배율 표 */
export const difficultyOf = (v) => HORDE_DIFFICULTY[hordeDifficulty(v)];
/** 스테이지 nextStage가 시작될 때 쓰러진 사람이 자동 부활하는가(난이도의 autoRevive). from = 노말의 기준 스테이지(규칙 R.noAutoReviveStage) */
export function autoRevives(nextStage, difficulty, from = HORDE.noAutoReviveStage) {
  const a = difficultyOf(difficulty).autoRevive;
  return a === 'always' || (a === 'stage' && (Number(nextStage) || 0) < from);
}

/**
 * 좀비가 쓰러지며 떨어뜨리는 보급품. 걸어서 닿으면 줍는다(방장이 확인한다).
 * mag = 탄창(든 총의 장전 1회분 예비 탄), med = 구급 상자(체력 HORDE.medHeal),
 * 보스의 보물 상자(주운 사람이 증강 하나를 고른다. 빛기둥 색이 등급): chestRare = 파란 기둥(희귀 이상), chest = 보라 기둥(영웅 이상), chestLegend = 황금 기둥(전설),
 * shield = 무적의 방패(부순 자판기에서 나온다. 주운 사람이 HORDE.shieldInvulnMs 동안 무적)
 * 코드 2·3은 예전 탄약 상자·수류탄 자리라 비워 둔다.
 */
export const LOOT_TYPES = Object.freeze({
  mag: Object.freeze({ id: 'mag', code: 1, name: t('horde.loot.mag'), icon: '🧷', color: 0xd8b24a }),
  med: Object.freeze({ id: 'med', code: 4, name: t('horde.loot.med'), icon: '➕', color: 0x20bd63 }),
  chest: Object.freeze({ id: 'chest', code: 5, name: t('horde.loot.chest'), icon: '🎁', color: 0xe0a428, grade: 'epic', beam: 0xac62ff }),
  shield: Object.freeze({ id: 'shield', code: 6, name: t('horde.loot.shield'), icon: '🛡', color: 0xffd23a }),
  chestRare: Object.freeze({ id: 'chestRare', code: 7, name: t('horde.loot.chestRare'), icon: '🎁', color: 0x4f9bff, grade: 'rare', beam: 0x3f8cff }),
  chestLegend: Object.freeze({ id: 'chestLegend', code: 8, name: t('horde.loot.chestLegend'), icon: '🎁', color: 0xffc83a, grade: 'legend', beam: 0xffc23a })
});
const LOOT_BY_CODE = new Map(Object.values(LOOT_TYPES).map((l) => [l.code, l]));
export const lootByCode = (code) => LOOT_BY_CODE.get(code | 0) || null;
/** 보물 상자 종류인가(chestRare·chest·chestLegend) */
export const isChest = (kind) => !!(LOOT_TYPES[kind] && LOOT_TYPES[kind].grade);
/** 보물 상자 확률(요청 2026-12-04, %): 파란 기둥(희귀 이상) 70 · 보라 기둥(영웅 이상) 27 · 황금 기둥(전설) 3 */
export const CHEST_ODDS = Object.freeze([['chestRare', 70], ['chest', 27], ['chestLegend', 3]]);
/** 보스가 떨어뜨릴 보물 상자 종류를 한 번 굴린다(정수 %로 쌓아 경계가 어긋나지 않게) */
export function rollChest(rng) {
  const r = rng() * 100;
  let acc = 0;
  for (const [kind, p] of CHEST_ODDS) { acc += p; if (r < acc) return kind; }
  return CHEST_ODDS[CHEST_ODDS.length - 1][0];
}

/**
 * 일반 좀비 한 마리가 떨어뜨릴 보급품(없으면 null). 한 번 굴려 구급 상자(medP) → 탄창(magP) 순서로 본다.
 * medP·magP를 생략하면 기본 확률(구급 상자 5%·탄창 10%). 증강으로 오른 확률을 넘긴다
 */
export function rollDrop(rng, medP = HORDE.medChance, magP = HORDE.magChance) {
  const r = rng();
  if (r < medP) return 'med';
  if (r < medP + magP) return 'mag';
  return null;
}

/** 좀비 종류별 경험치(강한 특수 좀비일수록 많다). 보스는 HORDE.bossXp, 보스가 불러낸 좀비는 1 */
export const ZOMBIE_XP = Object.freeze({ walker: 1, crawler: 1, runner: 2, spitter: 2, bomber: 2, brute: 4, flyer: 3, grabber: 5, witch: 4, bird: 3, skull: 1, stinker: 2, jiangshi: 3, firebat: 1 });
export const zombieXp = (typeId) => ZOMBIE_XP[typeId] || 1;

/** 이 레벨에서 다음 레벨까지 필요한 경험치: 1레벨 10, 2레벨 20, 3레벨 30, … */
export function xpNeed(level, rules = HORDE) {
  return rules.xpBase + rules.xpStep * (Math.max(1, Math.floor(Number(level) || 1)) - 1);
}

/** 시간 안에 다 잡았을 때의 남은 시간 경험치(남은 1초당 1) */
export function timeBonusXp(leftMs, rules = HORDE) {
  return Math.max(0, Math.floor((Number(leftMs) || 0) / rules.timeXpMs));
}

/** 냉각탄에 맞은 좀비가 느려지는 시간(ms): 냉각 25%까지 1초, 넘으면 비례해서 길어진다(50% 2초, 75% 3초) */
export function frostSlowMs(slow, rules = HORDE) {
  return Math.round(rules.frostMs * Math.max(1, (Number(slow) || 0) / rules.frostStep));
}

/**
 * 일반 좀비. hp·damage는 1스테이지 값이고 hpMul·dmgMul을 곱한다.
 * speed(m/s), attackMs = 공격 간격, windupMs = 휘두르기 시작부터 맞는 순간까지, range = 공격이 닿는 거리(몸 중심끼리, m).
 * from = 처음 나오는 스테이지, weight = 그 뒤 섞이는 비율. scale은 화면 크기와 히트박스 크기의 배율이다.
 * ranged = 원거리 공격(every = 쿨타임). 쏘고 나면 쿨타임이 끝날 때까지 무작위 방향으로 돌아다니다가 다시 다가가 쏜다.
 * scheduled = 섞어 뽑지 않고 방장이 따로 내보낸다(공중 자폭 새·사신의 해골 유도탄). fixedHp = 체력에 hpMul을 곱하지 않는다.
 * difficulty = 그 난이도에서만 섞인다(zombieMix). gas = 돌아다니며 지나간 자리에 독가스 장판을 남긴다(every ms마다, 지난 장판에서 step m 넘게 움직였을 때, 반경 r · ms 동안 · 초당 dps).
 * pogo = 걷지 않고 늘 뛰어다니며 휘두르지 않고 내려앉을 때 밟아 공격한다(강시, director pogoLand)
 */
export const ZOMBIE_TYPES = Object.freeze({
  walker: Object.freeze({
    id: 'walker', code: 1, name: t('horde.zombie.walker'), hp: 100, speed: 2.3, damage: 12, attackMs: 1100, windupMs: 380, range: 1.3,
    radius: 0.35, scale: 1, from: 1, weight: 10, color: 0x6f8f4e, cloth: 0x4d4a3e
  }),
  runner: Object.freeze({
    id: 'runner', code: 2, name: t('horde.zombie.runner'), hp: 65, speed: 5.0, damage: 9, attackMs: 800, windupMs: 260, range: 1.2,
    radius: 0.33, scale: 0.92, from: 3, weight: 6, color: 0xa3b85c, cloth: 0x6b3a3a,
    // 뛰어오르기: 노리는 사람이 걸어서 못 닿는 높은 곳(방음벽·관광버스 지붕 위 등, 1.3 m 위부터)에 있으면 그 자리로 뛰어오른다.
    // up = 오를 수 있는 높이(m), range = 그 사람과의 수평 거리(m), stallMs = 이만큼 더 다가가지 못하면 뛴다, every = 다시 뛰기까지, flightMs = 체공 시간
    leap: Object.freeze({ up: 5, range: 6, stallMs: 900, every: 3500, flightMs: 650 })
  }),
  brute: Object.freeze({
    id: 'brute', code: 3, name: t('horde.zombie.brute'), hp: 420, speed: 1.9, damage: 26, attackMs: 1500, windupMs: 520, range: 1.7,
    radius: 0.45, scale: 1.35, from: 6, weight: 2, color: 0x5b6b3a, cloth: 0x3b4252
  }),
  spitter: Object.freeze({
    id: 'spitter', code: 4, name: t('horde.zombie.spitter'), hp: 85, speed: 2.4, damage: 8, attackMs: 1200, windupMs: 400, range: 1.3,
    radius: 0.35, scale: 1, from: 11, weight: 2, color: 0x8fc23a, cloth: 0x2f5d50,
    ranged: Object.freeze({ every: 3200, speed: 15, dmg: 13, range: 24, windupMs: 500 })
  }),
  bomber: Object.freeze({
    id: 'bomber', code: 5, name: t('horde.zombie.bomber'), hp: 70, speed: 4.1, damage: 0, attackMs: 1000, windupMs: 450, range: 1.5,
    radius: 0.38, scale: 1.08, from: 10, weight: 2, color: 0xc9a227, cloth: 0x7a3f12,
    explode: Object.freeze({ radius: 3.8, dmg: 34 })
  }),
  crawler: Object.freeze({
    id: 'crawler', code: 6, name: t('horde.zombie.crawler'), hp: 55, speed: 4.0, damage: 8, attackMs: 900, windupMs: 300, range: 1.15,
    radius: 0.33, scale: 0.9, from: 12, weight: 3, color: 0x7d6f5a, cloth: 0x3d3328, low: true
  }),
  flyer: Object.freeze({
    id: 'flyer', code: 7, name: t('horde.zombie.flyer'), hp: 85, speed: 4.5, damage: 10, attackMs: 1000, windupMs: 300, range: 1.4,
    radius: 0.3, scale: 0.72, from: 20, weight: 2, color: 0x9aabd2, cloth: 0x41476c, flying: true,
    ranged: Object.freeze({ every: 3300, speed: 17, dmg: 12, range: 20, windupMs: 450 })
  }),
  // 사슬꾼: 30스테이지부터 가끔. 갈고리에 맞으면 사슬꾼 앞으로 끌려가고, 평타에 맞으면 제자리에서 기절한다.
  grabber: Object.freeze({
    id: 'grabber', code: 8, name: t('horde.zombie.grabber'), hp: 700, speed: 2.4, damage: 14, attackMs: 1400, windupMs: 450, range: 1.6,
    radius: 0.45, scale: 1.3, from: 30, weight: 0.8, color: 0xd2a63a, cloth: 0x5a4a3a,
    // 갈고리는 21 m/s로 발사하고, 맞으면 플레이어를 붙잡은 채 24 m/s로 회수한다.
    grab: Object.freeze({ every: 20000, range: 20, speed: 21, returnSpeed: 24, windupMs: 700, dmg: 8 }),
    stun: Object.freeze({ ms: 1200 })
  }),
  // 마녀: 40스테이지부터. 포물선으로 저주 물약을 던진다. 맞으면 10초 동안 회복 불가
  witch: Object.freeze({
    id: 'witch', code: 9, name: t('horde.zombie.witch'), hp: 160, speed: 2.6, damage: 9, attackMs: 1200, windupMs: 400, range: 1.3,
    radius: 0.34, scale: 0.95, from: 40, weight: 1.2, color: 0x7b4f9e, cloth: 0x2a1b3a,
    ranged: Object.freeze({ every: 4500, speed: 12, dmg: 6, range: 22, windupMs: 600, kind: 'curse', arc: true, noHealMs: 10000 })
  }),
  // 공중 자폭 새: 10스테이지부터 나올 때 가장 높은 곳에 있는 사람을 노리고 날아와 그 사람에게 곧장 내리꽂혀 터진다. 맞으면 피해는 작지만 크게 날아간다(높은 곳에서 떨어뜨린다).
  // 노리던 사람이 쓰러지거나 나가면 그때 가장 높은 곳의 사람을 다시 노린다(seek: 'highest', director birdPrey).
  // 섞어 뽑지 않는다(scheduled, director birdTick). kamikaze: trigger = 터지는 거리(몸 중심과 가슴), dive = 이 수평 거리 안이면 곧장 내리꽂는다,
  // push·up = 날려 보내는 수평·위 속도(m/s), lifeMs = 이만큼 지나도 못 닿으면 그 자리에서 터진다
  bird: Object.freeze({
    id: 'bird', code: 10, name: t('horde.zombie.bird'), hp: 45, speed: 9, damage: 0, attackMs: 1000, windupMs: 0, range: 1,
    radius: 0.3, scale: 0.6, from: 10, weight: 0, color: 0x2b2b30, cloth: 0x4a4a55, flying: true, scheduled: true,
    kamikaze: Object.freeze({ radius: 2.6, dmg: 10, trigger: 1.3, dive: 7, push: 7.5, up: 7, lifeMs: 25000, seek: 'highest' })
  }),
  // 해골 유도탄: 최종 보스 사신이 내보낸다(director 'skulls'). 체력 50(스테이지와 상관없이)이라 쏘면 부서지고, 노리는 사람의 가슴으로 곧장 날아와
  // 닿으면 터진다(피해 70, fixed = 스테이지 배율 없음, 2026-12-03 500에서 너프). 밀어내지 않는다. 사신이 불러낸 것이라 보급품을 떨어뜨리지 않고 남은 좀비 수에 들지 않는다
  skull: Object.freeze({
    id: 'skull', code: 11, name: t('horde.zombie.skull'), hp: 50, fixedHp: true, speed: 4.5, damage: 0, attackMs: 1000, windupMs: 0, range: 1,
    radius: 0.3, scale: 0.6, from: 50, weight: 0, color: 0xe8e2d0, cloth: 0xb04cff, flying: true, scheduled: true,
    kamikaze: Object.freeze({ radius: 1.8, dmg: 70, fixed: true, trigger: 1.2, dive: 1e9, push: 0, up: 0, lifeMs: 12000 })
  }),
  // 썩은내 독가스 좀비(하드 전용, 요청 2026-12-03): 6스테이지부터 섞인다. 돌아다니며 지나간 자리에 연두색 독가스를 남긴다(롤 신지드처럼).
  // 독가스 안에 있으면 0.5초마다 피해(장판이 여러 겹 겹쳐도 한 번만, director stepHazards). 가스는 좀비가 쓰러져도 남은 시간 동안 남는다
  stinker: Object.freeze({
    id: 'stinker', code: 12, name: t('horde.zombie.stinker'), hp: 110, speed: 2.3, damage: 8, attackMs: 1100, windupMs: 380, range: 1.25,
    radius: 0.36, scale: 1.05, from: 6, weight: 1.6, color: 0x6f7a3a, cloth: 0x4a4f2a, difficulty: 'hard',
    gas: Object.freeze({ every: 450, step: 0.7, r: 1.6, ms: 3000, dps: 5 })
  }),
  // 강시(하드 전용, 요청 2026-12-03): 8스테이지부터 섞인다. 걷지 않고 늘 높이 뛰어다니며(초속 jumpV로 뛰어 약 2.5 m, 땅에 닿고 restMs 뒤 다시 뛴다,
  // 뛸 때 정한 방향으로 날아간다. 머리 위가 막혔거나 지붕·차 쪽으로 뛰면 lowV로 낮게), 휘둘러 때리지 않고 내려앉을 때 발로 밟아 공격한다:
  // 반경 r(× 크기) 안의 사람에게 피해 + 강한 넉백(push·up m/s)
  jiangshi: Object.freeze({
    id: 'jiangshi', code: 13, name: t('horde.zombie.jiangshi'), hp: 150, speed: 3.6, damage: 14, attackMs: 1000, windupMs: 0, range: 1.2,
    radius: 0.36, scale: 1.05, from: 8, weight: 1.3, color: 0x9fb5a8, cloth: 0x1f2c5a, difficulty: 'hard',
    pogo: Object.freeze({ jumpV: 9, lowV: 5, restMs: 120, r: 1.5, push: 13, up: 7 })
  }),
  // 화염 박쥐(요청 2026-12-03): 전설의 화룡이 3초마다 한 마리씩 불러낸다(bosses.js dragon bats, director batTick). 체력 40(스테이지와 상관없이)이라 쏘면 부서지고,
  // 노리는 사람의 가슴으로 곧장 날아와(유도) 닿으면 터진다(피해 35 고정 + 화상). 화룡이 불러낸 것이라 보급품을 떨어뜨리지 않고 남은 좀비 수에 들지 않는다
  firebat: Object.freeze({
    id: 'firebat', code: 14, name: t('horde.zombie.firebat'), hp: 40, fixedHp: true, speed: 7, damage: 0, attackMs: 1000, windupMs: 0, range: 1,
    radius: 0.3, scale: 0.55, from: 70, weight: 0, color: 0x6a2012, cloth: 0xff6a1a, flying: true, scheduled: true, difficulty: 'hard',
    kamikaze: Object.freeze({ radius: 2, dmg: 35, fixed: true, burn: true, trigger: 1.2, dive: 1e9, push: 3, up: 2, lifeMs: 9000 })
  })
});

export const ZOMBIE_IDS = Object.freeze(Object.keys(ZOMBIE_TYPES));
const BY_CODE = new Map(ZOMBIE_IDS.map((id) => [ZOMBIE_TYPES[id].code, ZOMBIE_TYPES[id]]));
export const zombieByCode = (code) => BY_CODE.get(code | 0) || null;
export const zombieType = (id) => (Object.prototype.hasOwnProperty.call(ZOMBIE_TYPES, id) ? ZOMBIE_TYPES[id] : null);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const stageOf = (s) => Math.max(1, Math.floor(Number(s) || 1));

/** 이 스테이지의 일반 좀비 수(보스 스테이지는 이 값의 절반이 호위로 나온다) */
export function zombieCount(stage) {
  const s = stageOf(stage);
  return Math.min(150, Math.round(10 + 3.2 * s + 0.06 * s * s));
}

/** 체력 배율: 10스테이지 약 2.2배, 20스테이지 약 4.2배, 50스테이지 약 14배, 100스테이지 약 45배 */
export function hpMul(stage) {
  const k = stageOf(stage) - 1;
  return 1 + 0.1 * k + 0.0035 * k * k;
}

/** 스테이지마다 오르는 피해에 더해, 10·20·30…스테이지부터 모든 좀비 공격이 10%씩 추가로 강해진다 */
export function dmgMul(stage) {
  const s = stageOf(stage);
  const k = s - 1;
  return (1 + 0.045 * k + 0.0003 * k * k) * (1 + 0.1 * Math.floor(s / 10));
}

/** 이동 속도 배율(최대 1.35) */
export function speedMul(stage) {
  return Math.min(1.35, 1 + 0.006 * (stageOf(stage) - 1));
}

/** 좀비가 하나씩 나오는 간격(ms) */
export function spawnGapMs(stage) {
  return Math.max(200, 1050 - 24 * stageOf(stage));
}

/** 한 번에 같이 나오는 좀비 수 */
export function spawnBurst(stage) {
  return clamp(1 + Math.floor(stageOf(stage) / 8), 1, 4);
}

/** 이 스테이지의 보스 수: 3스테이지마다, 50스테이지가 넘으면 2마리, 100스테이지가 넘으면 3마리 */
export function bossCount(stage, rules = HORDE) {
  const s = stageOf(stage);
  if (s % rules.bossEvery !== 0) return 0;
  return s >= rules.threeBossFrom ? 3 : s >= rules.twoBossFrom ? 2 : 1;
}

/** 최종 보스 사신이 나오는 스테이지인가(finalEvery의 배수). 이 스테이지는 일반 보스 대신 사신 하나만 나온다 */
export function isFinalStage(stage, rules = HORDE) {
  return rules.finalEvery > 0 && stageOf(stage) % rules.finalEvery === 0;
}

/** 보스 체력 배율: 3스테이지 약 0.85배, 5스테이지 1배, 25스테이지 약 3.1배, 50스테이지 약 7배, 100스테이지 약 19배 */
export function bossHpMul(stage) {
  const s = stageOf(stage);
  return 0.6 + 0.08 * s + 0.0012 * s * s;
}

/**
 * 이 스테이지에 나오는 공중 자폭 새 수(인원과 상관없다): 10의 배수 스테이지에만 10 1마리, 20 2마리, 30 3마리 …, 그 밖의 스테이지는 0.
 * 하드(birdEvery 5)는 5의 배수 스테이지마다 max(1, 스테이지/10)마리(5·10·15 1마리, 20·25 2마리 …), 이지(noAir)는 나오지 않는다
 */
export function birdsPerStage(stage, rules = HORDE) {
  const s = stageOf(stage);
  const D = difficultyOf(rules.difficulty);
  if (D.noAir) return 0;
  if (D.birdEvery) return s % D.birdEvery !== 0 ? 0 : Math.max(1, Math.floor(s / rules.birdEvery));
  return s < rules.birdFrom || s % rules.birdEvery !== 0 ? 0 : s / rules.birdEvery;
}

/**
 * 이 스테이지에 공중 자폭 새가 나오는 시각들(스테이지 시작부터 ms). 첫 새는 birdFirstMs, 그 뒤는 birdGapMs 간격이고
 * 스테이지가 끝나기 birdEndMs 전까지 다 나오도록 간격을 birdGapMinMs까지 줄인다
 */
export function birdTimes(stage, rules = HORDE) {
  const n = birdsPerStage(stage, rules);
  if (!n) return [];
  const room = rules.stageMs - rules.birdEndMs - rules.birdFirstMs;
  const gap = n > 1 ? Math.max(rules.birdGapMinMs, Math.min(rules.birdGapMs, room / (n - 1))) : 0;
  return Array.from({ length: n }, (_, i) => rules.birdFirstMs + i * gap);
}

/**
 * 이 스테이지에 나올 수 있는 좀비 종류와 비율. 새로 열린 종류는 처음 몇 스테이지 동안 비율을 조금 낮게 둔다.
 * 따로 내보내는 종류(scheduled, 공중 자폭 새)와 다른 난이도 전용 종류(difficulty, 하드의 독가스 좀비), 이지(noAir)의 날아다니는 종류는 넣지 않는다. → [{ type, weight }]
 */
export function zombieMix(stage, difficulty = 'normal') {
  const s = stageOf(stage);
  const out = [];
  for (const id of ZOMBIE_IDS) {
    const t = ZOMBIE_TYPES[id];
    if (s < t.from || t.scheduled || (t.difficulty && t.difficulty !== difficulty) || (t.flying && difficultyOf(difficulty).noAir)) continue;
    const ramp = Math.min(1, 0.4 + (s - t.from) * 0.15);
    // 워커는 뒤로 갈수록 덜 나온다(빠르고 단단한 종류가 늘어난다)
    const w = id === 'walker' ? Math.max(3, t.weight - (s - 1) * 0.12) : t.weight * ramp;
    out.push({ type: t, weight: w });
  }
  return out;
}

/** mulberry32: 같은 씨앗이면 모든 화면에서 같은 수열(카드 제안·스폰 순서 재현용) */
export function makeRng(seed) {
  let s = (Number(seed) >>> 0) || 1;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 문자열·숫자 여러 개 → 32비트 씨앗(FNV-1a) */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    h ^= 0x2c; h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 가중치 목록에서 하나 고르기. items = [{ weight, ... }] */
export function pickWeighted(items, rng) {
  let sum = 0;
  for (const it of items) sum += Math.max(0, it.weight || 0);
  if (!(sum > 0)) return items[0] || null;
  let r = rng() * sum;
  for (const it of items) {
    r -= Math.max(0, it.weight || 0);
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

/**
 * 이 모드의 무기 탄약. 일반 총은 예비 × 3, 예비가 무제한인 프리미엄 총은 탄창 2개 × 3, infiniteAmmo 무기(제우스의 번개)는 무제한.
 * → { mag, reserve } (칼·수류탄은 null)
 */
export function hordeAmmo(def, rules = HORDE) {
  if (!def || def.mag == null) return null;
  if (def.infiniteAmmo) return { mag: def.mag, reserve: Infinity };
  const base = Number.isFinite(def.reserve) ? def.reserve : def.mag * rules.premiumReserveMags;
  return { mag: def.mag, reserve: Math.round(base * rules.reserveMul) };
}

/** 스테이지 시간 표시 mm:ss */
export function fmtClock(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
