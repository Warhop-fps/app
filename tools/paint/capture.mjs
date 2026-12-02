#!/usr/bin/env node
/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 덧칠 기준 사진을 찍는다. 헤드리스 브라우저(소프트웨어 렌더링)로 dev/operator-paint.html을 열어 대원마다
 *          T자세 앞·뒤·양옆 한 장(<id>.ref.png)과 칸 배치(layout.json)를 출력 폴더에 쓴다. 그림 도구에 올릴 원본이다.
 *          사용: node tools/paint/capture.mjs <출력 폴더> [대원 id ...] [--voxel]   (--voxel이면 블록 대원 모양을 찍는다: <id>.vox.ref.png)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from '../qa/browser.mjs';
import { startServer } from '../qa/server.mjs';
import { AVATAR_IDS } from '../../js/core/avatar-defs.js';

const args = process.argv.slice(2);
const voxel = args.includes('--voxel');
const rest = args.filter((a) => !a.startsWith('--'));
const out = resolve(rest[0] || 'paint-refs');
const ids = rest.length > 1 ? rest.slice(1) : AVATAR_IDS;
mkdirSync(out, { recursive: true });

const server = await startServer();
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  await page.open(`${server.base}dev/operator-paint.html`, { width: 960, height: 540 });
  await page.waitFor('window.__paint && __paint.ready === true', 90000, { intervalMs: 300, label: '덧칠 기준 페이지' });
  let layout = null;
  for (const id of ids) {
    const expr = voxel
      ? `(async () => { const m = await import('../js/engine/operator-voxel.js'); const r = __paint.geometry(m.voxelBindGeometry(__paint.tpl, ${JSON.stringify(id)})); return r; })()`
      : `__paint.avatar(${JSON.stringify(id)})`;
    const r = await page.eval(expr, { timeoutMs: 120000 });
    const b64 = String(r.png).replace(/^data:image\/png;base64,/, '');
    const file = join(out, `${id}${voxel ? '.vox' : ''}.ref.png`);
    writeFileSync(file, Buffer.from(b64, 'base64'));
    layout = r.layout;
    console.log('찍음', file);
  }
  if (layout) writeFileSync(join(out, 'layout.json'), JSON.stringify(layout, null, 2));
  if (page.errors.length) console.log('페이지 오류', JSON.stringify(page.errors.slice(0, 5)));
} finally {
  await browser.close();
  await server.close();
}
