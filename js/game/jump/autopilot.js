/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵 자동 주행(순수 모듈). 코스의 route(차례로 서는 자리)를 따라 사람과 같은 입력(보는 방향·앞·뛰기)만 내어
 *          코스를 끝까지 갈 수 있는지 확인한다. 맵 검사기·시험(node)과 QA(브라우저)가 같은 조종기를 쓴다.
 */
/**
 *   const pilot = createAutopilot(course, () => world);
 *   const cmd = pilot.step(player.state);     // { yaw, forward, jump, idle }
 *   player.state.yaw = cmd.yaw; input.state.forward = cmd.forward; input.state.jump = cmd.jump;
 *   pilot.resync(player.state.pos);           // 체크포인트로 되돌아간 뒤: 그 자리에서 가장 가까운 route 점부터 다시 간다
 *
 * 조종 규칙(사람이 하는 그대로):
 *   - 땅: 다음 자리를 보고 달린다. 발밑이 곧 끊기면(가장자리) 뛰고, 바로 앞이 걸어서 못 넘는 턱이면 뛴다(0.5~2 m 턱은 플레이어 코드가 오른다).
 *     자리에 닿았는데 다음 방향이 크게 꺾이면 멈췄다가 간다(좁은 발판에서 옆으로 미끄러져 떨어지지 않게).
 *   - 공중: 지금 속도로 떨어질 자리를 셈해, 다음 자리에서 벗어나는 쪽의 반대로 민다(넘치면 뒤로, 옆으로 흐르면 그 반대로).
 *     모자라는 쪽은 공중에서 더 빨라질 수 없으니 그대로 둔다 — 못 닿으면 코스가 잘못된 것이다.
 *   - 발판(pad) 점은 날아오르면 지난 것으로 친다.
 */
import { PLAYER } from '../../core/consts.js';
import { getGroundY, overlapsCapsule } from '../../engine/physics.js';

const ARRIVE = 0.45;        // 이 거리 안에 내려서면 그 자리에 닿은 것으로 친다(m)
const ARRIVE_Y = 0.4;
const EDGE_LEAD = 0.2;      // 이만큼 더 가면 발밑이 끊기는가(m). 몸은 가장자리 밖 0.34 m까지 걸치므로 거의 끝에서 뛴다
const WALL_LEAD = 0.5;      // 이 앞에 턱이 있으면 뛴다(m)
const TURN_SETTLE = 0.6;    // 닿은 자리에서 다음 방향이 이보다(rad) 꺾이면 멈췄다가 간다
const AIR_DEADBAND = 0.18;  // 떨어질 자리의 오차가 이 안이면 공중에서 밀지 않는다(m)
const G = Math.abs(PLAYER.GRAVITY);
const R = PLAYER.RADIUS;

const yawToward = (ux, uz) => Math.atan2(-ux, -uz);   // 전방 = (-sin yaw, -cos yaw)

export function createAutopilot(course, getWorld) {
  const route = course.route;
  let i = Math.min(1, route.length);   // route[0]은 출발 자리다
  let settle = false;
  const cmd = { yaw: 0, forward: false, jump: false, idle: false };

  /** 지금 자리에서 가장 가까운(같은 높이의) route 점 다음부터 간다 */
  function resync(pos) {
    let best = 0, bd = Infinity;
    for (let k = 0; k < route.length; k++) {
      const d = Math.hypot(route[k].x - pos[0], route[k].z - pos[2]) + Math.abs(route[k].y - pos[1]) * 2;
      if (d < bd) { bd = d; best = k; }
    }
    i = Math.min(route.length, best + 1);
    settle = false;
  }

  function step(state) {
    const world = getWorld();
    const p = state.pos, v = state.vel;
    cmd.forward = false; cmd.jump = false; cmd.idle = false; cmd.yaw = state.yaw;
    if (!world || i >= route.length) { cmd.idle = true; return cmd; }
    let tgt = route[i];
    let dx = tgt.x - p[0], dz = tgt.z - p[2];
    let dist = Math.hypot(dx, dz);
    // 닿았는가: 그 자리에 내려섰거나, 발판 점이면 날아올랐다
    const launched = tgt.pad && !state.onGround && v[1] > PLAYER.JUMP_V + 0.5;
    if (launched || (state.onGround && dist < ARRIVE && Math.abs(tgt.y - p[1]) < ARRIVE_Y)) {
      i++;
      if (i >= route.length) { cmd.idle = true; return cmd; }
      tgt = route[i];
      dx = tgt.x - p[0]; dz = tgt.z - p[2];
      dist = Math.hypot(dx, dz);
      const sp = Math.hypot(v[0], v[2]);
      if (state.onGround && sp > 1.5 && dist > 1e-3) {
        const cos = (v[0] * dx + v[2] * dz) / (sp * dist);
        if (cos < Math.cos(TURN_SETTLE)) settle = true;
      }
    }
    if (dist < 1e-4) return cmd;
    const ux = dx / dist, uz = dz / dist;
    const dy = tgt.y - p[1];

    if (state.onGround) {
      if (settle) {
        if (Math.hypot(v[0], v[2]) > 0.6) return cmd;   // 입력 없이 멈춘다
        settle = false;
      }
      cmd.yaw = yawToward(ux, uz);
      cmd.forward = true;
      const feet = p[1];
      const ahead = getGroundY(world, p[0] + ux * EDGE_LEAD, p[2] + uz * EDGE_LEAD, feet + 0.05, R - 0.01);
      const edge = ahead < feet - PLAYER.STEP - 0.01;
      // 바로 앞이 걸어서 못 넘는 턱이다(더 높은 발판의 옆면이나 길 위의 허들): 뛰면 넘거나, 0.5~2 m 턱이면 플레이어 코드가 오른다
      const wall = dist > WALL_LEAD && overlapsCapsule(world, p[0] + ux * WALL_LEAD, feet + PLAYER.STEP + 0.02, p[2] + uz * WALL_LEAD, R - 0.05, 1.0);
      // 바로 아래로 내려서는 자리(낮고 가까움)는 뛰지 않고 걸어 내려간다
      const dropOnly = edge && dy < -0.3 && dist < 1.6;
      cmd.jump = (edge && !dropOnly) || wall;
      return cmd;
    }

    // 공중: 다음 자리 높이에 닿을 때까지의 시간과 그때의 자리
    const h = p[1] - tgt.y;
    const disc = v[1] * v[1] + 2 * G * h;
    const t = disc > 0 ? (v[1] + Math.sqrt(disc)) / G : Math.max(0, v[1] / G);
    const ex = p[0] + v[0] * t - tgt.x, ez = p[2] + v[2] * t - tgt.z;   // 떨어질 자리 − 다음 자리
    const along = ex * ux + ez * uz;                                   // + 넘침, − 모자람
    const lx = ex - along * ux, lz = ez - along * uz;                   // 옆으로 벗어난 만큼
    // 넘침과 옆 흐름만 민다(모자람은 공중에서 못 채운다)
    let wx = -lx, wz = -lz;
    if (along > 0) { wx -= along * ux; wz -= along * uz; }
    const wl = Math.hypot(wx, wz);
    if (wl > AIR_DEADBAND) {
      cmd.yaw = yawToward(wx / wl, wz / wl);
      cmd.forward = true;
    } else if (along < -AIR_DEADBAND) {
      cmd.yaw = yawToward(ux, uz);
      cmd.forward = true;
    }
    return cmd;
  }

  return {
    step, resync,
    get index() { return i; },
    get done() { return i >= route.length; },
    reset() { i = Math.min(1, route.length); settle = false; }
  };
}
