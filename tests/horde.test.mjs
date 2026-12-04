/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 시험. 카드 180장 넘게·전송 번호 고정·제안·다시 뽑기·능력치 상한, 보스 10종과 스테이지별 보스 수, 탄약 3배와 무기 배율,
 *          방장 시뮬레이션(40초 스테이지·남은 시간 경험치·팀 레벨과 증강 고르기(혼자는 멈추고 멀티는 고르는 사람만 무적)·처치·전멸·스냅샷 왕복·방장 이전),
 *          좀비 문·바닥 보급품(구급 상자·탄창·보물 상자), 무기 교체의 탄 기억, 좀비 전용 맵(검사기·모드별 맵 목록·시뮬레이션), 카드 고르기 입력 잠금,
 *          고르는 사람은 좀비가 노리지 않음·수류탄 증강 +2·맞은 뒤 무적·밀려남·멀티 동료 살리기·검기·새 카드를 three.js 없이 확인한다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCollision, isZombieMap, hordeWire, hordeTrain } from '../js/maps/collision.js';
import { buildNavGrid } from '../js/game/navgrid.js';
import { getGroundY, createWorld, makeBox, moveCharacter } from '../js/engine/physics.js';
import { CARDS, CARD_COUNT, TIERS, computePerks, perkMaxHp, perkSummary, makeOffer, encodeCards, decodeCards, cardById, cardAvailable } from '../js/game/horde/cards.js';
import { BOSSES, pickBosses, SKILL_KINDS, PROJECTILE_KINDS, HAZARD_KINDS } from '../js/game/horde/bosses.js';
import {
  HORDE, bossCount, zombieCount, hpMul, dmgMul, hordeAmmo, makeRng, zombieMix, LOOT_TYPES, rollDrop, rollChest, CHEST_ODDS, isChest, lootByCode, xpNeed, timeBonusXp, zombieXp, ZOMBIE_IDS, ZOMBIE_TYPES,
  birdsPerStage, birdTimes
} from '../js/game/horde/rules.js';
import { createHorde, applyHordeSnapshot, restoreHorde, hordeSummary, zombieIdOf, zombieHitDamage, nadeDamage } from '../js/game/horde/director.js';
import { createHordeClient, modsFromPerks } from '../js/game/horde/client.js';
import { randomHordeLoadout } from '../js/game/horde/random-loadout.js';
import { hordeSpawnPrimary } from '../js/game/horde/solo.js';
import { zombieReward } from '../js/account/economy.js';
import { WEAPONS } from '../js/weapons/defs.js';
import { createArsenal } from '../js/weapons/logic.js';
import { createPickGate, CARD_ARM_MS, CARD_REARM_MS, REROLL_HOLD_MS } from '../js/ui/cards.js';

/** 시험장: 가운데 벽 하나와 상자 몇 개(맵 파일에 기대지 않는다) */
const ARENA = Object.freeze({
  id: 'horde-arena',
  size: { x: 70, z: 50 },
  theme: { ground: 'concrete', fog: [60, 240] },
  spawns: {
    owner: [{ x: -28, z: -4 }, { x: -28, z: 0 }, { x: -28, z: 4 }, { x: -28, z: 8 }],
    charterer: [{ x: 28, z: -10 }, { x: 28, z: 0 }, { x: 28, z: 10 }, { x: 10, z: 20 }]
  },
  solids: [
    { type: 'box', x: 0, y: 0, z: -8, w: 1, h: 3, d: 20, mat: 'concrete' },
    { type: 'box', x: -12, y: 0, z: 12, w: 3, h: 1, d: 3, mat: 'concrete' },
    { type: 'box', x: 12, y: 0, z: -14, w: 3, h: 2.4, d: 3, mat: 'concrete' }
  ]
});
const ZOMBIE_MAP_IDS = ['restarea', 'subway'];
const col = buildCollision(ARENA);
const nav = buildNavGrid(ARENA);
/** 시뮬레이션 한 간격(30 Hz) */
const STEP = 1000 / HORDE.simHz;

function makeDirector({ rules = {}, ...extra } = {}) {
  const me = { pos: [-28, 0, 0] };
  const d = createHorde({
    players: [{ id: 'p1', name: '하늘' }], world: col.world, nav, spawns: col.spawns, seed: 11,
    getPositions: () => ({ p1: me.pos }), rules: { prepMs: 300, cardMs: 2000, ...rules }, ...extra
  });
  return { d, me };
}
/** 가장 가까운 살아 있는 좀비를 몸통 사격으로 쓰러뜨린다 */
function killAll(d, attackerId = 'p1') {
  const ev = [];
  let shot = 0;
  for (const Z of d.internals.zombies.values()) {
    let guard = 0;
    while (Z.state !== 'dead' && guard++ < 400) ev.push(...d.claimHit({ attackerId, victimId: 'z' + Z.id, weaponId: 'sr_heavy', part: 'body', dist: 10, kind: 'shot', count: 1, shotId: ++shot }));
  }
  return ev;
}
function runUntil(d, pred, maxMs = 120000, onTick) {
  let t = 0;
  const all = [];
  while (t < maxMs) {
    const ev = d.tick(100);
    all.push(...ev);
    t += 100;
    if (onTick) all.push(...(onTick() || []));
    if (pred(all)) return all;
  }
  return all;
}
/** n 간격만큼 돈다 → 이벤트 */
function step(d, n = 1) {
  const ev = [];
  for (let i = 0; i < n; i++) ev.push(...d.tick(STEP));
  return ev;
}
const alive = (d) => [...d.internals.zombies.values()].filter((Z) => Z.state !== 'dead');
const boltsOf = (d) => d.internals.projectiles.filter((x) => x.kind === PROJECTILE_KINDS.bolt);

/**
 * 벽 없는 시험장(world·nav 없음): 좀비는 곧장 걷고, 좀비가 나오는 자리는 400 m 밖이라 일부러 옮기지 않으면 사람에게 닿지 않는다.
 * 사람 i는 (4i, 0, 0)에 선다. 스테이지·증강 시간은 길게 둔다(시험이 직접 넘긴다)
 */
const FAR_SPAWNS = Object.freeze({
  owner: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 8, z: 0 }, { x: 12, z: 0 }],
  charterer: [{ x: 400, z: 0 }, { x: 400, z: 40 }, { x: -400, z: 0 }]
});
const FLAT_RULES = Object.freeze({ prepMs: 100, stageMs: 600000, cardMs: 600000 });
function makeFlat({ ids = ['p1'], rules = {}, nav: navOverride = null, ...extra } = {}) {
  const pos = {};
  ids.forEach((id, i) => { pos[id] = [i * 4, 0, 0]; });
  const d = createHorde({
    players: ids.map((id) => ({ id, name: id.toUpperCase() })), world: null, nav: navOverride, spawns: FAR_SPAWNS, seed: 7,
    getPositions: () => pos, rules: { ...FLAT_RULES, ...rules }, ...extra
  });
  d.start();
  runUntil(d, () => d.phase === 'wave', 2000);
  return { d, pos, P: (id) => d.internals.players.get(id) };
}
/** at(발 자리) 가슴 높이에 침 한 발. vel을 주면 그쪽으로 날아와 다음 간격에 맞는다 */
let spitSeq = 90000;
function spitAt(d, at, dmg, vel = [0, 0, 0]) {
  const S = d.internals.S;
  d.internals.projectiles.push({
    id: ++spitSeq, kind: 1, pos: [at[0] - vel[0] / HORDE.simHz, at[1] + 1, at[2] - vel[2] / HORDE.simHz], vel: vel.slice(), arc: false,
    dmg, blast: null, pool: null, slow: null, born: S.clock, life: 4000
  });
}
/** 좀비 Z를 at에 세우고 다음 간격에 바로 때리게 한다(휘두르기가 막 끝난 상태) */
function swing(d, Z, at) {
  Z.body.pos[0] = at[0]; Z.body.pos[1] = at[1]; Z.body.pos[2] = at[2];
  Z.state = 'wind'; Z.until = d.internals.S.clock; Z.windRanged = false; Z.skill = null;
}
/** 보스 하나를 바로 세운다(일어나는 동작 없이). skill만 곧 쓰게 하고 다른 스킬과 근접 공격은 막는다 */
function bossAt(d, bossId, at, skill) {
  const S = d.internals.S;
  const before = new Set(d.internals.zombies.keys());
  S.queue.unshift({ boss: bossId });
  S.spawnAt = 0;
  step(d);
  const Z = [...d.internals.zombies.values()].find((z) => z.boss && !before.has(z.id));
  Z.state = 'move';
  Z.body.pos[0] = at[0]; Z.body.pos[1] = at[1]; Z.body.pos[2] = at[2];
  Z.skillReady = Z.boss.skills.map((s) => (s.kind === skill ? 0 : Infinity));
  Z.attackReady = Infinity;
  return Z;
}
/** id를 지금 자리에서 쓰러뜨린다(체력 1에 침 한 발) → 이벤트 */
function knockDown(d, pos, id) {
  d.internals.players.get(id).hp = 1;
  spitAt(d, pos[id], 50);
  return step(d);
}
/** 살리기를 누르고 있다: 화면처럼 0.3초마다 신호를 보내며 ms만큼 돈다 → 이벤트 */
function holdRevive(d, helper, target, ms, onStep) {
  const ev = [];
  const n = Math.round(ms / STEP);
  for (let i = 1; i <= n; i++) {
    ev.push(...step(d));
    if (i % 9 === 0) ev.push(...d.reviveAction(helper, target, true));
    if (onStep) onStep(i * STEP);
  }
  return ev;
}
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

describe('카드', () => {
  test('100장 이상이고 id·번호가 겹치지 않으며 네 등급이 모두 있다', () => {
    assert.ok(CARD_COUNT >= 100, `카드 ${CARD_COUNT}장`);
    assert.equal(new Set(CARDS.map((c) => c.id)).size, CARD_COUNT);
    assert.deepEqual(CARDS.map((c) => c.idx), CARDS.map((_, i) => i));
    for (const t of Object.keys(TIERS)) assert.ok(CARDS.some((c) => c.tier === t), t);
    for (const c of CARDS) { assert.ok(c.name && c.desc && c.icon, c.id); assert.ok(TIERS[c.tier], c.id); }
  });

  test('요청에 있던 카드: 최대 탄창·연사·재장전 탄창(기본만큼 늘리고 가득)·이동·최대 속도·체력', () => {
    assert.ok(cardById('mag1').fx.mag > 0);
    assert.ok(cardById('trigger1').fx.fireRate > 0);
    const ammo = cardById('ammo2');
    assert.equal(ammo.fx.reserve, 1);
    assert.equal(ammo.instant.refill, true);
    assert.match(ammo.desc, /기본 재장전 탄창만큼/);
    assert.ok(cardById('sprint1').fx.move > 0);
    assert.ok(cardById('limit1').fx.maxSpeed > 0);
    // 가속 한계: 걷는 속도와 버니합 상한이 같은 비율로 함께 오른다
    for (const id of ['limit1', 'limit4']) assert.equal(cardById(id).fx.move, cardById(id).fx.maxSpeed, id);
    assert.ok(cardById('hp1').fx.maxHp > 0);
  });

  test('능력치 계산: 상한 없이 더하고, 한 장 카드만 고를 수 있는 횟수로 빠진다', () => {
    const many = Array(60).fill('trigger4');
    const k = computePerks(many);
    assert.ok(Math.abs(k.fireRate - 0.22 * 60) < 1e-9, '60장이면 60장만큼');
    assert.ok(cardAvailable(cardById('trigger4'), many), '상한이 없어 계속 나온다');
    assert.equal(perkMaxHp(computePerks(['hp1', 'hp2'])), 140);
    assert.equal(perkMaxHp(computePerks(['glass'])), 80);
    assert.ok(cardAvailable(cardById('glass'), []));
    assert.ok(!cardAvailable(cardById('glass'), ['glass']), '한 장뿐인 카드');
  });

  test('제안: 3장(넓은 선택이면 4장), 서로 다르고 같은 묶음이 겹치지 않으며 재현된다', () => {
    const a = makeOffer({ seed: 5, playerId: 'p1', stage: 3, roll: 0, taken: [] });
    assert.equal(a.length, 3);
    assert.equal(new Set(a).size, 3);
    assert.equal(new Set(a.map((id) => cardById(id).family)).size, 3);
    assert.deepEqual(makeOffer({ seed: 5, playerId: 'p1', stage: 3, roll: 0, taken: [] }), a);
    const four = makeOffer({ seed: 5, playerId: 'p1', stage: 3, roll: 0, taken: ['wide'], count: 4 });
    assert.equal(four.length, 4);
    const re = makeOffer({ seed: 5, playerId: 'p1', stage: 3, roll: 1, taken: [], exclude: a });
    assert.ok(re.every((id) => !a.includes(id)), '다시 뽑으면 앞 제안의 카드는 빠진다');
  });

  test('보물 상자 제안(minTier)은 모든 장이 그 등급 이상: 파랑 희귀 이상 · 보라 영웅 이상(4스테이지 전에는 영웅만) · 황금 전설', () => {
    for (let s = 0; s < 40; s++) {
      const o = makeOffer({ seed: s, playerId: 'x', stage: 5, roll: 0, taken: [], count: 4, minTier: 'epic' });
      assert.equal(o.length, 4);
      assert.ok(o.every((id) => ['epic', 'legend'].includes(cardById(id).tier)), o.join());
      const early = makeOffer({ seed: s, playerId: 'x', stage: 2, roll: 0, taken: [], minTier: 'epic' });
      assert.ok(early.every((id) => cardById(id).tier === 'epic'), `4스테이지 전 보물 상자 ${early.join()}`);
      const plain = makeOffer({ seed: s, playerId: 'x', stage: 2, roll: 0, taken: [] });
      assert.ok(plain.every((id) => cardById(id).tier !== 'legend'));
      const blue = makeOffer({ seed: s, playerId: 'x', stage: 5, roll: 0, taken: [], count: 4, minTier: 'rare' });
      assert.ok(blue.length === 4 && blue.every((id) => cardById(id).tier !== 'common'), `파란 상자 ${blue.join()}`);
      const gold = makeOffer({ seed: s, playerId: 'x', stage: 10, roll: 0, taken: [], minTier: 'legend' });
      assert.ok(gold.length === 3 && gold.every((id) => cardById(id).tier === 'legend'), `황금 상자 ${gold.join()}`);
    }
  });

  test('보물 상자 제안(처음·다시 뽑기)은 그 등급 이상이 모자라면 한 등급씩 낮춰 채우고 일반은 절대 내지 않는다', () => {
    const ids = (tiers) => CARDS.filter((c) => tiers.includes(c.tier)).map((c) => c.id);
    for (let s = 0; s < 20; s++) {
      const rare = makeOffer({ seed: s, playerId: 'x', stage: 5, roll: 1, taken: [], exclude: ids(['epic', 'legend']), minTier: 'epic' });
      assert.equal(rare.length, 3);
      assert.ok(rare.every((id) => cardById(id).tier === 'rare'), rare.join());
      const none = makeOffer({ seed: s, playerId: 'x', stage: 5, roll: 2, taken: [], exclude: ids(['rare', 'epic', 'legend']), minTier: 'epic' });
      assert.deepEqual(none, [], '일반만 남으면 내지 않는다');
      const goldShort = makeOffer({ seed: s, playerId: 'x', stage: 10, roll: 1, taken: [], exclude: ids(['legend']), minTier: 'legend' });
      assert.ok(goldShort.length === 3 && goldShort.every((id) => cardById(id).tier === 'epic'), `전설이 없으면 영웅 ${goldShort.join()}`);
    }
  });

  test('보스의 보물 상자 확률: 파랑 70% · 보라 27% · 황금 3%', () => {
    assert.deepEqual(CHEST_ODDS.map(([k, p]) => [k, LOOT_TYPES[k].grade, p]), [['chestRare', 'rare', 70], ['chest', 'epic', 27], ['chestLegend', 'legend', 3]]);
    assert.equal(rollChest(() => 0), 'chestRare');
    assert.equal(rollChest(() => 0.699), 'chestRare');
    assert.equal(rollChest(() => 0.7), 'chest');
    assert.equal(rollChest(() => 0.969), 'chest');
    assert.equal(rollChest(() => 0.97), 'chestLegend');
    assert.equal(rollChest(() => 0.9999), 'chestLegend');
  });

  test('응급 처치: 고르면 체력을 가득 채우고 보호막 200을 더하며, 다음 스테이지 시작에도 남는다', () => {
    const { d, P } = makeFlat();
    const p = P('p1');
    p.hp = 10; p.shield = 30;
    p.offer = { cards: ['medkit', 'hp1', 'regen1'], roll: 0, round: 1, rerolls: 0, count: 3, chest: false }; p.picks = 1;
    d.cardAction('p1', 'pick', 'medkit');
    assert.equal(p.hp, p.maxHp);
    assert.equal(p.shield, 230);
    killAll(d);
    runUntil(d, () => d.internals.S.stage === 2, 60000);
    assert.equal(p.shield, 230, '스테이지 시작의 보호막 채우기(카드 보호막 0)가 줄이지 않는다');
  });

  test('구급 키트 증강이 있을 때 구급 상자만 초과 회복의 절반을 보호막으로 바꾼다', () => {
    const { d, P } = makeFlat();
    const { S, loot, hazards } = d.internals;
    const p = P('p1');
    p.cards = ['medic1', 'kit1'];
    p.perks = { ...computePerks(p.cards), regen: 10 };
    p.hp = p.maxHp - 4;
    step(d, Math.ceil(1000 / STEP));
    assert.equal(p.hp, p.maxHp);
    assert.equal(p.shield, 0, '예전 증강이 있어도 초과 재생은 보호막으로 바뀌지 않는다');
    const pick = () => {
      const id = S.nextLoot++;
      loot.set(id, { id, kind: 'med', x: 0, y: 0, z: 0, until: S.clock + 30000 });
      return d.claimLoot('p1', id)[0];
    };
    p.cards = ['medic1'];
    p.perks = computePerks(p.cards);
    p.hp = p.maxHp - 4;
    const plain = pick();
    assert.equal(plain.heal, 4);
    assert.equal(plain.shield, undefined, '구급 키트 증강이 없으면 초과 회복은 보호막으로 바뀌지 않는다');
    assert.equal(p.shield, 0);
    p.cards = ['medic1', 'kit1'];
    p.perks = computePerks(p.cards);
    p.hp = p.maxHp - 4;
    const ev = pick();
    assert.equal(ev.heal, 4);
    assert.equal(ev.shield, 5.5, '구급 키트 포함 회복량 15 중 초과분 11의 절반');
    assert.equal(p.hp, p.maxHp);
    assert.equal(p.shield, 5.5);
    hazards.push({ x: 0, y: 0, z: 0, r: 2, until: S.clock + 5000 });
    assert.equal(pick().shield, 3.75, '체력이 가득하고 장판 안이면 감소한 회복량 7.5의 절반');
    assert.equal(p.shield, 9.25);
    p.noHealUntil = S.clock + 1000;
    assert.equal(pick().shield, undefined, '회복 금지 상태에서는 보호막도 얻지 못한다');
    assert.equal(p.shield, 9.25);
    assert.ok(['medic1', 'medic2', 'medic3', 'medic4'].every((id) => cardById(id).retired));
  });

  test('탄약 폭주: 탄창 보급품을 주울 때마다 10초씩 더해지고 스냅샷에 남은 시간이 실리며, 화면 배율은 연사 2배·탄 소모 없음', () => {
    const { d, P } = makeFlat();
    const p = P('p1');
    p.cards = ['supply1'];
    p.perks = computePerks(p.cards);
    const S = d.internals.S;
    const drop = (id) => d.internals.loot.set(id, { id, kind: 'mag', x: 0, y: 0, z: 0, until: Infinity });
    drop(9001);
    assert.equal(d.claimLoot('p1', 9001)[0].rushMs, 10000);
    step(d, Math.ceil(4000 / STEP));
    drop(9002);
    const left = d.claimLoot('p1', 9002)[0].rushMs;
    assert.ok(Math.abs(left - 16000) <= STEP + 1, `남은 6초 + 10초 = ${left}`);
    const me = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot()))).players.find((x) => x.id === 'p1');
    assert.ok(Math.abs(me.rushMs - (p.rushUntil - S.clock)) <= 1);
    const k = computePerks([]);
    const m = modsFromPerks(k, 0, true), m0 = modsFromPerks(k);
    assert.equal(m.fire, m0.fire * 2);
    assert.equal(m.thrift, 1);
    assert.ok(['supply2', 'supply3', 'supply4'].every((id) => cardById(id).retired));
    // 연사 배율에는 위 한도가 없다(예전에는 20배에서 잘렸다)
    const a = createArsenal({ primary: 'ar_std' });
    assert.equal(a.setMods({ fire: 50, sideFire: 30 }).fire, 50);
    assert.equal(a.getMods().sideFire, 30);
  });

  test('짧은 글자로 싣고 다시 푼다', () => {
    const ids = ['mag1', 'second', 'ammo2', 'mag1'];
    assert.deepEqual(decodeCards(encodeCards(ids)), ids);
    assert.deepEqual(decodeCards('zz!!'), []);
  });
});

describe('새 카드: 이미 있는 카드의 전송 번호는 그대로', () => {
  // 새 카드를 더하기 전의 순서(묶음은 I~IV 네 장씩, 그 뒤 특수 카드). 번호는 방 안의 모두가 카드를 주고받는 값이라 바뀌면 안 된다
  const OLD_FAMILIES = ('hp regen leech armor ration power head boss blade demo trigger hands mag ammo steady grip swap sprint limit leap ' +
    'pouch medic kit supply belt blast pierce scav weak wound frost thorn dodge exec last rest shield forge frenzy').split(' ');
  const OLD_SPECIALS = ('second glass wall chain luck wide medkit syringe drop hunter thrift perfect giant thirst runngun drum samurai iron ' +
    'tactical react dread coin adrenaline bunker fireNade iceNade decoyNade multiNade rearm sideGl sideRl').split(' ');
  const OLD = [...OLD_FAMILIES.flatMap((f) => [1, 2, 3, 4].map((n) => `${f}${n}`)), ...OLD_SPECIALS];
  const ADDED = ['reflex1', 'reflex2', 'reflex3', 'reflex4', 'wave1', 'wave2', 'wave3', 'wave4', 'anchor', 'c4', 'shieldKnife', 'airStrike', 'sideGravity', 'flameGun', 'railGun', 'aiGlasses', 'sideMaster', 'zeus', 'yasuoSword', 'strongArm', 'shieldBash', 'hazBoots', 'antiAir', 'infMagnum', 'allRandom'];

  test('기존 카드 번호는 유지하고 신규 전설 증강은 맨 뒤에 붙는다', () => {
    assert.equal(OLD.length, 187);
    OLD.forEach((id, i) => assert.equal(cardById(id) && cardById(id).idx, i, id));
    assert.deepEqual(CARDS.slice(OLD.length).map((c) => c.id), ADDED);
    assert.equal(CARD_COUNT, OLD.length + ADDED.length);
    assert.equal(encodeCards(['hp1', 'sideRl']), '00' + (186).toString(36), '예전 카드의 짧은 글자도 그대로');
    assert.deepEqual(decodeCards(encodeCards([...ADDED, 'mag1'])), [...ADDED, 'mag1']);
    assert.ok(CARD_COUNT <= 36 * 36, '36진수 두 자리 안');
  });

  test('올랜덤: 네 슬롯을 매 스테이지 바꾸고, 특수 무기는 가끔만 얻는다', () => {
    const c = cardById('allRandom');
    assert.deepEqual([c.tier, c.max, c.minStage], ['legend', 1, 4]);
    for (let i = 1; i <= 4; i++) assert.ok(cardById(`swap${i}`).retired);
    const rolls = Array.from({ length: 500 }, (_, i) => randomHordeLoadout(81, 'p1', i + 1));
    assert.deepEqual(randomHordeLoadout(81, 'p1', 50), rolls[49]);
    assert.deepEqual(rolls[1].map((id, i) => id !== rolls[0][i]), [true, true, true, true]);
    for (const ids of rolls) assert.deepEqual(ids.map((id) => WEAPONS[id].slot), [1, 2, 3, 4]);
    for (const [slot, id] of [[0, 'sg_random'], [3, 'gr_bowling']]) {
      const hits = rolls.filter((r) => r[slot] === id).length;
      assert.ok(hits > 0 && hits < 25, `${id}: ${hits}/500`);
    }
    const thrown = new Set(rolls.map((r) => r[3]));
    for (const id of ['gr_flash', 'gr_smoke', 'gr_molotov']) assert.ok(thrown.has(id), id);
    assert.deepEqual([WEAPONS.sg_random.fire, WEAPONS.sg_random.mag], ['auto', 30]);
  });

  test('좀비 투척: 섬광과 연막은 피해 없이, 화염병은 불길로, 볼링공은 100 피해와 넉백', () => {
    const { d, P } = makeFlat({ startStage: 12 });
    const { S, spawn, fields } = d.internals;
    const z = spawn({ type: 'walker' }, [0, 0, 3]);
    z.state = 'wind';
    const hp = z.hp, at = [0, 0.25, 2.8];
    const impact = (kind) => d.claimExplosion({ attackerId: 'p1', center: at, kind, victims: [{ id: 'z' + z.id, dmg: 100 }] });
    impact('smoke');
    assert.equal(z.hp, hp);
    assert.equal(z.state, 'wind');
    impact('flash');
    assert.equal(z.hp, hp);
    assert.equal(z.state, 'move');
    assert.ok(near(z.stunUntil - S.clock, 2000, 1e-6));
    impact('molotov');
    assert.equal(z.hp, hp);
    assert.ok(fields.some((f) => f.dps > 0 && f.owner === 'p1'));
    impact('bowling');
    assert.equal(z.hp, hp, '올랜덤을 얻기 전에는 볼링공 판정을 받지 않는다');
    P('p1').cards.push('allRandom');
    impact('bowling');
    assert.equal(z.hp, hp - 100);
    assert.ok(z.body.vel[2] > 15 && z.body.vel[1] > 5, String(z.body.vel));
  });

  test('방호 장화: 하드에서만 제안에 나오고(영웅, 한 장), 장판 피해를 절반으로 줄인다(하드 장판 디버프도)', () => {
    const c = cardById('hazBoots');
    assert.deepEqual([c.tier, c.max, c.difficulty, c.fx.fieldGuard], ['epic', 1, 'hard', 0.5]);
    const seen = (difficulty) => {
      for (let r = 0; r < 400; r++) if (makeOffer({ seed: 3, playerId: 'p1', stage: 10, round: r, difficulty }).includes('hazBoots')) return true;
      return false;
    };
    assert.ok(seen('hard'), '하드에서는 나온다');
    assert.ok(!seen('normal') && !seen('easy'), '노말·이지에는 나오지 않는다');
    assert.ok(!makeOffer({ seed: 3, stage: 10, taken: ['hazBoots'], count: 6, difficulty: 'hard' }).includes('hazBoots'), '한 장만');
    // 하드 장판 디버프(초당 10): 장화가 있으면 같은 시간 동안 절반만 닳는다
    const lost = (cards) => {
      const { d, pos, P } = makeFlat({ rules: { difficulty: 'hard' } });
      const S = d.internals.S, p = P('p1');
      S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity;
      p.cards = cards.slice(); p.perks = computePerks(p.cards); p.maxHp = p.hp = 1000;
      d.internals.hazards.push({ kind: 1, kindName: 'acid', x: 0, y: 0, z: 0, r: 2, until: S.clock + 600, dps: 10, slow: 0, tick: 0 });
      step(d, Math.ceil(700 / STEP));
      pos.p1 = [10, 0, 0];
      step(d, Math.ceil(5000 / STEP));
      return 1000 - p.hp;
    };
    const a = lost([]), b = lost(['hazBoots']);
    assert.ok(a > 30 && near(b, a / 2, 1e-6), `장화 없음 ${a}, 장화 ${b}`);
  });

  test('대공 사격: 모든 난이도에서 나오고(희귀, 한 장), 하늘을 나는 적에게 주는 총·수류탄 피해만 +50%', () => {
    const c = cardById('antiAir');
    assert.deepEqual([c.tier, c.max, c.difficulty, c.fx.antiAir], ['rare', 1, undefined, 0.5]);
    const seen = (difficulty) => { for (let r = 0; r < 400; r++) if (makeOffer({ seed: 5, playerId: 'p1', stage: 10, round: r, difficulty }).includes('antiAir')) return true; return false; };
    assert.ok(seen('easy') && seen('normal') && seen('hard'), '이지·노말·하드 모두');
    // 방장 판정: 같은 총 한 발이 나는 좀비에게는 1.5배, 걷는 좀비에게는 그대로(카드가 없으면 둘이 같다)
    const shotOn = (cards) => {
      const { d, P } = makeFlat({ startStage: 25 });
      const S = d.internals.S;
      S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity;
      const p = P('p1');
      p.cards = cards.slice(); p.perks = computePerks(p.cards);
      const fly = d.internals.spawn({ type: 'flyer' }, [0, 0, 8]), walk = d.internals.spawn({ type: 'walker' }, [0, 0, -8]);
      fly.plate = walk.plate = 0;   // 이 시험은 갑옷이 아닌 대공 사격 배율을 검사한다
      fly.state = walk.state = 'move';
      const hit = (Z) => { const hp = Z.hp; d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 8, kind: 'shot', count: 1, shotId: 1 + Z.id }); return hp - Z.hp; };
      return [hit(fly), hit(walk)];
    };
    const [f0, w0] = shotOn([]), [f1, w1] = shotOn(['antiAir']);
    assert.equal(f0, w0, '카드가 없으면 나는 좀비와 걷는 좀비의 피해가 같다');
    assert.equal(w1, w0, '걷는 좀비 피해는 그대로');
    assert.ok(Math.abs(f1 - Math.round(f0 * 1.5)) <= 1, `나는 좀비 ${f0} → ${f1}`);
    // 화면의 피해 숫자도 같은 공식(damage.js): 수류탄 피해도 1.5배
    const k = computePerks(['antiAir']);
    assert.equal(nadeDamage(50, k, false, null, true), nadeDamage(50, k, false, null, false) * 1.5);
    const shot = { weaponId: 'ar_std', part: 'body', dist: 5 };
    assert.equal(zombieHitDamage(shot, k, { air: true }).dmg, zombieHitDamage(shot, k, {}).dmg * 1.5);
  });

  test('반사 신경·검기·부동자세·C4: 등급·능력치·상한·요약', () => {
    const tiers = (ids) => ids.map((id) => cardById(id).tier);
    assert.deepEqual(tiers(ADDED.slice(0, 4)), ['common', 'rare', 'epic', 'legend']);
    assert.deepEqual(tiers(ADDED.slice(4, 8)), ['common', 'rare', 'epic', 'legend']);
    assert.deepEqual(ADDED.slice(4, 7).map((id) => !!cardById(id).retired), [true, true, true], '검기는 전설 한 장만 제안에 나온다');
    assert.equal(cardById('wave4').max, 1);
    assert.deepEqual(ADDED.slice(0, 4).map((id) => cardById(id).fx.iframe), [0.2, 0.3, 0.4, 0.5]);
    assert.deepEqual(ADDED.slice(4, 8).map((id) => cardById(id).fx.wave), [10, 10, 10, 10]);
    assert.match(cardById('reflex1').desc, /맞은 뒤 무적 시간 \+0\.2초/);
    assert.match(cardById('wave4').desc, /우클릭 찌르기를 할 때 검기가 10 m/);
    const anchor = cardById('anchor'), c4 = cardById('c4');
    assert.deepEqual([anchor.tier, anchor.max, anchor.fx.knockResist, anchor.icon], ['epic', 1, 0.9, '⚓']);
    assert.deepEqual([c4.tier, c4.max, c4.fx.stickyNade, c4.nade, c4.icon], ['epic', 1, 1, true, '🧲']);
    assert.ok(!cardAvailable(anchor, ['anchor']) && !cardAvailable(c4, ['c4']), '한 장뿐');
    const base = computePerks([]);
    for (const k of ['iframe', 'knockResist', 'stickyNade', 'wave']) assert.equal(base[k], 0, k);
    const k = computePerks(['reflex4', 'reflex4', 'wave4']);
    assert.ok(Math.abs(k.iframe - 1) < 1e-9, '반사 신경은 상한 없이 겹친다');
    assert.equal(k.wave, 10, '검기 10 m');
    assert.ok(!cardAvailable(cardById('wave4'), ['wave4']), '검기는 한 번만');
    const rows = perkSummary(computePerks(['reflex1', 'anchor', 'c4', 'wave4']));
    const row = (label) => (rows.find((r) => r.label === label) || {}).value;
    assert.deepEqual([row('맞은 뒤 무적'), row('밀려남'), row('C4'), row('검기')], ['+0.2초', '−90%', '붙음', '10 m']);
    assert.equal(perkSummary(base).length, 0, '증강이 없으면 요약도 없다');
  });

  test('새 카드도 제안에 나온다', () => {
    const seen = new Set();
    for (let s = 0; s < 2000; s++) for (const id of makeOffer({ seed: s, playerId: 'p', stage: 6, taken: [] })) seen.add(cardById(id).family);
    for (const f of ['reflex', 'wave', 'anchor', 'c4', 'zeus']) assert.ok(seen.has(f), f);
  });

  test('보조무기 마스터: 주무기 사격은 방장이 거절하고, 보조무기는 피해 6배 · 연사 2배 · 탄창 2배', () => {
    const k = computePerks(['sideMaster']);
    const plain = computePerks([]);
    const hit = (perks, weaponId) => zombieHitDamage({ weaponId, part: 'body', dist: 5, kind: 'shot', count: 1 }, perks, { boss: false, hpFrac: 1 }, {}).dmg;
    assert.ok(Math.abs(hit(k, 'pt_std') - hit(plain, 'pt_std') * 6) < 1e-9, '보조무기 피해 +500%');
    assert.equal(hit(k, 'ar_std'), hit(plain, 'ar_std'), '주무기 공식은 그대로(사격 자체를 방장이 거절)');
    assert.ok(Math.abs(nadeDamage(50, k, false, 'rocket') - nadeDamage(50, plain, false, 'rocket') * 6) < 1e-9, '보조 발사기 폭발도 +500%');
    assert.equal(nadeDamage(50, k, false, null), nadeDamage(50, plain, false, null), '손 수류탄은 그대로');
    const m = modsFromPerks(k);
    assert.deepEqual([m.sideFire, m.sideMag], [2, 2]);
    const a = createArsenal({ primary: 'ar_std', secondary: 'pt_std', melee: 'ml_knife' });
    a.setMods(m);
    a.resetRound({});
    assert.equal(a.getAmmo('pt_std').magSize, WEAPONS.pt_std.mag * 2, '보조무기 탄창 2배');
    assert.equal(a.getAmmo('ar_std').magSize, WEAPONS.ar_std.mag, '주무기 탄창은 그대로');
    const { d } = makeFlat();
    const S = d.internals.S;
    S.queue.length = 0;
    S.queue.push({ type: 'brute' });
    S.spawnAt = 0;
    step(d);
    const Z = alive(d)[0];
    d.internals.players.get('p1').cards.push('sideMaster');
    d.internals.players.get('p1').perks = k;
    const shot = (weaponId, shotId) => d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId, part: 'body', dist: 5, kind: 'shot', count: 1, shotId });
    assert.equal((shot('ar_std', 1).find((e) => e.type === 'reject') || {}).reason, 'bad_weapon', '주무기 사격은 거절');
    const before = Z.hp;
    assert.ok(!shot('pt_std', 2).some((e) => e.type === 'reject'), '보조무기 사격은 받는다');
    assert.ok(before - Z.hp > 0);
  });
});

describe('수류탄 증강 · 수류탄 주머니 · C4', () => {
  test('수류탄 증강은 수류탄 수를 늘리지 않고, 수류탄 주머니(한 장 +5, 가득 채움, 몇 번이든 다시 나온다)로만 는다', () => {
    const nade = CARDS.filter((c) => c.nade);
    assert.ok(nade.length >= 14, `수류탄 증강 ${nade.length}장`);
    for (const c of nade) {
      assert.ok(!c.fx.nades, c.id);
      assert.ok(!(c.instant && c.instant.nades), c.id);
    }
    for (const id of ['fireNade', 'iceNade', 'decoyNade', 'multiNade', 'react', 'demo1', 'blast4', 'c4']) assert.ok(cardById(id).nade, id);
    assert.deepEqual(CARDS.filter((c) => c.fx.nades > 0 && !c.retired).map((c) => c.id), ['pouch1'], '수류탄 수를 늘리는 증강은 주머니 하나');
    const pouch = cardById('pouch1');
    assert.equal(pouch.fx.nades, 5);
    assert.ok(pouch.instant.nades);
    assert.ok(['pouch2', 'pouch3', 'pouch4'].every((id) => cardById(id).retired), '예전 II~IV는 제안에 나오지 않는다');
    assert.equal(computePerks(Array(10).fill('pouch1')).nades, 50, '최대 수류탄은 상한이 없다');
    assert.ok(cardAvailable(pouch, Array(10).fill('pouch1')), '여러 장 골라도 주머니는 계속 나온다');
    const offers = Array.from({ length: 300 }, (_, i) => makeOffer({ seed: 9, playerId: 'p1', stage: 5, round: i, taken: Array(10).fill('pouch1') }));
    assert.ok(offers.some((o) => o.includes('pouch1')), '열 장 고른 뒤에도 제안에 다시 나온다');
    // 무기: 기본 1개에 주머니만큼
    const a = createArsenal({ primary: 'ar_std' });
    a.setMods(modsFromPerks(computePerks(['fireNade', 'c4'])));
    assert.equal(a.refillGrenades(), 1);
    a.setMods(modsFromPerks(computePerks(['fireNade', 'pouch1', 'c4'])));
    assert.equal(a.refillGrenades(), 6);
  });

  test('C4 폭발은 손으로 던진 수류탄과 같다(같은 배율 · 빙결 같은 수류탄 증강이 붙는다)', () => {
    assert.equal(nadeDamage(50, {}, false, 'c4'), nadeDamage(50, {}, false));
    const { d, pos, P } = makeFlat();
    runUntil(d, () => alive(d).length >= 2, 8000);
    const [a, b] = alive(d);
    a.hp = a.maxHp = 10000;
    b.hp = b.maxHp = 10000;
    const p = P('p1');
    p.cards = ['iceNade', 'c4'];
    p.perks = computePerks(p.cards);
    const center = { x: pos.p1[0] + 5, y: 0, z: pos.p1[2] };
    d.claimExplosion({ attackerId: 'p1', center, kind: 'c4', victims: [{ id: 'z' + a.id, dmg: 50 }] });
    assert.equal(a.hp, 10000 - Math.round(50 * 10));   // 폭심 100 → 1000(QA 요청: 수류탄 기본 피해 1000)
    assert.ok(a.frozenUntil > d.internals.S.clock, 'C4에도 빙결이 붙는다');
    d.claimExplosion({ attackerId: 'p1', center, kind: 'gl', victims: [{ id: 'z' + b.id, dmg: 50 }] });
    assert.ok(!(b.frozenUntil > d.internals.S.clock), '유탄에는 수류탄 증강이 붙지 않는다');
  });
});

describe('보스 · 스테이지 규칙', () => {
  test('일반 보스 12종과 최종 보스 사신, 하드 고정 보스(15스테이지 핵심 연구원·36스테이지 암흑 군주·70스테이지 전설의 화룡)와 하드 무작위 보스(회오리 군주), 번호가 겹치지 않고 스킬이나 원거리 공격이 있다(비전 포격수는 포격 하나, 폭격 하피는 미사일만, 연구원은 공격하지 않는다)', () => {
    assert.equal(BOSSES.length, 17);
    assert.equal(BOSSES.filter((b) => !b.final && !b.stage && !b.difficulty).length, 12);
    assert.deepEqual(BOSSES.filter((b) => b.final).map((b) => b.id), ['reaper']);
    assert.deepEqual(BOSSES.filter((b) => b.stage).map((b) => [b.id, b.stage, b.difficulty, b.veil, !!b.extra]),
      [['shade', 36, 'hard', 'dark', false], ['researcher', 15, 'hard', 'poison', true], ['dragon', 70, 'hard', undefined, false]]);
    assert.deepEqual(BOSSES.filter((b) => b.difficulty && !b.stage).map((b) => [b.id, b.difficulty]), [['cyclone', 'hard']]);
    assert.equal(new Set(BOSSES.map((b) => b.code)).size, 17);
    for (const b of BOSSES) {
      if (b.id === 'harpy') { assert.ok(b.flying && b.ranged && b.ranged.blast && !b.skills.length, b.id); continue; }
      if (b.passive) { assert.ok(!b.skills.length && !b.ranged && b.poison, b.id); continue; }
      assert.ok(b.skills.length >= (b.id === 'arcanist' ? 1 : 2), b.id);
      for (const s of b.skills) assert.ok(SKILL_KINDS[s.kind], `${b.id}:${s.kind}`);
    }
  });

  test('비전 포격수: 제자리에서 좁은 포탄 5발을 하나씩 떨어뜨리고, 5초 걸은 뒤 다시 포격한다', () => {
    const { d, P } = makeFlat({ startStage: 1 });
    P('p1').hp = P('p1').maxHp = 1e6;
    const Z = bossAt(d, 'arcanist', [0, 0, 15], 'barrage');
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    const seen = new Set(), shotAt = [];
    let still = null, moved = 0;
    for (let i = 0; i < Math.ceil(16000 / STEP) && shotAt.length < 6; i++) {
      step(d);
      for (const q of d.internals.projectiles) {
        if (q.kind !== PROJECTILE_KINDS.orb || seen.has(q.id)) continue;
        seen.add(q.id);
        shotAt.push(d.internals.S.clock);
        assert.equal(q.blast.r, 2.2, '좁은 범위');
        assert.ok(q.arc, '포물선');
        if (shotAt.length === 1) still = Z.body.pos.slice();
      }
      if (shotAt.length >= 1 && shotAt.length < 5) moved = Math.max(moved, Math.hypot(Z.body.pos[0] - still[0], Z.body.pos[2] - still[2]));
    }
    assert.equal(shotAt.length, 6, '다섯 발 뒤 다시 포격');
    assert.ok(moved < 0.01, `포격하는 동안 제자리 ${moved}`);
    for (let i = 1; i < 5; i++) assert.ok(shotAt[i] - shotAt[i - 1] < 2500, `연달아 ${shotAt[i] - shotAt[i - 1]} ms`);
    assert.ok(shotAt[5] - shotAt[4] >= 5000, `다섯 발 뒤 5초 넘게 걷는다 ${shotAt[5] - shotAt[4]} ms`);
  });

  test('3스테이지마다 보스, 50이 넘으면 2마리, 100이 넘으면 3마리', () => {
    assert.equal(HORDE.bossEvery, 3);
    assert.equal(bossCount(1), 0);
    assert.equal(bossCount(2), 0);
    assert.equal(bossCount(3), 1);
    assert.equal(bossCount(4), 0);
    assert.equal(bossCount(5), 0);
    assert.equal(bossCount(6), 1);
    assert.equal(bossCount(48), 1);
    assert.equal(bossCount(49), 0);
    assert.equal(bossCount(50), 0, '50은 3의 배수가 아니다');
    assert.equal(bossCount(51), 2);
    assert.equal(bossCount(99), 2);
    assert.equal(bossCount(102), 3);
    assert.equal(bossCount(150), 3);
    const first = (n) => { for (let s = 1; s < 400; s++) if (bossCount(s) === n) return s; return -1; };
    assert.deepEqual([first(1), first(2), first(3)], [3, 51, 102]);
  });

  test('보스 고르기: 한 스테이지 안에서 겹치지 않고 바로 앞 보스를 피한다', () => {
    const rng = makeRng(3);
    const three = pickBosses(3, rng, []);
    assert.equal(new Set(three).size, 3);
    const next = pickBosses(1, rng, ['butcher']);
    assert.notEqual(next[0], 'butcher');
  });

  test('스테이지가 오를수록 좀비 수·체력이 늘고 종류가 열린다', () => {
    assert.ok(zombieCount(10) > zombieCount(1));
    assert.ok(hpMul(20) > hpMul(10));
    assert.ok(zombieMix(1).every((m) => m.type.id === 'walker'));
    assert.ok(!zombieMix(10).some((m) => m.type.id === 'spitter'), '10스테이지까지 산성 좀비가 없다');
    const spit11 = zombieMix(11).find((m) => m.type.id === 'spitter');
    const spit15 = zombieMix(15).find((m) => m.type.id === 'spitter');
    assert.ok(spit11 && spit15 && spit11.weight > 0 && spit11.weight < spit15.weight, '11스테이지부터 원거리 좀비가 서서히 늘어난다');
    assert.ok(zombieMix(19).some((m) => m.type.id === 'spitter'));
    assert.ok(!zombieMix(19).some((m) => m.type.id === 'flyer'));
    const flyer20 = zombieMix(20).find((m) => m.type.id === 'flyer');
    const flyer24 = zombieMix(24).find((m) => m.type.id === 'flyer');
    assert.ok(flyer20 && flyer24, '20스테이지부터 비행 좀비가 열린다');
    assert.ok(flyer20.weight > 0 && flyer20.weight < flyer24.weight, '24스테이지까지 등장 비율이 오른다');
    assert.equal(zombieMix(20).length, 7);
  });

  test('20스테이지 비행 좀비: 떠서 나오고 공중으로 올라 접근·원거리 공격하고 방장 이전에도 남는다', () => {
    const { d, pos } = makeFlat({ startStage: 20 });
    const S = d.internals.S;
    S.queue.length = 0;
    S.queue.push({ type: 'flyer' });
    S.spawnAt = 0;
    step(d);
    const Z = alive(d).find((z) => z.t?.id === 'flyer');
    assert.ok(Z, '비행 좀비를 직접 대기열에서 소환한다');
    assert.equal(Z.code, 7);
    assert.ok(near(Z.body.pos[1], 1.25), '나온 발이 지면보다 1.25 m 높다');
    S.queue.length = 0;
    S.spawnAt = Infinity;

    Z.state = 'move';
    Z.body.pos[0] = 12;
    Z.body.pos[2] = pos.p1[2];
    Z.rangedAt = Infinity;
    step(d, 15);
    assert.ok(Z.body.pos[0] < 12, '공중에서 사람 쪽으로 다가간다');
    assert.ok(Z.body.pos[1] > 1.5, '다가가며 위로 오른다');
    step(d, 60);
    assert.ok(near(Z.body.pos[1], 5, 0.05), '사람 발보다 5 m 높이에서 난다');

    Z.rangedAt = 0;
    let spit = null;
    for (let i = 0; i < 45 && !spit; i++) {
      step(d);
      spit = d.internals.projectiles.find((p) => p.kind === 1);
    }
    assert.ok(spit, '근접 거리 밖에서도 직접 침을 쏜다');
    assert.ok(spit.pos[1] > Z.body.pos[1], '침은 공중의 몸에서 발사된다');

    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const view = applyHordeSnapshot(snap);
    const seen = view.zombies.find((z) => z.id === Z.id);
    assert.equal(seen?.type?.id, 'flyer');
    assert.ok(near(seen.pos[1], Z.body.pos[1], 0.01), '스냅샷에 공중 발 높이가 실린다');
    const restored = restoreHorde(snap, {
      players: [{ id: 'p1', name: 'P1' }], world: null, nav: null, spawns: FAR_SPAWNS,
      getPositions: () => pos
    });
    const again = restored.internals.zombies.get(Z.id);
    assert.equal(again?.t?.id, 'flyer');
    for (let axis = 0; axis < 3; axis++) assert.ok(near(again.body.pos[axis], seen.pos[axis]), `복원된 발 좌표 ${axis}`);
  });

  test('비행 좀비는 높은 벽을 돌아가지 않고 위로 넘어 곧장 온다', () => {
    // 바닥(0)과 사람(x 0)과 좀비(x 16) 사이를 가로막는 높이 6 m, 길이 60 m 벽(x 10~11)
    const world = createWorld([makeBox(-40, -1, -40, 40, 0, 40), makeBox(10, 0, -30, 11, 6, 30)]);
    const { d } = makeFlat({ startStage: 20, world });
    const S = d.internals.S;
    S.queue.length = 0; S.queue.push({ type: 'flyer' }); S.spawnAt = 0;
    step(d);
    const Z = alive(d).find((z) => z.t?.id === 'flyer');
    S.queue.length = 0; S.spawnAt = Infinity;
    Z.state = 'move'; Z.rangedAt = Infinity;
    Z.body.pos[0] = 16; Z.body.pos[1] = 1.25; Z.body.pos[2] = 0;
    let top = 0;
    for (let i = 0; i < 300 && Z.body.pos[0] > 9; i++) { step(d); top = Math.max(top, Z.body.pos[1]); }
    assert.ok(Z.body.pos[0] < 10, `벽을 넘어왔다 (x ${Z.body.pos[0].toFixed(2)})`);
    assert.ok(top > 6, `벽 위로 넘었다 (가장 높이 ${top.toFixed(2)})`);
    assert.ok(Math.abs(Z.body.pos[2]) < 1, '옆으로 돌아가지 않았다');
  });

  test('공중에서 쓰러진 좀비의 보급품과 보스의 보물 상자는 떨어지다 아래 바닥(지붕)에 닿으면 멈춘다', () => {
    // 바닥(0)과 높이 2 m 지붕(x 5~8)
    const world = createWorld([makeBox(-40, -1, -40, 40, 0, 40), makeBox(5, 0, -3, 8, 2, 3)]);
    const { d } = makeFlat({ startStage: 20, world, rules: { magChance: 1 } });
    const S = d.internals.S;
    const fallOf = (Z, isKind) => {
      Z.body.pos[0] = 6.5; Z.body.pos[1] = 7; Z.body.pos[2] = 0;
      const before = new Set(d.internals.loot.keys());
      killAll(d);
      const L = [...d.internals.loot.values()].find((x) => !before.has(x.id) && isKind(x.kind) && x.x === 6.5);
      assert.ok(L, '보급품이 나왔다');
      assert.ok(L.y > 6, `쓰러진 높이에서 시작한다 (y ${L.y})`);
      const ys = [];
      for (let i = 0; i < 30; i++) { step(d); ys.push(L.y); }
      assert.ok(ys[1] < ys[0] && ys[3] > 2, '바로 내려앉지 않고 떨어진다');
      assert.equal(L.y, 2, '지붕 윗면에서 멈춘다');
      assert.equal(L.fallY, undefined);
      const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
      assert.equal(v.loot.find((x) => x.id === L.id).pos[1], 2);
      return L;
    };
    S.queue.length = 0; S.queue.push({ type: 'flyer' }); S.spawnAt = 0;
    step(d);
    S.queue.length = 0; S.spawnAt = Infinity;
    fallOf(alive(d).find((z) => z.t?.id === 'flyer'), (k) => k === 'mag');
    fallOf(bossAt(d, 'butcher', [6.5, 7, 0], 'slam'), isChest);
  });

  test('30스테이지 사슬꾼: 적중한 갈고리는 플레이어와 함께 직선으로 돌아오고 평타는 띄우지 않는다', () => {
    assert.ok(!zombieMix(29).some((m) => m.type.id === 'grabber'));
    const g30 = zombieMix(30).find((m) => m.type.id === 'grabber');
    const walker30 = zombieMix(30).find((m) => m.type.id === 'walker');
    assert.ok(g30 && g30.weight > 0 && g30.weight < walker30.weight, '30스테이지부터 가끔');
    const { d, pos, P } = makeFlat({ startStage: 30 });
    const S = d.internals.S;
    S.queue.length = 0;
    S.queue.push({ type: 'grabber' });
    S.spawnAt = 0;
    step(d);
    S.spawnAt = Infinity;
    const Z = alive(d).find((z) => z.t?.id === 'grabber');
    assert.ok(Z && Z.code === 8);
    Z.state = 'move';
    Z.body.pos[0] = 12; Z.body.pos[2] = 0;
    Z.grabAt = 0;
    const p = P('p1');
    let ev = [];
    for (let i = 0; i < 60 && !ev.some((e) => e.type === 'grabbed'); i++) ev = ev.concat(step(d));
    assert.ok(ev.some((e) => e.type === 'grabbed' && e.id === 'p1'), '그랩에 맞았다');
    assert.ok(ev.some((e) => e.type === 'stun' && e.id === 'p1' && e.ms === 2000), '그랩에 끌리면 2초 동안 기절한다');
    const getHook = () => applyHordeSnapshot(d.snapshot()).projectiles.find((q) => q.target === 'p1');
    const hook = getHook();
    assert.ok(hook && hook.owner === Z.id && hook.returnMs > 0, '회수 중인 갈고리와 피격자를 화면에 전한다');
    assert.ok(near(hook.vel[0], Z.t.grab.returnSpeed, 0.01));
    const endX = Z.body.pos[0] - 1.4;
    let previousX = p.pos[0], ticks = 0;
    while (getHook()) {
      assert.ok(++ticks < 30, '1초 안에 직선 회수가 끝난다');
      step(d);
      const moving = getHook();
      assert.ok(p.pos[0] > previousX && p.pos[0] <= endX + 0.01, '플레이어가 매 틱 사슬꾼 앞으로 다가간다');
      assert.deepEqual(p.pos.slice(1), [0, 0], '지면에서 이탈하지 않는다');
      if (moving) assert.ok(near(moving.pos[0], p.pos[0], 0.01) && moving.pos[1] === p.pos[1] + 1, '갈고리가 피격자의 몸에 붙어 있다');
      previousX = p.pos[0];
    }
    assert.ok(ticks > 1 && near(p.pos[0], endX, 0.01), '사슬꾼 1.4m 앞에서 멈춘다');
    assert.equal(p.knockV, null, '그랩은 공중으로 튀어 오르는 충격을 주지 않는다');
    assert.ok(Z.grabAt - S.clock > 18000, '그랩 쿨타임 20초');
    // 평타는 기절만 적용한다.
    p.hitUntil = 0;
    pos.p1[0] = endX;
    Z.body.pos[0] = endX + 1; Z.body.pos[2] = 0; Z.grabRecoverUntil = 0;
    Z.state = 'wind'; Z.until = S.clock; Z.windRanged = false; Z.windGrab = false;
    const hit = step(d);
    const stun = hit.find((e) => e.type === 'stun' && e.id === 'p1');
    assert.ok(stun && stun.ms === ZOMBIE_TYPES.grabber.stun.ms, '평타에 맞으면 기절');
    assert.equal(p.knockV, null, '평타에 맞아도 공중으로 뜨지 않는다');
  });

  test('사슬꾼은 그랩 예고 때 겨눈 방향을 고정하고, 옆으로 비키면 갈고리가 빗나간다', () => {
    const { d, pos, P } = makeFlat({ startStage: 30 });
    const S = d.internals.S;
    S.queue.length = 0; S.queue.push({ type: 'grabber' }); S.spawnAt = 0;
    step(d);
    const Z = alive(d).find((z) => z.t?.id === 'grabber');
    S.queue.length = 0; S.spawnAt = Infinity;
    Z.state = 'move'; Z.body.pos[0] = 12; Z.body.pos[2] = 0; Z.grabAt = 0;
    for (let i = 0; i < 5 && !Z.windGrab; i++) step(d);
    assert.ok(Z.windGrab, '그랩 예고가 시작된다');
    assert.ok(d.snapshot().z.find((r) => r[0] === Z.id)[7] & 512, '화면으로 그랩 예고를 전한다');
    assert.deepEqual(Z.grabAim, [0, 1, 0], '예고를 시작할 때의 표적을 고정한다');
    pos.p1[2] = 2.5;
    let fired = false, grabbed = false, owner = 0;
    for (let i = 0; i < 80; i++) {
      const ev = step(d);
      grabbed ||= ev.some((e) => e.type === 'grabbed');
      const hook = d.internals.projectiles.find((p) => p.pull === Z.id);
      if (hook) { fired = true; owner = d.snapshot().pr.find((r) => r[0] === hook.id)[9]; }
    }
    assert.ok(fired && owner === Z.id, '사슬을 그릴 갈고리 소유자를 동기화한다');
    assert.equal(grabbed, false, '옆으로 비키면 갈고리에 맞지 않는다');
    assert.equal(P('p1').knockV, null, '빗나가면 끌리지도 기절하지도 않는다');
    assert.equal(P('p1').hp, P('p1').maxHp, '빗나간 갈고리는 피해를 주지 않는다');
  });

  test('사슬꾼은 이동 속도로 예측 거리를 무작위로 정하고, 예고 뒤 방향을 바꿔도 다시 겨누지 않는다', () => {
    const offsets = [7, 29].map((seed) => {
      const { d, pos, P } = makeFlat({ startStage: 30, seed });
      const { S, projectiles } = d.internals;
      S.queue.length = 0; S.queue.push({ type: 'grabber' }); S.spawnAt = 0;
      step(d);
      const Z = alive(d).find((z) => z.t?.id === 'grabber');
      Z.state = 'move'; Z.body.pos[0] = 12; Z.body.pos[2] = 0; Z.grabAt = Infinity;
      S.spawnAt = Infinity;
      for (let i = 0; i < 8; i++) { pos.p1[2] += 0.15; step(d); }
      Z.grabAt = 0;
      pos.p1[2] += 0.15;
      step(d);
      assert.ok(Z.windGrab);
      const [ax, , az] = Z.grabAim, yaw = Z.yaw;
      const [zx, , zz] = Z.body.pos;
      const offset = az - pos.p1[2];
      const maxLead = Z.t.grab.windupMs / 1000 + Math.hypot(zx - pos.p1[0], zz - pos.p1[2]) / Z.t.grab.speed;
      assert.ok(ax === pos.p1[0] && offset > 0 && offset < P('p1').vel[2] * maxLead, '현재 이동 방향과 속도로 앞을 겨눈다');
      assert.ok(near(yaw, Math.atan2(zx - ax, zz - az), 0.001), '예측한 방향으로 예고선을 표시한다');
      for (let i = 0; i < 30 && !projectiles.length; i++) { pos.p1[2] -= 0.2; step(d); }
      const hook = projectiles.find((p) => p.pull === Z.id);
      assert.ok(hook && near(Math.atan2(-hook.vel[0], -hook.vel[2]), yaw, 0.001), '방향을 꺾어도 처음 예고한 방향으로 발사한다');
      return offset;
    });
    assert.ok(Math.abs(offsets[0] - offsets[1]) > 0.01, '같은 움직임에도 예측 거리가 달라진다');
  });

  test('사슬꾼의 갈고리가 낮은 장벽을 넘어 적중해도 플레이어는 장벽 앞에서 멈춘다', () => {
    const { world } = buildCollision({ ...ARENA, solids: [{ type: 'box', x: 4, y: 0, z: 0, w: 1, h: 0.6, d: 8, mat: 'concrete' }] });
    const { d, P } = makeFlat({ startStage: 30, world });
    const { S } = d.internals;
    S.queue.length = 0; S.queue.push({ type: 'grabber' }); S.spawnAt = 0;
    step(d);
    const Z = alive(d).find((z) => z.t?.id === 'grabber');
    Z.state = 'move'; Z.body.pos[0] = 10; Z.body.pos[2] = 0; Z.grabAt = 0;
    S.spawnAt = Infinity;
    const ev = runUntil(d, (events) => events.some((e) => e.type === 'grabbed'), 2000);
    assert.ok(ev.some((e) => e.type === 'grabbed'), '장벽 위를 지난 갈고리가 플레이어에게 닿는다');
    const { projectiles } = d.internals;
    for (let i = 0; i < 20 && projectiles.some((p) => p.target); i++) step(d);
    assert.ok(!projectiles.some((p) => p.target), '회수가 끝난다');
    const [x, y] = P('p1').pos;
    assert.ok(x > 2.5 && x < 3.5 && y === 0, `플레이어가 장벽을 통과하거나 올라타지 않는다: ${x}, ${y}`);
  });

  test('40스테이지 마녀: 저주 물약을 던지고, 맞으면 10초 동안 어떤 회복도 받지 않는다', () => {
    assert.ok(!zombieMix(39).some((m) => m.type.id === 'witch'));
    assert.ok(zombieMix(40).some((m) => m.type.id === 'witch'));
    const { d, pos, P } = makeFlat({ startStage: 40 });
    const S = d.internals.S;
    S.queue.length = 0;
    S.queue.push({ type: 'witch' });
    S.spawnAt = 0;
    step(d);
    S.spawnAt = Infinity;
    const Z = alive(d).find((z) => z.t?.id === 'witch');
    assert.ok(Z && Z.code === 9);
    Z.state = 'move';
    Z.body.pos[0] = 10; Z.body.pos[2] = 0;
    Z.rangedAt = 0;
    const p = P('p1');
    let ev = [];
    for (let i = 0; i < 120 && !ev.some((e) => e.type === 'noHeal'); i++) ev = ev.concat(step(d));
    const curse = ev.find((e) => e.type === 'noHeal' && e.id === 'p1');
    assert.ok(curse && curse.ms === 10000, '저주 물약에 맞았다');
    // 저주 중에는 회복하지 않는다(구급 상자 줍기도)
    p.hp = 50;
    const id = S.nextLoot++;
    d.internals.loot.set(id, { id, kind: 'med', x: pos.p1[0], y: 0, z: 0, until: S.clock + 30000 });
    d.claimLoot('p1', id);
    assert.equal(p.hp, 50, '저주 중에는 구급 상자로도 회복하지 않는다');
    // 10초가 지나면 다시 회복된다
    Z.state = 'dead';
    step(d, Math.ceil(10000 / STEP) + 2);
    const id2 = S.nextLoot++;
    d.internals.loot.set(id2, { id: id2, kind: 'med', x: pos.p1[0], y: 0, z: 0, until: S.clock + 30000 });
    d.claimLoot('p1', id2);
    assert.ok(p.hp > 50, '저주가 끝나면 회복한다');
  });

  test('보스 타격: 회복 금지 없음, 40~ 화상, 50~ 2초 기절·띄우기', () => {
    for (const stage of [29, 30, 40, 50]) {
      const { d, pos, P } = makeFlat({ startStage: stage });
      const S = d.internals.S, Z = bossAt(d, 'butcher', [1, 0, 0], 'slam'), p = P('p1');
      S.queue.length = 0; S.spawnAt = Infinity;
      p.maxHp = p.hp = 1000;
      swing(d, Z, [1, 0, 0]);
      const ev = step(d);
      assert.ok(p.hp < 1000, `스테이지 ${stage}: 보스에게 맞았다`);
      assert.ok(!ev.some((e) => e.type === 'noHeal'), '보스에게 맞아도 회복은 막히지 않는다');
      assert.equal(ev.some((e) => e.type === 'burn' && e.ms === 5000), stage >= 40, '40부터 화상');
      assert.equal(ev.some((e) => e.type === 'stun' && e.ms === 2000), stage >= 50, '50부터 2초 기절');
      if (stage >= 50) assert.equal(p.knockV[1], 8, '보스에게 맞으면 공중으로 뜬다');
      const hp = p.hp, id = S.nextLoot++;
      d.internals.loot.set(id, { id, kind: 'med', x: pos.p1[0], y: 0, z: 0, until: S.clock + 30000 });
      d.claimLoot('p1', id);
      assert.equal(p.hp, hp + 10, '보스에게 맞은 뒤에도 구급 상자로 낫는다');
      if (stage >= 40) {
        Z.body.pos[0] = 100; Z.skillReady.fill(Infinity);
        const hp = p.hp;
        step(d, Math.ceil(1000 / STEP) + 1);
        assert.equal(hp - p.hp, 4, '화상은 피격 무적과 별개로 초당 4 피해');
        const snap = JSON.parse(JSON.stringify(d.snapshot()));
        const v = applyHordeSnapshot(snap);
        assert.ok(v.players[0].burnMs > 3000 && v.players[0].noHealMs === 0, '남은 디버프 시간을 전송');
        const r = restoreHorde(snap, { players: [{ id: 'p1', name: 'P1' }], world: null, nav: null, spawns: FAR_SPAWNS, getPositions: () => pos });
        assert.ok(r.internals.players.get('p1').burnUntil > r.internals.S.clock, '방장 이전에도 화상 유지');
      }
    }
  });

  test('보스 투사체·장판도 보스 타격이며, 산성·냉각 등 장판 안에서는 회복 절반', () => {
    const { d, pos, P } = makeFlat({ startStage: 40 });
    const S = d.internals.S, p = P('p1');
    p.maxHp = p.hp = 1000;
    const Z = bossAt(d, 'plague', [6, 0, 0], 'volley');
    S.queue.length = 0; S.spawnAt = Infinity;
    for (let i = 0; i < 60 && !d.internals.projectiles.some((x) => x.boss); i++) step(d);
    const pr = d.internals.projectiles.find((x) => x.boss);
    assert.ok(pr, '보스 투사체에 출처를 표시');
    pr.pos = [pos.p1[0], 1, pos.p1[2]]; pr.vel = [0, 0, 0];
    const ev = step(d);
    assert.ok(ev.some((e) => e.type === 'burn' && e.id === 'p1'), '투사체도 보스 타격(화상)');
    assert.ok(!ev.some((e) => e.type === 'noHeal'), '보스 투사체는 회복을 막지 않는다');
    assert.ok(d.internals.hazards.some((h) => h.boss), '투사체가 남긴 장판도 보스 출처를 유지');
    Z.body.pos[0] = 100; Z.skillReady.fill(Infinity);
    for (const kind of ['acid', 'frost', 'web', 'fire']) {
      p.hp = 50; d.internals.hazards.length = 0;
      d.internals.hazards.push({ kindName: kind, x: 0, y: 0, z: 0, r: 2, until: S.clock + 5000, dps: 0, tick: 0 });
      const id = S.nextLoot++;
      d.internals.loot.set(id, { id, kind: 'med', x: 0, y: 0, z: 0, until: S.clock + 30000 });
      d.claimLoot('p1', id);
      assert.equal(p.hp, 55, `${kind} 장판 안에서 구급 상자 회복 10 → 5`);
    }
    p.hp = 50; d.internals.hazards.length = 0;
    const id = S.nextLoot++;
    d.internals.loot.set(id, { id, kind: 'med', x: 0, y: 0, z: 0, until: S.clock + 30000 });
    d.claimLoot('p1', id);
    assert.equal(p.hp, 60, '장판 밖 회복은 그대로');
  });

  test('스테이지가 올라도 전역 회복 감소는 없고, 장판 안에서만 절반', () => {
    for (const stage of [50, 51, 75, 100, 120]) {
      const { d, P } = makeFlat({ startStage: stage });
      const p = P('p1'), S = d.internals.S;
      p.hp = 50;
      const id = S.nextLoot++;
      d.internals.loot.set(id, { id, kind: 'med', x: 0, y: 0, z: 0, until: S.clock + 30000 });
      d.claimLoot('p1', id);
      assert.ok(near(p.hp - 50, 10, 0.01), `스테이지 ${stage}: 회복 10 그대로`);
      p.hp = 50;
      d.internals.hazards.push({ x: 0, y: 0, z: 0, r: 2, until: S.clock + 5000, dps: 0, tick: 0 });
      const id2 = S.nextLoot++;
      d.internals.loot.set(id2, { id: id2, kind: 'med', x: 0, y: 0, z: 0, until: S.clock + 30000 });
      d.claimLoot('p1', id2);
      assert.ok(near(p.hp - 50, 5, 0.01), `스테이지 ${stage}: 장판 안 회복 5`);
    }
  });

  test('30스테이지부터 쓰러진 사람은 다음 라운드에도 남고 동료만 살린다', () => {
    for (const stage of [28, 29, 30]) {
      const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], startStage: stage });
      const S = d.internals.S, p = P('p1');
      S.queue.length = 0; S.spawnAt = Infinity;
      p.alive = false; p.hp = 0; p.downPos = [0, 0, 0];
      S.stageEnd = S.clock;
      step(d);
      assert.equal(S.stage, stage + 1);
      assert.equal(p.alive, stage === 28, '30스테이지 도달 전까지만 라운드 자동 부활');
      if (stage >= 29) {
        assert.deepEqual(p.downPos, [0, 0, 0], '쓰러진 자리 유지');
        pos.p2 = [0.5, 0, 0];
        for (let i = 0; i < 15 && !p.alive; i++) { d.reviveAction('p2', 'p1', true); step(d, 8); }
        assert.equal(p.alive, true, '동료가 살리면 다시 일어난다');
      }
    }
  });

  test('자동 부활은 난이도를 따른다: 이지는 30스테이지가 넘어도 늘, 하드는 처음부터 안 함', () => {
    for (const [difficulty, stage, want] of [['easy', 29, true], ['easy', 60, true], ['hard', 1, false], ['hard', 10, false], ['normal', 10, true]]) {
      const { d, P } = makeFlat({ ids: ['p1', 'p2'], startStage: stage, rules: { difficulty } });
      const S = d.internals.S, p = P('p1');
      S.queue.length = 0; S.spawnAt = Infinity;
      p.alive = false; p.hp = 0; p.downPos = [0, 0, 0];
      S.stageEnd = S.clock;
      step(d);
      assert.equal(S.stage, stage + 1);
      assert.equal(p.alive, want, `${difficulty} ${stage}스테이지`);
    }
  });

  test('쓰러진 사람이 기어 가면 쓰러진 자리가 따라오고, 동료는 옮긴 자리에서 살린다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], startStage: 1, rules: { difficulty: 'hard' } });
    const S = d.internals.S, p = P('p1');
    S.spawnAt = Infinity;   // 좀비 줄은 남겨 두어 스테이지가 깨지지 않게(경험치 → 증강 고르기가 살리기를 막는다)
    p.alive = false; p.hp = 0; p.downPos = [0, 0, 0];
    pos.p1 = [3, 0, 0]; pos.p2 = [3.5, 0, 0];
    step(d);
    assert.deepEqual(p.downPos, [3, 0, 0]);
    for (let i = 0; i < 15 && !p.alive; i++) { d.reviveAction('p2', 'p1', true); step(d, 8); }
    assert.equal(p.alive, true);
    assert.deepEqual(p.pos, [3, 0, 0], '기어 간 자리에서 일어난다');
  });

  test('장판 고정 피해는 방어·방패·회피·피격 무적을 무시하고 체력을 직접 깎는다', () => {
    const { d, P } = makeFlat({ startStage: 1 });
    const S = d.internals.S, p = P('p1');
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity;
    p.hp = 100; p.shield = 100; p.perks.armor = 0.9; p.perks.dodge = 1; p.hitUntil = S.clock + 5000;
    d.internals.hazards.push({ x: 0, y: 0, z: 0, r: 2, until: S.clock + 5000, dps: 10, tick: 0 });
    step(d, 16);
    assert.ok(near(p.hp, 100 - 10 * 16 * STEP / 1000, 0.01), `장판 피해 ${p.hp}, 기대 ${100 - 10 * 16 * STEP / 1000}`);
    assert.equal(p.shield, 100, '방패도 고정 피해를 막지 못한다');
  });

  test('보스 장판은 고정 피해를 계속 주지만 기절·화상은 진입할 때만 적용한다', () => {
    const { d, pos, P } = makeFlat({ startStage: 50 });
    const S = d.internals.S, p = P('p1');
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity;
    p.maxHp = p.hp = 1000;
    d.internals.hazards.push({ x: 0, y: 0, z: 0, r: 2, until: S.clock + 5000, dps: 10, boss: true, afflicted: new Set(), tick: 0 });
    const first = step(d, 16);
    assert.ok(first.some((e) => e.type === 'stun' && e.ms === 2000), '첫 장판 타격은 기절');
    const hp = p.hp;
    const second = step(d, 16);
    assert.ok(p.hp < hp, '다음 타격도 고정 피해');
    assert.ok(!second.some((e) => e.type === 'stun' || e.type === 'burn'), '장판 안에서 기절이 계속 갱신되지 않는다');
    pos.p1 = [5, 0, 0]; step(d, 16);
    pos.p1 = [0, 0, 0];
    assert.ok(step(d, 16).some((e) => e.type === 'stun'), '나갔다 다시 밟으면 다시 적용');
  });

  test('하드: 장판 피해는 노말과 같다(2배는 되돌렸다. 하드는 디버프가 10초 이어지는 것만 다르다)', () => {
    const dpsOf = (difficulty) => {
      const { d } = makeFlat({ rules: { difficulty } });
      d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
      castSkill(d, 'frost', [0, 0, 12], 'pool');
      for (let i = 0; i < 60 && !d.internals.hazards.length; i++) step(d);
      return d.internals.hazards[0].dps;
    };
    assert.ok(near(dpsOf('hard'), dpsOf('normal'), 1e-9));
  });

  test('하드: 장판을 밟으면 그 종류의 디버프가 벗어난 뒤에도 10초 동안 피해·회복 절반·느려짐으로 이어진다', () => {
    const { d, pos, P } = makeFlat({ rules: { difficulty: 'hard' } });
    const S = d.internals.S, p = P('p1');
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity;   // 남은 좀비 하나(스테이지가 끝나 장판이 치워지지 않게)
    p.maxHp = p.hp = 1000;
    d.internals.hazards.push({ kind: HAZARD_KINDS.acid, kindName: 'acid', x: 0, y: 0, z: 0, r: 2, until: S.clock + 60000, dps: 10, slow: 0, tick: 0 });
    d.internals.hazards.push({ kind: HAZARD_KINDS.acid, kindName: 'acid', x: 0, y: 0, z: 0, r: 2, until: S.clock + 60000, dps: 10, slow: 0, tick: 0 });
    d.internals.hazards.push({ kind: HAZARD_KINDS.web, kindName: 'web', x: 0, y: 0, z: 0, r: 2, until: S.clock + 60000, dps: 0, slow: 0.5, tick: 0 });
    const inside = step(d, 2 * HORDE.simHz);   // 2초 서 있는다
    const slows = inside.filter((e) => e.type === 'slow');
    assert.ok(slows.length >= 2 && slows[0].ms === 10000 && slows[0].mul === 0.5 && !slows[0].refresh && slows[1].refresh, '거미줄: 10초 느려짐, 서 있는 동안 조용히 다시 건다');
    assert.ok(p.hp >= 1000 - 16 && p.hp <= 1000 - 8, `산성은 두 겹이어도 종류마다 한 번만 닳는다(0.5초마다 5 × 두세 번): ${p.hp}`);
    pos.p1 = [10, 0, 0];
    step(d, HORDE.simHz);
    const out = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot()))).players.find((x) => x.id === 'p1').fields;
    assert.deepEqual(out.map((f) => [f.kind, f.dps, f.slow]).sort(), [[HAZARD_KINDS.acid, 10, 0], [HAZARD_KINDS.web, 0, 0.5]]);
    assert.ok(out.every((f) => f.leftMs > 8000 && f.leftMs <= 9500), '벗어난 뒤 남은 시간');
    // 벗어난 뒤에도 받는 회복은 절반(구급 상자 10 → 5)
    d.internals.loot.set(9001, { id: 9001, kind: 'med', x: 10, y: 0, z: 0, until: S.clock + 60000 });
    assert.equal(d.claimLoot('p1', 9001)[0].heal, HORDE.medHeal / 2);
    const hp = p.hp;
    step(d, 5 * HORDE.simHz);
    assert.ok(near(p.hp, hp - 10 * 5, 6), `벗어난 뒤에도 0.5초마다 닳는다(초당 10, 틱 하나 여유): ${hp} → ${p.hp}`);
    step(d, 5 * HORDE.simHz);
    const end = p.hp;
    step(d, 2 * HORDE.simHz);
    assert.equal(p.hp, end, '10초가 지나면 멈춘다');
    assert.equal(p.fields.size, 0);
    assert.equal(d.snapshot().fd, undefined, '남은 디버프가 없으면 싣지 않는다');
  });

  test('노말: 장판은 서 있는 동안만 닳고 벗어나면 바로 멈춘다(디버프가 남지 않는다)', () => {
    const { d, pos, P } = makeFlat();
    const S = d.internals.S, p = P('p1');
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity;
    p.maxHp = p.hp = 1000;
    d.internals.hazards.push({ kind: HAZARD_KINDS.acid, kindName: 'acid', x: 0, y: 0, z: 0, r: 2, until: S.clock + 60000, dps: 10, slow: 0, tick: 0 });
    step(d, HORDE.simHz);
    pos.p1 = [10, 0, 0];
    const hp = p.hp;
    step(d, 3 * HORDE.simHz);
    assert.equal(p.hp, hp);
    assert.equal(p.fields.size, 0);
  });

  test('흡혈 IV는 피해의 2.1%를 회복하고, 광역 공격에는 그 회복량의 20%만 적용한다', () => {
    const { d, P } = makeFlat({ startStage: 1 });
    const p = P('p1'), Z = bossAt(d, 'butcher', [2, 0, 0], 'slam');
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    p.maxHp = 1000;
    p.perks = computePerks(['leech4']);
    p.hp = 50;
    const before = p.damage;
    d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 2, kind: 'shot', count: 1, shotId: 91 });
    assert.ok(near(p.hp - 50, (p.damage - before) * 0.021), '일반 타격 흡혈 2.1%');
    p.hp = 50;
    const dealt = p.damage;
    d.claimExplosion({ attackerId: 'p1', center: [0, 0, 0], victims: [{ id: 'z' + Z.id, dmg: 100 }] });
    assert.ok(near(p.hp - 50, (p.damage - dealt) * 0.0042), `폭발 흡혈 ${p.hp - 50}, 피해 ${p.damage - dealt}`);
  });

  test('피의 갈증 타격 회복은 맞힐 때마다 0.3, 광역 공격은 20%다', () => {
    const { d, P } = makeFlat({ startStage: 1 });
    const p = P('p1'), Z = bossAt(d, 'butcher', [2, 0, 0], 'slam');
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    p.maxHp = 1000;
    p.perks.hitHeal = 0.3;
    p.hp = 50;
    d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 2, kind: 'shot', count: 1, shotId: 92 });
    assert.ok(near(p.hp - 50, 0.3), `일반 타격 ${p.hp - 50}`);
    p.hp = 50;
    d.claimExplosion({ attackerId: 'p1', center: [0, 0, 0], victims: [{ id: 'z' + Z.id, dmg: 100 }] });
    assert.ok(near(p.hp - 50, 0.06), `폭발 ${p.hp - 50}`);
  });

  /** 보스를 세우고 skill을 쓰기 시작해 예고가 끝나 내놓을 때까지 돈다 → { Z, ev } */
  function castSkill(d, bossId, at, skill, onStep) {
    const Z = bossAt(d, bossId, at, skill);
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    const ev = [];
    for (let i = 0; i < 90 && !(Z.skill === null && ev.some((e) => e.type === 'skill')); i++) { if (onStep) onStep(Z); ev.push(...step(d)); }
    assert.ok(ev.some((e) => e.type === 'skill' && e.kind === skill), `${bossId}: ${skill}을 썼다`);
    return { Z, ev };
  }

  test('연쇄 번개는 날아가는 구체: 내놓는 순간에는 아무도 안 맞고, 닿은 사람에게서 옆 사람에게 튄다', () => {
    const { d, P } = makeFlat({ ids: ['p1', 'p2'] });
    const hp1 = P('p1').hp, hp2 = P('p2').hp;
    castSkill(d, 'volt', [2, 0, 12], 'chain');
    assert.equal(boltsOf(d).length, 1, '번개 구체 한 발');
    assert.equal(P('p1').hp, hp1); assert.equal(P('p2').hp, hp2);
    const fired = d.internals.S.nextProj;
    for (let i = 0; i < 60 && (boltsOf(d).length || d.internals.S.nextProj === fired); i++) step(d);
    assert.equal(d.internals.S.nextProj - fired, 1, '맞은 사람에게서 한 번 튀었다');
    assert.ok(P('p1').hp < hp1 && P('p2').hp < hp2, '두 사람 모두 맞았다');
  });

  test('연쇄 번개는 쏜 뒤 비켜서면 피한다', () => {
    const { d, pos, P } = makeFlat();
    const hp = P('p1').hp;
    castSkill(d, 'volt', [0, 0, 12], 'chain');
    pos.p1 = [3, 0, 0];
    step(d, 45);
    assert.equal(P('p1').hp, hp);
    assert.equal(boltsOf(d).length, 0, '빗나간 구체는 사라진다');
  });

  test('서리 망령의 장판은 던진 얼음 덩어리가 떨어진 자리에 생긴다', () => {
    const { d } = makeFlat();
    castSkill(d, 'frost', [0, 0, 12], 'pool');
    assert.equal(d.internals.hazards.length, 0, '내놓는 순간 발밑에 생기지 않는다');
    assert.ok(d.internals.projectiles.some((x) => x.kind === PROJECTILE_KINDS.ice), '얼음 덩어리가 날아간다');
    for (let i = 0; i < 60 && !d.internals.hazards.length; i++) step(d);
    const h = d.internals.hazards[0];
    assert.ok(h && h.kindName === 'frost' && Math.hypot(h.x, h.z) < 1, '서 있던 자리에 냉각 장판');
  });

  test('도약: 달리는 쪽으로 살짝(0.5초 거리) 앞선 자리를 처음에 정하고, 예고 동안 따라가지 않아 계속 달리면 피한다', () => {
    const { d, pos } = makeFlat();
    const v = 5, dx = v * STEP / 1000;
    const Z = bossAt(d, 'brood', [0, 0, 15], 'leap');
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    const si = Z.boss.skills.findIndex((s) => s.kind === 'leap');
    const sk = Z.boss.skills[si];
    Z.skillReady[si] = Infinity;
    const run = () => { pos.p1 = [pos.p1[0] + dx, 0, 0]; return step(d); };
    for (let i = 0; i < 15; i++) run();
    Z.skillReady[si] = 0;
    let x0 = null;
    for (let i = 0; i < 5 && !Z.skill; i++) { x0 = pos.p1[0] + dx; run(); }
    assert.ok(Z.skill && Z.skill.s.kind === 'leap', '도약 시작');
    const want = x0 + v * 0.5;
    const tx = Z.skill.tx;
    assert.ok(Math.abs(tx - want) < 0.3, `예상 착지점 ${tx.toFixed(2)} ≈ ${want.toFixed(2)}`);
    while (Z.skill && Z.skill.phase === 'wind') {
      run();
      if (Z.skill) assert.equal(Z.skill.tx, tx, '예고 동안 착지점이 그대로');
    }
    for (let i = 0; i < 60 && Z.skill; i++) run();
    assert.ok(Math.abs(Z.body.pos[0] - tx) < 0.01 && Math.abs(Z.body.pos[2]) < 0.01, '정한 자리에 내려앉는다');
    assert.ok(pos.p1[0] - tx > sk.radius, '계속 달린 사람은 떨어지는 원 밖으로 빠져나갔다');
  });

  test('순간이동: 사람 뒤 자리를 처음에 정해 두고(예고 1초 동안 보스는 제자리), 사람이 움직여도 그 자리로 옮긴다', () => {
    const nav = { flowField: () => true, flowStep: () => null, randomPoint: () => null, nearestWalkable: (q) => ({ x: q.x, y: q.y, z: q.z }) };
    const { d, pos } = makeFlat({ nav });
    const Z = bossAt(d, 'stalker', [0, 0, 15], 'blink');
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    const sk = Z.boss.skills.find((s) => s.kind === 'blink');
    for (let i = 0; i < 5 && !Z.skill; i++) step(d);
    assert.ok(Z.skill && Z.skill.s.kind === 'blink', '순간이동 예고 시작');
    assert.equal(sk.windup, 1000);
    const to = Z.skill.to.slice();
    assert.ok(Math.abs(to[0]) < 1e-6 && Math.abs(to[2] + sk.behind) < 1e-6, `사람 뒤 ${sk.behind} m: ${to}`);
    const snap = d.snapshot().b.find((r) => r[0] === Z.id);
    assert.deepEqual([snap[6], snap[7]], [Math.round(to[0] * 100), Math.round(to[2] * 100)], '화면에 그 자리를 보낸다');
    const start = Z.body.pos.slice();
    pos.p1 = [6, 0, 0];
    let n = 0;
    while (Z.skill && n++ < 200) {
      step(d);
      if (Z.skill) assert.deepEqual([Z.skill.tx, Z.skill.tz], [to[0], to[2]], '자리가 움직이지 않는다');
      if (Z.skill) assert.ok(Math.hypot(Z.body.pos[0] - start[0], Z.body.pos[2] - start[2]) < 0.01, '예고 동안 보스는 제자리');
    }
    assert.ok(Math.abs(n * STEP - sk.windup) <= STEP * 2, `약 1초 뒤 옮긴다(${n * STEP} ms)`);
    assert.ok(Math.abs(Z.body.pos[0] - to[0]) < 1e-6 && Math.abs(Z.body.pos[2] - to[2]) < 1e-6, '정한 자리로 순간이동');
  });

  test('치명타: 손님이 쏴도 방장이 손님 증강으로 굴리고, 쏜 사람 화면에만 큰 치명타 숫자가 뜬다', () => {
    const { d, P } = makeFlat({ ids: ['p1', 'p2'], startStage: 1 });
    const q = P('p2'), Z = bossAt(d, 'butcher', [6, 0, 0], 'slam');
    d.internals.S.queue.length = 0; d.internals.S.spawnAt = Infinity;
    q.perks.crit = 1; q.perks.critDmg = 0.5;   // 언제나 터지고 ×2
    const hit = zombieHitDamage({ weaponId: 'ar_std', part: 'body', dist: 2, kind: 'shot', count: 1 }, q.perks, { boss: true, hpFrac: 1 }, { myHpFrac: q.hp / q.maxHp, nth: 0, air: false });
    const hp = Z.hp;
    const ev = d.claimHit({ attackerId: 'p2', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 2, kind: 'shot', count: 1, shotId: 7 });
    const crit = ev.find((e) => e.type === 'crit');
    assert.ok(crit && crit.by === 'p2' && crit.z === Z.id, JSON.stringify(ev));
    assert.equal(crit.dmg, Math.round(hit.dmg * 2));
    assert.equal(hp - Z.hp, crit.dmg, '좀비 체력도 치명타만큼 깎인다');
    assert.ok(!d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 2, kind: 'shot', count: 1, shotId: 8 }).some((e) => e.type === 'crit'), '증강 없는 방장은 터지지 않는다');
    const shown = (me) => {
      const nums = [];
      const client = createHordeClient({ world: { hordeDamageNumber: (pos, amount, kind) => nums.push([amount, kind]) }, ui: null, meId: me });
      client.apply(applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot()))), [crit]);
      client.dispose();
      return nums;
    };
    assert.deepEqual(shown('p2'), [[crit.dmg, 'crit']], '쏜 손님 화면에 치명타 숫자');
    assert.deepEqual(shown('p1'), [], '다른 사람 화면에는 띄우지 않는다');
  });

  test('노말 사신 처치 배너는 첫 해금 때 하드와 무한 모드를 함께 알리고, 하드는 전설의 화룡 처치 때 클리어와 무한 모드를 알린다', () => {
    const notice = (difficulty, unlocked, boss = 'reaper') => {
      const { d } = makeFlat({ rules: { difficulty } });
      const banners = [];
      let hard = unlocked;
      const ui = {
        isVisible: (id) => id === 'horde', on: () => () => {}, update() {}, hide() {},
        hud: { banner: (b) => banners.push(b), callout() {} }
      };
      const client = createHordeClient({ world: {}, ui, meId: 'p1', hardUnlocked: () => hard, onCodex: (delta) => {
        if (Object.hasOwn(delta.u, 'hard')) hard = true;
      } });
      const view = applyHordeSnapshot(d.snapshot());
      client.apply(view, [{ type: 'bossDown', boss, by: 'p1' }, { type: 'bossDown', boss, by: 'p1' }]);
      client.dispose();
      return { subs: banners.map((b) => b.sub), hard };
    };
    const first = notice('normal', false);
    assert.equal(first.hard, true);
    assert.equal(first.subs[0], '하드 모드가 열렸습니다. 무한 모드로 전환합니다.');
    assert.doesNotMatch(first.subs[1], /하드 모드|무한 모드/);
    assert.equal(notice('normal', true).subs[0], '무한 모드로 전환합니다.');
    for (const [difficulty, boss] of [['easy', 'reaper'], ['hard', 'reaper'], ['normal', 'butcher'], ['normal', 'dragon']]) {
      assert.doesNotMatch(notice(difficulty, false, boss).subs[0], /무한 모드/);
    }
    assert.equal(notice('easy', false).hard, false);
    const dragon = notice('hard', true, 'dragon');
    assert.equal(dragon.subs[0], '하드 모드 클리어! 무한 모드로 전환합니다.');
    assert.doesNotMatch(dragon.subs[1], /클리어|무한 모드/, '한 번만 알린다');
  });

  test('ESC 능력치 자료는 획득한 증강·회피·피해·무적 시간·현재 보호막·방패 조건을 반영한다', () => {
    const { d, P } = makeFlat({ startStage: 1 });
    const p = P('p1');
    const reflex = CARDS.find((c) => c.fx.iframe > 0);
    p.cards.push('coin', 'coin', 'hunter', reflex.id, 'shieldKnife');
    p.shield = 25;
    let provider = null;
    const world = { localAlive: false, setPauseDetails: (fn) => { provider = fn; } };
    const client = createHordeClient({ world, ui: null, meId: 'p1', solo: true });
    client.apply(applyHordeSnapshot(d.snapshot()));
    const details = provider();
    assert.equal(details.cards.find((c) => c.name === '행운의 동전').count, 2, '중복 증강을 합쳐 표시');
    const stat = (label) => details.stats.find((s) => s.label === label)?.value;
    assert.match(stat('공격 피해'), /24%/);
    assert.match(stat('회피 확률'), /8%.*광역 공격 제외/);
    assert.equal(stat('피격 후 무적'), `${(0.1 + reflex.fx.iframe).toFixed(1)}초`);
    assert.equal(stat('현재 보호막'), '25');
    assert.match(stat('방패'), /정면, 칼을 든 동안/);
    client.dispose();
    assert.equal(provider, null, '모드 종료 시 일시정지 자료를 제거');
  });

  test('모든 좀비 공격은 기존 스테이지 배율에 더해 10스테이지마다 10%씩 증가한다', () => {
    for (const stage of [1, 9, 10, 19, 20, 50, 100]) {
      const k = stage - 1;
      const smooth = 1 + 0.045 * k + 0.0003 * k * k;
      assert.ok(near(dmgMul(stage) / smooth, 1 + 0.1 * Math.floor(stage / 10)), `스테이지 ${stage}`);
    }
  });
  test('경험치: 레벨마다 10·20·30…, 시간 안에 다 잡으면 남은 1초당 1, 강한 좀비일수록 많다', () => {
    assert.deepEqual([1, 2, 3, 4].map((l) => xpNeed(l)), [10, 20, 30, 40]);
    assert.equal(timeBonusXp(0), 0);
    assert.equal(timeBonusXp(999), 0);
    assert.equal(timeBonusXp(1000), 1);
    assert.equal(timeBonusXp(3999), 3);
    assert.equal(timeBonusXp(26000), 26);
    for (const id of ZOMBIE_IDS) assert.ok(zombieXp(id) >= 1, id);
    assert.ok(zombieXp('brute') > zombieXp('walker'));
    assert.equal(zombieXp('nope'), 1);
    assert.equal(HORDE.bossXp, 20);
  });

  test('탄약: 재장전 탄창은 기존 맵의 3배(무제한 총은 탄창 2개 × 3)', () => {
    assert.deepEqual(hordeAmmo(WEAPONS.ar_std), { mag: 30, reserve: 180 });
    assert.deepEqual(hordeAmmo(WEAPONS.dm_mark), { mag: 15, reserve: 90 });
    assert.equal(hordeAmmo(WEAPONS.ml_knife), null);
  });

  test('보상: 깬 스테이지·보스·처치, 판당 상한', () => {
    const r = zombieReward({ online: true, stage: 11, cleared: 10, bossKills: 2, kills: 230 });
    assert.equal(r.gained, 10 * 12 + 2 * 30 + 23 * 5);
    assert.equal(r.breakdown.reduce((s, x) => s + x.points, 0), r.gained);
    assert.equal(zombieReward({ online: false, stage: 400, cleared: 399, bossKills: 100, kills: 9999 }).gained, 1500);
  });
});

describe('무기 배율(카드)', () => {
  test('예비 탄 3배 · 탄창 · 연사 · 무제한 총 제한', () => {
    const a = createArsenal({ primary: 'ar_std' });
    a.setMods(modsFromPerks(computePerks(['mag4', 'trigger4'])));
    a.resetRound({});
    const am = a.getAmmo('ar_std');
    assert.equal(am.magSize, 45);
    assert.equal(am.reserve, 180);
    const b = createArsenal({ primary: 'dm_mark' });
    b.setMods(modsFromPerks(computePerks([])));
    b.resetRound({});
    assert.equal(b.getAmmo('dm_mark').reserve, 90, '무제한이던 프리미엄 총도 이 모드에서는 셀 수 있는 탄');
    const c = createArsenal({ primary: 'ar_std' });
    c.setMods(modsFromPerks(computePerks(['ammo2'])));
    c.resetRound({});
    assert.equal(c.getAmmo('ar_std').reserve, 360, '탄약 상자 II: 기본 재장전 탄창(180)만큼 더');
  });

  test('연사 배율은 사격 간격을 줄인다', () => {
    const shots = (mods) => {
      const a = createArsenal({ primary: 'ar_std', rng: () => 0.5 });
      if (mods) a.setMods(mods);
      a.resetRound({});
      let n = 0;
      for (let i = 0; i < 60; i++) for (const e of a.update(1 / 60, { fireDown: true }, { speed: 0, onGround: true })) if (e.type === 'fire') n++;
      return n;
    };
    const base = shots(null), fast = shots({ fire: 1.5 });
    assert.ok(fast >= Math.floor(base * 1.4), `${base} → ${fast}`);
  });

  test('배율이 없으면 표의 값 그대로', () => {
    const a = createArsenal({ primary: 'sm_vx3' });
    assert.equal(a.getAmmo('sm_vx3').magSize, 32);
    assert.equal(a.getAmmo('sm_vx3').reserve, 64);
  });
});

describe('방장 시뮬레이션', () => {
  test('혼자: 준비 → 1스테이지 → 팀 경험치가 차면 증강 고르기(시계가 멈춤) → 다시 뽑기 한 번 → 고르면 같은 스테이지를 잇는다', () => {
    const { d } = makeDirector({ rules: { pauseOnCards: true, pickInvulnMs: 3000 } });
    const ev0 = d.start();
    assert.ok(ev0.some((e) => e.type === 'spawn' && e.id === 'p1'));
    runUntil(d, () => d.phase === 'wave', 2000);
    assert.equal(d.stage, 1);
    const ev = runUntil(d, () => d.phase === 'cards', 90000, () => killAll(d));
    assert.equal(d.phase, 'cards');
    assert.ok(ev.some((e) => e.type === 'levelUp' && e.level === 2), '팀 레벨 2');
    const S = d.internals.S;
    const P = d.internals.players.get('p1');
    assert.equal(P.offer.cards.length, 3);
    assert.equal(P.offer.rerolls, 1);
    const clock = S.clock, stageLeft = S.stageEnd - S.clock;
    d.tick(1000);
    assert.equal(S.clock, clock, '고르는 동안 좀비·스테이지 시계가 멈춘다');
    assert.equal(d.snapshot().sl, Math.round(stageLeft));
    const before = P.offer.cards.slice();
    d.cardAction('p1', 'reroll');
    assert.notDeepEqual(P.offer.cards, before);
    assert.equal(P.offer.rerolls, 0);
    assert.equal(d.cardAction('p1', 'reroll')[0].type, 'reject', '다시 뽑기는 제안마다 한 번');
    const pick = P.offer.cards[1];
    const ev2 = d.cardAction('p1', 'pick', pick);
    assert.ok(ev2.some((e) => e.type === 'card' && e.card === pick && !e.auto));
    assert.ok(ev2.some((e) => e.type === 'phase' && e.phase === 'wave' && e.resumed));
    assert.equal(d.phase, 'wave');
    assert.equal(d.stage, 1, '증강을 골라도 스테이지는 그대로');
    assert.deepEqual(P.cards, [pick]);
    assert.equal(P.invulnUntil - S.clock, 3000, '혼자는 고른 뒤 3초 무적');
  });

  test('혼자: 증강 고르기 시간이 지나면 제안 중 하나를 받고 웨이브를 잇는다', () => {
    const { d } = makeDirector({ rules: { pauseOnCards: true, cardMs: 2000 } });
    d.start();
    runUntil(d, () => d.phase === 'cards', 90000, () => killAll(d));
    const P = d.internals.players.get('p1');
    const offered = P.offer.cards.slice();
    const ev = runUntil(d, () => d.phase === 'wave', 3000);
    assert.equal(d.phase, 'wave');
    const got = ev.find((e) => e.type === 'card' && e.id === 'p1');
    assert.ok(got && got.auto, '시간이 다 돼 자동으로 받았다');
    assert.ok(offered.includes(got.card), got.card);
    assert.equal(P.cards[0], got.card);
  });

  test('멀티: 팀 레벨이 오르면 모두에게 제안(멈추지 않음) · 고르는 동안 무적 · 고른 뒤 2초 무적 · 시간이 다 되면 제안 중 하나', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], rules: { cardMs: 2000 } });
    const ev = d.internals.addXp(xpNeed(1));
    assert.ok(ev.some((e) => e.type === 'levelUp' && e.level === 2));
    assert.deepEqual(ev.filter((e) => e.type === 'offer').map((e) => e.id).sort(), ['p1', 'p2']);
    assert.equal(d.phase, 'wave', '멀티는 고르는 동안에도 멈추지 않는다');
    spitAt(d, pos.p1, 30);
    step(d);
    assert.equal(P('p1').hp, 100, '고르는 사람은 무적');
    const pick = P('p2').offer.cards[2];
    d.cardAction('p2', 'pick', pick);
    assert.deepEqual(P('p2').cards, [pick]);
    const hp2 = P('p2').hp;
    spitAt(d, pos.p2, 30);
    step(d);
    assert.equal(P('p2').hp, hp2, '고른 직후 무적');
    const left = P('p2').invulnUntil - d.internals.S.clock;
    assert.ok(left > 1800 && left <= HORDE.pickInvulnMs, `무적 ${left}ms`);
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.ok(v.players.find((p) => p.id === 'p2').invuln);
    assert.ok(v.players.find((p) => p.id === 'p1').offerLeftMs > 0, '멀티 제안의 남은 시간');
    // p1: 2초가 지나면 제안 중 하나를 받는다
    const offered = P('p1').offer.cards.slice();
    const ev2 = runUntil(d, () => !P('p1').offer, 3000);
    const auto = ev2.find((e) => e.type === 'card' && e.id === 'p1');
    assert.ok(auto && auto.auto && offered.includes(auto.card));
    // 2초가 지나면 다시 맞는다
    runUntil(d, () => d.internals.S.clock > P('p2').invulnUntil, 4000);
    step(d, 4);
    spitAt(d, pos.p2, 30);
    step(d);
    assert.ok(P('p2').hp < hp2, '무적이 끝나면 맞는다');
  });

  test('40초 스테이지: 시간이 다 되면 남은 좀비를 둔 채 다음 스테이지, 다 잡으면 남은 1초당 경험치 1을 받고 바로 다음 스테이지', () => {
    assert.equal(HORDE.stageMs, 40000);
    const { d } = makeFlat({ rules: { stageMs: 3000 } });
    const ev = runUntil(d, (all) => all.some((e) => e.type === 'timeup'), 5000);
    const tu = ev.find((e) => e.type === 'timeup');
    assert.ok(tu && tu.stage === 1 && tu.left > 0, '남은 좀비 수를 알린다');
    assert.equal(d.stage, 2);
    assert.ok(alive(d).length > 0, '남은 좀비는 그대로');
    const { d: d2 } = makeDirector();
    d2.start();
    runUntil(d2, () => d2.phase === 'wave', 2000);
    const xp0 = d2.internals.S.xpTotal;
    const ev2 = runUntil(d2, (all) => all.some((e) => e.type === 'clear'), 60000, () => killAll(d2));
    const cl = ev2.find((e) => e.type === 'clear');
    assert.ok(cl, '다 잡았다');
    assert.equal(cl.stage, 1);
    assert.ok(cl.bonus > 0);
    assert.equal(cl.bonus, timeBonusXp(cl.leftMs));
    assert.ok(d2.internals.S.xpTotal >= xp0 + cl.bonus);
    assert.equal(d2.stage, 2);
    assert.equal(d2.phase, 'wave');
  });

  test('좀비가 다가와 때리고, 혼자 쓰러지면 끝난다', () => {
    const { d } = makeDirector({ startStage: 13 });
    d.start();
    const ev = runUntil(d, () => d.phase === 'over', 120000);
    assert.equal(d.phase, 'over');
    assert.ok(ev.some((e) => e.type === 'down' && e.id === 'p1'));
    const over = ev.find((e) => e.type === 'over');
    assert.equal(over.stage, 13);
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.equal(v.phase, 'over');
    assert.equal(hordeSummary(v, 'p1').stage, 13);
  });

  test('보스 스테이지: 3에 1마리, 51에 2마리, 102에 3마리', () => {
    for (const [stage, n] of [[3, 1], [51, 2], [102, 3]]) {
      const { d } = makeDirector({ startStage: stage });
      d.start();
      const ev = runUntil(d, (all) => all.filter((e) => e.type === 'bossSpawn').length >= n, 20000);
      assert.equal(ev.filter((e) => e.type === 'bossSpawn').length, n, `${stage}스테이지`);
      const bosses = [...d.internals.zombies.values()].filter((Z) => Z.boss);
      assert.equal(new Set(bosses.map((Z) => Z.boss.id)).size, n, '서로 다른 보스');
    }
  });

  test('보스가 스킬을 쓴다', () => {
    const { d } = makeDirector({ startStage: 6 });
    d.start();
    const ev = runUntil(d, (all) => all.some((e) => e.type === 'skill'), 60000);
    assert.ok(ev.some((e) => e.type === 'skill'));
  });

  test('관통: 같은 발로 맞힌 두 번째 좀비는 관통 카드가 없으면 거절한다', () => {
    const { d } = makeDirector({ startStage: 4 });
    d.start();
    runUntil(d, () => [...d.internals.zombies.values()].filter((Z) => Z.state !== 'rise').length >= 2, 30000);
    const zs = [...d.internals.zombies.values()].filter((Z) => Z.state !== 'dead');
    const a = d.claimHit({ attackerId: 'p1', victimId: 'z' + zs[0].id, weaponId: 'ar_std', part: 'body', dist: 10, kind: 'shot', count: 1, shotId: 77 });
    const b = d.claimHit({ attackerId: 'p1', victimId: 'z' + zs[1].id, weaponId: 'ar_std', part: 'body', dist: 12, kind: 'shot', count: 1, shotId: 77 });
    assert.ok(!a.some((e) => e.type === 'reject'));
    assert.equal(b[0].reason, 'pierce');
  });

  test('좀비 전용 기관총(mg_m249)의 사격은 방장이 받아 몸 22 · 머리 90 · 25 m 밖 감쇠로 좀비에게 들어간다', () => {
    const k = computePerks([]);
    const hit = (part, dist) => zombieHitDamage({ weaponId: 'mg_m249', part, dist, kind: 'shot', count: 1 }, k, { boss: false, hpFrac: 1 }, {}).dmg;
    assert.equal(hit('body', 5), 22);
    assert.equal(hit('head', 5), 90);
    assert.equal(hit('legs', 5), 16);
    assert.equal(hit('hand', 5), 22, '손은 몸으로 친다(이 모드의 부위 규칙)');
    assert.equal(hit('body', 70), Math.round(22 * 0.7));
    assert.ok(hit('head', 5) < 100, '머리 한 방으로 1스테이지 워커(100)를 쓰러뜨리지 못한다');
    const { d } = makeDirector({ startStage: 1 });
    d.start();
    runUntil(d, () => [...d.internals.zombies.values()].some((Z) => Z.state !== 'rise' && Z.state !== 'dead'), 30000);
    const Z = [...d.internals.zombies.values()].find((q) => q.state !== 'dead' && q.state !== 'rise');
    const before = Z.hp;
    const ev = d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'mg_m249', part: 'body', dist: 10, kind: 'shot', count: 1, shotId: 1 });
    assert.ok(!ev.some((e) => e.type === 'reject'), '방장이 기관총 사격을 거절하지 않는다');
    assert.equal(before - Z.hp, 22);
    // 사거리: 220 m 밖은 거절
    const far = d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'mg_m249', part: 'body', dist: 400, kind: 'shot', count: 1, shotId: 2 });
    assert.equal(far[0].reason, 'out_of_range');
  });

  test('혼자 하기의 스폰 주무기: 고른 좀비 전용 기관총은 그대로 쓰고(쓰러졌다 일어날 때도), 사지 않은 총과 없는 값은 기본 주무기다', () => {
    const owned = ['ar_std', 'sr_bolt', 'sr_heavy'];
    assert.equal(hordeSpawnPrimary('mg_m249', owned), 'mg_m249', '상점에서 팔지 않는 좀비 전용 기관총은 누구나 쓴다');
    assert.equal(hordeSpawnPrimary('sr_heavy', owned), 'sr_heavy');
    assert.equal(hordeSpawnPrimary('ar_line', owned), 'ar_std', '계정이 안 가진 총은 기본 주무기로 바꾼다');
    for (const bad of [null, undefined, '', 'nope', 42, {}]) assert.equal(hordeSpawnPrimary(bad, owned), 'ar_std', String(bad));
  });

  test('스냅샷 → 뷰 왕복, 방장 이전으로 같은 스테이지를 잇는다', () => {
    const { d, me } = makeDirector({ startStage: 4 });
    d.start();
    runUntil(d, () => d.internals.zombies.size >= 3, 30000);
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    assert.ok(JSON.stringify(snap).length < 8000, '스냅샷은 8 KB 안');
    const v = applyHordeSnapshot(snap);
    assert.equal(v.stage, 4);
    assert.equal(v.phase, 'wave');
    assert.ok(v.zombies.length >= 3);
    const r = restoreHorde(snap, { players: [{ id: 'p1', name: '하늘' }], world: col.world, nav, spawns: col.spawns, getPositions: () => ({ p1: me.pos }) });
    assert.equal(r.stage, 4);
    assert.equal(r.phase, 'wave');
    const ids = new Set(v.zombies.filter((z) => !z.dead).map((z) => z.id));
    for (const Z of r.internals.zombies.values()) assert.ok(ids.has(Z.id), '좀비 번호를 그대로 잇는다');
    r.tick(500);
  });

  test('여럿: 늦게 온 사람은 다음 스테이지에 나오고, 4명을 넘으면 받지 않는다', () => {
    const pos = { p1: [-28, 0, 0], p2: [-28, 0, 4] };
    const d = createHorde({ players: [{ id: 'p1', name: 'a' }, { id: 'p2', name: 'b' }], world: col.world, nav, spawns: col.spawns, seed: 2, getPositions: () => pos, rules: { prepMs: 200, cardMs: 1000 } });
    d.start();
    runUntil(d, () => d.phase === 'wave', 1000);
    const j = d.addPlayer({ id: 'p3', name: 'c' });
    assert.equal(j[0].type, 'join');
    assert.equal(d.internals.players.get('p3').alive, false);
    d.addPlayer({ id: 'p4', name: 'd' });
    assert.equal(d.addPlayer({ id: 'p5', name: 'e' })[0].reason, 'full');
    // 다 잡으면 바로 다음 스테이지(멀티는 증강을 고르는 동안에도 멈추지 않는다)
    const ev = runUntil(d, () => d.stage >= 2, 90000, () => killAll(d));
    assert.ok(ev.some((e) => e.type === 'clear' && e.stage === 1));
    assert.ok(!ev.some((e) => e.type === 'phase' && e.phase === 'cards'), '멀티는 증강 고르기로 멈추지 않는다');
    assert.ok(ev.some((e) => e.type === 'spawn' && e.id === 'p3'), '늦게 온 사람이 나온다');
    assert.equal(d.internals.players.get('p3').alive, true);
    assert.equal(zombieIdOf('z12'), 12);
    assert.equal(zombieIdOf('p1'), 0);
  });

  test('규칙 값: 최대 4인 · 탄약 3배', () => {
    assert.equal(HORDE.maxPlayers, 4);
    assert.equal(HORDE.reserveMul, 3);
  });
});

describe('좀비 문 · 바닥 보급품', () => {
  test('좀비 문을 주면 좀비는 그 문 둘레에서만 나온다', () => {
    const gates = col.spawns.charterer;
    const { d } = makeDirector({ gates, startStage: 4 });
    d.start();
    // 처음 보인 순간(일어나는 동작 중이라 아직 걷지 않는다)의 자리를 잰다
    const first = new Map();
    runUntil(d, () => first.size >= 10, 30000, () => {
      for (const Z of d.internals.zombies.values()) if (!first.has(Z.id)) first.set(Z.id, Z.body.pos.slice());
    });
    assert.ok(first.size >= 10, `좀비 ${first.size}`);
    for (const [id, p] of first) {
      const dmin = Math.min(...gates.map((g) => Math.hypot(g.x - p[0], g.z - p[2])));
      assert.ok(dmin < 1.7, `좀비 ${id}가 문에서 ${dmin.toFixed(2)} m에서 나왔다`);
    }
    assert.equal(d.internals.gates.length, gates.length);
  });

  test('보급품 굴림: 구급 상자 5% → 탄창 10% 순서, 증강으로 오른 확률, 종류는 탄창·구급 상자·보물 상자·무적의 방패', () => {
    assert.equal(HORDE.medChance, 0.05);
    assert.equal(HORDE.magChance, 0.1);
    assert.equal(rollDrop(() => 0), 'med', '앞에서부터 처음 맞은 하나');
    assert.equal(rollDrop(() => 0.049), 'med');
    assert.equal(rollDrop(() => 0.05), 'mag');
    assert.equal(rollDrop(() => 0.149), 'mag');
    assert.equal(rollDrop(() => 0.16), null);
    assert.equal(rollDrop(() => 0.99), null, '굴림이 크면 아무것도 없다');
    assert.equal(rollDrop(() => 0.3, 0.1, 0.25), 'mag', '증강으로 오른 확률');
    assert.equal(rollDrop(() => 0.08, 0.1, 0.25), 'med');
    assert.deepEqual(Object.keys(LOOT_TYPES).sort(), ['chest', 'chestLegend', 'chestRare', 'mag', 'med', 'shield']);
    for (const L of Object.values(LOOT_TYPES)) assert.equal(lootByCode(L.code), L);
    assert.equal(lootByCode(2), null, '예전 탄약 상자 자리는 비어 있다');
    assert.equal(lootByCode(3), null, '예전 수류탄 자리는 비어 있다');
    assert.equal(lootByCode(99), null);
  });

  test('보스를 쓰러뜨리면 보물 상자 하나가 떨어지고, 스냅샷에 실리고, 가까이 간 사람만 줍는다(그 증강은 모든 장이 상자 등급 이상)', () => {
    const { d, me } = makeDirector({ startStage: 3, rules: { cardMs: 600000 } });
    d.start();
    runUntil(d, () => [...d.internals.zombies.values()].some((Z) => Z.boss && Z.state !== 'rise'), 30000);
    const boss = [...d.internals.zombies.values()].find((Z) => Z.boss);
    let shot = 500;
    while (boss.state !== 'dead') d.claimHit({ attackerId: 'p1', victimId: 'z' + boss.id, weaponId: 'sr_heavy', part: 'head', dist: 10, kind: 'shot', count: 1, shotId: ++shot });
    const drops = [...d.internals.loot.values()].filter((L) => Math.hypot(L.x - boss.body.pos[0], L.z - boss.body.pos[2]) < 2);
    assert.equal(drops.length, 1);
    assert.ok(isChest(drops[0].kind), drops[0].kind);
    const chest = drops[0];
    // 스냅샷 왕복: 보물 상자는 chestMs 동안 남는다(일반 보급품은 lootMs)
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    const vc = v.loot.find((x) => x.id === chest.id);
    assert.ok(vc && vc.kind === chest.kind && Math.abs(vc.pos[0] - chest.x) < 0.02);
    assert.ok(vc.leftMs > HORDE.chestMs - 1000 && vc.leftMs <= HORDE.chestMs, `${vc.leftMs}`);
    // 멀리서는 못 줍는다
    me.pos = [chest.x + 8, chest.y, chest.z];
    assert.equal(d.claimLoot('p1', chest.id)[0].reason, 'far');
    // 가까이 가면 줍고 증강 하나를 더 고른다
    const P = d.internals.players.get('p1');
    const picks = P.picks;
    me.pos = [chest.x + 1, chest.y, chest.z];
    const ev = d.claimLoot('p1', chest.id);
    assert.deepEqual([ev[0].type, ev[0].kind, ev[0].by], ['loot', chest.kind, 'p1']);
    assert.equal(P.picks, picks + 1);
    const grade = LOOT_TYPES[chest.kind].grade;
    assert.deepEqual(P.chestQueue, [grade]);
    assert.equal(d.claimLoot('p1', chest.id)[0].reason, 'gone', '두 번 주울 수 없다');
    // 보스 경험치로 받은 레벨업 증강을 먼저 고르면 다음 제안이 보물 상자 몫(모든 장이 그 상자 등급 이상)
    let guard = 0;
    while (P.offer && !P.offer.chest && guard++ < 5) d.cardAction('p1', 'pick', P.offer.cards[0]);
    assert.ok(P.offer && P.offer.chest === grade, '보물 상자 제안');
    const rank = { common: 0, rare: 1, epic: 2, legend: 3 };
    assert.ok(P.offer.cards.every((id) => rank[cardById(id).tier] >= rank[grade]), `${grade}: ${P.offer.cards.join()}`);
    assert.equal(applyHordeSnapshot(d.snapshot()).players.find((x) => x.id === 'p1').chest, grade, '스냅샷에 상자 등급');
    d.cardAction('p1', 'pick', P.offer.cards[0]);
    assert.equal(P.chestQueue.length, 0);
  });

  test('구급 상자: 가까이 가면 체력을 채우고, 멀면 거절, 두 번 줍지 못하고, 없는 사람은 못 줍는다', () => {
    const { d, me } = makeDirector({ rules: { medChance: 1 } });
    d.start();
    runUntil(d, () => d.internals.loot.size > 0, 30000, () => killAll(d));
    const med = [...d.internals.loot.values()].find((L) => L.kind === 'med');
    assert.ok(med, '구급 상자가 떨어졌다');
    assert.equal(d.claimLoot('nobody', med.id)[0].reason, 'dead', '방에 없는 사람');
    me.pos = [med.x + 8, med.y, med.z];
    assert.equal(d.claimLoot('p1', med.id)[0].reason, 'far');
    const P = d.internals.players.get('p1');
    P.hp = 40;
    me.pos = [med.x + 1, med.y, med.z];
    const ev = d.claimLoot('p1', med.id);
    assert.deepEqual([ev[0].type, ev[0].kind, ev[0].by], ['loot', 'med', 'p1']);
    assert.equal(ev[0].heal, HORDE.medHeal);
    assert.equal(P.hp, 40 + HORDE.medHeal);
    assert.equal(d.claimLoot('p1', med.id)[0].reason, 'gone', '두 번 주울 수 없다');
  });

  test('보급품은 정해진 시간이 지나면 사라지고, 상한을 넘으면 오래된 것부터 치운다(보물 상자는 남는다)', () => {
    const { d } = makeDirector({ startStage: 3, rules: { lootMs: 1500, maxLoot: 4, magChance: 1 } });
    d.start();
    runUntil(d, () => [...d.internals.zombies.values()].some((Z) => Z.boss && Z.state !== 'rise'), 30000);
    const boss = [...d.internals.zombies.values()].find((Z) => Z.boss);
    let shot = 900;
    while (boss.state !== 'dead') d.claimHit({ attackerId: 'p1', victimId: 'z' + boss.id, weaponId: 'sr_heavy', part: 'head', dist: 10, kind: 'shot', count: 1, shotId: ++shot });
    let kills = 0;
    runUntil(d, () => kills >= 6, 20000, () => { const ev = killAll(d); kills = d.internals.players.get('p1').kills - 1; return ev; });
    const loot = d.internals.loot;
    assert.ok(loot.size <= 4, `상한 4, 지금 ${loot.size}`);
    assert.ok(loot.size >= 3);
    assert.ok([...loot.values()].some((L) => L.kind === 'chest'), '보물 상자는 치우지 않는다');
    runUntil(d, () => [...loot.values()].every((L) => L.kind === 'chest'), 4000);
    assert.deepEqual([...loot.values()].map((L) => L.kind), ['chest'], '1.5초 뒤 일반 보급품은 모두 사라지고 보물 상자만 남는다');
  });

  test('방장 이전: 바닥 보급품의 번호와 자리를 잇는다', () => {
    const { d, me } = makeDirector({ startStage: 3 });
    d.start();
    runUntil(d, () => [...d.internals.zombies.values()].some((Z) => Z.boss && Z.state !== 'rise'), 30000);
    const boss = [...d.internals.zombies.values()].find((Z) => Z.boss);
    let shot = 1300;
    while (boss.state !== 'dead') d.claimHit({ attackerId: 'p1', victimId: 'z' + boss.id, weaponId: 'sr_heavy', part: 'head', dist: 10, kind: 'shot', count: 1, shotId: ++shot });
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const r = restoreHorde(snap, { world: col.world, nav, spawns: col.spawns, getPositions: () => ({ p1: me.pos }), players: [{ id: 'p1', name: '하늘' }] });
    const before = [...d.internals.loot.values()].map((L) => `${L.id}:${L.kind}`).sort();
    const after = [...r.internals.loot.values()].map((L) => `${L.id}:${L.kind}`).sort();
    assert.deepEqual(after, before);
    const L = [...r.internals.loot.values()][0];
    me.pos = [L.x, L.y, L.z];
    assert.equal(r.claimLoot('p1', L.id)[0].type, 'loot');
  });
});

describe('증강을 고르는 사람(멀티): 좀비가 노리지 않는다', () => {
  test('고르는 사람은 표적·흐름장 출발점에서 빠지고 고르지 않는 사람은 그대로 노린다. 아무도 노릴 수 없으면 좀비는 선다', () => {
    const flows = [];
    const fakeNav = { flowField: (src) => { flows.push(src.map((p) => [p.x, p.z])); return true; }, flowStep: () => null, randomPoint: () => null, nearestWalkable: () => null };
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], nav: fakeNav });
    pos.p1 = [0, 0, 0];
    pos.p2 = [30, 0, 0];
    runUntil(d, () => alive(d).length >= 3, 10000);
    const three = alive(d).slice(0, 3);
    // 때리지는 않게(휘두르는 동안은 서 있으므로) 하고 p1 바로 옆에 둔다
    three.forEach((Z, i) => { Z.state = 'move'; Z.attackReady = Infinity; Z.body.pos[0] = 1.2; Z.body.pos[1] = 0; Z.body.pos[2] = i - 1; Z.targetAt = 0; });
    step(d, 2);
    assert.deepEqual(three.map((Z) => Z.target), ['p1', 'p1', 'p1'], '가까운 p1을 노린다');
    // 레벨업: 둘 다 제안을 받고 p2만 바로 고른다 → p1만 고르는 중(바로 옆에 있어도 노리지 않는다)
    d.internals.addXp(xpNeed(1));
    d.cardAction('p2', 'pick', P('p2').offer.cards[0]);
    assert.ok(P('p1').offer && !P('p2').offer);
    flows.length = 0;
    step(d);
    assert.deepEqual(three.map((Z) => Z.target), ['p2', 'p2', 'p2'], '노리던 p1이 고르기 시작하면 바로 p2로 바꾼다');
    assert.ok(flows.length >= 1, '고르기가 바뀌면 흐름장을 바로 다시 만든다');
    assert.deepEqual(flows[flows.length - 1], [[30, 0]], '흐름장 출발점은 고르지 않는 p2뿐');
    step(d, 10);
    assert.ok(three.every((Z) => Z.target === 'p2' && Z.body.pos[0] > 1.5), '좀비가 p2 쪽으로 간다');
    // p1이 다 고르면 다시 노린다
    d.cardAction('p1', 'pick', P('p1').offer.cards[0]);
    flows.length = 0;
    step(d, 20);
    assert.deepEqual(flows[0].map((p) => p[0]).sort((a, b) => a - b), [0, 30], '다 고른 p1이 흐름장 출발점으로 돌아온다');
    assert.deepEqual(three.map((Z) => Z.target), ['p1', 'p1', 'p1'], '다 고른 p1을 다시 노린다');
    // 둘 다 고르는 중이면 아무도 노리지 않고 제자리에 선다
    d.internals.addXp(xpNeed(2));
    assert.ok(P('p1').offer && P('p2').offer);
    step(d);
    const at = three.map((Z) => Z.body.pos.slice());
    step(d, 15);
    assert.deepEqual(three.map((Z) => Z.target), [null, null, null]);
    assert.deepEqual(three.map((Z) => Z.body.pos), at, '노릴 사람이 없으면 선다');
  });

  test('무적인 사람(고르는 중)에게는 보스의 비명·연쇄 번개가 닿지 않는다', () => {
    for (const [bossId, skill] of [['banshee', 'scream'], ['volt', 'chain']]) {
      const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'] });
      pos.p1 = [0, 0, 0];
      pos.p2 = [3, 0, 0];
      d.internals.addXp(xpNeed(1));
      d.cardAction('p2', 'pick', P('p2').offer.cards[0]);
      runUntil(d, () => d.internals.S.clock > P('p2').invulnUntil + 100, 4000);   // p2의 고른 뒤 무적이 끝날 때까지
      assert.ok(P('p1').offer && !P('p2').offer);
      const hp1 = P('p1').hp, hp2 = P('p2').hp;
      const Z = bossAt(d, bossId, [0, 0, 6], skill);
      const si = Z.boss.skills.findIndex((s) => s.kind === skill);
      // 스킬을 쓰기 시작하면 다시 쓸 시각이 정해지고, 다 쓰면 Z.skill이 빈다
      const ev = runUntil(d, () => !Z.skill && Z.skillReady[si] > 0 && Number.isFinite(Z.skillReady[si]), 3000);
      assert.ok(!Z.skill && Number.isFinite(Z.skillReady[si]), `${bossId}: ${skill}을 썼다`);
      if (skill === 'scream') {
        const slows = ev.filter((e) => e.type === 'slow').map((e) => e.id);
        assert.deepEqual(slows, ['p2'], '비명은 고르는 사람을 느리게 하지 않는다');
      } else {
        const fired = d.internals.S.nextProj;
        for (let i = 0; i < 60 && boltsOf(d).length; i++) step(d);
        assert.equal(d.internals.S.nextProj, fired, '번개는 무적인 p1에게 튀지 않았다');
        assert.equal(P('p1').hp, hp1);
        assert.ok(P('p2').hp < hp2);
      }
    }
  });
});

describe('맞은 뒤 무적', () => {
  test('한 번 맞으면 0.1초 동안 다른 피해를 받지 않는다(한꺼번에 맞아도 한 번)', () => {
    assert.equal(HORDE.hitInvulnMs, 100);
    const { d, pos, P } = makeFlat();
    const p = P('p1');
    spitAt(d, pos.p1, 10);
    spitAt(d, pos.p1, 10);
    step(d);
    assert.equal(p.hp, 90, '같은 순간 두 발은 한 번만');
    const t0 = d.internals.S.clock;
    assert.ok(near(p.hitUntil, t0 + 100));
    step(d);
    spitAt(d, pos.p1, 10);
    step(d);                       // 약 67 ms 뒤
    assert.equal(p.hp, 90, '0.1초 안의 두 번째 피해는 들어가지 않는다');
    step(d);
    spitAt(d, pos.p1, 10);
    step(d);                       // 약 133 ms 뒤
    assert.equal(p.hp, 80, '0.1초가 지나면 다시 맞는다');
  });

  test('반사 신경 증강만큼 늘고, 피한 공격은 무적을 만들지 않으며, 보호막이 막아도 무적은 시작된다', () => {
    const { d, pos, P } = makeFlat();
    const p = P('p1');
    p.cards = ['reflex1'];
    p.perks = computePerks(p.cards);
    spitAt(d, pos.p1, 10);
    step(d);
    const t0 = d.internals.S.clock;
    assert.equal(p.hp, 90);
    assert.ok(near(p.hitUntil, t0 + 100 + 200), '기본 0.1초 + 0.2초');
    step(d, 5);
    spitAt(d, pos.p1, 10);
    step(d);                       // 약 200 ms 뒤: 증강이 없으면 맞았을 때(0.3초 무적 안)
    assert.equal(p.hp, 90, '반사 신경으로 늘어난 무적');
    step(d, 5);
    spitAt(d, pos.p1, 10);
    step(d);                       // 약 400 ms 뒤
    assert.equal(p.hp, 80);
    // 피하면(회피) 무적이 생기지 않는다
    const { d: d2, pos: pos2, P: P2 } = makeFlat();
    const q = P2('p1');
    q.perks.dodge = 5;                 // 상한 90%: 열에 한 번쯤은 맞는다
    let dodged = 0, landed = 0;
    for (let i = 0; i < 300; i++) {
      q.hp = 100; q.hitUntil = 0;
      spitAt(d2, pos2.p1, 10);
      step(d2);
      if (q.hp === 100) { dodged++; assert.equal(q.hitUntil, 0, '피한 공격은 무적을 만들지 않는다'); } else landed++;
    }
    assert.ok(landed >= 10 && landed <= 60, `회피 상한 90%: 300번 중 ${landed}번 맞음`);
    // 광역 공격(폭발)은 회피로 피하지 못한다
    for (let i = 0; i < 30; i++) {
      q.hp = 100; q.hitUntil = 0;
      spitAt(d2, pos2.p1, 0);
      d2.internals.projectiles.at(-1).blast = { r: 3, dmg: 10 };
      step(d2);
      assert.ok(q.hp < 100, `폭발은 회피 90%여도 맞는다 (${i}번째)`);
    }
    q.perks.dodge = 0;
    q.hp = 100; q.hitUntil = 0;
    spitAt(d2, pos2.p1, 10);
    step(d2);
    assert.equal(q.hp, 90, '회피가 없으면 맞는다');
    // 받는 피해 감소는 90%까지(방탄복을 아무리 쌓아도 10%는 들어온다)
    q.perks.armor = 5;
    q.hp = 100; q.hitUntil = 0;
    spitAt(d2, pos2.p1, 100);
    step(d2);
    assert.equal(q.hp, 90, '피해 100 → 10');
    q.perks.armor = 0;
    // 보호막이 막아도 무적은 시작된다
    const { d: d3, pos: pos3, P: P3 } = makeFlat();
    const s = P3('p1');
    s.shield = 50;
    spitAt(d3, pos3.p1, 10);
    step(d3);
    assert.deepEqual([s.hp, s.shield], [100, 40]);
    assert.ok(s.hitUntil > d3.internals.S.clock);
    spitAt(d3, pos3.p1, 10);
    step(d3);
    assert.equal(s.shield, 40, '보호막도 무적 동안은 깎이지 않는다');
  });
});

describe('밀려남', () => {
  test('좀비에게 맞으면 좀비 반대쪽으로 밀려나고, 스냅샷 줄에 0.4초 동안 실린다', () => {
    const { d, pos, P } = makeFlat();
    runUntil(d, () => alive(d).length >= 1, 5000);
    const Z = alive(d)[0];
    swing(d, Z, [pos.p1[0] + 1, 0, pos.p1[2]]);
    step(d);
    const p = P('p1');
    assert.ok(p.hp < 100, '맞았다');
    assert.equal(p.knockSeq, 1);
    assert.ok(near(Z.scale, 1));
    assert.ok(near(p.knockV[0], -HORDE.knockSpeed) && near(p.knockV[1], HORDE.knockUp) && near(p.knockV[2], 0), `${p.knockV}`);
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    const me = v.players.find((x) => x.id === 'p1');
    assert.equal(me.knock.seq, 1);
    assert.deepEqual(me.knock.v, [-4.2, 2, 0]);
    assert.ok(me.knock.ago >= 0 && me.knock.ago < HORDE.knockKeepMs);
    step(d, Math.ceil(HORDE.knockKeepMs / STEP) + 1);
    assert.equal(applyHordeSnapshot(d.snapshot()).players[0].knock, null, '0.4초가 지나면 싣지 않는다');
    // 다음에 맞으면 번호가 오른다(화면은 번호가 바뀔 때 한 번만 민다)
    swing(d, Z, [pos.p1[0], 0, pos.p1[2] - 1]);
    step(d);
    assert.equal(p.knockSeq, 2);
    assert.ok(near(p.knockV[2], HORDE.knockSpeed) && near(p.knockV[0], 0), '이번에는 +z 쪽으로');
  });

  test('침(투사체)은 날아온 쪽 반대로 조금(0.6배), 폭발(화약통·폭발 좀비)은 터진 자리 반대로 크게(1.5배) 민다', () => {
    const { d, pos, P } = makeFlat();
    spitAt(d, pos.p1, 5, [-6, 0, 0]);   // +x 쪽에서 날아온다
    step(d);
    const p = P('p1');
    assert.equal(p.hp, 95);
    assert.ok(near(p.knockV[0], -HORDE.knockSpeed * 0.6) && near(p.knockV[1], HORDE.knockUp * 0.6) && near(p.knockV[2], 0), `${p.knockV}`);
    // 화약통: 사람 0.5 m 옆(+x)에서 터진다
    const { d: d2, pos: pos2, P: P2 } = makeFlat();
    d2.internals.projectiles.push({
      id: ++spitSeq, kind: 3, pos: [pos2.p1[0] + 0.5, 1, pos2.p1[2]], vel: [0, 0, 0], arc: false, dmg: 0,
      blast: { r: 3.6, dmg: 20 }, pool: null, slow: null, born: d2.internals.S.clock, life: 4000
    });
    step(d2);
    const q = P2('p1');
    assert.ok(q.hp < 100, '폭발에 맞았다');
    assert.ok(near(q.knockV[0], -HORDE.knockSpeed * 1.5) && near(q.knockV[1], HORDE.knockUp) && near(q.knockV[2], 0), `${q.knockV}`);
  });

  test('부동자세 증강이 있으면 맞아 밀려나는 속도가 90% 줄어든다(피해는 그대로)', () => {
    const { d, pos, P } = makeFlat();
    runUntil(d, () => alive(d).length >= 1, 5000);
    const p = P('p1');
    p.cards = ['anchor'];
    p.perks = computePerks(p.cards);
    assert.equal(p.perks.knockResist, 0.9);
    swing(d, alive(d)[0], [pos.p1[0] + 1, 0, pos.p1[2]]);
    step(d);
    assert.ok(p.hp < 100, '피해는 받는다');
    assert.equal(p.knockSeq, 1);
    assert.ok(near(p.knockV[0], -HORDE.knockSpeed * 0.1) && near(p.knockV[1], HORDE.knockUp * 0.1) && near(p.knockV[2], 0), `${p.knockV}`);
  });

  test('보스의 밀치기(내려찍기)는 무적이면 없고, 부동자세 증강이 있으면 10%만 민다', () => {
    const run = (setup) => {
      const { d, pos, P } = makeFlat();
      const p = P('p1');
      setup(p, d);
      bossAt(d, 'butcher', [pos.p1[0] + 3, 0, pos.p1[2]], 'slam');
      const hp = p.hp;
      const ev = runUntil(d, () => d.internals.fxList.some((f) => f.kind === 'slam'), 3000);
      assert.ok(d.internals.fxList.some((f) => f.kind === 'slam'), '내려찍었다');
      return { knock: ev.find((e) => e.type === 'knock' && e.id === 'p1'), hurt: p.hp < hp };
    };
    const plain = run(() => {});
    assert.ok(plain.knock && plain.hurt, '보통은 맞고 밀려난다');
    assert.ok(plain.knock.v[0] < 0, '보스 반대쪽으로');
    const anchored = run((p) => { p.cards = ['anchor']; p.perks = computePerks(p.cards); });
    assert.ok(anchored.knock && anchored.hurt, '부동자세: 맞고 조금 밀린다');
    assert.ok(near(anchored.knock.v[0], plain.knock.v[0] * 0.1, 0.02) && near(anchored.knock.v[1], plain.knock.v[1] * 0.1, 0.02), `${anchored.knock.v} vs ${plain.knock.v}`);
    const shielded = run((p, d) => { p.invulnUntil = d.internals.S.clock + 60000; });
    assert.ok(!shielded.knock && !shielded.hurt, '무적: 맞지도 밀리지도 않는다');
  });
});

describe('러너 뛰어오르기', () => {
  test('사람이 걸어서 못 닿는 높은 벽(4.5 m) 위에 있으면 러너가 벽 앞에서 막힌 뒤 그 위로 뛰어올라 때린다. 워커는 못 오른다', () => {
    // 바닥과 동서로 긴 벽(높이 4.5 m, 두께 0.4 m, z −0.2~0.2). 사람은 벽 위에 선다
    const world = createWorld([makeBox(-40, -1, -40, 40, 0, 40), makeBox(-20, 0, -0.2, 20, 4.5, 0.2)]);
    const run = (type) => {
      const { d, pos, P } = makeFlat({ startStage: 3, world });
      const S = d.internals.S;
      pos.p1 = [0, 4.5, 0];
      P('p1').hp = P('p1').maxHp = 1e6;
      S.queue.length = 0; S.queue.push({ type }); S.spawnAt = 0;
      step(d);
      S.spawnAt = Infinity;
      const Z = alive(d).find((z) => z.t?.id === type);
      Z.state = 'move'; Z.body.pos[0] = 0; Z.body.pos[1] = 0; Z.body.pos[2] = 4;
      let top = 0, hopped = false;
      for (let i = 0; i < Math.ceil(6000 / STEP); i++) { step(d); top = Math.max(top, Z.body.pos[1]); hopped ||= !!Z.hop; }
      return { Z, top, hopped, hurt: P('p1').hp < 1e6 };
    };
    const r = run('runner');
    assert.ok(r.hopped, '러너가 뛰었다');
    assert.ok(Math.abs(r.Z.body.pos[1] - 4.5) < 0.05, `벽 위에 내려섰다 ${r.Z.body.pos[1].toFixed(2)}`);
    assert.ok(r.hurt, '올라가서 때린다');
    const w = run('walker');
    assert.ok(!w.hopped && w.top < 1.5 && !w.hurt, `워커는 못 오른다 ${w.top.toFixed(2)}`);
  });
});

describe('공중 자폭 새', () => {
  test('10의 배수 스테이지에만 나오고(10 1마리, 20 2마리, 30 3마리 …, 사이 스테이지는 없음), 스테이지 안에 간격을 두고 나온다. 섞어 뽑지 않는다', () => {
    assert.deepEqual([9, 10, 11, 19, 20, 21, 30, 35, 100].map((s) => birdsPerStage(s)), [0, 1, 0, 0, 2, 0, 3, 0, 10]);
    assert.deepEqual(birdTimes(15), [], '사이 스테이지에는 나오지 않는다');
    assert.deepEqual(birdTimes(10), [HORDE.birdFirstMs]);
    assert.deepEqual(birdTimes(20), [HORDE.birdFirstMs, HORDE.birdFirstMs + HORDE.birdGapMs]);
    const many = birdTimes(100);
    assert.equal(many.length, 10);
    assert.ok(many.every((t, i) => !i || t - many[i - 1] >= HORDE.birdGapMinMs), '간격을 둔다');
    assert.ok(many[9] <= HORDE.stageMs - HORDE.birdEndMs + 1e-6, `스테이지가 끝나기 전에 다 나온다 ${many[9]}`);
    for (const s of [10, 20, 50]) assert.ok(!zombieMix(s).some((m) => m.type.id === 'bird'), `${s}: 섞어 뽑지 않는다`);
  });

  test('나올 시각에 인원과 상관없이 한 마리가 가장 높은 곳의 사람을 노리고, 닿으면 터져 크게 날려 보낸다(부동자세는 90% 덜)', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2', 'p3'], startStage: 10 });
    const S = d.internals.S;
    pos.p2 = [4, 3.1, 0];   // p2만 높은 곳(버스 지붕 높이)
    const birds = () => [...d.internals.zombies.values()].filter((z) => z.t?.id === 'bird');
    runUntil(d, () => birds().length > 0, HORDE.birdFirstMs + 1000);
    assert.equal(birds().length, 1, '세 명이어도 한 마리');
    const top = birds()[0];
    assert.equal(top.prey, 'p2', '가장 높은 곳의 사람');
    // 노리던 사람이 쓰러지면 그때 가장 높은 곳의 사람을 다시 노린다
    pos.p3 = [8, 1.2, 0];
    P('p2').alive = false;
    step(d);
    assert.equal(top.prey, 'p3');
    assert.notEqual(top.state, 'dead');
    top.hp = 0; top.state = 'dead';
    P('p3').alive = false;   // 이제 p1 혼자: 다음 새는 p1을 노린다
    S.birdAt = [S.clock];
    step(d);
    const B = birds().find((z) => z.state !== 'dead');
    assert.equal(B.prey, 'p1');
    assert.equal(B.state, 'move', '땅에서 솟지 않고 바로 난다');
    // 사람 가까이 위쪽에 옮겨 둔다(시험장의 좀비 문은 400 m 밖)
    B.body.pos[0] = 10; B.body.pos[1] = 5; B.body.pos[2] = 0;
    const p = P('p1');
    const hp = p.hp;
    runUntil(d, () => B.state === 'dead', 5000);
    assert.equal(B.state, 'dead', '닿아서 터졌다');
    assert.ok(d.internals.fxList.some((f) => f.kind === 'blast'), '폭발');
    const k = ZOMBIE_TYPES.bird.kamikaze;
    assert.ok(p.hp < hp && hp - p.hp <= Math.ceil(k.dmg * dmgMul(10)), `작은 피해 ${hp - p.hp}`);
    assert.ok(near(Math.hypot(p.knockV[0], p.knockV[2]), k.push, 1e-6) && near(p.knockV[1], k.up), `크게 날아간다 ${p.knockV}`);
    assert.equal(S.killedStage, 0, '스스로 터진 새는 처치로 세지 않는다');

    // 부동자세: 같은 폭발에 10%만 날아간다
    const { d: d2, P: P2 } = makeFlat({ startStage: 10 });
    const q = P2('p1');
    q.cards = ['anchor']; q.perks = computePerks(q.cards);
    runUntil(d2, () => [...d2.internals.zombies.values()].some((z) => z.t?.id === 'bird'), HORDE.birdFirstMs + 1000);
    const B2 = [...d2.internals.zombies.values()].find((z) => z.t?.id === 'bird');
    B2.body.pos[0] = 10; B2.body.pos[1] = 5; B2.body.pos[2] = 0;
    runUntil(d2, () => B2.state === 'dead', 5000);
    assert.ok(near(Math.hypot(q.knockV[0], q.knockV[2]), k.push * 0.1, 1e-6) && near(q.knockV[1], k.up * 0.1), `${q.knockV}`);
  });

  test('새는 남은 좀비 수·클리어에 들지 않는다: 다른 좀비를 다 잡으면 새가 살아 있어도 클리어하고 새는 사라진다. 노릴 사람이 아무도 없으면 사라진다', () => {
    const { d } = makeFlat({ startStage: 10 });
    const S = d.internals.S;
    runUntil(d, () => [...d.internals.zombies.values()].some((z) => z.t?.id === 'bird'), HORDE.birdFirstMs + 1000);
    const B = [...d.internals.zombies.values()].find((z) => z.t?.id === 'bird');
    assert.equal(d.snapshot().left, S.queue.length + alive(d).filter((z) => z !== B).length, '남은 좀비 수에 새가 없다');
    S.queue.length = 0;
    for (const Z of alive(d)) if (Z !== B) { Z.hp = 0; Z.state = 'dead'; Z.deadAt = S.clock; }   // 새를 빼고 모두 쓰러진 상태로
    const ev = step(d);
    assert.ok(ev.some((e) => e.type === 'clear' && e.stage === 10), '새가 살아 있어도 클리어');
    assert.equal(B.state, 'dead', '스테이지가 넘어가면 새는 사라진다');
    assert.equal(S.stage, 11);

    // 혼자인데 쓰러지면 다시 노릴 사람이 없어 터지지 않고 사라진다
    const { d: d2, P: P2 } = makeFlat({ startStage: 10 });
    runUntil(d2, () => [...d2.internals.zombies.values()].some((z) => z.t?.id === 'bird'), HORDE.birdFirstMs + 1000);
    const B2 = [...d2.internals.zombies.values()].find((z) => z.t?.id === 'bird');
    P2('p1').alive = false;
    step(d2);
    assert.equal(B2.state, 'dead');
    assert.ok(!d2.internals.fxList.some((f) => f.kind === 'blast'), '터지지 않는다');
  });
});

describe('원거리 적: 한 발 쏘고 무작위 방향으로 돌아다니다 쿨타임이 끝나면 다시 쏜다', () => {
  test('산성 좀비는 쏜 뒤 쿨타임 동안 다시 쏘지 않고 돌아다니며, 쿨타임이 끝나면 다시 쏜다', () => {
    const { d } = makeFlat({ startStage: 11 });
    const S = d.internals.S;
    S.queue.length = 0; S.queue.push({ type: 'spitter' }); S.spawnAt = 0;
    step(d);
    S.spawnAt = Infinity;
    const Z = alive(d).find((z) => z.t?.id === 'spitter');
    Z.state = 'move'; Z.body.pos[0] = 10; Z.body.pos[2] = 0; Z.rangedAt = 0;
    const spits = () => d.internals.projectiles.filter((q) => q.kind === PROJECTILE_KINDS.spit).length;
    let shots = 0, firstAt = null, from = null, moved = 0, second = null;
    for (let i = 0; i < Math.ceil(12000 / STEP) && second == null; i++) {
      const before = spits();
      step(d);
      if (spits() > before) {
        shots++;
        if (shots === 1) { firstAt = S.clock; from = Z.body.pos.slice(); } else second = S.clock;
      }
      if (from && shots === 1) moved = Math.max(moved, Math.hypot(Z.body.pos[0] - from[0], Z.body.pos[2] - from[2]));
    }
    assert.ok(firstAt != null && second != null, '두 번 쏜다');
    assert.ok(second - firstAt >= ZOMBIE_TYPES.spitter.ranged.every * 0.8 - STEP, `쿨타임 동안은 쏘지 않는다 ${second - firstAt} ms`);
    assert.ok(moved > 2, `쏜 뒤 돌아다닌다 ${moved.toFixed(2)} m`);
  });
});

describe('폭격 하피(날아다니는 보스)', () => {
  test('공중에 떠서 날고, 닿은 자리에서 터지는 미사일을 쏜다', () => {
    const { d, P } = makeFlat({ startStage: 3 });
    const S = d.internals.S;
    S.queue.length = 0; S.spawnAt = Infinity;
    const p = P('p1');
    p.hp = p.maxHp = 1e6;
    const Z = bossAt(d, 'harpy', [0, 0, 20], null);
    assert.ok(Z.fly, '날아다니는 보스');
    Z.rangedAt = Infinity;
    step(d, 60);
    assert.ok(Z.body.pos[1] > 3, `공중에 뜬다 ${Z.body.pos[1].toFixed(2)}`);
    Z.rangedAt = 0;
    let missile = null;
    for (let i = 0; i < 60 && !missile; i++) { step(d); missile = d.internals.projectiles.find((q) => q.kind === PROJECTILE_KINDS.missile); }
    assert.ok(missile && missile.blast && missile.blast.r === 3.2 && missile.boss && !missile.arc, '곧게 나는 폭발 미사일');
    const hp = p.hp;
    runUntil(d, () => !d.internals.projectiles.includes(missile), 4000);
    assert.ok(p.hp < hp, '미사일 폭발에 맞았다');
  });
});

describe('동료 살리기(멀티)', () => {
  test('쓰러진 자리에서 동료가 3초 동안 상호작용 키(E)를 누르면 체력 10 · 2초 무적으로 그 자리에서 일어난다(살린 사람 쪽을 본다)', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'] });
    const ev0 = knockDown(d, pos, 'p2');
    assert.ok(ev0.some((e) => e.type === 'down' && e.id === 'p2'));
    assert.deepEqual(P('p2').downPos, [4, 0, 0]);
    delete pos.p2;
    let v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.deepEqual(v.players.find((x) => x.id === 'p2').down, { pos: [4, 0, 0], progress: 0, by: null });
    assert.equal(v.players.find((x) => x.id === 'p1').down, null, '산 사람은 쓰러진 자리가 없다');
    // 몸 옆에서 누르기 시작(시작할 때는 이벤트가 없다)
    pos.p1 = [5, 0, 0];
    assert.deepEqual(d.reviveAction('p1', 'p2', true), []);
    assert.equal(d.internals.revives.get('p2').by, 'p1');
    let half = null;
    const ev = holdRevive(d, 'p1', 'p2', 2900, (t) => { if (!half && t >= 1500) half = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot()))); });
    assert.ok(!ev.some((e) => e.type === 'revive'), '3초가 되기 전에는 일어나지 않는다');
    assert.equal(P('p2').alive, false);
    const hd = half.players.find((x) => x.id === 'p2').down;
    assert.equal(hd.by, 'p1');
    assert.ok(Math.abs(hd.progress - 0.5) < 0.03, `진행 ${hd.progress}`);
    const ev2 = holdRevive(d, 'p1', 'p2', 200);
    const sp = ev2.find((e) => e.type === 'spawn' && e.id === 'p2');
    assert.ok(sp, '일어남');
    assert.deepEqual([sp.revive, sp.by, sp.hp, sp.maxHp], [true, 'p1', HORDE.reviveHp, 100]);
    assert.deepEqual([sp.spawn.x, sp.spawn.y, sp.spawn.z], [4, 0, 0]);
    assert.ok(Math.abs(sp.spawn.rotY - Math.atan2(-(5 - 4), -(0 - 0))) < 0.002, `살린 사람 쪽을 본다 ${sp.spawn.rotY}`);
    assert.ok(ev2.some((e) => e.type === 'revive' && e.id === 'p2' && e.by === 'p1'));
    const p2 = P('p2');
    assert.deepEqual([p2.alive, p2.hp, p2.downPos], [true, 10, null]);
    assert.deepEqual(p2.pos, [4, 0, 0]);
    const inv = p2.invulnUntil - d.internals.S.clock;
    assert.ok(inv > 1800 && inv <= HORDE.reviveInvulnMs, `무적 ${inv}ms`);
    assert.equal(d.internals.revives.size, 0);
    v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    const vp2 = v.players.find((x) => x.id === 'p2');
    assert.deepEqual([vp2.alive, vp2.down, vp2.invuln], [true, null, true]);
    // 2초 무적이 끝나면 다시 맞는다
    spitAt(d, p2.pos, 5);
    step(d);
    assert.equal(p2.hp, 10, '살아난 직후 무적');
    runUntil(d, () => d.internals.S.clock > p2.invulnUntil, 2500);
    spitAt(d, p2.pos, 5);
    step(d);
    assert.equal(p2.hp, 5);
  });

  test('살리기가 끊기는 경우: 멀어짐 · 손을 뗌 · 신호가 0.9초 넘게 끊김 · 살리는 사람이 증강을 고름·쓰러짐·나감', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2', 'p3'] });
    knockDown(d, pos, 'p2');
    delete pos.p2;
    pos.p1 = [5, 0, 0];
    const R = d.internals.revives;
    // 멀어지면 끊긴다
    d.reviveAction('p1', 'p2', true);
    step(d, 3);
    assert.ok(R.get('p2').ms > 0);
    pos.p1 = [9, 0, 0];
    step(d);
    assert.equal(R.size, 0, '멀어지면 끊긴다');
    assert.equal(d.reviveAction('p1', 'p2', true)[0].reason, 'far');
    // 손을 떼면 끊긴다
    pos.p1 = [5, 0, 0];
    d.reviveAction('p1', 'p2', true);
    assert.deepEqual(d.reviveAction('p1', 'p2', false), []);
    assert.equal(R.size, 0, '손을 떼면 끊긴다');
    // 신호가 0.9초 넘게 안 오면 끊긴다
    d.reviveAction('p1', 'p2', true);
    step(d, 25);
    assert.equal(R.size, 1, '0.83초는 버틴다');
    step(d, 4);
    assert.equal(R.size, 0, '0.97초 동안 신호가 없으면 끊긴다');
    // 살리는 사람이 증강을 고르기 시작하면 끊기고, 고르는 동안은 시작할 수 없다
    d.reviveAction('p1', 'p2', true);
    d.internals.addXp(xpNeed(d.internals.S.level));
    step(d);
    assert.equal(R.size, 0, '고르기 시작하면 끊긴다');
    assert.equal(d.reviveAction('p1', 'p2', true)[0].reason, 'picking');
    d.cardAction('p1', 'pick', P('p1').offer.cards[0]);
    if (P('p3').offer) d.cardAction('p3', 'pick', P('p3').offer.cards[0]);
    // 살리는 사람이 쓰러지면 끊긴다(고른 뒤 무적이 끝난 다음)
    runUntil(d, () => d.internals.S.clock > P('p1').invulnUntil + 50, 4000);
    d.reviveAction('p1', 'p2', true);
    assert.equal(R.size, 1);
    knockDown(d, pos, 'p1');
    assert.equal(P('p1').alive, false);
    assert.equal(R.size, 0, '살리는 사람이 쓰러지면 끊긴다');
    // 나간 사람: 살리던 것도 살려지던 것도 끝
    pos.p3 = [6, 0, 0];
    d.reviveAction('p3', 'p2', true);
    assert.equal(R.get('p2').by, 'p3');
    d.removePlayer('p2');
    assert.equal(R.size, 0, '쓰러진 사람이 나가면 끝');
    assert.equal(P('p2').downPos, null);
    assert.equal(d.reviveAction('p3', 'p2', true)[0].reason, 'no_target');
    d.reviveAction('p3', 'p1', true);
    assert.equal(R.size, 1);
    d.addPlayer({ id: 'p4', name: 'P4' });
    d.removePlayer('p3');
    assert.equal(R.size, 0, '살리던 사람이 나가면 끝');
  });

  test('거절: 다른 사람이 살리는 중(busy) · 자기 자신 · 산 사람 · 쓰러진 사람이 살리기 · 모르는 사람. 한 사람은 한 명만 살린다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2', 'p3', 'p4'] });
    knockDown(d, pos, 'p2');
    knockDown(d, pos, 'p3');
    delete pos.p2;
    delete pos.p3;
    pos.p1 = [6, 0, 0];   // 두 몸(4, 0, 0)·(8, 0, 0) 사이
    pos.p4 = [6, 0, 1];
    const R = d.internals.revives;
    assert.deepEqual(d.reviveAction('p1', 'p2', true), []);
    assert.equal(d.reviveAction('p4', 'p2', true)[0].reason, 'busy', '다른 사람이 살리는 중');
    assert.deepEqual(d.reviveAction('p1', 'p2', true), [], '같은 사람이 다시 보내면 이어 간다');
    assert.equal(d.reviveAction('p1', 'p1', true)[0].reason, 'no_target');
    assert.equal(d.reviveAction('p1', 'p4', true)[0].reason, 'not_down');
    assert.equal(d.reviveAction('p2', 'p3', true)[0].reason, 'dead');
    assert.equal(d.reviveAction('p1', 'nobody', true)[0].reason, 'no_target');
    assert.equal(d.reviveAction('ghost', 'p2', true)[0].reason, 'dead');
    // 다른 사람으로 옮기면 앞의 것은 끊긴다
    step(d, 3);
    assert.deepEqual(d.reviveAction('p1', 'p3', true), []);
    assert.deepEqual([...R.keys()], ['p3']);
    assert.equal(R.get('p3').ms, 0);
    // 앞사람이 손을 떼면 다른 사람이 이어받을 수 있다
    assert.deepEqual(d.reviveAction('p4', 'p2', true), []);
    assert.equal(R.get('p2').by, 'p4');
    assert.equal(R.size, 2, '서로 다른 두 사람을 동시에 살릴 수 있다');
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.equal(v.players.find((x) => x.id === 'p2').down.by, 'p4');
    assert.equal(v.players.find((x) => x.id === 'p3').down.by, 'p1');
  });

  test('혼자(고르는 동안 멈춤)에는 살리기가 없다', () => {
    const { d, pos } = makeFlat({ ids: ['p1', 'p2'], rules: { pauseOnCards: true } });
    knockDown(d, pos, 'p2');
    pos.p1 = [5, 0, 0];
    assert.equal(d.reviveAction('p1', 'p2', true)[0].reason, 'solo');
    assert.equal(d.internals.revives.size, 0);
  });

  test('다음 스테이지가 되면 쓰러진 사람은 지금처럼 체력 50%로 일어나고, 하던 살리기는 끝난다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'] });
    knockDown(d, pos, 'p2');
    delete pos.p2;
    pos.p1 = [5, 0, 0];
    d.reviveAction('p1', 'p2', true);
    holdRevive(d, 'p1', 'p2', 1000);
    assert.equal(d.internals.revives.size, 1);
    d.internals.S.stageEnd = d.internals.S.clock;   // 스테이지 시간 끝
    const ev = step(d);
    assert.ok(ev.some((e) => e.type === 'timeup'));
    const sp = ev.find((e) => e.type === 'spawn' && e.id === 'p2');
    assert.ok(sp && !sp.revive, '다음 스테이지 부활');
    const p2 = P('p2');
    assert.equal(p2.alive, true);
    assert.equal(p2.hp, Math.round(p2.maxHp * HORDE.reviveHpFrac));
    assert.equal(p2.downPos, null);
    assert.equal(d.internals.revives.size, 0);
    assert.equal(d.stage, 2);
  });

  test('방장 이전: 쓰러진 자리는 스냅샷으로 이어지고 하던 살리기는 처음부터. 옛 스냅샷 줄(22칸)도 풀린다', () => {
    const { d, pos } = makeFlat({ ids: ['p1', 'p2'] });
    knockDown(d, pos, 'p2');
    delete pos.p2;
    pos.p1 = [5, 0, 0];
    d.reviveAction('p1', 'p2', true);
    holdRevive(d, 'p1', 'p2', 1200);
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const v = applyHordeSnapshot(snap);
    const down = v.players.find((x) => x.id === 'p2').down;
    assert.deepEqual(down.pos, [4, 0, 0]);
    assert.equal(down.by, 'p1');
    assert.ok(down.progress > 0.35 && down.progress < 0.45, `진행 ${down.progress}`);
    const r = restoreHorde(snap, {
      players: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }], world: null, nav: null, spawns: FAR_SPAWNS, getPositions: () => pos, rules: FLAT_RULES
    });
    assert.equal(r.phase, 'wave');
    assert.deepEqual(r.internals.players.get('p2').downPos, [4, 0, 0]);
    assert.equal(r.internals.players.get('p2').alive, false);
    assert.equal(r.internals.revives.size, 0, '하던 살리기는 이어받지 않는다');
    assert.deepEqual(r.reviveAction('p1', 'p2', true), []);
    const ev = holdRevive(r, 'p1', 'p2', 3100);
    assert.ok(ev.some((e) => e.type === 'revive' && e.id === 'p2' && e.by === 'p1'), '새 방장에서 처음부터 3초');
    // 옛 방장의 스냅샷(밀려남·쓰러진 자리 칸이 없다)
    const old = JSON.parse(JSON.stringify(snap));
    for (const row of old.p) row.length = 22;
    const ov = applyHordeSnapshot(old);
    assert.ok(ov.players.every((p) => p.knock === null && p.down === null));
    assert.equal(ov.players.length, 2);
  });

  test('전멸하면 끝나고 살리기도 없다', () => {
    const { d, pos } = makeFlat({ ids: ['p1', 'p2'] });
    knockDown(d, pos, 'p2');
    delete pos.p2;
    pos.p1 = [5, 0, 0];
    d.reviveAction('p1', 'p2', true);
    const ev = knockDown(d, pos, 'p1');
    assert.ok(ev.some((e) => e.type === 'over'));
    assert.equal(d.phase, 'over');
    assert.equal(d.internals.revives.size, 0);
    assert.equal(d.reviveAction('p1', 'p2', true)[0].reason, 'not_wave');
  });
});

describe('검기', () => {
  test('피해 공식: 우클릭 찌르기 검기는 칼 찌르기 피해(칼 증강 포함, 거리는 무관)', () => {
    const k0 = computePerks([]), k1 = computePerks(['blade1']);
    const dmg = (kind, k, dist = 12) => zombieHitDamage({ weaponId: 'ml_knife', part: 'body', dist, kind }, k, {}, {}).dmg;
    const stab = WEAPONS.ml_knife.melee.stab.damage;
    assert.equal(dmg('waveStab', k0), stab);
    assert.equal(dmg('stab', k0, 1), stab);
    assert.ok(near(dmg('waveStab', k1), stab * 1.2));
    assert.equal(zombieHitDamage({ weaponId: 'ml_katana', kind: 'waveStab' }, k0, {}, {}).dmg, WEAPONS.ml_katana.melee.stab.damage);
  });

  test('방장 판정: 증강이 없거나 총이면 거절, 검기 거리 + 여유 안은 칼과 같은 피해, 밖은 거절, 검기 하나에 한 마리', () => {
    assert.equal(HORDE.waveMaxHits, 1);
    const { d, P } = makeFlat();
    runUntil(d, () => alive(d).length >= 1, 5000);
    const Z = alive(d)[0];
    Z.hp = Z.maxHp = 100000;
    let lastHp = Z.hp;
    const took = () => { const n = lastHp - Z.hp; lastHp = Z.hp; return n; };
    let shot = 0;
    const claim = (o = {}) => d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ml_knife', part: 'body', dist: 5, kind: 'waveStab', count: 1, shotId: ++shot, ...o });
    const p = P('p1');
    assert.equal(claim()[0].reason, 'no_wave', '검기 증강이 없다');
    assert.equal(took(), 0);
    p.cards = ['wave4'];
    p.perks = computePerks(p.cards);
    assert.equal(claim({ kind: 'wave', dist: 2 })[0].reason, 'no_wave', '좌클릭 베기는 검기를 내지 않는다');
    assert.equal(took(), 0);
    assert.ok(!claim({ dist: 12 }).some((e) => e.type === 'reject'), '우클릭 찌르기 검기: 10 m + 여유 2.5 m 안');
    assert.equal(took(), WEAPONS.ml_knife.melee.stab.damage);
    assert.equal(claim({ dist: 13 })[0].reason, 'out_of_range');
    assert.equal(claim({ weaponId: 'ar_std' })[0].reason, 'no_wave', '총은 검기가 없다');
    assert.equal(took(), 0);
    // 칼의 보통 베기는 그대로(검기 거리를 받지 않는다)
    assert.ok(!claim({ kind: 'slash', dist: 3 }).some((e) => e.type === 'reject'));
    assert.equal(took(), WEAPONS.ml_knife.melee.slash.damage);
    assert.equal(claim({ kind: 'slash', dist: 8 })[0].reason, 'out_of_range');
    // 칼 증강이 붙는다
    p.cards = ['wave4', 'blade1'];
    p.perks = computePerks(p.cards);
    claim({ dist: 5 });
    assert.equal(took(), Math.round(WEAPONS.ml_knife.melee.stab.damage * 1.2));
    // 검기 하나(shotId)에 한 마리, 다른 검기는 따로 센다
    assert.ok(!claim({ shotId: 500 }).some((e) => e.type === 'reject'));
    assert.equal(claim({ shotId: 500 })[0].reason, 'wave_cap');
    assert.ok(!claim({ shotId: 501 }).some((e) => e.type === 'reject'));
    assert.equal(claim({ shotId: 501 })[0].reason, 'wave_cap');
  });
});

describe('카드 전용 주무기', () => {
  test('화염 방사기와 레일건은 해당 카드를 고른 사람만 맞힐 수 있다', () => {
    const { d, P } = makeFlat();
    runUntil(d, () => alive(d).length >= 1, 5000);
    const Z = alive(d)[0];
    Z.hp = Z.maxHp = 100000;
    const p = P('p1');
    const hit = (weaponId, shotId, { part = 'body', dist = 3, count = 1 } = {}) =>
      d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId, part, dist, kind: 'shot', count, shotId });
    assert.equal(hit('fl_horde', 1)[0].reason, 'bad_weapon');
    assert.equal(hit('rg_horde', 2)[0].reason, 'bad_weapon');
    p.cards = ['flameGun'];
    p.perks = computePerks(p.cards);
    assert.ok(!hit('fl_horde', 3).some((e) => e.type === 'reject'));
    assert.equal(Z.hp, 100000 - 20, '화염 한 갈래의 몸 피해');
    assert.equal(hit('rg_horde', 4)[0].reason, 'bad_weapon');
    p.cards.push('railGun');
    p.perks = computePerks(p.cards);
    assert.ok(!hit('rg_horde', 5).some((e) => e.type === 'reject'));
    assert.equal(Z.hp, 100000 - 20 - 700);
    hit('rg_horde', 6, { part: 'head' });
    assert.equal(Z.hp, 100000 - 20 - 700 - 1400);
    const heads = p.heads;
    for (const [i, part, dist] of [[7, 'head', 12], [8, 'legs', 3]]) {
      const before = Z.hp;
      hit('fl_horde', i, { part, dist, count: 5 });
      assert.equal(before - Z.hp, 100, '화염 5갈래는 부위·거리에 상관없이 총 피해 100');
    }
    p.perks = computePerks([...p.cards, 'head4']);
    const before = Z.hp;
    hit('fl_horde', 9, { part: 'head', dist: 10, count: 5 });
    assert.equal(before - Z.hp, 100, '화염은 헤드샷 증강으로 피해가 늘지 않는다');
    assert.equal(p.heads, heads, '화염은 머리에 맞아도 헤드샷으로 세지 않는다');
  });
});

describe('좀비 모드 무기 교체: 한 번 쓴 총은 남은 탄 그대로', () => {
  test('equipWith: 탄을 주면 그 탄으로, 안 주면 새 탄으로 칸을 바꾸고 든 칸이면 바로 꺼낸다', () => {
    const a = createArsenal({ primary: 'ar_std', secondary: 'pt_std', melee: 'ml_knife' });
    a.setMods({ reserve: HORDE.reserveMul, finiteMags: HORDE.premiumReserveMags });
    a.resetRound({ primary: 'ar_std', secondary: 'pt_std', melee: 'ml_knife' });
    assert.equal(a.getWeapon().id, 'ar_std');
    assert.ok(a.equipWith('ar_rapid'));
    assert.equal(a.getLoadout().primary, 'ar_rapid');
    const fresh = a.getAmmo('ar_rapid');
    assert.equal(fresh.mag, WEAPONS.ar_rapid.mag);
    assert.equal(fresh.reserve, hordeAmmo(WEAPONS.ar_rapid).reserve);
    assert.ok(a.equipWith('ar_std', { mag: 7, reserve: 33 }));
    assert.deepEqual([a.getAmmo('ar_std').mag, a.getAmmo('ar_std').reserve], [7, 33]);
    assert.ok(a.equipWith('ar_std', { mag: 999, reserve: 99999 }));
    assert.equal(a.getAmmo('ar_std').mag, WEAPONS.ar_std.mag, '최대를 넘지 않는다');
    assert.equal(a.getAmmo('ar_std').reserve, hordeAmmo(WEAPONS.ar_std).reserve);
    assert.ok(a.equipWith('ml_tanto'));
    assert.equal(a.getLoadout().melee, 'ml_tanto');
    assert.equal(a.equipWith('nope'), false);
  });
});

describe('좀비 전용 맵', () => {
  test('restarea·subway: 검사기 통과, 사람 스폰 4곳 이상, 좀비 문 4곳 이상이 사람에게서 16 m 밖', async () => {
    const realWarn = console.warn;
    console.warn = () => {};
    const maps = await import('../js/maps/index.js').finally(() => { console.warn = realWarn; });
    const { checkMap } = await import('../tools/check-maps.mjs');
    for (const id of ZOMBIE_MAP_IDS) {
      const data = maps.MAPS[id];
      assert.ok(isZombieMap(data), id);
      const r = checkMap(id, data);
      assert.deepEqual(r.errors, [], `${id}: ${r.errors.join(' | ')}`);
      assert.deepEqual(r.warnings, [], `${id}: ${r.warnings.join(' | ')}`);
      assert.ok(r.horde.people >= 4 && r.horde.gates >= 4, `${id} ${JSON.stringify(r.horde)}`);
      assert.ok(r.horde.nearest >= HORDE.spawnSafeM, `${id} 가장 가까운 문 ${r.horde.nearest} m`);
      assert.equal(r.los, 0, `${id}: 시작 자리에서 좀비 문이 보이지 않는다`);
      assert.deepEqual(data.modes, ['zombie']);
      assert.equal(data.horde.gates.length, data.spawns.charterer.length);
    }
    const openZombieMaps = ZOMBIE_MAP_IDS.filter((id) => !maps.MAINTENANCE_MAP_IDS.includes(id));
    assert.deepEqual(maps.mapsForMode('zombie').map((m) => m.id), openZombieMaps, '좀비 모드는 점검 중이 아닌 좀비 전용 맵만');
    for (const rs of ['classic', 'knife', 'sniper']) {
      assert.ok(!maps.mapsForRuleset(rs).some((m) => m.zombie), `${rs}: 다른 모드에는 좀비 전용 맵이 없다`);
    }
    assert.ok(!maps.mapsForMode('bomb').some((m) => m.zombie));
    assert.ok(!maps.mapsForMode('team', 'classic').some((m) => m.zombie));
    assert.ok(!isZombieMap(maps.MAPS.alley), '일반 맵은 좀비 전용이 아니다');
  });

  test('지하철 2층 천장은 구멍으로 하늘이 뚫리고(1층 천장은 그대로), 사람이 2층에 있으면 하늘을 나는 적은 구멍 위 하늘에서 내려온다', async () => {
    const { default: map } = await import('../js/maps/subway.js');
    const { raycastWorld } = await import('../js/engine/physics.js');
    const { hordeSky } = await import('../js/maps/collision.js');
    const world = buildCollision(map).world;
    const sky = hordeSky(map);
    assert.ok(sky && sky.holes.length >= 3, '하늘 입구');
    for (const h of sky.holes) {
      const x = (h.x0 + h.x1) / 2, z = (h.z0 + h.z1) / 2;
      assert.equal(raycastWorld(world, [x, 7, z], [0, 1, 0], 30), null, `2층 (${x}, ${z}) 위가 뚫렸다`);
    }
    const hit = raycastWorld(world, [-6, 1, 0], [0, 1, 0], 10);
    assert.ok(hit && Math.abs(1 + hit.dist - 5.6) < 0.05, '1층 승강장 천장(2층 바닥판)은 그대로');
    // 2층에 있으면 비행 좀비·자폭 새가 구멍 위 하늘에서, 1층에 있으면 좀비 문에서 나온다
    const inHole = (p) => sky.holes.some((h) => p[0] >= h.x0 && p[0] <= h.x1 && p[2] >= h.z0 && p[2] <= h.z1) && p[1] > sky.y;
    const { d, pos } = makeFlat({ startStage: 20, sky, gates: [{ x: 30, y: 0, z: 0 }, { x: -30, y: 0, z: 0 }, { x: 0, y: 0, z: 30 }, { x: 0, y: 0, z: -30 }] });
    const S = d.internals.S, zs = d.internals.zombies;
    const spawn = (spec) => {
      const before = new Set(zs.keys());
      if (spec.bird) S.birdAt = [S.clock]; else { S.queue.unshift(spec); S.spawnAt = 0; }
      step(d);
      return [...zs.values()].find((z) => !before.has(z.id) && (spec.bird ? z.t && z.t.id === 'bird' : z.t && z.t.id === spec.type));
    };
    pos.p1 = [0, 5.9, 0];
    for (const spec of [{ type: 'flyer' }, { bird: true }]) {
      const Z = spawn(spec);
      assert.ok(Z && inHole(Z.body.pos), `2층: ${JSON.stringify(spec)} ${Z && Z.body.pos.map((v) => v.toFixed(1))}`);
      assert.equal(Z.state, 'move', '하늘에서 곧장 움직인다');
    }
    const walker = spawn({ type: 'walker' });
    assert.ok(walker && !inHole(walker.body.pos), '걷는 좀비는 좀비 문에서');
    pos.p1 = [0, 0, 0];
    const low = spawn({ type: 'flyer' });
    assert.ok(low && !inHole(low.body.pos) && low.body.pos[1] < 3, '모두 1층이면 좀비 문에서');
  });

  test('휴게소 버스 사다리를 오르고 화장실 사다리에서는 옆으로 밀려도 떨어지지 않는다', async () => {
    const { default: map } = await import('../js/maps/restarea.js');
    const world = buildCollision(map).world;
    const roof = [17.5, 3.1, 18];
    const n = buildNavGrid(map);
    n.flowField([{ x: roof[0], y: roof[1], z: roof[2] }], 260);
    const climber = { pos: [17.2, 0, 14.1], vel: [0, 0, 0], onGround: true };
    let node = -1;
    for (let i = 0; i < 600 && !(climber.pos[1] >= 3.05 && climber.pos[2] >= 17.2); i++) {
      const step = n.flowStep({ x: climber.pos[0], y: climber.pos[1], z: climber.pos[2] }, node);
      if (step) node = step.node;
      const next = step?.next ?? { x: roof[0], z: roof[2] };
      const dx = next.x - climber.pos[0], dz = next.z - climber.pos[2];
      const length = Math.hypot(dx, dz) || 1;
      moveCharacter(world, climber, { x: dx / length * 3, z: dz / length * 3, jump: step?.next?.jump }, 1 / 60, { radius: 0.35, height: 1.8 });
    }
    assert.ok(climber.pos[1] >= 3.05 && climber.pos[2] >= 17.2, `버스 지붕까지 올라야 한다: ${climber.pos}`);

    const restroomRoof = [-28, 3.45, -9];
    n.flowField([{ x: restroomRoof[0], y: restroomRoof[1], z: restroomRoof[2] }], 260);
    const walker = { pos: [-22.6, 0, -13.5], vel: [0, 0, 0], onGround: true };
    node = -1;
    for (let i = 0; i < 600 && !(walker.pos[1] >= 3.4 && walker.pos[0] < -26); i++) {
      const step = n.flowStep({ x: walker.pos[0], y: walker.pos[1], z: walker.pos[2] }, node);
      if (step) node = step.node;
      const next = step?.next ?? { x: restroomRoof[0], z: restroomRoof[2] };
      const dx = next.x - walker.pos[0], dz = next.z - walker.pos[2];
      const length = Math.hypot(dx, dz) || 1;
      moveCharacter(world, walker, { x: dx / length * 2.5, z: dz / length * 2.5, jump: step?.next?.jump }, 1 / 60, { radius: 0.35, height: 1.8 });
    }
    assert.ok(walker.pos[1] >= 3.4 && walker.pos[0] < -26, `화장실 지붕까지 이어져야 한다: ${walker.pos}`);

    for (const push of [-3, 3]) {
      const zombie = { pos: [-24.5, 2.683333, -13], vel: [0, 0, 0], onGround: true };
      for (let i = 0; i < 60; i++) moveCharacter(world, zombie, { x: 0, z: push }, 1 / 60, { radius: 0.35, height: 1.8 });
      assert.ok(zombie.onGround && zombie.pos[1] > 2.5 && Math.abs(zombie.pos[2] + 13) < 1,
        `화장실 사다리에서 밀려도 난간 안에 남아야 한다: ${zombie.pos}`);
    }
  });

  test('좀비 전용 맵에서 방장 시뮬레이션이 돈다: 문(열차 맵은 선 열차 안)에서 나온 좀비가 사람에게 다가간다', async () => {
    const realWarn = console.warn;
    console.warn = () => {};
    const maps = await import('../js/maps/index.js').finally(() => { console.warn = realWarn; });
    for (const id of ZOMBIE_MAP_IDS) {
      const data = maps.MAPS[id];
      const c = buildCollision(data);
      const n = buildNavGrid(data);
      const pos = { p1: [c.spawns.owner[0].x, c.spawns.owner[0].y, c.spawns.owner[0].z] };
      const d = createHorde({ players: [{ id: 'p1', name: 'a' }], world: c.world, nav: n, spawns: c.spawns, gates: c.spawns.charterer, train: hordeTrain(data), seed: 5, getPositions: () => pos, rules: { prepMs: 200 } });
      d.start();
      runUntil(d, () => d.internals.zombies.size >= 6, 20000);
      // 걷는 거리(층이 다르면 곧은 거리가 줄지 않을 수 있다: 지하철은 1층 열차에서 나와 계단으로 2층에 오른다)
      const dist = () => {
        n.flowField([{ x: pos.p1[0], y: pos.p1[1], z: pos.p1[2] }], 400);
        return Math.min(...[...d.internals.zombies.values()].map((Z) => n.flowStep({ x: Z.body.pos[0], y: Z.body.pos[1], z: Z.body.pos[2] }, -1)?.dist ?? Infinity));
      };
      const d0 = dist();
      runUntil(d, () => false, 6000);
      assert.ok(dist() < d0 - 3, `${id}: 좀비가 다가온다 ${d0.toFixed(1)} → ${dist().toFixed(1)} m`);
    }
  });
});

describe('카드 고르기 입력 잠금: 쏘던 클릭·무기 키·재장전으로 잘못 고르지 않는다', () => {
  const clock = () => { const c = { t: 1000 }; c.now = () => c.t; return c; };

  test('잠금 시간은 처음 1초, 다시 뽑은 뒤 0.4초, 다시 뽑기는 R 0.5초 누르기', () => {
    assert.equal(CARD_ARM_MS, 1000);
    assert.ok(CARD_REARM_MS > 0 && CARD_REARM_MS < CARD_ARM_MS);
    assert.equal(REROLL_HOLD_MS, 500);
  });

  test('잠긴 동안의 클릭·숫자 키는 고르지 않고, 풀린 뒤 새로 누른 것만 고른다', () => {
    const c = clock();
    const g = createPickGate(c.now);
    g.arm(CARD_ARM_MS);
    assert.equal(g.armed(), false);
    g.press(); c.t += 50;
    assert.equal(g.clickOk(1), false, '카드가 뜨자마자 누른 클릭');
    assert.equal(g.keyOk(false), false, '카드가 뜨자마자 누른 숫자 키(무기 교체)');
    g.press(); c.t += CARD_ARM_MS;   // 잠금 중에 누르기 시작해 풀린 뒤에 뗐다
    assert.equal(g.armed(), true);
    assert.equal(g.clickOk(1), false, '잠금 중에 누르기 시작한 클릭은 풀린 뒤 떼어도 고르지 않는다');
    assert.equal(g.keyOk(true), false, '누르고 있어 반복되는 키');
    assert.equal(g.keyOk(false), true, '풀린 뒤 새로 누른 숫자 키');
    g.press(); c.t += 80;
    assert.equal(g.clickOk(1), true, '풀린 뒤 새로 누른 클릭');
    assert.equal(g.clickOk(0), true, '풀린 뒤 키보드로 누른 단추');
  });

  test('다시 잠그면 앞서 누른 것은 무효가 되고, R은 잠금이 풀린 뒤 새로 눌러야 센다', () => {
    const c = clock();
    const g = createPickGate(c.now);
    g.arm(0);
    g.press();
    assert.equal(g.clickOk(1), true);
    g.arm(CARD_REARM_MS);
    c.t += CARD_REARM_MS + 1;
    assert.equal(g.clickOk(1), false, '다시 뽑기 전에 누른 클릭은 새 카드를 고르지 않는다');
    g.arm(CARD_ARM_MS);
    assert.equal(g.holdStart(), false, '잠긴 동안 누른 R(재장전)은 다시 뽑기로 세지 않는다');
    assert.equal(g.holding(), false);
    c.t += CARD_ARM_MS;
    assert.equal(g.holdStart(), true);
    assert.equal(g.holding(), true);
    g.holdCancel();
    assert.equal(g.holding(), false, '짧게 떼면 다시 뽑지 않는다');
  });
});

describe('검토 뒤 고친 것(방장)', () => {
  /** 일반 좀비 하나를 at에 바로 세운다(일어나는 동작 없이) */
  function walkerAt(d, at) {
    const S = d.internals.S;
    const before = new Set(d.internals.zombies.keys());
    S.queue.unshift({ type: 'walker' });
    S.spawnAt = 0;
    step(d);
    const Z = [...d.internals.zombies.values()].find((z) => !before.has(z.id));
    Z.state = 'move';
    Z.body.pos[0] = at[0]; Z.body.pos[1] = at[1]; Z.body.pos[2] = at[2];
    S.queue.length = 0;
    S.spawnAt = Infinity;
    return Z;
  }
  /** 증강을 고르는 중으로 만든다(마감은 멀리: 시험 중에 저절로 무작위로 받지 않게) */
  const picking = (P) => { P.offer = { cards: ['hp1', 'regen1', 'leech1'], roll: 0, round: 1, rerolls: 1, count: 3, chest: false }; P.picks = 1; P.offerUntil = Infinity; };

  test('표적이 증강을 고르기 시작해 다른 사람으로 바뀌어도 좀비가 먼 좀비 문으로 다시 나오지 않는다(10초 넘게 붙어 싸운 뒤)', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'] });
    pos.p2 = [30, 0, 0];
    P('p1').invulnUntil = Infinity;                           // 오래 맞아도 쓰러지지 않게
    const Z = walkerAt(d, [7, 0, 0]);
    step(d, 90);                                               // 걸어서 p1에게 붙는다(다가간 기록 = 1~2 m)
    assert.ok(Math.hypot(Z.body.pos[0], Z.body.pos[2]) < 2, `붙었다 ${Z.body.pos}`);
    step(d, 330);                                              // 11초 동안 p1 옆에서 때린다(다가간 기록은 그대로)
    assert.equal(Z.target, 'p1');
    const at = Z.body.pos.slice();
    picking(P('p1'));                                          // p1이 증강을 고르기 시작
    step(d, 3);
    assert.equal(Z.target, 'p2', '다른 사람을 노린다');
    assert.notEqual(Z.state, 'rise', '다시 나오지 않는다');
    assert.ok(Math.hypot(Z.body.pos[0] - at[0], Z.body.pos[2] - at[2]) < 2, `제자리 근처 ${Z.body.pos}`);
    step(d, 30);
    assert.notEqual(Z.state, 'rise');
    assert.ok(Z.body.pos[0] > at[0] + 1, '새 표적 쪽으로 걸어간다');
  });

  test('모두 증강을 고르는 동안 선 좀비: 휘두르던 공격을 거두고, 고르기가 끝나도 다시 나오지 않는다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'] });
    pos.p2 = [30, 0, 0];
    const Z = walkerAt(d, [9, 0, 0]);
    step(d, 15);                                               // p1 쪽으로 조금 걸어 다가간 기록이 생긴다
    const at = Z.body.pos.slice();
    Z.state = 'wind'; Z.until = d.internals.S.clock + 400;
    picking(P('p1')); picking(P('p2'));
    step(d, 330);
    assert.equal(Z.target, null);
    assert.equal(Z.state, 'move', '휘두르기 자세로 굳어 있지 않다');
    P('p2').offer = null; P('p2').picks = 0;
    step(d, 3);
    assert.equal(Z.target, 'p2');
    assert.notEqual(Z.state, 'rise');
    assert.ok(Math.hypot(Z.body.pos[0] - at[0], Z.body.pos[2] - at[2]) < 2, `제자리 근처 ${Z.body.pos}`);
  });

  test('뛰다가 공중에서 쓰러져도 쓰러진 자리는 바로 아래 바닥이다(표시가 뜨지 않고 바닥에서 살린다)', () => {
    const { d, me } = makeDirector();
    d.start();
    runUntil(d, () => d.phase === 'wave', 5000);
    const floor = getGroundY(col.world, me.pos[0], me.pos[2], 0.5);
    me.pos = [me.pos[0], floor + 1.98, me.pos[2]];
    step(d);
    const P1 = d.internals.players.get('p1');
    P1.hp = 1;
    spitAt(d, me.pos, 50);
    step(d);
    assert.equal(P1.alive, false);
    assert.ok(Math.abs(P1.downPos[1] - floor) < 1e-6, `바닥 ${floor}, 쓰러진 자리 ${P1.downPos}`);
    assert.deepEqual([P1.downPos[0], P1.downPos[2]], [me.pos[0], me.pos[2]]);
  });

  test('방장 루프가 1초에 한 번만 돌아도(숨은 탭) 살리기가 끝난다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'] });
    knockDown(d, pos, 'p2');
    pos.p1 = [5, 0, 0];
    let up = false;
    for (let i = 0; i < 6 && !up; i++) {
      d.reviveAction('p1', 'p2', true);                        // 화면은 0.3초마다 보내지만 방장은 tick 사이에만 받는다
      up = d.tick(1000).some((e) => e.type === 'revive' && e.id === 'p2');
    }
    assert.ok(up, '1초 tick으로도 3초 뒤에 일어난다');
    assert.equal(P('p2').alive, true);
  });

  test('전멸하면 쓰러진 자리를 더 싣지 않는다(전멸 화면에 살리기 표시가 남지 않게)', () => {
    const { d, pos } = makeFlat({ ids: ['p1', 'p2'] });
    knockDown(d, pos, 'p2');
    let v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.ok(v.players.find((x) => x.id === 'p2').down, '웨이브 중에는 싣는다');
    knockDown(d, pos, 'p1');
    assert.equal(d.phase, 'over');
    v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.ok(v.players.every((x) => x.down == null), JSON.stringify(v.players.map((x) => x.down)));
  });
});

describe('가시 철조망(horde.wire)', () => {
  test('휴게소 방음벽과 숲길 가림벽 윗면은 모두 철조망 상자 안이고, 벽 아래 바닥과 생울타리 위는 아니다', async () => {
    const { default: restarea } = await import('../js/maps/restarea.js');
    const wire = hordeWire(restarea);
    assert.equal(wire.length, 5);
    const inside = (p) => wire.some((b) => p[0] >= b.x0 && p[0] <= b.x1 && p[2] >= b.z0 && p[2] <= b.z1 && p[1] >= b.y0 && p[1] <= b.y1);
    for (const x of [-30, 0, 20, 30]) assert.ok(inside([x, 4.5, -19.15]), `x ${x} 벽 위`);
    for (const x of [-26, 26]) assert.ok(inside([x, 2.6, 21.4]), `x ${x} 가림벽 위`);
    assert.ok(!inside([0, 0, -18.5]), '벽 아래 뒷골목');
    assert.ok(!inside([0, 0, -21]), '벽 아래 갓길');
    assert.ok(!inside([-26, 1.235, 20.9]), '가림벽 앞 생울타리 위');
    assert.ok(!inside([-26, 0, 22.6]), '가림벽 뒤 숲길');
  });
  test('상자 안에 선 사람만 0.5초마다 dps × 피해 배율로 닳고, 방패는 막지 못하며, 잠깐 스치면 닳지 않는다', () => {
    const box = { x0: -1, x1: 1, z0: -1, z1: 1, y0: -0.5, y1: 2, dps: 12 };
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], wire: [box] });
    const a = P('p1'), b = P('p2');
    a.maxHp = a.hp = 1000; b.maxHp = b.hp = 1000; a.shield = 50;
    step(d, HORDE.simHz);   // 1초
    const want = 12 * dmgMul(d.internals.S.stage);
    assert.ok(Math.abs((1000 - a.hp) - want) < want * 0.1, `안: ${1000 - a.hp} ≈ ${want}`);
    assert.equal(a.shield, 50, '방패는 그대로');
    assert.equal(b.hp, 1000, '밖은 그대로');
    // 스치기: 0.3초 들어갔다 나가기를 되풀이하면 닳지 않는다
    pos.p1 = [5, 0, 5]; step(d, 2);
    const hp = a.hp;
    for (let i = 0; i < 4; i++) { pos.p1 = [0, 0, 0]; step(d, Math.round(HORDE.simHz * 0.3)); pos.p1 = [5, 0, 5]; step(d, 3); }
    assert.equal(a.hp, hp);
  });
});

describe('보호막이 다 막은 피격', () => {
  test("체력은 그대로이고 맞은 사람 화면이 맞은 표시를 하도록 'shielded'(막은 양)를 알린다", () => {
    const { d, pos, P } = makeFlat();
    const a = P('p1');
    a.shield = 100;
    spitAt(d, pos.p1, 30);
    const ev = step(d);
    assert.equal(a.hp, 100);
    assert.deepEqual(ev.filter((e) => e.type === 'shielded'), [{ type: 'shielded', id: 'p1', amount: 30 }]);
    // 보호막을 넘은 피해는 체력이 깎이므로(setLocalHp가 효과를 낸다) 따로 알리지 않는다
    a.shield = 5; a.hitUntil = 0;
    spitAt(d, pos.p1, 30);
    const ev2 = step(d);
    assert.ok(a.hp < 100);
    assert.ok(!ev2.some((e) => e.type === 'shielded'));
  });
});

describe('휴게소 생울타리', () => {
  test('좀비는 생울타리 위로 오르지 않는다: 길찾기에 걷는 칸이 없고, 러너가 뛰어오르는 높이(1.3 m)보다 낮다', async () => {
    const { default: restarea } = await import('../js/maps/restarea.js');
    const rnav = buildNavGrid(restarea);
    for (const [x, z] of [[14, 20.9], [0, 20.9], [-25, 20.9], [25, 20.9]]) {
      assert.equal(rnav.nearestWalkable({ x, y: 1.3, z }, 0.3), null, `x ${x} 위`);
    }
    const tops = restarea.solids.filter((s) => s.mat === 'moss' && s.z + s.d / 2 > 19.5 && s.h < 2).map((s) => s.y + s.h);
    assert.equal(tops.length, 3);
    for (const top of tops) assert.ok(top < 1.3, `윗면 ${top}`);
  });
});

describe('최종 보스 사신', () => {
  const bossIds = (d) => [
    ...d.internals.S.queue.filter((x) => x.boss).map((x) => x.boss),
    ...[...d.internals.zombies.values()].filter((z) => z.boss).map((z) => z.boss.id)
  ];
  /** 사신 하나만 남긴 시험장: 다른 좀비는 안 나오고, 사람은 죽지 않을 만큼 체력이 많다 */
  function reaperArena(ids, at, skill, hpFrac = 1, difficulty = 'normal') {
    const { d, pos, P } = makeFlat({ ids, startStage: 50, rules: { difficulty } });
    const S = d.internals.S;
    for (const Z of d.internals.zombies.values()) Z.state = 'dead';
    S.queue.length = 0;
    for (const id of ids) { P(id).hp = P(id).maxHp = 1e6; }
    const Z = bossAt(d, 'reaper', at, skill);
    S.queue.length = 0; S.spawnAt = Infinity; S.birdAt = [];
    Z.hp = Z.maxHp * hpFrac;
    return { d, pos, P, Z };
  }

  test('50스테이지마다 일반 보스 대신 사신 하나가 나오고, 무작위 보스로는 뽑히지 않는다', () => {
    for (const st of [50, 100]) assert.deepEqual(bossIds(makeFlat({ startStage: st }).d), ['reaper'], `${st}스테이지`);
    const other = bossIds(makeFlat({ startStage: 51 }).d);
    assert.equal(other.length, 2, '51스테이지는 일반 보스 둘');
    assert.ok(!other.includes('reaper'));
    const rng = makeRng(9);
    for (let i = 0; i < 300; i++) assert.ok(!pickBosses(3, rng, []).includes('reaper'));
  });

  test('하드 36스테이지에는 일반 보스 대신 암흑 군주 하나가 나오고(보스 알림에 dark), 노말·이지 36스테이지와 무작위 보스로는 나오지 않는다', () => {
    const { d } = makeFlat({ startStage: 36, rules: { difficulty: 'hard' } });
    assert.deepEqual(bossIds(d), ['shade']);
    for (const difficulty of ['normal', 'easy']) {
      const ids = bossIds(makeFlat({ startStage: 36, rules: { difficulty } }).d);
      assert.equal(ids.length, 1, difficulty);
      assert.ok(!ids.includes('shade'), difficulty);
    }
    assert.ok(!bossIds(makeFlat({ startStage: 39, rules: { difficulty: 'hard' } }).d).includes('shade'), '하드 39스테이지는 일반 보스');
    const rng = makeRng(5);
    for (let i = 0; i < 300; i++) assert.ok(!pickBosses(3, rng, []).includes('shade'));
    // 스테이지 시작 알림: 화면이 '암흑이 내려와요'를 띄운다
    const h = createHorde({ players: [{ id: 'p1', name: 'P1' }], world: null, nav: null, spawns: FAR_SPAWNS, seed: 3, startStage: 36, getPositions: () => ({ p1: [0, 0, 0] }), rules: { ...FLAT_RULES, difficulty: 'hard' } });
    const ev = [...h.start(), ...runUntil(h, (all) => all.some((e) => e.type === 'boss'), 3000)];
    assert.deepEqual(ev.find((e) => e.type === 'boss').bosses.map((b) => [b.id, b.veil]), [['shade', 'dark']]);
  });

  test('하드 15스테이지에는 일반 보스와 함께 핵심 연구원이 나온다(노말은 일반 보스만). 연구원은 때리지 않고, 살아 있는 동안 모두 3초마다 2 피해를 받고, 쓰러지면 멈춘다', () => {
    const { d, pos, P } = makeFlat({ startStage: 15, rules: { difficulty: 'hard' } });
    const ids = bossIds(d);
    assert.equal(ids.length, 2);
    assert.ok(ids.includes('researcher'));
    assert.ok(!bossIds(makeFlat({ startStage: 15 }).d).includes('researcher'), '노말 15스테이지에는 없다');
    const S = d.internals.S, zs = d.internals.zombies;
    runUntil(d, () => [...zs.values()].some((z) => z.boss && z.boss.id === 'researcher' && z.state !== 'rise'), 20000);
    const R = [...zs.values()].find((z) => z.boss && z.boss.id === 'researcher');
    // 연구원만 남기고 사람 바로 옆에 세운다(새·다른 좀비 없음)
    for (const [id, z] of zs) if (z !== R) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];   // 남은 좀비 하나(안 나온다): 스테이지를 깬 회복이 끼지 않게
    R.body.pos = [pos.p1[0] + 0.8, 0, pos.p1[2]];
    const p = P('p1');
    p.hp = p.maxHp = 1000; p.shield = 0; p.invulnUntil = 0;
    S.poisonNext = 0;
    step(d, Math.ceil(9050 / STEP));
    assert.equal(1000 - p.hp, 6, '9초 동안 중독 3번 × 2, 연구원의 평타 없음');
    assert.notEqual(R.state, 'wind', '공격 예고를 하지 않는다');
    let shot = 0;
    while (R.state !== 'dead' && shot < 400) d.claimHit({ attackerId: 'p1', victimId: 'z' + R.id, weaponId: 'sr_heavy', part: 'body', dist: 10, kind: 'shot', count: 1, shotId: 80000 + ++shot });
    assert.equal(R.state, 'dead');
    const hp = p.hp;
    step(d, Math.ceil(7000 / STEP));
    assert.equal(p.hp, hp, '연구원이 쓰러지면 중독이 멈춘다');
    assert.equal(S.poisonNext, 0);
  });

  test('회전 베기: 반경 안의 사람만 정해진 피해 100을 받는다', () => {
    const { d, pos, P } = reaperArena(['p1', 'p2'], [0, 0, 0], 'reap');
    pos.p1 = [0, 0, 3]; pos.p2 = [0, 0, 9];
    for (let i = 0; i < Math.ceil(3000 / STEP) && P('p1').hp === 1e6; i++) step(d);
    assert.equal(1e6 - P('p1').hp, 100);
    assert.equal(P('p2').hp, 1e6, '반경 밖');
  });

  for (const [frac, want] of [[1, 1], [0.6, 3], [0.05, 5]]) {
    test(`낫 칼날: 체력 ${frac * 100}%면 1초 간격으로 ${want}발, 한 발 피해 70`, () => {
      const { d, pos, Z } = reaperArena(['p1'], [0, 0, 15], 'disc', frac);
      pos.p1 = [0, 0, 0];
      const seen = new Map();
      let started = false;
      for (let i = 0; i < Math.ceil(10000 / STEP); i++) {
        step(d);
        for (const q of d.internals.projectiles) {
          if (q.kind !== PROJECTILE_KINDS.disc || seen.has(q.id)) continue;
          seen.set(q.id, d.internals.S.clock);
          assert.equal(q.dmg, 70);
        }
        if (Z.skill) started = true;
        else if (started) break;
      }
      const at = [...seen.values()];
      assert.equal(at.length, want);
      for (let i = 1; i < at.length; i++) assert.ok(Math.abs(at[i] - at[i - 1] - 1000) <= STEP + 1, `간격 ${at[i] - at[i - 1]} ms`);
    });
  }

  for (const [difficulty, frac, want] of [
    ['normal', 1, 2], ['normal', 0.6, 3], ['normal', 0.01, 5], ['easy', 1, 3], ['hard', 0.01, 10]
  ]) {
    test(`해골 유도탄: ${difficulty} 체력 ${frac * 100}%면 ${want}개, 체력 50(쏘면 부서짐), 닿으면 피해 70`, () => {
      const { d, pos, P } = reaperArena(['p1', 'p2'], [0, 0, 20], 'skulls', frac, difficulty);
      if (difficulty === 'hard') d.internals.S.stage = 200;
      pos.p1 = [0, 0, 0]; pos.p2 = [4, 0, 0];
      const skulls = () => [...d.internals.zombies.values()].filter((z) => z.t && z.t.id === 'skull');
      for (let i = 0; i < Math.ceil(3000 / STEP) && !skulls().length; i++) step(d);
      const list = skulls();
      assert.equal(list.length, want);
      assert.ok(list.every((z) => z.maxHp === 50), '스테이지와 상관없이 체력 50');
      assert.ok(list.every((z) => z.plate === (difficulty === 'hard' ? 25 : 0)), '보스가 소환한 해골도 하드에서 갑옷을 입는다');
      assert.deepEqual([...new Set(list.map((z) => z.prey))].sort(), ['p1', 'p2'], '사람마다 나눠 노린다');
      // 쏘면 부서진다
      d.claimHit({ attackerId: 'p1', victimId: 'z' + list[0].id, weaponId: 'sr_heavy', part: 'body', dist: 10, kind: 'shot', count: 1, shotId: 1 });
      if (difficulty === 'hard') {
        assert.deepEqual([list[0].plate, list[0].hp], [0, 50], '첫 타격은 갑옷만 부순다');
        d.claimHit({ attackerId: 'p1', victimId: 'z' + list[0].id, weaponId: 'sr_heavy', part: 'body', dist: 10, kind: 'shot', count: 1, shotId: 2 });
      }
      assert.equal(list[0].state, 'dead');
      // 쏘지 않은 해골의 표적은 맞으면 70 피해를 받는다.
      const target = P(list[1].prey);
      for (let i = 0; i < Math.ceil(8000 / STEP) && target.hp === 1e6; i++) step(d);
      assert.equal(1e6 - target.hp, 70);
    });
  }

  test('평타·돌진도 100 고정: 50·100스테이지에서 같다', () => {
    for (const st of [50, 100]) {
      const { d } = makeFlat({ startStage: st });
      const Z = bossAt(d, 'reaper', [0, 0, 20], null);
      assert.equal(Z.dmg, 100, `${st}스테이지 평타`);
    }
    const charge = BOSSES.find((b) => b.id === 'reaper').skills.find((s) => s.kind === 'charge');
    assert.ok(charge.fixed && charge.dmg === 100);
  });

  test('하드 70스테이지에는 일반 보스 대신 전설의 화룡 하나, 화염 숨결은 앞쪽 부채꼴만 정해진 피해 + 화상(기절 없음)이고 정해진 피해의 불길 장판을 남긴다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], startStage: 70, rules: { difficulty: 'hard' } });
    assert.deepEqual(bossIds(d), ['dragon']);
    for (const difficulty of ['normal', 'easy']) assert.ok(!bossIds(makeFlat({ startStage: 70, rules: { difficulty } }).d).includes('dragon'), difficulty);
    const rng = makeRng(3);
    for (let i = 0; i < 300; i++) assert.ok(!pickBosses(3, rng, [], { difficulty: 'hard' }).includes('dragon'));
    // p1은 용 앞 8 m(노린다), p2는 용 뒤 12 m(부채꼴 밖)
    const S = d.internals.S, zs = d.internals.zombies;
    S.queue.length = 0;
    const Z = bossAt(d, 'dragon', [0, 0, 8], 'breath');
    for (const [id, z] of zs) if (z !== Z) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];
    Z.speed = 0; Z.batAt = Infinity;   // 화염 박쥐는 따로 본다
    pos.p1 = [0, 0, 0]; pos.p2 = [0, 0, 20];
    for (const id of ['p1', 'p2']) { const p = P(id); p.hp = p.maxHp = 1e5; p.shield = 0; p.invulnUntil = 0; }
    const ev = [];
    let acted = false;
    for (let i = 0; i < Math.ceil(4000 / STEP); i++) {
      ev.push(...step(d));
      if (Z.skill && Z.skill.phase === 'act') acted = true;
      if (acted && !Z.skill) break;
    }
    assert.ok(acted, '숨결을 뿜었다');
    const breath = Z.boss.skills.find((s) => s.kind === 'breath');
    const loss = 1e5 - P('p1').hp;
    assert.ok(loss >= breath.dmg * 6, `앞쪽 피해 ${loss}`);
    assert.equal(P('p2').hp, 1e5, '뒤쪽은 맞지 않는다');
    assert.ok(ev.some((e) => e.type === 'burn' && e.id === 'p1'), '화상');
    assert.ok(!ev.some((e) => e.type === 'stun'), '숨결은 기절시키지 않는다');
    const fire = d.internals.hazards.filter((h) => h.kindName === 'fire');
    assert.ok(fire.length >= 3, `불길 장판 ${fire.length}`);
    assert.ok(fire.every((h) => h.dps === breath.pool.dps), '불길 피해는 스테이지 배율 없이 정해져 있다');
  });

  test('전설의 화룡: 체력이 절반 아래면 날아올라 하늘에서 불을 뿜으며(정해진 피해 + 화상, 불길 장판) 날아다니고, 3초마다 쏘면 부서지는 유도 화염 박쥐를 불러낸다', () => {
    const { d, pos, P } = makeFlat({ startStage: 70, rules: { difficulty: 'hard' } });
    const S = d.internals.S, zs = d.internals.zombies;
    S.queue.length = 0;
    const Z = bossAt(d, 'dragon', [0, 0, 12], null);
    for (const [id, z] of zs) if (z !== Z) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];
    const p = P('p1');
    p.hp = p.maxHp = 1e5; p.shield = 0; p.invulnUntil = 0;
    pos.p1 = [0, 0, 0];
    const bats = () => [...zs.values()].filter((z) => z.t && z.t.id === 'firebat' && z.state !== 'dead');
    // 화염 박쥐: 3초마다 한 마리(쏘면 부서지는 체력 40, 보스가 불러낸 것), 날아와 터지면 35 + 화상
    const ev = [];
    step(d, Math.ceil(2900 / STEP));
    assert.equal(bats().length, 0, '3초 전에는 없다');
    ev.push(...step(d, Math.ceil(200 / STEP)));
    const bat = bats()[0];
    assert.ok(bat && bat.maxHp === 40 && bat.summoned && bat.prey === 'p1', '3초에 한 마리');
    Z.batAt = Infinity;
    for (let i = 0; i < Math.ceil(4000 / STEP) && bat.state !== 'dead'; i++) ev.push(...step(d));
    assert.equal(bat.state, 'dead', '사람에게 날아와 터졌다');
    assert.equal(1e5 - p.hp >= 35, true, `박쥐 피해 ${1e5 - p.hp}`);
    assert.ok(ev.some((e) => e.type === 'burn' && e.id === 'p1'), '박쥐 화상');
    // 절반 아래: 날아오른다(땅 스킬·평타 없이), 불을 뿜는 동안 스냅샷에 공중 화염 숨결(겨눈 높이 + 10)이 실린다
    p.hp = 1e5; p.burnUntil = 0;
    Z.hp = Z.maxHp * 0.49;
    const ev2 = step(d);
    assert.ok(ev2.some((e) => e.type === 'bossFlight' && e.z === Z.id), '날아오름 알림');
    assert.ok(Z.aloft && Z.fly, '날아오름');
    let top = 0, flame = null;
    const before = d.internals.hazards.length;
    for (let i = 0; i < Math.ceil(6000 / STEP); i++) {
      step(d);
      top = Math.max(top, Z.body.pos[1]);
      const row = d.snapshot().b.find((r) => r[0] === Z.id);
      if (row && row[4] === SKILL_KINDS.breath && row[5] === 2 && row[9] > 0) flame = row;
    }
    assert.ok(top > 4, `나는 높이 ${top.toFixed(1)} m`);
    assert.ok(flame && Math.abs(flame[9] / 100 - 10 - 1) < 1.5, '공중 불길은 사람 가슴 높이를 겨눈다');
    assert.ok(1e5 - p.hp >= Z.boss.flight.dmg * 4, `하늘 불길 피해 ${1e5 - p.hp}`);
    assert.ok(d.internals.hazards.length > before && d.internals.hazards.some((h) => h.kindName === 'fire' && h.dps === Z.boss.flight.pool.dps), '겨눈 바닥에 불길 장판');
    assert.ok(Z.aloft, '끝까지 내려오지 않는다');
    // 불을 다 뿜으면 30초(offMs) 동안은 뿜지 않고 둘레를 돌아다니다가, 다시 다가가 뿜는다
    for (let i = 0; i < Math.ceil(6000 / STEP) && Z.aloft.mode === 'spray'; i++) step(d);
    assert.equal(Z.aloft.mode, 'roam', '다 뿜고 쉰다');
    const restAt = Z.aloft.until - Z.boss.flight.offMs;   // 쉬기 시작한 때
    let path = 0, againAt = null;
    const wps = new Set();
    for (let i = 0; i < Math.ceil((Z.boss.flight.offMs + Z.boss.flight.approachMs + 1000) / STEP) && againAt == null; i++) {
      const x0 = Z.body.pos[0], z0 = Z.body.pos[2];
      step(d);
      path += Math.hypot(Z.body.pos[0] - x0, Z.body.pos[2] - z0);
      if (Z.aloft.wp) wps.add(Z.aloft.wp.join());
      const row = d.snapshot().b.find((r) => r[0] === Z.id);
      if (row && row[4] === SKILL_KINDS.breath && row[5] === 2 && row[9] > 0) againAt = d.internals.S.clock;
    }
    assert.ok(againAt != null && againAt - restAt >= Z.boss.flight.offMs, `쉬는 시간 ${againAt && againAt - restAt} ms`);
    assert.ok(wps.size >= 4 && path > 40, `돌아다님: 자리 ${wps.size}곳, ${path.toFixed(0)} m`);
  });

  test('전설의 화룡 메테오: 체력이 절반 아래면 3~5초마다 무작위 사람이 달려갈 자리 위에서 떨어져 100, 떨어진 자리에서 십자로 50짜리 불덩이 넷', () => {
    const { d, pos, P } = makeFlat({ startStage: 70, rules: { difficulty: 'hard' } });
    const S = d.internals.S, zs = d.internals.zombies;
    S.queue.length = 0;
    const Z = bossAt(d, 'dragon', [0, 0, 30], null);
    for (const [id, z] of zs) if (z !== Z) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];
    // 메테오만 본다: 날아오르되 불은 뿜지 않고, 박쥐도 부르지 않는다
    Z.batAt = Infinity;
    Z.aloft = { mode: 'roam', on: false, until: Infinity, next: 0, poolNext: 0, aim: null, wp: null, wpAt: 0, ang: 0, dir: 1, k: { s: { kind: 'breath' }, phase: 'act', tx: 0, tz: 0, until: 0, r: 0 } };
    Z.fly = true; Z.cruise = 6;
    const p = P('p1');
    p.hp = p.maxHp = 1e5; p.shield = 0; p.invulnUntil = 0;
    pos.p1 = [-12, 0, 0];
    step(d, 3);
    assert.equal(d.internals.projectiles.filter((q) => q.kind === PROJECTILE_KINDS.meteor).length, 0, '절반 위에서는 메테오가 없다');
    Z.hp = Z.maxHp * 0.49;
    // 사람은 초속 4 m로 +x로 달린다
    const m = Z.boss.meteor, spawned = [];
    let meteor = null, hp0 = 0, embers = null;
    for (let i = 0; i < Math.ceil(9000 / STEP); i++) {
      pos.p1 = [pos.p1[0] + 4 * STEP / 1000, 0, 0];
      const seen = new Set(d.internals.projectiles.map((q) => q.id));
      step(d);
      for (const q of d.internals.projectiles) {
        if (seen.has(q.id)) continue;
        if (q.kind === PROJECTILE_KINDS.meteor) { spawned.push(S.clock); if (!meteor) { meteor = { x: q.pos[0], y: q.pos[1], px: pos.p1[0], mark: d.internals.hazards.find((h) => h.kindName === 'meteor' && Math.abs(h.x - q.pos[0]) < 0.01) }; hp0 = p.hp; } }
        if (q.kind === PROJECTILE_KINDS.ember && !embers) embers = d.internals.projectiles.filter((e) => e.kind === PROJECTILE_KINDS.ember).map((e) => e.vel.slice());
      }
      if (embers && spawned.length >= 2) break;
    }
    assert.ok(meteor && meteor.y > 10, '머리 위 높이에서');
    assert.ok(Math.abs(meteor.x - (meteor.px + 4 * m.fallMs / 1000)) < 1, `달려갈 자리를 겨눈다 ${meteor.x.toFixed(2)} / ${meteor.px.toFixed(2)}`);
    assert.ok(meteor.mark && meteor.mark.r === m.r && !(meteor.mark.dps > 0), '떨어질 자리 바닥에 피해 없는 예고 원');
    assert.ok(hp0 - p.hp >= m.dmg, `맞으면 100 ${hp0 - p.hp}`);
    assert.equal(embers && embers.length, 4, '불덩이 넷');
    for (let i = 1; i < 4; i++) {
      const a = embers[0], b = embers[i];
      const dot = (a[0] * b[0] + a[2] * b[2]) / (Math.hypot(a[0], a[2]) * Math.hypot(b[0], b[2]));
      assert.ok(Math.abs(dot) < 0.01 || Math.abs(dot + 1) < 0.01, '십자');
    }
    assert.ok(d.internals.projectiles.filter((e) => e.kind === PROJECTILE_KINDS.ember).every((e) => e.dmg === m.shards.dmg), '불덩이 50');
    assert.ok(spawned.length >= 2 && spawned[1] - spawned[0] >= m.every[0] - STEP && spawned[1] - spawned[0] <= m.every[1] + STEP, `간격 ${spawned[1] - spawned[0]}`);
  });
});

describe('인원과 상관없는 좀비', () => {
  test('혼자와 4명이 같은 스테이지면 좀비 수와 보스 체력이 같다', () => {
    const one = makeFlat({ ids: ['p1'], startStage: 6 });
    const four = makeFlat({ ids: ['p1', 'p2', 'p3', 'p4'], startStage: 6 });
    assert.equal(four.d.internals.S.total, one.d.internals.S.total);
    assert.equal(bossAt(four.d, 'butcher', [0, 0, 20], null).maxHp, bossAt(one.d, 'butcher', [0, 0, 20], null).maxHp);
  });
});

describe('열차 맵(지하철 horde.train)', () => {
  const TRAIN = { tracks: [{ z: -8, dir: 1 }], edge: 5.5, doors: [0], doorW: 2, doorH: 2.3, x0: -20, x1: 20, y: -0.4, arriveMs: 4000, openMs: 1000, waitMs: 1500, closeMs: 1000, departMs: 4000 };
  test('스테이지마다 열차가 들어와 문을 연 동안에만 좀비가 나오고, 다 나오면 문을 닫고 떠났다가 다음 스테이지에 다시 들어온다', () => {
    const { d } = makeFlat({ startStage: 1, train: TRAIN });
    const S = d.internals.S;
    const t0 = S.clock;   // 1스테이지가 막 시작했다(makeFlat)
    const zombies = () => [...d.internals.zombies.values()].filter((z) => !z.t?.kamikaze).length;
    const states = [];
    let firstSpawn = null, firstSpawnState = null;
    for (let i = 0; i < Math.ceil(120000 / STEP) && !(states.includes('gone') && S.stage > 1 && S.train.state === 'open'); i++) {
      step(d);
      if (states[states.length - 1] !== S.train.state) states.push(S.train.state);
      if (firstSpawn == null && zombies() > 0) { firstSpawn = S.clock - t0; firstSpawnState = S.train.state; }
      if (S.stage === 1 && !S.queue.length && S.train.state === 'gone') killAll(d);   // 열차가 떠난 뒤 스테이지를 끝낸다
    }
    assert.ok(firstSpawn >= TRAIN.arriveMs + TRAIN.openMs - STEP - 1, `들어와 문이 다 열린 뒤에 나온다 ${firstSpawn} ms`);
    assert.equal(firstSpawnState, 'open');
    assert.deepEqual(states.slice(0, 6), ['arrive', 'open', 'close', 'depart', 'gone', 'arrive'], `단계 ${states}`);
    const v = applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot())));
    assert.equal(v.train.state, S.train.state, '스냅샷에 열차 단계가 실린다');
  });
  test('열차가 없는 맵은 스냅샷에 열차가 없고 좀비는 예전처럼 나온다', () => {
    const { d } = makeFlat({ startStage: 1 });
    assert.equal(applyHordeSnapshot(JSON.parse(JSON.stringify(d.snapshot()))).train, null);
    runUntil(d, () => alive(d).length > 0, 3000);
    assert.ok(alive(d).length > 0);
  });
  test('열차 맵은 사람 가까이 있는 문도 가리지 않고 문마다 무작위로 좀비가 나온다(열차가 없으면 가까운 문은 피한다)', () => {
    const gates = [{ x: 3, z: 6 }, { x: 40, z: 6 }, { x: -40, z: 6 }];
    const births = (extra) => {
      const { d } = makeFlat({ startStage: 4, gates, ...extra });
      const seen = new Set(), per = [0, 0, 0];
      runUntil(d, () => {
        for (const Z of d.internals.zombies.values()) {
          if (seen.has(Z.id) || Z.t?.kamikaze) continue;
          seen.add(Z.id);
          const i = gates.findIndex((g) => Math.abs(g.x - Z.body.pos[0]) < 0.5);
          if (i >= 0) per[i]++;
        }
        return !d.internals.S.queue.length && seen.size > 0;
      }, 60000);
      return per;
    };
    const withTrain = births({ train: TRAIN }), without = births({});
    assert.ok(withTrain.every((n) => n > 0), `열차 맵은 세 문 모두에서 나온다 ${withTrain}`);
    assert.equal(without[0], 0, `열차가 없으면 사람 3 m 앞 문은 쓰지 않는다 ${without}`);
  });
  test('들어오는 열차의 차체에 닿은 사람만 치여 10000 피해로 쓰러지고, 차체에 닿지 않는 선로 끝과 승강장의 사람은 그대로다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2', 'p3'], startStage: 1, train: TRAIN });
    pos.p1 = [0, -0.4, -6.5];   // 북쪽 선로(z −8, 차체 반폭 1.45) 차체 자리
    pos.p2 = [4, 0, -4];        // 승강장
    pos.p3 = [8, -0.4, -9.9];   // 선로 바깥쪽 끝: 차체에서 0.45 m 떨어져 있다
    for (let i = 0; i < 400 && d.internals.S.train.state !== 'open'; i++) step(d);
    assert.equal(d.internals.S.train.state, 'open');
    assert.equal(P('p1').alive, false, `차체에 닿은 사람은 쓰러진다(체력 ${P('p1').hp})`);
    assert.equal(P('p2').hp, P('p2').maxHp, '승강장의 사람은 다치지 않는다');
    assert.equal(P('p3').hp, P('p3').maxHp, '차체에 닿지 않으면 다치지 않는다');
  });
  test('들어오는 열차에 닿은 좀비는 죽지만 처치한 사람·경험치·보급품이 없고, 스테이지 처치 수에는 든다', () => {
    const { d } = makeFlat({ startStage: 1, train: TRAIN });
    const S = d.internals.S;
    assert.equal(S.train.state, 'arrive');
    const Z = d.internals.spawn({ type: 'walker' }, [0, -0.4, -8]);   // 북쪽 선로(z −8) 차체 자리
    Z.state = 'move'; Z.speed = 0;
    const xp = S.xpTotal, killed = S.killedStage, loot = d.internals.loot.size;
    for (let i = 0; i < 400 && Z.state !== 'dead'; i++) step(d);
    assert.equal(Z.state, 'dead', '치여 죽는다');
    assert.ok(S.train.state === 'arrive', '들어오는 동안 죽는다');
    assert.equal(Z.killer, null, '처치한 사람이 없다');
    assert.equal(S.xpTotal, xp, '경험치가 없다');
    assert.equal(d.internals.loot.size, loot, '보급품이 없다');
    assert.equal(S.killedStage, killed + 1, '스테이지 처치 수에는 든다');
  });
  test('열차에 탄 채 문이 닫히면 서서 그 칸 양 끝에서 습격 좀비를 쏟아 내다(스테이지 전체 수에는 들지 않는다) 태운 채 떠나고, 굴 입구를 넘으면 탄 사람은 쓰러져 승강장으로 돌아오고 탄 좀비는 사라지며, 열차는 역으로 다시 들어온다', () => {
    const { d, pos, P } = makeFlat({ ids: ['p1', 'p2'], startStage: 1, train: { ...TRAIN, mouth: 21 } });
    const S = d.internals.S;
    const ambush = () => [...d.internals.zombies.values()].filter((z) => z.ambush && z.state !== 'dead');
    for (let i = 0; i < 400 && S.train.state !== 'open'; i++) step(d);
    for (const id of ['p1', 'p2']) P(id).hp = P(id).maxHp = 1e9;
    for (let i = 0; i < 600 && !alive(d).length; i++) step(d);   // 멀리서 한 마리가 살아 있어 스테이지가 끝나지 않는다
    S.queue.length = 0;
    pos.p1 = [0, 0.08, -8];     // 가운데 칸(x −6.47 ~ 6.47) 안. p2는 승강장에 남는다
    step(d, 30);
    assert.equal(ambush().length, 0, '문이 열려 있는 동안은 나오지 않는다');
    // 나올 좀비가 다 나왔다: waitMs 뒤 문이 닫힌다
    for (let i = 0; i < 600 && !ambush().length; i++) step(d);
    assert.equal(S.train.state, 'close');
    const closedAt = S.train.at;
    assert.ok(S.clock - closedAt >= TRAIN.closeMs, '문이 다 닫힌 뒤에 나온다');
    const xs = ambush().map((z) => z.body.pos[0]).sort((a, b) => a - b);
    assert.ok(xs.length === 2 && Math.abs(xs[0] + 5.67) < 0.4 && Math.abs(xs[1] - 5.67) < 0.4, `칸 양 끝(연결 통로 문 앞)에서 한 마리씩 나온다 ${xs}`);
    step(d, 60);
    assert.ok(ambush().length >= 16, '2초에 열여섯 마리 넘게');
    assert.ok(ambush().every((z) => z.summoned), '소환수라 스테이지 전체 수·처치 수에 들지 않는다');
    for (let i = 0; i < 300 && S.train.state === 'close'; i++) step(d);
    assert.equal(S.train.state, 'depart', '타고 있어도 떠난다');
    assert.ok(S.train.at - closedAt >= TRAIN.closeMs + 3000 - STEP, `문이 닫히고 3초 동안 서 있다가 떠난다 ${S.train.at - closedAt}`);
    const riders = ambush().filter((z) => Math.abs(z.body.pos[2] + 8) < 1.45 && Math.abs(z.body.pos[0]) < 20);
    assert.ok(riders.length >= 16, `칸 안 좀비는 실려 가려고 남는다 ${riders.length}`);
    // 내 화면처럼 p1을 열차와 함께 옮긴다: 굴 입구(x 21)를 넘으면 체력·두 번째 기회와 관계없이 쓰러진다
    for (let i = 0; i < 400 && S.train.state === 'depart' && P('p1').alive; i++) { pos.p1 = [S.train.offs ? S.train.offs[0] : 0, 0.08, -8]; step(d); }
    assert.equal(P('p1').alive, false, '굴 입구를 넘으면 쓰러진다');
    assert.ok(pos.p1[0] > 21 && pos.p1[0] < 22, `굴 입구를 넘는 순간 ${pos.p1[0]}`);
    assert.deepEqual(P('p1').downPos, [0, 0.08, -4.7], '쓰러진 몸은 그 선로의 나가는 쪽 끝 문 앞 승강장으로 돌아온다');
    assert.ok(P('p2').alive, '승강장의 사람은 그대로다');
    for (let i = 0; i < 400 && S.train.state === 'depart'; i++) step(d);
    assert.ok(riders.every((z) => !d.internals.zombies.has(z.id)), '탄 습격 좀비는 굴 입구를 넘으며 사라진다');
    assert.equal(S.train.state, 'arrive', '사람을 태우고 떠난 열차는 역으로 다시 들어온다');
  });
});

describe('난이도(이지·노말·하드)', () => {
  /** spec(종류 또는 보스) 하나를 바로 내보낸다 → 새 좀비 */
  function spawnOne(d, spec) {
    const S = d.internals.S;
    const before = new Set(d.internals.zombies.keys());
    S.queue.unshift(spec);
    S.spawnAt = 0;
    step(d);
    return [...d.internals.zombies.values()].find((z) => !before.has(z.id) && (spec.boss ? z.boss : z.t && z.t.id === spec.type));
  }
  test('이지: 일반 좀비 체력·이동 속도 30% 감소, 보스 체력 50% 감소(같은 판의 노말과 비교)', () => {
    const pair = (difficulty) => {
      const { d } = makeFlat({ startStage: 9, rules: { difficulty } });
      return { walker: spawnOne(d, { type: 'walker' }), boss: spawnOne(d, { boss: BOSSES[0].id }) };
    };
    const n = pair('normal'), e = pair('easy');
    assert.ok(Math.abs(e.walker.maxHp - n.walker.maxHp * 0.7) <= 1, `${e.walker.maxHp} vs ${n.walker.maxHp}`);
    assert.ok(near(e.walker.speed, n.walker.speed * 0.7, 1e-9), `${e.walker.speed} vs ${n.walker.speed}`);
    assert.ok(Math.abs(e.boss.maxHp - n.boss.maxHp * 0.5) <= 1, `${e.boss.maxHp} vs ${n.boss.maxHp}`);
    assert.equal(e.boss.speed, n.boss.speed, '보스 이동 속도는 그대로');
  });
  test('이지: 자폭 새·비행 좀비·하늘을 나는 보스가 나오지 않고, 50스테이지에 사신 없이 보통 스테이지가 된다', () => {
    const easy = { ...HORDE, difficulty: 'easy' };
    assert.deepEqual([10, 20, 50, 100].map((s) => birdsPerStage(s, easy)), [0, 0, 0, 0]);
    for (const s of [20, 40, 80]) assert.ok(!zombieMix(s, 'easy').some((m) => m.type.flying), `${s}스테이지 섞기에 날아다니는 좀비 없음`);
    assert.ok(zombieMix(20).some((m) => m.type.id === 'flyer'), '노말은 그대로');
    const rng = makeRng(3);
    for (let i = 0; i < 300; i++) assert.ok(pickBosses(3, rng, [], { noFlying: true }).every((id) => !BOSSES.find((b) => b.id === id).flying));
    const { d } = makeFlat({ startStage: 50, rules: { difficulty: 'easy' } });
    const ids = [...d.internals.S.queue.filter((x) => x.boss).map((x) => x.boss), ...[...d.internals.zombies.values()].filter((z) => z.boss).map((z) => z.boss.id)];
    assert.deepEqual(ids, [], '이지 50스테이지는 사신 없는 보통 스테이지');
    assert.equal(d.internals.S.birdAt.length, 0);
  });
  test('하드: 일반 좀비 이동 속도 +20%, 자폭 새가 5의 배수 스테이지마다 나온다(노말은 10의 배수만)', () => {
    const speed = (difficulty) => spawnOne(makeFlat({ startStage: 4, rules: { difficulty } }).d, { type: 'walker' }).speed;
    assert.ok(near(speed('hard'), speed('normal') * 1.2, 1e-9));
    const hard = { ...HORDE, difficulty: 'hard' };
    assert.deepEqual([1, 4, 5, 9, 10, 11, 15, 20, 25, 30].map((s) => birdsPerStage(s, hard)), [0, 0, 1, 0, 1, 0, 1, 2, 2, 3]);
    assert.deepEqual([1, 9, 10, 11, 25].map((s) => birdsPerStage(s)), [0, 0, 1, 0, 0]);
  });
  test('하드 보스: 체력 1.5배, 스킬을 1.5배 자주 쓴다(처음 쓰기까지·쿨타임 모두 1/1.5)', () => {
    const boss = (difficulty) => {
      const { d } = makeFlat({ startStage: 9, rules: { difficulty } });
      return { d, Z: spawnOne(d, { boss: 'butcher' }) };
    };
    const n = boss('normal'), h = boss('hard');
    assert.ok(Math.abs(h.Z.maxHp - n.Z.maxHp * 1.5) <= 1, `${h.Z.maxHp} vs ${n.Z.maxHp}`);
    const first = (x) => x.Z.skillReady.map((t) => t - x.Z.bornAt);
    first(h).forEach((v, i) => assert.ok(near(v, first(n)[i] / 1.5, 1e-6), `처음 쓰기까지 ${v} vs ${first(n)[i]}`));
    // 돌진 하나만 곧 쓰게 하고 쓴 뒤의 쿨타임을 잰다
    const { d, P } = makeFlat({ startStage: 9, rules: { difficulty: 'hard' } });
    P('p1').hp = P('p1').maxHp = 1e6;
    const Z = bossAt(d, 'butcher', [0, 0, 8], 'charge');
    const S = d.internals.S;
    let cd = null;
    for (let i = 0; i < 200 && cd === null; i++) { step(d); if (Z.skill) cd = Z.skillReady[Z.skill.i] - S.clock; }
    const s = Z.boss.skills.find((x) => x.kind === 'charge');
    assert.ok(cd !== null && cd >= (s.cd * 0.9) / 1.5 - 40 && cd <= (s.cd * 1.15) / 1.5, `쿨타임 ${cd} (기본 ${s.cd})`);
  });
  test('하드 갑옷 등장률은 현재 스테이지의 절반%로 늘어난다', () => {
    const { d } = makeFlat({ rules: { difficulty: 'hard' } });
    const { S, spawn, zombies } = d.internals;
    const samples = 2048;
    const rate = (stage) => {
      S.stage = stage;
      let armored = 0;
      for (let i = 0; i < samples; i++) {
        const z = spawn({ type: 'walker' }, [400, 0, 0]);
        if (z.plate > 0) armored++;
        zombies.delete(z.id);
      }
      return armored / samples;
    };
    const early = rate(1), mid = rate(50), late = rate(100);
    assert.ok(early > 0 && early < 0.015, `1스테이지(0.5%): ${early}`);
    assert.ok(near(mid, 0.25, 0.03), `50스테이지(25%): ${mid}`);
    assert.ok(near(late, 0.5, 0.04), `100스테이지(50%): ${late}`);
    assert.equal(rate(200), 1, '200스테이지부터 비보스 좀비는 모두 갑옷을 입는다');
  });
  test('하드 갑옷: 자폭 새를 포함한 모든 비보스 종류에 적용되고 보스는 제외된다', () => {
    const { d } = makeFlat({ startStage: 200, rules: { difficulty: 'hard' } });
    const { spawn } = d.internals;
    for (const type of ZOMBIE_IDS) {
      const z = spawn({ type }, [400, 0, 0]);
      assert.equal(z.plate, Math.round(z.maxHp * 0.5), type);
    }
    assert.equal(spawn({ boss: 'butcher' }, [400, 0, 0]).plate, 0);
  });
  test('하드 갑옷: 체력보다 먼저 깎이고(깨지는 한 방의 넘친 피해는 버린다), 스냅샷에 실려 화면과 방장 이전에 이어진다', () => {
    const { d, pos } = makeFlat({ startStage: 50, rules: { difficulty: 'hard' } });
    let Z = null;
    const { spawn, zombies } = d.internals;
    for (let i = 0; i < 80 && !Z; i++) {
      const z = spawn({ type: 'walker' }, [400, 0, 0]);
      if (z.plate > 0) Z = z;
      else zombies.delete(z.id);
    }
    assert.ok(Z, '50스테이지에서 갑옷 좀비가 나온다');
    assert.equal(Z.plateMax, Math.round(Z.maxHp * 0.5));
    Z.state = 'move';
    d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 5, kind: 'shot', count: 1, shotId: 7001 });
    assert.ok(Z.plate < Z.plateMax, '갑옷이 깎였다');
    assert.equal(Z.hp, Z.maxHp, '갑옷이 남아 있는 동안 체력은 그대로');
    const snap = JSON.parse(JSON.stringify(d.snapshot()));
    const view = applyHordeSnapshot(snap);
    assert.equal(view.difficulty, 'hard');
    const seen = view.zombies.find((z) => z.id === Z.id);
    assert.ok(seen.plate > 0 && seen.plate < 1, `화면용 갑옷 비율 ${seen.plate}`);
    const restored = restoreHorde(snap, { players: [{ id: 'p1', name: 'P1' }], world: null, nav: null, spawns: FAR_SPAWNS, getPositions: () => pos });
    assert.equal(restored.rules.difficulty, 'hard', '방장 이전 뒤에도 하드');
    const again = restored.internals.zombies.get(Z.id);
    assert.ok(near(again.plate / again.plateMax, seen.plate, 0.02), '갑옷 남은 비율을 잇는다');
    // 갑옷이 1만 남아도 큰 한 방은 갑옷만 깨고 체력은 그대로다. 그다음 한 방부터 체력이 준다
    Z.plate = 1;
    d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'sr_heavy', part: 'head', dist: 5, kind: 'shot', count: 1, shotId: 7002 });
    assert.deepEqual([Z.plate, Z.hp, Z.state !== 'dead'], [0, Z.maxHp, true], '넘친 피해는 버린다');
    d.claimHit({ attackerId: 'p1', victimId: 'z' + Z.id, weaponId: 'ar_std', part: 'body', dist: 5, kind: 'shot', count: 1, shotId: 7003 });
    assert.ok(Z.hp < Z.maxHp, '갑옷이 깨진 뒤에는 체력이 준다');
  });
  test('하드 독가스 좀비: 하드 6스테이지부터만 섞이고, 움직이며 지나간 자리에 독가스를 남기며, 가스가 겹쳐도 0.5초에 한 번만 닳는다', () => {
    const has = (mix) => mix.some((m) => m.type.id === 'stinker');
    assert.ok(has(zombieMix(6, 'hard')));
    assert.ok(!has(zombieMix(5, 'hard')), '6스테이지 전에는 없다');
    assert.ok(!has(zombieMix(30)) && !has(zombieMix(30, 'easy')), '노말·이지에는 없다');
    const { d, pos, P } = makeFlat({ startStage: 6, rules: { difficulty: 'hard' } });
    const S = d.internals.S, zs = d.internals.zombies, hz = d.internals.hazards;
    const Z = spawnOne(d, { type: 'stinker' });
    for (const [id, z] of zs) if (z !== Z) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];
    Z.state = 'move'; Z.body.pos = [20, 0, 0];
    step(d, Math.ceil(3000 / STEP));
    const gas = hz.filter((h) => h.kind === HAZARD_KINDS.gas);
    assert.ok(gas.length >= 4, `움직인 길을 따라 가스 ${gas.length}개`);
    assert.ok(Math.max(...gas.map((h) => h.x)) - Math.min(...gas.map((h) => h.x)) > 2, '한 자리에 쌓이지 않고 줄을 이룬다');
    // 사람 발밑에 가스 세 겹(초당 10): 하드는 밟으면 독가스 디버프 하나가 0.5초 뒤부터 닳게 하므로 2초 동안 한 겹만큼(10~20)만 닳는다
    zs.delete(Z.id); hz.length = 0;
    const p = P('p1');
    p.hp = p.maxHp = 10000; p.shield = 0; p.invulnUntil = 0;
    for (let i = 0; i < 3; i++) {
      hz.push({ id: 9000 + i, kind: HAZARD_KINDS.gas, kindName: 'gas', x: pos.p1[0], y: 0, z: pos.p1[2], r: 1.6, until: S.clock + 5000, ms: 5000, dps: 10, slow: 0, boss: false, afflicted: null, tick: 0 });
    }
    step(d, Math.ceil(2000 / STEP));
    const loss = 10000 - p.hp;
    assert.ok(loss >= 8 && loss <= 25, `겹친 가스 피해 ${loss}`);
  });

  test('하드 회오리 군주: 하드에서만 무작위 보스로 뽑히고, 몸 둘레 회오리 반경 안은 0.5초마다 지속 피해, 날린 회오리는 바닥을 따라 가다 맞으면 띄워 날린다', () => {
    const rng = makeRng(11);
    let hardSeen = false;
    for (let i = 0; i < 300; i++) {
      assert.ok(!pickBosses(2, rng, []).includes('cyclone'), '노말은 뽑지 않는다');
      assert.ok(!pickBosses(2, rng, [], { difficulty: 'easy' }).includes('cyclone'));
      if (pickBosses(2, rng, [], { difficulty: 'hard' }).includes('cyclone')) hardSeen = true;
    }
    assert.ok(hardSeen, '하드는 뽑는다');
    // 둘레 회오리: 보스 옆 3 m에 서면 1초에 dps × 피해 배율만큼
    const { d, pos, P } = makeFlat({ startStage: 9, rules: { difficulty: 'hard' } });
    const S = d.internals.S, zs = d.internals.zombies;
    const Z = spawnOne(d, { boss: 'cyclone' });
    for (const [id, z] of zs) if (z !== Z) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];
    Z.state = 'move'; Z.body.pos = [pos.p1[0] + 3, 0, pos.p1[2]]; Z.speed = 0;
    Z.skillReady = Z.skillReady.map(() => Infinity); Z.attackReady = Infinity;
    const p = P('p1');
    p.hp = p.maxHp = 100000; p.shield = 0; p.invulnUntil = 0;
    step(d, Math.ceil(3000 / STEP));
    const want = Z.boss.aura.dps * dmgMul(S.stage) * 3;
    assert.ok(Math.abs(100000 - p.hp - want) <= want * 0.2, `3초 둘레 피해 ${100000 - p.hp} (기대 ${want.toFixed(1)})`);
    p.hp = 100000; pos.p1 = [Z.body.pos[0] - 9, 0, Z.body.pos[2]];
    step(d, Math.ceil(1000 / STEP));
    assert.equal(p.hp, 100000, '둘레 밖은 다치지 않는다');
    // 회오리 날리기: 발 높이로 날아가 맞으면 위로 띄운다
    const k = Z.boss.skills.findIndex((s) => s.proj === 'twister');
    Z.skillReady = Z.skillReady.map((t, i) => (i === k ? 0 : Infinity));
    let tw = null, knock = null;
    for (let i = 0; i < Math.ceil(5000 / STEP) && !knock; i++) {
      const seq = p.knockSeq;
      step(d);
      tw = tw || d.internals.projectiles.find((q) => q.kind === PROJECTILE_KINDS.twister);
      if (p.knockSeq !== seq) knock = p.knockV.slice();
    }
    assert.ok(tw && Math.abs(tw.pos[1] - 1) < 0.6, '발 높이에서 날아간다');
    assert.ok(knock && knock[1] >= 7, `맞으면 띄운다 ${knock}`);
  });

  test('하드 강시: 하드 8스테이지부터만 섞이고, 늘 높이(2 m 넘게) 뛰어다니며, 휘두르지 않고 내려앉을 때 밟아 피해와 강한 넉백을 준다', () => {
    const has = (mix) => mix.some((m) => m.type.id === 'jiangshi');
    assert.ok(has(zombieMix(8, 'hard')));
    assert.ok(!has(zombieMix(7, 'hard')) && !has(zombieMix(30)) && !has(zombieMix(30, 'easy')));
    const { d, pos, P } = makeFlat({ startStage: 8, rules: { difficulty: 'hard' } });
    const S = d.internals.S, zs = d.internals.zombies;
    const Z = spawnOne(d, { type: 'jiangshi' });
    for (const [id, z] of zs) if (z !== Z) zs.delete(id);
    S.queue.length = 0; S.queue.push({ type: 'walker' }); S.spawnAt = Infinity; S.birdAt = [];
    Z.state = 'move'; Z.body.pos = [pos.p1[0] + 6, 0, pos.p1[2]];
    const p = P('p1');
    p.hp = p.maxHp = 1000; p.shield = 0; p.invulnUntil = 0;
    let top = 0, wind = false, knock = null;
    for (let i = 0; i < Math.ceil(5000 / STEP) && !knock; i++) {
      const seq = p.knockSeq;
      step(d);
      top = Math.max(top, Z.body.pos[1]);
      if (Z.state === 'wind') wind = true;
      if (p.knockSeq !== seq) knock = p.knockV.slice();
    }
    assert.ok(top > 2, `뛴 높이 ${top.toFixed(2)} m`);
    assert.ok(!wind, '휘두르는 예고를 하지 않는다');
    assert.ok(knock, '내려앉으며 밟았다');
    assert.ok(p.hp < 1000, '밟히면 피해');
    assert.ok(knock[1] >= 6 && Math.hypot(knock[0], knock[2]) >= 10, `강한 넉백 ${knock.map((v) => v.toFixed(1))}`);
  });

  test('노말 스냅샷에는 난이도·갑옷 칸이 없다(예전 모양 그대로)', () => {
    const { d } = makeFlat({ startStage: 4 });
    spawnOne(d, { type: 'walker' });
    const snap = d.snapshot();
    assert.equal('df' in snap, false);
    assert.ok(snap.z.every((r) => r.length === 8));
    assert.equal(applyHordeSnapshot(snap).difficulty, 'normal');
  });
});
