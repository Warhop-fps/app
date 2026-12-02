/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 설정 창의 탭(일반·화면·조준선)과 미리 보기, 화이트 테마·글자 크기·밝기, 조준선 설정이 경기 화면에 그대로 입혀지는지,
 *          무기고 큰 탭에 아이콘이 없는지, 화면 글자에 가운데 점(·)이 남지 않았는지 본다.
 */
import { LOW_QUALITY, NICK, openGame, startPractice, waitRun, lockPointer, waitTicks, sleep } from '../kit.mjs';

const DOT = String.fromCharCode(0xb7);
const visibleText = (page, sel) => page.eval(`[...document.querySelectorAll('${sel}')].filter((e) => e.offsetParent !== null).map((e) => e.textContent).join('\\n')`);

export default {
  name: 'look',
  title: '설정 탭·테마·글자 크기·조준선·무기고 탭',
  timeoutMs: 4 * 60 * 1000,
  async run(t) {
    const profile = { nickname: NICK, points: 500, createdAt: 1 };
    const page = await openGame(t, '', { profile, settings: LOW_QUALITY, screen: 'menu', width: 1280, height: 800 });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });

    t.setSection('설정 창 탭');
    await page.click('.sk-menu-btn--setup');
    await page.waitFor('!!document.querySelector(".sk-settings .sk-set-tabs")', 3000, { label: '설정 창' });
    const tabs = await page.eval(`[...document.querySelectorAll('.sk-settings .sk-set-tabs .sk-tab')].map((b) => b.textContent)`);
    t.check(JSON.stringify(tabs) === JSON.stringify(['일반', '화면', '조준선']), '탭 셋', tabs);
    t.check(await page.eval(`document.documentElement.getAttribute('data-sk-theme') === 'dark' && document.documentElement.getAttribute('data-xh') === 'cross-dot'`), '기본값: 다크, 십자+점');
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('settings-general');

    await page.clickText('.sk-settings .sk-tab', '화면');
    t.check(await page.eval(`!!document.querySelector('.sk-look-preview') && document.querySelector('.sk-look-preview').offsetParent !== null`), '화면 탭 미리 보기');
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('settings-display-dark');
    await page.clickText('.sk-settings .sk-seg-btn', '화이트');
    t.check(await page.eval(`document.documentElement.getAttribute('data-sk-theme') === 'light'`), '화이트 테마가 문서에 입혀짐');
    const bg = await page.eval(`getComputedStyle(document.querySelector('.sk-sheet')).backgroundColor`);
    t.check(bg === 'rgb(255, 255, 255)', '화이트 테마의 창 바탕은 흰색', bg);
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('settings-display-light');

    t.setSection('조준선');
    await page.clickText('.sk-settings .sk-tab', '조준선');
    t.check(await page.eval(`(() => { const x = document.querySelector('.sk-xh-preview .sk-xhair'); return !!x && getComputedStyle(x).visibility === 'visible'; })()`), '미리 보기 조준선이 보인다');
    await page.clickText('.sk-settings .sk-seg-btn', '원');
    await page.click('.sk-swatch[data-value="#3dff6e"]');
    const ring = await page.eval(`(() => { const r = document.querySelector('.sk-xh-preview .sk-xh-ring'); const s = getComputedStyle(r); return { d: s.display, c: s.borderTopColor }; })()`);
    t.check(ring.d === 'block' && ring.c === 'rgb(61, 255, 110)', '원 모양 + 초록이 미리 보기에 입혀짐', ring);
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('settings-crosshair-circle');
    await page.clickText('.sk-settings .sk-seg-btn', '십자');
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('settings-crosshair-cross');
    const saved = await page.eval(`JSON.parse(localStorage.getItem('skalafps.settings.v1'))`);
    t.check(saved.theme === 'light' && saved.xhStyle === 'cross' && saved.xhColor === '#3dff6e', '설정이 저장됨', { theme: saved.theme, xhStyle: saved.xhStyle, xhColor: saved.xhColor });
    t.check(!(await visibleText(page, '.sk-settings')).includes(DOT), '설정 창 글자에 가운데 점이 없다');
    await page.clickText('.sk-settings .sk-sheet-foot .sk-btn', '완료');

    t.setSection('무기고(화이트)');
    await page.click('.sk-menu-btn--shop');
    await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '무기고' });
    t.check(await page.eval(`document.querySelectorAll('.sk-shop .sk-tabs .sk-tab svg').length === 0`), '무기고 큰 탭에 선 아이콘(svg)이 없다');
    await page.waitFor(`[...document.querySelectorAll('.sk-shop .sk-tab-img')].length === 4 && [...document.querySelectorAll('.sk-shop .sk-tab-img')].every((i) => i.complete && i.naturalWidth === 128)`, 5000, { label: '무기 탭 그림 4장 로드' });
    const zoom = await page.eval(`getComputedStyle(document.querySelector('.sk-shop .sk-page-inner')).zoom`);
    t.check(Number(zoom) === 1.1, '글자 크기 기본 110%', zoom);
    t.check(!(await visibleText(page, '.sk-shop .sk-shop-card')).includes(DOT), '무기 카드 글자에 가운데 점이 없다');
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('shop-light');
    await page.eval(`__qa.ui.setSettings({ theme: 'dark' })`);
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('shop-dark');
    await page.clickText('.sk-shop .sk-tab', '보조무기');
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('shop-dark-secondary');
    await page.eval(`__qa.ui.setSettings({ theme: 'light' })`);
    await page.click('.sk-shop .sk-btn--ghost');
    await page.waitFor('__qa.ui.isVisible("menu")', 3000, { label: '메뉴로' });
    await page.click('.sk-menu-btn--record');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지' });
    await sleep(400);
    await t.shot('mypage-light');
    await page.click('.sk-mypage .sk-btn--ghost');
    await page.waitFor('__qa.ui.isVisible("menu")', 3000, { label: '메뉴로' });

    t.setSection('경기 화면 조준선');
    await page.eval(`localStorage.setItem('skalafps.settings.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('skalafps.settings.v1')), theme: 'dark', brightness: 1.3 }))`);
    await page.reload();
    await page.waitFor('__qa.ui && __qa.ui.isVisible("menu")', 30000, { label: '다시 연 메뉴' });
    t.check(await page.eval(`document.documentElement.hasAttribute('data-sk-bright') && getComputedStyle(document.querySelector('#pc-view canvas')).filter.includes('1.3')`), '밝기 130%가 3D 화면에 입혀짐');
    await startPractice(page);
    await waitRun(page);
    await lockPointer(page);
    await waitTicks(page, 20);
    const hud = await page.eval(`(() => { const x = document.querySelector('.sk-hud .sk-xhair'); const l = x.querySelector('.sk-xh-l'); const d = x.querySelector('.sk-xh-dot'); return { lc: getComputedStyle(l).backgroundColor, dot: getComputedStyle(d).display }; })()`);
    t.check(hud.lc === 'rgb(61, 255, 110)' && hud.dot === 'none', '경기 조준선: 초록 십자, 점 없음', hud);
    await sleep(400); // 색·페이드 전환이 끝난 뒤 찍는다
    await t.shot('hud-crosshair');
    t.errorsOk('끝');
  },
};
