/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 30. 점프맵. 코스 셋을 자동 주행(사람과 같은 입력)으로 끝까지 달려 시계·체크포인트·낙하 복귀·완주 칸·최고 기록 저장을 보고,
 *          R(체크포인트로)·E(처음부터) 키와 작전 브리핑의 점프맵 모드를 확인한다. 사용법: npm run qa:hidden -- --only jump [--filter hopneon]
 */
import { openGame, richProfile, sleep, waitRun, waitTicks } from '../kit.mjs';

const COURSES = ['hopdock', 'hopsteel', 'hopneon'];
const FINISH_TIMEOUT_MS = 150000;

/** 페이지에서: 달리기 상태와 HUD 글자 */
function jumpState() {
  const qa = window.__qa, run = qa.run;
  const txt = (s) => { const e = document.querySelector(s); return e ? e.textContent : null; };
  const shown = (s) => { const e = document.querySelector(s); if (!e) return false; const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return !e.hidden && c.display !== 'none' && r.width > 0 && r.height > 0; };
  let store = null;
  try { store = JSON.parse(localStorage.getItem('skalafps.jump.v1') || 'null'); } catch (e) { store = 'broken'; }
  return {
    mode: run ? run.mode : null, state: run ? run.state : null, result: run ? run.result : null, pilot: run ? run.pilotIndex : -1,
    pos: qa.ctx.player.state.pos.map((v) => Math.round(v * 100) / 100), onGround: qa.ctx.player.state.onGround,
    weapon: qa.arsenal.getWeapon().id, worldMode: qa.world.mode, ruleset: qa.world.ruleset,
    time: txt('.sk-jump-time'), best: txt('.sk-jump-best'), cp: txt('.sk-jump-cp'), falls: txt('.sk-jump-falls'), title: txt('.sk-jump-title'),
    panel: shown('.sk-jump-panel'), top: shown('.sk-top'), done: shown('.sk-jump-done'),
    doneTitle: txt('.sk-jump-done-title'), doneTime: txt('.sk-jump-done-time'), doneSub: txt('.sk-jump-done-sub'), hint: txt('.sk-hint'),
    store, draw: qa.ctx.renderer.info().render
  };
}

async function waitFinish(t, page, id) {
  await page.waitFor('__qa.run && __qa.run.state.finished', FINISH_TIMEOUT_MS, { intervalMs: 100, label: `${id} 완주` })
    .catch(async (e) => t.check(false, `${id}: 자동 주행이 완주한다`, `${e.message} ${JSON.stringify(await page.fn(jumpState))}`));
}

export default {
  name: 'jump',
  title: '점프맵: 코스 셋 자동 주행 완주, 시계·체크포인트·낙하 복귀·기록, R·E 키, 브리핑의 점프맵 모드',
  timeoutMs: 20 * 60 * 1000,
  async run(t) {
    const wanted = (id) => !t.filter || t.filter.split(',').includes(id);
    for (const id of COURSES.filter(wanted)) {
      t.setSection(`${id}: 열기`);
      const page = await openGame(t, `sandbox=${id}&mode=jump&autoplay=1`, { profile: richProfile(), width: 960, height: 540, screen: 'sandbox' });
      await waitRun(page);
      await page.waitFor('__qa.world.localAlive && __qa.ctx.player.state.onGround', 10000, { label: '출발 자리에 선다' });
      await waitTicks(page, 40);
      let s = await page.fn(jumpState);
      t.check(s.mode === 'jump' && s.worldMode === 'ffa' && s.ruleset === 'knife', `${id}: 점프맵으로 열린다(개인전 화면 · 칼전 규칙)`, s);
      t.check(s.weapon === 'ml_knife', `${id}: 기본 칼을 든다`, s.weapon);
      t.check(s.panel && !s.top, `${id}: 시계 칸이 보이고 팀 점수 띠는 없다`, { panel: s.panel, top: s.top });
      t.check(s.state.started === false && s.state.timeMs === 0 && s.time === '0:00.00', `${id}: 출발 자리에 서 있는 동안 시계가 멈춰 있다`, s);
      t.check(/체크포인트 0\//.test(s.cp || '') && /낙하 0/.test(s.falls || '') && /기록 없음/.test(s.best || ''), `${id}: HUD 줄(최고 기록 없음 · 체크포인트 0 · 낙하 0)`, s);
      t.check(/쉬움|보통|어려움/.test(s.title || ''), `${id}: 코스 이름과 난이도`, s.title);
      await t.shot(`${id}-start`);

      t.setSection(`${id}: 자동 주행`);
      await page.eval('__qa.run.autopilot(true)');
      await page.waitFor('__qa.run.state.checkpoint >= 0', 60000, { intervalMs: 50, label: `${id} 첫 체크포인트` })
        .catch(async (e) => t.check(false, `${id}: 첫 체크포인트에 닿는다`, `${e.message} ${JSON.stringify(await page.fn(jumpState))}`));
      s = await page.fn(jumpState);
      t.check(s.state.started && s.state.timeMs > 1000 && s.state.falls === 0, `${id}: 시계가 흐르고 떨어지지 않았다`, s.state);
      t.check(/체크포인트 1\//.test(s.cp || ''), `${id}: HUD가 체크포인트 1을 보인다`, s.cp);
      await t.shot(`${id}-checkpoint`);

      if (id === COURSES[0]) {
        // 낙하: 낙하 높이 아래로 옮기면 마지막 체크포인트로 되돌아온다(시계는 계속 흐른다)
        t.setSection(`${id}: 낙하와 R 키`);
        await page.eval('__qa.run.autopilot(false)');
        const before = (await page.fn(jumpState)).state;
        await page.eval('(() => { const p = __qa.ctx.player.state.pos; __qa.teleport(p[0] + 3, 0.2, p[2] - 4); })()');
        await page.waitFor(`__qa.run.state.falls === ${before.falls + 1}`, 5000, { label: '낙하 판정' }).catch((e) => t.check(false, '낙하를 센다', e.message));
        await waitTicks(page, 20);
        s = await page.fn(jumpState);
        const cp = await page.eval('__qa.run.course.checkpoints[__qa.run.state.checkpoint]');
        t.check(Math.hypot(s.pos[0] - cp.x, s.pos[2] - cp.z) < 1 && Math.abs(s.pos[1] - cp.y) < 0.3, '마지막 체크포인트에 다시 선다', { pos: s.pos, cp: [cp.x, cp.y, cp.z] });
        t.check(s.state.timeMs > before.timeMs && s.state.checkpoint === before.checkpoint, '시계는 계속 흐르고 체크포인트는 그대로다', s.state);
        t.check(/낙하 1/.test(s.falls || ''), 'HUD 낙하 1', s.falls);
        // R: 스스로 체크포인트로(낙하로 세지 않는다)
        await page.eval('(() => { const p = __qa.ctx.player.state.pos; __qa.teleport(p[0] + 1.2, p[1] + 0.1, p[2]); })()');
        await waitTicks(page, 20);
        await page.key('KeyR', 'down'); await page.key('KeyR', 'up');
        await waitTicks(page, 10);
        s = await page.fn(jumpState);
        t.check(Math.hypot(s.pos[0] - cp.x, s.pos[2] - cp.z) < 0.3 && s.state.falls === before.falls + 1, 'R을 누르면 체크포인트 가운데로 돌아가고 낙하는 늘지 않는다', { pos: s.pos, falls: s.state.falls });
        await page.eval('__qa.run.autopilot(true)');
      }

      await waitFinish(t, page, id);
      await sleep(400);
      s = await page.fn(jumpState);
      const first = s.result || {};
      t.log(`   ${id}: 완주 ${s.doneTime} · 낙하 ${s.state.falls} · 그리기 ${JSON.stringify(s.draw)}`);
      t.check(s.state.finished && first.timeMs > 5000 && first.timeMs < 140000, `${id}: 완주 시간이 기록된다`, first);
      t.check(first.newBest === true && first.bestMs === first.timeMs, `${id}: 첫 완주는 신기록이다`, first);
      t.check(s.done && s.doneTitle === '신기록!' && /^\d+:\d\d\.\d\d$/.test(s.doneTime || ''), `${id}: 완주 칸이 뜬다`, { title: s.doneTitle, time: s.doneTime, sub: s.doneSub });
      t.check(!!s.store && s.store[id] && s.store[id].bestMs === first.timeMs && s.store[id].clears === 1, `${id}: 최고 기록이 이 기기에 저장된다`, s.store);
      t.check(new RegExp(`최고 ${(s.doneTime || '').replace('.', '\\.')}`).test(s.best || ''), `${id}: HUD 최고 기록이 바뀐다`, s.best);
      await t.shot(`${id}-finish`);

      if (id === COURSES[0]) {
        // E: 처음부터. 시계·체크포인트·낙하가 지워지고 출발 자리에 선다. 최고 기록은 남는다
        t.setSection(`${id}: E 키로 다시 달리기`);
        await page.eval('__qa.run.autopilot(false)');
        await page.key('KeyE', 'down'); await page.key('KeyE', 'up');
        await waitTicks(page, 30);
        s = await page.fn(jumpState);
        const start = await page.eval('__qa.run.course.start');
        t.check(!s.state.started && !s.state.finished && s.state.timeMs === 0 && s.state.checkpoint === -1 && s.state.falls === 0, 'E를 누르면 처음부터다', s.state);
        t.check(Math.hypot(s.pos[0] - start.x, s.pos[2] - start.z) < 0.3, '출발 자리에 선다', s.pos);
        t.check(!s.done && s.time === '0:00.00', '완주 칸이 사라지고 시계가 0이다', { done: s.done, time: s.time });
        t.check(s.state.bestMs === first.timeMs, '최고 기록은 남는다', s.state.bestMs);
        // 두 번째 완주: 완주 횟수가 늘고, 더 빠를 때만 최고 기록이 바뀐다
        await page.eval('__qa.run.autopilot(true)');
        await waitFinish(t, page, id);
        await sleep(300);
        s = await page.fn(jumpState);
        const second = s.result || {};
        t.check(s.store[id].clears === 2 && s.store[id].bestMs === Math.min(first.timeMs, second.timeMs), '두 번째 완주: 횟수 2, 최고 기록은 더 빠른 쪽', { store: s.store[id], first: first.timeMs, second: second.timeMs });
        t.check(second.newBest === (second.timeMs < first.timeMs), '신기록 표시는 더 빠를 때만', second);
        // 완주한 뒤의 R도 다시 달리기다
        await page.eval('__qa.run.autopilot(false)');
        await page.key('KeyR', 'down'); await page.key('KeyR', 'up');
        await waitTicks(page, 20);
        s = await page.fn(jumpState);
        t.check(!s.state.finished && s.state.timeMs === 0 && !s.done, '완주 뒤 R도 처음부터다', s.state);
      }
      t.errorsOk(`${id} 점프맵`);
    }

    if (!t.filter) {
      // 작전 브리핑: 모드에 점프맵이 있고, 고르면 코스 셋과 이 기기의 최고 기록이 보인다. 출격하면 점프맵으로 열린다
      t.setSection('작전 브리핑의 점프맵');
      const page = t.page;
      await page.eval('__qa.ctx.setScreen("menu")');
      await page.waitFor('__qa.ctx.screen === "menu" && !__qa.run', 10000, { label: '메뉴로' });
      t.check(!(await page.eval('!!document.querySelector(".sk-jump")')) && !(await page.eval('document.querySelector(".sk-ui").classList.contains("is-jump")')), '메뉴로 나오면 점프맵 HUD가 사라진다');
      await page.clickText('.sk-menu-btn', '연습장');
      await page.waitFor('!!document.querySelector(".sk-sheet .sk-sheet-foot")', 5000, { label: '작전 브리핑' });
      await page.clickText('.sk-seg-btn', '점프맵');
      await sleep(200);
      const sheet = await page.eval(`(() => {
        const cards = [...document.querySelectorAll('.sk-mapcard')].map((c) => ({ name: c.querySelector('.sk-mapcard-name').textContent, tag: (c.querySelector('.sk-mapcard-tag') || {}).textContent || '', on: c.classList.contains('is-on') }));
        const rows = [...document.querySelectorAll('.sk-brief-row')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent]);
        const fields = [...document.querySelectorAll('.sk-brief-form .sk-field')].map((f) => ({ label: (f.querySelector('.sk-field-label') || {}).textContent || '', hidden: f.hidden }));
        const shown = fields.filter((f) => !f.hidden).map((f) => f.label), hidden = fields.filter((f) => f.hidden).map((f) => f.label);
        return { cards, rows, shown, hidden, hint: document.querySelector('.sk-brief-form > .sk-field-hint:last-child').textContent, rule: [...document.querySelectorAll('.sk-seg')][0].textContent };
      })()`);
      t.check(sheet.cards.length === 3 && sheet.cards.every((c) => /점프맵/.test(c.tag)), '맵은 점프 코스 셋뿐이다', sheet.cards);
      t.check(sheet.cards[0].on && /부두/.test(sheet.cards[0].name), '쉬움 코스가 먼저 골라져 있다', sheet.cards);
      // 이 탭의 저장소에는 마지막으로 달린 코스(네온 옥상)의 기록만 있다(탭을 열 때마다 저장소를 비운다)
      t.check(sheet.rows.some(([k, v]) => k === '최고 기록' && v === '기록 없음'), '달린 적 없는 코스는 최고 기록이 없다', sheet.rows);
      await page.clickText('.sk-mapcard-name', '네온 옥상 점프 코스');
      await sleep(200);
      const hardRows = await page.eval(`[...document.querySelectorAll('.sk-brief-row')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent])`);
      t.check(hardRows.some(([k, v]) => k === '최고 기록' && /^\d+:\d\d\.\d\d$/.test(v)), '달린 코스를 고르면 이 기기의 최고 기록이 보인다', hardRows);
      t.check(hardRows.some(([k, v]) => k === '위험도' && v === '높음'), '어려움 코스의 위험도는 높음', hardRows);
      await page.clickText('.sk-mapcard-name', '부두 점프 코스');
      await sleep(150);
      t.check(sheet.rows.some(([k, v]) => k === '위험도' && v === '낮음') && sheet.rows.some(([k, v]) => k === '인원' && v === '혼자'), '요약: 위험도 낮음 · 혼자', sheet.rows);
      // 숨은 칸의 수는 다른 모드 전용 칸이 생기면 같이 는다(12-03 좀비 난이도, 12-04 탄약 무제한). 그래서 수를 세지 않고
      // 보이는 칸이 규칙, 모드, 맵뿐인지와 인원, 봇 난이도 칸이 숨었는지를 본다
      t.check(sheet.shown.join('|') === '규칙|모드|맵' && sheet.hidden.some((l) => /^인원/.test(l)) && sheet.hidden.includes('봇 난이도') && sheet.rule === '칼전' && /체크포인트/.test(sheet.hint),
        '보이는 칸은 규칙, 모드, 맵뿐이고(인원, 봇 난이도는 숨는다) 규칙은 칼전 하나', sheet);
      await t.shot('briefing');
      await page.clickText('.sk-sheet-foot .sk-btn', '출격');
      await waitRun(page);
      await page.waitFor('__qa.run.mode === "jump" && __qa.world.localAlive', 15000, { label: '브리핑에서 점프맵 출격' }).catch((e) => t.check(false, '브리핑에서 출격하면 점프맵이다', e.message));
      t.check((await page.eval('__qa.run.opts.mapId')) === 'hopdock', '고른 코스로 열린다');
      // 일시정지하면 시계가 멈춘다
      await page.eval('__qa.run.autopilot(true)');
      await page.waitFor('__qa.run.state.timeMs > 1500', 15000, { label: '달리는 중' });
      await page.key('Escape', 'down'); await page.key('Escape', 'up');
      const paused = await page.waitFor('__qa.run.paused', 4000, { label: '일시정지' }).then(() => true, () => false);
      if (paused) {
        const a = await page.eval('__qa.run.state.timeMs');
        await sleep(700);
        t.check((await page.eval('__qa.run.state.timeMs')) === a, '일시정지 중에는 시계가 멈춘다');
        await t.shot('paused');
      } else t.note('자동 진행 모드에서는 Esc 일시정지 화면이 열리지 않아 건너뜀');
      t.errorsOk('브리핑과 일시정지');
    }
  }
};
