/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 서버의 브라우저 Origin 검사. 글자가 똑같은 주소 목록에 더해, CrazyGames처럼 게임 파일을 하위 도메인마다 따로 주는 곳을
 *          '://*.' 규칙(중계 서버 server/relay/src/rules.js와 같은 뜻)으로 받는다. 너무 넓은 규칙('*', '*.com')은 설정할 때 거절한다.
 *          플랫폼을 모르는 순수 모듈이라 node 시험이 그대로 쓴다.
 */

/**
 * CrazyGames에 올린 게임이 열리는 주소. 게임 파일은 iframe 안에서 `https://<게임 이름>.game-files.crazygames.com`으로 열리고,
 * 그 iframe이 WebSocket을 열 때 Origin이 이 값이다. 바깥 페이지(www.crazygames.com)는 iframe 안에서 Origin이 되지 않지만
 * 같은 창 미리보기에서 열릴 수 있어 정확한 주소로 함께 둔다.
 */
export const CRAZYGAMES_ORIGINS = Object.freeze([
  'https://*.game-files.crazygames.com',
  'https://www.crazygames.com',
  'https://crazygames.com'
]);

/** 설정 목록에서 'crazygames' 한 단어를 쓰면 위 목록으로 펼친다(terraform·환경 변수에 긴 주소를 적지 않게) */
export const CRAZYGAMES_KEYWORD = 'crazygames';

const HOST_RE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/;

/**
 * 목록 한 칸이 안전한지 본다. → null(괜찮음) | 오류 글자
 * - 정확한 주소: `https://host` 또는 `http://localhost:8080`처럼 scheme://host[:port], 경로 없음
 * - 포트 아무거나: `http://localhost:*`, `http://127.0.0.1:*`만(개발용)
 * - 하위 도메인: `https://*.example.com`. 점 뒤가 최소 두 마디(example.com)여야 한다. `*`, `https://*`, `https://*.com`은 거절
 */
export function checkOriginEntry(entry) {
  const e = String(entry || '').trim();
  if (!e) return '빈 칸';
  if (e === 'null') return null;   // 샌드박스 iframe(allow-same-origin 없음)의 Origin. 쓰려면 일부러 적어야 한다
  if (e.includes('://*.')) {
    const [scheme, suffix] = e.split('://*.');
    if (scheme !== 'https' && scheme !== 'http') return `${e}: scheme은 http 또는 https`;
    if (!HOST_RE.test(suffix) || suffix.split('.').length < 2) return `${e}: '*.' 뒤에는 example.com처럼 두 마디 이상의 도메인`;
    return null;
  }
  if (e.includes('*')) {
    if (/^http:\/\/(localhost|127\.0\.0\.1):\*$/.test(e)) return null;
    return `${e}: '*'는 'https://*.도메인' 또는 'http://localhost:*' 꼴로만 쓴다`;
  }
  let u;
  try { u = new URL(e); } catch (_) { return `${e}: 주소가 아니다`; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.origin !== e) return `${e}: scheme://host[:port] 꼴(경로·끝 / 없이)`;
  return null;
}

/**
 * 쉼표 목록(또는 배열)을 검사·정리한다. 'crazygames'는 CRAZYGAMES_ORIGINS로 펼친다. 잘못된 칸이 있으면 throw.
 * @returns {string[]}
 */
export function parseOrigins(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(',');
  const out = [];
  for (const r of raw) {
    const e = String(r).trim();
    if (!e) continue;
    const list = e.toLowerCase() === CRAZYGAMES_KEYWORD ? CRAZYGAMES_ORIGINS : [e];
    for (const x of list) {
      const err = checkOriginEntry(x);
      if (err) throw new Error(`허용 Origin: ${err}`);
      if (!out.includes(x)) out.push(x);
    }
  }
  return out;
}

/**
 * Origin 하나가 목록에 맞는가. 목록이 비면 검사하지 않는다(개발). Origin이 없으면(브라우저 밖 프로그램) 통과한다:
 * 값을 꾸밀 수 있는 프로그램은 어차피 막을 수 없고, 막아야 할 것은 남의 사이트에 심은 페이지다. 판정은 서버가 하므로 Origin은 보안 경계가 아니다.
 */
export function originAllowed(origin, list) {
  if (!list || !list.length) return true;
  if (origin === undefined || origin === null || origin === '') return true;
  const o = String(origin);
  for (const entry of list) {
    if (entry === o) return true;
    if (entry.endsWith(':*')) {
      const base = entry.slice(0, -1);
      if (o.startsWith(base) && /^\d{1,5}$/.test(o.slice(base.length))) return true;
      continue;
    }
    if (entry.includes('://*.')) {
      const [scheme, suffix] = entry.split('://*.');
      let u = null;
      try { u = new URL(o); } catch (_) { u = null; }
      // 같은 scheme, 기본 포트, 정규형 주소, 진짜 하위 도메인(evilgame-files.crazygames.com 같은 꼬리 맞추기는 안 된다)
      if (u && u.protocol === scheme + ':' && !u.port && u.origin === o && u.hostname.endsWith('.' + suffix.toLowerCase())) return true;
    }
  }
  return false;
}
