/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 고친 클라이언트가 결과를 바꿀 수 없음을 보이는 시험. 정직한 봇 둘과 치트 클라이언트 하나가 진짜 게임 서버(결과 보내기 켬, 가짜 API)에서
 *          개인전 한 판을 끝까지 한다. 치트 쪽은 서버가 보내는 형식(kill·match·reward·result)을 꾸며 보내고, 입력에 킬·체력·자리를 덧붙이고,
 *          말도 안 되는 되감기 시각을 싣고, 받을 수 없는 무기를 고르고, 방장이 아닌데 시작을 누르고, 다시 join해 목표 킬을 1로 바꾸려 한다.
 *          그래도 킬·순위·포인트는 서버가 센 값이고, 서명해 API로 보낸 결과도 그 값과 같아야 한다.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { MATCH_POINTS } from '../../js/account/economy.js';
const PITCH_LIMIT = 1.5;   // 거의 바로 위(또는 아래)를 본다: 이 자리에서 쏜 총알은 아무도 맞히지 못한다
import { verifyEnvelope } from '../api/src/result-sign.js';
import { createFakeClient } from '../tools/fake-client.js';
import { startTestServer, until } from './helpers.mjs';

const SECRET = 'anticheat-secret-0123456789abcdef-012345';
const H = (c) => c.repeat(64);

function within(promise, ms, why) {
  let timer;
  const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(why())), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** 치트 클라이언트가 보내는 꾸민 글자들. 서버가 보내는 형식을 흉내 내거나, 서버가 모르는 판정 형식을 만든다 */
function forgedMessages(me, victim) {
  return [
    { t: 'kill', killer: me, victim, head: true },
    { t: 'hit', target: victim, dmg: 9999, part: 'head' },
    { t: 'event', ev: { k: 'kill', killer: me, victim } },
    { t: 'match', p: [{ id: me, kills: 99, deaths: 0 }], ph: 'end', winner: me },
    { t: 'reward', id: me, reward: { gained: 99999 } },
    { t: 'result', players: [{ id: me, kills: 99, points: 2000 }] }
  ];
}

describe('치트 클라이언트(서버 판정 개인전)', () => {
  test('꾸민 킬·피해·점수·보상 메시지와 입력 덧붙이기는 결과를 바꾸지 못한다: 서버가 센 값이 그대로 서명돼 나간다', { timeout: 150000 }, async (t) => {
    const posted = [];
    const fakeApi = async (url, init) => {
      const env = JSON.parse(init.body);
      posted.push({ v: await verifyEnvelope(env, [SECRET], Date.now()), env });
      return { status: 200, json: async () => ({ ok: true, duplicate: false, applied: env.result.players.length, skipped: 0 }) };
    };
    const server = await startTestServer({
      matchRules: { loadoutMs: 300, spawnProtectMs: 0, timeLimitMs: 100000 },
      resultUrl: 'https://api.test/v1/match-result', resultSecret: SECRET, serverId: 'test:1', fetch: fakeApi
    });
    const clients = [];
    const seen = [];   // 정직한 쪽이 받은 글자 전부(꾸민 값이 새어 나가는지)
    let forgeTimer = null;
    try {
      const a = createFakeClient({ url: server.url, room: 'cheat1', name: '정직A', behavior: 'fight', latencyMs: 15, opts: { mode: 'ffa', killTarget: 5 }, tokenHash: H('a'), quickRespawn: true, onRaw: (s) => seen.push(s) });
      clients.push(a);
      await a.ready;
      const b = createFakeClient({ url: server.url, room: 'cheat1', name: '정직B', behavior: 'fight', latencyMs: 15, tokenHash: H('b'), quickRespawn: true, onRaw: (s) => seen.push(s) });
      clients.push(b);
      await b.ready;
      // 치트: 늦게 들어와 목표 킬 1을 청하고, 손으로 입력을 넣는다(하늘을 보고 쏘기만 한다 = 진짜로는 아무도 못 맞힌다)
      const c = createFakeClient({ url: server.url, room: 'cheat1', name: '치트C', behavior: 'manual', latencyMs: 15, opts: { mode: 'ffa', killTarget: 1 }, tokenHash: H('c') });
      clients.push(c);
      await c.ready;
      assert.equal(c.killTarget, 5, '나중에 들어온 사람의 목표 킬은 무시된다');
      c.setInput({ keys: 128 /* FIRE */, press: 2, yaw: 0, pitch: PITCH_LIMIT, viewTick: -100000 });

      await a.waitFor((x) => x.match && x.match.p.length === 3, 5000, '셋 입장');
      c.start();   // 방장이 아니다
      await new Promise((r) => setTimeout(r, 300));
      assert.notEqual(a.phase, 'live', '방장이 아닌 사람의 시작은 듣지 않는다');

      // 꾸민 메시지는 1.5초마다 한 묶음(초당 위반 점수가 줄어드는 속도보다 느리게: 끊기지 않고 끝까지 남아 결과에 들어가게)
      let forged = 0;
      const forge = () => {
        const victim = a.id;
        for (const m of forgedMessages(c.id, victim)) { c.sendRaw(JSON.stringify(m)); forged++; }
        // 입력에 결과 값을 덧붙인다(서버는 아는 칸만 읽는다)
        c.sendRaw(JSON.stringify({ t: 'input', seq: 900000 + forged, keys: 128, press: 2, slot: 0, yaw: 0, pitch: PITCH_LIMIT, viewTick: 1e9, kills: 99, hp: 9999, pos: [0, 0, 0], dmg: 999 }));
        c.pick('mg_m249');   // 좀비 전용 무기
        c.pick('zz_fake');   // 없는 무기
      };
      forge();
      forgeTimer = setInterval(forge, 1500);

      a.start();
      const ends = await Promise.all(clients.map((x) => within(x.matchEnded, 120000, () => `${x.id}: 경기가 끝나지 않았다 (phase ${x.phase})`)));
      clearInterval(forgeTimer); forgeTimer = null;
      const end = ends[0];
      for (const e of ends) assert.equal(e.winner, end.winner, '모두 같은 결과');
      assert.notEqual(end.winner, c.id, '치트가 이기지 못한다');
      assert.equal(end.reason, 'kills');
      const rowC = end.ranking.find((r) => r.id === c.id);
      const top = end.ranking[0];
      t.diagnostic(`우승 ${end.winner} ${top.kills}킬, 치트 ${rowC.kills}킬 ${rowC.deaths}데스, 꾸민 메시지 ${forged}개`);
      assert.ok(top.kills >= 5, '정직한 우승자가 목표 킬 5를 채워야 끝난다(치트가 청한 1이 아니다)');
      assert.equal(rowC.kills, 0, '치트의 킬은 서버가 센 0');
      assert.ok(forged >= 6, '꾸민 메시지를 실제로 보냈다');
      assert.equal(c.closeInfo, null, '꾸민 메시지가 느리면 끊지 않고 그대로 둔다(결과에 들어간다)');

      // 치트가 받은 보상 = 서버가 같은 규칙으로 센 값(킬 0이라 완주 보상만)
      await until(() => clients.every((x) => x.reward), 3000, '보상');
      const m = MATCH_POINTS.multi;
      assert.equal(c.reward.summary.kills, 0);
      assert.equal(c.reward.reward.gained, m.finish - c.reward.cost, '치트 포인트 = 완주 보상뿐');

      // 정직한 쪽은 꾸민 값(99킬·99999 포인트)을 한 번도 받지 않았다
      assert.ok(!seen.some((s) => s.includes('99999') || s.includes('"kills":99')), '꾸민 값이 다른 사람에게 퍼지지 않는다');

      // 서명해 보낸 결과: 서버의 순위표와 같고 치트의 꾸민 값은 없다
      await until(() => posted.length === 1, 5000, '결과 전송');
      const { v, env } = posted[0];
      assert.equal(v.ok, true, '서명이 맞다');
      const byHash = new Map(env.result.players.map((p) => [p.tokenHash, p]));
      assert.equal(byHash.size, 3);
      for (const [x, h] of [[a, H('a')], [b, H('b')], [c, H('c')]]) {
        const row = byHash.get(h);
        const rank = end.ranking.find((r) => r.id === x.id);
        assert.equal(row.kills, rank.kills, `${x.id}: 서명한 킬 = 서버 순위표`);
        assert.equal(row.points, Math.max(0, Math.min(2000, x.reward.reward.gained)), `${x.id}: 서명한 포인트 = 서버 보상`);
      }
      assert.equal(byHash.get(H('c')).kills, 0);
      assert.ok(byHash.get(H('c')).points <= m.finish);
      assert.ok(byHash.get(H('c')).placement > 1);
    } finally {
      if (forgeTimer) clearInterval(forgeTimer);
      await Promise.all(clients.map((x) => x.close()));
      await server.close();
    }
  });

  test('꾸민 메시지를 몰아 보내면 위반 점수가 쌓여 그 연결만 끊긴다(1008), 방의 다른 사람은 그대로', { timeout: 30000 }, async () => {
    const server = await startTestServer({ matchRules: { loadoutMs: 300, spawnProtectMs: 0, timeLimitMs: 60000 } });
    const clients = [];
    try {
      const a = createFakeClient({ url: server.url, room: 'cheat2', name: '정직', behavior: 'idle', opts: { mode: 'ffa', killTarget: 5 } });
      clients.push(a);
      await a.ready;
      const c = createFakeClient({ url: server.url, room: 'cheat2', name: '치트', behavior: 'manual' });
      clients.push(c);
      await c.ready;
      for (let i = 0; i < 120; i++) c.sendRaw(JSON.stringify({ t: 'kill', killer: c.id, victim: a.id }));
      await until(() => c.closeInfo, 5000, '치트 연결이 끊김');
      assert.equal(c.closeInfo.code, 1008);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(a.closeInfo, null, '정직한 사람은 그대로');
      assert.equal(server.rooms.get('cheat2').stats().players, 1);
    } finally {
      await Promise.all(clients.map((x) => x.close()));
      await server.close();
    }
  });
});
