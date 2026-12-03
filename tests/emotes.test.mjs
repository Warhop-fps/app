/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 이모트 검증. 목록(번호·가격·기본 휠), 휠 정리 규칙, 춤 박자와 합성음 루프의 맞물림, 외부 음원이 없는지,
 *          새 동작의 길이와 포즈 값, 키프레임 흐름 곡선, 효과 사건과 소품을 확인한다.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { DEFAULT_EMOTE_WHEEL, EMOTES, EMOTE_IDS, EMOTE_WHEEL, emoteByCode, normalizeEmoteWheel } from '../js/core/consts.js';
import { EASES, EMOTE_ANIM_IDS, TRACKS, emoteEvents, emoteLength, emoteProp, fk, sampleEmote } from '../js/engine/emoteanim.js';
import { EMOTE_BPM, EMOTE_LOOP_BEATS, EMOTE_SOUNDS } from '../js/fx/audio.js';

const ROOT = new URL('../', import.meta.url);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
/** 이름·동작을 새로 만든 이모트(id는 저장 데이터 때문에 그대로) */
const REDONE = ['takeL', 'veggie', 'sideToSide', 'crissCross', 'tango', 'creamCheese', 'fromYou', 'selfie', 'heartPop', 'sitDown', 'airGuitar', 'shuffle'];
/** 손 모양 이름(engine/operator-model.js HAND_SHAPES와 같다. 그 파일은 three.js가 있어야 불러올 수 있어 소스에서 읽어 대조한다) */
const HAND_SHAPES = ['fist', 'grip', 'hold', 'flat', 'open', 'L', 'point', 'peace', 'thumb', 'horns'];
/** 효과 종류(engine/emote-fx.js FX_KINDS와 같다) */
const FX_KINDS = ['heart', 'spark', 'confetti', 'note', 'dust'];

describe('이모트 목록', () => {
  test('번호는 1부터 빈틈없이, 전송 칸(4비트)에 들어간다', () => {
    assert.deepEqual(EMOTES.map((e) => e.code), EMOTES.map((_, i) => i + 1));
    assert.ok(EMOTES.length <= 15);
    assert.equal(new Set(EMOTE_IDS).size, EMOTES.length);
    for (const e of EMOTES) assert.equal(emoteByCode(e.code), e);
  });

  test('작전 성공·무전 확인·수신호는 기본 지급이고 처음 휠에 있다', () => {
    for (const id of ['takeL', 'veggie', 'creamCheese']) {
      const e = EMOTES.find((x) => x.id === id);
      assert.equal(e.price, 0, id);
      assert.ok(DEFAULT_EMOTE_WHEEL.includes(id), id);
    }
    assert.equal(EMOTES.find((x) => x.id === 'veggie').name, '무전 확인');
    assert.equal(EMOTES.find((x) => x.id === 'crissCross').name, '몸풀기');
  });

  test('다른 게임 이모트의 이름은 쓰지 않는다', () => {
    const old = ['L을 가져가', '야채', '사이드 스텝', '크리스 크로스', '탱고', '크림치즈 허니', '당신에게서', '셀카'];
    for (const e of EMOTES) {
      assert.ok(!old.includes(e.name), `${e.id}: ${e.name}`);
      assert.ok(!old.some((n) => e.desc.includes(n)), `${e.id} 설명`);
    }
    assert.equal(new Set(EMOTES.map((e) => e.name)).size, EMOTES.length, '이름이 겹치지 않는다');
  });

  test('상점 이모트는 값이 있고, 기본 휠은 기본 지급 이모트 8개다', () => {
    const paid = EMOTES.filter((e) => e.price > 0).map((e) => e.id).sort();
    assert.deepEqual(paid, ['airGuitar', 'fromYou', 'heartPop', 'selfie', 'shuffle', 'sitDown']);
    const price = { fromYou: 600, selfie: 400, heartPop: 500, sitDown: 700, airGuitar: 900, shuffle: 1200 };
    for (const [id, p] of Object.entries(price)) assert.equal(EMOTES.find((e) => e.id === id).price, p, `${id}: 서버 가격표와 같은 값`);
    assert.equal(DEFAULT_EMOTE_WHEEL.length, EMOTE_WHEEL.SLOTS);
    assert.equal(new Set(DEFAULT_EMOTE_WHEEL).size, EMOTE_WHEEL.SLOTS);
    for (const id of DEFAULT_EMOTE_WHEEL) assert.equal(EMOTES.find((e) => e.id === id).price, 0, id);
    for (const e of EMOTES) assert.ok(typeof e.desc === 'string' && e.desc.length > 4, `${e.id} 설명`);
  });

  test('모든 이모트에 동작과 합성음이 있다', () => {
    assert.deepEqual([...EMOTE_ANIM_IDS], [...EMOTE_IDS]);
    assert.deepEqual([...EMOTE_SOUNDS], [...EMOTE_IDS], '합성음 순서 = 번호 순서(인덱스 + 1 = 번호)');
    for (const e of EMOTES) assert.equal(EMOTE_BPM[e.id], e.bpm, `${e.id} 합성음 박자 = 춤 박자`);
  });
});

describe('휠 정리 (normalizeEmoteWheel)', () => {
  test('기본값', () => {
    assert.deepEqual(normalizeEmoteWheel(), [...DEFAULT_EMOTE_WHEEL]);
    assert.deepEqual(normalizeEmoteWheel('broken'), [...DEFAULT_EMOTE_WHEEL]);
  });

  test('모르는 것·가지지 않은 것·겹친 것은 기본 휠로 채운다', () => {
    const got = normalizeEmoteWheel(['selfie', 'takeL', 'takeL', 7, '__proto__', 'cheer']);
    assert.equal(got.length, 8);
    assert.equal(new Set(got).size, 8);
    assert.ok(!got.includes('selfie'), '사지 않은 깃발 흔들기');
    assert.equal(got[1], 'takeL');
    assert.equal(got[5], 'cheer');
  });

  test('가진 이모트는 원하는 칸에 그대로 둔다', () => {
    const owns = () => true;
    const got = normalizeEmoteWheel(['selfie', 'fromYou', 'sideToSide'], owns);
    assert.deepEqual(got.slice(0, 3), ['selfie', 'fromYou', 'sideToSide']);
    assert.equal(got.length, 8);
    assert.deepEqual(normalizeEmoteWheel([...EMOTE_IDS].reverse(), owns), [...EMOTE_IDS].reverse().slice(0, 8), '9칸째부터는 버린다');
  });
});

describe('춤과 합성음의 박자', () => {
  test('반복형 이모트의 합성음 루프는 춤 한 주기의 정수 배라서 돌 때마다 다시 맞는다', () => {
    for (const e of EMOTES) {
      const loop = EMOTE_LOOP_BEATS[e.id];
      if (!e.loop) { assert.equal(loop, 0, `${e.id} 한 번형`); continue; }
      const dance = TRACKS[e.id].beats;
      assert.ok(Number.isInteger(loop) && loop > 0, `${e.id}: 루프 ${loop}박`);
      assert.equal(loop % dance, 0, `${e.id}: 루프 ${loop}박 · 춤 ${dance}박`);
    }
  });

  test('외부 음원을 읽지 않는다(이모트 음악은 모두 합성음)', () => {
    const src = readFileSync(new URL('js/fx/audio.js', ROOT), 'utf8');
    assert.ok(!src.includes('audio/emotes'), 'audio.js가 이모트 음원 폴더를 보지 않는다');
    assert.ok(!existsSync(new URL('js/fx/emote-key.js', ROOT)), '음원 묶음 풀기 코드 없음');
    assert.ok(!existsSync(new URL('audio/emotes/manifest.json', ROOT)), '음원 목록 없음');
  });

  test('새 동작의 한 주기 길이', () => {
    const expect = { takeL: [4, 120], veggie: [4, 100], sideToSide: [4, 116], crissCross: [8, 96], tango: [4, 112], creamCheese: [8, 104], fromYou: [8, 84], selfie: [8, 92],
      heartPop: [8, 108], sitDown: [8, 80], airGuitar: [8, 132], shuffle: [8, 124] };
    for (const [id, [beats, bpm]] of Object.entries(expect)) {
      assert.equal(EMOTES.find((e) => e.id === id).bpm, bpm, `${id} bpm`);
      assert.equal(TRACKS[id].beats, beats, `${id} 박 수`);
      assert.ok(near(emoteLength(id), (beats * 60) / bpm), `${id} 길이`);
    }
  });

  test('새 동작의 포즈는 어느 순간이든 유한한 값이고, 발은 바닥 근처에 있다', () => {
    for (const id of REDONE) {
      for (let t = 0; t < 12; t += 0.037) {
        const p = sampleEmote(id, t);
        assert.ok(p, `${id} ${t}`);
        for (const k of ['x', 'y', 'z', 'rx', 'ry', 'rz', 'air', 'foreR', 'foreL', 'kneeR', 'kneeL']) assert.ok(Number.isFinite(p[k]), `${id} ${k} @${t}`);
        for (const k of ['torso', 'head', 'armR', 'armL', 'legR', 'legL', 'handR', 'handL']) assert.ok(p[k].every(Number.isFinite), `${id} ${k} @${t}`);
        assert.ok(p.air >= 0 && p.air < 0.3, `${id} 공중 높이 @${t}`);
        const f = fk(p);
        assert.ok(Math.min(f.soleR[1], f.soleL[1]) > -0.03, `${id} 발이 바닥 아래로 꺼지지 않는다 @${t}`);
      }
    }
  });
});

describe('이모트 연출: 흐름 곡선·손 모양·효과·소품', () => {
  test('흐름 곡선은 0에서 시작해 1에서 끝나고, back만 1을 조금 넘는다', () => {
    for (const [name, fn] of Object.entries(EASES)) {
      assert.ok(near(fn(0), 0, 1e-9), `${name}(0)`);
      assert.ok(near(fn(1), 1, 1e-9), `${name}(1)`);
      let hi = 0;
      for (let t = 0; t <= 1.0001; t += 0.01) { const v = fn(Math.min(1, t)); assert.ok(v > -1e-9, `${name}(${t}) >= 0`); hi = Math.max(hi, v); }
      if (name === 'back') assert.ok(hi > 1.02 && hi < 1.25, `back이 지나치는 양 ${hi}`);
      else assert.ok(hi <= 1 + 1e-9, `${name} 최대 ${hi}`);
    }
    for (const id of EMOTE_IDS) for (const k of TRACKS[id].keys) assert.ok(EASES[k.ease], `${id} @${k.t}: ${k.ease}`);
  });

  test('키프레임 시각은 오름차순이고 한 주기 안에 있다', () => {
    for (const e of EMOTES) {
      const tr = TRACKS[e.id], len = tr.loop ? tr.beats : tr.seconds;
      for (let i = 0; i < tr.keys.length; i++) {
        assert.ok(tr.keys[i].t >= 0 && tr.keys[i].t <= len, `${e.id} 키 ${i}`);
        if (i) assert.ok(tr.keys[i].t >= tr.keys[i - 1].t, `${e.id} 키 ${i} 순서`);
      }
    }
  });

  test('포즈의 손 모양은 대원 모델이 아는 이름이다', () => {
    const src = readFileSync(new URL('js/engine/operator-model.js', ROOT), 'utf8');
    for (const name of HAND_SHAPES) assert.match(src, new RegExp(`\\b${name}: \\['`), `HAND_SHAPES.${name}`);
    for (const id of EMOTE_IDS) for (const k of TRACKS[id].keys) for (const side of ['shapeR', 'shapeL']) assert.ok(HAND_SHAPES.includes(k.p[side]), `${id} @${k.t} ${side}: ${k.p[side]}`);
    assert.ok(TRACKS.veggie.keys.some((k) => k.p.shapeR === 'thumb'), '무전 확인: 엄지 척');
    assert.ok(TRACKS.sitDown.keys.some((k) => k.p.shapeR === 'peace'), '잠깐 휴식: 브이');
    assert.ok(TRACKS.airGuitar.keys.some((k) => k.p.shapeR === 'horns'), '에어 기타: 뿔 모양');
  });

  test('효과 사건: 종류·자리·개수가 바르고, 그 박을 지날 때마다 한 번씩 터진다', () => {
    const fxSrc = readFileSync(new URL('js/engine/emote-fx.js', ROOT), 'utf8');
    for (const kind of FX_KINDS) assert.match(fxSrc, new RegExp(`\\b${kind}: Object\\.freeze`), `FX_KINDS.${kind}`);
    for (const e of EMOTES) {
      const tr = TRACKS[e.id];
      for (const f of tr.fx || []) {
        assert.ok(FX_KINDS.includes(f.kind), `${e.id}: ${f.kind}`);
        assert.ok(['handR', 'handL', 'hands', 'head', 'feet'].includes(f.at), `${e.id}: ${f.at}`);
        assert.ok(f.n >= 1 && f.n <= 24 && f.t >= 0 && f.t < (tr.loop ? tr.beats : tr.seconds), `${e.id} 효과 ${f.t}`);
      }
    }
    const beat = 60 / 108;   // 하트 날리기: 1·4·5·7박
    assert.deepEqual(emoteEvents('heartPop', 0, 0.9 * beat), []);
    assert.deepEqual(emoteEvents('heartPop', 0.9 * beat, 1.1 * beat).map((f) => f.t), [1]);
    assert.deepEqual(emoteEvents('heartPop', 3.9 * beat, 5.1 * beat).map((f) => f.t), [4, 5]);
    assert.deepEqual(emoteEvents('heartPop', 8.9 * beat, 9.1 * beat).map((f) => f.t), [1], '다음 주기에 다시 터진다');
    // 한 주기를 작은 걸음으로 지나면 효과마다 정확히 한 번
    let count = 0;
    for (let t = 0; t < 8 * beat - 1e-9; t += beat / 7) count += emoteEvents('heartPop', t, Math.min(8 * beat, t + beat / 7)).length;
    assert.equal(count, TRACKS.heartPop.fx.length);
    assert.deepEqual(emoteEvents('salute', 0, 3), [], '효과가 없는 이모트');
    assert.deepEqual(emoteEvents('heartPop', 2, 2), [], '시간이 흐르지 않으면 없다');
    assert.deepEqual(emoteEvents('없는 이모트', 0, 1), []);
  });

  test('소품: 깃발 흔들기는 깃발, 쌍안경 정찰은 쌍안경을 들고 나머지는 빈손이다', () => {
    const gear = readFileSync(new URL('js/engine/operator-gear.js', ROOT), 'utf8');
    for (const e of EMOTES) {
      const want = e.id === 'selfie' ? 'flag' : e.id === 'fromYou' ? 'binoculars' : null;
      assert.equal(emoteProp(e.id), want, e.id);
      assert.equal(emoteProp(e.code), want, `${e.id} 번호로`);
      if (want) assert.match(gear, new RegExp(`\\n  ${want}: \\(`), `소품 지오메트리 ${want}`);
    }
    assert.equal(emoteProp('없는 이모트'), null);
  });

  test('승전 스텝의 한 바퀴는 되감기지 않는다(엉덩이 회전이 늘 앞으로만 돈다)', () => {
    const beat = 60 / 124;
    let prev = sampleEmote('shuffle', 4 * beat).ry;
    for (let b = 4.02; b < 5.5; b += 0.02) {
      const ry = sampleEmote('shuffle', b * beat).ry;
      assert.ok(ry >= prev - 1e-9, `${b}박: ${ry} < ${prev}`);
      prev = ry;
    }
    assert.ok(prev > 6, '거의 한 바퀴');
    assert.ok(Math.abs(sampleEmote('shuffle', 5.51 * beat).ry) < 1e-9, '돌고 나면 0으로 이어진다(같은 방향)');
  });
});
