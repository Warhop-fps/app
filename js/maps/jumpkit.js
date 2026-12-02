/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵 제작 도우미(순수 함수). 발판(윗면 높이로 적는 상자), 체크포인트·도착 표시 띠, 출발 스폰, 길(route) 점을 만든다.
 *          맵 파일이 아니라 js/maps/hop*.js가 함께 쓰는 도구다(MAP_IDS에 없다).
 */
import { box, cyl } from './kit.js';

/** 발판 표시 띠 두께·높이 */
const BAND = 0.14, BAND_H = 0.03;

/**
 * 발판: (x0,z0)~(x1,z1) 사각형, 윗면 top, 밑면 base(기본은 물·땅속 -1.5까지 내려가는 통짜). → box solid
 * 길과 체크포인트를 적을 때 쓰도록 윗면 높이(top)와 가장자리(x0·x1·z0·z1)를 함께 담는다(빌더는 모르는 칸을 무시한다)
 */
export function slab(x0, z0, x1, z1, top, mat = 'concrete', base = -1.5) {
  return { ...box((x0 + x1) / 2, base, (z0 + z1) / 2, x1 - x0, top - base, z1 - z0, mat), top, x0, x1, z0, z1 };
}

/** 둥근 발판(말뚝·부표): 가운데 (x,z), 반지름 r, 윗면 top */
export function post(x, z, r, top, mat = 'concrete', base = -1.5) {
  return { ...cyl(x, base, z, r, top - base, mat), top, x0: x - r, x1: x + r, z0: z - r, z1: z + r };
}

/** 발판 윗면의 한 점 [x, top, z]. fx·fz = 가운데에서 가장자리까지의 비율(-1~1) */
export function on(s, fx = 0, fz = 0) {
  return [r2(s.x + (fx * (s.x1 - s.x0)) / 2), s.top, r2(s.z + (fz * (s.z1 - s.z0)) / 2)];
}

/** 발판 둘레의 얇은 빛 띠 넷(체크포인트 = 청록, 도착 = 분홍). inset만큼 안쪽에 두른다 */
export function ring(s, mat = 'neon_cyan', inset = 0.1) {
  const x0 = s.x0 + inset, x1 = s.x1 - inset, z0 = s.z0 + inset, z1 = s.z1 - inset, y = s.top;
  const b = (ax0, az0, ax1, az1) => box((ax0 + ax1) / 2, y, (az0 + az1) / 2, ax1 - ax0, BAND_H, az1 - az0, mat);
  return [b(x0, z0, x1, z0 + BAND), b(x0, z1 - BAND, x1, z1), b(x0, z0 + BAND, x0 + BAND, z1 - BAND), b(x1 - BAND, z0 + BAND, x1, z1 - BAND)];
}

/**
 * 체크포인트·도착 상자: 발판 윗면 전체(가장자리 0.1 m 안쪽). rotY = 되돌아왔을 때 보는 방향(스폰 규약: 0 = -z, -π/2 = +x)
 * @param {object} [extra] { id, name, nameEn, killY }
 */
export function zoneOn(s, rotY = 0, extra = {}) {
  return { x: s.x, y: s.top, z: s.z, w: r2(s.x1 - s.x0 - 0.2), d: r2(s.z1 - s.z0 - 0.2), rotY, ...extra };
}

/** 출발 발판 위 스폰 넷(가운데 둘레 0.9 m 간격). 검사기의 팀 스폰 칸을 채운다 */
export function startSpawns(p, rotY) {
  return [[0, 0], [0, 1.4], [0, -1.4], [-1.4, 0]].map(([dx, dz]) => ({ x: r2(p.x + dx), y: p.y, z: r2(p.z + dz), rotY }));
}

function r2(v) { return Math.round(v * 100) / 100; }
