/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 초대 링크로 들어오기(파티 S1, docs/SOCIAL_PLAN.md 3절). 우리 도메인의 ?join=<방 번호>와 포털(CrazyGames) 초대 인자를
 *          켤 때와 켜져 있을 때(platform.onJoinRoom) 모두 받아 닉네임 → 로비 열기 → 방 목록에서 그 방 찾기 → 확인 창 → 참가(lobby:join)로 잇는다.
 *          자동으로 바로 넣지 않는다(링크를 누른 줄 모르는 사람 보호). 방이 없거나 꽉 찼거나 경기 중이면 로비에 짧게 알리고 로비에 남는다.
 *          비밀번호 방은 링크에 비밀번호가 없으니 확인 창에 비밀번호 칸을 띄운다. 방 이름·방장 이름은 textContent로만 그린다.
 *          대기실 [초대 링크 복사]가 쓰는 복사(copyText)도 여기에 둔다.
 *          파티(S1.5, docs/PARTY_PLAN.md): 따라가기 확인 창에서 이미 고른 공개 방은 다시 묻지 않고(ctx.hooks.inviteOffer의 confirmed),
 *          참가 직전에 ctx.hooks.inviteJoin으로 어느 방에 초대로 들어가는지 알린다. 방장과 게임 버전이 다르면 확인 창에 알린다(막지 않는다).
 */
/**
 * js/ui/index.js가 화면을 만든 뒤 한 번 부른다: cleanups.push(createInvite(ctx, screens)).
 * 로비를 여는 일과 방에 들어가는 일은 메뉴·로비 단추와 같은 UI 이벤트(menu:multi, lobby:join)로 한다(game/index.js·game/session.js가 받는다).
 *
 * 흐름(pending.stage)
 *   menu     메뉴가 보이고 닉네임 게이트가 닫혀 있을 때까지 기다린다(경기·연습장·대기실이면 메뉴나 로비로 올 때까지 둔다) → menu:multi
 *   opening  로비 화면이 뜨기를 기다린다. 닉네임 재등록이 거절돼 게이트가 다시 열리면 menu로 돌아간다
 *   finding  방 목록을 받으면 그 방을 찾는다. 찾으면 확인 창, 꽉 참·경기 중(팀전·폭파 미션)이면 로비에 안내, 목록을 받고도 없으면 '찾지 못했어요'
 *   asking   확인 창. [들어가기] → lobby:join { roomId, password? }, [취소]·Esc → 로비에 남는다
 */
import { h, btn, setText, num, modeKey } from './dom.js';
import { createModal, sheet } from './parts.js';
import { mapInfo, uiIcon } from './icons.js';
import { ruleBadge } from './lobby.js';
import { PASSWORD_MAX } from '../net/secret.js';
import { platform, cleanRoomId } from '../platform/index.js';
import { t, loc } from '../core/i18n.js';
import { VERSION } from '../core/consts.js';

/** 기다리는 동안 상태를 보는 간격 */
const TICK_MS = 250;
/** 로비 화면이 뜨기를 기다리는 시간(닉네임 재등록, 세션 모듈 받기) */
export const OPEN_WAIT_MS = 15000;
/** 방 목록을 받은 뒤 초대받은 방이 목록에 나타나기를 더 기다리는 시간(로비 presence가 늦게 찰 수 있다) */
export const MISSING_GRACE_MS = 4000;
/** 로비가 뜬 뒤 방을 찾는 데 쓰는 최대 시간(연결이 늦거나 실패해도 끝없이 기다리지 않는다) */
export const FIND_LIMIT_MS = 25000;
/** 실패 안내를 로비에 띄워 두는 시간 */
export const NOTICE_MS = 10000;

const countOf = (v) => (Array.isArray(v) ? v.length : num(v, 0));

/** 방 목록에서 초대받은 방을 찾는다. 대소문자는 가리지 않는다(방 번호 검사 ROOM_ID_RE와 같다) */
export function findInvitedRoom(rooms, roomId) {
  const id = cleanRoomId(roomId);
  if (!id || !Array.isArray(rooms)) return null;
  const want = id.toLowerCase();
  return rooms.find((r) => !!r && typeof r.roomId === 'string' && r.roomId.toLowerCase() === want) || null;
}

/**
 * 찾은 방에 지금 들어갈 수 있는가. 로비 목록의 참가 단추와 같은 규칙이다(ui/lobby.js roomRow).
 * @returns {'missing'|'full'|'playing'|'ask'} missing 없음, full 꽉 참, playing 팀전·폭파 미션 경기 중(개인전·좀비 방은 경기 중에도 들어간다), ask 확인 창
 */
export function inviteVerdict(room) {
  if (!room) return 'missing';
  const max = Math.max(1, num(room.max, 8));
  if (countOf(room.players) >= max) return 'full';
  const mode = modeKey(room.mode);
  if (room.status === 'playing' && mode !== 'ffa' && mode !== 'zombie') return 'playing';
  return 'ask';
}

/**
 * 글자를 클립보드에 넣는다. 클립보드 API가 막힌 곳(권한 없는 iframe 등)에서는 보이지 않는 입력칸과 execCommand('copy')로 한 번 더 해 본다.
 * @returns {Promise<boolean>} 넣었으면 true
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
  if (prev && typeof prev.focus === 'function') { try { prev.focus({ preventScroll: true }); } catch (_) { /* 포커스를 못 돌려도 복사 결과는 그대로 */ } }
  return ok;
}

/**
 * 초대 받기를 켠다.
 * @param {object} ctx UI 내부 ctx(emit, every, later, cancel, account, maps)
 * @param {{ menu: object, nickname: object, lobby: object, room: object }} screens UI 화면(visible, props, el, update)
 * @param {{ tickMs?: number, now?: () => number, platform?: object }} [opt] platform은 시험에서 가짜 창구를 넣는다(기본은 게임의 platform)
 * @returns {() => void} 정리 함수
 */
export function createInvite(ctx, screens, opt = {}) {
  const tickMs = opt.tickMs || TICK_MS;
  const now = opt.now || (() => Date.now());
  const pf = opt.platform || platform;
  let pending = null;   // { roomId, source, confirmed, stage, openedAt, findAt, syncedAt }
  let dialog = null;    // 열린 확인 창 { roomId, source, locked, input, err }
  let timer = 0;
  let noticeTimer = 0;
  let noticeText = '';
  let platformRead = false;
  let disposed = false;
  // 확인 창은 로비 화면 안에 띄운다: 로비가 숨으면 같이 숨고, 닉네임 게이트가 뒤 화면을 막는 규칙(inert)도 그대로 받는다
  const modal = createModal();
  screens.lobby.el.append(modal.el);

  const lobbyProps = () => screens.lobby.props || {};
  const nicknameFirst = () => !!(screens.nickname.visible || (typeof screens.nickname.needed === 'function' && screens.nickname.needed()));
  const multiOff = () => !!(ctx.account && ctx.account.remoteEnabled === false);

  function start() { if (!timer) timer = ctx.every(tick, tickMs); }
  function stop() { if (timer) { ctx.cancel(timer); timer = 0; } }
  function drop() { pending = null; stop(); }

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
    drop();
    showNotice(text, NOTICE_MS);
  }

  /**
   * 초대 하나를 받는다. 모양이 틀린 방 번호는 버린다(false). 새 초대가 오면 앞의 것을 대신한다
   * @param {string} roomId
   * @param {string} source 'web' | 'crazygames' | 'portal-live' | 'party' (기록용)
   * @param {{ confirmed?: boolean }} [opts] confirmed: 사용자가 이미 확인했다(파티 따라가기). 공개 방이면 확인 창 없이 들어간다
   */
  function offer(roomId, source, opts = {}) {
    const id = cleanRoomId(roomId);
    if (!id || disposed) return false;
    const inRoom = screens.room.visible && screens.room.props && typeof screens.room.props.roomId === 'string'
      && screens.room.props.roomId.toLowerCase() === id.toLowerCase();
    if (inRoom) return false;   // 이미 그 방 대기실에 있다
    closeDialog();
    clearNotice();
    pending = { roomId: id, source: String(source || ''), confirmed: !!(opts && opts.confirmed), stage: 'menu', openedAt: 0, findAt: 0, syncedAt: 0 };
    console.info('[invite] 초대받은 방', id, pending.source);
    start();
    tick();
    return true;
  }

  function tick() {
    const p = pending;
    if (!p || disposed) { stop(); return; }
    const at = now();
    if (p.stage === 'menu') {
      if (screens.lobby.visible) {
        p.stage = 'finding';   // 이미 로비에 있다(켜져 있을 때 온 포털 초대)
        p.findAt = at;
      } else {
        // 닉네임부터. 경기·연습장·상점·대기실이면 메뉴로 올 때까지 둔다
        if (!screens.menu.visible || nicknameFirst()) return;
        if (multiOff()) { console.info('[invite] 멀티플레이를 쓸 수 없어 초대를 버린다'); drop(); return; }
        p.stage = 'opening';
        p.openedAt = at;
        ctx.emit('menu:multi', { name: ctx.playerName, account: !!ctx.account });   // 메뉴 [멀티플레이] 단추와 같은 값(ui/menu.js start)
        return;
      }
    }
    if (p.stage === 'opening') {
      if (screens.lobby.visible) {
        p.stage = 'finding';
        p.findAt = at;
      } else {
        // 닉네임 재등록이 거절돼 게이트가 다시 열렸다: 닉네임을 정한 뒤 다시 연다
        if (nicknameFirst()) { p.stage = 'menu'; return; }
        if (at - p.openedAt > OPEN_WAIT_MS) { console.info('[invite] 로비가 열리지 않아 초대를 버린다'); drop(); }
        return;
      }
    }
    if (p.stage === 'finding') { find(p, at); return; }
    if (p.stage === 'asking' && !screens.lobby.visible) {
      // 확인 창을 띄운 채 로비를 떠났다(메뉴로 등): 초대를 버린다
      closeDialog();
      drop();
    }
  }

  function find(p, at) {
    if (!screens.lobby.visible) { clearNotice(); drop(); return; }   // 로비를 나갔다
    const lp = lobbyProps();
    if (lp.joining) { clearNotice(); drop(); return; }   // 목록에서 다른 방을 직접 눌렀다
    const fresh = !lp.loading && !lp.error;
    if (fresh && !p.syncedAt) p.syncedAt = at;
    const room = fresh ? findInvitedRoom(lp.rooms, p.roomId) : null;
    if (room) {
      const verdict = inviteVerdict(room);
      if (verdict === 'ask') {
        clearNotice();
        // 파티 따라가기 확인 창에서 이미 [따라가기]를 눌렀다: 공개 방은 다시 묻지 않는다(비밀번호 방은 비밀번호 칸이 있는 확인 창)
        if (p.confirmed && !room.locked) { drop(); join(room.roomId, p.source); return; }
        ask(p, room);
        return;
      }
      finish(verdict === 'full' ? t('room.invite.full') : t('room.invite.playing'));
      return;
    }
    if (p.syncedAt && at - p.syncedAt >= MISSING_GRACE_MS) { finish(t('room.invite.missing')); return; }
    if (at - p.findAt >= FIND_LIMIT_MS) {
      // 연결 실패 안내가 떠 있으면 그것이 이유다(다시 시도 단추가 있다). 아니면 찾지 못했다고 알린다
      if (lp.error) { clearNotice(); drop(); } else finish(t('room.invite.missing'));
      return;
    }
    if (!lp.error) showNotice(t('room.invite.finding'), 0);
  }

  /** 확인 창: 방장 이름·방 이름·모드·지도·인원. 비밀번호 방이면 비밀번호 칸 */
  function ask(p, room) {
    p.stage = 'asking';
    const host = typeof room.hostName === 'string' ? room.hostName : '';
    const locked = !!room.locked;
    const max = Math.max(1, num(room.max, 8));
    const m = room.mapId ? mapInfo(ctx.maps, lobbyProps().maps, room.mapId) : null;
    const input = locked ? h('input', {
      class: 'sk-input sk-invite-pw', type: 'text', maxlength: PASSWORD_MAX, placeholder: t('room.invite.passwordPh'),
      autocomplete: 'off', spellcheck: 'false', 'aria-label': t('room.invite.password'), 'data-autofocus': '',
    }) : null;
    const err = h('p', { class: 'sk-field-err', role: 'alert' });
    const joinBtn = h('button', { type: 'submit', class: 'sk-btn sk-btn--primary sk-invite-join', ...(locked ? {} : { 'data-autofocus': '' }) }, t('room.invite.join'));
    const form = h('form', {
      class: 'sk-create sk-pw-form sk-invite-form', novalidate: true,
      onsubmit: (e) => { e.preventDefault(); confirmJoin(); },
    },
    h('p', { class: 'sk-invite-ask', style: { fontSize: '16px', fontWeight: '700' }, text: host ? t('room.invite.ask', { host }) : t('room.invite.askPlain') }),
    h('p', { class: 'sk-chips sk-invite-facts' },
      h('span', { class: 'sk-chip sk-invite-name' }, locked ? uiIcon('lock') : null, h('span', { text: room.name || t('room.invite.unnamed') })),
      host ? h('span', { class: 'sk-chip sk-invite-host' }, uiIcon('crown'), h('span', { text: host })) : null,
      h('span', { class: 'sk-chip sk-chip--dim', text: ruleBadge(room.ruleset, room.mode, room.killTarget) }),
      m ? h('span', { class: 'sk-chip' }, uiIcon('map'), h('span', { text: loc(m, 'name') || String(room.mapId) })) : null,
      h('span', { class: 'sk-chip' }, uiIcon('squad'), h('span', { text: `${countOf(room.players)}/${max}` }))),
    room.status === 'playing' ? h('p', { class: 'sk-set-hint', text: t('room.invite.midMatch') }) : null,
    typeof room.ver === 'string' && room.ver !== VERSION ? h('p', { class: 'sk-set-hint sk-invite-ver', text: t('room.invite.version', { mine: VERSION, theirs: room.ver }) }) : null,
    locked ? h('label', { class: 'sk-field' }, h('span', { class: 'sk-field-label', text: t('room.invite.password') }), input) : null,
    locked ? h('p', { class: 'sk-set-hint sk-invite-pwnote', text: t('room.invite.passwordNote') }) : null,
    err,
    h('div', { class: 'sk-form-actions' },
      btn(t('room.invite.cancel'), () => modal.close(), 'sk-btn--ghost sk-invite-cancel'),
      joinBtn));
    dialog = { roomId: room.roomId, source: p.source, locked, input, err };
    modal.open(sheet({ title: t('room.invite.title'), onClose: () => modal.close(), body: form, cls: 'sk-pw-sheet sk-invite-sheet' }), onDialogClosed);
  }

  /** [들어가기]. 비밀번호 방은 비밀번호가 있어야 한다. 창을 띄운 사이에 꽉 찼거나 경기가 시작됐으면 참가 대신 알린다 */
  function confirmJoin() {
    const d = dialog;
    if (!d) return;
    let password = '';
    if (d.locked) {
      password = d.input.value.trim().slice(0, PASSWORD_MAX);
      if (!password) { setText(d.err, t('room.invite.passwordEmpty')); d.input.focus(); return; }
    }
    const latest = findInvitedRoom(lobbyProps().rooms, d.roomId);
    // 목록에서 잠깐 빠졌으면 그대로 들어가 본다(없으면 참가가 '방을 찾을 수 없어요'를 알린다)
    const verdict = latest ? inviteVerdict(latest) : 'ask';
    dialog = null;   // 아래 close가 취소로 읽히지 않게 먼저 비운다
    modal.close();
    drop();
    if (verdict === 'full') { showNotice(t('room.invite.full'), NOTICE_MS); return; }
    if (verdict === 'playing') { showNotice(t('room.invite.playing'), NOTICE_MS); return; }
    join(d.roomId, d.source, password);
  }

  /** 참가(lobby:join). 파티(js/ui/party.js)가 초대로 들어가는 방을 알 수 있게 먼저 알린다 */
  function join(roomId, source, password) {
    const hook = ctx.hooks && ctx.hooks.inviteJoin;
    if (typeof hook === 'function') { try { hook(roomId, source); } catch (e) { console.warn('[invite] inviteJoin', e); } }
    ctx.emit('lobby:join', password ? { roomId, password } : { roomId });
  }

  /** [취소]·Esc·바깥 누름: 초대를 버리고 로비에 남는다 */
  function onDialogClosed() {
    if (!dialog) return;
    dialog = null;
    drop();
  }
  function closeDialog() {
    if (!modal.isOpen) return;
    dialog = null;
    modal.close();
  }

  /** 켤 때 들어온 초대(우리 도메인 ?join=, 포털 초대 인자). 포털은 SDK가 준비된 뒤에 읽는다(platform.onChange로 다시 온다) */
  function readPlatform() {
    if (platformRead || disposed) return;
    if (pf.isPortal && !pf.ready) return;
    platformRead = true;
    const id = pf.inviteRoomId();
    pf.clearInvite();   // 모양이 틀린 값도 주소에서 지운다(새로 고침해도 다시 들어가지 않게)
    if (id) offer(id, pf.id);
  }

  const offJoin = pf.onJoinRoom((params) => offer(params && params.roomId, 'portal-live'));
  // 파티 따라가기(js/ui/party.js)가 같은 흐름으로 방을 찾아 들어간다
  const offerHook = (roomId, source, opts) => offer(roomId, source, opts);
  if (ctx.hooks) ctx.hooks.inviteOffer = offerHook;
  const offChange = pf.onChange(() => readPlatform());
  readPlatform();

  return () => {
    if (disposed) return;
    disposed = true;
    stop();
    if (noticeTimer) { ctx.cancel(noticeTimer); noticeTimer = 0; }
    for (const off of [offJoin, offChange]) { try { if (typeof off === 'function') off(); } catch (_) { /* 이미 풀렸다 */ } }
    closeDialog();
    modal.el.remove();
    pending = null;
    if (ctx.hooks && ctx.hooks.inviteOffer === offerHook) delete ctx.hooks.inviteOffer;
  };
}
