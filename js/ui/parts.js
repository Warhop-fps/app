/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 화면 공통 부품. 화면 골격, 모달 시트, 맵 카드(미니맵 약도 · 크게 보기), 키캡, 포인트 표시, 캐릭터 초상 칸·등급 표시·특전 글자, 무기 카드 조각(막대·스탯·요약), 무기 그림 칸(없으면 선 아이콘),
 *          하나만 고르는 버튼 묶음, 정수 하나를 고르는 스테퍼(− 값 ＋, 빠른 선택)를 둔다.
 */
import { h, btn, clamp, fmtPoints, num, setText } from './dom.js';
import { mapIcon, uiIcon, weaponGlyph, weaponInfo } from './icons.js';
import { canSketch, mapSketch, mapDetail } from './mapsketch.js';
import { weaponThumbUrl } from '../weapons/models.js';
import { TEAMS } from '../core/consts.js';
import { t, loc, isEnglish } from '../core/i18n.js';

/**
 * 화면 골격. show(props)는 props를 통째로 바꾸고(생략 시 유지), update(props)는 합친다.
 * render(props, { fresh, first, patch })
 */
export function makeScreen(el, { render, onShow, onHide, onDispose } = {}) {
  let props = {};
  const api = {
    el,
    visible: false,
    get props() { return props; },
    show(p) {
      if (p !== undefined) props = { ...(p || {}) };
      const first = !api.visible;
      if (first) { api.visible = true; el.hidden = false; }
      if (render) render(props, { fresh: true, first, patch: props });
      if (first && api.visible && onShow) onShow(props);
    },
    update(p) {
      if (p) props = { ...props, ...p };
      if (render) render(props, { fresh: false, first: false, patch: p || {} });
    },
    hide() {
      if (!api.visible) return;
      api.visible = false;
      el.hidden = true;
      if (onHide) onHide();
    },
    dispose() {
      if (onDispose) onDispose();
      el.remove();
    },
  };
  return api;
}

/** 모달 내용물 시트. kicker는 제목 위의 작은 영문 라벨(예: 'SETTINGS') */
export function sheet({ title, kicker = '', body, foot, onClose, cls = '' }) {
  return h('div', { class: 'sk-sheet sk-steel' + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
    h('div', { class: 'sk-hazard', 'aria-hidden': 'true' }),
    h('header', { class: 'sk-sheet-head' },
      h('div', { class: 'sk-sheet-heading' },
        kicker ? h('p', { class: 'sk-kicker', text: kicker, 'aria-hidden': 'true' }) : null,
        h('h2', { class: 'sk-sheet-title sk-stencil', text: title })),
      btn(uiIcon('close'), onClose, 'sk-btn--icon', { 'aria-label': t('shop.close') })),
    h('div', { class: 'sk-sheet-body' }, body),
    foot ? h('footer', { class: 'sk-sheet-foot' }, foot) : null);
}

/** 화면 안의 모달 레이어. 배경 클릭·Esc로 닫힌다. */
export function createModal() {
  let opener = null;
  let onClosed = null;
  const el = h('div', { class: 'sk-modal', hidden: true });
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  function open(content, cb) {
    opener = document.activeElement;
    onClosed = cb || null;
    el.replaceChildren(content);
    el.hidden = false;
    const target = content.querySelector('[data-autofocus]') || content;
    if (target.focus) target.focus({ preventScroll: true });
  }
  function close() {
    if (el.hidden) return;
    el.hidden = true;
    el.replaceChildren();
    const cb = onClosed;
    onClosed = null;
    if (cb) cb();
    if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
    opener = null;
  }
  return { el, open, close, get isOpen() { return !el.hidden; } };
}

/**
 * 맵 크게 보기: 큰 약도와 요소별 설명. 방 만들기 시트 같은 다른 모달 위에 따로 뜬다(그 모달은 그대로 둔다).
 * 카드가 있는 화면 안에 붙여 화면이 숨으면 함께 숨는다. 배경 클릭·Esc·닫기 버튼으로 닫고 연 버튼으로 포커스를 돌린다.
 */
export function openMapZoom(m, data, from) {
  const host = (from && from.closest && (from.closest('.sk-screen') || from.closest('.sk-ui'))) || document.body;
  const layer = h('div', { class: 'sk-modal sk-mapzoom-layer' });
  const close = () => {
    layer.remove();
    if (from && from.isConnected && from.focus) from.focus({ preventScroll: true });
  };
  layer.addEventListener('pointerdown', (e) => { if (e.target === layer) close(); });
  layer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  const content = sheet({ title: loc(m, 'name') || String(m.id), kicker: 'MINIMAP', body: mapDetail(m, data), onClose: close, cls: 'sk-mapzoom-sheet' });
  layer.append(content);
  host.append(layer);
  content.focus({ preventScroll: true });
}

/**
 * 맵 선택 카드(라디오처럼 동작). onPick이 없으면 보기 전용. 점검 중인 맵(m.maintenance)은 자물쇠와 '점검 중'을 달고 누를 수 없다.
 * data(맵 원본 데이터)를 주면 아이콘 대신 미니맵 약도를 그리고, 작은 카드가 아니면 약도 왼쪽 아래에 '크게 보기' 버튼을 단다.
 * 버튼 안에 버튼을 둘 수 없어 고르는 카드는 .sk-mapcard-wrap으로 감싸 크게 보기 버튼을 옆에 겹쳐 놓는다.
 */
export function mapCard(m, { selected = false, onPick, small = false, data = null } = {}) {
  const name = loc(m, 'name'), desc = loc(m, 'desc'), tag = loc(m, 'tag');
  const locked = m.maintenance === true;
  const sketch = canSketch(data);
  const zoom = sketch && !small && !locked ? h('button', {
    type: 'button', class: 'sk-mapcard-zoom', title: t('maps.zoomAria', { name }), 'aria-label': t('maps.zoomAria', { name }),
    onclick: (e) => { e.stopPropagation(); openMapZoom(m, data, e.currentTarget); },
  }, uiIcon('expand'), h('span', { text: t('maps.zoom') })) : null;
  const art = h('span', { class: 'sk-mapcard-art' }, sketch ? mapSketch(data) : mapIcon(m.id));
  const kids = [
    art,
    h('span', { class: 'sk-mapcard-text' },
      h('span', { class: 'sk-mapcard-name', text: name }),
      m.nameEn && !isEnglish() ? h('span', { class: 'sk-mapcard-en', text: m.nameEn }) : null,   // 영어 부제는 한국어 화면에서만
      desc && !small && !locked ? h('span', { class: 'sk-mapcard-desc', text: desc }) : null,
      tag && !small ? h('span', { class: 'sk-mapcard-tag', text: tag }) : null,
      locked ? h('span', { class: 'sk-mapcard-lock' }, uiIcon('lock'), h('span', { text: t('menu.mapMaintenance') })) : null),
  ];
  const cls = 'sk-mapcard' + (selected && !locked ? ' is-on' : '') + (small ? ' sk-mapcard--sm' : '');
  if (locked) return h('button', { type: 'button', class: cls + ' is-locked', role: 'radio', 'aria-checked': 'false', disabled: true }, kids);
  if (!onPick) {
    if (zoom) art.append(zoom);
    return h('div', { class: cls + ' is-static' }, kids);
  }
  const card = h('button', {
    type: 'button', class: cls, role: 'radio', 'aria-checked': selected ? 'true' : 'false',
    title: desc || name, onclick: () => onPick(m.id),
  }, kids);
  return zoom ? h('div', { class: 'sk-mapcard-wrap' }, card, zoom) : card;
}

export function keycap(label) {
  return h('kbd', { class: 'sk-key', text: label });
}

/** 포인트 표시. set(n)은 값이 바뀔 때만 DOM을 쓴다. */
export function pointsBadge(cls = '') {
  const value = h('b', { class: 'sk-points-val' });
  const el = h('span', { class: 'sk-points' + (cls ? ' ' + cls : ''), title: t('shop.points') }, uiIcon('coin', 'sk-points-ico'), value);
  return { el, set(n) { setText(value, fmtPoints(n)); } };
}

/** 캐릭터 등급(core/avatar-defs.js tier) → 표시 글자. 기본 등급('standard')과 모르는 등급은 표시가 없다 */
const AVATAR_TIER_LABEL = Object.freeze({ elite: t('shop.av.tier.elite'), special: t('shop.av.tier.special'), premium: t('shop.av.tier.premium') });

/** 캐릭터 등급 글자: 정예 · 특수 · 코인 전용. 기본 등급이면 '' */
export function avatarTierLabel(a) {
  const tier = a && typeof a.tier === 'string' ? a.tier : '';
  return Object.prototype.hasOwnProperty.call(AVATAR_TIER_LABEL, tier) ? AVATAR_TIER_LABEL[tier] : '';
}

/** 캐릭터 특전 한 줄: 전투 분석 장비(avatar-defs intel)를 쓰면 그 설명, 아니면 '' */
export function avatarPerkText(a) {
  return a && a.intel ? t('shop.av.intel') : '';
}

/** 등급 표시 요소를 그 캐릭터에 맞게 고친다(글자 · data-tier · 기본 등급이면 숨김). 마이페이지처럼 캐릭터가 바뀌는 곳이 쓴다 */
export function paintAvatarTier(el, a) {
  const label = avatarTierLabel(a);
  setText(el, label);
  el.dataset.tier = label ? a.tier : '';
  el.hidden = !label;
  return el;
}

/** 캐릭터 등급 표시(<span class="sk-av-tier" data-tier="elite">정예</span>). 기본 등급이면 null */
export function avatarTierBadge(a) {
  return avatarTierLabel(a) ? paintAvatarTier(h('span', { class: 'sk-av-tier' }), a) : null;
}

/** 받지 못한 초상 그림 주소(아이콘으로 대신한다) */
const BROKEN_ART = new Set();

/**
 * 캐릭터 초상 칸(core/avatar-defs.js의 항목 a). paint(artFn, team, next?): artFn(id, team, kind) → 그림 주소 | null.
 * kind = 'card'(반신 3:4, 기본) | 'face'(얼굴 정사각형, 친구 목록처럼 작은 칸). 공급자는 모르는 kind면 카드 그림을 줘도 된다.
 * 그림이 없으면(그릴 렌더러가 없는 데모 등) 아이콘을 보여 준다. 그림 파일을 받지 못해도 아이콘으로 돌아간다.
 * 같은 캐릭터·팀이고 받은 그림 주소도 같으면 칸을 건드리지 않는다. next를 주면 그 캐릭터로 바꾼다.
 */
export function avatarArtEl(a, cls = '', { kind = 'card' } = {}) {
  let cur = a;
  let key = '';
  let shown = null;
  const img = h('img', { class: 'sk-av-img', alt: '', draggable: 'false', hidden: true, decoding: 'async' });
  // 그림이 없을 때(그릴 렌더러가 없는 데모 등)는 이모지 대신 헬멧 선 아이콘
  const ico = h('span', { class: 'sk-av-ico' }, uiIcon('helmet'));
  const el = h('div', { class: 'sk-av-art' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true' }, img, ico);
  // 미리 만든 초상 파일이 없거나 받지 못하면(배포 빠짐 등) 아이콘을 보인다. 같은 주소는 다시 시도하지 않는다
  img.addEventListener('error', () => {
    if (!shown) return;
    BROKEN_ART.add(shown);
    img.hidden = true; ico.hidden = false;
    el.classList.remove('has-art');
    key = ''; shown = null;
  });
  return {
    el,
    paint(artFn, team, next) {
      if (next && next !== cur) { cur = next; key = ''; }
      const k = cur.id + ':' + team;
      // 공급자는 그려 둔 그림을 바로 돌려준다. 같은 캐릭터·팀이어도 그림이 바뀌었으면(덧칠 무늬를 받아 다시 그림) 바꾼다
      let url = null;
      try { url = typeof artFn === 'function' ? artFn(cur.id, team, kind) : null; } catch (err) { url = null; }
      if (url && BROKEN_ART.has(url)) url = null;
      if (k === key && url === shown) return;
      key = url ? k : '';
      shown = url;
      if (url) img.src = url;
      img.hidden = !url;
      ico.hidden = !!url;
      el.classList.toggle('has-art', !!url);
      el.dataset.team = String(team || '');
      // 초상 뒤 빛: 그 팀의 밝은 색(팀 색을 바꿔도 따라간다)
      const T = TEAMS[team];
      const m = T && /^#?([0-9a-f]{6})$/i.exec(T.light);
      if (m) {
        const n = parseInt(m[1], 16);
        el.style.setProperty('--sk-av-glow', `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, .24)`);
      }
    }
  };
}

// ---------- 무기 카드 조각 ----------
const BAR_LABELS = { power: t('shop.bar.power'), rate: t('shop.bar.rate'), accuracy: t('shop.bar.accuracy'), mobility: t('shop.bar.mobility'), range: t('shop.bar.range'), control: t('shop.bar.control') };

/** bars: { power: 0~100, ... } 또는 [{ label, value }] → [{ label, value }] */
export function normBars(b) {
  if (!b || typeof b !== 'object') return [];
  const pairs = Array.isArray(b)
    ? b.filter(Boolean).map((x) => [x.label != null ? x.label : x.key, x.value])
    : Object.keys(b).map((k) => [BAR_LABELS[k] || k, b[k]]);
  return pairs.filter(([label]) => label != null && label !== '')
    .map(([label, v]) => ({ label: String(label), value: clamp(num(v, 0), 0, 100) }));
}

/** stats: [{ label, value, unit? }] · [[label, value]] · { label: value } → [{ label, value }] */
export function normStats(st) {
  if (!st) return [];
  const one = (label, value, unit) => ({ label: String(label), value: `${value}${unit ? unit : ''}` });
  if (Array.isArray(st)) {
    return st.filter(Boolean).map((x) => (Array.isArray(x) ? one(x[0], x[1]) : one(x.label != null ? loc(x, 'label') : loc(x, 'name'), loc(x, 'value'), x.unit)));
  }
  if (typeof st === 'object') return Object.keys(st).map((k) => one(k, st[k]));
  return [];
}

function rateSummary(d) {
  if (d.burst) return { label: t('shop.stat.burst'), value: t('shop.stat.rounds', { n: d.burst.count }) };
  if (d.fire === 'bolt') return { label: t('shop.stat.bolt'), value: t('shop.stat.sec', { n: d.bolt }) };
  return { label: t('shop.stat.rate'), value: d.fire === 'semi' ? t('shop.stat.sec', { n: +Number(d.fireInterval).toFixed(2) }) : `${d.rpm}rpm` };
}

/** 작은 카드에 넣을 핵심 수치 3~4개. 수치표가 없는 정의(데모 목 데이터)는 stats 앞쪽을 쓴다. */
export function weaponSummary(d) {
  if (d.melee) {
    const { slash, stab } = d.melee;
    return [{ label: loc(slash, 'label'), value: slash.damage }, { label: loc(stab, 'label'), value: stab.damage }, { label: t('shop.stat.move'), value: `${Math.round(d.moveMul * 100)}%` }];
  }
  if (!d.damage) return normStats(d.stats).slice(0, 3);
  const rows = [{ label: t('shop.stat.head'), value: d.damage.head }, { label: t('shop.stat.body'), value: d.damage.body }];
  if (d.kind === 'sniper') rows.push({ label: t('shop.stat.limbs'), value: d.damage.hand });
  if (d.pellets > 1) rows.push({ label: t('shop.stat.pellets'), value: t('shop.stat.rounds', { n: d.pellets }) });
  rows.push(rateSummary(d));
  if (rows.length < 4) rows.push({ key: 'ammo', label: t('shop.stat.ammo'), value: `${d.mag}/${d.premium ? '∞' : d.reserve}` });
  return rows;
}

/** 무기 id·정의 → 카드에 필요한 값 */
export function normWeapon(reg, ref) {
  const info = weaponInfo(reg, ref);
  const d = info.def;
  return {
    id: info.id,
    slot: d.slot,
    name: info.name,
    short: info.short || info.name,
    icon: info.icon,
    role: loc(d, 'role') || '',
    tagline: loc(d, 'tagline') || d.subtitle || d.summary || '',
    stats: normStats(d.stats),
    bars: normBars(d.bars),
    summary: weaponSummary(d),
    price: num(d.price, 0),
    premium: !!d.premium,
  };
}

/** 위력·연사 같은 막대 그래프. button 안에도 넣을 수 있게 span만 쓴다. */
export function barMeters(bars, cls = '') {
  return h('span', { class: 'sk-lo-bars' + (cls ? ' ' + cls : '') },
    bars.map((b) => h('span', { class: 'sk-lo-barrow' },
      h('span', { class: 'sk-lo-barlabel', text: b.label }),
      h('span', { class: 'sk-meter sk-lo-meter', role: 'meter', 'aria-label': b.label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': b.value },
        h('i', { style: { transform: `scaleX(${b.value / 100})` } })))));
}

/** 핵심 수치 칩. button 안에도 넣을 수 있게 span만 쓴다. */
export function summaryChips(rows) {
  return h('span', { class: 'sk-lo-sum' },
    rows.map((s) => h('span', { class: 'sk-lo-sumitem' }, h('small', { text: s.label }), h('b', { text: s.value }))));
}

// ---------- 무기 그림 칸 ----------
/**
 * 아이콘 칸(el)에 무기 그림을 넣는다. 그림 = 상점 카드와 같은 모형 옆모습(weapons/models.js weaponThumbUrl, 640×256 투명 WebP)이고 보일 때 늦게 불러온다.
 * 그림이 없는 무기와 그림을 받지 못했을 때는 선 아이콘(glyph)을 그린다. 그림이 들어가면 칸에 has-art가 붙어 가로로 긴 밝은 받침이 된다(fps.css).
 * @param {HTMLElement} el 아이콘 칸
 * @param {string} id 무기 id
 * @param {string} glyph 그림이 없을 때 그릴 선 아이콘 이름(icons.js weaponGlyph)
 */
export function paintWeaponArt(el, id, glyph) {
  const icon = () => { el.classList.remove('has-art'); el.replaceChildren(...(glyph ? [uiIcon(glyph)] : [])); };
  const url = weaponThumbUrl(id);
  if (!url) { icon(); return el; }
  const img = h('img', { class: 'sk-wart', src: url, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
  img.addEventListener('error', icon, { once: true });
  el.classList.add('has-art');
  el.replaceChildren(img);
  return el;
}

/** 무기 그림 칸을 새로 만든다. cls = 그 자리의 아이콘 칸 클래스(sk-lo-ico, sk-lc-ico …). slot은 선 아이콘을 고를 때 쓴다 */
export function weaponArt(id, slot, cls) {
  return paintWeaponArt(h('span', { class: cls, 'aria-hidden': 'true' }), id, weaponGlyph(id, slot));
}

// ---------- 하나만 고르는 버튼 묶음 ----------
/**
 * 장비 칸처럼 몇 개 중 하나를 고르는 작은 버튼 묶음. set(items, selectedId)는 같은 id의 버튼을 그대로 두어 키보드 포커스를 잃지 않는다.
 * items: [{ id, label, icon?, glyph?, art?, title?, locked? }]. glyph(icons.js uiIcon 이름)가 있으면 icon 글자 대신 선 아이콘을 그린다.
 * locked면 흐리게(is-locked, aria-disabled) 그린다. 누르면 onPick은 그대로 불리므로 받는 쪽이 막는다(올리면 title이 보이도록 disabled는 쓰지 않는다).
 * art(무기 id)가 있으면 그 무기의 그림을 넣고, 그림이 없는 무기는 glyph로 그린다. 화살표 키로 옆 버튼으로 옮겨 간다.
 */
export function createChoiceRow({ label, onPick, cls = '' }) {
  const buttons = new Map();
  const box = h('div', { class: 'sk-choices' + (cls ? ' ' + cls : ''), role: 'radiogroup', 'aria-label': label });
  box.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const list = [...box.children];
    const next = list[list.indexOf(document.activeElement) + step];
    if (next) { e.preventDefault(); e.stopPropagation(); next.focus(); }
  });

  function make(id) {
    const icon = h('span', { class: 'sk-choice-ico', 'aria-hidden': 'true' });
    const text = h('span', { class: 'sk-choice-txt' });
    const el = h('button', { type: 'button', class: 'sk-choice', role: 'radio', onclick: () => onPick(id) }, icon, text);
    return { el, icon, text, glyph: '', art: '' };
  }

  function set(items, selected) {
    for (const [id, b] of buttons) {
      if (!items.some((it) => it.id === id)) { b.el.remove(); buttons.delete(id); }
    }
    const order = items.map((it) => {
      if (!buttons.has(it.id)) buttons.set(it.id, make(it.id));
      const b = buttons.get(it.id);
      const art = it.art || '';
      if (art) {
        if (b.art !== art || b.glyph !== (it.glyph || '')) { b.art = art; b.glyph = it.glyph || ''; paintWeaponArt(b.icon, art, b.glyph); }
      } else if (it.glyph) {
        if (b.art || b.glyph !== it.glyph) { b.art = ''; b.glyph = it.glyph; b.icon.classList.remove('has-art'); b.icon.replaceChildren(uiIcon(it.glyph)); }
      } else {
        if (b.art || b.glyph) { b.art = ''; b.glyph = ''; b.icon.classList.remove('has-art'); b.icon.replaceChildren(); }
        setText(b.icon, it.icon || '');
      }
      setText(b.text, it.label);
      b.el.title = it.title || it.label;
      b.el.classList.toggle('is-locked', !!it.locked);
      if (it.locked) b.el.setAttribute('aria-disabled', 'true'); else b.el.removeAttribute('aria-disabled');
      b.el.classList.toggle('is-on', it.id === selected);
      b.el.setAttribute('aria-checked', it.id === selected ? 'true' : 'false');
      return b.el;
    });
    const same = order.length === box.children.length && order.every((n, i) => box.children[i] === n);
    if (!same) box.replaceChildren(...order);
  }

  return { el: box, set };
}

/**
 * − 값 ＋ 로 정수 하나를 고르는 칸. presets를 주면 자주 쓰는 값을 바로 고르는 버튼 묶음을 옆에 둔다.
 * onPick(n)은 지금 값과 다른 값일 때만 부른다. 화면은 set(n)을 다시 불러야 바뀐다(방장 권한 같은 검사를 부르는 쪽이 하게).
 * set(n, { disabled })는 버튼을 새로 만들지 않아 누르던 버튼의 키보드 포커스가 남는다.
 */
export function createStepper({ label, min, max, step = 1, presets = [], fmt = String, onPick, cls = '' }) {
  let cur = min;
  let off = false;
  const out = h('output', { class: 'sk-stepper-val', 'aria-live': 'polite' });
  const pick = (n) => {
    const v = clamp(Math.round(n), min, max);
    if (!off && v !== cur) onPick(v);
  };
  const minus = btn('−', () => pick(cur - step), 'sk-btn--icon', { 'aria-label': t('shop.stepDown', { label }) });
  const plus = btn('＋', () => pick(cur + step), 'sk-btn--icon', { 'aria-label': t('shop.stepUp', { label }) });
  const quick = presets.length ? createChoiceRow({ label: t('shop.stepQuick', { label }), onPick: (id) => pick(Number(id)), cls: 'sk-stepper-quick' }) : null;
  const el = h('div', { class: 'sk-stepper' + (cls ? ' ' + cls : ''), role: 'group', 'aria-label': label }, minus, out, plus, quick && quick.el);

  function set(n, { disabled = false } = {}) {
    cur = clamp(Math.round(num(n, min)), min, max);
    off = !!disabled;
    setText(out, fmt(cur));
    minus.disabled = off || cur <= min;
    plus.disabled = off || cur >= max;
    if (quick) {
      quick.set(presets.map((v) => ({ id: String(v), label: fmt(v) })), String(cur));
      for (const b of quick.el.children) b.disabled = off;
    }
  }
  set(min);
  return { el, set };
}
