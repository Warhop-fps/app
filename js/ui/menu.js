/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 메인 메뉴. 무대(.sk-operator-stage, game/lobby-battle.js가 휴게소 전투 장면 캔버스를 붙인다)가 메뉴 뒤 전체 배경이고,
 *          왼쪽 위 게임 제목 로고, 오른쪽 위 프로필(대원 이름·포인트, 누르면 마이페이지 기록 탭), 왼쪽 아래 출격 버튼(멀티플레이)과 레일(좀비 물량 막기·연습장·무기고·설정·조작법·도감·건의하기),
 *          크기는 화면 폭을 따라 1920×1080 기준에서 함께 줄고 는다(css/fps.css).
 *          닉네임 입력은 없다. 처음 정하는 곳은 닉네임 게이트, 바꾸는 곳은 요원 기록부(마이페이지)다.
 *          좀비 물량 막기는 작은 시트에서 '같이 하기'(공개 좀비 방을 바로 만든다)와 '혼자 하기'(좀비 모드를 고른 연습장 시트) 중 하나를 고르고 [확인]을 누른다.
 *          건의하기: 이 기기에서 보낸 적이 있으면 5분에 한 번까지 내 건의를 읽어, 운영자의 새 답이 있으면 버튼에 표시를 켠다(ui/feedback.js).
 *          친구: 메뉴를 그릴 때 5분에 한 번까지 친구 목록을 읽어(account.friends) 받은 요청이 있으면 프로필 옆에 숫자 점을 띄우고, 그때 프로필은 친구 탭을 연다.
 */
import { h, svg, btn, setText } from './dom.js';
import { makeScreen, createModal, pointsBadge, sheet } from './parts.js';
import { uiIcon } from './icons.js';
import { createSettingsPanel } from './settings.js';
import { createControlsPanel } from './controls.js';
import { createFeedbackPanel, readFeedbackLocal } from './feedback.js';
import { createRankingPanel } from './ranking.js';
import { latestReplyAt } from '../account/feedback.js';
import { LIST_POLL_MS } from '../account/friends.js';
import { BRAND } from '../core/brand.js';
import { VERSION } from '../core/consts.js';
import { DEFAULT_AVATAR, avatarById } from '../core/avatar-defs.js';
import { t, loc } from '../core/i18n.js';

const MULTI_SUB = t('menu.multiSub');
// 레일 버튼의 설명은 한 줄 안에 들어가게 짧게 쓴다
const FEEDBACK_SUB = t('menu.feedbackSub');
const FEEDBACK_NEW = t('menu.feedbackNew');
const REPLY_CHECK_MS = 5 * 60 * 1000;
const NO_SERVER_NOTE = t('menu.noServerNote');
const ZOMBIE_ROOM_SUB = t('menu.zombieRoomSub');
const ZOMBIE_SOLO_SUB = t('menu.zombieSoloSub');
const UNAVAILABLE = t('menu.unavailable');

/** 레일 버튼: 아이콘 + 이름 + 짧은 설명. en은 오른쪽 끝의 작은 라벨(지금은 쓰지 않음), lead는 아이콘 앞에 붙는 요소 */
function menuBtn(icon, label, sub, onClick, cls = '', en = '', lead = null) {
  const subEl = h('span', { class: 'sk-menu-sub', text: sub });
  const iconBox = h('span', { class: 'sk-menu-ico' }, uiIcon(icon));
  const el = h('button', { type: 'button', class: 'sk-menu-btn' + (cls ? ' ' + cls : ''), onclick: onClick },
    lead,
    iconBox,
    h('span', { class: 'sk-menu-txt' },
      h('span', { class: 'sk-menu-label', text: label }),
      subEl),
    en ? h('span', { class: 'sk-menu-en', text: en, 'aria-hidden': 'true' }) : null);
  return { el, subEl, iconBox };
}

/** 출격 버튼 지구 아이콘 위에 같은 선(테두리·적도·경선)을 겹친 흐르는 점선(CSS .sk-globe-flow) */
function globeFlow() {
  return svg('svg', { viewBox: '0 0 24 24', class: 'sk-globe-flow', 'aria-hidden': 'true', focusable: 'false' },
    svg('circle', { cx: 12, cy: 12, r: 9.5, pathLength: 100 }),
    svg('path', { d: 'M2.5 12 H21.5', pathLength: 100 }),
    svg('path', { d: 'M12 2.5 C8 7 8 17 12 21.5 C16 17 16 7 12 2.5', pathLength: 100 }));
}

/** 출격 버튼: 마우스를 올리면 굵은 >>> 도형이 왼쪽 밖에서 미끄러져 와 오른쪽 여백에 멈추고, 떼면 오른쪽 밖으로 빠져나간다(CSS .sk-deploy-run) */
function addDeployRun(button) {
  const run = h('span', { class: 'sk-deploy-run', 'aria-hidden': 'true' },
    svg('svg', { viewBox: '0 0 132 76', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
      svg('path', { d: 'M0 0 H28 L52 38 L28 76 H0 L24 38 Z M40 0 H68 L92 38 L68 76 H40 L64 38 Z M80 0 H108 L132 38 L108 76 H80 L104 38 Z' })));
  button.append(run);
  button.addEventListener('pointerenter', () => {
    if (button.disabled) return;
    run.className = 'sk-deploy-run';   // 왼쪽 밖으로 바로(전환 없이) 되돌린 뒤
    void run.offsetWidth;
    run.classList.add('is-in');        // 오른쪽 여백까지 미끄러져 온다
  });
  button.addEventListener('pointerleave', () => {
    if (run.classList.contains('is-in')) run.className = 'sk-deploy-run is-out';
  });
}

/** 좀비 물량 막기 버튼 오른쪽 아래에서 얼굴만 내미는 좀비(CSS .sk-zombie-peek) */
function zombieFace(variant) {
  return svg('svg', { viewBox: '0 0 40 40', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { class: 'zf-skin', d: 'M7 40 V17 C7 8 13 3 20 3 C28 3 33 8 33 17 V40 Z' }),
    svg('path', { class: 'zf-line', d: variant ? 'M12 6 L15 10 M26 5 L24 9' : 'M17 4 L19 8 M23 4 L21 8' }),
    ...(variant
      ? [svg('path', { class: 'zf-line', d: 'M11 16 L17 22 M17 16 L11 22' }), svg('circle', { class: 'zf-eye', cx: 27, cy: 19, r: 4.5 }), svg('circle', { class: 'zf-pupil', cx: 28, cy: 20, r: 1.8 })]
      : [svg('circle', { class: 'zf-eye', cx: 14, cy: 18, r: 4 }), svg('circle', { class: 'zf-pupil', cx: 13, cy: 19, r: 1.6 }), svg('circle', { class: 'zf-eye', cx: 27, cy: 17, r: 3 }), svg('circle', { class: 'zf-pupil', cx: 28, cy: 17, r: 1.2 })]),
    svg('path', { class: 'zf-line', d: variant ? 'M12 31 Q20 27 29 31 M15 29.5 V32.5 M20 28.5 V31.5 M25 29.5 V32.5' : 'M12 29 L28 31 M15 28 V32 M19.5 28.5 V32.5 M24 29 V33' }));
}

/** 해골 아이콘 뒤 독가스 방울 [x, 크기, 지연, 옆 흐름, 색]. 밝은 연두와 짙은 초록을 섞어 초록 바탕에서도 보이게 한다(CSS .sk-gas) */
const GAS = [
  [-6, 12, '0s', -8, '#d8ff5a'], [5, 14, '-.15s', 7, '#0b5a2e'], [0, 11, '-.3s', 1, '#c4f74a'],
  [-4, 15, '-.45s', -11, '#127a3f'], [7, 11, '-.6s', 11, '#e6ff8a'], [-1, 13, '-.75s', -3, '#0e6634'],
  [3, 12, '-.9s', 5, '#d8ff5a'], [-7, 10, '-1.05s', -6, '#0b5a2e'], [2, 15, '-1.2s', 2, '#b6f03c']
];

/** 조작법 키보드 아이콘의 키 자리 [x, y, 폭, 높이]. 키마다 다른 박자로 불이 들어온다(CSS .sk-keys-lit) */
const KEYS_LIT = [[4.6, 9.2, 3.2, 2.6], [8.6, 9.2, 3.2, 2.6], [12.6, 9.2, 3.2, 2.6], [16.6, 9.2, 3.2, 2.6], [7, 12.8, 10, 2.4]];

/** 기록 버튼의 폴더: 뒤판·서류·앞판 세 겹. 마우스를 올리면 앞판이 열리고 서류가 올라온다(CSS .sk-folder) */
function folderIcon() {
  return svg('svg', { viewBox: '0 0 24 24', class: 'sk-uico sk-folder', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { class: 'sk-f-fill', d: 'M3 5.5 H9.5 L11.5 7.5 H21 V20 H3 Z' }),
    svg('g', { class: 'sk-f-paper' }, svg('rect', { class: 'sk-f-fill', x: 6, y: 8.5, width: 12, height: 10 }), svg('path', { d: 'M8.5 11.5 H15.5 M8.5 14 H13.5' })),
    svg('path', { class: 'sk-f-front sk-f-fill', d: 'M3 11 H21 V20 H3 Z' }));
}

/**
 * 게임 제목: 소유자 디자인의 WARHOP 스텐실 글자(assets/brand/wordmark.png). 읽는 이름은 alt로 둔다.
 * 주소는 이 모듈 기준으로 만든다. 페이지 기준 상대 경로면 dev/ 아래 미리보기 화면에서 dev/assets/…를 찾아 404가 난다
 */
const WORDMARK_URL = new URL('../../assets/brand/wordmark.png', import.meta.url).href;
function brandTitle(name) {
  return h('h1', { class: 'sk-brand-title sk-brand-title--logo' },
    h('img', { class: 'sk-brand-wordmark', src: WORDMARK_URL, alt: name, width: 719, height: 143, decoding: 'async' }));
}

export function createMenu(ctx) {
  const modal = createModal();
  const settingsPanel = createSettingsPanel(ctx, { onClose: () => modal.close() });
  const controlsPanel = createControlsPanel({ onClose: () => modal.close() });
  const feedbackPanel = createFeedbackPanel(ctx, { onClose: () => modal.close(), where: 'menu', onSeen: () => setReplyDot(false) });
  const rankingPanel = createRankingPanel(ctx, { onClose: () => modal.close(), onLogin: () => { modal.close(); openMyPage('record'); } });

  const start = (action) => ctx.emit(action, { name: ctx.playerName, account: !!ctx.account });

  // ---------- 좀비 물량 막기 고르기: 같이 하기(공개 방) · 혼자 하기 중 하나를 고르고 [확인] ----------
  let zombieBlock = '';
  let zombiePick = 'menu:zombieRoom';
  function zombieOpt(icon, label, sub, action, cls = '') {
    const subEl = h('span', { class: 'sk-zpick-sub', text: sub });
    const el = h('button', { type: 'button', class: 'sk-zpick-opt' + (cls ? ' ' + cls : ''), role: 'radio', 'aria-checked': 'false',
      onclick: () => { zombiePick = action; paintZombiePick(); } },
      h('span', { class: 'sk-zpick-ico', 'aria-hidden': 'true' }, uiIcon(icon)),
      h('span', { class: 'sk-zpick-txt' },
        h('span', { class: 'sk-zpick-label', text: label }),
        subEl));
    return { el, subEl, action };
  }
  const zombieRoom = zombieOpt('squad', t('menu.zombieRoom'), ZOMBIE_ROOM_SUB, 'menu:zombieRoom', 'sk-zpick-opt--room');
  const zombieSolo = zombieOpt('solo', t('menu.zombieSolo'), ZOMBIE_SOLO_SUB, 'menu:zombie');
  /** 시트를 먼저 닫고(포커스가 메뉴로 돌아온 뒤) 고른 쪽을 알린다 */
  const zombieOk = btn(t('menu.ok'), () => { modal.close(); start(zombiePick); }, 'sk-btn--primary sk-zpick-ok');
  const zombieNote = h('p', { class: 'sk-zpick-note', role: 'status', hidden: true });
  const zombieSheet = sheet({
    title: t('menu.zombieTitle'),
    onClose: () => modal.close(),
    cls: 'sk-zpick',
    body: [h('div', { class: 'sk-zpick-opts', role: 'radiogroup', 'aria-label': t('menu.zombieModeAria') }, zombieRoom.el, zombieSolo.el), zombieNote, zombieOk],
  });
  function paintZombiePick() {
    for (const o of [zombieRoom, zombieSolo]) {
      const on = o.action === zombiePick;
      o.el.classList.toggle('is-on', on);
      o.el.setAttribute('aria-checked', on ? 'true' : 'false');
      o.el.toggleAttribute('data-autofocus', on);   // 시트를 열면 고른 칸에 포커스
    }
  }
  /** 시트를 열 때마다 같이 하기를 고른 채로 연다(멀티플레이를 못 쓰면 혼자 하기) */
  function openZombieSheet() {
    zombiePick = zombieBlock ? 'menu:zombie' : 'menu:zombieRoom';
    paintZombiePick();
    modal.open(zombieSheet);
  }
  /** 멀티플레이를 못 쓰면 '같이 하기'를 끄고 사유를 보여 준다(혼자 하기는 언제나 된다) */
  function syncZombieSheet(block) {
    zombieBlock = block;
    zombieRoom.el.disabled = !!block;
    setText(zombieRoom.subEl, block ? UNAVAILABLE : ZOMBIE_ROOM_SUB);
    setText(zombieNote, typeof block === 'string' ? block : '');
    zombieNote.hidden = !zombieNote.textContent;
    if (block && zombiePick === 'menu:zombieRoom') zombiePick = 'menu:zombie';
    paintZombiePick();
  }

  // ---------- 요원 기록부(마이페이지) 열기 ----------
  /**
   * 마이페이지를 열고 고른 탭('codex' | 'record')을 보인다. menu:mypage를 받은 쪽(game/index.js)이 바로 마이페이지를 열면
   * 이어서 그 탭으로 바꾼다(ui/mypage.js의 ctx.hooks.myPageTab, 모르는 탭 이름은 도감). 마이페이지가 열리지 않았으면 아무 일도 없다
   */
  function openMyPage(tab) {
    start('menu:mypage');
    if (typeof ctx.hooks.myPageTab === 'function') ctx.hooks.myPageTab(tab);
  }

  // ---------- 오른쪽 위: 프로필(아이콘 · 대원 이름 · 포인트) = 마이페이지를 기록 탭으로 여는 단추 ----------
  // 단추를 읽는 이름은 '내 정보 열기'이고, 이름과 포인트는 단추 설명으로 읽힌다(aria-describedby)
  const nameText = h('strong', { class: 'sk-name-text', id: 'sk-player-name' });
  const points = pointsBadge('sk-points--strip');
  points.el.id = 'sk-player-points';
  // 받은 친구 요청 점(ui/friends.js와 같은 모양). 숫자는 눈으로만, 읽는 글자는 숨긴 칸이 준다
  const friendNum = h('span', { 'aria-hidden': 'true' });
  const friendSr = h('span', { class: 'sk-vh' });
  const friendDot = h('span', { class: 'sk-fr-dot sk-fr-dot--menu', id: 'sk-player-friends', hidden: true }, friendNum, friendSr);
  const playerBtn = h('button', {
    type: 'button', class: 'sk-player', 'aria-label': t('menu.profileAria'), 'aria-describedby': 'sk-player-name sk-player-points',
    onclick: () => openMyPage(friendDot.hidden ? 'record' : 'friends'),
  }, h('span', { class: 'sk-name-ico' }, uiIcon('user')), nameText, points.el, friendDot);
  function paintFriendDot() {
    const fr = ctx.account && ctx.account.friends;
    if (fr && !playerBtn.disabled) fr.refresh({ maxAgeMs: LIST_POLL_MS });
    const n = fr ? fr.incomingCount : 0;
    friendDot.hidden = !n;
    setText(friendNum, n > 9 ? '9+' : n ? String(n) : '');
    setText(friendSr, n ? t('friends.dotAria', { n }) : '');
    // 단추 설명은 점이 보일 때만 받은 요청 수를 더한다(없을 때는 닉네임과 포인트만 읽힌다)
    playerBtn.setAttribute('aria-describedby', n ? 'sk-player-name sk-player-points sk-player-friends' : 'sk-player-name sk-player-points');
  }

  // ---------- 출격(멀티플레이)과 레일 버튼 ----------
  const multiBtn = menuBtn('globe', t('menu.multi'), MULTI_SUB, () => start('menu:multi'), 'sk-menu-btn--main sk-deploy', '',
    h('span', { class: 'sk-deploy-kicker', 'aria-hidden': 'true' }, h('span', { class: 'sk-deploy-arrow' }, uiIcon('deploy'))));
  addDeployRun(multiBtn.el);
  const sandboxBtn = menuBtn('target', t('menu.sandbox'), t('menu.sandboxSub'), () => start('menu:sandbox'), 'sk-menu-btn--wide sk-menu-btn--range');
  sandboxBtn.iconBox.append(h('span', { class: 'sk-shot', 'aria-hidden': 'true' }));
  // 같이 하기(공개 좀비 방) · 혼자 하기(좀비 모드를 고른 연습장 시트)를 고르는 시트를 연다. 글에 '연습장'을 넣지 않는다(QA가 글로 버튼을 찾는다)
  const zombieBtn = menuBtn('skull', t('menu.zombieTitle'), t('menu.zombieSub'), openZombieSheet, 'sk-menu-btn--wide sk-menu-btn--zombie');
  zombieBtn.iconBox.append(h('span', { class: 'sk-gas', 'aria-hidden': 'true' },
    ...GAS.map(([x, s, d, dx, c]) => h('i', { style: `--x:${x}px;--s:${s}px;--d:${d};--dx:${dx}px;--c:${c}` }))));
  zombieBtn.el.append(h('span', { class: 'sk-zombie-peek', 'aria-hidden': 'true' },
    h('span', { class: 'z' }, zombieFace(0)), h('span', { class: 'z' }, zombieFace(1))));
  const shopBtn = menuBtn('armory', t('menu.shop'), t('menu.shopSub'), () => start('menu:shop'), 'sk-menu-btn--sub sk-menu-btn--shop');
  for (const k of ['rifle', 'grenade', 'knife']) shopBtn.iconBox.append(uiIcon(k, 'sk-arm sk-arm--' + k));
  const settingsBtn = menuBtn('gear', t('menu.settings'), t('menu.settingsSub'), () => {
    settingsPanel.refresh();
    modal.open(settingsPanel.el);
  }, 'sk-menu-btn--sub sk-menu-btn--setup');
  const controlsBtn = menuBtn('keys', t('menu.controls'), document.documentElement.classList.contains('pc-touch') ? t('menu.controlsSubTouch') : t('menu.controlsSub'), () => { controlsPanel.refresh(); modal.open(controlsPanel.el); }, 'sk-menu-btn--sub sk-menu-btn--keys');
  controlsBtn.iconBox.append(svg('svg', { viewBox: '0 0 24 24', class: 'sk-keys-lit', 'aria-hidden': 'true', focusable: 'false' },
    ...KEYS_LIT.map(([x, y, width, height]) => svg('rect', { x, y, width, height, rx: 0.4,
      style: `--t:${(0.8 + Math.random() * 0.9).toFixed(2)}s;--d:${(-Math.random() * 1.5).toFixed(2)}s` }))));
  // 도감: 요원 기록부(마이페이지)를 도감 탭으로 연다. 전적·닉네임·장비가 있는 기록 탭은 오른쪽 위 프로필이 연다
  const recordBtn = menuBtn('file', t('menu.record'), t('menu.recordSub'), () => openMyPage('codex'), 'sk-menu-btn--sub sk-menu-btn--record');
  recordBtn.iconBox.replaceChildren(folderIcon());
  // 랭킹(서버가 있을 때만): 게임 서버가 서명한 결과로 센 주간, 시즌 순위(ui/ranking.js, docs/RANKING_PLAN.md)
  const rankBtn = menuBtn('trophy', t('rank.menu'), t('rank.menuSub'), () => { rankingPanel.refresh(); modal.open(rankingPanel.el); }, 'sk-menu-btn--sub sk-menu-btn--rank');
  const feedbackBtn = menuBtn('mail', t('menu.feedback'), FEEDBACK_SUB, () => {
    feedbackPanel.refresh();
    modal.open(feedbackPanel.el);
  }, 'sk-menu-btn--sub sk-menu-btn--feedback', 'COMMS');
  const multiNote = h('p', { class: 'sk-menu-note', role: 'status' });

  // ---------- 무대: game/lobby-battle.js가 전투 장면 캔버스를 operatorStage에 붙인다(마지막 생존자 = data-avatar) ----------
  const operatorStage = h('div', { class: 'sk-operator-stage', 'data-operator-stage': '', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'sk-cmd-stage' }, operatorStage);

  // 운영자의 새 답 표시
  let replyCheckAt = 0;
  function setReplyDot(on) {
    feedbackBtn.el.classList.toggle('has-new', !!on);
    setText(feedbackBtn.subEl, on ? FEEDBACK_NEW : FEEDBACK_SUB);
  }
  function checkReplies() {
    const a = ctx.account;
    if (!a || a.feedbackBox !== 'open' || typeof a.myFeedback !== 'function') return;
    if (!readFeedbackLocal().sent || Date.now() - replyCheckAt < REPLY_CHECK_MS) return;
    replyCheckAt = Date.now();
    a.myFeedback()
      .then((r) => { if (r && r.ok && latestReplyAt(r.items) > readFeedbackLocal().seen) setReplyDot(true); })
      .catch(() => { /* 다음 확인 때 다시 */ });
  }

  const el = h('section', { class: 'sk-screen sk-page sk-menu', hidden: true, 'aria-label': t('menu.commandAria') },
    h('div', { class: 'sk-cmd' },
      h('header', { class: 'sk-cmd-strip' },
        h('div', { class: 'sk-brand' },
          brandTitle(loc(BRAND, 'name'))),
        playerBtn),
      h('nav', { class: 'sk-menu-nav', 'aria-label': t('menu.navAria') },
        multiBtn.el,
        h('div', { class: 'sk-cmd-rail' },
          sandboxBtn.el, zombieBtn.el,
          shopBtn.el, settingsBtn.el, controlsBtn.el, recordBtn.el, rankBtn.el, feedbackBtn.el)),
      stage,
      multiNote,
      h('p', { class: 'sk-menu-ver', text: 'v' + VERSION })),
    modal.el);


  /** 왜 멀티플레이를 못 쓰는지. 빈 문자열이면 쓸 수 있다. 문자열이 아닌 참이면 사유 없이 끈다. */
  function multiBlock(p) {
    if (ctx.account && !ctx.account.remoteEnabled) return NO_SERVER_NOTE;
    return p.multiDisabled || '';
  }

  function render(p) {
    const profile = ctx.account ? ctx.account.profile : null;
    const name = (profile && profile.nickname) || p.name || ctx.playerName || t('menu.player');
    ctx.setPlayerName(name);
    setText(nameText, ctx.playerName);
    points.el.hidden = !profile;
    if (profile) points.set(profile.points);
    const a = ctx.account;
    operatorStage.dataset.avatar = (avatarById(a && a.loadout && a.loadout.avatar) || avatarById(DEFAULT_AVATAR)).id;
    // 계정이 없으면(마이페이지를 쓰지 않는 UI) 프로필은 누를 수 없고 이름만 보인다
    playerBtn.disabled = !ctx.account;
    paintFriendDot();
    recordBtn.el.hidden = !ctx.account;
    shopBtn.el.hidden = !ctx.account;
    // 건의는 온라인 서버로만 간다
    feedbackBtn.el.hidden = !ctx.account || !ctx.account.remoteEnabled;
    rankBtn.el.hidden = !ctx.account || !ctx.account.remoteEnabled || !ctx.account.ranking;
    if (!feedbackBtn.el.hidden) checkReplies();

    const block = multiBlock(p);
    multiBtn.el.disabled = !!block;
    multiBtn.el.classList.toggle('is-locked', !!block);
    multiBtn.iconBox.replaceChildren(...(block ? [uiIcon('lock')] : [uiIcon('globe'), globeFlow()]));
    setText(multiBtn.subEl, block ? UNAVAILABLE : MULTI_SUB);
    el.classList.toggle('is-offline', !!block);
    setText(multiNote, typeof block === 'string' ? block : '');
    multiNote.hidden = !multiNote.textContent;
    syncZombieSheet(block);
  }

  const screen = makeScreen(el, {
    render,
    onShow: () => {},
    onHide: () => { modal.close(); },
  });
  /** 배경 무대. game/lobby-battle.js가 이 요소 안에 캔버스를 넣는다(크기는 CSS가 정한다) */
  screen.operatorStage = operatorStage;
  return screen;
}
