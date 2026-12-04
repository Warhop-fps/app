/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 꾸밈 설정(maps/dress)과 새 비밀 스팟·이스터 에그를 확인한다. 암거 굴은 앉아야만 지나가고, 중계 기지 컨테이너 지붕에서는
 *          폭파 구역이 보이지 않고, 우물 에그는 턱에 올라서야만 울리고, docs/MAP_SECRETS.md가 모든 비밀을 적고 있는지 본다.
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAYER, MATS } from '../js/core/consts.js';
import { MAPS, MAP_IDS } from '../js/maps/index.js';
import { buildCollision, validateMap } from '../js/maps/collision.js';
import { moveCharacter, lineOfSight, overlapsCapsule } from '../js/engine/physics.js';
import { stepTriggers } from '../js/engine/triggers.js';
import { DRESS, dressFor } from '../js/maps/dress/index.js';

const DT = 1 / 60;
const doc = readFileSync(new URL('../docs/MAP_SECRETS.md', import.meta.url), 'utf8');
const lang = readFileSync(new URL('../js/fx/audio.js', import.meta.url), 'utf8');

/** 몸을 (vx, vz)로 걸려 보낸다. 키 height. 지나간 자리에서 발동한 비밀 id를 모은다 */
function walk(world, from, vel, seconds, height) {
  const body = { pos: from.slice(), vel: [0, 0, 0], onGround: true };
  const state = {}, found = new Set();
  for (let i = 0; i < seconds / DT; i++) {
    moveCharacter(world, body, { x: vel[0], z: vel[1] }, DT, { height });
    for (const s of stepTriggers(world, body, height, state, DT).secrets) found.add(s.id);
  }
  return { body, found };
}

describe('맵 꾸밈 설정', () => {
  test('모든 맵이 설정을 받고, dress:false면 꾸미지 않는다', () => {
    for (const id of MAP_IDS) {
      const cfg = dressFor(MAPS[id]);
      assert.ok(cfg && typeof cfg === 'object', `${id}: 설정이 있어야 한다`);
      assert.ok(Array.isArray(cfg.props) && Array.isArray(cfg.decals), `${id}: props·decals는 배열`);
      assert.ok(cfg.contact >= 0 && cfg.contact <= 1.5, `${id}: contact`);
    }
    assert.equal(dressFor({ id: 'alley', dress: false }), null);
    assert.equal(dressFor(null), null);
    assert.ok(dressFor({ id: 'brand_new_map' }), '새 맵은 기본 설정을 받는다');
  });
  test('맵 파일에 적은 dress가 가장 나중에 덮는다', () => {
    const cfg = dressFor({ id: 'alley', dress: { contact: 0.2, backdrop: { kind: 'none' }, props: [{ type: 'car', x: 1, z: 2 }] } });
    assert.equal(cfg.contact, 0.2);
    assert.equal(cfg.backdrop.kind, 'none');
    assert.equal(cfg.props.length, (DRESS.alley.props || []).length + 1);
  });
  test('설정에 있는 맵 id는 모두 실제 맵이고, skin은 충돌 재질을 바꾸지 않는다', () => {
    for (const id of Object.keys(DRESS)) assert.ok(MAP_IDS.includes(id), `${id}는 MAP_IDS에 없다`);
    assert.equal(dressFor(MAPS.longshot).skin.sand, 'sandstone');
    assert.ok(!MATS.includes('sandstone'), 'sandstone은 꾸밈 전용이라 맵 데이터의 mat로 쓸 수 없다');
    for (const s of MAPS.longshot.solids) assert.notEqual(s.mat, 'sandstone');
  });
  test('안개 끝 거리는 꾸밈이 바꾸지 않는다(봇 시야와 묶여 있다)', () => {
    for (const [id, cfg] of Object.entries(DRESS)) assert.ok(!cfg.theme || cfg.theme.fog === undefined, `${id}: theme.fog는 적지 않는다`);
  });
});

describe('비밀 스팟과 이스터 에그', () => {
  test('모든 맵의 비밀이 형식 검사를 통과하고 id가 맵을 넘어서도 겹치지 않는다', () => {
    const seen = new Set();
    for (const id of MAP_IDS) {
      const data = MAPS[id];
      const check = validateMap(data);
      assert.deepEqual(check.errors, [], `${id}: 형식 오류`);
      for (const s of data.secrets || []) {
        assert.ok(!seen.has(s.id), `${s.id}: id가 겹친다`);
        seen.add(s.id);
        assert.ok(s.id.startsWith(id.split('_')[0]) || s.id.startsWith(id), `${s.id}: 맵 id로 시작한다`);
        if (s.egg) {
          assert.equal(s.points, 0, `${s.id}: 이스터 에그는 보상이 없다`);
          assert.ok(s.say && s.sayEn, `${s.id}: 한마디(say, sayEn)가 있어야 한다`);
          if (s.sound) assert.ok(new RegExp(`^  ${s.sound}: \\{`, 'm').test(lang), `${s.id}: 소리 ${s.sound}가 fx/audio.js에 있어야 한다`);
        }
      }
    }
  });
  test('docs/MAP_SECRETS.md가 모든 비밀 id를 적고 있다', () => {
    for (const id of MAP_IDS) for (const s of MAPS[id].secrets || []) assert.ok(doc.includes('`' + s.id + '`'), `${s.id}가 문서에 없다`);
  });

  test('재개발 공터 암거 굴: 앉으면 지나가며 비밀이 잡히고, 서서는 들어가지 못한다', () => {
    const { world } = buildCollision(MAPS.lot);
    const z = (-13 + 0.3 + -11.26) / 2;
    const crouched = walk(world, [-9.6, 0, z], [PLAYER.CROUCH_SPEED, 0], 3, PLAYER.CROUCH_HEIGHT);
    assert.ok(crouched.body.pos[0] > -5.2, `앉은 몸이 굴을 빠져나온다(x ${crouched.body.pos[0].toFixed(2)})`);
    assert.ok(crouched.found.has('lot_culvert'), '굴 안에서 비밀이 잡힌다');
    const standing = walk(world, [-9.6, 0, z], [PLAYER.CROUCH_SPEED, 0], 3, PLAYER.HEIGHT);
    assert.ok(standing.body.pos[0] < -8.5, `선 몸은 입구에서 막힌다(x ${standing.body.pos[0].toFixed(2)})`);
    assert.ok(!standing.found.has('lot_culvert'));
    // 굴 안에서는 일어설 수 없고, 굴 위에는 올라설 수 없다(막이)
    assert.ok(overlapsCapsule(world, -7, 0, z, PLAYER.RADIUS - 0.02, PLAYER.HEIGHT), '굴 안에서 일어서면 머리가 걸린다');
    assert.ok(overlapsCapsule(world, -7, 1.5, z, PLAYER.RADIUS - 0.02, PLAYER.HEIGHT), '굴 위는 막이가 덮는다');
    // 돌린 동쪽 굴에는 보상이 없다(보상은 한 번)
    assert.equal(MAPS.lot.secrets.filter((s) => s.id.startsWith('lot_culvert')).length, 1);
  });

  test('중계 기지 컨테이너 지붕: 어느 자리에서 서거나 뛰어도 폭파 구역 안이 보이지 않는다', () => {
    const { world } = buildCollision(MAPS.relay);
    const perch = MAPS.relay.secrets.find((s) => s.id === 'relay_container_roof');
    assert.ok(perch);
    let rays = 0;
    for (const site of MAPS.relay.mission.sites) {
      for (let px = perch.x - perch.w / 2 + 0.4; px <= perch.x + perch.w / 2 - 0.4; px += 0.8) {
        for (let pz = perch.z - perch.d / 2 + 0.4; pz <= perch.z + perch.d / 2 - 0.4; pz += 0.6) {
          for (const eye of [perch.y + PLAYER.CROUCH_EYE, perch.y + PLAYER.EYE, perch.y + PLAYER.EYE + 1.2]) {
            for (let sx = site.x - site.w / 2 + 0.3; sx <= site.x + site.w / 2 - 0.3; sx += 1.4) {
              for (let sz = site.z - site.d / 2 + 0.3; sz <= site.z + site.d / 2 - 0.3; sz += 1.4) {
                for (const sy of [site.y + 0.3, site.y + 1.0, site.y + 1.7]) {
                  rays++;
                  assert.ok(!lineOfSight(world, [px, eye, pz], [sx, sy, sz]), `지붕 (${px.toFixed(1)}, ${eye.toFixed(1)}, ${pz.toFixed(1)})에서 ${site.id} 구역 (${sx.toFixed(1)}, ${sy.toFixed(1)}, ${sz.toFixed(1)})이 보인다`);
                }
              }
            }
          }
        }
      }
    }
    assert.ok(rays > 5000, `시선 ${rays}개를 쏘아 본다`);
  });

  test('항구 골목 우물 에그: 바닥에서는 뛰어도 울리지 않고 턱에 올라서면 울린다', () => {
    const { world } = buildCollision(MAPS.alley);
    const hit = (pos) => {
      const state = {};
      return stepTriggers(world, { pos, vel: [0, 0, 0], onGround: true }, PLAYER.HEIGHT, state, DT).secrets.map((s) => s.id);
    };
    assert.deepEqual(hit([1.75, 0, 0]), [], '우물에 붙어 선 사람');
    assert.deepEqual(hit([1.75, 1.2, 0]), [], '우물 옆에서 뛴 사람(머리는 높지만 턱 밖)');
    assert.deepEqual(hit([0.95, 0.9, 0]), ['alley_well'], '턱 위에 선 사람');
    const egg = MAPS.alley.secrets.find((s) => s.id === 'alley_well');
    assert.equal(egg.egg, true);
  });

  test('휴게소 자판기 에그: 자판기 앞에 바짝 서야 울린다', () => {
    const { world } = buildCollision(MAPS.restarea);
    const state = {};
    const at = (x, z) => stepTriggers(world, { pos: [x, 0, z], vel: [0, 0, 0], onGround: true }, PLAYER.HEIGHT, state, DT).secrets.map((s) => s.id);
    assert.deepEqual(at(-12.95, -1.6), [], '한 걸음 떨어진 자리');
    // 자판기 진열창 유리 앞면(z −3.32)에 몸이 닿기 직전 자리
    assert.deepEqual(at(-12.95, -2.97), ['restarea_vending']);
    assert.ok(!overlapsCapsule(world, -12.95, 0, -2.97, PLAYER.RADIUS - 0.02, PLAYER.HEIGHT), '그 자리에 설 수 있다');
  });
});
