/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기의 방장 시뮬레이션. 스테이지 진행(준비 → 40초 스테이지가 이어짐. 시간 안에 다 잡으면 남은 1초당 경험치 1을 받고
 *          바로 다음 스테이지), 팀 경험치·레벨업, 증강 제안·선택(혼자면 고르는 동안 좀비·시간이 멈추고, 멀티는 고르는 사람만 무적이고 좀비도 노리지 않는다 ·
 *          20초 안에 안 고르면 무작위 · 고른 뒤 멀티 2초/혼자 3초 무적), 좀비 생성·길찾기·공격, 보스 스킬, 투사체·장판,
 *          피해 확정(맞은 뒤 0.1초 무적 · 밀려남), 검기 판정, 쓰러진 동료 살리기(멀티 · F 3초), 바닥 보급품(구급 상자·탄창·보스의 보물 상자),
 *          수류탄 증강(불길·빙결·분신), 스냅샷과 방장 이전 복원을 맡는다.
 *          연습장(혼자)과 멀티 방장이 같은 코드를 돈다.
 *          match.js와 같은 모양(start·tick·claimHit·claimExplosion·addPlayer·removePlayer·snapshot)이라 세션의 방장 루프를 그대로 쓴다.
 *          three.js·DOM에 의존하지 않는다.
 */
/**
 * const d = createHorde({ players: [{ id, name }], world, nav, spawns, getPositions, seed });
 * let ev = d.start();             // 준비(12초, 무기를 고르는 때) → 1스테이지
 * ev = d.tick(dtMs);               // 방장 루프. 안에서 30 Hz 고정 간격으로 나눠 돈다
 * ev = d.claimHit({ attackerId, victimId: 'z12', weaponId, part, dist, kind, count, shotId });
 * ev = d.claimExplosion({ attackerId, center, victims: [{ id: 'z3', dmg }] });
 * ev = d.cardAction(playerId, 'pick' | 'reroll', cardId?);
 * ev = d.claimLoot(playerId, lootId);   // 바닥 보급품(탄창·구급 상자·보물 상자) 줍기. 방장이 거리를 보고 확정한다
 * ev = d.reviveAction(playerId, targetId, on);   // (멀티) 쓰러진 동료 살리기. 화면이 F를 누르는 동안 0.3초마다 보내고, 떼면 on = false
 * const snap = d.snapshot();       // 화면(horde/client.js)이 applyHordeSnapshot으로 푼다
 *
 * 이벤트는 드문 일만 낸다(단계 전환·출격·쓰러짐·동료가 살림·보스·카드·레벨업·스테이지 클리어·밀려남·느려짐·보급품 줍기·끝). 좀비 위치·체력, 사람 체력,
 * 경험치, 폭발, 바닥 보급품, 불길·분신, 좀비에게 맞아 밀려남, 쓰러진 자리와 살리는 진행 같은 잦은 일은 스냅샷에 싣는다.
 * 세션의 이벤트는 3초 동안 스냅샷마다 다시 실리기 때문이다(SYNC_API.md 2절).
 * 좀비 전용 맵(o.gates)이면 좀비는 그 좀비 문에서만 나온다.
 */
import { moveCharacter, lineOfSight, getGroundY, raycastWorld, disableCollider, enableCollider } from '../../engine/physics.js';
import { breakableList, vehicleKind, normalizeTrain, trainSolids, setTrainSolids, trainShift, trainRideM, inTrainCar, trainOut, trainReturnAt } from '../../maps/collision.js';
import { PLAYER } from '../../core/consts.js';
import { getDef, explosionFalloff } from '../../weapons/defs.js';
import {
  HORDE, ZOMBIE_TYPES, zombieCount, hpMul, dmgMul, speedMul, spawnGapMs, spawnBurst, bossCount, isFinalStage, bossHpMul, birdTimes, hordeDifficulty, difficultyOf, autoRevives,
  zombieMix, makeRng, hashSeed, pickWeighted, LOOT_TYPES, rollDrop, rollChest, isChest, zombieXp, xpNeed, timeBonusXp, frostSlowMs
} from './rules.js';
import { playerPerks, perkMaxHp, makeOffer, encodeCards, cardById } from './cards.js';
import { normalizeTitleId } from '../../account/titles.js';
import { BOSSES, bossById, pickBosses, stageBoss, SKILL_KINDS, HAZARD_KINDS, PROJECTILE_KINDS } from './bosses.js';
import { BLAST_MUL, targetDamageMul, nadeDamage, zombieHitDamage } from './damage.js';
import {
  HORDE_SNAPSHOT_VERSION, HORDE_PHASES, PHASE_CODE, ZF, FIELD_KINDS, BOSS_CODE_BASE, CHEST_GRADE_CODE, zombieIdOf, isZombieId, propIdOf, applyHordeSnapshot, hordeSummary, YASUO_ULT_STRIKES, TRAIN_STATES
} from './wire.js';

const BOWLING_KNOCK = Object.freeze({ speed: 22, up: 25 });

const DECOY_PREFIX = '#d';        // 분신 표적 번호(사람 id와 겹치지 않게)
const DEAD_KEEP_MS = 1400;        // 쓰러진 좀비를 화면이 쓰러지는 모습을 그리도록 남겨 두는 시간
const FX_KEEP_MS = 700;           // 폭발 표시를 스냅샷에 남겨 두는 시간
const HURT_KEEP_MS = 900;         // 사람이 맞은 방향 표시를 남겨 두는 시간
const PLAYER_R = 0.35;
const EYE = 1.6;
const GUARD_COS = 0.34;           // 방패: 바라보는 방향에서 이 각(약 70°) 안의 공격만 막는다
const DODGE_CAP = 0.9;            // 회피 확률 상한
const REDUCE_CAP = 0.9;           // 받는 피해 감소(방어·방패를 합친 값) 상한
const GRAVITY_PULL_MS = 2600;     // 특이점포에 끌려가는 시간
const GRAVITY_PULL_SPEED = 13;    // 끌려가는 속도(m/s)
const KNOCK_MAX_MS = 2500;       // 밀려 날아가는 최대 시간(땅에 닿으면 바로 끝난다)
const KNOCK_BOSS = 0.3;          // 보스는 이만큼만 밀린다
const MELEE_SLACK = 2.2;          // 칼 주장 거리 여유(m, 지연 보간 몫)
const RANGE_SLACK = 1.15;
const TARGET_MS = 500;
const LOS_MS = 300;
const JUMP_GAP_MS = 1100;
// 막힌 좀비: 같은 자리(STUCK_STILL_M 안)에서 STUCK_RECYCLE_MS 넘게 벗어나지 못했고 노리는 사람과 STUCK_RECYCLE_M보다 멀면 좀비 문에서 다시 나온다.
// 사람에게 곧장 다가가는지가 아니라 움직였는지로 잰다: 멀리 돌아가는 길(지하철 계단 등)을 걷는 동안은 사람과 멀어져도 막힌 것이 아니다(요청 2026-12-03)
const STUCK_RECYCLE_MS = 15000;
const STUCK_RECYCLE_M = 20;
const STUCK_STILL_M = 1.5;
const GRAVITY = -12;
const PLAYER_GRAVITY = PLAYER.GRAVITY;
const FLY_HEIGHT = 1.25;        // 비행 좀비가 바닥에서 나올 때의 발 높이(바닥 위 m)
// 지하철(열차 맵)
const TRAIN_HIT_DMG = 10000;     // 들어오는 열차의 차체에 닿은 사람이 치이는 피해(닿지 않으면 다치지 않는다)
const BIG_SPAWN_SCALE = 1.1;     // 이보다 큰 좀비·보스·나는 적은 열차 안(문 높이 2 m)이 아니라 열차 문 앞 승강장에서 나온다
// 습격: 문이 닫힌 열차 칸 안에 사람이 타고 있으면 그 칸 양 끝(연결 통로 문)에서 gapMs마다 한 마리씩 쏟아진다. 소환수로 쳐서 스테이지 전체 수·처치 수에 들지 않는다(살아 있는 동안 스테이지는 끝나지 않는다).
// 문이 다 닫힌 뒤 holdMs 동안 서서 쏟아 내고 사람을 태운 채 떠난다(떠나는 동안에도 쏟아진다, 요청 2026-12-03)
const AMBUSH = Object.freeze({ gapMs: 250, cap: 48, hpMul: 1.5, dmgMul: 2, holdMs: 3000, types: Object.freeze(['runner', 'runner', 'walker', 'crawler']) });
const FLY_CRUISE = 5;           // 비행 좀비는 노리는 사람의 발보다 이만큼 높이 떠서 난다(지붕·차 위를 곧장 넘는다)
const FLY_CLIMB = 3.5;          // 오르내리는 속도(m/s)
const FLY_BODY = 1.4;           // 비행 좀비 몸 높이(천장과 띄우는 값)
const FLY_NAV_MS = 2500;        // 곧장 날다 막히면 이 시간 동안 바닥 길찾기 방향을 빌린다
const BIRD_BODY = 1.2;          // 자폭 새 몸 가운데 높이(발에서, ·크기 배율). 화면의 새 몸과 서 있는 좀비 몸통 히트박스 높이
const ROAM_CHECK_MS = 400;      // 원거리 적이 돌아다니다 막혔는지 보는 간격
const BOSS_BURN_MS = 5000;     // 40스테이지부터 보스에게 맞으면 5초 화상(초당 4 피해)
const BOSS_BURN_TICK_MS = 1000;
const BOSS_BURN_DAMAGE = 4;
const BOSS_STUN_MS = 2000;     // 50스테이지부터 보스에게 맞으면 2초 기절·띄우기
const BOSS_STUN_UP = 8;
// 보스 도약은 사람이 달리는 쪽으로 '살짝'만 앞질러 착지점을 잡는다(요청 2026-12-03): 지금 속도로 LEAP_LEAD_SEC초 갈 거리, 최대 LEAP_LEAD_MAX m.
// 착지점은 예고를 시작할 때 한 번 정하고 화면은 그 자리에 점점 커지는 빨간 원을 그린다 → 보고 비켜설 수 있다
const LEAP_LEAD_SEC = 0.5;
const LEAP_LEAD_MAX = 3;
const HOP_MIN_UP = 1.3;        // 러너가 뛰어오르는 높이 차이의 최소값(m). 이보다 낮은 턱은 걸어서·점프로 오른다
const HOP_ARC = 2.2;           // 뛰어오를 때 출발점과 내려설 자리를 잇는 직선보다 가운데에서 더 솟는 높이(m). 벽 앞에서 뛰어도 위 모서리를 넘는다
const VEL_MAX = 12;            // 사람 속도 추정의 상한(m/s). 부활·끌려감 같은 순간 이동이 튀지 않게
const NADE_RADIUS = (getDef('gr_frag') && getDef('gr_frag').explosion && getDef('gr_frag').explosion.radius) || 5;
// 어느 검사의 검: 적중과 관계없이 세 번째 공격에 회오리가 나간다.
// 회오리는 맞은 좀비를 띄우고 잠깐 묶는다. 보스에 닿으면 그 보스 뒤 공중으로 옮겨 2초 무적 · 공중 연타(칼 찌르기 피해 합계 10배) 뒤 착지
const YASUO_STACK_MS = 10000;
const YASUO_TORNADO_SPEED = 16;    // 회오리가 나아가는 속도(m/s)
const YASUO_TORNADO_RANGE = 14;    // 회오리가 가는 거리(m)
const YASUO_TORNADO_RADIUS = 1.1;  // 회오리가 맞히는 반지름(m, 좀비 몸 반지름을 더한다)
const YASUO_ULT_MS = 2000;         // 공중 연타 시간(그동안 무적, 보스는 묶인다)
const YASUO_ULT_COOLDOWN_MS = 60000;   // 공중 연타를 다시 쓰기까지(요청 2026-12-03). 그동안 회오리는 보스에게 보통 피해만 준다
const YASUO_ULT_AOE_R = 6;         // 공중 연타 칼날 폭풍: 보스 둘레 이 반지름(m) 안의 다른 좀비도 타격마다 함께 벤다

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
const cm = (v) => Math.round(num(v) * 100);
const hyp2 = (dx, dz) => Math.sqrt(dx * dx + dz * dz);
function pos3(p) {
  if (!p) return null;
  if (Array.isArray(p)) return Number.isFinite(+p[0]) && Number.isFinite(+p[2]) ? [+p[0], num(p[1]), +p[2]] : null;
  return Number.isFinite(+p.x) && Number.isFinite(+p.z) ? [+p.x, num(p.y), +p.z] : null;
}
const zid = (n) => 'z' + n;
/** 공중 자폭 새·사신의 해골 유도탄(정한 사람에게만 날아가 터진다. 스테이지의 남은 좀비 수·클리어에 넣지 않는다) */
const isBird = (Z) => !!(Z && Z.t && Z.t.kamikaze);
/** 최종 보스(사신) 정의. 50스테이지마다 홀로 나온다 */
const FINAL_BOSS = BOSSES.find((b) => b.final) || null;
/** 원거리 공격(일반 좀비 표·보스 표의 ranged). 없으면 null */
const rangedOf = (Z) => (Z.t ? Z.t.ranged : Z.boss ? Z.boss.ranged : null) || null;

/**
 * @param {object} o
 * @param {Array<{id,name}>} o.players
 * @param {object} o.world      맵 충돌 월드(maps/collision.js · core 맵의 .world)
 * @param {object} o.nav        navgrid(buildNavGrid). flowField·flowStep·randomPoint·nearestWalkable을 쓴다
 * @param {object} o.spawns     맵 스폰 { owner:[{x,y,z,rotY}], charterer:[...], ffa?:[...] }
 * @param {() => object} o.getPositions  살아 있는 사람 발 위치 { id: {x,y,z} | [x,y,z] }
 * @param {number} [o.seed]
 * @param {object} [o.rules]    HORDE 덮어쓰기(시험용: 짧은 준비·카드 시간)
 * @param {number} [o.startStage=1]  시험용: 이 스테이지부터
 * @param {Array<{x,y,z}>} [o.gates]  좀비 문(좀비 전용 맵의 spawns.charterer, 바닥 높이 y 포함). 주면 좀비는 여기서만 나온다
 * @param {Array<object>} [o.wire]  가시 철조망 상자(maps/collision.js hordeWire). 안에 선 사람은 0.5초마다 dps × 피해 배율로 닳는다
 * @param {object} [o.train]  열차(maps/collision.js hordeTrain, 지하철). 있으면 좀비는 열차가 서서 문이 열린 동안에만 좀비 문으로 나온다
 * @param {object} [o.sky]    하늘 입구(maps/collision.js hordeSky, 지하철 2층의 무너진 천장). 가장 높은 사람이 floor 층에 있으면 하늘을 나는 적은 구멍 위 하늘에서 나온다
 */
export function createHorde(o = {}) {
  const R = Object.freeze({ ...HORDE, ...(o.rules || {}) });
  // 난이도: 배율 표(rules.js HORDE_DIFFICULTY). 하드는 좀비 점프 높이 ×jump(속도는 √배)
  const DIFF_ID = hordeDifficulty(R.difficulty);
  const DIF = difficultyOf(DIFF_ID);
  const Z_JUMP_V = DIF.jump !== 1 ? PLAYER.JUMP_V * Math.sqrt(DIF.jump) : undefined;
  const world = o.world || null;
  const nav = o.nav || null;
  const spawns = o.spawns || {};
  const gates = (Array.isArray(o.gates) ? o.gates : [])
    .filter((g) => g && Number.isFinite(+g.x) && Number.isFinite(+g.z))
    .map((g) => [+g.x, Number.isFinite(+g.y) ? +g.y : NaN, +g.z]);
  const wire = Array.isArray(o.wire) ? o.wire : [];
  // 열차(지하철): 시험이 준 날것도 칸·차체 반폭·객실 바닥·드나드는 거리를 채운 모양으로 맞춘다. 객실·스크린 도어 문간 충돌체는 열차 단계에 맞춰 켜고 끈다
  const train = o.train && typeof o.train === 'object' ? normalizeTrain(o.train) : null;
  const trainParts = train && world ? trainSolids(world.colliders) : null;
  const trainCars = train ? train.tracks.flatMap((tk, ti) => train.cars.map((c) => ({ a: c.a, b: c.b, z: tk.z, ti }))) : [];
  const sky = o.sky && Array.isArray(o.sky.holes) && o.sky.holes.length ? o.sky : null;
  const getPositions = typeof o.getPositions === 'function' ? o.getPositions : () => ({});
  const seed = (num(o.seed, 0) >>> 0) || ((Math.random() * 4294967296) >>> 0) || 1;
  const rng = makeRng(hashSeed(seed, 'run'));
  const STEP_MS = 1000 / R.simHz;

  const S = {
    phase: 'warmup', stage: Math.max(0, (num(o.startStage, 1) | 0) - 1), firstStage: Math.max(1, num(o.startStage, 1) | 0), clock: 0, phaseEnd: 0, startedAt: null, endedAt: null,
    queue: [], spawnAt: 0, total: 0, killedStage: 0, nextZ: 1, nextFx: 1, nextProj: 1, nextHaz: 1, nextLoot: 1, nextField: 1, nextDecoy: 1,
    birdAt: [],                       // 이번 스테이지에 공중 자폭 새가 나올 시각(앞이 빠르다)
    // 열차(train이 있는 맵): state = gone(없음) · arrive(들어오는 중) · open(서서 문을 열었다, 좀비가 나온다) · close(문을 닫는 중) · depart(떠나는 중),
    // at = 그 단계에 들어간 시각, emptyAt = 열린 채로 나올 좀비가 다 나온 시각
    train: { state: 'gone', at: 0, emptyAt: null },
    flowAt: -Infinity, flowOk: false, recentBosses: [], over: null, disposed: false,
    poisonNext: 0,                    // 중독(핵심 연구원): 다음 중독 피해 시각(0 = 중독 보스가 없다)
    // 스테이지 시간(stageEnd = 끝나는 시각). 증강을 고르는 동안은 시계(clock)가 멈추므로 남은 시간도 그대로다
    stageEnd: 0, cardsLeft: 0, offerRound: 0,
    // 팀 경험치: level 1에서 시작, xp = 이번 레벨에서 모은 양, xpTotal = 판 전체
    level: 1, xp: 0, xpTotal: 0,
    tickAt: 0,                        // 마지막 tick()이 시작한 시각(살리기 신호 끊김을 잰다)
    ambushAt: 0                       // 지하철 습격: 다음 습격 좀비가 나올 수 있는 시각
  };
  const zombies = new Map();          // 번호 → 좀비
  const loot = new Map();             // 번호 → 바닥 보급품 { id, kind, x, y, z, until }
  const decoys = new Map();           // '#d번호' → 분신 { id, n, owner, pos, hp, maxHp, until, alive, decoy: true }
  const fields = [];                  // 사람이 만든 장판(화염 수류탄 불길) { id, kind, x, y, z, r, until, ms, dps, owner, tick }
  const players = new Map();          // id → 사람
  const projectiles = [];
  const hazards = [];
  const fxList = [];                  // { id, kind, x, y, z, r, at }
  const shotCounts = new Map();       // 사수 → { shotId, n } (관통 순서)
  const waveCounts = new Map();       // 사수 → Map(검기 shotId → 맞힌 수). 최근 검기 몇 개만 기억한다
  const yasuoTornadoes = [];          // 방장 판정 회오리 { owner, pos, dir, left, hit }
  // 부술 수 있는 물건(맵 solids의 breakable: 자판기·유리·탈것). 번호 = breakableList 차례(화면의 맵과 같다). 유리는 체력이 R.glassHp이고 금이 세 단계로 번진다(스냅샷 bc).
  // 탈것(vehicle = 'car' 승용차 · 'bus' 버스)은 R.vehicles[종류].hp: 불이 붙으면 boomAt에 터지고(스냅샷 bf), 터지면 잿더미로 남는다(broken이지만 충돌체는 그대로).
  // by = 마지막으로 깎은 사람(폭발 처치를 그 사람 몫으로). 새 판은 모두 성한 채 시작한다(같은 월드를 쓰는 혼자·방장 화면에서 전 판이 끈 충돌체도 되살린다)
  const props = (world ? breakableList(world.colliders) : []).map((b, i) => {
    const vehicle = R.vehicles && R.vehicles[vehicleKind(b.id)] ? vehicleKind(b.id) : null;
    const max = vehicle ? R.vehicles[vehicle].hp : b.mat === 'glass' ? R.glassHp : R.propHp;
    return { i, b, hp: max, max, broken: false, vehicle, boomAt: 0, by: null };
  });
  /** 금 단계 0~3(성하면 0, 깨진 것도 0): 잃은 체력의 1/3마다 한 단계 */
  const crackOf = (pr) => (pr.broken || pr.hp >= pr.max ? 0 : Math.min(3, Math.ceil((1 - pr.hp / pr.max) * 3)));
  for (const pr of props) for (const c of pr.b.colliders) { c.broken = false; enableCollider(c); }
  setTrainSolids(trainParts, S.train.state);   // 새 판은 열차가 없는 채 시작한다(같은 월드를 쓰는 화면의 전 판 상태도 되돌린다)

  const revives = new Map();          // 쓰러진 사람 id → { by: 살리는 사람 id, ms: 누른 시간, seen: 마지막 신호 시각 } (멀티)
  let acc = 0;

  /* ------------------------------------------------------------------ 사람 */
  function makePlayer(p) {
    const id = String(p.id);
    const ttl = normalizeTitleId(p.ttl);   // 장착한 칭호 id(이름표 [칭호], 좀비 피해 보너스 titleZombieDmg)
    const P = {
      id, name: String(p.name || id).slice(0, 24), ttl, connected: true, alive: false, spawned: false,
      hp: R.baseHp, maxHp: R.baseHp, shield: 0, cards: [], perks: playerPerks([], ttl),
      kills: 0, heads: 0, bossKills: 0, damage: 0, downs: 0,
      offer: null, picked: false, secondUsed: false, regenAcc: 0, hurtAt: -Infinity, hurtFrom: null, pos: null,
      picks: 0, chestQueue: [],       // 고를 증강 수(레벨업은 모두, 보물 상자는 주운 사람), 그중 보물 상자 몫의 등급 차례('rare'·'epic'·'legend')
      offerUntil: 0, invulnUntil: 0,  // 이 제안의 마감 시각(멀티), 증강을 고른 뒤 무적이 끝나는 시각
      hitUntil: 0,                    // 맞은 뒤 무적이 끝나는 시각(HORDE.hitInvulnMs + 증강 '반사 신경')
      burnUntil: 0, burnNext: 0, noHealUntil: 0, // 보스 화상·마녀 저주 회복 금지(방장 이전에도 남긴다)
      fields: new Map(),              // 하드 장판 디버프: 장판 종류 번호 → { until, dps, slow, tick, slowAt }(벗어난 뒤에도 DIF.fieldLingerMs 동안, lingerField)
      vel: [0, 0, 0], movedAt: 0,     // 위치가 바뀐 간격으로 잰 수평 속도(m/s)와 마지막으로 움직인 시각. 보스 도약·침이 앞질러 노린다
      knockSeq: 0, knockAt: -Infinity, knockV: null,   // 좀비에게 맞아 밀려남: 번호, 시각, 속도 [x, y, z](m/s). 스냅샷에 knockKeepMs 동안 싣는다
      grabUntil: 0,
      downPos: null, downAt: 0,       // 쓰러진 자리 [x, y, z]와 시각(멀티에서 동료가 여기서 살린다)
      yasuoHits: 0, yasuoExpires: 0, yasuoSwing: null, yasuoLastAt: -Infinity, yasuoLastShot: 0, yasuoUlt: null, yasuoUltReadyAt: 0,
      rushUntil: 0,                   // 탄약 폭주(증강): 이 시각까지 탄이 줄지 않고 연사 2배(화면이 스냅샷의 남은 ms로 건다)
      joinedStage: S.stage
    };
    return P;
  }
  for (const p of Array.isArray(o.players) ? o.players : []) if (p && p.id != null) players.set(String(p.id), makePlayer(p));
  const connected = () => [...players.values()].filter((P) => P.connected);
  const aliveList = () => [...players.values()].filter((P) => P.connected && P.alive);
  /** 이 자리에서 가장 가까운 살아 있는 사람 id(없으면 null) */
  function nearestAlive(pos) {
    let best = null, bd = Infinity;
    for (const P of aliveList()) {
      if (!P.pos) continue;
      const d = Math.hypot(P.pos[0] - pos[0], P.pos[1] - pos[1], P.pos[2] - pos[2]);
      if (d < bd) { bd = d; best = P.id; }
    }
    return best;
  }
  function refreshStats(P) {
    const before = P.maxHp;
    P.perks = playerPerks(P.cards, P.ttl);
    P.maxHp = perkMaxHp(P.perks, R.baseHp);
    if (P.maxHp < before) P.hp = Math.min(P.hp, P.maxHp);
  }
  function healPlayer(P, amount, medLoot) {
    if (!P.alive || !(amount > 0)) return 0;
    if (P.noHealUntil > S.clock) return 0;   // 마녀 저주: 어떤 회복도 받지 않는다
    // 산성·화염·거미줄·냉각 등 장판 안에 서 있거나(하드는 장판 디버프가 남은 동안도) 회복량은 절반. 겹쳐도 한 번만 줄인다
    if (hasFieldDebuff(P)) amount *= 0.5;
    else if (P.pos) for (const h of hazards) {
      if (S.clock < h.until && hyp2(P.pos[0] - h.x, P.pos[2] - h.z) <= h.r && Math.abs(P.pos[1] - h.y) < 1.2) { amount *= 0.5; break; }
    }
    const before = P.hp;
    P.hp = Math.min(P.maxHp, P.hp + amount);
    const healed = P.hp - before;
    // 구급 상자는 구급 키트 증강(medHeal)이 있을 때만 장판 감소 후 남은 초과 회복의 절반을 보호막으로 바꾼다(요청 2026-12-03)
    if (medLoot && P.perks.medHeal > 0) {
      const shield = Math.max(0, amount - healed) * 0.5;
      P.shield += shield;
      if (shield > 0) medLoot.shield = shield;
    }
    return healed;
  }

  /** 사람 위치(세션·연습장이 준다)를 읽어 둔다. 모르는 사람은 마지막 자리를 쓴다. 쓰러져 기어 다니는 사람(멀티)은 쓰러진 자리만 옮긴다 */
  function readPositions() {
    let raw = null;
    try { raw = getPositions() || {}; } catch (e) { raw = {}; }
    for (const P of players.values()) {
      const r = raw[P.id];
      const p = pos3(r);
      if (!P.alive) {
        // 동료는 옮겨진 쓰러진 자리에서 살린다(스냅샷 r[23]도 이 자리를 싣는다)
        if (p && P.downPos && P.connected && S.phase === 'wave') P.downPos = p;
        continue;
      }
      // 사슬 회수와 공중 연타 중에는 방장이 위치를 정한다.
      if (p && !P.yasuoUlt && S.clock > P.grabUntil) { trackVelocity(P, p); P.pos = p; }
      // 방패(바라보는 방향·든 무기 슬롯)와 공중 강타(점프 중)가 읽는다. 모르면 비워 둔다(방패는 쓰이지 않는다)
      if (p && r && !Array.isArray(r)) {
        P.yaw = Number.isFinite(+r.yaw) ? +r.yaw : null;
        P.slot = Number.isFinite(+r.slot) ? +r.slot : null;
        P.air = r.air === true;
      }
    }
  }
  /** 원격 위치는 띄엄띄엄 오므로 바뀐 때만 그 간격으로 속도를 잰다. 0.3초 넘게 그대로면 멈춘 것으로 본다 */
  function trackVelocity(P, p) {
    const q = P.pos;
    if (q && (p[0] !== q[0] || p[2] !== q[2])) {
      const dt = (S.clock - P.movedAt) / 1000;
      if (dt > 0 && dt <= 0.3) {
        let vx = (p[0] - q[0]) / dt, vz = (p[2] - q[2]) / dt;
        const sp = hyp2(vx, vz);
        if (sp > VEL_MAX) { vx *= VEL_MAX / sp; vz *= VEL_MAX / sp; }
        P.vel[0] += (vx - P.vel[0]) * 0.5; P.vel[2] += (vz - P.vel[2]) * 0.5;
      }
      P.movedAt = S.clock;
    } else if (S.clock - P.movedAt > 300) P.vel[0] = P.vel[2] = 0;
  }

  /** 사람 스폰 자리(블루 진영 스폰을 돌아가며) */
  function playerSpawn(i) {
    const list = (spawns.owner && spawns.owner.length ? spawns.owner : spawns.ffa && spawns.ffa.length ? spawns.ffa : spawns.charterer) || [];
    const extra = spawns.extra && Array.isArray(spawns.extra.owner) ? spawns.extra.owner : [];
    const all = list.concat(extra);
    const sp = all.length ? all[i % all.length] : { x: 0, z: 0, rotY: 0 };
    return { x: num(sp.x), y: Number.isFinite(sp.y) ? sp.y : undefined, z: num(sp.z), rotY: num(sp.rotY) };
  }
  function spawnPlayer(P, i, ev, hpFrac = 1) {
    P.alive = true;
    P.spawned = true;
    P.hp = Math.max(1, Math.round(P.maxHp * hpFrac));
    P.hurtFrom = null;
    P.hitUntil = 0;
    P.burnUntil = P.burnNext = P.noHealUntil = 0;
    P.fields.clear();
    P.downPos = null;
    P.grabUntil = 0;
    P.yasuoHits = 0; P.yasuoExpires = 0; P.yasuoSwing = null; P.yasuoUlt = null;
    P.yasuoLastAt = -Infinity; P.yasuoLastShot = 0;
    revives.delete(P.id);
    const sp = playerSpawn(i);
    P.pos = [sp.x, num(sp.y), sp.z];
    ev.push({ type: 'spawn', id: P.id, spawn: sp, hp: P.hp, maxHp: P.maxHp });
  }

  /* ------------------------------------------------------------------ 단계 */
  function setPhase(phase, ms, ev, extra) {
    S.phase = phase;
    S.phaseEnd = ms > 0 ? S.clock + ms : 0;
    ev.push({ type: 'phase', phase, stage: S.stage, ms: ms > 0 ? Math.round(ms) : 0, ...(extra || {}) });
  }

  function start() {
    if (S.phase !== 'warmup' || S.disposed) return [];
    const ev = [];
    let i = 0;
    for (const P of players.values()) if (P.connected) spawnPlayer(P, i++, ev);
    if (!i) return [{ type: 'reject', reason: 'need_players' }];
    setPhase('prep', R.prepMs, ev, { next: S.stage + 1 });
    return ev;
  }

  function buildQueue(stage) {
    const q = [];
    // 최종 보스 스테이지(50의 배수)는 일반 보스 대신 사신 하나(이지는 사신이 없어 보통 스테이지). 난이도에 고정된 보스는 그 스테이지에 나온다:
    // 홀로 나오는 보스(하드 36스테이지 암흑 군주·70스테이지 전설의 용)는 일반 보스 대신, extra 보스(하드 15스테이지 핵심 연구원)는 일반 보스와 함께
    const final = FINAL_BOSS && !DIF.noFinal && isFinalStage(stage, R);
    const fixed = final ? null : stageBoss(stage, DIFF_ID);
    const nb = final || (fixed && !fixed.extra) ? 0 : bossCount(stage, R);
    const mix = zombieMix(stage, DIFF_ID);
    // 좀비 수·체력은 인원과 상관없이 혼자 할 때와 같다(요청 2026-12-02)
    let n = zombieCount(stage);
    if (final || fixed || nb) n = Math.round(n * 0.5);
    if (final) q.push({ boss: FINAL_BOSS.id });
    if (fixed) q.push({ boss: fixed.id });
    if (nb) {
      const ids = pickBosses(nb, rng, S.recentBosses, { noFlying: DIF.noAir, difficulty: DIFF_ID });
      S.recentBosses = ids.concat(S.recentBosses).slice(0, 10);
      for (const id of ids) q.push({ boss: id });
    }
    for (let k = 0; k < n; k++) q.push({ type: pickWeighted(mix, rng).type.id });
    return q;
  }

  /** 다음 스테이지: 스테이지 번호를 올리고 새 좀비 줄을 세운다. 지난 스테이지에서 아직 안 나온 좀비는 버리고, 살아 있는 좀비는 남는다(자폭 새는 사라진다) */
  function beginStage(ev) {
    S.stage += 1;
    S.queue = buildQueue(S.stage);
    S.total = S.queue.length;
    S.killedStage = 0;
    S.spawnAt = S.clock + 900;
    trainArrive();
    S.stageEnd = S.clock + R.stageMs;
    S.birdAt = birdTimes(S.stage, R).map((ms) => S.clock + ms);
    for (const Z of zombies.values()) if (isBird(Z) && Z.state !== 'dead') vanishBird(Z);
    if (S.startedAt == null) S.startedAt = S.clock;
    yasuoTornadoes.length = 0;
    for (const P of players.values()) {
      P.secondUsed = false;
      if (P.yasuoUlt) landYasuo(P, ev);
      P.yasuoHits = 0; P.yasuoExpires = 0; P.yasuoSwing = null;
    }
    const bosses = S.queue.filter((x) => x.boss).map((x) => { const b = bossById(x.boss); return { id: b.id, name: b.name, icon: b.icon, final: !!b.final, ...(b.veil ? { veil: b.veil } : {}), ...(b.epic ? { epic: true } : {}) }; });
    setPhase('wave', 0, ev, { count: S.total, bosses, stageMs: R.stageMs });
    if (bosses.length) ev.push({ type: 'boss', stage: S.stage, bosses });
  }

  /** 스테이지가 넘어갈 때: 쓰러진 사람의 자동 부활은 난이도를 따른다(이지 늘, 노말 30스테이지 전까지, 하드 안 함, rules.js autoRevives). 처음 합류한 사람은 다음 스테이지에 나온다 */
  function nextStage(ev) {
    let i = 0;
    for (const P of players.values()) {
      if (!P.connected) continue;
      if (!P.alive) {
        if (!P.spawned || autoRevives(S.stage + 1, DIFF_ID, R.noAutoReviveStage)) spawnPlayer(P, i, ev, R.reviveHpFrac);
      } else if (P.perks.stageHeal > 0) healPlayer(P, P.maxHp * P.perks.stageHeal);
      // 보호막 증강: 스테이지가 시작할 때 남은 보호막이 증강 값보다 적으면 그 값까지 채운다(더하지 않는다)
      if (P.alive) P.shield = Math.max(P.shield, Math.round(P.perks.shield || 0));
      i++;
    }
    revives.clear();
    beginStage(ev);
  }

  /** 시간 안에 다 잡았다: 남은 시간 1초당 경험치 1, 체력 회복, 바로 다음 스테이지 */
  function clearStage(ev) {
    const leftMs = Math.max(0, S.stageEnd - S.clock);
    const bonus = timeBonusXp(leftMs, R);
    for (const P of players.values()) if (P.alive) healPlayer(P, P.maxHp * R.clearHealFrac);
    projectiles.length = 0;
    hazards.length = 0;
    ev.push({ type: 'clear', stage: S.stage, leftMs: Math.round(leftMs), bonus });
    if (bonus > 0) addXp(bonus, ev);
    nextStage(ev);
  }

  /** 스테이지 시간이 다 됐다: 남은 좀비를 둔 채 다음 스테이지 */
  function timeUp(ev) {
    let alive = 0;
    for (const Z of zombies.values()) if (Z.state !== 'dead' && !isBird(Z)) alive++;
    ev.push({ type: 'timeup', stage: S.stage, left: alive });
    nextStage(ev);
  }

  /* ------------------------------------------------------------------ 경험치 · 증강 */
  /** 팀 경험치. 차면 레벨이 오르고 접속한 모두가 증강 하나씩을 받는다(여러 레벨이 한꺼번에 오르면 그만큼) */
  function addXp(n, ev) {
    if (!(n > 0) || S.phase === 'over') return;
    S.xp += n;
    S.xpTotal += n;
    let ups = 0;
    while (S.xp >= xpNeed(S.level, R)) { S.xp -= xpNeed(S.level, R); S.level++; ups++; }
    if (!ups) return;
    for (const P of players.values()) if (P.connected) P.picks += ups;
    ev.push({ type: 'levelUp', level: S.level, ups });
  }

  /** 증강 제안 하나를 만든다. 보물 상자 몫이 남아 있으면 그 상자의 등급(chest = 'rare'·'epic'·'legend') 이상만 */
  function giveOffer(P) {
    const count = 3 + Math.round(P.perks.offers || 0);
    const chest = P.chestQueue.length ? P.chestQueue[0] : null;
    S.offerRound++;
    P.offer = {
      cards: makeOffer({ seed, playerId: P.id, stage: Math.max(1, S.stage), roll: 0, round: S.offerRound, taken: P.cards, count, minTier: chest, difficulty: DIFF_ID }),
      roll: 0, round: S.offerRound, rerolls: 1 + Math.round(P.perks.rerolls || 0), count, chest
    };
    P.picked = false;
    P.offerUntil = S.clock + R.cardMs;
    S.flowAt = -Infinity;            // 고르는 사람은 좀비가 노리지 않으므로 길찾기를 바로 다시
  }

  /** 제안 중 하나를 무작위로(시간이 다 됐을 때) */
  const randomCard = (P) => P.offer.cards[Math.floor(rng() * P.offer.cards.length)];

  /** 증강을 고르는 중이거나 고른 직후라 무적인가(동료가 살려 일어난 직후도) */
  const invulnerable = (P) => !!(P && (P.offer || P.yasuoUlt || S.clock < P.invulnUntil));

  /** 좀비가 노릴 수 있는가: 살아 있고 자리를 알며, 증강을 고르는 중이 아니다(멀티에서 고르는 사람은 좀비가 쫓지 않는다). 분신도 같은 검사를 쓴다 */
  const targetable = (T) => !!(T && T.alive && T.pos && !T.offer);

  /** 고를 증강이 남은 사람이 있는가 */
  function anyOffers() {
    for (const P of players.values()) if (P.connected && (P.offer || P.picks > 0)) return true;
    return false;
  }
  const allPicked = () => !anyOffers();

  /**
   * 고를 증강이 생겼으면 제안을 준다.
   * 혼자(pauseOnCards): 웨이브를 멈추고 증강 고르기로 간다(좀비·스테이지 시간·보급품 시간이 모두 멈춘다).
   * 멀티: 멈추지 않는다. 제안을 받은 사람은 고르는 동안 무적이고, cardMs 안에 안 고르면 무작위로 받는다
   */
  function maybeCards(ev) {
    if (S.phase !== 'wave' || !anyOffers()) return;
    if (!R.pauseOnCards) {
      for (const P of players.values()) if (P.connected && P.picks > 0 && !P.offer) { giveOffer(P); ev.push({ type: 'offer', id: P.id, chest: !!P.offer.chest }); }
      return;
    }
    let chest = false, level = false;
    for (const P of players.values()) {
      if (!P.connected) continue;
      if (P.picks > 0 && !P.offer) giveOffer(P);
      if (P.offer) { if (P.offer.chest) chest = true; else level = true; }
    }
    S.cardsLeft = R.cardMs;
    setPhase('cards', 0, ev, { level: S.level, why: level && chest ? 'both' : chest ? 'chest' : 'level' });
  }

  /** (혼자) 증강 고르기 끝: 시간이 다 됐으면 남은 증강은 제안 중 무작위로 받고, 멈췄던 웨이브를 잇는다 */
  function endCards(ev) {
    for (const P of players.values()) {
      if (!P.connected) { P.offer = null; continue; }
      let guard = 0;
      while ((P.offer || P.picks > 0) && guard++ < 50) {
        if (!P.offer) giveOffer(P);
        if (!P.offer.cards.length) { P.offer = null; P.picks = 0; P.chestQueue.length = 0; break; }
        takeOffered(P, randomCard(P), ev, true);
      }
    }
    setPhase('wave', 0, ev, { resumed: true, stageLeftMs: Math.max(0, Math.round(S.stageEnd - S.clock)) });
  }

  /** (멀티) 마감이 지난 제안은 무작위로 받는다 */
  function expireOffers(ev) {
    for (const P of players.values()) {
      if (!P.offer || S.clock < P.offerUntil) continue;
      if (!P.connected || !P.offer.cards.length) { P.offer = null; P.picks = 0; P.chestQueue.length = 0; continue; }
      takeOffered(P, randomCard(P), ev, true);
      if (P.offer) ev.push({ type: 'offer', id: P.id, chest: !!P.offer.chest });
    }
  }

  function gameOver(ev, reason) {
    if (S.phase === 'over') return;
    S.endedAt = S.clock;
    S.over = {
      stage: S.stage, reason, ms: Math.round(S.clock - (S.startedAt == null ? S.clock : S.startedAt)),
      // 이 판에서 실제로 깬 스테이지 수(시험용으로 중간 스테이지부터 시작했으면 그 앞은 세지 않는다 → 보상도 없다)
      cleared: Math.max(0, S.stage - S.firstStage)
    };
    zombies.clear();
    yasuoTornadoes.length = 0;
    for (const P of players.values()) { P.yasuoHits = 0; P.yasuoExpires = 0; P.yasuoSwing = null; P.yasuoUlt = null; }
    projectiles.length = 0;
    hazards.length = 0;
    revives.clear();
    setPhase('over', R.gameOverMs, ev, { ...S.over });
    ev.push({ type: 'over', ...S.over });
  }

  /* ------------------------------------------------------------------ 카드 */
  function takeCard(P, cardId, ev, auto) {
    const c = cardById(cardId);
    if (!c) return false;
    const beforeMax = P.maxHp;
    P.cards.push(c.id);
    refreshStats(P);
    const inst = c.instant || {};
    if (P.alive) {
      if (inst.heal) healPlayer(P, inst.heal);
      if (inst.healPct) healPlayer(P, P.maxHp * inst.healPct);
      if (inst.shield) P.shield += inst.shield;   // 응급 처치: 고른 순간 보호막을 더한다(스테이지 시작의 채우기는 더 큰 값을 남긴다)
      // 최대 체력이 늘면 늘어난 만큼 함께 차오른다(체력 카드가 아니어도)
      if (P.maxHp > beforeMax && !inst.heal) healPlayer(P, P.maxHp - beforeMax);
    } else if (P.maxHp > beforeMax) P.hp = Math.min(P.maxHp, P.hp + (P.maxHp - beforeMax));
    P.picked = true;
    P.offer = null;
    S.flowAt = -Infinity;            // 다 고른 사람을 좀비가 다시 노린다
    ev.push({ type: 'card', id: P.id, card: c.id, auto: !!auto });
    return true;
  }

  /** 제안된 증강을 받는다: 남은 몫을 줄이고, 아직 남았으면 다음 제안을 바로 준다 */
  function takeOffered(P, cardId, ev, auto) {
    const chest = !!(P.offer && P.offer.chest);
    if (!takeCard(P, cardId, ev, auto)) { P.offer = null; return false; }
    P.picks = Math.max(0, P.picks - 1);
    if (chest) P.chestQueue.shift();
    // 고른 직후 멀티는 2초, 혼자는 3초 무적(멀티는 고르는 동안에도 무적이었다)
    P.invulnUntil = S.clock + R.pickInvulnMs;
    if (P.picks > 0) giveOffer(P);
    return true;
  }

  /** 증강 고르기·다시 뽑기. act = 'pick' | 'reroll' */
  function cardAction(id, act, cardId) {
    const P = players.get(String(id));
    if (S.phase === 'over' || !P || !P.connected || !P.offer || P.picked) return [{ type: 'reject', reason: 'not_offered', id }];
    const ev = [];
    if (act === 'reroll') {
      if (P.offer.rerolls <= 0) return [{ type: 'reject', reason: 'no_reroll', id }];
      const roll = P.offer.roll + 1;
      const cards = makeOffer({ seed, playerId: P.id, stage: Math.max(1, S.stage), roll, round: P.offer.round, taken: P.cards, count: P.offer.count, exclude: P.offer.cards, minTier: P.offer.chest, difficulty: DIFF_ID });
      P.offer = { ...P.offer, cards: cards.length ? cards : P.offer.cards, roll, rerolls: P.offer.rerolls - 1 };
      ev.push({ type: 'reroll', id: P.id });
      return ev;
    }
    if (act !== 'pick' || !P.offer.cards.includes(String(cardId))) return [{ type: 'reject', reason: 'bad_card', id }];
    takeOffered(P, String(cardId), ev, false);
    if (S.phase === 'cards' && !anyOffers()) endCards(ev);
    else if (P.offer) ev.push({ type: 'offer', id: P.id, chest: !!P.offer.chest });
    return ev;
  }

  /* ------------------------------------------------------------------ 좀비 만들기 */
  function spawnCandidates() {
    // 좀비 전용 맵: 좀비 문에서만 나온다(벽 너머·굴 속이라 사람 앞에 불쑥 생기지 않는다)
    if (gates.length) return gates;
    const out = [];
    for (const k of ['charterer', 'ffa', 'owner']) for (const sp of Array.isArray(spawns[k]) ? spawns[k] : []) out.push([num(sp.x), Number.isFinite(sp.y) ? sp.y : NaN, num(sp.z)]);
    if (nav && typeof nav.randomPoint === 'function') {
      for (let i = 0; i < 10; i++) { const p = nav.randomPoint(null, rng); if (p) out.push([p.x, p.y, p.z]); }
    }
    return out;
  }
  /**
   * 사람에게서 떨어진, 될 수 있으면 보이지 않는 자리. minDist를 못 맞추면 가장 먼 후보. 열차 맵은 열차 안 문 앞 중 아무 곳(요청 2026-12-03),
   * big(큰 좀비·보스·나는 적)이면 그 문 바로 앞 승강장(열차 안은 천장이 낮다)
   */
  function pickSpawnPoint(minDist, big = false) {
    const alive = aliveList().map((P) => P.pos).filter(Boolean);
    const cands = spawnCandidates();
    if (!cands.length) return [0, 0, 0];
    const random = !!(train && gates.length);
    let best = random ? cands[Math.floor(rng() * cands.length) % cands.length] : null, bestScore = -Infinity;
    for (let i = 0; i < cands.length && !random; i++) {
      const c = cands[(i + Math.floor(rng() * cands.length)) % cands.length];
      let dmin = Infinity;
      for (const p of alive) dmin = Math.min(dmin, hyp2(c[0] - p[0], c[2] - p[2]));
      if (!alive.length) dmin = 50;
      let score = Math.min(dmin, 45) + rng() * 6;
      if (dmin < minDist) score -= 100;
      if (world && alive.length && dmin < 60) {
        const y = Number.isFinite(c[1]) ? c[1] : 0;
        const seen = alive.some((p) => lineOfSight(world, [c[0], y + 1.5, c[2]], [p[0], p[1] + EYE, p[2]]));
        if (!seen) score += 12;
      }
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best) best = cands[0];   // 점수가 모두 NaN일 때만
    if (random && big) {
      const z = (Math.sign(best[2]) || 1) * (train.edge - 0.8), x = best[0] + (rng() - 0.5) * 1.2;
      const gy = world ? getGroundY(world, x, z, 2) : 0;
      return [x, Number.isFinite(gy) ? gy : 0, z];
    }
    const y = Number.isFinite(best[1]) ? best[1] : world ? getGroundY(world, best[0], best[2], 2) : 0;
    // 좀비 문: 한 자리에 겹쳐 서지 않게 문 둘레 1 m 안의 같은 높이 걷기 칸으로 흩는다
    if (gates.length && nav && typeof nav.nearestWalkable === 'function') {
      const n = nav.nearestWalkable({ x: best[0] + (rng() - 0.5) * 2.2, y, z: best[2] + (rng() - 0.5) * 2.2 }, 1.5);
      if (n && Math.abs(n.y - y) < 0.6) return [n.x, n.y, n.z];
    }
    return [best[0], y, best[2]];
  }
  /**
   * 하늘을 나는 적의 출현 자리: 하늘 입구(o.sky)가 있고 살아 있는 가장 높은 사람의 발이 그 층(floor −0.5 m 이상)에 있으면
   * 구멍 하나(넓이에 비례해 고른다) 안의 무작위 자리 위 sky.y 높이, 아니면 null(좀비 문에서 나온다)
   */
  function skyPoint() {
    if (!sky) return null;
    let top = -Infinity;
    for (const P of aliveList()) if (P.pos) top = Math.max(top, P.pos[1]);
    if (top < sky.floor - 0.5) return null;
    let total = 0;
    for (const h of sky.holes) total += (h.x1 - h.x0) * (h.z1 - h.z0);
    let r = rng() * total, hole = sky.holes[sky.holes.length - 1];
    for (const h of sky.holes) { r -= (h.x1 - h.x0) * (h.z1 - h.z0); if (r <= 0) { hole = h; break; } }
    return [hole.x0 + rng() * (hole.x1 - hole.x0), sky.y, hole.z0 + rng() * (hole.z1 - hole.z0)];
  }
  /** 하늘을 나는 적인가(비행 좀비·자폭 새·나는 보스) */
  const fliesSpec = (spec) => !!(spec.boss ? (bossById(spec.boss) || {}).flying : (ZOMBIE_TYPES[spec.type] || {}).flying);

  function makeZombie(spec, at, extra = {}) {
    const boss = spec.boss ? bossById(spec.boss) : null;
    const t = boss ? null : (ZOMBIE_TYPES[spec.type] || ZOMBIE_TYPES.walker);
    const id = S.nextZ++;
    const stage = Math.max(1, S.stage);
    const jitter = 0.92 + rng() * 0.16;
    const base = boss || t;
    const fly = !!base.flying;
    // 난이도(rules.js HORDE_DIFFICULTY): 일반 좀비·보스 체력 배율
    const maxHp = Math.round((boss ? boss.hp * bossHpMul(stage) * DIF.bossHp : t.fixedHp ? t.hp : t.hp * hpMul(stage) * DIF.zombieHp) * (extra.hpMul || 1));
    const Z = {
      id, t, boss, fly, code: boss ? BOSS_CODE_BASE + boss.code : t.code,
      body: { pos: [at[0], at[1] + (fly ? FLY_HEIGHT : 0), at[2]], vel: [0, 0, 0], onGround: !fly },
      yaw: rng() * Math.PI * 2, hp: maxHp, maxHp,
      // fixedDamage(사신): 평타 피해가 스테이지 배율 없이 정해져 있다
      dmg: base.damage * (boss && boss.fixedDamage ? 1 : dmgMul(stage)), speed: base.speed * (boss ? 1 : speedMul(stage) * jitter * DIF.zombieSpeed),
      range: base.range, radius: Math.min(0.5, base.radius), scale: base.scale,
      attackMs: base.attackMs, windupMs: base.windupMs,
      state: 'rise', until: S.clock + (boss ? 1800 : 650), attackReady: S.clock + 900,
      target: null, targetAt: 0, node: -1, losAt: 0, los: false, jumpAt: 0, stuck: 0, progressAt: S.clock, bestDist: Infinity,
      slowUntil: 0, slowMul: 1, hasteUntil: 0, hasteMul: 1, armorUntil: 0, armorMul: 1, enraged: false,
      // 보스 스킬 첫 사용 시각: 하드는 bossSkillRate만큼 앞당긴다(rules.js HORDE_DIFFICULTY)
      rangedAt: S.clock + 1500 + rng() * 1500, grabAt: S.clock + 3000 + rng() * 3000, windGrab: false, skill: null, skillReady: boss ? boss.skills.map((s, i) => S.clock + (2500 + i * 1800 + rng() * 1200) / DIF.bossSkillRate) : null,
      roamUntil: 0, roamDir: 0, roamCheckAt: 0, roamFrom: null,   // 원거리 적: 쏜 뒤 쿨타임 동안 무작위 방향으로 돌아다닌다(roam)
      hop: null, hopAt: 0,                                       // 러너 뛰어오르기: 진행 중인 뜀 { from, to, t0, ms }, 다시 뛸 수 있는 시각
      prey: null, bornAt: S.clock,                               // 자폭 새: 노리는 사람 id, 나온 시각
      summoned: !!extra.summoned, deadAt: 0, killer: null, exploded: false, airFrom: null,
      plate: 0, plateMax: 0                                      // 갑옷(하드): 체력보다 먼저 깎이는 보호막과 그 최대
    };
    // 하드: 보스 외에는 소환된 적도 스테이지에 비례해 갑옷을 입는다. 방장 이전 때는 새로 뽑지 않는다.
    if (DIF.armorChancePerStage > 0 && !boss && !extra.noArmor && rng() < Math.min(1, stage * DIF.armorChancePerStage)) {
      Z.plate = Z.plateMax = Math.round(maxHp * DIF.armorFrac);
    }
    zombies.set(id, Z);
    return Z;
  }

  /** 열차 단계 바꾸기. again = 떠난 뒤 곧바로 다시 들어온다(떠나는 중에 다음 스테이지가 시작됨). 객실·스크린 도어 문간·굴 입구 장막 충돌체도 맞춘다.
   *  ride = 사람을 태운 채 떠난다(탄 좀비도 함께 실려 가고, 다 떠나면 역으로 다시 들어온다), offs = 떠나는 열차의 선로마다 옮겨 간 거리 */
  function setTrain(state, again = false) {
    S.train = { state, at: S.clock, emptyAt: null, again, ride: false, offs: null };
    setTrainSolids(trainParts, state, train, 0);
  }
  /**
   * 스테이지가 시작할 때 열차: 없으면 새로 들어오고, 들어오는 중이거나 서 있으면 그대로(새 스테이지 좀비도 그 문으로 나온다),
   * 문을 닫거나 떠나는 중이면 다 떠난 뒤 다시 들어온다
   */
  function trainArrive() {
    if (!train) return;
    const st = S.train.state;
    if (st === 'gone') setTrain('arrive');
    else if (st === 'open') S.train.emptyAt = null;
    else if (st === 'close' || st === 'depart') S.train.again = true;
  }
  /**
   * 열차 한 간격: 들어와 서면 문을 열고, 그 스테이지의 좀비가 다 나온 뒤 waitMs가 지나면 문을 닫는다.
   * 문이 다 닫혔을 때 칸 안에 사람이 타고 있으면 AMBUSH.holdMs 동안 서서 칸 양 끝에서 습격 좀비를 쏟아 낸 뒤 사람을 태운 채 떠난다(요청 2026-12-03).
   * 떠나는 열차는 꼬리가 굴 입구를 지날 때까지 탄 사람·좀비를 싣고 가고(rideTrain, 사람은 각자 화면이 같은 규칙으로 옮긴다), 굴 입구 장막 너머로 간 사람은 쓰러져
   * 승강장으로 돌아오고 좀비는 실려 간다(intoTunnel). 사람을 태우고 떠난 열차는 다 떠나면 곧바로 역으로 다시 들어온다(요청 2026-12-04).
   * 아무도 안 탔으면 곧바로 떠나고, 그때 열차 안·선로에 남은 좀비는 실려 간다. 들어오는 열차의 몸에 닿는 사람은 치이고 좀비는 죽는다(trainHits)
   */
  function stepTrain(ev) {
    const tr = S.train, since = S.clock - tr.at;
    if (tr.state === 'arrive' && since >= train.arriveMs) setTrain('open');
    else if (tr.state === 'open') {
      if (S.queue.length) tr.emptyAt = null;
      else if (tr.emptyAt == null) tr.emptyAt = S.clock;
      else if (S.clock - tr.emptyAt >= train.waitMs) setTrain('close');
    } else if (tr.state === 'close' && since >= train.closeMs) {
      const ride = aliveList().some((P) => carOf(P.pos));
      if (ride) ambushTick();
      if (!ride || since >= train.closeMs + AMBUSH.holdMs) { setTrain('depart', tr.again); S.train.ride = ride; carryOff(ride); }
    } else if (tr.state === 'depart') {
      if (since >= train.departMs) setTrain(tr.again || tr.ride ? 'arrive' : 'gone');
      else rideTrain(since);
    }
    if (S.train.state === 'arrive') trainHits(ev);
    if (train.mouth) intoTunnel(ev);
  }
  /** 떠나는 열차: 객실 충돌체를 옮기고, 사람을 태우고 떠났으면 객실 안 좀비를 꼬리가 굴 입구를 지날 때까지(trainRideM) 같이 옮긴다. 탄 사람이 있는 동안 습격은 이어진다 */
  function rideTrain(since) {
    setTrainSolids(trainParts, 'depart', train, since);
    const prev = S.train.offs || train.tracks.map(() => 0);
    const offs = train.tracks.map((tk) => trainShift(train, tk, 'depart', since));
    S.train.offs = offs;
    if (!S.train.ride) return;
    for (const Z of zombies.values()) {
      if (Z.state === 'dead' || Z.fly || isBird(Z)) continue;
      const p = Z.body.pos;
      train.tracks.forEach((tk, i) => {
        const ride = trainRideM(train, tk);
        if (Math.abs(prev[i]) < ride && Math.abs(offs[i]) < ride && inTrainCar(train, tk, prev[i], p)) p[0] += offs[i] - prev[i];
      });
    }
    if (aliveList().some((P) => carOf(P.pos))) ambushTick();
  }
  /**
   * 굴 입구 장막 너머(굴 속, collision.js trainOut)에 들어선 사람은 쓰러져(두 번째 기회·무적과 관계없음) 그 선로의 승강장 끝 문 앞으로 돌아오고(요청 2026-12-04),
   * 좀비는 실려 간다(습격 좀비·소환수는 사라지고 나머지는 줄 끝으로). 굴에는 떠나는 열차에 실려서만 들어간다
   */
  function intoTunnel(ev) {
    for (const P of aliveList()) {
      const tk = trainOut(train, P.pos);
      if (tk) { P.hurtAt = S.clock; downPlayer(P, ev, trainReturnAt(train, tk)); }
    }
    for (const Z of [...zombies.values()]) if (Z.state !== 'dead' && !Z.fly && !isBird(Z) && trainOut(train, Z.body.pos)) requeue(Z);
  }
  /** 선로 쪽(스크린 도어 너머, 서 있는 열차 안 포함)에 있는가 → 그 선로 또는 null */
  function trackOf(p) {
    if (!train || !p) return null;
    for (const tk of train.tracks) {
      if (Math.sign(p[2]) !== Math.sign(tk.z) || Math.abs(p[2]) <= train.edge + 0.05) continue;
      if (Math.abs(p[2] - tk.z) <= Math.abs(tk.z) - train.edge + 0.5 && p[1] < train.floor + 3.4) return tk;
    }
    return null;
  }
  /** 열차의 어느 칸 안인가 → { a, b, z, ti } 또는 null. 서 있는 열차는 제자리, 떠나는 열차는 싣고 가는 거리 안에서만 옮겨 간 자리로 본다 */
  function carOf(p) {
    if (!p) return null;
    for (const c of trainCars) {
      const off = carShift(c.ti);
      if (Math.abs(p[2] - c.z) < train.hw && p[0] > c.a + off && p[0] < c.b + off && p[1] > train.floor - 0.5 && p[1] < train.floor + 2.4) return c;
    }
    return null;
  }
  /** 선로 ti 열차의 칸이 서는 자리에서 옮겨 간 거리. 싣고 가는 거리를 지나 떠났으면 NaN(어느 칸에도 들지 않는다) */
  function carShift(ti) {
    if (S.train.state !== 'depart') return 0;
    const o = S.train.offs ? S.train.offs[ti] : 0;
    return Math.abs(o) < trainRideM(train, train.tracks[ti]) ? o : NaN;
  }
  /**
   * 들어오는 열차에 치임(요청 2026-12-03·04): 몸(발 둘레 반지름 r)이 열차 차체(선로 가운데 ± hw, 객실 바닥 위 3.2 m까지)와 겹치고 열차가 이미 그 x까지 들어왔는가 → 그 선로 또는 null.
   * u = 들어온 정도(0~1)
   */
  function trainReach(p, r, u) {
    if (!p || p[1] > train.floor + 3.2) return null;
    const tk = train.tracks.find((k) => Math.abs(p[2] - k.z) < train.hw + r);
    if (!tk) return null;
    const off = -tk.dir * train.travel * (1 - u) * (1 - u);
    return p[0] < train.x0 + off - r || p[0] > train.x1 + off + r ? null : tk;
  }
  /**
   * 들어오는 열차에 닿은 사람은 TRAIN_HIT_DMG(방어·보호막·무적과 관계없음)를 받고 열차가 가는 쪽으로 튕긴다(한 번 들어오는 동안 한 번만).
   * 닿은 좀비(보스·나는 적 빼고)는 죽는다(trainKill). 차체에 닿지 않으면(선로 바깥쪽 끝 등) 다치지 않는다
   */
  function trainHits(ev) {
    const u = clamp((S.clock - S.train.at) / train.arriveMs, 0, 1);
    for (const P of aliveList()) {
      if (P.trainHitAt === S.train.at) continue;
      const tk = trainReach(P.pos, PLAYER_R, u);
      if (!tk) continue;
      P.trainHitAt = S.train.at;
      applyHpLoss(P, TRAIN_HIT_DMG, ev);
      P.hurtAt = S.clock;
      P.hurtFrom = [P.pos[0] - tk.dir, P.pos[1] + 1.2, tk.z];
      if (P.alive) setKnock(P, [tk.dir * 14, 5, 0]);
    }
    for (const Z of zombies.values()) {
      if (Z.state === 'dead' || Z.boss || Z.fly || isBird(Z)) continue;
      if (trainReach(Z.body.pos, Z.radius, u)) trainKill(Z);
    }
  }
  /** 열차에 치여 죽은 좀비(요청 2026-12-04): 스테이지 처치 수에는 들지만 처치한 사람·경험치·보급품이 없고, 폭발 좀비도 터지지 않는다 */
  function trainKill(Z) {
    Z.hp = 0; Z.state = 'dead'; Z.deadAt = S.clock; Z.killer = null; Z.skill = null; Z.exploded = true;
    if (!Z.summoned) S.killedStage++;
  }
  /** 열차가 떠날 때 열차 안·선로에 남은 좀비는 실려 간다: 습격 좀비·소환수는 사라지고, 나머지는 줄 끝으로 돌아가 열차가 다시 들어와 내보낸다.
   *  ride(사람을 태우고 떠난다)면 객실 안 좀비는 남아 함께 실려 간다(rideTrain) */
  function carryOff(ride = false) {
    for (const Z of [...zombies.values()]) if (Z.state !== 'dead' && !Z.fly && !isBird(Z) && trackOf(Z.body.pos) && !(ride && carOf(Z.body.pos))) requeue(Z);
  }
  /** 열차 맵: 좀비를 지우고 (소환수가 아니면) 다시 나올 줄 끝에 세운다. 열차가 없으면 다시 부른다 */
  function requeue(Z) {
    zombies.delete(Z.id);
    if (Z.summoned) return;
    S.queue.push(Z.boss ? { boss: Z.boss.id } : { type: Z.t.id });
    trainArrive();
  }
  /**
   * 습격(요청 2026-12-03): 문이 다 닫힌 열차의 칸 안에 사람이 있으면 그 칸 양 끝(연결 통로 문 앞)에서 AMBUSH.gapMs마다 한 마리씩 나온다(AMBUSH.cap마리까지).
   * 체력·공격력을 올린 소환수라 스테이지 전체 수·처치 수에 들지 않고 경험치는 1이다
   */
  function ambushTick() {
    if (S.clock < S.ambushAt) return;
    const cars = new Set();
    for (const P of aliveList()) { const c = carOf(P.pos); if (c) cars.add(c); }
    if (!cars.size) return;
    S.ambushAt = S.clock + AMBUSH.gapMs;
    let n = 0;
    for (const Z of zombies.values()) if (Z.ambush && Z.state !== 'dead') n++;
    for (const c of cars) for (const x of [c.a + 0.8, c.b - 0.8]) {
      if (n++ >= AMBUSH.cap) return;
      const off = carShift(c.ti);
      let at = [x + off, train.floor, c.z];
      // 서 있는 열차만 길찾기 칸에 맞춘다(떠나는 열차의 객실은 길찾기 격자 밖으로 옮겨 가 있다)
      if (off === 0 && nav && typeof nav.nearestWalkable === 'function') {
        const w = nav.nearestWalkable({ x, y: train.floor, z: c.z + (rng() - 0.5) * 1.2 }, 1);
        if (w && Math.abs(w.y - train.floor) < 0.6) at = [w.x, w.y, w.z];
      }
      const Z = makeZombie({ type: AMBUSH.types[Math.floor(rng() * AMBUSH.types.length) % AMBUSH.types.length] }, at, { summoned: true, hpMul: AMBUSH.hpMul });
      Z.ambush = true;
      Z.dmg *= AMBUSH.dmgMul;
      Z.state = 'move';
    }
  }
  /** 큰 좀비(열차 안 천장·문보다 크다)·보스·나는 적인가: 열차 맵에서는 열차 문 앞 승강장에서 나온다 */
  const bigSpec = (spec) => !!spec.boss || fliesSpec(spec) || ((ZOMBIE_TYPES[spec.type] || {}).scale || 1) > BIG_SPAWN_SCALE;
  const bigZombie = (Z) => !!Z.boss || Z.fly || isBird(Z) || Z.scale > BIG_SPAWN_SCALE;
  /** 좀비가 나올 수 있는가: 열차가 없는 맵은 늘, 열차 맵은 열차가 서서 문이 다 열린 동안만 */
  const doorsOpen = () => !train || (S.train.state === 'open' && S.clock - S.train.at >= train.openMs);

  function spawnTick(ev) {
    if (S.clock < S.spawnAt || !S.queue.length || !doorsOpen()) return;
    let alive = 0;
    for (const Z of zombies.values()) if (Z.state !== 'dead' && !Z.boss && !Z.summoned && !isBird(Z)) alive++;
    const cap = S.queue.some((x) => x.boss) || [...zombies.values()].some((Z) => Z.boss && Z.state !== 'dead') ? R.maxAliveBoss : R.maxAlive;
    let n = spawnBurst(S.stage);
    while (n-- > 0 && S.queue.length) {
      const next = S.queue[0];
      if (!next.boss && alive >= cap) break;
      S.queue.shift();
      const air = fliesSpec(next) ? skyPoint() : null;
      const at = air || pickSpawnPoint(next.boss ? R.spawnSafeM + 6 : R.spawnSafeM, bigSpec(next));
      const Z = makeZombie(next, at);
      if (train || air) Z.state = 'move';   // 열차 문에서 걸어 나온다 · 하늘에서 내려온다(땅에서 솟지 않는다)
      if (Z.boss) ev.push({ type: 'bossSpawn', z: Z.id, boss: Z.boss.id, name: Z.boss.name });
      else alive++;
    }
    S.spawnAt = S.clock + spawnGapMs(S.stage) * (0.7 + rng() * 0.6);
  }

  /* ------------------------------------------------------------------ 공중 자폭 새 */
  /** 아직 나올 좀비가 있거나 살아 있는 좀비(자폭 새 말고)가 있는가 */
  function stageBusy() {
    if (S.queue.length) return true;
    for (const Z of zombies.values()) if (Z.state !== 'dead' && !isBird(Z)) return true;
    return false;
  }
  /**
   * 새가 노릴 사람: 살아 있는 사람 중 가장 높은 곳(발 높이)에 있는 사람. 0.3 m 안으로 비슷하면 그중 무작위. 없으면 null
   */
  function birdPrey() {
    let top = -Infinity;
    const list = aliveList().filter((P) => P.pos);
    for (const P of list) top = Math.max(top, P.pos[1]);
    const tied = list.filter((P) => P.pos[1] >= top - 0.3);
    return tied.length ? tied[Math.floor(rng() * tied.length) % tied.length].id : null;
  }
  /**
   * 새가 나올 시각이 되면 한 마리가 그때 가장 높은 곳에 있는 사람을 노리고 나온다(인원과 상관없이 시각마다 한 마리).
   * 그 전에 스테이지의 좀비를 다 잡았으면 건너뛴다
   */
  function birdTick() {
    while (S.birdAt.length && S.clock >= S.birdAt[0]) {
      S.birdAt.shift();
      if (!stageBusy()) continue;
      const prey = birdPrey();
      if (!prey) continue;
      const Z = makeZombie({ type: 'bird' }, skyPoint() || pickSpawnPoint(R.spawnSafeM, true));
      Z.prey = prey;
      Z.state = 'move';   // 공중에서 나온다(땅에서 솟아오르지 않는다)
    }
  }
  /** 자폭 새·해골이 터지지 않고 사라진다(노릴 사람이 없음·스테이지가 넘어감). 처치가 아니라 경험치·보급품이 없다 */
  function vanishBird(Z) {
    Z.hp = 0; Z.state = 'dead'; Z.deadAt = S.clock; Z.killer = null; Z.exploded = true;
  }
  /**
   * 자폭 새 한 틱: 노리는 사람의 발보다 높이(비행 좀비와 같은 순항 고도) 곧장 날아오다가, 수평으로 dive m 안에 들면 가슴을 향해 내리꽂는다.
   * 몸이 가슴에서 trigger m 안에 들거나, 내리꽂다 벽·바닥에 부딪히거나, lifeMs가 지나면 터진다
   */
  function stepBird(Z, dt, ev) {
    const k = Z.t.kamikaze;
    let T = players.get(Z.prey);
    if (!T || !T.connected || !T.alive || !T.pos) {
      // 새는 그때 가장 높은 곳의 사람을 다시 노리고, 해골은 사라진다
      const next = k.seek === 'highest' ? birdPrey() : null;
      T = next ? players.get(next) : null;
      if (!T) { vanishBird(Z); return; }
      Z.prey = T.id;
    }
    if (S.clock - Z.bornAt > k.lifeMs) { birdBlast(Z, ev); return; }
    const p = Z.body.pos;
    const lift = BIRD_BODY * Z.scale;
    const c = [p[0], p[1] + lift, p[2]];
    const chest = [T.pos[0], T.pos[1] + 1.1, T.pos[2]];
    const dx = chest[0] - c[0], dy = chest[1] - c[1], dz = chest[2] - c[2];
    const d3 = Math.hypot(dx, dy, dz);
    if (d3 <= k.trigger) { birdBlast(Z, ev); return; }
    const sp = Z.speed * Z.slowMul;
    const dh = hyp2(dx, dz) || 1e-6;
    if (dh > k.dive) {
      flyMove(Z, (dx / dh) * sp, (dz / dh) * sp, dt, T);
    } else {
      const v = (sp * 1.3) / d3;
      const n = [c[0] + dx * v * dt, c[1] + dy * v * dt, c[2] + dz * v * dt];
      if (world && !lineOfSight(world, c, n)) { birdBlast(Z, ev); return; }   // 내리꽂다 벽·지붕에 부딪혔다
      Z.body.vel[0] = dx * v; Z.body.vel[1] = dy * v; Z.body.vel[2] = dz * v;
      p[0] = n[0]; p[1] = n[1] - lift; p[2] = n[2];
    }
    faceTo(Z, T.pos[0], T.pos[2], dt, 10);
  }
  /** 자폭 새가 터진다: 반경 안의 보이는 사람은 작은 피해를 받고(회피 불가) 터진 자리 반대쪽으로 크게 날아간다 */
  function birdBlast(Z, ev) {
    const k = Z.t.kamikaze;
    const p = Z.body.pos;
    const c = [p[0], p[1] + BIRD_BODY * Z.scale, p[2]];
    addFx('blast', c, k.radius);
    for (const P of aliveList()) {
      if (!P.pos) continue;
      if (Math.hypot(P.pos[0] - c[0], P.pos[1] + 1 - c[1], P.pos[2] - c[2]) > k.radius) continue;
      if (world && !lineOfSight(world, c, [P.pos[0], P.pos[1] + 1.2, P.pos[2]])) continue;
      const before = P.hitUntil;
      // 하드: 자폭 새 피해 ×birdDmg(사신의 해골·화룡의 화염 박쥐는 그대로). 화염 박쥐(burn)는 화상도 입힌다
      hurtPlayer(P, (k.fixed ? k.dmg : k.dmg * dmgMul(S.stage)) * (Z.t.id === 'bird' ? DIF.birdDmg : 1), null, ev, { area: true, zombie: true, at: c });
      if (k.burn && P.alive && P.hitUntil !== before) burnPlayer(P, ev);
      if (P.hitUntil !== before && (k.push > 0 || k.up > 0)) launchPlayer(P, c, Z.body.vel, k.push, k.up);
    }
    vanishBird(Z);
  }

  /* ------------------------------------------------------------------ 피해 */
  function applyHpLoss(P, dmg, ev) {
    if (P.hp - dmg <= 0 && P.perks.secondChance > 0 && !P.secondUsed) {
      P.secondUsed = true;
      P.hp = Math.max(1, Math.round(P.maxHp * 0.3));
      ev.push({ type: 'second', id: P.id });
    } else P.hp = Math.max(0, P.hp - dmg);
    if (P.hp <= 0) downPlayer(P, ev);
  }
  function bossHitEffects(P, ev) {
    if (S.stage >= 40) {
      if (P.burnUntil <= S.clock) P.burnNext = S.clock + BOSS_BURN_TICK_MS;
      P.burnUntil = Math.max(P.burnUntil, S.clock + BOSS_BURN_MS);
      ev.push({ type: 'burn', id: P.id, ms: BOSS_BURN_MS });
    }
    if (S.stage >= 50) stunPlayer(P, { ms: BOSS_STUN_MS, up: BOSS_STUN_UP }, ev);
  }
  /** 화상만(기절 없이): 전설의 용 화염 숨결. 새로 불붙을 때만 알린다 */
  function burnPlayer(P, ev) {
    if (P.burnUntil <= S.clock) { P.burnNext = S.clock + BOSS_BURN_TICK_MS; ev.push({ type: 'burn', id: P.id, ms: BOSS_BURN_MS }); }
    P.burnUntil = Math.max(P.burnUntil, S.clock + BOSS_BURN_MS);
  }
  /**
   * 사람이 맞음. from = 좀비(없으면 장판 등). opt = { melee, area: 광역(회피 불가), boss: 보스 투사체·장판, at, knock, zombie }.
   * 맞으면(피하지 않았으면) 잠깐 무적이고, knock이 있으면 맞은 쪽 반대로 밀려난다(보호막이 막아도). 좀비·보스에게 맞으면 폭발 반응 장갑이 터진다
   */
  function hurtPlayer(P, amount, from, ev, opt = {}) {
    if (!P || !P.alive || !(amount > 0) || S.phase !== 'wave') return 0;
    if (invulnerable(P)) return 0;    // 증강을 고르는 중(멀티)이거나 고른 직후 3초, 동료가 살려 일어난 직후 2초
    if (S.clock < P.hitUntil) return 0;   // 맞은 뒤 무적(여러 마리에게 한꺼번에 맞아도 한 번만 들어간다)
    if (!opt.area && P.perks.dodge > 0 && rng() < Math.min(DODGE_CAP, P.perks.dodge)) return 0;
    P.hitUntil = S.clock + R.hitInvulnMs + 1000 * Math.max(0, P.perks.iframe || 0);
    if (opt.knock > 0) pushPlayer(P, from && from.body ? from.body.pos : opt.at, opt.knock * knockMul(P));
    if ((from || opt.zombie) && P.perks.reactive > 0) reactiveBlast(P, ev);
    // 보호막이 먼저 원래 피해를 막는다(보호막에는 받는 피해 감소가 붙지 않는다). 남은 피해에만 감소(방탄복·벙커·불굴 + 방패 칼, 합쳐 90%까지)
    let dmg = amount, absorbed = 0;
    if (P.shield > 0) { absorbed = Math.min(P.shield, dmg); P.shield -= absorbed; dmg -= absorbed; }
    let keep = 1 - clamp(P.perks.armor || 0, 0, REDUCE_CAP);
    if (guarded(P, from, opt)) keep *= 1 - clamp(P.perks.guard, 0, REDUCE_CAP);
    dmg = Math.round(dmg * Math.max(1 - REDUCE_CAP, keep));
    // 보호막이 다 막았으면 체력은 그대로지만 맞은 사람 화면은 맞은 표시를 한다(client.js 'shielded')
    if (dmg <= 0) { if (absorbed > 0) ev.push({ type: 'shielded', id: P.id, amount: Math.round(absorbed) }); return 0; }
    applyHpLoss(P, dmg, ev);
    P.hurtAt = S.clock;
    P.hurtFrom = from && from.body ? [from.body.pos[0], from.body.pos[1] + 1.2, from.body.pos[2]] : opt.at || null;
    if (P.alive && (from?.boss || opt.boss)) bossHitEffects(P, ev);
    return dmg;
  }

  /**
   * 방패 칼(증강): 칼(슬롯 3)을 들고 있고, 때린 쪽(좀비·침·장판의 자리)이 바라보는 방향의 앞쪽 약 70° 안이면 막는다.
   * 어디서 맞았는지 모르거나(자리·방향을 못 받음) 뒤에서 맞으면 막지 못한다
   */
  function guarded(P, from, opt) {
    if (!(P.perks.guard > 0) || P.slot !== 3 || !Number.isFinite(P.yaw) || !P.pos) return false;
    const src = from && from.body ? from.body.pos : opt && opt.at;
    if (!src) return false;
    const dx = num(src[0]) - P.pos[0], dz = num(src[2]) - P.pos[2];
    const l = hyp2(dx, dz);
    if (l < 0.05) return true;   // 거의 겹쳐 서 있으면 앞이라고 본다
    return (-Math.sin(P.yaw) * dx - Math.cos(P.yaw) * dz) / l >= GUARD_COS;
  }

  /** 밀려나는 정도(1 = 그대로). 증강 '부동자세'는 90% 줄인다(knockResistCap까지) */
  const knockMul = (P) => 1 - clamp(P.perks.knockResist || 0, 0, R.knockResistCap);

  /**
   * 맞아 밀려남: src(때린 좀비의 발·폭발 자리)에서 사람 쪽 수평 방향으로 knockSpeed × k, 살짝 위로 knockUp.
   * 스냅샷 줄에 knockKeepMs 동안 실리고, 그 사람의 화면이 번호(knockSeq)가 바뀔 때 한 번 자기 몸을 민다
   */
  function pushPlayer(P, src, k) {
    let dx = 0, dz = 0;
    if (P.pos && src) { dx = P.pos[0] - num(src[0]); dz = P.pos[2] - num(src[2]); }
    const l = hyp2(dx, dz);
    if (l > 0.05) { dx /= l; dz /= l; }
    else { const a = rng() * Math.PI * 2; dx = Math.sin(a); dz = Math.cos(a); }   // 거의 같은 자리면 방향을 굴린다
    const sp = R.knockSpeed * k;
    P.knockSeq++;
    P.knockAt = S.clock;
    P.knockV = [dx * sp, R.knockUp * Math.min(1, k), dz * sp];
  }

  /** 밀려남 대신 지정한 속도를 그대로 싣는다. 같은 간격에 이미 밀려남이 있으면 덮어쓴다. */
  function setKnock(P, v) {
    if (P.knockAt !== S.clock) P.knockSeq++;
    P.knockAt = S.clock;
    P.knockV = v;
  }
  /**
   * 자폭 새에 맞아 날아간다: src(터진 자리)에서 사람 쪽 수평으로 push m/s, 위로 up m/s(부동자세면 90% 줄어든다).
   * 바로 위에서 터져 방향이 없으면 새가 날아오던 방향(vel)으로, 그것도 없으면 무작위로 민다
   */
  function launchPlayer(P, src, vel, push, up) {
    let dx = P.pos[0] - src[0], dz = P.pos[2] - src[2];
    let l = hyp2(dx, dz);
    if (l < 0.3) { dx = num(vel && vel[0]); dz = num(vel && vel[2]); l = hyp2(dx, dz); }
    if (l < 0.05) { const a = rng() * Math.PI * 2; dx = Math.sin(a); dz = Math.cos(a); l = 1; }
    const k = knockMul(P);
    setKnock(P, [(dx / l) * push * k, up * k, (dz / l) * push * k]);
  }
  /** 갈고리와 피격자가 같은 직선으로 이동한다. 키 높이의 벽이나 낮은 장애물 앞에서는 회수를 멈춘다. */
  function startHookReturn(pr, P, Z) {
    const from = P.pos;
    const owner = Z.body.pos;
    const dx = owner[0] - from[0], dz = owner[2] - from[2];
    const dist = hyp2(dx, dz);
    if (dist <= 1.4) return;
    const ux = dx / dist, uz = dz / dist;
    const x = owner[0] - ux * 1.4, z = owner[2] - uz * 1.4;
    const ground = world ? getGroundY(world, x, z, owner[1] + 0.25) : owner[1];
    const dy = Math.min(from[1], ground) - from[1];
    const travel = dist - 1.4;
    const len = Math.hypot(travel, dy);
    const dir = [ux * travel / len, dy / len, uz * travel / len];
    let clear = len;
    if (world) {
      for (const side of [-PLAYER.RADIUS, 0, PLAYER.RADIUS]) {
        for (const height of [0.15, 1, 1.6]) {
          const hit = raycastWorld(world, [from[0] - uz * side, from[1] + height, from[2] + ux * side], dir, clear);
          if (hit) clear = Math.max(0, hit.dist - PLAYER.RADIUS);
          if (!clear) return;
        }
      }
    }
    const speed = Z.t.grab.returnSpeed;
    pr.target = P;
    pr.pos = [from[0], from[1] + 1, from[2]];
    pr.vel = dir.map((v) => v * speed);
    pr.returnUntil = S.clock + clear / speed * 1000;
    Z.grabRecoverUntil = pr.returnUntil;
    P.grabUntil = pr.returnUntil + 100;  // 클라이언트가 다음 스냅샷을 받기 전에는 예전 위치를 다시 쓰지 않는다.
    P.vel.fill(0);
  }
  /** 고스테이지 보스의 기절은 기존 공중 밀려남을 유지한다. */
  function stunPlayer(P, st, ev) {
    const v = P.knockAt === S.clock && P.knockV ? [P.knockV[0] * 0.3, st.up, P.knockV[2] * 0.3] : [0, st.up, 0];
    setKnock(P, v);
    ev.push({ type: 'stun', id: P.id, ms: st.ms });
  }

  /** 좀비가 노린 표적(사람 또는 분신)이 맞음 */
  function hurtTarget(T, amount, from, ev, opt = {}) {
    if (T && T.decoy) return hurtDecoy(T, amount, ev);
    return hurtPlayer(T, amount, from, ev, opt);
  }

  /** 분신이 맞음. 체력이 다 하면 사라진다 */
  function hurtDecoy(D, amount, ev) {
    if (!D || !D.alive || !(amount > 0) || S.phase !== 'wave') return 0;
    const dmg = Math.round(amount);
    D.hp = Math.max(0, D.hp - dmg);
    if (D.hp <= 0) removeDecoy(D, ev, 'down');
    return dmg;
  }

  /** 쓰러진다. at = 쓰러진 몸이 놓일 자리(없으면 지금 발 위치. 굴 속에 들어가 쓰러진 사람은 승강장 자리, intoTunnel) */
  function downPlayer(P, ev, at = null) {
    if (!P.alive) return;
    P.alive = false;
    P.yasuoHits = 0; P.yasuoExpires = 0; P.yasuoSwing = null; P.yasuoUlt = null;
    P.hp = 0;
    P.downs++;
    // 쓰러진 자리(멀티에서 동료가 여기서 살린다). 이 사람이 하던 살리기는 끊긴다.
    // 뛰다가·떨어지다가 쓰러졌으면 발 위치가 공중이라, 보급품·분신처럼 바로 아래 바닥으로 내린다(표시가 뜨지 않고 바닥에서 살릴 수 있게)
    P.downPos = at ? at.slice() : P.pos ? P.pos.slice() : null;
    if (world && P.downPos) {
      const g = getGroundY(world, P.downPos[0], P.downPos[2], P.downPos[1] + 0.2);
      if (Number.isFinite(g) && g <= P.downPos[1] + 0.05 && g > P.downPos[1] - 3) P.downPos[1] = g;
    }
    P.downAt = S.clock;
    dropRevivesBy(P.id);
    ev.push({ type: 'down', id: P.id, stage: S.stage });
    if (!aliveList().length) gameOver(ev, 'wiped');
  }

  /* ------------------------------------------------------------------ 동료 살리기(멀티) */
  /** 이 사람이 하던 살리기를 끊는다 */
  function dropRevivesBy(id) {
    for (const [tid, rv] of [...revives]) if (rv.by === id) revives.delete(tid);
  }

  /** helper가 쓰러진 downed를 지금 살릴 수 있는가 → 안 되면 거절 이유, 되면 null */
  function reviveProblem(helper, downed) {
    if (S.phase !== 'wave') return 'not_wave';
    if (R.pauseOnCards) return 'solo';                       // 혼자 하기에는 살리기가 없다
    if (!helper || !helper.connected || !helper.alive) return 'dead';
    if (helper.offer) return 'picking';
    if (!downed || downed === helper || !downed.connected) return 'no_target';
    if (downed.alive || !downed.spawned || !downed.downPos) return 'not_down';
    const a = helper.pos, b = downed.downPos;
    if (!a || hyp2(a[0] - b[0], a[2] - b[2]) > R.reviveRangeM || Math.abs(a[1] - b[1]) > 2.5) return 'far';
    return null;
  }

  /**
   * 살리기 신호. on이면 시작하거나(처음) 이어 간다(같은 사람이 다시 보내면 마지막 신호 시각만 새로), 아니면 이 사람이 하던 살리기를 끊는다.
   * 한 사람은 한 명만 살리고(다른 사람으로 옮기면 앞의 것은 끊긴다), 다른 사람이 살리는 중인 사람은 'busy'로 거절한다. 시작할 때 이벤트는 없다
   */
  function reviveAction(playerId, targetId, on) {
    const helper = players.get(String(playerId));
    if (!on) { if (helper) dropRevivesBy(helper.id); return []; }
    const downed = players.get(String(targetId));
    readPositions();
    const why = reviveProblem(helper, downed);
    if (why) return [{ type: 'reject', reason: why }];
    const cur = revives.get(downed.id);
    if (cur && cur.by === helper.id) { cur.seen = S.clock; return []; }
    if (cur && S.clock - cur.seen <= R.reviveKeepMs) return [{ type: 'reject', reason: 'busy' }];
    dropRevivesBy(helper.id);
    revives.set(downed.id, { by: helper.id, ms: 0, seen: S.clock });
    return [];
  }

  /**
   * 웨이브 한 간격: 살리는 중인 것을 이어 가고, 조건이 깨졌거나 신호가 끊긴 것은 버린다. reviveHoldMs가 차면 일어난다.
   * 신호는 tick() 사이에만 들어오므로 끊김은 이번 tick이 시작한 시각으로 잰다(숨은 탭에서 방장 루프가 1초에 한 번 돌아도 살릴 수 있게)
   */
  function stepRevives(ms, ev) {
    for (const [tid, rv] of [...revives]) {
      const downed = players.get(tid);
      const helper = players.get(rv.by);
      if (reviveProblem(helper, downed) || S.tickAt - rv.seen > R.reviveKeepMs) { revives.delete(tid); continue; }
      rv.ms += ms;
      if (rv.ms >= R.reviveHoldMs) { revives.delete(tid); revivePlayer(downed, helper, ev); }
    }
  }

  /** 동료가 살렸다: 쓰러진 자리에서 체력 reviveHp로 일어나 reviveInvulnMs 동안 무적. 살린 사람 쪽을 본다 */
  function revivePlayer(P, helper, ev) {
    const at = P.downPos;
    P.alive = true;
    P.hp = Math.max(1, Math.min(P.maxHp, Math.round(R.reviveHp)));
    P.hitUntil = 0;
    P.invulnUntil = Math.max(P.invulnUntil, S.clock + R.reviveInvulnMs);
    P.burnUntil = P.burnNext = P.noHealUntil = 0;
    P.fields.clear();
    for (const h of hazards) if (h.afflicted) h.afflicted.delete(P.id); // 다시 장판을 밟으면 첫 타격으로 취급
    P.hurtFrom = null;
    P.pos = at.slice();
    P.downPos = null;
    const face = helper.pos || at;
    const r2 = (v) => Math.round(v * 100) / 100;
    const spawn = { x: r2(at[0]), y: r2(at[1]), z: r2(at[2]), rotY: Math.round(Math.atan2(-(face[0] - at[0]), -(face[2] - at[2])) * 1000) / 1000 };
    ev.push({ type: 'spawn', id: P.id, spawn, hp: P.hp, maxHp: P.maxHp, revive: true, by: helper.id });
    ev.push({ type: 'revive', id: P.id, by: helper.id });
  }

  /** 좀비가 맞음. P = 공격한 사람(없으면 null), info = { head, crit, kind } */
  function hurtZombie(Z, amount, P, info, ev) {
    if (!Z || Z.state === 'dead' || !(amount > 0)) return 0;
    let dmg = amount;
    if (Z.armorUntil > S.clock) dmg *= Z.armorMul;
    dmg = Math.max(1, Math.round(dmg));
    // 갑옷(하드): 갑옷이 조금이라도 남아 있으면 그 한 방은 갑옷만 깎고 넘친 피해는 버린다(갑옷이 깨지는 한 방은 체력이 줄지 않는다).
    // 깎인 갑옷만 준 피해로 친다(흡혈·피해 통계)
    let absorbed = 0;
    if (Z.plate > 0) { absorbed = Math.min(Z.plate, dmg); Z.plate -= absorbed; dmg = 0; }
    const real = absorbed + Math.min(Z.hp, dmg);
    Z.hp -= dmg;
    if (P) {
      P.damage += real;
      const area = info && (info.kind === 'nade' || info.kind === 'fire' || info.kind === 'chain') ? 0.2 : 1;
      if (P.perks.lifesteal > 0) healPlayer(P, real * P.perks.lifesteal * area);
      if (P.perks.hitHeal > 0) healPlayer(P, P.perks.hitHeal * area);
      if (P.perks.slow > 0) { Z.slowUntil = S.clock + frostSlowMs(P.perks.slow, R); Z.slowMul = 1 - clamp(P.perks.slow, 0, 0.6); }
    }
    if (Z.hp <= 0) killZombie(Z, P, info, ev);
    return real;
  }

  function killZombie(Z, P, info, ev) {
    Z.hp = 0;
    Z.state = 'dead';
    Z.deadAt = S.clock;
    Z.skill = null;
    Z.killer = P ? P.id : null;
    if (!Z.summoned && !isBird(Z)) S.killedStage++;
    if (P) {
      P.kills++;
      if (info && info.head) P.heads++;
      if (P.perks.killHeal > 0) healPlayer(P, P.perks.killHeal);
    }
    if (Z.boss) {
      if (P) P.bossKills++;
      ev.push({ type: 'bossDown', z: Z.id, boss: Z.boss.id, name: Z.boss.name, by: P ? P.id : null });
    }
    // 팀 경험치: 일반 좀비 1, 강한 특수 좀비일수록 더, 보스 HORDE.bossXp, 보스가 불러낸 좀비 1
    addXp(Z.boss ? R.bossXp : Z.summoned ? 1 : zombieXp(Z.t ? Z.t.id : ''), ev);
    dropLoot(Z);
    const pos = Z.body.pos;
    // 폭발 좀비는 쓰러질 때도 터진다(가까이에서 쏘면 위험하다)
    if (Z.t && Z.t.explode && !Z.exploded) explodeAt(pos, Z.t.explode.radius, Z.dmg + Z.t.explode.dmg * dmgMul(S.stage), Z, ev, 'bomber');
    if (P && P.perks.explosive > 0 && !(info && info.chain)) {
      const dmg = Z.maxHp * P.perks.explosive;
      addFx('chain', pos, 3);
      for (const O of zombies.values()) {
        if (O === Z || O.state === 'dead') continue;
        if (hyp2(O.body.pos[0] - pos[0], O.body.pos[2] - pos[2]) <= 3) hurtZombie(O, dmg * targetDamageMul(P.perks, !!O.boss, !!O.fly), P, { chain: true, kind: 'chain' }, ev);
      }
    }
  }

  /* ------------------------------------------------------------------ 바닥 보급품 */
  /**
   * 쓰러진 좀비가 보급품을 떨어뜨린다: 일반 좀비는 구급 상자·탄창(R.medChance·R.magChance), 보스는 보물 상자 하나, 보스가 불러낸 좀비는 없음.
   * 공중에서 쓰러지면(비행 좀비·보스) 그 자리에서 떨어져 아래 바닥에 닿으면 멈춘다(fallLoot).
   * 상한을 넘으면 가장 오래된 것부터 치운다(보물 상자는 치우지 않는다)
   */
  function dropLoot(Z) {
    if (Z.summoned) return;
    // 보스는 보물 상자: 파란 기둥(희귀 이상) 70% · 보라 기둥(영웅 이상) 27% · 황금 기둥(전설) 3%
    const kind = Z.boss ? rollChest(rng) : rollDrop(rng, R.medChance, R.magChance);
    if (!kind) return;
    const p = Z.body.pos;
    const L = { id: S.nextLoot++, kind, x: p[0], y: p[1], z: p[2], until: S.clock + (isChest(kind) ? R.chestMs : R.lootMs) };
    settleLoot(L);
    loot.set(L.id, L);
    if (loot.size > R.maxLoot) {
      for (const [id, old] of loot) { if (loot.size <= R.maxLoot) break; if (!isChest(old.kind) && old.kind !== 'shield') loot.delete(id); }
    }
  }
  /** 보급품 아래 바닥을 찾는다. 조금 묻혔으면 바닥 위로 올리고, 떠 있으면 떨어질 바닥(fallY)과 낙하 속도(vy)를 단다 */
  function settleLoot(L) {
    if (!world) return;
    const g = getGroundY(world, L.x, L.z, L.y + 1.2);
    if (!Number.isFinite(g)) return;
    if (g >= L.y - 0.05) L.y = g;
    else { L.fallY = g; L.vy = 0; }
  }
  /** 떨어지는 보급품: 중력으로 내려가다 바닥(fallY)에 닿으면 멈춘다 */
  function fallLoot(dt) {
    for (const L of loot.values()) {
      if (L.fallY == null) continue;
      L.vy += GRAVITY * dt;
      L.y += L.vy * dt;
      if (L.y <= L.fallY) { L.y = L.fallY; delete L.fallY; delete L.vy; }
    }
  }
  function expireLoot() {
    for (const [id, L] of loot) if (L.until <= S.clock) loot.delete(id);
  }
  /**
   * 사람이 보급품을 주웠다고 알린다. 방장은 그 사람이 살아 있고 보급품에서 lootPickM 안에 있을 때만 확정한다.
   * 구급 상자는 여기서 체력을 채우고, 탄창·탄약 상자·수류탄은 주운 사람의 화면이 'loot' 이벤트를 받아 자기 무기에 넣는다.
   */
  function claimLoot(playerId, lootId) {
    const P = players.get(String(playerId));
    const L = loot.get(num(lootId) | 0);
    if (!L) return [{ type: 'reject', reason: 'gone' }];
    if (!P || !P.connected || !P.alive || S.phase === 'over' || S.phase === 'warmup') return [{ type: 'reject', reason: 'dead' }];
    readPositions();
    const pos = P.pos;
    if (!pos || hyp2(pos[0] - L.x, pos[2] - L.z) > R.lootPickM || Math.abs(pos[1] - L.y) > 2.5) return [{ type: 'reject', reason: 'far' }];
    loot.delete(L.id);
    const e = { type: 'loot', id: L.id, kind: L.kind, by: P.id };
    if (L.kind === 'med') e.heal = Math.round(healPlayer(P, R.medHeal + (P.perks.medHeal || 0), e));
    // 탄약 폭주(증강): 탄창 보급품마다 남은 시간에 ammoRush초를 더한다
    if (L.kind === 'mag' && P.perks.ammoRush > 0) { P.rushUntil = Math.max(P.rushUntil, S.clock) + P.perks.ammoRush * 1000; e.rushMs = Math.round(P.rushUntil - S.clock); }
    const ev = [e];
    // 보물 상자: 주운 사람이 증강 하나를 고른다(모든 장이 그 상자의 등급 이상). 바로 증강 고르기로 간다
    if (isChest(L.kind)) { P.picks++; P.chestQueue.push(LOOT_TYPES[L.kind].grade); maybeCards(ev); }
    // 무적의 방패(부순 자판기): 주운 사람이 shieldInvulnMs 동안 무적. 이미 무적이면 더 긴 쪽을 남긴다
    if (L.kind === 'shield') { P.invulnUntil = Math.max(P.invulnUntil, S.clock + R.shieldInvulnMs); e.invulnMs = Math.round(P.invulnUntil - S.clock); }
    return ev;
  }

  function addFx(kind, p, r) {
    fxList.push({ id: S.nextFx++, kind, x: p[0], y: p[1], z: p[2], r, at: S.clock });
    if (fxList.length > 24) fxList.splice(0, fxList.length - 24);
  }

  /** 폭발(폭발 좀비·화약통): 사람과 분신에게 피해(거리에 따라 줄어든다) */
  function explodeAt(p, radius, dmg, from, ev, kind, boss = false) {
    if (from) from.exploded = true;
    addFx(kind || 'blast', p, radius);
    for (const T of [...aliveList(), ...decoys.values()]) {
      if (!T.pos || !T.alive) continue;
      const d = Math.hypot(T.pos[0] - p[0], (T.pos[1] + 1) - (p[1] + 0.6), T.pos[2] - p[2]);
      if (d > radius) continue;
      if (world && !lineOfSight(world, [p[0], p[1] + 0.8, p[2]], [T.pos[0], T.pos[1] + 1.2, T.pos[2]])) continue;
      hurtTarget(T, dmg * (1 - 0.6 * (d / radius)), null, ev, { at: [p[0], p[1] + 1, p[2]], knock: 1.5, zombie: true, area: true, boss });
    }
  }

  /**
   * 폭발 반응 장갑: 좀비·보스에게 맞으면 내 자리에서 손 수류탄이 터진다(수류탄을 쓰지 않는다, 아군 피해 없음).
   * 손 수류탄과 같이 수류탄 피해·폭발 반경·화염·빙결·어그로 증강이 붙는다. 다시 터지기까지 1 / reactive 초(겹치면 더 자주)
   */
  function reactiveBlast(P, ev) {
    if (!P.pos || S.clock < (P.reactAt || 0)) return;
    const k = P.perks;
    P.reactAt = S.clock + 1000 / k.reactive;
    const rk = 1 + (k.nadeRadius || 0);
    const base = getDef('gr_frag').explosion;
    const ex = { radius: base.radius * rk, inner: base.inner * rk, max: base.max };
    const c = [P.pos[0], P.pos[1] + 0.12, P.pos[2]];
    addFx('blast', c, ex.radius);
    const hit = [];
    for (const Z of zombies.values()) {
      if (Z.state === 'dead') continue;
      const zp = Z.body.pos;
      const chest = [zp[0], zp[1] + 0.9 * (Z.scale || 1), zp[2]];
      const d = Math.max(0, Math.hypot(chest[0] - c[0], chest[1] - c[1], chest[2] - c[2]) - (Z.radius || 0));
      if (d >= ex.radius) continue;
      if (world && !lineOfSight(world, [c[0], c[1] + 0.5, c[2]], chest)) continue;
      hurtZombie(Z, nadeDamage(explosionFalloff(d, ex), k, !!Z.boss, null, !!Z.fly), P, { kind: 'nade' }, ev);
      hit.push(Z);
    }
    if (k.nadeFreeze > 0) for (const Z of hit) freezeZombie(Z, P);
    if (k.nadeFire > 0) addField(P, c);
    if (k.nadeDecoy > 0) addDecoy(P, c);
  }

  /* ------------------------------------------------------------------ 수류탄 증강: 불길 · 빙결 · 분신 */
  /** 화염 수류탄·화염병 불길: 반경 안에 0.5초마다 피해 */
  function addField(P, c, molotov = false) {
    const k = P.perks;
    const r = R.fireR * (1 + (k.nadeRadius || 0));
    const dps = R.fireDps * (molotov ? 1 : 0.6 + 0.4 * k.nadeFire) * (1 + k.dmg) * (1 + k.nade) * Math.sqrt(hpMul(Math.max(1, S.stage)));
    let y = c[1];
    if (world) { const g = getGroundY(world, c[0], c[2], c[1] + 1); if (Number.isFinite(g) && g > c[1] - 3) y = g; }
    while (fields.length >= R.maxFields) fields.shift();
    fields.push({ id: S.nextField++, kind: FIELD_KINDS.fire, x: c[0], y, z: c[2], r, until: S.clock + R.fireMs, ms: R.fireMs, dps, owner: P.id, tick: 0 });
  }
  function stepFields(dt, ev) {
    for (let i = fields.length - 1; i >= 0; i--) {
      const f = fields[i];
      if (S.clock >= f.until) { fields.splice(i, 1); continue; }
      f.tick += dt;
      if (f.tick < 0.5) continue;
      const k = f.tick;
      f.tick = 0;
      const P = players.get(f.owner) || null;
      for (const Z of zombies.values()) {
        if (Z.state === 'dead') continue;
        if (hyp2(Z.body.pos[0] - f.x, Z.body.pos[2] - f.z) <= f.r + Z.radius && Math.abs(Z.body.pos[1] - f.y) < 1.6) hurtZombie(Z, f.dps * k * targetDamageMul(P && P.perks, !!Z.boss, !!Z.fly), P, { kind: 'fire' }, ev);
      }
    }
  }
  /** 특이점포: 이 좀비를 at(폭심)으로 끌어당긴다. 끌려가는 동안은 때리지 못한다(보스는 짧게, 휘두르던 공격은 끊긴다) */
  function pullZombie(Z, at) {
    if (!Z || Z.state === 'dead' || !at) return;
    Z.pullTo = [at[0] + (rng() - 0.5) * 1.2, at[1], at[2] + (rng() - 0.5) * 1.2];   // 한 점에 겹치지 않게 조금 흩는다
    Z.pullUntil = S.clock + GRAVITY_PULL_MS * (Z.boss ? 0.35 : 1);
    if (Z.state === 'wind') { Z.state = 'move'; Z.windRanged = false; }
    if (Z.skill && Z.skill.phase === 'wind') Z.skill = null;
  }
  /**
   * 밀어내기(공기총·BC-7 서류 가방, defs knock): from(때린 사람 발)에서 좀비 쪽으로 k.speed m/s, 위로 k.up°만큼 날린다.
   * 큰 좀비는 덜(크기만큼 나눠), 보스는 KNOCK_BOSS만 밀린다. 날아가는 동안은 때리지 못하고 휘두르던 공격·끌려가기는 끊긴다
   */
  function knockZombie(Z, from, k) {
    if (!Z || Z.state === 'dead' || !from || !k) return;
    const p = Z.body.pos;
    let dx = p[0] - from[0], dz = p[2] - from[2];
    const l = hyp2(dx, dz);
    if (l > 1e-3) { dx /= l; dz /= l; } else { dx = -Math.sin(Z.yaw || 0); dz = -Math.cos(Z.yaw || 0); }
    const s = k.speed * (Z.boss ? KNOCK_BOSS : 1 / clamp(Z.scale || 1, 1, 2));
    const a = (k.up || 0) * Math.PI / 180;
    Z.body.vel[0] = dx * s * Math.cos(a);
    Z.body.vel[2] = dz * s * Math.cos(a);
    Z.body.vel[1] = Math.max(Z.body.vel[1] || 0, s * Math.sin(a));
    Z.body.onGround = false;
    Z.knockAt = S.clock;
    Z.knockFloor = p[1];
    Z.knockUntil = S.clock + KNOCK_MAX_MS;
    Z.pullUntil = 0;
    if (Z.state === 'wind') { Z.state = 'move'; Z.windRanged = false; Z.windGrab = false; Z.grabAim = null; }
    if (Z.skill && Z.skill.phase === 'wind') Z.skill = null;
  }
  /** 밀려 날아가는 좀비 한 틱: 받은 속도 그대로 중력을 받아 날고, 땅에 닿으면 끝난다. 비행 좀비는 위아래 없이 옆으로만 밀리다 멈춘다 */
  function stepKnock(Z, dt) {
    const p = Z.body.pos, v = Z.body.vel;
    const fly = Z.fly;
    if (world && !fly) {
      moveCharacter(world, Z.body, null, dt, { rawVelocity: true, radius: Z.radius, height: Math.min(2.4, 1.8 * Math.min(1.3, Z.scale)) });
      if (Z.body.onGround && S.clock - Z.knockAt > 120) Z.knockUntil = 0;
    } else {
      // 맵이 없을 때(시험)와 비행 좀비: 단순 탄도. 바닥은 처음 높이로 본다
      if (!fly) v[1] += PLAYER_GRAVITY * dt; else v[1] = 0;
      p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
      if (fly) { v[0] *= Math.max(0, 1 - 3 * dt); v[2] *= Math.max(0, 1 - 3 * dt); if (hyp2(v[0], v[2]) < 0.5) Z.knockUntil = 0; }
      else if (v[1] < 0 && p[1] <= (Z.knockFloor ?? 0)) { p[1] = Z.knockFloor ?? 0; v[0] = v[1] = v[2] = 0; Z.knockUntil = 0; }
    }
    if (!Z.knockUntil || S.clock >= Z.knockUntil) { Z.knockUntil = 0; v[0] = v[2] = 0; }
    Z.progressAt = S.clock; Z.bestDist = Infinity; Z.stuck = 0;
    if (p[1] < -30) recycle(Z);
  }
  /** 빙결: 얼어붙은 좀비는 움직이지도 때리지도 못한다(보스는 절반 시간) */
  function freezeZombie(Z, P) {
    if (!Z || Z.state === 'dead') return;
    const ms = R.freezeMs * (1 + 0.35 * (P.perks.nadeFreeze - 1)) * (Z.boss ? 0.5 : 1);
    holdZombie(Z, ms, 'frozenUntil');
  }
  function holdZombie(Z, ms, until) {
    Z[until] = Math.max(Z[until] || 0, S.clock + ms);
    if (Z.state === 'wind') { Z.state = 'move'; Z.windRanged = Z.windGrab = false; }
    if (Z.skill && Z.skill.phase === 'wind') Z.skill = null;
  }
  /** 어그로 수류탄 분신: 내 최대 체력만큼 버티며 decoyPullM 안의 좀비를 끌어모은다. 한 사람 2개, 전체 maxDecoys개까지 */
  function addDecoy(P, c) {
    const mine = [...decoys.values()].filter((D) => D.owner === P.id);
    while (mine.length >= 2) { const old = mine.shift(); decoys.delete(old.id); }
    while (decoys.size >= R.maxDecoys) decoys.delete(decoys.keys().next().value);
    let y = c[1];
    if (world) { const g = getGroundY(world, c[0], c[2], c[1] + 1); if (Number.isFinite(g) && g > c[1] - 3) y = g; }
    const n = S.nextDecoy++;
    const hp = Math.round(P.maxHp * (1 + 0.5 * (P.perks.nadeDecoy - 1)));
    const D = { id: DECOY_PREFIX + n, n, owner: P.id, pos: [c[0], y, c[2]], hp, maxHp: hp, until: S.clock + R.decoyMs, alive: true, decoy: true };
    decoys.set(D.id, D);
    addFx('decoy', D.pos, 1.2);
    S.flowAt = -Infinity;            // 길찾기를 바로 다시(분신 쪽으로)
    return D;
  }
  function removeDecoy(D, ev, why) {
    if (!D || !decoys.has(D.id)) return;
    D.alive = false;
    decoys.delete(D.id);
    addFx('decoyEnd', D.pos, 1.4);
    S.flowAt = -Infinity;
    if (ev && why === 'down') ev.push({ type: 'decoyDown', owner: D.owner });
  }
  const targetById = (id) => (typeof id === 'string' && id.startsWith(DECOY_PREFIX) ? decoys.get(id) : players.get(id));

  /* ------------------------------------------------------------------ 주장 */
  /** 휘두른 순간의 조준 방향을 쓰되 출발 위치는 방장이 정한다. */
  function claimSwordSwing(c = {}) {
    if (S.phase !== 'wave') return [{ type: 'reject', reason: 'not_wave' }];
    const P = players.get(String(c.attackerId));
    const def = getDef('ml_yasuo');
    if (!P || !P.connected || !P.alive || P.offer || P.yasuoUlt) return [{ type: 'reject', reason: 'dead_attacker' }];
    if (c.weaponId !== 'ml_yasuo' || !P.cards.includes('yasuoSword') || !def?.melee || c.kind !== 'yasuoSwing') return [{ type: 'reject', reason: 'bad_weapon' }];
    const shot = c.shotId;
    if (!Number.isSafeInteger(shot) || shot <= P.yasuoLastShot) return [{ type: 'reject', reason: 'bad_shot' }];
    readPositions();
    const aim = c.aim;
    const len = Array.isArray(aim) && aim.length === 3 && aim.every((v) => Number.isFinite(v) && Math.abs(v) <= 1) ? Math.hypot(...aim) : 0;
    if (!P.pos || (!len && !Number.isFinite(P.yaw)) || (P.slot != null && P.slot !== 3)) return [{ type: 'reject', reason: 'bad_position' }];
    // 휘두르기 간격은 보지 않는다(연사 증강·광란·탄약 폭주가 칼도 빠르게 한다, 요청 2026-12-03). 순서 번호만 본다
    if (S.clock >= P.yasuoExpires) P.yasuoHits = 0;
    const finisher = ++P.yasuoHits === 3;
    const dir = len > 0 ? aim.map((v) => v / len) : [-Math.sin(P.yaw), 0, -Math.cos(P.yaw)];
    const flat = hyp2(dir[0], dir[2]);
    const meleeDir = flat > 1e-6 ? [dir[0] / flat, 0, dir[2] / flat] : [-Math.sin(P.yaw || 0), 0, -Math.cos(P.yaw || 0)];
    P.yasuoSwing = { id: shot, at: S.clock, origin: P.pos.slice(), dir: meleeDir };
    P.yasuoLastShot = shot;
    P.yasuoLastAt = S.clock;
    if (!finisher) { P.yasuoExpires = S.clock + YASUO_STACK_MS; return []; }
    P.yasuoHits = 0; P.yasuoExpires = 0;
    const pos = [P.pos[0], P.pos[1] + 0.9, P.pos[2]];
    const ms = Math.round(YASUO_TORNADO_RANGE / YASUO_TORNADO_SPEED * 1000);
    yasuoTornadoes.push({ owner: P.id, pos: pos.slice(), dir, left: YASUO_TORNADO_RANGE, hit: new Set() });
    return [{ type: 'yasuo', kind: 'tornado', by: P.id, pos, dir: dir.slice(), ms }];
  }

  /** 카드 전용 무기는 그 증강을 가진 사람만 쓴다 */
  const cardWeaponOk = (P, def) => !def.cardOnly || (def.id === 'fl_horde' && P.cards.includes('flameGun')) ||
    (def.id === 'rg_horde' && P.cards.includes('railGun')) || (def.id === 'ml_yasuo' && P.cards.includes('yasuoSword')) ||
    (def.id === 'pt_inf' && P.cards.includes('infMagnum')) || (def.id === 'sg_random' && P.cards.includes('allRandom'));
  /**
   * 자판기·유리·탈것 같은 부술 수 있는 물건을 맞혔다(victimId 'b번호'). 사람이 총(kind 'shot')이나 칼(베기 'slash'·찌르기 'stab')로 맞힌 것만 센다.
   * 검기·어느 검사의 검은 물건에 닿지 않는다(폭발은 blastProps). 피해는 좀비와 같은 공식(치명타 없음)이고, 체력(자판기 R.propHp · 유리 R.glassHp · 탈것 R.vehicles)이 다하면 부서진다.
   * 유리는 금 단계(crackOf)가 오를 때마다 'propCrack' 이벤트를 낸다(금 모양은 스냅샷 bc로 화면이 그린다). 탈것은 hurtVehicle(불붙음·폭발)
   */
  function claimPropHit(c, i) {
    const pr = props[i];
    if (!pr || pr.broken) return [{ type: 'reject', reason: 'unknown_prop' }];
    if (S.phase === 'over' || S.phase === 'warmup') return [{ type: 'reject', reason: 'not_wave' }];
    const P = players.get(String(c.attackerId));
    if (!P || !P.connected || !P.alive) return [{ type: 'reject', reason: 'dead_attacker' }];
    const def = getDef(c.weaponId);
    if (!def || def.explosion || def.id === 'ml_yasuo' || !cardWeaponOk(P, def) || (def.slot === 1 && P.perks.sideMaster > 0)) return [{ type: 'reject', reason: 'bad_weapon' }];
    const melee = !!def.melee;
    if (melee ? c.kind !== 'slash' && c.kind !== 'stab' : c.kind !== 'shot') return [{ type: 'reject', reason: 'bad_kind' }];
    readPositions();
    const p = P.pos, b = pr.b;
    if (!p) return [{ type: 'reject', reason: 'out_of_range' }];
    // 거리: 사람 발에서 물건 상자까지의 수평 거리(칼은 사거리 + 여유, 총은 최대 사거리)
    const d = hyp2(Math.max(b.minX - p[0], 0, p[0] - b.maxX), Math.max(b.minZ - p[2], 0, p[2] - b.maxZ));
    const reach = melee ? Math.max(def.melee.slash.range, def.melee.stab.range) + MELEE_SLACK : def.maxRange * RANGE_SLACK;
    if (d > reach || p[1] > b.maxY + 3 || p[1] < b.minY - 3) return [{ type: 'reject', reason: 'out_of_range' }];
    const hit = zombieHitDamage({ ...c, part: 'body', dist: Math.max(0, num(c.dist, d)) }, P.perks, { boss: false, hpFrac: pr.hp / pr.max }, { myHpFrac: P.hp / Math.max(1, P.maxHp), air: !!P.air });
    if (!hit) return [{ type: 'reject', reason: 'bad_weapon' }];
    if (pr.vehicle) return hurtVehicle(pr, hit.dmg, P.id);
    const before = crackOf(pr);
    pr.hp -= hit.dmg;
    if (pr.hp <= 0) return breakProp(pr, P);
    const lv = crackOf(pr);
    if (b.mat !== 'glass' || lv <= before) return [];
    const r2 = (v) => Math.round(v * 100) / 100;
    return [{ type: 'propCrack', i: pr.i, lv, x: r2((b.minX + b.maxX) / 2), y: r2((b.minY + b.maxY) / 2), z: r2((b.minZ + b.maxZ) / 2) }];
  }
  /** 물건이 부서진다: 충돌체를 끄고, 깨지는 연출 이벤트를 낸다. 자판기는 그 자리(바닥)에 무적의 방패를 떨어뜨리고, 유리는 아무것도 떨어뜨리지 않는다 */
  function breakProp(pr, P) {
    const r2 = (v) => Math.round(v * 100) / 100;
    pr.broken = true;
    pr.hp = 0;
    for (const c of pr.b.colliders) { c.broken = true; disableCollider(c); }   // c.broken: 깨진 스크린 도어 문짝은 열차 단계가 다시 켜지 않는다(setTrainSolids)
    const b = pr.b;
    const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    if (b.mat !== 'glass') {
      const L = { id: S.nextLoot++, kind: 'shield', x, y: b.minY, z, until: S.clock + R.lootMs };
      settleLoot(L);
      loot.set(L.id, L);
    }
    return [{ type: 'propBreak', i: pr.i, by: P ? P.id : null, x: r2(x), y: r2(b.minY), z: r2(z), w: r2(b.maxX - b.minX), h: r2(b.maxY - b.minY), d: r2(b.maxZ - b.minZ), mat: b.mat }];
  }

  /* ------------------------------------------------------------------ 탈것(승용차·버스): 불붙음·폭발 */
  const r2 = (v) => Math.round(v * 100) / 100;
  const propTop = (pr) => ({ kind: pr.vehicle, x: r2((pr.b.minX + pr.b.maxX) / 2), y: r2(pr.b.maxY), z: r2((pr.b.minZ + pr.b.maxZ) / 2) });
  /** 체력이 vehicleIgniteFrac 밑이면 불을 붙인다(vehicleFuseMs 뒤에 터진다). 새로 붙었으면 'carFire' 이벤트(kind = 탈것 종류) */
  function igniteVehicle(pr, ev) {
    if (pr.broken || pr.boomAt || pr.hp > pr.max * R.vehicleIgniteFrac) return;
    pr.boomAt = S.clock + R.vehicleFuseMs;
    ev.push({ type: 'carFire', i: pr.i, by: pr.by, ...propTop(pr) });
  }
  /** 탈것이 총·칼에 맞았다: 체력이 다하면 바로 터지고, 절반 밑이면 불이 붙는다 */
  function hurtVehicle(pr, dmg, by) {
    const ev = [];
    if (pr.broken) return ev;
    if (by) pr.by = by;
    pr.hp = Math.max(0, pr.hp - dmg);
    if (pr.hp <= 0) explodeVehicle(pr, ev);
    else igniteVehicle(pr, ev);
    return ev;
  }
  /**
   * 탈것이 터진다: 그 종류의 반경 blastR 안의 좀비·사람·분신에게 blastDmg × (1 − 0.6 × 거리/반경)(지붕 위에서 보이는 것만),
   * 다른 탈것의 체력은 그 vehicleChainMul배만큼 깎는다(다하면 vehicleChainMs 뒤에 연쇄로 터지고, 절반 밑이면 불이 붙는다). 잿더미로 남는다(충돌체는 그대로).
   * 좀비·탈것을 먼저 깎고 사람을 나중에 깎는다(마지막 사람이 쓰러져 판이 끝나도 같은 폭발의 처치는 센다)
   */
  function explodeVehicle(pr, ev) {
    pr.broken = true; pr.hp = 0; pr.boomAt = 0;
    const spec = R.vehicles[pr.vehicle];
    const b = pr.b, r = spec.blastR;
    const c = [(b.minX + b.maxX) / 2, b.minY + 0.6, (b.minZ + b.maxZ) / 2];
    const eye = [c[0], (b.minY + b.maxY) / 2, c[2]];
    // 거리는 탈것 상자 겉면에서 잰다(긴 버스의 앞뒤 끝에서도 같은 세기). 시선은 탈것 한가운데에서 그 탈것 자신의 충돌체를 빼고 본다
    const dist = (p) => Math.hypot(Math.max(b.minX - p[0], 0, p[0] - b.maxX), Math.max(b.minY - p[1], 0, p[1] - b.maxY), Math.max(b.minZ - p[2], 0, p[2] - b.maxZ));
    const sees = (p) => !world || lineOfSight(world, eye, p, { filter: (col) => col.breakable !== b.id });
    const dmgAt = (d) => spec.blastDmg * (1 - 0.6 * Math.min(1, d / r));
    addFx('car', c, r + Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2);
    const P = pr.by ? players.get(pr.by) || null : null;
    for (const Z of zombies.values()) {
      if (Z.state === 'dead') continue;
      const zp = Z.body.pos;
      const chest = [zp[0], zp[1] + 0.9 * (Z.scale || 1), zp[2]];
      const d = Math.max(0, dist(chest) - (Z.radius || 0));
      if (d > r || !sees(chest)) continue;
      hurtZombie(Z, dmgAt(d), P, { kind: 'nade' }, ev);
    }
    for (const o of props) {
      if (o === pr || !o.vehicle || o.broken) continue;
      const ob = o.b;
      const d = hyp2(Math.max(ob.minX - b.maxX, 0, b.minX - ob.maxX), Math.max(ob.minZ - b.maxZ, 0, b.minZ - ob.maxZ));   // 두 탈것 상자 사이 거리
      if (d > r) continue;
      if (!o.by) o.by = pr.by;
      o.hp = Math.max(0, o.hp - dmgAt(d) * R.vehicleChainMul);
      if (o.hp <= 0) o.boomAt = o.boomAt ? Math.min(o.boomAt, S.clock + R.vehicleChainMs) : S.clock + R.vehicleChainMs;
      else igniteVehicle(o, ev);
    }
    ev.push({ type: 'carBoom', i: pr.i, by: pr.by, ...propTop(pr) });
    for (const T of [...aliveList(), ...decoys.values()]) {
      if (!T.pos || !T.alive) continue;
      const chest = [T.pos[0], T.pos[1] + 1.2, T.pos[2]];
      const d = dist(chest);
      if (d > r || !sees(chest)) continue;
      hurtTarget(T, dmgAt(d), null, ev, { at: [c[0], c[1] + 0.4, c[2]], knock: 3, area: true });
    }
  }
  /** 불붙은 탈것: 때가 되면 터진다(스테이지 사이에도) */
  function stepVehicles(ev) {
    for (const pr of props) if (pr.vehicle && pr.boomAt && !pr.broken && S.clock >= pr.boomAt) explodeVehicle(pr, ev);
  }

  function claimHit(c = {}) {
    const propIdx = propIdOf(c.victimId);
    if (propIdx >= 0) return claimPropHit(c, propIdx);   // 자판기(부술 수 있는 물건)는 스테이지 사이에도 부술 수 있다
    if (S.phase !== 'wave') return [{ type: 'reject', reason: 'not_wave' }];
    const Z = zombies.get(zombieIdOf(c.victimId));
    const P = players.get(String(c.attackerId));
    if (!Z || Z.state === 'dead') return [{ type: 'reject', reason: 'unknown_zombie' }];
    if (!P || !P.connected || !P.alive) return [{ type: 'reject', reason: 'dead_attacker' }];
    const def = getDef(c.weaponId);
    if (!def || def.explosion) return [{ type: 'reject', reason: 'bad_weapon' }];
    if (!cardWeaponOk(P, def)) return [{ type: 'reject', reason: 'bad_weapon' }];
    if (def.slot === 1 && P.perks.sideMaster > 0) return [{ type: 'reject', reason: 'bad_weapon' }];   // 보조무기 마스터: 주무기 봉인
    const dist = Math.max(0, num(c.dist));
    const melee = !!def.melee;
    const k = P.perks;
    const shot = num(c.shotId, 0) | 0;
    const yasuo = def.id === 'ml_yasuo';
    if (yasuo) {
      const sw = P.yasuoSwing;
      // 칼은 광역이라 한 번 휘두르기로 여러 좀비를 맞힐 수 있다(연속 적중은 휘두르기마다 한 번만 센다). 공중 연타 중에는 휘두르지 않는다
      if (P.offer || P.yasuoUlt || !sw || sw.id !== c.shotId || S.clock - sw.at > 1200 || (c.kind !== 'slash' && c.kind !== 'stab')) return [{ type: 'reject', reason: 'bad_swing' }];
      const zp = Z.body.pos, op = sw.origin;
      const dx = zp[0] - op[0], dz = zp[2] - op[2], d = hyp2(dx, dz);
      const reach = Math.max(def.melee.slash.range, def.melee.stab.range) + MELEE_SLACK + (Z.boss ? 1.2 : 0);
      if (d > reach || Math.abs(zp[1] - op[1]) > 2.5 || (d > 0.2 && (dx * sw.dir[0] + dz * sw.dir[2]) / d < 0.2) ||
        (world && !lineOfSight(world, [op[0], op[1] + 1.1, op[2]], [zp[0], zp[1] + 1.1, zp[2]]))) return [{ type: 'reject', reason: 'out_of_range' }];
    }
    if (c.kind === 'wave') return [{ type: 'reject', reason: 'no_wave' }]; // 좌클릭 베기는 검기를 낼 수 없다
    if (c.kind === 'waveStab') {
      // 우클릭 찌르기 검기: 칼·증강·거리·검기 하나의 적중 상한을 검증한다.
      if (!melee || !(k.wave > 0)) return [{ type: 'reject', reason: 'no_wave' }];
      if (dist > k.wave + R.waveSlackM + (Z.boss ? 1.2 : 0)) return [{ type: 'reject', reason: 'out_of_range' }];
      if (!countWave(P.id, shot)) return [{ type: 'reject', reason: 'wave_cap' }];
    } else {
      const reach = melee ? Math.max(def.melee.slash.range, def.melee.stab.range) + MELEE_SLACK + (Z.boss ? 1.2 : 0) : def.maxRange * RANGE_SLACK;
      if (dist > reach) return [{ type: 'reject', reason: 'out_of_range' }];
    }
    // 관통: 같은 발로 여러 좀비를 맞히면 맞은 순서대로 70%씩 줄어든다(산탄은 펠릿이 나뉘어 맞으므로 줄이지 않는다)
    let nth = 0;
    if (shot > 0 && (def.pellets || 1) === 1 && !melee) {
      const last = shotCounts.get(P.id);
      nth = last && last.shotId === shot ? last.n + 1 : 0;
      shotCounts.set(P.id, { shotId: shot, n: nth });
      if (nth > Math.round(k.pierce || 0)) return [{ type: 'reject', reason: 'pierce' }];
    }
    // 보호막 강타(증강): 근접 무기로 맞히면(검기 말고) 보호막을 모두 써서 보호막 × shieldBash만큼 기본 피해에 더한다(증강 배율이 그 위에 곱해진다).
    // 칼은 한 번에 여러 마리를 맞힐 수 있는데, 보호막은 먼저 온 한 마리에만 쓰인다
    let bash = 0;
    if (melee && c.kind !== 'waveStab' && k.shieldBash > 0 && P.shield > 0) { bash = P.shield * k.shieldBash; P.shield = 0; }
    // 피해 공식은 화면의 피해 숫자(client.js)와 같은 함수를 쓴다. 치명타만 방장이 굴리고, 터지면 'crit' 이벤트로 쏜 사람 화면에 큰 숫자를 띄운다
    const hit = zombieHitDamage({ ...c, dist }, k, { boss: !!Z.boss, hpFrac: Z.hp / Z.maxHp, air: !!Z.fly }, { myHpFrac: P.hp / Math.max(1, P.maxHp), nth, air: !!P.air, baseBonus: bash });
    if (!hit) return [{ type: 'reject', reason: 'bad_weapon' }];
    let dmg = hit.dmg;
    let crit = false;
    if (k.crit > 0 && rng() < k.crit) { crit = true; dmg *= 1.5 + k.critDmg; }
    const ev = [];
    if (crit) ev.push({ type: 'crit', by: P.id, z: Z.id, dmg: Math.max(1, Math.round(dmg)) });
    else if (bash) ev.push({ type: 'bash', by: P.id, z: Z.id, dmg: Math.max(1, Math.round(dmg)) });   // 보호막 강타: 쏜 사람 화면에 큰 숫자
    hurtZombie(Z, dmg, P, { head: hit.head, crit, kind: melee ? 'melee' : 'shot' }, ev);
    // 밀어내기(공기총·BC-7 서류 가방): 총은 'shot', 칼은 휘두르기 'slash'·우클릭 'stab'. 검기('wave'·'waveStab')는 밀지 않는다
    const knock = def.knock && def.knock[melee ? c.kind : 'shot'];
    if (knock && P.pos) knockZombie(Z, P.pos, knock);
    maybeCards(ev);
    return ev;
  }
  /** 보스 뒤 1.7 m · 2.4 m 위의 공중 연타 자리. 방장 위치와 보스 방향으로만 계산한다 */
  function yasuoBehind(Z) {
    const p = Z.body.pos;
    return [p[0] + Math.sin(Z.yaw) * 1.7, p[1] + 2.4, p[2] + Math.cos(Z.yaw) * 1.7];
  }

  /**
   * 회오리가 보스에 닿았다: 그 보스 뒤 공중으로 옮겨 YASUO_ULT_MS 동안 무적·보스 묶기, 그동안 YASUO_ULT_STRIKES번 나눠 칼 찌르기 피해 합계 10배.
   * 타격마다 보스 둘레 YASUO_ULT_AOE_R 안의 다른 좀비도 함께 벤다(합계 칼 찌르기 10배). 다시 쓰려면 YASUO_ULT_COOLDOWN_MS를 기다린다
   */
  function startYasuoUlt(P, Z, ev) {
    if (P.yasuoUlt || !P.alive || Z.state === 'dead' || S.clock < P.yasuoUltReadyAt) return false;
    const stab = (boss, hpFrac, air) => zombieHitDamage({ weaponId: 'ml_yasuo', part: 'body', dist: 1, kind: 'stab' }, P.perks,
      { boss, hpFrac, air }, { myHpFrac: P.hp / Math.max(1, P.maxHp), air: false });
    const base = stab(true, Z.hp / Z.maxHp, !!Z.fly);
    if (!base) return false;
    const aoe = stab(false, 1);
    const pos = yasuoBehind(Z);
    P.yasuoUlt = { z: Z.id, until: S.clock + YASUO_ULT_MS, next: 1, damage: base.dmg * 10 / YASUO_ULT_STRIKES, aoe: aoe ? aoe.dmg * 10 / YASUO_ULT_STRIKES : 0, pos };
    P.yasuoUltReadyAt = S.clock + YASUO_ULT_COOLDOWN_MS;
    P.invulnUntil = Math.max(P.invulnUntil, P.yasuoUlt.until);
    P.pos = pos.slice();
    Z.frozenUntil = Math.max(Z.frozenUntil || 0, P.yasuoUlt.until);
    if (Z.state === 'wind') Z.state = 'move';
    if (Z.skill && Z.skill.phase === 'wind') Z.skill = null;
    // at = 보스 가슴(시선·칼날 폭풍 가운데), g = 보스 발 높이, r = 칼날 폭풍 반지름
    ev.push({ type: 'yasuo', kind: 'ult', by: P.id, z: Z.id, pos: pos.slice(), ms: YASUO_ULT_MS, at: yasuoAim(Z), g: Z.body.pos[1], r: YASUO_ULT_AOE_R });
    return true;
  }
  /** 공중 연타 중 시선이 향할 보스 가슴 높이 */
  function yasuoAim(Z) {
    const p = Z.body.pos;
    return [p[0], p[1] + 1.1 * (Z.scale || 1), p[2]];
  }
  /** 칼날 폭풍 한 번: 보스 둘레의 다른 좀비(벽 너머·다른 층 제외) */
  function yasuoAoe(P, Z, dmg, ev) {
    if (!(dmg > 0)) return;
    const c = yasuoAim(Z);
    for (const O of zombies.values()) {
      if (O === Z || O.state === 'dead') continue;
      const op = O.body.pos;
      if (hyp2(op[0] - c[0], op[2] - c[2]) > YASUO_ULT_AOE_R + O.radius || Math.abs(op[1] - Z.body.pos[1]) > 3) continue;
      if (world && !lineOfSight(world, c, [op[0], op[1] + 1, op[2]])) continue;
      hurtZombie(O, dmg, P, { kind: 'melee' }, ev);
    }
  }

  /** 공중 연타가 끝났다: 보스 뒤(보스가 쓰러졌으면 마지막 자리) 바닥에 내려선다 */
  function landYasuo(P, ev) {
    const ult = P.yasuoUlt;
    if (!ult) return;
    const Z = zombies.get(ult.z);
    const air = Z && Z.state !== 'dead' ? yasuoBehind(Z) : ult.pos;
    const gy = world ? getGroundY(world, air[0], air[2], air[1] + 1) : air[1] - 2.4;
    const pos = [air[0], Number.isFinite(gy) ? gy : air[1] - 2.4, air[2]];
    P.yasuoUlt = null;
    P.pos = pos;
    ev.push({ type: 'yasuo', kind: 'land', by: P.id, z: ult.z, pos: pos.slice() });
  }

  /** 다섯 번에 나눠 정확히 칼 기본 피해 10배. 보스가 먼저 쓰러지면 남은 타격은 생략한다 */
  function stepYasuoUlts(ev) {
    for (const P of players.values()) {
      const ult = P.yasuoUlt;
      if (!ult || !P.alive) continue;
      const Z = zombies.get(ult.z);
      if (Z && Z.state !== 'dead') { ult.pos = yasuoBehind(Z); P.pos = ult.pos.slice(); }
      while (ult.next <= YASUO_ULT_STRIKES && S.clock >= ult.until - YASUO_ULT_MS + (YASUO_ULT_MS / YASUO_ULT_STRIKES) * ult.next) {
        ult.next++;
        if (Z && Z.state !== 'dead') { yasuoAoe(P, Z, ult.aoe, ev); hurtZombie(Z, ult.damage, P, { kind: 'melee' }, ev); }
      }
      if (S.clock >= ult.until) landYasuo(P, ev);
    }
  }

  /** 회오리는 적중 주장 없이 방장이 직접 이동·충돌 판정한다. 맞은 좀비는 띄워 묶고(보스는 공중 연타), 벽 너머의 좀비는 맞지 않는다 */
  function stepYasuoTornadoes(dt, ev) {
    for (let i = yasuoTornadoes.length - 1; i >= 0; i--) {
      const t = yasuoTornadoes[i];
      const P = players.get(t.owner);
      if (!P || !P.alive || !P.connected || t.left <= 0) { yasuoTornadoes.splice(i, 1); continue; }
      const step = Math.min(t.left, YASUO_TORNADO_SPEED * dt);
      const [x0, y0, z0] = t.pos, [dx, dy, dz] = t.dir;
      const x1 = x0 + dx * step, y1 = y0 + dy * step, z1 = z0 + dz * step;
      if (world && !lineOfSight(world, t.pos, [x1, y1, z1])) { yasuoTornadoes.splice(i, 1); continue; }
      t.pos[0] = x1; t.pos[1] = y1; t.pos[2] = z1; t.left -= step;
      for (const Z of zombies.values()) {
        if (Z.state === 'dead' || t.hit.has(Z.id)) continue;
        const zp = Z.body.pos;
        const along = clamp((zp[0] - x0) * dx + (zp[1] + 0.9 - y0) * dy + (zp[2] - z0) * dz, 0, step);
        if (hyp2(zp[0] - x0 - dx * along, zp[2] - z0 - dz * along) > YASUO_TORNADO_RADIUS + Z.radius ||
          Math.abs(zp[1] + 0.9 - y0 - dy * along) > (Z.boss ? 3.2 : 2.2)) continue;
        if (world && !lineOfSight(world, [x0 + dx * along, y0 + dy * along, z0 + dz * along],
          [zp[0], zp[1] + 1, zp[2]])) continue;
        t.hit.add(Z.id);
        knockZombie(Z, [zp[0] - t.dir[0], zp[1], zp[2] - t.dir[2]], { speed: 10, up: 65 });
        // 보스: 공중 연타(재사용 대기 중이면 보통 회오리 피해, 대기 시간을 알린다)
        if (Z.boss && startYasuoUlt(P, Z, ev)) continue;
        if (Z.boss && !P.yasuoUlt) ev.push({ type: 'yasuo', kind: 'ultCd', by: P.id, leftMs: Math.max(0, Math.round(P.yasuoUltReadyAt - S.clock)) });
        if (!Z.boss) Z.frozenUntil = Math.max(Z.frozenUntil || 0, S.clock + 1500);
        const hit = zombieHitDamage({ weaponId: 'ml_yasuo', part: 'body', dist: 1, kind: 'stab' }, P.perks,
          { boss: !!Z.boss, hpFrac: Z.hp / Z.maxHp, air: !!Z.fly }, { myHpFrac: P.hp / Math.max(1, P.maxHp), air: false });
        if (hit) hurtZombie(Z, hit.dmg, P, { kind: 'melee' }, ev);
      }
      if (t.left <= 0) yasuoTornadoes.splice(i, 1);
    }
  }


  /** 검기 하나(사수·shotId)가 맞힌 수를 센다. waveMaxHits를 넘으면 false. 사수마다 최근 검기 8개만 기억한다 */
  function countWave(id, shot) {
    let m = waveCounts.get(id);
    if (!m) { m = new Map(); waveCounts.set(id, m); }
    const n = m.get(shot) || 0;
    if (n >= R.waveMaxHits) return false;
    m.delete(shot);
    m.set(shot, n + 1);
    while (m.size > 8) m.delete(m.keys().next().value);
    return true;
  }

  /** 폭발 종류 → 폭발 값을 가진 무기(없으면 손 수류탄). 물건 피해의 거리·세기 상한을 잰다 */
  const BLAST_WEAPON = Object.freeze({ gl: 'gl_m32', rocket: 'rl_b9' });
  /**
   * 폭발이 자판기·탈것(승용차·버스)을 깎는다. 화면이 반경 안·가리지 않은 물건을 'b번호'와 피해(거리로 줄인 폭발 값)로 싣는다.
   * 피해는 좀비와 같은 수류탄 공식(nadeDamage, 보스 아님)이고 사람이 던진 폭발만 센다. 유리(스크린 도어 등)와 특이점포·번개·도끼·말뚝은 닿지 않는다.
   * 방장은 폭심이 물건 상자에서 그 종류 폭발 반경의 3배(폭발 반경 증강 최대) 안인지, 던진 사람 120 m 안인지 본다
   */
  function blastProps(c, P) {
    const ev = [];
    if (!props.length || c.kind === 'gravity' || c.kind === 'bolt' || c.kind === 'axe' || c.kind === 'stake') return ev;
    const at = pos3(c.center);
    if (!at || (P.pos && hyp2(at[0] - P.pos[0], at[2] - P.pos[2]) > 120)) return ev;
    const ex = (getDef(BLAST_WEAPON[c.kind] || 'gr_frag') || getDef('gr_frag')).explosion;
    const reach = ex.radius * 3 + 0.5;
    const done = new Set();
    for (const v of Array.isArray(c.victims) ? c.victims : []) {
      const i = propIdOf(v && v.id);
      const pr = i >= 0 ? props[i] : null;
      if (!pr || done.has(i) || pr.broken || (!pr.vehicle && pr.b.mat === 'glass')) continue;
      done.add(i);
      const b = pr.b;
      const d = Math.hypot(Math.max(b.minX - at[0], 0, at[0] - b.maxX), Math.max(b.minY - at[1], 0, at[1] - b.maxY), Math.max(b.minZ - at[2], 0, at[2] - b.maxZ));
      if (d > reach) continue;
      const dmg = nadeDamage(Math.min(ex.max, Math.max(0, num(v.dmg))), P.perks, false, c.kind);
      if (!(dmg > 0)) continue;
      if (pr.vehicle) { ev.push(...hurtVehicle(pr, dmg, P.id)); continue; }
      pr.hp -= dmg;
      if (pr.hp <= 0) ev.push(...breakProp(pr, P));
    }
    return ev;
  }

  /**
   * 수류탄·발사체 폭발. victims = 폭발 반경 안의 좀비('z번호')·자판기·탈것('b번호')과 피해(던진 사람의 폭발 반경 증강을 반영해 화면이 잰다).
   * kind = 'gl'(유탄 발사기) | 'rocket'(바주카포) | 'c4'(C4 증강으로 붙는 손 수류탄) | 없음(손으로 던진 수류탄).
   * 손으로 던진 수류탄(C4 포함)에만 수류탄 증강이 붙는다: 화염(터진 자리에 불길) · 빙결(맞은 좀비가 얼어붙음) · 어그로(분신). center가 있어야 한다
   */
  function claimExplosion(c = {}) {
    if (S.phase === 'over' || S.phase === 'warmup') return [];
    const P = players.get(String(c.attackerId));
    if (!P) return [];
    if (c.kind === 'smoke') return [];
    if (c.kind === 'flash' || c.kind === 'molotov' || c.kind === 'bowling') {
      const at = pos3(c.center);
      if (S.phase !== 'wave' || !at || (P.pos && hyp2(at[0] - P.pos[0], at[2] - P.pos[2]) > 80)) return [];
      if (c.kind === 'molotov') addField(P, at, true);
      else if (c.kind === 'flash') {
        for (const Z of zombies.values()) {
          if (Z.state === 'dead') continue;
          const p = Z.body.pos, chest = [p[0], p[1] + Z.scale, p[2]];
          if (Math.hypot(chest[0] - at[0], chest[1] - at[1], chest[2] - at[2]) <= 6 &&
              (!world || lineOfSight(world, at, chest))) holdZombie(Z, Z.boss ? 1000 : 2000, 'stunUntil');
        }
      } else {
        const v = c.victims?.[0];
        const Z = P.cards.includes('allRandom') && v && isZombieId(v.id) ? zombies.get(zombieIdOf(v.id)) : null;
        if (!Z || Z.state === 'dead' || hyp2(Z.body.pos[0] - at[0], Z.body.pos[2] - at[2]) > 2 ||
            Math.abs(Z.body.pos[1] - at[1]) > 1.3) return [];
        const ev = [];
        hurtZombie(Z, nadeDamage(100, P.perks, !!Z.boss, 'bowling', !!Z.fly), P, { kind: 'nade' }, ev);
        knockZombie(Z, at, BOWLING_KNOCK);
        maybeCards(ev);
        return ev;
      }
      return [];
    }
    const ev = blastProps(c, P);   // 자판기·탈것은 스테이지 사이에도 폭발에 깎인다
    if (S.phase !== 'wave') return ev;
    const k = P.perks;
    const hit = [];
    // 특이점포: 피해 없이 반경 안의 좀비를 폭심 한 점으로 끌어당긴다(무기가 특이점포일 때만, 사수 근처 90 m 안에서 터진 것만)
    if (c.kind === 'gravity') {
      const at = pos3(c.center);
      if (!P.cards.includes('sideGravity')) return [];
      if (!at || (P.pos && hyp2(at[0] - P.pos[0], at[2] - P.pos[2]) > 90)) return [];
      for (const v of Array.isArray(c.victims) ? c.victims : []) {
        if (!v || !isZombieId(v.id)) continue;
        const Z = zombies.get(zombieIdOf(v.id));
        if (!Z || Z.state === 'dead') continue;
        pullZombie(Z, at);
      }
      return ev;
    }
    // 제우스의 번개는 카드를 고른 사람만, 처음 맞은 좀비 + 다섯 번 튄 좀비까지. 투척 도끼는 닿은 좀비 하나마다 따로 주장한다
    if (c.kind === 'bolt' && !P.cards.includes('zeus')) return [];
    const cap = c.kind === 'bolt' ? 6 : c.kind === 'axe' ? 1 : Infinity;
    for (const v of Array.isArray(c.victims) ? c.victims : []) {
      if (hit.length >= cap) break;
      if (!v || !isZombieId(v.id)) continue;   // 이 모드에는 아군 피해가 없다(자기 수류탄도)
      const Z = zombies.get(zombieIdOf(v.id));
      if (!Z || Z.state === 'dead') continue;
      hurtZombie(Z, nadeDamage(v.dmg, k, !!Z.boss, c.kind, !!Z.fly), P, { kind: 'nade' }, ev);
      hit.push(Z);
    }
    const center = pos3(c.center);
    const launcher = c.kind === 'gl' || c.kind === 'rocket' || c.kind === 'stake' || c.kind === 'axe' || c.kind === 'bolt';
    // 던진 사람 근처(80 m)에서 터진 것만 효과를 붙인다(엉뚱한 자리에 분신·불길이 생기지 않게)
    if (!launcher && center && (!P.pos || hyp2(center[0] - P.pos[0], center[2] - P.pos[2]) < 80)) {
      if (k.nadeFreeze > 0) for (const Z of hit) freezeZombie(Z, P);
      if (k.nadeFire > 0) addField(P, center);
      if (k.nadeDecoy > 0) addDecoy(P, center);
    }
    maybeCards(ev);
    return ev;
  }

  /* ------------------------------------------------------------------ 길찾기 */
  function updateFlow() {
    if (!nav || typeof nav.flowField !== 'function') { S.flowOk = false; return; }
    if (S.clock - S.flowAt < R.flowMs) return;
    S.flowAt = S.clock;
    // 분신이 서 있으면 좀비는 분신으로 몰려간다(어그로). 증강을 고르는 사람(멀티)은 좀비가 쫓지 않는다
    const from = decoys.size ? [...decoys.values()].filter((D) => D.alive) : aliveList().filter(targetable);
    const src = from.map((T) => T.pos).filter(Boolean).map((p) => ({ x: p[0], y: p[1], z: p[2] }));
    S.flowOk = src.length ? !!nav.flowField(src, 260) : false;
  }

  /* ------------------------------------------------------------------ 좀비 이동 · 공격 */
  const grid = new Map();
  function rebuildGrid() {
    grid.clear();
    for (const Z of zombies.values()) {
      if (Z.state === 'dead') continue;
      const k = (Math.floor(Z.body.pos[0] / 2) * 73856093) ^ (Math.floor(Z.body.pos[2] / 2) * 19349663);
      let a = grid.get(k);
      if (!a) { a = []; grid.set(k, a); }
      a.push(Z);
    }
  }
  function neighbors(Z, out) {
    out.length = 0;
    const cx = Math.floor(Z.body.pos[0] / 2), cz = Math.floor(Z.body.pos[2] / 2);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const a = grid.get(((cx + dx) * 73856093) ^ ((cz + dz) * 19349663));
      if (a) for (const O of a) if (O !== Z) out.push(O);
    }
    return out;
  }
  const nb = [];

  /** 노릴 표적: 가까운 분신 → 가까운 사람. 증강을 고르는 사람은 고르지 않고, 노리던 사람이 고르기 시작하면 바로 다른 표적을 찾는다(없으면 null) */
  function chooseTarget(Z) {
    const prevId = Z.target;
    if (S.clock < Z.targetAt && prevId) {
      const T = targetById(prevId);
      if (targetable(T)) return T;
    }
    // 노리던 표적을 더는 노릴 수 없어(고르기 시작·쓰러짐·분신이 사라짐) 억지로 바꾸는가. 그때는 다가간 기록을 새로 시작한다
    // (예전 표적 옆에서 싸우던 좀비가 막힌 것으로 잘못 보여 먼 좀비 문으로 다시 나오지 않게)
    const forced = prevId != null && !targetable(targetById(prevId));
    Z.targetAt = S.clock + TARGET_MS;
    let best = null, bd = Infinity;
    // 분신(어그로 수류탄)이 decoyPullM 안에 있으면 사람보다 먼저 노린다
    for (const D of decoys.values()) {
      if (!D.alive) continue;
      const d = hyp2(D.pos[0] - Z.body.pos[0], D.pos[2] - Z.body.pos[2]) + Math.abs(D.pos[1] - Z.body.pos[1]) * 2;
      if (d < R.decoyPullM && d < bd) { bd = d; best = D; }
    }
    if (!best) {
      for (const P of aliveList()) {
        if (!targetable(P)) continue;
        const d = hyp2(P.pos[0] - Z.body.pos[0], P.pos[2] - Z.body.pos[2]) + Math.abs(P.pos[1] - Z.body.pos[1]) * 2;
        if (d < bd) { bd = d; best = P; }
      }
    }
    Z.target = best ? best.id : null;
    if (forced && Z.target !== prevId) { Z.bestDist = Infinity; Z.progressAt = S.clock; }
    return best;
  }

  function faceTo(Z, tx, tz, dt, rate = 10) {
    const want = Math.atan2(-(tx - Z.body.pos[0]), -(tz - Z.body.pos[2]));
    let d = want - Z.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    Z.yaw += d * Math.min(1, dt * rate);
  }

  /**
   * 비행 좀비: 공중에서 움직인다. 노리는 사람의 발보다 FLY_CRUISE 높이(천장이 있으면 그 아래, 바닥보다는 늘 FLY_HEIGHT 위)로
   * 오르내리며 수평으로 곧장 날고, 앞이 막히면 먼저 위로 올라 넘는다. 오를 수도 없으면(천장) 잠깐 바닥 길찾기 방향을 빌린다.
   * T가 없으면(끌려가는 중 등) 지금 높이를 지킨다.
   */
  function flyMove(Z, vx, vz, dt, T) {
    const p = Z.body.pos;
    const floorAt = (x, z) => { const g = world ? getGroundY(world, x, z, p[1] + 0.5) : -Infinity; return Number.isFinite(g) ? g : -Infinity; };
    const floor = floorAt(p[0], p[2]);
    // 순항 높이: 날아오른 보스(전설의 화룡)는 Z.cruise, 그 밖에는 정의의 cruise 또는 FLY_CRUISE
    let want = T && T.pos ? T.pos[1] + num(Z.cruise != null ? Z.cruise : (Z.boss || Z.t || {}).cruise, FLY_CRUISE) : p[1];
    if (world) {
      const up = raycastWorld(world, [p[0], p[1] + 0.6, p[2]], [0, 1, 0], FLY_CRUISE + FLY_BODY + 2);
      if (up) want = Math.min(want, p[1] + 0.6 + up.dist - FLY_BODY - 0.2);
    }
    want = Math.max(want, floor + FLY_HEIGHT);
    const vy = clamp((want - p[1]) * 2.5, -FLY_CLIMB, FLY_CLIMB);
    const clear = (a, b) => !world || (lineOfSight(world, [a[0], a[1] + 0.12, a[2]], [b[0], b[1] + 0.12, b[2]]) &&
      lineOfSight(world, [a[0], a[1] + FLY_BODY - 0.15, a[2]], [b[0], b[1] + FLY_BODY - 0.15, b[2]]));
    let nx = p[0] + vx * dt, nz = p[2] + vz * dt;
    let ny = Math.max(p[1] + vy * dt, floorAt(nx, nz) + 0.3);
    if (!clear(p, [nx, ny, nz])) {
      // 앞이 막혔다: 제자리에서 위로 오른다. 오를 수도 없으면 잠깐 바닥 길찾기를 따른다
      nx = p[0]; nz = p[2]; ny = p[1] + FLY_CLIMB * dt;
      if (!clear(p, [nx, ny, nz])) {
        Z.flyNavUntil = S.clock + FLY_NAV_MS;
        Z.body.vel[0] = Z.body.vel[1] = Z.body.vel[2] = 0;
        return;
      }
    }
    Z.body.vel[0] = (nx - p[0]) / dt; Z.body.vel[1] = (ny - p[1]) / dt; Z.body.vel[2] = (nz - p[2]) / dt;
    p[0] = nx; p[1] = ny; p[2] = nz;
  }

  const wish = { x: 0, z: 0, jump: false };
  function moveZombie(Z, T, dt, speedK) {
    const p = Z.body.pos;
    let dirX = 0, dirZ = 0;
    if (T && T.pos) {
      const dx = T.pos[0] - p[0], dz = T.pos[2] - p[2];
      const d = hyp2(dx, dz);
      const fly = Z.fly;
      // 비행 좀비는 곧장 난다(막혀서 오를 수도 없을 때만 잠깐 바닥 길찾기). 걷는 좀비는 가까우면 보이는지 확인하고 곧장, 멀면 흐름장
      if (fly) Z.los = !(S.clock < (Z.flyNavUntil || 0));
      else if (d < 9 && S.clock >= Z.losAt) {
        Z.losAt = S.clock + LOS_MS;
        // 강시는 높이 뛰어다녀 공중·지붕 위에서도 보이면 곧장 다가간다(흐름장은 바닥 칸이라 지붕 위에서 헤맨다)
        Z.los = !world || (Math.abs(T.pos[1] - p[1]) < (Z.t && Z.t.pogo ? 6 : 1.2) && lineOfSight(world, [p[0], p[1] + 1.2, p[2]], [T.pos[0], T.pos[1] + 1.0, T.pos[2]]));
      } else if (d >= 9) Z.los = false;
      // 강시가 곧장 가다 막혀(탁자·기둥) 다가가지 못하면 잠깐 흐름장(바닥 길찾기)을 따른다
      const pogo = !!(Z.t && Z.t.pogo);
      if (pogo && S.clock < (Z.pogoNavUntil || 0)) Z.los = false;
      let step = null;
      if (!Z.los && S.flowOk) {
        const g = fly && world ? getGroundY(world, p[0], p[2], p[1] + 0.5) : NaN;
        step = nav.flowStep(fly ? { x: p[0], y: Number.isFinite(g) ? g : p[1] - FLY_HEIGHT, z: p[2] } : p, Z.node);
      }
      if (step) Z.node = step.node;
      if (step && step.next) {
        const tx = step.next.x - p[0], tz = step.next.z - p[2];
        const l = hyp2(tx, tz) || 1;
        dirX = tx / l; dirZ = tz / l;
        if (step.next.jump && !pogo && Z.body.onGround && S.clock >= Z.jumpAt) { wish.jump = true; Z.jumpAt = S.clock + JUMP_GAP_MS; }
      } else if (d > 0.01) { dirX = dx / d; dirZ = dz / d; }
      // 다가가고 있는지(막혀서 제자리면 점프해 보고, 오래 막히면 다시 나온다)
      if (d < Z.bestDist - 0.5) { Z.bestDist = d; Z.progressAt = S.clock; }
      if (pogo && Z.los && S.clock - Z.progressAt > 1500) { Z.pogoNavUntil = S.clock + 2500; Z.progressAt = S.clock; Z.bestDist = d; }
    }
    // 서로 밀어내기
    let sx = 0, sz = 0;
    for (const O of neighbors(Z, nb)) {
      if (Math.abs(O.body.pos[1] - p[1]) > 1) continue;
      const ox = p[0] - O.body.pos[0], oz = p[2] - O.body.pos[2];
      const d = hyp2(ox, oz);
      const want = (Z.radius + O.radius) * 1.15;
      if (d < want && d > 1e-4) { const k = (want - d) / want; sx += (ox / d) * k; sz += (oz / d) * k; }
    }
    dirX += sx * 1.4; dirZ += sz * 1.4;
    const l = hyp2(dirX, dirZ);
    if (l > 1) { dirX /= l; dirZ /= l; }
    const sp = Z.speed * speedK;
    wish.x = dirX * sp; wish.z = dirZ * sp;
    // 강시: 땅에 닿아 restMs가 지나면 곧바로 다시 높이 뛴다(걷지 않는다). 뛸 때 정한 방향으로 날아가 공중에서는 방향을 틀지 않는다.
    // 머리 위가 막혔거나(지붕 아래) 날아갈 길에 지붕·차처럼 1.5 m 넘게 높은 곳이 있으면 낮게 뛴다(lowV): 지붕 위로 올라가 헤매지 않게.
    // 탁자처럼 낮은 것은 높이 뛰어 넘는다. 노리는 사람이 높은 곳에 있으면 그대로 높이 뛰어 따라 올라간다
    const pg = Z.t && Z.t.pogo;
    let pogoV = pg ? pg.jumpV : 0;
    if (pg && Z.body.onGround && S.clock >= Z.jumpAt) {
      wish.jump = true;
      Z.pogoWish = [wish.x, wish.z];
      if (world && !(T && T.pos && T.pos[1] - p[1] > 0.6)) {
        const t = (2 * pg.jumpV) / -PLAYER_GRAVITY;
        let low = !!raycastWorld(world, [p[0], p[1] + 1.8, p[2]], [0, 1, 0], 3);
        for (let k = 1; k <= 4 && !low; k++) {
          const g = getGroundY(world, p[0] + wish.x * t * k / 4, p[2] + wish.z * t * k / 4, p[1] + 4.5, Z.radius);
          if (Number.isFinite(g) && g > p[1] + 1.5) low = true;
        }
        if (low) pogoV = pg.lowV;
      }
    } else if (pg && !Z.body.onGround && Z.pogoWish) { wish.x = Z.pogoWish[0]; wish.z = Z.pogoWish[1]; }
    if (Z.fly) flyMove(Z, wish.x, wish.z, dt, T);
    else if (world) {
      const before = hyp2(Z.body.vel[0], Z.body.vel[2]);
      moveCharacter(world, Z.body, wish, dt, { radius: Z.radius, height: Math.min(2.4, 1.8 * Math.min(1.3, Z.scale)), jumpV: pg ? pogoV : Z_JUMP_V });
      const after = hyp2(Z.body.vel[0], Z.body.vel[2]);
      if (sp > 0.5 && after < sp * 0.25 && before < sp * 0.4) Z.stuck += dt * 1000; else Z.stuck = Math.max(0, Z.stuck - dt * 2000);
      if (!pg && Z.stuck > 500 && Z.body.onGround && S.clock >= Z.jumpAt) { wish.jump = true; Z.jumpAt = S.clock + JUMP_GAP_MS; moveCharacter(world, Z.body, { x: wish.x, z: wish.z, jump: true }, 0.0001, { radius: Z.radius, jumpV: Z_JUMP_V }); Z.stuck = 0; }
    } else {
      p[0] += wish.x * dt; p[2] += wish.z * dt;
      Z.body.vel[0] = wish.x; Z.body.vel[2] = wish.z;
      // 벽 없는 시험장: 강시의 뜀만 위아래로 따로 셈한다(뛴 높이로 다시 내려앉는다)
      if (pg) {
        if (Z.body.onGround && wish.jump) { Z.body.onGround = false; Z.body.vel[1] = pg.jumpV; Z.pogoFloor = p[1]; }
        if (!Z.body.onGround) {
          Z.body.vel[1] += PLAYER_GRAVITY * dt;
          p[1] += Z.body.vel[1] * dt;
          if (p[1] <= Z.pogoFloor) { p[1] = Z.pogoFloor; Z.body.vel[1] = 0; Z.body.onGround = true; }
        }
      }
    }
    wish.jump = false;
    if (Math.abs(wish.x) + Math.abs(wish.z) > 0.05) faceTo(Z, p[0] + wish.x, p[2] + wish.z, dt, 8);
    if (p[1] < -30) recycle(Z);
  }

  /** 떨어졌거나 오래 막힌 좀비: 다른 자리에서 다시 나온다(체력은 그대로). 열차 맵에서 열차 문이 닫혀 있으면 줄 끝으로 돌아가 다음 열차로 나온다 */
  function recycle(Z) {
    if (train && !doorsOpen()) { requeue(Z); return; }
    const at = pickSpawnPoint(R.spawnSafeM, bigZombie(Z));
    Z.body.pos[0] = at[0]; Z.body.pos[1] = at[1] + (Z.fly ? FLY_HEIGHT : 0); Z.body.pos[2] = at[2];
    Z.body.vel[0] = Z.body.vel[1] = Z.body.vel[2] = 0;
    Z.state = 'rise'; Z.until = S.clock + 600; Z.node = -1; Z.progressAt = S.clock; Z.bestDist = Infinity; Z.stuck = 0; Z.stillPos = null;
  }

  function stepZombie(Z, dt, ev) {
    const now = S.clock;
    if (Z.state === 'dead') return;
    if (Z.slowUntil && now > Z.slowUntil) { Z.slowUntil = 0; Z.slowMul = 1; }
    if (Z.hasteUntil && now > Z.hasteUntil) { Z.hasteUntil = 0; Z.hasteMul = 1; }
    if (Z.armorUntil && now > Z.armorUntil) { Z.armorUntil = 0; Z.armorMul = 1; }
    if (Z.boss && !Z.enraged && Z.hp < Z.maxHp * Z.boss.enrage.at) { Z.enraged = true; ev.push({ type: 'enrage', z: Z.id, boss: Z.boss.id }); }
    if (Z.boss && Z.boss.flight && !Z.aloft && Z.state !== 'rise' && Z.hp <= Z.maxHp * Z.boss.flight.at) takeOff(Z, ev);
    if (Z.state === 'rise') { if (now >= Z.until) Z.state = 'move'; else return; }
    if (Z.boss && Z.boss.bats) batTick(Z);
    if (Z.boss && Z.boss.meteor && Z.hp < Z.maxHp * Z.boss.meteor.at) meteorTick(Z);
    // 뛰어오르던 러너가 밀리거나 얼거나 끌려가면 뜀은 끊긴다(그 자리에서 떨어진다)
    if (Z.hop && (Z.knockUntil > now || Z.frozenUntil > now || Z.stunUntil > now || Z.pullUntil > now)) Z.hop = null;
    // 밀려 날아가는 중(공기총·BC-7 서류 가방): 날아가다 땅에 닿을 때까지 아무것도 못 한다(얼어 있어도 날아간다)
    if (Z.knockUntil > now) { stepKnock(Z, dt); return; }
    // 얼어붙음: 제자리에 서서 아무것도 못 한다
    if (Z.frozenUntil > now || Z.stunUntil > now) { Z.body.vel[0] = Z.body.vel[2] = 0; if (world && !Z.fly) moveCharacter(world, Z.body, { x: 0, z: 0 }, dt, { radius: Z.radius }); return; }
    // 특이점포에 끌려가는 중: 폭심으로 빨려 들어가고, 닿으면 그 자리에서 멈춘다(보스는 느리게). 그동안 때리지 못한다
    if (Z.pullUntil > now && Z.pullTo) {
      const p0 = Z.body.pos;
      const dx0 = Z.pullTo[0] - p0[0], dz0 = Z.pullTo[2] - p0[2];
      const d0 = hyp2(dx0, dz0);
      const sp0 = d0 > 0.35 ? GRAVITY_PULL_SPEED * (Z.boss ? 0.45 : 1) : 0;
      const wish0 = { x: sp0 > 0 ? (dx0 / d0) * sp0 : 0, z: sp0 > 0 ? (dz0 / d0) * sp0 : 0 };
      if (Z.fly) flyMove(Z, wish0.x, wish0.z, dt);
      else if (world) moveCharacter(world, Z.body, wish0, dt, { radius: Z.radius, height: Math.min(2.4, 1.8 * Math.min(1.3, Z.scale)) });
      else { p0[0] += wish0.x * dt; p0[2] += wish0.z * dt; Z.body.vel[0] = wish0.x; Z.body.vel[2] = wish0.z; }
      if (sp0 > 0) faceTo(Z, Z.pullTo[0], Z.pullTo[2], dt, 8);
      Z.progressAt = now; Z.bestDist = Infinity; Z.stuck = 0;
      return;
    }
    if (Z.grabRecoverUntil > now) return;
    // 러너가 높은 곳으로 뛰어오르는 중
    if (Z.hop) { stepHop(Z); return; }
    // 공중 자폭 새: 정해진 사람에게만 곧장 날아가 터진다(표적 고르기·공격 없이)
    if (isBird(Z)) { stepBird(Z, dt, ev); return; }
    const T = chooseTarget(Z);
    const rage = Z.enraged ? Z.boss.enrage : null;
    const speedK = Z.slowMul * Z.hasteMul * (rage ? rage.speed : 1);
    if (Z.aloft) { stepAloft(Z, T, dt, ev, speedK); return; }
    if (Z.skill) { stepSkill(Z, T, dt, ev); return; }
    if (Z.boss && T && trySkill(Z, T, ev)) return;
    // 공격하지 않는 보스(핵심 연구원): 사람을 쫓거나 때리지 않고 맵을 돌아다니기만 한다(4~7초마다 방향을 새로 굴리고, 막히면 바꾼다)
    if (Z.boss && Z.boss.passive) {
      if (now >= Z.roamUntil) { Z.rangedAt = now + 4000 + rng() * 3000; startRoam(Z); }
      roam(Z, T, dt, speedK);
      return;
    }
    if (!T || !T.pos) {
      // 노릴 사람이 없다(모두 증강을 고르는 중 등): 제자리에 선다. 막힌 것이 아니므로 다가간 기록을 새로 두고, 휘두르던 공격은 거둔다
      Z.body.vel[0] = Z.body.vel[2] = 0;
      Z.progressAt = S.clock; Z.bestDist = Infinity;
      if (Z.state === 'wind') { Z.state = 'move'; Z.windRanged = false; Z.windGrab = false; Z.grabAim = null; }
      if (world && !Z.fly) moveCharacter(world, Z.body, { x: 0, z: 0 }, dt, { radius: Z.radius });
      return;
    }
    const p = Z.body.pos;
    const dx = T.pos[0] - p[0], dz = T.pos[2] - p[2], dy = T.pos[1] - p[1];
    const d = hyp2(dx, dz);
    const reach = Z.range * (0.75 + 0.25 * Math.min(1.6, Z.scale)) + PLAYER_R;
    // 공격 예고(휘두르기) 중
    if (Z.state === 'wind') {
      // 그랩 예고 중에는 예고를 시작할 때 겨눈 쪽을 그대로 본다(그 선 밖으로 비켜서면 피한다)
      if (Z.windGrab && Z.grabAim) faceTo(Z, Z.grabAim[0], Z.grabAim[2], dt, 12);
      else faceTo(Z, T.pos[0], T.pos[2], dt, 12);
      if (world && !Z.fly) moveCharacter(world, Z.body, { x: 0, z: 0 }, dt, { radius: Z.radius });
      if (now < Z.until) return;
      Z.state = 'move';
      Z.attackReady = now + Z.attackMs * (rage ? rage.cd : 1);
      if (Z.t && Z.t.explode) { killSelfExplode(Z, ev); return; }
      if (Z.windRanged) { Z.windRanged = false; shootSpit(Z, T, rage); startRoam(Z); return; }
      if (Z.windGrab) { Z.windGrab = false; shootGrab(Z, T); return; }
      // 평타는 보통 밀쳐내지만, 사슬꾼은 피격자를 띄우지 않고 기절만 건다.
      if (d <= reach * 1.3 && Math.abs(dy) < 1.8) {
        const before = T.hitUntil;
        const stun = Z.t && Z.t.stun;
        hurtTarget(T, Z.dmg * (rage && !(Z.boss && Z.boss.fixedDamage) ? rage.dmg : 1), Z, ev, { melee: true, knock: stun ? 0 : clamp(Z.scale, 0.8, 1.8) });
        if (stun && !T.decoy && T.alive && T.hitUntil !== before) ev.push({ type: 'stun', id: T.id, ms: stun.ms });
      }
      return;
    }
    // 러너: 노리는 사람이 걸어서 못 닿는 높은 곳(방음벽·관광버스 지붕 위 등)에 있고 더 다가가지 못하고 있으면 그 자리로 뛰어오른다
    const lp = Z.t && Z.t.leap && !T.decoy ? Z.t.leap : null;
    if (lp && now >= Z.hopAt && dy >= HOP_MIN_UP && dy <= lp.up * DIF.jump && d <= lp.range && now - Z.progressAt > lp.stallMs && startHop(Z, T, lp)) return;
    // 원거리 적(산성 좀비·비행 좀비·마녀·폭격 하피): 쿨타임이 끝났고 사거리 안에서 보이면 한 발 쏜다(분신에게는 다가가 할퀸다).
    // 쏜 뒤에는 쿨타임이 끝날 때까지 무작위 방향으로 돌아다니다가(roam) 다시 다가가 쏜다.
    // 3 m 안은 할퀴는 거리라 쏘지 않는다. 다만 높이 차이로 할퀼 수 없으면(머리 위를 나는 적·높은 곳의 사람) 가까워도 쏜다
    const rg = !T.decoy ? rangedOf(Z) : null;
    if (rg && now >= Z.rangedAt && d <= rg.range && (d > 3 || Math.abs(dy) >= 1.6)) {
      if (world && !lineOfSight(world, [p[0], p[1] + 1.4, p[2]], [T.pos[0], T.pos[1] + 1.2, T.pos[2]])) Z.rangedAt = now + 600;
      else {
        Z.state = 'wind'; Z.until = now + rg.windupMs; Z.windRanged = true; Z.rangedAt = now + rg.every * (0.8 + rng() * 0.4) * (rage ? rage.cd : 1) / (Z.boss ? DIF.bossSkillRate : 1);
        return;
      }
    }
    // 사슬꾼: 그랩(쿨타임마다). 보이는 사람에게만 던진다
    const gb = Z.t && Z.t.grab && !T.decoy ? Z.t.grab : null;
    if (gb && now >= Z.grabAt && d <= gb.range && d > 3) {
      if (world && !lineOfSight(world, [p[0], p[1] + 1.4, p[2]], [T.pos[0], T.pos[1] + 1.2, T.pos[2]])) Z.grabAt = now + 600;
      else {
        Z.state = 'wind'; Z.until = now + gb.windupMs; Z.windGrab = true; Z.grabAt = now + gb.every;
        // 현재 수평 속도로 예고+비행 시간까지 앞설 수 있는 거리 중 일부를 무작위로 겨눈다.
        const [vx, , vz] = T.vel;
        const lead = vx || vz ? rng() * (gb.windupMs / 1000 + d / gb.speed) : 0;
        const aimX = T.pos[0] + vx * lead, aimZ = T.pos[2] + vz * lead;
        Z.grabAim = [aimX, T.pos[1] + 1, aimZ];
        Z.yaw = Math.atan2(p[0] - aimX, p[2] - aimZ);  // 예고선과 실제 발사 방향을 함께 고정한다.
        return;
      }
    }
    if (d <= reach && Math.abs(dy) < 1.6 && !(Z.t && Z.t.pogo)) {   // 강시는 휘두르지 않고 뛰어 밟는다(pogoLand)
      faceTo(Z, T.pos[0], T.pos[2], dt, 12);
      if (world && !Z.fly) moveCharacter(world, Z.body, { x: 0, z: 0 }, dt, { radius: Z.radius });
      if (now >= Z.attackReady) { Z.state = 'wind'; Z.until = now + Z.windupMs; Z.windRanged = false; Z.windGrab = false; }
      return;
    }
    if (rg && now < Z.roamUntil) { roam(Z, T, dt, speedK); return; }
    const air0 = !Z.body.onGround;
    moveZombie(Z, T, dt, speedK);
    if (Z.t && Z.t.pogo && air0 && Z.body.onGround) pogoLand(Z, ev);
    // 막힘 판정: 마지막으로 STUCK_STILL_M 넘게 움직인(층이 바뀐) 자리와 시각을 기억한다
    if (!Z.stillPos || hyp2(p[0] - Z.stillPos[0], p[2] - Z.stillPos[2]) > STUCK_STILL_M || Math.abs(p[1] - Z.stillPos[1]) > 1) { Z.stillPos = [p[0], p[1], p[2]]; Z.stillAt = now; }
    if (!Z.boss && now - Z.stillAt > STUCK_RECYCLE_MS && d > STUCK_RECYCLE_M) recycle(Z);
  }

  /**
   * 강시가 내려앉았다: 반경 r(× 크기) 안, 발 높이 차이 1.6 m 안의 사람은 밟혀 피해(평타 피해·성남 배율)를 받고 내려앉은 자리에서 멀리 높이 날아간다
   * (push·up m/s, 부동자세면 줄어든다). 분신도 밟힌다. 사람이 가까이 있으면 바닥에 내려찍는 고리를 남긴다. restMs 뒤에 다시 뛴다
   */
  function pogoLand(Z, ev) {
    const pg = Z.t.pogo, p = Z.body.pos;
    Z.jumpAt = S.clock + pg.restMs;
    const r = pg.r * Z.scale + PLAYER_R;
    const rage = Z.enraged && Z.boss ? Z.boss.enrage.dmg : 1;
    let near = false;
    for (const P of aliveList()) {
      if (!P.pos) continue;
      const dh = hyp2(P.pos[0] - p[0], P.pos[2] - p[2]);
      if (dh < 10) near = true;
      if (dh > r || Math.abs(P.pos[1] - p[1]) > 1.6) continue;
      const before = P.hitUntil;
      hurtTarget(P, Z.dmg * rage, Z, ev, { melee: true });
      if (P.alive && P.hitUntil !== before) launchPlayer(P, p, Z.body.vel, pg.push, pg.up);
    }
    for (const D of decoys.values()) {
      if (D.alive && hyp2(D.pos[0] - p[0], D.pos[2] - p[2]) <= r && Math.abs(D.pos[1] - p[1]) <= 1.6) hurtTarget(D, Z.dmg * rage, Z, ev, { melee: true });
    }
    if (near) addFx('slam', p, pg.r * Z.scale + 0.4);
  }

  /**
   * 러너 뛰어오르기 시작: 노리는 사람의 발 자리(러너 쪽으로 0.6 m 앞이 같은 높이의 바닥이면 그곳)에 내려선다.
   * 러너 머리 위가 뚫려 있고 그 높이에서 내려설 자리가 보일 때만 뛴다. 못 뛰면 1초 뒤에 다시 본다 → 뛰었는가
   */
  function startHop(Z, T, lp) {
    const p = Z.body.pos, tp = T.pos;
    let to = [tp[0], tp[1], tp[2]];
    const ux = p[0] - tp[0], uz = p[2] - tp[2], ul = hyp2(ux, uz);
    if (ul > 0.7) {
      const near = [tp[0] + (ux / ul) * 0.6, tp[1], tp[2] + (uz / ul) * 0.6];
      const g = world ? getGroundY(world, near[0], near[2], tp[1] + 0.5, Z.radius) : tp[1];
      if (Number.isFinite(g) && Math.abs(g - tp[1]) < 0.3) to = [near[0], g, near[2]];
    }
    const top = Math.max(p[1], to[1]) + 1.6;
    if (world && !(lineOfSight(world, [p[0], p[1] + 1, p[2]], [p[0], top, p[2]]) && lineOfSight(world, [p[0], top, p[2]], [to[0], to[1] + 1, to[2]]))) {
      Z.hopAt = S.clock + 1000;
      return false;
    }
    Z.hop = { from: p.slice(), to, t0: S.clock, ms: lp.flightMs };
    Z.hopAt = S.clock + lp.every;
    Z.state = 'move'; Z.windRanged = false; Z.windGrab = false;
    return true;
  }
  /** 뛰어오르는 한 틱: 출발점에서 내려설 자리까지 포물선으로 날아(가운데에서 직선보다 HOP_ARC 더 솟는다) 닿으면 그 자리에 선다 */
  function stepHop(Z) {
    const k = Z.hop, p = Z.body.pos;
    const f = clamp((S.clock - k.t0) / k.ms, 0, 1);
    p[0] = k.from[0] + (k.to[0] - k.from[0]) * f;
    p[2] = k.from[2] + (k.to[2] - k.from[2]) * f;
    p[1] = k.from[1] + (k.to[1] - k.from[1]) * f + 4 * HOP_ARC * f * (1 - f);
    Z.body.vel[0] = Z.body.vel[1] = Z.body.vel[2] = 0;
    faceTo(Z, k.to[0], k.to[2], 1 / 30, 10);
    if (f < 1) return;
    p[0] = k.to[0]; p[1] = k.to[1]; p[2] = k.to[2];
    Z.body.onGround = true;
    Z.hop = null;
    Z.node = -1;
    Z.progressAt = S.clock; Z.bestDist = Infinity; Z.stuck = 0;
    Z.attackReady = Math.max(Z.attackReady, S.clock + 250);
  }

  /** 원거리 적이 한 발 쏜 직후: 다시 쏠 수 있을 때(rangedAt)까지 무작위 방향 하나로 돌아다닌다 */
  function startRoam(Z) {
    Z.roamUntil = Z.rangedAt;
    Z.roamDir = rng() * Math.PI * 2;
    Z.roamCheckAt = S.clock + ROAM_CHECK_MS;
    Z.roamFrom = [Z.body.pos[0], Z.body.pos[2]];
  }
  /** 돌아다니기 한 틱. 막혀서(ROAM_CHECK_MS 동안 갈 거리의 30%도 못 갔으면) 방향을 다시 굴린다. 비행하는 적은 지금 높이 규칙(flyMove) 그대로 난다 */
  function roam(Z, T, dt, speedK) {
    const p = Z.body.pos;
    const sp = Z.speed * speedK;
    const vx = Math.sin(Z.roamDir) * sp, vz = Math.cos(Z.roamDir) * sp;
    if (Z.fly) flyMove(Z, vx, vz, dt, T);
    else if (world) moveCharacter(world, Z.body, { x: vx, z: vz }, dt, { radius: Z.radius, height: Math.min(2.4, 1.8 * Math.min(1.3, Z.scale)) });
    else { p[0] += vx * dt; p[2] += vz * dt; Z.body.vel[0] = vx; Z.body.vel[2] = vz; }
    faceTo(Z, p[0] + vx, p[2] + vz, dt, 8);
    Z.progressAt = S.clock; Z.bestDist = Infinity; Z.stuck = 0;   // 일부러 돌아다니는 것이라 막힌 것으로 치지 않는다
    if (S.clock < Z.roamCheckAt) return;
    if (hyp2(p[0] - Z.roamFrom[0], p[2] - Z.roamFrom[1]) < sp * (ROAM_CHECK_MS / 1000) * 0.3) Z.roamDir = rng() * Math.PI * 2;
    Z.roamFrom = [p[0], p[2]];
    Z.roamCheckAt = S.clock + ROAM_CHECK_MS;
  }

  function killSelfExplode(Z, ev) {
    explodeAt(Z.body.pos, Z.t.explode.radius, Z.t.explode.dmg * dmgMul(S.stage), Z, ev, 'bomber');
    Z.hp = 0; Z.state = 'dead'; Z.deadAt = S.clock; Z.killer = null;
    if (!Z.summoned) S.killedStage++;
  }

  /* ------------------------------------------------------------------ 투사체 · 장판 */
  function addProjectile(kind, from, vel, opts) {
    if (projectiles.length >= R.maxProjectiles) projectiles.shift();
    projectiles.push({ id: S.nextProj++, kind, pos: from.slice(), vel: vel.slice(), arc: !!opts.arc, dmg: opts.dmg || 0, blast: opts.blast || null, pool: opts.pool || null, slow: opts.slow || null, pull: opts.pull || 0, boss: !!opts.boss, noHeal: opts.noHeal || 0, chain: opts.chain || null, r: opts.r || 0.55, lift: opts.lift || null, meteor: opts.meteor || null, floor: opts.floor != null ? opts.floor : null, born: S.clock, life: opts.life || 4000 });
  }
  function aimVelocity(from, to, speed, arc) {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const dh = hyp2(dx, dz) || 0.001;
    if (!arc) {
      const l = Math.hypot(dx, dy, dz) || 1;
      return [(dx / l) * speed, (dy / l) * speed, (dz / l) * speed];
    }
    // 포물선: 수평 속도를 speed로 두고 걸리는 시간 동안 중력을 이기는 처음 수직 속도
    const t = clamp(dh / speed, 0.35, 2.2);
    const vy = (dy - 0.5 * GRAVITY * t * t) / t;
    return [(dx / dh) * (dh / t), vy, (dz / dh) * (dh / t)];
  }
  /** 원거리 공격 한 발. 종류(침·저주 물약·미사일)와 궤적(곧게·포물선), 닿은 자리 폭발(blast)은 좀비·보스 표의 ranged가 정한다 */
  function shootSpit(Z, T, rage) {
    const rg = rangedOf(Z);
    const from = [Z.body.pos[0], Z.body.pos[1] + 1.45 * (Z.boss ? Z.scale : 1), Z.body.pos[2]];
    const lead = 0.25;
    const tp = T.pos;
    const to = [tp[0], tp[1] + 1.1, tp[2]];
    if (T.vel) { to[0] += T.vel[0] * lead; to[2] += T.vel[2] * lead; }
    const kind = (rg.kind && PROJECTILE_KINDS[rg.kind]) || PROJECTILE_KINDS.spit;
    addProjectile(kind, from, aimVelocity(from, to, rg.speed, !!rg.arc), {
      arc: !!rg.arc, dmg: (rg.dmg || 0) * dmgMul(S.stage) * (rage ? rage.dmg : 1), noHeal: rg.noHealMs || 0, blast: rg.blast || null, boss: !!Z.boss,
      life: rg.blast ? (rg.range / rg.speed) * 1000 + 500 : 2500
    });
  }
  /** 사슬꾼 그랩: 곧게 날아가는 갈고리. 맞은 사람은 그 사슬꾼 앞으로 끌려간다 */
  function shootGrab(Z, T) {
    const gb = Z.t.grab;
    const from = [Z.body.pos[0], Z.body.pos[1] + 1.3 * Z.scale, Z.body.pos[2]];
    const to = Z.grabAim || [T.pos[0], T.pos[1] + 1.0, T.pos[2]];
    Z.grabAim = null;
    addProjectile(PROJECTILE_KINDS.hook, from, aimVelocity(from, to, gb.speed, false), { dmg: gb.dmg * dmgMul(S.stage), pull: Z.id, life: (gb.range / gb.speed) * 1000 + 150 });
  }
  function addHazard(kind, x, y, z, h, boss = false) {
    if (hazards.length >= R.maxHazards) hazards.shift();
    // fixed: 피해에 스테이지 배율을 곱하지 않는다(전설의 용의 불길처럼 정해진 피해)
    const dps = (h.dps || 0) * (h.fixed ? 1 : dmgMul(S.stage));
    hazards.push({ id: S.nextHaz++, kind: HAZARD_KINDS[kind] || 1, kindName: kind, x, y, z, r: h.r, until: S.clock + h.ms, ms: h.ms, dps, slow: h.slow || 0, boss, afflicted: boss ? new Set() : null, tick: 0 });
  }
  /** 하드 장판 디버프가 하나라도 남았는가(받는 회복 절반) */
  const hasFieldDebuff = (P) => { for (const f of P.fields.values()) if (S.clock < f.until) return true; return false; };
  /** 장판 피해 배율: 방호 장화(하드 전용 증강 fieldGuard)만큼 줄인다(0.9까지) */
  const fieldDmgMul = (P) => 1 - Math.min(0.9, Math.max(0, P.perks.fieldGuard || 0));
  /**
   * 하드: 장판을 밟으면 그 종류의 디버프를 DIF.fieldLingerMs(10초) 동안 건다(밟고 있는 동안은 계속 새로 건다). 디버프가 남은 동안
   * 0.5초마다 그 장판의 피해(stepFieldDebuffs, 같은 종류는 몇 겹을 밟아도 한 번), 받는 회복 절반, 거미줄은 느려짐(slow, 1초마다 다시 알린다).
   * 빙결의 무기 교체·공격 속도 디버프는 각 화면이 스냅샷 fd로 건다(client.js frostNow)
   */
  function lingerField(P, h, ev) {
    const until = S.clock + DIF.fieldLingerMs;
    const f = P.fields.get(h.kind);
    if (f && S.clock < f.until) { f.until = until; f.dps = Math.max(f.dps, h.dps); f.slow = Math.max(f.slow, h.slow); }
    else P.fields.set(h.kind, { until, dps: h.dps, slow: h.slow, tick: 0, slowAt: -Infinity });
    const g = P.fields.get(h.kind);
    if (g.slow > 0 && S.clock - g.slowAt >= 1000) {
      ev.push({ type: 'slow', id: P.id, mul: g.slow, ms: DIF.fieldLingerMs, src: 'field', ...(g.slowAt > -Infinity ? { refresh: true } : {}) });
      g.slowAt = S.clock;
    }
  }
  /** 하드 장판 디버프: 남은 동안 0.5초마다 그 장판의 피해(장판과 같이 방어·방패·회피와 관계없는 고정 피해, 무적이면 건너뛴다). 끝나면 지운다 */
  function stepFieldDebuffs(dt, ev) {
    for (const P of aliveList()) {
      for (const [kind, f] of P.fields) {
        if (S.phase === 'over') return;
        if (S.clock >= f.until) { P.fields.delete(kind); continue; }
        if (!(f.dps > 0)) continue;
        f.tick += dt;
        if (f.tick < 0.5) continue;
        const k = f.tick;
        f.tick = 0;
        if (invulnerable(P)) continue;
        applyHpLoss(P, f.dps * k * fieldDmgMul(P), ev);
        P.hurtAt = S.clock; P.hurtFrom = null;
      }
    }
  }
  /**
   * 독가스 좀비(하드): 일어난 뒤 움직이는 동안 every ms마다, 지난 가스에서 step m 넘게 옮겨 왔으면 발밑에 독가스 장판을 남긴다.
   * 쓰러지면 더 남기지 않는다(이미 남긴 가스는 시간이 다할 때까지 남는다)
   */
  function gasTrail(Z) {
    if (Z.state === 'dead' || Z.state === 'rise' || S.clock < (Z.gasAt || 0)) return;
    const g = Z.t.gas, p = Z.body.pos;
    if (Z.gasFrom && hyp2(p[0] - Z.gasFrom[0], p[2] - Z.gasFrom[1]) < g.step) return;
    Z.gasAt = S.clock + g.every;
    Z.gasFrom = [p[0], p[2]];
    addHazard('gas', p[0], p[1], p[2], g);
  }
  /**
   * 연쇄 번개 구체가 사람에게 닿으면: 그 사람에게서 hop m 안의 보이는 다른 사람 중 가장 가까운 쪽으로 새 구체가 날아간다.
   * 이미 맞은 사람·무적인 사람은 건너뛰고, 튈 때마다 피해는 80%
   */
  function chainBolt(pr, from) {
    const hit = pr.chain.hit.concat(from.id);
    const at = [from.pos[0], from.pos[1] + 1.2, from.pos[2]];
    let best = null, bd = pr.chain.hop;
    for (const P of aliveList()) {
      if (!P.pos || hit.includes(P.id) || invulnerable(P)) continue;
      const to = [P.pos[0], P.pos[1] + 1.1, P.pos[2]];
      const d = Math.hypot(to[0] - at[0], to[1] - at[1], to[2] - at[2]);
      if (d < bd && (!world || lineOfSight(world, at, to))) { bd = d; best = to; }
    }
    if (!best) return null;
    const speed = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
    return {
      kind: pr.kind, at, vel: aimVelocity(at, best, speed, false),
      opts: { dmg: pr.dmg * 0.8, boss: pr.boss, chain: { left: pr.chain.left - 1, hop: pr.chain.hop, hit }, life: (bd / speed) * 1000 + 300 }
    };
  }
  function stepProjectiles(dt, ev) {
    const bounced = [];
    for (let i = projectiles.length - 1; i >= 0; i--) {
      // 투사체에 마지막 사람이 쓰러지면 gameOver가 목록을 비운다. 남은 번호를 읽지 않고 멈춘다(예전에는 여기서 TypeError로 틱이 끊겼다)
      if (S.phase === 'over') return;
      const pr = projectiles[i];
      if (pr.target) {
        const left = pr.returnUntil - S.clock;
        const t = clamp(dt + left / 1000, 0, dt);
        const p = pr.pos, v = pr.vel;
        if (pr.target.alive && pr.target.connected) {
          p[0] += v[0] * t; p[1] += v[1] * t; p[2] += v[2] * t;
          const pos = pr.target.pos;
          pos[0] = p[0]; pos[1] = p[1] - 1; pos[2] = p[2];
          if (left > 1e-6) continue;
        }
        projectiles.splice(i, 1);
        continue;
      }
      const p0 = pr.pos.slice();
      if (pr.arc) pr.vel[1] += GRAVITY * dt;
      pr.pos[0] += pr.vel[0] * dt; pr.pos[1] += pr.vel[1] * dt; pr.pos[2] += pr.vel[2] * dt;
      let hitPlayer = null;
      for (const P of aliveList()) {
        if (!P.pos || (pr.chain && pr.chain.hit.includes(P.id))) continue;   // 튄 번개는 이미 맞은 사람을 지나간다
        const cx = P.pos[0], cz = P.pos[2];
        const dh = hyp2(pr.pos[0] - cx, pr.pos[2] - cz);
        if (dh < (pr.r || 0.55) && pr.pos[1] > P.pos[1] - 0.1 && pr.pos[1] < P.pos[1] + 1.9) { hitPlayer = P; break; }
      }
      let hitWorld = false;
      if ((!hitPlayer || pr.pull) && world) {
        const gy = getGroundY(world, pr.pos[0], pr.pos[2], p0[1] + 0.2);
        if (pr.pos[1] <= gy + 0.05) { hitWorld = true; pr.pos[1] = gy + 0.05; }
        else if (!lineOfSight(world, p0, pr.pos)) hitWorld = true;
      }
      // 메테오: 겨눈 바닥 높이(floor)에 닿으면 떨어진 것(충돌 월드가 없는 시험장에서도)
      if (!hitPlayer && !hitWorld && pr.floor != null && pr.pos[1] <= pr.floor + 0.05) { hitWorld = true; pr.pos[1] = pr.floor + 0.05; }
      if (hitWorld && pr.pull) hitPlayer = null;
      const expired = S.clock - pr.born > pr.life;
      if (!hitPlayer && !hitWorld && !expired) continue;
      projectiles.splice(i, 1);
      if (expired && !hitPlayer && !hitWorld) continue;
      const at = pr.pos;
      if (hitPlayer && pr.dmg > 0) {
        const before = hitPlayer.hitUntil;
        hurtPlayer(hitPlayer, pr.dmg, null, ev, { at: [p0[0], p0[1], p0[2]], knock: pr.pull ? 0 : 0.6, zombie: true, boss: pr.boss });
        if (pr.slow) ev.push({ type: 'slow', id: hitPlayer.id, mul: pr.slow.mul, ms: pr.slow.ms });
        // 마녀의 저주: 피하지 않고 맞았으면 정해진 시간 동안 회복 불가
        if (pr.noHeal > 0 && hitPlayer.hitUntil !== before) {
          hitPlayer.noHealUntil = Math.max(hitPlayer.noHealUntil || 0, S.clock + pr.noHeal);
          ev.push({ type: 'noHeal', id: hitPlayer.id, ms: pr.noHeal });
        }
        // 회오리(lift): 맞은 사람을 띄워 날린다(맞은 뒤 무적이 아니었을 때만)
        if (pr.lift && hitPlayer.alive && hitPlayer.hitUntil !== before) launchPlayer(hitPlayer, at, pr.vel, pr.lift.push, pr.lift.up);
        const G = pr.pull ? zombies.get(pr.pull) : null;
        if (G && G.state !== 'dead' && hitPlayer.alive && hitPlayer.hitUntil !== before && hitPlayer.grabUntil <= S.clock) {
          startHookReturn(pr, hitPlayer, G);
          if (pr.target) projectiles.splice(i, 0, pr);
          ev.push({ type: 'grabbed', id: hitPlayer.id }, { type: 'stun', id: hitPlayer.id, ms: 2000 });
        }
      }
      if (hitPlayer && pr.chain && pr.chain.left > 0) {
        const nx = chainBolt(pr, hitPlayer);
        if (nx) bounced.push(nx);
      }
      if (pr.blast) explodeAt(at, pr.blast.r, pr.blast.dmg * (pr.blast.fixed ? 1 : dmgMul(S.stage)), null, ev, 'barrel', pr.boss);
      if (pr.pool) {
        const gy = world ? getGroundY(world, at[0], at[2], at[1] + 0.5) : 0;
        addHazard(pr.pool.kind, at[0], gy, at[2], pr.pool, pr.boss);
      }
      if (pr.meteor) meteorImpact(pr, at, ev, bounced);
      if (pr.chain) addFx('shock', at, 1.2);
      else if (!pr.blast && !hitPlayer && !pr.lift && !pr.meteor && pr.kind !== PROJECTILE_KINDS.ember) addFx('splat', at, 0.8);
    }
    for (const b of bounced) addProjectile(b.kind, b.at, b.vel, b.opts);
  }
  function stepHazards(dt, ev) {
    for (let i = hazards.length - 1; i >= 0; i--) {
      // 장판에 마지막 사람이 쓰러지면 gameOver가 목록을 비운다. 남은 번호를 읽지 않고 멈춘다(예전에는 여기서 TypeError로 틱이 끊겼다)
      if (S.phase === 'over') return;
      const h = hazards[i];
      if (S.clock >= h.until) { hazards.splice(i, 1); continue; }
      const linger = DIF.fieldLingerMs > 0;
      if (!(h.dps > 0) && !(linger && h.slow > 0)) continue;
      h.tick += dt;
      if (h.tick < 0.5) continue;
      const k = h.tick;
      h.tick = 0;
      for (const P of aliveList()) {
        if (!P.pos) continue;
        const inside = hyp2(P.pos[0] - h.x, P.pos[2] - h.z) <= h.r && Math.abs(P.pos[1] - h.y) < 1.2;
        if (!inside) { if (h.afflicted) h.afflicted.delete(P.id); continue; }
        // 독가스는 여러 겹 겹쳐 서 있어도 0.5초에 한 번만 닳는다(좀비가 지나간 줄을 따라 가스가 촘촘히 남는다). 하드는 디버프가 종류마다 한 번만 닳게 한다
        if (!linger && h.kind === HAZARD_KINDS.gas) { if (S.clock - (P.gasHitAt ?? -Infinity) < 400) continue; P.gasHitAt = S.clock; }
        if (!invulnerable(P)) {
          // 하드: 장판은 디버프를 걸고(벗어난 뒤에도 10초), 피해는 디버프가 준다. 그 밖은 장판이 바로 닳게 한다
          if (linger) lingerField(P, h, ev);
          else {
            applyHpLoss(P, h.dps * k * fieldDmgMul(P), ev); // 장판은 방어·방패·회피·피격 무적·회복과 관계없이 고정 피해(방호 장화만 줄인다)
            P.hurtAt = S.clock; P.hurtFrom = [h.x, h.y + 0.5, h.z];
          }
          if (P.alive && h.boss) {
            const seen = h.afflicted || (h.afflicted = new Set());
            if (!seen.has(P.id)) { seen.add(P.id); bossHitEffects(P, ev); }
          }
        }
      }
    }
  }
  /**
   * 회오리 보스(aura): 몸 둘레를 도는 회오리 반경 r 안(발 높이 차이 2.5 m 안)의 사람은 0.5초마다 dps × 피해 배율의 고정 피해를 받는다
   * (장판처럼 방어·회피와 관계없고, 무적이면 건너뛴다). 쓰러지거나 일어나는 중인 보스는 돌리지 않는다
   */
  function stepAuras(dt, ev) {
    for (const Z of zombies.values()) {
      const a = Z.boss && Z.boss.aura;
      if (!a || Z.state === 'dead' || Z.state === 'rise') continue;
      Z.auraTick = (Z.auraTick || 0) + dt;
      if (Z.auraTick < 0.5) continue;
      const k = Z.auraTick;
      Z.auraTick = 0;
      const p = Z.body.pos;
      for (const P of aliveList()) {
        if (S.phase === 'over') return;
        if (!P.pos || invulnerable(P) || hyp2(P.pos[0] - p[0], P.pos[2] - p[2]) > a.r || Math.abs(P.pos[1] - p[1]) > 2.5) continue;
        applyHpLoss(P, a.dps * k * dmgMul(S.stage), ev);
        P.hurtAt = S.clock; P.hurtFrom = [p[0], p[1] + 1, p[2]];
      }
    }
  }
  /**
   * 가시 철조망: 상자 안(발 위치)에 있는 동안 0.5초마다 dps × 피해 배율의 고정 피해(방어·방패·회피와 관계없음, 장판과 같다).
   * 벗어나면 쌓인 시간을 버려 잠깐 스치면 닳지 않는다
   */
  function wireTick(dt, ev) {
    for (const P of aliveList()) {
      const p = P.pos;
      const box = p && wire.find((b) => p[0] >= b.x0 && p[0] <= b.x1 && p[2] >= b.z0 && p[2] <= b.z1 && p[1] >= b.y0 && p[1] <= b.y1);
      if (!box) { P.wireAcc = 0; continue; }
      P.wireAcc = (P.wireAcc || 0) + dt;
      if (P.wireAcc < 0.5) continue;
      const k = P.wireAcc;
      P.wireAcc = 0;
      if (invulnerable(P)) continue;
      applyHpLoss(P, box.dps * k * dmgMul(S.stage), ev);
      P.hurtAt = S.clock; P.hurtFrom = null;
    }
  }

  /* ------------------------------------------------------------------ 보스 스킬 */
  function trySkill(Z, T, ev) {
    if (Z.state !== 'move' || !T.pos) return false;
    const b = Z.boss;
    const p = Z.body.pos;
    const d = hyp2(T.pos[0] - p[0], T.pos[2] - p[2]);
    const cdMul = Z.enraged ? b.enrage.cd : 1;
    for (let i = 0; i < b.skills.length; i++) {
      const s = b.skills[i];
      if (S.clock < Z.skillReady[i]) continue;
      // 스킬마다 쓰기 좋은 거리
      const ok = s.kind === 'charge' ? d > 5 && d < 26
        : s.kind === 'slam' ? d < s.radius * 0.9
          : s.kind === 'nova' ? d < s.radius * 0.95
            : s.kind === 'leap' ? d > 6 && d < 28
              : s.kind === 'blink' ? d > 6
                : s.kind === 'chain' || s.kind === 'barrage' ? d < s.range
                  : s.kind === 'volley' || s.kind === 'pool' ? d > 3 && d < 30
                    : s.kind === 'scream' ? d < s.radius
                      : s.kind === 'reap' ? d < s.radius * 0.85 && Math.abs(T.pos[1] - p[1]) < 3
                        : s.kind === 'disc' ? d > 4 && d < s.range
                          : s.kind === 'breath' ? d < s.range * 0.85 && Math.abs(T.pos[1] - p[1]) < 3.5
                            : true;
      if (!ok) continue;
      if ((s.kind === 'volley' || s.kind === 'chain' || s.kind === 'pool' || s.kind === 'barrage' || s.kind === 'disc' || s.kind === 'breath') && world &&
        !lineOfSight(world, [p[0], p[1] + 2, p[2]], [T.pos[0], T.pos[1] + 1.2, T.pos[2]])) continue;
      // 순간이동은 예고를 시작할 때 갈 자리를 정한다(화면은 그 자리에 움직이지 않는 빨간 원). 내려설 곳이 없으면 쓰지 않는다
      const blinkTo = s.kind === 'blink' ? aimBlink(Z, T, s) : null;
      if (s.kind === 'blink' && !blinkTo) continue;
      Z.skillReady[i] = S.clock + s.cd * cdMul * (0.9 + rng() * 0.25) / DIF.bossSkillRate;   // 하드: 보스가 스킬을 bossSkillRate배 자주 쓴다
      Z.skill = { i, s, phase: 'wind', until: S.clock + s.windup, tx: T.pos[0], ty: T.pos[1], tz: T.pos[2], target: T.id, t0: S.clock, hit: new Set(), r: 0 };
      if (s.kind === 'leap') aimLeap(Z.skill, T);
      if (blinkTo) { Z.skill.to = blinkTo; Z.skill.tx = blinkTo[0]; Z.skill.ty = blinkTo[1]; Z.skill.tz = blinkTo[2]; }
      if (s.kind === 'disc') Z.skill.count = byLowHp(Z, 1, s.max);
      Z.body.vel[0] = Z.body.vel[2] = 0;
      ev.push({ type: 'skill', z: Z.id, boss: b.id, kind: s.kind, x: Math.round(Z.skill.tx * 100) / 100, z2: Math.round(Z.skill.tz * 100) / 100, ms: s.windup });
      return true;
    }
    return false;
  }
  /**
   * 도약 착지점: 사람이 지금 달리는 쪽으로 살짝(LEAP_LEAD_SEC초 거리, 최대 LEAP_LEAD_MAX m) 앞선 자리를 처음에 한 번 정한다.
   * 걸을 수 없는 자리면 가까운 걸을 수 있는 칸, 그것도 없으면 지금 사람 자리 쪽 칸
   */
  function aimLeap(k, T) {
    let dx = T.vel ? T.vel[0] * LEAP_LEAD_SEC : 0, dz = T.vel ? T.vel[2] * LEAP_LEAD_SEC : 0;
    const l = hyp2(dx, dz);
    if (l > LEAP_LEAD_MAX) { dx *= LEAP_LEAD_MAX / l; dz *= LEAP_LEAD_MAX / l; }
    const want = { x: T.pos[0] + dx, y: T.pos[1], z: T.pos[2] + dz };
    const near = (q) => (nav && nav.nearestWalkable ? nav.nearestWalkable(q, 3) : null);
    const n = near(want) || near({ x: T.pos[0], y: T.pos[1], z: T.pos[2] });
    k.to = n ? [n.x, n.y, n.z] : [want.x, want.y, want.z];
    k.tx = k.to[0]; k.ty = k.to[1]; k.tz = k.to[2];
  }
  /** 순간이동할 자리: 보스에서 사람을 지나 behind m 뒤(걸을 수 있는 가까운 칸). 없으면 null */
  function aimBlink(Z, T, s) {
    const p = Z.body.pos;
    const dx = T.pos[0] - p[0], dz = T.pos[2] - p[2], l = hyp2(dx, dz) || 1;
    const want = { x: T.pos[0] + (dx / l) * s.behind, y: T.pos[1], z: T.pos[2] + (dz / l) * s.behind };
    const n = nav && nav.nearestWalkable ? nav.nearestWalkable(want, 3) : null;
    return n ? [n.x, n.y, n.z] : null;
  }

  /** 체력이 적을수록 많아지는 수: 체력이 가득이면 min, 0에 가까우면 max(사신의 낫 칼날·해골 유도탄) */
  function byLowHp(Z, min, max) {
    return min + Math.round(clamp(1 - Z.hp / Math.max(1, Z.maxHp), 0, 1) * (max - min));
  }
  /** 스킬을 쓰는 동안 제자리: 걷는 보스는 바닥에 서고, 나는 보스는 그 높이에 떠 있는다 */
  function holdStill(Z, dt, T) {
    if (Z.fly) flyMove(Z, 0, 0, dt, T);
    else if (world) moveCharacter(world, Z.body, { x: 0, z: 0 }, dt, { radius: Z.radius });
  }
  /** 사신의 낫 칼날 한 발: 허리 높이에서 노리는 자리의 가슴으로 회전하는 원판을 곧게 날린다(맞는 폭 s.r) */
  function fireDisc(Z, k, dmgK) {
    const p = Z.body.pos, s = k.s;
    const from = [p[0], p[1] + 1.4, p[2]];
    addProjectile(PROJECTILE_KINDS.disc, from, aimVelocity(from, [k.tx, k.ty + 1.1, k.tz], s.speed, false), {
      dmg: s.dmg * dmgK, boss: true, r: s.r, life: (s.range / s.speed) * 1000
    });
  }
  /**
   * 사신의 해골 유도탄: 사신 둘레에서 해골을 내보낸다(체력이 적을수록 많이, 살아 있는 해골은 cap까지).
   * 해골마다 노릴 사람을 하나씩 정한다(지금 노리는 사람부터 살아 있는 사람을 돌아가며)
   */
  function spawnSkulls(Z, s, T) {
    const p = Z.body.pos;
    let have = 0;
    for (const O of zombies.values()) if (O.state !== 'dead' && O.t && O.t.id === 'skull') have++;
    const count = byLowHp(Z, s.min, s.max);
    const n = Math.min(DIFF_ID === 'normal' ? Math.ceil(count / 2) : count, Math.max(0, s.cap - have));
    const prey = aliveList().filter((P) => P.pos);
    const first = T && players.has(T.id) ? prey.findIndex((P) => P.id === T.id) : 0;
    if (!prey.length) return;
    for (let i = 0; i < n; i++) {
      const a = (i / Math.max(1, n)) * Math.PI * 2 + Z.yaw;
      const O = makeZombie({ type: 'skull' }, [p[0] + Math.cos(a) * 1.8, p[1] + 1.2, p[2] + Math.sin(a) * 1.8], { summoned: true });
      O.prey = prey[(Math.max(0, first) + i) % prey.length].id;
      O.state = 'move';
    }
  }

  /** 화염 박쥐(전설의 화룡): every마다 한 마리, 몸 양옆 번갈아 날개 높이에서 가장 가까운 사람을 노리고 나온다. 살아 있는 박쥐가 cap마리면 건너뛴다 */
  function batTick(Z) {
    const b = Z.boss.bats, now = S.clock;
    if (Z.batAt == null) Z.batAt = now + b.every;
    if (now < Z.batAt) return;
    Z.batAt = now + b.every;
    let have = 0;
    for (const O of zombies.values()) if (O.state !== 'dead' && O.t && O.t.id === 'firebat') have++;
    if (have >= b.cap) return;
    const p = Z.body.pos;
    const prey = nearestAlive(p);
    if (!prey) return;
    Z.batSide = -(Z.batSide || 1);
    const sx = Math.cos(Z.yaw) * Z.batSide, sz = -Math.sin(Z.yaw) * Z.batSide, w = 0.9 * Z.scale;
    const O = makeZombie({ type: 'firebat' }, [p[0] + sx * w, p[1] + 0.6 * Z.scale, p[2] + sz * w], { summoned: true });
    O.prey = prey;
    O.state = 'move';
  }

  /**
   * 메테오(전설의 화룡, 체력이 meteor.at 아래): every[0]~every[1] ms마다 살아 있는 사람 하나를 무작위로 골라, 그 사람이 지금 속도로 fallMs 뒤에 있을 자리
   * (경로 예측, 수평만) 위 height m(천장이 있으면 그 0.8 m 아래)에서 곧장 떨어뜨린다. 떨어질 자리 바닥에 빨간 예고 원(피해 없는 장판)을 그린다
   */
  function meteorTick(Z) {
    const m = Z.boss.meteor, now = S.clock;
    if (Z.meteorAt == null) Z.meteorAt = now + 1500;
    if (now < Z.meteorAt) return;
    Z.meteorAt = now + m.every[0] + rng() * (m.every[1] - m.every[0]);
    const list = aliveList().filter((P) => P.pos);
    if (!list.length) return;
    const P = list[Math.floor(rng() * list.length) % list.length];
    const lead = m.fallMs / 1000, v = P.vel || [0, 0, 0];
    let ax = P.pos[0] + (v[0] || 0) * lead, az = P.pos[2] + (v[2] || 0) * lead;
    let gy = world ? getGroundY(world, ax, az, P.pos[1] + 1) : P.pos[1];
    // 앞선 자리가 바닥 밖·다른 층이면 지금 발 자리를 겨눈다
    if (!Number.isFinite(gy) || Math.abs(gy - P.pos[1]) > 1.5) { ax = P.pos[0]; az = P.pos[2]; gy = P.pos[1]; }
    let h = m.height;
    if (world) {
      const up = raycastWorld(world, [ax, gy + 1.8, az], [0, 1, 0], m.height);
      if (up) h = Math.max(2.4, 1.8 + up.dist - 0.8);
    }
    const fall = Math.max(0.3, lead);
    addProjectile(PROJECTILE_KINDS.meteor, [ax, gy + h, az], [0, -h / fall, 0], { r: 1.2, meteor: m, floor: gy, life: m.fallMs + 1500 });
    addHazard('meteor', ax, gy, az, { r: m.r, ms: m.fallMs + 100, dps: 0 });
  }
  /** 메테오가 닿았다: 반경 r 안(높이 차이 2.5 m 안, 보이는) 사람에게 dmg(고정), 바닥 1 m 높이에서 무작위 방향을 기준으로 십자(n갈래)로 불덩이(한 발 shards.dmg 고정) */
  function meteorImpact(pr, at, ev, out) {
    const m = pr.meteor;
    const gy = world ? getGroundY(world, at[0], at[2], at[1] + 0.5) : at[1];
    const c = [at[0], Number.isFinite(gy) ? gy : at[1], at[2]];
    addFx('blast', [c[0], c[1] + 0.5, c[2]], m.r);
    for (const P of aliveList()) {
      if (!P.pos || hyp2(P.pos[0] - c[0], P.pos[2] - c[2]) > m.r || Math.abs(P.pos[1] - c[1]) > 2.5) continue;
      if (world && !lineOfSight(world, [c[0], c[1] + 0.6, c[2]], [P.pos[0], P.pos[1] + 1, P.pos[2]])) continue;
      hurtPlayer(P, m.dmg, null, ev, { area: true, at: c });
    }
    const s = m.shards, base = rng() * Math.PI * 2;
    for (let i = 0; i < s.n; i++) {
      const a = base + (i / s.n) * Math.PI * 2;
      out.push({ kind: PROJECTILE_KINDS.ember, at: [c[0], c[1] + 1, c[2]], vel: [Math.cos(a) * s.speed, 0, Math.sin(a) * s.speed], opts: { dmg: s.dmg, r: 0.6, life: (s.range / s.speed) * 1000 } });
    }
  }
  /** 전설의 화룡이 날아오른다: 하던 스킬을 거두고 날기 시작한다(끝까지 내려오지 않는다). 처음 firstMs는 불을 뿜지 않고 돌아다닌다 */
  function takeOff(Z, ev) {
    const f = Z.boss.flight;
    Z.skill = null; Z.state = 'move'; Z.windRanged = false;
    Z.fly = true; Z.cruise = f.cruise; Z.body.onGround = false;
    Z.aloft = {
      mode: 'roam', on: false, until: S.clock + f.firstMs, next: 0, poolNext: 0, aim: null, wp: null, wpAt: 0,
      ang: rng() * Math.PI * 2, dir: rng() < 0.5 ? -1 : 1,
      // 스냅샷의 보스 스킬 칸(화염 숨결 act, 겨눈 자리 tx·tz, r = 겨눈 높이 + 10)으로 화면이 공중 불길을 그린다
      k: { s: { kind: 'breath' }, phase: 'act', tx: Z.body.pos[0], tz: Z.body.pos[2], until: 0, r: 0 }
    };
    addFx('slam', Z.body.pos, 6);
    ev.push({ type: 'bossFlight', z: Z.id, boss: Z.boss.id });
  }

  /**
   * 날아다니는 화룡 한 틱(순항 높이로 flyMove). 단계:
   * roam(쉬는 동안: 노리는 사람 둘레 roam.near~far m의 자리를 roam.every마다·닿으면 새로 골라 돌아다닌다) →
   * approach(쉬는 시간이 끝나면 노리는 사람 둘레 orbit m 안쪽까지 다가간다, approachMs까지) →
   * spray(onMs 동안 둘레를 돌며 불: 겨눈 자리가 초당 track m로 사람 가슴을 따라오고, every마다 입에서 겨눈 쪽 원뿔(사거리 range, 반각 cone, 입에서 보이는)
   * 안의 사람에게 dmg(정해진 값) + 화상, poolEvery마다 겨눈 바닥에 불길 장판) → roam(offMs)
   */
  function stepAloft(Z, T, dt, ev, speedK) {
    const f = Z.boss.flight, A = Z.aloft, p = Z.body.pos, now = S.clock;
    const hasT = !!(T && T.pos);
    if (A.mode === 'roam' && now >= A.until) { A.mode = 'approach'; A.until = now + f.approachMs; }
    if (A.mode === 'approach' && (now >= A.until || (hasT && hyp2(T.pos[0] - p[0], T.pos[2] - p[2]) <= f.orbit + 3))) {
      A.mode = 'spray'; A.until = now + f.onMs; A.next = now; A.poolNext = now + f.poolEvery;
      // 불은 화룡 앞 바닥 쪽에서 시작해 사람에게로 쓸고 간다(피할 틈)
      if (hasT) {
        const dx = T.pos[0] - p[0], dz = T.pos[2] - p[2], dl = hyp2(dx, dz) || 1, k = Math.max(0, dl - 5) / dl;
        A.ang = Math.atan2(p[2] - T.pos[2], p[0] - T.pos[0]);
        A.aim = [p[0] + dx * k, T.pos[1] + 1, p[2] + dz * k];
      }
    } else if (A.mode === 'spray' && now >= A.until) { A.mode = 'roam'; A.until = now + f.offMs; A.wp = null; }
    A.on = A.mode === 'spray' && hasT;
    if (!hasT) { flyMove(Z, 0, 0, dt); return; }
    let mx, mz, fast;
    if (A.mode === 'roam') {
      // 돌아다닐 자리: 노리는 사람 둘레 near~far m(바닥 칸이 있으면 그 칸 위로)
      if (!A.wp || now >= A.wpAt || hyp2(A.wp[0] - p[0], A.wp[1] - p[2]) < 2) {
        const a = rng() * Math.PI * 2, d = f.roam.near + rng() * (f.roam.far - f.roam.near);
        let wx = T.pos[0] + Math.cos(a) * d, wz = T.pos[2] + Math.sin(a) * d;
        const n = nav && typeof nav.nearestWalkable === 'function' ? nav.nearestWalkable({ x: wx, y: T.pos[1], z: wz }, 6) : null;
        if (n) { wx = n.x; wz = n.z; }
        A.wp = [wx, wz]; A.wpAt = now + f.roam.every;
      }
      mx = A.wp[0] - p[0]; mz = A.wp[1] - p[2]; fast = false;
    } else {
      A.ang += (f.speed / f.orbit) * dt * A.dir;
      mx = T.pos[0] + Math.cos(A.ang) * f.orbit - p[0]; mz = T.pos[2] + Math.sin(A.ang) * f.orbit - p[2];
      fast = hyp2(mx, mz) > 4;
    }
    const ml = hyp2(mx, mz), sp = f.speed * speedK * (fast ? 1.6 : 1);
    flyMove(Z, ml > 0.3 ? (mx / ml) * sp : 0, ml > 0.3 ? (mz / ml) * sp : 0, dt, T);
    // 겨눈 자리: 사람 가슴 쪽으로 초당 track m
    const chest = [T.pos[0], T.pos[1] + 1, T.pos[2]];
    if (!A.aim) A.aim = chest;
    else {
      const ax = chest[0] - A.aim[0], ay = chest[1] - A.aim[1], az = chest[2] - A.aim[2], al = Math.hypot(ax, ay, az);
      const st = Math.min(al, f.track * dt);
      if (al > 1e-6) { A.aim[0] += (ax / al) * st; A.aim[1] += (ay / al) * st; A.aim[2] += (az / al) * st; }
    }
    if (A.mode === 'roam' && ml > 0.3) faceTo(Z, A.wp[0], A.wp[1], dt, 6);
    else faceTo(Z, A.aim[0], A.aim[2], dt, 10);
    A.k.tx = A.aim[0]; A.k.tz = A.aim[2]; A.k.r = A.aim[1] + 10; A.k.until = A.until;
    if (!A.on) return;
    const hx = A.aim[0] - p[0], hz = A.aim[2] - p[2], hl = hyp2(hx, hz) || 1;
    const mouth = [p[0] + (hx / hl) * 0.35 * Z.scale, p[1] + 1.5 * Z.scale, p[2] + (hz / hl) * 0.35 * Z.scale];
    if (now >= A.next) {
      A.next += f.every;
      const dx = A.aim[0] - mouth[0], dy = A.aim[1] - mouth[1], dz = A.aim[2] - mouth[2], dl = Math.hypot(dx, dy, dz) || 1;
      const cos = Math.cos(f.cone);
      for (const P of aliveList()) {
        if (!P.pos) continue;
        const c = [P.pos[0], P.pos[1] + 1, P.pos[2]];
        const vx = c[0] - mouth[0], vy = c[1] - mouth[1], vz = c[2] - mouth[2], vl = Math.hypot(vx, vy, vz);
        if (vl > f.range || (vl > 1 && (vx * dx + vy * dy + vz * dz) / (vl * dl) < cos)) continue;
        if (world && !lineOfSight(world, mouth, c)) continue;
        const before = P.hitUntil;
        hurtPlayer(P, f.dmg, null, ev, { area: true, at: mouth });
        if (P.alive && P.hitUntil !== before) burnPlayer(P, ev);
      }
    }
    if (now >= A.poolNext) {
      A.poolNext += f.poolEvery;
      const gy = world ? getGroundY(world, A.aim[0], A.aim[2], A.aim[1] + 0.5) : T.pos[1];
      if (Number.isFinite(gy) && (!world || lineOfSight(world, mouth, [A.aim[0], gy + 0.3, A.aim[2]]))) addHazard('fire', A.aim[0], gy, A.aim[2], f.pool);
    }
  }

  function stepSkill(Z, T, dt, ev) {
    const k = Z.skill;
    const s = k.s;
    const p = Z.body.pos;
    const rage = Z.enraged ? Z.boss.enrage : null;
    // fixed: 사신의 낫 칼날·회전 베기처럼 정해진 피해(스테이지·성남 배율 없음)
    const dmgK = s.fixed ? 1 : dmgMul(S.stage) * (rage ? rage.dmg : 1);
    if (k.phase === 'wind') {
      if (s.kind === 'charge' || s.kind === 'leap' || s.kind === 'volley' || s.kind === 'chain' || s.kind === 'pool' || s.kind === 'barrage' || s.kind === 'disc' || s.kind === 'breath') {
        // 예고 동안은 목표를 따라 돈다(마지막 0.3초는 고정 → 피할 틈). 도약은 처음 정한 예상 착지점을 바꾸지 않는다
        if (s.kind !== 'leap' && T && T.pos && k.until - S.clock > 300) { k.tx = T.pos[0]; k.ty = T.pos[1]; k.tz = T.pos[2]; }
        faceTo(Z, k.tx, k.tz, dt, 6);
      }
      holdStill(Z, dt, T);
      if (S.clock < k.until) return;
      k.phase = 'act';
      k.t0 = S.clock;
      switch (s.kind) {
        case 'charge': {
          const dx = k.tx - p[0], dz = k.tz - p[2], l = hyp2(dx, dz) || 1;
          k.dx = dx / l; k.dz = dz / l; k.until = S.clock + s.maxMs;
          break;
        }
        case 'slam': {
          addFx('slam', p, s.radius);
          for (const P of aliveList()) {
            if (!P.pos) continue;
            const d = hyp2(P.pos[0] - p[0], P.pos[2] - p[2]);
            if (d <= s.radius && Math.abs(P.pos[1] - p[1]) < 2.5) {
              hurtPlayer(P, s.dmg * dmgK * (1 - 0.4 * d / s.radius), Z, ev, { area: true });
              knock(P, p, s.knock, ev);
            }
          }
          Z.skill = null;
          return;
        }
        case 'nova': k.until = S.clock + (s.radius / s.speed) * 1000; addFx(s.shock ? 'shock' : 'nova', p, s.radius); break;
        case 'leap': {
          k.from = p.slice();
          k.until = S.clock + s.flightMs;
          break;
        }
        case 'blink': {
          // 예고 동안 바닥에 그려 둔 자리(처음에 정함, 움직이지 않는다)로 옮긴다
          const to = k.to;
          if (to) {
            addFx('blink', p, 1.5); p[0] = to[0]; p[1] = to[1]; p[2] = to[2]; addFx('blink', p, 1.5); Z.node = -1;
            if (T && T.pos) faceTo(Z, T.pos[0], T.pos[2], 1, 100);
            Z.attackReady = S.clock + 250;
          }
          Z.skill = null;
          return;
        }
        case 'summon': {
          const t = ZOMBIE_TYPES[s.type] || ZOMBIE_TYPES.walker;
          let have = 0;
          for (const O of zombies.values()) if (O.summoned && O.state !== 'dead') have++;
          const n = Math.min(s.n, Math.max(0, R.maxSummons - have));
          for (let i = 0; i < n; i++) {
            const a = (i / Math.max(1, n)) * Math.PI * 2 + rng();
            const want = { x: p[0] + Math.cos(a) * s.radius, y: p[1], z: p[2] + Math.sin(a) * s.radius };
            const w = nav && nav.nearestWalkable ? nav.nearestWalkable(want, 3) : null;
            makeZombie({ type: t.id }, w ? [w.x, w.y, w.z] : [want.x, p[1], want.z], { summoned: true, hpMul: 0.8 });
          }
          addFx('summon', p, s.radius);
          Z.skill = null;
          return;
        }
        case 'volley': {
          const from = [p[0], p[1] + (s.low ? 1.0 : 1.8 * Math.min(1.4, Z.scale)), p[2]];   // low: 발 높이에서 바닥을 따라(회오리)
          const to = [k.tx, k.ty + 1.0, k.tz];
          const n = Math.max(1, s.count);
          for (let i = 0; i < n; i++) {
            const off = (i - (n - 1) / 2) * s.fan;
            const dx = to[0] - from[0], dz = to[2] - from[2];
            const c = Math.cos(off), sn = Math.sin(off);
            const aim = [from[0] + dx * c - dz * sn, to[1], from[2] + dx * sn + dz * c];
            addProjectile(PROJECTILE_KINDS[s.proj] || 1, from, aimVelocity(from, aim, s.speed, !!s.arc), {
              arc: !!s.arc, dmg: (s.dmg || 0) * dmgK, blast: s.blast ? (s.fixed ? { ...s.blast, fixed: true } : s.blast) : null, pool: s.pool || null, slow: s.slow || null, boss: true, life: 4000, r: s.r, lift: s.lift || null
            });
          }
          Z.skill = null;
          return;
        }
        case 'pool': {
          // 장판 덩어리를 포물선으로 던진다. 떨어진 자리(사람에게 맞으면 그 자리)에 장판이 생긴다
          const from = [p[0], p[1] + 1.8 * Math.min(1.4, Z.scale), p[2]];
          addProjectile(PROJECTILE_KINDS[s.proj] || PROJECTILE_KINDS.ice, from, aimVelocity(from, [k.tx, k.ty + 0.3, k.tz], s.speed, true), {
            arc: true, pool: s.hazard, boss: true, life: 4000
          });
          Z.skill = null;
          return;
        }
        case 'scream': {
          addFx('scream', p, s.radius);
          for (const P of aliveList()) {
            // 무적(증강을 고르는 중·고른 직후·살아난 직후)인 사람은 느려지지 않는다
            if (P.pos && !invulnerable(P) && hyp2(P.pos[0] - p[0], P.pos[2] - p[2]) <= s.radius) ev.push({ type: 'slow', id: P.id, mul: s.slow, ms: s.ms });
          }
          for (const O of zombies.values()) {
            if (O.state === 'dead' || O === Z) continue;
            if (hyp2(O.body.pos[0] - p[0], O.body.pos[2] - p[2]) <= s.radius) { O.hasteUntil = S.clock + s.hasteMs; O.hasteMul = 1 + s.haste; }
          }
          Z.skill = null;
          return;
        }
        case 'armor': Z.armorUntil = S.clock + s.ms; Z.armorMul = 1 - s.reduce; Z.skill = null; return;
        case 'heal': {
          addFx('heal', p, s.radius);
          for (const O of zombies.values()) {
            if (O.state === 'dead') continue;
            if (O === Z) { O.hp = Math.min(O.maxHp, O.hp + O.maxHp * (s.self || 0)); continue; }
            if (hyp2(O.body.pos[0] - p[0], O.body.pos[2] - p[2]) <= s.radius) O.hp = Math.min(O.maxHp, O.hp + O.maxHp * s.frac);
          }
          Z.skill = null;
          return;
        }
        case 'chain': {
          // 곧게 날아가는 번개 구체. 맞은 사람에게서 다른 사람에게 튄다(stepProjectiles chainBolt)
          const from = [p[0], p[1] + 2.2, p[2]];
          const to = [k.tx, k.ty + 1.1, k.tz];
          addProjectile(PROJECTILE_KINDS.bolt, from, aimVelocity(from, to, s.speed, false), {
            dmg: s.dmg * dmgK, boss: true, chain: { left: s.jumps - 1, hop: s.hop, hit: [] }, life: (s.range / s.speed) * 1000 + 300
          });
          Z.skill = null;
          return;
        }
        case 'barrage': {
          // 포격: 제자리에서 예고한 좁은 자리에 포탄 하나를 포물선으로 떨어뜨린다. 떨어질 때까지 그 자리를 계속 보여 준다(act)
          const from = [p[0], p[1] + 2.2 * Math.min(1.4, Z.scale), p[2]];
          const to = [k.tx, k.ty + 0.2, k.tz];
          addProjectile(PROJECTILE_KINDS.orb, from, aimVelocity(from, to, s.speed, true), { arc: true, blast: s.blast, boss: true, life: 4000 });
          k.until = S.clock + clamp(hyp2(to[0] - from[0], to[2] - from[2]) / s.speed, 0.35, 2.2) * 1000;
          k.shots = (k.shots || 0) + 1;
          break;
        }
        case 'disc': {
          // 낫을 휘둘러 첫 원판. 나머지는 act에서 every 간격으로(체력이 적을수록 많이)
          fireDisc(Z, k, dmgK);
          k.shots = 1;
          k.until = S.clock + s.every;
          break;
        }
        case 'reap': {
          // 낫을 크게 한 바퀴: 반경 안(높이 차 3 m 안)의 사람을 벤다. 그 뒤 spinMs 동안 제자리에서 빙글빙글 돈다(act)
          addFx('reap', p, s.radius);
          for (const P of aliveList()) {
            if (!P.pos) continue;
            if (hyp2(P.pos[0] - p[0], P.pos[2] - p[2]) <= s.radius && Math.abs(P.pos[1] - p[1]) < 3) {
              hurtPlayer(P, s.dmg * dmgK, Z, ev, { area: true });
              knock(P, p, s.knock, ev);
            }
          }
          k.until = S.clock + s.spinMs;
          break;
        }
        case 'skulls': {
          spawnSkulls(Z, s, T);
          addFx('summon', p, 2);
          Z.skill = null;
          return;
        }
        case 'breath': {
          // 화염 숨결 시작: 예고 끝에 겨눈 쪽부터 뿜는다(act에서 노리는 사람 쪽으로 천천히 돈다)
          k.ang = Math.atan2(k.tx - p[0], k.tz - p[2]);
          k.until = S.clock + s.ms;
          k.next = S.clock;
          k.poolNext = S.clock + s.poolEvery;
          break;
        }
        default: Z.skill = null; return;
      }
    }
    // act 단계(시간이 걸리는 스킬)
    switch (s.kind) {
      case 'charge': {
        const sp = s.speed * (rage ? rage.speed : 1);
        const before = [p[0], p[2]];
        if (Z.fly) flyMove(Z, k.dx * sp, k.dz * sp, dt, T);
        else if (world) moveCharacter(world, Z.body, { x: k.dx * sp, z: k.dz * sp }, dt, { radius: Z.radius, accel: 200 });
        else { p[0] += k.dx * sp * dt; p[2] += k.dz * sp * dt; }
        const moved = hyp2(p[0] - before[0], p[2] - before[1]);
        for (const P of aliveList()) {
          if (!P.pos || k.hit.has(P.id)) continue;
          if (hyp2(P.pos[0] - p[0], P.pos[2] - p[2]) <= s.width * 0.5 + PLAYER_R + 0.3 && Math.abs(P.pos[1] - p[1]) < 2) {
            k.hit.add(P.id);
            hurtPlayer(P, s.dmg * dmgK, Z, ev);
            knock(P, p, s.knock, ev);
          }
        }
        // 벽에 부딪혔거나 시간이 다 됐으면 끝
        if (S.clock >= k.until || (S.clock - k.t0 > 150 && moved < sp * dt * 0.3)) { Z.skill = null; Z.attackReady = S.clock + 600; }
        return;
      }
      case 'nova': {
        const r = s.speed * (S.clock - k.t0) / 1000;
        k.r = r;
        for (const P of aliveList()) {
          if (!P.pos || k.hit.has(P.id)) continue;
          const d = hyp2(P.pos[0] - p[0], P.pos[2] - p[2]);
          if (Math.abs(d - r) > s.width * 0.5) continue;
          // 점프로 피한다: 발이 바닥에서 0.45 m 넘게 떠 있으면 넘어간다
          const gy = world ? getGroundY(world, P.pos[0], P.pos[2], P.pos[1] + 0.1) : 0;
          k.hit.add(P.id);
          if (P.pos[1] - gy > 0.45) continue;
          hurtPlayer(P, s.dmg * dmgK, Z, ev, { area: true });
        }
        holdStill(Z, dt, T);
        if (S.clock >= k.until) Z.skill = null;
        return;
      }
      case 'leap': {
        const f = clamp((S.clock - k.t0) / s.flightMs, 0, 1);
        p[0] = k.from[0] + (k.to[0] - k.from[0]) * f;
        p[2] = k.from[2] + (k.to[2] - k.from[2]) * f;
        p[1] = k.from[1] + (k.to[1] - k.from[1]) * f + Math.sin(f * Math.PI) * 5;
        Z.body.vel[0] = Z.body.vel[1] = Z.body.vel[2] = 0;
        faceTo(Z, k.to[0], k.to[2], dt, 10);
        if (f >= 1) {
          p[1] = k.to[1];
          Z.body.onGround = true;
          Z.node = -1;
          addFx('slam', p, s.radius);
          for (const P of aliveList()) {
            if (!P.pos) continue;
            const d = hyp2(P.pos[0] - p[0], P.pos[2] - p[2]);
            if (d <= s.radius && Math.abs(P.pos[1] - p[1]) < 2.5) { hurtPlayer(P, s.dmg * dmgK * (1 - 0.4 * d / s.radius), Z, ev, { area: true }); knock(P, p, 7, ev); }
          }
          Z.skill = null;
          Z.attackReady = S.clock + 500;
        }
        return;
      }
      case 'barrage': {
        // 포탄이 떨어질 때까지 제자리. shots발을 다 떨어뜨리면 moveMs 동안 걸어 다니다 다시 포격한다
        holdStill(Z, dt, T);
        if (S.clock < k.until) return;
        if (k.shots < s.shots) {
          k.phase = 'wind';
          k.until = S.clock + s.windup;
          if (T && T.pos) { k.tx = T.pos[0]; k.ty = T.pos[1]; k.tz = T.pos[2]; k.target = T.id; }
          ev.push({ type: 'skill', z: Z.id, boss: Z.boss.id, kind: s.kind, x: Math.round(k.tx * 100) / 100, z2: Math.round(k.tz * 100) / 100, ms: s.windup });
          return;
        }
        Z.skill = null;
        Z.skillReady[k.i] = S.clock + s.moveMs * (rage ? rage.cd : 1) / DIF.bossSkillRate;
        return;
      }
      case 'disc': {
        holdStill(Z, dt, T);
        if (T && T.pos) faceTo(Z, T.pos[0], T.pos[2], dt, 8);
        if (S.clock < k.until) return;
        if (k.shots < k.count) {
          if (T && T.pos) { k.tx = T.pos[0]; k.ty = T.pos[1]; k.tz = T.pos[2]; k.target = T.id; }
          fireDisc(Z, k, dmgK);
          k.shots++;
          k.until = S.clock + s.every;
          ev.push({ type: 'skill', z: Z.id, boss: Z.boss.id, kind: s.kind, x: Math.round(k.tx * 100) / 100, z2: Math.round(k.tz * 100) / 100, ms: 0 });
          return;
        }
        Z.skill = null;
        Z.attackReady = S.clock + 400;
        return;
      }
      case 'breath': {
        // 화염 숨결: 제자리에서 앞쪽 부채꼴에 불을 뿜으며 노리는 사람 쪽으로 turn rad/s씩 돈다.
        // every마다 부채꼴 안(높이 차 3.5 m 안, 입에서 보이는)의 사람에게 정해진 피해 + 화상(기절은 없다), poolEvery마다 부채꼴 안 무작위 거리에 불길 장판
        holdStill(Z, dt, T);
        if (T && T.pos) {
          let da = Math.atan2(T.pos[0] - p[0], T.pos[2] - p[2]) - k.ang;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          k.ang += clamp(da, -s.turn * dt, s.turn * dt);
        }
        const fx = Math.sin(k.ang), fz = Math.cos(k.ang);
        k.tx = p[0] + fx * s.range; k.ty = p[1]; k.tz = p[2] + fz * s.range;   // 스냅샷의 겨눈 자리 = 불길 끝(화면이 불을 그린다)
        faceTo(Z, k.tx, k.tz, dt, 12);
        if (S.clock >= k.next) {
          k.next += s.every;
          const mouth = [p[0] + fx * 0.6 * Z.scale, p[1] + 1.5 * Z.scale, p[2] + fz * 0.6 * Z.scale];
          const cos = Math.cos(s.cone);
          for (const P of aliveList()) {
            if (!P.pos) continue;
            const dx = P.pos[0] - p[0], dz = P.pos[2] - p[2], d = hyp2(dx, dz);
            if (d > s.range || Math.abs(P.pos[1] - p[1]) > 3.5) continue;
            if (d > 1 && (dx * fx + dz * fz) / d < cos) continue;
            if (world && !lineOfSight(world, mouth, [P.pos[0], P.pos[1] + 1, P.pos[2]])) continue;
            const before = P.hitUntil;
            hurtPlayer(P, s.dmg * dmgK, null, ev, { area: true, at: mouth });
            if (P.alive && P.hitUntil !== before) burnPlayer(P, ev);
          }
        }
        if (s.pool && S.clock >= k.poolNext) {
          k.poolNext += s.poolEvery;
          const dd = s.range * (0.35 + rng() * 0.6);
          const x = p[0] + fx * dd, z = p[2] + fz * dd;
          addHazard(s.pool.kind, x, world ? getGroundY(world, x, z, p[1] + 2) : p[1], z, s.pool);
        }
        if (S.clock >= k.until) { Z.skill = null; Z.attackReady = S.clock + 600; }
        return;
      }
      case 'reap': {
        // 빙글빙글: 몸을 빠르게 돌린다(화면은 방향으로 낫이 도는 모습을 그린다)
        Z.yaw += dt * 22;
        holdStill(Z, dt, T);
        if (S.clock >= k.until) { Z.skill = null; Z.attackReady = S.clock + 500; }
        return;
      }
      default: Z.skill = null;
    }
  }

  /** 보스 스킬의 밀치기(이벤트). 무적이면 밀지 않고, '부동자세' 증강이 있으면 90% 덜 민다 */
  function knock(P, from, power, ev) {
    if (!P.pos || !(power > 0) || invulnerable(P)) return;
    const k = knockMul(P);
    const dx = P.pos[0] - from[0], dz = P.pos[2] - from[2], l = hyp2(dx, dz) || 1;
    ev.push({ type: 'knock', id: P.id, v: [Math.round((dx / l) * power * k * 100) / 100, Math.round(4 * k * 100) / 100, Math.round((dz / l) * power * k * 100) / 100] });
  }

  /* ------------------------------------------------------------------ 한 간격 */
  function stepOnce(ms, ev) {
    if (S.phase === 'over') return;
    // 증강 고르기: 시계를 멈춘다(좀비·스테이지 시간·보급품·불길·분신이 모두 그대로). 고를 시간만 줄어든다
    if (S.phase === 'cards') {
      if (!connected().length) { gameOver(ev, 'left'); return; }
      S.cardsLeft -= ms;
      if (S.cardsLeft <= 0 || !anyOffers()) endCards(ev);
      return;
    }
    S.clock += ms;
    if (loot.size) expireLoot();
    const dt = ms / 1000;
    if (loot.size) fallLoot(dt);
    if (S.phase === 'prep' && S.clock >= S.phaseEnd) beginStage(ev);
    if (!connected().length) { if (S.phase !== 'over' && S.phase !== 'warmup') gameOver(ev, 'left'); return; }
    if (S.phase === 'wave') readPositions();
    stepVehicles(ev);
    // 사람: 회복
    for (const P of players.values()) {
      if (!P.alive || S.phase !== 'wave') continue;
      const regen = P.perks.regen;
      if (regen <= 0) continue;
      P.regenAcc += regen * dt;
      if (P.regenAcc >= 1 - 1e-9) { const n = Math.floor(P.regenAcc + 1e-9); P.regenAcc = Math.max(0, P.regenAcc - n); healPlayer(P, n); }
    }
    if (S.phase !== 'wave') return;
    // 화상은 피격 무적·회피와 별도로 1초마다 닳는다. 재피격은 종료 시각만 연장하고 중첩 피해를 만들지 않는다
    for (const P of players.values()) {
      if (!P.alive || !P.burnUntil) continue;
      while (P.burnNext <= S.clock && P.burnNext <= P.burnUntil && P.alive) {
        P.burnNext += BOSS_BURN_TICK_MS;
        if (invulnerable(P)) continue;
        const shield = Math.min(P.shield, BOSS_BURN_DAMAGE);
        P.shield -= shield;
        const dmg = BOSS_BURN_DAMAGE - shield;
        if (dmg > 0) {
          applyHpLoss(P, dmg, ev);
          P.hurtAt = S.clock; P.hurtFrom = null;
        }
      }
      if (S.clock >= P.burnUntil) P.burnUntil = P.burnNext = 0;
    }
    // 중독(하드 15스테이지 핵심 연구원): 중독 보스가 살아 있는 동안 살아 있는 모든 사람이 everyMs마다 고정 피해를 받는다
    // (보호막이 먼저 막고, 무적이면 건너뛴다). 보스가 쓰러지면 바로 멈춘다
    let tox = null;
    for (const Z of zombies.values()) if (Z.boss && Z.boss.poison && Z.state !== 'dead') { tox = Z.boss.poison; break; }
    if (!tox) S.poisonNext = 0;
    else {
      if (!S.poisonNext) S.poisonNext = S.clock + tox.everyMs;
      while (S.clock >= S.poisonNext) {
        S.poisonNext += tox.everyMs;
        for (const P of players.values()) {
          if (!P.alive || invulnerable(P)) continue;
          const shield = Math.min(P.shield, tox.dmg);
          P.shield -= shield;
          const dmg = tox.dmg - shield;
          if (dmg > 0) { applyHpLoss(P, dmg, ev); P.hurtAt = S.clock; P.hurtFrom = null; }
        }
      }
    }
    if (S.phase !== 'wave') return;
    if (revives.size) stepRevives(ms, ev);
    updateFlow();
    if (train) stepTrain(ev);
    spawnTick(ev);
    birdTick();
    if (yasuoTornadoes.length) stepYasuoTornadoes(dt, ev);
    stepYasuoUlts(ev);
    rebuildGrid();
    for (const Z of zombies.values()) {
      if (S.phase !== 'wave') break;
      stepZombie(Z, dt, ev);
      if (Z.t && Z.t.gas) gasTrail(Z);
    }
    if (S.phase !== 'wave') return;
    stepProjectiles(dt, ev);
    stepHazards(dt, ev);
    if (DIF.fieldLingerMs > 0) stepFieldDebuffs(dt, ev);
    stepAuras(dt, ev);
    if (wire.length) wireTick(dt, ev);
    stepFields(dt, ev);
    for (const D of [...decoys.values()]) if (S.clock >= D.until) removeDecoy(D, ev, 'time');
    // 쓰러진 좀비 정리
    for (const [id, Z] of zombies) if (Z.state === 'dead' && S.clock - Z.deadAt > DEAD_KEEP_MS) zombies.delete(id);
    for (let i = fxList.length - 1; i >= 0; i--) if (S.clock - fxList[i].at > FX_KEEP_MS) fxList.splice(i, 1);
    if (S.phase !== 'wave') return;
    if (!R.pauseOnCards) expireOffers(ev);
    // 다 잡았으면 남은 시간 경험치를 받고 바로 다음 스테이지, 시간이 다 되면 남은 좀비를 둔 채 다음 스테이지
    if (!stageBusy()) clearStage(ev);
    else if (S.clock >= S.stageEnd) timeUp(ev);
    maybeCards(ev);
  }

  function tick(dtMs) {
    if (S.disposed || S.phase === 'warmup') return [];
    const ev = [];
    const d = num(dtMs, 0);
    if (!(d > 0)) return ev;
    S.tickAt = S.clock;                // 이번 tick이 시작한 시각(살리기 신호 끊김을 잰다)
    acc += Math.min(d, 2000);
    let n = 0;
    while (acc >= STEP_MS && n < 90) { acc -= STEP_MS; stepOnce(STEP_MS, ev); n++; }
    return ev;
  }

  /* ------------------------------------------------------------------ 사람 들고 나감 */
  function addPlayer(p) {
    if (!p || p.id == null) return [];
    const id = String(p.id);
    const old = players.get(id);
    if (old) {
      if (p.ttl !== undefined && normalizeTitleId(p.ttl) !== old.ttl) { old.ttl = normalizeTitleId(p.ttl); refreshStats(old); }   // 칭호를 바꿔 다시 들어옴
      if (old.connected) { if (p.name) old.name = String(p.name).slice(0, 24); return []; }
      old.connected = true;
      return [{ type: 'join', id, name: old.name, playing: false }];
    }
    if (connected().length >= R.maxPlayers) return [{ type: 'reject', reason: 'full', id }];
    const P = makePlayer(p);
    players.set(id, P);
    const ev = [{ type: 'join', id, name: P.name, playing: false }];
    // 준비 중이면 바로 나오고, 아니면 다음 스테이지에 나온다(증강은 앞으로 오르는 레벨부터 함께 받는다)
    if (S.phase === 'prep') spawnPlayer(P, players.size - 1, ev);
    return ev;
  }

  function removePlayer(id) {
    const P = players.get(String(id));
    if (!P || !P.connected) return [];
    P.connected = false;
    const ev = [{ type: 'leave', id: P.id }];
    if (P.alive) { P.alive = false; }
    P.offer = null; P.picks = 0; P.chestQueue.length = 0;
    P.yasuoHits = 0; P.yasuoExpires = 0; P.yasuoSwing = null; P.yasuoUlt = null;
    // 나간 사람은 쓰러진 몸도 없다(다시 들어오면 다음 스테이지에 나온다). 이 사람이 하던 살리기, 이 사람을 살리던 것도 끝
    P.downPos = null;
    revives.delete(P.id);
    dropRevivesBy(P.id);
    for (const D of [...decoys.values()]) if (D.owner === P.id) removeDecoy(D, null, 'leave');
    if (S.phase === 'cards' && !anyOffers() && connected().length) endCards(ev);
    if (!connected().length) gameOver(ev, 'left');
    else if (S.phase === 'wave' && !aliveList().length) gameOver(ev, 'wiped');
    return ev;
  }

  /* ------------------------------------------------------------------ 스냅샷 */
  function snapshot() {
    const now = S.clock;
    const p = [];
    const pids = [...players.keys()];
    for (const P of players.values()) {
      const hurt = P.hurtFrom && now - P.hurtAt < HURT_KEEP_MS ? [cm(P.hurtFrom[0]), cm(P.hurtFrom[2]), Math.round(now - P.hurtAt)] : 0;
      // 밀려남: [번호, 속도 x, y, z(cm/s), 지난 ms] (knockKeepMs 동안만) · 쓰러진 자리: [x, y, z(cm), 살리기 진행(0~1000), 살리는 사람 번호(p 순서, 없으면 -1)]
      const kn = P.knockV && now - P.knockAt < R.knockKeepMs ? [P.knockSeq, cm(P.knockV[0]), cm(P.knockV[1]), cm(P.knockV[2]), Math.round(now - P.knockAt)] : 0;
      // 쓰러진 자리는 살릴 수 있는 웨이브 동안만 싣는다(전멸 화면에 표시가 남지 않게)
      const rv = !P.alive && P.downPos ? revives.get(P.id) : null;
      const dn = !P.alive && P.downPos && S.phase === 'wave'
        ? [cm(P.downPos[0]), cm(P.downPos[1]), cm(P.downPos[2]), rv ? Math.round(clamp(rv.ms / R.reviveHoldMs, 0, 1) * 1000) : 0, rv ? pids.indexOf(rv.by) : -1]
        : 0;
      p.push([
        P.id, P.name, Math.round(P.hp), P.maxHp, P.alive ? 1 : 0, P.kills, P.connected ? 1 : 0, encodeCards(P.cards),
        P.offer ? encodeCards(P.offer.cards) : '', P.offer ? P.offer.rerolls : 0, P.picked ? 1 : 0, P.downs, Math.round(P.damage),
        Math.round(P.shield), P.heads, P.bossKills, hurt, P.spawned ? 1 : 0, P.picks, P.offer && P.offer.chest ? CHEST_GRADE_CODE[P.offer.chest] : 0,
        P.offer && !R.pauseOnCards ? Math.max(0, Math.round(P.offerUntil - now)) : 0, invulnerable(P) ? Math.max(1, Math.round((P.offer ? 0 : P.invulnUntil - now))) : 0,
        kn, dn,
        Math.max(0, Math.round((P.burnUntil || 0) - now)), Math.max(0, Math.round((P.burnNext || 0) - now)),
        Math.max(0, Math.round((P.noHealUntil || 0) - now)),
        [P.yasuoHits, Math.max(0, Math.round(P.yasuoExpires - now)), P.yasuoLastShot, P.yasuoLastShot ? Math.max(0, Math.round(now - P.yasuoLastAt)) : 0],
        // 공중 연타: [보스 번호, 남은 ms, 자리 x·y·z(cm), 다음 타격 번호, 한 번 피해, 한 번 칼날 폭풍 피해](없으면 0)
        P.yasuoUlt ? [P.yasuoUlt.z, Math.max(0, Math.round(P.yasuoUlt.until - now)), ...P.yasuoUlt.pos.map(cm), P.yasuoUlt.next, P.yasuoUlt.damage, P.yasuoUlt.aoe] : 0,
        Math.max(0, Math.round(P.yasuoUltReadyAt - now)),   // 공중 연타 재사용까지 ms
        Math.max(0, Math.round(P.rushUntil - now)),         // 탄약 폭주 남은 ms
        P.ttl || ''                                          // 칭호 id(옛 화면은 이 칸을 읽지 않는다)
      ]);
    }
    const z = [];
    const killers = [];
    for (const Z of zombies.values()) {
      let f = 0;
      if (Z.state === 'dead') f |= ZF.dead;
      if (Z.state === 'wind' || (Z.skill && Z.skill.phase === 'wind')) f |= ZF.wind;
      if (Z.state === 'rise') f |= ZF.rise;
      if (Z.slowUntil > now) f |= ZF.slow;
      if (Z.hasteUntil > now) f |= ZF.haste;
      if (Z.armorUntil > now) f |= ZF.armor;
      if (Z.enraged) f |= ZF.rage;
      // 공중: 도약·밀려 날아감·러너 뜀, 그리고 날아오른 화룡(화면이 날갯짓을 빠르게 그린다)
      if ((Z.skill && Z.skill.s.kind === 'leap' && Z.skill.phase === 'act') || Z.knockUntil > now || Z.hop || Z.aloft) f |= ZF.air;
      if (Z.frozenUntil > now) f |= ZF.frozen;
      if (Z.plate > 0) f |= ZF.plate;
      if (Z.state === 'wind' && Z.windGrab) f |= ZF.hook;   // 그랩 예고: 화면이 겨눈 쪽으로 바닥 선을 그린다
      const row = [Z.id, Z.code, cm(Z.body.pos[0]), cm(Z.body.pos[1]), cm(Z.body.pos[2]), Math.round(Z.yaw * 100), Math.ceil((Z.hp / Z.maxHp) * 100), f];
      if (Z.plate > 0) row.push(Math.ceil((Z.plate / Z.plateMax) * 100));   // 갑옷 남은 비율(%)
      if (Z.state === 'dead' && Z.killer) { const i = pids.indexOf(Z.killer); if (i >= 0) killers.push([Z.id, i]); }
      z.push(row);
    }
    const b = [];
    for (const Z of zombies.values()) {
      if (!Z.boss || Z.state === 'dead') continue;
      // 날아오른 화룡이 불을 뿜는 동안은 화염 숨결 act로 싣는다(r = 겨눈 높이 + 10)
      const k = Z.skill || (Z.aloft && Z.aloft.on ? Z.aloft.k : null);
      b.push([Z.id, Z.boss.code, Math.round(Z.hp), Z.maxHp, k ? SKILL_KINDS[k.s.kind] : 0, k ? (k.phase === 'wind' ? 1 : 2) : 0,
        k ? cm(k.tx) : 0, k ? cm(k.tz) : 0, k ? Math.max(0, Math.round(k.until - now)) : 0, k ? Math.round((k.r || 0) * 100) : 0, Z.enraged ? 1 : 0]);
    }
    // 회수 중인 갈고리는 끝까지 남은 ms와 붙잡힌 플레이어 ID도 싣는다.
    const pr = projectiles.map((q) => {
      const row = [q.id, q.kind, cm(q.pos[0]), cm(q.pos[1]), cm(q.pos[2]), cm(q.vel[0]), cm(q.vel[1]), cm(q.vel[2]), q.arc ? 1 : 0, q.pull || 0];
      if (q.target && q.target.alive && q.target.connected) row.push(Math.max(0, q.returnUntil - now), q.target.id);
      return row;
    });
    const hz = hazards.map((h) => [h.id, h.kind, cm(h.x), cm(h.y), cm(h.z), cm(h.r), Math.max(0, Math.round(h.until - now)), h.ms]);
    const fx = fxList.map((e) => [e.id, e.kind, cm(e.x), cm(e.y), cm(e.z), cm(e.r), Math.round(now - e.at)]);
    // 바닥 보급품: [번호, 종류 코드, x, y, z(cm), 남은 시간(0.1초)]
    const lt = [...loot.values()].map((L) => [L.id, LOOT_TYPES[L.kind].code, cm(L.x), cm(L.y), cm(L.z), Math.max(0, Math.round((L.until - now) / 100))]);
    // 불길: [번호, 종류, x, y, z, 반지름(cm), 남은 ms, 전체 ms] · 분신: [번호, x, y, z, 체력 %, 주인 번호(p 순서), 남은 ms]
    const af = fields.map((f) => [f.id, f.kind, cm(f.x), cm(f.y), cm(f.z), cm(f.r), Math.max(0, Math.round(f.until - now)), f.ms]);
    const dc = [...decoys.values()].map((D) => [D.n, cm(D.pos[0]), cm(D.pos[1]), cm(D.pos[2]), Math.ceil((D.hp / D.maxHp) * 100), pids.indexOf(D.owner), Math.max(0, Math.round(D.until - now))]);
    // 진행 중인 회오리는 방장 이전 뒤에도 같은 적을 두 번 맞히지 않도록 적중 번호를 싣는다.
    const yt = yasuoTornadoes.map((t) => [pids.indexOf(t.owner), cm(t.pos[0]), cm(t.pos[1]), cm(t.pos[2]), t.dir[0], t.dir[2], cm(t.left), [...t.hit], t.dir[1]]);
    // 열차: [단계 번호(wire.js TRAIN_STATES), 그 단계에 들어간 지 ms](열차 맵만)
    const tn = train ? [TRAIN_STATES.indexOf(S.train.state), Math.max(0, Math.round(now - S.train.at))] : 0;
    let alive = 0;
    for (const Z of zombies.values()) if (Z.state !== 'dead' && !isBird(Z)) alive++;
    const stageLeft = S.phase === 'wave' || S.phase === 'cards' ? Math.max(0, Math.round(S.stageEnd - now)) : null;
    // 하드 장판 디버프: [p 줄 번호, 장판 종류 번호, 남은 ms, 초당 피해 ×10, 느려짐 %](없으면 싣지 않는다)
    const fd = [];
    pids.forEach((id, n) => { for (const [kind, f] of players.get(id).fields) if (f.until > now) fd.push([n, kind, Math.round(f.until - now), Math.round(f.dps * 10), Math.round(f.slow * 100)]); });
    return {
      v: HORDE_SNAPSHOT_VERSION,
      ph: S.phase === 'over' ? 'matchEnd' : S.phase === 'warmup' ? 'warmup' : 'live',
      zp: PHASE_CODE[S.phase], st: S.stage,
      tl: S.phase === 'cards' ? Math.max(0, Math.round(S.cardsLeft)) : S.phaseEnd ? Math.max(0, Math.round(S.phaseEnd - now)) : null,
      sl: stageLeft, xp: [S.level, S.xp, xpNeed(S.level, R), S.xpTotal],
      el: S.startedAt == null ? 0 : Math.round((S.endedAt != null ? S.endedAt : now) - S.startedAt),
      sd: seed, left: S.queue.length + alive, tot: S.total, kd: S.killedStage, rb: S.recentBosses.slice(0, 10), fs: S.firstStage,
      p, z, kz: killers, b, pr, hz, fx, lt, af, dc, yt, tn, over: S.over,
      ...(DIFF_ID !== 'normal' ? { df: DIFF_ID } : {}),   // 난이도(노말이면 싣지 않는다)
      ...(props.some((pr) => pr.broken) ? { bk: props.filter((pr) => pr.broken).map((pr) => pr.i) } : {}),   // 부서진 물건 번호(자동차는 잿더미. 없으면 싣지 않는다)
      ...(props.some((pr) => crackOf(pr)) ? { bc: props.filter((pr) => crackOf(pr)).map((pr) => [pr.i, crackOf(pr)]) } : {}),   // 금 간 물건 [번호, 단계 1~3](없으면 싣지 않는다)
      ...(props.some((pr) => pr.boomAt && !pr.broken) ? { bf: props.filter((pr) => pr.boomAt && !pr.broken).map((pr) => [pr.i, Math.max(0, Math.round(pr.boomAt - now))]) } : {}),   // 불붙은 자동차 [번호, 터지기까지 ms]
      ...(fd.length ? { fd } : {})
    };
  }

  function dispose() { S.disposed = true; zombies.clear(); players.clear(); loot.clear(); decoys.clear(); revives.clear(); fields.length = 0; projectiles.length = 0; hazards.length = 0; yasuoTornadoes.length = 0; }

  /** 방장 이전: 스냅샷의 단계·사람·좀비를 이어받는다(좀비 판단·보스 스킬 시간은 처음부터) */
  function restoreFrom(view) {
    if (!view) return;
    S.stage = view.stage;
    S.firstStage = Math.max(1, view.firstStage || 1);
    S.startedAt = 0;
    S.clock = Math.max(0, view.elapsedMs || 0);
    S.recentBosses = (view.recentBosses || []).slice(0, 10);
    S.total = view.total || 0;
    S.killedStage = view.killedStage || 0;
    if (view.xp) { S.level = Math.max(1, view.xp.level | 0); S.xp = Math.max(0, view.xp.xp | 0); S.xpTotal = Math.max(0, view.xp.total | 0); }
    S.stageEnd = S.clock + Math.max(3000, view.stageLeftMs == null ? R.stageMs : view.stageLeftMs);
    for (const vp of view.players) {
      let P = players.get(vp.id);
      if (!P) { P = makePlayer({ id: vp.id, name: vp.name, ttl: vp.ttl }); P.connected = false; players.set(vp.id, P); }
      P.cards = vp.cards.slice();
      refreshStats(P);
      P.hp = vp.hp; P.alive = !!vp.alive && P.connected; P.spawned = !!vp.spawned;
      P.kills = vp.kills; P.heads = vp.heads; P.bossKills = vp.bossKills; P.damage = vp.damage; P.downs = vp.downs; P.shield = vp.shield;
      P.picked = !!vp.picked;
      P.picks = Math.max(0, vp.picks | 0);
      P.chestQueue = vp.chest ? [vp.chest] : [];
      P.offer = vp.offer.length ? { cards: vp.offer.slice(), roll: 5, round: ++S.offerRound, rerolls: vp.rerolls, count: vp.offer.length, chest: vp.chest || null } : null;
      if (P.offer && P.picks < 1) P.picks = 1;
      P.offerUntil = S.clock + Math.max(5000, vp.offerLeftMs || R.cardMs);
      // 남은 무적(증강을 고른 직후·무적의 방패)은 그 종류의 최대 시간 안에서 잇는다
      P.invulnUntil = vp.invuln ? S.clock + Math.min(Math.max(R.pickInvulnMs, R.shieldInvulnMs), vp.invulnMs || R.pickInvulnMs) : 0;
      P.hitUntil = 0;
      P.yasuoHits = vp.yasuoHits || 0;
      P.yasuoExpires = S.clock + (vp.yasuoStackMs || 0);
      P.yasuoLastShot = vp.yasuoLastShot || 0;
      P.yasuoLastAt = P.yasuoLastShot ? S.clock - (vp.yasuoLastAgo || 0) : -Infinity;
      if (P.alive && vp.yasuoUlt && vp.yasuoUlt.leftMs > 0) {
        const u = vp.yasuoUlt;
        P.yasuoUlt = { z: u.z, until: S.clock + u.leftMs, next: u.next, damage: u.damage, aoe: u.aoe, pos: u.pos.slice() };
        P.pos = u.pos.slice();
        P.invulnUntil = Math.max(P.invulnUntil, P.yasuoUlt.until);
      }
      P.yasuoUltReadyAt = S.clock + (vp.yasuoUltCdMs || 0);
      P.rushUntil = S.clock + (vp.rushMs || 0);
      // 쓰러진 자리는 잇는다(동료가 그 자리에서 살린다. 하던 살리기는 처음부터). 아직 화면에 실리는 밀려남은 같은 번호로 이어 싣는다
      P.downPos = !P.alive && P.connected && vp.down ? vp.down.pos.slice() : null;
      if (vp.knock && vp.knock.ago < R.knockKeepMs) { P.knockSeq = vp.knock.seq | 0; P.knockV = vp.knock.v.slice(); P.knockAt = S.clock - vp.knock.ago; }
      P.burnUntil = S.clock + (vp.burnMs || 0);
      P.burnNext = S.clock + (vp.burnNextMs || 0);
      P.noHealUntil = S.clock + (vp.noHealMs || 0);
      // 하드 장판 디버프는 남은 시간·세기 그대로 잇는다(느려짐은 화면에 이미 걸려 있다)
      P.fields.clear();
      for (const f of vp.fields || []) if (f.leftMs > 0) P.fields.set(f.kind, { until: S.clock + f.leftMs, dps: f.dps, slow: f.slow, tick: 0, slowAt: S.clock });
    }
    // 부서진 물건은 부서진 채로(탈것은 충돌체를 둔 잿더미), 금 간 물건은 그 단계 가운데 체력으로, 불붙은 탈것은 남은 시간 뒤에 터지게 잇는다
    for (const i of view.broken || []) if (props[i] && !props[i].broken) { props[i].broken = true; props[i].hp = 0; if (!props[i].vehicle) for (const c of props[i].b.colliders) { c.broken = true; disableCollider(c); } }
    for (const [i, lv] of view.cracked || []) if (props[i] && !props[i].broken) props[i].hp = props[i].max * (1 - (lv - 0.5) / 3);
    for (const [i, ms] of view.burning || []) if (props[i] && props[i].vehicle && !props[i].broken) { props[i].boomAt = S.clock + ms; props[i].hp = Math.min(props[i].hp, props[i].max * R.vehicleIgniteFrac); }
    // 바닥 보급품은 번호와 남은 시간을 그대로 잇는다(화면의 보급품이 바뀌지 않게)
    for (const vl of view.loot || []) {
      const L = { id: vl.id, kind: vl.kind, x: vl.pos[0], y: vl.pos[1], z: vl.pos[2], until: S.clock + vl.leftMs };
      settleLoot(L);
      loot.set(vl.id, L);
      S.nextLoot = Math.max(S.nextLoot, vl.id + 1);
    }
    const phase = view.phase;
    if (phase === 'wave' || phase === 'cards') {
      let alive = 0;
      for (const vz of view.zombies) {
        if (vz.dead) continue;
        const spec = vz.boss ? { boss: vz.boss.id } : { type: (vz.type || ZOMBIE_TYPES.walker).id };
        const Z = makeZombie(spec, vz.pos.slice(), { noArmor: true });
        // 갑옷은 스냅샷의 남은 비율로 잇는다
        if (vz.plate > 0 && !vz.boss) { Z.plateMax = Math.round(Z.maxHp * (DIF.armorFrac || 0.5)); Z.plate = Math.max(1, Math.round(Z.plateMax * vz.plate)); }
        // 스냅샷에는 이미 비행 높이가 들어 있다. makeZombie의 스폰 높이를 두 번 더하지 않는다.
        if (Z.fly) Z.body.pos[1] = vz.pos[1];
        // 번호를 그대로 이어 써서 화면의 좀비가 바뀌지 않게 한다
        zombies.delete(Z.id);
        Z.id = vz.id;
        zombies.set(Z.id, Z);
        S.nextZ = Math.max(S.nextZ, vz.id + 1);
        Z.hp = Math.max(1, Math.round(Z.maxHp * vz.hpFrac));
        Z.state = 'move'; Z.yaw = vz.yaw;
        if (Z.boss) { const vb = view.bosses.find((x) => x.id === vz.id); if (vb) { Z.maxHp = vb.maxHp; Z.hp = Math.max(1, vb.hp); } }
        // 자폭 새·해골이 노리던 사람은 스냅샷에 없다: 새는 가장 높은 곳의 사람, 해골은 가장 가까운 사람을 노린다(없으면 다음 틱에 사라진다)
        if (isBird(Z)) { Z.prey = Z.t.kamikaze.seek === 'highest' ? birdPrey() : nearestAlive(Z.body.pos); continue; }
        alive++;
      }
      // 이번 스테이지에 아직 나오지 않은 자폭 새 시각(스테이지가 시작한 시각 기준)
      S.birdAt = birdTimes(S.stage, R).map((ms) => S.stageEnd - R.stageMs + ms).filter((t) => t > S.clock);
      const mix = zombieMix(S.stage, DIFF_ID);
      // 공중 연타 중인 보스는 남은 시간만큼 묶어 두고, 날아가던 회오리는 이어서 간다
      for (const P of players.values()) if (P.yasuoUlt) {
        const Z = zombies.get(P.yasuoUlt.z);
        if (Z) Z.frozenUntil = Math.max(Z.frozenUntil || 0, P.yasuoUlt.until);
      }
      for (const t of view.yasuoTornadoes || []) if (players.get(t.owner)?.alive && t.left > 0)
        yasuoTornadoes.push({ owner: t.owner, pos: t.pos.slice(), dir: t.dir.slice(), left: t.left, hit: new Set(t.hit) });
      for (let i = Math.max(0, view.left - alive); i > 0; i--) S.queue.push({ type: pickWeighted(mix, rng).type.id });
      S.spawnAt = S.clock + 1500;
      // 열차: 나올 좀비가 남았으면 문을 연 채로, 다 나왔으면 떠난 것으로 이어 간다
      if (train) { S.train = S.queue.length ? { state: 'open', at: S.clock - train.openMs, emptyAt: null } : { state: 'gone', at: S.clock, emptyAt: null }; setTrainSolids(trainParts, S.train.state); }
      if (phase === 'cards') { S.phase = 'cards'; S.cardsLeft = Math.max(5000, view.timeLeftMs || R.cardMs); }
      else S.phase = 'wave';
    } else if (phase === 'prep') { S.phase = 'prep'; S.phaseEnd = S.clock + Math.max(1500, view.timeLeftMs || R.prepMs); }
    else { S.phase = 'wave'; S.stageEnd = S.clock + R.stageMs; S.spawnAt = S.clock + 1500; }
    S.startedAt = 0;
  }
  if (o.restore) restoreFrom(o.restore);

  return {
    start, tick, claimHit, claimSwordSwing, claimExplosion, cardAction, claimLoot, reviveAction, addPlayer, removePlayer, snapshot, dispose,
    /** 세션의 방장 루프가 부르는 match.js 메서드 중 이 모드에서 할 일이 없는 것 */
    setLoadout: () => [],
    respawnNow: () => [{ type: 'reject', reason: 'not_ffa' }],
    bombIntent: () => [{ type: 'reject', reason: 'not_bomb' }],
    get phase() { return S.phase; },
    get stage() { return S.stage; },
    get seed() { return seed; },
    get rules() { return R; },
    get mode() { return 'zombie'; },
    /** 시험·디버그용 내부(읽기 전용으로 쓸 것) */
    get internals() {
      return {
        S, zombies, players, projectiles, hazards, fxList, loot, gates, decoys, fields, revives, props, addXp: (n) => { const ev = []; addXp(n, ev); maybeCards(ev); return ev; },
        // 개발 도구(game/devtools.js, 로컬 혼자 하기만): at 둘레의 걸을 수 있는 칸에 좀비·보스({ type } | { boss })를 세운다 · 좀비를 쓰러뜨린다
        spawn: (spec, at) => {
          const n = nav && nav.nearestWalkable ? nav.nearestWalkable({ x: at[0], y: at[1], z: at[2] }, 4) : null;
          return makeZombie(spec, n ? [n.x, n.y, n.z] : at);
        },
        kill: (Z) => { if (Z && Z.state !== 'dead') killZombie(Z, null, {}, []); }
      };
    },
    /** 이어받기(restoreHorde) 뒤 바로 다음 단계를 시작할 때 쓴다 */
    resume() {
      const ev = [];
      if (S.phase === 'wave') {
        let i = 0;
        for (const P of players.values()) if (P.connected && P.alive) ev.push({ type: 'spawn', id: P.id, spawn: null, hp: P.hp, maxHp: P.maxHp, keep: true, i: i++ });
        ev.push({ type: 'phase', phase: 'wave', stage: S.stage, ms: 0, resumed: true });
      } else ev.push({ type: 'phase', phase: S.phase, stage: S.stage, ms: S.phase === 'cards' ? Math.round(S.cardsLeft) : S.phaseEnd ? Math.round(S.phaseEnd - S.clock) : 0, resumed: true });
      return ev;
    }
  };
}

/** 방장 이전: 스냅샷으로 새 방장의 시뮬레이션을 만든다. 난이도는 스냅샷(df)의 값을 잇는다 */
export function restoreHorde(snapshot, opts = {}) {
  const view = applyHordeSnapshot(snapshot);
  if (!view) return null;
  const players = (opts.players || []).map((p) => ({ id: p.id, name: p.name }));
  const rules = { ...(opts.rules || {}), difficulty: view.difficulty };
  return createHorde({ ...opts, rules, players, seed: view.seed, restore: view, startStage: 1 });
}

/** 피해 공식은 damage.js에 있다. 예전 경로(director.js)로 가져오는 곳을 위해 다시 내보낸다 */
export { BLAST_MUL, nadeDamage, zombieHitDamage };
/** 스냅샷 모양과 풀기는 wire.js에 있다. 예전 경로(director.js)로 가져오는 곳을 위해 다시 내보낸다 */
export { HORDE_SNAPSHOT_VERSION, HORDE_PHASES, ZF, FIELD_KINDS, zombieIdOf, applyHordeSnapshot, hordeSummary };
export { isZombieId, BOSS_CODE_BASE, BOSSES };
