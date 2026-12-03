/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 31. 무기 모형. 상점의 무기 카드마다 모형 옆모습 그림이 뜨는지 보고, 연습장에서 모형이 있는 무기를 하나씩 들어
 *          Blender 모형(glb)으로 그려지는지 확인하며 1인칭 사진(기본·조준)을 남긴다. 눈으로 확인할 때 이 사진들을 본다.
 *          긴 칼(카타나·질풍검)은 모형의 칼날에 날 빛 무늬가 입혀졌는지, 꺼내는 동작에서 칼집이 보이다가 빠지는지 보고 꺼내는 중 사진을 남긴다.
 *          같은 칼과 새로 빌더가 생긴 발사기·번개의 모형 받기를 막아 코드 도형으로 그릴 때의 사진도 남긴다(긴 칼은 같은 시점에서 모형과 나란히 비교, 받기 실패 때의 대체 경로 확인).
 *          팔(장갑 낀 손 + 소매)도 Blender 모형인지 본다: 무기 종류마다 손이 제자리에 잡히는 사진, 잡는 굵기에 맞춘 손 모양 변형, 왼손 뒤집기, 팀 색 띠,
 *          한 번만 내려받는지, 받지 못하면 코드 도형 팔로 그리는지.
 *          --filter shop이면 상점 절만, --filter fallback이면 코드 도형 비교 절만, --filter arms면 팔 절만, --filter <무기 id 앞머리>(예: sr_)면 그 무기들의 1인칭 사진만 돈다.
 */
import { WEAPONS, WEAPON_IDS } from '../../../js/weapons/defs.js';
import { WEAPON_ART } from '../../../js/weapons/weapon-art-manifest.js';
import { LOW_QUALITY, lockPointer, openGame, qaInit, readyGame, richProfile, sleep, waitIdle, waitLive, waitRun, waitTicks } from '../kit.mjs';

const SLOT_KEY = { 1: 'primary', 2: 'secondary', 3: 'melee', 4: 'grenade' };
/** 상점에 나오는 무기(shop.js와 같은 규칙) */
const SHOP_IDS = WEAPON_IDS.filter((id) => SLOT_KEY[WEAPONS[id].slot] && (!WEAPONS[id].zombieOnly || WEAPONS[id].shop));
/** 칼집에서 뽑는 긴 칼: 날 빛·칼집 동작은 게임 코드가 모형 위에서 그대로 움직인다 */
const SHEATHED = ['ml_katana', 'ml_yasuo'];
/** 꺼내는 동작의 진행도(0..1): 칼집이 미끄러지는 중, 칼끝을 위로 튕기며 날 빛이 밝아지는 때 */
const DRAW_SHOTS = [0.3, 0.7];
/** 재장전 동작이 그 무기만의 것인 발사기: 재장전 한가운데 사진을 남긴다 */
const RELOAD_SHOTS = ['gl_m32', 'rl_b9', 'gv_gun'];
/** 모형 받기를 막고 코드 도형(대체 경로)으로 그려 보는 무기: 긴 칼과, 전용 빌더가 새로 생긴 무기 */
const FALLBACK = [...SHEATHED, 'gl_m32', 'rl_b9', 'gv_gun', 'zs_bolt'];
/** 팔 사진을 남기는 무기: 무기 정의의 모든 무기(소총·저격·권총·쌍발·중화기·두 손 발사기·칼·긴 칼·전기톱·수류탄·투척 도끼 …). HUD를 숨기고 찍는다 */
const ARM_SHOTS = WEAPON_IDS.filter((id) => WEAPON_ART[id] && WEAPON_ART[id].file);
/** 코드 도형 팔과 나란히 볼 무기(받기를 막은 페이지에서 같은 무기를 찍는다) */
const ARM_CODE_SHOTS = ['ar_std', 'pt_std', 'ml_knife', 'gr_frag'];
const VM = '__qa.world.internals.vm';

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

/** 페이지에서: 지금 보이는 1인칭 모형의 칼날·칼집·빛나는 면 상태 */
function viewState() {
  const out = { blade: null, saya: null, gleam: false, additive: 0, unlit: 0 };
  (function walk(o, shown) {
    const v = shown && o.visible;
    const m = o.isMesh ? o.material : null;
    if (v && m && o.name === 'blade') out.blade = { glow: !!m.emissiveMap, intensity: Math.round(m.emissiveIntensity * 100) / 100, baked: !!(m.map && m.normalMap) };
    if (o.name === 'saya') out.saya = { shown: !!(out.saya && out.saya.shown) || v };      // 숨은 다른 칼 모형에도 칼집이 있다: 하나라도 보이면 보이는 것
    if (m && m.isMeshBasicMaterial && /^fx_add_/.test(m.name || '') && m.blending === 2) out.additive++;
    if (m && m.isMeshBasicMaterial && /^fx_unlit_/.test(m.name || '')) out.unlit++;
    if (v && m && m.map && m.blending === 2 && o.parent && o.parent.name === 'blade') out.gleam = true;
    for (const c of o.children) walk(c, v);
  })(window.__qa.world.internals.vm.group, true);
  return out;
}

/** 페이지에서: 지금 보이는 팔 메시. 모형 팔은 이름이 arm_hand·arm_fore·arm_band다 */
function armState() {
  const out = { hands: 0, fores: 0, bands: 0, flipped: 0, grips: [], band: null, fetched: 0 };
  (function walk(o, shown) {
    const v = shown && o.visible;
    if (v && o.isMesh) {
      if (o.name === 'arm_hand') {
        out.hands++;
        out.grips.push(Math.round(o.morphTargetInfluences[0] * 100) / 100);
        if (o.parent.scale.x < 0) out.flipped++;
      }
      if (o.name === 'arm_fore') out.fores++;
      if (o.name === 'arm_band') { out.bands++; out.band = o.material.color.getHex(); }
    }
    for (const c of o.children) walk(c, v);
  })(window.__qa.world.internals.vm.group, true);
  out.fetched = performance.getEntriesByType('resource').filter((e) => /\/assets\/models\/arms\/arms-[0-9a-f]{8}\.glb$/.test(e.name)).length;
  return out;
}

/** 뷰모델에 넘기는 표시 상태를 고정한다(꺼내기·재장전의 한 시점에 멈춰 사진을 찍으려고). null이면 푼다. settle = 화면에 반영될 때까지 기다릴지 */
async function holdView(page, state, settle = true) {
  await page.eval(`(() => {
    const vm = ${VM};
    if (vm.__qaUpdate) { vm.update = vm.__qaUpdate; delete vm.__qaUpdate; }
    const hold = ${JSON.stringify(state)};
    if (!hold) { vm.play({ type: 'reloadEnd' }); return; }
    vm.__qaUpdate = vm.update;
    vm.update = (dt, s) => vm.__qaUpdate(dt, { ...s, ...hold });
  })()`);
  if (!settle) return;
  await waitTicks(page, 4);
  await sleep(120);
}

async function equip(t, page, id) {
  const d = WEAPONS[id];
  const ok = await page.eval(`__qa.arsenal.equipWith(${JSON.stringify(id)}, {}) && (__qa.arsenal.select(${d.slot}), true)`);
  if (!ok) { t.check(false, `${id}: 들 수 없다`); return false; }
  await page.waitFor(`${VM}.getWeaponId() === ${JSON.stringify(id)}`, 4000, { label: `${id} 들기` }).catch(() => {});
  await page.eval(`${VM}.setVisible(false), ${VM}.setVisible(true)`);      // 받은 모형으로 바꾼다(싸우는 중에는 바꾸지 않으므로 한 번 숨겼다 보인다)
  await waitIdle(page, 8000).catch(() => {});
  await waitTicks(page, 20);
  return true;
}

/** 연습장을 연다. block = 받기를 막을 모형 파일 이름의 정규식 글자(페이지가 뜨기 전에 건다. 팔 모형은 시작하자마자 받으므로 여기서 막아야 한다) */
async function openRange(t, block = null) {
  let page;
  if (block) {
    page = await t.newPage();
    const guard = `(() => { const real = window.fetch; const re = new RegExp(${JSON.stringify(block)}); window.fetch = (req, ...rest) => { const url = typeof req === 'string' ? req : (req && req.url) || ''; return re.test(url) ? Promise.reject(new TypeError('qa: blocked')) : real.call(window, req, ...rest); }; })();`;
    await page.open(`${t.base}?sandbox=jetty&ruleset=classic&mode=ffa&bots=1&debug=1`, { width: 960, height: 540, initScript: qaInit({ profile: richProfile({ owned: [...WEAPON_IDS] }), settings: LOW_QUALITY }) + guard, clean: true });
    await readyGame(page, { screen: 'sandbox' });
  } else {
    page = await openGame(t, 'sandbox=jetty&ruleset=classic&mode=ffa&bots=1', { profile: richProfile({ owned: [...WEAPON_IDS] }), settings: LOW_QUALITY, screen: 'sandbox', width: 960, height: 540 });
  }
  await waitRun(page);
  await page.eval('__qa.freezeBots()');
  await waitLive(page);
  await page.waitFor('!__qa.ui.isVisible("loadout")', 8000, { label: '무기 선택 닫힘' });
  await lockPointer(page);
  return page;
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
  // 거치대 칸과 진열대(12-03 개편): 무기 묶음 칸마다 장착 무기 그림·칸 번호·보유 수, 진열대에는 장착한 무기 이름
  await page.clickText('.sk-shop .sk-tab', '주무기');
  await sleep(300);
  const bays = await page.eval(`[...document.querySelectorAll('.sk-shop .sk-bay--weapon')].map((b) => ({ name: b.textContent, art: !!(b.querySelector('.sk-bay-art') || {}).naturalWidth, kicker: b.dataset.kicker, count: b.dataset.count }))`);
  t.check(bays.length === 4 && bays.every((b) => b.art && b.kicker && /\d+\/\d+/.test(b.count || '')), '무기 거치대 칸 4개에 장착 무기 그림·칸 번호·보유 수가 있다', bays);
  const hero = await page.eval(`(() => { const e = document.querySelector('.sk-shop-hero'); return e && { shown: !e.hidden && e.getBoundingClientRect().height > 80, name: (e.querySelector('.sk-shop-hero-name') || {}).textContent, art: !!(e.querySelector('.sk-shop-hero-img') || {}).naturalWidth }; })()`);
  t.check(hero && hero.shown && hero.art && hero.name === WEAPONS.ar_std.name, '진열대에 장착한 주무기가 크게 보인다', hero);
  await t.shot('shop-hero');
  await page.eval(`document.querySelector('.sk-shop .sk-shop-card').scrollIntoView({ block: 'start' })`);
  await sleep(250);
  await t.shot('shop-cards');
  await page.clickText('.sk-shop .sk-tab', '이모트');
  await sleep(200);
  t.check(await page.eval(`document.querySelector('.sk-shop-hero').hidden`), '이모트 탭에서는 진열대를 숨긴다');
  // 휴대폰 크기(세로 390×540, 가로 844×390): 거치대는 한 줄로 밀어 보고 낮은 가로 화면에서는 진열대를 숨긴다. 탭이 화면 밖으로 넘치지 않는다
  for (const [w, hgt] of [[390, 540], [844, 390]]) {
    const ph = await openGame(t, '', { profile: richProfile({ points: 99999 }), settings: LOW_QUALITY, screen: 'menu', width: w, height: hgt });
    await ph.clickText('.sk-menu-btn--sub', '무기고');
    await ph.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '상점(휴대폰)' });
    await sleep(300);
    const lay = await ph.eval(`(() => { const b = document.querySelector('.sk-shop .sk-bays').getBoundingClientRect(); const hero = document.querySelector('.sk-shop-hero'); return { right: Math.round(b.right), vw: innerWidth, rows: new Set([...document.querySelectorAll('.sk-shop .sk-bay')].filter((e) => !e.hidden).map((e) => Math.round(e.getBoundingClientRect().top))).size, hero: !!hero && getComputedStyle(hero).display !== 'none' }; })()`);
    t.check(lay.right <= lay.vw && lay.rows === 1, `${w}x${hgt}: 거치대 칸은 한 줄이고 화면 밖으로 넘치지 않는다`, lay);
    if (hgt <= 480) t.check(!lay.hero, `${w}x${hgt}: 낮은 화면에서는 진열대를 숨긴다`, lay);
    await t.shot(`shop-phone-${w}x${hgt}`);
  }
  const srcOf = new Map(SHOP_IDS.map((id) => [WEAPONS[id].name, WEAPON_ART[id] && WEAPON_ART[id].thumb]));
  t.check([...seen.values()].every((c) => c.src === srcOf.get(c.name)), '카드 그림 = 그 무기의 목록 그림', [...seen.values()].filter((c) => c.src !== srcOf.get(c.name)).map((c) => c.name));
  t.errorsOk('상점 무기 그림');
}

/**
 * 긴 칼: 꺼내는 동안 칼집이 보이다가(u 0.3) 빠진 뒤(u 0.7) 사라진다. tag = 사진 이름에 붙이는 글자.
 * 돌려주는 값 = 다 꺼낸 직후 칼날을 스치는 빛줄기가 모형의 칼날 위에서 켜졌는가(코드 도형일 때는 보지 않는다)
 */
async function drawShots(t, page, id, tag) {
  for (const u of DRAW_SHOTS) {
    await holdView(page, { phase: 'draw', phaseT: u });
    const st = await page.fn(viewState);
    t.check(!!st.saya && st.saya.shown === (u < 0.58), `${id}${tag ? ' ' + tag : ''}: 꺼내는 중 ${u} — 칼집이 ${u < 0.58 ? '보인다' : '빠져 사라졌다'}`, st);
    await t.shot(`vm-${id}${tag ? '-' + tag : ''}-draw${Math.round(u * 100)}`);
  }
  await holdView(page, null, false);
  const gleam = await page.waitFor(`(${viewState.toString()})().gleam`, 1500, { intervalMs: 30, label: `${id} 빛줄기` }).catch(() => false);
  await waitTicks(page, 6);
  return !!gleam;
}

async function viewSection(t, prefix) {
  t.setSection('1인칭: 모형이 있는 무기를 하나씩 든다');
  const ids = Object.keys(WEAPON_ART).filter((id) => WEAPON_ART[id].file && WEAPONS[id] && (!prefix || id.startsWith(prefix)));
  const page = await openRange(t);
  await page.eval(`${VM}.requestArt(${JSON.stringify(ids)})`);
  await page.waitFor(`${JSON.stringify(ids)}.every((id) => ${VM}.getArtState(id) !== 'loading')`, 60000, { label: '모형 내려받기' });
  for (const id of ids) {
    const d = WEAPONS[id];
    if (!(await equip(t, page, id))) continue;
    t.check((await page.eval(`${VM}.getArtState(${JSON.stringify(id)})`)) === 'glb', `${id}: Blender 모형으로 그린다`, await page.eval(`${VM}.getArtState(${JSON.stringify(id)})`));
    await sleep(250);
    await t.shot(`vm-${id}`);
    if (SHEATHED.includes(id)) {
      const st = await page.fn(viewState);
      t.check(!!st.blade && st.blade.glow && st.blade.baked && st.blade.intensity >= 0.6, `${id}: 모형의 칼날에 날 빛 무늬가 입혀졌다`, st);
      t.check(!!st.saya && !st.saya.shown, `${id}: 평소에는 칼집이 숨는다`, st);
      t.check(await drawShots(t, page, id, ''), `${id}: 꺼낸 뒤 칼날을 스치는 빛줄기가 모형의 칼날 위를 지나간다`);
    }
    if (id === 'zs_bolt') {
      const st = await page.fn(viewState);
      t.check(st.additive >= 1 && st.unlit >= 1, 'zs_bolt: 번개의 흰 심과 가산 혼합 빛 껍질이 모형에 있다', st);
    }
    if (RELOAD_SHOTS.includes(id)) {
      await holdView(page, { phase: 'reload', phaseT: 0.5, reloadEmpty: true });
      await t.shot(`vm-${id}-reload`);
      await holdView(page, null);
      await waitTicks(page, 6);
    }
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

/** 모형 받기가 실패하면 코드 도형으로 그린다. 그 무기들의 모형 파일만 막고, 긴 칼은 모형과 같은 시점의 사진을 남겨 나란히 비교한다 */
async function fallbackSection(t, prefix) {
  t.setSection('모형을 받지 못하면 코드 도형으로 그린다(긴 칼은 비교 사진)');
  const ids = FALLBACK.filter((id) => !prefix || id.startsWith(prefix));
  if (!ids.length) return;
  const page = await openRange(t);
  await page.eval(`(() => {
    const real = window.fetch;
    window.fetch = (req, ...rest) => {
      const url = typeof req === 'string' ? req : (req && req.url) || '';
      if (/\\/(${FALLBACK.join('|')})-[0-9a-f]{8}\\.glb$/.test(url)) return Promise.reject(new TypeError('qa: 모형 받기를 막았다'));
      return real.call(window, req, ...rest);
    };
  })()`);
  for (const id of ids) {
    if (!(await equip(t, page, id))) continue;
    await page.waitFor(`${VM}.getArtState(${JSON.stringify(id)}) !== 'loading'`, 10000, { label: `${id} 받기 실패` }).catch(() => {});
    t.check((await page.eval(`${VM}.getArtState(${JSON.stringify(id)})`)) === 'code', `${id}: 모형을 받지 못하면 코드 도형으로 그린다`, await page.eval(`${VM}.getArtState(${JSON.stringify(id)})`));
    await sleep(250);
    await t.shot(`vm-${id}-code`);
    if (SHEATHED.includes(id)) await drawShots(t, page, id, 'code');
  }
  t.errorsOk('코드 도형 대체');
}

/** 팔 사진에서는 HUD를 잠깐 숨긴다(오른쪽 아래 칸들이 손을 가린다). on = 다시 보이기 */
const showHud = (page, on) => page.fn((v) => { for (const el of document.querySelectorAll('.sk-ui')) el.style.visibility = v ? '' : 'hidden'; }, on);

/** 팔: 무기 종류마다 손이 제자리에 잡히는지 사진으로 남기고, 모형 팔의 규칙(한 번만 받기·왼손 뒤집기·잡는 굵기·팀 색·받기 실패 때 코드 도형)을 본다 */
async function armsSection(t) {
  t.setSection('팔: 장갑 낀 손과 소매를 Blender 모형으로 그린다');
  let page = await openRange(t);
  await page.waitFor(`${VM}.getArmsState() !== 'loading'`, 30000, { label: '팔 모형 내려받기' });
  await page.eval(`${VM}.requestArt(${JSON.stringify(ARM_SHOTS)})`);
  await page.waitFor(`${JSON.stringify(ARM_SHOTS)}.every((id) => ${VM}.getArtState(id) !== 'loading')`, 60000, { label: '무기 모형 내려받기' });
  const seen = {};
  await showHud(page, false);
  for (const id of ARM_SHOTS) {
    if (!(await equip(t, page, id))) continue;
    const st = await page.fn(armState);
    seen[id] = st;
    t.check((await page.eval(`${VM}.getArmsState()`)) === 'glb' && st.hands >= 1 && st.fores === st.hands && st.bands === st.hands, `${id}: 팔을 Blender 모형으로 그린다(손 ${st.hands})`, st);
    await sleep(200);
    await t.shot(`arms-${id}`);
  }
  t.check(Object.keys(seen).length === WEAPON_IDS.length, `무기 정의의 모든 무기(${WEAPON_IDS.length}종)를 들어 봤다`, WEAPON_IDS.filter((id) => !seen[id]));
  t.check(seen.ar_std && seen.ar_std.hands === 2 && seen.ar_std.flipped === 1, '두 손 무기: 왼손은 오른손 모형을 뒤집어 쓴다', seen.ar_std);
  for (const id of ['sm_uzi_dual', 'gl_m32', 'rl_b9', 'gv_gun', 'mg_minigun', 'ml_saw']) t.check(seen[id] && seen[id].hands === 2, `${id}: 두 손이 다 보인다`, seen[id]);
  for (const id of ['ml_knife', 'ml_katana', 'th_axe', 'zs_bolt']) t.check(seen[id] && seen[id].hands === 1 && seen[id].flipped === 0, `${id}: 오른손 하나로 쥔다`, seen[id]);
  t.check(seen.gr_frag && seen.gr_frag.hands >= 1, '수류탄을 쥔 손이 보인다', seen.gr_frag);
  const grips = new Set(Object.values(seen).flatMap((x) => x.grips));
  t.check(grips.size >= 4 && [...grips].every((g) => g >= 0 && g <= 1), '잡는 굵기에 맞춰 손 모양 변형 값이 무기마다 다르다', [...grips]);
  t.check(Object.values(seen).every((x) => x.fetched === 1), '팔 모형은 한 번만 내려받는다(무기를 바꿔도 다시 받지 않는다)', Object.values(seen).map((x) => x.fetched));
  // 팀 색: 소맷부리 띠만 팀 색이다
  await equip(t, page, 'ar_std');
  const owner = (await page.fn(armState)).band;
  await page.eval(`${VM}.setTeam('charterer')`);
  await waitTicks(page, 3);
  const red = (await page.fn(armState)).band;
  t.check(owner !== red && ((red >> 16) & 255) > 150 && (red & 255) < 100, '팀을 바꾸면 소맷부리 띠 색이 바뀐다(붉은 팀)', { owner, red });
  await t.shot('arms-team-charterer');
  await page.eval(`${VM}.setTeam('owner')`);
  await showHud(page, true);
  t.errorsOk('팔 모형');

  t.setSection('팔: 모형을 받지 못하면 코드 도형 팔로 그린다');
  page = await openRange(t, '/assets/models/arms/arms-[0-9a-f]{8}\\.glb$');
  await page.waitFor(`${VM}.getArmsState() !== 'loading'`, 30000, { label: '팔 모형 받기 실패' });
  await showHud(page, false);
  for (const id of ARM_CODE_SHOTS) {
    if (!(await equip(t, page, id))) continue;
    const code = await page.fn(armState);
    t.check((await page.eval(`${VM}.getArmsState()`)) === 'code' && code.hands === 0, `${id}: 팔 모형을 받지 못하면 코드 도형 팔로 그린다`, code);
    await sleep(200);
    await t.shot(`arms-code-${id}`);
  }
  await showHud(page, true);
  t.errorsOk('코드 도형 팔');
}

async function hudSection(t) {
  t.setSection('경기 HUD 무기 칸(PC): 무기를 바꿀 때만 가운데 아래에 그림 칸이 잠깐 보인다');
  const page = await openRange(t);
  const slots = () => page.eval(`(() => {
    const box = document.querySelector('.sk-slots'), r = box.getBoundingClientRect(), cs = getComputedStyle(box);
    const shown = [...box.querySelectorAll('.sk-slot')].filter((e) => !e.hidden);
    return { peek: box.classList.contains('is-peek'), opacity: Number(cs.opacity), vis: cs.visibility, cx: Math.round(r.left + r.width / 2), bottom: Math.round(innerHeight - r.bottom), top: Math.round(r.top),
      vw: innerWidth, vh: innerHeight, art: shown.map((e) => !!e.querySelector('.sk-slot-ico.has-art img')), active: shown.findIndex((e) => e.classList.contains('is-active')) + 1 };
  })()`);
  await sleep(400);
  const first = await slots();
  t.check(!first.peek && first.vis === 'hidden', '처음 들고 있을 때는 무기 칸이 보이지 않는다', first);
  await page.eval('__qa.arsenal.select(2)');
  await page.waitFor("document.querySelector('.sk-slots').classList.contains('is-peek')", 2000, { label: '무기 칸 보임' }).catch(() => {});
  await sleep(250);
  const on = await slots();
  t.check(on.peek && on.opacity > 0.9 && on.vis === 'visible', '무기를 바꾸면 무기 칸이 보인다', on);
  t.check(Math.abs(on.cx - on.vw / 2) <= 4 && on.bottom >= 4 && on.bottom <= 30 && on.top > on.vh * 0.75, '무기 칸은 화면 가운데 아래에 있다', on);
  t.check(on.art.length >= 2 && on.art.every(Boolean), '칸마다 무기고와 같은 무기 그림이 들어간다', on.art);
  t.check(on.active === 2, '바꾼 무기(2번) 칸이 강조된다', on.active);
  await t.shot('hud-swap-peek');
  await sleep(3000);
  const off = await slots();
  t.check(!off.peek && off.vis === 'hidden', '약 2.5초 뒤 무기 칸이 사라진다', off);
  await page.eval('__qa.arsenal.select(1)');
  await sleep(300);
  t.check((await slots()).peek, '다시 바꾸면 또 보인다');
  t.errorsOk('HUD 무기 칸');
}

export default {
  name: 'weapon-art',
  title: '무기 모형: 상점 카드 그림과 1인칭 사진',
  timeoutMs: 18 * 60 * 1000,
  async run(t) {
    const f = t.filter || '';
    if (!f || f === 'shop') await shopSection(t);
    if (!f || f === 'arms') await armsSection(t);
    if (!f || f === 'hud') await hudSection(t);
    if (f !== 'shop' && f !== 'fallback' && f !== 'arms' && f !== 'hud') await viewSection(t, f);
    if (f !== 'shop' && f !== 'arms' && f !== 'hud') await fallbackSection(t, f === 'fallback' ? '' : f);
  },
};
