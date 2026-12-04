/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: API Worker의 운영 콘솔 공지 서명 주소(POST /admin/notice, server/api/src/admin.js)를 시험한다.
 *          콘솔 주소가 아닌 곳·토큰 없음·aal1·만료·관리자 아님(Supabase가 403)을 거절하고 그때는 서명하지 않는지,
 *          통과하면 Worker가 서명한 줄을 게임 화면의 확인 함수(js/net/notice.js verifyNotice)가 그대로 받아들이는지 본다.
 */
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../server/api/src/worker.js';
import { adminOriginAllowed, noticeRequest, precheckToken, resetAdminKeyCache } from '../server/api/src/admin.js';
import { NOTICE, generateNoticeKeys, importNoticePublicKey, readNoticeLine, verifyNotice } from '../js/net/notice.js';
import * as sign from '../js/net/notice-sign.js';
import * as client from '../js/net/notice.js';

const ADMIN = 'https://admin.test';
const GAME = 'https://game.test';
const SUPA = 'https://db.test';
const PUBLISHABLE = 'sb_publishable_test';
const keys = await generateNoticeKeys();
const other = await generateNoticeKeys();
const ENV = Object.freeze({
  ALLOWED_ORIGINS: `${GAME},${ADMIN}`,
  ADMIN_ORIGINS: ADMIN,
  SUPABASE_URL: SUPA,
  SUPABASE_SECRET_KEY: 'sb_secret_never_used_here',
  SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
  NOTICE_PRIVATE_KEY: keys.privateKey
});

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const NOW = Date.UTC(2026, 11, 3, 3, 0, 0);
const jwt = (claims = {}) => `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64({ sub: 'user-1', role: 'authenticated', aal: 'aal2', exp: Math.floor(NOW / 1000) + 600, ...claims })}.c2ln`;

/** 가짜 Supabase: fps_admin_audit_add만 안다. admin=false면 42501(403)을 돌려준다 */
function fakeSupabase({ admin = true, status = null } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), headers: { ...init.headers }, body: JSON.parse(init.body) });
    if (status) return new Response(JSON.stringify({ message: 'x' }), { status });
    if (!String(url).endsWith('/rest/v1/rpc/fps_admin_audit_add')) return new Response('{}', { status: 404 });
    if (!admin) return new Response(JSON.stringify({ code: '42501', message: 'admin only' }), { status: 403 });
    return new Response(JSON.stringify({ ok: true, id: calls.length, at: new Date(NOW).toISOString() }), { status: 200 });
  };
  return { fetch, calls };
}

async function call(body, { origin = ADMIN, env = ENV, db = fakeSupabase() } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  const res = await route(new Request('https://api.test/admin/notice', { method: 'POST', headers, body: JSON.stringify(body) }), env, { fetch: db.fetch, now: () => NOW, log: () => {} });
  return { status: res.status, body: await res.json(), headers: res.headers, db };
}

beforeEach(() => resetAdminKeyCache());

describe('POST /admin/notice: 거절', () => {
  test('운영 콘솔 주소가 아니면(게임 주소, Origin 없음) 403이고 Supabase를 부르지 않는다', async () => {
    for (const origin of [GAME, null, 'https://admin.test.evil.io']) {
      const r = await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { origin });
      assert.equal(r.status, 403, String(origin));
      assert.equal(r.body.error, 'ORIGIN');
      assert.equal(r.db.calls.length, 0);
    }
  });

  test('비밀 열쇠나 공개 키가 없으면 503 NOT_CONFIGURED', async () => {
    for (const drop of ['NOTICE_PRIVATE_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_URL']) {
      const r = await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { env: { ...ENV, [drop]: '' } });
      assert.equal(r.status, 503, drop);
      assert.equal(r.body.error, 'NOT_CONFIGURED');
    }
  });

  test('토큰이 없거나 모양이 틀리면 401 NO_TOKEN', async () => {
    for (const accessToken of [undefined, '', 'abc', 'a.b', `${b64({})}.${b64({ role: 'anon', sub: 'x', aal: 'aal2', exp: 9e9 })}.x`, PUBLISHABLE]) {
      const r = await call({ accessToken, kind: 'n', text: '안녕', ttl: 30 });
      assert.equal(r.status, 401, String(accessToken));
      assert.equal(r.body.error, 'NO_TOKEN');
      assert.equal(r.db.calls.length, 0);
    }
  });

  test('aal이 없는 토큰은 403 AAL2_REQUIRED, aal1은 DB가 정한다(0011 스위치), 만료한 토큰은 401 EXPIRED', async () => {
    let r = await call({ accessToken: jwt({ aal: undefined }), kind: 'n', text: '안녕', ttl: 30 });
    assert.equal(r.status, 403);
    assert.equal(r.body.error, 'AAL2_REQUIRED');
    assert.equal(r.db.calls.length, 0);
    r = await call({ accessToken: jwt({ aal: 'aal1' }), kind: 'n', text: '안녕', ttl: 30 }, { db: fakeSupabase({ admin: false }) });
    assert.deepEqual([r.status, r.body.error, r.db.calls.length], [403, 'FORBIDDEN', 1], '스위치가 켜져 있으면 DB가 거절한다');
    r = await call({ accessToken: jwt({ aal: 'aal1' }), kind: 'n', text: '안녕', ttl: 30 });
    assert.equal(r.status, 200, '스위치가 꺼져 있으면 DB가 통과시킨다');
    r = await call({ accessToken: jwt({ exp: Math.floor(NOW / 1000) - 1 }), kind: 'n', text: '안녕', ttl: 30 });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'EXPIRED');
  });

  test('관리자 표에 없는 계정(Supabase가 403)이면 403 FORBIDDEN이고 줄이 없다', async () => {
    const r = await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { db: fakeSupabase({ admin: false }) });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { ok: false, error: 'FORBIDDEN' });
  });

  test('Supabase가 토큰을 거절하면(401) EXPIRED, 닿지 않거나 5xx면 DB_UNAVAILABLE', async () => {
    assert.equal((await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { db: fakeSupabase({ status: 401 }) })).body.error, 'EXPIRED');
    const r = await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { db: fakeSupabase({ status: 500 }) });
    assert.equal(r.status, 502);
    assert.equal(r.body.error, 'DB_UNAVAILABLE');
    const down = { fetch: async () => { throw new Error('down'); }, calls: [] };
    assert.equal((await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { db: down })).body.error, 'DB_UNAVAILABLE');
  });

  test('본문이 틀리면 400 BAD_REQUEST(빈 공지, 시간 범위 밖, 모르는 종류, 내리기에 이름 없음)', async () => {
    for (const body of [{ kind: 'n', text: '   ', ttl: 30 }, { kind: 'n', text: '안녕', ttl: 4 }, { kind: 'n', text: '안녕', ttl: 3601 }, { kind: 'z', text: '안녕', ttl: 30 },
      { kind: 'x' }, { kind: 'x', id: 'BAD!' }, { kind: 'n', text: 'x'.repeat(801), ttl: 30 }]) {
      const r = await call({ accessToken: jwt(), ...body });
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.body.error, 'BAD_REQUEST');
    }
  });

  test('비밀 열쇠 글자가 틀리면 503(기록은 남지만 서명하지 않는다)', async () => {
    const r = await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 }, { env: { ...ENV, NOTICE_PRIVATE_KEY: 'not-a-key' } });
    assert.equal(r.status, 503);
    assert.equal(r.body.line, undefined);
  });
});

describe('POST /admin/notice: 서명', () => {
  test('관리자면 서명한 줄을 돌려주고, 게임 화면의 확인 함수가 그대로 받아들인다', async () => {
    const r = await call({ accessToken: jwt(), kind: 'n', text: '  오늘 밤 9시   팀전!  ', ttl: 60 });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    const line = r.body.line;
    assert.equal(line.nv, NOTICE.VERSION);
    assert.equal(line.at, NOW, 'at은 Worker 시계');
    assert.equal(line.ttl, 60);
    assert.equal(line.t0, '오늘 밤 9시 팀전!');
    const pub = await importNoticePublicKey(keys.publicKey);
    const v = await verifyNotice(pub, line, NOW + 1000);
    assert.equal(v.ok, true, JSON.stringify(v));
    assert.equal(v.notice.text, '오늘 밤 9시 팀전!');
    // 다른 공개 열쇠로는 통과하지 않는다
    assert.equal((await verifyNotice(await importNoticePublicKey(other.publicKey), line, NOW)).reason, 'signature');
    // presence를 거쳐도(JSON으로 오가도) 같다
    assert.equal((await verifyNotice(pub, JSON.parse(JSON.stringify(line)), NOW)).ok, true);
  });

  test('긴 공지(200자)도 토막으로 나눠 서명하고 확인된다', async () => {
    const text = '가'.repeat(150) + 'b'.repeat(50);
    const r = await call({ accessToken: jwt(), kind: 'n', text, ttl: 30 });
    assert.ok(r.body.line.t1);
    const v = await verifyNotice(await importNoticePublicKey(keys.publicKey), r.body.line, NOW);
    assert.equal(v.ok, true);
    assert.equal(v.notice.text, text);
  });

  test('Supabase에는 관리자 토큰과 공개 키로만, 공지 내용을 기록하는 함수 하나를 부른다(비밀 키를 쓰지 않는다)', async () => {
    const token = jwt();
    const r = await call({ accessToken: token, kind: 'n', text: '기록 시험', ttl: 30 });
    assert.equal(r.db.calls.length, 1);
    const c = r.db.calls[0];
    assert.equal(c.url, `${SUPA}/rest/v1/rpc/fps_admin_audit_add`);
    assert.equal(c.headers.apikey, PUBLISHABLE);
    assert.equal(c.headers.authorization, `Bearer ${token}`);
    assert.ok(!JSON.stringify(c.headers).includes('sb_secret'));
    assert.deepEqual(c.body, { p_action: 'notice.send', p_target: `notice:${r.body.line.id}`, p_detail: { text: '기록 시험', ttl: 30 } });
  });

  test('내리기(kind x)는 그 이름으로 본문 없이 서명하고, 받는 쪽이 내리기 줄로 읽는다', async () => {
    const r = await call({ accessToken: jwt(), kind: 'x', id: 'abc123defg' });
    assert.equal(r.status, 200);
    const n = readNoticeLine(r.body.line);
    assert.deepEqual([n.kind, n.id, n.text, n.ttl], ['x', 'abc123defg', '', NOTICE.RETRACT_TTL]);
    assert.equal((await verifyNotice(await importNoticePublicKey(keys.publicKey), r.body.line, NOW)).ok, true);
    assert.equal(r.db.calls[0].body.p_action, 'notice.retract');
  });

  test('콘솔 주소에는 CORS 헤더가 붙고, 미리 묻기(OPTIONS)도 통과한다', async () => {
    const r = await call({ accessToken: jwt(), kind: 'n', text: '안녕', ttl: 30 });
    assert.equal(r.headers.get('access-control-allow-origin'), ADMIN);
    const pre = await route(new Request('https://api.test/admin/notice', { method: 'OPTIONS', headers: { origin: ADMIN } }), ENV, { fetch: async () => { throw new Error('no'); } });
    assert.equal(pre.status, 204);
  });

  test('게임과 Worker는 같은 서명 파일을 쓴다(js/net/notice.js가 notice-sign.js를 그대로 내보낸다)', () => {
    for (const name of ['signNotice', 'verifyNotice', 'readNoticeLine', 'noticeBytes', 'cleanNoticeText', 'importNoticePrivateKey']) {
      assert.equal(client[name], sign[name], name);
    }
  });
});

describe('도우미', () => {
  test('adminOriginAllowed: 목록이 비었거나 Origin이 없으면 거절', () => {
    assert.equal(adminOriginAllowed(ADMIN, ADMIN), true);
    assert.equal(adminOriginAllowed(null, ADMIN), false);
    assert.equal(adminOriginAllowed(ADMIN, ''), false);
    assert.equal(adminOriginAllowed('http://localhost:5173', 'http://localhost:*'), true);
  });

  test('precheckToken과 noticeRequest', () => {
    assert.equal(precheckToken(jwt(), NOW).ok, true);
    assert.equal(precheckToken(jwt({ aal: undefined }), NOW).error, 'AAL2_REQUIRED');
    assert.equal(precheckToken('x'.repeat(9000), NOW).error, 'NO_TOKEN');
    assert.deepEqual(Object.keys(noticeRequest({ kind: 'n', text: ' a ', ttl: 30 })).sort(), ['id', 'kind', 'text', 'ttl']);
    assert.equal(noticeRequest({ kind: 'n', text: ' a ', ttl: 30 }).text, 'a');
    assert.equal(noticeRequest({ kind: 'n', text: 'a', ttl: '30' }).ttl, 30);
    assert.equal(noticeRequest(null), null);
  });
});
