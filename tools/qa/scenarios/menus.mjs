/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 2. 메인 메뉴, 마이페이지(이름 변경·전적·장비·캐릭터), 상점(구매·포인트 부족·장착·새로고침 유지·이모트 휠·캐릭터), 연습장 설정 시트를 진짜 클릭으로 검사한다.
 *          마이페이지로 가는 두 길(오른쪽 위 프로필 → 기록 탭, 도감 단추 → 도감 탭)과 프로필을 키보드(Tab, Enter, Space)로 여는 것도 본다.
 *          마이페이지 장비 칸과 무기 선택 화면(카드·빠른 교체 줄)에 상점과 같은 무기 그림이 뜨는지, 그림을 받지 못하면 선 아이콘으로 바뀌는지도 본다.
 */
import { EMOTES } from '../../../js/core/consts.js';
import { MAPS, MAP_LIST, mapsForRuleset } from '../../../js/maps/index.js';
import { RULESET_IDS, RULESETS } from '../../../js/game/modes.js';
import { AVATARS, AVATAR_IDS, DEFAULT_AVATAR } from '../../../js/core/avatar-defs.js';
import { LOW_QUALITY, NICK, lockPointer, openGame, readyGame, sleep, startPractice, waitRun, waitTicks } from '../kit.mjs';

const shown = (page, sel) => page.fn((s) => window.__qa.visible(s), sel);
const textOf = (page, sel) => page.fn((s) => window.__qa.text(s), sel);
/**
 * 마이페이지에서 열린 탭 이름('codex' | 'record'). 고른 탭 단추(aria-selected)와 보이는 탭 칸이 다르면 '단추/칸'으로 둘 다 적는다.
 * 도감 칸 안에도 작은 탭이 있으므로 마이페이지 탭은 id로 찾는다
 */
const myTab = (page) => page.fn(() => {
  const ids = ['codex', 'record'];
  const on = ids.filter((id) => document.getElementById(`sk-my-tab-${id}`).getAttribute('aria-selected') === 'true').join();
  const open = ids.filter((id) => !document.getElementById(`sk-my-panel-${id}`).hidden).join();
  return on === open ? on : `${on}/${open}`;
});

/**
 * 페이지에서: 고른 아이콘 칸들의 무기 그림 상태(그림 크기, 선 아이콘이 대신 그려졌는지, 칸의 가로·세로).
 * 칸의 크기는 먼저 한꺼번에 잰다: 그림을 기다리는 사이에 무기 선택 화면이 시간이 다 되어 닫히면 크기가 0으로 나온다
 */
async function artCells(selector) {
  const cells = [...document.querySelectorAll(selector)].map((el) => {
    const r = el.getBoundingClientRect();
    return { el, img: el.querySelector('img.sk-wart'), box: [Math.round(r.width), Math.round(r.height)] };
  });
  const out = [];
  for (const { el, img, box } of cells) {
    if (img) await img.decode().catch(() => {});
    out.push({ w: img ? img.naturalWidth : 0, h: img ? img.naturalHeight : 0, lazy: img ? img.loading : '', icon: !!el.querySelector('.sk-uico'), art: el.classList.contains('has-art'), box });
  }
  return out;
}
/** 그림 칸이 모두 상점과 같은 그림(640×256, 늦게 불러오기)이고 가로로 긴 칸인가 */
const allArt = (cells) => cells.length > 0 && cells.every((c) => c.w === 640 && c.h === 256 && c.lazy === 'lazy' && c.art && !c.icon && c.box[0] > c.box[1] * 2);

async function retype(page, selector, text) {
  await page.fn((sel) => { const el = document.querySelector(sel); el.focus(); el.select(); }, selector);
  await page.type(text);
}

/** 게임 화면을 일시정지 메뉴로 나간다: Esc → 나가기 → 확인 */
async function leaveToMenu(t, page) {
  await page.waitFor('!__qa.ui.isVisible("loadout")', 15000, { label: '무기 선택이 닫힘' });
  await page.press('Escape');
  await page.waitFor('__qa.ui.isVisible("pause")', 5000, { label: '일시정지 메뉴' });
  await page.click('.sk-pause-btns .sk-btn--danger');
  await page.click('.sk-pause .sk-confirm .sk-btn--danger');
  await page.waitFor('__qa.ctx.screen === "menu" && __qa.ui.isVisible("menu")', 10000, { label: '메뉴로 돌아옴' });
  t.check(await page.eval('!__qa.ctx.map && !__qa.ctx.rendering'), '메뉴로 나오면 맵을 치우고 렌더링을 멈춘다');
}

export default {
  name: 'menus',
  title: '메뉴, 마이페이지, 상점, 연습장 설정 시트',
  timeoutMs: 7 * 60 * 1000,
  async run(t) {
    t.setSection('메뉴');
    const profile = { nickname: NICK, points: 500, createdAt: 1 };
    let page = await openGame(t, '', { profile, settings: LOW_QUALITY, screen: 'menu' });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
    t.check((await textOf(page, '.sk-name-text')) === NICK, '메뉴 카드의 닉네임');
    t.check((await textOf(page, '.sk-player .sk-points-val')) === '500 P', '메뉴 카드의 포인트', await textOf(page, '.sk-player .sk-points-val'));
    t.check((await textOf(page, '.sk-menu-nav .sk-menu-btn:first-child .sk-menu-label')) === '멀티플레이', '멀티플레이가 맨 위 큰 버튼', await textOf(page, '.sk-menu-btn--main'));
    t.check(!/빠른 시작/.test(await textOf(page, '.sk-menu-nav')), '빠른 시작 버튼이 없다');

    t.setSection('메뉴: 프로필은 기록 탭, 도감은 도감 탭');
    const player = await page.eval(`(() => {
      const b = document.querySelector('.sk-player');
      const desc = (b.getAttribute('aria-describedby') || '').split(' ').map((id) => { const d = document.getElementById(id); return d ? d.textContent : null; });
      return { tag: b.tagName, type: b.type, disabled: b.disabled, label: b.getAttribute('aria-label'), desc };
    })()`);
    t.check(player.tag === 'BUTTON' && player.type === 'button' && !player.disabled, '오른쪽 위 프로필은 누를 수 있는 단추다', player);
    t.check(player.label === '내 정보 열기', '프로필 단추의 이름은 내 정보 열기', player.label);
    t.check(player.desc.join() === `${NICK},500 P`, '닉네임과 포인트는 단추 설명으로 읽힌다', player.desc);
    const backToMenu = async (label) => {
      await page.press('Escape');
      await page.waitFor('__qa.ui.isVisible("menu") && !__qa.ui.isVisible("mypage")', 3000, { label });
    };
    const at = await page.elementCenter('.sk-player');
    await page.mouseMove(at.x, at.y);
    await sleep(250);   // 마우스를 올리면 깔리는 판의 전환(150ms)을 기다린다
    await t.shot('menu-profile-hover');
    await page.click('.sk-player');
    await page.waitFor('__qa.ui.isVisible("mypage") && !__qa.ui.isVisible("menu")', 3000, { label: '프로필로 마이페이지' });
    t.check((await myTab(page)) === 'record', '프로필을 누르면 마이페이지가 기록 탭으로 열린다', await myTab(page));
    t.check((await textOf(page, '.sk-my-name')) === NICK, '기록 탭에 지금 닉네임이 보인다', await textOf(page, '.sk-my-name'));
    await t.shot('mypage-from-profile');
    await backToMenu('Esc로 메뉴(프로필)');
    await page.click('.sk-menu-btn--record');
    await page.waitFor('__qa.ui.isVisible("mypage") && !__qa.ui.isVisible("menu")', 3000, { label: '도감으로 마이페이지' });
    t.check((await myTab(page)) === 'codex', '도감을 누르면 지금처럼 도감 탭으로 열린다', await myTab(page));
    await backToMenu('Esc로 메뉴(도감)');
    // 다시 프로필로 열어도 기록 탭이고, 도감으로 열면 다시 도감 탭이다(앞에서 연 탭이 남지 않는다)
    await page.click('.sk-player');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '프로필로 다시 마이페이지' });
    t.check((await myTab(page)) === 'record', '도감으로 연 뒤에도 프로필은 기록 탭을 연다', await myTab(page));
    await backToMenu('Esc로 메뉴(프로필 다시)');

    t.setSection('메뉴: 프로필을 키보드로 열기');
    /** Tab을 눌러 가며 프로필 단추까지 간다. 닿으면 true */
    const tabToPlayer = async () => {
      for (let i = 0; i < 20; i++) {
        if (await page.eval(`document.activeElement === document.querySelector('.sk-player')`)) return true;
        await page.press('Tab');
      }
      return false;
    };
    await page.mouseMove(5, 300);   // 마우스를 프로필 밖으로 빼서 사진에 키보드 포커스 표시만 남긴다
    for (const [code, text, name] of [['Enter', '\r', 'Enter'], ['Space', ' ', 'Space']]) {
      t.check(await tabToPlayer(), `Tab으로 프로필 단추에 닿는다(${name} 앞)`, await page.eval('document.activeElement && document.activeElement.tagName + "." + document.activeElement.className'));
      if (code === 'Enter') await t.shot('menu-profile-focus');
      await page.press(code, { text });
      await page.waitFor('__qa.ui.isVisible("mypage") && !__qa.ui.isVisible("menu")', 3000, { label: `${name}로 마이페이지` });
      t.check((await myTab(page)) === 'record', `${name}로 열어도 기록 탭이다`, await myTab(page));
      await backToMenu(`Esc로 메뉴(${name})`);
    }
    t.errorsOk('프로필과 도감 단추');

    t.setSection('마이페이지: 이름 변경');
    await page.click('.sk-menu-btn--record');
    await page.waitFor('__qa.ui.isVisible("mypage") && !__qa.ui.isVisible("menu")', 3000, { label: '마이페이지' });
    await page.click('#sk-my-tab-record');   // 마이페이지는 열 때마다 도감 탭부터 보인다(기록 탭에 이름, 전적, 장비, 캐릭터)
    t.check((await textOf(page, '.sk-my-name')) === NICK, '지금 닉네임');
    await retype(page, '#sk-my-nick', 'a');
    await page.waitFor(`document.querySelector('#sk-my-nick-status').classList.contains('is-bad')`, 3000, { label: '잘못된 이름 표시' });
    t.check(await page.eval(`document.querySelector('.sk-my-save').disabled`), '잘못된 이름이면 저장이 꺼진다');
    await retype(page, '#sk-my-nick', NICK);
    t.check(/지금 쓰는 닉네임/.test(await textOf(page, '#sk-my-nick-status')), '같은 이름이면 안내', await textOf(page, '#sk-my-nick-status'));
    t.check(await page.eval(`document.querySelector('.sk-my-save').disabled`), '같은 이름이면 저장이 꺼진다');
    await retype(page, '#sk-my-nick', '바꾼이름');
    await page.waitFor(`!document.querySelector('.sk-my-save').disabled`, 3000, { label: '저장 켜짐' });
    await page.click('.sk-my-save');
    await page.waitFor(`document.querySelector('.sk-my-name').textContent === '바꾼이름'`, 3000, { label: '이름 바뀜' });
    t.check((await page.eval('__qa.profile().nickname')) === '바꾼이름', '프로필 닉네임');
    t.check((await page.eval('__qa.ctx.session.name')) === '바꾼이름', '플레이어 이름도 따라 바뀐다');

    t.setSection('마이페이지: 전적·장비');
    // 전적 칸만 센다. 같은 칸 모양을 빌려 쓰는 '파티 기록' 칸(.sk-my-party, ui/party-stats.js)은 따로 본다
    const stats = await page.eval(`[...document.querySelectorAll('.sk-my-stats .sk-my-stat')].filter((c) => !c.closest('.sk-my-party')).map((c) => [c.querySelector('dt').textContent, c.querySelector('dd').textContent])`);
    t.check(stats.length === 9, '전적 칸 9개', stats);
    const partyCells = await page.eval(`[...document.querySelectorAll('.sk-my-party .sk-my-stat')].map((c) => [c.querySelector('dt').textContent, c.querySelector('dd').textContent])`);
    t.check(partyCells.length === 2 && partyCells.every(([, v]) => v === '0'), '파티 기록 칸 2개(새 프로필은 0)', partyCells);
    t.check(stats.filter(([k]) => k !== 'K/D' && k !== '플레이 시간').every(([, v]) => v === '0'), '새 프로필 전적은 0', stats);
    const choiceTitles = () => page.eval(`[...document.querySelectorAll('.sk-my-equiprow')].map((r) => [...r.querySelectorAll('.sk-choice')].map((b) => b.title))`);
    const rows = await choiceTitles();
    t.check(rows.length === 3, '장비 칸 3개', rows);
    t.check(rows[0].length === 2 && rows[1].length === 1 && rows[2].length === 1, '기본 지급 무기만 고를 수 있다', rows);
    t.check((await page.eval('__qa.ctx.account.loadout.melee')) === 'ml_knife', '기본 칼은 호크빌 나이프다');
    t.check(await page.eval(`document.querySelector('.sk-my-equiprow .sk-choice[title="호크빌 나이프"]').classList.contains('is-on')`), '장착한 칸이 표시된다');
    const gearArt = await page.fn(artCells, '.sk-my-equiprow .sk-choice-ico');
    t.check(gearArt.length === 4 && allArt(gearArt), '장비 칸의 무기마다 상점과 같은 그림이 뜬다', gearArt);
    await t.shot('mypage');
    await page.fn(() => document.querySelectorAll('.sk-my-equiprow')[1].scrollIntoView({ block: 'center', behavior: 'instant' }));
    await sleep(150);
    await t.shot('mypage-gear');
    // 그림을 받지 못하면(주소가 깨졌거나 막혔을 때) 선 아이콘으로 바뀐다
    await page.fn(() => document.querySelector('.sk-my-equiprow .sk-choice-ico img.sk-wart').dispatchEvent(new Event('error')));
    const broken = (await page.fn(artCells, '.sk-my-equiprow .sk-choice-ico'))[0];
    t.check(broken.icon && !broken.art && broken.w === 0, '그림을 받지 못한 칸은 선 아이콘으로 바뀐다', broken);

    t.setSection('상점: 포인트 부족');
    // 기록 탭에는 장비 칸보다 앞에 훈장 칸의 [훈장 보기]도 있으므로 장비 칸의 [무기고로]를 누른다
    await page.clickText('.sk-mypage .sk-my-panelhead .sk-btn--sm', '무기고로');
    await page.waitFor('__qa.ui.isVisible("shop") && !__qa.ui.isVisible("mypage")', 3000, { label: '상점' });
    t.check((await textOf(page, '.sk-shop .sk-points-val')) === '500 P', '상점 포인트');
    // 코인 탭은 로그인, 결제 API(SKALA_CONFIG.api.url)가 있을 때만 보인다. 이 시험은 API가 없으므로 보이는 큰 탭은 일곱이다
    const tabs = await page.eval(`[...document.querySelectorAll('.sk-shop .sk-tab')].filter((b) => !b.hidden).map((b) => b.textContent)`);
    t.check(tabs.join() === '주무기,보조무기,근접무기,투척무기,이모트,캐릭터,훈장', '큰 탭 7개(무기 4묶음 + 이모트 + 캐릭터 + 훈장)', tabs);
    const subs = await page.eval(`[...document.querySelectorAll('.sk-shop .sk-subtab')].map((b) => b.textContent)`);
    t.check(subs.join() === '라이플,저격,SMG,샷건,기관총', '주무기의 작은 탭', subs);
    const rapid = `.sk-shop-card[aria-label="RX-9 스톰"]`;
    t.check(await page.eval(`document.querySelector('${rapid} .sk-shop-action').disabled`), '비싼 무기는 살 수 없다');
    t.check((await textOf(page, `${rapid} .sk-shop-need`)) === '300 P 더 필요해요', '모자란 포인트 표시', await textOf(page, `${rapid} .sk-shop-need`));
    t.check((await page.eval(`__qa.ctx.account.buy('ar_rapid').reason`)) === 'points', 'API도 포인트 부족으로 거절한다');
    t.check((await page.eval(`__qa.ctx.account.buy('없는무기').reason`)) === 'unknown', 'API는 없는 무기를 거절한다');
    t.check((await page.eval(`__qa.ctx.account.buy('ar_std').reason`)) === 'owned', 'API는 가진 무기를 거절한다');
    await t.shot('shop-rifle');

    t.setSection('상점: 구매와 장착');
    await page.clickText('.sk-shop .sk-tab', '보조무기');
    await page.clickText('.sk-shop .sk-subtab', '권총');
    const magnum = `.sk-shop-card[aria-label="M-44 매그넘"]`;
    t.check((await textOf(page, `${magnum} .sk-shop-action`)) === '구매 500 P', '살 수 있는 무기 버튼', await textOf(page, `${magnum} .sk-shop-action`));
    await page.click(`${magnum} .sk-shop-action`);
    await page.waitFor(`document.querySelector('.sk-shop .sk-points-val').textContent === '0 P'`, 2000, { label: '포인트 차감' });
    t.check(/샀어요/.test(await textOf(page, '.sk-shop-note')), '구매 안내', await textOf(page, '.sk-shop-note'));
    t.check((await textOf(page, `${magnum} .sk-shop-action`)) === '장착', '산 무기는 장착 버튼으로 바뀐다');
    await page.click(`${magnum} .sk-shop-action`);
    t.check((await textOf(page, `${magnum} .sk-shop-action`)) === '장착 중', '장착 표시');
    t.check(await page.eval(`document.querySelector('${magnum} .sk-shop-action').disabled`), '장착한 무기 버튼은 꺼진다');
    t.check((await page.eval('__qa.ctx.account.loadout.secondary')) === 'pt_magnum', '보조 장비가 바뀐다');
    await page.clickText('.sk-shop .sk-tab', '주무기');
    await page.clickText('.sk-shop .sk-subtab', '저격');
    t.check((await textOf(page, `.sk-shop-card[aria-label="S-3 스위프트"] .sk-shop-need`)) === '1,000 P 더 필요해요', '포인트 0에서는 다른 무기도 부족 표시', await textOf(page, `.sk-shop-card[aria-label="S-3 스위프트"] .sk-shop-need`));
    await t.shot('shop-after-buy');
    await page.click('.sk-shop .sk-btn--ghost');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지로 돌아옴' });
    await page.click('#sk-my-tab-record');   // 마이페이지는 열 때마다 도감 탭부터 보인다(기록 탭에 이름, 전적, 장비, 캐릭터)
    t.check(await page.eval(`!!document.querySelector('.sk-my-equiprow .sk-choice[title="M-44 매그넘"].is-on')`), '마이페이지에도 산 무기가 장착돼 보인다');
    t.check((await textOf(page, '.sk-mypage .sk-points-val')) === '0 P', '마이페이지 포인트');

    t.setSection('새로고침 뒤 유지');
    await page.reload();
    await readyGame(page, { screen: 'menu' });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
    const after = await page.eval('__qa.profile()');
    t.check(after.points === 0, '포인트 유지', after.points);
    t.check(after.owned.includes('pt_magnum'), '산 무기 유지', after.owned);
    t.check(after.loadout.secondary === 'pt_magnum' && after.loadout.melee === 'ml_knife', '장비 유지', after.loadout);
    t.check(after.nickname === '바꾼이름', '바꾼 이름 유지', after.nickname);
    t.check((await textOf(page, '.sk-player .sk-points-val')) === '0 P', '메뉴 포인트');
    t.errorsOk('마이페이지와 상점');

    t.setSection('쌓인 전적 표시');
    page = await openGame(t, '', {
      screen: 'menu', settings: LOW_QUALITY,
      profile: { nickname: NICK, points: 1234, createdAt: 1, stats: { kills: 10, deaths: 4, headshots: 3, halfShots: 2, knifeKills: 1, matches: 5, wins: 2, secondsPlayed: 750 }, secrets: { alley: { alley_watertower: { name: '물탱크 옥상', at: 5 } } } }
    });
    await page.click('.sk-menu-btn--record');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지' });
    await page.click('#sk-my-tab-record');   // 마이페이지는 열 때마다 도감 탭부터 보인다(기록 탭에 이름, 전적, 장비, 캐릭터)
    const grid = await page.eval(`Object.fromEntries([...document.querySelectorAll('.sk-my-stats .sk-my-stat')].filter((c) => !c.closest('.sk-my-party')).map((c) => [c.querySelector('dt').textContent, c.querySelector('dd').textContent]))`);
    t.check(grid['킬'] === '10' && grid['데스'] === '4' && grid['K/D'] === '2.50' && grid['헤드샷'] === '3' && grid['반샷'] === '2' && grid['칼 킬'] === '1' && grid['경기'] === '5' && grid['승'] === '2', '전적 값', grid);
    t.check(/12분 30초/.test(grid['플레이 시간']), '플레이 시간', grid['플레이 시간']);
    t.check((await textOf(page, '.sk-mypage .sk-points-val')) === '1,234 P', '천 단위 포인트', await textOf(page, '.sk-mypage .sk-points-val'));
    t.check(/찾은 비밀 스팟 1곳/.test(await page.eval(`document.querySelector('.sk-mypage').textContent`)), '찾은 비밀 스팟 수');
    t.check(/물탱크 옥상/.test(await textOf(page, '.sk-my-secrets')), '찾은 비밀 스팟 이름');
    const secretCounts = await page.eval(`Object.fromEntries([...document.querySelectorAll('.sk-my-secret')].map((r) => [r.querySelector('b').textContent, r.querySelector('.sk-my-secretcount').textContent]))`);
    t.check(secretCounts['항구 골목'] === '1 / 1', '맵별 비밀 스팟 수', secretCounts);
    await t.shot('mypage-stats');
    await page.press('Escape');
    await page.waitFor('__qa.ui.isVisible("menu")', 3000, { label: 'Esc로 메뉴' });

    t.setSection('데이터 초기화');
    await page.click('.sk-menu-btn--record');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지' });
    await page.click('#sk-my-tab-record');   // 마이페이지는 열 때마다 도감 탭부터 보인다(기록 탭에 이름, 전적, 장비, 캐릭터)
    await page.click('.sk-my-resetbtn');
    await page.waitFor(`!document.querySelector('.sk-mypage .sk-my-resetbox').hidden`, 2000, { label: '확인 상자' });
    await page.clickText('.sk-mypage .sk-my-resetbox .sk-btn', '취소');
    t.check((await page.eval('__qa.profile().points')) === 1234, '취소하면 그대로다');
    await page.click('.sk-my-resetbtn');
    await page.clickText('.sk-mypage .sk-my-resetbox .sk-btn', '네, 지워요');
    await page.waitFor('__qa.ui.isVisible("menu") && __qa.ui.isVisible("nickname")', 3000, { label: '초기화하면 메뉴와 게이트' });
    const wiped = await page.eval('__qa.profile()');
    t.check(wiped.nickname === '' && wiped.points === 500 && wiped.stats.kills === 0 && Object.keys(wiped.secrets).length === 0, '프로필이 처음으로 돌아간다', wiped);
    await page.fn(() => { const el = document.querySelector('#sk-gate-nick'); el.focus(); el.select(); });
    await page.type('새손님');
    await page.waitFor(`!document.querySelector('.sk-nick-submit').disabled`, 3000, { label: '새 이름' });
    await page.click('.sk-nick-submit');
    await page.waitFor('!__qa.ui.isVisible("nickname")', 3000, { label: '게이트 닫힘' });
    t.check((await textOf(page, '.sk-name-text')) === '새손님', '새 닉네임으로 메뉴가 그려진다');

    t.setSection('설정과 조작법 창');
    await page.clickText('.sk-menu-btn--sub', '설정');
    await page.waitFor(`!document.querySelector('.sk-menu .sk-modal').hidden`, 2000, { label: '설정 창' });
    await t.shot('settings');
    await page.press('Escape');
    await page.waitFor(`document.querySelector('.sk-menu .sk-modal').hidden`, 2000, { label: '설정 창 닫힘' });
    await page.clickText('.sk-menu-btn--sub', '조작법');
    await page.waitFor(`!document.querySelector('.sk-menu .sk-modal').hidden`, 2000, { label: '조작법 창' });
    await t.shot('controls');
    await page.press('Escape');
    await page.waitFor(`document.querySelector('.sk-menu .sk-modal').hidden`, 2000, { label: '조작법 창 닫힘' });
    t.check(await page.eval('__qa.ui.isVisible("menu")'), 'Esc로 창만 닫히고 메뉴는 남는다');
    t.errorsOk('설정·조작법');

    t.setSection('상점: 투척무기(연막탄·섬광탄)');
    page = await openGame(t, '', { profile: { nickname: NICK, points: 1000, createdAt: 1 }, settings: LOW_QUALITY, screen: 'menu' });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
    await page.clickText('.sk-menu-btn--sub', '무기고');
    await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '상점' });
    await page.clickText('.sk-shop .sk-tab', '투척무기');
    const throwCard = (name) => `.sk-shop-card[aria-label="${name}"]`;
    const throwNames = await page.eval(`[...document.querySelectorAll('.sk-shop-grid .sk-shop-card')].map((c) => c.getAttribute('aria-label'))`);
    t.check(throwNames.join() === '수류탄,M-7 연막탄,FL-9 섬광탄', '투척무기 · 수류탄 탭에 수류탄·연막탄·섬광탄', throwNames);
    t.check((await textOf(page, `${throwCard('M-7 연막탄')} .sk-shop-action`)) === '구매 300 P', '연막탄 300 P');
    t.check((await textOf(page, `${throwCard('FL-9 섬광탄')} .sk-shop-action`)) === '구매 400 P', '섬광탄 400 P');
    t.check(await page.eval(`document.querySelector('${throwCard('수류탄')} .sk-shop-action').hidden`), '기본 수류탄은 장착 중이라 버튼이 없다');
    await t.shot('shop-throwables');
    await page.click(`${throwCard('M-7 연막탄')} .sk-shop-action`);
    await page.waitFor(`document.querySelector('.sk-shop .sk-points-val').textContent === '700 P'`, 2000, { label: '연막탄 구매' });
    t.check((await textOf(page, `${throwCard('M-7 연막탄')} .sk-shop-action`)) === '장착', '산 연막탄은 장착 버튼');
    await page.click(`${throwCard('M-7 연막탄')} .sk-shop-action`);
    await page.waitFor(`__qa.ctx.account.loadout.grenade === 'gr_smoke'`, 2000, { label: '연막탄 장착' });
    t.check((await textOf(page, `${throwCard('수류탄')} .sk-shop-action`)) === '장착', '기본 수류탄으로 되돌리는 장착 버튼이 보인다');
    await t.shot('shop-throwables-equipped');
    await page.click(`${throwCard('수류탄')} .sk-shop-action`);
    await page.waitFor(`__qa.ctx.account.loadout.grenade === 'gr_frag'`, 2000, { label: '수류탄으로 되돌림' });
    await page.click('.sk-shop .sk-btn--ghost');
    t.errorsOk('투척무기 상점');

    t.setSection('연습장 기본 출격');
    // 무기 선택 화면을 12초로 늘린다(&loadout은 시험용). 기본 5초로는 느린 PC에서 그림을 재고 사진을 찍기 전에 닫힌다
    page = await openGame(t, 'loadout=12', { profile: { nickname: NICK, points: 500, createdAt: 1 }, settings: LOW_QUALITY, screen: 'menu', width: 640, height: 360 });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
    await startPractice(page);
    await waitRun(page);
    const quick = await page.eval(`(() => { const o = __qa.run.opts; return { mapId: o.mapId, mode: o.mode, ruleset: o.ruleset, bots: o.ffaBots, difficulty: o.difficulty, n: __qa.run.bots.length, menu: __qa.ui.isVisible('menu'), hud: __qa.ui.isVisible('hud') }; })()`);
    t.check(quick.mapId === 'alley' && quick.mode === 'ffa' && quick.ruleset === 'classic' && quick.n === 5, '연습장 기본값(항구 골목·개인전·봇 5)', quick);
    t.check(!quick.menu && quick.hud, '메뉴가 닫히고 HUD가 뜬다', quick);
    await page.waitFor('__qa.ui.isVisible("loadout")', 5000, { label: '무기 선택 화면' });
    // 카드와 빠른 교체 줄을 한 번에 잰다(시간이 다 되면 화면이 닫힌다). 문서 순서 = 카드 둘, 그다음 교체 줄 셋
    const loArt = await page.fn(artCells, '.sk-lo-card .sk-lo-ico, .sk-lo-extra .sk-choice-ico');
    const cardArt = loArt.slice(0, 2), swapArt = loArt.slice(2);
    t.check(cardArt.length === 2 && allArt(cardArt), '무기 선택 카드마다 상점과 같은 그림이 뜬다', cardArt);
    t.check(swapArt.length === 3 && allArt(swapArt), '빠른 교체 줄(보조·근접·투척)에도 무기 그림이 뜬다', swapArt);
    t.check(await page.eval('__qa.ui.isVisible("loadout")'), '사진을 찍을 때까지 무기 선택 화면이 떠 있다');
    await t.shot('quick-start-loadout');
    // 뒤 구역이 이 페이지에서 여는 경기는 기본 대기 시간(5초)으로 돌게 주소에서 시험용 값을 뺀다
    await page.eval(`history.replaceState(null, '', location.pathname + '?debug=1')`);
    await page.waitFor('__qa.run.phase === "live"', 25000, { label: 'live 단계' });
    await sleep(300);
    await t.shot('quick-start-live');
    await leaveToMenu(t, page);
    t.check((await page.eval('__qa.profile().stats.matches')) === 0, '중간에 나가면 전적을 남기지 않는다');
    t.errorsOk('연습장 기본 출격');

    t.setSection('연습장 설정 시트');
    await page.clickText('.sk-menu-btn', '연습장');
    await page.waitFor('!!document.querySelector(".sk-sheet")', 3000, { label: '설정 시트' });
    await page.waitFor('document.querySelectorAll(".sk-mapcards .sk-mapcard").length > 0', 3000, { label: '맵 카드' });
    const seg = (label) => `.sk-seg[aria-label="${label}"] .sk-seg-btn`;
    for (const id of RULESET_IDS) {
      await page.clickText(seg('규칙'), RULESETS[id].name);
      const want = mapsForRuleset(id).map((m) => m.name);
      const got = await page.eval(`[...document.querySelectorAll('.sk-mapcards .sk-mapcard-name')].map((n) => n.textContent)`);
      t.check(JSON.stringify(got) === JSON.stringify(want), `${id}: 고를 수 있는 맵 목록`, { got, want });
      for (const m of mapsForRuleset(id)) t.check(MAPS[m.id] && (MAPS[m.id].rulesets || ['classic', 'sniper']).includes(id), `${id}: ${m.id}의 rulesets가 맞다`);
      const on = await page.eval(`[...document.querySelectorAll('.sk-mapcards .sk-mapcard.is-on .sk-mapcard-name')].map((n) => n.textContent)`);
      t.check(on.length === 1 && want.includes(on[0]), `${id}: 고른 맵이 하나이고 목록 안에 있다`, on);
      t.check(on[0] === want[0], `${id}: 규칙을 고르면 그 규칙의 첫 맵(칼전은 좁은 칼전 맵)이 골라진다`, { on, first: want[0] });
      t.check(new RegExp(RULESETS[id].desc).test(await textOf(page, '.sk-sheet .sk-field-hint')), `${id}: 규칙 설명`);
    }
    await t.shot('practice-sheet');
    // 좁은 개인전 맵 넷(공터·운동장·노래방·한옥)의 카드: 미니맵 약도(없으면 아이콘)가 그려져 있는지 보고 사진으로 남긴다
    await page.clickText(seg('규칙'), RULESETS.classic.name);
    const smallNames = ['lot', 'schoolyard', 'karaoke', 'hanok'].map((id) => MAPS[id].name);
    const smallCards = (scrollTo) => page.fn(({ names, scrollTo: to }) => {
      const cards = [...document.querySelectorAll('.sk-mapcards .sk-mapcard')];
      const pick = (name) => cards.find((c) => c.querySelector('.sk-mapcard-name').textContent === name);
      const top = pick(to);
      if (top) top.scrollIntoView({ block: 'start' });
      return names.map((name) => { const c = pick(name); return { name, found: !!c, shapes: c ? c.querySelectorAll('.sk-mapsketch *, .sk-mapico *').length : 0, tag: c && c.querySelector('.sk-mapcard-tag') ? c.querySelector('.sk-mapcard-tag').textContent : '' }; });
    }, { names: smallNames, scrollTo });
    const small = await smallCards(smallNames[0]);
    t.check(small.every((c) => c.found && c.shapes > 0 && c.tag === '좁은 맵'), '좁은 개인전 맵 넷의 카드에 약도와 꼬리표가 있다', small);
    await sleep(150);
    await t.shot('practice-sheet-small-maps-1');
    await smallCards(smallNames[3]);
    await sleep(150);
    await t.shot('practice-sheet-small-maps-2');
    await page.clickText(seg('규칙'), RULESETS.knife.name);
    await page.clickText(seg('모드'), '팀전');
    const teamCounts = await page.eval(`[...document.querySelectorAll('.sk-seg[aria-label="인원"] .sk-seg-btn')].map((b) => b.textContent)`);
    t.check(teamCounts.join() === '1 vs 1,2 vs 2,3 vs 3,4 vs 4', '팀전 인원 선택', teamCounts);
    await page.clickText(seg('모드'), '개인전');
    const ffaCounts = await page.eval(`[...document.querySelectorAll('.sk-seg[aria-label="인원"] .sk-seg-btn')].length`);
    t.check(ffaCounts === 7, '개인전 봇 수 선택 7칸', ffaCounts);
    // 폭파 미션: 규칙은 클래식만, 맵은 미션 칸이 있는 맵만
    await page.clickText(seg('모드'), '폭파 미션');
    const bombSheet = await page.eval(`({
      rules: [...document.querySelectorAll('.sk-seg[aria-label="규칙"] .sk-seg-btn')].map((b) => b.textContent),
      maps: [...document.querySelectorAll('.sk-mapcards .sk-mapcard-name')].map((n) => n.textContent),
      counts: [...document.querySelectorAll('.sk-seg[aria-label="인원"] .sk-seg-btn')].length,
      hint: [...document.querySelectorAll('.sk-sheet .sk-field-hint')].map((n) => n.textContent).join(' | ')
    })`);
    const missionNames = MAP_LIST.filter((m) => m.mission && !m.test).map((m) => m.name);
    t.check(bombSheet.rules.join() === RULESETS.classic.name, '폭파 미션은 클래식 규칙만', bombSheet.rules);
    t.check(missionNames.length > 0 && JSON.stringify(bombSheet.maps) === JSON.stringify(missionNames), '폭파 미션은 미션 맵만', { got: bombSheet.maps, want: missionNames });
    t.check(bombSheet.counts === 4 && /클래식 규칙만/.test(bombSheet.hint) && /폭탄/.test(bombSheet.hint), '폭파 미션 인원(팀당)과 안내', bombSheet);
    await t.shot('practice-sheet-bomb');
    await page.clickText(seg('모드'), '팀전');
    await page.clickText(seg('인원'), '1 vs 1');
    await page.clickText(seg('난이도'), '쉬움');
    await page.clickText('.sk-mapcards .sk-mapcard', '벚꽃 도장');
    await page.clickText('.sk-sheet-foot .sk-btn', '취소');
    await page.waitFor('!document.querySelector(".sk-sheet")', 2000, { label: '시트 닫힘' });
    t.check(await page.eval('__qa.ctx.screen === "menu"'), '취소하면 메뉴에 남는다');

    await page.clickText('.sk-menu-btn', '연습장');
    await page.waitFor('!!document.querySelector(".sk-sheet")', 3000, { label: '설정 시트' });
    await page.clickText(seg('규칙'), RULESETS.knife.name);
    await page.clickText(seg('모드'), '팀전');
    await page.clickText(seg('인원'), '1 vs 1');
    await page.clickText(seg('난이도'), '쉬움');
    await page.clickText('.sk-mapcards .sk-mapcard', '벚꽃 도장');
    await page.clickText('.sk-sheet-foot .sk-btn', '출격');
    await waitRun(page);
    const started = await page.eval(`(() => { const o = __qa.run.opts; return { mapId: o.mapId, mode: o.mode, ruleset: o.ruleset, size: o.size, difficulty: o.difficulty, n: __qa.run.bots.length, world: __qa.world.ruleset, slots: __qa.arsenal.getAllowedSlots() }; })()`);
    t.check(started.mapId === 'dojo' && started.mode === 'team' && started.ruleset === 'knife' && started.size === 1 && started.difficulty === 'easy' && started.n === 1, '시트에서 고른 대로 시작한다', started);
    t.check(started.world === 'knife' && started.slots.join() === '3', '칼전은 칼 슬롯만 쓴다', started);
    await page.waitFor('__qa.run.phase === "live"', 15000, { label: 'live 단계' });
    await leaveToMenu(t, page);
    await startPractice(page);
    await waitRun(page);
    const again = await page.eval(`(() => { const o = __qa.run.opts; return { mapId: o.mapId, mode: o.mode, ruleset: o.ruleset, size: o.size, difficulty: o.difficulty, n: __qa.run.bots.length }; })()`);
    t.check(again.mapId === 'dojo' && again.mode === 'team' && again.ruleset === 'knife' && again.size === 1 && again.n === 1, '연습장 시트가 지난 설정을 기억한다', again);
    await page.waitFor('__qa.run.phase === "live"', 15000, { label: 'live 단계' });
    await leaveToMenu(t, page);
    // 칼전에서 폭파 미션으로 출격해도(출격은 클래식) 저장하는 규칙은 칼전이다: 다시 열어 팀전으로 바꾸면 칼전과 칼전 맵이 그대로다
    await page.clickText('.sk-menu-btn', '연습장');
    await page.waitFor('!!document.querySelector(".sk-sheet")', 3000, { label: '설정 시트' });
    await page.clickText(seg('모드'), '폭파 미션');
    await page.clickText('.sk-sheet-foot .sk-btn', '출격');
    await waitRun(page);
    const bombRun = await page.eval(`(() => { const o = __qa.run.opts; return { mode: o.mode, ruleset: o.ruleset, mapId: o.mapId }; })()`);
    t.check(bombRun.mode === 'bomb' && bombRun.ruleset === 'classic' && bombRun.mapId === 'relay', '폭파 미션은 클래식 · 미션 맵으로 출격한다', bombRun);
    await page.waitFor('__qa.run.phase === "live"', 30000, { label: '폭파 미션 live' });
    await leaveToMenu(t, page);
    await page.clickText('.sk-menu-btn', '연습장');
    await page.waitFor('!!document.querySelector(".sk-sheet")', 3000, { label: '설정 시트' });
    const onRule = () => page.eval(`[...document.querySelectorAll('.sk-seg[aria-label="규칙"] .sk-seg-btn.is-on')].map((b) => b.textContent).join()`);
    t.check((await onRule()) === RULESETS.classic.name, '폭파 미션으로 다시 열면 클래식만', await onRule());
    await page.clickText(seg('모드'), '팀전');
    t.check((await onRule()) === RULESETS.knife.name, '폭파 미션으로 출격한 뒤에도 팀전으로 바꾸면 전 규칙(칼전)이 돌아온다', await onRule());
    await page.clickText('.sk-mapcards .sk-mapcard', '벚꽃 도장');
    await page.clickText('.sk-sheet-foot .sk-btn', '취소');
    await page.waitFor('!document.querySelector(".sk-sheet")', 2000, { label: '시트 닫힘' });
    t.errorsOk('연습장 시트');

    t.setSection('상점: 이모트 휠');
    page = await openGame(t, '', { profile: { nickname: NICK, points: 1000, createdAt: 1 }, settings: LOW_QUALITY, screen: 'menu' });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
    await page.clickText('.sk-menu-btn--sub', '무기고');
    await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '상점' });
    await page.clickText('.sk-shop .sk-tab', '이모트');
    const emo = (id) => `.sk-emo-card[aria-label="${id}"]`;
    const chipNames = () => page.eval(`[...document.querySelectorAll('.sk-emo-slot .sk-emo-slot-name')].map((n) => n.textContent)`);
    const first = await chipNames();
    t.check(first.join() === '작전 성공,무전 확인,수신호,몸풀기,제자리 행진,경례,손 흔들기,환호 박수', '처음 휠 8칸', first);
    t.check((await page.eval(`document.querySelectorAll('.sk-emo-card').length`)) === EMOTES.length, `이모트 카드 ${EMOTES.length}장`);
    for (const name of ['작전 성공', '무전 확인', '수신호']) {
      t.check(await page.eval(`!!document.querySelector('${emo(name)} .sk-emo-free')`), `${name}: 기본 지급 표시`);
    }
    t.check((await textOf(page, `${emo('쌍안경 정찰')} .sk-shop-action`)) === '구매 600 P', '쌍안경 정찰 600 P', await textOf(page, `${emo('쌍안경 정찰')} .sk-shop-action`));
    t.check((await textOf(page, `${emo('깃발 흔들기')} .sk-shop-action`)) === '구매 400 P', '깃발 흔들기 400 P');
    await page.click(`${emo('깃발 흔들기')} .sk-shop-action`);
    await page.waitFor(`document.querySelector('.sk-shop .sk-points-val').textContent === '600 P'`, 2000, { label: '깃발 흔들기 구매' });
    t.check((await textOf(page, `${emo('깃발 흔들기')} .sk-shop-action`)) === '1번 칸에 넣기', '산 이모트는 고른 칸에 넣는 버튼', await textOf(page, `${emo('깃발 흔들기')} .sk-shop-action`));
    t.check((await textOf(page, `${emo('쌍안경 정찰')} .sk-shop-need`)) === '', '600 P 남으면 쌍안경 정찰도 살 수 있다');
    await page.clickText('.sk-emo-slot', '경례');
    t.check(await page.eval(`document.querySelectorAll('.sk-emo-slot')[5].classList.contains('is-on')`), '6번 칸을 고른다');
    t.check((await textOf(page, `${emo('깃발 흔들기')} .sk-shop-action`)) === '6번 칸에 넣기', '버튼이 고른 칸을 따른다');
    await page.click(`${emo('깃발 흔들기')} .sk-shop-action`);
    t.check((await chipNames())[5] === '깃발 흔들기', '6번 칸이 깃발 흔들기로 바뀐다', await chipNames());
    t.check((await textOf(page, `${emo('깃발 흔들기')} .sk-shop-state`)) === '휠 6번', '카드에 휠 칸 표시');
    t.check((await textOf(page, `${emo('경례')} .sk-shop-state`)) === '보유', '빠진 이모트는 보유로 남는다');
    await page.click('.sk-emo-slot');
    await page.click(`${emo('환호 박수')} .sk-shop-action`);
    const swapped = await page.eval('__qa.profile().loadout.emotes');
    t.check(swapped[0] === 'cheer' && swapped[7] === 'takeL' && swapped[5] === 'selfie', '이미 휠에 있는 이모트는 칸을 맞바꾼다', swapped);
    t.check(/바꿨어요/.test(await textOf(page, '.sk-shop-note')), '맞바꿈 안내', await textOf(page, '.sk-shop-note'));
    await t.shot('shop-emotes');

    // 미리 듣기: 합성음 루프가 2D로 나온다(오디오는 상점에 오면서 누른 클릭으로 켜졌다)
    const playingNow = () => page.eval('__qa.world.internals.audio.getStats().emotePlaying');
    await page.click(`${emo('작전 성공')} .sk-emo-preview`);
    await page.waitFor(`__qa.world.internals.audio.getStats().emotePlaying.includes('takeL') && __qa.world.internals.audio.getStats().emoteVoices2d >= 1`, 5000, { label: '작전 성공 미리 듣기' }).catch(() => {});
    t.check((await playingNow()).includes('takeL'), '상점에서 작전 성공을 들을 수 있다', await playingNow());
    await page.click(`${emo('깃발 흔들기')} .sk-emo-preview`);
    await page.waitFor(`__qa.world.internals.audio.getStats().emotePlaying.join() === 'selfie'`, 5000, { label: '깃발 흔들기 미리 듣기' }).catch(() => {});
    t.check((await playingNow()).join() === 'selfie', '다른 이모트를 누르면 앞의 미리 듣기는 멈추고 새 것이 나온다', await playingNow());
    await page.click('.sk-shop .sk-btn--ghost');
    await page.waitFor('__qa.ui.isVisible("menu")', 3000, { label: '메뉴로 돌아옴' });
    await page.waitFor('__qa.world.internals.audio.getStats().emoteVoices2d === 0', 3000, { label: '상점을 나가면 미리 듣기가 멈춘다' });

    // 경기 휠이 장착한 순서를 따른다
    await page.reload();
    await readyGame(page, { screen: 'menu' });
    t.check((await page.eval('__qa.profile().loadout.emotes'))[0] === 'cheer', '새로고침 뒤에도 휠 유지');
    await startPractice(page);
    await waitRun(page);
    await page.waitFor('__qa.run.phase === "live" && !__qa.ui.isVisible("loadout")', 20000, { label: 'live 단계' });
    await lockPointer(page);
    t.check((await page.eval('__qa.ctx.input.emoteWheelIds')).join() === swapped.join(), '입력의 휠 = 계정 휠', await page.eval('__qa.ctx.input.emoteWheelIds'));
    await page.mouseMove(400, 225);
    await waitTicks(page, 3);
    await page.key('KeyB', 'down');
    await page.waitFor('__qa.ui.isVisible("emotes")', 2000, { label: 'B 이모트 휠' });
    await page.mouseMove(400, 125);
    await page.waitFor('__qa.ctx.input.emoteWheel.selected === 0', 3000, { label: '12시 칸 강조' });
    await waitTicks(page, 3);
    t.check((await page.eval(`__qa.text('.sk-emo-hub-name')`)) === '환호 박수', '휠 1번 칸이 장착한 이모트다', await page.eval(`__qa.text('.sk-emo-hub-name')`));
    await page.key('KeyB', 'up');
    await page.waitFor('__qa.ctx.player.state.emoteId === "cheer"', 2000, { label: '고른 이모트 시작' });
    await leaveToMenu(t, page);
    t.errorsOk('이모트 휠');

    t.setSection('상점: 캐릭터');
    page = await openGame(t, '', { profile: { nickname: NICK, points: 1000, createdAt: 1 }, settings: LOW_QUALITY, screen: 'menu' });
    await page.waitFor('__qa.ui.isVisible("menu")', 5000, { label: '메뉴' });
    t.check((await page.eval('__qa.ctx.account.avatar')) === DEFAULT_AVATAR, '처음에는 기본 캐릭터');
    await page.clickText('.sk-menu-btn--sub', '무기고');
    await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '상점' });
    await page.clickText('.sk-shop .sk-tab', '캐릭터');
    const av = (name) => `.sk-av-card[aria-label="${name}"]`;
    const avAction = (name) => textOf(page, `${av(name)} .sk-shop-action`);
    t.check((await page.eval(`document.querySelectorAll('.sk-av-card').length`)) === AVATARS.length, `캐릭터 카드 ${AVATARS.length}장`);
    await page.waitFor(`document.querySelectorAll('.sk-av-card .sk-av-img:not([hidden])').length === ${AVATARS.length}`, 8000, { label: '초상' })
      .then(() => t.check(true, '초상을 그린다'), () => t.check(false, '초상을 그린다', '8초 안에 그림이 나오지 않았다'));
    const def = AVATARS.find((a) => a.id === DEFAULT_AVATAR);
    t.check(await page.eval(`!!document.querySelector('${av(def.name)} .sk-emo-free')`), '기본 캐릭터에 기본 표시');
    t.check((await avAction(def.name)) === '장착 중', '기본 캐릭터는 장착 중', await avAction(def.name));
    for (const a of AVATARS.filter((x) => x.price)) {
      // 코인 전용 캐릭터는 포인트 값 대신 코인 값(포인트 값의 1/10)을 보인다
      const want = a.coinOnly ? `코인 ${Math.ceil(a.price / 10).toLocaleString('ko-KR')}개` : `${a.price.toLocaleString('ko-KR')} P`;
      t.check((await textOf(page, `${av(a.name)} .sk-shop-state`)) === want, `${a.name} 가격 ${want}`, await textOf(page, `${av(a.name)} .sk-shop-state`));
    }
    const heavy = AVATARS.find((a) => a.id === 'av_heavy');
    t.check(await page.eval(`document.querySelector('${av(heavy.name)} .sk-shop-action').disabled`), '비싼 캐릭터는 살 수 없다');
    t.check((await textOf(page, `${av(heavy.name)} .sk-shop-need`)) === `${(heavy.price - 1000).toLocaleString('ko-KR')} P 더 필요해요`, '모자란 포인트', await textOf(page, `${av(heavy.name)} .sk-shop-need`));
    t.check((await page.eval(`__qa.ctx.account.equipAvatar('av_scout').reason`)) === 'unowned', 'API는 사지 않은 캐릭터 장착을 거절한다');
    await t.shot('shop-avatars');
    const scout = AVATARS.find((a) => a.id === 'av_scout');
    await page.click(`${av(scout.name)} .sk-shop-action`);
    await page.waitFor(`document.querySelector('.sk-shop .sk-points-val').textContent === '${(1000 - scout.price).toLocaleString('ko-KR')} P'`, 2000, { label: '캐릭터 구매' });
    t.check(/샀어요/.test(await textOf(page, '.sk-shop-note')), '구매 안내', await textOf(page, '.sk-shop-note'));
    t.check((await avAction(scout.name)) === '장착', '산 캐릭터는 장착 버튼', await avAction(scout.name));
    t.check((await page.eval('__qa.ctx.account.avatar')) === DEFAULT_AVATAR, '사기만 하면 아직 기본 캐릭터');
    await page.click(`${av(scout.name)} .sk-shop-action`);
    t.check((await avAction(scout.name)) === '장착 중', '장착 표시');
    t.check((await avAction(def.name)) === '장착', '전에 입던 캐릭터는 다시 장착 버튼');
    t.check((await page.eval('__qa.ctx.account.avatar')) === 'av_scout', '계정 장비가 바뀐다');
    t.check(/정찰병/.test(await textOf(page, '.sk-av-now')), '지금 캐릭터 표시', await textOf(page, '.sk-av-now'));
    await t.shot('shop-avatars-equipped');
    await page.click('.sk-shop .sk-btn--ghost');
    await page.waitFor('__qa.ui.isVisible("menu")', 3000, { label: '메뉴로' });

    await page.click('.sk-menu-btn--record');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지' });
    await page.click('#sk-my-tab-record');   // 마이페이지는 열 때마다 도감 탭부터 보인다(기록 탭에 이름, 전적, 장비, 캐릭터)
    t.check((await textOf(page, '.sk-my-avname')) === scout.name, '마이페이지에 지금 캐릭터', await textOf(page, '.sk-my-avname'));
    t.check(await page.eval(`!document.querySelector('.sk-my-avatar .sk-av-img').hidden`), '마이페이지 초상');
    const avChoices = await page.eval(`[...document.querySelectorAll('.sk-my-avchoices .sk-choice')].map((b) => [b.title, b.classList.contains('is-on')])`);
    t.check(JSON.stringify(avChoices) === JSON.stringify([[def.name, false], [scout.name, true]]), '가진 캐릭터만 고를 수 있고 지금 것이 켜져 있다', avChoices);
    await page.click(`.sk-my-avchoices .sk-choice[title="${def.name}"]`);
    t.check((await page.eval('__qa.ctx.account.avatar')) === DEFAULT_AVATAR && (await textOf(page, '.sk-my-avname')) === def.name, '마이페이지에서 바꿔 입는다');
    await page.click(`.sk-my-avchoices .sk-choice[title="${scout.name}"]`);
    await t.shot('mypage-avatar');
    await page.click('.sk-my-avatar .sk-my-panelhead .sk-btn--sm');
    await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '캐릭터 상점으로' });
    t.check((await textOf(page, '.sk-shop .sk-tab.is-on')) === '캐릭터', '마이페이지의 캐릭터 상점 버튼은 캐릭터 탭을 연다', await textOf(page, '.sk-shop .sk-tab.is-on'));
    await page.click('.sk-shop .sk-btn--ghost');
    await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지로' });
    await page.click('#sk-my-tab-record');   // 마이페이지는 열 때마다 도감 탭부터 보인다(기록 탭에 이름, 전적, 장비, 캐릭터)
    await page.press('Escape');
    await page.waitFor('__qa.ui.isVisible("menu")', 3000, { label: '메뉴로' });
    await page.clickText('.sk-menu-btn--sub', '무기고');
    await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '메뉴에서 상점' });
    t.check((await textOf(page, '.sk-shop .sk-tab.is-on')) === '캐릭터', '메뉴에서 다시 열면 보던 탭 그대로', await textOf(page, '.sk-shop .sk-tab.is-on'));
    await page.click('.sk-shop .sk-btn--ghost');

    await page.reload();
    await readyGame(page, { screen: 'menu' });
    const kept = await page.eval('__qa.profile()');
    t.check(kept.loadout.avatar === 'av_scout' && kept.owned.includes('av_scout') && kept.points === 1000 - scout.price, '새로고침 뒤에도 산 캐릭터·장착·포인트 유지', { avatar: kept.loadout.avatar, points: kept.points });
    t.errorsOk('상점 캐릭터');

    t.setSection('연습장: 봇 캐릭터와 내 몸');
    await startPractice(page);
    await waitRun(page);
    // 다른 QA가 함께 돌아 틱이 느려도 무기 고르기 5초가 지나가게 넉넉히 기다린다
    await page.waitFor('__qa.run.phase === "live" && !__qa.ui.isVisible("loadout")', 45000, { label: 'live 단계' });
    const botAvatars = await page.eval(`__qa.run.bots.map((b) => { const a = __qa.ctx.avatars.get(b.id); return a ? a.avatarId : null; })`);
    t.check(botAvatars.every((id) => AVATAR_IDS.includes(id)) && new Set(botAvatars).size >= Math.min(4, botAvatars.length), '봇은 캐릭터를 섞어 쓴다', botAvatars);
    await lockPointer(page);
    await waitTicks(page, 3);
    const emoteStart = await page.eval(`__qa.ctx.player.startEmote('wave')`);
    t.check(emoteStart && emoteStart.ok, '이모트 시작', emoteStart);
    await page.waitFor('!!__qa.ctx.avatars.localBody && __qa.ctx.avatars.localBody.visible', 3000, { label: '3인칭 내 몸' }).catch(() => {});
    t.check((await page.eval('__qa.ctx.avatars.localBody && __qa.ctx.avatars.localBody.avatarId')) === 'av_scout', '3인칭 이모트의 내 몸은 장착한 캐릭터다');
    await sleep(500);
    await t.shot('avatar-local-emote');
    await leaveToMenu(t, page);
    t.errorsOk('연습장 캐릭터');
  }
};
