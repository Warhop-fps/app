/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 백샷(등 뒤에서 맞히기) 판정. 쏜 방향이 맞은 사람이 바라보는 방향과 60° 안으로 같으면(= 등 뒤에서 앞으로 쏜 것) 백샷이다.
 *          피해·포인트는 바꾸지 않고 알아보기(외침·킬 피드 표시·경기 기록)만 한다. 사격을 판정하는 쪽(내 화면의 World, 연습장 봇)이
 *          헤드샷 부위처럼 주장에 back을 실어 보내고, 방장 판정(match.js)이 그대로 기록한다. three.js 의존 없음.
 */

/** 백샷으로 치는 가장 큰 각도(°): 쏜 방향과 맞은 사람의 앞 방향 사이 */
export const BACKSHOT_DEG = 60;
const COS_LIMIT = Math.cos((BACKSHOT_DEG * Math.PI) / 180);
/** 쏜 방향의 수평 성분이 이보다 짧으면(거의 위·아래로 쏨) 앞뒤를 가릴 수 없어 백샷이 아니다 */
const MIN_FLAT = 0.2;

/** yaw(라디안) → 그 사람이 바라보는 수평 방향 [x, z] (engine/player.js의 forward와 같은 규칙: yaw 0 = -z) */
export function facingOf(yaw) {
  return [-Math.sin(yaw), -Math.cos(yaw)];
}

/**
 * 백샷인가. dir = 쏜 방향 [x, y, z](길이 상관없음), victimYaw = 맞은 사람이 바라보는 방향(라디안).
 * 수평으로 본 두 방향 사이 각이 maxDeg(기본 60°) 이하면 true. 값이 이상하면 false.
 */
export function isBackshot(dir, victimYaw, maxDeg = BACKSHOT_DEG) {
  if (!dir || !Number.isFinite(+victimYaw)) return false;
  const x = +dir[0], y = +dir[1] || 0, z = +dir[2];
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y)) return false;
  const flat = Math.hypot(x, z);
  const len = Math.hypot(flat, y);
  if (!(len > 0) || flat / len < MIN_FLAT) return false;
  const [fx, fz] = facingOf(+victimYaw);
  const cos = (x * fx + z * fz) / flat;
  const limit = maxDeg === BACKSHOT_DEG ? COS_LIMIT : Math.cos((Math.max(0, Math.min(180, +maxDeg || 0)) * Math.PI) / 180);
  return cos >= limit - 1e-9;
}

/** 쏜 사람 자리 from → 맞은 사람 자리 to 방향으로 판정(칼처럼 쏜 방향이 따로 없을 때). 같은 자리면 false */
export function isBackshotFrom(from, to, victimYaw, maxDeg = BACKSHOT_DEG) {
  if (!from || !to) return false;
  return isBackshot([to[0] - from[0], 0, to[2] - from[2]], victimYaw, maxDeg);
}
