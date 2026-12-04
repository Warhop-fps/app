/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 전투 분석 장비를 확인한다. 어느 캐릭터가 쓰는지(avatarHasIntel), 표시 계산(남은 체력·깎은 조각·3초 피해 합계·처치·조준 표시·고르기),
 *          그리고 World·세션·연습장·HUD가 그 값을 잇는 길(소스 글자)을 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { AVATARS, AVATAR_IDS, avatarHasIntel, isCoinOnlyAvatar } from '../js/core/avatar-defs.js';
import { intelHit, intelAim, intelPick, intelState, intelDamageText, INTEL_WINDOW_MS, INTEL_SHOW_MS, INTEL_LOW } from '../js/ui/intel.js';
import hudLang from '../js/core/lang/hud.js';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');
const INTEL_IDS = ['av_medic', 'av_marksman', 'av_pilot', 'av_specter', 'av_mech', 'av_nova', 'av_gust', 'av_vector', 'av_baekho', 'av_titan', 'av_idol_m', 'av_idol_f'];

describe('전투 분석 장비를 쓰는 캐릭터', () => {
  test('캐릭터 19종 가운데 기본 7종을 뺀 12종만 쓴다', () => {
    assert.equal(AVATAR_IDS.length, 19);
    assert.deepEqual(AVATAR_IDS.filter((id) => avatarHasIntel(id)), INTEL_IDS);
    for (const id of AVATAR_IDS) assert.equal(avatarHasIntel(id), INTEL_IDS.includes(id), id);
    for (const id of ['av_trooper', 'av_scout', 'av_sapper', 'av_signal', 'av_ranger', 'av_night', 'av_heavy']) assert.equal(avatarHasIntel(id), false, id);
  });

  test('모르는 id·빈 값은 기본 캐릭터로 보아 쓰지 않는다', () => {
    for (const bad of [undefined, null, '', 'av_nope', 'nova', 7, {}, ['av_nova']]) assert.equal(avatarHasIntel(bad), false, String(bad));
  });

  test('등급과 맞물린다: 기본 등급은 쓰지 않고 그 밖의 등급은 모두 쓴다. 코인 전용은 일곱', () => {
    for (const a of AVATARS) assert.equal(a.intel, a.tier !== 'standard', a.id);
    assert.deepEqual(AVATAR_IDS.filter((id) => isCoinOnlyAvatar(id)), ['av_nova', 'av_gust', 'av_vector', 'av_baekho', 'av_titan', 'av_idol_m', 'av_idol_f']);
  });
});

describe('intelHit: 맞힌 결과 → 표시 값', () => {
  test('남은 체력·비율·방금 깎은 조각·피해 글자', () => {
    const v = intelHit(null, { key: 'b1', hp: 66, maxHp: 100, amount: 34 }, 1000);
    assert.equal(v.key, 'b1');
    assert.equal(v.passive, false);
    assert.equal(v.hp, 66);
    assert.equal(v.maxHp, 100);
    assert.ok(Math.abs(v.ratio - 0.66) < 1e-9);
    assert.ok(Math.abs(v.chip - 0.34) < 1e-9);
    assert.equal(v.amount, 34);
    assert.equal(v.total, 34);
    assert.equal(v.hits, 1);
    assert.equal(v.kill, false);
    assert.equal(v.hpText, '66');
    assert.equal(v.hitText, '−34');
    assert.equal(v.totalText, '', '첫 타격에는 합계를 적지 않는다');
    assert.equal(intelState(v), 'hit');
  });

  test('같은 적을 3초 안에 다시 맞히면 피해를 더한다', () => {
    const a = intelHit(null, { key: 'b1', hp: 70, maxHp: 100, amount: 30 }, 0);
    const b = intelHit(a, { key: 'b1', hp: 42, maxHp: 100, amount: 28 }, INTEL_WINDOW_MS);
    assert.equal(b.total, 58);
    assert.equal(b.hits, 2);
    assert.equal(b.hitText, '−28');
    assert.equal(b.totalText, '−58');
    const c = intelHit(b, { key: 'b1', hp: 12, maxHp: 100, amount: 30 }, INTEL_WINDOW_MS + 500);
    assert.equal(c.total, 88);
    assert.equal(c.hits, 3);
  });

  test('3초가 지났거나 다른 적이면 새로 센다', () => {
    const a = intelHit(null, { key: 'b1', hp: 70, maxHp: 100, amount: 30 }, 0);
    const late = intelHit(a, { key: 'b1', hp: 40, maxHp: 100, amount: 30 }, INTEL_WINDOW_MS + 1);
    assert.equal(late.total, 30);
    assert.equal(late.hits, 1);
    assert.equal(late.totalText, '');
    const other = intelHit(a, { key: 'b2', hp: 80, maxHp: 100, amount: 20 }, 100);
    assert.equal(other.total, 20);
    assert.equal(other.hits, 1);
    // key가 없으면 누구인지 몰라 잇지 않는다
    const anon = intelHit(intelHit(null, { hp: 70, amount: 30 }, 0), { hp: 40, amount: 30 }, 100);
    assert.equal(anon.hits, 1);
    // 시계가 뒤로 갔으면 잇지 않는다
    assert.equal(intelHit(a, { key: 'b1', hp: 40, maxHp: 100, amount: 30 }, -5).hits, 1);
  });

  test('처치: 막대가 비고, 그 뒤의 타격(부활한 적)은 새로 센다', () => {
    const a = intelHit(null, { key: 'b1', hp: 20, maxHp: 100, amount: 80 }, 0);
    const k = intelHit(a, { key: 'b1', hp: 0, maxHp: 100, amount: 20, kill: true, head: true }, 400);
    assert.equal(k.kill, true);
    assert.equal(k.hp, 0);
    assert.equal(k.ratio, 0);
    assert.ok(Math.abs(k.chip - 0.2) < 1e-9);
    assert.equal(k.total, 100);
    assert.equal(k.totalText, '−100');
    assert.equal(k.head, true);
    assert.equal(intelState(k), 'kill');
    const again = intelHit(k, { key: 'b1', hp: 75, maxHp: 100, amount: 25 }, 900);
    assert.equal(again.total, 25);
    assert.equal(again.hits, 1);
    // hp가 0이면 kill을 안 줘도 처치로 본다. kill인데 hp가 남아 왔으면 0으로 그린다
    assert.equal(intelHit(null, { key: 'x', hp: 0, amount: 10 }, 0).kill, true);
    assert.equal(intelHit(null, { key: 'x', hp: 30, amount: 10, kill: true }, 0).hp, 0);
  });

  test('값을 자른다: 체력은 0~최대, 조각은 최대 체력을 넘지 않는다', () => {
    const over = intelHit(null, { key: 'x', hp: 250, maxHp: 100, amount: 40 }, 0);
    assert.equal(over.hp, 100);
    assert.equal(over.ratio, 1);
    assert.equal(over.chip, 0);
    const big = intelHit(null, { key: 'x', hp: 90, maxHp: 100, amount: 400 }, 0);
    assert.ok(Math.abs(big.chip - 0.1) < 1e-9, '깎은 조각은 막대 밖으로 나가지 않는다');
    assert.equal(big.hitText, '−400');
    const neg = intelHit(null, { key: 'x', hp: 50, maxHp: 100, amount: -20 }, 0);
    assert.equal(neg.amount, 0);
    assert.equal(neg.hitText, '−0');
    // 최대 체력이 없거나 이상하면 100, 소수는 반올림
    assert.equal(intelHit(null, { key: 'x', hp: 33.4, amount: 12.6 }, 0).maxHp, 100);
    assert.equal(intelHit(null, { key: 'x', hp: 33.4, amount: 12.6 }, 0).hpText, '33');
    assert.equal(intelHit(null, { key: 'x', hp: 33.4, amount: 12.6 }, 0).hitText, '−13');
    assert.equal(intelHit(null, { key: 'x', hp: 150, maxHp: 200, amount: 50 }, 0).ratio, 0.75);
    assert.equal(intelHit(null, { key: 'x', hp: 5, maxHp: 0, amount: 1 }, 0).maxHp, 1);
  });

  test('반샷은 half·halfShot 어느 이름이든 받고, 입력이 없으면 null', () => {
    assert.equal(intelHit(null, { key: 'x', hp: 50, amount: 50, half: true }, 0).half, true);
    assert.equal(intelHit(null, { key: 'x', hp: 50, amount: 50, halfShot: true }, 0).half, true);
    assert.equal(intelHit(null, { key: 'x', hp: 50, amount: 50 }, 0).half, false);
    for (const bad of [null, undefined, 3, 'x']) assert.equal(intelHit(null, bad, 0), null);
  });

  test('intelDamageText', () => {
    assert.equal(intelDamageText(34), '−34');
    assert.equal(intelDamageText(0), '−0');
    assert.equal(intelDamageText('x'), '−0');
    assert.equal(intelDamageText(-9), '−0');
  });
});

describe('intelAim · intelPick: 조준 표시와 고르기', () => {
  test('조준 표시는 체력만 있고 피해 숫자가 없다', () => {
    const v = intelAim({ key: 'b1', hp: 80, maxHp: 100 });
    assert.equal(v.passive, true);
    assert.equal(v.hp, 80);
    assert.equal(v.ratio, 0.8);
    assert.equal(v.chip, 0);
    assert.equal(v.hpText, '80');
    assert.equal(v.hitText, '');
    assert.equal(v.totalText, '');
    assert.equal(intelState(v), 'aim');
    assert.equal(intelAim({ key: 'b1', hp: 180, maxHp: 100 }).hp, 100);
  });

  test('체력을 모르거나 0 이하면 조준 표시가 없다', () => {
    for (const bad of [null, undefined, {}, { key: 'x' }, { key: 'x', hp: null }, { key: 'x', hp: '' }, { key: 'x', hp: NaN }, { key: 'x', hp: 0 }, { key: 'x', hp: -3 }]) assert.equal(intelAim(bad), null);
  });

  test('조준 표시 뒤에 맞히면 합계는 그 타격부터 센다', () => {
    const v = intelHit(intelAim({ key: 'b1', hp: 100, maxHp: 100 }), { key: 'b1', hp: 70, maxHp: 100, amount: 30 }, 50);
    assert.equal(v.hits, 1);
    assert.equal(v.total, 30);
  });

  test('맞힌 표시가 2.5초 동안 먼저고, 그 뒤에는 조준 표시, 둘 다 없으면 null', () => {
    const hit = intelHit(null, { key: 'b1', hp: 60, maxHp: 100, amount: 40 }, 1000);
    const aim = intelAim({ key: 'b2', hp: 90, maxHp: 100 });
    assert.equal(intelPick(hit, aim, 1000), hit);
    assert.equal(intelPick(hit, aim, 1000 + INTEL_SHOW_MS - 1), hit);
    assert.equal(intelPick(hit, aim, 1000 + INTEL_SHOW_MS), aim);
    assert.equal(intelPick(hit, null, 1000 + INTEL_SHOW_MS), null);
    assert.equal(intelPick(null, aim, 0), aim);
    assert.equal(intelPick(null, null, 0), null);
    assert.equal(intelState(null), '');
  });

  test('피해를 잇는 시간(3초)이 표시 시간(2.5초)보다 길고, 위험 색 기준은 25%다', () => {
    assert.equal(INTEL_WINDOW_MS, 3000);
    assert.equal(INTEL_SHOW_MS, 2500);
    assert.ok(INTEL_WINDOW_MS > INTEL_SHOW_MS);
    assert.equal(INTEL_LOW, 0.25);
  });
});

describe('전투 분석 장비 연결', () => {
  const world = read('js/game/world.js');
  const hud = read('js/ui/hud.js');

  test('World: 내 캐릭터가 그 장비를 쓰고 좀비 모드가 아닐 때만 켠다', () => {
    assert.match(world, /function intelOn\(\) \{\s*return mode !== 'zombie' && avatarHasIntel\(ctx\.account \? ctx\.account\.avatar : null\);/);
    assert.match(world, /function intelFeedback\(o, head, half, kill\) \{[^}]*!intelOn\(\)\) return;/);
    assert.match(world, /if \(alive && !emoteLocal && thirdAmount\(\) < 0\.01 && intelOn\(\)\) \{/);
    assert.match(world, /intelFeedback\(o, head, half, kill\);/);
  });

  test('World: 조준 표시는 사격과 같은 길로 보고(벽·아군), 연막과 60 m 밖은 보지 않는다. 초당 10번', () => {
    assert.match(world, /const INTEL_RANGE = 60;/);
    assert.match(world, /const INTEL_AIM_MS = 100;/);
    assert.match(world, /traceShot\(map\.world, eye, player\.getAimDir\(\), INTEL_RANGE, shotTargets\(targets\(\), mode, local\.team\)\)/);
    assert.match(world, /a\.alive && a\.hp > 0 && intelEnemy\(a\) && !smoke\.blocks\(eye, hit\.point, clock\)/);
    assert.match(world, /passive: true \};/);
  });

  test('World: 액터의 남은 체력·최대 체력을 setActorState에서 받아 둔다(0 밑으로 내려가지 않는다)', () => {
    assert.match(world, /if \(s\.hp != null && Number\.isFinite\(\+s\.hp\)\) a\.hp = Math\.max\(0, \+s\.hp\);/);
    assert.match(world, /if \(s\.maxHp != null && \+s\.maxHp > 0 && Number\.isFinite\(\+s\.maxHp\)\) a\.maxHp = \+s\.maxHp;/);
  });

  test('세션·연습장: 맞힌 사람·남은 체력·최대 체력을 feedbackDamage와 setActorState로 넘긴다', () => {
    const session = read('js/game/session.js');
    const practice = read('js/game/practice.js');
    assert.match(session, /incoming: false, victimId: victim, hp, maxHp: \(c\.view && c\.view\.rules && c\.view\.rules\.hp\) \|\| DEFAULT_RULES\.hp, part: e\.part \}\);/);
    assert.match(session, /st\.hp = vp\.hp; st\.maxHp = /);
    assert.match(practice, /incoming: false, victimId: ev\.victim, hp: ev\.hp, maxHp: match\.rules\.hp, part: ev\.part \}\);/);
    assert.match(practice, /hp: b\.hp, maxHp: match\.rules\.hp, slot: held\.slot/);
  });

  test('HUD: enemyIntel을 내보내고 reset이 지운다. 글자는 두 언어 표에 있다', () => {
    assert.match(hud, /multiKill, enemyIntel, reset,/);
    // World가 보는 것은 ui/index.js의 hud 묶음이다. 거기에 없으면 World가 조용히 건너뛴다(화면에 아무것도 뜨지 않는다)
    assert.match(read('js/ui/index.js'), /enemyIntel: \(o\) => hud\.enemyIntel\(o\)/);
    assert.match(hud, /clearMultiKill\(\);\s*clearIntel\(\);/);
    for (const key of ['hud.intelKill', 'hud.intelTotal']) {
      assert.ok(Array.isArray(hudLang[key]) && hudLang[key].length === 2 && hudLang[key].every((s) => typeof s === 'string' && s), key);
    }
    assert.match(hudLang['hud.intelTotal'][0], /\{n\}/);
    assert.match(hudLang['hud.intelTotal'][1], /\{n\}/);
  });

  test('화면: 커서 화면·이모트·관전 중에는 감추고, 움직임 줄이기 설정을 따른다', () => {
    const css = read('css/fps.css');
    assert.match(css, /\.sk-ui\.sk-cursor \.sk-intel, \.sk-ui\.sk-emo-open \.sk-intel, \.sk-hud\.is-emote \.sk-intel, \.sk-hud\.is-down \.sk-intel,/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.sk-intel, \.sk-intel-fill \{ transition: none; \}\s*\.sk-intel-chip\.is-pop \{ animation: none; \}/);
  });
});
