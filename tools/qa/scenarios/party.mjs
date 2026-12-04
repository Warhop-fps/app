/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 파티 시나리오(S1.5, docs/PARTY_PLAN.md). 가짜 Supabase(tools/qa/fake-supabase.mjs)에 방장과 손님 두 클라이언트를 붙인다.
 *          손님이 초대 링크로 방장의 방에 들어가면 둘이 파티가 되는지(파티 띠, 대기실 명단의 파티 표시) 보고,
 *          방장이 방을 나와 새 방을 만들면 손님에게 따라가기 확인 창이 뜨고(기본 초점은 [여기 있기]) [따라가기]로 같은 방, 같은 팀에 가는지,
 *          한 번 더 옮길 때 [여기 있기]를 누르면 그 방에 남고 다시 묻지 않으며 [파티장에게 가기]가 보이는지,
 *          그 단추로 좀비 방(모두 같은 편)에 가서 경기를 시작하면 서로의 이름표 밑줄이 파티 색인지 본다.
 *          페이지가 둘이라 작은 화면과 저사양으로 돌린다. 실서버의 지연과 인증은 검증하지 못한다(relay 길은 tests/party.test.mjs).
 */
import { join } from 'node:path';
import { startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, sleep } from '../kit.mjs';
import { PARTY_TAG_COLOR } from '../../../js/engine/nametag.js';

const SIZE = { width: 480, height: 270 };
const HOST = '방장';
const GUEST = '손님';
const INVITE = '.sk-lobby .sk-invite-sheet';
const FOLLOW = '.sk-party-follow-sheet';
const DIRECTOR = 'window.__skalafpsSession.match';

/** 클립보드 쓰기를 가로채 복사한 글자를 window.__qaCopied에 모은다(헤드리스 창은 클립보드 권한이 없다) */
const CLIP_STUB = `(() => {
  window.__qaCopied = window.__qaCopied || [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { window.__qaCopied.push(String(s)); return Promise.resolve(); } } });
  return true;
})()`;

const playerInit = (nickname) => qaInit({ profile: { nickname, points: 500, createdAt: 1 }, settings: LOW_QUALITY });

async function goLobby(page) {
  await page.clickText('.sk-menu-btn', '멀티플레이');
  await page.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 15000, { label: '로비' });
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: '방 목록' });
}

/** 로비에서 방을 만들고 대기실까지. mode가 있으면 그 모드 단추를 먼저 누른다 */
async function createRoom(page, name, mode = '') {
  await page.clickText('.sk-lobby .sk-bar-actions .sk-btn', '방 만들기');
  await page.waitFor(`!!document.querySelector('.sk-create-sheet')`, 3000, { label: '방 만들기 시트' });
  if (mode) {
    await page.click(`.sk-create-sheet .sk-mode-btn[data-mode="${mode}"]`);
    await sleep(150);
  }
  await page.fn(() => { const el = document.querySelector('.sk-create-sheet input'); el.focus(); el.select(); });
  await page.type(name);
  await page.clickText('.sk-create-sheet .sk-form-actions .sk-btn', '방 만들기');
  await page.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: '대기실' });
}

/** 대기실 방 번호 칩(#번호)의 번호 */
const roomIdOf = (page) => page.eval(`(() => {
  const c = [...document.querySelectorAll('.sk-room .sk-chip')].map((e) => e.textContent.trim()).find((s) => /^#/.test(s));
  return c ? c.slice(1) : null;
})()`);

/** 지금 들어가 있는 대기실이 이 방인가 */
const inRoom = (page, id) => `__qa.ctx.screen === "room" && __qa.ui.isVisible("room") && [...document.querySelectorAll('.sk-room .sk-chip')].some((e) => e.textContent.trim() === '#' + ${JSON.stringify(id)})`;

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

/** 파티 상태 요약: 파티 크기, 대기실 띠, 명단의 파티 표시 줄 수 */
const partyState = (page) => page.eval(`(() => {
  const v = __qa.ui.party.view();
  const strip = document.querySelector('.sk-room .sk-party-strip');
  return {
    size: v ? v.size : 0, leader: v ? v.leader : null, connected: v ? v.connected : false, leaderRoom: v ? v.leaderRoom : '',
    strip: !!strip && !strip.hidden, stripText: strip ? strip.textContent : '',
    marked: document.querySelectorAll('.sk-room .sk-team:not([hidden]) .sk-pl.is-party').length,
    tags: [...document.querySelectorAll('.sk-room .sk-team:not([hidden]) .sk-pl.is-party .sk-tag--party')].map((e) => e.textContent)
  };
})()`);

/** 따라가기 확인 창 요약(초점이 [여기 있기]에 있는지 포함) */
const followState = (page) => page.eval(`(() => {
  const s = document.querySelector(${JSON.stringify(FOLLOW)});
  if (!s) return null;
  const a = document.activeElement;
  return { text: s.textContent, stayFocused: !!(a && a.classList.contains('sk-party-follow-stay')), go: !!s.querySelector('.sk-party-follow-go') };
})()`);

/** 이름에 name이 든 원격 아바타의 이름표: 파티 표시, 아군인지, 밑줄 한가운데 점의 색 */
const tagOf = (page, name) => page.eval(`(() => {
  const a = __qa.ctx.avatars.list().find((x) => String(x.name).includes(${JSON.stringify(name)}));
  if (!a || !a.tag) return null;
  const img = a.tag.material && a.tag.material.map && a.tag.material.map.image;
  let bar = '';
  if (img && img.getContext) {
    const d = img.getContext('2d').getImageData(img.width >> 1, 49, 1, 1).data;
    bar = '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('');
  }
  return { party: !!a.party, ally: !!a.tag.userData.ally, tagParty: !!a.tag.userData.party, bar };
})()`);

async function shotOf(t, page, name) {
  try { await page.screenshot(join(t.outDir, `${t.name}-${name}.png`)); }
  catch (err) { t.note(`스크린샷 실패 ${name}: ${err.message}`); }
}

/** 실패했을 때 원인을 보도록: 파티 두뇌의 내부 값, 화면 값, [party]와 [invite] 로그 끝부분 */
async function noteDiag(t, page, who) {
  try {
    const s = await page.eval(`({ screen: __qa.ctx.screen, debug: __qa.ui.party.debug(), view: __qa.ui.party.view(), follow: __qa.ui.party.follow,
      toast: (document.querySelector('.sk-party-toast') || {}).textContent || '', room: window.__skalafpsSession ? window.__skalafpsSession.state.roomId : null })`);
    t.note(`${who} 파티 상태: ${JSON.stringify(s)}`);
  } catch (err) { t.note(`${who} 파티 상태를 읽지 못함: ${err.message}`); }
  const lines = (page.console || []).filter((e) => /\[(party|invite)\]/.test(e.text || '')).slice(-15).map((e) => String(e.text).slice(0, 200));
  if (lines.length) t.note(`${who} 로그: ${lines.join(' | ')}`);
}

/** t.errorsOk는 t.page만 본다. 손님 페이지의 오류도 같은 방식으로 본다 */
function pageErrorsOk(t, page, label, allow = []) {
  const bad = page.errors.filter((e) => !allow.some((re) => re.test(e.text || '')));
  t.check(bad.length === 0, `${label}: 오류가 없어야 한다`, bad.slice(0, 6).map((e) => `${e.type}: ${String(e.text).slice(0, 300)}`).join(' | '));
  page.clearErrors();
}

export default {
  name: 'party',
  title: '파티: 초대로 파티 만들기, 파티장 따라가기, 여기 있기, 파티장에게 가기, 이름표 색',
  timeoutMs: 8 * 60 * 1000,
  async run(t) {
    const fake = await startFakeSupabase({});
    t.server.setConfig(fake.config);
    let guest = null, host = null;
    try {
      t.setSection('초대로 파티 만들기');
      host = await t.newPage();
      await host.open(`${t.base}?debug=1`, { ...SIZE, clean: true, initScript: playerInit(HOST) });
      await readyGame(host, { screen: 'menu' });
      t.check(await host.eval('!!(__qa.ui.party && typeof __qa.ui.party.view === "function")'), '세션이 쓰는 ui.party가 있다');
      await goLobby(host);
      await createRoom(host, 'QA 파티 방 1');
      const room1 = await roomIdOf(host);
      const link = await copyInvite(host);
      t.check(new URL(link).searchParams.get('join') === room1, '초대 링크에 방 번호', link);
      t.check((await partyState(host)).size === 0 && !(await partyState(host)).strip, '혼자일 때는 파티가 없고 띠도 숨는다', await partyState(host));

      guest = await t.browser.newPage({ isolated: true });
      await guest.open(`${link}&debug=1`, { ...SIZE, clean: true, initScript: playerInit(GUEST) });
      await readyGame(guest);
      await guest.waitFor(`!!document.querySelector(${JSON.stringify(INVITE)})`, 30000, { label: '초대 확인 창' });
      t.check(await guest.eval(`!document.querySelector(${JSON.stringify(INVITE + ' .sk-invite-ver')})`), '같은 버전이면 버전 안내가 없다');
      await guest.click(`${INVITE} .sk-invite-join`);
      await guest.waitFor(inRoom(guest, room1), 15000, { label: '손님 대기실' });
      // 손님이 방장에게 파티표를 묻고(방 안 메시지), 받은 표로 파티 자리(presence)에 붙는다
      for (const [page, who] of [[host, '방장'], [guest, '손님']]) {
        await page.waitFor(`(() => { const v = __qa.ui.party.view(); return !!v && v.size === 2 && v.connected; })()`, 20000, { label: `${who} 파티 2명` });
        await page.waitFor(`document.querySelectorAll('.sk-room .sk-team:not([hidden]) .sk-pl.is-party').length === 2`, 8000, { label: `${who} 명단 표시` });
      }
      const hp = await partyState(host), gp = await partyState(guest);
      t.check(hp.leader === true && gp.leader === false, '방장이 파티장, 손님은 파티원', { host: hp.leader, guest: gp.leader });
      t.check(hp.strip && /파티 2명/.test(hp.stripText) && gp.strip && /파티 2명/.test(gp.stripText), '두 대기실 모두 파티 띠에 파티 2명', { host: hp.stripText, guest: gp.stripText });
      t.check(/파티 끝내기/.test(hp.stripText) && /파티 나가기/.test(gp.stripText), '파티장은 [파티 끝내기], 파티원은 [파티 나가기]', { host: hp.stripText, guest: gp.stripText });
      t.check(hp.marked === 2 && gp.marked === 2 && hp.tags.every((x) => x === '파티'), '명단의 두 사람 모두 파티 표시', { host: hp, guest: gp });
      t.check(!gp.leaderRoom && !(await guest.eval(`__qa.visible('.sk-room .sk-party-go')`)), '파티장과 같은 방이면 [파티장에게 가기]가 없다', gp);
      await shotOf(t, host, 'host-room1');
      await shotOf(t, guest, 'guest-room1');
      // 알림은 잠깐(5초) 보이고 사라진다
      await guest.waitFor(`document.querySelector('.sk-party-toast').hidden`, 9000, { label: '손님 알림이 사라진다' });
      await host.waitFor(`document.querySelector('.sk-party-toast').hidden`, 9000, { label: '방장 알림이 사라진다' });
      t.errorsOk('파티 만들기 방장');
      pageErrorsOk(t, guest, '파티 만들기 손님');

      t.setSection('파티장 따라가기');
      await leaveRoom(host);
      await createRoom(host, 'QA 파티 방 2');
      const room2 = await roomIdOf(host);
      t.check(room2 && room2 !== room1, '방장이 새 방을 만들었다', { room1, room2 });
      await guest.waitFor(`!!document.querySelector(${JSON.stringify(FOLLOW)})`, 40000, { label: '따라가기 확인 창' });
      await guest.waitFor(`document.activeElement && document.activeElement.classList.contains('sk-party-follow-stay')`, 3000, { label: '[여기 있기] 초점' });
      const f1 = await followState(guest);
      t.check(f1 && f1.text.includes(`${HOST}님이 다른 방으로 옮겼어요`) && f1.text.includes('QA 파티 방 2'), '확인 창에 파티장 이름과 새 방 이름', f1);
      t.check(f1 && f1.stayFocused, '기본 초점은 [여기 있기](Enter로 끌려가지 않는다)', f1);
      t.check(await guest.eval(inRoom(guest, room1)), '[따라가기] 전에는 옮기지 않는다');
      await shotOf(t, guest, 'follow-ask');
      await guest.click(`${FOLLOW} .sk-party-follow-go`);
      await guest.waitFor(inRoom(guest, room2), 30000, { label: '따라간 대기실' });
      t.check(await guest.eval(`!document.querySelector(${JSON.stringify(INVITE)})`), '공개 방은 초대 확인 창을 다시 띄우지 않는다');
      // 보통은 막 열린 방에 들어온 손님이 방장과 다른 팀이 된다. 파티원은 파티장 팀으로 간다
      await guest.waitFor(`(() => { const s = window.__skalafpsSession; return !!s && !!s.state.team; })()`, 8000, { label: '손님 팀' });
      const hostTeam = await host.eval('window.__skalafpsSession.state.team');
      await guest.waitFor(`window.__skalafpsSession.state.team === ${JSON.stringify(hostTeam)}`, 8000, { label: '파티장과 같은 팀' }).catch(() => {});
      const guestTeam = await guest.eval('window.__skalafpsSession.state.team');
      t.check(!!hostTeam && guestTeam === hostTeam, '따라온 파티원은 파티장과 같은 팀', { hostTeam, guestTeam });
      await host.waitFor(`document.querySelectorAll('.sk-room .sk-team:not([hidden]) .sk-pl.is-party').length === 2`, 8000, { label: '방장 명단에 파티원' });
      t.check((await partyState(guest)).marked === 2, '손님 명단에도 두 사람 모두 파티 표시', await partyState(guest));
      await shotOf(t, guest, 'guest-room2');
      t.errorsOk('따라가기 방장');
      pageErrorsOk(t, guest, '따라가기 손님');

      t.setSection('여기 있기');
      await leaveRoom(host);
      await createRoom(host, 'QA 파티 좀비 방', 'zombie');
      const room3 = await roomIdOf(host);
      await guest.waitFor(`!!document.querySelector(${JSON.stringify(FOLLOW)})`, 40000, { label: '두 번째 따라가기 확인 창' });
      await guest.waitFor(`document.activeElement && document.activeElement.classList.contains('sk-party-follow-stay')`, 3000, { label: '[여기 있기] 초점' });
      t.check(((await followState(guest)) || {}).text.includes('QA 파티 좀비 방'), '두 번째 확인 창에 새 방 이름', await followState(guest));
      await guest.click(`${FOLLOW} .sk-party-follow-stay`);
      await guest.waitFor(`!document.querySelector(${JSON.stringify(FOLLOW)})`, 3000, { label: '확인 창 닫힘' });
      await sleep(2500);
      const stay = await guest.eval(`({ sheet: !!document.querySelector(${JSON.stringify(FOLLOW)}), follow: __qa.ui.party.follow, invite: !!document.querySelector(${JSON.stringify(INVITE)}) })`);
      t.check(!stay.sheet && !stay.follow && !stay.invite, '[여기 있기] 뒤에는 같은 제안을 다시 묻지 않는다', stay);
      t.check(await guest.eval(inRoom(guest, room2)), '[여기 있기]면 지금 방에 남는다', await roomIdOf(guest));
      const gs = await partyState(guest);
      t.check(gs.size === 2 && gs.leaderRoom === room3, '여기 있어도 파티에 남고 파티장 방을 안다', gs);
      t.check(await guest.eval(`__qa.visible('.sk-room .sk-party-go')`), '[파티장에게 가기]가 보인다');
      t.check(await guest.eval(`!!document.querySelector('.sk-room .sk-party-chip.is-leader.is-away')`), '다른 방에 있는 파티장 칩은 흐리게(is-away) 보인다');
      await shotOf(t, guest, 'guest-stayed');
      pageErrorsOk(t, guest, '여기 있기 손님');

      t.setSection('파티장에게 가기와 이름표 색');
      await guest.click('.sk-room .sk-party-go');
      await guest.waitFor(inRoom(guest, room3), 30000, { label: '파티장 방' });
      t.check(await guest.eval(`!document.querySelector(${JSON.stringify(FOLLOW)}) && !document.querySelector(${JSON.stringify(INVITE)})`), '[파티장에게 가기]는 누른 것이 곧 확인이다(창 없이 들어간다)');
      await host.waitFor(`document.querySelectorAll('.sk-room .sk-team:not([hidden]) .sk-pl.is-party').length === 2`, 8000, { label: '좀비 방 명단 파티 표시' });
      await guest.click('.sk-ready-btn');
      await host.waitFor(`!document.querySelector('.sk-room-foot .sk-btn--primary').disabled`, 8000, { label: '준비 전달' });
      await host.click('.sk-room-foot .sk-btn--primary');
      await host.waitFor('__qa.ctx.screen === "match"', 20000, { label: '방장 경기 화면' });
      await guest.waitFor('__qa.ctx.screen === "match"', 20000, { label: '손님 경기 화면' });
      for (const page of [host, guest]) await page.eval('__qa.watch()');
      // 준비 단계는 시험용으로 줄인다(zombie-coop과 같은 방법)
      await host.waitFor(`${DIRECTOR} && (${DIRECTOR}.phase === 'prep' || ${DIRECTOR}.phase === 'wave')`, 30000, { label: '방장 준비 단계' });
      await host.eval(`(() => { const S = ${DIRECTOR}.internals.S; if (${DIRECTOR}.phase === 'prep') S.phaseEnd = Math.min(S.phaseEnd, S.clock + 1500); return true; })()`);
      const want = PARTY_TAG_COLOR.toLowerCase();
      await guest.waitFor(`(() => { const a = __qa.ctx.avatars.list().find((x) => String(x.name).includes(${JSON.stringify(HOST)})); return !!a && !!a.party && !!a.tag && !!a.tag.userData.party; })()`, 30000, { label: '손님 화면의 방장 이름표' });
      await host.waitFor(`(() => { const a = __qa.ctx.avatars.list().find((x) => String(x.name).includes(${JSON.stringify(GUEST)})); return !!a && !!a.party && !!a.tag && !!a.tag.userData.party; })()`, 30000, { label: '방장 화면의 손님 이름표' });
      const gTag = await tagOf(guest, HOST), hTag = await tagOf(host, GUEST);
      t.check(gTag && gTag.party && gTag.ally && gTag.tagParty && gTag.bar === want, `손님 화면: 방장 이름표 밑줄이 파티 색(${want})`, gTag);
      t.check(hTag && hTag.party && hTag.ally && hTag.tagParty && hTag.bar === want, `방장 화면: 손님 이름표 밑줄이 파티 색(${want})`, hTag);
      await shotOf(t, guest, 'match-guest');
      await t.shot('match-host');
      // 알림 기록: 파티가 됐다는 알림은 처음 한 번만, 경기 중에는 알림 글자를 띄우지 않는다
      const toastsOf = (page) => page.console.filter((e) => /^\[party\] toast /.test(e.text || '')).map((e) => e.text.slice(14));
      const hT = toastsOf(host), gT = toastsOf(guest);
      t.check(hT.filter((k) => k === 'room.party.formed').length === 1 && gT.filter((k) => k === 'room.party.formed').length === 1, '파티가 됐다는 알림은 한 번만 뜬다', { host: hT, guest: gT });
      t.check(await guest.eval(`document.querySelector('.sk-party-toast').hidden`), '경기 화면에는 파티 알림이 없다');
      t.errorsOk('이름표 방장');
      pageErrorsOk(t, guest, '이름표 손님');
      await guest.close();
      guest = null;
    } catch (err) {
      if (host) await noteDiag(t, host, '방장');
      if (guest) await noteDiag(t, guest, '손님');
      throw err;
    } finally {
      t.server.setConfig(null);
      if (guest) await guest.close().catch(() => {});
      await fake.close();
    }
    t.note('가짜 서버라서 실서버의 인증, 전송 한도, 실제 지연은 검증하지 못했다. 함께한 판 기록은 경기를 끝까지 하지 않아 tests/party.test.mjs로만 봤다');
  }
};
