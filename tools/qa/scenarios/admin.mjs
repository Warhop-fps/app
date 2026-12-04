/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 운영 콘솔(admin/)을 빌드한 그대로(dist-admin과 같은 모양, CSP 포함) 띄워 실제 화면으로 검사한다.
 *          가짜 Supabase + 진짜 API Worker 코드(tools/qa/fake-admin.mjs)와 Node 중계 서버를 쓰고,
 *          로그인(틀린 비밀번호) → 2단계 인증(틀린 코드·맞는 코드) → 개요 → 건의함(고르기·답 저장·상태) → 공지(미리 보기·보내기·게임 쪽 수신·내리기)
 *          → 회원(찾기·자세히, 기록 남음) → 관리 기록 → 방(관전·운영자 단추, 운영자 탭 주소) → 로그아웃 → 처음 쓰는 관리자의 인증 앱 등록 → 관리자가 아닌 계정 거절 → 자리 비움 자동 로그아웃을 본다.
 *          화면은 기본 960×540(태블릿 폭: 아이콘 메뉴)과, 같은 픽셀 수로 그린 1440×810(데스크톱 폭: 글자 메뉴) 두 가지로 찍는다.
 */
import { join } from 'node:path';
import { buildAdmin } from '../../build-admin.mjs';
import { startRelay } from '../../../server/relay/src/node.js';
import { createNoticeFeed, generateNoticeKeys } from '../../../js/net/notice.js';
import { connect } from '../../../js/net/index.js';
import { FAKE_TOTP_CODE, seedAdminData, startFakeAdmin } from '../fake-admin.mjs';
import { startServer } from '../server.mjs';
import { sleep } from '../kit.mjs';

const KEY = 'sb_publishable_qa_admin';
const OWNER = { email: 'owner@example.com', password: 'qa-owner-pass-1' };
const NEWBIE = { email: 'new-admin@example.com', password: 'qa-new-pass-1' };
const STRANGER = { email: 'stranger@example.com', password: 'qa-stranger-pass-1' };
/** 일부러 낸 실패(틀린 비밀번호·코드, 관리자 아님)는 브라우저가 http 오류로 남긴다 */
const EXPECTED_HTTP = [/^(400|401|403) http:\/\/127\.0\.0\.1:\d+\/(auth|rest)\/v1\//];
const SMALL = { width: 960, height: 540 };

/** 페이지에서: 지금 보이는 화면과 몇 가지 값 */
function look() {
  const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.getBoundingClientRect().height > 0; };
  const msg = document.getElementById('auth-msg');
  return {
    view: document.getElementById('root').dataset.view,
    auth: vis('auth'), app: vis('app'),
    login: !!document.getElementById('login-form'), verify: !!document.getElementById('mfa-form'), enroll: !!document.getElementById('enroll-form'),
    msg: msg && !msg.hidden ? msg.textContent : '',
    title: document.title, who: document.getElementById('who').textContent,
    current: [...document.querySelectorAll('#nav .nav-link[aria-current="page"]')].map((a) => a.dataset.page),
    noHScroll: document.documentElement.scrollWidth <= innerWidth + 1,
    toasts: [...document.querySelectorAll('#toasts .toast-text')].map((x) => x.textContent)
  };
}

/** 칸을 진짜 입력(클릭 + 글자)으로 채운다 */
async function fill(page, sel, value) {
  await page.click(sel);
  await page.fn((s) => { const e = document.querySelector(s); e.select(); }, sel);
  await page.type(value);
}

async function login(page, { email, password }) {
  await page.waitFor('!!document.getElementById("login-form")', 15000, { label: '로그인 칸' });
  await fill(page, '#login-email', email);
  await fill(page, '#login-password', password);
  await page.click('#login-form button[type=submit]');
}

/** 데스크톱 폭으로 찍기: 픽셀 수는 960×540 상한과 같게 두고 CSS 폭만 1440으로(글자가 작게 찍힌다) */
async function desktopShot(t, page, name) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 810, deviceScaleFactor: 960 / 1440, mobile: false });
  await sleep(250);
  await t.shot(`${name}-desktop`);
  await page.send('Emulation.setDeviceMetricsOverride', { width: SMALL.width, height: SMALL.height, deviceScaleFactor: 1, mobile: false });
  await sleep(150);
}

/** 두 크기로 찍는다. 알림(토스트)은 치우고 맨 위로 올려 찍는다 */
async function shots(t, page, name) {
  await page.eval('document.getElementById("toasts").replaceChildren(); window.scrollTo(0, 0); document.activeElement && document.activeElement.blur && document.activeElement.blur(); true');
  await page.mouseMove(2, 2);
  await t.shot(name);
  await desktopShot(t, page, name);
}

const goto = (page, hash) => page.eval(`location.hash = ${JSON.stringify(hash)}`);

export default {
  name: 'admin',
  title: '운영 콘솔: 로그인 · 2단계 인증(등록·확인) · 개요 · 건의함 · 공지(서명·중계) · 회원 · 관리 기록 · 거절 · 자리 비움',
  timeoutMs: 6 * 60 * 1000,
  async run(t) {
    const keys = await generateNoticeKeys();
    // 방 목록과 관전 표는 공지와 같은 열쇠로 서명한다(중계 서버는 공개 열쇠로 확인)
    const relay = await startRelay({ port: 0, spectateKey: keys.publicKey });
    const nets = [];
    const srv = await startFakeAdmin({ key: KEY, noticePrivateKey: keys.privateKey });
    const fake = srv.fake;
    seedAdminData(fake);
    fake.addUser({ ...OWNER, admin: true, totp: true });
    fake.addUser({ ...NEWBIE, admin: true, totp: false });
    fake.addUser({ ...STRANGER, admin: false, totp: true });
    const outDir = join(t.outDir, 'admin-build');
    const built = await buildAdmin({
      outDir,
      config: { supabase: { url: srv.url, anonKey: KEY }, transport: 'relay', relay: { url: relay.url }, notice: { key: keys.publicKey }, api: { url: srv.url } }
    });
    const site = await startServer({ root: outDir, config: null });
    srv.setAdminOrigin(site.url);
    const URL_ = `${site.base}index.html?debug=1`;
    let feed = null;
    try {
      t.check(built.csp.includes("frame-ancestors 'none'") && built.csp.includes(srv.url) && built.csp.includes(relay.url.replace(/^http/, 'ws')), '빌드한 CSP에 가짜 서버·중계 주소가 들어간다', built.csp);

      /* ---------- 로그인 ---------- */
      t.setSection('로그인');
      const page = await t.newPage();
      await page.open(URL_, { ...SMALL, clean: true });
      await page.waitFor('window.__admin && window.__admin.state().view === "auth"', 15000, { label: '로그인 화면' });
      let v = await page.fn(look);
      t.check(v.auth && !v.app && v.login, '처음에는 로그인 화면만 보인다', v);
      t.check(await page.eval('document.querySelector("meta[name=robots]").content.includes("noindex")'), '검색에 걸리지 않는다(meta)');
      t.check(await page.eval('!!document.querySelector("meta[http-equiv=Content-Security-Policy]")'), 'HTML에 CSP가 있다');
      t.check(await page.eval('document.querySelectorAll("input[name]").length === 0'), '칸에 name이 없다');
      t.check(await page.eval('!document.querySelector("a[href*=signup], #signup")'), '가입 화면·단추가 없다');
      await shots(t, page, 'login');

      await login(page, { email: OWNER.email, password: 'wrong-pass' });
      await page.waitFor('(() => { const m = document.getElementById("auth-msg"); return m && !m.hidden; })()', 10000, { label: '실패 문구' });
      v = await page.fn(look);
      t.check(v.login && /비밀번호를 확인/.test(v.msg), '틀린 비밀번호는 이유를 나누지 않는 문구', v.msg);
      t.check(await page.eval('document.getElementById("login-password").value === ""'), '실패하면 비밀번호 칸을 비운다');
      await login(page, OWNER);
      await page.waitFor('!!document.getElementById("mfa-form")', 10000, { label: '2단계 인증 화면' });
      t.check(await page.eval('window.__admin.state().api.aal') === 'aal1', '비밀번호만으로는 aal1', await page.eval('window.__admin.state().api'));
      // 2단계 인증 스위치를 묻는 fps_admin_mfa_required(0011)는 aal1에서 부르는 것이 설계다. 데이터 RPC만 센다
      const before = fake.log.filter((x) => x.path.startsWith('/rest/') && !x.path.endsWith('/fps_admin_mfa_required')).length;
      t.check(before === 0, 'aal1에서는 데이터(RPC)를 하나도 부르지 않는다', before);
      await shots(t, page, '2fa');

      await fill(page, '#mfa-code', '000000');
      await page.click('#mfa-form button[type=submit]');
      await page.waitFor('(() => { const m = document.querySelector("#mfa-form .form-msg"); return m && !m.hidden && m.textContent.length > 0; })()', 10000, { label: '틀린 코드 문구' });
      t.check(await page.eval('!!document.getElementById("mfa-form")'), '틀린 코드면 그대로 머문다');
      await fill(page, '#mfa-code', FAKE_TOTP_CODE);
      await page.click('#mfa-form button[type=submit]');
      await page.waitFor('window.__admin.state().view === "app"', 15000, { label: '콘솔 열림' });
      v = await page.fn(look);
      t.check(v.app && v.who === OWNER.email && v.current[0] === 'overview', '인증 뒤 개요가 열리고 윗줄에 이메일', v);
      t.check(fake.audit.some((a) => a.action === 'auth.login' && a.actorEmail === OWNER.email && Date.now() - a.at < 60000), '로그인이 관리 기록에 남는다');
      t.errorsOk('로그인(일부러 틀린 비밀번호·코드)', { allow: EXPECTED_HTTP });

      /* ---------- 개요 ---------- */
      t.setSection('개요');
      await page.waitFor('document.querySelectorAll(".kpi-grid .kpi:not(.kpi-loading)").length >= 6 && !!document.querySelector(".chart") && document.querySelectorAll(".feed-item").length > 0', 15000, { label: '개요 숫자' });
      const ov = await page.fn(() => ({
        kpis: [...document.querySelectorAll('.kpi')].map((k) => `${k.querySelector('.kpi-label').textContent}=${k.querySelector('.kpi-value').textContent}`),
        bars: document.querySelectorAll('.chart .chart-bar').length,
        feed: document.querySelectorAll('.feed-item').length,
        noHScroll: document.documentElement.scrollWidth <= innerWidth + 1
      }));
      t.check(ov.bars === 14, '가입 그래프는 14일', ov);
      t.check(ov.kpis.some((k) => k.startsWith('전체 회원=') && k.includes('60')), '회원 수 카드', ov.kpis);
      t.check(ov.feed > 0 && ov.feed <= 15, '최근 활동', ov.feed);
      t.check(ov.noHScroll, '가로 스크롤이 없다');
      await shots(t, page, 'overview');

      /* ---------- 건의함 ---------- */
      t.setSection('건의함');
      await goto(page, '#/inbox');
      await page.waitFor('document.querySelectorAll("#ib-list .list-row").length > 0', 15000, { label: '건의 목록' });
      const firstId = await page.eval('Number(document.querySelector("#ib-list .list-row[data-status=new]").dataset.id)');
      await page.click(`#ib-list .list-row[data-id="${firstId}"]`);
      await page.waitFor('!!document.getElementById("ib-reply")', 10000, { label: '건의 내용' });
      await fill(page, '#ib-reply', '알려 줘서 고마워요. 다음 패치에서 고칠게요.');
      await page.click('#ib-reply-save');
      await page.waitFor('[...document.querySelectorAll("#toasts .toast-text")].some((x) => /답을 저장했어요/.test(x.textContent))', 10000, { label: '답 저장 알림' });
      const fb = fake.feedback.find((f) => f.id === firstId);
      t.check(fb && fb.reply === '알려 줘서 고마워요. 다음 패치에서 고칠게요.' && fb.status !== 'new', '답이 저장되고 새 글이면 확인함으로', fb && { reply: fb.reply, status: fb.status });
      t.check(fake.audit.some((a) => a.action === 'feedback.reply' && a.target === `feedback:${firstId}`), '답 저장이 관리 기록에 남는다');
      await page.click('.seg-btn[data-status="done"]');
      await page.waitFor(`document.querySelector('.seg-btn[data-status="done"]').getAttribute('aria-pressed') === 'true'`, 10000, { label: '상태 반영' });
      t.check(fb.status === 'done' && fake.audit.some((a) => a.action === 'feedback.status' && a.detail.to === 'done' && a.target === `feedback:${firstId}`), '상태 바꾸기도 저장·기록', fb.status);
      await fill(page, '#ib-search', '샷건');
      await page.waitFor('[...document.querySelectorAll("#ib-list .list-row")].length > 0 && [...document.querySelectorAll("#ib-list .list-row")].every((r) => r.textContent.includes("샷건"))', 10000, { label: '검색' });
      t.check(true, '본문 검색이 된다');
      await fill(page, '#ib-search', '');
      await page.waitFor('document.querySelectorAll("#ib-list .list-row").length > 5', 10000, { label: '검색 지움' });
      await page.click(`#ib-list .list-row[data-id="${firstId}"]`).catch(() => {});
      await sleep(300);
      await shots(t, page, 'inbox');

      /* ---------- 공지 ---------- */
      t.setSection('공지');
      // 게임 쪽 받는 사람(Node): 같은 공개 열쇠로 확인한다
      const got = [];
      const hidden = [];
      feed = createNoticeFeed({ url: relay.url, publicKey: keys.publicKey, onShow: (n) => got.push(n), onHide: (id) => hidden.push(id) });
      feed.start();
      await goto(page, '#/notices');
      await page.waitFor('window.__admin.state().hub && window.__admin.state().hub.connected', 20000, { label: '중계 연결' });
      await fill(page, '#nt-text', '오늘 밤 9시에   팀전 한 판 합니다!\n많이 와 주세요');
      await page.waitFor('document.querySelector("#nt-preview .game-banner-text").textContent.includes("한 판 합니다! 많이")', 5000, { label: '미리 보기' });
      t.check(await page.eval('document.getElementById("nt-send").disabled === false'), '보내기 단추가 켜진다');
      await shots(t, page, 'notices-compose');
      await page.click('#nt-send');
      await page.waitFor('!!document.querySelector("dialog.dialog[open]")', 5000, { label: '확인 창' });
      await t.shot('notices-confirm');
      await page.clickText('dialog.dialog .btn', '보내기');
      await page.waitFor('!!document.getElementById("nt-retract")', 15000, { label: '게시 중' });
      const sent = fake.audit.filter((a) => a.action === 'notice.send').at(-1);
      t.check(sent && sent.actorEmail === OWNER.email && sent.detail.text === '오늘 밤 9시에 팀전 한 판 합니다! 많이 와 주세요', '보낸 공지가 관리 기록에 먼저 남는다(Worker가 RPC로)', sent);
      const start = Date.now();
      while (!got.length && Date.now() - start < 10000) await sleep(100);
      t.check(got.length === 1 && got[0].text === '오늘 밤 9시에 팀전 한 판 합니다! 많이 와 주세요', 'Worker가 서명한 공지를 게임 쪽 확인 함수가 받아들인다', got);
      t.check(await page.eval('!document.getElementById("live-pill").hidden'), '윗줄에 게시 중 표시');
      await page.waitFor('document.querySelectorAll("#nt-history tbody tr").length > 0', 10000, { label: '보낸 기록' });
      await shots(t, page, 'notices');
      await page.click('#nt-retract');
      await page.waitFor('!!document.querySelector("dialog.dialog[open]")', 5000, { label: '내리기 확인 창' });
      await page.clickText('dialog.dialog .btn', '내리기');
      await page.waitFor('!document.getElementById("nt-retract")', 15000, { label: '내림' });
      const s2 = Date.now();
      while (!hidden.length && Date.now() - s2 < 10000) await sleep(100);
      t.check(hidden.length === 1 && hidden[0] === got[0].id, '내리면 게임 쪽에서도 사라진다', hidden);
      t.check(fake.audit.some((a) => a.action === 'notice.retract'), '내림도 관리 기록에 남는다');

      /* ---------- 회원 ---------- */
      t.setSection('회원');
      await goto(page, '#/players');
      await page.waitFor('document.querySelectorAll("#pl-results tbody tr").length > 0', 15000, { label: '회원 목록' });
      await fill(page, '#pl-search', '골든이글');
      await page.waitFor('(() => { const r = document.querySelectorAll("#pl-results tbody tr"); return r.length > 0 && r[0].textContent.includes("골든이글"); })()', 10000, { label: '회원 찾기' });
      const viewsBefore = fake.audit.filter((a) => a.action === 'player.view').length;
      await page.clickText('#pl-results .link-btn', '골든이글');
      await page.waitFor('!!document.getElementById("pl-name")', 10000, { label: '회원 자세히' });
      const pd = await page.fn(() => ({
        name: document.getElementById('pl-name').textContent,
        points: document.getElementById('pl-points').textContent,
        tables: document.querySelectorAll('#pl-detail table').length,
        buttons: [...document.querySelectorAll('#pl-detail button')].map((b) => b.textContent)
      }));
      t.check(pd.name === '골든이글' && pd.points === '48,210' && pd.tables === 3, '회원 자세히(포인트·기록 표 셋)', pd);
      t.check(pd.buttons.length === 0, '회원 화면에는 바꾸는 단추가 없다', pd.buttons);
      t.check(fake.audit.filter((a) => a.action === 'player.view').length === viewsBefore + 1, '회원 정보를 연 일이 기록된다');
      await shots(t, page, 'players');

      /* ---------- 순위(랭킹, 0010) ---------- */
      t.setSection('순위');
      await goto(page, '#/ranking');
      await page.waitFor('document.querySelectorAll("#rk-list tbody tr").length > 0', 15000, { label: '순위 표' });
      const rankRows = () => page.fn(() => [...document.querySelectorAll('#rk-list tbody tr')].map((r) => ({
        id: Number(r.dataset.id), rank: r.children[0].textContent, tags: r.children[4].textContent, flag: r.children[5].textContent,
        acts: [...r.querySelectorAll('button')].map((b) => b.dataset.act)
      })));
      let rk = await rankRows();
      t.check(rk.length === 8 && rk[0].rank === '1위' && /순위표에 보임/.test(rk[0].tags) && rk[0].acts.join() === 'excluded,trusted', '공개 등수, 보임 표시, 빼기와 확인함 단추', rk.slice(0, 2));
      const heldRow = rk.find((r) => /빠른 킬 보류/.test(r.tags));
      t.check(!!heldRow && heldRow.rank === '–' && /22킬 \/ 1분 50초/.test(heldRow.flag), '보류 줄은 공개 등수 없이 빠른 킬 판을 보인다', heldRow);
      t.check(rk.some((r) => /로그인 안 함/.test(r.tags)) && rk.some((r) => /판 수 부족 1\/3/.test(r.tags)), '로그인 안 함, 판 수 부족 줄도 같은 순서로 보인다');
      await fill(page, '#rk-reason', '부계정 의심');
      await page.click(`#rk-list tr[data-id="${rk[0].id}"] button[data-act="excluded"]`);
      await page.waitFor(`/순위에서 뺌/.test(document.querySelector('#rk-list tr[data-id="${rk[0].id}"]').textContent)`, 10000, { label: '뺌' });
      const mk = fake.rankMarks.get(rk[0].id);
      t.check(!!mk && mk.state === 'excluded' && mk.reason === '부계정 의심' && mk.byEmail === OWNER.email, '빼기는 까닭, 바꾼 사람과 함께 서버에 간다', mk);
      rk = await rankRows();
      t.check(rk[0].rank === '–' && rk[1].rank === '1위', '뺀 회원은 공개 등수가 없어지고 다음 사람이 1위', rk.slice(0, 2).map((r) => r.rank));
      t.check(await page.eval(`/부계정 의심/.test(document.getElementById('rk-marks').textContent)`), '운영자 표시 표에 까닭이 보인다');
      await page.click(`#rk-list tr[data-id="${heldRow.id}"] button[data-act="trusted"]`);
      await page.waitFor(`!/빠른 킬 보류/.test(document.querySelector('#rk-list tr[data-id="${heldRow.id}"]').textContent)`, 10000, { label: '확인함' });
      t.check(fake.rankMarks.get(heldRow.id) && fake.rankMarks.get(heldRow.id).state === 'trusted', '확인함은 보류를 푼다');
      await shots(t, page, 'ranking');
      await page.click(`#rk-list tr[data-id="${rk[0].id}"] button[data-act="none"]`);
      await page.waitFor(`!/순위에서 뺌/.test(document.querySelector('#rk-list tr[data-id="${rk[0].id}"]').textContent)`, 10000, { label: '되돌리기' });
      t.check(fake.rankMarks.get(rk[0].id) && fake.rankMarks.get(rk[0].id).state === 'none', '되돌리기는 지우지 않고 none으로 남긴다(누가 되돌렸는지)');
      await page.waitFor(`/운영자 표시 1명/.test(document.getElementById('rk-marks').textContent)`, 10000, { label: '표시 표 갱신' });
      t.check(await page.eval(`!/부계정 의심/.test(document.getElementById('rk-marks').textContent)`), '되돌린 회원은 운영자 표시 표에서 빠진다(확인함 한 명만 남음)');

      /* ---------- 관리 기록 ---------- */
      t.setSection('관리 기록');
      await goto(page, '#/audit');
      await page.waitFor('document.querySelectorAll("#au-table tbody tr").length > 0', 15000, { label: '관리 기록 표' });
      const au = await page.fn(() => [...document.querySelectorAll('#au-table tbody tr')].map((r) => r.children[2].textContent));
      t.check(au[0] === '회원 정보 봄' && au.includes('공지 보냄') && au.includes('로그인'), '새 기록부터, 한국어 이름으로', au.slice(0, 6));
      await page.click('.tab[data-group="notice"]');
      await page.waitFor('[...document.querySelectorAll("#au-table tbody tr")].every((r) => /공지/.test(r.children[2].textContent))', 10000, { label: '공지 묶음' });
      await page.click('.tab[data-group=""]');
      await page.waitFor('document.querySelectorAll("#au-table tbody tr").length > 4', 10000, { label: '전체' });
      await shots(t, page, 'audit');

      /* ---------- 방(관전, 운영자) ---------- */
      t.setSection('방');
      const hostNet = await connect({ transport: 'relay', relayUrl: relay.url, playerId: 'qa-host', name: '방장', socket: { backoff: { base: 100, max: 200 } } });
      nets.push(hostNet);
      const qaRoom = await hostNet.createRoom({ name: 'QA 방', mapId: 'alley', max: 4 });
      await goto(page, '#/rooms');
      await page.waitFor('document.querySelectorAll("#rm-table tbody tr").length > 0', 20000, { label: '방 표' });
      const rmRow = await page.fn(() => {
        const r = document.querySelector('#rm-table tbody tr');
        return { text: r.textContent, buttons: [...r.querySelectorAll('button')].map((b) => ({ text: b.textContent.trim(), act: b.dataset.act || '' })), sub: document.querySelector('.page-sub').textContent };
      });
      t.check(rmRow.text.includes(`#${qaRoom.id}`) && rmRow.buttons.map((b) => b.text).join() === '관전,운영자', '방 줄마다 관전과 운영자 단추', rmRow);
      t.check(/운영자/.test(rmRow.sub) && !rmRow.sub.includes(String.fromCharCode(0xb7)), '쪽 설명에 운영자 모드 안내(가운데 점 없음)', rmRow.sub);
      // 실제 새 탭(게임 주소)은 열지 않는다: window.open을 가짜 탭으로 바꿔 보낸 주소와 opener를 본다
      await page.eval('window.__opTab = null; window.open = () => { const tab = { closed: false, opener: window, url: "", close() { tab.closed = true; }, postMessage() {}, location: { replace(u) { tab.url = u; } } }; window.__opTab = tab; return tab; }; true');
      await page.click('#rm-table tbody tr button[data-act="op"]');
      await page.waitFor('!!(window.__opTab && window.__opTab.url)', 15000, { label: '운영자 탭 주소' });
      const opTab = await page.eval('({ url: window.__opTab.url, keepsOpener: window.__opTab.opener === window })');
      const opHash = new URL(opTab.url).hash;
      t.check(opHash.startsWith(`#spectate=${encodeURIComponent(qaRoom.topic)}&t=`) && opHash.endsWith('&op=1'), '운영자 탭 주소는 관전 주소 + op=1', opHash.replace(/&t=[^&]+/, '&t=…'));
      t.check(opTab.keepsOpener, '운영자 탭은 opener를 남긴다(콘솔 탭 다리)');
      t.check(fake.audit.some((a) => a.action === 'op.enter' && a.actorEmail === OWNER.email), '운영자 표를 받은 일이 기록된다(op.enter)', fake.audit.slice(-3).map((a) => a.action));
      t.check(await page.eval('[...document.querySelectorAll("#toasts .toast-text")].some((x) => /운영자 탭을 열었어요/.test(x.textContent))'), '운영자 탭을 열었다는 알림');
      await shots(t, page, 'rooms');

      /* ---------- 로그아웃 ---------- */
      t.setSection('로그아웃');
      await page.click('#logout');
      await page.waitFor('window.__admin.state().view === "auth" && !!document.getElementById("login-form")', 10000, { label: '로그아웃' });
      t.check(fake.audit.some((a) => a.action === 'auth.logout' && Date.now() - a.at < 60000), '로그아웃이 기록된다');
      t.check(await page.eval('!sessionStorage.getItem("warhop.admin.session.v1")'), '탭에 토큰이 남지 않는다');
      t.check(fake.log.some((x) => x.path === '/auth/v1/logout'), '서버 세션도 끝낸다');

      /* ---------- 처음 쓰는 관리자: 인증 앱 등록 ---------- */
      t.setSection('인증 앱 등록');
      await login(page, NEWBIE);
      await page.waitFor('!!document.getElementById("enroll-form")', 15000, { label: '등록 화면' });
      t.check(await page.eval('document.getElementById("mfa-secret").textContent.replace(/ /g, "") === "JBSWY3DPEHPK3PXP"'), '직접 넣을 키가 보인다');
      t.check(await page.eval('!!document.querySelector(".qr-box img.qr")'), 'QR 그림이 보인다');
      t.check(!(await page.eval('!!document.querySelector("#auth button.btn-ghost") && [...document.querySelectorAll("#auth button")].some((b) => /건너뛰|나중에/.test(b.textContent))')), '등록을 건너뛸 단추가 없다');
      await shots(t, page, 'enroll');
      await fill(page, '#enroll-code', FAKE_TOTP_CODE);
      await page.click('#enroll-form button[type=submit]');
      await page.waitFor('window.__admin.state().view === "app"', 15000, { label: '등록 뒤 콘솔' });
      t.check(fake.users.get(NEWBIE.email).factors.some((f) => f.status === 'verified'), '인증 앱이 등록된다');

      /* ---------- 자리 비움 ---------- */
      t.setSection('자리 비움');
      await page.eval('window.__admin.setIdle(28.5 * 60 * 1000)');
      await page.waitFor('[...document.querySelectorAll("#toasts .toast-text")].some((x) => /자동으로 로그아웃/.test(x.textContent))', 5000, { label: '경고' });
      await t.shot('idle-warning');
      await page.eval('window.__admin.setIdle(31 * 60 * 1000)');
      await page.waitFor('window.__admin.state().view === "auth"', 10000, { label: '자동 로그아웃' });
      v = await page.fn(look);
      t.check(v.login && /30분/.test(v.msg), '30분 동안 쓰지 않으면 로그아웃하고 까닭을 알린다', v.msg);

      /* ---------- 관리자가 아닌 계정 ---------- */
      t.setSection('관리자 아님');
      await login(page, STRANGER);
      await page.waitFor('!!document.getElementById("mfa-form")', 10000, { label: '2단계 인증' });
      await fill(page, '#mfa-code', FAKE_TOTP_CODE);
      await page.click('#mfa-form button[type=submit]');
      await page.waitFor('window.__admin.state().view === "auth" && !!document.getElementById("login-form") && !document.getElementById("auth-msg").hidden', 15000, { label: '거절' });
      v = await page.fn(look);
      t.check(!v.app && /들어갈 수 없/.test(v.msg), '관리자 표에 없으면 콘솔이 열리지 않는다(문구는 하나)', v.msg);
      t.check(!fake.audit.some((a) => a.actorEmail === STRANGER.email), '관리자가 아니면 기록도 못 남긴다');
      await t.shot('denied');

      t.errorsOk('운영 콘솔 전체', { allow: EXPECTED_HTTP });
    } finally {
      if (feed) feed.dispose();
      for (const n of nets) { try { await n.close(); } catch (_) { /* 이미 닫힘 */ } }
      await t.closePage();
      await site.close();
      await srv.close();
      await relay.close();
    }
  }
};
