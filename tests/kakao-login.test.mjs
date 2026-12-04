/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 카카오 로그인 준비(docs/KAKAO_LOGIN_STRATEGY.md)를 실제 키 없이 시험한다.
 *          Worker: 가짜 카카오(토큰 주소, JWKS)와 가짜 DB로 카카오 교환을 본다. 클라이언트 시크릿과 REST API 키가 둘 다 있어야 켜고,
 *          토큰 요청에 시크릿과 PKCE verifier를 보내며, ID 토큰의 iss(kauth.kakao.com), aud(REST API 키), nonce를 확인한다.
 *          게임: 가짜 API로 카카오로 시작하기(닉네임을 정하면 바로 잇기), 손님 기록 이어받기, 다른 닉네임에 이어진 카카오(먼저 묻기)를 본다.
 */
import { before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { route, resetPingCache } from '../server/api/src/worker.js';
import { b64urlEncode, b64urlJson } from '../server/api/src/crypto.js';
import { PROVIDERS, resetJwksCache } from '../server/api/src/oauth.js';
import { createAccount } from '../js/account/index.js';
import { TOKEN_KEY } from '../js/account/store.js';
import { OAUTH_KEY, pkceChallenge } from '../js/account/oauth.js';

const enc = new TextEncoder();
const GAME = 'https://game.test/skala-fps/';
const GAME_ORIGIN = 'https://game.test';
const API = 'https://api.test';
const DB = 'https://db.test';
const KAKAO_KEY = 'kakao-rest-key';
const KAKAO_SECRET = 'kakao-client-secret';
const WORKER_ENV = Object.freeze({
  ALLOWED_ORIGINS: GAME_ORIGIN,
  SUPABASE_URL: DB,
  SUPABASE_SECRET_KEY: 'sb_secret_test',
  AUTH_SECRET: 's'.repeat(40),
  KAKAO_CLIENT_ID: KAKAO_KEY,
  KAKAO_CLIENT_SECRET: KAKAO_SECRET
});
const NONCE = 'n'.repeat(24);
const T1 = 'a'.repeat(64);
const T2 = 'b'.repeat(64);

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// ───────────── 카카오 ID 토큰(시험용 RSA 열쇠로 서명) ─────────────
let rsa;
let jwks;
before(async () => {
  const algo = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  rsa = await crypto.subtle.generateKey(algo, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', rsa.publicKey);
  jwks = { keys: [{ kty: 'RSA', n: jwk.n, e: jwk.e, kid: 'kakao-k1', alg: 'RS256', use: 'sig' }] };
});

async function signJwt(claims) {
  const head = b64urlJson({ alg: 'RS256', kid: 'kakao-k1', typ: 'JWT' });
  const body = b64urlJson(claims);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', rsa.privateKey, enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64urlEncode(new Uint8Array(sig))}`;
}

const nowSec = () => Math.floor(Date.now() / 1000);
/** 카카오 ID 토큰 페이로드(필수 클레임: iss, aud, sub, iat, exp, auth_time. sub는 앱별 회원번호) */
const kakaoClaims = (over = {}) => ({
  iss: 'https://kauth.kakao.com', aud: KAKAO_KEY, sub: '4100000001', iat: nowSec(), exp: nowSec() + 3600, auth_time: nowSec(), nonce: NONCE, ...over
});

// ───────────── Worker 쪽: 가짜 DB(fps_api_*의 로그인 부분)와 가짜 카카오 ─────────────
function workerWorld(envOver = {}) {
  const w = { env: { ...WORKER_ENV, ...envOver }, tokenCalls: [], idToken: null, players: new Map(), tokens: new Map(), ids: new Map(), used: new Set(), seq: 0 };
  w.addPlayer = (name, token) => {
    w.seq += 1;
    w.players.set(w.seq, { id: w.seq, name });
    w.tokens.set(token, w.seq);
    return w.seq;
  };
  const who = (token) => (w.tokens.has(token) ? w.players.get(w.tokens.get(token)) : null);
  const once = (jti) => (w.used.has(jti) ? false : (w.used.add(jti), true));
  const fns = {
    fps_api_ping: () => ({ ok: true, v: 1 }),
    fps_api_identity_owner: ({ p_provider, p_subject }) => {
      const id = w.ids.get(`${p_provider}:${p_subject}`);
      return { ok: true, name: id ? w.players.get(id).name : null };
    },
    fps_api_link: ({ p_token, p_provider, p_subject, p_jti }) => {
      const p = who(p_token);
      if (!p) return { ok: false, error: 'NOT_FOUND' };
      const key = `${p_provider}:${p_subject}`;
      if (w.ids.has(key)) return w.ids.get(key) === p.id ? { ok: true, name: p.name, already: true } : { ok: false, error: 'IDENTITY_TAKEN' };
      if (!once(p_jti)) return { ok: false, error: 'TICKET_USED' };
      w.ids.set(key, p.id);
      return { ok: true, name: p.name };
    },
    fps_api_login: ({ p_provider, p_subject, p_new_token, p_jti }) => {
      const id = w.ids.get(`${p_provider}:${p_subject}`);
      if (!id) return { ok: false, error: 'NOT_LINKED' };
      if (!once(p_jti)) return { ok: false, error: 'TICKET_USED' };
      w.tokens.set(p_new_token, id);
      return { ok: true, name: w.players.get(id).name };
    },
    fps_api_me: ({ p_token }) => {
      const p = who(p_token);
      if (!p) return { ok: false, error: 'NOT_FOUND' };
      const providers = [...w.ids.entries()].filter(([, id]) => id === p.id).map(([k]) => k.split(':')[0]);
      return { ok: true, name: p.name, coins: 0, providers, orders: [] };
    }
  };
  w.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.origin === DB) {
      const fn = url.pathname.split('/').pop();
      return fns[fn] ? json(fns[fn](JSON.parse(init.body))) : json({ code: 'PGRST202' }, 404);
    }
    if (url.href === PROVIDERS.kakao.jwksUrl) return json(jwks);
    if (url.href === PROVIDERS.kakao.tokenUrl) {
      w.tokenCalls.push(Object.fromEntries(new URLSearchParams(init.body)));
      return w.idToken ? json({ access_token: 'at', token_type: 'bearer', id_token: w.idToken, expires_in: 21599 }) : json({ error: 'invalid_grant', error_code: 'KOE320' }, 400);
    }
    throw new Error(`예상하지 못한 요청: ${url.href}`);
  };
  w.call = (method, path, body) => {
    const headers = { Origin: GAME_ORIGIN };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const req = new Request(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return route(req, w.env, { fetch: w.fetch, log: () => {} });
  };
  w.post = async (path, body) => {
    const r = await w.call('POST', path, body);
    return { status: r.status, body: await r.json() };
  };
  return w;
}

const exchangeBody = (over = {}) => ({ provider: 'kakao', code: 'kakao-auth-code', codeVerifier: 'v'.repeat(43), redirectUri: GAME, nonce: NONCE, ...over });

beforeEach(() => {
  resetPingCache();
  resetJwksCache();
});

describe('Worker: 카카오 교환', () => {
  test('카카오는 REST API 키와 클라이언트 시크릿이 둘 다 있어야 켠다. 시크릿은 내보내지 않는다', async () => {
    const on = await (await workerWorld().call('GET', '/features')).json();
    assert.deepEqual(on.login.providers.map((p) => p.id), ['kakao']);
    const kakao = on.login.providers[0];
    assert.equal(kakao.authorizeUrl, 'https://kauth.kakao.com/oauth/authorize');
    assert.equal(kakao.clientId, KAKAO_KEY, 'client id는 REST API 키');
    assert.equal(kakao.scope, 'openid', '개인정보 동의항목 없이 고유 id만');
    assert.deepEqual(kakao.params, {}, 'prompt를 붙이지 않는다');
    assert.ok(!JSON.stringify(on).includes(KAKAO_SECRET), '클라이언트 시크릿은 /features에 없다');

    resetPingCache();
    const noSecret = workerWorld({ KAKAO_CLIENT_SECRET: '' });
    const off = await (await noSecret.call('GET', '/features')).json();
    assert.deepEqual(off.login.providers, [], '시크릿이 없으면 버튼을 보이지 않는다(콘솔 기본값이 시크릿 켜짐)');
    assert.equal((await noSecret.post('/auth/exchange', exchangeBody())).body.error, 'PROVIDER_OFF');
    assert.equal(noSecret.tokenCalls.length, 0, '카카오에 묻지도 않는다');
  });

  test('토큰 요청에 클라이언트 시크릿과 PKCE verifier를 보내고, ID 토큰을 검증해 로그인 표만 돌려준다', async () => {
    const w = workerWorld();
    w.idToken = await signJwt(kakaoClaims());
    const r = await w.post('/auth/exchange', exchangeBody());
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    assert.equal(r.body.provider, 'kakao');
    assert.equal(r.body.linkedName, null);
    assert.deepEqual(Object.keys(r.body).sort(), ['linkedName', 'ok', 'provider', 'ticket'], '카카오 토큰은 돌려주지 않는다');
    const sent = w.tokenCalls[0];
    assert.equal(sent.grant_type, 'authorization_code');
    assert.equal(sent.client_id, KAKAO_KEY);
    assert.equal(sent.client_secret, KAKAO_SECRET);
    assert.equal(sent.code_verifier, 'v'.repeat(43));
    assert.equal(sent.redirect_uri, GAME, '인가 요청과 같은 주소');
    assert.equal(sent.code, 'kakao-auth-code');
  });

  test('다른 앱의 REST API 키(aud), 다른 발급자(iss), 다른 요청의 nonce로 만든 ID 토큰은 거절한다', async () => {
    for (const bad of [{ aud: 'other-app-key' }, { iss: 'https://accounts.google.com' }, { nonce: 'x'.repeat(24) }]) {
      resetJwksCache();
      const w = workerWorld();
      w.idToken = await signJwt(kakaoClaims(bad));
      const r = await w.post('/auth/exchange', exchangeBody());
      assert.equal(r.body.error, 'ID_TOKEN_INVALID', JSON.stringify(bad));
    }
  });

  test('카카오 인가 코드가 틀리면(KOE320 등) 표를 주지 않는다', async () => {
    const w = workerWorld();
    w.idToken = null;
    const r = await w.post('/auth/exchange', exchangeBody());
    assert.equal(r.body.ok, false);
    assert.equal(r.body.error, 'OAUTH_EXCHANGE');
  });

  test('카카오로 잇기 → 다른 기기에서 카카오로 로그인 → 같은 닉네임. 표는 한 번만 쓴다', async () => {
    const w = workerWorld();
    w.addPlayer('민수', T1);
    w.idToken = await signJwt(kakaoClaims());
    const first = await w.post('/auth/exchange', exchangeBody());
    assert.deepEqual((await w.post('/auth/link', { ticket: first.body.ticket, token: T1 })).body, { ok: true, name: '민수' });
    assert.deepEqual((await w.post('/me', { token: T1 })).body.providers, ['kakao']);

    const second = await w.post('/auth/exchange', exchangeBody());
    assert.equal(second.body.linkedName, '민수', '새 기기는 이 카카오 계정에 이어진 닉네임을 안다');
    assert.deepEqual((await w.post('/auth/login', { ticket: second.body.ticket, newToken: T2 })).body, { ok: true, name: '민수' });
    assert.equal((await w.post('/auth/login', { ticket: second.body.ticket, newToken: 'c'.repeat(64) })).body.error, 'TICKET_USED');
    assert.equal((await w.post('/me', { token: T2 })).body.name, '민수');
  });
});

// ───────────── 게임 쪽: 구글과 카카오를 함께 켠 가짜 API ─────────────
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function fakeLocation(href) {
  let u = new URL(href);
  const loc = {
    assigned: [],
    get href() { return u.href; }, get origin() { return u.origin; }, get pathname() { return u.pathname; },
    get search() { return u.search; }, get hash() { return u.hash; },
    assign(url) { loc.assigned.push(url); },
    set(next) { u = new URL(next); }
  };
  return loc;
}

function fakeHistory(loc) {
  return { calls: [], state: null, replaceState(_s, _t, url) { this.calls.push(url); loc.set(url); } };
}

const KAKAO_PUBLIC = Object.freeze({ id: 'kakao', name: '카카오', authorizeUrl: 'https://kauth.kakao.com/oauth/authorize', clientId: KAKAO_KEY, scope: 'openid', params: {} });
const GOOGLE_PUBLIC = Object.freeze({ id: 'google', name: '구글', authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth', clientId: 'gid.test', scope: 'openid', params: { prompt: 'select_account' } });

/** Supabase RPC와 API Worker를 함께 흉내 낸다. 외부 계정은 '제공자:고유 id'로 잇는다 */
function gameBackend() {
  const b = { players: new Map(), tokens: new Map(), ids: new Map(), tickets: new Map(), calls: [], subject: 'kakao-member-1', seq: 0 };
  b.add = (name, token, extra = {}) => {
    b.seq += 1;
    b.players.set(b.seq, { id: b.seq, name, points: 500, owned: [], loadout: {}, stats: {}, secrets: {}, coins: 0, ...extra });
    b.tokens.set(token, b.seq);
    return b.players.get(b.seq);
  };
  const who = (t) => (b.tokens.has(t) ? b.players.get(b.tokens.get(t)) : null);
  const rpc = {
    fps_features: () => ({ ok: true, avatars: true, feedback: true }),
    fps_get_profile: ({ p_token }) => {
      const p = who(p_token);
      return p ? { ok: true, profile: { name: p.name, points: p.points, owned: p.owned, loadout: p.loadout, stats: p.stats, secrets: p.secrets, createdAt: 1 } } : { ok: false, error: 'NOT_FOUND' };
    },
    fps_claim_nickname: ({ p_token, p_name }) => {
      const p = who(p_token);
      if (p) p.name = p_name; else b.add(p_name, p_token);
      return { ok: true, name: p_name };
    },
    fps_save_profile: ({ p_token, p_points, p_owned }) => {
      const p = who(p_token);
      if (!p) return { ok: false, error: 'NOT_FOUND' };
      p.points = p_points;
      p.owned = [...new Set([...p.owned, ...p_owned])];
      return { ok: true, clamped: false, profile: { points: p.points, owned: p.owned, stats: p.stats } };
    }
  };
  const api = {
    'GET /features': () => ({
      ok: true, db: true,
      login: { providers: [GOOGLE_PUBLIC, KAKAO_PUBLIC] },
      pay: { enabled: false, test: true, dailyLimit: 3, refundDays: 7, products: [] },
      coins: { enabled: true }
    }),
    'POST /auth/exchange': (body) => {
      if (body.code !== 'good-code') return { ok: false, error: 'OAUTH_EXCHANGE' };
      const ticket = `ticket-${b.tickets.size + 1}`;
      b.tickets.set(ticket, { provider: body.provider, sub: b.subject, used: false });
      const owner = b.ids.get(`${body.provider}:${b.subject}`);
      return { ok: true, provider: body.provider, ticket, linkedName: owner ? b.players.get(owner).name : null };
    },
    'POST /auth/link': ({ ticket, token }) => {
      const t = b.tickets.get(ticket);
      const p = who(token);
      if (!t || t.used) return { ok: false, error: 'TICKET_USED' };
      if (!p) return { ok: false, error: 'NOT_FOUND' };
      t.used = true;
      b.ids.set(`${t.provider}:${t.sub}`, p.id);
      return { ok: true, name: p.name };
    },
    'POST /auth/login': ({ ticket, newToken }) => {
      const t = b.tickets.get(ticket);
      if (!t || t.used) return { ok: false, error: 'TICKET_USED' };
      const id = b.ids.get(`${t.provider}:${t.sub}`);
      if (!id) return { ok: false, error: 'NOT_LINKED' };
      t.used = true;
      b.tokens.set(newToken, id);
      return { ok: true, name: b.players.get(id).name };
    },
    'POST /me': ({ token }) => {
      const p = who(token);
      if (!p) return { ok: false, error: 'NOT_FOUND' };
      const providers = [...b.ids.entries()].filter(([, id]) => id === p.id).map(([k]) => k.split(':')[0]);
      return { ok: true, name: p.name, coins: p.coins, providers, orders: [] };
    }
  };
  b.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (url.startsWith(`${DB}/rest/v1/rpc/`)) {
      const fn = url.slice(`${DB}/rest/v1/rpc/`.length);
      b.calls.push({ fn, body });
      return rpc[fn] ? json(rpc[fn](body)) : json({ code: 'PGRST202' }, 404);
    }
    if (url.startsWith(API)) {
      const key = `${init.method || 'GET'} ${url.slice(API.length)}`;
      b.calls.push({ fn: key, body });
      return api[key] ? json(api[key](body)) : json({ ok: false, error: 'not_found' }, 404);
    }
    throw new Error(`예상하지 못한 요청 ${url}`);
  };
  b.count = (fn) => b.calls.filter((c) => c.fn === fn).length;
  return b;
}

function setup({ href = GAME, storage = memStorage(), session = memStorage(), server = gameBackend() } = {}) {
  const loc = fakeLocation(href);
  const hist = fakeHistory(loc);
  const account = createAccount({
    bus: null, storage, fetch: server.fetch, target: null,
    config: { url: DB, anonKey: 'sb_publishable_test' },
    apiConfig: { url: API }, session, location: loc, history: hist
  });
  return { account, loc, hist, server, storage, session, online: account.online };
}

const savedProfile = (name, points = 500) => JSON.stringify({ v: 2, profile: { nickname: name, points }, sync: { dirty: false, pendingClaim: null } });

/** 카카오 인가 화면에서 돌아온 상태: sessionStorage에 떠날 때의 기록, 주소에 code와 state(카카오는 scope 같은 다른 값을 붙이지 않는다) */
async function returnFromKakao(server, { storage } = {}) {
  const session = memStorage({ [OAUTH_KEY]: JSON.stringify({ v: 1, provider: 'kakao', state: 'st-k', nonce: 'n'.repeat(32), verifier: 'v'.repeat(43), redirectUri: GAME, at: Date.now() }) });
  const s = setup({ href: `${GAME}?code=good-code&state=st-k`, storage, session, server });
  await s.online.ready;
  return s;
}

async function until(check) {
  for (let i = 0; i < 40 && !check(); i += 1) await new Promise((res) => setTimeout(res, 5));
}

describe('게임: 카카오로 시작하기와 계정 잇기', () => {
  test('카카오 버튼은 화면 언어의 이름으로 보이고, 인가 주소는 kauth.kakao.com(REST API 키, openid, PKCE S256, state, nonce, prompt 없음)', async () => {
    const server = gameBackend();
    server.add('민수', T1);
    const storage = memStorage({ [TOKEN_KEY]: T1, 'skalafps.profile.v1': savedProfile('민수') });
    const s = setup({ storage, server });
    try {
      await s.online.ready;
      assert.deepEqual(s.online.state.providers, [{ id: 'google', name: '구글' }, { id: 'kakao', name: '카카오' }]);
      assert.equal((await s.online.startLogin('kakao')).ok, true);
      const url = new URL(s.loc.assigned[0]);
      const rec = JSON.parse(s.session.getItem(OAUTH_KEY));
      assert.equal(url.origin + url.pathname, 'https://kauth.kakao.com/oauth/authorize');
      assert.equal(url.searchParams.get('client_id'), KAKAO_KEY);
      assert.equal(url.searchParams.get('response_type'), 'code');
      assert.equal(url.searchParams.get('scope'), 'openid');
      assert.equal(url.searchParams.get('redirect_uri'), GAME);
      assert.equal(url.searchParams.get('state'), rec.state);
      assert.equal(url.searchParams.get('nonce'), rec.nonce);
      assert.equal(url.searchParams.get('code_challenge'), await pkceChallenge(rec.verifier));
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      assert.ok(!url.searchParams.has('prompt'), '카카오에는 prompt를 붙이지 않는다');
      assert.equal(rec.provider, 'kakao');
    } finally {
      s.account.dispose();
    }
  });

  test('카카오로 시작(닉네임 없는 새 기기): 이어진 닉네임이 없으면 닉네임을 정하는 즉시 그 카카오 계정에 잇는다', async () => {
    const server = gameBackend();
    const storage = memStorage();
    const s = await returnFromKakao(server, { storage });
    try {
      assert.equal(s.hist.calls[0], GAME, 'code와 state를 주소에서 지운다');
      const ex = server.calls.find((c) => c.fn === 'POST /auth/exchange').body;
      assert.equal(ex.provider, 'kakao');
      assert.deepEqual(s.online.state.pending, { kind: 'link', provider: 'kakao', providerName: '카카오', name: null });
      assert.match(s.online.state.message.text, /카카오/);
      assert.equal((await s.account.setNickname('민지')).ok, true);
      await until(() => s.online.state.linked.length > 0);
      assert.deepEqual(s.online.state.linked, ['kakao']);
      assert.equal(server.players.get(server.ids.get('kakao:kakao-member-1')).name, '민지');
      assert.equal(server.count('POST /auth/login'), 0, '새 계정이라 로그인이 아니라 잇기다');
    } finally {
      s.account.dispose();
    }
  });

  test('손님 기록 이어받기: 닉네임과 포인트가 있는 기기에서 카카오를 이으면 그 기록 그대로 잇는다', async () => {
    const server = gameBackend();
    const guest = server.add('민수', T1, { points: 2400 });
    const storage = memStorage({ [TOKEN_KEY]: T1, 'skalafps.profile.v1': savedProfile('민수', 2400) });
    const s = await returnFromKakao(server, { storage });
    try {
      assert.deepEqual(s.online.state.linked, ['kakao']);
      assert.equal(server.ids.get('kakao:kakao-member-1'), guest.id, '이 기기의 손님 계정에 이었다');
      assert.equal(storage.getItem(TOKEN_KEY), T1, '기기 토큰을 바꾸지 않는다');
      assert.equal(s.account.profile.nickname, '민수');
      assert.equal(s.account.profile.points, 2400, '포인트가 그대로다');
      assert.equal(s.online.state.message.tone, 'ok');
    } finally {
      s.account.dispose();
    }
  });

  test('충돌: 이 기기와 다른 닉네임에 이어진 카카오면 먼저 묻고, 그대로 두기를 고르면 이 기기는 바뀌지 않는다', async () => {
    const server = gameBackend();
    const chulsoo = server.add('철수', 'c'.repeat(64), { points: 9000 });
    server.ids.set('kakao:kakao-member-1', chulsoo.id);
    server.add('민수', T1, { points: 300 });
    const storage = memStorage({ [TOKEN_KEY]: T1, 'skalafps.profile.v1': savedProfile('민수', 300) });
    const s = await returnFromKakao(server, { storage });
    try {
      assert.deepEqual(s.online.state.pending, { kind: 'switch', provider: 'kakao', providerName: '카카오', name: '철수' });
      assert.equal(server.count('POST /auth/login'), 0, '묻기 전에는 로그인하지 않는다');
      s.online.cancelSwitch();
      assert.equal(s.online.state.pending, null);
      assert.equal(storage.getItem(TOKEN_KEY), T1);
      assert.equal(s.account.profile.nickname, '민수');
      assert.equal(s.account.profile.points, 300, '두 계정의 포인트를 합치지 않는다');
      assert.equal(chulsoo.points, 9000);
    } finally {
      s.account.dispose();
    }
  });

  test('충돌에서 바꾸기를 고르면 카카오에 이어진 닉네임으로 이 기기를 바꾼다(포인트는 합치지 않는다)', async () => {
    const server = gameBackend();
    const chulsoo = server.add('철수', 'c'.repeat(64), { points: 9000 });
    server.ids.set('kakao:kakao-member-1', chulsoo.id);
    server.add('민수', T1, { points: 300 });
    const storage = memStorage({ [TOKEN_KEY]: T1, 'skalafps.profile.v1': savedProfile('민수', 300) });
    const s = await returnFromKakao(server, { storage });
    try {
      await s.online.confirmSwitch();
      assert.equal(s.account.profile.nickname, '철수');
      assert.equal(s.account.profile.points, 9000);
      assert.notEqual(storage.getItem(TOKEN_KEY), T1, '이 기기는 새 토큰으로 철수에 로그인한다');
      assert.equal(server.tokens.get(storage.getItem(TOKEN_KEY)), chulsoo.id);
      assert.equal(server.players.get(server.tokens.get(T1)).points, 300, '민수 계정은 서버에 그대로 남는다');
    } finally {
      s.account.dispose();
    }
  });
});
