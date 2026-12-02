/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 배포 index.html의 modulepreload 목록 시험. main.js에서 닿는 모듈을 빠짐없이 찾고, 진입 태그 앞에 한 번만 넣는지 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleGraph, addModulePreload } from '../tools/build-site.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('main.js에서 닿는 모듈: 메뉴, 엔진, 동적 import까지, 모두 실제 파일', () => {
  const mods = moduleGraph(ROOT);
  for (const m of ['js/main.js', 'js/ui/menu.js', 'js/core/i18n.js', 'js/core/brand.js']) assert.ok(mods.includes(m), m);
  assert.ok(mods.length > 100, '모듈 수 ' + mods.length);
  for (const m of mods) assert.ok(existsSync(join(ROOT, m)), m);
  assert.ok(!mods.some((m) => m.includes('..') || !m.startsWith('js/')), '저장소 밖, js 밖 경로 없음');
});

test('정적, 동적, 부수 효과 import를 따라가고 이름 import(three)는 뺀다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mp-'));
  try {
    mkdirSync(join(dir, 'js', 'a'), { recursive: true });
    writeFileSync(join(dir, 'js', 'main.js'), "import * as THREE from 'three';\nimport { x } from './a/x.js';\nimport './side.js';\nconst l = () => import('./lazy.js');\n// import { no } from './comment.js';\n");
    writeFileSync(join(dir, 'js', 'a', 'x.js'), "export { y } from '../y.js';\nexport const x = 1;\n");
    for (const f of ['y.js', 'side.js', 'lazy.js']) writeFileSync(join(dir, 'js', f), 'export const v = 1;\n');
    assert.deepEqual(moduleGraph(dir), ['js/a/x.js', 'js/lazy.js', 'js/main.js', 'js/side.js', 'js/y.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('진입 태그 앞에 한 번만 넣는다', () => {
  const html = '<head></head><body>\n  <script type="module" src="js/main.js"></script>\n</body>';
  const once = addModulePreload(html, ['js/main.js', 'js/a.js', 'js/b.js']);
  assert.match(once, /<link rel="modulepreload" href="js\/a.js">\n  <link rel="modulepreload" href="js\/b.js">\n  <script type="module" src="js\/main.js">/);
  assert.ok(!once.includes('href="js/main.js"'));
  assert.equal(addModulePreload(once, ['js/a.js', 'js/b.js']), once, '이미 있는 주소는 다시 넣지 않는다');
  assert.match(addModulePreload(once, ['js/a.js', 'js/c.js']), /href="js\/c.js">\n  <script/);
  assert.throws(() => addModulePreload('<body></body>', []), /진입 모듈/);
});

test('실제 index.html에 진입 태그가 있다(배포 때 목록을 붙일 자리)', () => {
  assert.ok(readFileSync(join(ROOT, 'index.html'), 'utf8').includes('<script type="module" src="js/main.js"></script>'));
});
