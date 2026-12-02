/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 설정 저장소 어댑터와 설정 시트. 설정의 주인은 core(js/core/settings.js)이고, createUI(root, { settings })로 받은 저장소를 그대로 읽고 쓴다.
 *          저장소를 못 받았을 때만 같은 키·같은 모양의 대체 저장소를 쓴다. 닉네임은 설정이 아니라 계정(js/account)이 맡는다.
 */
import { h, btn, setText, clamp } from './dom.js';
import { sheet } from './parts.js';
import { t, getLang } from '../core/i18n.js';
import { platform } from '../platform/index.js';
import { LOOK_DEFAULTS, XH_STYLES, clampLook } from '../core/look-settings.js';
import { XH_COLORS, XH_PARTS } from './look.js';

export const SETTINGS_KEY = 'skalafps.settings.v1'; // core/settings.js와 같은 키

/** 설정 시트가 다루는 항목과 기본값(core 기본값과 같게 맞춤) */
export const DEFAULT_SETTINGS = Object.freeze({
  sensitivity: 1, // 마우스 감도 배율 0.1 ~ 5
  zoomMode: 'hold', // 'hold' 누르고 있기 | 'toggle' 토글
  fov: 75, // 수직 시야각(°) 60 ~ 100 — three.js PerspectiveCamera.fov 그대로
  volume: 0.8, // 전체 볼륨 0 ~ 1
  fullscreen: 'off', // 'on' | 'off' 전체 화면 유지 · 브라우저 단축키 잠금(Ctrl+W·Tab·Esc를 게임이 받는다)
  ...LOOK_DEFAULTS, // 테마·밝기·글자 크기·조준선(core/look-settings.js, 화면에 입히기는 ./look.js)
});
export const UI_KEYS = Object.freeze(Object.keys(DEFAULT_SETTINGS));
const RANGES = { sensitivity: [0.1, 5], fov: [60, 100], volume: [0, 1] };

/** 알려진 키는 범위·형식을 보정하고, 모르는 키는 그대로 둔다. */
export function clampSetting(key, value) {
  if (RANGES[key]) {
    const n = Number(value);
    if (value === null || value === '' || typeof value === 'boolean' || !Number.isFinite(n)) return DEFAULT_SETTINGS[key];
    const v = clamp(n, RANGES[key][0], RANGES[key][1]);
    return key === 'fov' ? Math.round(v) : Math.round(v * 100) / 100;
  }
  if (key === 'zoomMode') return value === 'toggle' ? 'toggle' : 'hold';
  if (key === 'fullscreen') return value === 'on' ? 'on' : 'off';
  const look = clampLook(key, value);
  return look === undefined ? value : look;
}

/** core 저장소처럼 get/set이 있는 객체인가 */
export const isSettingsStore = (s) => !!s && typeof s.get === 'function' && typeof s.set === 'function';

function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function lsSet(key, v) { try { localStorage.setItem(key, v); } catch { /* 저장 불가(사파리 개인 모드 등) */ } }

/**
 * 대체 저장소(core 저장소를 못 받았을 때). core와 같은 키를 쓰며, 쓸 때마다 저장된 JSON을 다시 읽어
 * 합치므로 UI가 모르는 키(quality, invertY, zoomSensitivity …)를 지우지 않는다.
 */
export function createLocalSettings() {
  const read = () => {
    try {
      const o = JSON.parse(lsGet(SETTINGS_KEY) || 'null');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch { return {}; }
  };
  const data = { ...DEFAULT_SETTINGS };
  const stored = read();
  for (const k of Object.keys(stored)) data[k] = clampSetting(k, stored[k]);
  return {
    get: (k) => data[k],
    all: () => ({ ...data }),
    set(k, v) {
      const val = clampSetting(k, v);
      data[k] = val;
      const cur = read();
      cur[k] = val;
      lsSet(SETTINGS_KEY, JSON.stringify(cur));
      return val;
    },
  };
}

// ---------- 설정 시트 ----------
function rangeRow(ctx, { key, label, hint, min, max, step, fmt, toUi = (v) => v, fromUi = (v) => v }) {
  const out = h('output', { class: 'sk-set-val' });
  const input = h('input', { type: 'range', class: 'sk-range', min, max, step, 'aria-label': label });
  const paint = (s) => {
    const ui = toUi(s[key]);
    input.style.setProperty('--fill', `${((ui - min) / (max - min)) * 100}%`);
    setText(out, fmt(s[key]));
  };
  input.addEventListener('input', () => {
    ctx.setSetting(key, fromUi(Number(input.value)));
    paint(ctx.getSettings());
  });
  const row = h('div', { class: 'sk-set-row' },
    h('div', { class: 'sk-set-top' }, h('span', { class: 'sk-set-label', text: label }), out),
    input,
    hint ? h('p', { class: 'sk-set-hint', text: hint }) : null);
  return { row, sync(s) { input.value = String(toUi(s[key])); paint(s); } };
}

/** current: 저장 값 대신 화면에 켤 값(언어 '자동'이면 지금 언어), onPick: 고른 뒤 할 일 */
function segRow(ctx, { key, label, hint, options, current = (s) => s[key], onPick = null, fromUi = (v) => v }) {
  const buttons = options.map(([value, text]) => {
    // 값이 바깥에서 되돌려질 수 있는 항목(전체 화면: 브라우저가 거절하면 '끔')은 잠시 뒤에 한 번 더 읽는다
    const b = btn(text, () => { ctx.setSetting(key, fromUi(value)); sync(ctx.getSettings()); if (onPick) onPick(value); if (ctx.later) ctx.later(() => sync(ctx.getSettings()), 600); }, 'sk-seg-btn', { role: 'radio', 'data-value': value });
    return b;
  });
  const hintEl = h('p', { class: 'sk-set-hint' });
  function sync(s) {
    for (const b of buttons) {
      const on = b.getAttribute('data-value') === current(s);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    setText(hintEl, typeof hint === 'function' ? hint(current(s)) : hint || '');
  }
  const row = h('div', { class: 'sk-set-row' },
    h('div', { class: 'sk-set-top' }, h('span', { class: 'sk-set-label', text: label })),
    h('div', { class: 'sk-seg', role: 'radiogroup', 'aria-label': label }, buttons),
    hintEl);
  return { row, sync };
}

/** 이 브라우저가 전체 화면에서 키를 잠글 수 있는가(Keyboard Lock, 크로뮴 계열) */
export const canLockKeys = () => typeof navigator !== 'undefined' && !!navigator.keyboard && typeof navigator.keyboard.lock === 'function';

/** 전체 화면 설정 아래 안내 글 */
export function fullscreenHint(value, lockable = canLockKeys()) {
  if (!lockable) return t('settings.fullscreenNoLock');
  return value === 'on' ? t('settings.fullscreenOn') : t('settings.fullscreenOff');
}

/** 경기 화면처럼 어두운 장면 위에 지금 설정의 조준선을 그린다(css/fps.css .sk-xh-preview) */
function crosshairPreview() {
  const row = h('div', { class: 'sk-set-row' },
    h('div', { class: 'sk-xh-preview', role: 'img', 'aria-label': t('settings.xh.preview') },
      h('span', { class: 'sk-xh-preview-target', 'aria-hidden': 'true' }),
      h('div', { class: 'sk-xhair', 'aria-hidden': 'true' }, XH_PARTS.map((k) => h('i', { class: `sk-xh-${k}` })))),
    h('p', { class: 'sk-set-hint', text: t('settings.xh.previewHint') }));
  return { row, sync() { /* 모양은 <html>의 CSS 변수(ui/look.js)를 그대로 읽는다 */ } };
}

/** 테마·글자 크기·밝기를 바로 보여 주는 작은 견본 */
function displayPreview() {
  const row = h('div', { class: 'sk-set-row' },
    h('span', { class: 'sk-set-label', text: t('settings.preview') }),
    h('div', { class: 'sk-look-preview sk-steel' },
      h('div', { class: 'sk-look-preview-scene', 'aria-hidden': 'true' }),
      h('div', { class: 'sk-look-preview-text' },
        h('b', { class: 'sk-look-preview-title', text: t('settings.previewTitle') }),
        h('p', { text: t('settings.previewBody') }),
        h('p', { class: 'sk-set-hint', text: t('settings.previewMuted') }),
        h('span', { class: 'sk-btn sk-btn--primary sk-btn--sm', 'aria-hidden': 'true', text: t('settings.previewBtn') }))));
  return { row, sync() { /* 테마, 글자 크기는 CSS가 바로 입힌다 */ } };
}

/** 조준선 색: 견본 여섯 개와 직접 고르기 */
function colorRow(ctx) {
  const label = t('settings.xh.color');
  const swatches = XH_COLORS.map(([value, key]) => btn(h('i', { class: 'sk-swatch-dot', style: `background:${value}` }),
    () => { ctx.setSetting('xhColor', value); sync(ctx.getSettings()); },
    'sk-swatch', { role: 'radio', 'data-value': value, 'aria-label': t(key), title: t(key) }));
  const picker = h('input', { type: 'color', class: 'sk-swatch-pick', 'aria-label': t('settings.xh.custom'), title: t('settings.xh.custom') });
  picker.addEventListener('input', () => { ctx.setSetting('xhColor', picker.value); sync(ctx.getSettings()); });
  function sync(s) {
    for (const b of swatches) {
      const on = b.getAttribute('data-value') === s.xhColor;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    picker.value = s.xhColor;
    picker.classList.toggle('is-on', !XH_COLORS.some(([v]) => v === s.xhColor));
  }
  const row = h('div', { class: 'sk-set-row' },
    h('div', { class: 'sk-set-top' }, h('span', { class: 'sk-set-label', text: label })),
    h('div', { class: 'sk-swatches', role: 'radiogroup', 'aria-label': label }, swatches, picker));
  return { row, sync };
}

const onOff = (ctx, key, label, hint) => segRow(ctx, {
  key, label, hint,
  options: [['on', t('settings.on')], ['off', t('settings.off')]],
  current: (s) => (s[key] === false ? 'off' : 'on'),
  fromUi: (v) => v === 'on',
});
const pct = (v) => `${Math.round(v * 100)}%`;

/**
 * 메뉴·일시정지가 각자 하나씩 만든다. 열 때 refresh()로 현재 값을 다시 읽는다.
 * inGame: 일시정지에서 연 시트. 언어는 페이지를 다시 열어야 바뀌므로 경기 중에는 보이지 않는다.
 * 탭 셋: 일반(감도·줌·전체 화면·시야각·볼륨·언어), 화면(테마·글자 크기·밝기 + 미리 보기), 조준선(모양·색·크기 + 미리 보기)
 */
export function createSettingsPanel(ctx, { onClose, inGame = false }) {
  const isTouch = document.documentElement.classList.contains('pc-touch');
  const general = [
    rangeRow(ctx, { key: 'sensitivity', label: isTouch ? t('settings.lookSens') : t('settings.mouseSens'), min: 0.1, max: 5, step: 0.05, fmt: (v) => `${Number(v).toFixed(2)}×` }),
    // 휴대폰의 조준 버튼은 언제나 누를 때마다 켜고 끈다
    ...(isTouch ? [] : [segRow(ctx, {
      key: 'zoomMode', label: t('settings.zoomMode'),
      options: [['hold', t('settings.zoomHold')], ['toggle', t('settings.zoomToggle')]],
      hint: (v) => (v === 'toggle' ? t('settings.zoomToggleHint') : t('settings.zoomHoldHint')),
    })]),
    // 휴대폰은 조작을 시작할 때 저절로 전체 화면이 된다(engine/touch.js). CrazyGames는 전체 화면을 사이트가 주고 게임 안 단추를 금지한다
    ...(isTouch || platform.isPortal ? [] : [segRow(ctx, {
      key: 'fullscreen', label: t('settings.fullscreen'),
      options: [['off', t('settings.off')], ['on', t('settings.on')]],
      hint: (v) => fullscreenHint(v),
    })]),
    rangeRow(ctx, { key: 'fov', label: t('settings.fov'), hint: t('settings.fovHint'), min: 60, max: 100, step: 1, fmt: (v) => `${Math.round(v)}°` }),
    rangeRow(ctx, {
      key: 'volume', label: t('settings.volume'), min: 0, max: 100, step: 1,
      toUi: (v) => Math.round(v * 100), fromUi: (v) => v / 100, fmt: (v) => `${Math.round(v * 100)}%`,
    }),
    // 언어: 두 말로 함께 적어 어느 언어에서도 찾을 수 있게 한다. 바꾸면 페이지를 다시 연다(이미 그린 화면을 모두 다시 그리지 않는다)
    ...(inGame ? [] : [segRow(ctx, {
      key: 'lang', label: '언어 / Language', // i18n-ok: 두 언어를 함께 쓰는 고정 이름
      options: [['ko', '한국어'], ['en', 'English']], // i18n-ok: 언어 이름은 그 언어로 적는다
      current: (s) => (s.lang === 'ko' || s.lang === 'en' ? s.lang : getLang()),
      hint: () => t('settings.langHint'),
      onPick: (v) => { if (v !== getLang()) location.reload(); },
    })]),
  ];
  const display = [
    displayPreview(),
    segRow(ctx, {
      key: 'theme', label: t('settings.theme'),
      options: [['dark', t('settings.themeDark')], ['light', t('settings.themeLight')]],
      hint: t('settings.themeHint'),
    }),
    rangeRow(ctx, { key: 'textScale', label: t('settings.textScale'), hint: t('settings.textScaleHint'), min: 90, max: 140, step: 5, toUi: (v) => Math.round(v * 100), fromUi: (v) => v / 100, fmt: pct }),
    rangeRow(ctx, { key: 'brightness', label: t('settings.brightness'), hint: t('settings.brightnessHint'), min: 60, max: 140, step: 5, toUi: (v) => Math.round(v * 100), fromUi: (v) => v / 100, fmt: pct }),
  ];
  const crosshair = [
    crosshairPreview(),
    segRow(ctx, {
      key: 'xhStyle', label: t('settings.xh.style'),
      options: XH_STYLES.map((v) => [v, t(`settings.xh.style.${v}`)]),
    }),
    colorRow(ctx),
    rangeRow(ctx, { key: 'xhSize', label: t('settings.xh.size'), min: 2, max: 24, step: 1, fmt: (v) => `${v}px` }),
    rangeRow(ctx, { key: 'xhThick', label: t('settings.xh.thick'), min: 1, max: 6, step: 1, fmt: (v) => `${v}px` }),
    rangeRow(ctx, { key: 'xhGap', label: t('settings.xh.gap'), min: 0, max: 24, step: 1, fmt: (v) => `${v}px` }),
    rangeRow(ctx, { key: 'xhOpacity', label: t('settings.xh.opacity'), min: 20, max: 100, step: 5, toUi: (v) => Math.round(v * 100), fromUi: (v) => v / 100, fmt: pct }),
    onOff(ctx, 'xhOutline', t('settings.xh.outline')),
    onOff(ctx, 'xhDynamic', t('settings.xh.dynamic'), t('settings.xh.dynamicHint')),
  ];
  const groups = [['general', t('settings.tab.general'), general], ['display', t('settings.tab.display'), display], ['crosshair', t('settings.tab.crosshair'), crosshair]];
  const rows = groups.flatMap(([, , list]) => list);
  const panes = groups.map(([id, , list]) => h('div', { class: 'sk-set-pane', 'data-pane': id, role: 'tabpanel', id: `sk-set-pane-${id}${inGame ? '-g' : ''}` }, list.map((r) => r.row)));
  let cur = 'general';
  const tabs = groups.map(([id, label]) => h('button', { type: 'button', class: 'sk-tab', onclick: () => show(id), role: 'tab', 'data-tab': id, 'aria-controls': `sk-set-pane-${id}${inGame ? '-g' : ''}`, text: label }));
  function show(id) {
    cur = id;
    for (const b of tabs) {
      const on = b.getAttribute('data-tab') === id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    }
    for (const p of panes) p.hidden = p.getAttribute('data-pane') !== id;
  }
  const tabsEl = h('div', { class: 'sk-tabs sk-set-tabs', role: 'tablist', 'aria-label': t('settings.title') }, tabs);
  tabsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = groups.findIndex(([id]) => id === cur);
    const next = groups[(i + (e.key === 'ArrowRight' ? 1 : groups.length - 1)) % groups.length][0];
    show(next);
    const b = tabs.find((x) => x.getAttribute('data-tab') === next);
    if (b) b.focus();
  });
  show(cur);
  function refresh() {
    const s = ctx.getSettings();
    for (const r of rows) r.sync(s);
  }
  const done = btn(t('settings.done'), onClose, 'sk-btn--primary', { 'data-autofocus': '' });
  const el = sheet({
    title: t('settings.title'),
    onClose,
    cls: 'sk-settings',
    body: [tabsEl, panes, h('p', { class: 'sk-note', text: t('settings.savedNote') })],
    foot: [btn(t('settings.reset'), () => { ctx.resetSettings(); refresh(); }, 'sk-btn--ghost'), done],
  });
  return { el, refresh };
}
