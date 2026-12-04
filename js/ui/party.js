/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 파티(S1.5) 화면. 따라가기 확인 창, 대기실과 로비 위 파티 띠, 짧은 알림, 대기실 명단의 파티 표시(ctx.hooks.partyHas)를 맡고,
 *          두뇌(js/game/party.js)를 세션(ui.party)과 초대 흐름(ctx.hooks.inviteJoin, ctx.hooks.inviteOffer)에 잇는다. 설계는 docs/PARTY_PLAN.md 9절.
 *          따라가기는 언제나 사용자가 [따라가기]를 눌러야 한다(기본 초점은 [여기 있기]). 이름과 방 이름은 textContent로만 그린다.
 */
/**
 * js/ui/index.js가 화면을 만든 뒤 한 번 부른다: const party = createPartyUI(ctx, screens); api.party = party.api; cleanups.push(party.dispose)
 * 따라가기 확인 창은 메뉴, 로비, 대기실, 결과 화면에서만 띄운다. 경기 중이거나 닉네임을 정하는 중이면 그 화면으로 올 때까지 미룬다.
 * [따라가기]: 대기실이나 결과 화면이면 방에서 나온 뒤(room:leave), 초대 흐름(invite.js)이 그 방을 찾아 들어간다.
 *             공개 방은 다시 묻지 않고, 비밀번호 방은 비밀번호 칸이 있는 초대 확인 창이 뜬다.
 */
import { h, btn, setText } from './dom.js';
import { createModal, sheet } from './parts.js';
import { uiIcon } from './icons.js';
import { createPartyCore } from '../game/party.js';
import { addPartyStats } from './party-stats.js';
import { t } from '../core/i18n.js';

const STYLE_ATTR = 'data-sk-party';
/** 알림을 띄워 두는 시간 */
export const PARTY_TOAST_MS = 5000;
/** 미뤄 둔 따라가기 제안을 띄울 수 있는지 보는 간격 */
const TICK_MS = 500;
const FOLLOW_SCREENS = ['menu', 'lobby', 'room', 'results'];
const STRIP_SCREENS = ['lobby', 'room'];

/** css/party.css를 한 번만 붙인다 */
function ensurePartyStyles() {
  if (typeof document === 'undefined' || !document.head || document.querySelector(`link[${STYLE_ATTR}]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/party.css', import.meta.url).href;
  link.setAttribute(STYLE_ATTR, '');
  document.head.append(link);
}

/**
 * @param {object} ctx UI 내부 ctx(root, emit, later, every, cancel, account, hooks, playerName)
 * @param {object} screens UI 화면(visible, el, update)
 * @param {{ injectCss?: boolean, coreOptions?: object }} [opt] coreOptions = 두뇌에 더할 옵션(시험용 link, now, crypto)
 * @returns {{ api: object, dispose: () => void }} api = 세션이 쓰는 ui.party
 */
export function createPartyUI(ctx, screens, opt = {}) {
  if (opt.injectCss !== false) ensurePartyStyles();
  let disposed = false;
  let offer = null;       // 따라가기 제안(두뇌의 'follow')
  let shownQ = 0;         // 지금 확인 창에 띄운 제안의 순번
  let quietClose = false; // 확인 창을 사용자 답 없이 닫는 중(미루기)
  let tick = 0;
  let toastTimer = 0;

  const nickname = () => (ctx.account && ctx.account.profile && ctx.account.profile.nickname) || ctx.playerName || '';
  const core = createPartyCore({
    name: nickname,
    record: (res) => { const a = ctx.account; if (a && a.profile) addPartyStats(a.profile, res); },
    later: (fn, ms) => ctx.later(fn, ms),
    cancel: (id) => ctx.cancel(id),
    log: (...a) => console.info('[party]', ...a),
    ...(opt.coreOptions || {}),
    emit: onCore
  });

  /* ---------------- 알림 ---------------- */
  const toastEl = h('div', { class: 'sk-party-toast', role: 'status', 'aria-live': 'polite', hidden: true });
  ctx.root.append(toastEl);
  function showToast(text) {
    if (!text || (screens.hud && screens.hud.visible)) return;   // 경기 중에는 띄우지 않는다(파티 띠가 상태를 보여 준다)
    setText(toastEl, text);
    toastEl.hidden = false;
    if (toastTimer) ctx.cancel(toastTimer);
    toastTimer = ctx.later(hideToast, PARTY_TOAST_MS);
  }
  function hideToast() {
    if (toastTimer) { ctx.cancel(toastTimer); toastTimer = 0; }
    toastEl.hidden = true;
  }

  /* ---------------- 파티 띠(로비, 대기실) ---------------- */
  function makeStrip(screen) {
    const count = h('span', { class: 'sk-party-count' });
    const list = h('ul', { class: 'sk-party-list', 'aria-label': t('room.party.members') });
    const goBtn = btn(t('room.party.goLeader'), () => goLeader(), 'sk-btn--sm sk-party-go');
    const leaveBtn = btn(t('room.party.leave'), () => core.leave(), 'sk-btn--sm sk-btn--ghost sk-party-leave');
    const el = h('section', { class: 'sk-party-strip', hidden: true, 'aria-label': t('room.party.title') },
      h('span', { class: 'sk-party-head' }, uiIcon('squad'), count),
      list,
      h('span', { class: 'sk-party-actions' }, goBtn, leaveBtn));
    const inner = screen.el.querySelector('.sk-page-inner') || screen.el;
    const bar = inner.querySelector('.sk-bar');
    if (bar && bar.parentNode === inner) bar.after(el); else inner.prepend(el);
    return { el, count, list, goBtn, leaveBtn };
  }
  const strips = STRIP_SCREENS.filter((n) => screens[n] && screens[n].el).map((n) => makeStrip(screens[n]));

  function chip(m) {
    const cls = 'sk-party-chip' + (m.leader ? ' is-leader' : '') + (m.here || m.me ? '' : ' is-away');
    const title = m.leader ? t('room.party.leaderTag') : m.here || m.me ? null : t('room.party.away');
    return h('li', { class: cls, title }, m.leader ? uiIcon('crown') : null, h('span', { text: m.name || t('room.playerFallback') }));
  }

  function renderStrips() {
    const v = core.view();
    const show = !!v && v.size >= 2;
    for (const s of strips) {
      s.el.hidden = !show;
      if (!show) continue;
      setText(s.count, t('room.party.count', { n: v.size }));
      s.list.replaceChildren(...v.members.map(chip));
      s.goBtn.hidden = !v.leaderRoom;
      setText(s.leaveBtn, v.leader ? t('room.party.end') : t('room.party.leave'));
    }
  }

  /** 대기실 명단의 파티 표시를 다시 그린다(명단은 ctx.hooks.partyHas를 본다) */
  function refreshRoster() {
    if (screens.room && screens.room.visible && typeof screens.room.update === 'function') screens.room.update();
  }

  /* ---------------- 따라가기 확인 창 ---------------- */
  const modal = createModal();
  modal.el.classList.add('sk-party-modal');
  ctx.root.append(modal.el);

  /** 지금 확인 창을 띄워도 되는가: 메뉴, 로비, 대기실, 결과 화면이고 닉네임 게이트가 닫혀 있을 때 */
  function canAsk() {
    if (screens.nickname && screens.nickname.visible) return false;
    if (screens.hud && screens.hud.visible) return false;
    return FOLLOW_SCREENS.some((n) => screens[n] && screens[n].visible);
  }

  function closeModal() {
    if (!modal.isOpen) return;
    quietClose = true;
    modal.close();
    quietClose = false;
  }

  function syncFollow() {
    const f = offer;
    if (!f) { shownQ = 0; closeModal(); setTick(false); return; }
    if (!canAsk()) { shownQ = 0; closeModal(); setTick(true); return; }   // 미룬다
    setTick(true);
    if (shownQ === f.q && modal.isOpen) return;
    openFollow(f);
  }

  function setTick(on) {
    if (on && !tick) tick = ctx.every(syncFollow, TICK_MS);
    else if (!on && tick) { ctx.cancel(tick); tick = 0; }
  }

  function openFollow(f) {
    const goBtn = btn(t('room.party.follow.go'), () => answer(true), 'sk-btn--primary sk-party-follow-go');
    const stayBtn = btn(t('room.party.follow.stay'), () => answer(false), 'sk-btn--ghost sk-party-follow-stay', { 'data-autofocus': '' });
    const body = h('div', { class: 'sk-create sk-party-follow' },
      h('p', { class: 'sk-party-ask', text: t('room.party.follow.ask', { name: f.leaderName || t('room.party.leaderTag') }) }),
      h('p', { class: 'sk-chips' },
        h('span', { class: 'sk-chip sk-party-follow-room' }, uiIcon(f.locked ? 'lock' : 'squad'), h('span', { text: f.roomName || t('room.party.follow.unnamed') }))),
      f.locked ? h('p', { class: 'sk-set-hint sk-party-follow-locked', text: t('room.party.follow.locked') }) : null,
      h('p', { class: 'sk-set-hint', text: t('room.party.follow.note') }),
      h('div', { class: 'sk-form-actions' }, stayBtn, goBtn));
    closeModal();
    hideToast();   // 알림이 확인 창의 물음을 가리지 않게
    shownQ = f.q;
    modal.open(sheet({ title: t('room.party.follow.title'), onClose: () => answer(false), body, cls: 'sk-party-follow-sheet' }), () => {
      if (!quietClose && shownQ) answer(false);   // Esc, 바깥 누름 = 여기 있기
    });
  }

  /** 사용자의 답. go면 그 방으로 간다 */
  function answer(go) {
    const q = shownQ;
    shownQ = 0;
    closeModal();
    if (!q) return;
    const dest = core.decide(q, go);
    if (go && dest) travel(dest);
  }

  /** 그 방으로 간다: 방 안이면 먼저 나오고, 초대 흐름이 방을 찾아 들어간다 */
  function travel(dest) {
    const offerHook = ctx.hooks.inviteOffer;
    if (typeof offerHook !== 'function' || !dest || !dest.roomId) return;
    const inRoom = !!((screens.room && screens.room.visible) || (screens.results && screens.results.visible));
    if (inRoom) ctx.emit('room:leave', {});
    offerHook(dest.roomId, 'party', { confirmed: !dest.locked });
  }

  /** [파티장에게 가기]: 누른 것이 곧 확인이다 */
  function goLeader() {
    const dest = core.leaderRoom();
    if (dest) travel(dest);
  }

  /* ---------------- 두뇌 이벤트 ---------------- */
  function onCore(ev, data) {
    if (disposed) return;
    if (ev === 'follow') { offer = data || null; syncFollow(); return; }
    if (ev === 'toast') {
      if (!data || !data.key) return;
      console.info('[party] toast', data.key);
      showToast(t(data.key, data.vars || {}));
      return;
    }
    if (ev === 'change') { renderStrips(); refreshRoster(); }
  }

  ctx.hooks.partyHas = (id) => core.has(id);
  ctx.hooks.inviteJoin = (roomId, source) => core.inviteJoin(roomId, source);
  const hooks = { partyHas: ctx.hooks.partyHas, inviteJoin: ctx.hooks.inviteJoin };

  /** 세션(js/game/session.js)이 쓰는 값: ui.party */
  const api = {
    attach: (room, o) => core.attach(room, o),
    detach: () => core.detach(),
    has: (id) => core.has(id),
    teamFor: (list, me, cap) => core.teamFor(list, me, cap),
    noteMatch: (m) => core.noteMatch(m),
    view: () => core.view(),
    get follow() { return core.follow; },
    debug: () => core.debug()
  };

  function dispose() {
    if (disposed) return;
    disposed = true;
    setTick(false);
    if (toastTimer) { ctx.cancel(toastTimer); toastTimer = 0; }
    closeModal();
    core.dispose();
    for (const [k, fn] of Object.entries(hooks)) if (ctx.hooks[k] === fn) delete ctx.hooks[k];
    modal.el.remove();
    toastEl.remove();
    for (const s of strips) s.el.remove();
  }

  return { api, dispose, core };
}
