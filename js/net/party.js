/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 파티(S1.5) 통신. 파티 허브 이름, 파티표와 presence 줄 읽기, 파티장 줄 서명과 확인, 파티 허브 연결(createPartyLink).
 *          DB를 쓰지 않는다. 중계 서버가 이미 받는 방 허브 이름(비밀 값이 붙은 숨은 방)을 하나 빌려 presence만 쓴다.
 *          규약 설명은 docs/PARTY_PLAN.md 5절과 6절. 두뇌는 js/game/party.js, 화면은 js/ui/party.js.
 */
/*
 * 파티 허브: skalafps:room:pty-<pid>:<sec>   pid = 영문 소문자와 숫자 10자, sec = hex 24자(96비트)
 *   server/relay/src/rules.js의 방 허브 모양(ROOM_HUB_RE)을 그대로 통과한다. 로비 목록에 실리지 않고 sec를 아는 사람만 찾는다.
 * presence 한 줄(모두): { n: 이름, r: 지금 방 번호 | '', p: 그 방의 내 플레이어 id | '', j: 파티에 든 시각(ms) }
 *   파티장은 같은 줄에 { q, at, f, nm, sig }를 더한다(9칸. Supabase presence 10칸 한도 안).
 *     q  순번(1부터, 바뀔 때마다 1씩)   r  파티장이 있는 방 번호   nm 그 방 이름   f  1 = 비밀번호 방, 2 = 파티 끝
 *     at 서명한 시각(ms)   sig 서명(base64url 86자)
 *   서명 대상 = JSON.stringify(['warhop-party', 1, pid, lk, q, r, nm, f, at])의 UTF-8 바이트. ECDSA P-256 + SHA-256.
 *   lk = 파티장의 presence 자리 이름. 다른 파티, 다른 자리의 줄은 서명 대상이 달라 통하지 않는다.
 * 파티표(방 채널의 pty offer로 한 사람에게만 간다): { pid, sec, lk, pub, ln }  pub = 파티장 공개 열쇠(raw 65바이트 base64url 87자)
 * broadcast는 쓰지 않는다(방 허브는 프레임 모양의 broadcast만 받는다). 늦게 붙어도 presence로 지금 상태를 그대로 받는다.
 */
import { NET } from '../core/consts.js';
import { RealtimeSocket, randomId, sanitizeName } from './realtime.js';
import { hubEndpoint, HUB_HEARTBEAT_REF, HUB_PRESENCE_LIMIT } from './hubsocket.js';

/*
 * base64url은 notice-sign.js의 toBase64Url, fromBase64Url과 같은 코드를 여기 따로 둔다. 그 모듈을 부르면 공지와 관전 표가 쓰는 것과
 * 묶음 조각이 갈려 처음 받는 조각이 하나 늘어난다(tests/bundle-deploy.test.mjs의 한도). 표기가 하나뿐인지는 아래 읽는 곳에서 따로 본다
 */
function toBase64Url(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** → Uint8Array. 글자가 base64url이 아니면 null */
function fromBase64Url(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch (_) {
    return null;
  }
}

export const PARTY = Object.freeze({
  VERSION: 1,
  MAX: 8,                 // 파티 인원(파티장 포함)
  HUB_PREFIX: 'pty-',
  NAME_MAX: 24,
  ROOM_NAME_MAX: 32,
  FLAG_LOCKED: 1,
  FLAG_ENDED: 2
});

const ALGO = Object.freeze({ name: 'ECDSA', namedCurve: 'P-256' });
const SIGN = Object.freeze({ name: 'ECDSA', hash: 'SHA-256' });
export const PARTY_ID_RE = /^[a-z0-9]{10}$/;
export const PARTY_SECRET_RE = /^[0-9a-f]{24}$/;
export const MEMBER_KEY_RE = /^m[a-z0-9]{11}$/;
const PUB_RE = /^[A-Za-z0-9_-]{87}$/;
const SIG_RE = /^[A-Za-z0-9_-]{86}$/;
/** 방 번호. js/net/room.js, js/platform/web.js의 ROOM_ID_RE와 같다(tests/party.test.mjs가 같은지 본다) */
export const PARTY_ROOM_RE = /^[a-z0-9_-]{1,40}$/i;
/** 방의 플레이어 id(presence 자리 이름). 중계 서버 presence 키 모양과 같다 */
const PLAYER_RE = /^[A-Za-z0-9_-]{1,40}$/;
const HEX = '0123456789abcdef';

const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || null;

/** 이 환경에서 파티를 만들고 받을 수 있는가(https 또는 localhost 페이지, Node 20 이상) */
export function partyCryptoAvailable() {
  return !!subtle() && typeof globalThis.crypto.getRandomValues === 'function';
}

export const newPartyId = () => randomId(10);
export const newMemberKey = () => 'm' + randomId(11);

/** 파티 비밀 값: 12바이트 hex 24자 */
export function newPartySecret() {
  const buf = new Uint8Array(12);
  globalThis.crypto.getRandomValues(buf);
  let s = '';
  for (const b of buf) s += HEX[b >> 4] + HEX[b & 15];
  return s;
}

/** 파티 허브(채널) 이름 */
export function partyTopic(pid, sec) {
  return NET.ROOM_CHANNEL_PREFIX + PARTY.HUB_PREFIX + pid + ':' + sec;
}

/** 이름 정리(한 줄, 제어 문자 없이, n자까지). 화면에는 textContent로만 그린다 */
export function cleanPartyText(v, max) {
  return sanitizeName(String(v == null ? '' : v).replace(/\s+/g, ' '), max);   // \s는 줄 구분 문자(U+2028, U+2029)도 잡는다
}

/** 방 번호 글자 → 그대로 또는 ''(빈 값이나 모양이 틀린 값) */
export function partyRoomId(v) {
  return typeof v === 'string' && PARTY_ROOM_RE.test(v) ? v : '';
}

/* ---------------- 열쇠 ---------------- */

/** 공개 열쇠 글자가 raw P-256 점(65바이트, 첫 바이트 4)을 한 가지 모양으로 쓴 것인가 */
function pubBytes(text) {
  if (typeof text !== 'string' || !PUB_RE.test(text)) return null;
  const raw = fromBase64Url(text);
  if (!raw || raw.length !== 65 || raw[0] !== 4 || toBase64Url(raw) !== text) return null;
  return raw;
}

/** 파티장 열쇠 한 쌍. 비밀 열쇠는 꺼낼 수 없는 CryptoKey(이 탭의 메모리에만 있다) → { privateKey, publicKey, pub } */
export async function makeLeaderKeys() {
  const s = subtle();
  if (!s) throw new Error('no WebCrypto');
  const pair = await s.generateKey(ALGO, false, ['sign', 'verify']);
  const pub = toBase64Url(await s.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: pair.publicKey, pub };
}

/** 파티표의 공개 열쇠 글자 → 확인용 CryptoKey. 모양이 틀리면 예외 */
export async function importLeaderKey(pub) {
  const s = subtle();
  const raw = pubBytes(pub);
  if (!s || !raw) throw new Error('bad party key');
  return s.importKey('raw', raw, ALGO, false, ['verify']);
}

/* ---------------- 파티표 ---------------- */

/** 파티표(믿을 수 없는 값) → { pid, sec, lk, pub, ln } 또는 null */
export function readTicket(v) {
  if (!v || typeof v !== 'object' || v.pv !== PARTY.VERSION) return null;
  const { pid, sec, lk, pub } = v;
  if (typeof pid !== 'string' || !PARTY_ID_RE.test(pid)) return null;
  if (typeof sec !== 'string' || !PARTY_SECRET_RE.test(sec)) return null;
  if (typeof lk !== 'string' || !MEMBER_KEY_RE.test(lk)) return null;
  if (!pubBytes(pub)) return null;
  const ln = cleanPartyText(v.ln, PARTY.NAME_MAX);
  return { pid, sec, lk, pub, ln };
}

/** 방 채널로 보낼 파티표 */
export function ticketMessage(p) {
  return { k: 'offer', pv: PARTY.VERSION, pid: p.pid, sec: p.sec, lk: p.lk, pub: p.pub, ln: cleanPartyText(p.ln, PARTY.NAME_MAX) };
}

/* ---------------- presence 줄 ---------------- */

/** 파티원 줄(믿을 수 없는 값) → { n, r, p, j } 또는 null */
export function readMember(m) {
  if (!m || typeof m !== 'object') return null;
  if (typeof m.n !== 'string' || typeof m.r !== 'string' || typeof m.p !== 'string') return null;
  if (typeof m.j !== 'number' || !Number.isSafeInteger(m.j) || m.j <= 0) return null;
  const r = m.r === '' ? '' : partyRoomId(m.r);
  if (m.r !== '' && !r) return null;
  if (m.p !== '' && !PLAYER_RE.test(m.p)) return null;
  return { n: cleanPartyText(m.n, PARTY.NAME_MAX), r, p: m.p, j: m.j };
}

/** 파티장 줄(믿을 수 없는 값) → { q, r, nm, f, at, sig } 또는 null. 모양만 본다(서명은 verifyBeacon) */
export function readBeacon(m) {
  if (!m || typeof m !== 'object') return null;
  const { q, r, nm, f, at, sig } = m;
  if (typeof q !== 'number' || !Number.isSafeInteger(q) || q <= 0) return null;
  if (typeof r !== 'string' || (r !== '' && !partyRoomId(r))) return null;
  if (typeof nm !== 'string' || nm !== cleanPartyText(nm, PARTY.ROOM_NAME_MAX)) return null;
  if (typeof f !== 'number' || !Number.isInteger(f) || f < 0 || f > 3) return null;
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0) return null;
  if (typeof sig !== 'string' || !SIG_RE.test(sig)) return null;
  // 서명 글자는 한 가지 모양만 받는다(64바이트를 base64url로 쓴 그대로)
  const bytes = fromBase64Url(sig);
  if (!bytes || bytes.length !== 64 || toBase64Url(bytes) !== sig) return null;
  return { q, r, nm, f, at, sig };
}

/** 서명 대상 바이트 */
export function beaconBytes(pid, lk, b) {
  return new TextEncoder().encode(JSON.stringify(['warhop-party', PARTY.VERSION, pid, lk, b.q, b.r, b.nm, b.f, b.at]));
}

/** 파티장 줄을 만들어 서명한다 → presence에 더할 { q, r, nm, f, at, sig } */
export async function signBeacon(privateKey, pid, lk, b) {
  const s = subtle();
  if (!s) throw new Error('no WebCrypto');
  const line = {
    q: Math.max(1, Math.floor(Number(b.q) || 1)),
    r: partyRoomId(b.r),
    nm: cleanPartyText(b.nm, PARTY.ROOM_NAME_MAX),
    f: (Number(b.f) | 0) & 3,
    at: Math.max(1, Math.round(Number(b.at) || Date.now()))
  };
  line.sig = toBase64Url(await s.sign(SIGN, privateKey, beaconBytes(pid, lk, line)));
  return line;
}

/** 파티장 줄 확인 → { q, r, nm, f, at } 또는 null(모양이 틀렸거나 서명이 맞지 않음) */
export async function verifyBeacon(publicKey, pid, lk, meta) {
  const b = readBeacon(meta);
  const s = subtle();
  if (!b || !s || !publicKey) return null;
  let good = false;
  try { good = await s.verify(SIGN, publicKey, fromBase64Url(b.sig), beaconBytes(pid, lk, b)); } catch (_) { good = false; }
  return good ? { q: b.q, r: b.r, nm: b.nm, f: b.f, at: b.at } : null;
}

/* ---------------- 연결 ---------------- */

/** 지금 설정(window.SKALA_CONFIG)에서 파티 허브에 붙을 소켓 옵션. 설정이 모자라면 null */
export function partySocketOptions(topic, config) {
  const all = config || globalThis.SKALA_CONFIG || {};
  const transport = String(all.transport || 'supabase').trim().toLowerCase();
  if (transport === 'relay' || transport === 'server') {
    const url = String((all.relay && all.relay.url) || '').trim();
    if (!url) return null;
    return { endpoint: hubEndpoint(url, topic), heartbeatRef: HUB_HEARTBEAT_REF, presenceLimit: { ...HUB_PRESENCE_LIMIT } };
  }
  const url = String((all.supabase && all.supabase.url) || '').trim();
  const key = String((all.supabase && all.supabase.anonKey) || '').trim();
  return url && key ? { url, key } : null;
}

/**
 * 파티 허브 연결 하나. 게임의 로비, 방 연결과 따로 연다(방에서 나와도, 메뉴로 가도 남는다).
 * @param {{ topic:string, key:string, config?:object, socket?:object, log?:Function }} o
 *   key = 내 presence 자리 이름(newMemberKey), socket = RealtimeSocket에 더할 옵션(시험용 WebSocket 등)
 * @returns {{ start():void, track(meta:object):Promise<string>, members():Array<{key,metas}>, on(ev,fn):Function, readonly connected:boolean, close():void }}
 *   이벤트: 'change'(presence가 바뀜), 'state'(connected:boolean)
 */
export function createPartyLink(o = {}) {
  const log = typeof o.log === 'function' ? o.log : () => {};
  const opts = partySocketOptions(o.topic, o.config);
  if (!opts) throw new Error('party link: no config');
  const sock = new RealtimeSocket({ ...opts, ...(o.socket || {}) });
  const ch = sock.channel(o.topic, { presence: true, presenceKey: String(o.key) });
  const fns = { change: new Set(), state: new Set() };
  const fire = (ev, v) => { for (const fn of [...fns[ev]]) { try { fn(v); } catch (e) { log('party link listener', e && e.message); } } };
  let closed = false, started = false;
  ch.on('presence', () => fire('change'));
  ch.on('joined', () => fire('state', true));
  ch.on('interrupted', () => fire('state', false));
  return {
    start() {
      if (started || closed) return;
      started = true;
      sock.start();
      ch.join({ timeoutMs: 30000 }).catch(() => {});   // 못 붙어도 소켓이 다시 시도한다
    },
    track(meta) {
      if (closed) return Promise.resolve('closed');
      return ch.track(meta).catch(() => 'error');
    },
    /** 자리마다 줄 전부(같은 자리 이름으로 두 연결이 붙을 수 있다. 어느 줄을 믿을지는 두뇌가 정한다) */
    members() {
      return ch.presence.list().filter((x) => x.metas.length).map(({ key, metas }) => ({ key, metas: metas.slice() }));
    },
    on(ev, fn) {
      const set = fns[ev];
      if (!set || typeof fn !== 'function') return () => {};
      set.add(fn);
      return () => set.delete(fn);
    },
    get connected() { return !closed && ch.state === 'joined'; },
    close() {
      if (closed) return;
      closed = true;
      fns.change.clear(); fns.state.clear();
      // 소켓을 닫으면 서버가 내 presence를 지우고 남은 사람에게 알린다(나가기 요청을 따로 기다리지 않는다)
      try { sock.close(); } catch (_) { /* 이미 닫힘 */ }
    }
  };
}
