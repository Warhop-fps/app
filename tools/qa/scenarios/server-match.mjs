/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 서버가 판정하는 개인전을 진짜 화면 둘 + 서버 봇으로 끝까지 돌린다. 가짜 Supabase, 중계 서버(Node 어댑터),
 *          게임 서버(server/node.js, 비율 100%, 결과 서명 → 이 프로세스의 가짜 API)를 따로 프로세스로 띄우고(QA 프로세스가 바빠도 서버 틱이 밀리지 않게), 브라우저 둘(방장·손님)이 로비에서 개인전 방을 열어 시작한다.
 *          게임 서버 방에는 서버 봇 둘(server/tools/fake-client.js)이 더 들어와 싸운다. 방장 화면은 "고친 클라이언트"다: 게임 서버로 가는 입력에 킬·체력·자리를
 *          덧붙이고, 서버 형식(kill·match·reward·result)을 꾸며 보내고, 중계로는 방장 판정 프레임(혼자 9킬 우승)을 보낸다.
 *          결과 화면의 점수판·서명해 보낸 결과가 서버가 센 값과 같고, 꾸민 값은 어디에도 없는지 본다.
 *          준비: npm run server:install(게임 서버의 ws). 실행: npm run qa:hidden -- --only server-match
 */
import { startRelay } from '../../../server/relay/src/node.js';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { verifyEnvelope } from '../../../server/api/src/result-sign.js';
import { join } from 'node:path';
import { startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, sleep } from '../kit.mjs';

const SIZE = { width: 320, height: 180 };   // 화면 둘이 3D를 그리므로 작게(다른 QA와 CPU를 나눠 쓴다)
const SERVER_MAIN = fileURLToPath(new URL('../../../server/node.js', import.meta.url));
const SECRET = 'qa-server-match-secret-0123456789abcdef';
const MAP_NAME = '재개발 공터';   // lot: 가림막이 적은 편. 서버 봇은 맵을 몰라 벽에 막히면 킬 없이 시간으로 끝날 수 있다(그래도 판정은 서버 값)
const H = (c) => c.repeat(64);

/** 빈 포트 하나(잠깐 열었다 닫는다) */
function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** 가짜 API: 게임 서버가 보낸 서명 결과를 받는다 */
async function startFakeApi(onResult) {
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try { await onResult(JSON.parse(body)); } catch (_) { /* 깨진 본문은 그대로 200 */ }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, duplicate: false, applied: 4, skipped: 0 }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/v1/match-result`, close: () => new Promise((r) => srv.close(() => r())) };
}

/** 게임 서버를 따로 프로세스로(창 없이). /healthz가 답할 때까지 기다린다 */
async function startGameServerProcess({ origins, resultUrl, log }) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER_MAIN, '--port', String(port), '--host', '127.0.0.1', '--origins', origins, '--log-level', 'info',
    '--loadout-sec', '2', '--ffa-time-sec', '90', '--max-per-ip', '64', '--max-rooms-per-ip', '64'], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SERVER_ROOM_RATIO: '1', GAME_RESULT_URL: resultUrl, GAME_RESULT_SECRET: SECRET, GAME_SERVER_ID: 'qa:1' }
  });
  const lines = [];
  const keep = (d) => { for (const l of String(d).split('\n')) if (l.trim()) { lines.push(l); if (lines.length > 200) lines.shift(); } };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  const http = `http://127.0.0.1:${port}`;
  const end = Date.now() + 45000;   // 다른 QA가 CPU를 다 쓰면 뜨는 데 오래 걸린다
  for (;;) {
    try { const r = await fetch(`${http}/healthz`); if (r.ok) break; } catch (_) { /* 아직 */ }
    if (Date.now() > end || child.exitCode !== null) throw new Error(`게임 서버가 뜨지 않았다(종료 코드 ${child.exitCode}): ${lines.slice(-5).join(' | ')}`);
    await sleep(100);
  }
  log(`   게임 서버 프로세스 pid ${child.pid}, ${http}`);
  return {
    url: `ws://127.0.0.1:${port}`, http, lines,
    async health() { const r = await fetch(`${http}/healthz`); return r.json(); },
    close() { return new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', () => r()); child.kill(); setTimeout(r, 3000); }); }
  };
}

/** 둘째 화면 스크린샷(t.shot은 첫 화면만 찍는다) */
async function shotOf(t, page, name) {
  const file = join(t.outDir, `${t.name}-${name}.png`);
  try { await page.screenshot(file); t.log(`   스크린샷 ${file}`); } catch (err) { t.note(`스크린샷 실패 ${name}: ${err.message}`); }
}

async function openPlayer(page, base, nickname) {
  await page.open(`${base}?debug=1`, { ...SIZE, clean: true, initScript: qaInit({ profile: { nickname, points: 500, createdAt: 1 }, settings: LOW_QUALITY }) });
  await readyGame(page, { screen: 'menu' });
  await page.waitFor('__qa.ui.isVisible("menu")', 10000, { label: '메뉴' });
  // 결과 화면에 넘기는 값을 그대로 적어 둔다(화면 글자보다 정확하다)
  await page.eval(`(() => { const ui = __qa.game.ui; const show = ui.show; ui.show = function (name, props) { if (name === 'results') window.__qaResults = JSON.parse(JSON.stringify(props)); return show.apply(this, arguments); }; return true; })()`);
}

/** 화면 둘이 3D를 매 프레임 그리면 다른 QA와 함께일 때 페이지가 멈춘다. 경기 중에는 10프레임에 한 번만 그린다(판정은 서버라 상관없다) */
const THROTTLE_RENDER = `(() => { const R = __qa.ctx.renderer; if (!R.__render) { R.__render = R.render; let n = 0; R.render = function () { if ((n++ % 10) === 0) return R.__render.apply(this, arguments); }; } return true; })()`;
const RESTORE_RENDER = `(() => { const R = __qa.ctx.renderer; if (R.__render) { R.render = R.__render; delete R.__render; } return true; })()`;

async function goLobby(page) {
  await page.clickText('.sk-menu-btn', '멀티플레이');
  await page.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 15000, { label: '로비' });
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: '방 목록' });
}

/** 방장 화면을 고친다: 게임 서버로 가는 글자를 가로채 결과 값을 덧붙이고 꾸민 서버 형식을 끼워 보낸다 */
function cheatScript(gsPort) {
  return `(() => {
    const W = window.WebSocket.prototype, send = W.send;
    const st = window.__cheat = { inputs: 0, forged: 0 };
    W.send = function (data) {
      if (typeof data === 'string' && String(this.url).includes(':${gsPort}/room/')) {
        let m = null;
        try { m = JSON.parse(data); } catch (_) { m = null; }
        if (m && m.t === 'input') {
          st.inputs++;
          Object.assign(m, { kills: 99, hp: 9999, dmg: 999, pos: [0, 0, 0], viewTick: -100000 });
          data = JSON.stringify(m);
          if (st.inputs % 60 === 0) {
            for (const f of [{ t: 'kill', killer: 'me', victim: 'all' }, { t: 'match', p: [{ kills: 99 }], winner: 'me' }, { t: 'reward', reward: { gained: 99999 } }, { t: 'result', points: 2000 }]) {
              send.call(this, JSON.stringify(f));
              st.forged++;
            }
          }
        }
      }
      return send.call(this, data);
    };
    return true;
  })()`;
}

export default {
  name: 'server-match',
  title: '서버 판정 개인전: 화면 둘 + 서버 봇, 고친 방장 화면이 결과를 바꾸지 못한다',
  timeoutMs: 6 * 60 * 1000,
  async run(t) {
    // 서버 의존성(ws)은 이 시나리오에서만 쓴다. 맨 위에서 불러오면 npm --prefix server ci를 안 한 PC에서 다른 QA까지 못 돈다
    const { createFakeClient } = await import('../../../server/tools/fake-client.js');
    const fake = await startFakeSupabase({});
    const relay = await startRelay({ port: 0 });
    const posted = [];
    const api = await startFakeApi(async (env) => { posted.push({ v: await verifyEnvelope(env, [SECRET], Date.now()), env }); });
    const siteOrigin = new URL(t.base).origin;
    const gs = await startGameServerProcess({ origins: `${siteOrigin},crazygames`, resultUrl: api.url, log: (l) => t.log(l) });
    const gsPort = new URL(gs.url).port;
    t.server.setConfig(`window.SKALA_CONFIG = { supabase: { url: ${JSON.stringify(fake.url)}, anonKey: 'sb_qa_fake' }, transport: 'relay', relay: { url: ${JSON.stringify(relay.url)} }, gameServer: { url: ${JSON.stringify(gs.url)} } };`);
    t.log(`   게임 서버 ${gs.url}, 중계 ${relay.url}, 허용 Origin ${siteOrigin} + CrazyGames`);
    const bots = [];
    let guest = null;
    try {
      t.setSection('두 화면이 로비에서 개인전 방을 연다');
      const host = await t.newPage();
      await openPlayer(host, t.base, '방장');
      guest = await t.browser.newPage({ isolated: true });
      await openPlayer(guest, t.base, '손님');
      await goLobby(host);
      await host.clickText('.sk-lobby .sk-bar-actions .sk-btn', '방 만들기');
      await host.waitFor(`!!document.querySelector('.sk-create-sheet')`, 3000, { label: '방 만들기 시트' });
      await host.click('.sk-create .sk-mode-btn[data-mode="ffa"]');
      await host.fn(() => { const b = [...document.querySelectorAll('.sk-kill-pick .sk-choice')].find((x) => x.textContent.trim() === '5킬'); if (b) b.click(); });
      await host.clickText('.sk-mapcards .sk-mapcard', MAP_NAME);
      await host.clickText('.sk-create-sheet .sk-form-actions .sk-btn', '방 만들기');
      await host.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '대기실' });
      await goLobby(guest);
      await guest.waitFor(`document.querySelectorAll('.sk-room-row').length === 1`, 10000, { label: '방 목록' });
      await guest.click('.sk-room-join');
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '손님 대기실' });
      await guest.click('.sk-ready-btn');
      await host.waitFor(`!document.querySelector('.sk-room-foot .sk-btn--primary').disabled`, 8000, { label: '시작 가능' });
      // 방장 화면을 고친다(시작 전에)
      const noCheat = process.env.QA_SERVER_NO_CHEAT === '1';   // 진단용: 치트 없이
      if (!noCheat) t.check(await host.eval(cheatScript(gsPort)), '방장 화면에 치트 코드를 심었다');

      t.setSection('게임 서버에서 시작, 서버 봇 둘이 들어온다');
      await host.click('.sk-room-foot .sk-btn--primary');
      await host.waitFor('__qa.ctx.screen === "match"', 20000, { label: '방장 경기 화면' });
      await guest.waitFor('__qa.ctx.screen === "match"', 20000, { label: '손님 경기 화면' });
      for (const page of [host, guest]) await page.eval(THROTTLE_RENDER);
      await host.waitFor('!!(__skalafpsSession.debugServer && __skalafpsSession.debugServer())', 15000, { label: '방장 서버 판정 경기' }).catch(() => {});
      const gr = await host.eval('(__skalafpsSession.debugServer() || {}).gr || null');
      t.check(!!gr, '게임 서버에 방이 생겼다(비율 100%라 서버 판정)', gr);
      if (!gr) throw new Error('게임 서버 방이 없다');
      const viaServer = await host.eval('!!(__skalafpsSession.debugServer && __skalafpsSession.debugServer())');
      t.check(viaServer, '방장 세션이 서버 판정 경기다');
      t.check(await guest.eval('!!(__skalafpsSession.debugServer && __skalafpsSession.debugServer())'), '손님 세션도 서버 판정 경기다');
      for (let i = 0; i < (process.env.QA_SERVER_NO_BOTS === '1' ? 0 : 2); i++) {
        const b = createFakeClient({ url: gs.url, room: gr, name: `서버봇${i + 1}`, behavior: 'fight', quickRespawn: true, tokenHash: H(String(i + 1)), engageDist: 7 });
        bots.push(b);
        await b.ready;
      }
      t.log('   서버 봇 둘이 들어왔다');
      await host.waitFor('__skalafpsSession.state.matchPhase === "live"', 30000, { intervalMs: 500, label: 'live' }).catch((e) => t.note(`live 대기: ${e.message}`));
      await bots[0].waitFor((c) => c.match && c.match.p.length === 4, 10000, '넷').catch(() => {});
      const hz = await gs.health();
      t.check(hz.players === 4 && hz.rooms === 1, '게임 서버 방 하나에 넷(화면 둘 + 봇 둘)', { rooms: hz.rooms, players: hz.players });

      // 중계로 방장 판정 프레임을 꾸며 보낸다: 방장(치트) 혼자 9킬 우승
      const forgedRelay = await host.fn(async () => {
        const S = window.__skalafpsSession;
        const [{ createSync }, { createMatch }] = await Promise.all([import('./js/game/sync.js'), import('./js/game/match.js')]);
        const room = S.room;
        const sync = createSync({ room });
        const prep = (S.state && S.state.matchId) || null;
        const ids = (room.players() || []).map((p) => String(p.id));
        const fake = createMatch({ rules: { mode: 'ffa', killTarget: 9, loadoutMs: 0, spawnProtectMs: 0, hp: 1, respawnMs: 0 }, players: ids.map((id) => ({ id, name: id === String(S.me) ? '치트왕' : '피해자' })) });
        fake.start(); fake.tick(1);
        const evs = [];
        const victim = ids.find((id) => id !== String(S.me));
        for (let i = 0; i < 9; i++) {
          evs.push(...fake.claimHit({ attackerId: String(S.me), victimId: victim, weaponId: 'ar_std', part: 'head', dist: 5, kind: 'shot', t: 10000 + i * 5000, shotId: i + 1 }));
          for (let k = 0; k < 10; k++) evs.push(...(fake.tick(0.5) || []));
        }
        window.__forgedRelay = { sync, snap: fake.snapshot(), evs: evs.filter((e) => e && e.type !== 'reject'), mid: prep, sent: 0 };
        return { ids, end: evs.some((e) => e.type === 'matchEnd'), mid: prep };
      });
      t.log(`   중계로 꾸민 판정: ${JSON.stringify(forgedRelay)}`);
      t.log('   경기 끝을 기다린다(목표 킬 또는 시간 제한 90초)');
      await host.eval(`(() => { const f = window.__forgedRelay; const mid = f.mid || (__skalafpsSession.state && __skalafpsSession.state.matchId); f.timer = setInterval(() => { f.sync.sendMatch({ ...f.snap, mid, map: 'lot', gm: 'ffa' }, f.evs.map((e) => ({ ...e, mid }))); f.sync.tick(); f.sent++; }, 400); return true; })()`);

      t.setSection('경기 끝: 결과는 서버가 센 값');
      const ends = await Promise.all(bots.map((b) => Promise.race([b.matchEnded, sleep(180000).then(() => { throw new Error('경기가 180초 안에 끝나지 않았다(시간 제한 90초)'); })])));
      await host.eval('clearInterval(window.__forgedRelay.timer)');
      const end = ends[0];
      t.log(`   서버 결과: ${end.reason}, 우승 ${end.winner}, 순위 ${JSON.stringify(end.ranking.map((r) => [r.id, r.kills, r.deaths]))}`);
      t.check(['kills', 'time', 'draw'].includes(end.reason), '서버가 경기를 끝냈다(목표 킬 또는 시간 90초)', end.reason);
      const roomTarget = bots[0].killTarget;
      await host.waitFor('!!window.__qaResults', 20000, { intervalMs: 200, label: '방장 결과 화면' });
      await guest.waitFor('!!window.__qaResults', 20000, { intervalMs: 200, label: '손님 결과 화면' });
      for (const page of [host, guest]) await page.eval(RESTORE_RENDER).catch(() => {});
      await sleep(500);
      await shotOf(t, host, 'results-host');
      await shotOf(t, guest, 'results-guest');
      const rh = await host.eval('window.__qaResults');
      const rg = await guest.eval('window.__qaResults');
      const cheat = await host.eval('window.__cheat');
      const forgedSent = await host.eval('window.__forgedRelay.sent');
      t.log(`   치트: 입력 ${cheat.inputs}개에 값 덧붙임, 꾸민 서버 형식 ${cheat.forged}개, 꾸민 중계 판정 ${forgedSent}개`);
      t.check(cheat.inputs > 100 && cheat.forged >= 4 && forgedSent >= 3, '치트가 실제로 보냈다', { ...cheat, forgedSent });
      const serverKills = (name) => { const r = end.ranking.find((x) => x.name === name); return r ? r.kills : null; };
      for (const [label, r] of [['방장', rh], ['손님', rg]]) {
        t.check(r.target === roomTarget && r.target !== 9, `${label} 결과의 목표 킬은 게임 서버 방의 값 ${roomTarget}(꾸민 9가 아니다)`, r.target);
        t.check(!JSON.stringify(r).includes('치트왕'), `${label} 결과에 꾸민 이름이 없다`);
        const rows = (r.ranking || []).map((x) => [x.name, x.kills]);
        t.check(rows.length === 4, `${label} 결과에 넷`, rows);
        for (const [name, kills] of rows) t.check(serverKills(name) === kills, `${label} 결과의 ${name} 킬 = 서버 ${serverKills(name)}`, kills);
      }
      const startEnd = Date.now() + 8000;
      while (!posted.length && Date.now() < startEnd) await sleep(100);
      t.check(posted.length === 1 && posted[0].v.ok, '게임 서버가 결과를 서명해 보냈다', posted.length && posted[0].v);
      if (posted.length) {
        const res = posted[0].env.result;
        const hostHash = await host.eval('__qa.ctx.account.tokenHash()');
        const rowHost = res.players.find((p) => p.tokenHash === hostHash);
        const hostServer = end.ranking.find((x) => x.name === '방장');
        t.log(`   서명한 결과: ${JSON.stringify(res.players.map((p) => [p.tokenHash.slice(0, 6), p.kills, p.deaths, p.placement, p.points]))}`);
        t.check(!!rowHost, '방장 계정 줄이 있다(기기 토큰 해시)');
        if (rowHost && hostServer) {
          t.check(rowHost.kills === hostServer.kills && rowHost.kills < 99, '서명한 방장 킬 = 서버 킬', { signed: rowHost.kills, server: hostServer.kills });
          t.check(rowHost.points <= 2000 && rowHost.points !== 99999, '서명한 방장 포인트는 서버 규칙 값', rowHost.points);
        }
        t.check(res.players.length === 4 && res.players.every((p) => p.kills < 99), '네 줄 모두 서버 값');
      }
      const recorded = await host.eval('JSON.parse(JSON.stringify(__qa.ctx.account.profile.points))');
      t.check(recorded === 500, '방장 브라우저는 포인트를 더하지 않는다(서버 결과로만 들어간다)', recorded);
      t.check(posted.every((p) => !JSON.stringify(p.env).includes('99999')), '꾸민 값이 서명한 결과에 없다');
      const hz2 = await gs.health();
      t.log(`   서버 /healthz: 틱 p95 ${hz2.live && hz2.live.tickMs ? hz2.live.tickMs.p95 : '?'} ms, 결과 ${JSON.stringify(hz2.results)}`);
      const warns = gs.lines.filter((l) => /"level":(5|6)0/.test(l));
      t.check(warns.length === 0, '게임 서버 오류 로그 0', warns.slice(0, 3));
      t.errorsOk('서버 판정 경기');
    } finally {
      await Promise.all(bots.map((b) => b.close().catch(() => {})));
      if (guest) await guest.close().catch(() => {});
      await gs.close().catch(() => {});
      await relay.close().catch(() => {});
      await api.close().catch(() => {});
      await fake.close().catch(() => {});
      t.server.setConfig(null);
    }
  }
};
