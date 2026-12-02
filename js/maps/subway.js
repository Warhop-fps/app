/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 전용 맵 '지하철 환승역'(Transfer Station). 2층 역사(대합실·역무실·개찰구)에서 시작해,
 *          스테이지마다 양쪽 선로로 들어오는 열차에서 쏟아지는 좀비를 막는다(요청 2026-12-02).
 *          1층 섬식 승강장의 양쪽 끝은 스크린 도어라 선로로 넘어갈 수 없다. 열차가 서면 스크린 도어와 열차 문이 열리고
 *          좀비가 그 문으로 나오며, 다 나오면 문이 닫히고 열차가 떠난다(director.js 열차 단계, horde.train).
 *          승강장 양 끝 계단과 가운데 엘리베이터로 2층과 오르내린다.
 */
import { box, wall, doorwayWall, stairs } from './kit.js';

// 방위: 북 = -z, 남 = +z. y 0 = 1층 승강장 바닥, y 5.9 = 2층 역사 바닥.
//
//  1층(승강장)                                   2층(역사)
//  z -11 ┌──────── 북쪽 선로(열차 →) ────────┐    ┌────────────────────────────────────────┐
//  z -5.5│▔▔▔▔▔▔ 스크린 도어 · 문 7곳 ▔▔▔▔▔▔│    │ 안내 ▣  역무실 ▣▣   ▦ 개찰구 ▦  발매기 ▣│
//        │  기둥 ▪  ▪  ▪   ▪  ▪  ▪            │    │   ║계단 구멍║   ▤엘리베이터   ║계단 구멍║│
//  z   0 │ ◢계단◣   ▤엘리베이터   ◢계단◣      │    │        사람 스폰 ▫▫▫▫▫▫                  │
//  z  5.5│▁▁▁▁▁▁ 스크린 도어 · 문 7곳 ▁▁▁▁▁▁│    │                                        │
//  z  11 └──────── 남쪽 선로(← 열차) ────────┘    └────────────────────────────────────────┘
//
//  선로는 스크린 도어 너머라 사람·좀비 모두 들어가지 않는다(문간도 보이지 않는 clip으로 막는다). 좀비 문은 승강장 쪽 스크린 도어 바로 앞이고,
//  사람 스폰은 2층이라 바닥판이 시선을 가린다.

/* ---------------- 치수 ---------------- */

const HALF_X = 33;
const HALF_Z = 13;
const HALL_X = 30;        // 역사 양 끝 벽 중심선의 x
const HALL_Z = 11.3;      // 역사 남북 벽 중심선의 z
const T = 0.3;            // 벽 두께
const EDGE = 5.5;         // 스크린 도어 줄(승강장 끝)의 |z|
const TRACK_C = 8.3;      // 선로 가운데 |z|
const TRACK_Y = -0.4;     // 선로 바닥
const SLAB_B = 5.6;       // 1층 천장(2층 바닥판 밑면)
const SLAB_T = 5.9;       // 2층 바닥
const ROOF = 10.2;        // 2층 천장 밑면
const DOOR_X = [-21, -14, -7, 0, 7, 14, 21];   // 스크린 도어·열차 문 가운데 x
const DOOR_W = 2;         // 스크린 도어 문간 폭
const SD_TOP = 2.3;       // 스크린 도어 유리 높이(그 위는 철 머리판)
const STAIR_X0 = 17, STAIR_X1 = 27, STAIR_HW = 1.6;   // 양 끝 계단(x ±17 → ±27로 오른다, 폭 3.2)
const ELEV_HW = 1.25;     // 엘리베이터 칸 반폭(x·z, 가운데 0,0)

const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);
const look = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
/** 남북 거울: z를 뒤집은 rect */
const both = (fn) => [fn(1), fn(-1)].flat();

/* ---------------- 역사 껍데기: 벽 · 천장 · 선로 ---------------- */

const shell = [
  // 남북 벽(선로 바닥 밑부터 2층 천장까지)
  wall(-HALL_X - T, -HALL_Z, HALL_X + T, -HALL_Z, ROOF - TRACK_Y + 0.3, T, 'tile', TRACK_Y - 0.3),
  wall(-HALL_X - T, HALL_Z, HALL_X + T, HALL_Z, ROOF - TRACK_Y + 0.3, T, 'tile', TRACK_Y - 0.3),
  // 양 끝 벽: 1층은 선로 자리에 열차가 드나드는 굴 입구, 2층은 막힌 벽
  doorwayWall(-HALL_X, -HALL_Z, -HALL_X, HALL_Z, SLAB_B - TRACK_Y, T, 'tile', { at: [-TRACK_C, TRACK_C], w: 3.8, top: 4.3, y: TRACK_Y }),
  doorwayWall(HALL_X, -HALL_Z, HALL_X, HALL_Z, SLAB_B - TRACK_Y, T, 'tile', { at: [-TRACK_C, TRACK_C], w: 3.8, top: 4.3, y: TRACK_Y }),
  wall(-HALL_X, -HALL_Z, -HALL_X, HALL_Z, ROOF - SLAB_B + 0.3, T, 'tile', SLAB_B),
  wall(HALL_X, -HALL_Z, HALL_X, HALL_Z, ROOF - SLAB_B + 0.3, T, 'tile', SLAB_B),
  // 2층 천장
  rect(-HALL_X - T, -HALL_Z - T / 2, HALL_X + T, HALL_Z + T / 2, ROOF, ROOF + 0.4, 'concrete'),
  // 선로(0.4 m 낮은 바닥, 굴 속까지 이어진다)
  ...both((s) => rect(-HALF_X, s > 0 ? EDGE : -HALL_Z, HALF_X, s > 0 ? HALL_Z : -EDGE, TRACK_Y - 0.3, TRACK_Y, 'stone'))
].flat();

// 굴 속(역사 벽 바깥 ~ 맵 끝): 선로를 남북 벽으로 두르고 끝을 막고 천장을 덮는다. 열차는 이 어둠 속으로 들어갔다 나온다
const pocket = (east, zc) => {
  const xa = east ? HALL_X + T / 2 : -HALF_X, xb = east ? HALF_X : -HALL_X - T / 2;
  const z0 = zc - 2.2, z1 = zc + 2.2, top = 4.6;
  return [
    rect(xa, z0 - T, xb, z0, TRACK_Y, top, 'concrete'),
    rect(xa, z1, xb, z1 + T, TRACK_Y, top, 'concrete'),
    rect(east ? HALF_X - T : -HALF_X, z0, east ? HALF_X : -HALF_X + T, z1, TRACK_Y, top, 'metal_dark'),
    rect(xa, z0 - T, xb, z1 + T, top, top + 0.3, 'concrete')
  ];
};
const tunnels = [pocket(true, -TRACK_C), pocket(true, TRACK_C), pocket(false, -TRACK_C), pocket(false, TRACK_C)].flat();

/* ---------------- 스크린 도어(남북 승강장 끝) ---------------- */

/**
 * 한쪽(s = 1 남, -1 북) 스크린 도어 줄: 문간 사이 유리판, 문간 기둥, 철 머리판, 양 끝 막힌 벽, 그리고 줄 전체를 덮는 보이지 않는 막이(clip).
 * 문짝(미닫이 유리 두 장)은 움직이므로 좀비 화면(horde/view.js)이 그린다. 막이 때문에 문이 열려도 선로로 넘어갈 수 없다
 */
const screenDoors = (s) => {
  const z = s * EDGE, a = z - 0.05, b = z + 0.05;
  const out = [rect(-HALL_X, z - 0.12, HALL_X, z + 0.12, 0, SLAB_B, 'clip')];
  let cur = -28;
  for (const d of DOOR_X) {
    out.push(rect(cur, a, d - DOOR_W / 2, b, 0, SD_TOP, 'glass'));
    out.push(rect(d - DOOR_W / 2 - 0.08, z - 0.1, d - DOOR_W / 2, z + 0.1, 0, SD_TOP, 'steel'));
    out.push(rect(d + DOOR_W / 2, z - 0.1, d + DOOR_W / 2 + 0.08, z + 0.1, 0, SD_TOP, 'steel'));
    cur = d + DOOR_W / 2;
  }
  out.push(rect(cur, a, 28, b, 0, SD_TOP, 'glass'));
  out.push(rect(-28, z - 0.14, 28, z + 0.14, SD_TOP, SD_TOP + 0.45, 'steel'));
  out.push(rect(-HALL_X, z - 0.15, -28, z + 0.15, 0, SLAB_B, 'tile'), rect(28, z - 0.15, HALL_X, z + 0.15, 0, SLAB_B, 'tile'));
  return out;
};
const doors = both(screenDoors);

/* ---------------- 1층 섬식 승강장 ---------------- */

const PILLAR_X = [-12.5, -4.5, 4.5, 12.5];
const platform = [
  // 기둥(2층 바닥판까지)
  ...PILLAR_X.flatMap((x) => [-3.1, 3.1].map((z) => rect(x - 0.4, z - 0.4, x + 0.4, z + 0.4, 0, SLAB_B, 'tile'))),
  // 양 끝 계단(바깥쪽으로 오른다)
  ...stairs((STAIR_X0 + STAIR_X1) / 2, 0, 0, STAIR_X1 - STAIR_X0, SLAB_T, STAIR_HW * 2, '+x', 'stone'),
  ...stairs(-(STAIR_X0 + STAIR_X1) / 2, 0, 0, STAIR_X1 - STAIR_X0, SLAB_T, STAIR_HW * 2, '-x', 'stone'),
  // 계단 끝 너머(벽까지)는 2층 바닥과 같은 높이의 계단참
  rect(STAIR_X1, -STAIR_HW, HALL_X - T / 2, STAIR_HW, 0, SLAB_B, 'stone'),
  rect(-HALL_X + T / 2, -STAIR_HW, -STAIR_X1, STAIR_HW, 0, SLAB_B, 'stone'),
  // 의자(앉으면 가려진다)·쓰레기통·자판기
  ...[-8.5, 8.5].flatMap((x) => [-3.1, 3.1].map((z) => rect(x - 1.1, z - 0.3, x + 1.1, z + 0.3, 0, 0.5, 'steel'))),
  rect(-17.6, -0.5, -16.6, 0.5, 0, 1.9, 'container_red'),
  rect(16.6, -0.5, 17.6, 0.5, 0, 1.9, 'white')
];

/* ---------------- 엘리베이터(가운데, 두 층을 오르내린다) ---------------- */

// 승강로: 동·서·남 세 면을 유리로 두르고 북쪽(-z)은 열려 있다(두 층 모두 북쪽에서 탄다)
const E = ELEV_HW;
const elevatorShaft = [
  rect(-E - 0.12, -E, -E, E + 0.12, 0, ROOF, 'glass'),
  rect(E, -E, E + 0.12, E + 0.12, 0, ROOF, 'glass'),
  rect(-E, E, E, E + 0.12, 0, ROOF, 'glass'),
  // 모서리 철 기둥
  ...[[-E - 0.12, -E - 0.12], [E, -E - 0.12], [-E - 0.12, E], [E, E]].map(([x, z]) => rect(x, z, x + 0.12, z + 0.12, 0, ROOF, 'steel'))
];
const ELEVATOR = { id: 'elevator', x: 0, y: -0.3, z: 0, w: E * 2 - 0.05, h: 0.3, d: E * 2 - 0.05, mat: 'steel', axis: 'y', dist: SLAB_T, period: 16, hold: 4, phase: 0 };

/* ---------------- 2층 바닥판(계단·엘리베이터 구멍을 뺀다) ---------------- */

const X_IN = HALL_X - T / 2, Z_IN = HALL_Z - T / 2;
const slab = [
  rect(-X_IN, -Z_IN, X_IN, -STAIR_HW, SLAB_B, SLAB_T, 'concrete'),
  rect(-X_IN, STAIR_HW, X_IN, Z_IN, SLAB_B, SLAB_T, 'concrete'),
  rect(-X_IN, -STAIR_HW, -STAIR_X1, STAIR_HW, SLAB_B, SLAB_T, 'concrete'),
  rect(-STAIR_X0, -STAIR_HW, -E, STAIR_HW, SLAB_B, SLAB_T, 'concrete'),
  rect(E, -STAIR_HW, STAIR_X0, STAIR_HW, SLAB_B, SLAB_T, 'concrete'),
  rect(STAIR_X1, -STAIR_HW, X_IN, STAIR_HW, SLAB_B, SLAB_T, 'concrete'),
  rect(-E, -STAIR_HW, E, -E, SLAB_B, SLAB_T, 'concrete'),
  rect(-E, E, E, STAIR_HW, SLAB_B, SLAB_T, 'concrete')
];
// 계단 구멍 난간(구멍의 낮은 쪽 끝과 긴 두 변)
const RAIL = 1.05;
const rails = [1, -1].flatMap((s) => {
  const a = s * STAIR_X0, b = s * STAIR_X1, x0 = Math.min(a, b), x1 = Math.max(a, b);
  return [
    rect(x0, -STAIR_HW - 0.1, x1, -STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel'),
    rect(x0, STAIR_HW, x1, STAIR_HW + 0.1, SLAB_T, SLAB_T + RAIL, 'steel'),
    s > 0 ? rect(a - 0.1, -STAIR_HW, a, STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel') : rect(a, -STAIR_HW, a + 0.1, STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel')
  ];
});

/* ---------------- 2층 역사: 역무실 · 개찰구 · 발매기 · 안내 ---------------- */

const F = SLAB_T;
const concourse = [
  // 역무실(북서쪽 방, 남쪽 벽 문)
  doorwayWall(-14, -6.6, -5, -6.6, 2.9, 0.15, 'plaster', { at: -9.5, w: 1.3, top: 2.3, y: F }),
  wall(-14, -Z_IN, -14, -6.6, 2.9, 0.15, 'plaster', F),
  wall(-5, -Z_IN, -5, -6.6, 2.9, 0.15, 'plaster', F),
  rect(-13.6, -10.9, -10.4, -10.1, F, F + 0.8, 'wood_dark'),      // 책상
  rect(-12.6, -9.7, -11.8, -9.1, F, F + 0.5, 'steel'),            // 의자
  rect(-6.6, -11, -5.2, -10.4, F, F + 2, 'steel'),                // 사물함
  rect(-8.6, -8.2, -6.6, -7.4, F, F + 0.9, 'wood'),               // 서류 탁자
  // 개찰구(x 10 줄, 문짝 사이 1.4 m로 지나간다)
  ...Array.from({ length: 13 }, (_, i) => -10.85 + i * 1.7).filter((z) => Math.abs(z + 0.15) > 2.2)
    .map((z) => rect(9.4, z, 10.6, z + 0.3, F, F + 1.05, 'steel')),
  // 승차권 발매기와 교통카드 충전기(북쪽 벽)
  ...[19, 21.2, 23.4].map((x) => rect(x, -11, x + 1.6, -10.3, F, F + 1.9, 'white')),
  // 안내 창구(서쪽)
  rect(-25, -8.4, -20.5, -7.6, F, F + 1.1, 'wood_dark'),
  // 대합실 의자(앉으면 가려진다)
  ...[[-8, 8.4], [-3, 8.4], [3, 8.4], [8, 8.4]].map(([x, z]) => rect(x - 1.2, z - 0.3, x + 1.2, z + 0.3, F, F + 0.5, 'steel')),
  // 편의점 매대(남동쪽)
  rect(18, 8.5, 24, 10.9, F, F + 1.4, 'container_red')
].flat();

/* ---------------- 바닥 안전선 ---------------- */

const lines = both((s) => rect(-28, s > 0 ? EDGE - 0.75 : -EDGE + 0.45, 28, s > 0 ? EDGE - 0.45 : -EDGE + 0.75, 0, 0.02, 'yellow'));

/* ---------------- 장식 ---------------- */

const decor = [
  // 선로 레일
  ...[-1, 1].flatMap((s) => [-0.72, 0.72].map((o) => ({ type: 'pipe', from: [-HALF_X, TRACK_Y + 0.07, s * TRACK_C + o], to: [HALF_X, TRACK_Y + 0.07, s * TRACK_C + o], r: 0.05, mat: 'steel' }))),
  // 1층 역 이름판(스크린 도어 머리판 위)과 타는 곳 안내
  { type: 'sign', x: -10.5, y: 3.4, z: -EDGE + 0.2, rotY: 0, w: 6, h: 0.8, text: '한빛 환승역 · Hanbit', textEn: 'Hanbit Station', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'sign', x: 10.5, y: 3.4, z: EDGE - 0.2, rotY: Math.PI, w: 6, h: 0.8, text: '한빛 환승역 · Hanbit', textEn: 'Hanbit Station', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'sign', x: 10.5, y: 3.4, z: -EDGE + 0.2, rotY: 0, w: 3.6, h: 0.6, text: '2호선 ← 시청 방면', textEn: 'Line 2 ← City Hall', bg: '#2f9b3c', fg: '#ffffff' },
  { type: 'sign', x: -10.5, y: 3.4, z: EDGE - 0.2, rotY: Math.PI, w: 3.6, h: 0.6, text: '2호선 → 강변 방면', textEn: 'Line 2 → Riverside', bg: '#2f9b3c', fg: '#ffffff' },
  { type: 'sign', x: 17, y: 4.3, z: 0, rotY: -Math.PI / 2, w: 2.6, h: 0.5, text: '나가는 곳 · 역무실 ↑', textEn: 'Exit · Station Office ↑', bg: '#f2c12e', fg: '#1d1d1b' },
  { type: 'sign', x: -17, y: 4.3, z: 0, rotY: Math.PI / 2, w: 2.6, h: 0.5, text: '나가는 곳 · 역무실 ↑', textEn: 'Exit · Station Office ↑', bg: '#f2c12e', fg: '#1d1d1b' },
  { type: 'sign', x: 0, y: 2.6, z: -E - 0.14, rotY: 0, w: 1.6, h: 0.4, text: '엘리베이터', textEn: 'Elevator', bg: '#20323f', fg: '#ffffff' },
  // 2층 안내
  { type: 'sign', x: -9.5, y: F + 2.6, z: -6.5, rotY: 0, w: 2, h: 0.45, text: '역무실', textEn: 'Station Office', bg: '#20323f', fg: '#ffffff' },
  { type: 'sign', x: 10, y: F + 3, z: -Z_IN + 0.06, rotY: 0, w: 3.4, h: 0.6, text: '개찰구 · 타는 곳 ↓', textEn: 'Gates · Platforms ↓', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'sign', x: 21, y: F + 2.6, z: -Z_IN + 0.06, rotY: 0, w: 4.2, h: 0.5, text: '승차권 발매 · 교통카드 충전', textEn: 'Tickets · Card Top-up', bg: '#f2f2ee', fg: '#20323f' },
  { type: 'sign', x: -22.75, y: F + 2.2, z: -Z_IN + 0.06, rotY: 0, w: 2.4, h: 0.5, text: '안내', textEn: 'Information', bg: '#2f9b3c', fg: '#ffffff' },
  { type: 'sign', x: 0, y: F + 2.6, z: -E - 0.14, rotY: 0, w: 1.6, h: 0.4, text: '엘리베이터', textEn: 'Elevator', bg: '#20323f', fg: '#ffffff' },
  { type: 'sign', x: 0, y: F + 3, z: Z_IN - 0.06, rotY: Math.PI, w: 5, h: 0.6, text: '대합실 · 출구 폐쇄', textEn: 'Concourse · Exits Sealed', bg: '#a3201b', fg: '#fff3e6' },
  { type: 'banner', x: -28.5, y: F + 2.2, z: 0, rotY: Math.PI / 2, w: 2.6, h: 1, text: '운행 중단', textEn: 'Out of Service', bg: '#a3201b', fg: '#fff3e6' },
  // 조명: 1층·2층 실제 조명 넷씩, 천장 형광등 띠
  ...[-18, -6, 6, 18].map((x) => ({ type: 'light', x, y: SLAB_B - 0.3, z: 0, color: '#e9f3ff', intensity: 1.4, dist: 16 })),
  ...[-18, -6, 6, 18].map((x) => ({ type: 'light', x, y: ROOF - 0.3, z: 4, color: '#fff4e0', intensity: 1.3, dist: 18 })),
  ...[-3.1, 3.1].map((z) => ({ type: 'pipe', from: [-26, SLAB_B - 0.08, z], to: [26, SLAB_B - 0.08, z], r: 0.06, mat: 'neon_cyan' })),
  ...[-6, 6].map((z) => ({ type: 'pipe', from: [-26, ROOF - 0.08, z], to: [26, ROOF - 0.08, z], r: 0.06, mat: 'neon_cyan' }))
];

/* ---------------- 스폰 ---------------- */

// 사람: 2층 대합실 여섯 자리(엘리베이터 남쪽). 계단 쪽을 나눠 본다
const people = [
  { x: -4, y: F, z: 3.8, rotY: Math.PI / 2 }, { x: 4, y: F, z: 3.8, rotY: -Math.PI / 2 },
  { x: -4, y: F, z: 6, rotY: Math.PI / 2 }, { x: 4, y: F, z: 6, rotY: -Math.PI / 2 },
  { x: -1.6, y: F, z: 5, rotY: Math.PI / 2 }, { x: 1.6, y: F, z: 5, rotY: -Math.PI / 2 }
];

// 좀비 문: 양쪽 스크린 도어 문간 바로 앞(승강장 쪽). 열차 문이 열리면 여기서 나온다
const GATES = [-1, 1].flatMap((s) => DOOR_X.map((x, i) => ({
  id: `door_${s < 0 ? 'n' : 's'}${i + 1}`,
  name: `${s < 0 ? '북쪽' : '남쪽'} 승강장 ${i + 1}번 문`, nameEn: `${s < 0 ? 'North' : 'South'} Platform Door ${i + 1}`,
  x, z: s * (EDGE - 0.8), rotY: look(x, s * (EDGE - 0.8), x, 0)
})));

/**
 * 열차(요청 2026-12-02): 스테이지가 시작하면 양쪽 선로로 열차가 들어와 서고(arriveMs), 스크린 도어·열차 문이 열리고(openMs) 좀비가 그 문으로 나온다.
 * 그 스테이지의 좀비가 다 나오면 waitMs 뒤 문이 닫히고(closeMs) 열차가 떠난다(departMs). 방장(director.js)이 단계를 정하고 화면(horde/view.js)이 그린다.
 * tracks: 선로 가운데 z와 들어오는 방향(+1 = 서 → 동), edge: 스크린 도어 줄의 |z|, doors: 문 가운데 x, x0~x1: 선 열차의 길이
 */
const TRAIN = {
  tracks: [{ z: -TRACK_C, dir: 1 }, { z: TRACK_C, dir: -1 }],
  edge: EDGE, doors: DOOR_X, doorW: DOOR_W, doorH: SD_TOP, x0: -28.5, x1: 28.5, y: TRACK_Y,
  arriveMs: 4500, openMs: 1200, waitMs: 1500, closeMs: 1200, departMs: 4500
};

export default {
  id: 'subway',
  name: '지하철 환승역',
  nameEn: 'Transfer Station',
  desc: '운행이 끊긴 지하 환승역. 2층 대합실에서 시작해, 스테이지마다 양쪽 선로로 들어오는 열차에서 쏟아지는 좀비를 막는다. 승강장 양 끝은 스크린 도어로 막혀 있고, 양 끝 계단과 가운데 엘리베이터로 오르내린다.', descEn: 'A dead underground transfer station. Start in the upper concourse and hold off the zombies that pour out of the trains pulling in on both tracks every stage. Screen doors seal off the tracks; stairs at both ends and a central elevator connect the two floors.',
  tag: '좀비 전용', tagEn: 'Zombies Only',
  size: { x: HALF_X * 2, z: HALF_Z * 2 },
  rulesets: ['classic'],
  modes: ['zombie'],
  horde: { gates: GATES, train: TRAIN },
  theme: {
    // 천장이 덮여 하늘과 해는 보이지 않는다. 하늘색은 실내 간접광 색으로만 쓰인다
    sky: '#3a4254', skyTop: '#a7b3c6', fog: [30, 110], sunDir: [0.15, 0.95, 0.2],
    sunColor: '#d4def0', sunIntensity: 0.4, ambient: 1.2, ground: 'tile'
  },
  spawns: {
    owner: people,
    charterer: GATES.map(({ x, z, rotY }) => ({ x, z, rotY })),
    ffa: []
  },
  solids: [...shell, ...tunnels, ...doors, ...platform, ...elevatorShaft, ...slab, ...rails, ...concourse, ...lines],
  decor,
  pads: [],
  portals: [],
  secrets: [],
  props: [
    { type: 'crate', x: -24, y: F, z: 9.5, size: 0.8 },
    { type: 'barrel', x: 26, y: F, z: -6 }
  ],
  movers: [ELEVATOR]
};
