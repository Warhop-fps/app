/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 맵 꾸밈 비교. 자주 쓰는 맵을 같은 카메라 자리에서 꾸밈을 끈 모습(?dress=0)과 켠 모습으로 찍고,
 *          그리기 호출·삼각형·텍스처 메모리·프레임 시간을 맵마다 표로 남긴다. 저사양 설정의 수치도 함께 잰다.
 *          사용법: npm run qa:hidden -- --only maplook [--filter alley 또는 alley,relay 또는 alley/square]
 */
import { MAPS, MAP_IDS } from '../../../js/maps/index.js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { qaInit, richProfile, sleep } from '../kit.mjs';

/** 발 높이 y에 서서 (lx, ly, lz)를 보는 시점 */
const view = (name, x, y, z, lx, ly, lz, extra = {}) => ({ name, x, y, z, look: [lx, ly, lz], ...extra });
/** 하늘에서 내려다보는 시점. 안개를 걷는다 */
const air = (name, x, y, z, lx, ly, lz) => view(name, x, y, z, lx, ly, lz, { clear: true });

/** 맵마다 고정한 카메라 자리. 꾸밈 전후를 같은 자리에서 찍어야 하므로 바꾸지 않는다(더할 때는 끝에 더한다) */
export const LOOK = {
  alley: [
    view('yard-west', -25, 0, -2, -20, 3, -2),
    view('lane-mid', -19, 0, -3, -9, 1.6, -3),
    view('square-west', -5, 0, 0, 5, 3, 0),
    view('quay', -13, 0, 15.3, -6, 1.6, 15.3),
    view('backyard', -9, 0, 7, -2, 1.6, 7),
    view('north-entry', -4, 0, -13, -4, 1.6, -4),
    air('air', -22, 22, 24, 0, 0, 0)
  ],
  rooftop: [
    view('yard-sheets', 0, 0, -7.8, 0, 1.6, -2),
    view('lane-west', -6.8, 0, -4.8, -6.5, 1.6, 4),
    view('tank-east', 4, 0, 0.8, 7, 1.4, -2),
    view('city-east', 9.4, 0, -10.6, 26, 3, -14),
    view('bay-west', -8.6, 0, -10.6, -3, 1.6, -7),
    air('air', -12, 16, 14, 0, 0, 0)
  ],
  longshot: [
    view('base-lookout', -47.5, 7, 3.5, 60, 2, 3.5),
    view('lane-mid-center', -3, 0, 2.5, 40, 2, -1),
    view('ridge-plaza', -3, 0, -20, 20, 2, -18),
    view('tunnel-mid', -9, 0, -11, 5, 1.6, -11),
    view('canyon-wall', -10, 0, 8, -10, 8, -30),
    air('air', -40, 40, 34, 0, 0, 0)
  ],
  relay: [
    view('spawn-attack', -35.5, 0, 0, -27.6, 1.6, 0),
    view('lane-ridge', -26, 0, -19.6, 8, 2.5, -20.5),
    view('mid-court', -8, 0, 4, 8, 2.5, -6),
    view('site-a-inside', 10, 0.3, -11, 18, 1.4, -18),
    view('site-b-inside', 10, 0, 9.5, 18, 1.8, 18),
    view('rotation', 24, 0, -17, 24, 1.6, 17),
    air('air', -10, 44, 36, 6, 0, -2),
    view('container-roof', -33.2, 2.6, -11.6, -36, 3.6, -13.6)
  ],
  restarea: [
    view('store-front', 0, 0, 6, 0, 2, -5),
    view('gas-station', -8, 0, 6, -20, 1.6, 8),
    view('parking', 6, 0, 2, 20, 1.4, 12),
    view('roof', 0, 4, -9, 0, 3.6, 10),
    view('gate-yard', 21, 0, -2, 28, 1.4, 1),
    air('air', -24, 26, 28, 0, 0, 0)
  ],
  dojo: [
    view('court-n-pagoda', 0, 0.03, -11, 0, 3, 0),
    view('court-east', 11.2, 0.03, 1.8, -2, 2, 0),
    view('hall-mid', 0, 0.6, -18.8, 0, 1.6, -14),
    view('yard-east', 19, 0, -10, 15, 2, -7),
    air('air', -22, 24, 26, 0, 0, 0)
  ],
  nexus: [
    view('plaza-west', -30, 0, 0, -12, 3, 0),
    view('pit-floor', -8, -2, 0, 8, 0, 0),
    view('block-lane', -24, 0, -24, -4, 1.6, -24),
    view('hub', 0, 6.6, -4.5, 20, 7, 4),
    air('air', -36, 34, 38, 0, 0, 0)
  ],
  cqb: [
    view('lane-a', -9, 0, -3, 4, 1.4, -4),
    view('center', 0, 0, 3, 0, 1.4, -6),
    air('air', -13, 16, 14, 0, 0, 0)
  ],
  lot: [
    view('field-from-north-exit', -12.5, 0, -9.5, 0, 1.4, -2),
    view('mound-top', 0, 1, 0, 12, 1.2, -6),
    view('truck-rear', -1.2, 0, 8, -8, 1.6, 8),
    view('culvert', -10.4, 0, -10.6, -7, 0.7, -12),
    view('culvert-inside', -8.3, -0.5, -11.98, -5, 1.0, -12.3),
    air('air', -14, 18, 16, 0, 0, 0)
  ],
  railyard: [
    view('spawn-attack', -40, 0, 0, -28, 1.6, 0),
    view('mid', -6, 0, 2, 10, 2, -4),
    air('air', -16, 46, 40, 6, 0, -2)
  ],
  observatory: [
    view('spawn-attack', -40, 0, 0, -28, 1.6, 0),
    view('mid', -6, 0, 2, 10, 2, -4),
    air('air', -16, 46, 40, 6, 0, -2)
  ],
  harbortown: [
    view('port-cranes', 95.8, 0.03, -4, 112, 6, -70),
    view('market', -73, 0.03, 0.5, -12, 1.6, 0),
    view('apartments', -42, 0, -90, -100, 6, -96)
  ]
};

/** 자리를 고르지 않은 맵은 하늘에서 비스듬히 내려다본 한 장만 찍는다(수치는 똑같이 잰다) */
function viewsFor(id) {
  if (LOOK[id]) return LOOK[id];
  const size = MAPS[id].size || { x: 60, z: 60 };
  const far = Math.max(size.x, size.z);
  return [air('air', -size.x * 0.45, far * 0.42 + 8, size.z * 0.6, 0, 0, 0)];
}

/** 꾸밈을 끈 모습과 켠 모습. 끈 쪽은 ?dress=0(꾸밈·분위기·재질 보정을 모두 뺀 옛 모습) */
const VARIANTS = [{ tag: 'off', query: '&dress=0' }, { tag: 'on', query: '' }];
/** QA_LOOK_PASSES=on,low처럼 적으면 그 모습만 찍는다(기본은 off,on,low 전부) */
const PASSES = (process.env.QA_LOOK_PASSES || 'off,on,low').split(',').map((s) => s.trim());

/* ---------------- 페이지 안 ---------------- */

/** 페이지에서: 플레이어를 붙잡고 카메라를 마음대로 옮기는 장치를 건다. 화면 위 글자와 총은 숨긴다 */
function installViewer() {
  const c = window.__skalafps;
  if (c.sandbox) c.sandbox.dispose();
  c.renderer.viewScene.visible = false;
  const ui = document.getElementById('pc-ui');
  if (ui) ui.style.display = 'none';
  const fog = c.renderer.scene.fog, near = fog.near, far = fog.far;
  const v = window.__view = {
    on: false, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, frames: 0, times: [], last: 0,
    clear(off) { fog.near = off ? 1e5 : near; fog.far = off ? 2e5 : far; }
  };
  c.onTick(() => {
    if (!v.on) return;
    const s = c.player.state;
    s.pos[0] = v.x; s.pos[1] = v.y; s.pos[2] = v.z;
    s.vel[0] = s.vel[1] = s.vel[2] = 0;
    s.onGround = true; s.alive = true;
  }, 500);
  c.onFrame(() => {
    if (!v.on) return;
    const cam = c.renderer.camera;
    cam.position.set(v.x, v.y + 1.6, v.z);
    cam.rotation.set(v.pitch, v.yaw, 0);
  }, 500);
  c.onFrame(() => {
    if (!v.on) return;
    v.frames++;
    const now = performance.now();
    if (v.last) v.times.push(now - v.last);
    v.last = now;
  }, 2000);
  return true;
}

/** 페이지에서: 시점을 옮긴다 */
function setView(p) {
  const v = window.__view, c = window.__skalafps;
  const dx = p.look[0] - p.x, dy = p.look[1] - (p.y + 1.6), dz = p.look[2] - p.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const yaw = Math.atan2(-dx, -dz), pitch = Math.asin(dy / len);
  Object.assign(v, { x: p.x, y: p.y, z: p.z, yaw, pitch, on: true });
  c.player.spawn({ x: p.x, y: p.y, z: p.z, rotY: yaw });
  v.clear(!!p.clear);
  v.times.length = 0; v.last = 0;
  return v.frames;
}

/** 페이지에서: 지금 장면의 그리기 수치. 삼각형은 인스턴스를 곱한 값이고 텍스처는 장면이 쓰는 것만 센다(밉맵 포함 RGBA 바이트) */
function sceneStats() {
  const c = window.__skalafps;
  const texs = new Set();
  let tris = 0, meshes = 0;
  const addTex = (t) => { if (t && t.isTexture) texs.add(t); };
  c.renderer.scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isSprite) || !o.visible) return;
    meshes++;
    const g = o.geometry;
    if (g && !o.isSprite && !o.isPoints) {
      const n = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
      tris += (n / 3) * (o.isInstancedMesh ? o.count : 1);
    }
    for (const m of [].concat(o.material || [])) {
      for (const k of Object.keys(m)) addTex(m[k]);
      if (m.uniforms) for (const k of Object.keys(m.uniforms)) addTex(m.uniforms[k] && m.uniforms[k].value);
      if (m.userData && m.userData.extraTextures) for (const t of m.userData.extraTextures) addTex(t);
    }
  });
  let bytes = 0;
  for (const t of texs) {
    const im = t.image;
    if (!im || !im.width) continue;
    bytes += im.width * im.height * 4 * (t.generateMipmaps === false ? 1 : 4 / 3);
  }
  const info = c.renderer.info();
  const v = window.__view;
  const times = v.times.slice(-20).sort((a, b) => a - b);
  return {
    meshes, sceneTris: Math.round(tris), textures: texs.size, texMB: Math.round((bytes / 1048576) * 10) / 10,
    calls: info.render.calls, tris: info.render.triangles, gpuTextures: info.memory.textures, geometries: info.memory.geometries,
    frameMs: times.length ? Math.round(times[Math.floor(times.length / 2)] * 10) / 10 : 0,
    built: c.map && c.map.stats ? c.map.stats : null
  };
}

const pad = (s, n) => String(s) + ' '.repeat(Math.max(0, n - String(s).length));

/* ---------------- 시나리오 ---------------- */

export default {
  name: 'maplook',
  title: '맵 꾸밈 전후 비교 사진과 그리기 수치(호출·삼각형·텍스처 메모리), 저사양 수치',
  timeoutMs: 40 * 60 * 1000,
  async run(t) {
    const mapFilter = t.filter ? t.filter.split('/')[0].split(',') : null;
    const viewFilter = t.filter && t.filter.includes('/') ? t.filter.split('/')[1].split(',') : null;
    const table = [];
    for (const id of [...Object.keys(LOOK), ...MAP_IDS.filter((m) => !LOOK[m])]) {
      if (mapFilter && !mapFilter.includes(id)) continue;
      if (!MAPS[id] || MAPS[id].fallback) { t.note(`${id}: 맵 파일이 없어 건너뛴다`); continue; }
      const views = viewsFor(id).filter((v) => !viewFilter || viewFilter.some((w) => v.name.includes(w)));
      const row = { id };
      for (const variant of VARIANTS) {
        if (!PASSES.includes(variant.tag)) continue;
        t.setSection(`${id} 꾸밈 ${variant.tag}: ${views.length}곳`);
        const page = await t.newPage();
        await page.open(`${t.base}?sandbox=${id}&plugins=0&autoplay=1&debug=1${variant.query}`, { width: 960, height: 540, clean: true, initScript: qaInit({ profile: richProfile(), settings: { quality: 'high' } }) });
        await page.waitFor(`window.__skalafps && __skalafps.screen === 'sandbox' && !!__skalafps.map && !!__skalafps.sandbox`, 90000, { label: `${id} 불러오기` });
        await page.fn(installViewer);
        await sleep(300);
        let worst = null;
        for (let i = 0; i < views.length; i++) {
          const v = views[i];
          const start = await page.fn(setView, v);
          await page.waitFor(`window.__view.frames >= ${start + 8}`, 60000, { intervalMs: 30, label: `${id}/${v.name} 그리기` });
          await t.shot(`${id}-${String(i).padStart(2, '0')}-${v.name}-${variant.tag}`);
          const s = await page.fn(sceneStats);
          if ((!v.clear || views.length === 1) && (!worst || s.calls > worst.calls)) worst = s;
          row[variant.tag] = row[variant.tag] || s;
        }
        if (worst) row[variant.tag] = worst;
        t.check(!!row[variant.tag] && row[variant.tag].calls > 0, `${id} 꾸밈 ${variant.tag}: 그려진다`, row[variant.tag]);
        t.errorsOk(`${id} 꾸밈 ${variant.tag}`);
        await t.closePage();
      }
      // 저사양 설정: 꾸밈을 켠 채 첫 자리만 잰다
      if (!viewFilter && PASSES.includes('low')) {
        t.setSection(`${id} 저사양`);
        const page = await t.newPage();
        await page.open(`${t.base}?sandbox=${id}&plugins=0&autoplay=1&debug=1`, { width: 960, height: 540, clean: true, initScript: qaInit({ profile: richProfile(), settings: { quality: 'low' } }) });
        await page.waitFor(`window.__skalafps && __skalafps.screen === 'sandbox' && !!__skalafps.map && !!__skalafps.sandbox`, 90000, { label: `${id} 저사양 불러오기` });
        await page.fn(installViewer);
        await sleep(300);
        let worst = null;
        for (let i = 0; i < Math.min(views.length, 3); i++) {
          const start = await page.fn(setView, views[i]);
          await page.waitFor(`window.__view.frames >= ${start + 8}`, 60000, { intervalMs: 30, label: `${id} 저사양 그리기` });
          if (i === 0) await t.shot(`${id}-low-${views[i].name}`);
          const s = await page.fn(sceneStats);
          if (!worst || s.calls > worst.calls) worst = s;
        }
        row.low = worst;
        t.check(await page.eval(`__skalafps.renderer.quality === 'low'`), `${id}: 저사양 설정으로 열린다`);
        t.errorsOk(`${id} 저사양`);
        await t.closePage();
      }
      table.push(row);
      const line = (tag) => (row[tag] ? `${tag} 호출 ${row[tag].calls} · 삼각형 ${row[tag].tris} (장면 ${row[tag].sceneTris}) · 텍스처 ${row[tag].textures}개 ${row[tag].texMB} MB · ${row[tag].frameMs} ms` : `${tag} -`);
      t.log(`   ${id}: ${line('off')} | ${line('on')} | ${line('low')}`);
      // 꾸밈이 성능 한도를 넘지 않는가: 그리기 호출 +12, 장면 삼각형 +60000, 텍스처 +16 MB 안
      if (row.off && row.on) {
        t.check(row.on.calls - row.off.calls <= 12, `${id}: 꾸밈이 더한 그리기 호출이 12 이하`, { off: row.off.calls, on: row.on.calls });
        t.check(row.on.sceneTris - row.off.sceneTris <= 60000, `${id}: 꾸밈이 더한 삼각형이 60000 이하`, { off: row.off.sceneTris, on: row.on.sceneTris });
        t.check(row.on.texMB - row.off.texMB <= 16, `${id}: 꾸밈이 더한 텍스처 메모리가 16 MB 이하`, { off: row.off.texMB, on: row.on.texMB });
      }
      if (row.low && row.on) t.check(row.low.calls <= row.on.calls, `${id}: 저사양의 그리기 호출이 고사양보다 많지 않다`, { low: row.low.calls, on: row.on.calls });
    }
    if (table.length) {
      const head = `${pad('맵', 13)}${pad('', 5)}${pad('호출', 7)}${pad('삼각형(화면)', 14)}${pad('삼각형(장면)', 14)}${pad('텍스처', 8)}${pad('MB', 8)}ms`;
      const lines = [head];
      for (const r of table) for (const tag of ['off', 'on', 'low']) {
        const s = r[tag];
        if (s) lines.push(`${pad(r.id, 13)}${pad(tag, 5)}${pad(s.calls, 7)}${pad(s.tris, 14)}${pad(s.sceneTris, 14)}${pad(s.textures, 8)}${pad(s.texMB, 8)}${s.frameMs}`);
      }
      for (const l of lines) t.log(l);
      writeFileSync(join(t.outDir, 'maplook-stats.json'), JSON.stringify(table, null, 2));
      writeFileSync(join(t.outDir, 'maplook-stats.txt'), lines.join('\n') + '\n');
    }
  }
};
