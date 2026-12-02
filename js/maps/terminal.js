/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 시외버스 터미널(Bus Terminal). 해 질 녘 터미널의 세 갈래 길 폭파 미션 맵으로, 서쪽 하차장(공격)에서 대합실·승차장·정비동 세 길이 갈라져 동쪽의 수하물 하역장(A)과 배차 관제소(B)로 이어진다.
 */
import { box, cyl, doorwayWall } from './kit.js';

// 방위: 북 = -z, 남 = +z. 공격 진영 = 서쪽(-x) 하차장 대기실, 수비 진영 = 동쪽(+x) 기사 휴게실. 크기 84 × 56 m. 남북으로 거의 대칭이다.
//
//          x -42      -33    -26                            -3    4.2             17.8 20.6    27        42
//  z -28   ┌──────────┬──────┬─ 대합실(실내) ────────────────┬─────┬─ 수하물 하역장 ─┬────────────┬─────────┐
//          │ 상가동    │ 택시  │ 매표소                        │ 찾는 │ 컨베이어·단말   │            │ 차고지  │
//  z -17   │ (막힘)    │      문  매점 섬      의자·기둥     개찰구  문    [A 구역]     문   순환     │ (막힘)  │
//  z -12   │          ├ 쉼터  │                2번 홈 문      │ 로비 │       3번 홈 문 │   통로     │         │
//  z -9    ├──────────┤      ├안내소───────────┴─────────────┴─────┴────────┴───────┼─ 가림벽    ├─────────┤
//  z -6.8  │ 하차장    │      │      ┌서┐  간판 ═ 버스 뒤 길 ═ 발매기 ═ 버스 뒤 길 ═    │  ┌─────────┤ 기사    │
//  z -4.2  │ 대기실    문     │      │쪽│  └ 북쪽 1번 버스 ┘     └ 북쪽 2번 버스 ┘      │  │         문 휴게실  │
//  z 0     │ 공격   가림벽 안내탑 어귀 │끝│ 자판기·방호벽 ◀ 긴 시야 약 39 m ▶ 검표소·방호벽 게이트│ 구내식당 │ 수비    │
//  z 4.2   │ 스폰      문     │      │버│  ┌ 남쪽 1번 버스 ┐     ┌ 남쪽 2번 버스 ┐      │  │         문 스폰    │
//  z 6.8   │          │      │      └스┘ 장비함 ═ 버스 뒤 길 ═ 세차함 ═ 버스 뒤 길 ═    │  └─────────┤         │
//  z 9     ├──────────┤      ├컨테이너──┬────── 쪽문 ───────────────┬─────────── 문 ──┼─ 가림벽    ├─────────┤
//  z 12    │ 상가동    ├ 쉼터  │ 주유소    │ 정비동(지붕)              │                │            │ 차고지  │
//  z 17    │ (막힘)    │      │ 주유기 섬 둘 문  리프트에 올린 버스  선반 문    [B 구역]   문            │ (막힘)  │
//          │          │ 화단  │ 유조차    │ 공구함·작업대            │ 관제 부스·단말  │            │         │
//  z 28    └──────────┴──────┴──────────┴──────────────────────────┴─ 배차 관제소 ───┴────────────┴─────────┘
//
//  세 갈래 길
//    A 길(북, 실내): 서쪽 광장 → 대합실 서문 → 매점 섬을 돌아 → 개찰구(문 둘) → 수하물 찾는 로비 → A 서문. 양 진영은 로비에서 처음 마주친다.
//    가운데(승차장): 어귀 두 부스 사이로 들어가 서쪽 끝 버스를 돌면, 양쪽에 버스가 선 주행로가 동쪽 출차 게이트 너머 구내식당 벽까지 약 39 m 한눈에 보인다.
//    B 길(남, 반실내): 서쪽 광장 → 주유소 캐노피 → 정비동 큰 문 → 리프트에 올린 버스를 돌아 → 부품 선반 → B 서문. 버스 동쪽에서 처음 마주친다.
//  구역으로 들어가는 문은 구역마다 셋뿐이다.
//    A: 서문(개찰구 로비, 공격), 남문(승차장 북쪽 2번 버스 뒤, 가운데에서 오는 길), 동문(순환 통로, 수비).
//    B: 서문(정비동, 공격), 북문(승차장 남쪽 2번 버스 뒤, 가운데에서 오는 길), 동문(순환 통로, 수비).
//  길끼리 잇는 짧은 통로: 대합실 2번 홈 문과 정비동 쪽문은 1번 버스 뒤 좁은 길(서쪽 끝은 막혔다)로 나와 버스 사이 틈에서 주행로 한가운데에 닿는다.
//    A 남문과 B 북문은 2번 버스 뒤 좁은 길에 있고, 그 길은 버스 사이 틈과 게이트 쪽 끝에서 들어간다.
//  수비는 기사 휴게실 서쪽 두 문에서 순환 통로의 가림벽을 돌아 A·B 동문으로, 구내식당 모퉁이를 돌아 출차 게이트로 간다. A와 B는 서로 보이지 않는다.
//  버스·자판기·보관함·매점·부스 위는 clip으로 덮어 올라서지 못한다(수류탄은 넘어간다). 맵 밖은 보이지 않는 벽이다.
//  길목 도착 시간(tools/lane-timing.mjs, 걷기 5.2 m/s): 세 길목 모두 양 진영이 8초 안팎에 닿고 차이는 0.5초 안이다.

/* ---------------- 치수 ---------------- */

const WALL = 4.5;        // 마당 담 높이. 상자 위에서 뛰어도 넘겨다보지 못한다
const GATE_TOP = 3.4;    // 문 윗변. 뛰어도 머리가 닿지 않는다
const HALL_H = 5.2;      // 대합실·정비동 벽 높이(지붕 밑면)
const BLOCK_H = 6.6;     // 맵 가장자리 건물(상가동·차고지) 높이
const SCREEN_H = 3.4;    // 가림벽 높이. 옆에 딛고 오를 것을 두지 않는다
const RACK = 2.9;        // 보관함·중계함 높이. 위는 막이로 덮는다
const BUS_TOP = 3.3;     // 버스 지붕. 낮은 엄폐물(LOW) 위에서 뛰어도 넘겨다보지 못한다
const LOW = 0.9;         // 앉아서 숨는 낮은 엄폐물 높이
const CURB = 0.15;       // 승차홈 턱. 그냥 올라선다
const LID_TOP = 12;      // 막이 윗면
const PAVE = 0.02;       // 실내·마당 바닥 판 두께. 그 위로 구역 빛 띠 0.034
const PAINT = 0.015;     // 바닥 위 차선 두께

const FACE = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };

/* ---------------- 폭파 구역 ---------------- */

const SITE_A = { id: 'A', name: 'A 구역 · 수하물 하역장', nameEn: 'Site A · Baggage Dock', x: 11.2, y: 0, z: -18.4, w: 9, h: 3, d: 9 };
const SITE_B = { id: 'B', name: 'B 구역 · 배차 관제소', nameEn: 'Site B · Dispatch Yard', x: 11.2, y: 0, z: 18.4, w: 9, h: 3, d: 9 };

/* ---------------- 도형 도우미 ---------------- */

const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);
const lid = (x0, z0, x1, z1, y0) => rect(x0, z0, x1, z1, y0, LID_TOP, 'clip');
const slab = (x0, z0, x1, z1, mat, top = PAVE) => rect(x0, z0, x1, z1, 0, top, mat);
const paint = (x0, z0, x1, z1, mat = 'yellow') => rect(x0, z0, x1, z1, 0, PAINT, mat);
const crate = (x0, z0, x1, z1, top = 1.2, y0 = 0) => rect(x0, z0, x1, z1, y0, top, 'wood');
const barrier = (x0, z0, x1, z1) => rect(x0, z0, x1, z1, 0, LOW, 'concrete');
const column = (x, z, h, s = 0.7, mat = 'concrete') => rect(x - s / 2, z - s / 2, x + s / 2, z + s / 2, 0, h, mat);

/**
 * 버스 한 대(폭 2.6 m): 땅까지 막힌 하부, 차체, 짙은 창문 띠, 지붕, 옆면 띠 도장, 지붕 에어컨.
 * 밑으로 보이거나 지나가지 못하고, 지붕은 막이로 덮어 올라서지 못한다. 긴 변이 x쪽이면 동서로, z쪽이면 남북으로 선 버스다
 */
function bus(x0, z0, x1, z1, body, trim = 'white') {
  const alongX = x1 - x0 > z1 - z0, e = 0.025;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  return [
    rect(x0, z0, x1, z1, 0, 0.5, 'metal_dark'),
    rect(x0, z0, x1, z1, 0.5, 1.5, body),
    rect(x0, z0, x1, z1, 1.5, 2.55, 'tile'),
    rect(x0, z0, x1, z1, 2.55, BUS_TOP, body),
    alongX ? rect(x0, z0 - e, x1, z0, 0.95, 1.2, trim) : rect(x0 - e, z0, x0, z1, 0.95, 1.2, trim),
    alongX ? rect(x0, z1, x1, z1 + e, 0.95, 1.2, trim) : rect(x1, z0, x1 + e, z1, 0.95, 1.2, trim),
    alongX ? rect(cx - 1.6, cz - 0.8, cx + 1.6, cz + 0.8, BUS_TOP, BUS_TOP + 0.26, 'white') : rect(cx - 0.8, cz - 1.6, cx + 0.8, cz + 1.6, BUS_TOP, BUS_TOP + 0.26, 'white'),
    lid(x0, z0, x1, z1, BUS_TOP)
  ];
}

/** 구역 둘레에 바닥 빛 띠. 설치할 수 있는 범위를 바닥에서 바로 읽게 한다 */
function outline(s, mat, t = 0.12) {
  const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2, z0 = s.z - s.d / 2, z1 = s.z + s.d / 2, y0 = PAVE, y1 = 0.034;
  return [
    rect(x0, z0, x1, z0 + t, y0, y1, mat), rect(x0, z1 - t, x1, z1, y0, y1, mat),
    rect(x0, z0 + t, x0 + t, z1 - t, y0, y1, mat), rect(x1 - t, z0 + t, x1, z1 - t, y0, y1, mat)
  ];
}

/**
 * 보관함·중계함 한 줄과 긴 면의 빛 띠. 빛 띠 턱이나 윗면에 서지 못하게 막이로 덮는다.
 * walled = 작은 좌표 쪽 긴 면이 벽에 붙어 있다(그쪽 빛 띠는 달지 않는다)
 */
function rackRow(x0, z0, x1, z1, neon, walled = false) {
  const alongX = x1 - x0 > z1 - z0, y0 = RACK - 0.4, y1 = RACK - 0.32;
  const out = [
    rect(x0, z0, x1, z1, 0, RACK, 'metal_dark'),
    alongX ? rect(x0, z1, x1, z1 + 0.04, y0, y1, neon) : rect(x1, z0, x1 + 0.04, z1, y0, y1, neon),
    alongX ? lid(x0, z0 - 0.06, x1, z1 + 0.06, y0) : lid(x0 - 0.06, z0, x1 + 0.06, z1, y0)
  ];
  if (!walled) out.push(alongX ? rect(x0, z0 - 0.04, x1, z0, y0, y1, neon) : rect(x0 - 0.04, z0, x0, z1, y0, y1, neon));
  return out;
}

/** 천창이 난 평지붕: 바깥 테두리 (x0,z0)~(x1,z1)에서 천창 (gx0,gz0)~(gx1,gz1)만 유리로 둔다 */
function skylitRoof(x0, z0, x1, z1, y, gx0, gz0, gx1, gz1, mat = 'metal_dark') {
  return [
    rect(x0, z0, x1, gz0, y, y + 0.3, mat),
    rect(x0, gz1, x1, z1, y, y + 0.3, mat),
    rect(x0, gz0, gx0, gz1, y, y + 0.3, mat),
    rect(gx1, gz0, x1, gz1, y, y + 0.3, mat),
    rect(gx0, gz0, gx1, gz1, y + 0.24, y + 0.28, 'glass')
  ];
}

/* ---------------- 외곽: 가장자리 건물과 담 ---------------- */

const edges = [
  // 서쪽 상가동 둘(사이가 공격 진영 대기실), 동쪽 차고지 건물 둘(사이가 수비 진영 휴게실). 들어갈 수 없다
  rect(-42, -28, -33, -9, 0, BLOCK_H, 'brick'),
  rect(-42, 9, -33, 28, 0, BLOCK_H, 'brick'),
  rect(27, -28, 42, -9, 0, BLOCK_H, 'concrete'),
  rect(27, 9, 42, 28, 0, BLOCK_H, 'concrete'),
  // 광장과 순환 통로의 북쪽·남쪽 담
  rect(-33, -28, -26, -27.6, 0, WALL, 'brick'),
  rect(-33, 27.6, -26, 28, 0, WALL, 'brick'),
  rect(18, -28, 27, -27.6, 0, WALL, 'brick'),
  rect(18, 27.6, 27, 28, 0, WALL, 'brick')
];

/* ---------------- 하차장 대기실 (공격 진영) ---------------- */

const arrivals = [
  rect(-42, -9, -41.6, 9, 0, WALL, 'plaster'),
  // 동쪽 문 둘. 안쪽 가림벽이 문에서 스폰을 가린다
  doorwayWall(-33.2, -9, -33.2, 9, WALL, 0.4, 'plaster', { at: [-5.5, 5.5], w: 2.8, top: GATE_TOP }),
  rect(-36.2, -4.4, -35.8, 4.4, 0, 3, 'plaster'),
  slab(-41.6, -9, -33.4, 9, 'stone'),
  skylitRoof(-42, -9, -33, 9, WALL, -40, -3, -37, 3),
  // 벽 쪽 긴 의자와 수하물 수레
  rect(-41.6, -3.2, -41, 3.2, 0, 0.5, 'wood_dark'),
  rect(-34.6, -1.2, -33.4, 1.2, 0, LOW, 'steel')
];

/* ---------------- 서쪽 광장 (세 길이 갈라지는 곳) ---------------- */

const forecourt = [
  // 택시 승강장 쉼터(북)와 시내버스 정류장 쉼터(남): 뒷판이 상가동 벽에서 나와 광장을 남북으로 길게 보는 시야를 끊는다
  rect(-33, -12.3, -28.6, -11.9, 0, 2.5, 'steel'),
  rect(-33, -13.7, -28.4, -11.7, 2.5, 2.62, 'metal_dark'),
  lid(-33, -13.7, -28.4, -11.7, 2.62),
  rect(-32.6, -13.3, -29.4, -12.8, 0, 0.45, 'wood_dark'),
  rect(-33, 11.9, -28.6, 12.3, 0, 2.5, 'steel'),
  rect(-33, 11.7, -28.4, 13.7, 2.5, 2.62, 'metal_dark'),
  lid(-33, 11.7, -28.4, 13.7, 2.62),
  rect(-32.6, 12.8, -29.4, 13.3, 0, 0.45, 'wood_dark'),
  // 승차장 어귀 앞 안내탑(둥근 광고 기둥): 쉼터 끝과 대합실 벽 사이로 남북을 길게 보는 시야를 끊는다
  cyl(-27.4, 0, 0, 1.35, 3.4, 'plaster'), cyl(-27.4, 3.4, 0, 1.5, 0.2, 'metal_dark'), cyl(-27.4, 3.6, 0, 1.35, 8.4, 'clip'),
  // 손님을 기다리는 택시(낮은 엄폐물): 차체와 지붕
  rect(-32.4, -24.6, -30.6, -20.4, 0, 0.95, 'yellow'),
  rect(-32.3, -23.6, -30.7, -21.4, 0.95, 1.5, 'tile'),
  // 화단 턱과 우체통
  rect(-32.9, 19, -31.9, 25, 0, 0.5, 'stone'),
  rect(-27, -25.4, -26.2, -24.6, 0, 1.3, 'container_red'),
  // 승차장 어귀 횡단보도와 택시 정차선
  [-4.4, -2.6, -0.9, 0.9, 2.6, 4.4].map((z) => paint(-25.6, z - 0.3, -22.4, z + 0.3)),
  paint(-30.4, -25.6, -30.2, -19.4),
  paint(-32.6, -19.5, -30.2, -19.3)
];

/* ---------------- 대합실 (A 길, 실내) ---------------- */

const SHOP = rect(-16, -20, -12, -14.5, 0, 2.8, 'wood_dark');
const VEND_A = rect(-2.85, -18.2, -1.9, -15.8, 0, 2.1, 'container_red');

const hall = [
  // 벽: 서문 하나(광장), 남쪽 2번 홈 문 하나(승차장으로 나가는 짧은 통로). 동쪽 벽은 A 구역 서쪽 담이다
  doorwayWall(-25.8, -27.6, -25.8, -9, HALL_H, 0.4, 'plaster', { at: -17, w: 3.4, top: GATE_TOP }),
  rect(-26, -28, 4.4, -27.6, 0, HALL_H, 'plaster'),
  doorwayWall(-25.6, -9.2, 4, -9.2, HALL_H, 0.4, 'plaster', { at: -8, w: 3, top: GATE_TOP }),
  slab(-25.6, -27.6, 4, -9.4, 'stone'),
  // 지붕과 가운데 긴 천창
  skylitRoof(-26.2, -28, 4.4, -9, HALL_H, -20, -20.5, -7, -15.5),
  rect(-20, -18.1, -7, -17.9, HALL_H - 0.3, HALL_H, 'steel'),
  // 매표소(북쪽 벽): 창구 받침, 유리, 머리 간판 받침. 창구 안으로는 들어갈 수 없다
  rect(-21, -27.6, -9, -25.6, 0, 1.05, 'wood_dark'),
  rect(-21, -27.6, -9, -25.6, 1.05, 2.4, 'clip'),
  rect(-21, -25.72, -9, -25.64, 1.05, 2.4, 'glass'),
  rect(-21, -27.6, -9, -25.5, 2.4, 3, 'metal_dark'),
  // 매점 섬: 서문에서 개찰구 쪽을 곧장 보는 시야를 끊는다. 북쪽이나 남쪽으로 돌아간다
  SHOP, rect(-16.3, -20.3, -11.7, -14.2, 2.8, 2.95, 'container_red'), lid(-16.3, -20.3, -11.7, -14.2, 2.95),
  rect(-16.55, -19.2, -16, -15.3, 0, 1.05, 'wood'),
  // 기둥 넷
  [[-21, -23], [-21, -11.8], [-10.5, -23], [-10.5, -11.8]].map(([x, z]) => column(x, z, HALL_H)),
  // 대합실 의자(앉아서 숨는 높이): 서쪽 둘, 개찰구 앞 둘
  rect(-24.4, -21.4, -22, -20.8, 0, LOW, 'wood_dark'),
  rect(-24.4, -13.2, -22, -12.6, 0, LOW, 'wood_dark'),
  rect(-7.6, -21.2, -7, -18.4, 0, LOW, 'wood_dark'),
  rect(-7.6, -16.6, -7, -13.8, 0, LOW, 'wood_dark'),
  // 개찰구 칸막이: 문 둘. 그 너머가 수하물 찾는 로비다
  doorwayWall(-3, -27.6, -3, -9.4, HALL_H, 0.3, 'steel', { at: [-22.5, -12.5], w: 3, top: 2.7 }),
  // 로비: 칸막이 앞 자판기(공격이 A 서문을 엿보는 엄폐물), 수하물 수레, 긴 의자
  VEND_A, lid(-2.85, -18.2, -1.9, -15.8, 2.1),
  rect(-1.9, -18, -1.86, -16, 0.5, 1.8, 'tile'), rect(-1.9, -18, -1.86, -16, 1.85, 1.95, 'neon_pink'),
  rect(1.4, -12.6, 3.4, -11.6, 0, LOW, 'steel'),
  rect(-0.6, -27.2, 2.6, -26.6, 0, 0.5, 'wood_dark')
];

/* ---------------- 승차장 (가운데 길: 긴 시야 하나) ---------------- */

const HOME_KIOSK = rect(-26, -9, -24, -5.6, 0, 2.7, 'white');
const HYDRANT = rect(-26, 5.6, -24, 9, 0, 2.2, 'container_red');   // 소방 장비 컨테이너
const TICKET = rect(0.8, -9, 1.8, -6.8, 0, 2.6, 'steel');
const PYLON_N = rect(-12.4, -9, -11.4, -6.8, 0, 2.6, 'white');
const PYLON_S = rect(-12.4, 6.8, -11.4, 9, 0, 2.6, 'metal_dark');
const WASH = rect(0.8, 6.8, 1.8, 9, 0, 2.6, 'metal_dark');
const SNACK = rect(-14.6, 1.4, -13.2, 2.8, 0, 2.2, 'container_red');
const CHECK = rect(12.6, -2.8, 14, -1.4, 0, 2.4, 'white');

const apron = [
  // 서쪽 끝을 가로막고 선 버스: 광장과 스폰에서 주행로가 보이지 않는다. 북쪽이나 남쪽 끝을 돌아 들어간다
  bus(-21.3, -5.5, -18.7, 5.5, 'white', 'container_red'),
  // 승차홈에 선 버스 넷. 버스 뒤(벽 쪽) 2.2 m는 좁은 길이고, 대합실 2번 홈 문·정비동 쪽문·A 남문·B 북문이 그리로 나온다
  bus(-12.4, -6.8, -1.4, -4.2, 'deck', 'white'),
  bus(4, -6.8, 15, -4.2, 'white', 'deck'),
  bus(-12.4, 4.2, -1.4, 6.8, 'yellow', 'metal_dark'),
  bus(4, 4.2, 15, 6.8, 'container_red', 'white'),
  // 북쪽 승차홈 턱과 차양(버스 지붕보다 높다)
  rect(-24, -9, 17.6, -6.8, 0, CURB, 'concrete'),
  rect(-26, -9, 17.6, -6.5, 3.9, 4.05, 'metal_dark'),
  // 서쪽 어귀 두 모퉁이의 승차홈 안내소와 소방 장비 컨테이너: 그 사이 11 m가 승차장 어귀이고, 바로 뒤 서쪽 끝 버스와 엇갈려 광장에서 안이 보이지 않는다
  // 버스 뒤 좁은 길을 끊는 것들: 1번 버스 서쪽 끝의 홈 간판·장비함(서쪽에서는 들어가지 못한다), 버스 사이 틈의 승차권 발매기·세차 장비함
  HOME_KIOSK, rect(-26, -9, -23.8, -5.4, 2.7, 2.85, 'metal_dark'), lid(-26, -9, -23.8, -5.4, 2.85),
  rect(-24, -8.4, -23.96, -6.2, 1.1, 2.2, 'tile'),
  TICKET, lid(0.8, -9, 1.8, -6.8, 2.6),
  PYLON_N, lid(-12.4, -9, -11.4, -6.8, 2.6),
  PYLON_S, lid(-12.4, 6.8, -11.4, 9, 2.6),
  HYDRANT, lid(-26, 5.6, -24, 9, 2.2),
  WASH, lid(0.8, 6.8, 1.8, 9, 2.6),
  // 주행로 엄폐물: 서쪽 끝(공격) 자판기와 방호벽, 가운데 가로등 화단, 동쪽 끝(수비) 검표소와 방호벽
  SNACK, lid(-14.6, 1.4, -13.2, 2.8, 2.2),
  rect(-14.5, 1.36, -13.3, 1.4, 0.5, 1.9, 'tile'), rect(-14.5, 1.36, -13.3, 1.4, 1.95, 2.05, 'neon_cyan'),
  barrier(-13.8, -3, -13.2, -0.6),
  rect(-0.9, -0.6, 0.9, 0.6, 0, LOW, 'stone'),
  CHECK, rect(12.4, -3, 14.2, -1.2, 2.4, 2.55, 'metal_dark'), lid(12.4, -3, 14.2, -1.2, 2.55),
  rect(12.56, -2.6, 12.6, -1.6, 1.1, 2.1, 'tile'),
  barrier(13.2, 0.6, 13.8, 3),
  // 출차 게이트(동쪽 끝): 순환 통로로 나가는 4.4 m 문
  doorwayWall(17.8, -9, 17.8, 9, WALL, 0.4, 'concrete', { at: 0, w: 4.4, top: 3.7 }),
  // 차선: 가운데 점선, 버스 정차 칸, 게이트 정지선
  [-17, -10.4, -6.4, 3, 7, 11].map((x) => paint(x, -0.08, x + 2.4, 0.08)),
  paint(-12.4, -4.12, -1.4, -4, 'white'), paint(4, -4.12, 15, -4, 'white'),
  paint(-12.4, 4, -1.4, 4.12, 'white'), paint(4, 4, 15, 4.12, 'white'),
  paint(16.2, -2.2, 16.5, 2.2)
];

/* ---------------- 승차장 남쪽 벽 (주유소 담 · 정비동 벽) ---------------- */

const southWall = [
  rect(-26, 9, -13, 9.4, 0, WALL, 'concrete'),
  doorwayWall(-13, 9.2, 4, 9.2, HALL_H, 0.4, 'steel', { at: -8, w: 3, top: GATE_TOP })
];

/* ---------------- 주유소와 정비동 (B 길, 반실내) ---------------- */

const TANKER_LID = lid(-25.4, 25.3, -14.2, 27.5, 2.5);
const TOOLS = rect(-12.6, 21.4, -11.8, 25, 0, 2, 'container_red');
const SHELF = rect(0.6, 12.6, 1.6, 15.6, 0, 2.6, 'metal_dark');

const fuel = [
  rect(-26, 27.6, -13, 28, 0, WALL, 'concrete'),
  // 주유기 섬 둘: 턱, 주유기 둘, 캐노피 기둥. 섬 사이 3.6 m가 정비동 큰 문으로 가는 길이다
  [14, 22].map((zc) => [
    rect(-21.3, zc - 2.2, -19.7, zc + 2.2, 0, 0.2, 'concrete'),
    rect(-21, zc - 1.6, -20, zc - 0.8, 0.2, 1.7, 'white'), rect(-21.05, zc - 1.65, -19.95, zc - 0.75, 1.7, 1.9, 'container_red'),
    rect(-21, zc + 0.8, -20, zc + 1.6, 0.2, 1.7, 'white'), rect(-21.05, zc + 0.75, -19.95, zc + 1.65, 1.7, 1.9, 'container_red'),
    cyl(-20.5, 0.2, zc, 0.18, 4.4, 'steel')
  ]),
  rect(-24.6, 10.4, -16.4, 25.6, 4.3, 4.6, 'white'),
  rect(-24.75, 10.25, -16.25, 25.75, 4.6, 4.95, 'container_red'),
  // 남쪽 담 앞에 선 유조차: 운전실, 하부, 탱크. 위는 막이다
  rect(-25.4, 25.3, -23.2, 27.5, 0, 2.5, 'container_red'),
  rect(-23.2, 25.5, -14.2, 27.3, 0, 0.9, 'metal_dark'),
  rect(-23, 25.3, -14.2, 27.5, 0.9, 2.9, 'tank'),
  TANKER_LID,
  // 가격 표지 기둥, 정비동 벽 앞 소화기함
  rect(-25.6, 10, -25.2, 11.4, 0, 4.2, 'metal_dark'),
  rect(-13.6, 21.8, -13, 23.2, 0, 1.4, 'container_red')
];

const garage = [
  // 벽: 서쪽 큰 문(주유소 쪽), 북쪽 쪽문(승차장 버스 뒤). 동쪽 벽은 B 구역 서쪽 담이다
  doorwayWall(-12.8, 9.4, -12.8, 27.6, HALL_H, 0.4, 'steel', { at: 17, w: 4.2, top: 3.7 }),
  rect(-13, 27.6, 4.4, 28, 0, HALL_H, 'steel'),
  slab(-12.6, 9.4, 4, 27.6, 'concrete'),
  skylitRoof(-13.2, 9, 4.4, 28, HALL_H, -9, 14.5, -1, 21.5),
  rect(-9, 17.9, -1, 18.1, HALL_H - 0.3, HALL_H, 'steel'),
  // 리프트에 올린 버스: 큰 문에서 B 서문을 곧장 보는 시야를 끊는다. 북쪽이나 남쪽으로 돌아간다
  bus(-6.3, 12.4, -3.7, 23.4, 'white', 'deck'),
  // 공구함(위는 막이), 작업대, 타이어 더미. 버스와 B 서문 사이에는 부품 선반(공격이 B 서문을 엿보는 엄폐물)과 방호벽
  TOOLS, lid(-12.6, 21.4, -11.8, 25, 2),
  SHELF, lid(0.6, 12.6, 1.6, 15.6, 2.6),
  rect(-1.6, 26.7, 3.4, 27.6, 0, LOW, 'wood_dark'),
  cyl(-11.7, 0, 10.4, 0.55, 1.2, 'metal_dark'),
  cyl(-10.9, 0, 26.6, 0.55, 0.8, 'metal_dark'),
  crate(-2.6, 24.4, -1.4, 25.6),
  barrier(0.6, 19.2, 1.2, 21.6)
];

/* ---------------- A 구역: 수하물 하역장 ---------------- */

const siteA = [
  // 담: 서문(개찰구 로비), 남문(승차장 3번 홈 버스 뒤), 동문(순환 통로). 서쪽 담은 대합실 벽이라 지붕 높이까지 올라간다
  doorwayWall(4.2, -27.6, 4.2, -9, HALL_H, 0.4, 'plaster', { at: -17, w: 3.2, top: GATE_TOP }),
  doorwayWall(4.4, -9.2, 17.6, -9.2, WALL, 0.4, 'concrete', { at: 13.1, w: 3, top: GATE_TOP }),
  rect(4.4, -28, 18, -27.6, 0, WALL, 'concrete'),
  doorwayWall(17.8, -27.6, 17.8, -9, WALL, 0.4, 'concrete', { at: -17, w: 3, top: GATE_TOP }),
  slab(4.4, -27.6, 17.6, -9.4, 'stone'),
  // 북쪽 차양 아래 수하물 컨베이어와 짐
  rect(4.4, -28, 18, -24.6, WALL, WALL + 0.25, 'metal_dark'),
  rect(5.6, -27.6, 16.4, -26.3, 0, 0.9, 'steel'),
  rect(5.7, -27.5, 16.3, -26.4, 0.9, 0.94, 'metal_dark'),
  rect(7, -27.3, 7.9, -26.6, 0.94, 1.5, 'container_red'),
  rect(13.4, -27.3, 14.6, -26.6, 0.94, 1.35, 'wood'),
  // 구역 안: 수하물 전산 단말(수비 팀 컴퓨터)과 보관함 두 줄. 가운데 줄이 서문과 동문 사이 시야를 끊는다
  rect(9.6, -26.3, 12.6, -25.5, 0, 1.05, 'metal_dark'),
  rect(9.6, -25.5, 12.6, -25.46, 0.85, 0.93, 'neon_cyan'),
  rackRow(9.4, -17.6, 13.4, -16.6, 'neon_cyan'),
  rackRow(13.8, -24.4, 14.8, -20.4, 'neon_cyan'),
  outline(SITE_A, 'neon_cyan'),
  // 남문 앞 수하물 수레, 서문 옆 상자
  rect(10.4, -12.6, 12.4, -11.6, 0, LOW, 'steel'),
  crate(5, -22, 6.2, -20.8)
];

/* ---------------- B 구역: 배차 관제소 ---------------- */

const BOOTH = rect(12.8, 24.2, 17.6, 27.6, 0, 2.9, 'white');

const siteB = [
  // 담: 서문(정비동), 북문(승차장 남쪽 2번 버스 뒤), 동문(순환 통로). 서쪽 담은 정비동 벽이다
  doorwayWall(4.2, 9, 4.2, 27.6, HALL_H, 0.4, 'steel', { at: 17, w: 3.2, top: GATE_TOP }),
  doorwayWall(4.4, 9.2, 17.6, 9.2, WALL, 0.4, 'concrete', { at: 13.1, w: 3, top: GATE_TOP }),
  rect(4.4, 27.6, 18, 28, 0, WALL, 'concrete'),
  doorwayWall(17.8, 9, 17.8, 27.6, WALL, 0.4, 'concrete', { at: 17, w: 3, top: GATE_TOP }),
  slab(4.4, 9.4, 17.6, 27.6, 'stone'),
  // 남동쪽 관제 부스(들어갈 수 없다): 몸통, 창, 지붕. 위는 막이다
  BOOTH, rect(13.4, 24.16, 17, 24.2, 1.25, 2.3, 'tile'),
  rect(12.6, 24, 17.6, 27.6, 2.9, 3.1, 'metal_dark'), lid(12.6, 24, 17.6, 27.6, 3.1),
  // 구역 안: 배차 관제 탁자(수비 팀 컴퓨터)와 무전 중계함 두 줄. 가운데 줄이 서문과 동문 사이 시야를 끊는다
  rect(13.4, 23.4, 16.2, 24.16, 0, 1, 'metal_dark'),
  rect(13.4, 23.36, 16.2, 23.4, 0.8, 0.88, 'neon_pink'),
  rackRow(9.4, 16.6, 13.4, 17.6, 'neon_pink'),
  rackRow(5.4, 24.6, 10.4, 25.6, 'neon_pink'),
  outline(SITE_B, 'neon_pink'),
  // 북문 앞 방호벽, 서문 옆 상자
  barrier(10.4, 11.6, 12.4, 12.2),
  crate(5, 20.8, 6.2, 22)
];

/* ---------------- 순환 통로 (수비 진영 뒤) ---------------- */

const CANTEEN = rect(20.6, -4, 27, 4, 0, 3.2, 'plaster');

const rotation = [
  // 가림벽 둘과 가운데 구내식당: 통로를 남북으로 길게 보는 시야와 휴게실 안에서 게이트 너머 주행로를 보는 시야를 끊는다.
  // 게이트와 식당 사이 2.6 m가 통로의 북쪽과 남쪽을 잇고, 수비가 게이트 모퉁이에서 주행로를 엿본다
  rect(18, -8.2, 23.5, -7.8, 0, SCREEN_H, 'concrete'),
  rect(18, 7.8, 23.5, 8.2, 0, SCREEN_H, 'concrete'),
  CANTEEN, rect(20.4, -4.2, 27, 4.2, 3.2, 3.4, 'metal_dark'), lid(20.4, -4.2, 27, 4.2, 3.4),
  rect(20.56, -2.6, 20.6, 2.6, 1.1, 2.4, 'tile'),
  rect(20.1, -3, 20.6, 3, 2.5, 2.62, 'container_red'),
  // 엄폐물: A 동문 옆 상자, 북쪽 끝 방호벽, B 동문 옆 상자, 남쪽 끝 수하물 견인차
  crate(18, -14.6, 19.2, -13.4),
  barrier(24.4, -21.6, 26.8, -21),
  crate(18, 13.4, 19.2, 14.6),
  rect(24.4, 19.6, 26.2, 22.6, 0, 1.1, 'yellow'),
  rect(24.6, 21.2, 26, 22.4, 1.1, 1.7, 'tile')
];

/* ---------------- 기사 휴게실 (수비 진영) ---------------- */

const lounge = [
  rect(41.6, -9, 42, 9, 0, WALL, 'plaster'),
  // 서쪽 문 둘. 안쪽 칸막이가 문에서 스폰을 가린다
  doorwayWall(27.2, -9, 27.2, 9, WALL, 0.4, 'plaster', { at: [-5.5, 5.5], w: 2.8, top: GATE_TOP }),
  rect(29.8, -4.4, 30.2, 4.4, 0, 3, 'plaster'),
  slab(27.4, -9, 41.6, 9, 'wood'),
  skylitRoof(27, -9, 42, 9, WALL, 33, -3, 37, 3),
  // 운행 상황 탁자(현황판은 그 위 벽에 건다)와 사물함
  rect(40.2, -6, 41.6, 6, 0, 1, 'wood_dark'),
  rect(31, -9, 34, -8.3, 0, 2.1, 'metal_dark')
];

/* ---------------- 맵 밖 경치 ---------------- */

const scenery = [
  rect(-64, -72, -34, -54, 0, 27, 'plaster'),
  rect(-12, -78, 12, -60, 0, 34, 'concrete'),
  rect(30, -70, 56, -52, 0, 23, 'plaster'),
  rect(-50, 50, -22, 66, 0, 18, 'brick'),
  rect(4, 54, 40, 72, 0, 22, 'concrete'),
  rect(62, -22, 80, 22, 0, 15, 'metal_dark'),
  rect(-84, -26, -60, 20, 0, 20, 'plaster'),
  // 터미널 광고탑과 급수탑
  cyl(36, 0, -42, 0.6, 17, 'steel'),
  rect(32, -42.4, 40, -41.6, 12.5, 16.5, 'metal_dark'),
  cyl(-38, 0, 44, 2.6, 13, 'concrete')
];

const solids = [
  ...edges, ...arrivals, ...forecourt, ...hall, ...apron, ...southWall, ...fuel, ...garage,
  ...siteA, ...siteB, ...rotation, ...lounge, ...scenery
].flat(Infinity);

/* ---------------- 장식 도우미 ---------------- */

/** 표지판 글자의 영어 짝(core/i18n.js loc). 한국어 글자를 그대로 열쇠로 쓴다 */
const SIGN_EN = {
  '시외버스 터미널': 'Intercity Bus Terminal',
  '대합실': 'Waiting Hall',
  '매표소': 'Tickets',
  '매점': 'Snack Bar',
  '개찰구 · A 구역': 'Ticket Gate · Site A',
  '수하물 하역장': 'Baggage Dock',
  '정비동': 'Maintenance Bay',
  '주유소\n경유 1,540': 'Fuel\nDiesel 1,540',
  '배차 관제소': 'Dispatch',
  '기사 휴게실': "Drivers' Lounge",
  '구내식당': 'Canteen',
  '하차장': 'Arrivals',
  '← 대합실 · A 구역': '← Waiting Hall · Site A',
  '승차장 · 가운데': 'Bus Apron · Mid',
  '정비동 · B 구역 →': 'Maintenance Bay · Site B →',
  '대합실 · A 구역 →': 'Waiting Hall · Site A →',
  '← 정비동 · B 구역': '← Maintenance Bay · Site B',
  '승차장 2번 홈': 'Apron · Bay 2',
  '승차장': 'Bus Apron',
  '출차 게이트': 'Exit Gate',
  '← A 구역': '← Site A',
  'B 구역 →': 'Site B →',
  'A 구역 →': 'Site A →',
  '← B 구역': '← Site B',
  '1 서울': '1 Seoul',
  '2 대전': '2 Daejeon',
  '3 부산': '3 Busan',
  '4 강릉': '4 Gangneung',
  '출발 안내\n19:40 서울 1번 홈 · 19:55 대전 2번 홈\n20:10 부산 3번 홈 · 20:30 강릉 4번 홈': 'Departures\n19:40 Seoul Bay 1 · 19:55 Daejeon Bay 2\n20:10 Busan Bay 3 · 20:30 Gangneung Bay 4',
  '수하물 전산 A\n보관 37 · 미수령 4': 'Baggage Terminal A\nStored 37 · Unclaimed 4',
  '보관함 A-1': 'Lockers A-1',
  '보관함 A-2 · 잠김': 'Lockers A-2 · Locked',
  '배차 관제 B\n막차 23:10': 'Dispatch Console B\nLast Bus 23:10',
  '무전 중계 B-1': 'Radio Relay B-1',
  '무전 중계 B-2 · 수신': 'Radio Relay B-2 · RX',
  '시외버스 터미널 운행 상황실\nA 수하물 하역장 · B 배차 관제소': 'Bus Terminal Operations Room\nA Baggage Dock · B Dispatch'
};
const sign = (x, y, z, face, w, h, text, bg = '#18232d', fg = '#e8f1f7') => ({ type: 'sign', x, y, z, rotY: FACE[face], w, h, text, textEn: SIGN_EN[text], bg, fg });
/** 구역 글자판: 노랑 바탕에 검은 글자. 다가오는 길에서 멀리서도 읽힌다 */
const letter = (id, x, y, z, face, s = 1.4) => sign(x, y, z, face, s, s, id, '#ffd21f', '#111418');
const signA = (x, y, z, face, w, h, text) => sign(x, y, z, face, w, h, text, '#0f2233', '#35e0ff');
const signB = (x, y, z, face, w, h, text) => sign(x, y, z, face, w, h, text, '#2a0f1f', '#ff8fb8');
const lit = (x, y, z, face, w, h, text) => sign(x, y, z, face, w, h, text, '#0d2a45', '#ffffff');
const screen = (x, y, z, face, text, w = 0.9, h = 0.5, fg = '#35e0ff') => sign(x, y, z, face, w, h, text, '#06141c', fg);
const pipe = (from, to, r = 0.05, mat = 'metal_dark') => ({ type: 'pipe', from, to, r, mat });
const lamp = (x, y, z, color, r = 0.13) => ({ type: 'lantern', x, y, z, r, cord: 0, color });
const vent = (x, y, z, face, w, h, d = 0.1) => ({ type: 'vent', x, y, z, rotY: FACE[face], w, h, d });
const RED = '#ff3b30', GREEN = '#3ddc84', AMBER = '#ffb340', WARM = '#ffe9c4', COOL = '#d8f2ff';

/** 벽에 단 등: 받침대 + 발광 구(진짜 조명은 앞의 넷뿐이다) */
function wallLamp(x, y, z, face, color = WARM) {
  const nx = face === '+x' ? 1 : face === '-x' ? -1 : 0, nz = face === '+z' ? 1 : face === '-z' ? -1 : 0;
  return [
    pipe([x, y + 0.25, z], [x + nx * 0.55, y + 0.25, z + nz * 0.55], 0.03),
    { type: 'light', x: x + nx * 0.55, y, z: z + nz * 0.55, color, intensity: 0.8, dist: 10 }
  ];
}

/** 가로등(충돌 없음): 기둥, 팔, 발광 구 */
function streetLamp(x, z, h, dx = 0.9, dz = 0, y0 = 0) {
  return [
    pipe([x, y0, z], [x, h, z], 0.07, 'steel'),
    pipe([x, h, z], [x + dx, h, z + dz], 0.05, 'steel'),
    { type: 'light', x: x + dx, y: h - 0.25, z: z + dz, color: '#ffe2b0', intensity: 0.9, dist: 12 }
  ];
}

/** 버스 바퀴 넷과 앞뒤 등(충돌 없음). 버스 몸통과 같은 자리를 받는다. front = 앞이 향하는 쪽 */
function busTrim(x0, z0, x1, z1, front) {
  const alongX = x1 - x0 > z1 - z0, r = 0.48, t = 0.07;
  const out = [];
  if (alongX) {
    for (const x of [x0 + 2.2, x1 - 2.2]) out.push(pipe([x, r, z0], [x, r, z0 - t], r), pipe([x, r, z1], [x, r, z1 + t], r));
    const xf = front === '+x' ? x1 + 0.03 : x0 - 0.03, xb = front === '+x' ? x0 - 0.03 : x1 + 0.03;
    out.push(lamp(xf, 0.85, z0 + 0.45, '#fff1c9', 0.11), lamp(xf, 0.85, z1 - 0.45, '#fff1c9', 0.11), lamp(xb, 0.85, z0 + 0.45, RED, 0.09), lamp(xb, 0.85, z1 - 0.45, RED, 0.09));
  } else {
    for (const z of [z0 + 2.2, z1 - 2.2]) out.push(pipe([x0, r, z], [x0 - t, r, z], r), pipe([x1, r, z], [x1 + t, r, z], r));
    const zf = front === '+z' ? z1 + 0.03 : z0 - 0.03, zb = front === '+z' ? z0 - 0.03 : z1 + 0.03;
    out.push(lamp(x0 + 0.45, 0.85, zf, '#fff1c9', 0.11), lamp(x1 - 0.45, 0.85, zf, '#fff1c9', 0.11), lamp(x0 + 0.45, 0.85, zb, RED, 0.09), lamp(x1 - 0.45, 0.85, zb, RED, 0.09));
  }
  return out;
}

/* ---------------- 장식 ---------------- */

// 진짜 조명 넷(앞에 둔다): 대합실, 정비동, 승차장 가운데 가로등, 기사 휴게실
const realLights = [
  { type: 'light', x: -13.5, y: 4.6, z: -22.4, color: '#ffe9c9', intensity: 1.5, dist: 20 },
  { type: 'light', x: -9, y: 4.6, z: 13, color: '#e6f0ff', intensity: 1.4, dist: 18 },
  { type: 'light', x: 0, y: 6.3, z: 0, color: '#ffd9a0', intensity: 1.5, dist: 24 },
  { type: 'light', x: 34.6, y: 3.9, z: 0, color: '#fff0d8', intensity: 1.1, dist: 14 }
];

const siteSigns = [
  // A: 개찰구 로비 쪽 서문 위, 승차장 차양 위 간판, 순환 통로 쪽 동문 위
  letter('A', 3.95, 4.25, -17, '-x'),
  letter('A', 13.1, 4.75, -6.6, '+z', 1.3),
  letter('A', 18.05, 3.95, -17, '+x', 1),
  // B: 정비동 쪽 서문 위, 승차장 쪽 북문 위, 순환 통로 쪽 동문 위
  letter('B', 3.95, 4.25, 17, '-x'),
  letter('B', 13.1, 3.95, 8.95, '-z', 1),
  letter('B', 18.05, 3.95, 17, '+x', 1)
];

const wayfinding = [
  // 스폰 앞 가림벽: 왼쪽이 북쪽이다
  sign(-36.25, 2.3, -2.9, '-x', 2.7, 0.6, '← 대합실 · A 구역'),
  sign(-36.25, 2.3, 0, '-x', 2.7, 0.6, '승차장 · 가운데'),
  sign(-36.25, 2.3, 2.9, '-x', 2.7, 0.6, '정비동 · B 구역 →'),
  // 서쪽 광장: 상가동 벽
  signA(-32.95, 2.7, -16.6, '+x', 3.2, 0.62, '대합실 · A 구역 →'),
  signB(-32.95, 2.7, 16.6, '+x', 3.2, 0.62, '← 정비동 · B 구역'),
  // 길끼리 잇는 문 위
  sign(-8, 3.8, -9.45, '-z', 2.6, 0.55, '승차장 2번 홈'),
  sign(-8, 3.8, 9.45, '+z', 2.2, 0.55, '승차장'),
  // 출차 게이트와 순환 통로
  sign(17.55, 4.1, 0, '-x', 3.4, 0.6, '출차 게이트', '#ffd21f', '#111418'),
  signA(26.95, 3.2, -14, '-x', 2.4, 0.6, '← A 구역'),
  signB(26.95, 3.2, 14, '-x', 2.4, 0.6, 'B 구역 →'),
  // 기사 휴게실 칸막이
  signA(30.25, 2.3, -2.9, '+x', 2.4, 0.6, 'A 구역 →'),
  sign(30.25, 2.3, 0, '+x', 2.4, 0.6, '승차장'),
  signB(30.25, 2.3, 2.9, '+x', 2.4, 0.6, '← B 구역'),
  // 승차홈 번호(차양 끝에 건다)
  [[-9.6, '1 서울'], [-4.2, '2 대전'], [6, '3 부산'], [10.4, '4 강릉']].map(([x, text]) => sign(x, 3.62, -6.47, '+z', 1.7, 0.5, text, '#0d2a45', '#ffd166'))
];

const names = [
  lit(-26.05, 4.3, -23, '-x', 6.4, 1, '시외버스 터미널'),
  sign(-26.05, 3.85, -17, '-x', 2.6, 0.6, '대합실'),
  lit(-15, 2.7, -25.45, '+z', 3.6, 0.48, '매표소'),
  sign(-16.6, 2.2, -17.25, '-x', 2.2, 0.6, '매점', '#b3261e', '#ffffff'),
  signA(-3.2, 3.4, -17.5, '-x', 3.6, 0.7, '개찰구 · A 구역'),
  lit(11, 3.7, -27.55, '+z', 4.2, 0.7, '수하물 하역장'),
  lit(-13.05, 4.35, 17, '-x', 3.2, 0.8, '정비동'),
  sign(-25.65, 3.05, 10.7, '-x', 1.3, 2, '주유소\n경유 1,540', '#b3261e', '#ffffff'),
  lit(15.2, 2.6, 24.15, '-z', 3.2, 0.5, '배차 관제소'),
  sign(26.95, 3.95, -5.5, '-x', 2.6, 0.6, '기사 휴게실'),
  sign(20.55, 2.75, 0, '-x', 3, 0.6, '구내식당', '#7a2e12', '#ffe9c4'),
  sign(-32.95, 3.9, 0, '+x', 3, 0.7, '하차장')
];

const screens = [
  // 대합실 출발 안내 전광판(매표소 위 벽)
  sign(-15, 4.1, -27.55, '+z', 8, 1.5, '출발 안내\n19:40 서울 1번 홈 · 19:55 대전 2번 홈\n20:10 부산 3번 홈 · 20:30 강릉 4번 홈', '#06141c', '#ffd166'),
  // A: 수하물 전산 단말, 보관함
  screen(11.1, 1.6, -25.44, '+z', '수하물 전산 A\n보관 37 · 미수령 4', 1.7, 0.75),
  screen(11.4, 1.7, -16.55, '+z', '보관함 A-1', 1.5, 0.42),
  screen(13.75, 1.7, -22.4, '-x', '보관함 A-2 · 잠김', 1.6, 0.42, AMBER),
  // B: 배차 관제 탁자, 무전 중계함
  screen(14.8, 1.55, 23.34, '-z', '배차 관제 B\n막차 23:10', 1.7, 0.75, '#ff8fb8'),
  screen(11.4, 1.7, 16.55, '-z', '무전 중계 B-1', 1.5, 0.42, '#ff8fb8'),
  screen(7.9, 1.7, 24.55, '-z', '무전 중계 B-2 · 수신', 1.7, 0.42, '#ff8fb8'),
  // 기사 휴게실 현황판
  sign(41.55, 2.8, 0, '-x', 6, 1.9, '시외버스 터미널 운행 상황실\nA 수하물 하역장 · B 배차 관제소', '#06141c', '#9fe8ff')
];

const decorList = [
  realLights,
  siteSigns, wayfinding, names, screens,
  // 버스 바퀴와 등
  busTrim(-21.3, -5.5, -18.7, 5.5, '-z'),
  busTrim(-12.4, -6.8, -1.4, -4.2, '+x'), busTrim(4, -6.8, 15, -4.2, '+x'),
  busTrim(-12.4, 4.2, -1.4, 6.8, '+x'), busTrim(4, 4.2, 15, 6.8, '+x'),
  busTrim(-6.3, 12.4, -3.7, 23.4, '+z'),
  // 정비동 리프트 기둥 넷과 가로대
  [[-6.75, 14.4], [-3.25, 14.4], [-6.75, 21.4], [-3.25, 21.4]].map(([x, z]) => pipe([x, 0, z], [x, 2.7, z], 0.1, 'yellow')),
  // 승차장 가운데 가로등(화단 위)과 주행로 양 끝 가로등
  pipe([0, LOW, 0], [0, 6.6, 0], 0.09, 'steel'),
  pipe([-1.1, 6.6, 0], [1.1, 6.6, 0], 0.06, 'steel'),
  lamp(-1.1, 6.4, 0, '#ffe2b0', 0.2), lamp(1.1, 6.4, 0, '#ffe2b0', 0.2),
  streetLamp(17.3, 8.6, 5.6, -1), streetLamp(-23.9, 5.4, 5.6, 1),
  // 서쪽 광장 가로등과 택시 표시등
  streetLamp(-29.5, -20, 5.8), streetLamp(-29.5, 20, 5.8),
  lamp(-31.5, 1.62, -22.5, AMBER, 0.12),
  // 출차 게이트 차단봉(올라가 있다)과 신호등
  pipe([17.8, 1.05, -2.3], [17.8, 3.5, -1.2], 0.05, 'white'),
  pipe([17.8, 3.5, -1.2], [17.8, 4.3, -0.8], 0.05, 'container_red'),
  lamp(17.55, 3.3, 2.5, GREEN, 0.14), lamp(18.05, 3.3, -2.5, RED, 0.14),
  // 차양 받침대
  [-20, -14, -8, 2.6, 9, 15.6].map((x) => pipe([x, 3.2, -9], [x, 3.9, -6.8], 0.04, 'steel')),
  // 주유소: 캐노피 아래 등, 주유 호스, 유조차 바퀴와 사다리
  [14, 22].flatMap((z) => [lamp(-22.5, 4.2, z, COOL, 0.16), lamp(-18.5, 4.2, z, COOL, 0.16)]),
  [13.4, 15.2, 21.4, 23.2].map((z) => pipe([-20.5, 1.7, z], [-19.9, 0.9, z + 0.2], 0.03, 'metal_dark')),
  [-21.6, -16.2].map((x) => pipe([x, 0.45, 25.3], [x, 0.45, 25.23], 0.45)),
  pipe([-14.2, 0.9, 26.4], [-14.05, 2.9, 26.4], 0.03, 'steel'),
  // 대합실: 매표 창구 등, 매점 진열 등, 개찰구 표시등
  [-19, -15, -11].map((x) => lamp(x, 2.25, -25.9, WARM, 0.1)),
  lamp(-16.3, 2.6, -17.25, AMBER, 0.12),
  lamp(-3.2, 2.95, -22.5, GREEN, 0.12), lamp(-3.2, 2.95, -12.5, GREEN, 0.12),
  // 구역: 단말 화면 받침, 관제 부스 안테나와 경광등, 컨베이어 끝 등
  pipe([10.5, 1.05, -25.9], [10.5, 1.3, -25.9], 0.04), pipe([11.7, 1.05, -25.9], [11.7, 1.3, -25.9], 0.04),
  pipe([15.2, 3.1, 26], [15.2, 8.4, 26], 0.05, 'steel'),
  pipe([14.4, 7.2, 26], [16, 7.2, 26], 0.03, 'steel'),
  lamp(15.2, 8.6, 26, RED, 0.14),
  lamp(5.9, 1.15, -26.9, AMBER, 0.1),
  // 기사 휴게실 지붕 안테나와 시계
  pipe([38, WALL + 0.3, -6], [38, 9.4, -6], 0.05, 'steel'),
  lamp(38, 9.6, -6, RED, 0.14),
  // 건물 셔터와 환기구
  [-21, 21].map((z) => vent(-32.95, 2.2, z, '+x', 3.6, 3.2, 0.1)),
  [-18.5, 18.5].map((z) => vent(26.95, 2.3, z, '-x', 4.4, 3.6, 0.1)),
  vent(-21, 3.9, -9.45, '-z', 1.6, 0.9), vent(1, 4.2, -27.55, '+z', 1.6, 0.9),
  vent(-12.55, 4.3, 12, '+x', 1.4, 0.9), vent(-0.5, 2.3, 27.55, '-z', 3.4, 3),
  vent(41.55, 3.6, -7, '-x', 1.4, 0.8),
  vent(23.8, 1.9, -4.05, '-z', 2.4, 1.4), vent(23.8, 1.9, 4.05, '+z', 2.4, 1.4),
  // 광장 화단의 나무 둘
  { type: 'tree', x: -32.4, y: 0.5, z: 20.4, h: 4.6 }, { type: 'tree', x: -32.4, y: 0.5, z: 23.6, h: 5.2 },
  // 벽 등
  wallLamp(-33, 3.3, -8.2, '+x'), wallLamp(-33, 3.3, 8.2, '+x'),
  wallLamp(-26, 3.4, -13.6, '-x'), wallLamp(-26, 3.6, 24, '-x', COOL),
  wallLamp(4, 3.9, -24, '-x'),
  wallLamp(4.4, 3.9, -12.6, '+x', COOL), wallLamp(17.6, 3.9, -22, '-x', COOL),
  wallLamp(4.4, 3.9, 12.6, '+x', '#ffd6e4'), wallLamp(17.6, 3.9, 13.2, '-x', '#ffd6e4'),
  wallLamp(-12.6, 3.9, 25.6, '+x', COOL),
  wallLamp(-6.9, 3.6, 9, '-z'),
  wallLamp(18, 3.9, -24, '+x'), wallLamp(18, 3.9, 24, '+x'),
  // 화물 더미, 현수막
  { type: 'crateStack', x: -40.6, y: 0, z: 7.6, rotY: 0.2, size: 0.9, levels: 2 },
  { type: 'crateStack', x: 2.8, y: 0, z: -26.4, rotY: -0.15, size: 0.8, levels: 1 },
  { type: 'crateStack', x: 16.8, y: 0, z: -10.2, rotY: 0.1, size: 0.9, levels: 2 },
  { type: 'crateStack', x: 25.9, y: 0, z: -26.4, rotY: 0.25, size: 0.9, levels: 2 },
  { type: 'crateStack', x: -11.8, y: 0, z: 26.6, rotY: 0.1, size: 0.8, levels: 1 },
  { type: 'banner', x: -41.55, y: 3.1, z: -6.6, rotY: FACE['+x'], w: 1.3, h: 2.4, text: '도착', textEn: 'Arrivals', emblem: 'ring', bg: '#0d2a45', fg: '#e8f1f7' },
  { type: 'banner', x: -41.55, y: 3.1, z: 6.6, rotY: FACE['+x'], w: 1.3, h: 2.4, text: '도착', textEn: 'Arrivals', emblem: 'ring', bg: '#0d2a45', fg: '#e8f1f7' },
  { type: 'banner', x: 41.55, y: 3.2, z: -7.4, rotY: FACE['-x'], w: 1.2, h: 2.4, text: '안전 운행', textEn: 'Drive Safe', emblem: 'diamond', bg: '#1b4332', fg: '#e8f1f7' },
  { type: 'banner', x: -25.55, y: 3.6, z: -11.6, rotY: FACE['+x'], w: 1.2, h: 2.6, text: '여행', textEn: 'Travel', emblem: 'circle', bg: '#7a2e12', fg: '#ffe9c4' }
];

/* ---------------- 스폰 ---------------- */

/** 카메라가 (x,z)에서 (tx,tz)를 보는 rotY */
const look = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
const spot = (x, z, tx, tz) => ({ x, z, rotY: look(x, z, tx, tz) });

// 공수가 바뀌므로 진영 기준으로 둔다. 팀전은 공격 = 선주, 수비 = 용선자 자리를 그대로 쓴다
const attack = [
  spot(-38.6, -6, -33.2, -5.5),
  spot(-38.6, -3, -33.2, -5.5),
  spot(-38.6, 0, -33.2, -5.5),
  spot(-38.6, 3, -33.2, 5.5),
  spot(-38.6, 6, -33.2, 5.5)
];
const defense = [
  spot(38.2, -6, 27.2, -5.5),
  spot(38.2, -3, 27.2, -5.5),
  spot(38.2, 0, 27.2, -5.5),
  spot(38.2, 3, 27.2, 5.5),
  spot(38.2, 6, 27.2, 5.5)
];
const ffa = [
  spot(-29.6, -24.5, -29.6, -10),
  spot(-29.6, 24.5, -29.6, 10),
  spot(-23, -24.6, -10, -22),
  spot(-23.6, 18, -13, 17),
  spot(0.6, -24.6, 0.6, -12),
  spot(-9.5, 25.4, -9.5, 12),
  spot(22.5, -24.5, 22.5, -10),
  spot(22.5, 25, 22.5, 10)
];

export default {
  id: 'terminal',
  name: '시외버스 터미널',
  nameEn: 'Bus Terminal',
  desc: '해 질 녘 시외버스 터미널에서 대합실·승차장·정비동 세 갈래 길로 수하물 하역장(A)과 배차 관제소(B)를 놓고 싸우는 폭파 미션 맵.', descEn: 'Bomb defusal at dusk in an intercity bus terminal — three lanes through the waiting hall, the bus apron and the maintenance bay, fighting over the baggage dock (A) and the dispatch yard (B).',
  tag: '폭파 미션', tagEn: 'Bomb Defusal',
  size: { x: 84, z: 56 },
  rulesets: ['classic'],
  // 해가 서쪽에서 낮게 져서 버스 그림자가 수비 진영 쪽으로 길게 눕는다
  theme: {
    sky: '#f2b184', skyTop: '#34467c', fog: [45, 190], sunDir: [-0.7, 0.44, 0.3],
    sunColor: '#ffcfa0', sunIntensity: 1.05, ambient: 0.95, ground: 'concrete'
  },
  mission: {
    sites: [SITE_A, SITE_B],
    attack,
    defense
  },
  // 세 갈래 길의 길목(양 진영이 처음 마주치는 자리). 엔진은 읽지 않고 tools/lane-timing.mjs와 시험이 도착 시간을 잴 때 쓴다
  lanes: [
    { id: 'a', name: 'A 길 · 개찰구 로비', nameEn: 'A Lane · Gate Lobby', choke: { x: 0, z: -14.4 } },
    { id: 'mid', name: '가운데 · 승차장 주행로', nameEn: 'Mid · Bus Apron', choke: { x: 0, z: 1.8 } },
    { id: 'b', name: 'B 길 · 정비동 버스 동쪽', nameEn: 'B Lane · Past the Lifted Bus', choke: { x: -0.6, z: 15.2 } }
  ],
  spawns: {
    owner: attack.map((p) => ({ ...p })),
    charterer: defense.map((p) => ({ ...p })),
    ffa
  },
  solids,
  decor: decorList.flat(Infinity),
  pads: [],
  portals: [],
  secrets: [],
  props: [
    { type: 'barrel', x: -31.8, y: 0, z: -26.4 },
    { type: 'crate', x: -24.6, y: PAVE, z: -26.6, size: 0.9 },
    { type: 'barrel', x: -14.2, y: 0, z: 10.6 },
    { type: 'barrel', x: 2.8, y: PAVE, z: 25.4 },
    { type: 'crate', x: 16.6, y: 0, z: 7.8, size: 0.9 },
    { type: 'barrel', x: 16.6, y: PAVE, z: -11.2 },
    { type: 'barrel', x: 5.4, y: PAVE, z: 26.6 },
    { type: 'barrel', x: 25.8, y: 0, z: 26.2 }
  ],
  movers: []
};
