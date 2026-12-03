/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 전체 공지의 서명·검증과 공지 줄 형식(공용). 게임 화면(js/net/notice.js), 운영 콘솔(admin/), API Worker(server/api/src/admin.js)가
 *          같은 파일을 import 해 서명 대상 바이트가 한 글자도 다르지 않게 한다. WebCrypto(globalThis.crypto)와 TextEncoder·btoa·atob만 쓰고
 *          다른 파일을 import 하지 않는다(브라우저·Node 20 이상·Cloudflare Workers에서 그대로 돈다). 규약 설명은 js/net/notice.js 맨 위.
 */
/*
 * 공지 한 줄(presence 한 줄)
 *   { nv: 1, id, at, ttl, k, t0, t1?, t2?, sig }
 *   서명 대상 = JSON.stringify(['skala-notice', 1, id, at, ttl, k, 본문])의 UTF-8 바이트. ECDSA P-256 + SHA-256, 서명은 64바이트(r‖s) base64url.
 * 이 파일을 바꾸면 이미 배포된 게임 화면이 새 서명을 버릴 수 있다. 바꾸지 말고, 바꿔야 하면 VERSION을 올리고 받는 쪽부터 배포한다.
 */

export const NOTICE = Object.freeze({
  VERSION: 1,
  MAX_TEXT: 200,        // 본문 글자 수(UTF-16 단위)
  CHUNK: 100,           // presence 한 칸에 싣는 글자 수
  MIN_TTL: 5,           // 화면에 떠 있는 시간(초)
  MAX_TTL: 3600,
  DEFAULT_TTL: 30,
  RETRACT_TTL: 120,     // 내리기 줄을 올려 두는 시간(초)
  SKEW_MS: 300000,      // 운영자 PC와 받는 PC의 시계 차이를 이만큼(5분) 봐준다
  MIN_SHOW_MS: 4000     // 늦게 받았어도 이만큼은 띄운다
});

const ALGO = Object.freeze({ name: 'ECDSA', namedCurve: 'P-256' });
const SIGN = Object.freeze({ name: 'ECDSA', hash: 'SHA-256' });
const SIG_RE = /^[A-Za-z0-9_-]{86}$/;
const SIG_BYTES = 64;   // P-256 서명(r, s 32바이트씩)
export const NOTICE_ID_RE = /^[a-z0-9]{6,16}$/;
const TEXT_KEYS = ['t0', 't1', 't2'];
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

const subtle = () => (globalThis.crypto && globalThis.crypto.subtle) || null;

/** 이 환경에서 서명·검증을 할 수 있는가(https 또는 localhost 페이지, Node 20 이상, Workers) */
export function noticeCryptoAvailable() {
  return !!subtle();
}

/** 공지 이름(영문 소문자·숫자). js/net/realtime.js의 randomId와 같은 글자를 쓴다 */
export function noticeId(len = 10) {
  const buf = new Uint8Array(len);
  globalThis.crypto.getRandomValues(buf);
  let s = '';
  for (let i = 0; i < len; i++) s += ID_CHARS[buf[i] % 36];
  return s;
}

/* ---------------- base64url ---------------- */

export function toBase64Url(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** → Uint8Array. 글자가 base64url이 아니면 null */
export function fromBase64Url(text) {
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

/* ---------------- 본문 ---------------- */

const isHigh = (c) => c >= 0xd800 && c <= 0xdbff;

/** 글자를 n 단위까지 자른다. 한 글자(이모지 등 두 단위짜리)의 가운데에서는 자르지 않는다 */
function cutUnits(s, n) {
  if (s.length <= n) return s;
  return s.slice(0, isHigh(s.charCodeAt(n - 1)) ? n - 1 : n);
}

/** 공지 본문 정리: 한 줄로, 제어 문자 없이, 앞뒤 공백 없이, MAX_TEXT까지 */
export function cleanNoticeText(v) {
  const s = String(v == null ? '' : v).normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cutUnits(s, NOTICE.MAX_TEXT).trim();
}

/** 본문을 presence 칸에 실을 토막으로 나눈다(토막마다 CHUNK 단위까지, 최대 3토막) */
export function splitNoticeText(text) {
  const out = [];
  let rest = String(text);
  while (rest && out.length < TEXT_KEYS.length) {
    const head = cutUnits(rest, NOTICE.CHUNK);
    out.push(head);
    rest = rest.slice(head.length);
  }
  return rest ? null : out;
}

/** 화면에 떠 있는 시간(초)을 허용 범위로. 내리기 줄은 1초부터 */
export const clampNoticeTtl = (v, lo = NOTICE.MIN_TTL) => Math.min(NOTICE.MAX_TTL, Math.max(lo, Math.round(Number(v) || NOTICE.DEFAULT_TTL)));

/** 서명 대상 바이트 */
export function noticeBytes(n) {
  return new TextEncoder().encode(JSON.stringify(['skala-notice', NOTICE.VERSION, n.id, n.at, n.ttl, n.kind, n.text]));
}

/* ---------------- 열쇠 ---------------- */

/**
 * 새 열쇠 한 쌍. → { publicKey, privateKey }(둘 다 base64url 글자: 공개 열쇠는 raw 65바이트, 비밀 열쇠는 PKCS#8)
 * 공개 열쇠는 js/config.js에 넣고, 비밀 열쇠는 API Worker secret(NOTICE_PRIVATE_KEY)에만 둔다(tools/make-notice-key.mjs).
 */
export async function generateNoticeKeys() {
  const s = subtle();
  if (!s) throw new Error('이 환경에서는 서명을 쓸 수 없습니다(WebCrypto 없음)'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  const pair = await s.generateKey(ALGO, true, ['sign', 'verify']);
  const [pub, priv] = await Promise.all([s.exportKey('raw', pair.publicKey), s.exportKey('pkcs8', pair.privateKey)]);
  return { publicKey: toBase64Url(pub), privateKey: toBase64Url(priv) };
}

/** 공개 열쇠 글자 → 검증용 CryptoKey. 글자가 틀리면 예외 */
export async function importNoticePublicKey(text) {
  const s = subtle();
  const raw = fromBase64Url(text);
  if (!s) throw new Error('이 환경에서는 서명을 확인할 수 없습니다(WebCrypto 없음)'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  if (!raw || raw.length !== 65 || raw[0] !== 4) throw new Error('공지 공개 열쇠의 모양이 틀립니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  return s.importKey('raw', raw, ALGO, true, ['verify']);
}

/** 비밀 열쇠 글자 → 서명용 CryptoKey. 기본은 꺼낼 수 없는 열쇠다(저장해 두어도 글자로 되돌릴 수 없다). 글자가 틀리면 예외 */
export async function importNoticePrivateKey(text, { extractable = false } = {}) {
  const s = subtle();
  const der = fromBase64Url(String(text == null ? '' : text).replace(/\s+/g, ''));
  if (!s) throw new Error('이 환경에서는 서명을 쓸 수 없습니다(WebCrypto 없음)'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  if (!der || der.length < 100) throw new Error('운영자 열쇠의 모양이 틀립니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  try {
    return await s.importKey('pkcs8', der, ALGO, extractable, ['sign']);
  } catch (_) {
    throw new Error('운영자 열쇠를 읽을 수 없습니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  }
}

/** 이 비밀 열쇠가 이 공개 열쇠의 짝인가(아무 글자나 서명해 보고 확인한다) */
export async function noticeKeysMatch(privateKey, publicKey) {
  const s = subtle();
  if (!s || !privateKey || !publicKey) return false;
  try {
    const probe = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const sig = await s.sign(SIGN, privateKey, probe);
    return await s.verify(SIGN, publicKey, sig, probe);
  } catch (_) {
    return false;
  }
}

/** 붙여 넣은 글자나 열쇠 파일 내용에서 비밀 열쇠 글자를 찾는다(설명 줄이 섞여 있어도 된다. 가장 긴 base64url 토막). 없으면 '' */
export function findNoticePrivateKey(text) {
  const tokens = String(text == null ? '' : text).match(/[A-Za-z0-9_-]{150,}/g) || [];
  return tokens.sort((a, b) => b.length - a.length)[0] || '';
}

/* ---------------- 공지 줄 ---------------- */

/**
 * 공지 줄을 만들어 서명한다. → presence에 올릴 한 줄
 * @param {CryptoKey} privateKey
 * @param {{ text?:string, ttl?:number, kind?:'n'|'x', id?:string, at?:number }} o
 *   kind 'n': text가 꼭 있어야 한다. kind 'x': id(내릴 공지)가 꼭 있어야 하고 본문은 비운다
 */
export async function signNotice(privateKey, o = {}) {
  const s = subtle();
  if (!s) throw new Error('이 환경에서는 서명을 쓸 수 없습니다(WebCrypto 없음)'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  const kind = o.kind === 'x' ? 'x' : 'n';
  const text = kind === 'x' ? '' : cleanNoticeText(o.text);
  if (kind === 'n' && !text) throw new Error('공지 내용이 비어 있습니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  const id = o.id != null ? String(o.id) : noticeId(10);
  if (!NOTICE_ID_RE.test(id)) throw new Error('공지 이름이 틀립니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  const at = Number.isFinite(o.at) ? Math.round(o.at) : Date.now();
  const ttl = clampNoticeTtl(o.ttl, kind === 'x' ? 1 : NOTICE.MIN_TTL);
  const parts = splitNoticeText(text);
  if (!parts) throw new Error('공지 내용이 너무 깁니다'); // i18n-ok: 운영자 공지 도구 오류(플레이어 화면에 나오지 않음)
  const sig = toBase64Url(await s.sign(SIGN, privateKey, noticeBytes({ id, at, ttl, kind, text })));
  const line = { nv: NOTICE.VERSION, id, at, ttl, k: kind, sig };
  parts.forEach((p, i) => { line[TEXT_KEYS[i]] = p; });
  return line;
}

/**
 * presence 한 줄(믿을 수 없는 값) → { id, at, ttl, kind, text, sig } 또는 null. 모양만 본다(서명은 verifyNotice).
 * 본문은 정리한 모양 그대로여야 한다(줄바꿈·제어 문자·앞뒤 공백이 있으면 버린다)
 */
export function readNoticeLine(line) {
  if (!line || typeof line !== 'object' || line.nv !== NOTICE.VERSION) return null;
  const { id, at, ttl, k, sig } = line;
  if (typeof id !== 'string' || !NOTICE_ID_RE.test(id)) return null;
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0) return null;
  if (k !== 'n' && k !== 'x') return null;
  if (typeof ttl !== 'number' || !Number.isInteger(ttl) || ttl < (k === 'x' ? 1 : NOTICE.MIN_TTL) || ttl > NOTICE.MAX_TTL) return null;
  if (typeof sig !== 'string' || !SIG_RE.test(sig)) return null;
  // 서명 글자는 한 가지 모양만 받는다: 64바이트를 base64url로 쓴 그대로(마지막 글자의 남는 비트가 0)여야 한다
  const sigBytes = fromBase64Url(sig);
  if (!sigBytes || sigBytes.length !== SIG_BYTES || toBase64Url(sigBytes) !== sig) return null;
  let text = '';
  for (const key of TEXT_KEYS) {
    const part = line[key];
    if (part === undefined) continue;
    if (typeof part !== 'string' || part.length > NOTICE.CHUNK) return null;
    text += part;
  }
  if (text !== cleanNoticeText(text)) return null;
  if (k === 'n' ? !text : !!text) return null;
  return { id, at, ttl, kind: k, text, sig };
}

/**
 * 공지 줄을 확인한다: 모양, 유효 시간, 서명.
 * @returns {Promise<{ ok:true, notice:{ id, at, ttl, kind, text, until } } | { ok:false, reason:'format'|'future'|'expired'|'signature' }>}
 *   until = 이 공지가 끝나는 시각(ms)
 */
export async function verifyNotice(publicKey, line, now = Date.now()) {
  const n = readNoticeLine(line);
  if (!n) return { ok: false, reason: 'format' };
  const until = n.at + n.ttl * 1000;
  if (n.at > now + NOTICE.SKEW_MS) return { ok: false, reason: 'future' };
  if (now >= until + NOTICE.SKEW_MS) return { ok: false, reason: 'expired' };
  const s = subtle();
  const sig = fromBase64Url(n.sig);
  let good = false;
  try { good = !!s && !!sig && await s.verify(SIGN, publicKey, sig, noticeBytes(n)); } catch (_) { good = false; }
  if (!good) return { ok: false, reason: 'signature' };
  return { ok: true, notice: { id: n.id, at: n.at, ttl: n.ttl, kind: n.kind, text: n.text, until } };
}

/** 지금부터 이 공지를 띄울 시간(ms). 늦게 받았으면 남은 시간만큼, 그래도 MIN_SHOW_MS는 띄운다 */
export function noticeShowMs(notice, now = Date.now()) {
  const full = notice.ttl * 1000;
  return Math.round(Math.min(full, Math.max(NOTICE.MIN_SHOW_MS, notice.until - now)));
}
