/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 칭호 화면 확인. '불멸의 생존자' 칭호를 장착한 프로필로 연습장 개인전에 들어가 점수판(Tab)·킬 피드·결과 화면에서
 *          이름 앞에 '[불멸의 생존자]' 꼬리표(금빛, 특별 칭호 색)가 붙는지, 이름 자체는 그대로인지 사진과 함께 본다.
 *          좀비 연습장에서는 칭호 보너스(모든 피해 +10%)가 내 능력치에 들어가는지도 본다.
 *          머리 위 아군 이름표는 파티원이 되어도 '[칭호]' 글씨와 파티 색 밑줄이 같이 보이는지 본다(docs/PARTY_PLAN.md).
 */
import { LOW_QUALITY, clickFire, lockPointer, openGame, richProfile, waitIdle, waitLive, waitRun, waitTicks } from '../kit.mjs';
import { PARTY_TAG_COLOR } from '../../../js/engine/nametag.js';

const TITLE = 'endless120';
const LABEL = '[불멸의 생존자]';
const titled = () => richProfile({ honors: [TITLE], loadout: { title: TITLE } });

/** 페이지에서: 내 자리 a와 dist m 앞의 봇 자리 하나(머리·가슴이 보이는 곳) */
function spotPair(dists) {
  const c = window.__qa.ctx, w = c.world, P = c.physics, size = c.map.data.size;
  const ground = (x, z) => {
    const y = P.getGroundY(w, x, z, Infinity, 0.4);
    if (!Number.isFinite(y) || y < -5 || y > 25) return null;
    if (!window.__qa.clearOfTriggers(x, z) || P.overlapsCapsule(w, x, y + 0.02, z, 0.4, 1.9)) return null;
    return y;
  };
  for (const dist of dists || [10, 14, 8]) {
    for (let x = -size.x / 2 + 4; x < size.x / 2 - 4; x += 3) {
      for (let z = -size.z / 2 + 4; z < size.z / 2 - 4; z += 3) {
        const ay = ground(x, z);
        if (ay == null) continue;
        const eye = [x, ay + 1.6, z];
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const bx = x + Math.sin(ang) * dist, bz = z + Math.cos(ang) * dist;
          const by = ground(bx, bz);
          if (by == null || Math.abs(by - ay) > 1.2) continue;
          if (!P.lineOfSight(w, eye, [bx, by + 1.62, bz]) || !P.lineOfSight(w, eye, [bx, by + 1.2, bz])) continue;
          return { a: { x, y: ay, z }, b: { x: bx, y: by, z: bz } };
        }
      }
    }
  }
  return null;
}

function place({ a, b }) {
  const qa = window.__qa;
  qa.teleport(a.x, a.y, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z)));
  qa.ctx.player.state.onGround = true;
  qa.placeBot(0, b.x, b.y, b.z, Math.atan2(-(a.x - b.x), -(a.z - b.z)));
  return true;
}

/** 페이지에서: 사람 이름 칸들의 글자와 칭호 꼬리표 */
function nameCells(sel) {
  return [...document.querySelectorAll(sel)].map((e) => {
    const tag = e.querySelector('.sk-title-tag');
    return { text: e.textContent, tag: tag ? tag.textContent : '', special: !!(tag && tag.classList.contains('is-special')), color: tag ? getComputedStyle(tag).color : '' };
  });
}

export default {
  name: 'titles',
  title: "칭호: 점수판·킬 피드·결과의 '[칭호] 닉네임', 좀비 칭호 보너스",
  timeoutMs: 5 * 60 * 1000,
  async run(t) {
    t.setSection('준비');
    const page = await openGame(t, 'sandbox=longshot&ruleset=classic&mode=ffa&bots=1&killtarget=5', { profile: titled(), settings: LOW_QUALITY, width: 960, height: 540, screen: 'sandbox' });
    const equipped = await page.eval('__qa.ctx.account.profile.loadout.title');
    t.check(equipped === TITLE, '프로필에 칭호가 장착돼 있다', equipped);
    await waitRun(page);
    await page.eval('__qa.freezeBots()');
    await waitLive(page);
    await page.waitFor('!__qa.ui.isVisible("loadout")', 8000, { label: '무기 선택 닫힘' });
    await lockPointer(page);

    t.setSection('점수판');
    await page.key('Tab', 'down');
    await page.waitFor('__qa.ui.isVisible("scoreboard")', 3000, { label: 'Tab 점수판' });
    const rows = await page.fn(nameCells, '.sk-scoreboard .sk-sb-name > span:first-child');
    const mine = rows.find((r) => r.tag);
    t.check(!!mine && mine.tag === LABEL, `점수판: 내 이름 앞에 ${LABEL}`, rows);
    t.check(!!mine && mine.special, '특별 칭호는 다른 색(is-special)', mine);
    t.check(rows.filter((r) => r.tag).length === 1, '봇에게는 칭호가 없다', rows);
    await t.shot('titles-scoreboard');
    await page.key('Tab', 'up');

    t.setSection('킬 피드');
    const pair = await page.fn(spotPair);
    if (!pair) throw new Error('봇을 세울 자리를 찾지 못했어요');
    const botId = await page.eval('__qa.run.bots[0].id');
    await page.waitFor(`(() => { const v = __qa.run.match.state.players.find((p) => p.id === ${JSON.stringify(botId)}); return v && v.alive && !v.protect; })()`, 15000, { label: '봇 보호 끝' });
    await page.fn(place, pair);
    await waitTicks(page, 4);
    if ((await page.eval('__qa.arsenal.getLoadout().primary')) !== 'ar_std') await page.fn(() => window.__qa.world.setLocalLoadout('ar_std'));
    await waitTicks(page, 2);
    await page.press('Digit1');
    await page.waitFor('__qa.arsenal.getWeapon().id === "ar_std"', 3000, { label: '라이플 들기' });
    await waitIdle(page, 4000);
    await page.fn((id) => { const qa = window.__qa; const p = qa.partPoint(id, 'head'); return p ? qa.aimAt(p) : null; }, botId);
    await waitTicks(page, 1);
    await page.eval('window.__qaRng = () => 0');
    await clickFire(page, 2);
    const killed = await page.waitFor(`__qa.match.some((e) => e.type === 'kill' && e.victim === ${JSON.stringify(botId)})`, 3000, { intervalMs: 20, label: '봇 처치' }).then(() => true, () => false);
    await page.eval('window.__qaRng = null');
    t.check(killed, '봇을 머리 1발로 쓰러뜨린다');
    if (killed) {
      const feed = await page.fn(nameCells, '.sk-killfeed .sk-kf-name');
      t.check(feed.length >= 1 && feed[0].tag === LABEL && feed[0].text.startsWith(LABEL), `킬 피드: 처치한 내 이름 앞에 ${LABEL}`, feed);
      t.check(feed.length >= 2 && !feed[1].tag, '킬 피드: 봇 이름에는 칭호가 없다', feed);
      await t.shot('titles-killfeed');
    }

    t.setSection('결과 화면');
    // 연습장 결과는 목표 킬(5)을 채워야 나온다. 여기서는 내 줄에 칭호 id(ttl)를 실은 결과 값으로 화면 그리기만 본다(실린 값은 node 시험이 본다)
    await page.fn((ttl) => {
      window.__qa.ui.show('results', { mode: 'ffa', ruleset: 'classic', target: 5, meId: 'me', winnerId: 'me', winnerName: '테스터', reason: 'kills',
        ranking: [{ rank: 1, id: 'me', name: '테스터', ttl, kills: 5, deaths: 0, head: 3, me: true }, { rank: 2, id: 'bot1', name: '봇 알파', kills: 1, deaths: 5, head: 0, bot: true }] });
      return true;
    }, TITLE);
    await page.waitFor('__qa.ui.isVisible("results")', 5000, { label: '결과 화면' });
    const res = await page.fn(nameCells, '.sk-results .sk-sb-name > span:first-child, .sk-results .sk-pod-name > span:first-child');
    t.check(res.some((r) => r.tag === LABEL), `결과: 내 이름 앞에 ${LABEL}`, res);
    await t.shot('titles-results');
    t.errorsOk('칭호 화면');
    await page.close();

    t.setSection('머리 위 이름표(아군)');
    // 연습장 봇은 칭호가 없다. 아군 봇에 칭호 id를 실어(원격 사람과 같은 addActor 길) 캔버스 이름표를 본다
    const tp = await openGame(t, 'sandbox=longshot&ruleset=classic&mode=team&bots=2', { profile: titled(), settings: LOW_QUALITY, width: 960, height: 540, screen: 'sandbox' });
    await waitRun(tp);
    await tp.eval('__qa.freezeBots()');
    await waitLive(tp);
    await tp.waitFor('!__qa.ui.isVisible("loadout")', 8000, { label: '무기 선택 닫힘' });
    const ally = await tp.eval(`(() => { const bots = __qa.run.bots; const i = bots.findIndex((b) => b.team === 'owner'); return i < 0 ? null : { i, id: bots[i].id, name: bots[i].name }; })()`);
    t.check(!!ally, '아군 봇이 있다', ally);
    if (ally) {
      const where = await tp.fn(spotPair, [3.5, 4.5]);
      if (where) await tp.fn(({ where, i }) => { const qa = window.__qa; const { a, b } = where; qa.teleport(a.x, a.y, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z))); qa.placeBot(i, b.x, b.y, b.z, 0); return true; }, { where, i: ally.i });
      await tp.fn((a) => { window.__qa.world.addActor({ id: a.id, name: a.name, team: 'owner', kind: 'bot', title: 'endless120' }); return true; }, ally);
      await waitTicks(tp, 6);
      const tag = await tp.eval(`(() => { const a = __qa.ctx.avatars.get(${JSON.stringify(ally.id)}); return a ? { text: a.tag.userData.text, ally: a.tag.userData.ally, visible: a.tag.visible } : null; })()`);
      t.check(!!tag && tag.ally && tag.text === `${LABEL} ${ally.name}`, `아군 이름표: '${LABEL} 이름'`, tag);
      await t.shot('titles-nametag');
      const enemy = await tp.eval(`(() => { const b = __qa.run.bots.find((x) => x.team !== 'owner'); return b ? b.id : null; })()`);
      await tp.fn((id) => { window.__qa.world.addActor({ id, name: 'x', team: 'charterer', kind: 'bot', title: 'endless120' }); return true; }, enemy);
      const etag = await tp.eval(`(() => { const a = __qa.ctx.avatars.get(${JSON.stringify(enemy)}); return a ? a.tag.userData.text : null; })()`);
      t.check(etag === '' || (etag && !etag.includes(LABEL)), '적 이름표에는 칭호가 없다', etag);
      // 파티원이기도 한 아군(세션이 setActorState로 party를 싣는 길과 같다): 칭호 글씨와 파티 색 밑줄이 같이 보여야 한다
      await tp.fn((a) => { const b = window.__qa.run.bots[a.i]; window.__qa.world.setActorState(a.id, { pos: b.body.pos, yaw: b.yaw, alive: true, party: true }); return true; }, ally);
      await waitTicks(tp, 3);
      const both = await tp.eval(`(() => {
        const a = __qa.ctx.avatars.get(${JSON.stringify(ally.id)});
        if (!a || !a.tag) return null;
        const img = a.tag.material && a.tag.material.map && a.tag.material.map.image;
        let bar = '';
        if (img && img.getContext) {
          const d = img.getContext('2d').getImageData(img.width >> 1, 49, 1, 1).data;
          bar = '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('');
        }
        return { text: a.tag.userData.text, ally: !!a.tag.userData.ally, party: !!a.tag.userData.party, width: img ? img.width : 0, bar };
      })()`);
      t.check(!!both && both.ally && both.party && both.text === `${LABEL} ${ally.name}` && both.width === 384 && both.bar === PARTY_TAG_COLOR.toLowerCase(),
        `파티원 아군 이름표: '${LABEL} 이름'과 파티 색 밑줄(${PARTY_TAG_COLOR})이 같이 보인다`, both);
      await t.shot('titles-nametag-party');
    }
    t.errorsOk('이름표');
    await tp.close();

    t.setSection('좀비 칭호 보너스');
    const z = await openGame(t, 'sandbox=restarea&mode=zombie', { profile: titled(), settings: LOW_QUALITY, width: 960, height: 540, screen: 'sandbox' });
    await z.waitFor('__qa.ctx.screen === "sandbox" && !!__qa.run', 60000, { label: '좀비 연습장 시작' });
    const dmg = await z.waitFor('(() => { const r = __qa.run; const c = r && (r.client || (r.horde && r.horde.client)); return c && c.perks ? c.perks.dmg : null; })()', 20000, { label: '내 능력치' }).then(() => z.eval('(() => { const r = __qa.run; const c = r.client || (r.horde && r.horde.client); return c.perks; })()'), () => null);
    t.check(!!dmg && Math.abs(dmg.dmg - 0.1) < 1e-9 && dmg.titleDmg === 0.1, '좀비: 칭호 보너스로 모든 피해 +10%', dmg);
    t.errorsOk('좀비 칭호');
    await z.close();
  }
};
