/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔(admin/)을 시험한다. 화면 계산 함수(admin/src/model.js), 로그인·2단계 인증·RPC·공지 서명 클라이언트(admin/src/api.js)를
 *          가짜 Supabase와 진짜 API Worker 코드(tools/qa/fake-admin.mjs)로, 빌드 결과(tools/build-admin.mjs: 헤더·CSP·설정)와
 *          게임 빌드(dist·CrazyGames)에 콘솔이 들어가지 않는지, 옛 공개 운영 화면(dev/notice.html·dev/inbox.html)이 없어졌는지 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../admin/src/model.js';
import { API, consoleConfig, createConsoleApi, decodeJwtPayload, loginEmail, nextStep, restFailure, workerFailure } from '../admin/src/api.js';
import { ADMIN_OUT, adminConfig, buildAdmin, connectSources, metaCsp } from '../tools/build-admin.mjs';
import { PORTAL_SHIPPED, SHIPPED } from '../tools/build-site.mjs';
import { FAKE_TOTP_CODE, createFakeAdmin, seedAdminData } from '../tools/qa/fake-admin.mjs';
import { route } from '../server/api/src/worker.js';
import { resetAdminKeyCache } from '../server/api/src/admin.js';
import { cleanNoticeText, generateNoticeKeys, readNoticeLine, verifyNotice, importNoticePublicKey } from '../js/net/notice.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NOW = Date.UTC(2026, 11, 3, 3, 0, 0);   // 2026-12-03 12:00 KST

describe('화면 계산(model.js)', () => {
  test('숫자·돈·부호는 한국식, 숫자가 아니면 –', () => {
    assert.equal(M.formatNumber(1234567), '1,234,567');
    assert.equal(M.formatWon(11000), '11,000원');
    assert.equal(M.formatSigned(120), '+120');
    assert.match(M.formatSigned(-50), /^[−-]50$/);
    assert.equal(M.formatNumber('abc'), '–');
  });

  test('시각은 한국 시간, 지난 시간은 쉬운 말로', () => {
    assert.equal(M.formatKst(NOW), '2026-12-03 12:00');
    assert.equal(M.relativeTime(NOW - 30_000, NOW), '방금');
    assert.equal(M.relativeTime(NOW - 5 * 60_000, NOW), '5분 전');
    assert.equal(M.relativeTime(NOW - 3 * 3_600_000, NOW), '3시간 전');
    assert.equal(M.relativeTime(NOW - 2 * 86_400_000, NOW), '2일 전');
    assert.equal(M.relativeTime(NaN, NOW), '–');
    assert.equal(M.leftText(125_000), '2분 05초');
    assert.equal(M.leftText(45_000), '45초');
    assert.equal(M.toMs('2026-12-03T03:00:00.000000+00:00'), NOW);
  });

  test('자리 비움: 28분까지는 그대로, 마지막 2분은 경고, 30분이면 로그아웃', () => {
    const last = NOW - 27 * 60_000;
    assert.equal(M.idleState(last, NOW).state, 'active');
    assert.equal(M.idleState(NOW - 29 * 60_000, NOW).state, 'warn');
    assert.equal(M.idleState(NOW - 30 * 60_000, NOW).state, 'expired');
    assert.equal(M.idleState(undefined, NOW).state, 'expired', '기록이 없으면 로그아웃 쪽으로');
    assert.equal(M.IDLE.TIMEOUT_MS, 30 * 60 * 1000);
  });

  test('가입 그래프: 14개 막대, 눈금은 0부터 최대값을 덮는다, 0명뿐이어도 그린다', () => {
    const days = Array.from({ length: 14 }, (_, i) => ({ day: `2026-11-${String(20 + i).padStart(2, '0')}`, n: i === 3 ? 17 : i % 2 }));
    const c = M.signupChart(days);
    assert.equal(c.bars.length, 14);
    assert.equal(c.max, 17);
    assert.equal(c.total, 17 + 6);
    assert.equal(c.ticks[0].v, 0);
    assert.ok(c.ticks.at(-1).v >= 17);
    for (const b of c.bars) assert.ok(b.y + b.h <= c.plot.y + c.plot.h + 0.2 && b.x >= c.plot.x, '막대가 그림 안에 있다');
    const zero = M.signupChart(days.map((d) => ({ ...d, n: 0 })));
    assert.ok(zero.bars.every((b) => b.h === 0) && zero.ticks.length >= 2);
    assert.deepEqual(M.niceTicks(19), [0, 5, 10, 15, 20]);
    assert.equal(M.signupChart([{ day: 'bad', n: 3 }, null]).bars.length, 0, '모양이 틀린 줄은 버린다');
  });

  test('KPI 카드: 답할 건의가 있으면 강조, 숫자는 정수로', () => {
    const cards = M.kpiCards({ players: { total: 60, new24h: 3, new7d: 24 }, feedback: { open: 4, hold: 1, total: 9 }, orders: { done7d: 2, amount7d: 12100, open: 0 }, coins: { purchased7d: 650, spent7d: 50 }, lastNotice: null }, NOW);
    assert.deepEqual(cards.map((c) => c.id), ['players', 'new24h', 'feedback', 'orders', 'coins', 'notice']);
    assert.equal(cards.find((c) => c.id === 'feedback').tone, 'attention');
    assert.equal(cards.find((c) => c.id === 'players').value, '60');
    assert.equal(cards.find((c) => c.id === 'notice').value, '없음');
    assert.equal(M.kpiCards({ feedback: { open: 0 } }, NOW).find((c) => c.id === 'feedback').tone, '');
  });

  test('공지 미리 보기는 게임과 같은 정리(한 줄·공백 줄임·제어 문자 없음)를 하고 200자를 넘으면 막는다', () => {
    for (const raw of ['  오늘 밤 9시에   팀전!\n많이 와 주세요 ', 'a\tb\r\nc', 'x'.repeat(10)]) assert.equal(M.noticePreview(raw).text, cleanNoticeText(raw), raw);
    assert.equal(M.noticePreview('가'.repeat(200)).over, false);
    assert.equal(M.noticePreview('가'.repeat(201)).over, true);
    assert.equal(M.noticePreview('   ').empty, true);
    assert.equal(M.NOTICE_MAX, 200);
  });

  test('답 칸: 500자 한도, 바뀐 것만 저장, 비우면 지우기', () => {
    assert.deepEqual(M.replyState('  고마워요 ', '고마워요'), { length: 4, over: false, empty: false, changed: false });
    assert.equal(M.replyState('가'.repeat(501), null).over, true);
    assert.equal(M.replyState('', '옛 답').changed, true);
  });

  test('건의 상태 탭: 전체 + 네 상태, 숫자는 서버 값', () => {
    const tabs = M.statusTabs({ new: 3, read: 2, done: 1, hold: 0 });
    assert.deepEqual(tabs.map((t) => [t.status, t.label, t.count]), [['', '전체', 6], ['new', '접수', 3], ['read', '확인함', 2], ['done', '반영', 1], ['hold', '보류', 0]]);
  });

  test('관리 기록 한 줄은 한국어 이름으로, 대상은 읽기 쉬운 말로', () => {
    const r = M.auditRow({ id: 3, at: '2026-12-03T03:00:00Z', actorEmail: 'a@b.c', action: 'feedback.status', target: 'feedback:12', detail: { from: 'new', to: 'done' } });
    assert.deepEqual(r, { id: 3, at: NOW, actor: 'a@b.c', action: '건의 상태 바꿈', target: '건의 #12', detail: '접수 → 반영' });
    assert.equal(M.auditRow({ action: 'notice.send', detail: { text: '점검', ttl: 600 } }).detail, '점검 (10분)');
    assert.equal(M.auditRow(null), null);
  });

  test('주소(해시): 모르는 쪽은 개요, 이상한 칸은 버린다', () => {
    assert.deepEqual(M.parseRoute('#/inbox?id=12'), { page: 'inbox', params: { id: '12' } });
    assert.deepEqual(M.parseRoute('#/nope'), { page: 'overview', params: {} });
    assert.deepEqual(M.parseRoute('#/players?id=1&__proto__=x&Bad=1'), { page: 'players', params: { id: '1' } });
    assert.deepEqual(M.NAV.map((n) => n.id), ['overview', 'inbox', 'notices', 'players', 'ranking', 'rooms', 'audit']);
  });

  test('회원 전적은 숫자 칸만, 아는 칸 먼저', () => {
    assert.deepEqual(M.statRows({ kills: 5, matches: 2, weird: 'x', extra: 1 }), [['경기', '2'], ['킬', '5'], ['extra', '1']]);
    assert.equal(M.providersText(['google', 'kakao']), '구글, 카카오');
    assert.equal(M.providersText([]), '기기 토큰만');
  });
});

/* ---------------- 클라이언트(api.js) ---------------- */

const ADMIN_ORIGIN = 'https://admin.test';
const SUPA = 'https://db.test';
const APIURL = 'https://api.test';
const KEY = 'sb_publishable_test';
const OWNER = { email: 'owner@example.com', password: 'owner-pass-1' };
const NEWBIE = { email: 'new@example.com', password: 'new-pass-1' };
const STRANGER = { email: 'stranger@example.com', password: 'stranger-pass-1' };

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

/** 가짜 Supabase + 진짜 Worker(route). 브라우저처럼 Origin 머리글을 붙인다 */
async function setup({ origin = ADMIN_ORIGIN } = {}) {
  const fake = createFakeAdmin({ key: KEY, now: () => NOW });
  seedAdminData(fake, { now: NOW });
  fake.addUser({ ...OWNER, admin: true, totp: true });
  fake.addUser({ ...NEWBIE, admin: true });
  fake.addUser({ ...STRANGER, admin: false, totp: true });
  const keys = await generateNoticeKeys();
  resetAdminKeyCache();
  const env = { ALLOWED_ORIGINS: ADMIN_ORIGIN, ADMIN_ORIGINS: ADMIN_ORIGIN, SUPABASE_URL: SUPA, SUPABASE_PUBLISHABLE_KEY: KEY, NOTICE_PRIVATE_KEY: keys.privateKey };
  const workerCalls = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith(SUPA)) return fake.fetch(u.slice(SUPA.length), init);
    if (u.startsWith(APIURL)) {
      workerCalls.push({ url: u, body: JSON.parse(init.body) });
      const headers = { ...(init.headers || {}) };
      if (origin) headers.origin = origin;
      return route(new Request(u, { method: init.method, headers, body: init.body }), env, { fetch: (x, i) => fake.fetch(String(x).slice(SUPA.length), i), now: () => NOW, log: () => {} });
    }
    throw new TypeError('fetch failed');
  };
  const storage = memoryStorage();
  const config = { supabase: { url: SUPA, anonKey: KEY }, transport: 'relay', relay: { url: 'https://relay.test' }, notice: { key: keys.publicKey }, api: { url: APIURL } };
  const api = createConsoleApi({ fetch, config, storage, now: () => NOW });
  return { fake, api, storage, keys, workerCalls, fetch, config };
}

const restCalls = (fake) => fake.log.filter((x) => x.path.startsWith('/rest/'));

describe('로그인·2단계 인증(api.js)', () => {
  test('설정: Publishable key·주소만 쓰고, 중계 주소는 relay 방식일 때만', () => {
    const c = consoleConfig({ supabase: { url: 'https://x.supabase.co/', anonKey: ' k ' }, transport: 'supabase', relay: { url: 'https://r' }, api: { url: 'https://a/' } });
    assert.deepEqual(c, { url: 'https://x.supabase.co', key: 'k', apiUrl: 'https://a', relayUrl: '', noticeKey: '', gameUrl: '', enabled: true });
    assert.equal(consoleConfig({ site: { url: 'https://game.example.io/' } }).gameUrl, 'https://game.example.io/');
    assert.equal(consoleConfig({ site: { url: 'javascript:alert(1)' } }).gameUrl, '', 'http(s)만');
    assert.equal(consoleConfig({}).enabled, false);
  });

  test('틀린 비밀번호와 없는 계정은 같은 문구(계정이 있는지 알려 주지 않는다)', async () => {
    const { api } = await setup();
    const a = await api.signIn(OWNER.email, 'nope');
    const b = await api.signIn('nobody@example.com', 'nope');
    assert.equal(a.ok, false);
    assert.equal(a.message, b.message);
    assert.equal(a.message, M.MESSAGES.credentials);
    assert.equal((await api.signIn('', '')).reason, 'fields');
  });

  test('비밀번호만으로는 aal1: 데이터(RPC)를 부르지 않고 막는다', async () => {
    const { api, fake } = await setup();
    const r = await api.signIn(OWNER.email, OWNER.password);
    assert.deepEqual(r, { ok: true, step: 'verify' });
    assert.equal(api.state().aal, 'aal1');
    const before = restCalls(fake).length;
    const rpc = await api.rpc('fps_admin_overview');
    assert.equal(rpc.ok, false);
    assert.equal(restCalls(fake).length, before, 'aal1이면 서버에 보내지도 않는다');
    const sign = await api.signNotice({ kind: 'n', text: '안녕', ttl: 30, id: 'k123456789' });
    assert.equal(sign.ok, false);
  });

  test('인증 코드: 형식·틀린 코드는 거절, 맞으면 aal2가 되고 RPC가 열린다', async () => {
    const { api } = await setup();
    await api.signIn(OWNER.email, OWNER.password);
    assert.equal((await api.verifyTotp('12')).reason, 'mfaFormat');
    assert.equal((await api.verifyTotp('000000')).reason, 'mfaCode');
    assert.equal(api.state().aal, 'aal1');
    const ok = await api.verifyTotp(FAKE_TOTP_CODE);
    assert.equal(ok.ok, true);
    assert.equal(api.state().aal, 'aal2');
    assert.equal(api.state().step, 'ready');
    const who = await api.rpc('fps_admin_whoami');
    assert.equal(who.ok, true);
    assert.equal(who.data.email, OWNER.email);
  });

  test('인증 앱이 없는 관리자는 등록부터: 끝내지 못한 옛 등록은 지우고 새로 만든다', async () => {
    const { api, fake } = await setup();
    assert.deepEqual(await api.signIn(NEWBIE.email, NEWBIE.password), { ok: true, step: 'enroll' });
    const first = await api.mfaEnroll();
    assert.equal(first.ok, true);
    assert.match(first.qrSvg, /^<svg/);
    const second = await api.mfaEnroll();
    assert.equal(fake.users.get(NEWBIE.email).factors.length, 1, '옛 미완료 등록은 지운다');
    assert.equal((await api.mfaConfirm(second.factorId, '000000')).reason, 'mfaCode');
    assert.equal((await api.mfaConfirm(second.factorId, FAKE_TOTP_CODE)).ok, true);
    assert.equal(api.state().aal, 'aal2');
  });

  test('아이디 로그인: @가 없으면 ID_DOMAIN을 붙인다, 이메일은 소문자로 그대로', async () => {
    assert.equal(loginEmail(' 1000Pro '), `1000pro@${API.ID_DOMAIN}`);
    assert.equal(loginEmail('A@B.com'), 'a@b.com');
    assert.equal(loginEmail(''), '');
    assert.equal(loginEmail('공백 있는 값'), '공백 있는 값', '아이디 모양이 아니면 그대로(서버가 거절)');
    const { api, fake } = await setup();
    fake.addUser({ email: `1000pro@${API.ID_DOMAIN}`, password: 'id-login-test-pw', admin: true });
    fake.setMfaRequired(false);
    assert.deepEqual(await api.signIn('1000Pro', 'id-login-test-pw'), { ok: true, step: 'ready' });
  });

  test('2단계 인증 스위치(0011)를 끄면 비밀번호만으로 ready, RPC가 열린다. 관리자 표에 없으면 그래도 막힌다', async () => {
    const { api, fake } = await setup();
    fake.setMfaRequired(false);
    assert.deepEqual(await api.signIn(OWNER.email, OWNER.password), { ok: true, step: 'ready' });
    assert.equal(api.state().aal, 'aal1');
    assert.equal(api.state().mfaOff, true);
    const who = await api.rpc('fps_admin_whoami');
    assert.equal(who.ok, true);
    assert.equal(who.data.email, OWNER.email);
    await api.signOut();
    assert.equal(api.state().mfaOff, false);
    await api.signIn(STRANGER.email, STRANGER.password);
    assert.equal((await api.rpc('fps_admin_whoami')).reason, 'denied');
  });

  test('스위치를 다시 켜면 되살린 aal1 세션도 인증 앱 단계로 돌아간다', async () => {
    const s = await setup();
    s.fake.setMfaRequired(false);
    await s.api.signIn(OWNER.email, OWNER.password);
    s.fake.setMfaRequired(true);
    const again = createConsoleApi({ fetch: s.fetch, config: s.config, storage: s.storage, now: () => NOW });
    assert.deepEqual(await again.restore(), { ok: true, restored: true, step: 'verify' });
    assert.equal((await again.rpc('fps_admin_overview')).reason, 'denied');
  });

  test('관리자 표에 없는 계정은 aal2여도 RPC가 막힌다(denied)', async () => {
    const { api } = await setup();
    await api.signIn(STRANGER.email, STRANGER.password);
    await api.verifyTotp(FAKE_TOTP_CODE);
    const r = await api.rpc('fps_admin_whoami');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'denied');
  });

  test('RPC 이름은 fps_admin_ 함수만 부른다', async () => {
    const { api, fake } = await setup();
    await api.signIn(OWNER.email, OWNER.password);
    await api.verifyTotp(FAKE_TOTP_CODE);
    const before = restCalls(fake).length;
    for (const fn of ['fps_shop_buy', 'fps_admin_x;drop', '../auth', 'FPS_ADMIN_OVERVIEW']) assert.equal((await api.rpc(fn)).ok, false, fn);
    assert.equal(restCalls(fake).length, before);
  });

  test('세션은 탭 저장소에만, 로그아웃하면 지운다. 토큰은 state()로 내보내지 않는다', async () => {
    const { api, storage, fake } = await setup();
    await api.signIn(OWNER.email, OWNER.password);
    await api.verifyTotp(FAKE_TOTP_CODE);
    assert.ok(storage.getItem(API.STORAGE_KEY));
    assert.ok(!/eyJ|accessToken|refreshToken/.test(JSON.stringify(api.state())), JSON.stringify(api.state()));
    await api.signOut();
    assert.equal(storage.getItem(API.STORAGE_KEY), null);
    assert.equal(api.state().signedIn, false);
    assert.ok(fake.log.some((x) => x.path === '/auth/v1/logout'));
  });

  test('되살리기: 저장된 aal2 세션은 바로 ready, 망가진 값은 버린다', async () => {
    const s = await setup();
    await s.api.signIn(OWNER.email, OWNER.password);
    await s.api.verifyTotp(FAKE_TOTP_CODE);
    const again = createConsoleApi({ fetch: s.fetch, config: s.config, storage: s.storage, now: () => NOW });
    assert.deepEqual(await again.restore(), { ok: true, restored: true, step: 'ready' });
    s.storage.setItem(API.STORAGE_KEY, '{"v":1,"accessToken":5}');
    const broken = createConsoleApi({ fetch: s.fetch, config: s.config, storage: s.storage, now: () => NOW });
    assert.deepEqual(await broken.restore(), { ok: true, restored: false });
    assert.equal(s.storage.getItem(API.STORAGE_KEY), null);
  });

  test('공지 서명: Worker가 관리 기록을 먼저 남기고 서명한 줄은 게임의 확인 함수가 받아들인다', async () => {
    const { api, fake, keys, workerCalls } = await setup();
    await api.signIn(OWNER.email, OWNER.password);
    await api.verifyTotp(FAKE_TOTP_CODE);
    const r = await api.signNotice({ kind: 'n', text: '오늘 밤 9시 팀전', ttl: 60, id: 'kabcdef1234' });
    assert.equal(r.ok, true, JSON.stringify(r));
    const n = readNoticeLine(r.line);
    assert.equal(n.text, '오늘 밤 9시 팀전');
    assert.ok(await verifyNotice(await importNoticePublicKey(keys.publicKey), n));
    assert.equal(workerCalls.length, 1);
    assert.ok(!('password' in workerCalls[0].body) && typeof workerCalls[0].body.accessToken === 'string', 'Worker에는 토큰만 보낸다');
    const row = fake.audit.at(-1);
    assert.equal(row.action, 'notice.send');
    assert.equal(row.actorEmail, OWNER.email);
  });

  test('공지 서명: 콘솔 주소가 아니면(Origin) Worker가 거절한다', async () => {
    const { api } = await setup({ origin: 'https://evil.test' });
    await api.signIn(OWNER.email, OWNER.password);
    await api.verifyTotp(FAKE_TOTP_CODE);
    const r = await api.signNotice({ kind: 'n', text: '안녕', ttl: 30, id: 'kabcdef1234' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'denied');
  });

  test('오류 분류', () => {
    assert.equal(restFailure({ status: 401, json: {} }), 'expired');
    assert.equal(restFailure({ status: 403, json: { code: '42501' } }), 'denied');
    assert.equal(restFailure({ status: 404, json: { code: 'PGRST202' } }), 'missing');
    assert.equal(workerFailure(503, 'NOT_CONFIGURED'), 'noticeOff');
    assert.equal(workerFailure(403, 'AAL2_REQUIRED'), 'denied');
    assert.equal(nextStep(null), 'none');
    assert.equal(decodeJwtPayload('not.a.jwt'), null);
  });
});

/* ---------------- 빌드·배포 경계 ---------------- */

// CI의 check 작업은 npm ci를 하지 않으므로 esbuild가 없으면 실제 빌드 시험은 건너뛴다(tests/bundle-deploy.test.mjs와 같은 방식)
const HAS_ESBUILD = existsSync(join(fileURLToPath(new URL('..', import.meta.url)), 'node_modules', 'esbuild'));

describe('빌드(tools/build-admin.mjs)', () => {
  test('dist-admin: 엄격한 헤더, 검색 막기, HTML은 저장하지 않음, 설정은 공개 값만', { skip: !HAS_ESBUILD && 'esbuild가 설치되지 않음(npm ci)' }, async (t) => {
    const out = mkdtempSync(join(tmpdir(), 'fps-admin-'));
    t.after(() => rmSync(out, { recursive: true, force: true }));
    const config = { supabase: { url: 'https://x.supabase.co', anonKey: 'sb_publishable_x' }, transport: 'relay', relay: { url: 'https://relay.example.io' }, notice: { key: 'Bkey' }, api: { url: 'https://api.example.io' }, gameServer: { url: 'wss://game' }, secret: 'sb_secret_nope' };
    const r = await buildAdmin({ outDir: out, config });
    const headers = readFileSync(join(out, '_headers'), 'utf8');
    const csp = headers.match(/Content-Security-Policy: ([^\r\n]+)/)[1];
    const dir = (name) => csp.split(';').map((x) => x.trim()).find((x) => x.startsWith(`${name} `) || x === name);
    assert.equal(dir('connect-src'), "connect-src 'self' https://x.supabase.co https://api.example.io https://relay.example.io wss://relay.example.io");
    assert.equal(dir('script-src'), "script-src 'self'");
    assert.equal(dir('style-src'), "style-src 'self'");
    assert.equal(dir('frame-ancestors'), "frame-ancestors 'none'");
    assert.equal(dir('default-src'), "default-src 'none'");
    assert.equal(dir('require-trusted-types-for'), "require-trusted-types-for 'script'");
    assert.ok(!/unsafe-(inline|eval)/.test(csp));
    assert.match(headers, /X-Frame-Options: DENY/);
    assert.match(headers, /X-Robots-Tag: noindex, nofollow/);
    assert.match(headers, /Referrer-Policy: no-referrer/);
    // 콘솔이 연 운영자 게임 탭과의 연결(opener, postMessage)을 남긴다(콘솔 탭 다리, docs/ADMIN_INGAME_PLAN.md 7.4)
    assert.match(headers, /Cross-Origin-Opener-Policy: same-origin-allow-popups\r?\n/);
    assert.match(headers, /\n\/index\.html\r?\n\s+Cache-Control: no-store/);
    assert.match(headers, /\n\/\r?\n\s+Cache-Control: no-store/);
    assert.match(headers, /\n\/config\.js\r?\n\s+Cache-Control: no-store/);

    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const meta = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    assert.equal(meta, metaCsp(csp));
    assert.ok(!meta.includes('frame-ancestors'), 'meta에는 frame-ancestors를 넣지 않는다(무시됨)');
    assert.ok(!html.includes('../js/') && !html.includes('src/main.js') && !html.includes('admin:'), '빌드한 HTML은 저장소 경로를 가리키지 않는다');
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1].trim());
    assert.deepEqual(scripts, ['src="config.js"', `type="module" src="${r.script}"`], '인라인 스크립트 없음');
    assert.ok(!/\son[a-z]+="/i.test(html));
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    for (const f of [r.script, r.style, 'img/brand-mark.png', 'fonts/pretendard/OFL.txt']) assert.ok(existsSync(join(out, f)), f);

    const cfgText = readFileSync(join(out, 'config.js'), 'utf8');
    assert.ok(!cfgText.includes('sb_secret') && !cfgText.includes('gameServer'), '고른 값만 넣는다');
    assert.deepEqual(adminConfig(config), { supabase: config.supabase, transport: 'relay', relay: { url: 'https://relay.example.io' }, notice: { key: 'Bkey' }, api: { url: 'https://api.example.io' }, site: { url: 'https://warhop.minkyulabs.com/' } });
    assert.ok(!r.files.some((f) => f.startsWith('src/') || f.endsWith('.mjs')), '원본 소스는 올리지 않는다');
    const js = readFileSync(join(out, r.script), 'utf8');
    assert.ok(!/https?:\/\/(cdn|unpkg|esm\.sh|cdnjs)/.test(js), 'CDN 없음');
  });

  test('connect-src: http는 로컬 주소만, 중계 서버는 relay 방식일 때만', () => {
    assert.deepEqual(connectSources({ supabase: { url: 'http://evil.example' }, api: { url: 'http://127.0.0.1:8787' }, transport: 'supabase', relay: { url: 'https://r.example' } }), ['http://127.0.0.1:8787']);
  });

  test('게임 빌드(dist·CrazyGames)에는 운영 콘솔이 들어가지 않는다', () => {
    for (const list of [SHIPPED, PORTAL_SHIPPED]) {
      assert.ok(!list.includes('admin') && !list.includes(ADMIN_OUT) && !list.includes('dev'), list.join(','));
    }
    assert.ok(!existsSync(join(ROOT, 'js/admin')), '게임과 같이 나가는 js/ 아래에 운영 화면 코드가 없다');
    const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
    for (const f of walk(join(ROOT, 'js'))) {
      if (!f.endsWith('.js')) continue;
      assert.ok(!/\badmin\/src\//.test(readFileSync(f, 'utf8')), `게임 코드가 운영 콘솔을 부르지 않는다: ${f}`);
    }
    const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
    assert.match(ignore, /^dist-admin\/$/m);
  });

  test('옛 공개 운영 화면은 없어졌다(dev/notice.html·dev/inbox.html)', () => {
    for (const f of ['dev/notice.html', 'dev/inbox.html', 'js/admin/notice-panel.js', 'js/admin/inbox.js']) assert.ok(!existsSync(join(ROOT, f)), f);
    assert.ok(existsSync(join(ROOT, 'tools/make-notice-key.mjs')), '열쇠 만들기 도구는 남긴다');
  });

  test('운영 콘솔 코드는 HTML 문자열을 넣지 않는다(Trusted Types)·eval 없음', () => {
    const dir = join(ROOT, 'admin/src');
    const files = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.js'));
    assert.ok(files.length >= 10);
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8');
      assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(/.test(src), String(f));
      assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), `코드에 외부 주소가 없다: ${f}`);
    }
    const css = readFileSync(join(ROOT, 'admin/css/admin.css'), 'utf8');
    assert.ok(!/@import|url\(\s*['"]?https?:/.test(css), 'CSS가 외부를 부르지 않는다');
  });
});

describe('순위(랭킹, 0010) 쪽', () => {
  test('줄 상태 표시: 보이는 줄은 보임, 안 보이는 줄은 까닭을 모두', () => {
    assert.deepEqual(M.rankRowTags({ shown: true, linked: true, matches: 5, score: 9, mark: 'trusted' }, 3), [['순위표에 보임', 'ok'], ['확인함', 'accent']]);
    assert.deepEqual(M.rankRowTags({ shown: false, held: true, linked: false, matches: 1, score: 0, mark: 'excluded' }, 3),
      [['순위에서 뺌', 'danger'], ['빠른 킬 보류', 'warn'], ['로그인 안 함', 'neutral'], ['판 수 부족 1/3', 'neutral'], ['점수 0', 'neutral']]);
    assert.deepEqual(M.rankRowTags(null), []);
  });

  test('빠른 킬 글자와 종목, 기간 이름', () => {
    assert.equal(M.rankFlagText({ resultId: 'r:1', kills: 20, seconds: 100, at: 1 }), '20킬 / 1분 40초');
    assert.equal(M.rankFlagText({ kills: 16, seconds: 45 }), '16킬 / 45초');
    assert.equal(M.rankFlagText(null), '');
    assert.deepEqual(M.RANK_BOARDS.map((b) => M.RANK_BOARD_LABEL[b]), ['개인전 킬', '팀전 승리', '좀비 최고 스테이지']);
    assert.match(M.RANK_MISSING, /0010/);
    const sql = readFileSync(new URL('../supabase/migrations/0010_ranking.sql', import.meta.url), 'utf8');
    assert.match(sql, /p_state not in \('excluded', 'trusted', 'none'\)/, '콘솔 단추 셋이 서버 상태와 같다');
    assert.ok(sql.includes(`char_length(v_reason) > ${M.RANK_REASON_MAX})`), '까닭 길이 한도가 서버와 같다');
  });
});
