/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 부두 점프 코스(Dockside Hop). 점프맵 쉬움 코스로, 해 질 녘 부두의 말뚝·바지선·떠 있는 컨테이너·크레인 거더를 밟고 한 바퀴 돌아 부두 창고 지붕에 닿는다.
 */
import { box, cyl, ramp } from './kit.js';
import { slab, post, on, ring, zoneOn, startSpawns } from './jumpkit.js';

// 방위: 북 = -z, 동 = +x. 물 위에 선 발판만 밟는다(물에 빠지면 마지막 체크포인트로). 크기 84 × 44 m.
//
//   z -14                                                  ┌─ 크레인 부두(CP2) ─┐
//   z -9                                        말뚝 셋 ──▶│   크레인 다리 사이   │
//   z -4   ┌ 출발 ┐                              ▲         └────────┬──────────┘
//   z  0   │ 안벽 │▶ 계류 말뚝 ▶ 계류 말뚝 ▶ 바지선(허들·CP1) ▶ 부표 ▶ 컨테이너 A ▶ 컨테이너 B   거더(외나무다리)
//   z  4   └──────┘                                                          ╎(숨은 부표)        │
//   z  9                 ┌ 도착 ┐    겐트리   컨테이너   컨테이너 C     뜬 발판   뜬 발판    ┌ 예인선 ┐
//   z 12                 │ 창고 │◀── 발판 ◀─ 계단 둘 ◀──(CP3) ◀──────── 2 ◀─────── 1 ◀────│  갑판  │
//   z 15                 └──────┘                                                          └────────┘
//          x -36        -22   -16   -13  -10   -4    0     5       9      14      18      24
//
// 뛰는 폭(가장자리 사이): 1.6 ~ 2.6 m, 오르는 높이 0.7 m 이하. 걷는 속도(칼 5.7 m/s)로 평지 4.5 m를 건너므로 넉넉하다.
// 발판 윗면이 물 위 2 m 안팎이라, 모자라게 뛰어도 Space를 누른 채 가장자리에 닿으면 턱 오르기로 올라선다.
// 숨은 지름길 둘:
//   1) 컨테이너 B 위에 얹힌 컨테이너 옆 0.8 m 틈으로 남쪽 끝에 가면 가려져 있던 작은 부표가 보인다. 거기서 뜬 발판 2로 3.7 m를 뛰면
//      크레인 부두 한 바퀴(CP2)를 건너뛴다.
//   2) 거더 남쪽 끝에서 예인선을 밟지 않고 뜬 발판 1로 비스듬히 뛴다(5.6 m, 0.8 m 내리막 — 끝까지 달려서 뛰어야 닿는다).

const SEA = -0.3;        // 바다 높이
const KILL = 0.7;        // 발이 이보다 낮으면 빠진 것으로 친다
const E = -Math.PI / 2, W = Math.PI / 2, N = 0, S = Math.PI;   // 스폰이 보는 방향

/* ---------------- 발판 (순서대로) ---------------- */

const quay = slab(-36, -4, -28, 4, 2.0, 'concrete');
const dol1 = slab(-26.4, -1.6, -23.2, 1.6, 2.0, 'wood_dark');
const dol2 = slab(-21.2, -1.0, -18.0, 2.2, 2.0, 'wood_dark');
const barge = slab(-15.8, -1.6, -5.8, 3.4, 1.7, 'rust', -1.2);
const hurdle = slab(-11.3, -1.6, -10.5, 3.4, 2.4, 'wood', 1.7);          // 바지선 위 나무 상자 줄(0.7 m 허들)
const buoy = post(-2.1, 0.9, 1.7, 1.7, 'container_red', -0.8);
const conA = slab(1.6, -0.32, 7.7, 2.12, 2.1, 'container_red', -0.5);
const conB = slab(9.9, -4.6, 12.34, 1.5, 2.1, 'steel', -0.5);
const pile3 = slab(9.6, -10.2, 12.6, -7.2, 2.4, 'wood_dark');
const pier = slab(14.6, -14, 22.6, -6, 2.8, 'concrete');
const girder = slab(19.8, -6, 21.4, 6, 2.8, 'yellow', 2.2);              // 폭 1.6 m 거더(외나무다리)
const tug = slab(17.6, 8.2, 23.6, 13.4, 2.4, 'deck', -1.0);
const float1 = slab(12.6, 9.4, 15.4, 12.2, 2.0, 'wood', 0.2);
const float2 = slab(7.4, 9.9, 10.2, 12.7, 2.0, 'wood', 0.2);
const conC = slab(-0.9, 10.1, 5.2, 12.54, 2.3, 'white', -0.3);
const stack1 = slab(-4.3, 9.8, -1.3, 12.8, 2.9, 'container_red', -0.3);
const stack2 = slab(-8.0, 9.8, -4.7, 12.8, 3.6, 'steel', -0.3);
const gantry = slab(-13.6, 9.4, -10.0, 13.2, 3.6, 'yellow', 3.2);
const shed = slab(-23, 7.5, -16, 15, 3.2, 'metal_dark', 2.9);            // 도착: 부두 창고 지붕
const hidden = post(11.1, 5.0, 1.2, 1.9, 'yellow', -0.8);                // 지름길 1: 숨은 부표

const stations = [quay, dol1, dol2, barge, hurdle, buoy, conA, conB, pile3, pier, girder, tug, float1, float2, conC, stack1, stack2, gantry, shed, hidden];

/* ---------------- 꾸밈 도형 (밟는 길이 아니다) ---------------- */

const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);

const dressing = [
  // 출발 안벽: 노란 가장자리 띠, 계선주 둘, 뒤쪽 담과 창고 벽
  rect(-28.3, -4, -28, 4, 2.0, 2.03, 'yellow'),
  cyl(-29, 2.0, -3.2, 0.22, 0.5, 'metal_dark'), cyl(-29, 2.0, 3.2, 0.22, 0.5, 'metal_dark'),
  rect(-36.4, -4.4, -36, 4.4, 2.0, 5.2, 'brick'),
  rect(-36, -4.4, -28, -4, 2.0, 3.1, 'concrete'), rect(-36, 4, -28, 4.4, 2.0, 3.1, 'concrete'),
  // 계류 말뚝 머리(쇠 덮개)
  rect(-26.5, -1.7, -23.1, 1.7, 1.86, 1.94, 'metal_dark'), rect(-21.3, -1.1, -17.9, 2.3, 1.86, 1.94, 'metal_dark'),
  // 바지선: 뱃전 턱(양옆, 낮아서 넘지 않아도 된다)과 조타실
  rect(-15.8, -1.9, -5.8, -1.6, -1.2, 2.0, 'rust'), rect(-15.8, 3.4, -5.8, 3.7, -1.2, 2.0, 'rust'),
  rect(-15.6, -1.4, -14.4, -0.2, 1.7, 2.6, 'white'),
  // 컨테이너 B 위에 얹힌 컨테이너: 남쪽 숨은 부표를 가린다(북쪽 절반만 밟는 길이다)
  rect(10.7, 0.3, 12.34, 1.5, 2.1, 4.7, 'container_red'),
  rect(10.7, 0.3, 12.34, 1.5, 4.7, 9, 'clip'),
  // 크레인 부두: 다리 넷과 보, 운전실, 팔(북쪽 바다로 뻗는다)
  [[15.4, -13.2], [21.8, -13.2], [15.4, -6.8], [21.8, -6.8]].map(([x, z]) => rect(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 2.8, 11, 'yellow')),
  rect(15, -13.6, 22.2, -12.8, 11, 11.8, 'yellow'), rect(15, -7.2, 22.2, -6.4, 11, 11.8, 'yellow'),
  rect(17.4, -13.6, 19.8, -6.4, 11.8, 12.4, 'metal_dark'),
  rect(17.8, -22, 19.4, -6.4, 12.4, 13.2, 'yellow'),
  rect(17.6, -11.2, 19.6, -9, 12.4, 14.6, 'white'),
  // 거더 받침 기둥 둘
  rect(20.2, -0.5, 21, 0.5, -1.5, 2.2, 'concrete'), rect(20.2, 4.6, 21, 5.6, -1.5, 2.2, 'concrete'),
  // 예인선: 조타실(서쪽을 막지 않게 동쪽에)과 굴뚝, 뱃머리 난간
  rect(21.6, 9.6, 23.4, 12.6, 2.4, 4.8, 'white'),
  rect(21.5, 9.5, 23.5, 12.7, 4.8, 5.0, 'metal_dark'),
  cyl(22.5, 5.0, 11.1, 0.4, 1.4, 'container_red'),
  // 뜬 발판 드럼통(발판 밑)
  cyl(13.2, -0.6, 10, 0.45, 0.8, 'yellow'), cyl(14.8, -0.6, 11.6, 0.45, 0.8, 'yellow'),
  cyl(8, -0.6, 10.5, 0.45, 0.8, 'yellow'), cyl(9.6, -0.6, 12.1, 0.45, 0.8, 'yellow'),
  // 겐트리 발판 다리와 창고 몸통
  rect(-13.4, 9.6, -13, 10, -1.5, 3.2, 'yellow'), rect(-10.6, 12.6, -10.2, 13, -1.5, 3.2, 'yellow'),
  rect(-22.6, 7.9, -16.4, 14.6, -1.5, 2.9, 'brick'),
  // 멀리 보이는 것: 안벽 선, 컨테이너선 선체와 선교, 맞은편 야적장
  rect(-42, -22, -36.4, 22, -1.5, 2.0, 'concrete'),
  rect(-20, -40, 36, -30, -1.5, 7, 'metal_dark'), rect(-20, -40, 36, -30, 7, 7.4, 'container_red'),
  rect(24, -39, 32, -31, 7.4, 16, 'white'),
  rect(-14, -38, 2, -32, 7.4, 12.6, 'container_red'), rect(4, -38, 20, -32, 7.4, 10, 'steel'),
  rect(-30, 26, 30, 40, -1.5, 1.6, 'concrete'),
  rect(-24, 28, -12, 34, 1.6, 6.8, 'container_red'), rect(-8, 28, 4, 34, 1.6, 4.2, 'yellow'), rect(8, 28, 20, 34, 1.6, 6.8, 'steel')
];

/* ---------------- 체크포인트 · 길 ---------------- */

const cpBarge = slab(-9.6, -1.4, -6.0, 3.2, barge.top, 'clip');   // 바지선 동쪽 절반(허들 뒤)
const cp1 = zoneOn(cpBarge, E, { id: 'barge', name: '바지선', nameEn: 'Barge' });
const cp2 = zoneOn(pier, S, { id: 'pier', name: '크레인 부두', nameEn: 'Crane Pier' });
const cp3 = zoneOn(conC, W, { id: 'box', name: '흰 컨테이너', nameEn: 'White Container' });
const finish = zoneOn(shed, W);

const start = { x: -33, y: quay.top, z: 0, rotY: E };

const route = [
  [start.x, start.y, start.z],
  on(quay, 0.7, 0), on(dol1), on(dol2), [-13.6, barge.top, 1.2], [-7.8, barge.top, 0.9],
  on(buoy), on(conA, -0.6, 0), on(conA, 0.75, 0), [11.1, conB.top, -1.2], [11.1, conB.top, -3.6],
  on(pile3), on(pier, -0.6, 0.35), [20.6, pier.top, -7.6], on(girder, 0, 0.85),
  [19.6, tug.top, 9.7], on(tug, -0.6, 0.15), on(float1), on(float2), on(conC, 0.6, 0), on(conC, -0.6, 0),
  on(stack1), on(stack2), on(gantry), on(shed, 0.5, 0.1)
];

/* ---------------- 장식 ---------------- */

const FACE = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };
const SIGN_EN = {
  '출발': 'START', '도착': 'FINISH', '체크포인트 1': 'CHECKPOINT 1', '체크포인트 2': 'CHECKPOINT 2', '체크포인트 3': 'CHECKPOINT 3',
  '부두 점프 코스 | 쉬움': 'DOCKSIDE HOP | EASY', '물에 빠지면 체크포인트로': 'Fall in and you are back at the checkpoint', '거더 위로': 'Along the girder'
};
const sign = (x, y, z, face, w, h, text, bg = '#0d2a45', fg = '#ffffff') => ({ type: 'sign', x, y, z, rotY: FACE[face], w, h, text, textEn: SIGN_EN[text], bg, fg });
const pipe = (from, to, r = 0.05, mat = 'metal_dark') => ({ type: 'pipe', from, to, r, mat });
const lamp = (x, y, z, color, r = 0.14) => ({ type: 'lantern', x, y, z, r, cord: 0, color });
const CYAN = '#35e0ff', PINK = '#ff5fa2', AMBER = '#ffb340';

const decor = [
  { type: 'light', x: -32, y: 5.2, z: 0, color: '#ffe2bd', intensity: 1.2, dist: 14 },
  { type: 'light', x: 18.6, y: 6.4, z: -10, color: '#fff0d8', intensity: 1.2, dist: 16 },
  { type: 'light', x: 2, y: 5.4, z: 11.3, color: '#d8f2ff', intensity: 1.0, dist: 12 },
  { type: 'light', x: -19.5, y: 6.2, z: 11.2, color: '#ffd6e4', intensity: 1.3, dist: 14 },
  sign(-35.95, 4.3, 0, '+x', 5.4, 0.9, '부두 점프 코스 | 쉬움'),
  sign(-35.95, 3.2, 0, '+x', 5.4, 0.6, '물에 빠지면 체크포인트로', '#18232d', '#e8f1f7'),
  sign(-30.5, 2.6, -3.95, '+z', 2.2, 0.7, '출발', '#ffd21f', '#111418'),
  sign(-14.35, 2.2, -0.8, '+x', 1.1, 0.45, '체크포인트 1', '#0f2233', CYAN),
  sign(21.4, 5.2, -10, '-x', 4, 0.8, '체크포인트 2', '#0f2233', CYAN),
  sign(20.6, 4.5, -6.4, '-z', 2.2, 0.55, '거더 위로', '#ffd21f', '#111418'),
  sign(-1.25, 2.55, 11.3, '+x', 2.4, 0.5, '체크포인트 3', '#0f2233', CYAN),
  sign(-22.8, 4.7, 11.25, '+x', 5, 1.2, '도착', '#2a0f1f', '#ff8fb8'),
  pipe([-22.8, 3.2, 9], [-22.8, 4.1, 9], 0.06), pipe([-22.8, 3.2, 13.5], [-22.8, 4.1, 13.5], 0.06),
  // 체크포인트·도착 깃대 등
  lamp(-6.2, 3.3, -1.2, CYAN), pipe([-6.2, 1.7, -1.2], [-6.2, 3.2, -1.2], 0.04),
  lamp(15, 4.6, -6.4, CYAN), pipe([15, 2.8, -6.4], [15, 4.5, -6.4], 0.04),
  lamp(4.9, 3.9, 10.4, CYAN), pipe([4.9, 2.3, 10.4], [4.9, 3.8, 10.4], 0.04),
  lamp(-16.4, 5.0, 8, PINK, 0.18), pipe([-16.4, 3.2, 8], [-16.4, 4.9, 8], 0.05),
  lamp(-16.4, 5.0, 14.6, PINK, 0.18), pipe([-16.4, 3.2, 14.6], [-16.4, 4.9, 14.6], 0.05),
  // 계류 밧줄과 말뚝 등, 부표
  { type: 'rope', from: [-29, 2.4, -3.2], to: [-26.2, 2.0, -1.4], sag: 0.5, r: 0.03, mat: 'wood' },
  { type: 'rope', from: [-23.4, 2.0, 1.2], to: [-21, 2.0, 1.6], sag: 0.35, r: 0.03, mat: 'wood' },
  { type: 'rope', from: [-18.2, 2.0, 0.6], to: [-15.6, 2.0, 0.9], sag: 0.4, r: 0.03, mat: 'wood' },
  lamp(-24.8, 2.35, 0, AMBER, 0.1), lamp(-19.6, 2.35, 0.6, AMBER, 0.1),
  { type: 'buoy', x: -2.1, z: 6.5, r: 0.6 }, { type: 'buoy', x: 6, z: -8, r: 0.5 }, { type: 'buoy', x: 15, z: 3, r: 0.6 },
  { type: 'buoy', x: -14, z: 6.8, r: 0.5 }, { type: 'buoy', x: 27, z: 2, r: 0.6 }, { type: 'buoy', x: -26, z: 9, r: 0.5 },
  // 크레인: 팔 끝 밧줄과 갈고리, 운전실 등
  { type: 'rope', from: [18.6, 12.4, -20], to: [18.6, 6.5, -20], sag: 0, r: 0.03, mat: 'metal_dark' },
  pipe([18.2, 6.4, -20], [19, 6.4, -20], 0.1, 'yellow'),
  lamp(18.6, 13.4, -21.8, '#ff3b30', 0.16),
  // 거더 난간(한쪽만)과 예인선 뱃머리 등
  pipe([21.35, 3.7, -5.8], [21.35, 3.7, 5.8], 0.04, 'yellow'),
  ...[-5.8, -2, 2, 5.8].map((z) => pipe([21.35, 2.8, z], [21.35, 3.7, z], 0.035, 'yellow')),
  lamp(18, 2.9, 10.8, '#3ddc84', 0.12),
  // 컨테이너 더미와 창고 환기구
  { type: 'crateStack', x: -34.6, y: 2.0, z: -2.8, rotY: 0.2, size: 1, levels: 2 },
  { type: 'crateStack', x: 16, y: 2.8, z: -12.6, rotY: -0.2, size: 1, levels: 2 },
  { type: 'vent', x: -19.5, y: 1.6, z: 7.85, rotY: FACE['-z'], w: 3, h: 2.2, d: 0.1 },
  { type: 'banner', x: -35.95, y: 3.6, z: -3.2, rotY: FACE['+x'], w: 1.2, h: 2.4, text: '점프', textEn: 'HOP', emblem: 'diamond', bg: '#0d2a45', fg: '#e8f1f7' }
];

export default {
  id: 'hopdock',
  name: '부두 점프 코스',
  nameEn: 'Dockside Hop',
  desc: '해 질 녘 부두의 말뚝, 바지선, 떠 있는 컨테이너와 크레인 거더를 밟고 한 바퀴 돌아 창고 지붕에 닿는 쉬운 점프 코스.', descEn: 'An easy jump course at a sunset dock: hop piles, a barge, floating containers and a crane girder around to the warehouse roof.',
  tag: '점프맵 | 쉬움', tagEn: 'Jump Map | Easy',
  size: { x: 84, z: 44 },
  rulesets: ['knife'],
  modes: ['jump'],
  theme: {
    sky: '#f2b98a', skyTop: '#41618f', fog: [50, 200], sunDir: [-0.62, 0.38, 0.5],
    sunColor: '#ffd3a1', ambient: 0.62, water: '#1f5a78', waterLevel: SEA, ground: 'none'
  },
  jump: {
    difficulty: 'easy',
    killY: KILL,
    start,
    checkpoints: [cp1, cp2, cp3],
    finish,
    route,
    par: 50,
    shortcuts: [
      { id: 'buoy', name: '숨은 부표', nameEn: 'Hidden Buoy', desc: '컨테이너 B 남쪽 끝의 가려진 부표에서 뜬 발판 2로 뛰어 크레인 부두를 건너뛴다', descEn: 'From the buoy hidden past container B, leap to the second float and skip the crane pier' },
      { id: 'girder', name: '거더 대각선', nameEn: 'Girder Diagonal', desc: '거더 남쪽 끝에서 예인선을 밟지 않고 뜬 발판 1로 비스듬히 뛴다', descEn: 'From the south end of the girder, leap diagonally to the first float and skip the tug' }
    ]
  },
  spawns: { owner: startSpawns(start, E), charterer: startSpawns(start, E), ffa: [] },
  solids: [
    ...stations,
    ...ring(cpBarge), ...ring(pier, 'neon_cyan', 0.5), ...ring(conC), ...ring(shed, 'neon_pink', 0.3), ...ring(hidden, 'neon_pink', 0.5),
    ...dressing
  ].flat(Infinity),
  decor,
  pads: [], portals: [], secrets: [], props: [], movers: []
};
