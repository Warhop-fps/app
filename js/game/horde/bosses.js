/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기의 보스 12종과 50스테이지마다 홀로 나오는 최종 보스 사신, 하드에만 나오는 고정 보스(15스테이지 핵심 연구원·36스테이지 암흑 군주·70스테이지 전설의 용)와 하드 무작위 보스(회오리 군주). 일반 보스는 3스테이지마다 무작위로 나오고(50스테이지가 넘으면 2마리, 100스테이지가 넘으면 3마리) 저마다 스킬이나 원거리 공격을 쓴다.
 *          스킬은 몇 가지 기본 동작(돌진·내려찍기·충격파·도약·순간이동·소환·투사체·장판·비명·방어·치유·연쇄 번개·포격·낫 칼날·회전 베기·해골 유도탄·화염 숨결)을 값으로 조합한다.
 *          동작 구현은 director.js, 그림은 view.js. 이름·생김새는 이 게임에서 직접 지었다.
 */
import { t } from '../../core/i18n.js';

/**
 * 스킬 기본 동작 번호(스냅샷에 싣는 값)와 화면 이름. windup = 예고(바닥 표시·몸짓) 시간, cd = 다시 쓰기까지(ms).
 */
export const SKILL_KINDS = Object.freeze({
  charge: 1,   // 예고 뒤 직선으로 돌진. 부딪히면 피해 + 밀려남
  slam: 2,     // 제자리에서 내려찍기. 반경 안 피해
  nova: 3,     // 퍼져 나가는 고리. 고리가 지나갈 때 땅에 있으면 맞는다(점프로 피한다)
  leap: 4,     // 사람이 달리는 쪽으로 살짝 앞선 자리를 처음에 정하고(바닥에 점점 커지는 빨간 원), 예고 뒤 그곳으로 뛰어올라 떨어진다. 예고 동안 자리를 따라가지 않는다
  blink: 5,    // 사람 뒤 자리를 처음에 정하고(바닥에 움직이지 않는 빨간 원), 예고 1초 뒤 그곳으로 순간이동
  summon: 6,   // 좀비를 불러낸다
  volley: 7,   // 투사체 여러 발(산·통·가시). 떨어진 자리에 장판을 남길 수 있다
  pool: 8,     // 장판 덩어리를 포물선으로 던진다. 떨어진 자리에 장판(피해·느려짐)
  scream: 9,   // 비명: 사람은 느려지고 좀비는 빨라진다
  armor: 10,   // 잠시 받는 피해를 줄인다
  heal: 11,    // 둘레 좀비와 자신을 치유
  chain: 12,   // 곧게 날아가는 번개 구체. 맞은 사람에게서 가까운 다른 사람에게 튄다
  barrage: 13, // 포격: 제자리에 서서 좁은 자리를 예고하고 포탄을 포물선으로 떨어뜨리기를 shots번, 그 뒤 moveMs 동안 걷는다
  disc: 14,    // 낫 칼날: 낫을 휘둘러 회전하는 칼날 원판을 곧게 날린다. 체력이 적을수록 every 간격으로 더 많이(최대 max발)
  reap: 15,    // 회전 베기: 낫을 크게 빙글빙글 휘둘러 반경 안을 벤다
  skulls: 16,  // 해골 유도탄: 쏘면 부서지는 해골(rules.js ZOMBIE_TYPES.skull)을 min~max개 내보낸다. 체력이 적을수록 많이
  breath: 17   // 화염 숨결: 예고 뒤 ms 동안 앞쪽 부채꼴(사거리 range, 반각 cone)에 불을 뿜으며 노리는 사람 쪽으로 turn rad/s씩 돈다. every마다 그 안의 사람에게 피해와 화상, poolEvery마다 불길 장판
});
export const SKILL_NAMES = Object.freeze({
  charge: t('horde.skill.charge'), slam: t('horde.skill.slam'), nova: t('horde.skill.nova'), leap: t('horde.skill.leap'), blink: t('horde.skill.blink'), summon: t('horde.skill.summon'),
  volley: t('horde.skill.volley'), pool: t('horde.skill.pool'), scream: t('horde.skill.scream'), armor: t('horde.skill.armor'), heal: t('horde.skill.heal'), chain: t('horde.skill.chain'), barrage: t('horde.skill.barrage'),
  disc: t('horde.skill.disc'), reap: t('horde.skill.reap'), skulls: t('horde.skill.skulls'), breath: t('horde.skill.breath')
});
const KIND_BY_CODE = new Map(Object.entries(SKILL_KINDS).map(([k, v]) => [v, k]));
export const skillKindOf = (code) => KIND_BY_CODE.get(code | 0) || null;

/** 장판 종류(스냅샷 번호). gas = 하드 독가스 좀비가 지나간 자리에 남기는 독가스(rules.js ZOMBIE_TYPES.stinker), meteor = 메테오가 떨어질 자리 예고(피해 없음) */
export const HAZARD_KINDS = Object.freeze({ acid: 1, fire: 2, web: 3, frost: 4, shock: 5, gas: 6, meteor: 7 });
/** 투사체 종류(스냅샷 번호). meteor = 전설의 화룡 메테오, ember = 메테오가 떨어진 자리에서 십자로 퍼지는 불덩이 */
export const PROJECTILE_KINDS = Object.freeze({ spit: 1, acid: 2, barrel: 3, web: 4, shard: 5, hook: 6, curse: 7, ice: 8, bolt: 9, orb: 10, missile: 11, disc: 12, twister: 13, meteor: 14, ember: 15 });

/**
 * hp = 5스테이지 기준 체력(bossHpMul을 곱한다. 첫 보스인 3스테이지는 약 0.85배), damage = 근접 피해(dmgMul을 곱한다), scale = 화면·히트박스 배율, radius = 충돌 반지름.
 * enrage = 체력이 at 아래로 내려가면 빨라지고 세지며 스킬을 더 자주 쓴다(원거리 공격 쿨타임도 cd배).
 * flying = 비행 좀비처럼 공중에서 움직인다(cruise = 노리는 사람 발보다 떠 있는 높이, 없으면 비행 좀비와 같은 5 m). ranged = 일반 좀비의 원거리 공격과 같은 모양(rules.js ZOMBIE_TYPES), blast가 있으면 닿은 자리에서 터진다.
 * final = 최종 보스: 무작위로 뽑지 않고 HORDE.finalEvery 스테이지마다 홀로 나온다(director buildQueue). 스킬의 fixed = 피해에 스테이지·성남 배율을 곱하지 않는다.
 * stage·difficulty = 무작위로 뽑지 않고 그 난이도의 그 스테이지에만 나온다(director buildQueue). 일반 보스 대신 홀로 나오고, extra면 그 스테이지의 일반 보스와 함께 나온다.
 * veil = 살아 있는 동안 화면을 덮는 안개(view.js → renderer.js setVeil): 'dark' 검은 안개(시야를 좁힌다), 'poison' 연한 초록 독안개.
 * passive = 공격하지 않고 맵을 돌아다니기만 한다. poison = 살아 있는 동안 살아 있는 모든 사람이 everyMs마다 dmg 고정 피해(중독, 보호막이 먼저 막는다).
 * difficulty만 있고 stage가 없으면 그 난이도에서만 무작위 보스로 뽑힌다(pickBosses). pull = 반경 r 안의 사람을 보스 쪽으로 끌어당기는 바람(초속 speed, 각 화면이 내 몸에 건다:
 * view.js pullAt → engine/player.js setDrift), aura = 몸 둘레를 도는 회오리 n개, 반경 r 안의 사람은 0.5초마다 dps × 피해 배율의 고정 피해(director stepAuras).
 * 스킬 volley의 low = 발 높이에서 바닥을 따라 쏜다, r = 맞는 반경, lift = 맞은 사람을 띄워 날린다(push·up m/s)
 */
const BOSS_TABLE = [
  {
    id: 'butcher', code: 1, name: t('horde.boss.butcher'), title: t('horde.bossTitle.butcher'), icon: '🪓',
    color: 0x7a2e2a, accent: 0xff5a3c, hp: 3000, speed: 3.0, scale: 2.0, radius: 0.55, damage: 30, attackMs: 1300, windupMs: 450, range: 2.4,
    skills: [
      { kind: 'charge', cd: 7000, windup: 950, speed: 15, maxMs: 1200, dmg: 34, width: 1.6, knock: 10 },
      { kind: 'slam', cd: 9000, windup: 1000, radius: 5.5, dmg: 28, knock: 7 }
    ],
    enrage: { at: 0.4, speed: 1.25, dmg: 1.2, cd: 0.75 }
  },
  {
    id: 'plague', code: 2, name: t('horde.boss.plague'), title: t('horde.bossTitle.plague'), icon: '🦠',
    color: 0x4f7a2a, accent: 0xa6ff3c, hp: 2600, speed: 2.4, scale: 1.9, radius: 0.5, damage: 22, attackMs: 1200, windupMs: 420, range: 2.1,
    skills: [
      { kind: 'volley', cd: 5000, windup: 700, count: 3, fan: 0.22, speed: 15, dmg: 14, proj: 'acid', arc: true, pool: { kind: 'acid', r: 2.4, ms: 4500, dps: 11 } },
      { kind: 'summon', cd: 12000, windup: 1200, type: 'runner', n: 4, radius: 3 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.15, cd: 0.7 }
  },
  {
    id: 'titan', code: 3, name: t('horde.boss.titan'), title: t('horde.bossTitle.titan'), icon: '🛡️',
    color: 0x5c6670, accent: 0x9fd8ff, hp: 4200, speed: 1.8, scale: 2.5, radius: 0.6, damage: 36, attackMs: 1600, windupMs: 600, range: 2.8,
    skills: [
      { kind: 'nova', cd: 8000, windup: 900, radius: 14, speed: 9, dmg: 24, width: 1.3 },
      { kind: 'armor', cd: 14000, windup: 400, ms: 4500, reduce: 0.7 },
      { kind: 'slam', cd: 10000, windup: 1100, radius: 6, dmg: 32, knock: 8 }
    ],
    enrage: { at: 0.35, speed: 1.3, dmg: 1.2, cd: 0.75 }
  },
  {
    id: 'stalker', code: 4, name: t('horde.boss.stalker'), title: t('horde.bossTitle.stalker'), icon: '🌑',
    color: 0x2a2433, accent: 0xb36bff, hp: 2400, speed: 4.6, scale: 1.7, radius: 0.45, damage: 26, attackMs: 900, windupMs: 320, range: 2.0,
    skills: [
      { kind: 'blink', cd: 6000, windup: 1000, behind: 2.6 },
      { kind: 'charge', cd: 8000, windup: 600, speed: 19, maxMs: 650, dmg: 28, width: 1.3, knock: 7 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.65 }
  },
  {
    id: 'bombard', code: 5, name: t('horde.boss.bombard'), title: t('horde.bossTitle.bombard'), icon: '🧨',
    color: 0x8a4b1c, accent: 0xffa53c, hp: 2800, speed: 2.2, scale: 2.1, radius: 0.55, damage: 26, attackMs: 1400, windupMs: 500, range: 2.3,
    skills: [
      { kind: 'volley', cd: 4500, windup: 800, count: 2, fan: 0.35, speed: 13, dmg: 0, proj: 'barrel', arc: true, blast: { r: 3.6, dmg: 30 }, pool: { kind: 'fire', r: 2.2, ms: 3000, dps: 10 } },
      { kind: 'summon', cd: 13000, windup: 1200, type: 'bomber', n: 3, radius: 3 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    id: 'necro', code: 6, name: t('horde.boss.necro'), title: t('horde.bossTitle.necro'), icon: '💀',
    color: 0x3b4f4a, accent: 0x5cffd8, hp: 2500, speed: 2.0, scale: 1.9, radius: 0.5, damage: 22, attackMs: 1300, windupMs: 450, range: 2.1,
    skills: [
      { kind: 'summon', cd: 9000, windup: 1300, type: 'walker', n: 6, radius: 4 },
      { kind: 'heal', cd: 11000, windup: 1100, radius: 10, frac: 0.25, self: 0.08 }
    ],
    enrage: { at: 0.4, speed: 1.25, dmg: 1.15, cd: 0.7 }
  },
  {
    id: 'banshee', code: 7, name: t('horde.boss.banshee'), title: t('horde.bossTitle.banshee'), icon: '👻',
    color: 0x9fb4c8, accent: 0xdff4ff, hp: 2300, speed: 3.4, scale: 1.8, radius: 0.45, damage: 22, attackMs: 1000, windupMs: 380, range: 2.0,
    skills: [
      { kind: 'scream', cd: 9000, windup: 900, radius: 18, slow: 0.45, ms: 3000, haste: 0.35, hasteMs: 4000 },
      { kind: 'blink', cd: 7000, windup: 1000, behind: 3 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    id: 'brood', code: 8, name: t('horde.boss.brood'), title: t('horde.bossTitle.brood'), icon: '🕷️',
    color: 0x4a3a2a, accent: 0xff8a4c, hp: 2700, speed: 3.6, scale: 2.0, radius: 0.55, damage: 26, attackMs: 1100, windupMs: 400, range: 2.3,
    skills: [
      { kind: 'leap', cd: 7000, windup: 1000, flightMs: 950, radius: 4.5, dmg: 32 },
      { kind: 'volley', cd: 8000, windup: 600, count: 3, fan: 0.4, speed: 14, dmg: 6, proj: 'web', arc: true, pool: { kind: 'web', r: 3, ms: 5000, dps: 0, slow: 0.5 } },
      { kind: 'summon', cd: 12000, windup: 1000, type: 'crawler', n: 5, radius: 3 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    id: 'volt', code: 9, name: t('horde.boss.volt'), title: t('horde.bossTitle.volt'), icon: '⚡',
    color: 0x3a4a6a, accent: 0x6ff0ff, hp: 2600, speed: 2.8, scale: 1.9, radius: 0.5, damage: 24, attackMs: 1200, windupMs: 420, range: 2.1,
    skills: [
      { kind: 'chain', cd: 5000, windup: 700, range: 20, speed: 20, jumps: 3, hop: 9, dmg: 20 },
      { kind: 'nova', cd: 9000, windup: 800, radius: 13, speed: 11, dmg: 20, width: 1.2, shock: true }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    id: 'frost', code: 10, name: t('horde.boss.frost'), title: t('horde.bossTitle.frost'), icon: '❄️',
    color: 0x4a6a8a, accent: 0xbfe8ff, hp: 2600, speed: 2.6, scale: 1.95, radius: 0.5, damage: 22, attackMs: 1200, windupMs: 420, range: 2.1,
    skills: [
      { kind: 'volley', cd: 4500, windup: 650, count: 5, fan: 0.18, speed: 22, dmg: 12, proj: 'shard', slow: { mul: 0.3, ms: 1500 } },
      { kind: 'pool', cd: 10000, windup: 900, speed: 13, proj: 'ice', hazard: { kind: 'frost', r: 4, ms: 5500, dps: 6, slow: 0.4 } }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    // 요청(2026-11-20): 멀리서 좁은 자리를 계속 포격하는 보스. 제자리에서 5번 포격(예고 0.7초 → 포탄이 포물선으로 떨어짐) → 5초 걷기 → 반복
    id: 'arcanist', code: 11, name: t('horde.boss.arcanist'), title: t('horde.bossTitle.arcanist'), icon: '🔮',
    color: 0x34306a, accent: 0x8fa8ff, hp: 2400, speed: 2.6, scale: 1.9, radius: 0.5, damage: 22, attackMs: 1200, windupMs: 420, range: 2.1,
    skills: [
      { kind: 'barrage', cd: 5000, moveMs: 5000, shots: 5, windup: 700, speed: 24, range: 45, blast: { r: 2.2, dmg: 30 } }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    // 요청(2026-12-01): 공중을 날아다니며 멀리서 폭발 미사일을 쏘는 보스. 한 발 쏘고 쿨타임 동안 무작위 방향으로 날아다니다 다시 쏜다
    id: 'harpy', code: 12, name: t('horde.boss.harpy'), title: t('horde.bossTitle.harpy'), icon: '🦅', flying: true,
    color: 0x7d6a92, accent: 0xff7a2a, hp: 2300, speed: 4.2, scale: 1.7, radius: 0.45, damage: 22, attackMs: 1100, windupMs: 400, range: 2.0,
    ranged: { every: 3200, speed: 18, dmg: 0, range: 42, windupMs: 650, kind: 'missile', blast: { r: 3.2, dmg: 30 } },
    skills: [],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    // 요청(2026-12-01): 50스테이지마다 홀로 나오는 보스 중의 보스. 사람 머리 높이로 떠다니며 낫을 쓴다. 체력은 일반 보스(약 2600)의 10배(2026-12-03, 예전 25배).
    // 회전 베기(가까이) · 해골 유도탄(체력 50, 쏘면 부서짐, 3~10개) · 낫 칼날(회전하는 보라 원판, 1초 간격 1~5발) · 돌진.
    // 피해는 모두 고정값(스테이지·성남 배율 없음, 요청 2026-12-03 너프): 근접(평타·회전 베기·돌진) 100, 원거리(낫 칼날·해골) 70
    id: 'reaper', code: 13, name: t('horde.boss.reaper'), title: t('horde.bossTitle.reaper'), icon: '☠️', flying: true, cruise: 1, final: true,
    color: 0x3a2f4d, accent: 0xb04cff, hp: 26000, speed: 3.6, scale: 2.6, radius: 0.5, damage: 100, fixedDamage: true, attackMs: 1400, windupMs: 500, range: 2.4,
    skills: [
      { kind: 'reap', cd: 4500, windup: 900, spinMs: 650, radius: 5.5, dmg: 100, knock: 10, fixed: true },
      { kind: 'skulls', cd: 11000, windup: 800, min: 3, max: 10, cap: 20, fixed: true },
      { kind: 'disc', cd: 6000, windup: 700, every: 1000, max: 5, speed: 16, range: 40, dmg: 70, r: 1, fixed: true },
      { kind: 'charge', cd: 9000, windup: 800, speed: 20, maxMs: 1100, dmg: 100, width: 2.2, knock: 12, fixed: true }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    // 요청(2026-12-03): 하드 36스테이지에 고정으로 홀로 나오는 보스. 나오면 검은 안개가 내려 시야가 16 m 안으로 좁아지고, 쓰러지면 걷힌다.
    // 어둠 속에서 사람 뒤로 순간이동 · 돌진 · 러너 소환
    id: 'shade', code: 14, name: t('horde.boss.shade'), title: t('horde.bossTitle.shade'), icon: '🌘', stage: 36, difficulty: 'hard', veil: 'dark',
    color: 0x15121c, accent: 0xff2a5a, hp: 3400, speed: 3.6, scale: 2.1, radius: 0.5, damage: 30, attackMs: 1100, windupMs: 400, range: 2.3,
    skills: [
      { kind: 'blink', cd: 6500, windup: 1000, behind: 2.8 },
      { kind: 'charge', cd: 8000, windup: 700, speed: 18, maxMs: 800, dmg: 32, width: 1.5, knock: 8 },
      { kind: 'summon', cd: 12000, windup: 1100, type: 'runner', n: 4, radius: 3 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    // 요청(2026-12-03): 하드 15스테이지에 고정으로 나오는 보스(그 스테이지의 일반 보스와 함께). 좀비를 만든 핵심 연구원.
    // 공격하지 않고 맵을 돌아다닌다. 살아 있는 동안 연한 초록 독안개가 끼고 모든 사람이 중독된다(3초마다 2 피해). 쓰러지면 안개와 중독이 사라진다
    id: 'researcher', code: 15, name: t('horde.boss.researcher'), title: t('horde.bossTitle.researcher'), icon: '🧪', stage: 15, difficulty: 'hard', extra: true,
    passive: true, veil: 'poison', poison: { dmg: 2, everyMs: 3000 },
    color: 0xc9d2c0, accent: 0x7dff6a, hp: 2000, speed: 2.6, scale: 1.45, radius: 0.45, damage: 0, attackMs: 1200, windupMs: 400, range: 1.8,
    skills: [],
    enrage: { at: 0.4, speed: 1.35, dmg: 1, cd: 1 }
  },
  {
    // 요청(2026-12-03): 하드에만 나오는 회오리 보스. 둘레의 바람을 빨아들여 사람을 계속 끌어당기고(pull), 몸 둘레에 회오리 셋이 돌아 가까이 가면 지속 피해(aura),
    // 바닥을 따라 미끄러지는 회오리를 세 갈래로 날리고(맞으면 띄워 날린다), 가까이 오면 돌풍으로 내리친다
    id: 'cyclone', code: 16, name: t('horde.boss.cyclone'), title: t('horde.bossTitle.cyclone'), icon: '🌪️', difficulty: 'hard',
    pull: { r: 24, speed: 3.2 }, aura: { r: 5, dps: 10, n: 3 },
    color: 0x6f7f96, accent: 0xcfefff, hp: 2800, speed: 2.2, scale: 2.0, radius: 0.55, damage: 24, attackMs: 1200, windupMs: 420, range: 2.2,
    skills: [
      { kind: 'volley', cd: 5500, windup: 800, count: 3, fan: 0.35, speed: 9, dmg: 18, proj: 'twister', low: true, r: 1.0, lift: { push: 5, up: 8 } },
      { kind: 'slam', cd: 9000, windup: 1000, radius: 5.5, dmg: 26, knock: 9 }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  },
  {
    // 요청(2026-12-03): 하드 70스테이지(사신 이후)에 홀로 나오는 전설의 용. 땅을 걸으며 화염 숨결(새 스킬)·화염구 비·날개 돌풍(뛰어 피하는 고리)·꼬리 내려치기를 쓴다.
    // 피해는 사신처럼 모두 정해져 있다(fixed): 평타 110, 숨결 0.25초마다 18 + 화상, 화염구 폭발 70, 돌풍 60, 꼬리 90. 불길 장판도 정해진 초당 피해.
    // 요청(2026-12-03 추가): 체력이 절반(flight.at) 아래로 떨어지면 날아올라 끝까지 날아다닌다(순항 높이 cruise m 위). 처음 firstMs 뒤, 그 뒤로는 offMs(30초)마다
    // 노리는 사람 둘레(orbit m)로 다가가(approachMs까지) 화염방사기처럼 onMs 동안 불을 뿜는다(겨눈 자리가 초당 track m로 사람을 따라온다. 0.25초마다 원뿔 안 6 + 화상, 겨눈 바닥에 불길 장판).
    // 불을 뿜지 않는 동안에는 노리는 사람 둘레 roam.near~far m의 자리를 roam.every마다 새로 골라 돌아다닌다(요청 2026-12-03: 피해 절반·쿨타임 30초·쉬는 동안 돌아다님)
    // 날아다니는 동안 땅 스킬·평타는 쓰지 않는다. 처음부터 끝까지 3초마다 화염 박쥐(rules.js firebat, 쏘면 부서지는 유도 자폭)를 하나씩 불러낸다(살아 있는 박쥐는 cap마리까지).
    // 요청(2026-12-03 추가) meteor: 체력이 절반 아래면 3~5초마다 무작위 사람 하나의 머리 위(천장이 있으면 그 아래)에서 메테오를 떨어뜨린다. 그 사람이 달리는 쪽으로 fallMs만큼 앞선 자리를 겨누고
    // 바닥에 빨간 예고 원을 그린다. 닿으면 반경 r 안 100(고정), 떨어진 자리에서 무작위 방향을 기준으로 십자(4갈래)로 불덩이를 쏜다(한 발 50 고정)
    id: 'dragon', code: 17, name: t('horde.boss.dragon'), title: t('horde.bossTitle.dragon'), icon: '🐉', stage: 70, difficulty: 'hard', epic: true,
    color: 0x7a1e14, accent: 0xffa53c, hp: 22000, speed: 2.6, scale: 3.0, radius: 0.6, damage: 110, fixedDamage: true, attackMs: 1500, windupMs: 550, range: 3.0,
    flight: {
      at: 0.5, cruise: 6, orbit: 10, speed: 6, track: 7, range: 16, cone: 0.32, every: 250, dmg: 6, onMs: 3000, firstMs: 1500, offMs: 30000, approachMs: 4000,
      roam: { near: 8, far: 20, every: 4000 }, poolEvery: 600, pool: { r: 2, ms: 3000, dps: 6, fixed: true }
    },
    bats: { every: 3000, cap: 6 },
    meteor: { at: 0.5, every: [3000, 5000], fallMs: 1300, height: 16, r: 3, dmg: 100, shards: { n: 4, speed: 12, dmg: 50, range: 16 } },
    skills: [
      { kind: 'breath', cd: 7000, windup: 900, ms: 1800, range: 15, cone: 0.42, turn: 1.2, every: 250, dmg: 18, poolEvery: 450, pool: { kind: 'fire', r: 2.2, ms: 3500, dps: 15, fixed: true }, fixed: true },
      { kind: 'volley', cd: 9000, windup: 900, count: 5, fan: 0.45, speed: 15, dmg: 0, proj: 'missile', arc: true, blast: { r: 3.2, dmg: 70 }, pool: { kind: 'fire', r: 2.4, ms: 4000, dps: 12, fixed: true }, fixed: true },
      { kind: 'nova', cd: 8000, windup: 900, radius: 16, speed: 10, dmg: 60, width: 1.6, fixed: true },
      { kind: 'slam', cd: 6000, windup: 800, radius: 7, dmg: 90, knock: 12, fixed: true }
    ],
    enrage: { at: 0.4, speed: 1.2, dmg: 1.2, cd: 0.7 }
  }
];

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

export const BOSSES = deepFreeze(BOSS_TABLE.map((b) => ({ ...b, skills: b.skills.map((s) => ({ ...s, code: SKILL_KINDS[s.kind] })) })));
export const BOSS_IDS = Object.freeze(BOSSES.map((b) => b.id));
const BY_CODE = new Map(BOSSES.map((b) => [b.code, b]));
const BY_ID = new Map(BOSSES.map((b) => [b.id, b]));
export const bossByCode = (code) => BY_CODE.get(code | 0) || null;
export const bossById = (id) => BY_ID.get(String(id)) || null;

/**
 * 이번 보스 스테이지의 일반 보스 n마리(최종 보스·스테이지 고정 보스는 뽑지 않는다). 같은 판에서 바로 앞 보스 스테이지와 겹치지 않게 고르고(종류를 고루 돌게),
 * 한 스테이지 안에서도 서로 다른 보스로 고른다(종류보다 많이 필요하면 겹친다).
 * rng = 0..1 난수, recent = 최근에 나온 보스 id들(앞쪽이 최근), noFlying = 하늘을 나는 보스는 빼고 고른다(이지),
 * difficulty = 그 난이도 전용 보스(회오리 보스는 하드)도 넣어 고른다
 */
const REGULAR = BOSSES.filter((b) => !b.final && !b.stage);
export function pickBosses(n, rng, recent = [], { noFlying = false, difficulty = 'normal' } = {}) {
  const all = REGULAR.filter((b) => (!b.difficulty || b.difficulty === difficulty) && !(noFlying && b.flying));
  const out = [];
  const avoid = new Set(recent.slice(0, Math.min(recent.length, 10 - n)));
  for (let i = 0; i < n; i++) {
    let pool = all.filter((b) => !out.includes(b.id) && !avoid.has(b.id));
    if (!pool.length) pool = all.filter((b) => !out.includes(b.id));
    if (!pool.length) pool = all;
    out.push(pool[Math.floor(rng() * pool.length) % pool.length].id);
  }
  return out;
}
/** 그 난이도의 그 스테이지에 고정으로 나오는 보스(없으면 null). extra면 일반 보스와 함께, 아니면 홀로 */
export const stageBoss = (stage, difficulty) => BOSSES.find((b) => b.stage === stage && b.difficulty === difficulty) || null;
