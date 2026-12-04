/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 랭킹 창을 실제 화면으로 검사한다. 가짜 Supabase가 랭킹 함수(fps_rank_top, fps_rank_me)의 답을 주면
 *          메뉴의 랭킹 단추가 설정, 조작법, 도감과 한 줄에 들어가는지(메뉴 높이가 늘지 않음), 창을 열면 위 순위와 내 줄 강조, 내 순위 칸이 보이는지,
 *          종목, 기간 탭과 빈 상태(서버 판정 경기 없음, 순위에 오른 사람 없음), 로그인 안 한 대원의 안내와 로그인 단추(요원 기록부 기록 탭으로),
 *          휴대폰 세로(화면 전체), 가로(탭 한 줄)에서 화면 안에 들어가는지, 랭킹 함수가 없는 서버(0010 전)에서 준비 중으로 보이는지 본다.
 */
import { emptyRankTop, startFakeSupabase } from '../fake-supabase.mjs';
import { LOW_QUALITY, qaInit, readyGame, richProfile, sleep } from '../kit.mjs';

const SIZE = { width: 960, height: 540 };
const NICK = '랭킹왕';
const UNLINKED = '로그인전';
const NAMES = ['알파', '브라보', '찰리', NICK, '델타', '에코', '폭스', '골프', '호텔', '인디아', '줄리엣', '킬로'];
const WEEK_ROWS = NAMES.map((name, i) => ({ rank: i + 1, name, score: 80 - i * 7, score2: Math.max(0, 4 - i), matches: 12 - (i % 5) }));
const SEASON_ROWS = WEEK_ROWS.slice(0, 3).filter((r) => r.name !== NICK);

/** 가짜 서버의 랭킹 답: 개인전 주간은 12명(나는 4위), 시즌은 3명(나는 판 수 부족으로 빠짐), 팀전은 서버 결과 없음, 좀비는 결과는 있으나 아무도 없음 */
const RANKING = {
  top(a) {
    if (a.p_board === 'ffa') return emptyRankTop(a, a.p_period === 'week' ? WEEK_ROWS : SEASON_ROWS);
    if (a.p_board === 'zombie') return emptyRankTop(a, [], { live: true });
    return emptyRankTop(a);
  },
  me(a, player) {
    const base = { ok: true, board: a.p_board, period: a.p_period, key: a.p_period === 'season' ? 'S1' : '2026-W49', minMatches: a.p_period === 'season' ? 10 : 3 };
    if (!player) return { ...base, status: 'guest', linked: false };
    if (player.name === NICK && a.p_board === 'ffa') {
      return a.p_period === 'week'
        ? { ...base, status: 'ranked', linked: true, rank: 4, score: 59, score2: 1, matches: 9, wins: 1, kills: 59 }
        : { ...base, status: 'few', linked: true, need: 1, score: 59, matches: 9, kills: 59 };
    }
    if (player.name === UNLINKED && a.p_board === 'ffa' && a.p_period === 'week') return { ...base, status: 'unlinked', linked: false, rank: 7, score: 38, matches: 5 };
    return { ...base, status: 'none', linked: player.name === NICK };
  }
};

/** 페이지에서: 메뉴 레일의 랭킹 단추 */
function railState() {
  const q = (s) => document.querySelector(s);
  const box = (el) => el.getBoundingClientRect();
  const rank = q('.sk-menu-btn--rank');
  const small = ['.sk-menu-btn--setup', '.sk-menu-btn--keys', '.sk-menu-btn--record', '.sk-menu-btn--rank'].map(q);
  const shown = !!rank && !rank.hidden && box(rank).width > 0;
  const rail = box(q('.sk-cmd-rail'));
  return {
    shown,
    label: rank ? rank.querySelector('.sk-menu-label').textContent : '',
    sameRow: shown && small.every((el) => Math.abs(box(el).top - box(small[0]).top) < 2),
    widths: shown ? small.map((el) => Math.round(box(el).width)) : [],
    railInView: rail.bottom <= innerHeight + 1 && rail.right <= innerWidth + 1,
    noScroll: document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1
  };
}

/** 페이지에서: 랭킹 창의 상태 */
function rankState() {
  const el = document.querySelector('.sk-rank');
  if (!el || !el.isConnected) return null;
  const vis = (n) => !!n && !n.hidden && n.getBoundingClientRect().height > 0;
  const on = (sel) => { const b = el.querySelector(`${sel} .is-on`); return b ? b.textContent : null; };
  const r = el.getBoundingClientRect();
  const rows = [...el.querySelectorAll('.sk-rank-row')];
  const segs = [...el.querySelectorAll('.sk-rank-tabs .sk-seg')];
  const me = el.querySelector('.sk-rank-me');
  const meBox = me.getBoundingClientRect();
  const st = el.querySelector('.sk-rank-state');
  return {
    state: el.dataset.state || '',
    styled: getComputedStyle(el.querySelector('.sk-rank-list')).listStyleType === 'none',
    period: on('.sk-rank-periods'),
    board: on('.sk-rank-boards'),
    when: el.querySelector('.sk-rank-when').textContent,
    rules: el.querySelector('.sk-rank-rules').textContent,
    kind: vis(st) ? st.dataset.kind : '',
    stateText: vis(st) ? el.querySelector('.sk-rank-state-text').textContent : '',
    listShown: vis(el.querySelector('.sk-rank-list')),
    rows: rows.map((li) => ({
      rank: Number(li.dataset.rank), name: li.querySelector('.sk-rank-name').textContent, score: li.querySelector('.sk-rank-score').textContent,
      me: li.classList.contains('is-me'), current: li.getAttribute('aria-current') === 'true', you: !!li.querySelector('.sk-rank-you'),
      top: [1, 2, 3].find((n) => li.classList.contains('is-top' + n)) || 0, sub: vis(li.querySelector('.sk-rank-sub'))
    })),
    meShown: vis(me),
    meStatus: me.dataset.status || '',
    meRank: vis(el.querySelector('.sk-rank-me-rank')) ? el.querySelector('.sk-rank-me-rank').textContent : '',
    meText: el.querySelector('.sk-rank-me-text').textContent,
    meBtn: vis(el.querySelector('.sk-rank-me-btn')) ? el.querySelector('.sk-rank-me-btn').textContent : '',
    meInView: meBox.top >= -0.5 && meBox.bottom <= innerHeight + 0.5,
    rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    closeShown: vis(el.querySelector('.sk-rank-close')),
    fits: r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5,
    full: Math.abs(r.width - innerWidth) < 2 && Math.abs(r.height - innerHeight) < 2,
    segFit: segs.every((s) => s.scrollWidth <= s.clientWidth + 1),
    tabsOneRow: segs.length === 2 && Math.abs(segs[0].getBoundingClientRect().top - segs[1].getBoundingClientRect().top) < 2,
    rowsFit: rows.every((li) => li.scrollWidth <= li.clientWidth + 1),
    noHScroll: document.documentElement.scrollWidth <= innerWidth + 1
  };
}

const OPEN = `!!document.querySelector('.sk-menu .sk-modal:not([hidden]) .sk-rank')`;
/** 창이 그려지고(스타일 붙음) 불러오기가 끝날 때까지 */
const SETTLED = `(() => { const el = document.querySelector('.sk-rank'); const st = el && el.querySelector('.sk-rank-state');
  return !!el && !!el.dataset.state && getComputedStyle(el.querySelector('.sk-rank-list')).listStyleType === 'none' && !(st && !st.hidden && st.dataset.kind === 'loading'); })()`;

async function openRanking(page) {
  await page.clickText('.sk-menu-btn', '랭킹');
  await page.waitFor(OPEN, 3000, { label: '랭킹 창' });
  await page.waitFor(SETTLED, 8000, { label: '랭킹 불러옴' });
  await sleep(150);
  return page.fn(rankState);
}

/** 탭을 누르고 그 탭의 답이 그려질 때까지 기다린다 */
async function pickTab(page, text, expect) {
  await page.clickText('.sk-rank .sk-seg-btn', text);
  await page.waitFor(`(() => { const el = document.querySelector('.sk-rank'); const b = [...el.querySelectorAll('.sk-seg-btn.is-on')].map((x) => x.textContent);
    return b.includes(${JSON.stringify(text)}) && (${expect}); })()`, 8000, { label: `탭 ${text}` });
  await page.waitFor(SETTLED, 8000, { label: `탭 ${text} 불러옴` });
  return page.fn(rankState);
}

async function waitRegistered(fake, name) {
  const end = Date.now() + 15000;
  while (![...fake.players.values()].some((p) => p.name === name)) {
    if (Date.now() > end) throw new Error(`시간 초과: 닉네임 등록 ${name}`);
    await sleep(100);
  }
}

export default {
  name: 'ranking',
  title: '랭킹: 메뉴 단추, 위 순위와 내 줄, 탭과 빈 상태, 로그인 안내, 휴대폰 세로와 가로, 0010 전 서버',
  timeoutMs: 5 * 60 * 1000,
  async run(t) {
    const fake = await startFakeSupabase({ ranking: RANKING });
    t.server.setConfig(fake.config);
    let closedFake = null;
    try {
      /* ---------- 메뉴의 단추 ---------- */
      t.setSection('메뉴의 랭킹 단추');
      const page = await t.newPage();
      await page.open(`${t.base}?debug=1`, { ...SIZE, clean: true, initScript: qaInit({ profile: richProfile({ nickname: NICK }), settings: LOW_QUALITY }) });
      await readyGame(page, { screen: 'menu' });
      await waitRegistered(fake, NICK);
      const rail = await page.fn(railState);
      t.check(rail.shown && rail.label === '랭킹', '서버가 있으면 메뉴에 랭킹 단추가 보인다', rail);
      t.check(rail.sameRow && rail.railInView && rail.noScroll, '설정, 조작법, 도감과 한 줄에 들고 메뉴가 화면 안에 들어간다', rail);
      t.check(Math.max(...rail.widths) - Math.min(...rail.widths) <= 2, '작은 단추 넷의 폭이 같다', rail.widths);
      await t.shot('menu');

      /* ---------- 창 열기 ---------- */
      t.setSection('랭킹 창: 이번 주 개인전 킬');
      let st = await openRanking(page);
      t.check(st.state === 'ok' && st.styled && st.period === '이번 주' && st.board === '개인전 킬', '처음 탭은 이번 주, 개인전 킬이고 스타일이 붙는다', st);
      t.check(st.rows.length === 12 && st.rows[0].rank === 1 && st.rows[0].name === '알파' && st.rows[0].score === '80킬', '위 순위 줄이 등수, 이름, 점수로 보인다', st.rows.slice(0, 2));
      t.check(st.rows.slice(0, 3).every((r, i) => r.top === i + 1) && st.rows[3].top === 0, '1~3등에 색이 붙는다', st.rows.slice(0, 4).map((r) => r.top));
      const mine = st.rows.filter((r) => r.me);
      t.check(mine.length === 1 && mine[0].name === NICK && mine[0].rank === 4 && mine[0].current && mine[0].you, '내 줄만 강조하고 나 표시를 단다', mine);
      t.check(st.meShown && st.meStatus === 'ranked' && st.meRank === '4위' && /59킬/.test(st.meText) && !st.meBtn && st.meInView, '아래 내 순위 칸에 등수와 점수가 보인다', st);
      t.check(/일 남음/.test(st.when) && /3판 이상/.test(st.rules) && /30판/.test(st.rules), '남은 기간과 순위 규칙을 알린다', { when: st.when, rules: st.rules });
      t.check(st.fits && st.segFit && st.rowsFit, '창과 탭, 줄이 화면 안에 들어간다', st.rect);
      // ranking.css는 fps.css보다 앞에 읽히므로, 창 폭 규칙이 공용 .sk-sheet(560px)에 지지 않는지 본다
      t.check(st.rect.w === 620 && st.closeShown, '창 폭은 랭킹 창 값(620px)이고 아래 닫기 단추가 보인다', st.rect);
      t.check(!(await page.eval(`JSON.stringify(document.querySelector('.sk-rank').textContent).includes('tokenHash')`)), '토큰 같은 값은 화면에 없다');
      await t.shot('sheet-week');

      /* ---------- 탭과 빈 상태 ---------- */
      t.setSection('종목, 기간 탭과 빈 상태');
      const topCalls = () => fake.stats.rpc.fps_rank_top || 0;
      st = await pickTab(page, '팀전 승리', `!!el.querySelector('.sk-rank-state:not([hidden])')`);
      t.check(st.kind === 'emptyNoLive' && /서버 판정 경기가 없어요/.test(st.stateText) && !st.listShown, '서버 결과가 없는 종목은 아직 경기가 없다고 알린다', st);
      t.check(st.meStatus === 'none' && /기록이 없어요/.test(st.meText), '내 기록이 없다고 알린다', st.meText);
      st = await pickTab(page, '좀비 스테이지', `!!el.querySelector('.sk-rank-state:not([hidden])')`);
      t.check(st.kind === 'empty' && /첫 번째가 되어 보세요/.test(st.stateText), '결과는 있지만 아무도 없으면 첫 번째가 되어 보라고 한다', st.stateText);
      await t.shot('sheet-empty');
      st = await pickTab(page, '이번 시즌', `/시즌 1/.test(el.querySelector('.sk-rank-when').textContent)`);
      t.check(/시즌 1/.test(st.when) && /10판 이상/.test(st.rules), '시즌 탭은 시즌 이름과 시즌 규칙(10판)을 보인다', { when: st.when, rules: st.rules });
      st = await pickTab(page, '개인전 킬', `el.querySelectorAll('.sk-rank-row').length === ${SEASON_ROWS.length}`);
      t.check(st.rows.length === SEASON_ROWS.length && !st.rows.some((r) => r.me), '시즌 개인전: 위 순위에 나는 없다', st.rows);
      t.check(st.meStatus === 'few' && /1판 더/.test(st.meText) && /9\/10판/.test(st.meText), '판 수가 모자라면 몇 판 더 하면 되는지 알린다', st.meText);
      const before = topCalls();
      st = await pickTab(page, '이번 주', `el.querySelectorAll('.sk-rank-row').length === 12`);
      t.check(topCalls() === before, '방금 본 탭은 다시 묻지 않는다(30초)', { before, after: topCalls() });
      // 키보드: 기간 탭에서 오른쪽 화살표
      await page.eval(`document.querySelector('.sk-rank-periods .is-on').focus()`);
      await page.press('ArrowRight');
      await page.waitFor(`document.querySelector('.sk-rank-periods .is-on').textContent === '이번 시즌' && document.activeElement === document.querySelector('.sk-rank-periods .is-on')`, 3000, { label: '화살표로 탭 옮김' });
      t.check(true, '화살표 키로 탭을 옮긴다');
      await page.press('Escape');
      await page.waitFor(`!document.querySelector('.sk-menu .sk-modal:not([hidden])')`, 3000, { label: 'Esc로 닫힘' });
      t.check(await page.eval('__qa.ui.isVisible("menu")'), 'Esc로 창만 닫히고 메뉴는 그대로');
      st = await openRanking(page);
      t.check(st.period === '이번 시즌' && st.board === '개인전 킬', '다시 열면 마지막 탭 그대로 새로 읽는다', st);
      await page.press('Escape');
      t.errorsOk('랭킹 창');

      /* ---------- 휴대폰 세로 ---------- */
      // 첫 페이지의 저장소(같은 기기 토큰, 등록한 닉네임)를 그대로 쓴다(clean: false)
      t.setSection('휴대폰 세로 390x540');
      const phone = await t.newPage();
      await phone.open(`${t.base}?debug=1`, { width: 390, height: 540, clean: false, mobile: true, initScript: qaInit({ profile: richProfile({ nickname: NICK }), settings: LOW_QUALITY }) });
      await readyGame(phone, { screen: 'menu' });
      await sleep(300);
      const prail = await phone.fn(railState);
      t.check(prail.shown && prail.sameRow && prail.railInView && prail.noScroll, '세로 화면에서도 단추 넷이 한 줄이고 메뉴가 스크롤 없이 들어간다', prail);
      await t.shot('phone-menu');
      st = await openRanking(phone);
      t.check(st.full && st.noHScroll && st.segFit && st.rowsFit, '창이 화면 전체를 쓰고 가로로 넘치지 않는다', st.rect);
      t.check(!st.closeShown, '좁은 화면에서는 아래 닫기 단추를 숨긴다(위 X 단추가 있다)', st.closeShown);
      t.check(st.rows.length === 12 && st.rows.every((r) => !r.sub) && st.rows.filter((r) => r.me).length === 1, '줄에는 등수, 이름, 점수만 남기고 내 줄을 강조한다', st.rows.slice(0, 4));
      t.check(st.meShown && st.meInView && st.meRank === '4위', '내 순위 칸이 화면 아래에 보인다', st);
      await t.shot('phone-sheet');
      t.errorsOk('휴대폰 세로');

      /* ---------- 휴대폰 가로 ---------- */
      t.setSection('휴대폰 가로 844x390');
      const land = await t.newPage();
      await land.open(`${t.base}?debug=1`, { width: 844, height: 390, clean: false, mobile: true, initScript: qaInit({ profile: richProfile({ nickname: NICK }), settings: LOW_QUALITY }) });
      await readyGame(land, { screen: 'menu' });
      await sleep(300);
      const lrail = await land.fn(railState);
      t.check(lrail.shown && lrail.sameRow && lrail.railInView, '가로 화면에서도 단추 넷이 한 줄이고 레일이 화면 안에 있다', lrail);
      st = await openRanking(land);
      t.check(st.fits && st.tabsOneRow && st.segFit && st.noHScroll && st.meInView, '창이 화면 안에 들고 탭 둘이 한 줄, 내 순위 칸이 보인다', st);
      t.check(st.rect.w === 760, '낮은 가로 화면에서는 다른 창과 같은 폭(760px)', st.rect);
      await t.shot('landscape-sheet');
      t.errorsOk('휴대폰 가로');

      /* ---------- 로그인 안 한 대원 ---------- */
      t.setSection('로그인 안 한 대원');
      const guest = await t.newPage();
      await guest.open(`${t.base}?debug=1`, { ...SIZE, clean: true, initScript: qaInit({ profile: richProfile({ nickname: UNLINKED }), settings: LOW_QUALITY }) });
      await readyGame(guest, { screen: 'menu' });
      await waitRegistered(fake, UNLINKED);
      st = await openRanking(guest);
      t.check(st.meStatus === 'unlinked' && /로그인하면 순위에 올라요/.test(st.meText) && /7위/.test(st.meText) && st.meBtn === '로그인하기', '로그인하면 순위에 오른다고 알리고(지금 기록이면 7위) 로그인 단추를 보인다', st);
      t.check(!st.rows.some((r) => r.me), '순위표에 내 줄은 없다');
      await t.shot('sheet-unlinked');
      await guest.click('.sk-rank .sk-rank-me-btn');
      await guest.waitFor('__qa.ui.isVisible("mypage")', 5000, { label: '요원 기록부' });
      await guest.waitFor(`document.querySelector('#sk-my-tab-record').getAttribute('aria-selected') === 'true'`, 3000, { label: '기록 탭' });
      t.check(!(await guest.eval(`!!document.querySelector('.sk-menu .sk-modal:not([hidden])')`)), '로그인 단추는 랭킹 창을 닫고 요원 기록부 기록 탭(로그인 연결)을 연다');
      t.errorsOk('로그인 안내');

      /* ---------- 0010 전 서버 ---------- */
      t.setSection('랭킹 함수가 없는 서버(0010 전)');
      closedFake = await startFakeSupabase({ ranking: false });
      t.server.setConfig(closedFake.config);
      const old = await t.newPage();
      await old.open(`${t.base}?debug=1`, { ...SIZE, clean: true, initScript: qaInit({ profile: richProfile({ nickname: '옛서버' }), settings: LOW_QUALITY }) });
      await readyGame(old, { screen: 'menu' });
      st = await openRanking(old);
      t.check(st.state === 'closed' && st.kind === 'closed' && /준비하고 있어요/.test(st.stateText) && !st.meShown, '순위표를 준비하고 있다고 알리고 내 순위 칸은 감춘다', st);
      t.check(await old.eval('__qa.ui.isVisible("menu")'), '게임 메뉴는 그대로 쓸 수 있다');
      await t.shot('closed-sheet');
      // 없는 함수의 404(PGRST202)는 일부러 낸 것이다
      t.errorsOk('0010 전 서버', { allow: [/fps_rank_(top|me)/, /status of 404/] });
    } finally {
      t.server.setConfig(null);
      await fake.close();
      if (closedFake) await closedFake.close();
    }
  }
};
