/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 철골 점프 코스(Steel Frame Hop). 점프맵 보통 코스로, 짓고 있는 건물의 철골을 6 m 높이에서 한 바퀴 돌아 오르며 발판·좁은 보·턱 오르기·점프 발판을 거쳐 코어 옥상에 닿는다.
 */
import { box, cyl } from './kit.js';
import { slab, on, ring, zoneOn, startSpawns } from './jumpkit.js';

// 방위: 북 = -z, 동 = +x. 가운데 콘크리트 코어(8 × 8 m)를 시계 반대 방향으로 돌며 오른다. 크기 44 × 42 m.
//
//                    북면 (9.0 → 9.4 m)                      z -14
//      ┌ 북서 데크 ┐  발판 덱  보 머리  보 머리  보 머리  ┌ 북동 데크 ┐
//      │ CP3 13.0  │◀═(점프 발판)═ ◀──── ◀──── ◀──── ◀────│ CP2  9.0  │   z -12
//      └─────┬─────┘                                       └─────▲─────┘
//    서면    ▼ 발판(13.0)        ┌─────────────┐   (숨은 갈고리) 비계 탑(9.0) ← 턱 오르기 1.8 m
//  (13 → 12.4)  (숨은 평형추)    │  코어 옥상   │                철근 더미(7.2)      동면 (6.5 → 9.0 m)
//            ▼ 발판(12.4)═좁은 보═▶│ 도착 13.4 m │                발판(7.2)
//                                └─────────────┘                    ▲
//      ┌ 출발 데크 ┐                                          ┌ 남동 데크 ┐
//      │   6.0 m   │──▶ 발판 ──▶ 발판(6.5) ═ 좁은 보(1 m) ═ ──▶│ CP1  6.5  │   z 10
//      └───────────┘                                          └───────────┘
//           x -14        -4        2          7                  14.8
//                    남면 (6.0 → 6.5 m)
//
// 뛰는 폭(가장자리 사이) 2.0 ~ 3.0 m, 오르는 높이 1.0 m 이하(점프), 1.8 m(턱 오르기). 걷는 속도(칼 5.7 m/s)로 평지 4.5 m, 1 m 위로는 3.6 m를 건넌다.
// 발판보다 1 m쯤 아래가 낙하 높이이고, 체크포인트를 지나면 그 층에 맞춰 올라간다(아래층 발판에 떨어져도 바로 되돌아온다).
// 숨은 지름길 둘:
//   1) 동면: 철근 더미 북서쪽 모서리 너머에 타워 크레인 갈고리 발판이 매달려 있다. 거기서 북면 첫 보 머리로 뛰면 비계 탑(턱 오르기)과 북동 데크를 건너뛴다.
//   2) 서면: 첫 발판에서 코어 쪽으로 크레인 평형추가 떠 있다. 평형추를 밟고 코어 옥상으로 바로 뛰면(3.2 m, 0.8 m 위) 좁은 보를 건너뛴다.

const E = -Math.PI / 2, W = Math.PI / 2, N = 0, S = Math.PI;
const L1 = 6.0;                 // 출발 층 높이
const DECK_T = 0.3;             // 데크·발판 두께

/** 떠 있는 판(윗면 top, 두께 t). 기둥은 꾸밈으로 따로 세운다 */
const deck = (x0, z0, x1, z1, top, mat = 'concrete', t = DECK_T) => slab(x0, z0, x1, z1, top, mat, top - t);
const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);
/** H형강 기둥(땅에서 top까지) */
const column = (x, z, top, s = 0.4) => rect(x - s / 2, z - s / 2, x + s / 2, z + s / 2, 0, top, 'steel');

/* ---------------- 발판 (순서대로) ---------------- */

// 남면
const startDeck = deck(-17, 7, -9, 13, L1);
const plankS1 = deck(-6.4, 8.6, -3.4, 11.4, L1, 'wood', 0.2);
const plankS2 = deck(-0.6, 8.9, 2.4, 11.5, 6.5, 'wood', 0.2);
const beamS = deck(2.4, 9.7, 9.8, 10.7, 6.5, 'steel', 0.35);                 // 폭 1.0 m 보
const deckSE = deck(12.6, 8, 17, 12.4, 6.5);
// 동면
const plankE = deck(13.4, 2.2, 16.2, 5.0, 7.2, 'wood', 0.2);
const rebar = deck(13.6, -5.4, 16, -0.8, 7.2, 'rust', 0.5);                  // 철근 더미(위가 평평한 묶음)
const tower = slab(13.2, -8.4, 16.4, -5.4, 9.0, 'yellow', 7.2 - 0.5);        // 비계 탑: 철근 더미에 붙은 1.8 m 턱
const deckNE = deck(12.6, -14.6, 17, -10.8, 9.0);
// 북면
const headN1 = deck(8.2, -13.2, 9.8, -11.6, 8.6, 'steel', 0.4);
const headN2 = deck(3.8, -12.8, 5.4, -11.2, 9.0, 'steel', 0.4);
const headN3 = deck(-0.8, -13.4, 0.8, -11.8, 9.4, 'steel', 0.4);
const padDeck = deck(-6.6, -14.2, -2.8, -10.6, 9.4);
const deckNW = deck(-17, -15, -11.4, -9.6, 13.0);
// 서면
const plankW1 = deck(-15, -6.6, -12.4, -4.2, 13.0, 'wood', 0.2);
const plankW2 = deck(-14.6, -1.3, -12.2, 0.9, 12.4, 'wood', 0.2);
const beamW = deck(-12.2, -0.65, -6.4, 0.25, 12.4, 'steel', 0.35);           // 폭 0.9 m 보
const core = slab(-4, -4, 4, 4, 13.4, 'concrete', 0);                        // 코어(도착은 옥상)
// 지름길
const hook = deck(10.2, -7.6, 11.4, -6.4, 8.1, 'yellow', 0.5);
const counter = deck(-8.8, -5.7, -7.2, -4.1, 12.6, 'concrete', 0.9);

const stations = [startDeck, plankS1, plankS2, beamS, deckSE, plankE, rebar, tower, deckNE, headN1, headN2, headN3, padDeck, deckNW, plankW1, plankW2, beamW, core, hook, counter];

const PAD = { x: -5, y: 9.4, z: -12.4, w: 2.2, d: 2.2, target: [-14, 13.0, -12.3], apex: 2.4, color: '#ffb340' };

/* ---------------- 꾸밈 도형 ---------------- */

const dressing = [
  // 철골 기둥: 데크와 발판을 받친다
  [[-16.6, 7.4], [-9.4, 7.4], [-16.6, 12.6], [-9.4, 12.6]].map(([x, z]) => column(x, z, L1 - DECK_T)),
  column(-4.9, 10, L1 - 0.2), column(0.9, 10.2, 6.3), column(6, 10.2, 6.15), column(9.6, 10.2, 6.15),
  [[13, 8.4], [16.6, 8.4], [13, 12], [16.6, 12]].map(([x, z]) => column(x, z, 6.5 - DECK_T)),
  column(14.8, 3.6, 7.0), column(14.8, -3, 6.7), column(13.5, -8.1, 6.7, 0.3), column(16.1, -5.7, 6.7, 0.3),
  [[13, -14.2], [16.6, -14.2], [13, -11.2], [16.6, -11.2]].map(([x, z]) => column(x, z, 9.0 - DECK_T)),
  column(9, -12.4, 8.2), column(4.6, -12, 8.6), column(0, -12.6, 9.0),
  [[-6.2, -13.8], [-3.2, -13.8], [-6.2, -11], [-3.2, -11]].map(([x, z]) => column(x, z, 9.4 - DECK_T, 0.3)),
  [[-16.6, -14.6], [-11.8, -14.6], [-16.6, -10], [-11.8, -10]].map(([x, z]) => column(x, z, 13.0 - DECK_T)),
  column(-13.7, -5.4, 12.8), column(-13.4, -0.2, 12.2), column(-9.4, -0.2, 12.05, 0.3),
  // 남면·북면을 따라가는 긴 보(발판 아래 뼈대)
  rect(-17, 9.8, 17, 10.2, 4.3, 4.7, 'steel'), rect(14.6, -15, 15, 12.4, 4.3, 4.7, 'steel'),
  rect(-17, -12.6, 17, -12.2, 4.3, 4.7, 'steel'), rect(-14.2, -15, -13.8, 13, 4.3, 4.7, 'steel'),
  // 출발 데크: 안전 난간(뒤·옆), 자재 더미, 현장 사무소 상자
  rect(-17, 7, -16.8, 13, L1, L1 + 1.1, 'yellow'), rect(-17, 7, -9, 7.2, L1, L1 + 1.1, 'yellow'), rect(-17, 12.8, -11, 13, L1, L1 + 1.1, 'yellow'),
  rect(-16.4, 7.6, -14.4, 9, L1, L1 + 0.9, 'wood'),
  // 남동·북동·북서 데크의 바깥 난간(낮은 띠)
  rect(16.8, 8, 17, 12.4, 6.5, 7.6, 'yellow'), rect(12.6, 12.2, 17, 12.4, 6.5, 7.6, 'yellow'),
  rect(16.8, -14.6, 17, -10.8, 9.0, 10.1, 'yellow'), rect(12.6, -14.6, 17, -14.4, 9.0, 10.1, 'yellow'),
  rect(-17, -15, -16.8, -9.6, 13.0, 14.1, 'yellow'), rect(-17, -15, -11.4, -14.8, 13.0, 14.1, 'yellow'),
  // 코어: 옥상 턱 없이 평평하다. 옆면의 창 구멍 대신 어두운 띠, 옥상 귀퉁이의 철근 다발
  rect(-4.05, -4.05, 4.05, 4.05, 4.2, 4.5, 'metal_dark'), rect(-4.05, -4.05, 4.05, 4.05, 8.6, 8.9, 'metal_dark'),
  [[-3.6, -3.6], [3.6, -3.6], [3.6, 3.6]].map(([x, z]) => cyl(x, 13.4, z, 0.08, 1.4, 'rust')),
  // 타워 크레인: 마스트(북동쪽 바깥), 팔, 평형추 팔. 갈고리 발판과 평형추가 여기 매달린다
  rect(18.6, -9.4, 20.2, -7.8, 0, 19, 'yellow'),
  rect(-10, -9.1, 20.4, -8.1, 19, 19.8, 'yellow'),
  rect(18.2, -9.8, 20.6, -7.4, 19.8, 21.4, 'white'),
  // 바닥 현장: 자재, 컨테이너 사무소, 울타리
  rect(-21.6, -20.6, 21.6, -20.2, 0, 2.2, 'steel'), rect(-21.6, 20.2, 21.6, 20.6, 0, 2.2, 'steel'),
  rect(-21.8, -20.6, -21.4, 20.6, 0, 2.2, 'steel'), rect(21.4, -20.6, 21.8, 20.6, 0, 2.2, 'steel'),
  rect(-20, 15, -13.9, 17.44, 0, 2.6, 'container_red'), rect(-12, 15.4, -5.9, 17.84, 0, 2.6, 'white'),
  rect(6, 14.6, 12, 18, 0, 1.2, 'rust'), rect(-20, -18.4, -14, -15.6, 0, 1.6, 'wood'),
  cyl(8, 0, -17.4, 1.6, 2.4, 'concrete'), cyl(11.8, 0, -17.8, 1.2, 1.8, 'concrete'),
  // 멀리 보이는 건물
  rect(-70, -64, -44, -40, 0, 26, 'concrete'), rect(40, -70, 70, -44, 0, 34, 'glass'), rect(-64, 44, -34, 70, 0, 20, 'brick'),
  rect(44, 40, 76, 66, 0, 28, 'concrete'), rect(-16, -80, 14, -58, 0, 18, 'plaster')
];

/* ---------------- 체크포인트 · 길 ---------------- */

const cp1 = zoneOn(deckSE, N, { id: 'southeast', name: '남동 데크', nameEn: 'Southeast Deck', killY: 5.3 });
const cp2 = zoneOn(deckNE, W, { id: 'northeast', name: '북동 데크', nameEn: 'Northeast Deck', killY: 7.4 });
const cp3 = zoneOn(deckNW, S, { id: 'northwest', name: '북서 데크', nameEn: 'Northwest Deck', killY: 11.2 });
const finishPad = slab(-3, -3, 3, 3, core.top, 'clip');
const finish = zoneOn(finishPad, E);

const start = { x: -13, y: L1, z: 10, rotY: E };

const route = [
  [start.x, start.y, start.z],
  on(startDeck, 0.75, 0), on(plankS1), on(plankS2), on(beamS, 0.8, 0), on(deckSE, -0.2, 0), on(deckSE, 0.1, -0.5),
  on(plankE), on(rebar, 0, 0.6), on(rebar, 0, -0.55), on(tower, 0, -0.2), on(deckNE, 0, 0.2), on(deckNE, -0.5, -0.3),
  on(headN1), on(headN2), on(headN3), { p: [PAD.x, PAD.y, PAD.z], pad: true }, PAD.target.slice(), on(deckNW, 0.2, 0.6),
  on(plankW1), on(plankW2, 0.2, 0.2), on(beamW, 0.85, 0), on(core, -0.6, -0.05)
];

/* ---------------- 장식 ---------------- */

const FACE = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };
const SIGN_EN = {
  '출발': 'START', '도착': 'FINISH', '체크포인트 1': 'CHECKPOINT 1', '체크포인트 2': 'CHECKPOINT 2', '체크포인트 3': 'CHECKPOINT 3',
  '철골 점프 코스 · 보통': 'STEEL FRAME HOP · MEDIUM', '안전제일': 'SAFETY FIRST', '앞으로 + 점프 = 턱 오르기': 'Forward + Jump = Climb',
  '점프 발판': 'JUMP PAD', '코어 옥상': 'Core Roof'
};
const sign = (x, y, z, face, w, h, text, bg = '#0d2a45', fg = '#ffffff') => ({ type: 'sign', x, y, z, rotY: FACE[face], w, h, text, textEn: SIGN_EN[text], bg, fg });
const pipe = (from, to, r = 0.05, mat = 'metal_dark') => ({ type: 'pipe', from, to, r, mat });
const lamp = (x, y, z, color, r = 0.14) => ({ type: 'lantern', x, y, z, r, cord: 0, color });
const CYAN = '#35e0ff', PINK = '#ff5fa2', AMBER = '#ffb340';

const decor = [
  { type: 'light', x: -13, y: 9, z: 10, color: '#fff2d6', intensity: 1.0, dist: 12 },
  { type: 'light', x: 14.8, y: 11.4, z: -12.6, color: '#fff2d6', intensity: 1.0, dist: 12 },
  { type: 'light', x: -14.2, y: 15.6, z: -12.3, color: '#ffe2bd', intensity: 1.1, dist: 12 },
  { type: 'light', x: 0, y: 16, z: 0, color: '#ffd6e4', intensity: 1.3, dist: 14 },
  sign(-16.75, L1 + 2.2, 10, '+x', 5, 0.9, '철골 점프 코스 · 보통'),
  pipe([-16.75, L1 + 1.1, 8], [-16.75, L1 + 1.75, 8], 0.05, 'yellow'), pipe([-16.75, L1 + 1.1, 12], [-16.75, L1 + 1.75, 12], 0.05, 'yellow'),
  sign(-13, L1 + 0.55, 7.25, '+z', 2.2, 0.7, '출발', '#ffd21f', '#111418'),
  sign(16.75, 7.05, 10.2, '-x', 2.6, 0.7, '체크포인트 1', '#0f2233', CYAN),
  sign(14.8, 8.3, -8.35, '+z', 3, 0.6, '앞으로 + 점프 = 턱 오르기', '#ffd21f', '#111418'),
  sign(16.75, 9.55, -12.7, '-x', 2.6, 0.7, '체크포인트 2', '#0f2233', CYAN),
  sign(-4.7, 10.5, -14.15, '+z', 2.4, 0.6, '점프 발판', '#2b1a00', AMBER),
  pipe([-5.8, 9.4, -14.15], [-5.8, 10.2, -14.15], 0.04), pipe([-3.6, 9.4, -14.15], [-3.6, 10.2, -14.15], 0.04),
  sign(-16.75, 13.55, -12.3, '+x', 2.6, 0.7, '체크포인트 3', '#0f2233', CYAN),
  sign(3.9, 14.5, 0, '-x', 4.4, 1.1, '도착', '#2a0f1f', '#ff8fb8'),
  pipe([3.9, 13.4, -1.8], [3.9, 13.95, -1.8], 0.06), pipe([3.9, 13.4, 1.8], [3.9, 13.95, 1.8], 0.06),
  sign(-4.05, 11.2, 0, '-x', 3, 0.7, '코어 옥상', '#18232d', '#e8f1f7'),
  sign(0, 3, 4.05, '+z', 3.4, 0.9, '안전제일', '#1b4332', '#ffffff'),
  // 체크포인트·도착 등
  lamp(12.9, 8.2, 8.3, CYAN), pipe([12.9, 6.5, 8.3], [12.9, 8.1, 8.3], 0.04),
  lamp(12.9, 10.7, -11.1, CYAN), pipe([12.9, 9.0, -11.1], [12.9, 10.6, -11.1], 0.04),
  lamp(-11.7, 14.7, -9.9, CYAN), pipe([-11.7, 13.0, -9.9], [-11.7, 14.6, -9.9], 0.04),
  lamp(-3.6, 15, -3.6, PINK, 0.18), lamp(3.6, 15, -3.6, PINK, 0.18), lamp(3.6, 15, 3.6, PINK, 0.18),
  // 크레인: 갈고리 줄 둘(갈고리 발판·평형추), 마스트 꼭대기 등
  { type: 'rope', from: [10.8, 19, -8.6], to: [10.8, 8.1, -7], sag: 0, r: 0.03, mat: 'metal_dark' },
  { type: 'rope', from: [-8, 19, -8.6], to: [-8, 12.6, -4.9], sag: 0, r: 0.03, mat: 'metal_dark' },
  lamp(19.4, 21.7, -8.6, '#ff3b30', 0.18), lamp(-9.8, 20, -8.6, '#ff3b30', 0.14),
  // 안전망 줄과 깃발
  { type: 'rope', from: [-9, 6.9, 7.1], to: [12.6, 7.4, 8.1], sag: 0.6, r: 0.02, mat: 'yellow' },
  { type: 'rope', from: [17, 7.5, 8], to: [17, 10, -10.8], sag: 0.8, r: 0.02, mat: 'yellow' },
  { type: 'banner', x: -4.06, y: 7, z: -2, rotY: FACE['-x'], w: 1.4, h: 3, text: '무재해', textEn: 'ZERO HARM', emblem: 'ring', bg: '#1b4332', fg: '#e8f1f7' },
  { type: 'banner', x: 4.06, y: 7, z: 2, rotY: FACE['+x'], w: 1.4, h: 3, text: '무재해', textEn: 'ZERO HARM', emblem: 'ring', bg: '#1b4332', fg: '#e8f1f7' },
  { type: 'crateStack', x: -15.4, y: L1 + 0.9, z: 8.3, rotY: 0.2, size: 0.7, levels: 1 },
  { type: 'crateStack', x: 15.8, y: 9.0, z: -13.6, rotY: -0.2, size: 0.9, levels: 2 },
  { type: 'crateStack', x: 2, y: 0, z: 16, rotY: 0.3, size: 1.1, levels: 2 }
];

export default {
  id: 'hopsteel',
  name: '철골 점프 코스',
  nameEn: 'Steel Frame Hop',
  desc: '짓고 있는 건물의 철골을 한 바퀴 돌아 오르는 보통 점프 코스. 좁은 보, 턱 오르기, 점프 발판을 거쳐 코어 옥상에 닿는다.', descEn: 'A medium jump course spiralling up a building under construction: narrow beams, a ledge climb and a jump pad up to the core roof.',
  tag: '점프맵 · 보통', tagEn: 'Jump Map · Medium',
  size: { x: 44, z: 42 },
  rulesets: ['knife'],
  modes: ['jump'],
  theme: {
    sky: '#bcd9ee', skyTop: '#3d77b8', fog: [60, 230], sunDir: [0.5, 0.78, 0.36],
    sunColor: '#fff1d8', ambient: 0.6, ground: 'sand'
  },
  jump: {
    difficulty: 'medium',
    killY: 5,
    start,
    checkpoints: [cp1, cp2, cp3],
    finish,
    route,
    par: 45,
    shortcuts: [
      { id: 'hook', name: '크레인 갈고리', nameEn: 'Crane Hook', desc: '철근 더미 북서쪽의 갈고리 발판에서 북면 첫 보 머리로 뛰어 비계 탑과 북동 데크를 건너뛴다', descEn: 'From the hook platform off the rebar stack, jump to the first north beam head and skip the scaffold tower and northeast deck' },
      { id: 'counter', name: '평형추', nameEn: 'Counterweight', desc: '서면 첫 발판에서 떠 있는 평형추를 밟고 코어 옥상으로 바로 뛰어 좁은 보를 건너뛴다', descEn: 'From the first west plank, step on the hanging counterweight and jump straight to the core roof, skipping the narrow beam' }
    ]
  },
  spawns: { owner: startSpawns(start, E), charterer: startSpawns(start, E), ffa: [] },
  solids: [
    ...stations,
    ...ring(deckSE, 'neon_cyan', 0.3), ...ring(deckNE, 'neon_cyan', 0.3), ...ring(deckNW, 'neon_cyan', 0.3), ...ring(finishPad, 'neon_pink', 0),
    ...dressing
  ].flat(Infinity),
  decor,
  pads: [PAD],
  portals: [], secrets: [], props: [], movers: []
};
