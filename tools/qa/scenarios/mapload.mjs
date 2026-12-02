/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 맵 불러오기. 모든 맵을 꾸밈을 켠 채 하나씩 열어, 대체 맵으로 바뀌지 않았는지, 스폰한 사람이 바닥에 서는지,
 *          꾸밈이 만들어졌는지, 콘솔 오류가 없는지 본다. 사용법: npm run qa:hidden -- --only mapload [--filter alley,lot]
 */
import { MAPS, MAP_IDS, MAP_STATUS } from '../../../js/maps/index.js';
import { qaInit, richProfile, sleep } from '../kit.mjs';

/** 페이지에서: 맵과 플레이어 상태 */
function loadState() {
  const c = window.__skalafps;
  const s = c.player.state;
  const names = [];
  c.map.group.traverse((o) => { if (o.name && o.name.startsWith('dress:')) names.push(o.name); });
  return {
    id: c.map.id, fallback: !!(c.map.data && c.map.data.fallback), pos: Array.from(s.pos), onGround: s.onGround, alive: s.alive,
    stats: c.map.stats, dressMeshes: names, tick: c.loop.tick,
    solid: c.physics.overlapsCapsule(c.world, s.pos[0], s.pos[1] + 0.05, s.pos[2], 0.25, 1.6)
  };
}

export default {
  name: 'mapload',
  title: '모든 맵이 꾸밈을 켠 채 열리고, 스폰한 사람이 바닥에 서고, 오류가 없다',
  timeoutMs: 20 * 60 * 1000,
  async run(t) {
    const only = t.filter ? t.filter.split(',') : null;
    for (const id of MAP_IDS) {
      if (only && !only.includes(id)) continue;
      t.setSection(id);
      t.check(MAP_STATUS[id].ok, `${id}: 맵 파일이 불러와진다`, MAP_STATUS[id].error);
      const page = await t.newPage();
      await page.open(`${t.base}?sandbox=${id}&plugins=0&autoplay=1&debug=1`, { width: 960, height: 540, clean: true, initScript: qaInit({ profile: richProfile(), settings: { quality: 'high' } }) });
      await page.waitFor(`window.__skalafps && __skalafps.screen === 'sandbox' && !!__skalafps.map && !!__skalafps.sandbox`, 120000, { label: `${id} 불러오기` });
      const start = await page.eval('__skalafps.loop.tick');
      await page.waitFor(`__skalafps.loop.tick >= ${start + 45}`, 60000, { intervalMs: 50, label: `${id} 틱` });
      await sleep(200);
      const s = await page.fn(loadState);
      t.check(s.id === id && !s.fallback, `${id}: 대체 맵이 아니다`, { id: s.id, fallback: s.fallback });
      t.check(s.alive && s.onGround && !s.solid && s.pos.every(Number.isFinite) && s.pos[1] > -3, `${id}: 스폰한 사람이 바닥에 선다`, { pos: s.pos, onGround: s.onGround, solid: s.solid });
      const wantDress = MAPS[id].dress !== false;
      t.check(!wantDress || (s.stats.dress && s.stats.dress.drawCalls >= 1 && s.dressMeshes.includes('dress:decals')), `${id}: 꾸밈이 만들어진다`, { dress: s.stats.dress, meshes: s.dressMeshes });
      t.check(!s.stats.dress || s.stats.dress.drawCalls <= 6, `${id}: 꾸밈 메시가 6개 이하`, s.stats.dress);
      t.log(`   ${id}: 스폰 (${s.pos.map((v) => v.toFixed(1)).join(', ')}) · 그리기 ${s.stats.drawCalls} · 삼각형 ${s.stats.triangles} · 꾸밈 ${JSON.stringify(s.stats.dress)}`);
      t.errorsOk(`${id} 불러오기`);
      await t.closePage();
    }
  }
};
