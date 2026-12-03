/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 운영자 몰래 관전을 게임 화면 쪽에서 검사한다. 가짜 Supabase와 Node 중계 서버(관전 공개 열쇠)를 띄우고,
 *          방장·손님 두 화면이 비밀번호 방에서 팀전을 시작한 뒤, 셋째 화면을 운영 콘솔이 여는 주소(#spectate=<허브>&t=<관전 표>)로 연다.
 *          관전 화면이 경기를 보는지(출격하지 않음, 두 사람이 보임, 채팅은 읽기만), 주소에서 표가 지워지는지,
 *          방장·손님 화면과 중계 서버 presence에 관전자가 없는지, 관전자의 채팅이 아무에게도 가지 않는지 본다.
 *          관전 표는 이 프로세스가 시험 열쇠로 서명한다(API Worker의 POST /admin/spectate는 tests/spectate.test.mjs가 본다).
 *          실행: npm run qa:hidden -- --only spectate
 */
import { join } from 'node:path';
import { startRelay } from '../../../server/relay/src/node.js';
import { generateNoticeKeys, importNoticePrivateKey } from '../../../js/net/notice-sign.js';
import { signSpectateTicket } from '../../../js/net/spectate-ticket.js';
import { startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, sleep } from '../kit.mjs';

const SIZE = { width: 400, height: 225 };   // 화면 셋이 3D를 그리므로 작게

async function openPlayer(page, base, nickname) {
  await page.open(`${base}?debug=1`, { ...SIZE, clean: true, initScript: qaInit({ profile: { nickname, points: 500, createdAt: 1 }, settings: LOW_QUALITY }) });
  await readyGame(page, { screen: 'menu' });
  await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
}

async function goLobby(page) {
  await page.clickText('.sk-menu-btn', '멀티플레이');
  await page.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 15000, { label: '로비' });
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: '방 목록' });
}

export default {
  name: 'spectate',
  title: '운영자 몰래 관전: 비밀번호 방 경기를 셋째 화면이 보기만 한다(방 사람에게 보이지 않음 | 채팅 읽기만 | 표는 주소에서 지움)',
  timeoutMs: 6 * 60 * 1000,
  async run(t) {
    const keys = await generateNoticeKeys();
    const priv = await importNoticePrivateKey(keys.privateKey);
    const fake = await startFakeSupabase({});
    const relay = await startRelay({ port: 0, spectateKey: keys.publicKey });
    t.server.setConfig(`window.SKALA_CONFIG = { supabase: { url: ${JSON.stringify(fake.url)}, anonKey: 'sb_qa_fake' }, transport: 'relay', relay: { url: ${JSON.stringify(relay.url)} }, notice: { key: ${JSON.stringify(keys.publicKey)} } };`);
    const pages = [];
    try {
      /* ---------- 방장·손님: 비밀번호 방에서 팀전 ---------- */
      t.setSection('비밀번호 방 경기');
      const host = await t.newPage();
      await openPlayer(host, t.base, '방장');
      const guest = await t.browser.newPage({ isolated: true });
      pages.push(guest);
      await openPlayer(guest, t.base, '손님');

      await goLobby(host);
      await host.clickText('.sk-lobby .sk-bar-actions .sk-btn', '방 만들기');
      await host.waitFor(`!!document.querySelector('.sk-create-sheet')`, 3000, { label: '방 만들기 시트' });
      await host.fn(() => { const el = document.querySelector('.sk-create-sheet input'); el.focus(); el.select(); });
      await host.type('비밀 QA 방');
      await host.fn(() => { const el = document.querySelectorAll('.sk-create-sheet input')[1]; el.focus(); el.select(); });
      await host.type('4321');
      await host.clickText('.sk-create-sheet .sk-form-actions .sk-btn', '방 만들기');
      await host.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '대기실' });

      await goLobby(guest);
      await guest.waitFor(`document.querySelectorAll('.sk-room-row').length === 1`, 10000, { label: '방 목록에 방이 뜬다' });
      await guest.click('.sk-room-join');
      await guest.waitFor(`!!document.querySelector('.sk-pw-sheet input')`, 5000, { label: '비밀번호 묻기' });
      await guest.fn(() => document.querySelector('.sk-pw-sheet input').focus());
      await guest.type('4321');
      await guest.click('.sk-pw-sheet button[type=submit]');
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '손님 대기실' });
      await host.waitFor(`/손님/.test(document.querySelector('.sk-room').textContent)`, 8000, { label: '방장 화면에 손님' });
      await guest.click('.sk-ready-btn');
      await host.waitFor(`!document.querySelector('.sk-room-foot .sk-btn--primary').disabled`, 5000, { label: '준비 전달' });
      await host.click('.sk-room-foot .sk-btn--primary');
      await host.waitFor('__qa.ctx.screen === "match"', 20000, { label: '방장 경기 화면' });
      await guest.waitFor('__qa.ctx.screen === "match"', 20000, { label: '손님 경기 화면' });
      await host.waitFor('__qa.world.internals.rnd.phase === "live"', 40000, { label: '방장 live' });

      const hub = [...relay.hubs.keys()].find((k) => k.startsWith('skalafps:room:'));
      t.check(/^skalafps:room:[A-Za-z0-9_-]+:[0-9a-f]{24}$/.test(hub || ''), '비밀번호 방 허브(비밀 값이 붙는다)', hub && hub.replace(/:[0-9a-f]{24}$/, ':***'));
      const relayHub = relay.hubs.get(hub);
      t.check(relayHub.counts().members === 2 && relayHub.counts().hidden === 0, '관전 전: 방 사람 둘', relayHub.counts());

      /* ---------- 관전 화면 ---------- */
      t.setSection('관전 탭');
      const { ticket } = await signSpectateTicket(priv, { scope: 'watch', hub, sub: 'qa-admin', now: Date.now() });
      const watcher = await t.browser.newPage({ isolated: true });
      pages.push(watcher);
      await watcher.open(`${t.base}?debug=1#spectate=${encodeURIComponent(hub)}&t=${encodeURIComponent(ticket)}`, { ...SIZE, clean: true, initScript: qaInit({ profile: { nickname: 'QA관전자', points: 0, createdAt: 1 }, settings: LOW_QUALITY }) });
      await watcher.waitFor('window.__qa && __qa.ctx && __qa.world && __qa.ctx.screen', 60000, { label: '관전 화면 부팅' });
      await watcher.eval('__qa.watch()');
      await watcher.waitFor('__qa.ctx.screen === "match" && window.__skalafpsSession && __skalafpsSession.spectating', 40000, { label: '관전 화면이 경기에 붙는다' });
      t.check((await watcher.eval('location.hash')) === '', '관전 표는 주소창에서 지운다', await watcher.eval('location.href.replace(/t=[^&]+/, "t=…")'));
      await watcher.waitFor('__qa.ctx.avatars.list().length >= 2', 15000, { label: '두 사람이 보인다' });
      const names = await watcher.eval('__qa.ctx.avatars.list().map((a) => a.name)');
      t.check(names.some((n) => /방장/.test(n)) && names.some((n) => /손님/.test(n)), '관전 화면에 방장·손님이 보인다', names);
      t.check(!(await watcher.eval('__qa.world.localAlive')), '관전자는 출격하지 않는다');
      t.check(!(await watcher.eval('__skalafpsSession.isHost')), '관전자는 방장이 아니다');
      await watcher.waitFor('!!(__qa.world.internals && __qa.world.internals.rnd && __qa.world.internals.rnd.phase === "live")', 20000, { label: '관전 화면 live' }).catch(() => null);
      await sleep(1500);
      t.check(!(await watcher.eval('__qa.world.localAlive')), '라운드가 돌아도 관전자는 출격하지 않는다');
      t.check(await watcher.eval(`(() => { const el = document.querySelector('.sk-hud-ammo, .sk-ammo'); return !el || el.offsetParent === null || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).opacity === '0'; })()`), '관전 화면에는 내 탄약 칸이 없다');
      await sleep(800);
      const view = await watcher.eval(`(() => { const i = __qa.world.internals; const hud = document.querySelector('.sk-hud'); return { spawned: i.local.spawned, alive: i.local.alive, vm: !!(i.vm.group && i.vm.group.visible), hud: hud ? hud.className : '', spec: (document.querySelector('.sk-spectate') || {}).textContent || '' }; })()`);
      t.log('   관전 화면 상태: ' + JSON.stringify(view));
      // t.shot은 첫 화면(방장)을 찍는다. 관전 화면은 직접 찍는다
      try { await watcher.screenshot(join(t.outDir, `${t.name}-watcher.png`)); } catch (err) { t.note(`스크린샷 실패 watcher: ${err.message}`); }
      await t.shot('host');

      /* ---------- 방 사람에게 보이지 않는다 ---------- */
      t.setSection('방 사람에게 보이지 않는다');
      t.check(relayHub.counts().members === 2 && relayHub.counts().hidden === 1, '중계 서버 presence: 방 사람 둘 + 숨은 관전자 하나', relayHub.counts());
      for (const [label, page] of [['방장', host], ['손님', guest]]) {
        const st = await page.eval('(() => { const s = __skalafpsSession.state; return { actors: s.actors, players: __skalafpsSession.room.players().map((p) => p.name) }; })()');
        t.check(st.players.length === 2 && !st.players.some((n) => /QA관전자/.test(n)), `${label} 화면 명단에 관전자가 없다`, st.players);
        t.check(!(await page.eval(`/QA관전자/.test(__qa.text('.sk-cb-log') + document.body.textContent)`)), `${label} 화면 어디에도 관전자 이름이 없다`);
      }

      /* ---------- 채팅은 읽기만 ---------- */
      t.setSection('채팅은 읽기만');
      // 진짜 채팅 칸으로 보내 본다(Enter → 글 → Enter). 관전자의 세션은 보내지 않고 읽기만이라고 알린다
      await watcher.bringToFront();
      // 관전 화면은 포인터 잠금을 걸지 않으므로 채팅 칸을 직접 연다(잠긴 화면의 Enter와 같은 길)
      await watcher.eval('__qa.ui.chat.open()');
      await watcher.waitFor('__qa.ui.chat.isOpen() && document.activeElement === document.querySelector(".sk-cb-input")', 3000, { label: '채팅 칸' }).catch(() => null);
      if (await watcher.eval('__qa.ui.chat.isOpen()')) {
        await watcher.type('QA관전자가 보낸 말');
        await watcher.press('Enter', { text: String.fromCharCode(13) });
      }
      await watcher.waitFor(`/채팅을 보낼 수 없어요/.test(__qa.text('.sk-cb-log'))`, 5000, { label: '읽기만 안내' }).then(() => t.check(true, '관전 화면은 채팅이 읽기만이라고 알린다'), (e) => t.check(false, '관전 화면은 채팅이 읽기만이라고 알린다', e.message));
      await sleep(1500);
      t.check(!(await guest.eval(`/QA관전자가 보낸 말/.test(__qa.text('.sk-cb-log'))`)), '관전자가 보낸 말은 손님에게 가지 않는다');
      t.check(!(await host.eval(`/QA관전자가 보낸 말/.test(__qa.text('.sk-cb-log'))`)), '관전자가 보낸 말은 방장에게 가지 않는다');
      t.check(relayHub.counts().members === 2, '관전자가 무엇을 해도 방 인원은 그대로', relayHub.counts());

      /* ---------- 관전 종료 ---------- */
      t.setSection('관전 탭을 닫는다');
      await watcher.close();
      pages.splice(pages.indexOf(watcher), 1);
      const end = Date.now() + 8000;
      while (relayHub.counts().hidden && Date.now() < end) await sleep(100);
      t.check(relayHub.counts().hidden === 0 && relayHub.counts().members === 2, '관전 탭을 닫아도 경기는 그대로', relayHub.counts());
      t.check(await host.eval('__qa.ctx.screen === "match"') && await guest.eval('__qa.ctx.screen === "match"'), '두 사람은 계속 경기 중');
      t.errorsOk('관전');
    } finally {
      for (const p of pages) { try { await p.close(); } catch (_) { /* noop */ } }
      await relay.close();
      await fake.close();
    }
  }
};
