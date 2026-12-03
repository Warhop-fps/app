/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 24. 전체 공지를 게임 화면 쪽에서 검사한다. Node 중계 서버를 띄우고 게임 화면을 연 뒤, 보내는 쪽(js/net/notice.js createNoticeSender)을
 *          Node에서 붙여 보내기 → 게임 화면 맨 위에 뜸(메뉴·경기 HUD) → 바꾸기 → 내리기 → 시간이 지나면 스스로 내려감, 다른 열쇠로 서명한 공지는 뜨지 않음을 본다.
 *          운영 콘솔(admin/)의 화면과 Worker 서명은 시나리오 admin이 본다.
 */
import { startRelay } from '../../../server/relay/src/node.js';
import { createNoticeSender, generateNoticeKeys, importNoticePrivateKey } from '../../../js/net/notice.js';
import { LOW_QUALITY, openGame, richProfile, sleep, waitLive, waitRun } from '../kit.mjs';

/** 페이지(게임)에서: 공지 띠의 상태 */
function banner() {
  const el = document.querySelector('.sk-notice');
  const root = document.querySelector('.sk-ui');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const top = document.querySelector('.sk-top');
  return {
    shown: !el.hidden && el.classList.contains('is-in'),
    hidden: el.hidden,
    text: el.querySelector('.sk-notice-text').textContent,
    tag: el.querySelector('.sk-notice-tag').textContent,
    rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    centered: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2,
    reserve: root.classList.contains('sk-has-notice'),
    hudTopMargin: top ? parseFloat(getComputedStyle(top).marginTop) || 0 : null,
    hudTop: top ? Math.round(top.getBoundingClientRect().top) : null,
    pointer: getComputedStyle(el).pointerEvents
  };
}


export default {
  name: 'notice',
  title: '전체 공지: 보내면 게임 화면 맨 위에 뜬다(메뉴·경기 HUD) · 바꾸기 · 내리기 · 다른 열쇠 거절',
  timeoutMs: 6 * 60 * 1000,
  async run(t) {
    const relay = await startRelay({ port: 0 });
    const keys = await generateNoticeKeys();
    const wrong = await generateNoticeKeys();
    t.server.setConfig(`window.SKALA_CONFIG = { supabase: { url: '', anonKey: '' }, transport: 'relay', relay: { url: ${JSON.stringify(relay.url)} }, notice: { key: ${JSON.stringify(keys.publicKey)} } };`);
    let sender = null;
    let rogue = null;
    try {
      /* ---------- 게임 화면: 메뉴에서 공지를 받을 준비 ---------- */
      t.setSection('게임 화면이 공지 연결을 연다');
      const game = await openGame(t, '', { profile: richProfile(), settings: LOW_QUALITY, screen: 'menu' });
      await game.waitFor('__qa.game.notices.state().connected', 20000, { label: '공지 연결' });
      let b = await game.fn(banner);
      t.check(b && b.hidden && !b.reserve, '처음에는 띠가 없다', b);
      t.check(relay.hubs.has('skalafps:lobby'), '로비 허브에 붙는다', [...relay.hubs.keys()]);

      /* ---------- 보내는 쪽: 연결 · 접속자 수 · 다른 열쇠 ---------- */
      t.setSection('보내는 쪽');
      sender = createNoticeSender({ url: relay.url, privateKey: await importNoticePrivateKey(keys.privateKey) });
      await sender.open();
      const v0 = Date.now();
      while (sender.viewers !== 1 && Date.now() - v0 < 8000) await sleep(100);
      t.check(sender.viewers === 1, '게임 화면을 연 사람 수를 센다', sender.viewers);
      // 짝이 아닌 열쇠로 서명한 공지는 게임 화면이 받지 않는다
      rogue = createNoticeSender({ url: relay.url, privateKey: await importNoticePrivateKey(wrong.privateKey) });
      await rogue.open();
      t.check((await rogue.send({ text: '가짜 공지', ttl: 30 })).ok, '다른 열쇠로도 줄은 올라간다(중계 서버는 서명을 모른다)');
      await sleep(1500);
      b = await game.fn(banner);
      t.check(b.hidden, '다른 열쇠로 서명한 공지는 뜨지 않는다', b);
      rogue.close();
      rogue = null;

      /* ---------- 보내기 → 메뉴 화면에 뜬다 ---------- */
      t.setSection('보내기: 메뉴 화면');
      // 3분짜리: 아래에서 게임 화면을 새로 열 때까지(느린 헤드리스 브라우저) 떠 있어야 한다
      t.check((await sender.send({ text: '  오늘 밤 9시에   팀전 한 판 합니다!  ', ttl: 180 })).ok, '공지를 보낸다');
      await game.waitFor(`(() => { const el = document.querySelector('.sk-notice'); return el && !el.hidden && el.classList.contains('is-in'); })()`, 8000, { label: '띠가 뜸' });
      await sleep(400);
      b = await game.fn(banner);
      t.check(b.text === '오늘 밤 9시에 팀전 한 판 합니다!' && b.tag === '공지', '보낸 글자가 그대로 뜬다(앞뒤·중복 공백은 정리)', b);
      t.check(b.centered && b.rect.y <= 12 && b.rect.y >= 0, '화면 맨 위 가운데에 뜬다', b.rect);
      t.check(b.pointer === 'none', '클릭을 가로채지 않는다', b.pointer);
      t.check(await game.eval('__qa.ui.isVisible("menu")'), '메뉴는 그대로 쓸 수 있다');
      await t.shot('menu');
      t.check(sender.current && sender.current.text === '오늘 밤 9시에 팀전 한 판 합니다!', '보내는 쪽도 떠 있는 공지를 안다', sender.current);

      /* ---------- 경기 중에도 뜬다: HUD 윗줄이 띠만큼 내려간다 ---------- */
      t.setSection('경기 화면');
      await openGame(t, 'sandbox=lot&ruleset=classic&mode=ffa&bots=1&killtarget=50', { profile: richProfile(), settings: LOW_QUALITY, screen: 'sandbox', reusePage: true, clean: false });
      await waitRun(game);
      await game.eval('__qa.freezeBots()');
      await waitLive(game);
      await game.waitFor('__qa.game.notices.state().connected', 20000, { label: '경기 화면의 공지 연결' });
      // 새로 연 화면은 올려 둔 공지를 받아 남은 시간만큼 띄운다
      await game.waitFor(`(() => { const el = document.querySelector('.sk-notice'); return el && !el.hidden && el.classList.contains('is-in'); })()`, 8000, { label: '늦게 연 화면에도 뜸' });
      await sleep(400);
      b = await game.fn(banner);
      t.check(b.text === '오늘 밤 9시에 팀전 한 판 합니다!', '새로 연 화면에도 떠 있는 공지가 온다', b);
      t.check(b.reserve && b.hudTopMargin >= b.rect.h, '경기 HUD의 윗줄이 띠 높이만큼 내려간다', b);
      t.check(b.hudTop >= b.rect.y + b.rect.h, '점수·타이머가 띠에 가려지지 않는다', { hudTop: b.hudTop, banner: b.rect });
      await t.shot('match');

      /* ---------- 바꾸기 ---------- */
      t.setSection('바꾸기');
      t.check((await sender.send({ text: '시간이 바뀌었어요: 밤 10시', ttl: 10 })).ok, '새 공지를 보낸다');
      await game.waitFor(`document.querySelector('.sk-notice-text').textContent === '시간이 바뀌었어요: 밤 10시'`, 8000, { label: '바뀐 공지' });
      t.check((await game.fn(banner)).shown, '새 공지가 앞의 공지를 바꾼다');

      /* ---------- 내리기 ---------- */
      t.setSection('내리기');
      t.check((await sender.retract()).ok, '공지를 내린다');
      await game.waitFor(`document.querySelector('.sk-notice').hidden`, 8000, { label: '띠가 내려감' });
      b = await game.fn(banner);
      t.check(b.hidden && !b.reserve && b.hudTopMargin === 0, '띠가 사라지고 HUD가 제자리로 돌아온다', b);
      t.check(sender.current === null, '보내는 쪽에서도 떠 있는 공지가 없어진다');

      /* ---------- 시간이 지나면 스스로 내려간다 ---------- */
      t.setSection('시간이 지나면 내려간다');
      t.check((await sender.send({ text: '10초 뒤에 사라지는 공지', ttl: 10 })).ok, '10초짜리 공지를 보낸다');
      await game.waitFor(`(() => { const el = document.querySelector('.sk-notice'); return el && !el.hidden && el.classList.contains('is-in'); })()`, 8000, { label: '띠가 뜸' });
      const shownAt = Date.now();
      await game.waitFor(`document.querySelector('.sk-notice').hidden`, 20000, { label: '스스로 내려감' });
      const lasted = Date.now() - shownAt;
      t.check(lasted > 6000 && lasted < 15000, '정한 시간만큼 떠 있다가 내려간다', lasted);
      const e0 = Date.now();
      while (sender.current !== null && Date.now() - e0 < 8000) await sleep(100);
      t.check(sender.current === null, '보내는 쪽도 시간이 지나면 내린다');
      t.errorsOk('게임 화면');
    } finally {
      t.server.setConfig(null);
      if (rogue) rogue.close();
      if (sender) sender.close();
      await relay.close();
    }
    t.note('Node 중계 서버로 확인했다. 배포된 Cloudflare 중계 서버와 실제 여러 사람의 화면에서는 확인하지 못했다');
  }
};
