/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 화면 모양 설정(테마·밝기·글자 크기)과 조준선 설정의 기본값·보정. core 설정 저장소(core/settings.js)와
 *          UI 대체 저장소(ui/settings.js)가 같은 값을 쓰도록 한곳에 둔다. 화면에 입히는 일은 ui/look.js가 한다.
 */

export const XH_STYLES = Object.freeze(['cross', 'cross-dot', 'dot', 'circle', 't']);
export const THEMES = Object.freeze(['dark', 'light']);

export const LOOK_DEFAULTS = Object.freeze({
  theme: 'dark',        // 'dark' | 'light'  메뉴·창의 바탕
  brightness: 1,        // 0.6 ~ 1.4  3D 장면 밝기 배율
  textScale: 1.1,       // 0.9 ~ 1.4  메뉴·창 글자 크기 배율
  xhStyle: 'cross-dot', // 조준선 모양 XH_STYLES
  xhColor: '#ffffff',   // #rrggbb
  xhSize: 9,            // 선 길이(px) 2 ~ 24
  xhThick: 2,           // 선 두께(px) 1 ~ 6
  xhGap: 4,             // 가운데 빈칸(px) 0 ~ 24
  xhOpacity: 1,         // 0.2 ~ 1
  xhOutline: true,      // 검은 테두리
  xhDynamic: true,      // 쏘고 움직이면 벌어진다(무기 탄 퍼짐)
});

export const LOOK_KEYS = Object.freeze(Object.keys(LOOK_DEFAULTS));

/** 숫자 범위 보정. 숫자가 아니면 기본값, 소수 둘째 자리까지 */
function numIn(value, min, max, def) {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || typeof value === 'boolean' || !Number.isFinite(n)) return def;
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
}

/** 화면 모양 키면 보정한 값, 아니면 undefined */
export function clampLook(key, value) {
  switch (key) {
    case 'theme': return THEMES.includes(value) ? value : 'dark';
    case 'brightness': return numIn(value, 0.6, 1.4, 1);
    case 'textScale': return numIn(value, 0.9, 1.4, 1.1);
    case 'xhStyle': return XH_STYLES.includes(value) ? value : 'cross-dot';
    case 'xhColor': return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '#ffffff';
    case 'xhSize': return Math.round(numIn(value, 2, 24, 9));
    case 'xhThick': return Math.round(numIn(value, 1, 6, 2));
    case 'xhGap': return Math.round(numIn(value, 0, 24, 4));
    case 'xhOpacity': return numIn(value, 0.2, 1, 1);
    case 'xhOutline': case 'xhDynamic': return value !== false;
    default: return undefined;
  }
}
