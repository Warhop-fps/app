/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 게임 속 운영자 모드(docs/ADMIN_INGAME_PLAN.md 7절)를 게임 화면 쪽에서 검사한다. 가짜 Supabase와 Node 중계 서버를 띄우고,
 *          방장·손님이 대기실에 있을 때 셋째 화면을 운영자 주소(#spectate=<허브>&t=<운영자 표>&op=1)로 연다.
 *          명령 콘솔이 뜨는지, ` 키로 닫고 여는지, help·room·players·status가 답하는지, 콘솔 탭이 없을 때 강퇴를 기록 없이 하지 않는지 본다.
 *          콘솔 탭 다리(postMessage)의 왕복은 tests/op-console.test.mjs·tests/admin-op-bridge.test.mjs가, 중계 서버 명령은 tests/spectate.test.mjs가 본다.
 *          실행: npm run qa:hidden -- --only op
 */
import { join } from 'node:path';
import { startRelay } from '../../../server/relay/src/node.js';
import { generateNoticeKeys, importNoticePrivateKey } from '../../../js/net/notice-sign.js';
import { signSpectateTicket } from '../../../js/net/spectate-ticket.js';
import { startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, sleep } from '../kit.mjs';

const SIZE = { width: 960, height: 540 };

async function openPlayer(page, base, nickname) {
  await page.open(`${base}?debug=1`, { width: 400, height: 225, clean: true, initScript: qaInit({ profile: { nickname, points: 500, createdAt: 1 }, settings: LOW_QUALITY }) });
  await readyGame(page, { screen: 'menu' });
  await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
}

async function goLobby(page) {
  await page.clickText('.sk-menu-btn', '멀티플레이');
  await page.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 15000, { label: '로비' });
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: '방 목록' });
}

const logText = `(document.querySelector('.sk-opc-log') || {}).textContent || ''`;

async function command(page, line) {
  await page.fn(() => document.querySelector('.sk-opc-input').focus());
  await page.type(line);
  await page.press('Enter', { text: String.fromCharCode(13) });
  await sleep(400);
}

export default {
  name: 'op',
  title: '게임 속 운영자 모드: 숨은 관전 + 명령 콘솔(help | room | players | status | 콘솔 탭 없으면 강퇴 거절)',
  timeoutMs: 5 * 60 * 1000,
  async run(t) {
    const keys = await generateNoticeKeys();
    const priv = await importNoticePrivateKey(keys.privateKey);
    const fake = await startFakeSupabase({});
    const relay = await startRelay({ port: 0, spectateKey: keys.publicKey });
    t.server.setConfig(`window.SKALA_CONFIG = { supabase: { url: ${JSON.stringify(fake.url)}, anonKey: 'sb_qa_fake' }, transport: 'relay', relay: { url: ${JSON.stringify(relay.url)} }, notice: { key: ${JSON.stringify(keys.publicKey)} }, admin: { url: 'http://127.0.0.1:9' } };`);
    const pages = [];
    try {
      t.setSection('대기실');
      const host = await t.newPage();
      await openPlayer(host, t.base, '방장');
      const guest = await t.browser.newPage({ isolated: true });
      pages.push(guest);
      await openPlayer(guest, t.base, '손님');
      await goLobby(host);
      await host.clickText('.sk-lobby .sk-bar-actions .sk-btn', '방 만들기');
      await host.waitFor(`!!document.querySelector('.sk-create-sheet')`, 3000, { label: '방 만들기 시트' });
      await host.fn(() => { const el = document.querySelector('.sk-create-sheet input'); el.focus(); el.select(); });
      await host.type('운영 QA 방');
      await host.clickText('.sk-create-sheet .sk-form-actions .sk-btn', '방 만들기');
      await host.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '대기실' });
      await goLobby(guest);
      await guest.waitFor(`document.querySelectorAll('.sk-room-row').length === 1`, 10000, { label: '방 목록에 방이 뜬다' });
      await guest.click('.sk-room-join');
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '손님 대기실' });
      const hub = [...relay.hubs.keys()].find((k) => k.startsWith('skalafps:room:'));
      const relayHub = relay.hubs.get(hub);

      t.setSection('운영자 탭');
      const { ticket } = await signSpectateTicket(priv, { scope: 'op', hub, sub: 'qa-admin', now: Date.now() });
      const op = await t.browser.newPage({ isolated: true });
      pages.push(op);
      await op.open(`${t.base}?debug=1#spectate=${encodeURIComponent(hub)}&t=${encodeURIComponent(ticket)}&op=1`, { ...SIZE, clean: true, initScript: qaInit({ profile: { nickname: 'QA운영자', points: 0, createdAt: 1 }, settings: LOW_QUALITY }) });
      await op.waitFor('window.__qa && __qa.ctx && __qa.ctx.screen', 60000, { label: '운영자 화면 부팅' });
      await op.eval('__qa.watch()');
      await op.waitFor(`!!document.querySelector('.sk-opc')`, 30000, { label: '명령 콘솔이 뜬다' });
      t.check((await op.eval('location.hash')) === '', '운영자 표는 주소창에서 지운다');
      t.check(relayHub.counts().members === 2 && relayHub.counts().hidden === 1, '운영자는 숨어 있다(방 사람 둘 + 숨은 연결 하나)', relayHub.counts());
      t.check(await op.eval(`/콘솔 탭/.test(${logText})`), '콘솔 탭이 없으면 처음에 알린다', await op.eval(logText));

      t.setSection('명령');
      await command(op, 'help');
      t.check(await op.eval(`/kick/.test(${logText}) && /lookup/.test(${logText})`), 'help가 명령 목록을 보여 준다');
      await command(op, 'players');
      t.check(await op.eval(`/방장/.test(${logText}) && /손님/.test(${logText})`), 'players가 방 사람을 보여 준다');
      await command(op, 'room');
      // 숨은 연결은 방장에게 _hello를 보내지 않아 대기실에서는 방 이름이 다음 방장 공지(_meta)까지 비어 있을 수 있다. 상태·인원만 본다
      t.check(await op.eval(`/대기실/.test(${logText}) && (${logText}).includes('2/8')`), 'room이 상태와 인원을 보여 준다', await op.eval(`${logText}.slice(-300)`));
      await command(op, 'status');
      await command(op, 'kick 손님 시험');
      await sleep(8500);   // 콘솔 탭 답을 기다리다 포기하는 시간(8초)
      t.check(await op.eval(`/기록할 수 없어요/.test(${logText})`), '콘솔 탭이 없으면 강퇴를 하지 않는다', await op.eval(`${logText}.slice(-300)`));
      t.check(relayHub.counts().members === 2, '손님은 그대로 방에 있다', relayHub.counts());
      try { await op.screenshot(join(t.outDir, `${t.name}-console.png`)); } catch (err) { t.note(`스크린샷 실패: ${err.message}`); }

      t.setSection('열고 닫기');
      await op.press('Escape');
      await sleep(300);
      t.check(!(await op.eval(`(() => { const el = document.querySelector('.sk-opc'); return !!el && el.offsetParent !== null && !el.hidden && !el.classList.contains('is-hidden'); })()`)), 'Esc로 닫힌다');
      await op.fn(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote', key: '`', bubbles: true })));
      await sleep(300);
      t.check(await op.eval(`document.activeElement === document.querySelector('.sk-opc-input')`), '` 키로 다시 열리고 입력칸에 글자가 들어간다');
      t.check(!(await host.eval(`/QA운영자/.test(document.body.textContent)`)), '방장 화면 어디에도 운영자 이름이 없다');
    } finally {
      for (const p of pages) { try { await p.close(); } catch (_) { /* noop */ } }
      await relay.close();
      await fake.close();
    }
  }
};
