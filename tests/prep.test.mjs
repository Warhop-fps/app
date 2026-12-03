/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 경기 준비물 받기(js/game/prep.js) 시험. 진행률이 크기로 무게를 두고, 같은 준비물은 한 번만 받고, 실패도 끝으로 세어 준비를 막지 않는지 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrep } from '../js/game/prep.js';

const deferred = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
const tick = () => new Promise((r) => setTimeout(r, 5));

test('준비물을 다 받아야 ready, 실패한 것도 끝으로 센다', async () => {
  const map = deferred(), ops = deferred(), gun = deferred();
  const calls = { map: 0, gun: 0 };
  const maps = { ensureMap: () => { calls.map++; return map.p; }, mapReady: () => false };
  const prep = createPrep({
    maps,
    loaders: { operators: () => ops.p, weapon: () => { calls.gun++; return gun.p; }, hasWeapon: (id) => id === 'ar_std', weaponBytes: () => 600000 },
  });
  let changes = 0;
  prep.onChange(() => changes++);
  const req = { mapId: 'alley', weapons: ['ar_std', 'ar_std', 'no_model'] };
  let s = prep.need(req);
  assert.deepEqual([s.ready, s.done, s.total, s.pct], [false, 0, 3, 0], '모형이 없는 무기는 세지 않는다');

  ops.res({});
  await tick();
  s = prep.need(req);
  assert.equal(s.done, 1);
  assert.ok(s.pct > 40 && s.pct < 60, '대원 모형(큰 파일)만 받았으면 절반쯤: ' + s.pct);
  assert.ok(changes >= 1);

  gun.rej(new Error('404'));
  map.res({});
  await tick();
  s = prep.need(req);
  assert.deepEqual([s.ready, s.pct], [true, 100]);
  assert.deepEqual(calls, { map: 1, gun: 1 }, '같은 준비물은 한 번만 받는다');
  prep.dispose();
});

test('이미 받아 둔 맵은 바로 끝이다', () => {
  const prep = createPrep({ maps: { ensureMap: () => new Promise(() => {}), mapReady: () => true } });
  assert.equal(prep.need({ mapId: 'alley' }).ready, true);
  prep.dispose();
});
