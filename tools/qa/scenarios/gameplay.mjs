/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오. 뒤로 돌기(기본 F, 0.12초에 180°, 위아래 시점 유지, 이모트 중에는 막힘, 움직임 줄이기면 한 번에)와
 *          설정의 키 배치(뒤로 돌기를 Q로 바꾸기 · 겹치면 맞바꾸기 · 기본값으로 · 조작법 표가 바꾼 키를 보이는지 · 바꾼 키로 실제로 도는지),
 *          백샷(등 뒤에서 맞히면 방장 판정의 back 표시 · 외침 · 킬 피드 표시 · 경기 기록, 마주 보고 쏘면 아님, 피해는 같음)을 실제 경기 화면에서 본다.
 */
import { LOW_QUALITY, clickFire, lockPointer, openGame, richProfile, sleep, waitIdle, waitLive, waitRun, waitTicks } from '../kit.mjs';

const MAP_QUERY = 'sandbox=alley&ruleset=classic&mode=ffa&bots=1&killtarget=50&botweapon=ar_std';
const RESPAWN_WAIT_MS = 15000;

/** 라디안 차이를 (-π, π]로 */
const wrap = (a) => { let x = a % (2 * Math.PI); if (x > Math.PI) x -= 2 * Math.PI; if (x <= -Math.PI) x += 2 * Math.PI; return x; };

/** 키를 눌러 돌게 하고, 돌기가 끝난 뒤의 yaw·pitch 변화를 잰다 */
async function turnWith(page, code) {
  await page.eval('__qa.ctx.player.state.pitch = 0.3; window.__qaTurns = []');
  const before = await page.eval('({ yaw: __qa.ctx.player.state.yaw, pitch: __qa.ctx.player.state.pitch })');
  await page.press(code);
  await waitTicks(page, 3);
  await page.waitFor('!__qa.ctx.player.turning', 2000, { intervalMs: 20, label: '뒤로 돌기 끝' });
  await waitTicks(page, 2);
  const after = await page.eval('({ yaw: __qa.ctx.player.state.yaw, pitch: __qa.ctx.player.state.pitch, turns: window.__qaTurns.slice() })');
  return { dyaw: Math.abs(wrap(after.yaw - before.yaw)), dpitch: Math.abs(after.pitch - before.pitch), turns: after.turns };
}

/** 페이지에서: 서로 보이는 평지 두 자리(6 m) */
function openPair() {
  const c = window.__qa.ctx, w = c.world;
  for (let x = -30; x <= 30; x += 2) {
    for (let z = -18; z <= 18; z += 2) {
      const y = c.physics.findFloor(w, x, z);
      if (!(y >= -0.1 && y <= 0.1) || !window.__qa.clearOfTriggers(x, z)) continue;
      for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) {
        const bx = x + dx, bz = z + dz;
        const by = c.physics.findFloor(w, bx, bz);
        if (!(by >= -0.1 && by <= 0.1) || !window.__qa.clearOfTriggers(bx, bz)) continue;
        const eye = [x, y + 1.6, z];
        if (c.physics.lineOfSight(w, eye, [bx, by + 1.6, bz]) && c.physics.lineOfSight(w, eye, [bx, by + 0.05, bz])
          && !c.physics.overlapsCapsule(w, x, y, z, 0.35, 1.8) && !c.physics.overlapsCapsule(w, bx, by, bz, 0.35, 1.8)) {
          return { a: { x, y, z }, b: { x: bx, y: by, z: bz } };
        }
      }
    }
  }
  return null;
}

/** 페이지에서: 플레이어를 a에, 표적 봇을 b에 세운다. away면 표적이 플레이어를 등지고(같은 쪽을 본다), 아니면 플레이어를 본다 */
function stage({ a, b, away }) {
  const qa = window.__qa;
  qa.teleport(a.x, a.y, a.z);
  const toward = Math.atan2(-(a.x - b.x), -(a.z - b.z));   // 표적이 플레이어를 보는 yaw
  qa.placeBot(0, b.x, b.y, b.z, away ? toward + Math.PI : toward);
  return true;
}

async function readyTarget(page, pair, away) {
  await page.waitFor(`(() => { const v = __qa.run.match.state.players.find((p) => p.id === __qa.run.bots[0].id); return __qa.run.bots[0].alive && v && v.alive && !v.protect; })()`, RESPAWN_WAIT_MS, { label: '표적 부활과 보호 끝' });
  await page.fn(stage, { ...pair, away });
  await waitTicks(page, 8);
}

/** 표적 몸통을 겨눠 한 번 쏘고 경기 이벤트를 돌려준다 */
async function shootBody(page) {
  await waitIdle(page, 10000);
  await page.fn(() => { const qa = window.__qa; return qa.aimAt(qa.partPoint(qa.run.bots[0].id, 'body')); });
  await waitTicks(page, 2);
  await page.eval('__qa.clearLogs(); window.__qaRng = () => 0');
  await clickFire(page, 2);
  await page.waitFor(`__qa.worldEvents.some((e) => e.evt === 'fire')`, 5000, { label: '사격' });
  await waitTicks(page, 3);
  await page.eval('window.__qaRng = null');
  return page.eval(`({
    claim: __qa.worldEvents.find((e) => e.evt === 'hitClaim') || null,
    damage: __qa.match.find((e) => e.type === 'damage') || null,
    kill: __qa.match.find((e) => e.type === 'kill') || null
  })`);
}

async function startSandbox(page) {
  await waitRun(page);
  await page.eval('__qa.freezeBots(); window.__qaTurns = []; __qa.ctx.bus.on("player:quickTurn", (e) => window.__qaTurns.push(e))');
  await waitLive(page);
  await page.waitFor('!__qa.ui.isVisible("loadout")', 8000, { label: '무기 선택 닫힘' });
  await lockPointer(page);
  await waitTicks(page, 3);
}

export default {
  name: 'gameplay',
  title: '뒤로 돌기(F) · 키 배치 바꾸기 · 백샷 표시',
  timeoutMs: 6 * 60 * 1000,
  async run(t) {
    t.setSection('뒤로 돌기: 기본 F');
    let page = await openGame(t, MAP_QUERY, { profile: richProfile(), settings: LOW_QUALITY, width: 960, height: 540, screen: 'sandbox' });
    await startSandbox(page);
    const ammo0 = await page.eval('__qa.arsenal.getAmmo().mag');
    t.check(ammo0 === 30, '잠금을 거는 클릭이 사격이 되지 않아 탄창이 가득 찬 채 시작한다(ar_std 30발)', ammo0);
    let r = await turnWith(page, 'KeyF');
    t.check(Math.abs(r.dyaw - Math.PI) < 0.02, 'F를 누르면 시점이 180° 돈다', r);
    t.check(r.dpitch < 1e-6, '위아래 시점은 그대로다', r);
    t.check(r.turns.length === 1 && r.turns[0].instant === false, '부드럽게 돈다(움직임 줄이기가 아닐 때)', r.turns);
    // 이모트 중에는 돌지 않는다
    await page.eval(`__qa.world.startEmote('takeL')`);
    await page.waitFor('__qa.ctx.player.thirdPerson > 0.5', 3000, { label: '이모트' });
    r = await turnWith(page, 'KeyF');
    t.check(r.dyaw < 1e-6 && r.turns.length === 0, '이모트 중에는 돌지 않는다', r);
    await page.eval(`__qa.ctx.player.cancelEmote('qa')`);
    await page.waitFor('__qa.ctx.player.thirdPerson === 0', 3000, { label: '1인칭으로' });
    // 움직임 줄이기: 한 번에 돈다
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    r = await turnWith(page, 'KeyF');
    t.check(Math.abs(r.dyaw - Math.PI) < 0.02 && r.turns.length === 1 && r.turns[0].instant === true, '움직임 줄이기면 한 번에 180° 돈다', r);
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    // V는 무기 살펴보기(F에서 옮겼다)
    await waitIdle(page);
    await sleep(150);
    await page.press('KeyV');
    const inspected = await page.waitFor('__qa.world.internals.vm.isInspecting()', 3000, { label: 'V 살펴보기' }).then(() => true, () => false);
    t.check(inspected, 'V를 누르면 무기를 살펴본다', inspected);
    t.errorsOk('뒤로 돌기');

    t.setSection('설정: 키 배치 바꾸기');
    await page.eval(`__qa.ctx.setScreen('menu')`);
    await page.waitFor('__qa.ctx.screen === "menu" && __qa.ui.isVisible("menu")', 10000, { label: '메뉴' });
    await page.click('.sk-menu-btn--setup');
    await page.waitFor(`!!document.querySelector('.sk-settings .sk-keys-set')`, 3000, { label: '설정 시트' });
    await page.click('.sk-settings .sk-keys-set > summary');
    await page.waitFor(`document.querySelector('.sk-settings .sk-keys-set').open`, 2000, { label: '키 배치 펼침' });
    const keyOf = (action) => page.eval(`__qa.text('.sk-keybind[data-action="${action}"]')`);
    t.check((await keyOf('quickTurn')) === 'F' && (await keyOf('inspect')) === 'V' && (await keyOf('interact')) === 'E', '기본 배치: 뒤로 돌기 F · 살펴보기 V · 상호작용 E', [await keyOf('quickTurn'), await keyOf('inspect'), await keyOf('interact')]);
    await page.click('.sk-keybind[data-action="quickTurn"]');
    t.check(await page.eval(`document.querySelector('.sk-keybind[data-action="quickTurn"]').classList.contains('is-listening')`), '누르면 새 키를 기다린다');
    await page.press('KeyQ');
    await waitTicks(page, 1);
    t.check((await keyOf('quickTurn')) === 'Q', '뒤로 돌기를 Q로 바꾼다', await keyOf('quickTurn'));
    t.check(JSON.stringify(await page.eval(`__qa.ctx.settings.get('keys')`)) === JSON.stringify({ quickTurn: 'KeyQ' }), '설정에는 바뀐 동작만 저장한다', await page.eval(`__qa.ctx.settings.get('keys')`));
    t.check(/"quickTurn":"KeyQ"/.test(await page.eval(`localStorage.getItem('skalafps.settings.v1') || ''`)), '브라우저 저장소에 남는다');
    // 겹치면 맞바꾼다: 살펴보기를 Q로 → 뒤로 돌기는 살펴보기의 옛 키 V
    await page.click('.sk-keybind[data-action="inspect"]');
    await page.press('KeyQ');
    await waitTicks(page, 1);
    const swapped = { inspect: await keyOf('inspect'), quickTurn: await keyOf('quickTurn'), note: await page.eval(`__qa.text('.sk-keys-note')`) };
    t.check(swapped.inspect === 'Q' && swapped.quickTurn === 'V' && /V/.test(swapped.note || ''), '이미 쓰는 키면 두 동작의 키를 맞바꾸고 알려 준다', swapped);
    // Esc는 취소(시트도 닫히지 않는다)
    await page.click('.sk-keybind[data-action="jump"]');
    await page.press('Escape');
    await waitTicks(page, 1);
    t.check((await keyOf('jump')) === 'Space' && (await page.eval(`!!document.querySelector('.sk-settings') && document.querySelector('.sk-settings').isConnected`)), 'Esc는 바꾸지 않고 취소한다', await keyOf('jump'));
    // Space로 바꿔도(단추가 Space 뗌을 누름으로 받는 키) 다시 기다리는 상태가 되지 않는다
    await page.click('.sk-keybind[data-action="walk"]');
    await page.press('Space');
    await waitTicks(page, 2);
    const spaceBind = { walk: await keyOf('walk'), jump: await keyOf('jump'), listening: await page.eval(`document.querySelectorAll('.sk-keybind.is-listening').length`) };
    t.check(spaceBind.walk === 'Space' && spaceBind.jump === 'Shift' && spaceBind.listening === 0, 'Space로 바꾸면 맞바꾸고 끝난다(다시 기다리지 않는다)', spaceBind);
    await page.click('.sk-keys-reset');
    await waitTicks(page, 1);
    t.check((await keyOf('inspect')) === 'V' && (await keyOf('quickTurn')) === 'F' && JSON.stringify(await page.eval(`__qa.ctx.settings.get('keys')`)) === '{}', '기본값으로 되돌린다');
    await page.click('.sk-keybind[data-action="quickTurn"]');
    await page.press('KeyQ');
    await waitTicks(page, 1);
    t.check((await keyOf('quickTurn')) === 'Q', '다시 Q로 바꾼다');
    await t.shot('keybinds');
    await page.click('.sk-settings .sk-sheet-foot .sk-btn--primary');
    // 조작법 표도 바꾼 키를 보인다
    await page.click('.sk-menu-btn--keys');
    await page.waitFor(`!!document.querySelector('.sk-controls .sk-keys')`, 3000, { label: '조작법' });
    const row = await page.eval(`[...document.querySelectorAll('.sk-controls .sk-keys-row')].map((r) => r.textContent).find((s) => /뒤로 돌기/.test(s)) || ''`);
    t.check(/^Q/.test(row), '조작법 표의 뒤로 돌기 줄이 Q다', row);
    await t.shot('controls-q');
    await page.click('.sk-controls .sk-sheet-foot .sk-btn--primary');
    t.errorsOk('키 배치');

    t.setSection('바꾼 키로 뒤로 돌기');
    await page.fn(() => window.__qa.ctx.setScreen('sandbox', { mode: 'ffa', bots: 1, mapId: 'alley', ruleset: 'classic', killTarget: 50, botWeapon: 'ar_std' }));
    await page.waitFor('!!__qa.run && __qa.run.opts.mapId === "alley"', 20000, { label: '연습장 다시' });
    await page.eval('__qa.hookRun()');
    await startSandbox(page);
    r = await turnWith(page, 'KeyQ');
    t.check(Math.abs(r.dyaw - Math.PI) < 0.02, 'Q를 누르면 180° 돈다', r);
    r = await turnWith(page, 'KeyF');
    t.check(r.dyaw < 1e-6 && r.turns.length === 0, 'F는 이제 돌지 않는다', r);
    // 다른 시나리오가 같은 저장소를 쓰지 않지만, 이 페이지의 남은 검사를 위해 기본 배치로 돌려 둔다
    await page.eval(`__qa.ctx.settings.set('keys', {})`);
    r = await turnWith(page, 'KeyF');
    t.check(Math.abs(r.dyaw - Math.PI) < 0.02, '기본값으로 돌리면 F가 다시 돈다', r);
    t.errorsOk('바꾼 키');

    t.setSection('백샷');
    const pair = await page.fn(openPair);
    t.check(!!pair, '표적을 세울 자리를 찾는다');
    if (!pair) throw new Error('자리를 찾지 못했어요');
    await page.press('Digit1');
    await readyTarget(page, pair, false);
    const front = await shootBody(page);
    t.check(front.damage && front.damage.back === undefined && front.claim && front.claim.back === undefined, '마주 보는 적을 쏘면 백샷이 아니다', front);
    await readyTarget(page, pair, true);
    const back = await shootBody(page);
    t.check(back.claim && back.claim.back === true, '등진 적을 쏘면 주장에 백샷이 실린다', back.claim);
    t.check(back.damage && back.damage.back === true, '방장 판정의 피해 이벤트에 백샷 표시', back.damage);
    t.check(front.damage && back.damage && back.damage.amount === front.damage.amount, '백샷이어도 피해는 같다', [front.damage && front.damage.amount, back.damage && back.damage.amount]);
    const callout = await page.eval(`[...document.querySelectorAll('.sk-callout[data-tone="back"]')].map((e) => e.textContent).join('|')`);
    t.check(/백샷/.test(callout), "크로스헤어 아래에 '백샷!'이 뜬다", callout);
    await t.shot('backshot-hit');
    // 등진 채로 끝까지 쏴서 처치
    let kill = null;
    for (let i = 0; i < 8 && !kill; i++) {
      await page.fn(stage, { ...pair, away: true });
      await waitTicks(page, 4);
      const s = await shootBody(page);
      kill = s.kill;
    }
    t.check(kill && kill.back === true, '등 뒤에서 처치하면 kill 이벤트에 백샷 표시', kill);
    await waitTicks(page, 4);
    const feed = await page.eval(`[...document.querySelectorAll('.sk-kf.is-back')].map((e) => e.textContent)`);
    t.check(feed.length >= 1 && feed.some((s) => /백샷/.test(s)), '킬 피드에 백샷 표시', feed);
    const rec = await page.eval(`__qa.run.match.state.players.find((p) => p.id === __qa.world.localId)`);
    t.check(rec && rec.backshots >= 1, '경기 기록에 백샷 처치 수가 남는다', rec);
    await t.shot('backshot-kill');
    t.errorsOk('백샷');
  }
};
