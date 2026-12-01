/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 세 갈래 길 폭파·팀전 맵 둘(새벽 수산시장 fishmarket · 시외버스 터미널 terminal)을 검증한다. 미션 칸과 스폰, 길목(lanes)까지
 *          양 진영이 걷는 시간이 1초 안으로 맞는지, 구역에는 수비가 먼저 닿는지, 내비 길과 성능 한도, 맵 목록을 본다.
 */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER, LIMITS } from '../js/core/consts.js';
import { normalizeMission, siteAt } from '../js/game/mission.js';
import { buildNavGrid } from '../js/game/navgrid.js';
import { buildCollision, validateMap } from '../js/maps/collision.js';
import { lineOfSight } from '../js/engine/physics.js';
import { checkMap } from '../tools/check-maps.mjs';
import { laneTiming, lanesOf } from '../tools/lane-timing.mjs';
import fishmarket from '../js/maps/fishmarket.js';
import terminal from '../js/maps/terminal.js';

const MAPS = [['fishmarket', fishmarket, '새벽 수산시장', 'Dawn Fish Market'], ['terminal', terminal, '시외버스 터미널', 'Bus Terminal']];
/** 길목에 두 진영이 닿는 시간 차 한도(초). 걷는 속도 5.2 m/s로 약 5 m */
const CHOKE_LEAD_MAX = 1.0;
const reports = new Map();
const report = (id, data) => { if (!reports.has(id)) reports.set(id, checkMap(id, data)); return reports.get(id); };
const timings = new Map();
const timing = (id, data) => { if (!timings.has(id)) timings.set(id, laneTiming(data)); return timings.get(id); };

for (const [id, data, name, nameEn] of MAPS) {
  describe(`${id} (${name})`, () => {
    test('이름·규칙·미션 칸: 폭파 미션과 팀전·개인전을 함께 하는 클래식 맵', () => {
      assert.deepEqual([data.id, data.name, data.nameEn, data.tag, data.tagEn], [id, name, nameEn, '폭파 미션', 'Bomb Defusal']);
      assert.ok(data.desc && data.descEn);
      assert.deepEqual(data.rulesets, ['classic']);
      assert.equal(data.modes, undefined, '모드를 좁히지 않는다(팀전·개인전·폭파 미션)');
      assert.ok(data.size.x <= 90 && data.size.z <= 60, JSON.stringify(data.size));
      const v = validateMap(data);
      assert.deepEqual(v.errors, []);
      assert.deepEqual(v.warnings, []);
      const m = normalizeMission(data);
      assert.deepEqual(m.sites.map((s) => s.id), ['A', 'B']);
      for (const s of m.sites) {
        assert.ok(s.w >= 7 && s.w <= 10 && s.d >= 7 && s.d <= 10, `${s.id} ${s.w} x ${s.d} m`);
        assert.ok(s.name && data.mission.sites.find((x) => x.id === s.id).nameEn, `${s.id} 이름`);
      }
      assert.equal(m.attack.length, 5);
      assert.equal(m.defense.length, 5);
      for (const p of [...m.attack, ...m.defense]) assert.equal(siteAt(m.sites, p, 0.5), null);
      assert.deepEqual(data.spawns.owner, data.mission.attack);
      assert.deepEqual(data.spawns.charterer, data.mission.defense);
      assert.ok(data.spawns.ffa.length >= 8, `개인전 스폰 ${data.spawns.ffa.length}`);
      assert.deepEqual(['pads', 'portals', 'secrets', 'movers'].map((k) => (data[k] || []).length), [0, 0, 0, 0], '경쟁 맵에는 발판·포털·비밀·움직이는 지형이 없다');
    });

    test('맵 검사기: 오류·경고 0, 적 스폰이 서로 보이지 않고 16인방 자리도 된다', () => {
      const r = report(id, data);
      assert.deepEqual(r.errors, []);
      assert.deepEqual(r.warnings, []);
      assert.equal(r.strict, true);
      assert.equal(r.los, 0);
      assert.equal(r.mission.los, 0);
      assert.ok(r.counts.crowd.owner >= 8 && r.counts.crowd.charterer >= 8 && r.counts.crowd.ffa >= 16, JSON.stringify(r.counts.crowd));
      assert.ok(r.mission.attack + r.mission.attackCrowd >= 8 && r.mission.defense + r.mission.defenseCrowd >= 8);
      assert.ok(r.nav.nodes > 2000, `내비 ${r.nav.nodes}칸`);
    });

    test('구역까지 걷는 거리: 수비 20~40 m, 공격 50~80 m, 공격이 15 m 넘게 멀다', () => {
      const r = report(id, data);
      for (const s of r.mission.sites) {
        assert.ok(s.area >= 25, `${s.id} 설치할 바닥 ${s.area} m²`);
        assert.deepEqual([s.attack.n, s.defense.n], [5, 5], '모든 스폰에서 길이 있다');
        assert.ok(s.defense.min >= 20 && s.defense.min <= 40, `${s.id} 수비 ${s.defense.min} m`);
        assert.ok(s.attack.min >= 50 && s.attack.min <= 80, `${s.id} 공격 ${s.attack.min} m`);
        assert.ok(s.attack.min - s.defense.min >= 15, `${s.id} 공격 ${s.attack.min} m vs 수비 ${s.defense.min} m`);
      }
      // 두 구역이 한쪽에 치우치지 않는다: A와 B까지의 거리 차가 진영마다 4 m 안이다
      const [a, b] = r.mission.sites;
      assert.ok(Math.abs(a.attack.min - b.attack.min) <= 4 && Math.abs(a.defense.min - b.defense.min) <= 4);
    });

    test(`길목 셋(A 길 · 가운데 · B 길)에 양 진영이 ${CHOKE_LEAD_MAX}초 안의 차이로 닿는다`, () => {
      const lanes = lanesOf(data);
      assert.deepEqual(lanes.map((l) => l.id), ['a', 'mid', 'b']);
      for (const l of data.lanes) assert.ok(l.name && l.nameEn, `${l.id} 이름`);
      const t = timing(id, data);
      assert.equal(t.speed, PLAYER.WALK);
      const chokes = t.rows.filter((r) => r.kind === 'choke');
      assert.equal(chokes.length, 3);
      for (const c of chokes) {
        assert.ok(c.attack && c.defense, `${c.id}: 두 진영 모두 길이 있다`);
        assert.ok(Math.abs(c.lead) <= CHOKE_LEAD_MAX, `${c.id}: 공격 ${c.attack.sec} s, 수비 ${c.defense.sec} s (차이 ${c.lead} s)`);
        // 길목은 스폰 방에서 충분히 떨어져 있다(나오자마자 싸우지 않는다)
        assert.ok(c.attack.min >= 30 && c.defense.min >= 30, `${c.id}: 공격 ${c.attack.min} m, 수비 ${c.defense.min} m`);
      }
      // 세 길의 길목이 같은 때 열린다: 길목끼리 도착 시간 차가 2초 안이다
      const secs = chokes.map((c) => c.attack.sec);
      assert.ok(Math.max(...secs) - Math.min(...secs) <= 2, secs.join(' / '));
      // 구역에는 수비가 3초 넘게 먼저 닿는다
      for (const s of t.rows.filter((r) => r.kind === 'site')) assert.ok(s.lead >= 3, `${s.id} 구역: 수비가 ${s.lead} s 먼저`);
    });

    test('봇 길: 모든 스폰에서 길목 셋과 두 구역, 개인전 스폰까지 내비 길이 있다', () => {
      const col = buildCollision(data);
      const nav = buildNavGrid(data);
      const m = normalizeMission(data);
      const targets = [...lanesOf(data).map((l) => ({ ...l.choke, y: 0 })), ...m.sites.map((s) => ({ x: s.x, y: s.y, z: s.z }))]
        .map((p) => nav.nearestWalkable(p, 2.5));
      assert.ok(targets.every(Boolean), '길목과 구역 가운데 곁에 걷기 칸이 있다');
      for (const team of ['owner', 'charterer']) {
        for (const s of col.spawns[team]) for (const tgt of targets) assert.ok(nav.findPath(s, tgt), `${team} (${s.x}, ${s.z}) → (${tgt.x}, ${tgt.z})`);
      }
      for (const s of col.spawns.ffa) assert.ok(nav.findPath(s, targets[1]), `개인전 (${s.x}, ${s.z}) → 가운데 길목`);
    });

    test('두 구역은 서로 보이지 않고, 가운데 길에는 30 m 넘는 시야가 하나 있다', () => {
      const col = buildCollision(data);
      const m = normalizeMission(data);
      const [a, b] = m.sites;
      const eye = (s, dx, dz) => [s.x + dx, s.y + PLAYER.EYE, s.z + dz];
      for (const [dx, dz] of [[0, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]]) {
        for (const [ex, ez] of [[0, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]]) {
          assert.equal(lineOfSight(col.world, eye(a, dx, dz), eye(b, ex, ez)), false, `A(${dx},${dz}) ↔ B(${ex},${ez})`);
        }
      }
      // 가운데 길목을 지나는 동서 시야: 길목에서 양쪽으로 눈높이 레이를 쏘아 막히는 곳까지의 합
      const nav = buildNavGrid(data);
      const mid = lanesOf(data).find((l) => l.id === 'mid').choke;
      const c = nav.nearestWalkable({ x: mid.x, y: 0, z: mid.z }, 2.5);
      let best = 0;
      for (let dz = -3; dz <= 3; dz += 0.5) {
        const from = [c.x, c.y + PLAYER.EYE, c.z + dz];
        const reach = (sign) => { let d = 0; while (d < 60 && lineOfSight(col.world, from, [c.x + sign * (d + 1), c.y + PLAYER.EYE, c.z + dz])) d++; return d; };
        best = Math.max(best, reach(1) + reach(-1));
      }
      assert.ok(best >= 30, `가운데 시야 ${best} m`);
      assert.ok(best <= 50, `가운데 시야가 너무 길지 않다: ${best} m`);
    });

    test('성능 한도: 도형 340, 장식 200, 표지판 45, 실제 조명 4 안이다', () => {
      assert.ok(data.solids.length <= 340 && data.solids.length <= LIMITS.SOLIDS, `solids ${data.solids.length}`);
      assert.ok(data.decor.length <= 200 && data.decor.length <= LIMITS.DECOR, `decor ${data.decor.length}`);
      const signs = data.decor.filter((d) => d.type === 'sign');
      assert.ok(signs.length <= 45, `signs ${signs.length}`);
      for (const s of signs) assert.ok(/[가-힣]/.test(s.text) ? !!s.textEn : true, `표지판 "${s.text}"의 영어 짝`);
      assert.ok(data.props.length <= 8);
      // 진짜 조명은 앞의 넷만 켜진다: 넷 이상 두고, 앞 넷이 조명이다
      assert.ok(data.decor.slice(0, 4).every((d) => d.type === 'light'));
    });
  });
}

test('맵 목록: 두 맵은 폭파 미션 목록 끝(관측소 뒤)에 있고 클래식 팀전·개인전에도 나온다', async () => {
  const realWarn = console.warn;
  console.warn = () => {};
  const { MAP_LIST, MAP_STATUS, mapsForMode, mapsForRuleset } = await import('../js/maps/index.js').finally(() => { console.warn = realWarn; });
  const { mapsForMode: lobbyMaps } = await import('../js/ui/lobby.js');
  for (const [id, , name, nameEn] of MAPS) {
    assert.equal(MAP_STATUS[id].ok, true, `${id}: ${MAP_STATUS[id].error}`);
    const e = MAP_LIST.find((m) => m.id === id);
    assert.deepEqual([e.name, e.nameEn, e.tag, e.mission, e.fallback, e.jump], [name, nameEn, '폭파 미션', true, false, false]);
    assert.ok(mapsForMode('team', 'classic').some((m) => m.id === id) && mapsForMode('ffa', 'classic').some((m) => m.id === id));
    assert.ok(lobbyMaps(MAP_LIST, 'bomb', 'classic').some((m) => m.id === id), '멀티 방 폭파 미션 목록');
    for (const rs of ['knife', 'sniper']) assert.ok(!mapsForRuleset(rs).some((m) => m.id === id), rs);
  }
  assert.deepEqual(mapsForMode('bomb', 'classic').map((m) => m.id).slice(-2), ['fishmarket', 'terminal']);
  assert.equal(mapsForMode('bomb', 'classic')[0].id, 'relay', '폭파 미션의 기본 맵은 그대로 중계 기지');
  assert.equal(mapsForRuleset('classic')[0].id, 'alley', '클래식의 기본 맵은 그대로 항구 골목');
});
