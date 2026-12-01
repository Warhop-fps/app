/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시나리오 31. 세 갈래 길 맵 둘(새벽 수산시장 · 시외버스 터미널). 폭파 미션과 팀전을 봇끼리 빠른 시간 배율로 끝까지 돌려
 *          맵이 열리고, 봇이 스폰 방을 나와 길을 따라 움직이고, 구역에 폭탄을 설치하는지 본다. 사용법: npm run qa:hidden -- --only lanes [--filter terminal]
 */
import { LOW_QUALITY, openGame, richProfile, sleep, waitLive, waitRun } from '../kit.mjs';

const MAP_IDS = ['fishmarket', 'terminal'];
const OK_REJECTS = ['protected', 'victim_dead', 'attacker_dead', 'not_live', 'friendly_fire', 'grenade_limit', 'busy', 'not_in_site', 'too_far'];

/** 페이지에서: 경기 기록 요약(폭탄 · 라운드 · 킬 · 거절) */
function matchLog() {
  const log = window.__qa.match;
  const of = (type) => log.filter((e) => e.type === type);
  return {
    bomb: of('bomb').map((e) => ({ act: e.act, site: e.site })),
    rounds: of('roundEnd').map((e) => ({ round: e.round, winner: e.winner, reason: e.reason, attack: e.attack })),
    kills: of('kill').length, damage: of('damage').length,
    rejects: of('reject').map((e) => e.reason), ended: of('matchEnd').length
  };
}

/** 봇이 걸은 거리, 벽에 박힌 비율, 가장 오래 멈춘 시간 */
async function checkBots(t, page, label, minDist) {
  const stats = await page.eval('__qa.botStats');
  const bots = Object.entries(stats).filter(([, s]) => !s.human);
  t.log(`   ${label} 봇: ${bots.map(([id, s]) => `${id} ${s.dist.toFixed(0)} m(멈춤 ${s.stillMax.toFixed(0)} s, 박힘 ${s.solid}/${s.samples})`).join(' · ')}`);
  t.check(bots.length >= 3, `${label}: 봇이 있다`, bots.length);
  for (const [id, s] of bots) {
    t.check(s.dist >= minDist, `${label}: ${id}가 ${minDist} m 넘게 걷는다`, Math.round(s.dist));
    t.check(s.minY > -1, `${label}: ${id}가 바닥 아래로 떨어지지 않는다`, s.minY);
    t.check(s.solid <= Math.max(2, s.samples * 0.05), `${label}: ${id}가 벽 안에 박혀 있지 않다`, { solid: s.solid, samples: s.samples });
  }
}

export default {
  name: 'lanes',
  title: '세 갈래 길 맵 둘: 폭파 미션과 팀전을 봇끼리 끝까지, 봇 이동과 폭탄 설치',
  timeoutMs: 30 * 60 * 1000,
  async run(t) {
    for (const mapId of MAP_IDS.filter((id) => !t.filter || t.filter.split(',').includes(id))) {
      t.setSection(`${mapId}: 폭파 미션`);
      let page = await openGame(t, `sandbox=${mapId}&mode=bomb&bots=3&autoplay=1&timescale=8&bombcarrier=bot`, { profile: richProfile(), settings: LOW_QUALITY, width: 960, height: 540, screen: 'sandbox' });
      await waitRun(page);
      t.check((await page.eval('__qa.run.mode')) === 'bomb' && (await page.eval('__qa.run.opts.mapId')) === mapId, `${mapId}: 폭파 미션으로 열린다`, await page.eval('__qa.run.mode'));
      const sites = await page.eval('__qa.run.info.mission.sites.map((s) => s.id)');
      t.check(sites.join('') === 'AB', `${mapId}: A·B 구역이 있다`, sites);
      await page.eval('__qa.trackBots()');
      await waitLive(page);
      await t.shot(`${mapId}-bomb-start`);
      await page.waitFor('__qa.run.phase === "matchEnd"', 480000, { label: `${mapId} 폭파 미션 끝` }).catch((e) => t.check(false, `${mapId}: 폭파 미션이 끝난다`, e.message));
      let lg = await page.fn(matchLog);
      t.log(`   ${mapId} 라운드: ${lg.rounds.map((r) => `${r.round}R ${r.attack}공격 → ${r.winner}/${r.reason}`).join(' · ')} · 설치 ${lg.bomb.filter((e) => e.act === 'plant').map((e) => e.site).join('')}`);
      t.check(lg.rounds.length >= 3 && lg.rounds.every((r) => ['bomb', 'defuse', 'elimination', 'time'].includes(r.reason)), `${mapId}: 세 라운드 이상, 사유는 넷 중 하나`, lg.rounds);
      t.check(lg.bomb.some((e) => e.act === 'plant'), `${mapId}: 봇이 구역까지 가서 폭탄을 설치한다`, lg.bomb.map((e) => `${e.act}@${e.site || ''}`));
      t.check(lg.kills > 0 && lg.damage > 0, `${mapId}: 봇끼리 싸운다`, { kills: lg.kills, damage: lg.damage });
      t.check(lg.rejects.every((r) => OK_REJECTS.includes(r)), `${mapId}: 예상하지 못한 판정 거절이 없다`, lg.rejects.filter((r) => !OK_REJECTS.includes(r)));
      await checkBots(t, page, `${mapId} 폭파`, 40);
      await sleep(300);
      await t.shot(`${mapId}-bomb-end`);
      t.errorsOk(`${mapId} 폭파 미션`);

      t.setSection(`${mapId}: 팀전`);
      page = await openGame(t, `sandbox=${mapId}&mode=team&ruleset=classic&bots=3&autoplay=1&timescale=8`, { profile: richProfile(), settings: LOW_QUALITY, width: 960, height: 540, screen: 'sandbox' });
      await waitRun(page);
      t.check((await page.eval('__qa.run.mode')) === 'team', `${mapId}: 팀전으로 열린다`);
      await page.eval('__qa.trackBots()');
      await page.waitFor('__qa.run.phase === "matchEnd"', 480000, { label: `${mapId} 팀전 끝` }).catch((e) => t.check(false, `${mapId}: 팀전이 끝난다`, e.message));
      lg = await page.fn(matchLog);
      t.log(`   ${mapId} 팀전: 라운드 ${lg.rounds.map((r) => `${r.winner || '무'}/${r.reason}`).join(' · ')} · 킬 ${lg.kills}`);
      t.check(lg.ended === 1 && lg.rounds.length >= 3, `${mapId}: 팀전이 한 번 끝난다`, { ended: lg.ended, rounds: lg.rounds.length });
      t.check(lg.kills > 0, `${mapId}: 팀전에서 킬이 나온다`, lg.kills);
      const decisive = lg.rounds.filter((r) => r.reason === 'elimination').length;
      if (!decisive) t.note(`${mapId}: 전멸로 끝난 라운드가 없다(${lg.rounds.map((r) => r.reason).join(',')})`);
      await checkBots(t, page, `${mapId} 팀전`, 40);
      t.errorsOk(`${mapId} 팀전`);
    }
  }
};
