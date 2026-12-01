/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 31. 무기 모형. 상점의 무기 카드마다 모형 옆모습 그림이 뜨는지 보고, 연습장에서 모형이 있는 무기를 하나씩 들어
 *          Blender 모형(glb)으로 그려지는지 확인하며 1인칭 사진(기본·조준)을 남긴다. 눈으로 확인할 때 이 사진들을 본다.
 *          --filter shop이면 상점 절만, --filter <무기 id 앞머리>(예: sr_)면 그 무기들의 1인칭 사진만 돈다.
 */
import { WEAPONS, WEAPON_IDS } from '../../../js/weapons/defs.js';
import { WEAPON_ART } from '../../../js/weapons/weapon-art-manifest.js';
import { LOW_QUALITY, lockPointer, openGame, richProfile, sleep, waitIdle, waitLive, waitRun, waitTicks } from '../kit.mjs';

const SLOT_KEY = { 1: 'primary', 2: 'secondary', 3: 'melee', 4: 'grenade' };
/** 상점에 나오는 무기(shop.js와 같은 규칙) */
const SHOP_IDS = WEAPON_IDS.filter((id) => SLOT_KEY[WEAPONS[id].slot] && (!WEAPONS[id].zombieOnly || WEAPONS[id].shop));

/** 페이지에서: 지금 보이는 무기 카드의 그림 상태 */
async function cardArt() {
  const out = [];
  for (const card of document.querySelectorAll('.sk-shop-grid .sk-shop-card')) {
    const img = card.querySelector('.sk-shop-art-img');
    if (img) await img.decode().catch(() => {});
    out.push({ name: card.getAttribute('aria-label'), w: img ? img.naturalWidth : 0, h: img ? img.naturalHeight : 0, src: img ? img.getAttribute('src').split('/').pop() : null });
  }
  return out;
}

async function shopSection(t) {
  t.setSection('상점: 무기 카드 그림');
  const page = await openGame(t, '', { profile: richProfile({ points: 99999 }), settings: LOW_QUALITY, screen: 'menu', width: 960, height: 540 });
  await page.clickText('.sk-menu-btn--sub', '무기고');
  await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '상점' });
  const seen = new Map();
  const groups = await page.eval(`[...document.querySelectorAll('.sk-shop .sk-tab')].filter((b) => !b.hidden).map((b) => b.textContent)`);
  for (const g of groups.filter((x) => /무기/.test(x))) {
    await page.clickText('.sk-shop .sk-tab', g);
    const subs = await page.eval(`[...document.querySelectorAll('.sk-shop .sk-subtab')].filter((b) => !b.hidden && !b.closest('[hidden]')).map((b) => b.textContent)`);
    for (const s of subs.length ? subs : [null]) {
      if (s) await page.clickText('.sk-shop .sk-subtab', s);
      await sleep(250);
      const cards = await page.fn(cardArt);
      for (const c of cards) seen.set(c.name, c);
      t.check(cards.length > 0 && cards.every((c) => c.w === 640 && c.h === 256), `${g}${s ? ' · ' + s : ''}: 카드 ${cards.length}장 모두 모형 그림(640×256)이 뜬다`, cards.filter((c) => c.w !== 640));
      await t.shot(`shop-art-${groups.indexOf(g)}-${subs.indexOf(s)}`);
    }
  }
  const want = SHOP_IDS.map((id) => WEAPONS[id].name);
  t.check(want.every((n) => seen.has(n)), '상점의 모든 무기 카드를 봤다', want.filter((n) => !seen.has(n)));
  const srcOf = new Map(SHOP_IDS.map((id) => [WEAPONS[id].name, WEAPON_ART[id] && WEAPON_ART[id].thumb]));
  t.check([...seen.values()].every((c) => c.src === srcOf.get(c.name)), '카드 그림 = 그 무기의 목록 그림', [...seen.values()].filter((c) => c.src !== srcOf.get(c.name)).map((c) => c.name));
  t.errorsOk('상점 무기 그림');
}

async function viewSection(t, prefix) {
  t.setSection('1인칭: 모형이 있는 무기를 하나씩 든다');
  const ids = Object.keys(WEAPON_ART).filter((id) => WEAPON_ART[id].file && WEAPONS[id] && (!prefix || id.startsWith(prefix)));
  const page = await openGame(t, 'sandbox=jetty&ruleset=classic&mode=ffa&bots=1', { profile: richProfile({ owned: [...WEAPON_IDS] }), settings: LOW_QUALITY, screen: 'sandbox', width: 960, height: 540 });
  await waitRun(page);
  await page.eval('__qa.freezeBots()');
  await waitLive(page);
  await page.waitFor('!__qa.ui.isVisible("loadout")', 8000, { label: '무기 선택 닫힘' });
  await lockPointer(page);
  const vm = '__qa.world.internals.vm';
  await page.eval(`${vm}.requestArt(${JSON.stringify(ids)})`);
  await page.waitFor(`${JSON.stringify(ids)}.every((id) => ${vm}.getArtState(id) !== 'loading')`, 60000, { label: '모형 내려받기' });
  for (const id of ids) {
    const d = WEAPONS[id];
    const ok = await page.eval(`__qa.arsenal.equipWith(${JSON.stringify(id)}, {}) && (__qa.arsenal.select(${d.slot}), true)`);
    if (!ok) { t.check(false, `${id}: 들 수 없다`); continue; }
    await page.waitFor(`${vm}.getWeaponId() === ${JSON.stringify(id)}`, 4000, { label: `${id} 들기` }).catch(() => {});
    await page.eval(`${vm}.setVisible(false), ${vm}.setVisible(true)`);      // 받은 모형으로 바꾼다(싸우는 중에는 바꾸지 않으므로 한 번 숨겼다 보인다)
    await waitIdle(page, 8000).catch(() => {});
    await waitTicks(page, 20);
    t.check((await page.eval(`${vm}.getArtState(${JSON.stringify(id)})`)) === 'glb', `${id}: Blender 모형으로 그린다`, await page.eval(`${vm}.getArtState(${JSON.stringify(id)})`));
    await sleep(250);
    await t.shot(`vm-${id}`);
    if (d.zoom && !d.zoom.levels && d.kind !== 'sniper') {
      await page.mouseDown(2);
      await page.waitFor('__qa.arsenal.getZoom().progress >= 1', 4000, { label: `${id} 조준` }).catch(() => {});
      await waitTicks(page, 6);
      await sleep(200);
      await t.shot(`vm-${id}-ads`);
      await page.mouseUp(2);
      await page.waitFor('__qa.arsenal.getZoom().progress <= 0', 4000, { label: `${id} 조준 해제` }).catch(() => {});
    }
  }
  t.errorsOk('1인칭 무기 모형');
}

export default {
  name: 'weapon-art',
  title: '무기 모형: 상점 카드 그림과 1인칭 사진',
  timeoutMs: 12 * 60 * 1000,
  async run(t) {
    if (!t.filter || t.filter === 'shop') await shopSection(t);
    if (t.filter !== 'shop') await viewSection(t, t.filter || '');
  },
};
