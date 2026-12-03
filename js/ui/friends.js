/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 친구 목록 화면(docs/SOCIAL_PLAN.md 5절 S2). 마이페이지 친구 탭(createFriendsPanel)과 기록 탭의 친구 코드 줄,
 *          친구와 같이 하기(createFriendPlay): 로비를 열어 친구가 만든 방을 찾아 들어가고, 없으면 내가 방을 만든 뒤 대기실에 초대 링크 복사 띠를 띄운다.
 *          데이터와 서버 결과는 account.friends(js/account/friends.js). 남이 정한 이름은 textContent로만 그린다. 스타일은 css/friends.css(처음 쓸 때 붙인다).
 *          초대 링크 만들기(friendInviteLink)와 복사(copyText)는 파티 초대 링크(#90의 js/platform/web.js buildInviteLink, js/ui/invite.js copyText)와 같은 모양이다.
 *          #90이 머지되면 그 함수로 바꾼다.
 */
import { h, btn, setText, num, modeKey } from './dom.js';
import { avatarArtEl, createModal, sheet } from './parts.js';
import { uiIcon } from './icons.js';
import { onlineState } from './online.js';
import { PASSWORD_MAX } from '../net/secret.js';
import { FRIEND_LIMITS, seenText } from '../account/friends.js';
import { DEFAULT_AVATAR, avatarById } from '../core/avatar-defs.js';
import { TEAM_IDS } from '../core/consts.js';
import { platform } from '../platform/index.js';
import { t } from '../core/i18n.js';

const STYLE_ATTR = 'data-sk-friends';
/** 방 번호 모양. js/net/room.js의 ROOM_ID_RE와 같다 */
const ROOM_ID_RE = /^[a-z0-9_-]{1,40}$/i;
/** 친구 코드 입력칸의 보기(코드 글자표에 맞는 모양) */
const CODE_EXAMPLE = 'WH-7K3Q-9P';
/** 붙여 넣은 코드에 띄어쓰기가 섞여도 받는다(모양은 account/friends.js normalizeFriendCode가 고른다) */
const CODE_INPUT_MAX = 24;
/** 방 인원을 모를 때(ui/lobby.js ROOM_MAX와 같다) */
const ROOM_MAX = 6;

/** 같이 하기: 상태를 보는 간격 */
export const PLAY_TICK_MS = 250;
/** 로비 화면이 뜨기를 기다리는 시간 */
export const PLAY_OPEN_WAIT_MS = 15000;
/** 방 목록을 받은 뒤 친구 방이 목록에 나타나기를 더 기다리는 시간(로비 목록이 늦게 찰 수 있다) */
export const PLAY_GRACE_MS = 4000;
/** 로비가 뜬 뒤 친구 방을 찾는 데 쓰는 최대 시간 */
export const PLAY_FIND_LIMIT_MS = 25000;
/** 로비 알림 줄을 띄워 두는 시간 */
export const PLAY_NOTICE_MS = 10000;
/** 친구 방을 못 찾은 뒤, 이 시간 안에 들어간 대기실에 초대 띠를 띄운다 */
export const INVITE_ARM_MS = 5 * 60 * 1000;

/**
 * css/friends.css를 한 번만 붙인다. fps.css 바로 뒤에 둔다: fps.css는 body 끝에 있어서 head에 붙이면
 * 같은 세기의 규칙(.sk-av-art 크기, .sk-input 등)에서 fps.css가 이긴다
 */
export function ensureFriendStyles(doc = globalThis.document) {
  if (!doc || !doc.head || doc.querySelector(`link[${STYLE_ATTR}]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/friends.css', import.meta.url).href;
  link.setAttribute(STYLE_ATTR, '');
  const main = doc.querySelector('link[data-sk-ui], link[href$="fps.css"]');
  if (main && main.parentNode) main.after(link);
  else doc.head.append(link);
}

/**
 * 웹 초대 링크: 지금 주소의 경로에 ?join=<방 번호> 하나만 붙인다. 다른 인자와 조각(#)은 뗀다. 닉네임, 토큰, 비밀번호는 넣지 않는다.
 * 방 번호가 틀리거나 주소를 읽을 수 없으면 null. #90의 buildInviteLink와 같다(#90 머지 뒤 그 함수로 바꾼다)
 */
export function friendInviteLink(href, roomId) {
  const id = typeof roomId === 'string' && ROOM_ID_RE.test(roomId) ? roomId : null;
  if (!id) return null;
  let url;
  try { url = new URL(String(href || '')); } catch (_) { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return `${url.origin}${url.pathname}?join=${encodeURIComponent(id)}`;
}

/**
 * 지금 쓰는 곳의 방 초대 링크. 포털은 포털이 주는 링크(itch처럼 링크가 없으면 null: 방 번호를 알린다), 그 밖의 웹은 friendInviteLink.
 * @param {string} roomId
 * @param {{ pf?: object, href?: string }} [o] 시험에서 가짜 창구와 주소를 넣는다
 */
export function roomInviteLink(roomId, { pf = platform, href = globalThis.location && globalThis.location.href } = {}) {
  if (typeof roomId !== 'string' || !ROOM_ID_RE.test(roomId)) return null;
  if (pf && pf.isPortal) {
    let link = null;
    try { link = pf.inviteLink(roomId); } catch (_) { link = null; }
    return typeof link === 'string' && link ? link : null;
  }
  return friendInviteLink(href, roomId);
}

/**
 * 글자를 클립보드에 넣는다. 클립보드 API가 막힌 곳(권한 없는 iframe 등)에서는 보이지 않는 입력칸과 execCommand('copy')로 한 번 더 해 본다.
 * #90의 copyText와 같다(#90 머지 뒤 그 함수로 바꾼다). → Promise<boolean> 넣었으면 true
 */
export async function copyText(text, { doc = globalThis.document, nav = globalThis.navigator } = {}) {
  const s = String(text == null ? '' : text);
  if (!s) return false;
  try {
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(s);
      return true;
    }
  } catch (_) { /* 아래 방법으로 한 번 더 */ }
  if (!doc || !doc.body || typeof doc.execCommand !== 'function') return false;
  const prev = doc.activeElement;
  const ta = doc.createElement('textarea');
  ta.value = s;
  ta.setAttribute('readonly', '');
  ta.setAttribute('aria-hidden', 'true');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  doc.body.append(ta);
  let ok = false;
  try { ta.select(); ok = !!doc.execCommand('copy'); } catch (_) { ok = false; }
  ta.remove();
  if (prev && typeof prev.focus === 'function') { try { prev.focus({ preventScroll: true }); } catch (_) { /* 복사 결과는 그대로 */ } }
  return ok;
}

const countOf = (v) => (Array.isArray(v) ? v.length : num(v, 0));
const nameKey = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

/**
 * 찾은 방에 지금 들어갈 수 있는가. 로비 목록의 참가 단추와 같은 규칙이다(ui/lobby.js roomRow).
 * @returns {'missing'|'full'|'playing'|'join'} playing은 팀전, 폭파 미션 경기 중(개인전, 좀비 방은 경기 중에도 들어간다)
 */
export function roomVerdict(room) {
  if (!room) return 'missing';
  const max = Math.max(1, num(room.max, ROOM_MAX));
  if (countOf(room.players) >= max) return 'full';
  const mode = modeKey(room.mode);
  if (room.status === 'playing' && mode !== 'ffa' && mode !== 'zombie') return 'playing';
  return 'join';
}

/**
 * 로비 방 목록에서 친구가 만든 방을 찾는다. 로비 목록에 있는 사람 정보는 방장 이름뿐이라 방장인 방만 찾는다(대소문자는 가리지 않는다).
 * 같은 이름의 방이 여럿이면 지금 들어갈 수 있는 방을 먼저 고른다. 방 번호 모양이 틀린 줄은 버린다
 */
export function findFriendRoom(rooms, name) {
  const want = nameKey(name);
  if (!want || !Array.isArray(rooms)) return null;
  const hosted = rooms.filter((r) => !!r && typeof r.roomId === 'string' && ROOM_ID_RE.test(r.roomId) && nameKey(r.hostName) === want);
  return hosted.find((r) => roomVerdict(r) === 'join') || hosted[0] || null;
}

/** 탭 전체를 가리는 상태 글자(목록을 받기 전, 쓸 수 없을 때) */
const GATE_TEXT = Object.freeze({
  off: 'friends.state.off', closed: 'friends.state.closed', noname: 'friends.state.noname',
  idle: 'friends.state.loading', loading: 'friends.state.loading', error: 'friends.state.error'
});

/**
 * 마이페이지 친구 탭. ui/mypage.js가 만든다.
 * @param {object} ctx UI ctx(account, hooks, avatarArt)
 * @param {{ onLink?: () => void }} [o] onLink: 게스트 안내의 [계정 연결하러 가기](기록 탭의 계정 연결 칸으로)
 * @returns {{ el: HTMLElement, codeRow: HTMLElement, badge: HTMLElement, render(): void, onShow(): void, onHide(): void }}
 *   el 친구 탭 내용(tabpanel), codeRow 기록 탭에 넣는 친구 코드 한 줄, badge 탭 이름 옆 받은 요청 수
 */
export function createFriendsPanel(ctx, { onLink } = {}) {
  ensureFriendStyles();
  const fr = () => (ctx.account && ctx.account.friends) || null;
  let confirm = null;     // { code, kind: 'remove' | 'block' } 확인을 묻는 줄
  let listSig = '';
  let arts = [];          // 줄마다 초상(그림이 늦게 준비되면 다시 칠한다)
  let shown = false;

  // ---------- 결과 줄 ----------
  function say(el, r) {
    setText(el, r && r.message ? r.message : '');
    el.classList.toggle('is-ok', !!(r && r.ok));
    el.classList.toggle('is-bad', !!(r && r.ok === false));
  }

  // ---------- 내 친구 코드(친구 탭 위와 기록 탭에 하나씩) ----------
  function codeBlock(cls) {
    const code = h('b', { class: 'sk-fr-code' });
    const note = h('span', { class: 'sk-fr-copynote', role: 'status' });
    const copy = btn(t('friends.copy'), async () => {
      const f = fr();
      const c = f && f.state.code;
      if (!c) return;
      const ok = await copyText(c);
      setText(note, ok ? t('friends.copied') : t('friends.copyFail'));
      note.classList.toggle('is-bad', !ok);
    }, 'sk-btn--sm sk-fr-copy', { 'aria-label': t('friends.copyAria') });
    const el = h('div', { class: 'sk-fr-coderow ' + cls },
      h('span', { class: 'sk-field-label', text: t('friends.codeLabel') }), code, copy, note);
    return {
      el,
      paint(c) {
        setText(code, c || t('friends.codeWait'));
        code.classList.toggle('is-wait', !c);
        copy.disabled = !c;
      }
    };
  }
  const codeMain = codeBlock('sk-fr-coderow--main');
  const codeRecord = codeBlock('sk-fr-coderow--record');

  // 게스트 계정 안내: 구글, 카카오 연결을 쓸 수 있는데 아직 아무것도 잇지 않았을 때만(포털 안에서는 바깥 로그인을 쓰지 않는다)
  const guest = h('div', { class: 'sk-fr-guest', hidden: true },
    h('p', { class: 'sk-set-hint', text: t('friends.guestHint') }),
    typeof onLink === 'function' ? btn(t('friends.linkGo'), () => onLink(), 'sk-btn--sm sk-btn--ghost') : null);
  function paintGuest() {
    const s = onlineState(ctx);
    guest.hidden = !!platform.isPortal || !s || s.status !== 'ready' || !Array.isArray(s.linked) || s.linked.length > 0;
  }

  // ---------- 친구 추가 ----------
  const input = h('input', {
    class: 'sk-input sk-fr-input', type: 'text', maxlength: CODE_INPUT_MAX, placeholder: CODE_EXAMPLE,
    autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': t('friends.codeLabel'),
  });
  const sendBtn = h('button', { type: 'submit', class: 'sk-btn sk-btn--primary sk-fr-send' }, t('friends.send'));
  const addStatus = h('p', { class: 'sk-nick-status sk-fr-status', role: 'status' });
  const addForm = h('form', {
    class: 'sk-fr-add', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      const f = fr();
      if (!f) return;
      const r = await f.request(input.value);
      say(addStatus, r);
      if (r.ok) input.value = '';
    },
  }, input, sendBtn);

  // ---------- 목록 ----------
  const listStatus = h('p', { class: 'sk-nick-status sk-fr-status', role: 'status' });
  const refreshBtn = btn([uiIcon('refresh'), h('span', { text: t('friends.refresh') })], () => { const f = fr(); if (f) f.refresh({ force: true }); }, 'sk-btn--sm sk-btn--ghost');
  const stale = h('div', { class: 'sk-fr-stale', hidden: true },
    h('span', { text: t('friends.state.stale') }));
  const incomingText = h('span');
  const incomingBox = h('div', { class: 'sk-fr-list', role: 'list' });
  const friendsText = h('span');
  const friendsBox = h('div', { class: 'sk-fr-list', role: 'list' });
  const outgoingText = h('span');
  const outgoingBox = h('div', { class: 'sk-fr-list', role: 'list' });
  const outgoingPanel = h('section', { class: 'sk-panel sk-steel sk-fr-outgoing', hidden: true },
    h('h2', { class: 'sk-panel-title' }, uiIcon('deploy'), outgoingText), outgoingBox);
  const blockedText = h('span');
  const blockedBox = h('div', { class: 'sk-fr-list', role: 'list' });
  const blockedPanel = h('section', { class: 'sk-panel sk-steel sk-fr-blocked', hidden: true },
    h('h2', { class: 'sk-panel-title' }, uiIcon('lock'), blockedText), blockedBox);

  /** 한 가지 일(수락, 거절, 삭제, 차단, 취소, 풀기)을 하고 결과를 목록 위에 알린다 */
  async function run(act) {
    const f = fr();
    if (!f) return;
    confirm = null;
    const r = await act(f);
    say(listStatus, r);
    render();
  }
  function ask(code, kind) {
    confirm = { code, kind };
    render();
    const keep = el.querySelector('[data-fr-keep]');
    if (keep) keep.focus({ preventScroll: true });
  }
  function confirmBox(e, kind) {
    const block = kind === 'block';
    return h('div', { class: 'sk-confirm sk-fr-confirm', role: 'alertdialog', 'aria-label': block ? t('friends.block') : t('friends.remove') },
      h('p', { class: 'sk-confirm-text', text: block ? t('friends.blockAsk', { name: e.name }) : t('friends.removeAsk', { name: e.name }) }),
      h('div', { class: 'sk-row' },
        btn(block ? t('friends.blockYes') : t('friends.removeYes'), () => run((f) => (block ? f.block(e.code) : f.remove(e.code, 'remove'))), 'sk-btn--sm sk-btn--danger'),
        btn(t('friends.keep'), () => { confirm = null; render(); }, 'sk-btn--sm sk-btn--ghost', { 'data-fr-keep': '' })));
  }
  function face(e) {
    const art = avatarArtEl(avatarById(e.avatar) || avatarById(DEFAULT_AVATAR), 'sk-fr-av');
    arts.push(art);
    return art.el;
  }
  const asking = (e, kind) => !!confirm && confirm.code === e.code && confirm.kind === kind;
  const roomOf = (name) => (typeof ctx.hooks.friendRoomOf === 'function' ? ctx.hooks.friendRoomOf(name) : null);
  const canPlay = () => typeof ctx.hooks.friendPlay === 'function' && !!ctx.account && ctx.account.remoteEnabled !== false;

  function friendRow(e, busy) {
    const room = roomOf(e.name);
    const play = canPlay();
    return h('div', { class: 'sk-fr-row' + (room ? ' is-inroom' : ''), role: 'listitem' },
      face(e),
      h('div', { class: 'sk-fr-who' }, h('b', { class: 'sk-fr-name', text: e.name }), h('span', { class: 'sk-fr-seen', text: seenText(e.seenMin) })),
      h('div', { class: 'sk-fr-acts' },
        btn(room ? t('friends.playJoin') : t('friends.play'), () => ctx.hooks.friendPlay(e.name), 'sk-btn--sm sk-btn--primary sk-fr-play', {
          disabled: !play, title: play ? t('friends.playHint', { name: e.name }) : t('friends.playOff'),
        }),
        btn(t('friends.remove'), () => ask(e.code, 'remove'), 'sk-btn--sm sk-btn--ghost sk-fr-remove', { disabled: busy }),
        btn(t('friends.block'), () => ask(e.code, 'block'), 'sk-btn--sm sk-btn--ghost sk-fr-block', { disabled: busy })),
      asking(e, 'remove') ? confirmBox(e, 'remove') : asking(e, 'block') ? confirmBox(e, 'block') : null);
  }
  function incomingRow(e, busy) {
    return h('div', { class: 'sk-fr-row', role: 'listitem' },
      face(e),
      h('div', { class: 'sk-fr-who' }, h('b', { class: 'sk-fr-name', text: e.name })),
      h('div', { class: 'sk-fr-acts' },
        btn(t('friends.accept'), () => run((f) => f.respond(e.code, true)), 'sk-btn--sm sk-btn--primary sk-fr-accept', { disabled: busy }),
        btn(t('friends.decline'), () => run((f) => f.respond(e.code, false)), 'sk-btn--sm sk-btn--ghost sk-fr-decline', { disabled: busy }),
        btn(t('friends.block'), () => ask(e.code, 'block'), 'sk-btn--sm sk-btn--ghost sk-fr-block', { disabled: busy })),
      asking(e, 'block') ? confirmBox(e, 'block') : null);
  }
  function outgoingRow(e, busy) {
    return h('div', { class: 'sk-fr-row', role: 'listitem' },
      face(e),
      h('div', { class: 'sk-fr-who' }, h('b', { class: 'sk-fr-name', text: e.name }), h('span', { class: 'sk-fr-seen', text: t('friends.outgoingWait') })),
      h('div', { class: 'sk-fr-acts' },
        btn(t('friends.cancelReq'), () => run((f) => f.remove(e.code, 'cancel')), 'sk-btn--sm sk-btn--ghost sk-fr-cancel', { disabled: busy })));
  }
  function blockedRow(e, busy) {
    return h('div', { class: 'sk-fr-row sk-fr-row--plain', role: 'listitem' },
      h('div', { class: 'sk-fr-who' }, h('b', { class: 'sk-fr-name', text: e.name })),
      h('div', { class: 'sk-fr-acts' },
        btn(t('friends.unblock'), () => run((f) => f.remove(e.code, 'unblock')), 'sk-btn--sm sk-btn--ghost sk-fr-unblock', { disabled: busy })));
  }
  const empty = (key) => h('p', { class: 'sk-fr-empty', text: t(key) });

  // ---------- 탭 전체 ----------
  const gateText = h('p', { class: 'sk-fr-gatetext' });
  const retryBtn = btn(t('friends.retry'), () => { const f = fr(); if (f) f.refresh({ force: true }); }, 'sk-btn--sm');
  const gate = h('section', { class: 'sk-panel sk-steel sk-fr-gate', hidden: true }, gateText, retryBtn);
  const body = h('div', { class: 'sk-my-grid sk-fr-grid', hidden: true },
    h('div', { class: 'sk-my-col' },
      h('section', { class: 'sk-panel sk-steel sk-fr-me' },
        h('h2', { class: 'sk-panel-title' }, uiIcon('user'), t('friends.codeTitle')),
        codeMain.el, h('p', { class: 'sk-set-hint', text: t('friends.codeHint') }), guest),
      h('section', { class: 'sk-panel sk-steel' },
        h('h2', { class: 'sk-panel-title' }, uiIcon('plus'), t('friends.addTitle')), addForm, addStatus),
      h('section', { class: 'sk-panel sk-steel sk-fr-incoming' },
        h('h2', { class: 'sk-panel-title' }, uiIcon('mail'), incomingText), incomingBox)),
    h('div', { class: 'sk-my-col' },
      h('section', { class: 'sk-panel sk-steel sk-fr-friends' },
        h('div', { class: 'sk-my-panelhead' }, h('h2', { class: 'sk-panel-title' }, uiIcon('squad'), friendsText), refreshBtn),
        stale, listStatus, friendsBox),
      outgoingPanel, blockedPanel));
  const el = h('div', { class: 'sk-fr', id: 'sk-my-panel-friends', role: 'tabpanel', 'aria-labelledby': 'sk-my-tab-friends', hidden: true }, gate, body);
  const badge = h('span', { class: 'sk-fr-dot', hidden: true });

  function paintBadge(n) {
    badge.hidden = !n;
    setText(badge, n > 9 ? '9+' : n ? String(n) : '');
    if (n) badge.setAttribute('aria-label', t('friends.tabCount', { n })); else badge.removeAttribute('aria-label');
  }

  /** 다시 그린다. 마이페이지가 그릴 때(계정이 바뀔 때 포함) 부른다. 목록은 15초에 한 번까지만 다시 묻는다 */
  function render() {
    const f = fr();
    if (f) f.refresh();
    const s = f ? f.state : null;
    const st = s ? s.status : 'off';
    const code = s ? s.code : null;
    codeRecord.el.hidden = !(st === 'ready' || st === 'loading' || st === 'idle');
    codeRecord.paint(code);
    codeMain.paint(code);
    paintBadge(f ? f.incomingCount : 0);
    paintGuest();
    const ready = st === 'ready';
    gate.hidden = ready;
    body.hidden = !ready;
    if (!ready) {
      setText(gateText, t(GATE_TEXT[st] || GATE_TEXT.loading));
      retryBtn.hidden = st !== 'error';
      listSig = '';
      confirm = null;
      return;
    }
    const busy = !!s.busy;
    stale.hidden = !s.netError;
    refreshBtn.disabled = busy;
    sendBtn.disabled = busy;
    setText(incomingText, t('friends.incomingTitle', { n: s.incoming.length }));
    setText(friendsText, t('friends.listTitle', { n: s.friends.length, max: FRIEND_LIMITS.friends }));
    setText(outgoingText, t('friends.outgoingTitle', { n: s.outgoing.length }));
    setText(blockedText, t('friends.blockedTitle', { n: s.blocked.length }));
    outgoingPanel.hidden = !s.outgoing.length;
    blockedPanel.hidden = !s.blocked.length;
    // 같은 목록이면 줄을 다시 만들지 않는다(누르려던 단추가 바뀌지 않게). 친구 방 표시와 확인 칸도 서명에 넣는다
    const rooms = s.friends.map((e) => (roomOf(e.name) ? 1 : 0));
    const sig = JSON.stringify([s.friends, s.incoming, s.outgoing, s.blocked, busy, confirm, rooms, canPlay()]);
    if (sig !== listSig) {
      listSig = sig;
      arts = [];
      incomingBox.replaceChildren(...(s.incoming.length ? s.incoming.map((e) => incomingRow(e, busy)) : [empty('friends.incomingEmpty')]));
      friendsBox.replaceChildren(...(s.friends.length ? s.friends.map((e) => friendRow(e, busy)) : [empty('friends.listEmpty')]));
      outgoingBox.replaceChildren(...s.outgoing.map((e) => outgoingRow(e, busy)));
      blockedBox.replaceChildren(...s.blocked.map((e) => blockedRow(e, busy)));
    }
    for (const a of arts) a.paint(ctx.avatarArt, TEAM_IDS[0]);
  }

  return {
    el,
    codeRow: codeRecord.el,
    badge,
    render,
    /** 친구 탭을 보일 때: 목록을 다시 묻고(15초에 한 번까지) 그린다 */
    onShow() {
      shown = true;
      render();
    },
    /** 탭을 떠나거나 마이페이지를 닫을 때: 열어 둔 확인 칸과 결과 줄을 접는다 */
    onHide() {
      if (!shown) return;
      shown = false;
      confirm = null;
      say(addStatus, null);
      say(listStatus, null);
      listSig = '';
    }
  };
}

/**
 * 친구와 같이 하기. js/ui/index.js가 화면을 만든 뒤 한 번 부른다: cleanups.push(createFriendPlay(ctx, screens)).
 * ctx.hooks.friendPlay(이름)  로비를 열어(menu:multi) 그 친구가 만든 방을 찾는다. 들어갈 수 있으면 lobby:join(비밀번호 방은 비밀번호를 묻는다),
 *                             꽉 찼거나 경기 중이면 로비에 알리고, 없으면 '방을 만들고 초대 링크를 보내세요'를 알리고 초대 띠를 준비한다.
 * ctx.hooks.friendRoomOf(이름) 마지막으로 받은 로비 목록에서 그 친구가 만든 방(친구 탭이 [같은 방 가기]로 이름을 바꾼다). 누르면 새 목록으로 다시 찾는다.
 * 초대 띠: 친구 방을 못 찾은 뒤 INVITE_ARM_MS 안에 들어간 대기실 위에 '{이름}님에게 이 방 초대 링크를 보내세요 [초대 링크 복사]'를 한 번 띄운다.
 * @param {object} ctx UI 내부 ctx(emit, every, later, cancel, hooks, account, playerName)
 * @param {{ lobby: object, room: object, nickname: object }} screens UI 화면(visible, props, el, update)
 * @param {{ tickMs?: number, now?: () => number, platform?: object, href?: () => string }} [opt] 시험에서 시계, 창구, 주소를 넣는다
 * @returns {() => void} 정리 함수
 */
export function createFriendPlay(ctx, screens, opt = {}) {
  const tickMs = opt.tickMs || PLAY_TICK_MS;
  const now = opt.now || (() => Date.now());
  const pf = opt.platform || platform;
  const href = opt.href || (() => (globalThis.location ? globalThis.location.href : ''));
  let pending = null;   // { name, stage: 'opening' | 'finding' | 'asking', openedAt, findAt, syncedAt }
  let armed = null;     // { name, until } 다음 대기실에 띄울 초대 띠
  let strip = null;     // { roomId, el } 대기실에 붙인 초대 띠
  let dialog = false;   // 비밀번호 창이 떠 있다
  let timer = 0;
  let noticeTimer = 0;
  let noticeText = '';
  let disposed = false;
  // 비밀번호 창은 로비 화면 안에 띄운다: 로비가 숨으면 같이 숨고, 닉네임 게이트가 뒤 화면을 막는 규칙(inert)도 그대로 받는다
  const modal = createModal();
  screens.lobby.el.append(modal.el);

  const lobbyProps = () => screens.lobby.props || {};

  function start() { if (!timer && !disposed) timer = ctx.every(tick, tickMs); }
  function stop() { if (timer) { ctx.cancel(timer); timer = 0; } }

  /** 로비 위 알림 줄(실패가 아니라서 다시 시도 단추가 없다). ms > 0이면 그만큼 뒤에 내 알림만 거둔다 */
  function showNotice(text, ms) {
    if (!screens.lobby.visible) return;
    if (noticeTimer) { ctx.cancel(noticeTimer); noticeTimer = 0; }
    noticeText = text;
    if (lobbyProps().notice !== text) screens.lobby.update({ notice: text });
    if (ms > 0) noticeTimer = ctx.later(() => { noticeTimer = 0; clearNotice(); }, ms);
  }
  function clearNotice() {
    if (noticeTimer) { ctx.cancel(noticeTimer); noticeTimer = 0; }
    if (noticeText && screens.lobby.visible && lobbyProps().notice === noticeText) screens.lobby.update({ notice: null });
    noticeText = '';
  }
  function finish(text) {
    pending = null;
    showNotice(text, PLAY_NOTICE_MS);
  }

  /** [같이 하기]. 이름이 비었거나 멀티플레이를 쓸 수 없으면 false */
  function play(name) {
    const nm = typeof name === 'string' ? name.trim() : '';
    if (!nm || disposed) return false;
    if (ctx.account && ctx.account.remoteEnabled === false) return false;
    closeDialog();
    clearNotice();
    const at = now();
    pending = { name: nm, stage: 'opening', openedAt: at, findAt: 0, syncedAt: 0 };
    if (screens.lobby.visible) { pending.stage = 'finding'; pending.findAt = at; }
    else ctx.emit('menu:multi', { name: ctx.playerName, account: !!ctx.account });   // 메뉴 [멀티플레이] 단추와 같은 값(ui/menu.js start)
    start();
    tick();
    return true;
  }

  function tick() {
    if (disposed) { stop(); return; }
    const at = now();
    if (pending) step(pending, at);
    paintStrip(at);
    if (!pending && !armed && !strip) stop();
  }

  function step(p, at) {
    if (p.stage === 'opening') {
      if (!screens.lobby.visible) {
        // 닉네임 게이트가 먼저 떴거나 로비가 열리지 않는다: 이번 찾기는 그만둔다
        if ((screens.nickname && screens.nickname.visible) || at - p.openedAt > PLAY_OPEN_WAIT_MS) pending = null;
        return;
      }
      p.stage = 'finding';
      p.findAt = at;
    }
    if (p.stage === 'finding') { find(p, at); return; }
    if (p.stage === 'asking' && !screens.lobby.visible) { closeDialog(); pending = null; }
  }

  function find(p, at) {
    if (!screens.lobby.visible) { clearNotice(); pending = null; return; }   // 로비를 나갔다
    const lp = lobbyProps();
    if (lp.joining) { clearNotice(); pending = null; return; }             // 목록에서 다른 방을 직접 눌렀다
    const fresh = !lp.loading && !lp.error;
    if (fresh && !p.syncedAt) p.syncedAt = at;
    const room = fresh ? findFriendRoom(lp.rooms, p.name) : null;
    if (room) { decide(p, room); return; }
    if (p.syncedAt && at - p.syncedAt >= PLAY_GRACE_MS) { missing(p); return; }
    if (at - p.findAt >= PLAY_FIND_LIMIT_MS) {
      // 연결 실패 안내가 떠 있으면 그것이 이유다(다시 시도 단추가 있다). 아니면 찾지 못했다고 알린다
      if (lp.error) { clearNotice(); pending = null; } else missing(p);
      return;
    }
    if (!lp.error) showNotice(t('friends.find.finding', { name: p.name }), 0);
  }

  function decide(p, room) {
    const v = roomVerdict(room);
    if (v === 'full') { finish(t('friends.find.full', { name: p.name })); return; }
    if (v === 'playing') { finish(t('friends.find.playing', { name: p.name })); return; }
    clearNotice();
    if (room.locked) { askPassword(p, room); return; }
    pending = null;
    ctx.emit('lobby:join', { roomId: room.roomId });
  }

  /** 친구 방이 없다: 알리고, 곧 만들 내 대기실에 초대 띠를 띄울 준비를 한다 */
  function missing(p) {
    armed = { name: p.name, until: now() + INVITE_ARM_MS };
    finish(t('friends.find.missing', { name: p.name }));
  }

  /** 비밀번호 방: 링크처럼 비밀번호를 모르므로 묻는다(ui/lobby.js askPassword와 같은 글자) */
  function askPassword(p, room) {
    p.stage = 'asking';
    const input = h('input', {
      class: 'sk-input', type: 'text', maxlength: PASSWORD_MAX, placeholder: t('menu.passwordAskPh'),
      autocomplete: 'off', spellcheck: 'false', 'aria-label': t('menu.password'), 'data-autofocus': '',
    });
    const err = h('p', { class: 'sk-field-err', role: 'alert' });
    const form = h('form', {
      class: 'sk-create sk-pw-form sk-fr-pwform', novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const password = input.value.trim().slice(0, PASSWORD_MAX);
        if (!password) { setText(err, t('menu.passwordErr')); input.focus(); return; }
        dialog = false;   // 아래 close가 취소로 읽히지 않게 먼저 끈다
        modal.close();
        pending = null;
        ctx.emit('lobby:join', { roomId: room.roomId, password });
      },
    },
    h('p', { class: 'sk-set-hint', text: t('friends.find.password', { name: p.name }) }),
    h('label', { class: 'sk-field' }, h('span', { class: 'sk-field-label', text: room.name || t('menu.unnamedRoom') }), input),
    err,
    h('div', { class: 'sk-form-actions' },
      btn(t('menu.cancel'), () => modal.close(), 'sk-btn--ghost'),
      h('button', { type: 'submit', class: 'sk-btn sk-btn--primary' }, t('menu.enter'))));
    dialog = true;
    modal.open(sheet({ title: t('menu.passwordRoom'), onClose: () => modal.close(), body: form, cls: 'sk-pw-sheet' }), () => {
      // [취소], Esc, 바깥 누름: 로비에 남는다
      if (!dialog) return;
      dialog = false;
      pending = null;
    });
  }
  function closeDialog() {
    if (!modal.isOpen) return;
    dialog = false;
    modal.close();
  }

  // ---------- 대기실 초대 띠 ----------
  function paintStrip(at) {
    const rp = screens.room.visible ? (screens.room.props || {}) : null;
    const roomId = rp && typeof rp.roomId === 'string' && ROOM_ID_RE.test(rp.roomId) ? rp.roomId : null;
    if (strip && strip.roomId !== roomId) removeStrip();   // 대기실을 떠났다. 한 번만 안내한다
    if (armed && at > armed.until) armed = null;
    if (!strip && armed && roomId) {
      addStrip(roomId, armed.name);
      armed = null;
    }
  }
  function addStrip(roomId, name) {
    const link = roomInviteLink(roomId, { pf, href: href() });
    const note = h('span', { class: 'sk-fr-invnote', role: 'status' });
    if (!link) setText(note, t('friends.invite.roomId', { id: roomId }));
    const copy = link ? btn(t('friends.invite.copy'), async () => {
      const ok = await copyText(link);
      setText(note, ok ? t('friends.invite.copied') : t('friends.invite.fail', { id: roomId }));
    }, 'sk-btn--sm sk-btn--primary sk-fr-invcopy') : null;
    const el = h('div', { class: 'sk-fr-invite', role: 'note' },
      uiIcon('mail', 'sk-fr-invico'),
      h('span', { class: 'sk-fr-invtext', text: t('friends.invite.title', { name }) }),
      copy, note,
      btn(uiIcon('close'), () => removeStrip(), 'sk-btn--icon sk-fr-invclose', { 'aria-label': t('friends.invite.close') }));
    const inner = screens.room.el.querySelector('.sk-page-inner') || screens.room.el;
    const bar = inner.querySelector(':scope > header');
    if (bar) bar.after(el); else inner.prepend(el);
    strip = { roomId, el };
  }
  function removeStrip() {
    if (!strip) return;
    strip.el.remove();
    strip = null;
  }

  ctx.hooks.friendPlay = play;
  ctx.hooks.friendRoomOf = (name) => findFriendRoom(lobbyProps().rooms, name);

  return () => {
    if (disposed) return;
    disposed = true;
    stop();
    if (noticeTimer) { ctx.cancel(noticeTimer); noticeTimer = 0; }
    closeDialog();
    modal.el.remove();
    removeStrip();
    pending = null;
    armed = null;
    if (ctx.hooks.friendPlay === play) delete ctx.hooks.friendPlay;
    delete ctx.hooks.friendRoomOf;
  };
}
