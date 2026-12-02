/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 우리 도메인 묶음 배포 시험. 배포 워크플로가 묶음(--bundle)으로 만드는지, _headers의 '/js/*' 규칙이 묶음용 캐시 규칙으로
 *          겹치지 않게 바뀌는지, 묶음 파일 이름에 해시가 붙는지(esbuild가 설치돼 있을 때만 실제로 묶어 본다)를 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundledHeaders, BUNDLED_JS_HEADERS } from '../tools/build-site.mjs';
import { bundleGame } from '../tools/bundle.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => readFileSync(join(ROOT, f), 'utf8');

/** _headers를 [경로, 그 아래 헤더 줄들]로 나눈다 */
function rules(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (/^\S/.test(line)) out.push([line.trim(), []]);
    else out[out.length - 1][1].push(line.trim());
  }
  return out;
}

test('배포 워크플로는 의존성을 설치하고 묶음으로 만든다', () => {
  const wf = read('.github/workflows/deploy-pages.yml');
  assert.match(wf, /run: npm ci/);
  assert.match(wf, /run: node tools\/build-site\.mjs --bundle/);
  assert.ok(wf.indexOf('npm ci') < wf.indexOf('--bundle'), '설치가 묶기보다 먼저다');
  assert.match(wf, /pages deploy dist /);
});

test("묶음용 _headers: '/js/*'가 사라지고 이름 고정 스크립트만 no-cache, js/b/는 1년 캐시", () => {
  for (const eol of ['\n', '\r\n']) {
    const src = read('_headers').replace(/\r?\n/g, eol);
    const out = bundledHeaders(src);
    const map = new Map(rules(out));
    assert.ok(!map.has('/js/*'), '겹치는 /js/* 규칙이 없다');
    assert.deepEqual(map.get('/js/config.js'), ['Cache-Control: no-cache']);
    assert.deepEqual(map.get('/js/boot.js'), ['Cache-Control: no-cache']);
    assert.deepEqual(map.get('/js/b/*'), ['Cache-Control: public, max-age=31536000, immutable']);
    assert.ok(!out.replace(/\r\n/g, '').includes('\n') || eol === '\n', '줄바꿈 방식을 섞지 않는다');
    // 나머지 규칙(CSP, 글꼴·모델 캐시 등)은 그대로다
    const before = rules(src).filter(([p]) => p !== '/js/*');
    const after = rules(out).filter(([p]) => !['/js/config.js', '/js/boot.js', '/js/b/*'].includes(p));
    assert.deepEqual(after, before);
  }
  assert.equal(BUNDLED_JS_HEADERS.length, 6);
});

test("'/js/*' 규칙이 없으면 조용히 넘어가지 않고 멈춘다", () => {
  assert.throws(() => bundledHeaders('/*\n  X-Content-Type-Options: nosniff\n'), /\/js\/\*/);
});

const hasEsbuild = existsSync(join(ROOT, 'node_modules', 'esbuild')) && existsSync(join(ROOT, 'node_modules', 'three'));
test('묶음 파일 이름은 모두 해시가 붙는다(진입 main-<해시>.js 포함)', { skip: !hasEsbuild && 'esbuild·three가 설치되지 않음(npm ci)' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'warhop-bundle-'));
  try {
    const r = await bundleGame(ROOT, dir);
    assert.match(r.entry, /^js\/b\/main-[\w-]+\.js$/);
    for (const f of r.files) assert.match(f, /^js\/b\/(?:main|c)-[\w-]+\.(?:js|css)(?:\.map)?$/, f);
    assert.ok(r.initial.length < 40, `처음 받는 조각 수 ${r.initial.length}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
