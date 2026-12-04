/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 초대 링크 시나리오(파티 S1, docs/SOCIAL_PLAN.md 3절). 가짜 Supabase(tools/qa/fake-supabase.mjs)에 클라이언트 둘을 붙인다.
 *          잘못된 join 값(../, 41자, 한글)은 무시하고 메뉴에 남는지, 없는 방이면 로비에 짧게 알리고 남는지 본다.
 *          방장이 대기실 [초대 링크 복사]로 ?join=<방 번호> 링크를 얻고, 닉네임이 없는 손님이 그 링크를 열면
 *          닉네임 → 로비 → 확인 창 → 같은 대기실로 가는지, 새로 고쳐도 다시 들어가지 않는지 본다.
 *          CrazyGames(가짜 SDK의 getInviteParam)와 켜져 있을 때 온 초대(addJoinRoomListener)로도 같은 방에 들어가는지,
 *          비밀번호 방은 링크에 비밀번호가 없고 확인 창에 비밀번호 칸이 떠 틀리면 못 들어가는지, itch에서는 링크 단추가 숨는지도 본다.
 *          페이지가 둘이라 multi-play처럼 작은 화면과 저사양으로 돌린다. 실서버의 지연·인증은 검증하지 못한다.
 */
import { join } from 'node:path';
import { startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, sleep } from '../kit.mjs';

const SIZE = { width: 480, height: 270 };
const SHEET = '.sk-lobby .sk-invite-sheet';
const HOST = '방장';
const GUEST = '손님';
/** 주소창의 join에 넣을 틀린 값(이미 주소 형식으로 바꾼 것) */
const BAD_JOIN = [['../', '..%2F'], ['41자', 'a'.repeat(41)], ['한글', encodeURIComponent('한글방')]];

/** 클립보드 쓰기를 가로채 복사한 글자를 window.__qaCopied에 모은다(헤드리스 창은 클립보드 권한이 없다) */
const CLIP_STUB = `(() => {
  window.__qaCopied = window.__qaCopied || [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { window.__qaCopied.push(String(s)); return Promise.resolve(); } } });
  return true;
})()`;

/** 가짜 CrazyGames SDK v3(페이지에서 돈다). 글자로 옮겨지므로 바깥 변수를 쓰지 않는다. loadScript는 SDK가 이미 있으면 받지 않는다 */
function fakeCrazySdk(opts) {
  const joinFns = [];
  window.__cgJoin = (params) => { for (const fn of joinFns) fn(params); return joinFns.length; };
  window.CrazyGames = {
    SDK: {
      environment: 'crazygames',
      init: () => Promise.resolve(),
      game: {
        settings: { disableChat: false, muteAudio: false },
        loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {}, happytime() {},
        addSettingsChangeListener() {},
        addJoinRoomListener: (fn) => { joinFns.push(fn); },
        inviteLink: (p) => 'https://portal.example/game/warhop?roomId=' + encodeURIComponent(p.roomId),
        getInviteParam: (name) => (name === 'roomId' ? opts.roomId : null),
        updateRoom() {}, leftRoom() {}
      },
      ad: { hasAdblock: () => Promise.resolve(false), requestAd(type, cb) { if (cb && cb.adError) cb.adError({ code: 'other' }); } },
      user: {
        isUserAccountAvailable: true,
        systemInfo: { locale: 'ko-KR', countryCode: 'KR', device: { type: 'desktop' }, os: { name: 'Windows', version: '11' }, browser: { name: 'Chrome', version: '130' }, applicationType: 'web' }
      }
    }
  };
}
const crazyInit = (roomId) => `(${fakeCrazySdk.toString()})(${JSON.stringify({ roomId })});\n${qaInit({ settings: LOW_QUALITY })}`;

const hostInit = () => qaInit({ profile: { nickname: HOST, points: 500, createdAt: 1 }, settings: LOW_QUALITY });

async function goLobby(page) {
  await page.clickText('.sk-menu-btn', '멀티플레이');
  await page.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 15000, { label: '로비' });
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: '방 목록' });
}

/** 로비에서 방을 만들고 대기실까지. password가 있으면 비밀번호 방 */
async function createRoom(page, name, password = '') {
  await page.clickText('.sk-lobby .sk-bar-actions .sk-btn', '방 만들기');
  await page.waitFor(`!!document.querySelector('.sk-create-sheet')`, 3000, { label: '방 만들기 시트' });
  await page.fn(() => { const el = document.querySelector('.sk-create-sheet input'); el.focus(); el.select(); });
  await page.type(name);
  if (password) {
    await page.fn(() => { const el = document.querySelector('.sk-create-sheet input[aria-label="비밀번호(선택)"]'); el.focus(); el.select(); });
    await page.type(password);
  }
  await page.clickText('.sk-create-sheet .sk-form-actions .sk-btn', '방 만들기');
  await page.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '대기실' });
}

/** 대기실 방 번호 칩(#번호)의 번호 */
const roomIdOf = (page) => page.eval(`(() => {
  const c = [...document.querySelectorAll('.sk-room .sk-chip')].map((e) => e.textContent.trim()).find((s) => /^#/.test(s));
  return c ? c.slice(1) : null;
})()`);

/** 대기실 [초대 링크 복사]를 눌러 복사된 글자를 얻는다 */
async function copyInvite(page) {
  await page.waitFor(`!!document.querySelector('.sk-room-invite') && !document.querySelector('.sk-room-invite').hidden`, 3000, { label: '초대 링크 단추' });
  await page.eval(CLIP_STUB);
  const before = await page.eval('window.__qaCopied.length');
  await page.click('.sk-room-invite');
  await page.waitFor(`window.__qaCopied.length > ${before}`, 3000, { label: '링크 복사' });
  return page.eval('window.__qaCopied[window.__qaCopied.length - 1]');
}

async function leaveRoom(page) {
  await page.click('.sk-room .sk-bar .sk-btn--ghost');
  await page.waitFor('__qa.ui.isVisible("lobby") && !__qa.ui.isVisible("room")', 10000, { label: '로비로' });
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: '방 목록' });
}

/** 확인 창이 뜰 때까지(초대받은 방을 찾는 데 로비 연결 + 목록 받기가 든다) */
const waitAsk = (page) => page.waitFor(`!!document.querySelector(${JSON.stringify(SHEET)})`, 30000, { label: '초대 확인 창' });

async function shotOf(t, page, name) {
  try { await page.screenshot(join(t.outDir, `${t.name}-${name}.png`)); }
  catch (err) { t.note(`스크린샷 실패 ${name}: ${err.message}`); }
}

/** t.errorsOk는 t.page만 본다. 손님 페이지의 오류도 같은 방식으로 본다 */
function pageErrorsOk(t, page, label, allow = []) {
  const bad = page.errors.filter((e) => !allow.some((re) => re.test(e.text || '')));
  t.check(bad.length === 0, `${label}: 오류가 없어야 한다`, bad.slice(0, 6).map((e) => `${e.type}: ${String(e.text).slice(0, 300)}`).join(' | '));
  page.clearErrors();
}

export default {
  name: 'invite',
  title: '초대 링크: 웹 ?join=, 잘못된 값, 없는 방, CrazyGames 초대, 비밀번호 방, itch',
  timeoutMs: 8 * 60 * 1000,
  async run(t) {
    const fake = await startFakeSupabase({});
    t.server.setConfig(fake.config);
    let guest = null;
    try {
      t.setSection('잘못된 join 값');
      const host = await t.newPage();
      // 저장소는 처음 한 번만 지운다. 매번 지우면 새 손님 토큰이 같은 닉네임을 다시 등록하려다 거절당한다
      let hostFresh = true;
      const openHost = async (query) => {
        await host.open(`${t.base}?${query}`, { ...SIZE, clean: hostFresh, initScript: hostInit() });
        hostFresh = false;
      };
      for (const [label, raw] of BAD_JOIN) {
        await openHost(`debug=1&join=${raw}`);
        await readyGame(host, { screen: 'menu' });
        await host.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
        await sleep(1500);
        const s = await host.eval(`({ screen: __qa.ctx.screen, menu: __qa.ui.isVisible('menu'), lobby: __qa.ui.isVisible('lobby'), session: !!window.__skalafpsSession, search: location.search, sheet: !!document.querySelector('.sk-invite-sheet') })`);
        t.check(s.screen === 'menu' && s.menu && !s.lobby, `${label}: 메뉴에 남는다`, s);
        t.check(!s.session, `${label}: 멀티 세션을 만들지 않는다`, s);
        t.check(!s.sheet, `${label}: 확인 창이 없다`, s);
        t.check(s.search === '?debug=1', `${label}: 주소에서 join만 지운다`, s.search);
      }
      t.errorsOk('잘못된 join 값');

      t.setSection('없는 방');
      await openHost('debug=1&join=nosuchroom1');
      await readyGame(host);
      await host.waitFor('__qa.ui.isVisible("lobby")', 20000, { label: '초대가 로비를 연다' });
      await host.waitFor(`/찾지 못했어요/.test(__qa.text('.sk-lobby .sk-alert--info'))`, 25000, { intervalMs: 200, label: '찾지 못했어요 안내' });
      const missing = await host.eval(`({ sheet: !!document.querySelector('.sk-invite-sheet'), lobby: __qa.ui.isVisible('lobby'), room: __qa.ui.isVisible('room'), search: location.search })`);
      t.check(!missing.sheet && missing.lobby && !missing.room, '확인 창 없이 로비에 남는다', missing);
      t.check(missing.search === '?debug=1', '주소에서 join을 지운다', missing.search);
      await t.shot('missing');
      t.errorsOk('없는 방');

      t.setSection('웹 초대 링크');
      await openHost('debug=1');
      await readyGame(host, { screen: 'menu' });
      await goLobby(host);
      await createRoom(host, 'QA 초대 방');
      const roomId = await roomIdOf(host);
      t.check(/^[a-z0-9_-]{1,40}$/i.test(roomId || ''), '대기실에 방 번호가 보인다', roomId);
      const link = await copyInvite(host);
      const url = new URL(link);
      const base = new URL(t.base);
      t.check(url.origin === base.origin && url.pathname === base.pathname, '링크는 이 게임 주소다', link);
      t.check([...url.searchParams.keys()].join(',') === 'join' && url.searchParams.get('join') === roomId && !url.hash, '링크에는 방 번호(join) 하나만 있다', link);
      await host.waitFor(`/복사했어요/.test(document.querySelector('.sk-room-invite').textContent)`, 2000, { label: '복사했어요' });
      const hint = await host.eval(`(() => { const el = document.querySelector('.sk-room-invite-hint'); return el && !el.hidden ? el.textContent : ''; })()`);
      t.check(/비밀번호/.test(hint), '비밀번호는 링크에 없다고 알린다', hint);
      await t.shot('room-copied');

      guest = await t.browser.newPage({ isolated: true });
      await guest.open(`${link}&debug=1`, { ...SIZE, clean: true, initScript: qaInit({ settings: LOW_QUALITY }) });
      await guest.waitFor(`!!document.querySelector('.sk-nick') && !document.querySelector('.sk-nick').hidden`, 30000, { label: '닉네임 게이트' });
      await readyGame(guest);
      t.check((await guest.eval('location.search')) === '?debug=1', '켜자마자 주소에서 join을 지운다', await guest.eval('location.search'));
      await sleep(800);
      t.check(await guest.eval(`!document.querySelector('.sk-invite-sheet') && !__qa.ui.isVisible('lobby')`), '닉네임보다 먼저 로비로 가지 않는다');
      await guest.fn(() => { const el = document.querySelector('#sk-gate-nick'); el.focus(); el.select(); });
      await guest.type(GUEST);
      await guest.waitFor(`document.querySelector('#sk-gate-nick-status').classList.contains('is-ok')`, 5000, { label: '닉네임 사용 가능' });
      await guest.click('.sk-nick-submit');
      await guest.waitFor(`document.querySelector('.sk-nick').hidden`, 5000, { label: '게이트 닫힘' });
      await waitAsk(guest);
      const ask = await guest.eval(`__qa.text(${JSON.stringify(SHEET)})`);
      t.check(ask.includes(`${HOST}의 방에 들어갈까요?`) && ask.includes('QA 초대 방'), '확인 창에 방장과 방 이름', ask);
      t.check(await guest.eval(`!document.querySelector(${JSON.stringify(SHEET + ' .sk-invite-pw')})`), '공개 방에는 비밀번호 칸이 없다');
      t.check(await guest.eval('__qa.ui.isVisible("lobby") && !__qa.ui.isVisible("room")'), '[들어가기] 전에는 들어가지 않는다');
      await shotOf(t, guest, 'guest-ask');
      await guest.click(`${SHEET} .sk-invite-join`);
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 15000, { label: '손님 대기실' });
      t.check((await roomIdOf(guest)) === roomId, '같은 방에 들어간다', await roomIdOf(guest));
      await host.waitFor(`/${GUEST}/.test(document.querySelector('.sk-room').textContent)`, 8000, { label: '방장 화면에 손님' });
      await shotOf(t, guest, 'guest-room');
      t.errorsOk('웹 초대 방장');
      pageErrorsOk(t, guest, '웹 초대 손님');

      t.setSection('새로 고침');
      await guest.reload();
      await readyGame(guest, { screen: 'menu' });
      await sleep(2000);
      const again = await guest.eval(`({ search: location.search, sheet: !!document.querySelector('.sk-invite-sheet'), lobby: __qa.ui.isVisible('lobby'), room: __qa.ui.isVisible('room') })`);
      t.check(!again.sheet && !again.lobby && !again.room && again.search === '?debug=1', '새로 고쳐도 초대가 다시 열리지 않는다', again);
      pageErrorsOk(t, guest, '새로 고침');

      t.setSection('CrazyGames 초대');
      // 같은 손님(닉네임 그대로)이 포털 판으로 연다. 초대 값은 SDK의 getInviteParam('roomId')에서 온다
      await guest.open(`${t.base}?portal=crazygames&debug=1`, { ...SIZE, initScript: crazyInit(roomId) });
      await readyGame(guest);
      t.check((await guest.eval(`(async () => (await import('./js/platform/index.js')).platform.id)()`)) === 'crazygames', 'CrazyGames 창구로 켜진다');
      await waitAsk(guest);
      t.check((await guest.eval(`__qa.text(${JSON.stringify(SHEET)})`)).includes('QA 초대 방'), '포털 초대도 확인 창을 띄운다');
      await guest.click(`${SHEET} .sk-invite-join`);
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 15000, { label: '포털 손님 대기실' });
      t.check((await roomIdOf(guest)) === roomId, '포털 초대로 같은 방에 들어간다');
      const portalLink = await copyInvite(guest);
      t.check(portalLink === `https://portal.example/game/warhop?roomId=${roomId}`, '포털에서는 SDK가 준 링크를 복사한다', portalLink);
      await leaveRoom(guest);
      const listeners = await guest.eval(`window.__cgJoin({ roomId: ${JSON.stringify(roomId)} })`);
      t.check(listeners >= 1, '게임이 SDK 초대 알림을 듣는다', listeners);
      await waitAsk(guest);
      await guest.click(`${SHEET} .sk-invite-join`);
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 15000, { label: '켜져 있을 때 온 초대' });
      t.check((await roomIdOf(guest)) === roomId, '켜져 있을 때 온 초대로도 같은 방에 들어간다');
      await leaveRoom(guest);
      await guest.eval(`window.__cgJoin({ roomId: '../../etc' })`);
      await sleep(800);
      t.check(await guest.eval(`!document.querySelector('.sk-invite-sheet') && __qa.ui.isVisible('lobby')`), '틀린 SDK 초대 값은 무시한다');
      pageErrorsOk(t, guest, 'CrazyGames 초대');

      t.setSection('비밀번호 방');
      await leaveRoom(host);
      await createRoom(host, 'QA 비밀 방', '1234');
      const lockedId = await roomIdOf(host);
      const lockedLink = await copyInvite(host);
      t.check(new URL(lockedLink).searchParams.get('join') === lockedId && !/1234/.test(lockedLink), '링크에 비밀번호가 없다', lockedLink);
      await guest.open(`${lockedLink}&debug=1`, { ...SIZE, initScript: qaInit({ settings: LOW_QUALITY }) });
      await readyGame(guest);
      await waitAsk(guest);
      const pw = await guest.eval(`(() => { const s = document.querySelector(${JSON.stringify(SHEET)}); const i = s.querySelector('.sk-invite-pw'); return { input: !!i, focused: document.activeElement === i, note: (s.querySelector('.sk-invite-pwnote') || {}).textContent || '' }; })()`);
      t.check(pw.input && pw.focused, '확인 창에 비밀번호 칸이 뜨고 포커스가 간다', pw);
      t.check(/비밀번호/.test(pw.note), '비밀번호는 초대한 사람에게 물어보라고 한다', pw.note);
      await shotOf(t, guest, 'guest-password');
      await guest.click(`${SHEET} .sk-invite-join`);
      await sleep(300);
      t.check(/비밀번호를 넣어 주세요/.test(await guest.eval(`__qa.text(${JSON.stringify(SHEET)})`)), '빈 비밀번호면 창에서 알린다');
      t.check(await guest.eval('!__qa.ui.isVisible("room")'), '빈 비밀번호로는 들어가지 않는다');
      await guest.fn(() => { const el = document.querySelector('.sk-invite-pw'); el.focus(); el.select(); });
      await guest.type('9999');
      await guest.click(`${SHEET} .sk-invite-join`);
      await guest.waitFor(`/비밀번호가 맞지 않/.test(__qa.text('.sk-lobby .sk-alert--bad'))`, 20000, { intervalMs: 200, label: '틀린 비밀번호 안내' });
      t.check(await guest.eval('__qa.ui.isVisible("lobby") && !__qa.ui.isVisible("room")'), '틀린 비밀번호로는 들어가지 못하고 로비에 남는다');
      await shotOf(t, guest, 'guest-bad-password');
      await guest.open(`${lockedLink}&debug=1`, { ...SIZE, initScript: qaInit({ settings: LOW_QUALITY }) });
      await readyGame(guest);
      await waitAsk(guest);
      await guest.fn(() => { const el = document.querySelector('.sk-invite-pw'); el.focus(); el.select(); });
      await guest.type('1234');
      await guest.click(`${SHEET} .sk-invite-join`);
      await guest.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 15000, { label: '맞는 비밀번호로 대기실' });
      t.check((await roomIdOf(guest)) === lockedId, '맞는 비밀번호면 같은 방에 들어간다');
      await host.waitFor(`/${GUEST}/.test(document.querySelector('.sk-room').textContent)`, 8000, { label: '방장 화면에 손님' });
      t.errorsOk('비밀번호 방 방장');
      pageErrorsOk(t, guest, '비밀번호 방 손님', [/비밀번호가 맞지 않/, /BAD_PASSWORD/]);
      await guest.close();
      guest = null;

      t.setSection('itch');
      // 포털은 SDK 언어(itch는 없음 → 영어)를 따르지만 설정에서 고른 언어가 앞선다. 한국어 글자로 누르도록 언어를 고정한다
      await host.eval(`(() => { const k = 'skalafps.settings.v1'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.lang = 'ko'; localStorage.setItem(k, JSON.stringify(s)); return true; })()`);
      await openHost('portal=itch&debug=1');
      await readyGame(host, { screen: 'menu' });
      await goLobby(host);
      await createRoom(host, 'QA itch 방');
      await sleep(300);
      const itch = await host.eval(`(async () => { const { platform } = await import('./js/platform/index.js'); const b = document.querySelector('.sk-room-invite'); return { id: platform.id, link: platform.inviteLink(${JSON.stringify('ab12cd34')}), hidden: !b || b.hidden, chip: [...document.querySelectorAll('.sk-room .sk-chip')].some((e) => /^#/.test(e.textContent.trim())) }; })()`);
      t.check(itch.id === 'itch' && itch.link === null, 'itch에서는 링크를 만들지 않는다', itch);
      t.check(itch.hidden && itch.chip, 'itch 대기실에는 방 번호만 있고 링크 단추는 숨는다', itch);
      await t.shot('itch-room');
      t.errorsOk('itch');
    } finally {
      t.server.setConfig(null);
      if (guest) await guest.close().catch(() => {});
      await fake.close();
    }
    t.note('가짜 서버라서 실서버의 인증, 전송 한도, 실제 지연은 검증하지 못했다. CrazyGames는 가짜 SDK로 봤다');
  }
};
