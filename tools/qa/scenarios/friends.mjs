/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 친구 목록(docs/SOCIAL_PLAN.md 5절 S2)을 실제 화면으로 검사한다. 가짜 Supabase(친구 함수 흉내는 tools/qa/fake-friends.mjs)에 두 클라이언트를 붙여
 *          받은 요청 점 → 프로필이 친구 탭을 연다 → 수락, 친구 코드로 요청(틀린 코드, 내 코드, 띄어쓰기 섞인 코드), 차단 확인과 풀기(차단당한 쪽은 코드가 없는 것처럼),
 *          기록 탭의 친구 코드 줄과 탭 키보드 이동, [같이 하기]로 친구가 만든 방에 들어가기, 로비 목록을 본 뒤 [같은 방 가기] 표시,
 *          친구 방이 없을 때 로비 안내와 내가 만든 대기실의 초대 링크 띠(링크 모양), 0009를 실행하기 전 서버(404)의 안내를 본다.
 */
import { startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, sleep } from '../kit.mjs';

const SIZE = { width: 960, height: 540 };
const SMALL = { width: 480, height: 270 };
const ME = '친구왕';
const PAL = '방장친구';
const THIRD = '셋째대원';
const THIRD_TOKEN = 'qa-friends-third-0001';
const PANEL = '#sk-my-panel-friends';

/** 페이지에서: 친구 탭의 상태 */
function tabState() {
  const panel = document.querySelector('#sk-my-panel-friends');
  if (!panel) return null;
  const vis = (n) => !!n && !n.closest('[hidden]') && n.getBoundingClientRect().height > 0;
  const text = (n) => (n ? n.textContent : '');
  const rows = (sel) => [...panel.querySelectorAll(`${sel} .sk-fr-row`)].map((r) => ({
    name: text(r.querySelector('.sk-fr-name')),
    seen: text(r.querySelector('.sk-fr-seen')),
    play: text(r.querySelector('.sk-fr-play')),
    inroom: r.classList.contains('is-inroom'),
    confirm: text(r.querySelector('.sk-fr-confirm'))
  }));
  const tab = document.querySelector('#sk-my-tab-friends');
  const badge = tab && tab.querySelector('.sk-fr-dot');
  return {
    shown: vis(panel),
    selected: tab ? tab.getAttribute('aria-selected') : null,
    badge: badge && !badge.hidden ? badge.textContent : '',
    gate: vis(panel.querySelector('.sk-fr-gate')) ? text(panel.querySelector('.sk-fr-gatetext')) : '',
    code: text(panel.querySelector('.sk-fr-coderow--main .sk-fr-code')),
    addStatus: text(panel.querySelector('.sk-fr-add + .sk-fr-status')),
    listStatus: text(panel.querySelector('.sk-fr-friends .sk-fr-status')),
    incoming: rows('.sk-fr-incoming'),
    friends: rows('.sk-fr-friends'),
    outgoing: vis(panel.querySelector('.sk-fr-outgoing')) ? rows('.sk-fr-outgoing') : [],
    blocked: vis(panel.querySelector('.sk-fr-blocked')) ? rows('.sk-fr-blocked') : [],
    noHScroll: document.documentElement.scrollWidth <= innerWidth + 1
  };
}

/** 페이지에서: 친구 코드 칸에 글자를 넣는다 */
function fillCode(value) {
  const el = document.querySelector('#sk-my-panel-friends .sk-fr-input');
  el.focus();
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 페이지에서: 이름이 name인 줄의 단추(cls)를 누른다 */
function clickRow({ list, name, cls }) {
  const row = [...document.querySelectorAll(`#sk-my-panel-friends ${list} .sk-fr-row`)].find((r) => r.querySelector('.sk-fr-name').textContent === name);
  const b = row && row.querySelector(cls);
  if (!b || b.disabled) return false;
  b.click();
  return true;
}

const tokenOf = (fake, name) => {
  for (const [tk, p] of fake.players) if (p.name === name) return tk;
  return null;
};

async function waitToken(fake, name, ms = 15000) {
  const end = Date.now() + ms;
  let tk = tokenOf(fake, name);
  while (!tk && Date.now() < end) { await sleep(100); tk = tokenOf(fake, name); }
  if (!tk) throw new Error(`시간 초과: ${name} 등록`);
  return tk;
}

async function openPlayer(page, t, nickname, size, clean = true) {
  await page.open(`${t.base}?debug=1`, { ...size, clean, initScript: qaInit({ profile: { nickname, points: 500, createdAt: 1 }, settings: LOW_QUALITY }) });
  await readyGame(page, { screen: 'menu' });
  await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
}

/** 메뉴의 [멀티플레이]로 로비를 연다. 열리지 않으면 그 화면의 상태(화면, 세션 단계, 단추 위에 덮인 요소, 페이지 오류)를 참고로 남긴다 */
async function goLobby(t, page, label) {
  await page.bringToFront();
  await page.waitFor(`(() => { const b = [...document.querySelectorAll('.sk-menu-btn')].find((x) => /멀티플레이/.test(x.textContent)); return !!b && !b.disabled; })()`, 15000, { label: `${label} 멀티 단추` });
  await page.clickText('.sk-menu-btn', '멀티플레이');
  try {
    // 처음 누르면 멀티 모듈을 받아 세션을 만든다. 보통 1초 안이지만 컴퓨터가 바쁘면 15초를 넘길 때가 있다
    await page.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 30000, { label: `${label} 로비` });
  } catch (err) {
    const why = await page.fn(() => {
      const b = [...document.querySelectorAll('.sk-menu-btn')].find((x) => /멀티플레이/.test(x.textContent));
      const r = b ? b.getBoundingClientRect() : null;
      const top = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      const s = window.__skalafpsSession;
      return {
        screen: window.__qa.ctx.screen, phase: s ? s.phase : null,
        shown: ['menu', 'lobby', 'room', 'mypage'].filter((n) => { try { return window.__qa.ui.isVisible(n); } catch (_) { return false; } }),
        disabled: b ? b.disabled : null, rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] : null,
        top: top ? `${top.tagName}.${String(top.className && top.className.baseVal !== undefined ? top.className.baseVal : top.className)}` : null
      };
    }).catch((e) => e.message);
    t.note(`${label} 로비가 열리지 않음: ${JSON.stringify(why)} 오류: ${page.errors.slice(0, 4).map((e) => `${e.type}: ${String(e.text).slice(0, 160)}`).join(' | ')}`
      + ` 콘솔 끝: ${JSON.stringify(page.console.slice(-6).map((c) => `${c.type}: ${String(c.text).slice(0, 120)}`))}`);
    throw err;
  }
  await page.waitFor(`!document.querySelector('.sk-lobby .sk-loading')`, 15000, { label: `${label} 방 목록` });
}

async function createRoom(page, name) {
  await page.clickText('.sk-lobby .sk-bar-actions .sk-btn', '방 만들기');
  await page.waitFor(`!!document.querySelector('.sk-create-sheet')`, 3000, { label: '방 만들기 시트' });
  await page.fn(() => { const el = document.querySelector('.sk-create-sheet input'); el.focus(); el.select(); });
  await page.type(name);
  await page.clickText('.sk-create-sheet .sk-form-actions .sk-btn', '방 만들기');
  await page.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 10000, { label: `대기실 ${name}` });
}

async function send(page, value) {
  await page.fn(fillCode, value);
  await page.click(`${PANEL} .sk-fr-send`);
}

export default {
  name: 'friends',
  title: '친구 목록: 받은 요청 점, 수락, 코드로 요청, 차단, 기록 탭 코드, 같이 하기, 초대 링크 띠, 친구 함수 없는 서버',
  timeoutMs: 6 * 60 * 1000,
  async run(t) {
    const fake = await startFakeSupabase({});
    t.server.setConfig(fake.config);
    let pal = null;
    let closedFake = null;
    try {
      /* ---------- 두 사람 ---------- */
      t.setSection('두 사람 등록');
      const me = await t.newPage();
      await openPlayer(me, t, ME, SIZE);
      pal = await t.browser.newPage({ isolated: true });
      await openPlayer(pal, t, PAL, SMALL);
      const meTk = await waitToken(fake, ME);
      const palTk = await waitToken(fake, PAL);
      t.check(!!meTk && !!palTk && meTk !== palTk, '두 사람이 서로 다른 기기 토큰으로 등록된다');

      /* ---------- 받은 요청 점 ---------- */
      t.setSection('받은 요청 점');
      const meCode = fake.friends.codeOf(meTk);
      const r1 = fake.friends.call('fps_friend_request', { p_token: palTk, p_code: meCode.toLowerCase().replace(/-/g, ' ') });
      t.check(r1.ok && r1.status === 'pending', '친구가 내 코드(소문자, 띄어쓰기)로 요청을 보낸다', r1);
      await openPlayer(me, t, ME, SIZE, false);
      await me.waitFor(`!document.querySelector('#sk-player-friends').hidden`, 10000, { label: '받은 요청 점' });
      const dot = await me.eval(`({ num: document.querySelector('#sk-player-friends span[aria-hidden]').textContent, sr: document.querySelector('#sk-player-friends .sk-vh').textContent, desc: document.querySelector('.sk-player').getAttribute('aria-describedby') })`);
      t.check(dot.num === '1' && dot.sr === '받은 친구 요청 1개' && /sk-player-friends/.test(dot.desc), '프로필 옆에 받은 요청 1개 점과 읽는 글자', dot);
      await t.shot('menu-friend-dot');

      /* ---------- 친구 탭에서 수락 ---------- */
      t.setSection('친구 탭에서 수락');
      await me.click('.sk-player');
      await me.waitFor('__qa.ui.isVisible("mypage")', 5000, { label: '마이페이지' });
      await me.waitFor(`document.querySelectorAll('${PANEL} .sk-fr-incoming .sk-fr-row').length === 1`, 8000, { label: '받은 요청 줄' });
      let st = await me.fn(tabState);
      t.check(st.shown && st.selected === 'true' && st.badge === '1', '요청이 있으면 프로필이 친구 탭을 열고 탭 이름 옆에 1', st);
      t.check(st.code === meCode, '내 친구 코드가 보인다', { code: st.code, meCode });
      t.check(st.incoming.length === 1 && st.incoming[0].name === PAL && st.friends.length === 0, '받은 요청에 친구 이름', st.incoming);
      t.check(st.noHScroll, '가로 스크롤이 생기지 않는다');
      // friends.css가 fps.css보다 앞에 붙으면 .sk-av-art(120x160)가 이겨 그림이 이름을 덮는다
      const faces = await me.eval(`[...document.querySelectorAll('${PANEL} .sk-fr-row .sk-fr-av')].map((a) => { const b = a.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })`);
      t.check(faces.length === 1 && faces.every(([w, h]) => w === 40 && h === 40), '줄의 대표 캐릭터 얼굴 그림은 40x40으로 작게 그린다', faces);
      await t.shot('friends-incoming');
      await me.clickText(`${PANEL} .sk-fr-accept`, '수락');
      await me.waitFor(`[...document.querySelectorAll('${PANEL} .sk-fr-friends .sk-fr-name')].some((n) => n.textContent === ${JSON.stringify(PAL)})`, 8000, { label: '친구 목록' });
      st = await me.fn(tabState);
      t.check(st.incoming.length === 0 && st.badge === '' && /친구가 됐어요/.test(st.listStatus), '수락하면 친구로 옮겨지고 점이 꺼지고 결과를 알린다', st);
      t.check(st.friends[0] && /최근 접속: 5분 안/.test(st.friends[0].seen), '친구의 최근 접속을 뭉개서 보인다', st.friends[0]);
      t.check(fake.friends.rowOf(meTk, palTk).status === 'accepted', '서버에서도 친구다');
      const palList = fake.friends.call('fps_friend_list', { p_token: palTk });
      t.check(palList.friends.length === 1 && palList.friends[0].name === ME && Object.keys(palList.friends[0]).sort().join() === 'avatar,code,name,seenMin',
        '상대 목록에도 보이고 친구 줄의 칸은 넷뿐이다', palList.friends);

      /* ---------- 코드로 요청 ---------- */
      t.setSection('코드로 요청');
      await send(me, 'abc');
      await me.waitFor(`/친구 코드 모양이 아니에요/.test(document.querySelector('${PANEL} .sk-fr-add + .sk-fr-status').textContent)`, 3000, { label: '틀린 코드' });
      t.check(!fake.stats.rpc.fps_friend_request, '모양이 틀린 코드는 서버에 묻지 않는다', fake.stats.rpc);
      await send(me, meCode.toLowerCase());
      await me.waitFor(`/내 친구 코드예요/.test(document.querySelector('${PANEL} .sk-fr-add + .sk-fr-status').textContent)`, 3000, { label: '내 코드' });
      t.check(!fake.stats.rpc.fps_friend_request, '내 코드도 서버에 묻지 않는다');
      fake.players.set(THIRD_TOKEN, { name: THIRD, points: 0, loadout: { avatar: 'av_sapper' } });
      const thirdCode = fake.friends.codeOf(THIRD_TOKEN);
      await send(me, ` ${thirdCode.replace(/-/g, '').toLowerCase()} `);
      await me.waitFor(`document.querySelectorAll('${PANEL} .sk-fr-outgoing .sk-fr-row').length === 1`, 8000, { label: '보낸 요청' });
      st = await me.fn(tabState);
      t.check(/요청을 보냈어요/.test(st.addStatus) && st.outgoing[0].name === THIRD && st.outgoing[0].seen === '수락을 기다리는 중', '하이픈 없이 적어도 요청이 가고 보낸 요청에 보인다', st);
      t.check(await me.eval(`document.querySelector('${PANEL} .sk-fr-input').value === ''`), '보낸 뒤 입력칸을 비운다');
      const row3 = fake.friends.rowOf(meTk, THIRD_TOKEN);
      t.check(row3 && row3.status === 'pending' && row3.by === meTk, '서버에 내가 보낸 대기 요청이 있다', row3);
      t.errorsOk('친구 요청');

      /* ---------- 차단 ---------- */
      t.setSection('차단');
      const acc = fake.friends.call('fps_friend_respond', { p_token: THIRD_TOKEN, p_id: meCode, p_accept: true });
      t.check(acc.ok && acc.status === 'accepted', '셋째가 요청을 받는다', acc);
      await me.clickText(`${PANEL} .sk-fr-friends .sk-btn`, '새로 고침');
      await me.waitFor(`document.querySelectorAll('${PANEL} .sk-fr-friends .sk-fr-row').length === 2`, 8000, { label: '친구 둘' });
      st = await me.fn(tabState);
      const third = st.friends.find((f) => f.name === THIRD);
      t.check(third && st.outgoing.length === 0, '받아들인 사람은 보낸 요청에서 친구로 옮겨진다', st);
      t.check(third && third.seen === '접속 기록 없음', '목록을 연 적 없는 사람은 접속 기록 없음', third);
      t.check(await me.fn(clickRow, { list: '.sk-fr-friends', name: THIRD, cls: '.sk-fr-block' }), '셋째 줄의 차단을 누른다');
      await me.waitFor(`!!document.querySelector('${PANEL} .sk-fr-confirm')`, 3000, { label: '차단 확인' });
      st = await me.fn(tabState);
      const conf = (st.friends.find((f) => f.name === THIRD) || {}).confirm || '';
      t.check(/셋째대원님을 차단할까요/.test(conf) && /알리지 않아요/.test(conf), '차단 전에 묻고 상대에게 알리지 않는다고 말한다', conf);
      t.check(await me.eval(`!!document.activeElement && document.activeElement.hasAttribute('data-fr-keep')`), '확인 칸은 그대로 두기에 포커스');
      await t.shot('friends-block-confirm');
      await me.clickText(`${PANEL} .sk-fr-confirm .sk-btn`, '차단하기');
      await me.waitFor(`document.querySelectorAll('${PANEL} .sk-fr-blocked .sk-fr-row').length === 1`, 8000, { label: '차단 목록' });
      st = await me.fn(tabState);
      t.check(st.friends.length === 1 && st.friends[0].name === PAL && st.blocked[0].name === THIRD && /차단했어요/.test(st.listStatus), '차단하면 친구에서 빠지고 차단 목록에 보인다', st);
      const back = fake.friends.call('fps_friend_request', { p_token: THIRD_TOKEN, p_code: meCode });
      t.check(back.ok === false && back.error === 'CODE_NOT_FOUND', '차단당한 쪽은 요청할 수 없고 차단을 알 수 없다(코드가 없는 것처럼)', back);
      const theirs = fake.friends.call('fps_friend_list', { p_token: THIRD_TOKEN });
      t.check(!JSON.stringify(theirs).includes(ME), '차단당한 쪽 목록 어디에도 내가 없다', theirs);
      await send(me, thirdCode);
      await me.waitFor(`/차단한 대원이에요/.test(document.querySelector('${PANEL} .sk-fr-add + .sk-fr-status').textContent)`, 5000, { label: '차단한 사람에게 요청' });
      t.check(true, '내가 차단한 사람에게는 요청할 수 없다고 알린다');
      await me.clickText(`${PANEL} .sk-fr-unblock`, '차단 풀기');
      await me.waitFor(`!document.querySelector('${PANEL} .sk-fr-blocked .sk-fr-row')`, 8000, { label: '차단 풀기' });
      t.check((fake.friends.rowOf(meTk, THIRD_TOKEN) || {}).status === 'none', '차단을 풀면 서버의 줄이 비워진다(다시 친구는 아니다)', fake.friends.rowOf(meTk, THIRD_TOKEN));
      t.errorsOk('차단');

      /* ---------- 기록 탭 ---------- */
      t.setSection('기록 탭의 친구 코드');
      await me.click('#sk-my-tab-record');
      await me.waitFor(`!document.querySelector('#sk-my-panel-record').hidden`, 3000, { label: '기록 탭' });
      const rec = await me.eval(`(() => { const r = document.querySelector('#sk-my-panel-record .sk-fr-coderow--record'); return { shown: !!r && !r.closest('[hidden]') && r.getBoundingClientRect().height > 0, code: r ? r.querySelector('.sk-fr-code').textContent : '' }; })()`);
      t.check(rec.shown && rec.code === meCode, '기록 탭 닉네임 칸 아래에 친구 코드', rec);
      await t.shot('record-friend-code');
      await me.eval(`document.querySelector('#sk-my-tab-record').focus()`);
      await me.press('ArrowLeft');
      const leftTo = await me.eval(`document.querySelector('[role=tab][aria-selected=true]').id`);
      await me.press('ArrowLeft');
      const wrapTo = await me.eval(`document.querySelector('[role=tab][aria-selected=true]').id`);
      t.check(leftTo === 'sk-my-tab-codex' && wrapTo === 'sk-my-tab-friends', '← 는 왼쪽 탭으로, 처음에서는 끝으로 간다', { leftTo, wrapTo });

      /* ---------- 같이 하기: 친구 방 ---------- */
      t.setSection('같이 하기: 친구가 만든 방');
      await goLobby(t, pal, '친구');
      await createRoom(pal, '친구 방');
      await me.bringToFront();
      await me.waitFor(`document.querySelector('#sk-my-tab-friends').getAttribute('aria-selected') === 'true'`, 3000, { label: '친구 탭' });
      st = await me.fn(tabState);
      const palRow0 = st.friends.find((f) => f.name === PAL);
      t.check(palRow0 && palRow0.play === '같이 하기' && !palRow0.inroom, '로비 목록을 아직 못 봤으면 [같이 하기]', palRow0);
      t.check(await me.fn(clickRow, { list: '.sk-fr-friends', name: PAL, cls: '.sk-fr-play' }), '[같이 하기]를 누른다');
      await me.waitFor('__qa.ctx.screen === "room" && __qa.ui.isVisible("room")', 25000, { label: '친구 대기실에 들어감' });
      t.check(/친구 방/.test(await me.eval(`document.querySelector('.sk-room-title').textContent`)), '로비를 열어 친구가 만든 방에 들어간다');
      await pal.waitFor(`document.querySelector('.sk-room').textContent.includes(${JSON.stringify(ME)})`, 8000, { label: '친구 화면에 내가 보임' });
      t.check(!(await me.eval(`!!document.querySelector('.sk-fr-invite')`)), '친구 방에 들어가면 초대 띠는 없다');
      await t.shot('friends-joined');
      t.errorsOk('같이 하기');

      await me.clickText('.sk-room .sk-btn', '나가기');
      await me.waitFor('__qa.ctx.screen === "lobby" && __qa.ui.isVisible("lobby")', 10000, { label: '로비로' });
      // 방을 나가는 동안(leaving)은 이전 목록이 보이고, 로비에 다시 들어가면 새 목록을 받기 전까지 빈 목록(loading)이 된다.
      // 새로 받은 목록(새로고침 단추가 다시 켜짐)에 친구 방이 있을 때 메뉴로 나가야 그 목록이 '마지막으로 받은 로비 목록'이 된다
      await me.waitFor(`(() => {
        const s = window.__skalafpsSession;
        const refresh = document.querySelector('.sk-lobby [aria-label="방 목록 새로고침"]');
        return !!s && s.phase === 'lobby' && !!refresh && !refresh.disabled && [...document.querySelectorAll('.sk-room-row')].some((r) => r.textContent.includes('친구 방'));
      })()`, 10000, { label: '로비 목록에 친구 방(새로 받은 목록)' });
      await me.clickText('.sk-lobby .sk-bar .sk-btn', '메뉴');
      await me.waitFor('__qa.ui.isVisible("menu")', 10000, { label: '메뉴' });
      await me.click('.sk-player');
      await me.waitFor('__qa.ui.isVisible("mypage")', 5000, { label: '마이페이지' });
      t.check((await me.eval(`document.querySelector('[role=tab][aria-selected=true]').id`)) === 'sk-my-tab-record', '받은 요청이 없으면 프로필은 기록 탭');
      await me.click('#sk-my-tab-friends');
      st = await me.fn(tabState);
      const palRow1 = st.friends.find((f) => f.name === PAL);
      t.check(palRow1 && palRow1.play === '같은 방 가기' && palRow1.inroom, '로비 목록에 친구 방이 있었으면 [같은 방 가기]', palRow1);

      /* ---------- 친구 방이 없을 때 ---------- */
      t.setSection('친구 방이 없을 때: 초대 링크 띠');
      await pal.bringToFront();
      await pal.clickText('.sk-room .sk-btn', '나가기');
      await pal.waitFor('__qa.ctx.screen === "lobby"', 10000, { label: '친구가 방을 나감' });
      await me.bringToFront();
      t.check(await me.fn(clickRow, { list: '.sk-fr-friends', name: PAL, cls: '.sk-fr-play' }), '[같은 방 가기]를 누른다');
      await me.waitFor(`(document.querySelector('.sk-lobby .sk-alert--info') || { textContent: '' }).textContent.includes('만든 방이 목록에 없어요')`, 20000, { label: '친구 방 없음 안내' });
      const miss = await me.eval(`document.querySelector('.sk-lobby .sk-alert--info').textContent`);
      t.check(miss.includes(PAL) && /초대 링크/.test(miss), '없으면 방을 만들고 초대 링크를 보내라고 알린다', miss);
      t.check(await me.eval('__qa.ctx.screen === "lobby"'), '없는 방에 들어가려 하지 않고 로비에 남는다');
      await t.shot('friends-missing');
      // 클립보드에 넣은 글자를 받아 둔다(숨김 데스크톱의 클립보드 권한과 상관없이 링크 모양을 본다)
      await me.eval(`(() => { window.__copied = null; const c = navigator.clipboard; if (c) Object.defineProperty(c, 'writeText', { configurable: true, value: async (s) => { window.__copied = String(s); } }); return !!c; })()`);
      await createRoom(me, '초대 방');
      await me.waitFor(`!!document.querySelector('.sk-room .sk-fr-invite')`, 5000, { label: '초대 띠' });
      const strip = await me.eval(`document.querySelector('.sk-room .sk-fr-invite').textContent`);
      t.check(strip.includes(`${PAL}님에게 이 방 초대 링크를 보내세요`), '내가 만든 대기실에 친구에게 보낼 초대 링크 띠', strip);
      await me.clickText('.sk-room .sk-fr-invcopy', '초대 링크 복사');
      await me.waitFor(`/복사/.test(document.querySelector('.sk-room .sk-fr-invnote').textContent)`, 3000, { label: '복사 결과' });
      const copied = await me.eval('window.__copied');
      const idText = await me.eval(`[...document.querySelectorAll('.sk-room .sk-chip--dim')].map((c) => c.textContent).find((s) => s.startsWith('#')) || ''`);
      const roomId = idText.slice(1);
      t.check(typeof copied === 'string' && /^http:\/\/127\.0\.0\.1:\d+\/[^?#]*\?join=[a-z0-9_-]{1,40}$/i.test(copied) && copied.endsWith(`?join=${encodeURIComponent(roomId)}`),
        '초대 링크는 주소 + ?join=방 번호뿐이다(debug 같은 다른 인자, 닉네임, 토큰 없음)', { copied, roomId });
      await t.shot('friends-invite-strip');
      await me.click('.sk-room .sk-fr-invclose');
      t.check(!(await me.eval(`!!document.querySelector('.sk-fr-invite')`)), '닫으면 띠가 사라진다');
      t.errorsOk('초대 링크 띠');
      const palErrors = pal.errors.filter((e) => e.type !== 'http' || !/fps_friend_/.test(e.text || ''));
      t.check(palErrors.length === 0, '친구 쪽 화면에도 오류가 없다', palErrors.slice(0, 4).map((e) => `${e.type}: ${String(e.text).slice(0, 200)}`).join(' | '));

      /* ---------- 0009 전 서버 ---------- */
      t.setSection('친구 함수가 없는 서버(0009 실행 전)');
      closedFake = await startFakeSupabase({ friends: false });
      t.server.setConfig(closedFake.config);
      const old = await t.newPage();
      await openPlayer(old, t, '옛서버대원', SIZE);
      await waitToken(closedFake, '옛서버대원');
      const endAt = Date.now() + 10000;
      while (!closedFake.stats.rpc.fps_friend_list && Date.now() < endAt) await sleep(100);
      t.check(closedFake.stats.rpc.fps_friend_list >= 1, '메뉴가 친구 목록을 한 번 물어본다', closedFake.stats.rpc);
      await sleep(300);
      t.check(await old.eval(`document.querySelector('#sk-player-friends').hidden`), '점은 뜨지 않는다');
      await old.click('.sk-player');
      await old.waitFor('__qa.ui.isVisible("mypage")', 5000, { label: '마이페이지' });
      t.check(await old.eval(`!!document.querySelector('#sk-my-panel-record .sk-fr-coderow--record').closest('[hidden]') || document.querySelector('#sk-my-panel-record .sk-fr-coderow--record').hidden`), '기록 탭에 친구 코드 줄이 없다');
      await old.click('#sk-my-tab-friends');
      await old.waitFor(`/아직 열리지 않았어요/.test(document.querySelector('${PANEL} .sk-fr-gatetext').textContent)`, 5000, { label: '닫힌 안내' });
      st = await old.fn(tabState);
      t.check(st.gate.includes('친구 기능이 아직 열리지 않았어요') && st.friends.length === 0, '친구 탭은 아직 열리지 않았다고만 알린다', st.gate);
      const calls = closedFake.stats.rpc.fps_friend_list;
      await old.click('#sk-my-tab-record');
      await old.click('#sk-my-tab-friends');
      await sleep(300);
      t.check(closedFake.stats.rpc.fps_friend_list === calls, '404를 받은 뒤에는 탭을 오가도 다시 묻지 않는다(5분에 한 번)', closedFake.stats.rpc);
      await t.shot('friends-closed');
      t.errorsOk('친구 함수 없는 서버', { allow: [/fps_friend_list/] });
    } finally {
      if (pal) { try { await pal.close(); } catch (_) { /* 이미 닫힘 */ } }
      await fake.close();
      if (closedFake) await closedFake.close();
    }
  }
};
