/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 배포용 묶음 만들기. esbuild로 js/main.js에서 닿는 게임 모듈(약 170개)과 three.js·cannon-es를 몇 개의 조각으로 묶고,
 *          index.html을 묶음에 맞게 고친다(importmap·CDN 주소를 빼고 진입 조각과 처음 받는 조각을 미리 받게 한다).
 *          CrazyGames 제출본은 언제나 묶고(tools/build-site.mjs --portal crazygames), 우리 도메인 배포는 --bundle일 때만 묶는다.
 */
/**
 * 묶는 규칙
 *   - 진입: js/main.js 하나. 동적 import(플러그인·맵·세션·cannon-es·GLTFLoader…)는 따로 조각이 되어 필요할 때 받는다(splitting).
 *   - 출력: <dist>/js/b/. 파일 이름에 내용 해시가 붙는다(진입 main-<해시>.js, 조각 c-<해시>.js) → 1년 캐시해도 새 배포가 섞이지 않는다.
 *     저장소의 js/<폴더>/파일.js와 같은 깊이라 `new URL('../../assets/…', import.meta.url)`이 그대로 맞는다.
 *   - three·cannon-es는 node_modules(devDependencies, 버전 고정)에서 가져온다. 묶기 전에 index.html importmap의 integrity(sha384)와
 *     내용이 같은지 확인한다 → CDN에서 받던 것과 한 글자도 다르지 않은 코드만 묶인다.
 *   - 목표 ES2022(맵 목록의 최상위 await). 축소(minify)하고, 법적 주석은 뺀다(three·cannon-es는 MIT, docs/ASSETS.md).
 * 사용: const r = await bundleGame(ROOT, distDir); html = bundleHtml(html, r)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

export const BUNDLE_DIR = 'js/b';
export const ENTRY_TAG = '<script type="module" src="js/main.js"></script>';
const CDN = 'https://cdn.jsdelivr.net/npm/';
/**
 * 부팅 때 언제나 동적 import로 받는 모듈(main.js의 플러그인 PLUGIN_NAMES와 맵 목록). 진입처럼 미리 받게 해 계단식 받기를 없앤다.
 * 원본 index.html이 js/game/index.js를 modulepreload하던 것과 같은 이유다
 */
export const BOOT_ENTRIES = Object.freeze(['js/ui/index.js', 'js/net/index.js', 'js/game/index.js', 'js/maps/store.js']);
/** importmap 주소 → node_modules 안 경로 */
const NPM_PATH = (url) => url.slice(CDN.length).replace(/^(three|cannon-es)@[^/]+\//, (m, name) => `node_modules/${name}/`);

/** index.html의 importmap(JSON) */
export function readImportmap(html) {
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('index.html에 importmap이 없습니다');
  return JSON.parse(m[1]);
}

/**
 * node_modules의 three·cannon-es가 importmap integrity(sha384)와 같은지 본다. 다르면 묶지 않는다.
 * @returns {{ url:string, file:string }[]} 확인한 파일
 */
export function verifyVendored(root, html) {
  const map = readImportmap(html);
  const checked = [];
  for (const [url, want] of Object.entries(map.integrity || {})) {
    if (!url.startsWith(CDN)) continue;
    const file = resolve(root, NPM_PATH(url));
    if (!existsSync(file)) throw new Error(`묶을 라이브러리가 없습니다: ${relative(root, file)} (저장소에서 npm ci를 먼저 하세요)`);
    const got = 'sha384-' + createHash('sha384').update(readFileSync(file)).digest('base64');
    if (got !== want) throw new Error(`${relative(root, file)}가 index.html importmap의 integrity와 다릅니다. package.json의 버전을 importmap과 맞추세요`);
    checked.push({ url, file: relative(root, file).split(sep).join('/') });
  }
  if (!checked.length) throw new Error('importmap에 확인할 integrity가 없습니다');
  return checked;
}

/**
 * esbuild로 묶는다.
 * @param {string} root 저장소
 * @param {string} dist 출력 폴더(그 아래 js/b/)
 * @returns {Promise<{ entry:string, files:string[], initial:string[], bytes:number, initialBytes:number, vendored:object[] }>}
 *   경로는 dist 기준 '/' 구분. initial = 진입 조각과 그것이 정적으로 부르는 조각(페이지를 열 때 바로 받는 것)
 */
export async function bundleGame(root, dist) {
  let esbuild;
  try { esbuild = await import('esbuild'); }
  catch (err) { throw new Error('esbuild가 없습니다. 저장소에서 npm ci(또는 npm install)를 먼저 하세요'); }
  const vendored = verifyVendored(root, readFileSync(join(root, 'index.html'), 'utf8'));
  const outdir = resolve(dist, BUNDLE_DIR);
  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['js/main.js'],
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    outdir,
    entryNames: '[name]-[hash]',
    chunkNames: 'c-[hash]',
    metafile: true,
    logLevel: 'silent'
  });
  const outputs = result.metafile.outputs;
  const toDist = (abs) => relative(dist, resolve(root, abs)).split(sep).join('/');
  const files = Object.keys(outputs).map(toDist).sort();
  const entryKey = Object.keys(outputs).find((k) => outputs[k].entryPoint === 'js/main.js');
  if (!entryKey) throw new Error('묶음에서 진입 조각(js/main.js)을 찾지 못했습니다');
  // 처음 받는 조각: 진입과 부팅 모듈(BOOT_ENTRIES)에서 정적 import로 닿는 것(그 밖의 동적 import는 필요할 때 받는다)
  const initialKeys = new Set();
  const bootKeys = Object.keys(outputs).filter((k) => BOOT_ENTRIES.includes(outputs[k].entryPoint));
  const stack = [entryKey, ...bootKeys];
  while (stack.length) {
    const k = stack.pop();
    if (initialKeys.has(k)) continue;
    initialKeys.add(k);
    for (const imp of outputs[k].imports || []) if (imp.kind === 'import-statement' && outputs[imp.path]) stack.push(imp.path);
  }
  const initial = [...initialKeys].map(toDist).sort();
  const size = (rel) => statSync(join(dist, rel)).size;
  for (const f of files) {
    const src = readFileSync(join(dist, f), 'utf8');
    if (src.includes(CDN) || /\bimport\s*\(\s*["']https?:/.test(src) || /\bfrom\s*["']https?:/.test(src)) throw new Error(`묶음에 외부 모듈 주소가 남았습니다: ${f}`);
  }
  return {
    entry: toDist(entryKey), files, initial, vendored,
    bytes: files.reduce((n, f) => n + size(f), 0),
    initialBytes: initial.reduce((n, f) => n + size(f), 0)
  };
}

/**
 * index.html을 묶음에 맞게 고친다.
 *   - importmap과 CDN modulepreload, 원본 모듈(js/game/index.js) 미리 받기를 뺀다
 *   - CSP script-src에서 jsDelivr와 importmap 해시를 뺀다(인라인 스크립트가 없어진다)
 *   - 진입 태그를 묶음 진입으로 바꾸고, 처음 받는 조각을 modulepreload로 먼저 받게 한다
 *   - <html data-boot-bytes>에 처음 받는 크기를 적는다(js/boot.js 진행 막대)
 * @param {string} html
 * @param {{ entry:string, initial:string[] }} bundle
 * @param {{ bootBytes?: number }} [opt]
 */
export function bundleHtml(html, bundle, { bootBytes = 0 } = {}) {
  if (!html.includes(ENTRY_TAG)) throw new Error('index.html에 진입 모듈 태그가 없습니다');
  let out = html
    .replace(/[ \t]*<script type="importmap">[\s\S]*?<\/script>\r?\n/, '')
    .replace(/[ \t]*<link rel="modulepreload" href="https:\/\/[^"]*"[^>]*>\r?\n/g, '')
    .replace(/[ \t]*<link rel="modulepreload" href="js\/[^"]*">\r?\n/g, '');
  out = out.replace(/(script-src [^;]*);/, (m, dir) => dir.split(' ').filter((tok) => tok !== 'https://cdn.jsdelivr.net' && !/^'sha256-/.test(tok)).join(' ') + ';');
  const preload = bundle.initial.filter((f) => f !== bundle.entry).map((f) => `<link rel="modulepreload" href="${f}">`);
  out = out.replace(ENTRY_TAG, [...preload, `<script type="module" src="${bundle.entry}"></script>`].join('\n  '));
  if (bootBytes > 0) out = out.replace(/<html([^>]*)>/, (m, attrs) => (/data-boot-bytes=/.test(attrs) ? m : `<html${attrs} data-boot-bytes="${Math.round(bootBytes)}">`));
  if (/cdn\.jsdelivr\.net/.test(out.replace(/<!--[\s\S]*?-->/g, ''))) throw new Error('묶은 index.html에 jsDelivr 주소가 남았습니다');
  return out;
}

/**
 * 첫 화면까지 받는 크기(진행 막대의 100% 기준): 처음 받는 JS 조각 + 진입 전에 읽는 일반 스크립트·스타일·미리 받는 글꼴·제목 그림.
 * @param {string} dist
 * @param {string} html 고친 index.html
 * @param {string[]} js 처음 받는 JS(dist 기준)
 */
export function bootBytesOf(dist, html, js) {
  const refs = new Set(js);
  for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"[^>]*>/g)) {
    const tag = m[0], ref = m[1];
    if (/^(?:https?:|data:|\/\/)/.test(ref)) continue;
    if (/^<link/.test(tag) && !/rel="(?:stylesheet|preload|modulepreload)"/.test(tag)) continue;
    refs.add(ref.split('?')[0]);
  }
  let n = 0;
  for (const ref of refs) { const f = join(dist, ref); if (existsSync(f)) n += statSync(f).size; }
  return n;
}
