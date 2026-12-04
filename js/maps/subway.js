/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 전용 맵 '지하철 환승역'(Transfer Station). 2층 역사(대합실·역무실·개찰구)에서 시작해,
 *          스테이지마다 양쪽 선로로 들어오는 열차에서 쏟아지는 좀비를 막는다(요청 2026-12-02).
 *          1층 섬식 승강장의 양쪽 끝은 스크린 도어다. 열차가 서면 스크린 도어와 열차 문이 열리고 좀비가 열차 객실 안(좀비 문)에서
 *          걸어 나오며, 다 나오면 문이 닫히고 열차가 떠난다(director.js 열차 단계, horde.train). 문이 열린 동안 사람도 열차에 탈 수 있지만
 *          탄 채로 문이 닫히면 열차는 3초 동안 서서 칸 양 끝에서 좀비를 쏟아 낸 뒤 사람·좀비를 태운 채 떠난다. 떠나는 열차는 굴 입구 장막을 지나가고,
 *          장막 너머(굴 속)로 실려 간 사람은 쓰러져 승강장으로 돌아오며 탄 좀비는 사라진다. 사람을 싣고 떠난 열차는 곧 역으로 다시 들어온다(요청 2026-12-04).
 *          들어오는 열차의 차체에 몸이 닿으면 사람은 치이고(10000 피해, 닿지 않으면 무사, 요청 2026-12-03) 좀비는 죽는다(경험치·보급품 없음, 요청 2026-12-04).
 *          열차와 스크린 도어 사이는 0.25 m다. 객실(좌석·손잡이·선반·조명)은 좀비 화면(horde/view.js)이 열차와 함께 그리고,
 *          객실 충돌체(solids의 train: 'car')는 열차가 서 있는 동안과 떠나며 꼬리가 굴 입구를 지날 때까지만, 스크린 도어 문간 막이(train: 'door')는 문이 닫혀 있는 동안만 켜진다.
 *          굴 입구 장막(train: 'curtain', 그림과 막이)은 떠나는 열차가 그 입구를 지나가는 동안만 걷힌다.
 *          2층으로는 승강장 동쪽 끝 계단으로만 오른다. 서쪽 계단은 무너져 아랫단 두 칸과 매달린 윗단만 남았고(요청 2026-12-03),
 *          가운데 엘리베이터는 고장 나 1층에 멈춘 채 두 층의 문이 열려 있다. 2층 문으로 뛰어내리면 막힌 칸 지붕(3.15 m 아래, 낙하 피해 없음)에 서고,
 *          승강로 유리를 깨야 승강장으로 내려갈 수 있다(요청 2026-12-03, 점검구 없음). 스크린 도어 고정 유리와 승강로 유리는 총·칼로 맞으면 금이 가다 깨진다.
 *          2층(역사·역무실) 천장은 대부분 무너져 하늘이 뚫렸다(요청 2026-12-03, 1층 승강장 천장 = 2층 바닥판은 그대로): 가장자리 턱과 철골 보 셋만 남고,
 *          무너진 콘크리트가 대합실 바닥에 낮게 쌓였다. 사람이 2층에 있으면 하늘을 나는 적(비행 좀비·자폭 새·나는 보스)은 뚫린 구멍 위 하늘에서 내려온다(horde.sky).
 */
import { box, wall, doorwayWall, stairs, clipAbove, trainCars, vendingMachine } from './kit.js';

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
//  선로는 스크린 도어 너머다. 스크린 도어 문간은 열차가 서서 문을 연 동안만 열린다(그 밖에는 보이지 않는 막이). 좀비 문은 열차 객실 안 문 앞이고,
//  사람 스폰은 2층이라 바닥판이 시선을 가린다. 맵 바깥(무너진 2층 천장 너머 하늘)은 검다.

/* ---------------- 치수 ---------------- */

const HALF_X = 40;       // 맵 끝(서쪽 2층 출구 통로가 여기서 맵 끝 표시 벽에 막힌다)
const HALF_Z = 13;
const HALL_X = 30;        // 역사 양 끝 벽 중심선의 x
const HALL_Z = 11.3;      // 역사 남북 벽 중심선의 z
const T = 0.3;            // 벽 두께
const EDGE = 5.5;         // 스크린 도어 줄(승강장 끝)의 |z|
const TRACK_C = 7.2;      // 선로 가운데 |z|(차체 바깥 면이 스크린 도어에서 0.25 m, 요청 2026-12-03)
const TRACK_Y = -1.8;     // 선로 바닥: 승강장보다 1.8 m 깊은 선로 구덩이(뛰어서는 못 오르고 양 끝 작은 계단으로 오른다, 요청 2026-12-03)
const TUNNEL_W = 3.1, TUNNEL_H = 5.7;   // 역사 양 끝 벽의 굴 입구 폭·높이(선로 바닥에서, 열차 지붕 냉방기 3.6 m까지 들어간다)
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
// 열차(horde.train과 같은 값). 객실 충돌체는 아래 trainSolids, 그림은 horde/view.js
const TRAIN_X0 = -28.5, TRAIN_X1 = 28.5;   // 선 열차의 길이(운전실 앞판 바깥은 화면만)
const CARS = trainCars(TRAIN_X0, TRAIN_X1, 3);
const CAR_HW = 1.45;      // 차체 반폭
const CAR_FLOOR = 0.08;   // 객실 바닥 윗면(승강장보다 8 cm 높다)
const CAR_WALL = 0.1;     // 옆벽 두께
const CAR_CEIL = 2.62;    // 객실 천장 밑면
const CAR_ROOF = 3.32;    // 차체 지붕 윗면
const CAR_DOOR_TOP = 2.1; // 열차 문간 윗면
const SEAT_D = 0.5, SEAT_H = 0.45;   // 긴 의자 깊이·앉는 면 높이
// 선로 구덩이의 바깥 벽 |z|: 열차 옆면(TRACK_C + CAR_HW)에 붙어 열차와 벽 사이에 사람이 설 틈이 없다(요청 2026-12-03)
const TRACK_WALL = TRACK_C + CAR_HW + 0.1;
const PIT_STAIR_X0 = 29, PIT_STAIR_X1 = HALL_X - T / 2;   // 선로 양 끝 작은 계단의 x 구간(선 열차 운전실 앞판 28.82 바깥)

const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);
const look = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
/** 남북 거울: z를 뒤집은 rect */
const both = (fn) => [fn(1), fn(-1)].flat();

/* ---------------- 역사 껍데기: 벽 · 천장 · 선로 ---------------- */

const shell = [
  // 남북 벽(선로 바닥 밑부터 2층 천장까지)
  wall(-HALL_X - T, -HALL_Z, HALL_X + T, -HALL_Z, ROOF - TRACK_Y + 0.3, T, 'tile', TRACK_Y - 0.3),
  wall(-HALL_X - T, HALL_Z, HALL_X + T, HALL_Z, ROOF - TRACK_Y + 0.3, T, 'tile', TRACK_Y - 0.3),
  // 양 끝 벽: 1층은 선로 자리에 열차가 드나드는 굴 입구(파란 빗금 장막으로 막혀 사람·좀비는 굴에 들어가지 못한다, 아래 tunnelCurtains), 2층은 막힌 벽
  doorwayWall(-HALL_X, -HALL_Z, -HALL_X, HALL_Z, SLAB_B - TRACK_Y, T, 'tile', { at: [-TRACK_C, TRACK_C], w: TUNNEL_W, top: TUNNEL_H, y: TRACK_Y }),
  doorwayWall(HALL_X, -HALL_Z, HALL_X, HALL_Z, SLAB_B - TRACK_Y, T, 'tile', { at: [-TRACK_C, TRACK_C], w: TUNNEL_W, top: TUNNEL_H, y: TRACK_Y }),
  // 서쪽 2층 벽에는 나가는 곳(1번 출구) 문간이 뚫려 있다
  doorwayWall(-HALL_X, -HALL_Z, -HALL_X, HALL_Z, ROOF - SLAB_B + 0.3, T, 'tile', { at: EXIT_Z, w: EXIT_HW * 2, top: 3.6, y: SLAB_B }),
  wall(HALL_X, -HALL_Z, HALL_X, HALL_Z, ROOF - SLAB_B + 0.3, T, 'tile', SLAB_B),
  // 2층 천장: 대부분 무너졌다(아래 brokenRoof)
  // 선로(승강장보다 1.8 m 낮은 구덩이 바닥, 굴 속까지 이어진다)
  ...both((s) => rect(-HALF_X, s > 0 ? EDGE : -HALL_Z, HALF_X, s > 0 ? HALL_Z : -EDGE, TRACK_Y - 0.3, TRACK_Y, 'stone')),
  // 선로 구덩이 바깥 벽: 열차 옆면 바로 뒤에서 남북 벽까지 채운다(벽면이 선로 쪽 광고판 자리)
  ...both((s) => rect(-HALL_X + T / 2, s > 0 ? TRACK_WALL : -HALL_Z + T / 2, HALL_X - T / 2, s > 0 ? HALL_Z - T / 2 : -TRACK_WALL, TRACK_Y, SLAB_B, 'tile'))
].flat();

/** 굴 입구 네 곳(동서 × 남북 선로)의 장막: 역사 벽 안쪽 면에 맵 끝 표시와 같은 파란 빗금 판(builder.js curtains)과 막이(clip). 떠나는 열차가 지나가는 동안만 판과 막이가 함께 걷힌다(요청 2026-12-04) */
const CURTAIN_X = HALL_X - T / 2 - 0.02;
const tunnelCurtains = [-1, 1].flatMap((e) => [-1, 1].map((s) => ({
  x0: e * CURTAIN_X, z0: s * TRACK_C - TUNNEL_W / 2, x1: e * CURTAIN_X, z1: s * TRACK_C + TUNNEL_W / 2, y0: TRACK_Y, y1: TRACK_Y + TUNNEL_H
})));
const curtainClip = tunnelCurtains.map((c) => ({ ...rect(Math.min(c.x0, Math.sign(c.x0) * (HALL_X + T / 2)), c.z0, Math.max(c.x0, Math.sign(c.x0) * (HALL_X + T / 2)), c.z1, c.y0, c.y1, 'clip'), train: 'curtain' }));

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

// 굴 속(역사 벽 바깥 ~ 맵 끝): 선로를 남북 벽으로 두르고 끝을 막고 천장을 덮는다. 열차는 이 어둠 속으로 들어갔다 나온다(사람이 들어서면 쓰러져 승강장으로 돌아온다)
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
 * 한쪽(s = 1 남, -1 북) 스크린 도어 줄: 문간 사이 고정 유리판(아래 철 걸레받이 · 1.6 m마다 철 창살 · 빨간 주의 띠로 유리가 있는 줄 보이게, 요청 2026-12-03),
 * 문간 기둥, 철 머리판, 양 끝 막힌 벽, 머리판 위를 덮는 보이지 않는 막이(clip),
 * 그리고 문간마다 문짝 자리의 유리 충돌체(train: 'door', 열차가 서서 문이 열린 동안만 꺼진다). 문짝(미닫이 유리 두 장)은 움직이므로 좀비 화면(horde/view.js)이 그린다.
 * 고정 유리판은 토막마다(유리 + 주의 띠), 문짝은 문간마다(두 장 함께, breakable 'sdd' + n·s + 번호, 요청 2026-12-03) 좀비 모드에서 총·칼로 깰 수 있다.
 * 금이 번지다 깨지고 창살·걸레받이·문짝 철틀은 남는다. 깨진 문간은 문이 닫혀도 지나갈 수 있다(collision.js setTrainSolids)
 */
const screenDoors = (s) => {
  const z = s * EDGE, a = z - 0.05, b = z + 0.05;
  const out = [rect(-HALL_X, z - 0.12, HALL_X, z + 0.12, SD_TOP, SLAB_B, 'clip')];
  let k = 0;
  /** 고정 유리판 한 토막(x0~x1): 유리 · 걸레받이 · 창살 · 주의 띠 */
  const pane = (x0, x1) => {
    const name = `sd${s < 0 ? 'n' : 's'}${++k}`;
    out.push({ ...rect(x0, a, x1, b, 0, SD_TOP, 'glass'), breakable: name });
    out.push(rect(x0, z - 0.07, x1, z + 0.07, 0, 0.28, 'steel'));
    out.push({ ...rect(x0, z - 0.06, x1, z + 0.06, 1.0, 1.08, 'container_red'), breakable: name });
    const n = Math.max(1, Math.round((x1 - x0) / 1.6));
    for (let q = 1; q < n; q++) { const xm = x0 + ((x1 - x0) * q) / n; out.push(rect(xm - 0.04, z - 0.08, xm + 0.04, z + 0.08, 0.28, SD_TOP, 'steel')); }
  };
  let cur = -28;
  DOOR_X.forEach((d, i) => {
    pane(cur, d - DOOR_W / 2);
    out.push(rect(d - DOOR_W / 2 - 0.08, z - 0.1, d - DOOR_W / 2, z + 0.1, 0, SD_TOP, 'steel'));
    out.push(rect(d + DOOR_W / 2, z - 0.1, d + DOOR_W / 2 + 0.08, z + 0.1, 0, SD_TOP, 'steel'));
    out.push({ ...rect(d - DOOR_W / 2, z - 0.06, d + DOOR_W / 2, z + 0.06, 0, SD_TOP, 'glass'), train: 'door', breakable: `sdd${s < 0 ? 'n' : 's'}${i + 1}` });
    cur = d + DOOR_W / 2;
  });
  pane(cur, 28);
  out.push(rect(-28, z - 0.14, 28, z + 0.14, SD_TOP, SD_TOP + 0.45, 'steel'));
  // 양 끝 막힌 벽. 선로 양 끝 작은 계단(pitStairs) 자리는 스크린 도어 높이까지 뚫려 승강장으로 올라온다
  for (const e of [-1, 1]) {
    const lo = (a, b) => [Math.min(e * a, e * b), Math.max(e * a, e * b)];
    const [a0, a1] = lo(28, PIT_STAIR_X0), [b0, b1] = lo(PIT_STAIR_X0, HALL_X);
    out.push(rect(a0, z - 0.15, a1, z + 0.15, 0, SLAB_B, 'tile'), rect(b0, z - 0.15, b1, z + 0.15, SD_TOP, SLAB_B, 'tile'));
  }
  return out;
};
const doors = both(screenDoors);
/** 선로 양 끝 작은 계단(선로마다 동·서 둘): 구덩이 바닥에서 승강장 끝(스크린 도어 줄)으로 오른다. 다섯 단(0.36 m), 폭 0.85 m */
const pitStairs = [-1, 1].flatMap((s) => [-1, 1].flatMap((e) => {
  const run = 1.8;
  return stairs(e * (PIT_STAIR_X0 + PIT_STAIR_X1) / 2, TRACK_Y, s * (EDGE + run / 2), PIT_STAIR_X1 - PIT_STAIR_X0, -TRACK_Y, run, s > 0 ? '-z' : '+z', 'stone', 5);
}));

/* ---------------- 선 열차의 객실(충돌만, 요청 2026-12-03) ----------------
 * 열차가 서 있는 동안(open·close)만 켜지는 충돌체(train: 'car'): 칸마다 바닥(선로까지 채운다)·천장·양 끝 벽·옆벽(승강장 쪽은 문간을 뺀다, 문 위 상인방)·
 * 양쪽 긴 의자(문과 문 사이), 그리고 스크린 도어와 열차 문 사이 문턱. 반대쪽 옆벽의 문은 닫혀 있다. 열차가 떠나면 객실 안에 남은 사람은 선로로 떨어진다.
 * 칸 사이 연결 통로 문은 열려 있어(요청 2026-12-03) 끝 벽 가운데 문간(GANG_HW·GANG_H)과 칸 사이 통로(바닥·양옆·위 막)로 옆 칸에 걸어간다. 운전실 쪽 끝 벽은 막혀 있다 */
const GANG_HW = 0.48, GANG_H = 1.98;   // 연결 통로 문간 반폭·높이(객실 바닥에서, 그림 horde/view.js와 같다)
const trainSolids = (s) => {
  const zc = s * TRACK_C, half = DOOR_W / 2;
  const car = (x0, za, x1, zb, y0, y1) => ({ ...rect(x0, Math.min(za, zb), x1, Math.max(za, zb), y0, y1, 'steel'), train: 'car' });
  const near = zc - s * CAR_HW, nearIn = zc - s * (CAR_HW - CAR_WALL);     // 승강장 쪽 옆벽 바깥·안 면
  const far = zc + s * CAR_HW, farIn = zc + s * (CAR_HW - CAR_WALL);
  const cars = CARS.flatMap(({ a, b }) => {
    const ds = DOOR_X.filter((d) => d > a && d < b);
    const edges = [a, ...ds.flatMap((d) => [d - half, d + half]), b];
    const out = [
      car(a, zc - CAR_HW, b, zc + CAR_HW, TRACK_Y, CAR_FLOOR),
      car(a, zc - CAR_HW, b, zc + CAR_HW, CAR_CEIL, CAR_ROOF),
      car(a, farIn, b, far, CAR_FLOOR, CAR_CEIL)
    ];
    // 양 끝 벽: 운전실 쪽은 막히고, 칸 사이 쪽은 가운데 문간이 열려 있다
    for (const [x0, x1, cab] of [[a, a + 0.12, a === TRAIN_X0], [b - 0.12, b, b === TRAIN_X1]]) {
      if (cab) { out.push(car(x0, zc - CAR_HW, x1, zc + CAR_HW, CAR_FLOOR, CAR_CEIL)); continue; }
      out.push(car(x0, zc - CAR_HW, x1, zc - GANG_HW, CAR_FLOOR, CAR_CEIL), car(x0, zc + GANG_HW, x1, zc + CAR_HW, CAR_FLOOR, CAR_CEIL),
        car(x0, zc - GANG_HW, x1, zc + GANG_HW, CAR_FLOOR + GANG_H, CAR_CEIL));
    }
    for (let i = 0; i + 1 < edges.length; i += 2) {
      out.push(car(edges[i], near, edges[i + 1], nearIn, CAR_FLOOR, CAR_CEIL));
      // 긴 의자: 문간 기둥·칸막이 자리(0.35 m)와 끝 벽을 비우고 양쪽 벽에 붙인다
      const x0 = i ? edges[i] + 0.35 : a + 0.12, x1 = i + 2 < edges.length ? edges[i + 1] - 0.35 : b - 0.12;
      out.push(car(x0, nearIn, x1, nearIn + s * SEAT_D, CAR_FLOOR, CAR_FLOOR + SEAT_H), car(x0, farIn, x1, farIn - s * SEAT_D, CAR_FLOOR, CAR_FLOOR + SEAT_H));
    }
    for (const d of ds) {
      out.push(car(d - half, near, d + half, nearIn, CAR_DOOR_TOP, CAR_CEIL));                       // 문 위 상인방
      out.push(car(d - half, s * (EDGE + 0.12), d + half, near, TRACK_Y, CAR_FLOOR));                  // 문턱(스크린 도어 ~ 열차 문)
    }
    return out;
  });
  // 칸 사이 통로: 바닥(선로까지)·양옆 막·위 막
  const gangs = CARS.slice(1).flatMap(({ a }, k) => {
    const x0 = CARS[k].b, x1 = a;
    return [
      car(x0, zc - CAR_HW, x1, zc + CAR_HW, TRACK_Y, CAR_FLOOR),
      car(x0, zc - CAR_HW, x1, zc - GANG_HW, CAR_FLOOR, CAR_ROOF), car(x0, zc + GANG_HW, x1, zc + CAR_HW, CAR_FLOOR, CAR_ROOF),
      car(x0, zc - GANG_HW, x1, zc + GANG_HW, CAR_FLOOR + GANG_H, CAR_ROOF)
    ];
  });
  return [...cars, ...gangs];
};
const trainBodies = both(trainSolids);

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
  // 자판기 셋(서쪽 기둥 옆에 나란히, 앞면은 승강장 가운데 쪽 z 2.2). 좀비 모드에서 부술 수 있다(무적의 방패)
  ...vendingMachine(-15.9, -15.0, 3.4, 2.2, { body: 'paint_red', sign: 'neon_pink', accent: 'white', id: 'vend1' }),
  ...vendingMachine(-14.95, -14.05, 3.4, 2.2, { body: 'paint_white', sign: 'neon_cyan', accent: 'container_red', id: 'vend2' }),
  ...vendingMachine(-14.0, -13.1, 3.4, 2.2, { body: 'paint_red', sign: 'neon_pink', accent: 'white', id: 'vend3' }),
  ...PILLAR_X.map((x) => rect(x - 0.3, -2.7, x + 0.3, -2.62, 0.6, 1.5, 'container_red'))
];

/* ---------------- 엘리베이터(가운데, 고장 나 1층에 멈춰 있다) ---------------- */

// 승강로: 동·서·남 세 면은 유리, 북쪽(-z) 두 층의 문은 열린 채(문짝이 양옆에 겹쳐 있다)다. 칸은 1층에 서 있고 문이 열려 있다.
// 2층 문으로 들어서면 빈 승강로로 떨어져 칸 지붕(y 2.75, 3.15 m 낙하)에 선다. 지붕은 막혀 있어(점검구 없음, 요청 2026-12-03) 칸 안으로 내려가지 못하고,
// 나가려면 승강로 유리(층마다 한 장씩, 좀비 모드에서 총·칼로 깬다)를 깨고 승강장으로 뛰어내린다. 좀비는 2층 문에서 뛰어내려 지붕까지 쫓아온다
const E = ELEV_HW;
const EDW = 0.9;          // 승강로 문간 반폭(열린 폭 1.8 m: 좀비 길찾기 칸이 2층 문으로 뛰어내려 칸 지붕까지 이어진다)
const CAR_TOP = 2.75;     // 칸 지붕 윗면(2층 바닥에서 3.15 m 아래: 길찾기 뛰어내리기 한도 3.2 m 안)
/** 승강로 유리 한 면(x0,z0~x1,z1): 1층 몫(0 ~ 2층 바닥판 밑면)과 2층 몫(2층 바닥 ~ 천장)은 깰 수 있고 바닥판 두께 몫은 그대로 */
const shaftGlass = (name, x0, z0, x1, z1) => [
  { ...rect(x0, z0, x1, z1, 0, SLAB_B, 'glass'), breakable: `${name}1` },
  rect(x0, z0, x1, z1, SLAB_B, SLAB_T, 'glass'),
  { ...rect(x0, z0, x1, z1, SLAB_T, ROOF, 'glass'), breakable: `${name}2` }
];
const elevatorShaft = [
  ...shaftGlass('elevW', -E - 0.12, -E, -E, E + 0.12),
  ...shaftGlass('elevE', E, -E, E + 0.12, E + 0.12),
  ...shaftGlass('elevS', -E, E, E, E + 0.12),
  // 북쪽 면: 층마다 양옆으로 밀려 겹친 철문짝, 문간 위는 유리(1층 문 위 ~ 바닥판 밑면, 2층 문 위 ~ 천장은 깰 수 있다)
  ...[0, SLAB_T].flatMap((y) => [
    rect(-E, -E - 0.12, -EDW, -E, y, y + 2.3, 'steel'),
    rect(EDW, -E - 0.12, E, -E, y, y + 2.3, 'steel'),
    rect(-E - 0.06, -E - 0.2, E + 0.06, -E - 0.12, y + 2.3, y + 2.45, 'metal_dark')
  ]),
  { ...rect(-E, -E - 0.12, E, -E, 2.3, SLAB_B, 'glass'), breakable: 'elevN1' },
  rect(-E, -E - 0.12, E, -E, SLAB_B, SLAB_T, 'glass'),
  { ...rect(-E, -E - 0.12, E, -E, SLAB_T + 2.3, ROOF, 'glass'), breakable: 'elevN2' },
  // 멈춘 칸: 세 벽 · 문간 양옆 앞판 · 막힌 지붕 · 지붕 위 기계
  rect(-E + 0.04, -E + 0.04, -E + 0.12, E - 0.04, 0, CAR_TOP - 0.25, 'steel'),
  rect(E - 0.12, -E + 0.04, E - 0.04, E - 0.04, 0, CAR_TOP - 0.25, 'steel'),
  rect(-E + 0.04, E - 0.12, E - 0.04, E - 0.04, 0, CAR_TOP - 0.25, 'steel'),
  rect(-E + 0.04, -E + 0.04, -EDW, -E + 0.12, 0, CAR_TOP - 0.25, 'steel'),
  rect(EDW, -E + 0.04, E - 0.04, -E + 0.12, 0, CAR_TOP - 0.25, 'steel'),
  rect(-E + 0.04, -E + 0.04, E - 0.04, E - 0.04, CAR_TOP - 0.25, CAR_TOP, 'metal_dark'),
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
  ].map(([text, textEn, bg, fg], i) => ({ type: 'sign', x: [-22, -13, 13, 22][i] * -s, y: 1.9, z: s * (TRACK_WALL - 0.03), rotY: s < 0 ? 0 : Math.PI, w: 3.6, h: 1.7, text, textEn, bg, fg }))),
  ...[-1, 1].map((s) => ({ type: 'sign', x: 0, y: 2.6, z: s * (TRACK_WALL - 0.03), rotY: s < 0 ? 0 : Math.PI, w: 5.2, h: 0.9, text: '한빛 Hanbit', textEn: 'Hanbit', bg: '#f4f4f0', fg: '#1f5f9e' })),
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
  // 멈춘 엘리베이터: 칸 지붕 기계에서 천장까지 늘어진 줄
  ...[0.96, 1.08].map((x) => ({ type: 'pipe', from: [x, CAR_TOP + 0.3, 1.02], to: [x, ROOF, 1.02], r: 0.025, mat: 'metal_dark' })),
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

// 좀비 문: 선 열차 객실 안, 승강장 쪽 문 앞 통로 가운데(요청 2026-12-03). 열차 문이 열리면 여기서 걸어 나온다(큰 좀비·보스는 director.js가 문 앞 승강장에 세운다)
const GATES = [-1, 1].flatMap((s) => DOOR_X.map((x, i) => ({
  id: `door_${s < 0 ? 'n' : 's'}${i + 1}`,
  name: `${s < 0 ? '북쪽' : '남쪽'} 열차 ${i + 1}번 문`, nameEn: `${s < 0 ? 'North' : 'South'} Train Door ${i + 1}`,
  x, z: s * TRACK_C, rotY: look(x, s * TRACK_C, x, 0)
})));

/**
 * 열차(요청 2026-12-02·03): 스테이지가 시작하면 양쪽 선로로 열차가 들어와 서고(arriveMs), 스크린 도어·열차 문이 열리고(openMs) 좀비가 객실 안에서 걸어 나온다.
 * 그 스테이지의 좀비가 다 나오면 waitMs 뒤 문이 닫히고(closeMs) 열차가 떠난다(departMs). 방장(director.js)이 단계를 정하고 화면(horde/view.js)이 그린다.
 * tracks: 선로 가운데 z와 들어오는 방향(+1 = 서 → 동), edge: 스크린 도어 줄의 |z|, doors: 문 가운데 x, x0~x1: 선 열차의 길이,
 * cars: 칸 수, hw: 차체 반폭, floor: 객실 바닥 윗면, travel: 들어오기 전·떠난 뒤 서는 자리에서 떨어진 거리(굴 속)
 */
const TRAIN = {
  tracks: [{ z: -TRACK_C, dir: 1 }, { z: TRACK_C, dir: -1 }],
  edge: EDGE, doors: DOOR_X, doorW: DOOR_W, doorH: SD_TOP, x0: TRAIN_X0, x1: TRAIN_X1, y: TRACK_Y,
  cars: CARS.length, hw: CAR_HW, floor: CAR_FLOOR, travel: 95,
  // 굴 입구(장막 선)의 |x|: 떠나는 열차는 탄 사람·좀비를 싣고 이 선을 지나간다. 넘어간 사람은 쓰러져 승강장으로 돌아온다(요청 2026-12-04)
  mouth: HALL_X + T / 2,
  arriveMs: 4500, openMs: 1200, waitMs: 3000, closeMs: 1200, departMs: 4500
};

export default {
  id: 'subway',
  name: '지하철 환승역',
  nameEn: 'Transfer Station',
  desc: '운행이 끊긴 지하 환승역. 2층 대합실에서 시작해, 스테이지마다 양쪽 선로로 들어오는 열차 안에서 걸어 나오는 좀비를 막는다. 열차에 탈 수는 있지만 탄 채로 문이 닫히면 칸 양 끝에서 좀비가 쏟아지고 열차가 떠나 굴로 들어가는 순간 쓰러진다. 들어오는 열차에 닿으면 사람은 치이고 좀비는 죽는다(경험치·보급품 없음). 서쪽 계단은 무너져 동쪽 계단으로만 올라가고, 문이 열린 채 1층에 멈춘 엘리베이터 승강로로 뛰어내리면 칸 지붕에 서고, 승강로 유리를 깨야 1층으로 내려갈 수 있다. 스크린 도어와 승강로 유리는 총에 맞으면 금이 가다 깨진다. 2층 천장은 대부분 무너져 하늘을 나는 적이 그 구멍으로 내려온다.', descEn: 'A dead underground transfer station. Start in the upper concourse and hold off the zombies that walk out of the trains pulling in on both tracks every stage. You can board a train, but stay aboard when the doors shut and zombies pour in from both ends, and you go down the moment the departing train carries you into the tunnel; an arriving train runs over anyone in its way, and zombies it hits die without giving XP or drops. The west stairs have collapsed so the east stairs are the only way up, and you can drop down the open shaft onto the roof of the elevator stuck on the ground floor, then shoot out the shaft glass to get down. Screen-door and shaft glass cracks and shatters under fire. Most of the concourse ceiling has caved in, and flying enemies swoop down through the gaps.',
  tag: '좀비 전용', tagEn: 'Zombies Only',
  size: { x: HALF_X * 2, z: HALF_Z * 2 },
  rulesets: ['classic'],
  modes: ['zombie'],
  horde: { gates: GATES, train: TRAIN, sky: SKY },
  theme: {
    // 바깥은 검다(요청 2026-12-03): 무너진 2층 천장 너머 하늘과 안개 모두 검정
    sky: '#000000', skyTop: '#000000', fog: [30, 110], sunDir: [0.15, 0.95, 0.2],
    sunColor: '#d4def0', sunIntensity: 0.4, ambient: 1.2, ground: 'tile'
  },
  spawns: {
    owner: people,
    charterer: GATES.map(({ x, z, rotY }) => ({ x, y: CAR_FLOOR, z, rotY })),
    ffa: []
  },
  solids: [...shell, ...curtainClip, ...brokenRoof, ...roofClip, ...roofDebris, ...tunnels, ...doors, ...pitStairs, ...trainBodies, ...platform, ...elevatorShaft, ...slab, ...rails, ...concourse, ...exitWay, ...lines],
  curtains: tunnelCurtains,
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
