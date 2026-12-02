/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 새벽 수산시장(Dawn Fish Market). 얼음 부두 · 경매 통로 · 수조 골목 세 갈래 길이 나란히 달리는 폭파 미션·팀전 맵으로, 구역마다 문 셋(정문 · 쪽문 · 뒷문)으로만 들어가 냉동 하역장(A)과 활어 수조동(B)을 노린다.
 */
import { box, cyl, doorwayWall, clipAbove } from './kit.js';

// 방위: 북 = -z(바다), 남 = +z(시내). 공격 진영 = 서쪽(-x) 활어차 주차장, 수비 진영 = 동쪽(+x) 경매 사무실. 크기 84 × 56 m.
//
//        x -42      -32   -24      -14 -10  -6 -2   0        8       15      22      30        42
//  z -28 ┌──────────┬─────┬─ 부두 난간(바다) ────────┬────────┬───────────────┬───────┬─────────┐
//        │          │     │ 얼음 부두 ┌컨테┐         ▓ 하역장 │  ┌제어반┐     │ 수협  │         │
//  z -23 │ 제빙     │ 서  │ [A 길]    │이너│  ┌컨테┐ 문 ◀A 길목 탑차 [A 구역]│ 창고  │ 수협    │
//        │ 공장     │ 쪽  │           └────┘  │이너│ ▓        문 A 정문      ├───────┤ 공판장  │
//  z -17 │          │ 마  ├───────────┬───┬───┴────┴─┴────────┤ 컨테이너     뒷문 문  ┌─┤         │
//        │          │ 당  │ 건어물    │샛 │  저빙고           ├─ 쪽문 문 ─┬───┤ 뒷  가림벽         │
//  z -9  ├──────────┤     │ 상가      │길 │ (얼음 창고)       │ 쪽문 통로 │초소│ 길    ├─────────┤
//  z -5  │ 활어차   문    ├───────────┴───┴───────────────────┴───────────┴───┘ ▓     문 경매     │
//        │ 주차장   ▓  ▒  ▒상자 탑▒       경매 통로 [가운데 길] ◀ 길목 ▶  ▒전광판▒ ▓막    │ 사무실  │
//  z 0   │ 공격     ▓막상자 · 가운데 긴 시야선(양 끝 상자 탑·막이벽 사이 약 40 m) ·····   ▓이    │ 수비    │
//        │ 스폰     ▓이 탑 ▒상자 탑▒                                                  ▓벽    │ 스폰    │
//  z 5   │          문    ├────────────────────┬───┬──────────┬───┬──────────┬───┐ ▓     문          │
//  z 9   ├──────────┤     │ 활어 상가          │샛 │ 수조     │   │쪽문 통로 │   │ 뒷    ├─────────┤
//        │          │     │                    │길 │ 기계실   ├───┴ 쪽문 문 ─┴───┤ 길  가림벽         │
//  z 17  │ 어구     │     ├────────────────────┴───┴──────────┤ ─ 수조 가림벽 ── 뒷문 문  └─┤ 냉동    │
//        │ 창고     │     │ 수조 골목 ┌활어┐ ┌수조┐ ▓         문 B 정문  큰 수조  ├───────┤ 차고    │
//  z 23  │          │     │ [B 길]    │ 차 │ │더미│ 문 ◀B 길목 수조 더미 [B 구역]│ 냉동  │         │
//  z 28  └──────────┴─────┴───────────┴────┴─┴────┴─┴─────────┴──────────────────┴ 차고 ─┴─────────┘
//
//  세 갈래 길: 서쪽 마당에서 갈라져 x = 0 근처의 길목(양 진영이 거의 같은 때에 닿는 곳)에서 처음 부딪친다.
//    A 길(얼음 부두): 난간 너머로 바다가 보이는 부두. 어긋나게 놓인 컨테이너 둘을 돌아 하역장 정문(벽에 뚫린 4 m 문)을 지나면 앞마당이고, 탑차 뒤에 A 정문이 있다.
//    가운데 길(경매 통로): 양 끝의 상자 탑과 막이벽 사이로 약 40 m가 곧게 보이는 긴 시야선. 동쪽 끝에서 A·B 쪽문 통로로 갈린다.
//    B 길(수조 골목): 남쪽 담을 낀 골목. 활어차와 수조 더미를 돌아 수조동 정문을 지나면 앞마당이고, 운반 수조 더미 뒤에 B 정문이 있다.
//  구역으로 들어가는 문은 구역마다 셋뿐이다(공격 쪽 둘, 수비 쪽 하나).
//    A: 정문(서쪽 담, 앞마당에서) · 쪽문(남쪽 담, 경매 통로에서) · 뒷문(동쪽 담, 수비 뒷길에서)
//    B: 정문(서쪽 담, 앞마당에서) · 쪽문(북쪽 담, 경매 통로에서) · 뒷문(동쪽 담, 수비 뒷길에서)
//  쪽문 바로 안에는 가림막(A는 냉동 컨테이너, B는 수조 가림벽)이 있어 경매 통로에서 구역 안이 들여다보이지 않는다.
//  샛길 둘(건어물 상가 옆, 수조 기계실 옆)이 공격 쪽에서 길을 바꾸게 해 준다. 서로 어긋나 있어 한 줄로 보이지 않는다.
//  A 쪽문과 B 쪽문도 어긋나 있고 그 사이에 경매 전광판 받침이 서 있어 두 구역은 서로 보이지 않는다.
//  수비 뒷길은 두 뒷문 사이 35 m다. 사무실 문 앞 막이벽과 가림벽 둘이 사무실 안·뒷문·경매 통로 사이 시야를 끊는다.
//  키 큰 엄폐물(상자 탑·컨테이너·탑차·큰 수조) 위는 clip으로 덮어 올라서지 못한다(수류탄은 넘어간다). 맵 밖은 바다다.

/* ---------------- 치수 ---------------- */

const WALL = 4.5;        // 구역 담·하역장 정문 벽 높이. 상자 위에서 뛰어도 넘겨다보지 못한다
const GATE_TOP = 3.4;    // 문 윗변. 뛰어도 머리가 닿지 않는다
const LOW = 0.9;         // 앉아서 숨는 낮은 엄폐물
const CRATE = 1.3;       // 앉으면 다 가리고 서면 머리가 나오는 상자
const STACK = 2.1;       // 서서 숨는 상자 더미. 위는 막이로 덮는다
const TALL = 2.6;        // 상자 탑·컨테이너
const RACK = 2.9;        // 제어반 함 높이
const LID_TOP = 12;      // 막이 윗면
const MARK = 0.012;      // 바닥 선 두께

const FACE = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };

/* ---------------- 폭파 구역 ---------------- */

const SITE_A = { id: 'A', name: 'A 구역 · 냉동 하역장', nameEn: 'Site A · Cold Dock', x: 15.5, y: 0, z: -19.5, w: 9, h: 3, d: 9 };
const SITE_B = { id: 'B', name: 'B 구역 · 활어 수조동', nameEn: 'Site B · Live Tank Yard', x: 15.5, y: 0, z: 19.5, w: 9, h: 3, d: 9 };

/* ---------------- 도형 도우미 ---------------- */

const rect = (x0, z0, x1, z1, y0, y1, mat) => box((x0 + x1) / 2, y0, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat);
const lid = (x0, z0, x1, z1, y0) => rect(x0, z0, x1, z1, y0, LID_TOP, 'clip');
const mark = (x0, z0, x1, z1, mat = 'yellow') => rect(x0, z0, x1, z1, 0, MARK, mat);
const lowBox = (x0, z0, x1, z1, mat = 'white', top = LOW) => rect(x0, z0, x1, z1, 0, top, mat);

/** 건물 한 채: 콘크리트 밑단, 몸통, 조금 내민 지붕 테. 들어갈 수 없다 */
function building(x0, z0, x1, z1, h, mat, trim = 'metal_dark') {
  return [
    rect(x0, z0, x1, z1, 0, 0.8, 'concrete'),
    rect(x0, z0, x1, z1, 0.8, h, mat),
    rect(x0 - 0.15, z0 - 0.15, x1 + 0.15, z1 + 0.15, h, h + 0.25, trim)
  ];
}

/** 팔레트 위에 쌓은 생선 상자 더미: 아래·위 두 색. 사람 키를 넘으면 위를 막이로 덮는다 */
function crates(x0, z0, x1, z1, top, lower = 'yellow', upper = 'deck') {
  const mid = 0.14 + (top - 0.14) * 0.5;
  const out = [
    rect(x0, z0, x1, z1, 0, 0.14, 'wood'),
    rect(x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04, 0.14, mid, lower),
    rect(x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04, mid, top, upper)
  ];
  if (top > 1.5) out.push(lid(x0, z0, x1, z1, top));
  return out;
}

/**
 * 냉동 컨테이너(충돌 있음): 몸통, 네 귀 기둥, 허리 띠, 한쪽 끝의 문짝. 위는 막이로 덮는다.
 * 긴 쪽이 x면 문짝은 door(+1 = 큰 x 쪽, -1 = 작은 x 쪽) 끝에, z면 큰·작은 z 쪽 끝에 단다
 */
function reefer(x0, z0, x1, z1, mat, door = 1, band = 'tile') {
  const alongX = x1 - x0 > z1 - z0, e = 0.05;
  const posts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => rect(x - e, z - e, x + e, z + e, 0, TALL + 0.02, 'steel'));
  const end = alongX
    ? rect(door > 0 ? x1 : x0 - e, z0 + 0.1, door > 0 ? x1 + e : x0, z1 - 0.1, 0.15, TALL - 0.1, 'steel')
    : rect(x0 + 0.1, door > 0 ? z1 : z0 - e, x1 - 0.1, door > 0 ? z1 + e : z0, 0.15, TALL - 0.1, 'steel');
  return [
    rect(x0, z0, x1, z1, 0, TALL, mat),
    rect(x0 - 0.02, z0 - 0.02, x1 + 0.02, z1 + 0.02, 1.25, 1.55, band),
    posts, end,
    lid(x0 - e, z0 - e, x1 + e, z1 + e, TALL)
  ];
}

/** 지게차(충돌 있음): 몸통, 운전석 지붕, 마스트. 위는 막이로 덮는다 */
function forklift(x0, z0, x1, z1, mastAt) {
  const alongX = x1 - x0 > z1 - z0;
  const m = alongX
    ? rect(mastAt > 0 ? x1 - 0.2 : x0, z0 + 0.15, mastAt > 0 ? x1 : x0 + 0.2, z1 - 0.15, 0, 2.3, 'metal_dark')
    : rect(x0 + 0.15, mastAt > 0 ? z1 - 0.2 : z0, x1 - 0.15, mastAt > 0 ? z1 : z0 + 0.2, 0, 2.3, 'metal_dark');
  return [
    rect(x0, z0, x1, z1, 0, 1.1, 'yellow'),
    rect(x0 + 0.1, z0 + 0.1, x1 - 0.1, z1 - 0.1, 1.85, 1.95, 'metal_dark'),
    m,
    lid(x0, z0, x1, z1, 1.1)
  ];
}

/** 구역 둘레에 바닥 빛 띠. 설치할 수 있는 범위를 바닥에서 바로 읽게 한다 */
function outline(s, mat, t = 0.12) {
  const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2, z0 = s.z - s.d / 2, z1 = s.z + s.d / 2, y1 = 0.02;
  return [
    rect(x0, z0, x1, z0 + t, 0, y1, mat), rect(x0, z1 - t, x1, z1, 0, y1, mat),
    rect(x0, z0 + t, x0 + t, z1 - t, 0, y1, mat), rect(x1 - t, z0 + t, x1, z1 - t, 0, y1, mat)
  ];
}

/** 제어반 함 한 줄(동서로 긴 것)과 양쪽 긴 면의 빛 띠. 빛 띠 턱이나 윗면에 서지 못하게 막이로 덮는다 */
function rackRow(x0, z0, x1, z1, neon) {
  const y0 = RACK - 0.4, y1 = RACK - 0.32;
  return [
    rect(x0, z0, x1, z1, 0, RACK, 'metal_dark'),
    rect(x0, z1, x1, z1 + 0.04, y0, y1, neon),
    rect(x0, z0 - 0.04, x1, z0, y0, y1, neon),
    lid(x0, z0 - 0.06, x1, z1 + 0.06, y0)
  ];
}

/** 단말 탁자(남북으로 긴 것)와 동쪽 면의 빛 띠 */
function consoleDesk(x0, z0, x1, z1, neon) {
  return [rect(x0, z0, x1, z1, 0, 1, 'metal_dark'), rect(x1, z0, x1 + 0.04, z1, 0.82, 0.9, neon)];
}

/** 둥근 수조: 몸통과 물. 낮은 것은 올라설 수 있고, 높은 것은 위를 막는다 */
function tank(x, z, r, h, lidded = false) {
  const body = cyl(x, 0, z, r, h, 'tile');
  const out = [body, cyl(x, h, z, r - 0.14, 0.02, 'water')];
  if (lidded) out.push(clipAbove(body, LID_TOP - h));
  return out;
}

/* ---------------- 외곽 ---------------- */

const PARAPET = rect(-41.6, -28, 41.6, -27.6, 0, 1.1, 'concrete');

const edges = [
  // 서쪽·동쪽 건물 뒷벽과 남쪽 시내 담. 북쪽은 바다가 보이는 낮은 부두 난간이고 넘지 못하게 막이를 올린다
  rect(-42, -28, -41.6, 28, 0, 5.2, 'brick'),
  rect(41.6, -28, 42, 28, 0, 5.2, 'brick'),
  rect(-41.6, 27.6, 41.6, 28, 0, WALL, 'brick'),
  rect(-41.8, 27.5, 41.8, 28.1, WALL, WALL + 0.15, 'metal_dark'),
  PARAPET, clipAbove(PARAPET, LID_TOP - 1.1),
  // 부두 끝 노란 선
  mark(-24, -27.1, 22, -26.95)
];

/* ---------------- 네 귀퉁이 건물 (들어갈 수 없다) ---------------- */

const corners = [
  // 북서: 제빙 공장과 얼음 저장탑
  building(-41.6, -27.6, -32, -9, 7, 'white', 'steel'),
  cyl(-37, 7.25, -18.5, 2.3, 5.5, 'tank'),
  cyl(-37, 12.75, -18.5, 2.5, 0.3, 'metal_dark'),
  // 남서: 어구 창고
  building(-41.6, 9, -32, 27.6, 6, 'wood_dark', 'rust'),
  // 북동: 수협 공판장
  building(30, -27.6, 41.6, -8.4, 6.4, 'plaster', 'deck'),
  // 남동: 냉동 차고
  building(30, 8.4, 41.6, 27.6, 5.6, 'steel')
];

/* ---------------- 활어차 주차장 (공격 진영) ---------------- */

const lot = [
  // 스폰 앞 막이벽: 마당과 경매 통로에서 스폰이 보이지 않는다. 양 끝 4 m 틈으로 나간다
  rect(-32.4, -5, -32, 5, 0, 3.4, 'concrete'),
  rect(-32.5, -5.1, -31.9, 5.1, 3.4, 3.55, 'metal_dark'),
  // 대기 의자, 주차 칸 선과 바퀴 멈춤턱
  rect(-41.6, -3.2, -40.9, 3.2, 0, 0.5, 'wood_dark'),
  [-6, 6].map((z) => rect(-40.8, z - 1, -40.5, z + 1, 0, 0.15, 'yellow')),
  [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map((z) => mark(-40.4, z - 0.06, -34.6, z + 0.06, 'white'))
];

/* ---------------- 서쪽 마당 (세 길이 갈라지는 곳) ---------------- */

const yard = [
  // 북쪽 활어차(동서로 섰다): 마당을 남북으로 길게 보는 시야를 끊는다. 동쪽 3 m 틈으로 얼음 부두에 간다
  rect(-32, -14.2, -27, -11.8, 0, 0.9, 'metal_dark'),
  rect(-32, -14.1, -30.4, -11.9, 0.9, 2.4, 'white'),
  rect(-30.4, -14.2, -27, -11.8, 0.9, 2.3, 'tile'),
  lid(-32, -14.2, -27, -11.8, 2.3),
  // 남쪽 활어차: 서쪽 3 m 틈으로 수조 골목에 간다
  rect(-29, 11.8, -24, 14.2, 0, 0.9, 'metal_dark'),
  rect(-25.6, 11.9, -24, 14.1, 0.9, 2.4, 'white'),
  rect(-29, 11.8, -25.6, 14.2, 0.9, 2.3, 'tile'),
  lid(-29, 11.8, -24, 14.2, 2.3),
  // 경매 통로 어귀의 상자 탑: 두 활어차 옆 틈을 잇는 대각선 시야를 끊고, 마당에서 통로 어귀가 바로 보이지 않게 한다. 양옆 2.5 m로 지나간다
  crates(-29.5, -1.1, -26.5, 1.1, TALL, 'container_red', 'yellow'),
  // 제빙 공장 벽 앞 지게차, 마당 구석의 얼음 통, 어망 더미
  forklift(-31.7, -22.6, -30.4, -20.6, -1),
  cyl(-30.6, 0, -25.4, 0.9, 1.2, 'tile'),
  cyl(-26, 0, 25.6, 1.1, 0.6, 'moss'),
  crates(-31.8, 20, -30.6, 21.2, CRATE, 'container_red', 'yellow')
];

/* ---------------- 길 사이 건물 (세 길을 가른다) ---------------- */

const blocks = [
  // A 길과 가운데 길 사이: 건어물 상가, 샛길(x -14 ~ -10), 저빙고
  building(-24, -17, -14, -5, 5, 'plaster', 'rust'),
  building(-10, -17, 8, -5, 6.5, 'white', 'steel'),
  // B 길과 가운데 길 사이: 활어 상가, 샛길(x -6 ~ -2), 수조 기계실. 북쪽 샛길과 어긋나 있어 두 샛길을 한 줄로 꿰어 보지 못한다
  building(-24, 5, -6, 17, 5, 'brick', 'deck'),
  building(-2, 5, 8, 17, 6, 'plaster', 'steel'),
  // 쪽문 통로 옆 건물: A는 초소, B는 펌프실과 얼음 자판기동
  rect(15, -10, 22, -5, 0, WALL, 'plaster'),
  rect(14.85, -10, 22.15, -4.85, WALL, WALL + 0.2, 'metal_dark'),
  rect(8, 5, 12, 10, 0, WALL, 'plaster'),
  rect(7.85, 4.85, 12.15, 10, WALL, WALL + 0.2, 'metal_dark'),
  rect(19, 5, 22, 10, 0, WALL, 'steel'),
  rect(18.85, 4.85, 22.15, 10, WALL, WALL + 0.2, 'metal_dark'),
  // 가게 차양(머리 위 2.7 m). 경매 통로와 두 길 쪽으로 내민다
  rect(-23.6, -5, -18, -3.9, 2.7, 2.82, 'container_red'),
  rect(-23.6, -18.1, -15, -17, 2.7, 2.82, 'deck'),
  rect(-23.6, 3.9, -17, 5, 2.7, 2.82, 'deck'),
  rect(-15.6, 3.9, -8.6, 5, 2.7, 2.82, 'yellow'),
  rect(-23.6, 17, -11, 18.1, 2.7, 2.82, 'container_red'),
  rect(-1.6, 3.9, 6.4, 5, 3, 3.12, 'steel'),
  // 샛길의 상자
  lowBox(-13.8, -12, -12.6, -10.8),
  crates(-3.4, 9, -2.2, 10.2, CRATE, 'deck', 'yellow')
];

/* ---------------- A 길: 얼음 부두 ---------------- */

const laneA = [
  // 냉동 컨테이너(남북으로 놓였다): 부두 쪽을 막아 길을 남쪽 4 m로 좁히고 긴 시야를 끊는다
  reefer(-15.4, -27.15, -13, -21.2, 'white', 1),
  // 둘째 컨테이너(저빙고 벽 쪽): 길을 부두 쪽 4 m로 다시 꺾어 마당에서 정문 너머가 보이지 않게 한다. 서서 숨는 엄폐물이기도 하다
  reefer(-8, -23, -5.6, -17.05, 'plaster', -1, 'container_red'),
  // 길목 앞 낮은 얼음 상자
  lowBox(-3.6, -21.8, -2.4, -20.6),
  crates(-20.6, -20.4, -19.4, -19.2, CRATE),
  // 하역장 정문: 벽에 뚫린 4 m 문(부두 쪽). 여기가 A 길목이다
  doorwayWall(0.2, -27.6, 0.2, -17, WALL, 0.4, 'brick', { at: -24.8, w: 4, top: GATE_TOP }),
  rect(0, -27.7, 0.4, -16.9, WALL, WALL + 0.15, 'metal_dark'),
  // 앞마당: 가운데 선 탑차가 정문과 A 정문 사이 시야를 모두 끊는다. 양옆 2.6 m로 돌아간다
  rect(3, -24.4, 5.4, -19.8, 0, 0.45, 'metal_dark'),
  rect(3, -24.4, 5.4, -21.2, 0.45, 2.8, 'white'),
  rect(3.1, -21.1, 5.3, -19.8, 0.45, 2.2, 'tile'),
  lid(3, -24.4, 5.4, -19.8, 2.2),
  lowBox(6.6, -27.1, 7.8, -25.9)
];

/* ---------------- B 길: 수조 골목 ---------------- */

const laneB = [
  // 활어차(남북으로 섰다): 담 쪽을 막아 길을 북쪽 4 m로 좁힌다
  rect(-15.4, 21.2, -13, 27.2, 0, 0.9, 'metal_dark'),
  rect(-15.3, 21.2, -13.1, 22.8, 0.9, 2.4, 'white'),
  rect(-15.4, 22.8, -13, 27.2, 0.9, 2.3, 'tile'),
  lid(-15.4, 21.2, -13, 27.2, 2.3),
  // 운반 수조 더미(상가 벽 쪽): 길을 담 쪽 4 m로 다시 꺾는다. 서서 숨는 엄폐물이기도 하다
  rect(-10.4, 17, -8, 23, 0, 1.2, 'tile'),
  rect(-10.3, 17, -8.1, 22.9, 1.2, 1.3, 'metal_dark'),
  rect(-10.4, 17, -8, 23, 1.3, TALL, 'tile'),
  lid(-10.4, 17, -8, 23, TALL),
  // 길목 앞 엄폐물: 기계실 벽 앞 상자 더미, 낮은 수조
  crates(-1.9, 17, -0.1, 18.8, STACK, 'deck', 'container_red'),
  tank(-3.2, 21.4, 0.7, LOW),
  crates(-20.6, 19.2, -19.4, 20.4, CRATE, 'container_red', 'deck'),
  // 수조동 정문: 벽에 뚫린 4 m 문(담 쪽). 여기가 B 길목이다
  doorwayWall(0.2, 17, 0.2, 27.6, WALL, 0.4, 'brick', { at: 24.8, w: 4, top: GATE_TOP }),
  rect(0, 16.9, 0.4, 27.7, WALL, WALL + 0.15, 'metal_dark'),
  // 앞마당: 가운데 쌓은 운반 수조 더미가 정문과 B 정문 사이 시야를 끊는다
  rect(3, 19.8, 5.4, 24.4, 0, 1.1, 'tile'),
  rect(3.1, 19.9, 5.3, 24.3, 1.1, 1.2, 'metal_dark'),
  rect(3, 19.8, 5.4, 24.4, 1.2, 2.3, 'tile'),
  lid(3, 19.8, 5.4, 24.4, 2.3),
  tank(7.1, 26.3, 0.7, LOW)
];

/* ---------------- 가운데 길: 경매 통로 ---------------- */

const BOARD = rect(12.4, -1, 15.8, 1, 0, TALL, 'metal_dark');

const mid = [
  // 공격 쪽 끝의 상자 탑 둘(어긋나게): 마당에서 통로를 곧게 보지 못한다. 그 사이 4.4 m로 돌아 들어간다
  crates(-22, -0.6, -19.6, 5, TALL, 'yellow', 'deck'),
  crates(-17, -5, -14.6, 0.6, TALL, 'deck', 'container_red'),
  // 공격 쪽 엄폐물: 상자(앉아 숨는다)와 낮은 얼음 상자
  crates(-12, 2.8, -10.8, 4.6, CRATE),
  lowBox(-9.6, -4.6, -8.4, -3.4),
  // 한가운데 길목 양옆의 경매 상자 줄
  crates(-1.6, -4.6, -0.4, -2.4, CRATE, 'deck', 'yellow'),
  crates(0.4, 2.4, 1.6, 4.6, CRATE, 'container_red', 'yellow'),
  lowBox(5.2, -1.3, 6.4, -0.1, 'white', 0.7),
  // 수비 쪽 끝: 경매 전광판 받침(서서 숨는다). A 쪽문과 B 쪽문 사이 시야를 끊는다
  BOARD, clipAbove(BOARD, LID_TOP - TALL),
  rect(12.3, -0.2, 15.9, 0.2, TALL, 4.4, 'metal_dark'),
  crates(17, -5, 18.4, -3.2, STACK, 'white', 'white'),
  lowBox(19.6, 3.4, 20.8, 4.6),
  // 통로 양옆 노란 선, 가운데 배수로 덮개
  mark(-14, -4.25, 8, -4.1), mark(-14, 4.1, 12, 4.25),
  mark(-13, -0.12, 11.5, 0.12, 'metal_dark')
];

/* ---------------- A 구역: 냉동 하역장 ---------------- */

const siteA = [
  // 담: 서쪽 정문(앞마당), 남쪽 쪽문(경매 통로), 동쪽 뒷문(수비 뒷길). 북쪽은 부두 난간이다
  doorwayWall(8.2, -27.6, 8.2, -10, WALL, 0.4, 'concrete', { at: -19.4, w: 4, top: GATE_TOP }),
  doorwayWall(8.4, -10.2, 22, -10.2, WALL, 0.4, 'concrete', { at: 11.7, w: 3, top: GATE_TOP }),
  doorwayWall(21.8, -27.6, 21.8, -10.4, WALL, 0.4, 'concrete', { at: -14.5, w: 3, top: GATE_TOP }),
  // 구역 안: 냉동 제어반(수비 팀 컴퓨터)과 단말 탁자, 얼음 상자
  rackRow(16.4, -24, 20, -23, 'neon_cyan'),
  consoleDesk(11.4, -23.6, 12.2, -21.4, 'neon_cyan'),
  lowBox(18.4, -20.4, 19.6, -19.2),
  outline(SITE_A, 'neon_cyan'),
  // 냉동 컨테이너(서쪽 담에 붙여 동서로 놓였다): 쪽문 바로 앞을 막아 경매 통로에서 구역 안이 보이지 않고, 정문과 쪽문 사이 시야도 끊는다. 동쪽 끝으로 돌아 들어간다
  reefer(8.45, -15.4, 14.4, -13, 'white', 1),
  // 구역 가운데 얼음 상자 더미: 정문과 뒷문 사이 시야를 끊는다
  crates(15, -19, 16.8, -17.2, STACK, 'white', 'white'),
  // 구역 밖: 정문 안쪽 상자, 뒷문 안쪽 상자 더미
  crates(9, -26.8, 10.2, -25.6, CRATE),
  crates(19.6, -12.6, 21.4, -10.6, STACK, 'white', 'white'),
  // 쪽문 통로의 상자
  lowBox(13.6, -9.8, 14.8, -8.6)
];

/* ---------------- B 구역: 활어 수조동 ---------------- */

const siteB = [
  // 담: 서쪽 정문(앞마당), 북쪽 쪽문(경매 통로), 동쪽 뒷문(수비 뒷길). 남쪽은 시내 담이다
  doorwayWall(8.2, 10, 8.2, 27.6, WALL, 0.4, 'concrete', { at: 19.4, w: 4, top: GATE_TOP }),
  doorwayWall(8.4, 10.2, 22, 10.2, WALL, 0.4, 'concrete', { at: 16.5, w: 3, top: GATE_TOP }),
  doorwayWall(21.8, 10.4, 21.8, 27.6, WALL, 0.4, 'concrete', { at: 15.2, w: 3, top: GATE_TOP }),
  // 구역 안: 수조 제어반(수비 팀 컴퓨터)과 단말 탁자, 낮은 수조
  rackRow(16.4, 23, 20, 24, 'neon_pink'),
  consoleDesk(11.4, 21.4, 12.2, 23.6, 'neon_pink'),
  tank(18, 18, 0.9, LOW),
  outline(SITE_B, 'neon_pink'),
  // 쪽문 안 수조 가림벽(동쪽 담에 붙었다): 경매 통로와 뒷길에서 쪽문 너머 구역 안이 보이지 않는다. 서쪽 끝으로 돌아 들어간다
  rect(13.4, 12.9, 21.6, 13.3, 0, TALL, 'tile'),
  rect(13.3, 12.8, 21.6, 13.4, TALL, TALL + 0.12, 'metal_dark'),
  lid(13.3, 12.8, 21.6, 13.4, TALL + 0.12),
  // 큰 수조: 정문과 뒷문 사이 시야를 끊는다. 서쪽 담 앞에 중간 수조
  tank(14, 17.2, 1.5, 2.4, true),
  tank(9.6, 14.6, 1, CRATE),
  // 구역 밖: 정문 안쪽 상자, 뒷문 안쪽 펌프함
  crates(9, 25.6, 10.2, 26.8, CRATE, 'container_red', 'yellow'),
  rect(19.8, 10.6, 21.4, 12.2, 0, 1.9, 'metal_dark'), lid(19.8, 10.6, 21.4, 12.2, 1.9),
  // 쪽문 통로의 낮은 수조
  tank(13.1, 8.8, 0.7, LOW)
];

/* ---------------- 수비 뒷길 ---------------- */

const backRoad = [
  // 경매 통로 동쪽 끝 맞은편 막이벽: 긴 시야선이 여기서 끝나고 사무실 문이 보이지 않는다. 양옆 3 m로 통로에 들어선다
  rect(25, -6.5, 25.4, 6.5, 0, 3.4, 'concrete'),
  rect(24.9, -6.6, 25.5, 6.6, 3.4, 3.55, 'metal_dark'),
  // 가림벽 둘(사무실 쪽 벽에서 뻗는다): 사무실 문에서 뒷문이, 뒷문에서 사무실 안이 보이지 않는다. 서쪽 3.4 m 틈으로 지나간다
  rect(25.4, -10.4, 30, -10, 0, 3.4, 'concrete'),
  rect(25.4, 10, 30, 10.4, 0, 3.4, 'concrete'),
  // 뒷길 양 끝을 막는 창고 둘: 뒷길은 두 뒷문 사이 35 m뿐이다
  building(22, -27.6, 30, -17.5, 5, 'plaster', 'deck'),
  building(22, 17.5, 30, 27.6, 5, 'steel'),
  // 가림벽 뒤 구석의 엄폐물
  crates(28.6, -17.3, 29.8, -16.1, CRATE),
  tank(28.9, 16.5, 0.8, LOW)
];

/* ---------------- 경매 사무실 (수비 진영) ---------------- */

const office = [
  // 서쪽 문 둘. 안쪽 칸막이가 문에서 스폰을 가린다
  doorwayWall(30.2, -8.4, 30.2, 8.4, WALL, 0.4, 'plaster', { at: [-6.5, 6.5], w: 2.8, top: GATE_TOP }),
  rect(30, -8.5, 30.4, 8.5, WALL, WALL + 0.15, 'metal_dark'),
  rect(32.8, -5.2, 33.2, 5.2, 0, 3, 'plaster'),
  // 경매 탁자(현황판은 그 위 벽에 건다), 북쪽 벽 사물함, 남쪽 벽 긴 의자
  rect(40.2, -5, 41.6, 5, 0, 1, 'wood_dark'),
  rect(33.6, -8.4, 38.4, -7.8, 0, 2, 'steel'),
  rect(33.6, -8.4, 38.4, -7.78, 2, 2.06, 'metal_dark'),
  rect(34, 7.75, 38, 8.4, 0, 0.5, 'wood_dark')
];

/* ---------------- 맵 밖 경치: 바다와 배, 방파제, 시내 ---------------- */

/** 부두에 댄 어선(충돌 없는 곳): 선체, 갑판, 조타실 */
function boat(x0, x1, z0, z1, hull) {
  return [
    rect(x0, z0, x1, z1, -1, 0.5, hull),
    rect(x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3, 0.5, 0.62, 'wood'),
    rect(x0 + 1, z0 + 0.7, x0 + 3.6, z1 - 0.7, 0.62, 2.5, 'white')
  ];
}

const scenery = [
  boat(-22, -12, -32.2, -29, 'deck'),
  boat(-4, 5, -32.4, -29.2, 'container_red'),
  boat(11, 21, -32.2, -29, 'tile'),
  boat(30, 39, -35, -31.6, 'white'),
  // 방파제와 등대
  rect(-110, -78, 70, -73, -1, 1.8, 'stone'),
  cyl(66, 1.8, -75.5, 1.7, 11, 'white'),
  cyl(66, 12.8, -75.5, 2, 0.4, 'metal_dark'),
  cyl(66, 13.2, -75.5, 1.1, 1.8, 'container_red'),
  // 시내 쪽 건물(담 너머로 윗부분만 보인다)
  rect(-34, 36, -12, 52, -1, 11, 'plaster'),
  rect(-4, 40, 22, 58, -1, 15, 'concrete'),
  rect(30, 34, 58, 50, -1, 9, 'brick'),
  rect(-64, -10, -50, 24, -1, 10, 'metal_dark'),
  rect(50, -20, 66, 14, -1, 12, 'plaster')
];

const solids = [
  ...edges, ...corners, ...lot, ...yard, ...blocks, ...laneA, ...laneB, ...mid, ...siteA, ...siteB, ...backRoad, ...office, ...scenery
].flat(Infinity);

/* ---------------- 장식 도우미 ---------------- */

/** 표지판 글자의 영어 짝(core/i18n.js loc). 한국어 글자를 그대로 열쇠로 쓴다 */
const SIGN_EN = {
  'A 냉동 하역장': 'A Cold Dock',
  'B 활어 수조동': 'B Live Tank Yard',
  '← 얼음 부두 · A 구역': '← Ice Quay · Site A',
  '경매 통로 · A / B': 'Auction Aisle · A / B',
  '수조 골목 · B 구역 →': 'Tank Row · Site B →',
  '← 얼음 부두 · 경매 통로 →': '← Ice Quay · Auction Aisle →',
  '← 경매 통로 · 수조 골목 →': '← Auction Aisle · Tank Row →',
  'A 구역 쪽문 →': 'Site A Side Door →',
  '← B 구역 쪽문': '← Site B Side Door',
  '← 얼음 부두': '← Ice Quay',
  '← 수조 골목': '← Tank Row',
  'A 구역 →': 'Site A →',
  '← B 구역': '← Site B',
  '← B 구역 · 경매 통로 · A 구역 →': '← Site B · Auction Aisle · Site A →',
  '냉동 하역장 정문': 'Cold Dock Gate',
  '수조동 정문': 'Tank Yard Gate',
  '건어물 직판': 'Dried Fish Direct',
  '젓갈 · 액젓': 'Salted Seafood',
  '그물 · 어구': 'Nets & Tackle',
  '대게 · 활어': 'Crab & Live Fish',
  '횟감 포장': 'Sashimi To Go',
  '저빙고 · 얼음 공급': 'Ice Store · Ice Supply',
  '수조 기계실': 'Tank Plant Room',
  '제빙 공장': 'Ice Plant',
  '어구 창고': 'Tackle Store',
  '수협 공판장': 'Co-op Auction House',
  '냉동 차고': 'Reefer Garage',
  '경매 사무실': 'Auction Office',
  '활어차 주차장': 'Live Fish Truck Lot',
  '오늘의 경매 05:30\n고등어 · 갈치 · 오징어': 'Today\'s Auction 05:30\nMackerel · Hairtail · Squid',
  '경매 중\n17번 · 32번': 'Bidding\nLot 17 · Lot 32',
  '냉동 제어반\n−24.0 ℃': 'Freezer Control\n−24.0 °C',
  '컨테이너 A-3 · 정상': 'Container A-3 · OK',
  '수조 제어반\n수온 14.2 ℃': 'Tank Control\nWater 14.2 °C',
  '산소 공급 · 정상': 'Oxygen Feed · OK',
  '수산시장 경매 현황\nA 냉동 하역장 · B 활어 수조동': 'Fish Market Auction Board\nA Cold Dock · B Live Tank Yard',
  '미끄럼 주의': 'Slippery Floor'
};
const sign = (x, y, z, face, w, h, text, bg = '#18232d', fg = '#e8f1f7') => ({ type: 'sign', x, y, z, rotY: FACE[face], w, h, text, textEn: SIGN_EN[text], bg, fg });
/** 구역 글자판: 노랑 바탕에 검은 글자. 다가오는 길에서 멀리서도 읽힌다 */
const letter = (id, x, y, z, face, s = 1.4) => sign(x, y, z, face, s, s, id, '#ffd21f', '#111418');
const signA = (x, y, z, face, w, h, text) => sign(x, y, z, face, w, h, text, '#0f2233', '#35e0ff');
const signB = (x, y, z, face, w, h, text) => sign(x, y, z, face, w, h, text, '#2a0f1f', '#ff8fb8');
const shop = (x, y, z, face, w, h, text, bg = '#0d2a45') => sign(x, y, z, face, w, h, text, bg, '#ffffff');
const screen = (x, y, z, face, text, w = 0.9, h = 0.5, fg = '#35e0ff') => sign(x, y, z, face, w, h, text, '#06141c', fg);
const pipe = (from, to, r = 0.05, mat = 'metal_dark') => ({ type: 'pipe', from, to, r, mat });
const lamp = (x, y, z, color, r = 0.13) => ({ type: 'lantern', x, y, z, r, cord: 0, color });
const vent = (x, y, z, face, w, h, d = 0.1) => ({ type: 'vent', x, y, z, rotY: FACE[face], w, h, d });
const WARM = '#ffd9a0', RED = '#ff3b30', GREEN = '#3ddc84', ICE = '#bfeaff';

/** 벽에 단 등: 받침대 + 발광 구(진짜 조명은 앞의 넷뿐이다) */
function wallLamp(x, y, z, face, color = '#ffe9c4') {
  const nx = face === '+x' ? 1 : face === '-x' ? -1 : 0, nz = face === '+z' ? 1 : face === '-z' ? -1 : 0;
  return [
    pipe([x, y + 0.25, z], [x + nx * 0.55, y + 0.25, z + nz * 0.55], 0.03),
    { type: 'light', x: x + nx * 0.55, y, z: z + nz * 0.55, color, intensity: 0.8, dist: 10 }
  ];
}

/** 통로를 가로지르는 시장 알전구 줄: 양쪽 벽 사이 늘어진 줄과 전구(at = 줄 위의 자리 0~1) */
function bulbString(x, z0, z1, y, colors, at = [0.25, 0.5, 0.75]) {
  return [
    { type: 'rope', from: [x, y, z0], to: [x, y, z1], sag: 0.5, r: 0.012, mat: 'metal_dark' },
    at.map((k, i) => ({ type: 'lantern', x, y: y - 0.12 - 2 * k * (1 - k), z: z0 + (z1 - z0) * k, r: 0.12, cord: 0.1, color: colors[i % colors.length] }))
  ];
}

/** 부두 계선주(충돌 없음) */
const bollard = (x, z) => [pipe([x, 0, z], [x, 0.5, z], 0.14, 'metal_dark'), pipe([x - 0.22, 0.42, z], [x + 0.22, 0.42, z], 0.06, 'metal_dark')];

/* ---------------- 장식 ---------------- */

// 진짜 조명 넷(앞에 둔다): 경매 통로 한가운데, A 구역, B 구역, 서쪽 마당
const realLights = [
  { type: 'light', x: 0, y: 4.6, z: 0, color: '#ffe2bd', intensity: 1.4, dist: 18 },
  { type: 'light', x: 15.5, y: 4.2, z: -19.5, color: '#d8f2ff', intensity: 1.3, dist: 15 },
  { type: 'light', x: 15.5, y: 4.2, z: 19.5, color: '#ffd6e4', intensity: 1.3, dist: 15 },
  { type: 'light', x: -28, y: 5, z: 0, color: '#fff0d8', intensity: 1.1, dist: 16 }
];

const siteSigns = [
  // A: 하역장 정문 위, A 정문 위, 쪽문 위, 뒷문 위
  letter('A', -0.05, 4.3, -24.8, '-x'),
  letter('A', 7.95, 4.3, -19.4, '-x'),
  letter('A', 11.7, 4.3, -9.95, '+z'),
  letter('A', 22.05, 4.3, -14.5, '+x'),
  signA(7.95, 2.7, -24.6, '-x', 2.8, 0.6, 'A 냉동 하역장'),
  // B: 수조동 정문 위, B 정문 위, 쪽문 위, 뒷문 위
  letter('B', -0.05, 4.3, 24.8, '-x'),
  letter('B', 7.95, 4.3, 19.4, '-x'),
  letter('B', 16.5, 4.3, 9.95, '-z'),
  letter('B', 22.05, 4.3, 15.2, '+x'),
  signB(7.95, 2.7, 24.6, '-x', 2.8, 0.6, 'B 활어 수조동')
];

const wayfinding = [
  // 스폰 앞 막이벽: 왼쪽이 북쪽이다
  sign(-32.45, 2.5, -3.3, '-x', 3, 0.62, '← 얼음 부두 · A 구역'),
  sign(-32.45, 2.5, 0, '-x', 3, 0.62, '경매 통로 · A / B'),
  sign(-32.45, 2.5, 3.3, '-x', 3, 0.62, '수조 골목 · B 구역 →'),
  // 마당에서 본 두 상가 벽: 세 길의 어귀
  sign(-24.05, 3.4, -11, '-x', 4.6, 0.62, '← 얼음 부두 · 경매 통로 →'),
  sign(-24.05, 3.4, 11, '-x', 4.6, 0.62, '← 경매 통로 · 수조 골목 →'),
  // 정문 벽
  signA(-0.05, 2.6, -20.2, '-x', 3.2, 0.6, '냉동 하역장 정문'),
  signB(-0.05, 2.6, 20.2, '-x', 3.2, 0.6, '수조동 정문'),
  // 경매 통로: 쪽문 통로와 샛길
  signA(5.6, 2.3, -4.95, '+z', 2.6, 0.6, 'A 구역 쪽문 →'),
  signB(5.6, 2.3, 4.95, '-z', 2.6, 0.6, '← B 구역 쪽문'),
  sign(-8.4, 3.2, -4.95, '+z', 2.4, 0.55, '← 얼음 부두'),
  sign(-8.2, 3.3, 4.95, '-z', 2.4, 0.55, '← 수조 골목'),
  // 수비 뒷길
  signA(22.05, 3.2, -7.5, '+x', 2.4, 0.6, 'A 구역 →'),
  signB(22.05, 3.2, 7.5, '+x', 2.4, 0.6, '← B 구역'),
  sign(25.45, 2.5, 0, '+x', 4.4, 0.6, '← B 구역 · 경매 통로 · A 구역 →', '#ffd21f', '#111418')
];

const names = [
  shop(-21, 3.7, -4.95, '+z', 3.8, 0.8, '건어물 직판', '#7a2f28'),
  shop(-16.4, 3.7, -4.95, '+z', 3, 0.8, '젓갈 · 액젓', '#1b4332'),
  shop(-19.4, 3.7, -17.05, '-z', 3.4, 0.8, '그물 · 어구'),
  shop(-20.4, 3.7, 4.95, '-z', 3.6, 0.8, '대게 · 활어', '#7a2f28'),
  shop(-12.2, 3.7, 4.95, '-z', 3.2, 0.8, '횟감 포장'),
  shop(1, 5.2, -4.95, '+z', 5.4, 0.9, '저빙고 · 얼음 공급'),
  shop(2, 4.8, 4.95, '-z', 3.6, 0.8, '수조 기계실', '#1b4332'),
  shop(-31.95, 4.8, -18, '+x', 4.2, 0.9, '제빙 공장'),
  shop(-31.95, 4.4, 18, '+x', 3.6, 0.8, '어구 창고', '#3b2a1a'),
  shop(26, 4.1, -17.45, '+z', 4.2, 0.9, '수협 공판장'),
  shop(26, 4.1, 17.45, '-z', 3.4, 0.8, '냉동 차고', '#1b4332'),
  shop(29.95, 3.95, 0, '-x', 3.4, 0.7, '경매 사무실'),
  shop(-41.55, 3.9, 0, '+x', 5, 0.9, '활어차 주차장'),
  sign(0.45, 2.3, -19.6, '+x', 1.6, 0.6, '미끄럼 주의', '#ffd21f', '#111418')
];

const screens = [
  // 경매 통로: 저빙고 벽의 경매 안내판, 전광판 받침 위 전광판(양면)
  sign(-3.6, 2.4, -4.95, '+z', 3.4, 1.4, '오늘의 경매 05:30\n고등어 · 갈치 · 오징어', '#06141c', '#9fe8ff'),
  sign(12.25, 3.5, 0, '-x', 1.9, 1.5, '경매 중\n17번 · 32번', '#06141c', '#ffb340'),
  // A: 냉동 제어반, 단말 탁자
  screen(18.2, 1.7, -22.95, '+z', '냉동 제어반\n−24.0 ℃', 1.7, 0.75),
  screen(12.3, 1.45, -22.5, '+x', '컨테이너 A-3 · 정상', 1.5, 0.42, GREEN),
  // B: 수조 제어반, 단말 탁자
  screen(18.2, 1.7, 22.95, '-z', '수조 제어반\n수온 14.2 ℃', 1.7, 0.75, '#ff8fb8'),
  screen(12.3, 1.45, 22.5, '+x', '산소 공급 · 정상', 1.5, 0.42, '#ff8fb8'),
  // 경매 사무실 현황판
  sign(41.55, 2.8, 0, '-x', 6, 1.9, '수산시장 경매 현황\nA 냉동 하역장 · B 활어 수조동', '#06141c', '#9fe8ff')
];

const decorList = [
  realLights,
  siteSigns, wayfinding, names, screens,
  // 경매 통로를 가로지르는 알전구 줄
  bulbString(-11, -5, 5, 4.4, [WARM, '#ff9d6a', WARM]),
  bulbString(-5, -5, 5, 4.6, [WARM, WARM, ICE]),
  bulbString(3, -5, 5, 4.6, [ICE, WARM, WARM]),
  bulbString(10, -5, 5, 4.4, [WARM, '#ff9d6a', WARM]),
  // 샛길과 두 길의 알전구
  bulbString(-12, -17, -5, 4.2, [WARM], [0.5]),
  bulbString(-4, 5, 17, 4.2, [WARM], [0.5]),
  // 부두 계선주와 밧줄(배를 맨다)
  [-21, -9, 2, 6.5, 14, 19].map((x) => bollard(x, -27.35)),
  { type: 'rope', from: [-21, 0.4, -27.35], to: [-20, 0.7, -29], sag: 0.25, r: 0.03, mat: 'wood' },
  { type: 'rope', from: [2, 0.4, -27.35], to: [3, 0.7, -29.2], sag: 0.25, r: 0.03, mat: 'wood' },
  { type: 'rope', from: [14, 0.4, -27.35], to: [15, 0.7, -29], sag: 0.25, r: 0.03, mat: 'wood' },
  // 어선 돛대와 등
  [[-18, -30.6, 5.2], [0, -30.8, 6], [15.5, -30.6, 5.4], [34, -33.3, 6.4]].flatMap(([x, z, h]) => [pipe([x, 2.5, z], [x, h, z], 0.06, 'wood_dark'), lamp(x, h + 0.15, z, GREEN, 0.1)]),
  // 등대 불빛, 제빙 공장 얼음 내리는 관, 저장탑 사다리
  lamp(66, 14.1, -75.5, '#fff4b0', 0.9),
  pipe([-34.8, 9, -18.5], [-32.2, 3.2, -18.5], 0.22, 'steel'),
  pipe([-37, 7.25, -16.2], [-37, 12.75, -16.2], 0.04, 'steel'),
  // 냉동 컨테이너·탑차의 냉동기와 바퀴
  vent(4.2, 2.1, -24.45, '-z', 1.5, 0.9, 0.16),
  [[3, -1], [5.4, 1]].flatMap(([x, out]) => [-23.4, -20.6].map((z) => pipe([x, 0.4, z], [x + out * 0.06, 0.4, z], 0.4, 'metal_dark'))),
  // 활어차 바퀴(마당 쪽 옆면)와 물탱크 뚜껑
  [[-31, -11.8], [-28, -11.8], [-28, 14.2], [-25, 14.2]].map(([x, z]) => pipe([x, 0.45, z], [x, 0.45, z + 0.07], 0.42, 'metal_dark')),
  [22.2, 26].map((z) => pipe([-15.4, 0.45, z], [-15.47, 0.45, z], 0.42, 'metal_dark')),
  pipe([-28.6, 2.3, -13], [-28.6, 2.7, -13], 0.3, 'steel'),
  pipe([-27.2, 2.3, 13], [-27.2, 2.7, 13], 0.3, 'steel'),
  pipe([-14.2, 2.3, 25], [-14.2, 2.7, 25], 0.3, 'steel'),
  // 수조 물 공급관(B 구역 담을 따라), 큰 수조 배관
  pipe([8.5, 3.6, 10.6], [21.5, 3.6, 10.6], 0.09, 'pipe'),
  pipe([14, 2.4, 17.2], [14, 3.6, 13.1], 0.07, 'pipe'), pipe([14, 3.6, 13.1], [14, 3.6, 10.6], 0.07, 'pipe'),
  pipe([9.6, 1.3, 14.6], [9.6, 3.6, 10.6], 0.06, 'pipe'),
  // 지게차 포크
  pipe([-31.4, 0.12, -22.6], [-31.4, 0.12, -23.5], 0.04, 'steel'), pipe([-30.7, 0.12, -22.6], [-30.7, 0.12, -23.5], 0.04, 'steel'),
  // 전광판 위 경광등, 정문 기둥 등
  lamp(14.1, 4.6, 0, RED, 0.15),
  lamp(0.2, 4.85, -22.4, WARM, 0.16), lamp(0.2, 4.85, -27.2, WARM, 0.16),
  lamp(0.2, 4.85, 22.4, WARM, 0.16), lamp(0.2, 4.85, 27.2, WARM, 0.16),
  // 벽 등
  wallLamp(-32, 4.2, -22, '+x'), wallLamp(-32, 4.2, 22, '+x'),
  wallLamp(-24, 4, -8, '-x'), wallLamp(-24, 4, 8, '-x'),
  wallLamp(-10, 4.6, -11, '-x', ICE), wallLamp(-6, 4, 11, '+x'),
  wallLamp(-2, 4.6, -17, '-z', ICE), wallLamp(-16, 4, 17, '+z'),
  wallLamp(8.4, 3.9, -14, '+x', '#d8f2ff'), wallLamp(21.6, 3.9, -21, '-x', '#d8f2ff'),
  wallLamp(8.4, 3.9, 14.4, '+x', '#ffd6e4'), wallLamp(21.6, 3.9, 21, '-x', '#ffd6e4'),
  wallLamp(22, 3.9, -3, '+x'), wallLamp(22, 3.9, 3, '+x'),
  wallLamp(30, 3.9, -16, '-x'), wallLamp(30, 3.9, 16, '-x'),
  // 가게 셔터와 건물 환기구
  [-21.6, -16.4].map((x) => vent(x, 1.4, -4.95, '+z', 3.2, 2.5, 0.08)),
  [-20.6, -12.2].map((x) => vent(x, 1.4, 4.95, '-z', 3.2, 2.5, 0.08)),
  vent(-19.4, 1.4, -17.05, '-z', 3.4, 2.5, 0.08),
  vent(-16, 1.4, 17.05, '+z', 4, 2.5, 0.08),
  vent(-31.95, 2, -18, '+x', 4, 3.6, 0.1),
  vent(-31.95, 1.9, 22.8, '+x', 3.6, 3.4, 0.1),
  vent(26, 1.9, 17.45, '-z', 4.4, 3.4, 0.1),
  vent(26, 1.7, -17.45, '+z', 3.2, 3, 0.1),
  vent(4, 4.2, -17.05, '-z', 2, 1.2),
  vent(2, 2, 17.05, '+z', 1.6, 1.2),
  // 상자 더미(충돌 없음), 현수막
  { type: 'crateStack', x: -40.6, y: 0, z: 7.6, rotY: 0.2, size: 0.9, levels: 2 },
  { type: 'crateStack', x: -23.2, y: 0, z: -26.4, rotY: -0.15, size: 0.8, levels: 2 },
  { type: 'crateStack', x: 20.8, y: 0, z: -26.4, rotY: 0.1, size: 0.8, levels: 2 },
  { type: 'crateStack', x: 20.8, y: 0, z: 26.6, rotY: 0.25, size: 0.8, levels: 1 },
  { type: 'crateStack', x: 40.6, y: 0, z: -7.4, rotY: 0.2, size: 0.8, levels: 2 },
  { type: 'crateStack', x: 29.2, y: 0, z: -11.2, rotY: 0.15, size: 0.8, levels: 2 },
  { type: 'crateStack', x: 29.3, y: 0, z: 11.3, rotY: -0.2, size: 0.8, levels: 1 },
  { type: 'crateStack', x: 22.7, y: 0, z: 12.4, rotY: 0.1, size: 0.7, levels: 2 },
  { type: 'banner', x: -41.45, y: 3.2, z: -7.6, rotY: FACE['+x'], w: 1.4, h: 2.6, text: '수산', textEn: 'Market', emblem: 'ring', bg: '#0d2a45', fg: '#e8f1f7' },
  { type: 'banner', x: -41.45, y: 3.2, z: 7.6, rotY: FACE['+x'], w: 1.4, h: 2.6, text: '수산', textEn: 'Market', emblem: 'ring', bg: '#0d2a45', fg: '#e8f1f7' },
  { type: 'banner', x: 41.45, y: 3.2, z: -7.2, rotY: FACE['-x'], w: 1.2, h: 2.4, text: '경매', textEn: 'Auction', emblem: 'diamond', bg: '#7a2f28', fg: '#f4e3c0' },
  { type: 'banner', x: 41.45, y: 3.2, z: 7.2, rotY: FACE['-x'], w: 1.2, h: 2.4, text: '경매', textEn: 'Auction', emblem: 'diamond', bg: '#7a2f28', fg: '#f4e3c0' }
];

/* ---------------- 스폰 ---------------- */

/** 카메라가 (x,z)에서 (tx,tz)를 보는 rotY */
const look = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
const spot = (x, z, tx, tz) => ({ x, z, rotY: look(x, z, tx, tz) });

// 공수가 바뀌므로 진영 기준으로 둔다. 팀전은 공격 = 블루, 수비 = 레드 자리를 그대로 쓴다
const attack = [
  spot(-37.5, -6, -32, -7),
  spot(-37.5, -3, -32, -7),
  spot(-37.5, 0, -32, -7),
  spot(-37.5, 3, -32, 7),
  spot(-37.5, 6, -32, 7)
];
const defense = [
  spot(35, -3, 31, -6.5),
  spot(35, 0, 31, -6.5),
  spot(35, 3, 31, 6.5),
  spot(37.2, -1.6, 31, -6.5),
  spot(37.2, 1.6, 31, 6.5)
];
const ffa = [
  spot(-28.5, -21, -20, -21),
  spot(-8.6, -25.6, 0, -24.8),
  spot(5.2, -18.2, 8, -19.4),
  spot(-6.5, -2.4, 4, 0),
  spot(15.5, 7.4, 16.5, 10),
  spot(27.8, -13.6, 23, -13.6),
  spot(27.8, 13.8, 23, 14.6),
  spot(-28.5, 21, -20, 21)
];

export default {
  id: 'fishmarket',
  name: '새벽 수산시장',
  nameEn: 'Dawn Fish Market',
  desc: '얼음 부두 · 경매 통로 · 수조 골목 세 갈래 길이 나란히 달리는 새벽 수산시장에서, 구역마다 문 셋으로만 들어가는 냉동 하역장(A)과 활어 수조동(B)을 놓고 싸우는 폭파 미션 맵.',
  descEn: 'Bomb defusal at a harbor fish market at dawn: three parallel lanes — the ice quay, the auction aisle and tank row — lead to the cold dock (A) and the live tank yard (B), each entered through just three doors.',
  tag: '폭파 미션', tagEn: 'Bomb Defusal',
  size: { x: 84, z: 56 },
  rulesets: ['classic'],
  // 해가 동쪽 바다 위로 낮게 떠서 긴 그림자가 서쪽으로 눕는다. 맵 밖은 바다다
  theme: {
    sky: '#f2c4a2', skyTop: '#3d6492', fog: [48, 200], sunDir: [0.68, 0.4, -0.42],
    sunColor: '#ffdcb4', ambient: 0.62, water: '#3a5568', waterLevel: -1, ground: 'concrete'
  },
  mission: {
    sites: [SITE_A, SITE_B],
    attack,
    defense
  },
  // 세 갈래 길과 길목(양 진영이 처음 부딪치는 자리). 엔진은 읽지 않고 도구(tools/lane-timing.mjs)와 시험이 쓴다
  lanes: [
    { id: 'a', name: 'A 길 · 얼음 부두', nameEn: 'A Lane · Ice Quay', choke: { x: 0.2, z: -24.8 } },
    { id: 'mid', name: '가운데 길 · 경매 통로', nameEn: 'Mid · Auction Aisle', choke: { x: 0, z: 0 } },
    { id: 'b', name: 'B 길 · 수조 골목', nameEn: 'B Lane · Tank Row', choke: { x: 0.2, z: 24.8 } }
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
    { type: 'barrel', x: -33.2, y: 0, z: -8 },
    { type: 'crate', x: -25, y: 0, z: -22.6, size: 0.9 },
    { type: 'barrel', x: -11.6, y: 0, z: -7 },
    { type: 'crate', x: 7, y: 0, z: -3.6, size: 0.9 },
    { type: 'barrel', x: 9.2, y: 0, z: -8.6 },
    { type: 'barrel', x: -4.6, y: 0, z: 12.6 },
    { type: 'crate', x: 26.6, y: 0, z: 8.6, size: 0.9 },
    { type: 'barrel', x: 28.8, y: 0, z: -12.4 }
  ]
};
