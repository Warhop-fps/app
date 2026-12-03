/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔(admin/)을 게임과 따로 배포할 폴더 dist-admin/으로 만든다(Cloudflare Pages 프로젝트 warhop-admin, docs/ADMIN_CONSOLE_SOP.md).
 *          스크립트는 esbuild로 한 파일로 묶고, 글꼴(Pretendard)·로고를 복사하고, js/config.js에서 콘솔이 쓰는 값만 골라 config.js를 만들고,
 *          _headers와 HTML의 CSP connect-src에 Supabase·API·중계 서버 주소를 채운다. 게임 빌드(tools/build-site.mjs)는 admin/을 넣지 않는다.
 */
/**
 * 사용법
 *   node tools/build-admin.mjs          (= npm run build:admin) dist-admin/ 만들기
 * 올리기(소유자가 직접, docs/ADMIN_CONSOLE_SOP.md):
 *   npx wrangler pages deploy dist-admin --project-name warhop-admin
 */
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ADMIN_OUT = 'dist-admin';
/** 로고: 소유자의 브랜드 이미지(brand/)를 그대로 쓴다. 다시 그리지 않는다 */
export const ADMIN_BRAND_SOURCE = 'brand/apple-touch-icon-180.png';
const MARK = Object.freeze({ csp: /<!-- admin:csp[^>]*-->/, config: /<!-- admin:config[^>]*-->\s*<script src="[^"]*"><\/script>/, entry: /<!-- admin:entry[^>]*-->\s*<script type="module" src="[^"]*"><\/script>/ });

const hash8 = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8);
const httpsOrigin = (u) => {
  try {
    const x = new URL(String(u || ''));
    if (x.protocol !== 'https:' && !(x.protocol === 'http:' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(x.hostname))) return '';
    return x.origin;
  } catch (_) { return ''; }
};
const wsOrigin = (origin) => origin.replace(/^http/, 'ws');

/** js/config.js를 실행해 window.SKALA_CONFIG를 읽는다(파일은 사람이 고치는 설정이라 JSON이 아니다) */
export function readGameConfig(root = ROOT) {
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync(join(root, 'js/config.js'), 'utf8'), sandbox, { timeout: 1000 });
  return sandbox.window.SKALA_CONFIG || {};
}

/** 관전 탭이 여는 게임 주소. js/config.js에 site.url이 있으면 그 값을 쓴다 */
export const GAME_SITE_URL = 'https://warhop.minkyulabs.com/';

/** 콘솔이 쓰는 값만. 다른 값(결제·게임 서버 등)은 넣지 않는다 */
export function adminConfig(cfg) {
  const c = cfg || {};
  const s = c.supabase || {};
  return {
    supabase: { url: String(s.url || ''), anonKey: String(s.anonKey || '') },
    transport: c.transport === 'relay' ? 'relay' : 'supabase',
    relay: { url: String((c.relay && c.relay.url) || '') },
    notice: { key: String((c.notice && c.notice.key) || '') },
    api: { url: String((c.api && c.api.url) || '') },
    site: { url: String((c.site && c.site.url) || GAME_SITE_URL) }
  };
}

/** connect-src에 들어갈 주소들(중복 없이, 정해진 순서) */
export function connectSources(cfg) {
  const out = [];
  const add = (v) => { if (v && !out.includes(v)) out.push(v); };
  const sb = httpsOrigin(cfg.supabase && cfg.supabase.url);
  add(sb);
  add(httpsOrigin(cfg.api && cfg.api.url));
  if (cfg.transport === 'relay') {
    const relay = httpsOrigin(cfg.relay && cfg.relay.url);
    add(relay);
    if (relay) add(wsOrigin(relay));
  }
  return out;
}

/** _headers의 CSP 한 줄. HTML meta에는 frame-ancestors를 뺀다(meta에서는 무시되고 경고가 난다) */
export function metaCsp(headerCsp) {
  return headerCsp.split(';').map((x) => x.trim()).filter((x) => x && !/^frame-ancestors\b/.test(x)).join('; ');
}

function fontFaces(root) {
  const css = readFileSync(join(root, 'css/fps.css'), 'utf8');
  const faces = css.match(/@font-face\s*\{[^}]*Pretendard Variable[^}]*\}/g) || [];
  if (!faces.length) throw new Error('css/fps.css에서 Pretendard @font-face를 찾지 못했습니다');
  return faces.join('\n');
}

/**
 * @param {{ root?:string, outDir?:string, config?:object, minify?:boolean }} [opts]
 *   config: js/config.js 대신 쓸 설정(QA가 가짜 서버 주소로 빌드할 때)
 * @returns {Promise<{ outDir:string, files:string[], csp:string, connect:string[], script:string, style:string }>}
 */
export async function buildAdmin(opts = {}) {
  const root = opts.root || ROOT;
  const outDir = resolve(opts.outDir || join(root, ADMIN_OUT));
  let esbuild;
  try { esbuild = await import('esbuild'); }
  catch (_) { throw new Error('esbuild가 없습니다. 저장소에서 npm ci(또는 npm install)를 먼저 하세요'); }

  const cfg = adminConfig(opts.config || readGameConfig(root));
  if (!cfg.supabase.url || !cfg.supabase.anonKey) throw new Error('js/config.js에 Supabase 주소와 Publishable key가 없습니다');
  const connect = connectSources(cfg);

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'assets'), { recursive: true });
  mkdirSync(join(outDir, 'img'), { recursive: true });

  // 1) 스크립트 묶기(외부 주소 import 없음)
  const built = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['admin/src/main.js'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    minify: opts.minify !== false,
    legalComments: 'none',
    charset: 'utf8',
    write: false,
    logLevel: 'silent'
  });
  const js = built.outputFiles[0].text;
  if (/\bfrom\s*["']https?:|\bimport\s*\(\s*["']https?:/.test(js)) throw new Error('운영 콘솔 묶음에 외부 모듈 주소가 남았습니다');
  if (/\.innerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(js)) throw new Error('운영 콘솔 묶음에 HTML 문자열 넣기가 있습니다(Trusted Types로 막힘)');
  const script = `assets/admin-${hash8(js)}.js`;
  writeFileSync(join(outDir, script), js);

  // 2) 스타일 = 글꼴 선언 + admin.css. 글꼴 경로는 ../fonts/ 그대로(assets/ 아래에서 보면 같은 깊이)
  const css = `${fontFaces(root)}\n${readFileSync(join(root, 'admin/css/admin.css'), 'utf8')}`;
  const style = `assets/admin-${hash8(css)}.css`;
  writeFileSync(join(outDir, style), css);

  // 3) 글꼴·로고
  cpSync(join(root, 'fonts/pretendard'), join(outDir, 'fonts/pretendard'), { recursive: true });
  cpSync(join(root, ADMIN_BRAND_SOURCE), join(outDir, 'img/brand-mark.png'));

  // 4) 설정(공개 값만)
  writeFileSync(join(outDir, 'config.js'),
    `/* Warhop 운영 콘솔 설정. tools/build-admin.mjs가 js/config.js에서 골라 만든다. 모두 브라우저에 공개되는 값이다. */\nwindow.SKALA_CONFIG = ${JSON.stringify(cfg, null, 2)};\n`);

  // 5) 헤더(CSP connect-src 채우기)
  const headers = readFileSync(join(root, 'admin/_headers'), 'utf8').replace('{{CONNECT_SRC}}', connect.join(' ')).replace(/ +;/g, ';');
  if (headers.includes('{{')) throw new Error('admin/_headers에 채우지 못한 자리가 남았습니다');
  writeFileSync(join(outDir, '_headers'), headers);
  const cspLine = (headers.match(/Content-Security-Policy:\s*(.+)/) || [])[1];
  if (!cspLine) throw new Error('admin/_headers에 Content-Security-Policy가 없습니다');
  const csp = cspLine.trim();

  // 6) HTML
  let html = readFileSync(join(root, 'admin/index.html'), 'utf8');
  for (const [name, re] of Object.entries(MARK)) if (!re.test(html)) throw new Error(`admin/index.html에 admin:${name} 표시가 없습니다`);
  html = html
    .replace(MARK.csp, `<meta http-equiv="Content-Security-Policy" content="${metaCsp(csp)}">`)
    .replace(MARK.config, '<script src="config.js"></script>')
    .replace(MARK.entry, `<script type="module" src="${script}"></script>`)
    .replace('href="css/admin.css"', `href="${style}"`);
  writeFileSync(join(outDir, 'index.html'), html);

  const files = [];
  const walk = (dir, rel = '') => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(dir, e.name), r); else files.push(r);
    }
  };
  walk(outDir);
  return { outDir, files: files.sort(), csp, connect, script, style };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  buildAdmin().then((r) => {
    console.log(`운영 콘솔 빌드 완료: ${r.outDir}`);
    console.log(`  파일 ${r.files.length}개, 스크립트 ${r.script}, 스타일 ${r.style}`);
    console.log(`  connect-src: ${r.connect.join(' ')}`);
    console.log('  올리기: npx wrangler pages deploy dist-admin --project-name warhop-admin (docs/ADMIN_CONSOLE_SOP.md)');
  }).catch((err) => { console.error(`운영 콘솔 빌드 실패: ${err.message}`); process.exitCode = 1; });
}
