/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 세 갈래 길 맵의 길목 도착 시간 재기. 맵의 lanes 칸(길마다 길목 자리)과 폭파 구역까지 공격·수비 스폰에서 걷는 내비 길이를 재서
 *          어느 쪽이 몇 초 먼저 닿는지 표로 보여 준다. 사용법: node tools/lane-timing.mjs <맵 id> [--json] 또는 --file 경로.js
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLAYER } from '../js/core/consts.js';
import { findFloor, getGroundY } from '../js/engine/physics.js';
import { normalizeMission, placeMission } from '../js/game/mission.js';
import { buildNavGrid } from '../js/game/navgrid.js';
import { buildCollision } from '../js/maps/collision.js';

const r1 = (v) => Math.round(v * 10) / 10;

function pathLength(from, path) {
  let len = 0, px = from.x, py = from.y, pz = from.z;
  for (const w of path) {
    len += Math.hypot(w.x - px, w.y - py, w.z - pz);
    px = w.x; py = w.y; pz = w.z;
  }
  return len;
}

/**
 * 맵 데이터의 lanes 칸: [{ id, name, nameEn, choke: { x, z, y? } }]. 엔진은 읽지 않고 이 도구와 시험만 쓴다.
 * 길목(choke)은 양 진영이 처음 마주치는 문·모퉁이다. 잘못 적힌 항목은 뺀다
 */
export function lanesOf(data) {
  const list = data && Array.isArray(data.lanes) ? data.lanes : [];
  return list.filter((l) => l && l.id && l.choke && Number.isFinite(+l.choke.x) && Number.isFinite(+l.choke.z))
    .map((l) => ({ id: String(l.id), name: String(l.name || l.id), nameEn: String(l.nameEn || ''), choke: { x: +l.choke.x, y: Number.isFinite(+l.choke.y) ? +l.choke.y : 0, z: +l.choke.z } }));
}

/**
 * 공격·수비 스폰에서 길목과 폭파 구역까지의 내비 길이(m)와 걷는 시간(초, PLAYER.WALK 기준).
 * 스폰은 폭파 미션 진영 스폰(없으면 팀 스폰: owner = 공격, charterer = 수비)을 쓴다.
 * @returns {{ speed, rows: [{ kind:'choke'|'site', id, name, attack:{min,avg,sec}|null, defense, lead }] }}
 *   lead = 수비가 먼저 닿는 시간(초, 음수면 공격이 먼저). 길이 없으면 그 칸은 null
 */
export function laneTiming(data, nav = buildNavGrid(data), col = buildCollision(data)) {
  const mission = placeMission(normalizeMission(data), col.world, findFloor, getGroundY);
  const sides = {
    attack: mission ? mission.attack : col.spawns.owner,
    defense: mission ? mission.defense : col.spawns.charterer
  };
  const speed = PLAYER.WALK;
  const snap = (p) => (typeof nav.nearestWalkable === 'function' ? nav.nearestWalkable(p, 2.5) : null) || p;
  const measure = (target) => {
    const out = {};
    for (const side of ['attack', 'defense']) {
      const lens = [];
      for (const s of sides[side] || []) {
        const path = nav.findPath(s, target);
        if (path) lens.push(pathLength(s, path));
      }
      out[side] = lens.length ? { min: r1(Math.min(...lens)), avg: r1(lens.reduce((a, b) => a + b, 0) / lens.length), sec: r1(Math.min(...lens) / speed) } : null;
    }
    out.lead = out.attack && out.defense ? r1(out.attack.sec - out.defense.sec) : null;
    return out;
  };
  const rows = [];
  for (const l of lanesOf(data)) rows.push({ kind: 'choke', id: l.id, name: l.name, at: snap(l.choke), ...measure(snap(l.choke)) });
  for (const s of (mission && mission.sites) || []) rows.push({ kind: 'site', id: s.id, name: s.name, at: { x: s.x, y: s.y, z: s.z }, ...measure(snap({ x: s.x, y: s.y, z: s.z })) });
  return { speed, rows };
}

async function main() {
  const args = process.argv.slice(2);
  const fileAt = args.indexOf('--file');
  let data;
  if (fileAt >= 0) data = (await import(pathToFileURL(resolve(args[fileAt + 1] || '')).href)).default;
  else {
    const id = args.find((a) => !a.startsWith('--'));
    if (!id) { console.log('usage: node tools/lane-timing.mjs <map id> [--json] | --file path.js'); process.exitCode = 1; return; }
    data = (await import(`../js/maps/${id}.js`)).default;
  }
  const res = laneTiming(data);
  if (args.includes('--json')) { console.log(JSON.stringify({ id: data.id, ...res }, null, 2)); return; }
  const side = (v) => (v ? `${String(v.min).padStart(5)} m ${String(v.sec).padStart(5)} s` : '   길 없음    ');
  console.log(`[${data.id}] 걷는 속도 ${res.speed} m/s · lead = 수비가 먼저 닿는 시간(초)`);
  console.log(`${'종류'.padEnd(6)}${'id'.padEnd(8)}${'공격(가장 가까운 스폰)'.padEnd(22)}${'수비'.padEnd(18)}lead  이름`);
  for (const r of res.rows) console.log(`${r.kind.padEnd(8)}${r.id.padEnd(8)}${side(r.attack).padEnd(20)}${side(r.defense).padEnd(20)}${String(r.lead).padStart(5)}  ${r.name}`);
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href.toLowerCase() === import.meta.url.toLowerCase();
if (isMain) await main();
