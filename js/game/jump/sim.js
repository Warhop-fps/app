/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵 코스를 화면 없이 달려 보는 시뮬레이션(순수 모듈). 실제 로컬 플레이어 코드(engine/player.js: 이동·턱 오르기·발판)에
 *          자동 주행 조종기를 물려 출발부터 도착까지 가는지, 몇 초 걸리는지, 떨어지는지 잰다. 맵 검사기와 시험이 쓴다.
 */
import { PLAYER, TICK_DT } from '../../core/consts.js';
import { createLocalPlayer } from '../../engine/player.js';
import { stepMovers } from '../../engine/movers.js';
import { buildCollision } from '../../maps/collision.js';
import { normalizeCourse, createCourseRun, JUMP } from './course.js';
import { createAutopilot } from './autopilot.js';
import { getDef } from '../../weapons/defs.js';

/** 점프맵에서 드는 칼의 걷는 속도 배율(모두 같은 칼을 든다) */
export function jumpSpeedScale() {
  const def = getDef(JUMP.LOADOUT);
  return def && Number.isFinite(def.moveMul) && def.moveMul > 0 ? def.moveMul : 1;
}

/**
 * 코스를 자동 주행으로 달린다.
 * @param data 맵 데이터
 * @param [opt] { speedScale = 칼의 배율, maxSeconds = 240, col = buildCollision(data), maxFalls = 0(이만큼 떨어지면 그만둔다) }
 * @returns {{ ok, reason, timeMs, seconds, falls, checkpoints, total, routeIndex, routeTotal, pos, jumps, mantles, pads, maxSpeed, longest, highest, legs }}
 *   ok = 떨어지지 않고 도착했다. legs = route 구간마다 걸린 시간(초, 소수 둘째 자리).
 *   longest = 한 번 뛰어 건넌 가장 먼 수평 거리(m, 몸 가운데 기준), highest = 한 번 뛰어 오른 가장 큰 높이(m). 발판 비행과 턱 오르기는 세지 않는다
 */
export function simulateCourse(data, opt = {}) {
  const course = normalizeCourse(data);
  const out = { ok: false, reason: '', timeMs: 0, seconds: 0, falls: 0, checkpoints: 0, total: 0, routeIndex: 0, routeTotal: 0, pos: null, jumps: 0, mantles: 0, pads: 0, maxSpeed: 0, longest: 0, highest: 0, legs: [] };
  if (!course) { out.reason = 'no jump block'; return out; }
  if (course.route.length < 2) { out.reason = 'jump.route needs two or more points'; return out; }
  const col = opt.col || buildCollision(data);
  const world = col.world;
  const speedScale = Number.isFinite(opt.speedScale) && opt.speedScale > 0 ? opt.speedScale : jumpSpeedScale();
  const maxTicks = Math.round((opt.maxSeconds > 0 ? opt.maxSeconds : 240) / TICK_DT);
  const maxFalls = Number.isFinite(opt.maxFalls) ? Math.max(0, opt.maxFalls) : 0;

  const counts = { jump: 0, mantle: 0, pad: 0 };
  const bus = { emit(evt) { if (evt === 'player:jump') counts.jump++; else if (evt === 'player:mantle') counts.mantle++; else if (evt === 'player:pad') counts.pad++; }, on() { return () => {}; } };
  const input = {
    enabled: true,
    state: { forward: false, back: false, left: false, right: false, jump: false, walk: false, crouch: false, aim: false },
    consumeLook: () => ({ dx: 0, dy: 0 }),
    setEmoteLock() {}
  };
  const player = createLocalPlayer({ bus, input, getWorld: () => world });
  player.setSpeedScale(speedScale);
  player.spawn(course.start);
  const run = createCourseRun(course);
  const pilot = createAutopilot(course, () => world);
  out.total = run.total;
  out.routeTotal = course.route.length;

  let t = 0, legAt = 0, lastIndex = pilot.index;
  let air = null;   // 뛰어오른 자리 { x, y, z, pads, mantles } (땅을 떠난 동안)
  for (let tick = 0; tick < maxTicks; tick++) {
    t += TICK_DT;
    if (world.movers && !world.movers.empty) stepMovers(world, t);
    const cmd = pilot.step(player.state);
    player.state.yaw = cmd.yaw;
    input.state.forward = cmd.forward;
    input.state.jump = cmd.jump;
    const wasGround = player.state.onGround;
    const from = wasGround ? player.state.pos.slice() : null;
    const padsBefore = counts.pad, mantlesBefore = counts.mantle;
    player.tick(TICK_DT);
    const st = player.state;
    if (wasGround && !st.onGround) air = { x: from[0], y: from[1], z: from[2], pads: padsBefore, mantles: mantlesBefore };
    else if (!wasGround && st.onGround && air) {
      if (counts.pad === air.pads && counts.mantle === air.mantles) {
        out.longest = Math.max(out.longest, Math.hypot(st.pos[0] - air.x, st.pos[2] - air.z));
        out.highest = Math.max(out.highest, st.pos[1] - air.y);
      }
      air = null;
    }
    const sp = Math.hypot(st.vel[0], st.vel[2]);
    if (sp > out.maxSpeed) out.maxSpeed = sp;
    if (pilot.index !== lastIndex) {
      out.legs.push(Math.round((t - legAt) * 100) / 100);
      legAt = t; lastIndex = pilot.index;
    }
    let done = false;
    for (const ev of run.update(st.pos, st.onGround, TICK_DT * 1000)) {
      if (ev.type === 'fall') {
        out.falls = ev.falls;
        if (out.falls > maxFalls) { out.reason = `fell on the way to route[${pilot.index}] (${fmt(course.route[Math.min(pilot.index, course.route.length - 1)])}) from near ${fmt(course.route[Math.max(0, pilot.index - 1)])}`; done = true; break; }
        player.spawn(ev.spawn);
        player.setSpeedScale(speedScale);
        air = null;
        pilot.resync(player.state.pos);
        lastIndex = pilot.index; legAt = t;
      } else if (ev.type === 'finish') {
        out.ok = out.falls === 0;
        out.timeMs = ev.timeMs;
        if (!out.ok) out.reason = `finished after ${out.falls} fall(s)`;
        done = true;
      }
    }
    if (done) break;
  }
  if (!run.finished && !out.reason) out.reason = `did not finish in ${Math.round(maxTicks * TICK_DT)} s; stopped before route[${pilot.index}] (${pilot.index < course.route.length ? fmt(course.route[pilot.index]) : 'end'})`;
  out.seconds = Math.round(out.timeMs / 10) / 100;
  out.checkpoints = run.checkpoint + 1;
  out.routeIndex = pilot.index;
  out.pos = player.state.pos.map((v) => Math.round(v * 100) / 100);
  out.jumps = counts.jump; out.mantles = counts.mantle; out.pads = counts.pad;
  out.maxSpeed = Math.round(out.maxSpeed * 100) / 100;
  out.longest = Math.round(out.longest * 100) / 100;
  out.highest = Math.round(out.highest * 100) / 100;
  player.dispose();
  return out;
}

const fmt = (p) => `${Math.round(p.x * 100) / 100}, ${Math.round(p.y * 100) / 100}, ${Math.round(p.z * 100) / 100}`;

/** 걷는 속도(배율 적용)로 평지에서 뛰어 건너는 거리(m, 몸 가운데 기준). 문서·검사 출력용 */
export function flatJumpReach(speedScale = jumpSpeedScale()) {
  const g = Math.abs(PLAYER.GRAVITY);
  return Math.round(PLAYER.WALK * speedScale * ((2 * PLAYER.JUMP_V) / g) * 100) / 100;
}
