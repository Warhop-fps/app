/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 몸의 절차 걸음(순수 수학). 쉬는 자세의 엉덩이·무릎·발목 위치만 받아 8방향 걷기·뛰기·뒷걸음·옆걸음·앉아 걷기와
 *          서 있기(숨쉬기·무게 옮기기·제자리에서 돌 때 발 옮기기)의 골반·발·무릎 위치를 계산한다. three.js 없이 node에서 시험한다.
 */
/*
 *   const rig = gaitRig({ hipR, hipL, kneeR, kneeL, ankleR, ankleL, pelvis }, { toe, heel })   // 몸 공간 [x, y, z](발바닥 원점, 정면 -Z)
 *   const g = new Gait(rig, { crouchDrop, crouchBack })
 *   g.update(dt, dx, dz, dyaw, crouch)   // 이번 갱신에 몸이 간 거리(몸 공간)·돈 각도(Y축, three.js 방향: + = 왼쪽으로)·앉기 0..1
 *   g.pelvis → { x, y, z, yaw, pitch, roll }   골반(Body 뼈 피벗)의 몸 공간 위치와 쉬는 회전 위에 얹을 회전(YXZ 오일러)
 *   g.feet[0 = 오른발, 1 = 왼발] → { hip, knee, ankle: [x, y, z], pitch(+ = 발끝 위), yaw, contact(1 = 디딤) }
 *   g.chest → { pitch, yaw }   가슴 목표에 더할 앞뒤 기울기(- = 앞으로. 뛸 때 조금 숙이고 서 있으면 숨쉰다)·골반과 반대로 도는 어깨 비틀림
 *   g.steady → [x, y, z]  총 든 손 목표에서 뺄 골반 흔들림 몫(총이 몸통만큼 출렁이지 않게)
 *
 * 걸음 모형
 *   - 시계 phase(주기 수)는 간 거리 / 한 주기 거리로 흐른다. 오른발은 phase 0, 왼발은 0.5에서 디디고 주기의 β만큼 디딘다.
 *   - 디딘 발은 땅에 고정한다: 몸이 dx·dz만큼 가고 dyaw만큼 돌면 몸 공간에서 정확히 반대로 옮긴다(미끄러지지 않는다).
 *   - 든 발은 든 자리에서 다음 디딤 자리(가운데 + 진행 방향 × 디딤 폭 / 2)로 간다. 디딤 자리는 지금 속도로 매번 다시 구한다.
 *   - 발은 뒤꿈치 → 발바닥 → 발끝으로 구른다(뒷걸음은 거꾸로). 구르는 동안에도 땅에 닿은 점(뒤꿈치·발끝)은 움직이지 않는다.
 *   - 옆걸음: 두 발이 디딘 동안 지나는 가로 범위를 겹치지 않게 벌린다. 발은 모였다 벌어질 뿐 엇갈리지 않는다.
 *   - 대각선: 골반을 진행 방향 쪽으로 최대 약 30° 돌리고(상체는 조준을 따른다) 남은 방향으로 걷는다.
 *   - 무릎은 늘 앞(발끝 쪽, 조금 바깥)으로 굽히고 다 펴지 않는다(KNEE_MIN 약 9°).
 *   - 골반 높이는 디딘 다리가 정한다(거꾸로 선 진자): 쉬는 자세 높이를 넘지 않고, 디딘 다리가 디딤 진행에 맞는 무릎 굽힘으로 닿는 높이보다
 *     높지 않다. 걷기는 거의 편 다리로 뒤꿈치를 디디고 받아 내며 15°쯤 굽었다가 디딤 가운데서 다시 펴 그 위를 넘는다(두 발 디딤에서 낮다).
 *     뛰기는 20°쯤 굽혀 디디고 디딤 가운데서 40° 넘게 굽는다. 든 다리 무릎(걷기 약 60°)은 발 높이에서 저절로 나온다.
 *   - 멈추면 남은 걸음으로 서 있는 자세 자리에 발을 옮기고 시계를 멈춘다. 서서 몸만 돌면 발은 두었다가 많이 틀어지면 옮겨 딛는다.
 */

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const wrapA = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);
/** 부드러운 최소·최대(k = 섞는 폭) */
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
/** 시간 상수 tau로 다가가는 비율 */
const follow = (h, tau) => 1 - Math.exp(-h / tau);

/** 발 인덱스: 0 = 오른발(+X), 1 = 왼발 */
const SIDE = Object.freeze([1, -1]);
/** 디디는 위상: 오른발 0, 왼발 반 주기 뒤 */
const OFFSET = Object.freeze([0, 0.5]);
/** 한 번에 흘리는 최대 시간(s). 이보다 긴 갱신(먼 대원 LOD 등)은 잘라 여러 번 돈다 */
const SUBSTEP = 1 / 30;
/** 이보다 오래 멈췄다 오면(창을 내렸다 올림 등) 이어 걷지 않고 서 있는 자세로 다시 시작한다 */
const MAX_GAP = 0.5;
/** 대각선에서 골반을 진행 방향으로 돌리는 최대 각(라디안) */
const HEAD_MAX = 0.52;
/** 서 있을 때 골반을 조준 쪽에서 오른쪽으로 트는 각(총 든 자세. 가슴의 STANCE_TWIST와 같은 쪽) */
const IDLE_HEAD = -0.12;
/** 디딘 다리 무릎의 가장 작은 굽힘(라디안, 약 9°): 다리를 완전히 펴 무릎이 튀거나 뒤로 꺾이지 않게 */
const KNEE_MIN = 0.16;
/** 골반 높이가 움직이는 최대 빠르기(m/s, 다리 0.906 m 기준) */
const Y_RATE = 0.9;
/** 디딘 발이 골반 방향에서 틀어질 수 있는 최대 각(넘으면 발이 그 자리에서 돈다) */
const TWIST_MAX = 1.0;

/** 걸음 값(다리 0.906 m 몸 기준. rig.k배 한다) */
const G = Object.freeze({
  walkStep: [0.30, 0.22],      // 걷기 한 걸음 = a·k + b·속도
  runStep: [0.62, 0.21],
  crouchStep: [0.30, 0.16],
  runFrom: 1.9, runTo: 3.6,    // 이 속도(m/s·k) 사이에서 걷기 → 뛰기로 바뀐다
  duty: [0.6, 0.27, 0.24],     // 디딤 비율 β: 걷기, 뛰기, 아주 빠른 뛰기
  dutySide: [0.54, 0.19],      // 옆걸음의 β(느림 → 빠름. 빠르면 짧게 디디고 뜬다)
  crouchDuty: [0.62, 0.45],    // 앉아 걷기의 β(앞뒤, 옆)
  reachFwd: [0.78, 0.86],      // 디딘 발이 한 번 디딤에 몸 기준으로 지나는 최대 거리(앞으로 걷기, 뛰기)
  reachBack: 0.62,             // 뒷걸음(짧은 걸음)
  reachSide: [0.30, 0.25],     // 옆걸음(한 발이 지나는 가로 범위)
  crouchReach: [0.9, 0.75, 0.55],
  width: [0.095, 0.075, 0.13], // 발 사이 반 너비(걷기, 뛰기, 앉아 걷기)
  gap: 0.12,                   // 옆걸음에서 두 발 사이에 남길 최소 틈(디딘 발끼리)
  gapMin: 0.11,                // 든 발이 다른 발 옆을 지날 때 남길 최소 틈(발목 사이, 군화 너비)
  lift: [0.075, 0.17, 0.06],   // 든 발바닥이 땅에서 뜨는 높이(걷기, 뛰기, 앉아 걷기)
  toeOut: [0.1, 0.05],         // 발끝을 바깥으로(걷기, 뛰기)
  heelStrike: [0.28, 0.1],     // 디딜 때 발끝을 드는 각(걷기 = 뒤꿈치 디딤, 뛰기 = 발 가운데)
  toeOff: [0.55, 0.75],        // 뗄 때 뒤꿈치를 드는 각
  toeStrike: [0.3, 0.45],      // 뒷걸음: 발끝으로 디딜 때 각
  heelLift: [0.22, 0.3],       // 뒷걸음: 뗄 때 발끝을 드는 각
  minCadence: 0.8,             // 주기/s 하한(아주 느리면 걸음을 작게)
  settleRate: 1.6,             // 서면서 발을 고쳐 딛는 빠르기(주기/s)
  settleDuty: 0.62
});

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * 쉬는 자세 치수 → 걸음 틀. j = { hipR, hipL, kneeR, kneeL, ankleR, ankleL, pelvis }(몸 공간, ankle = 발 뼈 = 발목),
 * foot = { toe: 발목 → 발끝 앞 거리, heel: 발목 → 뒤꿈치 뒤 거리 }(없으면 다리 길이 비율)
 */
export function gaitRig(j, foot = {}) {
  const thigh = (dist3(j.hipR, j.kneeR) + dist3(j.hipL, j.kneeL)) / 2;
  const shin = (dist3(j.kneeR, j.ankleR) + dist3(j.kneeL, j.ankleL)) / 2;
  const L = thigh + shin;
  return Object.freeze({
    thigh, shin, L, k: L / 0.906,
    pelvis: Object.freeze([j.pelvis[0], j.pelvis[1], j.pelvis[2]]),
    hipOff: Object.freeze([Object.freeze(sub3(j.hipR, j.pelvis)), Object.freeze(sub3(j.hipL, j.pelvis))]),
    ankleY: (j.ankleR[1] + j.ankleL[1]) / 2,
    standZ: (j.ankleR[2] + j.ankleL[2]) / 2,
    toe: foot.toe > 0 ? foot.toe : 0.23 * L,
    heel: foot.heel > 0 ? foot.heel : 0.066 * L
  });
}

function footState() {
  return {
    px: 0, pz: 0, yaw: 0,            // 디딘 자리(발을 평평히 놓았을 때 발목 바로 아래 땅) · 발 방향(몸 공간)
    swing: false, s: 0, s0: 0, skip: false,
    fx: 0, fy: 0, fz: 0, fPitch: 0, fYaw: 0,      // 든 순간의 발목·발 각
    tx: 0, tz: 0, tYaw: 0, tPitch: 0, offPitch: 0, // 다음 디딤 자리·각, 뗄 때 각
    pitch: 0, rock: 0, load: 1, contact: 1, sigma: 0.5,
    lead: 0,                          // 디딜 때까지 남은 시간(s) 동안 몸이 갈 거리를 도착점에 더했다(도착점은 땅에 고정)
    hip: [0, 0, 0], knee: [0, 0, 0], ankle: [0, 0, 0], reach: 0
  };
}

/** (0, 0, lz)를 Y축으로 yaw 돌린 x·z를 더한다 */
function yawOff(yaw, lz, out, x, z) { out[0] = x + lz * Math.sin(yaw); out[2] = z + lz * Math.cos(yaw); return out; }

export class Gait {
  constructor(rig, opt = {}) {
    this.rig = rig;
    this.crouchDrop = opt.crouchDrop ?? 0.43;
    this.crouchBack = opt.crouchBack ?? 0.11;
    this.feet = [footState(), footState()];
    this.pelvis = { x: rig.pelvis[0], y: rig.pelvis[1], z: rig.pelvis[2], yaw: 0, pitch: 0, roll: 0 };
    this.chest = { pitch: 0, yaw: 0 };
    this.yAvg = null;
    this.steady = [0, 0, 0];
    this.tmp = [0, 0, 0];
    this.t = 0;
    this.reset();
  }

  /** 서 있는 자세로(부활·순간이동·처음) */
  reset(crouch = 0) {
    this.phase = 0; this.clock = false; this.settling = false; this.moving = false;
    this.vx = 0; this.vz = 0; this.speed = 0; this.dirX = 0; this.dirZ = -1;
    this.moveW = 0; this.runK = 0; this.crouch = crouch;
    this.heading = IDLE_HEAD; this.freq = 0; this.beta = G.settleDuty; this.excursion = 0;
    this.supX = 0; this.supZ = 0; this.yAvg = null; this.yLast = null;
    this.feet.forEach((F, i) => {
      this.idleSpot(i, crouch, this.tmp);
      F.px = this.tmp[0]; F.pz = this.tmp[2]; F.yaw = this.tmp[1];
      F.swing = false; F.skip = false; F.s = 0; F.s0 = 0; F.pitch = 0; F.rock = 0; F.load = 1; F.contact = 1; F.sigma = 0.5;
    });
    this.plan(0);
    this.pose(0);
  }

  /** 서 있는 자세의 발 자리 → out = [x, yaw, z]. 왼발이 조금 앞, 오른발이 뒤로 발끝을 바깥으로(오른손잡이 총 자세) */
  idleSpot(i, ck, out) {
    const r = this.rig, k = r.k;
    out[0] = r.pelvis[0] + SIDE[i] * (i ? lerp(0.125, 0.14, ck) : lerp(0.135, 0.16, ck)) * k;
    out[2] = r.standZ + (i ? lerp(-0.055, -0.13, ck) : lerp(0.045, 0.01, ck)) * k;
    out[1] = i ? lerp(-0.05, -0.05, ck) : lerp(-0.27, -0.28, ck);
    return out;
  }

  /**
   * 한 번 갱신. dt = 지난 갱신부터 시간(s), dx·dz = 그동안 몸이 간 거리(몸 공간), dyaw = 돈 각, crouch = 앉기 0..1.
   * dt가 0이면 지금 상태 그대로 자세만 다시 계산한다(초상처럼 멈춘 그림).
   */
  update(dt, dx = 0, dz = 0, dyaw = 0, crouch = 0) {
    this.crouch = clamp(+crouch || 0, 0, 1);
    if (!(dt > 0)) { this.plan(0); this.pose(0); return; }
    if (dt > MAX_GAP || dx * dx + dz * dz > 4) { this.reset(this.crouch); return; }
    const n = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-6));
    for (let i = 0; i < n; i++) this.integrate(dt / n, dx / n, dz / n, dyaw / n);
    this.pose(dt);
  }

  /** 디딘 발을 땅에 붙인 채 몸을 옮기고, 속도를 거르고, 시계와 발 상태를 넘긴다 */
  integrate(h, dx, dz, dyaw) {
    this.t += h;
    // 땅에 붙은 점: 몸이 돈 만큼 반대로 돌리고 간 만큼 반대로 민다(몸 공간에서 땅에 고정).
    // 디딘 발, 그리고 든 발의 출발점·도착점이 그렇다(그래서 발이 땅을 떠나고 닿는 순간 땅에 대해 멈춰 있다)
    const c = Math.cos(dyaw), s = Math.sin(dyaw);
    for (const F of this.feet) {
      let x, z;
      if (F.swing) {
        x = F.fx; z = F.fz;
        F.fx = x * c - z * s - dx; F.fz = x * s + z * c - dz; F.fYaw = wrapA(F.fYaw - dyaw);
        x = F.tx; z = F.tz;
        F.tx = x * c - z * s - dx; F.tz = x * s + z * c - dz; F.tYaw = wrapA(F.tYaw - dyaw);
        continue;
      }
      x = F.px; z = F.pz;
      F.px = x * c - z * s - dx;
      F.pz = x * s + z * c - dz;
      F.yaw = wrapA(F.yaw - dyaw);
      // 몸이 확 돌면(조준을 휙 돌림) 디딘 발은 앞꿈치로 돈다: 골반 방향에서 너무 틀어지지 않게
      const tw = wrapA(F.yaw - this.heading);
      if (Math.abs(tw) > TWIST_MAX) F.yaw = wrapA(this.heading + Math.sign(tw) * TWIST_MAX);
    }
    // 속도 거르기(남의 대원은 보간 위치에서 나온 값이라 흔들린다)
    const kv = follow(h, 0.09);
    this.vx += (dx / h - this.vx) * kv; this.vz += (dz / h - this.vz) * kv;
    this.speed = Math.hypot(this.vx, this.vz);
    if (this.speed > 0.05) { this.dirX = this.vx / this.speed; this.dirZ = this.vz / this.speed; }
    const k = this.rig.k;
    const was = this.moving;
    if (this.moving) { if (this.speed < 0.12 * k) this.moving = false; }
    else if (this.speed > 0.25 * k) this.moving = true;
    this.moveW += ((this.moving ? 1 : 0) - this.moveW) * follow(h, 0.18);
    if (was && !this.moving) this.settling = true;
    if (!this.moving && !this.settling && this.farFromIdle(0.16 * k, 0.6)) this.settling = true;

    this.plan(h);
    // 시계
    const ticking = this.moving || this.settling;
    if (ticking && !this.clock) this.startClock();
    this.clock = ticking;
    if (this.clock) this.phase += this.freq * h;
    this.stepFeet(h);
    if (this.settling && !this.moving && !this.feet[0].swing && !this.feet[1].swing && !this.farFromIdle(0.045 * k, 0.16)) {
      this.settling = false;
      this.clock = false;
    }
    const rockTo = this.clock ? 1 : 0, kr = follow(h, 0.1);
    for (const F of this.feet) F.rock += (rockTo - F.rock) * kr;
  }

  /** 서 있는 자세 자리에서 발이 pos(m)·yaw(라디안)보다 멀리 있나 */
  farFromIdle(pos, yaw) {
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i], t = this.idleSpot(i, this.crouch, this.tmp);
      if (Math.hypot(F.px - t[0], F.pz - t[2]) > pos || Math.abs(wrapA(F.yaw - t[1])) > yaw) return true;
    }
    return false;
  }

  /** 시계를 새로 돌릴 때: 먼저 떼야 할 발(진행 방향 반대쪽에 있는 발, 서며 고칠 때는 더 틀어진 발)이 바로 들리게 위상을 맞춘다 */
  startClock() {
    let lead = 0;
    if (this.moving) {
      const d0 = this.feet[0].px * this.dirX + this.feet[0].pz * this.dirZ, d1 = this.feet[1].px * this.dirX + this.feet[1].pz * this.dirZ;
      lead = d1 < d0 ? 1 : 0;
      if (Math.abs(this.dirX) > 0.7) lead = this.dirX > 0 ? 0 : 1;   // 옆걸음은 가는 쪽 발이 먼저
    } else {
      const e = [0, 1].map((i) => { const F = this.feet[i], t = this.idleSpot(i, this.crouch, this.tmp); return Math.hypot(F.px - t[0], F.pz - t[2]) + 0.15 * Math.abs(wrapA(F.yaw - t[1])); });
      lead = e[1] > e[0] ? 1 : 0;
    }
    this.phase = Math.floor(this.phase) + OFFSET[lead] + this.beta + 1e-4;
    for (const F of this.feet) F.skip = false;
  }

  /**
   * 이번 속도·방향·앉기로 걸음 값을 정한다: 주기 빠르기 freq, 디딤 비율 beta, 디딤 폭, 골반 방향, 발마다 다음 디딤 자리.
   */
  plan(h) {
    const r = this.rig, k = r.k, ck = this.crouch, v = this.moving ? this.speed : 0;
    const runK = sstep(G.runFrom * k, G.runTo * k, v) * (1 - ck);
    this.runK = runK;
    const dX = this.dirX, dZ = this.dirZ;
    // 골반 방향: 움직이면 대각선 쪽으로, 서 있으면 총 자세로 조금 오른쪽 + 발이 틀어진 만큼(제자리에서 돌 때 하체가 늦게 따라온다)
    const aMove = Math.atan2(-dX, -dZ);
    let twist = 0;
    for (let i = 0; i < 2; i++) twist += wrapA(this.feet[i].yaw - this.idleSpot(i, ck, this.tmp)[1]) / 2;
    const idleHead = IDLE_HEAD + clamp(0.65 * twist, -0.6, 0.6);
    const moveHead = HEAD_MAX * Math.sin(2 * aMove) * (1 - 0.5 * ck);
    const headTo = lerp(idleHead, moveHead, this.moveW);
    this.heading = h > 0 ? this.heading + wrapA(headTo - this.heading) * follow(h, 0.16) : headTo;
    const hc = Math.cos(this.heading), hs = Math.sin(this.heading);
    // 골반 틀에서 본 진행 방향(R_y(-heading))
    const px = dX * hc - dZ * hs, pz = dX * hs + dZ * hc;
    const side = Math.abs(px), fwd = -pz;
    this.dirPX = px; this.dirPZ = pz;

    if (!this.moving) {
      // 서며 발 고치기: 서 있는 자세 자리로 천천히 한 걸음씩
      this.freq = G.settleRate; this.beta = G.settleDuty; this.excursion = 0;
      this.lift = 0.05 * k;
      for (let i = 0; i < 2; i++) {
        const F = this.feet[i], t = this.idleSpot(i, ck, this.tmp);
        this.aim(F, h, t[0], t[2], t[1]);
        F.lead = 0;
        F.tPitch = 0; F.offPitch = -0.12;
      }
      this.sig1 = 0.12; this.sig2 = 0.6;
      return;
    }
    // 디딤 비율
    const dutyRun = lerp(G.duty[1], G.duty[2], sstep(3.8 * k, 5.4 * k, v));
    const dutyFB = lerp(G.duty[0], dutyRun, runK);
    const dutySide = lerp(G.dutySide[0], G.dutySide[1], sstep(0.6 * k, 3.4 * k, v));
    let beta = lerp(dutyFB, dutySide, side * side);
    beta = lerp(beta, lerp(G.crouchDuty[0], G.crouchDuty[1], side * side), ck);
    // 좋아하는 걸음 길이 → 주기 빠르기, 그리고 디딘 발이 닿을 수 있는 거리로 막는다
    let step = lerp(G.walkStep[0] * k + G.walkStep[1] * v, G.runStep[0] * k + G.runStep[1] * v, runK);
    step = lerp(step, G.crouchStep[0] * k + G.crouchStep[1] * v, ck);
    let freq = Math.max(G.minCadence, v / (2 * step));
    const eFwd = lerp(lerp(G.reachFwd[0], G.reachFwd[1], runK), G.crouchReach[0], ck) * k;
    const eBack = lerp(G.reachBack, G.crouchReach[1], ck) * k;
    const eSide = lerp(lerp(G.reachSide[0], G.reachSide[1], runK), G.crouchReach[2], ck) * k;
    const eAlong = fwd >= 0 ? eFwd : eBack;
    const eMax = 1 / Math.sqrt((side / eSide) ** 2 + (fwd / eAlong) ** 2 + 1e-9);
    freq = Math.max(freq, (beta * v) / eMax);
    const e = (beta * v) / freq;
    this.freq = freq; this.beta = beta; this.excursion = e;
    // 발 가운데: 옆으로 가면 두 발의 가로 범위가 겹치지 않게 벌린다.
    // 앞뒤로는 몸 뒤쪽에 둔다(앞·뒷걸음 모두): 뒤에서는 발뒤꿈치가 들려 발목이 높으니 다리가 더 멀리 닿는다
    const w0 = lerp(lerp(G.width[0], G.width[1], runK), G.width[2], ck) * k;
    const W = smax(w0, (e * side) / 2 + (G.gap * k) / 2, 0.04 * k);
    const behind = (0.02 + 0.12 * runK) * k * (1 - ck) * Math.abs(fwd);
    this.lift = lerp(lerp(G.lift[0], G.lift[1], runK), G.lift[2], ck) * k * (0.45 + 0.55 * sstep(0.2 * k, 1.2 * k, v)) * (1 - 0.45 * side * side);
    const toeOut = lerp(G.toeOut[0], G.toeOut[1], runK);
    const zN = r.standZ - r.pelvis[2] + lerp(0, -0.06 * k, ck) + behind;
    const tSwing = (1 - beta) / freq;
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i];
      // 골반 틀의 디딤 자리 → 몸 공간(골반 피벗 둘레로 heading만큼). 디딜 때까지 몸이 갈 거리만큼 앞에 둔다(땅에 고정한 점)
      const cx = SIDE[i] * W + (px * e) / 2, cz = zN + (pz * e) / 2;
      const lead = F.lead = (F.swing ? (1 - F.s) * (1 - F.s0) : 1) * tSwing;
      this.aim(F, h, r.pelvis[0] + cx * hc + cz * hs + this.vx * lead, r.pelvis[2] - cx * hs + cz * hc + this.vz * lead, this.heading - SIDE[i] * toeOut);
    }
    // 발 구르기: 앞으로 가면 뒤꿈치 → 발끝, 뒤로 가면 발끝 → 뒤꿈치. 옆으로는 거의 평평하게
    const m = fwd;
    const sc = 1 - 0.5 * ck;
    const land = m >= 0 ? m * lerp(G.heelStrike[0], G.heelStrike[1], runK) : m * lerp(G.toeStrike[0], G.toeStrike[1], runK);
    const off = m >= 0 ? -m * lerp(G.toeOff[0], G.toeOff[1], runK) : -m * lerp(G.heelLift[0], G.heelLift[1], runK);
    for (const F of this.feet) { F.tPitch = land * sc; F.offPitch = off * sc; }
    // 구르는 시간: 디딤이 짧아도(뛰기) 뒤꿈치·발끝이 한 프레임에 내리꽂히지 않게 최소 시간을 둔다
    const tStance = beta / freq;
    this.sig1 = clamp(Math.max(lerp(0.14, 0.1, runK), 0.05 / tStance), 0, 0.45);
    this.sig2 = clamp(Math.min(lerp(0.55, 0.3, runK), 1 - 0.07 / tStance), 0.2, 0.9);
  }

  /** 다음 디딤 자리. 든 발은 0.07초에 걸쳐 따라가게 해서(방향을 확 바꿔도) 공중의 발이 튀지 않는다 */
  aim(F, h, x, z, yaw) {
    if (!F.swing || !(h > 0)) { F.tx = x; F.tz = z; F.tYaw = yaw; return; }
    const kt = follow(h, 0.07);
    F.tx += (x - F.tx) * kt; F.tz += (z - F.tz) * kt; F.tYaw += wrapA(yaw - F.tYaw) * kt;
  }

  /** 발마다 디딤 ↔ 듦을 넘긴다(시계의 창을 따르되 든 발은 끝까지 간다) */
  stepFeet(h) {
    const beta = this.beta;
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i];
      const u = frac(this.phase - OFFSET[i]);
      const inStance = !this.clock || u < beta;
      if (F.swing) {
        const raw = inStance ? 1 : (u - beta) / (1 - beta);
        const want = clamp((raw - F.s0) / Math.max(1e-3, 1 - F.s0), 0, 1);
        // 창이 갑자기 넘어가도(걸음 값이 바뀜) 0.08초보다 빨리 내리꽂지 않는다
        F.s = Math.max(F.s, Math.min(want, F.s + h / 0.08));
        if (F.s >= 1) this.touchDown(F);
        continue;
      }
      if (inStance) { F.skip = false; continue; }
      const prog = (u - beta) / (1 - beta);
      const want = this.moving || (this.settling && this.needsStep(i));
      if (!F.skip) {
        if (want) this.liftOff(F, prog); else F.skip = true;
      } else if (want && prog < 0.45) this.liftOff(F, prog);
    }
  }

  /** 서며 고칠 때 이 발을 옮겨야 하나 */
  needsStep(i) {
    const F = this.feet[i], t = this.idleSpot(i, this.crouch, this.tmp);
    return Math.hypot(F.px - t[0], F.pz - t[2]) > 0.035 * this.rig.k || Math.abs(wrapA(F.yaw - t[1])) > 0.12;
  }

  liftOff(F, prog) {
    this.ankleAt(F.px, F.pz, F.yaw, F.pitch, this.tmp);
    F.fx = this.tmp[0]; F.fy = this.tmp[1]; F.fz = this.tmp[2];
    F.fPitch = F.pitch; F.fYaw = F.yaw;
    F.swing = true; F.skip = false; F.s = 0; F.s0 = clamp(prog, 0, 0.9);
  }

  touchDown(F) {
    F.swing = false; F.skip = false; F.s = 0;
    F.px = F.tx; F.pz = F.tz; F.yaw = F.tYaw;
  }

  /**
   * 디딘 자리(px, pz)·발 방향·발 각 → 발목 위치(out[0..2]). 발끝을 들면(+) 뒤꿈치, 뒤꿈치를 들면(-) 발끝을 땅에 두고 돌린다.
   */
  ankleAt(px, pz, yaw, pitch, out) {
    const r = this.rig, ha = r.ankleY, c = Math.cos(pitch), s = Math.sin(pitch);
    let lz, ly;
    if (pitch >= 0) { lz = r.heel + ha * s - r.heel * c; ly = ha * c + r.heel * s; }
    else { lz = -r.toe + ha * s + r.toe * c; ly = ha * c - r.toe * s; }
    out[1] = ly;
    return yawOff(yaw, lz, out, px, pz);
  }

  /** 발 각 pitch일 때 발바닥(뒤꿈치·발끝)이 땅에 닿지 않을 발목 최소 높이 */
  clearance(pitch) {
    const r = this.rig, c = Math.cos(pitch), s = Math.sin(pitch);
    const heel = -r.ankleY * c - r.heel * s, toe = -r.ankleY * c + r.toe * s;
    return -Math.min(heel, toe);
  }

  /** 디딤 동안의 발 각(σ = 디딤 진행 0..1) */
  rockPitch(F, sigma) {
    return F.tPitch * (1 - sstep(0, this.sig1, sigma)) + F.offPitch * sstep(this.sig2, 1, sigma);
  }

  /** 지금 상태 → 발목·골반·무릎(출력). dt = 받침점을 거르는 시간(0이면 바로) */
  pose(dt) {
    const r = this.rig, k = r.k, ck = this.crouch, mv = this.moveW, runK = this.runK;
    const P = this.pelvis, hc = Math.cos(this.heading), hs = Math.sin(this.heading);
    // 1) 발목 목표
    let loadSum = 0, sx = 0, sz = 0;
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i], a = F.ankle;
      if (!F.swing) {
        const u = frac(this.phase - OFFSET[i]);
        const sigma = !this.clock ? F.sigma : F.skip ? 0.4 : clamp(u / this.beta, 0, 1);
        F.sigma = sigma;
        F.pitch = this.rockPitch(F, sigma) * F.rock;
        this.ankleAt(F.px, F.pz, F.yaw, F.pitch, a);
        F.contact = 1;
        const ld = lerp(1, sstep(0, 0.12, sigma) * (1 - sstep(0.88, 1, sigma)), F.rock);
        F.load = ld;
      } else {
        // 든 발: 땅에 고정한 출발점에서 도착점으로. 땅에 대한 진행 비율은 3차 에르미트 곡선이다:
        // 뗄 때는 몸 속도의 반으로 바로 떠나고(몸 뒤에 너무 남아 다리가 닿지 않는 일이 없게), 디딜 때는 몸 속도의 반 아래로 늦춰 닿는다.
        // 높이 곡선은 일찍 오르고 천천히 내린다
        const s = F.s, s2 = s * s, s3 = s2 * s;
        const t = this.ankleAt(F.tx, F.tz, F.tYaw, F.tPitch, this.tmp);
        const m0 = 0.5 * (1 - this.beta), m1 = 0.45 * (1 - this.beta);
        const eh = 3 * s2 - 2 * s3 + m0 * (s3 - 2 * s2 + s) + m1 * (s3 - s2);
        const bump = Math.sin(Math.PI * (s + 0.25 * s * (1 - s)));
        a[0] = lerp(F.fx, t[0], eh); a[2] = lerp(F.fz, t[2], eh);
        const pitch = F.fPitch * (1 - sstep(0, 0.45, s)) + F.tPitch * sstep(0.55, 1, s) + 0.12 * bump;
        F.pitch = pitch;
        // 높이: 발바닥에서 가장 낮은 점(뒤꿈치·발끝)이 땅에서 lift × bump만큼 뜨게. 들 때·디딜 때는 바로 땅이다
        const stepLen = Math.hypot(t[0] - F.fx, t[2] - F.fz);
        const lift = Math.min(this.lift, 0.025 * k + 0.35 * stepLen);
        a[1] = this.clearance(pitch) + lift * bump;
        F.yaw = F.fYaw + wrapA(F.tYaw - F.fYaw) * sstep(0.1, 0.9, s);
        F.contact = 0; F.load = 0;
      }
      loadSum += F.load; sx += F.load * a[0]; sz += F.load * a[2];
    }
    // 든 발은 다른 발과 엇갈리지 않게: 골반 틀 가로로 다른 발 바깥쪽에 군화 너비만큼 틈을 둔다(앞뒤로 충분히 떨어져 있으면 두지 않는다)
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i];
      if (!F.swing) continue;
      const a = F.ankle, b = this.feet[1 - i].ankle;
      const xa = a[0] * hc - a[2] * hs, za = a[0] * hs + a[2] * hc, xb = b[0] * hc - b[2] * hs, zb = b[0] * hs + b[2] * hc;
      const need = G.gapMin * k * (1 - sstep(0.16 * k, 0.3 * k, Math.abs(za - zb)));
      const sep = SIDE[i] * (xa - xb), soft = 0.03 * k;
      if (sep >= need + soft) continue;
      const push = SIDE[i] * (smax(sep, need, soft) - sep);
      a[0] += push * hc; a[2] -= push * hs;
    }
    // 2) 골반: 디딘 발 쪽으로 옆 흔들림, 걸음에 따라 비틀림·기울기, 높이(뛰면 디딤 가운데서 낮고 걸으면 높다)
    if (loadSum > 0.05) {
      const kx = dt > 0 ? follow(dt, 0.05) : 1;
      this.supX += (sx / loadSum - this.supX) * kx; this.supZ += (sz / loadSum - this.supZ) * kx;
    }
    // 받침점(몸 공간) → 골반 틀
    const ox = this.supX - r.pelvis[0], oz = this.supZ - r.pelvis[2] - (r.standZ - r.pelvis[2]);
    const lx = ox * hc - oz * hs, lz = ox * hs + oz * hc;
    // 진행 방향에 수직인 몫만 크게(앞뒤로 출렁이지 않게)
    const dpx = this.dirPX || 0, dpz = this.dirPZ || 0;
    const along = lx * dpx + lz * dpz;
    const perpX = lx - along * dpx, perpZ = lz - along * dpz;
    const gainP = lerp(0.24, 0.12, runK) * mv, gainA = 0.05 * mv;
    // 서 있을 때: 천천히 무게를 옮긴다(오른쪽 + 이면 오른발로)
    const shift = (0.8 * Math.sin((TAU * this.t) / 7.1) + 0.3 * Math.sin((TAU * this.t) / 2.9 + 1.3)) * 0.011 * k * (1 - mv);
    let swX = clamp(gainP * perpX + gainA * along * dpx, -0.045 * k, 0.045 * k) + shift;
    const swZ = clamp(gainP * perpZ + gainA * along * dpz, -0.045 * k, 0.045 * k);
    // 골반 틀 → 몸 공간
    const wx = swX * hc + swZ * hs, wz = -swX * hs + swZ * hc;
    // 비틀림: 앞에 나간 발 쪽 엉덩이가 앞으로(뒷걸음이면 반대로 저절로)
    const fR = this.feet[0].ankle, fL = this.feet[1].ankle;
    const zR = (fR[0] - r.pelvis[0]) * hs + (fR[2] - r.pelvis[2]) * hc, zL = (fL[0] - r.pelvis[0]) * hs + (fL[2] - r.pelvis[2]) * hc;
    const yawOsc = clamp((zL - zR) * lerp(0.11, 0.06, runK), -0.09, 0.09) * mv;
    P.yaw = this.heading + yawOsc;
    P.roll = clamp((swX / k) * 1.1, -0.06, 0.06);
    const lean = (0.1 * runK + 0.02 * (1 - runK) * (1 - ck)) * mv + 0.12 * ck;
    P.pitch = -lean;
    P.x = r.pelvis[0] + wx;
    P.z = r.pelvis[2] + wz + this.crouchBack * ck;
    const side2 = (this.dirPX || 0) ** 2;
    const breath = Math.sin((TAU * this.t) / 3.7);
    // 3) 높이: 두 다리가 정하는 높이(거꾸로 선 진자). 기준 높이는 쉬는 자세 거의 그대로이고, 디딘 다리가 디딤 진행에 맞는 무릎 굽힘으로
    //    닿는 높이보다 높지 않게 한다. 걸으면 디딘 다리 위를 넘을 때(디딤 가운데) 무릎이 거의 펴져 높고, 두 발 디딤에서 낮다.
    //    뛰면 디딤 가운데서 무릎이 40°쯤 굽어 낮고, 떠 있을 때 높다. 옆걸음은 조금 낮게(무릎을 굽혀 미끄러지듯)
    const drop = (lerp(0.003, 0.025 * runK, mv) + 0.03 * mv * side2 * (1 - ck)) * k;
    const base = r.pelvis[1] - drop - this.crouchDrop * ck * (1 - 0.12 * mv) + 0.002 * k * breath * (1 - mv);
    const pa = r.thigh, pb = r.shin;
    const legAt = (kappa) => Math.sqrt(pa * pa + pb * pb + 2 * pa * pb * Math.cos(kappa));   // 무릎을 kappa만큼 굽힌 엉덩이–발목 거리
    const soft = lerp(0.008, 0.04, mv) * k;
    // 디딘 다리의 무릎 굽힘(디딤 진행 σ): 걷기는 거의 편 다리로 뒤꿈치를 디디고, 받아 내며 15°쯤 굽었다가 디딤 가운데에서 다시 편다.
    // 뛰기는 20°쯤 굽혀 디디고 디딤 가운데서 40° 넘게 굽었다가 펴며 민다. 든 발이 디딜 자리·방금 뗀 자리도 같은 값(σ = 0·1)을 써서 이어진다
    const kneeAt = (sg, w) => {
      const walkK = KNEE_MIN + 0.13 * sstep(0, 0.14, sg) * (1 - sstep(0.16, 0.45, sg));
      const runKn = 0.36 + 0.4 * Math.sin(Math.PI * clamp(sg, 0, 1));
      return lerp(KNEE_MIN, lerp(walkK, runKn, runK), w);
    };
    for (let i = 0; i < 2; i++) this.rotYXZ(r.hipOff[i], P.yaw, P.pitch, P.roll, this.feet[i].hip);
    // 다리마다 닿는 높이를 부드럽게 겹치고(두 발 디딤의 꺾임을 둥글게), 기준 높이와는 좁게 겹친다(서 있을 때 괜히 낮아지지 않게)
    let y = Infinity;
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i], hip = F.hip, a = F.ankle;
      if (!F.swing) {
        y = smin(y, this.hipRoom(hip, a[0], a[1], a[2], legAt(kneeAt(F.sigma, mv * F.rock))), soft);
        continue;
      }
      // 든 발: 디딜 자리에 디디는 순간 닿을 높이(내려올수록 더 따진다), 방금 뗀 자리(뗀 직후)
      const t = this.ankleAt(F.tx, F.tz, F.tYaw, F.tPitch, this.tmp);
      const lead = F.lead > 0 ? ((1 - F.s) * (1 - F.s0) * (1 - this.beta)) / this.freq : 0;
      y = smin(y, this.hipRoom(hip, t[0] - this.vx * lead, t[1], t[2] - this.vz * lead, legAt(kneeAt(0, mv))) + (1 - sstep(0.1, 0.9, F.s)) * 0.3 * k, soft);
      y = smin(y, this.hipRoom(hip, a[0], a[1], a[2], legAt(kneeAt(1, mv))) + sstep(0, 0.3, F.s) * 0.3 * k, soft);
    }
    y = smin(base, y, 0.012 * k);
    // 빠르기 제한(남의 대원은 위치가 흔들려 높이가 한 프레임에 튈 수 있다). 그래도 디딘 다리가 닿지 않을 만큼은 올라가지 않는다
    if (dt > 0 && this.yLast !== null) y = clamp(y, this.yLast - Y_RATE * k * dt, this.yLast + Y_RATE * k * dt);
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i], a = F.ankle;
      if (!F.swing) y = Math.min(y, this.hipRoom(F.hip, a[0], a[1], a[2], legAt(KNEE_MIN)));
    }
    this.yLast = y;
    P.y = y;
    // 4) 무릎(두 마디 IK, 무릎은 발끝 쪽 앞으로 조금 바깥)
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i], hip = F.hip, a = F.ankle;
      hip[0] += P.x; hip[1] += P.y; hip[2] += P.z;
      const poleYaw = 0.55 * F.yaw + 0.45 * P.yaw;
      const out = SIDE[i] * (0.1 + 0.22 * ck);
      const qx = out * Math.cos(poleYaw) - Math.sin(poleYaw), qz = -out * Math.sin(poleYaw) - Math.cos(poleYaw);
      F.reach = twoBone(hip, a, pa, pb, qx, 0, qz, F.knee, legAt(0.9 * KNEE_MIN));
    }
    // 5) 가슴: 뛰면 조금 숙이고, 서 있으면 숨쉰다. 어깨는 골반 비틀림과 반대로 조금 돈다(총 든 손은 조준 틀을 따르니 총은 돌지 않는다)
    this.chest.pitch = -0.05 * runK * mv + 0.012 * breath * (1 - 0.7 * mv);
    this.chest.yaw = -0.6 * yawOsc;
    // 6) 총이 골반만큼 출렁이지 않게: 높이(평균에서 벗어난 몫)·옆 흔들림의 반 넘게 손 목표에서 뺀다
    this.yAvg = dt > 0 && this.yAvg !== null ? this.yAvg + (y - this.yAvg) * follow(dt, 0.35) : y;
    this.steady[0] = 0.5 * wx; this.steady[1] = 0.6 * (y - this.yAvg); this.steady[2] = 0.5 * wz;
  }

  /** 엉덩이(골반 기준 위치 hip, 골반 x·z는 지금 값)에서 발목 (ax, ay, az)에 길이 Lr로 닿는 골반의 가장 높은 y */
  hipRoom(hip, ax, ay, az, Lr) {
    const P = this.pelvis, hx = P.x + hip[0] - ax, hz = P.z + hip[2] - az;
    return ay - hip[1] + Math.sqrt(Math.max(0, Lr * Lr - hx * hx - hz * hz));
  }

  /** v를 R_y(yaw)·R_x(pitch)·R_z(roll)로 돌려 out에(three.js Euler 'YXZ'와 같은 순서) */
  rotYXZ(v, yaw, pitch, roll, out) {
    const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const x1 = v[0] * cr - v[1] * sr, y1 = v[0] * sr + v[1] * cr, z1 = v[2];
    const y2 = y1 * cp - z1 * sp, z2 = y1 * sp + z1 * cp;
    out[0] = x1 * cy + z2 * sy; out[1] = y2; out[2] = -x1 * sy + z2 * cy;
    return out;
  }
}

/**
 * 두 마디 IK(engine/limb-ik.js solveTwoBone과 같은 식, 배열을 새로 만들지 않는다). hip에서 ankle까지 a·b 길이로, 무릎을 (qx, qy, qz) 쪽에.
 * maxD = 엉덩이–발목 최대 거리(다리를 다 펴 무릎이 튀지 않게 조금 짧게 줄 수 있다).
 * knee에 무릎, ankle은 닿지 않으면 닿는 곳으로 고친다. 돌려주는 값 = 고친 거리(0이면 닿았다)
 */
export function twoBone(hip, ankle, a, b, qx, qy, qz, knee, maxD = a + b - 1e-4) {
  let tx = ankle[0] - hip[0], ty = ankle[1] - hip[1], tz = ankle[2] - hip[2];
  const dist = Math.hypot(tx, ty, tz);
  let nx = 0, ny = -1, nz = 0;
  if (dist > 1e-9) { nx = tx / dist; ny = ty / dist; nz = tz / dist; }
  const d = clamp(dist, Math.abs(a - b) + 1e-4, Math.min(maxD, a + b - 1e-4));
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // pole에서 n 성분을 뺀 단위 벡터
  const pd = qx * nx + qy * ny + qz * nz;
  let mx = qx - nx * pd, my = qy - ny * pd, mz = qz - nz * pd;
  let ml = Math.hypot(mx, my, mz);
  if (ml < 1e-6) { mx = 0; my = nz; mz = -ny; ml = Math.hypot(mx, my, mz) || 1; }
  mx /= ml; my /= ml; mz /= ml;
  knee[0] = hip[0] + nx * a * cosA + mx * a * sinA;
  knee[1] = hip[1] + ny * a * cosA + my * a * sinA;
  knee[2] = hip[2] + nz * a * cosA + mz * a * sinA;
  const fixed = Math.abs(dist - d);
  ankle[0] = hip[0] + nx * d; ankle[1] = hip[1] + ny * d; ankle[2] = hip[2] + nz * d;
  return fixed;
}
