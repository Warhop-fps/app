/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 네온 옥상 점프 코스(Neon Rooftop Hop). 점프맵 어려움 코스로, 밤의 번화가 옥상에서 실외기·간판 머리·좁은 배관을 밟고 20 m 높이에서 30 m까지 올라 전파탑 옥상에 닿는다.
 */
import { box, cyl } from './kit.js';
import { slab, post, on, ring, zoneOn, startSpawns } from './jumpkit.js';

// 방위: 북 = -z, 동 = +x. 북쪽 줄을 동쪽으로 → 동쪽 끝에서 남쪽으로 → 남쪽 줄을 서쪽으로 → 북서쪽 전파탑. 크기 80 × 52 m.
//
//  z -12  ┌출발 옥상┐ 실외기 실외기 실외기 실외기 ┌옥상 1┐═좁은 난간═ 간판 머리 ┌ 옥상 2 ┐
//         │ 20.0 m  │▶ 20.6 ▶ 21.2 ▶ 21.2 ▶ 21.2 ▶│ CP1  │   (0.7 m)   ▶ 21.9  ▶│  CP2   │
//         └─────────┘                              └──────┘                      └───┬────┘
//  z  -3                                                                    물탱크(19.4, 2.5 m 아래)
//  z   2   ┌ 전파탑 ┐                                                        좁은 배관(0.7 m)
//          │ 도착   │◀─ 5 m 건너뛰기(2.4 m 아래) ─┐                               ▼
//          │ 27.5 m │                             │                           실외기(20.2)
//  z  11   └────────┘                  설비 탑 2단(29.9)◀─턱 오르기─┐               ▼
//  z  16                               ┌ 옥상 5 ─ 설비 탑 1단(28.0) ┐  안테나 받침 셋  ┌옥상 4┐   점프 발판   ┌ 옥상 3 ┐
//                                      │ CP4 26.2 m                 │◀ 26.2 ◀ 25.6 ◀ 25.0 │ 25.0 │◀═══════════│  CP3   │
//                                      └────────────────────────────┘                      └──────┘            └────────┘
//          x -30                       -23                -16     -12.6  -8.6  -4.3   -1    6      12.6        20.8
//
// 뛰는 폭(가장자리 사이) 2.7 ~ 3.5 m, 오르는 높이 0.8 m 이하(점프), 1.8·1.9 m(턱 오르기). 실외기·안테나 받침은 한 변 1.2~1.4 m다.
// 걷는 속도(칼 5.7 m/s)로 평지 4.5 m, 0.8 m 위로는 3.9 m를 건너므로 달려와서 가장자리 끝에서 뛰어야 한다.
// 체크포인트를 지나면 낙하 높이가 그 구간에 맞춰 바뀐다(길 아래로 떨어지면 바로 되돌아온다).
// 숨은 지름길 둘:
//   1) 옥상 3: 눈에 띄는 점프 발판 말고, 남쪽 가장자리 1.2 m 아래 발코니에 분홍 발판이 하나 더 있다(옥상에서는 내려다봐야 보인다).
//      옥상 4와 안테나 받침 셋을 건너뛰어 옥상 5로 날아간다.
//   2) 옥상 2: 물탱크를 밟지 않고 남쪽 끝에서 좁은 배관 머리로 바로 뛰어내린다(5.6 m, 2.5 m 아래 — 폭 0.7 m 배관에 내려서야 한다).

const E = -Math.PI / 2, W = Math.PI / 2, N = 0, S = Math.PI;
const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);
/** 건물(땅에서 옥상까지 통짜) */
const tower = (x0, z0, x1, z1, top, mat) => slab(x0, z0, x1, z1, top, mat, 0);
/** 옥상 위·허공의 작은 받침(실외기·간판 머리): 윗면 top, 몸통 높이 h */
const unit = (x0, z0, x1, z1, top, mat = 'metal_dark', h = 0.9) => slab(x0, z0, x1, z1, top, mat, top - h);

/* ---------------- 발판 (순서대로) ---------------- */

// 북쪽 줄(동쪽으로)
const roof0 = tower(-36, -16, -27, -8, 20.0, 'brick');
const ac1 = unit(-24, -12.7, -22.6, -11.3, 20.6);
const ac2 = unit(-19.4, -13.6, -18, -12.2, 21.2);
const ac3 = unit(-15, -11.8, -13.6, -10.4, 21.2);
const ac4 = unit(-10.4, -13.2, -9, -11.8, 21.2);
const roof1 = tower(-5.8, -15, -1, -8, 21.2, 'concrete');
const ledge = unit(-1, -10.85, 5, -10.15, 21.2, 'steel', 0.35);                 // 폭 0.7 m 난간 보
const signTop = unit(8.4, -11.2, 9.8, -9.8, 21.9, 'metal_dark', 0.6);
const roof2 = tower(13.3, -15, 21.3, -7, 21.9, 'plaster');
// 동쪽 끝(남쪽으로)
const tank = post(17.3, -2.6, 1.0, 19.4, 'tank', 17.4);
const pipeWalk = unit(16.95, -1.4, 17.65, 5, 19.4, 'pipe', 0.5);                // 폭 0.7 m 배관
const ac5 = unit(16.6, 8.4, 18, 9.8, 20.2);
const roof3 = tower(12.6, 13, 21.3, 21, 20.2, 'brick');
// 남쪽 줄(서쪽으로)
const roof4 = tower(-1, 13, 6, 20, 25.0, 'concrete');
const ant1 = unit(-4.9, 15.9, -3.7, 17.1, 25.0, 'steel', 0.5);
const ant2 = unit(-9.2, 14.4, -8, 15.6, 25.6, 'steel', 0.5);
const ant3 = unit(-13.2, 16.4, -12, 17.6, 26.2, 'steel', 0.5);
const roof5 = tower(-23, 12, -16, 19, 26.2, 'plaster');
const util1 = slab(-23, 12, -20.4, 14.6, 28.0, 'metal_dark', 26.2);              // 설비 탑 1단(+1.8 m)
const util2 = tower(-23, 9.4, -20.4, 12, 29.9, 'metal_dark');                    // 설비 탑 2단(+1.9 m)
const mast = tower(-30.6, 0.6, -24.4, 6.6, 27.5, 'concrete');                    // 도착: 전파탑 옥상

const balcony = unit(16.8, 21, 19.2, 23.4, 19.0, 'metal_dark', 0.4);                 // 지름길 1: 옥상 3 남쪽 벽 아래의 숨은 발코니

const stations = [roof0, ac1, ac2, ac3, ac4, roof1, ledge, signTop, roof2, tank, pipeWalk, ac5, roof3, roof4, ant1, ant2, ant3, roof5, util1, util2, mast, balcony];

const PAD_MAIN = { x: 13.9, y: 20.2, z: 16.5, w: 2, d: 2.4, target: [2.6, 25.0, 16.5], apex: 2.6, color: '#35e0ff' };
// 발판은 벽에서 1 m 띄운다: 날아오르는 몸이 옥상 3의 남쪽 벽을 긁지 않고 옥상 높이를 넘는다
const PAD_SECRET = { x: 18, y: 19.0, z: 22.5, w: 1.6, d: 1.2, target: [-19.4, 26.2, 16.6], apex: 5.5, color: '#ff5fa2' };

/* ---------------- 꾸밈 도형 ---------------- */

/** 옥상 가장자리 네온 띠(바깥면에 붙는다) */
const trim = (s, mat) => [
  rect(s.x0, s.z0 - 0.06, s.x1, s.z0, s.top - 0.5, s.top - 0.38, mat), rect(s.x0, s.z1, s.x1, s.z1 + 0.06, s.top - 0.5, s.top - 0.38, mat),
  rect(s.x0 - 0.06, s.z0, s.x0, s.z1, s.top - 0.5, s.top - 0.38, mat), rect(s.x1, s.z0, s.x1 + 0.06, s.z1, s.top - 0.5, s.top - 0.38, mat)
];
/** 불 켜진 창 띠(남쪽·북쪽 면) */
const windows = (s, ys, side) => ys.map((y) => (side === 'z0'
  ? rect(s.x0 + 0.8, s.z0 - 0.04, s.x1 - 0.8, s.z0, y, y + 1.1, 'paper')
  : rect(s.x0 + 0.8, s.z1, s.x1 - 0.8, s.z1 + 0.04, y, y + 1.1, 'paper')));

const dressing = [
  trim(roof0, 'neon_cyan'), trim(roof1, 'neon_pink'), trim(roof2, 'neon_cyan'), trim(roof3, 'neon_pink'), trim(roof4, 'neon_cyan'), trim(roof5, 'neon_pink'), trim(mast, 'neon_cyan'),
  windows(roof0, [6, 10, 14], 'z1'), windows(roof1, [5, 9, 13, 17], 'z1'), windows(roof2, [6, 11, 16], 'z1'),
  windows(roof3, [5, 9, 13], 'z0'), windows(roof4, [6, 10, 14, 18, 21], 'z0'), windows(roof5, [7, 12, 17, 22], 'z0'), windows(mast, [6, 11, 16, 21], 'z1'),
  // 출발 옥상: 뒤 난간과 계단실
  rect(-36, -16, -35.8, -8, 20.0, 21.1, 'metal_dark'), rect(-36, -16, -27, -15.8, 20.0, 21.1, 'metal_dark'), rect(-36, -8.2, -29.5, -8, 20.0, 21.1, 'metal_dark'),
  rect(-35.6, -15.6, -32.8, -13.2, 20.0, 22.6, 'concrete'),
  // 실외기 받침대(옆 건물 벽에서 뻗은 까치발 대신 가는 기둥)
  [[-23.3, -12], [-18.7, -12.9], [-14.3, -11.1], [-9.7, -12.5]].map(([x, z], i) => rect(x - 0.12, z - 0.12, x + 0.12, z + 0.12, 0, [19.7, 20.3, 20.3, 20.3][i], 'steel')),
  // 옥상 1: 물탱크와 환기탑(길 밖)
  cyl(-2.6, 21.2, -13.6, 1.0, 2.2, 'tank'), rect(-5.6, -9.6, -4.4, -8.4, 21.2, 22.4, 'metal_dark'),
  // 간판 머리 기둥, 옥상 2 광고판(서쪽 가장자리, 길 옆)과 계단실
  rect(8.95, -10.65, 9.25, -10.35, 0, 21.3, 'steel'),
  rect(13.3, -15, 13.5, -12.2, 21.9, 25.4, 'metal_dark'),
  rect(18.6, -14.6, 21, -12.4, 21.9, 24.3, 'concrete'),
  // 물탱크 받침 건물(낮은 옥상, 길이 아니다 — 낙하 높이 아래)과 배관 받침
  tower(15.2, -5.2, 19.4, 6.2, 17.4, 'brick'),
  rect(17.15, 0.6, 17.45, 0.9, 17.4, 18.9, 'steel'), rect(17.15, 3.6, 17.45, 3.9, 17.4, 18.9, 'steel'),
  rect(17.18, 8.98, 17.42, 9.22, 0, 19.3, 'steel'),
  // 옥상 3: 계단실과 동쪽 난간(남쪽 가장자리는 열려 있다 — 그 아래가 숨은 발코니다)
  rect(18.4, 13.4, 20.8, 15.8, 20.2, 22.8, 'concrete'),
  rect(21.1, 13, 21.3, 21, 20.2, 21.3, 'metal_dark'),
  // 옥상 4: 광고판 뼈대(뒤쪽), 안테나 받침 기둥 셋
  rect(-0.8, 19.6, 5.8, 19.8, 25.0, 27.4, 'metal_dark'),
  [[-4.3, 16.5, 24.5], [-8.6, 15, 25.1], [-12.6, 17, 25.7]].map(([x, z, top]) => rect(x - 0.15, z - 0.15, x + 0.15, z + 0.15, 0, top, 'steel')),
  // 옥상 5: 난간(남·서), 설비 탑 배관
  rect(-23, 18.8, -16, 19, 26.2, 27.3, 'metal_dark'), rect(-23, 14.6, -22.8, 19, 26.2, 27.3, 'metal_dark'),
  // 전파탑: 격자 대신 굵은 기둥과 가로대, 꼭대기 등
  rect(-30.2, 1, -29.4, 1.8, 27.5, 38, 'steel'), rect(-30.4, 1.25, -27.6, 1.55, 33, 33.3, 'steel'), rect(-29.95, 0.8, -29.65, 3.6, 35.6, 35.9, 'steel'),
  rect(-30.6, 0.6, -30.4, 6.6, 27.5, 28.6, 'metal_dark'), rect(-30.6, 0.6, -24.4, 0.8, 27.5, 28.6, 'metal_dark'),
  // 길 밖의 건물들(배경)과 큰길 건너편
  tower(-36, -3, -31.5, 9, 16, 'metal_dark'), tower(-12, -4, -2, 6, 14.5, 'brick'), tower(2, -6, 11, 7, 17, 'concrete'),
  tower(-14, 22, 8, 26, 12, 'plaster'), tower(24, -16, 36, 0, 15, 'glass'), tower(25, 6, 36, 22, 23, 'metal_dark'),
  tower(-39.6, 14, -27, 25.6, 18, 'brick'), tower(-25, -25.8, -8, -19, 16, 'concrete'), tower(-2, -25.8, 22, -19, 24, 'glass'),
  rect(-70, -70, -46, -40, 0, 46, 'metal_dark'), rect(48, -60, 74, -34, 0, 58, 'glass'), rect(-64, 40, -42, 70, 0, 38, 'concrete'),
  rect(46, 36, 78, 64, 0, 50, 'metal_dark'), rect(-20, 52, 16, 72, 0, 42, 'glass'), rect(-10, -84, 30, -60, 0, 52, 'concrete')
];

/* ---------------- 체크포인트 · 길 ---------------- */

const cp1 = zoneOn(roof1, E, { id: 'roof1', name: '분홍 옥상', nameEn: 'Pink Roof', killY: 19.6 });
const cp2 = zoneOn(roof2, S, { id: 'roof2', name: '광고판 옥상', nameEn: 'Billboard Roof', killY: 18.2 });
const cp3 = zoneOn(roof3, W, { id: 'roof3', name: '발판 옥상', nameEn: 'Pad Roof', killY: 18.6 });
const cp4 = zoneOn(roof5, N, { id: 'roof5', name: '설비 탑 옥상', nameEn: 'Utility Roof', killY: 24.6 });
const finishPad = slab(-30, 1.2, -25, 6, mast.top, 'clip');
const finish = zoneOn(finishPad, N);

const start = { x: -32, y: roof0.top, z: -11, rotY: E };

const route = [
  [start.x, start.y, start.z],
  on(roof0, 0.8, 0), on(ac1), on(ac2), on(ac3), on(ac4), on(roof1, -0.55, -0.25), on(roof1, 0.6, 0.29),
  on(ledge, 0.86, 0), on(signTop), on(roof2, -0.6, 0.1), on(roof2, 0, 0.75),
  on(tank), on(pipeWalk, 0, 0.9), on(ac5), on(roof3, 0, -0.5),
  { p: [PAD_MAIN.x, PAD_MAIN.y, PAD_MAIN.z], pad: true }, PAD_MAIN.target.slice(), on(roof4, -0.7, 0),
  on(ant1), on(ant2), on(ant3), on(roof5, 0.5, 0.2), [-19.2, roof5.top, 13.3],
  on(util1), on(util2, 0, 0.1), on(mast, 0.1, 0.1)
];

/* ---------------- 장식 ---------------- */

const FACE = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };
const SIGN_EN = {
  '출발': 'START', '도착': 'FINISH', '체크포인트 1': 'CHECKPOINT 1', '체크포인트 2': 'CHECKPOINT 2', '체크포인트 3': 'CHECKPOINT 3', '체크포인트 4': 'CHECKPOINT 4',
  '네온 옥상 점프 코스 · 어려움': 'NEON ROOFTOP HOP · HARD', '별빛 국수': 'STARLIGHT NOODLES', '24시 오락실': '24H ARCADE', '달무리 사진관': 'MOON HALO PHOTO',
  '새벽 세탁소': 'DAWN LAUNDRY', '옥상 정원 카페': 'ROOF GARDEN CAFE', '점프 발판': 'JUMP PAD', '끝까지 달려서 뛰기': 'Run to the very edge, then jump'
};
const sign = (x, y, z, face, w, h, text, bg = '#0b1026', fg = '#ffffff') => ({ type: 'sign', x, y, z, rotY: FACE[face], w, h, text, textEn: SIGN_EN[text], bg, fg });
const pipe = (from, to, r = 0.05, mat = 'metal_dark') => ({ type: 'pipe', from, to, r, mat });
const lamp = (x, y, z, color, r = 0.14) => ({ type: 'lantern', x, y, z, r, cord: 0, color });
const CYAN = '#35e0ff', PINK = '#ff5fa2', AMBER = '#ffb340', RED = '#ff3b30';

const decor = [
  { type: 'light', x: -31, y: 22.8, z: -12, color: '#9fd8ff', intensity: 1.3, dist: 14 },
  { type: 'light', x: 17.3, y: 24.6, z: -11, color: '#ffc4e0', intensity: 1.3, dist: 15 },
  { type: 'light', x: 16.5, y: 23, z: 16.5, color: '#9fd8ff', intensity: 1.3, dist: 15 },
  { type: 'light', x: -19.5, y: 29.6, z: 15.5, color: '#ffc4e0', intensity: 1.4, dist: 16 },
  sign(-35.75, 22, -12, '+x', 5.6, 0.9, '네온 옥상 점프 코스 · 어려움', '#0b1026', CYAN),
  pipe([-35.75, 21.1, -14], [-35.75, 21.55, -14], 0.05), pipe([-35.75, 21.1, -10], [-35.75, 21.55, -10], 0.05),
  sign(-31, 20.55, -15.75, '+z', 2.2, 0.7, '출발', '#ffd21f', '#111418'),
  sign(-32.7, 21.6, -14.4, '+x', 2.2, 0.5, '끝까지 달려서 뛰기', '#18232d', '#e8f1f7'),
  sign(-2.6, 23.9, -12.55, '+z', 2.4, 0.7, '체크포인트 1', '#0f2233', CYAN),
  sign(13.25, 23.8, -13.6, '-x', 2.6, 2.8, '별빛 국수', '#2a0f1f', '#ff8fb8'),
  sign(19.8, 23.2, -12.35, '+z', 2.2, 0.6, '체크포인트 2', '#0f2233', CYAN),
  sign(18.35, 21.9, 14.6, '-x', 2.2, 0.6, '체크포인트 3', '#0f2233', CYAN),
  sign(13.9, 21.5, 20.9, '-z', 2, 0.55, '점프 발판', '#06141c', CYAN),
  pipe([13.1, 20.2, 20.9], [13.1, 21.2, 20.9], 0.04), pipe([14.7, 20.2, 20.9], [14.7, 21.2, 20.9], 0.04),
  sign(2.5, 26.4, 19.55, '-z', 6, 1.9, '24시 오락실', '#12062a', '#c9a0ff'),
  sign(-19.5, 27.9, 18.75, '-z', 2.6, 0.7, '체크포인트 4', '#0f2233', CYAN),
  sign(-27.4, 29.3, 0.85, '+z', 4.4, 1.1, '도착', '#2a0f1f', '#ff8fb8'),
  pipe([-29.2, 28.6, 0.85], [-29.2, 28.75, 0.85], 0.05), pipe([-25.6, 28.6, 0.85], [-25.6, 28.75, 0.85], 0.05),
  // 배경 간판(길 밖 건물 벽)
  sign(-7, 10.5, 6.05, '+z', 5, 2, '달무리 사진관', '#06141c', '#9fe8ff'),
  sign(6.5, 12, 7.05, '+z', 5.4, 2.2, '새벽 세탁소', '#1b0a1e', '#ff8fb8'),
  sign(24.95, 16, 14, '-x', 5, 2.4, '옥상 정원 카페', '#0d2416', '#7dffb0'),
  // 체크포인트·도착 등, 실외기 위 작은 등
  lamp(-5.5, 22.8, -8.3, CYAN), lamp(13.6, 23.4, -7.3, CYAN), lamp(12.9, 21.8, 13.3, CYAN), lamp(-16.3, 27.8, 12.3, CYAN),
  lamp(-30.3, 29, 6.3, PINK, 0.18), lamp(-24.7, 29, 6.3, PINK, 0.18), lamp(-29.8, 38.3, 1.4, RED, 0.2),
  lamp(-23.3, 20.75, -12, AMBER, 0.08), lamp(-18.7, 21.35, -12.9, AMBER, 0.08), lamp(-14.3, 21.35, -11.1, AMBER, 0.08), lamp(-9.7, 21.35, -12.5, AMBER, 0.08),
  lamp(9.1, 22.05, -10.5, PINK, 0.08), lamp(17.3, 20.35, 9.1, AMBER, 0.08),
  lamp(-4.3, 25.15, 16.5, CYAN, 0.08), lamp(-8.6, 25.75, 15, CYAN, 0.08), lamp(-12.6, 26.35, 17, CYAN, 0.08),
  // 옥상 사이 전깃줄과 만국기 대신 등 줄
  { type: 'rope', from: [-27, 21.6, -9], to: [-5.8, 22.6, -9.2], sag: 1.4, r: 0.015, mat: 'metal_dark' },
  { type: 'rope', from: [-1, 22.8, -14], to: [13.3, 23.6, -14.4], sag: 1.2, r: 0.015, mat: 'metal_dark' },
  { type: 'rope', from: [6, 26.4, 13.4], to: [12.6, 21.6, 13.4], sag: 0.8, r: 0.015, mat: 'metal_dark' },
  { type: 'rope', from: [-16, 27.6, 12.4], to: [-1, 26.4, 13.4], sag: 1.5, r: 0.015, mat: 'metal_dark' },
  // 환기구와 실외기 팬
  { type: 'vent', x: -34.2, y: 21.2, z: -13.15, rotY: FACE['+z'], w: 1.6, h: 1.4, d: 0.1 },
  { type: 'vent', x: 19.8, y: 22.4, z: -14.65, rotY: FACE['-z'], w: 1.6, h: 0.7, d: 0.1 },
  { type: 'vent', x: 19.6, y: 21.3, z: 15.85, rotY: FACE['+z'], w: 1.6, h: 1.2, d: 0.1 },
  { type: 'banner', x: -35.75, y: 20.9, z: -9.2, rotY: FACE['+x'], w: 0.9, h: 1.6, text: '점프', textEn: 'HOP', emblem: 'diamond', bg: '#12062a', fg: '#c9a0ff' }
];

export default {
  id: 'hopneon',
  name: '네온 옥상 점프 코스',
  nameEn: 'Neon Rooftop Hop',
  desc: '밤의 번화가 옥상을 건너는 어려운 점프 코스. 실외기와 간판 머리, 폭 0.7 m 배관을 밟고 30 m 높이까지 올라 전파탑 옥상에 닿는다.', descEn: 'A hard jump course across downtown rooftops at night: AC units, sign tops and 0.7 m pipes, climbing to 30 m and the radio mast roof.',
  tag: '점프맵 · 어려움', tagEn: 'Jump Map · Hard',
  size: { x: 80, z: 52 },
  rulesets: ['knife'],
  modes: ['jump'],
  theme: {
    sky: '#1a1f4a', skyTop: '#05060f', fog: [40, 170], sunDir: [-0.3, 0.8, 0.5],
    sunColor: '#9fb6ff', sunIntensity: 0.7, ambient: 0.9, ground: 'asphalt'
  },
  jump: {
    difficulty: 'hard',
    killY: 18.6,
    start,
    checkpoints: [cp1, cp2, cp3, cp4],
    finish,
    route,
    par: 60,
    shortcuts: [
      { id: 'pad', name: '분홍 발판', nameEn: 'Pink Pad', desc: '옥상 3 남쪽 가장자리 아래 발코니의 숨은 발판이 옥상 4와 안테나 받침을 건너뛰어 옥상 5로 날린다', descEn: 'A hidden pad on the balcony below the south edge of roof 3 skips roof 4 and the antenna bases, flying straight to roof 5' },
      { id: 'pipe', name: '배관 직행', nameEn: 'Straight to the Pipe', desc: '옥상 2 남쪽 끝에서 물탱크를 밟지 않고 배관 머리로 바로 뛰어내린다', descEn: 'From the south edge of roof 2, drop straight onto the pipe and skip the water tank' }
    ]
  },
  spawns: { owner: startSpawns(start, E), charterer: startSpawns(start, E), ffa: [] },
  solids: [
    ...stations,
    ...ring(roof1, 'neon_cyan', 0.4), ...ring(roof2, 'neon_cyan', 0.5), ...ring(roof3, 'neon_cyan', 0.5), ...ring(roof5, 'neon_cyan', 0.4), ...ring(finishPad, 'neon_pink', 0),
    ...dressing
  ].flat(Infinity),
  decor,
  pads: [PAD_MAIN, PAD_SECRET],
  portals: [], secrets: [], props: [], movers: []
};
