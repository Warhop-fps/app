/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 칭호·훈장 목록(js/account/titles.js)과 프로필 저장(store.js)의 칭호 칸 시험.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  MEDALS, MEDAL_IDS, GRANT_IDS, MEDAL_GROUPS, MEDAL_TIERS, SHOWCASE_MAX, TITLE_ID_MAX, medalById, normalizeHonors, isUnlocked,
  unlockedMedals, medalProgress, normalizeTitleId, canEquipTitle, normalizeShowcase, titleText, withTitle, titleZombieDmg
} from '../js/account/titles.js';
import { STAT_KEYS, normalizeProfile, mergeProfiles } from '../js/account/store.js';

test('훈장 표: id가 겹치지 않고, 조건 전적은 STAT_KEYS에 있고, 칭호는 짧고, 그림 파일이 있다', () => {
  assert.equal(new Set(MEDAL_IDS).size, MEDALS.length);
  const groups = new Set(MEDAL_GROUPS.map((g) => g.id));
  for (const x of MEDALS) {
    assert.ok(x.id.length <= TITLE_ID_MAX && /^[a-z0-9]+$/.test(x.id), x.id);
    assert.ok(groups.has(x.group), `${x.id}: 무리`);
    assert.ok(MEDAL_TIERS.includes(x.tier), `${x.id}: 등급`);
    assert.ok(x.title && x.title.length <= 8 && x.titleEn && x.titleEn.length <= 16, `${x.id}: 칭호 길이`);
    assert.ok(x.name && x.nameEn && x.desc && x.descEn, `${x.id}: 글`);
    if (x.grant === 'admin') assert.ok(x.special, `${x.id}: 운영자 훈장은 특별`);
    else assert.ok(STAT_KEYS.includes(x.stat) && x.need > 0, `${x.id}: 조건`);
    assert.ok(existsSync(new URL(`../${x.img}`, import.meta.url)), `${x.id}: 그림 ${x.img}`);
  }
});

test('120 스테이지 특별 훈장: 운영자만 주고, 칭호를 장착했을 때만 좀비 피해 +10%', () => {
  const x = medalById('endless120');
  assert.equal(x.grant, 'admin');
  assert.deepEqual(GRANT_IDS, ['endless120']);
  assert.equal(titleZombieDmg('endless120'), 0.1);
  assert.equal(titleZombieDmg('recruit'), 0);
  assert.equal(titleZombieDmg(''), 0);
  assert.equal(titleZombieDmg('nope'), 0);
  // 전적이 120이어도 운영자가 주지 않으면 열리지 않는다(전적은 클라이언트가 보낸 값이다)
  assert.equal(isUnlocked('endless120', { zombieBest: 999 }, []), false);
  assert.equal(isUnlocked('endless120', {}, ['endless120']), true);
});

test('전적으로 열리고, 진행률은 0~1, 운영자 목록은 아는 특별 훈장만 남긴다', () => {
  const stats = { matches: 3, kills: 150, zombieBest: 55 };
  assert.deepEqual(unlockedMedals(stats, []), ['recruit', 'fighter', 'survivor', 'lastline']);
  const p = medalProgress(stats, []);
  assert.equal(p.length, MEDALS.length);
  const elite = p.find((r) => r.medal.id === 'elite');
  assert.deepEqual([elite.have, elite.need, elite.unlocked], [150, 1000, false]);
  assert.ok(p.every((r) => r.frac >= 0 && r.frac <= 1));
  assert.deepEqual(normalizeHonors(['endless120', 'endless120', 'recruit', 5, 'x']), ['endless120']);
  assert.deepEqual(normalizeHonors(null), []);
});

test('칭호 글자와 이름 붙이기', () => {
  assert.equal(titleText('veteran'), '백전노장');
  assert.equal(titleText('veteran', true), 'Veteran');
  assert.equal(withTitle('철수', 'endless120'), '[불멸의 생존자] 철수');
  assert.equal(withTitle('철수', ''), '철수');
  assert.equal(withTitle('철수', '<b>'), '철수', '모르는 id는 글자로 바꾸지 않는다');
  assert.equal(normalizeTitleId('x'.repeat(40)), '');
  assert.equal(canEquipTitle('', {}, []), true, '칭호 떼기');
  assert.equal(canEquipTitle('hero', { kills: 10 }, []), false);
  assert.deepEqual(normalizeShowcase(['recruit', 'recruit', 'hero', 'fighter', 'survivor', 'veteran'], { matches: 200, kills: 100, zombieBest: 20 }, []),
    ['recruit', 'fighter', 'survivor']);
  assert.equal(SHOWCASE_MAX, 3);
});

test('프로필: 열리지 않은 칭호·대표 훈장은 지우고, 특별 훈장은 서버 값이 기준이다', () => {
  const p = normalizeProfile({ stats: { matches: 1 }, loadout: { title: 'hero', medals: ['recruit', 'hero'] }, honors: ['endless120'] });
  assert.equal(p.loadout.title, '', '열리지 않은 칭호');
  assert.deepEqual(p.loadout.medals, ['recruit']);
  assert.deepEqual(p.honors, ['endless120']);
  const local = normalizeProfile({ loadout: { title: 'endless120' }, honors: ['endless120'] });
  assert.equal(local.loadout.title, 'endless120');
  // 운영자가 거두면(서버 honors 빈 목록) 칭호도 떨어진다
  const taken = mergeProfiles(local, normalizeProfile({ honors: [] }), { dirty: true, serverHonors: true });
  assert.deepEqual(taken.honors, []);
  assert.equal(taken.loadout.title, '');
  // honors를 모르는 옛 서버면 로컬 값을 지킨다
  const old = mergeProfiles(local, normalizeProfile({}), { dirty: true, serverHonors: false });
  assert.deepEqual(old.honors, ['endless120']);
  assert.equal(old.loadout.title, 'endless120');
});

test('가장 긴 칭호·대표 훈장을 더해도 서버 장비 한도(512바이트) 안이다', () => {
  const longest = [...MEDAL_IDS].sort((a, b) => b.length - a.length);
  const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, 1e9]));
  const p = normalizeProfile({ stats, honors: GRANT_IDS, loadout: { title: longest[0], medals: longest.slice(0, 3) } });
  assert.equal(p.loadout.title, longest[0]);
  assert.ok(Buffer.byteLength(JSON.stringify(p.loadout)) <= 512, JSON.stringify(p.loadout).length);
});

test('운영자 특별 훈장 id는 SQL(0008 fps_honor_ok)과 같다', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../supabase/migrations/0008_titles.sql', import.meta.url), 'utf8');
  const m = /select p_honor in \(([^)]*)\)/.exec(sql);
  assert.ok(m, 'fps_honor_ok');
  const ids = [...m[1].matchAll(/'([a-z0-9]+)'/g)].map((x) => x[1]);
  assert.deepEqual(ids, [...GRANT_IDS]);
  assert.match(sql, /'honors', v\.honors/, 'fps_get_profile이 honors를 돌려준다');
});

test('병합: 서버 전적이 낮아도 합친 전적으로 열린 칭호면 서버 장비의 칭호를 지킨다(검토 2026-12-03)', () => {
  const local = normalizeProfile({ stats: { kills: 5000 }, loadout: { title: 'hero' } });
  const rawLoadout = { title: 'hero', medals: ['hero'] };
  const server = normalizeProfile({ stats: { kills: 10 }, loadout: rawLoadout });
  assert.equal(server.loadout.title, '', '서버 값만으로는 걸러진다');
  const merged = mergeProfiles(local, server, { dirty: false, serverLoadout: rawLoadout });
  assert.equal(merged.stats.kills, 5000);
  assert.equal(merged.loadout.title, 'hero');
  assert.deepEqual(merged.loadout.medals, ['hero']);
});

test('좀비 능력치 요약: 칭호 피해는 카드의 모든 피해와 따로 한 번만 보인다', async () => {
  const { playerPerks, perkSummary } = await import('../js/game/horde/cards.js');
  const s = playerPerks([], 'endless120');
  assert.equal(s.dmg, 0.1);
  const rows = perkSummary(s);
  assert.equal(rows.filter((r) => r.value === '+10%').length, 1, JSON.stringify(rows));
});
