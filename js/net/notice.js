/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 전체 공지. 운영자가 서명한 한 줄을 중계 서버 로비 허브의 presence에 올리면, 게임 화면을 연 모든 사람이 서명을 확인한 뒤 화면 맨 위에 띄운다.
 *          받는 쪽(게임 화면)과 보내는 쪽(운영 콘솔 admin/의 공지 화면)의 연결을 여기에 둔다. 서명·검증·줄 형식은 notice-sign.js(공용).
 */
/*
 * 왜 서명인가
 *   로비 허브의 presence는 누구나 올릴 수 있다(server/relay/README.md). 그래서 "누가 올렸는가"를 서버가 아니라 받는 화면이 확인한다.
 *   공개 열쇠는 js/config.js의 notice.key에 있고(모두에게 공개), 비밀 열쇠는 API Worker secret(NOTICE_PRIVATE_KEY)에만 있다(tools/make-notice-key.mjs).
 *   비밀 열쇠 없이는 맞는 서명을 만들 수 없으므로 남이 올린 줄은 조용히 버려진다. 서버를 고치거나 다시 배포할 필요가 없다.
 *
 * 공지 한 줄(presence 한 줄. 숫자·글자만 쓴다. 중계 서버가 글자 칸을 128자에서 자르므로 본문은 100자씩 나눠 싣는다)
 *   { nv: 1, id, at, ttl, k, t0, t1?, t2?, sig }
 *     id  공지 이름(영문 소문자·숫자 10자)        at  만든 시각(ms, 운영자 PC 시계)
 *     ttl 화면에 떠 있는 시간(초, 5~3600)          k   'n' 공지 | 'x' 그 id의 공지 내리기
 *     t0~t2 본문(합쳐서 200자까지)                  sig 서명(base64url 86자)
 *   서명 대상 = JSON.stringify(['skala-notice', 1, id, at, ttl, k, 본문])의 UTF-8 바이트.
 *   서명 글자는 64바이트를 base64url로 쓴 한 가지 모양만 받는다(마지막 글자의 남는 4비트가 0. 같은 서명의 다른 표기는 버린다).
 *
 * 다시 올리기(남이 옛 공지를 그대로 베껴 올리는 것) 대책
 *   받는 쪽은 at + ttl이 지난 줄을 버린다(시계 차이 5분까지 봐준다). 그래서 베낀 줄은 원래 떠 있을 시간 안에서만 통하고 내용도 바꿀 수 없다.
 *   내린 공지는 이 화면이 내리기 줄을 본 뒤로는 다시 뜨지 않는다.
 *
 * 받는 쪽: createNoticeFeed({ url, publicKey, onShow, onHide }).start()
 *   로비 허브에 따로 연결 하나를 열고(게임의 로비·방 연결과 별개) presence를 읽기만 한다. 자기 자리 표시 { nf: 1 } 한 줄을 올려
 *   운영자 패널이 "지금 접속 몇 명"을 셀 수 있게 한다. 메뉴·연습장·경기 어디에 있든 받는다.
 * 보내는 쪽: createNoticeSender({ url, privateKey } 또는 { url, signer }) → send({ text, ttl }) / retract()
 *   패널을 닫으면 줄이 사라진다. 이미 받은 화면은 ttl 동안 계속 띄우고, 그 뒤에 접속한 화면에는 가지 않는다.
 */
import { NET } from '../core/consts.js';
import { Emitter, RealtimeSocket, randomId } from './realtime.js';
import { hubEndpoint, HUB_HEARTBEAT_REF, HUB_PRESENCE_LIMIT } from './hubsocket.js';

/*
 * 서명·검증·줄 형식은 notice-sign.js(게임·운영 콘솔·API Worker 공용, 다른 import 없음)에 있다. 여기서는 그것을 그대로 내보내고 연결만 맡는다.
 */
import {
  NOTICE, NOTICE_ID_RE, clampNoticeTtl, cleanNoticeText, findNoticePrivateKey, fromBase64Url, generateNoticeKeys, importNoticePrivateKey,
  importNoticePublicKey, noticeBytes, noticeCryptoAvailable, noticeId, noticeKeysMatch, noticeShowMs, readNoticeLine, signNotice,
  splitNoticeText, toBase64Url, verifyNotice
} from './notice-sign.js';

export {
  NOTICE, NOTICE_ID_RE, clampNoticeTtl, cleanNoticeText, findNoticePrivateKey, fromBase64Url, generateNoticeKeys, importNoticePrivateKey,
  importNoticePublicKey, noticeBytes, noticeCryptoAvailable, noticeId, noticeKeysMatch, noticeShowMs, readNoticeLine, signNotice,
  splitNoticeText, toBase64Url, verifyNotice
};

/** 운영자 패널이 접속한 화면을 셀 때 보는 자리 표시 */
export const NOTICE_VIEWER_FIELD = 'nf';

const JUDGED_MAX = 300;

/* ---------------- 연결(로비 허브) ---------------- */

/** 로비 허브에 붙는 소켓 하나. hubsocket.js의 링크와 같은 설정이다(하트비트 글자 고정, presence 한도) */
function lobbySocket(url, opts = {}) {
  return new RealtimeSocket({
    endpoint: hubEndpoint(url, NET.LOBBY_CHANNEL),
    heartbeatRef: HUB_HEARTBEAT_REF,
    presenceLimit: { ...HUB_PRESENCE_LIMIT },
    ...opts
  });
}

/** presence 상태에서 공지 줄(nv가 있는 줄)만 모은다 */
function noticeLines(presence) {
  const out = [];
  for (const { metas } of presence.list()) for (const m of metas) if (m && m.nv === NOTICE.VERSION) out.push(m);
  return out;
}

/**
 * 같은 줄을 두 번 확인하지 않으려고 쓰는 이름. 서명만이 아니라 줄 전체로 만든다
 * (서명을 베끼고 본문만 고친 줄을 먼저 본 탓에 진짜 줄을 건너뛰면 안 된다)
 */
function lineKey(m) {
  return JSON.stringify([m.sig, m.id, m.at, m.ttl, m.k, m.t0, m.t1, m.t2]);
}

/** presence 상태에서 게임 화면(자리 표시 nf를 올린 연결)의 수 */
export function countNoticeViewers(presence) {
  let n = 0;
  for (const { metas } of presence.list()) if (metas.some((m) => m && m[NOTICE_VIEWER_FIELD] === 1)) n++;
  return n;
}

/**
 * 받는 쪽(게임 화면). 로비 허브의 presence에서 서명이 맞는 공지를 골라 알려 준다.
 * @param {{ url:string, publicKey:string|CryptoKey, onShow:(n:{id,text,ms,at})=>void, onHide?:(id:string)=>void,
 *           now?:()=>number, socket?:object, log?:(...a)=>void }} o
 *   url = 중계 서버 주소, publicKey = js/config.js의 notice.key, socket = RealtimeSocket 옵션(시험용 WebSocket 등)
 * @returns {{ start():void, dispose():void, state():{ started, connected, shown, current } }}
 */
export function createNoticeFeed(o = {}) {
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const log = typeof o.log === 'function' ? o.log : () => {};
  const judged = new Map();      // 줄 이름(lineKey) → true(이미 확인한 줄)
  const shown = new Set();       // 이 화면이 띄운 공지 id
  const retracted = new Set();   // 내린 공지 id
  let current = null;            // 지금 떠 있는 공지 { id, at, until }
  let sock = null, ch = null, keyP = null, disposed = false, started = false;

  function accept(n) {
    if (disposed) return;
    if (n.kind === 'x') {
      retracted.add(n.id);
      if (current && current.id === n.id) {
        current = null;
        if (typeof o.onHide === 'function') o.onHide(n.id);
      }
      return;
    }
    const t = now();
    if (current && t >= current.until) current = null;
    if (retracted.has(n.id) || shown.has(n.id)) return;
    if (current && current.at > n.at) return;      // 더 새 공지가 떠 있다
    shown.add(n.id);
    // 방금 올라온 줄은 정한 시간을 다 띄운다(이 PC의 시계가 틀려도 짧아지지 않게). 접속했을 때 이미 올라와 있던 줄은 시계로 남은 시간을 잰다
    const ms = n.fresh ? n.ttl * 1000 : noticeShowMs(n, t);
    current = { id: n.id, at: n.at, until: Math.max(n.until, t + ms) };
    if (typeof o.onShow === 'function') o.onShow({ id: n.id, text: n.text, ms, at: n.at });
  }

  /** fresh = 접속한 뒤에 새로 올라온 줄의 이름(lineKey) 모음 */
  async function scan(fresh) {
    if (disposed || !ch) return;
    const lines = noticeLines(ch.presence).filter((m) => !judged.has(lineKey(m)));
    if (!lines.length) return;
    for (const m of lines) {
      judged.set(lineKey(m), true);
      if (judged.size > JUDGED_MAX) judged.delete(judged.keys().next().value);
    }
    let key;
    try { key = await keyP; } catch (e) { log('notice key', e && e.message); return; }
    // 내리기 줄을 먼저 본다(같이 올라와 있는 옛 공지가 잠깐 뜨지 않게)
    const checked = [];
    for (const m of lines) {
      const r = await verifyNotice(key, m, now());
      if (r.ok) checked.push({ ...r.notice, fresh: fresh.has(lineKey(m)) }); else log('notice dropped', r.reason);
    }
    checked.sort((a, b) => (a.kind === b.kind ? a.at - b.at : a.kind === 'x' ? -1 : 1));
    for (const n of checked) accept(n);
  }

  return {
    start() {
      if (started || disposed) return;
      started = true;
      if (!noticeCryptoAvailable()) { log('notice feed off: no WebCrypto'); return; }
      keyP = typeof o.publicKey === 'string' ? importNoticePublicKey(o.publicKey) : Promise.resolve(o.publicKey);
      keyP.catch(() => {});
      try {
        sock = lobbySocket(o.url, o.socket);
        ch = sock.channel(NET.LOBBY_CHANNEL, { presence: true, presenceKey: 'nf' + randomId(12) });
        ch.on('presence', (_state, info) => {
          // 처음 받는 목록(sync)이 아니라 그 뒤의 변화로 들어온 줄은 방금 올라온 것이다
          const fresh = new Set();
          if (info && info.sync === false) {
            for (const metas of Object.values(info.joins || {})) for (const m of metas) if (m && m.nv === NOTICE.VERSION) fresh.add(lineKey(m));
          }
          scan(fresh).catch((e) => log('notice scan', e && e.message));
        });
        sock.start();
        ch.join({ timeoutMs: 30000 }).catch(() => {});   // 못 붙어도 소켓이 백오프로 계속 다시 시도한다
        ch.track({ [NOTICE_VIEWER_FIELD]: 1 });
      } catch (e) {
        log('notice feed off', e && e.message);
        sock = null; ch = null;
      }
    },
    dispose() {
      disposed = true;
      const s = sock;
      sock = null; ch = null;
      if (s) { try { s.close(); } catch (_) { /* 이미 닫힘 */ } }
    },
    state: () => ({ started, connected: !!(ch && ch.state === 'joined'), shown: shown.size, current: current ? { ...current } : null })
  };
}

/**
 * 보내는 쪽(운영자 패널). 로비 허브에 연결 하나를 열고 서명한 공지 줄을 presence에 올린다.
 * 이벤트: 'state'({ connected }), 'viewers'(n: 게임 화면을 연 사람 수), 'notice'(지금 올려 둔 공지 또는 null)
 * @param {{ url:string, privateKey?:CryptoKey|(()=>CryptoKey|null), signer?:(a:{kind,text?,ttl,id?,at})=>Promise<object>, now?:()=>number, socket?:object }} o
 *   privateKey는 열쇠나, 열쇠를 돌려주는 함수다(연결을 먼저 열고 열쇠는 나중에 넣을 때). 열쇠가 없으면 send·retract가 예외를 던진다.
 *   signer는 서명한 공지 줄을 돌려주는 함수다(운영 콘솔은 API Worker POST /admin/notice를 부른다). 있으면 privateKey는 쓰지 않는다
 */
export function createNoticeSender(o = {}) {
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  // signer가 있으면 서명을 맡긴다(운영 콘솔: API Worker가 서명한 줄을 받아 온다). 없으면 privateKey로 이 자리에서 서명한다
  const sign = typeof o.signer === 'function' ? (args) => o.signer(args) : (args) => signNotice(keyOf(), args);
  const keyOf = () => {
    const key = typeof o.privateKey === 'function' ? o.privateKey() : o.privateKey;
    if (!key) throw new Error('운영자 열쇠가 없습니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
    return key;
  };
  const em = new Emitter();
  const sock = lobbySocket(o.url, o.socket);
  const ch = sock.channel(NET.LOBBY_CHANNEL, { presence: true, presenceKey: 'notice-' + randomId(10) });
  let current = null;          // { id, text, ttl, at, until }
  let clearTimer = null, closed = false;
  const connected = () => ch.state === 'joined';

  ch.on('presence', () => em.emit('viewers', countNoticeViewers(ch.presence)));
  ch.on('joined', () => em.emit('state', { connected: true }));
  ch.on('interrupted', () => em.emit('state', { connected: false }));
  sock.on('state', () => em.emit('state', { connected: connected() }));

  function setCurrent(n) {
    current = n;
    em.emit('notice', n ? { ...n } : null);
  }
  function untrackLater(ms) {
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => { clearTimer = null; if (!closed) { ch.untrack(); setCurrent(null); } }, ms);
  }

  return {
    on: (ev, fn) => em.on(ev, fn),
    get connected() { return connected(); },
    get viewers() { return countNoticeViewers(ch.presence); },
    get current() { return current ? { ...current } : null; },
    /** 연결을 연다. 처음 붙을 때까지 기다린다(시간 안에 못 붙으면 예외. 그 뒤에도 계속 다시 시도한다) */
    open(timeoutMs = 15000) {
      sock.start();
      return ch.join({ timeoutMs });
    },
    /**
     * 공지를 올린다. 앞서 올린 공지가 있으면 바뀐다.
     * @returns {Promise<{ ok:boolean, status:string, notice?:object }>} status: 'ok' | 'error' | 'timeout' | 'disconnected'
     */
    async send({ text, ttl } = {}) {
      const line = await sign({ kind: 'n', text, ttl, at: now() });
      const status = await ch.track(line);
      if (status !== 'ok') return { ok: false, status };
      const n = readNoticeLine(line);
      if (!n || n.kind !== 'n') return { ok: false, status: 'error' };
      setCurrent({ id: n.id, text: n.text, ttl: n.ttl, at: n.at, until: n.at + n.ttl * 1000 });
      untrackLater(n.ttl * 1000 + 1500);
      return { ok: true, status, notice: { ...current } };
    },
    /** 올려 둔 공지를 내린다(받은 화면에서도 사라진다). 올려 둔 것이 없으면 아무 일도 하지 않는다 */
    async retract() {
      if (!current) return { ok: false, status: 'none' };
      const id = current.id;
      const line = await sign({ kind: 'x', id, ttl: NOTICE.RETRACT_TTL, at: now() });
      const status = await ch.track(line);
      if (status !== 'ok') return { ok: false, status };
      setCurrent(null);
      untrackLater(15000);       // 내리기 줄은 잠깐만 올려 둔다(그 사이 접속한 화면까지 받는다)
      return { ok: true, status, id };
    },
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(clearTimer);
      clearTimer = null;
      try { sock.close(); } catch (_) { /* 이미 닫힘 */ }
      em.removeAll();
    }
  };
}
