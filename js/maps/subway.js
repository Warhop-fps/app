/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 전용 맵 '지하철 환승역'(Transfer Station). 2층 역사(대합실·역무실·개찰구)에서 시작해,
 *          스테이지마다 양쪽 선로로 들어오는 열차에서 쏟아지는 좀비를 막는다(요청 2026-12-02).
 *          1층 섬식 승강장의 양쪽 끝은 스크린 도어라 선로로 넘어갈 수 없다. 열차가 서면 스크린 도어와 열차 문이 열리고
 *          좀비가 그 문으로 나오며, 다 나오면 문이 닫히고 열차가 떠난다(director.js 열차 단계, horde.train).
 *          2층으로는 승강장 동쪽 끝 계단으로만 오른다. 서쪽 계단은 무너져 아랫단 두 칸과 매달린 윗단만 남았고(요청 2026-12-03),
 *          가운데 엘리베이터는 고장 나 1층에 멈춘 채 두 층의 문이 열려 있다. 2층 문으로 뛰어내리면 칸 지붕(3.3 m 아래, 낙하 피해 없음)에 서고,
 *          지붕 점검구로 칸 안에 내려가 1층 문으로 나온다(2층으로 가는 내리막 지름길, 올라가는 길은 아니다).
 *          2층(역사·역무실) 천장은 대부분 무너져 하늘이 뚫렸다(요청 2026-12-03, 1층 승강장 천장 = 2층 바닥판은 그대로): 가장자리 턱과 철골 보 셋만 남고,
 *          무너진 콘크리트가 대합실 바닥에 낮게 쌓였다. 사람이 2층에 있으면 하늘을 나는 적(비행 좀비·자폭 새·나는 보스)은 뚫린 구멍 위 하늘에서 내려온다(horde.sky).
 */
import { box, wall, doorwayWall, stairs, clipAbove } from './kit.js';

// 방위: 북 = -z, 남 = +z. y 0 = 1층 승강장 바닥, y 5.9 = 2층 역사 바닥.
//
//  1층(승강장)                                   2층(역사)
//  z -11 ┌──────── 북쪽 선로(열차 →) ────────┐    ┌────────────────────────────────────────┐
//  z -5.5│▔▔▔▔▔▔ 스크린 도어 · 문 7곳 ▔▔▔▔▔▔│    │ 안내 ▣  역무실 ▣▣   ▦ 개찰구 ▦  발매기 ▣│
//        │  기둥 ▪  ▪  ▪   ▪  ▪  ▪            │    │   ║무너진 구멍║  ▤엘리베이터(열림)  ║계단 구멍║│
//  z   0 │ ▒무너진 계단▒ ▤엘리베이터(멈춤) ◢계단◣│    │        사람 스폰 ▫▫▫▫▫▫                  │
//  z  5.5│▁▁▁▁▁▁ 스크린 도어 · 문 7곳 ▁▁▁▁▁▁│    │                                        │
//  z  11 └──────── 남쪽 선로(← 열차) ────────┘    └────────────────────────────────────────┘
//
//  선로는 스크린 도어 너머라 사람·좀비 모두 들어가지 않는다(문간도 보이지 않는 clip으로 막는다). 좀비 문은 승강장 쪽 스크린 도어 바로 앞이고,
//  사람 스폰은 2층이라 바닥판이 시선을 가린다.

/* ---------------- 치수 ---------------- */

const HALF_X = 40;       // 맵 끝(서쪽 2층 출구 통로가 여기서 맵 끝 표시 벽에 막힌다)
const HALF_Z = 13;
const HALL_X = 30;        // 역사 양 끝 벽 중심선의 x
const HALL_Z = 11.3;      // 역사 남북 벽 중심선의 z
const T = 0.3;            // 벽 두께
const EDGE = 5.5;         // 스크린 도어 줄(승강장 끝)의 |z|
const TRACK_C = 8.3;      // 선로 가운데 |z|
const TRACK_Y = -0.4;     // 선로 바닥
const SLAB_B = 5.6;       // 1층 천장(2층 바닥판 밑면)
const SLAB_T = 5.9;       // 2층 바닥
const ROOF = 10.2;        // 2층 천장 밑면(대부분 무너졌다, 아래 brokenRoof)
const ROOF_TOP = ROOF + 0.4;
const DOOR_X = [-21, -14, -7, 0, 7, 14, 21];   // 스크린 도어·열차 문 가운데 x
const DOOR_W = 2;         // 스크린 도어 문간 폭
const SD_TOP = 2.3;       // 스크린 도어 유리 높이(그 위는 철 머리판)
const STAIR_X0 = 17, STAIR_X1 = 27, STAIR_HW = 1.6;   // 양 끝 계단(x ±17 → ±27로 오른다, 폭 3.2)
const ELEV_HW = 1.25;     // 엘리베이터 칸 반폭(x·z, 가운데 0,0)
const EXIT_Z = 6, EXIT_HW = 1.6;   // 2층 서쪽 나가는 곳(1번 출구) 통로 가운데 z와 반폭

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
  // 서쪽 2층 벽에는 나가는 곳(1번 출구) 문간이 뚫려 있다
  doorwayWall(-HALL_X, -HALL_Z, -HALL_X, HALL_Z, ROOF - SLAB_B + 0.3, T, 'tile', { at: EXIT_Z, w: EXIT_HW * 2, top: 3.6, y: SLAB_B }),
  wall(HALL_X, -HALL_Z, HALL_X, HALL_Z, ROOF - SLAB_B + 0.3, T, 'tile', SLAB_B),
  // 2층 천장: 대부분 무너졌다(아래 brokenRoof)
  // 선로(0.4 m 낮은 바닥, 굴 속까지 이어진다)
  ...both((s) => rect(-HALF_X, s > 0 ? EDGE : -HALL_Z, HALF_X, s > 0 ? HALL_Z : -EDGE, TRACK_Y - 0.3, TRACK_Y, 'stone'))
].flat();

/* ---------------- 무너진 2층 천장(요청 2026-12-03) ----------------
 * 하늘을 나는 적이 내려올 수 있게 2층 천장의 약 3/4이 뚫렸다(역무실 위도). 1층 승강장 천장(2층 바닥판)은 그대로다. 남은 것: 남북 가장자리 턱(북쪽 턱이 발매기 위를 덮는다)·동서 끝 턱,
 * 턱에서 들쭉날쭉 삐져나온 조각, 철골 보 셋(가운데 보는 엘리베이터 줄을 매달고, 동쪽 보는 가운데가 부러져 끝이 처졌다).
 * 2층 바닥에서 남은 천장(밑면 10.2 m)까지 4.3 m라 사람은 닿지 못한다. 그래도 날아올라 턱·보 위에 서거나 벽을 넘지 못하게 그 위와 역사 벽 위를 막이(clip)로 덮는다 */
const LEDGE_Z = 10.1;     // 남북 턱 안쪽 끝 |z|
const LEDGE_X = 27.5;     // 동서 턱 안쪽 끝 |x|
const roofSlab = (x0, z0, x1, z1) => rect(x0, z0, x1, z1, ROOF, ROOF_TOP, 'concrete');
const brokenRoof = [
  roofSlab(-HALL_X - T, -HALL_Z - T / 2, HALL_X + T, -LEDGE_Z),
  roofSlab(-HALL_X - T, LEDGE_Z, HALL_X + T, HALL_Z + T / 2),
  roofSlab(-HALL_X - T, -LEDGE_Z, -LEDGE_X, LEDGE_Z),
  roofSlab(LEDGE_X, -LEDGE_Z, HALL_X + T, LEDGE_Z),
  // 턱에서 삐져나온 조각(북·남·서·동)
  ...[[-27.5, -24], [-20, -18.5], [3, 6.5], [9, 10.5], [17, 21]].map(([x0, x1]) => roofSlab(x0, -LEDGE_Z, x1, -9)),
  ...[[-25, -21], [-11, -9], [-3, 0.5], [6, 9.5], [19, 23]].map(([x0, x1]) => roofSlab(x0, 9, x1, LEDGE_Z)),
  ...[[-7, -3.5], [1, 5]].map(([z0, z1]) => roofSlab(-LEDGE_X, z0, -26.6, z1)),
  ...[[-5, -2], [3.5, 7]].map(([z0, z1]) => roofSlab(26.6, z0, LEDGE_X, z1)),
  // 끊어져 처진 조각(밑면이 9.4~9.6 m)
  rect(-23.5, 9.2, -22, 9.8, 9.5, ROOF, 'concrete'),
  rect(4, -9.6, 5.5, -9.1, 9.4, ROOF, 'concrete'),
  rect(26.7, -4, 27.3, -3, 9.6, ROOF, 'concrete'),
  // 철골 보: 서쪽 · 가운데(엘리베이터 줄) · 동쪽(부러져 양 끝이 처졌다)
  rect(-16.3, -LEDGE_Z, -15.7, LEDGE_Z, ROOF - 0.4, ROOF_TOP, 'steel'),
  rect(0.7, -LEDGE_Z, 1.35, LEDGE_Z, ROOF - 0.4, ROOF_TOP, 'steel'),
  rect(13.7, -LEDGE_Z, 14.3, -2.5, ROOF - 0.4, ROOF_TOP, 'steel'),
  rect(13.75, -2.5, 14.25, -1.6, 9.45, 10, 'steel'),
  rect(13.7, 3.2, 14.3, LEDGE_Z, ROOF - 0.4, ROOF_TOP, 'steel'),
  rect(13.75, 2.3, 14.25, 3.2, 9.5, 10.05, 'steel')
];
// 막이: 남은 천장·보 위와 역사 네 벽 위(6 m)
const roofClip = [
  ...clipAbove(brokenRoof, 6),
  rect(-HALL_X - T, -HALL_Z - T / 2, HALL_X + T, -HALL_Z + T / 2, ROOF_TOP, ROOF_TOP + 6, 'clip'),
  rect(-HALL_X - T, HALL_Z - T / 2, HALL_X + T, HALL_Z + T / 2, ROOF_TOP, ROOF_TOP + 6, 'clip'),
  rect(-HALL_X - T, -HALL_Z, -HALL_X + T, HALL_Z, ROOF_TOP, ROOF_TOP + 6, 'clip'),
  rect(HALL_X - T, -HALL_Z, HALL_X + T, HALL_Z, ROOF_TOP, ROOF_TOP + 6, 'clip')
];
// 대합실 바닥에 떨어진 천장 더미(0.9 m 넘지 않는 엄폐물). 사람 스폰·개찰구·계단 구멍·엘리베이터 문 앞은 비운다
const roofDebris = [
  rect(-22.6, 1.7, -20.4, 3.3, SLAB_T, SLAB_T + 0.45, 'concrete'),
  rect(-22, 2, -20.9, 2.9, SLAB_T + 0.45, SLAB_T + 0.8, 'stone'),
  rect(-10.4, 1.6, -8.6, 2.6, SLAB_T, SLAB_T + 0.5, 'concrete'),
  rect(5.8, -5.2, 7.4, -3.8, SLAB_T, SLAB_T + 0.55, 'concrete'),
  rect(6.2, -4.9, 7, -4.2, SLAB_T + 0.55, SLAB_T + 0.85, 'stone'),
  rect(19, 4.2, 21.2, 5.8, SLAB_T, SLAB_T + 0.5, 'concrete'),
  rect(-27.4, -6, -25.6, -4.2, SLAB_T, SLAB_T + 0.6, 'concrete')
];
// 무너진 끝에서 삐져나온 철근(장식)
const roofRebar = [
  [-24, ROOF + 0.2, -9.1, -23.6, 9.6, -8.4], [-18.5, ROOF + 0.15, -9.1, -18.1, 9.7, -8.6], [6.5, ROOF + 0.2, -9.1, 6.9, 9.5, -8.3],
  [-21, ROOF + 0.2, 9.1, -20.6, 9.6, 8.5], [0.5, ROOF + 0.2, 9.1, 0.9, 9.7, 8.4], [23, ROOF + 0.15, 9.1, 23.3, 9.6, 8.6],
  [-26.7, ROOF + 0.2, -3.5, -26.1, 9.7, -3.2], [26.7, ROOF + 0.2, 3.5, 26.1, 9.6, 3.1], [-12, ROOF + 0.2, -9.1, -11.6, 9.6, -8.5]
].map(([x0, y0, z0, x1, y1, z1]) => ({ type: 'pipe', from: [x0, y0, z0], to: [x1, y1, z1], r: 0.025, mat: 'rust' }));
/** 하늘 입구(horde.sky): 뚫린 구멍(턱·보·조각에서 0.5 m 넘게 떨어진 네모)과 나오는 높이. 가장 높은 사람이 2층에 있을 때 쓴다 */
const SKY = {
  y: 14, floor: SLAB_T,
  holes: [{ x0: -26, z0: -8, x1: -17, z1: 8.5 }, { x0: -15.3, z0: -8, x1: -0.5, z1: 8.5 }, { x0: 2, z0: -8, x1: 13, z1: 8.5 }, { x0: 15, z0: -8, x1: 26, z1: 8.5 }]
};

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
// 서쪽(무너진) 계단: 계단 상자를 만든 뒤 아랫단 두 칸(0.59 m)만 남기고, 맨 위 네 칸은 바닥판에 매달린 토막(밑면이 4 m 넘게 떠 있다)으로 바꾼다.
// 남은 돌무더기는 0.75 m를 넘지 않는다. 그래야 러너(rules.js leap.up 5 m)도 2층 사람에게 뛰어오르지 못한다
const WEST_STAIRS = stairs(-(STAIR_X0 + STAIR_X1) / 2, 0, 0, STAIR_X1 - STAIR_X0, SLAB_T, STAIR_HW * 2, '-x', 'stone');
const brokenStairs = WEST_STAIRS.flatMap((s, i, all) => {
  if (i < 2) return [s];
  if (i < all.length - 4) return [];
  return [{ ...s, y: s.h - 0.42, h: 0.42 }];
});
const rubble = [
  // 무너진 계단 토막과 깨진 바닥판(낮게 쌓인 더미)
  rect(-21.4, -1.5, -19.2, 0.9, 0, 0.55, 'stone'),
  rect(-23.6, -0.6, -21.2, 1.7, 0, 0.42, 'concrete'),
  rect(-25.8, -1.9, -23.3, 0.3, 0, 0.7, 'stone'),
  rect(-22.6, -2.4, -20.9, -1.2, 0, 0.3, 'concrete'),
  rect(-20.2, 1.1, -18.6, 2.3, 0, 0.25, 'concrete'),
  rect(-26.6, 0.4, -24.8, 1.6, 0, 0.36, 'concrete'),
  rect(-24.2, -1.2, -22.9, -0.2, 0.42, 0.75, 'stone'),
  rect(-19.9, -0.8, -18.9, 0.1, 0.55, 0.72, 'concrete'),
  rect(-27.6, -1.3, -26.6, -0.2, 0, 0.5, 'stone'),
  rect(-23.1, 2.2, -22.3, 2.8, 0, 0.18, 'concrete'),
  rect(-18.5, -2.3, -17.9, -1.8, 0, 0.14, 'concrete')
];
const platform = [
  // 기둥(2층 바닥판까지) · 철 굽도리 · 머리 띠
  ...PILLAR_X.flatMap((x) => [-3.1, 3.1].flatMap((z) => [
    rect(x - 0.4, z - 0.4, x + 0.4, z + 0.4, 0, SLAB_B, 'tile'),
    rect(x - 0.45, z - 0.45, x + 0.45, z + 0.45, 0, 0.18, 'steel'),
    rect(x - 0.44, z - 0.44, x + 0.44, z + 0.44, SLAB_B - 0.5, SLAB_B, 'white')
  ])),
  // 동쪽 계단(바깥쪽으로 오른다)과 계단 끝 너머 계단참(2층 바닥 높이)
  ...stairs((STAIR_X0 + STAIR_X1) / 2, 0, 0, STAIR_X1 - STAIR_X0, SLAB_T, STAIR_HW * 2, '+x', 'stone'),
  rect(STAIR_X1, -STAIR_HW, HALL_X - T / 2, STAIR_HW, 0, SLAB_B, 'stone'),
  // 서쪽 계단: 무너졌다. 계단참은 그대로 서 있다
  ...brokenStairs, ...rubble,
  rect(-16.6, -1.45, -16.4, 1.45, 0, 1, 'yellow'),                 // 무너진 계단 앞 막이 판
  rect(-HALL_X + T / 2, -STAIR_HW, -STAIR_X1, STAIR_HW, 0, SLAB_B, 'stone'),
  // 의자(앉으면 가려진다, 등받이 포함)·쓰레기통·자판기·소화전함
  ...[-8.5, 8.5].flatMap((x) => [-3.1, 3.1].flatMap((z) => [
    rect(x - 1.1, z - 0.3, x + 1.1, z + 0.3, 0, 0.45, 'steel'),
    rect(x - 1.1, z - 0.05, x + 1.1, z + 0.05, 0.45, 0.95, 'wood_dark')
  ])),
  ...[[-10.2, 3.1], [10.2, -3.1], [2.4, 3.1], [-2.4, -3.1]].map(([x, z]) => rect(x - 0.25, z - 0.25, x + 0.25, z + 0.25, 0, 0.8, 'metal_dark')),
  { ...rect(-14.4, 2.2, -13.4, 3.2, 0, 1.9, 'container_red'), breakable: 'vend' },   // 자판기: 좀비 모드에서 부술 수 있다(무적의 방패)
  ...PILLAR_X.map((x) => rect(x - 0.3, -2.7, x + 0.3, -2.62, 0.6, 1.5, 'container_red'))
];

/* ---------------- 엘리베이터(가운데, 고장 나 1층에 멈춰 있다) ---------------- */

// 승강로: 동·서·남 세 면은 유리, 북쪽(-z) 두 층의 문은 열린 채(문짝이 양옆에 겹쳐 있다)다. 칸은 1층에 서 있고 문이 열려 있다.
// 2층 문으로 들어서면 빈 승강로로 떨어져 칸 지붕(y 2.6)에 서고, 지붕 가운데 점검구(1 m 네모)로 칸 안에 내려선다
const E = ELEV_HW;
const EDW = 0.65;         // 승강로 문간 반폭(열린 폭 1.3 m)
const HATCH = 0.8;        // 칸 지붕 점검구 반폭(1.6 m 네모)
const CAR_TOP = 2.6;      // 칸 지붕 윗면
const elevatorShaft = [
  rect(-E - 0.12, -E, -E, E + 0.12, 0, ROOF, 'glass'),
  rect(E, -E, E + 0.12, E + 0.12, 0, ROOF, 'glass'),
  rect(-E, E, E, E + 0.12, 0, ROOF, 'glass'),
  // 북쪽 면: 층마다 양옆으로 밀려 겹친 철문짝, 문간 위는 유리
  ...[0, SLAB_T].flatMap((y) => [
    rect(-E, -E - 0.12, -EDW, -E, y, y + 2.3, 'steel'),
    rect(EDW, -E - 0.12, E, -E, y, y + 2.3, 'steel'),
    rect(-E - 0.06, -E - 0.2, E + 0.06, -E - 0.12, y + 2.3, y + 2.45, 'metal_dark')
  ]),
  rect(-E, -E - 0.12, E, -E, 2.3, SLAB_T, 'glass'),
  rect(-E, -E - 0.12, E, -E, SLAB_T + 2.3, ROOF, 'glass'),
  // 멈춘 칸: 세 벽 · 문간 양옆 앞판 · 점검구를 둘러싼 지붕 · 지붕 위 기계
  rect(-E + 0.04, -E + 0.04, -E + 0.12, E - 0.04, 0, CAR_TOP - 0.25, 'steel'),
  rect(E - 0.12, -E + 0.04, E - 0.04, E - 0.04, 0, CAR_TOP - 0.25, 'steel'),
  rect(-E + 0.04, E - 0.12, E - 0.04, E - 0.04, 0, CAR_TOP - 0.25, 'steel'),
  rect(-E + 0.04, -E + 0.04, -EDW, -E + 0.12, 0, CAR_TOP - 0.25, 'steel'),
  rect(EDW, -E + 0.04, E - 0.04, -E + 0.12, 0, CAR_TOP - 0.25, 'steel'),
  rect(-E + 0.04, -E + 0.04, -HATCH, E - 0.04, CAR_TOP - 0.25, CAR_TOP, 'metal_dark'),
  rect(HATCH, -E + 0.04, E - 0.04, E - 0.04, CAR_TOP - 0.25, CAR_TOP, 'metal_dark'),
  rect(-HATCH, -E + 0.04, HATCH, -HATCH, CAR_TOP - 0.25, CAR_TOP, 'metal_dark'),
  rect(-HATCH, HATCH, HATCH, E - 0.04, CAR_TOP - 0.25, CAR_TOP, 'metal_dark'),
  rect(0.86, 0.86, 1.18, 1.18, CAR_TOP, CAR_TOP + 0.3, 'steel'),
  // 모서리 철 기둥
  ...[[-E - 0.12, -E - 0.12], [E, -E - 0.12], [-E - 0.12, E], [E, E]].map(([x, z]) => rect(x, z, x + 0.12, z + 0.12, 0, ROOF, 'steel'))
];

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
// 계단 구멍 난간(구멍의 낮은 쪽 끝과 긴 두 변). 무너진 서쪽 구멍은 높은 쪽 끝(계단참 쪽)도 막는다
const RAIL = 1.05;
const rails = [1, -1].flatMap((s) => {
  const a = s * STAIR_X0, b = s * STAIR_X1, x0 = Math.min(a, b), x1 = Math.max(a, b);
  return [
    rect(x0, -STAIR_HW - 0.1, x1, -STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel'),
    rect(x0, STAIR_HW, x1, STAIR_HW + 0.1, SLAB_T, SLAB_T + RAIL, 'steel'),
    s > 0 ? rect(a - 0.1, -STAIR_HW, a, STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel') : rect(a, -STAIR_HW, a + 0.1, STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel'),
    ...(s < 0 ? [rect(b, -STAIR_HW, b + 0.1, STAIR_HW, SLAB_T, SLAB_T + RAIL, 'steel'), rect(b - 0.9, -0.7, b - 0.3, 0.7, SLAB_T, SLAB_T + 1, 'yellow')] : [])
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
  // 개찰구(x 10 줄, 문짝 사이 1.4 m로 지나간다). 윗면에 교통카드 찍는 곳이 빛난다
  ...Array.from({ length: 13 }, (_, i) => -10.85 + i * 1.7).filter((z) => Math.abs(z + 0.15) > 2.2)
    .flatMap((z) => [
      rect(9.4, z, 10.6, z + 0.3, F, F + 1.05, 'steel'),
      rect(9.35, z - 0.02, 10.65, z + 0.32, F + 1.05, F + 1.1, 'metal_dark'),
      rect(9.5, z + 0.07, 9.8, z + 0.23, F + 1.1, F + 1.12, 'neon_cyan')
    ]),
  // 승차권 발매기와 교통카드 충전기(북쪽 벽): 몸통 · 화면 · 화면 빛
  ...[19, 21.2, 23.4].flatMap((x) => [
    rect(x, -11, x + 1.6, -10.3, F, F + 1.9, 'white'),
    rect(x + 0.25, -10.32, x + 1.35, -10.26, F + 0.95, F + 1.65, 'metal_dark'),
    rect(x + 0.35, -10.27, x + 1.25, -10.24, F + 1.05, F + 1.55, 'neon_cyan')
  ]),
  // 안내 창구(서쪽)와 유리 칸막이
  rect(-25, -8.4, -20.5, -7.6, F, F + 1.1, 'wood_dark'),
  rect(-25, -8.05, -20.5, -7.95, F + 1.1, F + 2.2, 'glass'),
  // 대합실 의자(앉으면 가려진다, 등받이 포함)
  ...[[-8, 8.4], [-3, 8.4], [3, 8.4], [8, 8.4]].flatMap(([x, z]) => [
    rect(x - 1.2, z - 0.3, x + 1.2, z + 0.3, F, F + 0.45, 'steel'),
    rect(x - 1.2, z + 0.2, x + 1.2, z + 0.3, F + 0.45, F + 0.95, 'wood_dark')
  ]),
  // 편의점 매대(남동쪽)
  rect(18, 8.5, 24, 10.9, F, F + 1.4, 'container_red'),
  // 2층 천장 등 판: 천장과 함께 무너졌다(형광등 띠는 남은 남북 턱 밑에 붙어 있다)
].flat();

/* ---------------- 나가는 곳(2층 서쪽 1번 출구) ----------------
 * 서쪽 벽 문간에서 맵 끝까지 이어진 통로와 땅 위로 오르는 계단. 계단 중간에서 맵 끝 표시 벽(파란 빗금)에 막혀 더 나가지 못한다 */
const EZ0 = EXIT_Z - EXIT_HW, EZ1 = EXIT_Z + EXIT_HW, EXIT_TOP = 11.6;
const exitWay = [
  rect(-HALF_X, EZ0, -X_IN, EZ1, SLAB_B, SLAB_T, 'stone'),                       // 통로 바닥(벽 두께까지)
  rect(-HALF_X, EZ0 - T, -HALL_X, EZ0, SLAB_B, EXIT_TOP, 'tile'),
  rect(-HALF_X, EZ1, -HALL_X, EZ1 + T, SLAB_B, EXIT_TOP, 'tile'),
  rect(-HALF_X, EZ0 - T, -HALL_X + T / 2, EZ1 + T, EXIT_TOP, EXIT_TOP + 0.3, 'concrete'),
  rect(-HALL_X - T / 2, EZ0, -HALL_X + T / 2, EZ1, ROOF + 0.3, EXIT_TOP, 'tile'),  // 역사 지붕 위 틈 막기
  ...stairs(-(HALL_X + 3 + HALF_X) / 2, F, EXIT_Z, HALF_X - HALL_X - 3, 3, EXIT_HW * 2, '-x', 'stone')
];

/* ---------------- 바닥 안전선 ---------------- */

const lines = both((s) => rect(-28, s > 0 ? EDGE - 0.75 : -EDGE + 0.45, 28, s > 0 ? EDGE - 0.45 : -EDGE + 0.75, 0, 0.02, 'yellow'));

/* ---------------- 장식 ---------------- */

const decor = [
  // 선로 레일
  ...[-1, 1].flatMap((s) => [-0.72, 0.72].map((o) => ({ type: 'pipe', from: [-HALF_X, TRACK_Y + 0.07, s * TRACK_C + o], to: [HALF_X, TRACK_Y + 0.07, s * TRACK_C + o], r: 0.05, mat: 'steel' }))),
  // 선로 벽(스크린 도어 너머) 광고판과 역 이름판: 열차가 떠나면 보인다
  ...[-1, 1].flatMap((s) => [
    ['한빛 정형외과 | 2번 출구 50 m', 'Hanbit Orthopedics | Exit 2', '#e8f1f7', '#1f5f9e'],
    ['여름 바다 열차 여행', 'Summer Sea Rail Trip', '#2f8fc4', '#ffffff'],
    ['24시 방역 | 감염 의심 시 신고', '24h Disinfection | Report Infections', '#a3201b', '#fff3e6'],
    ['강변 새 아파트 분양 중', 'Riverside Apartments Now Selling', '#f2c12e', '#1d1d1b']
  ].map(([text, textEn, bg, fg], i) => ({ type: 'sign', x: [-22, -13, 13, 22][i] * -s, y: 1.9, z: s * (HALL_Z - T / 2 - 0.03), rotY: s < 0 ? 0 : Math.PI, w: 3.6, h: 1.7, text, textEn, bg, fg }))),
  ...[-1, 1].map((s) => ({ type: 'sign', x: 0, y: 2.6, z: s * (HALL_Z - T / 2 - 0.03), rotY: s < 0 ? 0 : Math.PI, w: 5.2, h: 0.9, text: '한빛 Hanbit', textEn: 'Hanbit', bg: '#f4f4f0', fg: '#1f5f9e' })),
  // 스크린 도어 문 번호(칸-문)
  ...[-1, 1].flatMap((s) => DOOR_X.map((x) => {
    const car = x < -9.5 ? 1 : x < 9.5 ? 2 : 3, first = car === 1 ? -21 : car === 2 ? -7 : 14;
    const label = `${car}-${Math.round((x - first) / 7) + 1}`;
    return { type: 'sign', x, y: SD_TOP + 0.22, z: s * (EDGE - 0.16), rotY: s < 0 ? 0 : Math.PI, w: 0.7, h: 0.32, text: label, textEn: label, bg: '#2f9b3c', fg: '#ffffff' };
  })),
  // 무너진 서쪽 계단: 막이 판 안내, 매달린 계단 토막과 돌무더기에서 삐져나온 철근
  { type: 'sign', x: -16.37, y: 0.7, z: 0, rotY: Math.PI / 2, w: 2.4, h: 0.45, text: '계단 붕괴 | 통행 금지', textEn: 'Stairs Collapsed | Keep Out', bg: '#f2c12e', fg: '#1d1d1b' },
  { type: 'sign', x: -16.84, y: F + 0.6, z: 0, rotY: Math.PI / 2, w: 2.4, h: 0.4, text: '붕괴 위험 | 접근 금지', textEn: 'Collapse Hazard | Keep Back', bg: '#a3201b', fg: '#fff3e6' },
  ...[[-25.2, 4.6, -1.1, -24.5, 3.7, -0.7], [-25.4, 4.6, 0.6, -24.9, 3.9, 1.2], [-25.9, 4.9, 0, -25.1, 4.3, 0.3],
    [-21, 0.5, -0.4, -20.3, 1.2, -0.1], [-23.4, 0.7, -1, -23.9, 1.5, -1.5], [-22.1, 0.4, 1.2, -21.6, 1.1, 1.8]]
    .map(([x0, y0, z0, x1, y1, z1]) => ({ type: 'pipe', from: [x0, y0, z0], to: [x1, y1, z1], r: 0.02, mat: 'rust' })),
  // 멈춘 엘리베이터: 칸 지붕 기계에서 천장까지 늘어진 줄, 열린 점검구 뚜껑
  ...[0.96, 1.08].map((x) => ({ type: 'pipe', from: [x, CAR_TOP + 0.3, 1.02], to: [x, ROOF, 1.02], r: 0.025, mat: 'metal_dark' })),
  { type: 'pipe', from: [-HATCH, CAR_TOP + 0.02, -HATCH], to: [-1.15, CAR_TOP + 0.5, -HATCH], r: 0.03, mat: 'steel' },
  // 나가는 곳: 문간 위 안내, 통로 안 출구 번호판과 형광등
  { type: 'sign', x: -HALL_X + T / 2 + 0.02, y: F + 3.75, z: EXIT_Z, rotY: Math.PI / 2, w: 3, h: 0.5, text: '나가는 곳 | 1번 출구', textEn: 'Way Out | Exit 1', bg: '#f2c12e', fg: '#1d1d1b' },
  { type: 'sign', x: -34, y: F + 3.2, z: EZ1 - 0.02, rotY: Math.PI, w: 3.4, h: 0.6, text: '1번 출구 | 한빛시장 방면', textEn: 'Exit 1 | Hanbit Market', bg: '#f2c12e', fg: '#1d1d1b' },
  { type: 'pipe', from: [-HALF_X, EXIT_TOP - 0.08, EXIT_Z], to: [-HALL_X - 0.2, EXIT_TOP - 0.08, EXIT_Z], r: 0.06, mat: 'neon_cyan' },
  { type: 'light', x: -35, y: EXIT_TOP - 0.4, z: EXIT_Z, color: '#fff4e0', intensity: 1.1, dist: 12 },
  // 1층 역 이름판(스크린 도어 머리판 위)과 타는 곳 안내
  { type: 'sign', x: -10.5, y: 3.4, z: -EDGE + 0.2, rotY: 0, w: 6, h: 0.8, text: '한빛 환승역 | Hanbit', textEn: 'Hanbit Station', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'sign', x: 10.5, y: 3.4, z: EDGE - 0.2, rotY: Math.PI, w: 6, h: 0.8, text: '한빛 환승역 | Hanbit', textEn: 'Hanbit Station', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'sign', x: 10.5, y: 3.4, z: -EDGE + 0.2, rotY: 0, w: 3.6, h: 0.6, text: '2호선 ← 시청 방면', textEn: 'Line 2 ← City Hall', bg: '#2f9b3c', fg: '#ffffff' },
  { type: 'sign', x: -10.5, y: 3.4, z: EDGE - 0.2, rotY: Math.PI, w: 3.6, h: 0.6, text: '2호선 → 강변 방면', textEn: 'Line 2 → Riverside', bg: '#2f9b3c', fg: '#ffffff' },
  { type: 'sign', x: 17, y: 4.3, z: 0, rotY: -Math.PI / 2, w: 2.6, h: 0.5, text: '나가는 곳 | 역무실 ↑', textEn: 'Exit | Station Office ↑', bg: '#f2c12e', fg: '#1d1d1b' },
  { type: 'sign', x: -16.5, y: 4.3, z: 0, rotY: Math.PI / 2, w: 3, h: 0.5, text: '계단 사용 불가 | 반대편 계단 이용', textEn: 'Stairs Closed | Use Far Stairs', bg: '#a3201b', fg: '#fff3e6' },
  { type: 'sign', x: 0, y: 2.75, z: -E - 0.22, rotY: Math.PI, w: 1.6, h: 0.35, text: '엘리베이터', textEn: 'Elevator', bg: '#20323f', fg: '#ffffff' },
  // 2층 안내
  { type: 'sign', x: -9.5, y: F + 2.6, z: -6.5, rotY: 0, w: 2, h: 0.45, text: '역무실', textEn: 'Station Office', bg: '#20323f', fg: '#ffffff' },
  { type: 'sign', x: 10, y: F + 3, z: -Z_IN + 0.06, rotY: 0, w: 3.4, h: 0.6, text: '개찰구 | 타는 곳 ↓', textEn: 'Gates | Platforms ↓', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'sign', x: 21, y: F + 2.6, z: -Z_IN + 0.06, rotY: 0, w: 4.2, h: 0.5, text: '승차권 발매 | 교통카드 충전', textEn: 'Tickets | Card Top-up', bg: '#f2f2ee', fg: '#20323f' },
  { type: 'sign', x: -22.75, y: F + 2.2, z: -Z_IN + 0.06, rotY: 0, w: 2.4, h: 0.5, text: '안내', textEn: 'Information', bg: '#2f9b3c', fg: '#ffffff' },
  { type: 'sign', x: 0, y: F + 2.75, z: -E - 0.22, rotY: Math.PI, w: 1.6, h: 0.35, text: '엘리베이터', textEn: 'Elevator', bg: '#20323f', fg: '#ffffff' },
  { type: 'sign', x: 0, y: F + 3, z: Z_IN - 0.06, rotY: Math.PI, w: 5, h: 0.6, text: '대합실 | 1번 출구 →', textEn: 'Concourse | Exit 1 →', bg: '#1f5f9e', fg: '#ffffff' },
  { type: 'banner', x: -28.5, y: F + 2.2, z: 0, rotY: Math.PI / 2, w: 2.6, h: 1, text: '운행 중단', textEn: 'Out of Service', bg: '#a3201b', fg: '#fff3e6' },
  // 조명: 1층·2층 실제 조명 넷씩, 천장 형광등 띠(2층은 남은 남북 턱 밑)
  ...[-18, -6, 6, 18].map((x) => ({ type: 'light', x, y: SLAB_B - 0.3, z: 0, color: '#e9f3ff', intensity: 1.4, dist: 16 })),
  ...[-18, -6, 6, 18].map((x) => ({ type: 'light', x, y: ROOF - 0.3, z: 4, color: '#fff4e0', intensity: 1.3, dist: 18 })),
  ...[-3.1, 3.1].map((z) => ({ type: 'pipe', from: [-26, SLAB_B - 0.08, z], to: [26, SLAB_B - 0.08, z], r: 0.06, mat: 'neon_cyan' })),
  ...[-10.4, 10.4].map((z) => ({ type: 'pipe', from: [-26, ROOF - 0.08, z], to: [26, ROOF - 0.08, z], r: 0.06, mat: 'neon_cyan' })),
  ...roofRebar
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
  desc: '운행이 끊긴 지하 환승역. 2층 대합실에서 시작해, 스테이지마다 양쪽 선로로 들어오는 열차에서 쏟아지는 좀비를 막는다. 승강장 양 끝은 스크린 도어로 막혀 있다. 서쪽 계단은 무너져 동쪽 계단으로만 올라가고, 문이 열린 채 1층에 멈춘 엘리베이터 승강로로는 뛰어내려 1층으로 내려갈 수 있다. 2층 천장은 대부분 무너져 하늘을 나는 적이 그 구멍으로 내려온다.', descEn: 'A dead underground transfer station. Start in the upper concourse and hold off the zombies that pour out of the trains pulling in on both tracks every stage. Screen doors seal off the tracks; the west stairs have collapsed so the east stairs are the only way up, and you can drop down the open shaft of the elevator stuck on the ground floor. Most of the concourse ceiling has caved in, and flying enemies swoop down through the gaps.',
  tag: '좀비 전용', tagEn: 'Zombies Only',
  size: { x: HALF_X * 2, z: HALF_Z * 2 },
  rulesets: ['classic'],
  modes: ['zombie'],
  horde: { gates: GATES, train: TRAIN, sky: SKY },
  theme: {
    // 2층 천장이 대부분 무너져 하늘이 보인다(흐린 하늘)
    sky: '#3a4254', skyTop: '#a7b3c6', fog: [30, 110], sunDir: [0.15, 0.95, 0.2],
    sunColor: '#d4def0', sunIntensity: 0.4, ambient: 1.2, ground: 'tile'
  },
  spawns: {
    owner: people,
    charterer: GATES.map(({ x, z, rotY }) => ({ x, z, rotY })),
    ffa: []
  },
  solids: [...shell, ...brokenRoof, ...roofClip, ...roofDebris, ...tunnels, ...doors, ...platform, ...elevatorShaft, ...slab, ...rails, ...concourse, ...exitWay, ...lines],
  decor,
  pads: [],
  portals: [],
  secrets: [],
  props: [
    { type: 'crate', x: -24, y: F, z: 9.5, size: 0.8 },
    { type: 'barrel', x: 26, y: F, z: -6 }
  ],
  movers: []
};
