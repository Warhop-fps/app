/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 결제 없는 포털 제출본(CrazyGames·itch.io)을 시험한다. itch 판별과 noPay 표시, 코인 전용 물건 거르기, 계정의 결제 요청 막기,
 *          개인정보 처리방침의 결제 문단 빼기, 두 제출본 빌드(설정·SDK 태그·결제 글자·zip 맨 위 index.html), 두 Worker의 itch 주소 허용을 본다.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { detectPortal, noPayWanted } from '../js/platform/detect.js';
import { createPlatform } from '../js/platform/index.js';
import { createItchPlatform } from '../js/platform/itch.js';
import { createWebPlatform } from '../js/platform/web.js';
import { isCoinOnly, shownInShop } from '../js/account/economy.js';
import { createOnline } from '../js/account/online.js';
import * as R from '../server/relay/src/rules.js';
import { originAllowed } from '../server/api/src/http.js';

const ROOT = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');
const noBlock = { show() {}, hide() {} };
// CI의 check 작업은 npm ci를 하지 않아 esbuild가 없다. 그때는 실제 빌드 시험만 건너뛴다(tests/bundle-deploy.test.mjs와 같은 방식)
const HAS_ESBUILD = existsSync(new URL('node_modules/esbuild', ROOT));

describe('포털 판별과 noPay', () => {
  test('itch.io: 쿼리·빌드 설정·*.itch.zone 주소', () => {
    assert.equal(detectPortal({ search: '?portal=itch' }), 'itch');
    assert.equal(detectPortal({ config: { portal: { id: 'itch' } } }), 'itch');
    assert.equal(detectPortal({ hostname: 'html.itch.zone' }), 'itch');
    assert.equal(detectPortal({ hostname: 'html-classic.itch.zone' }), 'itch');
    assert.equal(detectPortal({ hostname: 'itch.zone.evil.io' }), '');
    assert.equal(detectPortal({ config: { portal: { id: 'poki' } } }), '');
  });

  test('포털이면 noPay, 우리 도메인은 빌드 설정이 켤 때만', () => {
    assert.equal(noPayWanted({ hostname: 'warhop.minkyulabs.com' }), false);
    assert.equal(noPayWanted({ hostname: 'x.game-files.crazygames.com' }), true);
    assert.equal(noPayWanted({ config: { portal: { id: 'itch', noPay: true } } }), true);
    assert.equal(noPayWanted({ config: { portal: { noPay: true } } }), true);
  });

  test('itch 구현은 SDK·광고 없이 isPortal·noPay를 켠다', async () => {
    const p = createPlatform(createItchPlatform(), { blocker: noBlock });
    assert.equal(p.id, 'itch');
    assert.equal(p.isPortal, true);
    assert.equal(p.noPay, true);
    assert.equal(p.rewardedAvailable, false);
    assert.equal(await p.init(), false);
    assert.equal(await p.midgameAd(), false);
    assert.equal(p.inviteLink('abc'), null);
    const web = createPlatform(createWebPlatform(), { blocker: noBlock });
    assert.equal(web.isPortal, false);
    assert.equal(web.noPay, false);
  });
});

describe('코인 전용 물건 거르기', () => {
  const coinOnly = { id: 'av_x', price: 0, coinOnly: true };
  const normal = { id: 'av_scout', price: 300 };
  test('noPay 판에서는 가진 것만 보이고, 결제가 있는 판은 모두 보인다', () => {
    assert.equal(isCoinOnly(coinOnly), true);
    assert.equal(isCoinOnly(normal), false);
    assert.equal(isCoinOnly(null), false);
    assert.equal(shownInShop(coinOnly, { noPay: true, owned: false }), false);
    assert.equal(shownInShop(coinOnly, { noPay: true, owned: true }), true, '예전 계정이 가진 것은 장착을 깨지 않게 남긴다');
    assert.equal(shownInShop(coinOnly, { noPay: false }), true);
    assert.equal(shownInShop(normal, { noPay: true }), true, '포인트 물건은 그대로 판다');
  });
});

describe('계정: noPay면 결제 요청을 보내지 않는다', () => {
  test('서버가 결제를 켜도 끈 채로 보이고 주문·환불·코인 사기를 보내지 않는다', async () => {
    const calls = [];
    const fetch = async (url, init) => {
      calls.push(`${init.method} ${new URL(url).pathname}`);
      const body = url.endsWith('/features')
        ? { ok: true, login: { providers: [] }, pay: { enabled: true, test: true, products: [{ id: 'coin_100', name: '코인 100개', coins: 100, amount: 1000 }] }, coins: { enabled: true } }
        : { ok: true, name: 'n', coins: 50, providers: [], orders: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const loc = { href: 'https://html.itch.zone/html/1/index.html#skala-pay=done&order=o1&coins=100', origin: 'https://html.itch.zone', pathname: '/html/1/index.html', search: '', hash: '#skala-pay=done&order=o1&coins=100', assign() { throw new Error('떠나면 안 된다'); } };
    const events = [];
    const online = createOnline({
      fetch, config: { url: 'https://api.test' }, noPay: true,
      session: { getItem: () => null, setItem() {}, removeItem() {} }, location: loc, history: { state: null, replaceState() {} },
      hooks: { token: () => 't', registered: () => true, nickname: () => 'n', flush: async () => {}, announce() {}, emit: (e, p) => events.push([e, p]), ready: Promise.resolve(true) }
    });
    await online.ready;
    const s = online.api.state;
    assert.equal(s.status, 'ready');
    assert.equal(s.pay.enabled, false);
    assert.deepEqual(s.pay.products, []);
    assert.equal(s.coinsEnabled, false);
    assert.equal(s.coins, null);
    assert.equal(online.api.noPay, true);
    assert.equal(online.api.coinPrice('av_scout'), null);
    assert.deepEqual(await online.api.buyCoins('coin_100'), { ok: false, reason: 'off' });
    assert.deepEqual(await online.api.refund('o1'), { ok: false, reason: 'off' });
    assert.deepEqual(await online.api.buyWithCoins('av_scout'), { ok: false, reason: 'off' });
    assert.ok(!calls.some((c) => /\/pay\/|\/shop\/coins/.test(c)), calls.join(', '));
    assert.ok(!events.some(([e]) => e === 'account:notice'), '결제 결과 알림을 띄우지 않는다');
  });
});

describe('개인정보 처리방침(포털용)', () => {
  test('결제 문단을 빼고 포털 문단을 꺼낸다', async () => {
    const { portalPrivacy, PAY_WORDS } = await import('../tools/build-site.mjs');
    const src = read('privacy.html');
    assert.ok(src.includes('토스페이먼츠'), '우리 도메인 판에는 남아 있다');
    const out = portalPrivacy(src);
    for (const w of PAY_WORDS) assert.ok(!out.includes(w), w);
    assert.ok(out.includes('<h2>2. 유료 상품</h2>'));
    assert.ok(out.includes('로그인 서버'));
    assert.ok(out.includes('<h2>3. 브라우저에 저장하는 것</h2>'));
  });
});

describe('포털 제출본 빌드', () => {
  for (const portal of ['itch', 'crazygames']) {
    test(`${portal}: noPay 설정, 결제 글자 없음, zip 맨 위 index.html`, { timeout: 180000, skip: !HAS_ESBUILD && 'esbuild가 설치되지 않음(npm ci)' }, async (t) => {
      const { buildPortal, PAY_WORDS, PORTAL_SDK_TAG, PORTAL_TARGETS } = await import('../tools/build-site.mjs');
      const tmp = mkdtempSync(join(tmpdir(), `portal-${portal}-`));
      t.after(() => rmSync(tmp, { recursive: true, force: true }));
      const r = await buildPortal(undefined, { portal, dir: join(tmp, 'out'), zipPath: join(tmp, 'out.zip') });
      assert.equal(r.portal, portal);
      assert.ok(r.files <= PORTAL_TARGETS[portal].limits.files);
      const cfg = readFileSync(join(r.dir, 'js', 'config.js'), 'utf8');
      const win = {};
      new Function('window', cfg)(win);
      assert.deepEqual(win.SKALA_CONFIG.portal, { id: portal, ads: 'off', noPay: true });
      assert.equal(detectPortal({ hostname: 'example.io', config: win.SKALA_CONFIG }), portal);
      assert.equal(noPayWanted({ hostname: 'example.io', config: win.SKALA_CONFIG }), true);
      const html = readFileSync(join(r.dir, 'index.html'), 'utf8');
      assert.equal(html.includes(PORTAL_SDK_TAG), portal === 'crazygames', 'SDK 태그는 CrazyGames에만');
      assert.ok(!/(?:src|href)="\/(?!\/)/.test(html), '절대 경로가 없다');
      const privacy = readFileSync(join(r.dir, 'privacy.html'), 'utf8');
      for (const w of PAY_WORDS) assert.ok(!privacy.includes(w), w);
      for (const banned of ['_headers', 'terms.html', 'docs', 'server', 'dev']) assert.ok(!existsSync(join(r.dir, banned)), banned);
      const zip = readFileSync(r.zip);
      const names = [];
      for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
        const size = zip.readUInt32LE(at + 18), nameLen = zip.readUInt16LE(at + 26), extra = zip.readUInt16LE(at + 28);
        names.push(zip.toString('utf8', at + 30, at + 30 + nameLen));
        at += 30 + nameLen + extra + size;
      }
      assert.equal(names.length, r.files);
      assert.ok(names.includes('index.html'), 'index.html이 zip 맨 위에 있다');
      assert.ok(names.every((n) => !n.startsWith('/') && !n.includes('\\') && n.length < 240), '상대 경로만');
    });
  }
});

describe('itch.io 주소 허용(중계·API Worker)', () => {
  const ITCH = ['https://html.itch.zone', 'https://html-classic.itch.zone'];
  test('중계 Worker 기본값과 wrangler.toml', () => {
    for (const o of ITCH) assert.ok(R.originAllowed(o), o);
    assert.ok(!R.originAllowed('https://evil.itch.zone'));
    assert.ok(!R.originAllowed('http://html.itch.zone'));
    const relay = read('server/relay/wrangler.toml').match(/ALLOWED_ORIGINS = "([^"]+)"/)[1];
    for (const o of ITCH) assert.ok(R.originAllowed(o, relay), o);
  });
  test('API Worker wrangler.toml', () => {
    const list = read('server/api/wrangler.toml').match(/ALLOWED_ORIGINS = "([^"]+)"/)[1];
    for (const o of ITCH) assert.ok(originAllowed(o, list), o);
    assert.ok(!originAllowed('https://html.itch.zone.evil.io', list));
  });
});
