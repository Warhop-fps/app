/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 공개할 게임 파일만 골라 Cloudflare Pages 배포 폴더(dist/)를 만든다. --portal crazygames|itch면 CrazyGames·itch.io에 올릴 폴더와 zip을 만든다.
 *          포털 제출본은 결제가 없는 판이다: js/config.js에 portal.noPay = true를 넣고, 개인정보 처리방침의 결제 문단을 뺀다.
 */
/**
 * 사용법
 *   node tools/build-site.mjs                              dist/ (AWS S3 업로드는 tools/aws-static.mjs, 예전 계획인 Cloudflare Pages도 같은 폴더)
 *   node tools/build-site.mjs --portal crazygames          dist-crazygames/ + dist-crazygames.zip (기본 출시: 광고 꺼짐)
 *   node tools/build-site.mjs --portal crazygames --ads    정식 출시(Full Launch) 제출본: 광고(중간·보상) 켬
 *   node tools/build-site.mjs --portal itch                dist-itch/ + dist-itch.zip (itch.io HTML5 업로드, SDK·광고 없음, docs/ITCH_SOP.md)
 *   node tools/build-site.mjs --bundle                     dist/를 esbuild 묶음으로(tools/bundle.mjs). 실제 배포(.github/workflows/deploy-pages.yml)는 이것을 쓴다
 *   node tools/build-site.mjs --portal crazygames --no-bundle   묶지 않은 제출본(비교·문제 찾기용)
 *
 * CrazyGames 제출본(docs/PORTAL.md):
 *   - 파일은 CrazyGames CDN(https://<게임>.game-files.crazygames.com/<게임>/<버전>/index.html)에서 열린다. 모든 경로는 상대 경로다.
 *   - index.html <head>에 SDK 스크립트 태그를 넣고, js/config.js에 portal: { id: 'crazygames', ads } 를 더한다(js/platform이 읽는다).
 *   - _headers(Pages 전용)·.nojekyll은 넣지 않는다. 문서·시험·도구·서버·dev도 넣지 않는다.
 *   - 게임 코드는 esbuild 묶음(js/b/)이다. three.js·cannon-es까지 묶어 CDN(jsDelivr)에 기대지 않는다. js/에는 config.js·boot.js와 묶음만 들어간다.
 *   - 문서 한도: 파일 1500개, 전체 250MB, 처음 받는 크기 50MB(모바일 홈 20MB). 넘으면 실패한다.
 *
 * itch.io 제출본(docs/ITCH_SOP.md):
 *   - zip 맨 위에 index.html이 있고 모든 경로가 상대 경로다. 파일은 https://html.itch.zone/html/<번호>/index.html 같은 주소에서 열린다.
 *   - SDK 태그는 넣지 않는다. js/config.js에 portal: { id: 'itch', ads: 'off', noPay: true }를 더한다.
 *   - 한도(itch.io HTML5 안내): 파일 1000개, 풀었을 때 500MB, 파일 하나 200MB, 경로 240자. 넘으면 실패한다.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { BUNDLE_DIR, bundleGame, bundleHtml, bootBytesOf } from './bundle.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const SHIPPED = Object.freeze(['index.html', 'privacy.html', '_headers', 'css', 'js', 'audio', 'assets', 'fonts', '.nojekyll']);
/** CrazyGames 제출본에 넣는 것. 개인정보 처리방침은 계정·건의를 저장하므로 함께 둔다(문서: User Consent) */
export const PORTAL_SHIPPED = Object.freeze(['index.html', 'privacy.html', 'css', 'js', 'audio', 'assets', 'fonts']);
export const PORTAL_SDK_TAG = '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>';
/** CrazyGames 기술 요건(docs.crazygames.com/requirements/technical) */
export const PORTAL_LIMITS = Object.freeze({ files: 1500, totalBytes: 250 * 1024 * 1024, initialBytes: 50 * 1024 * 1024, mobileBytes: 20 * 1024 * 1024 });
/** itch.io HTML5 업로드 한도(itch.io 문서 'Uploading HTML5 games') */
export const ITCH_LIMITS = Object.freeze({ files: 1000, totalBytes: 500 * 1024 * 1024, fileBytes: 200 * 1024 * 1024, pathChars: 240 });
/** 포털별 제출본 설정. sdk: index.html에 CrazyGames SDK 태그를 넣는가 */
export const PORTAL_TARGETS = Object.freeze({
  crazygames: Object.freeze({ dir: 'dist-crazygames', zip: 'dist-crazygames.zip', sdk: true, limits: PORTAL_LIMITS }),
  itch: Object.freeze({ dir: 'dist-itch', zip: 'dist-itch.zip', sdk: false, limits: ITCH_LIMITS })
});
const OPTIONAL = new Set(['assets', 'fonts', '.nojekyll']);

function copyList(root, dist, list) {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  const copied = [];
  for (const file of list) {
    const source = resolve(root, file);
    if (!existsSync(source)) {
      if (OPTIONAL.has(file)) continue;
      throw new Error('필수 배포 파일이 없습니다: ' + file);
    }
    cpSync(source, resolve(dist, file), { recursive: true, dereference: true });
    copied.push(file);
  }
  return copied;
}

/** 상대 경로 import(정적·동적, 글자 그대로인 것만). 'three' 같은 이름 import는 importmap이 맡으므로 뺀다 */
const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+\.js)['"]/g;

/**
 * js/main.js에서 닿는 게임 모듈 목록(저장소 기준 경로, 정렬).
 * ES 모듈은 파일을 받아 봐야 다음 import를 알기 때문에 받기가 계단처럼 이어진다. 목록을 미리 알려 주면 한꺼번에 받는다.
 */
export function moduleGraph(root = ROOT, entry = 'js/main.js') {
  const seen = new Set();
  const stack = [entry];
  // main.js는 플러그인을 `./${이름}/index.js`로 불러 글자 그대로의 경로가 없다. 이름 목록(PLUGIN_NAMES)을 읽어 진입점에 더한다
  const entrySrc = existsSync(resolve(root, entry)) ? readFileSync(resolve(root, entry), 'utf8') : '';
  const plugins = entrySrc.match(/PLUGIN_NAMES\s*=\s*(?:Object\.freeze\(\s*)?\[([^\]]*)\]/);
  if (plugins) for (const m of plugins[1].matchAll(/['"]([\w-]+)['"]/g)) stack.push(`${entry.replace(/[^/]+$/, '')}${m[1]}/index.js`);
  while (stack.length) {
    const rel = stack.pop();
    if (seen.has(rel)) continue;
    const full = resolve(root, rel);
    if (!existsSync(full)) continue;
    seen.add(rel);
    const src = readFileSync(full, 'utf8').replace(/^\s*\/\/.*$/gm, '');   // 줄 주석만 뺀다(블록 주석 패턴은 문자열 속 '/*'와 헷갈린다)
    for (const m of src.matchAll(IMPORT_RE)) {
      stack.push(relative(root, resolve(full, '..', m[1])).split(sep).join('/'));
    }
  }
  return [...seen].sort();
}

/** index.html의 진입 모듈 태그 앞에 modulepreload 줄을 넣는다. 이미 적힌 주소는 다시 넣지 않는다 */
export function addModulePreload(html, modules) {
  const tag = '<script type="module" src="js/main.js"></script>';
  if (!html.includes(tag)) throw new Error('index.html에 진입 모듈 태그가 없습니다');
  const fresh = modules.filter((m) => m !== 'js/main.js' && !html.includes(`rel="modulepreload" href="${m}"`));
  if (!fresh.length) return html;
  const links = fresh.map((m) => `<link rel="modulepreload" href="${m}">`).join('\n  ');
  return html.replace(tag, `${links}\n  ${tag}`);
}

function preloadIndex(root, dir) {
  const indexPath = join(dir, 'index.html');
  const html = addModulePreload(readFileSync(indexPath, 'utf8'), moduleGraph(root));
  writeFileSync(indexPath, withBootBytes(html, bootBytesOf(dir, html, [])));
}

/** <html data-boot-bytes>(js/boot.js 진행 막대의 100% 기준)를 적는다 */
function withBootBytes(html, bytes) {
  if (!(bytes > 0) || /data-boot-bytes=/.test(html)) return html;
  return html.replace(/<html([^>]*)>/, (m, attrs) => `<html${attrs} data-boot-bytes="${Math.round(bytes)}">`);
}

/** 묶지 않은 js/ 대신 묶음과 그 앞에 읽는 일반 스크립트만 둔다 */
export const BUNDLE_KEEP_JS = Object.freeze(['js/config.js', 'js/boot.js']);

/**
 * dir(이미 복사한 배포 폴더)의 게임 코드를 묶음으로 바꾼다. js/는 BUNDLE_KEEP_JS와 js/b/만 남는다.
 * @returns {Promise<object>} bundleGame 결과
 */
async function bundleInto(root, dir) {
  rmSync(join(dir, 'js'), { recursive: true, force: true });
  mkdirSync(join(dir, 'js'), { recursive: true });
  for (const f of BUNDLE_KEEP_JS) cpSync(resolve(root, f), resolve(dir, f));
  const bundle = await bundleGame(root, dir);
  const indexPath = join(dir, 'index.html');
  let html = bundleHtml(readFileSync(indexPath, 'utf8'), bundle);
  html = withBootBytes(html, bootBytesOf(dir, html, bundle.initial));
  writeFileSync(indexPath, html);
  return bundle;
}

export function buildSite(root = ROOT) {
  const dist = resolve(root, 'dist');
  const copied = copyList(root, dist, SHIPPED);
  if (copied.includes('index.html') && existsSync(join(dist, 'js', 'main.js'))) preloadIndex(root, dist);
  return copied;
}

/** 묶음 배포의 캐시 규칙: 이름이 바뀌지 않는 두 스크립트만 매번 확인하고, 해시 이름의 묶음(js/b/)은 1년 캐시한다 */
export const BUNDLED_JS_HEADERS = Object.freeze([
  '/js/config.js', '  Cache-Control: no-cache',
  '/js/boot.js', '  Cache-Control: no-cache',
  `/${BUNDLE_DIR}/*`, '  Cache-Control: public, max-age=31536000, immutable'
]);

/**
 * _headers의 '/js/*: no-cache' 규칙을 묶음용 규칙(BUNDLED_JS_HEADERS)으로 바꾼다.
 * Pages는 한 주소에 맞는 규칙들의 같은 헤더 값을 쉼표로 이어 붙이므로, '/js/*'를 남긴 채 '/js/b/*'를 더하면 안 된다.
 * @param {string} text _headers 내용
 */
export function bundledHeaders(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const re = /^\/js\/\*\r?\n[ \t]+Cache-Control: no-cache\r?\n/m;
  if (!re.test(text)) throw new Error("_headers에서 '/js/*' no-cache 규칙을 찾지 못했습니다");
  const out = text.replace(re, BUNDLED_JS_HEADERS.join(eol) + eol);
  if (/^\/js\/\*/m.test(out)) throw new Error("_headers에 '/js/*' 규칙이 남았습니다");
  return out;
}

/** dist/를 묶음으로 만든다(--bundle). _headers의 CSP는 jsDelivr를 더 허용할 뿐이라 그대로 두고, 캐시 규칙만 묶음에 맞춘다 */
export async function buildSiteBundled(root = ROOT) {
  const dist = resolve(root, 'dist');
  const copied = copyList(root, dist, SHIPPED);
  const bundle = await bundleInto(root, dist);
  const headersPath = join(dist, '_headers');
  writeFileSync(headersPath, bundledHeaders(readFileSync(headersPath, 'utf8')));
  return { copied, bundle };
}

/** 폴더 안 파일 목록(상대 경로 '/' 구분, 정렬) */
export function listFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base));
    else out.push(relative(base, full).split(sep).join('/'));
  }
  return out;
}

/** index.html에 SDK 태그를 넣는다. 게임 코드(config.js, main.js)보다 앞, CSP meta 뒤 */
export function addSdkTag(html) {
  if (html.includes(PORTAL_SDK_TAG)) return html;
  const at = html.indexOf('<meta name="referrer"');
  if (at < 0) throw new Error('index.html에서 SDK 태그를 넣을 자리를 찾지 못했습니다');
  return html.slice(0, at) + '<!-- CrazyGames SDK v3 (tools/build-site.mjs --portal crazygames) -->\n  ' + PORTAL_SDK_TAG + '\n  ' + html.slice(at);
}

/** js/config.js에 포털 설정을 더한다. 포털 제출본은 언제나 noPay(결제·코인을 숨긴다)다 */
export function addPortalConfig(src, ads, id = 'crazygames') {
  if (!PORTAL_TARGETS[id]) throw new Error('알 수 없는 포털: ' + id);
  const value = `portal: { id: '${id}', ads: '${ads ? 'on' : 'off'}', noPay: true }`;
  if (/\bportal\s*:/.test(src)) throw new Error('js/config.js에 이미 portal 설정이 있습니다');
  const next = src.replace(/\r?\n\};\s*$/, `,\n  ${value}\n};\n`);
  if (next === src) throw new Error('js/config.js의 끝(};)을 찾지 못했습니다');
  return next;
}

/**
 * 개인정보 처리방침에서 결제 문단을 빼고 포털용 문단을 꺼낸다.
 *   <!-- pay -->…<!-- /pay -->   결제가 있는 판(우리 도메인)에만 둔다 → 지운다
 *   <!--portal …-->              포털 제출본에만 보인다 → 주석을 벗긴다
 * @param {string} html
 */
export function portalPrivacy(html) {
  let out = html.replace(/<!-- pay -->[\s\S]*?<!-- \/pay -->/g, '');
  out = out.replace(/<!--portal ([\s\S]*?)-->/g, '$1');
  if (/<!-- \/?pay -->/.test(out)) throw new Error('privacy.html의 pay 표시가 짝이 맞지 않습니다');
  return out;
}

/** 포털 제출본에 남으면 안 되는 결제 흔적(글자). 시험과 빌드가 같이 본다 */
export const PAY_WORDS = Object.freeze(['토스', 'tosspayments', '결제', '환불']);

/** 제출 폴더에서 사람이 읽는 글자 파일(html·css·json·txt)에 결제 흔적이 있으면 그 파일 목록. js는 주석·번역 표가 섞여 보지 않는다(화면은 noPay가 막는다) */
export function payLeftovers(dir, files) {
  return files.filter((f) => /\.(html|css|json|txt)$/i.test(f))
    .filter((f) => { const text = readFileSync(join(dir, f), 'utf8'); return PAY_WORDS.some((w) => text.includes(w)); });
}

/**
 * 포털(CrazyGames·itch.io) 제출 폴더와 zip을 만든다.
 * @param {string} [root]
 * @param {{ portal?: 'crazygames'|'itch', ads?: boolean, zip?: boolean, bundle?: boolean, dir?: string, zipPath?: string }} [opt]
 *   bundle(기본 true): esbuild 묶음. dir·zipPath: 출력 위치(기본 저장소의 dist-<포털>/, dist-<포털>.zip. QA는 임시 폴더를 준다)
 * @returns {Promise<{ portal:string, dir:string, zip:string|null, files:number, bytes:number, copied:string[], bundle:object|null }>}
 */
export async function buildPortal(root = ROOT, { portal = 'crazygames', ads = false, zip = true, bundle = true, dir: outDir = null, zipPath: outZip = null } = {}) {
  const target = PORTAL_TARGETS[portal];
  if (!target) throw new Error('알 수 없는 포털: ' + portal);
  if (portal === 'itch' && ads) throw new Error('itch.io 제출본에는 광고가 없습니다');
  const dir = outDir ? resolve(outDir) : resolve(root, target.dir);
  const copied = copyList(root, dir, PORTAL_SHIPPED);
  const indexPath = join(dir, 'index.html');
  if (target.sdk) writeFileSync(indexPath, addSdkTag(readFileSync(indexPath, 'utf8')));
  const privacyPath = join(dir, 'privacy.html');
  if (existsSync(privacyPath)) writeFileSync(privacyPath, portalPrivacy(readFileSync(privacyPath, 'utf8')));
  const bundled = bundle ? await bundleInto(root, dir) : (preloadIndex(root, dir), null);
  const configPath = join(dir, 'js', 'config.js');
  writeFileSync(configPath, addPortalConfig(readFileSync(configPath, 'utf8'), ads, portal));
  const files = listFiles(dir);
  const bytes = files.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
  const limits = target.limits;
  if (files.length > limits.files) throw new Error(`파일이 너무 많습니다: ${files.length} > ${limits.files}`);
  if (bytes > limits.totalBytes) throw new Error(`전체 크기가 한도를 넘습니다: ${bytes}`);
  if (limits.fileBytes) for (const f of files) if (statSync(join(dir, f)).size > limits.fileBytes) throw new Error('파일 하나가 한도를 넘습니다: ' + f);
  if (limits.pathChars) for (const f of files) if (f.length >= limits.pathChars) throw new Error('경로가 너무 깁니다: ' + f);
  const left = payLeftovers(dir, files);
  if (left.length) throw new Error('포털 제출본에 결제 글자가 남았습니다: ' + left.join(', '));
  let zipPath = null;
  if (zip) {
    zipPath = outZip ? resolve(outZip) : resolve(root, target.zip);
    writeFileSync(zipPath, makeZip(files.map((f) => ({ name: f, data: readFileSync(join(dir, f)) }))));
  }
  return { portal, dir, zip: zipPath, files: files.length, bytes, copied, bundle: bundled };
}

/* ---------------- zip(작은 구현: deflate, zip64 없음. 4GB보다 훨씬 작은 제출본용) ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * @param {{name:string, data:Buffer}[]} entries 폴더 기준 경로('/' 구분)
 * @returns {Buffer}
 */
export function makeZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 11 << 5 | 6;   // 2026-11-06: 같은 입력이면 같은 zip
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data, { level: 9 });
    const useDeflate = packed.length < data.length;
    const body = useDeflate ? packed : data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(useDeflate ? 8 : 0, 8); local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(useDeflate ? 8 : 0, 10); central.writeUInt16LE(DOS_TIME, 12); central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const portal = args.includes('--portal') ? args[args.indexOf('--portal') + 1] : '';
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  const report = (b) => { if (b) console.log(`묶음 ${BUNDLE_DIR}/: 조각 ${b.files.length}개 ${kb(b.bytes)} · 처음 받는 조각 ${b.initial.length}개 ${kb(b.initialBytes)} · three·cannon-es는 importmap integrity와 같은지 확인함(${b.vendored.length}개)`); };
  const run = async () => {
    if (!portal && args.includes('--bundle')) {
      const r = await buildSiteBundled();
      console.log('dist/ 배포 파일(묶음): ' + r.copied.join(', '));
      report(r.bundle);
    } else if (!portal) console.log('dist/ 배포 파일: ' + buildSite().join(', '));
    else if (portal === 'itch') {
      const r = await buildPortal(ROOT, { portal: 'itch', bundle: !args.includes('--no-bundle') });
      const mb = (r.bytes / 1024 / 1024).toFixed(2);
      console.log(`dist-itch/: 파일 ${r.files}개, ${mb} MB (한도 ${ITCH_LIMITS.files}개 · 500 MB · 파일 하나 200 MB)`);
      report(r.bundle);
      console.log(`결제·코인 없음(noPay) · zip: ${r.zip}`);
    } else if (portal === 'crazygames') {
      const r = await buildPortal(ROOT, { portal: 'crazygames', ads: args.includes('--ads'), bundle: !args.includes('--no-bundle') });
      const mb = (r.bytes / 1024 / 1024).toFixed(2);
      console.log(`dist-crazygames/: 파일 ${r.files}개, ${mb} MB (한도 ${PORTAL_LIMITS.files}개 · 250 MB, 처음 받는 크기 50 MB · 모바일 홈 20 MB)`);
      report(r.bundle);
      console.log(`광고: ${args.includes('--ads') ? '켬(정식 출시 제출본)' : '끔(기본 출시 제출본)'} · zip: ${r.zip}`);
    } else {
      console.error('알 수 없는 포털: ' + portal);
      process.exitCode = 1;
    }
  };
  run().catch((err) => { console.error(err && err.message ? err.message : err); process.exitCode = 1; });
}
