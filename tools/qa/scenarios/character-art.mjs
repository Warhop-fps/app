/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 32. 대원 모형과 이모트. 개발용 대원 데모(dev/operators-demo.html)에서 대원마다 앞·뒤·얼굴 사진과 초상,
 *          이모트마다 동작 사진을 남기고 삼각형 수·오류를 확인한다. 눈으로 확인할 때 이 사진들을 본다.
 *          --filter <대원 id 앞머리>(예: av_medic)면 그 대원 사진만, --filter emote 또는 emote:<이모트 id>면 이모트 사진만,
 *          --filter lineup이면 줄 세운 사진과 초상만, --filter intel이면 전투 분석 장비(맞힌 적의 남은 체력·입힌 피해 표시) 절만 돈다.
 *          --filter shop이면 상점 캐릭터 탭의 등급 표시·특전 설명·코인 전용 카드만 본다.
 *          --filter whole 또는 whole:<대원 id>면 통째 몸 모형 대원(engine/operator-look.js WHOLE_BODY)만: 모형을 받아 몸에 끼웠는지(레드 팀 완장 재질 포함), 삼각형 수,
 *          앞·뒤·옆·얼굴·레드 팀 앞 사진과 걷는 도중 사진. 대원 하나만 고르면 걷기·달리기·앉아 걷기 한 주기(8컷)와 위로 조준한 자세도 찍는다.
 *          --filter voxel 또는 voxel:<대원 id>면 좀비 모드의 블록 대원(engine/operator-voxel.js) 사진만 찍는다: 줄 세운 앞·뒤, 대원마다 앞·뒤·옆,
 *          걷기·앉기·쓰러짐·이모트 자세, 블록을 끄면 보통 몸으로 돌아오는지.
 *          --filter gait 또는 gait:<모드>(예: gait:run)면 절차 걸음(engine/gait.js)만: 모드마다 한 걸음 주기를 8컷으로 옆·앞·다리 가까이(legs)에서 찍고
 *          (몸이 바닥 격자 위를 실제로 가며 카메라가 따라간다), 디딘 발이 미끄러진 거리와 옆걸음에서 두 발이 엇갈리지 않는지 잰다.
 *          전투 분석 절은 연습장에서 그 특전이 있는 캐릭터와 없는 캐릭터로 봇을 한 번씩 쏴 HUD 표시가 뜨는지·안 뜨는지 본다.
 */
import { AVATARS, AVATAR_IDS } from '../../../js/core/avatar-defs.js';
import { EMOTES } from '../../../js/core/consts.js';
import { WHOLE_BODY } from '../../../js/engine/operator-look.js';
import { LOW_QUALITY, clickFire, lockPointer, openGame, richProfile, sleep, waitIdle, waitLive, waitRun, waitTicks } from '../kit.mjs';

const D = '__demo';
/** 대원 1명 삼각형 상한(PRODUCT_PLAN.md 4.5) */
const MAX_TRIANGLES = 10000;
/** 통째 몸 모형 1명 삼각형 상한(tools/models/operators/meshy_to_operator.py 기본 26000) */
const MAX_WHOLE_TRIANGLES = 32000;

async function openDemo(t) {
  const page = await t.newPage();
  await page.open(`${t.base}dev/operators-demo.html`, { width: 960, height: 540 });
  await page.waitFor(`window.${D} && ${D}.ready === true`, 90000, { intervalMs: 300, label: '대원 데모' });
  // 몸 무늬(살·옷·머리카락) 세 장이 올 때까지 기다린다(오기 전에는 머리카락이 빠진 정점색 몸이다)
  await page.waitFor(`!${D}.texReady || ${D}.texReady()`, 60000, { intervalMs: 300, label: '대원 몸 무늬' });
  await page.eval(`${D}.panel(false), ${D}.portraits(false), document.getElementById('names') && (document.getElementById('names').style.display = 'none')`);
  return page;
}

/** 카메라를 놓고 두 프레임 기다린다(그림자·뼈 갱신) */
async function look(page, angle, dist, y, target, fov = 40) {
  await page.eval(`${D}.fov(${fov}), ${D}.camera(${angle}, ${dist}, ${y}, ${JSON.stringify(target)})`);
  await page.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
  await sleep(120);
}

async function lineupSection(t, page) {
  t.setSection('줄 세운 사진과 초상');
  const n = AVATAR_IDS.length;
  for (const team of await page.eval(`${D}.teams`)) {
    await page.eval(`${D}.only(null, ${JSON.stringify(team)}), ${D}.mode('idle'), ${D}.emote(0), ${D}.pause(false)`);
    const cx = await page.eval(`${D}.rowCenter(${JSON.stringify(team)})`);
    const half = Math.ceil(n / 2);
    // 한 줄이 길어서 반씩 나눠 찍는다(앞·뒤)
    for (const [part, off] of [['a', -(n - half) * 0.95 / 2 - 0.2], ['b', half * 0.95 / 2 + 0.2]]) {
      await look(page, 0, 7.4, 1.25, [cx + off, 0.95, 0], 38);
      await t.shot(`lineup-${team}-front-${part}`);
      await look(page, Math.PI, 7.4, 1.25, [cx + off, 0.95, 0], 38);
      await t.shot(`lineup-${team}-back-${part}`);
    }
  }
  await page.eval(`${D}.only(null), ${D}.portraits(true)`);
  // 덧칠 무늬가 늦게 오면 초상을 다시 그린다. 다 올 때까지(최대 30초) 기다린 뒤 찍는다
  await page.waitFor(`${D}.portraitsPending() === 0`, 30000, { intervalMs: 300, label: '덧칠 무늬 초상' });
  await sleep(300);
  const imgs = await page.eval(`[...document.querySelectorAll('#portraits img')].map((i) => ({ w: i.naturalWidth, h: i.naturalHeight }))`);
  t.check(imgs.length === n * 2 && imgs.every((i) => i.w === 240 && i.h === 320), `초상 ${n * 2}장이 모두 그려진다(240×320)`, imgs.filter((i) => i.w !== 240).length);
  await t.shot('portraits');
  await page.eval(`${D}.portraits(false)`);
}

async function operatorSection(t, page, prefix) {
  t.setSection('대원별 사진');
  const ids = AVATAR_IDS.filter((id) => !prefix || id.startsWith(prefix));
  for (const id of ids) {
    const tris = await page.eval(`${D}.trianglesOf(${JSON.stringify(id)})`);
    t.check(tris > 0 && tris <= MAX_TRIANGLES, `${id}: 삼각형 ${tris}개(상한 ${MAX_TRIANGLES})`, tris);
    for (const [team, tag] of [['owner', 'blue'], ['charterer', 'red']]) {
      await page.eval(`${D}.only(${JSON.stringify(id)}, ${JSON.stringify(team)}), ${D}.mode('idle'), ${D}.emote(0), ${D}.pause(false)`);
      const p = await page.eval(`${D}.posOf(${JSON.stringify(id)}, ${JSON.stringify(team)})`);
      if (team === 'owner') {
        await look(page, 0.55, 3.3, 1.25, [p[0], 0.95, 0]);
        await t.shot(`${id}-${tag}-front`);
        await look(page, Math.PI - 0.6, 3.3, 1.35, [p[0], 0.95, 0]);
        await t.shot(`${id}-${tag}-back`);
        await look(page, 0.45, 1.25, 1.62, [p[0], 1.52, 0], 36);
        await t.shot(`${id}-${tag}-face`);
        await look(page, 0, 0.8, 1.62, [p[0], 1.6, 0], 28);
        await t.shot(`${id}-${tag}-closeup`);
        await look(page, -1.45, 1.4, 1.6, [p[0], 1.5, 0], 36);
        await t.shot(`${id}-${tag}-side`);
      } else {
        await look(page, -0.5, 3.3, 1.25, [p[0], 0.95, 0]);
        await t.shot(`${id}-${tag}-front`);
      }
    }
  }
  await page.eval(`${D}.only(null)`);
}

/** 이모트마다 한 주기를 8컷으로 나눠 한 장에 찍는다. 대원은 번갈아 쓴다 */
async function emoteSection(t, page, only) {
  t.setSection('이모트 동작 사진');
  const list = EMOTES.filter((e) => !only || e.id === only);
  const cast = AVATARS.filter((a) => a.id !== 'av_heavy');
  let i = 0;
  for (const e of list) {
    const a = cast[(i++ * 5 + 7) % cast.length];
    const team = i % 2 ? 'owner' : 'charterer';
    const len = e.loop ? (60 / e.bpm) * 8 : e.duration;
    await page.eval(`${D}.only(${JSON.stringify(a.id)}, ${JSON.stringify(team)}), ${D}.mode('idle'), ${D}.pause(true), ${D}.emote(0), ${D}.step(0.4, 2), ${D}.emote(${e.code})`);
    const p = await page.eval(`${D}.posOf(${JSON.stringify(a.id)}, ${JSON.stringify(team)})`);
    await look(page, 0.5, 3.5, 1.35, [p[0], 1.02, 0], 44);
    // 한 주기를 8컷으로 나눠 한 장에 모은다(데모의 strip)
    await page.eval(`${D}.strip(8, ${len.toFixed(3)})`);
    await sleep(80);
    await t.shot(`emote-${String(e.code).padStart(2, '0')}-${e.id}`);
    await page.eval(`${D}.strip(0), ${D}.emote(0), ${D}.step(0.3, 2)`);
  }
  await page.eval(`${D}.pause(false), ${D}.only(null)`);
}

/** 걸음 모드(데모 MODES): 서기, Shift 걷기 2.4 m/s, 5.2 m/s 앞·뒤·옆·대각선, 앉아 걷기·옆, 제자리에서 돌기 */
const GAIT_MODES = ['idle', 'walk', 'run', 'back', 'left', 'right', 'diag', 'diagBack', 'crouchWalk', 'crouchSide', 'turn'];

/**
 * 절차 걸음: 모드마다 한 걸음 주기를 8컷으로 옆·앞에서 한 장씩 찍는다. 몸이 바닥 격자 위를 실제로 가고 카메라가 따라간다
 * (디딘 발이 격자에 대해 움직이면 미끄러지는 것). 디딘 발이 땅에서 미끄러진 거리와 옆걸음에서 두 발이 엇갈리지 않는지도 잰다
 */
async function gaitSection(t, page, only) {
  t.setSection('걸음 동작 사진');
  const who = `${JSON.stringify('av_trooper')}, 'owner'`;
  await page.eval(`${D}.only(${who}), ${D}.emote(0), ${D}.pitch(0), ${D}.grid(true), ${D}.follow(${who}), ${D}.pause(true)`);
  for (const m of GAIT_MODES.filter((x) => !only || x === only)) {
    const moving = m !== 'idle' && m !== 'turn';
    await page.eval(`${D}.mode('${m}'), ${D}.travel(${moving}), ${D}.home(), ${D}.step(1 / 60, 90)`);
    if (moving) {
      const r = await page.eval(`${D}.footSlide(${who}, 2)`);
      t.check(r.stances >= 3 && r.slide < 0.03, `${m}: 디딘 발이 땅에서 미끄러진 거리 ${(r.slide * 100).toFixed(1)} cm(3 cm 아래), 디딤 ${r.stances}번`, r);
      if (m === 'left' || m === 'right' || m === 'crouchSide') t.check(r.cross > 0.05, `${m}: 옆걸음에서 두 발이 엇갈리지 않는다(가로 틈 최소 ${(r.cross * 100).toFixed(1)} cm)`, r);
    }
    const cyc = await page.eval(`(() => { const g = ${D}.bodyOf(${who}).gait; return g.clock && g.freq > 0 ? 1 / g.freq : 0; })()`);
    const len = m === 'idle' ? 6 : cyc > 0 ? cyc : 1.2;
    // legs = 다리 가까이(허벅지 권총집·무릎 보호대 같은 다리 장비가 다리에 붙어 따라가는지)
    for (const [view, angle, dist, y, ty] of [['side', Math.PI / 2, 3.4, 1.0, 0.78], ['front', 0.4, 3.4, 1.0, 0.78], ['legs', Math.PI / 2 + 0.5, 1.9, 0.6, 0.5]]) {
      await look(page, angle, dist, y, [0, ty, 0], 40);
      await page.eval(`${D}.strip(8, ${len.toFixed(3)}, 0)`);
      await sleep(80);
      await t.shot(`gait-${m}-${view}`);
      await page.eval(`${D}.strip(0)`);
    }
  }
  await page.eval(`${D}.mode('idle'), ${D}.travel(false), ${D}.follow(null), ${D}.grid(false), ${D}.pause(false), ${D}.only(null)`);
}

/**
 * 통째 몸 모형 대원: 대원마다 모형을 받아 끼웠는지(무늬가 있는 재질, 레드 팀은 완장을 빨갛게 바꾸는 재질), 삼각형 수,
 * 앞·뒤·옆·얼굴·레드 팀 앞 사진과 걷는 도중 사진. 대원 하나만(whole:<id>) 볼 때는 걷기·달리기·앉아 걷기 한 주기(8컷)와 위로 조준한 자세도 찍는다
 */
async function wholeSection(t, page, only) {
  t.setSection('통째 몸 모형 대원');
  for (const id of Object.keys(WHOLE_BODY).filter((x) => !only || x === only)) {
    const who = `${JSON.stringify(id)}, 'owner'`, red = `${JSON.stringify(id)}, 'charterer'`;
    const on = `(() => { const b = ${D}.bodyOf(${who}), r = ${D}.bodyOf(${red}); return !!(b && b.mesh.material.map && r && r.mesh.material.map); })()`;
    await page.waitFor(on, 90000, { intervalMs: 300, label: `${id} 통째 몸 모형` }).catch(() => {});
    t.check(await page.eval(on), `${id}: 통째 몸 모형을 받아 몸에 끼웠다`, page.console.filter((c) => /통째 몸/.test(c.text) && c.text.includes(id)).map((c) => c.text));
    t.check(await page.eval(`${D}.bodyOf(${red}).mesh.material.customProgramCacheKey() === 'whole-body-red' && ${D}.bodyOf(${who}).mesh.material.customProgramCacheKey() !== 'whole-body-red'`),
      `${id}: 레드 팀만 완장을 빨갛게 바꾸는 재질이다`);
    const tris = await page.eval(`${D}.bodyOf(${who}).mesh.geometry.userData.triangles`);
    t.check(tris > 1000 && tris <= MAX_WHOLE_TRIANGLES, `${id}: 통째 몸 삼각형 ${tris}개(상한 ${MAX_WHOLE_TRIANGLES})`, tris);
    await page.eval(`${D}.only(${who}), ${D}.mode('idle'), ${D}.emote(0), ${D}.pitch(0), ${D}.pause(false)`);
    await sleep(300);
    const p = await page.eval(`${D}.posOf(${who})`);
    const views = [['front', 0.3, 3.3, 1.25, 0.95, 40], ['front-straight', 0, 3.3, 1.2, 0.95, 40], ['back', Math.PI - 0.4, 3.3, 1.35, 0.95, 40],
      ['side', -Math.PI / 2, 3.3, 1.25, 0.95, 40], ['face', 0.35, 1.0, 1.6, 1.55, 34]];
    if (only) views.push(['closeup', 0, 0.7, 1.62, 1.6, 28]);
    for (const [tag, angle, dist, y, ty, fov] of views) {
      await look(page, angle, dist, y, [p[0], ty, 0], fov);
      await t.shot(`whole-${id}-${tag}`);
    }
    await page.eval(`${D}.only(${red})`);
    const q = await page.eval(`${D}.posOf(${red})`);
    await look(page, 0.3, 3.3, 1.25, [q[0], 0.95, 0], 40);
    await t.shot(`whole-${id}-red-front`);
    await page.eval(`${D}.only(${who}), ${D}.grid(true), ${D}.follow(${who}), ${D}.pause(true)`);
    for (const m of only ? ['walk', 'run', 'crouchWalk'] : ['walk']) {
      await page.eval(`${D}.mode('${m}'), ${D}.travel(true), ${D}.home(), ${D}.step(1 / 60, 90)`);
      await look(page, 0.5, 3.4, 1.1, [0, 0.85, 0], 40);
      await t.shot(`whole-${id}-${m}-mid-front`);
      if (!only) continue;
      const cyc = await page.eval(`(() => { const g = ${D}.bodyOf(${who}).gait; return g.clock && g.freq > 0 ? 1 / g.freq : 1.2; })()`);
      await look(page, Math.PI / 2, 3.4, 1.0, [0, 0.85, 0], 40);
      await t.shot(`whole-${id}-${m}-mid`);
      await look(page, Math.PI / 2, 3.4, 1.0, [0, 0.78, 0], 40);
      await page.eval(`${D}.strip(8, ${cyc.toFixed(3)}, 0)`);
      await sleep(80);
      await t.shot(`whole-${id}-${m}-strip`);
      await page.eval(`${D}.strip(0)`);
    }
    await page.eval(`${D}.mode('idle'), ${D}.travel(false), ${D}.follow(null), ${D}.grid(false), ${D}.pause(false)`);
    if (only) {
      await page.eval(`${D}.pitch(0.6)`);
      await sleep(400);
      await look(page, 1.0, 3.0, 1.3, [p[0], 1.0, 0]);
      await t.shot(`whole-${id}-aim-up`);
      await page.eval(`${D}.pitch(0)`);
    }
  }
  await page.eval(`${D}.only(null)`);
}

/** 좀비 모드 블록 대원: 같은 뼈대에 상자 몸을 입혀 줄 세운 사진, 대원마다 앞·뒤·옆, 동작 자세를 찍는다 */
async function voxelSection(t, page, only) {
  t.setSection('좀비 모드 블록 대원');
  const n = AVATAR_IDS.length;
  await page.eval(`${D}.voxel(true), ${D}.only(null), ${D}.mode('idle'), ${D}.emote(0), ${D}.pause(false)`);
  await sleep(150);
  t.check((await page.eval(`${D}.voxelCount()`)) === n * 2, `모든 몸(${n * 2})이 블록 대원이다`, await page.eval(`${D}.voxelCount()`));
  for (const id of AVATAR_IDS) {
    const tris = await page.eval(`${D}.trianglesOf(${JSON.stringify(id)})`);
    t.check(tris > 0 && tris < 1500, `${id}: 블록 삼각형 ${tris}개(상한 1500)`, tris);
  }
  if (!only) {
    for (const team of await page.eval(`${D}.teams`)) {
      await page.eval(`${D}.only(null, ${JSON.stringify(team)})`);
      const cx = await page.eval(`${D}.rowCenter(${JSON.stringify(team)})`);
      const half = Math.ceil(n / 2);
      for (const [part, off] of [['a', -(n - half) * 0.95 / 2 - 0.2], ['b', half * 0.95 / 2 + 0.2]]) {
        await look(page, 0, 7.4, 1.25, [cx + off, 0.95, 0], 38);
        await t.shot(`voxel-lineup-${team}-front-${part}`);
        await look(page, Math.PI, 7.4, 1.25, [cx + off, 0.95, 0], 38);
        await t.shot(`voxel-lineup-${team}-back-${part}`);
      }
    }
  }
  const ids = AVATAR_IDS.filter((id) => !only || id === only);
  for (const id of ids) {
    await page.eval(`${D}.only(${JSON.stringify(id)}, 'owner'), ${D}.mode('idle')`);
    const p = await page.eval(`${D}.posOf(${JSON.stringify(id)}, 'owner')`);
    await look(page, 0.55, 3.3, 1.25, [p[0], 0.95, 0]);
    await t.shot(`voxel-${id}-blue-front`);
    await look(page, Math.PI - 0.6, 3.3, 1.35, [p[0], 0.95, 0]);
    await t.shot(`voxel-${id}-blue-back`);
    await look(page, -1.45, 2.6, 1.4, [p[0], 1.1, 0]);
    await t.shot(`voxel-${id}-blue-side`);
    await look(page, 0.45, 1.4, 1.62, [p[0], 1.52, 0], 36);
    await t.shot(`voxel-${id}-blue-face`);
    if (only) {
      await page.eval(`${D}.only(${JSON.stringify(id)}, 'charterer')`);
      const q = await page.eval(`${D}.posOf(${JSON.stringify(id)}, 'charterer')`);
      await look(page, -0.5, 3.3, 1.25, [q[0], 0.95, 0]);
      await t.shot(`voxel-${id}-red-front`);
    }
  }
  // 동작 자세: 대원 둘(블루·레드)로 걷기·앉아 걷기·쓰러짐·이모트를 찍는다
  const pick = only || 'av_trooper';
  await page.eval(`${D}.only(${JSON.stringify(pick)}, 'owner')`);
  const p = await page.eval(`${D}.posOf(${JSON.stringify(pick)}, 'owner')`);
  for (const m of ['run', 'crouchWalk']) {
    await page.eval(`${D}.mode('${m}')`);
    await sleep(500);
    await look(page, 0.9, 3.3, 1.2, [p[0], 0.85, 0]);
    await t.shot(`voxel-pose-${m}`);
  }
  // 걷기·뛰기 동작 필름: 한 걸음 주기를 8컷으로 나눠 다리가 제대로 엇갈리는지 본다
  for (const [m, len] of [['walk', 1.0], ['run', 0.7]]) {
    await page.eval(`${D}.pause(false), ${D}.mode('${m}')`);
    await sleep(500);
    await page.eval(`${D}.pause(true)`);
    await look(page, 1.45, 3.4, 1.2, [p[0], 0.9, 0], 44);
    await page.eval(`${D}.strip(8, ${len})`);
    await sleep(80);
    await t.shot(`voxel-strip-${m}`);
    await page.eval(`${D}.strip(0), ${D}.pause(false)`);
  }
  await page.eval(`${D}.mode('idle'), ${D}.pitch(0.6)`);
  await sleep(300);
  await look(page, 1.2, 3.0, 1.3, [p[0], 1.0, 0]);
  await t.shot('voxel-pose-aim-up');
  await page.eval(`${D}.pitch(0), ${D}.glasses(true)`);
  await sleep(200);
  await look(page, 0.45, 1.4, 1.62, [p[0], 1.52, 0], 36);
  await t.shot('voxel-pose-ai-glasses');
  await page.eval(`${D}.glasses(false), ${D}.bodies.forEach(({ b }) => b.kill([0, 1]))`);
  await sleep(1400);
  await look(page, 0.7, 3.4, 1.6, [p[0], 0.3, 0]);
  await t.shot('voxel-pose-dead');
  await page.eval(`${D}.bodies.forEach(({ b }) => b.revive())`);
  const e = EMOTES.find((x) => x.id === 'shuffle') || EMOTES[0];
  const len = e.loop ? (60 / e.bpm) * 8 : e.duration;
  await page.eval(`${D}.pause(true), ${D}.emote(0), ${D}.step(0.4, 2), ${D}.emote(${e.code})`);
  await look(page, 0.5, 3.5, 1.35, [p[0], 1.02, 0], 44);
  await page.eval(`${D}.strip(8, ${len.toFixed(3)})`);
  await sleep(80);
  await t.shot(`voxel-emote-${e.id}`);
  await page.eval(`${D}.strip(0), ${D}.emote(0), ${D}.step(0.3, 2), ${D}.pause(false)`);
  // 끄면 보통 몸으로 돌아온다
  await page.eval(`${D}.voxel(false), ${D}.only(null)`);
  t.check((await page.eval(`${D}.voxelCount()`)) === 0, '블록을 끄면 모든 몸이 보통 대원으로 돌아온다', await page.eval(`${D}.voxelCount()`));
  const tris = await page.eval(`${D}.trianglesOf('av_trooper')`);
  t.check(tris > 1500, '보통 몸 삼각형이 다시 원래 값이다', tris);
}

/** 상점 캐릭터 탭: 정예·특수·코인 전용 카드에 등급 표시와 전투 분석 설명이 있고, 코인 전용은 포인트로 살 수 없다 */
async function shopSection(t) {
  t.setSection('상점: 캐릭터 등급·특전·코인 전용 카드');
  const page = await openGame(t, '', { profile: richProfile({ points: 99999 }), settings: LOW_QUALITY, screen: 'menu', width: 960, height: 540 });
  await page.clickText('.sk-menu-btn--sub', '무기고');
  await page.waitFor('__qa.ui.isVisible("shop")', 3000, { label: '상점' });
  // 이모트 미리 보기 무대: '보기'를 누르면 내 캐릭터가 그 동작을 하는 그림이 뜨고 계속 바뀐다
  await page.clickText('.sk-shop .sk-tab', '이모트');
  const stageSum = `(() => { const c = document.querySelector('.sk-emo-stage-view'); if (!c) return null; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let on = 0, sum = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 8) on++; sum = (sum + d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7 + i) % 1000003; } return { on, sum, hidden: document.querySelector('.sk-emo-stage').hidden }; })()`;
  for (const name of ['하트 날리기', '깃발 흔들기']) {
    await page.eval(`document.querySelector('.sk-emo-card[aria-label="${name}"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await page.click(`.sk-emo-card[aria-label="${name}"] .sk-emo-preview`);
    await page.waitFor(`(${stageSum} || {}).on > 2000`, 15000, { label: `${name} 미리 보기 그림` }).catch(() => {});
    const a = await page.eval(stageSum);
    await sleep(700);
    const b = await page.eval(stageSum);
    t.check(a && !a.hidden && a.on > 2000, `${name}: 미리 보기 무대에 캐릭터가 그려진다`, a);
    t.check(a && b && a.sum !== b.sum, `${name}: 그림이 움직인다`, { a, b });
    t.check((await page.eval(`document.querySelector('.sk-emo-stage-name').textContent`)) === name, `${name}: 무대에 이름이 뜬다`);
    await sleep(900);
    await t.shot(`shop-stage-${name === '하트 날리기' ? 'heartPop' : 'flag'}`);
  }
  await page.click('.sk-emo-stage-close');
  t.check(await page.eval(`document.querySelector('.sk-emo-stage').hidden`), '닫기를 누르면 무대가 사라진다');
  await page.clickText('.sk-shop .sk-tab', '캐릭터');
  await page.waitFor(`document.querySelectorAll('.sk-av-card .sk-av-img:not([hidden])').length === ${AVATARS.length}`, 10000, { label: '초상' }).catch(() => {});
  const cards = await page.eval(`[...document.querySelectorAll('.sk-av-card')].map((c) => ({
    name: c.getAttribute('aria-label'), tier: c.dataset.tier || '', badge: (c.querySelector('.sk-av-tier') || {}).textContent || '',
    perk: (c.querySelector('.sk-av-perk') || {}).textContent || '', state: (c.querySelector('.sk-shop-state') || {}).textContent || '',
    coinOnly: c.classList.contains('is-coinonly') }))`);
  t.check(cards.length === AVATARS.length, `캐릭터 카드 ${AVATARS.length}장`, cards.length);
  for (const a of AVATARS) {
    const c = cards.find((x) => x.name === a.name);
    if (!c) { t.check(false, `${a.name} 카드가 있다`); continue; }
    t.check(a.tier === 'standard' ? !c.badge : c.badge.length > 0, `${a.name}: 등급 표시(${a.tier})`, c);
    t.check(a.intel ? /체력|피해/.test(c.perk) : !c.perk, `${a.name}: 전투 분석 설명 ${a.intel ? '있음' : '없음'}`, c.perk);
    t.check(c.coinOnly === !!a.coinOnly, `${a.name}: 코인 전용 ${a.coinOnly ? '카드' : '아님'}`, c);
    if (a.coinOnly) t.check(/코인/.test(c.state) && !/ P$/.test(c.state), `${a.name}: 포인트 값 대신 코인 값`, c.state);
  }
  for (const id of ['av_medic', 'av_specter', 'av_nova', 'av_gust', 'av_titan']) {
    const a = AVATARS.find((x) => x.id === id);
    await page.eval(`document.querySelector('.sk-av-card[aria-label="${a.name}"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await sleep(200);
    await t.shot(`shop-${id}`);
  }
  // 코인 전용은 포인트가 넉넉해도 포인트로 사지지 않는다
  for (const id of AVATARS.filter((a) => a.coinOnly).map((a) => a.id)) {
    const r = await page.eval(`__qa.ctx.account.buy(${JSON.stringify(id)})`);
    t.check(r && r.ok === false && r.reason === 'coinOnly', `코인 전용 캐릭터 ${id}는 포인트로 살 수 없다`, r);
  }
  t.errorsOk('상점 캐릭터 탭');
}

/** 페이지에서: 서로 보이는 8~25 m 떨어진 두 자리에 나와 표적 봇을 세운다 */
function faceOff() {
  const qa = window.__qa, c = qa.ctx, w = c.world, P = c.physics;
  const size = c.map.data.size, spots = [];
  for (let x = -size.x / 2 + 3; x < size.x / 2 - 2; x += 4) {
    for (let z = -size.z / 2 + 3; z < size.z / 2 - 2; z += 4) {
      const y = P.getGroundY(w, x, z, Infinity, 0.4);
      if (!Number.isFinite(y) || y < -5 || y > 25 || !qa.clearOfTriggers(x, z) || P.overlapsCapsule(w, x, y + 0.02, z, 0.4, 1.9)) continue;
      spots.push({ x, y, z });
    }
  }
  for (const a of spots) {
    const eye = [a.x, a.y + 1.6, a.z];
    for (const b of spots) {
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      if (dist < 8 || dist > 25 || Math.abs(a.y - b.y) > 0.5) continue;
      if (!P.lineOfSight(w, eye, [b.x, b.y + 1.62, b.z]) || !P.lineOfSight(w, eye, [b.x, b.y + 1.2, b.z]) || !P.lineOfSight(w, eye, [b.x, b.y + 0.3, b.z])) continue;
      qa.teleport(a.x, a.y, a.z);
      qa.placeBot(0, b.x, b.y, b.z, Math.atan2(-(a.x - b.x), -(a.z - b.z)));
      return { a, b, dist };
    }
  }
  return null;
}

/** 전투 분석 장비: 특전이 있는 캐릭터는 맞힌 적의 남은 체력과 입힌 피해가 보이고, 없는 캐릭터는 보이지 않는다 */
async function intelSection(t) {
  for (const [avatar, has] of [['av_medic', true], ['av_trooper', false]]) {
    t.setSection(`전투 분석 장비: ${avatar}(${has ? '있음' : '없음'})`);
    const page = await openGame(t, 'sandbox=jetty&ruleset=classic&mode=ffa&bots=1&killtarget=50', {
      profile: richProfile({ owned: [...richProfile().owned, avatar], loadout: { avatar } }), settings: LOW_QUALITY, screen: 'sandbox', width: 960, height: 540
    });
    await waitRun(page);
    await page.eval('__qa.freezeBots()');
    await waitLive(page);
    await page.waitFor('!__qa.ui.isVisible("loadout")', 8000, { label: '무기 선택 닫힘' });
    await lockPointer(page);
    t.check((await page.eval('__qa.ctx.account.avatar')) === avatar, `장착한 캐릭터 = ${avatar}`, await page.eval('__qa.ctx.account.avatar'));
    await page.waitFor('(() => { const v = __qa.run.match.state.players.find((p) => p.id === __qa.run.bots[0].id); return __qa.run.bots[0].alive && v && v.alive && !v.protect; })()', 15000, { label: '표적 부활과 보호 끝' });
    const pair = await page.fn(faceOff);
    t.check(!!pair, '나와 표적을 마주 세운다', pair);
    if (!pair) continue;
    await waitTicks(page, 8);
    await waitIdle(page, 10000);
    const on = `document.querySelector('.sk-intel') && document.querySelector('.sk-intel').classList.contains('is-on')`;
    // 조준만 한 상태: 특전이 있으면 흐린 체력 막대(조준 표시)가 뜬다
    await page.fn(() => { const qa = window.__qa; const p = qa.partPoint(qa.run.bots[0].id, 'body'); return p ? qa.aimAt(p) : null; });
    await sleep(400);
    const aim = await page.eval(`(() => { const e = document.querySelector('.sk-intel'); return e ? { on: e.classList.contains('is-on'), state: e.dataset.state, text: e.textContent } : null; })()`);
    if (has) t.check(aim && aim.on && aim.state === 'aim' && /100/.test(aim.text), '조준한 적의 남은 체력이 보인다', aim);
    else t.check(!aim || !aim.on, '특전이 없으면 조준해도 아무것도 뜨지 않는다', aim);
    if (has) await t.shot(`intel-${avatar}-aim`);
    // 한 발 맞힌다
    await page.eval('__qa.clearLogs(); window.__qaRng = () => 0');
    await clickFire(page, 2);
    await page.waitFor(`__qa.match.some((e) => e.type === 'damage')`, 5000, { label: '피해 이벤트' });
    await page.eval('window.__qaRng = null');
    await sleep(150);
    // 연사 무기는 한 번 누르는 사이에 여러 발이 맞는다. 그동안의 피해 이벤트를 모두 모아 HUD와 맞춘다
    const hits = await page.eval(`__qa.match.filter((e) => e.type === 'damage').map((e) => ({ amount: e.amount, hp: e.hp }))`);
    const dmg = hits[hits.length - 1], sum = hits.reduce((n, e) => n + e.amount, 0);
    const hud = await page.eval(`(() => { const e = document.querySelector('.sk-intel'); return e ? { on: e.classList.contains('is-on'), state: e.dataset.state, hp: (e.querySelector('.sk-intel-hp') || {}).textContent, hit: (e.querySelector('.sk-intel-hit') || {}).textContent, total: (e.querySelector('.sk-intel-total') || {}).textContent } : null; })()`);
    t.check(dmg && dmg.amount > 0 && dmg.hp === 100 - sum, '표적이 피해를 입었다', hits);
    if (has) {
      t.check(hud && hud.on && hud.state === (dmg.hp <= 0 ? 'kill' : 'hit'), '맞힌 뒤 전투 분석 표시가 뜬다', hud);
      if (dmg.hp > 0) t.check(hud && String(hud.hp).includes(String(dmg.hp)), `남은 체력 ${dmg.hp}이 보인다`, hud);
      t.check(hud && String(hud.hit).includes(String(dmg.amount)), `입힌 피해 ${dmg.amount}이 보인다`, hud);
      if (hits.length > 1 && dmg.hp > 0) t.check(hud && String(hud.total).includes(String(sum)), `이어 맞힌 합계 ${sum}가 보인다`, hud);
      await t.shot(`intel-${avatar}-hit`);
      await page.fn(() => { const p = window.__qa.ctx.player; p.state.pitch = 1.2; });   // 하늘을 봐서 조준 표시가 남지 않게 한다
      await page.waitFor(`!(${on})`, 6000, { label: '표시가 사라짐' }).then(() => t.check(true, '조준을 풀고 몇 초 지나면 표시가 사라진다'), () => t.check(false, '조준을 풀고 몇 초 지나면 표시가 사라진다'));
    } else {
      t.check(!hud || !hud.on, '특전이 없으면 맞혀도 전투 분석 표시가 뜨지 않는다', hud);
      t.check(await page.eval(`!!document.querySelector('.sk-hit')`), '히트마커는 그대로 있다');
    }
    t.errorsOk(`전투 분석 ${avatar}`);
  }
}

export default {
  name: 'character-art',
  title: '대원 모형과 이모트: 대원별 사진·초상·동작 사진, 상점 카드, 전투 분석 장비 표시',
  timeoutMs: 45 * 60 * 1000,
  async run(t) {
    const f = t.filter || '';
    if (f === 'intel') return intelSection(t);
    if (f === 'shop') return shopSection(t);
    const page = await openDemo(t);
    const err = async () => String(await page.eval(`document.querySelector('#err').textContent`));
    t.check((await page.eval(`${D}.ids.join()`)) === AVATAR_IDS.join(), '데모의 대원 목록 = 캐릭터 목록', await page.eval(`${D}.ids.join()`));
    if (f.startsWith('whole')) await wholeSection(t, page, f.includes(':') ? f.split(':')[1] : '');
    if (f.startsWith('voxel')) await voxelSection(t, page, f.includes(':') ? f.split(':')[1] : '');
    if (!f || f === 'lineup') await lineupSection(t, page);
    if (!f || f.startsWith('av_')) await operatorSection(t, page, f.startsWith('av_') ? f : '');
    if (!f || f.startsWith('emote')) await emoteSection(t, page, f.includes(':') ? f.split(':')[1] : '');
    if (!f || f.startsWith('gait')) await gaitSection(t, page, f.includes(':') ? f.split(':')[1] : '');
    t.check((await err()) === '', '데모 오류 칸이 비어 있다', await err());
    t.errorsOk('대원 데모');
    if (!f) { await shopSection(t); await intelSection(t); }
  },
};
