/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: CrazyGames 제출본 시나리오. 묶은 제출본(tools/build-site.mjs --portal crazygames --ads)을 임시 폴더에 만들어 띄우고,
 *          SDK 주소를 가짜 SDK로 바꿔 끼워 신호 순서(init → loadingStart/Stop → gameplayStart/Stop → 판 사이 광고 → happytime)를 본다.
 *          외부로 나가는 요청·이동·새 창이 없는지, 언어가 SDK locale을 따르는지, WebGL이 없을 때의 안내, 느린 4G에서 부팅 시간(묶음 전·후)도 잰다.
 */
/**
 * 구역(--filter로 고른다. 없으면 모두): locale · lifecycle · mobile · nowebgl · timing
 * 가짜 SDK: window.__cg.calls = [{ n, at, a }] (n = init|loadingStart|loadingStop|gameplayStart|gameplayStop|happytime|requestAd|adStarted|adFinished)
 *   environment는 'crazygames'(실제 SDK가 CrazyGames 안에서 내는 값), systemInfo.locale·device.type은 window.__cgOpts로 정한다.
 * 부팅 시간: 캐시를 끄고 느린 4G(왕복 150 ms, 받기 1.6 Mbps, 올리기 750 kbps)로 같은 주소를 연다.
 *   묶기 전 = 저장소 그대로(?portal=crazygames, three.js는 jsDelivr), 묶은 뒤 = 제출본. 메뉴가 뜬 때와 첫 gameplayStart까지를 잰다.
 */
import { join } from 'node:path';
import { buildPortal } from '../../build-site.mjs';
import { startServer, OFFLINE_CONFIG } from '../server.mjs';
import { lockPointer, qaInit, richProfile, sleep } from '../kit.mjs';

const SDK_PREFIX = 'https://sdk.crazygames.com/';
const PORTAL_CONFIG = "window.SKALA_CONFIG = { supabase: { url: '', anonKey: '' }, portal: { id: 'crazygames', ads: 'on' } };\n";
const SLOW_4G = Object.freeze({ offline: false, latency: 150, downloadThroughput: Math.round(1.6 * 1024 * 1024 / 8), uploadThroughput: Math.round(750 * 1024 / 8) });

/** 가짜 SDK(페이지에서 돈다). 글자로 옮겨지므로 바깥 변수를 쓰지 않는다 */
function fakeSdk() {
  const opts = window.__cgOpts || {};
  const log = window.__cg = { calls: [], adActive: false, setSettings: null };
  const rec = (n, a) => log.calls.push({ n, at: Math.round(performance.now()), a: a === undefined ? null : a });
  const settingsFns = [];
  const SDK = {
    environment: 'crazygames',
    init() { rec('init'); return new Promise((res) => setTimeout(res, 30)); },
    game: {
      settings: { disableChat: false, muteAudio: false },
      loadingStart: () => rec('loadingStart'), loadingStop: () => rec('loadingStop'),
      gameplayStart: () => rec('gameplayStart'), gameplayStop: () => rec('gameplayStop'),
      happytime: () => rec('happytime'),
      addSettingsChangeListener: (fn) => settingsFns.push(fn), addJoinRoomListener() {},
      inviteLink: (p) => 'https://www.crazygames.com/game/warhop?roomId=' + p.roomId,
      getInviteParam: () => null, updateRoom() {}, leftRoom() {}
    },
    ad: {
      hasAdblock: () => Promise.resolve(false),
      requestAd(type, cb) {
        rec('requestAd', type);
        log.adActive = true;
        setTimeout(() => {
          rec('adStarted', type);
          if (cb && cb.adStarted) cb.adStarted();
          setTimeout(() => { log.adActive = false; rec('adFinished', type); if (cb && cb.adFinished) cb.adFinished(); }, opts.adMs || 900);
        }, 120);
      }
    },
    user: {
      isUserAccountAvailable: true,
      systemInfo: { locale: opts.locale || 'en-US', countryCode: 'US', device: { type: opts.device || 'desktop' }, os: { name: 'Windows', version: '11' }, browser: { name: 'Chrome', version: '130' }, applicationType: 'web' }
    }
  };
  log.setSettings = (s) => { SDK.game.settings = Object.assign({}, SDK.game.settings, s); for (const fn of settingsFns) fn(SDK.game.settings); };
  window.CrazyGames = { SDK };
}

/** 페이지 시작 스크립트: 가짜 SDK 설정, 새 창·로딩 화면 기록 */
function pageWatch(opts) {
  window.__cgOpts = opts;
  window.__cgOpened = [];
  const realOpen = window.open;
  window.open = function (...args) { window.__cgOpened.push(String(args[0] || '')); return realOpen ? null : null; };
  // 로딩 화면이 사라진 때(main.js hideBoot)를 적는다
  const watchBoot = () => {
    const boot = document.getElementById('pc-boot');
    if (!boot) { requestAnimationFrame(watchBoot); return; }
    const mo = new MutationObserver(() => {
      if (boot.classList.contains('is-done') && window.__bootDoneAt == null) { window.__bootDoneAt = performance.now(); mo.disconnect(); }
    });
    mo.observe(boot, { attributes: true, attributeFilter: ['class'] });
  };
  document.addEventListener('DOMContentLoaded', watchBoot);
}

/**
 * 페이지가 SDK 주소를 받으려 하면 가짜 SDK를 돌려준다. 새 창·이동 요청·웹소켓·받은 바이트도 적는다.
 * browser.mjs의 Page는 사건을 this.onEvent로 넘기므로 이 페이지의 onEvent만 감싼다
 */
async function instrument(page) {
  const net = { opened: [], navRequests: [], sockets: [], bytes: 0, urls: [] };
  const body = Buffer.from(`(${fakeSdk.toString()})();`, 'utf8').toString('base64');
  const orig = page.onEvent.bind(page);
  page.onEvent = (method, p) => {
    if (method === 'Fetch.requestPaused') {
      page.send('Fetch.fulfillRequest', {
        requestId: p.requestId, responseCode: 200, body,
        responseHeaders: [{ name: 'Content-Type', value: 'text/javascript; charset=utf-8' }, { name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Cache-Control', value: 'no-store' }]
      }).catch(() => {});
      return;
    }
    if (method === 'Page.windowOpen') net.opened.push(p.url);
    if (method === 'Page.frameRequestedNavigation') net.navRequests.push(p.url);
    if (method === 'Network.webSocketCreated') net.sockets.push(p.url);
    if (method === 'Network.requestWillBeSent') net.urls.push(p.request.url);
    if (method === 'Network.loadingFinished') net.bytes += p.encodedDataLength || 0;
    orig(method, p);
  };
  await page.send('Fetch.enable', { patterns: [{ urlPattern: `${SDK_PREFIX}*`, requestStage: 'Request' }] });
  return net;
}

const callNames = (page) => page.eval('window.__cg ? __cg.calls.map((c) => c.a ? c.n + ":" + c.a : c.n) : []');
const lastOf = (list, name) => list.lastIndexOf(name);

/** 같은 출처·가짜 SDK 말고 나간 요청 */
function externalUrls(urls, base) {
  const origin = new URL(base).origin;
  return [...new Set(urls)].filter((u) => !u.startsWith(origin) && !u.startsWith(SDK_PREFIX) && !/^(data|blob|about|chrome-extension):/.test(u));
}

/** 주소를 느린 4G·캐시 없이 열어 메뉴까지·첫 gameplayStart까지의 시간(ms)과 받은 바이트를 잰다 */
async function measureBoot(t, url, label) {
  const page = await t.newPage();
  const net = await instrument(page);
  await page.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.send('Network.emulateNetworkConditions', SLOW_4G);
  const init = `${qaInit({ profile: richProfile(), settings: { quality: 'low' } })}\n(${pageWatch.toString()})(${JSON.stringify({ locale: 'en-US' })});`;
  const started = Date.now();
  const opening = page.open(url, { clean: true, initScript: init, timeoutMs: 180000 });
  // 받는 동안 로딩 화면의 진행 막대를 한 장 찍는다(30% 넘은 때)
  const shotAt = Date.now() + 60000;
  let pctSeen = 0;
  while (Date.now() < shotAt) {
    pctSeen = await page.eval('(() => { const el = document.querySelector(".core-boot-pct"); return el ? parseInt(el.textContent, 10) || 0 : 0; })()').catch(() => 0);
    if (pctSeen >= 30) { await t.shot(`boot-progress-${label.startsWith('묶은') ? 'bundled' : 'source'}`); break; }
    await sleep(150);
  }
  await opening;
  t.check(pctSeen >= 30, `${label}: 로딩 화면의 진행 막대가 올라간다`, pctSeen);
  await page.waitFor('window.__bootDoneAt != null', 180000, { intervalMs: 100, label: `${label}: 메뉴` });
  await page.waitFor('window.__cg && __cg.calls.some((c) => c.n === "gameplayStart")', 180000, { intervalMs: 100, label: `${label}: 첫 gameplayStart` });
  const r = await page.eval('({ menu: Math.round(window.__bootDoneAt), play: __cg.calls.find((c) => c.n === "gameplayStart").at, js: performance.getEntriesByType("resource").filter((e) => /\\.js(\\?|$)/.test(e.name)).length })');
  r.bytes = net.bytes;
  r.top = await page.eval('performance.getEntriesByType("resource").map((e) => [e.name.split("/").slice(-2).join("/"), e.transferSize]).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, b]) => n + " " + Math.round(b / 1024) + "K").join(", ")');
  r.wall = Date.now() - started;
  await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  t.errorsOk(`${label} 부팅`);
  return r;
}

export default {
  name: 'crazygames',
  title: 'CrazyGames 제출본(묶음): 가짜 SDK 신호 순서, 외부 이동 없음, 언어, WebGL 없음 안내, 느린 4G 부팅 시간',
  timeoutMs: 15 * 60 * 1000,
  async run(t) {
    const want = (section) => !t.filter || section.includes(t.filter) || t.filter.includes(section);
    t.setSection('제출본 만들기');
    const dir = join(t.outDir, 'dist-crazygames');
    const built = await buildPortal(undefined, { ads: true, zip: false, dir });
    t.check(!!built.bundle && /^js\/b\/main-[\w-]+\.js$/.test(built.bundle.entry), '묶음 진입이 js/b/main-<해시>.js다', built.bundle && built.bundle.entry);
    t.check(built.files <= 1500 && built.bytes <= 250 * 1024 * 1024, '파일 수·전체 크기가 한도 안이다', { files: built.files, bytes: built.bytes });
    t.log(`   제출본: 파일 ${built.files}개 ${(built.bytes / 1048576).toFixed(1)} MB · 묶음 조각 ${built.bundle.files.length}개 · 처음 받는 조각 ${built.bundle.initial.length}개 ${(built.bundle.initialBytes / 1024).toFixed(0)} KB`);
    const server = await startServer({ root: dir, config: PORTAL_CONFIG });
    try {
      const base = server.base;
      const openPortal = async (query, opts) => {
        const page = await t.newPage();
        const net = await instrument(page);
        const init = `${qaInit({ profile: richProfile() })}\n(${pageWatch.toString()})(${JSON.stringify(opts)});`;
        await page.open(`${base}?${query}`, { clean: true, initScript: init, timeoutMs: 90000 });
        return { page, net };
      };

      if (want('locale')) {
        t.setSection('locale: 언어는 SDK systemInfo.locale을 따른다');
        for (const [locale, lang] of [['ko-KR', 'ko'], ['en-US', 'en'], ['de-DE', 'en']]) {
          const { page } = await openPortal('debug=1', { locale });
          await page.waitFor('window.__bootDoneAt != null', 60000, { label: `${locale} 메뉴` });
          const got = await page.eval('document.documentElement.lang');
          t.check(got === lang, `locale ${locale} → 게임 언어 ${lang}`, got);
          t.errorsOk(`locale ${locale}`);
        }
      }

      if (want('lifecycle')) {
        t.setSection('lifecycle: 부팅');
        const { page, net } = await openPortal('sandbox=testyard&mode=ffa&ruleset=classic&bots=1&killtarget=1&timescale=8&autoplay=1&debug=1', { locale: 'en-US', adMs: 1200 });
        await page.waitFor('window.__qa && __qa.ctx && __qa.world && __qa.ctx.screen === "sandbox" && !!__qa.run', 90000, { label: '묶음 제출본이 연습장까지 뜬다' });
        await page.eval('__qa.watch()');
        const req = net.urls;
        t.check(req.some((u) => /\/js\/b\/main-[\w-]+\.js/.test(u)), '묶음 진입(js/b/main-<해시>.js)을 받는다');
        t.check(!req.some((u) => /\/js\/main\.js(\?|$)/.test(u)), '묶지 않은 js/main.js를 받지 않는다');
        t.check(!req.some((u) => u.includes('cdn.jsdelivr.net')), 'three.js를 CDN에서 받지 않는다(묶음에 들어 있다)', req.filter((u) => u.includes('jsdelivr')));
        t.check(req.some((u) => u.startsWith(SDK_PREFIX)), 'SDK 스크립트를 요청했다(가짜 SDK로 바꿔 끼움)');
        t.check(await page.eval('document.documentElement.lang') === 'en', '영어로 뜬다');
        // 소리: 음소거를 읽으려면 setVolume을 감싼다(wire.js가 매번 audio.setVolume을 부른다)
        await page.eval(`(() => { const a = __qa.world.internals.audio; const set = a.setVolume; window.__vol = []; a.setVolume = (v) => { window.__vol.push(v); return set.call(a, v); }; return true; })()`);
        await page.waitFor('__qa.run.phase === "live"', 30000, { label: 'live' });
        await page.waitFor('__cg.calls.some((c) => c.n === "gameplayStart")', 5000, { label: 'gameplayStart' });
        let calls = await callNames(page);
        t.check(calls[0] === 'init', 'SDK init이 맨 먼저다', calls.slice(0, 4));
        t.check(calls.indexOf('loadingStart') > 0 && calls.indexOf('loadingStart') < calls.indexOf('loadingStop'), 'loadingStart → loadingStop', calls.slice(0, 6));
        t.check(calls.indexOf('loadingStop') < calls.indexOf('gameplayStart'), '로딩이 끝난 뒤 gameplayStart', calls.slice(0, 6));
        t.check(calls.filter((c) => c === 'loadingStart').length === 1 && calls.filter((c) => c === 'loadingStop').length === 1, '로딩 신호는 한 번씩', calls);
        await t.shot('live');

        t.setSection('lifecycle: SDK 음소거 설정');
        await page.eval('__cg.setSettings({ muteAudio: true })');
        await sleep(150);
        t.check(await page.eval('window.__vol[window.__vol.length - 1] === 0'), 'muteAudio면 게임 소리가 0이다', await page.eval('window.__vol.slice(-3)'));
        await page.eval('__cg.setSettings({ muteAudio: false })');
        await sleep(150);
        t.check(await page.eval('window.__vol[window.__vol.length - 1] > 0'), 'muteAudio를 풀면 소리가 돌아온다', await page.eval('window.__vol.slice(-3)'));

        t.setSection('lifecycle: 포인터 잠금이 풀리면(iframe 밖을 누름) 일시정지 → 다시 잠그기');
        await page.eval('__cg.calls.length = 0');
        const locked = await lockPointer(page, 5000).then(() => true, () => false);   // 캔버스를 진짜 마우스로 누른다
        if (locked) {
          await page.eval('document.exitPointerLock()');
          await page.waitFor('__qa.ui.isVisible("pause")', 5000, { label: '일시정지 메뉴' });
        } else {
          // 머리 없는 브라우저가 잠금을 주지 않으면 잠금이 풀릴 때와 같은 신호(input:menu)를 낸다
          t.note('포인터 잠금을 얻지 못해 input:menu 신호로 대신했다');
          await page.eval('__qa.ctx.bus.emit("input:menu", { reason: "unlock" })');
          await page.waitFor('__qa.ui.isVisible("pause")', 5000, { label: '일시정지 메뉴' });
        }
        await page.waitFor('__cg.calls.some((c) => c.n === "gameplayStop")', 3000, { label: '일시정지 → gameplayStop' });
        t.check(await page.eval('/Resume/.test(document.activeElement && document.activeElement.textContent || "")'), '일시정지에서 "Resume" 단추에 포커스가 있다(다시 잠그는 안내)', await page.eval('document.activeElement && document.activeElement.textContent'));
        await t.shot('pause');
        // Resume을 진짜 마우스로 누른다(사용자 입력 안에서 포인터를 다시 잠근다)
        const resumeAt = await page.eval('(() => { const r = document.activeElement.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
        await page.mouseClick(resumeAt.x, resumeAt.y);
        await page.waitFor('!__qa.ui.isVisible("pause")', 5000, { label: '일시정지 닫힘' });
        if (locked) {
          await page.waitFor('document.pointerLockElement === __qa.ctx.renderer.domElement', 5000, { label: 'Resume으로 포인터를 다시 잠근다' }).then(() => t.check(true, 'Resume을 누르면 포인터를 다시 잠근다'), () => t.check(false, 'Resume을 누르면 포인터를 다시 잠근다'));
        }
        await page.waitFor('__cg.calls.some((c) => c.n === "gameplayStart")', 3000, { label: '이어 하기 → gameplayStart' });
        calls = await callNames(page);
        t.check(calls.indexOf('gameplayStop') < calls.indexOf('gameplayStart'), '일시정지 → Stop, 이어 하기 → Start', calls);

        t.setSection('lifecycle: 판 끝 → 결과 → happytime(이기면) → 판 사이 광고');
        await page.eval('__cg.calls.length = 0');
        await page.waitFor('__qa.ui.isVisible("results")', 240000, { intervalMs: 500, label: '결과 화면' });
        await page.waitFor('__cg.calls.some((c) => c.n === "gameplayStop")', 3000, { label: '결과 → gameplayStop' });
        const won = await page.eval(`(() => { const el = document.querySelector('.sk-results'); return !!el && /You won!|Your team won!/.test(el.textContent); })()`);
        calls = await callNames(page);
        const happy = calls.filter((c) => c === 'happytime').length;
        t.log(`   결과: ${won ? '이김' : '짐/무승부'}, happytime ${happy}번`);
        t.check(happy <= 1, 'happytime은 결과 한 번에 많아야 한 번', calls);
        if (!won) t.check(happy === 0, '지면 happytime을 보내지 않는다', calls);
        await t.shot('results');
        // 결과 화면은 한 판에 한 번만 축하한다: 같은 화면을 다시 그려도 늘지 않는다
        const before = (await callNames(page)).filter((c) => c === 'happytime').length;
        await page.eval(`__qa.ui.show('results', { mode: 'ffa', reason: 'kills', winnerId: 'qa-me', meId: 'qa-me', ranking: [{ id: 'qa-me', name: 'Tester', kills: 1, deaths: 0, head: 0 }, { id: 'b1', name: 'Bot', kills: 0, deaths: 1, head: 0, bot: true }] })`);
        await page.eval(`__qa.ui.show('results', { mode: 'ffa', reason: 'kills', winnerId: 'qa-me', meId: 'qa-me', ranking: [{ id: 'qa-me', name: 'Tester', kills: 1, deaths: 0, head: 0 }, { id: 'b1', name: 'Bot', kills: 0, deaths: 1, head: 0, bot: true }] })`);
        const after = (await callNames(page)).filter((c) => c === 'happytime').length;
        t.check(after - before === (before ? 0 : 1), 'happytime은 이긴 결과에서 한 번(5분 간격 안이면 다시 보내지 않는다)', { before, after });
        await page.eval('__cg.calls.length = 0; window.__vol.length = 0');
        await page.eval(`document.querySelector('.sk-results .sk-btn--primary').click()`);
        await page.waitFor('__cg.calls.some((c) => c.n === "adStarted")', 5000, { label: '중간 광고 시작' });
        t.check(await page.eval('!!document.querySelector(".pf-ad-block")'), '광고 중에는 화면을 막는다');
        t.check(await page.eval('window.__vol.length > 0 && window.__vol[window.__vol.length - 1] === 0'), '광고가 시작되면 소리를 끈다', await page.eval('window.__vol'));
        await t.shot('midgame-ad');
        await page.waitFor('__cg.calls.some((c) => c.n === "adFinished")', 10000, { label: '중간 광고 끝' });
        await page.waitFor('!document.querySelector(".pf-ad-block")', 5000, { label: '광고 판 치움' });
        t.check(await page.eval('window.__vol[window.__vol.length - 1] > 0'), '광고가 끝나면 소리가 돌아온다', await page.eval('window.__vol'));
        await page.waitFor('__qa.run && __qa.run.phase === "live" && __cg.calls.some((c) => c.n === "gameplayStart")', 60000, { label: '다음 판 gameplayStart' });
        calls = await callNames(page);
        const ad = calls.indexOf('requestAd:midgame');
        t.check(ad >= 0, '다시 하기에서 중간 광고를 요청한다', calls);
        t.check(!calls.slice(0, ad).includes('gameplayStart'), '광고는 게임 중이 아닐 때만(요청 전에 gameplayStart 없음)', calls);
        t.check(calls.indexOf('adFinished:midgame') < calls.indexOf('gameplayStart'), '광고가 끝난 뒤 다음 판 gameplayStart', calls);

        t.setSection('lifecycle: 3분 안에는 중간 광고를 다시 요청하지 않는다');
        await page.eval('__cg.calls.length = 0');
        await page.waitFor('__qa.ui.isVisible("results")', 240000, { intervalMs: 500, label: '두 번째 결과 화면' });
        await page.eval(`document.querySelector('.sk-results .sk-btn--primary').click()`);
        await page.waitFor('__qa.run && __qa.run.phase === "live"', 60000, { label: '세 번째 판' });
        calls = await callNames(page);
        t.check(!calls.includes('requestAd:midgame'), '두 번째 다시 하기에는 광고가 없다(3분 간격)', calls);

        t.setSection('lifecycle: 외부로 나가지 않는다');
        const ext = externalUrls(net.urls, base);
        t.check(ext.length === 0, '같은 출처와 SDK 말고는 요청하지 않는다', ext.slice(0, 8));
        t.check(net.sockets.length === 0, '오프라인 설정이면 웹소켓을 열지 않는다', net.sockets);
        t.check(net.opened.length === 0 && (await page.eval('window.__cgOpened.length')) === 0, '새 창(window.open)을 열지 않는다', net.opened);
        t.check(net.navRequests.length === 0, '페이지가 다른 주소로 이동하지 않는다', net.navRequests);
        const links = await page.eval(`[...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /^(https?:)?\\/\\//.test(h))`);
        t.check(links.length === 0, '화면에 외부 링크가 없다', links);
        t.errorsOk('묶음 제출본 경기');
        await page.eval('__qa.ctx.setScreen("menu")');
        await page.waitFor('__qa.ctx.screen === "menu"', 10000, { label: '메뉴' });
        await sleep(400);
        calls = await callNames(page);
        t.check(calls[calls.length - 1] === 'gameplayStop', '메뉴로 나오면 gameplayStop', calls.slice(-3));
        const menuLinks = await page.eval(`[...document.querySelectorAll('a[href]')].filter((a) => a.offsetParent).map((a) => a.getAttribute('href'))`);
        t.check(menuLinks.every((h) => !/^(https?:)?\/\//.test(h)), '메뉴에 외부 링크가 없다', menuLinks);
        t.check(!(await page.eval('!!document.querySelector(".sk-nick-loginrow, .sk-my-linkrow")')), '외부 로그인(구글·카카오) 줄이 없다');
        await t.shot('menu');
        t.errorsOk('메뉴');
      }

      if (want('mobile')) {
        t.setSection('mobile: 터치 조작은 SDK device.type을 따르고, 세로로 들면 가로 안내');
        const page = await t.newPage();
        await instrument(page);
        const init = `${qaInit({ profile: richProfile() })}\n(${pageWatch.toString()})(${JSON.stringify({ locale: 'en-US', device: 'mobile' })});`;
        // 마우스 화면(터치 흉내 없음)인데 SDK가 휴대폰이라고 하면 터치 조작을 켠다(문서: 터치 감지 대신 systemInfo)
        await page.open(`${base}?sandbox=testyard&autoplay=1&debug=1`, { width: 844, height: 390, clean: true, initScript: init, timeoutMs: 90000 });
        await page.waitFor('window.__qa && __qa.ctx && __qa.ctx.screen === "sandbox" && !!__qa.run', 90000, { label: '휴대폰 연습장' });
        t.check(await page.eval('document.documentElement.classList.contains("pc-touch") && __qa.ctx.flags.touch'), 'SDK device.type=mobile이면 터치 조작이 켜진다');
        t.check(await page.eval('__qa.ctx.renderer.quality === "low"'), '휴대폰은 저사양으로 시작한다', await page.eval('__qa.ctx.renderer.quality'));
        const fireLabel = await page.eval('(document.querySelector(".pc-tb--fire") || {}).textContent || ""');
        t.check(fireLabel === 'Fire', '터치 단추 글자도 영어다(모듈을 불러올 때 만든 글자)', fireLabel);
        await page.waitFor('__cg.calls.some((c) => c.n === "gameplayStart")', 20000, { label: '휴대폰 gameplayStart' });
        await t.shot('mobile-landscape');
        await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 540, deviceScaleFactor: 1, mobile: true });
        await sleep(400);
        t.check(await page.eval(`(() => { const e = document.querySelector('.pc-rotate'); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; })()`), '세로로 들면 가로로 돌리라는 안내가 보인다');
        await t.shot('mobile-portrait');
        await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
        await sleep(300);
        t.check(!(await page.eval(`(() => { const e = document.querySelector('.pc-rotate'); return !!e && getComputedStyle(e).display !== 'none'; })()`)), '다시 가로로 돌리면 안내가 사라진다');
        t.errorsOk('휴대폰');
      }

      if (want('nowebgl')) {
        t.setSection('nowebgl: WebGL이 없으면 안내와 다시 시도');
        const { page } = await openPortal('nowebgl=1', { locale: 'en-US' });
        await page.waitFor('!!document.querySelector(".core-nogl")', 30000, { label: 'WebGL 안내' });
        const view = await page.eval(`(() => { const el = document.querySelector('.core-nogl'); return { text: el.textContent, pre: !!el.querySelector('pre'), btn: !!el.querySelector('button'), boot: !!document.querySelector('#pc-boot:not(.is-done)') }; })()`);
        t.check(/3D graphics/.test(view.text) && view.btn && !view.pre, '오류 내용(스택) 대신 할 일과 다시 시도 단추를 보인다', view);
        t.check(!view.boot, '로딩 화면이 걷힌다');
        const calls = await callNames(page);
        t.check(calls.includes('loadingStart') && calls.indexOf('loadingStop') > calls.indexOf('loadingStart') && !calls.includes('gameplayStart'), 'loadingStart/Stop은 짝이 맞고 게임은 시작하지 않는다', calls);
        await sleep(500);   // 로딩 화면이 흐려지며 사라질 때까지
        await t.shot('nowebgl');
        t.errorsOk('WebGL 없음');
      }

      if (want('timing')) {
        t.setSection('timing: 느린 4G에서 부팅 시간(묶기 전·후)');
        // 두 쪽 모두 CDN처럼 gzip으로 내려주는 서버에서 잰다(jsDelivr도 압축해서 준다)
        const q = 'sandbox=testyard&autoplay=1&debug=1';
        const srcServer = await startServer({ config: OFFLINE_CONFIG, gzip: true });
        const distServer = await startServer({ root: dir, config: PORTAL_CONFIG, gzip: true });
        let before, after;
        try {
          before = await measureBoot(t, `${srcServer.base}?portal=crazygames&${q}`, '묶기 전(저장소, three.js CDN)');
          after = await measureBoot(t, `${distServer.base}?${q}`, '묶은 뒤(제출본)');
        } finally {
          await t.closePage().catch(() => {});
          await srcServer.close();
          await distServer.close();
        }
        const fmt = (r) => `메뉴 ${(r.menu / 1000).toFixed(1)}초 · 첫 gameplayStart ${(r.play / 1000).toFixed(1)}초 · JS 요청 ${r.js}개 · 받은 ${(r.bytes / 1048576).toFixed(2)} MB`;
        t.log(`   묶기 전: ${fmt(before)}`);
        t.log(`   묶은 뒤: ${fmt(after)}`);
        t.log(`   큰 파일(묶기 전): ${before.top}`);
        t.log(`   큰 파일(묶은 뒤): ${after.top}`);
        t.note(`느린 4G 부팅: 묶기 전 ${fmt(before)} → 묶은 뒤 ${fmt(after)}`);
        t.check(after.bytes <= 20 * 1024 * 1024, '첫 gameplayStart까지 받는 크기가 20 MB 아래다(CrazyGames 모바일 홈 한도, 데스크톱 50 MB)', after.bytes);
        t.check(after.js < before.js, '묶은 뒤 JS 요청 수가 줄었다', { before: before.js, after: after.js });
        t.check(after.play < before.play, '묶은 뒤 첫 gameplayStart가 빨라졌다', { before: before.play, after: after.play });
        if (after.play > 20000) t.note(`묶은 제출본도 느린 4G에서 첫 gameplayStart까지 20초를 넘었다(${(after.play / 1000).toFixed(1)}초)`);
      }
    } finally {
      await t.closePage().catch(() => {});
      await server.close();
    }
  }
};
