/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 서버 Origin 규칙(server/core/origins.js) 시험. 정확한 주소, CrazyGames 하위 도메인 규칙, 너무 넓은 규칙 거절,
 *          설정 읽기(--origins·ALLOWED_ORIGINS의 'crazygames' 펼치기)와 terraform 기본값이 CrazyGames를 넣는지 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CRAZYGAMES_ORIGINS, checkOriginEntry, originAllowed, parseOrigins } from '../server/core/origins.js';
import { loadConfig } from '../server/node/config.js';

const SITE = 'https://warhop.minkyulabs.com';

test('목록이 비면 검사하지 않고, Origin 없는 요청(브라우저 밖)은 통과', () => {
  assert.equal(originAllowed('https://evil.example', []), true);
  assert.equal(originAllowed(undefined, [SITE]), true);
  assert.equal(originAllowed('', [SITE]), true);
});

test('정확한 주소는 글자가 같을 때만', () => {
  const list = parseOrigins(SITE);
  assert.equal(originAllowed(SITE, list), true);
  for (const bad of [SITE + '/', SITE + ':443', 'http://warhop.minkyulabs.com', 'https://warhop.minkyulabs.com.evil.example', 'https://evil.example']) {
    assert.equal(originAllowed(bad, list), false, bad);
  }
});

test("'crazygames'는 CrazyGames 주소 묶음으로 펼쳐지고 하위 도메인만 받는다", () => {
  const list = parseOrigins(`${SITE},crazygames`);
  assert.deepEqual(list, [SITE, ...CRAZYGAMES_ORIGINS]);
  for (const ok of ['https://warhop.game-files.crazygames.com', 'https://a.b.game-files.crazygames.com', 'https://www.crazygames.com', 'https://crazygames.com']) {
    assert.equal(originAllowed(ok, list), true, ok);
  }
  for (const bad of ['https://game-files.crazygames.com', 'https://evilgame-files.crazygames.com', 'http://warhop.game-files.crazygames.com',
    'https://warhop.game-files.crazygames.com:444', 'https://game-files.crazygames.com.evil.example', 'https://evil.crazygames.com.example', 'null']) {
    assert.equal(originAllowed(bad, list), false, bad);
  }
});

test('너무 넓거나 잘못된 규칙은 설정할 때 거절', () => {
  for (const bad of ['*', 'https://*', 'https://*.com', 'https://*.', 'ftp://*.example.com', 'https://a.example/', 'https://a.example/path', 'https://*a.example', 'a.example', 'https://x:*']) {
    assert.ok(checkOriginEntry(bad), bad);
    assert.throws(() => parseOrigins(bad), /허용 Origin/, bad);
  }
  for (const ok of ['https://a.example', 'http://localhost:8080', 'http://localhost:*', 'http://127.0.0.1:*', 'https://*.example.com', 'null']) {
    assert.equal(checkOriginEntry(ok), null, ok);
  }
  assert.equal(originAllowed('null', parseOrigins('null')), true, '샌드박스 iframe은 일부러 적을 때만');
});

test('localhost:* 는 포트 숫자만', () => {
  const list = parseOrigins('http://localhost:*');
  assert.equal(originAllowed('http://localhost:5173', list), true);
  assert.equal(originAllowed('http://localhost:abc', list), false);
  assert.equal(originAllowed('http://localhost.evil.example:80', list), false);
});

test('설정: ALLOWED_ORIGINS의 crazygames 펼치기, 잘못된 값은 시작 전에 오류', () => {
  const { config } = loadConfig([], { ALLOWED_ORIGINS: `${SITE}, crazygames` });
  assert.deepEqual([...config.allowedOrigins], [SITE, ...CRAZYGAMES_ORIGINS]);
  assert.throws(() => loadConfig(['--origins', '*'], {}), /허용 Origin/);
});

test('terraform 기본 허용 Origin에 CrazyGames가 들어 있다', () => {
  const main = readFileSync(new URL('../infra/aws/main.tf', import.meta.url), 'utf8');
  assert.match(main, /allowed_origins\s*=\s*var\.allowed_origins != "" \? var\.allowed_origins : "https:\/\/\$\{var\.domain\},https:\/\/www\.\$\{var\.domain\},crazygames"/);
});
