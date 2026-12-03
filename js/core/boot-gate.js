/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 첫 화면이 뜬 뒤에 할 일. 무거운 내려받기(대원·팔 모형, 맵 데이터)를 첫 화면을 받는 동안 시작하면 글꼴·스크립트와 회선을 나눠 써서 첫 화면이 늦어진다.
 *          main.js가 첫 화면을 띄운 뒤 openBootGate()를 부르면 기다리던 일을 시작한다. 아무도 열지 않으면(시험·데모 페이지) OPEN_AFTER_MS 뒤에 스스로 열린다.
 */
const OPEN_AFTER_MS = 4000;

let open = false;
const waiting = [];

/** 첫 화면이 떴다: 기다리던 일을 시작한다(한 번만) */
export function openBootGate() {
  if (open) return;
  open = true;
  for (const fn of waiting.splice(0)) {
    try { fn(); } catch (err) { console.error('[boot-gate]', err); }
  }
}

export const bootGateOpen = () => open;

/** 첫 화면이 뜬 뒤에 fn을 부른다(이미 떴으면 바로) */
export function afterBoot(fn) {
  if (open) fn();
  else waiting.push(fn);
}

/** 첫 화면이 뜬 뒤에 풀리는 Promise */
export const bootGate = () => new Promise((res) => afterBoot(res));

const timer = setTimeout(openBootGate, OPEN_AFTER_MS);
if (timer && typeof timer.unref === 'function') timer.unref();   // 노드 시험이 이 타이머 때문에 끝나지 않고 기다리지 않게
