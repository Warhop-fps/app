/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 무기고 훈장 탭과 마이페이지 훈장 칸. 전적·특별 훈장이 있는 프로필로 마이페이지 기록 탭의 '[칭호] 닉네임'과 대표 훈장 그림을 보고,
 *          '훈장 보기'로 무기고 훈장 탭을 연 뒤 카드 수·획득 수·칭호 장착·대표 훈장 3개 상한(이유 한 줄)을 진짜 클릭으로 검사하고 사진을 남긴다.
 *          그림 하나에 오류를 일으켜 대신 자리(등급 색 원)도 찍는다. --filter en이면 영어 화면만 본다.
 */
import { MEDALS, medalProgress } from '../../../js/account/titles.js';
import { LOW_QUALITY, openGame, richProfile, sleep } from '../kit.mjs';

const STATS = { matches: 140, kills: 1250, wins: 14, knifeKills: 30, headshots: 160, zombieKills: 2600, zombieBest: 34, zombieRuns: 12, secondsPlayed: 41000 };
const PROFILE = richProfile({ stats: STATS, honors: ['endless120'], loadout: { title: 'elite', medals: ['endless120', 'elite'] } });
const EARNED = medalProgress(STATS, ['endless120']).filter((r) => r.unlocked).length;

const text = (page, sel) => page.eval(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
const scrollTo = async (page, sel) => {
  await page.eval(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'start', behavior: 'instant' })`);
  await sleep(250);
};

async function korean(t) {
  t.setSection('마이페이지 훈장 칸');
  const page = await openGame(t, '', { profile: PROFILE, settings: LOW_QUALITY, screen: 'menu', width: 1280, height: 720 });
  await page.click('.sk-menu-btn--record');
  await page.waitFor('__qa.ui.isVisible("mypage")', 3000, { label: '마이페이지' });
  await page.click('#sk-my-tab-record');
  const plate = await text(page, '.sk-my-medals .sk-medal-nameplate');
  t.check(/^\[정예 요원\] /.test(plate), '마이페이지에 [칭호] 닉네임', plate);
  t.check((await text(page, '.sk-mypage .sk-medal-tag')) === '[정예 요원]', '머리 줄 이름 앞에 [칭호]');
  t.check((await page.eval(`document.querySelectorAll('.sk-my-medalrow .sk-medal-thumb').length`)) === 2, '대표 훈장 그림 2개');
  await sleep(400);
  await t.shot('medals-mypage');

  t.setSection('무기고 훈장 탭');
  await page.click('.sk-my-medals .sk-my-panelhead .sk-btn--sm');
  await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '무기고' });
  t.check((await text(page, '.sk-shop .sk-tab.is-on')) === '훈장', '훈장 탭이 바로 열린다', await text(page, '.sk-shop .sk-tab.is-on'));
  t.check((await page.eval(`document.querySelectorAll('.sk-medal-card').length`)) === MEDALS.length, `훈장 카드 ${MEDALS.length}장`);
  t.check((await text(page, '.sk-medal-box .sk-medal-count')) === `획득 ${EARNED} / ${MEDALS.length}`, '획득 수', await text(page, '.sk-medal-box .sk-medal-count'));
  await page.waitFor(`[...document.querySelectorAll('.sk-medal-card:not([hidden]) .sk-medal-img')].every((i) => i.complete)`, 8000, { label: '훈장 그림' }).catch(() => {});
  await t.shot('medals-top');

  // 칭호 장착: 승리 훈장
  await scrollTo(page, '.sk-medal-card[data-medal="victor"]');
  await page.click('.sk-medal-card[data-medal="victor"] .sk-medal-equip');
  t.check((await text(page, '.sk-medal-box .sk-medal-nameplate')).startsWith('[승리의 맛] '), '칭호 장착 → 이름 칸이 바뀐다', await text(page, '.sk-medal-box .sk-medal-nameplate'));
  t.check((await page.eval('__qa.ctx.account.profile.loadout.title')) === 'victor', '계정의 칭호 = victor');

  // 대표 훈장 3개 상한
  await page.click('.sk-medal-card[data-medal="victor"] .sk-medal-pin');
  await page.click('.sk-medal-card[data-medal="fighter"] .sk-medal-pin');
  const shown = await page.eval('__qa.ctx.account.profile.loadout.medals');
  t.check(shown.length === 3 && !shown.includes('fighter'), '넷째 훈장은 걸리지 않는다', shown);
  t.check(/3개까지/.test(await text(page, '.sk-medal-card[data-medal="fighter"] .sk-medal-why')), '가득 찼다는 이유가 카드에 보인다');
  await sleep(200);
  await t.shot('medals-battle-full');

  // 그림 대신 자리: 오류를 일으켜 본다
  await page.eval(`document.querySelector('.sk-medal-card[data-medal="zhunter"] .sk-medal-img').dispatchEvent(new Event('error'))`);
  t.check(await page.eval(`document.querySelector('.sk-medal-card[data-medal="zhunter"] .sk-medal-thumb').classList.contains('is-noimg')`), '그림을 못 읽으면 등급 색 원');
  await scrollTo(page, '.sk-medal-grouphead[data-group="zombie"]');
  await t.shot('medals-zombie');
  await scrollTo(page, '.sk-medal-grouphead[data-group="service"]');
  await t.shot('medals-service');

  t.errorsOk('훈장 탭');
}

async function english(t) {
  t.setSection('English medals tab');
  const page = await openGame(t, '', { profile: PROFILE, settings: { ...LOW_QUALITY, lang: 'en' }, screen: 'menu', width: 1280, height: 720 });
  await page.clickText('.sk-menu-btn--sub', 'Armory');
  await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: 'armory' });
  await page.clickText('.sk-shop .sk-tab', 'Medals');
  await sleep(300);
  t.check((await text(page, '.sk-medal-box .sk-medal-count')) === `Earned ${EARNED} / ${MEDALS.length}`, 'English count', await text(page, '.sk-medal-box .sk-medal-count'));
  t.check(/^\[Elite\] /.test(await text(page, '.sk-medal-box .sk-medal-nameplate')), 'English title in nameplate', await text(page, '.sk-medal-box .sk-medal-nameplate'));
  await t.shot('medals-en');
  t.errorsOk('medals en');
}

export default {
  name: 'medals',
  title: '무기고 훈장 탭과 마이페이지 훈장 칸',
  timeoutMs: 4 * 60 * 1000,
  async run(t) {
    if (t.filter !== 'en') await korean(t);
    await english(t);
  },
};
