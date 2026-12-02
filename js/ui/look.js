/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 화면 모양 설정(테마·밝기·글자 크기)과 조준선 설정을 문서(<html>)의 data 속성과 CSS 변수로 입힌다.
 *          css/fps.css의 html[data-sk-theme]·html[data-xh] 규칙과 --sk-zoom·--sk-bright·--xh-* 변수가 이 값을 읽는다.
 *          조준선은 경기 화면(ui/hud.js)과 설정 창 미리 보기가 같은 규칙을 쓰므로 두 곳이 늘 같은 모양이다.
 */
import { LOOK_DEFAULTS, clampLook } from '../core/look-settings.js';

/** 조준선을 이루는 조각(위·아래·왼·오른 선, 가운데 점, 원). 경기 화면과 설정 미리 보기가 같은 조각을 그린다 */
export const XH_PARTS = Object.freeze(['t', 'b', 'l', 'r', 'dot', 'ring']);

/** 조준선 색 견본 [값, 번역 키] */
export const XH_COLORS = Object.freeze([
  ['#ffffff', 'settings.xh.white'],
  ['#3dff6e', 'settings.xh.green'],
  ['#ffe24a', 'settings.xh.yellow'],
  ['#3de3ff', 'settings.xh.cyan'],
  ['#ff4fd8', 'settings.xh.magenta'],
  ['#ff4a4a', 'settings.xh.red'],
]);

/** 설정 묶음(저장소 snapshot)에서 화면 모양 값만 보정해 꺼낸다 */
export function lookOf(settings) {
  const s = settings || {};
  const out = {};
  for (const k of Object.keys(LOOK_DEFAULTS)) out[k] = clampLook(k, s[k] === undefined ? LOOK_DEFAULTS[k] : s[k]);
  return out;
}

/** 문서에 입힌다. 문서가 없는 곳(노드 시험)에서는 아무것도 하지 않는다 */
export function applyLook(settings, root = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root || !root.style) return null;
  const l = lookOf(settings);
  root.setAttribute('data-sk-theme', l.theme);
  root.setAttribute('data-xh', l.xhStyle);
  if (l.brightness !== 1) root.setAttribute('data-sk-bright', ''); else root.removeAttribute('data-sk-bright');
  const st = root.style;
  st.setProperty('--sk-zoom', String(l.textScale));
  st.setProperty('--sk-bright', String(l.brightness));
  st.setProperty('--xh-color', l.xhColor);
  st.setProperty('--xh-len', `${l.xhSize}px`);
  st.setProperty('--xh-thick', `${l.xhThick}px`);
  st.setProperty('--xh-gap', `${l.xhGap}px`);
  st.setProperty('--xh-alpha', String(l.xhOpacity));
  st.setProperty('--xh-ol', l.xhOutline ? '1px' : '0px');
  st.setProperty('--xh-dyn', l.xhDynamic ? '1' : '0');
  return l;
}
