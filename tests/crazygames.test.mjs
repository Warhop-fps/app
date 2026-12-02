/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: CrazyGames 제출 품질 시험. happytime 간격, SDK가 늦게 준비될 때의 신호, locale·기기 정보, 승리 판정, 묶음용 index.html 고치기,
 *          node_modules의 three.js가 importmap integrity와 같은지(설치돼 있을 때만)를 본다.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPlatform, HAPPYTIME_GAP_MS } from '../js/platform/index.js';
import { resultIsWin } from '../js/ui/results.js';
import { bundleHtml, verifyVendored, ENTRY_TAG } from '../tools/bundle.mjs';

const ROOT = new URL('..', import.meta.url);
const INDEX = readFileSync(new URL('index.html', ROOT), 'utf8');

function fakeImpl(over = {}) {
  const calls = [];
  const impl = {
    id: 'crazygames', isPortal: true, ready: true, chatAllowed: true, muted: false, adsEnabled: true, adblock: false, systemInfo: null,
    async init() { calls.push('init'); return true; },
    loadingStart: () => calls.push('loadingStart'), loadingStop: () => calls.push('loadingStop'),
    gameplayStart: () => calls.push('gameplayStart'), gameplayStop: () => calls.push('gameplayStop'),
    happytime: () => calls.push('happytime'),
    async requestAd(type, hooks) { calls.push('ad:' + type); hooks.start(); hooks.end(); return { ok: true }; },
    inviteLink: () => null, inviteParam: () => null, updateRoom() {}, leftRoom() {},
    onSettings() { return () => {}; }, onJoinRoom() { return () => {}; },
    calls, ...over
  };
  return impl;
}
const noBlock = { show() {}, hide() {} };

describe('CrazyGames 신호', () => {
  test('happytime은 5분에 한 번까지만 보낸다', () => {
    let clock = 0;
    const impl = fakeImpl();
    const p = createPlatform(impl, { now: () => clock, blocker: noBlock });
    assert.equal(p.happytime(), true);
    clock += HAPPYTIME_GAP_MS - 1;
    assert.equal(p.happytime(), false);
    clock += 1;
    assert.equal(p.happytime(), true);
    assert.deepEqual(impl.calls, ['happytime', 'happytime']);
  });

  test('SDK가 늦게 준비되면 그동안의 로딩·게임 상태를 init 뒤에 보내고, 보낸 적 없는 loadingStop은 보내지 않는다', async () => {
    const impl = fakeImpl({ ready: false });
    impl.init = async () => { impl.calls.push('init'); impl.ready = true; return true; };
    const p = createPlatform(impl, { blocker: noBlock });
    p.loadingStart();
    p.gameplayStart();
    assert.deepEqual(impl.calls, ['gameplayStart'], '준비 전 loadingStart는 미룬다(구현이 무시하는 gameplayStart만 지나간다)');
    impl.calls.length = 0;
    await p.init();
    assert.deepEqual(impl.calls, ['init', 'loadingStart', 'gameplayStart']);
    p.loadingStop();
    assert.equal(impl.calls.at(-1), 'loadingStop');

    const never = fakeImpl({ ready: false });
    never.init = async () => false;
    const q = createPlatform(never, { blocker: noBlock });
    q.loadingStart();
    await q.init();
    q.loadingStop();
    assert.ok(!never.calls.includes('loadingStop'), 'SDK가 끝내 없으면 짝 없는 loadingStop을 보내지 않는다');
  });

  test('locale·deviceType은 SDK systemInfo를 읽고, 없으면 빈 글자다', () => {
    const p = createPlatform(fakeImpl({ systemInfo: { locale: 'de-DE', device: { type: 'mobile' } } }), { blocker: noBlock });
    assert.equal(p.locale, 'de-DE');
    assert.equal(p.deviceType, 'mobile');
    const q = createPlatform(fakeImpl({ systemInfo: { device: { type: 'watch' } } }), { blocker: noBlock });
    assert.equal(q.locale, '');
    assert.equal(q.deviceType, '');
  });
});

describe('승리 판정(happytime)', () => {
  test('팀전·개인전·배틀로얄·좀비', () => {
    assert.equal(resultIsWin({ winner: 'owner', myTeam: 'owner', players: [] }), true);
    assert.equal(resultIsWin({ winner: 'charterer', myTeam: 'owner', players: [] }), false);
    assert.equal(resultIsWin({ winner: 'draw', myTeam: 'owner' }), false);
    assert.equal(resultIsWin({ winner: 'owner', meId: 'a', players: [{ id: 'a', team: 'owner' }] }), true, '내 줄의 팀으로');
    const ffa = { mode: 'ffa', reason: 'kills', winnerId: 'a', meId: 'a', ranking: [{ id: 'a', kills: 5 }, { id: 'b', kills: 2 }] };
    assert.equal(resultIsWin(ffa), true);
    assert.equal(resultIsWin({ ...ffa, winnerId: 'b' }), false);
    assert.equal(resultIsWin({ ...ffa, reason: 'draw' }), false);
    assert.equal(resultIsWin({ mode: 'br', winnerId: 'a', meId: 'a' }), true);
    assert.equal(resultIsWin({ mode: 'br', winnerId: 'b', meId: 'a' }), false);
    assert.equal(resultIsWin({ mode: 'zombie', newBest: true }), true, '좀비는 새 최고 기록');
    assert.equal(resultIsWin({ mode: 'zombie', newBest: false }), false);
    assert.equal(resultIsWin(null), false);
  });
});

describe('묶음용 index.html', () => {
  const bundle = { entry: 'js/b/main.js', initial: ['js/b/main.js', 'js/b/c-AAA.js', 'js/b/c-BBB.js'] };
  const out = bundleHtml(INDEX, bundle, { bootBytes: 123456 });

  test('importmap·CDN 미리 받기·원본 모듈 진입이 빠지고 묶음 진입이 들어간다', () => {
    assert.ok(INDEX.includes(ENTRY_TAG));
    assert.ok(!out.includes('type="importmap"'));
    assert.ok(!out.includes(ENTRY_TAG));
    assert.ok(out.includes('<script type="module" src="js/b/main.js"></script>'));
    assert.ok(out.includes('<link rel="modulepreload" href="js/b/c-AAA.js">'));
    assert.ok(!out.includes('<link rel="modulepreload" href="js/b/main.js">'), '진입은 태그 자체가 받는다');
    assert.ok(!out.includes('href="js/game/index.js"'));
    assert.ok(out.includes('data-boot-bytes="123456"'));
    assert.ok(out.includes('<script src="js/boot.js"></script>'), '진행 막대 스크립트는 남는다');
  });

  test('CSP script-src에서 jsDelivr와 importmap 해시가 빠진다', () => {
    const csp = out.match(/script-src [^;]*;/)[0];
    assert.ok(!csp.includes('cdn.jsdelivr.net'), csp);
    assert.ok(!/'sha256-/.test(csp), csp);
    assert.ok(csp.includes("'self'"), csp);
    assert.ok(!/cdn\.jsdelivr\.net/.test(out.replace(/<!--[\s\S]*?-->/g, '')), '주석 밖에 jsDelivr가 없다');
  });

  test('node_modules의 three·cannon-es가 importmap integrity와 같다(설치돼 있을 때)', { skip: !existsSync(new URL('node_modules/three/package.json', ROOT)) }, () => {
    const checked = verifyVendored(fileURLToPath(ROOT), INDEX);
    assert.ok(checked.some((c) => c.file === 'node_modules/three/build/three.module.js'));
    assert.ok(checked.some((c) => c.file === 'node_modules/cannon-es/dist/cannon-es.js'));
  });
});
